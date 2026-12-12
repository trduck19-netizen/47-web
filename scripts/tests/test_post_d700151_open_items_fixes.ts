/**
 * Suite #54 — Post-d700151 Open Items Remediation & Regression Guard
 * (Real Cloudflare Pages Function Handlers + SQLite D1 Production Schema `schema/d1_prod_schema.sql`)
 *
 * Covers every open item from post-d700151 audit (§1(b), §4, §5, §6(a), §6(b), §7(a), §7(b), §8(a), §8(f)):
 * - R54.1 [§7(a)]: order_refund_service.ts fail-closed on D1 read errors (seller_ledger HOLD, inventory_codes,
 *                  seller_code_views) across both `orders` and `seller_orders` -> HTTP 500 + rollback_confirmed: true;
 *                  valid zero-HOLD orders still refund cleanly 200.
 * - R54.2 [§7(b)]: releaseDirectGatewayOrderAtomic (confirmReceivedAndRelease & releaseDueSellerOrders) atomic
 *                  db.batch() rollback on D1 fault -> retry converges cleanly once; pre-existing partial ledger
 *                  deadlock guard; pending_balance_core < wholesaleCore rejection; DISPUTED/REPORTED rejection.
 * - R54.3 [§8(f)]: PATCH /api/shipping/:id atomic batch rollback + CAS updated_at 409; webhook healStmts D1 fault
 *                  -> 500 SHIPPING_WEBHOOK_HEAL_FAILED (retryable: true); order_shipping_service lease persist fault
 *                  -> lease_persist_failed: true.
 * - R54.4 [§1(b)]: LanguageContext detectInitialLanguage anti-VI->EN auto-jump (/, /quang-cao, /dieu-khoan,
 *                  /chinh-sach-*), zero passive localStorage.setItem on /en/admin, explicit savedLang honored on /,
 *                  and zero cross-tab storage URL clobber.
 * - R54.5 [§6(a)]: useShopRiskCheck batched fetchShopRiskBatches populates per-seller keys (`s:<sid>|p:`) so
 *                  subsequent single-seller clicks hit synchronously with 0 extra HTTP requests.
 * - R54.6 [§8(a), §5, §6(b), §4]: Source contracts for newsCount null (no hardcoded 277), lazy crawler_sources.json,
 *                  DigitalFeaturesModule Rev badge separation + i18n symmetry, adminAppMarginKiB & KNOWN_ISSUES counters.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { executeAdminOrderRefundAuthoritative } from '../../functions/services/order_refund_service';
import { confirmReceivedAndRelease } from '../../functions/services/escrow_service';
import { releaseDirectGatewayOrderAtomic, releaseDueSellerOrders } from '../../functions/services/marketplace_service';
import { createOrderCarrierShipmentAuthoritative } from '../../functions/services/order_shipping_service';
import * as shippingByIdApi from '../../functions/api/shipping/[id]';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';
import {
  detectExplicitLanguageFromUrl,
  detectInitialLanguage,
  isCanonicalVietnameseOnlyPath,
} from '../../src/context/LanguageContext';
import {
  clearShopRiskCache,
  fetchShopRiskBatches,
  getCachedShopRisk,
  invalidateShopRiskCache,
} from '../../src/hooks/useShopRiskCheck';

const REPO_ROOT = process.cwd();
const TEST_ADMIN_KEY = 'synthetic_admin_key_post_d700151_test';
const TEST_WEBHOOK_SECRET = 'synthetic_webhook_secret_post_d700151';

let passed = 0;

async function step(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function readRepo(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function wrapDbWithFaults(
  db: any,
  opts: {
    failPreparePattern?: RegExp | null;
    failBatchSqlPattern?: RegExp | null;
    beforeBatchHook?: ((stmts: any[]) => void) | null;
  }
) {
  let active = true;
  const proxy = {
    disableFaults() {
      active = false;
    },
    prepare(sql: string) {
      const realStmt = db.prepare(sql);
      const wrapStmt = (boundStmt: any): any => ({
        __sql: sql,
        __real: boundStmt,
        bind(...args: any[]) {
          return wrapStmt(boundStmt.bind(...args));
        },
        async first(...args: any[]) {
          if (active && opts.failPreparePattern && opts.failPreparePattern.test(sql)) {
            throw new Error(`SIMULATED_D1_READ_ERROR: ${sql.slice(0, 60)}`);
          }
          return boundStmt.first(...args);
        },
        async all(...args: any[]) {
          if (active && opts.failPreparePattern && opts.failPreparePattern.test(sql)) {
            throw new Error(`SIMULATED_D1_READ_ERROR: ${sql.slice(0, 60)}`);
          }
          return boundStmt.all(...args);
        },
        async run(...args: any[]) {
          if (active && opts.failPreparePattern && opts.failPreparePattern.test(sql)) {
            throw new Error(`SIMULATED_D1_WRITE_ERROR: ${sql.slice(0, 60)}`);
          }
          return boundStmt.run(...args);
        },
      });
      return wrapStmt(realStmt);
    },
    async batch(stmts: any[]) {
      if (active && opts.beforeBatchHook) {
        opts.beforeBatchHook(stmts);
      }
      if (active && opts.failBatchSqlPattern) {
        const hit = stmts.find((s) => opts.failBatchSqlPattern!.test(String(s?.__sql || '')));
        if (hit) {
          throw new Error(`SIMULATED_D1_BATCH_ERROR: ${String(hit.__sql).slice(0, 60)}`);
        }
      }
      const unwrapped = stmts.map((s) => (s && s.__real ? s.__real : s));
      return db.batch(unwrapped);
    },
    exec(sql: string) {
      return db.exec(sql);
    },
  };
  return proxy;
}

function seedCoreEntities(sqlite: any) {
  sqlite.exec(`
    INSERT INTO members (
      id, username, full_name, display_name, email, password_hash, phone,
      role, status, balance, total_spent, session_token
    ) VALUES
      ('mem_buyer', 'buyer_54', 'Buyer 54', 'Buyer 54', 'buyer54@test.local', 'h', '0901000054', 'MEMBER', 'ACTIVE', 10000, 100000, 'sess_b54'),
      ('mem_seller', 'seller_54', 'Seller 54', 'Seller 54', 'seller54@test.local', 'h', '0902000054', 'MEMBER', 'ACTIVE', 0, 0, 'sess_s54'),
      ('mem_supplier', 'supplier_54', 'Supplier 54', 'Supplier 54', 'sup54@test.local', 'h', '0903000054', 'MEMBER', 'ACTIVE', 0, 0, 'sess_sup54');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, status, reputation_score,
      pending_balance_core, available_balance_core, withdrawn_balance_core
    ) VALUES
      ('sel_reseller', 'mem_seller', 'Shop Reseller 54', 'shop-reseller-54', 'ACTIVE', 100, 100000, 0, 0),
      ('sel_supplier', 'mem_supplier', 'Shop Supplier 54', 'shop-supplier-54', 'ACTIVE', 100, 200000, 0, 0);

    INSERT INTO seller_products (
      id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity
    ) VALUES
      ('sp_54_dig', 'sel_reseller', 'sf4', 'Goi Test 54 Digital', '/logo.webp', 100000, 'APPROVED', 'digital', 10),
      ('sp_54_phy', 'sel_reseller', 'gear', 'Goi Test 54 Physical', '/logo.webp', 120000, 'APPROVED', 'physical', 10);
  `);
}

async function main() {
  console.log('=== Suite #54: Post-d700151 Open Items Remediation & Regression Guard ===');

  // -------------------------------------------------------------------------
  // R54.1 [§7(a)]: order_refund_service fail-closed on D1 read errors
  // -------------------------------------------------------------------------
  await step('R54.1 [§7(a)]: order_refund_service fails closed 500 on D1 precheck errors (orders & seller_orders) while allowing valid 0-HOLD refunds', async () => {
    // 1a. Branch A (orders): fault on seller_ledger HOLD -> 500 ORDER_REFUND_PRECHECK_READ_FAILED
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO orders (
            id, order_code, member_id, seller_id, product_id, product_title, product_type,
            unit_price, subtotal_amount, total_amount, payment_method, payment_status,
            customer_name, customer_phone, status, escrow_status, created_at, updated_at
          ) VALUES (
            'ord_7a_plat_1', 'PLAT-7A-1', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Goi Platform', 'digital',
            100000, 100000, 100000, 'WALLET', 'PAID',
            'Buyer 54', '0901000054', 'PROCESSING', 'HELD', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
          );
        `);
        const faultyDb = wrapDbWithFaults(db, { failPreparePattern: /FROM\s+seller_ledger/i });
        const res = await executeAdminOrderRefundAuthoritative(faultyDb as any, {
          targetId: 'ord_7a_plat_1',
          refundOpId: 'op_54_7a_plat_1',
          actorName: 'super_admin_test',
          reason: 'Test fault on HOLD',
        });
        assert.equal(res.httpStatus, 500, `Expected 500 on orders HOLD read fault, got ${res.httpStatus}: ${JSON.stringify(res.body)}`);
        assert.equal(res.body.error_code, 'ORDER_REFUND_PRECHECK_READ_FAILED');
        assert.equal(res.body.rollback_confirmed, true);
        const buyer = sqlite.prepare(`SELECT balance FROM members WHERE id = 'mem_buyer'`).get();
        const ord = sqlite.prepare(`SELECT status FROM orders WHERE id = 'ord_7a_plat_1'`).get();
        assert.equal(Number(buyer.balance), 10000, 'Buyer balance must stay 10000 on precheck failure');
        assert.equal(ord.status, 'PROCESSING', 'Order must stay PROCESSING');
      } finally {
        sqlite.close();
      }
    }

    // 1b. Branch A (orders): fault on inventory_codes -> 500 ORDER_REFUND_PRECHECK_READ_FAILED
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO orders (
            id, order_code, member_id, seller_id, product_id, product_title, product_type,
            unit_price, subtotal_amount, total_amount, payment_method, payment_status,
            customer_name, customer_phone, status, escrow_status, created_at, updated_at
          ) VALUES (
            'ord_7a_plat_2', 'PLAT-7A-2', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Goi Platform', 'digital',
            100000, 100000, 100000, 'WALLET', 'PAID',
            'Buyer 54', '0901000054', 'PROCESSING', 'HELD', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
          );
        `);
        const faultyDb = wrapDbWithFaults(db, { failPreparePattern: /FROM\s+inventory_codes/i });
        const res = await executeAdminOrderRefundAuthoritative(faultyDb as any, {
          targetId: 'ord_7a_plat_2',
          refundOpId: 'op_54_7a_plat_2',
          actorName: 'super_admin_test',
          reason: 'Test fault on inventory_codes',
        });
        assert.equal(res.httpStatus, 500, `Expected 500 on inventory_codes fault, got ${res.httpStatus}: ${JSON.stringify(res.body)}`);
        assert.equal(res.body.error_code, 'ORDER_REFUND_PRECHECK_READ_FAILED');
        assert.equal(res.body.rollback_confirmed, true);
      } finally {
        sqlite.close();
      }
    }

    // 1c. Branch B (seller_orders): fault on seller_ledger HOLD -> 500 SELLER_LEDGER_READ_FAILED
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
          VALUES ('sord_7a_1', 'UM-7A-1', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Goi 7A', 100000, 'PAID', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
          INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
          VALUES ('hold_7a_1', 'sel_reseller', 'sord_7a_1', 'HOLD', 100000, 100000, 0, 0, 'system', 'HOLD', '2026-12-01T00:00:00Z');
        `);
        const faultyDb = wrapDbWithFaults(db, { failPreparePattern: /FROM\s+seller_ledger/i });
        const res = await executeAdminOrderRefundAuthoritative(faultyDb as any, {
          targetId: 'sord_7a_1',
          refundOpId: 'op_54_7a_sord_1',
          actorName: 'super_admin_test',
          reason: 'Test fault on seller_ledger HOLD',
        });
        assert.equal(res.httpStatus, 500, `Expected 500 on seller_ledger read fault, got ${res.httpStatus}: ${JSON.stringify(res.body)}`);
        assert.equal(res.body.error_code, 'SELLER_LEDGER_READ_FAILED');
        assert.equal(res.body.rollback_confirmed, true);
        const buyer = sqlite.prepare(`SELECT balance FROM members WHERE id = 'mem_buyer'`).get();
        const seller = sqlite.prepare(`SELECT pending_balance_core FROM sellers WHERE id = 'sel_reseller'`).get();
        assert.equal(Number(buyer.balance), 10000);
        assert.equal(Number(seller.pending_balance_core), 100000);
      } finally {
        sqlite.close();
      }
    }

    // 1d. Branch B (seller_orders): fault on seller_code_views -> 500 CODE_EXPOSURE_CHECK_FAILED (never restocks SOLD code)
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, order_id, created_at, updated_at)
          VALUES ('code_7a_1', 'sel_reseller', 'sp_54_dig', 'enc_secret', 'SOLD', 'sord_7a_2', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
          INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, code_id, price_core, status, created_at, updated_at)
          VALUES ('sord_7a_2', 'UM-7A-2', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Goi 7A Code', 'code_7a_1', 100000, 'PAID', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
          INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
          VALUES ('hold_7a_2', 'sel_reseller', 'sord_7a_2', 'HOLD', 100000, 100000, 0, 0, 'system', 'HOLD', '2026-12-01T00:00:00Z');
        `);
        const faultyDb = wrapDbWithFaults(db, { failPreparePattern: /FROM\s+seller_code_views/i });
        const res = await executeAdminOrderRefundAuthoritative(faultyDb as any, {
          targetId: 'sord_7a_2',
          refundOpId: 'op_54_7a_sord_2',
          actorName: 'super_admin_test',
          reason: 'Test fault on code exposure check',
        });
        assert.equal(res.httpStatus, 500, `Expected 500 on code exposure check fault, got ${res.httpStatus}: ${JSON.stringify(res.body)}`);
        assert.equal(res.body.error_code, 'CODE_EXPOSURE_CHECK_FAILED');
        assert.equal(res.body.rollback_confirmed, true);
        const codeRow = sqlite.prepare(`SELECT status FROM seller_codes WHERE id = 'code_7a_1'`).get();
        assert.equal(codeRow.status, 'SOLD', 'Code must stay SOLD when exposure check fails');
      } finally {
        sqlite.close();
      }
    }

    // 1e. Positive regression: legitimate seller_order with 0 HOLD ledger rows refunds cleanly 200
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
          VALUES ('sord_7a_nohold', 'UM-7A-NOHOLD', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Goi No Hold', 50000, 'PAID', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
        `);
        const res = await executeAdminOrderRefundAuthoritative(db as any, {
          targetId: 'sord_7a_nohold',
          refundOpId: 'op_54_7a_nohold',
          actorName: 'super_admin_test',
          reason: 'Valid zero-HOLD refund',
        });
        assert.equal(res.httpStatus, 200, `Expected 200 for valid 0-HOLD order, got ${res.httpStatus}: ${JSON.stringify(res.body)}`);
        const buyer = sqlite.prepare(`SELECT balance FROM members WHERE id = 'mem_buyer'`).get();
        assert.equal(Number(buyer.balance), 60000);
      } finally {
        sqlite.close();
      }
    }
  });

  // -------------------------------------------------------------------------
  // R54.2 [§7(b)]: releaseDirectGatewayOrderAtomic rollback, retry, deadlock & guards
  // -------------------------------------------------------------------------
  await step('R54.2 [§7(b)]: DIRECT_MOMO/DIRECT_SEPAY affiliate release is atomic, rolls back on fault, converges on retry, prevents deadlock & guards pending/DISPUTED', async () => {
    const { raw: sqlite, db } = createProdSchemaD1Harness();
    try {
      seedCoreEntities(sqlite);
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, status, payment_channel, is_affiliate_order, supplier_seller_id,
          affiliate_wholesale_reserved_core, pending_manual_code, created_at, updated_at
        ) VALUES
          ('sord_7b_momo', 'UM-7B-MOMO', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Aff MoMo', 100000, 'PAID', 'DIRECT_MOMO', 1, 'sel_supplier', 70000, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('sord_7b_sepay', 'UM-7B-SEPAY', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Aff SePay', 100000, 'PAID', 'DIRECT_SEPAY', 1, 'sel_supplier', 70000, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('sord_7b_deadlock', 'UM-7B-DL', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Aff Partial Legacy', 100000, 'PAID', 'DIRECT_MOMO', 1, 'sel_supplier', 50000, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('sord_7b_lowpend', 'UM-7B-LP', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Aff Low Pending', 100000, 'PAID', 'DIRECT_MOMO', 1, 'sel_supplier', 999999, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('sord_7b_disputed', 'UM-7B-DISP', 'mem_buyer', 'sel_reseller', 'sp_54_dig', 'Aff Disputed', 100000, 'DISPUTED', 'DIRECT_MOMO', 1, 'sel_supplier', 10000, 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
      `);

      // 2a. Fault on INSERT INTO seller_ledger in confirmReceivedAndRelease -> rollback cleanly
      const faultyBatchDb = wrapDbWithFaults(db, { failBatchSqlPattern: /INSERT\s+INTO\s+seller_ledger/i });
      const failConfirm = await confirmReceivedAndRelease(faultyBatchDb as any, 'sord_7b_momo', 'mem_buyer', 'buyer_confirm', false);
      assert.equal(failConfirm.success, false, 'confirmReceivedAndRelease MUST return success=false on batch fault');
      const ordAfterFail = sqlite.prepare(`SELECT status, released_at FROM seller_orders WHERE id = 'sord_7b_momo'`).get();
      const supAfterFail = sqlite.prepare(`SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = 'sel_supplier'`).get();
      assert.equal(ordAfterFail.status, 'PAID');
      assert.equal(ordAfterFail.released_at, null);
      assert.equal(Number(supAfterFail.pending_balance_core), 200000);
      assert.equal(Number(supAfterFail.available_balance_core), 0);

      // Retry after D1 recovers -> converges cleanly once
      faultyBatchDb.disableFaults();
      const okConfirm = await confirmReceivedAndRelease(db as any, 'sord_7b_momo', 'mem_buyer', 'buyer_confirm', false);
      assert.equal(okConfirm.success, true, `Expected retry success, got ${JSON.stringify(okConfirm)}`);
      assert.equal(okConfirm.releasedAmount, 70000);
      const ordAfterOk = sqlite.prepare(`SELECT status, released_at FROM seller_orders WHERE id = 'sord_7b_momo'`).get();
      const supAfterOk = sqlite.prepare(`SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = 'sel_supplier'`).get();
      assert.equal(ordAfterOk.status, 'COMPLETED');
      assert.ok(ordAfterOk.released_at);
      assert.equal(Number(supAfterOk.pending_balance_core), 130000);
      assert.equal(Number(supAfterOk.available_balance_core), 70000);

      // 2b. Cron releaseDueSellerOrders fault -> errors.length > 0, successCount = 0, order stays PAID
      // Set hold_until in the past ONLY on sord_7b_sepay so cron targets exactly that order
      sqlite.exec(`
        UPDATE seller_orders SET hold_until = '2020-01-01T00:00:00Z' WHERE id = 'sord_7b_sepay';
        UPDATE seller_orders SET hold_until = NULL WHERE id IN ('sord_7b_deadlock', 'sord_7b_lowpend');
      `);
      const cronFaultDb = wrapDbWithFaults(db, { failBatchSqlPattern: /INSERT\s+INTO\s+seller_ledger/i });
      const failCron = await releaseDueSellerOrders(cronFaultDb as any, 'cron_test');
      assert.equal(failCron.successCount, 0, `Expected 0 successCount on batch fault, got ${failCron.successCount}`);
      assert.ok(failCron.errors.length >= 1, 'Expected real error pushed into errors[]');
      const sepayAfterFail = sqlite.prepare(`SELECT status, released_at FROM seller_orders WHERE id = 'sord_7b_sepay'`).get();
      assert.equal(sepayAfterFail.status, 'PAID');
      assert.equal(sepayAfterFail.released_at, null);

      // Retry cron after recovery -> converges cleanly once
      const okCron = await releaseDueSellerOrders(db as any, 'cron_test');
      assert.equal(okCron.successCount, 1);
      assert.equal(okCron.errors.length, 0);
      const sepayAfterOk = sqlite.prepare(`SELECT status, released_at FROM seller_orders WHERE id = 'sord_7b_sepay'`).get();
      const supAfterCron = sqlite.prepare(`SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = 'sel_supplier'`).get();
      assert.equal(sepayAfterOk.status, 'COMPLETED');
      assert.ok(sepayAfterOk.released_at);
      assert.equal(Number(supAfterCron.pending_balance_core), 60000);
      assert.equal(Number(supAfterCron.available_balance_core), 140000);

      // 2c. Pre-existing partial ledger deadlock guard (ledger exists while order is still PAID)
      sqlite.exec(`
        INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
        VALUES ('rel_aff_direct_sord_7b_deadlock', 'sel_supplier', 'sord_7b_deadlock', 'RELEASE', 50000, 60000, 140000, 0, 'legacy', 'Partial legacy', '2026-12-01T00:00:00Z');
      `);
      const dlOrder = sqlite.prepare(`SELECT * FROM seller_orders WHERE id = 'sord_7b_deadlock'`).get();
      const dlRes = await releaseDirectGatewayOrderAtomic(db as any, dlOrder, {
        actor: 'deadlock_recovery',
        nowIso: '2026-12-07T12:00:00Z',
        paymentChannelUpper: 'DIRECT_MOMO',
        requirePaidStatusOnly: true,
        reasonPrefix: 'Test deadlock recovery',
      });
      assert.equal(dlRes.success, true, `Deadlock recovery must settle order cleanly: ${JSON.stringify(dlRes)}`);
      assert.equal(dlRes.releasedAmount, 0, 'Must NOT double-credit supplier when ledger already exists');
      const dlOrderAfter = sqlite.prepare(`SELECT status FROM seller_orders WHERE id = 'sord_7b_deadlock'`).get();
      const supAfterDl = sqlite.prepare(`SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = 'sel_supplier'`).get();
      assert.equal(dlOrderAfter.status, 'COMPLETED');
      assert.equal(Number(supAfterDl.pending_balance_core), 60000, 'Pending balance must stay exact (no double debit)');
      assert.equal(Number(supAfterDl.available_balance_core), 140000, 'Available balance must stay exact (no double credit)');

      // 2d. Guard pending_balance_core < wholesaleCore (prevents minting Core)
      const lpOrder = sqlite.prepare(`SELECT * FROM seller_orders WHERE id = 'sord_7b_lowpend'`).get();
      const lpRes = await releaseDirectGatewayOrderAtomic(db as any, lpOrder, {
        actor: 'low_pend_test',
        nowIso: '2026-12-07T12:00:00Z',
        paymentChannelUpper: 'DIRECT_MOMO',
        requirePaidStatusOnly: false,
        reasonPrefix: 'Low pending guard',
      });
      assert.equal(lpRes.success, false, 'Must reject when supplier pending_balance_core < wholesaleCore');
      const lpAfter = sqlite.prepare(`SELECT status FROM seller_orders WHERE id = 'sord_7b_lowpend'`).get();
      assert.equal(lpAfter.status, 'PAID');

      // 2e. Guard DISPUTED order rejected in SQL
      const dispOrder = sqlite.prepare(`SELECT * FROM seller_orders WHERE id = 'sord_7b_disputed'`).get();
      const dispRes = await releaseDirectGatewayOrderAtomic(db as any, dispOrder, {
        actor: 'dispute_guard_test',
        nowIso: '2026-12-07T12:00:00Z',
        paymentChannelUpper: 'DIRECT_MOMO',
        requirePaidStatusOnly: false,
        reasonPrefix: 'Dispute guard',
      });
      assert.equal(dispRes.success, false, 'Must reject DISPUTED order in SQL entry guard');
      assert.equal(dispRes.alreadySettledOrIneligible, true, 'DISPUTED order must classify as alreadySettledOrIneligible=true');
      assert.ok(/khiếu nại/i.test(String(dispRes.error || '')), `DISPUTED error must explain dispute, got: ${dispRes.error}`);
      const dispAfter = sqlite.prepare(`SELECT status FROM seller_orders WHERE id = 'sord_7b_disputed'`).get();
      assert.equal(dispAfter.status, 'DISPUTED');
    } finally {
      sqlite.close();
    }
  });

  // -------------------------------------------------------------------------
  // R54.3 [§8(f)]: Shipping PATCH atomic+CAS, webhook heal 500, lease persist failure
  // -------------------------------------------------------------------------
  await step('R54.3 [§8(f)]: PATCH /api/shipping/:id rollback + 409 CAS, webhook heal 500, and order_shipping_service lease_persist_failed', async () => {
    // 3a. PATCH /api/shipping/:id rollback on seller_orders fault + 409 CAS on concurrent update
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, product_type, shipping_carrier, tracking_code, created_at, updated_at)
          VALUES ('sord_8f_1', 'UM-8F-1', 'mem_buyer', 'sel_reseller', 'sp_54_phy', 'Gear 8F', 120000, 'SHIPPING', 'physical', 'GHN', 'TRK-8F-1', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
          INSERT INTO shipping_orders (id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address, shipping_fee, current_status, timeline_json, created_at, updated_at)
          VALUES ('ship_8f_1', 'sord_8f_1', 'GHN', 'TRK-8F-1', 'Nguyen Test', '0901234567', '123 Le Loi', 22000, 'IN_TRANSIT', '[]', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
        `);

        // Fault on UPDATE seller_orders inside batch -> 500 & shipping_orders stays IN_TRANSIT
        const faultyDb = wrapDbWithFaults(db, { failBatchSqlPattern: /UPDATE\s+seller_orders/i });
        const reqFault = new Request('https://admin-universal-mall.pages.dev/api/shipping/TRK-8F-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ status: 'DELIVERED', note: 'Fault test' }),
        });
        const respFault = await shippingByIdApi.onRequestPatch({
          request: reqFault,
          params: { id: 'TRK-8F-1' },
          env: { DB: faultyDb, ADMIN_API_KEY: TEST_ADMIN_KEY },
        } as any);
        assert.equal(respFault.status, 500, `Expected 500 on PATCH batch fault, got ${respFault.status}`);
        const shipAfterFault = sqlite.prepare(`SELECT current_status FROM shipping_orders WHERE id = 'ship_8f_1'`).get();
        const ordAfterFault = sqlite.prepare(`SELECT status FROM seller_orders WHERE id = 'sord_8f_1'`).get();
        assert.equal(shipAfterFault.current_status, 'IN_TRANSIT', 'shipping_orders must rollback to IN_TRANSIT');
        assert.equal(ordAfterFault.status, 'SHIPPING');

        // CAS 409 when webhook advances updated_at before batch commits
        const casRaceDb = wrapDbWithFaults(db, {
          beforeBatchHook: () => {
            sqlite.exec(`UPDATE shipping_orders SET updated_at = '2026-12-07T99:99:99Z' WHERE id = 'ship_8f_1'`);
          },
        });
        const reqCas = new Request('https://admin-universal-mall.pages.dev/api/shipping/TRK-8F-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ status: 'DELIVERED', note: 'CAS race test' }),
        });
        const respCas = await shippingByIdApi.onRequestPatch({
          request: reqCas,
          params: { id: 'TRK-8F-1' },
          env: { DB: casRaceDb, ADMIN_API_KEY: TEST_ADMIN_KEY },
        } as any);
        const casJson: any = await respCas.json();
        assert.equal(respCas.status, 409, `Expected 409 CAS conflict, got ${respCas.status}: ${JSON.stringify(casJson)}`);
        assert.equal(casJson.error_code, 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK');
        assert.equal(casJson.rollback_confirmed, true);
      } finally {
        sqlite.close();
      }
    }

    // 3b. Webhook healStmts D1 fault -> 500 SHIPPING_WEBHOOK_HEAL_FAILED (retryable: true)
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO seller_orders (id, order_code, buyer_member_id, buyer_name, seller_id, product_id, product_name, price_core, status, product_type, shipping_carrier, tracking_code, shipping_address, created_at, updated_at)
          VALUES ('sord_8f_heal', 'UM-8F-HEAL', 'mem_buyer', 'Nguyen Heal', 'sel_reseller', 'sp_54_phy', 'Gear Heal', 120000, 'PAID', 'physical', 'GHN', NULL, '456 Nguyen Hue, Quan 1, TP.HCM', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
          INSERT INTO system_settings (key, value) VALUES
            ('shipping_carrier_config_ghn', '${JSON.stringify({ enabled: true, webhook_secret: TEST_WEBHOOK_SECRET })}'),
            ('wcg_ship_create_op_v1:sord_8f_heal', '${JSON.stringify({ v: 1, order_id: 'sord_8f_heal', last_op_id: 'op_heal_54', state: 'TIMEOUT_UNVERIFIED', carrier: 'GHN', tracking_code: null })}');
        `);
        const faultyHealDb = wrapDbWithFaults(db, { failBatchSqlPattern: /INSERT\s+OR\s+IGNORE\s+INTO\s+shipping_orders/i });
        const reqWh = new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-webhook-secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            OrderCode: 'GHN-HEAL-54',
            ClientOrderCode: 'UM-8F-HEAL',
            Status: 'delivering',
            Description: 'Dang giao',
          }),
        });
        const respWh = await shippingWebhookApi.onRequestPost({
          request: reqWh,
          params: { carrier: 'ghn' },
          env: { DB: faultyHealDb, SHIPPING_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET },
        } as any);
        const whJson: any = await respWh.json();
        assert.equal(respWh.status, 500, `Expected 500 on webhook heal fault, got ${respWh.status}: ${JSON.stringify(whJson)}`);
        assert.equal(whJson.code, 'SHIPPING_WEBHOOK_HEAL_FAILED');
        assert.equal(whJson.retryable, true);
      } finally {
        sqlite.close();
      }
    }

    // 3c. order_shipping_service lease persist failure surfaces lease_persist_failed: true
    {
      const { raw: sqlite, db } = createProdSchemaD1Harness();
      try {
        seedCoreEntities(sqlite);
        sqlite.exec(`
          INSERT INTO seller_orders (id, order_code, buyer_member_id, buyer_name, seller_id, product_id, product_name, price_core, status, product_type, shipping_carrier, shipping_address, selected_variant_json, created_at, updated_at)
          VALUES ('sord_8f_lease', 'UM-8F-LEASE', 'mem_buyer', 'Nguyen Lease', 'sel_reseller', 'sp_54_phy', 'Gear Lease', 120000, 'PAID', 'physical', 'GHTK', '789 Tran Hung Dao, Quan 1, TP.HCM', '{"recipient_name":"Nguyen Lease","recipient_phone":"0901234567","shipping_fee":22000}', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
          INSERT INTO system_settings (key, value) VALUES
            ('shipping_carrier_config_ghtk', '${JSON.stringify({ enabled: true, api_token: 'synthetic_tok_54', shop_id: 'S54', sandbox: true })}');
        `);
        const faultyLeaseDb = wrapDbWithFaults(db, {
          failPreparePattern: /UPDATE\s+system_settings[\s\S]*json_extract\(value,\s*'\$\.state'\)/i,
        });
        const failingFetch = (async () => {
          throw new Error('SIMULATED_CARRIER_NETWORK_ABORT');
        }) as unknown as typeof fetch;
        const leaseRes = await createOrderCarrierShipmentAuthoritative(
          { DB: faultyLeaseDb as any } as any,
          {
            targetId: 'sord_8f_lease',
            shipmentOpId: 'op_54_lease_persist_fault_test',
            caller: { isAdmin: true, actorLabel: 'admin_54' },
          },
          failingFetch
        );
        assert.equal(leaseRes.body.success, false);
        assert.equal(
          leaseRes.body.lease_persist_failed,
          true,
          `Expected lease_persist_failed=true, got ${JSON.stringify(leaseRes)}`
        );
        assert.equal(leaseRes.body.requiresRecheckBeforeRetry, true);
      } finally {
        sqlite.close();
      }
    }
  });

  // -------------------------------------------------------------------------
  // R54.4 [§1(b)]: LanguageContext URL-first EN default & passive write guard
  // -------------------------------------------------------------------------
  await step('R54.4 [§1(b)]: LanguageContext enforces URL-first EN default on unprefixed routes, VI on /vi/*, EN on /en/* and stops passive storage writes', async () => {
    assert.equal(
      detectInitialLanguage({ pathname: '/', search: '', savedLang: null, browserLang: 'vi-VN' }),
      'en',
      'Root / with vi-VN browser and empty storage must default to en'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/quang-cao', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en',
      'Unprefixed /quang-cao must resolve en even when savedLang=vi'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/dieu-khoan', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en',
      'Unprefixed /dieu-khoan must resolve en even when savedLang=vi'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/chinh-sach-thanh-toan', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en',
      'Unprefixed /chinh-sach-* must resolve en even when savedLang=vi'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/tai-khoan', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en',
      'Unprefixed /tai-khoan must resolve en even when savedLang=vi'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en',
      'URL-first 100%: unprefixed / must always resolve en even when stale savedLang=vi exists in storage'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/vi/dieu-khoan', search: '', savedLang: 'en', browserLang: 'en-US' }),
      'vi',
      '/vi/* must always resolve to vi'
    );
    assert.equal(
      detectInitialLanguage({ pathname: '/en/dieu-khoan', search: '', savedLang: 'vi', browserLang: 'vi-VN' }),
      'en',
      '/en/* must always resolve to en'
    );
    assert.equal(detectExplicitLanguageFromUrl('/dieu-khoan', ''), null, 'Legacy detectExplicitLanguageFromUrl contract preserved');
    assert.equal(isCanonicalVietnameseOnlyPath('/quang-cao'), true);
    assert.equal(isCanonicalVietnameseOnlyPath('/chinh-sach-khieu-nai'), true);
    assert.equal(isCanonicalVietnameseOnlyPath('/en/ads'), false);

    // Passive visit to /en/admin must NOT call localStorage.setItem
    let setItemCalls = 0;
    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const origDocument = (globalThis as any).document;
    try {
      const store = new Map<string, string>();
      (globalThis as any).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          setItemCalls += 1;
          store.set(k, v);
        },
        removeItem: (k: string) => store.delete(k),
      };
      (globalThis as any).document = { documentElement: { lang: 'vi' } };
      (globalThis as any).window = { location: { pathname: '/en/admin', search: '' } };
      const lang = detectInitialLanguage();
      assert.equal(lang, 'en');
      assert.equal(setItemCalls, 0, 'Passive detectInitialLanguage on /en/admin must perform 0 localStorage.setItem writes');
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).document = origDocument;
    }

    const langCtxSrc = readRepo('src/context/LanguageContext.tsx');
    assert.ok(
      !langCtxSrc.includes("window.addEventListener('storage'"),
      'LanguageContext.tsx must NOT attach a cross-tab storage listener that rewrites active tab URLs'
    );
  });

  // -------------------------------------------------------------------------
  // R54.5 [§6(a)]: Per-seller cache population in useShopRiskCheck
  // -------------------------------------------------------------------------
  await step('R54.5 [§6(a)]: fetchShopRiskBatches populates per-seller keys for instant 0-HTTP single-seller hits', async () => {
    clearShopRiskCache();
    let httpCalls = 0;
    const mockFetch = (async (input: any) => {
      httpCalls += 1;
      const url = new URL(String(input), 'https://universal-mall-shop.pages.dev');
      const ids = (url.searchParams.get('seller_ids') || '').split(',').filter(Boolean);
      const risks: Record<string, any> = {};
      for (const sid of ids) {
        risks[sid] = {
          seller_id: sid,
          risk_tier: sid === 'sel_b' ? 'HIGH' : 'SAFE',
          risk_score: sid === 'sel_b' ? 65 : 0,
          hard_blocked: false,
          requires_acknowledgement: sid === 'sel_b',
          caution_advisory: false,
          signal_count: sid === 'sel_b' ? 2 : 0,
          signal_types: [],
        };
      }
      return new Response(JSON.stringify({ success: true, risks }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await fetchShopRiskBatches({ sellerKey: 'sel_a,sel_b', fetchImpl: mockFetch });
    assert.equal(httpCalls, 1);

    const hitA = getCachedShopRisk('sel_a');
    const hitB = getCachedShopRisk('sel_b');
    assert.equal(hitA?.risks?.sel_a?.risk_tier, 'SAFE');
    assert.equal(hitB?.risks?.sel_b?.risk_tier, 'HIGH');

    // Subsequent single-seller calls must hit cache with 0 extra HTTP requests
    const resA = await fetchShopRiskBatches({ sellerKey: 'sel_a', fetchImpl: mockFetch });
    const resB = await fetchShopRiskBatches({ sellerKey: 'sel_b', fetchImpl: mockFetch });
    assert.equal(resA.risks.sel_a.risk_tier, 'SAFE');
    assert.equal(resB.risks.sel_b.risk_tier, 'HIGH');
    assert.equal(httpCalls, 1, `Expected 0 extra HTTP calls after batched prefetch, got ${httpCalls}`);

    // Invalidating composite key MUST also purge per-seller single keys so stale risk never survives retry/failure
    invalidateShopRiskCache('sel_a,sel_b');
    assert.equal(getCachedShopRisk('sel_a,sel_b'), null);
    assert.equal(getCachedShopRisk('sel_a'), null);
    assert.equal(getCachedShopRisk('sel_b'), null);

    const mallViewSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(mallViewSrc.includes('prefetchShopRisk('), 'UniversalMallView.tsx must prefetch shop risk in background');
    assert.ok(mallViewSrc.includes('getCachedShopRisk(realSellerId)'), 'handleAddProductToCart must read per-seller cache first');
  });

  // -------------------------------------------------------------------------
  // R54.6 [§8(a), §5, §6(b), §4]: Source & guardrail contract checks
  // -------------------------------------------------------------------------
  await step('R54.6 [§8(a), §5, §6(b), §4]: No hardcoded 277, lazy crawler_sources.json, Rev badge separated, margin & KNOWN_ISSUES counters', async () => {
    const mallViewSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(!mallViewSrc.includes('useState<number>(277)'), 'UniversalMallView.tsx must NOT hardcode initial newsCount 277');
    assert.ok(mallViewSrc.includes('useState<number | null>(null)'), 'UniversalMallView.tsx must initialize newsCount to null');
    assert.ok(mallViewSrc.includes('.title_en'), 'Homepage news card must prefer article.title_en on EN');

    const adminDataSrc = readRepo('src/admin/services/adminDataService.ts');
    assert.ok(
      !/^\s*import\s+.*crawler_sources\.json/m.test(adminDataSrc),
      'adminDataService.ts must NOT statically import crawler_sources.json (434 KB)'
    );
    assert.ok(adminDataSrc.includes('loadDefaultCrawlerSourcesAsync'), 'adminDataService.ts must expose lazy loadDefaultCrawlerSourcesAsync');
    const syncHydrateCount = (adminDataSrc.match(/await this\.loadDefaultCrawlerSourcesAsync\(\)/g) || []).length;
    assert.ok(syncHydrateCount >= 2, `syncGameCrawlerSources & deleteGameCrawlerSources must hydrate defaults before filtering (found ${syncHydrateCount})`);
    const gamesModSrc = readRepo('src/admin/modules/GamesModule.tsx');
    assert.ok(gamesModSrc.includes('sourceHydrateSeqRef'), 'GamesModule.tsx must guard async crawler source hydration against stale modal switch');

    const dfModSrc = readRepo('src/admin/modules/DigitalFeaturesModule.tsx');
    const nameCellMatch = dfModSrc.match(/<td className="px-3 py-2\.5 align-top">([\s\S]*?)<\/td>/);
    assert.ok(nameCellMatch, 'DigitalFeaturesModule name cell must exist');
    assert.ok(!nameCellMatch[1].includes('versionBadge'), 'Feature name cell must NOT render inline versionBadge ("v1")');
    assert.ok(dfModSrc.includes('digitalFeatures.admin.versionTooltip'), 'Updated column / modal must render OCC versionTooltip');

    const viJson = JSON.parse(readRepo('src/locales/vi.json'));
    const enJson = JSON.parse(readRepo('src/locales/en.json'));
    assert.equal(viJson.digitalFeatures.admin.versionBadge, 'Rev {version}');
    assert.equal(enJson.digitalFeatures.admin.versionBadge, 'Rev {version}');
    assert.ok(viJson.digitalFeatures.admin.versionTooltip && enJson.digitalFeatures.admin.versionTooltip);
    assert.ok(viJson.mall.breadcrumb.newsLoading && enJson.mall.breadcrumb.newsLoading);

    const guardSrc = readRepo('scripts/pre-commit-guard.mjs');
    assert.ok(guardSrc.includes('knownIssuesNewlinesWcL') && guardSrc.includes('knownIssuesSplitLines'));
    const leanSrc = readRepo('scripts/check-lean-budgets.cjs');
    const extractSrc = readRepo('scripts/extract-release-metrics.mjs');
    assert.ok(leanSrc.includes('adminAppMarginBytes') && leanSrc.includes('adminAppMarginKiB'));
    assert.ok(extractSrc.includes('adminAppMarginBytes') && extractSrc.includes('adminAppMarginKiB'));
  });

  console.log(`\n🎉 Suite #54 PASSED (${passed}/6 checks)!`);
}

main().catch((err) => {
  console.error('\n❌ Suite #54 FAILED:', err);
  process.exit(1);
});
