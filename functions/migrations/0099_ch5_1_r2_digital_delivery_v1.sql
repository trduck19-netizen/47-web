-- Migration 0099: Phase 5 Wave 5.1 — Cloudflare R2 Digital File Releases & Buyer Download Grants
-- Follows ISSUE-410: keep CREATE INDEX statements separate, 100% backward compatible ($0 optional binding).

CREATE TABLE IF NOT EXISTS seller_product_releases (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  version TEXT NOT NULL,
  file_name TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  file_size_bytes INTEGER NOT NULL,
  sha256_hex TEXT NOT NULL,
  changelog TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_spr_product_version_unique
  ON seller_product_releases(product_id, version)
  WHERE status != 'DELETED';

CREATE INDEX IF NOT EXISTS idx_spr_seller_product
  ON seller_product_releases(seller_id, product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS digital_file_grants (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  buyer_member_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  updates_policy TEXT NOT NULL DEFAULT 'PINNED_VERSION',
  max_downloads INTEGER NOT NULL DEFAULT 5,
  download_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  last_downloaded_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_dfg_order_product_unique
  ON digital_file_grants(order_id, product_id);

CREATE INDEX IF NOT EXISTS idx_dfg_buyer_status
  ON digital_file_grants(buyer_member_id, status, created_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0099_ch5_1_r2_digital_delivery_v1');
