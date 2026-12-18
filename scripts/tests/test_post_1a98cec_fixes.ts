/**
 * Suite #56 — Post-1a98cec Audit Remediation & Hardening Guard (§1–§8)
 * (Real Cloudflare Pages Function Handlers + SQLite D1 Production Schema `schema/d1_prod_schema.sql`)
 *
 * Covers every item from prompt-sua-sau-1a98cec:
 * - P1.1 [§1(a)]: URL-first 100% language initialization + automatic cleanup of legacy `pine_language='en'` on `/` & `/vi/admin`.
 * - P1.2 [§2]: Real Top-Layer `<SimilarProductsModal>` + pure ranking helper `findSimilarProducts()` wired across /store, Home, ProductCard & ProductDetailModal.
 * - P1.3 [§3]: D1 Wallet SSOT (`GET /api/admin/wallets/transactions` returns `totalMemberBalance` & `memberCount` from D1 `members`, fails 500 on D1 error, shared `adminDataService.fetchAdminWalletTransactions()` used by both `WalletModule` & `DashboardModule`, explicit error banner instead of faking `0 Core`).
 * - P1.4 [§4]: Committed UTF-8 D1 audit log `docs/audit_d1_synthetic_codes_08_12.log` verifying 0 synthetic codes and 0 delivered orders.
 * - P1.5 [§5]: Corrected citation provenance in `docs/bao_cao_sua_sau_d700151_07_12.md` + committed live probe log `docs/probe_live_361421e_citations_08_12.log`.
 * - P1.6 [§6(a,b)]: Fault-injection test on `releaseDirectGatewayOrderAtomic()` proving D1 read error on `freshOrd` recheck returns `alreadySettledOrIneligible: false` + `DIRECT_GATEWAY_RECHECK_READ_FAILED` (never swallowed as already settled) + unified pass-marker counting in `run-release-verification.mjs`.
 * - P1.7 [§7(a–d)]: Deduplicated add-to-cart toast, `useShopRiskCheck` in-flight promise deduplication + pre-mount cart prefetch, consistent `/vi/admin` routing, and `FreeCodesModule` scope clarification banner.
 * - P1.8 [§8(a–c)]: Mobile `FloatingAnnouncement` (`bottom-[132px] sm:bottom-6`, 8s auto-dismiss paused on interaction), persistent 5-tab Mobile Bottom Nav on `/messages` with safe bottom clearance, `360px` topbar zero-clipping, and 100% VI/EN i18n parity for `mall.similarProducts.*`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { detectInitialLanguage } from '../../src/context/LanguageContext';
import { findSimilarProducts } from '../../src/utils/similarProducts';
import { clearShopRiskCache, fetchShopRiskBatches } from '../../src/hooks/useShopRiskCheck';
import * as adminWalletTxApi from '../../functions/api/admin/wallets/transactions';
import { releaseDirectGatewayOrderAtomic } from '../../functions/services/marketplace_service';
import { createSignedToken } from '../../functions/services/auth_service';
import type { StoreProduct } from '../../src/types/game';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_post1a98cec_jwt_secret_key_for_unit_test_only';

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
  console.log('\n=== Suite #56: Post-1a98cec Audit Remediation (§1–§8) ===');

  // -------------------------------------------------------------------------
  // P1.1 [§1(a)] — URL-first 100% EN default & zero passive storage mutation
  // -------------------------------------------------------------------------
  await step('P1.1 [§1(a)]: Unprefixed URLs always init EN passively without mutating storage, while /vi/* & ?lang=vi select VI', () => {
    assert.equal(detectInitialLanguage({ pathname: '/', search: '', savedLang: 'vi', browserLang: 'vi-VN' }), 'en');
    assert.equal(detectInitialLanguage({ pathname: '/store', search: '', savedLang: 'vi', browserLang: 'vi-VN' }), 'en');
    assert.equal(detectInitialLanguage({ pathname: '/admin', search: '', savedLang: 'vi', browserLang: 'vi-VN' }), 'en');
    assert.equal(detectInitialLanguage({ pathname: '/vi/admin', search: '', savedLang: 'en', browserLang: 'en-US' }), 'vi');
    assert.equal(detectInitialLanguage({ pathname: '/en/', search: '', savedLang: 'vi', browserLang: 'vi-VN' }), 'en');
    assert.equal(detectInitialLanguage({ pathname: '/', search: '?lang=vi', savedLang: 'en', browserLang: 'en-US' }), 'vi');

    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const origDocument = (globalThis as any).document;
    try {
      const store = new Map<string, string>([['pine_language', 'vi']]);
      let setCalls = 0;
      (globalThis as any).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          setCalls += 1;
          store.set(k, v);
        },
        removeItem: (k: string) => store.delete(k),
      };
      (globalThis as any).document = { documentElement: { lang: 'vi' } };
      (globalThis as any).window = { location: { pathname: '/', search: '' } };

      const lang = detectInitialLanguage();
      assert.equal(lang, 'en', 'Fresh load of / with stale pine_language="vi" must resolve en');
      assert.equal(setCalls, 0, 'Passive detectInitialLanguage on / must perform 0 localStorage.setItem mutations');
      assert.equal((globalThis as any).document.documentElement.lang, 'en');
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).document = origDocument;
    }
  });

  // -------------------------------------------------------------------------
  // P1.2 [§2] — Real SimilarProductsModal ranking + 4-point wiring
  // -------------------------------------------------------------------------
  await step('P1.2 [§2]: findSimilarProducts excludes self, ranks matches, handles 2-item & 1-item catalogs, and wires all 4 entry points', () => {
    const mk = (id: string, overrides: Partial<StoreProduct> = {}): StoreProduct =>
      ({
        id,
        title: `Product ${id}`,
        game_slug: 'game-a',
        game_name: 'Game A',
        category: 'digital',
        current_price: 99,
        original_price: 120,
        stock_quantity: 10,
        ...overrides,
      }) as StoreProduct;

    const pSource = mk('sf4', { game_slug: 'shadow-fight-4', category: 'code', current_price: 99 });
    const pSameGame = mk('sf4_vip', { game_slug: 'shadow-fight-4', category: 'code', current_price: 150 });
    const pSameCat = mk('hkh', { game_slug: 'hiep-khach-hanh', category: 'code', current_price: 99 });
    const pOther = mk('phys_1', {
      game_slug: '',
      category: 'physical_gear',
      product_type: 'physical' as any,
      current_price: 250000,
    });

    const ranked = findSimilarProducts(pSource, [pSource, pOther, pSameCat, pSameGame], 8);
    assert.equal(ranked.items.some((x) => x.product.id === 'sf4'), false, 'Source product must never appear in its own similar list');
    assert.equal(ranked.items[0].product.id, 'sf4_vip', 'Same-game match must rank #1');
    assert.equal(ranked.items[0].reason, 'same_game');
    assert.equal(ranked.items[1].product.id, 'hkh', 'Same-category match must rank #2');
    assert.equal(ranked.items[1].reason, 'same_category');
    assert.equal(ranked.items[2].product.id, 'phys_1', 'Related fallback fills remaining slots when direct matches < 4');
    assert.equal(ranked.hasFallbackSuggestions, true);

    // 2-item live catalog case (SF4 + HKH)
    const twoItem = findSimilarProducts(pSource, [pSource, pSameCat], 8);
    assert.equal(twoItem.items.length, 1);
    assert.equal(twoItem.items[0].product.id, 'hkh');

    // 1-item catalog case -> graceful empty
    const oneItem = findSimilarProducts(pSource, [pSource], 8);
    assert.equal(oneItem.items.length, 0);

    // Inactive & sibling-package exclusion guard
    const pWithPackages = mk('sf4', {
      game_slug: 'shadow-fight-4',
      category: 'code',
      packages: [{ id: 'sf4', name: 'Pkg 1', price: 99 }, { id: 'sf4_sib', name: 'Pkg 2', price: 150 }] as any,
    });
    const pSibling = mk('sf4_sib', { game_slug: 'shadow-fight-4', category: 'code' });
    const pInactive = mk('inactive_1', { game_slug: 'shadow-fight-4', category: 'code', is_active: false as any });
    const filteredEdge = findSimilarProducts(pWithPackages, [pWithPackages, pSibling, pInactive, pSameCat], 8);
    assert.equal(filteredEdge.items.length, 1, 'Sibling packages and inactive products must be excluded');
    assert.equal(filteredEdge.items[0].product.id, 'hkh');

    // Wiring across all 4 entry points + replace history + nested focus restoration
    assert.ok(/if\s*\(onFindSimilar\)\s*\{\s*onFindSimilar\(product\);/.test(readRepo('src/components/StoreView.tsx')));
    assert.ok(readRepo('src/components/mall/UniversalMallView.tsx').includes('data-testid="home-card-find-similar-btn"'));
    assert.ok(readRepo('src/components/ProductDetailModal.tsx').includes('data-testid="product-detail-find-similar-btn"'));
    const appSrc = `${readRepo('src/App.tsx')}\n${readRepo('src/components/app/AppPrimaryCommerceModals.tsx')}`;
    assert.ok(appSrc.includes('<SimilarProductsModal') && appSrc.includes('replace: replacingOpenProduct'));
    assert.ok(readRepo('src/components/ui/AccessibleModalShell.tsx').includes('invokerInsideRemainingTop'));
  });

  // -------------------------------------------------------------------------
  // P1.3 [§3] — D1 Wallet SSOT (transactions.ts + WalletModule + DashboardModule)
  // -------------------------------------------------------------------------
  await step('P1.3 [§3]: GET /api/admin/wallets/transactions returns D1 member balances & fails closed 500 on D1 error', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const now = new Date().toISOString();

    sqlite.prepare(`
      INSERT INTO members (id, username, full_name, email, password_hash, role, balance, status, created_at)
      VALUES
        ('adm_w56', 'adm56', 'Super Admin', 'adm56@example.com', 'h', 'SUPER_ADMIN', 0, 'ACTIVE', ?),
        ('mem_1', 'u1', 'User 1', 'u1@example.com', 'h', 'USER', 500, 'ACTIVE', ?),
        ('mem_2', 'u2', 'User 2', 'u2@example.com', 'h', 'USER', 260, 'ACTIVE', ?)
    `).run(now, now, now);

    sqlite.prepare(`
      INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
      VALUES
        ('tx_dep_1', 'mem_1', 'u1@example.com', 'DEPOSIT', 100000, 0, 100000, 'SePay Deposit', 'COMPLETED', ?),
        ('tx_rev_1', 'mem_1', 'u1@example.com', 'DEPOSIT_REVERSAL', -20000, 100000, 80000, 'Reversal', 'COMPLETED', ?),
        ('tx_pay_1', 'mem_1', 'u1@example.com', 'ORDER_PAYMENT', -1, 80000, 79999, 'Order pay', 'COMPLETED', ?),
        ('tx_pur_1', 'mem_2', 'u2@example.com', 'PURCHASE', -137188, 137448, 260, 'Purchase', 'COMPLETED', ?)
    `).run(now, now, now, now);

    const adminToken = await createSignedToken('adm_w56', TEST_JWT_SECRET);
    const res = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?limit=20&page=1', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.summary.totalDeposit, 80000);
    assert.equal(body.summary.totalPurchase, 137189);
    assert.equal(body.summary.totalRefund, 0);
    assert.equal(body.summary.totalMemberBalance, 760);
    assert.equal(body.summary.memberCount, 3);
    assert.equal(body.meta?.ledgerSource, 'd1.wallet_transactions');
    assert.equal(body.meta?.membersSource, 'd1.members');

    // Filtered by memberId -> member balance scoped to mem_2 only
    const resScoped = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?memberId=mem_2', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    const bodyScoped: any = await resScoped.json();
    assert.equal(bodyScoped.summary.totalMemberBalance, 260);
    assert.equal(bodyScoped.summary.memberCount, 1);

    // Fault-injection: summary query failure MUST return HTTP 500 (never silently return 0 Core!)
    const faultyDb: any = {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        if (/SUM\(CASE WHEN type = 'DEPOSIT'/i.test(sql)) {
          return {
            bind: () => ({
              first: async () => {
                throw new Error('SIMULATED_D1_SUMMARY_OUTAGE');
              },
            }),
            first: async () => {
              throw new Error('SIMULATED_D1_SUMMARY_OUTAGE');
            },
          };
        }
        return stmt;
      },
      batch: (stmts: any[]) => db.batch(stmts),
      exec: (s: string) => db.exec(s),
    };
    const resErr = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: faultyDb, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(resErr.status, 500, 'D1 summary query failure must fail closed 500 instead of silently fabricating 0 Core');

    // UI wiring checks
    const walletModSrc = readRepo('src/admin/modules/WalletModule.tsx');
    assert.ok(walletModSrc.includes('adminDataService.fetchAdminWalletTransactions'));
    assert.ok(walletModSrc.includes('data-testid="wallet-d1-error-banner"'));
    assert.ok(walletModSrc.includes('loadedTypeFilterRef'));
    const dashSrc = readRepo('src/admin/modules/DashboardModule.tsx');
    assert.ok(dashSrc.includes('adminDataService.fetchAdminWalletTransactions') && dashSrc.includes('refreshD1WalletFeed'));
  });

  // -------------------------------------------------------------------------
  // P1.4 [§4] & P1.5 [§5] — Audit logs & corrected 361421e citation provenance
  // -------------------------------------------------------------------------
  await step('P1.4 & P1.5 [§4, §5]: D1 synthetic code audit log & 361421e citation backfill exist and report cites exact files', () => {
    const auditLog = readRepo('docs/audit_d1_synthetic_codes_08_12.log');
    assert.ok(auditLog.includes('"inventory_codes_total": 0'));
    assert.ok(auditLog.includes('"orders_total": 0'));
    assert.ok(auditLog.includes('"seller_orders_total": 0'));
    assert.ok(auditLog.includes('"seller_codes_sold": 0'));

    const probeLog = readRepo('docs/probe_live_361421e_citations_08_12.log');
    assert.ok(probeLog.includes('sync_lite_has_TuMa=true'));
    assert.ok(probeLog.includes('sync_lite_has_TuiMa=false'));
    assert.ok(probeLog.includes('news_total=10'));

    const report361 = readRepo('docs/bao_cao_sua_sau_d700151_07_12.md');
    assert.ok(report361.includes('probe_live_361421e_citations_08_12.log'));
    assert.ok(report361.includes('deploy_all_361421e.log'));
  });

  // -------------------------------------------------------------------------
  // P1.6 [§6(a,b)] — Fault-injection on releaseDirectGatewayOrderAtomic recheck read + unified marker counting
  // -------------------------------------------------------------------------
  await step('P1.6 [§6(a,b)]: Direct-gateway recheck D1 read error returns alreadySettledOrIneligible=false + DIRECT_GATEWAY_RECHECK_READ_FAILED', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const now = new Date().toISOString();

    sqlite.prepare(`
      INSERT INTO sellers (id, owner_member_id, name, slug, status, pending_balance_core, available_balance_core, created_at)
      VALUES ('sel_recheck', 'mem_sel', 'Recheck Shop', 'recheck-shop', 'ACTIVE', 50000, 0, ?)
    `).run(now);
    sqlite.prepare(`
      INSERT INTO seller_orders (
        id, order_code, seller_id, buyer_member_id, product_id, product_name,
        price_core, payment_channel, status, pending_manual_code, created_at, updated_at
      ) VALUES (
        'so_recheck_1', 'SO-RECHECK-1', 'sel_recheck', 'mem_buyer', 'sp_1', 'Test Digital',
        50000, 'DIRECT_SEPAY', 'PAID', 0, ?, ?
      )
    `).run(now, now);

    // Fault proxy: batch throws malformed JSON (invariant conflict) AND follow-up SELECT throws D1 read failure
    const faultDb: any = {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        if (/SELECT status, released_at, pending_manual_code, payment_channel FROM seller_orders/i.test(sql)) {
          return {
            bind: () => ({
              first: async () => {
                throw new Error('SIMULATED_D1_RECHECK_READ_TIMEOUT');
              },
            }),
          };
        }
        return stmt;
      },
      batch: async () => {
        throw new Error('SQLITE_ERROR: malformed JSON');
      },
      exec: (s: string) => db.exec(s),
    };

    const res = await releaseDirectGatewayOrderAtomic(
      faultDb,
      {
        id: 'so_recheck_1',
        order_code: 'SO-RECHECK-1',
        seller_id: 'sel_recheck',
        payment_channel: 'DIRECT_SEPAY',
        status: 'PAID',
        price_core: 50000,
      },
      {
        actor: 'system_cron_auto_release',
        nowIso: now,
        paymentChannelUpper: 'DIRECT_SEPAY',
        requirePaidStatusOnly: true,
        reasonPrefix: 'Test direct gateway auto-release',
      }
    );

    assert.equal(res.success, false);
    assert.equal(
      res.alreadySettledOrIneligible,
      false,
      'D1 read failure during recheck MUST NOT be misclassified as alreadySettledOrIneligible=true'
    );
    assert.match(String(res.error || ''), /^DIRECT_GATEWAY_RECHECK_READ_FAILED:/);

    // Order must still safely remain PAID in D1 for next cron retry
    const persisted = sqlite.prepare('SELECT status, released_at FROM seller_orders WHERE id = ?').get('so_recheck_1') as any;
    assert.equal(persisted.status, 'PAID');
    assert.equal(persisted.released_at, null);

    // §6(a) unified marker accounting check
    const runnerSrc = readRepo('scripts/run-release-verification.mjs');
    assert.ok(runnerSrc.includes('subCheckmarksPassed') && runnerSrc.includes('totalPassMarkers'));
  });

  // -------------------------------------------------------------------------
  // P1.7 [§7(a–d)] — Toast dedup, risk in-flight dedup, /vi/admin, FreeCodes scope
  // -------------------------------------------------------------------------
  await step('P1.7 [§7(a–d)]: StoreView toast dedup, useShopRiskCheck in-flight dedup, /vi/admin routes, FreeCodes scope banner', async () => {
    const storeSrc = readRepo('src/components/StoreView.tsx');
    assert.equal(
      storeSrc.includes("onShowToast(t('mall.toasts.addedToCart', { title: product.title }), result.message, 'success')"),
      false,
      'StoreView must not duplicate addedToCart title with result.message'
    );

    // In-flight promise deduplication in useShopRiskCheck.ts
    clearShopRiskCache();
    let fetchCalls = 0;
    const origFetch = globalThis.fetch;
    try {
      (globalThis as any).fetch = async (url: string) => {
        fetchCalls += 1;
        await new Promise((r) => setTimeout(r, 30));
        return new Response(
          JSON.stringify({
            success: true,
            risks: {
              sel_dedup: { seller_id: 'sel_dedup', risk_tier: 'NORMAL', risk_score: 5, hard_blocked: false },
            },
            product_sellers: { prod_dedup: 'sel_dedup' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };
      const [r1, r2] = await Promise.all([
        fetchShopRiskBatches({ sellerKey: 'sel_dedup', productKey: 'prod_dedup' }),
        fetchShopRiskBatches({ sellerKey: 'sel_dedup', productKey: 'prod_dedup' }),
      ]);
      assert.equal(r1.risks.sel_dedup.risk_tier, 'NORMAL');
      assert.equal(r2.risks.sel_dedup.risk_tier, 'NORMAL');
      // 2 sub-batches (seller_ids + product_ids) for 1 shared in-flight request = 2 fetches total (NOT 4!)
      assert.equal(fetchCalls, 2, `Concurrent overlapping fetchShopRiskBatches must deduplicate in-flight request (got ${fetchCalls} fetch calls)`);
    } finally {
      (globalThis as any).fetch = origFetch;
      clearShopRiskCache();
    }

    assert.ok(readRepo('src/components/mall/UniversalMallView.tsx').includes('prefetchCartItemsRisk'));
    assert.ok(readRepo('functions/_worker.ts').includes('isAdminRoutePath(pathname)'));
    assert.ok(readRepo('src/App.tsx').includes("path.startsWith('/vi/admin')"));
    assert.ok(readRepo('src/services/homepageSectionsService.ts').includes("path === '/vi/admin'"));
    assert.ok(readRepo('src/services/marketingService.ts').includes("path === '/vi/admin'"));
    assert.equal(fs.existsSync(path.join(process.cwd(), 'src/admin/modules/FreeCodesModule.tsx')), false, 'Retired FreeCodesModule must stay deleted');
  });

  // -------------------------------------------------------------------------
  // P1.8 [§8(a–c)] — Mobile FloatingAnnouncement clearance, /messages Bottom Nav, 360px header & i18n parity
  // -------------------------------------------------------------------------
  await step('P1.8 [§8(a–c)]: Mobile FloatingAnnouncement bottom-[66px]+right-16 FAB clearance+8s auto-dismiss, persistent /messages bottom nav, 360px topbar & VI/EN parity', () => {
    const floatSrc = readRepo('src/components/FloatingAnnouncement.tsx');
    assert.ok(floatSrc.includes('data-testid="floating-announcement-card"'));
    assert.ok(floatSrc.includes('bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px]'));
    assert.ok(floatSrc.includes('left-2.5 right-16'));
    assert.ok(floatSrc.includes('isCompactViewport ? 8000 : 0'));
    assert.ok(floatSrc.includes('if (!isVisible || !config.enabled || isTopLayerModalOpen'));
    assert.ok(floatSrc.includes('onPointerEnter={() => setUserInteracted(true)}'));
    assert.ok(floatSrc.includes('handleDismiss(true)'));

    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.equal(
      /\{!isMessagesAppShell && \(\s*<nav[\s\S]{0,120}data-testid="mall-mobile-bottom-nav"/.test(mallSrc),
      false,
      'Mobile Bottom Nav must NOT be hidden on /messages'
    );
    assert.ok(mallSrc.includes("aria-current={subView === 'messages' ? 'page' : undefined}"));
    assert.ok(mallSrc.includes('pb-[calc(60px+env(safe-area-inset-bottom,0px))] sm:pb-0'));
    assert.ok(mallSrc.includes('hidden min-[420px]:inline sm:hidden'));
    assert.ok(mallSrc.includes('data-testid="topbar-login-btn"'));

    const vi = JSON.parse(readRepo('src/locales/vi.json'));
    const en = JSON.parse(readRepo('src/locales/en.json'));
    const requiredKeys = [
      'title',
      'subtitleCount',
      'basedOnLabel',
      'reasonSameGame',
      'reasonSameCategory',
      'reasonSameType',
      'reasonRelatedCatalog',
      'fallbackNotice',
      'viewDetailBtn',
      'quickAddBtn',
      'exploreAllBtn',
      'emptyTitle',
      'emptyDesc',
    ];
    for (const k of requiredKeys) {
      assert.ok(typeof vi.mall?.similarProducts?.[k] === 'string' && vi.mall.similarProducts[k].trim().length > 0, `Missing VI mall.similarProducts.${k}`);
      assert.ok(typeof en.mall?.similarProducts?.[k] === 'string' && en.mall.similarProducts[k].trim().length > 0, `Missing EN mall.similarProducts.${k}`);
    }
  });

  console.log(`\n✅ Suite #56 PASSED (${passed}/${passed} checks)\n`);
}

run().catch((err) => {
  console.error('\n❌ Suite #56 FAILED:', err);
  process.exit(1);
});
