-- Migration 0078: Sponsored Slots Financial Atomicity, Auction Settlement Locks, ROAS Attributions & Forfeit Fail-Closed Flag
-- 1) sponsored_financial_ops: durable atomic idempotency & reconciliation journal for every debit/hold/refund/renew
-- 2) sponsored_auction_settlements: exclusive per-zone/date settlement lease lock & retry tracking
-- 3) sponsored_order_attributions: per-order_id idempotent ROAS tracking (PENDING_PAYMENT -> CREDITED -> REVERSED)
-- 4) sponsored_campaigns.needs_manual_forfeit: fail-closed visibility guard if forfeiture update ever fails

CREATE TABLE IF NOT EXISTS sponsored_financial_ops (
  id TEXT PRIMARY KEY,
  op_type TEXT NOT NULL
    CHECK (op_type IN ('PURCHASE_DEBIT', 'BID_HOLD', 'BID_RAISE_HOLD', 'RENEW_DEBIT', 'OUTBID_REFUND', 'EXPIRED_BID_REFUND', 'CANCEL_REFUND', 'REJECT_REFUND')),
  ref_id TEXT NOT NULL,
  wallet_source TEXT NOT NULL
    CHECK (wallet_source IN ('MEMBER_CORE', 'SELLER_REVENUE', 'ADMIN_GRANT')),
  member_id TEXT NOT NULL,
  seller_id TEXT DEFAULT NULL,
  amount_core INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'COMPLETED', 'NEEDS_RECONCILIATION')),
  ledger_tx_id TEXT NOT NULL DEFAULT '',
  last_error TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_ref
  ON sponsored_financial_ops(ref_id, op_type);

CREATE INDEX IF NOT EXISTS idx_sponsored_fin_ops_status
  ON sponsored_financial_ops(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS sponsored_auction_settlements (
  settlement_key TEXT PRIMARY KEY,
  auction_date TEXT NOT NULL,
  zone_id TEXT NOT NULL,
  target_industry_id TEXT NOT NULL DEFAULT 'all',
  status TEXT NOT NULL DEFAULT 'LOCKED'
    CHECK (status IN ('LOCKED', 'COMPLETED', 'PARTIAL_RETRY')),
  lease_token TEXT NOT NULL,
  lease_expires_at TEXT NOT NULL,
  winners_count INTEGER NOT NULL DEFAULT 0,
  refunded_count INTEGER NOT NULL DEFAULT 0,
  failed_refunds_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sponsored_settlements_date
  ON sponsored_auction_settlements(auction_date, status);

CREATE TABLE IF NOT EXISTS sponsored_order_attributions (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  parent_order_id TEXT DEFAULT NULL,
  campaign_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  product_id TEXT DEFAULT NULL,
  order_amount_core INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT'
    CHECK (status IN ('PENDING_PAYMENT', 'CREDITED', 'REVERSED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  credited_at TEXT DEFAULT NULL,
  reversed_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_sponsored_attr_campaign
  ON sponsored_order_attributions(campaign_id, status);

CREATE INDEX IF NOT EXISTS idx_sponsored_attr_parent
  ON sponsored_order_attributions(parent_order_id, status);

ALTER TABLE sponsored_campaigns ADD COLUMN needs_manual_forfeit INTEGER NOT NULL DEFAULT 0;

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0078_sponsored_hardening_and_reaper_v1');
