-- ============================================================================
-- Migration 0084: Multi-Tier Shopee & TikTok Deal Hunter Engine v1
-- - 6 tables: deal_hunter_providers, seller_deal_hunter_configs,
--   deal_hunter_curated_offers, deal_hunter_vouchers, deal_hunter_clicks,
--   deal_hunter_conversions (UNIQUE(provider, external_order_id))
-- - 9 indexes + system_settings defaults + 4 providers + 6 curated cross-platform
--   offers + 4 vouchers (all INSERT OR IGNORE idempotent)
-- ============================================================================

CREATE TABLE IF NOT EXISTS deal_hunter_providers (
  provider_id TEXT PRIMARY KEY CHECK (provider_id IN ('D1_CATALOG', 'ACCESSTRADE', 'SHOPEE_OPENAPI', 'TIKTOK_PARTNER')),
  enabled INTEGER NOT NULL DEFAULT 0,
  encrypted_credentials_json TEXT NOT NULL DEFAULT '',
  commission_default_pct REAL NOT NULL DEFAULT 8.0,
  auto_settle_postback INTEGER NOT NULL DEFAULT 0,
  last_health_status TEXT DEFAULT 'NOT_CONFIGURED',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_deal_hunter_configs (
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
);

CREATE TABLE IF NOT EXISTS deal_hunter_curated_offers (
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
);

CREATE TABLE IF NOT EXISTS deal_hunter_vouchers (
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
);

CREATE TABLE IF NOT EXISTS deal_hunter_clicks (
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
);

CREATE TABLE IF NOT EXISTS deal_hunter_conversions (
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
);

CREATE INDEX IF NOT EXISTS idx_dh_seller_cfg_status ON seller_deal_hunter_configs(approval_status, admin_locked, enabled, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_dh_offers_lookup ON deal_hunter_curated_offers(is_active, platform, external_item_id);
CREATE INDEX IF NOT EXISTS idx_dh_offers_scope ON deal_hunter_curated_offers(scope_seller_id, is_active, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_dh_vouchers_lookup ON deal_hunter_vouchers(is_active, platform, scope_seller_id);
CREATE INDEX IF NOT EXISTS idx_dh_clicks_buyer ON deal_hunter_clicks(buyer_member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dh_clicks_seller ON deal_hunter_clicks(context_seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dh_conv_status ON deal_hunter_conversions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dh_conv_buyer ON deal_hunter_conversions(buyer_member_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dh_conv_seller ON deal_hunter_conversions(context_seller_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES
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
  ('deal_hunter_split_json', '{"platform":30,"seller":20,"buyer_cashback":50}', datetime('now'));

INSERT OR IGNORE INTO deal_hunter_providers (provider_id, enabled, encrypted_credentials_json, commission_default_pct, auto_settle_postback, last_health_status, updated_at) VALUES
  ('D1_CATALOG', 1, '', 8.0, 0, 'ACTIVE_D1_VAULT', datetime('now')),
  ('ACCESSTRADE', 0, '', 7.5, 0, 'NOT_CONFIGURED', datetime('now')),
  ('SHOPEE_OPENAPI', 0, '', 8.5, 0, 'NOT_CONFIGURED', datetime('now')),
  ('TIKTOK_PARTNER', 0, '', 9.0, 0, 'NOT_CONFIGURED', datetime('now'));

INSERT OR IGNORE INTO deal_hunter_curated_offers (
  id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
  title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
  rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
  video_live_discount_vnd, linked_internal_product_id, is_active, created_at, updated_at
) VALUES
  (
    'dho_seed_sony_shopee', NULL, 'SHOPEE', '88201921', '24918273610',
    'sony wh ch720n wireless anc headphones bluetooth',
    'Sony WH-CH720N Wireless ANC Headphones (Official Mall)',
    '/package-placeholder.svg', 2190000, 2990000, 'Sony Official Mall', 1,
    4.9, 4820, 8.0,
    'https://shopee.vn/Sony-WH-CH720N-Wireless-ANC-Headphones-i.88201921.24918273610',
    'https://sv.shopee.vn/share-video/sony-wh-ch720n-live-deal-24918273610',
    120000, NULL, 1, datetime('now'), datetime('now')
  ),
  (
    'dho_seed_sony_tiktok', NULL, 'TIKTOK', '7495820192', '1729481928374651920',
    'sony wh ch720n wireless anc headphones bluetooth',
    'Sony WH-CH720N Wireless ANC Headphones - TikTok Mall',
    '/package-placeholder.svg', 2050000, 2990000, 'Sony Audio Official', 1,
    4.9, 6150, 9.0,
    'https://shop.tiktok.com/view/product/1729481928374651920',
    'https://www.tiktok.com/@sonyaudio.official/video/7391827364519283985',
    150000, NULL, 1, datetime('now'), datetime('now')
  ),
  (
    'dho_seed_anker_shopee', NULL, 'SHOPEE', '31928471', '25819203847',
    'anker maggo qi2 10000mah magnetic wireless power bank a1654',
    'Anker MagGo Qi2 10000mAh Magnetic Power Bank A1654',
    '/package-placeholder.svg', 1150000, 1590000, 'Anker Flagship Mall', 1,
    4.9, 9340, 8.5,
    'https://shopee.vn/Anker-MagGo-Qi2-10000mAh-Magnetic-Power-Bank-A1654-i.31928471.25819203847',
    'https://sv.shopee.vn/share-video/anker-maggo-qi2-a1654-25819203847',
    80000, NULL, 1, datetime('now'), datetime('now')
  ),
  (
    'dho_seed_anker_tiktok', NULL, 'TIKTOK', '7491029384', '1729502938475610293',
    'anker maggo qi2 10000mah magnetic wireless power bank a1654',
    'Anker MagGo Qi2 10000mAh Magnetic Power Bank A1654',
    '/package-placeholder.svg', 1260000, 1590000, 'Anker Official Store', 1,
    4.8, 5120, 9.0,
    'https://shop.tiktok.com/view/product/1729502938475610293',
    'https://www.tiktok.com/@anker.official/video/7395029384756102931',
    90000, NULL, 1, datetime('now'), datetime('now')
  ),
  (
    'dho_seed_logitech_shopee', NULL, 'SHOPEE', '55192837', '23192837465',
    'logitech mx anywhere 3s silent wireless bluetooth mouse',
    'Logitech MX Anywhere 3S Silent Wireless Mouse',
    '/package-placeholder.svg', 1490000, 1990000, 'Logitech Official Shop', 1,
    5.0, 7290, 8.0,
    'https://shopee.vn/Logitech-MX-Anywhere-3S-Silent-Wireless-Mouse-i.55192837.23192837465',
    'https://sv.shopee.vn/share-video/logitech-mx-anywhere-3s-23192837465',
    100000, NULL, 1, datetime('now'), datetime('now')
  ),
  (
    'dho_seed_logitech_tiktok', NULL, 'TIKTOK', '7493847561', '1729618273645519283',
    'logitech mx anywhere 3s silent wireless bluetooth mouse',
    'Logitech MX Anywhere 3S Silent Wireless Mouse',
    '/package-placeholder.svg', 1390000, 1990000, 'Logitech Official Mall', 1,
    4.9, 4410, 9.0,
    'https://shop.tiktok.com/view/product/1729618273645519283',
    'https://www.tiktok.com/@logitech.official/video/7396182736455192830',
    110000, NULL, 1, datetime('now'), datetime('now')
  );

INSERT OR IGNORE INTO deal_hunter_vouchers (
  id, scope_seller_id, platform, code, title, category_keyword, external_shop_id,
  discount_type, discount_value, max_discount_vnd, min_order_vnd, valid_until, is_active, created_at
) VALUES
  ('dhv_seed_shopee_mall12', NULL, 'SHOPEE', 'SPMALL12', 'SHOPEE MALL 12% OFF (MAX 100K)', '', '', 'PERCENT', 12, 100000, 500000, NULL, 1, datetime('now')),
  ('dhv_seed_shopee_video50', NULL, 'SHOPEE', 'SPVIDEO50K', 'SHOPEE VIDEO 50K EXTRA', '', '', 'FIXED', 50000, 50000, 300000, NULL, 1, datetime('now')),
  ('dhv_seed_tiktok_live15', NULL, 'TIKTOK', 'TTLIVE15', 'TIKTOK LIVE 15% OFF (MAX 120K)', '', '', 'PERCENT', 15, 120000, 500000, NULL, 1, datetime('now')),
  ('dhv_seed_tiktok_shop60', NULL, 'TIKTOK', 'TTSHOP60K', 'TIKTOK SHOPMALL 60K OFF', '', '', 'FIXED', 60000, 60000, 400000, NULL, 1, datetime('now'));

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0084_deal_hunter_multi_platform_v1');
