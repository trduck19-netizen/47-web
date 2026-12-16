-- Migration 0109: 10 Canonical Digital Categories SSOT + Seller Payment Country Flags (v1.2 Final)
-- Safe backward-compatible DDL on `sellers` (ISSUE-410: CREATE INDEX strictly AFTER ALTER TABLE)

ALTER TABLE sellers ADD COLUMN payment_country_mode TEXT NOT NULL DEFAULT 'AUTO';
ALTER TABLE sellers ADD COLUMN payment_country_primary TEXT DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN payment_country_admin_lock INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sellers ADD COLUMN payment_country_lock_reason TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_sellers_payment_country_mode
  ON sellers(payment_country_mode);

INSERT OR IGNORE INTO schema_migrations (id)
  VALUES ('0109_digital_categories_and_payment_country_v1');
