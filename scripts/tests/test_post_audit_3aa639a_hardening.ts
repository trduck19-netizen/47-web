/**
 * Post-Audit 3aa639a Comprehensive Hardening Verification Suite (T1–T9)
 *
 * Covers ALL code/security/financial/data-sync fixes from post-audit review on build 3aa639a:
 *  T1: Admin Escape Audit (100% of src/admin/** fixed inset-0 overlays + AdminTopbar 3 dropdowns + ApiKeysModule 5 modals)
 *  T2: Pay-Core Orphan SOLD Code & Stale Attempt Reaper (DEBITED refund 1x idempotent, CANCELLED->IN_STOCK, PENDING_PAYMENT->RESERVED, PAID untouched)
 *  T3: POST /api/cron/billing-sweep multi-phase failure propagation (HTTP 500 + failed_phases) & GitHub workflow JSON/redaction check
 *  T4: Sponsored Rate Limiting (429 RATE_LIMITED + Retry-After), Tight Origin CORS (foreign origin blocked on auth routes), & gemini_configured
 *  T5: Scam-Shield Fail-Closed, Forfeit Retry + needs_manual_forfeit flag, & Live Defense-in-Depth hiding of HIGH/BLOCKED risk
 *  T6: Atomic Single-db.batch() Financial Invariants (MEMBER_CORE & SELLER_REVENUE zero drift on ledger failure; outbid refund-before-status + PARTIAL_RETRY)
 *  T7: Unified Slot Occupancy (Fixed 7d + Daily Auction + Admin Grant <= max_slots & per-advertiser cap) + Missed-Day Past-Date Refund-Only Sweep
 *  T8: End-to-End ROAS Attribution Lifecycle (PENDING_PAYMENT -> PAID 1x idempotent -> REFUNDED reversal; EXTERNAL_PARTNER never attributed)
 *  T9: GET /api/stats live D1 SSOT parity (reads wcg_admin_games_v5 & wcg_admin_free_codes_v5; zero hardcoded 469/6111)
 *
 * Run: npm run test:post-audit-3aa639a
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  adminGrantFreeSlot,
  creditOrderSponsoredAttribution,
  forfeitSellerSponsoredCampaigns,
  getActiveSponsoredSlots,
  getSponsoredGlobalConfig,
  getVietnamDateStr,
  placeOrRaiseAuctionBid,
  purchaseFixedSponsoredSlot,
  recordPendingOrderAttribution,
  resetSponsoredHardeningCachesForTests,
  reverseOrderSponsoredAttribution,
  runSponsoredContentModeration,
  saveSponsoredGlobalConfig,
  settleDailyAuctions,
} from '../../functions/services/sponsored_slots_service';
import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import { handleSponsoredRequest } from '../../functions/api/sponsored/_router';
import { handleAdminSponsoredRequest } from '../../functions/api/admin/sponsored/[[path]]';
import { onRequestPost as cronBillingSweepPost } from '../../functions/api/cron/billing-sweep';
import { onRequestGet as publicStatsGet } from '../../functions/api/stats';
import { setSettingD1 } from '../../functions/services/d1_service';
import { createSignedToken } from '../../functions/services/auth_service';

const REPO_ROOT = path.resolve(process.cwd());
const MIGRATION_0077_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'functions', 'migrations', '0077_sponsored_slots_and_auctions_v1.sql'),
  'utf8'
);
const MIGRATION_0078_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'functions', 'migrations', '0078_sponsored_hardening_and_reaper_v1.sql'),
  'utf8'
);

function createMockD1(sqlite: DatabaseSync) {
  const makeStmt = (sql: string) => {
    const bound: any[] = [];
    const stmtApi: any = {
      _sql: sql,
      _bound: bound,
      bind(...args: any[]) {
        bound.push(...args);
        return stmtApi;
      },
      async first<T = any>(): Promise<T | null> {
        const row = sqlite.prepare(sql).get(...bound);
        return (row as T) ?? null;
      },
      async all<T = any>(): Promise<{ results: T[] }> {
        const rows = sqlite.prepare(sql).all(...bound);
        return { results: rows as T[] };
      },
      async run() {
        const info = sqlite.prepare(sql).run(...bound);
        return { success: true, meta: { changes: Number(info.changes || 0) } };
      },
    };
    return stmtApi;
  };
  return {
    prepare: makeStmt,
    async batch(stmts: any[]) {
      const results = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of stmts) {
          results.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  } as unknown as D1Database;
}

function bootstrapDb(): { sqlite: DatabaseSync; db: D1Database } {
  resetSponsoredHardeningCachesForTests();
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT,
      display_name TEXT,
      email TEXT,
      role TEXT DEFAULT 'USER',
      status TEXT DEFAULT 'ACTIVE',
      session_token TEXT,
      balance INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      member_email TEXT NOT NULL,
      order_id TEXT,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      balance_before INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      avatar_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      fraud_banned INTEGER NOT NULL DEFAULT 0,
      reputation_score INTEGER NOT NULL DEFAULT 75,
      pending_balance_core REAL NOT NULL DEFAULT 0,
      available_balance_core REAL NOT NULL DEFAULT 0,
      withdrawn_balance_core REAL NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE seller_ledger (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      order_id TEXT,
      type TEXT NOT NULL,
      amount_core REAL NOT NULL,
      balance_held_after REAL NOT NULL DEFAULT 0,
      balance_available_after REAL NOT NULL DEFAULT 0,
      balance_withdrawn_after REAL NOT NULL DEFAULT 0,
      actor TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      price_core INTEGER NOT NULL DEFAULT 100000,
      original_price_core INTEGER NOT NULL DEFAULT 120000,
      stock_quantity INTEGER NOT NULL DEFAULT 10,
      product_type TEXT NOT NULL DEFAULT 'digital',
      status TEXT NOT NULL DEFAULT 'APPROVED',
      industry_id TEXT NOT NULL DEFAULT 'digital_accounts',
      cover_url TEXT DEFAULT '/logo.webp',
      is_paused INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT NOT NULL,
      parent_order_id TEXT,
      seller_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
      payment_method TEXT DEFAULT 'CORE',
      delivered_code TEXT,
      price_core REAL NOT NULL DEFAULT 0,
      seller_receive_core REAL NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_code TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
      total_core REAL NOT NULL DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_core_payment_attempts (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      idempotency_key TEXT,
      amount_core INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'LOCKED',
      lease_expires_at TEXT,
      last_error TEXT,
      debited_at TEXT,
      fulfilled_at TEXT,
      settled_at TEXT,
      compensated_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_codes (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      code_encrypted TEXT NOT NULL DEFAULT 'enc',
      status TEXT NOT NULL DEFAULT 'IN_STOCK',
      order_id TEXT,
      sold_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      deleted_at TEXT
    );
    CREATE TABLE shop_risk_assessments (
      seller_id TEXT PRIMARY KEY,
      risk_tier TEXT NOT NULL DEFAULT 'SAFE',
      risk_score INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE scam_reports (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'PUBLISHED',
      title TEXT,
      description TEXT,
      scammer_phone TEXT,
      scammer_bank_account TEXT,
      scammer_domain TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE scam_report_identifiers (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL,
      identifier_type TEXT NOT NULL,
      identifier_normalized TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PUBLISHED'
    );
    CREATE TABLE admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      action TEXT,
      target_id TEXT,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'PENDING',
      amount_core INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_daily_billing_subscriptions (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      name TEXT,
      api_key_hash TEXT,
      scope TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      last_used_at TEXT
    );
  `);
  sqlite.exec(MIGRATION_0077_SQL);
  sqlite.exec(MIGRATION_0078_SQL);
  return { sqlite, db: createMockD1(sqlite) };
}

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ ${name}`);
}

async function main() {
  console.log('\n=== Post-Audit 3aa639a Comprehensive Hardening Suite (T1–T9) ===\n');

  await runTest('T1: 100% Admin fixed inset-0 overlays + AdminTopbar 3 dropdowns + ApiKeysModule 5 modals use useModalEscape', () => {
    const adminDir = path.join(REPO_ROOT, 'src', 'admin');
    const files = collectTsxFiles(adminDir);
    const missing: string[] = [];
    let overlayFileCount = 0;
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('fixed inset-0')) {
        overlayFileCount += 1;
        if (!content.includes('useModalEscape') && !content.includes('<dialog')) {
          missing.push(path.relative(REPO_ROOT, file));
        }
      }
    }
    assert.ok(overlayFileCount >= 25, `Expected >=25 Admin overlay files, found ${overlayFileCount}`);
    assert.deepEqual(missing, [], `Admin overlay files missing Escape hook: ${missing.join(', ')}`);

    const topbarSrc = fs.readFileSync(path.join(adminDir, 'components', 'AdminTopbar.tsx'), 'utf8');
    assert.ok(topbarSrc.includes('useModalEscape(isNotificationOpen'), 'AdminTopbar notifications missing Escape');
    assert.ok(topbarSrc.includes('useModalEscape(isUserMenuOpen'), 'AdminTopbar user menu missing Escape');
    assert.ok(topbarSrc.includes('useModalEscape(isQuickActionOpen'), 'AdminTopbar quick action missing Escape');

    const apiKeysSrc = fs.readFileSync(path.join(adminDir, 'modules', 'ApiKeysModule.tsx'), 'utf8');
    const apiEscapeCount = (apiKeysSrc.match(/useModalEscape\(/g) || []).length;
    assert.ok(apiEscapeCount >= 5, `ApiKeysModule expected >= 5 useModalEscape calls, got ${apiEscapeCount}`);
  });

  await runTest('T2: Pay-Core Reaper recovers orphan SOLD codes & stale DEBITED attempt idempotently without touching PAID orders', async () => {
    const { sqlite, db } = bootstrapDb();
    const pastIso = new Date(Date.now() - 30 * 60 * 1000).toISOString();

    sqlite.prepare("INSERT INTO members (id, email, balance) VALUES ('mb_reap', 'buyer@example.com', 50000)").run();
    sqlite.prepare("INSERT INTO sellers (id, owner_member_id, name, slug) VALUES ('sel_r', 'mb_reap', 'Shop R', 'shop-r')").run();
    sqlite.prepare("INSERT INTO seller_products (id, seller_id, name) VALUES ('prod_r', 'sel_r', 'Prod R')").run();

    // 1. Stale DEBITED attempt (never fulfilled) -> must refund 100,000 Core ONCE
    sqlite.prepare("INSERT INTO seller_parent_orders (id, parent_code, buyer_member_id, status, total_core) VALUES ('par_stale', 'PAR-1', 'mb_reap', 'PENDING_PAYMENT', 100000)").run();
    sqlite.prepare(
      `INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, lease_expires_at, debited_at, created_at)
       VALUES ('att_debited_1', 'par_stale', 'mb_reap', 100000, 'DEBITED', ?, ?, ?)`
    ).run(pastIso, pastIso, pastIso);

    // 2. Orphan SOLD codes: CANCELLED -> IN_STOCK, PENDING_PAYMENT -> RESERVED, PAID -> UNTOUCHED
    sqlite.prepare("INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, status, delivered_code) VALUES ('ord_cancel', 'ORD-C', 'sel_r', 'mb_reap', 'prod_r', 'CANCELLED', NULL)").run();
    sqlite.prepare("INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, status, delivered_code) VALUES ('ord_pend', 'ORD-P', 'sel_r', 'mb_reap', 'prod_r', 'PENDING_PAYMENT', NULL)").run();
    sqlite.prepare("INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, status, delivered_code) VALUES ('ord_paid', 'ORD-OK', 'sel_r', 'mb_reap', 'prod_r', 'PAID', 'CODE-PAID-123')").run();

    sqlite.prepare("INSERT INTO seller_codes (id, seller_id, product_id, status, order_id, sold_at, updated_at) VALUES ('code_c', 'sel_r', 'prod_r', 'SOLD', 'ord_cancel', ?, ?)").run(pastIso, pastIso);
    sqlite.prepare("INSERT INTO seller_codes (id, seller_id, product_id, status, order_id, sold_at, updated_at) VALUES ('code_p', 'sel_r', 'prod_r', 'SOLD', 'ord_pend', ?, ?)").run(pastIso, pastIso);
    sqlite.prepare("INSERT INTO seller_codes (id, seller_id, product_id, status, order_id, sold_at, updated_at) VALUES ('code_paid', 'sel_r', 'prod_r', 'SOLD', 'ord_paid', ?, ?)").run(pastIso, pastIso);

    const run1 = await reapOrphanPayCoreAndSoldCodes(db, { limit: 30, graceMinutes: 5 });
    assert.equal(run1.ok, true);
    assert.equal(run1.compensated_debited, 1);
    assert.equal(run1.reaped_sold_to_instock, 1);
    assert.equal(run1.reaped_sold_to_reserved, 1);

    const buyerBal = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mb_reap'").get() as any).balance;
    assert.equal(buyerBal, 150000);
    const codeC = sqlite.prepare("SELECT status, order_id, sold_at FROM seller_codes WHERE id = 'code_c'").get() as any;
    assert.equal(codeC.status, 'IN_STOCK');
    assert.equal(codeC.order_id, null);
    assert.equal(codeC.sold_at, null);
    const codeP = sqlite.prepare("SELECT status, sold_at FROM seller_codes WHERE id = 'code_p'").get() as any;
    assert.equal(codeP.status, 'RESERVED');
    assert.equal(codeP.sold_at, null);
    const codePaid = sqlite.prepare("SELECT status, order_id FROM seller_codes WHERE id = 'code_paid'").get() as any;
    assert.equal(codePaid.status, 'SOLD');
    assert.equal(codePaid.order_id, 'ord_paid');

    // Audit log recorded
    const auditCnt = (sqlite.prepare("SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'PAY_CORE_ORPHAN_REAPER'").get() as any).cnt;
    assert.ok(auditCnt >= 2, `Expected >=2 reaper audit entries, got ${auditCnt}`);

    // Re-running must be strictly idempotent (zero double refund)
    const run2 = await reapOrphanPayCoreAndSoldCodes(db, { limit: 30, graceMinutes: 5 });
    assert.equal(run2.ok, true);
    assert.equal(run2.compensated_debited, 0);
    assert.equal(run2.total_reaped, 0);
    const buyerBalAfter = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mb_reap'").get() as any).balance;
    assert.equal(buyerBalAfter, 150000);
  });

  await runTest('T3: /api/cron/billing-sweep returns HTTP 500 + failed_phases on sub-phase error & workflow parses JSON safely', async () => {
    const { sqlite, db } = bootstrapDb();
    const secret = 'cron_secret_test_value_1234567890';

    // Healthy run -> HTTP 200
    const okRes = await cronBillingSweepPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}` },
      }),
      env: { DB: db, CRON_SECRET: secret },
    } as any);
    assert.equal(okRes.status, 200);
    const okBody: any = await okRes.json();
    assert.equal(okBody.success, true);
    assert.deepEqual(okBody.failed_phases, []);
    assert.equal(okBody.pay_core_reaper?.ok, true);

    // Force sponsored_sweep failure by dropping sponsored_auction_settlements + breaking sponsored_zones_config schema
    sqlite.exec('DROP TABLE sponsored_zones_config; CREATE TABLE sponsored_zones_config (broken_col TEXT);');
    const failRes = await cronBillingSweepPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}` },
      }),
      env: { DB: db, CRON_SECRET: secret },
    } as any);
    assert.equal(failRes.status, 500);
    const failBody: any = await failRes.json();
    assert.equal(failBody.success, false);
    assert.ok(Array.isArray(failBody.failed_phases) && failBody.failed_phases.includes('sponsored_sweep'));
    assert.equal(failBody.sponsored_sweep?.ok, false);

    // GitHub workflow verification
    const wfSrc = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'billing-sweep-cron.yml'), 'utf8');
    assert.ok(wfSrc.includes('failed_phases'), 'Workflow must inspect failed_phases JSON field');
    assert.ok(wfSrc.includes('CRON_SECRET'), 'Workflow must authenticate with CRON_SECRET');
    assert.ok(wfSrc.includes('REDACTED') || wfSrc.includes('redact'), 'Workflow must redact secret/body details');
  });

  await runTest('T4: Sponsored Rate Limit (429 + Retry-After), Tight CORS on auth routes, & Admin gemini_configured', async () => {
    const { sqlite, db } = bootstrapDb();
    const jwtSecret = 'test_jwt_secret_for_3aa639a_audit_only';
    sqlite.prepare("INSERT INTO members (id, username, email, role, status, balance) VALUES ('m_adm', 'admin1', 'adm@example.com', 'SUPER_ADMIN', 'ACTIVE', 1000000)").run();
    const token = await createSignedToken('m_adm', jwtSecret);
    sqlite.prepare("UPDATE members SET session_token = ? WHERE id = 'm_adm'").run(token);

    // 1. Foreign origin on auth route -> MUST NOT echo evil origin or '*'
    const evilMyRes = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/my', {
          method: 'GET',
          headers: { Origin: 'https://evil.example', Authorization: `Bearer ${token}` },
        }),
        env: { DB: db, JWT_SECRET: jwtSecret },
      },
      ['my']
    );
    assert.equal(evilMyRes.headers.get('Access-Control-Allow-Origin'), null);

    // 2. Allowlisted origin on auth route -> echoed + Vary: Origin
    const okMyRes = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/my', {
          method: 'GET',
          headers: { Origin: 'https://universal-mall-shop.pages.dev', Authorization: `Bearer ${token}` },
        }),
        env: { DB: db, JWT_SECRET: jwtSecret },
      },
      ['my']
    );
    assert.equal(okMyRes.status, 200);
    assert.equal(okMyRes.headers.get('Access-Control-Allow-Origin'), 'https://universal-mall-shop.pages.dev');
    assert.equal(okMyRes.headers.get('Vary'), 'Origin');

    // 3. Public /active allows '*'
    const pubRes = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/active', { method: 'GET' }),
        env: { DB: db, JWT_SECRET: jwtSecret },
      },
      ['active']
    );
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.headers.get('Access-Control-Allow-Origin'), '*');

    // 4. Admin overview returns tight CORS & gemini_configured boolean
    const evilAdm = await handleAdminSponsoredRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/sponsored/overview', {
          method: 'GET',
          headers: { Origin: 'https://evil.example', Authorization: `Bearer ${token}` },
        }),
        env: { DB: db, JWT_SECRET: jwtSecret },
      },
      ['overview']
    );
    assert.equal(evilAdm.headers.get('Access-Control-Allow-Origin'), null);

    const okAdm = await handleAdminSponsoredRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/sponsored/overview', {
          method: 'GET',
          headers: { Origin: 'https://admin-universal-mall.pages.dev', Authorization: `Bearer ${token}` },
        }),
        env: { DB: db, JWT_SECRET: jwtSecret, GEMINI_API_KEY: 'dummy_key_for_flag_check' },
      },
      ['overview']
    );
    assert.equal(okAdm.status, 200);
    assert.equal(okAdm.headers.get('Access-Control-Allow-Origin'), 'https://admin-universal-mall.pages.dev');
    const admJson: any = await okAdm.json();
    assert.equal(admJson.gemini_configured, true);

    // 5. Rate Limit 429 + Retry-After on /vouchers/preview (limit 20 / 60s)
    let got429 = false;
    let retryAfterHeader: string | null = null;
    for (let i = 0; i < 25; i++) {
      const r = await handleSponsoredRequest(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/vouchers/preview', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'CF-Connecting-IP': '203.0.113.77',
              Origin: 'https://universal-mall-shop.pages.dev',
            },
            body: JSON.stringify({ code: 'NONEXISTENT', subtotal_core: 100000 }),
          }),
          env: { DB: db, JWT_SECRET: jwtSecret },
        },
        ['vouchers', 'preview']
      );
      if (r.status === 429) {
        got429 = true;
        retryAfterHeader = r.headers.get('Retry-After');
        const body: any = await r.json();
        assert.equal(body.code, 'RATE_LIMITED');
        break;
      }
    }
    assert.equal(got429, true, 'Expected 429 RATE_LIMITED after exceeding voucher preview limit');
    assert.ok(Number(retryAfterHeader) >= 1, `Expected positive Retry-After header, got ${retryAfterHeader}`);
  });

  await runTest('T5: Scam-Shield fail-closed, Forfeit retry + needs_manual_forfeit, & live hiding of HIGH/BLOCKED risk', async () => {
    const { sqlite, db } = bootstrapDb();
    sqlite.prepare("INSERT INTO members (id, email, balance) VALUES ('m_s5', 's5@example.com', 500000)").run();
    sqlite.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, reputation_score) VALUES ('sel_5', 'm_s5', 'Shop 5', 'shop-5', 85)").run();
    sqlite.prepare("INSERT INTO seller_products (id, seller_id, name, stock_quantity) VALUES ('prod_5', 'sel_5', 'Prod 5', 10)").run();
    sqlite.prepare("INSERT INTO shop_risk_assessments (seller_id, risk_tier, risk_score) VALUES ('sel_5', 'SAFE', 10)").run();

    // Grant active campaign
    const g = await adminGrantFreeSlot({
      db,
      zoneId: 'FLASH_SALE_TOP',
      advertiserType: 'INTERNAL_SHOP',
      sellerId: 'sel_5',
      productId: 'prod_5',
      durationDays: 7,
      actor: 'admin',
      note: 'test',
    });
    assert.equal(g.ok, true);

    // Visible while SAFE
    let active = await getActiveSponsoredSlots(db);
    assert.equal(active.zones.FLASH_SALE_TOP.length, 1);

    // Escalate shop_risk_assessments to BLOCKED WITHOUT even updating campaign status -> hidden in 0s!
    sqlite.prepare("UPDATE shop_risk_assessments SET risk_tier = 'BLOCKED', risk_score = 95 WHERE seller_id = 'sel_5'").run();
    active = await getActiveSponsoredSlots(db);
    assert.equal(active.zones.FLASH_SALE_TOP.length, 0, 'Campaign of BLOCKED risk shop must be hidden live in 0s');

    // Revert risk to SAFE, test needs_manual_forfeit = 1 also hides live in 0s
    sqlite.prepare("UPDATE shop_risk_assessments SET risk_tier = 'SAFE', risk_score = 10 WHERE seller_id = 'sel_5'").run();
    sqlite.prepare('UPDATE sponsored_campaigns SET needs_manual_forfeit = 1 WHERE seller_id = ?').run('sel_5');
    active = await getActiveSponsoredSlots(db);
    assert.equal(active.zones.FLASH_SALE_TOP.length, 0, 'Campaign with needs_manual_forfeit=1 must be hidden live in 0s');

    // Reset flag & test forfeitSellerSponsoredCampaigns marks FORFEITED_VIOLATION
    sqlite.prepare('UPDATE sponsored_campaigns SET needs_manual_forfeit = 0 WHERE seller_id = ?').run('sel_5');
    const fRes = await forfeitSellerSponsoredCampaigns(db, 'sel_5', 'Scam violation');
    assert.equal(fRes.ok, true);
    assert.equal(fRes.forfeited_campaigns, 1);

    // Fail-closed Scam-Shield: ad copy with phone identifier when PEPPER_SALT is missing OR lookup table is missing -> MUST NOT auto-approve!
    const cfg = await getSponsoredGlobalConfig(db);
    await saveSponsoredGlobalConfig(db, { ...cfg, moderation_mode: 'AI_AUTO' }, 'admin');
    const cfgAuto = await getSponsoredGlobalConfig(db);
    const modMissingCfg = await runSponsoredContentModeration({
      db,
      advertiserType: 'EXTERNAL_PARTNER',
      extDomain: 'verified-partner.example.com',
      titleVi: 'Qu\u1ea3ng c\u00e1o s\u1ea1ch',
      titleEn: 'Clean ad',
      descVi: 'H\u1ed7 tr\u1ee3 kh\u00e1ch h\u00e0ng 0901234567',
      descEn: 'Customer support 0901234567',
      config: cfgAuto,
    });
    assert.equal(modMissingCfg.moderationStatus, 'PENDING_REVIEW', 'Scam-Shield MISSING_CONFIGURATION must fail-closed to PENDING_REVIEW');
    assert.equal(modMissingCfg.safetyScore, 0);

    const modLookupFail = await runSponsoredContentModeration({
      db,
      env: { PEPPER_SALT: 'test_pepper_salt_value_1234567890' } as any,
      advertiserType: 'EXTERNAL_PARTNER',
      extDomain: 'verified-partner.example.com',
      titleVi: 'Qu\u1ea3ng c\u00e1o s\u1ea1ch',
      titleEn: 'Clean ad',
      descVi: 'H\u1ed7 tr\u1ee3 kh\u00e1ch h\u00e0ng 0901234567',
      descEn: 'Customer support 0901234567',
      config: cfgAuto,
    });
    assert.equal(modLookupFail.moderationStatus, 'PENDING_REVIEW', 'Scam-Shield LOOKUP_FAILED must fail-closed to PENDING_REVIEW');
    assert.equal(modLookupFail.safetyScore, 0);
    const scamAuditCnt = (sqlite.prepare("SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'SPONSORED_SCAM_SHIELD_FAIL_CLOSED'").get() as any).cnt;
    assert.ok(scamAuditCnt >= 2, `Expected >=2 SPONSORED_SCAM_SHIELD_FAIL_CLOSED audit rows, got ${scamAuditCnt}`);
  });

  await runTest('T6: Atomic db.batch() financial invariants (0 drift on ledger failure for both wallets + outbid PARTIAL_RETRY)', async () => {
    const { sqlite, db } = bootstrapDb();
    const cfg = await getSponsoredGlobalConfig(db);
    await saveSponsoredGlobalConfig(db, { ...cfg, allow_seller_revenue_payment: true }, 'admin');

    sqlite.prepare("INSERT INTO members (id, email, balance) VALUES ('m_a1', 'a1@example.com', 500000)").run();
    sqlite.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, reputation_score, available_balance_core) VALUES ('sel_a1', 'm_a1', 'Shop A1', 'shop-a1', 90, 500000)").run();
    sqlite.prepare("INSERT INTO seller_products (id, seller_id, name, stock_quantity) VALUES ('prod_a1', 'sel_a1', 'Prod A1', 10)").run();

    // Trigger to abort wallet_transactions INSERT -> simulates mid-batch failure on MEMBER_CORE
    sqlite.exec(`
      CREATE TRIGGER fail_wallet_tx BEFORE INSERT ON wallet_transactions
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_WALLET_TX_FAIL');
      END;
    `);
    const pCore = await purchaseFixedSponsoredSlot({
      db,
      memberId: 'm_a1',
      memberEmail: 'a1@example.com',
      zoneId: 'FLASH_SALE_TOP',
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_a1',
      durationDays: 1,
      walletSource: 'MEMBER_CORE',
    });
    assert.equal(pCore.ok, false);
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'm_a1'").get() as any).balance, 500000, 'MEMBER_CORE must have 0 drift after rolled-back batch');
    assert.equal((sqlite.prepare('SELECT COUNT(*) AS cnt FROM sponsored_campaigns').get() as any).cnt, 0);
    sqlite.exec('DROP TRIGGER fail_wallet_tx;');

    // Trigger to abort seller_ledger INSERT -> simulates mid-batch failure on SELLER_REVENUE
    sqlite.exec(`
      CREATE TRIGGER fail_seller_ledger BEFORE INSERT ON seller_ledger
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_SELLER_LEDGER_FAIL');
      END;
    `);
    const pRev = await purchaseFixedSponsoredSlot({
      db,
      memberId: 'm_a1',
      memberEmail: 'a1@example.com',
      zoneId: 'FLASH_SALE_TOP',
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_a1',
      durationDays: 1,
      walletSource: 'SELLER_REVENUE',
    });
    assert.equal(pRev.ok, false);
    assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_a1'").get() as any).available_balance_core, 500000, 'SELLER_REVENUE must have 0 drift after rolled-back batch');
    sqlite.exec('DROP TRIGGER fail_seller_ledger;');

    // Outbid refund-before-status + PARTIAL_RETRY recovery
    sqlite.prepare("UPDATE sponsored_zones_config SET max_slots = 1 WHERE zone_id = 'FLASH_SALE_TOP'").run();
    sqlite.prepare("INSERT INTO members (id, email, balance) VALUES ('m_b1', 'b1@example.com', 500000), ('m_b2', 'b2@example.com', 500000)").run();
    sqlite.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, reputation_score) VALUES ('sel_b1', 'm_b1', 'Shop B1', 'shop-b1', 90), ('sel_b2', 'm_b2', 'Shop B2', 'shop-b2', 90)").run();
    sqlite.prepare("INSERT INTO seller_products (id, seller_id, name, stock_quantity) VALUES ('prod_b1', 'sel_b1', 'Prod B1', 10), ('prod_b2', 'sel_b2', 'Prod B2', 10)").run();

    const targetDate = getVietnamDateStr(2);
    const b1 = await placeOrRaiseAuctionBid({
      db,
      memberId: 'm_b1',
      memberEmail: 'b1@example.com',
      zoneId: 'FLASH_SALE_TOP',
      auctionDate: targetDate,
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_b1',
      bidAmountCore: 120000,
      walletSource: 'MEMBER_CORE',
    });
    assert.equal(b1.ok, true);
    const b2 = await placeOrRaiseAuctionBid({
      db,
      memberId: 'm_b2',
      memberEmail: 'b2@example.com',
      zoneId: 'FLASH_SALE_TOP',
      auctionDate: targetDate,
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_b2',
      bidAmountCore: 80000,
      walletSource: 'MEMBER_CORE',
    });
    assert.equal(b2.ok, true);

    // Block ONLY refund wallet_transactions (type = 'SPONSORED_SLOT_REFUND') during first settlement
    sqlite.exec(`
      CREATE TRIGGER fail_refund_tx BEFORE INSERT ON wallet_transactions
      WHEN NEW.type = 'SPONSORED_SLOT_REFUND'
      BEGIN
        SELECT RAISE(ABORT, 'SIMULATED_REFUND_FAIL');
      END;
    `);
    const s1 = await settleDailyAuctions(db, targetDate);
    assert.equal(s1.winners, 1);
    assert.equal(s1.failed_refunds, 1);
    const loserAfterS1 = sqlite.prepare("SELECT hold_status FROM sponsored_auction_bids WHERE owner_member_id = 'm_b2'").get() as any;
    assert.equal(loserAfterS1.hold_status, 'HELD', 'Failed refund must keep bid HELD, never REFUNDED_OUTBID');
    const settleRow1 = sqlite.prepare("SELECT status FROM sponsored_auction_settlements WHERE zone_id = 'FLASH_SALE_TOP' AND auction_date = ?").get(targetDate) as any;
    assert.equal(settleRow1.status, 'PARTIAL_RETRY');

    // Clear transient fault and re-run settleDailyAuctions -> loser refunded 100% ONCE!
    sqlite.exec('DROP TRIGGER fail_refund_tx;');
    const s2 = await settleDailyAuctions(db, targetDate);
    assert.equal(s2.winners, 0, 'Winner must NOT be duplicated on retry');
    assert.equal(s2.refunded_outbid, 1);
    assert.equal(s2.failed_refunds, 0);
    const loserAfterS2 = sqlite.prepare("SELECT hold_status FROM sponsored_auction_bids WHERE owner_member_id = 'm_b2'").get() as any;
    assert.equal(loserAfterS2.hold_status, 'REFUNDED_OUTBID');
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'm_b2'").get() as any).balance, 500000);
  });

  await runTest('T7: Unified slot occupancy cap (Fixed + Admin Grant + Auction <= max_slots) & past-date refund-only sweep', async () => {
    const { sqlite, db } = bootstrapDb();
    sqlite.prepare("UPDATE sponsored_zones_config SET max_slots = 2 WHERE zone_id = 'FLASH_SALE_TOP'").run();
    for (let i = 1; i <= 3; i++) {
      sqlite.prepare(`INSERT INTO members (id, email, balance) VALUES ('m_u${i}', 'u${i}@example.com', 1000000)`).run();
      sqlite.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, reputation_score) VALUES ('sel_u${i}', 'm_u${i}', 'Shop U${i}', 'shop-u${i}', 90)`).run();
      sqlite.prepare(`INSERT INTO seller_products (id, seller_id, name, stock_quantity) VALUES ('prod_u${i}', 'sel_u${i}', 'Prod U${i}', 10)`).run();
    }

    // 1 slot occupied by Fixed 7d purchase by Seller 1
    const p1 = await purchaseFixedSponsoredSlot({
      db,
      memberId: 'm_u1',
      memberEmail: 'u1@example.com',
      zoneId: 'FLASH_SALE_TOP',
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_u1',
      durationDays: 7,
      walletSource: 'MEMBER_CORE',
    });
    assert.equal(p1.ok, true);

    // 2 auction bids for future auction window (only 1 remaining slot in max_slots = 2!)
    const targetAuctionDate = getVietnamDateStr(2);
    const bid2 = await placeOrRaiseAuctionBid({
      db,
      memberId: 'm_u2',
      memberEmail: 'u2@example.com',
      zoneId: 'FLASH_SALE_TOP',
      auctionDate: targetAuctionDate,
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_u2',
      bidAmountCore: 150000,
      walletSource: 'MEMBER_CORE',
    });
    const bid3 = await placeOrRaiseAuctionBid({
      db,
      memberId: 'm_u3',
      memberEmail: 'u3@example.com',
      zoneId: 'FLASH_SALE_TOP',
      auctionDate: targetAuctionDate,
      advertiserType: 'INTERNAL_SHOP',
      productId: 'prod_u3',
      bidAmountCore: 100000,
      walletSource: 'MEMBER_CORE',
    });
    assert.equal(bid2.ok, true);
    assert.equal(bid3.ok, true);

    // Also seed a missed-day past-date HELD bid (2026-01-01) -> MUST refund only, NEVER create retroactive campaign
    sqlite.prepare("UPDATE members SET balance = balance - 90000 WHERE id = 'm_u3'").run();
    sqlite.prepare(
      `INSERT INTO sponsored_campaigns (
         id, zone_id, advertiser_type, owner_member_id, seller_id, product_id,
         purchase_mode, status, moderation_status, total_paid_core, daily_rate_core,
         ext_title_vi, ext_title_en, created_at, updated_at
       ) VALUES ('camp_past_1', 'CATEGORY_SEARCH_TOP', 'INTERNAL_SHOP', 'm_u3', 'sel_u3', 'prod_u3',
                 'AUCTION', 'SCHEDULED', 'APPROVED', 90000, 90000, 'Old Bid', 'Old Bid', datetime('now'), datetime('now'))`
    ).run();
    sqlite.prepare(
      `INSERT INTO sponsored_auction_bids (
         id, auction_date, zone_id, target_industry_id, campaign_id, owner_member_id, seller_id,
         wallet_source, bid_amount_core, hold_status, created_at, updated_at
       ) VALUES ('bid_past_1', '2026-01-01', 'CATEGORY_SEARCH_TOP', '', 'camp_past_1', 'm_u3', 'sel_u3',
                 'MEMBER_CORE', 90000, 'HELD', datetime('now'), datetime('now'))`
    ).run();

    const settled = await settleDailyAuctions(db, targetAuctionDate);
    assert.equal(settled.winners, 1, 'Unified cap must allow only 1 auction winner when 1 Fixed slot already occupies max_slots=2');
    assert.equal(settled.refunded_outbid, 1, 'Second bidder must be outbid-refunded due to unified cap');
    assert.equal(settled.refunded_expired_past, 1, 'Past-date HELD bid must be strictly refunded');

    const totalFlashActive = (sqlite.prepare("SELECT COUNT(*) AS cnt FROM sponsored_campaigns WHERE zone_id = 'FLASH_SALE_TOP' AND status = 'ACTIVE'").get() as any).cnt;
    assert.equal(totalFlashActive, 2, 'Total active (Fixed + Auction) must never exceed max_slots=2');

    const pastBid = sqlite.prepare("SELECT hold_status FROM sponsored_auction_bids WHERE id = 'bid_past_1'").get() as any;
    assert.equal(pastBid.hold_status, 'REFUNDED_EXPIRED_UNSETTLED');
    const pastCamp = sqlite.prepare("SELECT status FROM sponsored_campaigns WHERE id = 'camp_past_1'").get() as any;
    assert.notEqual(pastCamp.status, 'ACTIVE', 'Past-date bid must NEVER activate retroactively');
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'm_u3'").get() as any).balance, 1000000, 'Bidder 3 gets both outbid + expired bids refunded 100%');
  });

  await runTest('T8: End-to-End ROAS Attribution (PENDING_PAYMENT -> PAID 1x idempotent -> REFUNDED reversal; EXTERNAL never attributed)', async () => {
    const { sqlite, db } = bootstrapDb();
    sqlite.prepare("INSERT INTO members (id, email, balance) VALUES ('m_roas', 'roas@example.com', 500000)").run();
    sqlite.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, reputation_score) VALUES ('sel_roas', 'm_roas', 'Shop ROAS', 'shop-roas', 90)").run();
    sqlite.prepare("INSERT INTO seller_products (id, seller_id, name, stock_quantity) VALUES ('prod_roas', 'sel_roas', 'Prod ROAS', 10)").run();

    const gInt = await adminGrantFreeSlot({
      db,
      zoneId: 'FLASH_SALE_TOP',
      advertiserType: 'INTERNAL_SHOP',
      sellerId: 'sel_roas',
      productId: 'prod_roas',
      durationDays: 7,
      actor: 'admin',
    });
    assert.equal(gInt.ok, true);

    const gExt = await adminGrantFreeSlot({
      db,
      zoneId: 'CATEGORY_SEARCH_TOP',
      advertiserType: 'EXTERNAL_PARTNER',
      extTitleVi: 'ROAS External',
      extTitleEn: 'ROAS External',
      extTargetUrl: 'https://partner.example.com/offer',
      durationDays: 7,
      actor: 'admin',
    });
    assert.equal(gExt.ok, true);

    // External partner must NEVER be recorded/attributed
    const extRec = await recordPendingOrderAttribution({
      db,
      orderId: 'ord_ext_1',
      campaignId: gExt.campaign!.id,
      sellerId: 'sel_roas',
      productId: 'prod_roas',
      orderAmountCore: 150000,
    });
    assert.equal(extRec.recorded, false);

    // Internal campaign: record PENDING_PAYMENT -> 0 premature credit
    const intRec = await recordPendingOrderAttribution({
      db,
      orderId: 'ord_roas_1',
      parentOrderId: 'par_roas_1',
      campaignId: gInt.campaign!.id,
      sellerId: 'sel_roas',
      productId: 'prod_roas',
      orderAmountCore: 150000,
    });
    assert.equal(intRec.recorded, true);
    let camp = sqlite.prepare('SELECT attributed_orders_count, attributed_revenue_core FROM sponsored_campaigns WHERE id = ?').get(gInt.campaign!.id) as any;
    assert.equal(camp.attributed_orders_count, 0);
    assert.equal(camp.attributed_revenue_core, 0);

    // Credit on PAID twice -> counted strictly ONCE (idempotent)
    const c1 = await creditOrderSponsoredAttribution({ db, parentOrderId: 'par_roas_1' });
    const c2 = await creditOrderSponsoredAttribution({ db, parentOrderId: 'par_roas_1' });
    assert.equal(c1.creditedCount, 1);
    assert.equal(c1.creditedCore, 150000);
    assert.equal(c2.creditedCount, 0);
    camp = sqlite.prepare('SELECT attributed_orders_count, attributed_revenue_core FROM sponsored_campaigns WHERE id = ?').get(gInt.campaign!.id) as any;
    assert.equal(camp.attributed_orders_count, 1);
    assert.equal(camp.attributed_revenue_core, 150000);

    // Reverse on REFUNDED twice -> reversed strictly ONCE back to 0
    const r1 = await reverseOrderSponsoredAttribution(db, 'ord_roas_1');
    const r2 = await reverseOrderSponsoredAttribution(db, 'ord_roas_1');
    assert.equal(r1.reversed, true);
    assert.equal(r1.reversedCore, 150000);
    assert.equal(r2.reversed, false);
    camp = sqlite.prepare('SELECT attributed_orders_count, attributed_revenue_core FROM sponsored_campaigns WHERE id = ?').get(gInt.campaign!.id) as any;
    assert.equal(camp.attributed_orders_count, 0);
    assert.equal(camp.attributed_revenue_core, 0);
  });

  await runTest('T9: GET /api/stats reads real D1 SSOT (wcg_admin_games_v5 & wcg_admin_free_codes_v5) with zero hardcoded 469/6111', async () => {
    const { sqlite, db } = bootstrapDb();
    const gamesPayload = Array.from({ length: 593 }, (_, i) => ({ id: `g_${i}` }));
    const codesPayload = Array.from({ length: 2503 }, (_, i) => ({ id: `c_${i}` }));
    sqlite.prepare("INSERT INTO system_settings (key, value) VALUES ('wcg_admin_games_v5', ?)").run(JSON.stringify(gamesPayload));
    sqlite.prepare("INSERT INTO system_settings (key, value) VALUES ('wcg_admin_free_codes_v5', ?)").run(JSON.stringify(codesPayload));

    const res = await publicStatsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/stats'),
      env: { DB: db },
      waitUntil: () => {},
    } as any);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.total_games, 593);
    assert.equal(body.total_codes, 2503);
    assert.equal(body.catalog_games_source, 'system_settings.wcg_admin_games_v5');
    assert.equal(body.catalog_codes_source, 'system_settings.wcg_admin_free_codes_v5');

    // Tier 3 SSOT (matching live D1 where wcg_admin_free_codes_v5 & SQL codes are empty -> aggregate from wcg_admin_games_v5)
    await setSettingD1(db, 'wcg_admin_free_codes_v5', []);
    sqlite.exec('CREATE TABLE IF NOT EXISTS codes (id TEXT PRIMARY KEY, game_slug TEXT, code TEXT, status TEXT);');
    const gamesWithCounts = Array.from({ length: 593 }, (_, i) => ({
      id: `g_${i}`,
      status: 'ACTIVE',
      codes_count: 20,
      active_codes_count: 20,
      total_codes_count: 25,
    }));
    await setSettingD1(db, 'wcg_admin_games_v5', gamesWithCounts);
    const resTier3 = await publicStatsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/stats'),
      env: { DB: db },
      waitUntil: () => {},
    } as any);
    assert.equal(resTier3.status, 200);
    const body3: any = await resTier3.json();
    assert.equal(body3.total_games, 593);
    assert.equal(body3.total_codes, 593 * 25);
    assert.equal(body3.active_free_codes, 593 * 20);
    assert.equal(body3.catalog_codes_source, 'system_settings.wcg_admin_games_v5.aggregated_counts');

    const statsSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions', 'api', 'stats.ts'), 'utf8');
    assert.equal(statsSrc.includes('469'), false, 'functions/api/stats.ts must not contain hardcoded 469');
    assert.equal(statsSrc.includes('6111'), false, 'functions/api/stats.ts must not contain hardcoded 6111');
  });

  console.log(`\n🎉 ALL ${passed}/9 POST-AUDIT 3aa639a HARDENING TESTS PASSED!\n`);
}

main().catch((err) => {
  console.error('\n❌ POST-AUDIT 3aa639a TEST FAILED:', err);
  process.exit(1);
});
