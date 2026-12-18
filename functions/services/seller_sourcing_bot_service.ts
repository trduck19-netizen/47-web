/**
 * Phase 10B — Telegram API Sourcing Bot -> /api/mcp/seller Bridge Service (Migration 0111)
 * Supports dual configurable publish modes per seller:
 *  - `APPROVAL_REQUIRED` (default safe): scans external API, saves PENDING_APPROVAL candidates,
 *    sends Telegram Inline Keyboard (`src_ok:<id>` / `src_no:<id>`) to verified owner chat.
 *  - `AUTO_PUBLISH`: publishes directly via `/api/mcp/seller` SSOT bridge up to `daily_publish_limit`,
 *    gracefully queuing overflow as `PENDING_APPROVAL`.
 * Governed by Admin global policy (`sourcing_bot_global_enabled`, `sourcing_bot_allow_auto_publish`)
 * and per-seller `admin_locked` kill-switch.
 */

import { executeSellerMcpToolDirect } from '../routes/mcp_seller_routes';
import { encryptCode, decryptCode } from './marketplace_service';
import { decryptGatewaySecret } from './seller_gateway_shared';
import {
  buildSupplierAuthHeaders,
  calculateResellPrice,
  decryptSupplierSecret,
  encryptSupplierSecret,
  maskSecretPrefix,
  validateOutboundHttpsUrl,
  validateOutboundHttpsUrlWithDns,
  type MarkupType,
  type SupplierAuthType,
} from './supplier_connector_service';
import { secureRandomFloat } from './secure_random';

export type SourcingPublishMode = 'APPROVAL_REQUIRED' | 'AUTO_PUBLISH';
export type SourcingDeliveryType = 'AUTO_VAULT' | 'MANUAL_SERVICE' | 'EXTERNAL_LINK';
export type SourcingCandidateStatus =
  | 'PENDING_APPROVAL'
  | 'APPROVED_PUBLISHED'
  | 'AUTO_PUBLISHED'
  | 'REJECTED'
  | 'FAILED';

export interface SourcingBotGlobalPolicy {
  global_enabled: boolean;
  allow_auto_publish: boolean;
}

export interface SellerSourcingConfigRow {
  id: string;
  seller_id: string;
  supplier_id: string | null;
  source_api_url: string;
  auth_type: SupplierAuthType;
  auth_header_name: string;
  credentials_encrypted: string | null;
  credentials_prefix: string | null;
  publish_mode: SourcingPublishMode;
  markup_type: MarkupType;
  markup_value: number;
  min_margin_pct: number;
  max_unit_price_core: number;
  daily_publish_limit: number;
  default_category: string;
  default_delivery_type: SourcingDeliveryType;
  is_enabled: number;
  admin_locked: number;
  admin_lock_reason: string | null;
  last_synced_at: string | null;
  last_sync_status: string | null;
  last_sync_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicSellerSourcingConfig {
  id: string;
  seller_id: string;
  supplier_id: string | null;
  source_api_url: string;
  auth_type: SupplierAuthType;
  auth_header_name: string;
  has_credentials: boolean;
  credentials_prefix: string | null;
  publish_mode: SourcingPublishMode;
  markup_type: MarkupType;
  markup_value: number;
  min_margin_pct: number;
  max_unit_price_core: number;
  daily_publish_limit: number;
  default_category: string;
  default_delivery_type: SourcingDeliveryType;
  is_enabled: boolean;
  admin_locked: boolean;
  admin_lock_reason: string | null;
  last_synced_at: string | null;
  last_sync_status: string | null;
  last_sync_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface SellerSourcingCandidateRow {
  id: string;
  seller_id: string;
  config_id: string;
  external_item_id: string;
  title: string;
  description: string;
  cost_core: number;
  sell_price_core: number;
  stock_codes_encrypted: string | null;
  stock_count: number;
  category: string;
  delivery_type: SourcingDeliveryType;
  status: SourcingCandidateStatus;
  published_product_id: string | null;
  telegram_chat_id: string | null;
  telegram_message_id: string | null;
  decision_by: string | null;
  decision_at: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export const SOURCING_GLOBAL_ENABLED_KEY = 'sourcing_bot_global_enabled';
export const SOURCING_ALLOW_AUTO_PUBLISH_KEY = 'sourcing_bot_allow_auto_publish';

const VALID_AUTH_TYPES = new Set<SupplierAuthType>(['BEARER', 'API_KEY_HEADER', 'BASIC', 'NONE']);
const VALID_PUBLISH_MODES = new Set<SourcingPublishMode>(['APPROVAL_REQUIRED', 'AUTO_PUBLISH']);
const VALID_MARKUP_TYPES = new Set<MarkupType>(['PERCENT', 'FIXED']);
const VALID_DELIVERY_TYPES = new Set<SourcingDeliveryType>(['AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK']);
const MAX_ITEMS_PER_SCAN = 50;
const MAX_CODES_PER_ITEM = 100;
const MAX_TELEGRAM_CARDS_PER_SCAN = 5;

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : secureRandomFloat().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseBoolSetting(val: unknown, fallback: boolean): boolean {
  if (val === undefined || val === null || val === '') return fallback;
  const s = String(val).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'off' || s === 'no') return false;
  if (s === 'true' || s === '1' || s === 'on' || s === 'yes') return true;
  return fallback;
}

export async function getSourcingBotGlobalPolicy(db: D1Database): Promise<SourcingBotGlobalPolicy> {
  try {
    const rows = await db
      .prepare(
        `SELECT key, value FROM system_settings
         WHERE key IN (?, ?)`
      )
      .bind(SOURCING_GLOBAL_ENABLED_KEY, SOURCING_ALLOW_AUTO_PUBLISH_KEY)
      .all<{ key: string; value: string }>();
    const map = new Map<string, string>();
    for (const r of rows.results || []) {
      map.set(String(r.key), String(r.value ?? ''));
    }
    return {
      global_enabled: parseBoolSetting(map.get(SOURCING_GLOBAL_ENABLED_KEY), true),
      allow_auto_publish: parseBoolSetting(map.get(SOURCING_ALLOW_AUTO_PUBLISH_KEY), true),
    };
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (msg.includes('no such table')) {
      return { global_enabled: true, allow_auto_publish: true };
    }
    throw err;
  }
}

export async function updateSourcingBotGlobalPolicy(
  db: D1Database,
  patch: Partial<SourcingBotGlobalPolicy>
): Promise<SourcingBotGlobalPolicy> {
  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  if (typeof patch.global_enabled === 'boolean') {
    stmts.push(
      db
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .bind(SOURCING_GLOBAL_ENABLED_KEY, patch.global_enabled ? 'true' : 'false', nowIso)
    );
  }
  if (typeof patch.allow_auto_publish === 'boolean') {
    stmts.push(
      db
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .bind(SOURCING_ALLOW_AUTO_PUBLISH_KEY, patch.allow_auto_publish ? 'true' : 'false', nowIso)
    );
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return getSourcingBotGlobalPolicy(db);
}

export function maskSourcingConfigPublic(row: SellerSourcingConfigRow): PublicSellerSourcingConfig {
  return {
    id: row.id,
    seller_id: row.seller_id,
    supplier_id: row.supplier_id ?? null,
    source_api_url: row.source_api_url,
    auth_type: row.auth_type,
    auth_header_name: row.auth_header_name,
    has_credentials: Boolean(row.credentials_encrypted),
    credentials_prefix: row.credentials_prefix ?? null,
    publish_mode: row.publish_mode,
    markup_type: row.markup_type,
    markup_value: Number(row.markup_value || 0),
    min_margin_pct: Number(row.min_margin_pct || 0),
    max_unit_price_core: Number(row.max_unit_price_core || 5000000),
    daily_publish_limit: Number(row.daily_publish_limit || 20),
    default_category: row.default_category || 'digital_service',
    default_delivery_type: row.default_delivery_type || 'AUTO_VAULT',
    is_enabled: Number(row.is_enabled || 0) === 1,
    admin_locked: Number(row.admin_locked || 0) === 1,
    admin_lock_reason: row.admin_lock_reason ?? null,
    last_synced_at: row.last_synced_at ?? null,
    last_sync_status: row.last_sync_status ?? null,
    last_sync_error: row.last_sync_error ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function getSellerSourcingConfig(
  db: D1Database,
  sellerId: string
): Promise<SellerSourcingConfigRow | null> {
  return db
    .prepare('SELECT * FROM seller_sourcing_configs WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<SellerSourcingConfigRow>();
}

export async function upsertSellerSourcingConfig(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; JWT_SECRET?: string },
  sellerId: string,
  payload: Record<string, any>,
  options?: { skipDnsCheck?: boolean }
): Promise<
  | { ok: true; config: PublicSellerSourcingConfig; rawConfig: SellerSourcingConfigRow }
  | { ok: false; status: number; code: string; error: string }
> {
  const existing = await getSellerSourcingConfig(db, sellerId);
  if (existing && Number(existing.admin_locked || 0) === 1) {
    return {
      ok: false,
      status: 403,
      code: 'SOURCING_CONFIG_ADMIN_LOCKED',
      error: existing.admin_lock_reason || 'Sourcing Bot configuration has been temporarily locked by an administrator.',
    };
  }

  const rawUrl = String(payload.source_api_url ?? existing?.source_api_url ?? '').trim();
  if (!rawUrl) {
    return { ok: false, status: 400, code: 'INVALID_SOURCE_URL', error: 'Missing HTTPS sourcing endpoint URL.' };
  }

  const urlCheck = options?.skipDnsCheck
    ? validateOutboundHttpsUrl(rawUrl)
    : await validateOutboundHttpsUrlWithDns(rawUrl);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    return {
      ok: false,
      status: 400,
      code: 'SSRF_URL_BLOCKED',
      error: `Invalid or SSRF-blocked sourcing URL: ${urlCheck.reason || 'INVALID_URL'}`,
    };
  }

  const authTypeRaw = String(payload.auth_type ?? existing?.auth_type ?? 'BEARER').trim().toUpperCase() as SupplierAuthType;
  if (!VALID_AUTH_TYPES.has(authTypeRaw)) {
    return { ok: false, status: 400, code: 'INVALID_AUTH_TYPE', error: 'Invalid auth_type.' };
  }
  const authHeaderName =
    String(payload.auth_header_name ?? existing?.auth_header_name ?? 'Authorization')
      .trim()
      .replace(/[^A-Za-z0-9_-]/g, '')
      .slice(0, 64) || 'Authorization';

  const publishModeRaw = String(
    payload.publish_mode ?? existing?.publish_mode ?? 'APPROVAL_REQUIRED'
  )
    .trim()
    .toUpperCase() as SourcingPublishMode;
  if (!VALID_PUBLISH_MODES.has(publishModeRaw)) {
    return { ok: false, status: 400, code: 'INVALID_PUBLISH_MODE', error: 'publish_mode must be APPROVAL_REQUIRED or AUTO_PUBLISH.' };
  }

  const globalPolicy = await getSourcingBotGlobalPolicy(db);
  if (publishModeRaw === 'AUTO_PUBLISH' && !globalPolicy.allow_auto_publish) {
    return {
      ok: false,
      status: 403,
      code: 'AUTO_PUBLISH_DISABLED_BY_ADMIN',
      error: 'Administrators have disabled AUTO_PUBLISH globally. Please use manual approval mode (APPROVAL_REQUIRED).',
    };
  }

  const markupTypeRaw = String(payload.markup_type ?? existing?.markup_type ?? 'PERCENT')
    .trim()
    .toUpperCase() as MarkupType;
  if (!VALID_MARKUP_TYPES.has(markupTypeRaw)) {
    return { ok: false, status: 400, code: 'INVALID_MARKUP_TYPE', error: 'markup_type must be PERCENT or FIXED.' };
  }

  const markupValue = Number(payload.markup_value ?? existing?.markup_value ?? 15);
  const minMarginPct = Number(payload.min_margin_pct ?? existing?.min_margin_pct ?? 5);
  const maxUnitPriceCore = Math.round(Number(payload.max_unit_price_core ?? existing?.max_unit_price_core ?? 5000000));
  const dailyPublishLimit = Math.floor(Number(payload.daily_publish_limit ?? existing?.daily_publish_limit ?? 20));

  if (!Number.isFinite(markupValue) || markupValue < 0 || markupValue > 100000000) {
    return { ok: false, status: 400, code: 'INVALID_MARKUP_VALUE', error: 'markup_value must be >= 0.' };
  }
  if (!Number.isFinite(minMarginPct) || minMarginPct < 0 || minMarginPct > 100) {
    return { ok: false, status: 400, code: 'INVALID_MIN_MARGIN', error: 'min_margin_pct must be between 0 and 100.' };
  }
  if (!Number.isFinite(maxUnitPriceCore) || maxUnitPriceCore < 1000) {
    return { ok: false, status: 400, code: 'INVALID_MAX_PRICE', error: 'max_unit_price_core must be >= 1000.' };
  }
  if (!Number.isFinite(dailyPublishLimit) || dailyPublishLimit < 1 || dailyPublishLimit > 200) {
    return { ok: false, status: 400, code: 'INVALID_DAILY_LIMIT', error: 'daily_publish_limit must be between 1 and 200.' };
  }

  const defaultCategory =
    String(payload.default_category ?? existing?.default_category ?? 'digital_service')
      .trim()
      .toLowerCase()
      .slice(0, 64) || 'digital_service';
  const defaultDeliveryRaw = String(
    payload.default_delivery_type ?? existing?.default_delivery_type ?? 'AUTO_VAULT'
  )
    .trim()
    .toUpperCase() as SourcingDeliveryType;
  if (!VALID_DELIVERY_TYPES.has(defaultDeliveryRaw)) {
    return { ok: false, status: 400, code: 'INVALID_DELIVERY_TYPE', error: 'Invalid default_delivery_type.' };
  }

  const isEnabled =
    payload.is_enabled !== undefined ? (payload.is_enabled ? 1 : 0) : existing ? Number(existing.is_enabled) : 1;
  const supplierId =
    payload.supplier_id !== undefined
      ? String(payload.supplier_id || '').trim() || null
      : existing?.supplier_id ?? null;

  let credentialsEncrypted = existing?.credentials_encrypted ?? null;
  let credentialsPrefix = existing?.credentials_prefix ?? null;
  const rawSecret = typeof payload.api_secret === 'string'
    ? payload.api_secret.trim()
    : typeof payload.credentials === 'string'
      ? payload.credentials.trim()
      : '';

  if (payload.clear_credentials === true || authTypeRaw === 'NONE') {
    credentialsEncrypted = null;
    credentialsPrefix = null;
  } else if (rawSecret.length > 0) {
    credentialsEncrypted = await encryptSupplierSecret(rawSecret, env);
    credentialsPrefix = maskSecretPrefix(rawSecret);
  }

  const id = existing?.id || makeId('ssc');
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO seller_sourcing_configs (
         id, seller_id, supplier_id, source_api_url, auth_type, auth_header_name,
         credentials_encrypted, credentials_prefix, publish_mode,
         markup_type, markup_value, min_margin_pct, max_unit_price_core,
         daily_publish_limit, default_category, default_delivery_type,
         is_enabled, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(seller_id) DO UPDATE SET
         supplier_id = excluded.supplier_id,
         source_api_url = excluded.source_api_url,
         auth_type = excluded.auth_type,
         auth_header_name = excluded.auth_header_name,
         credentials_encrypted = excluded.credentials_encrypted,
         credentials_prefix = excluded.credentials_prefix,
         publish_mode = excluded.publish_mode,
         markup_type = excluded.markup_type,
         markup_value = excluded.markup_value,
         min_margin_pct = excluded.min_margin_pct,
         max_unit_price_core = excluded.max_unit_price_core,
         daily_publish_limit = excluded.daily_publish_limit,
         default_category = excluded.default_category,
         default_delivery_type = excluded.default_delivery_type,
         is_enabled = excluded.is_enabled,
         updated_at = excluded.updated_at`
    )
    .bind(
      id,
      sellerId,
      supplierId,
      urlCheck.normalizedUrl,
      authTypeRaw,
      authHeaderName,
      credentialsEncrypted,
      credentialsPrefix,
      publishModeRaw,
      markupTypeRaw,
      markupValue,
      minMarginPct,
      maxUnitPriceCore,
      dailyPublishLimit,
      defaultCategory,
      defaultDeliveryRaw,
      isEnabled,
      nowIso,
      nowIso
    )
    .run();

  const saved = await getSellerSourcingConfig(db, sellerId);
  if (!saved) {
    return { ok: false, status: 500, code: 'CONFIG_SAVE_FAILED', error: 'Failed to reload saved configuration.' };
  }
  return { ok: true, config: maskSourcingConfigPublic(saved), rawConfig: saved };
}

async function sendOwnerTelegramHtmlSafe(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string },
  sellerId: string,
  htmlText: string,
  replyMarkup?: Record<string, any>,
  fetchImpl: typeof fetch = fetch
): Promise<{ sent: boolean; chatId: string | null; messageId: string | null }> {
  try {
    const bot = await db
      .prepare(
        `SELECT bot_token_encrypted, owner_notify_chat_id
         FROM seller_telegram_bots
         WHERE seller_id = ? AND is_enabled = 1 AND owner_notify_chat_id IS NOT NULL
         LIMIT 1`
      )
      .bind(sellerId)
      .first<{ bot_token_encrypted?: string; owner_notify_chat_id?: string }>();
    if (!bot?.bot_token_encrypted || !bot?.owner_notify_chat_id) {
      return { sent: false, chatId: null, messageId: null };
    }
    const token = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
    if (!token) return { sent: false, chatId: null, messageId: null };
    const resp = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: String(bot.owner_notify_chat_id),
        text: htmlText.slice(0, 4000),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    const data = (await resp.json().catch(() => null)) as any;
    const msgId = data?.result?.message_id ? String(data.result.message_id) : null;
    return {
      sent: Boolean(resp.ok && data?.ok !== false),
      chatId: String(bot.owner_notify_chat_id),
      messageId: msgId,
    };
  } catch {
    return { sent: false, chatId: null, messageId: null };
  }
}

export async function publishSourcingCandidateViaMcpBridge(params: {
  db: D1Database;
  env: any;
  seller: any;
  candidate: SellerSourcingCandidateRow;
  finalStatus: 'AUTO_PUBLISHED' | 'APPROVED_PUBLISHED';
  actorTag: string;
}): Promise<{ ok: true; productId: string; insertedCodes: number } | { ok: false; code: string; error: string }> {
  const { db, env, seller, candidate, finalStatus, actorTag } = params;
  const nowIso = new Date().toISOString();

  const candExternalUrl = String((candidate as any).external_url || '').trim();
  const upsertRes = await executeSellerMcpToolDirect({
    db,
    env,
    seller,
    toolName: 'seller_upsert_product',
    args: {
      name: candidate.title,
      price_core: Number(candidate.sell_price_core),
      description: candidate.description || '',
      industry_id: candidate.category || 'digital_service',
      product_type: 'digital',
      fulfillment_mode: candidate.delivery_type || 'AUTO_VAULT',
      ...(candExternalUrl ? { external_url: candExternalUrl } : {}),
    },
    scope: 'FULL',
    sandbox: false,
  });

  if (!upsertRes || upsertRes.__mcpToolError || !upsertRes.product?.id) {
    const errCode = String(upsertRes?.code || 'MCP_UPSERT_FAILED');
    const errMsg = String(upsertRes?.message || 'MCP seller_upsert_product failed');
    await db
      .prepare(
        `UPDATE seller_sourcing_candidates
         SET status = 'FAILED', error_message = ?, decision_by = ?, decision_at = ?, updated_at = ?
         WHERE id = ? AND seller_id = ?`
      )
      .bind(errMsg.slice(0, 500), actorTag, nowIso, nowIso, candidate.id, seller.id)
      .run();
    return { ok: false, code: errCode, error: errMsg };
  }

  const productId = String(upsertRes.product.id);
  let insertedCodes = 0;

  if (candidate.stock_codes_encrypted) {
    try {
      const decryptedJson = await decryptCode(candidate.stock_codes_encrypted, env.MARKETPLACE_CODE_KEY);
      const parsed = JSON.parse(decryptedJson);
      const codes = Array.isArray(parsed)
        ? parsed.map((c: any) => String(c ?? '').trim()).filter(Boolean)
        : [];
      if (codes.length > 0) {
        const syncRes = await executeSellerMcpToolDirect({
          db,
          env,
          seller,
          toolName: 'seller_sync_vault_codes',
          args: { product_id: productId, codes },
          scope: 'FULL',
          sandbox: false,
        });
        if (!syncRes || syncRes.__mcpToolError) {
          throw new Error(String(syncRes?.message || syncRes?.code || 'MCP seller_sync_vault_codes failed'));
        }
        insertedCodes = Number(syncRes.inserted_count || 0);
      }
    } catch (syncErr: any) {
      const syncMsg = String(syncErr?.message || syncErr || 'Vault sync error');
      await db
        .prepare(
          `UPDATE seller_sourcing_candidates
           SET status = 'FAILED', published_product_id = ?, error_message = ?, updated_at = ?
           WHERE id = ? AND seller_id = ?`
        )
        .bind(productId, syncMsg.slice(0, 500), nowIso, candidate.id, seller.id)
        .run();
      return { ok: false, code: 'MCP_VAULT_SYNC_FAILED', error: syncMsg };
    }
  }

  await db
    .prepare(
      `UPDATE seller_sourcing_candidates
       SET status = ?, published_product_id = ?, decision_by = ?, decision_at = ?, error_message = NULL, updated_at = ?
       WHERE id = ? AND seller_id = ?`
    )
    .bind(finalStatus, productId, actorTag, nowIso, nowIso, candidate.id, seller.id)
    .run();

  return { ok: true, productId, insertedCodes };
}

export interface SourcingScanResult {
  ok: boolean;
  status?: number;
  code?: string;
  error?: string;
  effectiveMode?: SourcingPublishMode;
  scanned?: number;
  autoPublished?: number;
  queuedApproval?: number;
  dailyLimitDeferred?: number;
  skippedGuard?: number;
  skippedExisting?: number;
  failed?: number;
  candidates?: Array<{
    id: string;
    external_item_id: string;
    title: string;
    sell_price_core: number;
    status: SourcingCandidateStatus;
    published_product_id: string | null;
  }>;
}

export async function runSellerApiSourcingScan(
  db: D1Database,
  env: any,
  sellerId: string,
  options?: {
    fetchImpl?: typeof fetch;
    telegramFetchImpl?: typeof fetch;
    skipDnsCheck?: boolean;
    actorTag?: string;
  }
): Promise<SourcingScanResult> {
  const fetchImpl = options?.fetchImpl || fetch;
  const tgFetchImpl = options?.telegramFetchImpl || fetchImpl;
  const actorTag = options?.actorTag || 'SELLER_SOURCING_SCAN';

  const globalPolicy = await getSourcingBotGlobalPolicy(db);
  if (!globalPolicy.global_enabled) {
    return {
      ok: false,
      status: 403,
      code: 'SOURCING_BOT_GLOBALLY_DISABLED',
      error: 'API Sourcing Bot is globally disabled by administrators.',
    };
  }

  const seller = await db
    .prepare('SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(sellerId)
    .first<any>();
  if (!seller) {
    return { ok: false, status: 404, code: 'SELLER_NOT_FOUND', error: 'Store not found.' };
  }
  const sellerStatus = String(seller.status || '').toUpperCase();
  if (
    Number(seller.fraud_banned || 0) === 1 ||
    sellerStatus === 'BANNED' ||
    sellerStatus === 'SUSPENDED' ||
    sellerStatus === 'REJECTED'
  ) {
    return { ok: false, status: 403, code: 'SELLER_RESTRICTED', error: 'Store is locked or restricted.' };
  }

  const config = await getSellerSourcingConfig(db, sellerId);
  if (!config) {
    return { ok: false, status: 404, code: 'SOURCING_CONFIG_NOT_FOUND', error: 'API sourcing configuration not found.' };
  }
  if (Number(config.admin_locked || 0) === 1) {
    return {
      ok: false,
      status: 403,
      code: 'SOURCING_CONFIG_ADMIN_LOCKED',
      error: config.admin_lock_reason || 'Store Sourcing Bot is temporarily locked by an administrator.',
    };
  }
  if (Number(config.is_enabled || 0) !== 1) {
    return { ok: false, status: 400, code: 'SOURCING_CONFIG_DISABLED', error: 'Sourcing Bot is currently disabled.' };
  }

  const urlCheck = options?.skipDnsCheck
    ? validateOutboundHttpsUrl(config.source_api_url)
    : await validateOutboundHttpsUrlWithDns(config.source_api_url);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    return {
      ok: false,
      status: 400,
      code: 'SSRF_URL_BLOCKED',
      error: `Sourcing URL blocked by SSRF guard: ${urlCheck.reason || 'INVALID_URL'}`,
    };
  }

  let decryptedSecret: string | null = null;
  if (config.credentials_encrypted && config.auth_type !== 'NONE') {
    decryptedSecret = await decryptSupplierSecret(config.credentials_encrypted, env);
  }
  const headers = buildSupplierAuthHeaders(config, decryptedSecret);
  const nowIso = new Date().toISOString();

  let rawPayload: any;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let resp: Response;
    try {
      resp = await fetchImpl(urlCheck.normalizedUrl, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (resp.status >= 300 && resp.status < 400) {
      await db
        .prepare('UPDATE seller_sourcing_configs SET last_synced_at = ?, last_sync_status = ?, last_sync_error = ?, updated_at = ? WHERE id = ?')
        .bind(nowIso, 'ERROR', 'REDIRECT_BLOCKED_SSRF', nowIso, config.id)
        .run();
      return { ok: false, status: 400, code: 'SSRF_REDIRECT_BLOCKED', error: 'Upstream sourcing endpoint returned a 3xx redirect, blocked by SSRF policy.' };
    }
    if (!resp.ok) {
      const errTxt = `HTTP_${resp.status}`;
      await db
        .prepare('UPDATE seller_sourcing_configs SET last_synced_at = ?, last_sync_status = ?, last_sync_error = ?, updated_at = ? WHERE id = ?')
        .bind(nowIso, 'ERROR', errTxt, nowIso, config.id)
        .run();
      return { ok: false, status: 502, code: 'UPSTREAM_API_ERROR', error: `Upstream sourcing API error: ${errTxt}.` };
    }
    // Bound upstream JSON body size (<= 1 MiB) to prevent memory exhaustion on Workers
    const MAX_SOURCING_BODY_BYTES = 1024 * 1024;
    const clHeader = Number(resp.headers.get('content-length') || 0);
    if (Number.isFinite(clHeader) && clHeader > MAX_SOURCING_BODY_BYTES) {
      throw new Error(`UPSTREAM_RESPONSE_TOO_LARGE (${clHeader} bytes > 1 MiB)`);
    }
    const rawBuf = new Uint8Array(await resp.arrayBuffer());
    if (rawBuf.byteLength > MAX_SOURCING_BODY_BYTES) {
      throw new Error(`UPSTREAM_RESPONSE_TOO_LARGE (${rawBuf.byteLength} bytes > 1 MiB)`);
    }
    rawPayload = JSON.parse(new TextDecoder().decode(rawBuf));
  } catch (err: any) {
    const errMsg = String(err?.message || err || 'FETCH_ERROR').slice(0, 300);
    await db
      .prepare('UPDATE seller_sourcing_configs SET last_synced_at = ?, last_sync_status = ?, last_sync_error = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, 'ERROR', errMsg, nowIso, config.id)
      .run();
    return { ok: false, status: 502, code: 'UPSTREAM_FETCH_FAILED', error: errMsg };
  }

  const rawItems: any[] = Array.isArray(rawPayload)
    ? rawPayload
    : Array.isArray(rawPayload?.items)
      ? rawPayload.items
      : Array.isArray(rawPayload?.products)
        ? rawPayload.products
        : Array.isArray(rawPayload?.data)
          ? rawPayload.data
          : [];
  const items = rawItems.slice(0, MAX_ITEMS_PER_SCAN);

  const effectiveMode: SourcingPublishMode =
    config.publish_mode === 'AUTO_PUBLISH' &&
    globalPolicy.allow_auto_publish &&
    Number(config.admin_locked || 0) === 0
      ? 'AUTO_PUBLISH'
      : 'APPROVAL_REQUIRED';

  const todayUtcStart = `${nowIso.slice(0, 10)}T00:00:00.000Z`;
  const publishedTodayRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM seller_sourcing_candidates
       WHERE seller_id = ? AND status IN ('AUTO_PUBLISHED', 'APPROVED_PUBLISHED') AND decision_at >= ?`
    )
    .bind(sellerId, todayUtcStart)
    .first<{ cnt?: number }>();
  let publishedToday = Number(publishedTodayRow?.cnt || 0);

  let autoPublished = 0;
  let queuedApproval = 0;
  let dailyLimitDeferred = 0;
  let skippedGuard = 0;
  let skippedExisting = 0;
  let failed = 0;
  let tgCardsSent = 0;
  const candidateSummaries: NonNullable<SourcingScanResult['candidates']> = [];

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx] || {};
    const externalItemId = String(item.external_item_id ?? item.id ?? item.sku ?? `item_${idx + 1}`).trim().slice(0, 120);
    const title = String(item.title ?? item.name ?? '').trim().slice(0, 120);
    const description = String(item.description ?? '').trim().slice(0, 2000);
    const costCore = Math.round(Number(item.cost_core ?? item.cost ?? item.price ?? 0));
    const category = String(item.category ?? config.default_category ?? 'digital_service').trim().toLowerCase().slice(0, 64) || 'digital_service';
    const reqDelivery = String(item.delivery_type ?? config.default_delivery_type ?? 'AUTO_VAULT').trim().toUpperCase() as SourcingDeliveryType;
    const deliveryType: SourcingDeliveryType = VALID_DELIVERY_TYPES.has(reqDelivery) ? reqDelivery : config.default_delivery_type;

    if (!externalItemId || !title || !Number.isFinite(costCore) || costCore <= 0) {
      skippedGuard++;
      continue;
    }

    const minMarginCore = Math.ceil(costCore * (Number(config.min_margin_pct || 0) / 100));
    const priceRes = calculateResellPrice({
      supplierCostCore: costCore,
      markupType: config.markup_type,
      markupValue: Number(config.markup_value || 0),
      minMarginCore,
    });
    const sellPriceCore = Math.round(priceRes.sellingPriceCore);

    if (
      priceRes.antiLossPaused ||
      !Number.isFinite(sellPriceCore) ||
      sellPriceCore < 1000 ||
      sellPriceCore > Number(config.max_unit_price_core || 5000000)
    ) {
      skippedGuard++;
      continue;
    }

    const existingCand = await db
      .prepare(
        `SELECT id, status FROM seller_sourcing_candidates
         WHERE seller_id = ? AND config_id = ? AND external_item_id = ? LIMIT 1`
      )
      .bind(sellerId, config.id, externalItemId)
      .first<{ id: string; status: SourcingCandidateStatus }>();
    if (
      existingCand &&
      (existingCand.status === 'AUTO_PUBLISHED' ||
        existingCand.status === 'APPROVED_PUBLISHED' ||
        existingCand.status === 'REJECTED')
    ) {
      skippedExisting++;
      continue;
    }

    const rawCodes = Array.isArray(item.codes)
      ? item.codes
      : Array.isArray(item.stock_codes)
        ? item.stock_codes
        : [];
    const cleanCodes = Array.from(
      new Set(rawCodes.map((c: any) => String(c ?? '').trim()).filter(Boolean))
    ).slice(0, MAX_CODES_PER_ITEM);

    let stockCodesEncrypted: string | null = null;
    if (cleanCodes.length > 0) {
      stockCodesEncrypted = await encryptCode(JSON.stringify(cleanCodes), env.MARKETPLACE_CODE_KEY);
    }

    const externalUrl = String(item.external_url ?? item.url ?? item.link ?? '').trim().slice(0, 1024) || null;
    const candidateId = existingCand?.id || makeId('cand');
    const itemIso = new Date().toISOString();

    try {
      await db
        .prepare(
          `INSERT INTO seller_sourcing_candidates (
             id, seller_id, config_id, external_item_id, title, description,
             cost_core, sell_price_core, stock_codes_encrypted, stock_count,
             category, delivery_type, external_url, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?)
           ON CONFLICT(seller_id, config_id, external_item_id) DO UPDATE SET
             title = excluded.title,
             description = excluded.description,
             cost_core = excluded.cost_core,
             sell_price_core = excluded.sell_price_core,
             stock_codes_encrypted = excluded.stock_codes_encrypted,
             stock_count = excluded.stock_count,
             category = excluded.category,
             delivery_type = excluded.delivery_type,
             external_url = excluded.external_url,
             status = 'PENDING_APPROVAL',
             error_message = NULL,
             updated_at = excluded.updated_at`
        )
        .bind(
          candidateId,
          sellerId,
          config.id,
          externalItemId,
          title,
          description,
          costCore,
          sellPriceCore,
          stockCodesEncrypted,
          cleanCodes.length,
          category,
          deliveryType,
          externalUrl,
          itemIso,
          itemIso
        )
        .run();
    } catch (insErr: any) {
      if (!/no such column:\s*external_url/i.test(String(insErr?.message || ''))) {
        throw insErr;
      }
      await db
        .prepare(
          `INSERT INTO seller_sourcing_candidates (
             id, seller_id, config_id, external_item_id, title, description,
             cost_core, sell_price_core, stock_codes_encrypted, stock_count,
             category, delivery_type, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?)
           ON CONFLICT(seller_id, config_id, external_item_id) DO UPDATE SET
             title = excluded.title,
             description = excluded.description,
             cost_core = excluded.cost_core,
             sell_price_core = excluded.sell_price_core,
             stock_codes_encrypted = excluded.stock_codes_encrypted,
             stock_count = excluded.stock_count,
             category = excluded.category,
             delivery_type = excluded.delivery_type,
             status = 'PENDING_APPROVAL',
             error_message = NULL,
             updated_at = excluded.updated_at`
        )
        .bind(
          candidateId,
          sellerId,
          config.id,
          externalItemId,
          title,
          description,
          costCore,
          sellPriceCore,
          stockCodesEncrypted,
          cleanCodes.length,
          category,
          deliveryType,
          itemIso,
          itemIso
        )
        .run();
    }

    const candRow = await db
      .prepare('SELECT * FROM seller_sourcing_candidates WHERE id = ? LIMIT 1')
      .bind(candidateId)
      .first<SellerSourcingCandidateRow>();
    if (!candRow) {
      failed++;
      continue;
    }

    const canAutoNow = effectiveMode === 'AUTO_PUBLISH' && publishedToday < Number(config.daily_publish_limit || 20);
    if (canAutoNow) {
      const claimRes = await db
        .prepare(
          `UPDATE seller_sourcing_candidates
           SET status = 'AUTO_PUBLISHED', decision_by = ?, decision_at = ?, updated_at = ?
           WHERE id = ? AND seller_id = ? AND status = 'PENDING_APPROVAL'`
        )
        .bind(actorTag, itemIso, itemIso, candidateId, sellerId)
        .run();

      if (Number(claimRes?.meta?.changes || 0) === 1) {
        const pubRes = await publishSourcingCandidateViaMcpBridge({
          db,
          env,
          seller,
          candidate: candRow,
          finalStatus: 'AUTO_PUBLISHED',
          actorTag,
        });
        if (pubRes.ok) {
          publishedToday++;
          autoPublished++;
          candidateSummaries.push({
            id: candidateId,
            external_item_id: externalItemId,
            title,
            sell_price_core: sellPriceCore,
            status: 'AUTO_PUBLISHED',
            published_product_id: pubRes.productId,
          });
        } else {
          failed++;
          candidateSummaries.push({
            id: candidateId,
            external_item_id: externalItemId,
            title,
            sell_price_core: sellPriceCore,
            status: 'FAILED',
            published_product_id: null,
          });
        }
        continue;
      }
    }

    if (effectiveMode === 'AUTO_PUBLISH' && publishedToday >= Number(config.daily_publish_limit || 20)) {
      dailyLimitDeferred++;
    }
    queuedApproval++;
    candidateSummaries.push({
      id: candidateId,
      external_item_id: externalItemId,
      title,
      sell_price_core: sellPriceCore,
      status: 'PENDING_APPROVAL',
      published_product_id: null,
    });

    if (tgCardsSent < MAX_TELEGRAM_CARDS_PER_SCAN) {
      const cardHtml =
        `🛰️ <b>New Sourcing Candidate Pending Approval</b>\n` +
        `📦 <b>${escapeHtml(title)}</b>\n` +
        `💰 Cost: <code>${costCore.toLocaleString('en-US')}</code> → Sell Price: <b>${sellPriceCore.toLocaleString('en-US')} CORE</b>\n` +
        `🔑 Attached vault codes: <b>${cleanCodes.length}</b>\n` +
        `🏷️ External ID: <code>${escapeHtml(externalItemId)}</code>`;
      const sent = await sendOwnerTelegramHtmlSafe(
        db,
        env,
        sellerId,
        cardHtml,
        {
          inline_keyboard: [
            [
              { text: '✅ Approve & Publish', callback_data: `src_ok:${candidateId}` },
              { text: '❌ Reject', callback_data: `src_no:${candidateId}` },
            ],
          ],
        },
        tgFetchImpl
      );
      if (sent.sent) {
        tgCardsSent++;
        await db
          .prepare(
            `UPDATE seller_sourcing_candidates
             SET telegram_chat_id = ?, telegram_message_id = ?, updated_at = ?
             WHERE id = ?`
          )
          .bind(sent.chatId, sent.messageId, new Date().toISOString(), candidateId)
          .run()
          .catch(() => {});
      }
    }
  }

  if (autoPublished > 0) {
    const summaryHtml =
      `⚡ <b>Sourcing Bot (AUTO_PUBLISH)</b>\n` +
      `✅ Auto-published <b>${autoPublished}</b> product(s) via MCP bridge.\n` +
      (queuedApproval > 0 ? `⏳ Queued for manual approval (daily limit reached): <b>${queuedApproval}</b>\n` : '') +
      (skippedGuard > 0 ? `🛡️ Filtered by Anti-Loss / Price Cap guard: <b>${skippedGuard}</b>` : '');
    await sendOwnerTelegramHtmlSafe(db, env, sellerId, summaryHtml, undefined, tgFetchImpl).catch(() => {});
  }

  await db
    .prepare(
      `UPDATE seller_sourcing_configs
       SET last_synced_at = ?, last_sync_status = 'OK', last_sync_error = NULL, updated_at = ?
       WHERE id = ?`
    )
    .bind(nowIso, nowIso, config.id)
    .run();

  return {
    ok: true,
    effectiveMode,
    scanned: items.length,
    autoPublished,
    queuedApproval,
    dailyLimitDeferred,
    skippedGuard,
    skippedExisting,
    failed,
    candidates: candidateSummaries,
  };
}

export async function decideSellerSourcingCandidate(
  db: D1Database,
  env: any,
  params: {
    sellerId: string;
    candidateId: string;
    decision: 'APPROVE' | 'REJECT';
    actorTag: string;
  }
): Promise<
  | {
      ok: true;
      candidateId: string;
      status: 'APPROVED_PUBLISHED' | 'REJECTED';
      productId?: string;
      insertedCodes?: number;
      title?: string;
    }
  | { ok: false; status: number; code: string; error: string; alreadyProcessed?: boolean }
> {
  const { sellerId, candidateId, decision, actorTag } = params;
  const nowIso = new Date().toISOString();

  const existing = await db
    .prepare('SELECT * FROM seller_sourcing_candidates WHERE id = ? AND seller_id = ? LIMIT 1')
    .bind(candidateId, sellerId)
    .first<SellerSourcingCandidateRow>();
  if (!existing) {
    return { ok: false, status: 404, code: 'CANDIDATE_NOT_FOUND', error: 'Sourcing candidate not found.' };
  }

  if (decision === 'REJECT') {
    const res = await db
      .prepare(
        `UPDATE seller_sourcing_candidates
         SET status = 'REJECTED', decision_by = ?, decision_at = ?, updated_at = ?
         WHERE id = ? AND seller_id = ? AND status = 'PENDING_APPROVAL'`
      )
      .bind(actorTag, nowIso, nowIso, candidateId, sellerId)
      .run();
    if (Number(res?.meta?.changes || 0) === 0) {
      return {
        ok: false,
        status: 409,
        code: 'CANDIDATE_ALREADY_PROCESSED',
        error: 'This candidate has already been processed.',
        alreadyProcessed: true,
      };
    }
    return { ok: true, candidateId, status: 'REJECTED', title: existing.title };
  }

  const globalPolicy = await getSourcingBotGlobalPolicy(db);
  if (!globalPolicy.global_enabled) {
    return {
      ok: false,
      status: 403,
      code: 'SOURCING_BOT_GLOBALLY_DISABLED',
      error: 'API Sourcing Bot is globally disabled.',
    };
  }

  const config = await getSellerSourcingConfig(db, sellerId);
  if (config && Number(config.admin_locked || 0) === 1) {
    return {
      ok: false,
      status: 403,
      code: 'SOURCING_CONFIG_ADMIN_LOCKED',
      error: config.admin_lock_reason || 'Store sourcing configuration is temporarily locked by an administrator.',
    };
  }

  const seller = await db
    .prepare('SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(sellerId)
    .first<any>();
  if (!seller || Number(seller.fraud_banned || 0) === 1 || ['BANNED', 'SUSPENDED', 'REJECTED'].includes(String(seller.status || '').toUpperCase())) {
    return { ok: false, status: 403, code: 'SELLER_RESTRICTED', error: 'Store is not eligible to publish products.' };
  }

  // Atomic CAS claim prevents double-click duplicate publishing from Telegram or UI
  const claimRes = await db
    .prepare(
      `UPDATE seller_sourcing_candidates
       SET status = 'APPROVED_PUBLISHED', decision_by = ?, decision_at = ?, updated_at = ?
       WHERE id = ? AND seller_id = ? AND status = 'PENDING_APPROVAL'`
    )
    .bind(actorTag, nowIso, nowIso, candidateId, sellerId)
    .run();
  if (Number(claimRes?.meta?.changes || 0) === 0) {
    return {
      ok: false,
      status: 409,
      code: 'CANDIDATE_ALREADY_PROCESSED',
      error: 'This candidate has already been approved or rejected.',
      alreadyProcessed: true,
    };
  }

  const pubRes = await publishSourcingCandidateViaMcpBridge({
    db,
    env,
    seller,
    candidate: existing,
    finalStatus: 'APPROVED_PUBLISHED',
    actorTag,
  });
  if (!pubRes.ok) {
    return { ok: false, status: 500, code: pubRes.code, error: pubRes.error };
  }

  return {
    ok: true,
    candidateId,
    status: 'APPROVED_PUBLISHED',
    productId: pubRes.productId,
    insertedCodes: pubRes.insertedCodes,
    title: existing.title,
  };
}
