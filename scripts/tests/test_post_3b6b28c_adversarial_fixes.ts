/**
 * Suite #53 — Post-3b6b28c Independent Adversarial Audit Remediation
 * (Real Cloudflare Pages Function Handlers + SQLite D1 Production Schema `schema/d1_prod_schema.sql`)
 *
 * Covers every P0, P1, and P2 backend/invariant finding from `bao_cao_tu_hau_kiem_doc_lap_3b6b28c_07_12.md`:
 * - R53.1 [P0-1]: Multi-shop physical checkout -> pay-core returns id === child_order_id + seller_name + shipping_carrier + shipping_fee,
 *                 and GET /api/seller-orders/multi/:id preserves shipping_carrier/shipping_fee; POST/GET /api/shipping/order/<childId> succeed 200.
 * - R53.2 [P0-2]: Concurrent escrow-release vs admin-refund race (deterministic Proxy interception on db.batch):
 *                 stale unreleased refund batch aborts cleanly with 409 ORDER_RELEASE_STATE_CHANGED_CONCURRENTLY,
 *                 0 debit to unrelated Order #2 pending_balance_core, 0 buyer credit.
 * - R53.3 [P1-2]: (a) Released non-affiliate order (confirmReceivedAndRelease -> 95k net) refunds cleanly 200 with seller available = 0;
 *                 (b) Released physical affiliate order (breakdown.shippingFee = 0) claws back exact supplierPayout (no phantom +22k);
 *                 (c) DIRECT_MOMO affiliate order with affiliate_wholesale_reserved_core = 0 never touches supplier balance.
 * - R53.4 [P1-3][P1-4]: Shipping fee tampering blocked across all 4 checkout endpoints (VTP Ca Mau shipping_fee=20000 -> 400 INVALID_SHIPPING_FEE),
 *                       unnormalized carrier persisted as normalized 'GHTK', and client shippingService.calculateFee() === backend standardFee
 *                       for unaccented Ha Noi / Ho Chi Minh / HCMC / Ca Mau.
 * - R53.5 [P1-5][P1-6]: Carrier CANCELLED webhook clears tracking_code + wcg_ship_create_op_v1 -> BOTH auto POST /api/shipping/order/:id
 *                       AND manual Admin PATCH /api/admin/orders/:id/shipping (CANCELLED -> SHIPPING with new tracking) succeed 200;
 *                       concurrent replacement-waybill lease race loses CAS (changes === 0, 0 duplicate carrier API calls).
 * - R53.6 [P1-7][P1-8][P2-2][P2-3][P2-4]: Webhook allowlist protects REPORTED/DISPUTED/PENDING_PAYMENT/EXPIRED rows;
 *                       PATCH /api/shipping/:id rejects MISSIONS_FULL key (403) and downgrades/REFUNDED orders;
 *                       VIEW_ORDERS seller subaccount blocked from POST /api/shipping/order/:id (403);
 *                       ADMIN JWT blocked from PUT /api/admin/shipping/config (403 CARRIER_API_MANAGE) while keeping PATCH orders shipping (200);
 *                       concurrent non-DELIVERED webhook conflict returns 409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK (not 500 malformed JSON).
 * - R53.7 [P1-1][P3-2][P3-3]: normalizeSellerOrderStates maps DISPUTED/REPORTED -> DISPUTED and RETURNED -> RETURNED with paymentStatus='PAID';
 *                       loadOrderSnapshotForAdmin returns net buyer-paid amount; GET /api/shipping/:id returns latest waybill (ORDER BY updated_at DESC).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import { hasScope } from '../../functions/services/mission_service';
import {
  computeAuthoritativeStandardShippingFee,
  resolveServerEnforcedShippingFee,
  saveShippingCarrierConfig,
} from '../../functions/services/shipping_carrier_service';
import { confirmReceivedAndRelease, resolveAdminDispute } from '../../functions/services/escrow_service';
import { releaseDueSellerOrders } from '../../functions/services/marketplace_service';
import {
  executeAdminOrderRefundAuthoritative,
  loadOrderSnapshotForAdmin,
} from '../../functions/services/order_refund_service';
import {
  normalizePlatformOrderStates,
  normalizeSellerOrderStates,
} from '../../functions/services/order_status_service';
import { shippingService } from '../../src/services/shippingService';
import * as sellerMultiApi from '../../functions/api/seller-orders/multi';
import * as sellerMultiPayCoreApi from '../../functions/api/seller-orders/multi/[id]/pay-core';
import * as sellerMultiGetApi from '../../functions/api/seller-orders/multi/[id]';
import * as sellerSingleApi from '../../functions/api/seller-orders/index';
import * as ordersCreateApi from '../../functions/api/orders/create';
import * as ordersCreateQrApi from '../../functions/api/orders/create-qr';
import * as orderShippingApi from '../../functions/api/shipping/order/[id]';
import * as shippingByIdApi from '../../functions/api/shipping/[id]';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';
import * as adminShippingApi from '../../functions/api/admin/orders/[id]/shipping';
import * as adminShippingConfigApi from '../../functions/api/admin/shipping/config';

const TEST_ADMIN_KEY = 'synthetic_admin_key_post_3b6b28c_test';
const TEST_JWT_SECRET = 'synthetic_jwt_secret_post_3b6b28c_32chars';
const TEST_CODE_KEY = 'synthetic_marketplace_aes_key_3b6b28c_32';
const TEST_WEBHOOK_SECRET = 'synthetic_shipping_webhook_secret_3b6b28c';

let passed = 0;

async function step(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✓ [${passed}] ${name}`);
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function seedBaseFixtures(sqlite: any) {
  sqlite.exec(`
    INSERT INTO members (
      id, username, full_name, display_name, email, password_hash, phone,
      role, status, balance, total_spent, session_token
    ) VALUES
      ('mem_b1', 'buyer_one', 'Buyer One', 'Buyer One', 'b1@test.local', 'h', '0901234567', 'MEMBER', 'ACTIVE', 2000000, 0, 'sess_b1'),
      ('mem_s1', 'seller_one', 'Seller One', 'Seller One', 's1@test.local', 'h', '0981111111', 'MEMBER', 'ACTIVE', 200000, 0, 'sess_s1'),
      ('mem_s2', 'seller_two', 'Seller Two', 'Seller Two', 's2@test.local', 'h', '0982222222', 'MEMBER', 'ACTIVE', 200000, 0, 'sess_s2'),
      ('mem_staff_view', 'staff_view', 'Staff View', 'Staff View', 'staff@test.local', 'h', '0983333333', 'MEMBER', 'ACTIVE', 0, 0, 'sess_staff'),
      ('mem_adm', 'admin_regular', 'Admin Regular', 'Admin Regular', 'admin@test.local', 'h', '0989999999', 'ADMIN', 'ACTIVE', 0, 0, 'sess_adm'),
      ('mem_super', 'super_admin', 'Super Admin', 'Super Admin', 'super@test.local', 'h', '0988888888', 'SUPER_ADMIN', 'ACTIVE', 0, 0, 'sess_super');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, status, reputation_score,
      pending_balance_core, available_balance_core, withdrawn_balance_core
    ) VALUES
      ('sel_1', 'mem_s1', 'Shop Alpha', 'shop-alpha', 'ACTIVE', 100, 0, 0, 0),
      ('sel_2', 'mem_s2', 'Shop Beta', 'shop-beta', 'ACTIVE', 100, 0, 0, 0);

    INSERT INTO seller_subaccounts (
      id, seller_id, member_id, member_email, role, invited_by
    ) VALUES
      ('sub_view_1', 'sel_1', 'mem_staff_view', 'staff@test.local', 'VIEW_ORDERS', 'mem_s1');

    INSERT INTO seller_products (
      id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity
    ) VALUES
      ('sp_phy_1', 'sel_1', 'gear', 'Ban Phim Co Pro', '/logo.webp', 120000, 'APPROVED', 'physical', 10),
      ('sp_phy_2', 'sel_2', 'gear', 'Tai Nghe Gaming', '/logo.webp', 150000, 'APPROVED', 'physical', 10);

    INSERT INTO products (
      id, title, slug, industry_id, product_type, current_price, original_price, stock_quantity, is_active
    ) VALUES
      ('prod_plat_phy', 'Chuot Khong Day', 'chuot-khong-day', 'gaming-gear', 'physical', 150000, 180000, 10, 1);

    INSERT INTO system_settings (key, value) VALUES
      ('wcg_admin_sepay_v4', '{"bankName":"MB","accountNumber":"0123456789","bankAccount":"PINE MALL","paymentPrefix":"UM","minQrAmount":2000}'),
      ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}');
  `);
}

async function main() {
  console.log('=== Suite #53: Post-3b6b28c Adversarial Audit Remediation ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();
  const origFetch = globalThis.fetch;

  try {
    seedBaseFixtures(sqlite);

    const baseEnv: any = {
      DB: db,
      ADMIN_API_KEY: TEST_ADMIN_KEY,
      ADMIN_SYNC_SECRET: TEST_ADMIN_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
      SHIPPING_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      SEPAY_API_KEY: 'synthetic_sepay_key_post_3b6b28c_test',
    };

    const buyerJwt = await createSignedToken('mem_b1', TEST_JWT_SECRET);
    const staffViewJwt = await createSignedToken('mem_staff_view', TEST_JWT_SECRET);
    const adminJwt = await createSignedToken('mem_adm', TEST_JWT_SECRET);
    const superAdminJwt = await createSignedToken('mem_super', TEST_JWT_SECRET);

    // -------------------------------------------------------------------------
    // R53.1 [P0-1]: Multi-shop physical cart -> pay-core returns id + seller_name + shipping_carrier + shipping_fee
    // -------------------------------------------------------------------------
    await step('R53.1 [P0-1]: pay-core & GET multi/:id preserve child id, seller_name, shipping_carrier & shipping_fee -> POST/GET shipping succeeds', async () => {
      const multiReq = new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${buyerJwt}`,
        },
        body: JSON.stringify({
          items: [
            { product_id: 'sp_phy_1', quantity: 1 },
            { product_id: 'sp_phy_2', quantity: 1 },
          ],
          payment_method: 'CORE',
          shipping_name: 'Nguyen Van Cart',
          shipping_phone: '0901234567',
          shipping_address: '88 Le Loi, District 1, HCMC',
          shipping_carrier: 'GHTK',
          shipping_fee: 22000,
        }),
      });
      const multiRes = await sellerMultiApi.onRequestPost({ request: multiReq, env: baseEnv } as any);
      assert.equal(multiRes.status, 200);
      const multiData = (await multiRes.json()) as any;
      assert.equal(multiData.success, true);
      const parentId = multiData.parent_order.id;
      assert.equal(multiData.child_orders.length, 2);

      // Pay via Core wallet
      const payReq = new Request(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${parentId}/pay-core`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${buyerJwt}`,
        },
        body: JSON.stringify({ idempotency_key: 'pay_r53_1' }),
      });
      const payRes = await sellerMultiPayCoreApi.onRequestPost({
        request: payReq,
        env: baseEnv,
        params: { id: parentId },
      } as any);
      assert.equal(payRes.status, 200);
      const payData = (await payRes.json()) as any;
      assert.equal(payData.success, true);
      assert.equal(payData.child_orders.length, 2);
      for (const co of payData.child_orders) {
        assert.ok(co.id && co.id === co.child_order_id, `pay-core child must expose id === child_order_id, got ${JSON.stringify(co)}`);
        assert.ok(co.seller_name, 'pay-core child must preserve seller_name');
        assert.equal(co.shipping_carrier, 'GHTK');
        assert.equal(co.shipping_fee, 22000);
      }

      // GET /api/seller-orders/multi/:id also preserves shipping_carrier & shipping_fee
      const getMultiReq = new Request(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${parentId}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${buyerJwt}` },
      });
      const getMultiRes = await sellerMultiGetApi.onRequestGet({
        request: getMultiReq,
        env: baseEnv,
        params: { id: parentId },
      } as any);
      assert.equal(getMultiRes.status, 200);
      const getMultiData = (await getMultiRes.json()) as any;
      assert.equal(getMultiData.child_orders[0].shipping_carrier, 'GHTK');
      assert.equal(getMultiData.child_orders[0].shipping_fee, 22000);

      // Buyer requests waybill & tracks first child via co.id (NOT undefined!)
      const firstChildId = payData.child_orders[0].id;
      const shipPostRes = await orderShippingApi.onRequestPost({
        request: new Request(`https://universal-mall-shop.pages.dev/api/shipping/order/${firstChildId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ shipment_op_id: 'op_r53_1_child1' }),
        }),
        env: baseEnv,
        params: { id: firstChildId },
      } as any);
      // Carrier not configured -> 202 awaiting waybill (proves auth + child target valid, NOT 404/400!)
      assert.equal(shipPostRes.status, 202);

      const shipGetRes = await orderShippingApi.onRequestGet({
        request: new Request(`https://universal-mall-shop.pages.dev/api/shipping/order/${firstChildId}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env: baseEnv,
        params: { id: firstChildId },
      } as any);
      assert.equal(shipGetRes.status, 200);
      const shipGetData = (await shipGetRes.json()) as any;
      assert.equal(shipGetData.shipment.orderId, firstChildId);
    });

    // -------------------------------------------------------------------------
    // R53.2 [P0-2]: Concurrent Escrow-Release vs Admin-Refund Race (Deterministic Proxy)
    // -------------------------------------------------------------------------
    await step('R53.2 [P0-2]: Concurrent escrow release between refund pre-read and db.batch aborts with 409, zero unrelated escrow drain', async () => {
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 200000, available_balance_core = 0 WHERE id = 'sel_1';
        UPDATE members SET balance = 50000 WHERE id = 'mem_b1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, released_at
        ) VALUES
          ('sord_race_1', 'ORD-RACE-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Item 1', 100000, 'DELIVERED', 'CORE', 'CORE', 'physical', NULL),
          ('sord_race_2', 'ORD-RACE-2', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Item 2', 100000, 'PAID', 'CORE', 'CORE', 'physical', NULL);
      `);

      let intercepted = false;
      const raceDb = new Proxy(db as any, {
        get(target, prop, receiver) {
          if (prop === 'batch') {
            return async (stmts: any[]) => {
              if (!intercepted) {
                intercepted = true;
                // Interleave buyer confirming receipt -> releases Order #1 (pending 200k -> 100k, available 0 -> 98k)
                const rel = await confirmReceivedAndRelease(db as any, 'sord_race_1', 'mem_b1');
                assert.equal(rel.success, true, `Expected interleaved release to succeed, got ${rel.message}`);
              }
              return target.batch(stmts);
            };
          }
          const v = Reflect.get(target, prop, receiver);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });

      const refundRes = await executeAdminOrderRefundAuthoritative(raceDb as any, {
        targetId: 'sord_race_1',
        refundOpId: 'op_race_release_vs_refund_1',
        reason: 'Concurrent release race test',
        actorName: 'Admin',
        actorEmail: 'admin@test.local',
      });

      assert.equal(intercepted, true);
      assert.equal(refundRes.httpStatus, 409, `Expected 409 on release flip race, got ${refundRes.httpStatus}: ${JSON.stringify(refundRes.body)}`);
      assert.equal(refundRes.body.error_code, 'ORDER_RELEASE_STATE_CHANGED_CONCURRENTLY');
      assert.equal(refundRes.body.rollback_confirmed, true);

      // Verify Order #2's 100,000 pending escrow is 100% UNTOUCHED and buyer received 0 credit!
      const selAfter = sqlite.prepare("SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any;
      const buyerAfter = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any;
      const ord1After = sqlite.prepare("SELECT status, released_at FROM seller_orders WHERE id = 'sord_race_1'").get() as any;
      assert.equal(selAfter.pending_balance_core, 100000, 'Order #2 pending escrow must NOT be drained!');
      assert.equal(buyerAfter.balance, 50000, 'Buyer must NOT receive credit when stale batch aborts');
      assert.equal(ord1After.status, 'COMPLETED');
      assert.ok(ord1After.released_at);
    });

    // -------------------------------------------------------------------------
    // R53.3 [P1-2]: 3 Released & Direct-Gateway Affiliate Refund Clawback Paths
    // -------------------------------------------------------------------------
    await step('R53.3 [P1-2]: Released net fee clawback (0 double-fee 409), affiliate physical (0 phantom shipping), MoMo affiliate reserved=0', async () => {
      // (a) Non-affiliate digital order released via confirmReceivedAndRelease -> 5% fee recorded -> seller available = 95,000 -> refund succeeds 200 and leaves available = 0
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 100000, available_balance_core = 0 WHERE id = 'sel_1';
        UPDATE members SET balance = 10000 WHERE id = 'mem_b1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, fee_core, released_at
        ) VALUES (
          'sord_rel_net_1', 'ORD-REL-NET-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Digital Net',
          100000, 'DELIVERED', 'CORE', 'CORE', 'digital', 0, NULL
        );
      `);
      const relNet = await confirmReceivedAndRelease(db as any, 'sord_rel_net_1', 'mem_b1');
      assert.equal(relNet.success, true);
      const selMid = sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any;
      assert.ok(selMid.available_balance_core > 0 && selMid.available_balance_core < 100000, `Expected net released balance < 100k, got ${selMid.available_balance_core}`);

      const refNet = await executeAdminOrderRefundAuthoritative(db as any, {
        targetId: 'sord_rel_net_1',
        refundOpId: 'op_r53_3a_net_fee',
        reason: 'Net released refund test',
        actorName: 'Admin',
        actorEmail: 'admin@test.local',
      });
      assert.equal(refNet.httpStatus, 200, `Expected 200 for net released refund (no double-fee 409), got ${refNet.httpStatus}: ${JSON.stringify(refNet.body)}`);
      const selEndA = sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any;
      assert.equal(selEndA.available_balance_core, 0);

      // (b) Released physical affiliate order via REAL confirmReceivedAndRelease() -> writes ALREADY-NET RELEASE + informational FEE row -> refund MUST NOT double-subtract platformFee!
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 122000, available_balance_core = 0 WHERE id = 'sel_1';
        UPDATE sellers SET pending_balance_core = 0, available_balance_core = 0 WHERE id = 'sel_2';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, supplier_seller_id,
          is_affiliate_order, affiliate_breakdown, selected_variant_json, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, released_at
        ) VALUES (
          'sord_aff_phy_rel', 'ORD-AFF-PHY-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sel_2',
          1, '{"supplierPayout":85000,"resellerPayout":30000,"platformFee":7000,"shippingFee":0}',
          '{"shipping_fee":22000}', 'sp_phy_1', 'Affiliate Phys',
          122000, 'DELIVERED', 'CORE', 'CORE', 'physical', NULL
        );
      `);
      const relAff = await confirmReceivedAndRelease(db as any, 'sord_aff_phy_rel', 'mem_b1');
      assert.equal(relAff.success, true, `Expected real affiliate release to succeed, got ${relAff.message}`);
      const supAfterRel = sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_2'").get() as any;
      const resAfterRel = sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any;
      assert.equal(supAfterRel.available_balance_core, 85000);
      assert.equal(resAfterRel.available_balance_core, 30000);

      const refAffPhy = await executeAdminOrderRefundAuthoritative(db as any, {
        targetId: 'sord_aff_phy_rel',
        refundOpId: 'op_r53_3b_aff_phy',
        reason: 'Affiliate physical refund',
        actorName: 'Admin',
        actorEmail: 'admin@test.local',
      });
      assert.equal(refAffPhy.httpStatus, 200, `Expected 200 (0 phantom +22k & 0 double-subtract platformFee), got ${refAffPhy.httpStatus}: ${JSON.stringify(refAffPhy.body)}`);
      assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_2'").get() as any).available_balance_core, 0, 'Supplier available MUST be clawed back cleanly to 0 (no free platformFee leak!)');
      assert.equal((sqlite.prepare("SELECT available_balance_core FROM sellers WHERE id = 'sel_1'").get() as any).available_balance_core, 0);

      // (c) DIRECT_MOMO affiliate order with affiliate_wholesale_reserved_core = 0 -> supplier balance MUST stay untouched!
      sqlite.exec(`
        UPDATE members SET balance = 150000 WHERE id = 'mem_s1';
        UPDATE sellers SET pending_balance_core = 50000, available_balance_core = 50000 WHERE id = 'sel_2';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, supplier_seller_id,
          is_affiliate_order, affiliate_breakdown, affiliate_wholesale_reserved_core, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type
        ) VALUES (
          'sord_momo_aff_zero', 'ORD-MOMO-AFF-0', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sel_2',
          1, '{"supplierPayout":70000,"resellerPayout":25000,"platformFee":5000}', 0, 'sp_phy_1', 'MoMo Aff Zero',
          100000, 'DELIVERED', 'momo_direct', 'DIRECT_MOMO', 'physical'
        );
      `);
      const refMomoAff = await executeAdminOrderRefundAuthoritative(db as any, {
        targetId: 'sord_momo_aff_zero',
        refundOpId: 'op_r53_3c_momo_aff_0',
        reason: 'MoMo affiliate zero reserved',
        actorName: 'Admin',
        actorEmail: 'admin@test.local',
      });
      assert.equal(refMomoAff.httpStatus, 200, `Expected 200 for MoMo affiliate with reserved=0, got ${refMomoAff.httpStatus}: ${JSON.stringify(refMomoAff.body)}`);
      const supAfterMomo = sqlite.prepare("SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = 'sel_2'").get() as any;
      const ownerAfterMomo = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_s1'").get() as any;
      assert.equal(supAfterMomo.pending_balance_core, 50000, 'Supplier pending balance must remain untouched');
      assert.equal(supAfterMomo.available_balance_core, 50000, 'Supplier available balance must remain untouched');
      assert.equal(ownerAfterMomo.balance, 50000, 'Reseller owner wallet must back full 100,000 refund');
    });

    // -------------------------------------------------------------------------
    // R53.4 [P1-3][P1-4]: Shipping Fee Tampering Blocked Across All 4 Checkout Endpoints + Client foldVi() Parity
    // -------------------------------------------------------------------------
    await step('R53.4 [P1-3][P1-4]: VTP Ca Mau shipping_fee=20000 rejected 400 on all 4 endpoints, carrier normalized, client/server foldVi parity', async () => {
      // Client/server fee parity on unaccented AND punctuated addresses
      for (const [carrier, addr, expected] of [
        ['GHTK', '88 Cau Giay, Ha Noi', 22000],
        ['GHTK', '88 Le Loi, District 1, Ho Chi Minh', 22000],
        ['GHTK', '88 Le Loi, District 1, HCMC', 22000],
        ['GHTK', '88 L\u00ea L\u1ee3i, Q.1, TP. HCM', 22000],
        ['GHTK', '88 Le Loi, TP-HCM', 22000],
        ['GHTK', '123 Tran Hung Dao, Ca Mau', 32000],
        ['GHTK', '123 Tran Hung Dao, Ha-Giang', 32000],
        ['GHTK', '123 Tran Hung Dao, TP. \u0110i\u1ec7n-Bi\u00ean', 32000],
        ['VTP', '123 Le Loi, TP Ca Mau', 38000],
        ['VTP', '123 Le Loi, C\u00e0-Mau', 38000],
      ] as const) {
        assert.equal(shippingService.calculateFee(carrier, addr), expected, `Client calculateFee(${carrier}, ${addr})`);
        assert.equal(computeAuthoritativeStandardShippingFee(carrier, addr), expected, `Backend standardFee(${carrier}, ${addr})`);
      }

      // Tampering VTP Ca Mau (38k) with 20k rejected by resolveServerEnforcedShippingFee
      const tamperCheck = resolveServerEnforcedShippingFee({
        carrier: 'VTP',
        address: '123 Le Loi, TP Ca Mau',
        rawClientFee: 20000,
      });
      assert.equal(tamperCheck.ok, false);
      if (!tamperCheck.ok) assert.equal(tamperCheck.errorCode, 'INVALID_SHIPPING_FEE');

      // Overcharged client fee on unaccented Ha Noi capped cleanly to standardFee 22,000
      const capCheck = resolveServerEnforcedShippingFee({
        carrier: 'GHTK',
        address: '88 Cau Giay, Ha Noi',
        rawClientFee: 27000,
      });
      assert.equal(capCheck.ok, true);
      if (capCheck.ok) assert.equal(capCheck.fee, 22000);

      // All 4 endpoints reject VTP Ca Mau shipping_fee: 20000 -> 400 INVALID_SHIPPING_FEE
      const multiTamper = await sellerMultiApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            items: [{ product_id: 'sp_phy_1', quantity: 1 }],
            shipping_name: 'Buyer One',
            shipping_phone: '0901234567',
            shipping_address: '123 Le Loi, TP Ca Mau',
            shipping_carrier: 'VTP',
            shipping_fee: 20000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(multiTamper.status, 400);

      const singleTamper = await sellerSingleApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            product_id: 'sp_phy_1',
            shipping_name: 'Buyer One',
            shipping_phone: '0901234567',
            shipping_address: '123 Le Loi, TP Ca Mau',
            shipping_carrier: 'VTP',
            shipping_fee: 20000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(singleTamper.status, 400);

      const createTamper = await ordersCreateApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            productId: 'prod_plat_phy',
            quantity: 1,
            shippingName: 'Buyer One',
            shippingPhone: '0901234567',
            shippingAddress: '123 Le Loi, TP Ca Mau',
            carrier: 'VTP',
            shippingFee: 20000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(createTamper.status, 400);

      const qrTamper = await ordersCreateQrApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/orders/create-qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            productId: 'prod_plat_phy',
            quantity: 1,
            shippingName: 'Buyer One',
            shippingPhone: '0901234567',
            shippingAddress: '123 Le Loi, TP Ca Mau',
            carrier: 'VTP',
            shippingFee: 20000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(qrTamper.status, 400);

      // Unnormalized carrier string persisted as normalized 'GHTK' on orders/create-qr
      const qrCustomCarrier = await ordersCreateQrApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/orders/create-qr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            productId: 'prod_plat_phy',
            quantity: 1,
            shippingName: 'Buyer One',
            shippingPhone: '0901234567',
            shippingAddress: '88 Cau Giay, Ha Noi',
            carrier: 'ARBITRARY_ATTACKER_CARRIER',
            shippingFee: 22000,
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(qrCustomCarrier.status, 200);
      const qrCustomData = (await qrCustomCarrier.json()) as any;
      const qrOrderId = String(qrCustomData.order?.id || qrCustomData.orderId || qrCustomData.order_id || '');
      assert.ok(qrOrderId, `Expected order id from create-qr, got ${JSON.stringify(qrCustomData)}`);
      const savedOrd = sqlite.prepare('SELECT shipping_carrier FROM orders WHERE id = ?').get(qrOrderId) as any;
      assert.equal(savedOrd.shipping_carrier, 'GHTK');
    });

    // -------------------------------------------------------------------------
    // R53.5 [P1-5][P1-6]: Webhook CANCELLED Clears Tracking & Lease -> Auto + Manual Reship Succeed; Lease CAS Prevents Dupes
    // -------------------------------------------------------------------------
    await step('R53.5 [P1-5][P1-6]: CANCELLED webhook clears tracking_code + lease; both auto POST & manual Admin PATCH reship succeed; CAS blocks concurrent dupes', async () => {
      await saveShippingCarrierConfig(baseEnv, {
        mode: 'sandbox',
        defaultCarrier: 'GHTK',
        ghtkToken: 'synthetic_ghtk_tok_r53_5',
        webhookSecret: TEST_WEBHOOK_SECRET,
      });

      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code
        ) VALUES (
          'sord_reship_1', 'ORD-RESHIP-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Reship Gear',
          142000, 'SHIPPING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', 'GHTK-CANCEL-OLD-1'
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
          package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES (
          'ship_old_1', 'sord_reship_1', 'GHTK', 'GHTK-CANCEL-OLD-1', 'Buyer One', '0901234567', '88 Cau Giay, Ha Noi',
          500, 22000, 'IN_TRANSIT', '[]', '2026-12-07T01:00:00.000Z', '2026-12-07T01:00:00.000Z'
        );
        INSERT INTO system_settings (key, value, updated_at) VALUES (
          'wcg_ship_create_op_v1:sord_reship_1',
          '{"v":1,"order_id":"sord_reship_1","last_op_id":"op_old_1","state":"CONFIRMED","carrier":"GHTK","tracking_code":"GHTK-CANCEL-OLD-1","updated_at":"2026-12-07T01:00:00.000Z"}',
          '2026-12-07T01:00:00.000Z'
        );
      `);

      // Deliver GHTK CANCELLED (-1) webhook
      const cancelWhRes = await shippingWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            label_id: 'GHTK-CANCEL-OLD-1',
            partner_id: 'ORD-RESHIP-1',
            status_id: -1,
            reason: 'Cancelled by courier',
            action_time: '2026-12-07T02:00:00.000Z',
          }),
        }),
        env: baseEnv,
        params: { carrier: 'ghtk' },
      } as any);
      assert.equal(cancelWhRes.status, 200);

      // tracking_code MUST be cleared AND op lease deleted!
      const soAfterCancel = sqlite.prepare("SELECT status, tracking_code FROM seller_orders WHERE id = 'sord_reship_1'").get() as any;
      const opAfterCancel = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_ship_create_op_v1:sord_reship_1'").get() as any;
      assert.equal(soAfterCancel.status, 'PROCESSING');
      assert.equal(soAfterCancel.tracking_code, null);
      assert.equal(opAfterCancel, undefined);

      // [R2-P1-3] Right after CANCELLED detach, GET /api/shipping/order/:id MUST report hasConfirmedWaybill=false, trackingCode=null, currentStatus='CANCELLED'
      const getDetachedCancel = await orderShippingApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/order/sord_reship_1', {
          method: 'GET',
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env: baseEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(getDetachedCancel.status, 200);
      const detachedCancelJson = (await getDetachedCancel.json()) as any;
      assert.equal(detachedCancelJson.shipment.hasConfirmedWaybill, false, 'Detached CANCELLED waybill must NOT be reported as CONFIRMED!');
      assert.equal(detachedCancelJson.shipment.trackingCode, null);
      assert.equal(detachedCancelJson.shipment.currentStatus, 'CANCELLED');

      // [R2-P2-3] Stale DELIVERED webhook on an already-CANCELLED detached waybill MUST NOT mark unreshipped order as DELIVERED!
      const staleDeliveredOnCancelled = await shippingWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            label_id: 'GHTK-CANCEL-OLD-1',
            partner_id: 'ORD-RESHIP-1',
            status_id: 5,
            reason: 'Out-of-order delivered event for cancelled waybill',
            action_time: '2026-12-07T02:05:00.000Z',
          }),
        }),
        env: baseEnv,
        params: { carrier: 'ghtk' },
      } as any);
      assert.equal(staleDeliveredOnCancelled.status, 200);
      const staleDelJson = (await staleDeliveredOnCancelled.json()) as any;
      assert.equal(staleDelJson.downgrade_prevented, true, 'Stale DELIVERED on CANCELLED waybill must be treated as terminal downgrade_prevented!');
      const soAfterStaleDel = sqlite.prepare("SELECT status, tracking_code FROM seller_orders WHERE id = 'sord_reship_1'").get() as any;
      assert.equal(soAfterStaleDel.status, 'PROCESSING', 'Unreshipped order must NOT become DELIVERED from stale cancelled-waybill webhook!');

      // [R2-P2-3] Manual PATCH /api/shipping/:id trying to advance CANCELLED -> DELIVERED MUST be blocked 409
      const patchCancelToDelivered = await shippingByIdApi.onRequestPatch({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/GHTK-CANCEL-OLD-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'DELIVERED', title: 'Illegal revive' }),
        }),
        env: baseEnv,
        params: { id: 'GHTK-CANCEL-OLD-1' },
      } as any);
      assert.equal(patchCancelToDelivered.status, 409, 'PATCH /api/shipping/:id must block reviving CANCELLED waybill!');

      // [R2-P1-2] Delayed CANCELLED webhook from old waybill MUST NOT delete an IN_FLIGHT replacement lease (tracking_code: null)!
      sqlite.exec(`
        INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (
          'wcg_ship_create_op_v1:sord_reship_1',
          '{"v":1,"order_id":"sord_reship_1","last_op_id":"op_inflight_rep","state":"IN_FLIGHT","carrier":"GHN","tracking_code":null,"lease_expires_at":"2099-01-01T00:00:00.000Z","updated_at":"2026-12-07T02:10:00.000Z"}',
          '2026-12-07T02:10:00.000Z'
        );
      `);
      const cancelWhileInFlight = await shippingWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            label_id: 'GHTK-CANCEL-OLD-1',
            partner_id: 'ORD-RESHIP-1',
            status_id: -1,
            reason: 'Delayed retry cancel during IN_FLIGHT replacement',
            action_time: '2026-12-07T02:11:00.000Z',
          }),
        }),
        env: baseEnv,
        params: { carrier: 'ghtk' },
      } as any);
      assert.equal(cancelWhileInFlight.status, 200);
      const inFlightAfterOldCancel = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_ship_create_op_v1:sord_reship_1'").get() as any;
      assert.ok(inFlightAfterOldCancel?.value?.includes('"IN_FLIGHT"'), 'Delayed old CANCELLED webhook MUST NOT delete active IN_FLIGHT replacement lease!');
      sqlite.exec("DELETE FROM system_settings WHERE key = 'wcg_ship_create_op_v1:sord_reship_1'");

      // (a) Admin manual PATCH reship (CANCELLED -> SHIPPING with NEW tracking code GHN-RESHIP-NEW-2) MUST succeed 200 (not 409!)
      const manualReshipRes = await adminShippingApi.onRequestPatch({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_reship_1/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            carrier: 'GHN',
            trackingCode: 'GHN-RESHIP-NEW-2',
            status: 'SHIPPING',
            shippingOpId: 'op_admin_reship_2',
          }),
        }),
        env: baseEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(manualReshipRes.status, 200, `Expected manual reship after CANCELLED to succeed 200, got ${manualReshipRes.status}: ${await manualReshipRes.clone().text()}`);
      const shipCount = sqlite.prepare("SELECT COUNT(*) as c FROM shipping_orders WHERE order_id = 'sord_reship_1'").get() as any;
      assert.equal(shipCount.c, 2, 'Old CANCELLED audit row preserved + new replacement row inserted');
      const newReshipRow = sqlite.prepare("SELECT current_status FROM shipping_orders WHERE tracking_code = 'GHN-RESHIP-NEW-2'").get() as any;
      assert.equal(newReshipRow.current_status, 'IN_TRANSIT', 'Replacement waybill row MUST be inserted with IN_TRANSIT (not CANCELLED!)');

      // Delayed CANCELLED webhook for OLD superseded waybill GHTK-CANCEL-OLD-1 MUST NOT clobber active GHN-RESHIP-NEW-2 or delete its lease!
      const lateOldCancelWh = await shippingWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            label_id: 'GHTK-CANCEL-OLD-1',
            partner_id: 'ORD-RESHIP-1',
            status_id: -1,
            reason: 'Late duplicate cancel event for old waybill',
            action_time: '2026-12-07T02:30:00.000Z',
          }),
        }),
        env: baseEnv,
        params: { carrier: 'ghtk' },
      } as any);
      assert.equal(lateOldCancelWh.status, 200);
      const soAfterLateOldWh = sqlite.prepare("SELECT status, tracking_code FROM seller_orders WHERE id = 'sord_reship_1'").get() as any;
      const opAfterLateOldWh = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_ship_create_op_v1:sord_reship_1'").get() as any;
      assert.equal(soAfterLateOldWh.status, 'SHIPPING', 'Late webhook from old waybill must NOT clobber active replacement order status!');
      assert.equal(soAfterLateOldWh.tracking_code, 'GHN-RESHIP-NEW-2');
      assert.ok(opAfterLateOldWh?.value?.includes('GHN-RESHIP-NEW-2'), 'Late webhook from old waybill must NOT delete active replacement lease!');

      // [R2-P1-3] Immediately after lateOldCancelWh bumped old CANCELLED row's updated_at, GET /api/shipping/:id MUST still return active GHN-RESHIP-NEW-2!
      const getAfterLateBump = await shippingByIdApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/sord_reship_1', {
          method: 'GET',
          headers: { Authorization: `Bearer ${adminJwt}` },
        }),
        env: baseEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(getAfterLateBump.status, 200);
      const getAfterLateBumpJson = (await getAfterLateBump.json()) as any;
      assert.equal(getAfterLateBumpJson.data.tracking_code, 'GHN-RESHIP-NEW-2', 'GET /api/shipping/:id MUST prefer active non-CANCELLED row even if late webhook bumped old CANCELLED row updated_at!');

      // (b) Auto POST /api/shipping/order/:id replacement + CAS race guard after cancel
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code, selected_variant_json
        ) VALUES (
          'sord_cas_1', 'ORD-CAS-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'CAS Item',
          142000, 'PROCESSING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', NULL,
          '{"recipient_name":"Buyer One","recipient_phone":"0901234567","shipping_fee":22000}'
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
          package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES (
          'ship_cas_old', 'sord_cas_1', 'GHTK', 'GHTK-CAS-OLD', 'Buyer One', '0901234567', '88 Cau Giay, Ha Noi',
          500, 22000, 'CANCELLED', '[]', '2026-12-07T01:00:00.000Z', '2026-12-07T01:00:00.000Z'
        );
        INSERT INTO system_settings (key, value, updated_at) VALUES (
          'wcg_ship_create_op_v1:sord_cas_1',
          '{"v":1,"order_id":"sord_cas_1","last_op_id":"op_cas_old","state":"CONFIRMED","carrier":"GHTK","tracking_code":"GHTK-CAS-OLD","updated_at":"2026-12-07T01:00:00.000Z"}',
          '2026-12-07T01:00:00.000Z'
        );
      `);

      let carrierCalls = 0;
      (globalThis as any).fetch = async () => {
        carrierCalls += 1;
        return new Response(
          JSON.stringify({ success: true, order: { label: `GHTK-CAS-NEW-${carrierCalls}`, fee: 22000 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      // Simulate R1 finishing right before R2 runs its CAS lease UPDATE
      let r1Triggered = false;
      const casRaceEnv = {
        ...baseEnv,
        DB: new Proxy(db as any, {
          get(target, prop, receiver) {
            if (prop === 'prepare') {
              return (sql: string) => {
                const ps = target.prepare(sql);
                if (!r1Triggered && sql.includes('UPDATE system_settings') && sql.includes("json_extract(value, '$.updated_at')")) {
                  const origBind = ps.bind.bind(ps);
                  ps.bind = (...args: any[]) => {
                    const bound = origBind(...args);
                    const origRun = bound.run.bind(bound);
                    bound.run = async () => {
                      if (!r1Triggered) {
                        r1Triggered = true;
                        const r1Res = await orderShippingApi.onRequestPost({
                          request: new Request('https://universal-mall-shop.pages.dev/api/shipping/order/sord_cas_1', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
                            body: JSON.stringify({ shipment_op_id: 'op_cas_r1' }),
                          }),
                          env: baseEnv,
                          params: { id: 'sord_cas_1' },
                        } as any);
                        assert.equal(r1Res.status, 201, `Expected R1 new waybill 201, got ${r1Res.status}: ${await r1Res.clone().text()}`);
                      }
                      return origRun();
                    };
                    return bound;
                  };
                }
                return ps;
              };
            }
            const v = Reflect.get(target, prop, receiver);
            return typeof v === 'function' ? v.bind(target) : v;
          },
        }),
      };

      const r2Res = await orderShippingApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/order/sord_cas_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ shipment_op_id: 'op_cas_r2' }),
        }),
        env: casRaceEnv,
        params: { id: 'sord_cas_1' },
      } as any);
      assert.equal(r2Res.status, 200);
      const r2Data = (await r2Res.json()) as any;
      assert.equal(r2Data.already_exists, true);
      assert.equal(r2Data.shipment.trackingCode, 'GHTK-CAS-NEW-1');
      assert.equal(carrierCalls, 1, `CAS lease guard MUST prevent duplicate carrier call, got ${carrierCalls}`);
      globalThis.fetch = origFetch;
    });

    // -------------------------------------------------------------------------
    // R53.6 [P1-7][P1-8][P2-2][P2-3][P2-4]: Webhook Allowlist, PATCH Scope/Guards, VIEW_ORDERS, CARRIER_API_MANAGE, 409 Non-DELIVERED Conflict
    // -------------------------------------------------------------------------
    await step('R53.6 [P1-7][P1-8][P2-2][P2-3][P2-4]: Webhook protects disputes/unpaid, PATCH scope enforced, VIEW_ORDERS blocked, CARRIER_API_MANAGE separated, 409 non-DELIVERED', async () => {
      // [P1-7] Webhook must NOT overwrite REPORTED, DISPUTED, PENDING_PAYMENT, or EXPIRED
      for (const [idx, st] of ['REPORTED', 'DISPUTED', 'PENDING_PAYMENT', 'EXPIRED'].entries()) {
        const oid = `sord_wh_guard_${idx}`;
        const trk = `GHTK-GUARD-${idx}`;
        sqlite.exec(`
          INSERT INTO seller_orders (
            id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
            price_core, status, payment_method, payment_channel, product_type, tracking_code
          ) VALUES (
            '${oid}', 'ORD-GUARD-${idx}', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Guarded',
            50000, '${st}', 'CORE', 'CORE', 'physical', '${trk}'
          );
          INSERT INTO shipping_orders (
            id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
            package_weight_grams, shipping_fee, current_status, timeline_json
          ) VALUES (
            'ship_guard_${idx}', '${oid}', 'GHTK', '${trk}', 'Buyer One', '0901234567', 'Ha Noi',
            500, 22000, 'CREATED', '[]'
          );
        `);
        const wh = await shippingWebhookApi.onRequestPost({
          request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
            body: JSON.stringify({
              label_id: trk,
              partner_id: `ORD-GUARD-${idx}`,
              status_id: 5, // DELIVERED
              action_time: '2026-12-07T03:00:00.000Z',
            }),
          }),
          env: baseEnv,
          params: { carrier: 'ghtk' },
        } as any);
        assert.equal(wh.status, 200);
        const after = sqlite.prepare('SELECT status FROM seller_orders WHERE id = ?').get(oid) as any;
        assert.equal(after.status, st, `Webhook must NOT overwrite seller_orders.status=${st}, got ${after.status}`);
      }

      // [P1-8] PATCH /api/shipping/:id rejects MISSIONS_FULL-only API key (403) and blocks downgrade (409)
      const missionsOnlyKey = 'wcg_sample_missions_only_key_3b6b28c_test';
      sqlite.prepare(`
        INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active)
        VALUES ('key_missions_only', 'Missions Bot', ?, 'wcg_samp', 'MISSIONS_FULL', 1)
      `).run(sha256Hex(missionsOnlyKey));

      const patchUnauth = await shippingByIdApi.onRequestPatch({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/GHTK-GUARD-0', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'DELIVERED' }),
        }),
        env: baseEnv,
        params: { id: 'GHTK-GUARD-0' },
      } as any);
      assert.equal(patchUnauth.status, 401);

      const patchForbidden = await shippingByIdApi.onRequestPatch({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/GHTK-GUARD-0', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': missionsOnlyKey },
          body: JSON.stringify({ status: 'DELIVERED' }),
        }),
        env: baseEnv,
        params: { id: 'GHTK-GUARD-0' },
      } as any);
      assert.equal(patchForbidden.status, 403);

      // PATCH /api/shipping/:id DELIVERED must NOT promote unpaid PENDING_PAYMENT platform order to revenue!
      sqlite.exec(`
        INSERT INTO orders (
          id, order_code, member_id, customer_name, customer_phone, customer_email, product_id, product_title,
          quantity, unit_price, subtotal_amount, shipping_fee, total_amount, status, payment_status, product_type, tracking_code
        ) VALUES (
          'ord_plat_unpaid_1', 'ORD-PLAT-UNPAID-1', 'mem_b1', 'Buyer One', '0901234567', 'b1@test.local', 'prod_plat_phy', 'Mouse',
          1, 150000, 150000, 22000, 172000, 'PENDING_PAYMENT', 'PENDING_PAYMENT', 'physical', 'TRK-PLAT-UNPAID-1'
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
          package_weight_grams, shipping_fee, current_status, timeline_json
        ) VALUES (
          'ship_plat_unpaid_1', 'ord_plat_unpaid_1', 'GHTK', 'TRK-PLAT-UNPAID-1', 'Buyer One', '0901234567', 'Ha Noi',
          500, 22000, 'CREATED', '[]'
        );
      `);
      const patchUnpaidPlat = await shippingByIdApi.onRequestPatch({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/TRK-PLAT-UNPAID-1', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'DELIVERED' }),
        }),
        env: baseEnv,
        params: { id: 'TRK-PLAT-UNPAID-1' },
      } as any);
      assert.equal(patchUnpaidPlat.status, 200);
      const unpaidPlatAfter = sqlite.prepare("SELECT status, payment_status FROM orders WHERE id = 'ord_plat_unpaid_1'").get() as any;
      assert.equal(unpaidPlatAfter.status, 'PENDING_PAYMENT', 'PATCH DELIVERED must NEVER promote unpaid PENDING_PAYMENT order to revenue!');

      const patchDowngrade = await shippingByIdApi.onRequestPatch({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/GHTK-GUARD-0', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'CREATED' }),
        }),
        env: baseEnv,
        params: { id: 'GHTK-GUARD-0' },
      } as any);
      assert.equal(patchDowngrade.status, 409);

      // [P2-2] VIEW_ORDERS seller subaccount allowed on GET, blocked on POST /api/shipping/order/:id (403)
      const viewGet = await orderShippingApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/order/sord_reship_1', {
          method: 'GET',
          headers: { Authorization: `Bearer ${staffViewJwt}` },
        }),
        env: baseEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(viewGet.status, 200);

      const viewPost = await orderShippingApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/order/sord_reship_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffViewJwt}` },
          body: JSON.stringify({ shipment_op_id: 'op_staff_view_denied' }),
        }),
        env: baseEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(viewPost.status, 403);

      // [P2-3] Regular ADMIN JWT blocked from PUT /api/admin/shipping/config (403), SUPER_ADMIN allowed (200)
      assert.equal(hasScope('SHIPPING_FULL', 'CARRIER_API_MANAGE'), false);
      assert.equal(hasScope('CARRIER_API_MANAGE', 'SHIPPING_FULL'), true);

      const admPutCfg = await adminShippingConfigApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/shipping/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ mode: 'sandbox', defaultCarrier: 'GHN' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(admPutCfg.status, 403);

      const superPutCfg = await adminShippingConfigApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/shipping/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superAdminJwt}` },
          body: JSON.stringify({ mode: 'sandbox', defaultCarrier: 'GHTK' }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(superPutCfg.status, 200);

      // [P2-4] Concurrent non-DELIVERED webhook mutation returns 409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK (NOT 500 malformed JSON)
      let mutatedBeforeBatch = false;
      const conflictEnv = {
        ...baseEnv,
        DB: new Proxy(db as any, {
          get(target, prop, receiver) {
            if (prop === 'batch') {
              return async (stmts: any[]) => {
                if (!mutatedBeforeBatch) {
                  mutatedBeforeBatch = true;
                  sqlite.exec(
                    "UPDATE shipping_orders SET current_status = 'OUT_FOR_DELIVERY', updated_at = '2026-12-07T09:59:59.000Z' WHERE order_id = 'sord_reship_1' AND tracking_code = 'GHN-RESHIP-NEW-2'"
                  );
                }
                return target.batch(stmts);
              };
            }
            const v = Reflect.get(target, prop, receiver);
            return typeof v === 'function' ? v.bind(target) : v;
          },
        }),
      };
      const conflictRes = await adminShippingApi.onRequestPatch({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_reship_1/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            carrier: 'GHN',
            trackingCode: 'GHN-RESHIP-NEW-2',
            status: 'SHIPPING',
            shippingNote: 'Concurrent edit note',
            shippingOpId: 'op_admin_conflict_non_delivered',
          }),
        }),
        env: conflictEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(mutatedBeforeBatch, true, 'Conflict test MUST actually reach db.batch() and execute concurrent mutation!');
      assert.equal(conflictRes.status, 409, `Expected 409 on non-DELIVERED concurrent webhook conflict, got ${conflictRes.status}`);
      const conflictData = (await conflictRes.json()) as any;
      assert.equal(conflictData.error_code, 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK');
      assert.equal(conflictData.rollback_confirmed, true);
      assert.ok(!JSON.stringify(conflictData).includes('malformed JSON'));
    });

    // -------------------------------------------------------------------------
    // R53.7 [P1-1][P3-2][P3-3]: DISPUTED/RETURNED Normalization, Net Snapshot Amount, Latest Shipment Lookup
    // -------------------------------------------------------------------------
    await step('R53.7 [P1-1][P3-2][P3-3]: DISPUTED/RETURNED normalize with paymentStatus=PAID, net snapshot amount, latest shipping_orders row', async () => {
      const dispNorm = normalizeSellerOrderStates({ status: 'DISPUTED', product_type: 'physical' });
      assert.equal(dispNorm.status, 'DISPUTED');
      assert.equal(dispNorm.paymentStatus, 'PAID');

      const repNorm = normalizeSellerOrderStates({ status: 'REPORTED', product_type: 'physical' });
      assert.equal(repNorm.status, 'DISPUTED');
      assert.equal(repNorm.paymentStatus, 'PAID');

      const retNorm = normalizePlatformOrderStates({ status: 'RETURNED', payment_status: 'PAID', product_type: 'physical' });
      assert.equal(retNorm.status, 'RETURNED');
      assert.equal(retNorm.paymentStatus, 'PAID');

      // [P3-2] loadOrderSnapshotForAdmin returns net buyer-paid amount (price_core - platform_discount_core)
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, platform_discount_core, status, payment_method, payment_channel, product_type
        ) VALUES (
          'sord_net_snap_1', 'ORD-NET-SNAP-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Subsidy Item',
          120000, 20000, 'PAID', 'CORE', 'CORE', 'physical'
        );
      `);
      const snap = await loadOrderSnapshotForAdmin(db as any, 'sord_net_snap_1');
      assert.ok(snap);
      assert.equal(snap.normalized.amount, 100000);
      assert.equal(snap.normalized.pricePaid, 100000);

      // [P3-3] GET /api/shipping/:id by order_id returns latest updated_at row (GHN-RESHIP-NEW-2, NOT old CANCELLED GHTK-CANCEL-OLD-1)
      const latestGet = await shippingByIdApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/shipping/sord_reship_1', {
          method: 'GET',
          headers: { Authorization: `Bearer ${adminJwt}` },
        }),
        env: baseEnv,
        params: { id: 'sord_reship_1' },
      } as any);
      assert.equal(latestGet.status, 200);
      const latestData = (await latestGet.json()) as any;
      assert.equal(latestData.data.tracking_code, 'GHN-RESHIP-NEW-2');
    });

    // -------------------------------------------------------------------------
    // R53.8 [Round 2 Hardening]: DIRECT_MOMO Escrow Isolation, Concurrent Admin Reship CAS, CarrierOverride Auto-Heal, Platform DISPUTED Refund
    // -------------------------------------------------------------------------
    await step('R53.8 [Round 2]: DIRECT_MOMO 0 Core minting on confirm & cron, concurrent Admin reship 409, carrierOverride webhook heal, Platform DISPUTED refund', async () => {
      // (a) [R2-P0] DIRECT_MOMO confirmReceivedAndRelease & releaseDueSellerOrders MUST mint 0 Core to sellers.available_balance_core
      sqlite.exec(`
        INSERT INTO members (id, username, full_name, display_name, email, password_hash, phone, role, status, balance, total_spent, session_token)
        VALUES ('mem_momo_owner', 'momo_owner', 'MoMo Owner', 'MoMo Owner', 'momo@test.local', 'h', '0987777777', 'MEMBER', 'ACTIVE', 0, 0, 'sess_momo');
        INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core)
        VALUES ('sel_momo_iso', 'mem_momo_owner', 'MoMo Iso Shop', 'momo-iso-shop', 'ACTIVE', 100, 0, 0, 0);
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, hold_until
        ) VALUES
          ('sord_momo_iso_1', 'ORD-MOMO-ISO-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_momo_iso', 'sp_phy_1', 'MoMo Item 1', 150000, 'PAID', 'MOMO_DIRECT', 'DIRECT_MOMO', 'digital', '2026-01-01T00:00:00.000Z'),
          ('sord_momo_iso_2', 'ORD-MOMO-ISO-2', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_momo_iso', 'sp_phy_1', 'MoMo Item 2', 200000, 'PAID', 'MOMO_DIRECT', 'DIRECT_MOMO', 'digital', '2026-01-01T00:00:00.000Z');
      `);
      const momoConfirmRes = await confirmReceivedAndRelease(db as any, 'sord_momo_iso_1', 'mem_b1', 'buyer');
      assert.equal(momoConfirmRes.success, true, `DIRECT_MOMO confirm failed: ${momoConfirmRes.message}`);
      assert.equal(momoConfirmRes.releasedAmount, 0, 'DIRECT_MOMO non-affiliate confirm MUST release 0 Core!');
      const selAfterConfirm = sqlite.prepare("SELECT available_balance_core, pending_balance_core FROM sellers WHERE id = 'sel_momo_iso'").get() as any;
      assert.equal(selAfterConfirm.available_balance_core, 0, 'DIRECT_MOMO confirm MUST NOT mint Core into available_balance_core!');

      await releaseDueSellerOrders(db as any, 'test_cron');
      const selAfterCron = sqlite.prepare("SELECT available_balance_core, pending_balance_core FROM sellers WHERE id = 'sel_momo_iso'").get() as any;
      const momo2Row = sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'sord_momo_iso_2'").get() as any;
      assert.equal(momo2Row.status, 'COMPLETED');
      assert.equal(selAfterCron.available_balance_core, 0, 'DIRECT_MOMO cron release MUST NOT mint Core into available_balance_core!');

      // (b) [R2-P2-1] Concurrent Admin manual PATCH reship race MUST abort loser with 409 (0 duplicate active shipping_orders rows!)
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code
        ) VALUES (
          'sord_race_reship', 'ORD-RACE-RESHIP', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Race Reship Item',
          142000, 'PROCESSING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', NULL
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
          package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES (
          'ship_race_old', 'sord_race_reship', 'GHTK', 'GHTK-RACE-OLD', 'Buyer One', '0901234567', '88 Cau Giay, Ha Noi',
          500, 22000, 'CANCELLED', '[]', '2026-12-07T01:00:00.000Z', '2026-12-07T01:00:00.000Z'
        );
      `);
      let racerWonBeforeBatch = false;
      const raceReshipEnv = {
        ...baseEnv,
        DB: new Proxy(db as any, {
          get(target, prop, receiver) {
            if (prop === 'batch') {
              return async (stmts: any[]) => {
                if (!racerWonBeforeBatch) {
                  racerWonBeforeBatch = true;
                  sqlite.exec(`
                    INSERT INTO shipping_orders (
                      id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
                      package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
                    ) VALUES (
                      'ship_race_winner', 'sord_race_reship', 'GHN', 'GHN-RACE-WINNER', 'Buyer One', '0901234567', '88 Cau Giay, Ha Noi',
                      500, 22000, 'IN_TRANSIT', '[]', '2026-12-07T03:00:00.000Z', '2026-12-07T03:00:00.000Z'
                    );
                    UPDATE seller_orders SET tracking_code = 'GHN-RACE-WINNER', status = 'SHIPPING' WHERE id = 'sord_race_reship';
                  `);
                }
                return target.batch(stmts);
              };
            }
            const v = Reflect.get(target, prop, receiver);
            return typeof v === 'function' ? v.bind(target) : v;
          },
        }),
      };
      const losingReshipRes = await adminShippingApi.onRequestPatch({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_race_reship/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            carrier: 'VTP',
            trackingCode: 'VTP-RACE-LOSER',
            status: 'SHIPPING',
            shippingOpId: 'op_race_reship_loser',
          }),
        }),
        env: raceReshipEnv,
        params: { id: 'sord_race_reship' },
      } as any);
      assert.equal(racerWonBeforeBatch, true);
      assert.equal(losingReshipRes.status, 409, `Concurrent reship loser MUST return 409, got ${losingReshipRes.status}`);
      const activeRaceRows = sqlite.prepare("SELECT COUNT(*) as c FROM shipping_orders WHERE order_id = 'sord_race_reship' AND current_status != 'CANCELLED'").get() as any;
      const raceOrd = sqlite.prepare("SELECT tracking_code FROM seller_orders WHERE id = 'sord_race_reship'").get() as any;
      assert.equal(activeRaceRows.c, 1, 'MUST NOT insert duplicate active shipping_orders row on concurrent reship!');
      assert.equal(raceOrd.tracking_code, 'GHN-RACE-WINNER', 'Winner tracking_code must NOT be silently overwritten!');

      // (c) [R2-P2-2] Webhook timeout auto-heal with carrierOverride (order has GHTK, op lease has carrier=GHN -> GHN webhook heals!)
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code
        ) VALUES (
          'sord_heal_ov', 'ORD-HEAL-OV', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Override Heal Item',
          142000, 'PROCESSING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', NULL
        );
        INSERT INTO system_settings (key, value, updated_at) VALUES (
          'wcg_ship_create_op_v1:sord_heal_ov',
          '{"v":1,"order_id":"sord_heal_ov","last_op_id":"op_heal_ov","state":"TIMEOUT_UNVERIFIED","carrier":"GHN","tracking_code":null,"updated_at":"2026-12-07T04:00:00.000Z"}',
          '2026-12-07T04:00:00.000Z'
        );
      `);
      const healOvWh = await shippingWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': TEST_WEBHOOK_SECRET },
          body: JSON.stringify({
            OrderCode: 'GHN-HEALED-OV-1',
            ClientOrderCode: 'ORD-HEAL-OV',
            Status: 'picking',
            Description: 'GHN picked up after override timeout',
            Time: '2026-12-07T04:05:00.000Z',
          }),
        }),
        env: baseEnv,
        params: { carrier: 'ghn' },
      } as any);
      assert.equal(healOvWh.status, 200);
      const healOvJson = (await healOvWh.json()) as any;
      assert.equal(healOvJson.matched, true, 'GHN webhook must auto-heal carrierOverride timeout order!');
      assert.equal(healOvJson.autoHealedFromTimeout, true);
      const healedOrd = sqlite.prepare("SELECT shipping_carrier, tracking_code FROM seller_orders WHERE id = 'sord_heal_ov'").get() as any;
      assert.equal(healedOrd.shipping_carrier, 'GHN', 'Auto-healed order must update shipping_carrier to overridden GHN!');
      assert.equal(healedOrd.tracking_code, 'GHN-HEALED-OV-1');

      // (d) [R2-P3-1] Platform orders DISPUTED fallback with empty payment_status is refundable 200
      sqlite.exec(`
        INSERT INTO orders (
          id, order_code, member_id, customer_name, customer_email, customer_phone, product_id, product_title,
          quantity, unit_price, subtotal_amount, total_amount, price_paid, status, payment_status, product_type
        ) VALUES (
          'ord_plat_disp_1', 'ORD-PLAT-DISP-1', 'mem_b1', 'Buyer One', 'b1@test.local', '0901234567', 'prod_plat_phy', 'Platform Disputed Item',
          1, 50000, 50000, 50000, 50000, 'DISPUTED', '', 'digital'
        );
      `);
      const platDispRef = await executeAdminOrderRefundAuthoritative(db as any, {
        targetId: 'ord_plat_disp_1',
        refundOpId: 'op_plat_disp_ref_1',
        reason: 'Platform disputed refund parity check',
        actorName: 'Admin',
        actorEmail: 'admin@test.local',
      });
      assert.equal(platDispRef.httpStatus, 200, `Platform DISPUTED order with empty payment_status must refund 200, got ${platDispRef.httpStatus}: ${JSON.stringify(platDispRef.body)}`);

      // (e) [R3-P0] resolveAdminDispute REFUND on DIRECT_MOMO MUST isolate escrow (reject when seller Core < amount; debit seller wallet when funded)
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type
        ) VALUES (
          'sord_momo_disp_1', 'ORD-MOMO-DISP-1', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_momo_iso', 'sp_phy_1', 'MoMo Disputed Item',
          90000, 'REPORTED', 'MOMO_DIRECT', 'DIRECT_MOMO', 'digital'
        );
      `);
      const buyerBalBeforeDisp = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance;
      const momoDispFail = await resolveAdminDispute(db as any, {
        orderId: 'sord_momo_disp_1',
        resolution: 'REFUND',
        adminId: 'mem_adm',
        note: 'Seller has 0 Core -> must block',
      });
      assert.equal(momoDispFail.success, false, 'DIRECT_MOMO dispute refund with 0 seller Core MUST be blocked!');
      const buyerBalAfterFail = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance;
      assert.equal(buyerBalAfterFail, buyerBalBeforeDisp, 'Blocked DIRECT_MOMO dispute refund MUST mint 0 Core to buyer!');

      sqlite.exec("UPDATE members SET balance = 120000 WHERE id = 'mem_momo_owner'");
      const momoDispOk = await resolveAdminDispute(db as any, {
        orderId: 'sord_momo_disp_1',
        resolution: 'REFUND',
        adminId: 'mem_adm',
        note: 'Seller funded -> debit seller & credit buyer',
      });
      assert.equal(momoDispOk.success, true, `Funded DIRECT_MOMO dispute refund must succeed: ${momoDispOk.message}`);
      const ownerBalAfterOk = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_momo_owner'").get() as any).balance;
      const buyerBalAfterOk = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any).balance;
      assert.equal(ownerBalAfterOk, 30000, 'Seller owner Core wallet must be debited by 90000!');
      assert.equal(buyerBalAfterOk, buyerBalBeforeDisp + 90000, 'Buyer Core wallet must be credited by 90000!');
      const sellerDebitTx = sqlite.prepare("SELECT type, amount FROM wallet_transactions WHERE member_id = 'mem_momo_owner' AND order_id = 'sord_momo_disp_1'").get() as any;
      assert.equal(sellerDebitTx?.type, 'DIRECT_ORDER_REFUND_DEBIT');
      assert.equal(sellerDebitTx?.amount, -90000);

      // (e2) DIRECT_MOMO affiliate dispute refund claws back wholesale from supplier pending_balance_core + debits only margin from reseller!
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 80000 WHERE id = 'sel_2';
        UPDATE members SET balance = 40000 WHERE id = 'mem_momo_owner';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type,
          is_affiliate_order, supplier_seller_id, affiliate_wholesale_reserved_core
        ) VALUES (
          'sord_momo_aff_disp', 'ORD-MOMO-AFF-DISP', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_momo_iso', 'sp_phy_1', 'MoMo Aff Disputed',
          120000, 'REPORTED', 'MOMO_DIRECT', 'DIRECT_MOMO', 'digital',
          1, 'sel_2', 80000
        );
      `);
      const affDispOk = await resolveAdminDispute(db as any, {
        orderId: 'sord_momo_aff_disp',
        resolution: 'REFUND',
        adminId: 'mem_adm',
        note: 'Affiliate direct split refund',
      });
      assert.equal(affDispOk.success, true, `Affiliate DIRECT_MOMO dispute refund (margin 40k + supplier 80k) must succeed: ${affDispOk.message}`);
      assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_momo_owner'").get() as any).balance, 0);
      assert.equal((sqlite.prepare("SELECT pending_balance_core FROM sellers WHERE id = 'sel_2'").get() as any).pending_balance_core, 0);

      // (f) [R3-P1] Admin PATCH on unpaid CANCELLED order MUST be blocked 400; and paid CANCELLED -> DELIVERED same tracking blocked 409 / new tracking inserts fresh row!
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier
        ) VALUES (
          'sord_unpaid_cancel', 'ORD-UNPAID-CAN', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Unpaid Cancelled',
          142000, 'CANCELLED', 'QR_SEPAY', 'DIRECT_SEPAY', 'physical', '88 Cau Giay, Ha Noi', 'GHTK'
        );
      `);
      const reviveUnpaidCancel = await adminShippingApi.onRequestPatch({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_unpaid_cancel/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            carrier: 'GHN',
            trackingCode: 'GHN-UNPAID-BYPASS',
            status: 'SHIPPING',
            shippingOpId: 'op_unpaid_cancel_blocked',
          }),
        }),
        env: baseEnv,
        params: { id: 'sord_unpaid_cancel' },
      } as any);
      assert.equal(reviveUnpaidCancel.status, 400, 'Unpaid CANCELLED order MUST be rejected 400 ORDER_STATUS_NOT_SHIPPABLE!');
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, shipping_address, shipping_carrier, tracking_code
        ) VALUES (
          'sord_revive_blk', 'ORD-REVIVE-BLK', 'mem_b1', 'Buyer One', 'b1@test.local', 'sel_1', 'sp_phy_1', 'Revive Guard Item',
          142000, 'PROCESSING', 'CORE', 'CORE', 'physical', '88 Cau Giay, Ha Noi', 'GHTK', NULL
        );
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone, destination_address,
          package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES (
          'ship_revive_old', 'sord_revive_blk', 'GHTK', 'GHTK-CANCEL-TERM', 'Buyer One', '0901234567', '88 Cau Giay, Ha Noi',
          500, 22000, 'CANCELLED', '[]', '2026-12-07T01:00:00.000Z', '2026-12-07T01:00:00.000Z'
        );
      `);
      const reviveSameTrack = await adminShippingApi.onRequestPatch({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_revive_blk/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            carrier: 'GHTK',
            trackingCode: 'GHTK-CANCEL-TERM',
            status: 'DELIVERED',
            shippingOpId: 'op_revive_same_blocked',
          }),
        }),
        env: baseEnv,
        params: { id: 'sord_revive_blk' },
      } as any);
      assert.equal(reviveSameTrack.status, 409, 'Reviving same CANCELLED waybill to DELIVERED must be blocked 409!');

      const reshipDeliveredNewTrack = await adminShippingApi.onRequestPatch({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/orders/sord_revive_blk/shipping', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            carrier: 'GHN',
            trackingCode: 'GHN-NEW-DELIV-99',
            status: 'DELIVERED',
            shippingOpId: 'op_reship_new_deliv',
          }),
        }),
        env: baseEnv,
        params: { id: 'sord_revive_blk' },
      } as any);
      assert.equal(reshipDeliveredNewTrack.status, 200, `Reshipping CANCELLED order with brand-new tracking -> DELIVERED must succeed 200`);
      const oldCancelledStillPreserved = sqlite.prepare("SELECT current_status, tracking_code FROM shipping_orders WHERE id = 'ship_revive_old'").get() as any;
      const newDeliveredInserted = sqlite.prepare("SELECT current_status FROM shipping_orders WHERE tracking_code = 'GHN-NEW-DELIV-99'").get() as any;
      assert.equal(oldCancelledStillPreserved.current_status, 'CANCELLED', 'Old CANCELLED audit row MUST be preserved untouched!');
      assert.equal(oldCancelledStillPreserved.tracking_code, 'GHTK-CANCEL-TERM');
      assert.equal(newDeliveredInserted.current_status, 'DELIVERED');
    });

    console.log(`\n✅ Suite #53 PASS: ${passed}/8 checks passed!`);
  } finally {
    globalThis.fetch = origFetch;
    sqlite.close();
  }
}

main().catch((err) => {
  console.error('❌ Suite #53 FAILED:', err);
  process.exit(1);
});
