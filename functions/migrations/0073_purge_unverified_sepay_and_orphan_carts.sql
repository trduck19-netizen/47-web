-- =============================================================================
-- HISTORICAL / FROZEN SQL ARTIFACT — DO NOT EXECUTE DIRECTLY IN DEPLOY PIPELINE
-- =============================================================================
-- Canonical execution path for Migration 0073 is strictly:
--   1. scripts/verify-and-apply-d1-migrations.mjs (CLI & CI Gate)
--   2. functions/services/d1_service.ts (Edge Worker atomic db.batch())
-- Both consumers import functions/migrations/migration_0073_spec.mjs (+ .d.ts),
-- which checks schema_migrations first (0 writes if already applied) and gates
-- table-dependent statements via live sqlite_master tableSet.
--
-- Schema note (05/12/2026): Production D1 (47webdanganh) uses `seller_media_assets`
-- keyed by `seller_id` (not `product_id`), and does NOT have `seller_product_media`.
-- Do NOT mechanically rename `seller_product_media` to `seller_media_assets` here.
-- =============================================================================
-- Migration 0073: Purge unverified/seeded platform SePay credentials & orphan test cart/media/seller_sepay rows
DELETE FROM system_settings
WHERE key IN ('wcg_admin_sepay_private_v1', 'wcg_sepay_config_v1')
  AND EXISTS (
    SELECT 1 FROM system_settings s2
    WHERE s2.key IN ('wcg_admin_sepay_v4', 'wcg_admin_sepay_private_v1', 'wcg_sepay_config_v1')
      AND (
        s2.value LIKE '%10004681879%'
        OR UPPER(s2.value) LIKE '%SEPAY_KEY_MUSE_ACTIVE%'
        OR s2.value LIKE '%0987654321%'
        OR s2.value LIKE '%0900000001%'
      )
  );

UPDATE system_settings
SET value = '{"bankName":"","accountNumber":"","bankAccount":"","accountHolder":"","apiKey":"","paymentPrefix":"UM","qrTemplate":"compact2","isActive":false,"isConnected":false,"hasApiKey":false,"webhookSecretSet":false,"autoConfirm":true,"minQrAmount":2000,"qrOrderExpiryMinutes":15,"autoCreditCoreRatio":1,"webhookUrl":"https://universal-mall-shop.pages.dev/api/webhooks/sepay"}',
    updated_at = datetime('now')
WHERE key = 'wcg_admin_sepay_v4'
  AND (
    value LIKE '%10004681879%'
    OR UPPER(value) LIKE '%SEPAY_KEY_MUSE_ACTIVE%'
    OR value LIKE '%0987654321%'
    OR value LIKE '%0900000001%'
  );

UPDATE system_settings
SET value = json_set(
      value,
      '$.sepay',
      json('{"bankName":"","accountNumber":"","bankAccount":"","accountHolder":"","apiKey":"","paymentPrefix":"UM","qrTemplate":"compact2","isActive":false,"isConnected":false,"hasApiKey":false,"webhookSecretSet":false,"autoConfirm":true,"minQrAmount":2000,"qrOrderExpiryMinutes":15,"autoCreditCoreRatio":1,"webhookUrl":"https://universal-mall-shop.pages.dev/api/webhooks/sepay"}')
    ),
    updated_at = datetime('now')
WHERE key = 'wcg_master_state_v4'
  AND json_valid(value) = 1
  AND (
    COALESCE(json_extract(value, '$.sepay'), '') LIKE '%10004681879%'
    OR UPPER(COALESCE(json_extract(value, '$.sepay'), '')) LIKE '%SEPAY_KEY_MUSE_ACTIVE%'
    OR COALESCE(json_extract(value, '$.sepay'), '') LIKE '%0987654321%'
    OR COALESCE(json_extract(value, '$.sepay'), '') LIKE '%0900000001%'
  );

DELETE FROM cart_items
WHERE user_id NOT IN (SELECT id FROM members)
   OR (
     product_id NOT IN (SELECT id FROM seller_products)
     AND product_id NOT IN (SELECT id FROM store_products)
   );

DELETE FROM seller_product_media
WHERE product_id IS NOT NULL
  AND product_id != ''
  AND product_id NOT IN (SELECT id FROM seller_products);

DELETE FROM seller_sepay_configs
WHERE seller_id NOT IN (SELECT id FROM sellers);

INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0073_purge_unverified_sepay_and_orphan_carts');
