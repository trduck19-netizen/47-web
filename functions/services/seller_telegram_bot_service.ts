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
import { signDownloadGrantUrl } from './r2_digital_delivery_service';
import { normalizeWarrantyHours, readWarrantyHoursFromOrderSnapshot } from './contract_sla_service';
import { releaseSellerVoucherRedemptionsByOrder } from './voucher_helper';
import {
  BotProductCategoryMode,
  ProductInChatEligibility,
  SUPPORTED_SELLER_BOT_LANGS,
  SellerBotCheckoutMode,
  SellerBotLang,
  assertSafeCallbackData,
  buildLanguageMenuMarkup,
  buildLocalizedMiniAppUrl,
  getBotLangShortLabel,
  normalizeCheckoutMode,
  normalizeSellerBotLang,
  normalizeSellerBotLangOrNull,
  resolveBotInChatEligibility,
  resolveProductCategoryMode,
  resolveTelegramBotLang,
  splitTelegramHtmlMessage,
  tBot,
  toLegacyBotLang,
  utf8ByteLength,
} from './telegram_bot_i18n';
import {
  MAX_PENDING_WIZARD_ORDERS_PER_USER,
  MAX_WIZARD_QTY,
  THAI_SLIP_MAX_BYTES,
  WIZARD_SESSION_TTL_MS,
  clearCheckoutWizardSession,
  downloadTelegramFileBounded,
  getActiveCheckoutWizardSession,
  handleCheckoutWizardCallback,
  handleCheckoutWizardTextInput,
  handleTelegramSlipPhotoUpload,
  selectBestTelegramPhotoForSlip,
} from './telegram_bot_checkout_wizard';
import { secureRandomFloat } from './secure_random';

export {
  MAX_PENDING_WIZARD_ORDERS_PER_USER,
  MAX_WIZARD_QTY,
  SUPPORTED_SELLER_BOT_LANGS,
  THAI_SLIP_MAX_BYTES,
  WIZARD_SESSION_TTL_MS,
  buildLanguageMenuMarkup,
  clearCheckoutWizardSession,
  downloadTelegramFileBounded,
  getActiveCheckoutWizardSession,
  normalizeCheckoutMode,
  normalizeSellerBotLang,
  normalizeSellerBotLangOrNull,
  resolveBotInChatEligibility,
  resolveTelegramBotLang,
  selectBestTelegramPhotoForSlip,
  splitTelegramHtmlMessage,
  tBot,
  toLegacyBotLang,
};
export type {
  BotProductCategoryMode,
  ProductInChatEligibility,
  SellerBotCheckoutMode,
  SellerBotLang,
};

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

/**
 * Deterministic 64-bit (16-hex) immutable ID fingerprint using dual independent 32-bit FNV-1a passes.
 * Guarantees <= 64B UTF-8 callback_data with zero positional list-shift drift when new items arrive.
 */
function computeStableCallbackIdTag(rawId: string): string {
  const bytes = new TextEncoder().encode(String(rawId || ''));
  let h1 = 0x811c9dc5;
  let h2 = 0x050c5d1f;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[i] ^ ((i * 31) & 0xff);
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Emits a <= 64-byte UTF-8 product callback payload guarded by assertSafeCallbackData (BIZ-08).
 * Preserves legacy `<prefix><productId>` when <= 64B and uses immutable `<prefix>~<16hex>` for long IDs.
 */
function buildSafeProductCallback(prefix: string, productId: string): string {
  const direct = `${prefix}${productId}`;
  if (utf8ByteLength(direct) <= 64) {
    return assertSafeCallbackData(direct);
  }
  return assertSafeCallbackData(`${prefix}~${computeStableCallbackIdTag(productId)}`);
}

/**
 * Emits a <= 64-byte UTF-8 Core Wallet confirmation callback guarded by assertSafeCallbackData (BIZ-08).
 */
function buildSafeCoreConfirmCallback(
  productId: string,
  priceCore: number,
  nonce: string
): string {
  const direct = `c:core:${productId}:${priceCore}:${nonce}`;
  if (utf8ByteLength(direct) <= 64) {
    return assertSafeCallbackData(direct);
  }
  return assertSafeCallbackData(`c:core:~${computeStableCallbackIdTag(productId)}:${priceCore}:${nonce}`);
}

/**
 * Emits a <= 64-byte UTF-8 order callback payload guarded by assertSafeCallbackData (BIZ-08).
 */
function buildSafeOrderCallback(prefix: string, orderId: string): string {
  const direct = `${prefix}${orderId}`;
  if (utf8ByteLength(direct) <= 64) {
    return assertSafeCallbackData(direct);
  }
  return assertSafeCallbackData(`${prefix}~${computeStableCallbackIdTag(orderId)}`);
}

/**
 * Emits a <= 64-byte UTF-8 R2 download grant callback guarded by assertSafeCallbackData (BIZ-08).
 */
function buildSafeDownloadGrantCallback(grantId: string): string {
  const direct = `dl:${grantId}`;
  if (utf8ByteLength(direct) <= 64) {
    return assertSafeCallbackData(direct);
  }
  return assertSafeCallbackData(`dl:~${computeStableCallbackIdTag(grantId)}`);
}

function findProductByCallbackToken<T extends { id: string }>(items: T[], rawToken: string): T | undefined {
  const clean = String(rawToken || '').trim();
  if (!clean) return undefined;
  if (/^~[a-f0-9]{10,16}$/i.test(clean)) {
    const tag = clean.slice(1).toLowerCase();
    const matches = items.filter((item) => computeStableCallbackIdTag(item.id) === tag);
    return matches.length === 1 ? matches[0] : undefined;
  }
  return items.find((item) => item.id === clean);
}

async function resolveRecentOrderIdToken(
  db: D1Database,
  sellerId: string,
  telegramUserId: string,
  rawToken: string
): Promise<string> {
  const clean = String(rawToken || '').trim();
  if (!clean) return '';
  if (!/^~[a-f0-9]{10,16}$/i.test(clean)) return clean;
  const tag = clean.slice(1).toLowerCase();
  const res = await db
    .prepare(
      `SELECT so.id
       FROM seller_telegram_bot_orders stbo
       JOIN seller_orders so ON so.id = stbo.order_id
       WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
       ORDER BY so.created_at DESC, so.id DESC
       LIMIT 50`
    )
    .bind(sellerId, telegramUserId)
    .all<{ id: string }>()
    .catch(() => ({ results: [] as Array<{ id: string }> }));
  const matches = (res?.results || []).filter((r) => computeStableCallbackIdTag(String(r.id)) === tag);
  return matches.length === 1 ? String(matches[0].id) : '';
}

async function resolveDownloadGrantIdToken(
  db: D1Database,
  sellerId: string,
  telegramUserId: string,
  rawToken: string
): Promise<string> {
  const clean = String(rawToken || '').trim();
  if (!clean) return '';
  if (!/^~[a-f0-9]{10,16}$/i.test(clean)) return clean;
  const tag = clean.slice(1).toLowerCase();
  const res = await db
    .prepare(
      `SELECT dfg.id
       FROM digital_file_grants dfg
       JOIN seller_telegram_bot_orders stbo ON stbo.order_id = dfg.order_id
       WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ?
       ORDER BY dfg.created_at DESC, dfg.id DESC
       LIMIT 50`
    )
    .bind(sellerId, telegramUserId)
    .all<{ id: string }>()
    .catch(() => ({ results: [] as Array<{ id: string }> }));
  const matches = (res?.results || []).filter((r) => computeStableCallbackIdTag(String(r.id)) === tag);
  return matches.length === 1 ? String(matches[0].id) : '';
}

export type SellerBotApprovalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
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
  lang_code?: SellerBotLang | null;
  checkout_mode?: SellerBotCheckoutMode | null;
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
  in_chat_eligible?: boolean;
  effective_channel_mode?: ProductTelegramChannelMode;
  in_chat_reason?: string;
  product_category_mode?: BotProductCategoryMode;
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
  // Fast probe: avoid running DDL statements on hot paths when Migrations 0080 + 0081 + 0114 are already applied
  try {
    const [existingCnt, stcInfo, stbInfo] = await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table'
           AND name IN ('seller_telegram_bots', 'seller_telegram_product_overrides', 'seller_telegram_customers', 'seller_telegram_bot_orders', 'seller_telegram_webhook_dedup', 'seller_telegram_link_tokens', 'seller_telegram_owner_sessions', 'seller_telegram_stock_watches', 'seller_telegram_checkout_sessions')`
        )
        .first<{ cnt: number }>(),
      db.prepare('PRAGMA table_info(seller_telegram_customers)').all<{ name: string }>(),
      db.prepare('PRAGMA table_info(seller_telegram_bots)').all<{ name: string }>(),
    ]);
    const stcCols = new Set((stcInfo?.results || []).map((c) => String(c.name || '')));
    const stbCols = new Set((stbInfo?.results || []).map((c) => String(c.name || '')));
    if (
      Number(existingCnt?.cnt || 0) === 9 &&
      stcCols.has('rate_window_started_at') &&
      stcCols.has('rate_window_count') &&
      stcCols.has('lang_code') &&
      stcCols.has('saved_shipping_address_json') &&
      stbCols.has('lang_code') &&
      stbCols.has('checkout_mode')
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
    `CREATE TABLE IF NOT EXISTS seller_telegram_checkout_sessions (
      seller_id TEXT NOT NULL,
      telegram_chat_id TEXT NOT NULL,
      telegram_user_id TEXT NOT NULL,
      step TEXT NOT NULL,
      product_id TEXT NOT NULL,
      variant_index INTEGER DEFAULT NULL,
      variant_label TEXT DEFAULT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      buyer_note TEXT DEFAULT NULL,
      shipping_address_json TEXT DEFAULT NULL,
      voucher_code TEXT DEFAULT NULL,
      pending_order_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (seller_id, telegram_chat_id)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_stcs_expires ON seller_telegram_checkout_sessions (expires_at)',
  ];
  let allOk = true;
  for (const sql of ddlStatements) {
    try {
      await db.prepare(sql).run();
    } catch {
      allOk = false;
    }
  }
  // Idempotently ensure Wave 2 + Migration 0114 columns on pre-existing tables
  try {
    const [custInfo, botInfo, watchInfo] = await Promise.all([
      db.prepare('PRAGMA table_info(seller_telegram_customers)').all<{ name: string }>(),
      db.prepare('PRAGMA table_info(seller_telegram_bots)').all<{ name: string }>(),
      db.prepare('PRAGMA table_info(seller_telegram_stock_watches)').all<{ name: string }>(),
    ]);
    const custCols = new Set((custInfo?.results || []).map((c) => String(c.name || '')));
    if (!custCols.has('rate_window_started_at')) {
      await db.prepare('ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_started_at TEXT DEFAULT NULL').run();
    }
    if (!custCols.has('rate_window_count')) {
      await db.prepare('ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_count INTEGER NOT NULL DEFAULT 0').run();
    }
    if (!custCols.has('lang_code')) {
      await db.prepare("ALTER TABLE seller_telegram_customers ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'))").run();
    }
    if (!custCols.has('saved_shipping_address_json')) {
      await db.prepare('ALTER TABLE seller_telegram_customers ADD COLUMN saved_shipping_address_json TEXT DEFAULT NULL').run();
    }
    const botCols = new Set((botInfo?.results || []).map((c) => String(c.name || '')));
    if (!botCols.has('lang_code')) {
      await db.prepare("ALTER TABLE seller_telegram_bots ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'))").run();
    }
    if (!botCols.has('checkout_mode')) {
      await db.prepare("ALTER TABLE seller_telegram_bots ADD COLUMN checkout_mode TEXT NOT NULL DEFAULT 'HYBRID_CHAT_FIRST'").run();
    }
    const watchCols = new Set((watchInfo?.results || []).map((c) => String(c.name || '')));
    if (!watchCols.has('lang_code')) {
      await db.prepare("ALTER TABLE seller_telegram_stock_watches ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'))").run();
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
  in_chat_eligible?: boolean;
  effective_channel_mode?: ProductTelegramChannelMode;
  in_chat_reason?: string;
  product_category_mode?: BotProductCategoryMode;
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
  const firstRes = await callSellerTelegramApi(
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
  if (
    !firstRes.ok &&
    /can't parse entities|unsupported start tag|unexpected end tag|parse_mode/i.test(String(firstRes.description || ''))
  ) {
    const plainFallback = htmlText
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .slice(0, 4000);
    return callSellerTelegramApi(
      botToken,
      'sendMessage',
      {
        chat_id: String(chatId),
        text: plainFallback,
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      },
      fetchImpl
    );
  }
  return firstRes;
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
  return buildLocalizedMiniAppUrl(origin, sellerSlug, lang, productId);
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
  const effectiveBotLang = normalizeSellerBotLang(bot.lang_code || bot.default_lang, 'vi');
  const checkoutMode = normalizeCheckoutMode(bot.checkout_mode);
  const miniAppUrl = buildSellerMiniAppUrl(origin, sellerSlug, effectiveBotLang);
  const menuLabel = 'Open Store';
  const menuRes = !whRes.ok
    ? { ok: false, description: 'Skipped because setWebhook failed' }
    : checkoutMode === 'CHAT_ONLY'
      ? await callSellerTelegramApi(
          botToken,
          'setChatMenuButton',
          { menu_button: { type: 'commands' } },
          fetchImpl
        )
      : await telegramSetChatMenuButton(botToken, menuLabel, miniAppUrl, fetchImpl);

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
  sellerId: string,
  checkoutMode: SellerBotCheckoutMode = 'HYBRID_CHAT_FIRST'
): Promise<SellerTelegramProductItem[]> {
  const normalizedMode = normalizeCheckoutMode(checkoutMode);
  const [prodRes, stockRes, ovRes, r2Res] = await Promise.all([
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
         ORDER BY COALESCE(is_featured, 0) DESC, created_at DESC, id ASC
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
    db
      .prepare(
        `SELECT DISTINCT product_id FROM seller_product_releases
         WHERE seller_id = ? AND status = 'ACTIVE'`
      )
      .bind(sellerId)
      .all<{ product_id: string }>()
      .catch(() => ({ results: [] as Array<{ product_id: string }> })),
  ]);

  const stockMap = new Map<string, number>();
  for (const r of stockRes?.results || []) {
    stockMap.set(String(r.product_id), Number(r.in_stock_cnt || 0));
  }
  const ovMap = new Map<string, boolean>();
  for (const r of ovRes?.results || []) {
    ovMap.set(String(r.product_id), Number(r.bot_visible) !== 0);
  }
  const activeR2Products = new Set<string>((r2Res?.results || []).map((r) => String(r.product_id)));

  return (prodRes?.results || []).map((p: any) => {
    const botVisible = ovMap.has(String(p.id)) ? ovMap.get(String(p.id))! : true;
    const cls = classifyProductTelegramChannel(p, botVisible);
    const inChat = resolveBotInChatEligibility({ ...p, bot_visible: botVisible }, normalizedMode);
    const pType = String(p.product_type || 'digital').toLowerCase();
    const fMode = String(p.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
    const isDigitalAuto = pType === 'digital' && fMode === 'AUTO_VAULT';
    const isR2File = pType === 'digital' && fMode === 'R2_FILE';
    let realStock = isDigitalAuto
      ? stockMap.get(String(p.id)) ?? 0
      : Math.max(0, Number(p.stock_quantity || 0));
    if (isR2File) {
      if (!activeR2Products.has(String(p.id))) {
        realStock = 0;
      } else if (realStock <= 0) {
        realStock = MAX_WIZARD_QTY;
      }
    }

    return {
      id: String(p.id),
      name: String(p.name || ''),
      price_core: Math.max(0, Math.round(Number(p.price_core || 0))),
      product_type: pType,
      fulfillment_mode: fMode,
      billing_mode: String(p.billing_mode || 'ONE_TIME').toUpperCase(),
      low_stock_threshold: Math.max(0, Number(p.low_stock_threshold ?? 2)),
      warranty_hours: normalizeWarrantyHours(p.warranty_hours, 24),
      real_stock: realStock,
      bot_visible: botVisible,
      channel_mode: cls.channel_mode,
      channel_reason: cls.channel_reason,
      in_chat_eligible: inChat.in_chat_eligible,
      effective_channel_mode: inChat.effective_channel_mode,
      in_chat_reason: inChat.reason,
      product_category_mode: inChat.product_category_mode,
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
  return `${Math.round(amount).toLocaleString('en-US')} VND`;
}

function formatCoreLabel(amount: number): string {
  return `${Math.round(amount).toLocaleString('vi-VN')} Core`;
}

function channelBadgeText(mode: ProductTelegramChannelMode, lang: SellerBotLang): string {
  if (mode === 'BOT_CHAT_DIRECT') {
    return tBot(lang, 'channelBadgeChat');
  }
  if (mode === 'MINI_APP_REDIRECT') {
    return tBot(lang, 'channelBadgeMini');
  }
  return tBot(lang, 'channelBadgeHidden');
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
      message_vi: 'This item is sold via the Store Mini App (variants/notes/shipping). Please tap Open Store below.',
      message_en: 'This item is sold via the Store Mini App (variants/notes/shipping). Please tap Open Store below.',
    };
  }
  if (product.price_core <= 0) {
    return {
      ok: false,
      code: 'INVALID_PRICE',
      message_vi: 'Invalid product price.',
      message_en: 'Invalid product price.',
    };
  }
  if (product.is_affiliate) {
    return {
      ok: false,
      code: 'AFFILIATE_USE_MINIAPP',
      message_vi: 'Inter-shop affiliate items are currently checked out via the Store Mini App.',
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
        message_vi: 'Platform Core Wallet is temporarily disabled. Please choose VietQR SePay or MoMo.',
        message_en: 'Platform wallet is currently disabled. Please pay via VietQR SePay or MoMo.',
      };
    }
    if (!customer.linked_member_id) {
      return {
        ok: false,
        code: 'MEMBER_NOT_LINKED',
        message_vi: 'Please link your Universal Mall account before paying with Core Wallet.',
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
        message_vi: 'Store owners cannot purchase their own products using Core Wallet.',
        message_en: 'Shop owners cannot purchase products from their own store via Core Wallet.',
      };
    }
    if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
      return {
        ok: false,
        code: 'SERVER_MISCONFIGURED',
        message_vi: 'Code vault service is temporarily unavailable. Please try again later.',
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
        message_vi: 'Linked Universal Mall account not found.',
        message_en: 'Linked Universal Mall account not found.',
      };
    }
    if (String(memberRow.status || '').toUpperCase() === 'BANNED') {
      return {
        ok: false,
        code: 'MEMBER_BANNED',
        message_vi: 'Your Universal Mall account is suspended and cannot pay with Core Wallet.',
        message_en: 'Your Universal Mall account is banned and cannot spend Core Wallet balance.',
      };
    }
    const balanceBefore = Math.round(Number(memberRow.balance || 0));
    if (balanceBefore < product.price_core) {
      return {
        ok: false,
        code: 'INSUFFICIENT_CORE_BALANCE',
        message_vi: `Insufficient Core Wallet balance (${formatCoreLabel(balanceBefore)}) for this item (${formatCoreLabel(product.price_core)}).`,
        message_en: `Your Core Wallet balance (${formatCoreLabel(balanceBefore)}) is insufficient (${formatCoreLabel(product.price_core)} required).`,
      };
    }
    if (!codeRow) {
      return {
        ok: false,
        code: 'OUT_OF_STOCK',
        message_vi: 'This product is currently out of stock. Please choose another item.',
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
        message_vi: 'Unable to decrypt code from vault. Please notify the store owner.',
        message_en: 'Unable to decrypt vault code. Please contact the shop owner.',
      };
    }

    const orderId = `tgb_${Date.now()}_${generateRandomHex(4)}`;
    const parentOrderId = `tgpo_${Date.now()}_${generateRandomHex(4)}`;
    const orderCode = `ORD-TG-${String(Date.now()).slice(-6)}-${generateRandomHex(3).toUpperCase()}`;
    const parentOrderCode = `PO-TG-${String(Date.now()).slice(-6)}-${generateRandomHex(3).toUpperCase()}`;
    const wtId = `wt_tg_${Date.now()}_${generateRandomHex(4)}`;
    // Escrow contract (matching pay-core.ts & escrow_service.ts): HOLD records gross price_core; fee_core = 0 until release
    const holdHours = normalizeWarrantyHours(product.warranty_hours, 24);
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
        message_vi: 'Stock or wallet balance changed concurrently. Please try again.',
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
        reason: `Telegram Bot order ${orderCode} (Core Wallet, full order escrow hold)`,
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
    const settledCoreOrders = [
      {
        id: orderId,
        order_code: orderCode,
        product_id: product.id,
        product_name: product.name,
        price_core: product.price_core,
        buyer_name: buyerDisplayName,
        delivered_code: plainCode,
      },
    ];
    await notifySellerTelegramBotOrderSettled(db, env, {
      sellerId: seller.id,
      orders: settledCoreOrders,
      paymentChannel: 'CORE',
      skipBuyerDelivery: true,
    }).catch(() => {});
    try {
      const { enqueueSellerOrderPaidAndLowStockWebhooks } = await import('./seller_event_webhook_service');
      enqueueSellerOrderPaidAndLowStockWebhooks({
        db,
        env: env as any,
        sellerId: seller.id,
        orders: settledCoreOrders,
        paymentChannel: 'CORE',
        fetchImpl: env.fetchImpl,
      });
    } catch {
      // Non-blocking outbound event webhook fan-out
    }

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
      message_vi: `You already have ${MAX_PENDING_BOT_ORDERS_PER_USER} pending orders. Please pay or cancel an existing order in /orders before creating a new one.`,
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
        message_vi: 'Store has not enabled Direct VietQR SePay. Please pick another method or open the Store Mini App.',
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
          ? 'Store has not enabled Direct MoMo (or price is under 1,000 VND). Please choose VietQR SePay or Core Wallet.'
          : 'Store has not enabled Direct MoMo (or price is under 1,000 VND). Please choose VietQR SePay.',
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
      message_vi: 'This product is currently out of stock. Please choose another item.',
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
      message_vi: 'Item was just reserved by another buyer or pending limit reached. Please retry.',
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
        message_vi: momoErr?.message || 'MoMo gateway configuration/connection error. You can switch to VietQR SePay.',
        message_en: momoErr?.message || 'MoMo gateway configuration or connection error. Please try VietQR SePay.',
      };
    }

    if (!session.success || !session.payUrl) {
      // Rollback reservation cleanly so no stock is ever stranded
      await cancelTelegramBotPendingOrder(db, seller.id, customer.telegram_user_id, orderId).catch(() => {});
      return {
        ok: false,
        code: 'MOMO_SESSION_FAILED',
        message_vi: session.message || 'MoMo gateway did not respond. You can switch to VietQR SePay.',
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
              so.product_id, so.product_type, sp.fulfillment_mode,
              COALESCE(so.pending_manual_code, 0) AS pending_manual_code,
              so.gateway_trans_id, so.sepay_transaction_id,
              spo.status AS parent_status
       FROM seller_telegram_bot_orders stbo
       JOIN seller_orders so ON so.id = stbo.order_id
       LEFT JOIN seller_products sp ON sp.id = so.product_id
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
      product_id: string | null;
      product_type: string | null;
      fulfillment_mode: string | null;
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

  // Load sibling pending orders if this was a multi-unit Wizard parent order
  const siblingRowsRes = row.parent_order_id
    ? await db
        .prepare(
          `SELECT so.id AS order_id, so.code_id, so.product_id, so.product_type, sp.fulfillment_mode
           FROM seller_telegram_bot_orders stbo
           JOIN seller_orders so ON so.id = stbo.order_id
           LEFT JOIN seller_products sp ON sp.id = so.product_id
           WHERE stbo.parent_order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ?
             AND so.status = 'PENDING_PAYMENT'
             AND COALESCE(so.pending_manual_code, 0) = 0
             AND so.gateway_trans_id IS NULL
             AND so.sepay_transaction_id IS NULL
             AND so.deleted_at IS NULL`
        )
        .bind(row.parent_order_id, sellerId, telegramUserId)
        .all<{
          order_id: string;
          code_id: string | null;
          product_id: string | null;
          product_type: string | null;
          fulfillment_mode: string | null;
        }>()
        .catch(() => ({ results: [] as any[] }))
    : { results: [] as any[] };

  const targetOrders =
    siblingRowsRes?.results && siblingRowsRes.results.length > 0
      ? siblingRowsRes.results
      : [
          {
            order_id: row.order_id,
            code_id: row.code_id,
            product_id: row.product_id,
            product_type: row.product_type,
            fulfillment_mode: row.fulfillment_mode,
          },
        ];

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
  ];

  const stockRestoreByProduct = new Map<string, number>();
  for (const t of targetOrders) {
    stmts.push(
      db
        .prepare(
          `UPDATE seller_orders SET status = 'CANCELLED', updated_at = ?
           WHERE id = ? AND status = 'PENDING_PAYMENT'
             AND COALESCE(pending_manual_code, 0) = 0
             AND gateway_trans_id IS NULL
             AND sepay_transaction_id IS NULL`
        )
        .bind(nowIso, t.order_id)
    );
    if (t.code_id) {
      stmts.push(
        db
          .prepare(
            `UPDATE seller_codes SET status = 'IN_STOCK', order_id = NULL, updated_at = ?
             WHERE id = ? AND order_id = ? AND status = 'RESERVED'`
          )
          .bind(nowIso, t.code_id, t.order_id)
      );
    } else if (
      t.product_id &&
      (String(t.product_type || '').toLowerCase() === 'physical' ||
        String(t.fulfillment_mode || '').toUpperCase() === 'MANUAL' ||
        String(t.fulfillment_mode || '').toUpperCase() === 'MANUAL_SERVICE' ||
        String(t.fulfillment_mode || '').toUpperCase() === 'REMOTE_MCP')
    ) {
      stockRestoreByProduct.set(t.product_id, (stockRestoreByProduct.get(t.product_id) || 0) + 1);
    }
  }
  for (const [pid, qtyRestore] of stockRestoreByProduct.entries()) {
    stmts.push(
      db
        .prepare('UPDATE seller_products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?')
        .bind(qtyRestore, nowIso, pid)
    );
  }

  if (row.parent_order_id) {
    stmts.push(
      db
        .prepare(
          `UPDATE seller_parent_orders SET status = 'CANCELLED', updated_at = ?
           WHERE id = ? AND status = 'PENDING_PAYMENT'`
        )
        .bind(nowIso, row.parent_order_id),
      db
        .prepare(
          `UPDATE seller_qr_payment_intents SET status = 'CANCELLED', updated_at = ?
           WHERE parent_order_id = ? AND status = 'PENDING'`
        )
        .bind(nowIso, row.parent_order_id)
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
    if (row.parent_order_id) {
      await releaseSellerVoucherRedemptionsByOrder(db, row.parent_order_id).catch(() => {});
    }
    await releaseSellerVoucherRedemptionsByOrder(db, row.order_id).catch(() => {});
    const { revertExpiredBountyOrders } = await import('./buyer_bounty_service');
    await revertExpiredBountyOrders(db, targetOrders.map((t) => t.order_id), nowIso).catch(() => {});
    return { ok: true, cancelled: true };
  } catch {
    return { ok: false, cancelled: false, reason: 'CONCURRENT_STATE_CHANGE' };
  }
}

/**
 * Post-settlement idempotent Telegram delivery & seller owner alert hook.
 * Safely called after SePay, MoMo, Universal QR, Crypto, Alipay, or Core Wallet settlement commits.
 * Supports all 5 localized delivery modes in 6 languages:
 *  - AUTO_VAULT (with <= 3,500-char (1/N) auto-splitting across multi-quantity orders)
 *  - R2_FILE (queries digital_file_grants + sends dl:<grantId> button)
 *  - REMOTE_MCP (delivers provisioned key/token)
 *  - MANUAL_SERVICE (localized receipt + buyer note + owner notification)
 *  - PHYSICAL (localized receipt + shipping address + owner notification)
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
  const staleSendingCutoffIso = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const checkedProductsForLowStock = new Set<string>();
  const botDefaultLang = normalizeSellerBotLang(bot.lang_code || bot.default_lang, 'vi');

  interface EnrichedSettledOrder {
    order: (typeof orders)[number];
    orderId: string;
    botOrder: any | null;
    dbOrder: any | null;
    fulfillmentMode: string;
    productType: string;
    categoryMode: BotProductCategoryMode;
    finalCode: string | null;
  }

  const enrichedList: EnrichedSettledOrder[] = [];
  for (const order of orders) {
    const orderId = String(order.id);
    const [botOrder, dbOrder] = await Promise.all([
      db
        .prepare('SELECT * FROM seller_telegram_bot_orders WHERE order_id = ? AND seller_id = ? LIMIT 1')
        .bind(orderId, sellerId)
        .first<any>()
        .catch(() => null),
      db
        .prepare(
          `SELECT so.delivered_code, so.product_type, so.buyer_note, so.shipping_address,
                  so.selected_variant_json, so.parent_order_id, sp.fulfillment_mode
           FROM seller_orders so
           LEFT JOIN seller_products sp ON sp.id = so.product_id
           WHERE so.id = ? LIMIT 1`
        )
        .bind(orderId)
        .first<any>()
        .catch(() => null),
    ]);

    const passedCode = codeByOrderId.has(orderId)
      ? codeByOrderId.get(orderId)
      : order.delivered_code ?? null;
    const finalCode = (passedCode || dbOrder?.delivered_code || null) ? String(passedCode || dbOrder?.delivered_code).trim() : null;
    const productType = String(dbOrder?.product_type || 'digital').toLowerCase();
    const fulfillmentMode = String(dbOrder?.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
    const categoryMode = resolveProductCategoryMode({ product_type: productType, fulfillment_mode: fulfillmentMode });

    enrichedList.push({
      order,
      orderId,
      botOrder,
      dbOrder,
      fulfillmentMode,
      productType,
      categoryMode,
      finalCode,
    });
  }

  // 1. Group buyer deliveries by parent_order_id + telegram_chat_id + product_id so multi-qty orders deliver cleanly
  if (!skipBuyerDelivery) {
    const groups = new Map<string, EnrichedSettledOrder[]>();
    for (const item of enrichedList) {
      if (!item.botOrder) continue;
      const gKey = item.botOrder.parent_order_id
        ? `parent:${item.botOrder.parent_order_id}:${item.botOrder.telegram_chat_id}:${item.order.product_id}`
        : `single:${item.orderId}`;
      const list = groups.get(gKey) || [];
      list.push(item);
      groups.set(gKey, list);
    }

    for (const groupItems of groups.values()) {
      const claimedItems: EnrichedSettledOrder[] = [];
      for (const item of groupItems) {
        const claimRes = await db
          .prepare(
            `UPDATE seller_telegram_bot_orders
             SET delivery_notify_status = 'SENDING', updated_at = ?
             WHERE order_id = ?
               AND (delivery_notify_status IN ('PENDING', 'FAILED')
                    OR (delivery_notify_status = 'SENDING' AND updated_at <= ?))`
          )
          .bind(nowIso, item.orderId, staleSendingCutoffIso)
          .run();
        const claimed = Number((claimRes as any)?.meta?.changes ?? (claimRes as any)?.changes ?? 0) === 1;
        if (claimed) claimedItems.push(item);
      }

      if (claimedItems.length === 0) continue;

      const lead = claimedItems[0];
      const chatId = String(lead.botOrder.telegram_chat_id);
      const tgUserId = String(lead.botOrder.telegram_user_id);
      const cust = await db
        .prepare('SELECT lang_code, preferred_lang FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ? LIMIT 1')
        .bind(sellerId, tgUserId)
        .first<{ lang_code?: string | null; preferred_lang?: string | null }>()
        .catch(() => null);
      const lang = resolveTelegramBotLang(cust?.lang_code || cust?.preferred_lang, null, botDefaultLang);

      const totalPaidCore = claimedItems.reduce((sum, it) => sum + Math.max(0, Number(it.order.price_core || 0)), 0);
      const displayOrderCode =
        claimedItems.length > 1
          ? `${lead.order.order_code} (×${claimedItems.length})`
          : lead.order.order_code;

      // Check R2 grant existence for R2_FILE orders
      let r2Grant: any = null;
      if (lead.categoryMode === 'R2_FILE') {
        r2Grant = await db
          .prepare(
            `SELECT dfg.id, dfg.max_downloads, dfg.download_count, dfg.status,
                    spr.file_name, spr.version
             FROM digital_file_grants dfg
             LEFT JOIN seller_product_releases spr ON spr.id = dfg.release_id
             WHERE dfg.order_id = ? LIMIT 1`
          )
          .bind(lead.orderId)
          .first<any>()
          .catch(() => null);
      }

      let allChunksOk = true;
      let lastSendError = '';

      if (lead.categoryMode === 'R2_FILE' && r2Grant) {
        const maxDl = Math.max(1, Number(r2Grant.max_downloads || 5));
        const usedDl = Math.max(0, Number(r2Grant.download_count || 0));
        const remaining = Math.max(0, maxDl - usedDl);
        const r2Html = tBot(lang, 'deliveryR2FileHeader', {
          productName: escapeTelegramHtml(lead.order.product_name),
          orderCode: escapeTelegramHtml(displayOrderCode),
          fileName: escapeTelegramHtml(r2Grant.file_name || 'digital-file'),
          version: escapeTelegramHtml(r2Grant.version || '1.0'),
          remaining,
          maxDownloads: maxDl,
        });
        const r2Markup = {
          inline_keyboard: [
            [{ text: tBot(lang, 'deliveryR2FileBtn'), callback_data: buildSafeDownloadGrantCallback(String(r2Grant.id)) }],
            [
              { text: tBot(lang, 'btnReportIssue'), callback_data: buildSafeOrderCallback('rp:', String(lead.orderId)) },
              { text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' },
            ],
          ],
        };
        const r2Res = await telegramSendMessage(botToken, chatId, r2Html, r2Markup, fetchImpl);
        if (!r2Res.ok) {
          allChunksOk = false;
          lastSendError = r2Res.description || 'sendMessage failed';
        }
      } else if (lead.categoryMode === 'PHYSICAL') {
        const addrText = String(lead.dbOrder?.shipping_address || '').trim();
        const addressLine = addrText
          ? tBot(lang, 'deliveryShipAddressLabel', { address: escapeTelegramHtml(addrText) })
          : '';
        const physHtml = tBot(lang, 'deliveryPhysicalHeader', {
          productName: escapeTelegramHtml(lead.order.product_name),
          orderCode: escapeTelegramHtml(displayOrderCode),
          amount: escapeTelegramHtml(formatVnd(totalPaidCore)),
          addressLine,
        });
        const physRes = await telegramSendMessage(
          botToken,
          chatId,
          physHtml,
          { inline_keyboard: [[{ text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' }]] },
          fetchImpl
        );
        if (!physRes.ok) {
          allChunksOk = false;
          lastSendError = physRes.description || 'sendMessage failed';
        }
      } else if (lead.categoryMode === 'MANUAL_SERVICE' && !lead.finalCode) {
        const noteText = String(lead.dbOrder?.buyer_note || '').trim();
        const noteLine = noteText
          ? tBot(lang, 'deliveryBuyerNoteLabel', { note: escapeTelegramHtml(noteText) })
          : '';
        const manualHtml = tBot(lang, 'deliveryManualServiceHeader', {
          productName: escapeTelegramHtml(lead.order.product_name),
          orderCode: escapeTelegramHtml(displayOrderCode),
          amount: escapeTelegramHtml(formatVnd(totalPaidCore)),
          noteLine,
        });
        const manualRes = await telegramSendMessage(
          botToken,
          chatId,
          manualHtml,
          { inline_keyboard: [[{ text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' }]] },
          fetchImpl
        );
        if (!manualRes.ok) {
          allChunksOk = false;
          lastSendError = manualRes.description || 'sendMessage failed';
        }
      } else {
        // AUTO_VAULT or REMOTE_MCP (or delivered code on any order): collect all codes & auto-split <= 3,500 chars
        const allCodeLines: string[] = [];
        for (const it of claimedItems) {
          if (!it.finalCode) continue;
          const rawCode = it.finalCode;
          if (claimedItems.length > 1) {
            allCodeLines.push(`${allCodeLines.length + 1}. <code>${escapeTelegramHtml(rawCode)}</code>`);
          } else if (rawCode.length > 2600 && rawCode.includes('\n')) {
            const subLines = rawCode.split('\n').map((s) => s.trim()).filter(Boolean);
            for (const sub of subLines) {
              allCodeLines.push(`${allCodeLines.length + 1}. <code>${escapeTelegramHtml(sub)}</code>`);
            }
          } else {
            allCodeLines.push(`<code>${escapeTelegramHtml(rawCode)}</code>`);
          }
        }

        if (allCodeLines.length > 0) {
          const headerKey =
            lead.categoryMode === 'REMOTE_MCP' ? 'deliveryRemoteMcpHeader' : 'deliveryAutoVaultHeader';
          const headerHtml = tBot(lang, headerKey, {
            productName: escapeTelegramHtml(lead.order.product_name),
            orderCode: escapeTelegramHtml(displayOrderCode),
            amount: escapeTelegramHtml(formatVnd(totalPaidCore)),
          });
          const footerHtml = tBot(lang, 'deliveryAutoVaultFooter');
          const chunks = splitTelegramHtmlMessage({
            header: headerHtml,
            lines: allCodeLines,
            footer: footerHtml,
            partHeaderBuilder: (part, total) =>
              part === 1
                ? `${headerHtml}\n<i>(${part}/${total})</i>`
                : tBot(lang, 'deliveryAutoVaultPart', {
                    productName: escapeTelegramHtml(lead.order.product_name),
                    part,
                    total,
                  }),
            maxChars: 3500,
          });
          const finalMarkup = {
            inline_keyboard: [
              [
                { text: tBot(lang, 'btnReportIssue'), callback_data: buildSafeOrderCallback('rp:', String(lead.orderId)) },
                { text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' },
              ],
            ],
          };
          for (let ci = 0; ci < chunks.length; ci++) {
            const isLast = ci === chunks.length - 1;
            const sendRes = await telegramSendMessage(
              botToken,
              chatId,
              chunks[ci],
              isLast ? finalMarkup : undefined,
              fetchImpl
            );
            if (!sendRes.ok) {
              allChunksOk = false;
              lastSendError = sendRes.description || 'sendMessage failed';
              break;
            }
          }
        } else {
          // Fallback pending manual fulfillment receipt
          const noteText = String(lead.dbOrder?.buyer_note || '').trim();
          const noteLine = noteText
            ? tBot(lang, 'deliveryBuyerNoteLabel', { note: escapeTelegramHtml(noteText) })
            : '';
          const fallbackHtml = tBot(lang, 'deliveryManualServiceHeader', {
            productName: escapeTelegramHtml(lead.order.product_name),
            orderCode: escapeTelegramHtml(displayOrderCode),
            amount: escapeTelegramHtml(formatVnd(totalPaidCore)),
            noteLine,
          });
          const sendRes = await telegramSendMessage(botToken, chatId, fallbackHtml, undefined, fetchImpl);
          if (!sendRes.ok) {
            allChunksOk = false;
            lastSendError = sendRes.description || 'sendMessage failed';
          }
        }
      }

      if (allChunksOk) {
        for (const item of claimedItems) {
          buyerSentCount++;
          try {
            await db.batch([
              db
                .prepare(
                  `SELECT CASE WHEN (
                     (SELECT delivery_notify_status FROM seller_telegram_bot_orders WHERE order_id = ?) <> 'SENT'
                   ) THEN 1 ELSE json('{"bad_invariant') END`
                )
                .bind(item.orderId),
              db
                .prepare(
                  `UPDATE seller_telegram_bot_orders
                   SET delivery_notify_status = 'SENT', delivery_notified_at = COALESCE(delivery_notified_at, ?), last_notify_error = NULL, updated_at = ?
                   WHERE order_id = ? AND delivery_notify_status <> 'SENT'`
                )
                .bind(nowIso, nowIso, item.orderId),
              db
                .prepare(
                  `UPDATE seller_telegram_bots
                   SET total_bot_orders = total_bot_orders + 1,
                       total_bot_revenue_vnd = total_bot_revenue_vnd + ?,
                       updated_at = ?
                   WHERE seller_id = ?`
                )
                .bind(Math.max(0, Number(item.order.price_core || 0)), nowIso, sellerId),
            ]);
          } catch {
            // Already flipped to SENT by concurrent recovery path
          }
        }
      } else {
        for (const item of claimedItems) {
          await db
            .prepare(
              `UPDATE seller_telegram_bot_orders
               SET delivery_notify_status = 'FAILED', last_notify_error = ?, updated_at = ?
               WHERE order_id = ?`
            )
            .bind(lastSendError.slice(0, 300), nowIso, item.orderId)
            .run()
            .catch(() => {});
        }
      }
    }
  }

  // 2. Owner new-order alert & 3. Low-stock alert (grouped cleanly per parent/order while keeping Suite #57 markers)
  const ownerNotifiedParents = new Set<string>();
  for (const item of enrichedList) {
    const { order, orderId, botOrder, dbOrder } = item;

    if (Number(bot.notify_new_order) === 1 && bot.owner_notify_chat_id) {
      const parentKey = botOrder?.parent_order_id ? `parent:${botOrder.parent_order_id}` : `order:${orderId}`;
      let shouldNotifyOwner = !ownerNotifiedParents.has(parentKey);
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
        const claimed = Number((claimOwner as any)?.meta?.changes ?? (claimOwner as any)?.changes ?? 0) === 1;
        if (!claimed) shouldNotifyOwner = false;
      }

      if (shouldNotifyOwner) {
        ownerNotifiedParents.add(parentKey);
        const siblingGroup = botOrder?.parent_order_id
          ? enrichedList.filter((e) => e.botOrder?.parent_order_id === botOrder.parent_order_id)
          : [item];
        const totalGroupAmount = siblingGroup.reduce((s, e) => s + Math.max(0, Number(e.order.price_core || 0)), 0);
        const sourceTag = botOrder ? '🤖 Bot Telegram' : '🌐 Web Universal Mall';
        const qtySuffix = siblingGroup.length > 1 ? ` × ${siblingGroup.length}` : '';
        const extraLines: string[] = [];
        if (dbOrder?.buyer_note) {
          extraLines.push(`📝 Note: <code>${escapeTelegramHtml(dbOrder.buyer_note)}</code>`);
        }
        if (dbOrder?.shipping_address) {
          extraLines.push(`📍 Ship To: <code>${escapeTelegramHtml(dbOrder.shipping_address)}</code>`);
        }
        const ownerHtml =
          `🔔 <b>New Paid Order (${sourceTag})</b>\n` +
          `🧾 Order: <code>${escapeTelegramHtml(order.order_code)}</code>\n` +
          `📦 Product: <b>${escapeTelegramHtml(order.product_name)}${qtySuffix}</b>\n` +
          `💰 Amount: <b>${escapeTelegramHtml(formatVnd(totalGroupAmount))}</b> (${escapeTelegramHtml(paymentChannel)})\n` +
          `👤 Buyer: ${escapeTelegramHtml(order.buyer_name || 'Customer')}` +
          (extraLines.length > 0 ? `\n${extraLines.join('\n')}` : '');

        const ownRes = await telegramSendMessage(botToken, bot.owner_notify_chat_id, ownerHtml, undefined, fetchImpl);
        if (ownRes.ok) {
          ownerNotified = true;
          for (const sib of siblingGroup) {
            if (!sib.botOrder) continue;
            await db
              .prepare(
                `UPDATE seller_telegram_bot_orders
                 SET owner_notify_status = 'SENT', owner_notified_at = ?, updated_at = ?
                 WHERE order_id = ?`
              )
              .bind(nowIso, nowIso, sib.orderId)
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
              `⚠️ <b>Low Code Stock Alert!</b>\n` +
              `📦 Product: <b>${escapeTelegramHtml(prodInfo.name)}</b>\n` +
              `📉 Remaining Stock: <b>${remaining}</b> code(s) (threshold: ${threshold})\n` +
              `👉 Please restock in Seller Portal so the Bot can continue auto-delivering.`;
            const alertRes = await telegramSendMessage(botToken, bot.owner_notify_chat_id, alertHtml, undefined, fetchImpl);
            if (alertRes.ok) {
              lowStockAlerts++;
            } else {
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

/**
 * PLAN-07: Notify Telegram buyer when a seller ships a physical order and attaches a tracking code.
 */
export async function notifySellerTelegramBotOrderShipped(
  db: D1Database,
  env: SellerTelegramServiceEnv,
  params: {
    orderId: string;
    sellerId: string;
    orderCode?: string | null;
    productName?: string | null;
    carrier?: string | null;
    trackingCode: string;
    shippingNote?: string | null;
  }
): Promise<{ notified: boolean; reason?: string }> {
  const cleanTracking = String(params.trackingCode || '').trim();
  if (!params.orderId || !params.sellerId || !cleanTracking) {
    return { notified: false, reason: 'MISSING_PARAMS' };
  }

  await ensureSellerTelegramBotSchema(db);
  const policy = await getSellerTelegramBotGlobalPolicy(db);
  if (!policy.global_enabled) {
    return { notified: false, reason: 'GLOBAL_DISABLED' };
  }

  const [botOrder, bot, dbOrder] = await Promise.all([
    db
      .prepare('SELECT telegram_user_id, telegram_chat_id FROM seller_telegram_bot_orders WHERE order_id = ? AND seller_id = ? LIMIT 1')
      .bind(params.orderId, params.sellerId)
      .first<{ telegram_user_id: string; telegram_chat_id: string }>()
      .catch(() => null),
    db
      .prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<SellerTelegramBotRow>()
      .catch(() => null),
    db
      .prepare('SELECT order_code, product_name, shipping_carrier, fulfillment_note FROM seller_orders WHERE id = ? LIMIT 1')
      .bind(params.orderId)
      .first<{ order_code?: string; product_name?: string; shipping_carrier?: string | null; fulfillment_note?: string | null }>()
      .catch(() => null),
  ]);

  if (!botOrder) {
    return { notified: false, reason: 'NOT_TELEGRAM_BOT_ORDER' };
  }
  if (!bot || Number(bot.is_enabled) !== 1 || Number(bot.admin_locked) === 1 || bot.approval_status !== 'APPROVED') {
    return { notified: false, reason: 'BOT_INACTIVE' };
  }

  let botToken = '';
  try {
    botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
  } catch {
    return { notified: false, reason: 'DECRYPT_FAILED' };
  }

  const cust = await db
    .prepare('SELECT lang_code, preferred_lang FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ? LIMIT 1')
    .bind(params.sellerId, botOrder.telegram_user_id)
    .first<{ lang_code?: string | null; preferred_lang?: string | null }>()
    .catch(() => null);
  const lang = resolveTelegramBotLang(cust?.lang_code || cust?.preferred_lang, null, bot.lang_code || bot.default_lang);

  const noteText = String(params.shippingNote ?? dbOrder?.fulfillment_note ?? '').trim();
  const noteLine = noteText ? tBot(lang, 'orderShippedNote', { note: escapeTelegramHtml(noteText) }) : '';
  const html = tBot(lang, 'orderShippedTitle', {
    orderCode: escapeTelegramHtml(params.orderCode || dbOrder?.order_code || params.orderId),
    productName: escapeTelegramHtml(params.productName || dbOrder?.product_name || 'Order'),
    carrier: escapeTelegramHtml(params.carrier || dbOrder?.shipping_carrier || 'Carrier'),
    trackingCode: escapeTelegramHtml(cleanTracking),
    noteLine,
  });

  const sendRes = await telegramSendMessage(
    botToken,
    botOrder.telegram_chat_id,
    html,
    { inline_keyboard: [[{ text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' }]] },
    env.fetchImpl || fetch
  );
  return sendRes.ok ? { notified: true } : { notified: false, reason: sendRes.description || 'TELEGRAM_SEND_FAILED' };
}

function buildMainMenuMarkup(
  origin: string,
  sellerSlug: string,
  lang: SellerBotLang,
  walletEnabled: boolean = false,
  checkoutMode: SellerBotCheckoutMode = 'HYBRID_CHAT_FIRST'
): Record<string, any> {
  const mode = normalizeCheckoutMode(checkoutMode);
  const miniAppUrl = buildSellerMiniAppUrl(origin, sellerSlug, lang);
  const accountAndOrdersRow: any[] = [
    { text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' },
  ];
  if (walletEnabled) {
    accountAndOrdersRow.push({
      text: tBot(lang, 'btnLinkWallet'),
      callback_data: 'u:link',
    });
  }

  const rows: any[][] = [];
  if (mode !== 'MINI_APP_ONLY') {
    rows.push([{ text: tBot(lang, 'btnBuyInChat'), callback_data: 'p:chat:0' }]);
  }
  if (mode !== 'CHAT_ONLY') {
    rows.push([{ text: tBot(lang, 'btnOpenMiniApp'), web_app: { url: miniAppUrl } }]);
  }
  rows.push([{ text: tBot(lang, 'btnBrowseAll'), callback_data: 'p:all:0' }]);
  rows.push(accountAndOrdersRow);
  rows.push([
    { text: tBot(lang, 'btnSupport'), callback_data: 'h:support' },
    {
      text: tBot(lang, 'btnLanguage', { langLabel: getBotLangShortLabel(lang) }),
      callback_data: 'l:menu',
    },
  ]);

  return { inline_keyboard: rows };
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
      `SELECT id, telegram_user_id, telegram_chat_id, lang, lang_code
       FROM seller_telegram_stock_watches
       WHERE seller_id = ? AND product_id = ? AND status = 'ACTIVE'
       ORDER BY created_at ASC
       LIMIT ?`
    )
    .bind(sellerId, productId, RESTOCK_NOTIFY_BATCH_LIMIT)
    .all<{ id: string; telegram_user_id: string; telegram_chat_id: string; lang: SellerBotLang; lang_code?: SellerBotLang | null }>();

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
  const checkoutMode = normalizeCheckoutMode(bot.checkout_mode);
  const restockItemCb = buildSafeProductCallback('i:', String(prod.id));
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

    const lang = resolveTelegramBotLang(w.lang_code || w.lang, null, bot.lang_code || bot.default_lang);
    const miniUrl = buildSellerMiniAppUrl(origin, seller.slug, lang, prod.id);
    const html =
      tBot(lang, 'restockBackInStock', {
        productName: escapeTelegramHtml(prod.name),
        addedCount: currentStock,
      }) + `\n💰 <b>${escapeTelegramHtml(formatVnd(Number(prod.price_core || 0)))}</b>`;

    const restockButtons: any[][] = [
      [{ text: tBot(lang, 'btnStartCheckout'), callback_data: restockItemCb }],
    ];
    if (checkoutMode !== 'CHAT_ONLY') {
      restockButtons.push([{ text: tBot(lang, 'btnOpenMiniApp'), web_app: { url: miniUrl } }]);
    }

    const sendRes = await telegramSendMessage(
      botToken,
      w.telegram_chat_id,
      html,
      { inline_keyboard: restockButtons },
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
  const tgFromLangCode = from.language_code ? String(from.language_code).trim() : null;
  const botDefaultLang = normalizeSellerBotLang(bot.lang_code || bot.default_lang, 'vi');
  const checkoutMode = normalizeCheckoutMode(bot.checkout_mode);
  const detectedInitialLang = resolveTelegramBotLang(null, tgFromLangCode, botDefaultLang);

  // Upsert customer record (writing both 6-language lang_code and legacy vi/en preferred_lang so CHECK never fails)
  const custId = `tgc_${seller.id}_${tgUserId}`;
  await db
    .prepare(
      `INSERT INTO seller_telegram_customers (
         id, seller_id, telegram_user_id, telegram_chat_id,
         telegram_username, telegram_first_name, preferred_lang, lang_code, last_seen_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(seller_id, telegram_user_id) DO UPDATE SET
         telegram_chat_id = excluded.telegram_chat_id,
         telegram_username = excluded.telegram_username,
         telegram_first_name = excluded.telegram_first_name,
         lang_code = COALESCE(seller_telegram_customers.lang_code, excluded.lang_code),
         last_seen_at = excluded.last_seen_at`
    )
    .bind(
      custId,
      seller.id,
      tgUserId,
      tgChatId,
      tgUsername,
      tgFirstName,
      toLegacyBotLang(detectedInitialLang),
      detectedInitialLang,
      nowIso,
      nowIso
    )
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
      lang_code?: SellerBotLang | null;
      saved_shipping_address_json?: string | null;
      linked_member_id: string | null;
      rate_window_started_at?: string | null;
      rate_window_count?: number;
    }>();

  let lang: SellerBotLang = resolveTelegramBotLang(
    customer?.lang_code || customer?.preferred_lang,
    tgFromLangCode,
    botDefaultLang
  );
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
            'Too many requests. Please wait a moment.',
            true,
            fetchImpl
          ).catch(() => {});
        }
        await telegramSendMessage(
          botToken,
          tgChatId,
          tBot(lang, 'rateLimitNotice'),
          undefined,
          fetchImpl
        );
      }
      return { handled: true, action: 'rate_limited' };
    }
  }
  const wizardSenders = {
    sendMessage: (chatId: string, htmlText: string, replyMarkup?: Record<string, any>) =>
      telegramSendMessage(botToken, chatId, htmlText, replyMarkup, fetchImpl),
    sendPhoto: (chatId: string, photoUrl: string, captionHtml: string, replyMarkup?: Record<string, any>) =>
      telegramSendPhoto(botToken, chatId, photoUrl, captionHtml, replyMarkup, fetchImpl),
    onCoreOrdersSettled: async (settled: {
      orders: Array<{
        id: string;
        order_code: string;
        product_id: string;
        product_name: string;
        price_core: number;
        buyer_name?: string | null;
        delivered_code?: string | null;
      }>;
      paymentChannel: string;
    }) => {
      await notifySellerTelegramBotOrderSettled(db, env, {
        sellerId: seller.id,
        orders: settled.orders,
        paymentChannel: settled.paymentChannel,
      }).catch(() => {});
      try {
        const { enqueueSellerOrderPaidAndLowStockWebhooks } = await import('./seller_event_webhook_service');
        enqueueSellerOrderPaidAndLowStockWebhooks({
          db,
          env: env as any,
          sellerId: seller.id,
          orders: settled.orders,
          paymentChannel: settled.paymentChannel,
          fetchImpl: env.fetchImpl,
        });
      } catch {
        // Non-blocking outbound event webhook fan-out
      }
    },
  };

  const effectiveCustomerCtx = customer || {
    telegram_user_id: tgUserId,
    telegram_chat_id: tgChatId,
    telegram_username: tgUsername,
    telegram_first_name: tgFirstName,
    linked_member_id: null,
    saved_shipping_address_json: null,
  };

  const sendWelcome = async (notice?: string) => {
    const rawCustomWelcome =
      lang === 'vi'
        ? bot.welcome_message_vi || bot.welcome_message_en
        : bot.welcome_message_en || bot.welcome_message_vi;
    const defaultBullets =
      checkoutMode === 'CHAT_ONLY'
        ? tBot(lang, 'welcomeChatOnlyNotice')
        : `${tBot(lang, 'welcomeBulletChat')}\n${tBot(lang, 'welcomeBulletMiniApp')}`;
    const baseText =
      (rawCustomWelcome ? escapeTelegramHtml(rawCustomWelcome) : null) ||
      `${tBot(lang, 'welcomeDefault', { shopName: escapeTelegramHtml(seller.name) })}\n\n${defaultBullets}`;
    const text = notice ? `${notice}\n\n${baseText}` : baseText;
    await telegramSendMessage(
      botToken,
      tgChatId,
      text,
      buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
      fetchImpl
    );
  };

  const sendProductList = async (filter: 'all' | 'chat' | 'mini', page: number) => {
    const allProducts = (await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode)).filter(
      (p) => p.effective_channel_mode !== 'HIDDEN' && p.channel_mode !== 'HIDDEN'
    );
    const filtered = allProducts.filter((p) => {
      if (filter === 'chat') return Boolean(p.in_chat_eligible);
      if (filter === 'mini') return !p.in_chat_eligible;
      return true;
    });
    const safePage = Math.max(0, page);
    const totalPages = Math.max(1, Math.ceil(filtered.length / BOT_PRODUCTS_PER_PAGE));
    const currentPage = Math.min(safePage, totalPages - 1);
    const slice = filtered.slice(currentPage * BOT_PRODUCTS_PER_PAGE, (currentPage + 1) * BOT_PRODUCTS_PER_PAGE);

    const chatCount = allProducts.filter((p) => Boolean(p.in_chat_eligible)).length;
    const miniCount = allProducts.filter((p) => !p.in_chat_eligible).length;

    const header = tBot(lang, 'catalogHeader', {
      shopName: escapeTelegramHtml(seller.name),
      page: currentPage + 1,
      totalPages,
      chatCount,
      miniCount,
    });

    const filterRow: any[] = [
      { text: `${filter === 'all' ? '• ' : ''}${tBot(lang, 'catalogFilterAll')}`, callback_data: 'p:all:0' },
      { text: `${filter === 'chat' ? '• ' : ''}${tBot(lang, 'catalogFilterChat')}`, callback_data: 'p:chat:0' },
    ];
    if (checkoutMode !== 'CHAT_ONLY') {
      filterRow.push({
        text: `${filter === 'mini' ? '• ' : ''}${tBot(lang, 'catalogFilterMini')}`,
        callback_data: 'p:mini:0',
      });
    }
    const rows: any[][] = [filterRow];

    for (const p of slice) {
      const prefix = p.in_chat_eligible ? '⚡' : '🛒';
      const stockTag = p.in_chat_eligible ? ` (${p.real_stock})` : '';
      const label = `${prefix} ${p.name.slice(0, 30)} — ${formatVnd(p.price_core)}${stockTag}`;
      rows.push([{ text: label, callback_data: buildSafeProductCallback('i:', p.id) }]);
    }

    if (slice.length === 0 && checkoutMode !== 'CHAT_ONLY') {
      rows.push([
        {
          text: tBot(lang, 'btnOpenMiniApp'),
          web_app: { url: buildSellerMiniAppUrl(origin, seller.slug, lang) },
        },
      ]);
    }

    const navRow: any[] = [];
    if (currentPage > 0) navRow.push({ text: '⬅️', callback_data: `p:${filter}:${currentPage - 1}` });
    navRow.push({ text: tBot(lang, 'btnHome'), callback_data: 'm:home' });
    if (currentPage + 1 < totalPages) navRow.push({ text: '➡️', callback_data: `p:${filter}:${currentPage + 1}` });
    rows.push(navRow);

    await telegramSendMessage(botToken, tgChatId, header, { inline_keyboard: rows }, fetchImpl);
  };

  const sendProductDetail = async (productId: string) => {
    const products = await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode);
    const visibleProducts = products.filter((p) => p.effective_channel_mode !== 'HIDDEN' && p.channel_mode !== 'HIDDEN');
    const prodIdx = visibleProducts.findIndex((p) => p.id === productId);
    const prod = prodIdx >= 0 ? visibleProducts[prodIdx] : null;
    if (!prod) {
      await telegramSendMessage(
        botToken,
        tgChatId,
        tBot(lang, 'productUnavailable'),
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
        fetchImpl
      );
      return;
    }

    const miniAppProdUrl = buildSellerMiniAppUrl(origin, seller.slug, lang, prod.id);
    const effectiveMode = prod.effective_channel_mode || prod.channel_mode;
    const channelLine = channelBadgeText(effectiveMode, lang);
    const rows: any[][] = [];

    if (prod.in_chat_eligible && !prod.is_affiliate) {
      if (prod.real_stock > 0) {
        rows.push([
          {
            text: `${tBot(lang, 'btnStartCheckout')} (${formatVnd(prod.price_core)})`,
            callback_data: assertSafeCallbackData(`bw:start:${prodIdx}`),
          },
        ]);
      } else {
        // Wave 2.3: Out-of-stock Restock Watch toggle ("Notify Me When Back in Stock")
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
              text: tBot(lang, 'btnWatchOff'),
              callback_data: buildSafeProductCallback('w:off:', prod.id),
            },
          ]);
        } else {
          rows.push([
            {
              text: tBot(lang, 'btnWatchOn'),
              callback_data: buildSafeProductCallback('w:on:', prod.id),
            },
          ]);
        }
      }
    }

    if (checkoutMode !== 'CHAT_ONLY') {
      rows.push([
        {
          text: tBot(lang, 'btnOpenProductMiniApp'),
          web_app: { url: miniAppProdUrl },
        },
      ]);
    }
    rows.push([
      { text: tBot(lang, 'btnBackCatalog'), callback_data: 'p:all:0' },
      { text: tBot(lang, 'btnHome'), callback_data: 'm:home' },
    ]);

    const descSnippet = prod.description ? `\n📝 ${escapeTelegramHtml(prod.description.slice(0, 220))}` : '';
    const detailHtml =
      tBot(lang, 'productDetailCard', {
        productName: escapeTelegramHtml(prod.name),
        price: escapeTelegramHtml(formatVnd(prod.price_core)),
        channel: escapeTelegramHtml(channelLine),
        stock: prod.real_stock,
        warrantyHours: prod.warranty_hours,
      }) + descSnippet;

    await telegramSendMessage(botToken, tgChatId, detailHtml, { inline_keyboard: rows }, fetchImpl);
  };

  const sendOrdersList = async () => {
    const res = await db
      .prepare(
        `SELECT so.id, so.order_code, so.product_name, so.price_core, so.status, so.payment_method, so.created_at
         FROM seller_telegram_bot_orders stbo
         JOIN seller_orders so ON so.id = stbo.order_id
         WHERE stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
         ORDER BY so.created_at DESC, so.id DESC
         LIMIT 8`
      )
      .bind(seller.id, tgUserId)
      .all<any>();

    const rows = res?.results || [];
    if (rows.length === 0) {
      await telegramSendMessage(
        botToken,
        tgChatId,
        tBot(lang, 'ordersEmpty'),
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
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
          { text: `🔑 ${o.order_code}`, callback_data: buildSafeOrderCallback('r:', String(o.id)) },
          { text: tBot(lang, 'btnReportIssue'), callback_data: buildSafeOrderCallback('rp:', String(o.id)) },
        ]);
      } else if (o.status === 'COMPLETED' || o.status === 'REPORTED' || o.status === 'DISPUTED') {
        buttons.push([{ text: `🔑 ${o.order_code}`, callback_data: buildSafeOrderCallback('r:', String(o.id)) }]);
      } else if (o.status === 'PENDING_PAYMENT') {
        buttons.push([
          { text: `🔄 ${o.order_code}`, callback_data: buildSafeOrderCallback('r:', String(o.id)) },
          { text: tBot(lang, 'btnCancel'), callback_data: buildSafeOrderCallback('x:', String(o.id)) },
        ]);
      }
    }
    buttons.push([{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }]);

    const html = `${tBot(lang, 'ordersListTitle')}\n\n${lines.join('\n')}`;
    await telegramSendMessage(botToken, tgChatId, html, { inline_keyboard: buttons }, fetchImpl);
  };

  // Wave 2.2: Helper to display Owner Stock Import product picker (strictly digital AUTO_VAULT non-affiliate)
  const sendOwnerStockPicker = async (mode: 'STOCK_LINES' | 'STOCK_BLOCK', explicitProductId?: string) => {
    const autoVaultProducts = (await listSellerProductsWithTelegramChannels(db, seller.id)).filter(
      (p) => p.product_type === 'digital' && p.fulfillment_mode === 'AUTO_VAULT' && !p.is_affiliate
    );
    if (explicitProductId) {
      const target = findProductByCallbackToken(autoVaultProducts, explicitProductId);
      if (!target) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          '❌ No valid digital product found in your store to restock.',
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
          ? 'Send multi-line blocks separated by a line containing <code>|</code> or <code>---</code>.'
          : 'Send a list of codes, <b>one code/account per line</b>.';
      await telegramSendMessage(
        botToken,
        tgChatId,
        `📥 <b>Quick Restock Mode (${mode === 'STOCK_BLOCK' ? 'Multi-line Blocks' : 'Line-by-Line'})</b>\n` +
          `📦 Product: <b>${escapeTelegramHtml(target.name)}</b> (Current stock: <b>${target.real_stock}</b>)\n\n` +
          `${modeHint}\n` +
          `• Up to <b>${OWNER_STOCK_MAX_ITEMS_PER_MSG}</b> codes per message (auto AES-256-GCM encrypted & deduplicated).\n` +
          `• Restock session auto-expires in <b>10 minutes</b>.`,
        {
          inline_keyboard: [[{ text: '❌ Cancel Restock', callback_data: 'st:cancel' }]],
        },
        fetchImpl
      );
      return;
    }

    if (autoVaultProducts.length === 0) {
      await telegramSendMessage(
        botToken,
        tgChatId,
        '📦 Your store has no digital products to restock via Bot yet. Create one in Seller Portal first.',
        undefined,
        fetchImpl
      );
      return;
    }

    const modeCode = mode === 'STOCK_BLOCK' ? 'B' : 'L';
    const buttons: any[][] = autoVaultProducts.slice(0, 12).map((p) => [
      {
        text: `${mode === 'STOCK_BLOCK' ? '🧱' : '📥'} ${p.name.slice(0, 32)} (stock: ${p.real_stock})`,
        callback_data: buildSafeProductCallback(`st:pick:${modeCode}:`, p.id),
      },
    ]);
    buttons.push([{ text: '❌ Close', callback_data: 'st:cancel' }]);

    await telegramSendMessage(
      botToken,
      tgChatId,
      `🔐 <b>Owner Quick Restock (${mode === 'STOCK_BLOCK' ? '/stock_block — Block |' : '/stock — Line'})</b>\n` +
        `Select a product to add codes directly in chat:`,
      { inline_keyboard: buttons },
      fetchImpl
    );
  };

  // Handle Thai Slip OCR Photo Uploads (Audit Fix #6)
  if (Array.isArray(message?.photo) && message.photo.length > 0) {
    const slipRes = await handleTelegramSlipPhotoUpload({
      db,
      env,
      seller,
      customer: effectiveCustomerCtx,
      botToken,
      photos: message.photo,
      lang,
      senders: wizardSenders,
    });
    if (slipRes.handled) {
      return slipRes;
    }
  }

  // Handle text commands & interactive inputs
  if (message?.text) {
    const text = String(message.text).trim();
    // PLAN-07 Guardrail: ANY `/` command immediately exits/clears active Checkout Wizard session
    if (text.startsWith('/')) {
      await clearCheckoutWizardSession(db, seller.id, tgChatId);
    }
    if (text === '/cancel' || text.startsWith('/cancel ')) {
      if (isVerifiedOwnerPrivateChat) {
        await db
          .prepare('DELETE FROM seller_telegram_owner_sessions WHERE seller_id = ? AND telegram_chat_id = ?')
          .bind(seller.id, tgChatId)
          .run()
          .catch(() => {});
      }
      await sendWelcome(tBot(lang, 'wizCancelDone'));
      return { handled: true, action: 'cancel' };
    }
    if (text.startsWith('/start')) {
      const arg = text.split(/\s+/)[1] || '';
      if (arg.startsWith('link_')) {
        if (!walletEnabled) {
          await sendWelcome(
            lang === 'en'
              ? '⛔ Core Wallet linking is temporarily disabled while the Platform Wallet is turned off. You can still buy via VietQR / MoMo.'
              : '⛔ Core Wallet linking is paused while Platform Wallet is disabled. You can still buy via VietQR / MoMo.'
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
              : '⚠️ Link token is invalid or expired. Please generate a new link token on Universal Mall.'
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
              : '⚠️ Link token was already used or could not bind account. Please generate a new token.'
          );
          return { handled: true, action: 'start_link_expired' };
        }

        await sendWelcome(
          lang === 'en'
            ? '✅ <b>Universal Mall account linked!</b> You can now pay with your Core Wallet directly in this Bot.'
            : '✅ <b>Universal Mall account linked!</b> You can now pay instantly with Core Wallet in this Bot.'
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
      await telegramSendMessage(
        botToken,
        tgChatId,
        tBot(lang, 'langMenuTitle', { currentLang: tBot(lang, `langName_${lang}`) }),
        buildLanguageMenuMarkup(lang),
        fetchImpl
      );
      return { handled: true, action: 'lang_menu' };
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
        walletEnabled
          ? lang === 'en'
            ? '🔓 Core Wallet unlinked from this Bot. You can still buy anytime via VietQR / MoMo.'
            : '🔓 Unlinked Core Wallet from this Bot. You can still pay via VietQR / MoMo.'
          : '🔓 Account unlinked from this Bot. You can continue purchasing directly via the store payment methods.'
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
            : '⛔ Core Wallet linking is disabled while Platform Wallet is paused. You can still check out via VietQR / MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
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
          : `🔗 <b>Link Universal Mall Core Wallet</b>\nOpen the Store Mini App or sign in on Universal Mall to create a one-time link with <b>@${escapeTelegramHtml(bot.bot_username)}</b>.\n\nCurrent status: <b>${customer?.linked_member_id ? 'Linked ✅' : 'Not linked (VietQR/MoMo guest checkout still works)'}</b>`,
        {
          inline_keyboard: [
            [{ text: '🛒 Open Store Mini App', web_app: { url: miniAppUrl } }],
            [{ text: '🏠 Home', callback_data: 'm:home' }],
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
        `💬 <b>${escapeTelegramHtml(seller.name)} — Support & Warranty</b>\n\n` +
        (bot.support_contact ? `📞 ${lang === 'en' ? 'Support' : 'CSKH'}: ${escapeTelegramHtml(bot.support_contact)}\n` : '') +
        (warranty ? `🛡️ Warranty: ${escapeTelegramHtml(warranty)}\n` : '') +
        (isSafeHttpsUrl(bot.channel_url) ? `📢 Channel: ${escapeTelegramHtml(bot.channel_url)}\n` : '') +
        `\n<i>Commands: ${walletEnabled ? '/start, /shop, /orders, /link, /lang, /help' : '/start, /shop, /orders, /lang, /help'}</i>${ownerCmdHint}`;
      await telegramSendMessage(botToken, tgChatId, supportHtml, buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode), fetchImpl);
      return { handled: true, action: 'help' };
    }

    // Wave 2.2: Verified owner-only in-chat stock import commands (/stock & /stock_block)
    if (isVerifiedOwnerPrivateChat && (text === '/stock' || text.startsWith('/stock ') || text === '/stock_block' || text.startsWith('/stock_block '))) {
      const isBlock = text === '/stock_block' || text.startsWith('/stock_block ');
      const argProdId = text.split(/\s+/)[1]?.trim() || undefined;
      await sendOwnerStockPicker(isBlock ? 'STOCK_BLOCK' : 'STOCK_LINES', argProdId);
      return { handled: true, action: isBlock ? 'owner_stock_block_prompt' : 'owner_stock_prompt' };
    }

    // Phase 10B: Owner-only API Sourcing Bot commands (/source_scan & /source_mode)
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
            : '⛔ This command is restricted to the verified store owner.',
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
            `⚠️ Sourcing scan failed: ${escapeTelegramHtml(scanRes.error || scanRes.code || 'UNKNOWN_ERROR')}`,
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'owner_source_scan_error' };
        }
        await telegramSendMessage(
          botToken,
          tgChatId,
          `🛰️ <b>API Sourcing Scan Completed</b>\n` +
            `⚙️ Effective Mode: <code>${escapeTelegramHtml(scanRes.effectiveMode)}</code>\n` +
            `🔎 Scanned: <b>${scanRes.scanned || 0}</b> | ⚡ Auto-Published: <b>${scanRes.autoPublished || 0}</b> | ⏳ Pending Approval: <b>${scanRes.queuedApproval || 0}</b>\n` +
            `🛡️ Filtered (Anti-Loss/Price Cap): <b>${scanRes.skippedGuard || 0}</b> | ♻️ Existing: <b>${scanRes.skippedExisting || 0}</b>`,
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
          '⚠️ API sourcing URL is not configured yet. Configure it in Seller Portal → Telegram Bot → API Sourcing first.',
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_source_mode_missing_config' };
      }
      if (modeArg !== 'approval' && modeArg !== 'auto') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          `⚙️ Current Mode: <code>${escapeTelegramHtml(existingCfg.publish_mode)}</code>\n` +
            `Use <code>/source_mode approval</code> (manual approval) or <code>/source_mode auto</code> (auto-publish).`,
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
          `⛔ Unable to switch mode: ${escapeTelegramHtml(updRes.error)}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_source_mode_denied' };
      }
      await telegramSendMessage(
        botToken,
        tgChatId,
        `✅ Switched Sourcing Bot mode to <b>${escapeTelegramHtml(updRes.config.publish_mode)}</b>.`,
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
            '⌛ Restock session expired (over 10 minutes). Send /stock or /stock_block to start a new session.',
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
            '⚠️ No valid codes detected. Send the list again or tap Cancel Restock.',
            { inline_keyboard: [[{ text: '❌ Cancel Restock', callback_data: 'st:cancel' }]] },
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_empty' };
        }
        if (parsed.items.length > OWNER_STOCK_MAX_ITEMS_PER_MSG) {
          await telegramSendMessage(
            botToken,
            tgChatId,
            `⚠️ Bot restock accepts up to <b>${OWNER_STOCK_MAX_ITEMS_PER_MSG}</b> codes per message (you sent ${parsed.items.length}). Split your message or use Seller Portal (up to 1,000/batch).`,
            { inline_keyboard: [[{ text: '❌ Cancel Restock', callback_data: 'st:cancel' }]] },
            fetchImpl
          );
          return { handled: true, action: 'owner_stock_over_limit' };
        }

        const codeSecretKey = String(env.MARKETPLACE_CODE_KEY || '').trim();
        if (codeSecretKey.length < 16) {
          await telegramSendMessage(
            botToken,
            tgChatId,
            '❌ Server is missing code vault encryption key (MARKETPLACE_CODE_KEY). Cannot restock right now.',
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
            '❌ Target product is no longer eligible (only AUTO_VAULT digital products are supported).',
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
        const batchId = `tgbat_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;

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
          const codeId = `scd_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 9)}`;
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
        const secId = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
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
          `✅ <b>Restock Successful!</b>\n` +
            `📦 Product: <b>${escapeTelegramHtml(targetProd.name)}</b>\n` +
            `➕ Added: <b>${addedCount}</b> code(s)\n` +
            `♻️ Duplicates skipped: <b>${duplicateCount}</b> code(s)` +
            (parsed.skippedTooLong > 0 ? `\n⚠️ Skipped too long (>2000 chars): <b>${parsed.skippedTooLong}</b>` : '') +
            `\n📊 Current Stock: <b>${newStock}</b>` +
            (restockNotified > 0 ? `\n🔔 Notified <b>${restockNotified}</b> waiting customer(s).` : ''),
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'owner_stock_imported' };
      }
    }

    // PLAN-07: Buyer Checkout Wizard free-text step (strictly AFTER owner /stock session priority)
    if (!text.startsWith('/')) {
      const wizTextRes = await handleCheckoutWizardTextInput({
        db,
        seller,
        customer: effectiveCustomerCtx,
        text,
        lang,
        walletEnabled,
        senders: wizardSenders,
      });
      if (wizTextRes.handled) {
        return wizTextRes;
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

    // Phase 10B: Owner-only sourcing candidate approve/reject callbacks (src_ok:<id> | src_no:<id>)
    if (data.startsWith('src_ok:') || data.startsWith('src_no:')) {
      if (!isVerifiedOwnerPrivateChat) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Owner-only action. Only the verified shop owner can approve or reject sourcing items.'
            : '⛔ Action is restricted to the verified store owner.',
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
            ? `ℹ️ Candidate <code>${escapeTelegramHtml(candidateId)}</code> was already processed.`
            : `❌ Failed to process candidate: ${escapeTelegramHtml(decRes.error)}`,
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
          `✅ <b>Approved & Published to Store via MCP!</b>\n` +
            `📦 <b>${escapeTelegramHtml(decRes.title || candidateId)}</b>\n` +
            `🆔 Product ID: <code>${escapeTelegramHtml(decRes.productId || '')}</code>\n` +
            `🔑 Synced vault codes: <b>${decRes.insertedCodes || 0}</b>`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_sourcing_approve' };
      }
      await telegramSendMessage(
        botToken,
        tgChatId,
        `🗑️ Rejected sourcing candidate <b>${escapeTelegramHtml(decRes.title || candidateId)}</b>.`,
        undefined,
        fetchImpl
      );
      return { handled: true, action: 'cb_sourcing_reject' };
    }

    if (data === 'm:home') {
      await clearCheckoutWizardSession(db, seller.id, tgChatId);
      await sendWelcome();
      return { handled: true, action: 'cb_home' };
    }
    if (data === 'l:menu') {
      await telegramSendMessage(
        botToken,
        tgChatId,
        tBot(lang, 'langMenuTitle', { currentLang: tBot(lang, `langName_${lang}`) }),
        buildLanguageMenuMarkup(lang),
        fetchImpl
      );
      return { handled: true, action: 'cb_lang_menu' };
    }
    if (data.startsWith('l:set:') || data === 'l:vi' || data === 'l:en') {
      const rawLang = data.startsWith('l:set:') ? data.slice(6).trim() : data.slice(2).trim();
      const parsedLang = normalizeSellerBotLangOrNull(rawLang);
      if (!parsedLang) {
        return { handled: true, action: 'cb_lang_invalid' };
      }
      lang = parsedLang;
      await db
        .prepare(
          `UPDATE seller_telegram_customers
           SET lang_code = ?, preferred_lang = ?, last_seen_at = ?
           WHERE seller_id = ? AND telegram_user_id = ?`
        )
        .bind(lang, toLegacyBotLang(lang), nowIso, seller.id, tgUserId)
        .run()
        .catch(() => {});
      await sendWelcome(tBot(lang, 'langSwitched', { langName: tBot(lang, `langName_${lang}`) }));
      return { handled: true, action: 'cb_lang' };
    }
    if (data.startsWith('bw:')) {
      const visibleProducts = (await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode)).filter(
        (p) => p.effective_channel_mode !== 'HIDDEN' && p.channel_mode !== 'HIDDEN'
      );
      return await handleCheckoutWizardCallback({
        db,
        env,
        bot,
        seller,
        customer: effectiveCustomerCtx,
        visibleProducts,
        data,
        lang,
        origin,
        walletEnabled,
        senders: wizardSenders,
      });
    }
    if (data.startsWith('dl:')) {
      const rawGrantToken = data.slice(3).trim();
      if (!rawGrantToken) {
        return { handled: true, action: 'cb_dl_invalid' };
      }
      const grantId = await resolveDownloadGrantIdToken(db, seller.id, tgUserId, rawGrantToken);
      if (!grantId) {
        await telegramSendMessage(botToken, tgChatId, tBot(lang, 'deliveryR2Unavailable'), undefined, fetchImpl);
        return { handled: true, action: 'cb_dl_not_found' };
      }
      const grantRow = await db
        .prepare(
          `SELECT dfg.id, dfg.order_id, dfg.status, dfg.max_downloads, dfg.download_count,
                  so.status AS order_status, so.deleted_at AS order_deleted_at,
                  spr.file_name, spr.version
           FROM digital_file_grants dfg
           JOIN seller_telegram_bot_orders stbo ON stbo.order_id = dfg.order_id
           JOIN seller_orders so ON so.id = dfg.order_id
           LEFT JOIN seller_product_releases spr ON spr.id = dfg.release_id
           WHERE dfg.id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ?
           LIMIT 1`
        )
        .bind(grantId, seller.id, tgUserId)
        .first<{
          id: string;
          order_id: string;
          status: string;
          max_downloads: number;
          download_count: number;
          order_status?: string | null;
          order_deleted_at?: string | null;
          file_name?: string | null;
          version?: string | null;
        }>()
        .catch(() => null);

      if (!grantRow) {
        await telegramSendMessage(botToken, tgChatId, tBot(lang, 'deliveryR2Unavailable'), undefined, fetchImpl);
        return { handled: true, action: 'cb_dl_not_found' };
      }

      const normalizedOrderStatus = String(grantRow.order_status || '').toUpperCase();
      if (
        grantRow.order_deleted_at ||
        !['PAID', 'DELIVERED', 'COMPLETED'].includes(normalizedOrderStatus)
      ) {
        await telegramSendMessage(botToken, tgChatId, tBot(lang, 'deliveryR2LimitReached'), undefined, fetchImpl);
        return { handled: true, action: 'cb_dl_order_not_paid' };
      }

      // Atomically enforce grant ACTIVE + download_count < max_downloads + live order PAID/DELIVERED/COMPLETED
      const casCheck = await db
        .prepare(
          `UPDATE digital_file_grants
           SET updated_at = ?
           WHERE id = ?
             AND status = 'ACTIVE'
             AND download_count < max_downloads
             AND EXISTS (
               SELECT 1 FROM seller_orders so
               WHERE so.id = digital_file_grants.order_id
                 AND so.deleted_at IS NULL
                 AND UPPER(so.status) IN ('PAID', 'DELIVERED', 'COMPLETED')
             )`
        )
        .bind(nowIso, grantRow.id)
        .run()
        .catch(() => null);
      if (Number((casCheck as any)?.meta?.changes ?? (casCheck as any)?.changes ?? 0) !== 1) {
        await telegramSendMessage(botToken, tgChatId, tBot(lang, 'deliveryR2LimitReached'), undefined, fetchImpl);
        return { handled: true, action: 'cb_dl_limit_exceeded' };
      }

      const signed = await signDownloadGrantUrl({ grantId: grantRow.id, env });
      if (!signed.ok) {
        await telegramSendMessage(botToken, tgChatId, tBot(lang, 'deliveryR2Unavailable'), undefined, fetchImpl);
        return { handled: true, action: 'cb_dl_sign_unavailable' };
      }

      const cleanOrigin = origin.replace(/\/+$/, '');
      const fullDownloadUrl = `${cleanOrigin}${signed.url}`;
      const maxDl = Math.max(1, Number(grantRow.max_downloads || 5));
      const remaining = Math.max(0, maxDl - Number(grantRow.download_count || 0));
      await telegramSendMessage(
        botToken,
        tgChatId,
        tBot(lang, 'deliveryR2LinkReady', {
          fileName: escapeTelegramHtml(grantRow.file_name || 'digital-file'),
          remaining,
          maxDownloads: maxDl,
        }),
        {
          inline_keyboard: [
            [{ text: tBot(lang, 'deliveryR2OpenBtn'), url: fullDownloadUrl }],
            [{ text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'cb_dl_signed' };
    }
    if (data === 'o:list') {
      await sendOrdersList();
      return { handled: true, action: 'cb_orders' };
    }
    if (data === 'h:support') {
      const warranty = lang === 'en' ? bot.warranty_note_en || bot.warranty_note_vi : bot.warranty_note_vi || bot.warranty_note_en;
      const supportHtml =
        `💬 <b>${escapeTelegramHtml(seller.name)} — Support & Warranty</b>\n\n` +
        (bot.support_contact ? `📞 Contact: ${escapeTelegramHtml(bot.support_contact)}\n` : '') +
        (warranty ? `🛡️ Policy: ${escapeTelegramHtml(warranty)}\n` : '') +
        (isSafeHttpsUrl(bot.channel_url) ? `📢 Channel: ${escapeTelegramHtml(bot.channel_url)}` : '');
      await telegramSendMessage(botToken, tgChatId, supportHtml, buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode), fetchImpl);
      return { handled: true, action: 'cb_support' };
    }
    if (data === 'u:link') {
      if (!walletEnabled) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Core Wallet linking is currently disabled while the Platform Wallet is turned off. You can pay directly with VietQR / MoMo.'
            : '⛔ Core Wallet linking is paused while Platform Wallet is disabled. Please pay directly via VietQR / MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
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
          : `🔗 <b>Core Wallet Status:</b> ${customer?.linked_member_id ? 'Linked ✅' : 'Guest Mode (instant checkout via VietQR / MoMo)'}\nTo use Core Wallet, sign in on Universal Mall and create a one-time link for this Bot.`,
        {
          inline_keyboard: [
            [{ text: '🛒 Open Store Mini App', web_app: { url: miniAppUrl } }],
            [{ text: '🏠 Home', callback_data: 'm:home' }],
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
      const rawToken = data.slice(2).trim();
      let targetProductId = rawToken;
      if (/^~[a-f0-9]{10,16}$/i.test(rawToken)) {
        const visibleProducts = (await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode)).filter(
          (p) => p.effective_channel_mode !== 'HIDDEN' && p.channel_mode !== 'HIDDEN'
        );
        const matched = findProductByCallbackToken(visibleProducts, rawToken);
        targetProductId = matched ? matched.id : '';
      }
      await sendProductDetail(targetProductId);
      return { handled: true, action: 'cb_item' };
    }
    if (data.startsWith('b:core:')) {
      if (!walletEnabled) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? '⛔ Core Wallet payment is temporarily disabled. Please pay via VietQR SePay or MoMo.'
            : '⛔ Core Wallet checkout is temporarily disabled. Please select VietQR SePay or MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
          fetchImpl
        );
        return { handled: true, action: 'cb_core_disabled_wallet_off' };
      }
      // 2-step confirmation before debiting Core Wallet!
      const rawProdToken = data.slice(7).trim();
      const products = await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode);
      const eligibleProducts = products.filter(
        (p) => p.in_chat_eligible || p.channel_mode === 'BOT_CHAT_DIRECT'
      );
      const prod = findProductByCallbackToken(eligibleProducts, rawProdToken);
      if (!prod) {
        await telegramSendMessage(botToken, tgChatId, '❌ Product unavailable.', undefined, fetchImpl);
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
          : `💎 <b>Confirm Core Wallet Payment</b>\n\n📦 Product: <b>${escapeTelegramHtml(prod.name)}</b>\n💰 Debit Amount: <b>${escapeTelegramHtml(formatCoreLabel(prod.price_core))}</b>\n\nTap Confirm to deduct from Core Wallet and receive your code instantly.`,
        {
          inline_keyboard: [
            [
              {
                text: `✅ Confirm (-${formatCoreLabel(prod.price_core)})`,
                callback_data: buildSafeCoreConfirmCallback(prod.id, prod.price_core, tapNonce),
              },
            ],
            [{ text: '❌ Cancel', callback_data: buildSafeProductCallback('i:', prod.id) }],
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
            : '⛔ Core Wallet checkout is temporarily disabled. Please select VietQR SePay or MoMo.',
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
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

      const products = await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode);
      const prod = findProductByCallbackToken(products, prodId);
      if (!prod) {
        await telegramSendMessage(botToken, tgChatId, '❌ Product unavailable.', undefined, fetchImpl);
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
            : `⚠️ <b>Product Price Updated!</b>\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\nNew Price: <b>${escapeTelegramHtml(formatCoreLabel(prod.price_core))}</b> (previous: ${escapeTelegramHtml(formatCoreLabel(expectedCorePrice))}).\nPlease confirm again if you still want to buy.`,
          {
            inline_keyboard: [
              [
                {
                  text: `✅ Confirm New Price (-${formatCoreLabel(prod.price_core)})`,
                  callback_data: buildSafeCoreConfirmCallback(prod.id, prod.price_core, freshNonce),
                },
              ],
              [{ text: '❌ Cancel', callback_data: buildSafeProductCallback('i:', prod.id) }],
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
          buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
          fetchImpl
        );
        return { handled: true, action: `cb_buy_err_${orderRes.code}` };
      }

      if (orderRes.paymentMethod === 'CORE' && orderRes.deliveredCode) {
        const html =
          lang === 'en'
            ? `✅ <b>Core Wallet Payment Successful!</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Order: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n🔑 <b>Code:</b>\n<code>${escapeTelegramHtml(orderRes.deliveredCode)}</code>`
            : `✅ <b>Core Wallet Payment Confirmed!</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Order: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n🔑 <b>Your Product Code:</b>\n<code>${escapeTelegramHtml(orderRes.deliveredCode)}</code>`;
        await telegramSendMessage(
          botToken,
          tgChatId,
          html,
          {
            inline_keyboard: [
              [
                {
                  text: '🛠️ Report Issue / Support',
                  callback_data: buildSafeOrderCallback('rp:', orderRes.orderId),
                },
                { text: '📦 My Orders', callback_data: 'o:list' },
              ],
              [{ text: '🏠 Home', callback_data: 'm:home' }],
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
            : `💜 <b>MoMo Order Ready (Reserved for ${BOT_ORDER_HOLD_MINUTES}m)</b>\n\n📦 <b>${escapeTelegramHtml(prod.name)}</b>\n🧾 Order: <code>${escapeTelegramHtml(orderRes.orderCode)}</code>\n💰 Amount: <b>${escapeTelegramHtml(formatVnd(orderRes.amountVnd))}</b>\n\nTap below to pay via MoMo. The Bot will auto-deliver your code upon payment.`;
        await telegramSendMessage(
          botToken,
          tgChatId,
          html,
          {
            inline_keyboard: [
              [{ text: '💜 Pay with MoMo Now', url: orderRes.momoPayUrl }],
              [
                { text: '🔄 Check / Get Code', callback_data: buildSafeOrderCallback('r:', orderRes.orderId) },
                { text: '❌ Cancel Order', callback_data: buildSafeOrderCallback('x:', orderRes.orderId) },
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
            : `🏦 <b>Scan VietQR to Pay (Reserved for ${BOT_ORDER_HOLD_MINUTES}m)</b>\n` +
              `📦 <b>${escapeTelegramHtml(prod.name)}</b>\n` +
              `💰 Amount: <b>${escapeTelegramHtml(formatVnd(orderRes.amountVnd))}</b>\n` +
              `🏛️ Bank: <b>${escapeTelegramHtml(orderRes.bankName || '')}</b> · Account: <code>${escapeTelegramHtml(orderRes.accountNumber || '')}</code>\n` +
              `📝 Transfer Note: <code>${escapeTelegramHtml(orderRes.groupCode || orderRes.orderCode)}</code>\n\n` +
              `<i>Transfer the exact amount & note — the Bot will auto-deliver your code in seconds.</i>`;
        const markup = {
          inline_keyboard: [
            [
              { text: '🔄 Check Payment / Get Code', callback_data: buildSafeOrderCallback('r:', orderRes.orderId) },
              { text: '❌ Cancel Order', callback_data: buildSafeOrderCallback('x:', orderRes.orderId) },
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
      const orderId = await resolveRecentOrderIdToken(db, seller.id, tgUserId, data.slice(2).trim());
      const cancelRes = orderId
        ? await cancelTelegramBotPendingOrder(db, seller.id, tgUserId, orderId)
        : { ok: false, cancelled: false, reason: 'ORDER_NOT_FOUND' };
      await clearCheckoutWizardSession(db, seller.id, tgChatId);
      await telegramSendMessage(
        botToken,
        tgChatId,
        cancelRes.cancelled
          ? tBot(lang, 'orderCancelled')
          : tBot(lang, 'orderCancelNotPending'),
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
        fetchImpl
      );
      return { handled: true, action: 'cb_cancel' };
    }
    if (data.startsWith('r:')) {
      const orderId = await resolveRecentOrderIdToken(db, seller.id, tgUserId, data.slice(2).trim());
      if (orderId) {
        await checkAndExpireSellerOrdersD1(db, orderId).catch(() => {});
      }
      const row = orderId
        ? await db
            .prepare(
              `SELECT so.id, so.order_code, so.parent_order_id, so.product_id, so.product_name,
                      so.product_type, so.status, so.delivered_code, so.replacement_code, so.price_core,
                      sp.fulfillment_mode
               FROM seller_telegram_bot_orders stbo
               JOIN seller_orders so ON so.id = stbo.order_id
               LEFT JOIN seller_products sp ON sp.id = so.product_id
               WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
               LIMIT 1`
            )
            .bind(orderId, seller.id, tgUserId)
            .first<any>()
        : null;

      if (!row) {
        await telegramSendMessage(botToken, tgChatId, '❌ Order not found.', undefined, fetchImpl);
        return { handled: true, action: 'cb_recheck_missing' };
      }

      const isPaidStatus = (st: unknown): boolean => {
        const upper = String(st || '').toUpperCase();
        return upper === 'PAID' || upper === 'DELIVERED' || upper === 'COMPLETED';
      };

      const siblingOrders: any[] = row.parent_order_id
        ? (
            await db
              .prepare(
                `SELECT so.id, so.order_code, so.parent_order_id, so.product_id, so.product_name,
                        so.product_type, so.status, so.delivered_code, so.replacement_code, so.price_core,
                        sp.fulfillment_mode
                 FROM seller_telegram_bot_orders stbo
                 JOIN seller_orders so ON so.id = stbo.order_id
                 LEFT JOIN seller_products sp ON sp.id = so.product_id
                 WHERE so.parent_order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
                 ORDER BY so.created_at ASC, so.id ASC`
              )
              .bind(row.parent_order_id, seller.id, tgUserId)
              .all<any>()
              .catch(() => ({ results: [] as any[] }))
          )?.results || []
        : [];
      const orderGroup = siblingOrders.length > 0 ? siblingOrders : [row];

      const markOrdersDeliveredIdempotent = async (ordersToMark: any[]) => {
        for (const ord of ordersToMark) {
          try {
            await db.batch([
              db
                .prepare(
                  `SELECT CASE WHEN (
                     (SELECT delivery_notify_status FROM seller_telegram_bot_orders WHERE order_id = ?) <> 'SENT'
                   ) THEN 1 ELSE json('{"bad_invariant') END`
                )
                .bind(ord.id),
              db
                .prepare(
                  `UPDATE seller_telegram_bot_orders
                   SET delivery_notify_status = 'SENT', delivery_notified_at = COALESCE(delivery_notified_at, ?), last_notify_error = NULL, updated_at = ?
                   WHERE order_id = ? AND delivery_notify_status <> 'SENT'`
                )
                .bind(nowIso, nowIso, ord.id),
              db
                .prepare(
                  `UPDATE seller_telegram_bots
                   SET total_bot_orders = total_bot_orders + 1,
                       total_bot_revenue_vnd = total_bot_revenue_vnd + ?,
                       updated_at = ?
                   WHERE seller_id = ?`
                )
                .bind(Math.max(0, Number(ord.price_core || 0)), nowIso, seller.id),
            ]);
          } catch {
            // Already SENT — display code/grant again without re-incrementing stats
          }
        }
      };

      const paidGroup = isPaidStatus(row.status)
        ? orderGroup.filter((o: any) => isPaidStatus(o.status))
        : [];
      const effectivePaidGroup = paidGroup.length > 0 ? paidGroup : isPaidStatus(row.status) ? [row] : [];

      const recallMarkup =
        row.status === 'PAID' || row.status === 'DELIVERED'
          ? {
              inline_keyboard: [
                [
                  {
                    text: '🛠️ Report Issue / Support',
                    callback_data: buildSafeOrderCallback('rp:', String(row.id)),
                  },
                  { text: '📦 My Orders', callback_data: 'o:list' },
                ],
                [{ text: '🏠 Home', callback_data: 'm:home' }],
              ],
            }
          : buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode);

      const isR2Order =
        effectivePaidGroup.length > 0 &&
        (String(row.fulfillment_mode || '').toUpperCase() === 'R2_FILE' ||
          effectivePaidGroup.some((o: any) =>
            String(o.replacement_code || o.delivered_code || '').trim().startsWith('R2_GRANT:')
          ));

      if (isR2Order) {
        const seenGrantIds = new Set<string>();
        const grantRows: any[] = [];
        for (const o of effectivePaidGroup) {
          const g = await db
            .prepare(
              `SELECT dfg.id, dfg.order_id, dfg.max_downloads, dfg.download_count, dfg.status,
                      spr.file_name, spr.version
               FROM digital_file_grants dfg
               LEFT JOIN seller_product_releases spr ON spr.id = dfg.release_id
               WHERE dfg.order_id = ? AND dfg.status = 'ACTIVE'
               ORDER BY dfg.created_at DESC
               LIMIT 1`
            )
            .bind(o.id)
            .first<any>()
            .catch(() => null);
          if (g?.id && !seenGrantIds.has(String(g.id))) {
            seenGrantIds.add(String(g.id));
            grantRows.push(g);
          } else {
            const rawCode = String(o.replacement_code || o.delivered_code || '').trim();
            if (rawCode.startsWith('R2_GRANT:')) {
              const parsedGrantId = rawCode.slice('R2_GRANT:'.length).trim();
              if (parsedGrantId && !seenGrantIds.has(parsedGrantId)) {
                const revokedCheck = await db
                  .prepare("SELECT status FROM digital_file_grants WHERE id = ? LIMIT 1")
                  .bind(parsedGrantId)
                  .first<{ status?: string }>()
                  .catch(() => null);
                if (!revokedCheck || String(revokedCheck.status || '').toUpperCase() === 'ACTIVE') {
                  seenGrantIds.add(parsedGrantId);
                  grantRows.push({
                    id: parsedGrantId,
                    order_id: o.id,
                    max_downloads: 5,
                    download_count: 0,
                    status: 'ACTIVE',
                    file_name: null,
                    version: null,
                  });
                }
              }
            }
          }
        }

        if (grantRows.length > 0) {
          await markOrdersDeliveredIdempotent(effectivePaidGroup);
          const leadGrant = grantRows[0];
          const maxDl = Math.max(1, Number(leadGrant.max_downloads || 5));
          const usedDl = Math.max(0, Number(leadGrant.download_count || 0));
          const remaining = Math.max(0, maxDl - usedDl);
          const displayOrderCode =
            effectivePaidGroup.length > 1
              ? `${row.order_code} (×${effectivePaidGroup.length})`
              : row.order_code;
          const r2Html = tBot(lang, 'deliveryR2FileHeader', {
            productName: escapeTelegramHtml(row.product_name),
            orderCode: escapeTelegramHtml(displayOrderCode),
            fileName: escapeTelegramHtml(leadGrant.file_name || 'digital-file'),
            version: escapeTelegramHtml(leadGrant.version || '1.0'),
            remaining,
            maxDownloads: maxDl,
          });
          const dlButtons: any[][] = grantRows.slice(0, 10).map((g, gIdx) => [
            {
              text:
                grantRows.length > 1
                  ? `${tBot(lang, 'deliveryR2FileBtn')} (#${gIdx + 1})`
                  : tBot(lang, 'deliveryR2FileBtn'),
              callback_data: buildSafeDownloadGrantCallback(String(g.id)),
            },
          ]);
          const footerRows =
            row.status === 'PAID' || row.status === 'DELIVERED'
              ? [
                  [
                    {
                      text: tBot(lang, 'btnReportIssue'),
                      callback_data: buildSafeOrderCallback('rp:', String(row.id)),
                    },
                    { text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' },
                  ],
                  [{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }],
                ]
              : [
                  [
                    { text: tBot(lang, 'btnMyOrders'), callback_data: 'o:list' },
                    { text: tBot(lang, 'btnHome'), callback_data: 'm:home' },
                  ],
                ];
          await telegramSendMessage(
            botToken,
            tgChatId,
            r2Html,
            { inline_keyboard: [...dlButtons, ...footerRows] },
            fetchImpl
          );
          return { handled: true, action: 'cb_recheck' };
        }
      }

      const codeLines: string[] = [];
      let hasReplacement = false;
      for (const o of effectivePaidGroup) {
        const rawCode = String(o.replacement_code || o.delivered_code || '').trim();
        if (!rawCode || rawCode.startsWith('R2_GRANT:')) continue;
        if (o.replacement_code) hasReplacement = true;
        if (effectivePaidGroup.length > 1) {
          codeLines.push(`${codeLines.length + 1}. <code>${escapeTelegramHtml(rawCode)}</code>`);
        } else if (rawCode.length > 2600 && rawCode.includes('\n')) {
          const subLines = rawCode.split('\n').map((s) => s.trim()).filter(Boolean);
          for (const sub of subLines) {
            codeLines.push(`${codeLines.length + 1}. <code>${escapeTelegramHtml(sub)}</code>`);
          }
        } else {
          codeLines.push(`<code>${escapeTelegramHtml(rawCode)}</code>`);
        }
      }

      if (effectivePaidGroup.length > 0 && codeLines.length > 0) {
        await markOrdersDeliveredIdempotent(effectivePaidGroup);
        const displayOrderCode =
          effectivePaidGroup.length > 1
            ? `${row.order_code} (×${effectivePaidGroup.length})`
            : row.order_code;
        const headerHtml =
          lang === 'en'
            ? `🔑 <b>Order ${escapeTelegramHtml(displayOrderCode)}</b>${hasReplacement ? ' (Replacement Code)' : ''}\n📦 ${escapeTelegramHtml(row.product_name)}`
            : `🔑 <b>Order ${escapeTelegramHtml(displayOrderCode)}</b>${hasReplacement ? ' (Replacement)' : ''}\n📦 ${escapeTelegramHtml(row.product_name)}`;
        const chunks = splitTelegramHtmlMessage({
          header: headerHtml,
          lines: codeLines,
          partHeaderBuilder: (part, total) =>
            part === 1
              ? `${headerHtml}\n<i>(${part}/${total})</i>`
              : tBot(lang, 'deliveryAutoVaultPart', {
                  productName: escapeTelegramHtml(row.product_name),
                  part,
                  total,
                }),
          maxChars: 3500,
        });
        for (let ci = 0; ci < chunks.length; ci++) {
          const isLast = ci === chunks.length - 1;
          await telegramSendMessage(
            botToken,
            tgChatId,
            chunks[ci],
            isLast ? recallMarkup : undefined,
            fetchImpl
          );
        }
      } else if (row.status === 'PENDING_PAYMENT') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⏳ Order <code>${escapeTelegramHtml(row.order_code)}</code> is still waiting for payment confirmation.`
            : `⏳ Order <code>${escapeTelegramHtml(row.order_code)}</code> is still awaiting payment confirmation. Your code will arrive automatically once settled.`,
          undefined,
          fetchImpl
        );
      } else {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> status: <b>${escapeTelegramHtml(row.status)}</b>.`
            : `ℹ️ Status for order <code>${escapeTelegramHtml(row.order_code)}</code>: <b>${escapeTelegramHtml(row.status)}</b>.`,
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
            '⚠️ Failed to close quick restock session due to a system error. Please tap Cancel again shortly.',
            undefined,
            fetchImpl
          );
          return { handled: true, action: 'cb_owner_stock_cancel_failed' };
        }
        await telegramSendMessage(botToken, tgChatId, '✅ Quick restock session closed.', undefined, fetchImpl);
        return { handled: true, action: 'cb_owner_stock_cancelled' };
      }
      const parts = data.split(':');
      const modeCode = parts[2];
      const prodId = parts.slice(3).join(':');
      await sendOwnerStockPicker(modeCode === 'B' ? 'STOCK_BLOCK' : 'STOCK_LINES', prodId);
      return { handled: true, action: 'cb_owner_stock_picked' };
    }

    // Wave 2.3: Out-of-stock Restock Watch toggle (w:on:<prodId|~tag> | w:off:<prodId|~tag>)
    if (data.startsWith('w:on:') || data.startsWith('w:off:')) {
      const enable = data.startsWith('w:on:');
      const rawProdToken = data.slice(enable ? 5 : 6).trim();
      const products = await listSellerProductsWithTelegramChannels(db, seller.id, checkoutMode);
      const eligibleProducts = products.filter(
        (p) => p.in_chat_eligible || p.channel_mode === 'BOT_CHAT_DIRECT'
      );
      const prod = findProductByCallbackToken(eligibleProducts, rawProdToken);
      if (!prod) {
        await telegramSendMessage(
          botToken,
          tgChatId,
          '❌ Product is no longer available.',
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
            : `🔕 Cancelled restock alert for <b>${escapeTelegramHtml(prod.name)}</b>.`,
          {
            inline_keyboard: [
              [{ text: '⬅️ Back to Product', callback_data: buildSafeProductCallback('i:', prod.id) }],
            ],
          },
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
            : `⚠️ You can watch at most ${MAX_ACTIVE_STOCK_WATCHES_PER_USER} out-of-stock products at a time in this store.`,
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
             lang, lang_code, status, notified_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', NULL, ?, ?)
           ON CONFLICT(seller_id, product_id, telegram_user_id) DO UPDATE SET
             telegram_chat_id = excluded.telegram_chat_id,
             lang = excluded.lang,
             lang_code = excluded.lang_code,
             status = 'ACTIVE',
             notified_at = NULL,
             updated_at = excluded.updated_at`
        )
        .bind(watchId, seller.id, prod.id, tgUserId, tgChatId, toLegacyBotLang(lang), lang, nowIso, nowIso)
        .run();

      await telegramSendMessage(
        botToken,
        tgChatId,
        tBot(lang, 'watchEnabled', { productName: escapeTelegramHtml(prod.name) }),
        {
          inline_keyboard: [
            [{ text: tBot(lang, 'btnWatchOff'), callback_data: buildSafeProductCallback('w:off:', prod.id) }],
            [{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }],
          ],
        },
        fetchImpl
      );
      return { handled: true, action: 'cb_watch_on' };
    }

    // Wave 2.3: Order Issue / Warranty Report — Step 1 Reason Picker (rp:<orderId>)
    if (data.startsWith('rp:')) {
      const orderId = await resolveRecentOrderIdToken(db, seller.id, tgUserId, data.slice(3).trim());
      const row = orderId
        ? await db
            .prepare(
              `SELECT so.id, so.order_code, so.product_name, so.status, so.created_at,
                      so.contract_snapshot_json, sp.warranty_hours, sp.warranty_type
               FROM seller_telegram_bot_orders stbo
               JOIN seller_orders so ON so.id = stbo.order_id
               LEFT JOIN seller_products sp ON sp.id = so.product_id
               WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
               LIMIT 1`
            )
            .bind(orderId, seller.id, tgUserId)
            .first<any>()
        : null;

      if (!row) {
        await telegramSendMessage(botToken, tgChatId, '❌ Order not found.', undefined, fetchImpl);
        return { handled: true, action: 'cb_report_missing' };
      }
      if (row.status === 'REPORTED' || row.status === 'DISPUTED') {
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> already has an open issue report awaiting seller resolution.`
            : `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> already has an open issue report awaiting seller resolution.`,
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
            : `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> is in status <b>${escapeTelegramHtml(row.status)}</b> and cannot submit an automated issue report.${contactHint}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_ineligible' };
      }

      const rawTypeUpper = String(row.warranty_type || '').toUpperCase().trim();
      const rawHoursFallback =
        row.warranty_hours !== null && row.warranty_hours !== undefined && row.warranty_hours !== ''
          ? normalizeWarrantyHours(row.warranty_hours, 24)
          : rawTypeUpper === 'NONE' || rawTypeUpper === '0H'
            ? 0
            : 24;
      const warrantyHours = readWarrantyHoursFromOrderSnapshot(
        { contract_snapshot_json: row.contract_snapshot_json, warranty_hours: rawHoursFallback },
        24
      );
      if (warrantyHours === 0) {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> is a No-Warranty (0h) item and does not support automated warranty reports.${contactHint}`
            : `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> has no automated warranty (0h) and cannot submit an automated warranty report.${contactHint}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_no_warranty' };
      }
      const createdMs = Date.parse(String(row.created_at || ''));
      if (Number.isFinite(createdMs) && Date.now() - createdMs > warrantyHours * 60 * 60 * 1000) {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⌛ Order <code>${escapeTelegramHtml(row.order_code)}</code> is past its ${warrantyHours}h automatic warranty window.${contactHint}`
            : `⌛ Order <code>${escapeTelegramHtml(row.order_code)}</code> has passed the ${warrantyHours}h automatic warranty window.${contactHint}`,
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
          : `🛠️ <b>Report Issue — Order ${escapeTelegramHtml(row.order_code)}</b>\n📦 ${escapeTelegramHtml(row.product_name)}\n\nSelect the issue reason so the seller can inspect and replace or refund:`,
        {
          inline_keyboard: [
            [
              {
                text: '❌ Code Not Working / Wrong Code',
                callback_data: buildSafeOrderCallback('rpr:nw:', String(row.id)),
              },
            ],
            [
              {
                text: '⌛ Code Expired / Already Used',
                callback_data: buildSafeOrderCallback('rpr:ex:', String(row.id)),
              },
            ],
            [{ text: '⬅️ Back', callback_data: buildSafeOrderCallback('r:', String(row.id)) }],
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
      const orderId = await resolveRecentOrderIdToken(db, seller.id, tgUserId, rest.slice(firstColon + 1).trim());
      const validReason = rawReason === 'expired' || rawReason === 'ex' ? 'expired' : 'not_working';

      const row = orderId
        ? await db
            .prepare(
              `SELECT so.id, so.order_code, so.product_name, so.status, so.code_id, so.created_at,
                      so.contract_snapshot_json, sc.batch_id, sp.warranty_hours, sp.warranty_type
               FROM seller_telegram_bot_orders stbo
               JOIN seller_orders so ON so.id = stbo.order_id
               LEFT JOIN seller_codes sc ON sc.id = so.code_id
               LEFT JOIN seller_products sp ON sp.id = so.product_id
               WHERE stbo.order_id = ? AND stbo.seller_id = ? AND stbo.telegram_user_id = ? AND so.deleted_at IS NULL
               LIMIT 1`
            )
            .bind(orderId, seller.id, tgUserId)
            .first<any>()
        : null;

      if (!row) {
        await telegramSendMessage(botToken, tgChatId, '❌ Order not found.', undefined, fetchImpl);
        return { handled: true, action: 'cb_report_missing' };
      }

      // P1-2: Re-enforce warranty window in Step 2 (prevents clicking old inline report buttons after expiry or on 0h no-warranty items)
      const rawTypeUpper2 = String(row.warranty_type || '').toUpperCase().trim();
      const rawHoursFallback2 =
        row.warranty_hours !== null && row.warranty_hours !== undefined && row.warranty_hours !== ''
          ? normalizeWarrantyHours(row.warranty_hours, 24)
          : rawTypeUpper2 === 'NONE' || rawTypeUpper2 === '0H'
            ? 0
            : 24;
      const warrantyHours = readWarrantyHoursFromOrderSnapshot(
        { contract_snapshot_json: row.contract_snapshot_json, warranty_hours: rawHoursFallback2 },
        24
      );
      if (warrantyHours === 0) {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> is a No-Warranty (0h) item and does not support automated warranty reports.${contactHint}`
            : `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> has no automated warranty (0h) and cannot submit an automated warranty report.${contactHint}`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_no_warranty' };
      }
      const createdMs = Date.parse(String(row.created_at || ''));
      if (Number.isFinite(createdMs) && Date.now() - createdMs > warrantyHours * 60 * 60 * 1000) {
        const contactHint = bot.support_contact ? `\n📞 ${escapeTelegramHtml(bot.support_contact)}` : '';
        await telegramSendMessage(
          botToken,
          tgChatId,
          lang === 'en'
            ? `⌛ Order <code>${escapeTelegramHtml(row.order_code)}</code> is past its ${warrantyHours}h automatic warranty window.${contactHint}`
            : `⌛ Order <code>${escapeTelegramHtml(row.order_code)}</code> has passed the ${warrantyHours}h automatic warranty window.${contactHint}`,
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
            : `ℹ️ Order <code>${escapeTelegramHtml(row.order_code)}</code> was already reported or is no longer eligible.`,
          undefined,
          fetchImpl
        );
        return { handled: true, action: 'cb_report_conflict' };
      }

      if (row.batch_id) {
        await checkAndFreezeBatchIfHighErrorRate(db, row.batch_id).catch(() => {});
      }

      const secId = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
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
        const reasonLabel = validReason === 'expired' ? 'Code Expired / Already Used' : 'Code Not Working / Wrong Code';
        await telegramSendMessage(
          botToken,
          bot.owner_notify_chat_id,
          `⚠️ <b>Customer Reported a Telegram Bot Order Issue!</b>\n` +
            `🧾 Order: <code>${escapeTelegramHtml(row.order_code)}</code>\n` +
            `📦 Product: <b>${escapeTelegramHtml(row.product_name)}</b>\n` +
            `❗ Reason: <b>${reasonLabel}</b>\n` +
            `👤 Customer: ${escapeTelegramHtml(tgUsername ? `@${tgUsername}` : tgFirstName || tgUserId)}\n\n` +
            `<i>Please open Seller Portal to issue a replacement code or refund promptly.</i>`,
          undefined,
          fetchImpl
        ).catch(() => {});
      }

      const supportHint = bot.support_contact
        ? lang === 'en'
          ? `\n📞 Direct support: ${escapeTelegramHtml(bot.support_contact)}`
          : `\n📞 Direct Support: ${escapeTelegramHtml(bot.support_contact)}`
        : '';
      await telegramSendMessage(
        botToken,
        tgChatId,
        lang === 'en'
          ? `✅ <b>Issue Report Submitted!</b>\n🧾 Order: <code>${escapeTelegramHtml(row.order_code)}</code>\nThe shop owner has been alerted to replace your code or issue a refund.${supportHint}`
          : `✅ <b>Issue Report Submitted!</b>\n🧾 Order: <code>${escapeTelegramHtml(row.order_code)}</code>\nThe store owner has been notified to review, replace, or refund your order.${supportHint}`,
        buildMainMenuMarkup(origin, seller.slug, lang, walletEnabled, checkoutMode),
        fetchImpl
      );
      return { handled: true, action: 'cb_report_submitted' };
    }
  }

  return { handled: false, action: 'ignored' };
}
