-- Migration 0114: Seller Telegram Bot 6-Language Columns and Interactive Checkout Sessions
-- Safe additive ALTER TABLE ADD COLUMN only (zero DROP/RENAME TABLE; preserves legacy vi/en CHECK columns).
-- All CREATE INDEX statements are strictly separated after CREATE TABLE / ALTER TABLE (ISSUE-410).

ALTER TABLE seller_telegram_bots ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'));
ALTER TABLE seller_telegram_bots ADD COLUMN checkout_mode TEXT NOT NULL DEFAULT 'HYBRID_CHAT_FIRST';

ALTER TABLE seller_telegram_customers ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'));
ALTER TABLE seller_telegram_customers ADD COLUMN saved_shipping_address_json TEXT DEFAULT NULL;

ALTER TABLE seller_telegram_stock_watches ADD COLUMN lang_code TEXT DEFAULT NULL CHECK (lang_code IS NULL OR lang_code IN ('vi','en','zh','th','lo','ru'));

CREATE TABLE IF NOT EXISTS seller_telegram_checkout_sessions (
  seller_id TEXT NOT NULL,
  telegram_chat_id TEXT NOT NULL,
  telegram_user_id TEXT NOT NULL,
  step TEXT NOT NULL,
  product_id TEXT NOT NULL,
  variant_index INTEGER DEFAULT NULL,
  variant_label TEXT DEFAULT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  buyer_note TEXT DEFAULT NULL,
  shipping_address_json TEXT DEFAULT NULL,
  voucher_code TEXT DEFAULT NULL,
  pending_order_id TEXT DEFAULT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (seller_id, telegram_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_stcs_expires
  ON seller_telegram_checkout_sessions (expires_at);

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0114_seller_telegram_bot_6lang_and_checkout');
