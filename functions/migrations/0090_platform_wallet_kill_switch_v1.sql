-- 0090_platform_wallet_kill_switch_v1.sql
-- Set the Platform Core Wallet Kill-Switch to OFF by default (platform_wallet_enabled: false) in wcg_marketplace_config_v1.
-- Idempotent & safe: only appends or normalizes when not yet a JSON boolean (`true`/`false`), preserving 100% of other config keys.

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
