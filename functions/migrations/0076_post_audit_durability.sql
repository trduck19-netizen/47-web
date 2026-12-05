-- Migration 0076: Post-Audit Durability & Crash Recovery (73afb96 + 2981b5b)
-- 1) seller_core_payment_attempts: durable 4-phase pay-core state machine & single active attempt guard
-- 2) shipping_webhook_events: durable carrier event deduplication & atomic sync marker
-- 3) scam_expire_recompute_jobs lease columns: atomic lease_token, lease_expires_at, max_attempts

CREATE TABLE IF NOT EXISTS seller_core_payment_attempts (
  id TEXT PRIMARY KEY,
  parent_order_id TEXT NOT NULL,
  buyer_member_id TEXT NOT NULL,
  amount_core REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'LOCKED'
    CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
  voucher_code TEXT DEFAULT NULL,
  voucher_id TEXT DEFAULT NULL,
  voucher_discount_core REAL NOT NULL DEFAULT 0,
  debited_at TEXT DEFAULT NULL,
  fulfilled_at TEXT DEFAULT NULL,
  settled_at TEXT DEFAULT NULL,
  compensated_at TEXT DEFAULT NULL,
  lease_expires_at TEXT NOT NULL,
  hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
  last_error TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_core_pay_active_parent
  ON seller_core_payment_attempts(parent_order_id)
  WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING');

CREATE INDEX IF NOT EXISTS idx_core_pay_parent_updated
  ON seller_core_payment_attempts(parent_order_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS shipping_webhook_events (
  id TEXT PRIMARY KEY,
  carrier TEXT NOT NULL,
  tracking_code TEXT NOT NULL,
  event_key TEXT NOT NULL,
  provider_event_id TEXT DEFAULT NULL,
  normalized_status TEXT NOT NULL,
  event_timestamp TEXT DEFAULT NULL,
  sync_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (sync_status IN ('PENDING', 'PROCESSED', 'FAILED')),
  last_error TEXT DEFAULT NULL,
  processed_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(carrier, tracking_code, event_key)
);

CREATE INDEX IF NOT EXISTS idx_shipping_wh_events_tracking
  ON shipping_webhook_events(tracking_code, created_at DESC);

ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_token TEXT DEFAULT NULL;
ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_expires_at TEXT DEFAULT NULL;
ALTER TABLE scam_expire_recompute_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0076_post_audit_durability');
