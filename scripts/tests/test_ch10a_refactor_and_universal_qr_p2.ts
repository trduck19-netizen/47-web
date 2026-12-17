/**
 * Suite #116 — Wave 2 (Phase 10A):
 *  1. Mega-file modularization line budgets & Strangler-Facade export parity
 *     (d1_service.ts <= 6500, sync.ts <= 3800, CrawlerModule.tsx <= 3800)
 *  2. Fail-closed financial D1 read/write error propagation (no silent .catch(() => null))
 *  3. Universal QR Phase 2: LOCAL_LAOQR (Tag 38, 53=418, 58=LA, CRC16) + LAK 22-currency FX + LA country hint
 *  4. Universal QR Phase 2 Engine 2 API Dynamic QR + Signed Webhooks:
 *     - AIRWALLEX (OAuth cache + payment_intent + x-signature + ±300s timestamp replay guard)
 *     - ABA_PAYWAY (HMAC-SHA512 Base64 + generate-qr + x-aba-signature webhook)
 *     - SETU_UPI (OAuth cache + payment-links + x-setu-signature webhook)
 *  5. D1 Billing Guard header allowlist & SellerUniversalQrPanel UI parity
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import * as d1Service from '../../functions/services/d1_service';
import { onRequestPost as sepayWebhookPost } from '../../functions/api/webhooks/sepay';
import { casLockNextInStockCode } from '../../functions/services/seller_gateway_shared';
import {
  DEFAULT_FX_RATES,
  FX_SANITY_BOUNDS,
  SUPPORTED_FX_CURRENCIES,
  convertCoreToMinorUnits,
} from '../../functions/services/fx_rate_service';
import {
  resolveSellerPaymentCountry,
  suggestGatewayHintForCountry,
} from '../../functions/services/payment_country_service';
import {
  buildLaoQrLocal,
  buildLocalQrByStandard,
  verifyEmvcoCrc16,
} from '../../functions/services/emvco_qr_builder';
import {
  ALLOWED_UNIVERSAL_QR_HOSTS,
  SANDBOX_UNIVERSAL_QR_HOSTS,
  UNIVERSAL_QR_PROVIDERS,
  createOrReuseUniversalQrIntent,
  hmacBase64,
  hmacHex,
  prepareSellerQrGatewayWrite,
  resetUniversalQrCachesForTests,
  resolveUniversalQrEventNamespace,
  safeUniversalQrFetch,
  verifyAndParseUniversalQrWebhook,
  type SellerQrGatewayRow,
} from '../../functions/services/seller_universal_qr_service';
import { isKillSwitchExemptWebhookRoute } from '../../functions/services/d1_billing_guard_service';

const ROOT = process.cwd();
const SECRET_KEY = 'test_ch10a_marketplace_secret_key_32_bytes!!';

function countLines(relPath: string): number {
  const txt = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  return txt.split(/\r?\n/).length;
}

async function step(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    console.error(`  ❌ ${name}:`, err?.message || err);
    throw err;
  }
}

async function run() {
  console.log('=== Suite #116: Wave 2 (Phase 10A) Refactor + Fail-Closed + Universal QR Phase 2 ===');
  const harness = createProdSchemaD1Harness();
  const { db } = harness;

  try {
    await step('1. Mega-file line budgets & Strangler-Facade export parity', () => {
      const d1Lines = countLines('functions/services/d1_service.ts');
      const syncLines = countLines('functions/api/sync.ts');

      assert.ok(d1Lines <= 6500, `d1_service.ts (${d1Lines}) must be <= 6500 lines`);
      assert.ok(syncLines <= 3800, `sync.ts (${syncLines}) must be <= 3800 lines`);

      for (const rel of [
        'functions/services/d1_core_commerce_service.ts',
        'functions/services/d1_settings_and_sync_service.ts',
        'functions/services/sync_repair_and_maintenance_service.ts',
      ]) {
        assert.ok(fs.existsSync(path.join(ROOT, rel)), `Extracted module missing: ${rel}`);
      }
      // Retired legacy crawler modules stay deleted
      assert.equal(fs.existsSync(path.join(ROOT, 'src/admin/modules/CrawlerModule.tsx')), false);
      assert.equal(fs.existsSync(path.join(ROOT, 'functions/services/sync_crawler_actions_service.ts')), false);

      // Facade re-export parity on d1_service.ts
      assert.equal(typeof d1Service.getSettingD1, 'function');
      assert.equal(typeof d1Service.setSettingD1, 'function');
      assert.equal(typeof d1Service.checkAndExpireSellerOrdersD1, 'function');
      assert.equal(typeof d1Service.syncProductStockCounter, 'function');
      assert.equal(typeof d1Service.loadAllStoreProductsD1, 'function');
      assert.equal(typeof d1Service.loadAllGiveawaysD1, 'function');
    });

    await step('2. Fail-closed financial D1 read/write error propagation (no silent .catch(() => null))', async () => {
      // 2a. webhooks/sepay.ts returns 503 SEPAY_CONFIG_READ_FAILED when D1 throws transient IO error
      const failingDb = {
        prepare: () => ({
          bind: () => ({
            first: async () => {
              throw new Error('D1_TRANSIENT_IO_TIMEOUT');
            },
            all: async () => {
              throw new Error('D1_TRANSIENT_IO_TIMEOUT');
            },
            run: async () => {
              throw new Error('D1_TRANSIENT_IO_TIMEOUT');
            },
          }),
          first: async () => {
            throw new Error('D1_TRANSIENT_IO_TIMEOUT');
          },
        }),
      } as any;

      const req = new Request('https://example.com/api/webhooks/sepay', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Apikey test_webhook_key_123456',
        },
        body: JSON.stringify({
          id: 999111,
          transferType: 'in',
          transferAmount: 50000,
          content: 'NAP TEST',
          accountNumber: '1234567890',
        }),
      });
      const res = await sepayWebhookPost({
        request: req,
        env: { DB: failingDb, SEPAY_WEBHOOK_API_KEY: 'test_webhook_key_123456' },
      } as any);
      assert.equal(res.status, 503, `Expected 503 on D1 read error in webhooks/sepay.ts, got ${res.status}`);
      const resBody: any = await res.json();
      assert.equal(resBody.code, 'SEPAY_CONFIG_READ_FAILED');

      // 2b. casLockNextInStockCode propagates transient D1 error instead of swallowing to null
      await assert.rejects(
        () => casLockNextInStockCode(failingDb, 'prod_1', 'seller_1', 'ord_1', new Date().toISOString()),
        /D1_TRANSIENT_IO_TIMEOUT/
      );

      // 2c. peer_trade_service.ts does not swallow verify query with .catch(() => null)
      const peerSrc = fs.readFileSync(path.join(ROOT, 'functions/services/peer_trade_service.ts'), 'utf8');
      assert.ok(
        !/SELECT name FROM sqlite_master[\s\S]{0,160}\.catch\(\(\)\s*=>\s*null\)/.test(peerSrc),
        'peer_trade_service.ts verify query must fail-closed (no .catch(() => null))'
      );
    });

    await step('3. LOCAL_LAOQR EMVCo Tag 38 + 22-currency LAK BigInt FX + LA payment country', async () => {
      assert.equal(SUPPORTED_FX_CURRENCIES.length, 22);
      assert.ok(SUPPORTED_FX_CURRENCIES.includes('LAK'));
      assert.equal(FX_SANITY_BOUNDS.LAK.exponent, 0);

      const conv = convertCoreToMinorUnits(100000, 'LAK', DEFAULT_FX_RATES);
      assert.equal(conv.currency, 'LAK');
      assert.equal(conv.exponent, 0);
      assert.ok(Number.isInteger(conv.amountMinor) && conv.amountMinor > 80000, `Unexpected LAK minor amount: ${conv.amountMinor}`);

      assert.equal(suggestGatewayHintForCountry('LA'), 'uqr_laoqr_lak');
      const countryRes = resolveSellerPaymentCountry({
        qrOk: false,
        momoOk: false,
        cryptoOk: false,
        alipayOk: false,
        uqrCurrencies: ['LAK'],
      });
      assert.equal(countryRes.payment_display_country, 'LA');

      const directQr = buildLaoQrLocal({
        bankCode: 'BCEL',
        accountNumber: '01012000123456',
        merchantName: 'Vientiane Shop',
        city: 'Vientiane',
        amountMinorLak: 87392,
        memo: 'P47LAO00001',
      });
      assert.equal(verifyEmvcoCrc16(directQr), true, 'LaoQR CRC16-CCITT must verify');
      assert.ok(directQr.includes('A0000005241010'), 'LaoQR must embed LAPNet AID in Tag 38');
      assert.ok(directQr.includes('5303418'), 'LaoQR must embed ISO 4217 numeric currency 418 (LAK)');
      assert.ok(directQr.includes('5802LA'), 'LaoQR must embed country code LA');
      assert.ok(directQr.includes('540587392'), 'LaoQR must embed integer LAK amount in Tag 54');
      assert.ok(directQr.includes('P47LAO00001'), 'LaoQR must embed memo in Tag 62');

      const viaDispatch = buildLocalQrByStandard({
        standard: 'LOCAL_LAOQR',
        publicAccount: { receiving_bank_code: 'LDB', account_number: '220011223344', account_name: 'Lao Digital' },
        currency: 'LAK',
        amountMinor: 50000,
        memo: 'P47LAO00002',
      });
      assert.equal(verifyEmvcoCrc16(viaDispatch), true);
      assert.ok(viaDispatch.includes('5303418') && viaDispatch.includes('5802LA'));

      // Currency mismatch rejected for LOCAL_LAOQR
      await assert.rejects(
        () => prepareSellerQrGatewayWrite({ provider_code: 'LOCAL_LAOQR', settlement_currency: 'USD', secretKeyStr: SECRET_KEY }),
        (err: any) => err?.code === 'GATEWAY_CURRENCY_MISMATCH'
      );
    });

    await step('4. AIRWALLEX Dynamic QR + OAuth cache + SSRF sandbox gate + signed webhook (±300s)', async () => {
      resetUniversalQrCachesForTests();
      assert.ok(UNIVERSAL_QR_PROVIDERS.AIRWALLEX);
      assert.ok(ALLOWED_UNIVERSAL_QR_HOSTS.has('api.airwallex.com'));
      assert.ok(SANDBOX_UNIVERSAL_QR_HOSTS.has('api-demo.airwallex.com'));

      // SSRF blocks sandbox host when sandboxMode=false and blocks arbitrary host
      await assert.rejects(
        () => safeUniversalQrFetch('https://api-demo.airwallex.com/api/v1/authentication/login', { method: 'POST' }, { sandboxMode: false }),
        (err: any) => err?.code === 'SSRF_HOST_NOT_ALLOWED'
      );
      await assert.rejects(
        () => safeUniversalQrFetch('https://evil.example.com/pay', { method: 'POST' }, { sandboxMode: true }),
        (err: any) => err?.code === 'SSRF_HOST_NOT_ALLOWED'
      );

      const prepared = await prepareSellerQrGatewayWrite({
        provider_code: 'AIRWALLEX',
        display_label: 'Airwallex Global USD',
        settlement_currency: 'USD',
        public_account: { sandbox_mode: true },
        credentials: {
          client_id: 'awx_client_test_001',
          api_key: 'awx_api_key_test_secret_123456',
          webhook_secret: 'awx_wh_secret_very_strong_32_bytes!!',
        },
        secretKeyStr: SECRET_KEY,
      });

      const gwRow: SellerQrGatewayRow = {
        id: 'gw_awx_1',
        seller_id: 'seller_awx_1',
        shop_id: null,
        ...prepared,
        admin_locked: 0,
        admin_lock_reason: null,
        last_verified_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      let loginCalls = 0;
      const mockFetch: typeof fetch = async (input) => {
        const u = String(input);
        if (u === 'https://api-demo.airwallex.com/api/v1/authentication/login') {
          loginCalls++;
          return new Response(JSON.stringify({ token: 'awx_tok_cached_1', expires_at: new Date(Date.now() + 600_000).toISOString() }), { status: 200 });
        }
        if (u === 'https://api-demo.airwallex.com/api/v1/pa/payment_intents/create') {
          return new Response(
            JSON.stringify({
              id: 'int_awx_987654',
              next_action: { qrcode: 'https://pay.airwallex.com/qr/int_awx_987654', url: 'https://checkout-demo.airwallex.com/int_awx_987654' },
            }),
            { status: 201 }
          );
        }
        return new Response('not found', { status: 404 });
      };

      const { intent } = await createOrReuseUniversalQrIntent({
        db,
        env: { MARKETPLACE_CODE_KEY: SECRET_KEY },
        parentOrderId: 'po_awx_1',
        payeeSellerId: 'seller_awx_1',
        orderIds: ['so_awx_1'],
        orderCode: 'ORD-AWX-1',
        amountCore: 255000,
        gateway: gwRow,
        origin: 'https://universal-mall-shop.pages.dev',
        fetchImpl: mockFetch,
      });
      assert.equal(loginCalls, 1);
      assert.equal(intent.external_intent_id, 'int_awx_987654');
      assert.equal(intent.qr_payload, 'https://pay.airwallex.com/qr/int_awx_987654');

      // Second intent reuses cached Airwallex OAuth token (loginCalls remains 1)
      await createOrReuseUniversalQrIntent({
        db,
        env: { MARKETPLACE_CODE_KEY: SECRET_KEY },
        parentOrderId: 'po_awx_2',
        payeeSellerId: 'seller_awx_1',
        orderIds: ['so_awx_2'],
        orderCode: 'ORD-AWX-2',
        amountCore: 255000,
        gateway: gwRow,
        origin: 'https://universal-mall-shop.pages.dev',
        fetchImpl: mockFetch,
      });
      assert.equal(loginCalls, 1, 'Airwallex OAuth token must be cached in isolate RAM');

      const whSecret = 'awx_wh_secret_very_strong_32_bytes!!';
      const tsNow = String(Date.now());
      const okPayload = JSON.stringify({
        id: 'evt_awx_001',
        name: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'int_awx_987654',
            amount: 10.05,
            currency: 'USD',
            merchant_order_id: intent.payment_memo_code,
          },
        },
      });
      const goodSig = await hmacHex('SHA-256', whSecret, `${tsNow}${okPayload}`);

      const parsedOk = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/airwallex/seller/seller_awx_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-timestamp': tsNow, 'x-signature': goodSig },
          body: okPayload,
        }),
        rawBody: okPayload,
        gateway: gwRow,
        creds: { webhook_secret: whSecret },
      });
      assert.equal(parsedOk.verified, true);
      assert.equal(parsedOk.events.length, 1);
      assert.equal(parsedOk.events[0].isTestPing, false);
      assert.equal(parsedOk.events[0].receivedMinorAmount, 1005);
      assert.equal(parsedOk.events[0].currency, 'USD');
      assert.equal(parsedOk.events[0].externalIntentId, 'int_awx_987654');

      // Bad signature rejected
      const parsedBad = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/airwallex/seller/seller_awx_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-timestamp': tsNow, 'x-signature': '00'.repeat(32) },
          body: okPayload,
        }),
        rawBody: okPayload,
        gateway: gwRow,
        creds: { webhook_secret: whSecret },
      });
      assert.equal(parsedBad.verified, false);
      assert.equal(parsedBad.reason, 'AIRWALLEX_SIGNATURE_MISMATCH');

      // Stale timestamp (> 300s) rejected
      const staleTs = String(Date.now() - 400_000);
      const staleSig = await hmacHex('SHA-256', whSecret, `${staleTs}${okPayload}`);
      const parsedStale = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/airwallex/seller/seller_awx_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-timestamp': staleTs, 'x-signature': staleSig },
          body: okPayload,
        }),
        rawBody: okPayload,
        gateway: gwRow,
        creds: { webhook_secret: whSecret },
      });
      assert.equal(parsedStale.verified, false);
      assert.equal(parsedStale.reason, 'AIRWALLEX_TIMESTAMP_EXPIRED');

      // Non-terminal event must NOT settle (returns isTestPing=true)
      const createdPayload = JSON.stringify({
        id: 'evt_awx_002',
        name: 'payment_intent.created',
        data: { object: { id: 'int_awx_987654', amount: 10.05, currency: 'USD' } },
      });
      const createdSig = await hmacHex('SHA-256', whSecret, `${tsNow}${createdPayload}`);
      const parsedCreated = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/airwallex/seller/seller_awx_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-timestamp': tsNow, 'x-signature': createdSig },
          body: createdPayload,
        }),
        rawBody: createdPayload,
        gateway: gwRow,
        creds: { webhook_secret: whSecret },
      });
      assert.equal(parsedCreated.verified, true);
      assert.equal(parsedCreated.events[0].isTestPing, true);
      assert.equal(resolveUniversalQrEventNamespace('AIRWALLEX', gwRow.id), 'AIRWALLEX');
    });

    await step('5. ABA_PAYWAY Dynamic QR + HMAC-SHA512 Base64 Signed Webhook', async () => {
      resetUniversalQrCachesForTests();
      assert.ok(ALLOWED_UNIVERSAL_QR_HOSTS.has('checkout.payway.com.kh'));
      assert.ok(SANDBOX_UNIVERSAL_QR_HOSTS.has('checkout-sandbox.payway.com.kh'));

      const abaKey = 'aba_payway_api_secret_key_32_bytes!!';
      const prepared = await prepareSellerQrGatewayWrite({
        provider_code: 'ABA_PAYWAY',
        display_label: 'ABA PayWay KHQR',
        settlement_currency: 'KHR',
        public_account: { sandbox_mode: false },
        credentials: { client_id: 'merchant_kh_01', api_key: abaKey, webhook_secret: abaKey },
        secretKeyStr: SECRET_KEY,
      });
      const gwRow: SellerQrGatewayRow = {
        id: 'gw_aba_1',
        seller_id: 'seller_aba_1',
        shop_id: null,
        ...prepared,
        admin_locked: 0,
        admin_lock_reason: null,
        last_verified_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      let receivedHash = '';
      const mockFetch: typeof fetch = async (input, init) => {
        assert.equal(String(input), 'https://checkout.payway.com.kh/api/payment-gateway/v1/payments/generate-qr');
        const body = JSON.parse(String(init?.body || '{}'));
        receivedHash = String(body.hash || '');
        return new Response(
          JSON.stringify({
            tran_id: body.tran_id,
            qrString: '00020101021229180014merchant@aba53031165802KH6304ABCD',
            abapay_deeplink: 'https://payway.com.kh/deeplink/khqr',
          }),
          { status: 200 }
        );
      };

      const { intent } = await createOrReuseUniversalQrIntent({
        db,
        env: { MARKETPLACE_CODE_KEY: SECRET_KEY },
        parentOrderId: 'po_aba_1',
        payeeSellerId: 'seller_aba_1',
        orderIds: ['so_aba_1'],
        orderCode: 'ORD-ABA-1',
        amountCore: 63000,
        gateway: gwRow,
        origin: 'https://universal-mall-shop.pages.dev',
        fetchImpl: mockFetch,
      });
      assert.ok(receivedHash.length >= 64, 'ABA PayWay must sign request with HMAC-SHA512 Base64');
      assert.ok(intent.qr_payload?.includes('merchant@aba'));

      // Valid ABA webhook (status=0)
      const abaBody = JSON.stringify({
        tran_id: intent.external_intent_id,
        apv: 'APV998877',
        status: 0,
        amount: intent.payable_minor_amount,
        currency: 'KHR',
      });
      const abaSig = await hmacBase64('SHA-512', abaKey, abaBody);
      const parsedOk = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/aba_payway/seller/seller_aba_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-aba-signature': abaSig },
          body: abaBody,
        }),
        rawBody: abaBody,
        gateway: gwRow,
        creds: { webhook_secret: abaKey },
      });
      assert.equal(parsedOk.verified, true);
      assert.equal(parsedOk.events[0].isTestPing, false);
      assert.equal(parsedOk.events[0].externalTxId, 'APV998877');
      assert.equal(parsedOk.events[0].receivedMinorAmount, intent.payable_minor_amount);

      // Failed status=1 ignored safely
      const failBody = JSON.stringify({ tran_id: intent.external_intent_id, apv: '', status: 1, amount: intent.payable_minor_amount });
      const failSig = await hmacBase64('SHA-512', abaKey, failBody);
      const parsedFail = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/aba_payway/seller/seller_aba_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-aba-signature': failSig },
          body: failBody,
        }),
        rawBody: failBody,
        gateway: gwRow,
        creds: { webhook_secret: abaKey },
      });
      assert.equal(parsedFail.verified, true);
      assert.equal(parsedFail.events[0].isTestPing, true);
      assert.equal(resolveUniversalQrEventNamespace('ABA_PAYWAY', gwRow.id), 'ABA_PAYWAY');

      // Missing currency on ABA_PAYWAY (dual USD/KHR rail) MUST NOT fallback to gateway.settlement_currency
      const abaUsdGateway: SellerQrGatewayRow = { ...gwRow, settlement_currency: 'USD' };
      const missingCurrBody = JSON.stringify({
        tran_id: intent.external_intent_id,
        apv: 'APV_NO_CURR',
        status: 0,
        amount: 1000,
      });
      const missingCurrSig = await hmacBase64('SHA-512', abaKey, missingCurrBody);
      const parsedMissingCurr = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/aba_payway/seller/seller_aba_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-aba-signature': missingCurrSig },
          body: missingCurrBody,
        }),
        rawBody: missingCurrBody,
        gateway: abaUsdGateway,
        creds: { webhook_secret: abaKey },
      });
      assert.equal(parsedMissingCurr.verified, true);
      assert.equal(parsedMissingCurr.events[0].isTestPing, false);
      assert.equal(parsedMissingCurr.events[0].missingCurrency, true, 'ABA_PAYWAY missing currency must flag missingCurrency');
      assert.equal(parsedMissingCurr.events[0].currency, '', 'ABA_PAYWAY missing currency must not silently inherit USD/KHR');

      // Empty signing secret fails closed across all Phase 2 webhook providers (AIRWALLEX, ABA_PAYWAY, SETU_UPI)
      for (const [prov, expectedReason] of [
        ['AIRWALLEX', 'AIRWALLEX_SECRET_MISSING'],
        ['ABA_PAYWAY', 'ABA_PAYWAY_SECRET_MISSING'],
        ['SETU_UPI', 'SETU_UPI_SECRET_MISSING'],
      ] as const) {
        const emptyRes = await verifyAndParseUniversalQrWebhook({
          request: new Request(`https://example.com/api/webhooks/qr/${prov.toLowerCase()}/seller/seller_aba_1`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          }),
          rawBody: '{}',
          gateway: { ...gwRow, provider_code: prov },
          creds: { webhook_secret: '', api_key: '' },
        });
        assert.equal(emptyRes.verified, false, `${prov} must fail closed when secret is empty`);
        assert.equal(emptyRes.reason, expectedReason);
      }
    });

    await step('6. SETU_UPI Dynamic QR + x-setu-signature Signed Webhook', async () => {
      resetUniversalQrCachesForTests();
      assert.ok(ALLOWED_UNIVERSAL_QR_HOSTS.has('prod.setu.co'));
      assert.ok(SANDBOX_UNIVERSAL_QR_HOSTS.has('uat.setu.co'));

      const setuSecret = 'setu_upi_webhook_secret_32_bytes_!!';
      const prepared = await prepareSellerQrGatewayWrite({
        provider_code: 'SETU_UPI',
        display_label: 'Setu UPI India',
        settlement_currency: 'INR',
        public_account: { sandbox_mode: true },
        credentials: { client_id: 'setu_scheme_01', api_key: setuSecret, webhook_secret: setuSecret },
        secretKeyStr: SECRET_KEY,
      });
      const gwRow: SellerQrGatewayRow = {
        id: 'gw_setu_1',
        seller_id: 'seller_setu_1',
        shop_id: null,
        ...prepared,
        admin_locked: 0,
        admin_lock_reason: null,
        last_verified_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const mockFetch: typeof fetch = async (input) => {
        const u = String(input);
        if (u === 'https://uat.setu.co/api/v2/auth/token') {
          return new Response(JSON.stringify({ data: { token: 'setu_jwt_tok_1' } }), { status: 200 });
        }
        if (u === 'https://uat.setu.co/api/v2/payment-links') {
          return new Response(
            JSON.stringify({
              data: {
                platformBillID: 'SETU_BILL_778899',
                paymentLink: {
                  upiLink: 'upi://pay?pa=merchant@setu&am=330.00&cu=INR',
                  shortURL: 'https://setu.co/p/778899',
                },
              },
            }),
            { status: 201 }
          );
        }
        return new Response('not found', { status: 404 });
      };

      const { intent } = await createOrReuseUniversalQrIntent({
        db,
        env: { MARKETPLACE_CODE_KEY: SECRET_KEY },
        parentOrderId: 'po_setu_1',
        payeeSellerId: 'seller_setu_1',
        orderIds: ['so_setu_1'],
        orderCode: 'ORD-SETU-1',
        amountCore: 100000,
        gateway: gwRow,
        origin: 'https://universal-mall-shop.pages.dev',
        fetchImpl: mockFetch,
      });
      assert.equal(intent.external_intent_id, 'SETU_BILL_778899');
      assert.ok(intent.qr_payload?.startsWith('upi://pay?'));

      const setuBody = JSON.stringify({
        eventId: 'ev_setu_01',
        eventType: 'PAYMENT_SUCCESSFUL',
        data: {
          platformBillID: 'SETU_BILL_778899',
          billerBillID: intent.payment_memo_code,
          upiReferenceId: 'UTR4029918822',
          amountPaid: { value: intent.payable_minor_amount, currencyCode: 'INR' },
        },
      });
      const setuSig = await hmacHex('SHA-256', setuSecret, setuBody);
      const parsedOk = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/setu_upi/seller/seller_setu_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-setu-signature': setuSig },
          body: setuBody,
        }),
        rawBody: setuBody,
        gateway: gwRow,
        creds: { webhook_secret: setuSecret },
      });
      assert.equal(parsedOk.verified, true);
      assert.equal(parsedOk.events[0].isTestPing, false);
      assert.equal(parsedOk.events[0].externalTxId, 'UTR4029918822');
      assert.equal(parsedOk.events[0].receivedMinorAmount, intent.payable_minor_amount);
      assert.equal(parsedOk.events[0].currency, 'INR');

      // Bad signature rejected
      const parsedBad = await verifyAndParseUniversalQrWebhook({
        request: new Request('https://example.com/api/webhooks/qr/setu_upi/seller/seller_setu_1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-setu-signature': 'bad_sig' },
          body: setuBody,
        }),
        rawBody: setuBody,
        gateway: gwRow,
        creds: { webhook_secret: setuSecret },
      });
      assert.equal(parsedBad.verified, false);
      assert.equal(parsedBad.reason, 'SETU_UPI_SIGNATURE_MISMATCH');
      assert.equal(resolveUniversalQrEventNamespace('SETU_UPI', gwRow.id), 'SETU_UPI');
    });

    await step('7. D1 Billing Guard header allowlist & SellerUniversalQrPanel UI options', () => {
      assert.equal(
        isKillSwitchExemptWebhookRoute(
          '/api/webhooks/qr/airwallex/seller/s1',
          'POST',
          new Headers({ 'x-signature': 'abc123' }),
          new URL('https://example.com/api/webhooks/qr/airwallex/seller/s1')
        ),
        true
      );
      assert.equal(
        isKillSwitchExemptWebhookRoute(
          '/api/webhooks/qr/setu_upi/seller/s1',
          'POST',
          new Headers({ 'x-setu-signature': 'abc123' }),
          new URL('https://example.com/api/webhooks/qr/setu_upi/seller/s1')
        ),
        true
      );
      assert.equal(
        isKillSwitchExemptWebhookRoute(
          '/api/webhooks/qr/aba_payway/seller/s1',
          'POST',
          new Headers({ 'x-aba-signature': 'abc123' }),
          new URL('https://example.com/api/webhooks/qr/aba_payway/seller/s1')
        ),
        true
      );

      const panelSrc = fs.readFileSync(path.join(ROOT, 'src/components/seller/SellerUniversalQrPanel.tsx'), 'utf8');
      for (const token of ['LOCAL_LAOQR', 'AIRWALLEX', 'ABA_PAYWAY', 'SETU_UPI', "'LAK'"]) {
        assert.ok(panelSrc.includes(token), `SellerUniversalQrPanel.tsx must include ${token}`);
      }
    });

    console.log('✅ Suite #116 PASSED (7/7)');
  } finally {
    resetUniversalQrCachesForTests();
    harness.raw.close();
  }
}

run().catch((err) => {
  console.error('❌ Suite #116 FAILED:', err);
  process.exit(1);
});
