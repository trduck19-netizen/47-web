/**
 * AI Production Wave 2 — Step 9: Context Caching Service (2-Mode)
 *
 * - Mode A (DEFAULT ON, $0 storage cost): Prefix-Optimized Implicit Context Caching.
 *   Ensures static system instructions + static core rules + tool declarations form an
 *   immutable byte-for-byte prefix across requests, triggering automatic Gemini implicit cache hits.
 * - Mode B (DEFAULT OFF, Paid Opt-In): Explicit Gemini `POST /v1beta/cachedContents` lifecycle.
 *   Only activates when Admin explicitly enables `explicit_context_cache_enabled = true` AND
 *   prefix token estimate meets the model's minimum token threshold (4,096 for Gemini 3.x / 2,048 for 2.5).
 *   Stores cache handle in D1 `system_settings` and self-heals on 404/400 expiration.
 */

import { getSettingD1, setSettingD1 } from './d1_service';
import { isGemini3OrNewerModel } from './ai_router_service';

export type AiCacheMode = 'IMPLICIT' | 'EXPLICIT_HIT' | 'EXPLICIT_CREATED' | 'NONE';

export interface ExplicitCacheHandle {
  cacheName: string;
  model: string;
  prefixHash: string;
  expireTime: string;
  tokenCount: number;
  updatedAt: string;
}

const CACHE_SETTING_PREFIX = 'wcg_ai_explicit_cache_v1';
const EXPLICIT_CACHE_NEGATIVE_BACKOFF_MS = 10 * 60 * 1000;
const _explicitCacheBackoffUntilMs = new Map<string, number>();

// Official Gemini minimum token thresholds for Context Caching
export function getMinCacheTokensForModel(modelName: string): number {
  return isGemini3OrNewerModel(modelName) ? 4096 : 2048;
}

// Conservative UTF-8 token estimator (~3.2 chars/token for Vietnamese + JSON)
export function estimateTokenCount(text: string): number {
  const str = String(text || '');
  if (!str) return 0;
  return Math.ceil(str.length / 3.2);
}

export async function computeStablePrefixHash(parts: string[]): Promise<string> {
  const payload = parts.join('\n---PREFIX_PART---\n');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)));
  return Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

function buildCacheSettingKey(moduleName: string, modelName: string): string {
  const safeMod = String(moduleName || 'CSKH').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const safeModel = String(modelName || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return `${CACHE_SETTING_PREFIX}:${safeMod}:${safeModel}`;
}

export function isExplicitCacheHandleValid(handle: unknown, expectedPrefixHash: string, expectedModel: string): handle is ExplicitCacheHandle {
  if (!handle || typeof handle !== 'object') return false;
  const h = handle as Record<string, any>;
  if (typeof h.cacheName !== 'string' || !h.cacheName.startsWith('cachedContents/')) return false;
  if (h.prefixHash !== expectedPrefixHash || h.model !== expectedModel) return false;
  const expireMs = Date.parse(String(h.expireTime || ''));
  if (!Number.isFinite(expireMs)) return false;
  // Require at least 120 seconds remaining before expiration
  return expireMs - Date.now() > 120_000;
}

export async function invalidateExplicitCacheHandle(
  db: D1Database,
  moduleName: string,
  modelName: string
): Promise<void> {
  const key = buildCacheSettingKey(moduleName, modelName);
  await setSettingD1(db, key, null).catch(() => {});
}

/**
 * Resolves a reusable Gemini `cachedContents/{id}` resource if Explicit Caching is enabled
 * and the immutable static prefix meets the model's minimum token requirement.
 * Returns `cacheMode: 'IMPLICIT'` (zero cost, zero extra request) when disabled or below threshold.
 */
export async function resolveContextCacheForRequest(params: {
  db: D1Database;
  apiKey: string;
  moduleName: string;
  modelName: string;
  systemPrompt: string;
  staticPrefixText?: string;
  tools?: Array<Record<string, any>>;
  explicitEnabled: boolean;
  ttlSeconds?: number;
  fetchImpl?: typeof fetch;
}): Promise<{
  cachedContentName: string | null;
  cacheMode: AiCacheMode;
  prefixHash: string;
  estimatedPrefixTokens: number;
}> {
  const { db, apiKey, moduleName, modelName, systemPrompt, staticPrefixText, tools, explicitEnabled } = params;
  const toolsSerialized = Array.isArray(tools) && tools.length > 0 ? JSON.stringify(tools) : '';
  const prefixParts = [modelName, systemPrompt, staticPrefixText || '', toolsSerialized];
  const prefixHash = await computeStablePrefixHash(prefixParts);
  const estimatedPrefixTokens = estimateTokenCount(prefixParts.slice(1).join('\n'));

  if (!explicitEnabled || !apiKey) {
    return {
      cachedContentName: null,
      cacheMode: 'IMPLICIT',
      prefixHash,
      estimatedPrefixTokens,
    };
  }

  // Gemini 4 models do not support explicit caching
  if (/^gemini-4/i.test(modelName)) {
    return {
      cachedContentName: null,
      cacheMode: 'IMPLICIT',
      prefixHash,
      estimatedPrefixTokens,
    };
  }

  const minTokens = getMinCacheTokensForModel(modelName);
  if (estimatedPrefixTokens < minTokens) {
    // Prefix too short for explicit caching -> fall back seamlessly to free implicit caching
    return {
      cachedContentName: null,
      cacheMode: 'IMPLICIT',
      prefixHash,
      estimatedPrefixTokens,
    };
  }

  const backoffKey = `${modelName}:${prefixHash}`;
  const backoffUntil = _explicitCacheBackoffUntilMs.get(backoffKey) || 0;
  if (backoffUntil > Date.now()) {
    return {
      cachedContentName: null,
      cacheMode: 'IMPLICIT',
      prefixHash,
      estimatedPrefixTokens,
    };
  }

  const settingKey = buildCacheSettingKey(moduleName, modelName);
  const saved = await getSettingD1<ExplicitCacheHandle | null>(db, settingKey, null, false).catch(() => null);
  if (isExplicitCacheHandleValid(saved, prefixHash, modelName)) {
    return {
      cachedContentName: saved.cacheName,
      cacheMode: 'EXPLICIT_HIT',
      prefixHash,
      estimatedPrefixTokens,
    };
  }

  // Create new explicit CachedContent resource via Gemini REST API
  const ttlSec = Math.max(600, Math.min(3600, Math.round(Number(params.ttlSeconds) || 1800)));
  const fetchImpl = params.fetchImpl || fetch;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/cachedContents?key=${encodeURIComponent(apiKey)}`;

  const body: Record<string, any> = {
    model: `models/${modelName}`,
    displayName: `umall_${moduleName.toLowerCase()}_${prefixHash.slice(0, 8)}`,
    ttl: `${ttlSec}s`,
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
  };
  if (staticPrefixText) {
    body.contents = [
      {
        role: 'user',
        parts: [{ text: staticPrefixText }],
      },
    ];
  }
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools;
  }

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {});
      if (res.status === 400 || res.status === 403) {
        _explicitCacheBackoffUntilMs.set(backoffKey, Date.now() + EXPLICIT_CACHE_NEGATIVE_BACKOFF_MS);
      }
      return {
        cachedContentName: null,
        cacheMode: 'IMPLICIT',
        prefixHash,
        estimatedPrefixTokens,
      };
    }

    const created: any = await res.json().catch(() => null);
    const cacheName = typeof created?.name === 'string' && created.name.startsWith('cachedContents/') ? created.name : '';
    if (!cacheName) {
      return {
        cachedContentName: null,
        cacheMode: 'IMPLICIT',
        prefixHash,
        estimatedPrefixTokens,
      };
    }

    const expireTime =
      typeof created?.expireTime === 'string' && created.expireTime
        ? created.expireTime
        : new Date(Date.now() + ttlSec * 1000).toISOString();
    const tokenCount = Math.max(0, Math.round(Number(created?.usageMetadata?.totalTokenCount || estimatedPrefixTokens)));

    const handle: ExplicitCacheHandle = {
      cacheName,
      model: modelName,
      prefixHash,
      expireTime,
      tokenCount,
      updatedAt: new Date().toISOString(),
    };
    await setSettingD1(db, settingKey, handle).catch(() => {});

    return {
      cachedContentName: cacheName,
      cacheMode: 'EXPLICIT_CREATED',
      prefixHash,
      estimatedPrefixTokens: tokenCount,
    };
  } catch {
    return {
      cachedContentName: null,
      cacheMode: 'IMPLICIT',
      prefixHash,
      estimatedPrefixTokens,
    };
  }
}
