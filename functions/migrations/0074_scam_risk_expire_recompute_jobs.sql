-- Migration 0074: Atomic Scam Risk EXPIRE Audit Binding & Resumable Recompute Jobs
-- Adds expire audit columns on scam_identifier_reports and durable job table
-- scam_expire_recompute_jobs to guarantee atomic status+audit commits and resumable recompute.

ALTER TABLE scam_identifier_reports ADD COLUMN expire_audit_id TEXT DEFAULT NULL;
ALTER TABLE scam_identifier_reports ADD COLUMN expired_at TEXT DEFAULT NULL;
ALTER TABLE scam_identifier_reports ADD COLUMN expired_by TEXT DEFAULT NULL;
ALTER TABLE scam_identifier_reports ADD COLUMN expire_reason TEXT DEFAULT NULL;

CREATE TABLE IF NOT EXISTS scam_expire_recompute_jobs (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL UNIQUE,
  id_hash TEXT NOT NULL,
  id_type TEXT NOT NULL,
  source TEXT NOT NULL,
  audit_log_id TEXT NOT NULL,
  actor_id TEXT DEFAULT NULL,
  actor_name TEXT DEFAULT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
  target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
  completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
  failed_sellers_json TEXT NOT NULL DEFAULT '[]',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_serj_status_updated
  ON scam_expire_recompute_jobs(status, updated_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0074_scam_risk_expire_recompute_jobs');
