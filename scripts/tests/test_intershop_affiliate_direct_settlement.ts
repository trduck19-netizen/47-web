/**
 * Suite #81 — Inter-Shop Affiliate Direct-to-Shop Settlement (Migration 0092)
 *
 * End-to-end verification against real D1 Production Schema (`schema/d1_prod_schema.sql`)
 * + `functions/migrations/0092_intershop_affiliate_direct_settlement_v1.sql` on `node:sqlite`:
 * 1. `SUPPLIER_DIRECT` checkout + all 4 direct gateways (SePay, MoMo, Crypto, Alipay) routed to
 *    `gateway_payee_seller_id = shopA`, 0% platform fee, 0 Core balance required/touched,
 *    `AUTO_VAULT` delivery from Shop A, atomic `seller_affiliate_settlements` (`OWED`, debtor=shopA,
 *    creditor=shopB), and webhook retry idempotency (no duplicate ledger / no double debt).
 * 2. Mixed cart (Shop B own product + Shop B `SUPPLIER_DIRECT` affiliate product from Shop A)
 *    splits cleanly into 2 `shop_groups` keyed by `payee_seller_id` in `multi` & `multi/[id]`,
 *    and `gateway-init` accepts `seller_id = shopA` for the affiliate group.
 * 3. `RESELLER_DIRECT` opt-in (`PATCH /api/seller/affiliate/partners/:id`), atomic credit reservation
 *    on checkout, `409 AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED`, `checkAndExpireSellerOrdersD1`
 *    atomic release + zeroing `affiliate_credit_reserved_vnd`, settlement via Shop B's gateway
 *    without double-incrementing `open_reseller_debt_vnd`, and `OWED` ledger (`debtor=shopB, creditor=shopA`).
 * 4. 2-way settlement RBAC + ledger decrement (`mark-paid`, debtor `confirm` -> 403, non-participant -> 403,
 *    creditor `confirm` -> decrements open debt to 0, `dispute`, Admin `void` -> releases debt atomically).
 * 5. Admin kill-switch `affiliate_direct_settlement_enabled = false` (`POST /api/admin/affiliate/config`
 *    with `platform_wallet_enabled = false`) fail-closes checkout, listing/resell/request & `gateway-init` (403).
 * 6. Guards: non-supplier `PATCH /partners/:id` -> 403, `settlement_paused = 1` -> 409 `AFFILIATE_SETTLEMENT_PAUSED`,
 *    unauthenticated `/api/seller/affiliate/settlements` -> 401, anti-self-partnership & anti-multi-tier blocked.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { encryptCode, getMarketplaceConfig } from '../../functions/services/marketplace_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { computeDirectAffiliateSplit } from '../../functions/services/seller_affiliate_service';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_service';
import {
  buildMomoIpnRawSignature,
  hmacSha256Hex as momoHmacSha256Hex,
} from '../../functions/services/seller_momo_service';
import { canonicalSortJsonString, hmacSha512Hex } from '../../functions/services/seller_crypto_service';
import { hmacSha256Hex as alipayHmacSha256Hex } from '../../functions/services/seller_alipay_service';
import workerEntry from '../../functions/_worker';
import * as multiApi from '../../functions/api/seller-orders/multi';
import * as multiIdApi from '../../functions/api/seller-orders/multi/[id]';
import * as gatewayInitApi from '../../functions/api/seller-orders/multi/[id]/gateway-init';
import * as storesSlugApi from '../../functions/api/stores/[slug]/index';
import * as sepayConfigApi from '../../functions/api/seller/sepay/index';
import * as sepayRotateApi from '../../functions/api/seller/sepay/rotate-key';
import * as momoConfigApi from '../../functions/api/seller/momo/index';
import * as cryptoConfigApi from '../../functions/api/seller/crypto/index';
import * as alipayConfigApi from '../../functions/api/seller/alipay/index';
import * as sellerSepayWebhookApi from '../../functions/api/webhooks/sepay/seller/[sellerId]';
import * as sellerMomoWebhookApi from '../../functions/api/webhooks/momo/seller/[sellerId]';
import * as sellerCryptoWebhookApi from '../../functions/api/webhooks/crypto/seller/[sellerId]';
import * as sellerAlipayWebhookApi from '../../functions/api/webhooks/alipay/seller/[sellerId]';
import * as affRequestsApi from '../../functions/api/seller/affiliate/requests';
import * as affApproveApi from '../../functions/api/seller/affiliate/requests/[id]/approve';
import * as affListingsApi from '../../functions/api/seller/affiliate/listings/index';
import * as affListingIdApi from '../../functions/api/seller/affiliate/listings/[id]';
import * as affPartnersApi from '../../functions/api/seller/affiliate/partners/index';
import * as affPartnerIdApi from '../../functions/api/seller/affiliate/partners/[id]';
import * as affOrdersApi from '../../functions/api/seller/affiliate/orders';
import { handleSellerAffiliateSettlementsRequest } from '../../functions/api/seller/affiliate/settlements';
import * as resellApi from '../../functions/api/seller/products/[id]/resell';
import * as portalConfigApi from '../../functions/api/seller/portal-config';
import { handleAdminAffiliateRequest } from '../../functions/api/admin/affiliate/index';

const TEST_JWT_SECRET = 'synthetic_suite81_jwt_secret_key_for_test_0001';
const TEST_PEPPER = 'synthetic_suite81_pepper_key_for_test_0001';
const TEST_CODE_KEY = 'synthetic_suite81_marketplace_code_key_0001';
const TEST_ADMIN_KEY = 'synthetic_suite81_master_admin_api_key_0001';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function serializeBatchDb(db: D1Database): D1Database {
  let batchTail: Promise<unknown> = Promise.resolve();
  return {
    prepare(query: string) {
      return db.prepare(query);
    },
    dump() {
      return (db as any).dump();
    },
    batch(stmts: any[]) {
      const run = () => db.batch(stmts);
      const next = batchTail.then(run, run);
      batchTail = next.catch(() => {});
      return next;
    },
    exec(sql: string) {
      return db.exec(sql);
    },
    withSession(constraintOrBookmark?: string) {
      return typeof (db as any).withSession === 'function'
        ? (db as any).withSession(constraintOrBookmark)
        : db;
    },
  } as unknown as D1Database;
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

function makeJsonReq(
  url: string,
  method: string,
  body?: any,
  token?: string,
  extraHeaders: Record<string, string> = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(url, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function seedVaultCodes(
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
  console.log('=== Suite #81: Inter-Shop Affiliate Direct-to-Shop Settlement (Migration 0092) ===');

  const harness = createProdSchemaD1Harness();
  const db = serializeBatchDb(harness.db);
  const rawSqlite = harness.raw;

  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    PASSWORD_PEPPER: TEST_PEPPER,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    ADMIN_API_KEY: TEST_ADMIN_KEY,
    ASSETS: { fetch: async () => new Response('ok', { status: 200 }) },
  };
  const workerCtx: any = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  };

  const sepayPollQueue: Array<{
    id: string;
    bank_brand_name: string;
    account_number: string;
    amount_in: number;
    transaction_content: string;
  }> = [];

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const bodyText = typeof init?.body === 'string' ? init.body : '';

    if (urlStr.includes('my.sepay.vn/userapi/transactions/list')) {
      return new Response(JSON.stringify({ transactions: [...sepayPollQueue] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (urlStr.includes('test-payment.momo.vn/v2/gateway/api/create')) {
      const parsed = JSON.parse(bodyText || '{}');
      return new Response(
        JSON.stringify({
          resultCode: 0,
          message: 'Success',
          payUrl: `https://test-payment.momo.vn/pay/${parsed.orderId || 'ref'}`,
          qrCodeUrl: `https://test-payment.momo.vn/qr/${parsed.orderId || 'ref'}.png`,
          deeplink: `momo://app?action=payWithApp&orderId=${parsed.orderId || 'ref'}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('nowpayments.io/v1/invoice')) {
      const parsed = JSON.parse(bodyText || '{}');
      return new Response(
        JSON.stringify({
          id: `np_inv_81_${parsed.order_id || 'test'}`,
          invoice_url: `https://nowpayments.io/payment/?iid=np_81_${parsed.order_id}`,
          pay_address: 'TNow81DirectAddr123',
          pay_amount: Number(parsed.price_amount || 4.8),
          pay_currency: parsed.pay_currency || 'usdttrc20',
          qr_code_url: `https://nowpayments.io/qr/np_81_${parsed.order_id}.png`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('api.stripe.com/v1/checkout/sessions')) {
      return new Response(
        JSON.stringify({
          id: `cs_81_${Date.now()}`,
          url: `https://checkout.stripe.com/c/pay/cs_81_${Date.now()}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    let sepayKeyShopA = '';
    let sepayKeyShopB = '';
    const momoPartnerA = 'MOMOPARTNER81A';
    const momoAccessA = 'synthetic_momo_acc_81a';
    const momoSecretA = 'synthetic_momo_sec_81a_0001';
    const momoPartnerB = 'MOMOPARTNER81B';
    const momoAccessB = 'synthetic_momo_acc_81b';
    const momoSecretB = 'synthetic_momo_sec_81b_0001';
    const cryptoApiKeyA = 'synthetic_np_api_81a_0001';
    const cryptoIpnSecretA = 'synthetic_np_ipn_81a_0001';
    const stripeKeyA = 'synthetic_stripe_sk_81a_0001';
    const stripeWhSecretA = 'synthetic_stripe_whsec_81a_0001';

    const adminToken = await createSignedToken('usr_81_admin', TEST_JWT_SECRET);
    const sellerAToken = await createSignedToken('usr_81_sup', TEST_JWT_SECRET);
    const sellerBToken = await createSignedToken('usr_81_res', TEST_JWT_SECRET);
    const sellerCToken = await createSignedToken('usr_81_other', TEST_JWT_SECRET);
    const buyerToken = await createSignedToken('usr_81_buyer', TEST_JWT_SECRET);

    let partnershipId = '';
    let resellerProductId = '';
    let settlementIdResellerDirect = '';
    const supplierSettlementIds: string[] = [];

    await step('Load Migration 0092 onto real D1 schema & seed zero-Core shops + gateways + affiliate listing', async () => {
      const mig0092Sql = fs.readFileSync(
        path.join(process.cwd(), 'functions', 'migrations', '0092_intershop_affiliate_direct_settlement_v1.sql'),
        'utf8'
      );

      // Seed baseline wcg_marketplace_config_v1 with platform_wallet_enabled = false BEFORE 0092
      await db
        .prepare(`
          INSERT OR REPLACE INTO system_settings (key, value, updated_at)
          VALUES ('wcg_marketplace_config_v1', ?, datetime('now'))
        `)
        .bind(
          JSON.stringify({
            platform_wallet_enabled: false,
            affiliate_enabled: true,
            affiliate_require_admin_approval: false,
            affiliate_max_markup_pct: 50,
            affiliate_auto_pause_on_loss: true,
            direct_sepay_global_enabled: true,
            direct_sepay_fee_pct: 5,
            direct_momo_global_enabled: true,
            direct_crypto_global_enabled: true,
            direct_alipay_global_enabled: true,
          })
        )
        .run();

      // Seed 0091 FX rates
      await db
        .prepare(`
          INSERT OR REPLACE INTO system_settings (key, value, updated_at)
          VALUES ('wcg_fx_rates_v1', ?, datetime('now'))
        `)
        .bind(
          JSON.stringify({
            vnd_per_usd: 25000,
            vnd_per_cny: 3500,
            fx_spread_pct: 1.5,
          })
        )
        .run();

      // Apply Migration 0092 idempotently onto real schema/d1_prod_schema.sql
      for (const expectedMarker of [
        'ALTER TABLE seller_affiliate_partnerships ADD COLUMN settlement_mode',
        'ALTER TABLE seller_affiliate_partnerships ADD COLUMN reseller_credit_limit_vnd',
        'ALTER TABLE seller_affiliate_partnerships ADD COLUMN open_reseller_debt_vnd',
        'ALTER TABLE seller_affiliate_partnerships ADD COLUMN open_supplier_commission_owed_vnd',
        'ALTER TABLE seller_affiliate_partnerships ADD COLUMN settlement_paused',
        'ALTER TABLE seller_orders ADD COLUMN gateway_payee_seller_id',
        'ALTER TABLE seller_orders ADD COLUMN affiliate_settlement_mode',
        'ALTER TABLE seller_orders ADD COLUMN affiliate_credit_reserved_vnd',
        'ALTER TABLE seller_orders ADD COLUMN affiliate_partnership_id',
        'CREATE TABLE IF NOT EXISTS seller_affiliate_settlements',
        'CREATE INDEX IF NOT EXISTS idx_sas_debtor_status',
        'CREATE INDEX IF NOT EXISTS idx_sas_creditor_status',
        'CREATE INDEX IF NOT EXISTS idx_sas_partnership',
        'CREATE INDEX IF NOT EXISTS idx_so_gateway_payee_status',
        '$.affiliate_direct_settlement_enabled',
        '0092_intershop_affiliate_direct_settlement_v1',
      ]) {
        assert.ok(mig0092Sql.includes(expectedMarker), `Missing 0092 DDL/seed marker: ${expectedMarker}`);
      }

      const preSapCols = rawSqlite
        .prepare('PRAGMA table_info(seller_affiliate_partnerships)')
        .all()
        .map((c: any) => String(c.name));
      const preSoCols = rawSqlite
        .prepare('PRAGMA table_info(seller_orders)')
        .all()
        .map((c: any) => String(c.name));

      if (!preSapCols.includes('settlement_mode')) {
        rawSqlite.exec(mig0092Sql);
      } else {
        // schema/d1_prod_schema.sql already reflects 92/92; skip duplicate ALTER TABLE lines
        // while still running idempotent indexes, wcg_marketplace_config_v1 seed UPDATE, and schema_migrations insert.
        const mig0092RemainingSql = mig0092Sql
          .split(/\r?\n/)
          .filter((line) => {
            if (/^\s*ALTER\s+TABLE\s+seller_affiliate_partnerships\b/i.test(line)) {
              return !preSapCols.includes('settlement_mode');
            }
            if (/^\s*ALTER\s+TABLE\s+seller_orders\b/i.test(line)) {
              return !preSoCols.includes('gateway_payee_seller_id');
            }
            return true;
          })
          .join('\n');
        rawSqlite.exec(mig0092RemainingSql);
      }

      // Verify schema additions from 0092
      const sapCols = rawSqlite
        .prepare('PRAGMA table_info(seller_affiliate_partnerships)')
        .all()
        .map((c: any) => String(c.name));
      for (const col of [
        'settlement_mode',
        'reseller_credit_limit_vnd',
        'open_reseller_debt_vnd',
        'open_supplier_commission_owed_vnd',
        'settlement_paused',
      ]) {
        assert.ok(sapCols.includes(col), `Missing 0092 column seller_affiliate_partnerships.${col}`);
      }
      const soCols = rawSqlite
        .prepare('PRAGMA table_info(seller_orders)')
        .all()
        .map((c: any) => String(c.name));
      for (const col of [
        'gateway_payee_seller_id',
        'affiliate_settlement_mode',
        'affiliate_credit_reserved_vnd',
        'affiliate_partnership_id',
      ]) {
        assert.ok(soCols.includes(col), `Missing 0092 column seller_orders.${col}`);
      }
      const sasTable = rawSqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_affiliate_settlements'")
        .get() as any;
      assert.equal(sasTable?.name, 'seller_affiliate_settlements');
      const migRow = rawSqlite
        .prepare("SELECT id FROM schema_migrations WHERE id = '0092_intershop_affiliate_direct_settlement_v1'")
        .get() as any;
      assert.equal(migRow?.id, '0092_intershop_affiliate_direct_settlement_v1');

      const cfgAfter0092 = await getMarketplaceConfig(db);
      assert.equal(cfgAfter0092.platform_wallet_enabled, false);
      assert.equal(cfgAfter0092.affiliate_direct_settlement_enabled, true);

      // Seed Admin API key (Rule 10 hash-only) & Members (ZERO Core balance across buyer/ShopA/ShopB)
      const adminKeyHash = await computeSha256(TEST_ADMIN_KEY);
      await db
        .prepare(`
          INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
          VALUES ('key_81_admin', 'Suite 81 Admin', ?, 'synthetic_81••••', 'ADMIN_FULL', '', 1, datetime('now'))
        `)
        .bind(adminKeyHash)
        .run();

      const pwHash = await hashPasswordPBKDF2('Suite81Pass!99', 's81_salt_0001', TEST_PEPPER);
      const insMember = rawSqlite.prepare(`
        INSERT INTO members (
          id, username, full_name, display_name, email, role, status,
          balance, email_verified, trust_score, password_hash, session_token, admin_scopes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', 0, 1, 100, ?, ?, ?, datetime('now'))
      `);
      insMember.run('usr_81_admin', 'admin81', 'Admin 81', 'Admin 81', 'admin81@test.local', 'SUPER_ADMIN', pwHash, adminToken, 'ADMIN_FULL,INTERSHOP_AFFILIATE_MANAGE');
      insMember.run('usr_81_sup', 'shopa81', 'Supplier A', 'Supplier A', 'sup81@test.local', 'MEMBER', pwHash, sellerAToken, '');
      insMember.run('usr_81_res', 'shopb81', 'Reseller B', 'Reseller B', 'res81@test.local', 'MEMBER', pwHash, sellerBToken, '');
      insMember.run('usr_81_other', 'shopc81', 'Outsider C', 'Outsider C', 'other81@test.local', 'MEMBER', pwHash, sellerCToken, '');
      insMember.run('usr_81_buyer', 'buyer81', 'Buyer 81', 'Buyer 81', 'buyer81@test.local', 'MEMBER', pwHash, buyerToken, '');

      // Seed 3 ACTIVE Sellers with 0 Core balance
      const insSeller = rawSqlite.prepare(`
        INSERT INTO sellers (
          id, owner_member_id, name, slug, status, expires_at,
          pending_balance_core, available_balance_core, withdrawn_balance_core,
          fraud_banned, is_vacation, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'ACTIVE', datetime('now', '+30 days'), 0, 0, 0, 0, 0, datetime('now'), datetime('now'))
      `);
      insSeller.run('shop_81_a', 'usr_81_sup', 'Shop A Supplier', 'shop-a-81');
      insSeller.run('shop_81_b', 'usr_81_res', 'Shop B Reseller', 'shop-b-81');
      insSeller.run('shop_81_c', 'usr_81_other', 'Shop C Outsider', 'shop-c-81');

      // Configure ALL 4 direct gateways on Shop A (Supplier) via real API handlers
      const rotA = await sepayRotateApi.onRequestPost(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/sepay/rotate-key`, 'POST', {}, sellerAToken), env)
      );
      assert.equal(rotA.status, 200);
      sepayKeyShopA = ((await rotA.json()) as any).one_time_webhook_key;
      assert.ok(sepayKeyShopA.startsWith('wcg_shp_whk_'));

      const putSepayA = await sepayConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/sepay`,
            'PUT',
            {
              bank_name: 'MBBank',
              account_number: '0988000111',
              account_holder: 'SHOP A SUPPLIER',
              payment_prefix: 'SHA',
              is_enabled: true,
            },
            sellerAToken
          ),
          env
        )
      );
      assert.equal(putSepayA.status, 200);

      const putMomoA = await momoConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/momo`,
            'PUT',
            {
              partner_code: momoPartnerA,
              access_key: momoAccessA,
              secret_key: momoSecretA,
              environment: 'sandbox',
              is_active: true,
            },
            sellerAToken
          ),
          env
        )
      );
      assert.equal(putMomoA.status, 200);

      const putCryptoA = await cryptoConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/crypto`,
            'PUT',
            {
              provider: 'NOWPAYMENTS',
              api_key: cryptoApiKeyA,
              ipn_secret: cryptoIpnSecretA,
              accepted_currencies: ['USDTTRC20'],
              min_order_usd: 1,
              underpaid_tolerance_pct: 0,
              is_active: true,
            },
            sellerAToken
          ),
          env
        )
      );
      assert.equal(putCryptoA.status, 200);

      const putAlipayA = await alipayConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/alipay`,
            'PUT',
            {
              provider_mode: 'STRIPE_ALIPAY',
              private_key: stripeKeyA,
              webhook_secret: stripeWhSecretA,
              settlement_currency: 'CNY',
              is_active: true,
              environment: 'sandbox',
            },
            sellerAToken
          ),
          env
        )
      );
      assert.equal(putAlipayA.status, 200);

      // Shop A product (100,000 VND; 10% wholesale discount -> 90,000 wholesale; 0% commission -> 100% markup split)
      // At 120,000 selling price: supplierPayout=90,000, resellerPayout=30,000, platformFee=0
      await db
        .prepare(`
          INSERT INTO seller_products (
            id, seller_id, game_slug, game_name, name, cover_url, description,
            price_core, product_type, delivery_type, fulfillment_mode, status,
            resell_enabled, resell_discount_pct, resell_commission_pct, resell_map_price,
            created_at, updated_at
          ) VALUES (
            'prod_81_sup_a', 'shop_81_a', 'valorant', 'Valorant', 'Origin Digital Pack A',
            'https://universal-mall-shop.pages.dev/logo.webp', 'Instant vault pack',
            100000, 'digital', 'AUTO', 'AUTO_VAULT', 'APPROVED',
            1, 10, 0, 110000, datetime('now'), datetime('now')
          )
        `)
        .run();
      await seedVaultCodes(db, 'shop_81_a', 'prod_81_sup_a', 'S81A', 18);

      // Shop B requests partnership -> Shop A approves -> Shop B lists prod_81_sup_a at +20% (120,000 VND)
      // Note: Shop B has ZERO gateways configured at this stage!
      const reqPartner = await affRequestsApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller/affiliate/requests`, 'POST', { supplier_seller_id: 'shop_81_a' }, sellerBToken),
          env
        )
      );
      assert.equal(reqPartner.status, 201);
      partnershipId = ((await reqPartner.json()) as any).request_id;

      const appPartner = await affApproveApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller/affiliate/requests/${partnershipId}/approve`, 'POST', {}, sellerAToken),
          env,
          { id: partnershipId }
        )
      );
      assert.equal(appPartner.status, 200);
      assert.equal(((await appPartner.json()) as any).status, 'APPROVED');

      const listRes = await affListingsApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/affiliate/listings`,
            'POST',
            {
              partnership_id: partnershipId,
              supplier_product_id: 'prod_81_sup_a',
              markup_type: 'PERCENT',
              markup_value: 20,
              price_mode: 'FORMULA',
            },
            sellerBToken
          ),
          env
        )
      );
      assert.equal(listRes.status, 201);
      const listJson: any = await listRes.json();
      resellerProductId = listJson.reseller_product_id;
      assert.ok(resellerProductId);
      assert.equal(Number(listJson.selling_price), 120000);
      assert.equal(Number(listJson.split?.platformFee || 0), 0);

      // Verify storefront API exposes all 4 gateways from Shop A even though Shop B has 0 gateways & 0 Core
      const storeBRes = await storesSlugApi.onRequestGet(
        makeCtx(makeJsonReq(`${ORIGIN}/api/stores/shop-b-81?product_id=${resellerProductId}`, 'GET'), env, {
          slug: 'shop-b-81',
        })
      );
      assert.equal(storeBRes.status, 200);
      const storeBJson: any = await storeBRes.json();
      assert.equal(storeBJson.store.affiliate_direct_settlement_enabled, true);
      assert.equal(storeBJson.store.platform_wallet_enabled, false);
      assert.equal(storeBJson.store.payee_seller_id, 'shop_81_a');
      const affGw = storeBJson.store.affiliate_listing_gateways?.[resellerProductId];
      assert.ok(affGw, 'Storefront must return affiliate_listing_gateways entry');
      assert.equal(affGw.payee_seller_id, 'shop_81_a');
      assert.equal(affGw.affiliate_settlement_mode, 'SUPPLIER_DIRECT');
      assert.equal(affGw.seller_qr_available, true);
      assert.equal(affGw.seller_momo_available, true);
      assert.equal(affGw.seller_crypto_available, true);
      assert.equal(affGw.seller_alipay_available, true);
    });

    await step('1. SUPPLIER_DIRECT checkout + 4 direct gateways (SePay, MoMo, Crypto, Alipay) -> 0% fee, AUTO_VAULT, OWED ledger & retry idempotency', async () => {
      const splitCheck = computeDirectAffiliateSplit({
        sellingPriceVnd: 120000,
        wholesalePriceVnd: 90000,
        commissionRatePct: 0,
        platformWalletEnabled: false,
      });
      assert.equal(splitCheck.platformFeeVnd, 0);
      assert.equal(splitCheck.supplierPayoutVnd, 90000);
      assert.equal(splitCheck.resellerPayoutVnd, 30000);
      assert.equal(splitCheck.supplierPayoutVnd + splitCheck.resellerPayoutVnd, 120000);

      // Helper to verify order settlement & zero Core custody invariants
      const verifySettledOrder = (childId: string, expectedChannel: string) => {
        const ord = rawSqlite.prepare('SELECT * FROM seller_orders WHERE id = ?').get(childId) as any;
        assert.equal(ord.status, 'PAID');
        assert.equal(ord.payment_channel, expectedChannel);
        assert.equal(ord.gateway_payee_seller_id, 'shop_81_a');
        assert.equal(ord.affiliate_settlement_mode, 'SUPPLIER_DIRECT');
        assert.equal(Number(ord.gateway_fee_core || 0), 0);
        assert.equal(Number(ord.direct_fee_core || 0), 0);
        assert.ok(String(ord.delivered_code || '').startsWith('S81A-CODE-'), `Must deliver Shop A vault code, got ${ord.delivered_code}`);

        const sasRows = rawSqlite.prepare('SELECT * FROM seller_affiliate_settlements WHERE order_id = ?').all(childId) as any[];
        assert.equal(sasRows.length, 1, 'Must insert exactly 1 settlement row per order');
        const sas = sasRows[0];
        assert.equal(sas.debtor_seller_id, 'shop_81_a');
        assert.equal(sas.creditor_seller_id, 'shop_81_b');
        assert.equal(sas.settlement_mode, 'SUPPLIER_DIRECT');
        assert.equal(sas.status, 'OWED');
        assert.equal(Number(sas.gross_amount_vnd), 120000);
        assert.equal(Number(sas.settlement_amount_vnd), 30000);
        supplierSettlementIds.push(sas.id);

        // Zero Core balance required/touched
        for (const sid of ['shop_81_a', 'shop_81_b']) {
          const s = rawSqlite.prepare('SELECT pending_balance_core, available_balance_core, withdrawn_balance_core FROM sellers WHERE id = ?').get(sid) as any;
          assert.equal(Number(s.pending_balance_core), 0);
          assert.equal(Number(s.available_balance_core), 0);
          assert.equal(Number(s.withdrawn_balance_core), 0);
        }
        const mB = rawSqlite.prepare("SELECT balance FROM members WHERE id = 'usr_81_res'").get() as any;
        const mBuy = rawSqlite.prepare("SELECT balance FROM members WHERE id = 'usr_81_buyer'").get() as any;
        assert.equal(Number(mB.balance), 0);
        assert.equal(Number(mBuy.balance), 0);
        return sas;
      };

      // 1A. SePay Direct (Shop A) + webhook retry idempotency
      const sepayOrder: any = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'QR' }, buyerToken),
            env
          )
        )
      ).json();
      assert.equal(sepayOrder.success, true);
      assert.equal(sepayOrder.shop_groups[0].payee_seller_id, 'shop_81_a');
      assert.equal(sepayOrder.child_orders[0].gateway_payee_seller_id, 'shop_81_a');

      const sepayInit: any = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${sepayOrder.parent_order.id}/gateway-init`, 'POST', { gateway: 'SEPAY_QR', seller_id: 'shop_81_a' }, buyerToken),
            env,
            { id: sepayOrder.parent_order.id }
          )
        )
      ).json();
      assert.equal(sepayInit.success, true);
      assert.equal(sepayInit.payee_seller_id, 'shop_81_a');

      const sepayWhPayload = {
        id: 'tx_sepay_81_1',
        gateway: 'MBBank',
        accountNumber: '0988000111',
        transferAmount: 120000,
        transferType: 'in',
        content: sepayInit.qr_content,
      };
      const whSepay1 = await sellerSepayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/sepay/seller/shop_81_a`, 'POST', sepayWhPayload, undefined, {
            Authorization: `Apikey ${sepayKeyShopA}`,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whSepay1.status, 200);
      verifySettledOrder(sepayOrder.child_orders[0].id, 'DIRECT_SEPAY');

      // Retry exact same SePay webhook + second distinct tx_id for already-settled order -> idempotent, NO double debt
      const whSepayRetrySame = await sellerSepayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/sepay/seller/shop_81_a`, 'POST', sepayWhPayload, undefined, {
            Authorization: `Apikey ${sepayKeyShopA}`,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whSepayRetrySame.status, 200);
      assert.equal(((await whSepayRetrySame.json()) as any).status, 'DUPLICATE_IDEMPOTENT');

      const whSepayRetryNewTx = await sellerSepayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/sepay/seller/shop_81_a`, 'POST', { ...sepayWhPayload, id: 'tx_sepay_81_1_dup' }, undefined, {
            Authorization: `Apikey ${sepayKeyShopA}`,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whSepayRetryNewTx.status, 200);
      assert.equal(
        (rawSqlite.prepare('SELECT COUNT(*) AS c FROM seller_affiliate_settlements WHERE order_id = ?').get(sepayOrder.child_orders[0].id) as any).c,
        1
      );
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        30000
      );

      // 1B. MoMo Direct (Shop A) + retry idempotency
      const momoOrder: any = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'MOMO' }, buyerToken),
            env
          )
        )
      ).json();
      assert.equal(momoOrder.success, true);
      const momoInitRes = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${momoOrder.parent_order.id}/gateway-init`, 'POST', { gateway: 'MOMO', seller_id: 'shop_81_a' }, buyerToken),
          env,
          { id: momoOrder.parent_order.id }
        )
      );
      assert.equal(momoInitRes.status, 200);
      const momoInit: any = await momoInitRes.json();
      assert.equal(momoInit.seller_id, 'shop_81_a');

      const momoIpnBase = {
        accessKey: momoAccessA,
        amount: 120000,
        extraData: '',
        message: 'Successful.',
        orderId: momoInit.order_ref,
        orderInfo: 'Affiliate order MoMo',
        orderType: 'momo_wallet',
        partnerCode: momoPartnerA,
        payType: 'qr',
        requestId: momoInit.request_id || 'req_momo_81',
        responseTime: Date.now(),
        resultCode: 0,
        transId: 8100001,
      };
      const momoSig = await momoHmacSha256Hex(buildMomoIpnRawSignature(momoIpnBase), momoSecretA);
      const momoWhPayload = { ...momoIpnBase, signature: momoSig };
      const whMomo1 = await sellerMomoWebhookApi.onRequestPost(
        makeCtx(makeJsonReq(`${ORIGIN}/api/webhooks/momo/seller/shop_81_a`, 'POST', momoWhPayload), env, { sellerId: 'shop_81_a' })
      );
      assert.equal(whMomo1.status, 200);
      verifySettledOrder(momoOrder.child_orders[0].id, 'DIRECT_MOMO');

      const whMomoRetry = await sellerMomoWebhookApi.onRequestPost(
        makeCtx(makeJsonReq(`${ORIGIN}/api/webhooks/momo/seller/shop_81_a`, 'POST', momoWhPayload), env, { sellerId: 'shop_81_a' })
      );
      assert.equal(whMomoRetry.status, 200);
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        60000
      );

      // 1C. Crypto Direct (Shop A) + retry idempotency
      const cryptoOrder: any = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'CRYPTO' }, buyerToken),
            env
          )
        )
      ).json();
      assert.equal(cryptoOrder.success, true);
      const cryptoInitRes = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${cryptoOrder.parent_order.id}/gateway-init`, 'POST', { gateway: 'CRYPTO', seller_id: 'shop_81_a' }, buyerToken),
          env,
          { id: cryptoOrder.parent_order.id }
        )
      );
      assert.equal(cryptoInitRes.status, 200);
      const cryptoInit: any = await cryptoInitRes.json();
      assert.equal(cryptoInit.seller_id, 'shop_81_a');

      const cryptoPayloadObj = {
        payment_id: 'np_pay_81_001',
        payment_status: 'finished',
        order_id: cryptoInit.order_ref,
        price_amount: Number(cryptoInit.amount_foreign),
        price_currency: 'usd',
        pay_amount: Number(cryptoInit.amount_foreign),
        actually_paid: Number(cryptoInit.amount_foreign),
        pay_currency: 'usdttrc20',
      };
      const cryptoSig = await hmacSha512Hex(canonicalSortJsonString(cryptoPayloadObj), cryptoIpnSecretA);
      const whCrypto1 = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/crypto/seller/shop_81_a`, 'POST', JSON.stringify(cryptoPayloadObj), undefined, {
            'x-nowpayments-sig': cryptoSig,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whCrypto1.status, 200);
      verifySettledOrder(cryptoOrder.child_orders[0].id, 'DIRECT_CRYPTO');

      const whCryptoRetry = await sellerCryptoWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/crypto/seller/shop_81_a`, 'POST', JSON.stringify(cryptoPayloadObj), undefined, {
            'x-nowpayments-sig': cryptoSig,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whCryptoRetry.status, 200);
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        90000
      );

      // 1D. Alipay Direct (Shop A) + retry idempotency
      const alipayOrder: any = await (
        await multiApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'ALIPAY' }, buyerToken),
            env
          )
        )
      ).json();
      assert.equal(alipayOrder.success, true);
      const alipayInitRes = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${alipayOrder.parent_order.id}/gateway-init`, 'POST', { gateway: 'ALIPAY', seller_id: 'shop_81_a' }, buyerToken),
          env,
          { id: alipayOrder.parent_order.id }
        )
      );
      assert.equal(alipayInitRes.status, 200);
      const alipayInit: any = await alipayInitRes.json();
      assert.equal(alipayInit.seller_id, 'shop_81_a');

      const nowTs = Math.floor(Date.now() / 1000);
      const alipayBody = JSON.stringify({
        id: 'evt_stripe_81_1',
        type: 'checkout.session.completed',
        data: {
          object: {
            id: 'cs_81_pay_1',
            payment_intent: 'pi_81_pay_1',
            payment_status: 'paid',
            client_reference_id: alipayInit.order_ref,
            currency: 'cny',
            amount_total: alipayInit.amount_minor,
          },
        },
      });
      const alipaySig = await alipayHmacSha256Hex(`${nowTs}.${alipayBody}`, stripeWhSecretA);
      const whAlipay1 = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/alipay/seller/shop_81_a`, 'POST', alipayBody, undefined, {
            'stripe-signature': `t=${nowTs},v1=${alipaySig}`,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whAlipay1.status, 200);
      verifySettledOrder(alipayOrder.child_orders[0].id, 'DIRECT_ALIPAY');

      const whAlipayRetry = await sellerAlipayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/webhooks/alipay/seller/shop_81_a`, 'POST', alipayBody, undefined, {
            'stripe-signature': `t=${nowTs},v1=${alipaySig}`,
          }),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(whAlipayRetry.status, 200);
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        120000
      );
    });

    await step('2. Mixed cart splits cleanly into 2 shop_groups keyed by payee_seller_id in multi & multi/[id] and gateway-init accepts payee seller_id', async () => {
      // Enable Shop B's own SePay + MoMo gateways and add Shop B's own digital product
      const rotB = await sepayRotateApi.onRequestPost(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/sepay/rotate-key`, 'POST', {}, sellerBToken), env)
      );
      assert.equal(rotB.status, 200);
      sepayKeyShopB = ((await rotB.json()) as any).one_time_webhook_key;

      const putSepayB = await sepayConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/sepay`,
            'PUT',
            {
              bank_name: 'Vietcombank',
              account_number: '0977000222',
              account_holder: 'SHOP B RESELLER',
              payment_prefix: 'SHB',
              is_enabled: true,
            },
            sellerBToken
          ),
          env
        )
      );
      assert.equal(putSepayB.status, 200);

      const putMomoB = await momoConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/momo`,
            'PUT',
            {
              partner_code: momoPartnerB,
              access_key: momoAccessB,
              secret_key: momoSecretB,
              environment: 'sandbox',
              is_active: true,
            },
            sellerBToken
          ),
          env
        )
      );
      assert.equal(putMomoB.status, 200);

      await db
        .prepare(`
          INSERT INTO seller_products (
            id, seller_id, game_slug, game_name, name, cover_url, description,
            price_core, product_type, delivery_type, fulfillment_mode, status,
            created_at, updated_at
          ) VALUES (
            'prod_81_own_b', 'shop_81_b', 'steam', 'Steam', 'Shop B Own Digital Item',
            'https://universal-mall-shop.pages.dev/logo.webp', 'Own item',
            80000, 'digital', 'AUTO', 'AUTO_VAULT', 'APPROVED',
            datetime('now'), datetime('now')
          )
        `)
        .run();
      await seedVaultCodes(db, 'shop_81_b', 'prod_81_own_b', 'S81B', 6);

      const mixedRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller-orders/multi`,
            'POST',
            {
              items: [
                { product_id: 'prod_81_own_b', quantity: 1 },
                { product_id: resellerProductId, quantity: 1 },
              ],
            },
            buyerToken
          ),
          env
        )
      );
      assert.equal(mixedRes.status, 200);
      const mixedJson: any = await mixedRes.json();
      assert.equal(mixedJson.shop_groups.length, 2, 'Mixed cart must split into 2 shop_groups keyed by payee_seller_id');

      const grpB = mixedJson.shop_groups.find((g: any) => g.payee_seller_id === 'shop_81_b');
      const grpA = mixedJson.shop_groups.find((g: any) => g.payee_seller_id === 'shop_81_a');
      assert.ok(grpB && grpA);
      assert.equal(Number(grpB.total_amount), 80000);
      assert.equal(Number(grpA.total_amount), 120000);
      assert.equal(grpA.affiliate_settlement_mode, 'SUPPLIER_DIRECT');
      assert.equal(grpA.available_gateways.crypto, true);

      // GET /api/seller-orders/multi/[id] preserves exact 2 payee-keyed shop_groups
      const getMixedRes = await multiIdApi.onRequestGet(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${mixedJson.parent_order.id}`, 'GET', undefined, buyerToken), env, {
          id: mixedJson.parent_order.id,
        })
      );
      assert.equal(getMixedRes.status, 200);
      const getMixedJson: any = await getMixedRes.json();
      assert.equal(getMixedJson.shop_groups.length, 2);
      assert.ok(getMixedJson.shop_groups.some((g: any) => g.payee_seller_id === 'shop_81_a' && g.total_amount === 120000));
      assert.ok(getMixedJson.shop_groups.some((g: any) => g.payee_seller_id === 'shop_81_b' && g.total_amount === 80000));

      // Omitting seller_id on mixed payee cart -> 400 SELLER_ID_REQUIRED
      const missingSellerInit = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${mixedJson.parent_order.id}/gateway-init`, 'POST', { gateway: 'SEPAY_QR' }, buyerToken),
          env,
          { id: mixedJson.parent_order.id }
        )
      );
      assert.equal(missingSellerInit.status, 400);
      assert.equal(((await missingSellerInit.json()) as any).code, 'SELLER_ID_REQUIRED');

      // Explicit seller_id = shop_81_a accepted for affiliate group
      const initAffGroup = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller-orders/multi/${mixedJson.parent_order.id}/gateway-init`,
            'POST',
            { gateway: 'SEPAY_QR', seller_id: 'shop_81_a' },
            buyerToken
          ),
          env,
          { id: mixedJson.parent_order.id }
        )
      );
      assert.equal(initAffGroup.status, 200);
      assert.equal(((await initAffGroup.json()) as any).payee_seller_id, 'shop_81_a');

      // Explicit seller_id = shop_81_b accepted for own product group
      const initOwnGroup = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller-orders/multi/${mixedJson.parent_order.id}/gateway-init`,
            'POST',
            { gateway: 'SEPAY_QR', seller_id: 'shop_81_b' },
            buyerToken
          ),
          env,
          { id: mixedJson.parent_order.id }
        )
      );
      assert.equal(initOwnGroup.status, 200);
      assert.equal(((await initOwnGroup.json()) as any).payee_seller_id, 'shop_81_b');

      // Cancel this pending mixed order cleanly so buyer doesn't accumulate pending orders
      rawSqlite.prepare("UPDATE seller_orders SET status = 'CANCELLED' WHERE parent_order_id = ?").run(mixedJson.parent_order.id);
      rawSqlite.prepare("UPDATE seller_parent_orders SET status = 'CANCELLED' WHERE id = ?").run(mixedJson.parent_order.id);
      rawSqlite.prepare("UPDATE seller_codes SET status = 'IN_STOCK', order_id = NULL WHERE status = 'RESERVED'").run();
    });

    await step('3. RESELLER_DIRECT opt-in, atomic credit reservation, 409 limit exceeded, expiry release & paid settlement without double debt', async () => {
      // Supplier A switches partnership to RESELLER_DIRECT with limit 150,000 VND (each unit reserves 90,000 wholesale)
      const patchRes = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/partners/${partnershipId}`,
          'PATCH',
          { settlement_mode: 'RESELLER_DIRECT', reseller_credit_limit_vnd: 150000 },
          sellerAToken
        ),
        env,
        workerCtx
      );
      assert.equal(patchRes.status, 200);
      const patchJson: any = await patchRes.json();
      assert.equal(patchJson.partnership.settlement_mode, 'RESELLER_DIRECT');
      assert.equal(Number(patchJson.partnership.reseller_credit_limit_vnd), 150000);

      // Order 1 (reserves 90,000 <= 150,000) -> succeeds
      const rdOrd1Res = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }] }, buyerToken),
          env
        )
      );
      assert.equal(rdOrd1Res.status, 200);
      const rdOrd1: any = await rdOrd1Res.json();
      const rdChild1 = rdOrd1.child_orders[0];
      assert.equal(rdChild1.gateway_payee_seller_id, 'shop_81_b');
      assert.equal(rdChild1.affiliate_settlement_mode, 'RESELLER_DIRECT');
      assert.equal(Number(rdChild1.affiliate_credit_reserved_vnd), 90000);

      const pAfter1 = rawSqlite.prepare('SELECT open_reseller_debt_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any;
      assert.equal(Number(pAfter1.open_reseller_debt_vnd), 90000);

      // Order 2 (90,000 + 90,000 = 180,000 > 150,000) -> 409 AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED
      const rdOrd2FailRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }] }, buyerToken),
          env
        )
      );
      assert.equal(rdOrd2FailRes.status, 409);
      assert.equal(((await rdOrd2FailRes.json()) as any).code, 'AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED');
      const pAfterFail = rawSqlite.prepare('SELECT open_reseller_debt_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any;
      assert.equal(Number(pAfterFail.open_reseller_debt_vnd), 90000);

      // Expire Order 1 -> atomically releases open_reseller_debt_vnd -> 0 & zeroes affiliate_credit_reserved_vnd -> 0
      rawSqlite.prepare("UPDATE seller_orders SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(rdChild1.id);
      rawSqlite.prepare("UPDATE seller_parent_orders SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").run(rdOrd1.parent_order.id);
      const expiredCount = await checkAndExpireSellerOrdersD1(db, rdChild1.id);
      assert.equal(expiredCount, 1);

      const pAfterExp = rawSqlite.prepare('SELECT open_reseller_debt_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any;
      const ord1AfterExp = rawSqlite.prepare('SELECT status, affiliate_credit_reserved_vnd FROM seller_orders WHERE id = ?').get(rdChild1.id) as any;
      assert.equal(Number(pAfterExp.open_reseller_debt_vnd), 0);
      assert.equal(ord1AfterExp.status, 'EXPIRED');
      assert.equal(Number(ord1AfterExp.affiliate_credit_reserved_vnd), 0);

      // Idempotent expiry re-run does not underflow or mutate
      assert.equal(await checkAndExpireSellerOrdersD1(db, rdChild1.id), 0);

      // Order 3 succeeds and settles via Shop B's MoMo gateway WITHOUT double-incrementing open_reseller_debt_vnd
      const rdOrd3Res = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller-orders/multi`,
            'POST',
            { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'MOMO' },
            buyerToken
          ),
          env
        )
      );
      assert.equal(rdOrd3Res.status, 200);
      const rdOrd3: any = await rdOrd3Res.json();
      assert.equal(rdOrd3.shop_groups[0].payee_seller_id, 'shop_81_b');

      const rdInitRes = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${rdOrd3.parent_order.id}/gateway-init`, 'POST', { gateway: 'MOMO', seller_id: 'shop_81_b' }, buyerToken),
          env,
          { id: rdOrd3.parent_order.id }
        )
      );
      assert.equal(rdInitRes.status, 200);
      const rdInit: any = await rdInitRes.json();
      assert.equal(rdInit.seller_id, 'shop_81_b');

      const momoIpnBBase = {
        accessKey: momoAccessB,
        amount: 120000,
        extraData: '',
        message: 'Successful.',
        orderId: rdInit.order_ref,
        orderInfo: 'Reseller direct order',
        orderType: 'momo_wallet',
        partnerCode: momoPartnerB,
        payType: 'qr',
        requestId: rdInit.request_id || 'req_momo_81b',
        responseTime: Date.now(),
        resultCode: 0,
        transId: 8100002,
      };
      const momoSigB = await momoHmacSha256Hex(buildMomoIpnRawSignature(momoIpnBBase), momoSecretB);
      const whB = await sellerMomoWebhookApi.onRequestPost(
        makeCtx(makeJsonReq(`${ORIGIN}/api/webhooks/momo/seller/shop_81_b`, 'POST', { ...momoIpnBBase, signature: momoSigB }), env, {
          sellerId: 'shop_81_b',
        })
      );
      assert.equal(whB.status, 200);

      // Debt must remain 90,000 (reserved at checkout, NOT double-incremented on settlement!)
      const pAfterSettle = rawSqlite.prepare('SELECT open_reseller_debt_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any;
      assert.equal(Number(pAfterSettle.open_reseller_debt_vnd), 90000);

      const rdSas = rawSqlite.prepare('SELECT * FROM seller_affiliate_settlements WHERE order_id = ?').get(rdOrd3.child_orders[0].id) as any;
      assert.ok(rdSas);
      assert.equal(rdSas.settlement_mode, 'RESELLER_DIRECT');
      assert.equal(rdSas.debtor_seller_id, 'shop_81_b');
      assert.equal(rdSas.creditor_seller_id, 'shop_81_a');
      assert.equal(Number(rdSas.settlement_amount_vnd), 90000);
      assert.equal(rdSas.status, 'OWED');
      settlementIdResellerDirect = rdSas.id;

      // Verify GET /api/seller/affiliate/orders exposes settlement join cleanly
      const affOrdersRes = await affOrdersApi.onRequestGet(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/orders?role=reseller`, 'GET', undefined, sellerBToken), env)
      );
      assert.equal(affOrdersRes.status, 200);
      const affOrdersJson: any = await affOrdersRes.json();
      const matchedAffOrd = affOrdersJson.orders.find((o: any) => o.id === rdOrd3.child_orders[0].id);
      assert.equal(matchedAffOrd.settlement_id, settlementIdResellerDirect);
      assert.equal(matchedAffOrd.settlement_status, 'OWED');
      assert.equal(matchedAffOrd.affiliate_settlement_mode, 'RESELLER_DIRECT');
    });

    await step('4. 2-way settlement RBAC + ledger decrement (mark-paid, confirm, non-participant 403, Admin void)', async () => {
      // Unauthenticated -> 401
      const unauthGet = await workerEntry.fetch(makeJsonReq(`${ORIGIN}/api/seller/affiliate/settlements`, 'GET'), env, workerCtx);
      assert.equal(unauthGet.status, 401);

      // Debtor (Shop B) reads settlements via _worker
      const listB = await workerEntry.fetch(
        makeJsonReq(`${ORIGIN}/api/seller/affiliate/settlements?role=debtor`, 'GET', undefined, sellerBToken),
        env,
        workerCtx
      );
      assert.equal(listB.status, 200);
      const listBJson: any = await listB.json();
      assert.equal(Number(listBJson.summary.total_i_owe_vnd), 90000);

      // Non-participant (Shop C) calling mark-paid / confirm / dispute -> 403
      for (const action of ['mark-paid', 'confirm', 'dispute']) {
        const resC = await workerEntry.fetch(
          makeJsonReq(
            `${ORIGIN}/api/seller/affiliate/settlements/${settlementIdResellerDirect}/${action}`,
            'POST',
            { payment_reference: 'REF-C', reason: 'intrude' },
            sellerCToken
          ),
          env,
          workerCtx
        );
        assert.equal(resC.status, 403, `Outsider C must get 403 on ${action}`);
      }

      // Creditor (Shop A) calling mark-paid on RESELLER_DIRECT -> 403
      const creditorMark = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/settlements/${settlementIdResellerDirect}/mark-paid`,
          'POST',
          { payment_reference: 'REF-WRONG' },
          sellerAToken
        ),
        env,
        workerCtx
      );
      assert.equal(creditorMark.status, 403);

      // Debtor (Shop B) calls mark-paid -> 200 MARKED_PAID
      const markRes = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/settlements/${settlementIdResellerDirect}/mark-paid`,
          'POST',
          { payment_reference: 'VCB-TX-81001', payment_note: 'Da chuyen khoan gia si' },
          sellerBToken
        ),
        env,
        workerCtx
      );
      assert.equal(markRes.status, 200);
      assert.equal(((await markRes.json()) as any).settlement.status, 'MARKED_PAID');

      // Debtor (Shop B) calling confirm -> 403
      const debtorConfirm = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/settlements/${settlementIdResellerDirect}/confirm`,
          'POST',
          { note: 'self-confirm attempt' },
          sellerBToken
        ),
        env,
        workerCtx
      );
      assert.equal(debtorConfirm.status, 403);

      // Creditor (Shop A) calls confirm -> 200 CONFIRMED & open_reseller_debt_vnd decrements 90,000 -> 0
      const confirmRes = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/settlements/${settlementIdResellerDirect}/confirm`,
          'POST',
          { note: 'Da nhan du tien hang' },
          sellerAToken
        ),
        env,
        workerCtx
      );
      assert.equal(confirmRes.status, 200);
      assert.equal(((await confirmRes.json()) as any).settlement.status, 'CONFIRMED');
      const pAfterConfirm = rawSqlite.prepare('SELECT open_reseller_debt_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any;
      assert.equal(Number(pAfterConfirm.open_reseller_debt_vnd), 0);

      // Confirm one SUPPLIER_DIRECT settlement (Shop A debtor -> Shop B creditor): open_supplier_commission_owed_vnd 120,000 -> 90,000
      const supSid1 = supplierSettlementIds[0];
      assert.equal(
        (await handleSellerAffiliateSettlementsRequest(
          makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/settlements/${supSid1}/mark-paid`, 'POST', { payment_reference: 'MB-8101' }, sellerAToken), env),
          [supSid1, 'mark-paid']
        )).status,
        200
      );
      assert.equal(
        (await handleSellerAffiliateSettlementsRequest(
          makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/settlements/${supSid1}/confirm`, 'POST', { note: 'OK' }, sellerBToken), env),
          [supSid1, 'confirm']
        )).status,
        200
      );
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        90000
      );

      // Dispute + Admin Void on remaining SUPPLIER_DIRECT settlements -> atomically releases open_supplier_commission_owed_vnd to 0
      const supSid2 = supplierSettlementIds[1];
      const dispRes = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/settlements/${supSid2}/dispute`,
          'POST',
          { reason: 'Sai so tien doi soat' },
          sellerBToken
        ),
        env,
        workerCtx
      );
      assert.equal(dispRes.status, 200);
      assert.equal(((await dispRes.json()) as any).settlement.status, 'DISPUTED');

      for (const sid of [supSid2, supplierSettlementIds[2], supplierSettlementIds[3]]) {
        const voidRes = await workerEntry.fetch(
          makeJsonReq(
            `${ORIGIN}/api/admin/affiliate/settlements/${sid}/void`,
            'POST',
            { reason: 'Admin void test release' },
            adminToken
          ),
          env,
          workerCtx
        );
        assert.equal(voidRes.status, 200);
        assert.equal(((await voidRes.json()) as any).settlement.status, 'VOIDED');
      }
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        0
      );
    });

    await step('5. Admin kill-switch affiliate_direct_settlement_enabled = false fail-closes checkout, listing/resell/request & gateway-init (403)', async () => {
      // Create a pending affiliate order first so we can test gateway-init 403 after kill-switch
      const pendingOrderRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }] }, buyerToken),
          env
        )
      );
      assert.equal(pendingOrderRes.status, 200);
      const pendingOrder: any = await pendingOrderRes.json();

      // Admin turns OFF affiliate_direct_settlement_enabled via POST /api/admin/affiliate/config (while platform_wallet_enabled = false)
      const cfgOffRes = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/admin/affiliate/config`,
          'POST',
          { affiliate_direct_settlement_enabled: false },
          adminToken
        ),
        env,
        workerCtx
      );
      assert.equal(cfgOffRes.status, 200);
      assert.equal(((await cfgOffRes.json()) as any).affiliate_direct_settlement_enabled, false);

      const pCfgRes = await portalConfigApi.onRequestGet(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/portal-config`, 'GET'), env)
      );
      assert.equal(pCfgRes.status, 200);
      assert.equal(((await pCfgRes.json()) as any).portal_config.affiliate_direct_settlement_enabled, false);

      // Checkout -> 403
      const chkOff = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }] }, buyerToken),
          env
        )
      );
      assert.equal(chkOff.status, 403);
      assert.equal(((await chkOff.json()) as any).code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');

      // gateway-init on existing pending affiliate order -> 403
      const gwInitOff = await gatewayInitApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${pendingOrder.parent_order.id}/gateway-init`, 'POST', { gateway: 'SEPAY_QR', seller_id: 'shop_81_b' }, buyerToken),
          env,
          { id: pendingOrder.parent_order.id }
        )
      );
      assert.equal(gwInitOff.status, 403);
      assert.equal(((await gwInitOff.json()) as any).code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');

      // Listing POST/PUT, Resell PUT, Requests POST/approve -> all 403
      const gatedCalls: Array<Promise<Response>> = [
        affListingsApi.onRequestPost(
          makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/listings`, 'POST', {}, sellerBToken), env)
        ) as Promise<Response>,
        affListingIdApi.onRequestPut(
          makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/listings/any`, 'PUT', {}, sellerBToken), env, { id: 'any' })
        ) as Promise<Response>,
        resellApi.onRequestPut(
          makeCtx(
            makeJsonReq(
              `${ORIGIN}/api/seller/products/prod_81_sup_a/resell`,
              'PUT',
              { resell_enabled: true, resell_discount_pct: 10, resell_commission_pct: 0, resell_map_price: 110000 },
              sellerAToken
            ),
            env,
            { id: 'prod_81_sup_a' }
          )
        ) as Promise<Response>,
        affRequestsApi.onRequestPost(
          makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/requests`, 'POST', { supplier_seller_id: 'shop_81_a' }, sellerCToken), env)
        ) as Promise<Response>,
        affApproveApi.onRequestPost(
          makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/requests/${partnershipId}/approve`, 'POST', {}, sellerAToken), env, { id: partnershipId })
        ) as Promise<Response>,
      ];
      for (const p of gatedCalls) {
        const r = await p;
        assert.equal(r.status, 403);
        const j: any = await r.json();
        assert.equal(j.code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');
      }

      // Restore kill-switch back to true & expire pending order cleanly
      const cfgOnRes = await handleAdminAffiliateRequest(
        makeCtx(makeJsonReq(`${ORIGIN}/api/admin/affiliate/config`, 'POST', { affiliate_direct_settlement_enabled: true }, adminToken), env),
        ['config']
      );
      assert.equal(cfgOnRes.status, 200);
      rawSqlite.prepare("UPDATE seller_orders SET expires_at = '2020-01-01T00:00:00.000Z' WHERE parent_order_id = ?").run(pendingOrder.parent_order.id);
      await checkAndExpireSellerOrdersD1(db, pendingOrder.parent_order.id);
    });

    await step('6. Guards: non-supplier PATCH -> 403, settlement_paused -> 409, unauth settlements -> 401, anti-self & anti-multi-tier + Top Layer modal check', async () => {
      // Non-supplier (Reseller B & Outsider C) calling PATCH /partners/:id -> 403
      for (const tok of [sellerBToken, sellerCToken]) {
        const nonSupPatch = await affPartnerIdApi.onRequestPatch(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller/affiliate/partners/${partnershipId}`, 'PATCH', { settlement_mode: 'SUPPLIER_DIRECT' }, tok),
            env,
            { id: partnershipId }
          )
        );
        assert.equal(nonSupPatch.status, 403);
      }

      // Admin pauses partnership settlement -> 409 AFFILIATE_SETTLEMENT_PAUSED on checkout
      const pauseRes = await workerEntry.fetch(
        makeJsonReq(`${ORIGIN}/api/admin/affiliate/partners/${partnershipId}/pause`, 'POST', { settlement_paused: true }, adminToken),
        env,
        workerCtx
      );
      assert.equal(pauseRes.status, 200);

      const pausedChk = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }] }, buyerToken),
          env
        )
      );
      assert.equal(pausedChk.status, 409);
      assert.equal(((await pausedChk.json()) as any).code, 'AFFILIATE_SETTLEMENT_PAUSED');

      // Resume settlement_paused -> partners GET reflects flag
      const resumeRes = await workerEntry.fetch(
        makeJsonReq(`${ORIGIN}/api/admin/affiliate/partners/${partnershipId}/pause`, 'POST', { settlement_paused: false }, adminToken),
        env,
        workerCtx
      );
      assert.equal(resumeRes.status, 200);
      const partnersRes = await affPartnersApi.onRequestGet(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/partners`, 'GET', undefined, sellerAToken), env)
      );
      assert.equal(partnersRes.status, 200);
      const supPartners = ((await partnersRes.json()) as any).partners || [];
      assert.equal(supPartners.length, 1);
      assert.equal(Number(supPartners[0].settlement_paused), 0);

      // Unauthenticated settlements -> 401
      const unauthS = await handleSellerAffiliateSettlementsRequest(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/settlements`, 'GET'), env),
        []
      );
      assert.equal(unauthS.status, 401);

      // Anti-self-partnership (A -> A) stays blocked (400)
      const selfReq = await affRequestsApi.onRequestPost(
        makeCtx(makeJsonReq(`${ORIGIN}/api/seller/affiliate/requests`, 'POST', { supplier_seller_id: 'shop_81_a' }, sellerAToken), env)
      );
      assert.equal(selfReq.status, 400);

      // Anti-multi-tier (reseller trying to resell an affiliate product A -> B -> C) stays blocked (400 MULTI_TIER_RESELL_FORBIDDEN)
      const multiTierRes = await resellApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/products/${resellerProductId}/resell`,
            'PUT',
            { resell_enabled: true, resell_discount_pct: 5, resell_commission_pct: 5, resell_map_price: 120000 },
            sellerBToken
          ),
          env,
          { id: resellerProductId }
        )
      );
      assert.equal(multiTierRes.status, 400);
      assert.equal(((await multiTierRes.json()) as any).code, 'MULTI_TIER_RESELL_FORBIDDEN');

      // Top-Layer <dialog> + showModal() + focus restoration verification on AccessibleModalShell & affiliate modals
      const modalShellSrc = fs.readFileSync(
        path.join(process.cwd(), 'src', 'components', 'ui', 'AccessibleModalShell.tsx'),
        'utf8'
      );
      assert.ok(modalShellSrc.includes('<dialog'), 'AccessibleModalShell must render native <dialog>');
      assert.ok(modalShellSrc.includes('dialog.showModal()'), 'AccessibleModalShell must invoke showModal() Top Layer');
      assert.ok(modalShellSrc.includes('prevFocusedRef.current') && modalShellSrc.includes('invoker.focus'), 'AccessibleModalShell must restore focus on close');

      for (const uiFile of [
        'src/components/seller/SellerAffiliateManager.tsx',
        'src/admin/modules/InterShopAffiliateModule.tsx',
      ]) {
        const src = fs.readFileSync(path.join(process.cwd(), uiFile), 'utf8');
        assert.ok(src.includes('<AccessibleModalShell'), `${uiFile} must render modals via AccessibleModalShell`);
        assert.ok(!/window\.(confirm|prompt|alert)\s*\(/.test(src), `${uiFile} must not use native window.confirm/prompt/alert`);
      }
    });

    await step('7. Verifier regressions: verify-sepay, sepay/transactions/:txId/resolve (DELIVER_ORDER) on SUPPLIER_DIRECT & P2 wallet-flip / headroom parity', async () => {
      // Ensure partnership is SUPPLIER_DIRECT, active, and starts with 0 open supplier debt
      const resetPatch = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/affiliate/partners/${partnershipId}`,
          'PATCH',
          { settlement_mode: 'SUPPLIER_DIRECT', settlement_paused: false },
          sellerAToken
        ),
        env,
        workerCtx
      );
      assert.equal(resetPatch.status, 200);
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        0
      );

      // Save SePay API Token on Shop A only (Shop B has NO SePay API token)
      const putSepayTokA = await sepayConfigApi.onRequestPut(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/seller/sepay`,
            'PUT',
            {
              bank_name: 'MBBank',
              account_number: '0988000111',
              account_holder: 'SHOP A SUPPLIER',
              payment_prefix: 'SHA',
              api_token: 'synthetic_sepay_api_tok_81a_0001',
              is_enabled: true,
            },
            sellerAToken
          ),
          env
        )
      );
      assert.equal(putSepayTokA.status, 200);

      // 7A. verify-sepay routes to gateway_payee_seller_id = shop_81_a for SUPPLIER_DIRECT
      const pollOrdRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'QR' }, buyerToken),
          env
        )
      );
      assert.equal(pollOrdRes.status, 200);
      const pollOrd: any = await pollOrdRes.json();
      const pollInit: any = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${pollOrd.parent_order.id}/gateway-init`, 'POST', { gateway: 'SEPAY_QR', seller_id: 'shop_81_a' }, buyerToken),
            env,
            { id: pollOrd.parent_order.id }
          )
        )
      ).json();
      assert.equal(pollInit.payee_seller_id, 'shop_81_a');

      sepayPollQueue.length = 0;
      sepayPollQueue.push({
        id: 'tx_poll_81_sup_1',
        bank_brand_name: 'MBBank',
        account_number: '0988000111',
        amount_in: 120000,
        transaction_content: pollInit.qr_content,
      });

      const verifyRes = await workerEntry.fetch(
        makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${pollOrd.parent_order.id}/verify-sepay`, 'POST', {}, buyerToken),
        env,
        workerCtx
      );
      assert.equal(verifyRes.status, 200);
      const verifyJson: any = await verifyRes.json();
      assert.equal(verifyJson.matched, true, 'verify-sepay must match Shop A payee config for SUPPLIER_DIRECT');
      assert.equal(verifyJson.checked_sellers, 1);

      const pollChildAfter = rawSqlite.prepare('SELECT * FROM seller_orders WHERE id = ?').get(pollOrd.child_orders[0].id) as any;
      assert.equal(pollChildAfter.status, 'PAID');
      assert.ok(String(pollChildAfter.delivered_code || '').startsWith('S81A-CODE-'));
      const pollSas = rawSqlite.prepare('SELECT * FROM seller_affiliate_settlements WHERE order_id = ?').get(pollChildAfter.id) as any;
      assert.ok(pollSas, 'verify-sepay must commit seller_affiliate_settlements');
      assert.equal(pollSas.debtor_seller_id, 'shop_81_a');
      assert.equal(pollSas.creditor_seller_id, 'shop_81_b');
      assert.equal(Number(pollSas.settlement_amount_vnd), 30000);
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        30000
      );

      // 7B. sepay/transactions/:txId/resolve (DELIVER_ORDER) on UNDERPAID SUPPLIER_DIRECT order
      const exOrdRes = await multiApi.onRequestPost(
        makeCtx(
          makeJsonReq(`${ORIGIN}/api/seller-orders/multi`, 'POST', { items: [{ product_id: resellerProductId, quantity: 1 }], payment_preference: 'QR' }, buyerToken),
          env
        )
      );
      assert.equal(exOrdRes.status, 200);
      const exOrd: any = await exOrdRes.json();
      const exInit: any = await (
        await gatewayInitApi.onRequestPost(
          makeCtx(
            makeJsonReq(`${ORIGIN}/api/seller-orders/multi/${exOrd.parent_order.id}/gateway-init`, 'POST', { gateway: 'SEPAY_QR', seller_id: 'shop_81_a' }, buyerToken),
            env,
            { id: exOrd.parent_order.id }
          )
        )
      ).json();

      // Underpaid SePay webhook creates UNDERPAID exception under Shop A
      const underWh = await sellerSepayWebhookApi.onRequestPost(
        makeCtx(
          makeJsonReq(
            `${ORIGIN}/api/webhooks/sepay/seller/shop_81_a`,
            'POST',
            {
              id: 'tx_sepay_81_under_1',
              gateway: 'MBBank',
              accountNumber: '0988000111',
              transferAmount: 90000,
              transferType: 'in',
              content: exInit.qr_content,
            },
            undefined,
            { Authorization: `Apikey ${sepayKeyShopA}` }
          ),
          env,
          { sellerId: 'shop_81_a' }
        )
      );
      assert.equal(underWh.status, 200);
      assert.equal(((await underWh.json()) as any).status, 'UNDERPAID');

      const underTxRow = rawSqlite
        .prepare("SELECT * FROM seller_sepay_transactions WHERE seller_id = 'shop_81_a' AND sepay_tx_id = 'tx_sepay_81_under_1'")
        .get() as any;
      assert.ok(underTxRow);
      assert.equal(underTxRow.status, 'UNDERPAID');

      // Flip platform_wallet_enabled = true mid-flight while exOrd is PENDING_PAYMENT (P2 check: direct order still settles via direct ledger!)
      rawSqlite
        .prepare("UPDATE system_settings SET value = json_set(value, '$.platform_wallet_enabled', json('true')) WHERE key = 'wcg_marketplace_config_v1'")
        .run();

      const resolveRes = await workerEntry.fetch(
        makeJsonReq(
          `${ORIGIN}/api/seller/sepay/transactions/${underTxRow.id}/resolve`,
          'POST',
          { action: 'DELIVER_ORDER', order_id: exOrd.child_orders[0].id, note: 'Da thu du bo sung' },
          sellerAToken
        ),
        env,
        workerCtx
      );
      assert.equal(resolveRes.status, 200, 'Supplier A must resolve UNDERPAID SUPPLIER_DIRECT order via payee_seller_id');
      const resolveJson: any = await resolveRes.json();
      assert.equal(resolveJson.status, 'RESOLVED_DELIVERED');

      // Restore platform_wallet_enabled = false
      rawSqlite
        .prepare("UPDATE system_settings SET value = json_set(value, '$.platform_wallet_enabled', json('false')) WHERE key = 'wcg_marketplace_config_v1'")
        .run();

      const exChildAfter = rawSqlite.prepare('SELECT * FROM seller_orders WHERE id = ?').get(exOrd.child_orders[0].id) as any;
      assert.equal(exChildAfter.status, 'PAID');
      assert.ok(String(exChildAfter.delivered_code || '').startsWith('S81A-CODE-'), 'Must deliver origin AUTO_VAULT code from Shop A');
      const soldCode = rawSqlite.prepare('SELECT * FROM seller_codes WHERE id = ?').get(exChildAfter.code_id) as any;
      assert.equal(soldCode.seller_id, 'shop_81_a');
      assert.equal(soldCode.product_id, 'prod_81_sup_a');
      assert.equal(soldCode.status, 'SOLD');

      const exSas = rawSqlite.prepare('SELECT * FROM seller_affiliate_settlements WHERE order_id = ?').get(exChildAfter.id) as any;
      assert.ok(exSas, 'DELIVER_ORDER exception resolve must insert seller_affiliate_settlements row');
      assert.equal(exSas.debtor_seller_id, 'shop_81_a');
      assert.equal(exSas.creditor_seller_id, 'shop_81_b');
      assert.equal(Number(exSas.settlement_amount_vnd), 30000);
      assert.equal(
        Number((rawSqlite.prepare('SELECT open_supplier_commission_owed_vnd FROM seller_affiliate_partnerships WHERE id = ?').get(partnershipId) as any).open_supplier_commission_owed_vnd),
        60000
      );

      // 7C. P2: computeDirectAffiliateSplit parity (10% discount + 10% commission on 100,000 -> wholesale=90,000, comm=9,000, supplierPayout=81,000)
      const splitNonZeroComm = computeDirectAffiliateSplit({
        sellingPriceVnd: 120000,
        wholesalePriceVnd: 90000,
        commissionRatePct: 10,
        platformWalletEnabled: false,
      });
      assert.equal(splitNonZeroComm.supplierPayoutVnd, 81000);
      assert.equal(splitNonZeroComm.resellerPayoutVnd, 39000);
    });

    console.log(`\n🎉 Suite #81 PASSED (${passed}/8 checks)!`);
  } finally {
    globalThis.fetch = originalFetch;
    try {
      rawSqlite.close();
    } catch {}
  }
}

main().catch((err) => {
  console.error('❌ Suite #81 FAILED:', err);
  process.exit(1);
});
