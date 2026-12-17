-- Migration 0113: Seller Event Webhooks and Delivery Logs
-- Safe, additive, idempotent DDL for Cloudflare D1 (47webdanganh).
-- All CREATE INDEX statements are strictly separated after CREATE TABLE (ISSUE-410).

CREATE TABLE IF NOT EXISTS seller_event_webhooks (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL UNIQUE,
  target_url TEXT NOT NULL,
  events_json TEXT NOT NULL DEFAULT '["order.paid"]',
  signing_secret_enc TEXT NOT NULL,
  signing_secret_prefix TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TEXT DEFAULT NULL,
  last_status_code INTEGER DEFAULT NULL,
  last_error TEXT DEFAULT NULL,
  last_delivered_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_event_webhook_logs (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_id TEXT NOT NULL,
  http_status INTEGER DEFAULT NULL,
  duration_ms INTEGER DEFAULT NULL,
  outcome TEXT NOT NULL,
  error_summary TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sewl_seller_created
  ON seller_event_webhook_logs (seller_id, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0113_seller_event_webhooks_v1');
