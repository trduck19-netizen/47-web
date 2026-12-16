/**
 * D1 Settings Cache, Sub-Schemas, Catalog/Member Sync, Quota & Translations Service
 * Extracted from functions/services/d1_service.ts (Wave 2 — Chặng 10A Strangler-Facade).
 * Re-exported 100% through d1_service.ts to preserve all existing caller imports.
 */
import canonicalBackupState from '../data/compact_canonical_state.json';
import { ensureSchemaUpgrades } from './d1_service';
import { syncProductStockCounter } from './d1_core_commerce_service';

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

export function splitSqlStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0 && !stmt.toUpperCase().startsWith('PRAGMA'));
}

let giveawaySchemaChecked = false;
let missionSchemaChecked = false;

export function resetSubSchemaCachesForTest(): void {
  giveawaySchemaChecked = false;
  missionSchemaChecked = false;
}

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
      { results: [] as any[], success: true, meta: {} as any } as D1Result<any>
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
  _db: D1Database,
  _aggregates: VirtualAggregateRow[],
  _events: VirtualEventRow[]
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
