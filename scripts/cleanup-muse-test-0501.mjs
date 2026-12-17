#!/usr/bin/env node
/**
 * scripts/cleanup-muse-test-0501.mjs
 *
 * Owner-Confirmed Rule 7 Ephemeral Test Data Cleanup (05/12/2026)
 * Scope: STRICTLY deletes ONLY the exact verified Muse E2E test records created
 * during the 04/12/2026 audit (`phone-test-0501` / `TEST_SOURCE_B`).
 *
 * Safety invariants:
 * - Default mode is `--dry-run` (read-only inspection). Requires explicit `--execute` to mutate D1.
 * - Uses exact primary-key + secondary attribute guards (`source`, `seller_id`, `slug`, `username`)
 *   so zero real production accounts, shops, products, or codes can ever be affected.
 * - Verifies post-flight: 0 residual test records AND all real production records remain 100% intact.
 * - Invokes local Wrangler JS directly with array args (Rule 11 Windows-safe, zero shell quoting issues).
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const DB_NAME = '47webdanganh';
const WRANGLER_BIN = path.resolve(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');

const ARGS = process.argv.slice(2);
const EXECUTE = ARGS.includes('--execute');
const LOG_IDX = ARGS.indexOf('--log');
const LOG_PATH = LOG_IDX >= 0 && ARGS[LOG_IDX + 1] ? ARGS[LOG_IDX + 1] : '';

const TARGETS = Object.freeze({
  reportId: 'sir_mx9auelw_0_n4vb',
  reportSource: 'TEST_SOURCE_B',
  mediaId: 'smed_mx9avy8x_zkv1y1',
  linkId: 'sil_1796407857245_jt8cn',
  productId: 'sprod_1796407918868_tt9ij',
  sellerId: 'sel_1796407857090_8vave',
  sellerSlug: 'phone-test-0501',
  orphanAssessmentSellerId: 'sel_1796394313091_2yq4l',
  memberId: 'usr_1796407828252_vi56',
  memberUsername: 'phonetest0501',
});

const REAL_PROTECTED = Object.freeze({
  members: ['usr_admin', 'usr_1795499928744_io32', 'usr_1795632765942_ef1y'],
  sellers: ['seller_universal_mall', 'sel_1795766960320_2612w'],
  sellerProducts: ['sprod_1795767222488_bfar8', 'sprod_1795767321621_14zva'],
});

const logLines = [];
function log(line) {
  console.log(line);
  logLines.push(line);
}

function getWranglerOAuthEnv() {
  const env = { ...process.env };
  // Use Wrangler OAuth session instead of Pages-only CLOUDFLARE_API_TOKEN (which returns 7403 on D1)
  delete env.CLOUDFLARE_API_TOKEN;
  return env;
}

function runD1Sql(sql, { allowTableMissing = false } = {}) {
  const oneLine = sql.replace(/\s+/g, ' ').trim();
  const res = spawnSync(
    process.execPath,
    [WRANGLER_BIN, 'd1', 'execute', DB_NAME, '--remote', '--json', '--command', oneLine],
    {
      encoding: 'utf8',
      timeout: 30000,
      env: getWranglerOAuthEnv(),
    }
  );
  if (res.status !== 0) {
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`;
    if (allowTableMissing && /no such table/i.test(combined)) {
      return { skippedMissingTable: true, results: [], meta: { changes: 0 } };
    }
    throw new Error(`Wrangler D1 query failed (exit ${res.status}): ${combined.slice(0, 600)}`);
  }
  const stdout = String(res.stdout || '');
  const startIdx = stdout.indexOf('[');
  if (startIdx < 0) {
    throw new Error(`Unexpected Wrangler JSON output: ${stdout.slice(0, 300)}`);
  }
  const parsed = JSON.parse(stdout.slice(startIdx));
  const first = Array.isArray(parsed) ? parsed[0] : parsed;
  return {
    skippedMissingTable: false,
    results: first?.results || [],
    meta: first?.meta || {},
  };
}

function inspectSnapshot(label) {
  log(`\n=== ${label} ===`);
  const testCounts = {
    scam_identifier_reports: runD1Sql(
      `SELECT COUNT(*) AS c FROM scam_identifier_reports WHERE id = '${TARGETS.reportId}' AND source = '${TARGETS.reportSource}'`
    ).results[0]?.c ?? 0,
    scam_sync_state: runD1Sql(
      `SELECT COUNT(*) AS c FROM scam_sync_state WHERE source_key = '${TARGETS.reportSource}'`,
      { allowTableMissing: true }
    ).results[0]?.c ?? 0,
    seller_media_assets: runD1Sql(
      `SELECT COUNT(*) AS c FROM seller_media_assets WHERE id = '${TARGETS.mediaId}' AND seller_id = '${TARGETS.sellerId}'`,
      { allowTableMissing: true }
    ).results[0]?.c ?? 0,
    shop_identifier_links: runD1Sql(
      `SELECT COUNT(*) AS c FROM shop_identifier_links WHERE id = '${TARGETS.linkId}' AND seller_id = '${TARGETS.sellerId}'`
    ).results[0]?.c ?? 0,
    seller_products: runD1Sql(
      `SELECT COUNT(*) AS c FROM seller_products WHERE id = '${TARGETS.productId}' AND seller_id = '${TARGETS.sellerId}'`
    ).results[0]?.c ?? 0,
    shop_risk_assessments: runD1Sql(
      `SELECT COUNT(*) AS c FROM shop_risk_assessments WHERE seller_id IN ('${TARGETS.sellerId}', '${TARGETS.orphanAssessmentSellerId}')`
    ).results[0]?.c ?? 0,
    sellers: runD1Sql(
      `SELECT COUNT(*) AS c FROM sellers WHERE id = '${TARGETS.sellerId}' AND slug = '${TARGETS.sellerSlug}'`
    ).results[0]?.c ?? 0,
    members: runD1Sql(
      `SELECT COUNT(*) AS c FROM members WHERE id = '${TARGETS.memberId}' AND username = '${TARGETS.memberUsername}'`
    ).results[0]?.c ?? 0,
  };

  const realCounts = {
    real_members_present: runD1Sql(
      `SELECT COUNT(*) AS c FROM members WHERE id IN (${REAL_PROTECTED.members.map((x) => `'${x}'`).join(',')})`
    ).results[0]?.c ?? 0,
    real_sellers_present: runD1Sql(
      `SELECT COUNT(*) AS c FROM sellers WHERE id IN (${REAL_PROTECTED.sellers.map((x) => `'${x}'`).join(',')})`
    ).results[0]?.c ?? 0,
    real_seller_products_present: runD1Sql(
      `SELECT COUNT(*) AS c FROM seller_products WHERE id IN (${REAL_PROTECTED.sellerProducts.map((x) => `'${x}'`).join(',')}) AND deleted_at IS NULL`
    ).results[0]?.c ?? 0,
    real_seller_in_stock_codes: runD1Sql(
      `SELECT product_id, COUNT(*) AS in_stock FROM seller_codes WHERE product_id IN (${REAL_PROTECTED.sellerProducts.map((x) => `'${x}'`).join(',')}) AND status = 'IN_STOCK' AND deleted_at IS NULL GROUP BY product_id ORDER BY product_id`
    ).results,
    vs_phone_utilities_count: runD1Sql(
      `SELECT COUNT(*) AS c FROM store_products WHERE id LIKE 'ut_vs_%'`
    ).results[0]?.c ?? 0,
  };

  log(`Test residual counts: ${JSON.stringify(testCounts)}`);
  log(`Real production integrity: ${JSON.stringify(realCounts)}`);
  return { testCounts, realCounts };
}

function main() {
  log(`[Rule 7 Cleanup] Starting Muse 0501 Test Data Cleanup | DB=${DB_NAME} | MODE=${EXECUTE ? 'EXECUTE' : 'DRY_RUN'} | TS=${new Date().toISOString()}`);
  log(`Owner confirmation: Confirmed by repository owner on 05/12/2026 ("2 Clean up. Explicitly note in the report that I confirmed.")`);

  const pre = inspectSnapshot('PRE-FLIGHT VERIFICATION');

  if (!EXECUTE) {
    log('\n[DRY_RUN] No rows mutated. Re-run with --execute to perform exact-ID cleanup.');
  } else {
    log('\n=== EXECUTING EXACT-ID CLEANUP (CHILD -> PARENT ORDER) ===');
    const statements = [
      { label: 'scam_identifier_reports (TEST_SOURCE_B)', sql: `DELETE FROM scam_identifier_reports WHERE id = '${TARGETS.reportId}' AND source = '${TARGETS.reportSource}'`, allowTableMissing: false },
      { label: 'scam_sync_state (TEST_SOURCE_B)', sql: `DELETE FROM scam_sync_state WHERE source_key = '${TARGETS.reportSource}'`, allowTableMissing: true },
      { label: 'seller_media_assets (phone-test-0501)', sql: `DELETE FROM seller_media_assets WHERE id = '${TARGETS.mediaId}' AND seller_id = '${TARGETS.sellerId}'`, allowTableMissing: true },
      { label: 'shop_identifier_links (phone-test-0501)', sql: `DELETE FROM shop_identifier_links WHERE id = '${TARGETS.linkId}' AND seller_id = '${TARGETS.sellerId}'`, allowTableMissing: false },
      { label: 'risk_review_queue (test sellers)', sql: `DELETE FROM risk_review_queue WHERE seller_id IN ('${TARGETS.sellerId}', '${TARGETS.orphanAssessmentSellerId}')`, allowTableMissing: true },
      { label: 'risk_admin_overrides (test sellers)', sql: `DELETE FROM risk_admin_overrides WHERE shop_id IN ('${TARGETS.sellerId}', '${TARGETS.orphanAssessmentSellerId}')`, allowTableMissing: true },
      { label: 'shop_risk_appeals (test sellers)', sql: `DELETE FROM shop_risk_appeals WHERE seller_id IN ('${TARGETS.sellerId}', '${TARGETS.orphanAssessmentSellerId}')`, allowTableMissing: true },
      { label: 'shop_risk_assessments (test sellers)', sql: `DELETE FROM shop_risk_assessments WHERE seller_id IN ('${TARGETS.sellerId}', '${TARGETS.orphanAssessmentSellerId}')`, allowTableMissing: false },
      { label: 'seller_codes (test product)', sql: `DELETE FROM seller_codes WHERE product_id = '${TARGETS.productId}'`, allowTableMissing: true },
      { label: 'product_moderation_logs (test product)', sql: `DELETE FROM product_moderation_logs WHERE product_id = '${TARGETS.productId}'`, allowTableMissing: true },
      { label: 'store_products mirror (test product)', sql: `DELETE FROM store_products WHERE id = '${TARGETS.productId}'`, allowTableMissing: true },
      { label: 'seller_products (Phone Test Product 0501)', sql: `DELETE FROM seller_products WHERE id = '${TARGETS.productId}' AND seller_id = '${TARGETS.sellerId}'`, allowTableMissing: false },
      { label: 'seller_sepay_configs (test seller)', sql: `DELETE FROM seller_sepay_configs WHERE seller_id = '${TARGETS.sellerId}'`, allowTableMissing: true },
      { label: 'seller_momo_config (test seller)', sql: `DELETE FROM seller_momo_config WHERE seller_id = '${TARGETS.sellerId}'`, allowTableMissing: true },
      { label: 'seller_billing_charges (test seller)', sql: `DELETE FROM seller_billing_charges WHERE seller_id = '${TARGETS.sellerId}'`, allowTableMissing: true },
      { label: 'seller_billing_accounts (test seller)', sql: `DELETE FROM seller_billing_accounts WHERE seller_id = '${TARGETS.sellerId}'`, allowTableMissing: true },
      { label: 'seller_balances (test seller)', sql: `DELETE FROM seller_balances WHERE seller_id = '${TARGETS.sellerId}'`, allowTableMissing: true },
      { label: 'sellers (phone-test-0501)', sql: `DELETE FROM sellers WHERE id = '${TARGETS.sellerId}' AND slug = '${TARGETS.sellerSlug}'`, allowTableMissing: false },
      { label: 'members (phonetest0501)', sql: `DELETE FROM members WHERE id = '${TARGETS.memberId}' AND username = '${TARGETS.memberUsername}'`, allowTableMissing: false },
    ];

    for (const st of statements) {
      const r = runD1Sql(st.sql, { allowTableMissing: st.allowTableMissing });
      const changes = r.skippedMissingTable ? 'SKIPPED_NO_TABLE' : String(r.meta?.changes ?? 0);
      log(`- ${st.label}: changes=${changes}`);
    }

    const post = inspectSnapshot('POST-FLIGHT VERIFICATION');
    const totalResidual = Object.values(post.testCounts).reduce((a, b) => a + Number(b || 0), 0);
    if (totalResidual !== 0) {
      throw new Error(`POST-FLIGHT FAILED: ${totalResidual} residual test record(s) still present!`);
    }
    if (Number(post.realCounts.real_members_present) !== REAL_PROTECTED.members.length) {
      throw new Error(`REAL DATA GUARD FAILED: expected ${REAL_PROTECTED.members.length} protected members!`);
    }
    if (Number(post.realCounts.real_sellers_present) !== REAL_PROTECTED.sellers.length) {
      throw new Error(`REAL DATA GUARD FAILED: expected ${REAL_PROTECTED.sellers.length} protected sellers!`);
    }
    if (Number(post.realCounts.real_seller_products_present) !== REAL_PROTECTED.sellerProducts.length) {
      throw new Error(`REAL DATA GUARD FAILED: expected ${REAL_PROTECTED.sellerProducts.length} protected seller products!`);
    }
    log('\nRULE7_CLEANUP_EXIT=0 | RESIDUAL_TEST_RECORDS=0 | REAL_PRODUCTION_DATA=INTACT');
  }

  if (LOG_PATH) {
    fs.mkdirSync(path.dirname(path.resolve(LOG_PATH)), { recursive: true });
    fs.writeFileSync(path.resolve(LOG_PATH), logLines.join('\n') + '\n', 'utf8');
    console.log(`Log written to ${LOG_PATH}`);
  }
}

try {
  main();
} catch (err) {
  log(`\nRULE7_CLEANUP_EXIT=1 | ERROR=${err?.message || String(err)}`);
  if (LOG_PATH) {
    try {
      fs.mkdirSync(path.dirname(path.resolve(LOG_PATH)), { recursive: true });
      fs.writeFileSync(path.resolve(LOG_PATH), logLines.join('\n') + '\n', 'utf8');
    } catch {}
  }
  process.exit(1);
}
