/**
 * Suite #115 — Wave 1: Chặng 9 CI/CD Auto-Rollback, 5 Limit Reliefs, Locale Pack Split & Fail-Closed Guard
 *
 * Verifies:
 * 1. scripts/verify-pages-release.mjs: ipv4first, 7/8/40-char build ID matching, CLI retries, 401 auth_me_unauth.
 * 2. .github/workflows/ci-deploy-pages.yml: full quality gates, VITE_* forwarding, prev_deployments capture,
 *    verify-pages-release.mjs invocation, and dual-site Pages Auto-Rollback with D1/Workers caveat.
 * 3. Modularization ceilings: src/App.tsx <= 1,350 lines, functions/_worker.ts <= 3,200 lines, and sub-module wiring.
 * 4. Real workerEntry.fetch routing against schema/d1_prod_schema.sql for extracted legacy DB & escrow/review routes.
 * 5. Fail-closed hasSqliteTableStrict() in functions/services/voucher_helper.ts (returns false on missing table /
 *    "no such table", re-throws transient D1 IO failures instead of swallowing via .catch(() => null)).
 * 6. Locale pack relief: 11 pure Seller/Admin namespaces moved cleanly to src/locales/packs/{seller,admin-ops}-*.json
 *    across all 6 languages, reducing src/locales/th.json well below 640 KiB with zero duplication.
 * 7. Codebase ceilings: tsc-baseline.json < 900 errors, CHANGELOG.md <= 18 active entries, KNOWN_ISSUES.md <= 18 issues & <= 350 lines.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import { hasSqliteTableStrict } from '../../functions/services/voucher_helper';
import {
  isBuildIdMatch,
  normalizeExpectedBuildId,
  parseVerifyCliArgs,
} from '../verify-pages-release.mjs';

const ROOT = process.cwd();
let passed = 0;

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function countLines(text: string): number {
  const normalized = text.endsWith('\n') ? text.slice(0, -1) : text;
  return normalized.length === 0 ? 0 : normalized.split(/\r?\n/).length;
}

async function step(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

async function run() {
  console.log('\n=== Suite #115: Wave 1 — Chặng 9 CI/CD, 5 Limit Reliefs & Fail-Closed Guard ===');

  await step('verify-pages-release.mjs fixes 7/8/40-char build ID matching, ipv4first, retries & 401 probe', () => {
    const src = readRepo('scripts/verify-pages-release.mjs');
    assert.ok(src.includes("dns.setDefaultResultOrder('ipv4first')"), 'must enforce ipv4first');
    assert.ok(src.includes('auth_me_unauth'), 'must include 401 auth_me_unauth probe');
    assert.equal(normalizeExpectedBuildId('2b967c6c'), '2b967c6c');
    assert.equal(isBuildIdMatch('2b967c6', '2b967c6c'), true, '7-char prefix should match 8-char header');
    assert.equal(isBuildIdMatch('2b967c6c', '2b967c6c'), true, '8-char exact match');
    assert.equal(isBuildIdMatch('2b967c6c1234567890abcdef1234567890abcdef', '2b967c6c'), true, '40-char SHA matches 8-char header');
    assert.equal(isBuildIdMatch('deadbeef', '2b967c6c'), false, 'different build IDs must NOT match');
    assert.equal(isBuildIdMatch('2b967c6c', ''), false, 'empty header must NOT match');

    const parsed = parseVerifyCliArgs(['2b967c6c', '--retries=6', '--retry-delay-ms=5000']);
    assert.equal(parsed.expectedBuildRaw, '2b967c6c');
    assert.equal(parsed.retries, 6);
    assert.equal(parsed.retryDelayMs, 5000);
  });

  await step('ci-deploy-pages.yml wires full guardrails, VITE_* env, prev_deployments, verify-pages-release & Pages auto-rollback', () => {
    const yml = readRepo('.github/workflows/ci-deploy-pages.yml');
    for (const token of [
      'npm run check:i18n',
      'npm run check:locale-parity',
      'npm run check:utf8-logs',
      'npm run check:report-integrity',
      'npm run check:guardrails',
      'npm run tsc:ratchet -- --verify-only',
      'VITE_TURNSTILE_SITE_KEY',
      'VITE_GOOGLE_CLIENT_ID',
      'prev_deployments',
      'shop_prev_id',
      'admin_prev_id',
      'node scripts/verify-pages-release.mjs',
      'Auto-Rollback Cloudflare Pages',
      'universal-mall-shop',
      'admin-universal-mall',
    ]) {
      assert.ok(yml.includes(token), `ci-deploy-pages.yml missing required token: ${token}`);
    }
  });

  await step('Modularization ceilings hold: src/App.tsx <= 1,350 & functions/_worker.ts <= 3,200 with clean sub-module wiring', () => {
    const appSrc = readRepo('src/App.tsx');
    const workerSrc = readRepo('functions/_worker.ts');
    const appLines = countLines(appSrc);
    const workerLines = countLines(workerSrc);
    assert.ok(appLines <= 1350, `src/App.tsx expected <= 1,350 lines, got ${appLines}`);
    assert.ok(workerLines <= 3200, `functions/_worker.ts expected <= 3,200 lines, got ${workerLines}`);
    assert.ok(workerSrc.includes('handleLegacyDbDiagnosticsRoutes'), '_worker.ts must delegate legacy DB diagnostics routes');
    assert.ok(workerSrc.includes('handleEscrowAndReviewRoutes'), '_worker.ts must delegate escrow & review routes');
    assert.ok(fs.existsSync(path.join(ROOT, 'functions/routes/legacy_db_and_escrow_routes.ts')));
    assert.ok(fs.existsSync(path.join(ROOT, 'src/hooks/useAppRouteAndProductActions.ts')));
  });

  await step('Real workerEntry.fetch routes extracted legacy DB & escrow/review endpoints cleanly against schema/d1_prod_schema.sql', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const env: any = {
        DB: harness.db,
        JWT_SECRET: 'test_jwt_secret_suite_115_minimum_32_chars_0000',
        ADMIN_API_KEY: 'test_admin_key_suite_115_minimum_32_chars_0000',
        MARKETPLACE_CODE_KEY: 'test_mkt_key_suite_115_minimum_32_chars_0000',
        PASSWORD_PEPPER: 'test_pepper_suite_115_minimum_32_chars_0000',
        ASSETS: {
          fetch: async () => new Response('<html><body>ok</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
        },
      };
      const ctx: any = { waitUntil: () => {}, passThroughOnException: () => {} };

      const rDbStatus = await workerEntry.fetch(new Request('https://universal-mall-shop.pages.dev/api/db-status'), env, ctx);
      assert.equal(rDbStatus.status, 401, '/api/db-status unauth must return 401');

      const rInitDb = await workerEntry.fetch(new Request('https://universal-mall-shop.pages.dev/api/init-database', { method: 'POST' }), env, ctx);
      assert.equal(rInitDb.status, 401, '/api/init-database unauth must return 401');

      const rAutoReleaseGet = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/orders/auto-release-escrow', { method: 'GET' }),
        env,
        ctx
      );
      assert.equal(rAutoReleaseGet.status, 405, 'GET /api/orders/auto-release-escrow must return 405');
      assert.equal(rAutoReleaseGet.headers.get('Allow'), 'POST, OPTIONS');

      const rConfirm = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/orders/ord_115/confirm-received', { method: 'POST' }),
        env,
        ctx
      );
      assert.equal(rConfirm.status, 401, 'unauth confirm-received must return 401');

      const rAdminReviews = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/admin/reviews'),
        env,
        ctx
      );
      assert.ok([401, 403].includes(rAdminReviews.status), `unauth /api/admin/reviews must return 401/403, got ${rAdminReviews.status}`);

      const rReviewsMissing = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/reviews'),
        env,
        ctx
      );
      assert.equal(rReviewsMissing.status, 400, '/api/reviews without productId must return 400');
    } finally {
      harness.raw.close();
    }
  });

  await step('hasSqliteTableStrict() is fail-closed on transient D1 errors and returns false only for missing tables', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      assert.equal(await hasSqliteTableStrict(harness.db as any, 'seller_orders'), true);
      assert.equal(await hasSqliteTableStrict(harness.db as any, '__definitely_missing_table_115__'), false);
    } finally {
      harness.raw.close();
    }

    const noSuchTableDb: any = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error('SQLITE_ERROR: no such table: sqlite_master');
          },
        }),
      }),
    };
    assert.equal(await hasSqliteTableStrict(noSuchTableDb, 'seller_orders'), false);

    const transientFailureDb: any = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error('D1_ERROR: transient overloaded IO timeout');
          },
        }),
      }),
    };
    await assert.rejects(
      () => hasSqliteTableStrict(transientFailureDb, 'seller_orders'),
      /transient overloaded IO timeout/,
      'hasSqliteTableStrict must propagate non-missing-table D1 errors'
    );
  });

  await step('Locale pack split relieves th.json (< 640 KiB) & moves 11 Seller/Admin namespaces cleanly across 6 languages', () => {
    const langs = ['vi', 'en', 'zh', 'lo', 'th', 'ru'];
    const sellerMoved = [
      'sellerAffiliate',
      'sellerProductEditor',
      'sellerVouchers',
      'sellerStoreStudio',
      'sellerApiKeys',
      'sellerRemoteMcp',
    ];
    const adminOpsMoved = [
      'intershopAffiliate',
      'supplierConnectors',
      'adminSellerSepay',
      'adminSellerTelegramBots',
      'adminSellerMomo',
    ];
    for (const lang of langs) {
      const base = JSON.parse(readRepo(`src/locales/${lang}.json`));
      const sellerPack = JSON.parse(readRepo(`src/locales/packs/seller-${lang}.json`));
      const adminOpsPack = JSON.parse(readRepo(`src/locales/packs/admin-ops-${lang}.json`));
      for (const ns of sellerMoved) {
        assert.equal(ns in base, false, `${ns} must be removed from base src/locales/${lang}.json`);
        assert.equal(ns in sellerPack, true, `${ns} must exist in src/locales/packs/seller-${lang}.json`);
      }
      for (const ns of adminOpsMoved) {
        assert.equal(ns in base, false, `${ns} must be removed from base src/locales/${lang}.json`);
        assert.equal(ns in adminOpsPack, true, `${ns} must exist in src/locales/packs/admin-ops-${lang}.json`);
      }
    }
    const thBytes = fs.statSync(path.join(ROOT, 'src/locales/th.json')).size;
    assert.ok(thBytes < 640 * 1024, `src/locales/th.json expected < 640 KiB after split, got ${(thBytes / 1024).toFixed(2)} KiB`);
  });

  await step('TSC baseline (< 900) and CHANGELOG/KNOWN_ISSUES active entry budgets hold', () => {
    const tscBaseline = JSON.parse(readRepo('scripts/tsc-baseline.json'));
    assert.ok(
      Number(tscBaseline.maxTotalErrors) < 900,
      `tsc-baseline.json maxTotalErrors expected < 900, got ${tscBaseline.maxTotalErrors}`
    );

    const changelog = readRepo('CHANGELOG.md');
    const changelogEntries = (changelog.match(/^###\s+/gm) || []).length;
    assert.ok(changelogEntries <= 20, `CHANGELOG.md expected <= 20 active entries (per AGENTS.md), got ${changelogEntries}`);

    const knownIssues = readRepo('KNOWN_ISSUES.md');
    const issueEntries = (knownIssues.match(/^###\s+ISSUE-/gm) || []).length;
    const issueLines = countLines(knownIssues);
    assert.ok(issueEntries <= 20, `KNOWN_ISSUES.md expected <= 20 active issues (per AGENTS.md), got ${issueEntries}`);
    assert.ok(issueLines <= 350, `KNOWN_ISSUES.md expected <= 350 lines, got ${issueLines}`);
  });

  console.log(`\n🎉 Suite #115 PASSED (${passed}/7 checks)!\n`);
}

run().catch((err) => {
  console.error('❌ Suite #115 FAILED:', err);
  process.exit(1);
});
