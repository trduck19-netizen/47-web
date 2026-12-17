/**
 * Suite #51 — Post-65e387c Order Refund, Physical Shipping & Post-Audit Fixes
 * (Real Cloudflare Pages Function Handlers + SQLite D1 Production Schema `schema/d1_prod_schema.sql`)
 *
 * Covers:
 * - R51.1: P1 Admin Order Refund (`POST/GET /api/admin/orders/:id/refund`):
 *          503 pre-write rollback_confirmed, 404/400 guards, atomic single-batch refund on `orders`
 *          and `seller_orders` (`CORE` escrow + `DIRECT_SEPAY` seller-owner backing check),
 *          exposed digital code disposition -> `RECALLED` (0 returned to AVAILABLE/IN_STOCK),
 *          duplicate `refund_op_id` + 2-session concurrency convergence (1 credit total),
 *          and `GET ?check_refund_op_id=` lost-response reconciliation.
 * - R51.2: P1 Physical Order Creation & Server Waybill (`multi.ts`, `pay-core.ts`, `orders/create.ts`,
 *          `POST/GET /api/shipping/order/:orderId`, `webhooks/shipping/:carrier`):
 *          400 missing recipient info, D1 persistence of address/phone/fee/carrier with initial
 *          `PROCESSING` + `tracking_code = NULL`, Admin/Sync/Buyer projections, 4 courier outcomes
 *          (`202 MISSING_CARRIER_TOKEN`, `502 CARRIER_API_ERROR`, `504 CARRIER_TIMEOUT` + anti-duplicate
 *          lock + late webhook auto-heal + `GET` recovery, `201` confirmed + idempotent replay).
 * - R51.3: P2 Admin Save Tracking Update (`PATCH/GET /api/admin/orders/:id/shipping`):
 *          503 preserves `PROCESSING`, 400 missing tracking code, 200 atomic update on both `orders`
 *          and `seller_orders` readable in Full D1 Archive (`GET /api/admin/orders`) & `/api/sync`,
 *          and `409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK` monotonic conflict guard.
 * - R51.4: Post-65e387c `§1`, `§4`, `§6` regression guards (explicit `/en/*` storage immunity,
 *          scoped `translate="no"` without `<html translate="no">`, narrowed `missingVersion` at 3 sites,
 *          single-package `realStock` count, `popstate` closing `ProductDetailModal`, zero client fake waybills).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { encryptCode } from '../../functions/services/marketplace_service';
import { saveShippingCarrierConfig } from '../../functions/services/shipping_carrier_service';
import * as adminRefundApi from '../../functions/api/admin/orders/[id]/refund';
import * as adminShippingApi from '../../functions/api/admin/orders/[id]/shipping';
import * as adminOrdersIndexApi from '../../functions/api/admin/orders/index';
import * as adminOrderDetailApi from '../../functions/api/admin/orders/[id]';
import * as syncApi from '../../functions/api/sync';
import * as mySellerOrdersApi from '../../functions/api/my-seller-orders';
import * as ordersCreateApi from '../../functions/api/orders/create';
import * as sellerMultiApi from '../../functions/api/seller-orders/multi';
import * as sellerPayCoreApi from '../../functions/api/seller-orders/multi/[id]/pay-core';
import * as orderShippingApi from '../../functions/api/shipping/order/[id]';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';

const TEST_ADMIN_KEY = 'synthetic_admin_key_post_65e387c_test';
const TEST_JWT_SECRET = 'synthetic_jwt_secret_post_65e387c_32chars';
const TEST_CODE_KEY = 'synthetic_marketplace_aes_key_32chars_ok';

let passed = 0;

async function step(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ [${passed}] ${name}`);
}

function seedBaseFixtures(sqlite: any) {
  sqlite.exec(`
    INSERT INTO members (
      id, username, full_name, display_name, email, password_hash, phone,
      role, status, balance, total_spent, session_token
    ) VALUES
      ('mem_buyer_1', 'buyer_one', 'Buyer One', 'Buyer One', 'buyer1@test.local', 'hash_x', '0901234567', 'MEMBER', 'ACTIVE', 5000, 2000, 'sess_buyer_1'),
      ('mem_buyer_phys', 'buyer_phys', 'Buyer Phys', 'Buyer Phys', 'buyer_phys@test.local', 'hash_x', '0912345678', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_buyer_phys'),
      ('mem_seller_owner', 'seller_owner', 'Seller Owner', 'Seller Owner', 'seller@test.local', 'hash_x', '0987654321', 'MEMBER', 'ACTIVE', 500, 0, 'sess_seller_owner');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, status, reputation_score
    ) VALUES (
      'sel_shop_1', 'mem_seller_owner', 'Shop Gear Va Code', 'shop-gear-va-code', 'ACTIVE', 100
    );

    INSERT INTO store_products (
      id, title, game_name, current_price, original_price, stock_quantity, is_active
    ) VALUES
      ('sprod_dig_1', 'The Game 2000', 'Shadow Test', 2000, 2000, 5, 1);

    INSERT INTO products (
      id, title, slug, industry_id, product_type, current_price, original_price, stock_quantity, is_active
    ) VALUES
      ('sprod_phys_plat', 'Chuot Gaming Pro', 'chuot-gaming-pro', 'gaming-gear', 'physical', 120000, 150000, 5, 1);

    INSERT OR REPLACE INTO system_settings (key, value, updated_at)
    VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'));
  `);
}

async function main() {
  console.log('=== Suite #51: Post-65e387c Refund, Physical Shipping & Post-Audit Fixes ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();
  const origFetch = globalThis.fetch;

  try {
    seedBaseFixtures(sqlite);

    const baseEnv = {
      DB: db,
      ADMIN_API_KEY: TEST_ADMIN_KEY,
      ADMIN_SYNC_SECRET: TEST_ADMIN_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    };

    // =========================================================================
    // R51.1 — P1 Admin Order Refund (`POST/GET /api/admin/orders/:id/refund`)
    // =========================================================================
    await step('R51.1a: Pre-write 503 DB outage + 404 + 400 unpaid order preserve balance & status', async () => {
      sqlite.exec(`
        INSERT INTO inventory_codes (id, product_id, code_content, status, order_id, sold_at)
        VALUES ('inv_sold_1', 'sprod_dig_1', 'SECRET-CODE-EXPOSED-001', 'SOLD', 'ORD-REF-PLAT-1', '2026-12-07T03:00:00.000Z');

        INSERT INTO orders (
          id, order_code, user_id, member_id, buyer_email, customer_email, customer_name, customer_phone,
          product_id, product_title, product_type, quantity, unit_price, subtotal_amount, shipping_fee, total_amount,
          payment_method, payment_status, shipping_status, status, escrow_status, seller_id,
          delivered_codes, delivered_codes_json, price_paid
        ) VALUES
          ('ORD-REF-PLAT-1', 'ORD-REF-PLAT-1', 'mem_buyer_1', 'mem_buyer_1', 'buyer1@test.local', 'buyer1@test.local',
           'Buyer One', '0901234567', 'sprod_dig_1', 'The Game 2000', 'digital', 1, 2000, 2000, 0, 2000,
           'wallet', 'PAID', 'DELIVERED', 'COMPLETED', 'HOLDING', 'seller_universal_mall',
           '["SECRET-CODE-EXPOSED-001"]', '["SECRET-CODE-EXPOSED-001"]', 2000),
          ('ORD-UNPAID-1', 'ORD-UNPAID-1', 'mem_buyer_1', 'mem_buyer_1', 'buyer1@test.local', 'buyer1@test.local',
           'Buyer One', '0901234567', 'sprod_dig_1', 'The Game 2000', 'digital', 1, 2000, 2000, 0, 2000,
           'vietqr', 'PENDING_PAYMENT', 'PENDING', 'PENDING', 'NONE', 'seller_universal_mall',
           '[]', '[]', 2000);
      `);

      // 503 when DB binding unavailable
      const res503 = await adminRefundApi.onRequestPost({
        params: { id: 'ORD-REF-PLAT-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-REF-PLAT-1/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Test 503', refund_op_id: 'refop_503_check' }),
        }),
        env: { ...baseEnv, DB: undefined },
      } as any);
      assert.equal(res503.status, 503);
      const j503: any = await res503.json();
      assert.equal(j503.rollback_confirmed, true);

      // 404 unknown order
      const res404 = await adminRefundApi.onRequestPost({
        params: { id: 'ORD-DOES-NOT-EXIST' },
        request: new Request('https://admin.test/api/admin/orders/ORD-DOES-NOT-EXIST/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Missing order', refund_op_id: 'refop_404_check' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(res404.status, 404);

      // 400 unpaid order
      const res400 = await adminRefundApi.onRequestPost({
        params: { id: 'ORD-UNPAID-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-UNPAID-1/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Unpaid order', refund_op_id: 'refop_unpaid_check' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(res400.status, 400);

      const buyerRow: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_buyer_1'").get();
      const ordRow: any = sqlite.prepare("SELECT status FROM orders WHERE id = 'ORD-REF-PLAT-1'").get();
      assert.equal(buyerRow.balance, 5000);
      assert.equal(ordRow.status, 'COMPLETED');
    });

    await step('R51.1b: Platform refund commits atomically (+2000 once), recalls exposed code, converges on replay & 2nd session, and reconciles via GET', async () => {
      // Uncommitted op pre-check via GET returns committed: false
      const preGet = await adminRefundApi.onRequestGet({
        params: { id: 'ORD-REF-PLAT-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-REF-PLAT-1/refund?check_refund_op_id=refop_plat_001', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(preGet.status, 200);
      const preGetJson: any = await preGet.json();
      assert.equal(preGetJson.committed, false);
      assert.equal(preGetJson.orderStatus, 'COMPLETED');

      // Primary refund POST
      const refRes = await adminRefundApi.onRequestPost({
        params: { id: 'ORD-REF-PLAT-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-REF-PLAT-1/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Ma loi xac minh tu NPH', refund_op_id: 'refop_plat_001' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(refRes.status, 200);
      const refJson: any = await refRes.json();
      assert.equal(refJson.success, true);
      assert.equal(refJson.refundedAmount, 2000);
      assert.equal(refJson.newBalance, 7000);
      assert.equal(refJson.recalledCodesCount, 1);

      // Verify D1 state: balance 7000, code RECALLED (NEVER AVAILABLE!), wallet_transactions = 1, security_logs = WARN
      const buyerAfter: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_buyer_1'").get();
      const invAfter: any = sqlite.prepare("SELECT status FROM inventory_codes WHERE id = 'inv_sold_1'").get();
      const availCnt: any = sqlite.prepare("SELECT COUNT(*) as c FROM inventory_codes WHERE id = 'inv_sold_1' AND status = 'AVAILABLE'").get();
      const wtxRows: any[] = sqlite.prepare("SELECT * FROM wallet_transactions WHERE order_id = 'ORD-REF-PLAT-1'").all();
      const secRow: any = sqlite.prepare("SELECT severity, action FROM security_logs WHERE target_id = 'ORD-REF-PLAT-1' ORDER BY created_at DESC LIMIT 1").get();

      assert.equal(buyerAfter.balance, 7000);
      assert.equal(invAfter.status, 'RECALLED');
      assert.equal(availCnt.c, 0);
      assert.equal(wtxRows.length, 1);
      assert.equal(wtxRows[0].amount, 2000);
      assert.equal(wtxRows[0].balance_before, 5000);
      assert.equal(wtxRows[0].balance_after, 7000);
      assert.equal(secRow.severity, 'WARN');

      // Duplicate replay (same refund_op_id) + 2nd Admin session (different refund_op_id)
      const [replaySame, replaySecondSession] = await Promise.all([
        adminRefundApi.onRequestPost({
          params: { id: 'ORD-REF-PLAT-1' },
          request: new Request('https://admin.test/api/admin/orders/ORD-REF-PLAT-1/refund', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
            body: JSON.stringify({ reason: 'Ma loi xac minh tu NPH', refund_op_id: 'refop_plat_001' }),
          }),
          env: baseEnv,
        } as any),
        adminRefundApi.onRequestPost({
          params: { id: 'ORD-REF-PLAT-1' },
          request: new Request('https://admin.test/api/admin/orders/ORD-REF-PLAT-1/refund', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
            body: JSON.stringify({ reason: 'Admin 2 clicked simultaneously', refund_op_id: 'refop_plat_session_2' }),
          }),
          env: baseEnv,
        } as any),
      ]);
      assert.equal(replaySame.status, 200);
      assert.equal(replaySecondSession.status, 200);
      const rSameJson: any = await replaySame.json();
      const rSecJson: any = await replaySecondSession.json();
      assert.equal(rSameJson.idempotentReplay, true);
      assert.equal(rSecJson.idempotentReplay, true);

      const buyerStill: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_buyer_1'").get();
      const wtxStill: any = sqlite.prepare("SELECT COUNT(*) as c FROM wallet_transactions WHERE order_id = 'ORD-REF-PLAT-1'").get();
      assert.equal(buyerStill.balance, 7000, 'Must never double-credit buyer on duplicate or concurrent refund');
      assert.equal(wtxStill.c, 1);

      // Lost-response GET reconciliation
      const recGet = await adminRefundApi.onRequestGet({
        params: { id: 'ORD-REF-PLAT-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-REF-PLAT-1/refund?check_refund_op_id=refop_plat_001', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      const recJson: any = await recGet.json();
      assert.equal(recJson.committed, true);
      assert.equal(recJson.orderStatus, 'REFUNDED');
      assert.equal(recJson.refundedAmount, 2000);
    });

    await step('R51.1c: Marketplace CORE & DIRECT_SEPAY refunds enforce seller backing and recall seller_codes', async () => {
      const encCode = await encryptCode('SELLER-SECRET-KEY-999', TEST_CODE_KEY);
      sqlite.prepare(`
        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity)
        VALUES ('sp_dig_mkt', 'sel_shop_1', 'game-a', 'Goi Vip Shop', '/logo.webp', 2000, 'APPROVED', 'digital', 1)
      `).run();
      sqlite.prepare(`
        INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, order_id, sold_at)
        VALUES ('scode_sold_1', 'sp_dig_mkt', 'sel_shop_1', ?, 'hash_sc_1', 'SOLD', 'sord_core_1', '2026-12-07T03:10:00.000Z')
      `).run(encCode);

      sqlite.exec(`
        UPDATE sellers SET available_balance_core = 2000 WHERE id = 'sel_shop_1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          code_id, delivered_code, price_core, status, payment_method, payment_channel, product_type
        ) VALUES
          ('sord_core_1', 'ORD-S-CORE-1', 'mem_buyer_1', 'Buyer One', 'buyer1@test.local', 'sel_shop_1',
           'sp_dig_mkt', 'Goi Vip Shop', 'scode_sold_1', 'SELLER-SECRET-KEY-999', 2000, 'COMPLETED', 'CORE', 'CORE', 'digital'),
          ('sord_direct_1', 'ORD-S-DIR-1', 'mem_buyer_1', 'Buyer One', 'buyer1@test.local', 'sel_shop_1',
           'sp_dig_mkt', 'Goi Vip Direct', NULL, 'DIR-KEY-888', 2000, 'COMPLETED', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital');
      `);

      // 1) Marketplace CORE refund -> 200 OK, buyer 7000 -> 9000, seller_codes -> RECALLED
      const coreRef = await adminRefundApi.onRequestPost({
        params: { id: 'sord_core_1' },
        request: new Request('https://admin.test/api/admin/orders/sord_core_1/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Hoan don gian hang CORE', refund_op_id: 'refop_mkt_core_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(coreRef.status, 200);
      const coreRefJson: any = await coreRef.json();
      assert.equal(coreRefJson.newBalance, 9000);

      const scStatus: any = sqlite.prepare("SELECT status FROM seller_codes WHERE id = 'scode_sold_1'").get();
      assert.equal(scStatus.status, 'RECALLED', 'Exposed seller_codes row must become RECALLED, never IN_STOCK');

      // 2) Marketplace DIRECT_SEPAY when seller_owner balance = 500 (< 2000) -> 400 blocked!
      const dirBlocked = await adminRefundApi.onRequestPost({
        params: { id: 'sord_direct_1' },
        request: new Request('https://admin.test/api/admin/orders/sord_direct_1/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Hoan don Direct SePay', refund_op_id: 'refop_mkt_dir_blocked' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(dirBlocked.status, 400);
      const dirBlockedJson: any = await dirBlocked.json();
      assert.equal(dirBlockedJson.code, 'INSUFFICIENT_SELLER_BACKING_FOR_DIRECT_REFUND');
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_buyer_1'").get() as any).balance, 9000);

      // 3) Top up seller_owner to 5000 -> DIRECT_SEPAY refund debits seller_owner (5000->3000) & credits buyer (9000->11000) atomically
      sqlite.prepare("UPDATE members SET balance = 5000 WHERE id = 'mem_seller_owner'").run();
      const dirOk = await adminRefundApi.onRequestPost({
        params: { id: 'sord_direct_1' },
        request: new Request('https://admin.test/api/admin/orders/sord_direct_1/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Hoan don Direct SePay co doi ung', refund_op_id: 'refop_mkt_dir_ok' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(dirOk.status, 200);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_seller_owner'").get() as any).balance, 3000);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_buyer_1'").get() as any).balance, 11000);
    });

    // =========================================================================
    // R51.2 — P1 Physical Order Creation & Server Waybill + Late Webhook Recovery
    // =========================================================================
    let mktPhysOrderId = '';
    let mktPhysOrderCode = '';
    let platPhysOrderId = '';

    await step('R51.2a: Physical order creation rejects missing shipping info and persists address/phone/fee on D1 with NULL tracking_code', async () => {
      sqlite.prepare(`
        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity)
        VALUES ('sp_phys_mkt', 'sel_shop_1', 'gaming-gear', 'Tai Nghe Studio V2', '/logo.webp', 150000, 'APPROVED', 'physical', 4)
      `).run();

      // Missing address on seller-orders/multi -> 400
      const badMulti = await sellerMultiApi.onRequestPost({
        request: new Request('https://shop.test/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ items: [{ product_id: 'sp_phys_mkt', quantity: 1 }], payment_preference: 'CORE' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(badMulti.status, 400);
      assert.equal(((await badMulti.json()) as any).code, 'MISSING_PHYSICAL_SHIPPING_INFO');

      // Valid Marketplace physical order + pay-core
      const okMulti = await sellerMultiApi.onRequestPost({
        request: new Request('https://shop.test/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({
            items: [{ product_id: 'sp_phys_mkt', quantity: 1, variant_id: 'v_black', variant_name: 'Black' }],
            payment_preference: 'CORE',
            shipping_name: 'Tran Minh Quan',
            shipping_phone: '0912345678',
            shipping_address: '88 Nguy\u1ec5n Hu\u1ec7, Qu\u1eadn 1, TP.HCM',
            shipping_note: 'Deliver during business hours',
            shipping_carrier: 'GHTK',
            shipping_fee: 27000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(okMulti.status, 200);
      const multiJson: any = await okMulti.json();
      assert.equal(multiJson.parent_order.total_amount, 172000);
      mktPhysOrderId = multiJson.child_orders[0].id;
      mktPhysOrderCode = multiJson.child_orders[0].order_code;

      const payRes = await sellerPayCoreApi.onRequestPost({
        params: { id: multiJson.parent_order.id },
        request: new Request(`https://shop.test/api/seller-orders/multi/${multiJson.parent_order.id}/pay-core`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
        }),
        env: baseEnv,
      } as any);
      assert.equal(payRes.status, 200);

      const mktRow: any = sqlite.prepare('SELECT * FROM seller_orders WHERE id = ?').get(mktPhysOrderId);
      assert.equal(mktRow.status, 'PROCESSING');
      assert.equal(mktRow.tracking_code, null, 'Paid physical order must start with NULL tracking_code');
      assert.equal(mktRow.shipping_address, '88 Nguy\u1ec5n Hu\u1ec7, Qu\u1eadn 1, TP.HCM');
      assert.equal(mktRow.price_core, 172000);

      // Valid Platform physical order via POST /api/orders/create
      const platCreate = await ordersCreateApi.onRequestPost({
        request: new Request('https://shop.test/api/orders/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer sess_buyer_phys',
            'Idempotency-Key': 'idem_plat_phys_0001',
          },
          body: JSON.stringify({
            productId: 'sprod_phys_plat',
            quantity: 1,
            orderType: 'physical',
            shippingName: 'Le Hoang Nam',
            shippingPhone: '0934567890',
            shippingAddress: '25 L\u00fd Th\u01b0\u1eddng Ki\u1ec7t, Ho\u00e0n Ki\u1ebfm, H\u00e0 N\u1ed9i',
            shippingNote: 'Call 15 minutes before delivery',
            carrier: 'GHTK',
            shippingFee: 22000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(platCreate.status, 200);
      const platJson: any = await platCreate.json();
      assert.equal(platJson.success, true);
      assert.equal(platJson.order.tracking_code, '');
      assert.equal(platJson.order.amount, 142000);
      platPhysOrderId = platJson.order.id;

      // Verify projections in GET /api/admin/orders, GET /api/admin/orders/:id, and GET /api/my-seller-orders
      const archRes = await adminOrdersIndexApi.onRequestGet({
        request: new Request('https://admin.test/api/admin/orders?page=1&limit=20&orderType=PHYSICAL', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(archRes.status, 200);
      const archJson: any = await archRes.json();
      const projMkt = archJson.orders.find((o: any) => o.id === mktPhysOrderId);
      assert.ok(projMkt, 'Marketplace physical order must appear in Full D1 Archive');
      assert.equal(projMkt.shippingFee, 22000);
      assert.equal(projMkt.shippingPhone, '0912345678');
      assert.equal(projMkt.shippingAddress, '88 Nguy\u1ec5n Hu\u1ec7, Qu\u1eadn 1, TP.HCM');

      const myOrdersRes = await mySellerOrdersApi.onRequestGet({
        request: new Request('https://shop.test/api/my-seller-orders?page=1&limit=10', {
          headers: { Authorization: 'Bearer sess_buyer_phys' },
        }),
        env: baseEnv,
      } as any);
      assert.equal(myOrdersRes.status, 200);
      const myOrdersJson: any = await myOrdersRes.json();
      assert.equal(myOrdersJson.orders[0].shipping_address, '88 Nguy\u1ec5n Hu\u1ec7, Qu\u1eadn 1, TP.HCM');
    });

    await step('R51.2b: POST/GET /api/shipping/order/:id handles unconfigured (202), carrier 502, timeout 504 + anti-duplicate lock + late webhook heal, and confirmed 201', async () => {
      // 1) Carrier NOT configured -> 202 MISSING_CARRIER_TOKEN, waybillCreated = false
      const uncfgRes = await orderShippingApi.onRequestPost({
        params: { id: mktPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${mktPhysOrderId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ carrier: 'GHTK', shipment_op_id: 'shipop_uncfg_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(uncfgRes.status, 202);
      const uncfgJson: any = await uncfgRes.json();
      assert.equal(uncfgJson.waybillCreated, false);
      assert.equal(uncfgJson.code, 'MISSING_CARRIER_TOKEN');
      assert.equal(uncfgJson.shipment.hasConfirmedWaybill, false);

      // Configure GHTK token + webhook secret on D1
      await saveShippingCarrierConfig(baseEnv, {
        mode: 'production',
        ghtkToken: 'sample_ghtk_live_token_test_123456',
        webhookSecret: 'sample_webhook_secret_post_65e387c',
        senderName: 'Kho Universal Mall',
        senderPhone: '0900000099',
        senderProvince: 'H\u00e0 N\u1ed9i',
        senderDistrict: 'C\u1ea7u Gi\u1ea5y',
      });

      // 2) Carrier returns 500 error -> 502 CARRIER_API_ERROR, tracking_code stays NULL
      let courierCalls = 0;
      globalThis.fetch = (async () => {
        courierCalls += 1;
        return new Response(JSON.stringify({ success: false, message: 'GHTK gateway maintenance' }), { status: 500 });
      }) as any;

      const err502Res = await orderShippingApi.onRequestPost({
        params: { id: mktPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${mktPhysOrderId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ carrier: 'GHTK', shipment_op_id: 'shipop_err502_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(err502Res.status, 502);
      assert.equal(courierCalls, 1);

      // 3) Carrier times out (AbortError) -> 504 CARRIER_TIMEOUT + anti-duplicate lock blocks blind retry -> late webhook auto-heals!
      globalThis.fetch = (async () => {
        courierCalls += 1;
        const abortErr = new Error('The operation was aborted due to timeout');
        abortErr.name = 'TimeoutError';
        throw abortErr;
      }) as any;

      const timeoutRes = await orderShippingApi.onRequestPost({
        params: { id: mktPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${mktPhysOrderId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ carrier: 'GHTK', shipment_op_id: 'shipop_timeout_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(timeoutRes.status, 504);
      const timeoutJson: any = await timeoutRes.json();
      assert.equal(timeoutJson.requiresRecheckBeforeRetry, true);
      assert.equal(courierCalls, 2);

      // Blind retry without re-check -> 409 with 0 extra courier calls!
      const blockedRetry = await orderShippingApi.onRequestPost({
        params: { id: mktPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${mktPhysOrderId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ carrier: 'GHTK', shipment_op_id: 'shipop_timeout_retry_blind' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(blockedRetry.status, 409);
      assert.equal(courierCalls, 2, 'Anti-duplicate parcel guard must make 0 extra courier HTTP calls');

      // Late GHTK webhook arrives with partner_id = mktPhysOrderCode & label_id = 'S999.SG.261207.888888'
      const lateWh = await shippingWebhookApi.onRequestPost({
        params: { carrier: 'ghtk' },
        request: new Request('https://shop.test/api/webhooks/shipping/ghtk', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Shipping-Secret': 'sample_webhook_secret_post_65e387c',
          },
          body: JSON.stringify({
            partner_id: mktPhysOrderCode,
            label_id: 'S999.SG.261207.888888',
            status_id: 2,
            reason: 'Courier received package at warehouse',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(lateWh.status, 200);
      const lateWhJson: any = await lateWh.json();
      assert.equal(lateWhJson.matched, true);
      assert.equal(lateWhJson.autoHealedFromTimeout, true);

      // Buyer clicks Re-check (GET /api/shipping/order/:orderId) -> recovers confirmed waybill!
      const recoveredGet = await orderShippingApi.onRequestGet({
        params: { id: mktPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${mktPhysOrderId}`, {
          headers: { Authorization: 'Bearer sess_buyer_phys' },
        }),
        env: baseEnv,
      } as any);
      assert.equal(recoveredGet.status, 200);
      const recShipJson: any = await recoveredGet.json();
      assert.equal(recShipJson.shipment.hasConfirmedWaybill, true);
      assert.equal(recShipJson.shipment.trackingCode, 'S999.SG.261207.888888');

      // 4) Platform physical order succeeds cleanly (201) + duplicate POST replays (200) with 0 extra courier calls
      let platCourierCalls = 0;
      globalThis.fetch = (async () => {
        platCourierCalls += 1;
        return new Response(
          JSON.stringify({ success: true, order: { label: 'S123.HN.261207.777777', fee: 22000 } }),
          { status: 200 }
        );
      }) as any;

      const okWaybill = await orderShippingApi.onRequestPost({
        params: { id: platPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${platPhysOrderId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ carrier: 'GHTK', shipment_op_id: 'shipop_plat_ok_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(okWaybill.status, 201);
      const okWaybillJson: any = await okWaybill.json();
      assert.equal(okWaybillJson.waybillCreated, true);
      assert.equal(okWaybillJson.shipment.trackingCode, 'S123.HN.261207.777777');
      assert.equal(platCourierCalls, 1);

      const dupWaybill = await orderShippingApi.onRequestPost({
        params: { id: platPhysOrderId },
        request: new Request(`https://shop.test/api/shipping/order/${platPhysOrderId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_buyer_phys' },
          body: JSON.stringify({ carrier: 'GHTK', shipment_op_id: 'shipop_plat_ok_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(dupWaybill.status, 200);
      assert.equal(platCourierCalls, 1, 'Duplicate shipment_op_id must make 0 extra courier calls');
    });

    // =========================================================================
    // R51.3 — P2 Admin Save Tracking Update (`PATCH /api/admin/orders/:id/shipping`)
    // =========================================================================
    await step('R51.3: Admin Save Tracking Update enforces 503/400 guards, updates D1 + sync + archive, and blocks 409 webhook regression', async () => {
      globalThis.fetch = origFetch;
      sqlite.exec(`
        INSERT INTO orders (
          id, order_code, user_id, member_id, buyer_email, customer_email, customer_name, customer_phone,
          product_id, product_title, product_type, quantity, unit_price, subtotal_amount, shipping_fee, total_amount,
          payment_method, payment_status, shipping_status, status, shipping_address
        ) VALUES (
          'ORD-ADM-SHIP-1', 'ORD-ADM-SHIP-1', 'mem_buyer_phys', 'mem_buyer_phys', 'buyer_phys@test.local', 'buyer_phys@test.local',
          'Buyer Phys', '0912345678', 'sprod_phys_plat', 'Chuot Gaming Pro', 'physical', 1, 120000, 120000, 22000, 142000,
          'wallet', 'PAID', 'PENDING', 'PROCESSING', '15 Tr\u1ea7n Ph\u00fa, Ba \u0110\u00ecnh, H\u00e0 N\u1ed9i'
        );
      `);

      // 503 preserves PROCESSING
      const s503 = await adminShippingApi.onRequestPatch({
        params: { id: 'ORD-ADM-SHIP-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-ADM-SHIP-1/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({
            carrier: 'Giao H\u00e0ng Nhanh (GHN)',
            trackingCode: 'GHN-ADM-9001',
            status: 'SHIPPING',
            shipping_op_id: 'adship_503_1',
          }),
        }),
        env: { ...baseEnv, DB: undefined },
      } as any);
      assert.equal(s503.status, 503);
      assert.equal((sqlite.prepare("SELECT status FROM orders WHERE id = 'ORD-ADM-SHIP-1'").get() as any).status, 'PROCESSING');

      // 400 missing tracking code for SHIPPING
      const s400 = await adminShippingApi.onRequestPatch({
        params: { id: 'ORD-ADM-SHIP-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-ADM-SHIP-1/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({
            carrier: 'Giao H\u00e0ng Nhanh (GHN)',
            trackingCode: '   ',
            status: 'SHIPPING',
            shipping_op_id: 'adship_400_1',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(s400.status, 400);

      // 200 valid update -> SHIPPING
      const s200 = await adminShippingApi.onRequestPatch({
        params: { id: 'ORD-ADM-SHIP-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-ADM-SHIP-1/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({
            carrier: 'Giao H\u00e0ng Nhanh (GHN)',
            trackingCode: 'GHN-ADM-9001',
            status: 'SHIPPING',
            shippingNote: 'Double-layer shockproof wrap',
            expectedStatus: 'PROCESSING',
            shipping_op_id: 'adship_ok_1',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(s200.status, 200);
      const s200Json: any = await s200.json();
      assert.equal(s200Json.order.status, 'SHIPPING');
      assert.equal(s200Json.order.trackingCode, 'GHN-ADM-9001');

      // Readable in GET /api/admin/orders/:id & GET /api/sync
      const detRes = await adminOrderDetailApi.onRequestGet({
        params: { id: 'ORD-ADM-SHIP-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-ADM-SHIP-1', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(((await detRes.json()) as any).order.trackingCode, 'GHN-ADM-9001');

      const syncRes = await syncApi.onRequestGet({
        request: new Request('https://admin.test/api/sync', {
          headers: { 'X-Sync-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(syncRes.status, 200);
      const syncJson: any = await syncRes.json();
      const syncedAdmOrd = syncJson.orders.find((o: any) => o.id === 'ORD-ADM-SHIP-1');
      assert.equal(syncedAdmOrd.status, 'SHIPPING');
      assert.equal(syncedAdmOrd.trackingCode, 'GHN-ADM-9001');

      // Carrier webhook advances GHN-ADM-9001 -> DELIVERED
      const ghnWh = await shippingWebhookApi.onRequestPost({
        params: { carrier: 'ghn' },
        request: new Request('https://shop.test/api/webhooks/shipping/ghn', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Shipping-Secret': 'sample_webhook_secret_post_65e387c',
          },
          body: JSON.stringify({ OrderCode: 'GHN-ADM-9001', Status: 'delivered', Description: 'Delivered to customer' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(ghnWh.status, 200);

      // Stale Admin tab attempts SHIPPING while D1 is already DELIVERED -> 409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK!
      const stalePatch = await adminShippingApi.onRequestPatch({
        params: { id: 'ORD-ADM-SHIP-1' },
        request: new Request('https://admin.test/api/admin/orders/ORD-ADM-SHIP-1/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({
            carrier: 'Giao H\u00e0ng Nhanh (GHN)',
            trackingCode: 'GHN-ADM-9001',
            status: 'SHIPPING',
            expectedStatus: 'PROCESSING',
            shipping_op_id: 'adship_stale_conflict',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(stalePatch.status, 409);
      const conflictJson: any = await stalePatch.json();
      assert.equal(conflictJson.code, 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK');
    });

    // =========================================================================
    // R51.4 — Post-65e387c §1, §4, §6 Automated Source & Contract Guards
    // =========================================================================
    await step('R51.4: Source & contract guards for §1 (/en/* immunity & scoped translate="no"), §4 (PeerMarketModule), §6 (stock & popstate & 0 fake waybills)', async () => {
      const root = process.cwd();
      const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
      assert.ok(!/<html[^>]*translate\s*=\s*["']no["']/i.test(indexHtml), '<html> must NEVER set global translate="no"');

      for (const rel of [
        'src/components/legal/LegalDocumentShell.tsx',
        'src/components/legal/SupportCenterView.tsx',
        'src/components/sponsored/SponsoredAdsPortalView.tsx',
      ]) {
        const src = fs.readFileSync(path.join(root, rel), 'utf8');
        assert.ok(src.includes('translate="no"') && src.includes('notranslate'), `${rel} must carry scoped translate="no" + notranslate`);
      }

      const langCtx = fs.readFileSync(path.join(root, 'src/context/LanguageContext.tsx'), 'utf8');
      assert.ok(
        !langCtx.includes("window.addEventListener('storage'") ||
          langCtx.includes('explicitInThisTab && explicitInThisTab !== e.newValue'),
        'LanguageContext must protect active tab routes (/en/*, /vi/*, /, /quang-cao) from cross-tab storage clobber'
      );

      const peerSrc = fs.readFileSync(path.join(root, 'src/admin/modules/PeerMarketModule.tsx'), 'utf8');
      const narrowedMatches =
        peerSrc.match(/const isMissingVersion = !parsed\.ok \? Boolean\(parsed\.missingVersion\) : !parsed\.configVersion;/g) || [];
      assert.equal(narrowedMatches.length, 3, 'PeerMarketModule.tsx must use narrowed isMissingVersion at all 3 sites');

      const pdmSrc = fs.readFileSync(path.join(root, 'src/components/ProductDetailModal.tsx'), 'utf8');
      assert.ok(
        pdmSrc.includes('const displayAvailableCount = packages.length;') &&
          !pdmSrc.includes('packages.length === 1 ? Math.max(0, realStock) : packages.length') &&
          pdmSrc.includes("t('productDetailModal.availablePackages_one')") &&
          pdmSrc.includes('const displayStock = realStock <= 0 ? 0 : Math.max(1,'),
        'ProductDetailModal must report true packages.length for availablePackages (P2-14) while keeping stock display separate'
      );

      const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
      assert.ok(
        appSrc.includes('setSelectedProduct(null);') && appSrc.includes('setSelectedProductDescExpanded(false);'),
        'App.tsx handlePopState must close ProductDetailModal on route pop'
      );

      const checkoutSrc = fs.readFileSync(path.join(root, 'src/components/ProductCheckoutModal.tsx'), 'utf8');
      const trackingSrc = fs.readFileSync(path.join(root, 'src/components/shipping/ShippingTrackingModal.tsx'), 'utf8');
      assert.ok(!checkoutSrc.includes('generateTrackingCode('), 'ProductCheckoutModal must never call generateTrackingCode');
      assert.ok(!checkoutSrc.includes('createShippingOrder('), 'ProductCheckoutModal must never call client fake createShippingOrder');
      assert.ok(!trackingSrc.includes('generateTrackingCode('), 'ShippingTrackingModal must never call generateTrackingCode');
    });

    console.log(`\n✅ ALL ${passed} SUITE #51 CHECKS PASSED!`);
  } finally {
    globalThis.fetch = origFetch;
    sqlite.close();
  }
}

main().catch((err) => {
  console.error('❌ Suite #51 FAILED:', err);
  process.exit(1);
});
