-- Migration 0111: Phase 10B — Auto-Shop Anti-Spam Onboarding Logs & Telegram Sourcing Bot API -> /api/mcp/seller
-- Verified PASS on node:sqlite & Cloudflare D1 (ISSUE-410 compliant, ISO-8601 UTC TEXT timestamps, 0 breaking changes)

CREATE TABLE IF NOT EXISTS seller_sourcing_configs (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL UNIQUE,
  supplier_id TEXT DEFAULT NULL,
  source_api_url TEXT NOT NULL,
  auth_type TEXT NOT NULL DEFAULT 'BEARER' CHECK (auth_type IN ('BEARER', 'API_KEY_HEADER', 'BASIC', 'NONE')),
  auth_header_name TEXT NOT NULL DEFAULT 'Authorization',
  credentials_encrypted TEXT DEFAULT NULL,
  credentials_prefix TEXT DEFAULT NULL,
  publish_mode TEXT NOT NULL DEFAULT 'APPROVAL_REQUIRED' CHECK (publish_mode IN ('APPROVAL_REQUIRED', 'AUTO_PUBLISH')),
  markup_type TEXT NOT NULL DEFAULT 'PERCENT' CHECK (markup_type IN ('PERCENT', 'FIXED')),
  markup_value REAL NOT NULL DEFAULT 15 CHECK (markup_value >= 0),
  min_margin_pct REAL NOT NULL DEFAULT 5 CHECK (min_margin_pct >= 0),
  max_unit_price_core INTEGER NOT NULL DEFAULT 5000000 CHECK (max_unit_price_core >= 1000),
  daily_publish_limit INTEGER NOT NULL DEFAULT 20 CHECK (daily_publish_limit >= 1 AND daily_publish_limit <= 200),
  default_category TEXT NOT NULL DEFAULT 'digital_service',
  default_delivery_type TEXT NOT NULL DEFAULT 'AUTO_VAULT' CHECK (default_delivery_type IN ('AUTO_VAULT', 'MANUAL_SERVICE', 'EXTERNAL_LINK')),
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
  admin_lock_reason TEXT DEFAULT NULL,
  last_synced_at TEXT DEFAULT NULL,
  last_sync_status TEXT DEFAULT NULL,
  last_sync_error TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_seller_sourcing_configs_enabled
  ON seller_sourcing_configs(is_enabled, admin_locked, updated_at);

CREATE TABLE IF NOT EXISTS seller_sourcing_candidates (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  config_id TEXT NOT NULL,
  external_item_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cost_core INTEGER NOT NULL CHECK (cost_core >= 0),
  sell_price_core INTEGER NOT NULL CHECK (sell_price_core >= 1000),
  stock_codes_encrypted TEXT DEFAULT NULL,
  stock_count INTEGER NOT NULL DEFAULT 0 CHECK (stock_count >= 0),
  category TEXT NOT NULL DEFAULT 'digital_service',
  delivery_type TEXT NOT NULL DEFAULT 'AUTO_VAULT',
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'APPROVED_PUBLISHED', 'AUTO_PUBLISHED', 'REJECTED', 'FAILED')),
  published_product_id TEXT DEFAULT NULL,
  telegram_chat_id TEXT DEFAULT NULL,
  telegram_message_id TEXT DEFAULT NULL,
  decision_by TEXT DEFAULT NULL,
  decision_at TEXT DEFAULT NULL,
  error_message TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(seller_id, config_id, external_item_id)
);

CREATE INDEX IF NOT EXISTS idx_seller_sourcing_candidates_seller_status
  ON seller_sourcing_candidates(seller_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_sourcing_candidates_seller_published_day
  ON seller_sourcing_candidates(seller_id, status, decision_at);

CREATE TABLE IF NOT EXISTS auto_shop_onboarding_logs (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  ip_hash TEXT DEFAULT NULL,
  device_hash TEXT DEFAULT NULL,
  requested_slug TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0 CHECK (risk_score >= 0 AND risk_score <= 100),
  risk_reasons_json TEXT NOT NULL DEFAULT '[]',
  decision TEXT NOT NULL CHECK (decision IN ('AUTO_APPROVED', 'QUEUED_REVIEW', 'BLOCKED_SPAM')),
  seller_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_auto_shop_logs_ip_time
  ON auto_shop_onboarding_logs(ip_hash, created_at);

CREATE INDEX IF NOT EXISTS idx_auto_shop_logs_device_time
  ON auto_shop_onboarding_logs(device_hash, created_at);

INSERT OR IGNORE INTO system_settings (key, value, updated_at)
VALUES ('sourcing_bot_global_enabled', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT OR IGNORE INTO system_settings (key, value, updated_at)
VALUES ('sourcing_bot_allow_auto_publish', 'true', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0111_ch10b_autoshop_and_sourcing_bot_v1');
