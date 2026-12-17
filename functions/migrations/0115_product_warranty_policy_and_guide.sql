-- Migration 0115: Per-Product Warranty Policy and Usage Guide Text
-- Safe, additive DDL for Cloudflare D1 (47webdanganh).

ALTER TABLE seller_products ADD COLUMN warranty_policy_text TEXT DEFAULT NULL;
ALTER TABLE seller_products ADD COLUMN usage_guide_text TEXT DEFAULT NULL;

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0115_product_warranty_policy_and_guide');
