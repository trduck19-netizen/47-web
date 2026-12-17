/**
 * Suite #52 — Post-46b68df Cart Drawer Physical Shipping & Independent Audit P0/P1/P2 Fixes
 * (Real Cloudflare Pages Function Handlers + SQLite D1 Production Schema `schema/d1_prod_schema.sql`)
 *
 * Covers:
 * - R52.1 [P0-1][P2-6]: GET/DELETE /api/shipping/:id auth + ownership + test-artifact-only delete;
 *                       GET /api/shipping/order/:id unauthenticated -> 401 before order lookup (0 enumeration).
 * - R52.2 [P0-2]: Marketplace refund with platform_discount_core credits buyer exact buyerPaidCore
 *                 (price_core - platform_discount_core), never over-credits platform subsidy.
 * - R52.3 [P0-3]: Released CORE seller_orders & 2-party inter-shop affiliate orders fail-closed
 *                 with 409 SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND (0 unbacked Core minting)
 *                 and claw back net seller payout(s) atomically when funded.
 * - R52.4 [P1-1][P2-3][P2-4]: Carrier webhook rejects unknown status 400 UNKNOWN_CARRIER_STATUS,
 *                             maps RETURNED -> DISPUTED keeping paid order refundable, and allows
 *                             replacement waybill after CANCELLED shipment.
 * - R52.5 [P1-2]: Server-enforced shipping fee floor blocks shipping_fee: 0 / < minFloor with
 *                 400 INVALID_SHIPPING_FEE across multi.ts, seller-orders/index.ts, orders/create.ts,
 *                 orders/create-qr.ts; seller-orders/index.ts rejects missing physical recipient info 400.
 * - R52.6 [P1-3][P1-4][P2-6]: Buyer cannot override carrier or retry lock; GET /api/shipping/order/<tracking_code>
 *                             resolves 200 OK; multi-physical parent order returns 400 AMBIGUOUS_PARENT_SHIPMENT_TARGET.
 * - R52.7 [P2-5][P2-7][P1-5]: Refund recalls code_id + replacement_code_id and redacts delivered_code on
 *                             /api/my-seller-orders; ADMIN JWT authorized for SHIPPING_FULL (Rule 8);
 *                             Top Layer & Cart Drawer physical checkout static contract checks.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { encryptCode } from '../../functions/services/marketplace_service';
import { saveShippingCarrierConfig } from '../../functions/services/shipping_carrier_service';
import { hasScope, verifyAdminAuth } from '../../functions/services/mission_service';
import { createSignedToken } from '../../functions/services/auth_service';
import * as adminRefundApi from '../../functions/api/admin/orders/[id]/refund';
import * as adminShippingApi from '../../functions/api/admin/orders/[id]/shipping';
import * as adminOrderDetailApi from '../../functions/api/admin/orders/[id]';
import * as adminOrdersIndexApi from '../../functions/api/admin/orders/index';
import * as shippingByIdApi from '../../functions/api/shipping/[id]';
import * as orderShippingApi from '../../functions/api/shipping/order/[id]';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';
import * as sellerMultiApi from '../../functions/api/seller-orders/multi';
import * as sellerSingleApi from '../../functions/api/seller-orders/index';
import * as ordersCreateApi from '../../functions/api/orders/create';
import * as ordersCreateQrApi from '../../functions/api/orders/create-qr';
import * as mySellerOrdersApi from '../../functions/api/my-seller-orders';

const TEST_ADMIN_KEY = 'synthetic_admin_key_post_46b68df_test';
const TEST_JWT_SECRET = 'synthetic_jwt_secret_post_46b68df_32chars';
const TEST_CODE_KEY = 'synthetic_marketplace_aes_key_46b68df_32';
const TEST_WEBHOOK_SECRET = 'synthetic_shipping_webhook_secret_46b68df';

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
      ('mem_b1', 'buyer_one', 'Buyer One', 'Buyer One', 'b1@test.local', 'h', '0901234567', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_b1'),
      ('mem_b2', 'buyer_two', 'Buyer Two', 'Buyer Two', 'b2@test.local', 'h', '0907654321', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_b2'),
      ('mem_s1', 'seller_one', 'Seller One', 'Seller One', 's1@test.local', 'h', '0981111111', 'MEMBER', 'ACTIVE', 10000, 0, 'sess_s1'),
      ('mem_s2', 'seller_two', 'Seller Two', 'Seller Two', 's2@test.local', 'h', '0982222222', 'MEMBER', 'ACTIVE', 10000, 0, 'sess_s2'),
      ('mem_adm', 'admin_jwt', 'Admin JWT', 'Admin JWT', 'admin@test.local', 'h', '0989999999', 'ADMIN', 'ACTIVE', 0, 0, 'sess_adm');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, status, reputation_score,
      pending_balance_core, available_balance_core, withdrawn_balance_core
    ) VALUES
      ('sel_1', 'mem_s1', 'Shop Alpha', 'shop-alpha', 'ACTIVE', 100, 0, 0, 0),
      ('sel_2', 'mem_s2', 'Shop Beta', 'shop-beta', 'ACTIVE', 100, 0, 0, 0);

    INSERT INTO seller_products (
      id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity
    ) VALUES
      ('sp_phy_1', 'sel_1', 'gear', 'Ban Phim Co Pro', '/logo.webp', 120000, 'APPROVED', 'physical', 10),
      ('sp_phy_2', 'sel_2', 'gear', 'Tai Nghe Gaming', '/logo.webp', 150000, 'APPROVED', 'physical', 10),
      ('sp_dig_1', 'sel_1', 'game-a', 'The VIP Code', '/logo.webp', 50000, 'APPROVED', 'digital', 5);

    INSERT INTO products (
      id, title, slug, industry_id, product_type, current_price, original_price, stock_quantity, is_active
    ) VALUES
      ('prod_plat_phy', 'Chuot Khong Day', 'chuot-khong-day', 'gaming-gear', 'physical', 150000, 180000, 10, 1);

    INSERT OR REPLACE INTO system_settings (key, value, updated_at)
    VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'));
  `);
}

async function main() {
  console.log('=== Suite #52: Post-46b68df Cart Physical Shipping & Audit P0/P1/P2 Fixes ===');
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
      SHIPPING_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    };

    const adminJwt = await createSignedToken('mem_adm', TEST_JWT_SECRET);

    // -------------------------------------------------------------------------
    // R52.1: [P0-1] & [P2-6] Shipping IDOR, Test-Only DELETE, Unauth 401 Pre-Lookup
    // -------------------------------------------------------------------------
    await step('R52.1: GET/DELETE /api/shipping/:id fail-closed auth + ownership + zero unauth 404 enumeration', async () => {
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, product_type, shipping_address, shipping_carrier, tracking_code
        ) VALUES (
          'sord_p01', 'ORD-P01-SHIP', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Ban Phim Co Pro',
          142000, 'SHIPPING', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', 'GHTK-P01-777'
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code,
          customer_name, customer_phone, destination_address, current_status, shipping_fee, timeline_json
        ) VALUES
          ('ship_p01_real', 'sord_p01', 'GHTK', 'GHTK-P01-777',
           'Buyer One', '0901234567', '88 Cau Giay, Ha Noi', 'IN_TRANSIT', 22000, '[]'),
          ('__TEST_VERIFY__ship_del', 'sord_p01', 'GHTK', 'GHTK-TEST-DEL',
           'Buyer One', '0901234567', '88 Cau Giay, Ha Noi', 'CREATED', 22000, '[]');
      `);

      // 1) Unauthenticated GET /api/shipping/:id -> 401
      const unauthIdGet = await shippingByIdApi.onRequestGet({
        params: { id: 'ship_p01_real' },
        request: new Request('https://shop.test/api/shipping/ship_p01_real'),
        env: baseEnv,
      } as any);
      assert.equal(unauthIdGet.status, 401);

      // 2) Cross-buyer GET /api/shipping/:id -> 403
      const crossBuyerGet = await shippingByIdApi.onRequestGet({
        params: { id: 'ship_p01_real' },
        request: new Request('https://shop.test/api/shipping/ship_p01_real', {
          headers: { Authorization: 'Bearer sess_b2' },
        }),
        env: baseEnv,
      } as any);
      assert.equal(crossBuyerGet.status, 403);

      // 3) Owner buyer GET /api/shipping/:id -> 200 OK
      const ownerGet = await shippingByIdApi.onRequestGet({
        params: { id: 'ship_p01_real' },
        request: new Request('https://shop.test/api/shipping/ship_p01_real', {
          headers: { Authorization: 'Bearer sess_b1' },
        }),
        env: baseEnv,
      } as any);
      assert.equal(ownerGet.status, 200);
      const ownerJson: any = await ownerGet.json();
      assert.equal(ownerJson.data.tracking_code, 'GHTK-P01-777');

      // 4) DELETE /api/shipping/:id blocks buyer (403), blocks real record even for admin (403), allows __TEST_VERIFY__ for admin (200)
      const buyerDel = await shippingByIdApi.onRequestDelete({
        params: { id: '__TEST_VERIFY__ship_del' },
        request: new Request('https://shop.test/api/shipping/__TEST_VERIFY__ship_del', {
          method: 'DELETE',
          headers: { Authorization: 'Bearer sess_b1' },
        }),
        env: baseEnv,
      } as any);
      assert.ok(buyerDel.status === 401 || buyerDel.status === 403, `Expected 401/403, got ${buyerDel.status}`);

      const adminDelReal = await shippingByIdApi.onRequestDelete({
        params: { id: 'ship_p01_real' },
        request: new Request('https://shop.test/api/shipping/ship_p01_real', {
          method: 'DELETE',
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(adminDelReal.status, 403);

      const adminDelTest = await shippingByIdApi.onRequestDelete({
        params: { id: '__TEST_VERIFY__ship_del' },
        request: new Request('https://shop.test/api/shipping/__TEST_VERIFY__ship_del', {
          method: 'DELETE',
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(adminDelTest.status, 200);
      const delRow = sqlite.prepare("SELECT id FROM shipping_orders WHERE id = '__TEST_VERIFY__ship_del'").get();
      assert.equal(delRow, undefined);

      // 5) Unauthenticated GET /api/shipping/order/NON_EXISTENT -> 401 (never 404 enumeration)
      const unauthOrderProbe = await orderShippingApi.onRequestGet({
        params: { id: 'ORD_DOES_NOT_EXIST_999' },
        request: new Request('https://shop.test/api/shipping/order/ORD_DOES_NOT_EXIST_999'),
        env: baseEnv,
      } as any);
      assert.equal(unauthOrderProbe.status, 401);
    });

    // -------------------------------------------------------------------------
    // R52.2: [P0-2] Platform Voucher Marketplace Refund Exact Buyer Paid Core
    // -------------------------------------------------------------------------
    await step('R52.2: Marketplace refund with platform_discount_core credits buyer exact buyerPaidCore (70k, not 100k)', async () => {
      sqlite.exec(`
        UPDATE members SET balance = 200000 WHERE id = 'mem_b1';
        UPDATE sellers SET pending_balance_core = 100000, available_balance_core = 0 WHERE id = 'sel_1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, discount_core, platform_voucher_code, platform_discount_core,
          status, payment_method, payment_channel, product_type
        ) VALUES (
          'sord_p02_pv', 'ORD-P02-PV', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Ban Phim Co Pro',
          100000, 0, 'MALL30K', 30000,
          'PROCESSING', 'CORE', 'CORE', 'physical'
        );
      `);

      // Verify Admin order detail & index show buyer-paid amount = 70000 (not 100000)
      const detailRes = await adminOrderDetailApi.onRequestGet({
        params: { id: 'sord_p02_pv' },
        request: new Request('https://admin.test/api/admin/orders/sord_p02_pv', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(detailRes.status, 200);
      const detailJson: any = await detailRes.json();
      assert.equal(detailJson.order.amount, 70000);

      const listRes = await adminOrdersIndexApi.onRequestGet({
        request: new Request('https://admin.test/api/admin/orders?search=ORD-P02-PV', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(listRes.status, 200);
      const listJson: any = await listRes.json();
      const matched = (listJson.orders || []).find((o: any) => o.id === 'sord_p02_pv');
      assert.equal(matched?.amount, 70000);

      // Refund -> buyer gets +70000 (200000 -> 270000), seller pending drops 100000 -> 0
      const refRes = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p02_pv' },
        request: new Request('https://admin.test/api/admin/orders/sord_p02_pv/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Hoan don co ma giam gia san', refund_op_id: 'refop_p02_pv' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(refRes.status, 200);
      const refJson: any = await refRes.json();
      assert.equal(refJson.refundedAmount, 70000);
      assert.equal(refJson.newBalance, 270000);

      const buyerAfter: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get();
      const sellerAfter: any = sqlite.prepare("SELECT pending_balance_core FROM sellers WHERE id = 'sel_1'").get();
      assert.equal(buyerAfter.balance, 270000);
      assert.equal(sellerAfter.pending_balance_core, 0);
    });

    // -------------------------------------------------------------------------
    // R52.3: [P0-3] Released CORE & 2-Party Affiliate Fail-Closed Clawback
    // -------------------------------------------------------------------------
    await step('R52.3: Released CORE & 2-party affiliate refund fail-closed (409) when seller balance short, succeeds when funded', async () => {
      sqlite.exec(`
        UPDATE members SET balance = 100000 WHERE id = 'mem_b1';
        UPDATE sellers SET pending_balance_core = 0, available_balance_core = 10000 WHERE id = 'sel_1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, fee_core, status, payment_method, payment_channel, product_type, released_at
        ) VALUES (
          'sord_p03_rel', 'ORD-P03-REL', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Ban Phim Co Pro',
          100000, 5000, 'COMPLETED', 'CORE', 'CORE', 'physical', '2026-12-01T00:00:00.000Z'
        );
      `);

      // 1) Insufficient seller available balance (10,000 < 95,000 net clawback) -> 409 fail-closed!
      const failRes = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p03_rel' },
        request: new Request('https://admin.test/api/admin/orders/sord_p03_rel/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Thu hoi don da giai ngan thieu tien', refund_op_id: 'refop_p03_fail' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(failRes.status, 409);
      const failJson: any = await failRes.json();
      assert.equal(failJson.error_code, 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND');
      assert.equal(failJson.rollback_confirmed, true);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance, 100000);
      assert.equal((sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'sord_p03_rel'").get() as any).status, 'COMPLETED');

      // 2) Fund seller available_balance_core = 100000 -> refund succeeds, claws back 95000 (100000 -> 5000), buyer 100000 -> 200000
      sqlite.prepare("UPDATE sellers SET available_balance_core = 100000 WHERE id = 'sel_1'").run();
      const okRes = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p03_rel' },
        request: new Request('https://admin.test/api/admin/orders/sord_p03_rel/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Thu hoi don da giai ngan du tien', refund_op_id: 'refop_p03_ok' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(okRes.status, 200);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance, 200000);
      assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any).available_balance_core, 5000);

      // 3) Released 2-party inter-shop affiliate order (supplier sel_1: 80000, reseller sel_2: 15000, fee: 5000)
      sqlite.exec(`
        UPDATE sellers SET available_balance_core = 50000 WHERE id = 'sel_1';
        UPDATE sellers SET available_balance_core = 100000 WHERE id = 'sel_2';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, supplier_seller_id,
          is_affiliate_order, affiliate_breakdown, product_id, product_name,
          price_core, fee_core, status, payment_method, payment_channel, product_type, released_at
        ) VALUES (
          'sord_p03_aff', 'ORD-P03-AFF', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_2', 'sel_1',
          1, '{"supplierPayout":80000,"resellerPayout":15000,"platformFee":5000}', 'sp_phy_2', 'Tai Nghe Affiliate',
          100000, 5000, 'COMPLETED', 'CORE', 'CORE', 'physical', '2026-12-01T00:00:00.000Z'
        );
      `);

      // Supplier short (50k < 80k) -> 409 fail-closed, reseller untouched
      const affFail = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p03_aff' },
        request: new Request('https://admin.test/api/admin/orders/sord_p03_aff/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Affiliate supplier short', refund_op_id: 'refop_p03_aff_fail' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(affFail.status, 409);
      assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_2'").get() as any).available_balance_core, 100000);

      // Fund supplier to 80000 -> succeeds and debits BOTH sellers atomically (sel_1: 80k->0, sel_2: 100k->85k)
      sqlite.prepare("UPDATE sellers SET available_balance_core = 80000 WHERE id = 'sel_1'").run();
      const affOk = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p03_aff' },
        request: new Request('https://admin.test/api/admin/orders/sord_p03_aff/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Affiliate funded clawback', refund_op_id: 'refop_p03_aff_ok' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(affOk.status, 200);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance, 300000);
      assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any).available_balance_core, 0);
      assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_2'").get() as any).available_balance_core, 85000);
    });

    // -------------------------------------------------------------------------
    // R52.4: [P1-1][P2-3][P2-4] Webhook Unknown Status 400, RETURNED Refundable, Replacement Waybill
    // -------------------------------------------------------------------------
    await step('R52.4: Webhook rejects unknown status 400, RETURNED keeps paid order refundable, CANCELLED allows replacement waybill', async () => {
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 142000 WHERE id = 'sel_1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code
        ) VALUES (
          'sord_p11_ret', 'ORD-P11-RET', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Ban Phim Co Pro',
          142000, 'SHIPPING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHN', 'GHN-RET-101'
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code,
          customer_name, customer_phone, destination_address, current_status, shipping_fee, timeline_json
        ) VALUES (
          'ship_p11_ret', 'sord_p11_ret', 'GHN', 'GHN-RET-101',
          'Buyer One', '0901234567', '88 Cau Giay, Ha Noi', 'IN_TRANSIT', 22000, '[]'
        );
      `);

      // 1) Unknown carrier status -> 400 UNKNOWN_CARRIER_STATUS (never silently IN_TRANSIT)
      const bogusRes = await shippingWebhookApi.onRequestPost({
        params: { carrier: 'ghn' },
        request: new Request('https://shop.test/api/webhooks/shipping/ghn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            OrderCode: 'GHN-RET-101',
            Status: 'BOGUS_UNKNOWN_CODE_999',
            Description: 'Mystery status',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(bogusRes.status, 400);
      const bogusJson: any = await bogusRes.json();
      assert.equal(bogusJson.error_code || bogusJson.code, 'UNKNOWN_CARRIER_STATUS');

      // 2) RETURNED webhook -> shipping_orders = RETURNED, seller_orders = DISPUTED -> Admin refund succeeds 200 OK!
      const retRes = await shippingWebhookApi.onRequestPost({
        params: { carrier: 'ghn' },
        request: new Request('https://shop.test/api/webhooks/shipping/ghn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            OrderCode: 'GHN-RET-101',
            Status: 'returned',
            Description: 'Hoan hang ve kho shop',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(retRes.status, 200);
      assert.equal((sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'sord_p11_ret'").get() as any).status, 'DISPUTED');

      const balBefore = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance;
      const refReturned = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p11_ret' },
        request: new Request('https://admin.test/api/admin/orders/sord_p11_ret/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Hoan tien don hoan hang RETURNED', refund_op_id: 'refop_p11_ret' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(refReturned.status, 200);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance, balBefore + 142000);

      // 3) Admin CANCELLED shipping update on paid order clears tracking_code & allows replacement waybill creation ([P2-4])
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code, selected_variant_json
        ) VALUES (
          'sord_p24_rep', 'ORD-P24-REP', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Ban Phim Co Pro',
          142000, 'SHIPPING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', 'GHTK-OLD-CANCELLED',
          '{"recipient_name":"Buyer One","recipient_phone":"0901234567","shipping_fee":22000}'
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code,
          customer_name, customer_phone, destination_address, current_status, shipping_fee, timeline_json
        ) VALUES (
          'ship_p24_old', 'sord_p24_rep', 'GHTK', 'GHTK-OLD-CANCELLED',
          'Buyer One', '0901234567', '88 Cau Giay, Ha Noi', 'IN_TRANSIT', 22000, '[]'
        );
      `);
      const cancelShip = await adminShippingApi.onRequestPatch({
        params: { id: 'sord_p24_rep' },
        request: new Request('https://admin.test/api/admin/orders/sord_p24_rep/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({
            carrier: 'GHTK',
            trackingCode: 'GHTK-OLD-CANCELLED',
            status: 'CANCELLED',
            expectedStatus: 'SHIPPING',
            shipping_op_id: 'adship_p24_cancel',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(cancelShip.status, 200);
      const ordAfterCancel: any = sqlite.prepare("SELECT status, tracking_code FROM seller_orders WHERE id = 'sord_p24_rep'").get();
      assert.equal(ordAfterCancel.status, 'PROCESSING', 'Paid order must stay PROCESSING when waybill cancelled');
      assert.equal(ordAfterCancel.tracking_code, null, 'Cancelled waybill clears tracking_code for replacement');

      // Re-issue replacement waybill via configured GHTK mock fetch -> succeeds 201 with NEW tracking code!
      await saveShippingCarrierConfig(baseEnv as any, {
        activeCarrier: 'GHTK',
        sandbox: true,
        ghtkToken: 'synthetic_ghtk_tok_p24',
        pickName: 'Kho Mall',
        pickTel: '0909999999',
        pickAddress: '100 Nguyen Trai',
        pickProvince: 'TP. H\u1ed3 Ch\u00ed Minh',
        pickDistrict: 'Qu\u1eadn 1',
        pickWard: 'Ph\u01b0\u1eddng B\u1ebfn Th\u00e0nh',
      });
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ success: true, order: { label: 'S999.NEW.REPLACEMENT.001', fee: 22000 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as any;
      try {
        const repRes = await orderShippingApi.onRequestPost({
          params: { id: 'sord_p24_rep' },
          request: new Request('https://shop.test/api/shipping/order/sord_p24_rep', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
            body: JSON.stringify({ shipment_op_id: 'shipop_p24_new' }),
          }),
          env: baseEnv,
        } as any);
        assert.equal(repRes.status, 201);
        const repJson: any = await repRes.json();
        assert.equal(repJson.shipment?.trackingCode || repJson.shippingOrder?.trackingCode, 'S999.NEW.REPLACEMENT.001');
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    // -------------------------------------------------------------------------
    // R52.5: [P1-2] Server-Enforced Shipping Fee Floor Across All 4 Checkout APIs
    // -------------------------------------------------------------------------
    await step('R52.5: Server shipping fee floor rejects shipping_fee: 0 (400 INVALID_SHIPPING_FEE) on all 4 physical APIs', async () => {
      // 1) POST /api/seller-orders/multi with shipping_fee: 0 -> 400 INVALID_SHIPPING_FEE
      const mTamper = await sellerMultiApi.onRequestPost({
        request: new Request('https://shop.test/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_b1' },
          body: JSON.stringify({
            items: [{ product_id: 'sp_phy_1' }],
            shipping_name: 'Buyer One',
            shipping_phone: '0901234567',
            shipping_address: '88 Cau Giay, Ha Noi',
            shipping_carrier: 'GHTK',
            shipping_fee: 0,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(mTamper.status, 400);
      assert.equal(((await mTamper.json()) as any).code, 'INVALID_SHIPPING_FEE');

      // 1b) Omitting shipping_fee auto-computes authoritative fee >= 22000
      const mAuto = await sellerMultiApi.onRequestPost({
        request: new Request('https://shop.test/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_b1' },
          body: JSON.stringify({
            items: [{ product_id: 'sp_phy_1' }],
            shipping_name: 'Buyer One',
            shipping_phone: '0901234567',
            shipping_address: '88 Cau Giay, Ha Noi',
            shipping_carrier: 'GHTK',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(mAuto.status, 200);
      const mAutoJson: any = await mAuto.json();
      const autoTotal = Number(mAutoJson.parent_order?.total_amount ?? mAutoJson.total_amount ?? 0);
      assert.ok(autoTotal >= 120000 + 22000, `Expected server shipping fee added, got ${autoTotal}`);

      // 2) POST /api/seller-orders missing shipping -> 400 MISSING_PHYSICAL_SHIPPING_INFO; shipping_fee: 0 -> 400 INVALID_SHIPPING_FEE
      const sMiss = await sellerSingleApi.onRequestPost({
        request: new Request('https://shop.test/api/seller-orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_b1' },
          body: JSON.stringify({ product_id: 'sp_phy_1' }),
        }),
        env: baseEnv,
        waitUntil() {},
      } as any);
      assert.equal(sMiss.status, 400);
      assert.equal(((await sMiss.json()) as any).code, 'MISSING_PHYSICAL_SHIPPING_INFO');

      const sTamper = await sellerSingleApi.onRequestPost({
        request: new Request('https://shop.test/api/seller-orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_b1' },
          body: JSON.stringify({
            product_id: 'sp_phy_1',
            shipping_name: 'Buyer One',
            shipping_phone: '0901234567',
            shipping_address: '88 Cau Giay, Ha Noi',
            shipping_carrier: 'GHTK',
            shipping_fee: 0,
          }),
        }),
        env: baseEnv,
        waitUntil() {},
      } as any);
      assert.equal(sTamper.status, 400);
      assert.equal(((await sTamper.json()) as any).code, 'INVALID_SHIPPING_FEE');

      // 3) POST /api/orders/create with shippingFee: 0 -> 400 INVALID_SHIPPING_FEE
      const oTamper = await ordersCreateApi.onRequestPost({
        request: new Request('https://shop.test/api/orders/create', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer sess_b1',
            'Idempotency-Key': 'idem_p12_create_01',
          },
          body: JSON.stringify({
            productId: 'prod_plat_phy',
            quantity: 1,
            shippingInfo: { name: 'Buyer One', phone: '0901234567', address: '88 Cau Giay, Ha Noi' },
            shippingCarrier: 'GHTK',
            shippingFee: 0,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(oTamper.status, 400);
      assert.equal(((await oTamper.json()) as any).code, 'INVALID_SHIPPING_FEE');

      // 4) POST /api/orders/create-qr with shippingFee: 100 -> 400 INVALID_SHIPPING_FEE
      const qrTamper = await ordersCreateQrApi.onRequestPost({
        request: new Request('https://shop.test/api/orders/create-qr', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer sess_b1',
            'Idempotency-Key': 'idem_p12_create_qr_01',
          },
          body: JSON.stringify({
            productId: 'prod_plat_phy',
            quantity: 1,
            shippingInfo: { name: 'Buyer One', phone: '0901234567', address: '88 Cau Giay, Ha Noi' },
            shippingCarrier: 'GHTK',
            shippingFee: 100,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(qrTamper.status, 400);
      assert.equal(((await qrTamper.json()) as any).code, 'INVALID_SHIPPING_FEE');
    });

    // -------------------------------------------------------------------------
    // R52.6: [P1-3] Buyer Override Locked, [P1-4] Tracking Code Lookup, [P2-6] Multi-Physical Parent 400
    // -------------------------------------------------------------------------
    await step('R52.6: Buyer carrier/retry override blocked, GET /api/shipping/order/<trackingCode> 200, multi-physical parent 400', async () => {
      // 1) GET /api/shipping/order/<tracking_code> returns 200 OK ([P1-4])
      const byTrack = await orderShippingApi.onRequestGet({
        params: { id: 'GHTK-P01-777' },
        request: new Request('https://shop.test/api/shipping/order/GHTK-P01-777', {
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env: baseEnv,
      } as any);
      assert.equal(byTrack.status, 200);
      const byTrackJson: any = await byTrack.json();
      assert.equal(byTrackJson.shipment?.trackingCode || byTrackJson.shippingOrder?.trackingCode, 'GHTK-P01-777');

      // 2) Buyer cannot force allow_retry_after_recheck on TIMEOUT_UNVERIFIED order ([P1-3])
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, product_type, shipping_address, shipping_carrier, selected_variant_json
        ) VALUES (
          'sord_p13_lock', 'ORD-P13-LOCK', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Ban Phim Co Pro',
          142000, 'PROCESSING', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK',
          '{"recipient_name":"Buyer One","recipient_phone":"0901234567","shipping_fee":22000}'
        );
        INSERT INTO system_settings (key, value, updated_at) VALUES (
          'wcg_ship_create_op_v1:sord_p13_lock',
          '{"v":1,"last_op_id":"op_old_to","order_id":"sord_p13_lock","carrier":"GHTK","state":"TIMEOUT_UNVERIFIED","tracking_code":null,"error_code":"CARRIER_TIMEOUT","error_message":"timeout","lease_expires_at":null,"updated_at":"2026-12-07T00:00:00.000Z"}',
          '2026-12-07T00:00:00.000Z'
        );
      `);
      const buyerRetry = await orderShippingApi.onRequestPost({
        params: { id: 'sord_p13_lock' },
        request: new Request('https://shop.test/api/shipping/order/sord_p13_lock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer sess_b1' },
          body: JSON.stringify({ shipment_op_id: 'shipop_p13_buyer', carrier: 'GHN', allow_retry_after_recheck: true }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(buyerRetry.status, 409);
      const brJson: any = await buyerRetry.json();
      assert.equal(brJson.code || brJson.error_code, 'SHIPMENT_RECHECK_REQUIRED');

      // 3) Parent order with 2 physical children -> 400 AMBIGUOUS_PARENT_SHIPMENT_TARGET ([P2-6])
      sqlite.exec(`
        INSERT INTO seller_parent_orders (
          id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, status, expires_at
        ) VALUES (
          'spord_ambig_1', 'MALL-AMBIG-2PHY', 'mem_b1', 'b1@test.local', 314000, 'CORE', 'PAID', '2026-12-31T00:00:00.000Z'
        );
        INSERT INTO seller_orders (
          id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, product_type, shipping_address, shipping_carrier
        ) VALUES
          ('sord_amb_1', 'ORD-AMB-1', 'spord_ambig_1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Item 1', 142000, 'PROCESSING', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK'),
          ('sord_amb_2', 'ORD-AMB-2', 'spord_ambig_1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_2', 'sp_phy_2', 'Item 2', 172000, 'PROCESSING', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK');
      `);
      const ambigRes = await orderShippingApi.onRequestPost({
        params: { id: 'MALL-AMBIG-2PHY' },
        request: new Request('https://shop.test/api/shipping/order/MALL-AMBIG-2PHY', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ shipment_op_id: 'shipop_ambig_1' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(ambigRes.status, 400);
      const ambigJson: any = await ambigRes.json();
      assert.equal(ambigJson.code || ambigJson.error_code, 'AMBIGUOUS_PARENT_SHIPMENT_TARGET');
    });

    // -------------------------------------------------------------------------
    // R52.7: [P2-5] Code Recall & Redaction + [P2-7] ADMIN JWT SHIPPING_FULL + UI Contracts
    // -------------------------------------------------------------------------
    await step('R52.7: Refund recalls code_id + replacement_code_id, redacts /api/my-seller-orders, ADMIN JWT SHIPPING_FULL & UI contracts', async () => {
      const enc1 = await encryptCode('ORIG-SECRET-CODE-1', TEST_CODE_KEY);
      const enc2 = await encryptCode('REPL-SECRET-CODE-2', TEST_CODE_KEY);
      sqlite.prepare(`
        INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, order_id)
        VALUES
          ('sc_orig_1', 'sp_dig_1', 'sel_1', ?, 'h_orig_1', 'SOLD', 'sord_p25_dig'),
          ('sc_repl_2', 'sp_dig_1', 'sel_1', ?, 'h_repl_2', 'SOLD', 'sord_p25_dig')
      `).run(enc1, enc2);
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 50000 WHERE id = 'sel_1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          code_id, delivered_code, replacement_code_id, replacement_code,
          price_core, status, payment_method, payment_channel, product_type
        ) VALUES (
          'sord_p25_dig', 'ORD-P25-DIG', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_dig_1', 'The VIP Code',
          'sc_orig_1', 'ORIG-SECRET-CODE-1', 'sc_repl_2', 'REPL-SECRET-CODE-2',
          50000, 'PAID', 'CORE', 'CORE', 'digital'
        );
      `);

      const digRef = await adminRefundApi.onRequestPost({
        params: { id: 'sord_p25_dig' },
        request: new Request('https://admin.test/api/admin/orders/sord_p25_dig/refund', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Hoan ma da doi bao hanh', refund_op_id: 'refop_p25_dig' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(digRef.status, 200);
      const digRefJson: any = await digRef.json();
      assert.equal(digRefJson.recalledCodesCount, 2);

      // Verify both seller_codes recalled & delivered_code / replacement_code redacted in D1 AND /api/my-seller-orders
      const scRows: any[] = sqlite.prepare("SELECT id, status FROM seller_codes WHERE id IN ('sc_orig_1', 'sc_repl_2')").all();
      assert.equal(scRows.length, 2);
      assert.ok(scRows.every((r) => r.status === 'RECALLED'));

      const myOrdsRes = await mySellerOrdersApi.onRequestGet({
        request: new Request('https://shop.test/api/my-seller-orders', {
          headers: { Authorization: 'Bearer sess_b1' },
        }),
        env: baseEnv,
      } as any);
      assert.equal(myOrdsRes.status, 200);
      const myOrdsJson: any = await myOrdsRes.json();
      const refundedRow = (myOrdsJson.orders || []).find((o: any) => o.id === 'sord_p25_dig');
      assert.ok(refundedRow, 'Refunded order present in /api/my-seller-orders');
      assert.equal(refundedRow.delivered_code, null, 'Recalled delivered_code must be redacted');
      assert.equal(refundedRow.replacement_code, null, 'Recalled replacement_code must be redacted');

      // [P2-7] Real ADMIN signed token (without X-Admin-Key) accesses /api/shipping/order/:id & passes verifyAdminOrApiKey('SHIPPING_FULL')
      const jwtShipRes = await orderShippingApi.onRequestGet({
        params: { id: 'sord_p01' },
        request: new Request('https://shop.test/api/shipping/order/sord_p01', {
          headers: { Authorization: `Bearer ${adminJwt}` },
        }),
        env: baseEnv,
      } as any);
      assert.equal(jwtShipRes.status, 200);
      const admAuthCheck = await verifyAdminAuth(
        new Request('https://shop.test/api/shipping/ship_p01_real', {
          headers: { Authorization: `Bearer ${adminJwt}` },
        }),
        baseEnv as any,
        'SHIPPING_FULL'
      );
      assert.equal(admAuthCheck.authorized, true, 'ADMIN signed token must be authorized for SHIPPING_FULL');
      assert.equal(hasScope('SHIPPING_FULL', 'SHIPPING_FULL'), true);

      // Static contract checks for Rule 8, Top Layer [P1-5], Cart Drawer physical form, Direct QR waybill [P1-6], Admin Orders [P1-4][P2-1]
      const root = process.cwd();
      const apiKeysSrc = fs.readFileSync(path.join(root, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
      assert.ok(apiKeysSrc.includes("id: 'SHIPPING_FULL'"), 'Rule 8: ApiKeysModule must register SHIPPING_FULL');

      const couponSrc = fs.readFileSync(path.join(root, 'src/components/voucher/ShopeeCouponModal.tsx'), 'utf8');
      const shareSrc = fs.readFileSync(path.join(root, 'src/components/PackageShareModal.tsx'), 'utf8');
      assert.ok(couponSrc.includes('AccessibleModalShell'), 'ShopeeCouponModal must use Top Layer AccessibleModalShell');
      assert.ok(shareSrc.includes('AccessibleModalShell'), 'PackageShareModal must use Top Layer AccessibleModalShell');

      const cartSrc = fs.readFileSync(path.join(root, 'src/components/cart/CartDrawerModal.tsx'), 'utf8');
      assert.ok(
        cartSrc.includes('id="cart-shipping-name"') &&
          cartSrc.includes('id="cart-shipping-phone"') &&
          cartSrc.includes('id="cart-shipping-address"') &&
          cartSrc.includes('shipping_name: cleanShipName'),
        'CartDrawerModal must collect & submit recipient name, phone, and address for physical items'
      );

      const checkoutSrc = fs.readFileSync(path.join(root, 'src/components/ProductCheckoutModal.tsx'), 'utf8');
      assert.ok(
        checkoutSrc.includes('isSellerDirectQr') && checkoutSrc.includes('shippingService.requestServerWaybill'),
        'ProductCheckoutModal must trigger server waybill creation after Direct QR payment'
      );

      const ordersModSrc = fs.readFileSync(path.join(root, 'src/admin/modules/OrdersModule.tsx'), 'utf8');
      assert.ok(
        ordersModSrc.includes('selectedTrackingOrderId') &&
          ordersModSrc.includes('pendingRefundOpByOrderRef') &&
          ordersModSrc.includes('pendingShippingOpByOrderRef'),
        'OrdersModule must pass selectedTrackingOrderId and retain pending opId across reopen'
      );
    });

    console.log(`\n✅ ALL ${passed} SUITE #52 CHECKS PASSED!`);
  } finally {
    globalThis.fetch = origFetch;
  }
}

main().catch((err) => {
  console.error('❌ Suite #52 FAILED:', err);
  process.exit(1);
});
