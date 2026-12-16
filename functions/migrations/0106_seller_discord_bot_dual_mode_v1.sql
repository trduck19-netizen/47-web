-- Migration 0106: Dual-Mode Serverless Discord Sales Bot (Mode 1: Platform Shared + /link-shop, Mode 2: Per-Shop BYO Bot)
-- Zero ALTER TABLE on existing hot tables (seller_orders, sellers, members, seller_disputes).
-- All CREATE INDEX statements strictly separated after CREATE TABLE (ISSUE-410).

CREATE TABLE IF NOT EXISTS seller_discord_bots (
  seller_id TEXT PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'PLATFORM_SHARED' CHECK (mode IN ('PLATFORM_SHARED', 'BYO_BOT', 'BOTH')),
  bot_public_id TEXT UNIQUE DEFAULT NULL,
  application_id TEXT UNIQUE DEFAULT NULL,
  public_key TEXT UNIQUE DEFAULT NULL,
  bot_token_encrypted TEXT DEFAULT NULL,
  bot_token_hash TEXT UNIQUE DEFAULT NULL,
  bot_token_prefix TEXT DEFAULT NULL,
  bot_username TEXT DEFAULT NULL,
  is_enabled INTEGER NOT NULL DEFAULT 1,
  approval_status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
  approval_note TEXT DEFAULT NULL,
  approved_by TEXT DEFAULT NULL,
  approved_at TEXT DEFAULT NULL,
  admin_locked INTEGER NOT NULL DEFAULT 0,
  admin_lock_reason TEXT DEFAULT NULL,
  admin_locked_by TEXT DEFAULT NULL,
  admin_locked_at TEXT DEFAULT NULL,
  default_lang TEXT NOT NULL DEFAULT 'vi' CHECK (default_lang IN ('vi', 'en', 'zh', 'th', 'lo', 'ru')),
  welcome_message_vi TEXT DEFAULT NULL,
  welcome_message_en TEXT DEFAULT NULL,
  support_contact TEXT DEFAULT NULL,
  owner_webhook_url_encrypted TEXT DEFAULT NULL,
  owner_webhook_prefix TEXT DEFAULT NULL,
  notify_new_order INTEGER NOT NULL DEFAULT 1,
  notify_low_stock INTEGER NOT NULL DEFAULT 1,
  notify_new_dispute INTEGER NOT NULL DEFAULT 1,
  commands_synced_at TEXT DEFAULT NULL,
  last_interaction_at TEXT DEFAULT NULL,
  last_error TEXT DEFAULT NULL,
  total_bot_orders INTEGER NOT NULL DEFAULT 0,
  total_bot_revenue_vnd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_discord_guild_links (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  guild_id TEXT NOT NULL UNIQUE,
  guild_name TEXT DEFAULT NULL,
  channel_id TEXT DEFAULT NULL,
  panel_message_id TEXT DEFAULT NULL,
  bot_mode TEXT NOT NULL DEFAULT 'PLATFORM_SHARED' CHECK (bot_mode IN ('PLATFORM_SHARED', 'BYO_BOT')),
  linked_by_discord_user_id TEXT NOT NULL,
  linked_at TEXT NOT NULL DEFAULT (datetime('now')),
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS seller_discord_link_tokens (
  token_hash TEXT PRIMARY KEY,
  token_prefix TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  created_by_member_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT DEFAULT NULL,
  used_guild_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_discord_bot_sessions (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  parent_order_id TEXT NOT NULL,
  order_id TEXT NOT NULL UNIQUE,
  order_code TEXT NOT NULL,
  bot_mode TEXT NOT NULL CHECK (bot_mode IN ('PLATFORM_SHARED', 'BYO_BOT')),
  application_id TEXT NOT NULL,
  discord_user_id TEXT NOT NULL,
  guild_id TEXT DEFAULT NULL,
  channel_id TEXT DEFAULT NULL,
  interaction_token_encrypted TEXT DEFAULT NULL,
  token_expires_at TEXT NOT NULL,
  x402_pending_tx_hash TEXT DEFAULT NULL,
  dispute_id TEXT DEFAULT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (delivery_status IN ('PENDING', 'DELIVERED_EPHEMERAL', 'DELIVERED_DM', 'EXPIRED_WEB_ONLY', 'CANCELLED_EXPIRED')),
  delivered_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_discord_bot_updates (
  bot_scope_key TEXT NOT NULL,
  interaction_id TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (bot_scope_key, interaction_id)
);

CREATE INDEX IF NOT EXISTS idx_sdgl_seller_active ON seller_discord_guild_links(seller_id, is_active);
CREATE INDEX IF NOT EXISTS idx_sdlt_seller_expires ON seller_discord_link_tokens(seller_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_sdbs_parent_order ON seller_discord_bot_sessions(parent_order_id);
CREATE INDEX IF NOT EXISTS idx_sdbs_user_created ON seller_discord_bot_sessions(discord_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sdbs_order_code ON seller_discord_bot_sessions(order_code);

INSERT OR IGNORE INTO system_settings (key, value, updated_at)
VALUES
  ('seller_discord_bot_global_enabled', 'true', datetime('now')),
  ('seller_discord_bot_require_approval', 'true', datetime('now')),
  ('seller_discord_byo_require_pro', 'false', datetime('now'));

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0106_seller_discord_bot_dual_mode_v1');
