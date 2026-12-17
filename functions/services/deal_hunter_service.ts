/**
 * Multi-Tier Shopee & TikTok Deal Hunter Engine (Migration 0084)
 * - Strict Anti-SSRF URL extraction & manual redirect unshortening (max 3 hops, 4s timeout, HTTPS allowlist)
 * - 4 Provider Adapters (D1_CATALOG active out-of-the-box + ACCESSTRADE, SHOPEE_OPENAPI, TIKTOK_PARTNER with AES-256-GCM)
 * - 5-Mechanism Switchboard (Global + Admin Per-Shop Override + Sub-Shop Toggle)
 * - SKU & Price-Band Guard (45% - 135% of referencePrice when referencePrice > 0)
 * - P0 Financial Invariant: SELLER_CUSTOM strictly forces core_cashback = false and buyer_cashback_core = 0
 * - Atomic 2-Step Settlement via 1 db.batch() with pre/post json('{"bad_invariant') guards
 */

import {
  SellerGatewayConfigError,
  decryptGatewaySecret,
  encryptGatewaySecret,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import { readPlatformWalletEnabledStrict } from './marketplace_service';

export { SellerGatewayConfigError, timingSafeEqualStr };

export type DealPlatform = 'SHOPEE' | 'TIKTOK';
export type DealProviderId = 'D1_CATALOG' | 'ACCESSTRADE' | 'SHOPEE_OPENAPI' | 'TIKTOK_PARTNER';
export type DealCredentialMode = 'PLATFORM_POOL' | 'SELLER_CUSTOM';
export type DealSourceSurface = 'MALL_PAGE' | 'SELLER_TAB';
export type DealConversionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DealHunterMechanisms {
  internal_shop_match: boolean;
  cross_platform_compare: boolean;
  core_cashback: boolean;
  hidden_vouchers: boolean;
  video_live_deals: boolean;
}

export interface DealHunterSplitPct {
  platform: number;
  seller: number;
  buyer_cashback: number;
}

export interface DealHunterGlobalPolicy {
  master_enabled: boolean;
  public_page_enabled: boolean;
  platform_wallet_enabled: boolean;
  require_seller_approval: boolean;
  allow_seller_custom_keys: boolean;
  allow_cross_mall_in_subshop: boolean;
  mechanisms: DealHunterMechanisms;
  split_pct: DealHunterSplitPct;
}

export interface DealHunterProviderRow {
  provider_id: DealProviderId;
  enabled: number;
  encrypted_credentials_json: string;
  commission_default_pct: number;
  auto_settle_postback: number;
  last_health_status: string | null;
  updated_at: string;
}

export interface SellerDealHunterConfigRow {
  seller_id: string;
  enabled: number;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approved_by: string | null;
  approved_at: string | null;
  admin_locked: number;
  lock_reason: string | null;
  credential_mode: DealCredentialMode;
  encrypted_credentials_json: string;
  mech_internal_shop_match: number;
  mech_cross_platform_compare: number;
  mech_core_cashback: number;
  mech_hidden_vouchers: number;
  mech_video_live_deals: number;
  admin_override_json: string;
  custom_split_json: string;
  created_at: string;
  updated_at: string;
}

export interface DealHunterCuratedOfferRow {
  id: string;
  scope_seller_id: string | null;
  platform: DealPlatform;
  external_shop_id: string;
  external_item_id: string;
  normalized_keywords: string;
  title: string;
  image_url: string;
  listed_price_vnd: number;
  original_price_vnd: number;
  shop_name: string;
  is_mall: number;
  rating_star: number;
  sold_count: number;
  commission_pct: number;
  target_url: string;
  video_live_deal_url: string;
  video_live_discount_vnd: number;
  linked_internal_product_id: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface DealHunterVoucherRow {
  id: string;
  scope_seller_id: string | null;
  platform: 'SHOPEE' | 'TIKTOK' | 'ALL';
  code: string;
  title: string;
  category_keyword: string;
  external_shop_id: string;
  discount_type: 'PERCENT' | 'FIXED';
  discount_value: number;
  max_discount_vnd: number;
  min_order_vnd: number;
  valid_until: string | null;
  is_active: number;
  created_at: string;
}

export interface ResolvedPlatformUrl {
  platform: DealPlatform;
  input_url: string;
  resolved_url: string;
  redirect_hops: number;
  external_shop_id: string;
  external_item_id: string;
  extracted_keywords: string[];
  normalized_query: string;
}

export interface MatchedVoucherView {
  id: string;
  platform: 'SHOPEE' | 'TIKTOK' | 'ALL';
  code: string;
  title: string;
  discount_type: 'PERCENT' | 'FIXED';
  discount_value: number;
  max_discount_vnd: number;
  min_order_vnd: number;
  computed_discount_vnd: number;
  valid_until: string | null;
}

export interface DealOfferCardView {
  id: string;
  provider: DealProviderId;
  platform: DealPlatform;
  external_shop_id: string;
  external_item_id: string;
  title: string;
  image_url: string;
  shop_name: string;
  is_mall: boolean;
  rating_star: number;
  sold_count: number;
  listed_price_vnd: number;
  original_price_vnd: number;
  matched_voucher_code: string | null;
  matched_voucher_discount_vnd: number;
  estimated_cashback_core: number;
  video_live_deal_url: string;
  video_live_discount_vnd: number;
  net_effective_price_vnd: number;
  savings_vs_source_vnd: number;
  outbound_url: string;
  is_best_deal: boolean;
}

export interface InternalMatchCardView {
  product_id: string;
  seller_id: string;
  seller_name: string;
  seller_slug: string;
  title: string;
  image_url: string;
  product_type: string;
  listed_price_vnd: number;
  original_price_vnd: number;
  net_effective_price_vnd: number;
  savings_vs_source_vnd: number;
  internal_url: string;
  is_best_deal: boolean;
}

export interface VideoLiveDealView {
  offer_id: string;
  platform: DealPlatform;
  title: string;
  shop_name: string;
  video_live_deal_url: string;
  video_live_discount_vnd: number;
  listed_price_vnd: number;
  estimated_live_price_vnd: number;
}

export class DealHunterError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export const DEAL_HUNTER_PROVIDER_IDS: readonly DealProviderId[] = [
  'D1_CATALOG',
  'ACCESSTRADE',
  'SHOPEE_OPENAPI',
  'TIKTOK_PARTNER',
] as const;

export const ALLOWED_SHOPEE_HOSTS = new Set<string>([
  'shopee.vn',
  'www.shopee.vn',
  's.shopee.vn',
  'shope.ee',
  'shp.ee',
  'vn.shp.ee',
  'sv.shopee.vn',
]);

export const ALLOWED_TIKTOK_HOSTS = new Set<string>([
  'tiktok.com',
  'www.tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'shop.tiktok.com',
]);

export const ALLOWED_SHORTENER_HOSTS = new Set<string>([
  's.shopee.vn',
  'shope.ee',
  'shp.ee',
  'vn.shp.ee',
  'vt.tiktok.com',
  'vm.tiktok.com',
]);

export const ALLOWED_PLATFORM_POOL_PRODUCT_HOSTS = new Set<string>([
  'shopee.vn',
  'www.shopee.vn',
  'tiktok.com',
  'www.tiktok.com',
  'shop.tiktok.com',
]);

export const ALLOWED_OUTBOUND_AFFILIATE_HOSTS = new Set<string>([
  ...ALLOWED_SHOPEE_HOSTS,
  ...ALLOWED_TIKTOK_HOSTS,
  'fast.accesstrade.com.vn',
  'go.isclix.com',
  'pub.accesstrade.vn',
  'affiliate.shopee.vn',
]);

export const PRICE_BAND_MIN_RATIO = 0.45;
export const PRICE_BAND_MAX_RATIO = 1.35;

export const DEFAULT_DEAL_HUNTER_SAMPLE_LINKS = [
  {
    platform: 'SHOPEE' as DealPlatform,
    label: 'Sony WH-CH720N ANC (Shopee)',
    url: 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610',
  },
  {
    platform: 'TIKTOK' as DealPlatform,
    label: 'Anker MagGo Qi2 10000mAh (TikTok)',
    url: 'https://shop.tiktok.com/view/product/1729502938475610293',
  },
  {
    platform: 'SHOPEE' as DealPlatform,
    label: 'Logitech MX Anywhere 3S (Shopee)',
    url: 'https://shopee.vn/Logitech-MX-Anywhere-3S-Silent-Wireless-Mouse-i.55192837.23192837465',
  },
];

// ============================================================================
// 1. Idempotent Schema & Default Seed Helper (for Unit Tests & Cold Isolates)
// ============================================================================

const dealHunterReadyDbs = new WeakSet<object>();

export async function ensureDealHunterSchema(db: D1Database): Promise<void> {
  const key = db as unknown as object;
  if (dealHunterReadyDbs.has(key)) return;

  const stmts = [
    db.prepare(`CREATE TABLE IF NOT EXISTS deal_hunter_providers (
      provider_id TEXT PRIMARY KEY CHECK (provider_id IN ('D1_CATALOG', 'ACCESSTRADE', 'SHOPEE_OPENAPI', 'TIKTOK_PARTNER')),
      enabled INTEGER NOT NULL DEFAULT 0,
      encrypted_credentials_json TEXT NOT NULL DEFAULT '',
      commission_default_pct REAL NOT NULL DEFAULT 8.0,
      auto_settle_postback INTEGER NOT NULL DEFAULT 0,
      last_health_status TEXT DEFAULT 'NOT_CONFIGURED',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS seller_deal_hunter_configs (
      seller_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 0,
      approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
      approved_by TEXT DEFAULT NULL,
      approved_at TEXT DEFAULT NULL,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      lock_reason TEXT DEFAULT NULL,
      credential_mode TEXT NOT NULL DEFAULT 'PLATFORM_POOL' CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
      encrypted_credentials_json TEXT NOT NULL DEFAULT '',
      mech_internal_shop_match INTEGER NOT NULL DEFAULT 1,
      mech_cross_platform_compare INTEGER NOT NULL DEFAULT 1,
      mech_core_cashback INTEGER NOT NULL DEFAULT 1,
      mech_hidden_vouchers INTEGER NOT NULL DEFAULT 1,
      mech_video_live_deals INTEGER NOT NULL DEFAULT 1,
      admin_override_json TEXT NOT NULL DEFAULT '{}',
      custom_split_json TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS deal_hunter_curated_offers (
      id TEXT PRIMARY KEY,
      scope_seller_id TEXT DEFAULT NULL,
      platform TEXT NOT NULL CHECK (platform IN ('SHOPEE', 'TIKTOK')),
      external_shop_id TEXT NOT NULL DEFAULT '',
      external_item_id TEXT NOT NULL DEFAULT '',
      normalized_keywords TEXT NOT NULL,
      title TEXT NOT NULL,
      image_url TEXT NOT NULL DEFAULT '',
      listed_price_vnd INTEGER NOT NULL,
      original_price_vnd INTEGER NOT NULL DEFAULT 0,
      shop_name TEXT NOT NULL DEFAULT '',
      is_mall INTEGER NOT NULL DEFAULT 0,
      rating_star REAL NOT NULL DEFAULT 4.9,
      sold_count INTEGER NOT NULL DEFAULT 0,
      commission_pct REAL NOT NULL DEFAULT 8.0,
      target_url TEXT NOT NULL,
      video_live_deal_url TEXT NOT NULL DEFAULT '',
      video_live_discount_vnd INTEGER NOT NULL DEFAULT 0,
      linked_internal_product_id TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS deal_hunter_vouchers (
      id TEXT PRIMARY KEY,
      scope_seller_id TEXT DEFAULT NULL,
      platform TEXT NOT NULL CHECK (platform IN ('SHOPEE', 'TIKTOK', 'ALL')),
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      category_keyword TEXT NOT NULL DEFAULT '',
      external_shop_id TEXT NOT NULL DEFAULT '',
      discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED')),
      discount_value INTEGER NOT NULL,
      max_discount_vnd INTEGER NOT NULL DEFAULT 50000,
      min_order_vnd INTEGER NOT NULL DEFAULT 0,
      valid_until TEXT DEFAULT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS deal_hunter_clicks (
      click_code TEXT PRIMARY KEY,
      buyer_member_id TEXT DEFAULT NULL,
      context_seller_id TEXT DEFAULT NULL,
      source_surface TEXT NOT NULL CHECK (source_surface IN ('MALL_PAGE', 'SELLER_TAB')),
      input_platform TEXT NOT NULL CHECK (input_platform IN ('SHOPEE', 'TIKTOK')),
      input_url TEXT NOT NULL,
      external_item_id TEXT NOT NULL DEFAULT '',
      target_platform TEXT NOT NULL,
      credential_mode TEXT NOT NULL CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
      listed_price_vnd INTEGER NOT NULL DEFAULT 0,
      estimated_cashback_core INTEGER NOT NULL DEFAULT 0,
      snapshot_split_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS deal_hunter_conversions (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      external_order_id TEXT NOT NULL,
      click_code TEXT DEFAULT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      context_seller_id TEXT DEFAULT NULL,
      credential_mode TEXT NOT NULL DEFAULT 'PLATFORM_POOL' CHECK (credential_mode IN ('PLATFORM_POOL', 'SELLER_CUSTOM')),
      order_amount_vnd INTEGER NOT NULL DEFAULT 0,
      gross_commission_vnd INTEGER NOT NULL DEFAULT 0,
      platform_share_core INTEGER NOT NULL DEFAULT 0,
      seller_commission_core INTEGER NOT NULL DEFAULT 0,
      buyer_cashback_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      reject_reason TEXT DEFAULT NULL,
      settled_by TEXT DEFAULT NULL,
      settled_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider, external_order_id)
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_seller_cfg_status ON seller_deal_hunter_configs(approval_status, admin_locked, enabled, updated_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_offers_lookup ON deal_hunter_curated_offers(is_active, platform, external_item_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_offers_scope ON deal_hunter_curated_offers(scope_seller_id, is_active, updated_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_offers_active_scope_price ON deal_hunter_curated_offers(is_active, scope_seller_id, listed_price_vnd ASC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_vouchers_lookup ON deal_hunter_vouchers(is_active, platform, scope_seller_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_vouchers_active_scope_discount ON deal_hunter_vouchers(is_active, scope_seller_id, discount_value DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_clicks_buyer ON deal_hunter_clicks(buyer_member_id, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_clicks_seller ON deal_hunter_clicks(context_seller_id, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_clicks_created ON deal_hunter_clicks(created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_conv_status ON deal_hunter_conversions(status, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_conv_created ON deal_hunter_conversions(created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_conv_buyer ON deal_hunter_conversions(buyer_member_id, status, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_conv_buyer_created ON deal_hunter_conversions(buyer_member_id, created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_dh_conv_seller ON deal_hunter_conversions(context_seller_id, status, created_at DESC)'),
    db.prepare(`CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )`),
    db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
      ('deal_hunter_master_enabled', 'true', datetime('now')),
      ('deal_hunter_public_page_enabled', 'true', datetime('now')),
      ('deal_hunter_require_seller_approval', 'true', datetime('now')),
      ('deal_hunter_allow_seller_custom_keys', 'true', datetime('now')),
      ('deal_hunter_allow_cross_mall_in_subshop', 'false', datetime('now')),
      ('deal_hunter_mech_internal_shop_match', 'true', datetime('now')),
      ('deal_hunter_mech_cross_platform_compare', 'true', datetime('now')),
      ('deal_hunter_mech_core_cashback', 'true', datetime('now')),
      ('deal_hunter_mech_hidden_vouchers', 'true', datetime('now')),
      ('deal_hunter_mech_video_live_deals', 'true', datetime('now')),
      ('deal_hunter_split_json', '{"platform":30,"seller":20,"buyer_cashback":50}', datetime('now'))`),
    db.prepare(`INSERT OR IGNORE INTO deal_hunter_providers (provider_id, enabled, encrypted_credentials_json, commission_default_pct, auto_settle_postback, last_health_status, updated_at) VALUES
      ('D1_CATALOG', 1, '', 8.0, 0, 'ACTIVE_D1_VAULT', datetime('now')),
      ('ACCESSTRADE', 0, '', 7.5, 0, 'NOT_CONFIGURED', datetime('now')),
      ('SHOPEE_OPENAPI', 0, '', 8.5, 0, 'NOT_CONFIGURED', datetime('now')),
      ('TIKTOK_PARTNER', 0, '', 9.0, 0, 'NOT_CONFIGURED', datetime('now'))`),
  ];

  await db.batch(stmts);

  // Seed default curated offers & vouchers once on fresh test/cold databases
  const seedFlag = await db
    .prepare("SELECT value FROM system_settings WHERE key = 'deal_hunter_seed_v1_done' LIMIT 1")
    .first<{ value?: string }>();
  if (!seedFlag) {
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO deal_hunter_curated_offers (
        id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
        title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
        rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
        video_live_discount_vnd, linked_internal_product_id, is_active, created_at, updated_at
      ) VALUES
        ('dho_seed_sony_shopee', NULL, 'SHOPEE', '88201921', '24918273610', 'sony wh ch720n wireless anc headphones bluetooth', 'Sony WH-CH720N Wireless ANC Headphones (Official Mall)', '/package-placeholder.svg', 2190000, 2990000, 'Sony Official Mall', 1, 4.9, 4820, 8.0, 'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610', 'https://sv.shopee.vn/share-video/sony-wh-ch720n-live-deal-24918273610', 120000, NULL, 1, datetime('now'), datetime('now')),
        ('dho_seed_sony_tiktok', NULL, 'TIKTOK', '7495820192', '1729481928374651920', 'sony wh ch720n wireless anc headphones bluetooth', 'Sony WH-CH720N Wireless ANC Headphones - TikTok Mall', '/package-placeholder.svg', 2050000, 2990000, 'Sony Audio Official', 1, 4.9, 6150, 9.0, 'https://shop.tiktok.com/view/product/1729481928374651920', 'https://www.tiktok.com/@sonyaudio.official/video/7391827364519283985', 150000, NULL, 1, datetime('now'), datetime('now')),
        ('dho_seed_anker_shopee', NULL, 'SHOPEE', '31928471', '25819203847', 'anker maggo qi2 10000mah magnetic wireless power bank a1654', 'Anker MagGo Qi2 10000mAh Magnetic Power Bank A1654', '/package-placeholder.svg', 1150000, 1590000, 'Anker Flagship Mall', 1, 4.9, 9340, 8.5, 'https://shopee.vn/Anker-MagGo-Qi2-10000mAh-Magnetic-Power-Bank-A1654-i.31928471.25819203847', 'https://sv.shopee.vn/share-video/anker-maggo-qi2-a1654-25819203847', 80000, NULL, 1, datetime('now'), datetime('now')),
        ('dho_seed_anker_tiktok', NULL, 'TIKTOK', '7491029384', '1729502938475610293', 'anker maggo qi2 10000mah magnetic wireless power bank a1654', 'Anker MagGo Qi2 10000mAh Magnetic Power Bank A1654', '/package-placeholder.svg', 1260000, 1590000, 'Anker Official Store', 1, 4.8, 5120, 9.0, 'https://shop.tiktok.com/view/product/1729502938475610293', 'https://www.tiktok.com/@anker.official/video/7395029384756102931', 90000, NULL, 1, datetime('now'), datetime('now')),
        ('dho_seed_logitech_shopee', NULL, 'SHOPEE', '55192837', '23192837465', 'logitech mx anywhere 3s silent wireless bluetooth mouse', 'Logitech MX Anywhere 3S Silent Wireless Mouse', '/package-placeholder.svg', 1490000, 1990000, 'Logitech Official Shop', 1, 5.0, 7290, 8.0, 'https://shopee.vn/Logitech-MX-Anywhere-3S-Silent-Wireless-Mouse-i.55192837.23192837465', 'https://sv.shopee.vn/share-video/logitech-mx-anywhere-3s-23192837465', 100000, NULL, 1, datetime('now'), datetime('now')),
        ('dho_seed_logitech_tiktok', NULL, 'TIKTOK', '7493847561', '1729618273645519283', 'logitech mx anywhere 3s silent wireless bluetooth mouse', 'Logitech MX Anywhere 3S Silent Wireless Mouse', '/package-placeholder.svg', 1390000, 1990000, 'Logitech Official Mall', 1, 4.9, 4410, 9.0, 'https://shop.tiktok.com/view/product/1729618273645519283', 'https://www.tiktok.com/@logitech.official/video/7396182736455192830', 110000, NULL, 1, datetime('now'), datetime('now'))`),
      db.prepare(`INSERT OR IGNORE INTO deal_hunter_vouchers (
        id, scope_seller_id, platform, code, title, category_keyword, external_shop_id,
        discount_type, discount_value, max_discount_vnd, min_order_vnd, valid_until, is_active, created_at
      ) VALUES
        ('dhv_seed_shopee_mall12', NULL, 'SHOPEE', 'SPMALL12', 'SHOPEE MALL 12% OFF (MAX 100K)', '', '', 'PERCENT', 12, 100000, 500000, NULL, 1, datetime('now')),
        ('dhv_seed_shopee_video50', NULL, 'SHOPEE', 'SPVIDEO50K', 'SHOPEE VIDEO 50K EXTRA', '', '', 'FIXED', 50000, 50000, 300000, NULL, 1, datetime('now')),
        ('dhv_seed_tiktok_live15', NULL, 'TIKTOK', 'TTLIVE15', 'TIKTOK LIVE 15% OFF (MAX 120K)', '', '', 'PERCENT', 15, 120000, 500000, NULL, 1, datetime('now')),
        ('dhv_seed_tiktok_shop60', NULL, 'TIKTOK', 'TTSHOP60K', 'TIKTOK SHOPMALL 60K OFF', '', '', 'FIXED', 60000, 60000, 400000, NULL, 1, datetime('now'))`),
      db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('deal_hunter_seed_v1_done', 'true', datetime('now'))`),
    ]);
  }

  dealHunterReadyDbs.add(key);
}

// ============================================================================
// 2. Encryption & Credential Masking Helpers (Zero Raw Secret Leak)
// ============================================================================

export async function encryptCredentialsMap(
  credentials: Record<string, unknown>,
  secretKey?: string
): Promise<string> {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(credentials || {})) {
    if (typeof v === 'string' && v.trim()) {
      cleaned[k.trim()] = v.trim();
    }
  }
  if (Object.keys(cleaned).length === 0) {
    return '';
  }
  return encryptGatewaySecret(JSON.stringify(cleaned), secretKey);
}

export async function decryptCredentialsMap(
  cipherText: string | null | undefined,
  secretKey?: string
): Promise<Record<string, string>> {
  const raw = String(cipherText || '').trim();
  if (!raw) return {};
  const jsonStr = await decryptGatewaySecret(raw, secretKey);
  const parsed = JSON.parse(jsonStr);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DealHunterError('CORRUPT_CREDENTIALS', 'Encrypted credentials payload is corrupted.', 500);
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
}

export function maskSingleSecretValue(val: string): string {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `${clean.slice(0, 3)}••••••${clean.slice(-2)}`;
}

export async function buildMaskedCredentialsSummary(
  cipherText: string | null | undefined,
  secretKey?: string
): Promise<{ has_credentials: boolean; configured_fields: string[]; masked_fields: Record<string, string> }> {
  const raw = String(cipherText || '').trim();
  if (!raw) {
    return { has_credentials: false, configured_fields: [], masked_fields: {} };
  }
  if (!secretKey || String(secretKey).trim().length < 16) {
    return {
      has_credentials: true,
      configured_fields: ['encrypted_vault'],
      masked_fields: { encrypted_vault: '••••••••' },
    };
  }
  try {
    const map = await decryptCredentialsMap(raw, secretKey);
    const configuredFields = Object.keys(map);
    const masked: Record<string, string> = {};
    for (const k of configuredFields) {
      masked[k] = maskSingleSecretValue(map[k]);
    }
    return {
      has_credentials: configuredFields.length > 0,
      configured_fields: configuredFields,
      masked_fields: masked,
    };
  } catch {
    return {
      has_credentials: true,
      configured_fields: ['encrypted_vault'],
      masked_fields: { encrypted_vault: '••••••••' },
    };
  }
}

// ============================================================================
// 3. Strict Anti-SSRF URL Extraction, Redirect Unshortening & Keyword Parser
// ============================================================================

const PROMO_STOPWORDS = new Set<string>([
  'shopee', 'tiktok', 'shop', 'mall', 'official', 'store', 'vn', 'vietnam',
  'chinh', 'hang', 'gia', 're', 'soc', 'giam', 'sale', 'flash', 'freeship',
  'xtra', 'voucher', 'deal', 'hot', 'moi', 'nhat', 'mua', 'ngay', 'tai',
  'link', 'san', 'pham', 'combo', 'tang', 'kem', 'bao', 'hanh', 'thang',
  'nam', 'fullbox', 'new', '100', 'authentic', 'flagship', 'uy', 'tin',
  'cao', 'cap', 'sieu', 'tot', 'nhanh', 'free', 'shipping', 'extra', 'live',
  'video', 'view', 'product', 'share', 'https', 'http', 'www', 'com',
]);

export function normalizeDealKeywords(text: string): string[] {
  const ascii = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0110\u0111]/g, 'd')
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (!ascii) return [];
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const tok of ascii.split(/\s+/)) {
    if (tok.length < 2) continue;
    if (/^\d{7,}$/.test(tok)) continue; // skip raw numeric item/shop IDs
    if (PROMO_STOPWORDS.has(tok)) continue;
    if (!seen.has(tok)) {
      seen.add(tok);
      tokens.push(tok);
    }
  }
  return tokens.slice(0, 16);
}

function isIpLiteralHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return true;
  if (h.startsWith('[') || h.endsWith(']') || h.includes(':')) return true; // IPv6 literal
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return true; // dotted IPv4
  if (/^(?:0x[0-9a-f]+|\d+)$/i.test(h)) return true; // integer/hex IPv4
  return false;
}

export function validateDealHunterInputUrl(rawUrlStr: string): { url: URL; platform: DealPlatform } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrlStr);
  } catch {
    throw new DealHunterError('INVALID_URL_FORMAT', 'Invalid URL format.', 400);
  }

  if (parsed.protocol !== 'https:') {
    throw new DealHunterError(
      'SSRF_NON_HTTPS_BLOCKED',
      'Only secure https:// links from Shopee or TikTok Shop are accepted.',
      400
    );
  }

  if (parsed.username || parsed.password) {
    throw new DealHunterError(
      'SSRF_CREDENTIALS_BLOCKED',
      'URL must not contain embedded user credentials.',
      400
    );
  }

  if (parsed.port && parsed.port !== '443') {
    throw new DealHunterError(
      'SSRF_CUSTOM_PORT_BLOCKED',
      'URL must not specify a custom network port.',
      400
    );
  }

  const rawHost = parsed.hostname.toLowerCase();
  if (!rawHost || rawHost.endsWith('.') || isIpLiteralHost(rawHost)) {
    throw new DealHunterError(
      'SSRF_IP_OR_HOST_BLOCKED',
      'Direct IP addresses and internal hostnames are rejected.',
      400
    );
  }

  if (ALLOWED_SHOPEE_HOSTS.has(rawHost)) {
    return { url: parsed, platform: 'SHOPEE' };
  }
  if (ALLOWED_TIKTOK_HOSTS.has(rawHost)) {
    return { url: parsed, platform: 'TIKTOK' };
  }

  throw new DealHunterError(
    'UNSUPPORTED_PLATFORM_DOMAIN',
    `Domain "${rawHost}" is not on the official Shopee / TikTok Shop allowlist.`,
    400
  );
}

export function validateSafeDealImageUrl(rawImageUrl: string | undefined | null): string {
  const clean = String(rawImageUrl || '').trim();
  if (!clean) return '/package-placeholder.svg';
  if (clean.startsWith('/') && !clean.startsWith('//') && !clean.includes('\\')) {
    return clean.slice(0, 500);
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new DealHunterError('INVALID_IMAGE_URL', 'Invalid product image URL.', 400);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || isIpLiteralHost(parsed.hostname)) {
    throw new DealHunterError('UNSAFE_IMAGE_URL', 'External product images must use a valid https:// URL.', 400);
  }
  return parsed.toString().slice(0, 500);
}

function sanitizeDealImageUrlOrFallback(rawImageUrl: unknown): string {
  try {
    return validateSafeDealImageUrl(typeof rawImageUrl === 'string' ? rawImageUrl : '');
  } catch {
    return '/package-placeholder.svg';
  }
}

function toSafeNonNegInt(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

export function validateSafeOutboundDealUrl(
  rawUrlStr: string,
  opts?: { requireCanonicalProductHost?: boolean; allowShopeeVideo?: boolean }
): string {
  const clean = String(rawUrlStr || '').trim();
  if (!clean) return '';
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new DealHunterError('INVALID_OUTBOUND_URL', 'Destination link must be a valid https:// URL.', 400);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    throw new DealHunterError('UNSAFE_OUTBOUND_URL', 'Destination link violates HTTPS security policy.', 400);
  }
  const host = parsed.hostname.toLowerCase();
  if (host.endsWith('.') || isIpLiteralHost(host) || !ALLOWED_OUTBOUND_AFFILIATE_HOSTS.has(host)) {
    throw new DealHunterError(
      'UNALLOWED_OUTBOUND_DOMAIN',
      `Destination domain "${host}" does not belong to the official Shopee / TikTok / AccessTrade ecosystem.`,
      400
    );
  }
  if (opts?.requireCanonicalProductHost) {
    const allowedCanonical =
      ALLOWED_PLATFORM_POOL_PRODUCT_HOSTS.has(host) ||
      (Boolean(opts?.allowShopeeVideo) && host === 'sv.shopee.vn');
    if (!allowedCanonical) {
      throw new DealHunterError(
        'SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL',
        'Platform Pool mode (PLATFORM_POOL) only accepts canonical shopee.vn / tiktok.com product links (no shortlinks or third-party affiliate links).',
        400
      );
    }
  }
  return parsed.toString();
}

export function extractFirstUrlFromText(inputText: string): { rawUrl: string; surroundingText: string } {
  const raw = String(inputText || '').trim();
  if (!raw) {
    throw new DealHunterError('EMPTY_INPUT', 'Please paste a Shopee or TikTok Shop product link.', 400);
  }
  if (raw.length > 2500) {
    throw new DealHunterError('INPUT_TOO_LONG', 'Pasted input exceeds the 2,500-character limit.', 400);
  }
  const match = raw.match(/https?:\/\/[^\s<>"')\]}]+/i);
  if (!match) {
    throw new DealHunterError(
      'NO_URL_FOUND',
      'No https:// link was found in your pasted input.',
      400
    );
  }
  const cleanedUrl = match[0].replace(/[.,!?;:)\]}]+$/, '');
  const surroundingText = raw.replace(match[0], ' ').trim();
  return { rawUrl: cleanedUrl, surroundingText };
}

function parseShopeeAndTikTokIdentifiers(
  url: URL,
  platform: DealPlatform,
  surroundingText: string
): { external_shop_id: string; external_item_id: string; extracted_keywords: string[] } {
  let shopId = '';
  let itemId = '';
  let slugSource = '';

  const decodedPath = (() => {
    try {
      return decodeURIComponent(url.pathname);
    } catch {
      return url.pathname;
    }
  })();

  if (platform === 'SHOPEE') {
    // Pattern 1: /Product-Name-Slug-i.<shopId>.<itemId>
    const mSlug = decodedPath.match(/\/([^/]+?)-i\.(\d+)\.(\d+)(?:\/|$)/i);
    if (mSlug) {
      slugSource = mSlug[1];
      shopId = mSlug[2];
      itemId = mSlug[3];
    }
    // Pattern 2: /product/<shopId>/<itemId> or /opaanlp/<shopId>/<itemId>
    if (!itemId) {
      const mProd = decodedPath.match(/\/(?:product|opaanlp|universal-link\/product)\/(\d+)\/(\d+)(?:\/|$)/i);
      if (mProd) {
        shopId = mProd[1];
        itemId = mProd[2];
      }
    }
    // Pattern 3: /share-video/<slug>-<itemId>
    if (!itemId) {
      const mVid = decodedPath.match(/\/share-video\/([^/]+?)(?:-(\d{8,}))?(?:\/|$)/i);
      if (mVid) {
        slugSource = mVid[1];
        if (mVid[2]) itemId = mVid[2];
      }
    }
    if (!shopId) shopId = String(url.searchParams.get('shopid') || url.searchParams.get('shop_id') || '').replace(/\D/g, '');
    if (!itemId) itemId = String(url.searchParams.get('itemid') || url.searchParams.get('item_id') || '').replace(/\D/g, '');
    if (!slugSource) {
      // Skip pure-numeric path segments (e.g. /product/<shopId>/<itemId>) so fallback titles never become raw IDs like "123456"
      slugSource = decodedPath
        .replace(/\/i\.\d+\.\d+/g, ' ')
        .split('/')
        .map((seg) => seg.trim())
        .filter((seg) => seg.length > 0 && !/^\d+$/.test(seg))
        .join(' ');
    }
  } else {
    // TikTok patterns: /view/product/<itemId>, /@handle/product/<itemId>, /product/<itemId>, /@handle/video/<id>
    const mTtProd = decodedPath.match(/\/(?:view\/product|product)\/(\d{8,})(?:\/|$)/i);
    if (mTtProd) {
      itemId = mTtProd[1];
    }
    if (!itemId) {
      const mTtVid = decodedPath.match(/\/@([^/]+)\/(?:product|video)\/(\d{8,})(?:\/|$)/i);
      if (mTtVid) {
        slugSource = mTtVid[1];
        itemId = mTtVid[2];
      }
    }
    if (!itemId) {
      itemId = String(url.searchParams.get('product_id') || url.searchParams.get('item_id') || '').replace(/\D/g, '');
    }
    if (!shopId) {
      shopId = String(url.searchParams.get('shop_id') || url.searchParams.get('seller_id') || '').replace(/\D/g, '');
    }
    if (!slugSource) {
      slugSource = decodedPath
        .split('/')
        .map((seg) => seg.trim())
        .filter((seg) => seg.length > 0 && !/^\d+$/.test(seg))
        .join(' ');
    }
  }

  const urlTokens = ALLOWED_SHORTENER_HOSTS.has(url.hostname.toLowerCase())
    ? []
    : normalizeDealKeywords(slugSource);
  const textTokens = normalizeDealKeywords(surroundingText);
  const combined: string[] = [];
  const seen = new Set<string>();
  for (const tok of [...urlTokens, ...textTokens]) {
    if (!seen.has(tok)) {
      seen.add(tok);
      combined.push(tok);
    }
  }

  return {
    external_shop_id: shopId.slice(0, 40),
    external_item_id: itemId.slice(0, 40),
    extracted_keywords: combined.slice(0, 16),
  };
}

export async function extractAndResolvePlatformUrl(
  inputText: string,
  fetchImpl: typeof fetch = fetch
): Promise<ResolvedPlatformUrl> {
  const { rawUrl, surroundingText } = extractFirstUrlFromText(inputText);
  const initialCheck = validateDealHunterInputUrl(rawUrl);

  let currentUrl = initialCheck.url;
  let currentPlatform = initialCheck.platform;
  let hops = 0;

  const shouldFollowShortener =
    ALLOWED_SHORTENER_HOSTS.has(currentUrl.hostname.toLowerCase()) ||
    currentUrl.pathname.startsWith('/universal-link');

  if (shouldFollowShortener) {
    for (let hop = 0; hop < 3; hop++) {
      let res: Response;
      try {
        res = await fetchImpl(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: AbortSignal.timeout(4000),
          headers: {
            'User-Agent': 'UniversalMallDealHunter/1.0',
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          },
        });
      } catch (err: any) {
        if (err instanceof DealHunterError) throw err;
        // Network timeout on valid shortener host falls back safely to validated URL
        break;
      }

      // Always drain/cancel response stream to avoid Cloudflare workerd stream backpressure
      try {
        await res.body?.cancel?.();
      } catch {}

      if (res.status >= 300 && res.status < 400) {
        const locationHeader = String(res.headers.get('Location') || res.headers.get('location') || '').trim();
        if (!locationHeader) break;

        let candidateUrlStr: string;
        try {
          candidateUrlStr = new URL(locationHeader, currentUrl.toString()).toString();
        } catch {
          throw new DealHunterError('SSRF_INVALID_REDIRECT_URL', 'Shortlink redirect destination is invalid.', 400);
        }

        // CRITICAL P0 ANTI-SSRF: Re-validate EVERY redirect hop against the exact HTTPS host allowlist!
        const nextCheck = validateDealHunterInputUrl(candidateUrlStr);
        currentUrl = nextCheck.url;
        currentPlatform = nextCheck.platform;
        hops += 1;

        if (
          !ALLOWED_SHORTENER_HOSTS.has(currentUrl.hostname.toLowerCase()) &&
          !currentUrl.pathname.startsWith('/universal-link')
        ) {
          break;
        }
      } else {
        break;
      }
    }
  }

  const ids = parseShopeeAndTikTokIdentifiers(currentUrl, currentPlatform, surroundingText);

  return {
    platform: currentPlatform,
    input_url: initialCheck.url.toString(),
    resolved_url: currentUrl.toString(),
    redirect_hops: hops,
    external_shop_id: ids.external_shop_id,
    external_item_id: ids.external_item_id,
    extracted_keywords: ids.extracted_keywords,
    normalized_query: ids.extracted_keywords.join(' '),
  };
}

// ============================================================================
// 4. Fail-Closed Global Policy, Sub-Shop Config & 5-Mechanism Switchboard
// ============================================================================

function parseStrictFlag(raw: string | undefined, defaultVal: boolean): { ok: boolean; value: boolean } {
  if (raw === undefined) return { ok: true, value: defaultVal };
  const clean = String(raw).trim().toLowerCase();
  if (clean === 'true' || clean === '1') return { ok: true, value: true };
  if (clean === 'false' || clean === '0') return { ok: true, value: false };
  return { ok: false, value: false };
}

export function parseDealHunterSplitJson(raw: string | null | undefined, fallback?: DealHunterSplitPct): DealHunterSplitPct {
  const def: DealHunterSplitPct = fallback || { platform: 30, seller: 20, buyer_cashback: 50 };
  const clean = String(raw || '').trim();
  if (!clean) return { ...def };
  try {
    const p = JSON.parse(clean);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return { ...def };
    const platform = Math.max(0, Math.min(100, Math.round(Number(p.platform ?? def.platform))));
    const seller = Math.max(0, Math.min(100, Math.round(Number(p.seller ?? def.seller))));
    const buyer_cashback = Math.max(0, Math.min(100, Math.round(Number(p.buyer_cashback ?? def.buyer_cashback))));
    if (!Number.isFinite(platform) || !Number.isFinite(seller) || !Number.isFinite(buyer_cashback)) {
      return { ...def };
    }
    if (platform + seller + buyer_cashback > 100) {
      return { ...def };
    }
    return { platform, seller, buyer_cashback };
  } catch {
    return { ...def };
  }
}

/**
 * Direct uncached read of `system_settings` for Deal Hunter kill-switches & 5 mechanisms.
 * Never swallows D1 read failures (KNOWN_ISSUES §1.A.5: fail-closed 503 on READ_ERROR,
 * fail-closed master_enabled=false on CORRUPT_DATA).
 */
export async function getDealHunterGlobalPolicy(db: D1Database): Promise<DealHunterGlobalPolicy> {
  await ensureDealHunterSchema(db);
  let rows: Array<{ key: string; value: string }> = [];
  try {
    const res = await db
      .prepare("SELECT key, value FROM system_settings WHERE key LIKE 'deal_hunter_%'")
      .all<{ key: string; value: string }>();
    rows = res.results || [];
  } catch (err: any) {
    throw new DealHunterError(
      'SETTINGS_READ_ERROR',
      `Failed to read Deal Hunter toggle configuration from D1 (Fail-Closed): ${String(err?.message || err)}`,
      503
    );
  }

  const map = new Map<string, string>();
  for (const r of rows) {
    if (r && typeof r.key === 'string') {
      map.set(r.key, String(r.value ?? ''));
    }
  }

  const master = parseStrictFlag(map.get('deal_hunter_master_enabled'), true);
  const pubPage = parseStrictFlag(map.get('deal_hunter_public_page_enabled'), true);
  const reqApproval = parseStrictFlag(map.get('deal_hunter_require_seller_approval'), true);
  const allowCustom = parseStrictFlag(map.get('deal_hunter_allow_seller_custom_keys'), true);
  const allowCrossMall = parseStrictFlag(map.get('deal_hunter_allow_cross_mall_in_subshop'), false);

  const mInternal = parseStrictFlag(map.get('deal_hunter_mech_internal_shop_match'), true);
  const mCross = parseStrictFlag(map.get('deal_hunter_mech_cross_platform_compare'), true);
  const mCashback = parseStrictFlag(map.get('deal_hunter_mech_core_cashback'), true);
  const mVouchers = parseStrictFlag(map.get('deal_hunter_mech_hidden_vouchers'), true);
  const mVideo = parseStrictFlag(map.get('deal_hunter_mech_video_live_deals'), true);
  const walletGate = await readPlatformWalletEnabledStrict(db);
  const platformWalletEnabled = walletGate.enabled;

  // If master kill-switch value is corrupted in DB, fail-closed immediately
  const masterEnabled = master.ok ? master.value : false;

  return {
    master_enabled: masterEnabled,
    public_page_enabled: masterEnabled && (pubPage.ok ? pubPage.value : false),
    platform_wallet_enabled: platformWalletEnabled,
    require_seller_approval: reqApproval.ok ? reqApproval.value : true,
    allow_seller_custom_keys: allowCustom.ok ? allowCustom.value : false,
    allow_cross_mall_in_subshop: allowCrossMall.ok ? allowCrossMall.value : false,
    mechanisms: {
      internal_shop_match: masterEnabled && mInternal.value,
      cross_platform_compare: masterEnabled && mCross.value,
      core_cashback: platformWalletEnabled && masterEnabled && mCashback.value,
      hidden_vouchers: masterEnabled && mVouchers.value,
      video_live_deals: masterEnabled && mVideo.value,
    },
    split_pct: parseDealHunterSplitJson(map.get('deal_hunter_split_json')),
  };
}

export function parseAdminMechanismOverrides(rawJson: string | null | undefined): Partial<DealHunterMechanisms> {
  const clean = String(rawJson || '').trim();
  if (!clean || clean === '{}') return {};
  try {
    const parsed = JSON.parse(clean);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<DealHunterMechanisms> = {};
    const keys: Array<keyof DealHunterMechanisms> = [
      'internal_shop_match',
      'cross_platform_compare',
      'core_cashback',
      'hidden_vouchers',
      'video_live_deals',
    ];
    for (const k of keys) {
      const val = typeof parsed[k] === 'boolean' ? parsed[k] : parsed[`mech_${k}`];
      if (typeof val === 'boolean') {
        out[k] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function computeEffectiveSurfaceState(params: {
  policy: DealHunterGlobalPolicy;
  seller: { id: string; name: string; slug: string; status: string } | null;
  sellerConfig: SellerDealHunterConfigRow | null;
  isSubShopSurface: boolean;
}): {
  surface_enabled: boolean;
  disabled_reason: string | null;
  credential_mode: DealCredentialMode;
  effective_mechanisms: DealHunterMechanisms;
  admin_locked_mechanisms: Record<keyof DealHunterMechanisms, boolean>;
  effective_split_pct: DealHunterSplitPct;
} {
  const { policy, seller, sellerConfig, isSubShopSurface } = params;

  if (!policy.master_enabled) {
    return {
      surface_enabled: false,
      disabled_reason: 'MASTER_DISABLED',
      credential_mode: 'PLATFORM_POOL',
      effective_mechanisms: {
        internal_shop_match: false,
        cross_platform_compare: false,
        core_cashback: false,
        hidden_vouchers: false,
        video_live_deals: false,
      },
      admin_locked_mechanisms: {
        internal_shop_match: true,
        cross_platform_compare: true,
        core_cashback: true,
        hidden_vouchers: true,
        video_live_deals: true,
      },
      effective_split_pct: policy.split_pct,
    };
  }

  if (!isSubShopSurface) {
    const enabled = policy.public_page_enabled;
    return {
      surface_enabled: enabled,
      disabled_reason: enabled ? null : 'PUBLIC_PAGE_DISABLED',
      credential_mode: 'PLATFORM_POOL',
      effective_mechanisms: enabled
        ? { ...policy.mechanisms }
        : {
            internal_shop_match: false,
            cross_platform_compare: false,
            core_cashback: false,
            hidden_vouchers: false,
            video_live_deals: false,
          },
      admin_locked_mechanisms: {
        internal_shop_match: !policy.mechanisms.internal_shop_match,
        cross_platform_compare: !policy.mechanisms.cross_platform_compare,
        core_cashback: !policy.mechanisms.core_cashback,
        hidden_vouchers: !policy.mechanisms.hidden_vouchers,
        video_live_deals: !policy.mechanisms.video_live_deals,
      },
      effective_split_pct: policy.split_pct,
    };
  }

  if (!seller || !['ACTIVE', 'TRIAL'].includes(String(seller.status || '').toUpperCase())) {
    return {
      surface_enabled: false,
      disabled_reason: 'SELLER_NOT_ACTIVE',
      credential_mode: 'PLATFORM_POOL',
      effective_mechanisms: {
        internal_shop_match: false,
        cross_platform_compare: false,
        core_cashback: false,
        hidden_vouchers: false,
        video_live_deals: false,
      },
      admin_locked_mechanisms: {
        internal_shop_match: true,
        cross_platform_compare: true,
        core_cashback: true,
        hidden_vouchers: true,
        video_live_deals: true,
      },
      effective_split_pct: policy.split_pct,
    };
  }

  const overrides = parseAdminMechanismOverrides(sellerConfig?.admin_override_json);
  const credentialMode: DealCredentialMode =
    sellerConfig?.credential_mode === 'SELLER_CUSTOM' &&
    policy.allow_seller_custom_keys &&
    Boolean(String(sellerConfig.encrypted_credentials_json || '').trim())
      ? 'SELLER_CUSTOM'
      : 'PLATFORM_POOL';

  const adminLockedMechs: Record<keyof DealHunterMechanisms, boolean> = {
    internal_shop_match: !policy.mechanisms.internal_shop_match || overrides.internal_shop_match === false,
    cross_platform_compare: !policy.mechanisms.cross_platform_compare || overrides.cross_platform_compare === false,
    core_cashback:
      !policy.mechanisms.core_cashback || overrides.core_cashback === false || credentialMode === 'SELLER_CUSTOM',
    hidden_vouchers: !policy.mechanisms.hidden_vouchers || overrides.hidden_vouchers === false,
    video_live_deals: !policy.mechanisms.video_live_deals || overrides.video_live_deals === false,
  };

  let disabledReason: string | null = null;
  if (!sellerConfig || Number(sellerConfig.enabled) !== 1) {
    disabledReason = 'SELLER_DISABLED';
  } else if (Number(sellerConfig.admin_locked) === 1) {
    disabledReason = 'SELLER_ADMIN_LOCKED';
  } else if (policy.require_seller_approval && sellerConfig.approval_status !== 'APPROVED') {
    disabledReason = `SELLER_APPROVAL_${sellerConfig.approval_status}`;
  }

  const surfaceEnabled = disabledReason === null;
  const effectiveSplit = sellerConfig?.custom_split_json
    ? parseDealHunterSplitJson(sellerConfig.custom_split_json, policy.split_pct)
    : policy.split_pct;

  // CRITICAL P0 INVARIANT: SELLER_CUSTOM strictly forces core_cashback = false
  const effectiveMechs: DealHunterMechanisms = surfaceEnabled
    ? {
        internal_shop_match:
          !adminLockedMechs.internal_shop_match &&
          (overrides.internal_shop_match === true || Number(sellerConfig!.mech_internal_shop_match) === 1),
        cross_platform_compare:
          !adminLockedMechs.cross_platform_compare &&
          (overrides.cross_platform_compare === true || Number(sellerConfig!.mech_cross_platform_compare) === 1),
        core_cashback:
          credentialMode !== 'SELLER_CUSTOM' &&
          !adminLockedMechs.core_cashback &&
          (overrides.core_cashback === true || Number(sellerConfig!.mech_core_cashback) === 1),
        hidden_vouchers:
          !adminLockedMechs.hidden_vouchers &&
          (overrides.hidden_vouchers === true || Number(sellerConfig!.mech_hidden_vouchers) === 1),
        video_live_deals:
          !adminLockedMechs.video_live_deals &&
          (overrides.video_live_deals === true || Number(sellerConfig!.mech_video_live_deals) === 1),
      }
    : {
        internal_shop_match: false,
        cross_platform_compare: false,
        core_cashback: false,
        hidden_vouchers: false,
        video_live_deals: false,
      };

  return {
    surface_enabled: surfaceEnabled,
    disabled_reason: disabledReason,
    credential_mode: credentialMode,
    effective_mechanisms: effectiveMechs,
    admin_locked_mechanisms: adminLockedMechs,
    effective_split_pct: effectiveSplit,
  };
}

// ============================================================================
// 5. Four Provider Adapters (D1_CATALOG + ACCESSTRADE + SHOPEE_OPENAPI + TIKTOK_PARTNER)
// ============================================================================

interface RawAdapterCandidate {
  id: string;
  provider: DealProviderId;
  platform: DealPlatform;
  external_shop_id: string;
  external_item_id: string;
  normalized_keywords: string;
  title: string;
  image_url: string;
  listed_price_vnd: number;
  original_price_vnd: number;
  shop_name: string;
  is_mall: boolean;
  rating_star: number;
  sold_count: number;
  commission_pct: number;
  target_url: string;
  video_live_deal_url: string;
  video_live_discount_vnd: number;
  linked_internal_product_id: string | null;
}

const ADAPTER_CACHE_TTL_MS = 15 * 60 * 1000;
const adapterOfferCache = new Map<string, { expiresAt: number; offers: RawAdapterCandidate[] }>();

function readAdapterCache(cacheKey: string): RawAdapterCandidate[] | null {
  const hit = adapterOfferCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    adapterOfferCache.delete(cacheKey);
    return null;
  }
  return hit.offers;
}

function writeAdapterCache(cacheKey: string, offers: RawAdapterCandidate[]): void {
  if (adapterOfferCache.size >= 200) {
    const oldestKey = adapterOfferCache.keys().next().value;
    if (oldestKey) adapterOfferCache.delete(oldestKey);
  }
  adapterOfferCache.set(cacheKey, { expiresAt: Date.now() + ADAPTER_CACHE_TTL_MS, offers });
}

export function buildOutboundAffiliateLink(params: {
  baseTargetUrl: string;
  clickCode: string;
  platform: DealPlatform;
  credentialMode: DealCredentialMode;
  activeCredentials: Record<string, string>;
  trustedProviderOffer?: boolean;
}): string {
  const validatedBase = validateSafeOutboundDealUrl(params.baseTargetUrl, {
    requireCanonicalProductHost: params.credentialMode === 'PLATFORM_POOL' && !params.trustedProviderOffer,
  });
  const { clickCode, platform, activeCredentials } = params;

  // AccessTrade deep-link wrapping when AccessTrade utm_source or campaign_id is configured
  const atUtmSource = String(activeCredentials.utm_source || activeCredentials.accesstrade_utm_source || '').trim();
  const atCampaignId = String(activeCredentials.campaign_id || '').trim();
  if (atUtmSource && atCampaignId) {
    const deep = new URL(`https://fast.accesstrade.com.vn/deep_link/${encodeURIComponent(atCampaignId)}`);
    deep.searchParams.set('url', validatedBase);
    deep.searchParams.set('utm_source', atUtmSource);
    deep.searchParams.set('aff_sid', clickCode);
    return validateSafeOutboundDealUrl(deep.toString());
  }

  const out = new URL(validatedBase);
  if (params.credentialMode === 'PLATFORM_POOL' && !params.trustedProviderOffer) {
    for (const stripKey of ['sub_id', 'aff_sid', 'af_siteid', 'aff_id', 'utm_source', 'utm_medium', 'utm_campaign']) {
      out.searchParams.delete(stripKey);
    }
  }
  out.searchParams.set('sub_id', clickCode);
  if (platform === 'SHOPEE' && activeCredentials.shopee_affiliate_id) {
    out.searchParams.set('af_siteid', activeCredentials.shopee_affiliate_id);
  } else if (platform === 'TIKTOK' && activeCredentials.tiktok_affiliate_id) {
    out.searchParams.set('aff_id', activeCredentials.tiktok_affiliate_id);
  }
  return validateSafeOutboundDealUrl(out.toString());
}

export async function computeTikTokShopOpenApiV2Sign(params: {
  appSecret: string;
  apiPath: string;
  queryParams: Record<string, string>;
  bodyText: string;
}): Promise<string> {
  const sortedKeys = Object.keys(params.queryParams)
    .filter((k) => k !== 'sign' && k !== 'access_token')
    .sort();
  let paramConcat = '';
  for (const k of sortedKeys) {
    paramConcat += `${k}${params.queryParams[k]}`;
  }
  const signBase = `${params.appSecret}${params.apiPath}${paramConcat}${params.bodyText}${params.appSecret}`;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(params.appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signBase));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function fetchD1CatalogOffers(
  db: D1Database,
  contextSellerId: string | null
): Promise<RawAdapterCandidate[]> {
  const res = contextSellerId
    ? await db
        .prepare(
          `SELECT id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
                  title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
                  rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
                  video_live_discount_vnd, linked_internal_product_id
           FROM deal_hunter_curated_offers
           WHERE is_active = 1 AND (scope_seller_id = ? OR scope_seller_id IS NULL)
           ORDER BY CASE WHEN scope_seller_id = ? THEN 0 ELSE 1 END, listed_price_vnd ASC
           LIMIT 200`
        )
        .bind(contextSellerId, contextSellerId)
        .all<DealHunterCuratedOfferRow>()
    : await db
        .prepare(
          `SELECT id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
                  title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
                  rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
                  video_live_discount_vnd, linked_internal_product_id
           FROM deal_hunter_curated_offers
           WHERE is_active = 1 AND scope_seller_id IS NULL
           ORDER BY listed_price_vnd ASC
           LIMIT 200`
        )
        .all<DealHunterCuratedOfferRow>();

  return (res.results || []).map((r) => ({
    id: r.id,
    provider: 'D1_CATALOG',
    platform: r.platform,
    external_shop_id: r.external_shop_id || '',
    external_item_id: r.external_item_id || '',
    normalized_keywords: r.normalized_keywords || '',
    title: r.title,
    image_url: r.image_url || '/package-placeholder.svg',
    listed_price_vnd: Math.max(0, Math.round(Number(r.listed_price_vnd || 0))),
    original_price_vnd: Math.max(0, Math.round(Number(r.original_price_vnd || 0))),
    shop_name: r.shop_name || '',
    is_mall: Number(r.is_mall) === 1,
    rating_star: Number(r.rating_star || 4.9),
    sold_count: Math.max(0, Math.round(Number(r.sold_count || 0))),
    commission_pct: Math.max(0, Number(r.commission_pct || 0)),
    target_url: r.target_url,
    video_live_deal_url: r.video_live_deal_url || '',
    video_live_discount_vnd: Math.max(0, Math.round(Number(r.video_live_discount_vnd || 0))),
    linked_internal_product_id: r.linked_internal_product_id || null,
  }));
}

async function fetchExternalProviderAdapterOffers(params: {
  providerRow: DealHunterProviderRow;
  creds: Record<string, string>;
  resolved: ResolvedPlatformUrl;
  fetchImpl: typeof fetch;
}): Promise<RawAdapterCandidate[]> {
  const { providerRow, creds, resolved, fetchImpl } = params;
  const queryStr = resolved.normalized_query;
  if (!queryStr && !resolved.external_item_id) return [];

  const cacheKey = `${providerRow.provider_id}:${resolved.platform}:${resolved.external_item_id}:${queryStr}`;
  const cached = readAdapterCache(cacheKey);
  if (cached) return cached;

  let offers: RawAdapterCandidate[] = [];
  try {
    if (providerRow.provider_id === 'ACCESSTRADE' && creds.api_key) {
      const endpoint = new URL('https://api.accesstrade.vn/v1/datafeeds');
      if (queryStr) endpoint.searchParams.set('keyword', queryStr);
      endpoint.searchParams.set('limit', '10');
      const res = await fetchImpl(endpoint.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
        headers: { Authorization: `Token ${creds.api_key}`, Accept: 'application/json' },
      });
      if (res.ok) {
        const payload = (await res.json().catch(() => ({}))) as any;
        const list = Array.isArray(payload?.data) ? payload.data : [];
        for (const item of list.slice(0, 10)) {
          const rawUrl = String(item.aff_link || item.url || '').trim();
          if (!rawUrl) continue;
          let safeUrl = '';
          try {
            safeUrl = validateSafeOutboundDealUrl(rawUrl);
          } catch {
            continue;
          }
          const domainStr = safeUrl.toLowerCase();
          const itemPlatform: DealPlatform = domainStr.includes('tiktok') ? 'TIKTOK' : 'SHOPEE';
          const rawDiscountVal = toSafeNonNegInt(item.discount, 0);
          const rawBasePriceVal = toSafeNonNegInt(item.price, 0);
          const effectiveListedVnd = rawDiscountVal > 0 ? rawDiscountVal : rawBasePriceVal;
          offers.push({
            id: `at_${String(item.id || item.sku || crypto.randomUUID()).slice(0, 36)}`,
            provider: 'ACCESSTRADE',
            platform: itemPlatform,
            external_shop_id: String(item.merchant || ''),
            external_item_id: String(item.sku || item.product_id || ''),
            normalized_keywords: normalizeDealKeywords(String(item.name || '')).join(' '),
            title: String(item.name || 'Verified Offer').slice(0, 180),
            image_url: sanitizeDealImageUrlOrFallback(item.image),
            listed_price_vnd: effectiveListedVnd,
            original_price_vnd: Math.max(rawBasePriceVal, effectiveListedVnd),
            shop_name: String(item.merchant || 'AccessTrade Partner'),
            is_mall: true,
            rating_star: 4.9,
            sold_count: 0,
            commission_pct: Number(providerRow.commission_default_pct || 7.5),
            target_url: safeUrl,
            video_live_deal_url: '',
            video_live_discount_vnd: 0,
            linked_internal_product_id: null,
          });
        }
      } else {
        await res.body?.cancel?.().catch(() => {});
      }
    } else if (providerRow.provider_id === 'SHOPEE_OPENAPI' && (creds.app_id || creds.api_key) && (creds.app_secret || creds.api_secret)) {
      const shopeeAppId = creds.app_id || creds.api_key;
      const shopeeSecret = creds.app_secret || creds.api_secret;
      const payloadStr = JSON.stringify({
        query: `{ productOfferV2(keyword: ${JSON.stringify(queryStr || resolved.external_item_id)}, limit: 8) { nodes { itemId productName priceMin imageUrl productLink offerLink shopName commissionRate } } }`,
      });
      const ts = Math.floor(Date.now() / 1000);
      const sigBuf = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(`${shopeeAppId}${ts}${payloadStr}${shopeeSecret}`)
      );
      const sigHex = Array.from(new Uint8Array(sigBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const res = await fetchImpl('https://open-api.affiliate.shopee.vn/graphql', {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `SHA256 Credential=${shopeeAppId}, Timestamp=${ts}, Signature=${sigHex}`,
        },
        body: payloadStr,
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as any;
        const nodes = data?.data?.productOfferV2?.nodes;
        if (Array.isArray(nodes)) {
          for (const n of nodes.slice(0, 8)) {
            let safeUrl = '';
            try {
              safeUrl = validateSafeOutboundDealUrl(String(n.offerLink || n.productLink || ''));
            } catch {
              continue;
            }
            offers.push({
              id: `sp_${String(n.itemId || crypto.randomUUID())}`,
              provider: 'SHOPEE_OPENAPI',
              platform: 'SHOPEE',
              external_shop_id: '',
              external_item_id: String(n.itemId || ''),
              normalized_keywords: normalizeDealKeywords(String(n.productName || '')).join(' '),
              title: String(n.productName || 'Shopee Affiliate Offer').slice(0, 180),
              image_url: sanitizeDealImageUrlOrFallback(n.imageUrl),
              listed_price_vnd: toSafeNonNegInt(n.priceMin, 0),
              original_price_vnd: toSafeNonNegInt(n.priceMin, 0),
              shop_name: String(n.shopName || 'Shopee Store'),
              is_mall: true,
              rating_star: 4.9,
              sold_count: 0,
              commission_pct: Number(n.commissionRate ? Number(n.commissionRate) * 100 : providerRow.commission_default_pct || 8.5),
              target_url: safeUrl,
              video_live_deal_url: '',
              video_live_discount_vnd: 0,
              linked_internal_product_id: null,
            });
          }
        }
      } else {
        await res.body?.cancel?.().catch(() => {});
      }
    } else if (
      providerRow.provider_id === 'TIKTOK_PARTNER' &&
      (creds.app_key || creds.app_id || creds.api_key) &&
      (creds.app_secret || creds.api_secret) &&
      creds.access_token
    ) {
      const tiktokAppKey = String(creds.app_key || creds.app_id || creds.api_key).trim();
      const tiktokAppSecret = String(creds.app_secret || creds.api_secret).trim();
      const tiktokAccessToken = String(creds.access_token).trim();
      const apiPath = '/affiliate_buyer/202405/products/search';
      const tsStr = String(Math.floor(Date.now() / 1000));
      const bodyStr = JSON.stringify({ title_keywords: queryStr || resolved.external_item_id, page_size: 8 });
      const sign = await computeTikTokShopOpenApiV2Sign({
        appSecret: tiktokAppSecret,
        apiPath,
        queryParams: { app_key: tiktokAppKey, timestamp: tsStr },
        bodyText: bodyStr,
      });
      const endpoint = new URL(`https://open-api.tiktokglobalshop.com${apiPath}`);
      endpoint.searchParams.set('app_key', tiktokAppKey);
      endpoint.searchParams.set('timestamp', tsStr);
      endpoint.searchParams.set('sign', sign);
      const res = await fetchImpl(endpoint.toString(), {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
        headers: {
          'Content-Type': 'application/json',
          'x-tts-access-token': tiktokAccessToken,
        },
        body: bodyStr,
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as any;
        const products = data?.data?.products;
        if (Array.isArray(products)) {
          for (const p of products.slice(0, 8)) {
            const pid = String(p.id || '');
            const rawUrl = String(p.product_url || (pid ? `https://shop.tiktok.com/view/product/${pid}` : ''));
            let safeUrl = '';
            try {
              safeUrl = validateSafeOutboundDealUrl(rawUrl);
            } catch {
              continue;
            }
            offers.push({
              id: `tt_${pid || crypto.randomUUID()}`,
              provider: 'TIKTOK_PARTNER',
              platform: 'TIKTOK',
              external_shop_id: String(p.shop_id || ''),
              external_item_id: pid,
              normalized_keywords: normalizeDealKeywords(String(p.title || '')).join(' '),
              title: String(p.title || 'TikTok Shop Offer').slice(0, 180),
              image_url: sanitizeDealImageUrlOrFallback(p.main_image_url),
              listed_price_vnd: toSafeNonNegInt(p.price?.amount ?? p.sale_price, 0),
              original_price_vnd: toSafeNonNegInt(p.original_price?.amount ?? p.price?.amount, 0),
              shop_name: String(p.shop_name || 'TikTok Shop'),
              is_mall: true,
              rating_star: 4.9,
              sold_count: 0,
              commission_pct: Number(providerRow.commission_default_pct || 9.0),
              target_url: safeUrl,
              video_live_deal_url: '',
              video_live_discount_vnd: 0,
              linked_internal_product_id: null,
            });
          }
        }
      } else {
        await res.body?.cancel?.().catch(() => {});
      }
    }
  } catch {
    // External adapter failures degrade gracefully while D1_CATALOG stays online
    offers = [];
  }

  writeAdapterCache(cacheKey, offers);
  return offers;
}

export async function testDealHunterProviderConnection(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string },
  providerId: DealProviderId
): Promise<{ ok: boolean; status_label: string; message: string }> {
  await ensureDealHunterSchema(db);
  const row = await db
    .prepare('SELECT * FROM deal_hunter_providers WHERE provider_id = ? LIMIT 1')
    .bind(providerId)
    .first<DealHunterProviderRow>();
  if (!row) {
    throw new DealHunterError('PROVIDER_NOT_FOUND', `Data provider ${providerId} not found.`, 404);
  }

  let statusLabel = 'READY';
  let message = '';
  let ok = true;

  if (providerId === 'D1_CATALOG') {
    const cnt = await db
      .prepare('SELECT COUNT(*) AS cnt FROM deal_hunter_curated_offers WHERE is_active = 1')
      .first<{ cnt?: number }>();
    statusLabel = `ACTIVE_D1_VAULT (${Number(cnt?.cnt || 0)} offers)`;
    message = `D1 comparison catalog is active (${Number(cnt?.cnt || 0)} products ready).`;
  } else {
    if (!row.encrypted_credentials_json) {
      ok = false;
      statusLabel = 'MISSING_CREDENTIALS';
      message = `Encrypted API credentials are not configured for provider ${providerId}.`;
    } else {
      const creds = await decryptCredentialsMap(row.encrypted_credentials_json, env.MARKETPLACE_CODE_KEY);
      const missing: string[] = [];
      if (providerId === 'ACCESSTRADE') {
        if (!creds.api_key) missing.push('api_key');
      } else if (providerId === 'SHOPEE_OPENAPI') {
        if (!creds.app_id && !creds.api_key) missing.push('app_id');
        if (!creds.app_secret && !creds.api_secret) missing.push('api_secret');
      } else if (providerId === 'TIKTOK_PARTNER') {
        if (!creds.app_key && !creds.app_id && !creds.api_key) missing.push('app_id/app_key');
        if (!creds.access_token && !creds.api_secret) missing.push('api_secret/access_token');
      }
      if (missing.length > 0) {
        ok = false;
        statusLabel = `INCOMPLETE_KEYS (${missing.join(',')})`;
        message = `Missing required credential fields: ${missing.join(', ')}.`;
      } else {
        statusLabel = 'CREDENTIALS_VERIFIED_AES_GCM';
        message = `AES-256-GCM decryption succeeded for ${providerId} (${Object.keys(creds).length} valid fields).`;
      }
    }
  }

  await db
    .prepare('UPDATE deal_hunter_providers SET last_health_status = ?, updated_at = datetime(\'now\') WHERE provider_id = ?')
    .bind(statusLabel, providerId)
    .run();

  return { ok, status_label: statusLabel, message };
}

// ============================================================================
// 6. SKU & Price-Band Guard (45%-135%), Voucher Matcher & Deal Resolver
// ============================================================================

export function isWithinPriceBand(candidatePriceVnd: number, referencePriceVnd: number): boolean {
  if (!Number.isFinite(candidatePriceVnd) || candidatePriceVnd <= 0) return false;
  if (!Number.isFinite(referencePriceVnd) || referencePriceVnd <= 0) return true;
  const minAllowed = Math.floor(referencePriceVnd * PRICE_BAND_MIN_RATIO);
  const maxAllowed = Math.ceil(referencePriceVnd * PRICE_BAND_MAX_RATIO);
  return candidatePriceVnd >= minAllowed && candidatePriceVnd <= maxAllowed;
}

const GENERIC_MODIFIER_TOKENS = new Set<string>([
  'wireless', 'bluetooth', 'magnetic', 'silent', 'genuine', 'original',
  'portable', 'smart', 'digital', 'fast', 'quick', 'charge', 'charging',
  'mini', 'plus', 'ultra', 'edition', 'version', 'global', 'warranty',
  'black', 'white', 'silver', 'blue', 'pink', 'gray', 'grey', 'gold',
]);

function isModelCodeToken(token: string): boolean {
  return token.length >= 2 && /[a-z]/.test(token) && /\d/.test(token);
}

export function computeKeywordMatchScore(queryTokens: string[], candidateText: string): number {
  if (queryTokens.length === 0) return 0;
  const candTokens = new Set(normalizeDealKeywords(candidateText));
  if (candTokens.size === 0) return 0;

  const queryModelTokens = queryTokens.filter(isModelCodeToken);
  const queryCoreTokens = queryTokens.filter((t) => !isModelCodeToken(t) && !GENERIC_MODIFIER_TOKENS.has(t));

  let matchedModelCount = 0;
  let matchedCoreCount = 0;
  let matchedModifierCount = 0;

  for (const qt of queryTokens) {
    if (!candTokens.has(qt)) continue;
    if (isModelCodeToken(qt)) {
      matchedModelCount += 1;
    } else if (GENERIC_MODIFIER_TOKENS.has(qt)) {
      matchedModifierCount += 1;
    } else {
      matchedCoreCount += 1;
    }
  }

  // SKU Guard: When the query carries explicit alphanumeric SKU/model codes (e.g. ch720n, a1654, qi2, 3s),
  // require matching at least 1 model code (unless >= 3 distinct core brand/noun tokens match).
  if (queryModelTokens.length > 0 && matchedModelCount === 0 && matchedCoreCount < 3) {
    return 0;
  }

  if (matchedModelCount >= 1 && (matchedCoreCount >= 1 || queryCoreTokens.length === 0)) {
    return matchedModelCount * 5 + matchedCoreCount * 2 + matchedModifierCount;
  }

  if (queryTokens.length === 1 && (matchedModelCount + matchedCoreCount) === 1) {
    return 2;
  }

  // Generic modifiers alone (e.g. "wireless bluetooth") must NEVER match unrelated products
  if (matchedCoreCount >= 2) {
    return matchedCoreCount * 2 + matchedModifierCount;
  }

  return 0;
}

function computeVoucherDiscountVnd(voucher: DealHunterVoucherRow, listedPriceVnd: number): number {
  if (listedPriceVnd <= 0) return 0;
  if (listedPriceVnd < Number(voucher.min_order_vnd || 0)) return 0;
  if (voucher.valid_until) {
    const expMs = Date.parse(voucher.valid_until);
    if (Number.isFinite(expMs) && expMs < Date.now()) return 0;
  }
  if (voucher.discount_type === 'FIXED') {
    const cap = Number(voucher.max_discount_vnd || 0) > 0
      ? Math.min(Number(voucher.discount_value || 0), Number(voucher.max_discount_vnd))
      : Number(voucher.discount_value || 0);
    return Math.max(0, Math.min(listedPriceVnd, Math.round(cap)));
  }
  const rawPct = Math.floor((listedPriceVnd * Math.max(0, Number(voucher.discount_value || 0))) / 100);
  const maxCap = Number(voucher.max_discount_vnd || 0);
  const capped = maxCap > 0 ? Math.min(rawPct, maxCap) : rawPct;
  return Math.max(0, Math.min(listedPriceVnd, Math.round(capped)));
}

function matchBestVoucherForOffer(params: {
  vouchers: DealHunterVoucherRow[];
  platform: DealPlatform;
  externalShopId: string;
  titleAndKeywords: string;
  listedPriceVnd: number;
}): { code: string | null; discountVnd: number; voucher: DealHunterVoucherRow | null } {
  const { vouchers, platform, externalShopId, titleAndKeywords, listedPriceVnd } = params;
  const normText = normalizeDealKeywords(titleAndKeywords).join(' ');
  let best: DealHunterVoucherRow | null = null;
  let bestDiscount = 0;

  for (const v of vouchers) {
    if (v.platform !== 'ALL' && v.platform !== platform) continue;
    if (v.external_shop_id && v.external_shop_id !== externalShopId) continue;
    if (v.category_keyword) {
      const catKey = normalizeDealKeywords(v.category_keyword).join(' ');
      if (catKey && !normText.includes(catKey)) continue;
    }
    const disc = computeVoucherDiscountVnd(v, listedPriceVnd);
    if (disc > bestDiscount) {
      bestDiscount = disc;
      best = v;
    }
  }
  return {
    code: best ? best.code : null,
    discountVnd: bestDiscount,
    voucher: best,
  };
}

export function computeEstimatedBuyerCashbackCore(params: {
  listedPriceVnd: number;
  commissionPct: number;
  splitPct: DealHunterSplitPct;
  credentialMode: DealCredentialMode;
  coreCashbackEnabled: boolean;
}): number {
  // CRITICAL P0 FINANCIAL INVARIANT: Never promise or mint Core cashback in SELLER_CUSTOM mode
  if (params.credentialMode === 'SELLER_CUSTOM' || !params.coreCashbackEnabled) {
    return 0;
  }
  if (params.listedPriceVnd <= 0 || params.commissionPct <= 0 || params.splitPct.buyer_cashback <= 0) {
    return 0;
  }
  const grossCommissionVnd = Math.floor((params.listedPriceVnd * params.commissionPct) / 100);
  return Math.max(0, Math.floor((grossCommissionVnd * params.splitPct.buyer_cashback) / 100));
}

function generateClickCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `dhc_${Date.now().toString(36)}_${hex}`;
}

export async function resolveDealHunterLink(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  inputText: string;
  sellerSlug?: string | null;
  buyerMemberId?: string | null;
  fetchImpl?: typeof fetch;
}) {
  const { db, env, inputText, buyerMemberId = null, fetchImpl = fetch } = params;
  const sellerSlug = String(params.sellerSlug || '').trim();
  const isSubShopSurface = sellerSlug.length > 0;

  await ensureDealHunterSchema(db);
  const policy = await getDealHunterGlobalPolicy(db);

  let seller: { id: string; name: string; slug: string; status: string } | null = null;
  let sellerConfig: SellerDealHunterConfigRow | null = null;
  if (isSubShopSurface) {
    seller = await db
      .prepare(
        `SELECT id, name, slug, status
         FROM sellers
         WHERE slug = ? AND deleted_at IS NULL AND COALESCE(fraud_banned, 0) = 0
         LIMIT 1`
      )
      .bind(sellerSlug)
      .first<{ id: string; name: string; slug: string; status: string }>();
    if (seller) {
      sellerConfig = await db
        .prepare('SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerDealHunterConfigRow>();
    }
  }

  const surfaceState = computeEffectiveSurfaceState({
    policy,
    seller,
    sellerConfig,
    isSubShopSurface,
  });

  if (!surfaceState.surface_enabled) {
    throw new DealHunterError(
      surfaceState.disabled_reason || 'DEAL_HUNTER_DISABLED',
      'Deal Hunter is currently disabled on this surface.',
      403
    );
  }

  // Always run Anti-SSRF URL validation & redirect unshortening before querying offers
  const resolved = await extractAndResolvePlatformUrl(inputText, fetchImpl);
  const clickCode = generateClickCode();

  // Load enabled providers & active credentials
  const providersRes = await db
    .prepare('SELECT * FROM deal_hunter_providers ORDER BY provider_id ASC')
    .all<DealHunterProviderRow>();
  const providers = providersRes.results || [];
  const d1Provider = providers.find((p) => p.provider_id === 'D1_CATALOG');
  const d1CatalogEnabled = !d1Provider || Number(d1Provider.enabled) === 1;

  let activeOutboundCredentials: Record<string, string> = {};
  if (
    surfaceState.credential_mode === 'SELLER_CUSTOM' &&
    sellerConfig?.encrypted_credentials_json &&
    env.MARKETPLACE_CODE_KEY &&
    env.MARKETPLACE_CODE_KEY.trim().length >= 16
  ) {
    activeOutboundCredentials = await decryptCredentialsMap(
      sellerConfig.encrypted_credentials_json,
      env.MARKETPLACE_CODE_KEY
    ).catch(() => ({}));
  }

  // Gather candidate external offers from enabled adapters
  const allCandidates: RawAdapterCandidate[] = [];
  if (d1CatalogEnabled) {
    const d1Offers = await fetchD1CatalogOffers(db, seller ? seller.id : null);
    allCandidates.push(...d1Offers);
  }

  for (const prov of providers) {
    if (prov.provider_id === 'D1_CATALOG' || Number(prov.enabled) !== 1 || !prov.encrypted_credentials_json) {
      continue;
    }
    if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
      continue;
    }
    const provCreds = await decryptCredentialsMap(prov.encrypted_credentials_json, env.MARKETPLACE_CODE_KEY).catch(
      () => ({})
    );
    if (Object.keys(provCreds).length === 0) continue;
    if (surfaceState.credential_mode === 'PLATFORM_POOL') {
      activeOutboundCredentials = { ...provCreds, ...activeOutboundCredentials };
    }
    const extOffers = await fetchExternalProviderAdapterOffers({
      providerRow: prov,
      creds: provCreds,
      resolved,
      fetchImpl,
    });
    allCandidates.push(...extOffers);
  }

  // Identify source offer (exact item_id match on input platform, or highest keyword match on input platform)
  let matchedSourceRaw: RawAdapterCandidate | null = null;
  if (resolved.external_item_id) {
    matchedSourceRaw =
      allCandidates.find(
        (c) => c.platform === resolved.platform && c.external_item_id === resolved.external_item_id
      ) || null;
  }
  if (!matchedSourceRaw && resolved.extracted_keywords.length > 0) {
    let bestScore = 0;
    for (const c of allCandidates) {
      if (c.platform !== resolved.platform) continue;
      const score = computeKeywordMatchScore(resolved.extracted_keywords, `${c.title} ${c.normalized_keywords}`);
      if (score > bestScore) {
        bestScore = score;
        matchedSourceRaw = c;
      }
    }
  }

  // Enrich search keywords from matched source offer so cross-platform & internal matches work even for bare item-id URLs (e.g. TikTok /view/product/<id>)
  const effectiveKeywords = (() => {
    const merged = new Set<string>(resolved.extracted_keywords);
    if (matchedSourceRaw) {
      for (const tok of normalizeDealKeywords(`${matchedSourceRaw.title} ${matchedSourceRaw.normalized_keywords}`)) {
        merged.add(tok);
      }
    }
    return Array.from(merged).slice(0, 16);
  })();

  const referencePriceVnd = matchedSourceRaw ? matchedSourceRaw.listed_price_vnd : 0;
  const defaultCommissionPct = Number(d1Provider?.commission_default_pct ?? 8.0);

  // Load active vouchers when hidden_vouchers mechanism is ON
  let availableVouchers: DealHunterVoucherRow[] = [];
  if (surfaceState.effective_mechanisms.hidden_vouchers) {
    const vRes = seller
      ? await db
          .prepare(
            `SELECT * FROM deal_hunter_vouchers
             WHERE is_active = 1 AND (scope_seller_id = ? OR scope_seller_id IS NULL)
             ORDER BY discount_value DESC LIMIT 100`
          )
          .bind(seller.id)
          .all<DealHunterVoucherRow>()
      : await db
          .prepare(
            `SELECT * FROM deal_hunter_vouchers
             WHERE is_active = 1 AND scope_seller_id IS NULL
             ORDER BY discount_value DESC LIMIT 100`
          )
          .all<DealHunterVoucherRow>();
    availableVouchers = vRes.results || [];
  }

  const buildOfferCard = (raw: RawAdapterCandidate, refPrice: number): DealOfferCardView => {
    const voucherHit = surfaceState.effective_mechanisms.hidden_vouchers
      ? matchBestVoucherForOffer({
          vouchers: availableVouchers,
          platform: raw.platform,
          externalShopId: raw.external_shop_id,
          titleAndKeywords: `${raw.title} ${raw.normalized_keywords}`,
          listedPriceVnd: raw.listed_price_vnd,
        })
      : { code: null, discountVnd: 0, voucher: null };

    const cashbackCore = computeEstimatedBuyerCashbackCore({
      listedPriceVnd: raw.listed_price_vnd,
      commissionPct: raw.commission_pct,
      splitPct: surfaceState.effective_split_pct,
      credentialMode: surfaceState.credential_mode,
      coreCashbackEnabled: surfaceState.effective_mechanisms.core_cashback,
    });

    const videoUrl =
      surfaceState.effective_mechanisms.video_live_deals && raw.video_live_deal_url
        ? (() => {
            try {
              return validateSafeOutboundDealUrl(raw.video_live_deal_url);
            } catch {
              return '';
            }
          })()
        : '';
    const videoDiscount = videoUrl ? raw.video_live_discount_vnd : 0;

    const netPrice = Math.max(0, raw.listed_price_vnd - voucherHit.discountVnd - cashbackCore);
    const baseline = refPrice > 0 ? refPrice : raw.listed_price_vnd;
    let outboundUrl: string;
    try {
      outboundUrl = buildOutboundAffiliateLink({
        baseTargetUrl: raw.target_url,
        clickCode,
        platform: raw.platform,
        credentialMode: surfaceState.credential_mode,
        activeCredentials: activeOutboundCredentials,
        trustedProviderOffer: raw.provider === 'SHOPEE_OPENAPI' || raw.provider === 'ACCESSTRADE',
      });
    } catch (linkErr: any) {
      // Ephemeral un-matched source fallback URL may remain on a shortener after upstream timeout; preserve safely.
      if (raw.id.startsWith('src_') && linkErr?.code === 'SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL') {
        outboundUrl = validateSafeOutboundDealUrl(raw.target_url);
      } else {
        throw linkErr;
      }
    }

    return {
      id: raw.id,
      provider: raw.provider,
      platform: raw.platform,
      external_shop_id: raw.external_shop_id,
      external_item_id: raw.external_item_id,
      title: raw.title,
      image_url: raw.image_url || '/package-placeholder.svg',
      shop_name: raw.shop_name,
      is_mall: raw.is_mall,
      rating_star: raw.rating_star,
      sold_count: raw.sold_count,
      listed_price_vnd: raw.listed_price_vnd,
      original_price_vnd: Math.max(raw.original_price_vnd, raw.listed_price_vnd),
      matched_voucher_code: voucherHit.code,
      matched_voucher_discount_vnd: voucherHit.discountVnd,
      estimated_cashback_core: cashbackCore,
      video_live_deal_url: videoUrl,
      video_live_discount_vnd: videoDiscount,
      net_effective_price_vnd: netPrice,
      savings_vs_source_vnd: Math.max(0, baseline - netPrice),
      outbound_url: outboundUrl,
      is_best_deal: false,
    };
  };

  const fallbackTitleKeywords = effectiveKeywords.filter((w) => !/^\d+$/.test(w));
  const sourceOffer: DealOfferCardView = matchedSourceRaw
    ? buildOfferCard(matchedSourceRaw, matchedSourceRaw.listed_price_vnd)
    : buildOfferCard(
        {
          id: `src_${resolved.platform.toLowerCase()}_${resolved.external_item_id || 'link'}`,
          provider: 'D1_CATALOG',
          platform: resolved.platform,
          external_shop_id: resolved.external_shop_id,
          external_item_id: resolved.external_item_id,
          normalized_keywords: effectiveKeywords.join(' '),
          title:
            fallbackTitleKeywords.length > 0
              ? fallbackTitleKeywords.map((w) => w.toUpperCase()).join(' ')
              : `${resolved.platform} Verified Link`,
          image_url: '/package-placeholder.svg',
          listed_price_vnd: 0,
          original_price_vnd: 0,
          shop_name: resolved.platform === 'SHOPEE' ? 'Shopee Store' : 'TikTok Shop',
          is_mall: false,
          rating_star: 4.8,
          sold_count: 0,
          commission_pct: defaultCommissionPct,
          target_url: resolved.resolved_url,
          video_live_deal_url: '',
          video_live_discount_vnd: 0,
          linked_internal_product_id: null,
        },
        0
      );

  // Mechanism 2: Cross-platform Shopee <-> TikTok compare (with 45% - 135% SKU & Price-Band Guard)
  const crossPlatformOffers: DealOfferCardView[] = [];
  if (surfaceState.effective_mechanisms.cross_platform_compare && effectiveKeywords.length > 0) {
    for (const cand of allCandidates) {
      if (matchedSourceRaw && cand.id === matchedSourceRaw.id) continue;
      const score = computeKeywordMatchScore(effectiveKeywords, `${cand.title} ${cand.normalized_keywords}`);
      if (score <= 0) continue;
      if (!isWithinPriceBand(cand.listed_price_vnd, referencePriceVnd)) continue;
      crossPlatformOffers.push(buildOfferCard(cand, sourceOffer.listed_price_vnd));
    }
    crossPlatformOffers.sort((a, b) => a.net_effective_price_vnd - b.net_effective_price_vnd);
  }

  // Mechanism 1: Internal Universal Mall / Sub-Shop Match (with 45% - 135% SKU & Price-Band Guard)
  const internalMatches: InternalMatchCardView[] = [];
  if (surfaceState.effective_mechanisms.internal_shop_match && (effectiveKeywords.length > 0 || matchedSourceRaw?.linked_internal_product_id)) {
    const restrictToCurrentSubShop = Boolean(seller && !policy.allow_cross_mall_in_subshop);
    const spQuery = restrictToCurrentSubShop
      ? db
          .prepare(
            `SELECT sp.id, sp.seller_id, sp.name, sp.cover_url, sp.price_core, sp.original_price_core,
                    sp.product_type, sp.fulfillment_mode, sp.is_affiliate, sp.stock_quantity,
                    s.name AS seller_name, s.slug AS seller_slug,
                    CASE
                      WHEN sp.product_type = 'digital' AND sp.fulfillment_mode = 'AUTO_VAULT' AND COALESCE(sp.is_affiliate, 0) = 0
                      THEN (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL)
                      ELSE sp.stock_quantity
                    END AS effective_stock
             FROM seller_products sp
             JOIN sellers s ON s.id = sp.seller_id
             WHERE sp.seller_id = ?
               AND sp.deleted_at IS NULL
               AND sp.status IN ('APPROVED', 'ACTIVE')
               AND COALESCE(sp.is_paused, 0) = 0
               AND s.deleted_at IS NULL
               AND COALESCE(s.fraud_banned, 0) = 0
               AND s.status IN ('ACTIVE', 'TRIAL')
             ORDER BY sp.price_core ASC
             LIMIT 120`
          )
          .bind(seller!.id)
      : db.prepare(
          `SELECT sp.id, sp.seller_id, sp.name, sp.cover_url, sp.price_core, sp.original_price_core,
                  sp.product_type, sp.fulfillment_mode, sp.is_affiliate, sp.stock_quantity,
                  s.name AS seller_name, s.slug AS seller_slug,
                  CASE
                    WHEN sp.product_type = 'digital' AND sp.fulfillment_mode = 'AUTO_VAULT' AND COALESCE(sp.is_affiliate, 0) = 0
                    THEN (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL)
                    ELSE sp.stock_quantity
                  END AS effective_stock
           FROM seller_products sp
           JOIN sellers s ON s.id = sp.seller_id
           WHERE sp.deleted_at IS NULL
             AND sp.status IN ('APPROVED', 'ACTIVE')
             AND COALESCE(sp.is_paused, 0) = 0
             AND s.deleted_at IS NULL
             AND COALESCE(s.fraud_banned, 0) = 0
             AND s.status IN ('ACTIVE', 'TRIAL')
           ORDER BY sp.price_core ASC
           LIMIT 120`
        );

    const spRes = await spQuery.all<any>();
    for (const sp of spRes.results || []) {
      if (Number(sp.effective_stock ?? 0) <= 0) continue;
      const priceVnd = Math.max(0, Math.round(Number(sp.price_core || 0)));
      const isDirectLinked = Boolean(
        matchedSourceRaw?.linked_internal_product_id && matchedSourceRaw.linked_internal_product_id === sp.id
      );
      if (!isDirectLinked) {
        const score = computeKeywordMatchScore(effectiveKeywords, String(sp.name || ''));
        if (score <= 0) continue;
        if (!isWithinPriceBand(priceVnd, referencePriceVnd)) continue;
      }
      const baseline = sourceOffer.listed_price_vnd > 0 ? sourceOffer.listed_price_vnd : priceVnd;
      internalMatches.push({
        product_id: String(sp.id),
        seller_id: String(sp.seller_id),
        seller_name: String(sp.seller_name || ''),
        seller_slug: String(sp.seller_slug || ''),
        title: String(sp.name || ''),
        image_url: String(sp.cover_url || '/package-placeholder.svg'),
        product_type: String(sp.product_type || 'physical'),
        listed_price_vnd: priceVnd,
        original_price_vnd: Math.max(priceVnd, Math.round(Number(sp.original_price_core || priceVnd))),
        net_effective_price_vnd: priceVnd,
        savings_vs_source_vnd: Math.max(0, baseline - priceVnd),
        internal_url: `/gian-hang/${encodeURIComponent(String(sp.seller_slug || ''))}?pkg=${encodeURIComponent(String(sp.id))}`,
        is_best_deal: false,
      });
    }
    internalMatches.sort((a, b) => a.net_effective_price_vnd - b.net_effective_price_vnd);
  }

  // Compute global lowest Net Effective Price and flag 🏆 BEST DEAL
  const positivePrices: number[] = [];
  if (sourceOffer.net_effective_price_vnd > 0) positivePrices.push(sourceOffer.net_effective_price_vnd);
  for (const c of crossPlatformOffers) {
    if (c.net_effective_price_vnd > 0) positivePrices.push(c.net_effective_price_vnd);
  }
  for (const im of internalMatches) {
    if (im.net_effective_price_vnd > 0) positivePrices.push(im.net_effective_price_vnd);
  }
  if (positivePrices.length > 0) {
    const minNet = Math.min(...positivePrices);
    if (sourceOffer.net_effective_price_vnd === minNet) sourceOffer.is_best_deal = true;
    for (const c of crossPlatformOffers) {
      if (c.net_effective_price_vnd === minNet) c.is_best_deal = true;
    }
    for (const im of internalMatches) {
      if (im.net_effective_price_vnd === minNet) im.is_best_deal = true;
    }
  }

  // Mechanism 4: Matched Vouchers Strip
  const matchedVouchers: MatchedVoucherView[] = [];
  if (surfaceState.effective_mechanisms.hidden_vouchers) {
    const refForVoucher = sourceOffer.listed_price_vnd > 0 ? sourceOffer.listed_price_vnd : 1000000;
    const activePlatforms = new Set<DealPlatform>([
      resolved.platform,
      ...crossPlatformOffers.map((o) => o.platform),
    ]);
    for (const v of availableVouchers) {
      if (v.platform !== 'ALL' && !activePlatforms.has(v.platform)) continue;
      if (v.valid_until) {
        const expMs = Date.parse(v.valid_until);
        if (Number.isFinite(expMs) && expMs < Date.now()) continue;
      }
      const computed = computeVoucherDiscountVnd(v, refForVoucher);
      if (sourceOffer.listed_price_vnd > 0 && computed <= 0) continue;
      matchedVouchers.push({
        id: v.id,
        platform: v.platform,
        code: v.code,
        title: v.title,
        discount_type: v.discount_type,
        discount_value: v.discount_value,
        max_discount_vnd: v.max_discount_vnd,
        min_order_vnd: v.min_order_vnd,
        computed_discount_vnd: computed,
        valid_until: v.valid_until,
      });
    }
  }

  // Mechanism 5: Video / Live Deals List
  const videoLiveDeals: VideoLiveDealView[] = [];
  if (surfaceState.effective_mechanisms.video_live_deals) {
    for (const card of [sourceOffer, ...crossPlatformOffers]) {
      if (!card.video_live_deal_url) continue;
      videoLiveDeals.push({
        offer_id: card.id,
        platform: card.platform,
        title: card.title,
        shop_name: card.shop_name,
        video_live_deal_url: card.video_live_deal_url,
        video_live_discount_vnd: card.video_live_discount_vnd,
        listed_price_vnd: card.listed_price_vnd,
        estimated_live_price_vnd: Math.max(0, card.listed_price_vnd - card.video_live_discount_vnd),
      });
    }
  }

  // Record click attribution snapshot in deal_hunter_clicks
  const bestExternalTarget =
    crossPlatformOffers.length > 0 && crossPlatformOffers[0].net_effective_price_vnd < sourceOffer.net_effective_price_vnd
      ? crossPlatformOffers[0]
      : sourceOffer;

  await db
    .prepare(
      `INSERT INTO deal_hunter_clicks (
        click_code, buyer_member_id, context_seller_id, source_surface,
        input_platform, input_url, external_item_id, target_platform,
        credential_mode, listed_price_vnd, estimated_cashback_core, snapshot_split_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(
      clickCode,
      buyerMemberId || null,
      seller ? seller.id : null,
      isSubShopSurface ? 'SELLER_TAB' : 'MALL_PAGE',
      resolved.platform,
      resolved.resolved_url,
      resolved.external_item_id || sourceOffer.external_item_id || '',
      bestExternalTarget.platform,
      surfaceState.credential_mode,
      sourceOffer.listed_price_vnd,
      sourceOffer.estimated_cashback_core,
      JSON.stringify(surfaceState.effective_split_pct)
    )
    .run();

  return {
    click_code: clickCode,
    wallet_disabled: !policy.platform_wallet_enabled,
    parsed: resolved,
    effective_mechanisms: surfaceState.effective_mechanisms,
    credential_mode: surfaceState.credential_mode,
    split_pct: surfaceState.effective_split_pct,
    source_offer: sourceOffer,
    internal_matches: internalMatches.slice(0, 8),
    cross_platform_offers: crossPlatformOffers.slice(0, 8),
    matched_vouchers: matchedVouchers.slice(0, 8),
    video_live_deals: videoLiveDeals.slice(0, 6),
  };
}

// ============================================================================
// 7. Conversion Creation & Atomic 2-Step Settlement (1 db.batch() + Pre/Post Guards)
// ============================================================================

export function computeConversionSplitShares(params: {
  grossCommissionVnd: number;
  splitPct: DealHunterSplitPct;
  credentialMode: DealCredentialMode;
  hasContextSeller: boolean;
  coreCashbackEnabled?: boolean;
}): {
  platform_share_core: number;
  seller_commission_core: number;
  buyer_cashback_core: number;
} {
  const gross = Math.max(0, Math.round(Number(params.grossCommissionVnd || 0)));
  // CRITICAL P0 FINANCIAL INVARIANT: SELLER_CUSTOM never mints Platform Core cashback or Seller Wallet Core!
  if (params.credentialMode === 'SELLER_CUSTOM' || gross <= 0) {
    return {
      platform_share_core: 0,
      seller_commission_core: 0,
      buyer_cashback_core: 0,
    };
  }
  const allowCashback = params.coreCashbackEnabled !== false;
  const buyerCashback = allowCashback
    ? Math.max(0, Math.floor((gross * params.splitPct.buyer_cashback) / 100))
    : 0;
  const sellerCommission = params.hasContextSeller
    ? Math.max(0, Math.floor((gross * params.splitPct.seller) / 100))
    : 0;
  const platformShare = Math.max(0, gross - buyerCashback - sellerCommission);
  return {
    platform_share_core: platformShare,
    seller_commission_core: sellerCommission,
    buyer_cashback_core: buyerCashback,
  };
}

export async function createPendingDealHunterConversion(params: {
  db: D1Database;
  provider: string;
  externalOrderId: string;
  clickCode?: string | null;
  buyerMemberId?: string | null;
  contextSellerId?: string | null;
  credentialMode?: DealCredentialMode;
  orderAmountVnd: number;
  grossCommissionVnd: number;
}): Promise<{
  ok: boolean;
  statusCode: number;
  code?: string;
  error?: string;
  conversion?: any;
}> {
  const { db } = params;
  await ensureDealHunterSchema(db);

  const provider = String(params.provider || '').trim().toUpperCase();
  const externalOrderId = String(params.externalOrderId || '').trim();
  if (!provider || !externalOrderId) {
    return {
      ok: false,
      statusCode: 400,
      code: 'MISSING_ORDER_KEYS',
      error: 'Missing provider or external_order_id for conversion reconciliation.',
    };
  }

  const policy = await getDealHunterGlobalPolicy(db);
  let clickRow: any = null;
  const cleanClickCode = String(params.clickCode || '').trim();
  if (cleanClickCode) {
    clickRow = await db
      .prepare('SELECT * FROM deal_hunter_clicks WHERE click_code = ? LIMIT 1')
      .bind(cleanClickCode)
      .first<any>();
  }

  const buyerMemberId = String(params.buyerMemberId || clickRow?.buyer_member_id || '').trim() || null;
  const contextSellerId = String(params.contextSellerId || clickRow?.context_seller_id || '').trim() || null;
  const clickLockedMode: DealCredentialMode | null = clickRow
    ? clickRow.credential_mode === 'SELLER_CUSTOM'
      ? 'SELLER_CUSTOM'
      : 'PLATFORM_POOL'
    : null;
  let credentialMode: DealCredentialMode =
    clickLockedMode || (params.credentialMode === 'SELLER_CUSTOM' ? 'SELLER_CUSTOM' : 'PLATFORM_POOL');

  let coreCashbackEnabled = Boolean(
    buyerMemberId &&
    credentialMode !== 'SELLER_CUSTOM' &&
    (Number(clickRow?.estimated_cashback_core || 0) > 0 || policy.mechanisms.core_cashback)
  );
  let fallbackSplitPct = policy.split_pct;
  let isSellerCommissionEligible = Boolean(contextSellerId);

  // P1-7 (H1-2) & BL-29: Derive credential_mode & split strictly from live seller state on clickless conversions,
  // honor clickRow.credential_mode when clicked, and zero seller_commission_core on self-purchase / banned / non-ACTIVE / locked sellers.
  if (contextSellerId) {
    const [sellerRow, sellerConfigRow] = await Promise.all([
      db
        .prepare(
          `SELECT id, owner_member_id, name, slug, status, COALESCE(fraud_banned, 0) AS fraud_banned
           FROM sellers
           WHERE id = ? AND deleted_at IS NULL
           LIMIT 1`
        )
        .bind(contextSellerId)
        .first<{ id: string; owner_member_id?: string | null; name: string; slug: string; status: string; fraud_banned?: number }>(),
      db
        .prepare('SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
        .bind(contextSellerId)
        .first<SellerDealHunterConfigRow>(),
    ]);

    const isSellerSelfPurchase = Boolean(
      buyerMemberId &&
      sellerRow?.owner_member_id &&
      String(sellerRow.owner_member_id) === String(buyerMemberId)
    );
    const sellerNotBanned = Boolean(sellerRow && Number(sellerRow.fraud_banned || 0) === 0);
    isSellerCommissionEligible = Boolean(
      !isSellerSelfPurchase &&
      sellerRow &&
      sellerNotBanned &&
      String(sellerRow.status || '').toUpperCase() === 'ACTIVE' &&
      Number(sellerConfigRow?.admin_locked || 0) === 0
    );

    const eligibleSellerForSurface = sellerRow && sellerNotBanned ? sellerRow : null;
    const effectiveConfigForSurface =
      clickLockedMode && sellerConfigRow
        ? { ...sellerConfigRow, credential_mode: clickLockedMode }
        : sellerConfigRow || null;

    const surfaceState = computeEffectiveSurfaceState({
      policy,
      seller: eligibleSellerForSurface,
      sellerConfig: effectiveConfigForSurface,
      isSubShopSurface: true,
    });

    if (!clickLockedMode) {
      if (
        surfaceState.credential_mode === 'SELLER_CUSTOM' ||
        sellerConfigRow?.credential_mode === 'SELLER_CUSTOM'
      ) {
        credentialMode = 'SELLER_CUSTOM';
      }
      coreCashbackEnabled = Boolean(
        buyerMemberId &&
        credentialMode !== 'SELLER_CUSTOM' &&
        surfaceState.effective_mechanisms.core_cashback
      );
    } else {
      credentialMode = clickLockedMode;
      const lockedPlatformCashback = Boolean(
        policy.platform_wallet_enabled &&
        credentialMode === 'PLATFORM_POOL' &&
        (Number(clickRow?.estimated_cashback_core || 0) > 0 || surfaceState.effective_mechanisms.core_cashback)
      );
      coreCashbackEnabled = Boolean(buyerMemberId && lockedPlatformCashback);
    }
    fallbackSplitPct = surfaceState.effective_split_pct;
  }

  const splitPct = clickRow?.snapshot_split_json
    ? parseDealHunterSplitJson(clickRow.snapshot_split_json, fallbackSplitPct)
    : fallbackSplitPct;

  const orderAmountVnd = toSafeNonNegInt(params.orderAmountVnd, 0);
  const grossCommissionVnd = toSafeNonNegInt(params.grossCommissionVnd, 0);

  const shares = computeConversionSplitShares({
    grossCommissionVnd,
    splitPct,
    credentialMode,
    hasContextSeller: isSellerCommissionEligible,
    coreCashbackEnabled,
  });

  const id = `dhconv_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  try {
    await db
      .prepare(
        `INSERT INTO deal_hunter_conversions (
          id, provider, external_order_id, click_code, buyer_member_id, context_seller_id,
          credential_mode, order_amount_vnd, gross_commission_vnd,
          platform_share_core, seller_commission_core, buyer_cashback_core,
          status, reject_reason, settled_by, settled_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, NULL, NULL, ?, ?)`
      )
      .bind(
        id,
        provider,
        externalOrderId,
        cleanClickCode || null,
        buyerMemberId,
        contextSellerId,
        credentialMode,
        orderAmountVnd,
        grossCommissionVnd,
        shares.platform_share_core,
        shares.seller_commission_core,
        buyerMemberId ? shares.buyer_cashback_core : 0,
        nowIso,
        nowIso
      )
      .run();
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/UNIQUE constraint failed/i.test(msg)) {
      return {
        ok: false,
        statusCode: 409,
        code: 'DUPLICATE_EXTERNAL_ORDER',
        error: `Order (${provider}: ${externalOrderId}) already exists in the reconciliation ledger.`,
      };
    }
    throw err;
  }

  const created = await db
    .prepare('SELECT * FROM deal_hunter_conversions WHERE id = ? LIMIT 1')
    .bind(id)
    .first<any>();

  return { ok: true, statusCode: 201, conversion: created };
}

export async function refreshPendingDealHunterConversionAmounts(
  db: D1Database,
  existing: any,
  incomingOrderAmountVnd: number,
  incomingGrossCommissionVnd: number
): Promise<any> {
  if (!existing || String(existing.status || '').toUpperCase() !== 'PENDING') {
    return existing;
  }
  const finalOrderAmountVnd =
    incomingOrderAmountVnd > 0 ? toSafeNonNegInt(incomingOrderAmountVnd, 0) : toSafeNonNegInt(existing.order_amount_vnd, 0);
  const finalGrossCommissionVnd =
    incomingGrossCommissionVnd > 0
      ? toSafeNonNegInt(incomingGrossCommissionVnd, 0)
      : toSafeNonNegInt(existing.gross_commission_vnd, 0);
  if (
    finalOrderAmountVnd === toSafeNonNegInt(existing.order_amount_vnd, 0) &&
    finalGrossCommissionVnd === toSafeNonNegInt(existing.gross_commission_vnd, 0)
  ) {
    return existing;
  }

  const policy = await getDealHunterGlobalPolicy(db);
  const clickCode = String(existing.click_code || '').trim();
  const clickRow = clickCode
    ? await db.prepare('SELECT * FROM deal_hunter_clicks WHERE click_code = ? LIMIT 1').bind(clickCode).first<any>()
    : null;
  const buyerMemberId = String(existing.buyer_member_id || clickRow?.buyer_member_id || '').trim() || null;
  const contextSellerId = String(existing.context_seller_id || clickRow?.context_seller_id || '').trim() || null;
  const clickLockedMode: DealCredentialMode | null = clickRow
    ? clickRow.credential_mode === 'SELLER_CUSTOM'
      ? 'SELLER_CUSTOM'
      : 'PLATFORM_POOL'
    : null;
  let credentialMode: DealCredentialMode =
    clickLockedMode || (existing.credential_mode === 'SELLER_CUSTOM' ? 'SELLER_CUSTOM' : 'PLATFORM_POOL');
  let coreCashbackEnabled = Boolean(
    buyerMemberId &&
    credentialMode !== 'SELLER_CUSTOM' &&
    (Number(clickRow?.estimated_cashback_core || 0) > 0 || policy.mechanisms.core_cashback)
  );
  let fallbackSplitPct = policy.split_pct;
  let isSellerCommissionEligible = Boolean(contextSellerId);

  if (contextSellerId) {
    const [sellerRow, sellerConfigRow] = await Promise.all([
      db
        .prepare(
          'SELECT id, owner_member_id, name, slug, status, COALESCE(fraud_banned, 0) AS fraud_banned FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1'
        )
        .bind(contextSellerId)
        .first<{ id: string; owner_member_id?: string | null; name: string; slug: string; status: string; fraud_banned?: number }>(),
      db.prepare('SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1').bind(contextSellerId).first<SellerDealHunterConfigRow>(),
    ]);
    const isSellerSelfPurchase = Boolean(
      buyerMemberId &&
      sellerRow?.owner_member_id &&
      String(sellerRow.owner_member_id) === String(buyerMemberId)
    );
    const sellerNotBanned = Boolean(sellerRow && Number(sellerRow.fraud_banned || 0) === 0);
    isSellerCommissionEligible = Boolean(
      !isSellerSelfPurchase &&
      sellerRow &&
      sellerNotBanned &&
      String(sellerRow.status || '').toUpperCase() === 'ACTIVE' &&
      Number(sellerConfigRow?.admin_locked || 0) === 0
    );
    const eligibleSellerForSurface = sellerRow && sellerNotBanned ? sellerRow : null;
    const effectiveConfigForSurface =
      clickLockedMode && sellerConfigRow
        ? { ...sellerConfigRow, credential_mode: clickLockedMode }
        : sellerConfigRow || null;

    const surfaceState = computeEffectiveSurfaceState({
      policy,
      seller: eligibleSellerForSurface,
      sellerConfig: effectiveConfigForSurface,
      isSubShopSurface: true,
    });
    if (!clickLockedMode) {
      if (surfaceState.credential_mode === 'SELLER_CUSTOM' || sellerConfigRow?.credential_mode === 'SELLER_CUSTOM') {
        credentialMode = 'SELLER_CUSTOM';
      }
      coreCashbackEnabled = Boolean(
        buyerMemberId && credentialMode !== 'SELLER_CUSTOM' && surfaceState.effective_mechanisms.core_cashback
      );
    } else {
      credentialMode = clickLockedMode;
      coreCashbackEnabled = Boolean(
        policy.platform_wallet_enabled &&
        buyerMemberId &&
        credentialMode === 'PLATFORM_POOL' &&
        (Number(clickRow?.estimated_cashback_core || 0) > 0 || surfaceState.effective_mechanisms.core_cashback)
      );
    }
    fallbackSplitPct = surfaceState.effective_split_pct;
  }

  const splitPct = clickRow?.snapshot_split_json
    ? parseDealHunterSplitJson(clickRow.snapshot_split_json, fallbackSplitPct)
    : fallbackSplitPct;
  const shares = computeConversionSplitShares({
    grossCommissionVnd: finalGrossCommissionVnd,
    splitPct,
    credentialMode,
    hasContextSeller: isSellerCommissionEligible,
    coreCashbackEnabled,
  });

  const nowIso = new Date().toISOString();
  await db
    .prepare(`
      UPDATE deal_hunter_conversions
      SET order_amount_vnd = ?,
          gross_commission_vnd = ?,
          platform_share_core = ?,
          seller_commission_core = ?,
          buyer_cashback_core = ?,
          updated_at = ?
      WHERE id = ? AND status = 'PENDING'
    `)
    .bind(
      finalOrderAmountVnd,
      finalGrossCommissionVnd,
      shares.platform_share_core,
      shares.seller_commission_core,
      buyerMemberId ? shares.buyer_cashback_core : 0,
      nowIso,
      existing.id
    )
    .run();

  return (
    (await db.prepare('SELECT * FROM deal_hunter_conversions WHERE id = ? LIMIT 1').bind(existing.id).first<any>()) || existing
  );
}

export async function settleDealHunterConversionAtomic(
  db: D1Database,
  conversionId: string,
  action: 'APPROVE' | 'REJECT',
  actorName: string,
  reason?: string
): Promise<{
  ok: boolean;
  statusCode: number;
  code?: string;
  error?: string;
  conversion?: any;
  wallet_tx_id?: string | null;
  seller_ledger_id?: string | null;
}> {
  await ensureDealHunterSchema(db);
  const cleanId = String(conversionId || '').trim();
  if (!cleanId) {
    return { ok: false, statusCode: 400, code: 'MISSING_CONVERSION_ID', error: 'Missing conversion ID (conversionId).' };
  }

  const conv = await db
    .prepare('SELECT * FROM deal_hunter_conversions WHERE id = ? LIMIT 1')
    .bind(cleanId)
    .first<any>();
  if (!conv) {
    return { ok: false, statusCode: 404, code: 'CONVERSION_NOT_FOUND', error: 'Conversion reconciliation record not found.' };
  }
  if (conv.status !== 'PENDING') {
    return {
      ok: false,
      statusCode: 409,
      code: 'CONVERSION_ALREADY_SETTLED',
      error: `Conversion record is already in a terminal status (${conv.status}) and cannot be re-processed.`,
    };
  }

  const cleanActor = String(actorName || 'SUPER_ADMIN').trim().slice(0, 120) || 'SUPER_ADMIN';
  const nowIso = new Date().toISOString();
  const auditId = `sec_dh_${crypto.randomUUID()}`;

  if (action === 'REJECT') {
    const cleanReason = String(reason || 'Order refunded/cancelled by partner platform').trim().slice(0, 500);
    const stmts = [
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM deal_hunter_conversions WHERE id = ? AND status = 'PENDING')
             THEN 1
             ELSE json('{"bad_invariant')
           END`
        )
        .bind(cleanId),
      db
        .prepare(
          `UPDATE deal_hunter_conversions
           SET status = 'REJECTED',
               reject_reason = ?,
               settled_by = ?,
               settled_at = ?,
               updated_at = ?
           WHERE id = ? AND status = 'PENDING'`
        )
        .bind(cleanReason, cleanActor, nowIso, nowIso, cleanId),
      db
        .prepare(
          `INSERT INTO security_logs (
            id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
          ) VALUES (?, ?, '', 'DEAL_HUNTER_CONVERSION_REJECTED', ?, ?, '', 'INFO', ?, ?)`
        )
        .bind(
          auditId,
          cleanActor,
          cleanId,
          String(conv.buyer_member_id || ''),
          JSON.stringify({
            provider: conv.provider,
            external_order_id: conv.external_order_id,
            reject_reason: cleanReason,
          }),
          nowIso
        ),
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM deal_hunter_conversions WHERE id = ? AND status = 'REJECTED' AND settled_at = ?)
             THEN 1
             ELSE json('{"bad_invariant')
           END`
        )
        .bind(cleanId, nowIso),
    ];

    try {
      await db.batch(stmts);
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (/malformed JSON|bad_invariant/i.test(msg)) {
        return {
          ok: false,
          statusCode: 409,
          code: 'CONVERSION_ALREADY_SETTLED',
          error: 'Conversion status was modified concurrently.',
        };
      }
      throw err;
    }

    const updated = await db
      .prepare('SELECT * FROM deal_hunter_conversions WHERE id = ? LIMIT 1')
      .bind(cleanId)
      .first<any>();
    return { ok: true, statusCode: 200, conversion: updated, wallet_tx_id: null, seller_ledger_id: null };
  }

  // APPROVE branch — enforce P0 SELLER_CUSTOM zero-mint invariant
  const buyerCashbackCore = Math.max(0, Math.round(Number(conv.buyer_cashback_core || 0)));
  const sellerCommissionCore = Math.max(0, Math.round(Number(conv.seller_commission_core || 0)));
  if (conv.credential_mode === 'SELLER_CUSTOM' && (buyerCashbackCore > 0 || sellerCommissionCore > 0)) {
    return {
      ok: false,
      statusCode: 409,
      code: 'SELLER_CUSTOM_CASHBACK_FORBIDDEN',
      error: 'P0 Safety Block: Orders routed via a sub-shop private Affiliate Key cannot mint Core from the Master Platform.',
    };
  }

  const buyerMemberId = buyerCashbackCore > 0 ? String(conv.buyer_member_id || '').trim() : '';
  if (buyerCashbackCore > 0) {
    if (!buyerMemberId) {
      return {
        ok: false,
        statusCode: 409,
        code: 'BUYER_MEMBER_MISSING',
        error: 'Cannot credit Core Wallet cashback when buyer_member_id is missing.',
      };
    }
    const mExists = await db.prepare('SELECT id FROM members WHERE id = ? LIMIT 1').bind(buyerMemberId).first();
    if (!mExists) {
      return {
        ok: false,
        statusCode: 409,
        code: 'BUYER_MEMBER_NOT_FOUND',
        error: `Member (${buyerMemberId}) not found for Core Wallet credit.`,
      };
    }
  }

  const pinnedBuyerMemberId = String(conv.buyer_member_id || '').trim();
  const pinnedContextSellerId = String(conv.context_seller_id || '').trim();

  let effectiveSellerCommissionCore = sellerCommissionCore;
  let forfeitedSellerCommissionCore = 0;
  let effectivePlatformShareCore = Math.max(0, Math.round(Number(conv.platform_share_core || 0)));

  const contextSellerId = sellerCommissionCore > 0 ? String(conv.context_seller_id || '').trim() : '';
  if (sellerCommissionCore > 0) {
    if (!contextSellerId) {
      return {
        ok: false,
        statusCode: 409,
        code: 'SELLER_ID_MISSING',
        error: 'Cannot credit sub-shop commission when context_seller_id is missing.',
      };
    }
    const [sExists, sCfg] = await Promise.all([
      db
        .prepare('SELECT id, owner_member_id, status, COALESCE(fraud_banned, 0) AS fraud_banned FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(contextSellerId)
        .first<{ id: string; owner_member_id?: string | null; status: string; fraud_banned?: number }>(),
      db
        .prepare('SELECT admin_locked FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
        .bind(contextSellerId)
        .first<{ admin_locked?: number }>(),
    ]);
    if (!sExists) {
      return {
        ok: false,
        statusCode: 409,
        code: 'SELLER_NOT_FOUND',
        error: `Shop (${contextSellerId}) not found for commission credit.`,
      };
    }
    const isSellerPayoutEligible =
      String(sExists.status || '').toUpperCase() === 'ACTIVE' &&
      Number(sExists.fraud_banned || 0) === 0 &&
      Number(sCfg?.admin_locked || 0) === 0 &&
      (!pinnedBuyerMemberId || String(sExists.owner_member_id || '') !== pinnedBuyerMemberId);
    if (!isSellerPayoutEligible) {
      effectiveSellerCommissionCore = 0;
      forfeitedSellerCommissionCore = sellerCommissionCore;
      effectivePlatformShareCore += sellerCommissionCore;
    }
  }

  const walletTxId = buyerCashbackCore > 0 ? `tx_dh_${crypto.randomUUID()}` : `noop_wtx_${cleanId}`;
  const sellerLedgerId = effectiveSellerCommissionCore > 0 ? `sled_dh_${crypto.randomUUID()}` : `noop_sled_${cleanId}`;

  const batchStmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE
           WHEN EXISTS (
             SELECT 1 FROM deal_hunter_conversions
             WHERE id = ? AND status = 'PENDING'
               AND buyer_cashback_core = ?
               AND seller_commission_core = ?
               AND COALESCE(buyer_member_id, '') = ?
               AND COALESCE(context_seller_id, '') = ?
               AND NOT (credential_mode = 'SELLER_CUSTOM' AND (buyer_cashback_core > 0 OR seller_commission_core > 0))
           )
           AND (? <= 0 OR EXISTS (SELECT 1 FROM members WHERE id = ?))
           AND (? <= 0 OR (
             EXISTS (
               SELECT 1 FROM sellers
               WHERE id = ? AND deleted_at IS NULL
                 AND UPPER(COALESCE(status, '')) = 'ACTIVE'
                 AND COALESCE(fraud_banned, 0) = 0
             )
             AND NOT EXISTS (
               SELECT 1 FROM seller_deal_hunter_configs
               WHERE seller_id = ? AND COALESCE(admin_locked, 0) = 1
             )
           ))
           AND NOT EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ?)
           AND NOT EXISTS (SELECT 1 FROM seller_ledger WHERE id = ?)
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(
        cleanId,
        buyerCashbackCore,
        sellerCommissionCore,
        pinnedBuyerMemberId,
        pinnedContextSellerId,
        buyerCashbackCore,
        buyerMemberId,
        effectiveSellerCommissionCore,
        contextSellerId,
        contextSellerId,
        walletTxId,
        sellerLedgerId
      ),
    db
      .prepare(
        `UPDATE deal_hunter_conversions
         SET status = 'APPROVED',
             seller_commission_core = ?,
             platform_share_core = ?,
             settled_by = ?,
             settled_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'PENDING'
           AND buyer_cashback_core = ?
           AND seller_commission_core = ?
           AND COALESCE(buyer_member_id, '') = ?
           AND COALESCE(context_seller_id, '') = ?`
      )
      .bind(
        effectiveSellerCommissionCore,
        effectivePlatformShareCore,
        cleanActor,
        nowIso,
        nowIso,
        cleanId,
        buyerCashbackCore,
        sellerCommissionCore,
        pinnedBuyerMemberId,
        pinnedContextSellerId
      ),
  ];

  if (buyerCashbackCore > 0) {
    batchStmts.push(
      db
        .prepare(
          `UPDATE members
           SET balance = COALESCE(balance, 0) + ?,
               updated_at = ?
           WHERE id = ?`
        )
        .bind(buyerCashbackCore, nowIso, buyerMemberId)
    );
    batchStmts.push(
      db
        .prepare(
          `INSERT INTO wallet_transactions (
            id, member_id, member_email, type, amount,
            balance_before, balance_after, description, status, order_id, created_at
          )
          SELECT ?, m.id, m.email, 'AFFILIATE_CASHBACK', ?,
                 COALESCE(m.balance, 0) - ?, COALESCE(m.balance, 0),
                 ?, 'COMPLETED', ?, ?
          FROM members m
          WHERE m.id = ?`
        )
        .bind(
          walletTxId,
          buyerCashbackCore,
          buyerCashbackCore,
          `Deal Hunter Cashback (${conv.provider} #${conv.external_order_id})`,
          cleanId,
          nowIso,
          buyerMemberId
        )
    );
  }

  if (effectiveSellerCommissionCore > 0) {
    batchStmts.push(
      db
        .prepare(
          `UPDATE sellers
           SET available_balance_core = COALESCE(available_balance_core, 0) + ?,
               updated_at = ?
           WHERE id = ? AND deleted_at IS NULL
             AND UPPER(COALESCE(status, '')) = 'ACTIVE'
             AND COALESCE(fraud_banned, 0) = 0`
        )
        .bind(effectiveSellerCommissionCore, nowIso, contextSellerId)
    );
    batchStmts.push(
      db
        .prepare(
          `INSERT INTO seller_ledger (
            id, seller_id, order_id, type, amount_core,
            balance_held_after, balance_available_after, balance_withdrawn_after,
            actor, reason, created_at
          )
          SELECT ?, s.id, ?, 'DEAL_HUNTER_COMMISSION', ?,
                 COALESCE(s.pending_balance_core, 0),
                 COALESCE(s.available_balance_core, 0),
                 COALESCE(s.withdrawn_balance_core, 0),
                 ?, ?, ?
          FROM sellers s
          WHERE s.id = ? AND s.deleted_at IS NULL`
        )
        .bind(
          sellerLedgerId,
          cleanId,
          effectiveSellerCommissionCore,
          cleanActor,
          `Deal Hunter Sub-Shop Commission (${conv.provider} #${conv.external_order_id})`,
          nowIso,
          contextSellerId
        )
    );
  }

  batchStmts.push(
    db
      .prepare(
        `INSERT INTO security_logs (
          id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
        ) VALUES (?, ?, '', 'DEAL_HUNTER_CONVERSION_SETTLED', ?, ?, '', 'INFO', ?, ?)`
      )
      .bind(
        auditId,
        cleanActor,
        cleanId,
        buyerMemberId || contextSellerId || '',
        JSON.stringify({
          provider: conv.provider,
          external_order_id: conv.external_order_id,
          credential_mode: conv.credential_mode,
          buyer_cashback_core: buyerCashbackCore,
          seller_commission_core: effectiveSellerCommissionCore,
          seller_commission_forfeited_core: forfeitedSellerCommissionCore,
          platform_share_core: effectivePlatformShareCore,
          wallet_tx_id: buyerCashbackCore > 0 ? walletTxId : null,
          seller_ledger_id: effectiveSellerCommissionCore > 0 ? sellerLedgerId : null,
        }),
        nowIso
      )
  );

  batchStmts.push(
    db
      .prepare(
        `SELECT CASE
           WHEN EXISTS (SELECT 1 FROM deal_hunter_conversions WHERE id = ? AND status = 'APPROVED' AND settled_at = ?)
           AND (? <= 0 OR EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ? AND amount = ?))
           AND (? <= 0 OR EXISTS (SELECT 1 FROM seller_ledger WHERE id = ? AND amount_core = ?))
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(
        cleanId,
        nowIso,
        buyerCashbackCore,
        walletTxId,
        buyerCashbackCore,
        effectiveSellerCommissionCore,
        sellerLedgerId,
        effectiveSellerCommissionCore
      )
  );

  try {
    await db.batch(batchStmts);
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/malformed JSON|bad_invariant/i.test(msg)) {
      return {
        ok: false,
        statusCode: 409,
        code: 'CONVERSION_ALREADY_SETTLED',
        error: 'Reconciliation transaction was rejected due to concurrent status conflict (Atomic Rollback).',
      };
    }
    throw err;
  }

  const settled = await db
    .prepare('SELECT * FROM deal_hunter_conversions WHERE id = ? LIMIT 1')
    .bind(cleanId)
    .first<any>();

  return {
    ok: true,
    statusCode: 200,
    conversion: settled,
    wallet_tx_id: buyerCashbackCore > 0 ? walletTxId : null,
    seller_ledger_id: effectiveSellerCommissionCore > 0 ? sellerLedgerId : null,
  };
}
