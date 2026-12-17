-- Migration 0086: Composite Indexes for Hot Storefront, Admin, Sync, Orders, Wallet & Chat Queries (Group 4)
-- Read/Audit only — ZERO business logic or SQL query changes; idempotent CREATE INDEX IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));

-- 1. Sync & Seller SePay Configs
CREATE INDEX IF NOT EXISTS idx_inventory_codes_created_at
  ON inventory_codes(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_sepay_enabled_seller
  ON seller_sepay_configs(is_enabled, seller_id);

-- 2. Games Listing & Distinct Category Filter
CREATE INDEX IF NOT EXISTS idx_games_active_last_code_release
  ON games(is_active, last_code_at DESC, release_date DESC);

CREATE INDEX IF NOT EXISTS idx_games_active_release_last_code
  ON games(is_active, release_date DESC, last_code_at DESC);

CREATE INDEX IF NOT EXISTS idx_games_active_rating_codes
  ON games(is_active, rating DESC, active_codes_count DESC);

CREATE INDEX IF NOT EXISTS idx_games_active_category_status
  ON games(is_active, category, status);

-- 3. Store Products & Platform Products Catalog
CREATE INDEX IF NOT EXISTS idx_store_products_active_created
  ON store_products(is_active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_store_products_active_sold_created
  ON store_products(is_active, sold_count DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_active_industry_created
  ON products(is_active, industry_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_products_active_category_created
  ON products(is_active, category_id, created_at DESC);

-- 4. Sellers & Seller Products Moderation / Storefront Queries
CREATE INDEX IF NOT EXISTS idx_sellers_deleted_created
  ON sellers(deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sellers_status_deleted_created
  ON sellers(status, deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_products_seller_status_del_created
  ON seller_products(seller_id, status, deleted_at, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_products_status_del_created
  ON seller_products(status, deleted_at, created_at DESC);

-- 5. Orders & Seller Orders History / Admin Listing
CREATE INDEX IF NOT EXISTS idx_orders_member_created
  ON orders(member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_created_at
  ON orders(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_orders_supplier_created
  ON seller_orders(supplier_seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_orders_deleted_created
  ON seller_orders(deleted_at, created_at DESC);

-- 6. Wallet Transactions (Member History, Admin Ledger & KPI Summary)
CREATE INDEX IF NOT EXISTS idx_wallet_tx_member_created
  ON wallet_transactions(member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_tx_email_created
  ON wallet_transactions(member_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_tx_created_at
  ON wallet_transactions(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_wallet_tx_type_status_created
  ON wallet_transactions(type, status, created_at DESC);

-- 7. Security Audit Logs (554+ rows — largest active table in 47webdanganh)
CREATE INDEX IF NOT EXISTS idx_security_logs_action_created
  ON security_logs(action, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_logs_created_at
  ON security_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_security_logs_target_created
  ON security_logs(target_id, created_at DESC);

-- 8. Messaging Rate-Limit & Inbox Channel Queries
CREATE INDEX IF NOT EXISTS idx_chat_msg_sender_created
  ON chat_messages(sender_member_id, created_at, message_type);

CREATE INDEX IF NOT EXISTS idx_chat_conv_seller_channel_time
  ON chat_conversations(seller_id, channel_type, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_conv_buyer_channel_time
  ON chat_conversations(buyer_member_id, channel_type, last_message_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0086_hot_query_composite_indexes');
