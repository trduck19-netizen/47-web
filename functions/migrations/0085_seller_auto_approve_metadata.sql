-- ============================================================================
-- Migration 0085: Seller Auto-Approve Metadata (Group 1 — 11/12/2026)
-- - Adds nullable audit metadata columns on `sellers`:
--   * approval_mode ('AUTO' | 'MANUAL' | NULL)
--   * auto_approved_at (ISO-8601 timestamp | NULL)
--   * auto_approved_risk_score (INTEGER | NULL)
-- - Preserves all existing sellers (including Pine Game Store) untouched.
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));

ALTER TABLE sellers ADD COLUMN approval_mode TEXT DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN auto_approved_at TEXT DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN auto_approved_risk_score INTEGER DEFAULT NULL;

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0085_seller_auto_approve_metadata');
