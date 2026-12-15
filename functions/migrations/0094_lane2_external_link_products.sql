-- Migration 0094 (Lane 2 Chặng 6): External Link Marketplace Products (EXTERNAL_LINK)
ALTER TABLE seller_products ADD COLUMN external_url TEXT;
ALTER TABLE seller_products ADD COLUMN external_platform TEXT;
ALTER TABLE seller_products ADD COLUMN external_domain TEXT;
ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status
  ON seller_products(external_platform, status);

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0094_lane2_external_link_products');
