/**
 * Suite #113: Wave P1 Pre-Activation Readiness (15/18 Part II Configs & Gateways)
 * Uses real `createProdSchemaD1Harness()` from `schema/d1_prod_schema.sql` (0 guessed columns).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';

import { onRequestGet as turnstileConfigGet } from '../../functions/api/auth/turnstile-config';
import { onRequestPut as authMePut } from '../../functions/api/auth/me';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { onRequestGet as sellerIndexGet } from '../../functions/api/seller/index';
import { onRequestGet as storeProductsGet } from '../../functions/api/stores/[slug]/products';
import { onRequestPost as multiOrderPost } from '../../functions/api/seller-orders/multi';
import { onRequestPost as payCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';
import { handleSellerSaasRoute } from '../../functions/services/seller_saas_service';
import { onRequestPost as billingSweepPost } from '../../functions/api/cron/billing-sweep';
import { resolveEmailProviderConfig } from '../../functions/services/email_service';
import { createAlipayPaymentSession } from '../../functions/services/seller_alipay_service';
import {
  createCryptoPaymentSession,
  verifyCryptoWebhookSignature,
  hmacSha512Hex,
} from '../../functions/services/seller_crypto_service';
import { onRequestPost as cryptoWebhookPost } from '../../functions/api/webhooks/crypto/seller/[sellerId]';
import { encryptGatewaySecret } from '../../functions/services/seller_gateway_shared';
import {
  buildKhQr,
  buildPixBrCode,
  buildSgQrPayNow,
  buildSwissQrBill,
  buildUpiUri,
  verifyEmvcoCrc16,
} from '../../functions/services/emvco_qr_builder';
import {
  hmacHex,
  md5Hex,
  normalizeThaiBankCode,
  prepareSellerQrGatewayWrite,
  verifyAndParseUniversalQrWebhook,
  verifyThaiSlipReceiver,
} from '../../functions/services/seller_universal_qr_service';
import { onRequestGet as qrWebhookGet } from '../../functions/api/webhooks/qr/[slug]/seller/[sellerId]';
import { isKillSwitchExemptWebhookRoute } from '../../functions/services/d1_billing_guard_service';
import { getTelegramCredentials, saveTelegramConfigToDb } from '../../functions/services/telegram_service';
import { onRequestPost as telegramManagePost } from '../../functions/api/telegram/manage';
import { handleAdminSellerDiscordBotsRequest } from '../../functions/api/admin/seller-discord-bots/index';
import { DEFAULT_FALLBACK_GEMINI_MODEL } from '../../functions/services/ai_router_service';
import { callGeminiStructuredJson, isLikelyOpenAiKeyFormat } from '../../functions/services/gemini_ai_service';
import { dispatchMcpJsonRpc, MCP_CORS_HEADERS } from '../../functions/services/mcp_rpc_service';
import { handleSellerMcpRequest } from '../../functions/routes/mcp_seller_routes';
import { handleAgentProtocolRoutes } from '../../functions/routes/agent_protocol_routes';

const JWT_SECRET = 'suite113_jwt_secret_key_for_testing_only_32chars';
const CODE_KEY = 'suite113_code_key_aes256_gcm_test_secret_32chars';
const PEPPER = 'suite113_pepper_secret_for_pbkdf2_test';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    console.error(`  ❌ ${name}:`, err?.stack || err);
    throw err;
  }
}

async function main() {
  console.log('🧪 [Suite #113] Wave P1 Pre-Activation Readiness (15/18 Part II Configs & Gateways)');

  // 1. Turnstile Admin scope + runtime siteKey & googleClientId
  await test('1. [P1 #1] turnstile-config?scope=admin returns adminEnabled, siteKey & googleClientId; AdminLoginGuard passes scope="admin"', async () => {
    const res = await turnstileConfigGet({
      request: new Request(`${ORIGIN}/api/auth/turnstile-config?scope=admin`),
      env: {
        TURNSTILE_SECRET_KEY: 'test_turnstile_secret_val',
        ADMIN_TURNSTILE_ENABLED: 'true',
        TURNSTILE_SITE_KEY: '0x4AAAAAA_RUNTIME_SITE_KEY',
        GOOGLE_CLIENT_ID: '1234567890-abc.apps.googleusercontent.com',
      } as any,
    } as any);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.enabled, true);
    assert.equal(body.adminEnabled, true);
    assert.equal(body.siteKey, '0x4AAAAAA_RUNTIME_SITE_KEY');
    assert.equal(body.googleClientId, '1234567890-abc.apps.googleusercontent.com');

    const guardSrc = fs.readFileSync(path.join(process.cwd(), 'src/admin/components/AdminLoginGuard.tsx'), 'utf8');
    const widgetSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/TurnstileWidget.tsx'), 'utf8');
    assert.ok(guardSrc.includes('scope="admin"'), 'AdminLoginGuard must pass scope="admin" to TurnstileWidget');
    assert.ok(widgetSrc.includes('?scope='), 'TurnstileWidget must query /api/auth/turnstile-config?scope=...');
  });

  // 2. Subaccounts over auto-provisioned DORMANT personal shop + X-Seller-Id switching
  await test('2. [P1 #2] Staff with auto-provisioned DORMANT shop enters employer ACTIVE shop, sees available_stores, switches via X-Seller-Id', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const staffToken = await createSignedToken(
        { id: 'mem_staff113', username: 'staff113', role: 'USER', email: 'staff113@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_boss113', 'boss113', 'Boss', 'boss113@example.com', 'h', 'SELLER', 'ACTIVE', NULL, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_staff113', 'staff113', 'Staff', 'staff113@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`).bind(staffToken, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
                    VALUES ('sel_boss113', 'mem_boss113', 'Boss Active Store', 'boss-active-113', 'ACTIVE', 0, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
                    VALUES ('sel_staff_dorm113', 'mem_staff113', 'Staff Auto Shell', 'staff-shell-113', 'DORMANT', 1, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_other113', 'other113', 'Other', 'other113@example.com', 'h', 'SELLER', 'ACTIVE', NULL, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
                    VALUES ('sel_other113', 'mem_other113', 'Unrelated Store', 'other-113', 'ACTIVE', 0, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
                    VALUES ('sub_113', 'sel_boss113', 'mem_staff113', 'staff113@example.com', 'MANAGE_STOCK', 'mem_boss113', ?, ?)`).bind(nowIso, nowIso),
      ]);

      // Default GET /api/seller resolves employer ACTIVE store (not DORMANT shell)
      const defRes = await sellerIndexGet({
        request: new Request(`${ORIGIN}/api/seller`, { headers: { Authorization: `Bearer ${staffToken}` } }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(defRes.status, 200);
      const defBody: any = await defRes.json();
      assert.equal(defBody.seller.id, 'sel_boss113');
      assert.equal(defBody.sub_role, 'MANAGE_STOCK');
      assert.equal(defBody.available_stores.length, 2);

      // Explicit X-Seller-Id switches to personal DORMANT store
      const swRes = await sellerIndexGet({
        request: new Request(`${ORIGIN}/api/seller`, {
          headers: { Authorization: `Bearer ${staffToken}`, 'X-Seller-Id': 'sel_staff_dorm113' },
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(swRes.status, 200);
      const swBody: any = await swRes.json();
      assert.equal(swBody.seller.id, 'sel_staff_dorm113');
      assert.equal(swBody.sub_role, 'OWNER');

      // Explicit X-Seller-Id for unauthorized store -> 403
      const badSw = await sellerIndexGet({
        request: new Request(`${ORIGIN}/api/seller`, {
          headers: { Authorization: `Bearer ${staffToken}`, 'X-Seller-Id': 'sel_other113' },
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(badSw.status, 403);
    } finally {
      harness.raw.close();
    }
  });

  // 3. R2_FILE product stock from seller_product_releases + grant issuance on pay-core
  await test('3. [P1 #3] R2_FILE product shows has_stock=true with 0 seller_codes, creates order, and issues digital_file_grants on pay-core', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const buyerToken = await createSignedToken(
        { id: 'mem_r2b', username: 'r2buyer', role: 'USER', email: 'r2b@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO system_settings (key, value, updated_at)
                    VALUES ('wcg_marketplace_config_v1', ?, ?)`).bind(JSON.stringify({ platform_wallet_enabled: true }), nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, session_token, created_at, updated_at)
                    VALUES ('mem_r2s', 'r2seller', 'R2 Seller', 'r2s@example.com', 'h', 'SELLER', 'ACTIVE', 0, NULL, ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, session_token, created_at, updated_at)
                    VALUES ('mem_r2b', 'r2buyer', 'R2 Buyer', 'r2b@example.com', 'h', 'USER', 'ACTIVE', 200000, ?, ?, ?)`).bind(buyerToken, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_r2', 'mem_r2s', 'R2 Digital Shop', 'r2-shop-113', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode, delivery_type, created_at, updated_at)
                    VALUES ('prod_r2', 'sel_r2', 'digital-assets', 'Pro UI Kit ZIP', '/logo.webp', 50000, 'APPROVED', 'digital', 'R2_FILE', 'AUTO', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode, updated_at)
                    VALUES ('prod_r2', 'sel_r2', 'R2_FILE', ?)`).bind(nowIso),
        db.prepare(`INSERT INTO seller_product_releases (id, product_id, seller_id, version, file_name, r2_key, content_type, file_size_bytes, sha256_hex, status, created_at, updated_at)
                    VALUES ('rel_r2_1', 'prod_r2', 'sel_r2', '1.0.0', 'kit.zip', 'releases/sel_r2/prod_r2/kit.zip', 'application/zip', 1024, 'abcd', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
      ]);

      // Store products API reports has_stock=true despite 0 seller_codes
      const spRes = await storeProductsGet({
        params: { slug: 'r2-shop-113' },
        request: new Request(`${ORIGIN}/api/stores/r2-shop-113/products`),
        env: { DB: db },
      } as any);
      assert.equal(spRes.status, 200);
      const spBody: any = await spRes.json();
      assert.equal(spBody.products[0].has_stock, true);

      // Multi-order checkout succeeds without OUT_OF_STOCK
      const createRes = await multiOrderPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ items: [{ product_id: 'prod_r2', quantity: 1 }], payment_method: 'CORE' }),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.ok(createRes.status === 200 || createRes.status === 201, `unexpected status ${createRes.status}`);
      const createBody: any = await createRes.json();
      const parentId = createBody.parent_order?.id || createBody.parent_order_id || createBody.order?.id;
      assert.ok(parentId, 'parent_order_id must be returned');

      // Pay-core settles order & creates ACTIVE digital_file_grants row
      const payRes = await payCorePost({
        params: { id: parentId },
        request: new Request(`${ORIGIN}/api/seller-orders/multi/${parentId}/pay-core`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: '{}',
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(payRes.status, 200);
      const grant = await db
        .prepare("SELECT * FROM digital_file_grants WHERE product_id = 'prod_r2' AND buyer_member_id = 'mem_r2b' AND status = 'ACTIVE' LIMIT 1")
        .first<any>();
      assert.ok(grant, 'pay-core must issue ACTIVE digital_file_grants for R2_FILE product');
      assert.equal(grant.release_id, 'rel_r2_1');
    } finally {
      harness.raw.close();
    }
  });

  // 4. Seller Pro SaaS upgrade bank QR & billing-sweep downgrade
  await test('4. [P1 #4] POST /api/seller/saas/upgrade returns bank/account/VietQR instructions & billing-sweep runs downgradeExpiredProSellers', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const expiredIso = new Date(Date.now() - 96 * 3600_000).toISOString(); // > 72h grace
      const ownerToken = await createSignedToken(
        { id: 'mem_saas113', username: 'saas113', role: 'SELLER', email: 'saas113@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_saas113', 'saas113', 'SaaS Owner', 'saas113@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?, ?)`).bind(ownerToken, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, saas_plan_tier, saas_plan_expires_at, r2_quota_bytes, created_at, updated_at)
                    VALUES ('sel_saas113', 'mem_saas113', 'SaaS Shop', 'saas-shop-113', 'ACTIVE', 'PRO', ?, 10737418240, ?, ?)`).bind(expiredIso, nowIso, nowIso),
        db.prepare(`INSERT INTO system_settings (key, value, updated_at)
                    VALUES ('wcg_admin_sepay_v4', ?, ?)`).bind(JSON.stringify({ bankName: 'TPBank', accountNumber: '00001234567', accountName: 'PINE MALL' }), nowIso),
      ]);

      const upRes = await handleSellerSaasRoute(
        {
          request: new Request(`${ORIGIN}/api/seller/saas/upgrade`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${ownerToken}` },
          }),
          env: { DB: db, JWT_SECRET, SAAS_BILLING_ENABLED: 'true' },
        },
        'upgrade'
      );
      assert.equal(upRes.status, 201);
      const upBody: any = await upRes.json();
      assert.equal(upBody.payment_instructions.configured, true);
      assert.equal(upBody.payment_instructions.bank_name, 'TPBank');
      assert.equal(upBody.payment_instructions.account_number, '00001234567');
      assert.ok(String(upBody.payment_instructions.vietqr_payload || '').length > 20);
      assert.ok(String(upBody.payment_instructions.qr_url || '').includes('970423-00001234567'));

      const cronSecret = 'cron_secret_test_113_at_least_16_chars';
      const cronRes = await billingSweepPost({
        request: new Request(`${ORIGIN}/api/cron/billing-sweep`, {
          method: 'POST',
          headers: { 'X-Cron-Secret': cronSecret },
        }),
        env: { DB: db, CRON_SECRET: cronSecret },
      } as any);
      assert.equal(cronRes.status, 200);
      const cronBody: any = await cronRes.json();
      assert.equal(cronBody.saas_pro_downgrade.ok, true);
      assert.equal(cronBody.saas_pro_downgrade.downgraded_count, 1);

      const afterSeller = await db.prepare('SELECT saas_plan_tier, r2_quota_bytes FROM sellers WHERE id = ?').bind('sel_saas113').first<any>();
      assert.equal(afterSeller.saas_plan_tier, 'FREE');
      assert.equal(Number(afterSeller.r2_quota_bytes), 209715200);
    } finally {
      harness.raw.close();
    }
  });

  // 5. Email SSOT + Google OAuth first-password setup via /api/auth/me
  await test('5. [P1 #5 & #6] resolveEmailProviderConfig reads Cloudflare Secrets & D1 _v1; Google OAuth user sets first password on /api/auth/me', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const resolvedEnv = await resolveEmailProviderConfig(db, {
        RESEND_API_KEY: 're_test_key_123456789',
        EMAIL_FROM: 'noreply@pinemall.store',
      });
      assert.equal(resolvedEnv.apiKey, 're_test_key_123456789');
      assert.equal(resolvedEnv.fromEmail, 'noreply@pinemall.store');

      // Check both broadcast.ts and send.ts call resolveEmailProviderConfig
      const broadcastSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/admin/notifications/broadcast.ts'), 'utf8');
      const sendSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/notifications/send.ts'), 'utf8');
      assert.ok(broadcastSrc.includes('resolveEmailProviderConfig(env.DB'), 'broadcast.ts must use resolveEmailProviderConfig');
      assert.ok(sendSrc.includes('resolveEmailProviderConfig(env.DB'), 'send.ts must use resolveEmailProviderConfig');

      // Google OAuth user with oauth_google_disabled_ sentinel sets password without oldPassword
      const gToken = await createSignedToken(
        { id: 'mem_g113', username: 'guser113', role: 'USER', email: 'g113@example.com' },
        JWT_SECRET
      );
      await db
        .prepare(`INSERT INTO members (id, username, full_name, email, password_hash, salt, role, status, session_token, created_at, updated_at)
                  VALUES ('mem_g113', 'guser113', 'Google User', 'g113@example.com', 'oauth_google_disabled_abcdef', NULL, 'USER', 'ACTIVE', ?, ?, ?)`)
        .bind(gToken, nowIso, nowIso)
        .run();

      const setPwRes = await authMePut({
        request: new Request(`${ORIGIN}/api/auth/me`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${gToken}` },
          body: JSON.stringify({ newPassword: 'MyFirstPassword123!' }),
        }),
        env: { DB: db, JWT_SECRET, PASSWORD_PEPPER: PEPPER },
      } as any);
      assert.equal(setPwRes.status, 200);
      const updated = await db.prepare('SELECT password_hash FROM members WHERE id = ?').bind('mem_g113').first<any>();
      assert.ok(String(updated.password_hash || '').startsWith('pbkdf2_sha256$'), 'Google user must get PBKDF2 password hash');
    } finally {
      harness.raw.close();
    }
  });

  // 6. Stripe Alipay metadata, Binance Pay goodsDetails & returnCode, OxaPay api_key HMAC, NOWPayments usdtbsc, MoMo MMRF
  await test('6. [P1 #8-#10] Stripe Alipay PI metadata, Binance Pay v3 goodsDetails/returnCode, OxaPay api_key HMAC, NOWPayments usdtbsc & MoMo unique MMRF', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      // 6a. Stripe Alipay
      let stripeBody = '';
      const stripeEncKey = await encryptGatewaySecret('sk_test_stripe_dummy_113', CODE_KEY);
      const aliRes = await createAlipayPaymentSession({
        cfg: {
          seller_id: 'sel_ali113',
          shop_id: 'sel_ali113',
          provider_mode: 'STRIPE_ALIPAY',
          environment: 'sandbox',
          app_id: '',
          merchant_id: '',
          settlement_currency: 'USD',
          min_order_usd: 1,
          private_key_encrypted: stripeEncKey,
          public_key_encrypted: null,
          webhook_secret_encrypted: null,
          is_active: 1,
          admin_locked: 0,
        } as any,
        secretKeyMaster: CODE_KEY,
        orderId: 'ORD-ALI-113',
        amountMinorUnits: 500,
        currencyForeign: 'USD',
        orderDescription: 'Alipay Test',
        redirectUrl: `${ORIGIN}/orders`,
        ipnUrl: `${ORIGIN}/api/webhooks/alipay/seller/sel_ali113`,
        fetchImpl: async (_u, init) => {
          stripeBody = String(init?.body || '');
          return Response.json({ id: 'cs_test_113', url: 'https://checkout.stripe.com/c/pay/cs_test_113' });
        },
      });
      assert.equal(aliRes.success, true);
      const sp = new URLSearchParams(stripeBody);
      assert.equal(sp.get('payment_intent_data[metadata][order_ref]'), 'ORD-ALI-113');
      assert.equal(sp.get('payment_intent_data[metadata][seller_id]'), 'sel_ali113');

      // 6b. NOWPayments USDTBEP20 -> usdtbsc
      let npPayload: any = null;
      const npEnc = await encryptGatewaySecret('np_api_key_113', CODE_KEY);
      await createCryptoPaymentSession({
        cfg: {
          seller_id: 'sel_c113',
          shop_id: 'sel_c113',
          provider: 'NOWPAYMENTS',
          environment: 'sandbox',
          accepted_currencies: 'USDTBEP20',
          api_key_encrypted: npEnc,
          is_active: 1,
          admin_locked: 0,
        } as any,
        secretKeyMaster: CODE_KEY,
        orderId: 'ORD-NP-113',
        amountUsdCents: 1000,
        payCurrency: 'USDTBEP20',
        orderDescription: 'NP Test',
        redirectUrl: ORIGIN,
        ipnUrl: `${ORIGIN}/api/webhooks/crypto/seller/sel_c113`,
        fetchImpl: async (_u, init) => {
          npPayload = JSON.parse(String(init?.body || '{}'));
          return Response.json({ id: 'inv_1', invoice_url: 'https://nowpayments.io/payment/?iid=1' });
        },
      });
      assert.equal(npPayload.pay_currency, 'usdtbsc');

      // 6c. Binance Pay v3 goodsDetails
      let bpPayload: any = null;
      const bpSecEnc = await encryptGatewaySecret('bp_secret_113_long_key', CODE_KEY);
      await createCryptoPaymentSession({
        cfg: {
          seller_id: 'sel_c113',
          shop_id: 'sel_c113',
          provider: 'BINANCE_PAY',
          environment: 'production',
          api_key_encrypted: npEnc,
          ipn_secret_encrypted: bpSecEnc,
          is_active: 1,
          admin_locked: 0,
        } as any,
        secretKeyMaster: CODE_KEY,
        orderId: 'ORD-BP-113',
        amountUsdCents: 1000,
        orderDescription: 'Binance Item',
        redirectUrl: ORIGIN,
        ipnUrl: `${ORIGIN}/api/webhooks/crypto/seller/sel_c113`,
        fetchImpl: async (_u, init) => {
          bpPayload = JSON.parse(String(init?.body || '{}'));
          return Response.json({ status: 'SUCCESS', data: { prepayId: 'pp1', checkoutUrl: 'https://pay.binance.com/1' } });
        },
      });
      assert.ok(Array.isArray(bpPayload.goodsDetails) && bpPayload.goodsDetails.length === 1);
      assert.equal(bpPayload.goodsDetails[0].goodsName, 'Binance Item');

      // 6d. OxaPay HMAC verified via api_key even when ipn_secret differs
      const oxaApiEnc = await encryptGatewaySecret('oxa_merchant_api_key_real', CODE_KEY);
      const oxaOtherEnc = await encryptGatewaySecret('some_other_ipn_secret', CODE_KEY);
      const rawOxa = JSON.stringify({ status: 'Paid', orderId: 'ORD-OXA-113' });
      const oxaHmac = await hmacSha512Hex(rawOxa, 'oxa_merchant_api_key_real');
      const oxaOk = await verifyCryptoWebhookSignature({
        cfg: { provider: 'OXAPAY', api_key_encrypted: oxaApiEnc, ipn_secret_encrypted: oxaOtherEnc } as any,
        secretKeyMaster: CODE_KEY,
        headers: new Headers({ hmac: oxaHmac }),
        rawBodyText: rawOxa,
        parsedPayload: JSON.parse(rawOxa),
      });
      assert.equal(oxaOk, true);

      // 6e. Binance Pay webhook response code check & MoMo unique MMRF check (source & static assertion + live check)
      const whSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/webhooks/crypto/seller/[sellerId].ts'), 'utf8');
      assert.ok(whSrc.includes("returnCode: 'SUCCESS'"), 'Binance Pay webhook must include returnCode: SUCCESS');
      const momoSellerSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller/momo/transactions.ts'), 'utf8');
      const momoAdminSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/admin/seller-momo/index.ts'), 'utf8');
      assert.ok(momoSellerSrc.includes('MMRF-${Date.now()}'), 'Seller MoMo refund must generate unique MMRF orderId');
      assert.ok(momoAdminSrc.includes('MMRF-${Date.now()}'), 'Admin MoMo refund must generate unique MMRF orderId');
      assert.ok(typeof cryptoWebhookPost === 'function');
    } finally {
      harness.raw.close();
    }
  });

  // 7. 8 EMVCo QR fixes (Pix 01=11, KHQR Tag 99 + USD, SGQR UEN, UPI @, SwissQR EUR + QR-IBAN rejection)
  await test('7. [P1 #11] 8 EMVCo QR fixes: Pix 01=11, KHQR Tag 99 & USD, SGQR UEN auto-detect, UPI literal @, SwissQR EUR & QR-IBAN reject', async () => {
    const pix = buildPixBrCode({ pixKey: 'shop@pix.br', merchantName: 'Shop', amountMinorBrl: 2550, txId: 'P47TEST001' });
    assert.ok(pix.startsWith('000201010211'), 'Pix static key with amount MUST start with 000201010211');
    assert.equal(verifyEmvcoCrc16(pix), true);

    const khqr = buildKhQr({ bakongAccountId: 'shop@aba', merchantName: 'KH Shop', currency: 'USD', amountMinor: 1250, memo: 'P47KH01' });
    assert.ok(khqr.includes('5303840'), 'KHQR USD must encode currency 840');
    assert.ok(khqr.includes('99340013'), 'KHQR dynamic QR must include Tag 99 timestamps (subtags 00 & 01)');
    assert.equal(verifyEmvcoCrc16(khqr), true);

    const sgqrUen = buildSgQrPayNow({ proxyValue: '201912345A', merchantName: 'SG Corp', amountMinorSgd: 1500 });
    assert.ok(sgqrUen.includes('010120210201912345A'), 'SGQR must auto-detect UEN (type 2) and preserve alphanumeric UEN');
    assert.equal(verifyEmvcoCrc16(sgqrUen), true);

    const upi = buildUpiUri({ vpa: 'merchant@okaxis', payeeName: 'Shop', amountMinorInr: 10000, memo: 'P47UPI1' });
    assert.ok(upi.includes('pa=merchant@okaxis'), 'UPI URI must preserve literal @ in pa=');
    assert.ok(!upi.includes('%40'), 'UPI URI must not percent-encode @ as %40');

    const swissOk = buildSwissQrBill({ iban: 'CH9300762011623852957', creditorName: 'Swiss Shop', currency: 'EUR', amountMinor: 1999, memo: 'P47CH1' });
    assert.equal(swissOk.split('\n').length, 31);
    assert.equal(swissOk.split('\n')[19], 'EUR');

    assert.throws(
      () => buildSwissQrBill({ iban: 'CH4431999123000889012', creditorName: 'Swiss Shop', currency: 'CHF', amountMinor: 1999 }),
      (e: any) => e?.code === 'SWISS_QR_IBAN_REQUIRES_QRR'
    );

    // prepareSellerQrGatewayWrite allows KHQR USD & SwissQR EUR while still rejecting CASSO USD
    const khUsdGw = await prepareSellerQrGatewayWrite({ provider_code: 'LOCAL_KHQR', settlement_currency: 'USD' });
    assert.equal(khUsdGw.settlement_currency, 'USD');
    const chEurGw = await prepareSellerQrGatewayWrite({ provider_code: 'LOCAL_SWISSQR', settlement_currency: 'EUR' });
    assert.equal(chEurGw.settlement_currency, 'EUR');
    await assert.rejects(
      () => prepareSellerQrGatewayWrite({ provider_code: 'CASSO', settlement_currency: 'USD', credentials: { webhook_secret: '1234567890123456' } }),
      (e: any) => e?.code === 'GATEWAY_CURRENCY_MISMATCH'
    );
  });

  // 8. Thai Slip OCR bank cross-map + separate Proxy/Bank inputs
  await test('8. [P1 #12] Thai Slip OCR cross-maps 004<->KBANK & 014<->SCB; SellerUniversalQrPanel separates proxy_value vs account_number', async () => {
    assert.equal(normalizeThaiBankCode('004'), 'KBANK');
    assert.equal(normalizeThaiBankCode('014'), 'SCB');
    const match = verifyThaiSlipReceiver(
      { receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-xx482-9' } } } },
      { account_number: '1234564829', receiving_bank_code: 'KBANK' }
    );
    assert.equal(match.status, 'VERIFIED');
    const panelSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/seller/SellerUniversalQrPanel.tsx'), 'utf8');
    assert.ok(panelSrc.includes('isSlipOcr ? proxyValue.trim()'), 'SLIP_OCR must keep proxy_value distinct from account_number');
  });

  // 9. Universal QR Checkout bank transfer UI + Webhook presets (OpenPix, HitPay V2, Casso V2, CekMutasi, Moota, VMQ GET, ECPay, Tpay) + D1 Guard
  await test('9. [P1 #13] Universal QR webhooks (OpenPix/HitPay V2/Casso V2/CekMutasi/Moota/VMQ GET/ECPay/Tpay) & D1 Guard & Bank Transfer UI', async () => {
    const secret = 'whsec_universal_qr_test_113_secret';

    // OpenPix x-openpix-authorization
    const opRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(`${ORIGIN}/api/webhooks/qr/openpix/seller/s1`, {
        method: 'POST',
        headers: { 'x-openpix-authorization': secret },
      }),
      rawBody: JSON.stringify({ event: 'OPENPIX:CHARGE_COMPLETED', charge: { status: 'COMPLETED', value: 2500, correlationID: 'P47OP1' } }),
      gateway: { provider_code: 'OPENPIX', preset_code: '' } as any,
      creds: { webhook_secret: secret },
    });
    assert.equal(opRes.verified, true);
    assert.equal(opRes.events[0].receivedMinorAmount, 2500);

    // HitPay V2 `id` field
    const hpRaw = JSON.stringify({ id: 'hp_v2_99', status: 'completed', amount: '15.00', currency: 'SGD', reference_number: 'P47HP1' });
    const hpSig = await hmacHex('SHA-256', secret, hpRaw);
    const hpRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(`${ORIGIN}/api/webhooks/qr/hitpay/seller/s1`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'hitpay-signature': hpSig },
      }),
      rawBody: hpRaw,
      gateway: { provider_code: 'HITPAY', preset_code: '' } as any,
      creds: { salt: secret },
    });
    assert.equal(hpRes.verified, true);
    assert.equal(hpRes.events[0].externalTxId, 'hp_v2_99');

    // Casso V2 `t=...,v1=...`
    const cassoBody = JSON.stringify({ data: [{ id: 'c1', amount: 50000, description: 'P47CS1' }] });
    const cassoV1 = await hmacHex('SHA-256', secret, `1700000000.${cassoBody}`);
    const cassoRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(`${ORIGIN}/api/webhooks/qr/casso/seller/s1`, {
        method: 'POST',
        headers: { 'x-casso-signature': `t=1700000000,v1=${cassoV1}` },
      }),
      rawBody: cassoBody,
      gateway: { provider_code: 'CASSO', preset_code: '' } as any,
      creds: { webhook_secret: secret },
    });
    assert.equal(cassoRes.verified, true);
    assert.equal(cassoRes.events[0].receivedMinorAmount, 50000);

    // CekMutasi HEADER_TOKEN + filters debit
    const cekRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(`${ORIGIN}/api/webhooks/qr/cekmutasi/seller/s1`, {
        method: 'POST',
        headers: { 'api-signature': secret },
      }),
      rawBody: JSON.stringify({
        content: {
          data: [
            { id: 'd1', type: 'debit', amount: 10000, description: 'OUT' },
            { id: 'c2', type: 'credit', amount: 25000, description: 'IN' },
          ],
        },
      }),
      gateway: { provider_code: 'CUSTOM_WEBHOOK', preset_code: 'CEKMUTASI', public_account_json: '{}' } as any,
      creds: { webhook_secret: secret },
    });
    assert.equal(cekRes.verified, true);
    assert.equal(cekRes.events.length, 1);
    assert.equal(cekRes.events[0].externalTxId, 'c2');

    // Moota filters DB, keeps CR
    const mootaBody = JSON.stringify([
      { mutation_id: 'm_db', type: 'DB', amount: 50000, description: 'OUT' },
      { mutation_id: 'm_cr', type: 'CR', amount: 50012, description: 'IN' },
    ]);
    const mootaSig = await hmacHex('SHA-256', secret, mootaBody);
    const mootaRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(`${ORIGIN}/api/webhooks/qr/moota/seller/s1`, {
        method: 'POST',
        headers: { signature: mootaSig },
      }),
      rawBody: mootaBody,
      gateway: { provider_code: 'CUSTOM_WEBHOOK', preset_code: 'MOOTA', public_account_json: '{}' } as any,
      creds: { webhook_secret: secret },
    });
    assert.equal(mootaRes.verified, true);
    assert.equal(mootaRes.events.length, 1);
    assert.equal(mootaRes.events[0].externalTxId, 'm_cr');

    // VMQ GET query callback + D1 Billing Guard exemption
    const vmqSign = md5Hex(`vmq113P47V1110.0010.01${secret}`);
    const vmqUrl = new URL(`${ORIGIN}/api/webhooks/qr/vmq/seller/s1?payId=vmq113&param=P47V1&type=1&price=10.00&reallyPrice=10.01&sign=${vmqSign}`);
    assert.equal(
      isKillSwitchExemptWebhookRoute(vmqUrl.pathname, 'GET', new Headers(), vmqUrl),
      true,
      'D1 Billing Guard must exempt signed VMQ GET callback'
    );
    assert.equal(
      isKillSwitchExemptWebhookRoute(vmqUrl.pathname, 'GET', new Headers(), new URL(`${ORIGIN}/api/webhooks/qr/vmq/seller/s1`)),
      false,
      'D1 Billing Guard must reject unsigned VMQ GET callback'
    );
    const vmqRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(vmqUrl.toString(), { method: 'GET' }),
      rawBody: '',
      gateway: { provider_code: 'CUSTOM_WEBHOOK', preset_code: 'VMQ', public_account_json: '{}' } as any,
      creds: { webhook_secret: secret },
    });
    assert.equal(vmqRes.verified, true);
    assert.equal(vmqRes.events[0].receivedMinorAmount, 1001);
    assert.equal(typeof qrWebhookGet, 'function');

    // Tpay form md5sum
    const tpMd5 = md5Hex(`12345TR-11399.50P47TP1${secret}`);
    const tpForm = new URLSearchParams({ id: '12345', tr_id: 'TR-113', tr_amount: '99.50', tr_paid: '99.50', tr_crc: 'P47TP1', md5sum: tpMd5 }).toString();
    const tpRes = await verifyAndParseUniversalQrWebhook({
      request: new Request(`${ORIGIN}/api/webhooks/qr/tpay/seller/s1`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      }),
      rawBody: tpForm,
      gateway: { provider_code: 'CUSTOM_WEBHOOK', preset_code: 'TPAY', public_account_json: '{}' } as any,
      creds: { webhook_secret: secret },
    });
    assert.equal(tpRes.verified, true);
    assert.equal(tpRes.events[0].externalTxId, 'TR-113');

    const boxSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/checkout/UniversalQrPaymentBox.tsx'), 'utf8');
    assert.ok(boxSrc.includes('universal-qr-bank-transfer-details'), 'UniversalQrPaymentBox must render bank transfer details');
  });

  // 10. Telegram/Discord Admin + Gemini 3.1/sk- guard + MCP 202/CORS/R2_FILE + /api/mcp/stores/{slug}
  await test('10. [P1 #14-#15] Telegram creds/secret/JWT, Discord canonical domain, Gemini 3.1/sk- guard, MCP 202/R2_FILE & /api/mcp/stores/{slug}', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      // Telegram auto-generates webhook_secret & getTelegramCredentials reads wcg_telegram_config_v1 + TELEGRAM_ADMIN_CHAT_ID
      await saveTelegramConfigToDb({ DB: db }, { bot_token: '123456:TEST_BOT_TOKEN', admin_chat_id: '-100999888' });
      const savedRow = await db.prepare("SELECT value FROM system_settings WHERE key = 'wcg_telegram_config_v1'").first<any>();
      const savedParsed = JSON.parse(savedRow.value);
      assert.ok(String(savedParsed.webhook_secret || '').length >= 32, 'webhook_secret must auto-generate when empty');

      const credsFromDb = await getTelegramCredentials({ DB: db });
      assert.equal(credsFromDb.botToken, '123456:TEST_BOT_TOKEN');
      assert.equal(credsFromDb.chatId, '-100999888');

      const credsFromEnv = await getTelegramCredentials({ TELEGRAM_BOT_TOKEN: 'env_tok', TELEGRAM_ADMIN_CHAT_ID: '777888' });
      assert.equal(credsFromEnv.chatId, '777888');

      // Admin JWT works on /api/telegram/manage & Admin Discord returns shop domain
      const adminToken = await createSignedToken(
        { id: 'mem_adm113', username: 'adm113', role: 'SUPER_ADMIN', email: 'adm113@example.com' },
        JWT_SECRET
      );
      await db
        .prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                  VALUES ('mem_adm113', 'adm113', 'Admin', 'adm113@example.com', 'h', 'SUPER_ADMIN', 'ACTIVE', ?, ?, ?)`)
        .bind(adminToken, nowIso, nowIso)
        .run();

      const tgManageRes = await telegramManagePost({
        request: new Request('https://admin-universal-mall.pages.dev/api/telegram/manage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ action: 'status' }),
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.notEqual(tgManageRes.status, 401, 'telegram/manage must accept Admin JWT session');

      const dcRes = await handleAdminSellerDiscordBotsRequest(
        {
          request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-discord-bots', {
            headers: { Authorization: `Bearer ${adminToken}` },
          }),
          env: { DB: db, JWT_SECRET } as any,
        },
        []
      );
      assert.equal(dcRes.status, 200);
      const dcBody: any = await dcRes.json();
      assert.ok(
        String(dcBody.platform_bot?.interactions_endpoint_url || '').startsWith('https://universal-mall-shop.pages.dev/'),
        'Admin Discord endpoint URL must use canonical universal-mall-shop.pages.dev domain'
      );

      // Gemini fallback 3.1 & sk- guard
      assert.equal(DEFAULT_FALLBACK_GEMINI_MODEL, 'gemini-3.1-flash-lite');
      assert.equal(isLikelyOpenAiKeyFormat('sk-proj-abc1234567890xyz'), true);
      const skRes = await callGeminiStructuredJson({
        env: { GEMINI_API_KEY: 'sk-proj-abc1234567890xyz' },
        systemInstruction: 'hi',
        userPrompt: 'hi',
        responseSchema: { type: 'OBJECT', properties: {} },
      });
      assert.equal(skRes.ok, false);
      assert.ok(String(skRes.error || '').includes('GEMINI_API_KEY_INVALID_FORMAT'));

      // MCP 202 for notifications/initialized (no id) + CORS MCP-Protocol-Version
      assert.ok(MCP_CORS_HEADERS['Access-Control-Allow-Headers'].includes('MCP-Protocol-Version'));
      const notifRes = await dispatchMcpJsonRpc(
        new Request(`${ORIGIN}/api/mcp/buyer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
        }),
        { name: 'test', version: '1.0' },
        [],
        async () => ({})
      );
      assert.equal(notifRes.status, 202);

      // Seller MCP update_product preserves R2_FILE
      const pwHash = await hashPasswordPBKDF2('SellerPass123!', PEPPER);
      const sellerToken = await createSignedToken(
        { id: 'mem_mcp113', username: 'mcp113', role: 'SELLER', email: 'mcp113@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_mcp113', 'mcp113', 'MCP Seller', 'mcp113@example.com', ?, 'SELLER', 'ACTIVE', ?, ?, ?)`).bind(pwHash, sellerToken, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_mcp113', 'mem_mcp113', 'MCP Shop', 'mcp-shop-113', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode, delivery_type, created_at, updated_at)
                    VALUES ('prod_mcp_r2', 'sel_mcp113', 'digital-assets', 'R2 Asset', '/logo.webp', 30000, 'APPROVED', 'digital', 'R2_FILE', 'AUTO', ?, ?)`).bind(nowIso, nowIso),
      ]);
      const mcpReq = new Request(`${ORIGIN}/api/mcp/seller`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}`, 'X-Mall-Mode': 'sandbox' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'update_product', arguments: { product_id: 'prod_mcp_r2', name: 'R2 Asset v2' } },
        }),
      });
      const updRes = await handleSellerMcpRequest({
        request: mcpReq,
        env: { DB: db, JWT_SECRET } as any,
        url: new URL(mcpReq.url),
        pathname: '/api/mcp/seller',
        method: 'POST',
      } as any);
      const updJson: any = await updRes.json();
      assert.equal(updJson.result?.structuredContent?.updated?.fulfillment_mode, 'R2_FILE');

      // /.well-known/ucp, /llms.txt, and all 6 storefront-*.json use /api/mcp/stores/{slug}
      const ucpUrl = new URL(`${ORIGIN}/.well-known/ucp`);
      const ucpRes = await handleAgentProtocolRoutes({
        request: new Request(ucpUrl.toString()),
        env: { DB: db } as any,
        url: ucpUrl,
        pathname: '/.well-known/ucp',
        method: 'GET',
      } as any);
      const ucpJson: any = await ucpRes!.json();
      assert.equal(ucpJson.ucp.services['dev.ucp.shopping'].mcp.per_shop_mcp_template, `${ORIGIN}/api/mcp/stores/{slug}`);

      const llmsUrl = new URL(`${ORIGIN}/llms.txt`);
      const llmsRes = await handleAgentProtocolRoutes({
        request: new Request(llmsUrl.toString()),
        env: { DB: db } as any,
        url: llmsUrl,
        pathname: '/llms.txt',
        method: 'GET',
      } as any);
      const llmsTxt = await llmsRes!.text();
      assert.ok(llmsTxt.includes('/api/mcp/stores/{slug}') && !llmsTxt.includes('/api/mcp/shop/{slug}'));

      for (const lang of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
        const raw = fs.readFileSync(path.join(process.cwd(), 'src/locales/packs', `storefront-${lang}.json`), 'utf8');
        assert.ok(raw.includes('/api/mcp/stores/{slug}') && !raw.includes('/api/mcp/shop/{slug}'), `storefront-${lang}.json must use /api/mcp/stores/{slug}`);
      }
    } finally {
      harness.raw.close();
    }
  });

  console.log(`\n🎉 [Suite #113] ALL ${passed}/10 Wave P1 Pre-Activation checks PASSED!`);
}

main().catch((err) => {
  console.error('❌ [Suite #113] FAILED:', err);
  process.exit(1);
});
