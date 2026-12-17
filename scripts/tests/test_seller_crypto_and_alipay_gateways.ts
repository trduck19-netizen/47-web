/**
 * Suite #79 — Seller Direct Crypto & Alipay Gateways (Migration 0091)
 *
 * Covers end-to-end against real `schema/d1_prod_schema.sql` (`createProdSchemaD1Harness()` + `node:sqlite`)
 * and real Web Crypto (`crypto.subtle` HMAC-SHA512 canonical sort & raw, RSA-2048 SPKI/PKCS#8 SHA-512 & RSA2 SHA-256,
 * Stripe HMAC-SHA256 + >300s timestamp replay rejection):
 * 1. Crypto 3 providers (`NOWPAYMENTS`, `OXAPAY`, `BINANCE_PAY`) checkout + 30m TTL + FX USD cents lock + session reuse + IPN -> atomic 0s code delivery + Zero Custody (`pending_balance_core = 0`, `available_balance_core = 0`) + idempotent replay
 * 2. Crypto `partially_paid` -> `UNDERPAID` (no delivery) -> manual exception resolution (`DELIVER_ORDER`, `MARK_REFUNDED`), `expired` -> `EXPIRED_PAYMENT`, 10 invalid signatures -> `429 Retry-After`, missing `MARKETPLACE_CODE_KEY` -> `500`, platform voucher rejected `400`, affiliate direct default-ON when wallet disabled & dual kill-switch -> `403 AFFILIATE_REQUIRES_PLATFORM_WALLET`
 * 3. Alipay 3 modes (`ALIPAY_CN` form-urlencoded RSA2 -> HTTP 200 `'success'`, `ANTOM` RSA2 JSON -> Antom SUCCESS JSON, `STRIPE_ALIPAY` -> `{ received: true }` & stale `>300s` replay rejected `401`), `AMOUNT_MISMATCH` rejection, SSRF host allowlist rejection
 * 4. `d1_billing_guard_service` + `_worker.ts` (spoofed POST without signature -> `503` with `0` D1 prepares; signed Crypto & Alipay webhooks -> bypass & execute)
 * 5. `DORMANT -> TRIAL` activation on first valid Crypto/Alipay config save, FX out-of-bounds `400 FX_RATE_OUT_OF_BOUNDS`, Admin lock/unlock, `user_ai_api_service` RBAC, shared seam invariants (`checkAndExpireSellerOrdersD1`, `resolvePaymentMethodGroup`, `resolveSpecificSellerPaymentMethod`, `loadAllStoreProductsD1`)
 * 6. 6-locale parity, Rule 10 zero hardcoded secrets, `React.lazy()` on all 4 new Admin/Seller panels, and checkout/cart/module integration wiring
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import {
  assertAffiliateOperational,
  encryptCode,
  isAffiliateDirectSettlementEnabled,
} from '../../functions/services/marketplace_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { FX_RATE_BOUNDS, convertVndToMinorUnits, saveFxRates } from '../../functions/services/fx_rate_service';
import { SellerGatewayConfigError } from '../../functions/services/seller_gateway_shared';
import {
  assertOfficialCryptoUrl,
  canonicalSortJsonString,
  hmacSha512Hex,
  resolveCryptoExceptionTransaction,
  verifyBinancePayRsaSha512,
} from '../../functions/services/seller_crypto_service';
import {
  assertOfficialAlipayUrl,
  buildAlipayCnSignContent,
  hmacSha256Hex,
  resolveAlipayExceptionTransaction,
  signRsaSha256Base64,
} from '../../functions/services/seller_alipay_service';
import {
  D1_GUARD_STATE_KEY,
  invalidateKillSwitchIsolateCache,
} from '../../functions/services/d1_billing_guard_service';
import { checkAndExpireSellerOrdersD1, loadAllStoreProductsD1 } from '../../functions/services/d1_service';
import { resolvePaymentMethodGroup, resolveSpecificSellerPaymentMethod } from '../../functions/services/order_status_service';
import { resolveUserAiEndpointPolicy } from '../../functions/services/user_ai_api_service';
import workerEntry from '../../functions/_worker';
import * as sellerCryptoIndexApi from '../../functions/api/seller/crypto/index';
import * as sellerCryptoTestConnApi from '../../functions/api/seller/crypto/test-connection';
import * as sellerCryptoTxApi from '../../functions/api/seller/crypto/transactions';
import * as sellerAlipayIndexApi from '../../functions/api/seller/alipay/index';
import * as sellerAlipayTestConnApi from '../../functions/api/seller/alipay/test-connection';
import * as sellerAlipayTxApi from '../../functions/api/seller/alipay/transactions';
import * as sellerCryptoWebhookApi from '../../functions/api/webhooks/crypto/seller/[sellerId]';
import * as sellerAlipayWebhookApi from '../../functions/api/webhooks/alipay/seller/[sellerId]';
import { handleAdminSellerCryptoRequest } from '../../functions/api/admin/seller-crypto/index';
import { handleAdminSellerAlipayRequest } from '../../functions/api/admin/seller-alipay/index';
import * as multiApi from '../../functions/api/seller-orders/multi';
import * as multiIdApi from '../../functions/api/seller-orders/multi/[id]';
import * as gatewayInitApi from '../../functions/api/seller-orders/multi/[id]/gateway-init';
import * as storesSlugApi from '../../functions/api/stores/[slug]/index';

const TEST_JWT_SECRET = 'synthetic_suite79_jwt_secret_key_for_unit_test_0001';
const TEST_CODE_KEY = 'synthetic_suite79_marketplace_code_master_key_0001';
const TEST_MASTER_KEY = 'synthetic_suite79_master_admin_api_key_0001';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

class MemoryKVNamespace {
  public store = new Map<string, string>();
  async get(key: string, type?: any): Promise<any> {
    if (!this.store.has(key)) return null;
    const raw = this.store.get(key)!;
    return type === 'json' ? JSON.parse(raw) : raw;
  }
  async put(key: string, value: any): Promise<void> {
    this.store.set(key, typeof value === 'string' ? value : String(value));
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
  async list(): Promise<any> {
    return {
      keys: [...this.store.keys()].map((name) => ({ name })),
      list_complete: true,
      cacheStatus: null,
    };
  }
}

function serializeBatchDb(db: D1Database, prepareCounter?: { count: number }): D1Database {
  let batchTail: Promise<any> = Promise.resolve();
  return {
    prepare(query: string) {
      if (prepareCounter) prepareCounter.count += 1;
      return db.prepare(query);
    },
    dump() {
      return (db as any).dump();
    },
    async batch(stmts: any[]) {
      const run = () => db.batch(stmts);
      const next = batchTail.then(run, run);
      batchTail = next.catch(() => {});
      return next;
    },
    exec(sql: string) {
      return db.exec(sql);
    },
    withSession(constraintOrBookmark?: string) {
      return typeof (db as any).withSession === 'function' ? (db as any).withSession(constraintOrBookmark) : db;
    },
  } as unknown as D1Database;
}

async function generateRsa2048PemPair(hashAlg: 'SHA-256' | 'SHA-512'): Promise<{
  publicKeyPem: string;
  privateKeyPem: string;
  privateKeyCryptoKey: CryptoKey;
}> {
  const kp = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: hashAlg,
    },
    true,
    ['sign', 'verify']
  );
  const spkiBuf = await crypto.subtle.exportKey('spki', kp.publicKey);
  const pkcs8Buf = await crypto.subtle.exportKey('pkcs8', kp.privateKey);
  const toPem = (buf: ArrayBuffer, label: string) => {
    const b64 = Buffer.from(buf).toString('base64');
    const lines = b64.match(/.{1,64}/g) || [b64];
    return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
  };
  return {
    publicKeyPem: toPem(spkiBuf, 'PUBLIC KEY'),
    privateKeyPem: toPem(pkcs8Buf, 'PRIVATE KEY'),
    privateKeyCryptoKey: kp.privateKey,
  };
}

function makeCtx(request: Request, env: any, params: Record<string, string> = {}) {
  return {
    request,
    env,
    params,
    waitUntil: (_p: Promise<any>) => {},
    passThroughOnException: () => {},
    data: {},
  } as any;
}

function makeJsonReq(url: string, method: string, body?: any, token?: string, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return new Request(url, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function seedCryptoVaultCodes(
  db: D1Database,
  sellerId: string,
  productId: string,
  prefix: string,
  count: number
) {
  for (let i = 1; i <= count; i++) {
    const codePlain = `${prefix}-CODE-${String(i).padStart(3, '0')}`;
    const codeEnc = await encryptCode(codePlain, TEST_CODE_KEY);
    await db
      .prepare(`
        INSERT INTO seller_codes (
          id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'IN_STOCK', datetime('now'), datetime('now'))
      `)
      .bind(`${prefix}_cid_${i}`, sellerId, productId, codeEnc, `${prefix}_h_${i}`)
      .run();
  }
}

async function main() {
  console.log('=== Suite #79: Seller Direct Crypto & Alipay Gateways (0091) ===');

  const harness = createProdSchemaD1Harness();
  const db = serializeBatchDb(harness.db);
  const guardKv = new MemoryKVNamespace();
  const origin = 'https://universal-mall-shop.pages.dev';
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    D1_GUARD_KV: guardKv,
    ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
  };

  const originalFetch = globalThis.fetch;
  let outboundFetches: Array<{ url: string; method: string; headers: Record<string, string>; body: string }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = String(init?.method || 'GET').toUpperCase();
    const headersMap: Record<string, string> = {};
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => {
        headersMap[k.toLowerCase()] = v;
      });
    }
    const bodyText = typeof init?.body === 'string' ? init.body : init?.body ? String(init.body) : '';
    outboundFetches.push({ url: urlStr, method, headers: headersMap, body: bodyText });

    if (urlStr.includes('nowpayments.io/v1/currencies')) {
      return new Response(JSON.stringify({ currencies: ['usdttrc20', 'btc'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (urlStr.includes('nowpayments.io/v1/invoice')) {
      const parsed = JSON.parse(bodyText || '{}');
      return new Response(
        JSON.stringify({
          id: `np_inv_${parsed.order_id || 'test'}`,
          invoice_url: `https://nowpayments.io/payment/?iid=np_${parsed.order_id}`,
          pay_address: 'TNowPaymentsTestAddr123',
          pay_amount: Number(parsed.price_amount || 4.75),
          pay_currency: parsed.pay_currency || 'usdttrc20',
          qr_code_url: `https://nowpayments.io/qr/np_${parsed.order_id}.png`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('oxapay.com/merchants/request')) {
      const parsed = JSON.parse(bodyText || '{}');
      return new Response(
        JSON.stringify({
          result: 100,
          trackId: `ox_track_${parsed.orderId || '1'}`,
          payLink: `https://pay.oxapay.com/test/${parsed.orderId}`,
          qrCode: `https://oxapay.com/qr/${parsed.orderId}.png`,
          address: 'TOxaPayTestAddr456',
          payAmount: Number(parsed.amount || 4.75),
          payCurrency: parsed.payCurrency || 'USDTTRC20',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('bpay.binanceapi.com/binancepay/openapi/v3/order')) {
      const parsed = JSON.parse(bodyText || '{}');
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          code: '000000',
          data: {
            prepayId: `bp_prepay_${parsed.merchantTradeNo || '1'}`,
            checkoutUrl: `https://pay.binance.com/en/checkout/${parsed.merchantTradeNo}`,
            qrcodeLink: `https://binance.com/qr/${parsed.merchantTradeNo}.png`,
            deeplink: `bnc://app.binance.com/pay/${parsed.merchantTradeNo}`,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('bpay.binanceapi.com/binancepay/openapi/v2/balance')) {
      return new Response(JSON.stringify({ status: 'SUCCESS', code: '000000', data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (urlStr.includes('api.stripe.com/v1/checkout/sessions')) {
      return new Response(
        JSON.stringify({
          id: `cs_test_alipay_${Date.now()}`,
          url: `https://checkout.stripe.com/c/pay/cs_test_alipay_${Date.now()}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('api.stripe.com/v1/balance')) {
      return new Response(JSON.stringify({ available: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (
      urlStr.includes('alipay.com/ams/api/v1/payments/pay') ||
      urlStr.includes('alipay.com/ams/sandbox/api/v1/payments/pay')
    ) {
      const parsed = JSON.parse(bodyText || '{}');
      return new Response(
        JSON.stringify({
          result: { resultStatus: 'S', resultCode: 'SUCCESS' },
          paymentId: `antom_pay_${parsed.paymentRequestId || '1'}`,
          normalUrl: `https://checkout.antom.com/pay/${parsed.paymentRequestId}`,
          qrCodeUrl: `https://checkout.antom.com/qr/${parsed.paymentRequestId}`,
          schemeUrl: `alipay://antom/${parsed.paymentRequestId}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (urlStr.includes('alipay.com/gateway.do') || urlStr.includes('alipaydev.com/gateway.do')) {
      return new Response(
        JSON.stringify({
          alipay_trade_precreate_response: {
            code: '10000',
            msg: 'Success',
            out_trade_no: 'mock_out_trade',
            qr_code: `https://qr.alipay.com/bax_test_${Date.now()}`,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected outbound fetch URL in Suite #79: ${urlStr}`);
  }) as typeof fetch;

  try {
    const pwHash = await hashPasswordPBKDF2('Suite79Pass#2026', 'suite79_salt');
    const masterHash = await computeSha256(TEST_MASTER_KEY);

    // Seed core schema data + 0091 tables verification
    await step('Verify Migration 0091 schema & seed users/sellers/products/vault codes', async () => {
      const tablesRes = await db
        .prepare(`
          SELECT name FROM sqlite_master
          WHERE type = 'table' AND name IN (
            'seller_crypto_config', 'seller_alipay_config',
            'seller_crypto_transactions', 'seller_alipay_transactions',
            'seller_crypto_payment_sessions', 'seller_alipay_payment_sessions'
          )
        `)
        .all<{ name: string }>();
      assert.equal((tablesRes.results || []).length, 6, 'All 6 Migration 0091 tables must exist');

      const migSql = fs.readFileSync(
        path.join(process.cwd(), 'functions', 'migrations', '0091_seller_crypto_and_alipay_gateways_v1.sql'),
        'utf8'
      );
      assert.ok(migSql.includes('0091_seller_crypto_and_alipay_gateways_v1'), '0091 migration SQL must register schema_migrations');
      assert.ok(migSql.includes('wcg_fx_rates_v1'), '0091 migration SQL must seed wcg_fx_rates_v1');

      await db
        .prepare(`
          INSERT OR REPLACE INTO system_settings (key, value, updated_at)
          VALUES ('wcg_marketplace_config_v1', ?, datetime('now'))
        `)
        .bind(
          JSON.stringify({
            platform_wallet_enabled: false,
            direct_sepay_global_enabled: true,
            direct_momo_global_enabled: true,
            direct_crypto_global_enabled: true,
            direct_alipay_global_enabled: true,
            crypto_estimated_fee_pct: 0.5,
            alipay_estimated_fee_pct: 1.5,
          })
        )
        .run();

      await db
        .prepare(`
          INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active, created_at)
          VALUES ('key_79_admin', 'Suite79 Admin', ?, 'synthetic_...', 'ADMIN_FULL', 1, datetime('now'))
        `)
        .bind(masterHash)
        .run();

      const membersSeed = [
        ['usr_79_admin', 'admin79@test.local', 'Admin 79', 'admin', 0, 'ADMIN_FULL'],
        ['usr_79_seller1', 'seller1_79@test.local', 'Seller One', 'customer', 0, ''],
        ['usr_79_dormant1', 'dormant1_79@test.local', 'Dormant One', 'customer', 0, ''],
        ['usr_79_dormant2', 'dormant2_79@test.local', 'Dormant Two', 'customer', 0, ''],
        ['usr_79_buyer', 'buyer79@test.local', 'Buyer 79', 'customer', 0, ''],
      ];
      for (const [id, email, name, role, bal, scopes] of membersSeed) {
        await db
          .prepare(`
            INSERT INTO members (
              id, email, full_name, password_hash, role, balance, email_verified, status,
              admin_scopes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 1, 'active', ?, datetime('now'), datetime('now'))
          `)
          .bind(id, email, name, pwHash, role, bal, scopes)
          .run();
      }

      // Active Seller 1
      await db
        .prepare(`
          INSERT INTO sellers (
            id, owner_member_id, name, slug, status, pending_balance_core, available_balance_core,
            withdrawn_balance_core, fraud_banned, is_vacation, created_at, updated_at
          ) VALUES ('seller_79_main', 'usr_79_seller1', 'Shop 79 Global', 'shop-79-global', 'ACTIVE', 0, 0, 0, 0, 0, datetime('now'), datetime('now'))
        `)
        .run();

      // Dormant Seller 1 (for Crypto DORMANT -> TRIAL test) and Dormant Seller 2 (for Alipay DORMANT -> TRIAL test)
      await db
        .prepare(`
          INSERT INTO sellers (
            id, owner_member_id, name, slug, status, trial_clock_started_at, expires_at,
            pending_balance_core, available_balance_core, created_at, updated_at
          ) VALUES
            ('seller_79_dormant1', 'usr_79_dormant1', 'Dormant Crypto Shop', 'dormant-crypto-79', 'DORMANT', NULL, NULL, 0, 0, datetime('now'), datetime('now')),
            ('seller_79_dormant2', 'usr_79_dormant2', 'Dormant Alipay Shop', 'dormant-alipay-79', 'DORMANT', NULL, NULL, 0, 0, datetime('now'), datetime('now'))
        `)
        .run();

      // Digital product (120,000 VND -> >= $4.70 USD & >= 33 CNY) + Affiliate product
      await db
        .prepare(`
          INSERT INTO seller_products (
            id, seller_id, game_slug, game_name, name, cover_url, description,
            price_core, product_type, delivery_type, fulfillment_mode, status,
            is_affiliate, origin_seller_id, origin_product_id, is_paused, created_at, updated_at
          ) VALUES
            ('prod_79_digital', 'seller_79_main', 'valorant', 'Valorant', 'VP 120K Pack Suite 79', 'https://universal-mall-shop.pages.dev/logo.webp', 'Instant vault key', 120000, 'digital', 'AUTO', 'AUTO_VAULT', 'APPROVED', 0, NULL, NULL, 0, datetime('now'), datetime('now')),
            ('prod_79_aff', 'seller_79_main', 'steam', 'Steam', 'Affiliate Pack Suite 79', 'https://universal-mall-shop.pages.dev/logo.webp', 'Affiliate pack', 120000, 'digital', 'AUTO', 'AUTO_VAULT', 'APPROVED', 1, 'seller_79_dormant1', 'prod_79_digital', 0, datetime('now'), datetime('now'))
        `)
        .run();

      // Platform voucher
      await db
        .prepare(`
          INSERT INTO vouchers (
            id, code, voucher_type, discount_type, discount_value, min_order_amount,
            usage_limit, usage_count, is_active, scope_type, created_at
          ) VALUES ('pv_79_1', 'SUITE79PLAT', 'PLATFORM', 'FIXED', 5000, 10000, 100, 0, 1, 'digital_only', datetime('now'))
        `)
        .run();

      await seedCryptoVaultCodes(db, 'seller_79_main', 'prod_79_digital', 'S79DIG', 16);
    });

    const adminToken = await createSignedToken('usr_79_admin', TEST_JWT_SECRET);
    const seller1Token = await createSignedToken('usr_79_seller1', TEST_JWT_SECRET);
    const dormant1Token = await createSignedToken('usr_79_dormant1', TEST_JWT_SECRET);
    const dormant2Token = await createSignedToken('usr_79_dormant2', TEST_JWT_SECRET);
    const buyerToken = await createSignedToken('usr_79_buyer', TEST_JWT_SECRET);

    const rsa512Binance = await generateRsa2048PemPair('SHA-512');
    const rsa256AntomSeller = await generateRsa2048PemPair('SHA-256');
    const rsa256AntomPlatform = await generateRsa2048PemPair('SHA-256');
    const rsa256AlipaySeller = await generateRsa2048PemPair('SHA-256');
    const rsa256AlipayPlatform = await generateRsa2048PemPair('SHA-256');

    await step('DORMANT -> TRIAL activation on first valid Crypto & Alipay config save', async () => {
      const rCrypto = await sellerCryptoIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto`,
            'PUT',
            {
              provider: 'NOWPAYMENTS',
              api_key: 'synthetic_dormant_np_api_key_0001',
              ipn_secret: 'synthetic_dormant_np_ipn_secret_0001',
              accepted_currencies: ['USDTTRC20', 'USDTBEP20'],
              min_order_usd: 2,
              is_active: true,
              environment: 'sandbox',
            },
            dormant1Token
          ),
          env
        )
      );
      assert.equal(rCrypto.status, 200);
      const dCrypto = await rCrypto.json<any>();
      assert.equal(dCrypto.success, true);

      const s1Row = await db
        .prepare('SELECT status, trial_clock_started_at, expires_at FROM sellers WHERE id = ?')
        .bind('seller_79_dormant1')
        .first<any>();
      assert.equal(s1Row?.status, 'TRIAL', 'Crypto config save must activate DORMANT -> TRIAL');
      assert.ok(s1Row?.trial_clock_started_at, 'trial_clock_started_at must be stamped');
      assert.ok(s1Row?.expires_at, 'expires_at must be stamped');

      // Ensure raw secrets are NEVER returned on GET /api/seller/crypto
      const rGet = await sellerCryptoIndexApi.onRequestGet(
        makeCtx(makeJsonReq(`${origin}/api/seller/crypto`, 'GET', undefined, dormant1Token), env)
      );
      assert.equal(rGet.status, 200);
      const gText = await rGet.text();
      assert.equal(gText.includes('synthetic_dormant_np_api_key_0001'), false);
      assert.equal(gText.includes('synthetic_dormant_np_ipn_secret_0001'), false);

      // Alipay config save activates Dormant Seller 2
      const rAlipay = await sellerAlipayIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'STRIPE_ALIPAY',
              private_key: 'synthetic_dormant_stripe_secret_0001',
              webhook_secret: 'synthetic_dormant_stripe_whsec_0001',
              settlement_currency: 'CNY',
              is_active: true,
              environment: 'sandbox',
            },
            dormant2Token
          ),
          env
        )
      );
      assert.equal(rAlipay.status, 200);
      const s2Row = await db
        .prepare('SELECT status, trial_clock_started_at FROM sellers WHERE id = ?')
        .bind('seller_79_dormant2')
        .first<any>();
      assert.equal(s2Row?.status, 'TRIAL', 'Alipay config save must activate DORMANT -> TRIAL');
    });

    await step('FX Rate Bounds reject out-of-range values with 400 FX_RATE_OUT_OF_BOUNDS & persist valid patch', async () => {
      await assert.rejects(
        () => saveFxRates(db, { vnd_per_usd: FX_RATE_BOUNDS.vnd_per_usd.min - 100 }),
        (err: any) => err instanceof SellerGatewayConfigError && err.httpStatus === 400 && err.code === 'FX_RATE_OUT_OF_BOUNDS'
      );

      const badRes = await handleAdminSellerCryptoRequest(
        makeCtx(
          makeJsonReq(
            `${origin}/api/admin/seller-crypto/policy`,
            'PUT',
            { vnd_per_cny: FX_RATE_BOUNDS.vnd_per_cny.max + 500 },
            adminToken
          ),
          env
        ),
        ['policy']
      );
      assert.equal(badRes.status, 400);
      const badJson = await badRes.json<any>();
      assert.equal(badJson.code, 'FX_RATE_OUT_OF_BOUNDS');

      const okRes = await handleAdminSellerCryptoRequest(
        makeCtx(
          makeJsonReq(
            `${origin}/api/admin/seller-crypto/policy`,
            'PUT',
            { vnd_per_usd: 25500, vnd_per_cny: 3550, fx_spread_pct: 0.5, direct_crypto_global_enabled: true },
            adminToken
          ),
          env
        ),
        ['policy']
      );
      assert.equal(okRes.status, 200);
      const okJson = await okRes.json<any>();
      assert.equal(okJson.policy?.fx_rates?.vnd_per_usd, 25500);
    });

    await step('Crypto NOWPAYMENTS E2E: store eligibility, 30m TTL, FX USD lock & session reuse, IPN canonical HMAC-SHA512 -> 0s code delivery, Zero Custody & replay', async () => {
      const npApiKey = 'synthetic_s1_np_api_key_0001';
      const npIpnSecret = 'synthetic_s1_np_ipn_secret_0001';
      const putRes = await sellerCryptoIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto`,
            'PUT',
            {
              provider: 'NOWPAYMENTS',
              api_key: npApiKey,
              ipn_secret: npIpnSecret,
              accepted_currencies: ['USDTTRC20', 'USDC'],
              min_order_usd: 2,
              underpaid_tolerance_pct: 0.25,
              is_active: true,
              environment: 'sandbox',
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(putRes.status, 200);

      // Test connection ping
      const pingRes = await sellerCryptoTestConnApi.onRequestPost(
        makeCtx(makeJsonReq(`${origin}/api/seller/crypto/test-connection`, 'POST', {}, seller1Token), env)
      );
      assert.equal(pingRes.status, 200);

      // Check storefront store & loadAllStoreProductsD1 propagation
      const storeRes = await storesSlugApi.onRequestGet(
        makeCtx(makeJsonReq(`${origin}/api/stores/shop-79-global`, 'GET'), env, { slug: 'shop-79-global' })
      );
      assert.equal(storeRes.status, 200);
      const storeJson = await storeRes.json<any>();
      assert.equal(storeJson.store?.crypto_available, true);
      assert.deepEqual(storeJson.store?.crypto_accepted_currencies, ['USDTTRC20', 'USDC']);

      const catalog = await loadAllStoreProductsD1(db);
      const catalogProd = catalog.find((p: any) => p.id === 'prod_79_digital');
      assert.equal(catalogProd?.seller_crypto_available, true, 'loadAllStoreProductsD1 must expose seller_crypto_available=true');

      // Create multi-order with DIRECT_CRYPTO (30m TTL)
      const orderRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            {
              items: [{ product_id: 'prod_79_digital', quantity: 1 }],
              payment_preference: 'CRYPTO',
            },
            buyerToken
          ),
          env
        )
      );
      assert.equal(orderRes.status, 200);
      const orderJson = await orderRes.json<any>();
      const parentId = orderJson.parent_order.id as string;
      const ttlMin = (Date.parse(orderJson.parent_order.expires_at) - Date.now()) / 60000;
      assert.ok(ttlMin >= 25 && ttlMin <= 35, `Expected ~30m TTL, got ${ttlMin.toFixed(2)}m`);

      // Gateway init + verify seller_crypto_payment_sessions DB persistence & 30m session reuse
      outboundFetches = [];
      const init1 = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi/${parentId}/gateway-init`,
            'POST',
            { gateway: 'CRYPTO', seller_id: 'seller_79_main', pay_currency: 'USDTTRC20', redirect_url: `${origin}/orders` },
            buyerToken
          ),
          env,
          { id: parentId }
        )
      );
      assert.equal(init1.status, 200);
      const init1Json = await init1.json<any>();
      assert.equal(init1Json.gateway, 'CRYPTO');
      assert.equal(init1Json.provider, 'NOWPAYMENTS');
      assert.ok(init1Json.amount_minor >= 470, 'FX USD cents must be locked');
      assert.equal(outboundFetches.length, 1);

      const sessRow = await db
        .prepare('SELECT amount_usd_cents, fx_rate_vnd_per_usd FROM seller_crypto_payment_sessions WHERE parent_order_id = ? LIMIT 1')
        .bind(parentId)
        .first<any>();
      assert.equal(Number(sessRow?.amount_usd_cents), init1Json.amount_minor, 'Gateway session must persist amount_usd_cents');
      assert.equal(Number(sessRow?.fx_rate_vnd_per_usd), 25500, 'Gateway session must persist fx_rate_vnd_per_usd');

      const init2 = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi/${parentId}/gateway-init`,
            'POST',
            { gateway: 'CRYPTO', seller_id: 'seller_79_main', pay_currency: 'USDTTRC20', redirect_url: `${origin}/orders` },
            buyerToken
          ),
          env,
          { id: parentId }
        )
      );
      assert.equal(init2.status, 200);
      const init2Json = await init2.json<any>();
      assert.equal(init2Json.reused, true);
      assert.equal(init2Json.order_ref, init1Json.order_ref);
      assert.equal(outboundFetches.length, 1, 'Reused session must NOT call provider again');

      // Send UNSORTED JSON IPN signed with canonicalSortJsonString + HMAC-SHA512
      const npPayloadUnsorted = {
        payment_id: 'np_tx_79_001',
        order_id: init1Json.order_ref,
        price_amount: Number((init1Json.amount_minor / 100).toFixed(2)),
        actually_paid: 4.8,
        pay_amount: 4.8,
        pay_currency: 'usdttrc20',
        payment_status: 'finished',
        payin_hash: '0xnp79hash001',
      };
      const npRaw = JSON.stringify(npPayloadUnsorted);
      const npSig = await hmacSha512Hex(canonicalSortJsonString(npPayloadUnsorted), npIpnSecret);

      const ipnRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', npRaw, undefined, {
            'x-nowpayments-sig': npSig,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(ipnRes.status, 200);
      const ipnJson = await ipnRes.json<any>();
      assert.equal(ipnJson.status, 'COMPLETED');

      const orderAfter = await multiIdApi.onRequestGet(
        makeCtx(makeJsonReq(`${origin}/api/seller-orders/multi/${parentId}`, 'GET', undefined, buyerToken), env, { id: parentId })
      );
      assert.equal(orderAfter.status, 200);
      const orderAfterJson = await orderAfter.json<any>();
      const childOrder = orderAfterJson.child_orders?.[0];
      assert.equal(childOrder?.status, 'PAID');
      assert.ok(String(childOrder?.delivered_code || '').startsWith('S79DIG-CODE-'));

      // Zero Custody assertion
      const sellerRow = await db
        .prepare('SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = ?')
        .bind('seller_79_main')
        .first<any>();
      assert.equal(Number(sellerRow?.pending_balance_core || 0), 0);
      assert.equal(Number(sellerRow?.available_balance_core || 0), 0);
      const buyerRow = await db.prepare('SELECT balance FROM members WHERE id = ?').bind('usr_79_buyer').first<any>();
      assert.equal(Number(buyerRow?.balance || 0), 0);

      // Idempotent Replay assertion
      const replayRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', npRaw, undefined, {
            'x-nowpayments-sig': npSig,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(replayRes.status, 200);
      const replayJson = await replayRes.json<any>();
      assert.equal(replayJson.status, 'DUPLICATE_IDEMPOTENT');

      const soldCountRow = await db
        .prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_79_digital' AND status = 'SOLD'")
        .first<{ cnt: number }>();
      assert.equal(Number(soldCountRow?.cnt || 0), 1, 'Replay must NOT consume a second vault code');
    });

    await step('Crypto OXAPAY E2E: raw-body HMAC-SHA512 -> 0s code delivery & Zero Custody', async () => {
      const oxaKey = 'synthetic_s1_oxapay_merchant_key_0001';
      const putRes = await sellerCryptoIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto`,
            'PUT',
            {
              provider: 'OXAPAY',
              api_key: oxaKey,
              accepted_currencies: ['USDTTRC20'],
              min_order_usd: 2,
              is_active: true,
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(putRes.status, 200);

      const orderRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'CRYPTO' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(orderRes.status, 200);
      const parentId = (await orderRes.json<any>()).parent_order.id;

      const initRes = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi/${parentId}/gateway-init`,
            'POST',
            { gateway: 'CRYPTO', seller_id: 'seller_79_main', pay_currency: 'USDTTRC20' },
            buyerToken
          ),
          env,
          { id: parentId }
        )
      );
      assert.equal(initRes.status, 200);
      const initJson = await initRes.json<any>();
      assert.equal(initJson.provider, 'OXAPAY');

      const oxaPayload = {
        status: 'Paid',
        orderId: initJson.order_ref,
        trackId: 'oxa_tx_79_001',
        amount: Number((initJson.amount_minor / 100).toFixed(2)),
        currency: 'USD',
        payCurrency: 'USDTTRC20',
        payAmount: 4.75,
        receivedAmount: 4.75,
        txID: '0xoxa79hash001',
      };
      const oxaRaw = JSON.stringify(oxaPayload);
      const oxaHmac = await hmacSha512Hex(oxaRaw, oxaKey);

      const ipnRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', oxaRaw, undefined, { hmac: oxaHmac }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(ipnRes.status, 200);
      assert.equal(await ipnRes.text(), 'ok');
      assert.equal(ipnRes.headers.get('X-Crypto-Status'), 'COMPLETED');
    });

    await step('Crypto BINANCE_PAY E2E: invalid SPKI rejection -> 400, valid RSA-2048 RSA-SHA512 IPN -> 0s code delivery', async () => {
      const badKeyPut = await sellerCryptoIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto`,
            'PUT',
            {
              provider: 'BINANCE_PAY',
              api_key: 'bp_cert_sn_79_001',
              ipn_secret: 'synthetic_bp_secret_79_001',
              public_key: 'NOT_A_VALID_SPKI_KEY',
              is_active: true,
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(badKeyPut.status, 400);
      assert.equal((await badKeyPut.json<any>()).code, 'INVALID_KEY_FORMAT_REQUIRE_SPKI');

      const goodPut = await sellerCryptoIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto`,
            'PUT',
            {
              provider: 'BINANCE_PAY',
              api_key: 'bp_cert_sn_79_001',
              ipn_secret: 'synthetic_bp_secret_79_001',
              public_key: rsa512Binance.publicKeyPem,
              accepted_currencies: ['USDT'],
              min_order_usd: 2,
              is_active: true,
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(goodPut.status, 200);

      const bpPing = await sellerCryptoTestConnApi.onRequestPost(
        makeCtx(makeJsonReq(`${origin}/api/seller/crypto/test-connection`, 'POST', {}, seller1Token), env)
      );
      assert.equal(bpPing.status, 200);

      const orderRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'CRYPTO' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(orderRes.status, 200);
      const parentId = (await orderRes.json<any>()).parent_order.id;

      const initRes = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi/${parentId}/gateway-init`,
            'POST',
            { gateway: 'CRYPTO', seller_id: 'seller_79_main', pay_currency: 'USDT' },
            buyerToken
          ),
          env,
          { id: parentId }
        )
      );
      assert.equal(initRes.status, 200);
      const initJson = await initRes.json<any>();
      assert.equal(initJson.provider, 'BINANCE_PAY');

      const bpPayload = {
        bizType: 'PAY',
        bizIdStr: 'bp_tx_79_001',
        bizStatus: 'PAY_SUCCESS',
        data: JSON.stringify({
          merchantTradeNo: String(initJson.order_ref).replace(/[^A-Za-z0-9]/g, '').slice(0, 32),
          orderAmount: (initJson.amount_minor / 100).toFixed(2),
          currency: 'USDT',
          transactionId: 'bp_chain_tx_001',
        }),
      };
      const bpRaw = JSON.stringify(bpPayload);
      const bpTs = String(Date.now());
      const bpNonce = 'nonceSuite79AbCdEf123456789012';
      const bpSignTarget = `${bpTs}\n${bpNonce}\n${bpRaw}\n`;
      const bpSigBuf = await crypto.subtle.sign(
        'RSASSA-PKCS1-v1_5',
        rsa512Binance.privateKeyCryptoKey,
        new TextEncoder().encode(bpSignTarget)
      );
      const bpSigB64 = Buffer.from(bpSigBuf).toString('base64');

      const verifiedDirect = await verifyBinancePayRsaSha512({
        timestamp: bpTs,
        nonce: bpNonce,
        rawBody: bpRaw,
        signatureBase64: bpSigB64,
        publicKeyPem: rsa512Binance.publicKeyPem,
      });
      assert.equal(verifiedDirect, true);

      const ipnRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', bpRaw, undefined, {
            'BinancePay-Signature': bpSigB64,
            'BinancePay-Timestamp': bpTs,
            'BinancePay-Nonce': bpNonce,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(ipnRes.status, 200);
      assert.equal((await ipnRes.json<any>()).status, 'COMPLETED');
    });

    await step('Crypto UNDERPAID, EXPIRED_PAYMENT, manual resolution (DELIVER_ORDER & MARK_REFUNDED), 10x invalid sig -> 429, missing MARKETPLACE_CODE_KEY -> 500, Voucher & Affiliate blocks', async () => {
      // Switch back to NOWPAYMENTS for clear status tests
      const npKey = 'synthetic_s1_np_api_key_0002';
      const npIpn = 'synthetic_s1_np_ipn_secret_0002';
      await sellerCryptoIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto`,
            'PUT',
            {
              provider: 'NOWPAYMENTS',
              api_key: npKey,
              ipn_secret: npIpn,
              accepted_currencies: ['USDTTRC20'],
              min_order_usd: 2,
              underpaid_tolerance_pct: 0,
              is_active: true,
            },
            seller1Token
          ),
          env
        )
      );

      // 1) Platform voucher rejected while wallet disabled -> 400 PLATFORM_VOUCHER_REQUIRES_WALLET
      const pvDisabledRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'CRYPTO', platform_voucher_code: 'SUITE79PLAT' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(pvDisabledRes.status, 400);
      assert.equal((await pvDisabledRes.json<any>()).code, 'PLATFORM_VOUCHER_REQUIRES_WALLET');

      // 2) Affiliate direct settlement defaults to enabled when platform_wallet_enabled = false;
      //    when affiliate_direct_settlement_enabled = false explicitly, checkout fails closed with 403 AFFILIATE_REQUIRES_PLATFORM_WALLET
      assert.equal(await isAffiliateDirectSettlementEnabled(db), true);
      const affOpDefault = await assertAffiliateOperational(db, {});
      assert.equal(affOpDefault.allowed, true);
      const affDefaultRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_aff', quantity: 1 }], payment_preference: 'CRYPTO' },
            buyerToken
          ),
          env
        )
      );
      assert.notEqual(affDefaultRes.status, 403);
      assert.notEqual((await affDefaultRes.json<any>()).code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');

      await db
        .prepare("UPDATE system_settings SET value = ? WHERE key = 'wcg_marketplace_config_v1'")
        .bind(
          JSON.stringify({
            platform_wallet_enabled: false,
            affiliate_direct_settlement_enabled: false,
            direct_sepay_global_enabled: true,
            direct_momo_global_enabled: true,
            direct_crypto_global_enabled: true,
            direct_alipay_global_enabled: true,
            crypto_estimated_fee_pct: 0.5,
            alipay_estimated_fee_pct: 1.5,
          })
        )
        .run();
      const affRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_aff', quantity: 1 }], payment_preference: 'CRYPTO' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(affRes.status, 403);
      const affResJson = await affRes.json<any>();
      assert.equal(affResJson.code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');
      assert.equal(affResJson.error_code, 'PLATFORM_WALLET_DISABLED');

      // Also verify CRYPTO_PLATFORM_VOUCHER_NOT_ALLOWED if wallet enabled temporarily
      await db
        .prepare("UPDATE system_settings SET value = ? WHERE key = 'wcg_marketplace_config_v1'")
        .bind(
          JSON.stringify({
            platform_wallet_enabled: true,
            direct_crypto_global_enabled: true,
            direct_alipay_global_enabled: true,
          })
        )
        .run();
      const pvCryptoRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'CRYPTO', platform_voucher_code: 'SUITE79PLAT' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(pvCryptoRes.status, 400);
      assert.equal((await pvCryptoRes.json<any>()).code, 'CRYPTO_PLATFORM_VOUCHER_NOT_ALLOWED');
      // Restore platform_wallet_enabled = false
      await db
        .prepare("UPDATE system_settings SET value = ? WHERE key = 'wcg_marketplace_config_v1'")
        .bind(
          JSON.stringify({
            platform_wallet_enabled: false,
            direct_sepay_global_enabled: true,
            direct_momo_global_enabled: true,
            direct_crypto_global_enabled: true,
            direct_alipay_global_enabled: true,
            crypto_estimated_fee_pct: 0.5,
            alipay_estimated_fee_pct: 1.5,
          })
        )
        .run();

      // 3) Underpaid -> UNDERPAID -> Manual DELIVER_ORDER resolution
      const oUnder = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi`,
              'POST',
              { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'CRYPTO' },
              buyerToken
            ),
            env
          )
        )
      ).json<any>();
      const uParentId = oUnder.parent_order.id;
      const uInit = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi/${uParentId}/gateway-init`,
              'POST',
              { gateway: 'CRYPTO', seller_id: 'seller_79_main' },
              buyerToken
            ),
            env,
            { id: uParentId }
          )
        )
      ).json<any>();

      const underPayload = {
        payment_id: 'np_under_79_1',
        order_id: uInit.order_ref,
        price_amount: 4.75,
        pay_amount: 4.75,
        actually_paid: 1.0,
        paid_usd_cents: 100,
        pay_currency: 'usdttrc20',
        payment_status: 'partially_paid',
      };
      const underRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', JSON.stringify(underPayload), undefined, {
            'x-nowpayments-sig': await hmacSha512Hex(canonicalSortJsonString(underPayload), npIpn),
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(underRes.status, 200);
      assert.equal((await underRes.json<any>()).status, 'UNDERPAID');

      const childBefore = await db
        .prepare('SELECT id, status, delivered_code FROM seller_orders WHERE parent_order_id = ? LIMIT 1')
        .bind(uParentId)
        .first<any>();
      assert.equal(childBefore?.status, 'PENDING_PAYMENT', 'UNDERPAID must NOT deliver code');
      assert.equal(childBefore?.delivered_code, null);

      const txUnder = await db
        .prepare("SELECT id FROM seller_crypto_transactions WHERE gateway_trans_id = 'np_under_79_1' LIMIT 1")
        .first<{ id: string }>();
      assert.ok(txUnder?.id);

      const resolveDeliverRes = await sellerCryptoTxApi.handleResolveSellerCryptoTx(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto/transactions/${txUnder.id}/resolve`,
            'POST',
            { action: 'DELIVER_ORDER', order_id: childBefore.id },
            seller1Token
          ),
          env
        ),
        txUnder.id
      );
      assert.equal(resolveDeliverRes.status, 200);
      assert.equal((await resolveDeliverRes.json<any>()).status, 'RESOLVED_DELIVERED');
      const childDelivered = await db
        .prepare('SELECT status, delivered_code FROM seller_orders WHERE id = ?')
        .bind(childBefore.id)
        .first<any>();
      assert.equal(childDelivered?.status, 'PAID');
      assert.ok(childDelivered?.delivered_code);

      // 4) Expired -> EXPIRED_PAYMENT -> MARK_REFUNDED
      const oExp = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi`,
              'POST',
              { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'CRYPTO' },
              buyerToken
            ),
            env
          )
        )
      ).json<any>();
      const expInit = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi/${oExp.parent_order.id}/gateway-init`,
              'POST',
              { gateway: 'CRYPTO', seller_id: 'seller_79_main' },
              buyerToken
            ),
            env,
            { id: oExp.parent_order.id }
          )
        )
      ).json<any>();

      const expPayload = {
        payment_id: 'np_exp_79_1',
        order_id: expInit.order_ref,
        price_amount: 4.75,
        paid_usd_cents: 475,
        pay_currency: 'usdttrc20',
        payment_status: 'expired',
      };
      const expRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', JSON.stringify(expPayload), undefined, {
            'x-nowpayments-sig': await hmacSha512Hex(canonicalSortJsonString(expPayload), npIpn),
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(expRes.status, 200);
      assert.equal((await expRes.json<any>()).status, 'EXPIRED_PAYMENT');

      const txExp = await db
        .prepare("SELECT id FROM seller_crypto_transactions WHERE gateway_trans_id = 'np_exp_79_1' LIMIT 1")
        .first<{ id: string }>();
      const resRefund = await sellerCryptoTxApi.handleResolveSellerCryptoTx(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/crypto/transactions/${txExp!.id}/resolve`,
            'POST',
            { action: 'MARK_REFUNDED', note: 'Refunded on chain' },
            seller1Token
          ),
          env
        ),
        txExp!.id
      );
      assert.equal(resRefund.status, 200);
      assert.equal((await resRefund.json<any>()).status, 'RESOLVED_REFUNDED');

      // 5) Missing MARKETPLACE_CODE_KEY -> Fail-Closed 500
      const envNoKey = { ...env, MARKETPLACE_CODE_KEY: '' };
      const failClosedRes = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', JSON.stringify(expPayload), undefined, {
            'x-nowpayments-sig': '0'.repeat(128),
          }),
          envNoKey,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(failClosedRes.status, 500, 'Missing MARKETPLACE_CODE_KEY must fail-closed with 500');

      // 6) 10 invalid webhook signatures -> 429 Retry-After
      for (let attempt = 1; attempt <= 10; attempt++) {
        const badSigRes = await sellerCryptoWebhookApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', JSON.stringify({ payment_id: `bad_${attempt}` }), undefined, {
              'x-nowpayments-sig': 'deadbeef'.repeat(16),
            }),
            env,
            { sellerId: 'seller_79_main' }
          )
        );
        if (attempt < 10) {
          assert.equal(badSigRes.status, 401);
        } else {
          assert.equal(badSigRes.status, 429, '10th invalid auth must trigger 429');
          assert.ok(Number(badSigRes.headers.get('Retry-After') || 0) > 0, '429 must include Retry-After header');
        }
      }
      // Reset rate-limit counter so downstream tests stay clean
      await db
        .prepare("UPDATE seller_crypto_config SET unauth_fail_count_1h = 0, unauth_fail_window_started_at = NULL WHERE seller_id = 'seller_79_main'")
        .run();
    });

    await step('Alipay 3 Modes E2E (ALIPAY_CN RSA2 text/plain success, ANTOM RSA2 JSON, STRIPE_ALIPAY >300s replay + AMOUNT_MISMATCH + SSRF allowlist)', async () => {
      // SSRF allowlist rejection checks
      assert.throws(
        () => assertOfficialCryptoUrl('https://evil.attacker.example/hook'),
        (e: any) => e instanceof SellerGatewayConfigError && e.code === 'SSRF_HOST_NOT_ALLOWED'
      );
      assert.throws(
        () => assertOfficialAlipayUrl('http://127.0.0.1:8080/pay'),
        (e: any) =>
          e instanceof SellerGatewayConfigError &&
          (e.code === 'SSRF_HOST_NOT_ALLOWED' || e.code === 'SSRF_BLOCKED_URL')
      );
      assert.throws(
        () => assertOfficialAlipayUrl('https://169.254.169.254/latest/meta-data'),
        (e: any) => e instanceof SellerGatewayConfigError && e.code === 'SSRF_HOST_NOT_ALLOWED'
      );

      // Invalid PKCS#8 private key check
      const badPkPut = await sellerAlipayIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'ALIPAY_CN',
              app_id: '2026000000000001',
              private_key: 'INVALID_NOT_PKCS8',
              public_key: rsa256AlipayPlatform.publicKeyPem,
              is_active: true,
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(badPkPut.status, 400);
      assert.equal((await badPkPut.json<any>()).code, 'INVALID_KEY_FORMAT_REQUIRE_PKCS8');

      // Mode 1: ALIPAY_CN (form-urlencoded RSA2 -> HTTP 200 text/plain 'success')
      const putCn = await sellerAlipayIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'ALIPAY_CN',
              app_id: '2026000000000001',
              private_key: rsa256AlipaySeller.privateKeyPem,
              public_key: rsa256AlipayPlatform.publicKeyPem,
              settlement_currency: 'CNY',
              is_active: true,
              environment: 'sandbox',
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(putCn.status, 200);

      const cnOrder = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi`,
              'POST',
              { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'ALIPAY' },
              buyerToken
            ),
            env
          )
        )
      ).json<any>();
      const cnInit = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi/${cnOrder.parent_order.id}/gateway-init`,
              'POST',
              { gateway: 'ALIPAY', seller_id: 'seller_79_main' },
              buyerToken
            ),
            env,
            { id: cnOrder.parent_order.id }
          )
        )
      ).json<any>();
      assert.equal(cnInit.provider_mode, 'ALIPAY_CN');

      const cnParams: Record<string, string> = {
        app_id: '2026000000000001',
        out_trade_no: cnInit.order_ref,
        trade_no: '2026121222001000001',
        trade_status: 'TRADE_SUCCESS',
        total_amount: (cnInit.amount_minor / 100).toFixed(2),
        sign_type: 'RSA2',
      };
      const cnSignBase = buildAlipayCnSignContent(cnParams, { excludeSignType: true });
      cnParams.sign = await signRsaSha256Base64(cnSignBase, rsa256AlipayPlatform.privateKeyPem);
      const cnFormBody = new URLSearchParams(cnParams).toString();

      const cnWebhookRes = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          new Request(`${origin}/api/webhooks/alipay/seller/seller_79_main`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: cnFormBody,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(cnWebhookRes.status, 200);
      assert.ok((cnWebhookRes.headers.get('Content-Type') || '').includes('text/plain'));
      assert.equal(await cnWebhookRes.text(), 'success', 'ALIPAY_CN webhook must return exact plain text "success"');

      const cnAfter = await (
        await multiIdApi.onRequestGet(
          makeCtx(makeJsonReq(`${origin}/api/seller-orders/multi/${cnOrder.parent_order.id}`, 'GET', undefined, buyerToken), env, {
            id: cnOrder.parent_order.id,
          })
        )
      ).json<any>();
      assert.equal(cnAfter.child_orders?.[0]?.status, 'PAID');

      // Mode 2: ANTOM (RSA2 JSON -> Antom SUCCESS JSON)
      const putAntom = await sellerAlipayIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'ANTOM',
              app_id: 'SANDBOX_CLIENT_79',
              private_key: rsa256AntomSeller.privateKeyPem,
              public_key: rsa256AntomPlatform.publicKeyPem,
              settlement_currency: 'CNY',
              is_active: true,
              environment: 'sandbox',
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(putAntom.status, 200);

      const antOrder = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi`,
              'POST',
              { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'ALIPAY' },
              buyerToken
            ),
            env
          )
        )
      ).json<any>();
      const antInit = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi/${antOrder.parent_order.id}/gateway-init`,
              'POST',
              { gateway: 'ALIPAY', seller_id: 'seller_79_main' },
              buyerToken
            ),
            env,
            { id: antOrder.parent_order.id }
          )
        )
      ).json<any>();
      assert.equal(antInit.provider_mode, 'ANTOM');

      const antReqPath = '/api/webhooks/alipay/seller/seller_79_main';
      const antReqTime = new Date().toISOString();
      const antBody = JSON.stringify({
        notifyType: 'PAYMENT_RESULT',
        result: { resultStatus: 'S', resultCode: 'SUCCESS' },
        paymentRequestId: antInit.order_ref,
        paymentId: 'antom_tx_79_001',
        paymentAmount: { currency: 'CNY', value: String(antInit.amount_minor) },
      });
      const antSignBase = `POST ${antReqPath}\nSANDBOX_CLIENT_79.${antReqTime}.${antBody}`;
      const antSig = await signRsaSha256Base64(antSignBase, rsa256AntomPlatform.privateKeyPem);

      const antWebhookRes = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}${antReqPath}`, 'POST', antBody, undefined, {
            'client-id': 'SANDBOX_CLIENT_79',
            'request-time': antReqTime,
            signature: `algorithm=RSA256,keyVersion=1,signature=${encodeURIComponent(antSig)}`,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(antWebhookRes.status, 200);
      const antResJson = await antWebhookRes.json<any>();
      assert.equal(antResJson.result?.resultCode, 'SUCCESS');
      assert.equal(antResJson.result?.resultStatus, 'S');

      // Mode 3: STRIPE_ALIPAY (>300s replay rejected 401, AMOUNT_MISMATCH rejected, valid Stripe webhook -> { received: true })
      const stripeSecret = 'synthetic_s1_stripe_secret_key_0001';
      const stripeWhSecret = 'synthetic_s1_stripe_whsec_key_0001';
      const putStripe = await sellerAlipayIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'STRIPE_ALIPAY',
              private_key: stripeSecret,
              webhook_secret: stripeWhSecret,
              settlement_currency: 'CNY',
              is_active: true,
              environment: 'sandbox',
            },
            seller1Token
          ),
          env
        )
      );
      assert.equal(putStripe.status, 200);

      const stripePing = await sellerAlipayTestConnApi.onRequestPost(
        makeCtx(makeJsonReq(`${origin}/api/seller/alipay/test-connection`, 'POST', {}, seller1Token), env)
      );
      assert.equal(stripePing.status, 200);

      const stOrder = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi`,
              'POST',
              { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'ALIPAY' },
              buyerToken
            ),
            env
          )
        )
      ).json<any>();
      const stInit = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(
              `${origin}/api/seller-orders/multi/${stOrder.parent_order.id}/gateway-init`,
              'POST',
              { gateway: 'ALIPAY', seller_id: 'seller_79_main' },
              buyerToken
            ),
            env,
            { id: stOrder.parent_order.id }
          )
        )
      ).json<any>();

      // Stale timestamp (>300s) rejected 401
      const staleTs = Math.floor(Date.now() / 1000) - 360;
      const stPaidBody = JSON.stringify({
        id: 'evt_stripe_79_001',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_79_001',
            payment_intent: 'pi_79_001',
            payment_status: 'paid',
            client_reference_id: stInit.order_ref,
            currency: 'cny',
            amount_total: stInit.amount_minor,
          },
        },
      });
      const staleSig = await hmacSha256Hex(`${staleTs}.${stPaidBody}`, stripeWhSecret);
      const staleRes = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/alipay/seller/seller_79_main`, 'POST', stPaidBody, undefined, {
            'stripe-signature': `t=${staleTs},v1=${staleSig}`,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(staleRes.status, 401);

      // AMOUNT_MISMATCH rejected (no code delivery)
      const nowTs = Math.floor(Date.now() / 1000);
      const mismatchBody = JSON.stringify({
        id: 'evt_stripe_79_mismatch',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_79_mismatch',
            payment_intent: 'pi_79_mismatch',
            payment_status: 'paid',
            client_reference_id: stInit.order_ref,
            currency: 'cny',
            amount_total: 10,
          },
        },
      });
      const mismatchSig = await hmacSha256Hex(`${nowTs}.${mismatchBody}`, stripeWhSecret);
      const mismatchRes = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/alipay/seller/seller_79_main`, 'POST', mismatchBody, undefined, {
            'stripe-signature': `t=${nowTs},v1=${mismatchSig}`,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(mismatchRes.status, 200);
      const mismatchJson = await mismatchRes.json<any>();
      assert.equal(mismatchJson.status, 'AMOUNT_MISMATCH');

      // Manual Alipay exception resolve (MARK_REFUNDED)
      const txMismatch = await db
        .prepare("SELECT id FROM seller_alipay_transactions WHERE gateway_trans_id = 'pi_79_mismatch' LIMIT 1")
        .first<{ id: string }>();
      assert.ok(txMismatch?.id);
      const resolveAlipayRes = await sellerAlipayTxApi.handleResolveSellerAlipayTx(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay/transactions/${txMismatch.id}/resolve`,
            'POST',
            { action: 'MARK_REFUNDED', note: 'Refunded via Stripe' },
            seller1Token
          ),
          env
        ),
        txMismatch.id
      );
      assert.equal(resolveAlipayRes.status, 200);
      assert.equal((await resolveAlipayRes.json<any>()).status, 'RESOLVED_REFUNDED');

      // Valid fresh Stripe webhook -> { received: true } & code delivered
      const validSig = await hmacSha256Hex(`${nowTs}.${stPaidBody}`, stripeWhSecret);
      const stValidRes = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/alipay/seller/seller_79_main`, 'POST', stPaidBody, undefined, {
            'stripe-signature': `t=${nowTs},v1=${validSig}`,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(stValidRes.status, 200);
      const stValidJson = await stValidRes.json<any>();
      assert.equal(stValidJson.received, true);

      const stAfter = await (
        await multiIdApi.onRequestGet(
          makeCtx(makeJsonReq(`${origin}/api/seller-orders/multi/${stOrder.parent_order.id}`, 'GET', undefined, buyerToken), env, {
            id: stOrder.parent_order.id,
          })
        )
      ).json<any>();
      assert.equal(stAfter.child_orders?.[0]?.status, 'PAID');
    });

    await step('D1 Billing Guard Kill Switch: spoofed POST -> 503 with 0 D1 prepares; signed Crypto/Alipay webhooks bypass guard', async () => {
      await guardKv.put(
        D1_GUARD_STATE_KEY,
        JSON.stringify({
          active: true,
          mode: 'FORCE_ON',
          reason: 'TEST_BILLING_GUARD',
          rows_read: 999,
          rows_written: 0,
          warn_rows_read: 5000000000,
          trip_rows_read: 20000000000,
          billing_period_start: '2026-12-01',
          checked_at: new Date().toISOString(),
        })
      );
      invalidateKillSwitchIsolateCache();

      const prepareCounter = { count: 0 };
      const countedDb = serializeBatchDb(harness.db, prepareCounter);
      const guardedEnv = { ...env, DB: countedDb };

      // Spoofed Crypto POST without signature -> 503 with 0 D1 prepares
      const spoofCryptoRes = await workerEntry.fetch(
        new Request(`${origin}/api/webhooks/crypto/seller/seller_79_main`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ payment_id: 'spoof' }),
        }),
        guardedEnv,
        { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as any
      );
      assert.equal(spoofCryptoRes.status, 503);
      assert.equal(prepareCounter.count, 0, 'Spoofed Crypto webhook must return 503 with 0 D1 prepares');

      // Spoofed Alipay JSON POST without signature -> 503 with 0 D1 prepares
      const spoofAlipayRes = await workerEntry.fetch(
        new Request(`${origin}/api/webhooks/alipay/seller/seller_79_main`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'spoof' }),
        }),
        guardedEnv,
        { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as any
      );
      assert.equal(spoofAlipayRes.status, 503);
      assert.equal(prepareCounter.count, 0, 'Spoofed Alipay webhook must return 503 with 0 D1 prepares');

      // Signed Crypto header bypasses kill switch & reaches route handler (!= 503)
      const signedCryptoProbe = await workerEntry.fetch(
        new Request(`${origin}/api/webhooks/crypto/seller/seller_79_main`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-nowpayments-sig': 'probe_sig_header' },
          body: JSON.stringify({ payment_id: 'signed_probe' }),
        }),
        guardedEnv,
        { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as any
      );
      assert.notEqual(signedCryptoProbe.status, 503, 'Signed Crypto webhook must bypass D1 kill switch');

      // Signed Alipay Stripe header bypasses kill switch & reaches route handler (!= 503)
      const signedAlipayProbe = await workerEntry.fetch(
        new Request(`${origin}/api/webhooks/alipay/seller/seller_79_main`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'stripe-signature': 't=123,v1=probe' },
          body: JSON.stringify({ id: 'evt_probe' }),
        }),
        guardedEnv,
        { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as any
      );
      assert.notEqual(signedAlipayProbe.status, 503, 'Signed Alipay webhook must bypass D1 kill switch');

      // Health GET probe on webhook paths
      const hc = await sellerCryptoWebhookApi.onRequestGet(
        makeCtx(makeJsonReq(`${origin}/api/webhooks/crypto/seller/test_check`, 'GET'), env, { sellerId: 'test_check' })
      );
      assert.equal(hc.status, 200);
      assert.equal((await hc.json<any>()).status, 'ready');
      const ha = await sellerAlipayWebhookApi.onRequestGet(
        makeCtx(makeJsonReq(`${origin}/api/webhooks/alipay/seller/test_check`, 'GET'), env, { sellerId: 'test_check' })
      );
      assert.equal(ha.status, 200);
      assert.equal((await ha.json<any>()).status, 'ready');

      invalidateKillSwitchIsolateCache();
      await guardKv.delete(D1_GUARD_STATE_KEY);
    });

    await step('RBAC, Admin lock/unlock & shared direct-gateway seams (`d1_service`, `order_status_service`, `user_ai_api_service`)', async () => {
      // user_ai_api_service blocks wcg_ai_usr_* on Crypto/Alipay config & test-connection
      for (const [m, p] of [
        ['PUT', '/api/seller/crypto'],
        ['PUT', '/api/seller/alipay'],
        ['POST', '/api/seller/crypto/test-connection'],
        ['POST', '/api/seller/alipay/test-connection'],
      ]) {
        const pol = resolveUserAiEndpointPolicy(p, m);
        assert.equal(pol.kind, 'FORBIDDEN', `User AI key must be blocked on ${m} ${p}`);
      }

      // Admin lock on Crypto -> webhook 403 GATEWAY_ADMIN_LOCKED + store crypto_available = false
      const lockRes = await handleAdminSellerCryptoRequest(
        makeCtx(makeJsonReq(`${origin}/api/admin/seller-crypto/seller_79_main/lock`, 'POST', { locked: true, reason: 'Audit lock' }, adminToken), env),
        ['seller_79_main', 'lock']
      );
      assert.equal(lockRes.status, 200);

      const lockedCryptoPayload = { payment_id: 'x' };
      const lockedCryptoBody = JSON.stringify(lockedCryptoPayload);
      // SEC-05: Unauthenticated / invalid signature must return 401 even when gateway is admin-locked (no pre-auth state oracle)
      const lockedBadSigWebhook = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', lockedCryptoBody, undefined, {
            'x-nowpayments-sig': 'sig',
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(lockedBadSigWebhook.status, 401, 'Locked Crypto gateway must reject unsigned webhook with 401');
      const lockedBadSigBody = await lockedBadSigWebhook.text();
      assert.equal(lockedBadSigBody.includes('Audit lock'), false, 'Locked webhook must never leak admin_lock_reason');

      const lockedValidSig = await hmacSha512Hex(
        canonicalSortJsonString(lockedCryptoPayload),
        'synthetic_s1_np_ipn_secret_0002'
      );
      const lockedWebhook = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${origin}/api/webhooks/crypto/seller/seller_79_main`, 'POST', lockedCryptoBody, undefined, {
            'x-nowpayments-sig': lockedValidSig,
          }),
          env,
          { sellerId: 'seller_79_main' }
        )
      );
      assert.equal(lockedWebhook.status, 403);
      const lockedWebhookJson = await lockedWebhook.json<any>();
      assert.equal(lockedWebhookJson.code, 'GATEWAY_ADMIN_LOCKED');
      assert.equal(String(lockedWebhookJson.error || '').includes('Audit lock'), false, 'Must not expose internal admin_lock_reason');

      const lockedAlipay = await handleAdminSellerAlipayRequest(
        makeCtx(makeJsonReq(`${origin}/api/admin/seller-alipay/seller_79_main/lock`, 'POST', { locked: true, reason: 'Audit lock' }, adminToken), env),
        ['seller_79_main', 'lock']
      );
      assert.equal(lockedAlipay.status, 200);

      // order_status_service mapping
      assert.equal(resolveSpecificSellerPaymentMethod({ payment_channel: 'DIRECT_CRYPTO' }), 'crypto_direct');
      assert.equal(resolveSpecificSellerPaymentMethod({ payment_channel: 'DIRECT_ALIPAY' }), 'alipay_direct');
      assert.equal(resolvePaymentMethodGroup({ paymentChannel: 'DIRECT_CRYPTO' }), 'VIETQR');
      assert.equal(resolvePaymentMethodGroup({ paymentChannel: 'DIRECT_ALIPAY' }), 'VIETQR');

      // checkAndExpireSellerOrdersD1 protects pending_manual_code = 1 DIRECT_CRYPTO & DIRECT_ALIPAY orders
      const pastIso = new Date(Date.now() - 3600_000).toISOString();
      await db
        .prepare(`
          INSERT INTO seller_orders (
            id, order_code, seller_id, buyer_member_id, product_id, product_name,
            price_core, status, payment_channel, payment_method, pending_manual_code,
            gateway_trans_id, expires_at, created_at, updated_at
          ) VALUES
            ('ord_79_hold_c', 'ORD-HOLD-C79', 'seller_79_main', 'usr_79_buyer', 'prod_79_digital', 'Held Crypto', 120000, 'PENDING_PAYMENT', 'DIRECT_CRYPTO', 'CRYPTO_DIRECT', 1, 'tx_hold_c79', ?, datetime('now'), datetime('now')),
            ('ord_79_hold_a', 'ORD-HOLD-A79', 'seller_79_main', 'usr_79_buyer', 'prod_79_digital', 'Held Alipay', 120000, 'PENDING_PAYMENT', 'DIRECT_ALIPAY', 'ALIPAY_DIRECT', 1, 'tx_hold_a79', ?, datetime('now'), datetime('now'))
        `)
        .bind(pastIso, pastIso)
        .run();
      await checkAndExpireSellerOrdersD1(db, undefined);
      const heldRows = await db
        .prepare("SELECT id, status FROM seller_orders WHERE id IN ('ord_79_hold_c', 'ord_79_hold_a')")
        .all<{ id: string; status: string }>();
      for (const hr of heldRows.results || []) {
        assert.equal(hr.status, 'PENDING_PAYMENT', `${hr.id} pending_manual_code=1 must NOT expire`);
      }
    });

    await step('6-locale parity, Rule 10 zero secrets, React.lazy() on 4 panels, & UI/checkout integration', async () => {
      const root = process.cwd();
      const langs = ['en', 'zh', 'th', 'vi', 'lo', 'ru'];
      const localeMaps: Record<string, any> = {};
      for (const l of langs) {
        localeMaps[l] = JSON.parse(fs.readFileSync(path.join(root, 'src', 'locales', `${l}.json`), 'utf8'));
      }
      for (const ns of ['sellerCrypto', 'sellerAlipay']) {
        const baseKeys = Object.keys(localeMaps.en[ns] || {});
        assert.ok(baseKeys.length >= 10, `${ns} locale keys must exist`);
        for (const l of langs) {
          for (const k of baseKeys) {
            assert.equal(typeof localeMaps[l]?.[ns]?.[k], 'string', `Missing ${l}.${ns}.${k}`);
            assert.ok(localeMaps[l][ns][k].trim().length > 0, `Empty ${l}.${ns}.${k}`);
          }
        }
      }

      // Lazy load checks on all 4 new UI panels
      const adminGatewayMod = fs.readFileSync(path.join(root, 'src', 'admin', 'modules', 'SellerSepayGatewayModule.tsx'), 'utf8');
      assert.match(adminGatewayMod, /React\.lazy\([\s\S]*AdminCryptoGatewayPanel/);
      assert.match(adminGatewayMod, /React\.lazy\([\s\S]*AdminAlipayGatewayPanel/);

      const sellerGatewayMod = fs.readFileSync(path.join(root, 'src', 'components', 'seller', 'SellerSepayManager.tsx'), 'utf8');
      assert.match(sellerGatewayMod, /React\.lazy\([\s\S]*SellerCryptoPanel/);
      assert.match(sellerGatewayMod, /React\.lazy\([\s\S]*SellerAlipayPanel/);

      // Checkout & Cart modal wiring
      const prodCheckout = fs.readFileSync(path.join(root, 'src', 'components', 'ProductCheckoutModal.tsx'), 'utf8');
      assert.ok(prodCheckout.includes('CRYPTO') && prodCheckout.includes('ALIPAY'));
      assert.ok(prodCheckout.includes('crypto_accepted_currencies'));

      const cartModal = fs.readFileSync(path.join(root, 'src', 'components', 'cart', 'CartDrawerModal.tsx'), 'utf8');
      assert.ok(cartModal.includes('CRYPTO') && cartModal.includes('ALIPAY'));
      assert.ok(cartModal.includes('crypto_accepted_currencies'));

      // Rule 10 quick secret sanity across new Crypto/Alipay backend & frontend files
      const newFiles = [
        'functions/services/fx_rate_service.ts',
        'functions/services/seller_crypto_service.ts',
        'functions/services/seller_alipay_service.ts',
        'functions/services/seller_gateway_shared.ts',
        'functions/api/seller/crypto/index.ts',
        'functions/api/seller/alipay/index.ts',
        'functions/api/admin/seller-crypto/index.ts',
        'functions/api/admin/seller-alipay/index.ts',
        'src/admin/modules/AdminCryptoGatewayPanel.tsx',
        'src/admin/modules/AdminAlipayGatewayPanel.tsx',
        'src/components/seller/SellerCryptoPanel.tsx',
        'src/components/seller/SellerAlipayPanel.tsx',
      ];
      for (const rel of newFiles) {
        const txt = fs.readFileSync(path.join(root, rel), 'utf8');
        assert.equal(/sk_live_|pk_live_|whsec_[A-Za-z0-9]{16,}|AIzaSy[A-Za-z0-9_-]{20,}/.test(txt), false, `Potential leaked secret in ${rel}`);
      }
    });

    await step('Verifier fixes: db.batch() invariant fence rollback, parent sync, paid_minor_units, FX spread parity, USD settlement & coin options', async () => {
      const root = process.cwd();

      // 1) Fix 1: paid_minor_units in Alipay UI + backend transaction listing
      const adminAlipayUi = fs.readFileSync(path.join(root, 'src', 'admin', 'modules', 'AdminAlipayGatewayPanel.tsx'), 'utf8');
      const sellerAlipayUi = fs.readFileSync(path.join(root, 'src', 'components', 'seller', 'SellerAlipayPanel.tsx'), 'utf8');
      assert.ok(adminAlipayUi.includes('tx.paid_minor_units ?? tx.paid_minor'));
      assert.ok(sellerAlipayUi.includes('tx.paid_minor_units ?? tx.paid_minor'));

      const txListRes = await sellerAlipayTxApi.onRequestGet(
        makeCtx(makeJsonReq(`${origin}/api/seller/alipay/transactions`, 'GET', undefined, seller1Token), env)
      );
      assert.equal(txListRes.status, 200);
      const txListJson = await txListRes.json<any>();
      assert.ok((txListJson.transactions || []).some((t: any) => Number(t.paid_minor_units) > 0), 'API returns paid_minor_units > 0');

      // 2) Fix 2 & 4: FX spread parity + Alipay USD settlement + USDTTRC20/BEP20/SOL alignment
      const backendFx = convertVndToMinorUnits(120000, 'USD', { vnd_per_usd: 25500, vnd_per_cny: 3550, fx_spread_pct: 0.5 });
      assert.equal(backendFx.amountFormatted, '4.73', '120,000 VND @ 25,500 + 0.5% spread must equal $4.73');
      const uiCalcMinor = Math.ceil((120000 * 100 * (10000 + Math.round(0.5 * 100))) / (25500 * 10000));
      assert.equal((uiCalcMinor / 100).toFixed(2), backendFx.amountFormatted, 'UI FX ceiling math must match backend exactly');

      const sellerCryptoUi = fs.readFileSync(path.join(root, 'src', 'components', 'seller', 'SellerCryptoPanel.tsx'), 'utf8');
      assert.ok(sellerCryptoUi.includes('USDTTRC20') && sellerCryptoUi.includes('USDTBEP20') && sellerCryptoUi.includes('USDTSOL'));
      const prodCheckoutUi = fs.readFileSync(path.join(root, 'src', 'components', 'ProductCheckoutModal.tsx'), 'utf8');
      assert.ok(prodCheckoutUi.includes('alipay_settlement_currency') && prodCheckoutUi.includes('10000 + fxSpreadBps'));
      assert.ok(prodCheckoutUi.includes('USDTTRC20'));
      const cartUi = fs.readFileSync(path.join(root, 'src', 'components', 'cart', 'CartDrawerModal.tsx'), 'utf8');
      assert.ok(cartUi.includes('alipay_settlement_currency') && cartUi.includes('10000 + grpSpreadBps'));
      assert.ok(cartUi.includes('USDTTRC20'));

      // Unlock Alipay & configure settlement_currency='USD', verify /api/stores & /api/seller-orders/multi propagate 'USD'
      await handleAdminSellerAlipayRequest(
        makeCtx(makeJsonReq(`${origin}/api/admin/seller-alipay/seller_79_main/lock`, 'POST', { locked: false }, adminToken), env),
        ['seller_79_main', 'lock']
      );
      await handleAdminSellerCryptoRequest(
        makeCtx(makeJsonReq(`${origin}/api/admin/seller-crypto/seller_79_main/lock`, 'POST', { locked: false }, adminToken), env),
        ['seller_79_main', 'lock']
      );
      await sellerAlipayIndexApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'STRIPE_ALIPAY',
              settlement_currency: 'USD',
              is_active: true,
            },
            seller1Token
          ),
          env
        )
      );
      const storeUsd = await (
        await storesSlugApi.onRequestGet(
          makeCtx(makeJsonReq(`${origin}/api/stores/shop-79-global`, 'GET'), env, { slug: 'shop-79-global' })
        )
      ).json<any>();
      assert.equal(storeUsd.store?.alipay_settlement_currency, 'USD');

      const usdOrderRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${origin}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: 'prod_79_digital', quantity: 1 }], payment_preference: 'ALIPAY' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(usdOrderRes.status, 200);
      const usdOrderJson = await usdOrderRes.json<any>();
      assert.equal(usdOrderJson.shop_groups?.[0]?.alipay_settlement_currency, 'USD');
      assert.ok(Array.isArray(usdOrderJson.shop_groups?.[0]?.crypto_accepted_currencies));

      // 3) Fix 3: db.batch() invariant fence rollback + parent sync + physical pending_manual_code=0
      const raceParentId = 'spo_79_race';
      const raceChild1 = 'ord_79_race_1';
      const raceChild2 = 'ord_79_race_2';
      const raceTxId = 'sctx_79_race_1';
      await db
        .prepare(`
          INSERT INTO seller_parent_orders (
            id, parent_order_code, buyer_member_id, total_amount, status,
            payment_method, payment_channel, expires_at, created_at, updated_at
          ) VALUES (?, 'PAR-RACE-79', 'usr_79_buyer', 240000, 'PENDING_PAYMENT', 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', datetime('now', '+30 minutes'), datetime('now'), datetime('now'))
        `)
        .bind(raceParentId)
        .run();
      await db
        .prepare(`
          INSERT INTO seller_orders (
            id, order_code, parent_order_id, seller_id, buyer_member_id, product_id, product_name,
            price_core, status, payment_channel, payment_method, pending_manual_code,
            gateway_trans_id, expires_at, created_at, updated_at
          ) VALUES
            (?, 'ORD-RACE-79-1', ?, 'seller_79_main', 'usr_79_buyer', 'prod_79_digital', 'Digital Race 1', 120000, 'PENDING_PAYMENT', 'DIRECT_CRYPTO', 'CRYPTO_DIRECT', 1, 'gw_race_79_1', datetime('now', '+30 minutes'), datetime('now'), datetime('now')),
            (?, 'ORD-RACE-79-2', ?, 'seller_79_main', 'usr_79_buyer', 'prod_79_digital', 'Physical Sibling 2', 120000, 'PENDING_PAYMENT', 'DIRECT_CRYPTO', 'CRYPTO_DIRECT', 1, 'gw_race_79_2', datetime('now', '+30 minutes'), datetime('now'), datetime('now'))
        `)
        .bind(raceChild1, raceParentId, raceChild2, raceParentId)
        .run();
      await db
        .prepare(`
          INSERT INTO seller_crypto_transactions (
            id, order_id, parent_order_id, shop_id, buyer_member_id, provider,
            amount_vnd, expected_usd_cents, paid_usd_cents, gateway_trans_id, status, created_at
          ) VALUES (?, ?, ?, 'seller_79_main', 'usr_79_buyer', 'NOWPAYMENTS', 120000, 473, 400, 'gw_race_79_1', 'UNDERPAID', datetime('now'))
        `)
        .bind(raceTxId, raceChild1, raceParentId)
        .run();

      // Inject concurrent code-theft right before db.batch() inside resolveCryptoExceptionTransaction
      const racerDb: D1Database = {
        prepare: (q: string) => db.prepare(q),
        dump: () => (db as any).dump(),
        exec: (s: string) => db.exec(s),
        withSession: (c?: string) => (db as any).withSession?.(c) ?? db,
        async batch(stmts: any[]) {
          await db
            .prepare(
              "UPDATE seller_codes SET status = 'SOLD', order_id = 'other_order_hijack' WHERE id = (SELECT id FROM seller_codes WHERE product_id = 'prod_79_digital' AND status = 'IN_STOCK' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1)"
            )
            .run();
          return db.batch(stmts);
        },
      } as unknown as D1Database;

      await assert.rejects(
        () =>
          resolveCryptoExceptionTransaction({
            db: racerDb,
            env,
            sellerId: 'seller_79_main',
            txId: raceTxId,
            action: 'DELIVER_ORDER',
            orderId: raceChild1,
          }),
        (err: any) =>
          err instanceof SellerGatewayConfigError &&
          err.httpStatus === 409 &&
          err.code === 'CONCURRENT_RESOLUTION_CONFLICT'
      );

      // Verify full atomic rollback: order stayed PENDING_PAYMENT, tx stayed UNDERPAID, parent stayed PENDING_PAYMENT
      const rolledOrder = await db
        .prepare('SELECT status, delivered_code, pending_manual_code FROM seller_orders WHERE id = ?')
        .bind(raceChild1)
        .first<any>();
      assert.equal(rolledOrder?.status, 'PENDING_PAYMENT', 'Rollback must preserve PENDING_PAYMENT');
      assert.equal(rolledOrder?.delivered_code, null, 'Rollback must NOT leave delivered_code');
      const rolledTx = await db
        .prepare('SELECT status FROM seller_crypto_transactions WHERE id = ?')
        .bind(raceTxId)
        .first<any>();
      assert.equal(rolledTx?.status, 'UNDERPAID', 'Rollback must preserve UNDERPAID');

      // Now resolve raceChild1 cleanly -> sibling raceChild2 still PENDING_PAYMENT so parent syncs to PARTIALLY_PAID!
      const okChild1 = await resolveCryptoExceptionTransaction({
        db,
        env,
        sellerId: 'seller_79_main',
        txId: raceTxId,
        action: 'DELIVER_ORDER',
        orderId: raceChild1,
      });
      assert.equal(okChild1.status, 'RESOLVED_DELIVERED');
      const parPartial = await db
        .prepare('SELECT status FROM seller_parent_orders WHERE id = ?')
        .bind(raceParentId)
        .first<{ status: string }>();
      assert.equal(parPartial?.status, 'PARTIALLY_PAID', 'Parent must sync to PARTIALLY_PAID when sibling still pending');

      // Resolving duplicate returns 400 TX_ALREADY_RESOLVED
      await assert.rejects(
        () =>
          resolveCryptoExceptionTransaction({
            db,
            env,
            sellerId: 'seller_79_main',
            txId: raceTxId,
            action: 'DELIVER_ORDER',
            orderId: raceChild1,
          }),
        (err: any) => err instanceof SellerGatewayConfigError && err.code === 'TX_ALREADY_RESOLVED'
      );

      // Physical exception on raceChild2 clears pending_manual_code=0 & flips parent to PAID!
      await db.prepare("UPDATE seller_orders SET product_type = 'physical' WHERE id = ?").bind(raceChild2).run();
      await db
        .prepare(`
          INSERT INTO seller_alipay_transactions (
            id, order_id, parent_order_id, shop_id, buyer_member_id, provider_mode,
            amount_vnd, currency_foreign, expected_minor_units, paid_minor_units,
            gateway_trans_id, status, created_at
          ) VALUES ('satx_79_phys_2', ?, ?, 'seller_79_main', 'usr_79_buyer', 'STRIPE_ALIPAY', 120000, 'USD', 473, 470, 'gw_race_79_2', 'AMOUNT_MISMATCH', datetime('now'))
        `)
        .bind(raceChild2, raceParentId)
        .run();

      const okPhys2 = await resolveAlipayExceptionTransaction({
        db,
        env,
        sellerId: 'seller_79_main',
        txId: 'satx_79_phys_2',
        action: 'DELIVER_ORDER',
        orderId: raceChild2,
      });
      assert.equal(okPhys2.status, 'RESOLVED_DELIVERED');
      const physRow = await db
        .prepare('SELECT status, pending_manual_code FROM seller_orders WHERE id = ?')
        .bind(raceChild2)
        .first<any>();
      assert.equal(physRow?.status, 'PROCESSING');
      assert.equal(Number(physRow?.pending_manual_code), 0, 'Physical resolution must clear pending_manual_code = 0');
      const parPaid = await db
        .prepare('SELECT status FROM seller_parent_orders WHERE id = ?')
        .bind(raceParentId)
        .first<{ status: string }>();
      assert.equal(parPaid?.status, 'PAID', 'Parent must sync to PAID once all siblings are fulfilled');
    });
  } finally {
    globalThis.fetch = originalFetch;
    harness.raw.close();
  }

  console.log(`\nPASS: Suite #79 completed (${passed}/${passed} checks)`);
}

main().catch((err) => {
  console.error('❌ Suite #79 FAILED:', err);
  process.exit(1);
});
