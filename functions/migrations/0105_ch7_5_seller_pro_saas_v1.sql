-- Migration 0105: Seller Pro SaaS B2B (Phase 7 Part B — Wave 7.5 / Template 10E)
-- Keeps 0% order commission & Platform Wallet OFF; adds per-seller R2 storage quotas,
-- PRO ad voucher owner locking (target_seller_id), and independent B2B SaaS invoice tracking.

ALTER TABLE sellers ADD COLUMN saas_plan_tier TEXT NOT NULL DEFAULT 'FREE';
ALTER TABLE sellers ADD COLUMN saas_plan_expires_at TEXT DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN r2_quota_bytes INTEGER NOT NULL DEFAULT 209715200;
ALTER TABLE sellers ADD COLUMN r2_used_bytes INTEGER NOT NULL DEFAULT 0;

UPDATE sellers
SET r2_used_bytes = COALESCE(
      (SELECT SUM(file_size_bytes) FROM seller_product_releases
       WHERE seller_id = sellers.id AND status != 'DELETED'),
      0
    ) + COALESCE(
      (SELECT SUM(preview_size_bytes) FROM seller_product_digital_configs
       WHERE seller_id = sellers.id),
      0
    );

ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_sponsored_ad_vouchers_target_seller ON sponsored_ad_vouchers(target_seller_id);

CREATE TABLE IF NOT EXISTS seller_saas_invoices (
  id TEXT PRIMARY KEY,
  invoice_code TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  owner_member_id TEXT NOT NULL,
  plan_tier TEXT NOT NULL DEFAULT 'PRO',
  duration_days INTEGER NOT NULL DEFAULT 30,
  amount_vnd INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  sepay_tx_id TEXT DEFAULT NULL,
  issued_voucher_code TEXT DEFAULT NULL,
  paid_at TEXT DEFAULT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ssi_invoice_code_unique ON seller_saas_invoices(invoice_code);
CREATE INDEX IF NOT EXISTS idx_ssi_seller_status ON seller_saas_invoices(seller_id, status, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0105_ch7_5_seller_pro_saas_v1');
