-- 0090_platform_wallet_kill_switch_v1.sql
-- Thiết lập Kill-Switch Ví Sàn (Core Wallet) mặc định TẮT (platform_wallet_enabled: false) trong cấu hình wcg_marketplace_config_v1.
-- An toàn idempotent: chỉ bổ sung hoặc chuẩn hóa khi chưa phải JSON boolean (`true`/`false`), giữ nguyên 100% các khóa cấu hình khác.

UPDATE system_settings
SET
  value = json_set(value, '$.platform_wallet_enabled', json('false')),
  updated_at = datetime('now')
WHERE key = 'wcg_marketplace_config_v1'
  AND json_valid(value) = 1
  AND json_type(value) = 'object'
  AND COALESCE(json_type(value, '$.platform_wallet_enabled'), '') NOT IN ('true', 'false');

INSERT OR IGNORE INTO schema_migrations (id)
VALUES ('0090_platform_wallet_kill_switch_v1');
