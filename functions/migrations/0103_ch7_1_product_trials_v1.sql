-- Migration 0103: Phase 7 Part B Wave 7.1 — One-Tap Product Trials (R2_PREVIEW 15MB & REMOTE_MCP_TRIAL)
-- Follows ISSUE-410 & Wave 7.1: Do NOT prematurely reference sellers.r2_used_bytes (added in Wave 7.5).

ALTER TABLE seller_product_digital_configs ADD COLUMN trial_mode TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE seller_product_digital_configs ADD COLUMN trial_duration_seconds INTEGER NOT NULL DEFAULT 900;
ALTER TABLE seller_product_digital_configs ADD COLUMN trial_max_calls INTEGER NOT NULL DEFAULT 3;
ALTER TABLE seller_product_digital_configs ADD COLUMN trial_daily_shop_quota INTEGER NOT NULL DEFAULT 20;
ALTER TABLE seller_product_digital_configs ADD COLUMN preview_r2_key TEXT DEFAULT NULL;
ALTER TABLE seller_product_digital_configs ADD COLUMN preview_file_name TEXT DEFAULT NULL;
ALTER TABLE seller_product_digital_configs ADD COLUMN preview_size_bytes INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS product_trial_grants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  buyer_member_id TEXT NOT NULL,
  trial_mode TEXT NOT NULL,
  trial_token TEXT DEFAULT NULL,
  trial_max_calls INTEGER NOT NULL DEFAULT 3,
  trial_calls_used INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ptg_product_buyer_unique
  ON product_trial_grants(product_id, buyer_member_id);

CREATE INDEX IF NOT EXISTS idx_ptg_seller_created
  ON product_trial_grants(seller_id, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0103_ch7_1_product_trials_v1');
