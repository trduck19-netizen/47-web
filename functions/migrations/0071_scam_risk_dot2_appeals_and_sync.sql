-- Migration 0071: Scam Risk Dot 2 Appeals, 1/24h Seller Refresh & Sync Lifecycle

CREATE TABLE IF NOT EXISTS shop_risk_appeals (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  queue_id TEXT DEFAULT NULL,
  risk_tier_snapshot TEXT NOT NULL,
  risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  evidence_url TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'APPEALED',
  sla_deadline_at TEXT NOT NULL,
  admin_id TEXT DEFAULT NULL,
  admin_name TEXT DEFAULT NULL,
  admin_note TEXT DEFAULT NULL,
  resolved_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);

ALTER TABLE shop_risk_assessments ADD COLUMN last_seller_refresh_at TEXT DEFAULT NULL;

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0071_scam_risk_dot2_appeals_and_sync');
