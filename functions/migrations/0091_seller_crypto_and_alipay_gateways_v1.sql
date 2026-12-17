-- 0091_seller_crypto_and_alipay_gateways_v1.sql
-- Direct Cryptocurrency payment gateways (Crypto: NOWPayments / OxaPay / Binance Pay)
-- and China Alipay gateways (Stripe Alipay / Antom Alipay+ / Alipay CN) per Store (Zero Platform Custody).
-- All tables are completely independent from seller_sepay_configs / seller_momo_config / platform_wallet_enabled.

CREATE TABLE IF NOT EXISTS seller_crypto_config (
  seller_id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
  merchant_id TEXT NOT NULL DEFAULT '',
  api_key_encrypted TEXT DEFAULT NULL,
  api_key_prefix TEXT DEFAULT NULL,
  ipn_secret_encrypted TEXT DEFAULT NULL,
  ipn_secret_prefix TEXT DEFAULT NULL,
  public_key_encrypted TEXT DEFAULT NULL,
  public_key_prefix TEXT DEFAULT NULL,
  accepted_currencies TEXT NOT NULL DEFAULT 'USDTTRC20,USDTBEP20,USDTSOL,USDC,BTC',
  settlement_currency TEXT NOT NULL DEFAULT 'USD',
  min_order_usd REAL NOT NULL DEFAULT 2.0,
  underpaid_tolerance_pct REAL NOT NULL DEFAULT 0.0,
  environment TEXT NOT NULL DEFAULT 'sandbox',
  is_active INTEGER NOT NULL DEFAULT 0,
  admin_locked INTEGER NOT NULL DEFAULT 0,
  admin_lock_reason TEXT DEFAULT NULL,
  connection_verified INTEGER NOT NULL DEFAULT 0,
  last_verified_at TEXT DEFAULT NULL,
  last_webhook_at TEXT DEFAULT NULL,
  unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
  unauth_fail_window_started_at TEXT DEFAULT NULL,
  fee_debt_core INTEGER NOT NULL DEFAULT 0,
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_volume_vnd INTEGER NOT NULL DEFAULT 0,
  total_fee_vnd INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_crypto_payment_sessions (
  session_key TEXT PRIMARY KEY,
  parent_order_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
  order_ref TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL DEFAULT 0,
  amount_usd_cents INTEGER NOT NULL DEFAULT 0,
  fx_rate_vnd_per_usd REAL NOT NULL DEFAULT 25500,
  fx_spread_pct REAL NOT NULL DEFAULT 0.5,
  pay_currency TEXT NOT NULL DEFAULT 'USDTTRC20',
  pay_amount_crypto TEXT DEFAULT NULL,
  pay_address TEXT DEFAULT NULL,
  pay_url TEXT NOT NULL,
  qr_code_url TEXT DEFAULT NULL,
  deeplink TEXT DEFAULT NULL,
  provider_payment_id TEXT DEFAULT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_scps_expires ON seller_crypto_payment_sessions(expires_at);

CREATE TABLE IF NOT EXISTS seller_crypto_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT DEFAULT NULL,
  parent_order_id TEXT DEFAULT NULL,
  shop_id TEXT NOT NULL,
  buyer_member_id TEXT DEFAULT NULL,
  provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
  amount_vnd INTEGER NOT NULL DEFAULT 0,
  expected_usd_cents INTEGER NOT NULL DEFAULT 0,
  paid_usd_cents INTEGER NOT NULL DEFAULT 0,
  pay_currency TEXT DEFAULT NULL,
  pay_amount_crypto TEXT DEFAULT NULL,
  tx_hash TEXT DEFAULT NULL,
  gateway_trans_id TEXT NOT NULL,
  gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  exception_code TEXT DEFAULT NULL,
  raw_payload_hash TEXT DEFAULT NULL,
  seller_resolution_note TEXT DEFAULT NULL,
  resolved_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, gateway_trans_id)
);
CREATE INDEX IF NOT EXISTS idx_sct_shop_time ON seller_crypto_transactions(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sct_order ON seller_crypto_transactions(order_id);

CREATE TABLE IF NOT EXISTS seller_alipay_config (
  seller_id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
  app_id TEXT NOT NULL DEFAULT '',
  merchant_id TEXT NOT NULL DEFAULT '',
  private_key_encrypted TEXT DEFAULT NULL,
  private_key_prefix TEXT DEFAULT NULL,
  public_key_encrypted TEXT DEFAULT NULL,
  public_key_prefix TEXT DEFAULT NULL,
  webhook_secret_encrypted TEXT DEFAULT NULL,
  webhook_secret_prefix TEXT DEFAULT NULL,
  settlement_currency TEXT NOT NULL DEFAULT 'CNY',
  environment TEXT NOT NULL DEFAULT 'sandbox',
  is_active INTEGER NOT NULL DEFAULT 0,
  admin_locked INTEGER NOT NULL DEFAULT 0,
  admin_lock_reason TEXT DEFAULT NULL,
  connection_verified INTEGER NOT NULL DEFAULT 0,
  last_verified_at TEXT DEFAULT NULL,
  last_webhook_at TEXT DEFAULT NULL,
  unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
  unauth_fail_window_started_at TEXT DEFAULT NULL,
  fee_debt_core INTEGER NOT NULL DEFAULT 0,
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_volume_vnd INTEGER NOT NULL DEFAULT 0,
  total_fee_vnd INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS seller_alipay_payment_sessions (
  session_key TEXT PRIMARY KEY,
  parent_order_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
  order_ref TEXT NOT NULL,
  amount_vnd INTEGER NOT NULL DEFAULT 0,
  currency_foreign TEXT NOT NULL DEFAULT 'CNY',
  amount_minor_units INTEGER NOT NULL DEFAULT 0,
  fx_rate_vnd REAL NOT NULL DEFAULT 3550,
  fx_spread_pct REAL NOT NULL DEFAULT 0.5,
  pay_url TEXT NOT NULL,
  qr_code_url TEXT DEFAULT NULL,
  deeplink TEXT DEFAULT NULL,
  provider_session_id TEXT DEFAULT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_saps_expires ON seller_alipay_payment_sessions(expires_at);

CREATE TABLE IF NOT EXISTS seller_alipay_transactions (
  id TEXT PRIMARY KEY,
  order_id TEXT DEFAULT NULL,
  parent_order_id TEXT DEFAULT NULL,
  shop_id TEXT NOT NULL,
  buyer_member_id TEXT DEFAULT NULL,
  provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
  amount_vnd INTEGER NOT NULL DEFAULT 0,
  currency_foreign TEXT NOT NULL DEFAULT 'CNY',
  expected_minor_units INTEGER NOT NULL DEFAULT 0,
  paid_minor_units INTEGER NOT NULL DEFAULT 0,
  gateway_trans_id TEXT NOT NULL,
  gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  exception_code TEXT DEFAULT NULL,
  raw_payload_hash TEXT DEFAULT NULL,
  seller_resolution_note TEXT DEFAULT NULL,
  resolved_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider_mode, gateway_trans_id)
);
CREATE INDEX IF NOT EXISTS idx_sat_shop_time ON seller_alipay_transactions(shop_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sat_order ON seller_alipay_transactions(order_id);

INSERT OR IGNORE INTO system_settings (key, value, updated_at)
VALUES ('wcg_fx_rates_v1', '{"vnd_per_usd":25500,"vnd_per_cny":3550,"fx_spread_pct":0.5}', datetime('now'));

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0091_seller_crypto_and_alipay_gateways_v1');
