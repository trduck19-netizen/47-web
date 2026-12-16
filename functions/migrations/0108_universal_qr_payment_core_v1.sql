-- Migration 0108: Universal 4-Engine Non-Custodial QR Payment Core (v1.2 Final)
-- Verified PASS on node:sqlite & Cloudflare D1 (ISSUE-410 compliant, ISO-8601 UTC TEXT timestamps)

CREATE TABLE IF NOT EXISTS seller_qr_gateways (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  shop_id TEXT,
  provider_code TEXT NOT NULL,
  preset_code TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL CHECK (engine_type IN ('LOCAL_EMVCO', 'API_DYNAMIC_QR', 'BALANCE_WEBHOOK', 'SLIP_OCR')),
  display_label TEXT NOT NULL,
  settlement_currency TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'MEMO_AND_AMOUNT' CHECK (match_mode IN ('MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY', 'API_ORDER_ID', 'SLIP_OCR_VERIFY', 'MANUAL_CONFIRM')),
  public_account_json TEXT NOT NULL DEFAULT '{}',
  credentials_encrypted TEXT,
  webhook_secret_hash TEXT,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
  admin_lock_reason TEXT,
  priority_order INTEGER NOT NULL DEFAULT 100,
  last_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((provider_code = 'CUSTOM_WEBHOOK' AND length(preset_code) > 0) OR (provider_code <> 'CUSTOM_WEBHOOK' AND preset_code = '')),
  UNIQUE(seller_id, provider_code, preset_code)
);

CREATE INDEX IF NOT EXISTS idx_seller_qr_gateways_active
  ON seller_qr_gateways(seller_id, is_enabled, admin_locked, priority_order);

CREATE TABLE IF NOT EXISTS seller_qr_payment_intents (
  id TEXT PRIMARY KEY,
  parent_order_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  order_ids_json TEXT NOT NULL,
  gateway_id TEXT NOT NULL,
  provider_code TEXT NOT NULL,
  preset_code TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL,
  match_mode TEXT NOT NULL,
  amount_core INTEGER NOT NULL CHECK (amount_core > 0),
  settlement_currency TEXT NOT NULL,
  currency_exponent INTEGER NOT NULL CHECK (currency_exponent IN (0, 2)),
  fx_vnd_per_unit_snapshot REAL NOT NULL CHECK (fx_vnd_per_unit_snapshot > 0),
  fx_spread_pct_snapshot REAL NOT NULL DEFAULT 0,
  base_minor_amount INTEGER NOT NULL CHECK (base_minor_amount > 0),
  unique_suffix_minor INTEGER NOT NULL DEFAULT 0 CHECK (unique_suffix_minor >= 0),
  payable_minor_amount INTEGER NOT NULL CHECK (payable_minor_amount > 0),
  paid_minor_amount INTEGER NOT NULL DEFAULT 0,
  payment_memo_code TEXT NOT NULL UNIQUE,
  external_intent_id TEXT,
  qr_payload TEXT,
  qr_image_url TEXT,
  checkout_url TEXT,
  buyer_proof_ref TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'UNDERPAID', 'EXPIRED', 'LATE_PAID_REVIEW', 'CANCELLED', 'MANUAL_REVIEW')),
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_qr_intents_parent_payee
  ON seller_qr_payment_intents(parent_order_id, seller_id, status);

CREATE INDEX IF NOT EXISTS idx_qr_intents_memo_lookup
  ON seller_qr_payment_intents(seller_id, payment_memo_code, status);

CREATE INDEX IF NOT EXISTS idx_qr_intents_external_id
  ON seller_qr_payment_intents(seller_id, provider_code, external_intent_id);

CREATE INDEX IF NOT EXISTS idx_qr_intents_expiry
  ON seller_qr_payment_intents(status, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_intents_pending_exact_amt
  ON seller_qr_payment_intents(seller_id, settlement_currency, payable_minor_amount)
  WHERE status = 'PENDING' AND match_mode = 'EXACT_AMOUNT_ONLY';

CREATE TABLE IF NOT EXISTS seller_qr_webhook_events (
  id TEXT PRIMARY KEY,
  provider_code TEXT NOT NULL,
  external_tx_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  intent_id TEXT,
  received_minor_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  process_result TEXT NOT NULL,
  payload_digest_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(provider_code, external_tx_id)
);

CREATE INDEX IF NOT EXISTS idx_qr_webhook_events_seller
  ON seller_qr_webhook_events(seller_id, created_at);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0108_universal_qr_payment_core_v1');
