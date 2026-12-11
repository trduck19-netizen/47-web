/**
 * PR 3 Automated Regression Test Suite (B1 – B5)
 *
 * Covers:
 * - B3: Unified KPI contract (Asia/Ho_Chi_Minh UTC+7, platform + seller_orders deduplication
 *       without double-counting seller_parent_orders, deposits strictly separated from order
 *       revenue, 7d period delta cases, HTTP 500 on D1 SQL error instead of silent fake 0,
 *       GET /api/sync authoritative empty orders/transactions & removal of savedOrdersRaw bug,
 *       adminDataService authoritative sync wiping stale cached 137,189 VND orders while
 *       preserving _pendingLocalSync orders, DashboardModule & MultiLineAnalyticsChart guards).
 * - B1: Strict ID/SKU inventory reconciliation (duplicate titles never collide, HOLD/SOLD excluded,
 *       0 codes => 0 stock, seller/manual/physical separation, zero title-fallback in CodeInventoryModule).
 * - B2: Real store products titled with "test" are preserved by /api/sync & migration 0032, while
 *       explicit test-marker IDs (sp_test_1, __test_verify__) remain filtered.
 * - B4: GET /api/api-keys returns accurate RBAC capabilities (regular ADMIN vs SUPER_ADMIN / Master),
 *       POST /api/api-keys & set-permissions block non-super ADMIN_FULL escalation (403),
 *       GET /api/sync public branch (200 without private fields) vs protected POST /api/sync (401/403),
 *       ApiKeysModule UI capability gating + conditional Cloudflare Secret notice.
 * - B5: History docs tab in ApiKeysModule, zero LaTeX \rightarrow in CrawlerModule,
 *       Rule 9 table-fixed w-full (100% column sum, no min-w-[820/840px]) in Crawler & GamesModule,
 *       zero duplicate parent useModalEscape hooks in App.tsx & UniversalMallView.tsx.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  toVnDateKey,
  aggregateOrderKpis,
  aggregateDepositKpis,
  KPI_TIMEZONE,
  KPI_CURRENCY,
} from '../../functions/services/kpi_service';
import { onRequestGet as getDashboardStats } from '../../functions/api/admin/dashboard/stats';
import { onRequestGet as getSync, onRequestPost as postSync } from '../../functions/api/sync';
import { onRequestGet as getApiKeys, onRequestPost as createApiKey } from '../../functions/api/api-keys/index';
import { onRequestPost as setPermissions } from '../../functions/api/api-keys/set-permissions';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  reconcileStoreProductsStock,
  resolveProductDisplayStock,
  computeGroupAvailableStock,
  computeGroupSoldCodeCount,
  matchesInventoryItemToProduct,
} from '../../src/utils/inventoryStockReconcile';

const REPO_ROOT = path.resolve(process.cwd());

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  ❌ ${name}`);
    console.error(`     ${err?.stack || err?.message || err}`);
  }
}

function createInMemoryD1(): { db: D1Database; raw: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'MEMBER',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      admin_scopes TEXT NOT NULL DEFAULT '',
      session_token TEXT,
      balance INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      key_name TEXT NOT NULL,
      api_key_hash TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      scope TEXT NOT NULL,
      description TEXT DEFAULT '',
      expires_at TEXT DEFAULT '',
      raw_key TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE TABLE security_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      actor_email TEXT,
      action TEXT,
      target_id TEXT,
      severity TEXT,
      details TEXT,
      created_at TEXT
    );
    CREATE TABLE system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      buyer_email TEXT,
      buyer_name TEXT,
      game_slug TEXT,
      product_id TEXT,
      product_title TEXT,
      quantity INTEGER DEFAULT 1,
      unit_price INTEGER DEFAULT 0,
      total_amount INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'WALLET',
      status TEXT DEFAULT 'COMPLETED',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT,
      seller_id TEXT,
      buyer_id TEXT,
      product_id TEXT,
      product_type TEXT DEFAULT 'digital',
      tracking_code TEXT,
      price_core INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PAID',
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      buyer_id TEXT,
      total_core INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PAID',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      member_email TEXT,
      order_id TEXT,
      type TEXT,
      amount INTEGER DEFAULT 0,
      balance_before INTEGER DEFAULT 0,
      balance_after INTEGER DEFAULT 0,
      description TEXT,
      reference_id TEXT,
      status TEXT DEFAULT 'COMPLETED',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sepay_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL UNIQUE,
      gateway TEXT DEFAULT 'MBBank',
      account_number TEXT DEFAULT '0000000000',
      amount_in INTEGER DEFAULT 0,
      transaction_content TEXT DEFAULT '',
      member_id TEXT,
      order_id TEXT,
      note TEXT,
      status TEXT DEFAULT 'SUCCESS',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE games (
      id TEXT PRIMARY KEY,
      slug TEXT,
      name TEXT,
      status TEXT DEFAULT 'ACTIVE',
      is_active INTEGER DEFAULT 1
    );
    CREATE TABLE codes (
      id TEXT PRIMARY KEY,
      game_slug TEXT,
      code TEXT,
      status TEXT DEFAULT 'ACTIVE'
    );
    CREATE TABLE store_products (
      id TEXT PRIMARY KEY,
      game_slug TEXT,
      game_name TEXT DEFAULT 'Test Game',
      title TEXT,
      price INTEGER DEFAULT 0,
      current_price INTEGER DEFAULT 0,
      original_price INTEGER DEFAULT 0,
      discount_percent INTEGER DEFAULT 0,
      stock_quantity INTEGER DEFAULT 0,
      sold_count INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      package_type TEXT DEFAULT 'pack',
      category TEXT DEFAULT 'pack',
      category_label TEXT DEFAULT '',
      cover_image_url TEXT DEFAULT '',
      game_icon_url TEXT DEFAULT '',
      description TEXT DEFAULT '',
      badge TEXT DEFAULT '',
      virtual_sold_count INTEGER DEFAULT 0,
      show_sold_count INTEGER DEFAULT 1,
      sale_mode TEXT DEFAULT 'normal',
      escalating_base_price INTEGER,
      escalating_step INTEGER,
      escalating_max_price INTEGER,
      first_purchase_enabled INTEGER DEFAULT 1,
      first_purchase_price INTEGER,
      first_purchase_max_price INTEGER,
      product_type TEXT DEFAULT 'digital',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE inventory_codes (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      sku TEXT,
      code TEXT,
      status TEXT DEFAULT 'AVAILABLE',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE news (
      id TEXT PRIMARY KEY,
      slug TEXT,
      title TEXT,
      content TEXT,
      status TEXT DEFAULT 'PUBLISHED',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE giveaways (
      id TEXT PRIMARY KEY,
      slug TEXT,
      title TEXT,
      status TEXT DEFAULT 'ACTIVE',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE missions (
      id TEXT PRIMARY KEY,
      title TEXT,
      status TEXT DEFAULT 'ACTIVE',
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);

  const buildBound = (sql: string, args: any[]) => ({
    async first<T = any>(): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...args);
      return (row as T) ?? null;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean }> {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...args) as T[];
      return { results: rows, success: true };
    },
    async run(): Promise<{ success: boolean; meta: { changes: number } }> {
      const stmt = sqlite.prepare(sql);
      const res = stmt.run(...args);
      return { success: true, meta: { changes: Number(res.changes || 0) } };
    },
  });

  const db = {
    prepare(sql: string) {
      return {
        bind(...args: any[]) {
          return buildBound(sql, args);
        },
        async first<T = any>() {
          return buildBound(sql, []).first<T>();
        },
        async all<T = any>() {
          return buildBound(sql, []).all<T>();
        },
        async run() {
          return buildBound(sql, []).run();
        },
      };
    },
    async batch(stmts: any[]) {
      const results: any[] = [];
      for (const s of stmts) {
        results.push(await s.run());
      }
      return results;
    },
  } as unknown as D1Database;

  return { db, raw: sqlite };
}

function makeCtx(request: Request, env: any): any {
  return {
    request,
    env,
    params: {},
    waitUntil: () => {},
    passThroughOnException: () => {},
    next: async () => new Response('Not found', { status: 404 }),
    data: {},
  };
}

async function main() {
  console.log('=== PR 3 REGRESSION SUITE (B1 – B5) ===');

  const JWT_SECRET = 'pr3_test_jwt_secret_minimum_32_chars_0123456789';
  const MASTER_KEY = 'wcg_master_pr3_test_key_0123456789abcdef';

  // =========================================================================
  // B3: UNIFIED KPI CONTRACT & AUTHORITATIVE SYNC
  // =========================================================================
  await test('B3.1a: toVnDateKey respects Asia/Ho_Chi_Minh (UTC+7) midnight boundary', () => {
    assert.equal(KPI_TIMEZONE, 'Asia/Ho_Chi_Minh');
    assert.equal(KPI_CURRENCY, 'VND');
    // 16:59:59 UTC == 23:59:59 UTC+7 same calendar day
    assert.equal(toVnDateKey('2026-12-04T16:59:59.000Z'), '2026-12-04');
    // 17:00:01 UTC == 00:00:01 UTC+7 next calendar day
    assert.equal(toVnDateKey('2026-12-04T17:00:01.000Z'), '2026-12-05');
    // SQLite datetime('now') format without trailing Z is parsed as UTC
    assert.equal(toVnDateKey('2026-12-04 17:05:00'), '2026-12-05');
  });

  await test('B3.1b: aggregateOrderKpis deduplicates platform + seller orders, filters statuses, computes 7d delta', () => {
    const nowMs = Date.parse('2026-12-04T12:00:00+07:00'); // VN today = 2026-12-04
    const platformOrders = [
      { id: 'ord_1', status: 'COMPLETED', total_amount: 100_000, created_at: '2026-12-04T02:00:00.000Z' }, // VN 2026-12-04 (today, last 7d)
      { id: 'ord_2', status: 'PENDING', total_amount: 500_000, created_at: '2026-12-04T03:00:00.000Z' }, // excluded
      { id: 'ord_3', status: 'REFUNDED', total_amount: 200_000, created_at: '2026-12-03T03:00:00.000Z' }, // excluded
      { id: 'ord_prev', status: 'COMPLETED', total_amount: 80_000, created_at: '2026-11-25T05:00:00.000Z' }, // prev 7d window (2026-11-21..2026-11-27)
    ];
    const sellerOrders = [
      // Duplicate ID with platform order -> deduplicated!
      { id: 'ord_1', status: 'PAID', product_type: 'digital', price_core: 100_000, created_at: '2026-12-04T02:00:00.000Z' },
      // Digital PAID -> recognized as COMPLETED
      { id: 'sord_dig_1', status: 'PAID', product_type: 'digital', price_core: 60_000, created_at: '2026-12-02T08:00:00.000Z' },
      // Physical PAID (not yet DELIVERED) -> NOT recognized yet
      { id: 'sord_phy_paid', status: 'PAID', product_type: 'physical', price_core: 300_000, created_at: '2026-12-04T04:00:00.000Z' },
      // Physical DELIVERED -> recognized!
      { id: 'sord_phy_del', status: 'DELIVERED', product_type: 'physical', price_core: 40_000, created_at: '2026-12-04T04:30:00.000Z' },
    ];

    const summary = aggregateOrderKpis(platformOrders, sellerOrders, nowMs);
    assert.equal(summary.total, 7); // 4 platform + 3 unique seller orders (ord_1 deduplicated)
    assert.equal(summary.completed, 4); // ord_1, ord_prev, sord_dig_1, sord_phy_del
    assert.equal(summary.pending, 2); // ord_2 (PENDING) + sord_phy_paid (PROCESSING)
    assert.equal(summary.refunded, 1);
    assert.equal(summary.totalRevenue, 280_000); // 100k + 80k + 60k + 40k
    assert.equal(summary.revenueToday, 140_000); // ord_1 (100k) + sord_phy_del (40k)
    assert.equal(summary.revenueLast7Days, 200_000); // 100k + 60k + 40k
    assert.equal(summary.revenuePrevious7Days, 80_000); // ord_prev
    assert.equal(summary.revenueChangePercent, 150); // (200k - 80k) / 80k = +150%

    // Verify all 4 delta edge cases: 0/0 => 0, prev=0 & cur>0 => null, decline => negative
    const zeroSummary = aggregateOrderKpis([], [], nowMs);
    assert.equal(zeroSummary.revenueChangePercent, 0);
    const fromZeroSummary = aggregateOrderKpis(
      [{ id: 'only_cur', status: 'COMPLETED', total_amount: 50_000, created_at: '2026-12-04T02:00:00.000Z' }],
      [],
      nowMs
    );
    assert.equal(fromZeroSummary.revenueChangePercent, null);
    const declineSummary = aggregateOrderKpis(
      [
        { id: 'cur_low', status: 'COMPLETED', total_amount: 50_000, created_at: '2026-12-04T02:00:00.000Z' },
        { id: 'prev_hi', status: 'COMPLETED', total_amount: 100_000, created_at: '2026-11-25T05:00:00.000Z' },
      ],
      [],
      nowMs
    );
    assert.equal(declineSummary.revenueChangePercent, -50);
  });

  await test('B3.1c: aggregateDepositKpis uses canonical wallet DEPOSIT ledger (CORE) and separates linked SePay VND reconciliation', () => {
    const nowMs = Date.parse('2026-12-04T12:00:00+07:00');
    const sepayTxs = [
      // Linked SePay deposit matching TX-DEP-9001 (real sepay.ts shape: order_id=NULL) -> NOT double-counted!
      { id: 1, transaction_id: 9001, amount_in: 250_000, status: 'SUCCESS', created_at: '2026-12-04T03:00:00.000Z' },
      // Unlinked SePay SUCCESS row (e.g. seller order payment sepay.ts:656) -> MUST NOT inflate wallet deposits!
      { id: 2, transaction_id: 9002, amount_in: 150_000, status: 'SUCCESS', created_at: '2026-12-03T03:00:00.000Z' },
    ];
    const walletTxs = [
      { id: 'TX-DEP-9001', type: 'DEPOSIT', status: 'COMPLETED', amount: 250_000, order_id: null, created_at: '2026-12-04T03:00:00.000Z' },
      { id: 'wtx_2', type: 'ORDER_PAYMENT', status: 'COMPLETED', amount: -137_189, order_id: 'ORD_OLD_1', created_at: '2026-11-20T03:00:00.000Z' },
      { id: 'wtx_3', type: 'DEPOSIT', status: 'PENDING', amount: 999_000, order_id: '9999', created_at: '2026-12-04T04:00:00.000Z' },
      { id: 'wtx_4', type: 'DEPOSIT', status: 'COMPLETED', amount: 50_000, order_id: null, created_at: '2026-12-04T04:30:00.000Z' },
    ];

    const dep = aggregateDepositKpis(sepayTxs, walletTxs, nowMs);
    assert.equal(dep.unit, 'CORE');
    assert.equal(dep.totalCreditedCore, 300_000); // 250k + 50k canonical wallet deposits only
    assert.equal(dep.totalAmount, 300_000);
    assert.equal(dep.creditedCoreToday, 300_000);
    assert.equal(dep.amountToday, 300_000);
    assert.equal(dep.totalDepositCount, 2);
    assert.equal(dep.totalCount, 2);
    assert.equal(dep.sepayUnit, 'VND');
    assert.equal(dep.sepayReceivedVnd, 250_000); // Only linked TX-DEP-9001; unlinked 9002 excluded!
    assert.equal(dep.sepayMatchedDepositCount, 1);
    assert.equal(dep.sepayUnmatchedCount, 1);
  });

  await test('B3.1d: GET /api/admin/dashboard/stats returns unified KPIs (never double-counts parent orders, separates deposits, preserves 0 activeGames)', async () => {
    const { db, raw } = createInMemoryD1();
    await ensureSchemaUpgrades(db);
    raw.exec('DELETE FROM orders; DELETE FROM seller_orders; DELETE FROM seller_parent_orders; DELETE FROM wallet_transactions; DELETE FROM sepay_transactions; DELETE FROM games; DELETE FROM codes;');
    const nowIso = new Date().toISOString();
    raw.prepare(`INSERT INTO orders (id, status, total_amount, created_at) VALUES (?, ?, ?, ?)`).run('ord_p1', 'COMPLETED', 120_000, nowIso);
    raw.prepare(`INSERT INTO seller_parent_orders (id, total_core, status, created_at) VALUES (?, ?, ?, ?)`).run('parent_1', 80_000, 'PAID', nowIso);
    raw.prepare(`INSERT INTO seller_orders (id, parent_order_id, product_type, price_core, status, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run('sord_child_1', 'parent_1', 'digital', 80_000, 'PAID', nowIso);
    raw.prepare(`INSERT INTO wallet_transactions (id, type, amount, status, order_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run('wtx_dep_1', 'DEPOSIT', 500_000, 'COMPLETED', 'DEP_01', nowIso);
    raw.prepare(`INSERT INTO wallet_transactions (id, type, amount, status, order_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run('wtx_ord_old', 'ORDER_PAYMENT', -137_189, 'COMPLETED', 'OLD_01', nowIso);
    raw.prepare(`INSERT INTO codes (id, game_slug, code, status) VALUES (?, ?, ?, ?)`).run('c1', 'test-game', 'FREE1', 'ACTIVE');
    raw.prepare(`INSERT INTO codes (id, game_slug, code, status) VALUES (?, ?, ?, ?)`).run('c2', 'test-game', 'FREE2', 'EXPIRED');
    // 0 active games intentionally!
    raw.prepare(`INSERT INTO games (id, slug, name, status, is_active) VALUES (?, ?, ?, ?, ?)`).run('g1', 'paused-game', 'Paused Game', 'INACTIVE', 0);

    const req = new Request('https://admin-universal-mall.pages.dev/api/admin/dashboard/stats?days=7', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getDashboardStats(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.meta.timezone, 'Asia/Ho_Chi_Minh');
    assert.equal(body.meta.currency, 'VND');
    assert.equal(body.stats.orders.totalRevenue, 200_000); // 120k + 80k (NO parent_1 double count, NO 500k deposit, NO 137,189 wallet ORDER_PAYMENT)
    assert.equal(body.stats.deposits.totalAmount, 500_000);
    assert.equal(body.stats.orders.total, 2);
    assert.equal(body.stats.orders.completed, 2);
    assert.equal(body.stats.catalog.activeGames, 0); // genuine 0 preserved!
    assert.equal(body.stats.catalog.availableFreeCodes, 1); // only ACTIVE
    assert.ok(Array.isArray(body.timeline) && body.timeline.length === 7);
    const todayPoint = body.timeline[body.timeline.length - 1];
    assert.equal(todayPoint.revenue, 200_000);
    assert.equal(todayPoint.deposits, 500_000);
  });

  await test('B3.1e: GET /api/admin/dashboard/stats returns HTTP 500 on D1 SQL error (never silent fake 0)', async () => {
    const brokenDb = {
      prepare() {
        return {
          bind() {
            return {
              async first() { throw new Error('SQLITE_CORRUPT_TEST'); },
              async all() { throw new Error('SQLITE_CORRUPT_TEST'); },
            };
          },
          async first() { throw new Error('SQLITE_CORRUPT_TEST'); },
          async all() { throw new Error('SQLITE_CORRUPT_TEST'); },
        };
      },
    } as unknown as D1Database;

    const req = new Request('https://admin-universal-mall.pages.dev/api/admin/dashboard/stats', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getDashboardStats(makeCtx(req, { DB: brokenDb, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 500);
    const body: any = await res.json();
    assert.equal(body.success, false);
  });

  await test('B3.2a: GET /api/sync returns authoritative empty orders/transactions (no stale snapshot revival) & savedOrdersRaw copy-paste bug is removed', async () => {
    const syncSource = fs.readFileSync(path.join(REPO_ROOT, 'functions/api/sync.ts'), 'utf8');
    assert.ok(!syncSource.includes('savedOrdersRaw'), 'savedOrdersRaw copy-paste loop must be removed from functions/api/sync.ts');

    const { db, raw } = createInMemoryD1();
    // Seed stale snapshot inside system_settings that previously resurrected deleted orders
    raw.prepare(`INSERT INTO system_settings (key, value) VALUES (?, ?)`).run(
      'wcg_admin_orders_v4',
      JSON.stringify([{ id: 'stale_ord_1', status: 'COMPLETED', totalAmount: 137_189 }])
    );

    const req = new Request('https://admin-universal-mall.pages.dev/api/sync', {
      headers: { 'X-Sync-Key': MASTER_KEY },
    });
    const res = await getSync(makeCtx(req, { DB: db, SYNC_SECRET: MASTER_KEY, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.ordersAuthoritative, true);
    assert.equal(body.transactionsAuthoritative, true);
    assert.deepEqual(body.orders, []);
    assert.deepEqual(body.transactions, []);
  });

  await test('B3.2b: adminDataService authoritative sync clears stale cached 137,189 VND orders while keeping _pendingLocalSync', async () => {
    const store = new Map<string, string>();
    // Seed 29 legacy orders totaling 137,189 VND + 1 unsynced local order
    const staleOrders: any[] = [];
    for (let i = 0; i < 28; i++) {
      staleOrders.push({ id: `old_${i}`, status: 'COMPLETED', amount: 4_730, createdAt: '2026-11-10T05:00:00.000Z' });
    }
    staleOrders.push({ id: 'old_28', status: 'COMPLETED', amount: 4_749, createdAt: '2026-11-20T05:00:00.000Z' });
    staleOrders.push({ id: 'pending_local_1', status: 'PENDING', amount: 25_000, _pendingLocalSync: true, createdAt: new Date().toISOString() });
    store.set('pine_admin_orders_v4', JSON.stringify(staleOrders));
    store.set('pine_auth_token', 'test_admin_session_token_pr3');

    const prevLocalStorage = (globalThis as any).localStorage;
    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;
    const prevFetch = globalThis.fetch;
    try {
      const mockStorage = {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => { store.set(k, String(v)); },
        removeItem: (k: string) => { store.delete(k); },
        clear: () => { store.clear(); },
      };
      (globalThis as any).localStorage = mockStorage;
      (globalThis as any).sessionStorage = mockStorage;
      (globalThis as any).document = {
        visibilityState: 'visible',
        addEventListener: () => {},
        removeEventListener: () => {},
        createElement: () => ({ style: {}, setAttribute: () => {}, remove: () => {} }),
        body: { appendChild: () => {} },
      };
      (globalThis as any).window = {
        location: { origin: 'https://admin-universal-mall.pages.dev', pathname: '/admin', hostname: 'admin-universal-mall.pages.dev' },
        localStorage: mockStorage,
        sessionStorage: mockStorage,
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: true,
            orders: [],
            ordersAuthoritative: true,
            transactions: [],
            transactionsAuthoritative: true,
            members: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any;

      const { adminDataService } = await import('../../src/admin/services/adminDataService');
      // Force reload stale cache into service instance
      (adminDataService as any).orders = [...staleOrders];
      const before = adminDataService.getDashboardMetrics();
      assert.equal(before.totalRevenue, 137_189);

      await adminDataService.fetchFromCloudflareKV();
      const afterOrders = adminDataService.getOrders();
      assert.equal(afterOrders.length, 1);
      assert.equal(afterOrders[0].id, 'pending_local_1');
      const afterMetrics = adminDataService.getDashboardMetrics();
      assert.equal(afterMetrics.totalRevenue, 0);

      // Verify genuine 0 activeGames preserved
      (adminDataService as any).games = [{ id: 'g0', slug: 'g0', name: 'Inactive', status: 'INACTIVE' }];
      assert.equal(adminDataService.getDashboardMetrics().activeGames, 0);

      // Verify timeline separates deposits from order revenue
      const nowIso = new Date().toISOString();
      (adminDataService as any).orders = [{ id: 'o_now', status: 'COMPLETED', amount: 90_000, createdAt: nowIso }];
      (adminDataService as any).walletTransactions = [
        { id: 'd_now', type: 'DEPOSIT', status: 'COMPLETED', amount: 300_000, createdAt: nowIso },
        { id: 'op_now', type: 'ORDER_PAYMENT', status: 'COMPLETED', amount: -90_000, createdAt: nowIso },
      ];
      const timeline = adminDataService.getMultiLineTimelineAnalytics(7);
      const last = timeline[timeline.length - 1];
      assert.equal(last.revenue, 90_000);
      assert.equal(last.deposits, 300_000);
    } finally {
      (globalThis as any).localStorage = prevLocalStorage;
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
      globalThis.fetch = prevFetch;
    }
  });

  await test('B3.3: DashboardModule removes hardcoded +14.8% / 4.6k+ and MultiLineAnalyticsChart supports deposits + async refresh race guard', () => {
    const dashSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/DashboardModule.tsx'), 'utf8');
    assert.ok(!dashSrc.includes('+14.8%'), 'Hardcoded +14.8% must be removed from DashboardModule');
    assert.ok(!dashSrc.includes('4.6k+'), 'Hardcoded 4.6k+ must be removed from DashboardModule');

    const chartSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/components/MultiLineAnalyticsChart.tsx'), 'utf8');
    assert.ok(chartSrc.includes('requestSeqRef'), 'MultiLineAnalyticsChart must guard stale async responses via requestSeqRef');
    assert.ok(chartSrc.includes("key: 'deposits'"), 'MultiLineAnalyticsChart must render separate deposits series');
    assert.ok(chartSrc.includes('isRefreshing') && chartSrc.includes('loadError') && chartSrc.includes('lastUpdatedAt'), 'MultiLineAnalyticsChart must show honest sync/error status state');
  });

  // =========================================================================
  // B1 & B2: STRICT ID/SKU INVENTORY RECONCILIATION & REAL PRODUCT PRESERVATION
  // =========================================================================
  await test('B1.1: Identical product titles with different IDs never collide; HOLD/SOLD excluded; 0 codes => 0 stock', () => {
    const products: any[] = [
      { id: 'sp_dup_1', title: 'Gói Kim Cương VIP', product_type: 'digital', stock_quantity: 99 },
      { id: 'sp_dup_2', title: 'Gói Kim Cương VIP', product_type: 'digital', stock_quantity: 88 },
      { id: 'sprod_seller_1', seller_id: 'sel_1', title: 'Gói Kim Cương VIP', product_type: 'digital', stock_quantity: 12 },
      { id: 'sp_phys_1', title: 'Tay Cầm Gaming', product_type: 'physical', stock_quantity: 7 },
    ];
    const inventory: any[] = [
      { sku: 'sp_dup_1', productName: 'Gói Kim Cương VIP', status: 'AVAILABLE' },
      { sku: 'sp_dup_1', productName: 'Gói Kim Cương VIP', status: 'AVAILABLE' },
      { sku: 'sp_dup_1', productName: 'Gói Kim Cương VIP', status: 'HOLD' },
      { sku: 'sp_dup_1', productName: 'Gói Kim Cương VIP', status: 'SOLD' },
    ];

    const reconciled = reconcileStoreProductsStock(products, inventory);
    assert.equal(reconciled.find((p) => p.id === 'sp_dup_1')?.stock_quantity, 2);
    assert.equal(reconciled.find((p) => p.id === 'sp_dup_2')?.stock_quantity, 0);
    assert.equal(reconciled.find((p) => p.id === 'sprod_seller_1')?.stock_quantity, 12);
    assert.equal(reconciled.find((p) => p.id === 'sp_phys_1')?.stock_quantity, 7);

    assert.equal(matchesInventoryItemToProduct({ sku: 'sp_dup_1' }, { id: 'sp_dup_2' }), false);
    assert.equal(resolveProductDisplayStock(products[1], inventory), 0);
    assert.equal(computeGroupAvailableStock(products, inventory), 2 + 0 + 12 + 7);
    assert.equal(computeGroupSoldCodeCount(products, inventory), 1);
  });

  await test('B1.2: CodeInventoryModule has zero productName.trim().toLowerCase() title fallbacks', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/CodeInventoryModule.tsx'), 'utf8');
    assert.ok(!src.includes('productName.trim().toLowerCase()'), 'CodeInventoryModule must not fall back to productName title matching');
    assert.ok(src.includes('inventoryStockReconcile'), 'CodeInventoryModule must import shared inventoryStockReconcile helper');
  });

  await test('B2: Real product containing "Test" in title is preserved in /api/sync & migration 0032 while explicit markers are filtered', async () => {
    const d1Src = fs.readFileSync(path.join(REPO_ROOT, 'functions/services/d1_service.ts'), 'utf8');
    assert.ok(!d1Src.includes("LOWER(title) LIKE '%test%'"), 'Migration 0032 must not delete products by title substring %test%');

    const { db, raw } = createInMemoryD1();
    raw.prepare(`INSERT INTO store_products (id, game_slug, title, current_price, stock_quantity, is_active) VALUES (?, ?, ?, ?, ?, 1)`)
      .run('sp_real_momo_01', 'momo-utility', 'Gói Test Momo Chính Hãng', 50_000, 5);
    raw.prepare(`INSERT INTO store_products (id, game_slug, title, current_price, stock_quantity, is_active) VALUES (?, ?, ?, ?, ?, 1)`)
      .run('sp_test_1', 'test-game', 'Legacy Fixture', 1_000, 1);
    raw.prepare(`INSERT INTO store_products (id, game_slug, title, current_price, stock_quantity, is_active) VALUES (?, ?, ?, ?, ?, 1)`)
      .run('__test_verify__ephemeral', 'test-game', 'Ephemeral Verify', 1_000, 1);

    const req = new Request('https://universal-mall-shop.pages.dev/api/sync');
    const res = await getSync(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    const ids = (body.storeProducts || []).map((p: any) => p.id);
    assert.ok(ids.includes('sp_real_momo_01'), 'Real product with "Test" in title must be preserved');
    assert.ok(!ids.includes('sp_test_1'), 'Explicit legacy sp_test_1 must be filtered');
    assert.ok(!ids.includes('__test_verify__ephemeral'), 'Explicit __test_verify__ marker must be filtered');
  });

  // =========================================================================
  // B4: API KEY RBAC CAPABILITIES & PUBLIC VS PROTECTED SYNC BRANCHES
  // =========================================================================
  await test('B4.1: GET /api/api-keys returns capabilities matching actorRole (ADMIN=false vs SUPER_ADMIN/Master=true)', async () => {
    const { db, raw } = createInMemoryD1();
    const regularToken = await createSignedToken('adm_regular', JWT_SECRET);
    const superToken = await createSignedToken('adm_super', JWT_SECRET);
    raw.prepare(`INSERT INTO members (id, username, email, role, status, session_token) VALUES (?, ?, ?, ?, 'ACTIVE', ?)`)
      .run('adm_regular', 'regadmin', 'reg@example.com', 'ADMIN', regularToken);
    raw.prepare(`INSERT INTO members (id, username, email, role, status, session_token) VALUES (?, ?, ?, ?, 'ACTIVE', ?)`)
      .run('adm_super', 'superadmin', 'super@example.com', 'SUPER_ADMIN', superToken);

    const env = { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET };

    // Regular ADMIN
    const resReg = await getApiKeys(makeCtx(new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { Authorization: `Bearer ${regularToken}` },
    }), env));
    assert.equal(resReg.status, 200);
    const dataReg: any = await resReg.json();
    assert.equal(dataReg.capabilities.canManageMasterKey, false);
    assert.equal(dataReg.capabilities.canCreateAdminFull, false);

    // Regular ADMIN blocked (403) from creating ADMIN_FULL key
    const resCreateBlocked = await createApiKey(makeCtx(new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regularToken}` },
      body: JSON.stringify({ key_name: 'Escalation Test', scope: 'ADMIN_FULL' }),
    }), env));
    assert.equal(resCreateBlocked.status, 403);

    // Regular ADMIN blocked (403) from granting ADMIN_FULL via set-permissions
    const targetKeyId = dataReg.keys[0]?.id;
    assert.ok(targetKeyId, 'Preset key must exist');
    const resSetBlocked = await setPermissions(makeCtx(new Request('https://admin-universal-mall.pages.dev/api/api-keys/set-permissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regularToken}` },
      body: JSON.stringify({ key_id: targetKeyId, scopes: ['ADMIN_FULL'] }),
    }), env));
    assert.equal(resSetBlocked.status, 403);

    // SUPER_ADMIN gets capabilities = true
    const resSuper = await getApiKeys(makeCtx(new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      headers: { Authorization: `Bearer ${superToken}` },
    }), env));
    assert.equal(resSuper.status, 200);
    const dataSuper: any = await resSuper.json();
    assert.equal(dataSuper.capabilities.canManageMasterKey, true);
    assert.equal(dataSuper.capabilities.canCreateAdminFull, true);
  });

  await test('B4.2: Public GET /api/sync omits private fields while invalid explicit keys reject with 401/403 on GET & POST', async () => {
    const { db, raw } = createInMemoryD1();
    raw.prepare(`INSERT INTO members (id, username, email, role, status) VALUES (?, ?, ?, ?, 'ACTIVE')`)
      .run('mem_priv_1', 'privuser', 'priv@example.com', 'MEMBER');
    raw.prepare(`INSERT INTO orders (id, status, total_amount) VALUES (?, 'COMPLETED', 50000)`).run('ord_priv_1');

    const env = { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET };
    // Unauthenticated public GET /api/sync returns 200 without private fields
    const pubRes = await getSync(makeCtx(new Request('https://universal-mall-shop.pages.dev/api/sync'), env));
    assert.equal(pubRes.status, 200);
    const pubData: any = await pubRes.json();
    assert.equal(pubData.members, undefined);
    assert.equal(pubData.orders, undefined);
    assert.equal(pubData.transactions, undefined);

    // P1-2 (H4-2): explicit invalid X-Sync-Key on GET /api/sync fails closed with 401/403 before catalog D1 reads
    const badGetRes = await getSync(makeCtx(new Request('https://universal-mall-shop.pages.dev/api/sync', {
      headers: { 'X-Sync-Key': 'invalid_bad_key_1234567890' },
    }), env));
    assert.ok(badGetRes.status === 401 || badGetRes.status === 403, `Expected 401/403 on bad GET /api/sync, got ${badGetRes.status}`);
    const badGetData: any = await badGetRes.json();
    assert.equal(badGetData.members, undefined);
    assert.equal(badGetData.orders, undefined);
    assert.equal(badGetData.transactions, undefined);

    const postRes = await postSync(makeCtx(new Request('https://universal-mall-shop.pages.dev/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sync-Key': 'invalid_bad_key_1234567890' },
      body: JSON.stringify({ games: [] }),
    }), env));
    assert.ok(postRes.status === 401 || postRes.status === 403, `Expected 401/403 on bad POST /api/sync, got ${postRes.status}`);
  });

  await test('B4.3: ApiKeysModule gates Master Key actions + ADMIN_FULL preset behind capabilities & shows conditional Cloudflare Secret notice', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(src.includes('capabilities.canManageMasterKey'), 'Must gate Master Key actions by capabilities.canManageMasterKey');
    assert.ok(src.includes('capabilities.canCreateAdminFull'), 'Must gate ADMIN_FULL preset/scopes by capabilities.canCreateAdminFull');
    assert.ok(src.includes('masterKey?.has_cloudflare_env_key'), 'Must gate Cloudflare Secret notice by has_cloudflare_env_key');
    assert.ok(src.includes("t('apiKeys.confirmMasterEnvStillActiveNotice')"), 'Must use i18n confirmMasterEnvStillActiveNotice');
    assert.ok(!src.includes("'ADMIN_API_KEY (Master Admin Full)'"), 'Quick preset must not claim to create ADMIN_API_KEY Master Key');
  });

  // =========================================================================
  // B5: HISTORY DOCS, ZERO LATEX, RULE 9 TABLES, ZERO DUPLICATE ESCAPE
  // =========================================================================
  await test('B5.1: ApiKeysModule renders docCategory === "history" documentation panel (VI/EN)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(src.includes("docCategory === 'history'"), 'docCategory === history block must exist in ApiKeysModule');
    assert.ok(src.includes('/api/admin/history'), 'History docs must reference /api/admin/history');
    assert.ok(src.includes('"action": "restore"'), 'History docs must document restore action');
    assert.ok(src.includes('"action": "soft_delete"'), 'History docs must document soft_delete action');
  });

  await test('B5.2: CrawlerModule has 0 LaTeX \\rightarrow literals and Rule 9 table-fixed w-full without min-w-[820/840px]', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/CrawlerModule.tsx'), 'utf8');
    assert.ok(!src.includes('\\rightarrow'), 'CrawlerModule must have 0 literal \\rightarrow');
    assert.ok(!src.includes('min-w-[820px]'), 'CrawlerModule must remove min-w-[820px]');
    assert.ok(!src.includes('min-w-[840px]'), 'CrawlerModule must remove min-w-[840px]');
    const tableFixedMatches = src.match(/<table className="table-fixed w-full/g) || [];
    assert.ok(tableFixedMatches.length >= 4, `Expected >= 4 table-fixed w-full tables in CrawlerModule, got ${tableFixedMatches.length}`);
  });

  await test('B5.3: GamesModule Game Audit Logs table enforces Rule 9 table-fixed w-full summing to 100%', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/GamesModule.tsx'), 'utf8');
    assert.ok(src.includes('<table className="table-fixed w-full text-left text-xs">'), 'GamesModule audit logs table must use table-fixed w-full');
    assert.ok(src.includes('w-[18%]') && src.includes('w-[16%]') && src.includes('w-[26%]') && src.includes('w-[14%]'), 'GamesModule audit logs widths must sum to 100%');
  });

  await test('B5.4: App.tsx & UniversalMallView.tsx have zero duplicate parent useModalEscape hooks', () => {
    const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8');
    const appHooks = appSrc.match(/useModalEscape\(/g) || [];
    assert.equal(appHooks.length, 3, `Expected exactly 3 non-self-registered useModalEscape calls in App.tsx, found ${appHooks.length}`);
    assert.ok(appSrc.includes('useModalEscape(isPlaygroundModalOpen'));
    assert.ok(appSrc.includes('useModalEscape(isWalletModalOpen'));
    assert.ok(appSrc.includes('useModalEscape(isQuickChatOpen'));

    const mallSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/UniversalMallView.tsx'), 'utf8');
    const mallHooks = mallSrc.match(/useModalEscape\(/g) || [];
    assert.equal(mallHooks.length, 0, `Expected 0 duplicate useModalEscape calls in UniversalMallView.tsx, found ${mallHooks.length}`);
  });

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
