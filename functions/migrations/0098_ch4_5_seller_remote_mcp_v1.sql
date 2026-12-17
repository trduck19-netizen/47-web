-- Migration 0098: Wave 4.5 — Seller Remote MCP Bridge (seller_mcp_endpoints + seller_mcp_call_logs)
-- Strictly separate CREATE UNIQUE INDEX / CREATE INDEX after CREATE TABLE per ISSUE-410.
-- NOTE: Do NOT place UNIQUE on seller_mcp_call_logs.idempotency_key (retries log multiple attempts).

CREATE TABLE IF NOT EXISTS seller_mcp_endpoints (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  secret_encrypted TEXT NOT NULL,
  enabled_capabilities TEXT NOT NULL DEFAULT '["INVENTORY","LIVENESS","PROVISION","REVOKE"]',
  status TEXT NOT NULL DEFAULT 'PENDING',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TEXT,
  last_verified_at TEXT,
  last_sync_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_mcp_endpoints_seller_unique
  ON seller_mcp_endpoints(seller_id);

CREATE TABLE IF NOT EXISTS seller_mcp_call_logs (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  order_id TEXT,
  http_status INTEGER,
  duration_ms INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  error_summary TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_created
  ON seller_mcp_call_logs(seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_idem
  ON seller_mcp_call_logs(seller_id, idempotency_key);
