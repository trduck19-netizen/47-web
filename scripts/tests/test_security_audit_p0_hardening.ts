/**
 * Suite #112 — Security Audit P0 Hardening (CRITICAL-01..09, HIGH-01..05)
 * Verifies every P0 security fix end-to-end against real D1 prod schema (`createProdSchemaD1Harness`).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  SYNC_BRIDGE_HTML_CSP,
  UNSUBSCRIBE_HTML_CSP,
  isUnsubscribeHtmlPathname,
} from '../../functions/services/html_security_headers';
import * as unsubscribeApi from '../../functions/api/notifications/unsubscribe';
import { getBankBin } from '../../functions/services/marketplace_service';
import {
  DIRECT_SELLER_PAYMENT_CHANNELS,
  isDirectSellerPaymentChannel,
  settleDirectGatewayOrders,
} from '../../functions/services/seller_gateway_shared';
import {
  createOrReuseUniversalQrIntent,
  recordUniversalQrEventAtomic,
  settleUniversalQrIntentAtomic,
  verifyAndParseUniversalQrWebhook,
} from '../../functions/services/seller_universal_qr_service';
import {
  verifyAndSettleX402DirectPayment,
} from '../../functions/services/seller_crypto_service';
import { settleSubscriptionCycleFromX402Direct } from '../../functions/services/billing_service';
import * as sepayWebhookApi from '../../functions/api/webhooks/sepay';
import * as x402VerifyApi from '../../functions/api/seller-orders/multi/[id]/x402-verify';
import * as verifySepayApi from '../../functions/api/seller-orders/multi/[id]/verify-sepay';
import { createSellerDigitalBundle } from '../../functions/services/digital_bundle_service';
import { handleSellerMcpRequest } from '../../functions/routes/mcp_seller_routes';
import { handleBuyerMcpRequest } from '../../functions/routes/mcp_buyer_routes';
import { handleSellerRemoteMcpEndpointRequest } from '../../functions/api/seller/mcp-endpoint/index';
import * as sellerMomoApi from '../../functions/api/seller/momo/index';
import * as sellerOrderDetailApi from '../../functions/api/seller/orders/[id]';
import * as sellerDisputesApi from '../../functions/api/seller/disputes/index';
import * as sellerIndexApi from '../../functions/api/seller/index';
import * as authMeApi from '../../functions/api/auth/me';
import * as telegramAdminApi from '../../functions/api/telegram/admin';
import { verifyStoreApiAccess, generateStoreApiKey } from '../../functions/services/store_api_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { executeAdminOrderRefundAuthoritative } from '../../functions/services/order_refund_service';
import { TIER0_RESTRICTED_SCOPE_LIST, TIER0_RESTRICTED_SCOPES } from '../../src/shared/tier0Scopes';

const JWT_SECRET = 'suite112-p0-jwt-secret-32bytes-minimum-ok';
const CODE_KEY = 'suite112-p0-code-key-32bytes-minimum-ok!';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

async function main() {
  console.log('🧪 [Suite #112] Security Audit P0 Hardening (CRITICAL-01..09, HIGH-01..05)');
  let passed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  }

  // 1. CRITICAL-01: sync-bridge.html & _headers & html_security_headers
  await test('1. [CRITICAL-01] sync-bridge removes WCG_CROSS_SYNC_GET, localhost allowlist, adds COOP & unsubscribe CSP', async () => {
    const bridgeHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/sync-bridge.html'), 'utf8');
    const headersFile = fs.readFileSync(path.resolve(process.cwd(), 'public/_headers'), 'utf8');
    assert.ok(!bridgeHtml.includes('WCG_CROSS_SYNC_GET'), 'sync-bridge.html must NOT expose WCG_CROSS_SYNC_GET');
    assert.ok(bridgeHtml.includes('event.source !== window.parent'), 'sync-bridge.html must verify event.source === window.parent');
    assert.ok(!headersFile.includes('http://localhost:*'), '_headers must NOT allow http://localhost:* frame-ancestors');
    assert.ok(headersFile.includes('Cross-Origin-Opener-Policy: same-origin'), '_headers must set COOP same-origin on /sync-bridge*');
    assert.ok(!SYNC_BRIDGE_HTML_CSP.includes('localhost'), 'SYNC_BRIDGE_HTML_CSP must NOT include localhost');
    assert.ok(UNSUBSCRIBE_HTML_CSP.includes("default-src 'none'"), 'UNSUBSCRIBE_HTML_CSP must block scripts');
    assert.equal(isUnsubscribeHtmlPathname('/api/notifications/unsubscribe'), true);
  });

  // 2. CRITICAL-02: /api/notifications/unsubscribe XSS escape + token requirement + authed fallback
  await test('2. [CRITICAL-02] Unsubscribe escapes XSS, sets strict CSP, blocks unauthenticated email-only POST, accepts token & authed self-POST', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      await db.prepare(`
        INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
        VALUES ('mem_u1', 'u1', 'User 1', 'u1@example.com', 'h', 'USER', 'ACTIVE', ?, ?)
      `).bind(nowIso, nowIso).run();
      await db.prepare(`
        INSERT INTO email_subscribers (id, email, unsubscribe_token, is_active, created_at, updated_at)
        VALUES ('sub_1', 'u1@example.com', 'tok_secret_unsub_112', 1, ?, ?)
      `).bind(nowIso, nowIso).run();

      // GET with XSS payload & no valid token -> must NOT reflect raw <script> and must set UNSUBSCRIBE_HTML_CSP
      const xssGet = await unsubscribeApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/notifications/unsubscribe?email=<script>alert(1)</script>`),
        env: { DB: db },
      });
      const html = await xssGet.text();
      assert.ok(!html.includes('<script>alert(1)</script>'), 'Reflected XSS must be blocked');
      assert.equal(xssGet.headers.get('Content-Security-Policy'), UNSUBSCRIBE_HTML_CSP);
      assert.equal(xssGet.headers.get('X-Frame-Options'), 'DENY');

      // POST without token & without auth -> 400 UNSUBSCRIBE_TOKEN_REQUIRED
      const unauthPost = await unsubscribeApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/unsubscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'u1@example.com' }),
        }),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(unauthPost.status, 400);
      assert.equal(((await unauthPost.json()) as any).code, 'UNSUBSCRIBE_TOKEN_REQUIRED');

      // POST with valid unsubscribe_token -> 200 & sets is_active = 0
      const tokPost = await unsubscribeApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/unsubscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'tok_secret_unsub_112' }),
        }),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(tokPost.status, 200);
      const subAfter = await db.prepare('SELECT is_active FROM email_subscribers WHERE id = ?').bind('sub_1').first<any>();
      assert.equal(Number(subAfter.is_active), 0);

      // Re-enable and verify authenticated self-POST works
      await db.prepare('UPDATE email_subscribers SET is_active = 1 WHERE id = ?').bind('sub_1').run();
      const memberJwt = await createSignedToken('mem_u1', JWT_SECRET);
      const selfPost = await unsubscribeApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/notifications/unsubscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberJwt}` },
          body: JSON.stringify({ email: 'u1@example.com' }),
        }),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(selfPost.status, 200);
      const subAfter2 = await db.prepare('SELECT is_active FROM email_subscribers WHERE id = ?').bind('sub_1').first<any>();
      assert.equal(Number(subAfter2.is_active), 0);
    } finally {
      harness.raw.close();
    }
  });

  // 3. CRITICAL-03 & CRITICAL-06: DIRECT_UNIVERSAL_QR SSOT & Complete NAPAS VietQR BIN Map
  await test('3. [CRITICAL-03 & CRITICAL-06] DIRECT_UNIVERSAL_QR in channel SSOT & NAPAS VietQR BIN lookup prevents SACOMBANK/EXIMBANK -> MB & throws on unknown', async () => {
    assert.ok(DIRECT_SELLER_PAYMENT_CHANNELS.includes('DIRECT_UNIVERSAL_QR'));
    assert.equal(isDirectSellerPaymentChannel('DIRECT_UNIVERSAL_QR'), true);
    assert.equal(isDirectSellerPaymentChannel('CORE'), false);

    assert.equal(getBankBin('SACOMBANK'), '970403', 'SACOMBANK must resolve to 970403, NOT MB 970422');
    assert.equal(getBankBin('EXIMBANK'), '970431', 'EXIMBANK must resolve to 970431, NOT MB 970422');
    assert.equal(getBankBin('MB'), '970422');
    assert.equal(getBankBin('MB Bank'), '970422');
    assert.equal(getBankBin('TPBank'), '970423');
    assert.equal(getBankBin('Vietcombank'), '970436');
    assert.equal(getBankBin('970415'), '970415');
    assert.throws(() => getBankBin('UNKNOWN_FAKE_BANK_XYZ'), /INVALID_VIETQR_BANK/);

    const createQrSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/api/orders/create-qr.ts'), 'utf8');
    assert.ok(!createQrSrc.includes('const BANK_BIN_MAP'), 'orders/create-qr.ts must not duplicate BANK_BIN_MAP');
  });

  // 4. CRITICAL-04 & CRITICAL-05: Platform voucher blocked on Direct gateways + Affiliate fail-closed + Bundle affiliate forbidden
  await test('4. [CRITICAL-04 & CRITICAL-05] Platform voucher blocked on X402/verify-sepay/direct settle; unreserved affiliate & bundle affiliate blocked', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const expIso = new Date(Date.now() + 900_000).toISOString();
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, created_at, updated_at)
                    VALUES ('mem_s4', 's4', 'Seller 4', 's4@e.com', 'h', 'SELLER', 'ACTIVE', 500000, ?, ?),
                           ('mem_sup4', 'sup4', 'Supplier 4', 'sup4@e.com', 'h', 'SELLER', 'ACTIVE', 500000, ?, ?),
                           ('mem_b4', 'b4', 'Buyer 4', 'b4@e.com', 'h', 'USER', 'ACTIVE', 500000, ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_s4', 'mem_s4', 'Shop 4', 'shop-4', 'ACTIVE', ?, ?),
                           ('sel_sup4', 'mem_sup4', 'Supplier 4', 'sup-4', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, is_affiliate, origin_product_id, fulfillment_mode, created_at, updated_at)
                    VALUES ('prod_aff4', 'sel_s4', 'steam', 'Aff Item', '/logo.webp', 50000, 'APPROVED', 'digital', 1, 'prod_orig4', 'AUTO_VAULT', ?, ?),
                           ('prod_norm4', 'sel_s4', 'steam', 'Norm Item', '/logo.webp', 50000, 'APPROVED', 'digital', 0, NULL, 'AUTO_VAULT', ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, platform_voucher_code, platform_discount_core, status, expires_at, created_at, updated_at)
                    VALUES ('pord_pv4', 'PPV4', 'mem_b4', 'b4@e.com', 50000, 'PLAT10K', 10000, 'PENDING_PAYMENT', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, gateway_payee_seller_id, product_id, product_name, price_core, status, product_type, expires_at, created_at, updated_at)
                    VALUES ('sord_pv4', 'SPV4', 'pord_pv4', 'mem_b4', 'sel_s4', 'sel_s4', 'prod_aff4', 'Aff Item', 50000, 'PENDING_PAYMENT', 'digital', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
      ]);

      // Bundle affiliate product must be rejected
      await db.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES ('digital_feature.pick_bundle', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
        .bind(JSON.stringify({ enabled: true, version: 1, config: { quote_ttl_minutes: 15, allow_voucher_stacking: false } }), nowIso).run();
      const bundleVal = await createSellerDigitalBundle(db, 'sel_s4', {
        title_vi: 'Aff Bundle Test',
        required_pick_count: 2,
        discount_type: 'PERCENT',
        discount_value: 10,
        items: [
          { product_id: 'prod_norm4', max_qty_per_bundle: 2 },
          { product_id: 'prod_aff4', max_qty_per_bundle: 2 },
        ],
      });
      assert.equal(bundleVal.ok, false);
      assert.equal(bundleVal.code, 'BUNDLE_AFFILIATE_FORBIDDEN');

      // x402-verify & verify-sepay must reject parent with platform voucher
      const buyerJwt = await createSignedToken('mem_b4', JWT_SECRET);
      const x402Res = await x402VerifyApi.onRequestPost({
        params: { id: 'pord_pv4' },
        request: new Request(`${ORIGIN}/api/seller-orders/multi/pord_pv4/x402-verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ seller_id: 'sel_s4' }),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(x402Res.status, 400);
      assert.equal(((await x402Res.json()) as any).code, 'PLATFORM_VOUCHER_CORE_ONLY');

      const vsRes = await verifySepayApi.onRequestPost({
        params: { id: 'pord_pv4' },
        request: new Request(`${ORIGIN}/api/seller-orders/multi/pord_pv4/verify-sepay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({}),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(vsRes.status, 400);
      assert.equal(((await vsRes.json()) as any).code, 'PLATFORM_VOUCHER_CORE_ONLY');

      // settleDirectGatewayOrders must also refuse parent with platform voucher
      const ordRow = await db.prepare('SELECT * FROM seller_orders WHERE id = ?').bind('sord_pv4').first<any>();
      const dgRes = await settleDirectGatewayOrders({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        sellerId: 'sel_s4',
        paymentMethod: 'DIRECT_UNIVERSAL_QR',
        paymentChannel: 'DIRECT_UNIVERSAL_QR',
        gatewayTransId: 'tx_pv4',
        pendingOrders: [ordRow],
        parentOrderId: 'pord_pv4',
        actorTag: 'test',
      });
      assert.equal(dgRes.settledCount, 0, 'Direct settlement must refuse parent order with platform voucher');

      // Unreserved wallet-backed affiliate order must fail-closed (settledCount === 0)
      await db.prepare(`UPDATE seller_parent_orders SET platform_voucher_code = NULL, platform_discount_core = 0 WHERE id = 'pord_pv4'`).run();
      await db.prepare(`UPDATE seller_orders SET is_affiliate_order = 1, supplier_seller_id = 'sel_sup4', affiliate_wholesale_reserved_core = 0 WHERE id = 'sord_pv4'`).run();
      await db.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
        .bind(JSON.stringify({ platform_wallet_enabled: true }), nowIso).run();
      const affOrd = await db.prepare('SELECT * FROM seller_orders WHERE id = ?').bind('sord_pv4').first<any>();
      const dgAff = await settleDirectGatewayOrders({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        sellerId: 'sel_s4',
        paymentMethod: 'DIRECT_UNIVERSAL_QR',
        paymentChannel: 'DIRECT_UNIVERSAL_QR',
        gatewayTransId: 'tx_aff_unres',
        pendingOrders: [affOrd],
        parentOrderId: 'pord_pv4',
        actorTag: 'test',
      });
      assert.equal(dgAff.settledCount, 0, 'Unreserved affiliate order must NOT settle or deliver code');
    } finally {
      harness.raw.close();
    }
  });

  // 5. CRITICAL-07 & HIGH-02: OpenPix status check, intent expiry clamp, retryable PENDING_SETTLE, no empty PAID intent
  await test('5. [CRITICAL-07 & HIGH-02] OpenPix blocks CHARGE_CREATED; intent expiry clamped; retryable PENDING_SETTLE; zero-order intent stays non-PAID', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      // OpenPix CHARGE_CREATED must NOT emit payable event (isTestPing = true)
      const gwStub: any = {
        id: 'gw_opx',
        seller_id: 'sel_opx',
        provider_code: 'OPENPIX',
        preset_code: '',
        engine_type: 'API_DYNAMIC_QR',
        settlement_currency: 'BRL',
        match_mode: 'API_ORDER_ID',
        credentials_encrypted: null,
        is_enabled: 1,
        admin_locked: 0,
      };
      const fakeEnv = { MARKETPLACE_CODE_KEY: CODE_KEY };
      const createdBody = JSON.stringify({ event: 'OPENPIX:CHARGE_CREATED', charge: { status: 'ACTIVE', value: 1000, correlationID: 'P47TEST1234' } });
      const createdEvt = await verifyAndParseUniversalQrWebhook({
        request: new Request(`${ORIGIN}/api/webhooks/qr/openpix/seller/sel_opx`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-webhook-secret': 'opx_sec_112' },
          body: createdBody,
        }),
        rawBody: createdBody,
        gateway: gwStub,
        creds: { webhook_secret: 'opx_sec_112' },
      });
      assert.equal(createdEvt.verified, true);
      assert.equal(createdEvt.events[0]?.isTestPing, true, 'OPENPIX:CHARGE_CREATED must be ignored as non-completed');

      const completedBody = JSON.stringify({ event: 'OPENPIX:CHARGE_COMPLETED', charge: { status: 'COMPLETED', value: 1000, correlationID: 'P47TEST1234', transactionID: 'opx_tx_1' } });
      const completedEvt = await verifyAndParseUniversalQrWebhook({
        request: new Request(`${ORIGIN}/api/webhooks/qr/openpix/seller/sel_opx`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-webhook-secret': 'opx_sec_112' },
          body: completedBody,
        }),
        rawBody: completedBody,
        gateway: gwStub,
        creds: { webhook_secret: 'opx_sec_112' },
      });
      assert.equal(completedEvt.verified, true);
      assert.equal(completedEvt.events[0]?.isTestPing, false);

      // Retryable PENDING_SETTLE
      const ev1 = await recordUniversalQrEventAtomic({
        db,
        eventNamespace: 'OPENPIX',
        externalTxId: 'tx_retry_1',
        sellerId: 'sel_opx',
        intentId: 'qri_1',
        receivedMinorAmount: 1000,
        currency: 'BRL',
        processResult: 'PENDING_SETTLE',
        rawPayloadForDigest: 'raw1',
      });
      assert.equal(ev1.inserted, true);
      const ev2 = await recordUniversalQrEventAtomic({
        db,
        eventNamespace: 'OPENPIX',
        externalTxId: 'tx_retry_1',
        sellerId: 'sel_opx',
        intentId: 'qri_1',
        receivedMinorAmount: 1000,
        currency: 'BRL',
        processResult: 'PENDING_SETTLE',
        rawPayloadForDigest: 'raw1',
      });
      assert.equal(ev2.duplicate, false, 'PENDING_SETTLE must be retryable on transient failure');
      assert.equal(ev2.retryablePending, true);

      // Intent expiry clamped to orderExpiresAtIso & zero-order intent must NOT turn PAID
      await db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
                        VALUES ('mem_q5', 'q5', 'Q5', 'q5@e.com', 'h', 'SELLER', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso).run();
      await db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                        VALUES ('sel_q5', 'mem_q5', 'Shop Q5', 'shop-q5', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso).run();
      await db.prepare(`INSERT INTO seller_qr_gateways (id, seller_id, provider_code, preset_code, engine_type, display_label, settlement_currency, match_mode, public_account_json, is_enabled, admin_locked, priority_order, created_at, updated_at)
                        VALUES ('gw_q5', 'sel_q5', 'LOCAL_VIETQR', '', 'LOCAL_EMVCO', 'VietQR', 'VND', 'MEMO_AND_AMOUNT', '{"bank_name":"MBBank","account_number":"123456","account_holder":"TEST"}', 1, 0, 10, ?, ?)`).bind(nowIso, nowIso).run();
      const gwRow = await db.prepare('SELECT * FROM seller_qr_gateways WHERE id = ?').bind('gw_q5').first<any>();
      const shortCap = new Date(Date.now() + 180_000).toISOString();
      const { intent } = await createOrReuseUniversalQrIntent({
        db,
        env: fakeEnv,
        parentOrderId: 'pord_empty_5',
        payeeSellerId: 'sel_q5',
        orderIds: ['ord_nonexistent_5'],
        orderCode: 'ORD5',
        amountCore: 50000,
        gateway: gwRow,
        origin: ORIGIN,
        orderExpiresAtIso: shortCap,
      });
      assert.ok(Date.parse(intent.expires_at) <= Date.parse(shortCap) + 1000, 'Intent expires_at must be clamped to order expiry');

      const emptySettle = await settleUniversalQrIntentAtomic({
        db,
        env: fakeEnv,
        intent,
        paidMinorAmount: intent.payable_minor_amount,
        gatewayTransId: 'tx_empty_5',
        actorTag: 'test',
      });
      assert.equal(emptySettle.settled, false);
      assert.equal(emptySettle.noPendingOrders, true);
      const intentRow = await db.prepare('SELECT status FROM seller_qr_payment_intents WHERE id = ?').bind(intent.id).first<any>();
      assert.equal(intentRow.status, 'PENDING', 'Intent with 0 settleable orders must NOT become PAID');
    } finally {
      harness.raw.close();
    }
  });

  // 6. HIGH-03 & HIGH-04: X402 old tx rejected, billing X402 requires RPC, SePay account mismatch rejected
  await test('6. [HIGH-03 & HIGH-04] X402 blocks old block timestamp & fake billing txHash; SePay enforces accountNumber mismatch', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const expIso = new Date(Date.now() + 900_000).toISOString();
      const wallet = '0x111122223333444455556666777788889999bbbb';
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
                    VALUES ('mem_x6', 'x6', 'X6', 'x6@e.com', 'h', 'SELLER', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_x6', 'mem_x6', 'Shop X6', 'shop-x6', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_crypto_config (seller_id, shop_id, provider, merchant_id, is_active, admin_locked, x402_wallet_address, x402_network, created_at, updated_at)
                    VALUES ('sel_x6', 'sel_x6', 'X402_DIRECT', '', 1, 0, ?, 'BASE_USDC', ?, ?)`).bind(wallet, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, status, expires_at, created_at, updated_at)
                    VALUES ('pord_x6', 'PX6', 'mem_x6', 'x6@e.com', 50000, 'PENDING_PAYMENT', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, gateway_payee_seller_id, product_id, product_name, price_core, status, product_type, expires_at, created_at, updated_at)
                    VALUES ('sord_x6', 'SX6', 'pord_x6', 'mem_x6', 'sel_x6', 'sel_x6', 'prod_x6', 'Item X6', 50000, 'PENDING_PAYMENT', 'digital', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
      ]);

      const cfg = await db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ?').bind('sel_x6').first<any>();
      const ord = await db.prepare('SELECT * FROM seller_orders WHERE id = ?').bind('sord_x6').first<any>();
      const oldTsHex = `0x${Math.floor(Date.now() / 1000 - 3600).toString(16)}`; // 1 hour BEFORE order creation
      const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
      const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      const paddedFrom = '0x0000000000000000000000009999999999999999999999999999999999999999';
      const paddedTo = `0x${'0'.repeat(24)}${wallet.slice(2).toLowerCase()}`;
      const tenUsdcRawHex = `0x${(10_000_000n).toString(16).padStart(64, '0')}`;
      const mockOldRpc: typeof fetch = async (_url, init) => {
        const b = JSON.parse(String(init?.body || '{}'));
        if (b.method === 'eth_chainId') return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2105' });
        if (b.method === 'eth_blockNumber') return Response.json({ jsonrpc: '2.0', id: 1, result: '0x200' });
        if (b.method === 'eth_getBlockByNumber') return Response.json({ jsonrpc: '2.0', id: 1, result: { number: '0x100', timestamp: oldTsHex } });
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            status: '0x1',
            blockNumber: '0x100',
            logs: [{ address: BASE_USDC, topics: [TRANSFER_TOPIC, paddedFrom, paddedTo], data: tenUsdcRawHex }],
          },
        });
      };
      const oldRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg,
        parentOrderId: 'pord_x6',
        pendingOrders: [ord],
        txHash: '0x' + 'cd'.repeat(32),
        fetchImpl: mockOldRpc,
      });
      assert.equal(oldRes.httpStatus, 400);
      assert.equal(oldRes.code, 'X402_TX_TOO_OLD');

      // Billing cycle X402 with fake txHash (empty RPC logs) must fail!
      await db.batch([
        db.prepare(`INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, origin_order_id, origin_order_code, billing_mode, interval_hours, grace_minutes, unit_price_core, status, current_period_start, current_period_end, next_due_at, created_at, updated_at)
                    VALUES ('sub_x6', 'sel_x6', 'mem_x6', 'prod_x6', 'sord_x6', 'SX6', 'PREPAID_CYCLE', 1, 0, 5000, 'ACTIVE', ?, ?, ?, ?, ?)`).bind(nowIso, expIso, expIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at)
                    VALUES ('cyc_x6', 'sub_x6', 'sel_x6', 'mem_x6', 2, 5000, 'SUB-QR-X6', ?, ?, ?, 'PENDING', ?, ?)`).bind(nowIso, expIso, nowIso, nowIso, nowIso),
      ]);
      const fakeRpc: typeof fetch = async (_url, init) => {
        const b = JSON.parse(String(init?.body || '{}'));
        if (b.method === 'eth_chainId') return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2105' });
        if (b.method === 'eth_blockNumber') return Response.json({ jsonrpc: '2.0', id: 1, result: '0x200' });
        if (b.method === 'eth_getBlockByNumber') return Response.json({ jsonrpc: '2.0', id: 1, result: { number: '0x100', timestamp: `0x${Math.floor(Date.now() / 1000).toString(16)}` } });
        return Response.json({ jsonrpc: '2.0', id: 1, result: { status: '0x1', blockNumber: '0x100', logs: [] } });
      };
      const fakeCycleRes = await settleSubscriptionCycleFromX402Direct(
        db,
        { MARKETPLACE_CODE_KEY: CODE_KEY, fetchImpl: fakeRpc },
        { sellerId: 'sel_x6', cycleId: 'cyc_x6', txHash: '0x' + 'ee'.repeat(32), network: 'BASE_USDC', amountVnd: 5000 }
      );
      assert.equal(fakeCycleRes.ok, false);
      assert.equal(fakeCycleRes.code, 'X402_WALLET_OR_TOKEN_MISMATCH');

      // SePay webhook accountNumber mismatch when configured
      await db.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_admin_sepay_v4', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
        .bind(JSON.stringify({ accountNumber: '999988887777', paymentPrefix: 'UM' }), nowIso).run();
      const mismatchRes = await sepayWebhookApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/webhooks/sepay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Apikey sepay_secret_112_long_ok' },
          body: JSON.stringify({ id: 911201, gateway: 'MBBank', accountNumber: '111122223333', transferAmount: 50000, transferType: 'in', content: 'UM x6' }),
        }),
        env: { DB: db, SEPAY_WEBHOOK_SECRET: 'sepay_secret_112_long_ok' },
      } as any);
      assert.equal(mismatchRes.status, 200);
      assert.equal(((await mismatchRes.json()) as any).status, 'ACCOUNT_MISMATCH');
      const sepaySrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/api/webhooks/sepay.ts'), 'utf8');
      assert.ok(!sepaySrc.includes('FROM members\n        `'), 'SePay webhook must NOT full-scan members');
    } finally {
      harness.raw.close();
    }
  });

  // 7. CRITICAL-08: Subaccount RBAC tightening, Seller MCP READ_ONLY, code masking, refund revokes R2 grant
  await test('7. [CRITICAL-08] VIEW_ORDERS subaccount blocked on gateways/MCP-write/RemoteMCP; code masked; refund revokes digital_file_grants', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, created_at, updated_at)
                    VALUES ('mem_own8', 'own8', 'Owner 8', 'own8@e.com', 'h', 'SELLER', 'ACTIVE', 100000, ?, ?),
                           ('mem_sub8', 'sub8', 'Staff 8', 'sub8@e.com', 'h', 'USER', 'ACTIVE', 0, ?, ?),
                           ('mem_buy8', 'buy8', 'Buyer 8', 'buy8@e.com', 'h', 'USER', 'ACTIVE', 0, ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, pending_balance_core, available_balance_core, created_at, updated_at)
                    VALUES ('sel_8', 'mem_own8', 'Shop 8', 'shop-8', 'ACTIVE', 50000, 10000, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
                    VALUES ('subacc_8', 'sel_8', 'mem_sub8', 'sub8@e.com', 'VIEW_ORDERS', 'mem_own8', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, delivered_code, status, payment_channel, product_type, created_at, updated_at)
                    VALUES ('ord_8', 'ORD8', 'mem_buy8', 'sel_8', 'prod_8', 'Key 8', 50000, 'SECRET-KEY-888', 'PAID', 'CORE', 'digital', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_disputes (id, order_id, seller_id, buyer_member_id, reason, status, created_at, updated_at)
                    VALUES ('disp_8', 'ord_8', 'sel_8', 'mem_buy8', 'Test', 'OPEN', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO digital_file_grants (id, order_id, buyer_member_id, seller_id, product_id, release_id, status, max_downloads, download_count, created_at, updated_at)
                    VALUES ('dfg_8', 'ord_8', 'mem_buy8', 'sel_8', 'prod_8', 'rel_8', 'ACTIVE', 5, 0, ?, ?)`).bind(nowIso, nowIso),
      ]);

      const subJwt = await createSignedToken('mem_sub8', JWT_SECRET);
      const env = { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY } as any;

      // Subaccount VIEW_ORDERS blocked on GET /api/seller/momo & /api/seller/mcp-endpoint
      const momoRes = await sellerMomoApi.onRequestGet({ request: new Request(`${ORIGIN}/api/seller/momo`, { headers: { Authorization: `Bearer ${subJwt}` } }), env } as any);
      assert.equal(momoRes.status, 403);
      const mcpEpRes = await handleSellerRemoteMcpEndpointRequest({ request: new Request(`${ORIGIN}/api/seller/mcp-endpoint`, { headers: { Authorization: `Bearer ${subJwt}` } }), env }, []);
      assert.equal(mcpEpRes.status, 403);

      // Subaccount VIEW_ORDERS on GET /api/seller gets wallet_hidden: true
      const dashRes = await sellerIndexApi.onRequestGet({ request: new Request(`${ORIGIN}/api/seller`, { headers: { Authorization: `Bearer ${subJwt}` } }), env } as any);
      assert.equal(dashRes.status, 200);
      const dashJson: any = await dashRes.json();
      assert.equal(dashJson.seller.wallet_hidden, true);
      assert.equal(dashJson.seller.available_balance_core, null);

      // Subaccount VIEW_ORDERS on Seller MCP cannot execute create_product (mapped to READ_ONLY)
      const mcpMut = await handleSellerMcpRequest({
        request: new Request(`${ORIGIN}/api/mcp/seller`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${subJwt}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_product', arguments: { name: 'Hack', price_core: 5000 } } }),
        }),
        env,
        ctx: { waitUntil: () => {} } as any,
        pathname: '/api/mcp/seller',
        method: 'POST',
      } as any);
      const mcpMutJson: any = await mcpMut.json();
      assert.equal(mcpMutJson.result.isError, true);
      assert.equal(mcpMutJson.result.structuredContent.code, 'SCOPE_READ_ONLY');

      // Subaccount VIEW_ORDERS sees masked delivered_code in order detail & disputes
      const ordDetRes = await sellerOrderDetailApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/seller/orders/ord_8`, { headers: { Authorization: `Bearer ${subJwt}` } }),
        params: { id: 'ord_8' },
        env,
      } as any);
      const ordDetJson: any = await ordDetRes.json();
      assert.equal(ordDetJson.order.delivered_code, null);
      assert.equal(ordDetJson.order.code_masked, true);

      const dispRes = await sellerDisputesApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/seller/disputes`, { headers: { Authorization: `Bearer ${subJwt}` } }),
        env,
      } as any);
      const dispJson: any = await dispRes.json();
      assert.equal(dispJson.disputes[0].delivered_code, null);

      // Refunding order must clear delivered_code AND revoke digital_file_grants
      const refRes = await executeAdminOrderRefundAuthoritative(db, {
        targetId: 'ord_8',
        refundOpId: 'ref_op_suite112_001',
        reason: 'Suite 112 test refund',
        actorName: 'superadmin',
      });
      assert.equal(refRes.httpStatus, 200);
      assert.equal(refRes.body.success, true);
      const ordAfterRef = await db.prepare('SELECT status, delivered_code FROM seller_orders WHERE id = ?').bind('ord_8').first<any>();
      const grantAfterRef = await db.prepare('SELECT status FROM digital_file_grants WHERE id = ?').bind('dfg_8').first<any>();
      assert.equal(ordAfterRef.status, 'REFUNDED');
      assert.equal(ordAfterRef.delivered_code, null);
      assert.equal(grantAfterRef.status, 'REVOKED');
    } finally {
      harness.raw.close();
    }
  });

  // 8. CRITICAL-09: HITL when daily_spend_limit=0, single-use approval_id replay block, bundle MCP parity
  await test('8. [CRITICAL-09] daily_spend_limit=0 triggers HITL; approval_id transitions to EXECUTED blocking replay', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
                    VALUES ('mem_s9', 's9', 'S9', 's9@e.com', 'h', 'SELLER', 'ACTIVE', ?, ?),
                           ('mem_b9', 'b9', 'B9', 'b9@e.com', 'h', 'USER', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, mcp_eligible, reputation_score, created_at, updated_at)
                    VALUES ('sel_9', 'mem_s9', 'Shop 9', 'shop-9', 'ACTIVE', 1, 95, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, stock_quantity, status, product_type, fulfillment_mode, created_at, updated_at)
                    VALUES ('prod_9', 'sel_9', 'steam', 'Item 9', '/logo.webp', 20000, 10, 'APPROVED', 'digital', 'MANUAL_SERVICE', ?, ?)`).bind(nowIso, nowIso),
      ]);
      // Seed 3 prior buyers for MCP trust gate
      for (let i = 1; i <= 3; i++) {
        await db.prepare(`INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
                          VALUES (?, ?, ?, 'sel_9', 'prod_9', 'Item 9', 20000, 'PAID', ?, ?)`).bind(`hist9_${i}`, `H9-${i}`, `mem_b9_${i}`, nowIso, nowIso).run();
      }
      const { rawKey, keyPrefix, keyHash } = await generateUserAiApiKey('mem_b9');
      await db.prepare(`
        INSERT INTO user_ai_api_keys (id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, daily_spend_limit, max_devices, is_active, created_at, updated_at)
        VALUES ('uak_9', 'mem_b9', 'ZeroCap Key', ?, ?, '["shopping"]', '{"payment_enabled":false}', 0, 5, 1, ?, ?)
      `).bind(keyHash, keyPrefix, nowIso, nowIso).run();

      const env = { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY } as any;
      const callBuyer = async (args: Record<string, any>) => {
        const res = await handleBuyerMcpRequest({
          request: new Request(`${ORIGIN}/api/mcp/buyer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': rawKey },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_direct_order', arguments: args } }),
          }),
          env,
          ctx: { waitUntil: () => {} } as any,
          pathname: '/api/mcp/buyer',
          method: 'POST',
        } as any);
        return (await res.json()) as any;
      };

      // 1st call with daily_spend_limit = 0 -> AWAITING_HUMAN_APPROVAL
      const first = await callBuyer({ product_id: 'prod_9', quantity: 1 });
      assert.equal(first.result.structuredContent.code, 'AWAITING_HUMAN_APPROVAL');
      const approvalId = first.result.structuredContent.approval_id;
      assert.ok(approvalId);

      // Human approves
      await db.prepare(`UPDATE agent_action_approvals SET status = 'APPROVED', updated_at = ? WHERE id = ?`).bind(nowIso, approvalId).run();

      // 2nd call with approved approval_id -> succeeds & transitions approval to EXECUTED
      const second = await callBuyer({ product_id: 'prod_9', quantity: 1, approval_id: approvalId });
      assert.equal(second.result.structuredContent.status, 'PENDING_PAYMENT');
      const appAfter = await db.prepare('SELECT status FROM agent_action_approvals WHERE id = ?').bind(approvalId).first<any>();
      assert.equal(appAfter.status, 'EXECUTED');

      // 3rd call replaying SAME approval_id -> blocked again (AWAITING_HUMAN_APPROVAL, NOT reusing old approval!)
      const replay = await callBuyer({ product_id: 'prod_9', quantity: 1, approval_id: approvalId });
      assert.equal(replay.result.structuredContent.code, 'AWAITING_HUMAN_APPROVAL');
      assert.notEqual(replay.result.structuredContent.approval_id, approvalId);
    } finally {
      harness.raw.close();
    }
  });

  // 9. HIGH-05: Owner BANNED blocks wcg_sk_*, hdr: device spoof prevented, password change revokes AI keys, Telegram masks secrets & validates webhook URL, Tier-0 = 28
  await test('9. [HIGH-05] Banned owner blocks wcg_sk_*; hdr: prevents dev_ spoof; password change revokes AI keys; Telegram masks secrets & guards set_webhook; Tier-0=29', async () => {
    assert.equal(TIER0_RESTRICTED_SCOPE_LIST.length, 29);
    assert.equal(TIER0_RESTRICTED_SCOPES.has('SELLER_DISCORD_BOT_MANAGE'), true);
    assert.equal(TIER0_RESTRICTED_SCOPES.has('BUNDLE_FULL_OPERATIONS'), true);

    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const pwSalt = 'suite112_salt_01';
      const pwHash = await hashPasswordPBKDF2('OldPass!112', pwSalt, CODE_KEY);
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, salt, role, status, created_at, updated_at)
                    VALUES ('mem_ban', 'ban1', 'Banned Owner', 'ban@e.com', 'h', 's', 'SELLER', 'BANNED', ?, ?),
                           ('mem_pw', 'pw1', 'PW User', 'pw1@e.com', ?, ?, 'USER', 'ACTIVE', ?, ?),
                           ('mem_adm', 'adm112', 'Super Admin', 'adm112@e.com', 'h', 's', 'SUPER_ADMIN', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso, pwHash, pwSalt, nowIso, nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_ban', 'mem_ban', 'Banned Shop', 'banned-shop', 'ACTIVE', ?, ?),
                           ('sel_pw', 'mem_pw', 'PW Shop', 'pw-shop', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso, nowIso, nowIso),
      ]);

      // Store API key on BANNED owner must be blocked 403 OWNER_ACCOUNT_BANNED
      const { rawKey: banSk, keyPrefix: banPref } = generateStoreApiKey('sel_ban');
      await db.prepare(`INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, created_at)
                        VALUES ('sak_ban', 'sel_ban', 'Ban Key', ?, ?, 'FULL', 1, 1, ?)`).bind(await computeSha256(banSk), banPref, nowIso).run();
      const banAuth = await verifyStoreApiAccess(
        new Request(`${ORIGIN}/api/seller/products`, { headers: { 'X-Store-Key': banSk } }),
        { DB: db, JWT_SECRET } as any
      );
      assert.equal(banAuth.authorized, false);
      assert.equal(banAuth.status, 403);
      assert.equal(banAuth.code, 'OWNER_ACCOUNT_BANNED');

      // Store API key blocked on /api/seller/discord-bot POST (INTERACTIVE_SESSION_REQUIRED) + hdr: anti-spoof
      const { rawKey: okSk, keyPrefix: okPref } = generateStoreApiKey('sel_pw');
      await db.prepare(`INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, created_at)
                        VALUES ('sak_ok', 'sel_pw', 'OK Key', ?, ?, 'FULL', 1, 1, ?)`).bind(await computeSha256(okSk), okPref, nowIso).run();
      const botWriteRes = await verifyStoreApiAccess(
        new Request(`${ORIGIN}/api/seller/discord-bot`, { method: 'POST', headers: { 'X-Store-Key': okSk } }),
        { DB: db, JWT_SECRET } as any
      );
      assert.equal(botWriteRes.authorized, false);
      assert.equal(botWriteRes.code, 'INTERACTIVE_SESSION_REQUIRED');

      // Anti-spoof: register fallback device without X-Device-Id -> attacker sending X-Device-Id = exact dev_<hash> MUST be rejected as 2nd device!
      const ua = 'VictimBot/1.0';
      const firstCall = await verifyStoreApiAccess(
        new Request(`${ORIGIN}/api/seller/products`, { headers: { 'X-Store-Key': okSk, 'User-Agent': ua, 'CF-Connecting-IP': '10.0.0.1' } }),
        { DB: db, JWT_SECRET } as any
      );
      assert.equal(firstCall.authorized, true);
      const storedDev = await db.prepare('SELECT device_id FROM seller_api_key_devices WHERE key_id = ? LIMIT 1').bind('sak_ok').first<any>();
      assert.ok(String(storedDev.device_id).startsWith('dev_'));

      const spoofCall = await verifyStoreApiAccess(
        new Request(`${ORIGIN}/api/seller/products`, {
          headers: { 'X-Store-Key': okSk, 'User-Agent': 'Attacker/9.0', 'X-Device-Id': storedDev.device_id, 'CF-Connecting-IP': '203.0.113.9' },
        }),
        { DB: db, JWT_SECRET } as any
      );
      assert.equal(spoofCall.authorized, false, 'Attacker sending X-Device-Id matching fallback dev_<hash> MUST NOT hijack slot');
      assert.equal(spoofCall.code, 'DEVICE_LIMIT_EXCEEDED');

      // Password change via PUT /api/auth/me revokes active user_ai_api_keys
      const { keyPrefix: uPref, keyHash: uHash } = await generateUserAiApiKey('mem_pw');
      await db.prepare(`INSERT INTO user_ai_api_keys (id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, is_active, created_at, updated_at)
                        VALUES ('uak_pw1', 'mem_pw', 'Active Key', ?, ?, '["shopping"]', '{"payment_enabled":false}', 1, ?, ?)`).bind(uHash, uPref, nowIso, nowIso).run();
      const pwJwt = await createSignedToken('mem_pw', JWT_SECRET);
      await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(pwJwt, 'mem_pw').run();
      const pwChangeRes = await authMeApi.onRequestPut({
        request: new Request(`${ORIGIN}/api/auth/me`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pwJwt}` },
          body: JSON.stringify({ oldPassword: 'OldPass!112', newPassword: 'NewStrongPass!999' }),
        }),
        env: { DB: db, JWT_SECRET, PASSWORD_PEPPER: CODE_KEY } as any,
      } as any);
      assert.equal(pwChangeRes.status, 200);
      const uakAfterPw = await db.prepare('SELECT is_active, revoked_at FROM user_ai_api_keys WHERE id = ?').bind('uak_pw1').first<any>();
      assert.equal(Number(uakAfterPw.is_active), 0, 'Password change must revoke active user_ai_api_keys');
      assert.ok(uakAfterPw.revoked_at);

      // Telegram Admin GET masks webhook_secret & notify_key; set_webhook rejects arbitrary external domain
      await db.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES ('wcg_telegram_config_v1', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
        .bind(JSON.stringify({ bot_token: '', webhook_secret: 'whsec_super_secret_12345', notify_key: 'nkey_super_secret_67890' }), nowIso).run();
      const admJwt = await createSignedToken('mem_adm', JWT_SECRET);
      await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(admJwt, 'mem_adm').run();
      const tgGetRes = await telegramAdminApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/telegram/admin`, { headers: { Authorization: `Bearer ${admJwt}` } }),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(tgGetRes.status, 200);
      const tgJson: any = await tgGetRes.json();
      assert.ok(!String(tgJson.raw_config.webhook_secret).includes('super_secret'), 'webhook_secret must be masked');
      assert.ok(!String(tgJson.raw_config.notify_key).includes('super_secret'), 'notify_key must be masked');

      await db.prepare(`UPDATE system_settings SET value = ? WHERE key = 'wcg_telegram_config_v1'`)
        .bind(JSON.stringify({ bot_token: '123456:ABC-DEF-TEST-TOKEN', webhook_secret: 'whsec_super_secret_12345', notify_key: 'nkey_super_secret_67890' })).run();
      const badWhRes = await telegramAdminApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/telegram/admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admJwt}` },
          body: JSON.stringify({ action: 'set_webhook', webhook_url: 'https://evil-attacker.example.com/steal' }),
        }),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(badWhRes.status, 400);
      assert.equal(((await badWhRes.json()) as any).code, 'INVALID_WEBHOOK_URL');
    } finally {
      harness.raw.close();
    }
  });

  console.log(`\n🎉 [Suite #112] ALL ${passed}/9 Security Audit P0 Hardening checks PASSED!`);
}

main().catch((err) => {
  console.error('❌ [Suite #112] FAILED:', err);
  process.exit(1);
});
