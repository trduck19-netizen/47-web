-- Migration 0107: API Key Device Limit v1 (Seller max_devices default 1 + seller_api_key_devices tracking)
-- Safe idempotent D1 migration: ALTER TABLE separated from CREATE INDEX (ISSUE-410)
-- Existing keys keep their configured max_devices; new keys default to 1 (flexible 1..50).

ALTER TABLE seller_api_keys ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS seller_api_key_devices (
  id TEXT PRIMARY KEY,
  key_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  device_id TEXT NOT NULL DEFAULT '',
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_blocked INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sak_dev_key ON seller_api_key_devices(key_id);
CREATE INDEX IF NOT EXISTS idx_sak_dev_key_ip_dev ON seller_api_key_devices(key_id, ip_address, device_id);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0107_api_key_device_limit_v1');
