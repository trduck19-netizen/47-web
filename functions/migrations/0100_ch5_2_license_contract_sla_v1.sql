-- Migration 0100: Phase 5 Wave 5.2 — License Metadata, Order Contract Snapshot, SLA on seller_disputes & IP Copyright Reports
-- Follows ISSUE-410 & Wave 5.2: Do NOT duplicate column warranty_hours, do NOT create duplicate table order_disputes.

ALTER TABLE seller_products ADD COLUMN license_type TEXT NOT NULL DEFAULT 'PERSONAL';
ALTER TABLE seller_products ADD COLUMN artifact_format TEXT DEFAULT NULL;
ALTER TABLE seller_products ADD COLUMN refund_policy_code TEXT NOT NULL DEFAULT 'REPLACE_ON_DEFECT';
ALTER TABLE seller_products ADD COLUMN compatibility_tags_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE sellers ADD COLUMN seller_kyc_tier TEXT NOT NULL DEFAULT 'BASIC';

ALTER TABLE seller_orders ADD COLUMN contract_snapshot_json TEXT DEFAULT NULL;

ALTER TABLE seller_disputes ADD COLUMN seller_sla_deadline_at TEXT DEFAULT NULL;
ALTER TABLE seller_disputes ADD COLUMN sla_breached_at TEXT DEFAULT NULL;
ALTER TABLE seller_disputes ADD COLUMN evidence_json TEXT DEFAULT NULL;
ALTER TABLE seller_disputes ADD COLUMN resolution_action TEXT DEFAULT NULL;

CREATE TABLE IF NOT EXISTS ip_copyright_reports (
  id TEXT PRIMARY KEY,
  reporter_member_id TEXT DEFAULT NULL,
  reporter_email TEXT NOT NULL,
  product_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  claim_type TEXT NOT NULL DEFAULT 'IP_COPYRIGHT_REPORT',
  evidence_url TEXT DEFAULT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  resolved_by TEXT DEFAULT NULL,
  resolution_note TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seller_disputes_sla_open
  ON seller_disputes(status, seller_sla_deadline_at);

CREATE INDEX IF NOT EXISTS idx_ip_copyright_reports_status
  ON ip_copyright_reports(status, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0100_ch5_2_license_contract_sla_v1');
