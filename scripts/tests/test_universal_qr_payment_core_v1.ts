/**
 * Suite #108 — Phase 8 Universal QR Payment Core (v1.2 Final — Gold Master)
 *
 * Covers all 7 verification clusters on real production schema (createProdSchemaD1Harness):
 *  1. Migration 0108 DDL, CHECK(preset_code) invariants, 3 tables & 7 indexes (incl. Partial Unique Index).
 *  2. 8 QR standard vectors (VietQR SSOT, PromptPay, SGQR, KHQR, Pix, UPI, SEPA 12-line, SwissQR 31-line 'EPD').
 *  3. 21-currency BigInt FX (IDR=1.6, KRW=18.5, THB, BRL, VND, USD), FX_SANITY_BOUNDS, 60s RAM cache & Admin FX API.
 *  4. Multi-order grouping (parent_order_id + payeeSellerId + order_ids_json), settleDirectGatewayOrders('DIRECT_UNIVERSAL_QR'),
 *     ACTIVE+TRIAL shop eligibility (Q3), sibling PENDING intent cancellation & directPendingSoExpr expiry protection.
 *  5. Concurrent MOOTA + VMQ presets on 1 seller; isolated 'CUSTOM:<gateway_id>' allowing two self-hosted VMQ shops
 *     both sending tx_id="1"; global 'THAI_SLIP_OCR' blocking cross-shop reuse (Shop A EasySlip -> Shop B SlipOK).
 *  6. verifyThaiSlipReceiver() (masked bank account + receiving_bank_code, fallback MANUAL_REVIEW), pure-TS md5Hex(),
 *     GET webhook ready (0 D1), valid-signature ping test (200 { ok: true, matched: false }).
 *  7. wcg_sk_* 403 block on qr-gateways, SSRF host lock, Admin admin_locked instant RAM cache eviction,
 *     RAM bad-sig flood shield (429, 0 D1 write), Q2 conditional Kill Switch exemption, and 6-lang + 17-tab invariants.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import { createSignedToken } from '../../functions/services/auth_service';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_service';
import { isKillSwitchExemptWebhookRoute } from '../../functions/services/d1_billing_guard_service';
import { resetEdgeRateLimitStoreForTests } from '../../functions/services/edge_rate_limit_service';
import {
  buildKhQr,
  buildPixBrCode,
  buildPromptPayQr,
  buildSepaEpcQr,
  buildSgQrPayNow,
  buildSwissQrBill,
  buildUpiUri,
  buildVietQrLocal,
  generateUniversalQrMemoCode,
  verifyEmvcoCrc16,
} from '../../functions/services/emvco_qr_builder';
import {
  DEFAULT_FX_RATES,
  FX_SANITY_BOUNDS,
  SUPPORTED_FX_CURRENCIES,
  convertCoreToMinorUnits,
  getFxRates,
  resetFxRatesCacheForTests,
  saveFxRates,
} from '../../functions/services/fx_rate_service';
import { encryptCode, hashCode } from '../../functions/services/marketplace_service';
import { computeSha256 } from '../../functions/services/mission_service';
import {
  createOrReuseUniversalQrIntent,
  hmacHex,
  md5Hex,
  parseThaiSlipTimestampMs,
  prepareSellerQrGatewayWrite,
  resetUniversalQrCachesForTests,
  resolveUniversalQrEventNamespace,
  safeGetByPath,
  safeUniversalQrFetch,
  verifyThaiSlipReceiver,
} from '../../functions/services/seller_universal_qr_service';
import * as verifyQrSlipApi from '../../functions/api/seller-orders/multi/[id]/verify-qr-slip';
import * as qrWebhookApi from '../../functions/api/webhooks/qr/[slug]/seller/[sellerId]';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';
import { normalizeVietnamese } from '../../src/utils/textUtils';

const JWT_SECRET = 'test_jwt_secret_ch8_suite_108_strong_32b';
const CODE_KEY = 'test_marketplace_code_key_ch8_108_32b!';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}] ${name}`);
}

async function run() {
  resetEdgeRateLimitStoreForTests();
  resetFxRatesCacheForTests();
  resetUniversalQrCachesForTests();

  const { db, raw } = createProdSchemaD1Harness();
  const env: any = {
    DB: db,
    JWT_SECRET,
    MARKETPLACE_CODE_KEY: CODE_KEY,
    PEPPER_SALT: 'test_pepper_salt_ch8_108_32bytes!',
    CRON_SECRET: 'test_cron_secret_ch8_108_32bytes!',
  };
  const ctx: any = { waitUntil: () => {} };

  const adminId = 'mem_ch8_admin';
  const ownerAId = 'mem_ch8_owner_a';
  const ownerBId = 'mem_ch8_owner_b';
  const ownerPendingId = 'mem_ch8_owner_pend';
  const buyerId = 'mem_ch8_buyer';
  const sellerAId = 'sel_ch8_shop_a'; // ACTIVE
  const sellerBId = 'sel_ch8_shop_b'; // TRIAL (Q3)
  const sellerPendingId = 'sel_ch8_shop_pend'; // PENDING (blocked)

  try {
    // Seed members & sellers
    const insMem = raw.prepare(
      `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, trust_score, admin_scopes, created_at)
       VALUES (?, ?, ?, ?, 'hash', ?, 'ACTIVE', 500000, 95, ?, datetime('now'))`
    );
    insMem.run(adminId, 'ch8admin', 'Ch8 Admin', 'ch8admin@example.test', 'SUPER_ADMIN', 'SELLER_GATEWAYS_MANAGE');
    insMem.run(ownerAId, 'ch8ownera', 'Owner A', 'ch8ownera@example.test', 'MEMBER', '');
    insMem.run(ownerBId, 'ch8ownerb', 'Owner B', 'ch8ownerb@example.test', 'MEMBER', '');
    insMem.run(ownerPendingId, 'ch8ownerp', 'Owner P', 'ch8ownerp@example.test', 'MEMBER', '');
    insMem.run(buyerId, 'ch8buyer', 'Buyer 108', 'ch8buyer@example.test', 'MEMBER', '');

    const insSel = raw.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, created_at)
       VALUES (?, ?, ?, ?, ?, 95, datetime('now'))`
    );
    insSel.run(sellerAId, ownerAId, 'Shop A Active', 'shop-a-108', 'ACTIVE');
    insSel.run(sellerBId, ownerBId, 'Shop B Trial', 'shop-b-108', 'TRIAL');
    insSel.run(sellerPendingId, ownerPendingId, 'Shop Pending', 'shop-pend-108', 'PENDING');

    // Seed Store API Key for Shop A (to verify wcg_sk_* 403 block)
    const rawStoreKey = 'wcg_sk_test_ch8_108_secret_key_0001';
    const rawStoreKeyHash = await computeSha256(rawStoreKey);
    raw
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, created_at)
         VALUES ('sak_ch8_1', ?, 'Shop A Full Key', ?, 'wcg_sk_test...', 'FULL', 5, 1, datetime('now'))`
      )
      .run(sellerAId, rawStoreKeyHash);

    // Seed AUTO_VAULT products & encrypted codes for Shop A and Shop B
    const insProd = raw.prepare(
      `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, status, stock_quantity, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'https://universal-mall-shop.pages.dev/icon.webp', ?, 'digital', 'AUTO_VAULT', 'APPROVED', 5, datetime('now'), datetime('now'))`
    );
    insProd.run('prod_ch8_a1', sellerAId, 'game-key-a1', 'Game Key A1', 50000);
    insProd.run('prod_ch8_a2', sellerAId, 'game-key-a2', 'Game Key A2', 30000);
    insProd.run('prod_ch8_b1', sellerBId, 'trial-key-b1', 'Trial Key B1', 40000);

    const insCode = raw.prepare(
      `INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'IN_STOCK', datetime('now'))`
    );
    for (const [cid, pid, sid, plain] of [
      ['code_a1_1', 'prod_ch8_a1', sellerAId, 'CH8-A1-CODE-001'],
      ['code_a1_2', 'prod_ch8_a1', sellerAId, 'CH8-A1-CODE-002'],
      ['code_a2_1', 'prod_ch8_a2', sellerAId, 'CH8-A2-CODE-001'],
      ['code_b1_1', 'prod_ch8_b1', sellerBId, 'CH8-B1-CODE-001'],
      ['code_b1_2', 'prod_ch8_b1', sellerBId, 'CH8-B1-CODE-002'],
    ] as const) {
      insCode.run(cid, pid, sid, await encryptCode(plain, CODE_KEY), await hashCode(plain));
    }

    const adminToken = await createSignedToken(adminId, JWT_SECRET);
    const ownerAToken = await createSignedToken(ownerAId, JWT_SECRET);
    const ownerBToken = await createSignedToken(ownerBId, JWT_SECRET);
    const ownerPToken = await createSignedToken(ownerPendingId, JWT_SECRET);
    const buyerToken = await createSignedToken(buyerId, JWT_SECRET);

    // -------------------------------------------------------------------------
    // 1. Migration 0108 DDL & CHECK constraints & D1 Trio
    // -------------------------------------------------------------------------
    await step('1. Migration 0108 tables, 7 indexes, CHECK(preset_code) & D1 Trio sync', async () => {
      const tblCnt = raw
        .prepare(
          "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='table' AND name IN ('seller_qr_gateways','seller_qr_payment_intents','seller_qr_webhook_events')"
        )
        .get() as any;
      assert.equal(Number(tblCnt.cnt), 3);

      const idxCnt = raw
        .prepare(
          "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type='index' AND name IN ('idx_seller_qr_gateways_active','idx_qr_intents_parent_payee','idx_qr_intents_memo_lookup','idx_qr_intents_external_id','idx_qr_intents_expiry','idx_qr_intents_pending_exact_amt','idx_qr_webhook_events_seller')"
        )
        .get() as any;
      assert.equal(Number(idxCnt.cnt), 7);

      // CHECK rejects CUSTOM_WEBHOOK with empty preset_code
      assert.throws(() =>
        raw
          .prepare(
            "INSERT INTO seller_qr_gateways (id, seller_id, provider_code, preset_code, engine_type, display_label, settlement_currency) VALUES ('bad1', ?, 'CUSTOM_WEBHOOK', '', 'BALANCE_WEBHOOK', 'Bad', 'IDR')"
          )
          .run(sellerAId)
      );
      // CHECK rejects non-CUSTOM_WEBHOOK with non-empty preset_code
      assert.throws(() =>
        raw
          .prepare(
            "INSERT INTO seller_qr_gateways (id, seller_id, provider_code, preset_code, engine_type, display_label, settlement_currency) VALUES ('bad2', ?, 'PAYOS', 'MOOTA', 'API_DYNAMIC_QR', 'Bad2', 'VND')"
          )
          .run(sellerAId)
      );

      const migFile = fs.readFileSync(path.resolve('functions/migrations/0108_universal_qr_payment_core_v1.sql'), 'utf8');
      assert.ok(migFile.includes('idx_qr_intents_pending_exact_amt'));
      const verifier = fs.readFileSync(path.resolve('scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');
      assert.ok(verifier.includes('0108_universal_qr_payment_core_v1'));
    });

    // -------------------------------------------------------------------------
    // 2. 8 QR Standard Vectors (0 npm)
    // -------------------------------------------------------------------------
    await step('2. All 8 QR standard vectors pass strict structural & CRC-16 checks', async () => {
      const memo = generateUniversalQrMemoCode();
      assert.match(memo, /^P47[A-Z0-9]{8}$/);

      const viet = buildVietQrLocal({ bankName: 'MBBank', accountNumber: '0987654321', amountVnd: 100000, memo });
      assert.equal(verifyEmvcoCrc16(viet), true);
      assert.ok(viet.includes('A000000727') && viet.includes('704'));

      const ppMobile = buildPromptPayQr({ proxyType: 'MOBILE', proxyValue: '0812345678', amountMinorThb: 14950, matchMode: 'EXACT_AMOUNT_ONLY' });
      assert.equal(verifyEmvcoCrc16(ppMobile), true);
      assert.ok(ppMobile.includes('0066812345678') && ppMobile.includes('5303764'));
      assert.throws(() => buildPromptPayQr({ proxyValue: '0812345678', amountMinorThb: 100, matchMode: 'MEMO_AND_AMOUNT' }));

      const sg = buildSgQrPayNow({ proxyType: 'UEN', proxyValue: '202012345A', merchantName: 'Pine SG', amountMinorSgd: 1990, memo });
      assert.equal(verifyEmvcoCrc16(sg), true);
      assert.ok(sg.includes('SG.PAYNOW') && sg.includes('5303702'));

      const khKhr = buildKhQr({ bakongAccountId: 'pine@aba', merchantName: 'Pine KH', currency: 'KHR', amountMinor: 40000, memo });
      assert.equal(verifyEmvcoCrc16(khKhr), true);
      assert.ok(khKhr.includes('5802KH') && khKhr.includes('5303116'));

      const khUsd = buildKhQr({ bakongAccountId: 'pine@aba', merchantName: 'Pine KH', currency: 'USD', amountMinor: 999, memo });
      assert.equal(verifyEmvcoCrc16(khUsd), true);
      assert.ok(khUsd.includes('5303840'));

      const pix = buildPixBrCode({ pixKey: 'pix@pine.br', merchantName: 'Pine BR', amountMinorBrl: 2550, txId: `${memo}---EXTRA12345678901234567890` });
      assert.equal(verifyEmvcoCrc16(pix), true);
      assert.ok(pix.includes('br.gov.bcb.pix') && pix.includes('5303986'));

      const upi = buildUpiUri({ vpa: 'pine@okaxis', payeeName: 'Pine India', amountMinorInr: 50000, memo });
      assert.ok(upi.startsWith('upi://pay?') && upi.includes('cu=INR') && upi.includes('am=500.00'));

      const sepaLines = buildSepaEpcQr({ iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', beneficiaryName: 'Pine EU', amountMinorEur: 1250, memo }).split('\n');
      assert.equal(sepaLines.length, 12);
      assert.equal(sepaLines[0], 'BCD');
      assert.equal(sepaLines[7], 'EUR12.50');

      const swissLines = buildSwissQrBill({ iban: 'CH9300762011623852957', creditorName: 'Pine CH', currency: 'CHF', amountMinor: 1990, memo }).split('\n');
      assert.equal(swissLines.length, 31);
      assert.equal(swissLines[0], 'SPC');
      assert.equal(swissLines[30], 'EPD');
    });

    // -------------------------------------------------------------------------
    // 3. 21-Currency BigInt FX + Sanity Bounds + 60s RAM Cache + Admin FX API
    // -------------------------------------------------------------------------
    await step('3. 21-currency BigInt FX conversion, sanity bounds, RAM cache 60s & Admin FX API', async () => {
      assert.equal(SUPPORTED_FX_CURRENCIES.length, 22);
      assert.equal(convertCoreToMinorUnits(100000, 'IDR', DEFAULT_FX_RATES).amountMinor, 62813);
      assert.equal(convertCoreToMinorUnits(100000, 'KRW', DEFAULT_FX_RATES).amountMinor, 5433);
      assert.equal(convertCoreToMinorUnits(100000, 'THB', DEFAULT_FX_RATES).amountMinor, 13582);
      assert.equal(convertCoreToMinorUnits(100000, 'BRL', DEFAULT_FX_RATES).amountMinor, 2185);
      assert.equal(convertCoreToMinorUnits(100000, 'VND', DEFAULT_FX_RATES).amountMinor, 100000);
      assert.equal(FX_SANITY_BOUNDS.IDR.exponent, 0);
      assert.equal(FX_SANITY_BOUNDS.THB.exponent, 2);

      // ISSUE-424: unauthenticated GET /api/admin/fx-rates -> 401
      const unauthFx = await workerEntry.fetch(new Request(`${ORIGIN}/api/admin/fx-rates`), env, ctx);
      assert.equal(unauthFx.status, 401);

      // Out-of-bounds rejected 400
      const badFx = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/admin/fx-rates`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ rates_vnd_per_unit: { IDR: 999 } }),
        }),
        env,
        ctx
      );
      assert.equal(badFx.status, 400);

      // Populate RAM cache, then update via Admin API -> cache immediately evicted
      const beforeFx = await getFxRates(db);
      assert.equal(beforeFx.rates_vnd_per_unit?.THB, 740);
      const okFx = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/admin/fx-rates`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ rates_vnd_per_unit: { THB: 750, IDR: 1.65 } }),
        }),
        env,
        ctx
      );
      assert.equal(okFx.status, 200);
      const afterFx = await getFxRates(db);
      assert.equal(afterFx.rates_vnd_per_unit?.THB, 750);
      assert.equal(afterFx.rates_vnd_per_unit?.IDR, 1.65);

      // Restore defaults for deterministic math below
      await saveFxRates(db, { rates_vnd_per_unit: { THB: 740, IDR: 1.6 } });
    });

    // -------------------------------------------------------------------------
    // 4. Q3 Seller Eligibility + Concurrent MOOTA & VMQ + Multi-Order Group Settlement
    // -------------------------------------------------------------------------
    const MOOTA_SECRET = 'moota_secret_key_shop_a_very_secure_32!';
    const VMQ_SECRET_A = 'vmq_secret_key_shop_a_very_secure_32!!';
    const VMQ_SECRET_B = 'vmq_secret_key_shop_b_very_secure_32!!';
    const PAYOS_SECRET = 'payos_checksum_key_shop_a_secure_32!!';

    let gwMootaA = '';
    let gwVmqA = '';
    let gwVmqB = '';
    let gwPayosA = '';
    let gwEasySlipA = '';
    let gwSlipOkB = '';

    await step('4. Q3 eligibility (ACTIVE + TRIAL allowed, PENDING blocked), wcg_sk_* 403 block & multi-preset setup', async () => {
      // PENDING shop blocked
      const pendRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/qr-gateways`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerPToken}` },
          body: JSON.stringify({
            provider_code: 'LOCAL_VIETQR',
            display_label: 'Pending VietQR',
            public_account: { bank_name: 'MBBank', account_number: '111222333' },
          }),
        }),
        env,
        ctx
      );
      assert.equal(pendRes.status, 403);

      // wcg_sk_* Store API Key blocked with 403 INTERACTIVE_SESSION_REQUIRED
      const skBlock = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/qr-gateways`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Store-Key': rawStoreKey },
          body: JSON.stringify({
            provider_code: 'LOCAL_VIETQR',
            display_label: 'Hijack QR',
            public_account: { bank_name: 'MBBank', account_number: '999999' },
          }),
        }),
        env,
        ctx
      );
      assert.equal(skBlock.status, 403);
      assert.equal(((await skBlock.json()) as any).code, 'INTERACTIVE_SESSION_REQUIRED');

      const createGw = async (token: string, body: any) => {
        const r = await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller/qr-gateways`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(body),
          }),
          env,
          ctx
        );
        const j: any = await r.json();
        assert.equal(r.status, 201, `Expected 201 creating ${body.provider_code}/${body.preset_code || ''}: ${JSON.stringify(j)}`);
        return j.gateway;
      };

      // Shop A (ACTIVE): MOOTA + VMQ simultaneously + PAYOS + EASYSLIP
      const mA = await createGw(ownerAToken, {
        provider_code: 'CUSTOM_WEBHOOK',
        preset_code: 'MOOTA',
        display_label: 'Moota Indonesia',
        settlement_currency: 'IDR',
        match_mode: 'EXACT_AMOUNT_ONLY',
        credentials: { webhook_secret: MOOTA_SECRET },
      });
      gwMootaA = mA.id;
      assert.equal(mA.webhook_slug, 'moota');

      const vA = await createGw(ownerAToken, {
        provider_code: 'CUSTOM_WEBHOOK',
        preset_code: 'VMQ',
        display_label: 'VMQ Shop A',
        settlement_currency: 'CNY',
        match_mode: 'EXACT_AMOUNT_ONLY',
        credentials: { webhook_secret: VMQ_SECRET_A },
      });
      gwVmqA = vA.id;
      assert.equal(vA.webhook_slug, 'vmq');

      const pA = await createGw(ownerAToken, {
        provider_code: 'PAYOS',
        display_label: 'PayOS Shop A',
        settlement_currency: 'VND',
        match_mode: 'API_ORDER_ID',
        credentials: { client_id: 'cid_a', api_key: 'ak_a_12345678901234', checksum_key: PAYOS_SECRET },
      });
      gwPayosA = pA.id;

      const eA = await createGw(ownerAToken, {
        provider_code: 'EASYSLIP',
        display_label: 'PromptPay EasySlip',
        settlement_currency: 'THB',
        match_mode: 'SLIP_OCR_VERIFY',
        public_account: { proxy_type: 'MOBILE', proxy_value: '0812345678', account_number: '1234564829', receiving_bank_code: '004' },
        credentials: { api_key: 'easyslip_key_shop_a_123456' },
      });
      gwEasySlipA = eA.id;

      // Shop B (TRIAL — Q3!): VMQ + SLIPOK
      const vB = await createGw(ownerBToken, {
        provider_code: 'CUSTOM_WEBHOOK',
        preset_code: 'VMQ',
        display_label: 'VMQ Shop B Trial',
        settlement_currency: 'CNY',
        match_mode: 'EXACT_AMOUNT_ONLY',
        credentials: { webhook_secret: VMQ_SECRET_B },
      });
      gwVmqB = vB.id;

      const sB = await createGw(ownerBToken, {
        provider_code: 'SLIPOK',
        display_label: 'PromptPay SlipOK Trial',
        settlement_currency: 'THB',
        match_mode: 'SLIP_OCR_VERIFY',
        public_account: { proxy_type: 'MOBILE', proxy_value: '0899998888', account_number: '9988774829', receiving_bank_code: '004' },
        credentials: { api_key: 'slipok_key_shop_b_123456', branch_id: 'br001' },
      });
      gwSlipOkB = sB.id;
    });

    await step('5. Multi-order group settlement (2 child orders), sibling intent cancellation, VMQ tx_id="1" isolation & directPendingSoExpr', async () => {
      // Create multi-order with 2 child items for Shop A (50,000 + 30,000 = 80,000 Core)
      const orderRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller-orders/multi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}`, 'Idempotency-Key': 'idem_ch8_a_multi' },
          body: JSON.stringify({
            items: [
              { product_id: 'prod_ch8_a1', quantity: 1 },
              { product_id: 'prod_ch8_a2', quantity: 1 },
            ],
            payment_preference: 'UNIVERSAL_QR',
          }),
        }),
        env,
        ctx
      );
      assert.equal(orderRes.status, 200);
      const orderJson: any = await orderRes.json();
      const parentAId = orderJson.parent_order.id;

      // Initialize TWO intents for the same (parentAId, sellerAId): MOOTA (sibling) & VMQ (to be paid)
      const initMoota = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller-orders/multi/${parentAId}/gateway-init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ gateway: 'UNIVERSAL_QR', seller_id: sellerAId, gateway_id: gwMootaA }),
        }),
        env,
        ctx
      );
      assert.equal(initMoota.status, 200);
      const mootaIntent: any = await initMoota.json();
      assert.equal(mootaIntent.amount_core, 80000);
      assert.ok(mootaIntent.unique_suffix_minor >= 1, 'EXACT_AMOUNT_ONLY must allocate positive unique_suffix_minor');

      const initVmqA = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller-orders/multi/${parentAId}/gateway-init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ gateway: 'UNIVERSAL_QR', seller_id: sellerAId, gateway_id: gwVmqA }),
        }),
        env,
        ctx
      );
      assert.equal(initVmqA.status, 200);
      const vmqAIntent: any = await initVmqA.json();

      // Send VMQ webhook with tx_id = "1" to Shop A (signed with pure-TS md5Hex)
      const reallyPriceA = vmqAIntent.amount_formatted;
      const signA = md5Hex(`1${vmqAIntent.payment_memo_code}1${reallyPriceA}${reallyPriceA}${VMQ_SECRET_A}`);
      const whVmqA = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/vmq/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            payId: '1',
            param: vmqAIntent.payment_memo_code,
            type: '1',
            price: reallyPriceA,
            reallyPrice: reallyPriceA,
            sign: signA,
          }),
        }),
        env,
        ctx
      );
      assert.equal(whVmqA.status, 200);
      assert.equal(await whVmqA.text(), 'success');
      assert.equal(whVmqA.headers.get('X-Qr-Matched'), '1');
      assert.equal(whVmqA.headers.get('X-Qr-Result-Status'), 'PAID');

      // Verify both child orders settled (status='PAID' + auto-delivered vault code) & price_core untouched
      const childrenA = raw
        .prepare('SELECT status, price_core, payment_channel, delivered_code FROM seller_orders WHERE parent_order_id = ? ORDER BY price_core DESC')
        .all(parentAId) as any[];
      assert.equal(childrenA.length, 2);
      assert.equal(childrenA[0].status, 'PAID');
      assert.equal(childrenA[1].status, 'PAID');
      assert.ok(String(childrenA[0].delivered_code || '').startsWith('CH8-A1-CODE-'));
      assert.ok(String(childrenA[1].delivered_code || '').startsWith('CH8-A2-CODE-'));
      assert.equal(Number(childrenA[0].price_core), 50000);
      assert.equal(Number(childrenA[1].price_core), 30000);
      assert.equal(childrenA[0].payment_channel, 'DIRECT_UNIVERSAL_QR');

      // Sibling MOOTA intent was automatically CANCELLED
      const mootaAfter = raw.prepare('SELECT status FROM seller_qr_payment_intents WHERE id = ?').get(mootaIntent.intent_id) as any;
      assert.equal(mootaAfter.status, 'CANCELLED', 'Sibling PENDING intent must be CANCELLED upon PAID');

      // Shop B (self-hosted VMQ) ALSO sends payId = "1" -> MUST succeed independently via 'CUSTOM:<gwVmqB>'!
      const orderBRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller-orders/multi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}`, 'Idempotency-Key': 'idem_ch8_b_vmq' },
          body: JSON.stringify({ items: [{ product_id: 'prod_ch8_b1', quantity: 1 }], payment_preference: 'UNIVERSAL_QR' }),
        }),
        env,
        ctx
      );
      const parentBId = ((await orderBRes.json()) as any).parent_order.id;
      const initVmqB = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller-orders/multi/${parentBId}/gateway-init`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ gateway: 'UNIVERSAL_QR', seller_id: sellerBId, gateway_id: gwVmqB }),
        }),
        env,
        ctx
      );
      const vmqBIntent: any = await initVmqB.json();
      const reallyPriceB = vmqBIntent.amount_formatted;
      const signB = md5Hex(`1${vmqBIntent.payment_memo_code}1${reallyPriceB}${reallyPriceB}${VMQ_SECRET_B}`);
      const whVmqB = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/vmq/seller/${sellerBId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            payId: '1',
            param: vmqBIntent.payment_memo_code,
            type: '1',
            price: reallyPriceB,
            reallyPrice: reallyPriceB,
            sign: signB,
          }),
        }),
        env,
        ctx
      );
      assert.equal(whVmqB.status, 200);
      assert.equal(await whVmqB.text(), 'success');
      assert.equal(whVmqB.headers.get('X-Qr-Result-Status'), 'PAID', 'Shop B VMQ tx_id="1" must not collide with Shop A');

      // directPendingSoExpr protects paid manual-code DIRECT_UNIVERSAL_QR order from expiry reaper
      raw
        .prepare(
          `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, payment_channel, pending_manual_code, gateway_trans_id, expires_at, created_at, updated_at)
           VALUES ('so_uqr_manual_keep', 'ORD_UQR_KEEP', ?, ?, 'prod_ch8_a1', 'Manual Item', 20000, 'PENDING_PAYMENT', 'DIRECT_UNIVERSAL_QR', 1, 'CUSTOM:tx999', '2020-01-01T00:00:00.000Z', datetime('now'), datetime('now'))`
        )
        .run(buyerId, sellerAId);
      await checkAndExpireSellerOrdersD1(db, 'so_uqr_manual_keep');
      const keepRow = raw.prepare("SELECT status FROM seller_orders WHERE id = 'so_uqr_manual_keep'").get() as any;
      assert.equal(keepRow.status, 'PENDING_PAYMENT', 'directPendingSoExpr must protect paid DIRECT_UNIVERSAL_QR manual-code orders');
    });

    // -------------------------------------------------------------------------
    // 6. Thai Slip OCR Cross-Shop Anti-Replay ('THAI_SLIP_OCR') + verifyThaiSlipReceiver + Ping/Ready
    // -------------------------------------------------------------------------
    await step('6. Global THAI_SLIP_OCR anti-replay across EasySlip <-> SlipOK, verifyThaiSlipReceiver & Webhook Ready/Ping', async () => {
      assert.equal(resolveUniversalQrEventNamespace('EASYSLIP', gwEasySlipA), 'THAI_SLIP_OCR');
      assert.equal(resolveUniversalQrEventNamespace('SLIPOK', gwSlipOkB), 'THAI_SLIP_OCR');
      assert.equal(resolveUniversalQrEventNamespace('CUSTOM_WEBHOOK', gwVmqA), `CUSTOM:${gwVmqA}`);

      assert.equal(
        verifyThaiSlipReceiver(
          { receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } } },
          { account_number: '1234564829', receiving_bank_code: '004' }
        ).status,
        'VERIFIED'
      );
      assert.equal(
        verifyThaiSlipReceiver(
          { receiver: { bank: { id: '014' }, account: { bank: { account: 'xxx-x-xx482-9' } } } },
          { account_number: '1234564829', receiving_bank_code: '004' }
        ).status,
        'MISMATCH'
      );
      assert.equal(
        verifyThaiSlipReceiver(
          { receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xxx-9' } } } },
          { account_number: '1234564829', receiving_bank_code: '004' }
        ).status,
        'MANUAL_REVIEW'
      );

      // Order on Shop A (EasySlip) & Order on Shop B (SlipOK)
      const ordA2 = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}`, 'Idempotency-Key': 'idem_ch8_slip_a' },
            body: JSON.stringify({ items: [{ product_id: 'prod_ch8_a1', quantity: 1 }], payment_preference: 'UNIVERSAL_QR' }),
          }),
          env,
          ctx
        )
      ).json()) as any;
      const intentEasy = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi/${ordA2.parent_order.id}/gateway-init`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
            body: JSON.stringify({ gateway: 'UNIVERSAL_QR', seller_id: sellerAId, gateway_id: gwEasySlipA }),
          }),
          env,
          ctx
        )
      ).json()) as any;

      const ordB2 = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}`, 'Idempotency-Key': 'idem_ch8_slip_b' },
            body: JSON.stringify({ items: [{ product_id: 'prod_ch8_b1', quantity: 1 }], payment_preference: 'UNIVERSAL_QR' }),
          }),
          env,
          ctx
        )
      ).json()) as any;
      const intentSlipOk = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi/${ordB2.parent_order.id}/gateway-init`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
            body: JSON.stringify({ gateway: 'UNIVERSAL_QR', seller_id: sellerBId, gateway_id: gwSlipOkB }),
          }),
          env,
          ctx
        )
      ).json()) as any;

      const sharedTransRef = 'THSLIP_CROSS_SHOP_0001';
      const mockEasySlipFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            status: 200,
            data: {
              transRef: sharedTransRef,
              date: new Date().toISOString(),
              amount: { amount: Number(intentEasy.amount_formatted), currency: 'THB' },
              receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );

      const slipResA = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${ordA2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentEasy.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: ordA2.parent_order.id },
        fetchImpl: mockEasySlipFetch,
      } as any);
      assert.equal(slipResA.status, 200);
      assert.equal(((await slipResA.json()) as any).status, 'PAID');

      // Replay the EXACT same transRef against Shop B (SlipOK) -> MUST be rejected 409 SLIP_ALREADY_USED!
      const mockSlipOkFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              transRef: sharedTransRef,
              transTimestamp: new Date().toISOString(),
              amount: Number(intentSlipOk.amount_formatted),
              receivingBank: '004',
              receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );

      const slipResB = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${ordB2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentSlipOk.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: ordB2.parent_order.id },
        fetchImpl: mockSlipOkFetch,
      } as any);
      assert.equal(slipResB.status, 409);
      assert.equal(((await slipResB.json()) as any).code, 'SLIP_ALREADY_USED');

      // GET webhook ready & PayOS signed test ping
      const readyRes = await workerEntry.fetch(new Request(`${ORIGIN}/api/webhooks/qr/payos/seller/${sellerAId}`), env, ctx);
      assert.equal(readyRes.status, 200);
      assert.equal(((await readyRes.json()) as any).status, 'ready');

      const pingData = { amount: 0, description: 'test ping', orderCode: 123 };
      const pingSig = await hmacHex('SHA-256', PAYOS_SECRET, 'amount=0&description=test ping&orderCode=123');
      const pingRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/payos/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: pingData, signature: pingSig }),
        }),
        env,
        ctx
      );
      assert.equal(pingRes.status, 200);
      const pingJson: any = await pingRes.json();
      assert.equal(pingJson.ok, true);
      assert.equal(pingJson.matched, false);
    });

    // -------------------------------------------------------------------------
    // 7. SSRF, Prototype Guard, Admin Hot-Lock Cache Eviction, RAM 429 Flood Shield, Q2 Kill Switch & Invariants
    // -------------------------------------------------------------------------
    await step('7. SSRF lock, Admin hot-lock instant cache eviction, RAM bad-sig 429 shield, Q2 Kill Switch & repo invariants', async () => {
      assert.equal(safeGetByPath({ a: 1 }, '__proto__.polluted'), undefined);
      assert.equal(safeGetByPath({ a: 1 }, 'constructor.prototype'), undefined);
      await assert.rejects(() => safeUniversalQrFetch('https://evil.attacker.invalid/steal', { method: 'POST' }));

      // Q2 Kill Switch conditional Edge exemption
      assert.equal(
        isKillSwitchExemptWebhookRoute(`/api/webhooks/qr/moota/seller/${sellerAId}`, 'POST', new Headers({ signature: 'abc123' })),
        true
      );
      assert.equal(
        isKillSwitchExemptWebhookRoute(`/api/webhooks/qr/moota/seller/${sellerAId}`, 'POST', new Headers({ 'content-type': 'text/plain' })),
        false
      );

      // Admin hot-locks MOOTA gateway -> evicts RAM cache immediately -> next webhook gets 403
      const lockRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/admin/seller-qr-gateways`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ gateway_id: gwMootaA, admin_locked: true, admin_lock_reason: 'Risk review' }),
        }),
        env,
        ctx
      );
      assert.equal(lockRes.status, 200);

      const lockedPayload = JSON.stringify({ mutation_id: 'm1', amount: 10000 });
      // SEC-05: Unauthenticated / invalid signature must return 401 even when gateway is admin-locked (no pre-auth state oracle)
      const lockedBadSigWh = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/moota/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', signature: 'anything' },
          body: lockedPayload,
        }),
        env,
        ctx
      );
      assert.equal(lockedBadSigWh.status, 401, 'Locked gateway must still reject unsigned probes with 401 before revealing lock status');
      const lockedBadSigText = await lockedBadSigWh.text();
      assert.equal(lockedBadSigText.includes('Risk review'), false, 'Locked QR webhook 401 must never leak admin_lock_reason');

      const lockedValidSig = await hmacHex('SHA-256', MOOTA_SECRET, lockedPayload);
      const lockedWh = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/moota/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', signature: lockedValidSig },
          body: lockedPayload,
        }),
        env,
        ctx
      );
      assert.equal(lockedWh.status, 403);
      const lockedWhJson = (await lockedWh.json()) as any;
      assert.equal(lockedWhJson.code, 'GATEWAY_DISABLED_OR_LOCKED');
      assert.equal(JSON.stringify(lockedWhJson).includes('Risk review'), false, 'Locked QR webhook 403 must never leak admin_lock_reason');

      // RAM bad-sig flood shield (> 8 fails/60s -> 429 with 0 D1 writes)
      let tripped429 = false;
      for (let i = 0; i < 10; i++) {
        const badRes = await workerEntry.fetch(
          new Request(`${ORIGIN}/api/webhooks/qr/vmq/seller/${sellerAId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.250' },
            body: JSON.stringify({ payId: '999', reallyPrice: '10.00', sign: 'bad_sig' }),
          }),
          env,
          ctx
        );
        if (badRes.status === 429) {
          tripped429 = true;
          assert.ok(Number(badRes.headers.get('Retry-After') || 0) > 0);
          break;
        }
        assert.equal(badRes.status, 401);
      }
      assert.equal(tripped429, true, 'RAM bad-sig flood shield must trip 429 after 8 failures');

      // Hard repo invariants
      assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must remain strictly 17');
      const locales = ['vi', 'en', 'zh', 'th', 'lo', 'ru'];
      const refSeller = Object.keys(JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/seller-vi.json'), 'utf8')).sellerUniversalQr || {}).sort();
      const refStore = Object.keys(JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/storefront-vi.json'), 'utf8')).universalQrCheckout || {}).sort();
      const refAdmin = Object.keys(JSON.parse(fs.readFileSync(path.resolve('src/locales/packs/admin-ops-vi.json'), 'utf8')).adminUniversalQr || {}).sort();
      assert.ok(refSeller.length >= 30 && refStore.length >= 20 && refAdmin.length >= 20);
      for (const loc of locales) {
        assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/seller-${loc}.json`), 'utf8')).sellerUniversalQr || {}).sort(), refSeller);
        assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/storefront-${loc}.json`), 'utf8')).universalQrCheckout || {}).sort(), refStore);
        assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/admin-ops-${loc}.json`), 'utf8')).adminUniversalQr || {}).sort(), refAdmin);
      }
    });

    // -------------------------------------------------------------------------
    // 8. Universal QR Security Hardening v1.2 (Currency/Gateway Lock, Thai Slip Timestamp,
    //    UTF-8 Byte Limit, Sanitized 500s & 3 UI Polishing Guards)
    // -------------------------------------------------------------------------
    await step('8. Security Hardening v1.2: webhook currency/cross-gateway lock, Thai slip timestamp window, UTF-8 413, safe 500 & 3 UI guards', async () => {
      resetUniversalQrCachesForTests();

      // (a) Single-currency fixed gateway rejects mismatched settlement_currency at config save
      await assert.rejects(
        () =>
          prepareSellerQrGatewayWrite({
            provider_code: 'CASSO',
            display_label: 'Bad Casso USD',
            settlement_currency: 'USD',
            credentials: { webhook_secret: 'casso_secret_1234567890_strong!' },
            secretKeyStr: CODE_KEY,
          }),
        (err: any) => err?.code === 'GATEWAY_CURRENCY_MISMATCH' && err?.httpStatus === 400
      );

      // Setup Seller A gateways: HITPAY (USD) + CASSO (VND) + CUSTOM_WEBHOOK:CUSTOM (USD)
      const HITPAY_SALT = 'hitpay_salt_secure_key_32_chars!!';
      const CASSO_SECRET = 'casso_secret_secure_key_32_chars!';
      const CUSTOM_SECRET = 'custom_hmac_secret_key_32_chars!!';

      const gwHitpayRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/qr-gateways`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            provider_code: 'HITPAY',
            display_label: 'HitPay USD',
            settlement_currency: 'USD',
            match_mode: 'API_ORDER_ID',
            credentials: { api_key: 'hp_ak_12345678901234', salt: HITPAY_SALT },
          }),
        }),
        env,
        ctx
      );
      assert.equal(gwHitpayRes.status, 201);
      const gwHitpayId = ((await gwHitpayRes.json()) as any).gateway.id;

      const gwCassoRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/qr-gateways`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            provider_code: 'CASSO',
            display_label: 'Casso VND',
            settlement_currency: 'VND',
            match_mode: 'MEMO_AND_AMOUNT',
            public_account: { bank_code: 'VCB', account_no: '1010101010', account_name: 'SHOP A' },
            credentials: { webhook_secret: CASSO_SECRET },
          }),
        }),
        env,
        ctx
      );
      assert.equal(gwCassoRes.status, 201);

      const gwCustomRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/qr-gateways`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            provider_code: 'CUSTOM_WEBHOOK',
            preset_code: 'CUSTOM',
            display_label: 'Custom Multi USD',
            settlement_currency: 'USD',
            match_mode: 'MEMO_AND_AMOUNT',
            public_account: { currency_path: 'ccy' },
            credentials: { webhook_secret: CUSTOM_SECRET },
          }),
        }),
        env,
        ctx
      );
      assert.equal(gwCustomRes.status, 201);

      // Seed extra codes & stock for prod_ch8_a1 so Step 8 has ample stock
      await db.prepare(`UPDATE seller_products SET stock_quantity = 10 WHERE id = 'prod_ch8_a1'`).run();
      await db.prepare(
        `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status)
         VALUES ('sc_sec_1', ?, 'prod_ch8_a1', ?, 'hash_sec_1', 'IN_STOCK'),
                ('sc_sec_2', ?, 'prod_ch8_a1', ?, 'hash_sec_2', 'IN_STOCK'),
                ('sc_sec_3', ?, 'prod_ch8_a1', ?, 'hash_sec_3', 'IN_STOCK')`
      )
        .bind(
          sellerAId, await encryptCode('SEC-CODE-1', CODE_KEY),
          sellerAId, await encryptCode('SEC-CODE-2', CODE_KEY),
          sellerAId, await encryptCode('SEC-CODE-3', CODE_KEY)
        )
        .run();

      const secOrder1 = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}`, 'Idempotency-Key': 'idem_ch8_sec_1' },
            body: JSON.stringify({
              payment_preference: 'UNIVERSAL_QR',
              items: [{ product_id: 'prod_ch8_a1', quantity: 1 }],
            }),
          }),
          env,
          ctx
        )
      ).json()) as any;
      assert.ok(secOrder1.parent_order?.id, 'secOrder1 must create parent_order');
      const secChild1 = await db
        .prepare('SELECT id FROM seller_orders WHERE parent_order_id = ?')
        .bind(secOrder1.parent_order.id)
        .first<any>();
      assert.ok(secChild1?.id, 'secOrder1 must have a child seller_order');

      const usdIntentId = 'qrint_sec_usd_1';
      const usdMemo = 'P47SECUSD01';
      const futureIso = new Date(Date.now() + 15 * 60_000).toISOString();
      const nowIsoSec = new Date().toISOString();
      await db.prepare(
        `INSERT INTO seller_qr_payment_intents (
          id, parent_order_id, seller_id, order_ids_json, gateway_id, provider_code, preset_code,
          engine_type, match_mode, amount_core, settlement_currency, currency_exponent,
          fx_vnd_per_unit_snapshot, fx_spread_pct_snapshot, base_minor_amount, unique_suffix_minor,
          payable_minor_amount, paid_minor_amount, payment_memo_code, external_intent_id, status, expires_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'HITPAY', '', 'API_DYNAMIC_QR', 'API_ORDER_ID', 2550000, 'USD', 2, 25500, 0.5, 10000, 0, 10000, 0, ?, 'hp_req_usd_1', 'PENDING', ?, ?, ?)`
      )
        .bind(usdIntentId, secOrder1.parent_order.id, sellerAId, JSON.stringify([secChild1.id]), gwHitpayId, usdMemo, futureIso, nowIsoSec, nowIsoSec)
        .run();

      // (b) HitPay sends valid HMAC + 100.00 THB (or unknown currency AUD) for $100 USD intent -> CURRENCY_MISMATCH + MANUAL_REVIEW (CHECK constraint intact, paid_minor_amount stays 0, order NOT settled)
      const hpMismatchBody = JSON.stringify({
        payment_id: 'hp_pay_mismatch_aud',
        payment_request_id: 'hp_req_usd_1',
        reference_number: usdMemo,
        amount: '100.00',
        currency: 'AUD',
        status: 'completed',
      });
      const hpMismatchSig = await hmacHex('SHA-256', HITPAY_SALT, hpMismatchBody);
      const hpMismatchRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/hitpay/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'hitpay-signature': hpMismatchSig, 'cf-connecting-ip': '198.51.100.11' },
          body: hpMismatchBody,
        }),
        env,
        ctx
      );
      assert.equal(hpMismatchRes.status, 200);
      const hpMismatchJson = (await hpMismatchRes.json()) as any;
      assert.equal(hpMismatchJson.results[0].status, 'CURRENCY_MISMATCH');

      const intentAfterAud = await db.prepare('SELECT status, paid_minor_amount FROM seller_qr_payment_intents WHERE id = ?').bind(usdIntentId).first<any>();
      assert.equal(intentAfterAud.status, 'MANUAL_REVIEW', 'Intent must move to MANUAL_REVIEW (preserving CHECK constraint)');
      assert.equal(Number(intentAfterAud.paid_minor_amount), 0, 'Foreign minor units must NEVER overwrite paid_minor_amount');
      const evAfterAud = await db.prepare('SELECT process_result, currency FROM seller_qr_webhook_events WHERE external_tx_id = ?').bind('hp_pay_mismatch_aud').first<any>();
      assert.equal(evAfterAud.process_result, 'CURRENCY_MISMATCH');
      assert.equal(evAfterAud.currency, 'AUD');

      // (c) Multi-currency CUSTOM webhook missing currency field -> MISSING_WEBHOOK_CURRENCY, does NOT trip 429 bad-sig
      for (let i = 0; i < 3; i++) {
        const missingCcyBody = JSON.stringify({ tx_id: `cust_noccy_${i}`, amount: '100.00', memo: usdMemo });
        const missingCcySig = await hmacHex('SHA-256', CUSTOM_SECRET, missingCcyBody);
        const missingCcyRes = await workerEntry.fetch(
          new Request(`${ORIGIN}/api/webhooks/qr/custom/seller/${sellerAId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-webhook-signature': missingCcySig, 'cf-connecting-ip': '198.51.100.12' },
            body: missingCcyBody,
          }),
          env,
          ctx
        );
        assert.equal(missingCcyRes.status, 200);
        assert.equal(((await missingCcyRes.json()) as any).results[0].status, 'MISSING_WEBHOOK_CURRENCY');
      }

      // (d) Cross-gateway attack: CASSO (VND) sends 10,000 VND with P47SECUSD01 into an EXPIRED USD intent -> MUST be CURRENCY_MISMATCH (NOT LATE_PAID_REVIEW) & NOT settle
      await db.prepare("UPDATE seller_qr_payment_intents SET status = 'EXPIRED', expires_at = ? WHERE id = ?")
        .bind(new Date(Date.now() - 60_000).toISOString(), usdIntentId)
        .run();
      const cassoCrossBody = JSON.stringify({
        data: [{ id: 'casso_cross_1', amount: 10000, description: `Chuyen khoan ${usdMemo}` }],
      });
      const cassoCrossRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/casso/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'secure-token': CASSO_SECRET, 'cf-connecting-ip': '198.51.100.13' },
          body: cassoCrossBody,
        }),
        env,
        ctx
      );
      assert.equal(cassoCrossRes.status, 200);
      assert.equal(((await cassoCrossRes.json()) as any).results[0].status, 'CURRENCY_MISMATCH');
      const intentAfterCross = await db.prepare('SELECT status, paid_minor_amount FROM seller_qr_payment_intents WHERE id = ?').bind(usdIntentId).first<any>();
      assert.equal(intentAfterCross.status, 'MANUAL_REVIEW');
      assert.equal(Number(intentAfterCross.paid_minor_amount), 0);
      const childOrderCheck = await db.prepare('SELECT status FROM seller_orders WHERE id = ?').bind(secChild1.id).first<any>();
      assert.equal(childOrderCheck.status, 'PENDING_PAYMENT', 'Child order must remain PENDING_PAYMENT on currency mismatch');

      // (d2) Same-currency cross-gateway attack: CUSTOM (USD) sends $100.00 with P47SECUSD01 into a PENDING HITPAY (USD) intent -> GATEWAY_MISMATCH + MANUAL_REVIEW
      await db.prepare("UPDATE seller_qr_payment_intents SET status = 'PENDING', expires_at = ? WHERE id = ?")
        .bind(futureIso, usdIntentId)
        .run();
      const customCrossBody = JSON.stringify({ tx_id: 'cust_cross_gw_1', amount: '100.00', ccy: 'USD', memo: usdMemo });
      const customCrossSig = await hmacHex('SHA-256', CUSTOM_SECRET, customCrossBody);
      const customCrossRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/webhooks/qr/custom/seller/${sellerAId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-webhook-signature': customCrossSig, 'cf-connecting-ip': '198.51.100.16' },
          body: customCrossBody,
        }),
        env,
        ctx
      );
      assert.equal(customCrossRes.status, 200);
      assert.equal(((await customCrossRes.json()) as any).results[0].status, 'GATEWAY_MISMATCH');
      const intentAfterGwCross = await db.prepare('SELECT status, paid_minor_amount FROM seller_qr_payment_intents WHERE id = ?').bind(usdIntentId).first<any>();
      assert.equal(intentAfterGwCross.status, 'MANUAL_REVIEW');
      assert.equal(Number(intentAfterGwCross.paid_minor_amount), 0);

      // (e) Thai Slip OCR currency & timestamp guards: rejected slips do NOT burn transRef; HH:mm within 120s tolerance PASSES!
      assert.ok(parseThaiSlipTimestampMs({ transDate: '2026-12-16', transTime: '14:30' }) !== null);
      assert.ok(parseThaiSlipTimestampMs({ transDate: '20261216', transTime: '143025' }) !== null);
      assert.equal(parseThaiSlipTimestampMs({ transDate: 'bad', transTime: 'xx' }), null);

      const secOrder2 = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}`, 'Idempotency-Key': 'idem_ch8_sec_2' },
            body: JSON.stringify({
              payment_preference: 'UNIVERSAL_QR',
              items: [{ product_id: 'prod_ch8_a1', quantity: 1 }],
            }),
          }),
          env,
          ctx
        )
      ).json()) as any;
      const intentThai2 = (await (
        await workerEntry.fetch(
          new Request(`${ORIGIN}/api/seller-orders/multi/${secOrder2.parent_order.id}/gateway-init`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
            body: JSON.stringify({ gateway: 'UNIVERSAL_QR', seller_id: sellerAId, gateway_id: gwEasySlipA }),
          }),
          env,
          ctx
        )
      ).json()) as any;

      const reusableTransRef = 'THSLIP_OLD_REUSABLE_99';
      // 0) Foreign currency on Thai slip (USD instead of THB/764) -> 400 SLIP_CURRENCY_MISMATCH, does NOT burn transRef
      const badSlipCcyRes = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${secOrder2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentThai2.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: secOrder2.parent_order.id },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 200,
              data: {
                transRef: reusableTransRef,
                date: new Date().toISOString(),
                amount: { amount: Number(intentThai2.amount_formatted), currency: 'USD' },
                receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      } as any);
      assert.equal(badSlipCcyRes.status, 400);
      assert.equal(((await badSlipCcyRes.json()) as any).code, 'SLIP_CURRENCY_MISMATCH');
      // 1) Old slip (10 min before intent.created_at) -> 400 SLIP_TIMESTAMP_BEFORE_ORDER
      const oldSlipRes = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${secOrder2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentThai2.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: secOrder2.parent_order.id },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 200,
              data: {
                transRef: reusableTransRef,
                date: new Date(Date.now() - 10 * 60_000).toISOString(),
                amount: { amount: Number(intentThai2.amount_formatted), currency: 'THB' },
                receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      } as any);
      assert.equal(oldSlipRes.status, 400);
      assert.equal(((await oldSlipRes.json()) as any).code, 'SLIP_TIMESTAMP_BEFORE_ORDER');

      // Verify transRef was NOT burned in seller_qr_webhook_events!
      const burnedCheck = await db.prepare('SELECT id FROM seller_qr_webhook_events WHERE external_tx_id = ?').bind(reusableTransRef).first<any>();
      assert.equal(burnedCheck, null, 'Rejected old slip must NOT claim/burn transRef');

      // 2) Missing timestamp -> 400 SLIP_TIMESTAMP_MISSING
      const missingTsRes = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${secOrder2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentThai2.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: secOrder2.parent_order.id },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 200,
              data: {
                transRef: reusableTransRef,
                amount: { amount: Number(intentThai2.amount_formatted) },
                receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      } as any);
      assert.equal(missingTsRes.status, 400);
      assert.equal(((await missingTsRes.json()) as any).code, 'SLIP_TIMESTAMP_MISSING');

      // 3) Future timestamp (+10m) -> 400 SLIP_TIMESTAMP_INVALID
      const futureTsRes = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${secOrder2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentThai2.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: secOrder2.parent_order.id },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 200,
              data: {
                transRef: reusableTransRef,
                date: new Date(Date.now() + 10 * 60_000).toISOString(),
                amount: { amount: Number(intentThai2.amount_formatted), currency: 'THB' },
                receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      } as any);
      assert.equal(futureTsRes.status, 400);
      assert.equal(((await futureTsRes.json()) as any).code, 'SLIP_TIMESTAMP_INVALID');

      // 4) SlipOK short HH:mm (seconds truncated to :00, within 120s tolerance of intent.created_at at :45) -> 200 PAID!
      const bkkNow = new Date(Date.now() + 7 * 3600_000);
      const bkkDateDashed = `${bkkNow.getUTCFullYear()}-${String(bkkNow.getUTCMonth() + 1).padStart(2, '0')}-${String(bkkNow.getUTCDate()).padStart(2, '0')}`;
      const bkkTimeShort = `${String(bkkNow.getUTCHours()).padStart(2, '0')}:${String(bkkNow.getUTCMinutes()).padStart(2, '0')}`;
      const shortTimeRes = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${secOrder2.parent_order.id}/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: intentThai2.intent_id, slip_payload: '004100060000010103004022020261216' }),
        }),
        env,
        params: { id: secOrder2.parent_order.id },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              status: 200,
              data: {
                transRef: reusableTransRef,
                transDate: bkkDateDashed,
                transTime: bkkTimeShort,
                amount: { amount: Number(intentThai2.amount_formatted), currency: '764' },
                receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          ),
      } as any);
      assert.equal(shortTimeRes.status, 200);
      assert.equal(((await shortTimeRes.json()) as any).status, 'PAID');

      // (f) UTF-8 multi-byte payload > 65,536 bytes (with string length < 65,536 and NO Content-Length header) -> 413
      const utf8HeavyPayload = 'あ'.repeat(30_000); // 30,000 UTF-16 chars = 90,000 UTF-8 bytes > 65,536
      const bigReq = new Request(`${ORIGIN}/api/webhooks/qr/casso/seller/${sellerAId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'secure-token': CASSO_SECRET, 'cf-connecting-ip': '198.51.100.14' },
        body: utf8HeavyPayload,
      });
      const bigRes = await qrWebhookApi.onRequestPost({
        request: bigReq,
        env,
        params: { slug: 'casso', sellerId: sellerAId },
      } as any);
      assert.equal(bigRes.status, 413);

      // (g) Sanitized 500 error responses (zero internal error leak on both QR routes)
      const brokenDbEnv = {
        ...env,
        DB: {
          prepare() {
            throw new Error('SECRET_INTERNAL_SQLITE_DIAGNOSTIC_TOKEN');
          },
        },
      };
      const wh500Res = await qrWebhookApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/webhooks/qr/casso/seller/unknown_500_test`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.15' },
          body: '{}',
        }),
        env: brokenDbEnv,
        params: { slug: 'casso', sellerId: 'unknown_500_test' },
      } as any);
      assert.equal(wh500Res.status, 500);
      assert.equal((await wh500Res.text()).includes('SECRET_INTERNAL_SQLITE_DIAGNOSTIC_TOKEN'), false);

      const brokenOrderDbEnv = {
        ...env,
        DB: {
          prepare(sql: string) {
            if (sql.includes('seller_parent_orders')) {
              throw new Error('SECRET_INTERNAL_SQLITE_DIAGNOSTIC_TOKEN');
            }
            return db.prepare(sql);
          },
        },
      };
      const slip500Res = await verifyQrSlipApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi/ord_500/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: 'qrint_500' }),
        }),
        env: brokenOrderDbEnv,
        params: { id: 'ord_500' },
      } as any);
      assert.equal(slip500Res.status, 500);
      assert.equal((await slip500Res.text()).includes('SECRET_INTERNAL_SQLITE_DIAGNOSTIC_TOKEN'), false);

      // (h) 3 UI Polishing Guards (ProductDetailModal out-of-stock guest disabled + 6-lang specs + MultiLineAnalyticsChart clamp)
      const pdmSrc = fs.readFileSync(path.resolve('src/components/ProductDetailModal.tsx'), 'utf8');
      assert.ok(pdmSrc.includes('SPEC_LABEL_I18N_MAP'), 'ProductDetailModal must localize default spec labels via ASCII map');
      assert.equal(normalizeVietnamese('K\u1ebft n\u1ed1i / Chu\u1ea9n c\u1eafm'), 'ket noi chuan cam');
      assert.ok(pdmSrc.includes("'ket noi chuan cam': 'sfModulesExt.specConnectivity'"), 'SPEC_LABEL_I18N_MAP keys must match normalizeVietnamese() output without slashes');
      assert.ok(pdmSrc.includes("'thuong hieu nguon goc': 'sfModulesExt.specBrandOrigin'"));
      assert.ok(pdmSrc.includes("'bao hanh doi tra': 'sfModulesExt.specWarrantyReturn'"));
      assert.ok(pdmSrc.includes("'xuat xu vung nguyen lieu': 'sfModulesExt.specOriginRegion'"));
      assert.ok((pdmSrc.match(/disabled=\{isOutOfStock \|\| isRiskChecking \|\| isRiskBlocked\}/g) || []).length >= 2, 'ProductDetailModal must disable guest buy CTA when out of stock on both Desktop and Mobile');
      const chartSrc = fs.readFileSync(path.resolve('src/admin/components/MultiLineAnalyticsChart.tsx'), 'utf8');
      assert.ok(chartSrc.includes('buildSvgPath(points, paddingTop, paddingTop + chartHeight)'), 'MultiLineAnalyticsChart must clamp Bezier control points inside [paddingTop, paddingTop + chartHeight]');
      const secLocales = ['vi', 'en', 'zh', 'th', 'lo', 'ru'];
      for (const loc of secLocales) {
        const sfPack = JSON.parse(fs.readFileSync(path.resolve(`src/locales/packs/storefront-${loc}.json`), 'utf8'));
        assert.ok(sfPack.sfModulesExt?.specBrand && sfPack.sfModulesExt?.specConnectivity && sfPack.sfModulesExt?.specWarranty && sfPack.sfModulesExt?.specOrigin, `storefront-${loc}.json missing spec* keys`);
      }
    });

    console.log(`\nALL ${passed} SUITE #108 UNIVERSAL QR PAYMENT CORE TESTS PASSED.`);
  } finally {
    raw.close();
  }
}

run().catch((err) => {
  console.error('SUITE #108 FAILED:', err);
  process.exit(1);
});
