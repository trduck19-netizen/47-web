-- Migration 0097: Wave 4.3 — Standing Sealed-Floor Auto-RFQ (<50ms, 0-polling)
-- Strictly separate CREATE INDEX after ALTER TABLE per ISSUE-410.

ALTER TABLE seller_products ADD COLUMN rfq_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE seller_products ADD COLUMN rfq_floor_price_core INTEGER DEFAULT NULL;
ALTER TABLE seller_products ADD COLUMN rfq_min_qty INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_seller_products_rfq_active
  ON seller_products(rfq_enabled, status, deleted_at, is_paused, price_core);
