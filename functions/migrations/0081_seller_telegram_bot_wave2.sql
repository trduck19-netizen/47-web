-- Migration 0081: Seller Telegram Bot Wave 2
-- 1. Per-chat D1 sliding-window rate limit columns on seller_telegram_customers (§4(d))
-- 2. Owner in-chat stock import session table seller_telegram_owner_sessions (Wave 2.2: /stock & /stock_block)
-- 3. Out-of-stock buyer restock watch table seller_telegram_stock_watches (Wave 2.3: "Notify me when back in stock")

ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_started_at TEXT DEFAULT NULL;
ALTER TABLE seller_telegram_customers ADD COLUMN rate_window_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS seller_telegram_owner_sessions (
  seller_id TEXT NOT NULL,
  telegram_chat_id TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (action_type IN ('STOCK_LINES', 'STOCK_BLOCK')),
  target_product_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (seller_id, telegram_chat_id)
);

CREATE INDEX IF NOT EXISTS idx_stos_expires
  ON seller_telegram_owner_sessions(expires_at);

CREATE TABLE IF NOT EXISTS seller_telegram_stock_watches (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  telegram_user_id TEXT NOT NULL,
  telegram_chat_id TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'vi' CHECK (lang IN ('vi', 'en')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'NOTIFIED', 'CANCELLED')),
  notified_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(seller_id, product_id, telegram_user_id)
);

CREATE INDEX IF NOT EXISTS idx_stsw_seller_product_status
  ON seller_telegram_stock_watches(seller_id, product_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_stsw_seller_user
  ON seller_telegram_stock_watches(seller_id, telegram_user_id, status);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0081_seller_telegram_bot_wave2');
