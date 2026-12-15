-- 0093_lane3_buyer_bounty_board.sql (placeholder 0093 for Lane 3 Đợt 7.3)
-- Buyer Bounty Board ("Săn Hàng Số Theo Yêu Cầu" — /api/bounties/*)
-- ISSUE-410: Separate CREATE INDEX / CREATE UNIQUE INDEX statements after CREATE TABLE / ALTER TABLE.

CREATE TABLE IF NOT EXISTS buyer_bounty_requests (
  id TEXT PRIMARY KEY,
  buyer_member_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  title TEXT NOT NULL,
  requirements_clean TEXT NOT NULL,
  required_format_hint TEXT,
  budget_max_core INTEGER NOT NULL,
  source_zero_query TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN', -- 'OPEN' | 'MATCHED' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED'
  accepted_proposal_id TEXT,
  matched_order_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_status_cat
  ON buyer_bounty_requests(status, category_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_buyer
  ON buyer_bounty_requests(buyer_member_id, status);

CREATE TABLE IF NOT EXISTS buyer_bounty_proposals (
  id TEXT PRIMARY KEY,
  bounty_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  offered_price_core INTEGER NOT NULL,
  note_clean TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyer_bounty_proposals_seller_unique
  ON buyer_bounty_proposals(bounty_id, seller_id);

ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT;
ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT;

CREATE INDEX IF NOT EXISTS idx_seller_orders_bounty_id
  ON seller_orders(bounty_id);

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0093_lane3_buyer_bounty_board');
