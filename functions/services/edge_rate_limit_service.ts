/**
 * Zero-D1-Read Edge Sliding-Window Rate Limiter (Group 3)
 *
 * Uses per-isolate bounded memory with two-window approximation so bursts are blocked
 * cleanly at Cloudflare Edge with HTTP 429 + Retry-After without incurring any D1 rows
 * read or KV write quota.
 *
 * Hardening (P1-1 / H4-1, P1-2 / H4-2, P1-3 / H3-8, P2-6 / H4-3b):
 * - Three ISOLATED LRU stores: `ip` (per-IP buckets), `auth` (brute-force sensitive auth routes)
 *   and `apikey` (unverified API-key hashes). Flooding thousands of bogus `X-Api-Key` headers can
 *   only evict other api-key buckets — never an active `POST /api/auth/login` 429 block.
 * - Only `CF-Connecting-IP` is trusted (ISSUE-412). Without it, the shared `noip:pool` ceiling is
 *   consumed FIRST, then a hashed `xff:<hash>` sub-bucket (rotating X-Forwarded-For cannot bypass).
 * - `GET /api/sync` uses ONE unified per-IP ceiling; unauthenticated callers get a stricter
 *   sub-ceiling inside it (unverified auth headers can no longer add a second 60/min budget).
 */

import { buildRateLimit429LocalizedCopy, extractRequestLang } from './ssr_i18n_service';

export interface EdgeRateLimitPolicy {
  bucketName: string;
  windowMs: number;
  /** Unified per-IP ceiling (shared by every caller of this policy regardless of headers). */
  ipLimit: number;
  apiKeyLimit?: number;
  /** Store isolation class for the IP buckets of this policy. */
  store?: 'ip' | 'auth';
  /** Stricter per-IP sub-ceiling applied only when the request carries NO credential headers. */
  anonymousIpLimit?: number;
}

interface CounterBucket {
  currWindowStart: number;
  currCount: number;
  prevCount: number;
  lastSeenMs: number;
}

type EdgeStoreKind = 'ip' | 'auth' | 'apikey';

export const EDGE_RATE_LIMIT_STORE_CAPACITY: Readonly<Record<EdgeStoreKind, number>> = Object.freeze({
  ip: 5000,
  auth: 5000,
  apikey: 2000,
});

const counterStores: Record<EdgeStoreKind, Map<string, CounterBucket>> = {
  ip: new Map<string, CounterBucket>(),
  auth: new Map<string, CounterBucket>(),
  apikey: new Map<string, CounterBucket>(),
};

export function resetEdgeRateLimitStoreForTests(): void {
  counterStores.ip.clear();
  counterStores.auth.clear();
  counterStores.apikey.clear();
}

export function getEdgeRateLimitStoreSizesForTests(): Record<EdgeStoreKind, number> {
  return {
    ip: counterStores.ip.size,
    auth: counterStores.auth.size,
    apikey: counterStores.apikey.size,
  };
}

/**
 * Zero-D1-write RAM sliding-window counter in the isolated `auth` store
 * (used e.g. for Discord Interactions invalid Ed25519 signature brute-force throttling).
 */
export function checkEdgeRamAuthRateLimit(
  bucketKey: string,
  limit: number,
  windowMs: number,
  nowMs = Date.now()
): { allowed: boolean; remaining: number; resetEpochSec: number; retryAfterSec: number } {
  return checkAndIncrementSlidingWindow('auth', bucketKey, limit, windowMs, nowMs);
}

/**
 * Returns the ONLY trusted client IP (`CF-Connecting-IP`) or `noip:pool` when absent.
 * Never trusts `X-Forwarded-For` / `True-Client-IP` (ISSUE-412).
 */
export function extractEdgeClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim().slice(0, 80);
  return 'noip:pool';
}

async function sha256Hex16(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Resolves the IP bucket identity:
 * - verified `CF-Connecting-IP` → raw IP (ipLess = false)
 * - otherwise unverified proxy headers → `xff:<sha256-16>` (ipLess = true)
 * - nothing at all → `noip:anonymous` (ipLess = true, shared pool only)
 */
export async function resolveEdgeClientKey(request: Request): Promise<{ bucketKey: string; ipLess: boolean }> {
  const cfIp = String(request.headers.get('CF-Connecting-IP') || '').trim();
  if (cfIp) return { bucketKey: cfIp.slice(0, 80), ipLess: false };
  const untrusted =
    String(request.headers.get('True-Client-IP') || '').trim() ||
    String(request.headers.get('X-Forwarded-For') || '')
      .split(',')[0]
      .trim();
  if (untrusted) return { bucketKey: `xff:${await sha256Hex16(untrusted.slice(0, 256))}`, ipLess: true };
  return { bucketKey: 'noip:anonymous', ipLess: true };
}

export function hasEdgeCredentialHeaders(request: Request): boolean {
  return Boolean(
    request.headers.get('Authorization')?.trim() ||
      request.headers.get('X-Api-Key')?.trim() ||
      request.headers.get('X-Admin-Key')?.trim() ||
      request.headers.get('X-Sync-Key')?.trim()
  );
}

export function extractEdgeApiKeyToken(request: Request): string {
  const xApiKey = request.headers.get('X-Api-Key')?.trim();
  if (xApiKey) return xApiKey;
  const xAdminKey = request.headers.get('X-Admin-Key')?.trim();
  if (xAdminKey) return xAdminKey;
  const xSyncKey = request.headers.get('X-Sync-Key')?.trim();
  if (xSyncKey) return xSyncKey;
  const auth = request.headers.get('Authorization')?.trim() || '';
  if (/^Bearer\s+/i.test(auth)) {
    const tok = auth.replace(/^Bearer\s+/i, '').trim();
    if (tok.startsWith('wcg_')) return tok;
  }
  return '';
}

const MINUTE_MS = 60_000;

/**
 * Cache-bypass hints (`?fresh`, `?nocache`, `?force`, `?_t`) force a D1 render on every request.
 * Anonymous callers may still send them, but they share a tight dedicated budget (catalog S2.1).
 */
export function hasCacheBypassHint(request: Request): boolean {
  try {
    const params = new URL(request.url).searchParams;
    return params.has('fresh') || params.has('nocache') || params.has('force') || params.has('_t');
  } catch {
    return false;
  }
}

export function matchEdgeRateLimitPolicy(
  pathname: string,
  method: string,
  request: Request
): EdgeRateLimitPolicy | null {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (upperMethod === 'OPTIONS') return null;

  const collapsed = String(pathname || '/').replace(/\/{2,}/g, '/');
  const lower = (collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed).toLowerCase();
  const isRead = upperMethod === 'GET' || upperMethod === 'HEAD';
  const isWrite = !isRead;

  // Agent Discovery endpoints (/.well-known/ucp, /llms.txt, */llms.txt): 60 req/min/IP
  if (
    isRead &&
    (lower === '/.well-known/ucp' || lower === '/llms.txt' || lower.endsWith('/llms.txt'))
  ) {
    return { bucketName: 'agent_discovery', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }

  // Never rate-limit Admin console APIs, verified webhooks, or non-API static/page routes
  // EXCEPT anonymous cache-bypass reads, which share one tight budget (catalog S2.1).
  if (
    isRead &&
    !lower.startsWith('/api/admin/') &&
    lower !== '/api/sync' &&
    !lower.startsWith('/api/webhooks') &&
    !lower.startsWith('/assets/') &&
    hasCacheBypassHint(request)
  ) {
    return { bucketName: 'cache_bypass', windowMs: MINUTE_MS, ipLimit: 30, apiKeyLimit: 60 };
  }

  if (
    lower.startsWith('/api/admin/') ||
    lower === '/api/webhooks' ||
    lower.startsWith('/api/webhooks/') ||
    !lower.startsWith('/api/')
  ) {
    return null;
  }

  // P1-3 (H3-8 + H4-3a): /api/health is exempt from the kill switch but NOT from flood protection.
  if (lower === '/api/health') {
    return isRead ? { bucketName: 'health', windowMs: MINUTE_MS, ipLimit: 60 } : null;
  }

  if (lower === '/api/sync') {
    if (isRead) {
      // P1-2 (H4-2): ONE unified per-IP ceiling (60/min); unauthenticated callers additionally
      // capped at 30/min inside it. Unverified auth headers no longer unlock an extra budget.
      void request;
      return {
        bucketName: 'sync',
        windowMs: MINUTE_MS,
        ipLimit: 60,
        anonymousIpLimit: 30,
        apiKeyLimit: 60,
      };
    }
    // P2-6: POST /api/sync (admin snapshot writes)
    return { bucketName: 'sync_write', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }

  if (lower === '/api/sync-lite' && isRead) {
    return { bucketName: 'sync_lite', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }

  if (isRead && (lower.startsWith('/api/out/') || lower === '/api/out')) {
    return { bucketName: 'outbound_redirect', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }

  if (
    isRead &&
    (lower === '/api/games' ||
      lower === '/api/search' ||
      lower.startsWith('/api/marketplace/search') ||
      lower === '/api/products' ||
      lower.startsWith('/api/products/') ||
      lower.startsWith('/api/stores/'))
  ) {
    return { bucketName: 'catalog_read', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }

  // Brute-force sensitive auth routes live in the isolated `auth` store.
  if (lower === '/api/auth/login' && upperMethod === 'POST') {
    return { bucketName: 'auth_login', windowMs: MINUTE_MS, ipLimit: 15, apiKeyLimit: 30, store: 'auth' };
  }
  if (lower === '/api/auth/oauth/google' && upperMethod === 'POST') {
    return { bucketName: 'auth_google_oauth', windowMs: MINUTE_MS, ipLimit: 15, apiKeyLimit: 30, store: 'auth' };
  }
  if (lower === '/api/auth/register' && upperMethod === 'POST') {
    return { bucketName: 'auth_register', windowMs: MINUTE_MS, ipLimit: 10, apiKeyLimit: 20, store: 'auth' };
  }
  if (lower === '/api/auth/reset-password' && upperMethod === 'POST') {
    return { bucketName: 'auth_reset_password', windowMs: MINUTE_MS, ipLimit: 10, apiKeyLimit: 20, store: 'auth' };
  }
  if (lower === '/api/auth/verify-email' && upperMethod === 'POST') {
    return { bucketName: 'auth_verify_email', windowMs: MINUTE_MS, ipLimit: 15, apiKeyLimit: 30, store: 'auth' };
  }
  if ((lower === '/api/auth/passkey/login/options' || lower === '/api/auth/passkey/login/verify') && upperMethod === 'POST') {
    return { bucketName: 'auth_passkey_login', windowMs: MINUTE_MS, ipLimit: 15, apiKeyLimit: 30, store: 'auth' };
  }
  if (lower === '/api/auth/me' && isRead) {
    return { bucketName: 'auth_me', windowMs: MINUTE_MS, ipLimit: 120, apiKeyLimit: 240, store: 'auth' };
  }

  // P2-6 (H4-3b): resource-heavy / write routes previously falling through to D1 rate tables.
  if (lower === '/api/deal-hunter/resolve' && upperMethod === 'POST') {
    return { bucketName: 'deal_hunter_resolve', windowMs: MINUTE_MS, ipLimit: 20, apiKeyLimit: 40 };
  }
  if (lower === '/api/deal-hunter' || lower.startsWith('/api/deal-hunter/')) {
    return { bucketName: 'deal_hunter', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }
  if (lower === '/api/orders' || lower.startsWith('/api/orders/')) {
    return isWrite
      ? { bucketName: 'orders_write', windowMs: MINUTE_MS, ipLimit: 20, apiKeyLimit: 40 }
      : { bucketName: 'orders_read', windowMs: MINUTE_MS, ipLimit: 120, apiKeyLimit: 240 };
  }
  if (lower === '/api/giveaways/claim' && isWrite) {
    return { bucketName: 'giveaways_claim', windowMs: MINUTE_MS, ipLimit: 10, apiKeyLimit: 20 };
  }
  if (lower === '/api/vouchers/redeem' && isWrite) {
    return { bucketName: 'vouchers_redeem', windowMs: MINUTE_MS, ipLimit: 20, apiKeyLimit: 40 };
  }
  // Catalog S2.5: anonymous voucher-code oracle must not be brute-forceable.
  if (lower === '/api/vouchers/verify' && isWrite) {
    return { bucketName: 'vouchers_verify', windowMs: MINUTE_MS, ipLimit: 10, apiKeyLimit: 20, store: 'auth' };
  }
  // Catalog S2.4: public unauthenticated counter writes.
  if ((lower === '/api/vote' || lower === '/api/track-download') && isWrite) {
    return { bucketName: 'public_counter_write', windowMs: MINUTE_MS, ipLimit: 20, apiKeyLimit: 40 };
  }
  if (lower === '/api/ai' || lower.startsWith('/api/ai/')) {
    return { bucketName: 'ai', windowMs: MINUTE_MS, ipLimit: 20, apiKeyLimit: 40 };
  }
  if (lower === '/api/mcp/buyer' || lower === '/api/mcp/seller' || lower === '/api/mcp/admin') {
    return { bucketName: 'mcp_rpc', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }
  if (lower.startsWith('/api/mcp/stores/')) {
    return { bucketName: 'mcp_store_rpc', windowMs: MINUTE_MS, ipLimit: 60, apiKeyLimit: 120 };
  }

  return null;
}

function pruneStoreIfNeeded(store: Map<string, CounterBucket>, capacity: number, nowMs: number, windowMs: number): void {
  if (store.size < capacity) return;
  const staleBefore = nowMs - windowMs * 2;
  // Map iteration order == LRU order (least recently used first), so stale entries surface first.
  for (const [k, v] of store.entries()) {
    if (store.size < capacity * 0.8) break;
    if (v.lastSeenMs < staleBefore) {
      store.delete(k);
    }
  }
  while (store.size >= capacity) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

function checkAndIncrementSlidingWindow(
  kind: EdgeStoreKind,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number
): { allowed: boolean; remaining: number; resetEpochSec: number; retryAfterSec: number } {
  const store = counterStores[kind];
  const windowStart = Math.floor(nowMs / windowMs) * windowMs;
  const elapsedFraction = (nowMs - windowStart) / windowMs;
  const prevWeight = Math.max(0, 1 - elapsedFraction);

  let entry = store.get(key);
  if (!entry) {
    pruneStoreIfNeeded(store, EDGE_RATE_LIMIT_STORE_CAPACITY[kind], nowMs, windowMs);
    entry = {
      currWindowStart: windowStart,
      currCount: 0,
      prevCount: 0,
      lastSeenMs: nowMs,
    };
    store.set(key, entry);
  } else {
    if (windowStart > entry.currWindowStart) {
      const windowsPassed = Math.floor((windowStart - entry.currWindowStart) / windowMs);
      entry.prevCount = windowsPassed === 1 ? entry.currCount : 0;
      entry.currCount = 0;
      entry.currWindowStart = windowStart;
    }
    entry.lastSeenMs = nowMs;
    // LRU refresh on access: move to the most-recently-used end so active blocks are never evicted first.
    store.delete(key);
    store.set(key, entry);
  }

  const effectiveCount = entry.currCount + entry.prevCount * prevWeight;
  const resetEpochSec = Math.ceil((windowStart + windowMs) / 1000);
  const retryAfterSec = Math.max(1, Math.ceil((windowStart + windowMs - nowMs) / 1000));

  if (effectiveCount >= limit) {
    return {
      allowed: false,
      remaining: 0,
      resetEpochSec,
      retryAfterSec,
    };
  }

  entry.currCount += 1;
  const nextRemaining = Math.max(0, Math.floor(limit - (entry.currCount + entry.prevCount * prevWeight)));
  return {
    allowed: true,
    remaining: nextRemaining,
    resetEpochSec,
    retryAfterSec,
  };
}

export async function enforceEdgeRateLimit(
  request: Request,
  pathname: string,
  method: string,
  nowMs = Date.now()
): Promise<Response | null> {
  const policy = matchEdgeRateLimitPolicy(pathname, method, request);
  if (!policy) return null;

  const ipStore: EdgeStoreKind = policy.store === 'auth' ? 'auth' : 'ip';
  const client = await resolveEdgeClientKey(request);
  const ipTiers: Array<{ name: string; limit: number }> = [{ name: policy.bucketName, limit: policy.ipLimit }];
  if (policy.anonymousIpLimit && !hasEdgeCredentialHeaders(request)) {
    ipTiers.push({ name: `${policy.bucketName}_anon`, limit: policy.anonymousIpLimit });
  }

  for (const tier of ipTiers) {
    const ipKeys = client.ipLess
      ? [
          // ISSUE-412: shared pool FIRST, then the hashed untrusted sub-bucket.
          `${tier.name}:ip:noip:pool`,
          ...(client.bucketKey !== 'noip:anonymous' ? [`${tier.name}:ip:${client.bucketKey}`] : []),
        ]
      : [`${tier.name}:ip:${client.bucketKey}`];
    for (const key of ipKeys) {
      const ipResult = checkAndIncrementSlidingWindow(ipStore, key, tier.limit, policy.windowMs, nowMs);
      if (!ipResult.allowed) {
        return build429Response(request, tier.limit, ipResult.retryAfterSec, ipResult.resetEpochSec, 'ip');
      }
    }
  }

  const rawApiKey = extractEdgeApiKeyToken(request);
  if (rawApiKey && policy.apiKeyLimit) {
    const keyHash16 = await sha256Hex16(rawApiKey);
    const keyResult = checkAndIncrementSlidingWindow(
      'apikey',
      `${policy.bucketName}:apikey:${keyHash16}`,
      policy.apiKeyLimit,
      policy.windowMs,
      nowMs
    );
    if (!keyResult.allowed) {
      return build429Response(
        request,
        policy.apiKeyLimit,
        keyResult.retryAfterSec,
        keyResult.resetEpochSec,
        'api_key'
      );
    }
  }

  return null;
}

function build429Response(
  request: Request,
  limit: number,
  retryAfterSeconds: number,
  resetEpochSec: number,
  scope: 'ip' | 'api_key'
): Response {
  const reqUrl = new URL(request.url);
  const reqLang = extractRequestLang(
    reqUrl.pathname,
    request.headers.get('Accept-Language'),
    request.headers.get('X-Lang')
  );
  const copy = buildRateLimit429LocalizedCopy(reqLang);
  return new Response(
    JSON.stringify({
      success: false,
      error: 'RATE_LIMIT_EXCEEDED',
      code: 'EDGE_RATE_LIMIT_EXCEEDED',
      scope,
      lang: copy.lang,
      message: copy.message,
      message_en: copy.messageEn,
      retry_after_seconds: retryAfterSeconds,
    }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(retryAfterSeconds),
        'X-RateLimit-Limit': String(limit),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(resetEpochSec),
        'X-RateLimit-Scope': scope,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Scope',
      },
    }
  );
}
