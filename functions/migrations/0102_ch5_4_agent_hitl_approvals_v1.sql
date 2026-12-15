-- Migration 0102: Chặng 5 Đợt 5.4 — 5-Level Agent Action Governance & Human-in-the-Loop Approvals
-- Tuân thủ Đợt 5.4: CHỈ thêm duy nhất 1 cột mới `require_confirm_new_seller` trên `user_ai_api_keys`
-- (tái sử dụng 100% `daily_spend_limit`, `daily_spent_today`, `daily_spent_date`, `wallet_permissions.auto_approve_pay`, `wallet_permissions.per_order_spend_limit`).

ALTER TABLE user_ai_api_keys ADD COLUMN require_confirm_new_seller INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS agent_action_approvals (
  id TEXT PRIMARY KEY,
  actor_type TEXT NOT NULL,
  owner_member_id TEXT NOT NULL,
  seller_id TEXT DEFAULT NULL,
  api_key_id TEXT DEFAULT NULL,
  action_level INTEGER NOT NULL DEFAULT 3,
  action_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  estimated_amount_core INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  approval_reason TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decided_by_member_id TEXT DEFAULT NULL,
  decided_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_aaa_owner_status
  ON agent_action_approvals(owner_member_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_aaa_seller_status
  ON agent_action_approvals(seller_id, status, expires_at DESC);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0102_ch5_4_agent_hitl_approvals_v1');
