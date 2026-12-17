/**
 * Automated Regression & Audit Suite — Post-Audit 66dfb63 (Doc 1 P1+P1+P2 & Koda §1–§9)
 *
 * Runs 100% on isolated in-memory SQLite D1 harnesses (ZERO remote/prod writes, ZERO live master key touches):
 * - T1: Atomic Scam Risk EXPIRE concurrency race (2 parallel requests -> 1 winner + 1 audit log + 1 job, loser 409)
 * - T2: Mandatory audit log failure -> D1 batch atomic rollback (status remains REPORTED, 0 logs, 0 jobs)
 * - T3: Link lookup DB failure -> durable FAILED/LINK_LOOKUP job + resume without duplicating IDENTIFIER_EXPIRED_MANUAL
 * - T4: Multi-shop partial failure -> PARTIAL_FAILED state + GET status endpoint + Queue consumer resume
 * - T5: Koda §2 HTTP 403 RBAC check (authenticated caller without SCAM_RISK_MANAGE -> 403 vs unauth 401)
 * - T6: Unified Order Statuses (DELIVERED, FAILED, UNKNOWN, PAID manual delivery) across API, /api/sync, kpi_service, stats
 * - T7: Legacy GET /api/admin/orders contract fields & exact specific paymentMethod filter + paymentGroup filter
 * - T8: D1 SQL Pagination (>500 rows/source = 1,040 orders, tied timestamps, dedup, minimal projection, invariant KPIs, :id detail)
 * - T9: OrdersRequestGuard out-of-order response & mode-exit AbortController race guard
 * - T10: Koda §1a, §7c, §9 static & API contract checks
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  expireScamIdentifierReport,
  processScamRiskQueueBatch,
  resetScamRiskSchemaCacheForTests,
} from '../../functions/services/scam_risk_service';
import {
  onRequestGet as getExpireJobs,
  onRequestPost as postExpireIdentifier,
} from '../../functions/api/admin/scam-risk/expire-identifier';
import { onRequestGet as getAdminOrders } from '../../functions/api/admin/orders/index';
import { onRequestGet as getAdminOrderDetail } from '../../functions/api/admin/orders/[id]';
import { onRequestGet as getSync } from '../../functions/api/sync';
import { onRequestGet as getDashboardStats } from '../../functions/api/admin/dashboard/stats';
import { aggregateOrderKpis } from '../../functions/services/kpi_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { OrdersRequestGuard } from '../../src/admin/modules/ordersFetchGuard';

const REPO_ROOT = process.cwd();
const MASTER_KEY = 'wcg_test_master_66dfb63_00000000000000000000';
const JWT_SECRET = 'jwt_secret_66dfb63_isolated_unit_test_key_999999';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  ❌ ${name}`);
    console.error('     ', err?.stack || err?.message || err);
  }
}

function makeCtx(request: Request, env: Record<string, any>, params: Record<string, string> = {}): any {
  return {
    request,
    env,
    params,
    waitUntil: () => {},
    next: async () => new Response('Not Found', { status: 404 }),
  };
}

interface FaultHooks {
  failOnSql?: (sql: string, bound: any[]) => string | null;
  trackSelectRows?: { count: number; queries: Array<{ sql: string; rowCount: number }> };
}

function createIsolatedD1(hooks: FaultHooks = {}) {
  const raw = new DatabaseSync(':memory:');

  raw.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT DEFAULT 'USER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      key_name TEXT,
      api_key_hash TEXT,
      key_prefix TEXT,
      scope TEXT,
      description TEXT,
      expires_at TEXT,
      raw_key TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      last_used_at TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sellers (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      name TEXT DEFAULT '',
      shop_name TEXT,
      shop_slug TEXT,
      status TEXT DEFAULT 'ACTIVE',
      fraud_banned INTEGER DEFAULT 0,
      reject_reason TEXT DEFAULT NULL,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      name TEXT,
      product_type TEXT DEFAULT 'digital',
      fulfillment_mode TEXT DEFAULT 'AUTO_VAULT',
      delivery_type TEXT DEFAULT 'AUTO_VAULT',
      status TEXT DEFAULT 'ACTIVE',
      deleted_at TEXT DEFAULT NULL
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      order_code TEXT,
      user_id TEXT,
      member_id TEXT,
      buyer_email TEXT,
      customer_name TEXT,
      customer_email TEXT,
      customer_phone TEXT,
      product_id TEXT,
      product_title TEXT,
      product_type TEXT DEFAULT 'digital',
      quantity INTEGER DEFAULT 1,
      unit_price INTEGER DEFAULT 0,
      subtotal_amount INTEGER DEFAULT 0,
      shipping_fee INTEGER DEFAULT 0,
      discount_amount INTEGER DEFAULT 0,
      voucher_code TEXT DEFAULT '',
      total_amount INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'wallet',
      payment_status TEXT DEFAULT 'PAID',
      shipping_status TEXT DEFAULT 'NONE',
      shipping_carrier TEXT DEFAULT '',
      tracking_code TEXT DEFAULT '',
      shipping_address TEXT DEFAULT '',
      shipping_notes TEXT DEFAULT '',
      delivered_codes TEXT DEFAULT NULL,
      delivered_codes_json TEXT DEFAULT NULL,
      status TEXT DEFAULT 'COMPLETED',
      expires_at TEXT DEFAULT NULL,
      paid_at TEXT DEFAULT NULL,
      sepay_transaction_id TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT,
      buyer_email TEXT,
      total_amount INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'CORE',
      status TEXT DEFAULT 'PAID',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT,
      parent_order_id TEXT,
      buyer_member_id TEXT,
      buyer_name TEXT,
      buyer_email TEXT,
      seller_id TEXT,
      product_id TEXT,
      product_name TEXT,
      product_type TEXT DEFAULT 'digital',
      code_id TEXT DEFAULT NULL,
      delivered_code TEXT DEFAULT NULL,
      pending_manual_code INTEGER DEFAULT 0,
      price_core INTEGER DEFAULT 0,
      discount_core INTEGER DEFAULT 0,
      platform_discount_core INTEGER DEFAULT 0,
      voucher_code TEXT DEFAULT '',
      platform_voucher_code TEXT DEFAULT '',
      status TEXT DEFAULT 'PAID',
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'CORE',
      tracking_code TEXT DEFAULT '',
      shipping_carrier TEXT DEFAULT '',
      shipping_address TEXT DEFAULT '',
      fulfillment_note TEXT DEFAULT '',
      expires_at TEXT DEFAULT NULL,
      sepay_transaction_id TEXT DEFAULT NULL,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE inventory_codes (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      code_content TEXT,
      status TEXT DEFAULT 'AVAILABLE',
      order_id TEXT DEFAULT NULL,
      sold_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      order_id TEXT,
      type TEXT,
      status TEXT,
      amount INTEGER,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE sepay_transactions (
      id TEXT PRIMARY KEY,
      transaction_id TEXT,
      gateway TEXT,
      account_number TEXT,
      amount_in INTEGER,
      transaction_content TEXT,
      member_id TEXT,
      order_id TEXT,
      status TEXT,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE games (id TEXT PRIMARY KEY, slug TEXT, name TEXT, status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE codes (id TEXT PRIMARY KEY, game_slug TEXT, status TEXT DEFAULT 'ACTIVE');
    CREATE TABLE utilities (id TEXT PRIMARY KEY, title TEXT, is_active INTEGER DEFAULT 1);
    CREATE TABLE mission_submissions (id TEXT PRIMARY KEY, status TEXT DEFAULT 'PENDING');
    CREATE TABLE security_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT,
      actor_name TEXT,
      action TEXT,
      target_id TEXT,
      severity TEXT,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    INSERT INTO schema_migrations (id) VALUES
      ('core_subschemas_v1'),
      ('0054_seller_storefront_branding_v1'),
      ('0055_multi_industry_seller_products_v1'),
      ('0073_purge_unverified_sepay_and_orphan_carts'),
      ('0074_scam_risk_expire_recompute_jobs');
  `);

  function checkFault(sql: string, bound: any[]) {
    if (hooks.failOnSql) {
      const msg = hooks.failOnSql(sql, bound);
      if (msg) throw new Error(msg);
    }
  }

  function prepare(sql: string) {
    let bound: any[] = [];
    const stmt: any = {
      sql,
      bind(...args: any[]) {
        bound = args.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first<T = any>() {
        checkFault(sql, bound);
        const row = raw.prepare(sql).get(...bound);
        return (row ?? null) as T | null;
      },
      async all<T = any>() {
        checkFault(sql, bound);
        const results = raw.prepare(sql).all(...bound) as T[];
        if (hooks.trackSelectRows && /^\s*(WITH|SELECT)\b/i.test(sql)) {
          hooks.trackSelectRows.count += results.length;
          hooks.trackSelectRows.queries.push({ sql: sql.slice(0, 120), rowCount: results.length });
        }
        return { results, success: true, meta: { rows_read: results.length } };
      },
      async run() {
        checkFault(sql, bound);
        const info = raw.prepare(sql).run(...bound);
        return { success: true, meta: { changes: Number(info.changes || 0) } };
      },
    };
    return stmt;
  }

  let txQueue = Promise.resolve();

  const db: any = {
    prepare,
    async batch(stmts: any[]) {
      // Model Cloudflare D1's single-writer serialized batch execution cleanly so concurrent
      // callers that both pass initial SELECT checks serialize atomically at db.batch() time.
      const prev = txQueue;
      let release!: () => void;
      txQueue = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        const results = [];
        raw.exec('BEGIN IMMEDIATE');
        try {
          for (const s of stmts) {
            results.push(await s.run());
          }
          raw.exec('COMMIT');
          return results;
        } catch (e) {
          try {
            raw.exec('ROLLBACK');
          } catch {}
          throw e;
        }
      } finally {
        release();
      }
    },
  };

  return { db, raw };
}

async function seedScamReportAndShops(
  db: any,
  raw: DatabaseSync,
  opts: { reportId: string; idHash: string; shopIds: string[] }
) {
  resetScamRiskSchemaCacheForTests();
  // Trigger ensureScamRiskTables via GET jobs
  await getExpireJobs(
    makeCtx(
      new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
        headers: { 'X-Admin-Key': MASTER_KEY },
      }),
      { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
    )
  );

  raw
    .prepare(
      `INSERT INTO scam_identifier_reports
       (id, id_hash, id_type, source, raw_preview, report_count, severity, is_official, status, last_reported_at, created_at, updated_at)
       VALUES (?, ?, 'PHONE', 'COMMUNITY_TEST', '••••8899', 5, 'COMMUNITY', 0, 'REPORTED', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z', '2026-12-05T00:00:00.000Z')`
    )
    .run(opts.reportId, opts.idHash);

  for (const sid of opts.shopIds) {
    raw
      .prepare(`INSERT INTO sellers (id, member_id, shop_name, shop_slug, status) VALUES (?, ?, ?, ?, 'ACTIVE')`)
      .run(sid, `mem_${sid}`, `Shop ${sid}`, `slug-${sid}`);
    raw
      .prepare(
        `INSERT INTO shop_identifier_links (id, seller_id, id_hash, id_type, masked_value, link_source, is_active)
         VALUES (?, ?, ?, 'PHONE', '••••8899', 'SELLER_PROFILE', 1)`
      )
      .run(`link_${sid}`, sid, opts.idHash);
    raw
      .prepare(
        `INSERT INTO shop_risk_assessments (seller_id, risk_score, risk_tier, community_score, computed_by)
         VALUES (?, 40, 'CAUTION', 40, 'SEED')`
      )
      .run(sid);
  }
}

async function run() {
  console.log('\n=== Post-Audit 66dfb63 Automated Verification Suite ===\n');

  // ==================== T1: Atomic EXPIRE Concurrency Race ====================
  await test('T1 (P1): 2 parallel EXPIRE requests -> 1 winner (200), 1 loser (409), exactly 1 audit log & 1 recompute job', async () => {
    const { db, raw } = createIsolatedD1();
    await seedScamReportAndShops(db, raw, {
      reportId: 'sir_race_1',
      idHash: 'hash_race_phone_1',
      shopIds: ['sel_race_1'],
    });

    const mkReq = (reason: string) =>
      postExpireIdentifier(
        makeCtx(
          new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Key': MASTER_KEY },
            body: JSON.stringify({ report_id: 'sir_race_1', reason }),
          }),
          { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
        )
      );

    const [r1, r2] = await Promise.all([mkReq('Admin A expires duplicate'), mkReq('Admin B expires same signal')]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], `Expected [200, 409] for concurrent EXPIRE, got ${JSON.stringify(statuses)}`);

    const repRow: any = raw.prepare('SELECT status, expire_audit_id FROM scam_identifier_reports WHERE id = ?').get('sir_race_1');
    assert.equal(repRow.status, 'EXPIRED');
    assert.ok(repRow.expire_audit_id && repRow.expire_audit_id.startsWith('rlog_exp_'));

    const auditCount: any = raw
      .prepare("SELECT COUNT(*) AS c FROM risk_decision_logs WHERE event_type = 'IDENTIFIER_EXPIRED_MANUAL'")
      .get();
    assert.equal(Number(auditCount.c), 1, 'Exactly ONE IDENTIFIER_EXPIRED_MANUAL audit row must be written');

    const jobCount: any = raw.prepare('SELECT COUNT(*) AS c FROM scam_expire_recompute_jobs WHERE report_id = ?').get('sir_race_1');
    assert.equal(Number(jobCount.c), 1, 'Exactly ONE recompute job row must be written');

    const shopRisk: any = raw.prepare('SELECT risk_tier, risk_score FROM shop_risk_assessments WHERE seller_id = ?').get('sel_race_1');
    assert.equal(shopRisk.risk_tier, 'SAFE');
    assert.equal(Number(shopRisk.risk_score), 0);
  });

  // ==================== T2: Mandatory Audit Failure -> Atomic Rollback ====================
  await test('T2 (P1): Audit log INSERT failure rolls back EXPIRE atomically (status stays REPORTED, 0 logs, 0 jobs)', async () => {
    let failAudit = true;
    const { db, raw } = createIsolatedD1({
      failOnSql: (sql) => (failAudit && sql.includes('INSERT INTO risk_decision_logs') ? 'Simulated audit log DB disk full' : null),
    });
    await seedScamReportAndShops(db, raw, {
      reportId: 'sir_rollback_1',
      idHash: 'hash_rollback_1',
      shopIds: ['sel_rb_1'],
    });

    const res = await postExpireIdentifier(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': MASTER_KEY },
          body: JSON.stringify({ report_id: 'sir_rollback_1', reason: 'Should rollback if audit fails' }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(res.status, 500, 'Audit log write failure must fail with HTTP 500');

    const repRow: any = raw.prepare('SELECT status, expire_audit_id FROM scam_identifier_reports WHERE id = ?').get('sir_rollback_1');
    assert.equal(repRow.status, 'REPORTED', 'Status MUST remain REPORTED when audit log fails');
    assert.equal(repRow.expire_audit_id, null);

    const auditCount: any = raw.prepare('SELECT COUNT(*) AS c FROM risk_decision_logs').get();
    const jobCount: any = raw.prepare('SELECT COUNT(*) AS c FROM scam_expire_recompute_jobs').get();
    assert.equal(Number(auditCount.c), 0);
    assert.equal(Number(jobCount.c), 0);
    failAudit = false;
  });

  // ==================== T3: Link Lookup Failure -> Durable FAILED Job + Resume ====================
  await test('T3 (P1): shop_identifier_links query failure persists FAILED/LINK_LOOKUP job (not empty []) and resumes cleanly without duplicate audit', async () => {
    let failLinkLookup = true;
    const queuedMessages: any[] = [];
    const mockQueue = {
      async send(msg: any) {
        queuedMessages.push(msg);
      },
    };
    const { db, raw } = createIsolatedD1({
      failOnSql: (sql) =>
        failLinkLookup && sql.includes('SELECT DISTINCT seller_id FROM shop_identifier_links')
          ? 'Simulated D1 transient link lookup timeout'
          : null,
    });
    await seedScamReportAndShops(db, raw, {
      reportId: 'sir_linkfail_1',
      idHash: 'hash_linkfail_1',
      shopIds: ['sel_lf_1', 'sel_lf_2'],
    });

    const res = await postExpireIdentifier(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': MASTER_KEY },
          body: JSON.stringify({ report_id: 'sir_linkfail_1', reason: 'Expire during link lookup outage' }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET, SCAM_SYNC_QUEUE: mockQueue }
      )
    );
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.result.status, 'EXPIRED');
    assert.equal(body.result.recompute_status, 'FAILED');
    assert.equal(body.result.recompute_phase, 'LINK_LOOKUP');
    assert.equal(body.result.queue_dispatched, true);
    assert.equal(queuedMessages.length, 1);
    assert.equal(queuedMessages[0].type, 'RESUME_EXPIRE_RECOMPUTE');

    // Recover DB and resume via API
    failLinkLookup = false;
    const resumeRes = await postExpireIdentifier(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': MASTER_KEY },
          body: JSON.stringify({ action: 'resume_recompute', job_id: body.result.recompute_job_id }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET, SCAM_SYNC_QUEUE: mockQueue }
      )
    );
    assert.equal(resumeRes.status, 200);
    const resumeBody: any = await resumeRes.json();
    assert.equal(resumeBody.result.recompute_status, 'COMPLETED');
    assert.equal(resumeBody.result.recompute_phase, 'DONE');
    assert.equal(resumeBody.result.completed_sellers.length, 2);
    assert.equal(resumeBody.result.pending_sellers.length, 0);

    // Audit log IDENTIFIER_EXPIRED_MANUAL must NOT be duplicated on resume!
    const manualCount: any = raw
      .prepare("SELECT COUNT(*) AS c FROM risk_decision_logs WHERE event_type = 'IDENTIFIER_EXPIRED_MANUAL'")
      .get();
    assert.equal(Number(manualCount.c), 1, 'Resume must NEVER duplicate IDENTIFIER_EXPIRED_MANUAL');

    // Both linked shops now SAFE
    const tiers = raw.prepare('SELECT seller_id, risk_tier FROM shop_risk_assessments ORDER BY seller_id').all() as any[];
    assert.deepEqual(
      tiers.map((t) => t.risk_tier),
      ['SAFE', 'SAFE']
    );
  });

  // ==================== T4: Multi-Shop Partial Failure -> PARTIAL_FAILED + Queue Consumer Resume ====================
  await test('T4 (P1): 1 of 3 linked shops fails assessShopRisk -> PARTIAL_FAILED tracked via GET API and resumed via Queue consumer', async () => {
    let failShop2 = true;
    const queuedMessages: any[] = [];
    const mockQueue = {
      async send(msg: any) {
        queuedMessages.push(msg);
      },
    };
    const { db, raw } = createIsolatedD1({
      failOnSql: (sql, bound) => {
        if (failShop2 && sql.includes('INSERT INTO shop_risk_assessments') && bound.includes('sel_part_2')) {
          return 'Simulated write failure on sel_part_2';
        }
        return null;
      },
    });
    await seedScamReportAndShops(db, raw, {
      reportId: 'sir_partial_1',
      idHash: 'hash_partial_1',
      shopIds: ['sel_part_1', 'sel_part_2', 'sel_part_3'],
    });

    const res = await expireScamIdentifierReport({
      db,
      env: { DB: db, SCAM_SYNC_QUEUE: mockQueue as any },
      reportId: 'sir_partial_1',
      reason: 'Expire with 1 failing shop',
      actorId: 'adm_1',
      actorName: 'Super Admin',
    });

    assert.equal(res.recompute_status, 'PARTIAL_FAILED');
    assert.equal(res.completed_sellers.length, 2);
    assert.deepEqual(res.pending_sellers, ['sel_part_2']);
    assert.equal(res.failed_sellers.length, 1);
    assert.equal(res.failed_sellers[0].seller_id, 'sel_part_2');
    assert.equal(res.queue_dispatched, true);

    // Inspect pending/partial-failed jobs via GET /api/admin/scam-risk/expire-identifier
    const jobsRes = await getExpireJobs(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier?status=PARTIAL_FAILED', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(jobsRes.status, 200);
    const jobsJson: any = await jobsRes.json();
    assert.equal(jobsJson.jobs.length, 1);
    assert.equal(jobsJson.jobs[0].recompute_status, 'PARTIAL_FAILED');
    assert.deepEqual(jobsJson.jobs[0].pending_sellers, ['sel_part_2']);

    // Clear fault and execute Queue consumer batch for RESUME_EXPIRE_RECOMPUTE
    failShop2 = false;
    let acked = false;
    let retried = false;
    const batchOut = await processScamRiskQueueBatch(
      {
        messages: [
          {
            id: 'msg_1',
            timestamp: new Date(),
            attempts: 1,
            body: queuedMessages[0],
            ack: () => {
              acked = true;
            },
            retry: () => {
              retried = true;
            },
          } as any,
        ],
      },
      { DB: db, SCAM_SYNC_QUEUE: mockQueue as any }
    );
    assert.equal(acked, true, 'Queue message must ack once recompute completes');
    assert.equal(retried, false);
    assert.equal(batchOut.processed, 1, 'Queue resume must recompute ONLY the 1 unfinished shop (sel_part_2)');

    const afterJobsRes = await getExpireJobs(
      makeCtx(
        new Request(`https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier?job_id=${res.recompute_job_id}`, {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    const afterJobsJson: any = await afterJobsRes.json();
    assert.equal(afterJobsJson.jobs[0].recompute_status, 'COMPLETED');
    assert.equal(afterJobsJson.jobs[0].completed_sellers.length, 3);
    assert.equal(afterJobsJson.jobs[0].pending_sellers.length, 0);

    const manualCount: any = raw
      .prepare("SELECT COUNT(*) AS c FROM risk_decision_logs WHERE event_type = 'IDENTIFIER_EXPIRED_MANUAL'")
      .get();
    assert.equal(Number(manualCount.c), 1, 'Queue resume must NEVER duplicate IDENTIFIER_EXPIRED_MANUAL');
  });

  // ==================== T5: Koda §2 HTTP 403 RBAC Check ====================
  await test('T5 (Koda §2): Authenticated caller without SCAM_RISK_MANAGE gets HTTP 403 (unauth gets 401)', async () => {
    const { db, raw } = createIsolatedD1();
    const limitedKey = 'wcg_news_limited_key_0000000000000000000000';
    const limitedHash = await computeSha256(limitedKey);
    raw
      .prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active)
         VALUES ('ak_news_only', 'News Only Key', ?, 'wcg_news_••••0000', 'NEWS_FULL', 1)`
      )
      .run(limitedHash);

    // 1. Unauthenticated -> 401
    const unauthRes = await postExpireIdentifier(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ report_id: 'sir_1', reason: 'Unauth test' }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(unauthRes.status, 401, 'Missing auth must return 401');

    // 2. Authenticated key lacking SCAM_RISK_MANAGE -> 403
    const forbiddenPost = await postExpireIdentifier(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': limitedKey },
          body: JSON.stringify({ report_id: 'sir_1', reason: 'Forbidden role test' }),
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(forbiddenPost.status, 403, 'Authenticated key lacking SCAM_RISK_MANAGE must return 403 on POST');

    const forbiddenGet = await getExpireJobs(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/scam-risk/expire-identifier', {
          headers: { 'X-Api-Key': limitedKey },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(forbiddenGet.status, 403, 'Authenticated key lacking SCAM_RISK_MANAGE must return 403 on GET');
  });

  // ==================== T6 & T7: Unified Order Statuses + Legacy API Contract + Specific Payment Filter ====================
  await test('T6 & T7 (P1): Unified order statuses (DELIVERED/FAILED/UNKNOWN/manual delivery) consistent across API, /api/sync, KPI & stats + legacy fields preserved', async () => {
    const { db, raw } = createIsolatedD1();

    raw.exec(`
      INSERT INTO members (id, username, email, display_name, role) VALUES ('usr_b1', 'buyer1', 'buyer1@example.com', 'Buyer One', 'USER');
      INSERT INTO sellers (id, member_id, shop_name, shop_slug, status) VALUES ('sel_1', 'usr_b1', 'Shop One', 'shop-one', 'ACTIVE');
      INSERT INTO seller_products (id, seller_id, name, product_type, fulfillment_mode, delivery_type) VALUES
        ('sp_auto', 'sel_1', 'Auto Code Pack', 'digital', 'AUTO_VAULT', 'AUTO_VAULT'),
        ('sp_manual', 'sel_1', 'Manual Topup Pack', 'digital', 'MANUAL', 'MANUAL'),
        ('sp_phys', 'sel_1', 'Gaming Mouse', 'physical', 'PHYSICAL', 'PHYSICAL');

      -- Platform orders across all states
      INSERT INTO orders (id, order_code, member_id, buyer_email, customer_name, product_id, product_title, product_type, subtotal_amount, discount_amount, total_amount, payment_method, payment_status, shipping_status, shipping_carrier, tracking_code, shipping_address, status, created_at) VALUES
        ('ord_pending', 'ORD-PEND', 'usr_b1', 'buyer1@example.com', 'Buyer One', 'p1', 'Pack Pending', 'digital', 10000, 0, 10000, 'vietqr', 'PENDING_PAYMENT', 'NONE', '', '', '', 'PENDING', '2026-12-05T10:00:00.000Z'),
        ('ord_ship', 'ORD-SHIP', 'usr_b1', 'buyer1@example.com', 'Buyer One', 'p2', 'Keyboard', 'physical', 500000, 20000, 480000, 'wallet', 'PAID', 'SHIPPING', 'GHTK', 'TRK-001', '123 Le Loi', 'SHIPPING', '2026-12-05T10:01:00.000Z'),
        ('ord_deliv', 'ORD-DELIV', 'usr_b1', 'buyer1@example.com', 'Buyer One', 'p3', 'Headset', 'physical', 300000, 0, 300000, 'vietqr', 'PAID', 'DELIVERED', 'GHN', 'TRK-002', '456 Nguyen Hue', 'DELIVERED', '2026-12-05T10:02:00.000Z'),
        ('ord_ref', 'ORD-REF', 'usr_b1', 'buyer1@example.com', 'Buyer One', 'p4', 'Refunded Pack', 'digital', 50000, 0, 50000, 'wallet', 'REFUNDED', 'NONE', '', '', '', 'REFUNDED', '2026-12-05T10:03:00.000Z'),
        ('ord_fail', 'ORD-FAIL', 'usr_b1', 'buyer1@example.com', 'Buyer One', 'p5', 'Failed Pack', 'digital', 60000, 0, 60000, 'vietqr', 'FAILED', 'NONE', '', '', '', 'FAILED', '2026-12-05T10:04:00.000Z'),
        ('ord_unk', 'ORD-UNK', 'usr_b1', 'buyer1@example.com', 'Buyer One', 'p6', 'Unknown Pack', 'digital', 70000, 0, 70000, 'wallet', 'WEIRD_PAY', 'NONE', '', '', '', 'MYSTERY_STATE', '2026-12-05T10:05:00.000Z');

      -- Seller orders across all states including PAID waiting manual delivery, DELIVERED, FAILED, UNKNOWN, momo_direct, qr_sepay, core
      INSERT INTO seller_orders (id, order_code, buyer_member_id, buyer_email, seller_id, product_id, product_name, product_type, pending_manual_code, delivered_code, price_core, status, payment_method, payment_channel, tracking_code, shipping_carrier, shipping_address, created_at) VALUES
        ('sord_auto_ok', 'SO-AUTO', 'usr_b1', 'buyer1@example.com', 'sel_1', 'sp_auto', 'Auto Code Pack', 'digital', 0, 'CODE-XYZ-1', 120000, 'PAID', 'CORE', 'CORE', '', '', '', '2026-12-05T10:06:00.000Z'),
        ('sord_manual_wait', 'SO-MAN', 'usr_b1', 'buyer1@example.com', 'sel_1', 'sp_manual', 'Manual Topup Pack', 'digital', 1, NULL, 90000, 'PAID', 'MOMO_DIRECT', 'DIRECT_MOMO', '', '', '', '2026-12-05T10:07:00.000Z'),
        ('sord_deliv', 'SO-DELIV', 'usr_b1', 'buyer1@example.com', 'sel_1', 'sp_phys', 'Gaming Mouse', 'physical', 0, NULL, 250000, 'DELIVERED', 'QR_SEPAY', 'DIRECT_SEPAY', 'TRK-S1', 'Viettel Post', '789 Tran Hung Dao', '2026-12-05T10:08:00.000Z'),
        ('sord_fail', 'SO-FAIL', 'usr_b1', 'buyer1@example.com', 'sel_1', 'sp_auto', 'Auto Fail', 'digital', 0, NULL, 40000, 'FAILED', 'MOMO_DIRECT', 'DIRECT_MOMO', '', '', '', '2026-12-05T10:09:00.000Z'),
        ('sord_unk', 'SO-UNK', 'usr_b1', 'buyer1@example.com', 'sel_1', 'sp_auto', 'Auto Unknown', 'digital', 0, NULL, 80000, 'BIZARRE_STATUS', 'CORE', 'CORE', '', '', '', '2026-12-05T10:10:00.000Z');
    `);

    const expectedRevenue = 300000 + 120000 + 250000; // ONLY ord_deliv + sord_auto_ok + sord_deliv = 670,000!

    // 1. GET /api/admin/orders
    const ordersRes = await getAdminOrders(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/orders?page=1&limit=50', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    assert.equal(ordersRes.status, 200);
    const ordersJson: any = await ordersRes.json();
    assert.equal(ordersJson.total, 11);
    assert.equal(ordersJson.summary.totalRevenue, expectedRevenue, 'Revenue must include ONLY COMPLETED & DELIVERED (exclude FAILED, UNKNOWN, manual PROCESSING)');

    const byId = new Map<string, any>(ordersJson.orders.map((o: any) => [o.id, o]));
    assert.equal(byId.get('ord_deliv').status, 'DELIVERED');
    assert.equal(byId.get('ord_fail').status, 'FAILED');
    assert.equal(byId.get('ord_unk').status, 'UNKNOWN');
    assert.equal(byId.get('sord_auto_ok').status, 'COMPLETED');
    assert.equal(byId.get('sord_manual_wait').status, 'PROCESSING', 'Paid manual-delivery seller order MUST be PROCESSING, not COMPLETED');
    assert.equal(byId.get('sord_manual_wait').paymentStatus, 'PAID');
    assert.equal(byId.get('sord_manual_wait').pendingManualCode, true);
    assert.equal(byId.get('sord_deliv').status, 'DELIVERED', 'Seller DELIVERED status must NOT be overwritten to COMPLETED');
    assert.equal(byId.get('sord_deliv').shippingStatus, 'DELIVERED');
    assert.equal(byId.get('sord_deliv').shippingCarrier, 'Viettel Post');
    assert.equal(byId.get('sord_fail').status, 'FAILED', 'Seller FAILED must NOT become COMPLETED or CANCELLED');
    assert.equal(byId.get('sord_unk').status, 'UNKNOWN', 'Unknown seller status MUST map to UNKNOWN, never COMPLETED');

    // Verify legacy public fields on GET /api/admin/orders
    const legacyOrd = byId.get('ord_ship');
    assert.equal(legacyOrd.totalAmount, 480000);
    assert.equal(legacyOrd.subtotalAmount, 500000);
    assert.equal(legacyOrd.discountAmount, 20000);
    assert.equal(legacyOrd.paymentStatus, 'PAID');
    assert.equal(legacyOrd.shippingStatus, 'SHIPPING');
    assert.equal(legacyOrd.shippingCarrier, 'GHTK');
    assert.equal(legacyOrd.productType, 'physical');
    assert.equal(legacyOrd.paymentMethod, 'wallet');
    assert.equal(byId.get('sord_manual_wait').paymentMethod, 'momo_direct');
    assert.equal(byId.get('sord_deliv').paymentMethod, 'qr_sepay');
    assert.equal(byId.get('sord_auto_ok').paymentMethod, 'core');

    // Verify exact specific paymentMethod filtering (does NOT collapse != VIETQR into one bucket!)
    const momoRes = await getAdminOrders(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/orders?paymentMethod=momo_direct', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    const momoJson: any = await momoRes.json();
    assert.deepEqual(
      momoJson.orders.map((o: any) => o.id).sort(),
      ['sord_fail', 'sord_manual_wait'],
      'paymentMethod=momo_direct must return ONLY momo_direct orders'
    );

    const groupQrRes = await getAdminOrders(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/orders?paymentGroup=VIETQR', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    const groupQrJson: any = await groupQrRes.json();
    assert.equal(groupQrJson.total, 6, 'paymentGroup=VIETQR should return all vietqr + qr_sepay + momo_direct orders');

    // 2. Parity with /api/sync
    const syncRes = await getSync(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/sync?t=99', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    const syncJson: any = await syncRes.json();
    const syncById = new Map<string, any>(syncJson.orders.map((o: any) => [o.id, o]));
    for (const [id, ord] of byId.entries()) {
      assert.equal(syncById.get(id)?.status, ord.status, `/api/sync status mismatch for ${id}`);
      assert.equal(syncById.get(id)?.paymentMethod, ord.paymentMethod, `/api/sync paymentMethod mismatch for ${id}`);
    }

    // 3. Parity with /api/admin/dashboard/stats & aggregateOrderKpis
    const statsRes = await getDashboardStats(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/dashboard/stats', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
      )
    );
    const statsJson: any = await statsRes.json();
    assert.equal(statsJson.stats.orders.totalRevenue, expectedRevenue, 'Dashboard stats revenue must match /api/admin/orders summary');
    assert.equal(statsJson.stats.orders.failed, 2);
    assert.equal(statsJson.stats.orders.unknown, 2);
    assert.equal(statsJson.meta.depositsSource, 'wallet_transactions(DEPOSIT+DEPOSIT_REVERSAL/COMPLETED)');

    const directKpi = aggregateOrderKpis(
      raw.prepare('SELECT * FROM orders').all() as any[],
      raw
        .prepare(
          'SELECT so.*, sp.fulfillment_mode, sp.delivery_type FROM seller_orders so LEFT JOIN seller_products sp ON sp.id = so.product_id'
        )
        .all() as any[]
    );
    assert.equal(directKpi.totalRevenue, expectedRevenue);
  });

  // ==================== T8: D1 SQL Pagination (>500/source, tied timestamps, invariant KPI, minimal projection) ====================
  await test('T8 (P2): D1 SQL pagination over 520 platform + 520 seller orders (1,040 total) with tied timestamps -> 0 dup/missing, <=25 rows to Worker, invariant KPIs, on-demand detail', async () => {
    const tracker = { count: 0, queries: [] as Array<{ sql: string; rowCount: number }> };
    const { db, raw } = createIsolatedD1({ trackSelectRows: tracker });

    const heavyBlob = JSON.stringify(Array.from({ length: 20 }, (_, i) => `HEAVY_CODE_${i}_${'X'.repeat(40)}`));
    const insOrd = raw.prepare(
      `INSERT INTO orders (id, order_code, member_id, buyer_email, product_id, product_title, product_type, total_amount, payment_method, status, delivered_codes, created_at)
       VALUES (?, ?, 'usr_p', 'p@example.com', 'prod_1', 'Platform Pack', ?, ?, 'wallet', ?, ?, ?)`
    );
    const insSeller = raw.prepare(
      `INSERT INTO seller_orders (id, order_code, buyer_member_id, buyer_email, seller_id, product_id, product_name, product_type, delivered_code, price_core, status, payment_method, payment_channel, created_at)
       VALUES (?, ?, 'usr_s', 's@example.com', 'sel_1', 'sprod_1', 'Seller Pack', ?, ?, ?, ?, 'CORE', 'CORE', ?)`
    );

    raw.exec('BEGIN IMMEDIATE');
    for (let i = 0; i < 520; i++) {
      // Intentionally create groups of 10 rows sharing identical timestamps to verify deterministic tie-break
      const bucketMin = String(Math.floor(i / 10) % 60).padStart(2, '0');
      const bucketHour = String(Math.floor(i / 600) % 24).padStart(2, '0');
      const ts = `2026-12-05T${bucketHour}:${bucketMin}:00.000Z`;
      const id = `ord_${String(i).padStart(4, '0')}`;
      const isPhys = i % 5 === 0 ? 'physical' : 'digital';
      const st = i % 10 === 0 ? 'SHIPPING' : 'COMPLETED';
      insOrd.run(id, `ORD-${i}`, isPhys, 1000, st, heavyBlob, ts);
    }
    for (let i = 0; i < 520; i++) {
      const bucketMin = String(Math.floor(i / 10) % 60).padStart(2, '0');
      const bucketHour = String(Math.floor(i / 600) % 24).padStart(2, '0');
      const ts = `2026-12-05T${bucketHour}:${bucketMin}:00.000Z`;
      const id = `sord_${String(i).padStart(4, '0')}`;
      const isPhys = i % 4 === 0 ? 'physical' : 'digital';
      const st = i % 8 === 0 ? 'DELIVERED' : 'PAID';
      insSeller.run(id, `SO-${i}`, isPhys, `SCODE_${i}`, 2000, st, ts);
    }
    // Insert 1 duplicate ID in seller_orders that collides with orders('ord_0001') — must deduplicate in SQL!
    insSeller.run('ord_0001', 'SO-DUP', 'digital', 'DUP_CODE', 999999, 'PAID', '2026-12-05T00:00:00.000Z');
    raw.exec('COMMIT');

    const seenIds = new Set<string>();
    let firstPageSummary: any = null;
    const totalExpected = 1040; // 520 + 520 (duplicate ord_0001 excluded!)
    const totalPages = Math.ceil(totalExpected / 25); // 42

    for (let p = 1; p <= totalPages; p++) {
      tracker.queries = [];
      const res = await getAdminOrders(
        makeCtx(
          new Request(`https://admin-universal-mall.pages.dev/api/admin/orders?page=${p}&limit=25`, {
            headers: { 'X-Admin-Key': MASTER_KEY },
          }),
          { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET }
        )
      );
      assert.equal(res.status, 200);
      const json: any = await res.json();
      assert.equal(json.total, totalExpected);
      assert.equal(json.totalPages, totalPages);
      assert.equal(json.paginationMeta.engine, 'D1_SQL_CTE');
      assert.ok(json.orders.length <= 25, `Worker must receive <= 25 rows on page ${p}, got ${json.orders.length}`);

      // Verify Worker page query returned <= 25 rows (NOT 1,040!)
      const dataQueries = tracker.queries.filter((q) => q.sql.includes('WITH unified_orders'));
      assert.ok(dataQueries.every((q) => q.rowCount <= 25), `D1 page query returned too many rows: ${JSON.stringify(dataQueries)}`);

      // KPI summary must stay 100% invariant across EVERY page flip
      if (!firstPageSummary) {
        firstPageSummary = json.summary;
      } else {
        assert.deepEqual(json.summary, firstPageSummary, `KPI summary changed on page ${p}!`);
      }

      for (const ord of json.orders) {
        assert.ok(!seenIds.has(ord.id), `Duplicate order id ${ord.id} across pages!`);
        seenIds.add(ord.id);
        // List endpoint must NOT drag heavy delivered_codes blobs into Worker
        assert.deepEqual(ord.deliveredCodes, []);
        assert.equal(ord.hasDeliveredCodes, true);
      }
    }
    assert.equal(seenIds.size, totalExpected, `Expected all ${totalExpected} unique orders across 42 pages, got ${seenIds.size}`);

    // On-demand detail endpoint works for BOTH platform orders and seller_orders
    const detPlat = await getAdminOrderDetail(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/orders/ord_0001', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET },
        { id: 'ord_0001' }
      )
    );
    assert.equal(detPlat.status, 200);
    const detPlatJson: any = await detPlat.json();
    assert.equal(detPlatJson.order.deliveredCodeStrings.length, 20);

    const detSeller = await getAdminOrderDetail(
      makeCtx(
        new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_0001', {
          headers: { 'X-Admin-Key': MASTER_KEY },
        }),
        { DB: db, ADMIN_API_KEY: MASTER_KEY, JWT_SECRET },
        { id: 'sord_0001' }
      )
    );
    assert.equal(detSeller.status, 200);
    const detSellerJson: any = await detSeller.json();
    assert.deepEqual(detSellerJson.order.deliveredCodeStrings, ['SCODE_1']);
  });

  // ==================== T9: OrdersRequestGuard Out-of-Order & Mode-Exit Race ====================
  await test('T9 (P2): OrdersRequestGuard aborts & discards slow older page response and post-mode-exit late response/error', () => {
    const guard = new OrdersRequestGuard();
    guard.setMode(true);

    // 1. Page 1 starts (slow), then Page 2 starts (fast)
    const t1 = guard.beginRequest();
    assert.equal(guard.isLatestActive(t1), true);
    const t2 = guard.beginRequest();
    assert.equal(t1.signal.aborted, true, 'Starting Page 2 must abort Page 1 AbortSignal');
    assert.equal(guard.isLatestActive(t1), false, 'Slow Page 1 response arriving after Page 2 must be discarded');
    assert.equal(guard.isLatestActive(t2), true, 'Latest Page 2 response must be accepted');

    // 2. Page 3 starts, then user exits Server Pagination mode before Page 3 returns
    const t3 = guard.beginRequest();
    assert.equal(guard.isLatestActive(t3), true);
    guard.setMode(false);
    assert.equal(t3.signal.aborted, true, 'Exiting server mode must abort in-flight Page 3');
    assert.equal(guard.isLatestActive(t3), false, 'Late Page 3 response/error after exiting server mode must be discarded');
  });

  // ==================== T10: Koda §1a, §6, §9 Parity Checks ====================
  await test('T10 (Koda §1a/§6/§9): CodeInventory normal snapshot label, 0029 retention comment, ORDERS_FULL in operational scopes & Scope Catalog', () => {
    const invSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/CodeInventoryModule.tsx'), 'utf8');
    const adminCoreEn = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/packs/admin-core-en.json'), 'utf8'));
    const adminCoreVi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/packs/admin-core-vi.json'), 'utf8'));
    assert.ok(
      invSrc.includes("t('admCommExt.invSnapshotBadge')") &&
        String(adminCoreEn?.admCommExt?.invSnapshotBadge || '').includes('Snapshot (/api/sync)') &&
        String(adminCoreVi?.admCommExt?.invSnapshotBadge || '').includes('/api/sync'),
      'CodeInventory normal state must display Snapshot badge via 6-lang i18n pack'
    );

    const d1Src = fs.readFileSync(path.join(REPO_ROOT, 'functions/services/d1_service.ts'), 'utf8');
    assert.ok(d1Src.includes('Koda §6 retention note'), 'd1_service.ts must document Migration 0029 retention reason');

    const missionSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions/services/mission_service.ts'), 'utf8');
    const opsBlock = missionSrc.slice(missionSrc.indexOf('ADMIN_DEFAULT_OPERATIONAL_SCOPES'), missionSrc.indexOf(']);', missionSrc.indexOf('ADMIN_DEFAULT_OPERATIONAL_SCOPES')));
    assert.ok(opsBlock.includes("'ORDERS_FULL'"), 'ADMIN_DEFAULT_OPERATIONAL_SCOPES must explicitly list ORDERS_FULL');

    const apiKeysSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(apiKeysSrc.includes("id: 'ORDERS_FULL'") && apiKeysSrc.includes('scopeCatalogQuery'), 'ApiKeysModule Scope Catalog must include ORDERS_FULL and search filter');
  });

  console.log(`\n📊 Summary (test_hau_kiem_66dfb63): ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
