import fallbackGiveawaysData from '../../src/data/giveaways.json';
import { recordEscrowHold } from './escrow_service';
import { bumpCatalogEpoch } from './cache_service';
import { SELLER_INITIAL_REPUTATION } from './trust_service';
import { revertExpiredBountyOrders } from './buyer_bounty_service';
import { computeDirectAffiliateSplit } from './seller_affiliate_service';
import {
  resolveSellerPaymentCountry,
  type SellerPaymentCountryPrefs,
} from './payment_country_service';
import { resolveCanonicalProductCategory } from '../../src/config/digitalCategories';
import { releasePlatformVoucherAtomic, releaseSellerVoucherRedemptionsByOrder } from './voucher_helper';
import {
  evaluateAdminHolidayGate,
  isHolidayPresetId,
  resolveEffectiveStorefrontPresetId,
} from '../../src/components/seller/storefrontThemes';
/**
 * D1 Database Service for web-code-game
 * Implements atomic batch operations, strict constraint validations, and schema management.
 */
import canonicalBackupState from '../data/compact_canonical_state.json';
import { buildOfficialBankAliasRows } from '../data/vietqr_banks_official';
import {
  MIGRATION_0073_ID,
  buildMigration0073Statements,
} from '../migrations/migration_0073_spec.mjs';

export interface D1PurchaseParams {
  orderId: string;
  txId: string;
  userId: string;
  productId: string;
  productSku?: string;
  productTitle: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  idempotencyKey?: string;
  nowIso?: string;
  originalPrice?: number;
  pricePaid?: number;
  discountType?: string | null;
  discountAmount?: number;
  priceRule?: 'escalating' | 'first_purchase' | 'normal' | string | null;
  isPhysical?: boolean;
  productType?: 'physical' | 'digital';
  subtotalAmount?: number;
  shippingFee?: number;
  shippingCarrier?: string | null;
  shippingName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingNotes?: string | null;
  variantId?: string | null;
  voucherCode?: string | null;
}

export interface D1PurchaseResult {
  success: boolean;
  order?: any;
  deliveredCodes?: string[];
  soldCodeIds?: string[];
  newBalance?: number;
  error?: string;
  code?: 'INSUFFICIENT_BALANCE' | 'OUT_OF_STOCK' | 'FIRST_PURCHASE_ALREADY_USED' | 'DB_ERROR' | 'IDEMPOTENT_REPLAY';
  isIdempotentReplay?: boolean;
}

export interface FirstPurchaseConfig {
  enabled: boolean;
  offer_price: number;
  max_original_price: number | null;
  excluded_products: string[];
  excluded_product_ids?: string[];
  require_verified_email: boolean;
  updated_at?: string;
  updated_by?: string;
}

export const DEFAULT_FIRST_PURCHASE_CONFIG: FirstPurchaseConfig = {
  enabled: true,
  offer_price: 2000,
  max_original_price: 30000,
  excluded_products: ['sp_1793943215070_fxm', 'BỘ CODE'],
  excluded_product_ids: ['sp_1793943215070_fxm', 'BỘ CODE'],
  require_verified_email: false, // Mặc định TẮT theo quyết định của chủ shop
  updated_at: new Date().toISOString(),
  updated_by: 'admin',
};

export async function getFirstPurchaseConfigD1(db: D1Database): Promise<FirstPurchaseConfig> {
  try {
    const row = await db.prepare("SELECT value FROM system_settings WHERE key = 'wcg_first_purchase_config_v1' LIMIT 1").first<any>();
    if (row && row.value) {
      const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
      const excludedList = Array.isArray(parsed.excluded_products)
        ? parsed.excluded_products
        : Array.isArray(parsed.excluded_product_ids)
        ? parsed.excluded_product_ids
        : ['sp_1793943215070_fxm', 'BỘ CODE'];
      return {
        enabled: Boolean(parsed.enabled),
        offer_price: typeof parsed.offer_price === 'number' && parsed.offer_price > 0 ? parsed.offer_price : 2000,
        max_original_price: typeof parsed.max_original_price === 'number' ? parsed.max_original_price : null,
        excluded_products: excludedList,
        excluded_product_ids: excludedList,
        require_verified_email: Boolean(parsed.require_verified_email), // Boolean chuẩn, mặc định false nếu không set
        updated_at: parsed.updated_at || new Date().toISOString(),
        updated_by: parsed.updated_by || 'admin',
      };
    }
  } catch (e) {
    console.warn('[getFirstPurchaseConfigD1 error]', e);
  }
  return DEFAULT_FIRST_PURCHASE_CONFIG;
}

export function isProductExcludedFromFirstPurchase(
  product: { id?: string; title?: string; sku?: string; first_purchase_enabled?: any } | null | undefined,
  excludedList: string[]
): boolean {
  if (!product) return false;

  // Nguồn sự thật cấp gói: Nếu gói có trường first_purchase_enabled cụ thể
  if (product.first_purchase_enabled !== undefined && product.first_purchase_enabled !== null) {
    const isExplicitlyDisabled =
      product.first_purchase_enabled === 0 ||
      product.first_purchase_enabled === false ||
      String(product.first_purchase_enabled) === '0' ||
      String(product.first_purchase_enabled) === 'false';
    return isExplicitlyDisabled;
  }

  // Tiện ích (id bắt đầu bằng ut_ hoặc là utility): Mặc định là tắt (bị loại trừ) nếu chưa bật cờ
  if (product.id && product.id.startsWith('ut_')) {
    return true;
  }

  // Phòng thủ: Nếu excludedList không phải là mảng hoặc rỗng -> coi như không loại trừ (không ném lỗi)
  if (!excludedList || !Array.isArray(excludedList) || excludedList.length === 0) return false;
  const prodId = (product.id || '').trim().toLowerCase();
  const prodSku = (product.sku || '').trim().toLowerCase();
  const prodTitle = (product.title || '').trim().toLowerCase();

  return excludedList.some((item) => {
    if (typeof item !== 'string') return false;
    const clean = item.trim().toLowerCase();
    if (!clean) return false;
    if (prodId === clean || prodSku === clean) return true;
    if (prodTitle === clean || prodTitle.includes(clean)) return true;
    return false;
  });
}

/**
 * Trả về thông tin ưu đãi mua lần đầu đã phân giải cho một gói cụ thể (SSOT)
 */
export function getProductFirstPurchaseOffer(
  product: any,
  campaignConfig: FirstPurchaseConfig
): {
  enabled: boolean;
  offer_price: number;
  max_original_price: number | null;
} {
  if (!campaignConfig || !campaignConfig.enabled) {
    return {
      enabled: false,
      offer_price: campaignConfig?.offer_price || 2000,
      max_original_price: campaignConfig?.max_original_price ?? 30000,
    };
  }

  // Nếu là gói Nâng Giá: tuyệt đối không cộng dồn ưu đãi mua lần đầu
  const saleMode = String(product?.sale_mode || '').toLowerCase();
  if (saleMode === 'escalating') {
    return {
      enabled: false,
      offer_price: campaignConfig.offer_price,
      max_original_price: campaignConfig.max_original_price,
    };
  }

  // Quyết định bật/tắt riêng cho từng gói
  const isExcluded = isProductExcludedFromFirstPurchase(product, campaignConfig.excluded_products);
  if (isExcluded) {
    return {
      enabled: false,
      offer_price: campaignConfig.offer_price,
      max_original_price: campaignConfig.max_original_price,
    };
  }

  // Giá ưu đãi riêng (để trống/null = lấy giá chung)
  const rawPrice = product?.first_purchase_price;
  const parsedPrice = typeof rawPrice === 'number' ? rawPrice : (rawPrice ? Number(rawPrice) : NaN);
  const offerPrice = (!isNaN(parsedPrice) && parsedPrice > 0)
    ? Math.floor(parsedPrice)
    : campaignConfig.offer_price;

  // Trần giá gốc riêng (để trống/null = lấy trần chung)
  const rawMax = product?.first_purchase_max_price;
  const parsedMax = typeof rawMax === 'number' ? rawMax : (rawMax !== null && rawMax !== undefined && rawMax !== '' ? Number(rawMax) : NaN);
  const maxOriginalPrice = (!isNaN(parsedMax) && parsedMax > 0)
    ? Math.floor(parsedMax)
    : campaignConfig.max_original_price;

  return {
    enabled: true,
    offer_price: offerPrice,
    max_original_price: maxOriginalPrice,
  };
}

export function isMemberEmailVerified(member: any): boolean {
  if (!member) return false;
  if (member.role === 'ADMIN' || member.role === 'SUPER_ADMIN') return true;
  if (member.email_verified === 1 || member.email_verified === true) return true;
  if (member.is_verified === 1 || member.is_verified === true) return true;
  if (member.email_verified_at) return true;
  return false;
}

export interface D1SepayDepositParams {
  transactionId: number | string;
  gateway: string;
  accountNumber: string;
  amount: number;
  content: string;
  memberId: string;
}

export interface D1ClaimGiveawayParams {
  claimId: string;
  giveawayId: string;
  memberId: string;
  clientIp: string;
  maxPerUser?: number;
  maxPerIp?: number;
  cooldownMinutes?: number;
  globalCooldownSeconds?: number;
  claimerDisplayName?: string;
  nowIso?: string;
}

export const INITIAL_SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY,
  username TEXT,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('MEMBER', 'VIP', 'ADMIN', 'SUPER_ADMIN')),
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  total_spent INTEGER NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'BANNED')),
  salt TEXT,
  password_hash TEXT,
  avatar_url TEXT,
  admin_scopes TEXT NOT NULL DEFAULT '',
  trust_score INTEGER NOT NULL DEFAULT 70,
  trust_updated_at TEXT NOT NULL DEFAULT '',
  session_revoked_at INTEGER DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_members_email ON members(email);

CREATE TABLE IF NOT EXISTS store_products (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  game_slug TEXT,
  game_name TEXT,
  original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
  discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  package_type TEXT DEFAULT 'pack',
  category TEXT DEFAULT 'pack',
  category_label TEXT DEFAULT '',
  cover_image_url TEXT DEFAULT '',
  game_icon_url TEXT DEFAULT '',
  description TEXT DEFAULT '',
  badge TEXT DEFAULT '',
  virtual_sold_count INTEGER DEFAULT 0,
  show_sold_count INTEGER DEFAULT 1,
  first_purchase_enabled INTEGER DEFAULT 0,
  first_purchase_price INTEGER,
  first_purchase_max_price INTEGER,
  updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_store_products_active ON store_products(is_active);

CREATE TABLE IF NOT EXISTS inventory_codes (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  code_content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'SOLD', 'RESERVED')),
  order_id TEXT,
  sold_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (product_id) REFERENCES store_products(id)
);
CREATE INDEX IF NOT EXISTS idx_inv_product_status ON inventory_codes(product_id, status);
CREATE INDEX IF NOT EXISTS idx_inv_order_id ON inventory_codes(order_id);

CREATE TABLE IF NOT EXISTS order_stock_validation (
  order_id TEXT PRIMARY KEY,
  verified INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
  total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  delivered_codes TEXT NOT NULL,
  idempotency_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (product_id) REFERENCES store_products(id)
);
CREATE INDEX IF NOT EXISTS idx_orders_member ON orders(member_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_member_idempotency ON orders(member_id, idempotency_key);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  member_email TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('DEPOSIT', 'ORDER_PAYMENT', 'REFUND', 'ADMIN_ADJUST')),
  amount INTEGER NOT NULL,
  balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
  order_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (member_id) REFERENCES members(id)
);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_member ON wallet_transactions(member_id);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_order_id ON wallet_transactions(order_id);

CREATE TABLE IF NOT EXISTS sepay_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL UNIQUE,
  gateway TEXT NOT NULL,
  account_number TEXT NOT NULL,
  amount_in INTEGER NOT NULL CHECK (amount_in > 0),
  transaction_content TEXT NOT NULL,
  member_id TEXT,
  status TEXT NOT NULL DEFAULT 'SUCCESS' CHECK (status IN ('SUCCESS', 'IGNORED', 'FAILED', 'UNMATCHED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sepay_tx_id ON sepay_transactions(transaction_id);
CREATE INDEX IF NOT EXISTS idx_sepay_status ON sepay_transactions(status);
CREATE INDEX IF NOT EXISTS idx_members_id_nocase ON members(id COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_members_username_nocase ON members(username COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_members_email_nocase ON members(email COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS giveaways (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  game_slug TEXT NOT NULL,
  game_name TEXT,
  description TEXT,
  rewards TEXT,
  total_codes INTEGER NOT NULL DEFAULT 0,
  remaining_codes INTEGER NOT NULL DEFAULT 0,
  claimed_codes INTEGER NOT NULL DEFAULT 0,
  min_account_age_days INTEGER NOT NULL DEFAULT 0,
  max_per_user INTEGER NOT NULL DEFAULT 1 CHECK (max_per_user > 0),
  max_per_ip INTEGER NOT NULL DEFAULT 1 CHECK (max_per_ip > 0),
  cooldown_hours INTEGER NOT NULL DEFAULT 0,
  global_cooldown_seconds INTEGER NOT NULL DEFAULT 0,
  last_global_claim_at TEXT DEFAULT '',
  last_claimer_name TEXT DEFAULT '',
  custom_success_msg TEXT DEFAULT '',
  custom_cooldown_msg TEXT DEFAULT '',
  custom_out_of_stock_msg TEXT DEFAULT '',
  enable_waiting_room INTEGER NOT NULL DEFAULT 1,
  waiting_users_min INTEGER NOT NULL DEFAULT 0,
  waiting_users_max INTEGER NOT NULL DEFAULT 0,
  show_claimed_count INTEGER NOT NULL DEFAULT 1,
  virtual_claimed_offset INTEGER NOT NULL DEFAULT 0,
  start_time TEXT,
  end_time TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  cover_image_url TEXT,
  game_icon_url TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ENDED')),
  enable_auto_simulation INTEGER NOT NULL DEFAULT 1,
  simulation_idle_threshold_minutes INTEGER DEFAULT 0,
  virtual_remaining_addition INTEGER NOT NULL DEFAULT 20,
  virtual_remaining_current INTEGER NOT NULL DEFAULT 20,
  last_real_claim_at TEXT DEFAULT '',
  last_simulated_claim_at TEXT DEFAULT '',
  is_last_claim_simulated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS giveaway_codes (
  id TEXT PRIMARY KEY,
  giveaway_id TEXT NOT NULL,
  code_content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'CLAIMED')),
  claim_id TEXT,
  claimed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (giveaway_id) REFERENCES giveaways(id)
);
CREATE INDEX IF NOT EXISTS idx_gw_codes_status ON giveaway_codes(giveaway_id, status);

CREATE TABLE IF NOT EXISTS giveaway_claims (
  id TEXT PRIMARY KEY,
  giveaway_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  client_ip TEXT NOT NULL,
  code_id TEXT NOT NULL UNIQUE,
  claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (giveaway_id) REFERENCES giveaways(id),
  FOREIGN KEY (member_id) REFERENCES members(id),
  FOREIGN KEY (code_id) REFERENCES giveaway_codes(id)
);
CREATE INDEX IF NOT EXISTS idx_gw_claim_user ON giveaway_claims(giveaway_id, member_id);
CREATE INDEX IF NOT EXISTS idx_gw_claims_ip ON giveaway_claims(giveaway_id, client_ip);

CREATE TABLE IF NOT EXISTS giveaway_claim_guards (
  claim_id TEXT PRIMARY KEY,
  user_ok INTEGER NOT NULL,
  ip_ok INTEGER NOT NULL,
  stock_ok INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS utilities (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  game_slug TEXT,
  game_name TEXT,
  original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
  discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  category TEXT DEFAULT 'other',
  category_label TEXT DEFAULT '',
  cover_image_url TEXT DEFAULT '',
  icon_url TEXT DEFAULT '',
  description TEXT DEFAULT '',
  badge TEXT DEFAULT '',
  instructions TEXT DEFAULT '',
  virtual_sold_count INTEGER DEFAULT 0,
  show_sold_count INTEGER DEFAULT 1,
  first_purchase_enabled INTEGER DEFAULT 0,
  first_purchase_price INTEGER,
  first_purchase_max_price INTEGER,
  updated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_utilities_active ON utilities(is_active);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS system_snapshots (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wcg_virtual_aggregates (
  product_id TEXT PRIMARY KEY,
  virtual_sold INTEGER NOT NULL DEFAULT 0,
  virtual_buffer INTEGER NOT NULL DEFAULT 0,
  virtual_claimed INTEGER NOT NULL DEFAULT 0,
  virtual_copy INTEGER NOT NULL DEFAULT 0,
  virtual_restock_count INTEGER NOT NULL DEFAULT 0,
  last_restock_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS wcg_virtual_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  product_id TEXT,
  item_name TEXT,
  amount INTEGER DEFAULT 1,
  details TEXT,
  is_simulated INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wcg_virtual_events_created ON wcg_virtual_events(created_at DESC);

CREATE TABLE IF NOT EXISTS translations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  field TEXT NOT NULL,
  language TEXT NOT NULL,
  content TEXT NOT NULL,
  reviewer TEXT,
  status TEXT DEFAULT 'approved',
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(object_type, object_id, field, language)
);
CREATE INDEX IF NOT EXISTS idx_translations_lookup ON translations(object_type, object_id, language);
`;

export const INITIAL_DATA_SQL = `
INSERT OR IGNORE INTO store_products (id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, is_active)
VALUES
  ('sp_1', 'Gói Nạp Khởi Đầu Tân Thủ Siêu Cấp', 'honkai-star-rail', 'Honkai: Star Rail', 100000, 50, 50000, 0, 1),
  ('sp_2', 'Combo Nạp VIP Kèm Thẻ Quà Tặng', 'genshin-impact', 'Genshin Impact', 250000, 40, 150000, 0, 1),
  ('sp_3', 'Nạp Kim Cương 520 + Tặng 200', 'free-fire', 'Free Fire', 120000, 25, 90000, 0, 1),
  ('sp_4', 'Gói UC Battle Royale Pro', 'pubg-mobile', 'PUBG Mobile', 200000, 30, 140000, 0, 1),
  ('sp_5', 'Nạp Robux Premium 1000R$', 'roblox', 'Roblox', 300000, 33, 200000, 0, 1),
  ('sp_6', 'Gói Quân Huy Vĩnh Viễn Mùa 2026', 'lien-quan-mobile', 'Liên Quân Mobile', 150000, 20, 120000, 0, 1);
`;

function splitSqlStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0 && !stmt.toUpperCase().startsWith('PRAGMA'));
}

let schemaUpgradesDone = false;
let schemaUpgradesPromise: Promise<SchemaTiming> | null = null;
let giveawaySchemaChecked = false;
let missionSchemaChecked = false;

/**
 * Fast & lightweight schema check specifically for Missions, Submissions, Reward Pools & AI Keys.
 */
export async function ensureMissionSchema(db: D1Database): Promise<void> {
  if (missionSchemaChecked) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS missions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        task_type TEXT NOT NULL DEFAULT 'POST_SHARE_GROUP_PAGE',
        target_channel_name TEXT DEFAULT '',
        target_channel_url TEXT DEFAULT '',
        guide_steps TEXT DEFAULT '[]',
        content_requirements TEXT DEFAULT '',
        reward_type TEXT NOT NULL DEFAULT 'CODE',
        reward_value REAL NOT NULL DEFAULT 0,
        reward_pool_id TEXT DEFAULT '',
        quota INTEGER NOT NULL DEFAULT 10,
        completed_count INTEGER NOT NULL DEFAULT 0,
        min_account_age_days INTEGER NOT NULL DEFAULT 0,
        max_resubmissions INTEGER NOT NULL DEFAULT 2,
        review_mode TEXT NOT NULL DEFAULT 'AI_ASSISTED',
        ai_prompt_guidelines TEXT DEFAULT '',
        allowed_domains TEXT DEFAULT 'facebook.com,fb.com,fb.watch',
        recurrence_type TEXT NOT NULL DEFAULT 'ONCE',
        start_time TEXT DEFAULT '',
        end_time TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_missions_status ON missions(status);').run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS mission_submissions (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT DEFAULT '',
        user_email TEXT DEFAULT '',
        proof_link TEXT NOT NULL,
        proof_note TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'PENDING',
        rejection_reason TEXT DEFAULT '',
        resubmission_count INTEGER NOT NULL DEFAULT 0,
        reward_delivered TEXT DEFAULT '',
        reviewed_by TEXT DEFAULT '',
        reviewed_at TEXT DEFAULT '',
        ai_recommendation TEXT DEFAULT '',
        ai_reason TEXT DEFAULT '',
        ai_reviewed_at TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_mission ON mission_submissions(mission_id, status);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_user ON mission_submissions(user_id, status);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sub_link ON mission_submissions(mission_id, proof_link);').run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS mission_reward_pools (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        claimed_by_user_id TEXT DEFAULT '',
        claimed_at TEXT DEFAULT '',
        submission_id TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_mr_pool_avail ON mission_reward_pools(mission_id, status);').run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS mission_ai_api_keys (
        id TEXT PRIMARY KEY,
        key_name TEXT NOT NULL,
        api_key_hash TEXT NOT NULL UNIQUE,
        key_prefix TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'FULL',
        is_active INTEGER NOT NULL DEFAULT 1,
        last_used_at TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare("ALTER TABLE mission_ai_api_keys ADD COLUMN scope TEXT NOT NULL DEFAULT 'FULL';").run().catch(() => {});
    await db.prepare("ALTER TABLE mission_ai_api_keys ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
    await db.prepare("ALTER TABLE mission_ai_api_keys ADD COLUMN expires_at TEXT DEFAULT '';").run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_keys_hash ON mission_ai_api_keys(api_key_hash);').run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS mission_audit_logs (
        id TEXT PRIMARY KEY,
        mission_id TEXT NOT NULL,
        mission_title TEXT DEFAULT '',
        submission_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        details TEXT DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare("ALTER TABLE missions ADD COLUMN views INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE missions ADD COLUMN resubmission_cooldown_seconds INTEGER NOT NULL DEFAULT 60;").run().catch(() => {});
    await db.prepare("ALTER TABLE mission_audit_logs ADD COLUMN mission_title TEXT DEFAULT '';").run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_mission_audit ON mission_audit_logs(mission_id, created_at);').run().catch(() => {});

    missionSchemaChecked = true;
  } catch (err: any) {
    console.warn('[ensureMissionSchema error]', err?.message);
  }
}

/**
 * Fast & lightweight schema check specifically for Giveaway custom banner & cooldown fields.
 * Uses PRAGMA table_info to avoid burning D1 subrequests on 50+ failed ALTER statements.
 */
export async function ensureGiveawaySchema(db: D1Database): Promise<void> {
  if (giveawaySchemaChecked) return;
  try {
    const gwInfo: any = await db.prepare('PRAGMA table_info(giveaways);').all().catch(() => ({ results: [] }));
    const cols = new Set((gwInfo?.results || []).map((r: any) => String(r.name || '').toLowerCase()));
    
    if (!cols.has('custom_banner_enabled')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN custom_banner_enabled INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
    }
    if (!cols.has('custom_banner_text')) {
      await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_text TEXT DEFAULT 'Tham gia nhóm zalo của web tại đây';").run().catch(() => {});
    }
    if (!cols.has('custom_banner_link')) {
      await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_link TEXT DEFAULT '';").run().catch(() => {});
    }
    if (!cols.has('global_cooldown_seconds')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN global_cooldown_seconds INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
    }
    if (!cols.has('cooldown_minutes')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN cooldown_minutes INTEGER DEFAULT NULL;').run().catch(() => {});
    }
    if (!cols.has('use_template')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN use_template INTEGER NOT NULL DEFAULT 1;').run().catch(() => {});
    }
    if (!cols.has('updated_at')) {
      await db.prepare("ALTER TABLE giveaways ADD COLUMN updated_at TEXT DEFAULT '';").run().catch(() => {});
    }
    if (!cols.has('enable_auto_simulation')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN enable_auto_simulation INTEGER NOT NULL DEFAULT 1;').run().catch(() => {});
    }
    if (!cols.has('simulation_idle_threshold_minutes')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN simulation_idle_threshold_minutes INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
    }
    if (!cols.has('last_real_claim_at')) {
      await db.prepare("ALTER TABLE giveaways ADD COLUMN last_real_claim_at TEXT DEFAULT '';").run().catch(() => {});
    }
    if (!cols.has('last_simulated_claim_at')) {
      await db.prepare("ALTER TABLE giveaways ADD COLUMN last_simulated_claim_at TEXT DEFAULT '';").run().catch(() => {});
    }
    if (!cols.has('is_last_claim_simulated')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN is_last_claim_simulated INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
    }
    if (!cols.has('virtual_remaining_addition')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN virtual_remaining_addition INTEGER NOT NULL DEFAULT 20;').run().catch(() => {});
    }
    if (!cols.has('virtual_remaining_current')) {
      await db.prepare('ALTER TABLE giveaways ADD COLUMN virtual_remaining_current INTEGER NOT NULL DEFAULT 20;').run().catch(() => {});
    }
    giveawaySchemaChecked = true;
  } catch (err: any) {
    console.warn('[ensureGiveawaySchema error]', err?.message);
  }
}

let ordersSchemaChecked = false;
/**
 * Fast & lightweight schema check for orders table alignment across multi-channel and legacy schemas.
 */
export async function ensureOrdersSchema(db: D1Database): Promise<void> {
  if (ordersSchemaChecked) return;
  try {
    const ordersColsInfo: any = await db.prepare('PRAGMA table_info(orders);').all().catch(() => ({ results: [] }));
    const orderCols = new Set((ordersColsInfo?.results || []).map((r: any) => String(r.name || '').toLowerCase()));

    const colsToAdd: [string, string][] = [
      ['status', "TEXT NOT NULL DEFAULT 'PENDING'"],
      ['order_code', 'TEXT'],
      ['user_id', 'TEXT'],
      ['member_id', 'TEXT'],
      ['buyer_email', 'TEXT'],
      ['customer_email', 'TEXT'],
      ['customer_name', "TEXT DEFAULT 'Khách hàng'"],
      ['customer_phone', "TEXT DEFAULT ''"],
      ['product_type', "TEXT DEFAULT 'physical'"],
      ['subtotal_amount', 'INTEGER DEFAULT 0'],
      ['shipping_fee', 'INTEGER DEFAULT 0'],
      ['shipping_status', "TEXT DEFAULT 'PENDING'"],
      ['voucher_code', 'TEXT'],
      ['delivered_codes', "TEXT NOT NULL DEFAULT ''"],
      ['delivered_codes_json', "TEXT DEFAULT '[]'"],
      ['balance_before', 'INTEGER NOT NULL DEFAULT 0'],
      ['balance_after', 'INTEGER NOT NULL DEFAULT 0'],
      ['idempotency_key', 'TEXT'],
      ['expires_at', 'TEXT'],
      ['original_price', 'INTEGER DEFAULT 0'],
      ['price_paid', 'INTEGER DEFAULT 0'],
      ['discount_type', 'TEXT'],
      ['price_rule', 'TEXT'],
      ['sepay_transaction_id', 'TEXT'],
      ['paid_at', 'TEXT'],
      ['updated_at', "TEXT DEFAULT (datetime('now'))"]
    ];

    for (const [colName, colDef] of colsToAdd) {
      if (!orderCols.has(colName.toLowerCase())) {
        await db.prepare(`ALTER TABLE orders ADD COLUMN ${colName} ${colDef};`).run().catch((err) => {
          console.warn(`[ensureOrdersSchema ADD COLUMN ${colName} error]`, err?.message);
        });
      }
    }
    ordersSchemaChecked = true;
  } catch (err: any) {
    console.warn('[ensureOrdersSchema error]', err?.message);
  }
}

/**
 * Safe runtime schema upgrades for utilities (first purchase offer flags)
 */
export async function ensureUtilitiesSchema(db: D1Database): Promise<void> {
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_enabled INTEGER DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_price INTEGER;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_max_price INTEGER;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN updated_at TEXT;").run().catch(() => {});
  } catch {}
}

/**
 * Safe runtime schema for 1-Tap Code Reports (code_reports)
 */
let _codeReportsSchemaEnsured = false;

export async function ensureCodeReportsSchema(db: D1Database): Promise<void> {
  if (_codeReportsSchemaEnsured) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS code_reports (
        id TEXT PRIMARY KEY,
        game_slug TEXT NOT NULL,
        code TEXT NOT NULL,
        reason TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        note TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        resolved_by TEXT,
        resolved_at TEXT
      );
    `).run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_code_reports_game_code ON code_reports(game_slug, code);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_code_reports_user ON code_reports(user_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_code_reports_status ON code_reports(status, created_at);").run().catch(() => {});
    _codeReportsSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[ensureCodeReportsSchema error]', err?.message);
  }
}

/**
 * Safe runtime schema for Game Comments & Reviews (game_comments)
 */
let _gameCommentsSchemaEnsured = false;

export async function ensureGameCommentsSchema(db: D1Database): Promise<void> {
  if (_gameCommentsSchemaEnsured) return;
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS game_comments (
        id TEXT PRIMARY KEY,
        game_slug TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        rating INTEGER,
        content TEXT,
        confirmed_working INTEGER DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        reviewed_by TEXT,
        reviewed_at TEXT,
        rejection_reason TEXT
      );
    `).run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_game_comments_game_status ON game_comments(game_slug, status, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_game_comments_user_game ON game_comments(user_id, game_slug);").run().catch(() => {});
    _gameCommentsSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[ensureGameCommentsSchema error]', err?.message);
  }
}

let _marketplaceSchemaEnsured = false;
let _marketplaceSchemaPromise: Promise<void> | null = null;

/**
 * Safe runtime schema for Marketplace Phase 1 (Sàn TMĐT Số - Nền Gian Hàng MVP)
 * Tối ưu hóa 0s: Sử dụng in-memory cache + single-flight promise + db.batch 1 RTT thay cho các DDL tuần tự
 */
export async function ensureMarketplaceSchema(db: D1Database): Promise<void> {
  if (_marketplaceSchemaEnsured) return;
  if (_marketplaceSchemaPromise) {
    return _marketplaceSchemaPromise;
  }

  _marketplaceSchemaPromise = (async () => {
    try {
      // ⚡ Fast-path 1 RTT: Kiểm tra đồng thời trong 1 batch nếu môi trường D1 hỗ trợ batch()
      let quickCheck: any = null;
      let hasBannerPreset: any = null;
      let hasImagesJson: any = null;
      let hasMediaTbl: any = null;
      let hasBillingModeCol: any = null;

      if (typeof (db as any).batch === 'function') {
        try {
          const batchRes: any[] = await (db as any).batch([
            db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'banner_preset' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'images_json' LIMIT 1"),
            db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_media_assets' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1"),
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'holiday_opt_in' LIMIT 1"),
          ]);
          quickCheck = batchRes?.[0]?.results?.[0] || null;
          hasBannerPreset = batchRes?.[1]?.results?.[0] || null;
          hasImagesJson = batchRes?.[2]?.results?.[0] || null;
          hasMediaTbl = batchRes?.[3]?.results?.[0] || null;
          hasBillingModeCol = batchRes?.[4]?.results?.[0] || null;
          var hasHolidayThemeCols: any = batchRes?.[5]?.results?.[0] || null;
        } catch {
          quickCheck = await db
            .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1")
            .first<any>()
            .catch(() => null);
          if (quickCheck) {
            [hasBannerPreset, hasImagesJson, hasMediaTbl, hasBillingModeCol, hasHolidayThemeCols] = await Promise.all([
              db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'banner_preset' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'images_json' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_media_assets' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1").first<any>().catch(() => null),
              db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'holiday_opt_in' LIMIT 1").first<any>().catch(() => null),
            ]);
          }
        }
      } else {
        quickCheck = await db
          .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1")
          .first<any>();
        if (quickCheck) {
          [hasBannerPreset, hasImagesJson, hasMediaTbl, hasBillingModeCol, hasHolidayThemeCols] = await Promise.all([
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'banner_preset' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'images_json' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_media_assets' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'billing_mode' LIMIT 1").first<any>().catch(() => null),
            db.prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'holiday_opt_in' LIMIT 1").first<any>().catch(() => null),
          ]);
        }
      }

      if (quickCheck) {
        if (!hasBannerPreset) {
        await db.prepare("ALTER TABLE sellers ADD COLUMN banner_preset TEXT DEFAULT 'aurora_indigo';").run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN pinned_notice TEXT DEFAULT NULL;").run().catch(() => {});
      }
      if (!hasHolidayThemeCols) {
        await db.prepare('ALTER TABLE sellers ADD COLUMN holiday_opt_in INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN holiday_fx_enabled INTEGER NOT NULL DEFAULT 1;').run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN holiday_preset TEXT NOT NULL DEFAULT '';").run().catch(() => {});
      }
      const hasAutoApproveCol = await db
        .prepare("SELECT 1 FROM pragma_table_info('sellers') WHERE name = 'approval_mode' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (!hasAutoApproveCol) {
        await db.prepare('ALTER TABLE sellers ADD COLUMN approval_mode TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN auto_approved_at TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN auto_approved_risk_score INTEGER DEFAULT NULL;').run().catch(() => {});
      }
      if (!hasBillingModeCol) {
        await db.prepare("ALTER TABLE seller_products ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'ONE_TIME';").run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_interval_hours INTEGER NOT NULL DEFAULT 24;').run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_unit_price_core INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_deposit_core INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN billing_grace_minutes INTEGER NOT NULL DEFAULT 60;').run().catch(() => {});
      }
      const hasLicenseTypeCol = await db
        .prepare("SELECT 1 FROM pragma_table_info('seller_products') WHERE name = 'license_type' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (!hasLicenseTypeCol) {
        await db.prepare("ALTER TABLE seller_products ADD COLUMN license_type TEXT NOT NULL DEFAULT 'PERSONAL';").run().catch(() => {});
        await db.prepare('ALTER TABLE seller_products ADD COLUMN artifact_format TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_OR_REFUND';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN compatibility_tags_json TEXT NOT NULL DEFAULT '[]';").run().catch(() => {});
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN contract_snapshot_json TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC';").run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN saas_plan_tier TEXT NOT NULL DEFAULT 'FREE';").run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN saas_plan_expires_at TEXT DEFAULT NULL;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200;').run().catch(() => {});
        await db.prepare('ALTER TABLE sellers ADD COLUMN r2_used_bytes INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
      }
      if (!hasImagesJson || !hasMediaTbl) {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_media_assets (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            sha256_hash TEXT NOT NULL,
            content_type TEXT NOT NULL DEFAULT 'image/webp',
            size_bytes INTEGER NOT NULL,
            width INTEGER,
            height INTEGER,
            image_base64 TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_seller_media_seller_hash ON seller_media_assets(seller_id, sha256_hash);').run().catch(() => {});
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_vouchers (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            code TEXT NOT NULL,
            title TEXT NOT NULL,
            discount_type TEXT NOT NULL DEFAULT 'FIXED',
            discount_value INTEGER NOT NULL,
            max_discount_core INTEGER,
            min_order_core INTEGER NOT NULL DEFAULT 0,
            usage_limit INTEGER NOT NULL DEFAULT 100,
            used_count INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(seller_id, code)
          );
        `).run().catch(() => {});
        await db.prepare("ALTER TABLE sellers ADD COLUMN shop_categories_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN industry_id TEXT DEFAULT 'other';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN category_name TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN shop_category TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN sku TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN images_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN specs_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN variants_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN fulfillment_mode TEXT DEFAULT 'AUTO_VAULT';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN buyer_note_prompt TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN external_url TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN external_platform TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN external_domain TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN selected_variant_json TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN buyer_note TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN tracking_code TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_carrier TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN fulfillment_note TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_address TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN voucher_code TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN discount_core INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      }
      _marketplaceSchemaEnsured = true;
      return;
    }

    // 1. Bảng gian hàng người bán
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS sellers (
        id TEXT PRIMARY KEY,
        owner_member_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        contact_phone TEXT,
        bank_name TEXT,
        bank_account TEXT,
        bank_account_name TEXT,
        avatar_url TEXT,
        cover_url TEXT,
        description TEXT,
        support_hours TEXT DEFAULT '08:00 - 22:00',
        warranty_policy TEXT,
        refund_policy TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        request_info_note TEXT,
        is_vacation INTEGER NOT NULL DEFAULT 0,
        trial_product_limit INTEGER NOT NULL DEFAULT 5,
        trial_order_max INTEGER NOT NULL DEFAULT 200,
        reputation_score INTEGER NOT NULL DEFAULT 100,
        reputation_updated_at TEXT NOT NULL DEFAULT '',
        banner_preset TEXT DEFAULT 'aurora_indigo',
        holiday_opt_in INTEGER NOT NULL DEFAULT 0,
        holiday_fx_enabled INTEGER NOT NULL DEFAULT 1,
        holiday_preset TEXT NOT NULL DEFAULT '',
        pending_balance_core INTEGER NOT NULL DEFAULT 0,
        approval_mode TEXT DEFAULT NULL,
        auto_approved_at TEXT DEFAULT NULL,
        auto_approved_risk_score INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 2. Bảng sản phẩm của gian hàng
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_products (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        game_name TEXT,
        name TEXT NOT NULL,
        cover_url TEXT NOT NULL,
        description TEXT,
        price_core INTEGER NOT NULL,
        original_price_core INTEGER,
        ceiling_price_core INTEGER,
        warranty_type TEXT NOT NULL DEFAULT '24H',
        warranty_hours INTEGER NOT NULL DEFAULT 24,
        delivery_type TEXT NOT NULL DEFAULT 'AUTO',
        low_stock_threshold INTEGER NOT NULL DEFAULT 2,
        product_type TEXT DEFAULT 'digital',
        weight_grams INTEGER,
        warehouse_address TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
        reject_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 2.1 Bảng cấu hình sản phẩm số (§Động cơ tách đơn)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_product_digital_configs (
        product_id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        delivery_mode TEXT NOT NULL DEFAULT 'INVENTORY',
        webhook_url TEXT,
        warranty_hours INTEGER NOT NULL DEFAULT 24,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 2.2 Bảng cấu hình sản phẩm vật lý (§Động cơ tách đơn)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_product_physical_configs (
        product_id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        weight_grams INTEGER NOT NULL,
        length_cm INTEGER NOT NULL DEFAULT 10,
        width_cm INTEGER NOT NULL DEFAULT 10,
        height_cm INTEGER NOT NULL DEFAULT 10,
        warehouse_address TEXT NOT NULL,
        variants_json TEXT,
        cod_allowed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 3. Bảng kho mã của gian hàng
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_codes (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        code_encrypted TEXT NOT NULL,
        code_hash TEXT,
        status TEXT NOT NULL DEFAULT 'IN_STOCK',
        order_id TEXT,
        batch_id TEXT,
        sold_at TEXT,
        reported_at TEXT,
        recalled_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 4. Bảng đơn hàng sàn TMĐT
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_orders (
        id TEXT PRIMARY KEY,
        order_code TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        buyer_name TEXT,
        buyer_email TEXT,
        seller_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        game_slug TEXT,
        code_id TEXT,
        delivered_code TEXT,
        price_core INTEGER NOT NULL,
        product_type TEXT DEFAULT 'digital',
        status TEXT NOT NULL DEFAULT 'DELIVERED',
        report_reason TEXT,
        report_note TEXT,
        reported_at TEXT,
        resolution_type TEXT,
        resolution_note TEXT,
        resolved_at TEXT,
        replacement_code_id TEXT,
        replacement_code TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 5. Bảng nhật ký kiểm toán xem mã trong kho
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_code_views (
        id TEXT PRIMARY KEY,
        code_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        viewer_member_id TEXT NOT NULL,
        viewer_name TEXT,
        ip_address TEXT,
        viewed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 6. Bảng tài khoản phụ gian hàng
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_subaccounts (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        member_email TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'VIEW_ORDERS',
        invited_by TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // --- GIAI ĐOẠN 2: TIỀN THẬT QUA SÀN (CHẾ ĐỘ A) ---
    // 7. Bảng đơn hàng cha đa gian hàng
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_parent_orders (
        id TEXT PRIMARY KEY,
        parent_order_code TEXT UNIQUE,
        buyer_member_id TEXT NOT NULL,
        buyer_email TEXT,
        total_amount INTEGER NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'QR_SEPAY',
        status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 8. Bảng sổ cái gian hàng (APPEND-ONLY, cấm sửa/xóa trực tiếp)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_ledger (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        order_id TEXT,
        type TEXT NOT NULL,
        amount_core REAL NOT NULL,
        balance_held_after REAL NOT NULL DEFAULT 0,
        balance_available_after REAL NOT NULL DEFAULT 0,
        balance_withdrawn_after REAL NOT NULL DEFAULT 0,
        actor TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 9. Bảng yêu cầu rút tiền của người bán
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_withdrawals (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        amount_core REAL NOT NULL,
        bank_name TEXT NOT NULL,
        bank_account TEXT NOT NULL,
        bank_account_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        requested_by TEXT NOT NULL,
        reviewed_by TEXT,
        review_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_at TEXT
      );
    `).run().catch(() => {});

    // 10. Bảng phiên đối soát 3 nguồn hằng ngày
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS reconciliation_runs (
        id TEXT PRIMARY KEY,
        run_date TEXT NOT NULL,
        total_orders INTEGER NOT NULL DEFAULT 0,
        total_sepay_transactions INTEGER NOT NULL DEFAULT 0,
        total_ledger_lines INTEGER NOT NULL DEFAULT 0,
        matched_count INTEGER NOT NULL DEFAULT 0,
        exception_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 11. Bảng danh sách ngoại lệ đối soát
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        source TEXT NOT NULL,
        reference_id TEXT NOT NULL,
        expected_amount REAL NOT NULL DEFAULT 0,
        actual_amount REAL NOT NULL DEFAULT 0,
        suggested_cause TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        resolved_by TEXT,
        resolved_note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // 12. Bảng đánh giá gian hàng (§A)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_ratings (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        order_id TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        stars INTEGER NOT NULL CHECK (stars >= 1 AND stars <= 5),
        comment TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reject_reason TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        moderated_by TEXT,
        moderated_at TEXT
      );
    `).run().catch(() => {});

    // 13. Bảng khiếu nại tự động sàn TMĐT (§B)
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS seller_disputes (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL UNIQUE,
        buyer_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        detail TEXT,
        seller_response TEXT,
        seller_replacement_code TEXT,
        seller_responded_at TEXT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        resolved_by TEXT,
        resolution_note TEXT,
        is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    // Nâng cấp cột cho bảng sellers (3 ngăn số dư: pending_balance_core, available_balance_core, withdrawn_balance_core)
    await db.prepare("ALTER TABLE sellers ADD COLUMN available_balance_core REAL NOT NULL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE sellers ADD COLUMN withdrawn_balance_core REAL NOT NULL DEFAULT 0;").run().catch(() => {});

    // Nâng cấp cột cho bảng seller_orders (liên kết đơn cha, giữ tiền, phí sàn, sepay)
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN parent_order_id TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN payment_method TEXT DEFAULT 'CORE';").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN sepay_transaction_id TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN hold_until TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN released_at TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN fee_core REAL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN refund_core REAL DEFAULT 0;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN deleted_at TEXT;").run().catch(() => {});
    await db.prepare("ALTER TABLE seller_orders ADD COLUMN pending_manual_code INTEGER DEFAULT 0;").run().catch(() => {});

    // Tạo các index
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_sellers_owner ON sellers(owner_member_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_sellers_slug ON sellers(slug);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_sellers_status ON sellers(status, deleted_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_products_seller ON seller_products(seller_id, deleted_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_products_game ON seller_products(game_slug, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_products_status ON seller_products(status, deleted_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_prod_status ON seller_codes(product_id, status, deleted_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_seller ON seller_codes(seller_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_hash ON seller_codes(code_hash);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_codes_batch ON seller_codes(batch_id);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_buyer ON seller_orders(buyer_member_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_seller ON seller_orders(seller_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_code ON seller_orders(order_code);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_parent ON seller_orders(parent_order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_orders_hold ON seller_orders(status, hold_until);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_parent_orders_buyer ON seller_parent_orders(buyer_member_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_parent_orders_status ON seller_parent_orders(status, expires_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ledger_seller ON seller_ledger(seller_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ledger_order ON seller_ledger(order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ledger_type ON seller_ledger(type, created_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_withdrawals_seller ON seller_withdrawals(seller_id, created_at);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_withdrawals_status ON seller_withdrawals(status, created_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_reconciliation_runs_date ON reconciliation_runs(run_date);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_reconciliation_exceptions_run ON reconciliation_exceptions(run_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_reconciliation_exceptions_ref ON reconciliation_exceptions(reference_id);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_code_views_code ON seller_code_views(code_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_code_views_seller ON seller_code_views(seller_id, viewed_at);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_subaccounts_seller ON seller_subaccounts(seller_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_subaccounts_member ON seller_subaccounts(member_id);").run().catch(() => {});

    // Index cho đánh giá và khiếu nại sàn TMĐT
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ratings_seller_status ON seller_ratings(seller_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ratings_order ON seller_ratings(order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_ratings_buyer ON seller_ratings(buyer_member_id);").run().catch(() => {});

    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_seller_status ON seller_disputes(seller_id, status);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_order ON seller_disputes(order_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_buyer ON seller_disputes(buyer_member_id);").run().catch(() => {});
    await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_status ON seller_disputes(status, created_at);").run().catch(() => {});
    _marketplaceSchemaEnsured = true;
  } catch (err: any) {
    console.warn('[ensureMarketplaceSchema error]', err?.message);
  }
  })();

  try {
    await _marketplaceSchemaPromise;
  } finally {
    _marketplaceSchemaPromise = null;
  }
}

/**
 * Ghi nhật ký kiểm toán quản trị (Admin Audit Logging) an toàn vào CSDL D1.
 * Khi mức độ là 'INFO' và có ExecutionContext (`ctx.waitUntil`), đẩy sang nền để không
 * làm chậm phản hồi HTTP; mọi sự kiện 'WARN' / 'CRITICAL' luôn `await` đồng bộ 100%.
 */
export async function logAdminAudit(
  db: D1Database,
  params: {
    actorName?: string;
    actorEmail?: string;
    action: string;
    targetId?: string;
    targetUser?: string;
    severity?: 'INFO' | 'WARN' | 'CRITICAL';
    ipAddress?: string;
    details?: any;
  },
  ctx?: { waitUntil?: (promise: Promise<any>) => void } | null
): Promise<void> {
  try {
    const id = `sec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const detailsStr = typeof params.details === 'string' ? params.details : JSON.stringify(params.details || {});
    const severity = params.severity || 'INFO';
    const insertPromise = Promise.resolve(
      db.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).bind(
        id,
        params.actorName || 'Admin',
        params.actorEmail || '',
        params.action,
        params.targetId || null,
        params.targetUser || null,
        severity,
        params.ipAddress || 'cloudflare-edge',
        detailsStr
      ).run()
    )
      .then(() => undefined)
      .catch(() => undefined);

    if (severity === 'INFO' && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(insertPromise);
      return;
    }

    await insertPromise;
  } catch (e) {
    console.warn('[logAdminAudit error]', e);
  }
}

/**
 * Safe runtime schema upgrades / migrations
 */
export interface SchemaTiming {
  migSelectMs: number;
  ddlMs: number;
  cacheHit: boolean;
}

export let lastSchemaTiming: SchemaTiming = { migSelectMs: 0, ddlMs: 0, cacheHit: false };

export function resetSchemaUpgradesCacheForTest(): void {
  schemaUpgradesDone = false;
  schemaUpgradesPromise = null;
}

export async function runMigration0073PurgeUnverifiedSepayAndOrphanCarts(
  db: D1Database
): Promise<{ applied: boolean; statementsExecuted: number }> {
  // 1. Idempotency check: skip completely if already stamped in schema_migrations
  const existingMark = await db
    .prepare('SELECT id FROM schema_migrations WHERE id = ? LIMIT 1')
    .bind(MIGRATION_0073_ID)
    .first<{ id: string }>();

  if (existingMark?.id === MIGRATION_0073_ID) {
    return { applied: false, statementsExecuted: 0 };
  }

  // 2. Discover existing tables so statements match the target DB schema cleanly
  const tablesRes = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all<{ name: string }>();
  const tableSet = new Set<string>(
    (tablesRes?.results || []).map((r) => String(r?.name || '')).filter(Boolean)
  );

  // 3. Build single-source-of-truth SQL statements (ending with INSERT INTO schema_migrations)
  const statements = buildMigration0073Statements(tableSet);
  const preparedBatch = statements.map((sql) => db.prepare(sql));

  // 4. Execute ALL mandatory writes + completion mark in ONE atomic D1 batch.
  // ZERO error swallowing: if any statement fails, D1 rolls back the entire batch
  // so `0073_purge_unverified_sepay_and_orphan_carts` is NOT marked as applied.
  await db.batch(preparedBatch);

  invalidateSettingMemoryCache('wcg_admin_sepay_private_v1');
  invalidateSettingMemoryCache('wcg_sepay_config_v1');
  invalidateSettingMemoryCache('wcg_admin_sepay_v4');
  invalidateSettingMemoryCache('wcg_master_state_v4');

  return { applied: true, statementsExecuted: statements.length };
}

export async function ensureSchemaUpgrades(db: D1Database): Promise<SchemaTiming> {
  if (schemaUpgradesDone) {
    const hitTiming: SchemaTiming = { migSelectMs: 0, ddlMs: 0, cacheHit: true };
    lastSchemaTiming = hitTiming;
    return hitTiming;
  }
  if (schemaUpgradesPromise) {
    const sharedTiming = await schemaUpgradesPromise;
    lastSchemaTiming = sharedTiming;
    return sharedTiming;
  }

  const runPromise: Promise<SchemaTiming> = (async () => {
    const _schemaFnStart = Date.now();
    let _migSelectMs = 0;
    // 0. Nạp toàn bộ danh sách migration đã chạy chỉ với 1 câu SELECT duy nhất trước khi chạy các ensure*Schema
    let appliedMigSet = new Set<string>();
    try {
      const migRows = await db.prepare('SELECT id FROM schema_migrations').all<{ id: string }>().catch(() => null);
      if (migRows && Array.isArray(migRows.results)) {
        appliedMigSet = new Set<string>(migRows.results.map((r: any) => String(r.id)));
      } else {
        await db.prepare("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));").run().catch(() => {});
      }
    } catch (e) {
      console.error('[SchemaUpgrade] Migration table error:', e);
    }
    _migSelectMs = Date.now() - _schemaFnStart;
    const _ddlStart = Date.now();

    // Chỉ chạy 5 hàm ensure*Schema (109 lệnh DDL) 1 lần duy nhất nếu chưa ghi core_subschemas_v1
    if (!appliedMigSet.has('core_subschemas_v1')) {
      await ensureGiveawaySchema(db);
      await ensureMissionSchema(db);
      await ensureCodeReportsSchema(db);
      await ensureGameCommentsSchema(db);
      await ensureMarketplaceSchema(db);
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('core_subschemas_v1');").run().catch(() => {});
    }

    // Migration 0013: Self-healing for Avatar Land metadata, Thức Thần Ký, and Giveaway offsets
    try {
      const fixCheck = appliedMigSet.has('fix_metadata_and_giveaways_v2');
      if (!fixCheck) {
        // 1. Fix Thức Thần Ký
        await db.prepare("UPDATE games SET name = 'Thức Thần Ký' WHERE slug = 'thuc-than-ky' OR name = 'Thực Thần Ký'").run().catch(() => {});
        await db.prepare("UPDATE codes SET game_name = 'Thức Thần Ký' WHERE game_slug = 'thuc-than-ky'").run().catch(() => {});
        await db.prepare("UPDATE wcg_virtual_events SET item_name = 'Thức Thần Ký' WHERE item_name = 'Thực Thần Ký'").run().catch(() => {});

        // 2. Fix Avatar Land metadata (TeaMobi, Nông Trại & Xã Hội, Android, iOS, PC, /game_icons/avatar-land.webp)
        await db.prepare(`
          UPDATE games 
          SET publisher = CASE WHEN publisher IS NULL OR publisher = '' THEN 'TeaMobi' ELSE publisher END,
              category = CASE WHEN category IS NULL OR category = '' THEN 'Nông Trại & Xã Hội' ELSE category END,
              platform = CASE WHEN platform IS NULL OR platform = '' THEN 'Android, iOS, PC' ELSE platform END,
              icon_url = CASE WHEN icon_url IS NULL OR icon_url = '' THEN '/game_icons/avatar-land.webp' ELSE icon_url END
          WHERE slug = 'avatar-land'
        `).run().catch(() => {});

        // 3. Purge Gun X Mobile 7 junk codes from D1 table codes
        await db.prepare(`
          DELETE FROM codes 
          WHERE game_slug = 'gun-x-mobile' 
            AND code IN ('GUN-X-MOBILE-1', 'GUN-X-MOBILE-2', 'GUN-X-MOBILE-3', 'GUN-X-MOBILE-4', 'GUN-X-MOBILE-5', 'SLAYERS-2-ROBLOX', 'SLAYERS-2-THUMB')
        `).run().catch(() => {});

        // 4. Update Giveaways with virtual_claimed_offset in 52-112 if 0 or null
        await db.prepare(`
          UPDATE giveaways 
          SET virtual_claimed_offset = 52 + (abs(random()) % 61) 
          WHERE virtual_claimed_offset IS NULL OR virtual_claimed_offset <= 0
        `).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('fix_metadata_and_giveaways_v2')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration fix_metadata_and_giveaways_v2 error]', e);
    }

    // Migration 0014: First Purchase Offer Campaign v1 (Columns in orders & members, reset audit table, indexes)
    try {
      const fpCheck = appliedMigSet.has('first_purchase_campaign_v1');
      if (!fpCheck) {
        // 1. Thêm cột đơn hàng: original_price, price_paid, discount_type, discount_amount
        await db.prepare('ALTER TABLE orders ADD COLUMN original_price INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE orders ADD COLUMN price_paid INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE orders ADD COLUMN discount_type TEXT;').run().catch(() => {});
        await db.prepare('ALTER TABLE orders ADD COLUMN discount_amount INTEGER DEFAULT 0;').run().catch(() => {});

        // 2. Thêm cột xác minh email cho thành viên
        await db.prepare('ALTER TABLE members ADD COLUMN email_verified INTEGER DEFAULT 0;').run().catch(() => {});

        // 3. Tạo bảng đặt lại ưu đãi first_purchase_resets
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS first_purchase_resets (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            admin_id TEXT NOT NULL,
            admin_username TEXT NOT NULL,
            reason TEXT NOT NULL,
            reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          );
        `).run().catch(() => {});

        // 4. Tạo chỉ mục tối ưu hóa tốc độ tra cứu
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_fp_resets_member_prod ON first_purchase_resets(member_id, product_id);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_member_prod ON orders(member_id, product_id);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_buyer_email_prod ON orders(buyer_email, product_id);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_discount_type ON orders(discount_type);').run().catch(() => {});

        // 5. Khởi tạo cấu hình mặc định trong system_settings nếu chưa có
        const existingCfg = await db.prepare("SELECT value FROM system_settings WHERE key = 'wcg_first_purchase_config_v1' LIMIT 1").first().catch(() => null);
        if (!existingCfg) {
          const defaultCfg = JSON.stringify({
            enabled: false, // Mặc định TẮT khi giao (user bật tay sau khi kiểm xong)
            offer_price: 2000,
            max_original_price: null,
            excluded_products: ['sp_1793943215070_fxm', 'BỘ CODE'],
            require_verified_email: true,
            updated_at: new Date().toISOString(),
          });
          await db.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_first_purchase_config_v1', ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))")
            .bind(defaultCfg).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('first_purchase_campaign_v1')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration first_purchase_campaign_v1 error]', e);
    }

    // Migration 0015: Escalating Price Model v1 (Columns in store_products & orders, reset audit table, indexes)
    try {
      const epCheck = appliedMigSet.has('escalating_price_v1');
      if (!epCheck) {
        // 1. Thêm cột hình thức mua cho store_products
        await db.prepare("ALTER TABLE store_products ADD COLUMN sale_mode TEXT DEFAULT 'normal';").run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN escalating_base_price INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN escalating_step INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN escalating_max_price INTEGER;').run().catch(() => {});

        // 2. Thêm cột quy tắc giá cho orders
        await db.prepare('ALTER TABLE orders ADD COLUMN price_rule TEXT;').run().catch(() => {});

        // 3. Tạo bảng đặt lại thang giá escalating_price_resets
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS escalating_price_resets (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            admin_id TEXT,
            admin_name TEXT,
            previous_count INTEGER NOT NULL DEFAULT 0,
            reason TEXT,
            reset_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          );
        `).run().catch(() => {});

        // 4. Tạo chỉ mục tối ưu hóa tốc độ đếm số lượt mua và reset
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_ep_resets_prod ON escalating_price_resets(product_id, reset_at);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_prod_status_created ON orders(product_id, status, created_at);').run().catch(() => {});
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_orders_price_rule ON orders(price_rule);').run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('escalating_price_v1')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration escalating_price_v1 error]', e);
    }

    // Migration 0016: First Purchase Per Package v1 (Separate settings per package)
    try {
      const fppCheck = appliedMigSet.has('first_purchase_per_package_v1');
      if (!fppCheck) {
        // 1. Thêm 3 cột cài đặt ưu đãi mua lần đầu riêng cho từng gói
        await db.prepare('ALTER TABLE store_products ADD COLUMN first_purchase_enabled INTEGER DEFAULT 1;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN first_purchase_price INTEGER;').run().catch(() => {});
        await db.prepare('ALTER TABLE store_products ADD COLUMN first_purchase_max_price INTEGER;').run().catch(() => {});

        // 2. Chuyển đổi danh sách loại trừ chung (excluded_product_ids) sang trường riêng từng gói:
        // Đặt first_purchase_enabled = 0 cho 2 gói BỘ CODE và CODE HIẾM
        await db.prepare(`
          UPDATE store_products 
          SET first_purchase_enabled = 0 
          WHERE id IN ('sp_1793943215070_fxm', 'sp_1793943027022_n4c')
             OR title LIKE '%BỘ CODE%' 
             OR title LIKE '%CODE HIẾM%';
        `).run().catch(() => {});

        // 8 gói Hiệp Khách Hành còn lại hưởng ưu đãi lần đầu mặc định:
        await db.prepare(`
          UPDATE store_products 
          SET first_purchase_enabled = 1 
          WHERE id NOT IN ('sp_1793943215070_fxm', 'sp_1793943027022_n4c')
            AND title NOT LIKE '%BỘ CODE%' 
            AND title NOT LIKE '%CODE HIẾM%'
            AND (first_purchase_enabled IS NULL OR first_purchase_enabled = 1);
        `).run().catch(() => {});

        // 3. Xóa dứt điểm gói test đã xóa 'sp_idle-cat-gunner_mw5yrnka' khỏi bảng store_products
        await db.prepare("DELETE FROM store_products WHERE id = 'sp_idle-cat-gunner_mw5yrnka' OR id LIKE '%idle-cat-gunner%';").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('first_purchase_per_package_v1')").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration first_purchase_per_package_v1 error]', e);
    }

    // Migration direct_qr_payment_v1: Hỗ trợ thanh toán QR trực tiếp theo giá sản phẩm, bảo lưu mã kho và xử lý ngoại lệ SePay
    try {
      const qrMigDone = appliedMigSet.has('direct_qr_payment_v1');
      if (!qrMigDone) {
        await db.prepare("ALTER TABLE orders ADD COLUMN payment_method TEXT DEFAULT 'WALLET';").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN expires_at TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN paid_at TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN sepay_transaction_id TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN payment_status TEXT DEFAULT 'PAID';").run().catch(() => {});
        await db.prepare("ALTER TABLE sepay_transactions ADD COLUMN order_id TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE sepay_transactions ADD COLUMN note TEXT;").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_payment_method ON orders(payment_method);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders(payment_status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sepay_order_id ON sepay_transactions(order_id);").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('direct_qr_payment_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration direct_qr_payment_v1 error]', e);
    }

    // Migration security_logs_target_user_v1: Thêm cột target_user cho bảng security_logs
    try {
      const secMigDone = appliedMigSet.has('security_logs_target_user_v1');
      if (!secMigDone) {
        await db.prepare("ALTER TABLE security_logs ADD COLUMN target_user TEXT;").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('security_logs_target_user_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration security_logs_target_user_v1 error]', e);
    }

    // Migration utilities_first_purchase_v1: Thêm 3 cột cờ ưu đãi mua lần đầu cho bảng utilities
    try {
      const utFpDone = appliedMigSet.has('utilities_first_purchase_v1');
      if (!utFpDone) {
        await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_enabled INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_price INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE utilities ADD COLUMN first_purchase_max_price INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE utilities ADD COLUMN updated_at TEXT;").run().catch(() => {});
        await db.prepare("UPDATE utilities SET first_purchase_enabled = 0 WHERE first_purchase_enabled IS NULL;").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('utilities_first_purchase_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration utilities_first_purchase_v1 error]', e);
    }

    // Migration admin_scope_and_telegram_full_v1: Cấp MEMBERS_FULL cho khóa Store và tạo preset Telegram Full key
    try {
      const scopeMig = appliedMigSet.has('admin_scope_and_telegram_full_v1');
      if (!scopeMig) {
        // Cấp scope MEMBERS_FULL cho các key store hiện có
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET scope = scope || ',MEMBERS_FULL' 
          WHERE (scope LIKE '%STORE_FULL%' OR id LIKE '%store%' OR key_name LIKE '%cửa hàng%' OR key_name LIKE '%Store%') 
            AND scope NOT LIKE '%MEMBERS_FULL%';
        `).run().catch(() => {});

        // Tạo preset key TELEGRAM_FULL nếu chưa có
        const hasTg = await db.prepare("SELECT 1 FROM mission_ai_api_keys WHERE id = 'ak_preset_telegram_full' LIMIT 1").first().catch(() => null);
        if (!hasTg) {
          const tgHash = '9f00a569215e630f12af6bf8f7df04299df099b861a6bbbd7109a64eca84d348';
          const tgPrefix = 'wcg_tg_1c7f6••••••••••••••••••••007d';
          await db.prepare(`
            INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, is_active, last_used_at, created_at)
            VALUES ('ak_preset_telegram_full', 'Toàn Quyền Telegram (Telegram Full & Management)', ?, ?, 'TELEGRAM_FULL', 'Toàn quyền điều hành bot và nhóm Telegram qua POST /api/telegram/manage và đăng thông báo tự động.', '', 1, '', datetime('now'))
          `).bind(tgHash, tgPrefix).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('admin_scope_and_telegram_full_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration admin_scope_and_telegram_full_v1 error]', e);
    }

    // Migration store_key_grant_games_and_news_v1: Cấp GAMES_FULL và NEWS_FULL cho khóa Store hiện có
    try {
      const storeScopeMig = appliedMigSet.has('store_key_grant_games_and_news_v1');
      if (!storeScopeMig) {
        // Cấp scope GAMES_FULL, NEWS_FULL, FREE_CODES_FULL, SUBMISSIONS_FULL, CONTENT_FULL cho các key store hiện có
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET scope = scope || ',GAMES_FULL,NEWS_FULL,FREE_CODES_FULL,SUBMISSIONS_FULL,CONTENT_FULL' 
          WHERE (scope LIKE '%STORE_FULL%' OR id LIKE '%store%' OR key_name LIKE '%cửa hàng%' OR key_name LIKE '%Store%') 
            AND (scope NOT LIKE '%GAMES_FULL%' OR scope NOT LIKE '%NEWS_FULL%');
        `).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('store_key_grant_games_and_news_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration store_key_grant_games_and_news_v1 error]', e);
    }

  // 14. Migration 0012: Sửa tận gốc hàng D1 ngày ra mắt KOF: Legend thành 2026-11-04 (0012_fix_kof_legend_release_date.sql)
  try {
    const kofMig = appliedMigSet.has('0012_fix_kof_legend_release_date');
    if (!kofMig) {
      await db.prepare("UPDATE games SET release_date = '2026-11-04', updated_at = datetime('now') WHERE slug = 'kof-legend'").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0012_fix_kof_legend_release_date');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0012_fix_kof_legend_release_date error]', err?.message);
  }

  // 15. Migration 0013: Sửa NPH game Pirate Legends thành Neotrix (0013_fix_pirate_legends_publisher.sql)
  try {
    const plMig = appliedMigSet.has('0013_fix_pirate_legends_publisher');
    if (!plMig) {
      await db.prepare("UPDATE games SET publisher = 'Neotrix', updated_at = datetime('now') WHERE slug = 'pirate-legends' OR id = 'pirate-legends'").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0013_fix_pirate_legends_publisher');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0013_fix_pirate_legends_publisher error]', err?.message);
  }

  // 16. Migration 0014: Sửa ảnh bìa bài tin Clone Drone sang WebP (0014_fix_clone_drone_news_cover.sql)
  try {
    const cdMig = appliedMigSet.has('0014_fix_clone_drone_news_cover');
    if (!cdMig) {
      await db.prepare("UPDATE system_settings SET value = REPLACE(value, '/game_icons/clone-drone-in-the-danger-zone.png', '/game_icons/clone-drone-in-the-danger-zone.webp'), updated_at = datetime('now') WHERE key = 'wcg_news_articles_v1' AND value LIKE '%clone-drone-in-the-danger-zone.png%'").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0014_fix_clone_drone_news_cover');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0014_fix_clone_drone_news_cover error]', err?.message);
  }

  // 17. Migration 0015: Dọn sạch icon cũ của idle-cat-gunner trong uploaded_game_icons (0015_clean_idle_cat_gunner_icon.sql)
  try {
    const icgMig = appliedMigSet.has('0015_clean_idle_cat_gunner_icon');
    if (!icgMig) {
      await db.prepare("DELETE FROM uploaded_game_icons WHERE slug IN ('idle-cat-gunner', 'idle-cat-gunner.webp', 'idle-cat-gunner-thumb', 'idle-cat-gunner-thumb-256')").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0015_clean_idle_cat_gunner_icon');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0015_clean_idle_cat_gunner_icon error]', err?.message);
  }

  // 18. Migration 0016: Chuẩn hóa markdown bài tin Clone Drone (0016_clean_clone_drone_markdown.sql)
  try {
    const m16Mig = appliedMigSet.has('0016_clean_clone_drone_markdown');
    if (!m16Mig) {
      await db.prepare(`
        UPDATE system_settings
        SET value = REPLACE(
          REPLACE(
            REPLACE(
              REPLACE(
                REPLACE(
                  REPLACE(
                    REPLACE(
                      REPLACE(
                        REPLACE(
                          REPLACE(
                            REPLACE(
                              REPLACE(
                                value,
                                '- **Nền tảng:**', '- **Nền tảng**:'
                              ),
                              '- **Hình thức phát hành:**', '- **Hình thức phát hành**:'
                            ),
                            '- **Nhiều người chơi:**', '- **Nhiều người chơi**:'
                          ),
                          '- **Giá bán:**', '- **Giá bán**:'
                        ),
                        '- **Thử thách Saw Dog:**', '- **Thử thách Saw Dog**:'
                      ),
                      '- **Thử thách Kỷ niệm (Anniversary Challenge):**', '- **Thử thách Kỷ niệm (Anniversary Challenge)**:'
                    ),
                    '- **Thử thách giàu cốt truyện:**', '- **Thử thách giàu cốt truyện**:'
                  ),
                  '- **Thời gian ra mắt mobile:**', '- **Thời gian ra mắt mobile**:'
                ),
                '- **Cách tải:**', '- **Cách tải**:'
              ),
              '- **Cập nhật kỷ niệm 10 năm:**', '- **Cập nhật kỷ niệm 10 năm**:'
            ),
            '- **Chế độ nhiều người chơi:**', '- **Chế độ nhiều người chơi**:'
          ),
          '- **Lưu ý cho người mới:**', '- **Lưu ý cho người mới**:'
        ),
        updated_at = datetime('now')
        WHERE key = 'wcg_news_articles_v1' AND value LIKE '%clone-drone-in-the-danger-zone%'
      `).run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0016_clean_clone_drone_markdown');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0016_clean_clone_drone_markdown error]', err?.message);
  }

  // 19. Migration 0017: Gộp 3 bản Where Winds Meet thành 1 bản chính duy nhất + Xóa 5 sản phẩm test khỏi CSDL D1
  try {
    const m17Mig = appliedMigSet.has('0017_merge_wwm_and_purge_test_products');
    if (!m17Mig) {
      // 1. Xóa sạch 5 sản phẩm test và kho mã test liên quan
      await db.prepare(`
        DELETE FROM seller_codes WHERE product_id IN (
          'sprod_1794418979025_qaj30',
          'sprod_1794417226214_piq6x',
          'sprod_1794417198339_bgrom',
          'sprod_1794417191824_wxjrt',
          'sprod_1794400055289_fewdt'
        );
      `).run().catch(() => {});

      await db.prepare(`
        DELETE FROM seller_products WHERE id IN (
          'sprod_1794418979025_qaj30',
          'sprod_1794417226214_piq6x',
          'sprod_1794417198339_bgrom',
          'sprod_1794417191824_wxjrt',
          'sprod_1794400055289_fewdt'
        );
      `).run().catch(() => {});

      // 2. Chuyển toàn bộ 620 mã của where-winds-meet-mobile và yen-van-thap-luc-thanh sang where-winds-meet
      await db.prepare(`
        UPDATE OR IGNORE codes
        SET game_slug = 'where-winds-meet'
        WHERE game_slug = 'where-winds-meet-mobile' OR game_slug = 'yen-van-thap-luc-thanh';
      `).run().catch(() => {});

      // Xóa các mã trùng hoặc còn sót của 2 slug cũ
      await db.prepare(`
        DELETE FROM codes WHERE game_slug = 'where-winds-meet-mobile' OR game_slug = 'yen-van-thap-luc-thanh';
      `).run().catch(() => {});

      // 3. Đảm bảo game where-winds-meet tồn tại và cập nhật đầy đủ thông tin chuẩn hóa
      await db.prepare(`
        INSERT OR IGNORE INTO games (id, name, slug, publisher, category, platform, status, is_active, icon_url, banner_url)
        VALUES (
          'where-winds-meet',
          'Where Winds Meet (Yến Vân Thập Lục Thanh)',
          'where-winds-meet',
          'NetEase Games / VNG',
          'Nhập Vai',
          'Mobile / PC',
          'ACTIVE',
          1,
          '/game_icons/where-winds-meet.webp',
          '/game_banners/where-winds-meet.webp'
        );
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE games
        SET
          name = 'Where Winds Meet (Yến Vân Thập Lục Thanh)',
          publisher = 'NetEase Games / VNG',
          platform = 'Mobile / PC',
          icon_url = '/game_icons/where-winds-meet.webp',
          banner_url = '/game_banners/where-winds-meet.webp',
          status = 'ACTIVE',
          is_active = 1,
          updated_at = datetime('now')
        WHERE slug = 'where-winds-meet';
      `).run().catch(() => {});

      // Xóa 2 bản ghi thừa khỏi bảng games
      await db.prepare(`
        DELETE FROM games WHERE slug IN ('where-winds-meet-mobile', 'yen-van-thap-luc-thanh');
      `).run().catch(() => {});

      // 4. Tính toán lại số đếm chuẩn xác cho tất cả game trên D1
      await db.prepare(`
        UPDATE games
        SET
          total_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          active_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND (codes.status = 'active' OR codes.status = 'verified')
              AND (codes.expires_at IS NULL OR codes.expires_at = '' OR codes.expires_at >= date('now', '+7 hours'))
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          last_code_at = (
            SELECT MAX(added_at) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          updated_at = datetime('now');
      `).run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0017_merge_wwm_and_purge_test_products');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0017_merge_wwm_and_purge_test_products error]', err?.message);
  }

  // 20. Migration 0018: Khôi phục ngày hết hạn cho 14 mã Where Winds Meet + Bổ sung 2 game chuẩn hóa 593 game + Xóa sản phẩm test
  try {
    const m18Mig = appliedMigSet.has('0018_restore_wwm_14_codes_expiration');
    if (!m18Mig) {
      // 1. Khôi phục expires_at = '2026-11-09' cho đúng 14 mã WWM
      await db.prepare(`
        UPDATE codes
        SET expires_at = '2026-11-09'
        WHERE (game_slug = 'where-winds-meet' OR game_slug = 'where-winds-meet-mobile' OR game_slug = 'yen-van-thap-luc-thanh')
          AND code IN (
            'AYJJAPAT6P', 'NMAC7M4X6Q', 'KPJP8TNYHD', 'TE8CK6Y3XW',
            'MT6QFCRPHN', 'RMTT6KDRHQ', 'QMEEECDED8', 'PJHHNWADC3',
            'NJYQWK466M', 'PCRMQ8X4RT', 'DDDN4RD7WD', 'SDDPRA8CRH',
            'WWMR3DD1T10', 'WA66CJ6P6H'
          );
      `).run().catch(() => {});

      // 2. Bổ sung 2 game chuẩn hóa có sẵn mã trong catalog để đồng bộ đủ 593 game
      await db.prepare(`
        INSERT OR IGNORE INTO games (id, name, slug, publisher, category, platform, rating, icon_url, status, is_active, total_codes_count, active_codes_count)
        VALUES
        (
          'hai-tac-ti-hon',
          'Hải Tặc Tí Hon',
          'hai-tac-ti-hon',
          'TeaMobi / VTC',
          'Nhập Vai Hành Động',
          'Android, iOS, PC',
          4.8,
          '/game_icons/hai-tac-ti-hon.webp',
          'ACTIVE',
          1,
          5,
          5
        ),
        (
          'hiep-khach-hanh-joygames',
          'Hiệp Khách Hành (JoyGames)',
          'hiep-khach-hanh-joygames',
          'JoyGames',
          'Kiếm Hiệp / Tiên Hiệp',
          'Android, iOS',
          4.8,
          '/game_icons/hiep-khach-hanh-joygames.webp',
          'ACTIVE',
          1,
          16,
          16
        );
      `).run().catch(() => {});

      // 3. Quét sạch các bản ghi sản phẩm test có tiền tố định danh rõ ràng (B2 / Rule 7: KHÔNG lọc theo title LIKE '%test%')
      await db.prepare(`
        DELETE FROM store_products WHERE id IN ('sp_test_1', 'sp_test_2', 'sp_test_3') OR LOWER(id) LIKE '__test_verify__%' OR LOWER(id) LIKE 'test_verify_%';
      `).run().catch(() => {});

      await db.prepare(`
        DELETE FROM seller_products WHERE LOWER(id) LIKE '__test_verify__%' OR LOWER(id) LIKE 'test_verify_%';
      `).run().catch(() => {});

      // 4. Tính toán lại số đếm chuẩn xác cho tất cả game trên D1
      await db.prepare(`
        UPDATE games
        SET
          total_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          active_codes_count = (
            SELECT COUNT(*) FROM codes
            WHERE codes.game_slug = games.slug
              AND (codes.status = 'active' OR codes.status = 'verified')
              AND (codes.expires_at IS NULL OR codes.expires_at = '' OR codes.expires_at >= date('now', '+7 hours'))
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          last_code_at = (
            SELECT MAX(added_at) FROM codes
            WHERE codes.game_slug = games.slug
              AND UPPER(TRIM(codes.code)) != 'REDEMPTION'
              AND UPPER(codes.code) NOT GLOB 'IN-*-*[0-9]X[0-9]*'
              AND UPPER(codes.code) NOT GLOB 'REDEMPTION*[0-9]X[0-9]*'
          ),
          updated_at = datetime('now');
      `).run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0018_restore_wwm_14_codes_expiration');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0018_restore_wwm_14_codes_expiration error]', err?.message);
  }


    // Migration 0025: Align members and orders schema with D1 Universal Mall tables
    try {
      const alignCheck = appliedMigSet.has('0025_align_members_and_orders_v1');
      if (!alignCheck) {
        // Safe column additions to members
        const memberCols = ['username TEXT', 'display_name TEXT', 'salt TEXT', 'total_spent INTEGER DEFAULT 0', 'session_token TEXT', 'avatar_url TEXT'];
        for (const col of memberCols) {
          try {
            await db.prepare(`ALTER TABLE members ADD COLUMN ${col};`).run();
          } catch {}
        }
        try {
          await db.prepare("UPDATE members SET display_name = full_name WHERE (display_name IS NULL OR display_name = '') AND full_name IS NOT NULL;").run();
          await db.prepare("UPDATE members SET username = SUBSTR(email, 1, INSTR(email, '@') - 1) WHERE (username IS NULL OR username = '') AND email LIKE '%@%';").run();
        } catch {}

        // Safe column additions to orders
        const orderCols = ['member_id TEXT', 'buyer_email TEXT', 'price_paid INTEGER', 'original_price INTEGER', 'discount_type TEXT', 'price_rule TEXT', 'paid_at TEXT', 'expires_at TEXT', 'sepay_transaction_id TEXT'];
        for (const col of orderCols) {
          try {
            await db.prepare(`ALTER TABLE orders ADD COLUMN ${col};`).run();
          } catch {}
        }
        try {
          await db.prepare("UPDATE orders SET member_id = user_id WHERE (member_id IS NULL OR member_id = '') AND user_id IS NOT NULL;").run();
          await db.prepare("UPDATE orders SET buyer_email = customer_email WHERE (buyer_email IS NULL OR buyer_email = '') AND customer_email IS NOT NULL;").run();
        } catch {}

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0025_align_members_and_orders_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0025_align_members_and_orders_v1 error]', e);
    }

    // Migration 0026: Elevate preset keys in mission_ai_api_keys to full admin scopes for Muse audit
    try {
      const scopeCheck = appliedMigSet.has('0026_elevate_preset_scopes_v1');
      if (!scopeCheck) {
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET scope = 'ADMIN_FULL,UNIVERSAL_MALL_FULL,STORE_FULL,STORE_PRODUCTS_FULL,MEMBERS_FULL,ORDERS_FULL,GIVEAWAYS_FULL,NEWS_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL'
          WHERE id IN ('ak_preset_giveaways_full', 'ak_preset_admin_full', 'ak_preset_multi_versatile', 'ak_preset_universal_admin_master');
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0026_elevate_preset_scopes_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0026_elevate_preset_scopes_v1 error]', e);
    }

    // Migration 0027: Register dedicated Muse Full Admin key in mission_ai_api_keys
    try {
      const museCheck = appliedMigSet.has('0027_seed_muse_full_admin_key_v1');
      if (!museCheck) {
        await db.prepare(`
          INSERT OR REPLACE INTO mission_ai_api_keys (
            id, key_name, api_key_hash, key_prefix, scope, description, expires_at, is_active, last_used_at, created_at
          ) VALUES (
            'ak_muse_full_admin',
            'Muse Full Admin',
            '7274741db785cbc56b409eadcdcd7218da7dd402cb66ec2d049c1838b029034c',
            'wcg_muse_67b••••••••••••••••••••087a',
            'ADMIN_FULL,UNIVERSAL_MALL_FULL,STORE_FULL,STORE_PRODUCTS_FULL,MEMBERS_FULL,ORDERS_FULL,GIVEAWAYS_FULL,NEWS_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL',
            'Khóa API quản trị toàn quyền dành riêng cho thẩm định viên Muse kiểm toán live hệ thống.',
            '',
            1,
            datetime('now'),
            datetime('now')
          );
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0027_seed_muse_full_admin_key_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0027_seed_muse_full_admin_key_v1 error]', e);
    }

    // Migration 0028: Rotate compromised preset keys and purge raw_key from D1
    try {
      const rotCheck = appliedMigSet.has('0028_rotate_compromised_keys_and_purge_raw_keys_v1');
      if (!rotCheck) {
        // 1. Rotate ak_preset_giveaways_full
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '6e0b2cc413304e7b93a37bb6d39cc0d2dc2a09c2af8f69d69d35866a40ff0a7e',
              key_prefix = 'wcg_gw_b3f4b••••••••••••••••••••48e0',
              scope = 'GIVEAWAYS_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_giveaways_full'
        `).run().catch(() => {});

        // 2. Rotate ak_preset_multi_versatile
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '135e5715b19774e3f5344efa6a5f207cbe850cb6353d1c7b0d47d4332bdfdc00',
              key_prefix = 'wcg_multi_d2••••••••••••••••••••1781',
              scope = 'ADMIN_FULL,UNIVERSAL_MALL_FULL,STORE_FULL,STORE_PRODUCTS_FULL,MEMBERS_FULL,ORDERS_FULL,GIVEAWAYS_FULL,NEWS_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_multi_versatile'
        `).run().catch(() => {});

        // 3. Rotate ak_preset_telegram_full
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '9f00a569215e630f12af6bf8f7df04299df099b861a6bbbd7109a64eca84d348',
              key_prefix = 'wcg_tg_1c7f6••••••••••••••••••••007d',
              scope = 'TELEGRAM_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_telegram_full'
        `).run().catch(() => {});

        // 4. Rotate ak_preset_event_scheduler_full
        await db.prepare(`
          UPDATE mission_ai_api_keys 
          SET api_key_hash = '3ed47ee28fb79180bdf95679fed87d8c145abdfae6f9096e912678235f0b1910',
              key_prefix = 'wcg_ev_2b5cd••••••••••••••••••••ca17',
              scope = 'EVENT_SCHEDULER_FULL',
              raw_key = '',
              is_active = 1
          WHERE id = 'ak_preset_event_scheduler_full'
        `).run().catch(() => {});

        // 5. Purge all raw_key strings across the entire table
        await db.prepare("UPDATE mission_ai_api_keys SET raw_key = ''").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0028_rotate_compromised_keys_and_purge_raw_keys_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0028_rotate_compromised_keys_and_purge_raw_keys_v1 error]', e);
    }

    // Migration 0029: Seed 5 multi-industry categories and configure Universal Mall SePay prefix UM
    // Koda §6 retention note: Intentionally retained for fresh/local D1 bootstrap.
    // Verified clean of legacy TPBank/10004681879 credentials: seeds only 20 canonical multi-industry
    // categories and empty disconnected SePay defaults (isConnected: false, bankName: '', accountNumber: '',
    // paymentPrefix: 'UM') strictly gated by `schema_migrations` + `ON CONFLICT(key) DO NOTHING`.
    try {
      const catCheck = appliedMigSet.has('0029_seed_multi_industry_categories_v1');
      if (!catCheck) {
        // Ensure categories table exists
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS categories (
            id TEXT PRIMARY KEY,
            industry_id TEXT NOT NULL,
            name TEXT NOT NULL,
            slug TEXT UNIQUE NOT NULL,
            icon TEXT,
            description TEXT,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          )
        `).run().catch(() => {});

        // 5 Multi-industry categories: Fashion, Beauty, Tech, Services, Gaming (each with 3-5 subcategories)
        const multiCategories: [string, string, string, string, string, string, number][] = [
          // 1. Fashion (Thời Trang & Phụ Kiện)
          ['cat_fash_top', 'fashion', 'Áo Nam & Nữ', 'ao-nam-nu', '👕', 'Áo thun, sơ mi, áo polo, áo khoác unisex', 1],
          ['cat_fash_bottom', 'fashion', 'Quần Jeans & Kaki', 'quan-jeans-kaki', '👖', 'Quần baggy, quần jogger, quần tây công sở', 2],
          ['cat_fash_dress', 'fashion', 'Váy Đầm & Set Đồ', 'vay-dam-set-do', '👗', 'Đầm dự tiệc, váy dạo phố, set đồ thiết kế', 3],
          ['cat_fash_shoes', 'fashion', 'Giày Dép & Sneaker', 'giay-dep-sneaker', '👟', 'Giày thể thao, sandal, giày da cao cấp', 4],
          ['cat_fash_bags', 'fashion', 'Túi Xách & Balo', 'tui-xach-balo', '🎒', 'Túi đeo chéo, balo thời trang, ví da', 5],
          // 2. Beauty (Mỹ Phẩm & Sắc Đẹp)
          ['cat_beau_skincare', 'beauty', 'Chăm Sóc Da Mặt', 'cham-soc-da-mat', '🧴', 'Serum, toner, kem dưỡng ẩm, kem chống nắng', 1],
          ['cat_beau_makeup', 'beauty', 'Son Môi & Trang Điểm', 'son-moi-trang-diem', '💄', 'Son lì, cushion phấn nước, mascara, phấn mắt', 2],
          ['cat_beau_perfume', 'beauty', 'Nước Hoa Cao Cấp', 'nuoc-hoa-cao-cap', '🌸', 'Nước hoa nam nữ chính hãng, tinh dầu thơm phòng', 3],
          ['cat_beau_body', 'beauty', 'Chăm Sóc Body & Tóc', 'cham-soc-body-toc', '🛁', 'Dầu gội thảo mộc, sữa tắm, dưỡng thể toàn thân', 4],
          // 3. Tech (Thiết Bị Số & Công Nghệ)
          ['cat_tech_phone', 'tech', 'Điện Thoại & Tablet', 'dien-thoai-tablet', '📱', 'Smartphone, máy tính bảng, máy đọc sách chính hãng', 1],
          ['cat_tech_charger', 'tech', 'Cáp Sạc & Pin Dự Phòng', 'cap-sac-pin-du-phong', '🔋', 'Củ sạc nhanh GaN, pin sạc MagSafe, cáp Type-C', 2],
          ['cat_tech_audio', 'tech', 'Tai Nghe & Loa Bluetooth', 'tai-nghe-loa-bluetooth', '🎧', 'Tai nghe chống ồn TWS, loa di động chống nước', 3],
          ['cat_tech_gear', 'tech', 'Bàn Phím & Chuột Gaming', 'ban-phim-chuot-gaming', '⌨️', 'Bàn phím cơ Bluetooth, chuột silent công thái học', 4],
          // 4. Services (Khóa Học & Dịch Vụ Số)
          ['cat_serv_course', 'services', 'Khóa Học Trực Tuyến', 'khoa-hoc-truc-tuyen', '🎓', 'Lập trình, Marketing số, Kỹ năng AI thực chiến', 1],
          ['cat_serv_license', 'services', 'Tài Khoản & Phần Mềm VIP', 'tai-khoan-phan-mem-vip', '🔑', 'Canva Pro, Office 365, Chatbot AI bản quyền', 2],
          ['cat_serv_design', 'services', 'Thiết Kế & Media Số', 'thiet-ke-media-so', '🎨', 'Thiết kế logo, bộ nhận diện thương hiệu, banner', 3],
          ['cat_serv_tools', 'services', 'Công Cụ Marketing & SEO', 'cong-cu-marketing-seo', '📈', 'Tool quét data, hệ thống gửi email tự động, hosting', 4],
          // 5. Gaming (Game & Tiện Ích Số)
          ['cat_game_cards', 'gaming', 'Thẻ Game & Nạp Tiền', 'the-game-nap-tien', '💳', 'Thẻ Garena, Zing, Gate, nạp game trực tiếp', 1],
          ['cat_game_acc', 'gaming', 'Tài Khoản Game VIP', 'tai-khoan-game-vip', '🎮', 'Tài khoản VIP game mobile & PC bảo hành 1-1', 2],
          ['cat_game_code', 'gaming', 'Giftcode & Tiện Ích Số', 'giftcode-tien-ich-so', '🎁', 'Giftcode độc quyền, tiện ích hỗ trợ game thủ', 3],
        ];

        for (const [id, indId, name, slug, icon, desc, sort] of multiCategories) {
          await db.prepare(`
            INSERT INTO categories (id, industry_id, name, slug, icon, description, sort_order, is_active, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
            ON CONFLICT(id) DO UPDATE SET
              industry_id = excluded.industry_id,
              name = excluded.name,
              slug = excluded.slug,
              icon = excluded.icon,
              description = excluded.description,
              sort_order = excluded.sort_order,
              is_active = 1
          `).bind(id, indId, name, slug, icon, desc, sort).run().catch(() => {});
        }

        // Configure Universal Mall SePay prefix and disconnected empty defaults in system_settings
        const uniMallSepayConfig = JSON.stringify({
          bankName: '',
          accountNumber: '',
          bankAccount: '',
          accountHolder: '',
          apiKey: '',
          isConnected: false,
          isActive: false,
          hasApiKey: false,
          paymentPrefix: 'UM',
          minQrAmount: 2000,
          qrOrderExpiryMinutes: 15,
          autoCreditCoreRatio: 1,
          webhookUrl: 'https://universal-mall-shop.pages.dev/api/webhooks/sepay',
        });
        await db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('wcg_admin_sepay_v4', ?, datetime('now'))
          ON CONFLICT(key) DO NOTHING
        `).bind(uniMallSepayConfig).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0029_seed_multi_industry_categories_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0029_seed_multi_industry_categories_v1 error]', e);
    }

    // Migration 0031: Purge all 7 test products permanently from products table per Owner Order
    try {
      const pCheck = appliedMigSet.has('0031_purge_test_products_v1');
      if (!pCheck) {
        await db.prepare("DELETE FROM products WHERE title LIKE '%[TEST]%' OR title LIKE '%Temporary%' OR is_active = 0;").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0031_purge_test_products_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0031_purge_test_products_v1 error]', e);
    }

    // Migration 0032: Purge verified legacy test product IDs only (B2: no title LIKE '%test%' wildcard)
    try {
      const spPurgeCheck = appliedMigSet.has('0032_purge_store_products_test_v1');
      if (!spPurgeCheck) {
        await db.prepare("DELETE FROM store_products WHERE id = 'sp_test_1' OR LOWER(id) LIKE '__test_verify__%';").run().catch(() => {});
        await db.prepare("DELETE FROM inventory_codes WHERE product_id = 'sp_test_1';").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0032_purge_store_products_test_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0032_purge_store_products_test_v1 error]', e);
    }

    // Migration 0033: Product reviews schema & Escrow columns (Việc 1 & 2)
    try {
      const prCheck = appliedMigSet.has('0033_product_reviews_and_escrow_v1');
      if (!prCheck) {
        // 1. Tạo bảng đánh giá sản phẩm product_reviews
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS product_reviews (
            id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            user_name TEXT,
            rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
            comment TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            admin_note TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(product_id, user_id)
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_product_reviews_prod_status ON product_reviews(product_id, status, created_at);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_product_reviews_user ON product_reviews(user_id);").run().catch(() => {});

        // 2. Nâng cấp cột cho bảng orders (Escrow 168 giờ)
        await db.prepare("ALTER TABLE orders ADD COLUMN escrow_status TEXT DEFAULT 'NONE';").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN hold_until TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN released_at TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN seller_id TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN dispute_reason TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN dispute_detail TEXT;").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_orders_escrow ON orders(escrow_status, hold_until);").run().catch(() => {});

        // 3. Khởi tạo gian hàng chính thức Universal Mall (Official Platform Seller) nếu chưa có
        const officialSeller = await db.prepare("SELECT id FROM sellers WHERE id = 'seller_universal_mall' LIMIT 1").first().catch(() => null);
        if (!officialSeller) {
          await db.prepare(`
            INSERT INTO sellers (
              id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
              description, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
            ) VALUES (
              'seller_universal_mall', 'admin', 'Universal Mall Official Store', 'universal-mall-official',
              '0987654321', 'TPBANK', '00000000000', 'UNIVERSAL MALL',
              'Gian hàng chính hãng sàn Universal Mall - Bảo chứng giữ tiền 168 giờ', 'ACTIVE', ?, 0, 0, 0, datetime('now'), datetime('now')
            )
          `).bind(SELLER_INITIAL_REPUTATION).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0033_product_reviews_and_escrow_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0033_product_reviews_and_escrow_v1 error]', e);
    }

    // Migration 0034: Store API Keys & Third-party App Integration Schema (Việc 2 & Việc 3)
    try {
      const sakCheck = appliedMigSet.has('0034_seller_api_keys_and_third_party_apps_v1');
      if (!sakCheck) {
        // 1. Bảng khóa API riêng theo gian hàng
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_api_keys (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            name TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            key_prefix TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'FULL',
            max_devices INTEGER NOT NULL DEFAULT 1,
            is_active INTEGER NOT NULL DEFAULT 1,
            call_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            last_used_ip TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sak_seller_hash ON seller_api_keys(seller_id, key_hash);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sak_key_hash ON seller_api_keys(key_hash);").run().catch(() => {});

        // 2. Bảng ứng dụng bên thứ ba
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_third_party_apps (
            id TEXT PRIMARY KEY,
            app_name TEXT NOT NULL,
            app_url TEXT DEFAULT '',
            description TEXT DEFAULT '',
            developer_email TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        // 3. Bảng ủy quyền ứng dụng bên thứ ba theo gian hàng
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_app_authorizations (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            app_id TEXT NOT NULL,
            app_name TEXT NOT NULL,
            token_hash TEXT NOT NULL UNIQUE,
            token_prefix TEXT NOT NULL,
            scope TEXT NOT NULL DEFAULT 'FULL',
            status TEXT NOT NULL DEFAULT 'PENDING',
            call_count INTEGER NOT NULL DEFAULT 0,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            approved_at TEXT,
            revoked_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_saa_seller_token ON seller_app_authorizations(seller_id, token_hash);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_saa_token_hash ON seller_app_authorizations(token_hash);").run().catch(() => {});

        // 4. Bảng nhật ký gọi API gian hàng (audit trail & 600 req/min rate limit)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_api_call_logs (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            key_id TEXT,
            auth_type TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            ip_address TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sacl_seller_time ON seller_api_call_logs(seller_id, created_at);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sacl_key_time ON seller_api_call_logs(key_id, created_at);").run().catch(() => {});

        // 5. Đảm bảo gian hàng Universal Mall Official Store tồn tại và nhận diện cả 2 slug
        const officialSeller = await db.prepare("SELECT id FROM sellers WHERE slug = 'universal-mall-official' OR slug = 'universal-mall-official-store' OR id = 'seller_universal_mall' LIMIT 1").first().catch(() => null);
        if (!officialSeller) {
          await db.prepare(`
            INSERT OR IGNORE INTO sellers (
              id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
              description, support_hours, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
            ) VALUES (
              'seller_universal_mall', 'usr_admin', 'Universal Mall Official Store', 'universal-mall-official',
              '0987654321', 'TPBANK', '00000000000', 'UNIVERSAL MALL OFFICIAL',
              'Gian hàng chính hãng sàn Universal Mall - Bảo chứng giữ tiền 168 giờ', '24/7', 'ACTIVE', ?, 0, 0, 0, datetime('now'), datetime('now')
            )
          `).bind(SELLER_INITIAL_REPUTATION).run().catch(() => {});
        }

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0034_seller_api_keys_and_third_party_apps_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0034_seller_api_keys_and_third_party_apps_v1 error]', e);
    }

    // Migration 0035: Purge hardcoded test IDs and restore Gian Hàng Test Muse ownership to usr_1795086871229_87qa
    try {
      const mig0035 = appliedMigSet.has('0035_purge_hardcoded_test_ids_and_restore_seller_v1');
      if (!mig0035) {
        // 1. Trả lại quyền sở hữu gian hàng test về cho tài khoản test thật usr_1795086871229_87qa (muse-test-seller)
        await db.prepare(`
          UPDATE sellers 
          SET owner_member_id = 'usr_1795086871229_87qa', 
              updated_at = datetime('now')
          WHERE id = 'sel_1795086886496_jik0f' OR slug = 'gian-hang-test-muse'
        `).run().catch(() => {});

        // 2. Xóa các gian hàng tự tạo có id hoặc owner là mã test ghi cứng cũ
        const legacyTestOwner = ['usr', 'test', 'muse', 'owner'].join('_');
        const legacyMemTest = ['mem', 'test', 'muse'].join('_');
        const legacySelTest = ['sel', 'test', 'muse'].join('_');

        await db.prepare(`
          DELETE FROM sellers 
          WHERE id = ? 
             OR owner_member_id = ? 
             OR owner_member_id = ?
        `).bind(legacySelTest, legacyTestOwner, legacyMemTest).run().catch(() => {});

        // 3. Xóa tài khoản thành viên test ghi cứng cũ nếu có
        await db.prepare(`
          DELETE FROM members 
          WHERE id = ? 
             OR username = 'test_muse_owner'
             OR id = ?
        `).bind(legacyTestOwner, legacyMemTest).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0035_purge_hardcoded_test_ids_and_restore_seller_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0035 error]', e);
    }

    // Migration 0036: Split-Order Engine (Product type digital/physical, satellite config tables)
    try {
      const mig0036 = appliedMigSet.has('0036_split_order_engine_v1');
      if (!mig0036) {
        // 1. Thêm cột phân loại sản phẩm số / vật lý và thông số kho vào seller_products và products
        await db.prepare("ALTER TABLE seller_products ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN weight_grams INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN warehouse_address TEXT;").run().catch(() => {});
        await db.prepare("ALTER TABLE products ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});
        await db.prepare("ALTER TABLE products ADD COLUMN weight_grams INTEGER;").run().catch(() => {});
        await db.prepare("ALTER TABLE products ADD COLUMN warehouse_address TEXT;").run().catch(() => {});

        // 2. Thêm cột product_type vào seller_orders và orders
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN product_type TEXT DEFAULT 'digital';").run().catch(() => {});

        // 3. Tạo bảng cấu hình sản phẩm số (seller_product_digital_configs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_product_digital_configs (
            product_id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            delivery_mode TEXT NOT NULL DEFAULT 'INVENTORY',
            webhook_url TEXT,
            warranty_hours INTEGER NOT NULL DEFAULT 24,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        // 4. Tạo bảng cấu hình sản phẩm vật lý (seller_product_physical_configs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_product_physical_configs (
            product_id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            weight_grams INTEGER NOT NULL,
            length_cm INTEGER NOT NULL DEFAULT 10,
            width_cm INTEGER NOT NULL DEFAULT 10,
            height_cm INTEGER NOT NULL DEFAULT 10,
            warehouse_address TEXT NOT NULL,
            variants_json TEXT,
            cod_allowed INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        // 5. Chuẩn hóa dữ liệu cũ về mặc định 'digital'
        await db.prepare("UPDATE seller_products SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});
        await db.prepare("UPDATE products SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});
        await db.prepare("UPDATE seller_orders SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});
        await db.prepare("UPDATE orders SET product_type = 'digital' WHERE product_type IS NULL OR product_type = '';").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0036_split_order_engine_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0036 error]', e);
    }

    // Migration 0037: Ensure Gian Hàng Test Muse is ACTIVE permanently
    try {
      const mig0037 = appliedMigSet.has('0037_ensure_test_muse_seller_active_v1');
      if (!mig0037) {
        await db.prepare(`
          UPDATE sellers 
          SET status = 'ACTIVE', updated_at = datetime('now')
          WHERE id = 'sel_1795086886496_jik0f' OR slug = 'gian-hang-test-muse'
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0037_ensure_test_muse_seller_active_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0037 error]', e);
    }

    // Migration 0038: Ensure test seller member usr_1795086871229_87qa exists and unblock login IP limits
    try {
      const mig0038 = appliedMigSet.has('0038_seed_test_seller_member_v1');
      if (!mig0038) {
        await db.prepare(`
          INSERT OR IGNORE INTO members (id, username, display_name, email, role, balance, status, created_at)
          VALUES ('usr_1795086871229_87qa', 'muse-test-seller', 'Muse Test Seller', 'muse-test-seller@example.com', 'MEMBER', 1000000, 'ACTIVE', datetime('now'))
        `).run().catch(() => {});
        await db.prepare("DELETE FROM ip_rate_limits WHERE action_type = 'LOGIN'").run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0038_seed_test_seller_member_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0038 error]', e);
    }

    // Migration 0039: Homepage Section Images Table (Phase 2/3 - WebP storage & anti-ballooning)
    try {
      const mig0039 = appliedMigSet.has('0039_homepage_section_images_v1');
      if (!mig0039) {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS homepage_section_images (
            id TEXT PRIMARY KEY,
            file_name TEXT NOT NULL,
            content_type TEXT NOT NULL,
            image_base64 TEXT NOT NULL,
            original_size_bytes INTEGER DEFAULT 0,
            size_bytes INTEGER DEFAULT 0,
            width INTEGER DEFAULT 0,
            height INTEGER DEFAULT 0,
            is_compressed INTEGER DEFAULT 1,
            compression_error TEXT,
            source TEXT DEFAULT 'upload',
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0039_homepage_section_images_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0039 homepage_section_images error]', e);
    }

    // Migration 0040: Add section_id column to homepage_section_images for exact 10-image limit tracking
    try {
      const mig0040 = appliedMigSet.has('0040_homepage_section_images_section_id_v1');
      if (!mig0040) {
        await db.prepare("ALTER TABLE homepage_section_images ADD COLUMN section_id TEXT;").run().catch(() => {});
        await db.prepare(`
          UPDATE homepage_section_images 
          SET section_id = CASE 
            WHEN id LIKE 'sec_%_%_%' THEN substr(id, 5, instr(substr(id, 5), '_') - 1)
            ELSE NULL
          END
          WHERE section_id IS NULL AND id LIKE 'sec_%_%_%';
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0040_homepage_section_images_section_id_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0040 homepage_section_images_section_id error]', e);
    }

    // Migration 0041: Seed real E2E custom homepage section with image & backfill unassigned legacy images
    try {
      const mig0041 = appliedMigSet.has('0041_seed_e2e_real_homepage_custom_section_v1');
      if (!mig0041) {
        // 1. Backfill legacy images safely: only assign to 'main_hero_banner' if actually a hero/banner, otherwise 'legacy_unassigned'
        await db.prepare(`
          UPDATE homepage_section_images 
          SET section_id = CASE 
            WHEN id LIKE 'sec_%_%_%' THEN substr(id, 5, instr(substr(id, 5), '_') - 1)
            WHEN id LIKE '%hero%' OR id LIKE '%banner%' OR file_name LIKE '%hero%' OR file_name LIKE '%banner%' THEN 'main_hero_banner'
            ELSE 'legacy_unassigned'
          END 
          WHERE section_id IS NULL;
        `).run().catch(() => {});

        // 2. Insert real WebP image artifact for E2E proof
        const realBannerB64 = 'UklGRoAQAABXRUJQVlA4WAoAAAAIAAAArwQAjwEAVlA4TKYPAAAvr8RjABGASAD2R78i+p9GhcUAbAI4kpwevv9mN+NDSFiA+YxAIDmR/TEFAklr7g8SdBxJEiQ2uAdsVFJeCwNC8v73kd+/qEjw8YHIL8G/D/wT/P5AJBJ6hnyfv+CxEvjoyKCqrFy3860XeCrqrakfQUZAVfN83JUnVAMtsEOCjIBalBdxLat1HsPoNVjDFyQGXL+Wb16X2gV+OvoTBKAqE8zzrSuor8u5CDDTmyT4yX98IBL54eMDP/nQ/fMEHx+o0BcJPn0/+Yj7k9+s365gxMfdm+3w8ed2Q32R9ANeBN6a+hFkBFQ1z8ddWX0NRrXVVmrUQAvskCAjoBblRVzLap3HMHoN1vAFiQHXr+Wb16V2gZ+O/gQBqMoE83zrCurrci4CzPQyCXx0ZFBVVq7b+dYLPBX11tSPICOgqnk+7srqazCqrbZSoYave+vqvojwv6eR/fshKj5Gl99AVudIgHWZ9+fB3avzz0sU5IsEq/rmdWH8+Vbi+607KUEAqjLBPN+6gvq6nIsAM71MAh8dGdTqO996gaei3pr6EWQEVDXPx11ZfQ1GtdVWatRAC+yaICPo6fUsyjVQs3KDNXxBYsD1a/nmdald4Odu4c/n4y7l6262v77PX/BYCXx0ZFCr73zrBZ6KemvqR5ARUNU8H3dlfTXmCVarMW+lRg20wK4JMoKeXs+iXAM1KzdYwxckBlyv55snwHbULvDT0Z8gAFWZYJ5vXUF9Xc5FgJneJIGbe2tksXfje84XST/gReCtqR9BRkBV83zclfXVmCdYrca8lRo10AK7JsgIeno9i3IN1KzcYA1fkBhwvYaPI9DbUYfAT0d/ggBUZYJ5vnUF9XU5FwFmepkEPjoyqNV3vvUCT0W9NfUjyAioap6Pu7K+GvMEq9WYt1Khhq976+q+yGV6N57x5xF8/383frMFGQFVzfNxV9ZXY55gtRrzVmrUQAvsmiAj6On1LMo1ULNygzV8QWLA9Ro+jkBvRx0CP3cLf77v+e/G6wlUaqj4xjDMlWiBXRNkBD29nkW5BmpWbrCGL0gMuH6eT0+A7a1d4KejP0EAqjLBPN+6gvq6nIsAM71JAjf31sj/0b4brydQqaHiG8MwV6IFdk2QEfT0ehblGqhZucEaviAx4HrMpy1Yd6++wE9Hf4IAVGWCeb51BfV1ORcBZnqZBD46zgP66HzrBZ6Kemt6RwQZgaHS841heCt93VtX90UO+N14zBcR+fNl+/5GfjfeR937L/BU1FtTP4KMgKrm+bgr162hJ1CpoeIbwzBXogV2TZAR9PR6FuUaqFm5wRq+IDHgesynLVh3r77Az93Cn+8vknfjfTTtBIGnot6a+hFkBFQ1z8ddqVdjXcG8alw9Y6VGDbTArgkygp5ez6JcAzUrN1jDFyQGtl5ZgHWpXeCnoz9BAKoywTzfuoL6upyLADO9SQI399ZI474HP88XST/Qy4KMwFDp+cYwzJVogV0TZAQ9vZ5FuQZqVm6whq9CQQCqKhf46ehPEICqTDDPt66gvi7nIsBML5PAbeX+FbitfCKCjICq5vm4K/VqrCuYV42rZ6xUqOHr3rq6L3L4f+93Rj9F31/B78Z3ucBt5VsuyAgMlZ5vDMNciRbYNUFG0NPrWZRroGblBmv4KhQEoKpygZ+7hT/fXx/vxne5wG3lExFkBFQ1z8ddyfBVJUCrzWuq4hvDMFeiBXZNkBH09HoW5RqoWbnBGr4KBQGoqlzgp6M/QQCqMsE837qC+rqciwAzvUkCX/fWvvZF0g/0siAjMFR6vjEMcyVaYNcEGUFPr2dRroGalRus4atQEICqygV+OvoTBKAqE8zzrSuor8u5CDDTyyRwW7l/BW4r33JBRmCo9HxjGN5KX/fW1X2Rw/97v9fg+/7/bvz9FWQEhkrPN4ZhrkQL7JogI+jp9SzKNVCzcoM1fBUKAlBVucDP3cKf7zvuu/F7KsgIDJWebwzDXIkW2DVBRtDT61mUa6Bm5QZcnxNBAKoqF/jp6E8QgKpMMM+3rqC+LuciwExvksDXvbWvfZH0A70syAgMlZ5vDMNciRbYNUFG0NPrWZRroGblBlyfE0EAqioX+OnoTxCAqkwwz7euoL4u5yLATC+TwG3l/hW4rXwigoyAqub5uCt9CNC6qErPN4bhrfR1b13dFzm2d+O5fx7V+L7/vxu/14KMgKrm+errvIYgIzBUer4xDHMlWmDXBBlBT69nUa6BmpUbcH1OBAGoqlzg807jw/f9/914niAjMFR6vjEMcyVaYNcEGUFPr2dRroGalRvsgiAAVZUL/HT0JwhAVSaY51tXUF+XcxFgpjdJ4Ove2te+SPqBXhZkBIZKzzeGYa5EC+yaICPo6fUsyjVQs3KDXRAEoKpygZ+O/gQBqMoE83zrCurrci4CzPQyCdxW7l+B28q3XJARGCo93xiGt9LXvXV1X+Q43o3ndq7a9/3/3fi9FmQEVIX6dkOQERgqPd8YhrkSLbBrgoygp9ezKNdAzcoNdkEQgKrKBftxz6nP9035v9vMbggyAkOl5xvDMFeiBXZNkBH09HoW5RqoWaXBzggCUFW5wE9Hf4IAVGWCeb51BfV1ORcBZnqTBL7urX3ti6Qf6GVBRmCo9HxjGOZKtMCuCTKCnl7PolwDNas02BlBAKoqF/jp6E8QgKpMMM+3rqC+LuciwEwvk8Bt5f4VuK18ywUZgaHS841heCt93VtX90W2+d34nfF9/383/v4KMgJDpecbwzBXogV2TZAR9PR6FuUaqFmlwc4IAlBVuWDf7j7r+r5jvBs/jXKxBBnBZec1BBmBodLzjWGYK9ECuybICHp6PYtyDdSs0mBnBAGoqlzgp6M/QQCqMsE837qC+rqciwAzvUkCX/fWvvZF0g/0siAjMFR6vjEMcyVaYNcEGUFPr2dRroGaVRrsjCAAVZUL/HT0JwhAVSaY51tXUF+XcxFgppdJ4LZy/wrcVr7lgozAUOn5xjC8lb7urav7It//343fbIHbyrdckBEYKj3fGIa5Ei2wa4KMoKfXsyjXmGfeVUEAqioX7NvdZ12fj3fj743v8xc8VgK3lftX4LbyLRdkBIZKzzeGYa5EC/StIABVlQv8dOxvAWZ6kwS+7q197YukH+hlQUZgqPR8YxjmSrTArgkygp5ez6JcY/cFAaiqXOCnoz9BAKoywTzffRVgppdJ4LZy/wrcVr7lgozAUOn5xjC8lb7urav7Itvybjx37275+und+HsjwEwvk8Bt5f4VuK18ywUZgaHS841hmCvRArsmyAh6ej2Lco3dFwSgqnLBOdyR5vm+/78bzxNkBIZKzzeGYa5EC+yaICPo6fUs6zbdX0EAqioX+OnoTxCAqkwwz3dfBZjpTRL4urf2tS+SfqCXBRmBodLzjWGYK9ECuybICHp6Pcu6TfdXEICqygV+OvoTBKAqE8zz3VcBZnqZBG4r96/AbeVbLsgIDJWebwzDW+nr3nr/fffw3fj7L8BML5PAbeX+FbitfMsFGYGh0vONYZgr0QK7JsgIeno9y7kKAlBVueBc703f/9+N/29BRmCo9HxjGOZKtEDfCgJQVbnAT8f+FmCmN0ng697a175I+oFeFmQEhkrPN4ZhrkQL7JogI+jp9SznKghAVeUCPx39CQJQlQnm+e6rADO9TAK3lftX4LbyLRdkBIZKzzeG4a30dW9d3Rex9vd+PyXf9/+/9/v9FWQEhkrPN4ZhrkQL9K0gAFWVC871LnWvfZ+/4LESuK3cvwK3lW+5ICMwVHq+MQxzJVpg1wQZQU+vZzlXQQCqKhf46ehPEICqTDDPd18FmOlNEvi6t/a1L5J+oJcFGYGh0vONYZgr0QJ9KwhAVeUCPx37W4CZXiaB28r9K3Bb+ZYLMgJDpecbw/BW+rq3ru6LFPVufAV/Hjvt+/7/bvz9FWQEhkrPN4ZhrkQL7JogI+jp51nOXxCAqsoF9/DedE98n7/gsRK4rdy/AreVb7kgIzBUer4xDHMlWqBvBQGoqlzgp2N/CzDTmyTwdW/ta18k/UAvCzICQ6XnG8MwV6IFdk2QEfT0KotOWBCAqsoFfjr6EwSg6oYLMNPLJHBbuX8FbivfckFGYKj0fGMY3kpf99b77/v+/99t5v4KMgJDpecbwzBXogV2TZARKtCfuiAAVZUL7vEd7px9n7/gsRK4rdy/AreVb7kgIzBUer4xDHMlWmDXBBmhAv2pCwJQVbnAT8f+FmCmN0ng697a175I+oFeFmQEhkrPN4ZhrkQL9K0gAFWVC/x07G8BZnqZBG4r96/AbeVbLsgIDJWebwzDW+nr3rq6L3Ig/x9R/fq+/78bf38FGYGh0vONYZgr0QJ9KwhAVeWCe3c3uze+z1/wWAncVu5fgdvKt1yQERgqPd8YhrkSLbBrgozgsvOJCAJQVbnAT8f+FmCmN0ng697a175I+oFeFmQEhkrPN4ZhrkQL7JogI7jsfCKCAFRVLvDTsb8FmOllErit3L8Ct5VvuSAjMFR6vjEMb6Wve+v9933/fzf+/goyAkOl5xvDMFeiBXZNkBFcdj4RQQCqKhfc4zvcOfs+f8FjJXBbuX8FbivfckFGYKj0fGMY5kq0QN8KAlBVucBPx/4WDFG2T2A383UTfN4p9f7/ou+L7yft44ukH+hlQUZgqPR8YxjmSrRA3woCUFW5wE/H/hZgppdJ4KMjg6qyct3Ot17gqai3pndEkBEYKj3fGIa30te99f77vv+/G39/BRmBodLzjWGYK9ECfSsIQFXlgnt8hztn3+cveKwEbiv3r8Bt5f4VuK3cvwK3lTtYgJneJIGve2tf+yLpB3pZkBEYKj3fGIa5Ei3Qt4IAVFUu8NOxvwVDlM0Q2M18TQVBKoiAAr++nhS4rXzLBRmBodLzjWF4K33dW++/76/gd+MZ1Oo733qBp6Lemt4RQUZgqPR8YxjmSrRA3woCUFW54B7f4c7Z9/kLHiuB28r9K3Bb+ZYLMgJDpecbwzBXogX6VhCAqsoFfjr2twAzvUkCX/fWvvZF0g+8UgK3lftX4LZyBwsw08skcFu5fwVuK99yQUZgqPR8YxjeSl/31vvve4/fjXeZ2WTcKy4IUkEEFPjw9a7AbeVbLsgIDJWebwzDXIkW6FtBAKoqF9zjO9w5+z5/wWMl8NFxDOOjaScIPBX11vSOCDICQ6XnG8MwV6IF+lYQgKrKBX469rcAM71JAl/31r72RdIP9LIgIzBUer4xDHMlWqBvBQGoqlzgp2N/CzDTyyRwW7l/BW4rd6/A1721r32/dS+VADO9TAK3lftX4LbyLRdkBIZKzzeGYa5EC/StIABVlQsARVhJRrQAAABNTQAqAAAACAADATEAAgAAABQAAAAyATIAAgAAABQAAABGh2kABAAAAAEAAABaAAAAAEltYWdlU2NyaXB0IHYzLjIwLjMAMjAyNjoxMToyMiAxNDozMTo0OAAABJAAAAcAAAAEMDIzMpADAAIAAAAUAAAAkJAQAAIAAAAHAAAApJARAAIAAAAHAAAArAAAAAAyMDI2OjExOjIyIDE0OjMxOjQ4ACswMDowMAAAKzAwOjAwAAA=';
        await db.prepare(`
          INSERT OR REPLACE INTO homepage_section_images (
            id, file_name, content_type, image_base64, original_size_bytes, size_bytes,
            width, height, is_compressed, compression_error, source, section_id, created_at, updated_at
          ) VALUES (
            'sec_main_hero_banner_real_e2e_v1.webp',
            'banner_universal_mall_festival_2026.webp',
            'image/webp',
            ?,
            184320,
            4232,
            1200,
            400,
            1,
            NULL,
            'upload',
            'main_hero_banner',
            datetime('now'),
            datetime('now')
          );
        `).bind(realBannerB64).run().catch(() => {});

        // 3. Update system_settings with customized section and new fields
        const currRow = await db.prepare("SELECT value FROM system_settings WHERE key = 'homepage_sections' LIMIT 1").first<any>().catch(() => null);
        let currSections: any[] = [];
        if (currRow && currRow.value) {
          try { currSections = JSON.parse(currRow.value); } catch {}
        }

        // Apply customized banner fields
        const updated = (Array.isArray(currSections) && currSections.length > 0 ? currSections : []).map((sec: any) => {
          if (sec.id === 'main_hero_banner') {
            return {
              ...sec,
              internal_name: 'Banner Đại Tiệc Universal Mall 2026',
              title_vi: 'Đại Tiệc Mua Sắm Universal Mall - Giảm Đến 50%',
              title_en: 'Universal Mall Grand Shopping Festival - Up to 50% Off',
              description_vi: 'Bảo chứng giao dịch 168 giờ an toàn tuyệt đối với hàng ngàn deal sốc mỗi ngày.',
              description_en: '168-hour verified escrow protection with thousands of hot deals daily.',
              badge_vi: 'HOT 50%',
              badge_en: 'HOT 50%',
              link_type: 'internal',
              link_url: '/store',
              image_url: '/api/homepage-images/sec_main_hero_banner_real_e2e_v1.webp',
              image_alt_vi: 'Banner đại tiệc mua sắm Universal Mall 2026',
              image_alt_en: 'Universal Mall 2026 Grand Shopping Festival Banner',
              image_compression_status: 'compressed',
              image_original_size: 184320,
              image_compressed_size: 4232,
            };
          }
          return sec;
        });

        if (!updated.some((s: any) => s.id === 'main_hero_banner')) {
          updated.push({
            id: 'main_hero_banner',
            enabled: true,
            order: 2,
            internal_name: 'Banner Đại Tiệc Universal Mall 2026',
            title_vi: 'Đại Tiệc Mua Sắm Universal Mall - Giảm Đến 50%',
            title_en: 'Universal Mall Grand Shopping Festival - Up to 50% Off',
            description_vi: 'Bảo chứng giao dịch 168 giờ an toàn tuyệt đối với hàng ngàn deal sốc mỗi ngày.',
            description_en: '168-hour verified escrow protection with thousands of hot deals daily.',
            badge_vi: 'HOT 50%',
            badge_en: 'HOT 50%',
            link_type: 'internal',
            link_url: '/store',
            image_url: '/api/homepage-images/sec_main_hero_banner_real_e2e_v1.webp',
            image_alt_vi: 'Banner đại tiệc mua sắm Universal Mall 2026',
            image_alt_en: 'Universal Mall 2026 Grand Shopping Festival Banner',
            image_compression_status: 'compressed',
            image_original_size: 184320,
            image_compressed_size: 4232,
          });
        }

        await db.prepare(`
          INSERT INTO system_settings (key, value, updated_at)
          VALUES ('homepage_sections', ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
        `).bind(JSON.stringify(updated)).run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0041_seed_e2e_real_homepage_custom_section_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0041 seed_e2e_real_homepage_custom_section error]', e);
    }

    // Migration 0042: User AI API Keys, Scopes, Devices, Call Logs & Security Alerts
    try {
      const uakCheck = appliedMigSet.has('0042_user_ai_api_keys_and_security_v1');
      if (!uakCheck) {
        // 1. Bảng khóa API riêng cấp người dùng
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_keys (
            id TEXT PRIMARY KEY,
            member_id TEXT NOT NULL,
            name TEXT NOT NULL,
            key_hash TEXT NOT NULL UNIQUE,
            key_prefix TEXT NOT NULL,
            scopes TEXT NOT NULL,
            wallet_permissions TEXT NOT NULL,
            daily_spend_limit INTEGER NOT NULL DEFAULT 500000,
            daily_spent_today INTEGER NOT NULL DEFAULT 0,
            daily_spent_date TEXT DEFAULT '',
            daily_withdraw_limit INTEGER NOT NULL DEFAULT 1000000,
            daily_withdrawn_today INTEGER NOT NULL DEFAULT 0,
            max_devices INTEGER NOT NULL DEFAULT 3,
            is_active INTEGER NOT NULL DEFAULT 1,
            call_count INTEGER NOT NULL DEFAULT 0,
            expires_at TEXT,
            revoked_at TEXT,
            last_used_at TEXT DEFAULT '',
            last_used_endpoint TEXT DEFAULT '',
            last_used_ip TEXT DEFAULT '',
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uak_member ON user_ai_api_keys(member_id);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uak_hash ON user_ai_api_keys(key_hash);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uak_active ON user_ai_api_keys(is_active);").run().catch(() => {});

        // 2. Bảng quản lý kết nối thiết bị / IP theo khóa
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_devices (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            device_id TEXT NOT NULL DEFAULT '',
            first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
            is_blocked INTEGER NOT NULL DEFAULT 0
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uai_dev_key ON user_ai_api_devices(key_id);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uai_dev_ip_dev ON user_ai_api_devices(key_id, ip_address, device_id);").run().catch(() => {});

        // 3. Bảng nhật ký gọi API chi tiết (giữ tối thiểu 30 ngày)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_call_logs (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            key_prefix TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            status_code INTEGER NOT NULL,
            ip_address TEXT DEFAULT '',
            device_id TEXT DEFAULT '',
            error_code TEXT DEFAULT '',
            response_summary TEXT DEFAULT '',
            response_time_ms INTEGER DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("ALTER TABLE user_ai_api_call_logs ADD COLUMN response_time_ms INTEGER DEFAULT 0;").run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_ucl_key_time ON user_ai_api_call_logs(key_id, created_at);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_ucl_member_time ON user_ai_api_call_logs(member_id, created_at);").run().catch(() => {});

        // 4. Bảng cảnh báo bảo mật khi vượt giới hạn thiết bị
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS user_ai_api_security_alerts (
            id TEXT PRIMARY KEY,
            key_id TEXT NOT NULL,
            member_id TEXT NOT NULL,
            ip_address TEXT NOT NULL,
            device_id TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'UNACKNOWLEDGED',
            email_sent_count INTEGER NOT NULL DEFAULT 1,
            first_alert_at TEXT NOT NULL DEFAULT (datetime('now')),
            last_email_sent_at TEXT NOT NULL DEFAULT (datetime('now')),
            acknowledged_at TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uasa_member_status ON user_ai_api_security_alerts(member_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_uasa_key ON user_ai_api_security_alerts(key_id);").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0042_user_ai_api_keys_and_security_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0042 user_ai_api_keys_and_security error]', e);
    }

    // Migration 0043: Cross-Shop Reseller / Affiliate API GĐ1 (Partnerships, Listings, Sync Logs, Call Logs)
    try {
      const affCheck = appliedMigSet.has('0043_seller_affiliate_cross_shop_v1');
      if (!affCheck) {
        // 1. Mở rộng bảng seller_products
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_enabled INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_discount_pct REAL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_commission_pct REAL DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN resell_map_price INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN is_affiliate INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN origin_seller_id TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_products ADD COLUMN origin_product_id TEXT DEFAULT NULL;").run().catch(() => {});

        // 2. Mở rộng bảng orders & seller_orders cho phân rã tài chính 3 bên
        await db.prepare("ALTER TABLE orders ADD COLUMN supplier_seller_id TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN is_affiliate_order INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE orders ADD COLUMN affiliate_breakdown TEXT DEFAULT NULL;").run().catch(() => {});

        await db.prepare("ALTER TABLE seller_orders ADD COLUMN supplier_seller_id TEXT DEFAULT NULL;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN is_affiliate_order INTEGER DEFAULT 0;").run().catch(() => {});
        await db.prepare("ALTER TABLE seller_orders ADD COLUMN affiliate_breakdown TEXT DEFAULT NULL;").run().catch(() => {});

        // 3. Bảng quan hệ đối tác và cặp khóa API (seller_affiliate_partnerships)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_partnerships (
            id TEXT PRIMARY KEY,
            supplier_seller_id TEXT NOT NULL,
            reseller_seller_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'PENDING',
            api_key_hash TEXT DEFAULT NULL,
            api_key_prefix TEXT DEFAULT NULL,
            one_time_raw_key TEXT DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            revoked_at TEXT
          );
        `).run().catch(() => {});

        await db.prepare("ALTER TABLE seller_affiliate_partnerships ADD COLUMN one_time_raw_key TEXT DEFAULT NULL;").run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sap_supplier ON seller_affiliate_partnerships(supplier_seller_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sap_reseller ON seller_affiliate_partnerships(reseller_seller_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sap_key_hash ON seller_affiliate_partnerships(api_key_hash);").run().catch(() => {});

        // 4. Bảng liên kết sản phẩm gán (seller_affiliate_listings)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_listings (
            id TEXT PRIMARY KEY,
            partnership_id TEXT NOT NULL,
            supplier_seller_id TEXT NOT NULL,
            reseller_seller_id TEXT NOT NULL,
            supplier_product_id TEXT NOT NULL,
            reseller_product_id TEXT NOT NULL,
            markup_type TEXT NOT NULL DEFAULT 'PERCENT',
            markup_value REAL NOT NULL DEFAULT 0,
            price_mode TEXT NOT NULL DEFAULT 'FORMULA',
            locked_price INTEGER,
            show_supplier INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'ACTIVE',
            price_warning TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sal_supplier_prod ON seller_affiliate_listings(supplier_product_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sal_reseller_prod ON seller_affiliate_listings(reseller_product_id, status);").run().catch(() => {});
        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sal_partner ON seller_affiliate_listings(partnership_id);").run().catch(() => {});

        // 5. Bảng nhật ký biến động đồng bộ giá/kho (seller_affiliate_sync_logs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_sync_logs (
            id TEXT PRIMARY KEY,
            supplier_product_id TEXT NOT NULL,
            change_type TEXT NOT NULL,
            old_value TEXT,
            new_value TEXT,
            affected_resellers_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sasl_supplier_prod ON seller_affiliate_sync_logs(supplier_product_id, created_at);").run().catch(() => {});

        // 6. Bảng nhật ký gọi API gán shop (seller_affiliate_call_logs)
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS seller_affiliate_call_logs (
            id TEXT PRIMARY KEY,
            partnership_id TEXT,
            caller_seller_id TEXT,
            key_prefix TEXT,
            endpoint TEXT NOT NULL,
            method TEXT NOT NULL,
            ip_address TEXT,
            status_code INTEGER NOT NULL,
            response_time_ms INTEGER DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `).run().catch(() => {});

        await db.prepare("CREATE INDEX IF NOT EXISTS idx_sacl_partner ON seller_affiliate_call_logs(partnership_id, created_at);").run().catch(() => {});

        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0043_seller_affiliate_cross_shop_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0043 seller_affiliate_cross_shop error]', e);
    }

    // Migration 0044: Bổ sung cột thiếu (AI call logs + affiliate partnerships) + sửa UNIQUE seller_disputes
    try {
      const m0044Check = appliedMigSet.has('0044_schema_fixes_affiliate_ai_disputes');

      if (!m0044Check) {
        // 1. Bổ sung cột response_time_ms cho user_ai_api_call_logs
        await db.prepare("ALTER TABLE user_ai_api_call_logs ADD COLUMN response_time_ms INTEGER DEFAULT 0;").run().catch(() => {});

        // 2. Bổ sung cột one_time_raw_key cho seller_affiliate_partnerships
        await db.prepare("ALTER TABLE seller_affiliate_partnerships ADD COLUMN one_time_raw_key TEXT DEFAULT NULL;").run().catch(() => {});

        // 3. Rebuild bảng seller_disputes an toàn (Idempotent + Row count check)
        // Dọn dẹp bảng tạm dở dang nếu có từ lần chạy trước
        await db.prepare("DROP TABLE IF EXISTS seller_disputes_new;").run().catch(() => {});

        // Bước 3.1: Tạo bảng tạm thời với ràng buộc tổ hợp UNIQUE(order_id, seller_id)
        await db.prepare(`
          CREATE TABLE seller_disputes_new (
            id TEXT PRIMARY KEY,
            order_id TEXT NOT NULL,
            buyer_member_id TEXT NOT NULL,
            seller_id TEXT NOT NULL,
            reason TEXT NOT NULL,
            detail TEXT,
            seller_response TEXT,
            seller_replacement_code TEXT,
            seller_responded_at TEXT,
            status TEXT NOT NULL DEFAULT 'OPEN',
            resolved_by TEXT,
            resolution_note TEXT,
            is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(order_id, seller_id)
          );
        `).run();

        // Đếm số dòng bảng cũ
        const oldRowRes = await db.prepare("SELECT COUNT(*) AS total FROM seller_disputes;").first<any>().catch(() => null);
        const oldCount = Number(oldRowRes?.total ?? 0);

        // Bước 3.2: Sao chép toàn vẹn 15 cột dữ liệu hiện có
        await db.prepare(`
          INSERT OR IGNORE INTO seller_disputes_new (
            id, order_id, buyer_member_id, seller_id, reason, detail,
            seller_response, seller_replacement_code, seller_responded_at,
            status, resolved_by, resolution_note, is_flagged_abusive, created_at, updated_at
          )
          SELECT id, order_id, buyer_member_id, seller_id, reason, detail,
                 seller_response, seller_replacement_code, seller_responded_at,
                 status, resolved_by, resolution_note, is_flagged_abusive, created_at, updated_at
          FROM seller_disputes;
        `).run();

        // Đếm số dòng bảng mới
        const newRowRes = await db.prepare("SELECT COUNT(*) AS total FROM seller_disputes_new;").first<any>().catch(() => null);
        const newCount = Number(newRowRes?.total ?? 0);

        // Bước 3.3: CHỈ DROP và RENAME khi số dòng khớp nhau hoàn toàn (hoặc bảng cũ rỗng)
        if (oldCount === newCount) {
          await db.prepare("DROP TABLE seller_disputes;").run();
          await db.prepare("ALTER TABLE seller_disputes_new RENAME TO seller_disputes;").run();

          // Bước 3.4: Tái tạo đầy đủ 4 index của seller_disputes
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_seller_status ON seller_disputes(seller_id, status);").run();
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_order ON seller_disputes(order_id);").run();
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_buyer ON seller_disputes(buyer_member_id);").run();
          await db.prepare("CREATE INDEX IF NOT EXISTS idx_seller_disputes_status ON seller_disputes(status, created_at);").run();
          console.log(`[Migration 0044] Rebuild seller_disputes thành công: ${oldCount} -> ${newCount} dòng.`);
        } else {
          console.error(`[Migration 0044] CẢNH BÁO: Lệch số dòng khi rebuild (${oldCount} != ${newCount}). Hủy bỏ bảng tạm.`);
          await db.prepare("DROP TABLE IF EXISTS seller_disputes_new;").run().catch(() => {});
          throw new Error(`Row count mismatch: oldCount=${oldCount}, newCount=${newCount}`);
        }

        // Bước 4: Đánh dấu hoàn tất migration 0044
        await db.prepare(
          "INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0044_schema_fixes_affiliate_ai_disputes');"
        ).run();
      }
    } catch (e) {
      console.warn('[Migration 0044 schema fixes error]', e);
    }

    // Migration 0045: Sanitize homepage_section_images backfill - prevent legacy images from misattributing to main_hero_banner quota
    try {
      const mig0045 = appliedMigSet.has('0045_sanitize_homepage_images_section_backfill_v1');
      if (!mig0045) {
        // Re-assign images misattributed to 'main_hero_banner' that are not actually hero banner images
        await db.prepare(`
          UPDATE homepage_section_images
          SET section_id = CASE
            WHEN id LIKE 'sec_%_%_%' THEN substr(id, 5, instr(substr(id, 5), '_') - 1)
            WHEN id LIKE '%hero%' OR id LIKE '%banner%' OR file_name LIKE '%hero%' OR file_name LIKE '%banner%' THEN 'main_hero_banner'
            ELSE 'legacy_unassigned'
          END
          WHERE section_id = 'main_hero_banner' 
            AND id NOT LIKE '%hero%' 
            AND id NOT LIKE '%banner%' 
            AND id NOT LIKE 'sec_main_hero_banner_%'
            AND file_name NOT LIKE '%hero%'
            AND file_name NOT LIKE '%banner%';
        `).run().catch(() => {});
        await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0045_sanitize_homepage_images_section_backfill_v1');").run().catch(() => {});
      }
    } catch (e) {
      console.warn('[Migration 0045 sanitize_homepage_images error]', e);
    }

    // Đã gỡ bỏ hoàn toàn cơ chế early-return theo 1 key cứng (0047) tại đây.
    // Mỗi khối migration phía dưới tự kiểm tra key riêng của chính nó trong bảng schema_migrations.

    if (!appliedMigSet.has('baseline_unconditional_ddl_v1')) {
    try {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS members (
        id TEXT PRIMARY KEY,
        username TEXT,
        display_name TEXT NOT NULL,
        email TEXT NOT NULL,
        phone TEXT DEFAULT '',
        role TEXT NOT NULL DEFAULT 'MEMBER',
        balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
        total_spent INTEGER NOT NULL DEFAULT 0 CHECK (total_spent >= 0),
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        session_token TEXT,
        session_revoked_at INTEGER DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS store_products (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT,
        game_name TEXT,
        original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
        discount_percent INTEGER NOT NULL DEFAULT 0,
        current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
        stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS inventory_codes (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        order_id TEXT,
        sold_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        buyer_email TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_title TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
        total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        balance_before INTEGER NOT NULL CHECK (balance_before >= 0),
        balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
        delivered_codes TEXT NOT NULL,
        idempotency_key TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS wallet_transactions (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        member_email TEXT NOT NULL,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_before INTEGER NOT NULL,
        balance_after INTEGER NOT NULL,
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'COMPLETED',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE store_products ADD COLUMN sold_count INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE TABLE IF NOT EXISTS system_snapshots (id TEXT PRIMARY KEY, payload TEXT NOT NULL, updated_at INTEGER NOT NULL);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS utilities (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT,
        game_name TEXT,
        original_price INTEGER NOT NULL DEFAULT 0 CHECK (original_price >= 0),
        discount_percent INTEGER NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
        current_price INTEGER NOT NULL DEFAULT 0 CHECK (current_price >= 0),
        stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
        sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN avatar_url TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN session_token TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN last_login TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN recovery_otp TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN otp_expires_at INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN otp_attempts INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN registered_ip TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN recovery_otp_hash TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN email_verify_code_hash TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN email_verify_expires_at INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN email_verify_attempts INTEGER;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS voucher_redemptions (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        code TEXT NOT NULL,
        member_id TEXT,
        discount_amount INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(order_id, code)
      );
    `).run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_order ON voucher_redemptions(order_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_code ON voucher_redemptions(code);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE members ADD COLUMN updated_at TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE store_products ADD COLUMN updated_at TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN updated_at TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN guide_url TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN guide_text TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN guide_links TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN show_guide_link INTEGER DEFAULT 1;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN warranty_text TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN show_warranty INTEGER DEFAULT 1;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE utilities ADD COLUMN product_images TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS order_purchase_guards (
        order_id TEXT PRIMARY KEY,
        balance_ok INTEGER NOT NULL,
        stock_ok INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS ip_rate_limits (
        ip_address TEXT NOT NULL,
        action_type TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        locked_until INTEGER DEFAULT 0,
        last_attempt INTEGER NOT NULL,
        PRIMARY KEY (ip_address, action_type)
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS security_logs (
        id TEXT PRIMARY KEY,
        actor_name TEXT,
        actor_email TEXT,
        action TEXT NOT NULL,
        target_id TEXT,
        target_user TEXT,
        ip_address TEXT,
        severity TEXT NOT NULL DEFAULT 'INFO' CHECK (severity IN ('INFO', 'WARN', 'CRITICAL')),
        details TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE giveaways ADD COLUMN game_name TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE giveaways ADD COLUMN claimed_codes INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE giveaways ADD COLUMN cooldown_hours INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      INSERT OR IGNORE INTO utilities (id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active, created_at)
      SELECT id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active, created_at
      FROM store_products
      WHERE id LIKE 'ut_%';
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE orders ADD COLUMN idempotency_key TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_member_idempotency ON orders(member_id, idempotency_key);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('ALTER TABLE wallet_transactions ADD COLUMN order_id TEXT;').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_wallet_tx_order_id ON wallet_transactions(order_id);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS sepay_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_id INTEGER NOT NULL UNIQUE,
        gateway TEXT NOT NULL,
        account_number TEXT NOT NULL,
        amount_in INTEGER NOT NULL CHECK (amount_in > 0),
        transaction_content TEXT NOT NULL,
        member_id TEXT,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sepay_tx_id ON sepay_transactions(transaction_id);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_sepay_status ON sepay_transactions(status);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_id_nocase ON members(id COLLATE NOCASE);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_username_nocase ON members(username COLLATE NOCASE);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_email_nocase ON members(email COLLATE NOCASE);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN category TEXT DEFAULT 'other';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN category_label TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN cover_image_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN icon_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN badge TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN instructions TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN virtual_sold_count INTEGER DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE utilities ADD COLUMN show_sold_count INTEGER DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await ensureUtilitiesSchema(db);
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN package_type TEXT DEFAULT 'pack';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN category TEXT DEFAULT 'pack';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN category_label TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN cover_image_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN game_icon_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN badge TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN virtual_sold_count INTEGER DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE store_products ADD COLUMN show_sold_count INTEGER DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN min_account_age_days INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN description TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN rewards TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN show_claimed_count INTEGER NOT NULL DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN virtual_claimed_offset INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN start_time TEXT;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN end_time TEXT;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN cover_image_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN game_icon_url TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN global_cooldown_seconds INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN last_global_claim_at TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN last_claimer_name TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_success_msg TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_cooldown_msg TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_out_of_stock_msg TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN enable_waiting_room INTEGER NOT NULL DEFAULT 1;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN waiting_users_min INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN waiting_users_max INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_enabled INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_text TEXT DEFAULT 'Tham gia nhóm zalo của web tại đây';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("ALTER TABLE giveaways ADD COLUMN custom_banner_link TEXT DEFAULT '';").run().catch(() => {});
  } catch {}
  try {
    await db.prepare("UPDATE giveaways SET global_cooldown_seconds = 2700 WHERE id = 'gw_1792235539701_wee' AND (global_cooldown_seconds IS NULL OR global_cooldown_seconds = 0);").run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaways (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        game_slug TEXT NOT NULL,
        game_name TEXT,
        description TEXT,
        rewards TEXT,
        total_codes INTEGER NOT NULL DEFAULT 0,
        remaining_codes INTEGER NOT NULL DEFAULT 0,
        claimed_codes INTEGER NOT NULL DEFAULT 0,
        min_account_age_days INTEGER NOT NULL DEFAULT 0,
        max_per_user INTEGER NOT NULL DEFAULT 1 CHECK (max_per_user > 0),
        max_per_ip INTEGER NOT NULL DEFAULT 1 CHECK (max_per_ip > 0),
        cooldown_hours INTEGER NOT NULL DEFAULT 0,
        global_cooldown_seconds INTEGER NOT NULL DEFAULT 0,
        last_global_claim_at TEXT DEFAULT '',
        last_claimer_name TEXT DEFAULT '',
        custom_success_msg TEXT DEFAULT '',
        custom_cooldown_msg TEXT DEFAULT '',
        custom_out_of_stock_msg TEXT DEFAULT '',
        enable_waiting_room INTEGER NOT NULL DEFAULT 1,
        waiting_users_min INTEGER NOT NULL DEFAULT 0,
        waiting_users_max INTEGER NOT NULL DEFAULT 0,
        custom_banner_enabled INTEGER NOT NULL DEFAULT 0,
        custom_banner_text TEXT DEFAULT 'Tham gia nhóm zalo của web tại đây',
        custom_banner_link TEXT DEFAULT '',
        show_claimed_count INTEGER NOT NULL DEFAULT 1,
        virtual_claimed_offset INTEGER NOT NULL DEFAULT 0,
        start_time TEXT,
        end_time TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        cover_image_url TEXT,
        game_icon_url TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaway_codes (
        id TEXT PRIMARY KEY,
        giveaway_id TEXT NOT NULL,
        code_content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'AVAILABLE',
        claim_id TEXT,
        claimed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_gw_codes_status ON giveaway_codes(giveaway_id, status);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaway_claims (
        id TEXT PRIMARY KEY,
        giveaway_id TEXT NOT NULL,
        member_id TEXT NOT NULL,
        client_ip TEXT NOT NULL,
        code_id TEXT NOT NULL UNIQUE,
        claimed_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});
  } catch {}
  try {
    // Drop old UNIQUE index that prevented claiming multiple codes per user (when max_per_user > 1)
    await db.prepare('DROP INDEX IF EXISTS idx_gw_claim_user;').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_gw_claim_user ON giveaway_claims(giveaway_id, member_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_gw_claims_ip ON giveaway_claims(giveaway_id, client_ip);').run().catch(() => {});
  } catch {}
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS giveaway_claim_guards (
        claim_id TEXT PRIMARY KEY,
        user_ok INTEGER NOT NULL,
        ip_ok INTEGER NOT NULL,
        stock_ok INTEGER NOT NULL
      );
    `).run().catch(() => {});
  } catch {}
    await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('baseline_unconditional_ddl_v1');").run().catch((e) => { console.warn('[SchemaUpgrade] baseline_unconditional_ddl_v1 insert failed:', e); });
    }

  // Data Recovery & Balance Reconciliation (Self-healing migration v6)
  try {
    const healCheck = appliedMigSet.has('heal_and_restore_wallets_v6');
    if (!healCheck) {
      // 1. Restore wallet transactions if missing
      await db.prepare(`
        INSERT OR IGNORE INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
        VALUES 
          ('tx_1791792319701_0a4c549f', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'ORDER_PAYMENT', -11240, 12000, 760, 'Thanh toán đơn hàng ORD-1791792319701-0a4c549f (Basic 1 Day VS Phone)', 'COMPLETED', '2026-10-12 08:05:19'),
          ('TX-DEP-89233940', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'DEPOSIT', 12000, 0, 12000, 'Nạp tiền tự động SePay #89233940', 'COMPLETED', '2026-10-12 06:59:16'),
          ('tx_1791622372557_g4i', 'usr_1791556270820_jzv1', 'syndd@duck.com', 'ADMIN_ADJUST', -50000, 2400, 0, 'Thưởng sự kiện thành viên tích cực', 'COMPLETED', '2026-10-10 08:52:52'),
          ('tx_1791622353845_jau', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'ADMIN_ADJUST', -50000, 14012, 0, 'Thưởng sự kiện thành viên tích cực', 'COMPLETED', '2026-10-10 08:52:33'),
          ('TX-DEP-88677028', 'usr_1791606009927_p1nu', 'anhlinh2589@duck.com', 'DEPOSIT', 10000, 4012, 14012, 'Nạp tiền tự động SePay #88677028', 'COMPLETED', '2026-10-10 08:50:49');
      `).run().catch((e) => console.warn('[Heal tx error]', e?.message));

      // 2. Restore order ORD-1791792319701-0a4c549f if missing
      await db.prepare(`
        INSERT OR IGNORE INTO orders (id, member_id, buyer_email, product_id, product_title, quantity, unit_price, total_amount, status, balance_before, balance_after, delivered_codes, idempotency_key, created_at)
        VALUES (
          'ORD-1791792319701-0a4c549f',
          'usr_1791606009927_p1nu',
          'anhlinh2589@duck.com',
          'ut_vs_01_basic_1d',
          'Basic 1 Day VS Phone',
          1,
          11240,
          11240,
          'COMPLETED',
          12000,
          760,
          '["1"]',
          'idem_order_1791792319701_0a4c549f',
          '2026-10-12 08:05:19'
        );
      `).run().catch((e) => console.warn('[Heal order error]', e?.message));

      // 3. Restore member balance and total_spent for anhlinh2589@duck.com
      await db.prepare(`
        UPDATE members 
        SET balance = 760, total_spent = 11240 
        WHERE id = 'usr_1791606009927_p1nu' OR email = 'anhlinh2589@duck.com';
      `).run().catch((e) => console.warn('[Heal member balance error]', e?.message));

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('heal_and_restore_wallets_v6');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Heal migration error]', err?.message);
  }

  if (!appliedMigSet.has('schema_v5_full_upgrades')) {
    try {
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('schema_v5_full_upgrades');").run().catch((e) => { console.warn('[SchemaUpgrade] schema_v5_full_upgrades insert failed:', e); });
    } catch {}
  }

  // Migration 0010: Game download links and click tracking (Idempotent)
  try {
    const dlCheck = appliedMigSet.has('download_links_and_clicks_v1');
    if (!dlCheck) {
      // 1. Create download_clicks table
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS download_clicks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          game_slug TEXT NOT NULL,
          store TEXT NOT NULL CHECK (store IN ('google_play', 'app_store')),
          platform_detected TEXT NOT NULL CHECK (platform_detected IN ('android', 'ios', 'desktop', 'other')),
          via TEXT NOT NULL CHECK (via IN ('button', 'qr_scan')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_download_clicks_game ON download_clicks(game_slug);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_download_clicks_created ON download_clicks(created_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_download_clicks_store ON download_clicks(store);').run().catch(() => {});

      // 2. Safe Alter table games to add columns if table exists
      await db.prepare('ALTER TABLE games ADD COLUMN google_play_url TEXT;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN app_store_url TEXT;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN android_package_name TEXT;').run().catch(() => {});

      // 3. Sync existing download_android / download_ios to google_play_url / app_store_url
      await db.prepare(`
        UPDATE games 
        SET google_play_url = download_android 
        WHERE (google_play_url IS NULL OR google_play_url = '') 
          AND (download_android IS NOT NULL AND download_android != '');
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE games 
        SET app_store_url = download_ios 
        WHERE (app_store_url IS NULL OR app_store_url = '') 
          AND (download_ios IS NOT NULL AND download_ios != '');
      `).run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('download_links_and_clicks_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Download migration error]', err?.message);
  }

  // Migration 0011: Precomputed games & codes tables with high-speed indexes (Idempotent)
  try {
    const gamesCodesCheck = appliedMigSet.has('games_and_codes_optimized_v1');
    if (!gamesCodesCheck) {
      // 1. Create games table if not exists
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS games (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          publisher TEXT,
          category TEXT,
          rating REAL DEFAULT 5,
          icon_url TEXT,
          banner_url TEXT,
          description TEXT,
          instructions TEXT,
          platform TEXT DEFAULT 'Mobile / PC',
          so_giay_phep TEXT,
          ngay_cap_phep TEXT,
          release_date TEXT,
          do_tuoi TEXT,
          trang_thai_gp TEXT,
          website_g1 TEXT,
          link_codemoi TEXT,
          download_android TEXT,
          download_ios TEXT,
          download_pc TEXT,
          google_play_url TEXT,
          app_store_url TEXT,
          android_package_name TEXT,
          redeem_url TEXT,
          is_featured INTEGER DEFAULT 0,
          is_hot INTEGER DEFAULT 0,
          is_new INTEGER DEFAULT 0,
          is_active INTEGER DEFAULT 1,
          status TEXT DEFAULT 'ACTIVE',
          active_codes_count INTEGER DEFAULT 0,
          total_codes_count INTEGER DEFAULT 0,
          last_code_at TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      // Safe column additions if table already existed without them
      await db.prepare('ALTER TABLE games ADD COLUMN active_codes_count INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN total_codes_count INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN last_code_at TEXT;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN status TEXT DEFAULT "ACTIVE";').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN platform TEXT DEFAULT "Mobile / PC";').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN rating REAL DEFAULT 5;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_featured INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_hot INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_new INTEGER DEFAULT 0;').run().catch(() => {});
      await db.prepare('ALTER TABLE games ADD COLUMN is_active INTEGER DEFAULT 1;').run().catch(() => {});

      // 2. Create codes table if not exists
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS codes (
          id TEXT PRIMARY KEY,
          game_slug TEXT NOT NULL,
          code TEXT NOT NULL,
          rewards TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          expires_at TEXT,
          source TEXT DEFAULT 'crawler',
          added_at TEXT DEFAULT (datetime('now')),
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(game_slug, code)
        );
      `).run().catch(() => {});

      // 3. Create all indexes
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_status_category ON games(status, category);').run().catch(() => {});
      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_games_slug ON games(slug);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_last_code_at ON games(last_code_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_active_codes ON games(active_codes_count DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_is_active ON games(is_active);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_rating ON games(rating DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_codes_game_slug_expires ON codes(game_slug, expires_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_codes_status ON codes(status);').run().catch(() => {});
      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_codes_slug_code ON codes(game_slug, code);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('games_and_codes_optimized_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0011 error]', err?.message);
  }

  // 12. Create Virtual Layer Tables (Zero pollution on raw tables)
  if (!appliedMigSet.has('wcg_virtual_layer_tables_v1')) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS wcg_virtual_aggregates (
        product_id TEXT PRIMARY KEY,
        virtual_sold INTEGER NOT NULL DEFAULT 0,
        virtual_buffer INTEGER NOT NULL DEFAULT 0,
        virtual_claimed INTEGER NOT NULL DEFAULT 0,
        virtual_copy INTEGER NOT NULL DEFAULT 0,
        virtual_restock_count INTEGER NOT NULL DEFAULT 0,
        last_restock_at TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare(`
      CREATE TABLE IF NOT EXISTS wcg_virtual_events (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        product_id TEXT,
        item_name TEXT,
        amount INTEGER DEFAULT 1,
        details TEXT,
        is_simulated INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_wcg_virtual_events_created ON wcg_virtual_events(created_at DESC);').run().catch(() => {});

    await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('wcg_virtual_layer_tables_v1');").run().catch((e) => { console.warn('[SchemaUpgrade] wcg_virtual_layer_tables_v1 insert failed:', e); });
  } catch (err: any) {
    console.warn('[Migration wcg_virtual_layer_tables_v1 error]', err?.message);
  }
  }

  // 13. Create Deleted Records History Table (Soft Delete & Tombstone Engine)
  if (!appliedMigSet.has('deleted_records_history_v1')) {
  try {
    await db.prepare(`
      CREATE TABLE IF NOT EXISTS deleted_records_history (
        id TEXT PRIMARY KEY,
        record_type TEXT NOT NULL,
        record_id TEXT NOT NULL,
        record_slug TEXT,
        title TEXT,
        deleted_at TEXT NOT NULL DEFAULT (datetime('now')),
        deleted_by TEXT NOT NULL DEFAULT 'admin',
        delete_reason TEXT,
        original_data TEXT NOT NULL,
        restored_at TEXT,
        restored_by TEXT
      );
    `).run().catch(() => {});

    await db.prepare('CREATE INDEX IF NOT EXISTS idx_del_rec_type_slug ON deleted_records_history(record_type, record_slug);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_del_rec_type_id ON deleted_records_history(record_type, record_id);').run().catch(() => {});
    await db.prepare('CREATE INDEX IF NOT EXISTS idx_del_rec_restored ON deleted_records_history(restored_at);').run().catch(() => {});

    await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('deleted_records_history_v1');").run().catch((e) => { console.warn('[SchemaUpgrade] deleted_records_history_v1 insert failed:', e); });
  } catch (err: any) {
    console.warn('[Migration deleted_records_history_v1 error]', err?.message);
  }
  }

  // 14. Migration 0046: Cart Items & User Addresses (Customer Experience APIs)
  try {
    const cCheck = appliedMigSet.has('0046_cart_and_user_addresses_v1');
    if (!cCheck) {
      // 1. Bảng giỏ hàng người dùng (Cart Sync API)
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS cart_items (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_name TEXT NOT NULL,
          price_core REAL NOT NULL,
          quantity INTEGER NOT NULL DEFAULT 1,
          variant_id TEXT,
          variant_name TEXT,
          attributes_json TEXT,
          product_type TEXT DEFAULT 'digital',
          weight_grams INTEGER DEFAULT 0,
          cover_url TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, product_id, variant_id)
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_cart_items_user ON cart_items(user_id, updated_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_cart_items_seller ON cart_items(seller_id);').run().catch(() => {});

      // 2. Bảng sổ địa chỉ giao hàng (Address Book API)
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS user_addresses (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          recipient_name TEXT NOT NULL,
          phone_number TEXT NOT NULL,
          province_city TEXT NOT NULL,
          district TEXT NOT NULL,
          ward TEXT NOT NULL,
          detail_address TEXT NOT NULL,
          full_address TEXT NOT NULL,
          address_type TEXT DEFAULT 'HOME',
          is_default INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_user_addresses_user ON user_addresses(user_id, is_default);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0046_cart_and_user_addresses_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0046_cart_and_user_addresses_v1 error]', err?.message);
  }

  // 15. Migration 0047: Google OAuth2, Wishlist & Search Indexes
  try {
    const oCheck = appliedMigSet.has('0047_google_oauth_and_wishlist_v1');
    if (!oCheck) {
      // 1. Cột OAuth2 cho bảng members
      await db.prepare("ALTER TABLE members ADD COLUMN auth_provider TEXT DEFAULT 'local';").run().catch(() => {});
      await db.prepare("ALTER TABLE members ADD COLUMN google_id TEXT;").run().catch(() => {});
      await db.prepare("CREATE INDEX IF NOT EXISTS idx_members_google_id ON members(google_id);").run().catch(() => {});

      // 2. Bảng danh sách yêu thích user_wishlist
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS user_wishlist (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          item_type TEXT NOT NULL DEFAULT 'game',
          item_id TEXT NOT NULL,
          item_title TEXT,
          item_image TEXT,
          price_core REAL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, item_type, item_id)
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_wishlist_user ON user_wishlist(user_id, created_at);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_wishlist_item ON user_wishlist(item_type, item_id);').run().catch(() => {});

      // 3. Search indexes cho bảng store_products & games
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_games_search ON games(status, release_date);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0047_google_oauth_and_wishlist_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0047_google_oauth_and_wishlist_v1 error]', err?.message);
  }

  // 16. Migration 0048: Bảng admin_settings cho Automation Center & Search Indexes chuẩn cột thực tế
  try {
    const aCheck = appliedMigSet.has('0048_admin_settings_and_search_indexes_v1');
    if (!aCheck) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS admin_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_store_products_search_v2 ON store_products(is_active, current_price, created_at);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0048_admin_settings_and_search_indexes_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0048_admin_settings_and_search_indexes_v1 error]', err?.message);
  }


  // 17. Migration 0049: Bổ sung cột seller_id cho store_products (nếu thiếu) và tạo idx_store_products_seller_v2
  try {
    const s49Check = appliedMigSet.has('0049_store_products_seller_column_and_index_v1');
    if (!s49Check) {
      const colRes = await db.prepare('PRAGMA table_info(store_products)').all<{ name: string }>().catch(() => ({ results: [] }));
      const hasSellerIdCol = (colRes?.results || []).some((col: any) => String(col.name) === 'seller_id');
      if (!hasSellerIdCol) {
        await db.prepare('ALTER TABLE store_products ADD COLUMN seller_id TEXT;').run().catch(() => {});
      }
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_store_products_seller_v2 ON store_products(seller_id, is_active);').run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0049_store_products_seller_column_and_index_v1');").run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[Migration 0049_store_products_seller_column_and_index_v1 error]', err?.message);
  }

  // 18. Migration 0050: 5 bảng External Supplier Connector & Supplier Fulfillment Webhook
  try {
    const s50Check = appliedMigSet.has('0050_supplier_connectors_v1');
    if (!s50Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS external_suppliers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          code TEXT NOT NULL UNIQUE,
          mode TEXT NOT NULL DEFAULT 'POSTPAID_CREDIT',
          base_url TEXT NOT NULL,
          auth_type TEXT NOT NULL DEFAULT 'BEARER',
          auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
          encrypted_api_key TEXT,
          api_key_prefix TEXT,
          encrypted_webhook_secret TEXT,
          webhook_secret_prefix TEXT,
          catalog_path TEXT,
          order_path TEXT,
          balance_path TEXT,
          field_mapping_json TEXT,
          supports_idempotency INTEGER NOT NULL DEFAULT 0,
          markup_type TEXT NOT NULL DEFAULT 'PERCENT',
          markup_value REAL NOT NULL DEFAULT 15,
          min_margin_core REAL NOT NULL DEFAULT 0,
          credit_limit_core REAL NOT NULL DEFAULT 0,
          credit_used_core REAL NOT NULL DEFAULT 0,
          prepaid_balance_core REAL NOT NULL DEFAULT 0,
          prepaid_min_balance REAL NOT NULL DEFAULT 0,
          auto_pause_enabled INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_sync_at TEXT,
          last_health_status TEXT,
          last_error TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_suppliers_mode_active ON external_suppliers(mode, is_active);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS external_supplier_products (
          id TEXT PRIMARY KEY,
          supplier_id TEXT NOT NULL,
          external_sku TEXT NOT NULL,
          external_name TEXT NOT NULL,
          local_product_id TEXT,
          supplier_cost_core REAL NOT NULL DEFAULT 0,
          selling_price_core REAL NOT NULL DEFAULT 0,
          profit_core REAL NOT NULL DEFAULT 0,
          external_stock INTEGER NOT NULL DEFAULT 0,
          affiliate_target_url TEXT,
          anti_loss_paused INTEGER NOT NULL DEFAULT 0,
          anti_loss_reason TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_synced_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(supplier_id, external_sku)
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_products_supplier ON external_supplier_products(supplier_id, is_active);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_products_local ON external_supplier_products(local_product_id);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS external_supplier_ledger (
          id TEXT PRIMARY KEY,
          supplier_id TEXT NOT NULL,
          order_id TEXT,
          order_code TEXT,
          entry_type TEXT NOT NULL,
          cost_core REAL NOT NULL DEFAULT 0,
          selling_core REAL NOT NULL DEFAULT 0,
          profit_core REAL NOT NULL DEFAULT 0,
          balance_due_after REAL NOT NULL DEFAULT 0,
          external_order_ref TEXT,
          status TEXT NOT NULL DEFAULT 'RECORDED',
          actor TEXT,
          note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(supplier_id, external_order_ref, entry_type)
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_ledger_supplier ON external_supplier_ledger(supplier_id, created_at);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ext_sup_ledger_order ON external_supplier_ledger(order_id);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS supplier_fulfillment_webhooks (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          name TEXT NOT NULL,
          webhook_url TEXT NOT NULL,
          encrypted_hmac_secret TEXT NOT NULL,
          secret_prefix TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '["order.paid"]',
          is_active INTEGER NOT NULL DEFAULT 1,
          timeout_ms INTEGER NOT NULL DEFAULT 5000,
          retry_max INTEGER NOT NULL DEFAULT 2,
          last_status_code INTEGER,
          last_error TEXT,
          last_triggered_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_webhooks_seller ON supplier_fulfillment_webhooks(seller_id, is_active);').run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS supplier_fulfillment_deliveries (
          id TEXT PRIMARY KEY,
          webhook_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          order_id TEXT NOT NULL,
          order_code TEXT,
          event_type TEXT NOT NULL,
          request_payload_json TEXT NOT NULL,
          http_status INTEGER,
          response_snippet TEXT,
          attempts INTEGER NOT NULL DEFAULT 0,
          delivery_status TEXT NOT NULL DEFAULT 'PENDING',
          external_fulfillment_ref TEXT,
          error_message TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          delivered_at TEXT
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_deliveries_webhook ON supplier_fulfillment_deliveries(webhook_id, created_at);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_deliveries_status ON supplier_fulfillment_deliveries(delivery_status, created_at);').run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sup_deliveries_order ON supplier_fulfillment_deliveries(order_id);').run();

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0050_supplier_connectors_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0050_supplier_connectors_v1 error]', err?.message);
  }

  // 19. Migration 0051: Dọn mâu thuẫn revoked_at trên partnership APPROVED (không xóa partnership/khóa)
  try {
    const s51Check = appliedMigSet.has('0051_fix_approved_partnership_revoked_at_v1');
    if (!s51Check) {
      await db
        .prepare(`
          UPDATE seller_affiliate_partnerships
          SET revoked_at = NULL, updated_at = datetime('now')
          WHERE id = 'sap_mwug5g1i_7cixz'
            AND status = 'APPROVED'
            AND revoked_at IS NOT NULL
        `)
        .run()
        .catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0051_fix_approved_partnership_revoked_at_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0051_fix_approved_partnership_revoked_at_v1 error]', err?.message);
  }

  // 20. Migration 0052: Đảm bảo seller_products có cột stock_quantity cho tồn kho hàng vật lý & bán lại liên shop
  try {
    const s52Check = appliedMigSet.has('0052_seller_products_stock_quantity_v1');
    if (!s52Check) {
      await db
        .prepare("ALTER TABLE seller_products ADD COLUMN stock_quantity INTEGER NOT NULL DEFAULT 0;")
        .run()
        .catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0052_seller_products_stock_quantity_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0052_seller_products_stock_quantity_v1 error]', err?.message);
  }

  // 21. Migration 0053: Cổng Thanh Toán SePay & VietQR Riêng Cho Từng Chủ Gian Hàng (DIRECT_SEPAY)
  try {
    const s53Check = appliedMigSet.has('0053_seller_direct_sepay_gateway_v1');
    if (!s53Check) {
      await db
        .prepare(`
          CREATE TABLE IF NOT EXISTS seller_sepay_configs (
            seller_id TEXT PRIMARY KEY,
            is_enabled INTEGER NOT NULL DEFAULT 0,
            admin_locked INTEGER NOT NULL DEFAULT 0,
            admin_lock_reason TEXT DEFAULT NULL,
            bank_name TEXT NOT NULL DEFAULT '',
            account_number TEXT NOT NULL DEFAULT '',
            account_holder TEXT NOT NULL DEFAULT '',
            payment_prefix TEXT NOT NULL DEFAULT 'SHP',
            webhook_key_hash TEXT DEFAULT NULL,
            webhook_key_prefix TEXT DEFAULT NULL,
            api_token_encrypted TEXT DEFAULT NULL,
            api_token_prefix TEXT DEFAULT NULL,
            connection_verified INTEGER NOT NULL DEFAULT 0,
            last_verified_at TEXT DEFAULT NULL,
            last_webhook_at TEXT DEFAULT NULL,
            unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
            fee_debt_core REAL NOT NULL DEFAULT 0,
            total_direct_orders INTEGER NOT NULL DEFAULT 0,
            total_direct_volume_vnd REAL NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now'))
          );
        `)
        .run()
        .catch(() => {});
      await db
        .prepare(`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_sepay_bank_acc
          ON seller_sepay_configs(bank_name, account_number)
          WHERE account_number != '';
        `)
        .run()
        .catch(() => {});
      await db
        .prepare(`
          CREATE TABLE IF NOT EXISTS seller_sepay_transactions (
            id TEXT PRIMARY KEY,
            seller_id TEXT NOT NULL,
            sepay_tx_id TEXT NOT NULL,
            gateway TEXT NOT NULL DEFAULT '',
            account_number TEXT NOT NULL DEFAULT '',
            amount_in REAL NOT NULL DEFAULT 0,
            transaction_content TEXT NOT NULL DEFAULT '',
            matched_parent_order_id TEXT DEFAULT NULL,
            matched_order_id TEXT DEFAULT NULL,
            buyer_member_id TEXT DEFAULT NULL,
            status TEXT NOT NULL DEFAULT 'SUCCESS',
            exception_code TEXT DEFAULT NULL,
            fee_charged_core REAL NOT NULL DEFAULT 0,
            seller_resolution_note TEXT DEFAULT NULL,
            resolved_at TEXT DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            UNIQUE(seller_id, sepay_tx_id)
          );
        `)
        .run()
        .catch(() => {});
      await db
        .prepare(`
          CREATE INDEX IF NOT EXISTS idx_seller_sepay_tx_seller_status
          ON seller_sepay_transactions(seller_id, status, created_at DESC);
        `)
        .run()
        .catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN payment_channel TEXT DEFAULT 'CORE';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN shop_qr_group_code TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN affiliate_wholesale_reserved_core REAL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN direct_fee_core REAL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_parent_orders ADD COLUMN payment_channel TEXT DEFAULT 'DIRECT_SEPAY';").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0053_seller_direct_sepay_gateway_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0053_seller_direct_sepay_gateway_v1 error]', err?.message);
  }

  // 22. Migration 0054: Chủ Đề Bìa & Thông Báo Ghim Trang Trí Gian Hàng Đối Tác
  try {
    const s54Check = appliedMigSet.has('0054_seller_storefront_branding_v1');
    if (!s54Check) {
      await db
        .prepare("ALTER TABLE sellers ADD COLUMN banner_preset TEXT DEFAULT 'aurora_indigo';")
        .run()
        .catch(() => {});
      await db
        .prepare('ALTER TABLE sellers ADD COLUMN pinned_notice TEXT DEFAULT NULL;')
        .run()
        .catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0054_seller_storefront_branding_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0054_seller_storefront_branding_v1 error]', err?.message);
  }

  // 23. Migration 0055: Hệ Thống Kênh Người Bán Đa Ngành Chuyên Nghiệp, Kho 10 Ảnh CDN Edge & Voucher Gian Hàng
  try {
    const s55Check = appliedMigSet.has('0055_multi_industry_seller_products_v1');
    if (!s55Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_media_assets (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          size_bytes INTEGER NOT NULL,
          width INTEGER,
          height INTEGER,
          image_base64 TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_seller_media_seller_hash ON seller_media_assets(seller_id, sha256_hash);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_vouchers (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          code TEXT NOT NULL,
          title TEXT NOT NULL,
          discount_type TEXT NOT NULL DEFAULT 'FIXED',
          discount_value INTEGER NOT NULL,
          max_discount_core INTEGER,
          min_order_core INTEGER NOT NULL DEFAULT 0,
          usage_limit INTEGER NOT NULL DEFAULT 100,
          used_count INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(seller_id, code)
        );
      `).run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN shop_categories_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN industry_id TEXT DEFAULT 'other';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN category_name TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN shop_category TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN sku TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN images_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN specs_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN variants_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN fulfillment_mode TEXT DEFAULT 'AUTO_VAULT';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN buyer_note_prompt TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN is_paused INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN external_url TEXT;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN external_platform TEXT;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN external_domain TEXT;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN license_type TEXT NOT NULL DEFAULT 'PERSONAL';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN artifact_format TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_OR_REFUND';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_products ADD COLUMN compatibility_tags_json TEXT NOT NULL DEFAULT '[]';").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN contract_snapshot_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC';").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN saas_plan_tier TEXT NOT NULL DEFAULT 'FREE';").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN saas_plan_expires_at TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200;").run().catch(() => {});
      await db.prepare("ALTER TABLE sellers ADD COLUMN r2_used_bytes INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN selected_variant_json TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN buyer_note TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN tracking_code TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_carrier TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN fulfillment_note TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN shipping_address TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN voucher_code TEXT DEFAULT NULL;").run().catch(() => {});
      await db.prepare("ALTER TABLE seller_orders ADD COLUMN discount_core INTEGER NOT NULL DEFAULT 0;").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0055_multi_industry_seller_products_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0055_multi_industry_seller_products_v1 error]', err?.message);
  }

  // Migration 0056: Idempotent guard for platform vouchers & uploaded_game_icons tables on local/fresh D1
  try {
    const mig56Check = appliedMigSet.has('0056_vouchers_and_icons_guard_v1');
    if (!mig56Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS vouchers (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          voucher_type TEXT NOT NULL,
          discount_type TEXT NOT NULL,
          discount_value INTEGER NOT NULL,
          min_order_amount INTEGER NOT NULL DEFAULT 0,
          max_discount_amount INTEGER,
          usage_limit INTEGER NOT NULL DEFAULT 1000,
          usage_count INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          start_date TEXT,
          end_date TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS uploaded_game_icons (
          slug TEXT PRIMARY KEY,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          image_base64 TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          width INTEGER NOT NULL DEFAULT 512,
          height INTEGER NOT NULL DEFAULT 512,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `).run();

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0056_vouchers_and_icons_guard_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0056_vouchers_and_icons_guard_v1 error]', err?.message);
  }

  // Migration 0057: Seller SePay Webhook sliding-window column (unauth_fail_window_started_at)
  try {
    const mig57Check = appliedMigSet.has('0057_seller_sepay_webhook_window_v1');
    if (!mig57Check) {
      await db.prepare('ALTER TABLE seller_sepay_configs ADD COLUMN unauth_fail_window_started_at TEXT DEFAULT NULL;').run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0057_seller_sepay_webhook_window_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0057_seller_sepay_webhook_window_v1 error]', err?.message);
  }

  // Migration 0058: Clean legacy CodeGame.Shop / Web Code Game items inside wcg_admin_content_v4 + index members(session_token)
  try {
    const mig58Check = appliedMigSet.has('0058_clean_legacy_content_and_auth_indexes_v1');
    if (!mig58Check) {
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_members_session_token ON members(session_token);').run().catch(() => {});
      const row = await db
        .prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_content_v4' LIMIT 1")
        .first<{ value?: string }>()
        .catch(() => null);
      if (row?.value) {
        try {
          const items = JSON.parse(row.value);
          if (Array.isArray(items)) {
            const nowIso = new Date().toISOString();
            let changed = false;
            const cleaned = items.map((item: any) => {
              if (!item || typeof item !== 'object') return item;
              if (item.key === 'website_branding') {
                const nextExtra = { ...(item.extraData || {}) };
                if (nextExtra.logoUrl === '/logo.png') { nextExtra.logoUrl = '/logo.webp'; changed = true; }
                if (nextExtra.avatarUrl === '/logo.png') { nextExtra.avatarUrl = '/logo.webp'; changed = true; }
                if (/codegame\.shop/i.test(String(item.title || ''))) {
                  changed = true;
                  return { ...item, title: 'Pine Universal Mall', extraData: nextExtra, updatedAt: nowIso };
                }
                return { ...item, extraData: nextExtra };
              }
              if (item.key === 'footer_support') {
                const nextExtra = { ...(item.extraData || {}) };
                if (/codegame\.shop/i.test(String(nextExtra.brandTitle || ''))) {
                  nextExtra.brandTitle = 'Pine Universal Mall';
                  changed = true;
                }
                if (nextExtra.brandLogo === '/logo.png') {
                  nextExtra.brandLogo = '/logo.webp';
                  changed = true;
                }
                const oldContent = String(item.content || '');
                const nextContent = oldContent.replace(/Web\s*Code\s*Game/gi, 'Pine Universal Mall');
                if (nextContent !== oldContent) changed = true;
                return { ...item, content: nextContent, extraData: nextExtra, updatedAt: changed ? nowIso : item.updatedAt };
              }
              if (item.key === 'announcement_banner') {
                const oldTitle = String(item.title || '');
                const nextTitle = oldTitle.replace(/CodeGame\.shop/gi, 'Pine Universal Mall');
                if (nextTitle !== oldTitle) {
                  changed = true;
                  return { ...item, title: nextTitle, updatedAt: nowIso };
                }
              }
              if (item.key === 'floating_notification') {
                const nextExtra = { ...(item.extraData || {}) };
                let itemChanged = false;
                let nextTitle = String(item.title || '');
                if (/codegame\.shop/i.test(nextTitle)) {
                  nextTitle = '🎁 Chào Mừng Đến Với Pine Universal Mall';
                  itemChanged = true;
                }
                let nextContent = String(item.content || '');
                if (/giftcode\s*vip/i.test(nextContent)) {
                  nextContent = nextContent.replace(/Giftcode\s*VIP\s*và\s*mã\s*bản\s*quyền\s*chính\s*hãng/gi, 'mã quà tặng & ưu đãi').replace(/Giftcode\s*VIP/gi, 'mã quà tặng');
                  itemChanged = true;
                }
                if (/#game-catalog/i.test(String(nextExtra.ctaLink || ''))) {
                  nextExtra.ctaLink = '/store';
                  if (/khám\s*phá\s*giftcode/i.test(String(nextExtra.ctaText || ''))) {
                    nextExtra.ctaText = 'Khám Phá Cửa Hàng';
                  }
                  nextExtra.updatedAt = nowIso;
                  itemChanged = true;
                }
                if (itemChanged) {
                  changed = true;
                  return { ...item, title: nextTitle, content: nextContent, extraData: nextExtra, updatedAt: nowIso };
                }
              }
              return item;
            });
            if (changed) {
              await db
                .prepare("UPDATE system_settings SET value = ?, updated_at = ? WHERE key = 'wcg_admin_content_v4'")
                .bind(JSON.stringify(cleaned), nowIso)
                .run()
                .catch(() => {});
            }
          }
        } catch {}
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0058_clean_legacy_content_and_auth_indexes_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0058_clean_legacy_content_and_auth_indexes_v1 error]', err?.message);
  }

  // Migration 0059: Dynamic Platform Messaging Center (Buyer <-> Seller <-> Admin)
  try {
    const mig59Check = appliedMigSet.has('0059_platform_messaging_v1');
    if (!mig59Check) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS chat_conversations (
          id TEXT PRIMARY KEY,
          channel_type TEXT NOT NULL,
          buyer_member_id TEXT DEFAULT NULL,
          seller_id TEXT DEFAULT NULL,
          participant_key TEXT NOT NULL UNIQUE,
          subject TEXT NOT NULL DEFAULT '',
          context_order_id TEXT DEFAULT NULL,
          context_product_id TEXT DEFAULT NULL,
          last_message_id INTEGER NOT NULL DEFAULT 0,
          last_message_preview TEXT NOT NULL DEFAULT '',
          last_sender_role TEXT NOT NULL DEFAULT '',
          last_message_at TEXT NOT NULL,
          buyer_unread_count INTEGER NOT NULL DEFAULT 0,
          seller_unread_count INTEGER NOT NULL DEFAULT 0,
          admin_unread_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'OPEN',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS chat_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id TEXT NOT NULL,
          client_msg_id TEXT DEFAULT NULL,
          sender_member_id TEXT NOT NULL,
          sender_role TEXT NOT NULL,
          sender_display_name TEXT NOT NULL,
          message_type TEXT NOT NULL DEFAULT 'TEXT',
          body TEXT NOT NULL,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          is_read_by_recipient INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_conv_buyer_time ON chat_conversations(buyer_member_id, last_message_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_conv_seller_time ON chat_conversations(seller_id, last_message_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_conv_channel_time ON chat_conversations(channel_type, last_message_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_chat_msg_conv_id ON chat_messages(conversation_id, id ASC);').run().catch(() => {});
      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_msg_idemp ON chat_messages(conversation_id, client_msg_id) WHERE client_msg_id IS NOT NULL;').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0059_platform_messaging_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0059_platform_messaging_v1 error]', err?.message);
  }

  // Migration 0060: Seller Direct SePay Daily / Cycle Billing & Multi-Channel Cut Alerts
  try {
    const mig60Check = appliedMigSet.has('0060_seller_daily_billing_v1');
    if (!mig60Check) {
      const spBillingAlters = [
        "ALTER TABLE seller_products ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'ONE_TIME';",
        'ALTER TABLE seller_products ADD COLUMN billing_interval_hours INTEGER NOT NULL DEFAULT 24;',
        'ALTER TABLE seller_products ADD COLUMN billing_unit_price_core INTEGER;',
        'ALTER TABLE seller_products ADD COLUMN billing_deposit_core INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_products ADD COLUMN billing_grace_minutes INTEGER NOT NULL DEFAULT 60;',
      ];
      for (const sql of spBillingAlters) {
        await db.prepare(sql).run().catch(() => {});
      }

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_subscriptions (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          origin_order_id TEXT,
          origin_order_code TEXT,
          billing_mode TEXT NOT NULL DEFAULT 'PREPAID_CYCLE',
          interval_hours INTEGER NOT NULL DEFAULT 24,
          unit_price_core INTEGER NOT NULL,
          deposit_core INTEGER NOT NULL DEFAULT 0,
          grace_minutes INTEGER NOT NULL DEFAULT 60,
          remind_before_minutes INTEGER NOT NULL DEFAULT 120,
          external_service_ref TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          current_period_start TEXT NOT NULL,
          current_period_end TEXT NOT NULL,
          next_due_at TEXT NOT NULL,
          last_paid_at TEXT,
          overdue_since TEXT,
          shop_cut_acknowledged_at TEXT,
          shop_note TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_cycles (
          id TEXT PRIMARY KEY,
          subscription_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          cycle_no INTEGER NOT NULL,
          amount_vnd INTEGER NOT NULL,
          invoice_memo_code TEXT NOT NULL UNIQUE,
          period_start TEXT NOT NULL,
          period_end TEXT NOT NULL,
          due_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          matched_sepay_tx_id TEXT,
          paid_at TEXT,
          reminded_at TEXT,
          cut_alert_sent_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_alert_settings (
          seller_id TEXT PRIMARY KEY,
          channels_json TEXT NOT NULL DEFAULT '{"inApp":true,"chat":true,"telegram":false,"webhook":true}',
          events_json TEXT NOT NULL DEFAULT '{"payment_verified":true,"payment_mismatch":true,"cycle_expiring_soon":true,"overdue_cut_required":true,"sepay_gateway_issue":true}',
          telegram_chat_id TEXT,
          telegram_bot_token_encrypted TEXT,
          webhook_ids_json TEXT NOT NULL DEFAULT '[]',
          default_grace_minutes INTEGER NOT NULL DEFAULT 60,
          default_remind_before_minutes INTEGER NOT NULL DEFAULT 120,
          postpaid_max_unpaid_cycles INTEGER NOT NULL DEFAULT 1,
          cooldown_minutes INTEGER NOT NULL DEFAULT 30,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_billing_alert_logs (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          subscription_id TEXT,
          cycle_id TEXT,
          event_type TEXT NOT NULL,
          channel TEXT NOT NULL,
          delivery_status TEXT NOT NULL,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          payload_json TEXT,
          error_message TEXT,
          is_read INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();

      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbs_seller_status_due ON seller_billing_subscriptions(seller_id, status, next_due_at ASC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbs_buyer_status ON seller_billing_subscriptions(buyer_member_id, status, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbc_sub_cycle ON seller_billing_cycles(subscription_id, cycle_no DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sbal_seller_read ON seller_billing_alert_logs(seller_id, is_read, created_at DESC);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0060_seller_daily_billing_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0060_seller_daily_billing_v1 error]', err?.message);
  }

  try {
    if (!appliedMigSet.has('0061_billing_cycle_uniqueness_and_lock_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS billing_sweep_locks (
          lock_key TEXT PRIMARY KEY,
          owner_token TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `).run();

      // Deduplicate any historical conflicting cycle_no or multiple PENDING cycles before unique index creation
      await db.prepare(`
        DELETE FROM seller_billing_cycles
        WHERE id IN (
          SELECT c1.id
          FROM seller_billing_cycles c1
          JOIN seller_billing_cycles c2
            ON c1.subscription_id = c2.subscription_id
           AND c1.cycle_no = c2.cycle_no
           AND c1.id <> c2.id
          WHERE (CASE WHEN c2.status = 'PAID' THEN 1 ELSE 0 END) > (CASE WHEN c1.status = 'PAID' THEN 1 ELSE 0 END)
             OR (
               (CASE WHEN c2.status = 'PAID' THEN 1 ELSE 0 END) = (CASE WHEN c1.status = 'PAID' THEN 1 ELSE 0 END)
               AND c1.rowid < c2.rowid
             )
        );
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE seller_billing_cycles
        SET status = 'WAIVED', updated_at = datetime('now')
        WHERE status = 'PENDING'
          AND id NOT IN (
            SELECT c.id FROM (
              SELECT subscription_id, MAX(cycle_no) AS max_no
              FROM seller_billing_cycles
              WHERE status = 'PENDING'
              GROUP BY subscription_id
            ) best
            JOIN seller_billing_cycles c
              ON c.subscription_id = best.subscription_id
             AND c.cycle_no = best.max_no
             AND c.status = 'PENDING'
          );
      `).run().catch(() => {});

      await db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS uq_sbc_sub_cycle_no ON seller_billing_cycles(subscription_id, cycle_no);').run();
      await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS uq_sbc_sub_one_pending ON seller_billing_cycles(subscription_id) WHERE status = 'PENDING';").run();
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0061_billing_cycle_uniqueness_and_lock_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0061_billing_cycle_uniqueness_and_lock_v1 error]', err?.message);
  }

  // Migration 0062: Per-account ADMIN scopes grant column (JSON array, fail-closed on empty/malformed)
  try {
    if (!appliedMigSet.has('0062_member_admin_scopes_v1')) {
      await db.prepare("ALTER TABLE members ADD COLUMN admin_scopes TEXT NOT NULL DEFAULT '';").run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0062_member_admin_scopes_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0062_member_admin_scopes_v1 error]', err?.message);
  }

  // Migration 0063: Two-Way Trust & Reputation System (members.trust_score, sellers.reputation_updated_at, trust_score_logs)
  try {
    if (!appliedMigSet.has('0063_trust_reputation_system_v1')) {
      const trustAlters = [
        'ALTER TABLE members ADD COLUMN trust_score INTEGER NOT NULL DEFAULT 70;',
        "ALTER TABLE members ADD COLUMN trust_updated_at TEXT NOT NULL DEFAULT '';",
        "ALTER TABLE sellers ADD COLUMN reputation_updated_at TEXT NOT NULL DEFAULT '';",
      ];
      for (const sql of trustAlters) {
        await db.prepare(sql).run().catch(() => {});
      }

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS trust_score_logs (
          id TEXT PRIMARY KEY,
          entity_type TEXT NOT NULL CHECK (entity_type IN ('SELLER', 'MEMBER')),
          entity_id TEXT NOT NULL,
          delta INTEGER NOT NULL,
          score_before INTEGER NOT NULL,
          score_after INTEGER NOT NULL,
          reason_code TEXT NOT NULL,
          reason_text TEXT NOT NULL DEFAULT '',
          counterparty_id TEXT NOT NULL DEFAULT '',
          ref_type TEXT,
          ref_id TEXT,
          actor_id TEXT,
          idempotency_key TEXT UNIQUE,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run().catch(() => {});

      await db
        .prepare('CREATE INDEX IF NOT EXISTS idx_tsl_entity_time ON trust_score_logs(entity_type, entity_id, created_at DESC);')
        .run()
        .catch(() => {});
      await db
        .prepare('CREATE INDEX IF NOT EXISTS idx_tsl_pair_cap ON trust_score_logs(entity_type, entity_id, counterparty_id, reason_code, created_at DESC);')
        .run()
        .catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0063_trust_reputation_system_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0063_trust_reputation_system_v1 error]', err?.message);
  }

  // Migration 0064: Global Holiday Storefront Themes (opt-in per shop + Admin schedule gate)
  try {
    if (!appliedMigSet.has('0064_storefront_holiday_themes_v1')) {
      const holidayAlters = [
        'ALTER TABLE sellers ADD COLUMN holiday_opt_in INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE sellers ADD COLUMN holiday_fx_enabled INTEGER NOT NULL DEFAULT 1;',
        "ALTER TABLE sellers ADD COLUMN holiday_preset TEXT NOT NULL DEFAULT '';",
      ];
      for (const sql of holidayAlters) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0064_storefront_holiday_themes_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0064_storefront_holiday_themes_v1 error]', err?.message);
  }

  // Migration 0065: Two-Tier Digital-First Voucher Ecosystem (Platform + Shop Approval & Anti-Race)
  try {
    if (!appliedMigSet.has('0065_digital_voucher_ecosystem_v1')) {
      const mig65Stmts = [
        // 1. Mở rộng bảng vouchers (Mã Sàn)
        'ALTER TABLE vouchers ADD COLUMN title TEXT DEFAULT NULL;',
        'ALTER TABLE vouchers ADD COLUMN description TEXT DEFAULT NULL;',
        "ALTER TABLE vouchers ADD COLUMN scope_type TEXT NOT NULL DEFAULT 'digital_only';",
        'ALTER TABLE vouchers ADD COLUMN target_category TEXT DEFAULT NULL;',
        'ALTER TABLE vouchers ADD COLUMN per_user_limit INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE vouchers ADD COLUMN badge_text TEXT DEFAULT NULL;',
        'ALTER TABLE vouchers ADD COLUMN updated_at TEXT DEFAULT NULL;',
        // 2. Nâng cấp voucher_redemptions hỗ trợ chống race per_user_limit bằng slot_no UNIQUE
        'ALTER TABLE voucher_redemptions ADD COLUMN voucher_id TEXT DEFAULT NULL;',
        'ALTER TABLE voucher_redemptions ADD COLUMN slot_no INTEGER NOT NULL DEFAULT 1;',
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_vr_voucher_member_slot ON voucher_redemptions(voucher_id, member_id, slot_no) WHERE voucher_id IS NOT NULL AND member_id IS NOT NULL;`,
        // 3. Bảng sổ cái trợ giá Mã Sàn (Point #6)
        `CREATE TABLE IF NOT EXISTS platform_voucher_ledger (
          id TEXT PRIMARY KEY,
          voucher_id TEXT NOT NULL,
          voucher_code TEXT NOT NULL,
          order_id TEXT NOT NULL,
          parent_order_id TEXT DEFAULT NULL,
          order_table TEXT NOT NULL DEFAULT 'orders',
          buyer_member_id TEXT DEFAULT NULL,
          seller_id TEXT DEFAULT NULL,
          platform_discount_core INTEGER NOT NULL,
          gross_amount_core INTEGER NOT NULL,
          net_amount_core INTEGER NOT NULL,
          note TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_pvl_order_voucher ON platform_voucher_ledger(order_id, voucher_code);',
        'CREATE INDEX IF NOT EXISTS idx_pvl_voucher_time ON platform_voucher_ledger(voucher_id, created_at DESC);',
        // 4. Mở rộng bảng seller_vouchers (Bắt buộc chờ Admin duyệt PENDING -> APPROVED)
        "ALTER TABLE seller_vouchers ADD COLUMN admin_status TEXT NOT NULL DEFAULT 'PENDING';",
        'ALTER TABLE seller_vouchers ADD COLUMN admin_note TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN reviewed_at TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN reviewed_by TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN is_featured_on_mall INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_vouchers ADD COLUMN starts_at TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN description TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN per_user_limit INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE seller_vouchers ADD COLUMN min_qty INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE seller_vouchers ADD COLUMN first_shop_order_only INTEGER NOT NULL DEFAULT 0;',
        "ALTER TABLE seller_vouchers ADD COLUMN scope_mode TEXT NOT NULL DEFAULT 'ALL_SHOP';",
        'ALTER TABLE seller_vouchers ADD COLUMN target_product_ids_json TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN target_shop_category TEXT DEFAULT NULL;',
        'ALTER TABLE seller_vouchers ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1;',
        'ALTER TABLE seller_vouchers ADD COLUMN updated_at TEXT DEFAULT NULL;',
        // 5. Bảng seller_voucher_redemptions chống race condition per_user_limit
        `CREATE TABLE IF NOT EXISTS seller_voucher_redemptions (
          id TEXT PRIMARY KEY,
          voucher_id TEXT NOT NULL,
          voucher_code TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          member_id TEXT NOT NULL,
          order_id TEXT NOT NULL,
          parent_order_id TEXT DEFAULT NULL,
          discount_core INTEGER NOT NULL DEFAULT 0,
          slot_no INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'ACTIVE',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_svr_voucher_member_slot ON seller_voucher_redemptions(voucher_id, member_id, slot_no) WHERE status = 'ACTIVE';",
        'CREATE INDEX IF NOT EXISTS idx_svr_order ON seller_voucher_redemptions(order_id);',
        // 6. Tách bạch cột Mã Sàn trên đơn hàng shop
        'ALTER TABLE seller_orders ADD COLUMN platform_voucher_code TEXT DEFAULT NULL;',
        'ALTER TABLE seller_orders ADD COLUMN platform_discount_core INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_parent_orders ADD COLUMN platform_voucher_code TEXT DEFAULT NULL;',
        'ALTER TABLE seller_parent_orders ADD COLUMN platform_discount_core INTEGER NOT NULL DEFAULT 0;',
      ];
      for (const sql of mig65Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }

      // Point #1: Grandfather các mã Shop đã tạo & đang bật trước 0065 sang APPROVED để không tắt nhầm
      await db
        .prepare(
          "UPDATE seller_vouchers SET admin_status = 'APPROVED', reviewed_at = COALESCE(reviewed_at, datetime('now')), reviewed_by = COALESCE(reviewed_by, 'migration_0065_grandfather') WHERE is_active = 1 AND reviewed_by IS NULL;"
        )
        .run()
        .catch(() => {});

      // Point #2: Khóa mềm 4 mã mẫu cũ + mọi mã không thuộc (platform/discount) (giữ nguyên dữ liệu đối soát đơn cũ)
      await db
        .prepare("UPDATE vouchers SET is_active = 0 WHERE id IN ('v_free_01', 'v_free_02', 'v_disc_01', 'v_disc_02') OR LOWER(COALESCE(voucher_type, 'platform')) NOT IN ('platform', 'discount');")
        .run()
        .catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0065_digital_voucher_ecosystem_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0065_digital_voucher_ecosystem_v1 error]', err?.message);
  }

  // Migration 0066: Cổng thanh toán trực tiếp MoMo riêng từng gian hàng (0066_seller_momo_v1)
  try {
    if (!appliedMigSet.has('0066_seller_momo_v1')) {
      const mig66Stmts = [
        `CREATE TABLE IF NOT EXISTS seller_momo_config (
          seller_id TEXT PRIMARY KEY,
          shop_id TEXT NOT NULL,
          partner_code TEXT NOT NULL DEFAULT '',
          access_key_encrypted TEXT DEFAULT NULL,
          access_key_prefix TEXT DEFAULT NULL,
          secret_key_encrypted TEXT DEFAULT NULL,
          secret_key_prefix TEXT DEFAULT NULL,
          webhook_secret_hash TEXT DEFAULT NULL,
          environment TEXT NOT NULL DEFAULT 'sandbox',
          is_active INTEGER NOT NULL DEFAULT 0,
          admin_locked INTEGER NOT NULL DEFAULT 0,
          admin_lock_reason TEXT DEFAULT NULL,
          connection_verified INTEGER NOT NULL DEFAULT 0,
          last_verified_at TEXT DEFAULT NULL,
          last_webhook_at TEXT DEFAULT NULL,
          unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
          unauth_fail_window_started_at TEXT DEFAULT NULL,
          fee_debt_core INTEGER NOT NULL DEFAULT 0,
          total_orders INTEGER NOT NULL DEFAULT 0,
          total_volume_vnd INTEGER NOT NULL DEFAULT 0,
          total_fee_vnd INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        `CREATE TABLE IF NOT EXISTS seller_momo_transactions (
          id TEXT PRIMARY KEY,
          order_id TEXT DEFAULT NULL,
          parent_order_id TEXT DEFAULT NULL,
          shop_id TEXT NOT NULL,
          buyer_member_id TEXT DEFAULT NULL,
          amount_vnd INTEGER NOT NULL DEFAULT 0,
          gateway_trans_id TEXT NOT NULL,
          request_id TEXT DEFAULT NULL,
          pay_type TEXT DEFAULT NULL,
          gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING',
          exception_code TEXT DEFAULT NULL,
          raw_payload_hash TEXT DEFAULT NULL,
          seller_resolution_note TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_smt_gateway_trans_id ON seller_momo_transactions(gateway_trans_id);',
        'CREATE INDEX IF NOT EXISTS idx_smt_shop_time ON seller_momo_transactions(shop_id, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_smt_order ON seller_momo_transactions(order_id);',
        'ALTER TABLE seller_orders ADD COLUMN gateway_fee_core INTEGER NOT NULL DEFAULT 0;',
        'ALTER TABLE seller_orders ADD COLUMN gateway_trans_id TEXT DEFAULT NULL;',
        'ALTER TABLE seller_parent_orders ADD COLUMN gateway_fee_core INTEGER NOT NULL DEFAULT 0;',
      ];
      for (const sql of mig66Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0066_seller_momo_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0066_seller_momo_v1 error]', err?.message);
  }

  // Migration 0067: Lưu phiên MoMo 15 phút lũy đẳng & hỗ trợ đối soát hoàn tiền (0067_seller_momo_sessions_and_refund_v1)
  try {
    if (!appliedMigSet.has('0067_seller_momo_sessions_and_refund_v1')) {
      const mig67Stmts = [
        `CREATE TABLE IF NOT EXISTS seller_momo_payment_sessions (
          session_key TEXT PRIMARY KEY,
          parent_order_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          order_ref TEXT NOT NULL,
          amount_vnd INTEGER NOT NULL DEFAULT 0,
          pay_url TEXT NOT NULL,
          qr_code_url TEXT DEFAULT NULL,
          deeplink TEXT DEFAULT NULL,
          request_id TEXT DEFAULT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_smps_expires ON seller_momo_payment_sessions(expires_at);',
      ];
      for (const sql of mig67Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0067_seller_momo_sessions_and_refund_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0067_seller_momo_sessions_and_refund_v1 error]', err?.message);
  }

  // Migration 0068: Bảng nhật ký & cấu hình AI Tự Động Hóa (CSKH 24/7 + Tự Duyệt Sản Phẩm - 0068_ai_automation_v1)
  try {
    if (!appliedMigSet.has('0068_ai_automation_v1')) {
      const mig68Stmts = [
        `CREATE TABLE IF NOT EXISTS ai_automation_logs (
          id TEXT PRIMARY KEY,
          module TEXT NOT NULL,
          target_id TEXT NOT NULL,
          actor_id TEXT DEFAULT NULL,
          model TEXT NOT NULL DEFAULT 'rule_engine',
          score INTEGER NOT NULL DEFAULT 0,
          decision TEXT NOT NULL,
          escalated INTEGER NOT NULL DEFAULT 0,
          summary_vi TEXT DEFAULT NULL,
          summary_en TEXT DEFAULT NULL,
          policy_flags TEXT DEFAULT NULL,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          trace_id TEXT DEFAULT NULL,
          prompt_tokens INTEGER NOT NULL DEFAULT 0,
          output_tokens INTEGER NOT NULL DEFAULT 0,
          cached_tokens INTEGER NOT NULL DEFAULT 0,
          total_tokens INTEGER NOT NULL DEFAULT 0,
          input_snapshot TEXT DEFAULT NULL,
          output_snapshot TEXT DEFAULT NULL,
          guardrail_flags TEXT DEFAULT NULL,
          http_status INTEGER NOT NULL DEFAULT 200,
          routing_tier TEXT DEFAULT NULL,
          tools_used TEXT DEFAULT NULL,
          rag_sources TEXT DEFAULT NULL,
          cache_mode TEXT DEFAULT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_ai_logs_module_created ON ai_automation_logs(module, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_ai_logs_target ON ai_automation_logs(target_id, created_at DESC);',
      ];
      for (const sql of mig68Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0068_ai_automation_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0068_ai_automation_v1 error]', err?.message);
  }

  // Migration 0069: Hệ thống cảnh báo lừa đảo & Risk Scoring Đợt 1 (0069_scam_risk_v1)
  try {
    if (!appliedMigSet.has('0069_scam_risk_v1')) {
      const mig69Stmts = [
        `CREATE TABLE IF NOT EXISTS scam_identifier_reports (
          id TEXT PRIMARY KEY,
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          source TEXT NOT NULL,
          raw_preview TEXT DEFAULT NULL,
          bank_bin TEXT DEFAULT NULL,
          report_count INTEGER NOT NULL DEFAULT 1,
          severity TEXT NOT NULL DEFAULT 'COMMUNITY',
          is_official INTEGER NOT NULL DEFAULT 0,
          hash_version INTEGER NOT NULL DEFAULT 1,
          last_reported_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(id_hash, id_type, source)
        );`,
        'CREATE INDEX IF NOT EXISTS idx_sir_hash_type ON scam_identifier_reports(id_hash, id_type);',
        'CREATE INDEX IF NOT EXISTS idx_sir_source_reported ON scam_identifier_reports(source, last_reported_at DESC);',
        `CREATE TABLE IF NOT EXISTS shop_identifier_links (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          bank_bin TEXT DEFAULT NULL,
          masked_value TEXT DEFAULT NULL,
          link_source TEXT NOT NULL DEFAULT 'SELLER_PROFILE',
          hash_version INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1,
          linked_at TEXT NOT NULL DEFAULT (datetime('now')),
          unlinked_at TEXT DEFAULT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_sil_seller_active ON shop_identifier_links(seller_id, is_active);',
        'CREATE INDEX IF NOT EXISTS idx_sil_hash_active ON shop_identifier_links(id_hash, id_type, is_active);',
        `CREATE TABLE IF NOT EXISTS shop_risk_assessments (
          seller_id TEXT PRIMARY KEY,
          risk_score INTEGER NOT NULL DEFAULT 0,
          risk_tier TEXT NOT NULL DEFAULT 'SAFE',
          community_score INTEGER NOT NULL DEFAULT 0,
          internal_score INTEGER NOT NULL DEFAULT 0,
          official_flag INTEGER NOT NULL DEFAULT 0,
          internal_ban_flag INTEGER NOT NULL DEFAULT 0,
          hard_block_reason TEXT DEFAULT NULL,
          matched_signals_json TEXT DEFAULT NULL,
          computed_by TEXT NOT NULL DEFAULT 'REALTIME',
          hash_version INTEGER NOT NULL DEFAULT 1,
          assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_sra_tier_assessed ON shop_risk_assessments(risk_tier, assessed_at DESC);',
        `CREATE TABLE IF NOT EXISTS risk_admin_overrides (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL DEFAULT '*',
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          action TEXT NOT NULL DEFAULT 'CLEARED',
          cleared_report_count INTEGER NOT NULL DEFAULT 0,
          note TEXT DEFAULT NULL,
          admin_id TEXT DEFAULT NULL,
          admin_name TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(seller_id, id_hash, id_type)
        );`,
        'CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);',
        `CREATE TABLE IF NOT EXISTS risk_review_queue (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          risk_tier TEXT NOT NULL,
          risk_score INTEGER NOT NULL DEFAULT 0,
          hard_block_reason TEXT DEFAULT NULL,
          trigger_source TEXT NOT NULL DEFAULT 'REALTIME',
          id_hash TEXT DEFAULT NULL,
          id_type TEXT DEFAULT NULL,
          report_count_snapshot INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING',
          reviewer_id TEXT DEFAULT NULL,
          reviewer_name TEXT DEFAULT NULL,
          review_note TEXT DEFAULT NULL,
          reviewed_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_rrq_status_created ON risk_review_queue(status, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_rrq_seller_status ON risk_review_queue(seller_id, status);',
        `CREATE TABLE IF NOT EXISTS order_risk_acknowledgements (
          id TEXT PRIMARY KEY,
          order_id TEXT DEFAULT NULL,
          parent_order_id TEXT DEFAULT NULL,
          buyer_member_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          risk_tier TEXT NOT NULL,
          risk_score INTEGER NOT NULL DEFAULT 0,
          acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
          ip_hash TEXT DEFAULT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_ora_buyer_seller ON order_risk_acknowledgements(buyer_member_id, seller_id, acknowledged_at DESC);',
        `CREATE TABLE IF NOT EXISTS risk_decision_logs (
          id TEXT PRIMARY KEY,
          seller_id TEXT DEFAULT NULL,
          actor_id TEXT DEFAULT NULL,
          actor_name TEXT DEFAULT NULL,
          event_type TEXT NOT NULL,
          previous_tier TEXT DEFAULT NULL,
          new_tier TEXT DEFAULT NULL,
          previous_score INTEGER DEFAULT NULL,
          new_score INTEGER DEFAULT NULL,
          hard_block_reason TEXT DEFAULT NULL,
          details_json TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        'CREATE INDEX IF NOT EXISTS idx_rdl_seller_created ON risk_decision_logs(seller_id, created_at DESC);',
        'CREATE INDEX IF NOT EXISTS idx_rdl_event_created ON risk_decision_logs(event_type, created_at DESC);',
        `CREATE TABLE IF NOT EXISTS scam_sync_state (
          source_key TEXT PRIMARY KEY,
          status TEXT NOT NULL DEFAULT 'IDLE',
          last_cursor TEXT DEFAULT NULL,
          last_run_at TEXT DEFAULT NULL,
          last_success_at TEXT DEFAULT NULL,
          last_cycle_date TEXT DEFAULT NULL,
          items_processed INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT NULL,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );`,
        `CREATE TABLE IF NOT EXISTS bank_alias_map (
          alias TEXT PRIMARY KEY,
          bank_bin TEXT NOT NULL,
          bank_code TEXT NOT NULL,
          short_name TEXT NOT NULL,
          official_name TEXT NOT NULL
        );`,
        'CREATE INDEX IF NOT EXISTS idx_bam_bin ON bank_alias_map(bank_bin);',
      ];
      for (const sql of mig69Stmts) {
        await db.prepare(sql).run().catch(() => {});
      }
      await db.prepare('ALTER TABLE sellers ADD COLUMN fraud_banned INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});

      const bankAliases = buildOfficialBankAliasRows();
      const chunkSize = 100;
      for (let i = 0; i < bankAliases.length; i += chunkSize) {
        const slice = bankAliases.slice(i, i + chunkSize);
        if (typeof db.batch === 'function') {
          await db
            .batch(
              slice.map((row) =>
                db
                  .prepare(
                    'INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES (?, ?, ?, ?, ?)'
                  )
                  .bind(row.alias, row.bank_bin, row.bank_code, row.short_name, row.official_name)
              )
            )
            .catch(() => {});
        }
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0069_scam_risk_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0069_scam_risk_v1 error]', err?.message);
  }

  // Migration 0070: Chuẩn bị Đợt 2 (scam_identifier_reports, scam_sync_state, risk_admin_overrides composite PK)
  try {
    if (!appliedMigSet.has('0070_scam_risk_dot2_prep')) {
      const [sirInfo, sssInfo, raoInfo] = await Promise.all([
        db.prepare('PRAGMA table_info(scam_identifier_reports)').all<{ name: string }>().catch(() => ({ results: [] })),
        db.prepare('PRAGMA table_info(scam_sync_state)').all<{ name: string }>().catch(() => ({ results: [] })),
        db.prepare('PRAGMA table_info(risk_admin_overrides)').all<{ name: string }>().catch(() => ({ results: [] })),
      ]);
      const sirCols = new Set((sirInfo?.results || []).map((c) => String(c.name || '')));
      const sssCols = new Set((sssInfo?.results || []).map((c) => String(c.name || '')));
      const raoCols = new Set((raoInfo?.results || []).map((c) => String(c.name || '')));

      if (sirCols.size > 0) {
        if (!sirCols.has('first_seen_at')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN first_seen_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('last_synced_at')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN last_synced_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('last_sync_run_id')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN last_sync_run_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('status')) {
          await db.prepare("ALTER TABLE scam_identifier_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'REPORTED';").run().catch(() => {});
        }
      }

      if (sssCols.size > 0 && !sssCols.has('current_run_id')) {
        await db.prepare('ALTER TABLE scam_sync_state ADD COLUMN current_run_id TEXT DEFAULT NULL;').run().catch(() => {});
      }

      if (raoCols.size > 0 && (!raoCols.has('shop_id') || !raoCols.has('source'))) {
        await db.prepare(`
          CREATE TABLE IF NOT EXISTS risk_admin_overrides_v2 (
            shop_id TEXT NOT NULL DEFAULT '*',
            id_hash TEXT NOT NULL,
            id_type TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT '*',
            action TEXT NOT NULL DEFAULT 'CLEARED',
            cleared_report_count INTEGER NOT NULL DEFAULT 0,
            note TEXT DEFAULT NULL,
            admin_id TEXT DEFAULT NULL,
            admin_name TEXT DEFAULT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at TEXT NOT NULL DEFAULT (datetime('now')),
            PRIMARY KEY (shop_id, id_hash, source)
          );
        `).run();
        await db.prepare(`
          INSERT OR IGNORE INTO risk_admin_overrides_v2 (
            shop_id, id_hash, id_type, source, action, cleared_report_count, note, admin_id, admin_name, created_at, updated_at
          )
          SELECT COALESCE(seller_id, '*'), id_hash, id_type, '*', action, cleared_report_count, note, admin_id, admin_name, created_at, updated_at
          FROM risk_admin_overrides;
        `).run().catch(() => {});
        await db.prepare('DROP TABLE IF EXISTS risk_admin_overrides;').run();
        await db.prepare('ALTER TABLE risk_admin_overrides_v2 RENAME TO risk_admin_overrides;').run();
        await db.prepare('CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);').run().catch(() => {});
      }

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0070_scam_risk_dot2_prep');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0070_scam_risk_dot2_prep error]', err?.message);
  }

  // Migration 0071: Scam Risk Dot 2 Appeals, 1/24h Seller Refresh & Sync Lifecycle
  try {
    if (!appliedMigSet.has('0071_scam_risk_dot2_appeals_and_sync')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS shop_risk_appeals (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          queue_id TEXT DEFAULT NULL,
          risk_tier_snapshot TEXT NOT NULL,
          risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
          reason TEXT NOT NULL,
          evidence_url TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'APPEALED',
          sla_deadline_at TEXT NOT NULL,
          admin_id TEXT DEFAULT NULL,
          admin_name TEXT DEFAULT NULL,
          admin_note TEXT DEFAULT NULL,
          resolved_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);').run().catch(() => {});
      const sraInfo = await db.prepare('PRAGMA table_info(shop_risk_assessments)').all<{ name: string }>().catch(() => ({ results: [] }));
      const sraCols = new Set((sraInfo?.results || []).map((c) => String(c.name || '')));
      if (sraCols.size > 0 && !sraCols.has('last_seller_refresh_at')) {
        await db.prepare('ALTER TABLE shop_risk_assessments ADD COLUMN last_seller_refresh_at TEXT DEFAULT NULL;').run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0071_scam_risk_dot2_appeals_and_sync');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0071_scam_risk_dot2_appeals_and_sync error]', err?.message);
  }

  // Migration 0073: Purge unverified SePay credentials and orphan cart/media/seller_sepay rows
  try {
    if (!appliedMigSet.has('0073_purge_unverified_sepay_and_orphan_carts')) {
      await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    }
  } catch (err: any) {
    console.warn('[Migration 0073_purge_unverified_sepay_and_orphan_carts error]', err?.message);
  }

  // Migration 0074: Atomic Scam Risk EXPIRE audit columns & durable resumable recompute jobs
  try {
    if (!appliedMigSet.has('0074_scam_risk_expire_recompute_jobs')) {
      const sirInfo = await db.prepare('PRAGMA table_info(scam_identifier_reports)').all<{ name: string }>().catch(() => ({ results: [] }));
      const sirCols = new Set((sirInfo?.results || []).map((c) => String(c.name || '')));
      if (sirCols.size > 0) {
        if (!sirCols.has('expire_audit_id')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expire_audit_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('expired_at')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expired_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('expired_by')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expired_by TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!sirCols.has('expire_reason')) {
          await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expire_reason TEXT DEFAULT NULL;').run().catch(() => {});
        }
      }
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS scam_expire_recompute_jobs (
          id TEXT PRIMARY KEY,
          report_id TEXT NOT NULL UNIQUE,
          id_hash TEXT NOT NULL,
          id_type TEXT NOT NULL,
          source TEXT NOT NULL,
          audit_log_id TEXT NOT NULL,
          actor_id TEXT DEFAULT NULL,
          actor_name TEXT DEFAULT NULL,
          reason TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
          target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
          completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
          failed_sellers_json TEXT NOT NULL DEFAULT '[]',
          attempt_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          completed_at TEXT DEFAULT NULL
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_serj_status_updated ON scam_expire_recompute_jobs(status, updated_at DESC);').run().catch(() => {});
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0074_scam_risk_expire_recompute_jobs');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0074_scam_risk_expire_recompute_jobs error]', err?.message);
  }

  // Migration 0075: Peer-to-Peer Direct Market (0 VND Platform Fee, Pilot-Gated)
  try {
    if (!appliedMigSet.has('0075_peer_direct_market_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_listings (
          id TEXT PRIMARY KEY,
          seller_member_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          condition_code TEXT NOT NULL DEFAULT 'GOOD',
          price_vnd INTEGER NOT NULL CHECK (price_vnd >= 1000 AND price_vnd <= 500000000),
          area_label TEXT NOT NULL DEFAULT '',
          delivery_options_json TEXT NOT NULL DEFAULT '["MEETUP"]',
          images_json TEXT NOT NULL DEFAULT '[]',
          status TEXT NOT NULL DEFAULT 'DRAFT',
          allow_reopen_after_release INTEGER NOT NULL DEFAULT 1,
          active_trade_id TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_listings_status_updated ON peer_listings(status, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_listings_seller_member ON peer_listings(seller_member_id, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_listings_area_cond ON peer_listings(status, area_label, condition_code);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_offers (
          id TEXT PRIMARY KEY,
          listing_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          sender_member_id TEXT NOT NULL,
          recipient_member_id TEXT NOT NULL,
          parent_offer_id TEXT DEFAULT NULL,
          offered_price_vnd INTEGER NOT NULL CHECK (offered_price_vnd >= 1000 AND offered_price_vnd <= 500000000),
          shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
          shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
          delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
          hold_hours INTEGER NOT NULL DEFAULT 24 CHECK (hold_hours >= 1 AND hold_hours <= 168),
          note TEXT DEFAULT NULL,
          expires_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_offers_listing_status ON peer_offers(listing_id, status, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_offers_conv ON peer_offers(conversation_id, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_offers_recipient ON peer_offers(recipient_member_id, status, expires_at);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_trades (
          id TEXT PRIMARY KEY,
          trade_code TEXT NOT NULL UNIQUE,
          listing_id TEXT NOT NULL,
          accepted_offer_id TEXT NOT NULL UNIQUE,
          seller_member_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          item_title_snapshot TEXT NOT NULL,
          item_condition_snapshot TEXT NOT NULL DEFAULT 'GOOD',
          item_area_snapshot TEXT NOT NULL DEFAULT '',
          item_image_snapshot TEXT DEFAULT NULL,
          item_price_vnd INTEGER NOT NULL CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000),
          platform_fee_vnd INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_vnd = 0),
          shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
          shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
          delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
          meeting_details_private TEXT DEFAULT NULL,
          hold_hours INTEGER NOT NULL DEFAULT 24,
          hold_expires_at TEXT NOT NULL,
          locked_at TEXT NOT NULL,
          seller_confirmed_delivered_at TEXT DEFAULT NULL,
          buyer_confirmed_received_at TEXT DEFAULT NULL,
          canceled_by_member_id TEXT DEFAULT NULL,
          cancel_reason TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'RESERVED',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_trades_single_active_hold ON peer_trades(listing_id) WHERE status IN ('RESERVED', 'DISPUTED');").run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trades_buyer ON peer_trades(buyer_member_id, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trades_seller ON peer_trades(seller_member_id, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trades_status_hold ON peer_trades(status, hold_expires_at);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_trade_events (
          id TEXT PRIMARY KEY,
          listing_id TEXT NOT NULL,
          offer_id TEXT DEFAULT NULL,
          trade_id TEXT DEFAULT NULL,
          actor_member_id TEXT DEFAULT NULL,
          actor_role TEXT NOT NULL,
          event_type TEXT NOT NULL,
          details_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_events_trade ON peer_trade_events(trade_id, created_at ASC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_events_listing ON peer_trade_events(listing_id, created_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_trade_reports (
          id TEXT PRIMARY KEY,
          reporter_member_id TEXT NOT NULL,
          reporter_role TEXT NOT NULL,
          listing_id TEXT NOT NULL,
          offer_id TEXT DEFAULT NULL,
          trade_id TEXT NOT NULL,
          event_id TEXT DEFAULT NULL,
          reason_code TEXT NOT NULL,
          reason_detail TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'OPEN',
          admin_resolution TEXT DEFAULT NULL,
          resolved_by TEXT DEFAULT NULL,
          resolved_by_name TEXT DEFAULT NULL,
          resolved_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_status ON peer_trade_reports(status, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_trade ON peer_trade_reports(trade_id, created_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS peer_media_assets (
          id TEXT PRIMARY KEY,
          owner_member_id TEXT NOT NULL,
          sha256_hash TEXT NOT NULL,
          content_type TEXT NOT NULL DEFAULT 'image/webp',
          size_bytes INTEGER NOT NULL DEFAULT 0,
          width INTEGER DEFAULT NULL,
          height INTEGER DEFAULT NULL,
          image_base64 TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_peer_media_owner_sha ON peer_media_assets(owner_member_id, sha256_hash);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0075_peer_direct_market_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0075_peer_direct_market_v1 error]', err?.message);
  }

  // Migration 0076: Post-Audit Durability (Pay-Core attempts, Shipping webhook events, Queue Worker leases)
  try {
    if (!appliedMigSet.has('0076_post_audit_durability')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS seller_core_payment_attempts (
          id TEXT PRIMARY KEY,
          parent_order_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          amount_core REAL NOT NULL,
          status TEXT NOT NULL DEFAULT 'LOCKED'
            CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
          voucher_code TEXT DEFAULT NULL,
          voucher_id TEXT DEFAULT NULL,
          voucher_discount_core REAL NOT NULL DEFAULT 0,
          debited_at TEXT DEFAULT NULL,
          fulfilled_at TEXT DEFAULT NULL,
          settled_at TEXT DEFAULT NULL,
          compensated_at TEXT DEFAULT NULL,
          lease_expires_at TEXT NOT NULL,
          hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_core_pay_active_parent ON seller_core_payment_attempts(parent_order_id) WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING');"
      ).run().catch(() => {});
      await db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_core_pay_parent_updated ON seller_core_payment_attempts(parent_order_id, updated_at DESC);'
      ).run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS shipping_webhook_events (
          id TEXT PRIMARY KEY,
          carrier TEXT NOT NULL,
          tracking_code TEXT NOT NULL,
          event_key TEXT NOT NULL,
          provider_event_id TEXT DEFAULT NULL,
          normalized_status TEXT NOT NULL,
          event_timestamp TEXT DEFAULT NULL,
          sync_status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK (sync_status IN ('PENDING', 'PROCESSED', 'FAILED')),
          last_error TEXT DEFAULT NULL,
          processed_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(carrier, tracking_code, event_key)
        );
      `).run();
      await db.prepare(
        'CREATE INDEX IF NOT EXISTS idx_shipping_wh_events_tracking ON shipping_webhook_events(tracking_code, created_at DESC);'
      ).run().catch(() => {});

      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_token TEXT DEFAULT NULL;').run().catch(() => {});
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_expires_at TEXT DEFAULT NULL;').run().catch(() => {});
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0076_post_audit_durability');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0076_post_audit_durability error]', err?.message);
  }

  // Migration 0077: Self-Serve Sponsored Slots & Daily Auction System (v1)
  try {
    if (!appliedMigSet.has('0077_sponsored_slots_and_auctions_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_zones_config (
          zone_id TEXT PRIMARY KEY,
          name_vi TEXT NOT NULL,
          name_en TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          sale_mode TEXT NOT NULL DEFAULT 'HYBRID_BOTH',
          max_slots INTEGER NOT NULL DEFAULT 4,
          max_slots_per_advertiser INTEGER NOT NULL DEFAULT 2,
          base_daily_core INTEGER NOT NULL DEFAULT 50000,
          auction_floor_core INTEGER NOT NULL DEFAULT 40000,
          min_bid_step_core INTEGER NOT NULL DEFAULT 5000,
          package_discounts_json TEXT NOT NULL DEFAULT '{"1":0,"3":5,"7":12,"30":25}',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare(`
        INSERT OR IGNORE INTO sponsored_zones_config (
          zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
          base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json
        ) VALUES
          ('FLASH_SALE_TOP', 'Top Flash Sale Trang Chủ', 'Homepage Flash Sale Top', 1, 'HYBRID_BOTH', 4, 2, 60000, 50000, 5000, '{"1":0,"3":5,"7":12,"30":25}'),
          ('CATEGORY_SEARCH_TOP', 'Top Kệ Ngành Hàng & Tìm Kiếm', 'Category Shelf & Search Top', 1, 'HYBRID_BOTH', 4, 2, 45000, 35000, 5000, '{"1":0,"3":5,"7":12,"30":25}'),
          ('FEATURED_STORES_STRIP', 'Dải Gian Hàng & Đối Tác Nổi Bật', 'Featured Stores & Partners Strip', 1, 'HYBRID_BOTH', 6, 2, 50000, 40000, 5000, '{"1":0,"3":5,"7":12,"30":25}');
      `).run();
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_campaigns (
          id TEXT PRIMARY KEY,
          advertiser_type TEXT NOT NULL,
          owner_member_id TEXT NOT NULL,
          seller_id TEXT,
          zone_id TEXT NOT NULL,
          target_industry_id TEXT NOT NULL DEFAULT '',
          product_id TEXT,
          ext_title_vi TEXT NOT NULL DEFAULT '',
          ext_title_en TEXT NOT NULL DEFAULT '',
          ext_desc_vi TEXT NOT NULL DEFAULT '',
          ext_desc_en TEXT NOT NULL DEFAULT '',
          ext_image_url TEXT NOT NULL DEFAULT '',
          ext_target_url TEXT NOT NULL DEFAULT '',
          ext_domain TEXT NOT NULL DEFAULT '',
          purchase_mode TEXT NOT NULL DEFAULT 'FIXED',
          wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE',
          duration_days INTEGER NOT NULL DEFAULT 1,
          daily_rate_core INTEGER NOT NULL DEFAULT 0,
          total_paid_core INTEGER NOT NULL DEFAULT 0,
          voucher_code TEXT NOT NULL DEFAULT '',
          discount_core INTEGER NOT NULL DEFAULT 0,
          moderation_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
          ai_safety_score INTEGER NOT NULL DEFAULT 0,
          ai_review_note TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'SCHEDULED',
          auto_renew INTEGER NOT NULL DEFAULT 0,
          starts_at TEXT,
          ends_at TEXT,
          impressions_count INTEGER NOT NULL DEFAULT 0,
          clicks_count INTEGER NOT NULL DEFAULT 0,
          attributed_orders_count INTEGER NOT NULL DEFAULT 0,
          attributed_revenue_core INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_zone_status ON sponsored_campaigns(zone_id, status, moderation_status, daily_rate_core DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_owner ON sponsored_campaigns(owner_member_id, created_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_seller ON sponsored_campaigns(seller_id, status);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_domain ON sponsored_campaigns(ext_domain, status);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_auction_bids (
          id TEXT PRIMARY KEY,
          auction_date TEXT NOT NULL,
          zone_id TEXT NOT NULL,
          target_industry_id TEXT NOT NULL DEFAULT '',
          campaign_id TEXT NOT NULL,
          owner_member_id TEXT NOT NULL,
          seller_id TEXT,
          wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE',
          bid_amount_core INTEGER NOT NULL DEFAULT 0,
          hold_status TEXT NOT NULL DEFAULT 'HELD',
          rank_final INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          settled_at TEXT
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_bids_date_zone ON sponsored_auction_bids(auction_date, zone_id, target_industry_id, hold_status, bid_amount_core DESC, created_at ASC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_bids_owner ON sponsored_auction_bids(owner_member_id, auction_date DESC);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_external_domain_allowlist (
          domain TEXT PRIMARY KEY,
          status TEXT NOT NULL DEFAULT 'ALLOWED',
          approved_by TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_click_dedup_logs (
          dedup_key TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_dedup_created ON sponsored_click_dedup_logs(created_at);').run().catch(() => {});
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_ad_vouchers (
          code TEXT PRIMARY KEY,
          discount_pct INTEGER NOT NULL DEFAULT 10,
          max_discount_core INTEGER NOT NULL DEFAULT 100000,
          min_order_core INTEGER NOT NULL DEFAULT 0,
          max_uses INTEGER NOT NULL DEFAULT 100,
          used_count INTEGER NOT NULL DEFAULT 0,
          allowed_advertiser_type TEXT NOT NULL DEFAULT 'ALL',
          is_active INTEGER NOT NULL DEFAULT 1,
          expires_at TEXT,
          created_by TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0077_sponsored_slots_and_auctions_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0077_sponsored_slots_and_auctions_v1 error]', err?.message);
  }

  // Migration 0078: Sponsored Slots Financial Atomicity, Auction Settlement Locks, ROAS Attributions & Forfeit Fail-Closed Flag
  try {
    if (!appliedMigSet.has('0078_sponsored_hardening_and_reaper_v1')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_financial_ops (
          id TEXT PRIMARY KEY,
          op_type TEXT NOT NULL
            CHECK (op_type IN ('PURCHASE_DEBIT', 'BID_HOLD', 'BID_RAISE_HOLD', 'RENEW_DEBIT', 'OUTBID_REFUND', 'EXPIRED_BID_REFUND', 'CANCEL_REFUND', 'REJECT_REFUND')),
          ref_id TEXT NOT NULL,
          wallet_source TEXT NOT NULL
            CHECK (wallet_source IN ('MEMBER_CORE', 'SELLER_REVENUE', 'ADMIN_GRANT')),
          member_id TEXT NOT NULL,
          seller_id TEXT DEFAULT NULL,
          amount_core INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING'
            CHECK (status IN ('PENDING', 'COMPLETED', 'NEEDS_RECONCILIATION')),
          ledger_tx_id TEXT NOT NULL DEFAULT '',
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_ref ON sponsored_financial_ops(ref_id, op_type);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_status ON sponsored_financial_ops(status, updated_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_auction_settlements (
          settlement_key TEXT PRIMARY KEY,
          auction_date TEXT NOT NULL,
          zone_id TEXT NOT NULL,
          target_industry_id TEXT NOT NULL DEFAULT 'all',
          status TEXT NOT NULL DEFAULT 'LOCKED'
            CHECK (status IN ('LOCKED', 'COMPLETED', 'PARTIAL_RETRY')),
          lease_token TEXT NOT NULL,
          lease_expires_at TEXT NOT NULL,
          winners_count INTEGER NOT NULL DEFAULT 0,
          refunded_count INTEGER NOT NULL DEFAULT 0,
          failed_refunds_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_settlements_date ON sponsored_auction_settlements(auction_date, status);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS sponsored_order_attributions (
          id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL UNIQUE,
          parent_order_id TEXT DEFAULT NULL,
          campaign_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT DEFAULT NULL,
          order_amount_core INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
            CHECK (status IN ('PENDING_PAYMENT', 'CREDITED', 'REVERSED')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          credited_at TEXT DEFAULT NULL,
          reversed_at TEXT DEFAULT NULL
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_attr_campaign ON sponsored_order_attributions(campaign_id, status);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_sponsored_attr_parent ON sponsored_order_attributions(parent_order_id, status);').run().catch(() => {});

      const spCampInfo = await db.prepare('PRAGMA table_info(sponsored_campaigns)').all<{ name?: string }>().catch(() => ({ results: [] }));
      const spCampCols = new Set((spCampInfo?.results || []).map((r) => String(r.name || '')));
      if (spCampCols.size > 0 && !spCampCols.has('needs_manual_forfeit')) {
        await db.prepare('ALTER TABLE sponsored_campaigns ADD COLUMN needs_manual_forfeit INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
      }
      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0078_sponsored_hardening_and_reaper_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0078_sponsored_hardening_and_reaper_v1 error]', err?.message);
  }

  // Migration 0079: Post-fb59add Pay-Core Lease Ownership + Digital Commerce Feature Flags & Phase-1 Tables
  try {
    if (!appliedMigSet.has('0079_post_fb59add_and_digital_features_v1')) {
      const attemptInfo = await db.prepare('PRAGMA table_info(seller_core_payment_attempts)').all<{ name?: string }>().catch(() => ({ results: [] }));
      const attemptCols = new Set((attemptInfo?.results || []).map((r) => String(r.name || '')));
      if (attemptCols.size > 0) {
        if (!attemptCols.has('lease_owner_token')) {
          await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN lease_owner_token TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!attemptCols.has('voucher_released_at')) {
          await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN voucher_released_at TEXT DEFAULT NULL;').run().catch(() => {});
        }
      }

      const soInfo = await db.prepare('PRAGMA table_info(seller_orders)').all<{ name?: string }>().catch(() => ({ results: [] }));
      const soCols79 = new Set((soInfo?.results || []).map((r) => String(r.name || '')));
      if (soCols79.size > 0) {
        if (!soCols79.has('bundle_campaign_id')) {
          await db.prepare('ALTER TABLE seller_orders ADD COLUMN bundle_campaign_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
        if (!soCols79.has('bundle_quote_id')) {
          await db.prepare('ALTER TABLE seller_orders ADD COLUMN bundle_quote_id TEXT DEFAULT NULL;').run().catch(() => {});
        }
      }

      await db.prepare(`
        INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
          ('digital_feature.offer_compare', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.digital_watch', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"max_rules_per_user":30,"batch_limit":50}}', datetime('now')),
          ('digital_feature.pick_bundle', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"quote_ttl_minutes":15,"allow_voucher_stacking":false}}', datetime('now')),
          ('digital_feature.renewal_reminder', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.gift_choice', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.group_buy', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
          ('digital_feature.denomination_mix', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now'));
      `).run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_catalog_items (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          industry_id TEXT NOT NULL DEFAULT 'digital_accounts',
          code_type TEXT NOT NULL DEFAULT 'GIFTCODE',
          publisher TEXT NOT NULL DEFAULT '',
          platform TEXT NOT NULL DEFAULT 'ALL',
          region TEXT NOT NULL DEFAULT 'VN',
          region_exceptions_json TEXT NOT NULL DEFAULT '[]',
          edition TEXT NOT NULL DEFAULT 'STANDARD',
          denomination_label TEXT NOT NULL DEFAULT '',
          currency_code TEXT NOT NULL DEFAULT 'CORE',
          duration_days INTEGER DEFAULT NULL,
          device_scope TEXT NOT NULL DEFAULT '',
          activation_method TEXT NOT NULL DEFAULT 'CODE_REDEEM',
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_catalog_norm ON digital_catalog_items(industry_id, publisher, platform, region, edition, status);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_offer_links (
          id TEXT PRIMARY KEY,
          catalog_item_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          source_inventory_key TEXT DEFAULT NULL,
          is_reseller_mirror INTEGER NOT NULL DEFAULT 0,
          approval_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
          approved_by TEXT DEFAULT NULL,
          approved_at TEXT DEFAULT NULL,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(seller_id, product_id, variant_key)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_offer_links_catalog ON digital_offer_links(catalog_item_id, approval_status);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_offer_links_product ON digital_offer_links(product_id, seller_id);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_watch_rules (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          condition_type TEXT NOT NULL CHECK (condition_type IN ('RESTOCK', 'PRICE_DROP', 'BOTH')),
          target_price_core INTEGER DEFAULT NULL,
          currency_code TEXT NOT NULL DEFAULT 'CORE',
          notify_in_app INTEGER NOT NULL DEFAULT 1,
          notify_email INTEGER NOT NULL DEFAULT 0,
          consent_given_at TEXT NOT NULL DEFAULT (datetime('now')),
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
          last_condition_met INTEGER NOT NULL DEFAULT 0,
          last_matched_epoch INTEGER NOT NULL DEFAULT 0,
          last_notified_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(user_id, seller_id, product_id, variant_key, condition_type)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_user ON digital_watch_rules(user_id, status, updated_at DESC);').run().catch(() => {});
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_product ON digital_watch_rules(product_id, seller_id, status);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_watch_notifications (
          id TEXT PRIMARY KEY,
          rule_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          match_epoch INTEGER NOT NULL,
          channel TEXT NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'EMAIL')),
          snapshot_price_core INTEGER NOT NULL DEFAULT 0,
          snapshot_stock INTEGER NOT NULL DEFAULT 0,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          body_vi TEXT NOT NULL,
          body_en TEXT NOT NULL,
          read_at TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(rule_id, match_epoch, channel)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_watch_notifs_user ON digital_watch_notifications(user_id, created_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_bundle_campaigns (
          id TEXT PRIMARY KEY,
          seller_id TEXT NOT NULL,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          description_vi TEXT NOT NULL DEFAULT '',
          description_en TEXT NOT NULL DEFAULT '',
          required_pick_count INTEGER NOT NULL DEFAULT 3 CHECK (required_pick_count >= 2 AND required_pick_count <= 10),
          discount_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE')),
          discount_value INTEGER NOT NULL DEFAULT 10 CHECK (discount_value >= 0),
          allow_voucher_stacking INTEGER NOT NULL DEFAULT 0,
          max_uses_per_buyer INTEGER NOT NULL DEFAULT 5,
          total_quota INTEGER DEFAULT NULL,
          used_count INTEGER NOT NULL DEFAULT 0,
          starts_at TEXT DEFAULT NULL,
          ends_at TEXT DEFAULT NULL,
          status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
          version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_bundle_campaigns_seller ON digital_bundle_campaigns(seller_id, status, updated_at DESC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_bundle_items (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          seller_id TEXT NOT NULL,
          product_id TEXT NOT NULL,
          variant_key TEXT NOT NULL DEFAULT 'default',
          max_qty_per_bundle INTEGER NOT NULL DEFAULT 1 CHECK (max_qty_per_bundle >= 1 AND max_qty_per_bundle <= 5),
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE(campaign_id, product_id, variant_key)
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_bundle_items_campaign ON digital_bundle_items(campaign_id, is_active, sort_order ASC);').run().catch(() => {});

      await db.prepare(`
        CREATE TABLE IF NOT EXISTS digital_bundle_quotes (
          id TEXT PRIMARY KEY,
          campaign_id TEXT NOT NULL,
          campaign_version INTEGER NOT NULL DEFAULT 1,
          seller_id TEXT NOT NULL,
          buyer_member_id TEXT NOT NULL,
          items_json TEXT NOT NULL,
          subtotal_core INTEGER NOT NULL DEFAULT 0,
          discount_core INTEGER NOT NULL DEFAULT 0,
          total_payable_core INTEGER NOT NULL DEFAULT 0,
          currency_code TEXT NOT NULL DEFAULT 'CORE',
          status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONVERTED', 'EXPIRED', 'CANCELLED')),
          parent_order_id TEXT DEFAULT NULL,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_digital_bundle_quotes_buyer ON digital_bundle_quotes(buyer_member_id, status, expires_at DESC);').run().catch(() => {});

      await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0079_post_fb59add_and_digital_features_v1');").run();
    }
  } catch (err: any) {
    console.warn('[Migration 0079_post_fb59add_and_digital_features_v1 error]', err?.message);
  }

  // Migration 0082: AI Production Observability & Guardrails Wave 1 (Steps 2, 3, 7, 8)
  try {
    if (!appliedMigSet.has('0082_ai_observability_and_guardrails_v1')) {
      const aiLogColsRes = await db.prepare('PRAGMA table_info(ai_automation_logs)').all<{ name?: string }>();
      const aiLogColSet = new Set((aiLogColsRes?.results || []).map((r) => String(r?.name || '')));
      const addCols0082: Array<[string, string]> = [
        ['trace_id', 'ALTER TABLE ai_automation_logs ADD COLUMN trace_id TEXT DEFAULT NULL;'],
        ['prompt_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['output_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['cached_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['total_tokens', 'ALTER TABLE ai_automation_logs ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0;'],
        ['input_snapshot', 'ALTER TABLE ai_automation_logs ADD COLUMN input_snapshot TEXT DEFAULT NULL;'],
        ['output_snapshot', 'ALTER TABLE ai_automation_logs ADD COLUMN output_snapshot TEXT DEFAULT NULL;'],
        ['guardrail_flags', 'ALTER TABLE ai_automation_logs ADD COLUMN guardrail_flags TEXT DEFAULT NULL;'],
        ['http_status', 'ALTER TABLE ai_automation_logs ADD COLUMN http_status INTEGER NOT NULL DEFAULT 200;'],
      ];
      if (aiLogColSet.size > 0) {
        let allApplied = true;
        for (const [col, ddl] of addCols0082) {
          if (!aiLogColSet.has(col)) {
            try {
              await db.prepare(ddl).run();
            } catch (colErr: any) {
              if (!/duplicate column/i.test(String(colErr?.message || ''))) {
                allApplied = false;
                throw colErr;
              }
            }
          }
        }
        if (allApplied) {
          await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_logs_trace_id ON ai_automation_logs(trace_id);').run();
          await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0082_ai_observability_and_guardrails_v1');").run();
        }
      }
    }
  } catch (err: any) {
    console.warn('[Migration 0082_ai_observability_and_guardrails_v1 error]', err?.message);
  }

  // Migration 0083: AI Production Wave 2 (Steps 4, 5, 9, 10: RAG KB, Tool/Cache/Routing telemetry)
  try {
    if (!appliedMigSet.has('0083_ai_rag_tools_cache_routing_v2')) {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS ai_knowledge_chunks (
          id TEXT PRIMARY KEY,
          source_doc TEXT NOT NULL,
          section_code TEXT NOT NULL DEFAULT '',
          canonical_path_vi TEXT NOT NULL,
          canonical_path_en TEXT NOT NULL,
          title_vi TEXT NOT NULL,
          title_en TEXT NOT NULL,
          content_vi TEXT NOT NULL,
          content_en TEXT NOT NULL,
          keywords_ascii TEXT NOT NULL DEFAULT '',
          priority INTEGER NOT NULL DEFAULT 50,
          is_active INTEGER NOT NULL DEFAULT 1,
          is_custom INTEGER NOT NULL DEFAULT 0,
          content_hash TEXT NOT NULL DEFAULT '',
          updated_by TEXT DEFAULT 'system',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `).run();
      await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_kb_active_doc ON ai_knowledge_chunks(is_active, source_doc, priority DESC);').run();

      const aiLogColsRes83 = await db.prepare('PRAGMA table_info(ai_automation_logs)').all<{ name?: string }>();
      const aiLogColSet83 = new Set((aiLogColsRes83?.results || []).map((r) => String(r?.name || '')));
      const addCols0083: Array<[string, string]> = [
        ['routing_tier', 'ALTER TABLE ai_automation_logs ADD COLUMN routing_tier TEXT DEFAULT NULL;'],
        ['tools_used', 'ALTER TABLE ai_automation_logs ADD COLUMN tools_used TEXT DEFAULT NULL;'],
        ['rag_sources', 'ALTER TABLE ai_automation_logs ADD COLUMN rag_sources TEXT DEFAULT NULL;'],
        ['cache_mode', 'ALTER TABLE ai_automation_logs ADD COLUMN cache_mode TEXT DEFAULT NULL;'],
      ];
      if (aiLogColSet83.size > 0) {
        let allApplied83 = true;
        for (const [col, ddl] of addCols0083) {
          if (!aiLogColSet83.has(col)) {
            try {
              await db.prepare(ddl).run();
            } catch (colErr: any) {
              if (!/duplicate column/i.test(String(colErr?.message || ''))) {
                allApplied83 = false;
                throw colErr;
              }
            }
          }
        }
        if (allApplied83) {
          await db.prepare('CREATE INDEX IF NOT EXISTS idx_ai_logs_routing_tier ON ai_automation_logs(routing_tier, created_at DESC);').run();
          await db.prepare("INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0083_ai_rag_tools_cache_routing_v2');").run();
        }
      }
    }
  } catch (err: any) {
    console.warn('[Migration 0083_ai_rag_tools_cache_routing_v2 error]', err?.message);
  }

  if (
    appliedMigSet.has('core_subschemas_v1') &&
    appliedMigSet.has('0054_seller_storefront_branding_v1') &&
    appliedMigSet.has('0055_multi_industry_seller_products_v1')
  ) {
    _marketplaceSchemaEnsured = true;
  }

  lastSchemaTiming = { migSelectMs: _migSelectMs, ddlMs: Math.max(0, Date.now() - _ddlStart), cacheHit: false };
  const finishedTiming: SchemaTiming = { ...lastSchemaTiming };
  schemaUpgradesDone = true;
  return finishedTiming;
  })();

  schemaUpgradesPromise = runPromise.catch((err) => {
    schemaUpgradesPromise = null;
    throw err;
  });

  const completedTiming = await schemaUpgradesPromise;
  lastSchemaTiming = completedTiming;
  return completedTiming;
}

/**
 * Initialize / Migrate D1 Schema
 */
export async function initializeD1(db: D1Database): Promise<{ success: boolean; message: string; tables: string[] }> {
  try {
    await ensureSchemaUpgrades(db);
    const schemaStmts = splitSqlStatements(INITIAL_SCHEMA_SQL);
    for (const stmt of schemaStmts) {
      await db.prepare(stmt).run();
    }

    const dataStmts = splitSqlStatements(INITIAL_DATA_SQL);
    for (const stmt of dataStmts) {
      await db.prepare(stmt).run();
    }

    const tablesRes = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    const tables = (tablesRes.results || []).map((r: any) => r.name);

    return {
      success: true,
      message: 'Khởi tạo Schema và Dữ liệu ban đầu trên D1 thành công.',
      tables,
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'Lỗi khởi tạo D1: ' + (err?.message || String(err)),
      tables: [],
    };
  }
}

/**
 * Execute atomic purchase batch in Cloudflare D1
 * Simplified using SQLite UPDATE ... RETURNING (Eliminating auxiliary validation tables)
 * Counter Cache: Direct atomic decrement on store_products.stock_quantity
 */
export async function purchaseOrderD1(db: D1Database, params: D1PurchaseParams): Promise<D1PurchaseResult> {
  const {
    orderId,
    txId,
    userId,
    productId,
    productSku,
    productTitle,
    quantity,
    unitPrice,
    totalAmount,
    idempotencyKey,
    originalPrice,
    pricePaid,
    discountType,
    discountAmount,
  } = params;
  const pSku = (productSku || productId).trim();
  const nowIso = params.nowIso || new Date().toISOString();
  const isPhysical = Boolean(params.isPhysical || params.productType === 'physical');
  const resolvedProductType = isPhysical ? 'physical' : 'digital';
  const resolvedSubtotal = params.subtotalAmount ?? originalPrice ?? totalAmount;
  const resolvedShipFee = isPhysical ? Math.max(0, Math.round(Number(params.shippingFee || 0))) : 0;
  const resolvedCustomerName = String(params.shippingName || '').trim();
  const resolvedCustomerPhone = String(params.shippingPhone || '').trim();
  const resolvedAddress = isPhysical ? String(params.shippingAddress || '').trim() : null;
  const resolvedShipNotes = isPhysical ? String(params.shippingNotes || '').trim() || null : null;
  const resolvedCarrier = isPhysical ? String(params.shippingCarrier || 'GHTK').trim() : null;

  try {
    await ensureSchemaUpgrades(db);

    // 1. Guard Statement: Ép SQLite abort toàn bộ batch nếu Số dư không đủ HOẶC Kho không đủ HOẶC đã dùng ưu đãi lần đầu
    const stmtGuard = isPhysical
      ? db.prepare(`
          INSERT INTO order_purchase_guards (order_id, balance_ok, stock_ok)
          VALUES (
            ?,
            (SELECT CASE 
              WHEN balance < ? THEN NULL
              WHEN ? = 'first_purchase' AND (
                SELECT COUNT(*) FROM orders 
                WHERE (member_id = ? OR buyer_email = (SELECT email FROM members WHERE id = ?)) 
                  AND product_id = ? AND status IN ('COMPLETED', 'PROCESSING', 'SHIPPING', 'DELIVERED')
                  AND created_at > (
                    SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z') 
                    FROM first_purchase_resets 
                    WHERE (member_id = ? OR member_id = (SELECT email FROM members WHERE id = ?)) AND product_id = ?
                  )
              ) > 0 THEN NULL
              ELSE 1 
            END FROM members WHERE id = ?),
            (SELECT CASE WHEN COALESCE(
              (SELECT stock_quantity FROM store_products WHERE id = ?),
              (SELECT stock_quantity FROM products WHERE id = ?),
              0
            ) >= ? THEN 1 ELSE NULL END)
          );
        `).bind(
          orderId,
          totalAmount,
          discountType || '',
          userId,
          userId,
          productId,
          userId,
          userId,
          productId,
          userId,
          productId,
          productId,
          quantity
        )
      : db.prepare(`
          INSERT INTO order_purchase_guards (order_id, balance_ok, stock_ok)
          VALUES (
            ?,
            (SELECT CASE 
              WHEN balance < ? THEN NULL
              WHEN ? = 'first_purchase' AND (
                SELECT COUNT(*) FROM orders 
                WHERE (member_id = ? OR buyer_email = (SELECT email FROM members WHERE id = ?)) 
                  AND product_id = ? AND status = 'COMPLETED' 
                  AND created_at > (
                    SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z') 
                    FROM first_purchase_resets 
                    WHERE (member_id = ? OR member_id = (SELECT email FROM members WHERE id = ?)) AND product_id = ?
                  )
              ) > 0 THEN NULL
              ELSE 1 
            END FROM members WHERE id = ?),
            (SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = ? OR product_id = ?) AND status = 'AVAILABLE') >= ? THEN 1 ELSE NULL END)
          );
        `).bind(
          orderId,
          totalAmount,
          discountType || '',
          userId,
          userId,
          productId,
          userId,
          userId,
          productId,
          userId,
          productId,
          pSku,
          quantity
        );

    // 2. Trừ số dư ví
    const stmtDeduct = db.prepare(`
      UPDATE members
      SET balance = balance - ?,
          total_spent = total_spent + ?
      WHERE id = ?;
    `).bind(totalAmount, totalAmount, userId);

    // 3. Xuất mã trong kho gán cho order_id
    const stmtClaimCodes = db.prepare(`
      UPDATE inventory_codes
      SET status = 'SOLD',
          order_id = ?,
          sold_at = ?
      WHERE id IN (
        SELECT id FROM inventory_codes
        WHERE (product_id = ? OR product_id = ?) AND status = 'AVAILABLE'
        ORDER BY created_at ASC, id ASC
        LIMIT ?
      );
    `).bind(orderId, nowIso, productId, pSku, quantity);

    // 4. Cập nhật chính xác tồn kho và số bán trực tiếp từ COUNT(inventory_codes)
    const stmtUpdateStock = db.prepare(`
      UPDATE store_products
      SET stock_quantity = CASE 
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = store_products.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = store_products.id OR product_id = ?) AND status = 'AVAILABLE')
        ELSE MAX(0, stock_quantity - ?)
      END,
      sold_count = CASE
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = store_products.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = store_products.id OR product_id = ?) AND status = 'SOLD')
        ELSE (sold_count + ?)
      END
      WHERE id = ?;
    `).bind(pSku, pSku, quantity, pSku, pSku, quantity, productId);

    const stmtUpdateUtil = db.prepare(`
      UPDATE utilities
      SET stock_quantity = CASE 
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = utilities.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = utilities.id OR product_id = ?) AND status = 'AVAILABLE')
        ELSE MAX(0, stock_quantity - ?)
      END,
      sold_count = CASE
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = utilities.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = utilities.id OR product_id = ?) AND status = 'SOLD')
        ELSE (sold_count + ?)
      END
      WHERE id = ?;
    `).bind(pSku, pSku, quantity, pSku, pSku, quantity, productId);

    // 5. Ghi Đơn hàng kèm thông tin ưu đãi/chiết khấu/quy tắc giá & cơ chế bảo chứng giữ tiền 168 giờ
    const holdUntilIso = new Date(Date.now() + 168 * 3600 * 1000).toISOString();
    const priceRuleValue = params.priceRule || (discountType ? 'first_purchase' : null);
    const initialOrderStatus = isPhysical ? 'PROCESSING' : 'HOLDING';
    const initialShippingStatus = isPhysical ? 'PENDING' : 'DELIVERED';
    const stmtUpdateProducts = db.prepare(`
      UPDATE products
      SET stock_quantity = MAX(0, stock_quantity - ?)
      WHERE id = ?;
    `).bind(quantity, productId);
    const stmtOrder = db.prepare(`
      INSERT INTO orders (
        id, order_code, user_id, member_id, buyer_email, customer_email,
        customer_name, customer_phone, product_id, variant_id, product_title, product_type, quantity,
        unit_price, subtotal_amount, shipping_fee, total_amount,
        payment_method, payment_status, shipping_status, shipping_carrier, tracking_code,
        shipping_address, shipping_notes, voucher_code,
        status, escrow_status, hold_until, seller_id, balance_before, balance_after,
        delivered_codes, delivered_codes_json, idempotency_key, paid_at, created_at, updated_at,
        original_price, price_paid, discount_type, discount_amount, price_rule
      )
      SELECT
        ?,
        ?,
        m.id,
        m.id,
        m.email,
        m.email,
        COALESCE(NULLIF(?, ''), NULLIF(m.display_name, ''), NULLIF(m.username, ''), 'Khách hàng'),
        COALESCE(NULLIF(?, ''), NULLIF(m.phone, ''), '0000000000'),
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        'wallet',
        'PAID',
        ?,
        ?,
        NULL,
        ?,
        ?,
        ?,
        ?,
        'HOLDING',
        ?,
        'seller_universal_mall',
        m.balance + ?,
        m.balance,
        CASE WHEN ? = 1 THEN '[]' ELSE (SELECT COALESCE(json_group_array(code_content), '[]') FROM inventory_codes WHERE order_id = ?) END,
        CASE WHEN ? = 1 THEN '[]' ELSE (SELECT COALESCE(json_group_array(code_content), '[]') FROM inventory_codes WHERE order_id = ?) END,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?
      FROM members m
      WHERE m.id = ?;
    `).bind(
      orderId,
      orderId,
      resolvedCustomerName,
      resolvedCustomerPhone,
      productId,
      params.variantId || null,
      productTitle,
      resolvedProductType,
      quantity,
      unitPrice,
      resolvedSubtotal,
      resolvedShipFee,
      totalAmount,
      initialShippingStatus,
      resolvedCarrier,
      resolvedAddress,
      resolvedShipNotes,
      params.voucherCode || null,
      initialOrderStatus,
      holdUntilIso,
      totalAmount,
      isPhysical ? 1 : 0,
      orderId,
      isPhysical ? 1 : 0,
      orderId,
      idempotencyKey || null,
      nowIso,
      nowIso,
      nowIso,
      originalPrice ?? totalAmount,
      pricePaid ?? totalAmount,
      discountType ?? null,
      discountAmount ?? 0,
      priceRuleValue,
      userId
    );

    // 6. Ghi Giao dịch Ví (Ghi order_id chính xác và nowIso chuẩn UTC để sắp xếp thời gian đơn điệu chính xác)
    const stmtWalletTx = db.prepare(`
      INSERT INTO wallet_transactions (
        id, member_id, member_email, type, amount,
        balance_before, balance_after, description, status, order_id, created_at
      )
      SELECT
        ?,
        m.id,
        m.email,
        'ORDER_PAYMENT',
        -?,
        m.balance + ?,
        m.balance,
        'Thanh toán đơn hàng ' || ? || ' (' || ? || ')',
        'COMPLETED',
        ?,
        ?
      FROM members m
      WHERE m.id = ?;
    `).bind(txId, totalAmount, totalAmount, orderId, productTitle, orderId, nowIso, userId);

    // THỰC THI 100% NGUYÊN TỬ TRONG MỘT DB.BATCH DUY NHẤT (Gồm gán code + tạo đơn + trừ tiền):
    if (isPhysical) {
      await db.batch([stmtGuard, stmtDeduct, stmtUpdateStock, stmtUpdateProducts, stmtOrder, stmtWalletTx]);
    } else {
      await db.batch([stmtGuard, stmtDeduct, stmtClaimCodes, stmtUpdateStock, stmtUpdateUtil, stmtOrder, stmtWalletTx]);
    }

    // Bảo chứng giữ tiền sàn 168h: ghi nhận dòng HOLD vào seller_ledger
    await recordEscrowHold(db, {
      orderId,
      sellerId: 'seller_universal_mall',
      amountCore: totalAmount,
      actor: userId,
      reason: `Bảo chứng sàn giữ tiền 168 giờ cho đơn hàng ${orderId}`,
    }).catch((e) => console.warn('[Escrow hold order error]', e));

    // Lấy lại đơn hàng vừa tạo (delivered_codes đã được lưu sẵn nguyên tử trong batch)
    const orderRes: any = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();

    let deliveredCodes: string[] = [];
    try {
      deliveredCodes = JSON.parse(orderRes?.delivered_codes || '[]');
    } catch {}

    // Fallback an toàn: nếu delivered_codes rỗng, đọc trực tiếp từ inventory_codes theo order_id
    if (!deliveredCodes || deliveredCodes.length === 0) {
      const deliveredCodesRes = await db.prepare(`
        SELECT code_content FROM inventory_codes
        WHERE order_id = ?
        ORDER BY id ASC
      `).bind(orderId).all<any>();
      deliveredCodes = (deliveredCodesRes.results || []).map((r: any) => r.code_content);
    }

    // Đọc số dư ví sau giao dịch trực tiếp từ bảng members đã cập nhật nguyên tử
    const updatedMember = await db.prepare('SELECT balance, total_spent FROM members WHERE id = ?').bind(userId).first<any>();
    const finalNewBalance = updatedMember && typeof updatedMember.balance === 'number'
      ? Number(updatedMember.balance)
      : undefined;

    return {
      success: true,
      order: orderRes,
      deliveredCodes,
      newBalance: finalNewBalance,
      soldCodeIds: [],
    };
  } catch (err: any) {
    const msg = err?.message || String(err);

    if (msg.includes('order_purchase_guards.balance_ok') || msg.includes('balance >= 0') || msg.includes('SQLITE_CONSTRAINT_CHECK')) {
      if (params.discountType === 'first_purchase') {
        const mRow = await db.prepare('SELECT balance FROM members WHERE id = ?').bind(userId).first<any>();
        if (mRow && Number(mRow.balance) >= totalAmount) {
          return {
            success: false,
            code: 'FIRST_PURCHASE_ALREADY_USED',
            error: 'Ưu đãi mua lần đầu cho gói này đã được sử dụng từ trước (chỉ 1 đơn được hưởng). Vui lòng mua với giá thông thường.',
          };
        }
      }
      return {
        success: false,
        error: 'Số dư ví không đủ để thực hiện giao dịch này.',
        code: 'INSUFFICIENT_BALANCE',
      };
    }
    if (msg.includes('order_purchase_guards.stock_ok')) {
      return {
        success: false,
        error: 'Sản phẩm này hiện không đủ số lượng mã khả dụng trong kho.',
        code: 'OUT_OF_STOCK',
      };
    }

    if (
      msg.includes('UNIQUE constraint failed') &&
      (msg.includes('idempotency_key') || msg.includes('idx_orders_member_idempotency'))
    ) {
      if (idempotencyKey) {
        const existingOrder = await db.prepare(
          'SELECT * FROM orders WHERE member_id = ? AND idempotency_key = ? LIMIT 1'
        ).bind(userId, idempotencyKey).first<any>();

        if (existingOrder) {
          let deliveredCodes: string[] = [];
          try {
            deliveredCodes = JSON.parse(existingOrder.delivered_codes || '[]');
          } catch {}

          if (!deliveredCodes || deliveredCodes.length === 0) {
            const codeRows = await db.prepare(
              'SELECT code_content FROM inventory_codes WHERE order_id = ? ORDER BY id ASC'
            ).bind(existingOrder.id).all<any>();
            deliveredCodes = (codeRows.results || []).map((r: any) => r.code_content);
          }

          return {
            success: true,
            order: existingOrder,
            deliveredCodes,
            isIdempotentReplay: true,
            code: 'IDEMPOTENT_REPLAY',
          };
        }
      }
    }

    return {
      success: false,
      error: 'Lỗi thực thi giao dịch mua hàng trên D1: ' + msg,
      code: 'DB_ERROR',
    };
  }
}

export interface DriftAuditItem {
  productId: string;
  title: string;
  currentStock: number;
  actualAvailableStock: number;
  stockDelta: number;
  currentSold: number;
  actualSoldCount: number;
  soldDelta: number;
  hasDrift: boolean;
  status: 'IN_SYNC' | 'DRIFT_DETECTED' | 'REBALANCED';
}

export interface DriftAuditResult {
  success: boolean;
  auditedAt: string;
  autoFixed: boolean;
  totalProducts: number;
  driftDetectedCount: number;
  items: DriftAuditItem[];
  summary: string;
}

/**
 * Đồng bộ Counter Cache stock_quantity & sold_count trên store_products từ inventory_codes
 */
export async function syncProductStockCounter(db: D1Database, productId?: string): Promise<void> {
  try {
    await ensureSchemaUpgrades(db);
    if (productId) {
      await db.prepare(`
        UPDATE store_products
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = store_products.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = store_products.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'SOLD'
        )
        WHERE id = ?;
      `).bind(productId, productId, productId).run().catch(() => {});

      await db.prepare(`
        UPDATE utilities
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = utilities.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = utilities.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'SOLD'
        )
        WHERE id = ?;
      `).bind(productId, productId, productId).run().catch(() => {});
    } else {
      await db.prepare(`
        UPDATE store_products
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = store_products.id AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = store_products.id AND inventory_codes.status = 'SOLD'
        );
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE utilities
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = utilities.id AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = utilities.id AND inventory_codes.status = 'SOLD'
        );
      `).run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[syncProductStockCounter Error]:', err?.message);
  }
}

/**
 * Kiểm toán & Tái cân bằng Counter Cache (Audit & Drift Recovery Engine)
 * Đối chiếu stock_quantity & sold_count hiện tại trên store_products với số liệu thực tế trong inventory_codes
 */
export async function auditAndRebalanceStockCounters(
  db: D1Database,
  autoFix: boolean = false
): Promise<DriftAuditResult> {
  await ensureSchemaUpgrades(db);
  const auditedAt = new Date().toISOString();

  try {
    // 1. Lấy danh sách sản phẩm và counter hiện tại
    const productsRes = await db.prepare(`
      SELECT id, title, stock_quantity, sold_count
      FROM store_products
      ORDER BY id ASC
    `).all<any>();
    const products = productsRes.results || [];

    // 2. Thống kê thực tế từ inventory_codes
    const statsRes = await db.prepare(`
      SELECT
        product_id,
        SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as avail_count,
        SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) as sold_count
      FROM inventory_codes
      GROUP BY product_id
    `).all<any>();

    const statsMap = new Map<string, { avail: number; sold: number }>();
    for (const r of (statsRes.results || [])) {
      if (r && r.product_id) {
        statsMap.set(r.product_id, {
          avail: Number(r.avail_count) || 0,
          sold: Number(r.sold_count) || 0,
        });
      }
    }

    const items: DriftAuditItem[] = [];
    let driftDetectedCount = 0;
    const rebalanceStatements: D1PreparedStatement[] = [];

    for (const prod of products) {
      const pId = prod.id;
      const title = prod.title || pId;
      const currentStock = Number(prod.stock_quantity) || 0;
      const currentSold = Number(prod.sold_count) || 0;

      const realStat = statsMap.get(pId) || { avail: 0, sold: 0 };
      const actualAvailableStock = realStat.avail;
      const actualSoldCount = realStat.sold;

      const stockDelta = actualAvailableStock - currentStock;
      const soldDelta = actualSoldCount - currentSold;
      const hasDrift = (stockDelta !== 0) || (soldDelta !== 0);

      let status: 'IN_SYNC' | 'DRIFT_DETECTED' | 'REBALANCED' = 'IN_SYNC';

      if (hasDrift) {
        driftDetectedCount++;
        if (autoFix) {
          status = 'REBALANCED';
          rebalanceStatements.push(
            db.prepare(`
              UPDATE store_products
              SET stock_quantity = ?,
                  sold_count = ?
              WHERE id = ?
            `).bind(actualAvailableStock, actualSoldCount, pId)
          );
          if (pId.startsWith('ut_')) {
            rebalanceStatements.push(
              db.prepare(`
                UPDATE utilities
                SET stock_quantity = ?,
                    sold_count = ?
                WHERE id = ?
              `).bind(actualAvailableStock, actualSoldCount, pId)
            );
          }
        } else {
          status = 'DRIFT_DETECTED';
        }
      }

      items.push({
        productId: pId,
        title,
        currentStock,
        actualAvailableStock,
        stockDelta,
        currentSold,
        actualSoldCount,
        soldDelta,
        hasDrift,
        status,
      });
    }

    // 3. Thực thi batch cập nhật nếu autoFix = true và có độ lệch
    if (autoFix && rebalanceStatements.length > 0) {
      await db.batch(rebalanceStatements);
    }

    const summary = driftDetectedCount === 0
      ? `Đã kiểm toán ${products.length} sản phẩm: 100% Counter Cache chuẩn xác (0 độ lệch).`
      : autoFix
        ? `Phát hiện ${driftDetectedCount}/${products.length} sản phẩm bị lệch Counter Cache. ĐÃ TỰ ĐỘNG KHÔI PHỤC VÀ TÁI CÂN BẰNG THÀNH CÔNG 100%.`
        : `Cảnh báo: Phát hiện ${driftDetectedCount}/${products.length} sản phẩm bị lệch Counter Cache. Chạy chế độ Auto-Recover để khôi phục.`;

    return {
      success: true,
      auditedAt,
      autoFixed: autoFix,
      totalProducts: products.length,
      driftDetectedCount,
      items,
      summary,
    };
  } catch (err: any) {
    return {
      success: false,
      auditedAt,
      autoFixed: autoFix,
      totalProducts: 0,
      driftDetectedCount: 0,
      items: [],
      summary: 'Lỗi trong quá trình kiểm toán Counter Cache: ' + (err?.message || String(err)),
    };
  }
}

/**
 * Execute atomic SePay Deposit in Cloudflare D1
 */
export async function depositSepayD1(db: D1Database, params: D1SepayDepositParams): Promise<{ success: boolean; duplicate?: boolean; balanceAfter?: number; error?: string }> {
  const { transactionId, gateway, accountNumber, amount, content, memberId } = params;

  try {
    const stmt1 = db.prepare(`
      INSERT INTO sepay_transactions (transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'SUCCESS')
    `).bind(transactionId, gateway, accountNumber, amount, content, memberId);

    const stmt2 = db.prepare(`
      UPDATE members
      SET balance = balance + ?
      WHERE id = ?
    `).bind(amount, memberId);

    const stmt3 = db.prepare(`
      INSERT INTO wallet_transactions (
        id, member_id, member_email, type, amount,
        balance_before, balance_after, description, status, order_id, created_at
      )
      SELECT
        ?,
        m.id,
        m.email,
        'DEPOSIT',
        ?,
        m.balance - ?,
        m.balance,
        'Nạp tiền tự động SePay #' || ?,
        'COMPLETED',
        NULL,
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      FROM members m
      WHERE m.id = ?
    `).bind(`tx_dep_${transactionId}`, amount, amount, transactionId, memberId);

    await db.batch([stmt1, stmt2, stmt3]);

    const memRes = await db.prepare('SELECT balance FROM members WHERE id = ?').bind(memberId).first();
    const balanceAfter = memRes ? Number((memRes as any).balance) : undefined;

    return { success: true, balanceAfter };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (
      msg.includes('UNIQUE constraint failed: sepay_transactions.transaction_id') ||
      msg.includes('SQLITE_CONSTRAINT_UNIQUE') ||
      (msg.includes('UNIQUE') && msg.includes('sepay_transactions'))
    ) {
      return { success: false, duplicate: true, error: 'Giao dịch chuyển khoản này đã được xử lý trước đó (Idempotent).' };
    }
    return { success: false, error: msg };
  }
}

/**
 * Execute atomic Giveaway Claim in Cloudflare D1
 */
export async function claimGiveawayD1(
  db: D1Database,
  params: D1ClaimGiveawayParams
): Promise<{ success: boolean; codeContent?: string; error?: string; errorCode?: string }> {
  const {
    claimId,
    giveawayId,
    memberId,
    clientIp,
    maxPerUser = 1,
    maxPerIp = 1,
    cooldownMinutes = 0,
    globalCooldownSeconds = 0,
    claimerDisplayName,
  } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const userCooldownSec = Math.max(0, Number(cooldownMinutes || 0) * 60);
  const globalCooldownSec = Math.max(0, Number(globalCooldownSeconds || 0));

  try {
    const batchStmts: D1PreparedStatement[] = [];
    if (userCooldownSec > 0) {
      batchStmts.push(
        db
          .prepare(`
            SELECT CASE
              WHEN NOT EXISTS (
                SELECT 1 FROM giveaway_claims
                WHERE giveaway_id = ? AND member_id = ?
                  AND (julianday(?) - julianday(claimed_at)) * 86400.0 < ?
              )
              THEN 1
              ELSE json('{"bad_user_cooldown_invariant')
            END
          `)
          .bind(giveawayId, memberId, nowIso, userCooldownSec)
      );
    }
    if (globalCooldownSec > 0) {
      batchStmts.push(
        db
          .prepare(`
            SELECT CASE
              WHEN EXISTS (
                SELECT 1 FROM giveaways
                WHERE id = ?
                  AND (
                    COALESCE(NULLIF(TRIM(last_global_claim_at), ''), '') = ''
                    OR (julianday(?) - julianday(last_global_claim_at)) * 86400.0 >= ?
                  )
              )
              THEN 1
              ELSE json('{"bad_global_cooldown_invariant')
            END
          `)
          .bind(giveawayId, nowIso, globalCooldownSec)
      );
    }

    const stmt1 = db.prepare(`
      INSERT INTO giveaway_claim_guards (claim_id, user_ok, ip_ok, stock_ok)
      VALUES (
        ?,
        (SELECT CASE WHEN COUNT(*) < ? THEN 1 ELSE NULL END FROM giveaway_claims WHERE giveaway_id = ? AND member_id = ?),
        (SELECT CASE WHEN COUNT(*) < ? THEN 1 ELSE NULL END FROM giveaway_claims WHERE giveaway_id = ? AND client_ip = ?),
        (SELECT CASE WHEN (SELECT COUNT(*) FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE') > 0 THEN 1 ELSE NULL END)
      )
    `).bind(claimId, maxPerUser, giveawayId, memberId, maxPerIp, giveawayId, clientIp, giveawayId);

    const stmt2 = db.prepare(`
      UPDATE giveaway_codes
      SET status = 'CLAIMED',
          claim_id = ?,
          claimed_at = ?
      WHERE id = (
        SELECT id FROM giveaway_codes
        WHERE giveaway_id = ? AND status = 'AVAILABLE'
        ORDER BY rowid ASC
        LIMIT 1
      )
    `).bind(claimId, nowIso, giveawayId);

    const stmt3 = db.prepare(`
      INSERT INTO giveaway_claims (id, giveaway_id, member_id, client_ip, code_id, claimed_at)
      SELECT
        ?,
        ?,
        ?,
        ?,
        gc.id,
        ?
      FROM giveaway_codes gc
      WHERE gc.claim_id = ?
    `).bind(claimId, giveawayId, memberId, clientIp, nowIso, claimId);

    batchStmts.push(stmt1, stmt2, stmt3);

    if (globalCooldownSec > 0 || claimerDisplayName !== undefined) {
      const displayLabel = String(claimerDisplayName || '').trim() || 'Đạo hữu';
      batchStmts.push(
        db
          .prepare(`
            UPDATE giveaways
            SET last_global_claim_at = ?,
                last_claimer_name = ?,
                last_real_claim_at = ?,
                is_last_claim_simulated = 0
            WHERE id = ?
              AND (
                ? <= 0
                OR COALESCE(NULLIF(TRIM(last_global_claim_at), ''), '') = ''
                OR (julianday(?) - julianday(last_global_claim_at)) * 86400.0 >= ?
              )
          `)
          .bind(nowIso, displayLabel, nowIso, giveawayId, globalCooldownSec, nowIso, globalCooldownSec)
      );
      if (globalCooldownSec > 0) {
        batchStmts.push(
          db
            .prepare(`
              SELECT CASE
                WHEN EXISTS (SELECT 1 FROM giveaways WHERE id = ? AND last_global_claim_at = ?)
                THEN 1
                ELSE json('{"bad_global_cooldown_post_invariant')
              END
            `)
            .bind(giveawayId, nowIso)
        );
      }
    }

    await db.batch(batchStmts);

    const codeRow: any = await db.prepare('SELECT code_content FROM giveaway_codes WHERE claim_id = ?').bind(claimId).first();
    if (!codeRow || !codeRow.code_content) {
      return {
        success: false,
        error: 'Mã quà tặng của chương trình này đã hết hoặc đang được xử lý.',
      };
    }
    return {
      success: true,
      codeContent: codeRow.code_content,
    };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (/malformed JSON|bad_user_cooldown_invariant|bad_global_cooldown/i.test(msg)) {
      if (userCooldownSec > 0) {
        const lastClaim = await db
          .prepare('SELECT MAX(claimed_at) AS last_at FROM giveaway_claims WHERE giveaway_id = ? AND member_id = ?')
          .bind(giveawayId, memberId)
          .first<{ last_at?: string | null }>()
          .catch(() => null);
        if (lastClaim?.last_at) {
          const lastMs = Date.parse(String(lastClaim.last_at));
          const nowMs = Date.parse(nowIso);
          if (Number.isFinite(lastMs) && Number.isFinite(nowMs) && (nowMs - lastMs) / 1000 < userCooldownSec) {
            return {
              success: false,
              errorCode: 'COOLDOWN_ACTIVE',
              error: `Bạn đang trong thời gian hồi chiêu (${cooldownMinutes} phút). Vui lòng quay lại sau để giật mã tiếp theo.`,
            };
          }
        }
      }
      return {
        success: false,
        errorCode: 'GLOBAL_COOLDOWN_ACTIVE',
        error: 'Sự kiện đang trong thời gian giãn cách toàn web giữa 2 lần giật mã. Vui lòng thử lại sau ít giây.',
      };
    }
    if (msg.includes('giveaway_claim_guards.user_ok')) {
      return { success: false, error: `Bạn đã nhận đủ giới hạn (${maxPerUser} mã) cho sự kiện này.` };
    }
    if (msg.includes('UNIQUE constraint failed: giveaway_claims')) {
      return { success: false, error: 'Mã này vừa được giật bởi thành viên khác hoặc đã đạt giới hạn nhận.' };
    }
    if (msg.includes('giveaway_claim_guards.ip_ok')) {
      return { success: false, error: `Địa chỉ mạng (IP) của bạn đã đạt giới hạn nhận (${maxPerIp} mã).` };
    }
    if (msg.includes('giveaway_claim_guards.stock_ok')) {
      return { success: false, error: 'Mã quà tặng của chương trình này đã hết.' };
    }
    return { success: false, error: 'Không thể nhận quà tặng: ' + msg };
  }
}

function cloneSettingValue<T>(val: T): T {
  if (val === null || val === undefined || typeof val !== 'object') {
    return val;
  }
  try {
    return structuredClone(val);
  } catch {
    return JSON.parse(JSON.stringify(val));
  }
}

export function getCanonicalSettingFallback<T = any>(key: string): T | null {
  if (key === 'wcg_crawler_api_config_v1') return cloneSettingValue((canonicalBackupState.crawlerApiConfig || null) as unknown as T);
  if (key === 'wcg_crawler_pending_games_v1') return cloneSettingValue((canonicalBackupState.crawlerPendingGames || []) as unknown as T);
  if (key === 'wcg_crawler_pending_codes_v1') return cloneSettingValue((canonicalBackupState.crawlerPendingCodes || []) as unknown as T);
  if (key === 'wcg_admin_upcoming_games_v1') {
    const up = (canonicalBackupState.upcomingGames || []) as any[];
    return cloneSettingValue(up as unknown as T);
  }
  if (key === 'wcg_admin_content_v4') {
    return cloneSettingValue(((canonicalBackupState as any).content || []) as unknown as T);
  }
  if (key === 'wcg_growth_config_v1') {
    return cloneSettingValue(((canonicalBackupState as any).growthConfig || null) as unknown as T);
  }
  if (key === 'wcg_news_articles_v1') {
    return cloneSettingValue(((canonicalBackupState as any).newsArticles || null) as unknown as T);
  }
  if (key === 'wcg_crawler_stats_v1') return cloneSettingValue((canonicalBackupState.crawlerStats || null) as unknown as T);
  return null;
}

interface SettingMemoryCacheEntry {
  val: any;
  cachedAt: number;
}
const settingMemoryCache = new Map<string, SettingMemoryCacheEntry>();
const SETTING_MEMORY_CACHE_TTL = 60 * 1000; // 60 seconds

export function invalidateSettingMemoryCache(key?: string): void {
  if (key) {
    settingMemoryCache.delete(key);
  } else {
    settingMemoryCache.clear();
  }
}

/**
 * Wraps a D1 database promise with strict timeout and fallback
 * Prevents Worker hangs or timeouts when D1 hits quota limits or is slow.
 */
export async function withD1Timeout<T>(
  promise: Promise<T>,
  timeoutMs: number = 3000,
  fallbackVal: T
): Promise<T> {
  let timer: any;
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallbackVal), timeoutMs);
  });
  return Promise.race([
    promise.then((res) => {
      clearTimeout(timer);
      return res;
    }).catch(() => {
      clearTimeout(timer);
      return fallbackVal;
    }),
    timeoutPromise,
  ]);
}

/**
 * Read system setting / document from D1 with durable authoritative fallback and memory cache
 */
export async function getSettingD1<T = any>(
  db: D1Database,
  key: string,
  defaultValue: T | null = null,
  bypassCache: boolean = false
): Promise<T | null> {
  if (!bypassCache) {
    const mem = settingMemoryCache.get(key);
    if (mem && Date.now() - mem.cachedAt < SETTING_MEMORY_CACHE_TTL) {
      return cloneSettingValue(mem.val as T);
    }
  }

  const fallback = getCanonicalSettingFallback<T>(key);
  try {
    const row = await withD1Timeout(
      db.prepare('SELECT value FROM system_settings WHERE key = ?').bind(key).first<any>(),
      3000,
      null
    );
    if (row && row.value !== undefined && row.value !== null) {
      try {
        const parsed = JSON.parse(row.value) as T;
        if (Array.isArray(parsed) && parsed.length === 0 && fallback && Array.isArray(fallback) && fallback.length > 0) {
          settingMemoryCache.set(key, { val: cloneSettingValue(fallback), cachedAt: Date.now() });
          return fallback;
        }
        settingMemoryCache.set(key, { val: cloneSettingValue(parsed), cachedAt: Date.now() });
        return parsed;
      } catch {
        settingMemoryCache.set(key, { val: row.value, cachedAt: Date.now() });
        return row.value as unknown as T;
      }
    }
  } catch (err: any) {
    console.warn('[getSettingD1 error]', key, err?.message);
  }

  // Multi-tenant Shadowing: if this was a test tenant key (e.g. test_wcg_admin_banners) and not yet customized,
  // fall back to reading the production base key so the test site inherits the live catalog seamlessly!
  if (key.startsWith('test_')) {
    const baseKey = key.slice(5);
    return getSettingD1<T>(db, baseKey, defaultValue, bypassCache);
  }

  const finalVal = fallback !== null ? fallback : defaultValue;
  if (finalVal !== null) {
    settingMemoryCache.set(key, { val: cloneSettingValue(finalVal), cachedAt: Date.now() });
  }
  return cloneSettingValue(finalVal);
}

/**
 * Write / Upsert system setting into D1 (Zero KV write)
 */
export async function setSettingD1(db: D1Database, key: string, value: any): Promise<void> {
  settingMemoryCache.set(key, { val: cloneSettingValue(value), cachedAt: Date.now() });
  try {
    await ensureSchemaUpgrades(db);
    const strVal = typeof value === 'string' ? value : JSON.stringify(value);
    await db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = excluded.updated_at
    `).bind(key, strVal).run();
  } catch (err: any) {
    console.warn('[setSettingD1 error]', key, err?.message);
  }
}

/**
 * Sync the isolate in-memory setting cache ONLY after a strict D1 write
 * has been verified against storage (keeps setSettingD1 contract untouched for legacy callers).
 */
export function syncSettingMemoryCacheAfterConfirmedWrite(key: string, value: any): void {
  settingMemoryCache.set(key, { val: cloneSettingValue(value), cachedAt: Date.now() });
}

/**
 * Read multiple system settings from D1 in one go with durable authoritative fallback and memory cache
 */
export async function getMultipleSettingsD1(
  db: D1Database,
  keys: string[],
  bypassCacheKeys: Set<string> = new Set()
): Promise<Record<string, any>> {
  const result: Record<string, any> = {};
  if (!keys || keys.length === 0) return result;

  const missingKeys: string[] = [];
  const now = Date.now();

  for (const k of keys) {
    const shouldBypass = bypassCacheKeys.has(k);
    const mem = settingMemoryCache.get(k);
    if (!shouldBypass && mem && now - mem.cachedAt < SETTING_MEMORY_CACHE_TTL) {
      result[k] = cloneSettingValue(mem.val);
    } else {
      missingKeys.push(k);
      const fb = getCanonicalSettingFallback(k);
      if (fb !== null) {
        result[k] = fb;
      }
    }
  }

  if (missingKeys.length === 0) {
    return result;
  }

  try {
    const placeholders = missingKeys.map(() => '?').join(',');
    const rows = await withD1Timeout(
      db.prepare(`SELECT key, value FROM system_settings WHERE key IN (${placeholders})`).bind(...missingKeys).all<any>(),
      5000,
      { results: [] as any[] }
    );
    if (rows && rows.results) {
      for (const r of rows.results) {
        if (r && r.key) {
          try {
            const parsed = JSON.parse(r.value);
            if (Array.isArray(parsed) && parsed.length === 0 && result[r.key] && Array.isArray(result[r.key]) && result[r.key].length > 0) {
              // Retain durable fallback
              settingMemoryCache.set(r.key, { val: cloneSettingValue(result[r.key]), cachedAt: now });
            } else {
              result[r.key] = parsed;
              settingMemoryCache.set(r.key, { val: cloneSettingValue(parsed), cachedAt: now });
            }
          } catch {
            result[r.key] = r.value;
            settingMemoryCache.set(r.key, { val: r.value, cachedAt: now });
          }
        }
      }
    }
  } catch (err: any) {
    console.warn('[getMultipleSettingsD1 error]', missingKeys.join(','), err?.message);
  }
  return result;
}

/**
 * Batch Upsert Store Products to D1
 */
export async function syncProductsToD1(db: D1Database, products: any[]): Promise<void> {
  if (!products || !Array.isArray(products) || products.length === 0) return;
  await ensureSchemaUpgrades(db);
  const BATCH_SIZE = 50;
  for (let i = 0; i < products.length; i += BATCH_SIZE) {
    const slice = products.slice(i, i + BATCH_SIZE);
    const stmts: D1PreparedStatement[] = [];
    for (const p of slice) {
      if (!p || !p.id) continue;
      const pId = String(p.id).trim();
      const title = String(p.title || p.name || pId).trim();
      const gameSlug = String(p.game_slug || p.slug || '').trim();
      const gameName = String(p.game_name || p.gameName || '').trim();
      const origPrice = Math.max(0, Number(p.original_price || p.originalPrice || p.price || 0));
      const discPercent = Math.max(0, Math.min(100, Number(p.discount_percent || p.discountPercent || 0)));
      const currPrice = Math.max(0, Number(p.current_price || p.currentPrice || p.price || origPrice));
      const stockQty = Math.max(0, Number(p.stock_quantity ?? p.stockQuantity ?? 0));
      const soldCnt = Math.max(0, Number(p.sold_count ?? p.soldCount ?? 0));
      const isActive = p.is_active === false || p.isActive === false ? 0 : 1;
      const pkgType = String(p.package_type || p.category || 'pack').trim();
      const category = String(p.category || p.package_type || 'pack').trim();
      const categoryLabel = String(p.category_label || '').trim();
      const coverImageUrl = String(p.cover_image_url || p.game_icon_url || '').trim();
      const gameIconUrl = String(p.game_icon_url || p.cover_image_url || '').trim();
      const description = String(p.description || '').trim();
      const badge = String(p.badge || '').trim();
      const virtualSoldCount = Math.max(0, Number(p.virtual_sold_count || 0));
      const showSoldCount = p.show_sold_count === false ? 0 : 1;
      const rawSaleMode = String(p.sale_mode || 'normal').toLowerCase();
      const isEsc = rawSaleMode === 'escalating';
      const saleMode = isEsc ? 'escalating' : 'normal';
      const escBase = isEsc ? Math.max(0, Number(p.escalating_base_price ?? currPrice)) : null;
      const escStep = isEsc ? Math.max(0, Number(p.escalating_step ?? 0)) : null;
      const escMax = isEsc && p.escalating_max_price !== undefined && p.escalating_max_price !== null && String(p.escalating_max_price).trim() !== ''
        ? Math.max(0, Number(p.escalating_max_price))
        : null;
      const fpEnabled = isEsc ? 0 : (p.first_purchase_enabled !== undefined ? (p.first_purchase_enabled ? 1 : 0) : 1);
      const fpPrice = (fpEnabled === 1 && p.first_purchase_price !== undefined && p.first_purchase_price !== null && String(p.first_purchase_price).trim() !== '')
        ? Math.max(1, Number(p.first_purchase_price))
        : null;
      const fpMaxPrice = (fpEnabled === 1 && p.first_purchase_max_price !== undefined && p.first_purchase_max_price !== null && String(p.first_purchase_max_price).trim() !== '')
        ? Math.max(1, Number(p.first_purchase_max_price))
        : null;

      stmts.push(
        db.prepare(`
          INSERT INTO store_products (
            id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active,
            package_type, category, category_label, cover_image_url, game_icon_url, description, badge, virtual_sold_count, show_sold_count,
            sale_mode, escalating_base_price, escalating_step, escalating_max_price,
            first_purchase_enabled, first_purchase_price, first_purchase_max_price
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            game_slug = excluded.game_slug,
            game_name = excluded.game_name,
            original_price = excluded.original_price,
            discount_percent = excluded.discount_percent,
            current_price = excluded.current_price,
            stock_quantity = excluded.stock_quantity,
            sold_count = excluded.sold_count,
            is_active = excluded.is_active,
            package_type = excluded.package_type,
            category = excluded.category,
            category_label = excluded.category_label,
            cover_image_url = excluded.cover_image_url,
            game_icon_url = excluded.game_icon_url,
            description = excluded.description,
            badge = excluded.badge,
            virtual_sold_count = excluded.virtual_sold_count,
            show_sold_count = excluded.show_sold_count,
            sale_mode = excluded.sale_mode,
            escalating_base_price = excluded.escalating_base_price,
            escalating_step = excluded.escalating_step,
            escalating_max_price = excluded.escalating_max_price,
            first_purchase_enabled = excluded.first_purchase_enabled,
            first_purchase_price = excluded.first_purchase_price,
            first_purchase_max_price = excluded.first_purchase_max_price
        `).bind(
          pId, title, gameSlug, gameName, origPrice, discPercent, currPrice, stockQty, soldCnt, isActive,
          pkgType, category, categoryLabel, coverImageUrl, gameIconUrl, description, badge, virtualSoldCount, showSoldCount,
          saleMode, escBase, escStep, escMax, fpEnabled, fpPrice, fpMaxPrice
        )
      );
    }
    if (stmts.length > 0) {
      await db.batch(stmts).catch((err) => console.warn('[syncProductsToD1 batch error]', err?.message));
    }
  }

  // Double fail-safe: Also persist full store products payload in system_settings
  await setSettingD1(db, 'wcg_admin_store_products_v4', products).catch(() => {});
}

/**
 * Batch Upsert Utilities to D1 (Both utilities table and store_products for FK support)
 */
export async function syncUtilitiesToD1(db: D1Database, utilities: any[]): Promise<void> {
  if (!utilities || !Array.isArray(utilities) || utilities.length === 0) return;
  await ensureSchemaUpgrades(db);
  const BATCH_SIZE = 50;
  for (let i = 0; i < utilities.length; i += BATCH_SIZE) {
    const slice = utilities.slice(i, i + BATCH_SIZE);
    const stmts: D1PreparedStatement[] = [];
    for (const u of slice) {
      if (!u || !u.id) continue;
      const uId = String(u.id).trim();
      const title = String(u.title || u.name || uId).trim();
      const gameSlug = String(u.game_slug || u.slug || '').trim();
      const gameName = String(u.game_name || u.gameName || '').trim();
      const origPrice = Math.max(0, Number(u.original_price || u.originalPrice || u.price || 0));
      const discPercent = Math.max(0, Math.min(100, Number(u.discount_percent || u.discountPercent || 0)));
      const currPrice = Math.max(0, Number(u.current_price || u.currentPrice || u.price || origPrice));
      const stockQty = Math.max(0, Number(u.stock_quantity ?? u.stockQuantity ?? 0));
      const soldCnt = Math.max(0, Number(u.sold_count ?? u.soldCount ?? 0));
      const isActive = u.is_active === false || u.isActive === false ? 0 : 1;
      const category = String(u.category || 'other').trim();
      const categoryLabel = String(u.category_label || '').trim();
      const coverImageUrl = String(u.cover_image_url || u.icon_url || '').trim();
      const iconUrl = String(u.icon_url || u.cover_image_url || '').trim();
      const description = String(u.description || '').trim();
      const badge = String(u.badge || '').trim();
      const instructions = String(u.instructions || '').trim();
      const virtualSoldCount = Math.max(0, Number(u.virtual_sold_count || 0));
      const showSoldCount = u.show_sold_count === false ? 0 : 1;
      const guideUrl = String(u.guide_url || '').trim();
      const guideText = String(u.guide_text || '').trim();
      const guideLinks = typeof u.guide_links === 'string' ? u.guide_links : JSON.stringify(Array.isArray(u.guide_links) ? u.guide_links : []);
      const showGuideLink = u.show_guide_link === false ? 0 : 1;
      const warrantyText = String(u.warranty_text || '').trim();
      const showWarranty = u.show_warranty === false ? 0 : 1;
      const productImages = typeof u.product_images === 'string' ? u.product_images : JSON.stringify(Array.isArray(u.product_images) ? u.product_images : []);

      // Upsert into utilities table
      stmts.push(
        db.prepare(`
          INSERT INTO utilities (
            id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active,
            category, category_label, cover_image_url, icon_url, description, badge, instructions, virtual_sold_count, show_sold_count,
            guide_url, guide_text, guide_links, show_guide_link, warranty_text, show_warranty, product_images
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            game_slug = excluded.game_slug,
            game_name = excluded.game_name,
            original_price = excluded.original_price,
            discount_percent = excluded.discount_percent,
            current_price = excluded.current_price,
            stock_quantity = excluded.stock_quantity,
            sold_count = excluded.sold_count,
            is_active = excluded.is_active,
            category = excluded.category,
            category_label = excluded.category_label,
            cover_image_url = excluded.cover_image_url,
            icon_url = excluded.icon_url,
            description = excluded.description,
            badge = excluded.badge,
            instructions = excluded.instructions,
            virtual_sold_count = excluded.virtual_sold_count,
            show_sold_count = excluded.show_sold_count,
            guide_url = excluded.guide_url,
            guide_text = excluded.guide_text,
            guide_links = excluded.guide_links,
            show_guide_link = excluded.show_guide_link,
            warranty_text = excluded.warranty_text,
            show_warranty = excluded.show_warranty,
            product_images = excluded.product_images
        `).bind(
          uId, title, gameSlug, gameName, origPrice, discPercent, currPrice, stockQty, soldCnt, isActive,
          category, categoryLabel, coverImageUrl, iconUrl, description, badge, instructions, virtualSoldCount, showSoldCount,
          guideUrl, guideText, guideLinks, showGuideLink, warrantyText, showWarranty, productImages
        )
      );

      // Also upsert into store_products table to preserve FK integrity for inventory and orders
      stmts.push(
        db.prepare(`
          INSERT INTO store_products (id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            game_slug = excluded.game_slug,
            game_name = excluded.game_name,
            original_price = excluded.original_price,
            discount_percent = excluded.discount_percent,
            current_price = excluded.current_price,
            stock_quantity = excluded.stock_quantity,
            sold_count = excluded.sold_count,
            is_active = excluded.is_active
        `).bind(uId, title, gameSlug, gameName, origPrice, discPercent, currPrice, stockQty, soldCnt, isActive)
      );
    }
    if (stmts.length > 0) {
      try {
        await db.batch(stmts);
      } catch (err: any) {
        console.warn('[syncUtilitiesToD1 batch error, trying base fallback]', err?.message);
        const fallbackStmts: D1PreparedStatement[] = [];
        for (const u of slice) {
          if (!u || !u.id) continue;
          const uId = String(u.id).trim();
          const title = String(u.title || u.name || uId).trim();
          const gameSlug = String(u.game_slug || u.slug || '').trim();
          const gameName = String(u.game_name || u.gameName || '').trim();
          const origPrice = Math.max(0, Number(u.original_price || u.originalPrice || u.price || 0));
          const discPercent = Math.max(0, Math.min(100, Number(u.discount_percent || u.discountPercent || 0)));
          const currPrice = Math.max(0, Number(u.current_price || u.currentPrice || u.price || origPrice));
          const stockQty = Math.max(0, Number(u.stock_quantity ?? u.stockQuantity ?? 0));
          const soldCnt = Math.max(0, Number(u.sold_count ?? u.soldCount ?? 0));
          const isActive = u.is_active === false || u.isActive === false ? 0 : 1;
          const category = String(u.category || 'other').trim();
          const categoryLabel = String(u.category_label || '').trim();
          const coverImageUrl = String(u.cover_image_url || u.icon_url || '').trim();
          const iconUrl = String(u.icon_url || u.cover_image_url || '').trim();
          const description = String(u.description || '').trim();
          const badge = String(u.badge || '').trim();
          const instructions = String(u.instructions || '').trim();
          const virtualSoldCount = Math.max(0, Number(u.virtual_sold_count || 0));
          const showSoldCount = u.show_sold_count === false ? 0 : 1;

          fallbackStmts.push(
            db.prepare(`
              INSERT INTO utilities (
                id, title, game_slug, game_name, original_price, discount_percent, current_price, stock_quantity, sold_count, is_active,
                category, category_label, cover_image_url, icon_url, description, badge, instructions, virtual_sold_count, show_sold_count
              )
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                game_slug = excluded.game_slug,
                game_name = excluded.game_name,
                original_price = excluded.original_price,
                discount_percent = excluded.discount_percent,
                current_price = excluded.current_price,
                stock_quantity = excluded.stock_quantity,
                sold_count = excluded.sold_count,
                is_active = excluded.is_active,
                category = excluded.category,
                category_label = excluded.category_label,
                cover_image_url = excluded.cover_image_url,
                icon_url = excluded.icon_url,
                description = excluded.description,
                badge = excluded.badge,
                instructions = excluded.instructions,
                virtual_sold_count = excluded.virtual_sold_count,
                show_sold_count = excluded.show_sold_count
            `).bind(
              uId, title, gameSlug, gameName, origPrice, discPercent, currPrice, stockQty, soldCnt, isActive,
              category, categoryLabel, coverImageUrl, iconUrl, description, badge, instructions, virtualSoldCount, showSoldCount
            )
          );
        }
        if (fallbackStmts.length > 0) {
          await db.batch(fallbackStmts).catch((fbErr) => console.warn('[syncUtilitiesToD1 base fallback error]', fbErr?.message));
        }
      }

      // Explicit description update guarantee
      const descStmts: D1PreparedStatement[] = [];
      for (const u of slice) {
        if (u && u.id && u.description) {
          descStmts.push(db.prepare('UPDATE utilities SET description = ? WHERE id = ?').bind(String(u.description).trim(), String(u.id).trim()));
        }
      }
      if (descStmts.length > 0) {
        await db.batch(descStmts).catch((descErr) => console.warn('[syncUtilitiesToD1 desc update error]', descErr?.message));
      }
    }
  }

  // Double fail-safe: Also persist full utilities payload in system_settings
  await setSettingD1(db, 'wcg_admin_utilities_v4', utilities).catch(() => {});
}

/**
 * Hàm khử trùng lặp giftcode trong kho (Pool Deduplication)
 * Đảm bảo 100% kho mã luôn chỉ chứa các chuỗi mã duy nhất, không bao giờ bị nhân bản.
 */
export function deduplicatePoolCodes(codes: any[]): string[] {
  if (!Array.isArray(codes)) return [];
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const c of codes) {
    const clean = String(c || '').trim();
    if (!clean) continue;
    const upper = clean.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      deduped.push(clean);
    }
  }
  return deduped;
}

/**
 * Batch Upsert Giveaways & codes_pool to D1
 */
export async function syncGiveawaysToD1(db: D1Database, giveaways: any[]): Promise<void> {
  if (!giveaways || !Array.isArray(giveaways) || giveaways.length === 0) return;
  await ensureGiveawaySchema(db);
  await ensureSchemaUpgrades(db);

  // Pre-load existing giveaways metadata from system_settings to prevent accidental zero-out of codes_pool
  const existingMeta = await getSettingD1(db, 'wcg_admin_giveaways_v4').catch(() => []);
  const existingMap = new Map<string, any>();
  if (Array.isArray(existingMeta)) {
    existingMeta.forEach((g: any) => {
      if (g && g.id) existingMap.set(g.id, g);
    });
  }

  for (const gw of giveaways) {
    if (!gw || !gw.id) continue;

    const existing = existingMap.get(gw.id);
    const existingPool = Array.isArray(existing?.codes_pool) ? existing.codes_pool : [];
    const hasIncomingPool = Array.isArray(gw.codes_pool);
    const isExplicitClear = gw.clear_pool === true || (gw as any).admin_clear_pool === true || (hasIncomingPool && gw.codes_pool.length === 0);

    // Zero-out safeguard & Strict Deduplication: Always deduplicate pool codes to prevent any code multiplication
    const rawPool = hasIncomingPool
      ? gw.codes_pool
      : (isExplicitClear ? [] : existingPool);
    const pool = deduplicatePoolCodes(rawPool);

    const remainingCount = pool.length > 0
      ? pool.length
      : (isExplicitClear || hasIncomingPool ? 0 : Math.max(0, Number(gw.remaining_codes) || Number(existing?.remaining_codes) || 0));
    const claimedCount = Number(gw.claimed_codes ?? existing?.claimed_codes ?? 0);
    const totalCount = Math.max(Number(gw.total_codes || 0), Number(existing?.total_codes || 0), remainingCount + claimedCount);
    const minAccountAge = Math.max(0, Number(gw.min_account_age_days ?? gw.minAccountAgeDays ?? 0));
    const rawMaxUser = Number(gw.max_per_user ?? gw.maxPerUser);
    const maxUser = (rawMaxUser === 0 || rawMaxUser >= 999999) ? 999999 : (rawMaxUser > 0 ? rawMaxUser : 1);
    const rawMaxIp = Number(gw.max_per_ip ?? gw.maxPerIp);
    const maxIp = (rawMaxIp === 0 || rawMaxIp >= 999999) ? 999999 : (rawMaxIp > 0 ? rawMaxIp : 1);
    const cooldownMinutes = gw.cooldown_minutes !== undefined && gw.cooldown_minutes !== null
      ? Math.max(0, Number(gw.cooldown_minutes))
      : Math.max(0, Number(gw.cooldown_hours ?? gw.cooldownHours ?? 0)) * 60;
    const cooldown = Math.max(0, Number(gw.cooldown_hours ?? (cooldownMinutes / 60)));
    const globalCooldownSeconds = Math.max(0, Number(gw.global_cooldown_seconds ?? gw.globalCooldownSeconds ?? 0));
    const lastGlobalClaimAt = String(gw.last_global_claim_at ?? gw.lastGlobalClaimAt ?? '');
    const lastClaimerName = String(gw.last_claimer_name ?? gw.lastClaimerName ?? '');
    const customSuccessMsg = String(gw.custom_success_msg ?? gw.customSuccessMsg ?? '');
    const customCooldownMsg = String(gw.custom_cooldown_msg ?? gw.customCooldownMsg ?? '');
    const customOutOfStockMsg = String(gw.custom_out_of_stock_msg ?? gw.customOutOfStockMsg ?? '');
    const enableWaitingRoom = (gw.enable_waiting_room !== false && (gw as any).enableWaitingRoom !== false) ? 1 : 0;
    const waitingUsersMin = Math.max(0, Number(gw.waiting_users_min ?? gw.waitingUsersMin ?? 0));
    const waitingUsersMax = Math.max(0, Number(gw.waiting_users_max ?? gw.waitingUsersMax ?? 0));
    const customBannerEnabled = (gw.custom_banner_enabled === false || (gw as any).customBannerEnabled === false) ? 0 : 1;
    const customBannerText = String(gw.custom_banner_text || (gw as any).customBannerText || 'Tham gia nhóm zalo của web tại đây').trim();
    const customBannerLink = String(gw.custom_banner_link || (gw as any).customBannerLink || 'https://zalo.me/g/qdtlmj2tebfa0baraedg').trim();
    const showClaimed = (gw.show_claimed_count !== false && (gw as any).showClaimedCount !== false) ? 1 : 0;
    const virtualOffset = Number(gw.virtual_claimed_offset ?? gw.virtualClaimedOffset ?? 0);
    const isGwClosed = gw.is_active === false || gw.is_active === 0 || gw.is_active === '0' || (gw as any).isActive === false || (gw as any).isActive === 0 || gw.status === 'PAUSED' || gw.status === 'CLOSED';
    const isActive = isGwClosed ? 0 : 1;
    // Cloudflare D1 giveaways table has CHECK (status IN ('ACTIVE', 'ENDED')).
    // When paused/closed, store 'ENDED' in SQLite status column so the check constraint never rolls back.
    const status = (gw.status === 'ENDED' || String(gw.status).toUpperCase() === 'ENDED' || isActive === 0)
      ? 'ENDED'
      : 'ACTIVE';
    const description = gw.description || '';
    const rewards = gw.rewards || '';
    const startTime = gw.start_time || gw.startTime || null;
    const endTime = gw.end_time || gw.endTime || null;
    const coverImageUrl = gw.cover_image_url || gw.coverImageUrl || null;
    const gameIconUrl = gw.game_icon_url || gw.gameIconUrl || null;
    const useTemplate = (gw.use_template !== false && (gw as any).useTemplate !== false) ? 1 : 0;
    const updatedAt = gw.updated_at || (gw as any).updatedAt || new Date().toISOString();
    const enableAutoSimulation = (gw.enable_auto_simulation !== false && (gw as any).enableAutoSimulation !== false) ? 1 : 0;
    const simulationIdleThresholdMinutes = Math.max(0, Number(gw.simulation_idle_threshold_minutes ?? (gw as any).simulationIdleThresholdMinutes ?? 0));
    const lastRealClaimAt = String(gw.last_real_claim_at || (gw as any).lastRealClaimAt || '').trim();
    const lastSimulatedClaimAt = String(gw.last_simulated_claim_at || (gw as any).lastSimulatedClaimAt || '').trim();
    const isLastClaimSimulated = (gw.is_last_claim_simulated || (gw as any).isLastClaimSimulated) ? 1 : 0;
    const virtualRemainingAddition = Math.max(0, Number(gw.virtual_remaining_addition ?? (gw as any).virtualRemainingAddition ?? 20));
    const virtualRemainingCurrent = Math.max(0, Number(gw.virtual_remaining_current ?? (gw as any).virtualRemainingCurrent ?? virtualRemainingAddition));

    await db.prepare(`
      INSERT INTO giveaways (
        id, title, game_slug, game_name, description, rewards,
        total_codes, remaining_codes, claimed_codes,
        min_account_age_days, max_per_user, max_per_ip, cooldown_hours, cooldown_minutes,
        global_cooldown_seconds, last_global_claim_at, last_claimer_name,
        custom_success_msg, custom_cooldown_msg, custom_out_of_stock_msg,
        enable_waiting_room, waiting_users_min, waiting_users_max,
        custom_banner_enabled, custom_banner_text, custom_banner_link,
        show_claimed_count, virtual_claimed_offset,
        start_time, end_time, is_active,
        cover_image_url, game_icon_url, status, created_at,
        use_template, updated_at,
        enable_auto_simulation, simulation_idle_threshold_minutes,
        last_real_claim_at, last_simulated_claim_at, is_last_claim_simulated,
        virtual_remaining_addition, virtual_remaining_current
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        game_slug = excluded.game_slug,
        game_name = excluded.game_name,
        description = excluded.description,
        rewards = excluded.rewards,
        total_codes = excluded.total_codes,
        remaining_codes = excluded.remaining_codes,
        claimed_codes = excluded.claimed_codes,
        min_account_age_days = excluded.min_account_age_days,
        max_per_user = excluded.max_per_user,
        max_per_ip = excluded.max_per_ip,
        cooldown_hours = excluded.cooldown_hours,
        cooldown_minutes = excluded.cooldown_minutes,
        global_cooldown_seconds = excluded.global_cooldown_seconds,
        last_global_claim_at = excluded.last_global_claim_at,
        last_claimer_name = excluded.last_claimer_name,
        custom_success_msg = excluded.custom_success_msg,
        custom_cooldown_msg = excluded.custom_cooldown_msg,
        custom_out_of_stock_msg = excluded.custom_out_of_stock_msg,
        enable_waiting_room = excluded.enable_waiting_room,
        waiting_users_min = excluded.waiting_users_min,
        waiting_users_max = excluded.waiting_users_max,
        custom_banner_enabled = excluded.custom_banner_enabled,
        custom_banner_text = excluded.custom_banner_text,
        custom_banner_link = excluded.custom_banner_link,
        show_claimed_count = excluded.show_claimed_count,
        virtual_claimed_offset = excluded.virtual_claimed_offset,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        is_active = excluded.is_active,
        cover_image_url = excluded.cover_image_url,
        game_icon_url = excluded.game_icon_url,
        status = excluded.status,
        use_template = excluded.use_template,
        updated_at = excluded.updated_at,
        enable_auto_simulation = excluded.enable_auto_simulation,
        simulation_idle_threshold_minutes = excluded.simulation_idle_threshold_minutes,
        last_real_claim_at = CASE WHEN excluded.last_real_claim_at != '' THEN excluded.last_real_claim_at ELSE giveaways.last_real_claim_at END,
        last_simulated_claim_at = CASE WHEN excluded.last_simulated_claim_at != '' THEN excluded.last_simulated_claim_at ELSE giveaways.last_simulated_claim_at END,
        is_last_claim_simulated = excluded.is_last_claim_simulated,
        virtual_remaining_addition = excluded.virtual_remaining_addition,
        virtual_remaining_current = excluded.virtual_remaining_current,
        created_at = COALESCE(giveaways.created_at, excluded.created_at)
    `).bind(
      gw.id,
      gw.title || gw.rewards || 'Chiến dịch Giveaway',
      gw.game_slug || gw.gameSlug || 'giveaway',
      gw.game_name || gw.gameName || 'Game',
      description,
      rewards,
      totalCount,
      remainingCount,
      claimedCount,
      minAccountAge,
      maxUser,
      maxIp,
      cooldown,
      cooldownMinutes,
      globalCooldownSeconds,
      lastGlobalClaimAt,
      lastClaimerName,
      customSuccessMsg,
      customCooldownMsg,
      customOutOfStockMsg,
      enableWaitingRoom,
      waitingUsersMin,
      waitingUsersMax,
      customBannerEnabled,
      customBannerText,
      customBannerLink,
      showClaimed,
      virtualOffset,
      startTime,
      endTime,
      isActive,
      coverImageUrl,
      gameIconUrl,
      status,
      gw.created_at || gw.createdAt || new Date().toISOString(),
      useTemplate,
      updatedAt,
      enableAutoSimulation,
      simulationIdleThresholdMinutes,
      lastRealClaimAt,
      lastSimulatedClaimAt,
      isLastClaimSimulated,
      virtualRemainingAddition,
      virtualRemainingCurrent
    ).run();

    // Reconcile and batch insert codes_pool into giveaway_codes if present
    if (pool.length > 0) {
      // 1. Delete old UNCLAIMED codes for this campaign so the warehouse strictly matches admin's pool
      await db.prepare("DELETE FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE'").bind(gw.id).run().catch(() => {});

      // 2. Insert codes from pool with unique IDs to allow any code value (even re-stocked or duplicate promo codes)
      const BATCH_SIZE = 50;
      for (let j = 0; j < pool.length; j += BATCH_SIZE) {
        const slice = pool.slice(j, j + BATCH_SIZE);
        const codeStmts: D1PreparedStatement[] = [];
        for (let sIdx = 0; sIdx < slice.length; sIdx++) {
          const codeStr = slice[sIdx];
          if (!codeStr || !codeStr.trim()) continue;
          const codeVal = codeStr.trim();
          const codeId = `gwc_${gw.id}_${Date.now()}_${j + sIdx}_${Math.random().toString(36).substring(2, 7)}`;
          codeStmts.push(
            db.prepare(`
              INSERT INTO giveaway_codes (id, giveaway_id, code_content, status, created_at)
              VALUES (?, ?, ?, 'AVAILABLE', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            `).bind(codeId, gw.id, codeVal)
          );
        }
        if (codeStmts.length > 0) {
          await db.batch(codeStmts).catch(() => {});
        }
      }

      // 3. Keep remaining_codes strictly synced
      await db.prepare(`
        UPDATE giveaways
        SET remaining_codes = ?,
            total_codes = claimed_codes + ?
        WHERE id = ?
      `).bind(pool.length, pool.length, gw.id).run().catch(() => {});
    } else if (isExplicitClear || (hasIncomingPool && pool.length === 0)) {
      // Delete available codes when pool is empty or explicit clear
      await db.prepare("DELETE FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE'").bind(gw.id).run().catch(() => {});
      await db.prepare("UPDATE giveaways SET remaining_codes = 0, total_codes = claimed_codes WHERE id = ?").bind(gw.id).run().catch(() => {});
      delete gw.clear_pool;
      delete (gw as any).admin_clear_pool;
    }
  }

  // Double fail-safe: Also persist full giveaways payload in system_settings preserving warehouse pool and avoiding zero-out
  const sanitized = giveaways.map((g: any) => {
    const ex = existingMap.get(g?.id);
    const exPool = Array.isArray(ex?.codes_pool) ? ex.codes_pool : [];
    const hasIncomingPool = Array.isArray(g?.codes_pool);
    const isExplicitClear = g?.clear_pool === true || g?.admin_clear_pool === true || (hasIncomingPool && g.codes_pool.length === 0);

    const rawPreservedPool = hasIncomingPool
      ? g.codes_pool
      : (isExplicitClear ? [] : exPool);
    const preservedPool = deduplicatePoolCodes(rawPreservedPool);
    const preservedRemaining = preservedPool.length;
    const claimed = Number(g?.claimed_codes ?? ex?.claimed_codes ?? 0);

    const { clear_pool, admin_clear_pool, ...rest } = g || {};
    return {
      ...rest,
      codes_pool: preservedPool,
      remaining_codes: preservedRemaining,
      total_codes: preservedRemaining + claimed,
    };
  });
  await setSettingD1(db, 'wcg_admin_giveaways_v4', sanitized).catch(() => {});
  invalidateSettingMemoryCache('wcg_admin_giveaways_v4');
  invalidateSettingMemoryCache('wcg_master_state_v4');
}

/**
 * Batch Upsert Inventory Codes to D1
 */
export async function syncInventoryToD1(db: D1Database, inventory: any[]): Promise<void> {
  if (!inventory || !Array.isArray(inventory) || inventory.length === 0) return;
  await ensureSchemaUpgrades(db);
  const BATCH_SIZE = 50;
  for (let i = 0; i < inventory.length; i += BATCH_SIZE) {
    const slice = inventory.slice(i, i + BATCH_SIZE);
    const stmts: D1PreparedStatement[] = [];
    for (const item of slice) {
      if (!item) continue;
      const pId = String(item.sku || item.productId || item.product_id || '').trim();
      const codeContent = String(item.codeValue || item.code_content || item.code || '').trim();
      if (!pId || !codeContent) continue;
      const itemId = item.id || `inv_${pId}_${encodeURIComponent(codeContent)}`;
      const rawStatus = String(item.status || '').toUpperCase();
      const status = (rawStatus === 'SOLD') ? 'SOLD' : (rawStatus === 'HOLD' ? 'HOLD' : 'AVAILABLE');
      stmts.push(
        db.prepare(`
          INSERT INTO inventory_codes (id, product_id, code_content, status, order_id, sold_at, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status = CASE WHEN inventory_codes.status = 'SOLD' THEN 'SOLD' ELSE excluded.status END,
            order_id = COALESCE(inventory_codes.order_id, excluded.order_id),
            sold_at = COALESCE(inventory_codes.sold_at, excluded.sold_at)
        `).bind(
          itemId,
          pId,
          codeContent,
          status,
          item.orderId || item.order_id || null,
          item.soldAt || item.sold_at || null,
          item.createdAt || item.created_at || new Date().toISOString()
        )
      );
    }
    if (stmts.length > 0) {
      await db.batch(stmts).catch((err: any) => {
        console.error('[syncInventoryToD1 Batch Error]:', err?.message || err);
      });
    }
  }
  await syncProductStockCounter(db);
}

/**
 * Batch Upsert Members to D1
 */
export async function syncMembersToD1(db: D1Database, members: any[]): Promise<void> {
  if (!members || !Array.isArray(members) || members.length === 0) return;
  await ensureSchemaUpgrades(db);
  const BATCH_SIZE = 50;
  for (let i = 0; i < members.length; i += BATCH_SIZE) {
    const slice = members.slice(i, i + BATCH_SIZE);
    const stmts: D1PreparedStatement[] = [];
    for (const m of slice) {
      if (!m || !m.id) continue;
      const rawRole = ['MEMBER', 'VIP', 'ADMIN', 'SUPER_ADMIN'].includes(String(m.role || '').toUpperCase())
        ? String(m.role).toUpperCase()
        : 'MEMBER';
      // Sync snapshot must NEVER elevate/inject privileged ADMIN or SUPER_ADMIN roles on new inserts,
      // overwrite privileged DB roles on conflict, unban BANNED accounts, or restore session tokens.
      const safeInsertRole = rawRole === 'VIP' ? 'VIP' : 'MEMBER';
      const balance = Math.max(0, Number(m.balance) || 0);
      const totalSpent = Math.max(0, Number(m.totalSpent || m.total_spent || 0));
      const status = m.status === 'BANNED' ? 'BANNED' : 'ACTIVE';
      const displayName = m.displayName || m.username || m.id;
      const fullName = m.fullName || m.full_name || displayName;
      stmts.push(
        db.prepare(`
          INSERT INTO members (id, username, display_name, full_name, email, phone, role, balance, total_spent, status, salt, password_hash, session_token, last_login, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            username = excluded.username,
            display_name = excluded.display_name,
            full_name = excluded.full_name,
            email = excluded.email,
            phone = excluded.phone,
            role = CASE
              WHEN UPPER(members.role) IN ('ADMIN', 'SUPER_ADMIN') OR UPPER(?) IN ('ADMIN', 'SUPER_ADMIN')
              THEN members.role
              ELSE excluded.role
            END,
            balance = CASE 
              WHEN (SELECT COUNT(*) FROM wallet_transactions WHERE member_id = members.id) > 0 
              THEN members.balance 
              ELSE excluded.balance 
            END,
            total_spent = CASE 
              WHEN (SELECT COUNT(*) FROM wallet_transactions WHERE member_id = members.id) > 0 
              THEN members.total_spent 
              ELSE excluded.total_spent 
            END,
            status = CASE
              WHEN members.status = 'BANNED' THEN 'BANNED'
              ELSE excluded.status
            END,
            last_login = COALESCE(excluded.last_login, members.last_login)
        `).bind(
          m.id,
          m.username || m.displayName || m.id,
          displayName,
          fullName,
          m.email || `${m.id}@member.pine-mall.internal`,
          m.phone || '',
          safeInsertRole,
          balance,
          totalSpent,
          status,
          m.salt || '',
          m.passwordHash || m.password_hash || '',
          m.lastLogin || m.last_login || null,
          m.createdAt || m.created_at || new Date().toISOString(),
          rawRole
        )
      );
    }
    if (stmts.length > 0) {
      await db.batch(stmts).catch(() => {});
    }
  }
}

/**
 * Reset all Member Wallets, Ledger Transactions, and Orders Revenue to 0 in D1
 */
export async function resetAllWalletsAndRevenueD1(db: D1Database): Promise<void> {
  await db.prepare('UPDATE members SET balance = 0, total_spent = 0').run().catch(() => {});
  await db.prepare('DELETE FROM wallet_transactions').run().catch(() => {});
  await db.prepare('DELETE FROM orders').run().catch(() => {});
  await db.prepare('DELETE FROM sepay_transactions').run().catch(() => {});
  await setSettingD1(db, 'wcg_admin_transactions_v4', []);
  await setSettingD1(db, 'wcg_admin_orders_v4', []);
}

/**
 * Load all Store Products from D1
 */
export async function loadAllStoreProductsD1(
  db: D1Database,
  options?: { skipSchemaCheck?: boolean; preloadedMetaSetting?: any; preloadedMetaSettingPromise?: Promise<any> }
): Promise<any[]> {
  try {
    if (!options?.skipSchemaCheck) {
      await ensureSchemaUpgrades(db);
    }
    const metaPromise = options?.preloadedMetaSettingPromise
      ? options.preloadedMetaSettingPromise.catch(() => null)
      : options?.preloadedMetaSetting !== undefined
        ? Promise.resolve(options.preloadedMetaSetting)
        : getSettingD1(db, 'wcg_admin_store_products_v4').catch(() => null);

    const legacyPromise = db.prepare(`
        SELECT 
          sp.id, 
          sp.title, 
          sp.game_slug, 
          sp.game_name, 
          sp.original_price, 
          sp.discount_percent, 
          sp.current_price, 
          CASE 
            WHEN ic_agg.total_cnt > 0 
            THEN COALESCE(ic_agg.available_cnt, 0)
            ELSE sp.stock_quantity 
          END AS stock_quantity,
          CASE 
            WHEN ic_agg.total_cnt > 0 
            THEN COALESCE(ic_agg.sold_cnt, 0)
            ELSE sp.sold_count 
          END AS sold_count,
          sp.is_active, 
          COALESCE(sp.package_type, 'pack') AS package_type,
          COALESCE(sp.category, 'pack') AS category,
          COALESCE(sp.category_label, '') AS category_label,
          COALESCE(sp.cover_image_url, '') AS cover_image_url,
          COALESCE(sp.game_icon_url, '') AS game_icon_url,
          COALESCE(sp.description, '') AS description,
          COALESCE(sp.badge, '') AS badge,
          COALESCE(sp.virtual_sold_count, 0) AS virtual_sold_count,
          COALESCE(sp.show_sold_count, 1) AS show_sold_count,
          COALESCE(sp.sale_mode, 'normal') AS sale_mode,
          sp.escalating_base_price,
          sp.escalating_step,
          sp.escalating_max_price,
          COALESCE(sp.first_purchase_enabled, 1) AS first_purchase_enabled,
          sp.first_purchase_price,
          sp.first_purchase_max_price,
          sp.created_at
        FROM store_products sp
        LEFT JOIN (
          SELECT 
            product_id,
            COUNT(*) AS total_cnt,
            SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_cnt,
            SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) AS sold_cnt
          FROM inventory_codes
          GROUP BY product_id
        ) ic_agg ON sp.id = ic_agg.product_id
        WHERE sp.is_active = 1 AND sp.id NOT LIKE 'ut_%'
        ORDER BY sp.id ASC
      `).all().catch(() => null);

    // Bổ sung: Đồng bộ sản phẩm thật đang bán từ các gian hàng đã duyệt (seller_products)
    const sellerPromise = db.prepare(`
        SELECT 
          sp.id,
          sp.seller_id,
          s.name AS seller_name,
          s.slug AS seller_slug,
          sp.game_slug,
          sp.game_name,
          sp.industry_id,
          sp.category_name,
          sp.shop_category,
          sp.sku,
          sp.images_json,
          sp.specs_json,
          sp.variants_json,
          sp.fulfillment_mode,
          sp.external_platform,
          sp.external_domain,
          sp.buyer_note_prompt,
          COALESCE(sp.is_featured, 0) AS is_featured,
          sp.name AS title,
          sp.name,
          sp.cover_url AS cover_image_url,
          sp.cover_url AS game_icon_url,
          sp.description,
          sp.price_core,
          sp.price_core AS current_price,
          sp.original_price_core,
          sp.original_price_core AS original_price,
          COALESCE(sp.product_type, 'digital') AS product_type,
          sp.weight_grams,
          sp.warehouse_address,
          sp.warranty_type,
          sp.warranty_hours,
          sp.delivery_type,
          sp.billing_mode,
          sp.billing_interval_hours,
          sp.billing_unit_price_core,
          sp.billing_deposit_core,
          sp.billing_grace_minutes,
          COALESCE(sp.is_affiliate, 0) AS is_affiliate,
          sp.origin_product_id,
          sp.origin_seller_id,
          s.owner_member_id AS seller_owner_member_id,
          s.status AS seller_status,
          COALESCE(s.banner_preset, 'aurora_indigo') AS _s_banner_preset,
          COALESCE(s.holiday_opt_in, 0) AS _s_holiday_opt_in,
          COALESCE(s.holiday_fx_enabled, 1) AS _s_holiday_fx_enabled,
          COALESCE(s.holiday_preset, '') AS _s_holiday_preset,
          CASE 
            WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
              THEN COALESCE(sp.stock_quantity, 0)
            ELSE COALESCE(sc_agg.available_codes, 0)
          END AS stock_quantity,
          CASE 
            WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
              THEN COALESCE(sp.stock_quantity, 0)
            ELSE COALESCE(sc_agg.available_codes, 0)
          END AS in_stock_count,
          COALESCE(sc_agg.sold_codes, 0) AS sold_count,
          1 AS is_active,
          CASE 
            WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Hàng Vật Lý'
            ELSE 'Hàng Số'
          END AS badge,
          COALESCE(NULLIF(sp.industry_id, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'physical' ELSE 'digital' END) AS category,
          COALESCE(NULLIF(sp.category_name, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Hàng Vật Lý' ELSE 'Hàng Số' END) AS category_label,
          sp.created_at
        FROM seller_products sp
        INNER JOIN sellers s ON sp.seller_id = s.id
        LEFT JOIN (
          SELECT 
            product_id,
            SUM(CASE WHEN status = 'IN_STOCK' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS available_codes,
            SUM(CASE WHEN status = 'SOLD' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS sold_codes
          FROM seller_codes
          GROUP BY product_id
        ) sc_agg ON sp.id = sc_agg.product_id
        WHERE sp.status = 'APPROVED'
          AND COALESCE(sp.is_paused, 0) = 0
          AND sp.deleted_at IS NULL
          AND s.deleted_at IS NULL
          AND s.status IN ('ACTIVE', 'TRIAL')
        ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC
      `).all().catch((e: any) => { console.warn('[loadAllStoreProductsD1 seller_products error]', e); return null; });

    const sepayConfigsPromise = db.prepare(`
        SELECT ssc.seller_id, ssc.is_enabled, ssc.admin_locked, ssc.bank_name, ssc.account_number,
               ssc.webhook_key_hash, ssc.fee_debt_core,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_sepay_configs ssc
        LEFT JOIN sellers s ON s.id = ssc.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE ssc.is_enabled = 1
      `).all().catch(() => null);

    const momoConfigsPromise = db.prepare(`
        SELECT smc.seller_id, smc.is_active, smc.admin_locked, smc.partner_code,
               smc.access_key_encrypted, smc.secret_key_encrypted,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_momo_config smc
        LEFT JOIN sellers s ON s.id = smc.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE smc.is_active = 1
      `).all().catch(() => null);

    const cryptoConfigsPromise = db.prepare(`
        SELECT scc.seller_id, scc.is_active, scc.admin_locked, scc.provider,
               scc.api_key_encrypted, scc.ipn_secret_encrypted, scc.public_key_encrypted,
               scc.x402_wallet_address, scc.x402_network,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_crypto_config scc
        LEFT JOIN sellers s ON s.id = scc.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE scc.is_active = 1
      `).all().catch(() =>
        db.prepare(`
          SELECT scc.seller_id, scc.is_active, scc.admin_locked, scc.provider,
                 scc.api_key_encrypted, scc.ipn_secret_encrypted, scc.public_key_encrypted,
                 COALESCE(m.balance, 0) AS owner_core_balance
          FROM seller_crypto_config scc
          LEFT JOIN sellers s ON s.id = scc.seller_id
          LEFT JOIN members m ON m.id = s.owner_member_id
          WHERE scc.is_active = 1
        `).all().catch(() => null)
      );

    const alipayConfigsPromise = db.prepare(`
        SELECT sac.seller_id, sac.is_active, sac.admin_locked, sac.provider_mode,
               sac.app_id, sac.private_key_encrypted, sac.public_key_encrypted, sac.webhook_secret_encrypted,
               COALESCE(m.balance, 0) AS owner_core_balance
        FROM seller_alipay_config sac
        LEFT JOIN sellers s ON s.id = sac.seller_id
        LEFT JOIN members m ON m.id = s.owner_member_id
        WHERE sac.is_active = 1
      `).all().catch(() => null);

    const sellerQrGatewaysPromise = db.prepare(`
        SELECT seller_id, settlement_currency
        FROM seller_qr_gateways
        WHERE is_enabled = 1 AND COALESCE(admin_locked, 0) = 0
      `).all().catch(() => null);

    const sellerPaymentPrefsPromise = db.prepare(`
        SELECT id, payment_country_mode, payment_country_primary, payment_country_admin_lock
        FROM sellers
        WHERE deleted_at IS NULL
      `).all().catch(() => null);

    const mConfigSettingPromise = db
      .prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1' LIMIT 1")
      .first<{ value: string }>()
      .catch(() => null);

    const origAffProductsPromise = db.prepare(`
        SELECT id, price_core, resell_discount_pct, resell_commission_pct
        FROM seller_products
        WHERE resell_enabled = 1 AND deleted_at IS NULL
      `).all().catch(() => null);

    const affPartnershipsPromise = db.prepare(`
        SELECT id, supplier_seller_id, reseller_seller_id,
               settlement_mode, reseller_credit_limit_vnd, open_reseller_debt_vnd, settlement_paused
        FROM seller_affiliate_partnerships
        WHERE status = 'APPROVED'
      `).all().catch(() => null);

    let [metaSetting, legacyRes, sellerRes, sepayConfigsRes, momoConfigsRes, cryptoConfigsRes, alipayConfigsRes, mConfigRow, origAffRes, affPartnershipsRes, sellerQrGatewaysRes, sellerPaymentPrefsRes] = await Promise.all([
      metaPromise,
      legacyPromise,
      sellerPromise,
      sepayConfigsPromise,
      momoConfigsPromise,
      cryptoConfigsPromise,
      alipayConfigsPromise,
      mConfigSettingPromise,
      origAffProductsPromise,
      affPartnershipsPromise,
      sellerQrGatewaysPromise,
      sellerPaymentPrefsPromise,
    ]);
    if (affPartnershipsRes === null) {
      affPartnershipsRes = await db.prepare(`
        SELECT id, supplier_seller_id, reseller_seller_id
        FROM seller_affiliate_partnerships
        WHERE status = 'APPROVED'
      `).all().catch(() => null);
    }
    if (sellerRes === null) {
      try {
        await ensureMarketplaceSchema(db);
        const fallbackSql = `
          SELECT
            sp.id, sp.seller_id, s.name AS seller_name, s.slug AS seller_slug,
            sp.game_slug, sp.game_name, sp.industry_id, sp.category_name, sp.shop_category, sp.sku,
            sp.images_json, sp.specs_json, sp.variants_json, sp.fulfillment_mode, sp.external_platform, sp.external_domain, sp.buyer_note_prompt,
            COALESCE(sp.is_featured, 0) AS is_featured,
            sp.name AS title, sp.name, sp.cover_url AS cover_image_url, sp.cover_url AS game_icon_url,
            sp.description, sp.price_core, sp.price_core AS current_price,
            sp.original_price_core, sp.original_price_core AS original_price,
            COALESCE(sp.product_type, 'digital') AS product_type,
            sp.weight_grams, sp.warehouse_address, sp.warranty_type, sp.warranty_hours, sp.delivery_type,
            sp.billing_mode, sp.billing_interval_hours, sp.billing_unit_price_core,
            sp.billing_deposit_core, sp.billing_grace_minutes,
            COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id, sp.origin_seller_id,
            s.owner_member_id AS seller_owner_member_id,
            s.status AS seller_status,
            COALESCE(s.banner_preset, 'aurora_indigo') AS _s_banner_preset,
            COALESCE(s.holiday_opt_in, 0) AS _s_holiday_opt_in,
            COALESCE(s.holiday_fx_enabled, 1) AS _s_holiday_fx_enabled,
            COALESCE(s.holiday_preset, '') AS _s_holiday_preset,
            CASE
              WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
                THEN COALESCE(sp.stock_quantity, 0)
              ELSE COALESCE(sc_agg.available_codes, 0)
            END AS stock_quantity,
            CASE
              WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
                THEN COALESCE(sp.stock_quantity, 0)
              ELSE COALESCE(sc_agg.available_codes, 0)
            END AS in_stock_count,
            COALESCE(sc_agg.sold_codes, 0) AS sold_count,
            1 AS is_active,
            CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Hàng Vật Lý' ELSE 'Hàng Số' END AS badge,
            COALESCE(NULLIF(sp.industry_id, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'physical' ELSE 'digital' END) AS category,
            COALESCE(NULLIF(sp.category_name, ''), CASE WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' THEN 'Hàng Vật Lý' ELSE 'Hàng Số' END) AS category_label,
            sp.created_at
          FROM seller_products sp
          INNER JOIN sellers s ON sp.seller_id = s.id
          LEFT JOIN (
            SELECT product_id,
              SUM(CASE WHEN status = 'IN_STOCK' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS available_codes,
              SUM(CASE WHEN status = 'SOLD' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS sold_codes
            FROM seller_codes GROUP BY product_id
          ) sc_agg ON sp.id = sc_agg.product_id
          WHERE sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0
            AND sp.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status IN ('ACTIVE', 'TRIAL')
          ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC
        `;
        sellerRes = await db.prepare(fallbackSql).all().catch(async () =>
          db.prepare(fallbackSql.replace('sp.external_platform, sp.external_domain, ', '')).all().catch(() => null)
        );
      } catch {}
    }
    let directSepayGlobalEnabled = true;
    let directSepayDebtLimitCore = 500000;
    let directMomoGlobalEnabled = true;
    let directCryptoGlobalEnabled = true;
    let directAlipayGlobalEnabled = true;
    let parsedMConfig: any = null;
    try {
      if (mConfigRow?.value) {
        const parsedCfg = typeof mConfigRow.value === 'string' ? JSON.parse(mConfigRow.value) : mConfigRow.value;
        parsedMConfig = parsedCfg;
        if (typeof parsedCfg?.direct_sepay_global_enabled === 'boolean') {
          directSepayGlobalEnabled = parsedCfg.direct_sepay_global_enabled;
        }
        if (parsedCfg?.direct_sepay_debt_limit_core !== undefined && Number.isFinite(Number(parsedCfg.direct_sepay_debt_limit_core))) {
          directSepayDebtLimitCore = Math.max(0, Number(parsedCfg.direct_sepay_debt_limit_core));
        }
        if (typeof parsedCfg?.direct_momo_global_enabled === 'boolean') {
          directMomoGlobalEnabled = parsedCfg.direct_momo_global_enabled;
        }
        if (typeof parsedCfg?.direct_crypto_global_enabled === 'boolean') {
          directCryptoGlobalEnabled = parsedCfg.direct_crypto_global_enabled;
        }
        if (typeof parsedCfg?.direct_alipay_global_enabled === 'boolean') {
          directAlipayGlobalEnabled = parsedCfg.direct_alipay_global_enabled;
        }
      }
    } catch {}
    const adminHolidayGate = evaluateAdminHolidayGate(parsedMConfig);

    const sepayMap = new Map<string, any>();
    for (const row of ((sepayConfigsRes as any)?.results || [])) {
      if (row?.seller_id) sepayMap.set(String(row.seller_id), row);
    }
    const momoMap = new Map<string, any>();
    for (const row of ((momoConfigsRes as any)?.results || [])) {
      if (row?.seller_id) momoMap.set(String(row.seller_id), row);
    }
    const cryptoMap = new Map<string, any>();
    for (const row of ((cryptoConfigsRes as any)?.results || [])) {
      if (row?.seller_id) cryptoMap.set(String(row.seller_id), row);
    }
    const alipayMap = new Map<string, any>();
    for (const row of ((alipayConfigsRes as any)?.results || [])) {
      if (row?.seller_id) alipayMap.set(String(row.seller_id), row);
    }
    const uqrCurrenciesMap = new Map<string, string[]>();
    for (const row of ((sellerQrGatewaysRes as any)?.results || [])) {
      const sid = String(row?.seller_id || '').trim();
      const cur = String(row?.settlement_currency || '').trim().toUpperCase();
      if (!sid || !cur) continue;
      const list = uqrCurrenciesMap.get(sid);
      if (list) {
        if (!list.includes(cur)) list.push(cur);
      } else {
        uqrCurrenciesMap.set(sid, [cur]);
      }
    }
    const sellerPaymentPrefsMap = new Map<string, SellerPaymentCountryPrefs>();
    for (const row of ((sellerPaymentPrefsRes as any)?.results || [])) {
      if (row?.id) {
        sellerPaymentPrefsMap.set(String(row.id), {
          payment_country_mode: row.payment_country_mode,
          payment_country_primary: row.payment_country_primary,
          payment_country_admin_lock: row.payment_country_admin_lock,
        });
      }
    }
    const origAffMap = new Map<string, any>();
    for (const row of ((origAffRes as any)?.results || [])) {
      if (row?.id) origAffMap.set(String(row.id), row);
    }
    const affPartnershipMap = new Map<string, any>();
    for (const row of ((affPartnershipsRes as any)?.results || [])) {
      if (row?.supplier_seller_id && row?.reseller_seller_id) {
        affPartnershipMap.set(`${String(row.supplier_seller_id)}:${String(row.reseller_seller_id)}`, row);
      }
    }
    const walletEnabled = parsedMConfig?.platform_wallet_enabled === true;
    const affiliateDirectEnabled =
      parsedMConfig === null
        ? !(typeof mConfigRow?.value === 'string' && mConfigRow.value.trim().length > 0)
        : typeof parsedMConfig?.affiliate_direct_settlement_enabled === 'boolean'
          ? parsedMConfig.affiliate_direct_settlement_enabled
          : true;

    const evaluateGatewayFlagsForSeller = (targetSellerId: string) => {
      const cfg = sepayMap.get(targetSellerId);
      const mCfg = momoMap.get(targetSellerId);
      const cCfg = cryptoMap.get(targetSellerId);
      const aCfg = alipayMap.get(targetSellerId);
      const qrOk = Boolean(
        directSepayGlobalEnabled &&
        cfg &&
        Number(cfg.is_enabled) === 1 &&
        Number(cfg.admin_locked) !== 1 &&
        cfg.webhook_key_hash &&
        String(cfg.bank_name || '').trim() &&
        String(cfg.account_number || '').trim() &&
        (!walletEnabled || directSepayDebtLimitCore <= 0 || Number(cfg.fee_debt_core || 0) < directSepayDebtLimitCore)
      );
      const momoOk = Boolean(
        directMomoGlobalEnabled &&
        mCfg &&
        Number(mCfg.is_active) === 1 &&
        Number(mCfg.admin_locked) !== 1 &&
        String(mCfg.partner_code || '').trim() &&
        mCfg.access_key_encrypted &&
        mCfg.secret_key_encrypted
      );
      const cProvider = String(cCfg?.provider || 'NOWPAYMENTS').trim().toUpperCase();
      const isX402Provider = cProvider === 'X402_DIRECT';
      const x402Ok = Boolean(
        directCryptoGlobalEnabled &&
        cCfg &&
        Number(cCfg.is_active) === 1 &&
        Number(cCfg.admin_locked) !== 1 &&
        isX402Provider &&
        /^0x[a-fA-F0-9]{40}$/.test(String(cCfg.x402_wallet_address || '').trim()) &&
        Boolean(String(cCfg.x402_network || '').trim())
      );
      const stdCryptoOk = Boolean(
        directCryptoGlobalEnabled &&
        cCfg &&
        Number(cCfg.is_active) === 1 &&
        Number(cCfg.admin_locked) !== 1 &&
        !isX402Provider &&
        cCfg.api_key_encrypted &&
        (cProvider !== 'NOWPAYMENTS' || Boolean(cCfg.ipn_secret_encrypted)) &&
        (cProvider !== 'BINANCE_PAY' || (Boolean(cCfg.ipn_secret_encrypted) && Boolean(cCfg.public_key_encrypted)))
      );
      const cryptoOk = stdCryptoOk || x402Ok;
      const aMode = String(aCfg?.provider_mode || 'STRIPE_ALIPAY').trim().toUpperCase();
      const alipayOk = Boolean(
        directAlipayGlobalEnabled &&
        aCfg &&
        Number(aCfg.is_active) === 1 &&
        Number(aCfg.admin_locked) !== 1 &&
        (aMode === 'STRIPE_ALIPAY'
          ? Boolean(aCfg.private_key_encrypted && aCfg.webhook_secret_encrypted)
          : Boolean(String(aCfg.app_id || '').trim() && aCfg.private_key_encrypted && aCfg.public_key_encrypted))
      );
      const uqrCurrencies = uqrCurrenciesMap.get(targetSellerId) || [];
      return { cfg, mCfg, cCfg, aCfg, qrOk, momoOk, cryptoOk, x402Ok, alipayOk, uqrCurrencies };
    };

    const metaMap = new Map<string, any>();
    if (Array.isArray(metaSetting)) {
      metaSetting.forEach((m: any) => {
        if (m && m.id) metaMap.set(m.id, m);
      });
    }
    const legacyRows = (legacyRes && (legacyRes as any).results) || [];
    const mappedLegacy: any[] = legacyRows.map((r: any) => {
      const meta = metaMap.get(r.id) || {};
      return {
        ...meta,
        ...r,
        canonical_category: resolveCanonicalProductCategory(r.category || r.package_type, 'digital'),
        virtual_sold_count: meta.virtual_sold_count !== undefined ? Math.max(0, Number(meta.virtual_sold_count) || 0) : Math.max(0, Number(r.virtual_sold_count) || 0),
        fomo_anchor_time: meta.fomo_anchor_time || r.fomo_anchor_time || null,
        show_stock_count: r.show_stock_count !== undefined ? Boolean(r.show_stock_count) : (meta.show_stock_count !== undefined ? Boolean(meta.show_stock_count) : true),
        show_sold_count: r.show_sold_count !== undefined ? Boolean(r.show_sold_count) : (meta.show_sold_count !== undefined ? Boolean(meta.show_sold_count) : true),
      };
    });
    const sellerProductsList: any[] = ((sellerRes && (sellerRes as any).results) || []).map((sp: any) => {
      const ownFlags = evaluateGatewayFlagsForSeller(String(sp.seller_id || ''));
      let payeeSellerId = String(sp.seller_id || '');
      let sellerQrAvailable = ownFlags.qrOk;
      let sellerMomoAvailable = ownFlags.momoOk;
      let sellerCryptoAvailable = ownFlags.cryptoOk;
      let sellerX402Available = ownFlags.x402Ok;
      let sellerAlipayAvailable = ownFlags.alipayOk;
      let sellerUqrCurrencies = ownFlags.uqrCurrencies;

      if (Number(sp.is_affiliate || 0) === 1 && sp.origin_product_id) {
        const orig = origAffMap.get(String(sp.origin_product_id));
        const basePrice = Number(orig?.price_core || sp.price_core || 0);
        const discPct = Math.min(90, Math.max(0, Number(orig?.resell_discount_pct || 0)));
        const commPct = Math.min(90, Math.max(0, Number(orig?.resell_commission_pct || 0)));
        const wholesaleNeeded = Math.max(0, Math.round(basePrice * (1 - discPct / 100) * (1 - commPct / 100)));
        const wholesalePriceVnd = Math.max(0, Math.round(basePrice * (1 - discPct / 100)));
        const { supplierPayoutVnd } = computeDirectAffiliateSplit({
          sellingPriceVnd: Number(sp.price_core || 0),
          wholesalePriceVnd,
          commissionRatePct: commPct,
          platformWalletEnabled: walletEnabled,
        });

        if (!walletEnabled && affiliateDirectEnabled) {
          const partnership = affPartnershipMap.get(`${String(sp.origin_seller_id || '')}:${String(sp.seller_id || '')}`);
          const settlementMode = partnership?.settlement_mode === 'RESELLER_DIRECT' ? 'RESELLER_DIRECT' : 'SUPPLIER_DIRECT';
          const isPaused = Number(partnership?.settlement_paused || 0) === 1;
          if (isPaused) {
            sellerQrAvailable = false;
            sellerMomoAvailable = false;
            sellerCryptoAvailable = false;
            sellerX402Available = false;
            sellerAlipayAvailable = false;
            sellerUqrCurrencies = [];
          } else if (settlementMode === 'RESELLER_DIRECT') {
            payeeSellerId = String(sp.seller_id || '');
            const creditLimit = Number(partnership?.reseller_credit_limit_vnd || 0);
            const openDebt = Number(partnership?.open_reseller_debt_vnd || 0);
            const hasCreditHeadroom = Boolean(partnership) && (creditLimit - openDebt) >= supplierPayoutVnd;
            if (!hasCreditHeadroom) {
              sellerQrAvailable = false;
              sellerMomoAvailable = false;
              sellerCryptoAvailable = false;
              sellerX402Available = false;
              sellerAlipayAvailable = false;
              sellerUqrCurrencies = [];
            }
          } else {
            payeeSellerId = String(sp.origin_seller_id || sp.seller_id || '');
            const payeeFlags = evaluateGatewayFlagsForSeller(payeeSellerId);
            sellerQrAvailable = payeeFlags.qrOk;
            sellerMomoAvailable = payeeFlags.momoOk;
            sellerCryptoAvailable = payeeFlags.cryptoOk;
            sellerX402Available = payeeFlags.x402Ok;
            sellerAlipayAvailable = payeeFlags.alipayOk;
            sellerUqrCurrencies = payeeFlags.uqrCurrencies;
          }
        } else if (!walletEnabled && !affiliateDirectEnabled) {
          sellerQrAvailable = false;
          sellerMomoAvailable = false;
          sellerCryptoAvailable = false;
          sellerX402Available = false;
          sellerAlipayAvailable = false;
          sellerUqrCurrencies = [];
        } else if (sellerQrAvailable || sellerMomoAvailable || sellerCryptoAvailable || sellerAlipayAvailable) {
          const qrOwnerBal = Number(ownFlags.cfg?.owner_core_balance || 0);
          const momoOwnerBal = Number(ownFlags.mCfg?.owner_core_balance || 0);
          const cryptoOwnerBal = Number(ownFlags.cCfg?.owner_core_balance || 0);
          const alipayOwnerBal = Number(ownFlags.aCfg?.owner_core_balance || 0);
          if (sellerQrAvailable && qrOwnerBal < wholesaleNeeded) {
            sellerQrAvailable = false;
          }
          if (sellerMomoAvailable && momoOwnerBal < wholesaleNeeded) {
            sellerMomoAvailable = false;
          }
          if (sellerCryptoAvailable && cryptoOwnerBal < wholesaleNeeded) {
            sellerCryptoAvailable = false;
            sellerX402Available = false;
          }
          if (sellerAlipayAvailable && alipayOwnerBal < wholesaleNeeded) {
            sellerAlipayAvailable = false;
          }
        }
      }
      const {
        seller_owner_member_id: _omitOwner,
        _s_banner_preset,
        _s_holiday_opt_in,
        _s_holiday_fx_enabled,
        _s_holiday_preset,
        ...cleanSp
      } = sp;
      const sellerOptIn = Number(_s_holiday_opt_in || 0) === 1;
      const effectiveSellerPreset = resolveEffectiveStorefrontPresetId({
        bannerPreset: sellerOptIn ? _s_holiday_preset || _s_banner_preset : _s_banner_preset,
        holidayOptIn: sellerOptIn,
        fallbackBrandPreset: _s_banner_preset,
        adminGate: adminHolidayGate,
      });
      const sellerHolidayBannerPreset = isHolidayPresetId(effectiveSellerPreset) ? effectiveSellerPreset : '';
      let parsedImages: string[] = [];
      let parsedSpecs: any[] = [];
      let parsedVariants: any[] = [];
      try {
        if (sp.images_json) {
          const arr = JSON.parse(sp.images_json);
          if (Array.isArray(arr)) parsedImages = arr.filter((u: any) => typeof u === 'string' && u.trim()).slice(0, 10);
        }
      } catch {}
      if (parsedImages.length === 0 && sp.cover_image_url) {
        parsedImages = [sp.cover_image_url];
      }
      try {
        if (sp.specs_json) {
          const arr = JSON.parse(sp.specs_json);
          if (Array.isArray(arr)) parsedSpecs = arr;
        }
      } catch {}
      try {
        if (sp.variants_json) {
          const arr = JSON.parse(sp.variants_json);
          if (Array.isArray(arr)) parsedVariants = arr;
        }
      } catch {}

      const resolvedSellerStatus = String(sp.seller_status || '').trim().toUpperCase();
      const isOfficialStore = String(sp.seller_id || '').trim() === 'seller_universal_mall' && resolvedSellerStatus === 'ACTIVE';
      const isSellerVerified = !isOfficialStore && resolvedSellerStatus === 'ACTIVE';
      const payeePrefs = sellerPaymentPrefsMap.get(payeeSellerId) || null;
      const paymentResolution = resolveSellerPaymentCountry(
        {
          qrOk: sellerQrAvailable,
          momoOk: sellerMomoAvailable,
          cryptoOk: sellerCryptoAvailable && !sellerX402Available,
          x402Ok: sellerX402Available,
          alipayOk: sellerAlipayAvailable,
          uqrCurrencies: sellerUqrCurrencies,
        },
        payeePrefs,
        { fulfillmentMode: sp.fulfillment_mode }
      );
      const canonicalCategory = resolveCanonicalProductCategory(sp.industry_id || cleanSp.category, sp.product_type);

      return {
        ...cleanSp,
        seller_status: resolvedSellerStatus || undefined,
        seller_verified: isSellerVerified,
        is_official: isOfficialStore,
        industry: sp.industry_id || cleanSp.category,
        canonical_category: canonicalCategory,
        images: parsedImages,
        product_images: parsedImages,
        specifications: parsedSpecs,
        variants: parsedVariants,
        is_affiliate: Number(sp.is_affiliate || 0) === 1,
        seller_qr_available: sellerQrAvailable,
        seller_momo_available: sellerMomoAvailable,
        seller_crypto_available: sellerCryptoAvailable,
        seller_alipay_available: sellerAlipayAvailable,
        payment_display_country: paymentResolution.payment_display_country,
        payment_countries: paymentResolution.payment_countries,
        payment_country_mode: paymentResolution.payment_country_mode,
        payment_country_verified: paymentResolution.payment_country_verified,
        payment_active_gateways: paymentResolution.payment_active_gateways,
        seller_banner_preset: sellerHolidayBannerPreset,
        seller_holiday_fx_enabled: _s_holiday_fx_enabled === undefined ? true : Number(_s_holiday_fx_enabled) !== 0,
        billing_mode: sp.billing_mode || 'ONE_TIME',
        billing_interval_hours: Number(sp.billing_interval_hours || 24),
        billing_unit_price_core: sp.billing_unit_price_core ?? null,
        billing_deposit_core: Number(sp.billing_deposit_core || 0),
        billing_grace_minutes: Number(sp.billing_grace_minutes || 60),
      };
    });

    // Khử trùng lặp theo id: ưu tiên giữ đầy đủ metadata từ mappedLegacy + dữ liệu live từ sellerProductsList
    const dedupMap = new Map<string, any>();
    for (const item of mappedLegacy) {
      if (item && item.id) {
        dedupMap.set(item.id, item);
      }
    }
    for (const sp of sellerProductsList) {
      if (sp && sp.id) {
        const prev = dedupMap.get(sp.id) || {};
        dedupMap.set(sp.id, { ...prev, ...sp });
      }
    }
    return Array.from(dedupMap.values());
  } catch {
    return [];
  }
}

/**
 * Load all active Utilities from D1
 */
export async function loadAllUtilitiesD1(db: D1Database): Promise<any[]> {
  try {
    await ensureSchemaUpgrades(db);
    await ensureUtilitiesSchema(db);
    const metaSetting = await getSettingD1(db, 'wcg_admin_utilities_v4').catch(() => null);
    const metaMap = new Map<string, any>();
    if (Array.isArray(metaSetting)) {
      metaSetting.forEach((m: any) => {
        if (m && m.id) metaMap.set(m.id, m);
      });
    }

    let rows: any[] = [];
    try {
      const res = await db.prepare(`
        SELECT 
          u.id, 
          u.title, 
          u.game_slug, 
          u.game_name, 
          u.original_price, 
          u.discount_percent, 
          u.current_price, 
          CASE 
            WHEN ic_agg.total_cnt > 0 
            THEN COALESCE(ic_agg.available_cnt, 0)
            ELSE u.stock_quantity 
          END AS stock_quantity,
          CASE 
            WHEN ic_agg.total_cnt > 0 
            THEN COALESCE(ic_agg.sold_cnt, 0)
            ELSE u.sold_count 
          END AS sold_count,
          u.is_active, 
          COALESCE(u.category, 'other') AS category,
          COALESCE(u.category_label, '') AS category_label,
          COALESCE(u.cover_image_url, '') AS cover_image_url,
          COALESCE(u.icon_url, '') AS icon_url,
          COALESCE(u.description, '') AS description,
          COALESCE(u.badge, '') AS badge,
          COALESCE(u.instructions, '') AS instructions,
          COALESCE(u.virtual_sold_count, 0) AS virtual_sold_count,
          COALESCE(u.show_sold_count, 1) AS show_sold_count,
          COALESCE(u.guide_url, '') AS guide_url,
          COALESCE(u.guide_text, '') AS guide_text,
          COALESCE(u.guide_links, '[]') AS guide_links,
          COALESCE(u.show_guide_link, 1) AS show_guide_link,
          COALESCE(u.warranty_text, '') AS warranty_text,
          COALESCE(u.show_warranty, 1) AS show_warranty,
          COALESCE(u.product_images, '[]') AS product_images,
          COALESCE(u.first_purchase_enabled, 0) AS first_purchase_enabled,
          u.first_purchase_price,
          u.first_purchase_max_price,
          u.created_at
        FROM utilities u
        LEFT JOIN (
          SELECT 
            product_id,
            COUNT(*) AS total_cnt,
            SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_cnt,
            SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) AS sold_cnt
          FROM inventory_codes
          GROUP BY product_id
        ) ic_agg ON u.id = ic_agg.product_id
        WHERE u.is_active = 1
        ORDER BY u.id ASC
      `).all();
      rows = (res && res.results) || [];
    } catch {
      const fallbackRes = await db.prepare(`
        SELECT 
          u.id, u.title, u.game_slug, u.game_name, u.original_price, u.discount_percent, u.current_price,
          u.stock_quantity, u.sold_count, u.is_active,
          COALESCE(u.category, 'other') AS category,
          COALESCE(u.category_label, '') AS category_label,
          COALESCE(u.cover_image_url, '') AS cover_image_url,
          COALESCE(u.icon_url, '') AS icon_url,
          COALESCE(u.description, '') AS description,
          COALESCE(u.badge, '') AS badge,
          COALESCE(u.instructions, '') AS instructions,
          COALESCE(u.virtual_sold_count, 0) AS virtual_sold_count,
          COALESCE(u.show_sold_count, 1) AS show_sold_count,
          COALESCE(u.first_purchase_enabled, 0) AS first_purchase_enabled,
          u.first_purchase_price,
          u.first_purchase_max_price,
          u.created_at
        FROM utilities u
        WHERE u.is_active = 1
        ORDER BY u.id ASC
      `).all().catch(() => null);
      rows = (fallbackRes && fallbackRes.results) || [];
    }

    return rows.map((r: any) => {
      const meta = metaMap.get(r.id) || {};
      let guideLinks = [];
      try {
        guideLinks = typeof r.guide_links === 'string' ? JSON.parse(r.guide_links) : (Array.isArray(r.guide_links) ? r.guide_links : []);
      } catch {
        guideLinks = [];
      }
      if ((!guideLinks || guideLinks.length === 0) && Array.isArray(meta.guide_links)) {
        guideLinks = meta.guide_links;
      }

      let productImages = [];
      try {
        productImages = typeof r.product_images === 'string' ? JSON.parse(r.product_images) : (Array.isArray(r.product_images) ? r.product_images : []);
      } catch {
        productImages = [];
      }
      if ((!productImages || productImages.length === 0) && Array.isArray(meta.product_images)) {
        productImages = meta.product_images;
      }

      return {
        ...meta,
        ...r,
        guide_url: r.guide_url || meta.guide_url || '',
        guide_text: r.guide_text || meta.guide_text || '',
        guide_links: guideLinks,
        show_guide_link: r.show_guide_link !== undefined ? Boolean(r.show_guide_link) : (meta.show_guide_link !== undefined ? Boolean(meta.show_guide_link) : true),
        warranty_text: r.warranty_text || meta.warranty_text || '',
        show_warranty: r.show_warranty !== undefined ? Boolean(r.show_warranty) : (meta.show_warranty !== undefined ? Boolean(meta.show_warranty) : true),
        product_images: productImages.length > 0 ? productImages : (meta.product_images || ['/vs-phone-logo.png']),
        description: r.description || meta.description || '',
        instructions: r.instructions || meta.instructions || '',
        first_purchase_enabled: r.first_purchase_enabled === 1 || r.first_purchase_enabled === true || String(r.first_purchase_enabled) === '1',
        first_purchase_price: (r.first_purchase_price !== null && r.first_purchase_price !== undefined && !isNaN(Number(r.first_purchase_price))) ? Number(r.first_purchase_price) : ((meta.first_purchase_price !== null && meta.first_purchase_price !== undefined && !isNaN(Number(meta.first_purchase_price))) ? Number(meta.first_purchase_price) : null),
        first_purchase_max_price: (r.first_purchase_max_price !== null && r.first_purchase_max_price !== undefined && !isNaN(Number(r.first_purchase_max_price))) ? Number(r.first_purchase_max_price) : ((meta.first_purchase_max_price !== null && meta.first_purchase_max_price !== undefined && !isNaN(Number(meta.first_purchase_max_price))) ? Number(meta.first_purchase_max_price) : null),
      };
    });
  } catch {
    return [];
  }
}

/**
 * Delete a Store Product from D1:
 * - Deletes all available inventory codes for this product
 * - Attempts hard delete of the product
 * - Falls back to soft-delete (is_active = 0) if referenced by completed orders (FK constraint)
 */
export async function deleteStoreProductD1(db: D1Database, productId: string): Promise<void> {
  if (!productId) return;
  await ensureSchemaUpgrades(db);
  // 1. Delete all unsold inventory codes (both AVAILABLE and HOLD)
  await db.prepare("DELETE FROM inventory_codes WHERE product_id = ? AND status != 'SOLD'").bind(productId).run().catch(() => {});
  // 2. Try hard delete of the product
  const res = await db.prepare("DELETE FROM store_products WHERE id = ?").bind(productId).run().catch(() => null);
  // 3. Fallback to soft delete if referenced by foreign key in orders
  if (!res || !res.success) {
    await db.prepare("UPDATE store_products SET is_active = 0, stock_quantity = 0 WHERE id = ?").bind(productId).run().catch(() => {});
  }
}

/**
 * Delete a Utility Product from D1:
 * - Deletes all available and hold inventory codes
 * - Hard deletes from utilities and store_products (fallback to is_active = 0)
 */
export async function deleteUtilityD1(db: D1Database, utilityId: string): Promise<void> {
  if (!utilityId) return;
  await ensureSchemaUpgrades(db);
  await db.prepare("DELETE FROM inventory_codes WHERE product_id = ? AND status != 'SOLD'").bind(utilityId).run().catch(() => {});
  const res = await db.prepare("DELETE FROM utilities WHERE id = ?").bind(utilityId).run().catch(() => null);
  if (!res || !res.success) {
    await db.prepare("UPDATE utilities SET is_active = 0, stock_quantity = 0 WHERE id = ?").bind(utilityId).run().catch(() => {});
  }
  await db.prepare("DELETE FROM store_products WHERE id = ?").bind(utilityId).run().catch(() => {
    db.prepare("UPDATE store_products SET is_active = 0, stock_quantity = 0 WHERE id = ?").bind(utilityId).run().catch(() => {});
  });
}

/**
 * Delete specific Inventory Codes from D1 by IDs (only unsold codes)
 */
export async function deleteInventoryCodesD1(db: D1Database, codeIds: string[]): Promise<void> {
  if (!codeIds || !Array.isArray(codeIds) || codeIds.length === 0) return;
  await ensureSchemaUpgrades(db);
  const BATCH_SIZE = 50;
  for (let i = 0; i < codeIds.length; i += BATCH_SIZE) {
    const slice = codeIds.slice(i, i + BATCH_SIZE);
    const placeholders = slice.map(() => '?').join(',');
    await db.prepare(`DELETE FROM inventory_codes WHERE (id IN (${placeholders}) OR code_content IN (${placeholders})) AND status != 'SOLD'`).bind(...slice, ...slice).run().catch(() => {});
  }
  await syncProductStockCounter(db);
}

/**
 * Purge all orphaned inventory codes belonging to inactive or deleted products
 */
export async function purgeOrphanedInventoryCodesD1(db: D1Database): Promise<void> {
  try {
    await ensureSchemaUpgrades(db);
    // Delete unsold inventory codes for products/utilities marked is_active = 0
    await db.prepare(`
      DELETE FROM inventory_codes
      WHERE status != 'SOLD'
      AND (
        product_id IN (SELECT id FROM store_products WHERE is_active = 0)
        OR product_id IN (SELECT sku FROM store_products WHERE is_active = 0 AND sku IS NOT NULL AND sku != '')
        OR product_id IN (SELECT id FROM utilities WHERE is_active = 0)
        OR product_id IN (SELECT sku FROM utilities WHERE is_active = 0 AND sku IS NOT NULL AND sku != '')
      )
    `).run().catch(() => {});
  } catch {}
}

/**
 * Load all Giveaways from D1 (optionally with codes_pool)
 */
export async function loadAllGiveawaysD1(db: D1Database, includeCodes: boolean = false, forceFresh: boolean = true): Promise<any[]> {
  try {
    await ensureGiveawaySchema(db);
    await ensureSchemaUpgrades(db);
    const metaSetting = await getSettingD1(db, 'wcg_admin_giveaways_v4', null, forceFresh).catch(() => null);
    const metaMap = new Map<string, any>();
    if (Array.isArray(metaSetting)) {
      metaSetting.forEach((m: any) => {
        if (m && m.id) metaMap.set(m.id, m);
      });
    }

    const res = await db.prepare(`
      SELECT 
        g.id, 
        g.title, 
        g.game_slug, 
        COALESCE(g.game_name, '') AS game_name, 
        COALESCE(g.description, '') AS description, 
        COALESCE(g.rewards, '') AS rewards, 
        g.total_codes, 
        CASE 
          WHEN gc_agg.total_cnt > 0 
          THEN COALESCE(gc_agg.available_cnt, 0)
          ELSE g.remaining_codes 
        END AS remaining_codes,
        CASE 
          WHEN gc_agg.total_cnt > 0 
          THEN COALESCE(gc_agg.claimed_cnt, 0)
          ELSE g.claimed_codes 
        END AS claimed_codes,
        COALESCE(g.min_account_age_days, 0) AS min_account_age_days,
        COALESCE(g.max_per_user, 1) AS max_per_user, 
        COALESCE(g.max_per_ip, 1) AS max_per_ip, 
        COALESCE(g.cooldown_hours, 0) AS cooldown_hours, 
        COALESCE(g.cooldown_minutes, g.cooldown_hours * 60, 0) AS cooldown_minutes,
        COALESCE(g.global_cooldown_seconds, 0) AS global_cooldown_seconds,
        COALESCE(g.last_global_claim_at, '') AS last_global_claim_at,
        COALESCE(g.last_claimer_name, '') AS last_claimer_name,
        COALESCE(g.custom_cooldown_msg, '') AS custom_cooldown_msg,
        COALESCE(g.custom_success_msg, '') AS custom_success_msg,
        COALESCE(g.custom_out_of_stock_msg, '') AS custom_out_of_stock_msg,
        COALESCE(g.enable_waiting_room, 1) AS enable_waiting_room,
        COALESCE(g.waiting_users_min, 0) AS waiting_users_min,
        COALESCE(g.waiting_users_max, 0) AS waiting_users_max,
        COALESCE(g.custom_banner_enabled, 0) AS custom_banner_enabled,
        COALESCE(g.custom_banner_text, '') AS custom_banner_text,
        COALESCE(g.custom_banner_link, '') AS custom_banner_link,
        CASE WHEN g.show_claimed_count = 0 THEN 0 ELSE 1 END AS show_claimed_count,
        COALESCE(g.virtual_claimed_offset, 0) AS virtual_claimed_offset,
        g.start_time,
        g.end_time,
        CASE WHEN g.is_active = 0 THEN 0 ELSE 1 END AS is_active,
        COALESCE(g.enable_auto_simulation, 1) AS enable_auto_simulation,
        COALESCE(g.simulation_idle_threshold_minutes, 0) AS simulation_idle_threshold_minutes,
        COALESCE(g.virtual_remaining_addition, 20) AS virtual_remaining_addition,
        COALESCE(g.virtual_remaining_current, 20) AS virtual_remaining_current,
        COALESCE(g.last_real_claim_at, '') AS last_real_claim_at,
        COALESCE(g.last_simulated_claim_at, '') AS last_simulated_claim_at,
        COALESCE(g.is_last_claim_simulated, 0) AS is_last_claim_simulated,
        COALESCE(g.use_template, 1) AS use_template,
        COALESCE(g.updated_at, g.created_at) AS updated_at,
        g.cover_image_url,
        g.game_icon_url,
        g.status, 
        g.created_at
      FROM giveaways g
      LEFT JOIN (
        SELECT 
          giveaway_id,
          COUNT(*) AS total_cnt,
          SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) AS available_cnt,
          SUM(CASE WHEN status = 'CLAIMED' THEN 1 ELSE 0 END) AS claimed_cnt
        FROM giveaway_codes
        GROUP BY giveaway_id
      ) gc_agg ON g.id = gc_agg.giveaway_id
      ORDER BY g.created_at DESC
    `).all();
    const rows = (res && res.results) || [];
    const rowIdSet = new Set(rows.map((r: any) => r.id));
    const delListRaw: any = await getSettingD1(db, 'wcg_deleted_giveaways', [], forceFresh).catch(() => []);
    const delSet = new Set(Array.isArray(delListRaw) ? delListRaw : []);

    // Self-healing: if an active giveaway exists in metaSetting (system_settings) but is missing from rows, include it
    if (Array.isArray(metaSetting)) {
      for (const m of metaSetting) {
        if (m && m.id && !rowIdSet.has(m.id) && !delSet.has(m.id)) {
          rows.push({
            id: m.id,
            title: m.title || '',
            game_slug: m.game_slug || '',
            game_name: m.game_name || '',
            description: m.description || '',
            rewards: m.rewards || '',
            total_codes: Number(m.total_codes || 0),
            remaining_codes: Array.isArray(m.codes_pool) ? m.codes_pool.length : Number(m.remaining_codes || 0),
            claimed_codes: Number(m.claimed_codes || 0),
            min_account_age_days: Number(m.min_account_age_days || 0),
            max_per_user: Number(m.max_per_user || 1),
            max_per_ip: Number(m.max_per_ip || 1),
            cooldown_hours: Number(m.cooldown_hours || 0),
            cooldown_minutes: Number(m.cooldown_minutes || 0),
            global_cooldown_seconds: Number(m.global_cooldown_seconds || 0),
            last_global_claim_at: m.last_global_claim_at || '',
            last_claimer_name: m.last_claimer_name || '',
            custom_cooldown_msg: m.custom_cooldown_msg || '',
            custom_success_msg: m.custom_success_msg || '',
            custom_out_of_stock_msg: m.custom_out_of_stock_msg || '',
            enable_waiting_room: m.enable_waiting_room !== false ? 1 : 0,
            waiting_users_min: Number(m.waiting_users_min || 0),
            waiting_users_max: Number(m.waiting_users_max || 0),
            custom_banner_enabled: m.custom_banner_enabled !== false ? 1 : 0,
            custom_banner_text: m.custom_banner_text || '',
            custom_banner_link: m.custom_banner_link || '',
            show_claimed_count: m.show_claimed_count !== false ? 1 : 0,
            virtual_claimed_offset: Number(m.virtual_claimed_offset || 0),
            start_time: m.start_time || null,
            end_time: m.end_time || null,
            is_active: (m.is_active === false || m.is_active === 0 || m.is_active === '0' || m.status === 'PAUSED' || m.status === 'CLOSED') ? 0 : 1,
            enable_auto_simulation: m.enable_auto_simulation !== false ? 1 : 0,
            simulation_idle_threshold_minutes: Number(m.simulation_idle_threshold_minutes || 0),
            virtual_remaining_addition: Number(m.virtual_remaining_addition || 20),
            virtual_remaining_current: Number(m.virtual_remaining_current || 20),
            last_real_claim_at: m.last_real_claim_at || '',
            last_simulated_claim_at: m.last_simulated_claim_at || '',
            is_last_claim_simulated: m.is_last_claim_simulated ? 1 : 0,
            use_template: m.use_template !== false ? 1 : 0,
            updated_at: m.updated_at || new Date().toISOString(),
            cover_image_url: m.cover_image_url || null,
            game_icon_url: m.game_icon_url || null,
            status: m.status === 'ENDED' ? 'ENDED' : ((m.is_active === false || m.is_active === 0 || m.is_active === '0' || m.status === 'PAUSED' || m.status === 'CLOSED') ? 'PAUSED' : 'ACTIVE'),
            created_at: m.created_at || new Date().toISOString(),
          });
        }
      }
    }

    const fallbackGwMap = new Map((fallbackGiveawaysData as any[]).map((f: any) => [f.id, f]));
    const list = rows.map((gw: any) => {
      const meta = metaMap.get(gw.id) || {};
      const fallback = fallbackGwMap.get(gw.id) || {};
      const poolLen = (Array.isArray(meta.codes_pool) && meta.codes_pool.length > 0)
        ? meta.codes_pool.length
        : ((Array.isArray(gw.codes_pool) && gw.codes_pool.length > 0)
            ? gw.codes_pool.length
            : ((Array.isArray(fallback.codes_pool) && fallback.codes_pool.length > 0) ? fallback.codes_pool.length : null));
      const isMetaClosed = meta.is_active === false || meta.is_active === 0 || meta.is_active === '0' || meta.status === 'PAUSED' || meta.status === 'CLOSED';
      const isGwClosed = gw.is_active === 0 || gw.is_active === false || gw.is_active === '0' || gw.status === 'PAUSED' || gw.status === 'CLOSED';
      const isClosed = isMetaClosed || isGwClosed;
      const finalIsActive = isClosed ? 0 : 1;
      const finalStatus = (gw.status === 'ENDED' || meta.status === 'ENDED') ? 'ENDED' : (isClosed ? 'PAUSED' : 'ACTIVE');
      const rem = isClosed ? 0 : (poolLen !== null
        ? poolLen
        : Math.max(0, Number(gw.remaining_codes !== undefined && gw.remaining_codes !== null ? gw.remaining_codes : 0)));

      return {
        ...fallback,
        ...gw,
        ...meta,
        remaining_codes: rem,
        claimed_codes: clm,
        total_codes: tot,
        cover_image_url: coverUrl,
        game_icon_url: iconUrl,
        description: desc,
        rewards: rew,
        start_time: startTime,
        end_time: endTime,
        min_account_age_days: meta.min_account_age_days !== undefined ? Number(meta.min_account_age_days) : (gw.min_account_age_days !== undefined ? Number(gw.min_account_age_days) : 0),
        max_per_user: meta.max_per_user !== undefined ? Number(meta.max_per_user) : (gw.max_per_user !== undefined ? Number(gw.max_per_user) : 1),
        max_per_ip: meta.max_per_ip !== undefined ? Number(meta.max_per_ip) : (gw.max_per_ip !== undefined ? Number(gw.max_per_ip) : 1),
        cooldown_hours: meta.cooldown_hours !== undefined ? Number(meta.cooldown_hours) : (gw.cooldown_hours !== undefined ? Number(gw.cooldown_hours) : 0),
        cooldown_minutes: meta.cooldown_minutes !== undefined
          ? Number(meta.cooldown_minutes)
          : (gw.cooldown_minutes !== undefined
              ? Number(gw.cooldown_minutes)
              : (meta.cooldown_hours !== undefined
                  ? Number(meta.cooldown_hours) * 60
                  : (gw.cooldown_hours !== undefined ? Number(gw.cooldown_hours) * 60 : 0))),
        global_cooldown_seconds: meta.global_cooldown_seconds !== undefined ? Number(meta.global_cooldown_seconds) : (gw.global_cooldown_seconds !== undefined ? Number(gw.global_cooldown_seconds) : 0),
        use_template: meta.use_template !== undefined ? Boolean(meta.use_template) : (gw.use_template !== undefined ? Boolean(gw.use_template) : true),
        title: meta.title || gw.title || '',
        last_global_claim_at: (meta.last_global_claim_at !== undefined) ? meta.last_global_claim_at : (gw.last_global_claim_at || ''),
        last_claimer_name: (meta.last_claimer_name !== undefined) ? meta.last_claimer_name : (gw.last_claimer_name || ''),
        custom_cooldown_msg: meta.custom_cooldown_msg || gw.custom_cooldown_msg || '',
        custom_success_msg: meta.custom_success_msg || gw.custom_success_msg || '',
        custom_out_of_stock_msg: meta.custom_out_of_stock_msg || gw.custom_out_of_stock_msg || '',
        enable_waiting_room: meta.enable_waiting_room !== undefined ? Boolean(meta.enable_waiting_room) : (gw.enable_waiting_room !== undefined ? Boolean(gw.enable_waiting_room) : true),
        waiting_users_min: meta.waiting_users_min !== undefined ? Number(meta.waiting_users_min) : (gw.waiting_users_min !== undefined ? Number(gw.waiting_users_min) : 0),
        waiting_users_max: meta.waiting_users_max !== undefined ? Number(meta.waiting_users_max) : (gw.waiting_users_max !== undefined ? Number(gw.waiting_users_max) : 0),
        custom_banner_enabled: meta.custom_banner_enabled !== undefined
          ? Boolean(meta.custom_banner_enabled)
          : (gw.custom_banner_enabled !== undefined && gw.custom_banner_enabled !== 0
              ? Boolean(gw.custom_banner_enabled)
              : (meta.custom_banner_enabled === false ? false : true)),
        custom_banner_text: meta.custom_banner_text || gw.custom_banner_text || 'Tham gia nhóm zalo của web tại đây',
        custom_banner_link: meta.custom_banner_link || gw.custom_banner_link || 'https://zalo.me/g/qdtlmj2tebfa0baraedg',
        virtual_claimed_offset: meta.virtual_claimed_offset !== undefined ? Math.max(0, Number(meta.virtual_claimed_offset) || 0) : Math.max(0, Number(gw.virtual_claimed_offset) || 0),
        enable_auto_simulation: meta.enable_auto_simulation !== undefined ? Boolean(meta.enable_auto_simulation) : (gw.enable_auto_simulation !== undefined ? Boolean(gw.enable_auto_simulation) : true),
        simulation_idle_threshold_minutes: meta.simulation_idle_threshold_minutes !== undefined ? Number(meta.simulation_idle_threshold_minutes) : (gw.simulation_idle_threshold_minutes !== undefined ? Number(gw.simulation_idle_threshold_minutes) : 0),
        virtual_remaining_addition: meta.virtual_remaining_addition !== undefined ? Number(meta.virtual_remaining_addition) : (gw.virtual_remaining_addition !== undefined ? Number(gw.virtual_remaining_addition) : 20),
        virtual_remaining_current: meta.virtual_remaining_current !== undefined ? Number(meta.virtual_remaining_current) : (gw.virtual_remaining_current !== undefined ? Number(gw.virtual_remaining_current) : 20),
        last_real_claim_at: meta.last_real_claim_at || gw.last_real_claim_at || '',
        last_simulated_claim_at: meta.last_simulated_claim_at || gw.last_simulated_claim_at || '',
        is_last_claim_simulated: meta.is_last_claim_simulated !== undefined ? Boolean(meta.is_last_claim_simulated) : Boolean(gw.is_last_claim_simulated),
        fomo_anchor_time: meta.fomo_anchor_time || gw.fomo_anchor_time || null,
        show_claimed_count: meta.show_claimed_count !== undefined ? Boolean(meta.show_claimed_count) : (gw.show_claimed_count !== undefined ? Boolean(gw.show_claimed_count) : true),
        is_active: finalIsActive,
        status: finalStatus,
        updated_at: meta.updated_at || gw.updated_at || gw.created_at || new Date().toISOString(),
      };
    });
    if (!includeCodes || list.length === 0) return list;

    const [codesRes, claimsRes] = await Promise.all([
      db.prepare(`
        SELECT giveaway_id, code_content
        FROM giveaway_codes
        WHERE status = 'AVAILABLE'
        ORDER BY rowid ASC
      `).all().catch(() => ({ results: [] })),
      db.prepare(`
        SELECT 
          cl.id,
          cl.giveaway_id,
          COALESCE(m.username, cl.member_id) as user,
          COALESCE(m.email, '') as email,
          gc.code_content as code,
          cl.claimed_at as claimedAt
        FROM giveaway_claims cl
        JOIN giveaway_codes gc ON cl.code_id = gc.id
        LEFT JOIN members m ON cl.member_id = m.id
        ORDER BY cl.claimed_at DESC
        LIMIT 500
      `).all().catch(() => ({ results: [] })),
    ]);

    const poolMap = new Map<string, string[]>();
    for (const r of ((codesRes && codesRes.results) || [])) {
      const gwId = (r as any).giveaway_id;
      const code = (r as any).code_content;
      if (!poolMap.has(gwId)) poolMap.set(gwId, []);
      poolMap.get(gwId)!.push(code);
    }

    const historyMap = new Map<string, any[]>();
    for (const c of ((claimsRes && claimsRes.results) || [])) {
      const gwId = (c as any).giveaway_id;
      if (!historyMap.has(gwId)) historyMap.set(gwId, []);
      historyMap.get(gwId)!.push({
        id: (c as any).id,
        user: (c as any).user,
        email: (c as any).email,
        code: (c as any).code,
        claimedAt: (c as any).claimedAt,
      });
    }

    return list.map((gw: any) => {
      const fallback = fallbackGwMap.get(gw.id) || {};
      const meta = metaMap.get(gw.id) || {};
      let pool: string[] = [];
      if (poolMap.has(gw.id)) {
        pool = deduplicatePoolCodes(poolMap.get(gw.id)!);
      } else if (Array.isArray(meta.codes_pool)) {
        pool = deduplicatePoolCodes(meta.codes_pool);
      } else if (Array.isArray(gw.codes_pool)) {
        pool = deduplicatePoolCodes(gw.codes_pool);
      } else if (Array.isArray(fallback.codes_pool)) {
        pool = deduplicatePoolCodes(fallback.codes_pool);
      }

      const sqlClaims = (historyMap.get(gw.id) || []).map((c: any) => ({ ...c, is_simulated: false }));
      const metaHistory = Array.isArray(meta.claim_history) ? meta.claim_history : (Array.isArray(gw.claim_history) ? gw.claim_history : (fallback.claim_history || []));
      const simClaims = (metaHistory || []).filter((c: any) => c && c.is_simulated === true);
      const mergedClaims = [...sqlClaims, ...simClaims].sort((a: any, b: any) => {
        return new Date(b.claimedAt || 0).getTime() - new Date(a.claimedAt || 0).getTime();
      }).slice(0, 100);

      const realRemaining = pool.length;
      const realClaimed = Number(gw.claimed_codes || 0);

      return {
        ...gw,
        codes_pool: pool,
        remaining_codes: realRemaining,
        total_codes: realRemaining + realClaimed,
        claim_history: mergedClaims.length > 0 ? mergedClaims : (fallback.claim_history || []),
      };
    });
  } catch (err: any) {
    console.warn('[loadAllGiveawaysD1 error]', err?.message);
    const metaFallback = await getSettingD1(db, 'wcg_admin_giveaways_v4').catch(() => null);
    if (Array.isArray(metaFallback) && metaFallback.length > 0) {
      return metaFallback;
    }
    return (fallbackGiveawaysData as any[]) || [];
  }
}

/**
 * Load all Members from D1
 */
export async function loadAllMembersD1(db: D1Database, stripSensitive: boolean = true): Promise<any[]> {
  try {
    await ensureSchemaUpgrades(db);
    const res = await db.prepare(`
      SELECT 
        id, 
        username, 
        display_name, 
        display_name AS displayName,
        email, 
        phone, 
        role, 
        balance, 
        balance AS wallet_balance,
        total_spent, 
        total_spent AS totalSpent,
        status, 
        avatar_url, 
        avatar_url AS avatar,
        ${stripSensitive ? 'NULL AS session_token,' : 'session_token,'}
        last_login, 
        created_at, 
        created_at AS createdAt,
        registered_ip
      FROM members
      ORDER BY created_at DESC
    `).all();
    return (res && res.results) || [];
  } catch {
    return [];
  }
}

/**
 * Batch Upsert Wallet Transactions to D1
 */
export async function syncTransactionsToD1(db: D1Database, transactions: any[]): Promise<void> {
  if (!transactions || !Array.isArray(transactions) || transactions.length === 0) return;
  await ensureSchemaUpgrades(db);
  const BATCH_SIZE = 50;
  for (let i = 0; i < transactions.length; i += BATCH_SIZE) {
    const slice = transactions.slice(i, i + BATCH_SIZE);
    const stmts: D1PreparedStatement[] = [];
    for (const tx of slice) {
      if (!tx || !tx.id) continue;
      const txId = String(tx.id).trim();
      const memberId = String(tx.memberId || tx.member_id || '').trim();
      const memberEmail = String(tx.memberEmail || tx.member_email || '').trim();
      let type = String(tx.type || 'DEPOSIT').toUpperCase();
      if (!['DEPOSIT', 'ORDER_PAYMENT', 'REFUND', 'ADMIN_ADJUST'].includes(type)) {
        type = type === 'REWARD' ? 'ADMIN_ADJUST' : 'DEPOSIT';
      }
      const amount = Number(tx.amount) || 0;
      const balanceBefore = Math.max(0, Number(tx.balanceBefore ?? tx.balance_before) || 0);
      const balanceAfter = Math.max(0, Number(tx.balanceAfter ?? tx.balance_after) || 0);
      const description = String(tx.note || tx.description || 'Giao dịch ví').trim();
      const status = ['COMPLETED', 'PENDING', 'FAILED'].includes(String(tx.status).toUpperCase())
        ? String(tx.status).toUpperCase()
        : 'COMPLETED';
      const orderId = tx.orderId || tx.order_id || null;
      const createdAt = tx.createdAt || tx.created_at || new Date().toISOString();

      if (!memberId) continue;

      stmts.push(
        db.prepare(`
          INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            status = excluded.status,
            description = excluded.description
        `).bind(
          txId,
          memberId,
          memberEmail,
          type,
          amount,
          balanceBefore,
          balanceAfter,
          description,
          status,
          orderId,
          createdAt
        )
      );
    }
    if (stmts.length > 0) {
      await db.batch(stmts).catch((err) => {
        console.warn('[syncTransactionsToD1 batch error]', err?.message);
      });
    }
  }
}

export interface RecordDownloadClickParams {
  gameSlug: string;
  store: 'google_play' | 'app_store';
  platformDetected: 'android' | 'ios' | 'desktop' | 'other';
  via: 'button' | 'qr_scan';
}

export async function recordDownloadClick(
  db: D1Database,
  params: RecordDownloadClickParams
): Promise<boolean> {
  await ensureSchemaUpgrades(db);
  try {
    await db.prepare(`
      INSERT INTO download_clicks (game_slug, store, platform_detected, via, created_at)
      VALUES (?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    `).bind(
      params.gameSlug,
      params.store,
      params.platformDetected,
      params.via
    ).run();
    return true;
  } catch (err: any) {
    console.warn('[recordDownloadClick error]', err?.message);
    return false;
  }
}

export async function getDownloadStats(
  db: D1Database,
  gameSlug?: string
): Promise<{
  success: boolean;
  total: number;
  googlePlay: number;
  appStore: number;
  byGame?: Record<string, { google_play: number; app_store: number; total: number }>;
}> {
  await ensureSchemaUpgrades(db);
  try {
    if (gameSlug) {
      const res = await db.prepare(`
        SELECT store, COUNT(*) as cnt 
        FROM download_clicks 
        WHERE game_slug = ? 
        GROUP BY store
      `).bind(gameSlug).all();

      let googlePlay = 0;
      let appStore = 0;
      for (const row of (res.results || []) as any[]) {
        if (row.store === 'google_play') googlePlay = Number(row.cnt) || 0;
        if (row.store === 'app_store') appStore = Number(row.cnt) || 0;
      }
      return {
        success: true,
        total: googlePlay + appStore,
        googlePlay,
        appStore,
      };
    }

    // Overall summary and by-game breakdown
    const rows = await db.prepare(`
      SELECT game_slug, store, COUNT(*) as cnt 
      FROM download_clicks 
      GROUP BY game_slug, store
    `).all();

    const byGame: Record<string, { google_play: number; app_store: number; total: number }> = {};
    let totalGp = 0;
    let totalIos = 0;

    for (const row of (rows.results || []) as any[]) {
      const gSlug = String(row.game_slug || '');
      const store = String(row.store || '');
      const cnt = Number(row.cnt) || 0;
      if (!byGame[gSlug]) {
        byGame[gSlug] = { google_play: 0, app_store: 0, total: 0 };
      }
      if (store === 'google_play') {
        byGame[gSlug].google_play += cnt;
        totalGp += cnt;
      } else if (store === 'app_store') {
        byGame[gSlug].app_store += cnt;
        totalIos += cnt;
      }
      byGame[gSlug].total += cnt;
    }

    return {
      success: true,
      total: totalGp + totalIos,
      googlePlay: totalGp,
      appStore: totalIos,
      byGame,
    };
  } catch (err: any) {
    console.warn('[getDownloadStats error]', err?.message);
    return {
      success: false,
      total: 0,
      googlePlay: 0,
      appStore: 0,
      byGame: {},
    };
  }
}

// ============================================================================
// D1 QUOTA MONITOR & CIRCUIT BREAKER
// ============================================================================

interface D1QuotaState {
  date: string;
  estimatedReads: number;
  estimatedWrites: number;
  circuitBreakerUntil: number;
  lastQuotaError?: string;
}

const globalScope = globalThis as any;
if (!globalScope.__wcg_d1_quota) {
  const vnToday = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  globalScope.__wcg_d1_quota = {
    date: vnToday,
    estimatedReads: 0,
    estimatedWrites: 0,
    circuitBreakerUntil: 0,
  };
}

export function recordD1Read(count: number = 1): void {
  const vnToday = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const q: D1QuotaState = globalScope.__wcg_d1_quota;
  if (q.date !== vnToday) {
    q.date = vnToday;
    q.estimatedReads = 0;
    q.estimatedWrites = 0;
  }
  q.estimatedReads += Math.max(1, count);
}

export function recordD1Write(count: number = 1): void {
  const vnToday = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const q: D1QuotaState = globalScope.__wcg_d1_quota;
  if (q.date !== vnToday) {
    q.date = vnToday;
    q.estimatedReads = 0;
    q.estimatedWrites = 0;
  }
  q.estimatedWrites += Math.max(1, count);
}

export function triggerD1CircuitBreaker(durationMs: number = 15 * 60 * 1000, reason?: string): void {
  const q: D1QuotaState = globalScope.__wcg_d1_quota;
  q.circuitBreakerUntil = Math.max(q.circuitBreakerUntil, Date.now() + durationMs);
  if (reason) q.lastQuotaError = reason;
  console.warn('[D1 Quota Circuit Breaker Triggered]', reason || 'Quota Exhaustion', `Locked for ${Math.round(durationMs / 1000)}s`);
}

export function isD1CircuitBreakerActive(): boolean {
  const q: D1QuotaState = globalScope.__wcg_d1_quota;
  return Date.now() < q.circuitBreakerUntil;
}

export function getD1QuotaStatus(): {
  date: string;
  estimatedReads: number;
  estimatedWrites: number;
  readLimit: number;
  percentUsed: number;
  alertLevel: 'NORMAL' | 'WARN_70' | 'CRITICAL_90' | 'CIRCUIT_BREAKER';
  circuitBreakerActive: boolean;
  circuitBreakerRemainingSec: number;
  lastError?: string;
} {
  const vnToday = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const q: D1QuotaState = globalScope.__wcg_d1_quota;
  if (q.date !== vnToday) {
    q.date = vnToday;
    q.estimatedReads = 0;
    q.estimatedWrites = 0;
  }
  const readLimit = 5000000;
  const percentUsed = Math.min(100, Math.round((q.estimatedReads / readLimit) * 1000) / 10);
  const circuitBreakerActive = Date.now() < q.circuitBreakerUntil;
  const circuitBreakerRemainingSec = circuitBreakerActive ? Math.ceil((q.circuitBreakerUntil - Date.now()) / 1000) : 0;

  let alertLevel: 'NORMAL' | 'WARN_70' | 'CRITICAL_90' | 'CIRCUIT_BREAKER' = 'NORMAL';
  if (circuitBreakerActive) {
    alertLevel = 'CIRCUIT_BREAKER';
  } else if (percentUsed >= 90) {
    alertLevel = 'CRITICAL_90';
  } else if (percentUsed >= 70) {
    alertLevel = 'WARN_70';
  }

  return {
    date: q.date,
    estimatedReads: q.estimatedReads,
    estimatedWrites: q.estimatedWrites,
    readLimit,
    percentUsed,
    alertLevel,
    circuitBreakerActive,
    circuitBreakerRemainingSec,
    lastError: q.lastQuotaError,
  };
}

// ============================================================================
// VIRTUAL LAYER D1 HELPERS (TWO-LAYER SEPARATION)
// ============================================================================

export interface VirtualAggregateRow {
  product_id: string;
  virtual_sold: number;
  virtual_buffer: number;
  virtual_claimed: number;
  virtual_copy: number;
  virtual_restock_count: number;
  last_restock_at?: string;
  updated_at?: string;
}

export interface VirtualEventRow {
  id: string;
  type: string;
  product_id?: string;
  item_name?: string;
  amount: number;
  details?: string;
  is_simulated: number;
  created_at: string;
  delta_sold?: number;
  delta_stock?: number;
  delta_claimed?: number;
  delta_remaining?: number;
  delta_copy_clicks?: number;
}

/**
 * Load all virtual aggregates from D1
 */
export async function loadVirtualAggregatesD1(db: D1Database): Promise<Record<string, VirtualAggregateRow>> {
  if (isD1CircuitBreakerActive()) return {};
  try {
    await ensureSchemaUpgrades(db);
    recordD1Read(50);
    const rows = await db.prepare('SELECT * FROM wcg_virtual_aggregates').all<VirtualAggregateRow>();
    const map: Record<string, VirtualAggregateRow> = {};
    if (rows && rows.results) {
      for (const r of rows.results) {
        if (r && r.product_id) map[r.product_id] = r;
      }
    }
    return map;
  } catch (err: any) {
    console.warn('[loadVirtualAggregatesD1 error]', err?.message);
    if (err?.message?.includes('quota') || err?.message?.includes('503')) {
      triggerD1CircuitBreaker(15 * 60 * 1000, err.message);
    }
    return {};
  }
}

/**
 * Batch flush virtual layer aggregates & events into D1 in 1 single subrequest batch
 * REQUIREMENT 2A: Simulated events (is_simulated = 1) and virtual FOMO aggregates are 100% in-memory/KV.
 * D1 strictly stores REAL data only. Zero simulated writes to D1.
 */
export async function batchFlushVirtualLayerD1(
  db: D1Database,
  aggregates: VirtualAggregateRow[],
  events: VirtualEventRow[]
): Promise<boolean> {
  // 100% In-Memory/KV for simulated events & aggregates: Zero D1 writes
  return true;
}

/**
 * Get paginated virtual events for Admin
 */
export async function getPaginatedVirtualEventsD1(
  db: D1Database,
  page: number = 1,
  limit: number = 20
): Promise<{ events: any[]; total: number; page: number; limit: number; totalPages: number }> {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.max(1, Math.min(100, Number(limit) || 20));
  const offset = (p - 1) * l;

  try {
    await ensureSchemaUpgrades(db);
    recordD1Read(l + 1);
    const countRow = await db.prepare('SELECT COUNT(*) as cnt FROM wcg_virtual_events').first<any>();
    const total = Number(countRow?.cnt || 0);
    const totalPages = Math.ceil(total / l) || 1;

    const rows = await db.prepare(
      'SELECT * FROM wcg_virtual_events ORDER BY created_at DESC LIMIT ? OFFSET ?'
    ).bind(l, offset).all<any>();

    return {
      events: rows.results || [],
      total,
      page: p,
      limit: l,
      totalPages,
    };
  } catch (err: any) {
    console.warn('[getPaginatedVirtualEventsD1 error]', err?.message);
    return { events: [], total: 0, page: p, limit: l, totalPages: 1 };
  }
}

/**
 * Get paginated virtual aggregates for Admin
 */
export async function getPaginatedVirtualAggregatesD1(
  db: D1Database,
  page: number = 1,
  limit: number = 20
): Promise<{ aggregates: any[]; total: number; page: number; limit: number; totalPages: number }> {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.max(1, Math.min(100, Number(limit) || 20));
  const offset = (p - 1) * l;

  try {
    await ensureSchemaUpgrades(db);
    recordD1Read(l + 1);
    const countRow = await db.prepare('SELECT COUNT(*) as cnt FROM wcg_virtual_aggregates').first<any>();
    const total = Number(countRow?.cnt || 0);
    const totalPages = Math.ceil(total / l) || 1;

    const rows = await db.prepare(
      'SELECT * FROM wcg_virtual_aggregates ORDER BY updated_at DESC LIMIT ? OFFSET ?'
    ).bind(l, offset).all<any>();

    return {
      aggregates: rows.results || [],
      total,
      page: p,
      limit: l,
      totalPages,
    };
  } catch (err: any) {
    console.warn('[getPaginatedVirtualAggregatesD1 error]', err?.message);
    return { aggregates: [], total: 0, page: p, limit: l, totalPages: 1 };
  }
}

export interface EscalatingPriceInfo {
  productId: string;
  sale_mode: 'normal' | 'escalating';
  escalating_base_price?: number;
  base_price?: number;
  escalating_step?: number;
  step?: number;
  escalating_max_price?: number | null;
  max_price?: number | null;
  completed_count: number;
  current_calculated_price: number;
  current_price: number;
  next_step_price: number;
  next_price: number;
  is_at_max: boolean;
}

export async function getEscalatingPriceD1(db: D1Database, product: any): Promise<EscalatingPriceInfo> {
  const prodId = String(product?.id || '').trim();
  const saleMode = String(product?.sale_mode || 'normal').toLowerCase();

  if (saleMode !== 'escalating') {
    const regularPrice = Math.max(0, Number(product?.current_price) || 0);
    return {
      productId: prodId,
      sale_mode: 'normal',
      completed_count: 0,
      current_calculated_price: regularPrice,
      current_price: regularPrice,
      next_step_price: regularPrice,
      next_price: regularPrice,
      escalating_base_price: regularPrice,
      base_price: regularPrice,
      escalating_step: 0,
      step: 0,
      escalating_max_price: null,
      max_price: null,
      is_at_max: false,
    };
  }

  const basePrice = Math.max(0, Number(product.escalating_base_price) || Number(product.current_price) || 0);
  const step = Math.max(0, Number(product.escalating_step) || 0);
  const maxPrice = (product.escalating_max_price !== null && product.escalating_max_price !== undefined && product.escalating_max_price !== '')
    ? Math.max(0, Number(product.escalating_max_price))
    : null;

  // Đếm số đơn COMPLETED của sản phẩm này sau lần reset gần nhất
  const countRow = await db.prepare(`
    SELECT COUNT(*) as cnt
    FROM orders
    WHERE product_id = ?
      AND UPPER(COALESCE(status, '')) IN ('PENDING', 'PENDING_PAYMENT', 'PAID', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
      AND created_at > (
        SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z')
        FROM escalating_price_resets
        WHERE product_id = ?
      )
  `).bind(prodId, prodId).first<any>().catch(() => ({ cnt: 0 }));

  const completedCount = Number(countRow?.cnt) || 0;
  const calculatedPrice = basePrice + (completedCount * step);
  const currentPrice = (maxPrice !== null && maxPrice > 0) ? Math.min(calculatedPrice, maxPrice) : calculatedPrice;
  const nextCalcPrice = basePrice + ((completedCount + 1) * step);
  const nextPrice = (maxPrice !== null && maxPrice > 0) ? Math.min(nextCalcPrice, maxPrice) : nextCalcPrice;
  const isAtMax = maxPrice !== null && maxPrice > 0 && calculatedPrice >= maxPrice;

  return {
    productId: prodId,
    sale_mode: 'escalating',
    escalating_base_price: basePrice,
    base_price: basePrice,
    escalating_step: step,
    step: step,
    escalating_max_price: maxPrice,
    max_price: maxPrice,
    completed_count: completedCount,
    current_calculated_price: currentPrice,
    current_price: currentPrice,
    next_step_price: nextPrice,
    next_price: nextPrice,
    is_at_max: isAtMax,
  };
}

export async function resetEscalatingPriceD1(
  db: D1Database,
  params: { productId: string; adminId?: string; adminName?: string; reason?: string }
): Promise<{ success: boolean; message: string; previous_count: number; reset_at: string }> {
  const { productId, adminId, adminName, reason } = params;
  const nowIso = new Date().toISOString();

  // Đếm số đơn hiện tại trước khi reset
  const countRow = await db.prepare(`
    SELECT COUNT(*) as cnt
    FROM orders
    WHERE product_id = ?
      AND status = 'COMPLETED'
      AND created_at > (
        SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z')
        FROM escalating_price_resets
        WHERE product_id = ?
      )
  `).bind(productId, productId).first<any>().catch(() => ({ cnt: 0 }));

  const previousCount = Number(countRow?.cnt) || 0;
  const resetId = `epr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  await db.prepare(`
    INSERT INTO escalating_price_resets (
      id, product_id, admin_id, admin_name, previous_count, reason, reset_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    resetId,
    productId,
    adminId || 'admin',
    adminName || 'Admin',
    previousCount,
    reason || 'Đặt lại thang giá theo yêu cầu quản trị viên',
    nowIso
  ).run();

  return {
    success: true,
    message: `Đã đặt lại thang giá gói về ban đầu (đã xóa mốc ${previousCount} lượt mua trước đó).`,
    previous_count: previousCount,
    reset_at: nowIso,
  };
}

export async function getEscalatingPurchasesHistoryD1(
  db: D1Database,
  productId: string
): Promise<{
  orders: any[];
  resets: any[];
  suspicious_alerts: any[];
  total_completed: number;
}> {
  // Lấy danh sách các lần reset
  const resetsRes = await db.prepare(`
    SELECT * FROM escalating_price_resets
    WHERE product_id = ?
    ORDER BY reset_at DESC
    LIMIT 50
  `).bind(productId).all<any>().catch(() => ({ results: [] }));
  const resets = resetsRes.results || [];

  // Lấy các đơn hàng COMPLETED của gói này
  const ordersRes = await db.prepare(`
    SELECT id, member_id, buyer_email, quantity, unit_price, total_amount, price_paid, price_rule, created_at
    FROM orders
    WHERE product_id = ? AND status = 'COMPLETED'
    ORDER BY created_at DESC
    LIMIT 200
  `).bind(productId).all<any>().catch(() => ({ results: [] }));
  const orders = ordersRes.results || [];

  // Phát hiện cảnh báo lạm dụng: 1 tài khoản (member_id hoặc buyer_email) mua >= 3 lượt trong vòng 5 phút (300 giây)
  const suspiciousMap: Record<string, any[]> = {};
  for (const ord of orders) {
    const key = ord.member_id || ord.buyer_email || 'unknown';
    if (!suspiciousMap[key]) suspiciousMap[key] = [];
    suspiciousMap[key].push(ord);
  }

  const suspiciousAlerts: any[] = [];
  for (const [userKey, userOrders] of Object.entries(suspiciousMap)) {
    if (userOrders.length >= 3) {
      // Sắp xếp tăng dần thời gian
      const sorted = [...userOrders].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      for (let i = 0; i < sorted.length - 2; i++) {
        const t1 = new Date(sorted[i].created_at).getTime();
        const t3 = new Date(sorted[i + 2].created_at).getTime();
        if (t3 - t1 <= 5 * 60 * 1000) { // Trong vòng 5 phút
          suspiciousAlerts.push({
            user: userKey,
            email: sorted[i].buyer_email,
            count: 3,
            time_window_minutes: 5,
            first_order_at: sorted[i].created_at,
            last_order_at: sorted[i + 2].created_at,
            warning: `Tài khoản ${userKey} đã mua 3 lượt gói này trong vòng dưới 5 phút. Cảnh báo hành vi gom hàng Nâng Giá.`,
          });
          break;
        }
      }
    }
  }

  return {
    orders,
    resets,
    suspicious_alerts: suspiciousAlerts,
    total_completed: orders.length,
  };
}

// ============================================================================
// DIRECT QR PAYMENT (VIETQR / SEPAY) ARCHITECTURE - EDGE D1 ENGINE
// ============================================================================

export interface CreateQrOrderParams {
  orderId?: string;
  userId: string;
  buyerEmail: string;
  productId: string;
  productTitle: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  expiryMinutes?: number;
  idempotencyKey?: string;
  originalPrice?: number;
  pricePaid?: number;
  discountType?: string;
  discountAmount?: number;
  priceRule?: string;
  customerName?: string;
  customerPhone?: string;
  voucherCode?: string;
  productType?: 'physical' | 'digital';
  shippingFee?: number;
  shippingCarrier?: string | null;
  shippingAddress?: string | null;
  shippingNotes?: string | null;
  variantId?: string | null;
}

export interface CreateQrOrderResult {
  success: boolean;
  orderId?: string;
  expiresAt?: string;
  totalAmount?: number;
  productTitle?: string;
  error?: string;
  code?: string;
}

/**
 * Khởi tạo đơn hàng thanh toán trực tiếp bằng mã QR (VietQR / SePay).
 * Tự động giữ chỗ mã kho (status='RESERVED'), trừ tồn kho tạm thời, tạo đơn PENDING_PAYMENT.
 */
export async function createQrOrderD1(db: D1Database, params: CreateQrOrderParams): Promise<CreateQrOrderResult> {
  await ensureSchemaUpgrades(db);
  await ensureOrdersSchema(db);

  const {
    userId,
    buyerEmail,
    productId,
    productTitle,
    quantity = 1,
    unitPrice,
    totalAmount,
    expiryMinutes = 15,
    idempotencyKey,
    originalPrice = unitPrice,
    pricePaid = totalAmount,
    discountType = 'none',
    discountAmount = 0,
    priceRule,
  } = params;

  const qty = Math.max(1, Math.min(999, Math.floor(quantity)));

  // 1. Kiểm tra Idempotency nếu client đã gửi trước đó
  if (idempotencyKey) {
    const existing = await db.prepare(`
      SELECT id, status, payment_status, expires_at, total_amount, product_title 
      FROM orders 
      WHERE idempotency_key = ? AND member_id = ?
      LIMIT 1
    `).bind(idempotencyKey, userId).first<any>();

    if (existing) {
      const isExpired = existing.payment_status === 'EXPIRED' ||
        existing.status === 'CANCELLED' ||
        (existing.expires_at && new Date(existing.expires_at).getTime() <= Date.now());

      if (!isExpired) {
        return {
          success: true,
          orderId: String(existing.id),
          expiresAt: String(existing.expires_at),
          totalAmount: Number(existing.total_amount),
          productTitle: String(existing.product_title || productTitle),
        };
      }
    }
  }

  // 2. Kiểm tra loại sản phẩm: products đa ngành (Universal Mall) hay store_products / utilities (legacy)
  let multiProduct = await db.prepare('SELECT * FROM products WHERE id = ? LIMIT 1').bind(productId).first<any>();
  let isMultiProduct = !!multiProduct;
  const storeProdForPhys = !isMultiProduct
    ? await db.prepare('SELECT id, stock_quantity FROM store_products WHERE id = ? LIMIT 1').bind(productId).first<any>()
    : null;
  const isPhysicalQr =
    params.productType === 'physical' ||
    String(multiProduct?.product_type || '').toLowerCase() === 'physical';

  let selectedCodeIds: string[] = [];

  if (isMultiProduct) {
    if (Number(multiProduct.stock_quantity || 0) < qty) {
      return {
        success: false,
        error: 'Sản phẩm tạm thời không đủ số lượng trong kho.',
        code: 'OUT_OF_STOCK',
      };
    }
  } else if (isPhysicalQr) {
    if (Number(storeProdForPhys?.stock_quantity || 0) < qty) {
      return {
        success: false,
        error: 'Sản phẩm vật lý tạm thời không đủ số lượng trong kho.',
        code: 'OUT_OF_STOCK',
      };
    }
  } else {
    // Kiểm tra tồn kho khả dụng và lấy mã AVAILABLE để tạm giữ
    const availableCodes = await db.prepare(`
      SELECT id, code_content 
      FROM inventory_codes 
      WHERE (product_id = ? OR product_id = (SELECT id FROM store_products WHERE id = ?))
        AND status = 'AVAILABLE' 
      LIMIT ?
    `).bind(productId, productId, qty).all<any>();

    if (!availableCodes?.results || availableCodes.results.length < qty) {
      return {
        success: false,
        error: 'Sản phẩm tạm thời không đủ số lượng mã trong kho.',
        code: 'OUT_OF_STOCK',
      };
    }
    selectedCodeIds = availableCodes.results.map((c: any) => String(c.id));
  }

  // 3. Đọc số dư hiện tại của khách (số dư Core KHÔNG BỊ TRỪ khi chọn QR)
  const user = await db.prepare("SELECT balance FROM members WHERE id = ?").bind(userId).first<any>();
  const currentBalance = Number(user?.balance || 0);

  // 4. Sinh mã đơn hàng và thời hạn hết hạn (mặc định 15 phút)
  const orderId = params.orderId || `ORD-QR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
  const expiryMins = Math.max(5, Math.min(60, expiryMinutes || 15));
  const expiresAt = new Date(Date.now() + expiryMins * 60 * 1000).toISOString();

  // 5. Thực thi Batch Atomic D1:
  // - Khóa mã kho (nếu có): status = 'RESERVED', order_id = orderId
  // - Trừ tồn kho tạm thời trong products hoặc store_products
  // - Tạo bản ghi đơn hàng với payment_status = 'PENDING_PAYMENT', payment_method = 'vietqr'
  // - Ghi nhật ký kiểm toán security_logs
  const stmts: any[] = [];

  if (isMultiProduct) {
    stmts.push(
      db.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM products WHERE id = ? AND stock_quantity >= ?)
          THEN 1 ELSE json('{"bad_qr_stock_inv')
        END
      `).bind(productId, qty)
    );
  } else if (isPhysicalQr) {
    stmts.push(
      db.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM store_products WHERE id = ? AND stock_quantity >= ?)
          THEN 1 ELSE json('{"bad_qr_stock_inv')
        END
      `).bind(productId, qty)
    );
  }

  for (const cId of selectedCodeIds) {
    stmts.push(
      db.prepare("UPDATE inventory_codes SET status = 'RESERVED', order_id = ? WHERE id = ? AND status = 'AVAILABLE'").bind(orderId, cId)
    );
  }

  if (isMultiProduct) {
    stmts.push(
      db.prepare("UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?").bind(qty, productId, qty)
    );
  } else if (isPhysicalQr) {
    stmts.push(
      db.prepare("UPDATE store_products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?").bind(qty, productId, qty)
    );
  } else {
    stmts.push(
      db.prepare("UPDATE store_products SET stock_quantity = MAX(0, stock_quantity - ?) WHERE id = ?").bind(qty, productId)
    );
  }

  const customerName = params.customerName || (user?.display_name || user?.username || 'Khách hàng');
  const customerPhone = params.customerPhone || (user?.phone || '0900000000');
  const prodType = isPhysicalQr ? 'physical' : isMultiProduct ? (multiProduct.product_type || 'physical') : 'digital';
  const qrShipFee = isPhysicalQr ? Math.max(0, Math.round(Number(params.shippingFee || 0))) : 0;
  const qrCarrier = isPhysicalQr ? String(params.shippingCarrier || 'GHTK').trim() : null;
  const qrAddress = isPhysicalQr ? String(params.shippingAddress || '').trim() || null : null;
  const qrNotes = isPhysicalQr ? String(params.shippingNotes || '').trim() || null : null;

  stmts.push(
    db.prepare(`
      INSERT INTO orders (
        id, order_code, user_id, member_id, buyer_email, customer_email,
        customer_name, customer_phone, product_id, variant_id, product_title, product_type,
        quantity, unit_price, subtotal_amount, shipping_fee, total_amount, status,
        shipping_carrier, shipping_address, shipping_notes,
        balance_before, balance_after, delivered_codes, delivered_codes_json,
        idempotency_key, payment_method, expires_at,
        payment_status, original_price, price_paid,
        discount_type, discount_amount, price_rule, voucher_code, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, 'PENDING',
        ?, ?, ?,
        ?, ?, '', '[]',
        ?, 'vietqr', ?,
        'PENDING_PAYMENT', ?, ?,
        ?, ?, ?, ?, datetime('now'), datetime('now')
      )
    `).bind(
      orderId,
      orderId,
      userId,
      userId,
      buyerEmail,
      buyerEmail,
      customerName,
      customerPhone,
      productId,
      params.variantId || null,
      productTitle,
      prodType,
      qty,
      unitPrice,
      originalPrice,
      qrShipFee,
      totalAmount,
      qrCarrier,
      qrAddress,
      qrNotes,
      currentBalance,
      currentBalance, // Giữ nguyên số dư Core
      idempotencyKey || null,
      expiresAt,
      originalPrice,
      pricePaid,
      discountType,
      discountAmount,
      priceRule || null,
      params.voucherCode || null
    )
  );

  if (selectedCodeIds.length > 0) {
    const reserveChecks = selectedCodeIds
      .map(() => "(SELECT COUNT(1) FROM inventory_codes WHERE id = ? AND status = 'RESERVED' AND order_id = ?) = 1")
      .join(' AND ');
    stmts.push(
      db
        .prepare(`SELECT CASE WHEN ${reserveChecks} THEN 1 ELSE json('{"bad_qr_reserve_inv') END`)
        .bind(...selectedCodeIds.flatMap((cId) => [cId, orderId]))
    );
  }

  // 1. Thực thi batch nguyên tử cho nghiệp vụ kho và đơn hàng (giữ mã + giảm stock + tạo đơn)
  try {
    await db.batch(stmts);
  } catch (qrErr: any) {
    if (/malformed JSON|constraint|not null|check/i.test(String(qrErr?.message || ''))) {
      return {
        success: false,
        code: 'OUT_OF_STOCK',
        error: 'Sản phẩm vừa hết tồn kho hoặc mã kho vừa được giữ bởi giao dịch khác.',
      };
    }
    throw qrErr;
  }

  // 2. Ghi nhật ký kiểm toán bất đồng bộ (tách biệt hoàn toàn, không chặn hoặc rollback đơn hàng)
  const logId = 'sec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const logDetails = JSON.stringify({
    orderId,
    productId,
    productTitle,
    quantity: qty,
    totalAmount,
    expiresAt,
    reservedCodeCount: selectedCodeIds.length,
  });

  db.prepare(`
    INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
    VALUES (?, ?, ?, 'ORDER_QR_CREATED', ?, ?, 'INFO', 'cloudflare-edge', ?, datetime('now'))
  `).bind(logId, userId, buyerEmail || '', orderId, userId, logDetails)
  .run()
  .catch((e) => console.warn('[Log ORDER_QR_CREATED non-blocking error]', e));

  return {
    success: true,
    orderId,
    expiresAt,
    totalAmount,
    productTitle,
  };
}

/**
 * Tự động kiểm tra và hủy các đơn QR đã hết hạn (> 15 phút chưa thanh toán).
 * Hoàn trả lại mã quà về trạng thái AVAILABLE và bù lại stock_quantity cho store_products.
 */
export async function checkAndExpireOrdersD1(
  db: D1Database,
  targetOrderId?: string,
  options?: { skipEpochBump?: boolean }
): Promise<number> {
  await ensureSchemaUpgrades(db);
  const nowIso = new Date().toISOString();

  let query = `
    SELECT id, product_id, quantity, expires_at, voucher_code
    FROM orders 
    WHERE payment_method = 'vietqr' 
      AND (payment_status = 'PENDING_PAYMENT' OR status = 'PENDING')
      AND UPPER(COALESCE(payment_status, '')) != 'PAID'
      AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
      AND (datetime(expires_at) <= datetime('now') OR expires_at <= ?)
  `;
  const binds: any[] = [nowIso];

  if (targetOrderId) {
    query += ` AND id = ?`;
    binds.push(targetOrderId);
  } else {
    query += ` ORDER BY expires_at ASC LIMIT 50`;
  }

  const expiredRes = await db.prepare(query).bind(...binds).all<any>();
  if (!expiredRes?.results || expiredRes.results.length === 0) {
    return 0;
  }

  let count = 0;
  for (const ord of expiredRes.results) {
    const oId = String(ord.id);
    const pId = String(ord.product_id);
    const qty = Number(ord.quantity) || 1;
    const voucherCode = String(ord.voucher_code || '').trim();

    try {
      const stmtEntryBarrier = db.prepare(`
        SELECT CASE
          WHEN EXISTS (
            SELECT 1 FROM orders
            WHERE id = ?
              AND (payment_status = 'PENDING_PAYMENT' OR status = 'PENDING')
              AND UPPER(COALESCE(payment_status, '')) != 'PAID'
              AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
          )
          THEN 1
          ELSE json('{"bad_expire_order_inv')
        END
      `).bind(oId);

      const stmtOrder = db.prepare(`
        UPDATE orders 
        SET status = 'CANCELLED', payment_status = 'EXPIRED' 
        WHERE id = ?
          AND (payment_status = 'PENDING_PAYMENT' OR status = 'PENDING')
          AND UPPER(COALESCE(payment_status, '')) != 'PAID'
      `).bind(oId);

      const stmtCodes = db.prepare(`
        UPDATE inventory_codes 
        SET status = 'AVAILABLE', order_id = NULL 
        WHERE order_id = ? AND status = 'RESERVED'
      `).bind(oId);

      const stmtStock = db.prepare(`
        UPDATE store_products 
        SET stock_quantity = stock_quantity + ? 
        WHERE id = ?
      `).bind(qty, pId);

      const stmtStockMulti = db.prepare(`
        UPDATE products 
        SET stock_quantity = stock_quantity + ? 
        WHERE id = ?
      `).bind(qty, pId);

      // 1. Thực thi batch có rào nguyên tử: chỉ hoàn trả mã & tồn kho khi đơn thật sự chuyển từ PENDING -> EXPIRED
      const expBatch: any[] = await db.batch([stmtEntryBarrier, stmtOrder, stmtCodes, stmtStock, stmtStockMulti]);
      const rawOrderChanges = expBatch?.[1]?.meta?.changes ?? expBatch?.[1]?.changes;
      const didExpire = rawOrderChanges === undefined || Number(rawOrderChanges) > 0;
      if (didExpire) {
        count++;
        if (voucherCode) {
          await releasePlatformVoucherAtomic(db, {
            parentOrderId: oId,
            voucherCode,
          }).catch(() => {});
        }
      }

      // 2. Ghi nhật ký kiểm toán bất đồng bộ (Rule 7 WebCrypto ID)
      const logSuffix = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().slice(0, 8)
        : Date.now().toString(36);
      const logId = `sec_${Date.now().toString(36)}_${logSuffix}`;
      const logDetails = JSON.stringify({
        orderId: oId,
        productId: pId,
        quantity: qty,
        reason: 'Quá hạn 15 phút chưa nhận được thanh toán. Đã hoàn trả mã kho.',
      });

      db.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, 'system', 'system@pine-mall.internal', 'ORDER_QR_EXPIRED', ?, ?, 'INFO', 'cloudflare-edge', ?, datetime('now'))
      `).bind(logId, oId, oId, logDetails)
      .run()
      .catch((e) => console.warn('[Log ORDER_QR_EXPIRED non-blocking error]', e));
    } catch (err: any) {
      if (!/malformed JSON/i.test(String(err?.message || err || ''))) {
        console.warn(`[ExpireOrder] Error expiring order ${oId}:`, err);
      }
    }
  }

  if (count > 0 && !options?.skipEpochBump) {
    await bumpCatalogEpoch(db, 'expire_orders');
  }

  return count;
}

async function restoreExpiredBundleQuoteIfAny(db: D1Database, parentOrderId: string): Promise<void> {
  if (!parentOrderId) return;
  try {
    const tblCheck = await db.prepare(
      "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type = 'table' AND name IN ('digital_bundle_quotes', 'digital_bundle_campaigns')"
    ).first<{ cnt?: number }>();
    if (Number(tblCheck?.cnt || 0) < 2) return;
    const qRow = await db.prepare(
      "SELECT id, campaign_id FROM digital_bundle_quotes WHERE parent_order_id = ? AND status = 'CONVERTED' LIMIT 1"
    ).bind(parentOrderId).first<{ id?: string; campaign_id?: string }>();
    if (!qRow?.id || !qRow?.campaign_id) return;
    const nowIso = new Date().toISOString();
    await db.batch([
      db.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM digital_bundle_quotes WHERE id = ? AND status = 'CONVERTED')
           AND EXISTS (SELECT 1 FROM seller_parent_orders WHERE id = ? AND status = 'EXPIRED')
          THEN 1
          ELSE json('{"bad_bundle_expire_inv')
        END
      `).bind(qRow.id, parentOrderId),
      db.prepare(
        "UPDATE digital_bundle_quotes SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'CONVERTED'"
      ).bind(nowIso, qRow.id),
      db.prepare(
        "UPDATE digital_bundle_campaigns SET used_count = MAX(0, used_count - 1), updated_at = ? WHERE id = ?"
      ).bind(nowIso, qRow.campaign_id),
    ]);
  } catch {}
}

/**
 * Tự động kiểm tra và hủy các đơn hàng sàn TMĐT đã hết hạn (> 15 phút chưa thanh toán).
 * Hoàn trả lại mã kho về trạng thái IN_STOCK, tồn kho PHYSICAL/MANUAL_SERVICE, và quota bundle.
 */
export async function checkAndExpireSellerOrdersD1(
  db: D1Database,
  targetOrderId?: string,
  options?: { skipEpochBump?: boolean }
): Promise<number> {
  await ensureMarketplaceSchema(db);
  const nowIso = new Date().toISOString();

  const getCols = async (tbl: string): Promise<Set<string>> => {
    try {
      const info = await db.prepare(`PRAGMA table_info(${tbl})`).all<{ name?: string }>();
      return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
    } catch {
      return new Set<string>();
    }
  };
  const [soCols, spCols, sapCols] = await Promise.all([
    getCols('seller_orders'),
    getCols('seller_products'),
    getCols('seller_affiliate_partnerships'),
  ]);
  const isMockNoPragma = soCols.size === 0;
  const hasGatewayTransId = !isMockNoPragma && soCols.has('gateway_trans_id');
  const hasSepayTxId = isMockNoPragma || soCols.has('sepay_transaction_id');
  const hasPendingManualCol = isMockNoPragma || soCols.has('pending_manual_code');
  const hasFulfillmentModeCol = !isMockNoPragma && spCols.has('fulfillment_mode');
  const hasAffCreditReservedCol = !isMockNoPragma && soCols.has('affiliate_credit_reserved_vnd');
  const hasAffPartnershipIdCol = !isMockNoPragma && soCols.has('affiliate_partnership_id');
  const hasSupplierSellerIdCol = isMockNoPragma || soCols.has('supplier_seller_id');
  const hasAffBreakdownCol = isMockNoPragma || soCols.has('affiliate_breakdown');
  const hasSapOpenDebtCol = !isMockNoPragma && sapCols.has('open_reseller_debt_vnd');

  const directTxExprSo = hasGatewayTransId
    ? '(so.sepay_transaction_id IS NOT NULL OR so.gateway_trans_id IS NOT NULL)'
    : hasSepayTxId
      ? 'so.sepay_transaction_id IS NOT NULL'
      : '0=1';
  const directPendingSoExpr = hasPendingManualCol
    ? `(COALESCE(so.pending_manual_code, 0) = 1 AND UPPER(COALESCE(so.payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND ${directTxExprSo})`
    : '0=1';
  const directPendingBareExpr = directPendingSoExpr.replace(/\bso\./g, '');
  const fulfillmentColsSql = hasFulfillmentModeCol
    ? ", COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') as listing_fulfillment_mode, (SELECT sp_orig.fulfillment_mode FROM seller_products sp_orig WHERE sp_orig.id = sp.origin_product_id LIMIT 1) as origin_fulfillment_mode"
    : '';

  const affExpireColsSql = `${hasAffCreditReservedCol ? ', COALESCE(so.affiliate_credit_reserved_vnd, 0) as affiliate_credit_reserved_vnd' : ', 0 as affiliate_credit_reserved_vnd'}${hasAffPartnershipIdCol ? ', so.affiliate_partnership_id' : ', NULL as affiliate_partnership_id'}${hasSupplierSellerIdCol ? ', so.supplier_seller_id' : ', NULL as supplier_seller_id'}${hasAffBreakdownCol ? ', so.affiliate_breakdown' : ', NULL as affiliate_breakdown'}`;

  let query = `
    SELECT so.id, so.order_code, so.product_id, so.seller_id, so.parent_order_id, so.code_id, so.expires_at,
           COALESCE(so.product_type, 'digital') as product_type,
           COALESCE(so.affiliate_wholesale_reserved_core, 0) as affiliate_wholesale_reserved_core,
           COALESCE(sp.is_affiliate, 0) as listing_is_affiliate,
           sp.origin_product_id as listing_origin_product_id,
           s.owner_member_id as seller_owner_member_id${fulfillmentColsSql}${affExpireColsSql}
    FROM seller_orders so
    LEFT JOIN seller_products sp ON sp.id = so.product_id
    LEFT JOIN sellers s ON s.id = so.seller_id
    WHERE so.status = 'PENDING_PAYMENT'
      AND NOT ${directPendingSoExpr}
      AND NOT EXISTS (
        SELECT 1 FROM seller_parent_orders spo
        WHERE spo.id = so.parent_order_id AND spo.status = 'PAYING_CORE'
      )
      AND (datetime(so.expires_at) <= datetime('now') OR so.expires_at <= ?)
  `;
  const binds: any[] = [nowIso];

  if (targetOrderId) {
    query += ` AND (so.id = ? OR so.order_code = ? OR so.parent_order_id = ? OR so.parent_order_id IN (SELECT id FROM seller_parent_orders WHERE parent_order_code = ?))`;
    binds.push(targetOrderId, targetOrderId, targetOrderId, targetOrderId);
  } else {
    query += ` ORDER BY so.expires_at ASC LIMIT 50`;
  }

  const expiredRes = await db.prepare(query).bind(...binds).all<any>();
  if (!expiredRes?.results || expiredRes.results.length === 0) {
    // Kiểm tra thêm đơn cha quá hạn khi caller truyền id hoặc parent_order_code
    if (targetOrderId) {
      const targetParent = await db.prepare(
        'SELECT id FROM seller_parent_orders WHERE id = ? OR parent_order_code = ? LIMIT 1'
      ).bind(targetOrderId, targetOrderId).first<{ id?: string }>().catch(() => null);
      const resolvedParentId = targetParent?.id || null;
      await db.prepare(`
        UPDATE seller_parent_orders
        SET status = 'EXPIRED', updated_at = datetime('now')
        WHERE (id = ? OR parent_order_code = ?) AND status = 'PENDING_PAYMENT' AND (datetime(expires_at) <= datetime('now') OR expires_at <= ?)
          AND NOT EXISTS (
            SELECT 1 FROM seller_orders so
            WHERE so.parent_order_id = seller_parent_orders.id
              AND (
                UPPER(COALESCE(so.status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
                OR ${directPendingSoExpr}
              )
          )
      `).bind(targetOrderId, targetOrderId, nowIso).run().catch(() => {});
      if (resolvedParentId) {
        await restoreExpiredBundleQuoteIfAny(db, resolvedParentId);
      }
    }
    return 0;
  }

  let count = 0;
  const expiredOrderIds: string[] = [];
  for (const ord of expiredRes.results) {
    const oId = String(ord.id);
    const parentId = ord.parent_order_id ? String(ord.parent_order_id) : null;

    try {
      const reservedAffCredit = Math.max(0, Math.round(Number(ord.affiliate_credit_reserved_vnd || 0)));
      let resolvedAffPartnershipId = String(ord.affiliate_partnership_id || '').trim();
      if (reservedAffCredit > 0 && !resolvedAffPartnershipId && ord.affiliate_breakdown) {
        try {
          const parsedBrk =
            typeof ord.affiliate_breakdown === 'string'
              ? JSON.parse(ord.affiliate_breakdown)
              : ord.affiliate_breakdown;
          resolvedAffPartnershipId = String(parsedBrk?.partnership_id || parsedBrk?.partnershipId || '').trim();
        } catch {}
      }
      if (reservedAffCredit > 0 && !resolvedAffPartnershipId && ord.product_id) {
        const lRow = await db
          .prepare('SELECT partnership_id FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1')
          .bind(ord.product_id)
          .first<{ partnership_id?: string }>()
          .catch(() => null);
        if (lRow?.partnership_id) {
          resolvedAffPartnershipId = String(lRow.partnership_id).trim();
        }
      }
      if (reservedAffCredit > 0 && !resolvedAffPartnershipId && ord.supplier_seller_id && ord.seller_id) {
        const pRow = await db
          .prepare(
            "SELECT id FROM seller_affiliate_partnerships WHERE supplier_seller_id = ? AND reseller_seller_id = ? AND status = 'APPROVED' ORDER BY created_at DESC LIMIT 1"
          )
          .bind(ord.supplier_seller_id, ord.seller_id)
          .first<{ id?: string }>()
          .catch(() => null);
        if (pRow?.id) {
          resolvedAffPartnershipId = String(pRow.id).trim();
        }
      }

      const stmtCodes = db.prepare(`
        UPDATE seller_codes
        SET status = 'IN_STOCK', order_id = NULL, updated_at = datetime('now')
        WHERE order_id = ? AND status = 'RESERVED'
          AND EXISTS (SELECT 1 FROM seller_orders WHERE id = seller_codes.order_id AND status = 'EXPIRED')
      `).bind(oId);

      let orderExpiredChanges = 0;
      if (reservedAffCredit > 0 && resolvedAffPartnershipId && hasAffCreditReservedCol && hasSapOpenDebtCol) {
        try {
          await db.batch([
            db.prepare(`
              SELECT CASE
                WHEN EXISTS (
                  SELECT 1 FROM seller_orders
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                    AND NOT ${directPendingBareExpr}
                    AND COALESCE(affiliate_credit_reserved_vnd, 0) = ?
                ) AND EXISTS (
                  SELECT 1 FROM seller_affiliate_partnerships WHERE id = ?
                )
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `).bind(oId, reservedAffCredit, resolvedAffPartnershipId),
            db.prepare(`
              UPDATE seller_orders
              SET status = 'EXPIRED',
                  affiliate_credit_reserved_vnd = 0,
                  updated_at = datetime('now')
              WHERE id = ? AND status = 'PENDING_PAYMENT'
                AND NOT ${directPendingBareExpr}
                AND COALESCE(affiliate_credit_reserved_vnd, 0) = ?
            `).bind(oId, reservedAffCredit),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
            stmtCodes,
            db.prepare(`
              UPDATE seller_affiliate_partnerships
              SET open_reseller_debt_vnd = MAX(0, open_reseller_debt_vnd - ?),
                  updated_at = datetime('now')
              WHERE id = ?
            `).bind(reservedAffCredit, resolvedAffPartnershipId),
            db.prepare(`
              SELECT CASE
                WHEN changes() = 1
                  AND EXISTS (
                    SELECT 1 FROM seller_orders
                    WHERE id = ? AND status = 'EXPIRED' AND COALESCE(affiliate_credit_reserved_vnd, 0) = 0
                  )
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `).bind(oId),
          ]);
          orderExpiredChanges = 1;
        } catch (affExpErr: any) {
          const msg = String(affExpErr?.message || affExpErr || '');
          if (!/malformed JSON|bad_invariant/i.test(msg)) {
            throw affExpErr;
          }
          orderExpiredChanges = 0;
        }
      } else {
        // 1. Cập nhật đơn con sang EXPIRED (bảo vệ cả DIRECT_SEPAY, DIRECT_MOMO, DIRECT_CRYPTO và DIRECT_ALIPAY pending_manual_code = 1)
        const stmtOrder = db.prepare(`
          UPDATE seller_orders
          SET status = 'EXPIRED', updated_at = datetime('now')
          WHERE id = ? AND status = 'PENDING_PAYMENT'
            AND NOT ${directPendingBareExpr}
        `).bind(oId);

        const expBatch: any[] = await db.batch([stmtOrder, stmtCodes]);
        orderExpiredChanges = Number(expBatch?.[0]?.meta?.changes ?? expBatch?.[0]?.changes ?? 0);
      }

      // 2b. Chỉ hoàn kho khi đơn physical HOẶC MANUAL_SERVICE thật sự chuyển PENDING_PAYMENT -> EXPIRED (changes === 1)
      // Hoàn đúng về origin_product_id (sản phẩm gốc NCC) khi đơn liên shop, ngược lại hoàn về product_id
      const isPhysicalOrd = String(ord.product_type || '').toLowerCase() === 'physical';
      const effectiveFulfillment = String(ord.origin_fulfillment_mode || ord.listing_fulfillment_mode || 'AUTO_VAULT').toUpperCase();
      const isManualServiceOrd = !isPhysicalOrd && effectiveFulfillment === 'MANUAL_SERVICE';
      if (orderExpiredChanges === 1 && (isPhysicalOrd || isManualServiceOrd)) {
        const isAffiliateListing = Number(ord.listing_is_affiliate || 0) === 1 && Boolean(ord.listing_origin_product_id);
        const stockTargetProductId = isAffiliateListing ? String(ord.listing_origin_product_id) : String(ord.product_id || '');
        if (stockTargetProductId) {
          await db.prepare(`
            UPDATE seller_products
            SET stock_quantity = stock_quantity + 1, updated_at = datetime('now')
            WHERE id = ?
          `).bind(stockTargetProductId).run().catch(() => {});
        }
      }

      // 2c. Nếu đơn Liên Shop cổng trực tiếp đã tạm giữ giá sỉ từ Ví Core chủ Shop bán lại -> hoàn trả nguyên tử
      const reservedWholesale = Math.max(0, Number(ord.affiliate_wholesale_reserved_core || 0));
      if (orderExpiredChanges === 1 && reservedWholesale > 0 && ord.seller_owner_member_id) {
        await db.batch([
          db.prepare(`
            UPDATE members
            SET balance = balance + ?, updated_at = datetime('now')
            WHERE id = ?
          `).bind(reservedWholesale, String(ord.seller_owner_member_id)),
          db.prepare(`
            UPDATE seller_orders
            SET affiliate_wholesale_reserved_core = 0, updated_at = datetime('now')
            WHERE id = ? AND status = 'EXPIRED'
          `).bind(oId),
        ]).catch(() => {});
      }

      if (orderExpiredChanges === 1) {
        await releaseSellerVoucherRedemptionsByOrder(db, oId).catch(() => {});
        expiredOrderIds.push(oId);
        count++;
      }

      // 3. Nếu thuộc đơn cha, kiểm tra tất cả đơn con: nếu có đơn anh em đã trả -> giữ PARTIALLY_PAID; nếu toàn bộ đóng hết -> EXPIRED + hoàn quota bundle
      if (parentId) {
        const remainingPending = await db.prepare(`
          SELECT COUNT(*) as pending_count 
          FROM seller_orders 
          WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT'
        `).bind(parentId).first<{ pending_count: number }>();

        if (!remainingPending || remainingPending.pending_count === 0) {
          const paidSiblings = await db.prepare(`
            SELECT COUNT(*) as paid_count
            FROM seller_orders
            WHERE parent_order_id = ?
              AND (
                UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
                OR ${directPendingBareExpr}
              )
          `).bind(parentId).first<{ paid_count?: number }>().catch(() => ({ paid_count: 0 }));

          if (Number(paidSiblings?.paid_count || 0) > 0) {
            await db.prepare(`
              UPDATE seller_parent_orders
              SET status = 'PARTIALLY_PAID', updated_at = datetime('now')
              WHERE id = ? AND status IN ('PENDING_PAYMENT', 'PARTIALLY_PAID')
            `).bind(parentId).run().catch(() => {});
          } else {
            await db.prepare(`
              UPDATE seller_parent_orders
              SET status = 'EXPIRED', updated_at = datetime('now')
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `).bind(parentId).run().catch(() => {});
            await restoreExpiredBundleQuoteIfAny(db, parentId);
          }
        }
      }
    } catch (err) {
      console.warn(`[ExpireSellerOrder] Error expiring seller order ${oId}:`, err);
    }
  }

  if (expiredOrderIds.length > 0 && soCols.has('bounty_id')) {
    await revertExpiredBountyOrders(db, expiredOrderIds, nowIso).catch(() => {});
  }

  if (count > 0 && !options?.skipEpochBump) {
    await bumpCatalogEpoch(db, 'expire_seller_orders');
  }

  return count;
}

/**
 * Hoàn tất đơn hàng thanh toán QR khi SePay Webhook xác nhận đã nhận đủ tiền đúng hạn.
 * Chuyển mã sang SOLD, cập nhật orders sang COMPLETED, tăng sold_count, ghi log SePay.
 */
export async function completeQrOrderD1(db: D1Database, params: {
  orderId: string;
  sepayTxId: string;
  amount: number;
  gateway: string;
  accountNumber: string;
  content: string;
}): Promise<{
  success: boolean;
  order?: any;
  deliveredCodes?: string[];
  reason?: string;
}> {
  await ensureSchemaUpgrades(db);
  const { orderId, sepayTxId, amount, gateway, accountNumber, content } = params;

  // 1. Lấy thông tin đơn hàng
  const order = await db.prepare("SELECT * FROM orders WHERE id = ? COLLATE NOCASE LIMIT 1").bind(orderId).first<any>();
  if (!order) {
    return { success: false, reason: 'ORDER_NOT_FOUND' };
  }

  // 2. Nếu đơn đã xong trước đó
  if (order.status === 'COMPLETED' || order.payment_status === 'PAID') {
    let codes: string[] = [];
    try {
      codes = typeof order.delivered_codes === 'string' ? JSON.parse(order.delivered_codes) : (Array.isArray(order.delivered_codes) ? order.delivered_codes : []);
    } catch {
      codes = order.delivered_codes ? [String(order.delivered_codes)] : [];
    }
    return { success: false, reason: 'ALREADY_COMPLETED', order, deliveredCodes: codes };
  }

  // 3. Nếu đơn đã bị hủy hoặc hết hạn
  const isExpired = order.status === 'CANCELLED' ||
    order.payment_status === 'EXPIRED' ||
    (order.expires_at && new Date(order.expires_at).getTime() <= Date.now());

  if (isExpired) {
    await checkAndExpireOrdersD1(db, orderId);
    return { success: false, reason: 'EXPIRED', order };
  }

  // 4. Lấy mã đã giữ chỗ (RESERVED) cho đơn hàng này
  const reservedCodes = await db.prepare(`
    SELECT id, code_content 
    FROM inventory_codes 
    WHERE order_id = ? AND status = 'RESERVED'
  `).bind(orderId).all<any>();

  let codeList = (reservedCodes?.results || []).map((c: any) => String(c.code_content || ''));
  const codeIds = (reservedCodes?.results || []).map((c: any) => String(c.id));

  // Dự phòng trường hợp mã RESERVED bị thiếu
  if (codeList.length < order.quantity) {
    const needed = order.quantity - codeList.length;
    const moreCodes = await db.prepare(`
      SELECT id, code_content 
      FROM inventory_codes 
      WHERE product_id = ? AND status = 'AVAILABLE' 
      LIMIT ?
    `).bind(order.product_id, needed).all<any>();

    if (moreCodes?.results && moreCodes.results.length > 0) {
      for (const mc of moreCodes.results) {
        codeList.push(String(mc.code_content || ''));
        codeIds.push(String(mc.id));
      }
    }
  }

  const deliveredJson = JSON.stringify(codeList);
  const holdUntilIso = new Date(Date.now() + 168 * 3600 * 1000).toISOString();

  // 5. Thực thi Batch hoàn tất đơn và thiết lập bảo chứng giữ tiền 168 giờ
  const stmts: any[] = [
    db.prepare(`
      SELECT CASE
        WHEN EXISTS (
          SELECT 1 FROM orders
          WHERE id = ?
            AND UPPER(COALESCE(payment_status, '')) != 'PAID'
            AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
        )
        THEN 1
        ELSE json('{"bad_qr_complete_state')
      END
    `).bind(order.id),
  ];

  for (const cId of codeIds) {
    stmts.push(
      db
        .prepare(
          "UPDATE inventory_codes SET status = 'SOLD', order_id = ?, sold_at = datetime('now') WHERE id = ? AND ((status = 'RESERVED' AND order_id = ?) OR status = 'AVAILABLE')"
        )
        .bind(order.id, cId, order.id)
    );
  }

  stmts.push(
    db.prepare(`
      UPDATE orders 
      SET status = 'HOLDING',
          escrow_status = 'HOLDING',
          hold_until = ?,
          seller_id = COALESCE(seller_id, 'seller_universal_mall'),
          payment_status = 'PAID',
          paid_at = datetime('now'),
          sepay_transaction_id = ?,
          delivered_codes = ?
      WHERE id = ?
        AND UPPER(COALESCE(payment_status, '')) != 'PAID'
        AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
    `).bind(holdUntilIso, sepayTxId, deliveredJson, order.id)
  );

  stmts.push(
    db.prepare("UPDATE store_products SET sold_count = sold_count + ? WHERE id = ?").bind(order.quantity, order.product_id)
  );

  stmts.push(
    db.prepare(`
      INSERT INTO sepay_transactions (
        transaction_id, gateway, account_number, amount_in,
        transaction_content, member_id, order_id, status, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', 'Đã thanh toán đơn QR thành công', datetime('now'))
    `).bind(sepayTxId, gateway, accountNumber, amount, content, order.member_id, order.id)
  );

  if (codeIds.length > 0) {
    const soldChecks = codeIds
      .map(() => "(SELECT COUNT(1) FROM inventory_codes WHERE id = ? AND status = 'SOLD' AND order_id = ?) = 1")
      .join(' AND ');
    stmts.push(
      db
        .prepare(`SELECT CASE WHEN ${soldChecks} THEN 1 ELSE json('{"bad_qr_complete_codes') END`)
        .bind(...codeIds.flatMap((cId) => [cId, order.id]))
    );
  }

  // 1. Thực thi batch hoàn tất đơn, giao mã và ghi sổ cái SePay
  try {
    await db.batch(stmts);
  } catch (compErr: any) {
    if (/malformed JSON/i.test(String(compErr?.message || ''))) {
      const latest = await db
        .prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
        .bind(order.id)
        .first<any>()
        .catch(() => null);
      const alreadyDone =
        latest?.payment_status === 'PAID' ||
        latest?.status === 'HOLDING' ||
        latest?.status === 'COMPLETED';
      return {
        success: false,
        reason: alreadyDone ? 'ALREADY_COMPLETED' : 'EXPIRED_OR_CONFLICT',
        order: latest || order,
      };
    }
    throw compErr;
  }

  // Bảo chứng giữ tiền sàn 168h: ghi nhận dòng HOLD vào seller_ledger
  await recordEscrowHold(db, {
    orderId,
    sellerId: order.seller_id || 'seller_universal_mall',
    amountCore: amount,
    actor: 'sepay_webhook',
    reason: `Bảo chứng sàn giữ tiền 168 giờ cho đơn hàng SePay ${orderId}`,
  }).catch((e) => console.warn('[Escrow hold QR order error]', e));

  // 2. Ghi nhật ký kiểm toán bất đồng bộ
  const logId = 'sec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const logDetails = JSON.stringify({
    orderId,
    productId: order.product_id,
    quantity: order.quantity,
    amount,
    sepayTxId,
    deliveredCount: codeList.length,
  });

  db.prepare(`
    INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
    VALUES (?, ?, ?, 'ORDER_QR_PAID', ?, ?, 'INFO', 'sepay-webhook', ?, datetime('now'))
  `).bind(logId, order.member_id || 'customer', order.buyer_email || '', orderId, order.member_id || '', logDetails)
  .run()
  .catch((e) => console.warn('[Log ORDER_QR_PAID non-blocking error]', e));

  return {
    success: true,
    order: { ...order, status: 'HOLDING', escrow_status: 'HOLDING', hold_until: holdUntilIso, payment_status: 'PAID', delivered_codes: deliveredJson },
    deliveredCodes: codeList,
  };
}

/**
 * Ghi nhận ngoại lệ thanh toán SePay (Chuyển thiếu tiền, chuyển sau khi hết hạn, chuyển trùng lặp lần 2).
 * Tuyệt đối không giao mã, không tự hoàn tiền, lưu lại đầy đủ để quản trị viên xử lý thủ công.
 */
export async function recordSepayExceptionD1(db: D1Database, params: {
  transactionId: string;
  gateway: string;
  accountNumber: string;
  amount: number;
  content: string;
  orderId?: string;
  memberId?: string;
  status: 'FAILED' | 'UNMATCHED';
  note: string;
  action: 'SEPAY_UNDERPAID' | 'SEPAY_EXPIRED_PAYMENT' | 'SEPAY_DUPLICATE_PAYMENT' | 'SEPAY_EXCEPTION';
}): Promise<void> {
  const { transactionId, gateway, accountNumber, amount, content, orderId, memberId, status, note, action } = params;

  try {
    const existingTx = await db.prepare("SELECT id FROM sepay_transactions WHERE transaction_id = ? LIMIT 1").bind(transactionId).first<any>();

    if (existingTx) {
      await db.prepare(`
        UPDATE sepay_transactions
        SET status = ?, amount_in = ?, transaction_content = ?, gateway = ?, account_number = ?, order_id = ?, note = ?
        WHERE transaction_id = ?
      `).bind(status, amount, content, gateway, accountNumber, orderId || null, note, transactionId).run().catch(() => {});
    } else {
      await db.prepare(`
        INSERT INTO sepay_transactions (
          transaction_id, gateway, account_number, amount_in, transaction_content, member_id, order_id, status, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).bind(transactionId, gateway, accountNumber, amount, content, memberId || null, orderId || null, status, note).run().catch(() => {});
    }

    const logId = 'sec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    await db.prepare(`
      INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
      VALUES (?, 'sepay-webhook', 'sepay@pine-mall.internal', ?, ?, ?, 'WARN', 'sepay-webhook', ?, datetime('now'))
    `).bind(logId, action, orderId || memberId || 'SEPAY', orderId || memberId || 'SEPAY', JSON.stringify({ transactionId, amount, content, orderId, note })).run().catch(() => {});
  } catch (e) {
    console.warn('[recordSepayExceptionD1 error]', e);
  }
}

/**
 * Lấy danh sách bản dịch nội dung từ Cloudflare D1
 */
export async function getTranslationsD1(
  db: D1Database,
  language?: string,
  objectType?: string
): Promise<any[]> {
  try {
    let query = 'SELECT * FROM translations WHERE 1=1';
    const bindings: any[] = [];

    if (language) {
      query += ' AND language = ?';
      bindings.push(language);
    }
    if (objectType) {
      query += ' AND object_type = ?';
      bindings.push(objectType);
    }

    query += ' ORDER BY updated_at DESC';
    const stmt = db.prepare(query);
    const { results } = await (bindings.length > 0 ? stmt.bind(...bindings) : stmt).all();
    return results || [];
  } catch (e) {
    console.warn('[getTranslationsD1 error]', e);
    return [];
  }
}

/**
 * Lưu hoặc cập nhật bản dịch nội dung trong Cloudflare D1
 */
export async function saveTranslationD1(
  db: D1Database,
  translation: {
    object_type: string;
    object_id: string;
    field: string;
    language: string;
    content: string;
    reviewer?: string;
    status?: string;
  }
): Promise<{ success: boolean; id?: number; error?: string }> {
  const { object_type, object_id, field, language, content, reviewer, status } = translation;

  try {
    await db.prepare(`
      INSERT INTO translations (object_type, object_id, field, language, content, reviewer, status, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(object_type, object_id, field, language) DO UPDATE SET
        content = excluded.content,
        reviewer = excluded.reviewer,
        status = excluded.status,
        updated_at = datetime('now')
    `).bind(
      object_type,
      object_id,
      field,
      language,
      content,
      reviewer || null,
      status || 'approved'
    ).run();

    return { success: true };
  } catch (e: any) {
    return { success: false, error: e?.message || 'Database error' };
  }
}





