/**
 * Suite #131 — PLAN-09 Full-Codebase 9-Layer Audit Remediation Verification
 *
 * Uses the real production D1 DDL snapshot (`schema/d1_prod_schema.sql`) via
 * `createProdSchemaD1Harness()` to verify Wave A (security, D1 atomicity,
 * payment/webhook hardening, MCP/Bot logic, post-refund revocation, strict
 * warranty_hours = 0) and Wave B (perf/SEO/i18n/UI/guardrails) fixes.
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import worker from '../../functions/_worker';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateStoreApiKey, verifyStoreApiAccess } from '../../functions/services/store_api_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import {
  hmacHex,
  md5Hex,
  verifyAndParseUniversalQrWebhook,
  verifyThaiSlipReceiver,
} from '../../functions/services/seller_universal_qr_service';
import { isSafeExternalUrl } from '../../functions/services/ssrf_service';
import { evaluateAndSyncSellerMcpTrust } from '../../functions/services/mcp_rpc_service';
import { releaseExpiredDiscordBotHolds } from '../../functions/services/seller_discord_bot_service';
import {
  handleSellerDisputeQuickResolveRoute,
  readWarrantyHoursFromOrderSnapshot,
} from '../../functions/services/contract_sla_service';
import { refundSupplierOrder } from '../../functions/services/supplier_connector_service';
import { recordEscrowHold, resolveAdminDispute } from '../../functions/services/escrow_service';
import {
  handleSignedDownloadRoute,
  signDownloadGrantUrl,
} from '../../functions/services/r2_digital_delivery_service';
import {
  releaseSellerVoucherRedemptionsByOrder,
  validateSellerVoucherForItems,
} from '../../functions/services/voucher_helper';
import {
  dispatchSellerEventWebhook,
  upsertSellerEventWebhook,
} from '../../functions/services/seller_event_webhook_service';
import { splitTelegramHtmlMessage } from '../../functions/services/telegram_bot_i18n';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_core_commerce_service';
import { settleDirectSepayTransfer } from '../../functions/services/seller_sepay_service';
import { processSellerTelegramUpdate } from '../../functions/services/seller_telegram_bot_service';
import { shouldBumpCatalogEpoch } from '../../functions/services/cache_service';
import { loadAllStoreProductsD1 } from '../../functions/services/d1_service';
import { buildLanguageSeoUrls } from '../../src/components/seo/LanguageSeoHead';
import { safeGameIconUrl } from '../../src/utils/safeImageUrl';

const TEST_JWT_SECRET = 'synthetic_plan09_jwt_secret_key_32_chars_001';
const TEST_PEPPER = 'synthetic_plan09_pepper_key_32_chars_00001';
const TEST_MASTER_KEY = 'synthetic_plan09_master_admin_key_000001';
const TEST_CODE_KEY = 'synthetic_plan09_code_key_32_chars_000001';

const noopCtx: any = {
  waitUntil: () => {},
  passThroughOnException: () => {},
};

let passed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  PASS [${passed}]: ${name}`);
}

async function callWorker(
  url: string,
  init: RequestInit,
  env: any
): Promise<Response> {
  return await worker.fetch(new Request(url, init), env, noopCtx);
}

async function main() {
  console.log('=== Suite #131: PLAN-09 Full-Codebase 9-Layer Audit Remediation ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();

  try {
    const nowIso = new Date().toISOString();
    const env: any = {
      DB: db,
      JWT_SECRET: TEST_JWT_SECRET,
      PASSWORD_PEPPER: TEST_PEPPER,
      PEPPER_SALT: TEST_PEPPER,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
      ASSETS: {
        fetch: async () =>
          new Response('<!doctype html><html><body>SPA</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      },
    };

    const pwHash = await hashPasswordPBKDF2('Plan09Pass!123', TEST_PEPPER);
    const ownerId = 'mem_p09_owner';
    const buyerId = 'mem_p09_buyer';
    const buyer2Id = 'mem_p09_buyer2';
    const buyer3Id = 'mem_p09_buyer3';
    const ownerTok = await createSignedToken(ownerId, TEST_JWT_SECRET);
    const buyerTok = await createSignedToken(buyerId, TEST_JWT_SECRET);

    for (const [id, uname, email, tok, trust] of [
      [ownerId, 'p09_owner', 'p09_owner@test.local', ownerTok, 90],
      [buyerId, 'p09_buyer', 'p09_buyer@test.local', buyerTok, 88],
      [buyer2Id, 'p09_buyer2', 'p09_buyer2@test.local', 'tok_b2', 85],
      [buyer3Id, 'p09_buyer3', 'p09_buyer3@test.local', 'tok_b3', 86],
    ] as Array<[string, string, string, string, number]>) {
      sqlite
        .prepare(
          `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, trust_score, password_hash, session_token, created_at)
           VALUES (?, ?, ?, ?, ?, 'MEMBER', 'ACTIVE', 2000000, ?, ?, ?, datetime('now'))`
        )
        .run(id, uname, uname, uname, email, trust, pwHash, tok);
    }

    const sellerId = 'sel_p09_main';
    const otherSellerId = 'sel_p09_other';
    sqlite
      .prepare(
        `INSERT INTO sellers (
           id, owner_member_id, name, slug, status, is_vacation, reputation_score, mcp_eligible,
           bank_name, bank_account, bank_account_name, pending_balance_core, available_balance_core, created_at, updated_at
         ) VALUES (?, ?, 'Plan09 Store', 'plan09-store', 'ACTIVE', 0, 92, 1, 'MB', '999000111', 'PLAN09 OWNER', 500000, 500000, ?, ?)`
      )
      .run(sellerId, ownerId, nowIso, nowIso);
    sqlite
      .prepare(
        `INSERT INTO sellers (
           id, owner_member_id, name, slug, status, is_vacation, reputation_score, mcp_eligible, created_at, updated_at
         ) VALUES (?, ?, 'Other Low Trust Store', 'other-low-store', 'ACTIVE', 0, 50, 0, ?, ?)`
      )
      .run(otherSellerId, buyer2Id, nowIso, nowIso);

    // Seed 3 historical completed orders from 3 distinct trusted buyers so Trust Gate stays eligible
    for (const [idx, bid] of [
      [1, buyerId],
      [2, buyer2Id],
      [3, buyer3Id],
    ] as Array<[number, string]>) {
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, payment_method, payment_channel, product_type, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'prod_p09_hist', 'Hist Item', 'universal-digital', 50000, 'COMPLETED', 'CORE', 'CORE', 'digital', ?, ?)`
        )
        .run(`ord_p09_hist_${idx}`, `P09H-${idx}`, bid, sellerId, nowIso, nowIso);
    }

    // ── T1: Universal QR PromptPay full/aligned receiver check & terminal webhook statuses (F-L3-01, F-L3-02) ──
    await test('T1: Thai Slip PromptPay rejects last-4 spoof & webhooks reject non-terminal HITPAY/ECPAY_VA/TPAY statuses', async () => {
      const spoofCheck = verifyThaiSlipReceiver(
        { receiver: { account: { proxy: { account: '0891111234' } } } },
        { proxy_value: '0819991234' }
      );
      assert.equal(spoofCheck.status, 'MISMATCH', 'Full spoofed PromptPay number sharing only last 4 digits must MISMATCH');

      const maskedCheck = verifyThaiSlipReceiver(
        { receiver: { account: { proxy: { account: 'xxx-xxx-1234' } } } },
        { proxy_value: '0819991234' }
      );
      assert.equal(maskedCheck.status, 'VERIFIED', 'Genuine masked PromptPay xxx-xxx-1234 must VERIFY');

      const exactCheck = verifyThaiSlipReceiver(
        { receiver: { account: { proxy: { account: '+66819991234' } } } },
        { proxy_value: '0819991234' }
      );
      assert.equal(exactCheck.status, 'VERIFIED', 'International +66 format of matching PromptPay must VERIFY');

      // HITPAY: real `hitpay-signature` header must verify HMAC, ignore non-terminal / missing status as test ping, and emit 1 real event on `completed`
      const hitpaySecret = 'synthetic_hitpay_salt_0001';
      const callHitpay = async (payload: Record<string, any>) => {
        const rawBody = JSON.stringify(payload);
        const sig = await hmacHex('SHA-256', hitpaySecret, rawBody);
        return await verifyAndParseUniversalQrWebhook({
          request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/qr/hitpay/seller/sel', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'hitpay-signature': sig },
          }),
          rawBody,
          gateway: {
            id: 'gw_hp_1',
            seller_id: sellerId,
            provider_code: 'HITPAY',
            currency_code: 'SGD',
          } as any,
          creds: { salt: hitpaySecret },
        });
      };

      const hitpayPending = await callHitpay({
        payment_id: 'hp_pend_1',
        reference_number: 'UQR-HP-1',
        amount: '10.00',
        currency: 'SGD',
        status: 'pending',
      });
      assert.equal(hitpayPending.verified, true, 'HITPAY valid HMAC must verify');
      assert.ok(
        hitpayPending.events.every((e) => e.isTestPing),
        'HITPAY non-terminal pending status must produce zero real settlement events'
      );

      const hitpayMissingStatus = await callHitpay({
        payment_id: 'hp_nostatus_1',
        reference_number: 'UQR-HP-2',
        amount: '10.00',
        currency: 'SGD',
      });
      assert.equal(hitpayMissingStatus.verified, true, 'HITPAY valid HMAC with omitted status must verify');
      assert.ok(
        hitpayMissingStatus.events.every((e) => e.isTestPing),
        'HITPAY omitted status must produce zero real settlement events'
      );

      const hitpayCompleted = await callHitpay({
        payment_id: 'hp_ok_1',
        reference_number: 'UQR-HP-3',
        amount: '10.00',
        currency: 'SGD',
        status: 'completed',
      });
      assert.equal(hitpayCompleted.verified, true);
      assert.equal(hitpayCompleted.events.length, 1);
      assert.equal(hitpayCompleted.events[0].isTestPing, false);
      assert.equal(hitpayCompleted.events[0].receivedMinorAmount, 1000);
      assert.equal(hitpayCompleted.events[0].currency, 'SGD');

      // ECPAY_VA under CUSTOM_WEBHOOK + preset_code='ECPAY_VA': RtnCode='0' produces 0 events; RtnCode='1' produces 1 real event
      const ecpayKey = 'synthetic_ecpay_key_16';
      const ecpayIv = 'synthetic_ecpay_iv16';
      const callEcpayVa = async (ecFields: Record<string, string>) => {
        const sortedEc = Object.keys(ecFields)
          .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
          .map((k) => `${k}=${ecFields[k]}`)
          .join('&');
        const encodedEc = encodeURIComponent(`HashKey=${ecpayKey}&${sortedEc}&HashIV=${ecpayIv}`)
          .toLowerCase()
          .replace(/%20/g, '+')
          .replace(/%2d/g, '-')
          .replace(/%5f/g, '_')
          .replace(/%2e/g, '.')
          .replace(/%21/g, '!')
          .replace(/%2a/g, '*')
          .replace(/%28/g, '(')
          .replace(/%29/g, ')');
        const digestBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encodedEc));
        const checkMac = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase();
        const ecBody = new URLSearchParams({ ...ecFields, CheckMacValue: checkMac }).toString();
        return await verifyAndParseUniversalQrWebhook({
          request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/qr/custom_webhook/seller/sel', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
          }),
          rawBody: ecBody,
          gateway: {
            id: 'gw_ec_1',
            seller_id: sellerId,
            provider_code: 'CUSTOM_WEBHOOK',
            preset_code: 'ECPAY_VA',
            currency_code: 'TWD',
            public_account_json: '{}',
          } as any,
          creds: { webhook_secret: ecpayKey, hash_key: ecpayKey, hash_iv: ecpayIv },
        });
      };

      const ecFail = await callEcpayVa({
        MerchantTradeNo: 'ECP09FAIL1',
        RtnCode: '0',
        TradeAmt: '500',
        TradeNo: 'EC_TR_FAIL_1',
      });
      assert.equal(ecFail.verified, true, 'ECPAY_VA valid CheckMacValue must verify');
      assert.equal(ecFail.events.length, 0, 'ECPAY_VA RtnCode=0 must emit zero settlement events');

      const ecOk = await callEcpayVa({
        MerchantTradeNo: 'ECP09OK1',
        RtnCode: '1',
        TradeAmt: '500',
        TradeNo: 'EC_TR_OK_1',
      });
      assert.equal(ecOk.verified, true);
      assert.equal(ecOk.events.length, 1, 'ECPAY_VA RtnCode=1 must emit 1 real settlement event');
      assert.equal(ecOk.events[0].isTestPing, false);
      assert.ok(ecOk.events[0].receivedMinorAmount > 0);

      // TPAY under CUSTOM_WEBHOOK + preset_code='TPAY': reject tr_status != TRUE and tr_paid != tr_amount, accept TRUE + exact amount
      const tpaySecret = 'synthetic_tpay_sec_0001';
      const tpayId = '12345';
      const tpayTrId = 'TR-P09-01';
      const tpayAmount = '25.00';
      const tpayCrc = 'UQR-TPAY-01';
      const tpayMd5 = md5Hex(`${tpayId}${tpayTrId}${tpayAmount}${tpayCrc}${tpaySecret}`);
      const callTpay = async (trStatus: string, trPaid: string) =>
        await verifyAndParseUniversalQrWebhook({
          request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/qr/custom_webhook/seller/sel', {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
          }),
          rawBody: new URLSearchParams({
            id: tpayId,
            tr_id: tpayTrId,
            tr_amount: tpayAmount,
            tr_paid: trPaid,
            tr_crc: tpayCrc,
            tr_status: trStatus,
            md5sum: tpayMd5,
          }).toString(),
          gateway: {
            id: 'gw_tp_1',
            seller_id: sellerId,
            provider_code: 'CUSTOM_WEBHOOK',
            preset_code: 'TPAY',
            currency_code: 'PLN',
            public_account_json: '{}',
          } as any,
          creds: { webhook_secret: tpaySecret },
        });

      const tpayBadStatus = await callTpay('CHARGEBACK', tpayAmount);
      assert.equal(tpayBadStatus.verified, true, 'TPAY valid md5sum must verify');
      assert.equal(tpayBadStatus.events.length, 0, 'TPAY non-TRUE tr_status must emit zero settlement events');

      const tpayUnderpaid = await callTpay('TRUE', '1.00');
      assert.equal(tpayUnderpaid.verified, true);
      assert.equal(tpayUnderpaid.events.length, 0, 'TPAY tr_paid != signed tr_amount must emit zero settlement events');

      const tpayOk = await callTpay('TRUE', tpayAmount);
      assert.equal(tpayOk.verified, true);
      assert.equal(tpayOk.events.length, 1, 'TPAY tr_status=TRUE and tr_paid=tr_amount must emit 1 real event');
      assert.equal(tpayOk.events[0].isTestPing, false);
      assert.equal(tpayOk.events[0].receivedMinorAmount, 2500);
    });

    // ── T2: Webhook Pre-Auth Oracle Elimination, Body Cap & SSRF (F-L3-07, F-L3-10, F-L3-14) ──
    await test('T2: Locked webhooks reject unsigned requests with 401 without leaking lock reason; SSRF blocks edge hostnames', async () => {
      const sepayKeyHash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('synthetic_sepay_wh_key_001'))),
        (b) => b.toString(16).padStart(2, '0')
      ).join('');
      sqlite
        .prepare(
          `INSERT INTO seller_sepay_configs (
             seller_id, is_enabled, bank_name, account_number, account_holder, payment_prefix,
             webhook_key_hash, admin_locked, admin_lock_reason, created_at, updated_at
           ) VALUES (?, 1, 'MB', '999000111', 'PLAN09', 'P09', ?, 1, 'INTERNAL_CONFIDENTIAL_LOCK_REASON', ?, ?)`
        )
        .run(sellerId, sepayKeyHash, nowIso, nowIso);

      const unsignedLockedRes = await callWorker(
        `https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/${sellerId}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Apikey wrong_key_123' },
          body: JSON.stringify({ id: 9991, transferType: 'in', transferAmount: 50000, content: 'P09123' }),
        },
        env
      );
      assert.equal(unsignedLockedRes.status, 401, 'Unsigned request to locked SePay webhook must return 401 (no pre-auth 403 oracle)');
      const unsignedBodyText = await unsignedLockedRes.text();
      assert.ok(!unsignedBodyText.includes('INTERNAL_CONFIDENTIAL_LOCK_REASON'), 'Must never leak admin_lock_reason');

      // affiliate-postback > 64 KB body cap returns 413 pre-D1
      const oversizedPostback = await callWorker(
        'https://universal-mall-shop.pages.dev/api/webhooks/affiliate-postback',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-WCG-Signature': 't=1,v1=00' },
          body: JSON.stringify({ pad: 'A'.repeat(70000) }),
        },
        env
      );
      assert.equal(oversizedPostback.status, 413, 'Oversized affiliate-postback payload must return 413');

      // SSRF hardening
      assert.equal(isSafeExternalUrl('https://user:pass@example.com/hook'), false, 'Must reject URL with userinfo');
      assert.equal(isSafeExternalUrl('https://localhost./hook'), false, 'Must reject trailing-dot localhost');
      assert.equal(isSafeExternalUrl('https://metadata.goog/computeMetadata/v1/'), false, 'Must reject metadata.goog');
      assert.equal(isSafeExternalUrl('https://box.localdomain/hook'), false, 'Must reject .localdomain');
      assert.equal(isSafeExternalUrl('https://1.0.0.127.in-addr.arpa/hook'), false, 'Must reject .arpa');
      assert.equal(isSafeExternalUrl('https://hooks.example.org/webhook'), true, 'Valid external HTTPS URL must be allowed');
    });

    const seedStoreKey = async (id: string, targetSellerId: string, scope: string, name: string): Promise<string> => {
      const { rawKey, keyPrefix } = generateStoreApiKey(targetSellerId);
      const hash = await computeSha256(rawKey);
      sqlite
        .prepare(
          `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, datetime('now'))`
        )
        .run(id, targetSellerId, name, hash, keyPrefix, scope);
      return rawKey;
    };

    const seedUserAiKey = async (params: {
      id: string;
      memberId: string;
      name: string;
      scopes: string[];
      dailySpendLimit?: number;
      perOrderSpendLimit?: number;
      autoApprovePay?: boolean;
      requireConfirmNewSeller?: boolean;
      minSellerTrustScore?: number;
    }): Promise<string> => {
      const { rawKey, keyPrefix, keyHash } = await generateUserAiApiKey(params.memberId);
      sqlite
        .prepare(
          `INSERT INTO user_ai_api_keys (
             id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
             daily_spend_limit, require_confirm_new_seller, min_seller_trust_score, is_active, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))`
        )
        .run(
          params.id,
          params.memberId,
          params.name,
          keyHash,
          keyPrefix,
          JSON.stringify(params.scopes),
          JSON.stringify({
            payment_enabled: false,
            wallet_view: false,
            auto_approve_pay: params.autoApprovePay !== false,
            per_order_spend_limit: params.perOrderSpendLimit ?? 5000000,
          }),
          params.dailySpendLimit ?? 5000000,
          params.requireConfirmNewSeller ? 1 : 0,
          params.minSellerTrustScore ?? 0
        );
      return rawKey;
    };

    // ── T3: Seller MCP Scopes, fulfill_manual_order DELIVERED+CAS, 135-code chunking, moderation/affiliate/0h warranty ──
    await test('T3: Seller MCP enforces strict scopes, DELIVERED+CAS, <=200 chunked code push, moderation, and warranty_hours=0', async () => {
      const prodScopeRaw = await seedStoreKey('sak_p09_prod', sellerId, 'PRODUCTS', 'Products Only Key');
      const ordersScopeRaw = await seedStoreKey('sak_p09_ord', sellerId, 'ORDERS', 'Orders Only Key');
      const fullScopeRaw = await seedStoreKey('sak_p09_full', sellerId, 'FULL', 'Full Store Key');

      const callSellerMcp = async (apiKey: string, name: string, args: Record<string, any>) => {
        const res = await callWorker(
          'https://universal-mall-shop.pages.dev/api/mcp/seller',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Store-Key': apiKey, 'X-Device-Id': 'dev_p09_seller_1' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
          },
          env
        );
        return (await res.json()) as any;
      };

      // Scope isolation: PRODUCTS key blocked on push_vault_codes; ORDERS key blocked on create_product
      const deniedPush = await callSellerMcp(prodScopeRaw, 'push_vault_codes', {
        product_id: 'prod_any',
        codes: ['C1'],
      });
      assert.equal(deniedPush.result?.isError, true, 'PRODUCTS-scoped key must be denied push_vault_codes');
      assert.equal(deniedPush.result?.structuredContent?.code, 'SCOPE_PRODUCTS_ONLY');

      const deniedCreate = await callSellerMcp(ordersScopeRaw, 'create_product', {
        name: 'Clean Software Key',
        price_core: 25000,
      });
      assert.equal(deniedCreate.result?.isError, true, 'ORDERS-scoped key must be denied create_product');
      assert.equal(deniedCreate.result?.structuredContent?.code, 'SCOPE_ORDERS_ONLY');

      // Prohibited listing rejected by deterministic moderation rules
      const modRejected = await callSellerMcp(fullScopeRaw, 'create_product', {
        name: 'Contact Zalo 0901234567 for private transfer',
        price_core: 25000,
      });
      assert.equal(modRejected.result?.isError, true, 'Off-platform lure listing must be rejected by moderation rules');
      assert.equal(modRejected.result?.structuredContent?.code, 'DETERMINISTIC_RULE_REJECTED');

      // Create product with explicit warranty_hours = 0 -> stored as 0 + warranty_type = 'NONE'
      const createdZero = await callSellerMcp(fullScopeRaw, 'create_product', {
        name: 'Zero Warranty License Key',
        price_core: 30000,
        warranty_hours: 0,
      });
      assert.notEqual(createdZero.result?.isError, true, `Unexpected create_product error: ${JSON.stringify(createdZero)}`);
      const zeroProdId = String(createdZero.result.structuredContent.product.id);
      assert.equal(createdZero.result.structuredContent.product.warranty_hours, 0);
      assert.equal(createdZero.result.structuredContent.product.warranty_type, 'NONE');

      // push_vault_codes rejects > 200 codes and succeeds with 135 codes via chunked <= 100 db.batch()
      const over200 = await callSellerMcp(fullScopeRaw, 'push_vault_codes', {
        product_id: zeroProdId,
        codes: Array.from({ length: 201 }, (_, i) => `OVER-${i}`),
      });
      assert.equal(over200.result?.structuredContent?.code, 'TOO_MANY_CODES');

      const batch135 = await callSellerMcp(fullScopeRaw, 'push_vault_codes', {
        product_id: zeroProdId,
        codes: Array.from({ length: 135 }, (_, i) => `P09-KEY-${String(i).padStart(4, '0')}`),
      });
      assert.notEqual(batch135.result?.isError, true);
      assert.equal(batch135.result.structuredContent.inserted_count, 135);
      const stockRow = sqlite.prepare('SELECT stock_quantity FROM seller_products WHERE id = ?').get(zeroProdId) as any;
      assert.equal(Number(stockRow?.stock_quantity), 135, '135 chunked codes must sync stock_quantity = 135');

      // fulfill_manual_order transitions PAID -> DELIVERED (never COMPLETED) and blocks already-refunded order
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, payment_method, payment_channel, product_type, created_at, updated_at
           ) VALUES ('ord_p09_manual_1', 'P09M-1', ?, ?, ?, 'Manual Svc', 'universal-digital', 40000, 'PAID', 'CORE', 'CORE', 'digital', ?, ?)`
        )
        .run(buyerId, sellerId, zeroProdId, nowIso, nowIso);
      const fulfillRes = await callSellerMcp(ordersScopeRaw, 'fulfill_manual_order', {
        order_id: 'ord_p09_manual_1',
        fulfillment_note: 'Delivered via manual setup',
      });
      assert.notEqual(fulfillRes.result?.isError, true);
      assert.equal(fulfillRes.result.structuredContent.status, 'DELIVERED', 'fulfill_manual_order must set status=DELIVERED, not COMPLETED');
      const ordAfterFulfill = sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'ord_p09_manual_1'").get() as any;
      assert.equal(ordAfterFulfill?.status, 'DELIVERED');

      // Affiliate product lock on update_product
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, is_affiliate, origin_product_id, resell_map_price, created_at, updated_at
           ) VALUES ('prod_p09_aff', ?, 'universal-digital', 'digital_service', 'Affiliate Item', '/package-placeholder.svg', 50000, '24H', 24, 'AUTO', 'APPROVED', 'digital', 'digital_service', 'AUTO_VAULT', 1, 'prod_origin_x', 45000, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      const affMutate = await callSellerMcp(fullScopeRaw, 'update_product', {
        product_id: 'prod_p09_aff',
        price_core: 10000,
      });
      assert.equal(affMutate.result?.structuredContent?.code, 'AFFILIATE_LISTING_LOCKED');
    });

    // ── T4: Buyer MCP multi-qty, self-purchase/affiliate guards, trial scoping, bundle atomic conversion & Discord hold release ──
    await test('T4: Buyer MCP fixes multi-qty orders, bundle conversion, trial trust/scope guards & Discord real-schema hold release', async () => {
      const buyerKeyRaw = await seedUserAiKey({
        id: 'uak_p09_buyer',
        memberId: buyerId,
        name: 'Buyer MCP Key',
        scopes: ['shopping', 'digital'],
        dailySpendLimit: 5000000,
        perOrderSpendLimit: 5000000,
        autoApprovePay: true,
        requireConfirmNewSeller: false,
        minSellerTrustScore: 80,
      });
      const ownerBuyerKeyRaw = await seedUserAiKey({
        id: 'uak_p09_owner',
        memberId: ownerId,
        name: 'Owner Buying Own Shop',
        scopes: ['shopping'],
        autoApprovePay: true,
        requireConfirmNewSeller: false,
      });

      const callBuyerMcp = async (apiKey: string, name: string, args: Record<string, any>, urlPath = '/api/mcp/buyer') => {
        const res = await callWorker(
          `https://universal-mall-shop.pages.dev${urlPath}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': apiKey, 'X-Device-Id': 'dev_p09_buyer_1' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
          },
          env
        );
        return (await res.json()) as any;
      };

      // Seed an APPROVED AUTO_VAULT product with 6 live IN_STOCK codes (and inflated stock_quantity=99 to verify live count is authoritative)
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, stock_quantity, is_paused, created_at, updated_at
           ) VALUES ('prod_p09_multi', ?, 'universal-digital', 'digital_service', 'Multi Qty Key', '/package-placeholder.svg', 20000, '24H', 24, 'AUTO', 'APPROVED', 'digital', 'digital_service', 'AUTO_VAULT', 99, 0, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      for (let i = 1; i <= 6; i++) {
        sqlite
          .prepare(
            `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
             VALUES (?, ?, 'prod_p09_multi', 'enc_val', ?, 'IN_STOCK', ?, ?)`
          )
          .run(`sc_p09_m_${i}`, sellerId, `hash_p09_m_${i}`, nowIso, nowIso);
      }

      // Self-purchase blocked
      const selfBuy = await callBuyerMcp(ownerBuyerKeyRaw, 'create_direct_order', {
        product_id: 'prod_p09_multi',
        quantity: 1,
      });
      assert.equal(selfBuy.result?.structuredContent?.code, 'SELF_PURCHASE_FORBIDDEN');

      // Affiliate direct MCP blocked
      const affBuy = await callBuyerMcp(buyerKeyRaw, 'create_direct_order', {
        product_id: 'prod_p09_aff',
        quantity: 1,
      });
      assert.equal(affBuy.result?.structuredContent?.code, 'AFFILIATE_MCP_USE_WEB_CHECKOUT');

      // Live AUTO_VAULT stock count beats stale stock_quantity=99
      const overStockBuy = await callBuyerMcp(buyerKeyRaw, 'create_direct_order', {
        product_id: 'prod_p09_multi',
        quantity: 7,
      });
      assert.equal(overStockBuy.result?.structuredContent?.code, 'OUT_OF_STOCK');

      // Multi-quantity (qty=3) creates 3 child seller_orders rows sharing parent_order_id and shop_qr_group_code AND reserves 3 codes
      const multiBuy = await callBuyerMcp(buyerKeyRaw, 'create_direct_order', {
        product_id: 'prod_p09_multi',
        quantity: 3,
      });
      assert.notEqual(multiBuy.result?.isError, true, `Unexpected multiBuy error: ${JSON.stringify(multiBuy)}`);
      const multiOut = multiBuy.result.structuredContent;
      assert.equal(multiOut.order_ids.length, 3, 'quantity=3 must create 3 child seller_orders');
      const childRows = sqlite
        .prepare('SELECT id, code_id, price_core, shop_qr_group_code FROM seller_orders WHERE parent_order_id = ?')
        .all(multiOut.parent_order_id) as any[];
      assert.equal(childRows.length, 3);
      assert.ok(
        childRows.every((r) => Boolean(r.code_id)),
        'Non-RFQ AUTO_VAULT create_direct_order must reserve IN_STOCK code_id on every child order'
      );
      const reservedForMulti = sqlite
        .prepare(`SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_p09_multi' AND status = 'RESERVED'`)
        .get() as any;
      assert.equal(Number(reservedForMulti?.cnt), 3, '3 vault codes must be marked RESERVED atomically');
      assert.equal(
        childRows.reduce((s, r) => s + Number(r.price_core), 0),
        60000,
        'Child order prices must sum cleanly to total_core'
      );
      assert.ok(childRows.every((r) => r.shop_qr_group_code === multiOut.order_code));

      // MANUAL_SERVICE create_direct_order atomically decrements stock_quantity & enforces stock >= quantity
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, stock_quantity, is_paused, created_at, updated_at
           ) VALUES ('prod_p09_mansvc', ?, 'universal-digital', 'digital_service', 'Manual Setup Svc', '/package-placeholder.svg', 15000, '24H', 24, 'MANUAL', 'APPROVED', 'digital', 'digital_service', 'MANUAL_SERVICE', 5, 0, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      const manBuy = await callBuyerMcp(buyerKeyRaw, 'create_direct_order', {
        product_id: 'prod_p09_mansvc',
        quantity: 2,
      });
      assert.notEqual(manBuy.result?.isError, true, `Unexpected manual service buy error: ${JSON.stringify(manBuy)}`);
      const manStockAfter = sqlite.prepare("SELECT stock_quantity FROM seller_products WHERE id = 'prod_p09_mansvc'").get() as any;
      assert.equal(Number(manStockAfter?.stock_quantity), 3, 'MANUAL_SERVICE order qty=2 must decrement stock_quantity from 5 to 3');
      const manOverBuy = await callBuyerMcp(buyerKeyRaw, 'create_direct_order', {
        product_id: 'prod_p09_mansvc',
        quantity: 4,
      });
      assert.equal(manOverBuy.result?.structuredContent?.code, 'OUT_OF_STOCK');

      // request_product_trial enforces min_seller_trust_score & scopedSeller
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, is_paused, created_at, updated_at
           ) VALUES ('prod_p09_low_trust', ?, 'universal-digital', 'digital_service', 'Low Trust Trial', '/package-placeholder.svg', 15000, '24H', 24, 'AUTO', 'APPROVED', 'digital', 'digital_service', 'AUTO_VAULT', 0, ?, ?)`
        )
        .run(otherSellerId, nowIso, nowIso);
      const lowTrustTrial = await callBuyerMcp(buyerKeyRaw, 'request_product_trial', {
        product_id: 'prod_p09_low_trust',
      });
      assert.equal(lowTrustTrial.result?.structuredContent?.code, 'SELLER_TRUST_SCORE_BELOW_KEY_MIN');

      const wrongShopTrial = await callBuyerMcp(
        buyerKeyRaw,
        'request_product_trial',
        { product_id: 'prod_p09_low_trust' },
        '/api/mcp/stores/plan09-store'
      );
      assert.equal(wrongShopTrial.result?.structuredContent?.code, 'SELLER_SCOPE_MISMATCH');

      // create_bundle_direct_order converts quote + increments used_count + creates 2 child rows + locks 2 codes
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, stock_quantity, is_paused, created_at, updated_at
           ) VALUES ('prod_p09_b2', ?, 'universal-digital', 'digital_service', 'Bundle SKU 2', '/package-placeholder.svg', 30000, '24H', 24, 'AUTO', 'APPROVED', 'digital', 'digital_service', 'AUTO_VAULT', 2, 0, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
           VALUES ('sc_p09_b2_1', ?, 'prod_p09_b2', 'enc_b2', 'hash_p09_b2_1', 'IN_STOCK', ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_bundle_campaigns (
             id, seller_id, title_vi, title_en, required_pick_count, discount_type, discount_value,
             allow_voucher_stacking, max_uses_per_buyer, total_quota, used_count, status, version, created_at, updated_at
           ) VALUES ('camp_p09_1', ?, 'Combo 2', 'Combo 2', 2, 'PERCENT', 10, 0, 5, 10, 0, 'ACTIVE', 1, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
           VALUES ('digital_feature.pick_bundle', '{"enabled":true,"version":1,"updated_at":null,"updated_by":null,"config":{"quote_ttl_minutes":15,"allow_voucher_stacking":false}}', ?)`
        )
        .run(nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_bundle_items (id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, created_at)
           VALUES ('bi_p09_1', 'camp_p09_1', ?, 'prod_p09_multi', 'default', 2, 1, ?),
                  ('bi_p09_2', 'camp_p09_1', ?, 'prod_p09_b2', 'default', 2, 2, ?)`
        )
        .run(sellerId, nowIso, sellerId, nowIso);

      const bundleRes = await callBuyerMcp(buyerKeyRaw, 'create_bundle_direct_order', {
        campaign_id: 'camp_p09_1',
        selections: [
          { product_id: 'prod_p09_multi', quantity: 1 },
          { product_id: 'prod_p09_b2', quantity: 1 },
        ],
      });
      assert.notEqual(bundleRes.result?.isError, true, `Unexpected bundle error: ${JSON.stringify(bundleRes)}`);
      const bOut = bundleRes.result.structuredContent;
      assert.equal(bOut.order_ids.length, 2, 'Bundle must create 2 child seller_orders rows from q.units');
      assert.ok(bOut.quote_id, 'Bundle must return real quote_id');
      const quoteRow = sqlite.prepare('SELECT status, parent_order_id FROM digital_bundle_quotes WHERE id = ?').get(bOut.quote_id) as any;
      assert.equal(quoteRow?.status, 'CONVERTED');
      assert.equal(quoteRow?.parent_order_id, bOut.parent_order_id);
      const campRow = sqlite.prepare("SELECT used_count FROM digital_bundle_campaigns WHERE id = 'camp_p09_1'").get() as any;
      assert.equal(Number(campRow?.used_count), 1, 'Campaign used_count must increment atomically');

      // Discord expired hold release runs cleanly against real production schema (seller_discord_bot_sessions)
      const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             code_id, price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at
           ) VALUES ('ord_p09_disc_1', 'DISC-1', ?, ?, 'prod_p09_multi', 'Discord Key', 'universal-digital', 'sc_p09_m_6', 20000, 'PENDING_PAYMENT', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', ?, ?, ?)`
        )
        .run(buyerId, sellerId, pastIso, pastIso, pastIso);
      sqlite
        .prepare(`UPDATE seller_codes SET status = 'RESERVED', order_id = 'ord_p09_disc_1' WHERE id = 'sc_p09_m_6'`)
        .run();
      sqlite
        .prepare(
          `INSERT INTO seller_discord_bot_sessions (
             id, seller_id, parent_order_id, order_id, order_code, bot_mode, application_id,
             discord_user_id, token_expires_at, delivery_status, created_at
           ) VALUES ('dbs_p09_1', ?, 'pord_disc_1', 'ord_p09_disc_1', 'DISC-1', 'PLATFORM_SHARED', 'app_p09', 'disc_u_1', ?, 'PENDING', ?)`
        )
        .run(sellerId, pastIso, pastIso);
      const discRelease = await releaseExpiredDiscordBotHolds(db);
      assert.equal(discRelease.expiredOrders, 1, 'Expired Discord hold must release on real prod schema');
      assert.equal(discRelease.expiredSessions, 1, 'Expired Discord session must transition to CANCELLED_EXPIRED');
      const releasedCode = sqlite.prepare("SELECT status, order_id FROM seller_codes WHERE id = 'sc_p09_m_6'").get() as any;
      assert.equal(releasedCode?.status, 'IN_STOCK');
      assert.equal(releasedCode?.order_id, null);
    });

    // ── T5: Post-Refund Code & R2 Download Revocation Across All 3 Refunded Statuses (F-L4-01) ──
    await test('T5: Refunds atomically clear delivered/replacement codes & revoke R2 grants; all APIs block refunded downloads/codes', async () => {
      // Seed release + 3 paid orders + R2 grants for direct quick-resolve, supplier failure, and admin escrow refund
      sqlite
        .prepare(
          `INSERT INTO seller_product_releases (
             id, product_id, seller_id, version, file_name, r2_key, content_type,
             file_size_bytes, sha256_hex, status, created_at, updated_at
           ) VALUES ('rel_p09_1', 'prod_p09_multi', ?, '1.0.0', 'asset.zip', 'r2/p09/asset.zip', 'application/zip', 16, 'abcd', 'ACTIVE', ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);

      // 5a: Direct refund via handleSellerDisputeQuickResolveRoute
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, delivered_code, replacement_code, payment_method, payment_channel, product_type, created_at, updated_at
           ) VALUES ('ord_p09_ref_direct', 'P09RD-1', ?, ?, 'prod_p09_multi', 'Direct R2', 'universal-digital', 30000, 'DISPUTED', 'SECRET-CODE-A', 'SECRET-REPL-A', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', ?, ?)`
        )
        .run(buyerId, sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_disputes (
             id, order_id, buyer_member_id, seller_id, reason, detail, seller_replacement_code, status, created_at, updated_at
           ) VALUES ('disp_p09_direct', 'ord_p09_ref_direct', ?, ?, 'INVALID_CODE', 'bad', 'SECRET-DISP-REPL-A', 'OPEN', ?, ?)`
        )
        .run(buyerId, sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, download_count, max_downloads, status, created_at, updated_at
           ) VALUES ('dfg_p09_direct', 'ord_p09_ref_direct', 'prod_p09_multi', ?, ?, 'rel_p09_1', 'PINNED_VERSION', 0, 5, 'ACTIVE', ?, ?)`
        )
        .run(sellerId, buyerId, nowIso, nowIso);

      const quickRefRes = await handleSellerDisputeQuickResolveRoute(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/disputes/disp_p09_direct/quick-resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerTok}` },
            body: JSON.stringify({
              action: 'CONFIRM_DIRECT_REFUND',
              tx_reference: 'BANK-REF-001',
              refund_channel: 'BANK_TRANSFER',
            }),
          }),
          env,
        },
        'disp_p09_direct'
      );
      assert.equal(quickRefRes.status, 200);
      const ordDirectAfter = sqlite.prepare("SELECT status, delivered_code, replacement_code FROM seller_orders WHERE id = 'ord_p09_ref_direct'").get() as any;
      assert.equal(ordDirectAfter?.status, 'REFUNDED');
      assert.equal(ordDirectAfter?.delivered_code, null);
      assert.equal(ordDirectAfter?.replacement_code, null);
      const dispDirectAfter = sqlite.prepare("SELECT seller_replacement_code FROM seller_disputes WHERE id = 'disp_p09_direct'").get() as any;
      assert.equal(dispDirectAfter?.seller_replacement_code, null);
      const grantDirectAfter = sqlite.prepare("SELECT status FROM digital_file_grants WHERE id = 'dfg_p09_direct'").get() as any;
      assert.equal(grantDirectAfter?.status, 'REVOKED');

      // 5b: Supplier error refund (REFUNDED_SUPPLIER_ERROR) clears codes & revokes R2 grant
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, delivered_code, replacement_code, payment_method, payment_channel, product_type, created_at, updated_at
           ) VALUES ('ord_p09_ref_sup', 'P09RS-1', ?, ?, 'prod_p09_multi', 'Sup Order', 'universal-digital', 35000, 'PAID', 'SECRET-CODE-SUP', 'SECRET-REPL-SUP', 'CORE', 'CORE', 'digital', ?, ?)`
        )
        .run(buyerId, sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, download_count, max_downloads, status, created_at, updated_at
           ) VALUES ('dfg_p09_sup', 'ord_p09_ref_sup', 'prod_p09_multi', ?, ?, 'rel_p09_1', 'PINNED_VERSION', 0, 5, 'ACTIVE', ?, ?)`
        )
        .run(sellerId, buyerId, nowIso, nowIso);
      const supRefRes = await refundSupplierOrder(db, {
        orderId: 'ord_p09_ref_sup',
        orderTable: 'seller_orders',
        buyerMemberId: buyerId,
        buyerEmail: 'p09_buyer@test.local',
        refundAmountCore: 35000,
        reason: 'Supplier timeout',
      });
      assert.equal(supRefRes.ok, true);
      const ordSupAfter = sqlite.prepare("SELECT status, delivered_code, replacement_code FROM seller_orders WHERE id = 'ord_p09_ref_sup'").get() as any;
      assert.equal(ordSupAfter?.status, 'REFUNDED_SUPPLIER_ERROR');
      assert.equal(ordSupAfter?.delivered_code, null);
      assert.equal(ordSupAfter?.replacement_code, null);
      const grantSupAfter = sqlite.prepare("SELECT status FROM digital_file_grants WHERE id = 'dfg_p09_sup'").get() as any;
      assert.equal(grantSupAfter?.status, 'REVOKED');

      // 5c: Admin escrow refund via resolveAdminDispute revokes codes & R2 grant inside the same atomic batch
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, delivered_code, replacement_code, payment_method, payment_channel, product_type, created_at, updated_at
           ) VALUES ('ord_p09_ref_esc', 'P09RE-1', ?, ?, 'prod_p09_multi', 'Escrow Order', 'universal-digital', 45000, 'DISPUTED', 'SECRET-CODE-ESC', 'SECRET-REPL-ESC', 'CORE', 'CORE', 'digital', ?, ?)`
        )
        .run(buyerId, sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_disputes (
             id, order_id, buyer_member_id, seller_id, reason, detail, seller_replacement_code, status, created_at, updated_at
           ) VALUES ('disp_p09_esc', 'ord_p09_ref_esc', ?, ?, 'INVALID_CODE', 'bad', 'SECRET-DISP-REPL-ESC', 'OPEN', ?, ?)`
        )
        .run(buyerId, sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, download_count, max_downloads, status, created_at, updated_at
           ) VALUES ('dfg_p09_esc', 'ord_p09_ref_esc', 'prod_p09_multi', ?, ?, 'rel_p09_1', 'PINNED_VERSION', 0, 5, 'ACTIVE', ?, ?)`
        )
        .run(sellerId, buyerId, nowIso, nowIso);
      const escRefRes = await resolveAdminDispute(db, {
        orderId: 'ord_p09_ref_esc',
        isSellerOrder: true,
        action: 'REFUND_BUYER',
        adminId: 'admin_p09',
        note: 'Refunded by admin',
      });
      assert.equal(escRefRes.success, true);
      const ordEscAfter = sqlite.prepare("SELECT status, delivered_code, replacement_code FROM seller_orders WHERE id = 'ord_p09_ref_esc'").get() as any;
      assert.equal(ordEscAfter?.status, 'REFUNDED');
      assert.equal(ordEscAfter?.delivered_code, null);
      assert.equal(ordEscAfter?.replacement_code, null);
      const grantEscAfter = sqlite.prepare("SELECT status FROM digital_file_grants WHERE id = 'dfg_p09_esc'").get() as any;
      assert.equal(grantEscAfter?.status, 'REVOKED');

      // 5d: Even if an orphan ACTIVE grant exists on a REFUNDED order, BOTH /sign and GET download return 403 GRANT_REVOKED
      sqlite
        .prepare(`UPDATE digital_file_grants SET status = 'ACTIVE' WHERE id = 'dfg_p09_sup'`)
        .run();
      const signBlocked = await handleSignedDownloadRoute(
        new Request('https://universal-mall-shop.pages.dev/api/downloads/dfg_p09_sup/sign', {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerTok}` },
        }),
        env,
        'dfg_p09_sup',
        true
      );
      assert.equal(signBlocked.status, 403, 'POST /api/downloads/:id/sign must reject refunded order even if grant row is ACTIVE');

      const signedPreRefund = await signDownloadGrantUrl({ grantId: 'dfg_p09_sup', env });
      assert.equal(signedPreRefund.ok, true);
      const envWithBucket = {
        ...env,
        DIGITAL_ASSETS_BUCKET: {
          get: async () => ({ body: new ReadableStream(), size: 4, httpMetadata: {} }),
        },
      };
      const streamBlocked = await handleSignedDownloadRoute(
        new Request(`https://universal-mall-shop.pages.dev${signedPreRefund.url}`),
        envWithBucket,
        'dfg_p09_sup',
        false
      );
      assert.equal(streamBlocked.status, 403, 'GET /api/downloads/:id must reject refunded order even with valid pre-refund signature');

      // 5e: /api/orders/status masks REFUNDED direct order even when payment_status = 'PAID'
      sqlite
        .prepare(
          `INSERT INTO orders (
             id, order_code, product_id, product_title, product_type, quantity, unit_price, subtotal_amount, total_amount,
             customer_name, customer_phone, member_id, buyer_email,
             status, payment_status, escrow_status, delivered_codes, created_at
           ) VALUES ('ord_legacy_ref_1', 'LEG-REF-1', 'prod_x', 'Legacy Item', 'digital', 1, 10000, 10000, 10000, 'Plan09 Buyer', '0900000000', ?, 'p09_buyer@test.local', 'REFUNDED_SUPPLIER_ERROR', 'PAID', 'REFUNDED', '["LEAKED-CODE"]', ?)`
        )
        .run(buyerId, nowIso);
      const legacyStatusRes = await callWorker(
        'https://universal-mall-shop.pages.dev/api/orders/status?orderId=ord_legacy_ref_1',
        { method: 'GET', headers: { Authorization: `Bearer ${buyerTok}` } },
        env
      );
      const legacyStatusJson: any = await legacyStatusRes.json();
      assert.deepEqual(legacyStatusJson.order?.deliveredCodes, [], 'Refunded legacy order with payment_status=PAID must return empty deliveredCodes');
    });

    // ── T6: Strict warranty_hours = 0, Telegram HTML split, Event Webhook Circuit Reset, REMOTE_MCP expiry & Fail-Closed Guards ──
    await test('T6: warranty_hours=0 preserved, Telegram HTML splits safely, webhook circuit resets, REMOTE_MCP restores & D1 errors fail closed', async () => {
      // Strict warranty_hours = 0 in readWarrantyHoursFromOrderSnapshot and recordEscrowHold
      assert.equal(
        readWarrantyHoursFromOrderSnapshot({ warranty_hours: 0, contract_snapshot_json: JSON.stringify({ warranty_hours: 0 }) }, 48),
        0
      );
      const beforeHoldMs = Date.now();
      const zeroHold = await recordEscrowHold(db, {
        orderId: 'ord_p09_zero_hold',
        sellerId,
        amountCore: 10000,
        productType: 'digital',
        warrantyHours: 0,
        actor: 'test_p09',
      });
      assert.equal(zeroHold.success, true);
      const holdDeltaMs = Date.parse(zeroHold.holdUntil) - beforeHoldMs;
      assert.ok(holdDeltaMs < 60_000, `0h warranty holdUntil must not be inflated to 48h (delta=${holdDeltaMs}ms)`);

      // Tag-safe Telegram HTML splitting preserves balanced <code> tags even on oversized code lines
      const longLines = [
        ...Array.from({ length: 12 }, (_, i) => `${i + 1}. <code>KEY-${'X'.repeat(120)}-${i}</code>`),
        `13. <code>${'Z'.repeat(1400)}</code>`,
      ];
      const chunks = splitTelegramHtmlMessage({
        header: '<b>Order Keys</b>',
        lines: longLines,
        maxChars: 1000,
      });
      assert.ok(chunks.length >= 4, `Expected >=4 chunks, got ${chunks.length}`);
      for (const ch of chunks) {
        const opens = (ch.match(/<code>/g) || []).length;
        const closes = (ch.match(/<\/code>/g) || []).length;
        assert.equal(opens, closes, 'Every Telegram HTML chunk must have balanced <code>...</code> tags');
      }

      // Seller event webhook resets circuit breaker on URL change / re-enable & atomically updates failures
      const whSave = await upsertSellerEventWebhook({
        db,
        env,
        sellerId,
        targetUrl: 'https://hooks.example.org/p09-v1',
        events: ['order.paid'],
        isActive: true,
        skipDnsCheck: true,
      });
      assert.equal(whSave.ok, true);
      const futureOpen = new Date(Date.now() + 900_000).toISOString();
      sqlite
        .prepare(`UPDATE seller_event_webhooks SET consecutive_failures = 5, circuit_open_until = ? WHERE seller_id = ?`)
        .run(futureOpen, sellerId);

      const whReset = await upsertSellerEventWebhook({
        db,
        env,
        sellerId,
        targetUrl: 'https://hooks.example.org/p09-v2',
        events: ['order.paid'],
        isActive: true,
        skipDnsCheck: true,
      });
      assert.equal(whReset.ok, true);
      const whRowAfterReset = sqlite
        .prepare('SELECT consecutive_failures, circuit_open_until FROM seller_event_webhooks WHERE seller_id = ?')
        .get(sellerId) as any;
      assert.equal(Number(whRowAfterReset?.consecutive_failures), 0, 'Changing webhook URL must reset consecutive_failures');
      assert.equal(whRowAfterReset?.circuit_open_until, null, 'Changing webhook URL must clear circuit_open_until');

      // Failed dispatch increments consecutive_failures atomically in SQL
      const dispFail = await dispatchSellerEventWebhook({
        db,
        env,
        sellerId,
        eventType: 'order.paid',
        data: { order_id: 'ord_wh_1' },
        skipDnsCheck: true,
        fetchImpl: async () => new Response('down', { status: 500 }),
      });
      assert.equal(dispFail.delivered, false);
      const whRowAfterFail = sqlite
        .prepare('SELECT consecutive_failures FROM seller_event_webhooks WHERE seller_id = ?')
        .get(sellerId) as any;
      assert.equal(Number(whRowAfterFail?.consecutive_failures), 1);

      // Expired REMOTE_MCP order must NOT inflate stock_quantity (aligned across Web/MCP/Telegram),
      // while expired MANUAL_SERVICE order DOES restore finite stock_quantity (+1)
      const expiredIso = new Date(Date.now() - 3600 * 1000).toISOString();
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, stock_quantity, is_paused, created_at, updated_at
           ) VALUES ('prod_p09_rmcp', ?, 'universal-digital', 'digital_service', 'Remote MCP Seats', '/package-placeholder.svg', 50000, '24H', 24, 'AUTO', 'APPROVED', 'digital', 'digital_service', 'REMOTE_MCP', 4, 0, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at
           ) VALUES ('ord_p09_rmcp_exp', 'RMCP-EXP-1', ?, ?, 'prod_p09_rmcp', 'Remote MCP Seats', 'universal-digital', 50000, 'PENDING_PAYMENT', 'CORE', 'CORE', 'digital', ?, ?, ?)`
        )
        .run(buyerId, sellerId, expiredIso, expiredIso, expiredIso);
      const expCount = await checkAndExpireSellerOrdersD1(db, 'ord_p09_rmcp_exp', { skipEpochBump: true });
      assert.equal(expCount, 1);
      const rmcpStockAfter = sqlite.prepare("SELECT stock_quantity FROM seller_products WHERE id = 'prod_p09_rmcp'").get() as any;
      assert.equal(Number(rmcpStockAfter?.stock_quantity), 4, 'Expired REMOTE_MCP order must NOT fabricate phantom +1 stock');

      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at
           ) VALUES ('ord_p09_man_exp', 'MAN-EXP-1', ?, ?, 'prod_p09_mansvc', 'Manual Setup Svc', 'universal-digital', 15000, 'PENDING_PAYMENT', 'CORE', 'CORE', 'digital', ?, ?, ?)`
        )
        .run(buyerId, sellerId, expiredIso, expiredIso, expiredIso);
      const manBeforeExp = Number(
        (sqlite.prepare("SELECT stock_quantity FROM seller_products WHERE id = 'prod_p09_mansvc'").get() as any)?.stock_quantity
      );
      const manExpCount = await checkAndExpireSellerOrdersD1(db, 'ord_p09_man_exp', { skipEpochBump: true });
      assert.equal(manExpCount, 1);
      const manAfterExp = Number(
        (sqlite.prepare("SELECT stock_quantity FROM seller_products WHERE id = 'prod_p09_mansvc'").get() as any)?.stock_quantity
      );
      assert.equal(manAfterExp, manBeforeExp + 1, 'Expired MANUAL_SERVICE order must restore +1 stock_quantity');

      // Atomic seller voucher release avoids double decrement
      sqlite
        .prepare(
          `INSERT INTO seller_vouchers (
             id, seller_id, code, title, discount_type, discount_value, min_order_core,
             usage_limit, per_user_limit, used_count, is_active, admin_status, first_shop_order_only, created_at, updated_at
           ) VALUES ('sv_p09_1', ?, 'FIRSTP09', 'First Order', 'FIXED', 5000, 10000, 10, 1, 1, 1, 'APPROVED', 1, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_voucher_redemptions (
             id, voucher_id, voucher_code, seller_id, member_id, order_id, discount_core, slot_no, status, created_at
           ) VALUES ('svred_p09_1', 'sv_p09_1', 'FIRSTP09', ?, ?, 'ord_p09_vrel', 5000, 1, 'ACTIVE', ?)`
        )
        .run(sellerId, buyerId, nowIso);
      await releaseSellerVoucherRedemptionsByOrder(db, 'ord_p09_vrel');
      await releaseSellerVoucherRedemptionsByOrder(db, 'ord_p09_vrel');
      const vAfterRel = sqlite.prepare("SELECT used_count FROM seller_vouchers WHERE id = 'sv_p09_1'").get() as any;
      assert.equal(Number(vAfterRel?.used_count), 0);

      // Fail-closed D1 error checks: Trust Gate, Store API rate-limit & first_shop_order_only voucher check
      const trustFaultDb: any = {
        prepare: (sql: string) => {
          if (sql.includes('seller_orders') || sql.includes('security_logs')) {
            return {
              bind: () => ({
                first: async () => {
                  throw new Error('SIMULATED_D1_OUTAGE');
                },
                all: async () => {
                  throw new Error('SIMULATED_D1_OUTAGE');
                },
                run: async () => {
                  throw new Error('SIMULATED_D1_OUTAGE');
                },
              }),
            };
          }
          return db.prepare(sql);
        },
        batch: (stmts: any[]) => db.batch(stmts),
      };

      const trustOutage = await evaluateAndSyncSellerMcpTrust(trustFaultDb, sellerId);
      assert.equal(trustOutage.eligible, false, 'Trust Gate must fail closed on D1 error');
      assert.equal(trustOutage.reasonCode, 'TRUST_EVALUATION_UNAVAILABLE');

      const voucherDbFault: any = {
        prepare: (sql: string) => {
          if (sql.includes('FROM seller_orders')) {
            return {
              bind: () => ({
                first: async () => {
                  throw new Error('SIMULATED_D1_OUTAGE');
                },
              }),
            };
          }
          return db.prepare(sql);
        },
      };
      const firstShopVoucherFault = await validateSellerVoucherForItems(voucherDbFault, {
        sellerId,
        voucherCode: 'FIRSTP09',
        memberId: buyerId,
        items: [{ product_id: 'prod_p09_multi', subtotal_core: 20000, is_affiliate: 0 }],
      });
      assert.equal(firstShopVoucherFault.valid, false, 'first_shop_order_only check must fail closed on D1 error');

      const keyCheckRaw = await seedStoreKey('sak_p09_fault', sellerId, 'READ_ONLY', 'Rate Limit Fault Key');
      const rateLimitFaultDb: any = {
        prepare: (sql: string) => {
          if (sql.includes('seller_api_call_logs')) {
            return {
              bind: () => ({
                first: async () => {
                  throw new Error('SIMULATED_D1_OUTAGE');
                },
                run: async () => {
                  throw new Error('SIMULATED_D1_OUTAGE');
                },
              }),
            };
          }
          return db.prepare(sql);
        },
      };
      const storeApiFaultRes = await verifyStoreApiAccess(
        new Request('https://universal-mall-shop.pages.dev/api/seller/products', {
          headers: { 'X-Store-Key': keyCheckRaw, 'X-Device-Id': 'dev_fault_1' },
        }),
        { ...env, DB: rateLimitFaultDb },
        { requiredScope: 'READ_ONLY' }
      );
      assert.equal(storeApiFaultRes.authorized, false);
      assert.equal(storeApiFaultRes.status, 503, 'Store API rate-limit D1 fault must fail closed with 503');
    });

    // ── T7: Wave A Critic Regressions (SePay PAYING_CORE atomic abort, Telegram r: R2_GRANT button, SePay warranty_hours=0 fallback) ──
    await test('T7: SePay aborts atomically on PAYING_CORE race, Telegram r: renders dl: for R2_GRANT, SePay preserves 0h warranty without snapshot', async () => {
      const futureIso = new Date(Date.now() + 900 * 1000).toISOString();
      const sepayConfig: any = {
        seller_id: sellerId,
        is_enabled: 1,
        bank_name: 'MB',
        account_number: '999000111',
        account_holder: 'PLAN09',
        payment_prefix: 'P09',
        admin_locked: 0,
      };

      // D1: Concurrent PAYING_CORE lock injected right before db.batch() must abort Direct SePay settlement atomically
      sqlite
        .prepare(
          `INSERT INTO seller_parent_orders (
             id, parent_order_code, buyer_member_id, buyer_email, total_amount,
             payment_method, status, expires_at, created_at, updated_at, payment_channel
           ) VALUES ('pord_p09_race', 'PORD-P09-RACE', ?, 'p09_buyer@test.local', 20000, 'QR_SEPAY', 'PENDING_PAYMENT', ?, ?, ?, 'DIRECT_SEPAY')`
        )
        .run(buyerId, futureIso, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, parent_order_id, order_code, shop_qr_group_code, buyer_member_id, seller_id,
             product_id, product_name, game_slug, code_id, price_core, status,
             payment_method, payment_channel, product_type, expires_at, created_at, updated_at
           ) VALUES ('ord_p09_race', 'pord_p09_race', 'ORD-QR-S-P09RACE1', 'SHP-QR-P09RACE1', ?, ?, 'prod_p09_multi', 'Race Key', 'universal-digital', 'sc_p09_m_5', 20000, 'PENDING_PAYMENT', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', ?, ?, ?)`
        )
        .run(buyerId, sellerId, futureIso, nowIso, nowIso);
      sqlite
        .prepare(`UPDATE seller_codes SET status = 'RESERVED', order_id = 'ord_p09_race' WHERE id = 'sc_p09_m_5'`)
        .run();

      let raceInjected = false;
      const racingDb: any = {
        prepare: (sql: string) => db.prepare(sql),
        batch: async (stmts: any[]) => {
          if (!raceInjected) {
            raceInjected = true;
            sqlite.prepare("UPDATE seller_parent_orders SET status = 'PAYING_CORE' WHERE id = 'pord_p09_race'").run();
          }
          return await db.batch(stmts);
        },
      };

      const raceRes = await settleDirectSepayTransfer(racingDb, env, sepayConfig, {
        sellerId,
        sepayTxId: 'sepay_tx_p09_race_1',
        gateway: 'MB',
        accountNumber: '999000111',
        amount: 20000,
        content: 'SHP-QR-P09RACE1',
      });
      assert.equal(raceInjected, true, 'Simulated PAYING_CORE race must trigger before db.batch()');
      assert.equal(raceRes.status, 'DUPLICATE_PAYMENT', 'Atomic batch guard must abort and return DUPLICATE_PAYMENT');
      const ordRaceAfter = sqlite.prepare("SELECT status FROM seller_orders WHERE id = 'ord_p09_race'").get() as any;
      assert.equal(ordRaceAfter?.status, 'PENDING_PAYMENT', 'Aborted batch must leave child order PENDING_PAYMENT');
      const parentRaceAfter = sqlite.prepare("SELECT status FROM seller_parent_orders WHERE id = 'pord_p09_race'").get() as any;
      assert.equal(parentRaceAfter?.status, 'PAYING_CORE', 'Aborted batch must NOT overwrite PAYING_CORE parent status');

      // D3: Telegram r:<orderId> on real settled R2_FILE order (delivered_code='R2_GRANT:...') emits dl:<grantId> button
      sqlite
        .prepare(
          `INSERT INTO seller_telegram_bots (
             seller_id, bot_public_id, bot_token_encrypted, bot_token_hash, bot_token_prefix,
             bot_username, webhook_secret_encrypted, webhook_secret_hash, is_enabled, approval_status,
             default_lang, lang_code, created_at, updated_at
           ) VALUES (?, 'tgbot_p09', 'enc_tok', 'hash_tok_p09', '123:AA', 'p09_shop_bot', 'enc_sec', 'hash_sec_p09', 1, 'APPROVED', 'en', 'en', ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, delivered_code, payment_method, payment_channel, product_type, created_at, updated_at
           ) VALUES ('ord_p09_tg_r2', 'ORD-TG-R2-1', ?, ?, 'prod_p09_multi', 'Digital Pack', 'universal-digital', 30000, 'PAID', 'R2_GRANT:dfg_p09_tg_r2', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', ?, ?)`
        )
        .run(buyerId, sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, download_count, max_downloads, status, created_at, updated_at
           ) VALUES ('dfg_p09_tg_r2', 'ord_p09_tg_r2', 'prod_p09_multi', ?, ?, 'rel_p09_1', 'PINNED_VERSION', 0, 5, 'ACTIVE', ?, ?)`
        )
        .run(sellerId, buyerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_telegram_bot_orders (
             order_id, seller_id, bot_public_id, telegram_user_id, telegram_chat_id,
             delivery_notify_status, owner_notify_status, created_at, updated_at
           ) VALUES ('ord_p09_tg_r2', ?, 'tgbot_p09', '99001122', '99001122', 'PENDING', 'SENT', ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);

      const tgSentPayloads: Array<{ url: string; body: any }> = [];
      const tgFetchMock: typeof fetch = async (input: any, init?: any) => {
        const url = typeof input === 'string' ? input : input.url;
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        tgSentPayloads.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 101 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const botRow = sqlite.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ?').get(sellerId) as any;
      const tgRes = await processSellerTelegramUpdate({
        db,
        env: { ...env, fetchImpl: tgFetchMock },
        bot: botRow,
        seller: { id: sellerId, name: 'Plan09 Store', slug: 'plan09-store', owner_member_id: ownerId },
        botToken: '123456:synthetic_bot_token',
        origin: 'https://universal-mall-shop.pages.dev',
        update: {
          update_id: 777001,
          callback_query: {
            id: 'cb_p09_r2',
            from: { id: 99001122, username: 'p09tg', first_name: 'Plan09', language_code: 'en' },
            message: { chat: { id: 99001122, type: 'private' } },
            data: 'r:ord_p09_tg_r2',
          },
        },
      });
      assert.equal(tgRes.handled, true);
      const sendMsgCalls = tgSentPayloads.filter((p) => p.url.endsWith('/sendMessage'));
      assert.ok(sendMsgCalls.length >= 1, 'Telegram r: handler must send delivery message');
      const r2Msg = sendMsgCalls[0].body;
      const allCallbacks = (r2Msg.reply_markup?.inline_keyboard || [])
        .flat()
        .map((btn: any) => String(btn.callback_data || ''));
      assert.ok(
        allCallbacks.includes('dl:dfg_p09_tg_r2'),
        `Telegram r: for R2_FILE must render dl:dfg_p09_tg_r2 button (got callbacks=${JSON.stringify(allCallbacks)})`
      );
      assert.ok(
        !String(r2Msg.text || '').includes('R2_GRANT:'),
        'Telegram r: for R2_FILE must NOT print raw R2_GRANT: marker as a license key'
      );

      // D5: Direct SePay settlement of a warranty_hours=0 product with contract_snapshot_json=NULL must NOT inflate hold_until to +48h
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, stock_quantity, is_paused, created_at, updated_at
           ) VALUES ('prod_p09_zero_sepay', ?, 'universal-digital', 'digital_service', 'Zero Warranty Service', '/package-placeholder.svg', 18000, 'NONE', 0, 'MANUAL', 'APPROVED', 'digital', 'digital_service', 'MANUAL_SERVICE', 5, 0, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, shop_qr_group_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
             price_core, status, payment_method, payment_channel, product_type, contract_snapshot_json, expires_at, created_at, updated_at
           ) VALUES ('ord_p09_zero_sepay', 'ORD-QR-S-P09ZERO1', 'SHP-QR-P09ZERO1', ?, ?, 'prod_p09_zero_sepay', 'Zero Warranty Service', 'universal-digital', 18000, 'PENDING_PAYMENT', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', NULL, ?, ?, ?)`
        )
        .run(buyerId, sellerId, futureIso, nowIso, nowIso);

      const beforeZeroSettleMs = Date.now();
      const zeroSettleRes = await settleDirectSepayTransfer(db, env, sepayConfig, {
        sellerId,
        sepayTxId: 'sepay_tx_p09_zero_1',
        gateway: 'MB',
        accountNumber: '999000111',
        amount: 18000,
        content: 'SHP-QR-P09ZERO1',
      });
      assert.equal(zeroSettleRes.status, 'COMPLETED');
      const zeroOrdAfter = sqlite
        .prepare("SELECT status, hold_until FROM seller_orders WHERE id = 'ord_p09_zero_sepay'")
        .get() as any;
      assert.equal(zeroOrdAfter?.status, 'PAID');
      assert.ok(zeroOrdAfter?.hold_until, 'Settled order must have hold_until recorded');
      const zeroHoldDeltaMs = Date.parse(zeroOrdAfter.hold_until) - beforeZeroSettleMs;
      assert.ok(
        zeroHoldDeltaMs < 60_000,
        `Non-snapshot Direct SePay order for warranty_hours=0 product must NOT inflate hold_until to +48h (delta=${zeroHoldDeltaMs}ms)`
      );
    });

    // ── T8: Wave B Regressions — Perf/Caching, SEO/Global Legal, AI Discovery & Image Safety (F-L7, F-L8, F-L6-05) ──
    await test('T8: Wave B perf/caching, LAK exponent, paused/physical stock, v3.0 legal fallback, SEO hreflang/noindex, UCP & safeGameIconUrl', async () => {
      // L7-04: Admin seller-qr-gateways mutation must bump catalog epoch
      assert.equal(shouldBumpCatalogEpoch('/api/admin/seller-qr-gateways', 'PUT'), true);
      assert.equal(shouldBumpCatalogEpoch('/api/admin/seller-qr-gateways', 'POST'), true);
      assert.equal(shouldBumpCatalogEpoch('/api/admin/seller-qr-gateways', 'GET'), false);

      // L7-01 / D1: GET /api/stores/:slug returns LAK currency_exponent=0 and projects non-secret fields for primary seller, supplier, and loadAllStoreProductsD1
      sqlite
        .prepare(
          `INSERT INTO seller_qr_gateways (
             id, seller_id, provider_code, preset_code, engine_type, display_label,
             settlement_currency, match_mode, public_account_json, credentials_encrypted,
             webhook_secret_hash, is_enabled, admin_locked, priority_order, created_at, updated_at
           ) VALUES (
             'gw_p09_lak', ?, 'LAOQR', '', 'LOCAL_EMVCO', 'LaoQR Direct',
             'LAK', 'MEMO_AND_AMOUNT', '{"account_no":"010123456"}', 'ENC_CIPHERTEXT_MUST_NOT_LEAK',
             'hash_must_not_leak', 1, 0, 10, ?, ?
           )`
        )
        .run(sellerId, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT OR REPLACE INTO seller_momo_config (
             seller_id, shop_id, partner_code, access_key_encrypted, secret_key_encrypted, webhook_secret_hash, environment, is_active, admin_locked
           ) VALUES
             (?, ?, 'PARTNER_MAIN', 'ENC_PRIMARY_MOMO_SECRET', 'ENC_PRIMARY_MOMO_KEY', 'HASH_PRIMARY_MOMO', 'production', 1, 0),
             (?, ?, 'PARTNER_SUP', 'ENC_SUPPLIER_MOMO_SECRET', 'ENC_SUPPLIER_MOMO_KEY', 'HASH_SUPPLIER_MOMO', 'production', 1, 0)`
        )
        .run(sellerId, sellerId, otherSellerId, otherSellerId);
      sqlite
        .prepare(
          `INSERT OR REPLACE INTO seller_affiliate_listings (
             id, partnership_id, supplier_seller_id, reseller_seller_id, supplier_product_id, reseller_product_id, status
           ) VALUES ('aff_l_p09_1', 'part_p09_1', ?, ?, 'prod_p09_low_trust', 'prod_p09_aff', 'ACTIVE')`
        )
        .run(otherSellerId, sellerId);

      // Spy on DB prepare calls to verify zero SELECT * on primary/supplier gateway config tables
      const executedSqls: string[] = [];
      const spyDb: any = {
        prepare: (sql: string) => {
          executedSqls.push(sql);
          return db.prepare(sql);
        },
        batch: (stmts: any[]) => db.batch(stmts),
        exec: (sql: string) => db.exec(sql),
      };
      const storeRes = await callWorker('https://universal-mall-shop.pages.dev/api/stores/plan09-store', { method: 'GET' }, { ...env, DB: spyDb });
      assert.equal(storeRes.status, 200);
      const storeBodyText = await storeRes.text();
      for (const secretMarker of [
        'ENC_CIPHERTEXT_MUST_NOT_LEAK',
        'ENC_PRIMARY_MOMO_SECRET',
        'ENC_SUPPLIER_MOMO_SECRET',
        'HASH_PRIMARY_MOMO',
        'HASH_SUPPLIER_MOMO',
      ]) {
        assert.ok(!storeBodyText.includes(secretMarker), `Storefront API must never leak ${secretMarker}`);
      }
      assert.ok(
        !executedSqls.some((s) => /SELECT\s+\*\s+FROM\s+seller_(?:sepay_configs|momo_config|crypto_config|alipay_config)\b/i.test(s)),
        'GET /api/stores/:slug must never execute SELECT * on seller payment credential tables'
      );
      const storeJson = JSON.parse(storeBodyText);
      const uqrList = storeJson?.store?.universal_qr_gateways || storeJson?.universal_qr_gateways || [];
      const lakGw = uqrList.find((g: any) => String(g.provider_code).toUpperCase() === 'LAOQR');
      assert.ok(lakGw, 'Storefront API must expose enabled LAOQR gateway');
      assert.equal(lakGw.currency_exponent, 0, 'LAK currency must report currency_exponent=0 (zero-decimal currency)');

      // L7-08: loadAllStoreProductsD1 must also avoid SELECT * on gateway tables and never leak ciphertexts
      const d1Sqls: string[] = [];
      const d1SpyDb: any = {
        prepare: (sql: string) => {
          d1Sqls.push(sql);
          return db.prepare(sql);
        },
        batch: (stmts: any[]) => db.batch(stmts),
        exec: (sql: string) => db.exec(sql),
      };
      const catalogProducts = await loadAllStoreProductsD1(d1SpyDb, { skipSchemaCheck: true });
      const catalogSerialized = JSON.stringify(catalogProducts);
      assert.ok(!catalogSerialized.includes('ENC_PRIMARY_MOMO_SECRET') && !catalogSerialized.includes('ENC_SUPPLIER_MOMO_SECRET'));
      assert.ok(
        !d1Sqls.some((s) => /SELECT\s+\*\s+FROM\s+seller_(?:sepay_configs|momo_config|crypto_config|alipay_config)\b/i.test(s)),
        'loadAllStoreProductsD1 must never execute SELECT * on seller payment credential tables'
      );

      // L7-03: GET /api/products filters out paused products and returns real stock_quantity for physical products
      sqlite
        .prepare(
          `INSERT INTO seller_products (
             id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_type, warranty_hours,
             delivery_type, status, product_type, industry_id, fulfillment_mode, stock_quantity, is_paused, created_at, updated_at
           ) VALUES
             ('prod_p09_paused', ?, 'universal-digital', 'digital_service', 'Paused Hidden Item', '/package-placeholder.svg', 10000, '24H', 24, 'MANUAL', 'APPROVED', 'digital', 'digital_service', 'MANUAL_SERVICE', 5, 1, ?, ?),
             ('prod_p09_phys', ?, 'universal-physical', 'electronics', 'Physical Mouse', '/package-placeholder.svg', 250000, 'NONE', 0, 'MANUAL', 'APPROVED', 'physical', 'electronics', 'PHYSICAL_SHIPPING', 7, 0, ?, ?)`
        )
        .run(sellerId, nowIso, nowIso, sellerId, nowIso, nowIso);
      const prodsRes = await callWorker('https://universal-mall-shop.pages.dev/api/products?limit=100', { method: 'GET' }, env);
      assert.equal(prodsRes.status, 200);
      const prodsJson = (await prodsRes.json()) as any;
      const prodsArr = Array.isArray(prodsJson?.data) ? prodsJson.data : [];
      assert.ok(!prodsArr.some((p: any) => p.id === 'prod_p09_paused'), 'Paused seller product must be filtered out of GET /api/products');
      const physProd = prodsArr.find((p: any) => p.id === 'prod_p09_phys');
      assert.ok(physProd, 'Active physical seller product must appear in GET /api/products');
      assert.equal(Number(physProd.stock_quantity), 7, 'Physical seller product must expose real stock_quantity=7');

      // L8-01: Default /api/legal/terms-config fallback must match v3.0 / 2026-12-17
      const termsRes = await callWorker('https://universal-mall-shop.pages.dev/api/legal/terms-config', { method: 'GET' }, env);
      assert.equal(termsRes.status, 200);
      const termsJson = (await termsRes.json()) as any;
      assert.equal(termsJson?.data?.version, 'v3.0', 'Terms config fallback must default to v3.0');
      assert.equal(termsJson?.data?.effectiveDate, '2026-12-17', 'Terms config fallback must default to 2026-12-17');

      // L8-06 & D2: Malformed %ZZ in /gian-hang/:slug/llms.txt returns 400 (GET & HEAD); /llms.txt reflects 9 standards / 22 currencies; UCP advertises universal_qr; markdown cache copy strips Vary
      const badLlmsGet = await callWorker('https://universal-mall-shop.pages.dev/gian-hang/%ZZ/llms.txt', { method: 'GET' }, env);
      assert.equal(badLlmsGet.status, 400, 'Malformed percent-encoding on /gian-hang/%ZZ/llms.txt GET must return 400, not 500');
      const badLlmsHead = await callWorker('https://universal-mall-shop.pages.dev/gian-hang/%ZZ/llms.txt', { method: 'HEAD' }, env);
      assert.equal(badLlmsHead.status, 400, 'Malformed percent-encoding on /gian-hang/%ZZ/llms.txt HEAD must return 400');

      const llmsRes = await callWorker('https://universal-mall-shop.pages.dev/llms.txt', { method: 'GET' }, env);
      assert.equal(llmsRes.status, 200);
      const llmsText = await llmsRes.text();
      assert.ok(llmsText.includes('LAOQR'), '/llms.txt must list LAOQR among Universal QR standards');
      assert.ok(llmsText.includes('22'), '/llms.txt must reflect 22 supported settlement currencies');

      const ucpRes = await callWorker('https://universal-mall-shop.pages.dev/.well-known/ucp', { method: 'GET' }, env);
      assert.equal(ucpRes.status, 200);
      const ucpJson = (await ucpRes.json()) as any;
      const ucpHandlers = Array.isArray(ucpJson?.ucp?.payment?.handlers) ? ucpJson.ucp.payment.handlers : [];
      assert.ok(
        ucpHandlers.some((h: any) => String(h.id || '').includes('universal_qr')),
        '/.well-known/ucp must advertise universal_qr payment handler'
      );

      // D2: Verify putEdgeCache strips Vary from cached response while client receives Vary: Accept
      const capturedCachePuts: Array<{ url: string; vary: string | null }> = [];
      const origCaches = (globalThis as any).caches;
      const pendingWaits: Promise<any>[] = [];
      try {
        (globalThis as any).caches = {
          default: {
            match: async () => undefined,
            put: async (req: Request, res: Response) => {
              capturedCachePuts.push({ url: req.url, vary: res.headers.get('Vary') });
            },
          },
        };
        const mdRes = await worker.fetch(
          new Request('https://universal-mall-shop.pages.dev/gian-hang/plan09-store', {
            method: 'GET',
            headers: { Accept: 'text/markdown' },
          }),
          env,
          { waitUntil: (p: Promise<any>) => pendingWaits.push(p), passThroughOnException: () => {} } as any
        );
        await Promise.all(pendingWaits);
        assert.equal(mdRes.status, 200);
        assert.equal(mdRes.headers.get('Vary'), 'Accept', 'Client markdown storefront response must keep Vary: Accept');
        assert.ok(capturedCachePuts.length >= 1, 'Markdown storefront response must be cached in caches.default');
        assert.equal(capturedCachePuts[0].vary, null, 'Cached markdown copy in caches.default must strip Vary header');
      } finally {
        (globalThis as any).caches = origCaches;
      }

      // L7-06 / L7-07 / L8-07 / D3 / D6: Strict ASSETS.fetch (200 ONLY for / and /index.html; 404 elsewhere)
      const ssrShellHtml =
        '<!doctype html><html><head><title>Universal Mall</title>' +
        '<meta name="robots" content="index, follow" />' +
        '<link rel="canonical" href="https://universal-mall-shop.pages.dev/" />' +
        '</head><body>SPA</body></html>';
      const ssrEnv = {
        ...env,
        ASSETS: {
          fetch: async (input: RequestInfo | URL) => {
            const reqUrl = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
            if (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html') {
              return new Response(ssrShellHtml, {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              });
            }
            return new Response('Not Found', { status: 404 });
          },
        },
      };

      for (const headPath of ['/features', '/store', '/unlisted-spa-route']) {
        const hRes = await callWorker(`https://universal-mall-shop.pages.dev${headPath}`, { method: 'HEAD' }, ssrEnv);
        assert.equal(hRes.status, 200, `HEAD ${headPath} must return HTTP 200 even when static asset lookup 404s`);
        assert.equal(await hRes.text(), '', `HEAD ${headPath} must return an empty body`);
      }

      const missingProdRes = await callWorker('https://universal-mall-shop.pages.dev/product/nonexistent_p09_sku', { method: 'GET' }, ssrEnv);
      assert.equal(missingProdRes.status, 200);
      const missingProdHtml = await missingProdRes.text();
      const robotsTags = missingProdHtml.match(/<meta[^>]+name="robots"[^>]*>/gi) || [];
      assert.equal(robotsTags.length, 1, 'Unresolved product page must replace existing robots meta with exactly 1 tag');
      assert.ok(
        /content="noindex, follow"/i.test(robotsTags[0]),
        'Unresolved product sales page must emit noindex, follow meta robots to prevent Soft-404 indexing'
      );

      // D3: Bidirectional hreflang reciprocity on BOTH /product/:id <-> /vi/san-pham/:id AND /features <-> /vi/tinh-nang-san
      const enProdSsr = await (await callWorker('https://universal-mall-shop.pages.dev/product/prod_p09_phys', { method: 'GET' }, ssrEnv)).text();
      const viProdSsr = await (await callWorker('https://universal-mall-shop.pages.dev/vi/san-pham/prod_p09_phys', { method: 'GET' }, ssrEnv)).text();
      assert.ok(enProdSsr.includes('hreflang="vi" href="https://universal-mall-shop.pages.dev/vi/san-pham/prod_p09_phys"'));
      assert.ok(viProdSsr.includes('hreflang="en" href="https://universal-mall-shop.pages.dev/product/prod_p09_phys"'));
      assert.ok(viProdSsr.includes('hreflang="x-default" href="https://universal-mall-shop.pages.dev/product/prod_p09_phys"'));

      const enFeatSsr = await (await callWorker('https://universal-mall-shop.pages.dev/features', { method: 'GET' }, ssrEnv)).text();
      const viFeatSsr = await (await callWorker('https://universal-mall-shop.pages.dev/vi/tinh-nang-san', { method: 'GET' }, ssrEnv)).text();
      const viFeatAliasSsr = await (await callWorker('https://universal-mall-shop.pages.dev/vi/features', { method: 'GET' }, ssrEnv)).text();
      assert.ok(enFeatSsr.includes('hreflang="vi" href="https://universal-mall-shop.pages.dev/vi/tinh-nang-san"'), '/features must link hreflang="vi" to /vi/tinh-nang-san');
      assert.ok(enFeatSsr.includes('hreflang="zh" href="https://universal-mall-shop.pages.dev/zh/features"'), '/features must link hreflang="zh" to /zh/features');
      assert.ok(viFeatSsr.includes('hreflang="en" href="https://universal-mall-shop.pages.dev/features"'), '/vi/tinh-nang-san must link hreflang="en" to /features');
      assert.ok(viFeatSsr.includes('hreflang="x-default" href="https://universal-mall-shop.pages.dev/features"'), '/vi/tinh-nang-san must link x-default to /features');
      assert.ok(viFeatSsr.includes('hreflang="th" href="https://universal-mall-shop.pages.dev/th/features"'), '/vi/tinh-nang-san must link hreflang="th" to /th/features');
      assert.ok(viFeatAliasSsr.includes('rel="canonical" href="https://universal-mall-shop.pages.dev/vi/tinh-nang-san"'), '/vi/features must canonicalize to /vi/tinh-nang-san');

      // L8-03 / D3: Reciprocal client LanguageSeoHead URLs (both directions for /product/:id and /features)
      const seoEnProd = buildLanguageSeoUrls({
        language: 'en',
        origin: 'https://universal-mall-shop.pages.dev',
        path: '/product/sp_p09_1',
        currentPathname: '/product/sp_p09_1',
      });
      assert.equal(seoEnProd.canonicalHref, 'https://universal-mall-shop.pages.dev/product/sp_p09_1');
      assert.equal(seoEnProd.alternates.find((a) => a.hreflang === 'vi')?.href, 'https://universal-mall-shop.pages.dev/vi/san-pham/sp_p09_1');
      assert.equal(seoEnProd.alternates.find((a) => a.hreflang === 'th')?.href, 'https://universal-mall-shop.pages.dev/th/san-pham/sp_p09_1');
      assert.equal(seoEnProd.alternates.find((a) => a.hreflang === 'x-default')?.href, 'https://universal-mall-shop.pages.dev/product/sp_p09_1');

      const seoViProd = buildLanguageSeoUrls({
        language: 'vi',
        origin: 'https://universal-mall-shop.pages.dev',
        path: '/vi/san-pham/sp_p09_1',
        currentPathname: '/vi/san-pham/sp_p09_1',
      });
      assert.equal(seoViProd.canonicalHref, 'https://universal-mall-shop.pages.dev/vi/san-pham/sp_p09_1');
      assert.equal(seoViProd.alternates.find((a) => a.hreflang === 'en')?.href, 'https://universal-mall-shop.pages.dev/product/sp_p09_1');

      const seoViFeat = buildLanguageSeoUrls({
        language: 'vi',
        origin: 'https://universal-mall-shop.pages.dev',
        path: '/vi/tinh-nang-san',
        currentPathname: '/vi/tinh-nang-san',
      });
      assert.equal(seoViFeat.canonicalHref, 'https://universal-mall-shop.pages.dev/vi/tinh-nang-san');
      assert.equal(seoViFeat.alternates.find((a) => a.hreflang === 'en')?.href, 'https://universal-mall-shop.pages.dev/features');
      assert.equal(seoViFeat.alternates.find((a) => a.hreflang === 'vi')?.href, 'https://universal-mall-shop.pages.dev/vi/tinh-nang-san');
      assert.equal(seoViFeat.alternates.find((a) => a.hreflang === 'zh')?.href, 'https://universal-mall-shop.pages.dev/zh/features');
      assert.equal(seoViFeat.alternates.find((a) => a.hreflang === 'x-default')?.href, 'https://universal-mall-shop.pages.dev/features');

      // L6-05: safeGameIconUrl blocks retired /game_icons/<slug>.webp synthesis while allowing exempt slugs
      assert.equal(safeGameIconUrl('retired-legacy-game'), '/package-placeholder.svg');
      assert.equal(safeGameIconUrl('physical-default'), '/game_icons/physical-default.webp?v=2');
    });

    console.log(`\nSuite #131 (PLAN-09 Wave A + Wave B) PASSED: ${passed}/8 tests!`);
  } finally {
    sqlite.close();
  }
}

main().catch((err) => {
  console.error('Suite #131 FAILED:', err);
  process.exit(1);
});
