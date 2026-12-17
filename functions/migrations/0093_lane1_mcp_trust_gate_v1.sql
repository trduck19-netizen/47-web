-- 0093_lane1_mcp_trust_gate_v1.sql
-- MCP Seller Trust Gate & Soft-Quarantine columns on sellers (Phase 2 Wave 2.2)
-- Rule ISSUE-410: ALTER TABLE statements precede CREATE INDEX statements.

ALTER TABLE sellers ADD COLUMN mcp_eligible INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sellers ADD COLUMN mcp_quarantined_until TEXT;

CREATE INDEX IF NOT EXISTS idx_sellers_mcp_eligible ON sellers(mcp_eligible, status, deleted_at);

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0093_lane1_mcp_trust_gate_v1');
