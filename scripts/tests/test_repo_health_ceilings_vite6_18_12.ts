/**
 * Suite #138 — Repo Health, Architecture Ceiling Relief, Vite 6.4.6 CVE Closure & Memory SSOT Sync
 *
 * Verifies:
 * 1. Relaxed architecture headroom: src/App.tsx <= 1,150 lines (ceiling 1,350) &
 *    functions/_worker.ts <= 2,850 lines (ceiling 3,200).
 * 2. Extracted modules exist, export properly, wire cleanly, and are registered in i18n guard:
 *    - functions/routes/admin_core_routes.ts (handleAdminCoreRoutes, handleAdminSellerModerationRoutes)
 *    - src/components/app/AppPrimaryCommerceModals.tsx
 *    - src/components/app/AppPortalShells.tsx
 *    - src/hooks/useAppPopStateSync.ts
 * 3. Real workerEntry.fetch(...) runtime routing against schema/d1_prod_schema.sql (node:sqlite)
 *    for extracted admin core & moderation routes plus pinned 8c-10 member routes.
 * 4. package.json stays on patched Vite >= 6.4.6 (preventing vulnerable Vite 5.x regression)
 *    and PROJECT_MEMORY.md reflects 3 SSOT origins (guide-universal-mall), 115 migrations & 38 modules.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import {
  handleAdminCoreRoutes,
  handleAdminSellerModerationRoutes,
} from '../../functions/routes/admin_core_routes';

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
  console.log('=== Suite #138: Repo Health, Architecture Ceilings, Vite 6 & Memory SSOT ===');

  await step('Headroom ceilings hold: src/App.tsx <= 1,150 lines and functions/_worker.ts <= 2,850 lines', () => {
    const appLines = countLines(readRepoUtf8('src/App.tsx'));
    const workerLines = countLines(readRepoUtf8('functions/_worker.ts'));
    assert.ok(appLines <= 1150, `src/App.tsx must stay <= 1,150 lines after modularization, got ${appLines}`);
    assert.ok(
      workerLines <= 2850,
      `functions/_worker.ts must stay <= 2,850 lines after modularization, got ${workerLines}`
    );
  });

  await step('Extracted worker & App modules exist, export cleanly, wire properly & register in i18n scanner', () => {
    for (const rel of [
      'functions/routes/admin_core_routes.ts',
      'src/components/app/AppPrimaryCommerceModals.tsx',
      'src/components/app/AppPortalShells.tsx',
      'src/hooks/useAppPopStateSync.ts',
    ]) {
      assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing extracted module: ${rel}`);
    }

    assert.equal(typeof handleAdminCoreRoutes, 'function');
    assert.equal(typeof handleAdminSellerModerationRoutes, 'function');

    const workerSrc = readRepoUtf8('functions/_worker.ts');
    assert.ok(workerSrc.includes("from './routes/admin_core_routes'"));
    assert.ok(workerSrc.includes('handleAdminCoreRoutes(routeCtx)'));
    assert.ok(workerSrc.includes('handleAdminSellerModerationRoutes(routeCtx)'));

    const appSrc = readRepoUtf8('src/App.tsx');
    assert.ok(appSrc.includes('useAppPopStateSync'));
    assert.ok(appSrc.includes('AppPrimaryCommerceModals'));
    assert.ok(appSrc.includes('SellerPortalShell'));
    assert.ok(appSrc.includes('AdminPortalShell'));
    assert.ok(appSrc.includes('<AppDialogHost />'));

    const i18nScannerSrc = readRepoUtf8('scripts/check-hardcoded-i18n.cjs');
    assert.ok(i18nScannerSrc.includes("'src/components/app/AppPrimaryCommerceModals.tsx'"));
    assert.ok(i18nScannerSrc.includes("'src/components/app/AppPortalShells.tsx'"));
  });

  await step('Real workerEntry.fetch routes extracted Admin Core, Moderation & pinned Member endpoints cleanly', async () => {
    const harness = createProdSchemaD1Harness();
    try {
      const env = {
        DB: harness.db,
        JWT_SECRET: 'test_jwt_secret_suite_138_minimum_32_chars_0000',
        ADMIN_API_KEY: 'test_admin_key_suite_138_minimum_32_chars_0000',
        MARKETPLACE_CODE_KEY: 'test_mkt_key_suite_138_minimum_32_chars_0000',
        PASSWORD_PEPPER: 'test_pepper_suite_138_minimum_32_chars_0000',
        ASSETS: {
          fetch: async () =>
            new Response('<html><body>ok</body></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            }),
        },
      };
      const ctx = {
        waitUntil: () => {},
        passThroughOnException: () => {},
      } as unknown as ExecutionContext;

      const rMigrate = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/admin/migrate'),
        env as never,
        ctx
      );
      assert.equal(rMigrate.status, 403, '/api/admin/migrate must stay permanently locked (403)');
      const migrateJson = (await rMigrate.json()) as { error?: string };
      assert.equal(migrateJson.error, 'ENDPOINT_PERMANENTLY_LOCKED');

      for (const ep of [
        '/api/admin/orders',
        '/api/admin/settings',
        '/api/admin/dashboard/stats',
        '/api/admin/sellers',
        '/api/admin/seller-products',
        '/api/admin/ai/config',
        '/api/admin/scam-risk/config',
      ]) {
        const res = await workerEntry.fetch(
          new Request(`https://universal-mall-shop.pages.dev${ep}`),
          env as never,
          ctx
        );
        assert.ok([401, 403].includes(res.status), `Unauth GET ${ep} must return 401/403, got ${res.status}`);
      }

      const rAdjustGet = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/admin/members/adjust-balance', { method: 'GET' }),
        env as never,
        ctx
      );
      assert.equal(rAdjustGet.status, 405, 'GET /api/admin/members/adjust-balance must return 405 before 8c-10');

      const rResetPw = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/admin/members/mem_138/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
        env as never,
        ctx
      );
      assert.ok([401, 403].includes(rResetPw.status), `Pinned 8c-10 reset-password must return 401/403, got ${rResetPw.status}`);
    } finally {
      harness.raw.close();
    }
  });

  await step('Vite stays patched (>= 6.4.6) and PROJECT_MEMORY.md reflects 3 origins, 115 migrations & 38 modules', () => {
    const pkg = JSON.parse(readRepoUtf8('package.json')) as {
      devDependencies?: Record<string, string>;
    };
    const viteRange = String(pkg.devDependencies?.vite || '');
    const m = viteRange.match(/(\d+)\.(\d+)\.(\d+)/);
    assert.ok(m, `package.json devDependencies.vite must specify semver, got ${viteRange}`);
    const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const isPatched =
      major > 6 || (major === 6 && (minor > 4 || (minor === 4 && patch >= 6)));
    assert.equal(isPatched, true, `Vite must stay >= 6.4.6 (CVE closure), got ${viteRange}`);

    const mem = readRepoUtf8('PROJECT_MEMORY.md');
    assert.ok(mem.includes('guide-universal-mall.pages.dev'), 'PROJECT_MEMORY.md must document guide-universal-mall.pages.dev');
    assert.ok(mem.includes('115'), 'PROJECT_MEMORY.md must document 115 D1 migrations');
    assert.ok(mem.includes('38 lazy-loaded Admin Modules'), 'PROJECT_MEMORY.md must document 38 lazy-loaded Admin Modules');
  });

  console.log(`\n🎉 ALL ${passed} SUITE #138 CHECKS PASSED!`);
}

main().catch((err) => {
  console.error('❌ Suite #138 FAILED:', err);
  process.exit(1);
});
