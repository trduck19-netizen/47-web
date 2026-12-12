-- Migration 0089: Seller Quotas, Lifecycle (DORMANT/TRIAL/EXTENDED/EXPIRED/ACTIVE) & Promo Auto-Extension v1

CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));

ALTER TABLE sellers ADD COLUMN is_auto_provisioned INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sellers ADD COLUMN trial_clock_started_at TEXT DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN expires_at TEXT DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN max_products_override INTEGER DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN max_images_per_product_override INTEGER DEFAULT NULL;
ALTER TABLE sellers ADD COLUMN promo_abuse_strikes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sellers ADD COLUMN promo_extension_banned INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_sellers_status_expires ON sellers(status, expires_at);

CREATE TABLE IF NOT EXISTS seller_promo_codes (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  expires_at TEXT NOT NULL,
  used_at TEXT DEFAULT NULL,
  submission_id TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_seller_promo_codes_seller
  ON seller_promo_codes(seller_id, status, expires_at);

CREATE TABLE IF NOT EXISTS seller_promo_submissions (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  verification_code TEXT NOT NULL,
  platform TEXT NOT NULL,
  raw_url TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  normalized_url_hash TEXT NOT NULL,
  fetched_title TEXT DEFAULT '',
  fetched_author TEXT DEFAULT '',
  author_url TEXT DEFAULT '',
  author_key_hash TEXT DEFAULT '',
  fetched_excerpt TEXT DEFAULT '',
  content_length INTEGER NOT NULL DEFAULT 0,
  rule_score INTEGER NOT NULL DEFAULT 0,
  ai_score INTEGER NOT NULL DEFAULT 0,
  final_score INTEGER NOT NULL DEFAULT 0,
  scoring_mode TEXT NOT NULL DEFAULT 'HYBRID_AI',
  awarded_days INTEGER NOT NULL DEFAULT 0,
  effective_days_added REAL NOT NULL DEFAULT 0,
  prev_expires_at TEXT DEFAULT NULL,
  next_expires_at TEXT DEFAULT NULL,
  status TEXT NOT NULL DEFAULT 'REJECTED',
  reject_code TEXT DEFAULT NULL,
  reject_reason TEXT DEFAULT NULL,
  ai_reasoning TEXT DEFAULT '',
  audit_due_at TEXT DEFAULT NULL,
  audit_status TEXT NOT NULL DEFAULT 'SKIPPED',
  audit_retry_count INTEGER NOT NULL DEFAULT 0,
  audited_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_promo_sub_url_unique
  ON seller_promo_submissions(normalized_url_hash)
  WHERE status IN ('APPROVED', 'CLAWED_BACK');

CREATE INDEX IF NOT EXISTS idx_seller_promo_sub_seller
  ON seller_promo_submissions(seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_promo_sub_audit
  ON seller_promo_submissions(status, audit_status, audit_due_at);

CREATE INDEX IF NOT EXISTS idx_seller_promo_sub_author
  ON seller_promo_submissions(author_key_hash, status);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0089_seller_quotas_and_promo_extension_v1');
