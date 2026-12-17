/**
 * Post-Audit Remediation Suite for 73afb96 & 2981b5b (Anti P1–P2 + Koda §1–§5)
 * Runs 100% on isolated in-memory node:sqlite (ZERO production touches).
 *
 * Covers:
 * - T1.1–T1.7: Anti P1 #1 + Koda §2 — Pay-Core 4-phase durable crash recovery, SOLD->RESERVED rollback,
 *              ambiguous post-commit error (no refund), Phase 4 HOLD idempotency, PAYING_CORE cross-path guards.
 * - T2.1–T2.4: Anti P1 #2 — Shipping Webhook concurrent dedup, separated replay, order sync failure -> HTTP 500 -> retry convergence,
 *              monotonic status ranking (never downgrade DELIVERED).
 * - T3.1–T3.4: Anti P1 #3 — Queue Worker atomic lease claim, concurrent resume contention, max_attempts cap + 0 duplicate queue sends,
 *              expired lease takeover + stale checkpoint rejection, CI workflow ordering.
 * - T4.1–T4.4: Anti P2 + Koda §3 — Zero D1 writes on concurrent P2P GET listings/detail, cron sweep expiration,
 *              per-user 429 rate limits (listing/offer/media), Scam Risk phone/bank/BLOCKED rejection, SUPER_ADMIN config lock.
 * - T5.1–T5.3: Koda §1, §4 & §5 — deploy-all.mjs DIRTY markers, test_hau_kiem_a3f59aa comment fix,
 *              sync.ts membersSyncMeta/sepayTxSyncMeta, Shadow Fight search suggestion + /api/products/:id fix.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import { onRequestPost as payCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';
import { onRequestPost as gatewayInitPost } from '../../functions/api/seller-orders/multi/[id]/gateway-init';
import { onRequestPost as verifySepayPost } from '../../functions/api/seller-orders/multi/[id]/verify-sepay';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { onRequestPost as shippingWebhookPost } from '../../functions/api/webhooks/shipping/[carrier]';
import {
  ensureScamRiskTables,
  executeExpireRecomputeJob,
  hashNormalizedIdentifier,
  normalizeScamIdentifier,
  processScamRiskQueueBatch,
  resumeExpireRecomputeJob,
} from '../../functions/services/scam_risk_service';
import { handlePeerMarketRequest } from '../../functions/api/peer-market/_router';
import { handleAdminPeerMarketRequest } from '../../functions/api/admin/peer-market/[[path]]';
import {
  resetPeerMarketSchemaReadyForTests,
  runPeerMarketExpirationSweep,
} from '../../functions/services/peer_trade_service';
import { onRequestPost as billingSweepPost } from '../../functions/api/cron/billing-sweep';
import { onRequestGet as syncGet } from '../../functions/api/sync';
import { searchUnified } from '../../functions/services/search_service';
import { onRequestGet as productIdGet } from '../../functions/api/products/[id]';

const REPO_ROOT = process.cwd();
const JWT_SECRET = 'synthetic_post_audit_jwt_secret_32bytes_2026';
const CODE_KEY = 'synthetic_post_audit_code_key_32bytes_2026';
const PEPPER_SALT = 'synthetic_post_audit_pepper_salt_32bytes_2026';
const SHIPPING_SECRET = 'synthetic_post_audit_ship_secret_2026';
const CRON_SECRET = 'synthetic_post_audit_cron_secret_32bytes_2026';

const MIGRATION_0075_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'functions', 'migrations', '0075_peer_direct_market_v1.sql'),
  'utf8'
);
const MIGRATION_0076_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'functions', 'migrations', '0076_post_audit_durability.sql'),
  'utf8'
);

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
    console.error('    ', err?.stack || err?.message || err);
  }
}

async function computeSha256(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function mintSessionToken(memberId: string): Promise<string> {
  const payload = btoa(JSON.stringify({ sub: memberId, iat: Math.floor(Date.now() / 1000) }))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(JWT_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `${payload}.${sig}`;
}

interface SqliteAdapterOptions {
  onStatement?: (sql: string, args: any[]) => void | Promise<void>;
  afterBatchCommit?: (sqls: string[]) => void;
  trackWrites?: string[];
}

function createSqliteD1(opts: SqliteAdapterOptions = {}) {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT DEFAULT 'MEMBER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      session_token TEXT,
      admin_scopes TEXT DEFAULT '',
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
      fraud_banned INTEGER DEFAULT 0,
      reject_reason TEXT DEFAULT NULL,
      pending_balance_core INTEGER DEFAULT 0,
      available_balance_core INTEGER DEFAULT 0,
      withdrawn_balance_core INTEGER DEFAULT 0,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      name TEXT,
      game_slug TEXT DEFAULT '',
      game_name TEXT DEFAULT '',
      category_name TEXT DEFAULT '',
      description TEXT DEFAULT '',
      price_core INTEGER DEFAULT 0,
      original_price_core INTEGER DEFAULT 0,
      product_type TEXT DEFAULT 'digital',
      fulfillment_mode TEXT DEFAULT 'AUTO_VAULT',
      is_affiliate INTEGER DEFAULT 0,
      origin_product_id TEXT DEFAULT NULL,
      cover_url TEXT DEFAULT '',
      images_json TEXT DEFAULT '[]',
      stock_quantity INTEGER DEFAULT 10,
      status TEXT DEFAULT 'APPROVED',
      is_paused INTEGER DEFAULT 0,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_codes (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      product_id TEXT,
      code_encrypted TEXT,
      code_hash TEXT,
      status TEXT DEFAULT 'IN_STOCK',
      order_id TEXT DEFAULT NULL,
      sold_at TEXT DEFAULT NULL,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT NOT NULL,
      total_amount_core INTEGER NOT NULL,
      subtotal_core INTEGER DEFAULT 0,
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
      order_code TEXT,
      parent_order_id TEXT,
      seller_id TEXT,
      buyer_member_id TEXT,
      product_id TEXT,
      product_name TEXT,
      product_type TEXT DEFAULT 'digital',
      fulfillment_mode TEXT DEFAULT 'AUTO_VAULT',
      price_core INTEGER DEFAULT 0,
      discount_core INTEGER DEFAULT 0,
      platform_discount_core INTEGER DEFAULT 0,
      platform_voucher_code TEXT DEFAULT NULL,
      voucher_code TEXT DEFAULT NULL,
      code_id TEXT DEFAULT NULL,
      reserved_code_id TEXT DEFAULT NULL,
      pending_manual_code INTEGER DEFAULT 0,
      sepay_transaction_id TEXT DEFAULT NULL,
      affiliate_wholesale_reserved_core INTEGER DEFAULT 0,
      delivered_code TEXT DEFAULT NULL,
      delivered_at TEXT DEFAULT NULL,
      tracking_code TEXT DEFAULT NULL,
      shipping_carrier TEXT DEFAULT NULL,
      shipping_address TEXT DEFAULT NULL,
      fulfillment_note TEXT DEFAULT NULL,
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
      member_email TEXT DEFAULT '',
      order_id TEXT,
      type TEXT,
      status TEXT,
      amount INTEGER DEFAULT 0,
      balance_before INTEGER DEFAULT 0,
      balance_after INTEGER DEFAULT 0,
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
    CREATE TABLE voucher_redemptions (
      id TEXT PRIMARY KEY,
      voucher_id TEXT,
      code TEXT,
      member_id TEXT,
      order_id TEXT,
      discount_amount INTEGER DEFAULT 0,
      slot_no INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE orders (
      id TEXT PRIMARY KEY,
      order_code TEXT,
      member_id TEXT DEFAULT '',
      buyer_email TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING',
      payment_status TEXT DEFAULT 'PAID',
      shipping_status TEXT DEFAULT 'PENDING',
      tracking_code TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now')),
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
    CREATE TABLE scam_expire_recompute_jobs (
      id TEXT PRIMARY KEY,
      report_id TEXT NOT NULL UNIQUE,
      id_hash TEXT NOT NULL,
      id_type TEXT NOT NULL,
      source TEXT NOT NULL,
      audit_log_id TEXT NOT NULL,
      actor_id TEXT DEFAULT NULL,
      actor_name TEXT DEFAULT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
      target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
      completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
      failed_sellers_json TEXT NOT NULL DEFAULT '[]',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT DEFAULT NULL
    );
    CREATE TABLE seller_sepay_configs (
      seller_id TEXT PRIMARY KEY,
      is_enabled INTEGER DEFAULT 0,
      webhook_key_hash TEXT DEFAULT '',
      bank_name TEXT DEFAULT '',
      account_number TEXT DEFAULT '',
      account_holder TEXT DEFAULT '',
      api_token_encrypted TEXT DEFAULT ''
    );
    CREATE TABLE sepay_transactions (
      id TEXT PRIMARY KEY,
      transaction_id TEXT,
      gateway TEXT,
      account_number TEXT,
      amount_in INTEGER DEFAULT 0,
      transaction_content TEXT,
      member_id TEXT,
      order_id TEXT,
      status TEXT,
      note TEXT,
      created_at TEXT DEFAULT (datetime('now'))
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
    CREATE TABLE store_products (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      game_slug TEXT,
      game_name TEXT,
      description TEXT DEFAULT '',
      original_price INTEGER DEFAULT 0,
      current_price INTEGER DEFAULT 0,
      discount_percent INTEGER DEFAULT 0,
      stock_quantity INTEGER DEFAULT 0,
      sold_count INTEGER DEFAULT 0,
      cover_image_url TEXT DEFAULT '',
      game_icon_url TEXT DEFAULT '',
      seller_id TEXT DEFAULT NULL,
      category TEXT DEFAULT 'pack',
      category_label TEXT DEFAULT '',
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE product_reviews (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      rating INTEGER DEFAULT 5,
      status TEXT DEFAULT 'approved'
    );
    CREATE TABLE products (
      id TEXT PRIMARY KEY,
      slug TEXT,
      title TEXT
    );
    CREATE TABLE games (
      id TEXT PRIMARY KEY,
      name TEXT,
      slug TEXT,
      publisher TEXT,
      rating REAL DEFAULT 5,
      icon_url TEXT
    );
    CREATE TABLE chat_conversations (
      id TEXT PRIMARY KEY,
      channel_type TEXT NOT NULL,
      buyer_member_id TEXT,
      seller_id TEXT,
      subject TEXT,
      status TEXT DEFAULT 'OPEN',
      last_message_at TEXT,
      last_message_preview TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE chat_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_member_id TEXT,
      sender_role TEXT,
      message_type TEXT DEFAULT 'TEXT',
      body TEXT,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE ip_rate_limits (
      ip_address TEXT NOT NULL,
      action_type TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 1,
      locked_until INTEGER DEFAULT 0,
      last_attempt INTEGER NOT NULL,
      PRIMARY KEY (ip_address, action_type)
    );
  `);

  raw.exec(MIGRATION_0075_SQL);
  raw.exec(MIGRATION_0076_SQL);

  const recordIfWrite = (sql: string) => {
    if (!opts.trackWrites) return;
    const trimmed = sql.trim().toUpperCase();
    if (/^(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP)\b/.test(trimmed)) {
      opts.trackWrites.push(sql.trim().slice(0, 120));
    }
  };

  let txQueue = Promise.resolve();
  function prepare(sql: string) {
    let bound: any[] = [];
    const stmt: any = {
      sql,
      bind(...args: any[]) {
        bound = args.map((v) => (v === undefined ? null : v));
        return stmt;
      },
      async first<T = any>() {
        if (opts.onStatement) await opts.onStatement(sql, bound);
        const row = raw.prepare(sql).get(...bound);
        return (row ?? null) as T | null;
      },
      async all<T = any>() {
        if (opts.onStatement) await opts.onStatement(sql, bound);
        const results = raw.prepare(sql).all(...bound) as T[];
        return { results, success: true, meta: { rows_read: results.length } };
      },
      async run() {
        recordIfWrite(sql);
        if (opts.onStatement) await opts.onStatement(sql, bound);
        const info = raw.prepare(sql).run(...bound);
        return {
          success: true,
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
    return stmt;
  }

  const db = {
    prepare,
    async exec(sql: string) {
      recordIfWrite(sql);
      raw.exec(sql);
      return { count: 1, duration: 1 };
    },
    async batch(stmts: any[]) {
      const prev = txQueue;
      let release!: () => void;
      txQueue = new Promise<void>((r) => {
        release = r;
      });
      await prev;
      try {
        const results: any[] = [];
        const batchSqls = stmts.map((s) => String(s?.sql || ''));
        raw.exec('BEGIN IMMEDIATE');
        try {
          for (const st of stmts) {
            results.push(await st.run());
          }
          raw.exec('COMMIT');
        } catch (err) {
          try {
            raw.exec('ROLLBACK');
          } catch {}
          throw err;
        }
        if (opts.afterBatchCommit) {
          opts.afterBatchCommit(batchSqls);
        }
        return results;
      } finally {
        release();
      }
    },
  } as unknown as D1Database;

  return { db, raw };
}

async function seedPayCoreOrder(raw: DatabaseSync, opts: {
  parentId?: string;
  childId?: string;
  codeId?: string;
  balance?: number;
  price?: number;
  codeStatus?: string;
  parentStatus?: string;
  expiresAt?: string;
  voucherCode?: string | null;
  voucherDiscount?: number;
} = {}) {
  const parentId = opts.parentId || 'pord_1';
  const childId = opts.childId || 'sord_1';
  const codeId = opts.codeId || 'sc_1';
  const balance = opts.balance ?? 200;
  const price = opts.price ?? 100;
  const voucherDiscount = opts.voucherDiscount ?? 0;
  const total = Math.max(0, price - voucherDiscount);
  const buyerTok = await mintSessionToken('mem_buyer');
  const enc = await encryptCode('VIP-CODE-2026-TEST', CODE_KEY);

  raw.prepare(`INSERT OR REPLACE INTO members (id, username, email, display_name, role, status, balance, session_token) VALUES ('mem_buyer', 'buyer1', 'buyer@example.com', 'Buyer One', 'MEMBER', 'ACTIVE', ?, ?)`).run(balance, buyerTok);
  raw.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`).run();
  raw.prepare(`INSERT OR REPLACE INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_1', 'mem_seller', 'Shop One', 'shop-one', 'ACTIVE')`).run();
  raw.prepare(`INSERT OR REPLACE INTO seller_products (id, seller_id, name, product_type, fulfillment_mode, status) VALUES ('prod_1', 'sel_1', 'VIP Pack', 'digital', 'AUTO_VAULT', 'APPROVED')`).run();
  raw.prepare(`INSERT OR REPLACE INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, order_id) VALUES (?, 'sel_1', 'prod_1', ?, 'hash_1', ?, ?)`).run(
    codeId,
    enc,
    opts.codeStatus || 'RESERVED',
    childId
  );
  raw.prepare(`INSERT OR REPLACE INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount_core, subtotal_core, platform_voucher_code, platform_discount_core, payment_channel, status, expires_at) VALUES (?, 'P-ORD-1', 'mem_buyer', ?, ?, ?, ?, 'CORE', ?, ?)`).run(
    parentId,
    total,
    price,
    opts.voucherCode ?? null,
    voucherDiscount,
    opts.parentStatus || 'PENDING_PAYMENT',
    opts.expiresAt || '2099-01-01T00:00:00.000Z'
  );
  raw.prepare(`INSERT OR REPLACE INTO seller_orders (id, order_code, parent_order_id, seller_id, buyer_member_id, product_id, product_name, product_type, fulfillment_mode, price_core, platform_discount_core, platform_voucher_code, code_id, reserved_code_id, status, expires_at) VALUES (?, 'S-ORD-1', ?, 'sel_1', 'mem_buyer', 'prod_1', 'VIP Pack', 'digital', 'AUTO_VAULT', ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?)`).run(
    childId,
    parentId,
    total,
    voucherDiscount,
    opts.voucherCode ?? null,
    codeId,
    codeId,
    opts.expiresAt || '2099-01-01T00:00:00.000Z'
  );
  if (opts.voucherCode) {
    raw.prepare(`INSERT OR REPLACE INTO vouchers (id, code, discount_type, discount_value, usage_limit, usage_count, is_active) VALUES ('v_1', ?, 'fixed', ?, 10, 1, 1)`).run(
      opts.voucherCode,
      voucherDiscount
    );
  }
  return { buyerTok, parentId, childId, codeId };
}

async function run() {
  console.log('\n=== Post-Audit 73afb96 & 2981b5b Comprehensive Remediation Suite ===\n');

  // ==================== T1: Anti P1 #1 + Koda §2 — Pay-Core Durable Crash Recovery ====================
  await test('T1.1: Pay-Core recovers cleanly from stale Phase 1 LOCKED crash (0 Core deducted -> retry settles once)', async () => {
    const { db, raw } = createSqliteD1();
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, { parentStatus: 'PAYING_CORE', balance: 200, price: 100 });
    raw.prepare(`INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, lease_expires_at) VALUES ('cpay_stale_lock', ?, 'mem_buyer', 100, 'LOCKED', '2020-01-01T00:00:00.000Z')`).run(parentId);

    const res = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.success, true);
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 100);
    assert.equal((raw.prepare("SELECT status FROM seller_parent_orders WHERE id=?").get(parentId) as any).status, 'PAID');
    assert.equal((raw.prepare("SELECT status FROM seller_codes WHERE id='sc_1'").get() as any).status, 'SOLD');
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM seller_ledger WHERE order_id='sord_1' AND type='HOLD'").get() as any).c, 1);
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM seller_core_payment_attempts WHERE parent_order_id=? AND status='SETTLED'").get(parentId) as any).c, 1);
  });

  await test('T1.2: Pay-Core Phase 2 insufficient balance aborts atomic debit batch (0 debit, voucher released, parent reset PENDING_PAYMENT)', async () => {
    let drainAfterPhase1 = true;
    let rawRef!: DatabaseSync;
    const { db, raw } = createSqliteD1({
      afterBatchCommit(sqls) {
        if (drainAfterPhase1 && sqls.some((s) => s.includes('INSERT INTO seller_core_payment_attempts'))) {
          drainAfterPhase1 = false;
          // Drain wallet AFTER Phase 1 commits and BEFORE Phase 2 atomic debit batch begins!
          rawRef.prepare("UPDATE members SET balance = 40 WHERE id = 'mem_buyer'").run();
        }
      },
    });
    rawRef = raw;
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, { balance: 200, price: 100, voucherCode: 'PLAT10', voucherDiscount: 10 });

    const res = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(res.status, 409);
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 40);
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM wallet_transactions").get() as any).c, 0);
    assert.equal((raw.prepare("SELECT status FROM seller_parent_orders WHERE id=?").get(parentId) as any).status, 'PENDING_PAYMENT');
    assert.equal((raw.prepare("SELECT status FROM seller_core_payment_attempts WHERE parent_order_id=?").get(parentId) as any).status, 'COMPENSATED');
  });

  await test('T1.3: Pay-Core recovers from stale Phase 2 DEBITED crash without double-debiting buyer wallet', async () => {
    const { db, raw } = createSqliteD1();
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, { parentStatus: 'PAYING_CORE', balance: 100, price: 100 });
    raw.prepare(`INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, debited_at, lease_expires_at) VALUES ('cpay_stale_debited', ?, 'mem_buyer', 100, 'DEBITED', '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')`).run(parentId);
    raw.prepare(`INSERT INTO wallet_transactions (id, member_id, order_id, type, status, amount, note) VALUES ('wtx_core_debit_cpay_stale_debited', 'mem_buyer', ?, 'PURCHASE', 'COMPLETED', -100, 'Prior debit')`).run(parentId);

    const res = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(res.status, 200);
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 100, 'MUST NOT debit a second time');
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM wallet_transactions WHERE type='PURCHASE'").get() as any).c, 1);
    assert.equal((raw.prepare("SELECT status FROM seller_parent_orders WHERE id=?").get(parentId) as any).status, 'PAID');
    assert.equal((raw.prepare("SELECT status FROM seller_codes WHERE id='sc_1'").get() as any).status, 'SOLD');
    assert.equal((raw.prepare("SELECT status FROM seller_core_payment_attempts WHERE id='cpay_stale_debited'").get() as any).status, 'SETTLED');
  });

  await test('T1.4: Pay-Core Phase 3 fault after SOLD rolls back SOLD->RESERVED + refunds Core once + AND status=RESERVED blocks tampered code', async () => {
    let failOnParentPaid = true;
    const { db, raw } = createSqliteD1({
      onStatement(sql) {
        if (failOnParentPaid && sql.includes('UPDATE seller_parent_orders') && sql.includes("status = 'PAID'")) {
          failOnParentPaid = false;
          throw new Error('INJECTED_PHASE3_MID_BATCH_FAILURE');
        }
      },
    });
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, { balance: 200, price: 100 });

    const resFail = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(resFail.status, 500);
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 200, 'Core must be refunded once');
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM wallet_transactions WHERE type='ORDER_REFUND'").get() as any).c, 1);
    assert.equal((raw.prepare("SELECT status FROM seller_codes WHERE id='sc_1'").get() as any).status, 'RESERVED', 'Code must remain/revert to RESERVED');
    assert.equal((raw.prepare("SELECT status FROM seller_parent_orders WHERE id=?").get(parentId) as any).status, 'PENDING_PAYMENT');
    assert.equal((raw.prepare("SELECT status FROM seller_core_payment_attempts WHERE parent_order_id=?").get(parentId) as any).status, 'COMPENSATED');

    // Koda §2: If code status was tampered from RESERVED to AVAILABLE, AND status='RESERVED' blocks claiming it -> rolls back cleanly
    raw.prepare("UPDATE seller_codes SET status = 'AVAILABLE' WHERE id = 'sc_1'").run();
    const resTampered = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.ok(resTampered.status >= 400);
    assert.equal((raw.prepare("SELECT status FROM seller_codes WHERE id='sc_1'").get() as any).status, 'AVAILABLE', 'Must NOT overwrite non-RESERVED code to SOLD');
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 200, 'Buyer must not lose Core');
  });

  await test('T1.5: Pay-Core Phase 4 HOLD failure returns 500 without refunding; retry records HOLD exactly once and settles', async () => {
    let failLedgerOnce = true;
    const { db, raw } = createSqliteD1({
      onStatement(sql) {
        if (failLedgerOnce && sql.includes('INSERT INTO seller_ledger')) {
          failLedgerOnce = false;
          throw new Error('INJECTED_PHASE4_HOLD_LEDGER_FAIL');
        }
      },
    });
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, { balance: 200, price: 100 });

    const res1 = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(res1.status, 500);
    const j1: any = await res1.json();
    assert.equal(j1.code, 'HOLD_LEDGER_RETRY_REQUIRED');
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 100, 'MUST NOT refund after code delivered');
    assert.equal((raw.prepare("SELECT status FROM seller_parent_orders WHERE id=?").get(parentId) as any).status, 'PAID');
    assert.equal((raw.prepare("SELECT status FROM seller_core_payment_attempts WHERE parent_order_id=?").get(parentId) as any).status, 'FULFILLED');

    // Retry after DB recovers -> finishes HOLD once -> 200 SETTLED
    const res2 = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(res2.status, 200);
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM seller_ledger WHERE order_id='sord_1' AND type='HOLD'").get() as any).c, 1);
    assert.equal((raw.prepare("SELECT status FROM seller_core_payment_attempts WHERE parent_order_id=?").get(parentId) as any).status, 'SETTLED');
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 100);
  });

  await test('T1.6: Pay-Core ambiguous Phase 3 error AFTER D1 actually committed NEVER refunds and completes Phase 4 -> 200 OK', async () => {
    let throwAfterCommitOnce = true;
    const { db, raw } = createSqliteD1({
      afterBatchCommit(sqls) {
        if (throwAfterCommitOnce && sqls.some((s) => s.includes('UPDATE seller_parent_orders') && s.includes("status = 'PAID'"))) {
          throwAfterCommitOnce = false;
          throw new Error('AMBIGUOUS_NETWORK_RESET_AFTER_D1_COMMIT');
        }
      },
    });
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, { balance: 200, price: 100 });

    const res = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(res.status, 200, 'Must re-read committed PAID state and finish cleanly');
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM wallet_transactions WHERE type='ORDER_REFUND'").get() as any).c, 0, 'MUST NOT refund committed order');
    assert.equal((raw.prepare("SELECT balance FROM members WHERE id='mem_buyer'").get() as any).balance, 100);
    assert.equal((raw.prepare("SELECT status FROM seller_core_payment_attempts WHERE parent_order_id=?").get(parentId) as any).status, 'SETTLED');
    assert.equal((raw.prepare("SELECT COUNT(*) as c FROM seller_ledger WHERE order_id='sord_1' AND type='HOLD'").get() as any).c, 1);
  });

  await test('T1.7: Cross-path PAYING_CORE guards protect active pay-core orders from expiry, gateway-init (409) & verify-sepay (409)', async () => {
    const { db, raw } = createSqliteD1();
    const { buyerTok, parentId } = await seedPayCoreOrder(raw, {
      parentStatus: 'PAYING_CORE',
      expiresAt: '2020-01-01T00:00:00.000Z',
    });

    await checkAndExpireSellerOrdersD1(db);
    assert.equal((raw.prepare("SELECT status FROM seller_orders WHERE id='sord_1'").get() as any).status, 'PENDING_PAYMENT', 'Expiry sweep MUST skip PAYING_CORE parent orders');
    assert.equal((raw.prepare("SELECT status FROM seller_codes WHERE id='sc_1'").get() as any).status, 'RESERVED', 'Code MUST stay RESERVED while PAYING_CORE');

    const gwRes = await gatewayInitPost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/gateway-init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerTok}` },
        body: JSON.stringify({ provider: 'SEPAY' }),
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(gwRes.status, 409);

    const vsRes = await verifySepayPost({
      params: { id: parentId },
      request: new Request(`https://shop.test/api/seller-orders/multi/${parentId}/verify-sepay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerTok}` },
      }),
      env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
    } as any);
    assert.equal(vsRes.status, 409);
  });

  // ==================== T2: Anti P1 #2 — Shipping Webhook Atomic, Durable & Monotonic ====================
  await test('T2.1 & T2.2: Shipping webhook concurrent identical requests + separated duplicate replay dedup via shipping_webhook_events', async () => {
    const { db, raw } = createSqliteD1();
    raw.prepare(`INSERT INTO orders (id, order_code, shipping_status) VALUES ('ord_sh1', 'ORD-SH1', 'PENDING')`).run();
    raw.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, tracking_code, status) VALUES ('sord_sh1', 'SORD-SH1', 'sel_1', 'mem_buyer', 'prod_p', 'Phys', 'physical', 100, 'TRK-ATOMIC-1', 'PROCESSING')`).run();
    raw.prepare(`INSERT INTO shipping_orders (id, order_id, carrier, tracking_code, current_status, timeline_json) VALUES ('sh_a1', 'ord_sh1', 'GHTK', 'TRK-ATOMIC-1', 'CREATED', '[]')`).run();

    const env = { DB: db, SHIPPING_WEBHOOK_SECRET: SHIPPING_SECRET };
    const mkReq = (body: any) =>
      shippingWebhookPost({
        params: { carrier: 'GHTK' },
        request: new Request('https://shop.test/api/webhooks/shipping/GHTK', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': SHIPPING_SECRET },
          body: JSON.stringify(body),
        }),
        env,
      } as any);

    const evtA = { label_id: 'TRK-ATOMIC-1', status_id: 3, event_id: 'ghtk_evt_picked_1', reason: 'Picked up' };
    const [r1, r2] = await Promise.all([mkReq(evtA), mkReq(evtA)]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const [j1, j2]: any[] = [await r1.json(), await r2.json()];
    assert.equal([j1.idempotent, j2.idempotent].filter(Boolean).length, 1, 'Exactly one concurrent request must be idempotent=true');
    assert.equal(JSON.parse((raw.prepare("SELECT timeline_json FROM shipping_orders WHERE id='sh_a1'").get() as any).timeline_json).length, 1);

    // Event B arrives in between, then Event A is replayed -> MUST still be deduped!
    const evtB = { label_id: 'TRK-ATOMIC-1', status_id: 4, event_id: 'ghtk_evt_ofd_2', reason: 'Out for delivery' };
    const rB = await mkReq(evtB);
    assert.equal(rB.status, 200);
    assert.equal(((await rB.json()) as any).idempotent, false);

    const rAReplay = await mkReq(evtA);
    assert.equal(rAReplay.status, 200);
    assert.equal(((await rAReplay.json()) as any).idempotent, true, 'Separated duplicate Event A MUST be deduped');
    assert.equal(JSON.parse((raw.prepare("SELECT timeline_json FROM shipping_orders WHERE id='sh_a1'").get() as any).timeline_json).length, 2);
  });

  await test('T2.3 & T2.4: Shipping webhook returns HTTP 500 on order sync error -> retry converges; late event NEVER downgrades DELIVERED', async () => {
    let failSellerOrdersOnce = true;
    const { db, raw } = createSqliteD1({
      onStatement(sql) {
        if (failSellerOrdersOnce && sql.includes('UPDATE seller_orders')) {
          failSellerOrdersOnce = false;
          throw new Error('INJECTED_SELLER_ORDERS_SYNC_ERROR');
        }
      },
    });
    raw.prepare(`INSERT INTO orders (id, order_code, status, payment_status, shipping_status) VALUES ('ord_sh2', 'ORD-SH2', 'SHIPPING', 'PAID', 'PENDING')`).run();
    raw.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, product_type, price_core, tracking_code, status) VALUES ('sord_sh2', 'SORD-SH2', 'sel_1', 'mem_buyer', 'prod_p', 'Phys', 'physical', 100, 'TRK-ATOMIC-2', 'PROCESSING')`).run();
    raw.prepare(`INSERT INTO shipping_orders (id, order_id, carrier, tracking_code, current_status, timeline_json) VALUES ('sh_a2', 'ord_sh2', 'GHTK', 'TRK-ATOMIC-2', 'IN_TRANSIT', '[]')`).run();

    const env = { DB: db, SHIPPING_WEBHOOK_SECRET: SHIPPING_SECRET };
    const mkReq = (body: any) =>
      shippingWebhookPost({
        params: { carrier: 'GHTK' },
        request: new Request('https://shop.test/api/webhooks/shipping/GHTK', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': SHIPPING_SECRET },
          body: JSON.stringify(body),
        }),
        env,
      } as any);

    const deliveredPayload = { label_id: 'TRK-ATOMIC-2', status_id: 5, event_id: 'ghtk_deliv_99', reason: 'Delivered successfully' };
    const rFail = await mkReq(deliveredPayload);
    assert.equal(rFail.status, 500, 'Downstream order sync failure MUST return HTTP 500');
    assert.equal((raw.prepare("SELECT sync_status FROM shipping_webhook_events WHERE tracking_code='TRK-ATOMIC-2'").get() as any).sync_status, 'FAILED');
    assert.equal((raw.prepare("SELECT current_status FROM shipping_orders WHERE id='sh_a2'").get() as any).current_status, 'IN_TRANSIT', 'Batch rollback must preserve pre-error shipping_orders status');

    // Retry after DB recovers -> converges ALL tables atomically
    const rOk = await mkReq(deliveredPayload);
    assert.equal(rOk.status, 200);
    assert.equal((raw.prepare("SELECT sync_status FROM shipping_webhook_events WHERE tracking_code='TRK-ATOMIC-2'").get() as any).sync_status, 'PROCESSED');
    assert.equal((raw.prepare("SELECT current_status FROM shipping_orders WHERE id='sh_a2'").get() as any).current_status, 'DELIVERED');
    assert.equal((raw.prepare("SELECT shipping_status FROM orders WHERE id='ord_sh2'").get() as any).shipping_status, 'DELIVERED');
    assert.equal((raw.prepare("SELECT status FROM seller_orders WHERE id='sord_sh2'").get() as any).status, 'DELIVERED');

    // Out-of-order late IN_TRANSIT arrives AFTER DELIVERED -> NEVER downgrades!
    const latePayload = { label_id: 'TRK-ATOMIC-2', status_id: 4, event_id: 'ghtk_late_ofd_100', reason: 'Out for delivery (late)' };
    const rLate = await mkReq(latePayload);
    assert.equal(rLate.status, 200);
    const jLate: any = await rLate.json();
    assert.equal(jLate.downgrade_prevented, true);
    assert.equal(jLate.status, 'DELIVERED');
    assert.equal((raw.prepare("SELECT current_status FROM shipping_orders WHERE id='sh_a2'").get() as any).current_status, 'DELIVERED');
    assert.equal((raw.prepare("SELECT shipping_status FROM orders WHERE id='ord_sh2'").get() as any).shipping_status, 'DELIVERED');
    assert.equal((raw.prepare("SELECT status FROM seller_orders WHERE id='sord_sh2'").get() as any).status, 'DELIVERED');
  });

  // ==================== T3: Anti P1 #3 — Queue Worker Atomic Lease, Single Retry Path & CI Order ====================
  await test('T3.1 & T3.2: Queue Worker atomic lease blocks concurrent duplicate/resume, caps max_attempts, and makes 0 duplicate queue.send() calls', async () => {
    let failLinkOnce = false;
    const { db, raw } = createSqliteD1({
      onStatement(sql) {
        if (failLinkOnce && sql.includes('FROM shop_identifier_links')) {
          throw new Error('PERSISTENT_LINK_LOOKUP_FAIL');
        }
      },
    });
    await ensureScamRiskTables(db);
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_q1', 'mem_s1', 'Shop Q1', 'shop-q1', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO shop_identifier_links (id, seller_id, id_type, id_hash) VALUES ('lnk_1', 'sel_q1', 'PHONE', 'hash_q1')`).run();

    // Job 1: Pre-locked active lease -> concurrent resume & queue delivery get contested=true
    raw.prepare(`INSERT INTO scam_expire_recompute_jobs (id, report_id, id_hash, id_type, source, audit_log_id, reason, status, phase, attempt_count, max_attempts, lease_token, lease_expires_at) VALUES ('job_locked', 'rep_locked', 'hash_q1', 'PHONE', 'MANUAL', 'aud_1', 'test', 'RUNNING', 'REASSESS', 1, 5, 'active_lease_tok', '2099-01-01T00:00:00.000Z')`).run();
    const resContested = await resumeExpireRecomputeJob({ db, jobId: 'job_locked' });
    assert.equal(resContested.contested, true);
    assert.equal((raw.prepare("SELECT attempt_count FROM scam_expire_recompute_jobs WHERE id='job_locked'").get() as any).attempt_count, 1);

    // Job 2: Persistent failure in queue consumer -> 0 duplicate SCAM_SYNC_QUEUE.send() calls, retries up to max_attempts=2 then acks exhausted
    failLinkOnce = true;
    raw.prepare(`INSERT INTO scam_expire_recompute_jobs (id, report_id, id_hash, id_type, source, audit_log_id, reason, status, phase, attempt_count, max_attempts) VALUES ('job_cap', 'rep_cap', 'hash_q1', 'PHONE', 'MANUAL', 'aud_2', 'test cap', 'PENDING', 'LINK_LOOKUP', 0, 2)`).run();

    let sendCalls = 0;
    const env: any = {
      DB: db,
      PEPPER_SALT,
      SCAM_SYNC_QUEUE: {
        async send() {
          sendCalls++;
        },
      },
    };

    const mkMsg = (jobId: string) => {
      let acked = 0;
      let retried = 0;
      return {
        body: { type: 'RESUME_EXPIRE_RECOMPUTE' as const, jobId },
        ack() { acked++; },
        retry() { retried++; },
        get stats() { return { acked, retried }; },
      };
    };

    // Attempt 1 -> FAILED, attempt_count=1 < max_attempts=2 -> consumer calls msg.retry() and 0 queue.send()!
    const m1 = mkMsg('job_cap');
    await processScamRiskQueueBatch({ messages: [m1 as any] }, env);
    assert.equal(m1.stats.retried, 1);
    assert.equal(m1.stats.acked, 0);
    assert.equal(sendCalls, 0, 'Queue consumer MUST NEVER re-enqueue duplicate message via SCAM_SYNC_QUEUE.send()');

    // Attempt 2 -> hits max_attempts=2 -> exhausted=true -> consumer calls msg.ack() to halt infinite retries!
    const m2 = mkMsg('job_cap');
    await processScamRiskQueueBatch({ messages: [m2 as any] }, env);
    assert.equal(m2.stats.acked, 1, 'Exhausted job at max_attempts MUST ack and stop infinite retry');
    assert.equal(m2.stats.retried, 0);
    assert.equal(sendCalls, 0);
  });

  await test('T3.3 & T3.4: Expired lease takeover completes remaining shop; stale worker checkpoint rejected; CI workflow order verified', async () => {
    let stealLeaseOnCheckpoint = false;
    let rawRef!: DatabaseSync;
    const { db, raw } = createSqliteD1({
      onStatement(sql) {
        if (stealLeaseOnCheckpoint && sql.includes('UPDATE scam_expire_recompute_jobs') && sql.includes('WHERE id = ? AND lease_token = ?')) {
          stealLeaseOnCheckpoint = false;
          // Simulate newer worker taking over lease right before stale worker writes checkpoint
          rawRef.prepare("UPDATE scam_expire_recompute_jobs SET lease_token = 'newer_worker_lease', completed_seller_ids_json = '[\"sel_q2\"]' WHERE id = 'job_stale_cp'").run();
        }
      },
    });
    rawRef = raw;
    await ensureScamRiskTables(db);
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_q2', 'mem_s2', 'Shop Q2', 'shop-q2', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO shop_identifier_links (id, seller_id, id_type, id_hash) VALUES ('lnk_2', 'sel_q2', 'PHONE', 'hash_q2')`).run();

    // Expired lease takeover
    raw.prepare(`INSERT INTO scam_expire_recompute_jobs (id, report_id, id_hash, id_type, source, audit_log_id, reason, status, phase, target_seller_ids_json, attempt_count, max_attempts, lease_token, lease_expires_at) VALUES ('job_expired_lease', 'rep_exp_l', 'hash_q2', 'PHONE', 'MANUAL', 'aud_3', 'takeover', 'RUNNING', 'REASSESS', '["sel_q2"]', 1, 5, 'dead_worker_tok', '2020-01-01T00:00:00.000Z')`).run();
    const tookOver = await executeExpireRecomputeJob({ db, jobId: 'job_expired_lease', executionSource: 'queue' });
    assert.equal(tookOver.recompute_status, 'COMPLETED');
    assert.deepEqual(tookOver.completed_sellers, ['sel_q2']);

    // Stale worker loses lease before checkpoint write -> lease_lost=true, newer worker progress preserved!
    raw.prepare(`INSERT INTO scam_expire_recompute_jobs (id, report_id, id_hash, id_type, source, audit_log_id, reason, status, phase, target_seller_ids_json, attempt_count, max_attempts) VALUES ('job_stale_cp', 'rep_stale_cp', 'hash_q2', 'PHONE', 'MANUAL', 'aud_4', 'stale', 'PENDING', 'REASSESS', '["sel_q2"]', 0, 5)`).run();
    stealLeaseOnCheckpoint = true;
    const staleRes = await executeExpireRecomputeJob({ db, jobId: 'job_stale_cp', executionSource: 'queue' });
    assert.equal(staleRes.lease_lost, true, 'Stale worker must detect lease loss when WHERE id=? AND lease_token=? matches 0 rows');
    assert.equal((raw.prepare("SELECT lease_token FROM scam_expire_recompute_jobs WHERE id='job_stale_cp'").get() as any).lease_token, 'newer_worker_lease');

    // CI workflow order
    const wf = fs.readFileSync(path.join(REPO_ROOT, '.github', 'workflows', 'ci-deploy-pages.yml'), 'utf8');
    const idxD1 = wf.indexOf('Apply & Verify Shared D1 Schema');
    const idxQ = wf.indexOf('Deploy Scam Risk Queue Consumer Worker (wrangler.queue.toml)');
    const idxQH = wf.indexOf('Verify Scam Risk Queue Consumer Worker /health BEFORE Pages uploads');
    const idxShop = wf.indexOf('Deploy universal-mall-shop');
    assert.ok(idxD1 > 0 && idxQ > idxD1 && idxQH > idxQ && idxShop > idxQH);
  });

  // ==================== T4: Anti P2 + Koda §3 — Pilot P2P Hardening ====================
  await test('T4.1: 5 concurrent GET /api/peer-market/listings perform ZERO D1 writes; cron sweep expires stale offer & hold', async () => {
    resetPeerMarketSchemaReadyForTests();
    const writeLog: string[] = [];
    const { db, raw } = createSqliteD1({ trackWrites: writeLog });
    raw.prepare(`INSERT INTO members (id, username, display_name, role, status) VALUES ('m_s1', 's1', 'Seller 1', 'MEMBER', 'ACTIVE'), ('m_b1', 'b1', 'Buyer 1', 'MEMBER', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_p1', 'm_s1', 'Pilot 1', 'pilot-1', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO peer_listings (id, seller_member_id, seller_id, title, description, condition_code, price_vnd, area_label, delivery_options_json, images_json, status, active_trade_id) VALUES ('pl_1', 'm_s1', 'sel_p1', 'Console Cu', 'Nice', 'GOOD', 2000000, 'HN', '["MEETUP"]', '[]', 'RESERVED', 'pt_1'), ('pl_2', 'm_s1', 'sel_p1', 'Active Item', 'Nice', 'GOOD', 1000000, 'HN', '["MEETUP"]', '[]', 'ACTIVE', NULL)`).run();
    raw.prepare(`INSERT INTO peer_offers (id, listing_id, conversation_id, sender_member_id, recipient_member_id, offered_price_vnd, shipping_payer, delivery_method, hold_hours, expires_at, status) VALUES ('po_exp', 'pl_2', 'conv_1', 'm_b1', 'm_s1', 900000, 'MEETUP', 'MEETUP', 24, '2020-01-01T00:00:00.000Z', 'PENDING'), ('po_acc', 'pl_1', 'conv_1', 'm_b1', 'm_s1', 1900000, 'MEETUP', 'MEETUP', 24, '2099-01-01T00:00:00.000Z', 'ACCEPTED')`).run();
    raw.prepare(`INSERT INTO peer_trades (id, trade_code, listing_id, accepted_offer_id, seller_member_id, seller_id, buyer_member_id, conversation_id, item_title_snapshot, item_condition_snapshot, item_area_snapshot, item_price_vnd, platform_fee_vnd, shipping_payer, delivery_method, hold_hours, hold_expires_at, locked_at, status) VALUES ('pt_1', 'PM-1', 'pl_1', 'po_acc', 'm_s1', 'sel_p1', 'm_b1', 'conv_1', 'Console Cu', 'GOOD', 'HN', 1900000, 0, 'MEETUP', 'MEETUP', 24, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z', 'RESERVED')`).run();

    // Warm schema check once, then clear writeLog and run 5 concurrent GETs + 1 detail GET
    const env = { DB: db, JWT_SECRET, PEPPER_SALT };
    await handlePeerMarketRequest({ request: new Request('https://shop.test/api/peer-market/listings'), env }, ['listings']);
    writeLog.length = 0;

    const responses = await Promise.all([
      ...Array.from({ length: 5 }, () =>
        handlePeerMarketRequest({ request: new Request('https://shop.test/api/peer-market/listings'), env }, ['listings'])
      ),
      handlePeerMarketRequest({ request: new Request('https://shop.test/api/peer-market/listings/pl_2'), env }, ['listings', 'pl_2']),
    ]);
    for (const r of responses) assert.equal(r.status, 200);
    assert.equal(writeLog.length, 0, `Public GETs MUST perform 0 D1 writes, got: ${JSON.stringify(writeLog)}`);

    // Controlled cron sweep expires stale offer & reopens stale hold!
    const sweepRes = await runPeerMarketExpirationSweep(db, { offerLimit: 50, tradeLimit: 20 });
    assert.equal(sweepRes.expired_offers, 1);
    assert.equal(sweepRes.expired_trades, 1);
    assert.equal((raw.prepare("SELECT status FROM peer_offers WHERE id='po_exp'").get() as any).status, 'EXPIRED');
    assert.equal((raw.prepare("SELECT status FROM peer_trades WHERE id='pt_1'").get() as any).status, 'EXPIRED');
    assert.equal((raw.prepare("SELECT status FROM peer_listings WHERE id='pl_1'").get() as any).status, 'ACTIVE');

    // Also verify billing-sweep.ts invokes peer_market_sweep when CRON_SECRET valid
    const cronRes = await billingSweepPost({
      request: new Request('https://shop.test/api/cron/billing-sweep', {
        method: 'POST',
        headers: { 'X-Cron-Secret': CRON_SECRET },
      }),
      env: { DB: db, CRON_SECRET },
    } as any);
    assert.equal(cronRes.status, 200);
    const cronJson: any = await cronRes.json();
    assert.equal(cronJson.peer_market_sweep?.ok, true);
  });

  await test('T4.2, T4.3 & T4.4: P2P 429 rate limits, Scam Risk phone/bank/BLOCKED screening, and SUPER_ADMIN-only pilot config', async () => {
    resetPeerMarketSchemaReadyForTests();
    const { db, raw } = createSqliteD1();
    await ensureScamRiskTables(db);
    const superTok = await mintSessionToken('m_super');
    const adminTok = await mintSessionToken('m_admin');
    const sellerTok = await mintSessionToken('m_sel');
    const buyerTok = await mintSessionToken('m_buy');
    const blockedSelTok = await mintSessionToken('m_sel_blk');

    raw.prepare(`INSERT INTO members (id, username, display_name, role, status, session_token) VALUES
      ('m_super', 'super1', 'Super Admin', 'SUPER_ADMIN', 'ACTIVE', ?),
      ('m_admin', 'admin1', 'Regular Admin', 'ADMIN', 'ACTIVE', ?),
      ('m_sel', 'sel1', 'Seller 1', 'MEMBER', 'ACTIVE', ?),
      ('m_buy', 'buy1', 'Buyer 1', 'MEMBER', 'ACTIVE', ?),
      ('m_sel_blk', 'selblk', 'Blocked Seller', 'MEMBER', 'ACTIVE', ?)
    `).run(superTok, adminTok, sellerTok, buyerTok, blockedSelTok);
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES
      ('sel_1', 'm_sel', 'Shop 1', 'shop-1', 'ACTIVE'),
      ('sel_blk', 'm_sel_blk', 'Blocked Shop', 'blocked-shop', 'ACTIVE')
    `).run();
    raw.prepare(`INSERT INTO shop_risk_assessments (seller_id, risk_tier, risk_score, hard_block_reason) VALUES ('sel_blk', 'BLOCKED', 100, 'SCAM_HISTORY')`).run();

    // Seed scam phone & bank account
    const normPhone = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: '0988111222' });
    assert.equal(normPhone.ok, true);
    const phoneHash = await hashNormalizedIdentifier(normPhone.normalizedValue, PEPPER_SALT);
    raw.prepare(`INSERT INTO scam_identifier_reports (id, id_type, id_hash, source, status, last_reported_at) VALUES ('rep_ph_1', 'PHONE', ?, 'MANUAL', 'REPORTED', '2026-12-05T00:00:00.000Z')`).run(phoneHash);

    const manageKey = 'wcg_pm_only_key_test_000000000000000000';
    const fullKey = 'wcg_admin_full_test_0000000000000000000';
    raw.prepare(`INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active) VALUES ('k_pm', 'PM Only', ?, 'wcg_pm••', 'PEER_MARKET_MANAGE', 1), ('k_full', 'Full', ?, 'wcg_fu••', 'ADMIN_FULL', 1)`).run(
      await computeSha256(manageKey),
      await computeSha256(fullKey)
    );

    const env = { DB: db, JWT_SECRET, PEPPER_SALT };

    // Koda §3.3: Ordinary ADMIN and PEER_MARKET_MANAGE-only key get 403 FORBIDDEN_SUPER_ADMIN_REQUIRED on POST /config
    const rAdminPut = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
          body: JSON.stringify({ enabled: true, allow_create: true }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(rAdminPut.status, 403);
    assert.equal(((await rAdminPut.json()) as any).error_code, 'FORBIDDEN_SUPER_ADMIN_REQUIRED');

    const rKeyPut = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': manageKey },
          body: JSON.stringify({ enabled: true, allow_create: true }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(rKeyPut.status, 403);
    assert.equal(((await rKeyPut.json()) as any).error_code, 'FORBIDDEN_SUPER_ADMIN_REQUIRED');

    // SUPER_ADMIN & ADMIN_FULL succeed
    const rFullPut = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': fullKey },
          body: JSON.stringify({ enabled: true, allow_create: true, pilot_seller_ids: ['sel_1', 'sel_blk'] }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(rFullPut.status, 200);

    const rSuperPut = await handleAdminPeerMarketRequest(
      {
        request: new Request('https://admin.test/api/admin/peer-market/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superTok}` },
          body: JSON.stringify({ enabled: true, allow_create: true, pilot_seller_ids: ['sel_1', 'sel_blk'] }),
        }),
        env,
      },
      ['config']
    );
    assert.equal(rSuperPut.status, 200);

    // Koda §3.2: BLOCKED shop rejected 403 SHOP_RISK_BLOCKED
    const rBlockedShop = await handlePeerMarketRequest(
      {
        request: new Request('https://shop.test/api/peer-market/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${blockedSelTok}` },
          body: JSON.stringify({ title: 'Clean Title', description: 'Good', price_vnd: 100000, area_label: 'Q1', status: 'ACTIVE' }),
        }),
        env,
      },
      ['listings']
    );
    assert.equal(rBlockedShop.status, 403);
    assert.equal(((await rBlockedShop.json()) as any).error_code, 'SHOP_RISK_BLOCKED');

    // Koda §3.2: Listing with reported scammer phone rejected 400 SCAM_IDENTIFIER_MATCH
    const rScamPhone = await handlePeerMarketRequest(
      {
        request: new Request('https://shop.test/api/peer-market/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ title: 'May game gia re', description: 'Lien he zalo 0988 111 222 gap', price_vnd: 100000, area_label: 'Q1', status: 'ACTIVE' }),
        }),
        env,
      },
      ['listings']
    );
    assert.equal(rScamPhone.status, 400);
    assert.equal(((await rScamPhone.json()) as any).error_code, 'SCAM_IDENTIFIER_MATCH');

    // Koda §3.2: Fail-closed 503 when phone present & PEPPER_SALT missing
    const rNoPepper = await handlePeerMarketRequest(
      {
        request: new Request('https://shop.test/api/peer-market/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ title: 'May game gia re', description: 'Call 0912345678', price_vnd: 100000, area_label: 'Q1', status: 'ACTIVE' }),
        }),
        env: { DB: db, JWT_SECRET },
      },
      ['listings']
    );
    assert.equal(rNoPepper.status, 503);
    assert.equal(((await rNoPepper.json()) as any).error_code, 'SCAM_SCREENING_UNAVAILABLE');

    // Koda §3.1: Rate limit 429 on listings (5/h -> 6th returns 429 + Retry-After)
    // Note: sellerTok already used 2 valid attempts above (rScamPhone & rNoPepper), create 3 more clean ones -> 6th hits 429!
    let activeListingId = '';
    for (let i = 0; i < 3; i++) {
      const rOk = await handlePeerMarketRequest(
        {
          request: new Request('https://shop.test/api/peer-market/listings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
            body: JSON.stringify({ title: `Clean Item #${i + 1}`, description: 'No phone here', price_vnd: 150000, area_label: 'Q1', status: 'ACTIVE' }),
          }),
          env,
        },
        ['listings']
      );
      assert.equal(rOk.status, 201);
      const j: any = await rOk.json();
      if (!activeListingId) activeListingId = j.listing.id;
    }
    const rLimitListing = await handlePeerMarketRequest(
      {
        request: new Request('https://shop.test/api/peer-market/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ title: 'Sixth Item Blocked', description: 'Too fast', price_vnd: 150000, area_label: 'Q1', status: 'ACTIVE' }),
        }),
        env,
      },
      ['listings']
    );
    assert.equal(rLimitListing.status, 429);
    assert.equal(((await rLimitListing.json()) as any).error_code, 'RATE_LIMITED');
    assert.ok(Number(rLimitListing.headers.get('Retry-After')) > 0);

    // Pre-fill offer bucket to 20 -> next offer hits 429!
    const nowSec = Math.floor(Date.now() / 1000);
    raw.prepare(`INSERT OR REPLACE INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt) VALUES ('usr:m_buy', 'PEER_CREATE_OFFER', 20, ?, ?)`).run(nowSec + 3600, nowSec);
    const rLimitOffer = await handlePeerMarketRequest(
      {
        request: new Request(`https://shop.test/api/peer-market/listings/${activeListingId}/offers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerTok}` },
          body: JSON.stringify({ offered_price_vnd: 140000, delivery_method: 'MEETUP', shipping_payer: 'MEETUP', shipping_fee_vnd: 0 }),
        }),
        env,
      },
      ['listings', activeListingId, 'offers']
    );
    assert.equal(rLimitOffer.status, 429);
    assert.equal(((await rLimitOffer.json()) as any).error_code, 'RATE_LIMITED');

    // Pre-fill media upload bucket to 30 -> next upload hits 429!
    raw.prepare(`INSERT OR REPLACE INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt) VALUES ('usr:m_sel', 'PEER_MEDIA_UPLOAD', 30, ?, ?)`).run(nowSec + 3600, nowSec);
    const rLimitMedia = await handlePeerMarketRequest(
      {
        request: new Request('https://shop.test/api/peer-market/media/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ data_url: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=' }),
        }),
        env,
      },
      ['media', 'upload']
    );
    assert.equal(rLimitMedia.status, 429);
    assert.equal(((await rLimitMedia.json()) as any).error_code, 'RATE_LIMITED');
  });

  // ==================== T5: Koda §1, §4 & §5 ====================
  await test('T5.1: deploy-all.mjs emits verbatim DIRTY markers, package.json wired, test_hau_kiem_a3f59aa comment fixed', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.scripts['deploy:all'], 'node scripts/deploy-all.mjs');

    const runCheck = spawnSync('node', ['scripts/deploy-all.mjs', '--check-dirty-only'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.equal(runCheck.status, 0);
    assert.match(runCheck.stdout, /DIRTY_PRE=\d+/);
    assert.match(runCheck.stdout, /DIRTY_WARNINGS=0/);
    assert.match(runCheck.stdout, /DIRTY_POST=\d+/);
    assert.match(runCheck.stdout, /DEPLOY_ALL_EXIT=0/);

    const testA3 = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'tests', 'test_hau_kiem_a3f59aa.ts'), 'utf8');
    const line23 = testA3.split(/\r?\n/)[22] || '';
    assert.ok(!line23.includes('key_system_master'), `Line 23 must not reference key_system_master: ${line23}`);
    assert.ok(line23.includes('ADMIN_FULL'));
  });

  await test('T5.2: GET /api/sync exposes membersSyncMeta & sepayTxSyncMeta without silent .catch swallow', async () => {
    const { db } = createSqliteD1({
      onStatement(sql) {
        if (sql.includes('FROM sepay_transactions')) {
          throw new Error('INJECTED_SEPAY_TX_ERR');
        }
      },
    });
    const res = await syncGet({
      request: new Request('https://admin.test/api/sync?nocache=1', {
        method: 'GET',
        headers: { 'X-Admin-Key': 'master_sync_secret_test_123456' },
      }),
      env: { DB: db, ADMIN_API_KEY: 'master_sync_secret_test_123456', JWT_SECRET },
    } as any);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.membersSyncMeta?.ok, true);
    assert.equal(body.sepayTxSyncMeta?.ok, false);
    assert.match(String(body.sepayTxSyncMeta?.error || ''), /INJECTED_SEPAY_TX_ERR/);
    assert.equal(body.sepayLogs, null, 'Failed sepay_transactions probe must return null, not silent empty array');
  });

  await test('T5.3: Shadow Fight search suggestion returns real price (9) & authoritative seller_codes stock (2) + /api/products/:id resolves store_products', async () => {
    const { db, raw } = createSqliteD1();
    // Stale mirror row in store_products (stock_quantity=0) + authoritative seller_products row with 2 IN_STOCK seller_codes
    raw.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_anh', 'mem_anh', 'anhlinh', 'anhlinh', 'ACTIVE')`).run();
    raw.prepare(`INSERT INTO store_products (id, title, game_slug, game_name, original_price, current_price, discount_percent, stock_quantity, sold_count, cover_image_url, is_active) VALUES ('sprod_1795767321621_14zva', 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle', 'shadow-fight-4-arena-vtc-game', 'Shadow Fight 4: Arena-VTC Game', 99, 9, 0, 0, 0, '/game_icons/shadow-fight-4-arena-vtc-game.webp', 1)`).run();
    raw.prepare(`INSERT INTO seller_products (id, seller_id, name, game_slug, game_name, price_core, original_price_core, product_type, fulfillment_mode, cover_url, status, is_paused) VALUES ('sprod_1795767321621_14zva', 'sel_anh', 'Shadow Fight 4: Arena-VTC Game VIP Giftcode Bundle', 'shadow-fight-4-arena-vtc-game', 'Shadow Fight 4: Arena-VTC Game', 9, 99, 'digital', 'AUTO_VAULT', '/game_icons/shadow-fight-4-arena-vtc-game.webp', 'APPROVED', 0)`).run();
    raw.prepare(`INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status) VALUES ('sc_sf_1', 'sel_anh', 'sprod_1795767321621_14zva', 'enc1', 'h1', 'IN_STOCK'), ('sc_sf_2', 'sel_anh', 'sprod_1795767321621_14zva', 'enc2', 'h2', 'IN_STOCK')`).run();

    const searchRes = await searchUnified(db, { q: 'Shadow', type: 'all' });
    assert.equal(searchRes.results.products.length, 1);
    const item = searchRes.results.products[0];
    assert.equal(item.priceCore, 9);
    assert.equal(item.current_price, 9);
    assert.equal(item.stockQuantity, 2, 'Authoritative seller_products IN_STOCK count must override stale store_products=0');
    assert.equal(item.stock_quantity, 2);
    assert.equal(item.seller_id, 'sel_anh');
    assert.equal(item.game_slug, 'shadow-fight-4-arena-vtc-game');

    const prodRes = await productIdGet({
      params: { id: 'sprod_1795767321621_14zva' },
      request: new Request('https://shop.test/api/products/sprod_1795767321621_14zva'),
      env: { DB: db },
    } as any);
    assert.equal(prodRes.status, 200);
    const prodJson: any = await prodRes.json();
    assert.equal(prodJson.success, true);
    assert.equal(prodJson.data.current_price, 9);
    assert.equal(prodJson.data.stock_quantity, 2);

    // Static contract check on UniversalMallView & ProductDetailModal
    const mallSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'mall', 'UniversalMallView.tsx'), 'utf8');
    const modalSrc = fs.readFileSync(path.join(REPO_ROOT, 'src', 'components', 'ProductDetailModal.tsx'), 'utf8');
    assert.ok(mallSrc.includes('onSelectProductById(String(prod.id))'), 'UniversalMallView dropdown must resolve full product / call onSelectProductById');
    assert.ok(!modalSrc.includes("if ('game_slug' in rawProduct && rawProduct.id)"), 'ProductDetailModal must not skip lookup when game_slug is camelCase');
    assert.ok(modalSrc.includes('rawAny.priceCore') && modalSrc.includes('rawAny.stockQuantity'));
  });

  console.log(`\n=== Post-Audit 73afb96 & 2981b5b Suite Summary: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal suite error:', err);
  process.exit(1);
});
