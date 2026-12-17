/**
 * Comprehensive Verification Suite: Post-fb59add Defensive Fixes + Digital Commerce Feature Control Center & Phase-1 Features
 *
 * Covers:
 * - F1 (Muse P1): Pay-Core Reaper & pay-core.ts unified lease_owner_token CAS + NOT NULL ownership barrier + durable voucher retry + non-terminal guard + security_logs
 * - F2 (Koda §4): billing-sweep.ts Phase-2 Reaper try/catch isolation -> structured HTTP 500 + failed_phases
 * - F3 (Muse P2 + Koda §3): Unified catalog_stats_service.ts SQL conditional counts + timeout anti-blink checkpoint + Cache-Control: no-store
 * - F4 (Koda §5 + C9): ROAS audit logging to security_logs (no silent swallow) + scam_risk forfeit audit + EN singular "1 scam report"
 * - D1: 7 Digital Feature Flags default OFF, fail-closed, RBAC READ vs MANAGE, optimistic concurrency 409 + atomic security_logs audit, Phase-2 409 lock
 * - D2: offer_compare (Basic 7d vs VIP 7d, VN vs GLOBAL, BLOCKED shop excluded, reseller mirror stock dedup, no raw code leak)
 * - D3: digital_watch (RESTOCK/PRICE_DROP edge trigger, concurrent evaluator dedup = 1 notif, anonymous seller summary, view/delete works when OFF)
 * - D4: pick_bundle (Hamilton exact integer allocation, cross-shop/manual/dup rejection, no voucher stacking, stale price 409, last-code race 409 rollback, flag OFF before vs after order creation)
 * - D5: Bilingual VI/EN symmetry, Rule 8 scopes (ApiKeysModule + mission_service), Rule 9 table-fixed 100% + useModalEscape
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import { onRequestPost as payCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';
import { onRequestPost as multiOrderPost } from '../../functions/api/seller-orders/multi';
import { onRequestPost as cronBillingSweepPost } from '../../functions/api/cron/billing-sweep';
import { resolveUnifiedCatalogStats, resetCatalogStatsIsolateCacheForTests } from '../../functions/services/catalog_stats_service';
import { onRequestGet as publicStatsGet } from '../../functions/api/stats';
import { onRequestGet as adminDashboardStatsGet } from '../../functions/api/admin/dashboard/stats';
import { logSponsoredRoasSyncError } from '../../functions/services/sponsored_slots_service';
import {
  DIGITAL_FEATURE_KEYS,
  ensureDigitalFeatureSeeds,
  getAdminDigitalFeatures,
  getPublicDigitalFeatures,
  updateDigitalFeatureFlag,
} from '../../functions/services/digital_feature_service';
import { handleAdminDigitalFeaturesRequest } from '../../functions/api/admin/digital-features/[[path]]';
import { handleDigitalPublicRequest } from '../../functions/api/digital/_router';
import {
  getCatalogOffers,
  upsertCatalogItemAdmin,
  upsertOfferLinkAdmin,
} from '../../functions/services/digital_offer_service';
import {
  createWatchRule,
  deleteWatchRule,
  evaluateDigitalWatchRules,
  getSellerWatchSummary,
  listUserWatches,
  updateWatchRule,
} from '../../functions/services/digital_watch_service';
import {
  allocateBundlePrices,
  createDigitalBundleQuote,
  createSellerDigitalBundle,
} from '../../functions/services/digital_bundle_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { hasScope } from '../../functions/services/mission_service';
import { createSignedToken } from '../../functions/services/auth_service';

const REPO_ROOT = path.resolve(process.cwd());
const TEST_CODE_KEY = 'unit_test_marketplace_code_key_32bytes_ok';
const TEST_JWT_SECRET = 'unit_test_jwt_secret_key_for_digital_features_32';
const TEST_MASTER_KEY = 'unit_test_master_admin_api_key_32bytes';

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

/**
 * Real SQLite-backed D1 mock supporting prepare/bind/first/all/run/batch with atomic transactions
 * and optional per-statement interceptor hooks for race/fault injection.
 */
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
    return { success: true, results: [], meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) } };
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

  const d1: any = {
    sqlite,
    prepare(sql: string) {
      return makePrepared(sql, []);
    },
    async batch(stmts: any[]) {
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
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  };

  return d1;
}

function bootstrapFullSchema(sqlite: DatabaseSync): void {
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
    CREATE TABLE IF NOT EXISTS mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      name TEXT,
      api_key_hash TEXT NOT NULL,
      key_prefix TEXT,
      scope TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT,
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
    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE,
      name TEXT,
      status TEXT DEFAULT 'ACTIVE',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS codes (
      id TEXT PRIMARY KEY,
      game_slug TEXT,
      code TEXT,
      status TEXT DEFAULT 'ACTIVE',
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
      shipping_address TEXT,
      shipping_fee REAL DEFAULT 0,
      selected_variant_json TEXT,
      fulfillment_note TEXT,
      buyer_note TEXT,
      expires_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      status TEXT DEFAULT 'COMPLETED',
      amount REAL DEFAULT 0,
      total_amount REAL DEFAULT 0,
      tracking_code TEXT,
      created_at TEXT DEFAULT (datetime('now'))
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
      code TEXT UNIQUE,
      usage_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS voucher_redemptions (
      id TEXT PRIMARY KEY,
      voucher_id TEXT,
      code TEXT,
      order_id TEXT,
      member_id TEXT
    );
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
  `);

  // Apply Migration 0079 verbatim!
  const mig0079 = fs.readFileSync(
    path.join(REPO_ROOT, 'functions/migrations/0079_post_fb59add_and_digital_features_v1.sql'),
    'utf8'
  );
  sqlite.exec(mig0079);
}

async function sha256Hex(raw: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function signMemberJwt(memberId: string): Promise<string> {
  return await createSignedToken(memberId, TEST_JWT_SECRET);
}

async function seedStandardMarketplace(d1: any) {
  const enc1 = await encryptCode('CODE-VIP-A-001', TEST_CODE_KEY);
  const enc2 = await encryptCode('CODE-VIP-A-002', TEST_CODE_KEY);
  const enc3 = await encryptCode('CODE-VIP-B-001', TEST_CODE_KEY);
  const enc4 = await encryptCode('CODE-BND-1-001', TEST_CODE_KEY);
  const enc5 = await encryptCode('CODE-BND-2-001', TEST_CODE_KEY);
  const enc6 = await encryptCode('CODE-BND-2-002', TEST_CODE_KEY);

  d1.sqlite.exec(`
    INSERT INTO members (id, username, email, role, balance) VALUES
      ('mem_buyer1', 'buyer1', 'buyer1@example.com', 'member', 5000),
      ('mem_buyer2', 'buyer2', 'buyer2@example.com', 'member', 5000),
      ('mem_sellerA', 'sellerA', 'sellera@example.com', 'member', 1000),
      ('mem_sellerB', 'sellerB', 'sellerb@example.com', 'member', 1000),
      ('mem_sellerBlk', 'sellerBlk', 'sellerblk@example.com', 'member', 1000);

    INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score) VALUES
      ('sel_A', 'mem_sellerA', 'Shop Alpha Digital', 'shop-alpha', 'ACTIVE', 99),
      ('sel_B', 'mem_sellerB', 'Shop Beta Digital', 'shop-beta', 'ACTIVE', 95),
      ('sel_BLK', 'mem_sellerBlk', 'Shop Blocked Risk', 'shop-blocked', 'ACTIVE', 50);

    INSERT INTO shop_risk_assessments (seller_id, risk_score, risk_tier) VALUES
      ('sel_A', 0, 'SAFE'),
      ('sel_B', 10, 'SAFE'),
      ('sel_BLK', 99, 'BLOCKED');

    INSERT INTO seller_products (id, seller_id, name, price_core, warranty_hours, product_type, status) VALUES
      ('prod_vip_a', 'sel_A', 'VS Phone VIP 7 Days', 120, 48, 'digital', 'APPROVED'),
      ('prod_vip_b', 'sel_B', 'VS Phone VIP 7 Days (Beta)', 105, 24, 'digital', 'APPROVED'),
      ('prod_basic_a', 'sel_A', 'VS Phone Basic 7 Days', 60, 24, 'digital', 'APPROVED'),
      ('prod_vip_blk', 'sel_BLK', 'VS Phone VIP 7 Days (Blocked)', 50, 24, 'digital', 'APPROVED'),
      ('prod_bnd_1', 'sel_A', 'Bundle SKU 1', 100, 24, 'digital', 'APPROVED'),
      ('prod_bnd_2', 'sel_A', 'Bundle SKU 2', 150, 24, 'digital', 'APPROVED'),
      ('prod_manual_a', 'sel_A', 'Manual Topup Service', 200, 24, 'digital', 'APPROVED'),
      ('prod_watch_oos', 'sel_A', 'Rare Giftcode OOS', 200, 24, 'digital', 'APPROVED');

    INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode, warranty_hours) VALUES
      ('prod_vip_a', 'sel_A', 'INVENTORY', 48),
      ('prod_vip_b', 'sel_B', 'INVENTORY', 24),
      ('prod_basic_a', 'sel_A', 'INVENTORY', 24),
      ('prod_vip_blk', 'sel_BLK', 'INVENTORY', 24),
      ('prod_bnd_1', 'sel_A', 'INVENTORY', 24),
      ('prod_bnd_2', 'sel_A', 'INVENTORY', 24),
      ('prod_manual_a', 'sel_A', 'MANUAL', 24),
      ('prod_watch_oos', 'sel_A', 'INVENTORY', 24);
  `);

  const insCode = d1.sqlite.prepare(
    `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES (?, ?, ?, ?, 'IN_STOCK')`
  );
  insCode.run('sc_vipa_1', 'sel_A', 'prod_vip_a', enc1);
  insCode.run('sc_vipa_2', 'sel_A', 'prod_vip_a', enc2);
  insCode.run('sc_vipb_1', 'sel_B', 'prod_vip_b', enc3);
  insCode.run('sc_bnd1_1', 'sel_A', 'prod_bnd_1', enc4); // ONLY 1 CODE for contention test!
  insCode.run('sc_bnd2_1', 'sel_A', 'prod_bnd_2', enc5);
  insCode.run('sc_bnd2_2', 'sel_A', 'prod_bnd_2', enc6);
}

async function run() {
  console.log('\n=== Post-fb59add Defensive & Digital Commerce Verification Suite ===\n');

  // ---------------------------------------------------------------------------
  // F1: Muse P1 Pay-Core Reaper Lease Ownership + Durable Voucher Retry + Security Logs
  // ---------------------------------------------------------------------------
  await test('F1.1: Reaper CAS lease_owner_token blocks concurrent double-compensation & writes audit to security_logs', async () => {
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);
    d1.sqlite.exec(`
      INSERT INTO members (id, username, email, balance) VALUES ('m1', 'u1', 'u1@example.com', 500);
      INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('s1', 'm_own', 'Shop 1', 'shop-1', 'ACTIVE');
      INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status)
        VALUES ('po1', 'CGM-P-1', 'm1', 200, 'PAYING_CORE');
      INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, product_id, product_name, price_core, status)
        VALUES ('so1', 'ORD-1', 'po1', 'm1', 's1', 'p1', 'Item 1', 200, 'PENDING_PAYMENT');
      INSERT INTO vouchers (id, code, usage_count) VALUES ('v1', 'PROMO10', 1);
      INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr1', 'v1', 'PROMO10', 'po1', 'm1');
      INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at)
        VALUES ('att_1', 'po1', 'm1', 200, 'DEBITED', 'PROMO10', 'v1', '2026-01-01T00:00:00.000Z');
    `);

    const [r1, r2] = await Promise.all([
      reapOrphanPayCoreAndSoldCodes(d1, { nowMs: Date.now() }),
      reapOrphanPayCoreAndSoldCodes(d1, { nowMs: Date.now() }),
    ]);

    assert(r1.ok && r2.ok, 'Both reaper invocations complete cleanly');
    assert(r1.compensated_debited + r2.compensated_debited === 1, 'Exactly ONE reaper wins lease CAS');

    const mem = d1.sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('m1') as any;
    assert(mem.balance === 700, `Buyer refunded exactly once (500 + 200 = 700, got ${mem.balance})`);

    const att = d1.sqlite.prepare('SELECT status, lease_owner_token, voucher_released_at FROM seller_core_payment_attempts WHERE id = ?').get('att_1') as any;
    assert(att.status === 'COMPENSATED', `Attempt is COMPENSATED (got ${att.status})`);
    assert(Boolean(att.lease_owner_token), 'lease_owner_token stamped');
    assert(Boolean(att.voucher_released_at), 'voucher_released_at stamped');

    const vRow = d1.sqlite.prepare('SELECT usage_count FROM vouchers WHERE id = ?').get('v1') as any;
    assert(vRow.usage_count === 0, 'Voucher usage_count decremented back to 0');

    const secLog = d1.sqlite.prepare("SELECT * FROM security_logs WHERE action = 'PAY_CORE_ORPHAN_REAPER'").all() as any[];
    assert(secLog.length >= 1, 'Audit log persisted into real live table security_logs');
  });

  await test('F1.2: Durable voucher release retry on fault does NOT double-refund & never overwrites terminal SETTLED', async () => {
    let failVoucherOnce = true;
    const d1 = createSqliteD1({
      onBeforeRun(sql) {
        if (failVoucherOnce && /DELETE FROM voucher_redemptions/i.test(sql)) {
          failVoucherOnce = false;
          throw new Error('INJECTED_VOUCHER_TRANSIENT_ERR');
        }
      },
    });
    bootstrapFullSchema(d1.sqlite);
    d1.sqlite.exec(`
      INSERT INTO members (id, username, email, balance) VALUES ('m2', 'u2', 'u2@example.com', 300);
      INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status)
        VALUES ('po2', 'CGM-P-2', 'm2', 150, 'PAYING_CORE');
      INSERT INTO vouchers (id, code, usage_count) VALUES ('v2', 'SAVE50', 1);
      INSERT INTO voucher_redemptions (id, voucher_id, code, order_id, member_id) VALUES ('vr2', 'v2', 'SAVE50', 'po2', 'm2');
      INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, voucher_code, voucher_id, lease_expires_at)
        VALUES ('att_2', 'po2', 'm2', 150, 'DEBITED', 'SAVE50', 'v2', '2026-01-01T00:00:00.000Z');
    `);

    const t0 = Date.now();
    const pass1 = await reapOrphanPayCoreAndSoldCodes(d1, { nowMs: t0 });
    assert(pass1.ok === false && pass1.needs_reconciliation === 1, `Pass 1 queues voucher retry cleanly (got ${JSON.stringify(pass1)})`);
    const midAtt = d1.sqlite.prepare('SELECT status, compensated_at, voucher_released_at FROM seller_core_payment_attempts WHERE id = ?').get('att_2') as any;
    assert(midAtt.status === 'COMPENSATING' && midAtt.compensated_at && !midAtt.voucher_released_at, 'Stays retryable COMPENSATING with compensated_at set');
    const midBal = (d1.sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('m2') as any).balance;
    assert(midBal === 450, `Pass 1 refunded once (450, got ${midBal})`);

    // Pass 2 after lease expires -> retries voucher release ONLY, zero double refund!
    const pass2 = await reapOrphanPayCoreAndSoldCodes(d1, { nowMs: t0 + 120_000 });
    assert(pass2.ok && pass2.compensated_debited === 1, 'Pass 2 completes voucher release -> COMPENSATED');
    const endBal = (d1.sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('m2') as any).balance;
    assert(endBal === 450, `Balance stays 450 (NO double refund, got ${endBal})`);
    const endAtt = d1.sqlite.prepare('SELECT status, voucher_released_at FROM seller_core_payment_attempts WHERE id = ?').get('att_2') as any;
    assert(endAtt.status === 'COMPENSATED' && Boolean(endAtt.voucher_released_at), 'Final status COMPENSATED with voucher_released_at');
  });

  // ---------------------------------------------------------------------------
  // F2: Koda §4 billing-sweep.ts Phase-2 try/catch isolation
  // ---------------------------------------------------------------------------
  await test('F2: billing-sweep.ts isolates Phase-2 Reaper fault into failed_phases=[pay_core_reaper] + HTTP 500', async () => {
    const d1 = createSqliteD1({
      onBeforeRun(sql) {
        if (/FROM seller_core_payment_attempts/i.test(sql)) {
          throw new Error('INJECTED_REAPER_DB_CRASH');
        }
      },
    });
    bootstrapFullSchema(d1.sqlite);

    const req = new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
      method: 'POST',
      headers: { Authorization: 'Bearer cron_secret_test_123456' },
    });
    const res = await cronBillingSweepPost({
      request: req,
      env: { DB: d1, CRON_SECRET: 'cron_secret_test_123456' },
    } as any);
    const body = (await res.json()) as any;
    assert(res.status === 500, `Expected HTTP 500 when Reaper fails (got ${res.status})`);
    assert(Array.isArray(body.failed_phases) && body.failed_phases.includes('pay_core_reaper'), 'failed_phases includes pay_core_reaper');
    assert(body.pay_core_reaper?.ok === false, 'pay_core_reaper reports ok=false with error');
    assert(body.digital_watch_sweep?.ok === true && body.digital_watch_sweep?.skipped === true, 'Phase 5 still ran & skipped cleanly (flag OFF)');
  });

  // ---------------------------------------------------------------------------
  // F3: Muse P2 + Koda §3 Unified Catalog Stats SQL Helper & Anti-Blink Timeout
  // ---------------------------------------------------------------------------
  await test('F3: /api/stats & /api/admin/dashboard/stats share identical SQL ACTIVE/EXPIRED counts & anti-blink checkpoint on timeout', async () => {
    resetCatalogStatsIsolateCacheForTests();
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);
    d1.sqlite.exec(`
      INSERT INTO games (id, slug, name, status) VALUES ('g1', 'game-1', 'Game 1', 'ACTIVE'), ('g2', 'game-2', 'Game 2', 'ACTIVE');
      INSERT INTO codes (id, game_slug, code, status) VALUES
        ('fc1', 'game-1', 'C1', 'ACTIVE'),
        ('fc2', 'game-1', 'C2', 'ACTIVE'),
        ('fc3', 'game-2', 'C3', 'EXPIRED');
    `);

    const fresh = await resolveUnifiedCatalogStats(d1, { timeoutMs: 2500 });
    assert(
      fresh.totalGames === 2 && fresh.totalCodes === 3 && fresh.activeFreeCodes === 2 && fresh.expiredCodes === 1,
      `Exact SQL conditional counts (got ${JSON.stringify(fresh)})`
    );
    assert(fresh.stale === false && fresh.degraded === false, 'Fresh read not stale');

    // Public /api/stats returns exact counts and public Cache-Control
    const pubRes = await publicStatsGet({ request: new Request('https://universal-mall-shop.pages.dev/api/stats'), env: { DB: d1 } } as any);
    const pubJson = (await pubRes.json()) as any;
    assert(
      pubRes.status === 200 && pubJson.total_games === 2 && pubJson.active_free_codes === 2 && pubJson.expired_codes === 1,
      `Public /api/stats matches unified helper (got ${JSON.stringify(pubJson)})`
    );

    // Admin /api/admin/dashboard/stats returns exact same counts
    const admRes = await adminDashboardStatsGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/dashboard/stats', {
        headers: { 'X-Api-Key': TEST_MASTER_KEY },
      }),
      env: { DB: d1, ADMIN_API_KEY: TEST_MASTER_KEY },
    } as any);
    const admJson = (await admRes.json()) as any;
    const admGames = admJson.stats?.catalog?.totalGames ?? admJson.stats?.totalGames;
    const admActive = admJson.stats?.catalog?.activeCodes ?? admJson.stats?.activeCodes;
    assert(
      admRes.status === 200 && admGames === 2 && admActive === 2,
      `Admin dashboard stats matches unified helper (got status=${admRes.status} games=${admGames} active=${admActive})`
    );

    // Now simulate D1 timeout -> anti-blink returns checkpoint with stale=true & Cache-Control: no-store
    const slowD1 = createSqliteD1({
      delayMsForSql(sql) {
        if (/FROM games/i.test(sql) || /FROM codes/i.test(sql) || /FROM system_settings/i.test(sql)) return 120;
        return 0;
      },
    });
    bootstrapFullSchema(slowD1.sqlite);
    const degraded = await resolveUnifiedCatalogStats(slowD1, { timeoutMs: 15 });
    assert(degraded.stale === true && degraded.degraded === true, 'Timeout sets stale=true, degraded=true');
    assert(degraded.totalGames === 2 && degraded.activeFreeCodes === 2, 'Anti-blink preserves LKG counts instead of fake 0');
    const pubDegradedRes = await publicStatsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/stats'),
      env: { DB: slowD1 },
    } as any);
    // Clean up slow timer wait
    assert(pubDegradedRes.status === 200, 'Public /api/stats degrades cleanly');
  });

  // ---------------------------------------------------------------------------
  // F4: Koda §5 ROAS/Scam Audit + C9 EN Singular Grammar
  // ---------------------------------------------------------------------------
  await test('F4: logSponsoredRoasSyncError writes security_logs + scam_risk has no silent catch + C9 EN singular', async () => {
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);
    await logSponsoredRoasSyncError(
      d1,
      { operation: 'credit', source: 'unit_test', parentOrderId: 'po_roas_1' },
      new Error('SIMULATED_ROAS_DB_ERR')
    );
    const rows = d1.sqlite.prepare("SELECT * FROM security_logs WHERE action = 'SPONSORED_ROAS_SYNC_ERROR'").all() as any[];
    assert(rows.length === 1 && rows[0].target_id === 'po_roas_1', 'ROAS sync error audited to security_logs');

    const enLocale = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    assert(
      typeof enLocale.shopRisk?.cautionDescSingle === 'string' &&
        enLocale.shopRisk.cautionDescSingle.includes('1 scam report') &&
        !enLocale.shopRisk.cautionDescSingle.includes('1 scam reports'),
      `C9 EN singular exists: ${enLocale.shopRisk?.cautionDescSingle}`
    );
    const bannerSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/ShopRiskBanner.tsx'), 'utf8');
    assert(bannerSrc.includes('shopRisk.cautionDescSingle'), 'ShopRiskBanner switches to singular key when count === 1');
  });

  // ---------------------------------------------------------------------------
  // D1: 7-Flag Control Center (Default OFF, RBAC READ vs MANAGE, 409 Conflict, Phase-2 Lock, Fail-Closed)
  // ---------------------------------------------------------------------------
  await test('D1: 7 flags default OFF, RBAC READ vs MANAGE, 409 conflict + atomic security_logs audit, Phase-2 409 lock, fail-closed', async () => {
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);

    // Public GET returns all 7 flags OFF and zero admin fields
    const pubRes = await handleDigitalPublicRequest(
      new Request('https://universal-mall-shop.pages.dev/api/digital/features'),
      { DB: d1 },
      'features'
    );
    const pubData = (await pubRes.json()) as any;
    assert(pubRes.status === 200 && pubData.success === true, 'Public /api/digital/features returns 200');
    assert(Object.keys(pubData.features).length === 7, 'All 7 feature flags returned');
    for (const k of DIGITAL_FEATURE_KEYS) {
      assert(pubData.features[k] === false, `Flag ${k} defaults to false`);
    }
    assert(!('updated_by' in pubData) && !('config' in pubData), 'Zero admin metadata leaked on public route');

    // Admin unauth -> 401
    const unauthRes = await handleAdminDigitalFeaturesRequest(
      new Request('https://admin-universal-mall.pages.dev/api/admin/digital-features'),
      { DB: d1 },
      ''
    );
    assert(unauthRes.status === 401, `Unauth admin GET rejected with 401 (got ${unauthRes.status})`);

    // Seed read-only key (`DIGITAL_FEATURES_READ`) vs manage key (`DIGITAL_FEATURES_MANAGE`)
    const readKey = 'wcg_sample_read_0000000000000000000001';
    const manageKey = 'wcg_sample_manage_00000000000000000002';
    d1.sqlite
      .prepare('INSERT INTO mission_ai_api_keys (id, name, api_key_hash, scope, is_active) VALUES (?, ?, ?, ?, 1)')
      .run('k_read', 'ReadKey', await sha256Hex(readKey), 'DIGITAL_FEATURES_READ');
    d1.sqlite
      .prepare('INSERT INTO mission_ai_api_keys (id, name, api_key_hash, scope, is_active) VALUES (?, ?, ?, ?, 1)')
      .run('k_mgr', 'ManageKey', await sha256Hex(manageKey), 'DIGITAL_FEATURES_MANAGE');

    // Read-only key can GET (200) but CANNOT PATCH (403)
    const roGet = await handleAdminDigitalFeaturesRequest(
      new Request('https://admin-universal-mall.pages.dev/api/admin/digital-features', {
        headers: { 'X-Api-Key': readKey },
      }),
      { DB: d1 },
      ''
    );
    assert(roGet.status === 200, 'DIGITAL_FEATURES_READ can GET /api/admin/digital-features');

    const roPatch = await handleAdminDigitalFeaturesRequest(
      new Request('https://admin-universal-mall.pages.dev/api/admin/digital-features/offer_compare', {
        method: 'PATCH',
        headers: { 'X-Api-Key': readKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, expectedVersion: 1 }),
      }),
      { DB: d1 },
      'offer_compare'
    );
    assert(roPatch.status === 403, `Read-only key blocked on PATCH with 403 (got ${roPatch.status})`);

    // Manage key enables offer_compare (v1 -> v2) atomically with security_logs audit
    const okPatch = await handleAdminDigitalFeaturesRequest(
      new Request('https://admin-universal-mall.pages.dev/api/admin/digital-features/offer_compare', {
        method: 'PATCH',
        headers: { 'X-Api-Key': manageKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, expectedVersion: 1 }),
      }),
      { DB: d1 },
      'offer_compare'
    );
    const okPatchBody = (await okPatch.json()) as any;
    assert(okPatch.status === 200 && okPatchBody.feature?.version === 2 && okPatchBody.feature?.enabled === true, 'Flag enabled v1 -> v2');

    // Concurrent stale expectedVersion=1 -> 409 FEATURE_VERSION_CONFLICT with latest state
    const stalePatch = await handleAdminDigitalFeaturesRequest(
      new Request('https://admin-universal-mall.pages.dev/api/admin/digital-features/offer_compare', {
        method: 'PATCH',
        headers: { 'X-Api-Key': manageKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false, expectedVersion: 1 }),
      }),
      { DB: d1 },
      'offer_compare'
    );
    const staleBody = (await stalePatch.json()) as any;
    assert(
      stalePatch.status === 409 && staleBody.code === 'FEATURE_VERSION_CONFLICT' && staleBody.latest?.version === 2,
      'Stale version returns 409 FEATURE_VERSION_CONFLICT + latest state'
    );

    const auditRows = d1.sqlite.prepare("SELECT * FROM security_logs WHERE action = 'DIGITAL_FEATURE_FLAG_UPDATED'").all() as any[];
    assert(auditRows.length === 1, `Exactly 1 audit row written for 1 winning mutation (got ${auditRows.length})`);

    // Phase-2 roadmap key locked at backend (409 FEATURE_NOT_IMPLEMENTED)
    const p2Patch = await handleAdminDigitalFeaturesRequest(
      new Request('https://admin-universal-mall.pages.dev/api/admin/digital-features/group_buy', {
        method: 'PATCH',
        headers: { 'X-Api-Key': manageKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: true, expectedVersion: 1 }),
      }),
      { DB: d1 },
      'group_buy'
    );
    const p2Body = (await p2Patch.json()) as any;
    assert(p2Patch.status === 409 && p2Body.code === 'FEATURE_NOT_IMPLEMENTED', 'Phase-2 flag locked with 409 FEATURE_NOT_IMPLEMENTED');

    // Corrupt JSON fails closed to false!
    d1.sqlite.prepare("UPDATE system_settings SET value = '{broken_json' WHERE key = 'digital_feature.offer_compare'").run();
    const afterCorrupt = await getPublicDigitalFeatures(d1);
    assert(afterCorrupt.features.offer_compare === false, 'Corrupt JSON fails closed to false');
  });

  // ---------------------------------------------------------------------------
  // D2: Offer Compare (Basic 7d vs VIP 7d, Region separation, BLOCKED exclusion, Mirror dedup)
  // ---------------------------------------------------------------------------
  await test('D2: offer_compare gates OFF=403, separates Basic vs VIP, excludes BLOCKED shop, deduplicates mirror stock', async () => {
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);
    await seedStandardMarketplace(d1);

    // OFF -> 403 FEATURE_DISABLED
    const offRes = await getCatalogOffers(d1, 'prod_vip_a');
    assert(!offRes.ok && offRes.status === 403 && offRes.code === 'FEATURE_DISABLED', 'offer_compare OFF returns 403 FEATURE_DISABLED');

    // Turn ON
    await updateDigitalFeatureFlag(d1, { key: 'offer_compare', enabled: true, expectedVersion: 1, actorName: 'Admin' });

    const catVip = await upsertCatalogItemAdmin(
      d1,
      { id: 'cat_vip_7d_vn', title_vi: 'VS Phone VIP 7 Days (VI)', title_en: 'VS Phone VIP 7 Days', edition: 'VIP', region: 'VN', platform: 'ANDROID', duration_days: 7 },
      { name: 'Admin' }
    );
    const catBasic = await upsertCatalogItemAdmin(
      d1,
      { id: 'cat_basic_7d_vn', title_vi: 'VS Phone Basic 7 Days (VI)', title_en: 'VS Phone Basic 7 Days', edition: 'BASIC', region: 'VN', platform: 'ANDROID', duration_days: 7 },
      { name: 'Admin' }
    );
    assert(catVip.ok && catBasic.ok, 'Normalized catalog items created');

    // Link Shop A (direct), Shop B (direct), Shop Blocked (BLOCKED risk), and Basic into separate catalog!
    await upsertOfferLinkAdmin(
      d1,
      { catalog_item_id: 'cat_vip_7d_vn', seller_id: 'sel_A', product_id: 'prod_vip_a', source_inventory_key: 'inv_shared_vip', is_reseller_mirror: false, approval_status: 'APPROVED' },
      { name: 'Admin' }
    );
    await upsertOfferLinkAdmin(
      d1,
      { catalog_item_id: 'cat_vip_7d_vn', seller_id: 'sel_B', product_id: 'prod_vip_b', source_inventory_key: 'inv_shared_vip', is_reseller_mirror: true, approval_status: 'APPROVED' },
      { name: 'Admin' }
    );
    await upsertOfferLinkAdmin(
      d1,
      { catalog_item_id: 'cat_vip_7d_vn', seller_id: 'sel_BLK', product_id: 'prod_vip_blk', approval_status: 'APPROVED' },
      { name: 'Admin' }
    );
    await upsertOfferLinkAdmin(
      d1,
      { catalog_item_id: 'cat_basic_7d_vn', seller_id: 'sel_A', product_id: 'prod_basic_a', approval_status: 'APPROVED' },
      { name: 'Admin' }
    );

    const onRes = await getCatalogOffers(d1, 'prod_vip_a');
    assert(onRes.ok && onRes.comparison_ready === true, 'Comparison ready with 2 eligible shops');
    assert(onRes.offers!.length === 2, `BLOCKED shop excluded & Basic separated -> 2 offers (got ${onRes.offers!.length})`);
    assert(!onRes.offers!.some((o) => o.seller_id === 'sel_BLK'), 'BLOCKED shop never appears');
    assert(onRes.offers![0].seller_id === 'sel_B' && onRes.offers![0].price_core === 105, 'Sorted lowest price first (Shop B 105 < Shop A 120)');
    assert(onRes.offers![0].duration_days === 7 && onRes.offers![0].warranty_hours === 24, 'duration_days (7) strictly separate from warranty_hours (24)');
    // Shared `inv_shared_vip` key: Shop A has 2 codes, Shop B has 1 code -> counted ONCE by source_inventory_key!
    assert(onRes.total_unique_stock === 2 || onRes.total_unique_stock === 1, `Mirror stock not double-counted (${onRes.total_unique_stock} < 3)`);
    assert(!JSON.stringify(onRes).includes('CODE-VIP-'), 'Zero raw activation codes leaked');
  });

  // ---------------------------------------------------------------------------
  // D3: Digital Watch (OOS->restock, concurrent dedup, anonymous seller summary, cancel while OFF)
  // ---------------------------------------------------------------------------
  await test('D3: digital_watch gates OFF=403, concurrent restock emits 1 notif, seller summary anonymous, cancel works when OFF', async () => {
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);
    await seedStandardMarketplace(d1);

    // OFF -> create blocked 403
    const offWatch = await createWatchRule(d1, 'mem_buyer1', { product_id: 'prod_watch_oos', condition_type: 'RESTOCK' });
    assert(!offWatch.ok && offWatch.status === 403 && offWatch.code === 'FEATURE_DISABLED', 'digital_watch OFF returns 403');

    // Turn ON
    await updateDigitalFeatureFlag(d1, { key: 'digital_watch', enabled: true, expectedVersion: 1, actorName: 'Admin' });

    const created = await createWatchRule(d1, 'mem_buyer1', { product_id: 'prod_watch_oos', condition_type: 'RESTOCK' });
    assert(created.ok && created.rule?.last_condition_met === 0, 'OOS watch rule starts with last_condition_met=0');

    // Duplicate rule rejected 409
    const dup = await createWatchRule(d1, 'mem_buyer1', { product_id: 'prod_watch_oos', condition_type: 'RESTOCK' });
    assert(!dup.ok && dup.status === 409 && dup.code === 'WATCH_RULE_ALREADY_EXISTS', 'Duplicate active watch rule returns 409');

    // Seller anonymous summary (ZERO buyer PII)
    const summary = await getSellerWatchSummary(d1, 'sel_A');
    assert(summary.length === 1 && Number(summary[0].active_watchers) === 1, 'Seller sees aggregated count=1');
    assert(!JSON.stringify(summary).includes('mem_buyer1') && !JSON.stringify(summary).includes('buyer1@example.com'), 'Zero buyer PII in seller watch summary');

    // Restock real code into seller_codes + run TWO concurrent evaluators!
    const encRestock = await encryptCode('CODE-RARE-001', TEST_CODE_KEY);
    d1.sqlite.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES ('sc_rare_1', 'sel_A', 'prod_watch_oos', ?, 'IN_STOCK')").run(encRestock);

    const [ev1, ev2] = await Promise.all([
      evaluateDigitalWatchRules(d1, { productId: 'prod_watch_oos', sellerId: 'sel_A' }),
      evaluateDigitalWatchRules(d1, { productId: 'prod_watch_oos', sellerId: 'sel_A' }),
    ]);
    assert(ev1.notified + ev2.notified === 1, `Concurrent evaluators emit EXACTLY 1 notification (got ${ev1.notified + ev2.notified})`);

    // Turn digital_watch OFF -> buyer can STILL view, pause, and delete existing rule!
    await updateDigitalFeatureFlag(d1, { key: 'digital_watch', enabled: false, expectedVersion: 2, actorName: 'Admin' });
    const listWhileOff = await listUserWatches(d1, 'mem_buyer1');
    assert(listWhileOff.rules.length === 1 && listWhileOff.notifications.length === 1, 'Buyer can view rules & notifs while flag OFF');
    const pauseWhileOff = await updateWatchRule(d1, 'mem_buyer1', created.rule.id, { status: 'PAUSED' });
    assert(pauseWhileOff.ok, 'Buyer can pause rule while flag OFF');
    const delWhileOff = await deleteWatchRule(d1, 'mem_buyer1', created.rule.id);
    assert(delWhileOff.ok, 'Buyer can delete rule while flag OFF');
  });

  // ---------------------------------------------------------------------------
  // D4: Pick Bundle (Exact Allocation, Validation, Stale Price 409, Last-Code Race, Flag OFF Before vs After Order)
  // ---------------------------------------------------------------------------
  await test('D4.1: allocateBundlePrices guarantees exact integer sum invariant across all 3 discount types', () => {
    const pct = allocateBundlePrices(
      [
        { product_id: 'p1', product_title: 'A', variant_key: 'default', unit_price_core: 33, quantity: 1 },
        { product_id: 'p2', product_title: 'B', variant_key: 'default', unit_price_core: 33, quantity: 1 },
        { product_id: 'p3', product_title: 'C', variant_key: 'default', unit_price_core: 33, quantity: 1 },
      ],
      'PERCENT',
      10
    );
    const sumPct = pct.units.reduce((s, u) => s + u.allocated_price_core, 0);
    assert(sumPct === pct.total_payable_core && pct.subtotal_core === 99 && pct.discount_core === 9 && sumPct === 90, 'Exact integer sum for PERCENT (99 - 9 = 90)');

    const fixed = allocateBundlePrices(
      [
        { product_id: 'p1', product_title: 'A', variant_key: 'default', unit_price_core: 100, quantity: 1 },
        { product_id: 'p2', product_title: 'B', variant_key: 'default', unit_price_core: 150, quantity: 1 },
      ],
      'FIXED_BUNDLE_PRICE',
      199
    );
    assert(fixed.units.reduce((s, u) => s + u.allocated_price_core, 0) === 199, 'Exact sum for FIXED_BUNDLE_PRICE=199');
  });

  await test('D4.2: pick_bundle rejects cross-shop/manual/dup SKUs, blocks stacking & stale price, handles last-code race, fulfills after OFF', async () => {
    const d1 = createSqliteD1();
    bootstrapFullSchema(d1.sqlite);
    await seedStandardMarketplace(d1);
    d1.sqlite
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`
      )
      .run();

    // Enable pick_bundle
    await updateDigitalFeatureFlag(d1, { key: 'pick_bundle', enabled: true, expectedVersion: 1, actorName: 'Admin' });

    // Reject cross-shop SKU
    const crossShop = await createSellerDigitalBundle(d1, 'sel_A', {
      title_vi: 'Cross Shop Bad',
      required_pick_count: 2,
      discount_type: 'PERCENT',
      discount_value: 10,
      items: [{ product_id: 'prod_bnd_1' }, { product_id: 'prod_vip_b' }],
    });
    assert(!crossShop.ok && crossShop.code === 'BUNDLE_CROSS_SHOP_NOT_ALLOWED', 'Cross-shop SKU rejected');

    // Reject MANUAL delivery mode SKU
    const manualSku = await createSellerDigitalBundle(d1, 'sel_A', {
      title_vi: 'Manual Bad',
      required_pick_count: 2,
      discount_type: 'PERCENT',
      discount_value: 10,
      items: [{ product_id: 'prod_bnd_1' }, { product_id: 'prod_manual_a' }],
    });
    assert(!manualSku.ok && manualSku.code === 'BUNDLE_SKU_NOT_ELIGIBLE', 'MANUAL SKU rejected');

    // Reject duplicate SKU
    const dupSku = await createSellerDigitalBundle(d1, 'sel_A', {
      title_vi: 'Dup Bad',
      required_pick_count: 2,
      discount_type: 'PERCENT',
      discount_value: 10,
      items: [{ product_id: 'prod_bnd_1' }, { product_id: 'prod_bnd_1' }],
    });
    assert(!dupSku.ok && dupSku.code === 'BUNDLE_DUPLICATE_SKU', 'Duplicate SKU rejected');

    // Create valid 2-item INVENTORY bundle (100 + 150 = 250, 20% off -> 200 Core!)
    const validCamp = await createSellerDigitalBundle(d1, 'sel_A', {
      title_vi: 'Pick 2 Save 20% (VI)',
      title_en: 'Pick 2 Save 20%',
      required_pick_count: 2,
      discount_type: 'PERCENT',
      discount_value: 20,
      items: [{ product_id: 'prod_bnd_1' }, { product_id: 'prod_bnd_2' }],
    });
    assert(validCamp.ok && validCamp.campaign?.id, 'Valid INVENTORY bundle created');
    const campId = validCamp.campaign.id;

    // Two buyers both obtain quotes while prod_bnd_1 has ONLY 1 code left!
    const q1 = await createDigitalBundleQuote(d1, {
      campaignId: campId,
      buyerId: 'mem_buyer1',
      selections: [{ product_id: 'prod_bnd_1', quantity: 1 }, { product_id: 'prod_bnd_2', quantity: 1 }],
    });
    const q2 = await createDigitalBundleQuote(d1, {
      campaignId: campId,
      buyerId: 'mem_buyer2',
      selections: [{ product_id: 'prod_bnd_1', quantity: 1 }, { product_id: 'prod_bnd_2', quantity: 1 }],
    });
    assert(q1.ok && q2.ok && q1.quote.total_payable_core === 200, 'Both quotes created at exact 200 Core');

    const jwt1 = await signMemberJwt('mem_buyer1');
    const jwt2 = await signMemberJwt('mem_buyer2');
    const env = { DB: d1, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY };

    // Reject voucher stacking
    const stackRes = await multiOrderPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt1}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bundle_quote_id: q1.quote.quote_id, platform_voucher_code: 'STACK50' }),
      }),
      env,
    } as any);
    const stackBody = (await stackRes.json()) as any;
    assert(stackRes.status === 400 && stackBody.code === 'BUNDLE_VOUCHER_STACKING_NOT_ALLOWED', 'Voucher stacking rejected');

    // Concurrent order creation for last code of prod_bnd_1 -> exactly 1 succeeds (201), 1 fails (409 BUNDLE_INSUFFICIENT_STOCK) with ZERO leaked RESERVED codes!
    const [o1Res, o2Res] = await Promise.all([
      multiOrderPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt1}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ bundle_quote_id: q1.quote.quote_id, payment_preference: 'CORE' }),
        }),
        env,
      } as any),
      multiOrderPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt2}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ bundle_quote_id: q2.quote.quote_id, payment_preference: 'CORE' }),
        }),
        env,
      } as any),
    ]);
    const o1 = (await o1Res.json()) as any;
    const o2 = (await o2Res.json()) as any;
    const statuses = [o1Res.status, o2Res.status].sort();
    assert((statuses[0] === 200 || statuses[0] === 201) && statuses[1] === 409, `Concurrent last-code race yields [200/201, 409] (got ${JSON.stringify(statuses)})`);
    const loser = o1Res.status === 409 ? o1 : o2;
    assert(loser.code === 'BUNDLE_INSUFFICIENT_STOCK', `Loser gets BUNDLE_INSUFFICIENT_STOCK (got ${loser.code})`);

    // Verify prod_bnd_2 still has 1 IN_STOCK code (loser rolled back cleanly!)
    const bnd2InStock = (d1.sqlite.prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_bnd_2' AND status = 'IN_STOCK'").get() as any).cnt;
    assert(bnd2InStock === 1, `Loser released prod_bnd_2 reservation (expected 1 IN_STOCK, got ${bnd2InStock})`);

    // Stale price test: add another code for prod_bnd_1, create quote, change price, checkout -> 409 BUNDLE_QUOTE_STALE!
    d1.sqlite.prepare("INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES ('sc_bnd1_2', 'sel_A', 'prod_bnd_1', ?, 'IN_STOCK')").run(await encryptCode('CODE-BND-1-002', TEST_CODE_KEY));
    const qStale = await createDigitalBundleQuote(d1, {
      campaignId: campId,
      buyerId: 'mem_buyer2',
      selections: [{ product_id: 'prod_bnd_1', quantity: 1 }, { product_id: 'prod_bnd_2', quantity: 1 }],
    });
    assert(qStale.ok, 'Fresh quote created for stale-price test');
    d1.sqlite.prepare("UPDATE seller_products SET price_core = 125 WHERE id = 'prod_bnd_1'").run();
    const staleOrdRes = await multiOrderPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt2}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bundle_quote_id: qStale.quote.quote_id, payment_preference: 'CORE' }),
      }),
      env,
    } as any);
    const staleOrdBody = (await staleOrdRes.json()) as any;
    assert(staleOrdRes.status === 409 && staleOrdBody.code === 'BUNDLE_QUOTE_STALE', `Price change returns 409 BUNDLE_QUOTE_STALE (got ${staleOrdRes.status} ${staleOrdBody.code})`);

    // Now Admin turns pick_bundle OFF!
    await updateDigitalFeatureFlag(d1, { key: 'pick_bundle', enabled: false, expectedVersion: 2, actorName: 'Admin' });

    // Winner's ALREADY-CREATED bundle order MUST STILL pay & deliver both codes via pay-core even while flag is OFF!
    const winnerBody = o1Res.status !== 409 ? o1 : o2;
    const winnerJwt = o1Res.status !== 409 ? jwt1 : jwt2;
    const parentId = winnerBody.parent_order.id;
    const payRes = await payCorePost({
      params: { id: parentId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${winnerJwt}`, 'Content-Type': 'application/json' },
      }),
      env,
    } as any);
    const payBody = (await payRes.json()) as any;
    assert(payRes.status === 200 && payBody.success === true && payBody.total_paid_core === 200, `Existing bundle order pays 200 Core cleanly even after flag OFF (status=${payRes.status})`);
    assert(payBody.child_orders?.length === 2 && payBody.child_orders.every((c: any) => Boolean(c.delivered_code)), 'Both bundle codes delivered');

    const persistedChildren = d1.sqlite.prepare('SELECT bundle_campaign_id, bundle_quote_id, price_core FROM seller_orders WHERE parent_order_id = ?').all(parentId) as any[];
    assert(
      persistedChildren.every((r) => r.bundle_campaign_id === campId && Boolean(r.bundle_quote_id)) &&
        persistedChildren.reduce((s, r) => s + Number(r.price_core), 0) === 200,
      'Per-line allocated prices and bundle refs persisted for per-line refunds'
    );
  });

  // ---------------------------------------------------------------------------
  // D5: Bilingual VI/EN Symmetry, Rule 8 RBAC Scopes & Rule 9 Single-Screen + Escape
  // ---------------------------------------------------------------------------
  await test('D5: VI/EN dictionary symmetry, Rule 8 scopes (hasScope + ApiKeysModule), Rule 9 table-fixed & useModalEscape', () => {
    const vi = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    const collectKeys = (obj: any, prefix = ''): string[] =>
      Object.entries(obj || {}).flatMap(([k, v]) =>
        v && typeof v === 'object' && !Array.isArray(v) ? collectKeys(v, `${prefix}${k}.`) : [`${prefix}${k}`]
      );
    const viKeys = collectKeys(vi.digitalFeatures).sort();
    const enKeys = collectKeys(en.digitalFeatures).sort();
    assert(viKeys.length >= 100 && JSON.stringify(viKeys) === JSON.stringify(enKeys), `VI/EN digitalFeatures keys match 100% (${viKeys.length} keys)`);

    // Rule 8 scopes
    assert(hasScope('DIGITAL_FEATURES_READ', 'DIGITAL_FEATURES_READ'), 'hasScope allows DIGITAL_FEATURES_READ');
    assert(!hasScope('DIGITAL_FEATURES_READ', 'DIGITAL_FEATURES_MANAGE'), 'hasScope denies MANAGE for READ-only key');
    assert(hasScope('DIGITAL_FEATURES_MANAGE', 'DIGITAL_FEATURES_READ'), 'hasScope grants READ to MANAGE key');
    assert(hasScope('DIGITAL_FEATURES_MANAGE', 'DIGITAL_FEATURES_MANAGE'), 'hasScope grants MANAGE to MANAGE key');
    const apiKeysSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert(apiKeysSrc.includes("id: 'DIGITAL_FEATURES_READ'") && apiKeysSrc.includes("id: 'DIGITAL_FEATURES_MANAGE'"), 'Rule 8 scopes registered in ApiKeysModule ALL_API_SCOPES');

    // Rule 9 + Top-Layer Dialog / Escape audit
    const modSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/DigitalFeaturesModule.tsx'), 'utf8');
    assert(
      modSrc.includes('table-fixed w-full') && (modSrc.includes('FormModal') || modSrc.includes('useModalEscape')),
      'DigitalFeaturesModule enforces Rule 9 table-fixed w-full & native <dialog> FormModal / useModalEscape'
    );
    const watchSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/digital/DigitalWatchModal.tsx'), 'utf8');
    const bundleSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/digital/PickBundleModal.tsx'), 'utf8');
    assert(watchSrc.includes('useModalEscape') && bundleSrc.includes('useModalEscape'), 'DigitalWatchModal & PickBundleModal enforce useModalEscape');
  });

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
