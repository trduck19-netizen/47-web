-- Migration 0075: Peer-to-Peer Direct Market (0 VND Platform Fee, Pilot-Gated)
-- Isolated tables for used physical items: peer_listings, peer_offers, peer_trades,
-- peer_trade_events, peer_trade_reports, peer_media_assets.
-- Enforces 0 VND platform fee and single active hold/dispute per listing at DB level.

CREATE TABLE IF NOT EXISTS peer_listings (
  id TEXT PRIMARY KEY,
  seller_member_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  condition_code TEXT NOT NULL DEFAULT 'GOOD',
  price_vnd INTEGER NOT NULL CHECK (price_vnd >= 1000 AND price_vnd <= 500000000),
  area_label TEXT NOT NULL DEFAULT '',
  delivery_options_json TEXT NOT NULL DEFAULT '["MEETUP"]',
  images_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'DRAFT',
  allow_reopen_after_release INTEGER NOT NULL DEFAULT 1,
  active_trade_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peer_listings_status_updated
  ON peer_listings(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_listings_seller_member
  ON peer_listings(seller_member_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_listings_area_cond
  ON peer_listings(status, area_label, condition_code);

CREATE TABLE IF NOT EXISTS peer_offers (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  sender_member_id TEXT NOT NULL,
  recipient_member_id TEXT NOT NULL,
  parent_offer_id TEXT DEFAULT NULL,
  offered_price_vnd INTEGER NOT NULL CHECK (offered_price_vnd >= 1000 AND offered_price_vnd <= 500000000),
  shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
  shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
  delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
  hold_hours INTEGER NOT NULL DEFAULT 24 CHECK (hold_hours >= 1 AND hold_hours <= 168),
  note TEXT DEFAULT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peer_offers_listing_status
  ON peer_offers(listing_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_offers_conv
  ON peer_offers(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_offers_recipient
  ON peer_offers(recipient_member_id, status, expires_at);

CREATE TABLE IF NOT EXISTS peer_trades (
  id TEXT PRIMARY KEY,
  trade_code TEXT NOT NULL UNIQUE,
  listing_id TEXT NOT NULL,
  accepted_offer_id TEXT NOT NULL UNIQUE,
  seller_member_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  buyer_member_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  item_title_snapshot TEXT NOT NULL,
  item_condition_snapshot TEXT NOT NULL DEFAULT 'GOOD',
  item_area_snapshot TEXT NOT NULL DEFAULT '',
  item_image_snapshot TEXT DEFAULT NULL,
  item_price_vnd INTEGER NOT NULL CHECK (item_price_vnd >= 1000 AND item_price_vnd <= 500000000),
  platform_fee_vnd INTEGER NOT NULL DEFAULT 0 CHECK (platform_fee_vnd = 0),
  shipping_fee_vnd INTEGER DEFAULT NULL CHECK (shipping_fee_vnd IS NULL OR (shipping_fee_vnd >= 0 AND shipping_fee_vnd <= 50000000)),
  shipping_payer TEXT NOT NULL DEFAULT 'MEETUP',
  delivery_method TEXT NOT NULL DEFAULT 'MEETUP',
  meeting_details_private TEXT DEFAULT NULL,
  hold_hours INTEGER NOT NULL DEFAULT 24,
  hold_expires_at TEXT NOT NULL,
  locked_at TEXT NOT NULL,
  seller_confirmed_delivered_at TEXT DEFAULT NULL,
  buyer_confirmed_received_at TEXT DEFAULT NULL,
  canceled_by_member_id TEXT DEFAULT NULL,
  cancel_reason TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'RESERVED',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_peer_trades_single_active_hold
  ON peer_trades(listing_id)
  WHERE status IN ('RESERVED', 'DISPUTED');
CREATE INDEX IF NOT EXISTS idx_peer_trades_buyer
  ON peer_trades(buyer_member_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_trades_seller
  ON peer_trades(seller_member_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_trades_status_hold
  ON peer_trades(status, hold_expires_at);

CREATE TABLE IF NOT EXISTS peer_trade_events (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  offer_id TEXT DEFAULT NULL,
  trade_id TEXT DEFAULT NULL,
  actor_member_id TEXT DEFAULT NULL,
  actor_role TEXT NOT NULL,
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peer_trade_events_trade
  ON peer_trade_events(trade_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_peer_trade_events_listing
  ON peer_trade_events(listing_id, created_at DESC);

CREATE TABLE IF NOT EXISTS peer_trade_reports (
  id TEXT PRIMARY KEY,
  reporter_member_id TEXT NOT NULL,
  reporter_role TEXT NOT NULL,
  listing_id TEXT NOT NULL,
  offer_id TEXT DEFAULT NULL,
  trade_id TEXT NOT NULL,
  event_id TEXT DEFAULT NULL,
  reason_code TEXT NOT NULL,
  reason_detail TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  admin_resolution TEXT DEFAULT NULL,
  resolved_by TEXT DEFAULT NULL,
  resolved_by_name TEXT DEFAULT NULL,
  resolved_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_status
  ON peer_trade_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_peer_trade_reports_trade
  ON peer_trade_reports(trade_id, created_at DESC);

CREATE TABLE IF NOT EXISTS peer_media_assets (
  id TEXT PRIMARY KEY,
  owner_member_id TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'image/webp',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  width INTEGER DEFAULT NULL,
  height INTEGER DEFAULT NULL,
  image_base64 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_peer_media_owner_sha
  ON peer_media_assets(owner_member_id, sha256_hash);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0075_peer_direct_market_v1');
