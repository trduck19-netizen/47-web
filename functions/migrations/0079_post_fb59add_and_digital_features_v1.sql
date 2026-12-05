-- Migration 0079: Post-fb59add Lease Ownership + Digital Commerce Feature Flags & Phase-1 Tables (Offer Compare, Digital Watch, Pick Bundle)
-- 100% Additive & Idempotent — Safe rollback compatible.

-- 1. Pay-Core Attempt Lease Ownership & Durable Voucher Release Tracking (Muse P1)
-- Note: ALTER TABLE statements are guarded by PRAGMA table_info in d1_service.ts & verify-and-apply-d1-migrations.mjs
-- On fresh SQLite test DBs running this file directly, columns are added cleanly:
ALTER TABLE seller_core_payment_attempts ADD COLUMN lease_owner_token TEXT DEFAULT NULL;
ALTER TABLE seller_core_payment_attempts ADD COLUMN voucher_released_at TEXT DEFAULT NULL;

-- 2. Seller Order Bundle Reference Columns (for exact per-line allocation & refund audit)
ALTER TABLE seller_orders ADD COLUMN bundle_campaign_id TEXT DEFAULT NULL;
ALTER TABLE seller_orders ADD COLUMN bundle_quote_id TEXT DEFAULT NULL;

-- 3. Seed all 7 Digital Commerce Feature Flags (ALL DEFAULT OFF — version=1)
INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
  ('digital_feature.offer_compare', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
  ('digital_feature.digital_watch', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"max_rules_per_user":30,"batch_limit":50}}', datetime('now')),
  ('digital_feature.pick_bundle', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{"quote_ttl_minutes":15,"allow_voucher_stacking":false}}', datetime('now')),
  ('digital_feature.renewal_reminder', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
  ('digital_feature.gift_choice', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
  ('digital_feature.group_buy', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now')),
  ('digital_feature.denomination_mix', '{"enabled":false,"version":1,"updated_at":null,"updated_by":null,"config":{}}', datetime('now'));

-- 4. Offer Compare: Normalized Catalog Items (strictly separates Basic 7d vs VIP 7d, regions, platforms, duration vs warranty)
CREATE TABLE IF NOT EXISTS digital_catalog_items (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  industry_id TEXT NOT NULL DEFAULT 'digital_accounts',
  code_type TEXT NOT NULL DEFAULT 'GIFTCODE', -- GIFTCODE | LICENSE_KEY | SUBSCRIPTION | TOPUP_VOUCHER
  publisher TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'ALL', -- ALL | ANDROID | IOS | PC | STEAM | CONSOLE
  region TEXT NOT NULL DEFAULT 'VN', -- VN | GLOBAL | SEA | US | EU
  region_exceptions_json TEXT NOT NULL DEFAULT '[]',
  edition TEXT NOT NULL DEFAULT 'STANDARD', -- STANDARD | BASIC | VIP | PRO | DELUXE
  denomination_label TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL DEFAULT 'CORE',
  duration_days INTEGER DEFAULT NULL, -- Subscription/service duration (distinct from warranty_hours!)
  device_scope TEXT NOT NULL DEFAULT '',
  activation_method TEXT NOT NULL DEFAULT 'CODE_REDEEM',
  title_vi TEXT NOT NULL,
  title_en TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_digital_catalog_norm
  ON digital_catalog_items(industry_id, publisher, platform, region, edition, status);

-- 5. Offer Compare: Admin-Approved Links from (seller, product, variant) -> Catalog Item
CREATE TABLE IF NOT EXISTS digital_offer_links (
  id TEXT PRIMARY KEY,
  catalog_item_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_key TEXT NOT NULL DEFAULT 'default',
  source_inventory_key TEXT DEFAULT NULL,
  is_reseller_mirror INTEGER NOT NULL DEFAULT 0,
  approval_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  approved_by TEXT DEFAULT NULL,
  approved_at TEXT DEFAULT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(seller_id, product_id, variant_key)
);
CREATE INDEX IF NOT EXISTS idx_digital_offer_links_catalog
  ON digital_offer_links(catalog_item_id, approval_status);
CREATE INDEX IF NOT EXISTS idx_digital_offer_links_product
  ON digital_offer_links(product_id, seller_id);

-- 6. Digital Watch: Buyer Alert Rules (separate from user_wishlist; variant-aware; opt-in consent)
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
CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_user
  ON digital_watch_rules(user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_digital_watch_rules_product
  ON digital_watch_rules(product_id, seller_id, status);

-- 7. Digital Watch: In-Account & Email Deduplicated Notifications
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
CREATE INDEX IF NOT EXISTS idx_digital_watch_notifs_user
  ON digital_watch_notifications(user_id, created_at DESC);

-- 8. Pick Bundle: Seller Self-Serve Pick-Your-Own Digital Code Campaigns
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
CREATE INDEX IF NOT EXISTS idx_digital_bundle_campaigns_seller
  ON digital_bundle_campaigns(seller_id, status, updated_at DESC);

-- 9. Pick Bundle: Eligible Same-Shop Inventory SKUs per Campaign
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
CREATE INDEX IF NOT EXISTS idx_digital_bundle_items_campaign
  ON digital_bundle_items(campaign_id, is_active, sort_order ASC);

-- 10. Pick Bundle: Server-Authoritative Priced & Allocated Quotes (15-min TTL)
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
CREATE INDEX IF NOT EXISTS idx_digital_bundle_quotes_buyer
  ON digital_bundle_quotes(buyer_member_id, status, expires_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0079_post_fb59add_and_digital_features_v1');
