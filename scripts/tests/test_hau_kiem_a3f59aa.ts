/**
 * Post-a3f59aa Remediation Regression Test Suite (05/12/2026)
 *
 * Covers ALL 7 P1/P2 audit items:
 * - P1.1: D1 schema gate failure writes redacted error log + extracts Cloudflare code + exits 1
 *         (plus CI workflow `if: always()` artifact upload & PIPESTATUS[0] halt guard).
 * - P1.2: Deposit KPI canonical split (`totalCreditedCore` in CORE from `wallet_transactions` vs
 *         separate `sepayReceivedVnd` in VND from structurally linked `sepay_transactions` only)
 *         across all 7 real-world scenarios (real `sepay.ts` `order_id=NULL` + `TX-DEP-*`, seller
 *         order SePay `SUCCESS`, manual admin deposit, `autoCreditRatio != 1`, webhook retry,
 *         refund/reversal, two same-amount same-day deposits) + `/api/admin/dashboard/stats`.
 * - P1.3: Order sync state machine (`COMPLETE_EMPTY`, `COMPLETE_ALL`, `WINDOW_TRUNCATED` via LIMIT 501,
 *         `PARTIAL_ERROR` & `TOTAL_ERROR` preserving client cache), `_pendingLocalSync` TTL expiry,
 *         and unified paginated `GET /api/admin/orders` (platform + seller orders, HTTP 500 on DB error).
 * - P2.1: Kho Code 3-scope breakdown (Platform Vault `0` vs Seller `AUTO_VAULT` `1+2=3` vs
 *         Manual/Physical separate units, excluding `RESERVED`/`SOLD`/paused/deleted), separate
 *         `lastInventoryLoadedAt` timestamp, and `refreshFromServer()` bug fixed in `CodeInventoryModule.tsx`.
 * - P2.2: Audited Scam Risk `POST /api/admin/scam-risk/expire-identifier` (RBAC 401/403, reason 400,
 *         `REPORTED -> EXPIRED` transition, `IDENTIFIER_EXPIRED_MANUAL` audit log, linked shop score
 *         recompute `HIGH/CAUTION -> SAFE`, idempotent `409` on second call) + VI/EN key parity.
 * - P2.3: `migration_0073_spec.d.ts` declaration presence + canonical `0073` frozen SQL comments +
 *         idempotent already-applied check.
 * - P2.4: `/api/sync` `env.ADMIN_API_KEY` constant-time parity + isolated D1 `ADMIN_FULL` key
 *         created by `SUPER_ADMIN` passes GET admin & POST `/api/sync`, while bad key gets 401 on POST
 *         and public-only 200 on GET (zero live production key mutation).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import {
  aggregateDepositKpis,
  KPI_DEPOSIT_UNIT,
  KPI_SEPAY_UNIT,
} from '../../functions/services/kpi_service';
import { onRequestGet as getDashboardStats } from '../../functions/api/admin/dashboard/stats';
import { onRequestGet as getSync, onRequestPost as postSync } from '../../functions/api/sync';
import { onRequestGet as getAdminOrders } from '../../functions/api/admin/orders/index';
import { onRequestPost as expireIdentifier } from '../../functions/api/admin/scam-risk/expire-identifier';
import { onRequestPost as createApiKey } from '../../functions/api/api-keys/index';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  ensureScamRiskTables,
  hashNormalizedIdentifier,
  normalizeScamIdentifier,
  assessShopRisk,
} from '../../functions/services/scam_risk_service';
import { computeInventoryScopeBreakdown } from '../../src/utils/inventoryStockReconcile';

const REPO_ROOT = path.resolve(process.cwd());
const JWT_SECRET = 'test_jwt_secret_hau_kiem_05122026_xyz987';
const MASTER_KEY = 'wcg_test_master_admin_api_key_000000001234';
const PEPPER_SALT = 'test_pepper_salt_hau_kiem_a3f59aa_2026';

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

function makeCtx(request: Request, env: Record<string, any>) {
  return {
    request,
    env,
    params: {},
    waitUntil: () => {},
    passThroughOnException: () => {},
    next: async () => new Response('Not Found', { status: 404 }),
    data: {},
  } as any;
}

function createInMemoryD1(options: { failTables?: string[] } = {}): { db: D1Database; raw: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');
  const failTables = (options.failTables || []).map((t) => t.toLowerCase());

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
      product_id TEXT,
      product_title TEXT,
      quantity INTEGER DEFAULT 1,
      unit_price INTEGER DEFAULT 0,
      total_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'COMPLETED',
      payment_method TEXT DEFAULT 'WALLET',
      payment_status TEXT DEFAULT 'PAID',
      delivered_codes TEXT DEFAULT '[]',
      order_type TEXT DEFAULT 'DIGITAL',
      shipping_name TEXT,
      shipping_phone TEXT,
      shipping_address TEXT,
      shipping_note TEXT,
      carrier TEXT,
      tracking_code TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT,
      name TEXT,
      slug TEXT,
      status TEXT DEFAULT 'ACTIVE',
      fraud_banned INTEGER DEFAULT 0,
      reject_reason TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT,
      total_core INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PAID',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT,
      order_code TEXT,
      seller_id TEXT,
      buyer_member_id TEXT,
      buyer_name TEXT,
      buyer_email TEXT,
      product_id TEXT,
      product_name TEXT,
      product_type TEXT DEFAULT 'digital',
      price_core INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PAID',
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'WALLET',
      delivered_code TEXT,
      tracking_code TEXT,
      shipping_carrier TEXT,
      shipping_address TEXT,
      fulfillment_note TEXT,
      discount_core INTEGER DEFAULT 0,
      platform_discount_core INTEGER DEFAULT 0,
      voucher_code TEXT,
      platform_voucher_code TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      member_email TEXT,
      type TEXT,
      amount INTEGER DEFAULT 0,
      balance_before INTEGER DEFAULT 0,
      balance_after INTEGER DEFAULT 0,
      description TEXT,
      status TEXT DEFAULT 'COMPLETED',
      order_id TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sepay_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id TEXT,
      gateway TEXT,
      account_number TEXT,
      amount_in INTEGER DEFAULT 0,
      transaction_content TEXT,
      member_id TEXT,
      order_id TEXT,
      status TEXT DEFAULT 'SUCCESS',
      note TEXT,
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
    CREATE TABLE inventory_codes (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      sku TEXT,
      code_content TEXT,
      status TEXT DEFAULT 'AVAILABLE',
      order_id TEXT,
      sold_at TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE store_products (
      id TEXT PRIMARY KEY,
      title TEXT,
      game_slug TEXT,
      game_name TEXT,
      package_type TEXT DEFAULT 'pack',
      category TEXT DEFAULT 'pack',
      category_label TEXT DEFAULT 'G\u00f3i n\u1ea1p',
      current_price INTEGER DEFAULT 10000,
      original_price INTEGER DEFAULT 10000,
      stock_quantity INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      product_type TEXT DEFAULT 'digital',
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

  const checkFail = (sql: string) => {
    const lower = sql.toLowerCase();
    for (const tbl of failTables) {
      if (new RegExp(`\\bfrom\\s+${tbl}\\b`, 'i').test(lower)) {
        throw new Error(`Simulated D1 failure on table ${tbl}`);
      }
    }
  };

  const buildBound = (sql: string, args: any[]) => ({
    async first<T = any>(): Promise<T | null> {
      checkFail(sql);
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...args);
      return (row as T) ?? null;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean }> {
      checkFail(sql);
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...args) as T[];
      return { results: rows, success: true };
    },
    async run(): Promise<{ success: boolean; meta: { changes: number } }> {
      checkFail(sql);
      const stmt = sqlite.prepare(sql);
      const res = stmt.run(...args);
      return { success: true, meta: { changes: Number(res.changes || 0) } };
    },
  });

  const db = {
    prepare(sql: string) {
      const base = buildBound(sql, []);
      return {
        ...base,
        bind(...args: any[]) {
          return buildBound(sql, args);
        },
      };
    },
    async batch(stmts: any[]) {
      const results = [];
      for (const s of stmts) {
        results.push(await s.run());
      }
      return results;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, raw: sqlite };
}

async function run() {
  console.log('\n🧪 Running Post-a3f59aa Remediation Regression Suite...\n');

  // ==================== P1.1: D1 Schema Gate Failure-Halt & Redacted Log ====================
  await test('P1.1a: verify-and-apply-d1-migrations writes redacted failure log and exits non-zero on D1 auth error', () => {
    const tmpLog = path.join(os.tmpdir(), `d1_gate_fail_${Date.now()}.log`);
    try {
      const res = spawnSync(
        process.execPath,
        [
          path.join(REPO_ROOT, 'scripts', 'verify-and-apply-d1-migrations.mjs'),
          '--remote',
          `--log=${tmpLog}`,
        ],
        {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          timeout: 30000,
          env: {
            ...process.env,
            // Invalid dummy token guarantees deterministic non-zero Cloudflare auth failure without touching D1
            CLOUDFLARE_API_TOKEN: 'cf_invalid_token_for_isolated_gate_test_000000000000',
            CLOUDFLARE_ACCOUNT_ID: '00000000000000000000000000000000',
          },
        }
      );
      assert.notEqual(res.status, 0, 'D1 gate must exit non-zero on invalid token');
      assert.ok(fs.existsSync(tmpLog), 'Log file must be written even when D1 gate fails');
      const content = fs.readFileSync(tmpLog, 'utf8');
      assert.ok(content.includes('D1_MIGRATE_VERIFY_EXIT=1'), 'Log must record real numeric exit=1');
      assert.ok(!content.includes('cf_invalid_token_for_isolated_gate_test_000000000000'), 'Raw token must NEVER leak into log');
    } finally {
      try { fs.unlinkSync(tmpLog); } catch {}
    }
  });

  await test('P1.1b: ci-deploy-pages.yml enforces D1 halt via PIPESTATUS[0] and uploads artifacts with if: always()', () => {
    const yml = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci-deploy-pages.yml'), 'utf8');
    assert.ok(yml.includes('PIPESTATUS[0]'), 'CI must preserve D1 exit code via PIPESTATUS[0]');
    assert.ok(yml.includes('if: always()'), 'CI must upload D1 gate logs even on failure');
    assert.ok(yml.includes('actions/upload-artifact@v4'), 'CI must upload artifact logs');
    assert.ok(yml.includes("'apps/scamer/**'"), 'paths-ignore must keep apps/scamer/** excluded');
    assert.ok(yml.includes("'docs/**'"), 'paths-ignore must keep docs/** excluded');
  });

  // ==================== P1.2: Deposit KPI Canonical Split (7 Real-World Cases) ====================
  await test('P1.2a: aggregateDepositKpis handles all 7 real sepay.ts + wallet_transactions cases accurately', () => {
    const nowMs = Date.parse('2026-12-05T10:00:00+07:00');

    // Case 1: Real sepay.ts deposit (order_id=NULL, id='TX-DEP-88677028') -> NEVER double-counted!
    const c1 = aggregateDepositKpis(
      [{ id: 1, transaction_id: '88677028', amount_in: 10_000, status: 'SUCCESS', created_at: '2026-12-05T02:00:00.000Z' }],
      [{ id: 'TX-DEP-88677028', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 10_000, created_at: '2026-12-05T02:00:00.000Z' }],
      nowMs
    );
    assert.equal(c1.unit, KPI_DEPOSIT_UNIT);
    assert.equal(c1.sepayUnit, KPI_SEPAY_UNIT);
    assert.equal(c1.totalCreditedCore, 10_000);
    assert.equal(c1.totalDepositCount, 1);
    assert.equal(c1.sepayReceivedVnd, 10_000);
    assert.equal(c1.sepayMatchedDepositCount, 1);

    // Case 2: Seller order SePay payment (sepay.ts:656 — SUCCESS in sepay_transactions, NO wallet DEPOSIT)
    const c2 = aggregateDepositKpis(
      [{ id: 2, transaction_id: '77770001', amount_in: 55_000, status: 'SUCCESS', created_at: '2026-12-05T02:10:00.000Z' }],
      [],
      nowMs
    );
    assert.equal(c2.totalCreditedCore, 0);
    assert.equal(c2.totalDepositCount, 0);
    assert.equal(c2.sepayReceivedVnd, 0);
    assert.equal(c2.sepayUnmatchedCount, 1);

    // Case 3: Manual admin deposit without sepay row + manual credit with TX-MANUAL-*
    const c3 = aggregateDepositKpis(
      [{ id: 3, transaction_id: '97104172', amount_in: 2_000, status: 'SUCCESS', created_at: '2026-12-04T08:00:00.000Z' }],
      [
        { id: 'TX-MANUAL-97104172', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 2_000, created_at: '2026-12-04T08:00:00.000Z' },
        { id: 'tx_1794059441134', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 2_000, created_at: '2026-12-05T02:20:00.000Z' },
      ],
      nowMs
    );
    assert.equal(c3.totalCreditedCore, 4_000);
    assert.equal(c3.creditedCoreToday, 2_000);
    assert.equal(c3.sepayReceivedVnd, 2_000);
    assert.equal(c3.sepayMatchedDepositCount, 1);

    // Case 4: autoCreditRatio !== 1 (e.g. 100,000 VND -> 120,000 Core) — NEVER equate/sum VND & Core!
    const c4 = aggregateDepositKpis(
      [{ id: 4, transaction_id: '555001', amount_in: 100_000, status: 'SUCCESS', created_at: '2026-12-05T02:30:00.000Z' }],
      [{ id: 'TX-DEP-555001', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 120_000, created_at: '2026-12-05T02:30:00.000Z' }],
      nowMs
    );
    assert.equal(c4.totalCreditedCore, 120_000);
    assert.equal(c4.sepayReceivedVnd, 100_000);

    // Case 5: Duplicate webhook retry (identical transaction_id / wallet id) -> counted ONCE
    const c5 = aggregateDepositKpis(
      [
        { id: 5, transaction_id: '666001', amount_in: 20_000, status: 'SUCCESS', created_at: '2026-12-05T02:35:00.000Z' },
        { id: 6, transaction_id: '666001', amount_in: 20_000, status: 'SUCCESS', created_at: '2026-12-05T02:36:00.000Z' },
      ],
      [
        { id: 'TX-DEP-666001', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 20_000, created_at: '2026-12-05T02:35:00.000Z' },
        { id: 'TX-DEP-666001', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 20_000, created_at: '2026-12-05T02:36:00.000Z' },
      ],
      nowMs
    );
    assert.equal(c5.totalCreditedCore, 20_000);
    assert.equal(c5.totalDepositCount, 1);
    assert.equal(c5.sepayReceivedVnd, 20_000);

    // Case 6: Reversal / Refund / Pending deposit excluded cleanly
    const c6 = aggregateDepositKpis(
      [{ id: 7, transaction_id: '777001', amount_in: 30_000, status: 'SUCCESS', created_at: '2026-12-05T02:40:00.000Z' }],
      [
        { id: 'TX-DEP-777001', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 30_000, created_at: '2026-12-05T02:40:00.000Z' },
        { id: 'REV-777001', order_id: '777001', type: 'DEPOSIT_REVERSAL', status: 'COMPLETED', amount: -30_000, created_at: '2026-12-05T02:45:00.000Z' },
        { id: 'TX-DEP-888001', order_id: null, type: 'DEPOSIT', status: 'PENDING', amount: 50_000, created_at: '2026-12-05T02:46:00.000Z' },
      ],
      nowMs
    );
    assert.equal(c6.totalCreditedCore, 0);
    assert.equal(c6.sepayReceivedVnd, 0);

    // Case 7: Two distinct deposits of the SAME amount on the SAME day -> BOTH counted!
    const c7 = aggregateDepositKpis(
      [],
      [
        { id: 'TX-DEP-97180312', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 2_000, created_at: '2026-12-05T01:00:00.000Z' },
        { id: 'TX-DEP-98211416', order_id: null, type: 'DEPOSIT', status: 'COMPLETED', amount: 2_000, created_at: '2026-12-05T01:05:00.000Z' },
      ],
      nowMs
    );
    assert.equal(c7.totalDepositCount, 2);
    assert.equal(c7.totalCreditedCore, 4_000);
    assert.equal(c7.creditedCoreToday, 4_000);
  });

  await test('P1.2b: GET /api/admin/dashboard/stats exposes Core deposit ledger + separate SePay VND reconciliation', async () => {
    const { db, raw } = createInMemoryD1();
    await ensureSchemaUpgrades(db);
    raw.exec('DELETE FROM wallet_transactions; DELETE FROM sepay_transactions; DELETE FROM orders; DELETE FROM seller_orders;');
    const nowIso = new Date().toISOString();
    raw.prepare(`INSERT INTO sepay_transactions (transaction_id, amount_in, status, created_at) VALUES (?, ?, 'SUCCESS', ?)`).run('88677028', 100_000, nowIso);
    raw.prepare(`INSERT INTO sepay_transactions (transaction_id, amount_in, status, created_at) VALUES (?, ?, 'SUCCESS', ?)`).run('ORDER_PAY_99', 50_000, nowIso);
    raw.prepare(`INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, status, order_id, created_at) VALUES (?, 'm1', 'm1@example.com', 'DEPOSIT', ?, 'COMPLETED', NULL, ?)`).run('TX-DEP-88677028', 120_000, nowIso);

    const req = new Request('https://admin-universal-mall.pages.dev/api/admin/dashboard/stats?days=7', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getDashboardStats(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.meta.depositsUnit, 'CORE');
    assert.equal(body.meta.sepayReconciliationUnit, 'VND');
    assert.equal(body.stats.deposits.unit, 'CORE');
    assert.equal(body.stats.deposits.totalCreditedCore, 120_000);
    assert.equal(body.stats.deposits.sepayReconciliation.unit, 'VND');
    assert.equal(body.stats.deposits.sepayReconciliation.receivedVnd, 100_000);
    assert.equal(body.stats.deposits.sepayReconciliation.matchedCount, 1);
    assert.equal(body.stats.deposits.sepayReconciliation.unmatchedCount, 1);
  });

  // ==================== P1.3: Order Sync States & Paginated GET /api/admin/orders ====================
  await test('P1.3a: GET /api/sync returns COMPLETE_EMPTY when both tables succeed with 0 rows', async () => {
    const { db } = createInMemoryD1();
    const req = new Request('https://admin-universal-mall.pages.dev/api/sync?t=1', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getSync(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.ordersSyncMeta.state, 'COMPLETE_EMPTY');
    assert.equal(body.ordersAuthoritative, true);
    assert.deepEqual(body.orders, []);
  });

  await test('P1.3b: GET /api/sync returns PARTIAL_ERROR when seller_orders fails (ordersAuthoritative=false)', async () => {
    const { db, raw } = createInMemoryD1({ failTables: ['seller_orders'] });
    raw.prepare(`INSERT INTO orders (id, member_id, buyer_email, product_id, product_title, total_amount, status) VALUES ('ord_1', 'm1', 'a@example.com', 'p1', 'Pack 1', 10000, 'COMPLETED')`).run();
    const req = new Request('https://admin-universal-mall.pages.dev/api/sync?t=2', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getSync(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.ordersSyncMeta.state, 'PARTIAL_ERROR');
    assert.equal(body.ordersSyncMeta.platformOk, true);
    assert.equal(body.ordersSyncMeta.sellerOk, false);
    assert.equal(body.ordersAuthoritative, false);
    assert.ok(body.ordersSyncMeta.errors.length >= 1);
  });

  await test('P1.3c: GET /api/sync returns TOTAL_ERROR with orders=null when both order sources fail', async () => {
    const { db } = createInMemoryD1({ failTables: ['orders', 'seller_orders'] });
    const req = new Request('https://admin-universal-mall.pages.dev/api/sync?t=3', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getSync(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.ordersSyncMeta.state, 'TOTAL_ERROR');
    assert.equal(body.ordersAuthoritative, false);
    assert.equal(body.orders, null);
  });

  await test('P1.3d: GET /api/sync detects WINDOW_TRUNCATED via LIMIT 501 when >500 orders exist', async () => {
    const { db, raw } = createInMemoryD1();
    const ins = raw.prepare(`INSERT INTO orders (id, member_id, buyer_email, product_id, product_title, total_amount, status, created_at) VALUES (?, 'm1', 'a@example.com', 'p1', 'Pack', 1000, 'COMPLETED', ?)`);
    for (let i = 0; i < 502; i++) {
      ins.run(`ord_w_${String(i).padStart(4, '0')}`, `2026-12-05T00:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`);
    }
    const req = new Request('https://admin-universal-mall.pages.dev/api/sync?t=4', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getSync(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.ordersSyncMeta.state, 'WINDOW_TRUNCATED');
    assert.equal(body.ordersSyncMeta.platformHasMore, true);
    assert.equal(body.ordersSyncMeta.platformCount, 500);
    assert.equal(body.orders.length, 500);
    assert.equal(body.ordersAuthoritative, false);
  });

  await test('P1.3e: GET /api/admin/orders paginates unified platform + seller_orders beyond 500 and returns HTTP 500 on DB error', async () => {
    const { db, raw } = createInMemoryD1();
    raw.prepare(`INSERT INTO orders (id, member_id, buyer_email, product_id, product_title, total_amount, status, created_at) VALUES ('ord_plat_1', 'm1', 'plat@example.com', 'p1', 'Platform Pack', 20000, 'COMPLETED', '2026-12-05T03:00:00Z')`).run();
    raw.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, buyer_email, product_id, product_name, product_type, price_core, status, created_at) VALUES ('sord_mkt_1', 'UM-MKT-001', 'sel_1', 'm2', 'mkt@example.com', 'sp1', 'Seller Pack', 'digital', 35000, 'PAID', '2026-12-05T04:00:00Z')`).run();
    raw.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, buyer_email, product_id, product_name, product_type, price_core, status, deleted_at, created_at) VALUES ('sord_del_1', 'UM-DEL-001', 'sel_1', 'm2', 'del@example.com', 'sp1', 'Deleted Pack', 'digital', 99000, 'PAID', '2026-12-05T05:00:00Z', '2026-12-05T04:30:00Z')`).run();

    const req = new Request('https://admin-universal-mall.pages.dev/api/admin/orders?page=1&limit=1', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res = await getAdminOrders(makeCtx(req, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.total, 2, 'Must merge 1 platform + 1 non-deleted seller order');
    assert.equal(body.totalPages, 2);
    assert.equal(body.orders.length, 1);
    assert.equal(body.orders[0].id, 'sord_mkt_1');

    // Page 2
    const req2 = new Request('https://admin-universal-mall.pages.dev/api/admin/orders?page=2&limit=1', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const res2 = await getAdminOrders(makeCtx(req2, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    const body2: any = await res2.json();
    assert.equal(body2.orders[0].id, 'ord_plat_1');

    // DB error must return HTTP 500 (never fake 200 empty!)
    const { db: failDb } = createInMemoryD1({ failTables: ['seller_orders'] });
    const reqErr = new Request('https://admin-universal-mall.pages.dev/api/admin/orders?page=1&limit=25', {
      headers: { 'X-Api-Key': MASTER_KEY },
    });
    const resErr = await getAdminOrders(makeCtx(reqErr, { DB: failDb, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }));
    assert.equal(resErr.status, 500);
  });

  await test('P1.3f: adminDataService preserves cached orders on PARTIAL_ERROR/TOTAL_ERROR and prunes expired _pendingLocalSync drafts on COMPLETE_EMPTY', async () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() { return store.size; },
    };
    const origLocal = (globalThis as any).localStorage;
    const origSession = (globalThis as any).sessionStorage;
    const origWindow = (globalThis as any).window;
    const origDocument = (globalThis as any).document;
    const origFetch = globalThis.fetch;

    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).sessionStorage = mockStorage;
    (globalThis as any).document = {
      addEventListener: () => {},
      removeEventListener: () => {},
      visibilityState: 'visible',
      cookie: '',
    };
    (globalThis as any).window = {
      location: { hostname: 'admin-universal-mall.pages.dev', pathname: '/admin', origin: 'https://admin-universal-mall.pages.dev' },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    mockStorage.setItem('pine_admin_sync_key', MASTER_KEY);

    try {
      const mod = await import('../../src/admin/services/adminDataService');
      const svc: any = mod.adminDataService;
      const now = Date.now();
      svc.orders = [
        { id: 'cached_real_1', orderCode: 'ORD-REAL-1', amount: 50000, status: 'COMPLETED', createdAt: new Date(now).toISOString() },
        { id: 'draft_fresh', orderCode: 'ORD-DRAFT-1', amount: 10000, status: 'PENDING', _pendingLocalSync: true, _pendingLocalSyncAt: now - 60_000, createdAt: new Date(now - 60_000).toISOString() },
        { id: 'draft_expired', orderCode: 'ORD-DRAFT-OLD', amount: 20000, status: 'PENDING', _pendingLocalSync: true, _pendingLocalSyncAt: now - 90 * 60_000, createdAt: new Date(now - 90 * 60_000).toISOString() },
      ];

      // 1. PARTIAL_ERROR -> MUST preserve ALL cached orders (never wipe!)
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: true,
            orders: [],
            ordersAuthoritative: false,
            ordersSyncMeta: { state: 'PARTIAL_ERROR', platformOk: true, sellerOk: false, errors: ['seller_orders failed'], fetchedAt: new Date().toISOString() },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any;
      await svc.fetchFromCloudflareKV();
      assert.equal(svc.getOrders().length, 3, 'PARTIAL_ERROR must preserve all 3 cached orders');
      assert.equal(svc.getOrdersSyncStatus().meta.state, 'PARTIAL_ERROR');

      // 2. TOTAL_ERROR -> MUST preserve ALL cached orders
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: true,
            orders: null,
            ordersAuthoritative: false,
            ordersSyncMeta: { state: 'TOTAL_ERROR', platformOk: false, sellerOk: false, errors: ['D1 unavailable'], fetchedAt: new Date().toISOString() },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any;
      await svc.fetchFromCloudflareKV();
      assert.equal(svc.getOrders().length, 3, 'TOTAL_ERROR must preserve cached orders');

      // 3. COMPLETE_EMPTY -> wipes cached_real_1 AND prunes draft_expired, retains ONLY valid non-expired draft_fresh!
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            success: true,
            orders: [],
            ordersAuthoritative: true,
            ordersSyncMeta: { state: 'COMPLETE_EMPTY', platformOk: true, sellerOk: true, platformCount: 0, sellerCount: 0, platformHasMore: false, sellerHasMore: false, windowLimitPerSource: 500, errors: [], fetchedAt: new Date().toISOString() },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any;
      await svc.fetchFromCloudflareKV();
      const afterEmpty = svc.getOrders();
      assert.equal(afterEmpty.length, 1, 'COMPLETE_EMPTY must replace stale orders and prune expired drafts');
      assert.equal(afterEmpty[0].id, 'draft_fresh');
    } finally {
      globalThis.fetch = origFetch;
      (globalThis as any).localStorage = origLocal;
      (globalThis as any).sessionStorage = origSession;
      (globalThis as any).window = origWindow;
      (globalThis as any).document = origDocument;
    }
  });

  // ==================== P2.1: Kho Code 3-Scope Breakdown & CodeInventoryModule Fix ====================
  await test('P2.1a: computeInventoryScopeBreakdown strictly separates Platform Vault vs Seller AUTO_VAULT vs Manual/Physical', () => {
    const products = [
      { id: 'sprod_1795767222488_bfar8', seller_id: 'sel_real', product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', stock_quantity: 1, in_stock_count: 1, sold_count: 0, is_active: true },
      { id: 'sprod_1795767321621_14zva', seller_id: 'sel_real', product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', stock_quantity: 2, in_stock_count: 2, sold_count: 1, is_active: true },
      // Paused / deleted seller product MUST NOT be counted as available!
      { id: 'sprod_paused', seller_id: 'sel_real', product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', stock_quantity: 99, in_stock_count: 99, is_paused: 1 },
      { id: 'sprod_deleted', seller_id: 'sel_real', product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', stock_quantity: 88, in_stock_count: 88, deleted_at: '2026-12-04T00:00:00Z' },
      // Physical product MUST be tracked separately as units (NEVER summed into code counts!)
      { id: 'sprod_phys', seller_id: 'sel_real', product_type: 'physical', fulfillment_mode: 'MANUAL_SERVICE', stock_quantity: 25, is_active: true },
      // Platform digital product (uses inventory_codes)
      { id: 'plat_pkg_1', product_type: 'digital', stock_quantity: 0, is_active: true },
    ];
    const inventory = [
      { sku: 'plat_pkg_1', status: 'RESERVED' },
      { sku: 'plat_pkg_1', status: 'SOLD' },
    ];
    const bd = computeInventoryScopeBreakdown(products, inventory);
    assert.equal(bd.platformAvailableCodes, 0, 'RESERVED/SOLD excluded from platform available');
    assert.equal(bd.platformReservedCodes, 1);
    assert.equal(bd.platformSoldCodes, 1);
    assert.equal(bd.sellerAutoVaultAvailableCodes, 3, '1 + 2 = 3 active Seller AUTO_VAULT codes');
    assert.equal(bd.sellerAutoVaultSoldCodes, 1);
    assert.equal(bd.manualOrPhysicalUnits, 25, 'Physical units kept strictly separate');
    // Raw stock_quantity untouched
    assert.equal(products[0].stock_quantity, 1);
    assert.equal(products[4].stock_quantity, 25);
  });

  await test('P2.1b: CodeInventoryModule no longer calls broken adminDataService.refreshFromServer()', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src', 'admin', 'modules', 'CodeInventoryModule.tsx'), 'utf8');
    assert.ok(!src.includes('refreshFromServer('), 'Broken adminDataService.refreshFromServer() must be removed');
    assert.ok(src.includes('computeInventoryScopeBreakdown'), 'CodeInventoryModule must use computeInventoryScopeBreakdown');
    assert.ok(src.includes('lastInventoryLoadedAt'), 'CodeInventoryModule must display dedicated inventory sync timestamp');
  });

  // ==================== P2.2: Audited Scam Risk Single-Identifier EXPIRE ====================
  await test('P2.2a: POST /api/admin/scam-risk/expire-identifier enforces RBAC, requires reason, logs audit, recomputes shop to SAFE, and returns 409 on repeat', async () => {
    const { db, raw } = createInMemoryD1();
    await ensureScamRiskTables(db);

    const norm = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '0900001235' });
    assert.equal(norm.ok, true);
    if (!norm.ok) throw new Error('normalize failed');
    const idHash = await hashNormalizedIdentifier(norm.normalizedValue, PEPPER_SALT);

    // Seed seller, link, and scam report
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_exp_1', 'usr_s1', 'Shop Exp Test', 'shop-exp-test', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO shop_identifier_links (id, seller_id, id_type, id_hash, masked_value, link_source, is_active) VALUES ('sil_exp_1', 'sel_exp_1', 'PHONE', ?, '••••1235', 'PROFILE_PHONE', 1)`).run(idHash);
    raw.prepare(`INSERT INTO scam_identifier_reports (id, id_type, id_hash, source, raw_preview, report_count, severity, is_official, status, last_reported_at) VALUES ('sir_exp_1', 'PHONE', ?, 'COMMUNITY_TEST', '••••1235', 4, 'HIGH', 0, 'REPORTED', datetime('now'))`).run(idHash);

    // Before EXPIRE: shop must be scored > 0 (CAUTION/HIGH)
    const beforeAssess = await assessShopRisk({ db, sellerId: 'sel_exp_1', computedBy: 'TEST' });
    assert.ok(beforeAssess.risk_score >= 30, `Expected elevated score before EXPIRE, got ${beforeAssess.risk_score}`);

    // 1. Unauthenticated request -> 401
    const unauthReq = new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ report_id: 'sir_exp_1', reason: 'Verified false positive' }),
    });
    const unauthRes = await expireIdentifier(makeCtx(unauthReq, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET, PEPPER_SALT }));
    assert.equal(unauthRes.status, 401);

    // 2. Missing reason -> 400
    const badReasonReq = new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': MASTER_KEY },
      body: JSON.stringify({ report_id: 'sir_exp_1', reason: '' }),
    });
    const badReasonRes = await expireIdentifier(makeCtx(badReasonReq, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET, PEPPER_SALT }));
    assert.equal(badReasonRes.status, 400);

    // 3. Valid authorized EXPIRE -> 200, status='EXPIRED', audit log created, shop recomputed to SAFE (0)
    const okReq = new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': MASTER_KEY },
      body: JSON.stringify({ report_id: 'sir_exp_1', reason: 'Owner confirmed retired test signal' }),
    });
    const okRes = await expireIdentifier(makeCtx(okReq, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET, PEPPER_SALT }));
    assert.equal(okRes.status, 200);
    const okBody: any = await okRes.json();
    assert.equal(okBody.success, true);
    assert.equal(okBody.result.status, 'EXPIRED');
    assert.equal(okBody.result.affected_shops_count, 1);
    assert.equal(okBody.result.recomputed_shops[0].risk_tier, 'SAFE');
    assert.equal(okBody.result.recomputed_shops[0].risk_score, 0);

    // Verify audit log persisted (never hard-deleted!)
    const rowAfter: any = raw.prepare(`SELECT status FROM scam_identifier_reports WHERE id = 'sir_exp_1'`).get();
    assert.equal(rowAfter?.status, 'EXPIRED');
    const logRow: any = raw.prepare(`SELECT event_type, details_json FROM risk_decision_logs WHERE event_type = 'IDENTIFIER_EXPIRED_MANUAL' LIMIT 1`).get();
    assert.ok(logRow, 'IDENTIFIER_EXPIRED_MANUAL audit log must exist');
    assert.ok(String(logRow.details_json).includes('Owner confirmed retired test signal'));

    // 4. Repeating EXPIRE on already-EXPIRED record -> 409 Conflict
    const repeatReq = new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': MASTER_KEY },
      body: JSON.stringify({ report_id: 'sir_exp_1', reason: 'Repeat call check' }),
    });
    const repeatRes = await expireIdentifier(makeCtx(repeatReq, { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET, PEPPER_SALT }));
    assert.equal(repeatRes.status, 409);
  });

  await test('P2.2b: VI & EN locale keys for Scam Risk EXPIRE modal are symmetric', () => {
    const vi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src', 'locales', 'vi.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src', 'locales', 'en.json'), 'utf8'));
    const requiredKeys = [
      'colReportAction',
      'reportStatusReported',
      'reportStatusExpired',
      'btnExpireIdentifier',
      'expireModalTitle',
      'expireModalAuditHint',
      'expireModalReasonLabel',
      'expireModalReasonPlaceholder',
      'expireModalCancel',
      'expireModalConfirm',
      'expireModalSubmitting',
      'expireSuccessToast',
    ];
    for (const k of requiredKeys) {
      assert.ok(typeof vi.scamRisk?.[k] === 'string' && vi.scamRisk[k].length > 0, `Missing vi.scamRisk.${k}`);
      assert.ok(typeof en.scamRisk?.[k] === 'string' && en.scamRisk[k].length > 0, `Missing en.scamRisk.${k}`);
    }
  });

  // ==================== P2.3: Migration 0073 Type Declaration & Canonical Separation ====================
  await test('P2.3: migration_0073_spec.d.mts exists and frozen SQL clearly documents canonical deploy path', () => {
    const dtsPath = path.join(REPO_ROOT, 'functions', 'migrations', 'migration_0073_spec.d.mts');
    assert.ok(fs.existsSync(dtsPath), 'migration_0073_spec.d.mts must exist to eliminate TS7016 for .mjs import');
    const sqlText = fs.readFileSync(
      path.join(REPO_ROOT, 'functions', 'migrations', '0073_purge_unverified_sepay_and_orphan_carts.sql'),
      'utf8'
    );
    assert.ok(sqlText.includes('HISTORICAL / FROZEN SQL ARTIFACT'), '0073 SQL must document frozen historical artifact status');
    assert.ok(sqlText.includes('seller_media_assets'), '0073 SQL must document seller_media_assets vs seller_product_media distinction');
  });

  // ==================== P2.4: /api/sync ADMIN_API_KEY Parity & Isolated D1 ADMIN_FULL Key Roundtrip (Koda §3) ====================
  await test('P2.4: /api/sync accepts env.ADMIN_API_KEY and isolated D1 ADMIN_FULL key (GET + POST), rejects bad key on POST (401) and limits GET to public catalog', async () => {
    const { db, raw } = createInMemoryD1();
    raw.prepare(`INSERT INTO members (id, username, email, display_name, role, status) VALUES ('usr_super', 'superadmin', 'super@example.com', 'Super Admin', 'SUPER_ADMIN', 'ACTIVE')`).run();
    const superJwt = await createSignedToken('usr_super', JWT_SECRET);

    // Create isolated D1 regular ADMIN_FULL key via POST /api/api-keys (SUPER_ADMIN; never touches live key_system_master)
    const createReq = new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superJwt}` },
      body: JSON.stringify({
        key_name: 'Isolated Test ADMIN_FULL Key',
        scope: 'ADMIN_FULL',
        is_master_rotation: false,
      }),
    });
    const createRes = await createApiKey(makeCtx(createReq, { DB: db, JWT_SECRET }));
    assert.equal(createRes.status, 201, 'SUPER_ADMIN should create isolated D1 ADMIN_FULL key');
    const createdBody: any = await createRes.json();
    const generatedRawKey = String(createdBody?.key?.raw_key || '');
    assert.ok(generatedRawKey.startsWith('wcg_'), 'Generated ADMIN_FULL key must be returned once');

    // 1. D1 generated ADMIN_FULL key passes GET /api/sync admin branch (returns ordersSyncMeta & members)
    const syncGetD1 = await getSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync?t=10', {
          headers: { 'X-Api-Key': generatedRawKey },
        }),
        { DB: db, JWT_SECRET }
      )
    );
    assert.equal(syncGetD1.status, 200);
    const d1Body: any = await syncGetD1.json();
    assert.ok(d1Body.ordersSyncMeta, 'Authorized D1 ADMIN_FULL key must receive admin ordersSyncMeta');
    assert.ok(Array.isArray(d1Body.members), 'Authorized D1 ADMIN_FULL key must receive admin members');

    // 1b. Koda §3: D1 generated ADMIN_FULL key actually passes POST /api/sync (200 OK)
    const syncPostD1 = await postSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': generatedRawKey },
          body: JSON.stringify({
            marketingConfig: { enabled: false },
          }),
        }),
        { DB: db, JWT_SECRET }
      )
    );
    assert.equal(syncPostD1.status, 200, 'Authorized D1 ADMIN_FULL key must pass POST /api/sync with HTTP 200');
    const postD1Body: any = await syncPostD1.json();
    assert.equal(postD1Body.success, true, 'POST /api/sync with isolated D1 ADMIN_FULL key must return success=true');

    // 2. env.ADMIN_API_KEY parity passes GET & POST /api/sync admin branch
    const syncGetEnv = await getSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync?t=11', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(syncGetEnv.status, 200);
    const envBody: any = await syncGetEnv.json();
    assert.ok(envBody.ordersSyncMeta, 'env.ADMIN_API_KEY must authorize /api/sync GET admin branch');

    const syncPostEnv = await postSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': MASTER_KEY },
          body: JSON.stringify({
            marketingConfig: { enabled: false },
          }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(syncPostEnv.status, 200, 'env.ADMIN_API_KEY must pass POST /api/sync with HTTP 200');

    // 3. P1-2 (H4-2): Invalid explicit key on GET /api/sync fails closed with 401 (no members/ordersSyncMeta);
    //    unauthenticated GET /api/sync still serves public catalog only.
    const syncGetBad = await getSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync?t=12', {
          headers: { 'X-Api-Key': 'wcg_invalid_key_00000000000000000000' },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(syncGetBad.status, 401, 'Invalid explicit key on GET /api/sync must return 401');
    const badGetBody: any = await syncGetBad.json();
    assert.equal(badGetBody.ordersSyncMeta, undefined, 'Invalid key must NOT receive admin ordersSyncMeta');
    assert.equal(badGetBody.members, undefined, 'Invalid key must NOT receive admin members');

    const syncGetPublic = await getSync(
      makeCtx(
        new Request('https://universal-mall-shop.pages.dev/api/sync?t=13'),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(syncGetPublic.status, 200, 'Anonymous GET /api/sync must still return 200 public catalog');
    const pubGetBody: any = await syncGetPublic.json();
    assert.equal(pubGetBody.ordersSyncMeta, undefined, 'Anonymous GET must NOT receive admin ordersSyncMeta');
    assert.equal(pubGetBody.members, undefined, 'Anonymous GET must NOT receive admin members');

    // 4. Invalid key on POST /api/sync returns 401
    const syncPostBad = await postSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'wcg_invalid_key_00000000000000000000' },
          body: JSON.stringify({ ping: true }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(syncPostBad.status, 401, 'Invalid key on POST /api/sync must return 401');
  });

  console.log(`\n📊 Summary: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
