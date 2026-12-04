#!/usr/bin/env node
/**
 * Clean all initial seed/sample/test artifacts from scamer-db and verify 0 fake records remain.
 * - Preserves 100% of real crawled reports, identifiers, masked hints, external GDVs, and real Super Admin.
 * - Removes static un-cited seed warning rows (`warn_transfer_memo_scam`, `warn_fake_checkscam_domains`, `warn_vietqr_safety_guide`).
 * - Removes any ephemeral `__TEST_VERIFY__` / `test_verify_` / deleted visual test audit traces.
 * - Ensures `display_pii_mode` is `"MASKED_LIST_EXACT_MATCH"` as confirmed by owner.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
const isRemote = process.argv.includes('--remote');
const modeFlag = isRemote ? '--remote' : '--local';

function queryD1(sql) {
  const env = { ...process.env };
  if (isRemote) delete env.CLOUDFLARE_API_TOKEN;
  const oneLine = sql.replace(/\s+/g, ' ').trim();
  const out = execFileSync(
    'cmd.exe',
    ['/c', 'npx', 'wrangler', 'd1', 'execute', 'scamer-db', modeFlag, '--yes', '--json', `--command=${oneLine}`],
    { cwd: APP_ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  return JSON.parse(out.slice(out.indexOf('[')));
}

function main() {
  console.log(`[clean-scamer] Auditing & cleaning sample/test artifacts (${modeFlag}) UTC=${new Date().toISOString()}`);

  // 1. Delete ephemeral test rows if any exist across all operational tables
  queryD1(`
    DELETE FROM scamer_admins WHERE username LIKE 'test_verify_%' OR username LIKE '__test_%' OR id = 'adm_10eab26cf4cbab98e4f0';
    DELETE FROM scamer_api_keys WHERE name LIKE '%__TEST_VERIFY__%' OR name LIKE 'test_verify_%';
    DELETE FROM scamer_disputes WHERE claimant_name LIKE '%__TEST_VERIFY__%' OR reason LIKE '%__TEST_VERIFY__%';
    DELETE FROM scamer_trusted_identifiers WHERE trusted_admin_id IN (
      SELECT id FROM scamer_trusted_admins WHERE display_name LIKE '%__TEST_VERIFY__%' OR gdv_code LIKE 'TEST%'
    );
    DELETE FROM scamer_trusted_admins WHERE display_name LIKE '%__TEST_VERIFY__%' OR gdv_code LIKE 'TEST%';
    DELETE FROM scamer_masked_hints WHERE report_id IN (
      SELECT id FROM scamer_reports WHERE title LIKE '%__TEST_VERIFY__%' OR description LIKE '%__TEST_VERIFY__%'
    );
    DELETE FROM scamer_evidence_images WHERE report_id IN (
      SELECT id FROM scamer_reports WHERE title LIKE '%__TEST_VERIFY__%' OR description LIKE '%__TEST_VERIFY__%'
    );
    DELETE FROM scamer_report_identifiers WHERE report_id IN (
      SELECT id FROM scamer_reports WHERE title LIKE '%__TEST_VERIFY__%' OR description LIKE '%__TEST_VERIFY__%'
    );
    DELETE FROM scamer_reports WHERE title LIKE '%__TEST_VERIFY__%' OR description LIKE '%__TEST_VERIFY__%';
    DELETE FROM scamer_report_identifiers WHERE identifier_id IN (
      SELECT id FROM scamer_identifiers WHERE id_type = 'NAME_ALIAS'
    ) AND NOT EXISTS (
      SELECT 1 FROM scamer_reports r
      WHERE r.id = scamer_report_identifiers.report_id
        AND lower(trim(COALESCE(r.accused_name, ''))) = lower(trim((SELECT display_value FROM scamer_identifiers i WHERE i.id = scamer_report_identifiers.identifier_id)))
    );
    DELETE FROM scamer_identifiers WHERE id NOT IN (SELECT DISTINCT identifier_id FROM scamer_report_identifiers);
    DELETE FROM scamer_warnings WHERE id IN ('warn_transfer_memo_scam', 'warn_fake_checkscam_domains', 'warn_vietqr_safety_guide') AND source_url IS NULL;
    DELETE FROM scamer_audit_logs WHERE entity_id = 'adm_10eab26cf4cbab98e4f0' OR actor_name LIKE '%__test_%' OR details_json LIKE '%__TEST_VERIFY__%';
    INSERT OR REPLACE INTO scamer_settings (key, value, updated_at, updated_by)
      VALUES ('display_pii_mode', '"MASKED_LIST_EXACT_MATCH"', datetime('now'), 'owner_policy');
  `);

  // Clean .example.com placeholder in brand_config if present
  const brandRes = queryD1(`SELECT value FROM scamer_settings WHERE key = 'brand_config';`);
  const rawBrand = brandRes?.[0]?.results?.[0]?.value;
  if (rawBrand && rawBrand.includes('example.com')) {
    try {
      const parsed = JSON.parse(rawBrand);
      parsed.supportEmail = 'contact@scamer.vn';
      const escaped = JSON.stringify(parsed).replace(/'/g, "''");
      queryD1(`UPDATE scamer_settings SET value = '${escaped}', updated_at = datetime('now') WHERE key = 'brand_config';`);
    } catch {
      // ignore
    }
  }

  // 2. Final zero-residual verification
  const check = queryD1(`
    SELECT
      (SELECT COUNT(*) FROM scamer_admins WHERE username LIKE '%test%') AS test_admins,
      (SELECT COUNT(*) FROM scamer_reports WHERE title LIKE '%__TEST_VERIFY__%') AS test_reports,
      (SELECT COUNT(*) FROM scamer_trusted_admins WHERE display_name LIKE '%__TEST_VERIFY__%') AS test_gdvs,
      (SELECT COUNT(*) FROM scamer_warnings WHERE id IN ('warn_transfer_memo_scam', 'warn_fake_checkscam_domains', 'warn_vietqr_safety_guide') AND source_url IS NULL) AS static_seed_warnings,
      (SELECT COUNT(*) FROM scamer_reports WHERE status = 'APPROVED') AS approved_reports,
      (SELECT COUNT(*) FROM scamer_identifiers WHERE report_count > 0) AS active_identifiers,
      (SELECT value FROM scamer_settings WHERE key = 'display_pii_mode') AS pii_mode;
  `);

  const summary = check?.[0]?.results?.[0] || {};
  console.log('[clean-scamer] Verification summary:', JSON.stringify(summary));
  if (
    Number(summary.test_admins || 0) !== 0 ||
    Number(summary.test_reports || 0) !== 0 ||
    Number(summary.test_gdvs || 0) !== 0 ||
    Number(summary.static_seed_warnings || 0) !== 0
  ) {
    console.error('[clean-scamer] FAILED: Residual test/sample rows still present!');
    process.exit(1);
  }
  console.log('[clean-scamer] PASSED: 0 fake/test records remaining.');
}

main();
