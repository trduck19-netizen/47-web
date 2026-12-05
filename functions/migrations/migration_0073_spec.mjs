/**
 * Single Source of Truth for Migration 0073 (`0073_purge_unverified_sepay_and_orphan_carts`)
 *
 * Shared by:
 * - functions/services/d1_service.ts (Edge Worker atomic db.batch execution; typed via migration_0073_spec.d.ts)
 * - scripts/verify-and-apply-d1-migrations.mjs (Canonical CLI/CI migration gate)
 *
 * Note: functions/migrations/0073_purge_unverified_sepay_and_orphan_carts.sql is kept
 * strictly as a frozen historical SQL artifact and is NOT executed by CI/deploy.
 * On production D1 (47webdanganh), media lives in `seller_media_assets(id, seller_id, ...)`
 * rather than `seller_product_media(product_id)`; `tableSet` ensures the legacy
 * `seller_product_media` DELETE runs ONLY on historical schemas containing that table.
 *
 * Guarantees identical cleanup statements across all entry points and places the
 * `schema_migrations` completion marker strictly as the FINAL statement inside the
 * same atomic batch so any mid-batch write failure leaves zero applied mark.
 */

export const MIGRATION_0073_ID = '0073_purge_unverified_sepay_and_orphan_carts';

export const DISCONNECTED_SEPAY_CONFIG_OBJECT = {
  bankName: '',
  accountNumber: '',
  bankAccount: '',
  accountHolder: '',
  apiKey: '',
  paymentPrefix: 'UM',
  qrTemplate: 'compact2',
  isActive: false,
  isConnected: false,
  hasApiKey: false,
  webhookSecretSet: false,
  autoConfirm: true,
  minQrAmount: 2000,
  qrOrderExpiryMinutes: 15,
  autoCreditCoreRatio: 1,
  webhookUrl: 'https://universal-mall-shop.pages.dev/api/webhooks/sepay',
};

export const DISCONNECTED_SEPAY_JSON = JSON.stringify(DISCONNECTED_SEPAY_CONFIG_OBJECT);

/**
 * Build the exact ordered SQL statements for Migration 0073.
 * @param {Set<string> | null} [tableSet] Optional set of existing tables in the target DB.
 *   When null/omitted, includes all statements unconditionally (matching the .sql file).
 * @returns {string[]} Ordered SQL statements ending with the schema_migrations INSERT.
 */
export function buildMigration0073Statements(tableSet = null) {
  const hasTable = (name) => !tableSet || tableSet.has(name);
  const statements = [];

  if (hasTable('system_settings')) {
    statements.push(
      `DELETE FROM system_settings WHERE key IN ('wcg_admin_sepay_private_v1', 'wcg_sepay_config_v1') AND EXISTS (SELECT 1 FROM system_settings s2 WHERE s2.key IN ('wcg_admin_sepay_v4', 'wcg_admin_sepay_private_v1', 'wcg_sepay_config_v1') AND (s2.value LIKE '%10004681879%' OR UPPER(s2.value) LIKE '%SEPAY_KEY_MUSE_ACTIVE%' OR s2.value LIKE '%0987654321%' OR s2.value LIKE '%0900000001%'));`
    );
    statements.push(
      `UPDATE system_settings SET value = '${DISCONNECTED_SEPAY_JSON}', updated_at = datetime('now') WHERE key = 'wcg_admin_sepay_v4' AND (value LIKE '%10004681879%' OR UPPER(value) LIKE '%SEPAY_KEY_MUSE_ACTIVE%' OR value LIKE '%0987654321%' OR value LIKE '%0900000001%');`
    );
    statements.push(
      `UPDATE system_settings SET value = json_set(value, '$.sepay', json('${DISCONNECTED_SEPAY_JSON}')), updated_at = datetime('now') WHERE key = 'wcg_master_state_v4' AND json_valid(value) = 1 AND (COALESCE(json_extract(value, '$.sepay'), '') LIKE '%10004681879%' OR UPPER(COALESCE(json_extract(value, '$.sepay'), '')) LIKE '%SEPAY_KEY_MUSE_ACTIVE%' OR COALESCE(json_extract(value, '$.sepay'), '') LIKE '%0987654321%' OR COALESCE(json_extract(value, '$.sepay'), '') LIKE '%0900000001%');`
    );
  }

  if (
    hasTable('cart_items') &&
    hasTable('members') &&
    hasTable('seller_products') &&
    hasTable('store_products')
  ) {
    statements.push(
      `DELETE FROM cart_items WHERE user_id NOT IN (SELECT id FROM members) OR (product_id NOT IN (SELECT id FROM seller_products) AND product_id NOT IN (SELECT id FROM store_products));`
    );
  }

  if (hasTable('seller_product_media') && hasTable('seller_products')) {
    statements.push(
      `DELETE FROM seller_product_media WHERE product_id IS NOT NULL AND product_id != '' AND product_id NOT IN (SELECT id FROM seller_products);`
    );
  }

  if (hasTable('seller_sepay_configs') && hasTable('sellers')) {
    statements.push(
      `DELETE FROM seller_sepay_configs WHERE seller_id NOT IN (SELECT id FROM sellers);`
    );
  }

  statements.push(
    `INSERT OR IGNORE INTO schema_migrations (id) VALUES ('${MIGRATION_0073_ID}');`
  );

  return statements;
}
