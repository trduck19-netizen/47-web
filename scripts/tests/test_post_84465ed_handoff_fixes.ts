/**
 * Post-84465ed / 395e1d2 Consolidated Handoff Verification Suite (Muse M1–M7 + Koda K1–K4)
 *
 * Covers:
 * - M1: Atomic platform voucher release inside ONE db.batch() for both pay_core_reaper_service & pay-core.ts,
 *       fault injection at `UPDATE vouchers SET usage_count`, checkout debit-failure & LOCKED takeover retryability,
 *       missing voucher abort, alreadyRedeemed preservation, concurrent retry & terminal attempt guard.
 * - M2: Real `.github/workflows/billing-sweep-cron.yml` 5-phase validator (HTTP 200 skipped OK, HTTP 200 missing phase FAIL, HTTP 500 Phase-5-only FAIL).
 * - M3: `pick_bundle` atomic per-buyer quota (`max_uses_per_buyer=1`) on sequential & concurrent checkout (`409` VI/EN + stock rollback) + multi-buyer independence.
 * - M4: `digital_watch` wrap-around persistent cron cursor (zero starvation), Admin `batch_limit` honored dynamically by Cron, event hook cursor independence, flag OFF skip.
 * - M5: `digital_watch` atomic CAS + notification INSERT in ONE db.batch() (fault injection rollback -> retry exact 1 notif, concurrent evaluators exact 1 notif, match->unmatch->rematch exact 2 notifs, non-in-app rule preserved).
 * - M6/M7/K1/K4: LanguageSelector Top-Layer Popover + Anchor Positioning rules, Dashboard cached server snapshot & genuine-0 preservation, UTF-8 log guard (44+ logs + plain grep on 84465ed), PeerMarketModule pilot count/chip symmetry.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import { releasePlatformVoucherAtomic } from '../../functions/services/voucher_helper';
import { onRequestPost as payCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';
import { onRequestPost as multiOrderPost } from '../../functions/api/seller-orders/multi';
import { onRequestPost as cronBillingSweepPost } from '../../functions/api/cron/billing-sweep';
import {
  ensureDigitalFeatureSeeds,
  updateDigitalFeatureFlag,
} from '../../functions/services/digital_feature_service';
import {
  createWatchRule,
  DIGITAL_WATCH_CRON_CURSOR_KEY,
  evaluateDigitalWatchRules,
} from '../../functions/services/digital_watch_service';
import {
  createDigitalBundleQuote,
  createSellerDigitalBundle,
} from '../../functions/services/digital_bundle_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { createSignedToken } from '../../functions/services/auth_service';
import { scanDocsLogEncodings } from '../check-docs-logs-utf8.mjs';

const REPO_ROOT = path.resolve(process.cwd());
const TEST_CODE_KEY = 'unit_test_marketplace_code_key_32bytes_ok';
const TEST_JWT_SECRET = 'unit_test_jwt_secret_key_for_handoff_84465ed_32';
const TEST_CRON_SECRET = 'unit_test_cron_secret_at_least_16_chars_ok';

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  ❌ ${name}\n     ${err?.stack || err?.message || err}`);
    failed++;
  }
}

function createSqliteD1(opts: {
  onBeforeRun?: (sql: string, params: any[]) => void | Promise<void>;
  onAfterRun?: (sql: string, params: any[]) => void | Promise<void>;
  delayMsForSql?: (sql: string) => number;
} = {}) {
  const sqlite = new DatabaseSync(':memory:');

  const runExec = (sql: string, params: any[]) => {
    const stmt = sqlite.prepare(sql);
    const trimmed = sql.trim().toUpperCase();
    const isSelect = trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA') || trimmed.startsWith('WITH');
    if (isSelect) {
      const results = stmt.all(...params);
      return { success: true, results, meta: { changes: 0 } };
    }
    const info = stmt.run(...params);
    return {
      success: true,
      results: [],
      meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
    };
  };

  const makePrepared = (sql: string, bound: any[] = []): any => ({
    _sql: sql,
    _bound: bound,
    bind(...args: any[]) {
      return makePrepared(sql, args);
    },
    async first<T = any>(col?: string): Promise<T | null> {
      if (opts.delayMsForSql) {
        const d = opts.delayMsForSql(sql);
        if (d > 0) await new Promise((r) => setTimeout(r, d));
      }
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound);
      const row = sqlite.prepare(sql).get(...bound) as any;
      if (opts.onAfterRun) await opts.onAfterRun(sql, bound);
      if (!row) return null;
      return col ? (row[col] ?? null) : row;
    },
    async all<T = any>(): Promise<{ success: boolean; results: T[] }> {
      if (opts.delayMsForSql) {
        const d = opts.delayMsForSql(sql);
        if (d > 0) await new Promise((r) => setTimeout(r, d));
      }
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound);
      const results = sqlite.prepare(sql).all(...bound) as T[];
      if (opts.onAfterRun) await opts.onAfterRun(sql, bound);
      return { success: true, results };
    },
    async run() {
      if (opts.delayMsForSql) {
        const d = opts.delayMsForSql(sql);
        if (d > 0) await new Promise((r) => setTimeout(r, d));
      }
      if (opts.onBeforeRun) await opts.onBeforeRun(sql, bound);
      const res = runExec(sql, bound);
      if (opts.onAfterRun) await opts.onAfterRun(sql, bound);
      return res;
    },
  });

  // Serialize SQLite transactions inside concurrent async Promise.all calls so BEGIN IMMEDIATE behaves like D1 single-writer
  let txQueue = Promise.resolve();
  const enqueueTx = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = txQueue.then(fn, fn);
    txQueue = next.then(() => undefined, () => undefined);
    return next;
  };

  const d1: any = {
    sqlite,
    prepare(sql: string) {
      return makePrepared(sql, []);
    },
    async batch(stmts: any[]) {
      return enqueueTx(async () => {
        const results: any[] = [];
        sqlite.exec('BEGIN IMMEDIATE');
        try {
          for (const s of stmts) {
            if (opts.onBeforeRun) await opts.onBeforeRun(s._sql, s._bound || []);
            const res = runExec(s._sql, s._bound || []);
            if (opts.onAfterRun) await opts.onAfterRun(s._sql, s._bound || []);
            results.push(res);
          }
          sqlite.exec('COMMIT');
          return results;
        } catch (err) {
          sqlite.exec('ROLLBACK');
          throw err;
        }
      });
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return d1;
}

function bootstrapSchema(sqlite: DatabaseSync): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, executed_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS security_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      actor_email TEXT,
      action TEXT,
      target_id TEXT,
      target_user TEXT,
      ip_address TEXT,
      severity TEXT DEFAULT 'INFO',
      details TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      role TEXT DEFAULT 'member',
      balance REAL NOT NULL DEFAULT 0,
      status TEXT DEFAULT 'ACTIVE',
      is_verified INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      member_email TEXT,
      order_id TEXT,
      type TEXT,
      status TEXT,
      amount REAL,
      balance_before REAL,
      balance_after REAL,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      is_vacation INTEGER NOT NULL DEFAULT 0,
      reputation_score INTEGER NOT NULL DEFAULT 100,
      available_balance_core REAL NOT NULL DEFAULT 0,
      pending_balance_core REAL NOT NULL DEFAULT 0,
      withdrawn_balance_core REAL NOT NULL DEFAULT 0,
      fraud_banned INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shop_risk_assessments (
      seller_id TEXT PRIMARY KEY,
      risk_score INTEGER NOT NULL DEFAULT 0,
      risk_tier TEXT NOT NULL DEFAULT 'SAFE',
      community_score INTEGER NOT NULL DEFAULT 0,
      internal_score INTEGER NOT NULL DEFAULT 0,
      official_flag INTEGER NOT NULL DEFAULT 0,
      internal_ban_flag INTEGER NOT NULL DEFAULT 0,
      hard_block_reason TEXT DEFAULT NULL,
      matched_signals_json TEXT DEFAULT NULL,
      assessed_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      game_slug TEXT NOT NULL DEFAULT 'general',
      game_name TEXT,
      name TEXT NOT NULL,
      cover_url TEXT NOT NULL DEFAULT '',
      description TEXT,
      price_core INTEGER NOT NULL,
      original_price_core INTEGER,
      warranty_type TEXT NOT NULL DEFAULT '24H',
      warranty_hours INTEGER NOT NULL DEFAULT 24,
      delivery_type TEXT NOT NULL DEFAULT 'AUTO',
      product_type TEXT DEFAULT 'digital',
      fulfillment_mode TEXT DEFAULT 'AUTO_VAULT',
      stock_quantity INTEGER NOT NULL DEFAULT 0,
      variants_json TEXT DEFAULT NULL,
      shop_category TEXT DEFAULT NULL,
      is_paused INTEGER NOT NULL DEFAULT 0,
      is_affiliate INTEGER DEFAULT 0,
      origin_seller_id TEXT DEFAULT NULL,
      origin_product_id TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'APPROVED',
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_product_digital_configs (
      product_id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      delivery_mode TEXT NOT NULL DEFAULT 'INVENTORY',
      webhook_url TEXT,
      warranty_hours INTEGER NOT NULL DEFAULT 24,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_codes (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      code_encrypted TEXT NOT NULL,
      code_hash TEXT,
      status TEXT NOT NULL DEFAULT 'IN_STOCK',
      order_id TEXT,
      batch_id TEXT,
      sold_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      buyer_email TEXT,
      total_amount REAL NOT NULL,
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'CORE',
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
      platform_voucher_code TEXT DEFAULT NULL,
      platform_discount_core REAL DEFAULT 0,
      expires_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT NOT NULL,
      parent_order_id TEXT,
      buyer_member_id TEXT NOT NULL,
      buyer_name TEXT,
      buyer_email TEXT,
      seller_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      game_slug TEXT,
      code_id TEXT,
      delivered_code TEXT,
      price_core REAL NOT NULL,
      seller_receive_core REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'CORE',
      shop_qr_group_code TEXT,
      product_type TEXT DEFAULT 'digital',
      status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT',
      pending_manual_code INTEGER DEFAULT 0,
      is_affiliate_order INTEGER DEFAULT 0,
      affiliate_breakdown TEXT,
      supplier_seller_id TEXT,
      affiliate_wholesale_reserved_core REAL DEFAULT 0,
      discount_core REAL DEFAULT 0,
      voucher_code TEXT,
      platform_voucher_code TEXT,
      platform_discount_core REAL DEFAULT 0,
      warranty_hours INTEGER DEFAULT 24,
      hold_until TEXT,
      sepay_transaction_id TEXT,
      tracking_code TEXT,
      shipping_carrier TEXT,
      expires_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_core_payment_attempts (
      id TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      buyer_member_id TEXT NOT NULL,
      amount_core REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'LOCKED'
        CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
      voucher_code TEXT DEFAULT NULL,
      voucher_id TEXT DEFAULT NULL,
      voucher_discount_core REAL NOT NULL DEFAULT 0,
      debited_at TEXT DEFAULT NULL,
      fulfilled_at TEXT DEFAULT NULL,
      settled_at TEXT DEFAULT NULL,
      compensated_at TEXT DEFAULT NULL,
      lease_expires_at TEXT NOT NULL,
      hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
      last_error TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_ledger (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      order_id TEXT,
      type TEXT NOT NULL,
      amount_core REAL NOT NULL,
      balance_before REAL DEFAULT 0,
      balance_after REAL DEFAULT 0,
      balance_held_after REAL DEFAULT 0,
      balance_available_after REAL DEFAULT 0,
      balance_withdrawn_after REAL DEFAULT 0,
      actor TEXT,
      reason TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT DEFAULT 'Platform Promo',
      voucher_type TEXT DEFAULT 'platform',
      discount_type TEXT DEFAULT 'FIXED',
      discount_value REAL DEFAULT 20,
      max_discount_amount REAL DEFAULT 20,
      min_order_amount REAL DEFAULT 0,
      usage_limit INTEGER DEFAULT 10,
      usage_count INTEGER NOT NULL DEFAULT 0,
      per_user_limit INTEGER DEFAULT 1,
      applicable_categories TEXT DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      start_date TEXT DEFAULT NULL,
      end_date TEXT DEFAULT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS voucher_redemptions (
      id TEXT PRIMARY KEY,
      voucher_id TEXT,
      code TEXT,
      order_id TEXT,
      member_id TEXT,
      discount_amount REAL DEFAULT 0,
      slot_no INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vr_voucher_member_slot
      ON voucher_redemptions(voucher_id, member_id, slot_no);
    CREATE TABLE IF NOT EXISTS seller_sepay_configs (seller_id TEXT PRIMARY KEY, is_enabled INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS seller_momo_config (seller_id TEXT PRIMARY KEY, is_active INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS order_risk_acknowledgements (
      id TEXT PRIMARY KEY,
      order_id TEXT,
      parent_order_id TEXT,
      buyer_member_id TEXT,
      seller_id TEXT,
      risk_tier TEXT,
      ip_hash TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_daily_billing_accounts (seller_id TEXT PRIMARY KEY, status TEXT DEFAULT 'ACTIVE');
  `);

  const mig0079 = fs.readFileSync(
    path.join(REPO_ROOT, 'functions/migrations/0079_post_fb59add_and_digital_features_v1.sql'),
    'utf8'
  );
  sqlite.exec(mig0079);
}

async function seedSellerAndProducts(db: any, opts?: { codesPerProduct?: number }) {
  const s = db.sqlite as DatabaseSync;
  s.prepare("INSERT INTO members (id, username, email, role, balance, status) VALUES ('owner_1', 'shopowner', 'owner1@example.com', 'member', 5000, 'ACTIVE')").run();
  s.prepare("INSERT INTO members (id, username, email, role, balance, status) VALUES ('buyer_a', 'buyera', 'buyera@example.com', 'member', 5000, 'ACTIVE')").run();
  s.prepare("INSERT INTO members (id, username, email, role, balance, status) VALUES ('buyer_b', 'buyerb', 'buyerb@example.com', 'member', 5000, 'ACTIVE')").run();
  s.prepare("INSERT INTO members (id, username, email, role, balance, status) VALUES ('buyer_c', 'buyerc', 'buyerc@example.com', 'member', 5000, 'ACTIVE')").run();
  s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_1', 'owner_1', 'Alpha Vault Shop', 'alpha-vault', 'ACTIVE')").run();
  s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type, fulfillment_mode) VALUES ('p1', 'sel_1', 'game-a', 'Code Pack Alpha 100', 100, 'APPROVED', 'digital', 'AUTO_VAULT')").run();
  s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type, fulfillment_mode) VALUES ('p2', 'sel_1', 'game-a', 'Code Pack Beta 100', 100, 'APPROVED', 'digital', 'AUTO_VAULT')").run();
  s.prepare("INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode) VALUES ('p1', 'sel_1', 'INVENTORY'), ('p2', 'sel_1', 'INVENTORY')").run();

  const count = opts?.codesPerProduct ?? 6;
  for (let i = 1; i <= count; i++) {
    const enc1 = await encryptCode(`ALPHA-CODE-${i}`, TEST_CODE_KEY);
    const enc2 = await encryptCode(`BETA-CODE-${i}`, TEST_CODE_KEY);
    s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES (?, 'sel_1', 'p1', ?, 'IN_STOCK')").run(`sc_p1_${i}`, enc1);
    s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES (?, 'sel_1', 'p2', ?, 'IN_STOCK')").run(`sc_p2_${i}`, enc2);
  }
}

async function runAll() {
  console.log('\n🧪 Running Post-84465ed Handoff Verification Suite (Muse M1–M7 + Koda K1–K4)...\n');

  // =========================================================================
  // M1.1: Reaper fault injection AT `UPDATE vouchers SET usage_count` -> rollback + clean retry
  // =========================================================================
  await test('M1.1: Reaper atomic voucher release rolls back on UPDATE usage_count fault, preserves refund & decrements once on retry', async () => {
    let failVoucherUpdate = true;
    const db = createSqliteD1({
      onBeforeRun(sql) {
        if (failVoucherUpdate && /UPDATE\s+vouchers\s+SET\s+usage_count\s*=\s*MAX/i.test(sql)) {
          throw new Error('INJECTED_D1_FAULT_AT_UPDATE_USAGE_COUNT');
        }
      },
    });
    bootstrapSchema(db.sqlite);
    const s = db.sqlite as DatabaseSync;
    s.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{\"platform_wallet_enabled\":true}', datetime('now'))").run();

    s.prepare("INSERT INTO members (id, username, email, balance) VALUES ('buyer_1', 'b1', 'b1@example.com', 0)").run();
    s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_1', 'buyer_1', 'Shop1', 'shop1', 'ACTIVE')").run();
    s.prepare("INSERT INTO vouchers (id, code, usage_count, usage_limit, is_active) VALUES ('v1', 'SAVE20', 1, 5, 1)").run();
    s.prepare("INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr1', 'v1', 'SAVE20', 'po_m1', 'buyer_1')").run();
    s.prepare("INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, status, platform_voucher_code, platform_discount_core) VALUES ('po_m1', 'PO-M1', 'buyer_1', 'b1@example.com', 100, 'PAYING_CORE', 'SAVE20', 20)").run();
    s.prepare("INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, product_id, product_name, price_core, status) VALUES ('so_m1', 'SO-M1', 'po_m1', 'buyer_1', 'sel_1', 'p1', 'Pack 1', 100, 'PENDING_PAYMENT')").run();
    const expiredLease = new Date(Date.now() - 120_000).toISOString();
    s.prepare(
      `INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, voucher_discount_core, lease_expires_at, lease_owner_token)
       VALUES ('att_m1', 'po_m1', 'buyer_1', 80, 'DEBITED', 'SAVE20', 'v1', 20, ?, 'dead_owner')`
    ).run(expiredLease);

    // Run 1: wallet refund succeeds, atomic voucher release fails at UPDATE vouchers -> rolls back redemption DELETE!
    const r1 = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() });
    assert(r1.ok === false && r1.needs_reconciliation === 1, `Run 1 should report ok=false & needs_reconciliation=1 (got ${JSON.stringify(r1)})`);

    const bal1 = (s.prepare("SELECT balance FROM members WHERE id = 'buyer_1'").get() as any).balance;
    const redCnt1 = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_m1'").get() as any).c;
    const usage1 = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v1'").get() as any).usage_count;
    const att1 = s.prepare("SELECT status, compensated_at, voucher_released_at, last_error FROM seller_core_payment_attempts WHERE id = 'att_m1'").get() as any;
    const po1 = (s.prepare("SELECT status FROM seller_parent_orders WHERE id = 'po_m1'").get() as any).status;

    assert(bal1 === 80, `Wallet should be refunded once (got ${bal1})`);
    assert(redCnt1 === 1, `Redemption MUST still exist after UPDATE usage_count fault (got ${redCnt1})`);
    assert(usage1 === 1, `vouchers.usage_count MUST remain 1 after rollback (got ${usage1})`);
    assert(att1.status === 'COMPENSATING', `Attempt must stay retryable COMPENSATING (got ${att1.status})`);
    assert(Boolean(att1.compensated_at), 'compensated_at checkpoint must be preserved');
    assert(!att1.voucher_released_at, 'voucher_released_at must still be NULL');
    assert(po1 === 'PAYING_CORE', `Parent order stays PAYING_CORE until voucher release finishes (got ${po1})`);

    // Run 2: clear fault & retry after lease timestamp
    failVoucherUpdate = false;
    const r2 = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() + 2000 });
    assert(r2.ok === true && r2.compensated_debited === 1, `Run 2 should finalize attempt (got ${JSON.stringify(r2)})`);

    const bal2 = (s.prepare("SELECT balance FROM members WHERE id = 'buyer_1'").get() as any).balance;
    const redCnt2 = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_m1'").get() as any).c;
    const usage2 = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v1'").get() as any).usage_count;
    const att2 = s.prepare("SELECT status, compensated_at, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_m1'").get() as any;
    const po2 = (s.prepare("SELECT status FROM seller_parent_orders WHERE id = 'po_m1'").get() as any).status;
    const refundTxCnt = (s.prepare("SELECT COUNT(*) AS c FROM wallet_transactions WHERE id = 'wtx_core_refund_att_m1'").get() as any).c;

    assert(bal2 === 80, `Wallet MUST NOT be refunded twice on retry (got ${bal2})`);
    assert(refundTxCnt === 1, `Must have exact 1 refund wallet transaction (got ${refundTxCnt})`);
    assert(redCnt2 === 0, `Redemption must be deleted on retry (got ${redCnt2})`);
    assert(usage2 === 0, `vouchers.usage_count must decrement exactly once to 0 (got ${usage2})`);
    assert(att2.status === 'COMPENSATED' && Boolean(att2.voucher_released_at), 'Attempt must close COMPENSATED with voucher_released_at');
    assert(att2.compensated_at === att1.compensated_at, 'Original wallet refund compensated_at timestamp must be preserved');
    assert(po2 === 'PENDING_PAYMENT', `Parent order restored to PENDING_PAYMENT (got ${po2})`);
  });

  // =========================================================================
  // M1.2: Checkout pay-core.ts debit-failure branch fault at UPDATE vouchers -> stays LOCKED (retryable!), NOT COMPENSATED
  // =========================================================================
  await test('M1.2: Checkout debit-failure voucher fault keeps attempt LOCKED for Reaper retry & preserves alreadyRedeemed / missing-voucher abort', async () => {
    let failVoucherDecrement = true;
    const db = createSqliteD1({
      onBeforeRun(sql) {
        if (failVoucherDecrement && /UPDATE\s+vouchers\s+SET\s+usage_count\s*=\s*MAX/i.test(sql)) {
          throw new Error('INJECTED_CHECKOUT_DEBIT_FAIL_VOUCHER_FAULT');
        }
      },
    });
    bootstrapSchema(db.sqlite);
    const s = db.sqlite as DatabaseSync;
    s.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{\"platform_wallet_enabled\":true}', datetime('now'))").run();

    // Buyer has 100 balance initially -> passes pre-check (total 100 - 20 voucher = 80), then drain balance right before debit batch!
    s.prepare("INSERT INTO members (id, username, email, role, balance, status) VALUES ('owner_p', 'ownp', 'ownp@example.com', 'member', 1000, 'ACTIVE'), ('buyer_pay', 'bpay', 'bpay@example.com', 'member', 100, 'ACTIVE')").run();
    s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_p', 'owner_p', 'ShopP', 'shop-p', 'ACTIVE')").run();
    s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type, fulfillment_mode) VALUES ('prod_p', 'sel_p', 'g1', 'Pack P', 100, 'APPROVED', 'digital', 'AUTO_VAULT')").run();
    const enc = await encryptCode('CODE-PAY-1', TEST_CODE_KEY);
    s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, order_id) VALUES ('sc_p', 'sel_p', 'prod_p', ?, 'RESERVED', 'so_p')").run(enc);
    s.prepare("INSERT INTO vouchers (id, code, discount_type, discount_value, max_discount_amount, min_order_amount, usage_limit, usage_count, per_user_limit, is_active) VALUES ('v_pay', 'PAY20', 'FIXED', 20, 20, 0, 5, 0, 1, 1)").run();
    s.prepare("INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, status, platform_voucher_code, platform_discount_core) VALUES ('po_p', 'PO-PAY', 'buyer_pay', 'bpay@example.com', 100, 'PENDING_PAYMENT', 'PAY20', 20)").run();
    s.prepare("INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, product_id, product_name, code_id, price_core, status) VALUES ('so_p', 'SO-PAY', 'po_p', 'buyer_pay', 'sel_p', 'prod_p', 'Pack P', 'sc_p', 100, 'PENDING_PAYMENT')").run();

    // Drain balance immediately after LOCKED attempt is inserted so Phase 2 debit fails with NOT NULL abort!
    const origBatch = db.batch.bind(db);
    let drainedOnce = false;
    db.batch = async (stmts: any[]) => {
      if (!drainedOnce && stmts.some((st) => /SET\s+status\s*=\s*CASE[\s\S]*THEN\s+'DEBITED'/i.test(st._sql))) {
        drainedOnce = true;
        s.prepare("UPDATE members SET balance = 5 WHERE id = 'buyer_pay'").run();
      }
      return origBatch(stmts);
    };

    const token = await createSignedToken('buyer_pay', TEST_JWT_SECRET);
    const req = new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/po_p/pay-core', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const resp = await payCorePost({
      request: req,
      env: { DB: db, MARKETPLACE_CODE_KEY: TEST_CODE_KEY, JWT_SECRET: TEST_JWT_SECRET } as any,
      params: { id: 'po_p' },
    } as any);
    const body = (await resp.json()) as any;
    assert(resp.status === 500 && body.code === 'VOUCHER_RELEASE_PENDING', `Expected 500 VOUCHER_RELEASE_PENDING, got ${resp.status} ${JSON.stringify(body)}`);

    const att = s.prepare("SELECT id, status, voucher_released_at, last_error FROM seller_core_payment_attempts WHERE parent_order_id = 'po_p'").get() as any;
    const usage = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_pay'").get() as any).usage_count;
    const redCnt = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_p'").get() as any).c;
    const bal = (s.prepare("SELECT balance FROM members WHERE id = 'buyer_pay'").get() as any).balance;

    assert(att.status === 'LOCKED', `Attempt MUST stay retryable LOCKED when debit-fail voucher release fails (got ${att.status})`);
    assert(!att.voucher_released_at, 'voucher_released_at must remain NULL');
    assert(usage === 1 && redCnt === 1, `Redemption & usage_count must stay consistent (usage=${usage}, red=${redCnt})`);
    assert(bal === 5, `No debit occurred so balance stays 5 (got ${bal})`);

    // Now clear fault and let Reaper recover the retryable LOCKED attempt!
    failVoucherDecrement = false;
    const reapRes = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() + 5000 });
    assert(reapRes.ok && reapRes.recovered_locked === 1, `Reaper should recover LOCKED attempt (got ${JSON.stringify(reapRes)})`);
    const attAfter = s.prepare("SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = ?").get(att.id) as any;
    const usageAfter = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_pay'").get() as any).usage_count;
    const redAfter = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_p'").get() as any).c;
    const poAfter = (s.prepare("SELECT status FROM seller_parent_orders WHERE id = 'po_p'").get() as any).status;
    const balAfter = (s.prepare("SELECT balance FROM members WHERE id = 'buyer_pay'").get() as any).balance;

    assert(attAfter.status === 'COMPENSATED' && Boolean(attAfter.voucher_released_at), 'Attempt finalized COMPENSATED');
    assert(usageAfter === 0 && redAfter === 0, `Quota decremented once cleanly (usage=${usageAfter}, red=${redAfter})`);
    assert(poAfter === 'PENDING_PAYMENT', 'Parent order back to PENDING_PAYMENT');
    assert(balAfter === 5, `Balance untouched because debit never happened (got ${balAfter})`);

    // Missing target voucher row MUST abort without deleting redemption!
    s.prepare("INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr_ghost', 'v_nonexistent', 'GHOST', 'po_ghost', 'buyer_pay')").run();
    s.prepare("INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token) VALUES ('att_ghost', 'po_ghost', 'buyer_pay', 50, 'LOCKED', 'GHOST', 'v_nonexistent', '2026-01-01T00:00:00Z', 'own_g')").run();
    const ghostRes = await releasePlatformVoucherAtomic(db, {
      parentOrderId: 'po_ghost',
      voucherCode: 'GHOST',
      voucherId: 'v_nonexistent',
      attemptId: 'att_ghost',
      ownerToken: 'own_g',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: true,
    });
    assert(!ghostRes.ok, 'Missing voucher row MUST fail atomically');
    const ghostRed = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_ghost'").get() as any).c;
    const ghostAtt = (s.prepare("SELECT status FROM seller_core_payment_attempts WHERE id = 'att_ghost'").get() as any).status;
    assert(ghostRed === 1 && ghostAtt === 'LOCKED', 'Redemption & attempt remain intact when target voucher is missing');

    // Prior-redeemed voucher (skipVoucherDecrement=true) MUST preserve existing redemption & usage_count!
    s.prepare("UPDATE vouchers SET usage_count = 1 WHERE id = 'v_pay'").run();
    s.prepare("INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr_prior', 'v_pay', 'PAY20', 'po_prior', 'buyer_pay')").run();
    s.prepare("INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status) VALUES ('po_prior', 'PO-PRIOR', 'buyer_pay', 100, 'PAYING_CORE')").run();
    s.prepare("INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token) VALUES ('att_prior', 'po_prior', 'buyer_pay', 80, 'LOCKED', 'PAY20', 'v_pay', '2026-01-01T00:00:00Z', 'own_pr')").run();
    const priorRes = await releasePlatformVoucherAtomic(db, {
      parentOrderId: 'po_prior',
      voucherCode: 'PAY20',
      voucherId: 'v_pay',
      skipVoucherDecrement: true,
      attemptId: 'att_prior',
      ownerToken: 'own_pr',
      allowedStatuses: ['LOCKED'],
      finalizeCompensated: true,
    });
    assert(priorRes.ok && !priorRes.released, 'skipVoucherDecrement must close attempt without releasing prior redemption');
    assert((s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_pay'").get() as any).usage_count === 1, 'Prior voucher usage_count preserved');
    assert((s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_prior'").get() as any).c === 1, 'Prior redemption row preserved');
  });

  // =========================================================================
  // M1.3: Concurrent Reaper competition & already-terminal attempt guard
  // =========================================================================
  await test('M1.3: Concurrent Reaper runs decrement voucher quota once & terminal SETTLED/COMPENSATED attempts are never mutated', async () => {
    const db = createSqliteD1({
      delayMsForSql(sql) {
        return /SELECT \* FROM seller_core_payment_attempts/i.test(sql) ? 15 : 0;
      },
    });
    bootstrapSchema(db.sqlite);
    const s = db.sqlite as DatabaseSync;
    s.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{\"platform_wallet_enabled\":true}', datetime('now'))").run();

    s.prepare("INSERT INTO members (id, username, email, balance) VALUES ('b_c', 'bc', 'bc@example.com', 500)").run();
    s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_c', 'b_c', 'ShopC', 'shop-c', 'ACTIVE')").run();
    s.prepare("INSERT INTO vouchers (id, code, usage_count, usage_limit, is_active) VALUES ('v_c', 'CONC10', 2, 10, 1)").run();
    s.prepare("INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id, slot_no) VALUES ('vr_other', 'v_c', 'CONC10', 'po_other', 'b_other', 1)").run();
    s.prepare("INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id, slot_no) VALUES ('vr_c', 'v_c', 'CONC10', 'po_c', 'b_c', 1)").run();
    s.prepare("INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status) VALUES ('po_c', 'PO-C', 'b_c', 100, 'PAYING_CORE')").run();
    s.prepare("INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token) VALUES ('att_c', 'po_c', 'b_c', 90, 'LOCKED', 'CONC10', 'v_c', '2026-01-01T00:00:00Z', 'old_tok')").run();

    const [a, b] = await Promise.all([
      reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() }),
      reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() }),
    ]);
    assert(a.recovered_locked + b.recovered_locked === 1, `Exact 1 concurrent Reaper winner (got ${a.recovered_locked} + ${b.recovered_locked})`);
    const usageAfter = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_c'").get() as any).usage_count;
    const otherRedStill = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_other'").get() as any).c;
    assert(usageAfter === 1, `Usage decremented strictly for po_c only (2 -> 1, got ${usageAfter})`);
    assert(otherRedStill === 1, 'Other order redemption untouched');

    // Attempt already terminal (SETTLED & COMPENSATED) -> rejected with alreadyTerminal & zero mutation
    s.prepare("INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at, lease_owner_token) VALUES ('att_term', 'po_other', 'b_other', 90, 'SETTLED', 'CONC10', 'v_c', '2026-01-01T00:00:00Z', 'tok_t')").run();
    const termRes = await releasePlatformVoucherAtomic(db, {
      parentOrderId: 'po_other',
      voucherCode: 'CONC10',
      voucherId: 'v_c',
      attemptId: 'att_term',
      ownerToken: 'tok_t',
      allowedStatuses: ['LOCKED', 'COMPENSATING'],
      finalizeCompensated: true,
    });
    assert(!termRes.ok && termRes.alreadyTerminal === true, 'Terminal SETTLED attempt must be rejected');
    assert((s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_c'").get() as any).usage_count === 1, 'Terminal guard must not decrement usage_count');
    assert((s.prepare("SELECT status FROM seller_core_payment_attempts WHERE id = 'att_term'").get() as any).status === 'SETTLED', 'SETTLED status must never be overwritten');
  });

  // =========================================================================
  // M1.4 (Muse #3 - 06/12): Missing vouchers OR voucher_redemptions table MUST fail-closed (retryable),
  // across helper, checkout pay-core.ts, and Reaper; never stamp voucher_released_at/COMPENSATED prematurely.
  // =========================================================================
  await test('M1.4 (Muse #3): Missing vouchers or voucher_redemptions table fails closed across helper, checkout & Reaper; retry decrements strictly once', async () => {
    // Sub-case A: Helper + Reaper with `vouchers` table unavailable (simulated no such table) while redemption row stays intact
    {
      let hideVouchersTable = true;
      const db = createSqliteD1({
        onBeforeRun(sql) {
          if (hideVouchersTable && /\bFROM\s+vouchers\b|\bUPDATE\s+vouchers\b/i.test(sql)) {
            throw new Error('D1_ERROR: no such table: vouchers');
          }
        },
      });
      bootstrapSchema(db.sqlite);
      const s = db.sqlite as DatabaseSync;

      s.prepare("INSERT INTO members (id, username, email, balance) VALUES ('b_m3a', 'bm3a', 'bm3a@example.com', 0)").run();
      s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_m3a', 'b_m3a', 'ShopM3A', 'shop-m3a', 'ACTIVE')").run();
      s.prepare("INSERT INTO vouchers (id, code, usage_count, usage_limit, is_active) VALUES ('v_m3a', 'M3A20', 1, 10, 1)").run();
      s.prepare("INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr_m3a', 'v_m3a', 'M3A20', 'po_m3a', 'b_m3a')").run();
      s.prepare("INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status, platform_voucher_code, platform_discount_core) VALUES ('po_m3a', 'PO-M3A', 'b_m3a', 100, 'PAYING_CORE', 'M3A20', 20)").run();
      s.prepare("INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, voucher_discount_core, compensated_at, lease_expires_at, lease_owner_token) VALUES ('att_m3a', 'po_m3a', 'b_m3a', 80, 'COMPENSATING', 'M3A20', 'v_m3a', 20, '2026-12-06T01:00:00Z', '2026-01-01T00:00:00Z', 'own_m3a')").run();

      // Direct helper call MUST fail-closed (retryable) without stamping voucher_released_at or COMPENSATED
      const hFail = await releasePlatformVoucherAtomic(db, {
        parentOrderId: 'po_m3a',
        voucherCode: 'M3A20',
        voucherId: 'v_m3a',
        attemptId: 'att_m3a',
        ownerToken: 'own_m3a',
        allowedStatuses: ['COMPENSATING'],
        finalizeCompensated: true,
      });
      assert(!hFail.ok && !hFail.released && !hFail.alreadyTerminal, `Expected retryable failure when vouchers table unavailable (got ${JSON.stringify(hFail)})`);
      const attAfterH = s.prepare("SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_m3a'").get() as any;
      const redAfterH = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_m3a'").get() as any).c;
      const usageAfterH = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_m3a'").get() as any).usage_count;
      assert(attAfterH.status === 'COMPENSATING' && !attAfterH.voucher_released_at, 'Attempt must stay COMPENSATING with voucher_released_at NULL');
      assert(redAfterH === 1 && usageAfterH === 1, 'Redemption and voucher quota must remain untouched');

      // Reaper path with `vouchers` table still unavailable MUST leave attempt retryable (needs_reconciliation)
      const reapFail = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() });
      assert(!reapFail.ok && reapFail.needs_reconciliation === 1, `Reaper must fail retryably when vouchers table missing (got ${JSON.stringify(reapFail)})`);
      const attAfterReapFail = s.prepare("SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = 'att_m3a'").get() as any;
      assert(attAfterReapFail.status === 'COMPENSATING' && !attAfterReapFail.voucher_released_at, 'Reaper must not finalize COMPENSATED on missing vouchers table');
      assert((s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_m3a'").get() as any).c === 1, 'Redemption still intact after failed Reaper sweep');

      // Restore `vouchers` table and retry TWICE: 1st releases voucher once; 2nd distinguishes alreadyTerminal
      hideVouchersTable = false;
      const attBeforeRetry = s.prepare("SELECT lease_owner_token FROM seller_core_payment_attempts WHERE id = 'att_m3a'").get() as any;
      const retry1 = await releasePlatformVoucherAtomic(db, {
        parentOrderId: 'po_m3a',
        voucherCode: 'M3A20',
        voucherId: 'v_m3a',
        attemptId: 'att_m3a',
        ownerToken: attBeforeRetry.lease_owner_token,
        allowedStatuses: ['COMPENSATING'],
        finalizeCompensated: true,
      });
      assert(retry1.ok && retry1.released === true && !retry1.alreadyTerminal, `First retry after restore must release voucher once (got ${JSON.stringify(retry1)})`);
      const usageAfter1 = (s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_m3a'").get() as any).usage_count;
      const redAfter1 = (s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE id = 'vr_m3a'").get() as any).c;
      const attAfter1 = s.prepare("SELECT status, voucher_released_at, compensated_at FROM seller_core_payment_attempts WHERE id = 'att_m3a'").get() as any;
      assert(usageAfter1 === 0 && redAfter1 === 0, `Quota decremented 1->0 and redemption removed (usage=${usageAfter1}, red=${redAfter1})`);
      assert(attAfter1.status === 'COMPENSATED' && Boolean(attAfter1.voucher_released_at) && attAfter1.compensated_at === '2026-12-06T01:00:00Z', 'Attempt finalized COMPENSATED preserving compensated_at');

      const retry2 = await releasePlatformVoucherAtomic(db, {
        parentOrderId: 'po_m3a',
        voucherCode: 'M3A20',
        voucherId: 'v_m3a',
        attemptId: 'att_m3a',
        ownerToken: attBeforeRetry.lease_owner_token,
        allowedStatuses: ['COMPENSATING'],
        finalizeCompensated: true,
      });
      assert(!retry2.ok && retry2.alreadyTerminal === true && !retry2.released, `Second retry must report alreadyTerminal without releasing again (got ${JSON.stringify(retry2)})`);
      assert((s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_m3a'").get() as any).usage_count === 0, 'Quota strictly decremented once');
    }

    // Sub-case B: Separate fixture with `voucher_redemptions` table unavailable + Checkout `pay-core.ts` debit-fail path
    {
      let hideRedemptionsTable = false;
      const db = createSqliteD1({
        onBeforeRun(sql) {
          if (hideRedemptionsTable && /\bFROM\s+voucher_redemptions\b|\bDELETE\s+FROM\s+voucher_redemptions\b/i.test(sql)) {
            throw new Error('D1_ERROR: no such table: voucher_redemptions');
          }
        },
      });
      bootstrapSchema(db.sqlite);
      const s = db.sqlite as DatabaseSync;
      s.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{\"platform_wallet_enabled\":true}', datetime('now'))").run();

      s.prepare("INSERT INTO members (id, username, email, role, balance, status) VALUES ('owner_m3b', 'om3b', 'om3b@example.com', 'member', 500, 'ACTIVE'), ('buyer_m3b', 'bm3b', 'bm3b@example.com', 'member', 100, 'ACTIVE')").run();
      s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_m3b', 'owner_m3b', 'ShopM3B', 'shop-m3b', 'ACTIVE')").run();
      s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type, fulfillment_mode) VALUES ('pm3b', 'sel_m3b', 'g1', 'Pack M3B', 100, 'APPROVED', 'digital', 'AUTO_VAULT')").run();
      const encB = await encryptCode('CODE-M3B-1', TEST_CODE_KEY);
      s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, order_id) VALUES ('sc_m3b', 'sel_m3b', 'pm3b', ?, 'RESERVED', 'so_m3b')").run(encB);
      s.prepare("INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, max_discount_amount, min_order_amount, usage_limit, usage_count, per_user_limit, is_active) VALUES ('v_m3b', 'M3B20', 'platform', 'FIXED', 20, 20, 0, 10, 0, 5, 1)").run();
      s.prepare("INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, status, platform_voucher_code, platform_discount_core, expires_at) VALUES ('po_m3b', 'PO-M3B', 'buyer_m3b', 'bm3b@example.com', 100, 'PENDING_PAYMENT', 'M3B20', 20, '2099-01-01T00:00:00Z')").run();
      s.prepare("INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, product_id, product_name, code_id, price_core, seller_receive_core, status, product_type) VALUES ('so_m3b', 'SO-M3B', 'po_m3b', 'buyer_m3b', 'sel_m3b', 'pm3b', 'Pack M3B', 'sc_m3b', 100, 95, 'PENDING_PAYMENT', 'digital')").run();

      // Drain balance right before Phase 2 debit AND hide voucher_redemptions during debit-fail cleanup
      const origBatch = db.batch.bind(db);
      let drainedOnce = false;
      db.batch = async (stmts: any[]) => {
        if (!drainedOnce && stmts.some((st) => /SET\s+status\s*=\s*CASE[\s\S]*THEN\s+'DEBITED'/i.test(st._sql))) {
          drainedOnce = true;
          s.prepare("UPDATE members SET balance = 5 WHERE id = 'buyer_m3b'").run();
          hideRedemptionsTable = true;
        }
        return origBatch(stmts);
      };

      const token = await createSignedToken('buyer_m3b', TEST_JWT_SECRET);
      const req = new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/po_m3b/pay-core', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const res = await payCorePost({
        request: req,
        params: { id: 'po_m3b' },
        env: { DB: db, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      } as any);
      const resBody = (await res.json()) as any;
      assert(res.status === 500 && resBody.code === 'VOUCHER_RELEASE_PENDING', `Checkout must return 500 VOUCHER_RELEASE_PENDING when voucher_redemptions unavailable (got ${res.status} ${JSON.stringify(resBody)})`);

      // Attempt MUST remain LOCKED (retryable) with voucher_released_at NULL, NOT COMPENSATED
      const attAfterCheckout = s.prepare("SELECT id, status, voucher_released_at FROM seller_core_payment_attempts WHERE parent_order_id = 'po_m3b'").get() as any;
      assert(attAfterCheckout && attAfterCheckout.status === 'LOCKED' && !attAfterCheckout.voucher_released_at, `Checkout must stay LOCKED retryable when voucher_redemptions unavailable (got ${JSON.stringify(attAfterCheckout)})`);
      assert((s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_m3b'").get() as any).usage_count === 1, 'Voucher usage_count still 1 until real release');
      assert((s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_m3b'").get() as any).c === 1, 'Redemption row preserved while table fault active');

      // Direct helper check with voucher_redemptions still hidden MUST fail-closed
      const directFail = await releasePlatformVoucherAtomic(db, {
        parentOrderId: 'po_m3b',
        voucherCode: 'M3B20',
        voucherId: 'v_m3b',
        attemptId: attAfterCheckout.id,
        allowedStatuses: ['LOCKED'],
        finalizeCompensated: true,
      });
      assert(!directFail.ok && !directFail.released, 'Direct helper must fail-closed when voucher_redemptions table missing');

      // Restore table and run Reaper -> releases voucher once and restores order
      hideRedemptionsTable = false;
      db.batch = origBatch;
      s.prepare("UPDATE seller_core_payment_attempts SET lease_expires_at = '2026-01-01T00:00:00Z' WHERE id = ?").run(attAfterCheckout.id);
      const reapOk = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() + 5000 });
      assert(reapOk.ok && reapOk.recovered_locked === 1, `Reaper recovers LOCKED attempt cleanly after table restore (got ${JSON.stringify(reapOk)})`);
      assert((s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_m3b'").get() as any).usage_count === 0, 'Voucher quota returned to 0');
      assert((s.prepare("SELECT COUNT(*) AS c FROM voucher_redemptions WHERE order_id = 'po_m3b'").get() as any).c === 0, 'Redemption deleted cleanly');
      const attFinal = s.prepare("SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = ?").get(attAfterCheckout.id) as any;
      assert(attFinal.status === 'COMPENSATED' && Boolean(attFinal.voucher_released_at), 'Attempt finalized COMPENSATED after real release');

      // Second Reaper run -> idempotent no-op (0 recovered, quota stays 0)
      const reapSecond = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() + 10000 });
      assert(
        reapSecond.ok && reapSecond.recovered_locked === 0 && reapSecond.compensated_debited === 0 && reapSecond.total_reaped === 0,
        `Second Reaper run must be a no-op on already-terminal attempt (got ${JSON.stringify(reapSecond)})`
      );
      assert((s.prepare("SELECT usage_count FROM vouchers WHERE id = 'v_m3b'").get() as any).usage_count === 0, 'Quota strictly decremented once');
    }
  });

  // =========================================================================
  // M2: Real `.github/workflows/billing-sweep-cron.yml` inline parser verification
  // =========================================================================
  await test('M2: billing-sweep-cron.yml strictly validates all 9 phases (skipped OK, HTTP 200 missing phase FAIL, HTTP 500 phase-5 FAIL)', async () => {
    const yml = fs.readFileSync(path.join(REPO_ROOT, '.github/workflows/billing-sweep-cron.yml'), 'utf8');
    const match = yml.match(/node -e '([\s\S]*?)' "\$HTTP_CODE" "\$RESP_FILE"/);
    assert(match && match[1], 'Must find inline node validator inside billing-sweep-cron.yml');
    const scriptSrc = match[1];

    const runWorkflowParser = (httpCode: number, payload: Record<string, any>) => {
      const tmpFile = path.join(os.tmpdir(), `billing_sweep_test_${Date.now()}_${Math.random().toString(36).slice(2)}.json`);
      fs.writeFileSync(tmpFile, JSON.stringify(payload), 'utf8');
      try {
        return spawnSync(process.execPath, ['-e', scriptSrc, String(httpCode), tmpFile], { encoding: 'utf8' });
      } finally {
        try { fs.unlinkSync(tmpFile); } catch {}
      }
    };

    // 2a: HTTP 200 all 12 phases present, Phase 5..12 skipped=true -> PASS (exit 0)
    const ok200 = runWorkflowParser(200, {
      success: true,
      failed_phases: [],
      billing_sweep: { ok: true },
      pay_core_reaper: { ok: true, total_reaped: 0, needs_reconciliation: 0 },
      peer_market_sweep: { ok: true, expired_offers: 0, expired_trades: 0 },
      sponsored_sweep: { ok: true, skipped: true },
      digital_watch_sweep: { ok: true, skipped: true, reason: 'FEATURE_DISABLED', evaluated: 0, notified: 0, reset_count: 0 },
      escrow_auto_release: { ok: true, skipped: true },
      unpaid_order_expiry: { ok: true, skipped: true },
      seller_lifecycle_sweep: { ok: true, skipped: true },
      promo_retention_audit: { ok: true, skipped: true },
      universal_qr_sweep: { ok: true, skipped: true },
      saas_pro_downgrade: { ok: true, skipped: true },
      dispute_sla_sweep: { ok: true, skipped: true },
    });
    assert(ok200.status === 0, `Expected exit 0 for 12-phase skipped OK, got ${ok200.status}: ${ok200.stderr}`);
    assert(ok200.stdout.includes('"digital_watch_sweep":"skipped"') && ok200.stdout.includes('"missing_phases":[]'), `Unexpected summary: ${ok200.stdout}`);

    // 2b: HTTP 200 missing digital_watch_sweep -> FAIL (exit 1)
    const missing200 = runWorkflowParser(200, {
      success: true,
      failed_phases: [],
      billing_sweep: { ok: true },
      pay_core_reaper: { ok: true, total_reaped: 0, needs_reconciliation: 0 },
      peer_market_sweep: { ok: true, expired_offers: 0, expired_trades: 0 },
      sponsored_sweep: { ok: true },
      escrow_auto_release: { ok: true, skipped: true },
      unpaid_order_expiry: { ok: true, skipped: true },
      seller_lifecycle_sweep: { ok: true, skipped: true },
      promo_retention_audit: { ok: true, skipped: true },
      universal_qr_sweep: { ok: true, skipped: true },
      saas_pro_downgrade: { ok: true, skipped: true },
      dispute_sla_sweep: { ok: true, skipped: true },
    });
    assert(missing200.status === 1, `HTTP 200 missing phase MUST fail with exit 1 (got ${missing200.status})`);
    assert(missing200.stdout.includes('"missing_phases":["digital_watch_sweep"]'), `Must flag missing digital_watch_sweep: ${missing200.stdout}`);

    // 2c: HTTP 500 failing ONLY phase 5 digital_watch_sweep -> FAIL (exit 1) & preserve server failed_phases
    const fail500 = runWorkflowParser(500, {
      success: false,
      failed_phases: ['digital_watch_sweep'],
      billing_sweep: { ok: true },
      pay_core_reaper: { ok: true, total_reaped: 0, needs_reconciliation: 0 },
      peer_market_sweep: { ok: true, expired_offers: 0, expired_trades: 0 },
      sponsored_sweep: { ok: true },
      digital_watch_sweep: { ok: false, error: 'Watch DB failure' },
      escrow_auto_release: { ok: true, skipped: true },
      unpaid_order_expiry: { ok: true, skipped: true },
      seller_lifecycle_sweep: { ok: true, skipped: true },
      promo_retention_audit: { ok: true, skipped: true },
      universal_qr_sweep: { ok: true, skipped: true },
      saas_pro_downgrade: { ok: true, skipped: true },
      dispute_sla_sweep: { ok: true, skipped: true },
    });
    assert(fail500.status === 1, `HTTP 500 Phase 5 failure MUST fail with exit 1 (got ${fail500.status})`);
    assert(fail500.stdout.includes('"failed_phases":["digital_watch_sweep"]'), `Must preserve phase 5 in failed_phases: ${fail500.stdout}`);
  });

  // =========================================================================
  // M3: `pick_bundle` per-buyer quota at commit (sequential + concurrent + 2nd buyer)
  // =========================================================================
  await test('M3: pick_bundle enforces max_uses_per_buyer=1 atomically at checkout (sequential & concurrent 409 VI/EN + rollback) while distinct buyer succeeds', async () => {
    const db = createSqliteD1({
      delayMsForSql(sql) {
        return /SELECT \* FROM digital_bundle_quotes WHERE id = \?/i.test(sql) ? 10 : 0;
      },
    });
    bootstrapSchema(db.sqlite);
    await ensureDigitalFeatureSeeds(db);
    await seedSellerAndProducts(db, { codesPerProduct: 10 });
    db.sqlite
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`
      )
      .run();

    // Turn pick_bundle ON strictly in this isolated local SQLite fixture
    const enRes = await updateDigitalFeatureFlag(db, {
      key: 'pick_bundle',
      enabled: true,
      expectedVersion: 1,
      actor: { id: 'admin_1', name: 'Admin', email: 'admin@example.com' },
    });
    assert(enRes.ok, 'Enable pick_bundle in isolated fixture');

    const campRes = await createSellerDigitalBundle(db, 'sel_1', {
      title_vi: 'Combo 2 Mã Tiết Kiệm',
      title_en: 'Pick 2 Value Bundle',
      required_pick_count: 2,
      discount_type: 'FIXED_CORE',
      discount_value: 30,
      max_uses_per_buyer: 1,
      total_quota: 10,
      status: 'ACTIVE',
      items: [
        { product_id: 'p1', max_qty_per_bundle: 1 },
        { product_id: 'p2', max_qty_per_bundle: 1 },
      ],
    });
    assert(campRes.ok && campRes.campaign?.id, `Create bundle failed: ${JSON.stringify(campRes)}`);
    const campaignId = campRes.campaign.id;

    // Buyer A creates TWO open quotes before checking out either
    const qA1 = await createDigitalBundleQuote(db, {
      campaignId,
      buyerId: 'buyer_a',
      selections: [{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: 1 }],
    });
    const qA2 = await createDigitalBundleQuote(db, {
      campaignId,
      buyerId: 'buyer_a',
      selections: [{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: 1 }],
    });
    assert(qA1.ok && qA2.ok && qA1.quote?.quote_id && qA2.quote?.quote_id, 'Buyer A should hold 2 open quotes');

    const postBundleOrder = async (buyerId: string, _email: string, quoteId: string) => {
      const tok = await createSignedToken(buyerId, TEST_JWT_SECRET);
      const req = new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bundle_quote_id: quoteId, payment_preference: 'CORE' }),
      });
      const resp = await multiOrderPost({
        request: req,
        env: { DB: db, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY } as any,
      } as any);
      return { status: resp.status, body: (await resp.json()) as any };
    };

    // Sequential checkout for Buyer A: 1st succeeds, 2nd fails with 409 BUNDLE_BUYER_LIMIT_REACHED (VI/EN)
    const rA1 = await postBundleOrder('buyer_a', 'buyera@example.com', qA1.quote.quote_id);
    assert(rA1.status === 200 && rA1.body.success, `1st order for buyer_a must succeed: ${JSON.stringify(rA1)}`);
    const rA2 = await postBundleOrder('buyer_a', 'buyera@example.com', qA2.quote.quote_id);
    assert(rA2.status === 409 && rA2.body.code === 'BUNDLE_BUYER_LIMIT_REACHED', `2nd sequential order must return 409 BUNDLE_BUYER_LIMIT_REACHED, got ${rA2.status} ${JSON.stringify(rA2.body)}`);
    assert(Boolean(rA2.body.error) && Boolean(rA2.body.error_en), '409 response must include bilingual VI and EN messages');

    // Concurrent checkout for Buyer B holding 2 open quotes!
    const qB1 = await createDigitalBundleQuote(db, {
      campaignId,
      buyerId: 'buyer_b',
      selections: [{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: 1 }],
    });
    const qB2 = await createDigitalBundleQuote(db, {
      campaignId,
      buyerId: 'buyer_b',
      selections: [{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: 1 }],
    });
    assert(qB1.ok && qB2.ok, 'Buyer B should hold 2 open quotes');

    const [rB1, rB2] = await Promise.all([
      postBundleOrder('buyer_b', 'buyerb@example.com', qB1.quote.quote_id),
      postBundleOrder('buyer_b', 'buyerb@example.com', qB2.quote.quote_id),
    ]);
    const statusesB = [rB1.status, rB2.status].sort();
    assert(statusesB[0] === 200 && statusesB[1] === 409, `Concurrent double-quote must yield [200, 409], got ${JSON.stringify([rB1, rB2])}`);
    const rejectedB = rB1.status === 409 ? rB1 : rB2;
    assert(rejectedB.body.code === 'BUNDLE_BUYER_LIMIT_REACHED' && Boolean(rejectedB.body.error_en), `Concurrent reject must be bilingual 409 BUNDLE_BUYER_LIMIT_REACHED: ${JSON.stringify(rejectedB)}`);

    // Distinct Buyer C succeeds with their own quota!
    const qC1 = await createDigitalBundleQuote(db, {
      campaignId,
      buyerId: 'buyer_c',
      selections: [{ product_id: 'p1', quantity: 1 }, { product_id: 'p2', quantity: 1 }],
    });
    const rC1 = await postBundleOrder('buyer_c', 'buyerc@example.com', qC1.quote.quote_id);
    assert(rC1.status === 200 && rC1.body.success, `Distinct buyer C must succeed: ${JSON.stringify(rC1)}`);

    // Strict DB invariants: 3 parent orders, 6 child orders, used_count=3, 3 CONVERTED quotes, 6 RESERVED codes & 14 IN_STOCK codes
    const s = db.sqlite as DatabaseSync;
    const parentCnt = (s.prepare('SELECT COUNT(*) AS c FROM seller_parent_orders').get() as any).c;
    const childCnt = (s.prepare('SELECT COUNT(*) AS c FROM seller_orders').get() as any).c;
    const usedCnt = (s.prepare('SELECT used_count FROM digital_bundle_campaigns WHERE id = ?').get(campaignId) as any).used_count;
    const convCnt = (s.prepare("SELECT COUNT(*) AS c FROM digital_bundle_quotes WHERE campaign_id = ? AND status = 'CONVERTED'").get(campaignId) as any).c;
    const resCodes = (s.prepare("SELECT COUNT(*) AS c FROM seller_codes WHERE status = 'RESERVED'").get() as any).c;
    const freeCodes = (s.prepare("SELECT COUNT(*) AS c FROM seller_codes WHERE status = 'IN_STOCK'").get() as any).c;

    assert(parentCnt === 3 && childCnt === 6, `Expected 3 parent / 6 child orders, got ${parentCnt}/${childCnt}`);
    assert(usedCnt === 3 && convCnt === 3, `Expected used_count=3 & converted=3, got ${usedCnt}/${convCnt}`);
    assert(resCodes === 6 && freeCodes === 14, `Expected 6 RESERVED & 14 IN_STOCK (rejected quotes rolled back!), got ${resCodes}/${freeCodes}`);
  });

  // =========================================================================
  // M4: `digital_watch` fair wrap-around cursor + dynamic Admin batch_limit + independent event hook
  // =========================================================================
  await test('M4: digital_watch cron cursor advances past unmatched front rules, honors Admin batch_limit & keeps event hooks independent', async () => {
    const db = createSqliteD1();
    bootstrapSchema(db.sqlite);
    await ensureDigitalFeatureSeeds(db);
    const s = db.sqlite as DatabaseSync;

    s.prepare("INSERT INTO members (id, username, email, balance) VALUES ('owner_w', 'ow', 'ow@example.com', 100)").run();
    s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_w', 'owner_w', 'Watch Shop', 'watch-shop', 'ACTIVE')").run();
    // p_unmatched has 0 stock; p_ready has 2 codes IN_STOCK
    s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type) VALUES ('p_unmatched', 'sel_w', 'g1', 'Out Of Stock Pack', 100, 'APPROVED', 'digital')").run();
    s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type) VALUES ('p_ready', 'sel_w', 'g1', 'Ready Pack', 100, 'APPROVED', 'digital')").run();
    s.prepare("INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode) VALUES ('p_unmatched', 'sel_w', 'INVENTORY'), ('p_ready', 'sel_w', 'INVENTORY')").run();
    s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES ('sc_r1', 'sel_w', 'p_ready', 'enc1', 'IN_STOCK'), ('sc_r2', 'sel_w', 'p_ready', 'enc2', 'IN_STOCK')").run();

    // Enable digital_watch with Admin batch_limit = 5
    const upd1 = await updateDigitalFeatureFlag(db, {
      key: 'digital_watch',
      enabled: true,
      expectedVersion: 1,
      config: { batch_limit: 5, max_rules_per_user: 30, email_enabled: false },
      actor: { id: 'admin_1', name: 'Admin', email: 'admin@example.com' },
    });
    assert(upd1.ok, 'Enable digital_watch with batch_limit=5');

    // Insert 12 active rules with deterministic ascending IDs: dwr_01..dwr_11 watch p_unmatched, dwr_12 watches p_ready
    for (let i = 1; i <= 12; i++) {
      const id = `dwr_${String(i).padStart(2, '0')}`;
      const prodId = i === 12 ? 'p_ready' : 'p_unmatched';
      s.prepare(
        `INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, variant_key, condition_type, notify_in_app, status, last_condition_met, last_matched_epoch)
         VALUES (?, ?, 'sel_w', ?, 'default', 'RESTOCK', 1, 'ACTIVE', 0, 0)`
      ).run(id, `u_${i}`, prodId);
    }

    const callCron = async () => {
      const req = new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
        method: 'POST',
        headers: { Authorization: `Bearer ${TEST_CRON_SECRET}` },
      });
      const resp = await cronBillingSweepPost({
        request: req,
        env: { DB: db, CRON_SECRET: TEST_CRON_SECRET } as any,
      } as any);
      return { status: resp.status, body: (await resp.json()) as any };
    };

    // Sweep 1 via real Cron endpoint -> evaluates 5 rules (dwr_01..dwr_05), cursor moves to dwr_05
    const c1 = await callCron();
    assert(c1.status === 200 && c1.body.digital_watch_sweep.ok, `Cron sweep 1 failed: ${JSON.stringify(c1)}`);
    assert(c1.body.digital_watch_sweep.applied_limit === 5 && c1.body.digital_watch_sweep.evaluated === 5, `Sweep 1 must honor Admin batch_limit=5 (got ${JSON.stringify(c1.body.digital_watch_sweep)})`);
    assert(c1.body.digital_watch_sweep.cursor_after === 'dwr_05', `Cursor after sweep 1 must be dwr_05 (got ${c1.body.digital_watch_sweep.cursor_after})`);

    // Independent event hook must NOT disturb the cron cursor!
    await evaluateDigitalWatchRules(db, { productId: 'p_unmatched', sellerId: 'sel_w', limit: 50 });
    const cursorRow = s.prepare('SELECT value FROM system_settings WHERE key = ?').get(DIGITAL_WATCH_CRON_CURSOR_KEY) as any;
    assert(JSON.parse(cursorRow.value).last_rule_id === 'dwr_05', 'Event hook MUST NOT disturb cron cursor');

    // Sweep 2 -> dwr_06..dwr_10
    const c2 = await callCron();
    assert(c2.body.digital_watch_sweep.evaluated === 5 && c2.body.digital_watch_sweep.cursor_after === 'dwr_10', `Sweep 2 cursor should be dwr_10 (got ${JSON.stringify(c2.body.digital_watch_sweep)})`);

    // Admin dynamically updates batch_limit to 6 -> Sweep 3 honors 6 immediately, reaches dwr_12, notifies it & wraps around!
    const upd2 = await updateDigitalFeatureFlag(db, {
      key: 'digital_watch',
      enabled: true,
      expectedVersion: 2,
      config: { batch_limit: 6, max_rules_per_user: 30, email_enabled: false },
      actor: { id: 'admin_1', name: 'Admin', email: 'admin@example.com' },
    });
    assert(upd2.ok, 'Update batch_limit to 6');

    const c3 = await callCron();
    assert(c3.body.digital_watch_sweep.applied_limit === 6, `Sweep 3 must immediately reflect Admin batch_limit=6 (got ${c3.body.digital_watch_sweep.applied_limit})`);
    assert(c3.body.digital_watch_sweep.notified === 1, `Tail rule dwr_12 MUST be notified on Sweep 3 (got ${JSON.stringify(c3.body.digital_watch_sweep)})`);
    const notifs = s.prepare("SELECT rule_id, match_epoch FROM digital_watch_notifications WHERE rule_id = 'dwr_12'").all() as any[];
    assert(notifs.length === 1 && notifs[0].match_epoch === 1, 'Exact 1 notification for tail rule dwr_12');

    // Turning flag OFF skips cleanly
    await updateDigitalFeatureFlag(db, {
      key: 'digital_watch',
      enabled: false,
      expectedVersion: 3,
      actor: { id: 'admin_1', name: 'Admin', email: 'admin@example.com' },
    });
    const cOff = await callCron();
    assert(cOff.status === 200 && cOff.body.digital_watch_sweep.ok === true && cOff.body.digital_watch_sweep.skipped === true, 'Flag OFF must skip cleanly');
  });

  // =========================================================================
  // M5: `digital_watch` atomic state transition + notification INSERT fault injection, concurrency, and rematch cycle
  // =========================================================================
  await test('M5: digital_watch rolls back state on notification INSERT fault, retries exact 1 notif, handles concurrency & match->unmatch->rematch (exact 2)', async () => {
    let failNotifInsert = true;
    const db = createSqliteD1({
      onBeforeRun(sql) {
        if (failNotifInsert && /INSERT\s+INTO\s+digital_watch_notifications/i.test(sql)) {
          throw new Error('INJECTED_WATCH_NOTIFICATION_INSERT_FAULT');
        }
      },
      delayMsForSql(sql) {
        return /SELECT r\.\*/i.test(sql) ? 10 : 0;
      },
    });
    bootstrapSchema(db.sqlite);
    await ensureDigitalFeatureSeeds(db);
    const s = db.sqlite as DatabaseSync;

    s.prepare("INSERT INTO members (id, username, email, balance) VALUES ('own_m5', 'om5', 'om5@example.com', 100), ('u_m5', 'um5', 'um5@example.com', 100), ('u_m5_conc', 'um5c', 'um5c@example.com', 100), ('u_m5_noapp', 'um5n', 'um5n@example.com', 100)").run();
    s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_m5', 'own_m5', 'Shop M5', 'shop-m5', 'ACTIVE')").run();
    s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type) VALUES ('p_m5', 'sel_m5', 'g1', 'Pack M5', 100, 'APPROVED', 'digital')").run();
    s.prepare("INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode) VALUES ('p_m5', 'sel_m5', 'INVENTORY')").run();

    await updateDigitalFeatureFlag(db, {
      key: 'digital_watch',
      enabled: true,
      expectedVersion: 1,
      actor: { id: 'admin_1', name: 'Admin', email: 'admin@example.com' },
    });

    // Create RESTOCK rule while p_m5 has 0 stock (last_condition_met=0), then restock to trigger edge 0 -> 1
    const rule1 = await createWatchRule(db, 'u_m5', {
      product_id: 'p_m5',
      condition_type: 'RESTOCK',
      notify_in_app: true,
    });
    assert(rule1.ok && rule1.rule?.id, 'Create in-app watch rule');
    const rId = rule1.rule.id;
    s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES ('sc_m5_1', 'sel_m5', 'p_m5', 'enc_m5', 'IN_STOCK')").run();

    // 1. Fault injected at INSERT notification -> rule MUST roll back to last_condition_met=0, last_matched_epoch=0!
    const evFail = await evaluateDigitalWatchRules(db, { productId: 'p_m5', sellerId: 'sel_m5' });
    assert(evFail.ok === false && evFail.failed_notifications === 1 && evFail.notified === 0, `Expected failed_notifications=1, got ${JSON.stringify(evFail)}`);
    const rowAfterFail = s.prepare('SELECT last_condition_met, last_matched_epoch FROM digital_watch_rules WHERE id = ?').get(rId) as any;
    const notifAfterFail = (s.prepare('SELECT COUNT(*) AS c FROM digital_watch_notifications WHERE rule_id = ?').get(rId) as any).c;
    assert(rowAfterFail.last_condition_met === 0 && rowAfterFail.last_matched_epoch === 0 && notifAfterFail === 0, `Rule state MUST roll back on INSERT fault (got ${JSON.stringify(rowAfterFail)}, notifs=${notifAfterFail})`);

    // 2. Clear fault & retry -> exact 1 notification for epoch 1
    failNotifInsert = false;
    const evRetry = await evaluateDigitalWatchRules(db, { productId: 'p_m5', sellerId: 'sel_m5' });
    assert(evRetry.ok === true && evRetry.notified === 1, `Retry should succeed with notified=1 (got ${JSON.stringify(evRetry)})`);
    const notifs1 = s.prepare('SELECT match_epoch FROM digital_watch_notifications WHERE rule_id = ? ORDER BY match_epoch ASC').all(rId) as any[];
    assert(notifs1.length === 1 && notifs1[0].match_epoch === 1, 'Must have exact 1 notification at epoch 1');

    // 3. Unmatch (out of stock) -> reset last_condition_met=0 -> rematch (restock) -> exact 2 notifications (epoch 1 & 2)
    s.prepare("UPDATE seller_codes SET status = 'SOLD' WHERE id = 'sc_m5_1'").run();
    const evReset = await evaluateDigitalWatchRules(db, { productId: 'p_m5', sellerId: 'sel_m5' });
    assert(evReset.ok && evReset.reset_count === 1, 'Unmatch must reset last_condition_met to 0');

    s.prepare("UPDATE seller_codes SET status = 'IN_STOCK' WHERE id = 'sc_m5_1'").run();
    const evRematch = await evaluateDigitalWatchRules(db, { productId: 'p_m5', sellerId: 'sel_m5' });
    assert(evRematch.ok && evRematch.notified === 1, 'Rematch must create 2nd notification');
    const notifs2 = s.prepare('SELECT match_epoch FROM digital_watch_notifications WHERE rule_id = ? ORDER BY match_epoch ASC').all(rId) as any[];
    assert(notifs2.length === 2 && notifs2[0].match_epoch === 1 && notifs2[1].match_epoch === 2, `Expected epochs [1,2], got ${JSON.stringify(notifs2)}`);

    // 4. Two concurrent evaluators on a fresh matching rule -> exact 1 notification + non-in-app rule transitions with 0 in-app rows
    s.prepare("INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, variant_key, condition_type, notify_in_app, status, last_condition_met, last_matched_epoch) VALUES ('dwr_conc', 'u_m5_conc', 'sel_m5', 'p_m5', 'default', 'RESTOCK', 1, 'ACTIVE', 0, 0)").run();
    s.prepare("INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, variant_key, condition_type, notify_in_app, status, last_condition_met, last_matched_epoch) VALUES ('dwr_noapp', 'u_m5_noapp', 'sel_m5', 'p_m5', 'default', 'RESTOCK', 0, 'ACTIVE', 0, 0)").run();
    const [eA, eB] = await Promise.all([
      evaluateDigitalWatchRules(db, { productId: 'p_m5', sellerId: 'sel_m5' }),
      evaluateDigitalWatchRules(db, { productId: 'p_m5', sellerId: 'sel_m5' }),
    ]);
    assert(eA.ok && eB.ok && eA.notified + eB.notified === 1, `Concurrent evaluators must notify exact 1 time (got ${eA.notified} + ${eB.notified})`);
    const concNotifs = (s.prepare("SELECT COUNT(*) AS c FROM digital_watch_notifications WHERE rule_id = 'dwr_conc'").get() as any).c;
    const noAppState = s.prepare("SELECT last_condition_met, last_matched_epoch FROM digital_watch_rules WHERE id = 'dwr_noapp'").get() as any;
    const noAppNotifs = (s.prepare("SELECT COUNT(*) AS c FROM digital_watch_notifications WHERE rule_id = 'dwr_noapp'").get() as any).c;
    assert(concNotifs === 1, `Concurrent rule must have exact 1 notification row (got ${concNotifs})`);
    assert(noAppState.last_condition_met === 1 && noAppState.last_matched_epoch === 1 && noAppNotifs === 0, 'Non-in-app rule must transition without inserting IN_APP row');
  });

  // =========================================================================
  // M5.2 (Muse #4 - 06/12): Simultaneous batch INSERT failure + post-batch verify SELECT failure
  // on dataset > batch_limit with deterministic IDs, cursor pinning (incl. wrap-around),
  // operational error sanitization, benign concurrent delete & concurrent dual-evaluator safety.
  // =========================================================================
  await test('M5.2 (Muse #4): Simultaneous batch write & verify read faults fail phase, pin cursor across > batch_limit & wrap-around, and distinguish benign deletion', async () => {
    let failInsertRuleId: string | null = 'dwr_m4_03';
    let failVerifySelectRuleId: string | null = 'dwr_m4_03';
    let deleteBeforeBatchRuleId: string | null = null;

    const db = createSqliteD1({
      onBeforeRun(sql, params) {
        if (
          failInsertRuleId &&
          /INSERT\s+INTO\s+digital_watch_notifications/i.test(sql) &&
          params.includes(failInsertRuleId)
        ) {
          throw new Error('SQLITE_BUSY: raw_internal_stack_should_not_leak_write');
        }
        if (
          failVerifySelectRuleId &&
          /SELECT\s+status,\s*last_condition_met,\s*last_matched_epoch\s+FROM\s+digital_watch_rules/i.test(sql) &&
          params.includes(failVerifySelectRuleId)
        ) {
          throw new Error('SQLITE_IOERR: raw_internal_stack_should_not_leak_read');
        }
      },
    });
    // Simulate a real external concurrent DELETE right before the rule's atomic batch begins (outside its SQLite tx)
    const origWatchBatch = db.batch.bind(db);
    db.batch = async (stmts: any[]) => {
      if (
        deleteBeforeBatchRuleId &&
        stmts.some(
          (st) =>
            /UPDATE\s+digital_watch_rules\s+SET\s+last_condition_met\s*=\s*CASE/i.test(st._sql) &&
            (st._bound || []).includes(deleteBeforeBatchRuleId)
        )
      ) {
        db.sqlite.prepare('DELETE FROM digital_watch_rules WHERE id = ?').run(deleteBeforeBatchRuleId);
        deleteBeforeBatchRuleId = null;
        throw new Error('FOREIGN KEY / NOT NULL abort because concurrent DELETE removed target rule');
      }
      return origWatchBatch(stmts);
    };
    bootstrapSchema(db.sqlite);
    await ensureDigitalFeatureSeeds(db);
    const s = db.sqlite as DatabaseSync;

    s.prepare("INSERT INTO members (id, username, email, balance) VALUES ('own_m4', 'om4', 'om4@example.com', 100), ('u_m4', 'um4', 'um4@example.com', 100)").run();
    s.prepare("INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_m4', 'own_m4', 'Shop M4', 'shop-m4', 'ACTIVE')").run();
    s.prepare("INSERT INTO seller_products (id, seller_id, game_slug, name, price_core, status, product_type) VALUES ('p_unmet', 'sel_m4', 'g1', 'Unmet Pack', 100, 'APPROVED', 'digital'), ('p_met', 'sel_m4', 'g1', 'Met Pack', 100, 'APPROVED', 'digital')").run();
    s.prepare("INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode) VALUES ('p_unmet', 'sel_m4', 'INVENTORY'), ('p_met', 'sel_m4', 'INVENTORY')").run();
    // p_met has live stock; p_unmet has 0 stock
    s.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES ('sc_m4_1', 'sel_m4', 'p_met', 'enc_m4', 'IN_STOCK')").run();

    await updateDigitalFeatureFlag(db, {
      key: 'digital_watch',
      enabled: true,
      expectedVersion: 1,
      config: { batch_limit: 5, max_rules_per_user: 30, email_enabled: false },
      actor: { id: 'admin_1', name: 'Admin', email: 'admin@example.com' },
    });

    // Seed 8 deterministic ordered rules (> batch_limit=5) with distinct users:
    // 01,02 unmet; 03 met (will hit simultaneous write+read fault); 04,05 unmet; 06 met (concurrent delete); 07,08 unmet
    for (let i = 1; i <= 8; i++) {
      const id = `dwr_m4_${String(i).padStart(2, '0')}`;
      const uid = `u_m4_${String(i).padStart(2, '0')}`;
      s.prepare("INSERT INTO members (id, username, email, balance) VALUES (?, ?, ?, 100)").run(uid, uid, `${uid}@example.com`);
      const prod = i === 3 || i === 6 ? 'p_met' : 'p_unmet';
      s.prepare(
        "INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, variant_key, condition_type, notify_in_app, status, last_condition_met, last_matched_epoch) VALUES (?, ?, 'sel_m4', ?, 'default', 'RESTOCK', 1, 'ACTIVE', 0, 0)"
      ).run(id, uid, prod);
    }

    // Sweep 1: dwr_m4_01..05 -> dwr_m4_03 hits BOTH write INSERT fault AND verify SELECT fault!
    const sw1 = await evaluateDigitalWatchRules(db, { useCronCursor: true });
    assert(sw1.ok === false, `Sweep 1 MUST fail when both write & verify read fail (got ${JSON.stringify(sw1)})`);
    assert(sw1.failed_notifications === 1 && sw1.notified === 0, `Expected 1 failed notification and 0 sent (got ${JSON.stringify(sw1)})`);
    assert(sw1.cursor_after === 'dwr_m4_02', `Cursor MUST stay pinned at dwr_m4_02 before failed rule dwr_m4_03 (got ${sw1.cursor_after})`);
    assert(
      sw1.error === 'WATCH_NOTIFY_BATCH_AND_VERIFY_READ_FAILED' && !String(sw1.error).includes('raw_internal_stack'),
      `Operational error code only without leaking internal SQL stack (got ${sw1.error})`
    );
    const notifAfterSw1 = (s.prepare("SELECT COUNT(*) AS c FROM digital_watch_notifications WHERE rule_id = 'dwr_m4_03'").get() as any).c;
    assert(notifAfterSw1 === 0, 'No notification inserted while fault active');

    // Clear faults -> Sweep 2 starts right at dwr_m4_03 (> dwr_m4_02), notifies dwr_m4_03 strictly once,
    // and tests benign concurrent deletion on dwr_m4_06 in the same batch (dwr_m4_03..07)!
    failInsertRuleId = null;
    failVerifySelectRuleId = null;
    deleteBeforeBatchRuleId = 'dwr_m4_06';
    const sw2 = await evaluateDigitalWatchRules(db, { useCronCursor: true });
    assert(sw2.ok === true && sw2.failed_notifications === 0 && sw2.notified === 1, `Sweep 2 should recover dwr_m4_03 once & treat deleted dwr_m4_06 as benign (got ${JSON.stringify(sw2)})`);
    assert(sw2.cursor_after === 'dwr_m4_07', `Cursor should advance cleanly to dwr_m4_07 (got ${sw2.cursor_after})`);
    const notifM4_03 = s.prepare("SELECT id, match_epoch FROM digital_watch_notifications WHERE rule_id = 'dwr_m4_03'").all() as any[];
    assert(notifM4_03.length === 1 && notifM4_03[0].match_epoch === 1, 'User receives strictly 1 notification after recovery');
    const notifM4_06 = (s.prepare("SELECT COUNT(*) AS c FROM digital_watch_notifications WHERE rule_id = 'dwr_m4_06'").get() as any).c;
    assert(notifM4_06 === 0, 'Deleted rule emits 0 notifications');

    // Wrap-around boundary fault test: cursor is at dwr_m4_07 -> next batch is [dwr_m4_08, dwr_m4_01, dwr_m4_02, dwr_m4_03, dwr_m4_04].
    // Make dwr_m4_01 match & fail write+verify -> cursor MUST pin at dwr_m4_08 so next sweep wraps right to dwr_m4_01!
    s.prepare("UPDATE digital_watch_rules SET product_id = 'p_met' WHERE id = 'dwr_m4_01'").run();
    failInsertRuleId = 'dwr_m4_01';
    failVerifySelectRuleId = 'dwr_m4_01';
    const sw3 = await evaluateDigitalWatchRules(db, { useCronCursor: true });
    assert(sw3.ok === false && sw3.failed_notifications === 1 && sw3.cursor_after === 'dwr_m4_08', `Wrap-around failure on dwr_m4_01 must pin cursor at dwr_m4_08 (got ${JSON.stringify(sw3)})`);

    failInsertRuleId = null;
    failVerifySelectRuleId = null;
    const sw4 = await evaluateDigitalWatchRules(db, { useCronCursor: true });
    assert(sw4.ok === true && sw4.notified === 1, `Recovery sweep after wrap-around pin notifies dwr_m4_01 once (got ${JSON.stringify(sw4)})`);
    const notifM4_01 = s.prepare("SELECT id FROM digital_watch_notifications WHERE rule_id = 'dwr_m4_01'").all() as any[];
    assert(notifM4_01.length === 1, 'dwr_m4_01 receives strictly 1 notification on retry');

    // Dual concurrent evaluators on fresh matching rule -> strictly 1 notification
    s.prepare("INSERT INTO digital_watch_rules (id, user_id, seller_id, product_id, variant_key, condition_type, notify_in_app, status, last_condition_met, last_matched_epoch) VALUES ('dwr_m4_conc', 'u_m4', 'sel_m4', 'p_met', 'default', 'RESTOCK', 1, 'ACTIVE', 0, 0)").run();
    const [rA, rB] = await Promise.all([
      evaluateDigitalWatchRules(db, { productId: 'p_met', sellerId: 'sel_m4' }),
      evaluateDigitalWatchRules(db, { productId: 'p_met', sellerId: 'sel_m4' }),
    ]);
    assert(rA.ok && rB.ok && rA.notified + rB.notified === 1, `Dual concurrent evaluators notify exact once (got ${rA.notified} + ${rB.notified})`);
    assert((s.prepare("SELECT COUNT(*) AS c FROM digital_watch_notifications WHERE rule_id = 'dwr_m4_conc'").get() as any).c === 1, 'Exact 1 DB notification for concurrent match');
  });

  // =========================================================================
  // M6, M7, K1, K4: Frontend Popover/Anchor, Dashboard snapshot/0 preservation, UTF-8 Log Guard, PeerMarketModule
  // =========================================================================
  await test('M6/M7/K1/K4: LanguageSelector Top-Layer Popover, Dashboard cached server snapshot & genuine-0, UTF-8 Log Guard, and PeerMarketModule labels', async () => {
    // M6
    const langSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/LanguageSelector.tsx'), 'utf8');
    const cssSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/index.css'), 'utf8');
    assert(langSrc.includes("popover: 'auto'") && langSrc.includes('popovertarget') && langSrc.includes("focusgroup: 'menu nomemory'"), 'LanguageSelector must use native Popover Top Layer + focusgroup');
    assert(cssSrc.includes('@supports (position-area: block-end)') && cssSrc.includes('@supports not (position-area: block-end)'), 'index.css must gate Anchor Positioning inside @supports');

    // M7
    const dashSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/DashboardModule.tsx'), 'utf8');
    const svcSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/services/adminDataService.ts'), 'utf8');
    assert(svcSrc.includes('getCachedServerDashboardStats') && svcSrc.includes('this.lastServerDashboardStats = json'), 'adminDataService must persist last verified server stats snapshot');
    assert(dashSrc.includes('adminDataService.getCachedServerDashboardStats()'), 'DashboardModule must hydrate from cached server snapshot on re-entry');
    assert(dashSrc.includes('Number.isFinite(Number(serverCatalog.totalCodes))') && !dashSrc.includes('Number(effectiveServerStats.stats.catalog?.totalCodes) > 0'), 'DashboardModule must preserve genuine 0 from server catalog');
    assert(dashSrc.includes("const giftcodesDisplayValue: string | number = isCatalogLoading ? '...' : metrics.totalGiftcodes"), 'DashboardModule must avoid flashing stale local 2503 while first server fetch is loading');

    // K1: UTF-8 Log Guard passes across ALL monitored release logs AND 84465ed deploy log is plain-UTF-8 grep-able!
    const utf8Scan = scanDocsLogEncodings(path.join(REPO_ROOT, 'docs'));
    assert(utf8Scan.ok && utf8Scan.failures.length === 0, `UTF-8 log guard failures: ${JSON.stringify(utf8Scan.failures)}`);
    const dep844 = fs.readFileSync(path.join(REPO_ROOT, 'docs/deploy_all_84465ed.log'), 'utf8');
    for (const marker of ['DIRTY_PRE=0', 'DIRTY_WARNINGS=0', 'DIRTY_POST=0', 'DEPLOY_ALL_EXIT=0']) {
      assert(dep844.includes(marker), `docs/deploy_all_84465ed.log must contain plain UTF-8 ${marker}`);
    }

    // K4: PeerMarketModule count/chip parity & symmetric VI/EN keys
    const peerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/PeerMarketModule.tsx'), 'utf8');
    const viJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    assert(peerSrc.includes('pilotSellersSummary') && peerSrc.includes('aria-pressed={selected}'), 'PeerMarketModule must show selected/total summary and aria-pressed');
    for (const k of ['pilotSellersSummary', 'pilotSellersNoneSelectedHint', 'pilotSellerBadgeAllowed', 'pilotSellerBadgeCandidate']) {
      assert(Boolean(viJson.peerMarket?.admin?.[k]) && Boolean(enJson.peerMarket?.admin?.[k]), `Missing VI/EN key peerMarket.admin.${k}`);
    }
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
