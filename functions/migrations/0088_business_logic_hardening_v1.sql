-- Migration 0088: Business Logic Hardening v1 (Wave 1 P0: BL-01..BL-12)
-- Idempotent additive columns & unique/hot indexes:
--   1. members.session_revoked_at: timestamp (ms) invalidating earlier stateless edge tokens on password change / reset / ban
--   2. sponsored_campaigns.current_term_paid_core: tracks active term spend separately from cumulative auto-renew total_paid_core
--   3. seller_momo_transactions.refund_request_id: idempotency guard for external MoMo refunds (BL-21 prep)
--   4. idx_members_username_lower_unique: prevents case/whitespace duplicate usernames
--   5. idx_giveaway_codes_unique_content: prevents async codes_pool self-healing from re-seeding claimed codes
--   6. idx_mission_sub_user_mission_created: hot index for mission recurrence & concurrency checks

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));

ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;
ALTER TABLE sponsored_campaigns ADD COLUMN current_term_paid_core INTEGER DEFAULT NULL;
ALTER TABLE seller_momo_transactions ADD COLUMN refund_request_id TEXT DEFAULT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_members_username_lower_unique
  ON members(LOWER(TRIM(username)))
  WHERE username IS NOT NULL AND TRIM(username) != '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_codes_unique_content
  ON giveaway_codes(giveaway_id, code_content);

CREATE INDEX IF NOT EXISTS idx_mission_sub_user_mission_created
  ON mission_submissions(mission_id, user_id, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0088_business_logic_hardening_v1');
