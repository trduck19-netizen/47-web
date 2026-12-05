-- ============================================================================
-- Migration 0077: Self-Serve Sponsored Slots & Daily Auction System (v1)
-- Covers all 3 zones (FLASH_SALE_TOP, CATEGORY_SEARCH_TOP, FEATURED_STORES_STRIP),
-- Fixed Packages (1/3/7/30d), Daily Auctions (Escrow Hold + 100% Outbid Refund),
-- Dual-Wallet Support, Domain Allowlist, 30m Dedup Analytics & Ad Vouchers.
-- ============================================================================

-- 1. Zone Pricing & Capacity Configuration
CREATE TABLE IF NOT EXISTS sponsored_zones_config (
  zone_id TEXT PRIMARY KEY,
  name_vi TEXT NOT NULL,
  name_en TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  sale_mode TEXT NOT NULL DEFAULT 'HYBRID_BOTH', -- FIXED_ONLY | AUCTION_ONLY | HYBRID_BOTH
  max_slots INTEGER NOT NULL DEFAULT 4,
  max_slots_per_advertiser INTEGER NOT NULL DEFAULT 2,
  base_daily_core INTEGER NOT NULL DEFAULT 50000,
  auction_floor_core INTEGER NOT NULL DEFAULT 40000,
  min_bid_step_core INTEGER NOT NULL DEFAULT 5000,
  package_discounts_json TEXT NOT NULL DEFAULT '{"1":0,"3":5,"7":12,"30":25}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO sponsored_zones_config (
  zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
  base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json
) VALUES
  ('FLASH_SALE_TOP', 'Top Flash Sale Trang Chủ', 'Homepage Flash Sale Top', 1, 'HYBRID_BOTH', 4, 2, 60000, 50000, 5000, '{"1":0,"3":5,"7":12,"30":25}'),
  ('CATEGORY_SEARCH_TOP', 'Top Kệ Ngành Hàng & Tìm Kiếm', 'Category Shelf & Search Top', 1, 'HYBRID_BOTH', 4, 2, 45000, 35000, 5000, '{"1":0,"3":5,"7":12,"30":25}'),
  ('FEATURED_STORES_STRIP', 'Dải Gian Hàng & Đối Tác Nổi Bật', 'Featured Stores & Partners Strip', 1, 'HYBRID_BOTH', 6, 2, 50000, 40000, 5000, '{"1":0,"3":5,"7":12,"30":25}');

-- 2. Sponsored Campaigns (Internal Shops & External Partners)
CREATE TABLE IF NOT EXISTS sponsored_campaigns (
  id TEXT PRIMARY KEY,
  advertiser_type TEXT NOT NULL, -- INTERNAL_SHOP | EXTERNAL_PARTNER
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
  purchase_mode TEXT NOT NULL DEFAULT 'FIXED', -- FIXED | AUCTION | ADMIN_GRANT
  wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE', -- MEMBER_CORE | SELLER_REVENUE | ADMIN_GRANT
  duration_days INTEGER NOT NULL DEFAULT 1,
  daily_rate_core INTEGER NOT NULL DEFAULT 0,
  total_paid_core INTEGER NOT NULL DEFAULT 0,
  voucher_code TEXT NOT NULL DEFAULT '',
  discount_core INTEGER NOT NULL DEFAULT 0,
  moderation_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW', -- PENDING_REVIEW | APPROVED | REJECTED
  ai_safety_score INTEGER NOT NULL DEFAULT 0,
  ai_review_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'SCHEDULED', -- SCHEDULED | ACTIVE | PAUSED_OOS | COMPLETED | CANCELLED_REFUNDED | FORFEITED_VIOLATION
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

CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_zone_status
  ON sponsored_campaigns(zone_id, status, moderation_status, daily_rate_core DESC);
CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_owner
  ON sponsored_campaigns(owner_member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_seller
  ON sponsored_campaigns(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_domain
  ON sponsored_campaigns(ext_domain, status);

-- 3. Daily Auction Bids (Escrow Hold + Auto Settlement + 100% Outbid Refund)
CREATE TABLE IF NOT EXISTS sponsored_auction_bids (
  id TEXT PRIMARY KEY,
  auction_date TEXT NOT NULL, -- YYYY-MM-DD (Vietnam UTC+7)
  zone_id TEXT NOT NULL,
  target_industry_id TEXT NOT NULL DEFAULT '',
  campaign_id TEXT NOT NULL,
  owner_member_id TEXT NOT NULL,
  seller_id TEXT,
  wallet_source TEXT NOT NULL DEFAULT 'MEMBER_CORE',
  bid_amount_core INTEGER NOT NULL DEFAULT 0,
  hold_status TEXT NOT NULL DEFAULT 'HELD', -- HELD | SETTLED_WIN | REFUNDED_OUTBID | CANCELLED | FORFEITED
  rank_final INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  settled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_sponsored_bids_date_zone
  ON sponsored_auction_bids(auction_date, zone_id, target_industry_id, hold_status, bid_amount_core DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_sponsored_bids_owner
  ON sponsored_auction_bids(owner_member_id, auction_date DESC);

-- 4. External Partner Domain Allowlist / Blocklist
CREATE TABLE IF NOT EXISTS sponsored_external_domain_allowlist (
  domain TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'ALLOWED', -- ALLOWED | BLOCKED
  approved_by TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 5. Anti-F5 Click & Impression Deduplication (30m Window, Pruned > 7d)
CREATE TABLE IF NOT EXISTS sponsored_click_dedup_logs (
  dedup_key TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL,
  event_type TEXT NOT NULL, -- impression | click
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sponsored_dedup_created
  ON sponsored_click_dedup_logs(created_at);

-- 6. Promotional Ad Vouchers (Admin-Issued Discounts for Sponsored Slots)
CREATE TABLE IF NOT EXISTS sponsored_ad_vouchers (
  code TEXT PRIMARY KEY,
  discount_pct INTEGER NOT NULL DEFAULT 10,
  max_discount_core INTEGER NOT NULL DEFAULT 100000,
  min_order_core INTEGER NOT NULL DEFAULT 0,
  max_uses INTEGER NOT NULL DEFAULT 100,
  used_count INTEGER NOT NULL DEFAULT 0,
  allowed_advertiser_type TEXT NOT NULL DEFAULT 'ALL', -- ALL | INTERNAL_SHOP | EXTERNAL_PARTNER
  is_active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0077_sponsored_slots_and_auctions_v1');
