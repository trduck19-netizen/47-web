import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { encryptGatewaySecret, settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';
import {
  buildMomoIpnRawSignature,
  hmacSha256Hex,
  processMomoIpnWebhook,
} from '../../functions/services/seller_momo_service';
import { handleRefundSellerMomoTx, handleResolveSellerMomoTx } from '../../functions/api/seller/momo/transactions';
import { handleAdminSellerMomoRequest } from '../../functions/api/admin/seller-momo/index';
import { encryptSellerSepayToken } from '../../functions/services/seller_sepay_service';
import { handleResolveSellerSepayTx } from '../../functions/api/seller/sepay/transactions';
import {
  adminSetBillingSubscriptionStatus,
  resetBillingSchemaReadyForTests,
  settleSubscriptionCycleFromSepay,
  verifyCycleWithSepayApi,
} from '../../functions/services/billing_service';
import { onRequestPost as adjustBalancePost } from '../../functions/api/admin/members/adjust-balance';
import { onRequestPost as disputePost } from '../../functions/api/seller-orders/[id]/dispute';
import { onRequestPost as reportPost } from '../../functions/api/seller-orders/[id]/report';
import {
  SHIP_CREATE_OP_PREFIX,
  checkOrderAccess,
  updateAdminOrderShippingAuthoritative,
} from '../../functions/services/order_shipping_service';
import { onRequestPost as shippingWebhookPost } from '../../functions/api/webhooks/shipping/[carrier]';
import { onRequestPatch as shippingByIdPatch } from '../../functions/api/shipping/[id]';
import { onRequestPost as shippingPost } from '../../functions/api/shipping/index';
import {
  dispatchSupplierFulfillmentWebhook,
  encryptSupplierSecret,
  refundSupplierOrder,
  retrySupplierWebhookDelivery,
  syncExternalSupplierCatalog,
} from '../../functions/services/supplier_connector_service';
import { handleAdminSupplierByIdRequest } from '../../functions/api/admin/suppliers/[id]';
import { autoReleaseDueEscrow, confirmReceivedAndRelease } from '../../functions/services/escrow_service';
import {
  adminReviewCampaign,
  getActiveSponsoredSlots,
  getVietnamDateStr,
  placeOrRaiseAuctionBid,
  purchaseFixedSponsoredSlot,
  saveSponsoredGlobalConfig,
} from '../../functions/services/sponsored_slots_service';
import { onRequestPost as resetPasswordPost } from '../../functions/api/auth/reset-password';
import { onRequestPost as verifyEmailPost } from '../../functions/api/auth/verify-email';
import { authenticateAdmin, createSignedToken, hashOtp, hasLocalPassword } from '../../functions/services/auth_service';
import worker from '../../functions/_worker';
import { generateUserAiApiKey, resolveUserAiEndpointPolicy } from '../../functions/services/user_ai_api_service';
import { onRequestGet as getUserAiKeys } from '../../functions/api/user/ai-keys/index';
import { onRequestPut as putUserAiKey } from '../../functions/api/user/ai-keys/[id]';
import { onRequestPut as putAdminMember } from '../../functions/api/admin/members/[id]';
import { encryptCode } from '../../functions/services/marketplace_service';

const TEST_JWT_SECRET = 'w3_test_jwt_secret_minimum_32_chars_0001';
const TEST_ADMIN_KEY = 'w3_test_admin_key_minimum_32_chars_0001';
const TEST_MK_KEY = 'w3_test_marketplace_code_key_32_chars!';
const TEST_SHIP_SECRET = 'w3_shipping_webhook_secret_32_chars';

let passed = 0;

function applyMigration0088Idempotent(sqlite: any): void {
  const memberCols = new Set(
    (sqlite.prepare('PRAGMA table_info(members)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!memberCols.has('session_revoked_at')) {
    sqlite.exec('ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;');
  }
  const spCols = new Set(
    (sqlite.prepare('PRAGMA table_info(sponsored_campaigns)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!spCols.has('current_term_paid_core')) {
    sqlite.exec('ALTER TABLE sponsored_campaigns ADD COLUMN current_term_paid_core INTEGER DEFAULT NULL;');
  }
  const smtCols = new Set(
    (sqlite.prepare('PRAGMA table_info(seller_momo_transactions)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!smtCols.has('refund_request_id')) {
    sqlite.exec('ALTER TABLE seller_momo_transactions ADD COLUMN refund_request_id TEXT DEFAULT NULL;');
  }
  sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_members_username_lower_unique
      ON members(LOWER(TRIM(username)))
      WHERE username IS NOT NULL AND TRIM(username) != '';
    INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0088_business_logic_hardening_v1');
  `);
}

async function sha256Hex(raw: string): Promise<string> {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

async function test(name: string, fn: () => Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  PASS | [${passed}] ${name}`);
}

function seedBase(sqlite: any): void {
  const nowIso = new Date().toISOString();
  sqlite.exec(`
    INSERT INTO members (
      id, username, full_name, display_name, email, password_hash, salt, phone,
      role, status, balance, total_spent, email_verified, auth_provider, created_at, updated_at
    ) VALUES
      ('mem_w3_buyer', 'w3_buyer', 'Buyer W3', 'Buyer W3', 'buyer@w3.local', 'pbkdf2_sha256$100$salt$hash', 'salt_b', '0901000001', 'MEMBER', 'ACTIVE', 5000000, 0, 1, 'local', '${nowIso}', '${nowIso}'),
      ('mem_w3_buyer2', 'w3_buyer2', 'Buyer2 W3', 'Buyer2 W3', 'buyer2@w3.local', 'pbkdf2_sha256$100$salt$hash', 'salt_b2', '0901000002', 'MEMBER', 'ACTIVE', 5000000, 0, 1, 'local', '${nowIso}', '${nowIso}'),
      ('mem_w3_sup', 'w3_sup', 'Supplier W3', 'Supplier W3', 'sup@w3.local', 'pbkdf2_sha256$100$salt$hash', 'salt_s', '0902000001', 'MEMBER', 'ACTIVE', 1000000, 0, 1, 'local', '${nowIso}', '${nowIso}'),
      ('mem_w3_res', 'w3_res', 'Reseller W3', 'Reseller W3', 'res@w3.local', 'pbkdf2_sha256$100$salt$hash', 'salt_r', '0903000001', 'MEMBER', 'ACTIVE', 1000000, 0, 1, 'local', '${nowIso}', '${nowIso}'),
      ('mem_w3_oauth', 'w3_oauth', 'Google User', 'Google User', 'oauth@w3.local', 'oauth_google_disabled_w3_tok', '', '0904000001', 'MEMBER', 'ACTIVE', 500000, 0, 1, 'google', '${nowIso}', '${nowIso}'),
      ('mem_w3_admin', 'w3_admin', 'Admin W3', 'Admin W3', 'admin@w3.local', 'pbkdf2_sha256$100$salt$hash', 'salt_a', '0909000001', 'SUPER_ADMIN', 'ACTIVE', 0, 0, 1, 'local', '${nowIso}', '${nowIso}');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, contact_phone, status, fraud_banned, reputation_score,
      bank_name, bank_account, bank_account_name,
      pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
    ) VALUES
      ('sel_w3_sup', 'mem_w3_sup', 'Supplier Shop W3', 'sup-shop-w3', '0908000001', 'ACTIVE', 0, 95, 'MBBank', '8881110001', 'SUPPLIER W3', 0, 500000, 0, '${nowIso}', '${nowIso}'),
      ('sel_w3_res', 'mem_w3_res', 'Reseller Shop W3', 'res-shop-w3', '0908000002', 'ACTIVE', 0, 95, 'MBBank', '8881110002', 'RESELLER W3', 0, 500000, 0, '${nowIso}', '${nowIso}');
  `);
}

async function main(): Promise<void> {
  console.log('=== Suite #74: Wave 3 P1 Gateways, Billing, Shipping, Suppliers, Auctions & Auth (BL-21..BL-27) ===');

  // T1 (BL-21): Direct MoMo & SePay atomic batch rollback, PAYING_CORE guard, CAS REFUNDING lock + refund_request_id
  await test('T1 (BL-21): Direct gateway atomic batch rollback, PAYING_CORE conflict & MoMo CAS refund idempotency', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const origFetch = globalThis.fetch;
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const futureIso = new Date(Date.now() + 900_000).toISOString();
      const encCode = await encryptCode('W3-KEY-SOLD-RACE', TEST_MK_KEY);
      const encAccess = await encryptGatewaySecret('momo_acc_w3', TEST_MK_KEY);
      const encSecret = await encryptGatewaySecret('momo_sec_w3_hmac', TEST_MK_KEY);

      sqlite.exec(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, product_type, status, fulfillment_mode, warranty_hours, stock_quantity
        ) VALUES
          ('sp_w3_dig', 'sel_w3_res', 'valorant', 'W3 Digital Code', 'https://cdn.example.com/c.webp', 50000, 'digital', 'ACTIVE', 'AUTO_VAULT', 24, 5);

        INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, status, order_id, created_at, updated_at)
        VALUES ('sc_w3_sold', 'sp_w3_dig', 'sel_w3_res', '${encCode}', 'SOLD', 'other_order', '${nowIso}', '${nowIso}');

        INSERT INTO seller_parent_orders (
          id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at
        ) VALUES
          ('po_w3_race', 'CGM-W3-RACE', 'mem_w3_buyer', 'buyer@w3.local', 50000, 'MOMO_DIRECT', 'DIRECT_MOMO', 'PENDING_PAYMENT', '${futureIso}', '${nowIso}', '${nowIso}'),
          ('po_w3_paying', 'CGM-W3-CORE', 'mem_w3_buyer', 'buyer@w3.local', 50000, 'MOMO_DIRECT', 'DIRECT_MOMO', 'PAYING_CORE', '${futureIso}', '${nowIso}', '${nowIso}');

        INSERT INTO seller_orders (
          id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          code_id, price_core, payment_method, payment_channel, shop_qr_group_code,
          is_affiliate_order, supplier_seller_id, affiliate_wholesale_reserved_core,
          status, expires_at, created_at, updated_at
        ) VALUES
          ('so_w3_race', 'SO-W3-RACE', 'po_w3_race', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_dig', 'W3 Digital Code',
           'sc_w3_sold', 50000, 'MOMO_DIRECT', 'DIRECT_MOMO', 'SHPMMRACE', 1, 'sel_w3_sup', 25000, 'PENDING_PAYMENT', '${futureIso}', '${nowIso}', '${nowIso}'),
          ('so_w3_paying', 'SO-W3-PAYCORE', 'po_w3_paying', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_dig', 'W3 Digital Code',
           NULL, 50000, 'MOMO_DIRECT', 'DIRECT_MOMO', 'SHPMMW3CORE', 0, NULL, 0, 'PENDING_PAYMENT', '${futureIso}', '${nowIso}', '${nowIso}');

        INSERT INTO seller_momo_config (
          seller_id, shop_id, partner_code, access_key_encrypted, access_key_prefix, secret_key_encrypted, secret_key_prefix,
          environment, is_active, admin_locked, created_at, updated_at
        ) VALUES
          ('sel_w3_res', 'sel_w3_res', 'MOMO_W3', '${encAccess}', 'momo_acc', '${encSecret}', 'momo_sec', 'sandbox', 1, 0, '${nowIso}', '${nowIso}');
      `);

      // 1a. Concurrent SOLD code rolls back entire direct settlement + zero phantom affiliate HOLD
      const pendingRaceRow = sqlite.prepare("SELECT * FROM seller_orders WHERE id = 'so_w3_race'").get();
      const outcome = await settleDirectGatewayOrders({
        db,
        env: { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        sellerId: 'sel_w3_res',
        paymentMethod: 'MOMO_DIRECT',
        paymentChannel: 'DIRECT_MOMO',
        gatewayTransId: 'MM_RACE_01',
        pendingOrders: [pendingRaceRow],
        parentOrderId: 'po_w3_race',
        gatewayFeeVnd: 750,
        actorTag: 'direct_momo_test',
      });
      assert.equal(outcome.settledCount, 0, 'SOLD code must prevent direct settlement');
      const soAfterRace: any = sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'so_w3_race'").get();
      const supAfterRace: any = sqlite.prepare("SELECT pending_balance_core FROM sellers WHERE id = 'sel_w3_sup'").get();
      const holdLedgerCount: any = sqlite.prepare("SELECT COUNT(*) AS cnt FROM seller_ledger WHERE order_id = 'so_w3_race' AND type = 'HOLD'").get();
      assert.equal(soAfterRace.status, 'PENDING_PAYMENT');
      assert.equal(supAfterRace.pending_balance_core, 0, 'Zero phantom wholesale HOLD on failed settlement');
      assert.equal(holdLedgerCount.cnt, 0);

      // 1b. Duplicate MoMo IPN on PAYING_CORE parent order marks DUPLICATE_PAYMENT + REFUND_REQUIRED
      const cfgRow: any = sqlite.prepare("SELECT * FROM seller_momo_config WHERE seller_id = 'sel_w3_res'").get();
      const ipnPayload = {
        partnerCode: 'MOMO_W3',
        orderId: 'SHPMMW3CORE',
        requestId: 'req_core_w3',
        amount: 50000,
        orderInfo: 'Core conflict test',
        orderType: 'momo_wallet',
        transId: 'MM_CORE_DUP_01',
        resultCode: 0,
        message: 'Success',
        payType: 'qr',
        responseTime: 1700000000123,
        extraData: '',
      };
      const rawSig = buildMomoIpnRawSignature({ ...ipnPayload, accessKey: 'momo_acc_w3' });
      const sig = await hmacSha256Hex(rawSig, 'momo_sec_w3_hmac');
      const ipnRes = await processMomoIpnWebhook({
        db,
        env: { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        cfg: cfgRow,
        payload: { ...ipnPayload, signature: sig },
        rawBodyText: JSON.stringify(ipnPayload),
      });
      assert.equal(ipnRes.status, 'DUPLICATE_PAYMENT');
      const mmDupRow: any = sqlite
        .prepare("SELECT id, status, exception_code FROM seller_momo_transactions WHERE gateway_trans_id = 'MM_CORE_DUP_01'")
        .get();
      assert.equal(mmDupRow.status, 'DUPLICATE_PAYMENT');
      assert.equal(mmDupRow.exception_code, 'REFUND_REQUIRED');

      // 1c. MoMo 1-Click refund: first upstream 502 reverts REFUNDING -> DUPLICATE_PAYMENT keeping refund_request_id; retry reuses SAME requestId; REFUNDING rejects concurrent 409
      const ownerJwt = await createSignedToken('mem_w3_res', TEST_JWT_SECRET);
      const adminJwt = await createSignedToken('mem_w3_admin', TEST_JWT_SECRET);
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(ownerJwt, 'mem_w3_res');
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(adminJwt, 'mem_w3_admin');

      const seenRefundReqIds: string[] = [];
      let momoMockStep = 0;
      (globalThis as any).fetch = async (url: string, init?: any) => {
        if (String(url).includes('/v2/gateway/api/refund')) {
          const parsedBody = JSON.parse(String(init?.body || '{}'));
          seenRefundReqIds.push(String(parsedBody.requestId || ''));
          momoMockStep += 1;
          if (momoMockStep === 1) {
            return new Response(JSON.stringify({ resultCode: 99, message: 'Temporary MoMo 502' }), { status: 502 });
          }
          return new Response(JSON.stringify({ resultCode: 0, transId: 'RF_MM_W3_999', message: 'Success' }), { status: 200 });
        }
        return origFetch(url, init);
      };

      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_MK_KEY };
      const failRes = await handleRefundSellerMomoTx(
        {
          request: new Request(`https://universal-mall-shop.pages.dev/api/seller/momo/transactions/${mmDupRow.id}/refund`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt}` },
            body: JSON.stringify({ note: 'First try timeout' }),
          }),
          env,
        },
        mmDupRow.id
      );
      assert.equal(failRes.status, 502);
      const txAfterFail: any = sqlite.prepare('SELECT status, refund_request_id FROM seller_momo_transactions WHERE id = ?').get(mmDupRow.id);
      assert.equal(txAfterFail.status, 'DUPLICATE_PAYMENT');
      assert.ok(String(txAfterFail.refund_request_id || '').startsWith('MMRF-'), 'Persistent refund_request_id must be saved on first lock');

      const retryRes = await handleRefundSellerMomoTx(
        {
          request: new Request(`https://universal-mall-shop.pages.dev/api/seller/momo/transactions/${mmDupRow.id}/refund`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt}` },
            body: JSON.stringify({ note: 'Retry after 502' }),
          }),
          env,
        },
        mmDupRow.id
      );
      assert.equal(retryRes.status, 200);
      assert.equal(seenRefundReqIds.length, 2);
      assert.equal(seenRefundReqIds[0], seenRefundReqIds[1], 'Retry must send exact same idempotent requestId');
      const txAfterOk: any = sqlite.prepare('SELECT status, exception_code FROM seller_momo_transactions WHERE id = ?').get(mmDupRow.id);
      assert.equal(txAfterOk.status, 'REFUNDED');
      assert.equal(txAfterOk.exception_code, 'REFUNDED_BY_SELLER');

      sqlite.exec(`
        INSERT INTO seller_momo_transactions (
          id, shop_id, amount_vnd, gateway_trans_id, status, refund_request_id, created_at
        ) VALUES ('mm_tx_inflight', 'sel_w3_res', 50000, 'MM_INFLIGHT_1', 'REFUNDING', 'MMRF-LOCKED-1', '${nowIso}');
      `);
      const seller409 = await handleRefundSellerMomoTx(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo/transactions/mm_tx_inflight/refund', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt}` },
            body: JSON.stringify({}),
          }),
          env,
        },
        'mm_tx_inflight'
      );
      assert.equal(seller409.status, 409);

      const admin409 = await handleAdminSellerMomoRequest(
        {
          request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-momo/transactions/mm_tx_inflight/refund', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
            body: JSON.stringify({}),
          }),
          env,
        },
        ['transactions', 'mm_tx_inflight', 'refund']
      );
      assert.equal(admin409.status, 409);
    } finally {
      globalThis.fetch = origFetch;
      sqlite.close();
    }
  });

  // T2 (BL-22): Daily Billing out-of-order monotonic period, POSTPAID_DAILY recovery, seen sepay_tx_id skip + RESOLVED_REFUNDED_BANK preservation, Admin PAUSED->ACTIVE waive
  await test('T2 (BL-22): Billing monotonic period, POSTPAID_DAILY resume, seen tx_id skip & Admin PAUSED->ACTIVE waive', async () => {
    resetBillingSchemaReadyForTests();
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const plus24h = new Date(nowMs + 24 * 3600 * 1000).toISOString();
      const plus48h = new Date(nowMs + 48 * 3600 * 1000).toISOString();
      const past1h = new Date(nowMs - 3600 * 1000).toISOString();
      const encSepayTok = await encryptSellerSepayToken('sepay_ro_tok_w3', TEST_MK_KEY);

      sqlite.exec(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, product_type, status, fulfillment_mode, warranty_hours, stock_quantity
        ) VALUES
          ('sp_w3_bill', 'sel_w3_sup', 'vpn', 'Daily Server Plan', 'https://cdn.example.com/v.webp', 30000, 'digital', 'ACTIVE', 'AUTO_VAULT', 24, 10);

        INSERT INTO seller_sepay_configs (
          seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder, payment_prefix, api_token_encrypted, webhook_key_hash, created_at, updated_at
        ) VALUES
          ('sel_w3_sup', 1, 0, 'MBBank', '8881110001', 'SUPPLIER W3', 'SHP', '${encSepayTok}', 'wh_hash_w3', '${nowIso}', '${nowIso}');

        INSERT INTO seller_billing_subscriptions (
          id, seller_id, buyer_member_id, product_id, billing_mode, interval_hours, unit_price_core,
          status, current_period_start, current_period_end, next_due_at, created_at, updated_at
        ) VALUES
          ('sub_ooo', 'sel_w3_sup', 'mem_w3_buyer', 'sp_w3_bill', 'PREPAID_CYCLE', 24, 30000, 'ACTIVE', '${nowIso}', '${plus48h}', '${past1h}', '${nowIso}', '${nowIso}'),
          ('sub_skip', 'sel_w3_sup', 'mem_w3_buyer', 'sp_w3_bill', 'PREPAID_CYCLE', 24, 30000, 'ACTIVE', '${nowIso}', '${plus24h}', '${plus24h}', '${nowIso}', '${nowIso}'),
          ('sub_ppd', 'sel_w3_sup', 'mem_w3_buyer', 'sp_w3_bill', 'POSTPAID_DAILY', 24, 30000, 'OVERDUE_CUT_REQUIRED', '${past1h}', '${nowIso}', '${nowIso}', '${nowIso}', '${nowIso}'),
          ('sub_paused', 'sel_w3_sup', 'mem_w3_buyer', 'sp_w3_bill', 'PREPAID_CYCLE', 24, 30000, 'PAUSED', '${past1h}', '${nowIso}', '${nowIso}', '${nowIso}', '${nowIso}');

        INSERT INTO seller_billing_cycles (
          id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code,
          period_start, period_end, due_at, status, created_at, updated_at
        ) VALUES
          ('cyc_ooo_1', 'sub_ooo', 'sel_w3_sup', 'mem_w3_buyer', 1, 30000, 'SUB-QR-OOW31', '${nowIso}', '${plus24h}', '${past1h}', 'OVERDUE', '${nowIso}', '${nowIso}'),
          ('cyc_ooo_2', 'sub_ooo', 'sel_w3_sup', 'mem_w3_buyer', 2, 30000, 'SUB-QR-OOW32', '${plus24h}', '${plus48h}', '${plus24h}', 'PENDING', '${nowIso}', '${nowIso}'),
          ('cyc_skip_1', 'sub_skip', 'sel_w3_sup', 'mem_w3_buyer', 1, 30000, 'SUB-QR-SKIP1', '${nowIso}', '${plus24h}', '${plus24h}', 'PENDING', '${nowIso}', '${nowIso}'),
          ('cyc_ppd_1', 'sub_ppd', 'sel_w3_sup', 'mem_w3_buyer', 1, 30000, 'SUB-QR-PPD31', '${past1h}', '${nowIso}', '${past1h}', 'OVERDUE', '${nowIso}', '${nowIso}'),
          ('cyc_pau_1', 'sub_paused', 'sel_w3_sup', 'mem_w3_buyer', 1, 30000, 'SUB-QR-PAU31', '${past1h}', '${nowIso}', '${past1h}', 'OVERDUE', '${nowIso}', '${nowIso}'),
          ('cyc_pau_2', 'sub_paused', 'sel_w3_sup', 'mem_w3_buyer', 2, 30000, 'SUB-QR-PAU32', '${past1h}', '${nowIso}', '${nowIso}', 'PENDING', '${nowIso}', '${nowIso}');

        INSERT INTO seller_sepay_transactions (
          id, seller_id, sepay_tx_id, gateway, account_number, amount_in, transaction_content,
          matched_order_id, buyer_member_id, status, exception_code, fee_charged_core, seller_resolution_note, created_at
        ) VALUES
          ('ssptx_seen_w3', 'sel_w3_sup', '9911001', 'MBBank', '8881110001', 30000, 'SUB-QR-SKIP1', 'cyc_skip_1', 'mem_w3_buyer', 'RESOLVED_REFUNDED_BANK', 'MANUAL', 0, 'Refunded by bank', '${nowIso}');
      `);

      const cfgRow: any = sqlite.prepare("SELECT * FROM seller_sepay_configs WHERE seller_id = 'sel_w3_sup'").get();
      const oooRes = await settleSubscriptionCycleFromSepay(
        db,
        { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        cfgRow,
        { sellerId: 'sel_w3_sup', sepayTxId: 'sepay_tx_ooo_2', gateway: 'MBBank', accountNumber: '8881110001', amount: 30000, content: 'SUB-QR-OOW32' },
        'SUBQROOW32'
      );
      assert.equal(oooRes.handled, true);
      const subOooAfter: any = sqlite.prepare("SELECT current_period_end, next_due_at FROM seller_billing_subscriptions WHERE id = 'sub_ooo'").get();
      assert.equal(Date.parse(subOooAfter.current_period_end) >= Date.parse(plus48h), true, 'current_period_end must stay monotonic >= MAX(period_end)');
      assert.equal(subOooAfter.next_due_at, past1h, 'next_due_at anchors to oldest unpaid cycle');

      // Already-seen sepay_tx_id skipped by verifyCycleWithSepayApi & INSERT OR IGNORE preserves RESOLVED_REFUNDED_BANK
      const dupVerify = await verifyCycleWithSepayApi(
        db,
        {
          MARKETPLACE_CODE_KEY: TEST_MK_KEY,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                status: 200,
                transactions: [
                  {
                    id: '9911001',
                    transaction_content: 'SUB-QR-SKIP1',
                    amount_in: '30000.00',
                    account_number: '8881110001',
                    bank_brand_name: 'MBBank',
                  },
                ],
              }),
              { status: 200 }
            ),
        },
        { cycleId: 'cyc_skip_1' }
      );
      assert.equal(dupVerify.matched, false, 'Already-seen sepay_tx_id must not re-settle another cycle');
      const cycSkipAfter: any = sqlite.prepare("SELECT status FROM seller_billing_cycles WHERE id = 'cyc_skip_1'").get();
      assert.equal(cycSkipAfter.status, 'PENDING');

      await settleSubscriptionCycleFromSepay(
        db,
        { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        cfgRow,
        { sellerId: 'sel_w3_sup', sepayTxId: '9911001', gateway: 'MBBank', accountNumber: '8881110001', amount: 30000, content: 'SUB-QR-SKIP1' },
        'SUBQRSKIP1'
      );
      const seenRow: any = sqlite.prepare("SELECT status FROM seller_sepay_transactions WHERE id = 'ssptx_seen_w3'").get();
      assert.equal(seenRow.status, 'RESOLVED_REFUNDED_BANK', 'INSERT OR IGNORE must preserve RESOLVED_REFUNDED_BANK');

      // POSTPAID_DAILY recovery from OVERDUE_CUT_REQUIRED sets current_period_end = nowIso (no free day)
      const ppdRes = await settleSubscriptionCycleFromSepay(
        db,
        { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        cfgRow,
        { sellerId: 'sel_w3_sup', sepayTxId: 'sepay_tx_ppd_1', gateway: 'MBBank', accountNumber: '8881110001', amount: 30000, content: 'SUB-QR-PPD31' },
        'SUBQRPPD31'
      );
      assert.equal(ppdRes.handled, true);
      const subPpdAfter: any = sqlite.prepare("SELECT status, current_period_end, next_due_at FROM seller_billing_subscriptions WHERE id = 'sub_ppd'").get();
      assert.equal(subPpdAfter.status, 'ACTIVE');
      assert.ok(Math.abs(Date.parse(subPpdAfter.current_period_end) - Date.now()) < 15_000, 'POSTPAID_DAILY recovery must not grant extra free day');
      assert.ok(Date.parse(subPpdAfter.next_due_at) > Date.now() + 23 * 3600 * 1000);

      // Admin PAUSED -> ACTIVE waives OVERDUE & stale PENDING cycles
      const unpauseRes = await adminSetBillingSubscriptionStatus(db, 'sub_paused', 'ACTIVE', 'Admin unpause test');
      assert.equal(unpauseRes.ok, true);
      const pausedCycles: any[] = sqlite
        .prepare("SELECT status FROM seller_billing_cycles WHERE subscription_id = 'sub_paused' ORDER BY cycle_no ASC")
        .all();
      assert.deepEqual(pausedCycles.map((c) => c.status), ['WAIVED', 'WAIVED']);
    } finally {
      sqlite.close();
    }
  });

  // T3 (BL-23): Adjust-balance SHA-256 idempotency + concurrent overdraft block; dispute/report post-release reject
  await test('T3 (BL-23): Adjust-balance idempotency & concurrent debit guard; dispute/report release guard', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const adminJwt = await createSignedToken('mem_w3_admin', TEST_JWT_SECRET);
      const buyerJwt = await createSignedToken('mem_w3_buyer', TEST_JWT_SECRET);
      sqlite.prepare('UPDATE members SET session_token = ?, balance = 5000 WHERE id = ?').run(buyerJwt, 'mem_w3_buyer');
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(adminJwt, 'mem_w3_admin');

      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY, PASSWORD_PEPPER: 'w3_test_password_pepper_32chars!' };
      const makeAdjReq = (payload: any) =>
        adjustBalancePost({
          request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/adjust-balance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
            body: JSON.stringify(payload),
          }),
          env,
        } as any);

      // Concurrent duplicate ADD with identical idempotencyKey adds once
      const [add1, add2] = await Promise.all([
        makeAdjReq({ memberId: 'mem_w3_buyer', amount: 10000, type: 'ADD', reason: 'Topup W3', idempotencyKey: 'idem_adj_w3_1' }),
        makeAdjReq({ memberId: 'mem_w3_buyer', amount: 10000, type: 'ADD', reason: 'Topup W3', idempotencyKey: 'idem_adj_w3_1' }),
      ]);
      assert.equal(add1.status, 200);
      assert.equal(add2.status, 200);
      const balAfterAdd: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_w3_buyer'").get();
      assert.equal(balAfterAdd.balance, 15000, 'Concurrent replay must credit only once');

      // Concurrent SUBTRACT cannot drive balance negative (15000 - 15000 twice -> ends >= 0)
      const [sub1, sub2] = await Promise.all([
        makeAdjReq({ memberId: 'mem_w3_buyer', amount: 15000, type: 'SUBTRACT', reason: 'Debit 1', idempotencyKey: 'idem_sub_w3_1' }),
        makeAdjReq({ memberId: 'mem_w3_buyer', amount: 15000, type: 'SUBTRACT', reason: 'Debit 2', idempotencyKey: 'idem_sub_w3_2' }),
      ]);
      const statuses = [sub1.status, sub2.status].sort((a, b) => a - b);
      assert.equal(statuses[0], 200);
      assert.ok(statuses[1] === 400 || statuses[1] === 409, `Expected 400 or 409 on overdraft race, got ${statuses[1]}`);
      const balAfterSub: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_w3_buyer'").get();
      assert.equal(balAfterSub.balance, 0);

      // Released seller_order rejects dispute and report cleanly
      sqlite.exec(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, product_type, status
        ) VALUES ('sp_w3_rel', 'sel_w3_res', 'steam', 'Released Pack', 'https://cdn.example.com/r.webp', 20000, 'digital', 'ACTIVE');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          price_core, payment_method, status, released_at, created_at, updated_at
        ) VALUES
          ('so_w3_rel', 'SO-W3-REL', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_rel', 'Released Pack',
           20000, 'CORE', 'PAID', '${nowIso}', '${nowIso}', '${nowIso}');
      `);

      const dispRes = await disputePost({
        params: { id: 'so_w3_rel' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/so_w3_rel/dispute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ reason: 'WRONG_CODE', detail: 'Late claim' }),
        }),
        env,
      } as any);
      assert.equal(dispRes.status, 400);

      const repRes = await reportPost({
        params: { id: 'so_w3_rel' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/so_w3_rel/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ reason: 'not_working' }),
        }),
        env,
      } as any);
      assert.equal(repRes.status, 400);
      const soRelAfter: any = sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'so_w3_rel'").get();
      assert.equal(soRelAfter.status, 'PAID');
    } finally {
      sqlite.close();
    }
  });

  // T4 (BL-24): Shipping supplier_seller_id access, RETURNED terminal lock, PATCH CANCELLED/RETURNED sync & POST duplicate guard
  await test('T4 (BL-24): Shipping supplier access, terminal RETURNED lock, PATCH sync & POST waybill guard', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const adminJwt = await createSignedToken('mem_w3_admin', TEST_JWT_SECRET);
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(adminJwt, 'mem_w3_admin');

      const fakeCtx: any = {
        source: 'MARKETPLACE',
        orderId: 'so_w3_aff_phy',
        orderCode: 'SO-W3-AFFPHY',
        buyerMemberId: 'mem_w3_buyer',
        sellerId: 'sel_w3_res',
        supplierSellerId: 'sel_w3_sup',
      };
      assert.equal(checkOrderAccess(fakeCtx, { sellerId: 'sel_w3_sup' }), null, 'Supplier seller must access inter-shop physical shipment');
      assert.equal(checkOrderAccess(fakeCtx, { sellerId: 'sel_other' })?.httpStatus, 403);

      sqlite.exec(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, product_type, status
        ) VALUES ('sp_w3_phy', 'sel_w3_res', 'gear', 'Gaming Mouse', 'https://cdn.example.com/m.webp', 250000, 'physical', 'ACTIVE');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          product_type, price_core, payment_method, status, tracking_code, shipping_carrier, created_at, updated_at
        ) VALUES
          ('so_w3_ret', 'SO-W3-RET', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_phy', 'Gaming Mouse', 'physical', 250000, 'CORE', 'DISPUTED', 'TRK_RET_W3', 'GHTK', '${nowIso}', '${nowIso}'),
          ('so_w3_can', 'SO-W3-CAN', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_phy', 'Gaming Mouse', 'physical', 250000, 'CORE', 'PAID', 'TRK_CAN_W3', 'GHTK', '${nowIso}', '${nowIso}'),
          ('so_w3_r2',  'SO-W3-R2',  'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_phy', 'Gaming Mouse', 'physical', 250000, 'CORE', 'PAID', 'TRK_R2_W3', 'GHTK', '${nowIso}', '${nowIso}'),
          ('so_w3_new', 'SO-W3-NEW', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_res', 'sp_w3_phy', 'Gaming Mouse', 'physical', 250000, 'CORE', 'PAID', NULL, NULL, '${nowIso}', '${nowIso}');

        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone,
          destination_address, package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES
          ('ship_ret_w3', 'so_w3_ret', 'GHTK', 'TRK_RET_W3', 'Buyer', '0901', 'HN', 500, 30000, 'RETURNED', '[]', '${nowIso}', '${nowIso}'),
          ('ship_can_w3', 'so_w3_can', 'GHTK', 'TRK_CAN_W3', 'Buyer', '0901', 'HN', 500, 30000, 'CREATED',  '[]', '${nowIso}', '${nowIso}'),
          ('ship_r2_w3',  'so_w3_r2',  'GHTK', 'TRK_R2_W3',  'Buyer', '0901', 'HN', 500, 30000, 'SHIPPING', '[]', '${nowIso}', '${nowIso}');

        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('${SHIP_CREATE_OP_PREFIX}so_w3_can', '{"v":1,"state":"CONFIRMED","tracking_code":"TRK_CAN_W3"}', '${nowIso}');
      `);

      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, SHIPPING_WEBHOOK_SECRET: TEST_SHIP_SECRET };

      // Terminal RETURNED webhook promotion blocked
      const whRes = await shippingWebhookPost({
        params: { carrier: 'ghtk' },
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': TEST_SHIP_SECRET },
          body: JSON.stringify({ label_id: 'TRK_RET_W3', partner_id: 'so_w3_ret', status_id: 5, action_time: nowIso }),
        }),
        env,
      } as any);
      const whJson: any = await whRes.json();
      assert.equal(whJson.downgrade_prevented, true);
      assert.equal(whJson.status, 'RETURNED');
      const shipRetAfterWh: any = sqlite.prepare("SELECT current_status FROM shipping_orders WHERE id = 'ship_ret_w3'").get();
      assert.equal(shipRetAfterWh.current_status, 'RETURNED');

      // PATCH terminal RETURNED -> DELIVERED returns 409
      const patchRetFail = await shippingByIdPatch({
        params: { id: 'ship_ret_w3' },
        request: new Request('https://admin-universal-mall.pages.dev/api/shipping/ship_ret_w3', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'DELIVERED' }),
        }),
        env,
      } as any);
      assert.equal(patchRetFail.status, 409);

      // Admin manual update cannot overwrite active RETURNED shipment
      const adminUpdFail = await updateAdminOrderShippingAuthoritative(db, {
        targetId: 'so_w3_ret',
        shippingOpId: 'op_ret_block_1',
        carrier: 'GHTK',
        trackingCode: 'TRK_RET_W3',
        status: 'DELIVERED',
        expectedStatus: 'DISPUTED',
      });
      assert.notEqual(adminUpdFail.httpStatus, 200);

      // PATCH CANCELLED clears SHIP_CREATE_OP_PREFIX lease and seller_orders.tracking_code
      const patchCanOk = await shippingByIdPatch({
        params: { id: 'ship_can_w3' },
        request: new Request('https://admin-universal-mall.pages.dev/api/shipping/ship_can_w3', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'CANCELLED', title: 'Shop cancelled' }),
        }),
        env,
      } as any);
      assert.equal(patchCanOk.status, 200);
      const leaseGone = sqlite.prepare('SELECT value FROM system_settings WHERE key = ?').get(`${SHIP_CREATE_OP_PREFIX}so_w3_can`);
      assert.equal(leaseGone, undefined, 'CANCELLED must clear creation lease');
      const soCanAfter: any = sqlite.prepare("SELECT tracking_code FROM seller_orders WHERE id = 'so_w3_can'").get();
      assert.equal(soCanAfter.tracking_code, null);

      // PATCH RETURNED transitions shipping_orders & syncs seller_orders.status = 'RETURNED'
      const patchR2Ok = await shippingByIdPatch({
        params: { id: 'ship_r2_w3' },
        request: new Request('https://admin-universal-mall.pages.dev/api/shipping/ship_r2_w3', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'RETURNED', title: 'Returned to sender' }),
        }),
        env,
      } as any);
      assert.equal(patchR2Ok.status, 200);
      const soR2After: any = sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'so_w3_r2'").get();
      assert.equal(soR2After.status, 'RETURNED');

      // POST /api/shipping rejects duplicate active waybill with 409 & creates lease on fresh order
      sqlite.exec(`
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone,
          destination_address, package_weight_grams, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES ('ship_act_w3', 'so_w3_ret_act', 'GHTK', 'TRK_ACT_W3', 'Buyer', '0901', 'HN', 500, 30000, 'CREATED', '[]', '${nowIso}', '${nowIso}');
      `);
      const dupShipRes = await shippingPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/shipping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            order_id: 'so_w3_ret_act',
            carrier: 'GHTK',
            customer_name: 'Buyer',
            customer_phone: '0901',
            destination_address: 'HN',
            manual_tracking_code: 'MAN_DUP',
          }),
        }),
        env,
      } as any);
      assert.equal(dupShipRes.status, 409);

      const newShipRes = await shippingPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/shipping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({
            order_id: 'so_w3_new',
            carrier: 'GHTK',
            customer_name: 'Buyer',
            customer_phone: '0901',
            destination_address: 'HN',
            manual_tracking_code: 'MAN_W3_999',
          }),
        }),
        env,
      } as any);
      assert.equal(newShipRes.status, 201);
      const leaseNew: any = sqlite.prepare('SELECT value FROM system_settings WHERE key = ?').get(`${SHIP_CREATE_OP_PREFIX}so_w3_new`);
      assert.ok(leaseNew && JSON.parse(leaseNew.value).tracking_code === 'MAN_W3_999');
    } finally {
      sqlite.close();
    }
  });

  // T5 (BL-25): Supplier 307 redirect block, DELIVERED retry block, CORE pending reversal & escrow guard
  await test('T5 (BL-25): Supplier 307 redirect SSRF block, DELIVERED retry block, pending reversal & escrow guard', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    const origFetch = globalThis.fetch;
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const pastHoldIso = new Date(Date.now() - 3600 * 1000).toISOString();
      const adminJwt = await createSignedToken('mem_w3_admin', TEST_JWT_SECRET);
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(adminJwt, 'mem_w3_admin');

      const encHookSecret = await encryptSupplierSecret('wh_sec_w3', { MARKETPLACE_CODE_KEY: TEST_MK_KEY });
      const encSupKey = await encryptSupplierSecret('sup_api_w3', { MARKETPLACE_CODE_KEY: TEST_MK_KEY });

      sqlite.exec(`
        INSERT INTO supplier_fulfillment_webhooks (
          id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at
        ) VALUES
          ('wh_w3_1', 'sel_w3_sup', 'Hook W3', 'https://vendor-w3.example.com/hook', '${encHookSecret}', 'wh_se***', '["order.paid"]', 1, 4000, 1, '${nowIso}', '${nowIso}');

        INSERT INTO supplier_fulfillment_deliveries (
          id, webhook_id, seller_id, order_id, order_code, event_type, request_payload_json, delivery_status, attempts, created_at
        ) VALUES
          ('del_w3_fail', 'wh_w3_1', 'sel_w3_sup', 'ord_sup_1', 'ORD-SUP-1', 'order.paid', '{"ok":1}', 'FAILED', 1, '${nowIso}'),
          ('del_w3_done', 'wh_w3_1', 'sel_w3_sup', 'ord_sup_2', 'ORD-SUP-2', 'order.paid', '{"ok":1}', 'DELIVERED', 1, '${nowIso}');

        INSERT INTO external_suppliers (
          id, name, code, mode, base_url, auth_type, encrypted_api_key, catalog_path, balance_path, is_active, created_at, updated_at
        ) VALUES
          ('ext_w3_ok', 'Vendor W3', 'VENDW3', 'PREPAID_DEPOSIT', 'https://vendor-w3.example.com', 'BEARER', '${encSupKey}', '/catalog', '/balance', 1, '${nowIso}', '${nowIso}'),
          ('ext_w3_ssrf', 'Vendor Loopback', 'VENDSSRF', 'PREPAID_DEPOSIT', 'https://127.0.0.1', 'BEARER', '${encSupKey}', '/catalog', '/balance', 1, '${nowIso}', '${nowIso}');

        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, product_type, status
        ) VALUES ('sp_w3_sup', 'sel_w3_sup', 'pubg', 'Supplier Pack', 'https://cdn.example.com/s.webp', 40000, 'digital', 'ACTIVE');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          price_core, payment_method, status, created_at, updated_at
        ) VALUES
          ('so_w3_suprf', 'SO-W3-SUPRF', 'mem_w3_buyer', 'buyer@w3.local', 'sel_w3_sup', 'sp_w3_sup', 'Supplier Pack', 40000, 'CORE', 'PAID', '${nowIso}', '${nowIso}');

        INSERT INTO orders (
          id, order_code, member_id, user_id, product_id, product_title, product_type,
          quantity, unit_price, subtotal_amount, total_amount, customer_name, customer_phone,
          seller_id, status, payment_status, escrow_status, hold_until, created_at, updated_at
        ) VALUES
          ('ord_w3_suprf', 'ORD-W3-SUPRF', 'mem_w3_buyer', 'mem_w3_buyer', 'sp_w3_sup', 'Supplier Pack', 'digital',
           1, 40000, 40000, 40000, 'Buyer W3', '0901', 'sel_w3_sup', 'REFUNDED_SUPPLIER_ERROR', 'REFUNDED', 'HOLDING', '${pastHoldIso}', '${nowIso}', '${nowIso}');
      `);
      sqlite.prepare("UPDATE sellers SET pending_balance_core = 40000 WHERE id = 'sel_w3_sup'").run();

      const redirectFetch = async () =>
        new Response(null, { status: 307, headers: { Location: 'http://169.254.169.254/latest/meta-data/' } });

      const dispatchRes = await dispatchSupplierFulfillmentWebhook(
        db,
        { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        { sellerIds: ['sel_w3_sup'], orderId: 'ord_sup_1', orderCode: 'ORD-SUP-1', eventType: 'order.paid', payloadData: {}, fetchImpl: redirectFetch, skipDnsCheck: true }
      );
      assert.equal(dispatchRes.failed, 1);
      const dispDelRow: any = sqlite.prepare('SELECT error_message FROM supplier_fulfillment_deliveries WHERE id = ?').get(dispatchRes.deliveryIds[0]);
      assert.ok(String(dispDelRow.error_message || '').includes('SSRF_REDIRECT_BLOCKED'));

      const retryRedirectRes = await retrySupplierWebhookDelivery(
        db,
        { MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        'del_w3_fail',
        redirectFetch,
        { skipDnsCheck: true }
      );
      assert.equal(retryRedirectRes.ok, false);
      assert.ok(String(retryRedirectRes.error || '').includes('SSRF_REDIRECT_BLOCKED'));

      const syncRedirectRes = await syncExternalSupplierCatalog(db, { MARKETPLACE_CODE_KEY: TEST_MK_KEY }, 'ext_w3_ok', {
        fetchImpl: redirectFetch,
        skipDnsCheck: true,
      });
      assert.equal(syncRedirectRes.ok, false);
      assert.ok(String(syncRedirectRes.error || '').includes('SSRF_REDIRECT_BLOCKED'));
      const supAfterSync: any = sqlite.prepare("SELECT last_health_status FROM external_suppliers WHERE id = 'ext_w3_ok'").get();
      assert.equal(supAfterSync.last_health_status, 'BLOCKED');

      const adminTestRes = await handleAdminSupplierByIdRequest(
        {
          request: new Request('https://admin-universal-mall.pages.dev/api/admin/suppliers/ext_w3_ssrf/test', {
            method: 'POST',
            headers: { Authorization: `Bearer ${adminJwt}` },
          }),
          env: { DB: db, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_MK_KEY },
        },
        ['ext_w3_ssrf', 'test']
      );
      assert.equal(adminTestRes.status, 400);

      // Retry already-DELIVERED blocked
      const retryDoneRes = await retrySupplierWebhookDelivery(db, { MARKETPLACE_CODE_KEY: TEST_MK_KEY }, 'del_w3_done', redirectFetch, {
        skipDnsCheck: true,
      });
      assert.equal(retryDoneRes.ok, false);
      assert.equal(retryDoneRes.error, 'DELIVERY_ALREADY_DELIVERED');

      // CORE seller_order refund reverses pending_balance_core & inserts seller_ledger REFUND
      const buyerBalBefore = (sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_w3_buyer'").get() as any).balance;
      const rfSupRes = await refundSupplierOrder(db, {
        orderTable: 'seller_orders',
        orderId: 'so_w3_suprf',
        orderCode: 'SO-W3-SUPRF',
        buyerMemberId: 'mem_w3_buyer',
        refundAmountCore: 40000,
        reason: 'Supplier timeout',
      });
      assert.equal(rfSupRes.ok, true);
      const selAfterRf: any = sqlite.prepare("SELECT pending_balance_core FROM sellers WHERE id = 'sel_w3_sup'").get();
      const buyerAfterRf: any = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_w3_buyer'").get();
      const ledRf: any = sqlite.prepare("SELECT type, amount_core FROM seller_ledger WHERE order_id = 'so_w3_suprf' AND type = 'REFUND'").get();
      assert.equal(selAfterRf.pending_balance_core, 0);
      assert.equal(buyerAfterRf.balance, buyerBalBefore + 40000);
      assert.ok(ledRf && Number(ledRf.amount_core) === -40000);

      // Escrow confirmReceivedAndRelease & autoReleaseDueEscrow skip REFUNDED_SUPPLIER_ERROR orders
      const confirmSkip = await confirmReceivedAndRelease(db, 'ord_w3_suprf', 'mem_w3_buyer');
      assert.equal(confirmSkip.success, false);
      const cronSkip = await autoReleaseDueEscrow(db);
      assert.equal(cronSkip.successCount, 0);
      const ordAfterCron: any = sqlite.prepare("SELECT status, escrow_status FROM orders WHERE id = 'ord_w3_suprf'").get();
      assert.equal(ordAfterCron.status, 'REFUNDED_SUPPLIER_ERROR');
      assert.equal(ordAfterCron.escrow_status, 'HOLDING');
    } finally {
      globalThis.fetch = origFetch;
      sqlite.close();
    }
  });

  // T6 (BL-26): Sponsored slots member-scoped idempotency, auction cutoff, Case A zone check, lowercase industry, review lock & BLOCKED domain filter
  await test('T6 (BL-26): Sponsored member-scoped idempotency, cutoff, zone mismatch, lowercase industry & BLOCKED filter', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowIso = new Date().toISOString();

      await saveSponsoredGlobalConfig(db, {
        enabled: true,
        auction_enabled: true,
        auction_cutoff_hhmm_vn: '23:59',
        min_seller_reputation_score: 60,
      });

      sqlite.exec(`
        INSERT OR REPLACE INTO sponsored_zones_config (
          zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
          base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json, updated_at
        ) VALUES
          ('CATEGORY_SEARCH_TOP', 'Top Ng\u00e0nh H\u00e0ng', 'Category Top', 1, 'HYBRID_BOTH', 4, 2, 50000, 40000, 5000, '{"1":0,"3":5,"7":12,"30":25}', '${nowIso}'),
          ('FEATURED_STORES_STRIP', 'Gian h\u00e0ng n\u1ed5i b\u1eadt', 'Featured Stores', 1, 'HYBRID_BOTH', 6, 2, 50000, 40000, 5000, '{"1":0,"3":5,"7":12,"30":25}', '${nowIso}');

        INSERT INTO sponsored_external_domain_allowlist (domain, status, approved_by, note, created_at, updated_at)
        VALUES ('partner-w3.example.com', 'ALLOWED', 'admin', 'Allowed partner', '${nowIso}', '${nowIso}');
      `);

      // Member-scoped idempotency: buyer1 & buyer2 share identical key without colliding
      const buyA = await purchaseFixedSponsoredSlot({
        db,
        memberId: 'mem_w3_buyer',
        memberEmail: 'buyer@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'GAMING_TOPUP',
        durationDays: 1,
        walletSource: 'MEMBER_CORE',
        idempotencyKey: 'shared_w3_key',
        extTitleVi: 'Qu\u1ea3ng c\u00e1o A',
        extTitleEn: 'Promo A',
        extImageUrl: 'https://cdn.example.com/a.webp',
        extTargetUrl: 'https://partner-w3.example.com/a',
      });
      const buyB = await purchaseFixedSponsoredSlot({
        db,
        memberId: 'mem_w3_buyer2',
        memberEmail: 'buyer2@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'GAMING_TOPUP',
        durationDays: 1,
        walletSource: 'MEMBER_CORE',
        idempotencyKey: 'shared_w3_key',
        extTitleVi: 'Qu\u1ea3ng c\u00e1o B',
        extTitleEn: 'Promo B',
        extImageUrl: 'https://cdn.example.com/b.webp',
        extTargetUrl: 'https://partner-w3.example.com/b',
      });
      assert.equal(buyA.ok, true);
      assert.equal(buyB.ok, true);
      if (!buyA.ok || !buyB.ok) throw new Error('Expected fixed slot purchases to succeed');
      assert.notEqual(buyA.campaign.id, buyB.campaign.id);
      assert.equal(buyA.campaign.target_industry_id, 'gaming_topup', 'target_industry_id must be lowercased');

      const replayA = await purchaseFixedSponsoredSlot({
        db,
        memberId: 'mem_w3_buyer',
        memberEmail: 'buyer@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'GAMING_TOPUP',
        durationDays: 1,
        walletSource: 'MEMBER_CORE',
        idempotencyKey: 'shared_w3_key',
        extTitleVi: 'Qu\u1ea3ng c\u00e1o A',
        extTitleEn: 'Promo A',
        extImageUrl: 'https://cdn.example.com/a.webp',
        extTargetUrl: 'https://partner-w3.example.com/a',
      });
      assert.equal(replayA.ok, true);
      assert.equal((replayA as any).replayed, true);

      if (buyA.campaign.status !== 'ACTIVE') {
        const revOk = await adminReviewCampaign({ db, campaignId: buyA.campaign.id, decision: 'APPROVE', actor: 'admin' });
        assert.equal(revOk.ok, true);
      }

      // Already ACTIVE/APPROVED campaign rejects adminReviewCampaign
      const revActiveFail = await adminReviewCampaign({ db, campaignId: buyA.campaign.id, decision: 'APPROVE', actor: 'admin' });
      assert.equal(revActiveFail.ok, false);

      // Visible while ALLOWED, hidden immediately when partner-w3.example.com marked BLOCKED
      const beforeBlockList = await getActiveSponsoredSlots(db, { zoneId: 'CATEGORY_SEARCH_TOP', industryId: 'gaming_topup' });
      assert.equal(beforeBlockList.zones.CATEGORY_SEARCH_TOP.some((s) => s.campaign_id === buyA.campaign.id), true);

      sqlite.prepare("UPDATE sponsored_external_domain_allowlist SET status = 'BLOCKED' WHERE domain = 'partner-w3.example.com'").run();
      const activeList = await getActiveSponsoredSlots(db, { zoneId: 'CATEGORY_SEARCH_TOP', industryId: 'gaming_topup' });
      const activeIds = activeList.zones.CATEGORY_SEARCH_TOP.map((s) => s.campaign_id);
      assert.equal(activeIds.includes(buyA.campaign.id), false, 'BLOCKED external domain campaign must be hidden immediately');

      // Auction cutoff 00:00 blocks tomorrow's bid; Case A rejects cross-zone raise
      const tomorrowVn = getVietnamDateStr(1);
      const dayAfterVn = getVietnamDateStr(2);
      const bidDay2 = await placeOrRaiseAuctionBid({
        db,
        memberId: 'mem_w3_buyer',
        memberEmail: 'buyer@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'GAMING_TOPUP',
        bidAmountCore: 100000,
        auctionDate: dayAfterVn,
        walletSource: 'MEMBER_CORE',
        idempotencyKey: 'bid_w3_k1',
        extTitleVi: '\u0110\u1ea5u gi\u00e1 A',
        extTitleEn: 'Bid A',
        extImageUrl: 'https://cdn.example.com/bid.webp',
        extTargetUrl: 'https://partner-w3.example.com/bid',
      });
      assert.equal(bidDay2.ok, false, 'BLOCKED domain should fail pre-check');
      sqlite.prepare("UPDATE sponsored_external_domain_allowlist SET status = 'ALLOWED' WHERE domain = 'partner-w3.example.com'").run();

      const bidAOk = await placeOrRaiseAuctionBid({
        db,
        memberId: 'mem_w3_buyer',
        memberEmail: 'buyer@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'GAMING_TOPUP',
        bidAmountCore: 100000,
        auctionDate: dayAfterVn,
        walletSource: 'MEMBER_CORE',
        idempotencyKey: 'bid_w3_shared',
        extTitleVi: '\u0110\u1ea5u gi\u00e1 A',
        extTitleEn: 'Bid A',
        extImageUrl: 'https://cdn.example.com/bid.webp',
        extTargetUrl: 'https://partner-w3.example.com/bid',
      });
      const bidBOk = await placeOrRaiseAuctionBid({
        db,
        memberId: 'mem_w3_buyer2',
        memberEmail: 'buyer2@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'GAMING_TOPUP',
        bidAmountCore: 120000,
        auctionDate: dayAfterVn,
        walletSource: 'MEMBER_CORE',
        idempotencyKey: 'bid_w3_shared',
        extTitleVi: '\u0110\u1ea5u gi\u00e1 B',
        extTitleEn: 'Bid B',
        extImageUrl: 'https://cdn.example.com/bidb.webp',
        extTargetUrl: 'https://partner-w3.example.com/bidb',
      });
      assert.equal(bidAOk.ok, true);
      assert.equal(bidBOk.ok, true);
      if (!bidAOk.ok) throw new Error('Expected bidAOk');

      // Case A raise with wrong zoneId fails
      const crossZoneRaise = await placeOrRaiseAuctionBid({
        db,
        memberId: 'mem_w3_buyer',
        memberEmail: 'buyer@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'FEATURED_STORES_STRIP',
        bidAmountCore: 150000,
        existingBidId: bidAOk.bid.id,
        walletSource: 'MEMBER_CORE',
      });
      assert.equal(crossZoneRaise.ok, false, 'Case A must reject zone mismatch');

      // Cutoff 00:00 blocks tomorrow's auction bid with AUCTION_CUTOFF_PASSED
      await saveSponsoredGlobalConfig(db, { auction_cutoff_hhmm_vn: '00:00' });
      const cutoffBlocked = await placeOrRaiseAuctionBid({
        db,
        memberId: 'mem_w3_buyer',
        memberEmail: 'buyer@w3.local',
        advertiserType: 'EXTERNAL_PARTNER',
        zoneId: 'CATEGORY_SEARCH_TOP',
        targetIndustryId: 'gaming_topup',
        bidAmountCore: 100000,
        auctionDate: tomorrowVn,
        walletSource: 'MEMBER_CORE',
        extTitleVi: '\u0110\u1ea5u gi\u00e1 Tr\u1ec5',
        extTitleEn: 'Late Bid',
        extImageUrl: 'https://cdn.example.com/late.webp',
        extTargetUrl: 'https://partner-w3.example.com/late',
      });
      assert.equal(cutoffBlocked.ok, false);
      assert.equal((cutoffBlocked as any).code, 'AUCTION_CUTOFF_PASSED');

      // adminReviewCampaign max_slots atomic check
      sqlite.prepare("UPDATE sponsored_zones_config SET max_slots = 1 WHERE zone_id = 'CATEGORY_SEARCH_TOP'").run();
      sqlite.exec(`
        INSERT INTO sponsored_campaigns (
          id, owner_member_id, advertiser_type, purchase_mode, zone_id, target_industry_id, wallet_source, status, moderation_status, duration_days, daily_rate_core, total_paid_core, current_term_paid_core, created_at, updated_at
        ) VALUES
          ('camp_slot_full', 'mem_w3_buyer', 'EXTERNAL_PARTNER', 'FIXED_DURATION', 'CATEGORY_SEARCH_TOP', 'gaming_topup', 'MEMBER_CORE', 'SCHEDULED', 'PENDING_REVIEW', 1, 50000, 50000, 50000, '${nowIso}', '${nowIso}');
      `);
      const maxSlotReject = await adminReviewCampaign({ db, campaignId: 'camp_slot_full', decision: 'APPROVE', actor: 'admin' });
      assert.equal(maxSlotReject.ok, false);
    } finally {
      sqlite.close();
    }
  });

  // T7 (BL-27): OTP/email rate limits & revocation, master scope bypass fix, key expiry, AI key policy & payment guard, OAuth step-up, admin ban revocation
  await test('T7 (BL-27): Atomic OTP rate limit, key_system_master scope, key expiry, AI webhook/payment guard & ban revocation', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const futureExpMs = Date.now() + 600_000;
      const otpHashOk = await hashOtp('654321', 'salt_b');
      const emailCodeHash = await hashOtp('112233', 'email_verify_salt_b');

      const buyerJwt = await createSignedToken('mem_w3_buyer', TEST_JWT_SECRET);
      const oauthJwt = await createSignedToken('mem_w3_oauth', TEST_JWT_SECRET);
      const resJwt = await createSignedToken('mem_w3_res', TEST_JWT_SECRET);
      const supJwt = await createSignedToken('mem_w3_sup', TEST_JWT_SECRET);
      const adminJwt = await createSignedToken('mem_w3_admin', TEST_JWT_SECRET);
      sqlite.prepare('UPDATE members SET session_token = ?, recovery_otp_hash = ?, otp_expires_at = ?, otp_attempts = 0, email_verify_code_hash = ?, email_verify_expires_at = ?, email_verify_attempts = 0 WHERE id = ?')
        .run(buyerJwt, otpHashOk, futureExpMs, emailCodeHash, futureExpMs, 'mem_w3_buyer');
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(oauthJwt, 'mem_w3_oauth');
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(resJwt, 'mem_w3_res');
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(supJwt, 'mem_w3_sup');
      sqlite.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(adminJwt, 'mem_w3_admin');

      const usrKeyBuyer = await generateUserAiApiKey('mem_w3_buyer');
      const usrKeySellerNoWd = await generateUserAiApiKey('mem_w3_res');
      const usrKeyBanTarget = await generateUserAiApiKey('mem_w3_sup');
      const usrKeyOauth = await generateUserAiApiKey('mem_w3_oauth');

      const masterRaw = 'wcg_master_downgraded_001';
      const expiredIconRaw = 'wcg_expired_icon_key_001';
      const [masterHash, expIconHash] = await Promise.all([sha256Hex(masterRaw), sha256Hex(expiredIconRaw)]);

      sqlite.exec(`
        INSERT INTO user_ai_api_keys (
          id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, is_active, created_at, updated_at
        ) VALUES
          ('uak_b1', 'mem_w3_buyer', 'Buyer Key', '${usrKeyBuyer.keyHash}', '${usrKeyBuyer.keyPrefix}', '["FULL_ACCOUNT"]', '{"wallet_view":true,"wallet_pay":false,"auto_approve_pay":false,"wallet_deposit":false,"seller_withdraw":false}', 1, '${nowIso}', '${nowIso}'),
          ('uak_res1', 'mem_w3_res', 'Reseller NoWd', '${usrKeySellerNoWd.keyHash}', '${usrKeySellerNoWd.keyPrefix}', '["FULL_ACCOUNT"]', '{"wallet_view":true,"wallet_pay":false,"auto_approve_pay":false,"wallet_deposit":false,"seller_withdraw":false}', 1, '${nowIso}', '${nowIso}'),
          ('uak_sup1', 'mem_w3_sup', 'Sup Ban Target', '${usrKeyBanTarget.keyHash}', '${usrKeyBanTarget.keyPrefix}', '["FULL_ACCOUNT"]', '{"wallet_view":true,"wallet_pay":false,"auto_approve_pay":false,"wallet_deposit":false,"seller_withdraw":true}', 1, '${nowIso}', '${nowIso}'),
          ('uak_oauth1', 'mem_w3_oauth', 'OAuth Key', '${usrKeyOauth.keyHash}', '${usrKeyOauth.keyPrefix}', '["FULL_ACCOUNT"]', '{"wallet_view":true,"wallet_pay":false,"auto_approve_pay":false,"wallet_deposit":false,"seller_withdraw":false}', 1, '${nowIso}', '${nowIso}');

        INSERT INTO mission_ai_api_keys (
          id, key_name, api_key_hash, key_prefix, scope, is_active, expires_at, created_at
        ) VALUES
          ('key_system_master', 'Downgraded Master', '${masterHash}', 'wcg_mast***', 'GAME_ICONS_FULL', 1, '', '${nowIso}'),
          ('key_icon_exp', 'Expired Icon Key', '${expIconHash}', 'wcg_expi***', 'GAME_ICONS_FULL', 1, '2020-01-01T00:00:00Z', '${nowIso}');

        INSERT INTO seller_momo_transactions (id, shop_id, amount_vnd, gateway_trans_id, status, created_at)
        VALUES ('mm_tx_guard_1', 'sel_w3_res', 50000, 'MM_GUARD_1', 'UNMATCHED', '${nowIso}');

        INSERT INTO seller_sepay_transactions (
          id, seller_id, sepay_tx_id, gateway, account_number, amount_in, transaction_content, status, fee_charged_core, created_at
        ) VALUES ('sp_tx_guard_1', 'sel_w3_res', 'SP_GUARD_1', 'MBBank', '8881110002', 50000, 'UNMATCHED', 'UNMATCHED', 0, '${nowIso}');
      `);

      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY, PASSWORD_PEPPER: 'w3_test_password_pepper_32chars!' };

      // 7a. verify-email atomic rate limits & < 5 attempts
      const badVerify = await verifyEmailPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ action: 'verify_code', code: '000000' }),
        }),
        env,
      } as any);
      assert.equal(badVerify.status, 400);
      const buyerAfterBadVerify: any = sqlite.prepare("SELECT email_verify_attempts FROM members WHERE id = 'mem_w3_buyer'").get();
      assert.equal(buyerAfterBadVerify.email_verify_attempts, 1);

      // 7b. reset-password atomic attempts + successful reset revokes session & user_ai_api_keys
      const badOtpRes = await resetPasswordPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset_password', identifier: 'buyer@w3.local', otpCode: '999999', newPassword: 'StrongPassW3!1' }),
        }),
        env,
      } as any);
      assert.equal(badOtpRes.status, 400);
      const buyerAfterBadOtp: any = sqlite.prepare("SELECT otp_attempts FROM members WHERE id = 'mem_w3_buyer'").get();
      assert.equal(buyerAfterBadOtp.otp_attempts, 1);

      const resetOkRes = await resetPasswordPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset_password', identifier: 'buyer@w3.local', otpCode: '654321', newPassword: 'StrongPassW3!1' }),
        }),
        env,
      } as any);
      assert.equal(resetOkRes.status, 200);
      const buyerResetAfter: any = sqlite.prepare("SELECT session_token, session_revoked_at FROM members WHERE id = 'mem_w3_buyer'").get();
      const buyerKeyAfter: any = sqlite.prepare("SELECT is_active, revoked_at FROM user_ai_api_keys WHERE id = 'uak_b1'").get();
      assert.equal(buyerResetAfter.session_token, null);
      assert.ok(Number(buyerResetAfter.session_revoked_at) > 0);
      assert.equal(buyerKeyAfter.is_active, 0);
      assert.ok(buyerKeyAfter.revoked_at);

      // 7c. Downgraded key_system_master cannot pass authenticateAdmin
      const admBypassCheck = await authenticateAdmin(db, masterRaw, env);
      assert.equal(admBypassCheck.authenticated, false, 'key_system_master with narrow scope must not elevate to ADMIN_FULL');

      // 7d. Expired mission_ai_api_keys rejected with Auth-First 401 on retired /api/games/upload-icon
      const uploadExpRes = await worker.fetch(
        new Request('https://admin-universal-mall.pages.dev/api/games/upload-icon', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-API-Key': expiredIconRaw },
          body: JSON.stringify({ slug: 'test', imageUrl: 'https://cdn.example.com/i.png' }),
        }),
        env,
        { waitUntil: () => {}, passThroughOnException: () => {} } as any
      );
      assert.equal(uploadExpRes.status, 401);

      // 7e. resolveUserAiEndpointPolicy blocks seller webhooks & telegram-bot writes; MoMo & SePay resolve require seller_withdraw
      assert.equal(resolveUserAiEndpointPolicy('/api/seller/webhooks', 'POST').kind, 'FORBIDDEN');
      assert.equal(resolveUserAiEndpointPolicy('/api/seller/telegram-bot', 'PUT').kind, 'FORBIDDEN');

      const momoGuardRes = await handleResolveSellerMomoTx(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo/transactions/mm_tx_guard_1/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${usrKeySellerNoWd.rawKey}` },
            body: JSON.stringify({ note: 'AI key resolve without permission' }),
          }),
          env,
        },
        'mm_tx_guard_1'
      );
      assert.equal(momoGuardRes.status, 403);

      const sepayGuardRes = await handleResolveSellerSepayTx(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/transactions/sp_tx_guard_1/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${usrKeySellerNoWd.rawKey}` },
            body: JSON.stringify({ action: 'MARK_BANK_REFUNDED', note: 'AI key resolve without permission' }),
          }),
          env,
        },
        'sp_tx_guard_1'
      );
      assert.equal(sepayGuardRes.status, 403);

      // 7f. Google OAuth hasLocalPassword false & Step-Up mode = oauth
      assert.equal(hasLocalPassword('oauth_google_disabled_w3_tok'), false);
      const oauthKeysGet = await getUserAiKeys({
        request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
          method: 'GET',
          headers: { Authorization: `Bearer ${oauthJwt}` },
        }),
        env,
      });
      const oauthKeysJson: any = await oauthKeysGet.json();
      assert.equal(oauthKeysJson.account_security?.auth_mode, 'oauth');

      const oauthStepUp403 = await putUserAiKey({
        params: { id: 'uak_oauth1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys/uak_oauth1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${oauthJwt}` },
          body: JSON.stringify({ wallet_permissions: { payment_enabled: true, wallet_pay: true } }),
        }),
        env,
      } as any);
      assert.equal(oauthStepUp403.status, 403);

      const oauthStepUp200 = await putUserAiKey({
        params: { id: 'uak_oauth1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys/uak_oauth1', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${oauthJwt}` },
          body: JSON.stringify({
            wallet_permissions: { payment_enabled: true, wallet_pay: true },
            oauth_confirm_email: 'oauth@w3.local',
            confirm_phrase: 'ENABLE_PAYMENT',
          }),
        }),
        env,
      } as any);
      assert.equal(oauthStepUp200.status, 200);

      // 7g. Admin banning member revokes session_token, sets session_revoked_at & revokes user_ai_api_keys
      const banRes = await putAdminMember({
        params: { id: 'mem_w3_sup' },
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/mem_w3_sup', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminJwt}` },
          body: JSON.stringify({ status: 'BANNED' }),
        }),
        env,
      } as any);
      assert.equal(banRes.status, 200);
      const supAfterBan: any = sqlite.prepare("SELECT status, session_token, session_revoked_at FROM members WHERE id = 'mem_w3_sup'").get();
      const supKeyAfterBan: any = sqlite.prepare("SELECT is_active, revoked_at FROM user_ai_api_keys WHERE id = 'uak_sup1'").get();
      assert.equal(supAfterBan.status, 'BANNED');
      assert.equal(supAfterBan.session_token, null);
      assert.ok(Number(supAfterBan.session_revoked_at) > 0);
      assert.equal(supKeyAfterBan.is_active, 0);
      assert.ok(supKeyAfterBan.revoked_at);
    } finally {
      sqlite.close();
    }
  });

  console.log(`\nALL ${passed} WAVE 3 SUITE #74 CHECKS PASSED!`);
}

main().catch((err) => {
  console.error('❌ Suite #74 failed:', err);
  process.exit(1);
});
