-- Migration 0096: Phase 3 — X402_DIRECT P2P Crypto, Personal API min_seller_trust_score & Passkeys WebAuthn
-- Follows ISSUE-410: keep all CREATE INDEX / CREATE UNIQUE INDEX statements separate after ALTER TABLE / CREATE TABLE.

ALTER TABLE seller_crypto_config ADD COLUMN x402_wallet_address TEXT DEFAULT NULL;
ALTER TABLE seller_crypto_config ADD COLUMN x402_network TEXT DEFAULT NULL;

ALTER TABLE user_ai_api_keys ADD COLUMN min_seller_trust_score INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS member_passkeys (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  credential_id TEXT NOT NULL,
  public_key_spki_b64 TEXT NOT NULL,
  alg INTEGER NOT NULL DEFAULT -7,
  sign_count INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT NOT NULL DEFAULT '[]',
  label TEXT NOT NULL DEFAULT 'Passkey',
  last_used_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  member_id TEXT DEFAULT NULL,
  flow TEXT NOT NULL,
  rp_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sct_currency_tx_hash_unique
  ON seller_crypto_transactions(pay_currency, tx_hash)
  WHERE tx_hash IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_member_passkeys_cred_unique
  ON member_passkeys(credential_id);

CREATE INDEX IF NOT EXISTS idx_member_passkeys_member
  ON member_passkeys(member_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_webauthn_challenges_value
  ON webauthn_challenges(challenge);

CREATE INDEX IF NOT EXISTS idx_webauthn_challenges_expires
  ON webauthn_challenges(expires_at);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0096_ch3_x402_direct_passkeys_trust_v1');
