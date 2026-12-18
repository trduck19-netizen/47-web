/**
 * Suite #82 — Worker & App Modularization + Root README Verification
 *
 * Verifies:
 * 1. Line-budget reductions: `functions/_worker.ts <= 3,600` lines and `src/App.tsx <= 1,500` lines.
 * 2. Presence, exports, clean wiring, i18n registration (`AppSecondaryModals.tsx` in
 *    `scripts/check-hardcoded-i18n.cjs`), and `SharePayload` re-export across all 7
 *    `functions/routes/*.ts` files and 4 new `src/` helper/hook/modal modules.
 * 3. Real `workerEntry.fetch(...)` runtime routing against real D1 (`schema/d1_prod_schema.sql`
 *    in `node:sqlite`): `/sitemap.xml` (200 XML), `/api/health` (200), `/api/seller/portal-config`
 *    (200), `/api/seller/affiliate/settlements` (401), `/api/seller/sepay` (401), `/api/cart`
 *    (401), `/game-icons/does-not-exist.webp` (404 non-HTML), `/game_icons/does-not-exist.webp`
 *    (404 non-HTML via `game_icon_routes.ts`), and `/api/stores/mod82-shop` (200 JSON).
 * 4. `README.md` exists, UTF-8 without BOM, documents core architecture & SSOT links, and
 *    contains ZERO secrets or Cloudflare resource IDs (`f1c32d22`, `1c5de505`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import {
  methodNotAllowedJson,
  methodNotAllowedText,
} from '../../functions/routes/route_types';
import {
  escapeSitemapXml,
  generateDynamicSitemapXml,
  handleDynamicSitemap,
} from '../../functions/routes/sitemap_routes';
import { handleGameIconRequest } from '../../functions/routes/game_icon_routes';
import { handleSellerPortalRoutes } from '../../functions/routes/seller_portal_routes';
import { handleSellerGatewaysRoutes } from '../../functions/routes/seller_gateways_routes';
import {
  handleCommunityAndEngagementRoutes,
  handleCustomerExperienceRoutes,
} from '../../functions/routes/customer_experience_routes';
import { resolveSeoEntityMetadata } from '../../functions/routes/seo_entity_resolvers';
import {
  extractStoreSlugFromUrl,
  mapLegacyTabToMallSubView,
  resolvePathForMallSubView,
  stripLangPrefix,
  withLangPrefix,
} from '../../src/utils/appRoutingHelpers';

const ROOT = process.cwd();
let passed = 0;

function readRepoUtf8(relPath: string): string {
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

async function main() {
  console.log('=== Suite #82: Worker & App Modularization + README Verification ===');

  // ---------------------------------------------------------------------------
  // 1. Line budgets for functions/_worker.ts & src/App.tsx
  // ---------------------------------------------------------------------------
  await step('Line budgets enforced: functions/_worker.ts <= 3,600 lines and src/App.tsx <= 1,500 lines', () => {
    const workerSrc = readRepoUtf8('functions/_worker.ts');
    const appSrc = readRepoUtf8('src/App.tsx');

    const workerLines = countLines(workerSrc);
    const appLines = countLines(appSrc);

    assert.ok(
      workerLines <= 3600,
      `functions/_worker.ts must stay <= 3600 lines, got ${workerLines}`
    );
    assert.ok(
      appLines <= 1500,
      `src/App.tsx must stay <= 1500 lines, got ${appLines}`
    );
  });

  // ---------------------------------------------------------------------------
  // 2. Modular file inventory, clean wiring, i18n scanner & SharePayload re-export
  // ---------------------------------------------------------------------------
  await step('All 7 functions/routes/*.ts and 4 src/ modules exist, export properly, wire cleanly & register i18n', () => {
    const workerRouteFiles = [
      'functions/routes/route_types.ts',
      'functions/routes/sitemap_routes.ts',
      'functions/routes/game_icon_routes.ts',
      'functions/routes/seller_portal_routes.ts',
      'functions/routes/seller_gateways_routes.ts',
      'functions/routes/customer_experience_routes.ts',
      'functions/routes/seo_entity_resolvers.ts',
    ];
    for (const rel of workerRouteFiles) {
      assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing worker route module: ${rel}`);
    }

    assert.equal(typeof methodNotAllowedJson, 'function');
    assert.equal(typeof methodNotAllowedText, 'function');
    assert.equal(typeof escapeSitemapXml, 'function');
    assert.equal(typeof generateDynamicSitemapXml, 'function');
    assert.equal(typeof handleDynamicSitemap, 'function');
    assert.equal(typeof handleGameIconRequest, 'function');
    assert.equal(typeof handleSellerPortalRoutes, 'function');
    assert.equal(typeof handleSellerGatewaysRoutes, 'function');
    assert.equal(typeof handleCommunityAndEngagementRoutes, 'function');
    assert.equal(typeof handleCustomerExperienceRoutes, 'function');
    assert.equal(typeof resolveSeoEntityMetadata, 'function');

    const workerSrc = readRepoUtf8('functions/_worker.ts');
    for (const workerImportRef of [
      "./routes/route_types",
      "./routes/sitemap_routes",
      "./routes/game_icon_routes",
      "./routes/seller_portal_routes",
      "./routes/seller_gateways_routes",
      "./routes/customer_experience_routes",
      "./routes/seo_entity_resolvers",
      'handleDynamicSitemap(',
      'handleGameIconRequest(',
      'handleSellerPortalRoutes(',
      'handleSellerGatewaysRoutes(',
      'handleCommunityAndEngagementRoutes(',
      'handleCustomerExperienceRoutes(',
      'resolveSeoEntityMetadata(',
    ]) {
      assert.ok(
        workerSrc.includes(workerImportRef),
        `functions/_worker.ts missing modular wiring reference: ${workerImportRef}`
      );
    }

    const appModules = [
      'src/utils/appRoutingHelpers.ts',
      'src/hooks/useAppDataBootstrap.ts',
      'src/hooks/useAppShareAndBookmarks.ts',
      'src/components/app/AppSecondaryModals.tsx',
    ];
    for (const rel of appModules) {
      assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing app modular file: ${rel}`);
    }

    const appSrc = readRepoUtf8('src/App.tsx');
    const portalShellsSrc = readRepoUtf8('src/components/app/AppPortalShells.tsx');
    for (const appWiringRef of [
      './utils/appRoutingHelpers',
      './hooks/useAppDataBootstrap',
      './hooks/useAppShareAndBookmarks',
      './components/app/AppSecondaryModals',
      'useAppDataBootstrap(',
      'useAppShareAndBookmarks(',
      '<AppSecondaryModals',
      '<SellerPortalShell',
    ]) {
      assert.ok(
        appSrc.includes(appWiringRef),
        `src/App.tsx missing modular wiring reference: ${appWiringRef}`
      );
    }
    assert.ok(
      portalShellsSrc.includes('<SellerPortalSecondaryModals'),
      'src/components/app/AppPortalShells.tsx missing modular wiring reference: <SellerPortalSecondaryModals'
    );

    assert.match(
      appSrc,
      /export\s+type\s*\{\s*SharePayload\s*\}/,
      'src/App.tsx must continue re-exporting SharePayload'
    );

    const i18nScannerSrc = readRepoUtf8('scripts/check-hardcoded-i18n.cjs');
    assert.ok(
      i18nScannerSrc.includes("'src/components/app/AppSecondaryModals.tsx'"),
      'scripts/check-hardcoded-i18n.cjs must include src/components/app/AppSecondaryModals.tsx'
    );

    // Exercise pure appRoutingHelpers functions under Node runtime
    assert.equal(stripLangPrefix('/en/gian-hang/pine-store'), '/gian-hang/pine-store');
    assert.equal(withLangPrefix('/store', 'vi'), '/vi/store');
    assert.equal(withLangPrefix('/vi/store', 'en'), '/store');
    assert.equal(extractStoreSlugFromUrl('/en/gian-hang/pine-store/'), 'pine-store');
    assert.equal(resolvePathForMallSubView('deal-hunter', 'en', ''), '/deals');
    assert.equal(resolvePathForMallSubView('deal-hunter', 'vi', ''), '/vi/san-gia');
    assert.equal(mapLegacyTabToMallSubView('seller-center'), 'seller');
    assert.equal(mapLegacyTabToMallSubView('deal-hunter'), 'deal-hunter');
  });

  // ---------------------------------------------------------------------------
  // 3. Real worker.fetch(...) runtime routing against real D1 schema
  // ---------------------------------------------------------------------------
  const { db, raw: rawSqlite } = createProdSchemaD1Harness();
  try {
    await step('Real worker.fetch runtime routing on D1 (sitemap, health, portal-config, 401 auth gates, 404 non-HTML icons)', async () => {
      await db
        .prepare(`
          INSERT OR REPLACE INTO system_settings (key, value, updated_at)
          VALUES ('wcg_marketplace_config_v1', ?, datetime('now'))
        `)
        .bind(
          JSON.stringify({
            platform_wallet_enabled: false,
            affiliate_enabled: true,
            affiliate_direct_settlement_enabled: true,
            direct_sepay_global_enabled: true,
            direct_sepay_fee_pct: 0,
          })
        )
        .run();

      await db
        .prepare(`
          INSERT INTO members (
            id, username, full_name, display_name, email, role, status,
            balance, email_verified, trust_score, password_hash, created_at
          ) VALUES ('usr_mod82', 'mod82shop', 'Mod82 Owner', 'Mod82 Owner', 'mod82@test.local', 'MEMBER', 'ACTIVE', 0, 1, 100, 'pbkdf2_placeholder', datetime('now'))
        `)
        .run();

      await db
        .prepare(`
          INSERT INTO sellers (
            id, owner_member_id, name, slug, status, created_at, updated_at
          ) VALUES ('sel_mod82', 'usr_mod82', 'Mod 82 Shop', 'mod82-shop', 'ACTIVE', datetime('now'), datetime('now'))
        `)
        .run();

      await db
        .prepare(`
          INSERT INTO seller_products (
            id, seller_id, game_slug, game_name, name, cover_url, price_core, status, is_paused, created_at, updated_at
          ) VALUES ('prod_mod82_1', 'sel_mod82', 'digital-tools', 'Digital Tools', 'Mod 82 Tool', '/game_icons/digital-tools.webp', 50000, 'APPROVED', 0, datetime('now'), datetime('now'))
        `)
        .run();

      const env: any = {
        DB: db,
        SITE_URL: 'https://universal-mall-shop.pages.dev',
        JWT_SECRET: 'synthetic_suite82_jwt_secret_key_for_test_0001',
        PASSWORD_PEPPER: 'synthetic_suite82_pepper_key_for_test_0001',
        MARKETPLACE_CODE_KEY: 'synthetic_suite82_code_key_for_test_0001',
        ADMIN_API_KEY: 'synthetic_suite82_admin_api_key_for_test_0001',
        ASSETS: {
          fetch: async () =>
            new Response('Not Found', {
              status: 404,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' },
            }),
        },
      };
      const ctx: any = {
        waitUntil: () => {},
        passThroughOnException: () => {},
      };
      const origin = 'https://universal-mall-shop.pages.dev';

      // Reset module-level sitemap cache before testing fresh D1 generation
      (globalThis as any).__wcg_sitemap_xml = undefined;
      (globalThis as any).__wcg_sitemap_time = 0;

      // 3a. /sitemap.xml -> 200 XML
      const sitemapRes = await workerEntry.fetch(new Request(`${origin}/sitemap.xml?fresh=1`), env, ctx);
      assert.equal(sitemapRes.status, 200);
      const sitemapCt = (sitemapRes.headers.get('content-type') || '').toLowerCase();
      assert.ok(sitemapCt.includes('xml'), `Expected XML Content-Type for /sitemap.xml, got "${sitemapCt}"`);
      const sitemapXml = await sitemapRes.text();
      assert.ok(sitemapXml.includes('<?xml'), '/sitemap.xml must start with XML declaration');
      assert.ok(sitemapXml.includes('<urlset') && sitemapXml.includes('</urlset>'));
      assert.ok(sitemapXml.includes('/gian-hang/mod82-shop</loc>'), 'Dynamic sitemap must include seeded ACTIVE shop');
      assert.ok(sitemapXml.includes('/product/prod_mod82_1</loc>'), 'Dynamic sitemap must include canonical EN product URL');
      assert.ok(sitemapXml.includes('/vi/san-pham/prod_mod82_1</loc>'), 'Dynamic sitemap must include canonical VI product URL');

      // 3b. /api/health -> 200 JSON
      const healthRes = await workerEntry.fetch(new Request(`${origin}/api/health`), env, ctx);
      assert.equal(healthRes.status, 200);
      const healthJson: any = await healthRes.json();
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.d1_ok, true);

      // 3c. /api/seller/portal-config -> 200 JSON
      const portalCfgRes = await workerEntry.fetch(new Request(`${origin}/api/seller/portal-config`), env, ctx);
      assert.equal(portalCfgRes.status, 200);
      const portalCfgJson: any = await portalCfgRes.json();
      assert.equal(portalCfgJson.success, true);
      assert.equal(portalCfgJson.portal_config?.platform_wallet_enabled, false);
      assert.equal(portalCfgJson.portal_config?.affiliate_direct_settlement_enabled, true);

      // 3d. /api/stores/:slug -> 200 JSON (verifies seller_portal_routes.ts runtime dispatch)
      const storeRes = await workerEntry.fetch(new Request(`${origin}/api/stores/mod82-shop`), env, ctx);
      assert.equal(storeRes.status, 200);
      const storeJson: any = await storeRes.json();
      assert.equal(storeJson.success, true);

      // 3e. Unauthenticated protected routes -> 401
      const affSettlementsRes = await workerEntry.fetch(
        new Request(`${origin}/api/seller/affiliate/settlements`),
        env,
        ctx
      );
      assert.equal(affSettlementsRes.status, 401, '/api/seller/affiliate/settlements unauth must return 401');

      const sepayRes = await workerEntry.fetch(new Request(`${origin}/api/seller/sepay`), env, ctx);
      assert.equal(sepayRes.status, 401, '/api/seller/sepay unauth must return 401');

      const cartRes = await workerEntry.fetch(new Request(`${origin}/api/cart`), env, ctx);
      assert.equal(cartRes.status, 401, '/api/cart unauth must return 401');

      // 3f. Missing icon assets -> 404 non-HTML when legacy enabled (and 410 on /game_icons/* when disabled)
      const legacyIconGoneRes = await workerEntry.fetch(new Request(`${origin}/game_icons/does-not-exist.webp`), env, ctx);
      assert.equal(legacyIconGoneRes.status, 410, '/game_icons/does-not-exist.webp must return 410 when legacy portal disabled');

      const legacyTestEnv = { ...env, ENABLE_LEGACY_GAME_PORTAL: 'true' };
      for (const missingIconPath of ['/game-icons/does-not-exist.webp', '/game_icons/does-not-exist.webp']) {
        const iconRes = await workerEntry.fetch(new Request(`${origin}${missingIconPath}`), legacyTestEnv, ctx);
        assert.equal(iconRes.status, 404, `${missingIconPath} must return 404`);
        const iconCt = (iconRes.headers.get('content-type') || '').toLowerCase();
        const iconBody = await iconRes.text();
        assert.equal(iconCt.includes('text/html'), false, `${missingIconPath} must not return text/html`);
        assert.equal(/<html/i.test(iconBody), false, `${missingIconPath} body must not contain <html>`);
      }
    });
  } finally {
    try {
      rawSqlite.close();
    } catch {}
  }

  // ---------------------------------------------------------------------------
  // 4. README.md UTF-8 without BOM, architecture/links & Rule 10 zero resource IDs
  // ---------------------------------------------------------------------------
  await step('README.md is UTF-8 without BOM, covers core architecture & SSOT docs, and contains 0 secrets/resource IDs', () => {
    const readmePath = path.join(ROOT, 'README.md');
    assert.equal(fs.existsSync(readmePath), true, 'Missing root README.md');

    const rawBytes = fs.readFileSync(readmePath);
    assert.ok(rawBytes.length >= 500, 'README.md unexpectedly short');
    // No UTF-8 BOM (EF BB BF) and no UTF-16 BOM (FF FE / FE FF)
    assert.equal(
      rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf,
      false,
      'README.md must not have UTF-8 BOM'
    );
    assert.equal(
      (rawBytes[0] === 0xff && rawBytes[1] === 0xfe) || (rawBytes[0] === 0xfe && rawBytes[1] === 0xff),
      false,
      'README.md must not have UTF-16 BOM'
    );

    const readmeText = new TextDecoder('utf-8', { fatal: true }).decode(rawBytes);

    for (const requiredSection of [
      'Universal Mall',
      'Zero Platform Custody',
      'Frontend',
      'Mobile',
      'Edge API',
      'Storage & Queues',
      'Testing & Engineering Guardrails',
      'npm test',
      'npm run build',
      'npm run deploy:all',
      'check:i18n',
      'check:hooks',
      'check:rule10',
      'tsc:ratchet',
    ]) {
      assert.ok(readmeText.includes(requiredSection), `README.md missing expected content: ${requiredSection}`);
    }

    for (const docLink of [
      'AGENTS.md',
      'PROJECT_MEMORY.md',
      'KNOWN_ISSUES.md',
      'GIT_WORKFLOW.md',
      'CHANGELOG.md',
    ]) {
      assert.ok(readmeText.includes(`(${docLink})`), `README.md missing SSOT link to (${docLink})`);
    }

    // Zero Cloudflare resource IDs or secret literals
    for (const forbiddenId of ['f1c32d22', '1c5de505']) {
      assert.equal(
        readmeText.toLowerCase().includes(forbiddenId),
        false,
        `README.md must NOT contain Cloudflare resource ID fragment "${forbiddenId}"`
      );
    }

    const secretPatterns = [
      /AIza[0-9A-Za-z_-]{20,}/,
      /sk_live_[0-9A-Za-z]{16,}/,
      /gh[pousr]_[0-9A-Za-z]{20,}/,
      /wcg_ai_usr_[0-9a-f]{16,}/i,
      /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
      /\b\d{8,12}:AA[0-9A-Za-z_-]{20,}\b/,
    ];
    for (const pat of secretPatterns) {
      assert.equal(pat.test(readmeText), false, `README.md matched forbidden secret pattern: ${pat}`);
    }

    // Also verify package.json registration & total suite count (82)
    const pkg = JSON.parse(readRepoUtf8('package.json'));
    assert.equal(
      pkg.scripts?.['test:modularization-readme'],
      'node --import tsx scripts/tests/test_worker_app_modularization_and_readme.ts'
    );
    const chainedSuites = String(pkg.scripts?.test || '')
      .split('&&')
      .map((s) => s.trim())
      .filter(Boolean);
    assert.ok(
      chainedSuites.includes('npm run test:modularization-readme'),
      'package.json scripts.test must run npm run test:modularization-readme'
    );
    assert.ok(
      chainedSuites.length >= 82,
      `Expected >= 82 suites in package.json scripts.test, got ${chainedSuites.length}`
    );
  });

  console.log(`\n🎉 Suite #82 PASSED (${passed}/4 checks)!`);
}

main().catch((err) => {
  console.error('❌ Suite #82 FAILED:', err);
  process.exit(1);
});
