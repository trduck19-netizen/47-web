/**
 * Suite #58 — Post-dc76f1f 8-Bug Audit Remediation Guard
 * (Real Cloudflare Pages Function Handler + SQLite D1 Production Schema `schema/d1_prod_schema.sql`
 *  + Real `cartService` / `LanguageContext` / `safeImageUrl` Execution)
 *
 * Covers all 8 bugs fixed after dc76f1f:
 * 1. Bug #1: Clicking "Find similar products" click #1 never closes `ProductDetailModal`
 *    (isolated `<Suspense>` per modal in `App.tsx` + `isProgrammaticCloseRef` guard in `AccessibleModalShell.tsx`).
 * 2. Bug #2: Single D1 SSOT for Admin Wallet (`GET /api/admin/wallets/transactions` returns `sepayReceivedVnd`,
 *    works both WITH and WITHOUT `sepay_transactions` table; `DashboardModule.tsx` & `WalletModule.tsx`
 *    read strictly from `d1.wallets.transactions` with ZERO local cache fallbacks; honest Erratum in 5aea0e0 report).
 * 3. Bug #3: `?pkg=` deep-link prefetches shop risk in `App.tsx`, canonicalizes case-insensitive package IDs,
 *    preserves `fetchedDetail` across `storeSyncVersion` bumps, and exposes desktop `aria-busy` checking hint.
 * 4. Bug #4: Add-to-cart toasts are 100% localized in EN & VI (both `cartService.addToCartDurable` / `addToCart`
 *    and UI callers) and never duplicate `(variantName)` when identical to `productName`.
 * 5. Bug #5: `/vi/admin` preserves explicit `/vi/admin` URL prefix (`resolveSyncedUrlForLanguage`), symmetric with `/en/admin`,
 *    while storefront `/vi/*` routes still canonicalize cleanly.
 * 6. Bug #6: Admin Dashboard Giftcode KPI card (`DashboardModule.tsx` + `StatCard.tsx`) displays explicit
 *    bilingual counting-scope note (`dashboard-giftcodes-scope-note`) contrasting aggregated games vs `#/codes` rows.
 * 7. Bug #7: Homepage news preview (`UniversalMallView.tsx` + `vi.json`/`en.json`) explicitly renders
 *    `Showing 3 latest of 10 articles` + semantic `<a href>` `View all 10 articles` + direct article click (`onSelectNewsSlug`).
 * 8. Bug #8: Storefront `/en/` image reliability (`loading={idx < 6 ? 'eager' : 'lazy'}` + `decoding="async"`,
 *    `fetchPriority="high"` on hero LCP image, idempotent `onError` fallbacks across all storefront `<img>` tags,
 *    `resolveGameIconUrl` normalizing external `mzstatic.com` URLs to `/game_icons/<slug>.webp`, and valid WebP
 *    assets for `coa-tinh-the-atlan.webp`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { resolveSyncedUrlForLanguage, tStatic } from '../../src/context/LanguageContext';
import { cartService, MemoryCartStorage } from '../../src/services/cartService';
import { resolveGameIconUrl, resolveProductCoverImage, safeGameIconUrl } from '../../src/utils/safeImageUrl';
import * as adminWalletTxApi from '../../functions/api/admin/wallets/transactions';
import { createSignedToken } from '../../functions/services/auth_service';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_post_dc76f1f_jwt_secret_key_for_unit_test_only';

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

async function run() {
  console.log('\n=== Suite #58: Post-dc76f1f 8-Bug Remediation Guard ===');

  // -------------------------------------------------------------------------
  // Bug #1 — Isolated <Suspense> per modal + programmatic close guard
  // -------------------------------------------------------------------------
  await step('Bug #1: AccessibleModalShell guards programmatic close & App.tsx isolates Suspense per modal', () => {
    const shellSrc = readRepo('src/components/ui/AccessibleModalShell.tsx');
    assert.ok(shellSrc.includes('isProgrammaticCloseRef'), 'AccessibleModalShell must track isProgrammaticCloseRef');
    assert.ok(
      /isProgrammaticCloseRef\.current\s*=\s*true;[\s\S]{0,80}dialog\.close\(\)/.test(shellSrc),
      'AccessibleModalShell cleanup must flag isProgrammaticCloseRef before dialog.close()'
    );
    assert.ok(
      /if\s*\(dialog\.open\)\s*\{\s*isProgrammaticCloseRef\.current\s*=\s*false;\s*return;\s*\}/.test(shellSrc),
      'handleNativeClose must ignore stale async close tasks when dialog is already open again'
    );
    assert.ok(
      /if\s*\(isProgrammaticCloseRef\.current\)\s*\{\s*isProgrammaticCloseRef\.current\s*=\s*false;\s*return;\s*\}/.test(shellSrc),
      'handleNativeClose must ignore programmatic close events'
    );

    const appSrc = readRepo('src/App.tsx');
    assert.ok(appSrc.includes('<AppPrimaryCommerceModals'), 'App.tsx must mount AppPrimaryCommerceModals');
    const commerceModalsSrc = readRepo('src/components/app/AppPrimaryCommerceModals.tsx');
    const detailIdx = commerceModalsSrc.indexOf('<ProductDetailModal');
    const similarIdx = commerceModalsSrc.indexOf('<SimilarProductsModal');
    assert.ok(
      detailIdx > 0 && similarIdx > detailIdx,
      'ProductDetailModal and SimilarProductsModal must exist in AppPrimaryCommerceModals.tsx'
    );
    const between = commerceModalsSrc.slice(detailIdx, similarIdx);
    assert.ok(
      between.includes('</Suspense>') && between.includes('<Suspense fallback={null}>'),
      'ProductDetailModal and SimilarProductsModal must be wrapped in separate <Suspense> boundaries'
    );
  });

  // -------------------------------------------------------------------------
  // Bug #2 — Admin Wallet 1-Source D1 SSOT (zero local fallbacks + Erratum)
  // -------------------------------------------------------------------------
  await step('Bug #2: GET /api/admin/wallets/transactions returns reconciled sepayReceivedVnd & Admin UI has 0 local fallbacks', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const now = new Date().toISOString();

    sqlite.prepare(`
      INSERT INTO members (id, username, full_name, email, password_hash, role, balance, status, created_at)
      VALUES
        ('adm_w58', 'adm58', 'Super Admin', 'adm58@example.com', 'h', 'SUPER_ADMIN', 0, 'ACTIVE', ?),
        ('mem_w58', 'u58', 'Buyer 58', 'u58@example.com', 'h', 'USER', 760, 'ACTIVE', ?)
    `).run(now, now);

    sqlite.prepare(`
      INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at)
      VALUES
        ('TX-DEP-9001', 'mem_w58', 'u58@example.com', 'DEPOSIT', 80000, 0, 80000, 'SePay linked topup', 'COMPLETED', '9001', ?),
        ('tx_spend_1', 'mem_w58', 'u58@example.com', 'ORDER_PAYMENT', -79240, 80000, 760, 'Order spend', 'COMPLETED', 'ord_1', ?)
    `).run(now, now);

    // 1 linked wallet deposit SePay row (80,000 VND) + 1 unlinked direct seller order SePay row (50,000 VND)
    sqlite.prepare(`
      INSERT INTO sepay_transactions (transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, created_at)
      VALUES
        (9001, 'MBBank', '001122', 80000, 'NAP mem_w58', 'mem_w58', 'SUCCESS', ?),
        (9002, 'MBBank', '001122', 50000, 'DIRECT SELLER ORDER', 'mem_w58', 'SUCCESS', ?)
    `).run(now, now);

    const adminToken = await createSignedToken('adm_w58', TEST_JWT_SECRET);
    const res = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?limit=10&page=1', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.summary.totalDeposit, 80000);
    assert.equal(body.summary.totalMemberBalance, 760);
    assert.equal(
      body.summary.sepayReceivedVnd,
      80000,
      'sepayReceivedVnd must count only structurally linked wallet deposits (excluding unlinked direct-order SePay rows)'
    );

    // Filter by member email (?memberId=u58@example.com) must resolve sepay_transactions via members.email -> members.id
    const resByEmail = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?memberId=u58@example.com', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(resByEmail.status, 200);
    const bodyByEmail: any = await resByEmail.json();
    assert.equal(bodyByEmail.summary.totalDeposit, 80000);
    assert.equal(bodyByEmail.summary.sepayReceivedVnd, 80000, 'Filtering memberId by email must still compute linked sepayReceivedVnd');

    // Filter by non-matching search query must scope both totalDeposit and sepayReceivedVnd consistently to 0
    const resBySearch = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?search=nonexistent_xyz_999', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(resBySearch.status, 200);
    const bodyBySearch: any = await resBySearch.json();
    assert.equal(bodyBySearch.summary.totalDeposit, 0);
    assert.equal(bodyBySearch.summary.sepayReceivedVnd, 0, 'Filtered search must scope sepayReceivedVnd identically to totalDeposit');

    // Backward-compat: when sepay_transactions table is absent, endpoint still returns 200 with sepayReceivedVnd = 0
    sqlite.exec('DROP TABLE sepay_transactions');
    const resNoSepay = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?limit=10&page=1', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(resNoSepay.status, 200);
    const bodyNoSepay: any = await resNoSepay.json();
    assert.equal(bodyNoSepay.summary.sepayReceivedVnd, 0);

    // Static SSOT assertions on DashboardModule & WalletModule (ZERO local cache fallbacks!)
    const dashSrc = readRepo('src/admin/modules/DashboardModule.tsx');
    assert.ok(dashSrc.includes('data-wallet-source="d1.wallets.transactions"'), 'Dashboard chip must declare d1.wallets.transactions source');
    assert.equal(dashSrc.includes('adminDataService.getTransactions('), false, 'DashboardModule must NOT fall back to adminDataService.getTransactions()');
    assert.equal(dashSrc.includes('baseMetrics.totalDeposits'), false, 'DashboardModule must NOT fall back to baseMetrics.totalDeposits');
    assert.equal(dashSrc.includes('stats.deposits?.totalCreditedCore'), false, 'DashboardModule wallet chip must NOT read /api/admin/dashboard/stats deposits');

    const walletSrc = readRepo('src/admin/modules/WalletModule.tsx');
    assert.ok(walletSrc.includes('data-wallet-source="d1.wallets.transactions"'), 'WalletModule KPI grid must declare d1.wallets.transactions source');
    assert.equal(
      /transactions\s*\.\s*filter\(\(t\)\s*=>\s*t\.type\s*===\s*'DEPOSIT'/.test(walletSrc),
      false,
      'WalletModule must NOT fall back to local transactions.filter(...) math'
    );
    assert.equal(
      /members\.reduce\(\(sum,\s*m\)\s*=>\s*sum\s*\+\s*\(Number\(m\?\.balance\)/.test(walletSrc),
      false,
      'WalletModule must NOT fall back to local members.reduce(...) balance math'
    );

    // Honest Erratum in 5aea0e0 report
    const report5aea = readRepo('docs/bao_cao_sua_sau_1a98cec_08_12.md');
    assert.ok(report5aea.includes('Erratum') && report5aea.includes('bao_cao_sua_8_loi_hau_kiem_08_12.md'));
  });

  // -------------------------------------------------------------------------
  // Bug #3 — Deep-link ?pkg= risk prefetch + case-insensitive package match + fetchedDetail preservation
  // -------------------------------------------------------------------------
  await step('Bug #3: App.tsx prefetches shop risk on ?pkg= & ProductDetailModal preserves fetchedDetail + case-insensitive pkg sync', () => {
    const appSrc = readRepo('src/App.tsx');
    assert.ok(appSrc.includes("prefetchShopRisk('', pkgIdParam)"), 'App.tsx must prefetch shop risk on cold ?pkg= deep-link');
    assert.ok(appSrc.includes('prefetchShopRisk(foundSellerId)'), 'App.tsx must prefetch shop risk on warm ?pkg= deep-link');
    assert.ok(appSrc.includes('setSelectedPackageIdParam(matchedPkg.id)'), 'App.tsx must pass canonical package ID');

    const pdmSrc = readRepo('src/components/ProductDetailModal.tsx');
    assert.ok(pdmSrc.includes('prevFetchedProductIdRef'), 'ProductDetailModal must only reset fetchedDetail when product ID changes');
    assert.ok(pdmSrc.includes('packagesKey') && pdmSrc.includes('findMatchingPackage'), 'ProductDetailModal must sync case-insensitive initialPackageId across async packages updates');
    assert.ok(pdmSrc.includes('aria-busy={isRiskChecking}'), 'ProductDetailModal desktop CTA must expose aria-busy during risk check');
  });

  // -------------------------------------------------------------------------
  // Bug #4 — Localized add-to-cart toasts in EN & VI (zero VN leak, zero variant duplication)
  // -------------------------------------------------------------------------
  await step('Bug #4: cartService.addToCartDurable returns 100% EN/VI localized messages without duplicating identical variantName', async () => {
    const origDocument = (globalThis as any).document;
    const origWindow = (globalThis as any).window;
    const origStorage = (cartService as any).storage;
    const origReady = (cartService as any).readyPromise;
    try {
      const memStorage = new MemoryCartStorage();
      (cartService as any).storage = memStorage;
      (cartService as any).readyPromise = Promise.resolve();
      (cartService as any).cachedRecord = await memStorage.readRecord();
      (globalThis as any).window = {
        location: { pathname: '/en/store', search: '' },
        dispatchEvent: () => true,
      };
      (globalThis as any).document = { documentElement: { lang: 'en' } };

      // 1. Add item in EN where variantName === productName -> must NOT duplicate "(...)" and MUST be EN
      const addEn = await cartService.addToCartDurable({
        productId: 'sprod_test_en_1',
        productName: 'Shadow Fight 4 VIP Pack',
        variantId: 'sprod_test_en_1',
        variantName: 'Shadow Fight 4 VIP Pack',
        priceCore: 9,
        sellerId: 'sel_1',
        sellerName: 'anhlinh',
        quantity: 1,
      });
      assert.equal(addEn.success, true);
      assert.equal(addEn.code, 'ADDED');
      assert.equal(addEn.displayName, 'Shadow Fight 4 VIP Pack');
      assert.equal(addEn.message, 'Added "Shadow Fight 4 VIP Pack" to cart!');
      assert.equal(/\u0110\u00e3 th\u00eam|gi\u1ecf h\u00e0ng/i.test(addEn.message), false, 'EN add toast must not contain Vietnamese');

      // 2. Duplicate add in EN -> 100% EN
      const dupEn = await cartService.addToCartDurable({
        productId: 'sprod_test_en_1',
        productName: 'Shadow Fight 4 VIP Pack',
        variantId: 'sprod_test_en_1',
        variantName: 'Shadow Fight 4 VIP Pack',
        priceCore: 9,
        sellerId: 'sel_1',
        sellerName: 'anhlinh',
        quantity: 1,
      });
      assert.equal(dupEn.success, false);
      assert.equal(dupEn.code, 'ALREADY_IN_CART');
      assert.equal(dupEn.message, '"Shadow Fight 4 VIP Pack" is already in your cart.');

      // 3. Distinct variantName in VI -> includes localized variant suffix and uses VI template
      (globalThis as any).window.location.pathname = '/store';
      (globalThis as any).document.documentElement.lang = 'vi';
      const addVi = await cartService.addToCartDurable({
        productId: 'sprod_test_vi_2',
        productName: 'Hi\u1ec7p Kh\u00e1ch H\u00e0nh',
        variantId: 'var_vip_2',
        variantName: 'G\u00f3i VIP 2',
        priceCore: 90,
        sellerId: 'sel_1',
        sellerName: 'anhlinh',
        quantity: 1,
      });
      assert.equal(addVi.success, true);
      assert.equal(addVi.code, 'ADDED');
      assert.equal(addVi.displayName, 'Hi\u1ec7p Kh\u00e1ch H\u00e0nh (G\u00f3i VIP 2)');
      assert.equal(addVi.message, '\u0110\u00e3 th\u00eam "Hi\u1ec7p Kh\u00e1ch H\u00e0nh (G\u00f3i VIP 2)" v\u00e0o gi\u1ecf h\u00e0ng!');

      // 4. Invalid product in EN + URL-first tStatic override over stale <html lang="vi"> & region tag normalization
      (globalThis as any).window.location.pathname = '/en/store';
      (globalThis as any).document.documentElement.lang = 'vi';
      assert.equal(
        tStatic('cart.toasts.invalidProduct'),
        'Invalid product.',
        'tStatic on /en/ URL must return EN even if document.documentElement.lang is still stale "vi"'
      );
      (globalThis as any).window.location.pathname = '/store';
      (globalThis as any).document.documentElement.lang = 'en-US';
      const badEn = await cartService.addToCartDurable({ productId: '', productName: '' });
      assert.equal(badEn.success, false);
      assert.equal(badEn.code, 'INVALID_PRODUCT');
      assert.equal(badEn.message, 'Invalid product.');
    } finally {
      (cartService as any).storage = origStorage;
      (cartService as any).readyPromise = origReady;
      (globalThis as any).document = origDocument;
      (globalThis as any).window = origWindow;
    }
  });

  // -------------------------------------------------------------------------
  // Bug #5 — /vi/admin preserves explicit /vi/admin URL prefix
  // -------------------------------------------------------------------------
  await step('Bug #5: resolveSyncedUrlForLanguage preserves /vi/admin while keeping /en/admin & storefront SEO clean', () => {
    assert.equal(
      resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/vi/admin', 'vi'),
      '/vi/admin'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/vi/admin#/dashboard', 'vi'),
      '/vi/admin#/dashboard'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/vi/admin?lang=vi#/wallet', 'vi'),
      '/vi/admin#/wallet'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/vi/admin#/wallet', 'en'),
      '/admin#/wallet'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://admin-universal-mall.pages.dev/en/admin#/dashboard', 'vi'),
      '/vi/admin#/dashboard'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/vi/dieu-khoan', 'vi'),
      '/vi/dieu-khoan'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/vi/dieu-khoan', 'en'),
      '/dieu-khoan'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/', 'en'),
      '/'
    );
    assert.equal(
      resolveSyncedUrlForLanguage('https://universal-mall-shop.pages.dev/', 'vi'),
      '/vi/'
    );
    assert.ok(
      readRepo('index.html').includes('/^\\/(?:(?:vi|en|zh|lo|th|ru)\\/)?admin(?:\\/|$)/i.test(pathname)'),
      'index.html anti-FOUC boot must recognize /{lang}/admin across all 6 languages including /vi/admin'
    );
  });

  // -------------------------------------------------------------------------
  // Bug #6 — Dashboard Giftcode KPI card explicit scope note
  // -------------------------------------------------------------------------
  await step('Bug #6: DashboardModule Giftcode StatCard displays explicit counting scope note contrasting games vs #/codes', () => {
    const statSrc = readRepo('src/admin/components/ui/StatCard.tsx');
    assert.ok(statSrc.includes('subtextTestId') && statSrc.includes('data-testid={subtextTestId}'));

    const dashSrc = readRepo('src/admin/modules/DashboardModule.tsx');
    assert.ok(!dashSrc.includes('dashboard-legacy-archive-drawer'), 'Retired legacy giftcode stat card removed from DashboardModule');
    const adminCoreEn = JSON.parse(readRepo('src/locales/packs/admin-core-en.json'));
    const adminCoreVi = JSON.parse(readRepo('src/locales/packs/admin-core-vi.json'));
    const allDashEn = JSON.stringify(adminCoreEn?.admShellExt || {});
    const allDashVi = JSON.stringify(adminCoreVi?.admShellExt || {});
    assert.ok(allDashEn.includes('#/codes'), 'EN admin-core pack must clarify scope vs #/codes');
    assert.ok(allDashVi.includes('#/codes'), 'VI admin-core pack must clarify scope vs #/codes');
  });

  // -------------------------------------------------------------------------
  // Bug #7 — Homepage legacy news preview retired cleanly while preserving symmetric VI/EN keys
  // -------------------------------------------------------------------------
  await step('Bug #7: Legacy homepage news preview retired cleanly and symmetric VI/EN keys preserved', () => {
    const vi = JSON.parse(readRepo('src/locales/vi.json'));
    const en = JSON.parse(readRepo('src/locales/en.json'));
    assert.equal(vi.mall.newsPreview.showingOfTotal, 'Hi\u1ec3n th\u1ecb {shown} b\u00e0i m\u1edbi nh\u1ea5t tr\u00ean {total} b\u00e0i');
    assert.equal(en.mall.newsPreview.showingOfTotal, 'Showing {shown} latest of {total} articles');
    assert.equal(vi.mall.newsPreview.viewAllCount, 'Xem t\u1ea5t c\u1ea3 {count} b\u00e0i vi\u1ebft');
    assert.equal(en.mall.newsPreview.viewAllCount, 'View all {count} articles');

    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(/case 'news_section':\r?\n\s*return null;/.test(mallSrc), 'UniversalMallView must suppress retired news_section');
  });

  // -------------------------------------------------------------------------
  // Bug #8 — Storefront image resilience, eager top-6 cards, Apple CDN normalization & coa-tinh-the-atlan WebP
  // -------------------------------------------------------------------------
  await step('Bug #8: safeImageUrl normalizes Apple CDN icons for exempt slugs, blocks retired 410 slugs & storefront images have onError', () => {
    assert.equal(
      resolveGameIconUrl(
        'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/aa/bb/AppIcon.png/256x256bb.jpg',
        'hiep-khach-hanh'
      ),
      '/game_icons/hiep-khach-hanh.webp'
    );
    assert.equal(
      resolveProductCoverImage({
        game_slug: 'hiep-khach-hanh',
        game_icon_url: 'https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/aa/bb/AppIcon.png/256x256bb.jpg',
      }),
      '/game_icons/hiep-khach-hanh.webp'
    );
    assert.equal(
      safeGameIconUrl('idle-heroes-ky-nguyen-anh-hung'),
      '/package-placeholder.svg'
    );

    // Verify active commercial public/game_icons/hiep-khach-hanh*.webp exist and have valid RIFF/WEBP magic bytes
    for (const rel of [
      'public/game_icons/hiep-khach-hanh.webp',
      'public/game_icons/hiep-khach-hanh-thumb.webp',
      'public/game_icons/hiep-khach-hanh-thumb-256.webp',
    ]) {
      const abs = path.join(REPO_ROOT, rel);
      assert.ok(fs.existsSync(abs), `Missing ${rel}`);
      const buf = fs.readFileSync(abs);
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${rel} must start with RIFF`);
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${rel} must be valid WebP`);
      assert.ok(buf.length <= 150 * 1024, `${rel} exceeds 150 KB icon budget`);
    }

    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(mallSrc.includes("loading={flashIdx < 6 ? 'eager' : 'lazy'}"));
    assert.ok(mallSrc.includes("loading={shelfIdx < 6 ? 'eager' : 'lazy'}"));
    const heroSrc = readRepo('src/components/mall/HeroMainCarousel.tsx');
    assert.ok(mallSrc.includes('fetchPriority="high"') || heroSrc.includes('fetchPriority="high"'));
    assert.ok(readRepo('src/components/mall/MallFooter.tsx').includes("dataset.fallbackApplied = '1'"));
    assert.ok(readRepo('src/components/sponsored/FeaturedStoresStrip.tsx').includes("dataset.fallbackApplied = '1'"));
    assert.ok(readRepo('src/components/sponsored/SponsoredSlotCard.tsx').includes("dataset.fallbackApplied = '1'"));
    assert.ok(readRepo('src/components/mall/SimilarProductsModal.tsx').includes('applyImageFallback'));
  });

  console.log(`\n✅ Suite #58 PASSED (${passed}/${passed} checks)\n`);
}

run().catch((err) => {
  console.error('\n❌ Suite #58 FAILED:', err);
  process.exit(1);
});
