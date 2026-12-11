-- Migration 0087: Audit Hot Query Composite & Expression Indexes (P2-9, P2-10, LOW-2)
-- Idempotent CREATE INDEX IF NOT EXISTS eliminating TEMP B-TREE / FULL SCAN on:
--   1. Sub-shop storefront product listing (COALESCE(is_featured, 0) DESC, created_at DESC)
--   2. Deal Hunter public active vouchers (is_active, scope_seller_id, discount_value DESC)
--   3. Deal Hunter public curated offers (is_active, scope_seller_id, listed_price_vnd ASC)
--   4. Deal Hunter admin recent clicks (created_at DESC)
--   5. Deal Hunter admin recent conversions (created_at DESC)
--   6. Deal Hunter buyer my-cashback conversions (buyer_member_id, created_at DESC)

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));

CREATE INDEX IF NOT EXISTS idx_seller_products_storefront_featured_created
  ON seller_products(seller_id, status, deleted_at, COALESCE(is_featured, 0) DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dh_vouchers_active_scope_discount
  ON deal_hunter_vouchers(is_active, scope_seller_id, discount_value DESC);

CREATE INDEX IF NOT EXISTS idx_dh_offers_active_scope_price
  ON deal_hunter_curated_offers(is_active, scope_seller_id, listed_price_vnd ASC);

CREATE INDEX IF NOT EXISTS idx_dh_clicks_created
  ON deal_hunter_clicks(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dh_conv_created
  ON deal_hunter_conversions(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dh_conv_buyer_created
  ON deal_hunter_conversions(buyer_member_id, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0087_audit_hot_indexes_v1');
