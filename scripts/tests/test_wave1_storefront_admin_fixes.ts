/**
 * Suite #55 — Wave 1 Storefront & Admin Live Audit Remediation Guard
 * (Real Cloudflare Pages Function Handlers + SQLite D1 Production Schema `schema/d1_prod_schema.sql`)
 *
 * Covers every Wave 1 P0/P1 fix:
 * - W1.1 [D1 Behavioral]: `functions/api/orders/create.ts` strict real inventory (no synthetic code minting) -> 400 OUT_OF_STOCK, 0 codes minted, balance untouched.
 * - W1.2 [D1 Behavioral]: `functions/api/admin/wallets/transactions.ts` direct D1 ledger SSOT (aggregates DEPOSIT + ORDER_PAYMENT + PURCHASE + REFUND, filters ORDER_PAYMENT/PURCHASE together, fails closed 401 without auth).
 * - W1.3 [Assets & Worker]: `functions/_worker.ts` strips conditional headers before `env.ASSETS.fetch` on `/game_icons/*` so 304 never triggers false 404; verifies all 5 audited WebP icons exist in `public/game_icons/`.
 * - W1.4 [Storefront Layout & Routes]: `/dieu-khoan` mobile flex-col stack (`LegalDocumentShell.tsx`), `/tin-tuc` & `/tien-ich` route aliases (`App.tsx`), `/peer-market` breadcrumb, semantic `<h1>` on `/sap-ra-mat` & `/a-z`.
 * - W1.5 [Storefront Commerce UX]: Add-to-Cart + Wishlist on `/store` & `ProductDetailModal` (including guests), zero fake `5.0` on 0 reviews, deduplicated desktop description (`lg:hidden`), clickable brand -> `/gian-hang/`, real interactive `findSimilar` buttons, Top-Layer `<AccessibleModalShell>` on `UserWalletModal` & `PublicStoreView` (`Mã QR Shop`), `AuthModal` forgot password link.
 * - W1.6 [Currency, Guest Wallet, COD Honesty & Mobile Nav]: `1 Core = 1 đ` (zero `1,000 VND`), zero fake guest `?? 200` balance, honest COD roadmap copy, native `[popover="auto"]` notifications, 5-tab Mobile Bottom Nav Bar + lifted `QuickChatWidget`.
 * - W1.7 [Admin SSOT & Hygiene]: `WalletModule` direct D1 API + consistent Core unit, `CrawlerModule` reads `pine_auth_token` & guards `hasSyncCredentials()`, `AdminApp` single-source `pine_theme` + `App.tsx` guard, `LanguageSelector` Light/Dark admin styles, `AdminSidebar` 0 `<h1>` / 0 `truncate` / no duplicate `#/news` / accurate collapsed count, `AdminTopbar` full tab titles, `HomepageSectionsModule` `bg-indigo-600`, `CodeInventoryModule` `SearchableGameSelect` + dedup + dev-gated `Số ảo Web`, zero `118.69.182.44` / `"Rule 9"` / `wcg_peer_market_config_v1`, sequential `ContentCMSModule` headings.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import * as ordersCreateApi from '../../functions/api/orders/create';
import * as adminWalletTxApi from '../../functions/api/admin/wallets/transactions';
import { createSignedToken } from '../../functions/services/auth_service';
import { decodeHtmlEntities } from '../../src/utils/codeUtils';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_wave1_jwt_secret_key_for_unit_test_only';
const TEST_ADMIN_SYNC_SECRET = 'synthetic_wave1_admin_sync_secret_key_only';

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
  console.log('\n=== Suite #55: Wave 1 Storefront & Admin Live Audit Remediation ===');

  // -------------------------------------------------------------------------
  // W1.1 — Strict Real Inventory in orders/create.ts (D1 Production Schema)
  // -------------------------------------------------------------------------
  await step('W1.1: orders/create.ts fails closed 400 OUT_OF_STOCK with 0 synthetic codes minted', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const now = new Date().toISOString();

    sqlite.prepare(`
      INSERT INTO members (id, username, full_name, email, password_hash, role, balance, status, created_at)
      VALUES ('mem_w1_buyer', 'w1buyer', 'Wave1 Buyer', 'w1buyer@example.com', 'hash_placeholder', 'USER', 10000, 'ACTIVE', ?)
    `).run(now);

    // Digital product has stale stock_quantity=10 in store_products, but 0 real AVAILABLE rows in inventory_codes
    sqlite.prepare(`
      INSERT INTO store_products (id, title, game_slug, game_name, category, current_price, original_price, stock_quantity, is_active, created_at)
      VALUES ('prod_w1_empty_vault', 'Wave1 Empty Vault Code', 'shadow-fight-4', 'Shadow Fight 4', 'code', 100, 200, 10, 1, ?)
    `).run(now);
    sqlite.prepare(`
      INSERT OR REPLACE INTO system_settings (key, value, updated_at)
      VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', ?)
    `).run(now);

    const token = await createSignedToken('mem_w1_buyer', TEST_JWT_SECRET);

    const res = await ordersCreateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': 'w1_test_idem_key_0001',
        },
        body: JSON.stringify({
          productId: 'prod_w1_empty_vault',
          quantity: 1,
        }),
      }),
      env: {
        DB: db,
        JWT_SECRET: TEST_JWT_SECRET,
      },
    } as any);

    assert.equal(res.status, 400, 'Expected 400 OUT_OF_STOCK when real inventory_codes is empty');
    const json: any = await res.json();
    assert.equal(json.success, false);
    assert.equal(json.code, 'OUT_OF_STOCK');

    const mintedCount = (sqlite.prepare('SELECT COUNT(*) as c FROM inventory_codes').get() as any).c;
    assert.equal(mintedCount, 0, 'Must mint 0 synthetic codes into inventory_codes');

    const ordersCount = (sqlite.prepare('SELECT COUNT(*) as c FROM orders').get() as any).c;
    assert.equal(ordersCount, 0, 'Must create 0 orders when vault is empty');

    const balAfter = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_w1_buyer'").get() as any).balance;
    assert.equal(balAfter, 10000, 'Member balance must remain untouched');
  });

  // -------------------------------------------------------------------------
  // W1.2 — Direct D1 Admin Wallet Transactions API SSOT
  // -------------------------------------------------------------------------
  await step('W1.2: GET /api/admin/wallets/transactions enforces 401 fail-closed and aggregates D1 ledger accurately', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const now = new Date().toISOString();

    // Seed admin member + real JWT (mirrors WalletModule.tsx production auth flow)
    sqlite.prepare(`
      INSERT INTO members (id, username, full_name, email, password_hash, role, balance, status, created_at)
      VALUES ('mem_w1_admin', 'w1admin', 'Wave1 Admin', 'w1admin@example.com', 'hash_placeholder', 'SUPER_ADMIN', 0, 'ACTIVE', ?)
    `).run(now);
    const adminToken = await createSignedToken('mem_w1_admin', TEST_JWT_SECRET);

    // Unauthenticated must fail closed 401
    const unauthRes = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?limit=50'),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_SYNC_SECRET: TEST_ADMIN_SYNC_SECRET },
    } as any);
    assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401');

    // Seed real wallet_transactions rows across DEPOSIT, DEPOSIT_REVERSAL, ORDER_PAYMENT, PURCHASE, REFUND + FAILED row
    const insertTx = sqlite.prepare(`
      INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertTx.run('tx_dep_1', 'mem_1', 'buyer1@example.com', 'DEPOSIT', 80000, 0, 80000, 'SePay Deposit', 'COMPLETED', 'DEP-1', now);
    insertTx.run('tx_rev_1', 'mem_1', 'buyer1@example.com', 'DEPOSIT_REVERSAL', -10000, 80000, 70000, 'Deposit Reversal', 'COMPLETED', 'DEP-REV-1', now);
    insertTx.run('tx_dep_failed', 'mem_1', 'buyer1@example.com', 'DEPOSIT', 999999, 70000, 70000, 'Failed Deposit', 'FAILED', 'DEP-FAIL-1', now);
    insertTx.run('tx_ord_1', 'mem_1', 'buyer1@example.com', 'ORDER_PAYMENT', -1, 70000, 69999, 'Order Payment', 'COMPLETED', 'ORD-1', now);
    insertTx.run('tx_pur_1', 'mem_1', 'buyer1@example.com', 'PURCHASE', -9, 69999, 69990, 'Direct Purchase', 'COMPLETED', 'ORD-2', now);
    insertTx.run('tx_ref_1', 'mem_1', 'buyer1@example.com', 'REFUND', 5, 69990, 69995, 'Order Refund', 'COMPLETED', 'ORD-2', now);

    const authRes = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?limit=50', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
    } as any);

    assert.equal(authRes.status, 200);
    const data: any = await authRes.json();
    assert.equal(data.success, true);
    assert.equal(data.total, 6);
    assert.equal(data.summary.totalDeposit, 70000, 'totalDeposit must exclude FAILED rows and subtract DEPOSIT_REVERSAL (80000 - 10000)');
    assert.equal(data.summary.totalPurchase, 10, 'totalPurchase must sum ABS(amount) of completed ORDER_PAYMENT and PURCHASE');
    assert.equal(data.summary.totalRefund, 5);
    assert.equal(data.transactions.length, 6);

    // Filter by ORDER_PAYMENT must include both ORDER_PAYMENT & PURCHASE rows while keeping accurate global summary
    const filterRes = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?type=ORDER_PAYMENT&limit=50', {
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
    } as any);
    assert.equal(filterRes.status, 200);
    const filtered: any = await filterRes.json();
    assert.equal(filtered.total, 2, 'ORDER_PAYMENT filter must return both ORDER_PAYMENT and PURCHASE');
    assert.equal(filtered.summary.totalDeposit, 70000, 'Filtered view must still return accurate global completed summary');
    assert.equal(filtered.summary.totalPurchase, 10);
    assert.equal(filtered.summary.totalRefund, 5);
  });

  // -------------------------------------------------------------------------
  // W1.3 — Worker /game_icons/ Unconditional Asset Fetch & 5 Audited Icons
  // -------------------------------------------------------------------------
  await step('W1.3: _worker.ts strips conditional headers on /game_icons/ and all 5 audited icons exist', () => {
    const workerSrc = readRepo('functions/_worker.ts');
    assert.ok(
      workerSrc.includes("env.ASSETS.fetch(new Request(cleanAssetUrl.toString(), { method: 'GET' }))"),
      '_worker.ts handleGameIconRequest must strip conditional headers before env.ASSETS.fetch'
    );
    assert.ok(
      workerSrc.includes("request.method.toUpperCase() === 'HEAD'"),
      '_worker.ts handleGameIconRequest must strip response body for HEAD requests'
    );
    assert.ok(
      workerSrc.includes('res.body?.cancel?.().catch(() => {})') &&
        workerSrc.includes('cachedOut.body?.cancel?.().catch(() => {})'),
      '_worker.ts handleGameIconRequest must cancel unread ReadableStreams on HEAD requests'
    );
    assert.ok(
      workerSrc.includes('cache.put(cacheKey, cachedOut)'),
      '_worker.ts handleGameIconRequest must avoid teeing via .clone() on HEAD static cache.put'
    );
    for (const icon of ['ananta.webp', 'bleach.webp', 'petit-planet.webp', 'palworld.webp', 'tougen-anki.webp']) {
      assert.ok(
        fs.existsSync(path.join(REPO_ROOT, 'public', 'game_icons', icon)),
        `Expected public/game_icons/${icon} to exist`
      );
    }
  });

  // -------------------------------------------------------------------------
  // W1.4 — Mobile Legal Non-Overlap, VN Route Aliases & Semantic H1s
  // -------------------------------------------------------------------------
  await step('W1.4: LegalDocumentShell stacks on mobile, App.tsx resolves /tin-tuc & /tien-ich, and /peer-market breadcrumb + H1s exist', () => {
    const legalSrc = readRepo('src/components/legal/LegalDocumentShell.tsx');
    assert.ok(
      legalSrc.includes('flex flex-col md:flex-row md:items-start md:justify-between gap-4'),
      'LegalDocumentShell header must stack vertically below md breakpoint to avoid 390px overlap'
    );

    const appSrc = readRepo('src/App.tsx');
    assert.ok(appSrc.includes("path === '/tin-tuc' || path.startsWith('/tin-tuc/')"), 'App.tsx must route /tin-tuc to news');
    assert.ok(appSrc.includes("path === '/tien-ich' || path.startsWith('/tien-ich/')"), 'App.tsx must route /tien-ich to utilities');
    assert.ok(appSrc.includes("if (currentTab === 'admin') return;"), 'App.tsx must not clobber Admin pine_theme');

    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(mallSrc.includes("subView === 'peer-market' && t('peerMarket.navLabel')"), 'UniversalMallView must render peer-market breadcrumb label');
    assert.ok(mallSrc.includes("t('mall.upcomingPage.title'"), '/sap-ra-mat must use clean bilingual title');
    assert.ok(mallSrc.includes("t('mall.azPage.title'"), '/a-z must use clean bilingual title');
    assert.equal(mallSrc.includes('Bản Ghi Chuẩn Web Chính'), false, 'Must remove internal dev copy Chuẩn Web Chính');
    assert.equal(mallSrc.includes('Không bịa mã'), false, 'Must remove internal dev copy Không bịa mã');
  });

  // -------------------------------------------------------------------------
  // W1.5 — Storefront Commerce Funnel, Modals & Currency Integrity
  // -------------------------------------------------------------------------
  await step('W1.5: StoreView & ProductDetailModal Add-to-Cart/Wishlist, honest rating, clickable brand, Top-Layer modals & Forgot Password', () => {
    const pdmSrc = readRepo('src/components/ProductDetailModal.tsx');
    assert.equal(pdmSrc.includes("t('productDetailModal.ratingTrusted')"), false, 'ProductDetailModal must not render fake 5.0 ratingTrusted');
    assert.ok(pdmSrc.includes("t('productDetailModal.noReviews')"), 'ProductDetailModal must show honest noReviews when reviewCount === 0');
    assert.ok(pdmSrc.includes('data-testid="product-detail-brand-link"'), 'ProductDetailModal brand must link to /gian-hang/:slug');
    assert.ok(pdmSrc.includes('lg:hidden space-y-2'), 'ProductDetailModal must hide duplicate package description on desktop');
    assert.ok(pdmSrc.includes('data-testid="product-detail-wishlist-btn"'), 'ProductDetailModal must expose wishlist button for guests and members');

    const storeSrc = readRepo('src/components/StoreView.tsx');
    assert.ok(storeSrc.includes('data-testid="store-card-add-to-cart-btn"'), 'StoreView cards must include Add-to-Cart button');
    assert.ok(storeSrc.includes('handleQuickToggleWishlist'), 'StoreView cards must include Wishlist toggle');
    assert.ok(storeSrc.includes('handleFindSimilar'), 'StoreView Find Similar bar must trigger real category/game filtering');
    assert.ok(storeSrc.includes('data-testid="store-card-find-similar-btn"'), 'StoreView cards must expose accessible Find Similar button');
    assert.ok(
      (storeSrc.match(/onClearGameFilter\?\.\(\)/g) || []).length >= 3,
      'StoreView handleFindSimilar must clear parent game filter via onClearGameFilter?.()'
    );

    const walletModalSrc = readRepo('src/components/UserWalletModal.tsx');
    assert.ok(walletModalSrc.includes('<AccessibleModalShell'), 'UserWalletModal must use Top-Layer AccessibleModalShell');
    assert.ok(walletModalSrc.includes('bg-white dark:bg-slate-900'), 'UserWalletModal must have solid opaque surface');
    assert.equal(walletModalSrc.includes('useLockBodyScroll'), false, 'UserWalletModal must not call redundant useLockBodyScroll');
    assert.ok(
      (walletModalSrc.match(/id="user-wallet-modal-title"/g) || []).length >= 2,
      'UserWalletModal must keep id="user-wallet-modal-title" across both normal and successInfo branches'
    );

    const reviewsSrc = readRepo('src/components/ProductReviewsSection.tsx');
    assert.ok(reviewsSrc.includes('averageRating:'), 'ProductReviewsSection must propagate real averageRating/totalReviews to ProductDetailModal');
    assert.ok(pdmSrc.includes('reviewsLoadInfo.totalReviews'), 'ProductDetailModal header must reflect real async review count & rating');

    const pubStoreSrc = readRepo('src/components/seller/PublicStoreView.tsx');
    assert.ok(pubStoreSrc.includes('labelledBy="store-qr-share-modal-title"'), 'PublicStoreView QR modal must use AccessibleModalShell');
    assert.ok(
      pubStoreSrc.includes('formatCurrency(amount)') && pubStoreSrc.includes('{formatStorePrice(p.price_core)}'),
      'PublicStoreView cards & checkout must unify display currency via formatStorePrice/formatCurrency'
    );

    const authSrc = readRepo('src/components/AuthModal.tsx');
    assert.ok(authSrc.includes('data-testid="auth-forgot-password-btn"'), 'AuthModal Login tab must expose Forgot Password button');

    const shareSrc = readRepo('src/components/PackageShareModal.tsx');
    assert.ok(shareSrc.includes('const formatSharePrice = (amount: number) => formatCurrency(amount);'), 'PackageShareModal must use unified formatCurrency');
  });

  // -------------------------------------------------------------------------
  // W1.6 — Currency 1 Core = 1 đ, Zero Guest 200đ, Honest COD, Popover & Mobile Bottom Nav
  // -------------------------------------------------------------------------
  await step('W1.6: 1 Core = 1 đ, zero fake guest 200đ, honest COD copy, Notifications popover & Mobile Bottom Nav', () => {
    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.equal(mallSrc.includes('1 Core = 1.000'), false, 'Must not contain wrong 1 Core = 1.000 VNĐ rate');
    assert.equal(mallSrc.includes('1 Core = 1,000'), false, 'Must not contain wrong 1 Core = 1,000 VND rate');
    assert.equal(mallSrc.includes('?? 200;'), false, 'Must not fabricate 200đ guest wallet balance');
    assert.ok(mallSrc.includes('data-testid="mall-notifications-btn"'), 'Notifications button must exist');
    assert.ok(mallSrc.includes('id="mall-notif-popover"'), 'Notifications popover panel must exist');
    assert.ok(mallSrc.includes('data-testid="mall-mobile-bottom-nav"'), 'Shopee-style Mobile Bottom Nav Bar must exist');

    const quickChatSrc = readRepo('src/components/chat/QuickChatWidget.tsx');
    assert.ok(quickChatSrc.includes('bottom-[76px] sm:bottom-4'), 'QuickChatWidget must sit above Mobile Bottom Nav on <640px');

    const footerSrc = readRepo('src/components/mall/MallFooter.tsx');
    assert.equal(footerSrc.includes("t('mall.footer.cod')"), false, 'MallFooter must not advertise active COD badge');
    assert.ok(footerSrc.includes('pb-24 sm:pb-10'), 'MallFooter must reserve bottom clearance for Mobile Bottom Nav');

    const policySrc = readRepo('src/data/commercePoliciesData.ts');
    assert.ok(policySrc.includes('Đang mở lộ trình') && policySrc.includes('Coming soon'), 'Payment policy must honestly mark COD as roadmap');
  });

  // -------------------------------------------------------------------------
  // W1.7 — Admin D1 Wallet SSOT, Crawler 401 Fix, Theme & Hygiene
  // -------------------------------------------------------------------------
  await step('W1.7: Admin WalletModule D1 SSOT, Crawler 401 fix, Theme sync, Sidebar/Topbar/CMS/Profile hygiene', () => {
    const walletModSrc = readRepo('src/admin/modules/WalletModule.tsx');
    const adminSvcSrc = readRepo('src/admin/services/adminDataService.ts');
    assert.ok(
      walletModSrc.includes('adminDataService.fetchAdminWalletTransactions') &&
        adminSvcSrc.includes('/api/admin/wallets/transactions'),
      'WalletModule must query D1 Admin API via shared adminDataService.fetchAdminWalletTransactions'
    );
    assert.equal(walletModSrc.includes('formatVnd('), false, 'WalletModule must unify all amounts to Core without formatVnd');
    assert.ok(walletModSrc.includes('reqSeqRef') && walletModSrc.includes('AbortController'), 'WalletModule must sequence D1 fetches to prevent stale filter races');
    assert.ok(walletModSrc.includes("evType === 'KV_DATA_PULLED'") && walletModSrc.includes('data-testid="wallet-d1-error-banner"'), 'WalletModule must ignore KV pull echoes without self-aborting and surface D1 errors explicitly');
    assert.equal(
      walletModSrc.includes('if (opts?.showSpinner && isMountedRef.current && seq === reqSeqRef.current)'),
      false,
      'WalletModule finally must always clear isLoading on latest seq to prevent skeleton deadlock'
    );

    const widgetSrc = readRepo('src/admin/components/RecentBalanceChangesWidget.tsx');
    assert.equal(widgetSrc.includes('formatVnd('), false, 'RecentBalanceChangesWidget must use consistent Core unit without mixing ₫');

    const crawlerSrc = readRepo('src/admin/modules/CrawlerModule.tsx');
    assert.ok(crawlerSrc.includes("localStorage.getItem('pine_auth_token')"), 'CrawlerModule getSyncHeaders must read pine_auth_token');
    assert.ok(crawlerSrc.includes('if (!hasSyncCredentials()) return;'), 'CrawlerModule must guard sync calls when credentials missing');
    assert.equal(crawlerSrc.includes('486 game'), false, 'CrawlerModule must not hardcode stale 486 game count');

    const adminAppSrc = readRepo('src/admin/AdminApp.tsx');
    assert.ok(adminAppSrc.includes("window.addEventListener('storage', onStorage)"), 'AdminApp must sync pine_theme across tabs and route switches');
    assert.ok(adminAppSrc.includes("'brand-identity'"), 'AdminApp validTabs must include brand-identity');

    const langSelSrc = readRepo('src/components/LanguageSelector.tsx');
    assert.ok(langSelSrc.includes('bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 dark:bg-slate-900'), 'LanguageSelector admin variant must support Light & Dark modes');

    const sidebarSrc = readRepo('src/admin/components/AdminSidebar.tsx');
    assert.equal(/<h1\b/.test(sidebarSrc), false, 'AdminSidebar must not render an extra <h1>');
    assert.equal(/\btruncate\b/.test(sidebarSrc), false, 'AdminSidebar must preserve 0 truncate classes');
    assert.equal(sidebarSrc.includes("t('adminSidebarStrict.k50')"), false, 'AdminSidebar must remove duplicate SEO News Articles #/news link');

    const topbarSrc = readRepo('src/admin/components/AdminTopbar.tsx');
    const adminCoreEn = JSON.parse(readRepo('src/locales/packs/admin-core-en.json'));
    const adminCoreVi = JSON.parse(readRepo('src/locales/packs/admin-core-vi.json'));
    assert.ok(topbarSrc.includes('admShellExt.tab_'), 'AdminTopbar must resolve tab titles via 6-lang admShellExt.tab_* keys');
    for (const tabKey of ['tab_telegram', 'tab_messages', 'tab_automation_center', 'tab_supplier_connectors']) {
      assert.ok(
        Boolean(adminCoreEn?.admShellExt?.[tabKey]) && Boolean(adminCoreVi?.admShellExt?.[tabKey]),
        `admin-core locale pack must define explicit title for ${tabKey}`
      );
    }

    const hpSecSrc = readRepo('src/admin/modules/HomepageSectionsModule.tsx');
    assert.equal(hpSecSrc.includes('bg-primary-600'), false, 'HomepageSectionsModule must replace invalid bg-primary-600 toggle class');
    assert.ok(hpSecSrc.includes('bg-indigo-600'), 'HomepageSectionsModule must use valid bg-indigo-600 active switch track');

    const codeInvSrc = readRepo('src/admin/modules/CodeInventoryModule.tsx');
    assert.ok(codeInvSrc.includes('<SearchableGameSelect'), 'CodeInventoryModule must use lightweight SearchableGameSelect combobox');
    assert.ok(codeInvSrc.includes('isDevMode && showVirtualStats'), 'CodeInventoryModule must gate virtual stats render behind isDevMode');
    assert.ok(codeInvSrc.includes('{isDevMode && fomoAdjustProduct && ('), 'CodeInventoryModule must gate QuickFomoAdjustModal behind isDevMode');
    assert.ok(codeInvSrc.includes('{isDevMode && productForm.show_sold_count && ('), 'CodeInventoryModule must gate virtual_sold_count modal input behind isDevMode');

    const utilModSrc = readRepo('src/admin/modules/UtilitiesModule.tsx');
    assert.ok(utilModSrc.includes('isDevMode && showVirtualStats'), 'UtilitiesModule must gate virtual stats render behind isDevMode');
    assert.ok(utilModSrc.includes('{isDevMode && fomoAdjustProduct && ('), 'UtilitiesModule must gate QuickFomoAdjustModal behind isDevMode');
    assert.ok(utilModSrc.includes('{isDevMode && productForm.show_sold_count && ('), 'UtilitiesModule must gate virtual_sold_count modal input behind isDevMode');

    const privModSrc = readRepo('src/admin/modules/PrivateCodesModule.tsx');
    assert.ok(
      (privModSrc.match(/isDevMode && showVirtualStats/g) || []).length >= 3,
      'PrivateCodesModule must gate all Col 2 & Col 3 virtual/simulation UI behind isDevMode && showVirtualStats'
    );
    assert.ok(
      privModSrc.includes('{isDevMode && fomoAdjustCampaign && ('),
      'PrivateCodesModule must gate QuickFomoAdjustModal behind isDevMode'
    );
    assert.ok(
      privModSrc.includes("clearLabel={t('admOpsAExt.pc_allGamesOption', { count: games.length })}"),
      'PrivateCodesModule filter must use lightweight SearchableGameSelect combobox'
    );
    assert.equal(
      decodeHtmlEntities("Girls&#x27; Frontline 2: Lưu Đày"),
      "Girls' Frontline 2: Lưu Đày",
      'decodeHtmlEntities must decode hex apostrophe &#x27; cleanly'
    );

    const cmsSrc = readRepo('src/admin/modules/ContentCMSModule.tsx');
    const opsBVi = JSON.parse(readRepo('src/locales/packs/admin-ops-b-vi.json'));
    assert.ok(
      cmsSrc.includes("t('admOpsBExt.cms_sec3Title')") &&
        String(opsBVi?.admOpsBExt?.cms_sec3Title || '').includes('3. Mục Giới Thiệu Sự Kiện Giật Code'),
      'ContentCMSModule Giveaways heading must be numbered 3.'
    );
    assert.ok(
      cmsSrc.includes("t('admOpsBExt.cms_sec9Title')") &&
        String(opsBVi?.admOpsBExt?.cms_sec9Title || '').includes('9. Tên Website, Logo, Hình Ảnh Nhận Diện'),
      'ContentCMSModule Branding heading must be numbered 9.'
    );

    for (const p of ['src/admin/modules/ProfileModule.tsx', 'src/admin/services/adminDataService.ts', 'src/services/dataService.ts']) {
      assert.equal(readRepo(p).includes('118.69.182.44'), false, `${p} must not contain hardcoded fake IP 118.69.182.44`);
    }

    for (const loc of ['src/locales/vi.json', 'src/locales/en.json']) {
      const txt = readRepo(loc);
      assert.equal(txt.includes('Rule 9'), false, `${loc} must not expose internal Rule 9 jargon in UI`);
      assert.equal(txt.includes('wcg_peer_market_config_v1'), false, `${loc} must not expose raw KV key in UI`);
    }

    for (const mod of ['src/admin/modules/GrowthModule.tsx', 'src/admin/modules/AutomationCenterModule.tsx', 'src/admin/modules/ApiKeysModule.tsx']) {
      assert.equal(/<h1\b/.test(readRepo(mod)), false, `${mod} must demote duplicate <h1> to <h2>`);
    }
  });

  // -------------------------------------------------------------------------
  // W1.8 — Programmatic VI/EN Locale Resolution Guard for All Wave 1 Keys
  // -------------------------------------------------------------------------
  await step('W1.8: Every Wave 1 i18n key resolves to a non-empty string in BOTH vi.json and en.json', () => {
    const vi = JSON.parse(readRepo('src/locales/vi.json'));
    const en = JSON.parse(readRepo('src/locales/en.json'));
    const resolveKey = (obj: any, keyPath: string) =>
      keyPath.split('.').reduce((acc, part) => (acc && typeof acc === 'object' ? acc[part] : undefined), obj);

    const wave1Keys = [
      'mall.walletExchangeRate',
      'mall.mobileNav.ariaLabel',
      'mall.mobileNav.home',
      'mall.mobileNav.store',
      'mall.mobileNav.cart',
      'mall.mobileNav.messages',
      'mall.mobileNav.account',
      'mall.notifPopover.title',
      'mall.notifPopover.guestHint',
      'mall.notifPopover.loginBtn',
      'mall.notifPopover.subscribeBtn',
      'mall.notifPopover.unreadMessages',
      'mall.notifPopover.emptyMember',
      'mall.notifPopover.openMessagesBtn',
      'mall.notifPopover.accountLink',
      'mall.upcomingPage.title',
      'mall.upcomingPage.subtitle',
      'mall.upcomingPage.allTab',
      'mall.upcomingPage.waitingTab',
      'mall.upcomingPage.pendingTab',
      'mall.upcomingPage.releasedTab',
      'mall.azPage.title',
      'mall.azPage.subtitle',
      'productDetailModal.noReviews',
      'authStrict.forgotPassword',
      'search.matchingGames',
    ];

    for (const key of wave1Keys) {
      const viVal = resolveKey(vi, key);
      const enVal = resolveKey(en, key);
      assert.ok(typeof viVal === 'string' && viVal.trim().length > 0, `Missing/empty VI locale key: ${key}`);
      assert.ok(typeof enVal === 'string' && enVal.trim().length > 0, `Missing/empty EN locale key: ${key}`);
    }
  });

  console.log(`\n✅ Suite #55 PASSED (${passed}/${passed} checks)\n`);
}

run().catch((err) => {
  console.error('\n❌ Suite #55 FAILED:', err);
  process.exit(1);
});
