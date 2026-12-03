-- Migration 0070: Scam Risk Dot 2 Prep (SQLite/D1 Safe)
-- Pre-checked via PRAGMA table_info() on D1 production (03/12/2026):
-- 1) scam_identifier_reports already has last_reported_at; add missing Dot 2 sync tracking columns + NOT NULL DEFAULT 'REPORTED' status
-- 2) scam_sync_state add current_run_id
-- 3) risk_admin_overrides recreated cleanly (0 production rows) with shop_id + source + PRIMARY KEY (shop_id, id_hash, source)

ALTER TABLE scam_identifier_reports ADD COLUMN first_seen_at TEXT DEFAULT NULL;
ALTER TABLE scam_identifier_reports ADD COLUMN last_synced_at TEXT DEFAULT NULL;
ALTER TABLE scam_identifier_reports ADD COLUMN last_sync_run_id TEXT DEFAULT NULL;
ALTER TABLE scam_identifier_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'REPORTED';

ALTER TABLE scam_sync_state ADD COLUMN current_run_id TEXT DEFAULT NULL;

DROP TABLE IF EXISTS risk_admin_overrides;
CREATE TABLE IF NOT EXISTS risk_admin_overrides (
  shop_id TEXT NOT NULL DEFAULT '*',
  id_hash TEXT NOT NULL,
  id_type TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '*',
  action TEXT NOT NULL DEFAULT 'CLEARED',
  cleared_report_count INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT NULL,
  admin_id TEXT DEFAULT NULL,
  admin_name TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (shop_id, id_hash, source)
);
CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0070_scam_risk_dot2_prep');
