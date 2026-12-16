-- Migration 0112: Hot-Query Performance Indexes, Cross-Table X402/SePay Unique Guard & Sourcing Bot external_url
-- Safe, additive, idempotent DDL for Cloudflare D1 (`47webdanganh`).
-- Keep strictly in sync with `schema/d1_prod_schema.sql` and `scripts/verify-and-apply-d1-migrations.mjs` (Bộ 3 Đồng Bộ D1).

-- 1. Sourcing Bot EXTERNAL_LINK support (`[P1-28]`)
ALTER TABLE seller_sourcing_candidates ADD COLUMN external_url TEXT DEFAULT NULL;

-- 2. Prevent duplicate / double-spend tx_hash or SePay tx across billing cycles (`[P0-05]`)
CREATE UNIQUE INDEX IF NOT EXISTS uq_sbc_matched_tx
  ON seller_billing_cycles(matched_sepay_tx_id)
  WHERE matched_sepay_tx_id IS NOT NULL AND matched_sepay_tx_id != '';

-- 3. Hot-query composite & partial indexes eliminating Full Table Scans on D1 (`[P2-01]`)
CREATE INDEX IF NOT EXISTS idx_seller_codes_order_status
  ON seller_codes(order_id, status);

CREATE INDEX IF NOT EXISTS idx_ip_rate_limits_action_locked
  ON ip_rate_limits(action_type, locked_until);

CREATE INDEX IF NOT EXISTS idx_ip_rate_limits_last_attempt
  ON ip_rate_limits(last_attempt);

CREATE INDEX IF NOT EXISTS idx_seller_orders_escrow_due
  ON seller_orders(status, hold_until)
  WHERE deleted_at IS NULL AND released_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_pending_expires
  ON orders(status, payment_method, expires_at);

CREATE INDEX IF NOT EXISTS idx_orders_payment_status_method_expires
  ON orders(payment_status, payment_method, expires_at);

CREATE INDEX IF NOT EXISTS idx_sponsored_campaigns_status_ends
  ON sponsored_campaigns(status, ends_at);

CREATE INDEX IF NOT EXISTS idx_sellers_saas_tier_expires
  ON sellers(saas_plan_tier, saas_plan_expires_at);

CREATE INDEX IF NOT EXISTS idx_sdbs_delivery_expires
  ON seller_discord_bot_sessions(delivery_status, token_expires_at);

CREATE INDEX IF NOT EXISTS idx_voucher_redemptions_member_code
  ON voucher_redemptions(member_id, code);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0112_perf_indexes_and_x402_unique_v1');
