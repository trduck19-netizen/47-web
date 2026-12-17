/**
 * Automated Verification Suite — Cloudflare Read-Only Audit 3 Priorities (P0/P1/P2 Remediation)
 *
 * Covers every fix from bao_cao_kiem_tra_chi_doc_universal_mall_05_12.md:
 * - P1.1: Atomic 3-phase multi-shop Core payment race (pay-core.ts: concurrent 2 orders + double-click same order)
 * - P1.2: Fail-closed AES-GCM code encryption/decryption (marketplace_service.ts: zero hardcoded fallback)
 * - P1.3: Auth gate on GET /api/admin/vouchers & GET /api/admin/vouchers/:id + public active_only=false clamp
 * - P1.4: Rule 10.3 zero hardcoded admin username/id in auth_service.ts & giveaways/claim.ts
 * - P2.1: Shipping webhook syncs seller_orders + timeline idempotency + 64 KB payload limit
 * - P2.2: Seller SePay & MoMo webhooks enforce 64 KB limit, forbid ?api_key=, zero unauth D1 tx spam
 * - P2.3: Billing cron fails non-zero when CRON_SECRET missing; Queue Worker observability & health revision
 * - P3.1: GET /api/stats removes client_ip from publicly cached response
 * - P3.2: Static game icon Edge Cache put, _routes.json /logo.webp & /robots.txt, LCP & SEO noindex/hreflang
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { onRequestPost as payCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';
import { encryptCode, decryptCode } from '../../functions/services/marketplace_service';
import { onRequestGet as vouchersGet } from '../../functions/api/vouchers/index';
import { onRequestGet as voucherByIdGet } from '../../functions/api/vouchers/[id]';
import { authenticateAdmin } from '../../functions/services/auth_service';
import { onRequestPost as shippingWebhookPost } from '../../functions/api/webhooks/shipping/[carrier]';
import { onRequestPost as sellerSepayWebhookPost } from '../../functions/api/webhooks/sepay/seller/[sellerId]';
import { onRequestPost as sellerMomoWebhookPost } from '../../functions/api/webhooks/momo/seller/[sellerId]';
import { onRequestGet as statsGet } from '../../functions/api/stats';
import { onRequestGet as gameIconGet } from '../../functions/game_icons/[file]';
import { hashSecretSha256 } from '../../functions/services/seller_sepay_service';

const REPO_ROOT = process.cwd();
const JWT_SECRET = 'jwt_secret_cf_audit_p0_p1_unit_test_999999';
const CODE_KEY = 'marketplace_code_key_test_32chars_valid';
const MASTER_KEY = 'wcg_test_master_audit_00000000000000000000';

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

async function mintSessionToken(userId: string): Promise<string> {
  const ts = Date.now().toString(36);
  const rand = 'c0ffee123456';
  const payload = `${userId}.${ts}.${rand}`;
  const hashBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${payload}:${JWT_SECRET}`));
  const sig = Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  return `pine_edge_tok_${userId}_${ts}_${rand}_${sig}`;
}

function createSqliteD1() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      email TEXT,
      display_name TEXT DEFAULT '',
      role TEXT DEFAULT 'MEMBER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      session_token TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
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
      owner_member_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      status TEXT DEFAULT 'ACTIVE',
      pending_balance_core INTEGER DEFAULT 0,
      balance_held_core INTEGER DEFAULT 0,
      balance_available_core INTEGER DEFAULT 0,
      balance_withdrawn_core INTEGER DEFAULT 0,
      deleted_at TEXT DEFAULT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      name TEXT,
      product_type TEXT DEFAULT 'digital',
      fulfillment_mode TEXT DEFAULT 'AUTO_VAULT',
      is_affiliate INTEGER DEFAULT 0,
      origin_product_id TEXT DEFAULT NULL,
      stock_quantity INTEGER DEFAULT 10,
      status TEXT DEFAULT 'ACTIVE',
      deleted_at TEXT DEFAULT NULL
    );
    CREATE TABLE seller_codes (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      product_id TEXT,
      code_encrypted TEXT,
      code_hash TEXT,
      status TEXT DEFAULT 'AVAILABLE',
      order_id TEXT DEFAULT NULL,
      sold_at TEXT DEFAULT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT,
      total_amount_core INTEGER DEFAULT 0,
      platform_voucher_code TEXT DEFAULT NULL,
      platform_discount_core INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'CORE',
      status TEXT DEFAULT 'PENDING_PAYMENT',
      expires_at TEXT DEFAULT '2099-01-01T00:00:00.000Z',
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_orders (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT,
      order_code TEXT,
      seller_id TEXT,
      buyer_member_id TEXT,
      product_id TEXT,
      product_name TEXT,
      product_type TEXT DEFAULT 'digital',
      game_slug TEXT DEFAULT '',
      price_core INTEGER DEFAULT 0,
      discount_core INTEGER DEFAULT 0,
      platform_discount_core INTEGER DEFAULT 0,
      affiliate_wholesale_reserved_core INTEGER DEFAULT 0,
      warranty_hours INTEGER DEFAULT 48,
      code_id TEXT DEFAULT NULL,
      delivered_code TEXT DEFAULT NULL,
      pending_manual_code INTEGER DEFAULT 0,
      sepay_transaction_id TEXT DEFAULT NULL,
      tracking_code TEXT DEFAULT NULL,
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'CORE',
      hold_until TEXT DEFAULT NULL,
      status TEXT DEFAULT 'PENDING_PAYMENT',
      expires_at TEXT DEFAULT '2099-01-01T00:00:00.000Z',
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_ledger (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      order_id TEXT,
      type TEXT,
      amount_core INTEGER DEFAULT 0,
      balance_held_after INTEGER DEFAULT 0,
      balance_available_after INTEGER DEFAULT 0,
      balance_withdrawn_after INTEGER DEFAULT 0,
      actor TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      gross_amount_core INTEGER DEFAULT 0,
      fee_amount_core INTEGER DEFAULT 0,
      net_amount_core INTEGER DEFAULT 0,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      order_id TEXT,
      type TEXT,
      status TEXT,
      amount INTEGER DEFAULT 0,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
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
    CREATE TABLE vouchers (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE,
      voucher_type TEXT DEFAULT 'platform',
      discount_type TEXT DEFAULT 'fixed',
      discount_value INTEGER DEFAULT 10000,
      min_order_amount INTEGER DEFAULT 0,
      max_discount_amount INTEGER DEFAULT 0,
      usage_limit INTEGER DEFAULT 100,
      usage_count INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      start_date TEXT DEFAULT '',
      end_date TEXT DEFAULT '',
      title TEXT DEFAULT '',
      description TEXT DEFAULT '',
      scope_type TEXT DEFAULT 'digital_only',
      target_category TEXT DEFAULT '',
      per_user_limit INTEGER DEFAULT 1,
      badge_text TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      order_code TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      payment_status TEXT DEFAULT 'PENDING',
      shipping_status TEXT DEFAULT 'PENDING',
      tracking_code TEXT DEFAULT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE shipping_orders (
      id TEXT PRIMARY KEY,
      order_id TEXT,
      carrier TEXT,
      tracking_code TEXT,
      current_status TEXT DEFAULT 'PENDING',
      timeline_json TEXT DEFAULT '[]',
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_sepay_configs (
      seller_id TEXT PRIMARY KEY,
      is_enabled INTEGER DEFAULT 1,
      admin_locked INTEGER DEFAULT 0,
      admin_lock_reason TEXT DEFAULT '',
      bank_name TEXT DEFAULT 'MBBank',
      account_number TEXT DEFAULT '0900000001',
      account_name TEXT DEFAULT 'SAMPLE',
      transfer_prefix TEXT DEFAULT 'SHP',
      webhook_key_hash TEXT NOT NULL,
      unauth_fail_count_1h INTEGER DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_sepay_transactions (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      sepay_tx_id TEXT,
      status TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_momo_config (
      seller_id TEXT PRIMARY KEY,
      is_enabled INTEGER DEFAULT 1,
      admin_locked INTEGER DEFAULT 0,
      admin_lock_reason TEXT DEFAULT '',
      partner_code TEXT DEFAULT 'PARTNER_TEST',
      access_key_enc TEXT DEFAULT '',
      secret_key_enc TEXT DEFAULT '',
      unauth_fail_count_1h INTEGER DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  let txQueue = Promise.resolve();
  function prepare(sql: string) {
    let bound: any[] = [];
    const stmt: any = {
      bind(...args: any[]) {
        bound = args.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first<T = any>() {
        const row = raw.prepare(sql).get(...bound);
        return (row ?? null) as T | null;
      },
      async all<T = any>() {
        const results = raw.prepare(sql).all(...bound) as T[];
        return { results, success: true, meta: { rows_read: results.length } };
      },
      async run() {
        const prev = txQueue;
        let release!: () => void;
        txQueue = new Promise<void>((r) => { release = r; });
        await prev;
        try {
          const info = raw.prepare(sql).run(...bound);
          return { success: true, meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
        } finally {
          release();
        }
      },
    };
    return stmt;
  }

  const db: any = {
    prepare,
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 1 };
    },
    async batch(stmts: any[]) {
      const prev = txQueue;
      let release!: () => void;
      txQueue = new Promise<void>((r) => { release = r; });
      await prev;
      try {
        const results = [];
        raw.exec('BEGIN IMMEDIATE');
        try {
          for (const s of stmts) {
            // Execute directly within active transaction
            const info = raw.prepare(s.__sql || '').run(...(s.__bound || []));
            results.push({ success: true, meta: { changes: Number(info.changes || 0) } });
          }
          raw.exec('COMMIT');
          return results;
        } catch (err) {
          try { raw.exec('ROLLBACK'); } catch {}
          throw err;
        }
      } finally {
        release();
      }
    },
  };

  // Expose sql & bound cleanly for batch()
  db.prepare = (sql: string) => {
    const s = prepare(sql);
    s.__sql = sql;
    s.__bound = [];
    const origBind = s.bind;
    s.bind = (...args: any[]) => {
      s.__bound = args.map((v) => (v === undefined ? null : v));
      return origBind(...args);
    };
    return s;
  };

  return { db, raw };
}

async function run() {
  console.log('\n=== Cloudflare Read-Only Audit 3 Priorities Remediation Suite ===\n');

  // ==================== P1.1: Atomic Multi-Shop Pay-Core Race ====================
  await test('P1.1: pay-core.ts concurrent 2 orders (interleaved race both pass SELECT balance=100) -> 1 PAID + 1 HTTP 409 with ZERO free code or PAID leak', async () => {
    const { db, raw } = createSqliteD1();
    const buyerTok = await mintSessionToken('mem_buyer');
    raw.prepare(`INSERT INTO members (id, username, email, display_name, role, status, balance, session_token) VALUES ('mem_buyer', 'buyer1', 'b@example.com', 'Buyer 1', 'MEMBER', 'ACTIVE', 100, ?)`).run(buyerTok);
    raw.prepare(`INSERT INTO members (id, username, email, display_name, role, status, balance) VALUES ('mem_seller', 'seller1', 's@example.com', 'Seller 1', 'MEMBER', 'ACTIVE', 0)`).run();
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_1', 'mem_seller', 'Shop 1', 'shop-1', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO seller_products (id, seller_id, name, product_type, fulfillment_mode) VALUES ('prod_1', 'sel_1', 'VIP Code', 'digital', 'AUTO_VAULT')`).run();
    raw.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`).run();

    const enc1 = await encryptCode('REAL-SECRET-CODE-A', CODE_KEY);
    const enc2 = await encryptCode('REAL-SECRET-CODE-B', CODE_KEY);
    raw.prepare(`INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, order_id) VALUES ('c1', 'sel_1', 'prod_1', ?, 'h1', 'RESERVED', 'so_1')`).run(enc1);
    raw.prepare(`INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, order_id) VALUES ('c2', 'sel_1', 'prod_1', ?, 'h2', 'RESERVED', 'so_2')`).run(enc2);

    raw.prepare(`INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount_core, status) VALUES ('po_1', 'PO-1', 'mem_buyer', 80, 'PENDING_PAYMENT'), ('po_2', 'PO-2', 'mem_buyer', 80, 'PENDING_PAYMENT')`).run();
    raw.prepare(`INSERT INTO seller_orders (id, parent_order_id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, code_id, status) VALUES ('so_1', 'po_1', 'SO-1', 'sel_1', 'mem_buyer', 'prod_1', 'VIP Code', 'digital', 80, 'c1', 'PENDING_PAYMENT'), ('so_2', 'po_2', 'SO-2', 'sel_1', 'mem_buyer', 'prod_1', 'VIP Code', 'digital', 80, 'c2', 'PENDING_PAYMENT')`).run();

    // Force BOTH concurrent requests to read balance=100 before either executes UPDATE members (exact worst-case race!)
    let barrierArrived = 0;
    let releaseBarrier!: () => void;
    const barrier = new Promise<void>((r) => { releaseBarrier = r; });
    const origPrepare = db.prepare;
    db.prepare = (sql: string) => {
      const stmt = origPrepare(sql);
      if (sql.includes('SELECT id, balance, email, username FROM members')) {
        const origFirst = stmt.first;
        stmt.first = async () => {
          const row = await origFirst();
          barrierArrived += 1;
          if (barrierArrived === 2) releaseBarrier();
          if (barrierArrived <= 2) await barrier;
          return row;
        };
      }
      return stmt;
    };

    const mkCall = (id: string) =>
      payCorePost({
        params: { id },
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${id}/pay-core`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerTok}` },
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);

    const [r1, r2] = await Promise.all([mkCall('po_1'), mkCall('po_2')]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 409], `Expected [200, 409], got ${JSON.stringify(statuses)}`);

    const buyerAfter: any = raw.prepare("SELECT balance FROM members WHERE id = 'mem_buyer'").get();
    assert.equal(Number(buyerAfter.balance), 20, 'Buyer balance must be 20 (debited once, never negative)');

    const paidOrders: any[] = raw.prepare("SELECT id, delivered_code FROM seller_orders WHERE status = 'PAID'").all();
    const pendingOrders: any[] = raw.prepare("SELECT id, delivered_code FROM seller_orders WHERE status = 'PENDING_PAYMENT'").all();
    const soldCodes: any[] = raw.prepare("SELECT id FROM seller_codes WHERE status = 'SOLD'").all();
    const reservedCodes: any[] = raw.prepare("SELECT id FROM seller_codes WHERE status = 'RESERVED'").all();

    assert.equal(paidOrders.length, 1, 'Strictly 1 child order marked PAID');
    assert.equal(pendingOrders.length, 1, 'Loser child order MUST remain PENDING_PAYMENT');
    assert.equal(pendingOrders[0].delivered_code, null, 'Loser child order MUST NOT receive decrypted code');
    assert.equal(soldCodes.length, 1, 'Strictly 1 code marked SOLD');
    assert.equal(reservedCodes.length, 1, 'Loser code MUST remain RESERVED');

    // Double-click concurrent race on the SAME order when balance is sufficient (balance = 500, cost = 80)
    raw.prepare("UPDATE members SET balance = 500 WHERE id = 'mem_buyer'").run();
    const loserParentId = r1.status === 409 ? 'po_1' : 'po_2';
    const [d1, d2] = await Promise.all([mkCall(loserParentId), mkCall(loserParentId)]);
    const dStatuses = [d1.status, d2.status].sort((a, b) => a - b);
    assert.equal(dStatuses[0], 200);
    assert.ok(dStatuses[1] === 409 || dStatuses[1] === 400, `Second concurrent click must be rejected, got ${dStatuses[1]}`);
    const balAfterDouble: any = raw.prepare("SELECT balance FROM members WHERE id = 'mem_buyer'").get();
    assert.equal(Number(balAfterDouble.balance), 420, 'Double-click must only debit balance ONCE');
  });

  // ==================== P1.2: Fail-Closed AES-GCM ====================
  await test('P1.2: encryptCode & decryptCode fail closed when MARKETPLACE_CODE_KEY missing or < 16 chars (zero hardcoded fallback)', async () => {
    const svcSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions', 'services', 'marketplace_service.ts'), 'utf8');
    assert.ok(!svcSrc.includes('wcg_marketplace_code_aes_key_default_32'), 'Hardcoded AES fallback key must be removed');

    await assert.rejects(() => encryptCode('TEST-CODE', undefined), /SERVER_CONFIG_ERROR/);
    await assert.rejects(() => encryptCode('TEST-CODE', ''), /SERVER_CONFIG_ERROR/);
    await assert.rejects(() => encryptCode('TEST-CODE', 'short_key_15chr'), /SERVER_CONFIG_ERROR/);

    const encrypted = await encryptCode('VALID-GIFT-2026', CODE_KEY);
    await assert.rejects(() => decryptCode(encrypted, undefined), /SERVER_CONFIG_ERROR/);
    await assert.rejects(() => decryptCode(encrypted, 'too_short'), /SERVER_CONFIG_ERROR/);
    assert.equal(await decryptCode(encrypted, CODE_KEY), 'VALID-GIFT-2026');
  });

  // ==================== P1.3: Vouchers Admin Auth & Public Clamp ====================
  await test('P1.3: GET /api/admin/vouchers & /:id require auth (401); public /api/vouchers ignores active_only=false & hides inactive', async () => {
    const { db, raw } = createSqliteD1();
    const adminTok = await mintSessionToken('mem_admin');
    raw.prepare(`INSERT INTO members (id, username, email, display_name, role, status, session_token) VALUES ('mem_admin', 'real_admin', 'a@example.com', 'Admin', 'SUPER_ADMIN', 'ACTIVE', ?)`).run(adminTok);
    raw.prepare(`INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, is_active, title) VALUES ('v_act', 'ACTIVE10K', 'platform', 'fixed', 10000, 1, 'Active Voucher'), ('v_off', 'HIDDEN99K', 'platform', 'fixed', 99000, 0, 'Disabled Secret Voucher')`).run();

    const env = { DB: db, JWT_SECRET, ADMIN_API_KEY: MASTER_KEY };

    // Unauth /api/admin/vouchers -> 401
    const unauthAdminList = await vouchersGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/vouchers'),
      env,
    } as any);
    assert.equal(unauthAdminList.status, 401);

    // Unauth /api/admin/vouchers/:id -> 401
    const unauthAdminOne = await voucherByIdGet({
      params: { id: 'v_off' },
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/vouchers/v_off'),
      env,
    } as any);
    assert.equal(unauthAdminOne.status, 401);

    // Public /api/vouchers?active_only=false&include_archived=true -> clamps to active only!
    const pubProbe = await vouchersGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/vouchers?active_only=false&include_archived=true'),
      env,
    } as any);
    assert.equal(pubProbe.status, 200);
    assert.ok((pubProbe.headers.get('cache-control') || '').includes('s-maxage='), 'Public /api/vouchers should include Cache-Control');
    const pubJson: any = await pubProbe.json();
    assert.equal(pubJson.data.length, 1);
    assert.equal(pubJson.data[0].code, 'ACTIVE10K');

    // Public /api/vouchers/v_off (inactive) -> 404
    const pubInactiveOne = await voucherByIdGet({
      params: { id: 'v_off' },
      request: new Request('https://universal-mall-shop.pages.dev/api/vouchers/v_off'),
      env,
    } as any);
    assert.equal(pubInactiveOne.status, 404);

    // Authorized Admin /api/admin/vouchers?active_only=false -> 200 with BOTH vouchers & no-store
    const authedAdminList = await vouchersGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/vouchers?active_only=false', {
        headers: { Authorization: `Bearer ${adminTok}` },
      }),
      env,
    } as any);
    assert.equal(authedAdminList.status, 200);
    assert.ok((authedAdminList.headers.get('cache-control') || '').includes('no-store'));
    const authedJson: any = await authedAdminList.json();
    assert.equal(authedJson.data.length, 2);
  });

  // ==================== P1.4: Rule 10.3 Zero Hardcoded Admin Username/ID ====================
  await test('P1.4: Rule 10.3 removes hardcoded username==="admin" from authenticateAdmin & giveaways/claim.ts', async () => {
    const { db, raw } = createSqliteD1();
    const fakeAdminTok = await mintSessionToken('mem_fake');
    raw.prepare(`INSERT INTO members (id, username, email, display_name, role, status, session_token) VALUES ('mem_fake', 'admin', 'fake@example.com', 'Fake Admin', 'MEMBER', 'ACTIVE', ?)`).run(fakeAdminTok);

    const authRes = await authenticateAdmin(db, fakeAdminTok, { JWT_SECRET });
    assert.equal(authRes.authenticated, false, 'MEMBER with username==="admin" MUST NOT gain admin privileges');

    const claimSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions', 'api', 'giveaways', 'claim.ts'), 'utf8');
    assert.ok(!claimSrc.includes("username === 'admin'") && !claimSrc.includes('admin290200') && !claimSrc.includes("'usr_admin'"));
  });

  // ==================== P2.1: Shipping Webhook Seller Orders + Idempotency + 64 KB Limit ====================
  await test('P2.1: Shipping webhook updates seller_orders, deduplicates repeated events (idempotent=true), and rejects >64KB with 413', async () => {
    const { db, raw } = createSqliteD1();
    raw.prepare(`INSERT INTO orders (id, order_code, shipping_status) VALUES ('ord_ship_1', 'ORD-SHIP-1', 'PENDING')`).run();
    raw.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, tracking_code, status) VALUES ('sord_phys_1', 'SORD-PHYS-1', 'sel_1', 'mem_1', 'prod_p', 'Physical Gear', 'physical', 100000, 'GHTK-TRK-001', 'PROCESSING')`).run();
    raw.prepare(`INSERT INTO shipping_orders (id, order_id, carrier, tracking_code, current_status, timeline_json) VALUES ('sh_1', 'sord_phys_1', 'GHTK', 'GHTK-TRK-001', 'PENDING', '[]')`).run();

    const env = { DB: db, SHIPPING_WEBHOOK_SECRET: 'ship_wh_secret_2026_test' };
    const payload = { label_id: 'GHTK-TRK-001', status_id: 5, reason: 'Delivered successfully to customer' };

    const res1 = await shippingWebhookPost({
      params: { carrier: 'GHTK' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/GHTK', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': env.SHIPPING_WEBHOOK_SECRET },
        body: JSON.stringify(payload),
      }),
      env,
    } as any);
    assert.equal(res1.status, 200);
    const j1: any = await res1.json();
    assert.equal(j1.status, 'DELIVERED');
    assert.equal(j1.idempotent, false);

    const sellerOrderAfter: any = raw.prepare("SELECT status FROM seller_orders WHERE id = 'sord_phys_1'").get();
    assert.equal(sellerOrderAfter.status, 'DELIVERED', 'Physical seller_order MUST sync to DELIVERED');

    // Replay same webhook -> idempotent=true, timeline stays length 1
    const res2 = await shippingWebhookPost({
      params: { carrier: 'GHTK' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/GHTK', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': env.SHIPPING_WEBHOOK_SECRET },
        body: JSON.stringify(payload),
      }),
      env,
    } as any);
    assert.equal(res2.status, 200);
    const j2: any = await res2.json();
    assert.equal(j2.idempotent, true);
    const shipRow: any = raw.prepare("SELECT timeline_json FROM shipping_orders WHERE id = 'sh_1'").get();
    assert.equal(JSON.parse(shipRow.timeline_json).length, 1, 'Duplicate webhook must not duplicate timeline entry');

    // Oversized >64KB payload -> 413
    const hugeRes = await shippingWebhookPost({
      params: { carrier: 'GHTK' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/GHTK', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': env.SHIPPING_WEBHOOK_SECRET },
        body: JSON.stringify({ label_id: 'GHTK-TRK-001', pad: 'x'.repeat(70000) }),
      }),
      env,
    } as any);
    assert.equal(hugeRes.status, 413);
  });

  // ==================== P2.2: Seller SePay & MoMo Webhook Hardening ====================
  await test('P2.2: Seller SePay rejects ?api_key= (400), >64KB (413), zero unauth D1 tx spam; MoMo rejects >64KB (413)', async () => {
    const { db, raw } = createSqliteD1();
    const keyHash = await hashSecretSha256('valid_seller_wh_key_2026');
    raw.prepare(`INSERT INTO seller_sepay_configs (seller_id, is_enabled, webhook_key_hash) VALUES ('sel_wh', 1, ?)`).run(keyHash);
    raw.prepare(`INSERT INTO seller_momo_config (seller_id, is_enabled, partner_code) VALUES ('sel_wh', 1, 'MOMO_PARTNER')`).run();

    const env = { DB: db, MARKETPLACE_CODE_KEY: CODE_KEY };

    // 1. Query string ?api_key= rejected 400
    const qRes = await sellerSepayWebhookPost({
      params: { sellerId: 'sel_wh' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/sel_wh?api_key=leaked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'tx1', transferAmount: 10000 }),
      }),
      env,
    } as any);
    assert.equal(qRes.status, 400);
    assert.equal(((await qRes.json()) as any).code, 'QUERY_KEY_FORBIDDEN');

    // 2. Oversized >64KB on SePay -> 413
    const bigSepay = await sellerSepayWebhookPost({
      params: { sellerId: 'sel_wh' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/sel_wh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Apikey valid_seller_wh_key_2026' },
        body: JSON.stringify({ pad: 'a'.repeat(70000) }),
      }),
      env,
    } as any);
    assert.equal(bigSepay.status, 413);

    // 3. Wrong key increments rate-limit counter WITHOUT writing unauth rows to seller_sepay_transactions
    const wrongKeyRes = await sellerSepayWebhookPost({
      params: { sellerId: 'sel_wh' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/sel_wh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Apikey wrong_key' },
        body: JSON.stringify({ id: 'tx_spam_1', transferAmount: 10000 }),
      }),
      env,
    } as any);
    assert.equal(wrongKeyRes.status, 401);
    const txCnt: any = raw.prepare('SELECT COUNT(*) AS cnt FROM seller_sepay_transactions').get();
    assert.equal(Number(txCnt.cnt), 0, 'Unauth webhook must NOT spam seller_sepay_transactions');
    const cfgAfter: any = raw.prepare("SELECT unauth_fail_count_1h FROM seller_sepay_configs WHERE seller_id = 'sel_wh'").get();
    assert.equal(Number(cfgAfter.unauth_fail_count_1h), 1);

    // 4. Oversized >64KB on MoMo IPN -> 413
    const bigMomo = await sellerMomoWebhookPost({
      params: { sellerId: 'sel_wh' },
      request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/momo/seller/sel_wh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pad: 'm'.repeat(70000) }),
      }),
      env,
    } as any);
    assert.equal(bigMomo.status, 413);
  });

  // ==================== P2.3: Billing Cron & Queue Worker Contracts ====================
  await test('P2.3: billing-sweep-cron.yml fails non-zero when CRON_SECRET missing; Queue Worker enables traces & advertises RESUME_EXPIRE_RECOMPUTE', () => {
    const cronYml = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'billing-sweep-cron.yml'), 'utf8');
    assert.ok(!cronYml.includes('exit 0'), 'billing-sweep-cron.yml must not silently exit 0 when CRON_SECRET missing');
    assert.ok(cronYml.includes('exit 1'));

    const qToml = fs.readFileSync(path.join(REPO_ROOT, 'wrangler.queue.toml'), 'utf8');
    assert.ok(qToml.includes('[observability.traces]') && qToml.includes('enabled = true'));

    const qWorker = fs.readFileSync(path.join(REPO_ROOT, 'workers', 'scam-sync-worker.ts'), 'utf8');
    assert.ok(qWorker.includes('supports_resume_expire_recompute: true'));
  });

  // ==================== P3.1: GET /api/stats Privacy ====================
  await test('P3.1: GET /api/stats removes client_ip from publicly cached JSON response', async () => {
    const res = await statsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/stats', {
        headers: { 'cf-connecting-ip': '203.0.113.42' },
      }),
      env: {},
      waitUntil: () => {},
    } as any);
    assert.equal(res.status, 200);
    const json: any = await res.json();
    assert.equal('client_ip' in json, false, 'Public cached /api/stats must never expose client_ip');
  });

  // ==================== P3.2: Game Icon Cache, LCP Cleanup & Admin SEO Lockdown ====================
  await test('P3.2: Static game icon caches via waitUntil; brand_loader_logo.jpg & logo.png removed; _routes.json, index.html & _worker.ts SEO verified', async () => {
    // Non-exempt legacy game icon returns 410 when ENABLE_LEGACY_GAME_PORTAL is unset; commercial physical-default stays 200
    const goneIconRes = await gameIconGet({
      request: new Request('https://universal-mall-shop.pages.dev/game_icons/sample-game.webp'),
      params: { file: 'sample-game.webp' },
      env: {
        ASSETS: {
          fetch: async () =>
            new Response(new Uint8Array([82, 73, 70, 70]), {
              status: 200,
              headers: { 'Content-Type': 'image/webp' },
            }),
        },
      },
      waitUntil: () => {},
    });
    assert.equal(goneIconRes.status, 410);

    // Verify static asset fallback in functions/game_icons/[file].ts returns cacheable headers when legacy flag enabled
    let waited = 0;
    const iconRes = await gameIconGet({
      request: new Request('https://universal-mall-shop.pages.dev/game_icons/sample-game.webp'),
      params: { file: 'sample-game.webp' },
      env: {
        ENABLE_LEGACY_GAME_PORTAL: 'true',
        ASSETS: {
          fetch: async () =>
            new Response(new Uint8Array([82, 73, 70, 70]), {
              status: 200,
              headers: { 'Content-Type': 'image/webp' },
            }),
        },
      },
      waitUntil: () => { waited += 1; },
    });
    assert.equal(iconRes.status, 200);
    assert.equal(iconRes.headers.get('x-icon-source'), 'static-asset');
    assert.ok((iconRes.headers.get('cache-control') || '').includes('s-maxage=604800'));

    // Verify bloated/duplicate files deleted
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'public', 'brand_loader_logo.jpg')), false);
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'public', 'logo.png')), false);
    assert.equal(fs.existsSync(path.join(REPO_ROOT, 'public', 'logo.webp')), true);

    // Verify _routes.json excludes /logo.webp and lets Worker handle /robots.txt
    const routesJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public', '_routes.json'), 'utf8'));
    assert.ok(routesJson.exclude.includes('/logo.webp'));
    assert.ok(!routesJson.exclude.includes('/robots.txt'));

    // Verify index.html LCP & hreflang="en"
    const idxHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    assert.ok(!idxHtml.includes('brand_loader_logo.jpg'), 'index.html must not preload/reference brand_loader_logo.jpg');
    assert.ok(!idxHtml.includes('setTimeout(hidePreloader, 600)'), 'index.html must not artificially delay preloader 600ms');
    assert.ok(idxHtml.includes('hreflang="en"'), 'index.html must include hreflang="en"');

    // Verify _worker.ts Admin robots.txt Disallow, X-Robots-Tag noindex, and bidirectional hreflang
    const workerSrc = fs.readFileSync(path.join(REPO_ROOT, 'functions', '_worker.ts'), 'utf8');
    assert.ok(workerSrc.includes("const adminRobots = 'User-agent: *\\nDisallow: /\\n'"));
    assert.ok(workerSrc.includes("'X-Robots-Tag': 'noindex, nofollow'"));
    assert.ok(workerSrc.includes('hreflang="en"'));
  });

  console.log(`\n=== Cloudflare Audit P0/P1/P2 Remediation Suite: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
