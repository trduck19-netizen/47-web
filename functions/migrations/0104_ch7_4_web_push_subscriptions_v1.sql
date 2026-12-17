-- Migration 0104: Phase 7 Part B Wave 7.4 — Web Push PWA Subscriptions (RFC 8291 + VAPID ES256)
-- Follows ISSUE-410 & Rule 10 (Fail-Closed when VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY is missing).

CREATE TABLE IF NOT EXISTS user_push_subscriptions (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'WEB_PWA',
  endpoint TEXT NOT NULL,
  p256dh_b64 TEXT NOT NULL,
  auth_b64 TEXT NOT NULL,
  user_agent TEXT DEFAULT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_sent_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_ups_member_endpoint_unique
  ON user_push_subscriptions(member_id, endpoint);

CREATE INDEX IF NOT EXISTS idx_ups_member_active
  ON user_push_subscriptions(member_id, is_active);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0104_ch7_4_web_push_subscriptions_v1');
