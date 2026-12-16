/**
 * Per-Seller Telegram Bot Storefront Service (Serverless 0-VPS on Cloudflare Pages + D1)
 *
 * - Hybrid 2-in-1: Bot Chat instant digital checkout (AUTO_VAULT via SePay QR, MoMo Direct, or 2-step Core Wallet)
 *   + Telegram Mini App deep link (/gian-hang/:slug?product=:id&src=tg_bot) for physical / variant / manual items.
 * - Explicit channel labeling shared as SSOT between Seller Portal and Telegram Bot menus.
 * - Fail-closed security: AES-256-GCM encryption via MARKETPLACE_CODE_KEY, SHA-256 + timing-safe webhook verification,
 *   unique bot token hash + platform-bot hijack protection, atomic db.batch() entry/exit invariant guards,
 *   max 2 concurrent PENDING_PAYMENT orders per Telegram buyer (anti stock-locking DoS), idempotent delivery hook.
 */

import {
  checkAndFreezeBatchIfHighErrorRate,
  decryptCode,
  encryptCode,
  getMarketplaceConfig,
  hashCode,
  readPlatformWalletEnabledStrict,
  recordLedgerTransaction,
} from './marketplace_service';
import { checkAndExpireSellerOrdersD1, logAdminAudit, syncSettingMemoryCacheAfterConfirmedWrite } from './d1_service';
import { syncAffiliatePriceAndStock } from './seller_affiliate_service';
import { evaluateDigitalWatchRules } from './digital_watch_service';
import {
  decryptGatewaySecret,
  evaluateGatewayRateLimit,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import {
  SellerSepayConfigRow,
  buildSepayQrUrl,
  evaluateSellerQrEligibility,
  generateShopQrGroupCode,
} from './seller_sepay_service';
import {
  SellerMomoConfigRow,
  createMomoPaymentSession,
  evaluateSellerMomoEligibility,
} from './seller_momo_service';
import { getEffectiveTelegramConfig } from './telegram_service';
import {
  decideSellerSourcingCandidate,
  getSellerSourcingConfig,
  runSellerApiSourcingScan,
  upsertSellerSourcingConfig,
} from './seller_sourcing_bot_service';

export const SETTING_SELLER_TG_GLOBAL_ENABLED = 'seller_telegram_bot_global_enabled';
export const SETTING_SELLER_TG_REQUIRE_APPROVAL = 'seller_telegram_bot_require_approval';

export const MAX_PENDING_BOT_ORDERS_PER_USER = 2;
export const BOT_ORDER_HOLD_MINUTES = 15;
export const LOW_STOCK_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const TELEGRAM_API_TIMEOUT_MS = 8000;
export const BOT_PRODUCTS_PER_PAGE = 6;
export const TELEGRAM_BOT_TOKEN_REGEX = /^\d{6,15}:[A-Za-z0-9_-]{30,64}$/;
export const PER_CHAT_RATE_WINDOW_MS = 60 * 1000;
export const PER_CHAT_MAX_UPDATES_PER_WINDOW = 20;
export const OWNER_STOCK_SESSION_TTL_MS = 10 * 60 * 1000;
export const OWNER_STOCK_MAX_ITEMS_PER_MSG = 100;
export const OWNER_STOCK_MAX_ITEM_CHARS = 2000;
export const MAX_ACTIVE_STOCK_WATCHES_PER_USER = 10;
export const RESTOCK_NOTIFY_BATCH_LIMIT = 25;

export type SellerBotApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
export type SellerBotLang = 'vi' | 'en';
export type ProductTelegramChannelMode = 'BOT_CHAT_DIRECT' | 'MINI_APP_REDIRECT' | 'HIDDEN';
export type ProductTelegramChannelReason =
  | 'AUTO_VAULT_READY'
  | 'HIDDEN_BY_SELLER'
  | 'AFFILIATE_PRODUCT'
  | 'PHYSICAL_PRODUCT'
  | 'HAS_VARIANTS'
  | 'REQUIRES_BUYER_NOTE'
  | 'MANUAL_FULFILLMENT'
  | 'SUBSCRIPTION_BILLING';

export interface SellerTelegramGlobalPolicy {
  global_enabled: boolean;
  require_approval: boolean;
  state: 'OK' | 'UNINITIALIZED' | 'CORRUPT_DATA' | 'READ_ERROR';
}

export interface SellerTelegramBotRow {
  seller_id: string;
  bot_public_id: string;
  bot_token_encrypted: string;
  bot_token_hash: string;
  bot_token_prefix: string;
  bot_id: string | null;
  bot_username: string;
  bot_display_name: string | null;
  webhook_secret_encrypted: string;
  webhook_secret_hash: string;
  is_enabled: number;
  approval_status: SellerBotApprovalStatus;
  approval_note: string | null;
  approved_by: string | null;
  approved_at: string | null;
  admin_locked: number;
  admin_lock_reason: string | null;
  admin_locked_by: string | null;
  admin_locked_at: string | null;
  default_lang: SellerBotLang;
  welcome_message_vi: string | null;
  welcome_message_en: string | null;
  support_contact: string | null;
  warranty_note_vi: string | null;
  warranty_note_en: string | null;
  channel_url: string | null;
  owner_notify_chat_id: string | null;
  notify_new_order: number;
  notify_low_stock: number;
  webhook_synced_at: string | null;
  last_webhook_at: string | null;
  last_webhook_error: string | null;
  unauth_fail_count_1h: number;
  unauth_fail_window_started_at: string | null;
  total_bot_orders: number;
  total_bot_revenue_vnd: number;
  created_at: string;
  updated_at: string;
}

export interface SellerTelegramProductItem {
  id: string;
  name: string;
  price_core: number;
  product_type: string;
  fulfillment_mode: string;
  billing_mode: string;
  low_stock_threshold: number;
  warranty_hours: number;
  real_stock: number;
  bot_visible: boolean;
  channel_mode: ProductTelegramChannelMode;
  channel_reason: ProductTelegramChannelReason;
  has_variants: boolean;
  requires_buyer_note: boolean;
  is_affiliate: boolean;
  origin_product_id: string | null;
  origin_seller_id: string | null;
  game_slug: string | null;
  cover_url: string | null;
  description: string | null;
}

export interface SellerTelegramServiceEnv {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  fetchImpl?: typeof fetch;
  [k: string]: any;
}

let sellerBotSchemaEnsured = false;

export function resetSellerTelegramSchemaCacheForTest(): void {
  sellerBotSchemaEnsured = false;
}

export async function ensureSellerTelegramBotSchema(db: D1Database): Promise<void> {
  if (sellerBotSchemaEnsured) return;
  // Fast probe: avoid running DDL statements on hot paths when Migrations 0080 + 0081 are already applied
  try {
    const [existingCnt, stcInfo] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
           AND name IN ('seller_telegram_bots', 'seller_telegram_product_overrides', 'seller_telegram_customers', 'seller_telegram_bot_orders', 'seller_telegram_webhook_dedup', 'seller_telegram_link_tokens', 'seller_telegram_owner_sessions', 'seller_telegram_stock_watches')`
        )
        .first<{ cnt: number }>(),
      db.prepare('PRAGMA table_info(seller_telegram_customers)').all<{ name: string }>(),
    ]);
    const stcCols = new Set((stcInfo?.results || []).map((c) => String(c.name || '')));
    if (
      Number(existingCnt?.cnt || 0) === 8 &&
      stcCols.has('rate_window_started_at') &&
      stcCols.has('rate_window_count')
    ) {
      sellerBotSchemaEnsured = true;
      return;
    }
  } catch {
    // Fall through to DDL creation attempt
  }
  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS seller_telegram_bots (
      seller_id TEXT PRIMARY KEY,
      bot_public_id TEXT NOT NULL UNIQUE,
      bot_token_encrypted TEXT NOT NULL,
      bot_token_hash TEXT NOT NULL UNIQUE,
      bot_token_prefix TEXT NOT NULL,
      bot_id TEXT DEFAULT NULL,
      bot_username TEXT NOT NULL,
      bot_display_name TEXT DEFAULT NULL,
      webhook_secret_encrypted TEXT NOT NULL,
      webhook_secret_hash TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      approval_status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
      approval_note TEXT DEFAULT NULL,
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      admin_locked_by TEXT DEFAULT NULL,
      admin_locked_at TEXT DEFAULT NULL,
      default_lang TEXT NOT NULL DEFAULT 'vi' CHECK (default_lang IN ('vi', 'en')),
      welcome_message_vi TEXT DEFAULT NULL,
      welcome_message_en TEXT DEFAULT NULL,
      support_contact TEXT DEFAULT NULL,
      warranty_note_vi TEXT DEFAULT NULL,
      warranty_note_en TEXT DEFAULT NULL,
      channel_url TEXT DEFAULT NULL,
      owner_notify_chat_id TEXT DEFAULT NULL,
      notify_new_order INTEGER NOT NULL DEFAULT 1,
      notify_low_stock INTEGER NOT NULL DEFAULT 1,
      webhook_synced_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      last_webhook_error TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      total_bot_orders INTEGER NOT NULL DEFAULT 0,
      total_bot_revenue_vnd REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stb_approval_locked ON seller_telegram_bots(approval_status, admin_locked, is_enabled, updated_at DESC)',
    `CREATE TABLE IF NOT EXISTS seller_telegram_product_overrides (
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      bot_visible INTEGER NOT NULL DEFAULT 1,
      last_low_stock_alert_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, product_id)
    )`,
    `CREATE TABLE IF NOT EXISTS seller_telegram_customers (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      telegram_username TEXT DEFAULT NULL,
      telegram_first_name TEXT DEFAULT NULL,
      preferred_lang TEXT NOT NULL DEFAULT 'vi' CHECK (preferred_lang IN ('vi', 'en')),
      linked_member_id TEXT DEFAULT NULL,
      linked_at TEXT DEFAULT NULL,
      last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      rate_window_started_at TEXT DEFAULT NULL,
      rate_window_count INTEGER NOT NULL DEFAULT 0,
      UNIQUE(seller_id, telegram_user_id)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stc_seller_member ON seller_telegram_customers(seller_id, linked_member_id)',
    `CREATE TABLE IF NOT EXISTS seller_telegram_bot_orders (
      order_id TEXT PRIMARY KEY,
      parent_order_id TEXT DEFAULT NULL,
      seller_id TEXT NOT NULL,
      bot_public_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      delivery_notify_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_notify_status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
      delivery_notified_at TEXT DEFAULT NULL,
      owner_notify_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (owner_notify_status IN ('PENDING', 'SENDING', 'SENT', 'FAILED')),
      owner_notified_at TEXT DEFAULT NULL,
      last_notify_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stbo_seller_user ON seller_telegram_bot_orders(seller_id, telegram_user_id, created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_stbo_parent ON seller_telegram_bot_orders(parent_order_id)',
    `CREATE TABLE IF NOT EXISTS seller_telegram_webhook_dedup (
      bot_public_id TEXT NOT NULL,
      update_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (bot_public_id, update_id)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stwd_created ON seller_telegram_webhook_dedup(created_at)',
    `CREATE TABLE IF NOT EXISTS seller_telegram_link_tokens (
      token TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      member_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stlt_seller_member ON seller_telegram_link_tokens(seller_id, member_id, expires_at DESC)',
    `CREATE TABLE IF NOT EXISTS seller_telegram_owner_sessions (
      seller_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      action_type TEXT NOT NULL CHECK (action_type IN ('STOCK_LINES', 'STOCK_BLOCK')),
      target_product_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, telegram_chat_id)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stos_expires ON seller_telegram_owner_sessions(expires_at)',
    `CREATE TABLE IF NOT EXISTS seller_telegram_stock_watches (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      lang TEXT NOT NULL DEFAULT 'vi' CHECK (lang IN ('vi', 'en')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'NOTIFIED', 'CANCELLED')),
      notified_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(seller_id, product_id, telegram_user_id)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stsw_seller_product_status ON seller_telegram_stock_watches(seller_id, product_id, status, created_at ASC)',
    'CREATE INDEX IF NOT EXISTS idx_stsw_seller_user ON seller_telegram_stock_watches(seller_id, telegram_user_id, status)',
  ];
  let allOk = true;
  for (const sql of ddlStatements) {
    try {
      await db.prepare(sql).run();
    } catch {
      allOk = false;
    }
  }
  // Idempotently ensure Wave 2 rate-limit columns on existing seller_telegram_customers tables
  try {
    const info = await db.prepare('PRAGMA table_info(seller_telegram_customers)').all<{ name: string }>();
    const cols = new Set((info?.results || []).map((c) => String(c.name || '')));
    if (!cols.has('rate_window_started_at')) {
      await db.prepare('ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_started_at TEXT DEFAULT NULL').run();
    }
    if (!cols.has('rate_window_count')) {
      await db.prepare('ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_count INTEGER NOT NULL DEFAULT 0').run();
    }
  } catch {
    allOk = false;
  }
  if (allOk) {
    sellerBotSchemaEnsured = true;
  }
}

export function validateTelegramBotTokenFormat(rawToken: string): boolean {
  const clean = String(rawToken || '').trim();
  return TELEGRAM_BOT_TOKEN_REGEX.test(clean);
}

export function maskTelegramBotToken(rawToken: string): string {
  const clean = String(rawToken || '').trim();
  if (!clean) return '';
  const colonIdx = clean.indexOf(':');
  if (colonIdx <= 0) return `${clean.slice(0, 4)}***`;
  const botId = clean.slice(0, colonIdx);
  const secretPart = clean.slice(colonIdx + 1);
  if (secretPart.length <= 8) return `${botId}:****`;
  return `${botId}:${secretPart.slice(0, 4)}...${secretPart.slice(-4)}`;
}

export function generateRandomHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function escapeTelegramHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isSafeHttpsUrl(raw?: string | null): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeShortText(raw: unknown, maxLen: number): string | null {
  if (raw === null || raw === undefined) return null;
  const clean = String(raw).trim();
  if (!clean) return null;
  return clean.slice(0, maxLen);
}

function parseVariantsNonEmpty(variantsJson: unknown): boolean {
  if (!variantsJson) return false;
  if (Array.isArray(variantsJson)) return variantsJson.length > 0;
  try {
    const parsed = JSON.parse(String(variantsJson));
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

/**
 * Single Source of Truth (SSOT) classifying where a Seller's product is sold inside Telegram Bot.
 * Used identically by Seller Portal table badges and Telegram Bot inline menus.
 */
export function classifyProductTelegramChannel(
  product: {
    product_type?: string | null;
    fulfillment_mode?: string | null;
    billing_mode?: string | null;
    variants_json?: string | null;
    buyer_note_prompt?: string | null;
    is_affiliate?: number | boolean | null;
  },
  botVisible: boolean = true
): {
  channel_mode: ProductTelegramChannelMode;
  channel_reason: ProductTelegramChannelReason;
  has_variants: boolean;
  requires_buyer_note: boolean;
} {
  const hasVariants = parseVariantsNonEmpty(product.variants_json);
  const requiresBuyerNote = Boolean(String(product.buyer_note_prompt || '').trim());
  const pType = String(product.product_type || 'digital').toLowerCase().trim();
  const fulfillment = String(product.fulfillment_mode || 'AUTO_VAULT').toUpperCase().trim();
  const billing = String(product.billing_mode || 'ONE_TIME').toUpperCase().trim();
  const isAffiliate = Number(product.is_affiliate || 0) === 1;

  if (!botVisible) {
    return {
      channel_mode: 'HIDDEN',
      channel_reason: 'HIDDEN_BY_SELLER',
      has_variants: hasVariants,
      requires_buyer_note: requiresBuyerNote,
    };
  }
  if (isAffiliate) {
    return {
      channel_mode: 'MINI_APP_REDIRECT',
      channel_reason: 'AFFILIATE_PRODUCT',
      has_variants: hasVariants,
      requires_buyer_note: requiresBuyerNote,
    };
  }
  if (pType !== 'digital') {
    return {
      channel_mode: 'MINI_APP_REDIRECT',
      channel_reason: 'PHYSICAL_PRODUCT',
      has_variants: hasVariants,
      requires_buyer_note: requiresBuyerNote,
    };
  }
  if (billing !== 'ONE_TIME') {
    return {
      channel_mode: 'MINI_APP_REDIRECT',
      channel_reason: 'SUBSCRIPTION_BILLING',
      has_variants: hasVariants,
      requires_buyer_note: requiresBuyerNote,
    };
  }
  if (fulfillment !== 'AUTO_VAULT') {
    return {
      channel_mode: 'MINI_APP_REDIRECT',
      channel_reason: 'MANUAL_FULFILLMENT',
      has_variants: hasVariants,
      requires_buyer_note: requiresBuyerNote,
    };
  }
  if (hasVariants) {
    return {
      channel_mode: 'MINI_APP_REDIRECT',
      channel_reason: 'HAS_VARIANTS',
      has_variants: true,
      requires_buyer_note: requiresBuyerNote,
    };
  }
  if (requiresBuyerNote) {
    return {
      channel_mode: 'MINI_APP_REDIRECT',
      channel_reason: 'REQUIRES_BUYER_NOTE',
      has_variants: false,
      requires_buyer_note: true,
    };
  }
  return {
    channel_mode: 'BOT_CHAT_DIRECT',
    channel_reason: 'AUTO_VAULT_READY',
    has_variants: false,
    requires_buyer_note: false,
  };
}

function parseStrictBoolSetting(raw: string): { ok: true; value: boolean } | { ok: false } {
  const s = raw.trim().toLowerCase();
  if (s === 'true' || s === '1') return { ok: true, value: true };
  if (s === 'false' || s === '0') return { ok: true, value: false };
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'boolean') return { ok: true, value: parsed };
  } catch {}
  return { ok: false };
}

/**
 * Authoritative direct-D1 kill-switch reader (bypassCache=true).
 * Distinguishes OK / UNINITIALIZED / CORRUPT_DATA / READ_ERROR and fails closed on corruption or DB errors.
 */
export async function getSellerTelegramBotGlobalPolicy(db: D1Database): Promise<SellerTelegramGlobalPolicy> {
  try {
    const res = await db
      .prepare(
        `SELECT key, value FROM system_settings WHERE key IN (?, ?)`
      )
      .bind(SETTING_SELLER_TG_GLOBAL_ENABLED, SETTING_SELLER_TG_REQUIRE_APPROVAL)
      .all<{ key: string; value: string }>();

    const map = new Map<string, string>();
    for (const row of res?.results || []) {
      if (row && typeof row.key === 'string') {
        map.set(row.key, String(row.value ?? ''));
      }
    }

    if (map.size === 0) {
      return { global_enabled: true, require_approval: true, state: 'UNINITIALIZED' };
    }

    let globalEnabled = true;
    let requireApproval = true;

    if (map.has(SETTING_SELLER_TG_GLOBAL_ENABLED)) {
      const parsed = parseStrictBoolSetting(map.get(SETTING_SELLER_TG_GLOBAL_ENABLED)!);
      if (!parsed.ok) {
        return { global_enabled: false, require_approval: true, state: 'CORRUPT_DATA' };
      }
      globalEnabled = parsed.value;
    }

    if (map.has(SETTING_SELLER_TG_REQUIRE_APPROVAL)) {
      const parsed = parseStrictBoolSetting(map.get(SETTING_SELLER_TG_REQUIRE_APPROVAL)!);
      if (!parsed.ok) {
        return { global_enabled: false, require_approval: true, state: 'CORRUPT_DATA' };
      }
      requireApproval = parsed.value;
    }

    return { global_enabled: globalEnabled, require_approval: requireApproval, state: 'OK' };
  } catch {
    return { global_enabled: false, require_approval: true, state: 'READ_ERROR' };
  }
}

export async function setSellerTelegramBotGlobalPolicy(
  db: D1Database,
  patch: { global_enabled?: boolean; require_approval?: boolean }
): Promise<SellerTelegramGlobalPolicy> {
  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  if (typeof patch.global_enabled === 'boolean') {
    stmts.push(
      db
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .bind(SETTING_SELLER_TG_GLOBAL_ENABLED, patch.global_enabled ? 'true' : 'false', nowIso)
    );
  }
  if (typeof patch.require_approval === 'boolean') {
    stmts.push(
      db
        .prepare(
          `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
        )
        .bind(SETTING_SELLER_TG_REQUIRE_APPROVAL, patch.require_approval ? 'true' : 'false', nowIso)
    );
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
    if (typeof patch.global_enabled === 'boolean') {
      syncSettingMemoryCacheAfterConfirmedWrite(SETTING_SELLER_TG_GLOBAL_ENABLED, patch.global_enabled);
    }
    if (typeof patch.require_approval === 'boolean') {
      syncSettingMemoryCacheAfterConfirmedWrite(SETTING_SELLER_TG_REQUIRE_APPROVAL, patch.require_approval);
    }
  }
  return getSellerTelegramBotGlobalPolicy(db);
}

export async function isPlatformOfficialBotToken(
  env: SellerTelegramServiceEnv,
  rawToken: string
): Promise<boolean> {
  const clean = String(rawToken || '').trim();
  if (!clean) return false;
  if (env.TELEGRAM_BOT_TOKEN && timingSafeEqualStr(clean, String(env.TELEGRAM_BOT_TOKEN).trim())) {
    return true;
  }
  try {
    const eff = await getEffectiveTelegramConfig(env as any);
    if (eff?.bot_token && timingSafeEqualStr(clean, String(eff.bot_token).trim())) {
      return true;
    }
  } catch {}
  return false;
}

export interface TelegramApiCallResult<T = any> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

export async function callSellerTelegramApi<T = any>(
  botToken: string,
  method: string,
  payload?: Record<string, any>,
  fetchImpl: typeof fetch = fetch
): Promise<TelegramApiCallResult<T>> {
  const clean = String(botToken || '').trim();
  if (!clean) {
    return { ok: false, description: 'Missing Telegram bot token' };
  }
  const url = `https://api.telegram.org/bot${clean}/${method}`;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
      signal: AbortSignal.timeout(TELEGRAM_API_TIMEOUT_MS),
    });
    const data = (await res.json().catch(() => null)) as any;
    if (!data || typeof data !== 'object') {
      return { ok: false, error_code: res.status, description: `Invalid Telegram response (HTTP ${res.status})` };
    }
    return {
      ok: Boolean(data.ok),
      result: data.result as T,
      description: typeof data.description === 'string' ? data.description : undefined,
      error_code: typeof data.error_code === 'number' ? data.error_code : res.status,
    };
  } catch (err: any) {
    return { ok: false, description: err?.message || 'Telegram network request failed' };
  }
}

export async function telegramGetMe(botToken: string, fetchImpl: typeof fetch = fetch) {
  return callSellerTelegramApi<{ id: number; is_bot: boolean; first_name: string; username?: string }>(
    botToken,
    'getMe',
    {},
    fetchImpl
  );
}

export async function telegramSetWebhook(
  botToken: string,
  webhookUrl: string,
  secretToken: string,
  fetchImpl: typeof fetch = fetch
) {
  return callSellerTelegramApi<boolean>(
    botToken,
    'setWebhook',
    {
      url: webhookUrl,
      secret_token: secretToken,
      allowed_updates: ['message', 'callback_query'],
      max_connections: 40,
    },
    fetchImpl
  );
}

export async function telegramDeleteWebhook(
  botToken: string,
  dropPending = false,
  fetchImpl: typeof fetch = fetch
) {
  return callSellerTelegramApi<boolean>(
    botToken,
    'deleteWebhook',
    { drop_pending_updates: dropPending },
    fetchImpl
  );
}

export async function telegramGetWebhookInfo(botToken: string, fetchImpl: typeof fetch = fetch) {
  return callSellerTelegramApi<{
    url?: string;
    has_custom_certificate?: boolean;
    pending_update_count?: number;
    last_error_date?: number;
    last_error_message?: string;
    max_connections?: number;
  }>(botToken, 'getWebhookInfo', {}, fetchImpl);
}

export async function telegramSetChatMenuButton(
  botToken: string,
  text: string,
  webAppUrl: string,
  fetchImpl: typeof fetch = fetch
) {
  return callSellerTelegramApi<boolean>(
    botToken,
    'setChatMenuButton',
    {
      menu_button: {
        type: 'web_app',
        text: text.slice(0, 32),
        web_app: { url: webAppUrl },
      },
    },
    fetchImpl
  );
}

export async function telegramSendMessage(
  botToken: string,
  chatId: string | number,
  htmlText: string,
  replyMarkup?: Record<string, any>,
  fetchImpl: typeof fetch = fetch
) {
  return callSellerTelegramApi(
    botToken,
    'sendMessage',
    {
      chat_id: String(chatId),
      text: htmlText.slice(0, 4000),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    },
    fetchImpl
  );
}

export async function telegramSendPhoto(
  botToken: string,
  chatId: string | number,
  photoUrl: string,
  captionHtml: string,
  replyMarkup?: Record<string, any>,
  fetchImpl: typeof fetch = fetch
) {
  return callSellerTelegramApi(
    botToken,
    'sendPhoto',
    {
      chat_id: String(chatId),
      photo: photoUrl,
      caption: captionHtml.slice(0, 1000),
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    },
    fetchImpl
  );
}

export async function telegramAnswerCallbackQuery(
  botToken: string,
  callbackQueryId: string,
  text?: string,
  showAlert = false,
  fetchImpl: typeof fetch = fetch
) {
  return callSellerTelegramApi(
    botToken,
    'answerCallbackQuery',
    {
      callback_query_id: callbackQueryId,
      ...(text ? { text: text.slice(0, 180) } : {}),
      show_alert: showAlert,
    },
    fetchImpl
  );
}

export function buildSellerWebhookUrl(origin: string, botPublicId: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/api/webhooks/telegram/seller/${encodeURIComponent(botPublicId)}`;
}

export function buildSellerMiniAppUrl(
  origin: string,
  sellerSlug: string,
  lang: SellerBotLang = 'vi',
  productId?: string | null
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const prefix = lang === 'en' ? '/en' : '';
  const query = new URLSearchParams({ src: 'tg_bot' });
  if (productId) query.set('product', String(productId));
  return `${cleanOrigin}${prefix}/gian-hang/${encodeURIComponent(sellerSlug)}?${query.toString()}`;
}

export async function syncBotWebhookAndMenu(params: {
  db: D1Database;
  env: SellerTelegramServiceEnv;
  bot: SellerTelegramBotRow;
  sellerSlug: string;
  origin: string;
}): Promise<{ ok: boolean; webhook_ok: boolean; menu_ok: boolean; error?: string }> {
  const { db, env, bot, sellerSlug, origin } = params;
  const fetchImpl = env.fetchImpl || fetch;
  const nowIso = new Date().toISOString();

  let botToken = '';
  let webhookSecret = '';
  try {
    botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
    webhookSecret = await decryptGatewaySecret(bot.webhook_secret_encrypted, env.MARKETPLACE_CODE_KEY);
  } catch (err: any) {
    const errMsg = err?.message || 'Failed to decrypt bot credentials';
    await db
      .prepare('UPDATE seller_telegram_bots SET last_webhook_error = ?, updated_at = ? WHERE seller_id = ?')
      .bind(errMsg.slice(0, 300), nowIso, bot.seller_id)
      .run()
      .catch(() => {});
    return { ok: false, webhook_ok: false, menu_ok: false, error: errMsg };
  }

  const webhookUrl = buildSellerWebhookUrl(origin, bot.bot_public_id);
  const whRes = await telegramSetWebhook(botToken, webhookUrl, webhookSecret, fetchImpl);
  const miniAppUrl = buildSellerMiniAppUrl(origin, sellerSlug, bot.default_lang || 'vi');
  const menuLabel = bot.default_lang === 'en' ? 'Open Store' : 'Mở Gian Hàng';
  const menuRes = whRes.ok
    ? await telegramSetChatMenuButton(botToken, menuLabel, miniAppUrl, fetchImpl)
    : { ok: false, description: 'Skipped because setWebhook failed' };

  await db
    .prepare(
      `UPDATE seller_telegram_bots
       SET webhook_synced_at = CASE WHEN ? = 1 THEN ? ELSE webhook_synced_at END,
           last_webhook_error = ?,
           updated_at = ?
       WHERE seller_id = ?`
    )
    .bind(
      whRes.ok ? 1 : 0,
      nowIso,
      whRes.ok ? null : (whRes.description || 'setWebhook failed').slice(0, 300),
      nowIso,
      bot.seller_id
    )
    .run()
    .catch(() => {});

  return {
    ok: whRes.ok,
    webhook_ok: whRes.ok,
    menu_ok: menuRes.ok,
    error: whRes.ok ? undefined : whRes.description,
  };
}

export async function disconnectBotWebhookSafe(params: {
  db: D1Database;
  env: SellerTelegramServiceEnv;
  bot: SellerTelegramBotRow;
  dropPending?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const { db, env, bot, dropPending = false } = params;
  const fetchImpl = env.fetchImpl || fetch;
  try {
    const botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
    const delRes = await telegramDeleteWebhook(botToken, dropPending, fetchImpl);
    if (!delRes.ok) {
      await db
        .prepare('UPDATE seller_telegram_bots SET last_webhook_error = ?, updated_at = ? WHERE seller_id = ?')
        .bind((delRes.description || 'deleteWebhook failed').slice(0, 300), new Date().toISOString(), bot.seller_id)
        .run()
        .catch(() => {});
      return { ok: false, error: delRes.description };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'deleteWebhook failed' };
  }
}

export async function recordSellerBotAuthFailure(
  db: D1Database,
  bot: Pick<SellerTelegramBotRow, 'seller_id' | 'unauth_fail_count_1h' | 'unauth_fail_window_started_at' | 'updated_at'>,
  nowIso = new Date().toISOString()
): Promise<number> {
  const rateState = evaluateGatewayRateLimit(bot, Date.parse(nowIso));
  const nextCount = rateState.windowActive ? Number(bot.unauth_fail_count_1h || 0) + 1 : 1;
  const nextWindowStart = rateState.windowActive
    ? bot.unauth_fail_window_started_at || bot.updated_at || nowIso
    : nowIso;
  await db
    .prepare(
      `UPDATE seller_telegram_bots
       SET unauth_fail_count_1h = ?,
           unauth_fail_window_started_at = ?,
           updated_at = ?
       WHERE seller_id = ?`
    )
    .bind(nextCount, nextWindowStart, nowIso, bot.seller_id)
    .run()
    .catch(() => {});
  return nextCount;
}

export async function listSellerProductsWithTelegramChannels(
  db: D1Database,
  sellerId: string
): Promise<SellerTelegramProductItem[]> {
  const [prodRes, stockRes, ovRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, name, price_core, product_type, fulfillment_mode, billing_mode,
                variants_json, buyer_note_prompt, stock_quantity, low_stock_threshold,
                warranty_hours, is_affiliate, origin_product_id, origin_seller_id,
                game_slug, cover_url, description
         FROM seller_products
         WHERE seller_id = ?
           AND status IN ('APPROVED', 'ACTIVE')
           AND COALESCE(is_paused, 0) = 0
           AND deleted_at IS NULL
         ORDER BY COALESCE(is_featured, 0) DESC, created_at DESC
         LIMIT 200`
      )
      .bind(sellerId)
      .all<any>(),
    db
      .prepare(
        `SELECT product_id, COUNT(*) AS in_stock_cnt
         FROM seller_codes
         WHERE seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
         GROUP BY product_id`
      )
      .bind(sellerId)
      .all<{ product_id: string; in_stock_cnt: number }>(),
    db
      .prepare(
        `SELECT product_id, bot_visible
         FROM seller_telegram_product_overrides
         WHERE seller_id = ?`
      )
      .bind(sellerId)
      .all<{ product_id: string; bot_visible: number }>(),
  ]);

  const stockMap = new Map<string, number>();
  for (const r of stockRes?.results || []) {
    stockMap.set(String(r.product_id), Number(r.in_stock_cnt || 0));
  }
  const ovMap = new Map<string, boolean>();
  for (const r of ovRes?.results || []) {
    ovMap.set(String(r.product_id), Number(r.bot_visible) !== 0);
  }

  return (prodRes?.results || []).map((p: any) => {
    const botVisible = ovMap.has(String(p.id)) ? ovMap.get(String(p.id))! : true;
    const cls = classifyProductTelegramChannel(p, botVisible);
    const isDigitalAuto =
      String(p.product_type || 'digital').toLowerCase() === 'digital' &&
      String(p.fulfillment_mode || 'AUTO_VAULT').toUpperCase() === 'AUTO_VAULT';
    const realStock = isDigitalAuto
      ? stockMap.get(String(p.id)) ?? 0
      : Math.max(0, Number(p.stock_quantity || 0));

    return {
      id: String(p.id),
      name: String(p.name || ''),
      price_core: Math.max(0, Math.round(Number(p.price_core || 0))),
      product_type: String(p.product_type || 'digital').toLowerCase(),
      fulfillment_mode: String(p.fulfillment_mode || 'AUTO_VAULT').toUpperCase(),
      billing_mode: String(p.billing_mode || 'ONE_TIME').toUpperCase(),
      low_stock_threshold: Math.max(0, Number(p.low_stock_threshold ?? 2)),
      warranty_hours: Math.max(0, Number(p.warranty_hours ?? 24)),
      real_stock: realStock,
      bot_visible: botVisible,
      channel_mode: cls.channel_mode,
      channel_reason: cls.channel_reason,
      has_variants: cls.has_variants,
      requires_buyer_note: cls.requires_buyer_note,
      is_affiliate: Number(p.is_affiliate || 0) === 1,
      origin_product_id: p.origin_product_id ? String(p.origin_product_id) : null,
      origin_seller_id: p.origin_seller_id ? String(p.origin_seller_id) : null,
      game_slug: p.game_slug ? String(p.game_slug) : null,
      cover_url: p.cover_url ? String(p.cover_url) : null,
      description: p.description ? String(p.description) : null,
    };
  });
}

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')}đ`;
}

function formatCoreLabel(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} Core`;
}

function channelBadgeText(mode: ProductTelegramChannelMode, lang: SellerBotLang): string {
  if (mode === 'BOT_CHAT_DIRECT') {
    return lang === 'en'
      ? '⚡ Bot Chat (Instant auto-code delivery)'
      : '⚡ Bán trực tiếp tại Chat Bot (Giao mã tự động)';
  }
  if (mode === 'MINI_APP_REDIRECT') {
    return lang === 'en'
      ? '🛒 Store Mini App (Variants / Note / Shipping)'
      : '🛒 Mở Gian hàng Mini App (Biến thể / Ghi chú / Giao hàng)';
  }
  return lang === 'en' ? '🚫 Hidden from Bot' : '🚫 Đang ẩn khỏi Bot';
}

export async function createTelegramBotDirectOrder(params: {
  db: D1Database;
  env: SellerTelegramServiceEnv;
  bot: SellerTelegramBotRow;
  seller: { id: string; name: string; slug: string; owner_member_id: string };
  product: SellerTelegramProductItem;
  customer: {
    telegram_user_id: string;
    telegram_chat_id: string;
    telegram_username?: string | null;
    telegram_first_name?: string | null;
    linked_member_id?: string | null;
  };
  paymentMethod: 'QR_SEPAY' | 'MOMO_DIRECT' | 'CORE';
  origin: string;
}): Promise<
  | {
      ok: true;
      orderId: string;
      parentOrderId: string;
      orderCode: string;
      groupCode: string | null;
      amountVnd: number;
      expiresAt: string;
      paymentMethod: 'QR_SEPAY' | 'MOMO_DIRECT' | 'CORE';
      qrUrl?: string;
      bankName?: string;
      accountNumber?: string;
      accountHolder?: string;
      momoPayUrl?: string;
      momoQrUrl?: string | null;
      deliveredCode?: string;
    }
  | {
      ok: false;
      code: string;
      message_vi: string;
      message_en: string;
    }
> {
  const { db, env, bot, seller, product, customer, paymentMethod, origin } = params;
  const fetchImpl = env.fetchImpl || fetch;

  if (product.channel_mode !== 'BOT_CHAT_DIRECT') {
    return {
      ok: false,
      code: 'MINI_APP_ONLY_PRODUCT',
      message_vi: 'Sản phẩm này bán qua Gian hàng Mini App (có biến thể/ghi chú/giao hàng). Vui lòng bấm nút Mở Gian hàng bên dưới.',
      message_en: 'This item is sold via the Store Mini App (variants/notes/shipping). Please tap Open Store below.',
    };
  }
  if (product.price_core <= 0) {
    return {
      ok: false,
      code: 'INVALID_PRICE',
      message_vi: 'Giá sản phẩm không hợp lệ.',
      message_en: 'Invalid product price.',
    };
  }
  if (product.is_affiliate) {
    return {
      ok: false,
      code: 'AFFILIATE_USE_MINIAPP',
      message_vi: 'Sản phẩm liên shop hiện chỉ hỗ trợ đặt qua nút Mở Gian hàng Mini App.',
      message_en: 'Inter-shop affiliate items are currently checked out via the Store Mini App.',
    };
  }

  // Expire any stale orders belonging to this buyer before enforcing pending cap
  const oldPending = await db
    .prepare(
      `SELECT so.id FROM seller_telegram_bot_orders stbo
       JOIN seller_orders so ON so.id = stbo.order_id
       WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL`
    )
    .bind(seller.id, customer.telegram_user_id)
    .all<{ id: string }>();
  for (const row of oldPending?.results || []) {
    await checkAndExpireSellerOrdersD1(db, row.id).catch(() => {});
  }

  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + BOT_ORDER_HOLD_MINUTES * 60 * 1000).toISOString();
  const buyerDisplayName = customer.telegram_username
    ? `@${customer.telegram_username} (Telegram)`
    : `${customer.telegram_first_name || 'Telegram'} (${customer.telegram_user_id})`;

  // Branch A: Linked Member 2-Step Core Wallet Purchase (immediate atomic debit + decrypt + deliver)
  if (paymentMethod === 'CORE') {
    const walletGate = await readPlatformWalletEnabledStrict(db);
    if (!walletGate.enabled) {
      return {
        ok: false,
        code: 'PLATFORM_WALLET_DISABLED',
        message_vi: 'Ví của sàn hiện đang tạm tắt. Vui lòng chọn VietQR SePay hoặc MoMo.',
        message_en: 'Platform wallet is currently disabled. Please pay via VietQR SePay or MoMo.',
      };
    }
    if (!customer.linked_member_id) {
      return {
        ok: false,
        code: 'MEMBER_NOT_LINKED',
        message_vi: 'Bạn cần liên kết tài khoản Universal Mall trước khi thanh toán bằng Ví Core.',
        message_en: 'Please link your Universal Mall account before paying with Core Wallet.',
      };
    }
    if (
      String(customer.linked_member_id) === String(seller.owner_member_id) ||
      (bot.owner_notify_chat_id && String(customer.telegram_chat_id) === String(bot.owner_notify_chat_id).trim())
    ) {
      return {
        ok: false,
        code: 'SELF_PURCHASE_FORBIDDEN',
        message_vi: 'Chủ gian hàng không được phép tự mua sản phẩm của chính gian hàng mình bằng Ví Core.',
        message_en: 'Shop owners cannot purchase products from their own store via Core Wallet.',
      };
    }
    if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
      return {
        ok: false,
        code: 'SERVER_MISCONFIGURED',
        message_vi: 'Hệ thống kho mã tạm thời chưa sẵn sàng. Vui lòng thử lại sau.',
        message_en: 'Code vault encryption is temporarily unavailable. Please try again later.',
      };
    }

    const [memberRow, codeRow] = await Promise.all([
      db
        .prepare('SELECT id, email, username, balance, status FROM members WHERE id = ? LIMIT 1')
        .bind(customer.linked_member_id)
        .first<{ id: string; email: string; username: string | null; balance: number; status: string | null }>(),
      db
        .prepare(
          `SELECT id, code_encrypted FROM seller_codes
           WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
           ORDER BY created_at ASC LIMIT 1`
        )
        .bind(seller.id, product.id)
        .first<{ id: string; code_encrypted: string }>(),
    ]);

    if (!memberRow) {
      return {
        ok: false,
        code: 'MEMBER_NOT_FOUND',
        message_vi: 'Không tìm thấy tài khoản Universal Mall đã liên kết.',
        message_en: 'Linked Universal Mall account not found.',
      };
    }
    if (String(memberRow.status || '').toUpperCase() === 'BANNED') {
      return {
        ok: false,
        code: 'MEMBER_BANNED',
        message_vi: 'Tài khoản Universal Mall của bạn hiện đang bị khóa, không thể thanh toán Ví Core.',
        message_en: 'Your Universal Mall account is banned and cannot spend Core Wallet balance.',
      };
    }
    const balanceBefore = Math.round(Number(memberRow.balance || 0));
    if (balanceBefore < product.price_core) {
      return {
        ok: false,
        code: 'INSUFFICIENT_CORE_BALANCE',
        message_vi: `Số dư Ví Core hiện tại (${formatCoreLabel(balanceBefore)}) không đủ để mua (${formatCoreLabel(product.price_core)}).`,
        message_en: `Your Core Wallet balance (${formatCoreLabel(balanceBefore)}) is insufficient (${formatCoreLabel(product.price_core)} required).`,
      };
    }
    if (!codeRow) {
      return {
        ok: false,
        code: 'OUT_OF_STOCK',
        message_vi: 'Sản phẩm hiện đã hết mã trong kho. Vui lòng chọn sản phẩm khác.',
        message_en: 'This item is currently out of stock.',
      };
    }

    let plainCode = '';
    try {
      plainCode = await decryptCode(codeRow.code_encrypted, env.MARKETPLACE_CODE_KEY);
    } catch {
      return {
        ok: false,
        code: 'CODE_DECRYPT_ERROR',
        message_vi: 'Không thể giải mã sản phẩm từ kho. Vui lòng báo chủ shop.',
        message_en: 'Unable to decrypt vault code. Please contact the shop owner.',
      };
    }

    const orderId = `tgb_${Date.now()}_${generateRandomHex(4)}`;
    const parentOrderId = `tgpo_${Date.now()}_${generateRandomHex(4)}`;
    const orderCode = `ORD-TG-${String(Date.now()).slice(-6)}-${generateRandomHex(3).toUpperCase()}`;
    const parentOrderCode = `PO-TG-${String(Date.now()).slice(-6)}-${generateRandomHex(3).toUpperCase()}`;
    const wtId = `wt_tg_${Date.now()}_${generateRandomHex(4)}`;
    // Escrow contract (matching pay-core.ts & escrow_service.ts): HOLD records gross price_core; fee_core = 0 until release
    const holdHours = Math.max(1, Number(product.warranty_hours || 24));
    const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
    const balanceAfter = balanceBefore - product.price_core;

    try {
      await db.batch([
        // Entry invariant guard: exact balance snapshot (prevents stale wallet_transactions audit), non-BANNED member,
        // live product status/unpaused/price match, AND selected code is still IN_STOCK
        db
          .prepare(
            `SELECT CASE WHEN (
               (SELECT balance FROM members WHERE id = ?) = ?
               AND (SELECT balance FROM members WHERE id = ?) >= ?
               AND (SELECT UPPER(COALESCE(status, '')) FROM members WHERE id = ?) <> 'BANNED'
               AND (SELECT status FROM seller_products WHERE id = ? AND deleted_at IS NULL) IN ('APPROVED', 'ACTIVE')
               AND COALESCE((SELECT is_paused FROM seller_products WHERE id = ?), 0) = 0
               AND (SELECT price_core FROM seller_products WHERE id = ?) = ?
               AND (SELECT status FROM seller_codes WHERE id = ? AND deleted_at IS NULL) = 'IN_STOCK'
             ) THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(
            memberRow.id,
            balanceBefore,
            memberRow.id,
            product.price_core,
            memberRow.id,
            product.id,
            product.id,
            product.id,
            product.price_core,
            codeRow.id
          ),
        db
          .prepare('UPDATE members SET balance = balance - ? WHERE id = ? AND balance = ? AND balance >= ?')
          .bind(product.price_core, memberRow.id, balanceBefore, product.price_core),
        db
          .prepare(
            `UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
             WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
          )
          .bind(orderId, nowIso, nowIso, codeRow.id),
        db
          .prepare(
            `INSERT INTO seller_parent_orders (
               id, parent_order_code, buyer_member_id, buyer_email, total_amount,
               payment_method, payment_channel, status, expires_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, 'CORE', 'CORE', 'PAID', ?, ?, ?)`
          )
          .bind(parentOrderId, parentOrderCode, memberRow.id, memberRow.email, product.price_core, expiresIso, nowIso, nowIso),
        db
          .prepare(
            `INSERT INTO seller_orders (
               id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
               seller_id, product_id, product_name, game_slug, code_id, delivered_code,
               price_core, fee_core, status, payment_method, payment_channel, product_type,
               hold_until, expires_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'PAID', 'CORE', 'CORE', 'digital', ?, ?, ?, ?)`
          )
          .bind(
            orderId,
            orderCode,
            parentOrderId,
            memberRow.id,
            buyerDisplayName,
            memberRow.email,
            seller.id,
            product.id,
            product.name,
            product.game_slug || 'universal-mall',
            codeRow.id,
            plainCode,
            product.price_core,
            holdUntil,
            expiresIso,
            nowIso,
            nowIso
          ),
        db
          .prepare(
            `INSERT INTO wallet_transactions (
               id, member_id, member_email, type, amount, balance_before, balance_after,
               order_id, description, status, created_at
             ) VALUES (?, ?, ?, 'PURCHASE', ?, ?, ?, ?, ?, 'COMPLETED', ?)`
          )
          .bind(
            wtId,
            memberRow.id,
            memberRow.email,
            -product.price_core,
            balanceBefore,
            balanceAfter,
            orderId,
            `Mua qua Bot Telegram @${bot.bot_username}: ${product.name} (${orderCode})`,
            nowIso
          ),
        db
          .prepare(
            `INSERT INTO seller_telegram_bot_orders (
               order_id, parent_order_id, seller_id, bot_public_id,
               telegram_user_id, telegram_chat_id,
               delivery_notify_status, delivery_notified_at,
               owner_notify_status, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, 'SENT', ?, 'PENDING', ?, ?)`
          )
          .bind(
            orderId,
            parentOrderId,
            seller.id,
            bot.bot_public_id,
            customer.telegram_user_id,
            customer.telegram_chat_id,
            nowIso,
            nowIso,
            nowIso
          ),
        db
          .prepare(
            `UPDATE seller_telegram_bots
             SET total_bot_orders = total_bot_orders + 1,
                 total_bot_revenue_vnd = total_bot_revenue_vnd + ?,
                 updated_at = ?
             WHERE seller_id = ?`
          )
          .bind(product.price_core, nowIso, seller.id),
        // Exit invariant guard: code MUST now belong to this order as SOLD
        db
          .prepare(
            `SELECT CASE WHEN (
               (SELECT status FROM seller_codes WHERE id = ?) = 'SOLD'
               AND (SELECT order_id FROM seller_codes WHERE id = ?) = ?
             ) THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(codeRow.id, codeRow.id, orderId),
      ]);
    } catch {
      return {
        ok: false,
        code: 'CONCURRENT_CONFLICT',
        message_vi: 'Kho mã hoặc số dư vừa thay đổi đồng thời. Vui lòng thử bấm lại.',
        message_en: 'Inventory or wallet balance changed concurrently. Please try again.',
      };
    }

    // Escrow HOLD records FULL gross price_core with idempotencyId (fee deducted at escrow release)
    try {
      const ledgerRes = await recordLedgerTransaction(db, {
        sellerId: seller.id,
        orderId,
        type: 'HOLD',
        amountCore: product.price_core,
        actor: 'telegram_bot_core',
        reason: `Đơn Bot Telegram ${orderCode} (Ví Core, tạm giữ toàn bộ giá trị đơn)`,
        idempotencyId: `ledg_hold_${orderId}`,
      });
      if (!ledgerRes?.success) {
        await logAdminAudit(db, {
          actorName: 'telegram_bot_core',
          action: 'TELEGRAM_BOT_CORE_LEDGER_HOLD_FAILED',
          targetId: orderId,
          severity: 'CRITICAL',
          details: { sellerId: seller.id, orderCode, priceCore: product.price_core, error: ledgerRes?.error || 'unknown' },
        });
      }
    } catch (ledgerErr: any) {
      await logAdminAudit(db, {
        actorName: 'telegram_bot_core',
        action: 'TELEGRAM_BOT_CORE_LEDGER_HOLD_EXCEPTION',
        targetId: orderId,
        severity: 'CRITICAL',
        details: { sellerId: seller.id, orderCode, priceCore: product.price_core, error: String(ledgerErr?.message || ledgerErr) },
      });
    }

    // Notify seller owner & check low stock asynchronously (non-blocking)
    await notifySellerTelegramBotOrderSettled(db, env, {
      sellerId: seller.id,
      orders: [
        {
          id: orderId,
          order_code: orderCode,
          product_id: product.id,
          product_name: product.name,
          price_core: product.price_core,
          buyer_name: buyerDisplayName,
          delivered_code: plainCode,
        },
      ],
      paymentChannel: 'CORE',
      skipBuyerDelivery: true,
    }).catch(() => {});

    return {
      ok: true,
      orderId,
      parentOrderId,
      orderCode,
      groupCode: null,
      amountVnd: product.price_core,
      expiresAt: expiresIso,
      paymentMethod: 'CORE',
      deliveredCode: plainCode,
    };
  }

  // Branch B: Direct SePay VietQR or Direct MoMo (works for BOTH Guest Telegram & linked members)
  const [mConfig, sepayCfg, momoCfg, pendingCntRow] = await Promise.all([
    getMarketplaceConfig(db),
    db
      .prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerSepayConfigRow>(),
    db
      .prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerMomoConfigRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM seller_telegram_bot_orders stbo
         JOIN seller_orders so ON so.id = stbo.order_id
         WHERE stbo.seller_id = ?
           AND stbo.telegram_user_id = ?
           AND so.status = 'PENDING_PAYMENT'
           AND so.deleted_at IS NULL`
      )
      .bind(seller.id, customer.telegram_user_id)
      .first<{ cnt: number }>(),
  ]);

  if (Number(pendingCntRow?.cnt || 0) >= MAX_PENDING_BOT_ORDERS_PER_USER) {
    return {
      ok: false,
      code: 'MAX_PENDING_ORDERS_REACHED',
      message_vi: `Bạn đang có ${MAX_PENDING_BOT_ORDERS_PER_USER} đơn chờ thanh toán chưa hoàn tất. Vui lòng thanh toán hoặc vào /orders hủy đơn cũ trước khi tạo đơn mới.`,
      message_en: `You already have ${MAX_PENDING_BOT_ORDERS_PER_USER} unpaid pending orders. Please pay or cancel an existing order in /orders first.`,
    };
  }

  if (paymentMethod === 'QR_SEPAY') {
    const elig = evaluateSellerQrEligibility({
      sepayConfig: sepayCfg,
      marketplaceConfig: mConfig,
      isAffiliate: false,
    });
    if (!elig.eligible || !sepayCfg) {
      return {
        ok: false,
        code: elig.reason || 'SEPAY_UNAVAILABLE',
        message_vi: 'Shop chưa kích hoạt VietQR SePay trực tiếp. Vui lòng chọn phương thức khác hoặc mở Gian hàng Mini App.',
        message_en: 'Shop direct VietQR SePay is not enabled. Please choose another method or open the Store Mini App.',
      };
    }
  } else if (paymentMethod === 'MOMO_DIRECT') {
    const elig = evaluateSellerMomoEligibility({
      momoConfig: momoCfg,
      marketplaceConfig: mConfig,
      isAffiliate: false,
    });
    if (!elig.eligible || !momoCfg || product.price_core < 1000) {
      const canOfferCore = mConfig.platform_wallet_enabled === true;
      return {
        ok: false,
        code: elig.reason || 'MOMO_UNAVAILABLE',
        message_vi: canOfferCore
          ? 'Shop chưa kích hoạt MoMo trực tiếp (hoặc giá dưới 1.000đ). Vui lòng chọn VietQR SePay hoặc Ví Core.'
          : 'Shop chưa kích hoạt MoMo trực tiếp (hoặc giá dưới 1.000đ). Vui lòng chọn VietQR SePay.',
        message_en: canOfferCore
          ? 'Shop direct MoMo is unavailable (or amount < 1,000 VND). Please try VietQR SePay or Core Wallet.'
          : 'Shop direct MoMo is unavailable (or amount < 1,000 VND). Please try VietQR SePay.',
      };
    }
  }

  const codeRow = await db
    .prepare(
      `SELECT id FROM seller_codes
       WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
       ORDER BY created_at ASC LIMIT 1`
    )
    .bind(seller.id, product.id)
    .first<{ id: string }>();

  if (!codeRow) {
    return {
      ok: false,
      code: 'OUT_OF_STOCK',
      message_vi: 'Sản phẩm hiện đã hết mã trong kho. Vui lòng chọn sản phẩm khác.',
      message_en: 'This item is currently out of stock.',
    };
  }

  const orderId = `tgb_${Date.now()}_${generateRandomHex(4)}`;
  const parentOrderId = `tgpo_${Date.now()}_${generateRandomHex(4)}`;
  const orderCode = `ORD-QR-S-${String(Date.now()).slice(-6)}-${generateRandomHex(2).toUpperCase()}`;
  const parentOrderCode = `PO-TG-${String(Date.now()).slice(-6)}-${generateRandomHex(3).toUpperCase()}`;
  const groupCode = generateShopQrGroupCode(Date.now());
  const buyerMemberId = customer.linked_member_id || `tg:${customer.telegram_user_id}`;
  const buyerEmail = customer.linked_member_id ? '' : `tg_${customer.telegram_user_id}@telegram.local`;
  const paymentChannel = paymentMethod === 'MOMO_DIRECT' ? 'DIRECT_MOMO' : 'DIRECT_SEPAY';

  try {
    await db.batch([
      // Entry invariant guard: code is IN_STOCK AND buyer still under MAX_PENDING_BOT_ORDERS_PER_USER
      db
        .prepare(
          `SELECT CASE WHEN (
             (SELECT status FROM seller_codes WHERE id = ? AND deleted_at IS NULL) = 'IN_STOCK'
             AND (
               SELECT COUNT(*) FROM seller_telegram_bot_orders stbo
               JOIN seller_orders so ON so.id = stbo.order_id
               WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ?
                 AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL
             ) < ?
           ) THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(codeRow.id, seller.id, customer.telegram_user_id, MAX_PENDING_BOT_ORDERS_PER_USER),
      db
        .prepare(
          `UPDATE seller_codes SET status = 'RESERVED', order_id = ?, updated_at = ?
           WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
        )
        .bind(orderId, nowIso, codeRow.id),
      db
        .prepare(
          `INSERT INTO seller_parent_orders (
             id, parent_order_code, buyer_member_id, buyer_email, total_amount,
             payment_method, payment_channel, status, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?)`
        )
        .bind(
          parentOrderId,
          parentOrderCode,
          buyerMemberId,
          buyerEmail,
          product.price_core,
          paymentMethod,
          paymentChannel,
          expiresIso,
          nowIso,
          nowIso
        ),
      db
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
             seller_id, product_id, product_name, game_slug, code_id,
             price_core, status, payment_method, payment_channel, shop_qr_group_code,
             product_type, expires_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, 'digital', ?, ?, ?)`
        )
        .bind(
          orderId,
          orderCode,
          parentOrderId,
          buyerMemberId,
          buyerDisplayName,
          buyerEmail,
          seller.id,
          product.id,
          product.name,
          product.game_slug || 'universal-mall',
          codeRow.id,
          product.price_core,
          paymentMethod,
          paymentChannel,
          groupCode,
          expiresIso,
          nowIso,
          nowIso
        ),
      db
        .prepare(
          `INSERT INTO seller_telegram_bot_orders (
             order_id, parent_order_id, seller_id, bot_public_id,
             telegram_user_id, telegram_chat_id,
             delivery_notify_status, owner_notify_status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 'PENDING', ?, ?)`
        )
        .bind(
          orderId,
          parentOrderId,
          seller.id,
          bot.bot_public_id,
          customer.telegram_user_id,
          customer.telegram_chat_id,
          nowIso,
          nowIso
        ),
      // Exit invariant guard: code MUST now be RESERVED by this order
      db
        .prepare(
          `SELECT CASE WHEN (
             (SELECT status FROM seller_codes WHERE id = ?) = 'RESERVED'
             AND (SELECT order_id FROM seller_codes WHERE id = ?) = ?
           ) THEN 1 ELSE json('{"bad_invariant') END`
        )
        .bind(codeRow.id, codeRow.id, orderId),
    ]);
  } catch {
    return {
      ok: false,
      code: 'RESERVE_CONFLICT',
      message_vi: 'Mã sản phẩm vừa có khách khác giữ chỗ hoặc bạn đã đạt giới hạn đơn chờ. Vui lòng thử lại.',
      message_en: 'Stock was just reserved by another buyer or pending limit reached. Please retry.',
    };
  }

  if (paymentMethod === 'MOMO_DIRECT' && momoCfg) {
    const cleanOrigin = origin.replace(/\/+$/, '');
    const ipnUrl = `${cleanOrigin}/api/webhooks/momo/seller/${encodeURIComponent(seller.id)}`;
    const redirectUrl = buildSellerMiniAppUrl(cleanOrigin, seller.slug, bot.default_lang || 'vi');
    let session: Awaited<ReturnType<typeof createMomoPaymentSession>>;
    try {
      session = await createMomoPaymentSession({
        cfg: momoCfg,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        orderId: groupCode,
        amountVnd: product.price_core,
        orderInfo: `Thanh toan ${groupCode} - ${seller.name.slice(0, 32)}`,
        redirectUrl,
        ipnUrl,
        extraData: btoa(JSON.stringify({ parent_order_id: parentOrderId, seller_id: seller.id, source: 'telegram_bot' })),
        fetchImpl,
      });
    } catch (momoErr: any) {
      await cancelTelegramBotPendingOrder(db, seller.id, customer.telegram_user_id, orderId).catch(() => {});
      return {
        ok: false,
        code: 'MOMO_SESSION_FAILED',
        message_vi: momoErr?.message || 'Cổng MoMo hiện gặp lỗi cấu hình/kết nối. Bạn có thể chuyển sang VietQR SePay.',
        message_en: momoErr?.message || 'MoMo gateway configuration or connection error. Please try VietQR SePay.',
      };
    }

    if (!session.success || !session.payUrl) {
      // Rollback reservation cleanly so no stock is ever stranded
      await cancelTelegramBotPendingOrder(db, seller.id, customer.telegram_user_id, orderId).catch(() => {});
      return {
        ok: false,
        code: 'MOMO_SESSION_FAILED',
        message_vi: session.message || 'Cổng MoMo hiện không phản hồi. Bạn có thể chuyển sang VietQR SePay.',
        message_en: session.message || 'MoMo gateway did not respond. Please try VietQR SePay.',
      };
    }

    const sessionKey = `${parentOrderId}:${seller.id}`;
    await db
      .prepare(
        `INSERT INTO seller_momo_payment_sessions (
           session_key, parent_order_id, seller_id, order_ref, amount_vnd,
           pay_url, qr_code_url, deeplink, request_id, expires_at, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_key) DO UPDATE SET
           order_ref = excluded.order_ref, amount_vnd = excluded.amount_vnd,
           pay_url = excluded.pay_url, qr_code_url = excluded.qr_code_url,
           deeplink = excluded.deeplink, request_id = excluded.request_id,
           expires_at = excluded.expires_at, created_at = excluded.created_at`
      )
      .bind(
        sessionKey,
        parentOrderId,
        seller.id,
        groupCode,
        product.price_core,
        session.payUrl,
        session.qrCodeUrl || null,
        session.deeplink || null,
        session.requestId || null,
        expiresIso,
        nowIso
      )
      .run()
      .catch(() => {});

    return {
      ok: true,
      orderId,
      parentOrderId,
      orderCode,
      groupCode,
      amountVnd: product.price_core,
      expiresAt: expiresIso,
      paymentMethod: 'MOMO_DIRECT',
      momoPayUrl: session.payUrl,
      momoQrUrl: session.qrCodeUrl || null,
    };
  }

  const qrUrl = buildSepayQrUrl({
    accountNumber: sepayCfg!.account_number,
    bankName: sepayCfg!.bank_name,
    accountHolder: sepayCfg!.account_holder,
    amount: product.price_core,
    description: groupCode,
  });

  return {
    ok: true,
    orderId,
    parentOrderId,
    orderCode,
    groupCode,
    amountVnd: product.price_core,
    expiresAt: expiresIso,
    paymentMethod: 'QR_SEPAY',
    qrUrl,
    bankName: sepayCfg!.bank_name,
    accountNumber: sepayCfg!.account_number,
    accountHolder: sepayCfg!.account_holder,
  };
}

export async function cancelTelegramBotPendingOrder(
  db: D1Database,
  sellerId: string,
  telegramUserId: string,
  orderId: string
): Promise<{ ok: boolean; cancelled: boolean; reason?: string }> {
  const row = await db
    .prepare(
      `SELECT stbo.order_id, stbo.parent_order_id, so.status, so.code_id,
              COALESCE(so.pending_manual_code, 0) AS pending_manual_code,
              so.gateway_trans_id, so.sepay_transaction_id,
              spo.status AS parent_status
       FROM seller_telegram_bot_orders stbo
       JOIN seller_orders so ON so.id = stbo.order_id
       LEFT JOIN seller_parent_orders spo ON spo.id = stbo.parent_order_id
       WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(orderId, sellerId, telegramUserId)
    .first<{
      order_id: string;
      parent_order_id: string | null;
      status: string;
      code_id: string | null;
      pending_manual_code: number;
      gateway_trans_id: string | null;
      sepay_transaction_id: string | null;
      parent_status: string | null;
    }>();

  if (!row) return { ok: false, cancelled: false, reason: 'ORDER_NOT_FOUND' };
  if (
    row.status !== 'PENDING_PAYMENT' ||
    Number(row.pending_manual_code) !== 0 ||
    row.gateway_trans_id ||
    row.sepay_transaction_id ||
    row.parent_status === 'PAYING_CORE'
  ) {
    return { ok: true, cancelled: false, reason: `ORDER_PROTECTED_${row.status}` };
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE WHEN (
           (SELECT status FROM seller_orders WHERE id = ?) = 'PENDING_PAYMENT'
           AND COALESCE((SELECT pending_manual_code FROM seller_orders WHERE id = ?), 0) = 0
           AND (SELECT gateway_trans_id FROM seller_orders WHERE id = ?) IS NULL
           AND (SELECT sepay_transaction_id FROM seller_orders WHERE id = ?) IS NULL
           AND NOT EXISTS (SELECT 1 FROM seller_parent_orders WHERE id = ? AND status = 'PAYING_CORE')
         ) THEN 1 ELSE json('{"bad_invariant') END`
      )
      .bind(row.order_id, row.order_id, row.order_id, row.order_id, row.parent_order_id || ''),
    db
      .prepare(
        `UPDATE seller_orders SET status = 'CANCELLED', updated_at = ?
         WHERE id = ? AND status = 'PENDING_PAYMENT'
           AND COALESCE(pending_manual_code, 0) = 0
           AND gateway_trans_id IS NULL
           AND sepay_transaction_id IS NULL`
      )
      .bind(nowIso, row.order_id),
  ];

  if (row.parent_order_id) {
    stmts.push(
      db
        .prepare(
          `UPDATE seller_parent_orders SET status = 'CANCELLED', updated_at = ?
           WHERE id = ? AND status = 'PENDING_PAYMENT'`
        )
        .bind(nowIso, row.parent_order_id)
    );
  }
  if (row.code_id) {
    stmts.push(
      db
        .prepare(
          `UPDATE seller_codes SET status = 'IN_STOCK', order_id = NULL, updated_at = ?
           WHERE id = ? AND order_id = ? AND status = 'RESERVED'`
        )
        .bind(nowIso, row.code_id, row.order_id)
    );
  }
  stmts.push(
    db
      .prepare(
        `SELECT CASE WHEN (
           (SELECT status FROM seller_orders WHERE id = ?) = 'CANCELLED'
         ) THEN 1 ELSE json('{"bad_invariant') END`
      )
      .bind(row.order_id)
  );

  try {
    await db.batch(stmts);
    const { revertExpiredBountyOrders } = await import('./buyer_bounty_service');
    await revertExpiredBountyOrders(db, [row.order_id], nowIso).catch(() => {});
    return { ok: true, cancelled: true };
  } catch {
    return { ok: false, cancelled: false, reason: 'CONCURRENT_STATE_CHANGE' };
  }
}

/**
 * Post-settlement idempotent Telegram delivery & seller owner alert hook.
 * Safely called after SePay, MoMo, or Core Wallet order settlement commits.
 */
export async function notifySellerTelegramBotOrderSettled(
  db: D1Database,
  env: SellerTelegramServiceEnv,
  params: {
    sellerId: string;
    orders: Array<{
      id: string;
      order_code: string;
      product_id: string;
      product_name: string;
      price_core: number;
      buyer_name?: string | null;
      delivered_code?: string | null;
    }>;
    deliveredCodes?: Array<{ orderId: string; orderCode: string; deliveredCode: string | null }>;
    paymentChannel: string;
    skipBuyerDelivery?: boolean;
  }
): Promise<{ buyerSentCount: number; ownerNotified: boolean; lowStockAlerts: number }> {
  const { sellerId, orders, deliveredCodes = [], paymentChannel, skipBuyerDelivery = false } = params;
  if (!orders || orders.length === 0) {
    return { buyerSentCount: 0, ownerNotified: false, lowStockAlerts: 0 };
  }

  await ensureSellerTelegramBotSchema(db);
  const policy = await getSellerTelegramBotGlobalPolicy(db);
  if (!policy.global_enabled) {
    return { buyerSentCount: 0, ownerNotified: false, lowStockAlerts: 0 };
  }

  const bot = await db
    .prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<SellerTelegramBotRow>();
  if (!bot || Number(bot.is_enabled) !== 1 || Number(bot.admin_locked) === 1 || bot.approval_status !== 'APPROVED') {
    return { buyerSentCount: 0, ownerNotified: false, lowStockAlerts: 0 };
  }

  let botToken = '';
  try {
    botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
  } catch {
    return { buyerSentCount: 0, ownerNotified: false, lowStockAlerts: 0 };
  }

  const fetchImpl = env.fetchImpl || fetch;
  const codeByOrderId = new Map<string, string | null>();
  for (const d of deliveredCodes) {
    codeByOrderId.set(String(d.orderId), d.deliveredCode);
  }

  let buyerSentCount = 0;
  let ownerNotified = false;
  let lowStockAlerts = 0;
  const nowIso = new Date().toISOString();
  const checkedProductsForLowStock = new Set<string>();

  for (const order of orders) {
    const orderId = String(order.id);
    const botOrder = await db
      .prepare('SELECT * FROM seller_telegram_bot_orders WHERE order_id = ? AND seller_id = ? LIMIT 1')
      .bind(orderId, sellerId)
      .first<any>();

    // 1. Idempotent buyer code delivery for Telegram Bot orders (reclaims stale SENDING > 2 min)
    const staleSendingCutoffIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    if (!skipBuyerDelivery && botOrder) {
      const claimRes = await db
        .prepare(
          `UPDATE seller_telegram_bot_orders
           SET delivery_notify_status = 'SENDING', updated_at = ?
           WHERE order_id = ?
             AND (delivery_notify_status IN ('PENDING', 'FAILED')
                  OR (delivery_notify_status = 'SENDING' AND updated_at <= ?))`
        )
        .bind(nowIso, orderId, staleSendingCutoffIso)
        .run();

      const claimed = Number((claimRes as any)?.meta?.changes ?? (claimRes as any)?.changes ?? 0) === 1;
      if (claimed) {
        let finalCode = codeByOrderId.has(orderId)
          ? codeByOrderId.get(orderId)
          : order.delivered_code ?? null;
        if (!finalCode) {
          const fresh = await db
            .prepare('SELECT delivered_code FROM seller_orders WHERE id = ? LIMIT 1')
            .bind(orderId)
            .first<{ delivered_code: string | null }>();
          finalCode = fresh?.delivered_code ?? null;
        }

        const cust = await db
          .prepare('SELECT preferred_lang FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ? LIMIT 1')
          .bind(sellerId, botOrder.telegram_user_id)
          .first<{ preferred_lang: SellerBotLang }>();
        const lang: SellerBotLang = cust?.preferred_lang === 'en' ? 'en' : bot.default_lang || 'vi';

        const html = finalCode
          ? lang === 'en'
            ? `✅ <b>Payment Confirmed — Instant Code Delivered!</b>\n\n` +
              `📦 Product: <b>${escapeTelegramHtml(order.product_name)}</b>\n` +
              `🧾 Order: <code>${escapeTelegramHtml(order.order_code)}</code>\n` +
              `💰 Paid: <b>${escapeTelegramHtml(formatVnd(order.price_core))}</b>\n\n` +
              `🔑 <b>Your Code / Account:</b>\n<code>${escapeTelegramHtml(finalCode)}</code>\n\n` +
              `<i>Tip: Tap the code above to copy. Use /orders anytime to view your order history.</i>`
            : `✅ <b>Thanh toán thành công — Giao mã tự động!</b>\n\n` +
              `📦 Sản phẩm: <b>${escapeTelegramHtml(order.product_name)}</b>\n` +
              `🧾 Mã đơn: <code>${escapeTelegramHtml(order.order_code)}</code>\n` +
              `💰 Số tiền: <b>${escapeTelegramHtml(formatVnd(order.price_core))}</b>\n\n` +
              `🔑 <b>Mã sản phẩm / Tài khoản của bạn:</b>\n<code>${escapeTelegramHtml(finalCode)}</code>\n\n` +
              `<i>Mẹo: Chạm vào mã ở trên để sao chép. Gõ /orders bất cứ lúc nào để xem lại đơn.</i>`
          : lang === 'en'
            ? `✅ <b>Payment Confirmed!</b>\n📦 Product: <b>${escapeTelegramHtml(order.product_name)}</b>\n🧾 Order: <code>${escapeTelegramHtml(order.order_code)}</code>\n⏳ The shop owner will fulfill your order shortly.`
            : `✅ <b>Đã nhận thanh toán thành công!</b>\n📦 Sản phẩm: <b>${escapeTelegramHtml(order.product_name)}</b>\n🧾 Mã đơn: <code>${escapeTelegramHtml(order.order_code)}</code>\n⏳ Chủ shop sẽ sớm gửi thông tin bàn giao cho bạn.`;

        const deliveryMarkup = finalCode
          ? {
              inline_keyboard: [
                [
                  {
                    text: lang === 'en' ? '🛠️ Report Issue / Support' : '🛠️ Báo lỗi / Hỗ trợ đơn',
                    callback_data: `rp:${orderId}`,
                  },
                  {
                    text: lang === 'en' ? '📦 My Orders' : '📦 Đơn hàng của tôi',
                    callback_data: 'o:list',
                  },
                ],
              ],
            }
          : undefined;
        const sendRes = await telegramSendMessage(botToken, botOrder.telegram_chat_id, html, deliveryMarkup, fetchImpl);
        if (sendRes.ok) {
          buyerSentCount++;
          try {
            // Entry invariant prevents double-counting total_bot_orders/revenue if r:<orderId> raced to SENT
            await db.batch([
              db
                .prepare(
                  `SELECT CASE WHEN (
                     (SELECT delivery_notify_status FROM seller_telegram_bot_orders WHERE order_id = ?) <> 'SENT'
                   ) THEN 1 ELSE json('{"bad_invariant') END`
                )
                .bind(orderId),
              db
                .prepare(
                  `UPDATE seller_telegram_bot_orders
                   SET delivery_notify_status = 'SENT', delivery_notified_at = COALESCE(delivery_notified_at, ?), last_notify_error = NULL, updated_at = ?
                   WHERE order_id = ? AND delivery_notify_status <> 'SENT'`
                )
                .bind(nowIso, nowIso, orderId),
              db
                .prepare(
                  `UPDATE seller_telegram_bots
                   SET total_bot_orders = total_bot_orders + 1,
                       total_bot_revenue_vnd = total_bot_revenue_vnd + ?,
                       updated_at = ?
                   WHERE seller_id = ?`
                )
                .bind(Math.max(0, Number(order.price_core || 0)), nowIso, sellerId),
            ]);
          } catch {
            // Already flipped to SENT by concurrent recovery path — skip duplicate metric increment
          }
        } else {
          await db
            .prepare(
              `UPDATE seller_telegram_bot_orders
               SET delivery_notify_status = 'FAILED', last_notify_error = ?, updated_at = ?
               WHERE order_id = ?`
            )
            .bind((sendRes.description || 'sendMessage failed').slice(0, 300), nowIso, orderId)
            .run()
            .catch(() => {});
        }
      }
    }

    // 2. Owner new-order alert (for both Telegram Bot & Web orders when enabled)
    if (Number(bot.notify_new_order) === 1 && bot.owner_notify_chat_id) {
      let shouldNotifyOwner = true;
      if (botOrder) {
        const claimOwner = await db
          .prepare(
            `UPDATE seller_telegram_bot_orders
             SET owner_notify_status = 'SENDING', updated_at = ?
             WHERE order_id = ?
               AND (owner_notify_status IN ('PENDING', 'FAILED')
                    OR (owner_notify_status = 'SENDING' AND updated_at <= ?))`
          )
          .bind(nowIso, orderId, staleSendingCutoffIso)
          .run();
        shouldNotifyOwner = Number((claimOwner as any)?.meta?.changes ?? (claimOwner as any)?.changes ?? 0) === 1;
      }

      if (shouldNotifyOwner) {
        const sourceTag = botOrder ? '🤖 Bot Telegram' : '🌐 Web Universal Mall';
        const ownerHtml =
          `🔔 <b>Đơn hàng mới đã thanh toán (${sourceTag})</b>\n` +
          `🧾 Mã đơn: <code>${escapeTelegramHtml(order.order_code)}</code>\n` +
          `📦 Sản phẩm: <b>${escapeTelegramHtml(order.product_name)}</b>\n` +
          `💰 Giá trị: <b>${escapeTelegramHtml(formatVnd(order.price_core))}</b> (${escapeTelegramHtml(paymentChannel)})\n` +
          `👤 Khách: ${escapeTelegramHtml(order.buyer_name || 'Khách hàng')}`;

        const ownRes = await telegramSendMessage(botToken, bot.owner_notify_chat_id, ownerHtml, undefined, fetchImpl);
        if (ownRes.ok) {
          ownerNotified = true;
          if (botOrder) {
            await db
              .prepare(
                `UPDATE seller_telegram_bot_orders
                 SET owner_notify_status = 'SENT', owner_notified_at = ?, updated_at = ?
                 WHERE order_id = ?`
              )
              .bind(nowIso, nowIso, orderId)
              .run()
              .catch(() => {});
          }
        } else if (botOrder) {
          await db
            .prepare(
              `UPDATE seller_telegram_bot_orders
               SET owner_notify_status = 'FAILED', last_notify_error = ?, updated_at = ?
               WHERE order_id = ?`
            )
            .bind((ownRes.description || 'owner notify failed').slice(0, 300), nowIso, orderId)
            .run()
            .catch(() => {});
        }
      }
    }

    // 3. Low-stock alert with 6h cooldown per product
    if (
      Number(bot.notify_low_stock) === 1 &&
      bot.owner_notify_chat_id &&
      order.product_id &&
      !checkedProductsForLowStock.has(String(order.product_id))
    ) {
      checkedProductsForLowStock.add(String(order.product_id));
      const [prodInfo, stockRow, ovRow] = await Promise.all([
        db
          .prepare(
            `SELECT id, name, product_type, fulfillment_mode, COALESCE(low_stock_threshold, 2) AS threshold
             FROM seller_products WHERE id = ? AND seller_id = ? LIMIT 1`
          )
          .bind(order.product_id, sellerId)
          .first<{ id: string; name: string; product_type: string; fulfillment_mode: string; threshold: number }>(),
        db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM seller_codes
             WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
          )
          .bind(sellerId, order.product_id)
          .first<{ cnt: number }>(),
        db
          .prepare(
            `SELECT last_low_stock_alert_at FROM seller_telegram_product_overrides
             WHERE seller_id = ? AND product_id = ? LIMIT 1`
          )
          .bind(sellerId, order.product_id)
          .first<{ last_low_stock_alert_at: string | null }>(),
      ]);

      if (
        prodInfo &&
        String(prodInfo.product_type || 'digital').toLowerCase() === 'digital' &&
        String(prodInfo.fulfillment_mode || 'AUTO_VAULT').toUpperCase() === 'AUTO_VAULT'
      ) {
        const remaining = Number(stockRow?.cnt || 0);
        const threshold = Math.max(0, Number(prodInfo.threshold ?? 2));
        const cooldownCutoffIso = new Date(Date.now() - LOW_STOCK_ALERT_COOLDOWN_MS).toISOString();

        if (remaining <= threshold) {
          // Atomic cooldown claim to prevent concurrent double low-stock spam
          await db
            .prepare(
              `INSERT OR IGNORE INTO seller_telegram_product_overrides (seller_id, product_id, bot_visible, updated_at)
               VALUES (?, ?, 1, ?)`
            )
            .bind(sellerId, order.product_id, nowIso)
            .run()
            .catch(() => {});

          const claimAlert = await db
            .prepare(
              `UPDATE seller_telegram_product_overrides
               SET last_low_stock_alert_at = ?, updated_at = ?
               WHERE seller_id = ? AND product_id = ?
                 AND (last_low_stock_alert_at IS NULL OR last_low_stock_alert_at <= ?)`
            )
            .bind(nowIso, nowIso, sellerId, order.product_id, cooldownCutoffIso)
            .run();

          if (Number((claimAlert as any)?.meta?.changes ?? (claimAlert as any)?.changes ?? 0) === 1) {
            const alertHtml =
              `⚠️ <b>Cảnh báo sắp hết kho mã!</b>\n` +
              `📦 Sản phẩm: <b>${escapeTelegramHtml(prodInfo.name)}</b>\n` +
              `📉 Tồn kho còn lại: <b>${remaining}</b> mã (ngưỡng cảnh báo: ${threshold})\n` +
              `👉 Vui lòng nạp thêm mã vào Kho Mã trên Seller Portal để Bot tiếp tục giao tự động.`;
            const alertRes = await telegramSendMessage(botToken, bot.owner_notify_chat_id, alertHtml, undefined, fetchImpl);
            if (alertRes.ok) {
              lowStockAlerts++;
            } else {
              // Restore previous timestamp on transient Telegram failure
              await db
                .prepare(
                  `UPDATE seller_telegram_product_overrides
                   SET last_low_stock_alert_at = ?, updated_at = ?
                   WHERE seller_id = ? AND product_id = ?`
                )
                .bind(ovRow?.last_low_stock_alert_at || null, nowIso, sellerId, order.product_id)
                .run()
                .catch(() => {});
            }
          }
        }
      }
    }
  }

  return { buyerSentCount, ownerNotified, lowStockAlerts };
}

function buildMainMenuMarkup(
  origin: string,
  sellerSlug: string,
  lang: SellerBotLang,
  walletEnabled: boolean = false
): Record<string, any> {
  const miniAppUrl = buildSellerMiniAppUrl(origin, sellerSlug, lang);
  const accountAndOrdersRow: any[] = [
    { text: lang === 'en' ? '📦 My Orders' : '📦 Đơn hàng của tôi', callback_data: 'o:list' },
  ];
  if (walletEnabled) {
    accountAndOrdersRow.push({
      text: lang === 'en' ? '🔗 Link Core Wallet' : '🔗 Liên kết Ví Core',
      callback_data: 'u:link',
    });
  }
  return {
    inline_keyboard: [
      [
        {
          text: lang === 'en' ? '⚡ Instant Buy in Chat (Auto-Code)' : '⚡ Mua nhanh tại Chat (Giao mã tự động)',
          callback_data: 'p:chat:0',
        },
      ],
      [
        {
          text: lang === 'en' ? '🛒 Open Store Mini App (All Items)' : '🛒 Mở Gian hàng Mini App (Đủ ảnh & Biến thể)',
          web_app: { url: miniAppUrl },
        },
      ],
      [
        {
          text: lang === 'en' ? '📋 Browse All Products' : '📋 Xem toàn bộ danh mục (Rõ kênh bán)',
          callback_data: 'p:all:0',
        },
      ],
      accountAndOrdersRow,
      [
        { text: lang === 'en' ? '💬 Support & Warranty' : '💬 Hỗ trợ & Bảo hành', callback_data: 'h:support' },
        { text: lang === 'en' ? '🇻🇳 Tiếng Việt' : '🇬🇧 English', callback_data: lang === 'en' ? 'l:vi' : 'l:en' },
      ],
    ],
  };
}

/**
 * Wave 2.2: Parse owner stock import payload from Telegram chat.
 * - STOCK_LINES: 1 digital code/item per non-empty line.
 * - STOCK_BLOCK: multi-line blocks separated by a standalone `|` or `---` line.
 */
export function parseOwnerStockPayload(
  rawText: string,
  mode: 'STOCK_LINES' | 'STOCK_BLOCK'
): { items: string[]; skippedTooLong: number } {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return { items: [], skippedTooLong: 0 };

  const rawItems =
    mode === 'STOCK_BLOCK'
      ? normalized
          .split(/\n\s*(?:\||-{3,})\s*\n/)
          .map((b) => b.trim())
          .filter((b) => b.length > 0 && b !== '|')
      : normalized
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.length > 0);

  const items: string[] = [];
  let skippedTooLong = 0;
  for (const item of rawItems) {
    if (item.length > OWNER_STOCK_MAX_ITEM_CHARS) {
      skippedTooLong += 1;
      continue;
    }
    items.push(item);
  }
  return { items, skippedTooLong };
}

/**
 * Wave 2.3: Atomically notify opted-in Telegram buyers waiting for an out-of-stock product.
 * Triggered when stock is replenished via Seller Portal OR in-chat `/stock`.
 * Caps each batch at RESTOCK_NOTIFY_BATCH_LIMIT (25) to protect Worker CPU & subrequest budgets.
 */
export async function notifySellerTelegramRestockWatchers(
  db: D1Database,
  env: SellerTelegramServiceEnv,
  sellerId: string,
  productId: string,
  addedCount: number,
  origin: string = 'https://universal-mall-shop.pages.dev'
): Promise<{ attempted: number; notified: number }> {
  if (!sellerId || !productId || addedCount <= 0) {
    return { attempted: 0, notified: 0 };
  }
  await ensureSellerTelegramBotSchema(db);
  const policy = await getSellerTelegramBotGlobalPolicy(db);
  if (!policy.global_enabled) {
    return { attempted: 0, notified: 0 };
  }

  const [bot, seller, prod] = await Promise.all([
    db.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerTelegramBotRow>(),
    db
      .prepare("SELECT id, name, slug FROM sellers WHERE id = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0 AND deleted_at IS NULL LIMIT 1")
      .bind(sellerId)
      .first<{ id: string; name: string; slug: string }>(),
    db
      .prepare(
        `SELECT id, name, price_core FROM seller_products
         WHERE id = ? AND seller_id = ?
           AND status IN ('APPROVED', 'ACTIVE')
           AND COALESCE(is_paused, 0) = 0
           AND deleted_at IS NULL
         LIMIT 1`
      )
      .bind(productId, sellerId)
      .first<{ id: string; name: string; price_core: number }>(),
  ]);

  if (!bot || !seller || !prod || Number(bot.is_enabled) !== 1 || Number(bot.admin_locked) === 1 || bot.approval_status !== 'APPROVED') {
    return { attempted: 0, notified: 0 };
  }

  let botToken = '';
  try {
    botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
  } catch {
    return { attempted: 0, notified: 0 };
  }

  const watchersRes = await db
    .prepare(
      `SELECT id, telegram_user_id, telegram_chat_id, lang
       FROM seller_telegram_stock_watches
       WHERE seller_id = ? AND product_id = ? AND status = 'ACTIVE'
       ORDER BY created_at ASC
       LIMIT ?`
    )
    .bind(sellerId, productId, RESTOCK_NOTIFY_BATCH_LIMIT)
    .all<{ id: string; telegram_user_id: string; telegram_chat_id: string; lang: SellerBotLang }>();

  const watchers = watchersRes?.results || [];
  if (watchers.length === 0) {
    return { attempted: 0, notified: 0 };
  }

  const stockRow = await db
    .prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE seller_id = ? AND product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL")
    .bind(sellerId, productId)
    .first<{ cnt: number }>();
  const currentStock = Number(stockRow?.cnt || addedCount);

  const nowIso = new Date().toISOString();
  const fetchImpl = env.fetchImpl || fetch;
  let notified = 0;

  for (const w of watchers) {
    // Atomic claim prevents duplicate restock alerts across concurrent imports
    const claimRes = await db
      .prepare(
        `UPDATE seller_telegram_stock_watches
         SET status = 'NOTIFIED', notified_at = ?, updated_at = ?
         WHERE id = ? AND status = 'ACTIVE'`
      )
      .bind(nowIso, nowIso, w.id)
      .run();
    const claimed = Number((claimRes as any)?.meta?.changes ?? (claimRes as any)?.changes ?? 0) === 1;
    if (!claimed) continue;

    const lang: SellerBotLang = w.lang === 'en' ? 'en' : 'vi';
    const miniUrl = buildSellerMiniAppUrl(origin, seller.slug, lang, prod.id);
    const html =
      lang === 'en'
        ? `🔔 <b>Back in Stock!</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n💰 Price: <b>${escapeTelegramHtml(formatVnd(Number(prod.price_core || 0)))}</b>\n📊 Available now: <b>${currentStock}</b>\n\n<i>Tap below to buy before it sells out again!</i>`
        : `🔔 <b>Hàng đã về kho!</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n💰 Giá bán: <b>${escapeTelegramHtml(formatVnd(Number(prod.price_core || 0)))}</b>\n📊 Tồn kho hiện có: <b>${currentStock}</b>\n\n<i>Bấm nút bên dưới để mua ngay kẻo hết!</i>`;

    const sendRes = await telegramSendMessage(
      botToken,
      w.telegram_chat_id,
      html,
      {
        inline_keyboard: [
          [{ text: lang === 'en' ? '⚡ View & Buy Now' : '⚡ Xem & Mua ngay', callback_data: `i:${prod.id}` }],
          [{ text: lang === 'en' ? '🛒 Open Mini App' : '🛒 Mở Mini App', web_app: { url: miniUrl } }],
        ],
      },
      fetchImpl
    );
    if (sendRes.ok) {
      notified += 1;
    } else if (sendRes.error_code !== 403 && sendRes.error_code !== 400) {
      // Revert transient Telegram errors (429/5xx/network) so watcher isn't permanently dropped
      await db
        .prepare("UPDATE seller_telegram_stock_watches SET status = 'ACTIVE', notified_at = NULL, updated_at = ? WHERE id = ? AND status = 'NOTIFIED'")
        .bind(new Date().toISOString(), w.id)
        .run()
        .catch(() => {});
    }
  }

  return { attempted: watchers.length, notified };
}

/**
 * Process a verified Telegram Update for a specific Seller Bot.
 */
export async function processSellerTelegramUpdate(params: {
  db: D1Database;
  env: SellerTelegramServiceEnv;
  bot: SellerTelegramBotRow;
  seller: { id: string; name: string; slug: string; owner_member_id: string };
  botToken: string;
  update: any;
  origin: string;
}): Promise<{ handled: boolean; action: string }> {
  const { db, env, bot, seller, botToken, update, origin } = params;
  const fetchImpl = env.fetchImpl || fetch;
  const nowIso = new Date().toISOString();

  const message = update?.message || null;
  const callback = update?.callback_query || null;
  const from = callback?.from || message?.from || null;
  const chat = callback?.message?.chat || message?.chat || null;

  if (!from || !chat || !from.id || !chat.id) {
    return { handled: false, action: 'ignored_no_sender' };
  }
  // Only serve private chats for storefront commands to avoid group spam
  if (chat.type && chat.type !== 'private') {
    return { handled: false, action: 'ignored_non_private' };
  }

  const tgUserId = String(from.id);
  const tgChatId = String(chat.id);
  const tgUsername = from.username ? String(from.username).slice(0, 64) : null;
  const tgFirstName = from.first_name ? String(from.first_name).slice(0, 64) : null;

  // Upsert customer record
  const custId = `tgc_${seller.id}_${tgUserId}`;
  await db
    .prepare(
      `INSERT INTO seller_telegram_customers (
         id, seller_id, telegram_user_id, telegram_chat_id,
         telegram_username, telegram_first_name, preferred_lang, last_seen_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(seller_id, telegram_user_id) DO UPDATE SET
         telegram_chat_id = excluded.telegram_chat_id,
         telegram_username = excluded.telegram_username,
         telegram_first_name = excluded.telegram_first_name,
         last_seen_at = excluded.last_seen_at`
    )
    .bind(custId, seller.id, tgUserId, tgChatId, tgUsername, tgFirstName, bot.default_lang || 'vi', nowIso, nowIso)
    .run()
    .catch(() => {});

  const customer = await db
    .prepare('SELECT * FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ? LIMIT 1')
    .bind(seller.id, tgUserId)
    .first<{
      telegram_user_id: string;
      telegram_chat_id: string;
      telegram_username: string | null;
      telegram_first_name: string | null;
      preferred_lang: SellerBotLang;
      linked_member_id: string | null;
      rate_window_started_at?: string | null;
      rate_window_count?: number;
    }>();

  let lang: SellerBotLang = customer?.preferred_lang === 'en' ? 'en' : bot.default_lang || 'vi';
  const isVerifiedOwnerPrivateChat = Boolean(
    bot.owner_notify_chat_id &&
      String(bot.owner_notify_chat_id).trim() === tgChatId &&
      !tgChatId.startsWith('-')
  );
  const walletEnabled = (await readPlatformWalletEnabledStrict(db)).enabled;

  // §4(d): Atomic single-statement D1 sliding-window rate limit (20 updates / 60s per buyer per bot; zero outbound amplification)
  if (customer) {
    const windowCutoffIso = new Date(Date.now() - PER_CHAT_RATE_WINDOW_MS).toISOString();
    const rateRow = await db
      .prepare(
        `UPDATE seller_telegram_customers
         SET rate_window_started_at = CASE
               WHEN rate_window_started_at IS NOT NULL AND rate_window_started_at > ? THEN rate_window_started_at
               ELSE ?
             END,
             rate_window_count = CASE
               WHEN rate_window_started_at IS NOT NULL AND rate_window_started_at > ? THEN COALESCE(rate_window_count, 0) + 1
               ELSE 1
             END
         WHERE seller_id = ? AND telegram_user_id = ?
         RETURNING rate_window_count`
      )
      .bind(windowCutoffIso, nowIso, windowCutoffIso, seller.id, tgUserId)
      .first<{ rate_window_count: number }>()
      .catch(() => null);

    const nextCount = Number(rateRow?.rate_window_count || 1);
    if (nextCount > PER_CHAT_MAX_UPDATES_PER_WINDOW) {
      // Strictly emit at most ONE outbound notification/answer at threshold + 1 to prevent API amplification
      if (nextCount === PER_CHAT_MAX_UPDATES_PER_WINDOW + 1) {
        if (callback?.id) {
          await telegramAnswerCallbackQuery(
            botToken,
            String(callback.id),
            lang === 'en' ? 'Too many requests. Please wait a moment.' : 'Bạn thao tác quá nhanh. Vui lòng đợi vài giây.',
            true,
            fetchImpl
          ).catch(() => {});
        }
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⏳ You are sending messages too quickly. Please wait ~1 minute before continuing.'
            : '⏳ Bạn đang gửi thao tác quá nhanh. Vui lòng chờ khoảng 1 phút rồi thử lại.',
          undefined,
          fetchImpl
        );
      }
      return { handled: true, action: 'rate_limited' };
    }
  }
  const sendWelcome = async (notice?: string) => {
    const rawCustomWelcome =
      lang === 'en'
        ? bot.welcome_message_en || bot.welcome_message_vi
        : bot.welcome_message_vi || bot.welcome_message_en;
    const baseText =
      (rawCustomWelcome ? escapeTelegramHtml(rawCustomWelcome) : null) ||
      (lang === 'en'
        ? `Welcome to <b>${escapeTelegramHtml(seller.name)}</b> official Telegram Store!\n\n` +
          `• <b>⚡ Instant Bot Chat:</b> Auto-vault digital codes (${walletEnabled ? 'VietQR / MoMo / Core Wallet' : 'VietQR / MoMo'}).\n` +
          `• <b>🛒 Store Mini App:</b> Physical items, variants, vouchers & full gallery.`
        : `Chào mừng bạn đến với Gian hàng Telegram chính thức của <b>${escapeTelegramHtml(seller.name)}</b>!\n\n` +
          `• <b>⚡ Mua nhanh tại Chat:</b> Sản phẩm số giao mã tự động (${walletEnabled ? 'VietQR / MoMo / Ví Core' : 'VietQR / MoMo'}).\n` +
          `• <b>🛒 Mở Gian hàng Mini App:</b> Hàng vật lý, chọn biến thể, mã giảm giá & ảnh đầy đủ.`);
    const text = notice ? `${notice}\n\n${baseText}` : baseText;
    await telegramSendMessage(botToken, tgChatId, text, buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled), fetchImpl);
  };

  const sendProductList = async (filter: 'all' | 'chat' | 'mini', page: number) => {
    const allProducts = (await listSellerProductsWithTelegramChannels(db, seller.id)).filter(
      (p) => p.channel_mode !== 'HIDDEN'
    );
    const filtered = allProducts.filter((p) => {
      if (filter === 'chat') return p.channel_mode === 'BOT_CHAT_DIRECT';
      if (filter === 'mini') return p.channel_mode === 'MINI_APP_REDIRECT';
      return true;
    });
    const safePage = Math.max(0, page);
    const totalPages = Math.max(1, Math.ceil(filtered.length / BOT_PRODUCTS_PER_PAGE));
    const currentPage = Math.min(safePage, totalPages - 1);
    const slice = filtered.slice(currentPage * BOT_PRODUCTS_PER_PAGE, (currentPage + 1) * BOT_PRODUCTS_PER_PAGE);

    const chatCount = allProducts.filter((p) => p.channel_mode === 'BOT_CHAT_DIRECT').length;
    const miniCount = allProducts.filter((p) => p.channel_mode === 'MINI_APP_REDIRECT').length;

    const header =
      lang === 'en'
        ? `🛍️ <b>${escapeTelegramHtml(seller.name)} — Product Catalog</b> (${currentPage + 1}/${totalPages})\n` +
          `⚡ <b>Bot Chat (Auto-Code):</b> ${chatCount} items\n` +
          `🛒 <b>Store Mini App (Variants/Shipping):</b> ${miniCount} items\n` +
          `<i>Each button shows exactly where that product is purchased.</i>`
        : `🛍️ <b>Danh mục ${escapeTelegramHtml(seller.name)}</b> (Trang ${currentPage + 1}/${totalPages})\n` +
          `⚡ <b>Mua trực tiếp tại Chat (Giao mã tự động):</b> ${chatCount} món\n` +
          `🛒 <b>Mua qua Gian hàng Mini App (Biến thể/Giao hàng):</b> ${miniCount} món\n` +
          `<i>Mỗi sản phẩm đều ghi rõ kênh bán để bạn chọn nhanh.</i>`;

    const rows: any[][] = [
      [
        { text: filter === 'all' ? (lang === 'en' ? '• All' : '• Tất cả') : (lang === 'en' ? 'All' : 'Tất cả'), callback_data: 'p:all:0' },
        { text: filter === 'chat' ? '• ⚡ Chat Bot' : '⚡ Chat Bot', callback_data: 'p:chat:0' },
        { text: filter === 'mini' ? '• 🛒 Mini App' : '🛒 Mini App', callback_data: 'p:mini:0' },
      ],
    ];

    for (const p of slice) {
      const prefix = p.channel_mode === 'BOT_CHAT_DIRECT' ? '⚡' : '🛒';
      const stockTag = p.channel_mode === 'BOT_CHAT_DIRECT' ? ` (${p.real_stock})` : '';
      const label = `${prefix} ${p.name.slice(0, 30)} — ${formatVnd(p.price_core)}${stockTag}`;
      rows.push([{ text: label, callback_data: `i:${p.id}` }]);
    }

    if (slice.length === 0) {
      rows.push([
        {
          text: lang === 'en' ? '🛒 Open Store Mini App' : '🛒 Mở Gian hàng Mini App',
          web_app: { url: buildSellerMiniAppUrl(origin, seller.slug, lang) },
        },
      ]);
    }

    const navRow: any[] = [];
    if (currentPage > 0) navRow.push({ text: '⬅️', callback_data: `p:${filter}:${currentPage - 1}` });
    navRow.push({ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' });
    if (currentPage + 1 < totalPages) navRow.push({ text: '➡️', callback_data: `p:${filter}:${currentPage + 1}` });
    rows.push(navRow);

    await telegramSendMessage(botToken, tgChatId, header, { inline_keyboard: rows }, fetchImpl);
  };

  const sendProductDetail = async (productId: string) => {
    const products = await listSellerProductsWithTelegramChannels(db, seller.id);
    const prod = products.find((p) => p.id === productId && p.channel_mode !== 'HIDDEN');
    if (!prod) {
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en' ? '❌ Product is no longer available.' : '❌ Sản phẩm không còn tồn tại hoặc đã tạm ẩn.',
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
        fetchImpl
      );
      return;
    }

    const miniAppProdUrl = buildSellerMiniAppUrl(origin, seller.slug, lang, prod.id);
    const channelLine = channelBadgeText(prod.channel_mode, lang);
    const rows: any[][] = [];

    if (prod.channel_mode === 'BOT_CHAT_DIRECT') {
      const [mConfig, sepayCfg, momoCfg, uqrCountRow] = await Promise.all([
        getMarketplaceConfig(db),
        db.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1').bind(seller.id).first<SellerSepayConfigRow>(),
        db.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1').bind(seller.id).first<SellerMomoConfigRow>(),
        db
          .prepare('SELECT COUNT(*) AS cnt FROM seller_qr_gateways WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0')
          .bind(seller.id)
          .first<{ cnt: number }>()
          .catch(() => ({ cnt: 0 })),
      ]);
      const sepayOk = evaluateSellerQrEligibility({ sepayConfig: sepayCfg, marketplaceConfig: mConfig }).eligible;
      const momoOk =
        prod.price_core >= 1000 &&
        evaluateSellerMomoEligibility({ momoConfig: momoCfg, marketplaceConfig: mConfig }).eligible;
      const uqrOk = Number(uqrCountRow?.cnt || 0) > 0;

      if (prod.real_stock > 0 && !prod.is_affiliate) {
        if (sepayOk) {
          rows.push([
            {
              text: lang === 'en' ? `🏦 Buy via VietQR SePay (${formatVnd(prod.price_core)})` : `🏦 Mua ngay bằng VietQR SePay (${formatVnd(prod.price_core)})`,
              callback_data: `b:sepay:${prod.id}`,
            },
          ]);
        }
        if (momoOk) {
          rows.push([
            {
              text: lang === 'en' ? `💜 Buy via MoMo (${formatVnd(prod.price_core)})` : `💜 Mua ngay bằng MoMo (${formatVnd(prod.price_core)})`,
              callback_data: `b:momo:${prod.id}`,
            },
          ]);
        }
        if (uqrOk) {
          rows.push([
            {
              text: lang === 'en' ? `🌐 Pay via Universal QR (${formatVnd(prod.price_core)})` : `🌐 Thanh toán Universal QR Quốc Tế (${formatVnd(prod.price_core)})`,
              web_app: { url: miniAppProdUrl },
            },
          ]);
        }
        if (walletEnabled && customer?.linked_member_id) {
          rows.push([
            {
              text: lang === 'en' ? `💎 Pay with Core Wallet (${formatCoreLabel(prod.price_core)})` : `💎 Thanh toán Ví Core (${formatCoreLabel(prod.price_core)})`,
              callback_data: `b:core:${prod.id}`,
            },
          ]);
        }
      } else if (prod.real_stock <= 0 && !prod.is_affiliate) {
        // Wave 2.3: Out-of-stock Restock Watch toggle ("🔔 Báo tôi khi có hàng")
        const existingWatch = await db
          .prepare(
            `SELECT id, status FROM seller_telegram_stock_watches
             WHERE seller_id = ? AND product_id = ? AND telegram_user_id = ? LIMIT 1`
          )
          .bind(seller.id, prod.id, tgUserId)
          .first<{ id: string; status: string }>();
        if (existingWatch?.status === 'ACTIVE') {
          rows.push([
            {
              text: lang === 'en' ? '🔕 Cancel Restock Alert' : '🔕 Hủy nhắc khi có hàng',
              callback_data: `w:off:${prod.id}`,
            },
          ]);
        } else {
          rows.push([
            {
              text: lang === 'en' ? '🔔 Notify Me When Back in Stock' : '🔔 Báo tôi khi có hàng',
              callback_data: `w:on:${prod.id}`,
            },
          ]);
        }
      }
    }

    rows.push([
      {
        text: lang === 'en' ? '🛒 Open Product in Store Mini App' : '🛒 Mở sản phẩm trong Gian hàng Mini App',
        web_app: { url: miniAppProdUrl },
      },
    ]);
    rows.push([
      { text: lang === 'en' ? '⬅️ Back to Catalog' : '⬅️ Quay lại danh mục', callback_data: 'p:all:0' },
      { text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' },
    ]);

    const descSnippet = prod.description ? `\n📝 ${escapeTelegramHtml(prod.description.slice(0, 220))}` : '';
    const detailHtml =
      `📦 <b>${escapeTelegramHtml(prod.name)}</b>\n` +
      `💰 ${lang === 'en' ? 'Price' : 'Giá bán'}: <b>${escapeTelegramHtml(formatVnd(prod.price_core))}</b>\n` +
      `📍 ${lang === 'en' ? 'Sales Channel' : 'Kênh bán'}: <b>${escapeTelegramHtml(channelLine)}</b>\n` +
      `📊 ${lang === 'en' ? 'Stock' : 'Tồn kho'}: <b>${prod.real_stock}</b> · 🛡️ ${lang === 'en' ? 'Warranty' : 'Bảo hành'}: ${prod.warranty_hours}h` +
      descSnippet;

    await telegramSendMessage(botToken, tgChatId, detailHtml, { inline_keyboard: rows }, fetchImpl);
  };

  const sendOrdersList = async () => {
    const res = await db
      .prepare(
        `SELECT so.id, so.order_code, so.product_name, so.price_core, so.status, so.payment_method, so.created_at
         FROM seller_telegram_bot_orders stbo
         JOIN seller_orders so ON so.id = stbo.order_id
         WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
         ORDER BY so.created_at DESC
         LIMIT 8`
      )
      .bind(seller.id, tgUserId)
      .all<any>();

    const rows = res?.results || [];
    if (rows.length === 0) {
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en' ? '📦 You have no orders in this shop yet.' : '📦 Bạn chưa có đơn hàng nào tại gian hàng này.',
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
        fetchImpl
      );
      return;
    }

    const lines = rows.map((o: any, idx: number) => {
      const icon = o.status === 'PAID' || o.status === 'DELIVERED' || o.status === 'COMPLETED' ? '✅' : o.status === 'PENDING_PAYMENT' ? '⏳' : '❌';
      return `${idx + 1}. ${icon} <code>${escapeTelegramHtml(o.order_code)}</code> — ${escapeTelegramHtml(String(o.product_name || '').slice(0, 26))} (${escapeTelegramHtml(formatVnd(Number(o.price_core || 0)))}) [${escapeTelegramHtml(o.status)}]`;
    });

    const buttons: any[][] = [];
    for (const o of rows.slice(0, 5)) {
      if (o.status === 'PAID' || o.status === 'DELIVERED') {
        buttons.push([
          { text: `🔑 ${o.order_code}`, callback_data: `r:${o.id}` },
          { text: lang === 'en' ? '🛠️ Report Issue' : '🛠️ Báo lỗi', callback_data: `rp:${o.id}` },
        ]);
      } else if (o.status === 'COMPLETED' || o.status === 'REPORTED' || o.status === 'DISPUTED') {
        buttons.push([{ text: `🔑 ${o.order_code}`, callback_data: `r:${o.id}` }]);
      } else if (o.status === 'PENDING_PAYMENT') {
        buttons.push([
          { text: `🔄 ${o.order_code}`, callback_data: `r:${o.id}` },
          { text: lang === 'en' ? '❌ Cancel' : '❌ Hủy đơn', callback_data: `x:${o.id}` },
        ]);
      }
    }
    buttons.push([{ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' }]);

    const html =
      (lang === 'en' ? '📦 <b>Your Recent Bot Orders:</b>\n\n' : '📦 <b>Đơn hàng Bot gần đây của bạn:</b>\n\n') +
      lines.join('\n');
    await telegramSendMessage(botToken, tgChatId, html, { inline_keyboard: buttons }, fetchImpl);
  };

  // Wave 2.2: Helper to display Owner Stock Import product picker (strictly digital AUTO_VAULT non-affiliate)
  const sendOwnerStockPicker = async (mode: 'STOCK_LINES' | 'STOCK_BLOCK', explicitProductId?: string) => {
    const autoVaultProducts = (await listSellerProductsWithTelegramChannels(db, seller.id)).filter(
      (p) => p.product_type === 'digital' && p.fulfillment_mode === 'AUTO_VAULT' && !p.is_affiliate
    );
    if (explicitProductId) {
      const target = autoVaultProducts.find((p) => p.id === explicitProductId);
      if (!target) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          '❌ Không tìm thấy sản phẩm số hợp lệ thuộc gian hàng của bạn để nạp kho.',
          undefined,
          fetchImpl
        );
        return;
      }
      const expIso = new Date(Date.now() + OWNER_STOCK_SESSION_TTL_MS).toISOString();
      await db
        .prepare(
          `INSERT INTO seller_telegram_owner_sessions (seller_id, telegram_chat_id, action_type, target_product_id, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(seller_id, telegram_chat_id) DO UPDATE SET
             action_type = excluded.action_type,
             target_product_id = excluded.target_product_id,
             expires_at = excluded.expires_at`
        )
        .bind(seller.id, tgChatId, mode, target.id, expIso, nowIso)
        .run();

      const modeHint =
        mode === 'STOCK_BLOCK'
          ? 'Gửi các khối nhiều dòng ngăn cách nhau bằng 1 dòng chứa dấu <code>|</code> hoặc <code>---</code>.'
          : 'Gửi danh sách mã, <b>mỗi dòng 1 mã/tài khoản</b>.';
      await telegramSendMessage(
        botToken,
        tgChatId,
        `📥 <b>Chế độ nhập kho nhanh (${mode === 'STOCK_BLOCK' ? 'Khối nhiều dòng' : 'Từng dòng'})</b>\n` +
          `📦 Sản phẩm: <b>${escapeTelegramHtml(target.name)}</b> (Tồn hiện tại: <b>${target.real_stock}</b>)\n\n` +
          `${modeHint}\n` +
          `• Tối đa <b>${OWNER_STOCK_MAX_ITEMS_PER_MSG}</b> mã mỗi tin nhắn (tự mã hóa AES-256-GCM & lọc trùng).\n` +
          `• Phiên nhập kho tự hết hạn sau <b>10 phút</b>.`,
        {
          inline_keyboard: [[{ text: '❌ Hủy nhập kho', callback_data: 'st:cancel' }]],
        },
        fetchImpl
      );
      return;
    }

    if (autoVaultProducts.length === 0) {
      await telegramSendMessage(
        botToken,
        tgChatId,
        '📦 Gian hàng chưa có sản phẩm số nào để nạp kho qua Bot. Hãy tạo sản phẩm trong Kênh Người Bán trước.',
        undefined,
        fetchImpl
      );
      return;
    }

    const modeCode = mode === 'STOCK_BLOCK' ? 'B' : 'L';
    const buttons: any[][] = autoVaultProducts.slice(0, 12).map((p) => [
      {
        text: `${mode === 'STOCK_BLOCK' ? '🧱' : '📥'} ${p.name.slice(0, 32)} (tồn: ${p.real_stock})`,
        callback_data: `st:pick:${modeCode}:${p.id}`,
      },
    ]);
    buttons.push([{ text: '❌ Đóng', callback_data: 'st:cancel' }]);

    await telegramSendMessage(
      botToken,
      tgChatId,
      `🔐 <b>Nhập kho nhanh cho Chủ shop (${mode === 'STOCK_BLOCK' ? '/stock_block — Khối |' : '/stock — Từng dòng'})</b>\n` +
        `Chọn sản phẩm bạn muốn nạp thêm mã kho ngay trong chat:`,
      { inline_keyboard: buttons },
      fetchImpl
    );
  };

  // Handle text commands
  if (message?.text) {
    const text = String(message.text).trim();
    if (text.startsWith('/start')) {
      const arg = text.split(/\s+/)[1] || '';
      if (arg.startsWith('link_')) {
        if (!walletEnabled) {
          await sendWelcome(
            lang === 'en'
              ? '⛔ Core Wallet linking is temporarily disabled while the Platform Wallet is turned off. You can still buy via VietQR / MoMo.'
              : '⛔ Tính năng liên kết Ví Core đang tạm tắt do Ví Sàn tạm ngừng. Bạn vẫn có thể mua nhanh bằng VietQR / MoMo.'
          );
          return { handled: true, action: 'start_link_disabled_wallet_off' };
        }
        const token = arg.slice(5).trim();
        const tokRow = await db
          .prepare(
            `SELECT token, member_id, expires_at, used_at FROM seller_telegram_link_tokens
             WHERE token = ? AND seller_id = ? LIMIT 1`
          )
          .bind(token, seller.id)
          .first<{ token: string; member_id: string; expires_at: string; used_at: string | null }>();

        if (!tokRow || tokRow.used_at || Date.parse(tokRow.expires_at) <= Date.now()) {
          await sendWelcome(
            lang === 'en'
              ? '⚠️ Link token is invalid or expired. Please generate a fresh link from Universal Mall.'
              : '⚠️ Mã liên kết đã hết hạn hoặc không hợp lệ. Vui lòng tạo lại mã mới trên Universal Mall.'
          );
          return { handled: true, action: 'start_link_expired' };
        }

        try {
          await db.batch([
            db
              .prepare(
                `SELECT CASE WHEN (
                   (SELECT used_at FROM seller_telegram_link_tokens WHERE token = ? AND seller_id = ?) IS NULL
                 ) THEN 1 ELSE json('{"bad_invariant') END`
              )
              .bind(token, seller.id),
            db
              .prepare('UPDATE seller_telegram_link_tokens SET used_at = ? WHERE token = ? AND used_at IS NULL')
              .bind(nowIso, token),
            // Enforce 1 Telegram account per (seller_id, linked_member_id) so old devices cannot keep spending
            db
              .prepare(
                `UPDATE seller_telegram_customers
                 SET linked_member_id = NULL, linked_at = NULL
                 WHERE seller_id = ? AND linked_member_id = ? AND telegram_user_id <> ?`
              )
              .bind(seller.id, tokRow.member_id, tgUserId),
            db
              .prepare(
                `UPDATE seller_telegram_customers
                 SET linked_member_id = ?, linked_at = ?, last_seen_at = ?
                 WHERE seller_id = ? AND telegram_user_id = ?`
              )
              .bind(tokRow.member_id, nowIso, nowIso, seller.id, tgUserId),
            db
              .prepare(
                `SELECT CASE WHEN (
                   (SELECT linked_member_id FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ?) = ?
                 ) THEN 1 ELSE json('{"bad_invariant') END`
              )
              .bind(seller.id, tgUserId, tokRow.member_id),
          ]);
        } catch {
          await sendWelcome(
            lang === 'en'
              ? '⚠️ Link token was already used or could not be bound. Please generate a fresh link.'
              : '⚠️ Mã liên kết đã được dùng hoặc không thể gắn tài khoản. Vui lòng tạo lại mã mới.'
          );
          return { handled: true, action: 'start_link_expired' };
        }

        await sendWelcome(
          lang === 'en'
            ? '✅ <b>Universal Mall account linked!</b> You can now pay with your Core Wallet directly in this Bot.'
            : '✅ <b>Liên kết tài khoản Universal Mall thành công!</b> Bạn đã có thể thanh toán nhanh bằng Ví Core ngay trong Bot.'
        );
        return { handled: true, action: 'start_link_success' };
      }

      await sendWelcome();
      return { handled: true, action: 'start' };
    }
    if (text.startsWith('/shop') || text.startsWith('/menu')) {
      await sendProductList('all', 0);
      return { handled: true, action: 'shop' };
    }
    if (text.startsWith('/orders')) {
      await sendOrdersList();
      return { handled: true, action: 'orders' };
    }
    if (text.startsWith('/lang')) {
      lang = lang === 'en' ? 'vi' : 'en';
      await db
        .prepare('UPDATE seller_telegram_customers SET preferred_lang = ? WHERE seller_id = ? AND telegram_user_id = ?')
        .bind(lang, seller.id, tgUserId)
        .run()
        .catch(() => {});
      await sendWelcome(lang === 'en' ? '🌐 Language switched to English.' : '🌐 Đã chuyển ngôn ngữ sang Tiếng Việt.');
      return { handled: true, action: 'lang' };
    }
    if (text.startsWith('/unlink')) {
      await db
        .prepare(
          `UPDATE seller_telegram_customers
           SET linked_member_id = NULL, linked_at = NULL
           WHERE seller_id = ? AND telegram_user_id = ?`
        )
        .bind(seller.id, tgUserId)
        .run()
        .catch(() => {});
      await sendWelcome(
        lang === 'en'
          ? '🔓 Core Wallet unlinked from this Bot. You can still buy anytime via VietQR / MoMo.'
          : '🔓 Đã hủy liên kết Ví Core khỏi Bot này. Bạn vẫn có thể mua nhanh bằng VietQR / MoMo.'
      );
      return { handled: true, action: 'unlink' };
    }
    if (text.startsWith('/link')) {
      if (!walletEnabled) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Core Wallet linking is temporarily disabled while the Platform Wallet is turned off. Please pay via VietQR / MoMo.'
            : '⛔ Liên kết Ví Core hiện đang tạm tắt do Ví Sàn tạm ngừng. Bạn vẫn có thể mua hàng nhanh bằng VietQR / MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
          fetchImpl
        );
        return { handled: true, action: 'link_disabled_wallet_off' };
      }
      const miniAppUrl = buildSellerMiniAppUrl(origin, seller.slug, lang);
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `🔗 <b>Link Core Wallet</b>\nOpen the Store Mini App or log in at Universal Mall to generate a 1-time link for <b>@${escapeTelegramHtml(bot.bot_username)}</b>.\n\nCurrent status: <b>${customer?.linked_member_id ? 'Linked ✅' : 'Not linked (Guest VietQR/MoMo ready)'}</b>`
          : `🔗 <b>Liên kết Ví Core Universal Mall</b>\nMở Gian hàng Mini App hoặc đăng nhập Universal Mall để tạo liên kết 1 lần với <b>@${escapeTelegramHtml(bot.bot_username)}</b>.\n\nTrạng thái hiện tại: <b>${customer?.linked_member_id ? 'Đã liên kết ✅' : 'Chưa liên kết (vẫn mua nhanh bằng VietQR/MoMo bình thường)'}</b>`,
        {
          inline_keyboard: [
            [{ text: lang === 'en' ? '🛒 Open Store Mini App' : '🛒 Mở Gian hàng Mini App', web_app: { url: miniAppUrl } }],
            [{ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'link_info' };
    }
    if (text.startsWith('/help')) {
      const warranty = lang === 'en' ? bot.warranty_note_en || bot.warranty_note_vi : bot.warranty_note_vi || bot.warranty_note_en;
      const ownerCmdHint = isVerifiedOwnerPrivateChat
        ? '\n🔐 <i>Owner: /stock, /stock_block, /source_scan, /source_mode [approval|auto]</i>'
        : '';
      const supportHtml =
        `💬 <b>${escapeTelegramHtml(seller.name)} — ${lang === 'en' ? 'Support & Warranty' : 'Hỗ trợ & Bảo hành'}</b>\n\n` +
        (bot.support_contact ? `📞 ${lang === 'en' ? 'Support' : 'CSKH'}: ${escapeTelegramHtml(bot.support_contact)}\n` : '') +
        (warranty ? `🛡️ ${lang === 'en' ? 'Warranty' : 'Bảo hành'}: ${escapeTelegramHtml(warranty)}\n` : '') +
        (isSafeHttpsUrl(bot.channel_url) ? `📢 ${lang === 'en' ? 'Channel' : 'Kênh thông báo'}: ${escapeTelegramHtml(bot.channel_url)}\n` : '') +
        `\n<i>Commands: ${walletEnabled ? '/start, /shop, /orders, /link, /lang, /help' : '/start, /shop, /orders, /lang, /help'}</i>${ownerCmdHint}`;
      await telegramSendMessage(botToken, tgChatId, supportHtml, buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled), fetchImpl);
      return { handled: true, action: 'help' };
    }

    // Wave 2.2: Verified owner-only in-chat stock import commands (/stock & /stock_block)
    if (isVerifiedOwnerPrivateChat && (text === '/stock' || text.startsWith('/stock ') || text === '/stock_block' || text.startsWith('/stock_block '))) {
      const isBlock = text === '/stock_block' || text.startsWith('/stock_block ');
      const argProdId = text.split(/\s+/)[1]?.trim() || undefined;
      await sendOwnerStockPicker(isBlock ? 'STOCK_BLOCK' : 'STOCK_LINES', argProdId);
      return { handled: true, action: isBlock ? 'owner_stock_block_prompt' : 'owner_stock_prompt' };
    }

    // Chặng 10B: Owner-only API Sourcing Bot commands (/source_scan & /source_mode)
    if (
      text === '/source_scan' ||
      text.startsWith('/source_scan ') ||
      text === '/source_mode' ||
      text.startsWith('/source_mode ')
    ) {
      if (!isVerifiedOwnerPrivateChat) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Owner-only command. Only the verified shop owner chat can run sourcing controls.'
            : '⛔ Lệnh chỉ dành cho chủ gian hàng đã xác minh.',
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'sourcing_owner_only_denied' };
      }

      if (text === '/source_scan' || text.startsWith('/source_scan ')) {
        const scanRes = await runSellerApiSourcingScan(db, env, seller.id, {
          fetchImpl,
          telegramFetchImpl: fetchImpl,
          skipDnsCheck: fetchImpl !== fetch,
          actorTag: `TG_OWNER:${tgUserId}`,
        });
        if (!scanRes.ok) {
          await telegramSendMessage(
            botToken,
            tgChatId,
            `⚠️ Không thể quét nguồn hàng: ${escapeTelegramHtml(scanRes.error || scanRes.code || 'UNKNOWN_ERROR')}`,
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'owner_source_scan_error' };
        }
        await telegramSendMessage(
          botToken,
          tgChatId,
          `🛰️ <b>Quét nguồn hàng API hoàn tất</b>\n` +
            `⚙️ Chế độ hiệu lực: <code>${escapeTelegramHtml(scanRes.effectiveMode)}</code>\n` +
            `🔎 Đã quét: <b>${scanRes.scanned || 0}</b> | ⚡ Tự đăng: <b>${scanRes.autoPublished || 0}</b> | ⏳ Chờ duyệt: <b>${scanRes.queuedApproval || 0}</b>\n` +
            `🛡️ Bỏ qua (Anti-Loss/Trần giá): <b>${scanRes.skippedGuard || 0}</b> | ♻️ Trùng cũ: <b>${scanRes.skippedExisting || 0}</b>`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_source_scan_ok' };
      }

      const modeArg = (text.split(/\s+/)[1] || '').trim().toLowerCase();
      const existingCfg = await getSellerSourcingConfig(db, seller.id);
      if (!existingCfg) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          '⚠️ Chưa cấu hình URL nguồn hàng API. Hãy vào Kênh Người Bán → Bot Telegram → Săn nguồn hàng API để cài đặt trước.',
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_source_mode_missing_config' };
      }
      if (modeArg !== 'approval' && modeArg !== 'auto') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          `⚙️ Chế độ hiện tại: <code>${escapeTelegramHtml(existingCfg.publish_mode)}</code>\n` +
            `Dùng <code>/source_mode approval</code> (duyệt tay trước khi đăng) hoặc <code>/source_mode auto</code> (tự động đăng).`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_source_mode_help' };
      }
      const nextMode = modeArg === 'auto' ? 'AUTO_PUBLISH' : 'APPROVAL_REQUIRED';
      const updRes = await upsertSellerSourcingConfig(
        db,
        env,
        seller.id,
        { publish_mode: nextMode },
        { skipDnsCheck: fetchImpl !== fetch }
      );
      if (!updRes.ok) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          `⛔ Không thể đổi chế độ: ${escapeTelegramHtml(updRes.error)}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_source_mode_denied' };
      }
      await telegramSendMessage(
        botToken,
        tgChatId,
        `✅ Đã chuyển chế độ Bot săn nguồn hàng sang <b>${escapeTelegramHtml(updRes.config.publish_mode)}</b>.`,
        undefined,
        fetchImpl
      );
      return { handled: true, action: 'owner_source_mode_updated' };
    }

    // Wave 2.2: Handle owner raw stock payload reply when an active unexpired session exists
    if (isVerifiedOwnerPrivateChat && !text.startsWith('/')) {
      const activeSession = await db
        .prepare(
          `SELECT action_type, target_product_id, expires_at
           FROM seller_telegram_owner_sessions
           WHERE seller_id = ? AND telegram_chat_id = ? LIMIT 1`
        )
        .bind(seller.id, tgChatId)
        .first<{ action_type: 'STOCK_LINES' | 'STOCK_BLOCK'; target_product_id: string; expires_at: string }>();

      if (activeSession) {
        if (Date.parse(activeSession.expires_at) <= Date.now()) {
          await db
            .prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ? AND telegram_chat_id = ?')
            .bind(seller.id, tgChatId)
            .run()
            .catch(() => {});
          await telegramSendMessage(
            botToken,
            tgChatId,
            '⌛ Phiên nhập kho đã hết hạn (quá 10 phút). Gõ /stock hoặc /stock_block để mở phiên mới.',
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_session_expired' };
        }

        const parsed = parseOwnerStockPayload(text, activeSession.action_type);
        if (parsed.items.length === 0) {
          await telegramSendMessage(
            botToken,
            tgChatId,
            '⚠️ Không nhận diện được mã hợp lệ nào. Gửi lại danh sách mã hoặc bấm Hủy nhập kho.',
            { inline_keyboard: [[{ text: '❌ Hủy nhập kho', callback_data: 'st:cancel' }]] },
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_empty' };
        }
        if (parsed.items.length > OWNER_STOCK_MAX_ITEMS_PER_MSG) {
          await telegramSendMessage(
            botToken,
            tgChatId,
            `⚠️ Mỗi tin nhắn nhập kho qua Bot tối đa <b>${OWNER_STOCK_MAX_ITEMS_PER_MSG}</b> mã (bạn vừa gửi ${parsed.items.length} mã). Hãy chia nhỏ tin nhắn hoặc dùng Kênh Người Bán (tối đa 1.000 mã/lần).`,
            { inline_keyboard: [[{ text: '❌ Hủy nhập kho', callback_data: 'st:cancel' }]] },
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_over_limit' };
        }

        const codeSecretKey = String(env.MARKETPLACE_CODE_KEY || '').trim();
        if (codeSecretKey.length < 16) {
          await telegramSendMessage(
            botToken,
            tgChatId,
            '❌ Máy chủ chưa cấu hình khóa mã hóa kho mã (MARKETPLACE_CODE_KEY). Không thể nhập kho lúc này.',
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_missing_key' };
        }

        const targetProd = await db
          .prepare(
            `SELECT id, name FROM seller_products
             WHERE id = ? AND seller_id = ?
               AND LOWER(COALESCE(product_type, 'digital')) = 'digital'
               AND UPPER(COALESCE(fulfillment_mode, 'AUTO_VAULT')) = 'AUTO_VAULT'
               AND COALESCE(is_affiliate, 0) = 0
               AND deleted_at IS NULL
             LIMIT 1`
          )
          .bind(activeSession.target_product_id, seller.id)
          .first<{ id: string; name: string }>();
        if (!targetProd) {
          await db
            .prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ? AND telegram_chat_id = ?')
            .bind(seller.id, tgChatId)
            .run()
            .catch(() => {});
          await telegramSendMessage(
            botToken,
            tgChatId,
            '❌ Sản phẩm mục tiêu không còn hợp lệ (chỉ hỗ trợ sản phẩm số giao tự động AUTO_VAULT).',
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_product_missing' };
        }

        const existingHashesRows = await db
          .prepare('SELECT code_hash FROM seller_codes WHERE seller_id = ? AND deleted_at IS NULL')
          .bind(seller.id)
          .all<{ code_hash: string }>();
        const existingHashSet = new Set((existingHashesRows?.results || []).map((r) => r.code_hash).filter(Boolean));
        const inputHashSet = new Set<string>();
        const batchId = `tgbat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        let addedCount = 0;
        let duplicateCount = 0;
        const insertStmts: D1PreparedStatement[] = [];

        for (const rawCode of parsed.items) {
          const cHash = await hashCode(rawCode);
          if (inputHashSet.has(cHash) || existingHashSet.has(cHash)) {
            duplicateCount += 1;
            continue;
          }
          inputHashSet.add(cHash);
          const encrypted = await encryptCode(rawCode, codeSecretKey);
          const codeId = `scd_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
          insertStmts.push(
            db
              .prepare(
                `INSERT INTO seller_codes (
                   id, seller_id, product_id, code_encrypted, code_hash,
                   status, batch_id, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, 'IN_STOCK', ?, ?, ?)`
              )
              .bind(codeId, seller.id, targetProd.id, encrypted, cHash, batchId, nowIso, nowIso)
          );
          addedCount += 1;
        }

        const batchStmts: D1PreparedStatement[] = [
          db
            .prepare(
              `SELECT CASE WHEN EXISTS(
                 SELECT 1 FROM seller_products
                 WHERE id = ? AND seller_id = ?
                   AND LOWER(COALESCE(product_type, 'digital')) = 'digital'
                   AND UPPER(COALESCE(fulfillment_mode, 'AUTO_VAULT')) = 'AUTO_VAULT'
                   AND COALESCE(is_affiliate, 0) = 0
                   AND deleted_at IS NULL
               ) THEN 1 ELSE json('{"bad_invariant') END`
            )
            .bind(targetProd.id, seller.id),
          ...insertStmts,
          db
            .prepare(
              `UPDATE seller_products
               SET stock_quantity = (
                     SELECT COUNT(*) FROM seller_codes
                     WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
                   ),
                   updated_at = ?
               WHERE id = ? AND seller_id = ?`
            )
            .bind(targetProd.id, nowIso, targetProd.id, seller.id),
          db
            .prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ? AND telegram_chat_id = ?')
            .bind(seller.id, tgChatId),
        ];

        await db.batch(batchStmts);

        const newStockRow = await db
          .prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL")
          .bind(targetProd.id)
          .first<{ cnt: number }>();
        const newStock = Number(newStockRow?.cnt || 0);

        // Audit strictly to real security_logs table (ZERO plaintext codes!)
        const secId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await db
          .prepare(
            `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
             VALUES (?, ?, ?, 'SELLER_TG_BOT_OWNER_STOCK_IMPORT', ?, 'INFO', ?, datetime('now'))`
          )
          .bind(
            secId,
            `TG_OWNER:${tgUserId}`,
            `${seller.slug}@store.local`,
            targetProd.id,
            JSON.stringify({
              seller_id: seller.id,
              batch_id: batchId,
              mode: activeSession.action_type,
              added_count: addedCount,
              duplicate_count: duplicateCount,
              skipped_too_long: parsed.skippedTooLong,
              new_stock: newStock,
            })
          )
          .run()
          .catch(() => {});

        let restockNotified = 0;
        if (addedCount > 0) {
          await syncAffiliatePriceAndStock(db, targetProd.id, 'STOCK_CHANGE', { newStock }).catch(() => {});
          await evaluateDigitalWatchRules(db, { productId: targetProd.id, sellerId: seller.id, limit: 50 }).catch(() => {});
          const watchRes = await notifySellerTelegramRestockWatchers(db, env, seller.id, targetProd.id, addedCount, origin).catch(() => ({
            attempted: 0,
            notified: 0,
          }));
          restockNotified = watchRes.notified;
        }

        await telegramSendMessage(
          botToken,
          tgChatId,
          `✅ <b>Nhập kho thành công!</b>\n` +
            `📦 Sản phẩm: <b>${escapeTelegramHtml(targetProd.name)}</b>\n` +
            `➕ Đã thêm mới: <b>${addedCount}</b> mã\n` +
            `♻️ Bỏ qua trùng lặp: <b>${duplicateCount}</b> mã` +
            (parsed.skippedTooLong > 0 ? `\n⚠️ Bỏ qua quá dài (>2000 ký tự): <b>${parsed.skippedTooLong}</b>` : '') +
            `\n📊 Tồn kho hiện tại: <b>${newStock}</b>` +
            (restockNotified > 0 ? `\n🔔 Đã báo có hàng lại cho <b>${restockNotified}</b> khách đang chờ.` : ''),
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_stock_imported' };
      }
    }

    await sendWelcome();
    return { handled: true, action: 'fallback_welcome' };
  }

  // Handle Inline Callback Queries
  if (callback?.data) {
    const data = String(callback.data).trim();
    const cbId = String(callback.id || '');
    if (cbId) {
      await telegramAnswerCallbackQuery(botToken, cbId, undefined, false, fetchImpl).catch(() => {});
    }

    // Chặng 10B: Owner-only sourcing candidate approve/reject callbacks (src_ok:<id> | src_no:<id>)
    if (data.startsWith('src_ok:') || data.startsWith('src_no:')) {
      if (!isVerifiedOwnerPrivateChat) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Owner-only action. Only the verified shop owner can approve or reject sourcing items.'
            : '⛔ Thao tác chỉ dành cho chủ gian hàng đã xác minh.',
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'sourcing_owner_only_denied' };
      }
      const candidateId = data.slice(7).trim();
      const decision = data.startsWith('src_ok:') ? 'APPROVE' : 'REJECT';
      const decRes = await decideSellerSourcingCandidate(db, env, {
        sellerId: seller.id,
        candidateId,
        decision,
        actorTag: `TG_OWNER:${tgUserId}`,
      });
      if (!decRes.ok) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          decRes.alreadyProcessed
            ? `ℹ️ Sản phẩm ứng viên <code>${escapeTelegramHtml(candidateId)}</code> đã được xử lý trước đó.`
            : `❌ Không thể xử lý ứng viên: ${escapeTelegramHtml(decRes.error)}`,
          undefined,
          fetchImpl
        );
        return {
          handled: true,
          action: decRes.alreadyProcessed ? 'cb_sourcing_already_processed' : 'cb_sourcing_error',
        };
      }
      if (decRes.status === 'APPROVED_PUBLISHED') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          `✅ <b>Đã duyệt & đăng lên gian hàng qua MCP!</b>\n` +
            `📦 <b>${escapeTelegramHtml(decRes.title || candidateId)}</b>\n` +
            `🆔 Product ID: <code>${escapeTelegramHtml(decRes.productId || '')}</code>\n` +
            `🔑 Mã kho đã đồng bộ: <b>${decRes.insertedCodes || 0}</b>`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_sourcing_approve' };
      }
      await telegramSendMessage(
        botToken,
        tgChatId,
        `🗑️ Đã bỏ qua sản phẩm ứng viên <b>${escapeTelegramHtml(decRes.title || candidateId)}</b>.`,
        undefined,
        fetchImpl
      );
      return { handled: true, action: 'cb_sourcing_reject' };
    }

    if (data === 'm:home') {
      await sendWelcome();
      return { handled: true, action: 'cb_home' };
    }
    if (data === 'l:vi' || data === 'l:en') {
      lang = data === 'l:en' ? 'en' : 'vi';
      await db
        .prepare('UPDATE seller_telegram_customers SET preferred_lang = ? WHERE seller_id = ? AND telegram_user_id = ?')
        .bind(lang, seller.id, tgUserId)
        .run()
        .catch(() => {});
      await sendWelcome(lang === 'en' ? '🌐 Switched to English.' : '🌐 Đã chuyển sang Tiếng Việt.');
      return { handled: true, action: 'cb_lang' };
    }
    if (data === 'o:list') {
      await sendOrdersList();
      return { handled: true, action: 'cb_orders' };
    }
    if (data === 'h:support') {
      const warranty = lang === 'en' ? bot.warranty_note_en || bot.warranty_note_vi : bot.warranty_note_vi || bot.warranty_note_en;
      const supportHtml =
        `💬 <b>${escapeTelegramHtml(seller.name)} — ${lang === 'en' ? 'Support & Warranty' : 'Hỗ trợ & Bảo hành'}</b>\n\n` +
        (bot.support_contact ? `📞 ${lang === 'en' ? 'Contact' : 'Liên hệ'}: ${escapeTelegramHtml(bot.support_contact)}\n` : '') +
        (warranty ? `🛡️ ${lang === 'en' ? 'Policy' : 'Chính sách'}: ${escapeTelegramHtml(warranty)}\n` : '') +
        (isSafeHttpsUrl(bot.channel_url) ? `📢 ${lang === 'en' ? 'Channel' : 'Kênh'}: ${escapeTelegramHtml(bot.channel_url)}` : '');
      await telegramSendMessage(botToken, tgChatId, supportHtml, buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled), fetchImpl);
      return { handled: true, action: 'cb_support' };
    }
    if (data === 'u:link') {
      if (!walletEnabled) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Core Wallet linking is currently disabled while the Platform Wallet is turned off. You can pay directly with VietQR / MoMo.'
            : '⛔ Chức năng liên kết Ví Core hiện đang tạm tắt do Ví Sàn tạm ngừng. Vui lòng thanh toán trực tiếp qua VietQR / MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
          fetchImpl
        );
        return { handled: true, action: 'cb_link_disabled_wallet_off' };
      }
      const miniAppUrl = buildSellerMiniAppUrl(origin, seller.slug, lang);
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `🔗 <b>Core Wallet Status:</b> ${customer?.linked_member_id ? 'Linked ✅' : 'Guest Mode (VietQR / MoMo ready)'}\nTo link your Universal Mall Core Wallet, sign in on the web store and create a 1-time bot link.`
          : `🔗 <b>Trạng thái Ví Core:</b> ${customer?.linked_member_id ? 'Đã liên kết ✅' : 'Chế độ Khách nhanh (mua ngay bằng VietQR / MoMo)'}\nĐể dùng Ví Core, hãy đăng nhập Universal Mall và tạo liên kết 1 lần cho Bot này.`,
        {
          inline_keyboard: [
            [{ text: lang === 'en' ? '🛒 Open Store Mini App' : '🛒 Mở Gian hàng Mini App', web_app: { url: miniAppUrl } }],
            [{ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'cb_link' };
    }
    if (data.startsWith('p:')) {
      const parts = data.split(':');
      const filter = parts[1] === 'chat' ? 'chat' : parts[1] === 'mini' ? 'mini' : 'all';
      const page = Math.max(0, Number.parseInt(parts[2] || '0', 10) || 0);
      await sendProductList(filter, page);
      return { handled: true, action: 'cb_page' };
    }
    if (data.startsWith('i:')) {
      await sendProductDetail(data.slice(2));
      return { handled: true, action: 'cb_item' };
    }
    if (data.startsWith('b:core:')) {
      if (!walletEnabled) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Core Wallet payment is temporarily disabled. Please pay via VietQR SePay or MoMo.'
            : '⛔ Thanh toán Ví Core hiện đang tạm tắt. Vui lòng chọn VietQR SePay hoặc MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
          fetchImpl
        );
        return { handled: true, action: 'cb_core_disabled_wallet_off' };
      }
      // 2-step confirmation before debiting Core Wallet!
      const prodId = data.slice(7);
      const products = await listSellerProductsWithTelegramChannels(db, seller.id);
      const prod = products.find((p) => p.id === prodId && p.channel_mode === 'BOT_CHAT_DIRECT');
      if (!prod) {
        await telegramSendMessage(botToken, tgChatId, lang === 'en' ? '❌ Product unavailable.' : '❌ Sản phẩm không khả dụng.', undefined, fetchImpl);
        return { handled: true, action: 'cb_core_missing' };
      }
      const tapNonce = Array.from(crypto.getRandomValues(new Uint8Array(3)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `💎 <b>Confirm Core Wallet Payment</b>\n\n📦 Product: <b>${escapeTelegramHtml(prod.name)}</b>\n💰 Deduct: <b>${escapeTelegramHtml(formatCoreLabel(prod.price_core))}</b>\n\nTap Confirm to pay and receive your code instantly.`
          : `💎 <b>Xác nhận thanh toán bằng Ví Core</b>\n\n📦 Sản phẩm: <b>${escapeTelegramHtml(prod.name)}</b>\n💰 Số tiền trừ ví: <b>${escapeTelegramHtml(formatCoreLabel(prod.price_core))}</b>\n\nBấm Xác nhận để trừ ví và nhận mã ngay lập tức.`,
        {
          inline_keyboard: [
            [{ text: lang === 'en' ? `✅ Confirm (-${formatCoreLabel(prod.price_core)})` : `✅ Xác nhận trừ ${formatCoreLabel(prod.price_core)}`, callback_data: `c:core:${prod.id}:${prod.price_core}:${tapNonce}` }],
            [{ text: lang === 'en' ? '❌ Cancel' : '❌ Hủy bỏ', callback_data: `i:${prod.id}` }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'cb_core_confirm_prompt' };
    }
    if (data.startsWith('c:core:') || data.startsWith('b:sepay:') || data.startsWith('b:momo:')) {
      const isCore = data.startsWith('c:core:');
      if (isCore && !walletEnabled) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Core Wallet payment is temporarily disabled. Please pay via VietQR SePay or MoMo.'
            : '⛔ Thanh toán Ví Core hiện đang tạm tắt. Vui lòng chọn VietQR SePay hoặc MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
          fetchImpl
        );
        return { handled: true, action: 'cb_core_confirm_disabled_wallet_off' };
      }
      const isMomo = data.startsWith('b:momo:');
      let prodId = '';
      let expectedCorePrice: number | null = null;
      let coreTapNonce = '';
      if (isCore) {
        let rest = data.slice(7);
        const lastColon = rest.lastIndexOf(':');
        const tail = lastColon > 0 ? rest.slice(lastColon + 1) : '';
        if (lastColon > 0 && /^[a-f0-9]{6}$/i.test(tail)) {
          const prevColon = rest.slice(0, lastColon).lastIndexOf(':');
          if (prevColon > 0 && /^\d+$/.test(rest.slice(prevColon + 1, lastColon))) {
            coreTapNonce = tail.toLowerCase();
            expectedCorePrice = Number(rest.slice(prevColon + 1, lastColon));
            prodId = rest.slice(0, prevColon);
          } else {
            prodId = rest;
          }
        } else if (lastColon > 0 && /^\d+$/.test(tail)) {
          prodId = rest.slice(0, lastColon);
          expectedCorePrice = Number(tail);
        } else {
          prodId = rest;
        }
      } else {
        prodId = isMomo ? data.slice(7) : data.slice(8);
      }

      if (isCore) {
        const cbMsgId = callback.message?.message_id;
        const lockSuffix = coreTapNonce
          ? `n_${coreTapNonce}`
          : cbMsgId
            ? `m_${cbMsgId}_${prodId}`
            : `c_${cbId || Date.now()}`;
        const tapLockKey = `tg_ccore_once_${bot.seller_id}_${tgUserId}_${lockSuffix}`;
        const tapClaimRes = await db
          .prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, '1', ?)`)
          .bind(tapLockKey, nowIso)
          .run()
          .catch(() => null);
        if (tapClaimRes && Number((tapClaimRes as any)?.meta?.changes ?? (tapClaimRes as any)?.changes ?? 0) !== 1) {
          return { handled: true, action: 'cb_core_duplicate_tap' };
        }
        if (cbMsgId) {
          await callSellerTelegramApi(
            botToken,
            'editMessageReplyMarkup',
            { chat_id: tgChatId, message_id: cbMsgId, reply_markup: { inline_keyboard: [] } },
            fetchImpl
          ).catch(() => {});
        }
      }

      const products = await listSellerProductsWithTelegramChannels(db, seller.id);
      const prod = products.find((p) => p.id === prodId);
      if (!prod) {
        await telegramSendMessage(botToken, tgChatId, lang === 'en' ? '❌ Product unavailable.' : '❌ Sản phẩm không khả dụng.', undefined, fetchImpl);
        return { handled: true, action: 'cb_buy_missing' };
      }
      if (isCore && expectedCorePrice !== null && prod.price_core !== expectedCorePrice) {
        const freshNonce = Array.from(crypto.getRandomValues(new Uint8Array(3)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⚠️ <b>Price Changed!</b>\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\nNew price: <b>${escapeTelegramHtml(formatCoreLabel(prod.price_core))}</b> (was ${escapeTelegramHtml(formatCoreLabel(expectedCorePrice))}).\nPlease re-confirm before paying.`
            : `⚠️ <b>Giá sản phẩm vừa thay đổi!</b>\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\nGiá mới: <b>${escapeTelegramHtml(formatCoreLabel(prod.price_core))}</b> (trước đó: ${escapeTelegramHtml(formatCoreLabel(expectedCorePrice))}).\nVui lòng xác nhận lại nếu bạn vẫn muốn mua.`,
          {
            inline_keyboard: [
              [{ text: lang === 'en' ? `✅ Confirm New Price (-${formatCoreLabel(prod.price_core)})` : `✅ Xác nhận giá mới (${formatCoreLabel(prod.price_core)})`, callback_data: `c:core:${prod.id}:${prod.price_core}:${freshNonce}` }],
              [{ text: lang === 'en' ? '❌ Cancel' : '❌ Hủy bỏ', callback_data: `i:${prod.id}` }],
            ],
          },
          fetchImpl
        );
        return { handled: true, action: 'cb_core_price_changed' };
      }

      const orderRes = await createTelegramBotDirectOrder({
        db,
        env,
        bot,
        seller,
        product: prod,
        customer: customer || {
          telegram_user_id: tgUserId,
          telegram_chat_id: tgChatId,
          telegram_username: tgUsername,
          telegram_first_name: tgFirstName,
          linked_member_id: null,
        },
        paymentMethod: isCore ? 'CORE' : isMomo ? 'MOMO_DIRECT' : 'QR_SEPAY',
        origin,
      });

      if (!orderRes.ok) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          `⚠️ ${escapeTelegramHtml(lang === 'en' ? orderRes.message_en : orderRes.message_vi)}`,
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
          fetchImpl
        );
        return { handled: true, action: `cb_buy_err_${orderRes.code}` };
      }

      if (orderRes.paymentMethod === 'CORE' && orderRes.deliveredCode) {
        const html =
          lang === 'en'
            ? `✅ <b>Core Wallet Payment Successful!</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Order: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n🔑 <b>Code:</b>\n<code>${escapeTelegramHtml(orderRes.deliveredCode)}</code>`
            : `✅ <b>Thanh toán Ví Core thành công!</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Mã đơn: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n🔑 <b>Mã sản phẩm của bạn:</b>\n<code>${escapeTelegramHtml(orderRes.deliveredCode)}</code>`;
        await telegramSendMessage(
          botToken,
          tgChatId,
          html,
          {
            inline_keyboard: [
              [
                {
                  text: lang === 'en' ? '🛠️ Report Issue / Support' : '🛠️ Báo lỗi / Hỗ trợ đơn',
                  callback_data: `rp:${orderRes.orderId}`,
                },
                { text: lang === 'en' ? '📦 My Orders' : '📦 Đơn hàng của tôi', callback_data: 'o:list' },
              ],
              [{ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' }],
            ],
          },
          fetchImpl
        );
        return { handled: true, action: 'cb_buy_core_ok' };
      }

      if (orderRes.paymentMethod === 'MOMO_DIRECT' && orderRes.momoPayUrl) {
        const html =
          lang === 'en'
            ? `💜 <b>MoMo Payment Ready (Hold ${BOT_ORDER_HOLD_MINUTES} min)</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Order: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n💰 Amount: <b>${escapeTelegramHtml(formatVnd(orderRes.amountVnd))}</b>\n\nTap the button below to pay via MoMo. Your code will be sent here automatically.`
            : `💜 <b>Đơn MoMo đã sẵn sàng (Giữ mã ${BOT_ORDER_HOLD_MINUTES} phút)</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Mã đơn: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n💰 Số tiền: <b>${escapeTelegramHtml(formatVnd(orderRes.amountVnd))}</b>\n\nBấm nút bên dưới để thanh toán MoMo. Bot sẽ tự gửi mã ngay khi nhận tiền.`;
        await telegramSendMessage(
          botToken,
          tgChatId,
          html,
          {
            inline_keyboard: [
              [{ text: lang === 'en' ? '💜 Pay with MoMo Now' : '💜 Thanh toán MoMo ngay', url: orderRes.momoPayUrl }],
              [
                { text: lang === 'en' ? '🔄 Check / Get Code' : '🔄 Kiểm tra / Nhận mã', callback_data: `r:${orderRes.orderId}` },
                { text: lang === 'en' ? '❌ Cancel Order' : '❌ Hủy đơn chờ', callback_data: `x:${orderRes.orderId}` },
              ],
            ],
          },
          fetchImpl
        );
        return { handled: true, action: 'cb_buy_momo_ok' };
      }

      if (orderRes.qrUrl) {
        const caption =
          lang === 'en'
            ? `🏦 <b>VietQR Payment (Hold ${BOT_ORDER_HOLD_MINUTES} min)</b>\n` +
              `📦 <b>${escapeTelegramHtml(prod.name)}</b>\n` +
              `💰 Amount: <b>${escapeTelegramHtml(formatVnd(orderRes.amountVnd))}</b>\n` +
              `🏛️ Bank: <b>${escapeTelegramHtml(orderRes.bankName || '')}</b> · Acc: <code>${escapeTelegramHtml(orderRes.accountNumber || '')}</code>\n` +
              `📝 Transfer Memo: <code>${escapeTelegramHtml(orderRes.groupCode || orderRes.orderCode)}</code>\n\n` +
              `<i>Your code will be delivered automatically in chat as soon as the transfer arrives.</i>`
            : `🏦 <b>Quét VietQR thanh toán (Giữ mã ${BOT_ORDER_HOLD_MINUTES} phút)</b>\n` +
              `📦 <b>${escapeTelegramHtml(prod.name)}</b>\n` +
              `💰 Số tiền: <b>${escapeTelegramHtml(formatVnd(orderRes.amountVnd))}</b>\n` +
              `🏛️ Ngân hàng: <b>${escapeTelegramHtml(orderRes.bankName || '')}</b> · STK: <code>${escapeTelegramHtml(orderRes.accountNumber || '')}</code>\n` +
              `📝 Nội dung CK: <code>${escapeTelegramHtml(orderRes.groupCode || orderRes.orderCode)}</code>\n\n` +
              `<i>Chuyển đúng số tiền & nội dung — Bot sẽ tự động trả mã ngay vào chat trong vài giây.</i>`;
        const markup = {
          inline_keyboard: [
            [
              { text: lang === 'en' ? '🔄 Check Payment / Get Code' : '🔄 Kiểm tra / Nhận mã', callback_data: `r:${orderRes.orderId}` },
              { text: lang === 'en' ? '❌ Cancel Order' : '❌ Hủy đơn chờ', callback_data: `x:${orderRes.orderId}` },
            ],
          ],
        };
        const photoRes = await telegramSendPhoto(botToken, tgChatId, orderRes.qrUrl, caption, markup, fetchImpl);
        if (!photoRes.ok) {
          await telegramSendMessage(botToken, tgChatId, caption, markup, fetchImpl);
        }
        return { handled: true, action: 'cb_buy_sepay_ok' };
      }
    }
    if (data.startsWith('x:')) {
      const orderId = data.slice(2);
      const cancelRes = await cancelTelegramBotPendingOrder(db, seller.id, tgUserId, orderId);
      await telegramSendMessage(
        botToken,
        tgChatId,
        cancelRes.cancelled
          ? lang === 'en'
            ? '✅ Pending order cancelled and reserved stock released.'
            : '✅ Đã hủy đơn chờ thanh toán và giải phóng mã giữ chỗ.'
          : lang === 'en'
            ? 'ℹ️ Order is no longer pending cancellation.'
            : 'ℹ️ Đơn hàng không còn ở trạng thái chờ thanh toán.',
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
        fetchImpl
      );
      return { handled: true, action: 'cb_cancel' };
    }
    if (data.startsWith('r:')) {
      const orderId = data.slice(2);
      await checkAndExpireSellerOrdersD1(db, orderId).catch(() => {});
      const row = await db
        .prepare(
          `SELECT so.id, so.order_code, so.product_name, so.status, so.delivered_code, so.replacement_code, so.price_core
           FROM seller_telegram_bot_orders stbo
           JOIN seller_orders so ON so.id = stbo.order_id
           WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
           LIMIT 1`
        )
        .bind(orderId, seller.id, tgUserId)
        .first<any>();

      if (!row) {
        await telegramSendMessage(botToken, tgChatId, lang === 'en' ? '❌ Order not found.' : '❌ Không tìm thấy đơn hàng.', undefined, fetchImpl);
        return { handled: true, action: 'cb_recheck_missing' };
      }

      const displayCode = String(row.replacement_code || row.delivered_code || '').trim();
      if ((row.status === 'PAID' || row.status === 'DELIVERED' || row.status === 'COMPLETED') && displayCode) {
        try {
          await db.batch([
            db
              .prepare(
                `SELECT CASE WHEN (
                   (SELECT delivery_notify_status FROM seller_telegram_bot_orders WHERE order_id = ?) <> 'SENT'
                 ) THEN 1 ELSE json('{"bad_invariant') END`
              )
              .bind(row.id),
            db
              .prepare(
                `UPDATE seller_telegram_bot_orders
                 SET delivery_notify_status = 'SENT', delivery_notified_at = COALESCE(delivery_notified_at, ?), last_notify_error = NULL, updated_at = ?
                 WHERE order_id = ? AND delivery_notify_status <> 'SENT'`
              )
              .bind(nowIso, nowIso, row.id),
            db
              .prepare(
                `UPDATE seller_telegram_bots
                 SET total_bot_orders = total_bot_orders + 1,
                     total_bot_revenue_vnd = total_bot_revenue_vnd + ?,
                     updated_at = ?
                 WHERE seller_id = ?`
              )
              .bind(Math.max(0, Number(row.price_core || 0)), nowIso, seller.id),
          ]);
        } catch {
          // Already SENT — display code again without re-incrementing stats
        }
        const recallMarkup =
          row.status === 'PAID' || row.status === 'DELIVERED'
            ? {
                inline_keyboard: [
                  [
                    {
                      text: lang === 'en' ? '🛠️ Report Issue / Support' : '🛠️ Báo lỗi / Hỗ trợ đơn',
                      callback_data: `rp:${row.id}`,
                    },
                    { text: lang === 'en' ? '📦 My Orders' : '📦 Đơn hàng của tôi', callback_data: 'o:list' },
                  ],
                  [{ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' }],
                ],
              }
            : buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled);
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `🔑 <b>Order ${escapeTelegramHtml(row.order_code)}</b>${row.replacement_code ? ' (Replacement Code)' : ''}\n📦 ${escapeTelegramHtml(row.product_name)}\n\n<code>${escapeTelegramHtml(displayCode)}</code>`
            : `🔑 <b>Đơn hàng ${escapeTelegramHtml(row.order_code)}</b>${row.replacement_code ? ' (Mã đổi mới)' : ''}\n📦 ${escapeTelegramHtml(row.product_name)}\n\n<code>${escapeTelegramHtml(displayCode)}</code>`,
          recallMarkup,
          fetchImpl
        );
      } else if (row.status === 'PENDING_PAYMENT') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⏳ Order <code>${escapeTelegramHtml(row.order_code)}</code> is still waiting for payment confirmation.`
            : `⏳ Đơn <code>${escapeTelegramHtml(row.order_code)}</code> vẫn đang chờ xác nhận thanh toán. Hệ thống sẽ tự gửi mã ngay khi tiền về.`,
          undefined,
          fetchImpl
        );
      } else {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> status: <b>${escapeTelegramHtml(row.status)}</b>.`
            : `ℹ️ Trạng thái đơn <code>${escapeTelegramHtml(row.order_code)}</code>: <b>${escapeTelegramHtml(row.status)}</b>.`,
          undefined,
          fetchImpl
        );
      }
      return { handled: true, action: 'cb_recheck' };
    }

    // Wave 2.2: Owner stock picker & cancel callbacks (strictly verified owner private chat)
    if (data === 'st:cancel' || data.startsWith('st:pick:')) {
      if (!isVerifiedOwnerPrivateChat) {
        return { handled: true, action: 'cb_owner_stock_denied' };
      }
      if (data === 'st:cancel') {
        try {
          await db
            .prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ? AND telegram_chat_id = ?')
            .bind(seller.id, tgChatId)
            .run();
        } catch (cancelErr: any) {
          console.error('[seller-telegram-bot] st:cancel failed to clear owner session:', {
            seller_id: seller.id,
            error: String(cancelErr?.message || cancelErr).slice(0, 300),
          });
          await telegramSendMessage(
            botToken,
            tgChatId,
            '⚠️ Chưa đóng được phiên nhập kho nhanh do lỗi hệ thống. Vui lòng bấm Hủy lại sau ít phút.',
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'cb_owner_stock_cancel_failed' };
        }
        await telegramSendMessage(botToken, tgChatId, '✅ Đã đóng phiên nhập kho nhanh.', undefined, fetchImpl);
        return { handled: true, action: 'cb_owner_stock_cancelled' };
      }
      const parts = data.split(':');
      const modeCode = parts[2];
      const prodId = parts.slice(3).join(':');
      await sendOwnerStockPicker(modeCode === 'B' ? 'STOCK_BLOCK' : 'STOCK_LINES', prodId);
      return { handled: true, action: 'cb_owner_stock_picked' };
    }

    // Wave 2.3: Out-of-stock Restock Watch toggle (w:on:<prodId> | w:off:<prodId>)
    if (data.startsWith('w:on:') || data.startsWith('w:off:')) {
      const enable = data.startsWith('w:on:');
      const prodId = data.slice(enable ? 5 : 6).trim();
      const products = await listSellerProductsWithTelegramChannels(db, seller.id);
      const prod = products.find((p) => p.id === prodId && p.channel_mode === 'BOT_CHAT_DIRECT');
      if (!prod) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en' ? '❌ Product is no longer available.' : '❌ Sản phẩm không còn khả dụng.',
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_watch_missing' };
      }

      if (!enable) {
        await db
          .prepare(
            `UPDATE seller_telegram_stock_watches
             SET status = 'CANCELLED', updated_at = ?
             WHERE seller_id = ? AND product_id = ? AND telegram_user_id = ?`
          )
          .bind(nowIso, seller.id, prod.id, tgUserId)
          .run();
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `🔕 Cancelled restock alert for <b>${escapeTelegramHtml(prod.name)}</b>.`
            : `🔕 Đã hủy thông báo có hàng cho <b>${escapeTelegramHtml(prod.name)}</b>.`,
          { inline_keyboard: [[{ text: lang === 'en' ? '⬅️ Back to Product' : '⬅️ Xem lại sản phẩm', callback_data: `i:${prod.id}` }]] },
          fetchImpl
        );
        return { handled: true, action: 'cb_watch_off' };
      }

      const activeCntRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM seller_telegram_stock_watches
           WHERE seller_id = ? AND telegram_user_id = ? AND status = 'ACTIVE' AND product_id <> ?`
        )
        .bind(seller.id, tgUserId, prod.id)
        .first<{ cnt: number }>();
      if (Number(activeCntRow?.cnt || 0) >= MAX_ACTIVE_STOCK_WATCHES_PER_USER) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⚠️ You can watch up to ${MAX_ACTIVE_STOCK_WATCHES_PER_USER} out-of-stock products at a time in this shop.`
            : `⚠️ Bạn chỉ có thể bật tối đa ${MAX_ACTIVE_STOCK_WATCHES_PER_USER} sản phẩm chờ hàng cùng lúc tại gian hàng này.`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_watch_limit' };
      }

      const watchId = `tgw_${seller.id}_${prod.id}_${tgUserId}`;
      await db
        .prepare(
          `INSERT INTO seller_telegram_stock_watches (
             id, seller_id, product_id, telegram_user_id, telegram_chat_id,
             lang, status, notified_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, ?, ?)
           ON CONFLICT(seller_id, product_id, telegram_user_id) DO UPDATE SET
             telegram_chat_id = excluded.telegram_chat_id,
             lang = excluded.lang,
             status = 'ACTIVE',
             notified_at = NULL,
             updated_at = excluded.updated_at`
        )
        .bind(watchId, seller.id, prod.id, tgUserId, tgChatId, lang, nowIso, nowIso)
        .run();

      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `🔔 <b>Restock Alert Enabled!</b>\nWe will message you here as soon as <b>${escapeTelegramHtml(prod.name)}</b> is back in stock.`
          : `🔔 <b>Đã bật nhắc có hàng!</b>\nBot sẽ nhắn tin ngay cho bạn khi <b>${escapeTelegramHtml(prod.name)}</b> được chủ shop nạp kho.`,
        {
          inline_keyboard: [
            [{ text: lang === 'en' ? '🔕 Cancel Alert' : '🔕 Hủy nhắc', callback_data: `w:off:${prod.id}` }],
            [{ text: lang === 'en' ? '🏠 Home' : '🏠 Menu chính', callback_data: 'm:home' }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'cb_watch_on' };
    }

    // Wave 2.3: Order Issue / Warranty Report — Step 1 Reason Picker (rp:<orderId>)
    if (data.startsWith('rp:')) {
      const orderId = data.slice(3).trim();
      const row = await db
        .prepare(
          `SELECT so.id, so.order_code, so.product_name, so.status, so.created_at, sp.warranty_hours
           FROM seller_telegram_bot_orders stbo
           JOIN seller_orders so ON so.id = stbo.order_id
           LEFT JOIN seller_products sp ON sp.id = so.product_id
           WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
           LIMIT 1`
        )
        .bind(orderId, seller.id, tgUserId)
        .first<any>();

      if (!row) {
        await telegramSendMessage(botToken, tgChatId, lang === 'en' ? '❌ Order not found.' : '❌ Không tìm thấy đơn hàng.', undefined, fetchImpl);
        return { handled: true, action: 'cb_report_missing' };
      }
      if (row.status === 'REPORTED' || row.status === 'DISPUTED') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> already has an open issue report awaiting seller resolution.`
            : `ℹ️ Đơn <code>${escapeTelegramHtml(row.order_code)}</code> đã được ghi nhận báo lỗi và đang chờ chủ shop xử lý.`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_already' };
      }
      if (row.status !== 'PAID' && row.status !== 'DELIVERED') {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> is in status <b>${escapeTelegramHtml(row.status)}</b> and cannot be auto-reported.${contactHint}`
            : `ℹ️ Đơn <code>${escapeTelegramHtml(row.order_code)}</code> đang ở trạng thái <b>${escapeTelegramHtml(row.status)}</b> nên không thể gửi báo lỗi tự động.${contactHint}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_ineligible' };
      }

      const warrantyHours = Math.max(1, Number(row.warranty_hours ?? 24));
      const createdMs = Date.parse(String(row.created_at || ''));
      if (Number.isFinite(createdMs) && Date.now() - createdMs > warrantyHours * 60 * 60 * 1000) {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⌛ Order <code>${escapeTelegramHtml(row.order_code)}</code> is past its ${warrantyHours}h automatic warranty window.${contactHint}`
            : `⌛ Đơn <code>${escapeTelegramHtml(row.order_code)}</code> đã quá hạn bảo hành tự động ${warrantyHours} giờ.${contactHint}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_expired_warranty' };
      }

      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `🛠️ <b>Report Issue — Order ${escapeTelegramHtml(row.order_code)}</b>\n📦 ${escapeTelegramHtml(row.product_name)}\n\nPlease select the issue reason to notify the shop owner immediately:`
          : `🛠️ <b>Báo lỗi / Hỗ trợ — Đơn ${escapeTelegramHtml(row.order_code)}</b>\n📦 ${escapeTelegramHtml(row.product_name)}\n\nVui lòng chọn lý do sự cố để chuyển ngay cho chủ shop kiểm tra & đổi mã/hoàn tiền:`,
        {
          inline_keyboard: [
            [
              {
                text: lang === 'en' ? '❌ Code Not Working / Wrong Code' : '❌ Mã không hoạt động / Sai mã',
                callback_data: `rpr:not_working:${row.id}`,
              },
            ],
            [
              {
                text: lang === 'en' ? '⌛ Code Expired / Already Used' : '⌛ Mã đã hết hạn / Đã dùng',
                callback_data: `rpr:expired:${row.id}`,
              },
            ],
            [{ text: lang === 'en' ? '⬅️ Back' : '⬅️ Quay lại', callback_data: `r:${row.id}` }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'cb_report_prompt' };
    }

    // Wave 2.3: Order Issue / Warranty Report — Step 2 Atomic Commit (rpr:<reason>:<orderId>)
    if (data.startsWith('rpr:')) {
      const rest = data.slice(4);
      const firstColon = rest.indexOf(':');
      if (firstColon <= 0) {
        return { handled: true, action: 'cb_report_bad_payload' };
      }
      const rawReason = rest.slice(0, firstColon);
      const orderId = rest.slice(firstColon + 1).trim();
      const validReason = rawReason === 'expired' ? 'expired' : 'not_working';

      const row = await db
        .prepare(
          `SELECT so.id, so.order_code, so.product_name, so.status, so.code_id, so.created_at,
                  sc.batch_id, sp.warranty_hours
           FROM seller_telegram_bot_orders stbo
           JOIN seller_orders so ON so.id = stbo.order_id
           LEFT JOIN seller_codes sc ON sc.id = so.code_id
           LEFT JOIN seller_products sp ON sp.id = so.product_id
           WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
           LIMIT 1`
        )
        .bind(orderId, seller.id, tgUserId)
        .first<any>();

      if (!row) {
        await telegramSendMessage(botToken, tgChatId, lang === 'en' ? '❌ Order not found.' : '❌ Không tìm thấy đơn hàng.', undefined, fetchImpl);
        return { handled: true, action: 'cb_report_missing' };
      }

      // P1-2: Re-enforce warranty window in Step 2 (prevents clicking old inline report buttons after expiry)
      const warrantyHours = Math.max(1, Number(row.warranty_hours ?? 24));
      const createdMs = Date.parse(String(row.created_at || ''));
      if (Number.isFinite(createdMs) && Date.now() - createdMs > warrantyHours * 60 * 60 * 1000) {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⌛ Order <code>${escapeTelegramHtml(row.order_code)}</code> is past its ${warrantyHours}h automatic warranty window.${contactHint}`
            : `⌛ Đơn <code>${escapeTelegramHtml(row.order_code)}</code> đã quá hạn bảo hành tự động ${warrantyHours} giờ.${contactHint}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_expired_warranty' };
      }

      const batchStmts: D1PreparedStatement[] = [
        db
          .prepare(
            `SELECT CASE WHEN (
               (SELECT status FROM seller_orders WHERE id = ? AND seller_id = ?) IN ('PAID', 'DELIVERED')
             ) THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(row.id, seller.id),
        db
          .prepare(
            `UPDATE seller_orders
             SET status = 'REPORTED',
                 report_reason = ?,
                 report_note = '[Telegram Bot]',
                 reported_at = ?,
                 updated_at = ?
             WHERE id = ? AND seller_id = ? AND status IN ('PAID', 'DELIVERED')`
          )
          .bind(validReason, nowIso, nowIso, row.id, seller.id),
      ];
      if (row.code_id) {
        batchStmts.push(
          db
            .prepare("UPDATE seller_codes SET status = 'REPORTED', reported_at = ?, updated_at = ? WHERE id = ? AND seller_id = ?")
            .bind(nowIso, nowIso, row.code_id, seller.id)
        );
      }
      batchStmts.push(
        db
          .prepare(
            `SELECT CASE WHEN (
               (SELECT status FROM seller_orders WHERE id = ?) = 'REPORTED'
             ) THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(row.id)
      );

      try {
        await db.batch(batchStmts);
      } catch {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> was already reported or is no longer eligible.`
            : `ℹ️ Đơn <code>${escapeTelegramHtml(row.order_code)}</code> đã được báo lỗi trước đó hoặc không còn hợp lệ.`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_conflict' };
      }

      if (row.batch_id) {
        await checkAndFreezeBatchIfHighErrorRate(db, row.batch_id).catch(() => {});
      }

      const secId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await db
        .prepare(
          `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
           VALUES (?, ?, ?, 'SELLER_TG_BOT_ORDER_REPORT', ?, 'WARN', ?, datetime('now'))`
        )
        .bind(
          secId,
          tgUsername ? `@${tgUsername}` : `TG:${tgUserId}`,
          `tg_${tgUserId}@telegram.local`,
          row.id,
          JSON.stringify({ seller_id: seller.id, order_code: row.order_code, reason: validReason })
        )
        .run()
        .catch(() => {});

      // Notify verified shop owner chat immediately
      if (bot.owner_notify_chat_id) {
        const reasonLabel = validReason === 'expired' ? 'Mã hết hạn / Đã dùng' : 'Mã không hoạt động / Sai mã';
        await telegramSendMessage(
          botToken,
          bot.owner_notify_chat_id,
          `⚠️ <b>Khách báo lỗi đơn Bot Telegram!</b>\n` +
            `🧾 Mã đơn: <code>${escapeTelegramHtml(row.order_code)}</code>\n` +
            `📦 Sản phẩm: <b>${escapeTelegramHtml(row.product_name)}</b>\n` +
            `❗ Lý do: <b>${reasonLabel}</b>\n` +
            `👤 Khách: ${escapeTelegramHtml(tgUsername ? `@${tgUsername}` : tgFirstName || tgUserId)}\n\n` +
            `<i>Vui lòng vào Kênh Người Bán để đổi mã mới hoặc hoàn tiền kịp thời.</i>`,
          undefined,
          fetchImpl
        ).catch(() => {});
      }

      const supportHint = bot.support_contact
        ? lang === 'en'
          ? `\n📞 Direct support: ${escapeTelegramHtml(bot.support_contact)}`
          : `\n📞 CSKH trực tiếp: ${escapeTelegramHtml(bot.support_contact)}`
        : '';
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `✅ <b>Issue Report Submitted!</b>\n🧾 Order: <code>${escapeTelegramHtml(row.order_code)}</code>\nThe shop owner has been alerted to replace your code or issue a refund.${supportHint}`
          : `✅ <b>Đã gửi báo lỗi thành công!</b>\n🧾 Mã đơn: <code>${escapeTelegramHtml(row.order_code)}</code>\nChủ shop đã nhận cảnh báo để kiểm tra, đổi mã mới hoặc hoàn tiền cho bạn.${supportHint}`,
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled),
        fetchImpl
      );
      return { handled: true, action: 'cb_report_submitted' };
    }
  }

  return { handled: false, action: 'ignored' };
}
