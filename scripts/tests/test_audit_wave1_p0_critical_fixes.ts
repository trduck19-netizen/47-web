/**
 * Suite #118 — Wave 1 (16 P0 Critical Fixes — Full-Platform Audit Remediation):
 *  1. [P0-01] SSR Meta/OG & JSON-LD XSS escaping + sanitizeMediaUrl hardening
 *  2. [P0-02] Buyer MCP report_order blocks unpaid/cancelled/released orders (0-cost sabotage)
 *  3. [P0-03] Web Push VAPID official provider allowlist + SSRF block + redirect: manual
 *  4. [P0-04] Email Broadcast PII isolation (Resend /emails/batch, Brevo messageVersions, SendGrid personalizations)
 *  5. [P0-05] Cross-endpoint X402 tx_hash double-spend protection (billing_service <-> seller_crypto_service)
 *  6. [P0-06] pay-core.ts Phase 1 & Phase 3 atomic guards against multi-shop double-charge & duplicate wholesale refund
 *  7. [P0-07] gateway-init.ts guarded rollback + checkAndExpireSellerOrdersD1 single-batch live affiliate refund & stock restore
 *  8. [P0-08..P0-11] Universal QR checkout polling/shipping/onPaid + loadAllGiveawaysD1 + GiveawaysView PowerOff + 3 Admin runtime fixes
 *  9. [P0-12..P0-16] Pre-activation P0 fixes (R2 FixedLengthStream/Multipart, ABA PayWay HMAC+dataURI+deeplink, NOWPayments IPN ratio+UNDERPAID promo, Airwallex /confirm QR+fail-closed, Deal Hunter shope.ee/AccessTrade/TikTok v2 HMAC & Viettel Post v2 fields)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import worker from '../../functions/_worker';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateStoreApiKey } from '../../functions/services/store_api_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import {
  isAllowedWebPushEndpoint,
  handleUserPushSubscriptionsRoute,
  sendWebPushToMember,
  base64UrlEncode,
} from '../../functions/services/web_push_vapid_service';
import { sendViaProviderConfig } from '../../functions/services/email_service';
import { settleSubscriptionCycleFromX402Direct } from '../../functions/services/billing_service';
import {
  parseCryptoWebhookPayload,
  processCryptoIpnWebhook,
  verifyAndSettleX402DirectPayment,
  type SellerCryptoConfigRow,
} from '../../functions/services/seller_crypto_service';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_core_commerce_service';
import { loadAllGiveawaysD1 } from '../../functions/services/d1_service';
import { streamUploadToR2WithSha256 } from '../../functions/services/r2_digital_delivery_service';
import {
  createOrReuseUniversalQrIntent,
  prepareSellerQrGatewayWrite,
  sanitizeUniversalQrImageUrl,
  sanitizeUniversalQrCheckoutOrDeeplinkUrl,
  type SellerQrGatewayRow,
} from '../../functions/services/seller_universal_qr_service';
import {
  ALLOWED_SHOPEE_HOSTS,
  ALLOWED_SHORTENER_HOSTS,
  buildOutboundAffiliateLink,
  computeTikTokShopOpenApiV2Sign,
} from '../../functions/services/deal_hunter_service';
import { calculateCarrierFee, createCarrierShipment } from '../../functions/services/shipping_carrier_service';
import * as sellerApi from '../../functions/api/seller/index';
import type { R2BucketLike } from '../../functions/routes/route_types';

const ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_wave1_p0_jwt_secret_key_for_unit_test_01';
const TEST_CODE_KEY = 'synthetic_wave1_p0_code_key_for_unit_test_32char!!';
const TEST_PEPPER = 'synthetic_wave1_p0_password_pepper_01';

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

const noopCtx: any = {
  waitUntil: (_p: Promise<any>) => {},
  passThroughOnException: () => {},
};

function makeUsdcEvmRpcFetch(walletHex: string, rawUsdcUnitsHex: string, blockTsHex: string): typeof fetch {
  const paddedWallet = '0x' + walletHex.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const paddedFrom = '0x' + '1111111111111111111111111111111111111111'.padStart(64, '0');
  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const baseUsdc = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
  return (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    if (body.method === 'eth_chainId') {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x2105' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (body.method === 'eth_getTransactionReceipt') {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            status: '0x1',
            blockNumber: '0x100',
            logs: [
              {
                address: baseUsdc,
                topics: [transferTopic, paddedFrom, paddedWallet],
                data: rawUsdcUnitsHex,
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (body.method === 'eth_blockNumber') {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: '0x10a' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (body.method === 'eth_getBlockByNumber') {
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { timestamp: blockTsHex } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ error: 'unexpected method' }), { status: 400 });
  }) as typeof fetch;
}

async function run() {
  console.log('=== Suite #118: Wave 1 — 16 P0 Critical Security, Finance, Runtime & Pre-Activation Fixes ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();

  try {
    const pwHash = await hashPasswordPBKDF2('Wave1P0!123', TEST_PEPPER);
    const ownerTok = await createSignedToken('__TEST_VERIFY__w1_owner', TEST_JWT_SECRET);
    const buyer1Tok = await createSignedToken('__TEST_VERIFY__w1_buyer1', TEST_JWT_SECRET);
    const buyer2Tok = await createSignedToken('__TEST_VERIFY__w1_buyer2', TEST_JWT_SECRET);

    for (const [id, uname, email, tok, bal] of [
      ['__TEST_VERIFY__w1_owner', 'w1_owner', 'w1_owner@test.local', ownerTok, 500000],
      ['__TEST_VERIFY__w1_buyer1', 'w1_buyer1', 'w1_buyer1@test.local', buyer1Tok, 500000],
      ['__TEST_VERIFY__w1_buyer2', 'w1_buyer2', 'w1_buyer2@test.local', buyer2Tok, 500000],
    ] as Array<[string, string, string, string, number]>) {
      sqlite
        .prepare(
          `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, trust_score, password_hash, session_token, created_at)
           VALUES (?, ?, ?, ?, ?, 'MEMBER', 'ACTIVE', ?, 85, ?, ?, datetime('now'))`
        )
        .run(id, uname, uname, uname, email, bal, pwHash, tok);
    }

    const baseEnv: any = {
      DB: db,
      JWT_SECRET: TEST_JWT_SECRET,
      MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
      PASSWORD_PEPPER: TEST_PEPPER,
      ASSETS: {
        fetch: async () =>
          new Response(
            `<!doctype html><html lang="en"><head><title>Default</title><meta name="description" content="Default"><link rel="canonical" href="https://universal-mall-shop.pages.dev/" /><meta property="og:title" content="Default"><meta property="og:description" content="Default"><meta property="og:url" content="https://universal-mall-shop.pages.dev/"><meta property="og:locale" content="en_US"><meta name="twitter:title" content="Default"><meta name="twitter:description" content="Default"><meta name="twitter:url" content="https://universal-mall-shop.pages.dev/"></head><body></body></html>`,
            { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          ),
      },
    };

    // 1. [P0-01] Stored XSS escaping in SSR Meta/OG & JSON-LD + sanitizeMediaUrl
    await step('[P0-01] SSR meta/OG & JSON-LD escape XSS payloads and sanitizeMediaUrl rejects SVG/quotes', async () => {
      const xssName = 'Evil"><script>alert(1)</script>';
      const xssDesc = 'Break </script><script>fetch("https://evil.example")</script> $&';
      sqlite
        .prepare(
          `INSERT INTO sellers (
             id, owner_member_id, name, slug, description, avatar_url, cover_url, status, is_vacation,
             bank_name, bank_account, bank_account_name, reputation_score, mcp_eligible, created_at, updated_at
           ) VALUES ('__TEST_VERIFY__w1_sel_xss', '__TEST_VERIFY__w1_owner', ?, 'xss-shop-test', ?, 'https://cdn.example.com/a.png" onload="alert(1)', '/og-image.jpg', 'ACTIVE', 0, 'TPBANK', '0987654321', 'XSS SHOP', 85, 1, datetime('now'), datetime('now'))`
        )
        .run(xssName, xssDesc);

      const ssrRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/gian-hang/xss-shop-test'),
        baseEnv,
        noopCtx
      );
      assert.equal(ssrRes.status, 200);
      const html = await ssrRes.text();
      assert.ok(!html.includes('<script>alert(1)</script>'), 'Raw <script> tag MUST NOT appear in SSR HTML');
      assert.ok(!html.includes('onload="alert(1)'), 'Attribute breakout MUST NOT appear in SSR HTML');
      assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'Title/meta must escape HTML angle brackets');

      // Also test JSON-LD escaping on /store?pkg=...
      sqlite
        .prepare(
          `INSERT INTO store_products (id, title, game_slug, game_name, current_price, original_price, stock_quantity, created_at, updated_at)
           VALUES ('__TEST_VERIFY__pkg_xss', 'Pkg </script><script>pwn()</script>', 'universal-digital', 'Tools', 50000, 60000, 3, datetime('now'), datetime('now'))`
        )
        .run();
      const storeRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/store?pkg=__TEST_VERIFY__pkg_xss'),
        baseEnv,
        noopCtx
      );
      const storeHtml = await storeRes.text();
      assert.ok(!storeHtml.includes('<script>pwn()</script>'), 'JSON-LD / meta must never contain unescaped script breakout');

      // sanitizeMediaUrl blocks SVG data URI & quotes on PUT /api/seller
      const putRes = await sellerApi.onRequestPut({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerTok}` },
          body: JSON.stringify({
            avatar_url: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
            cover_url: 'https://cdn.example.com/ok.png" onclick="x()',
          }),
        }),
        env: baseEnv,
      } as any);
      assert.equal(putRes.status, 200);
      const savedSel = sqlite
        .prepare("SELECT avatar_url, cover_url FROM sellers WHERE id = '__TEST_VERIFY__w1_sel_xss'")
        .get() as any;
      assert.equal(savedSel.avatar_url || '', '', 'SVG data URI must be stripped by sanitizeMediaUrl');
      assert.equal(savedSel.cover_url || '', '', 'URL containing quotes must be stripped by sanitizeMediaUrl');
    });

    // 2. [P0-02] Buyer MCP report_order blocks unpaid & released orders
    await step('[P0-02] Buyer MCP report_order rejects PENDING_PAYMENT & released orders (blocks 0-cost sabotage)', async () => {
      const { rawKey: storeSk, keyPrefix: skPrefix } = generateStoreApiKey('__TEST_VERIFY__w1_sel_xss');
      sqlite
        .prepare(
          `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
           VALUES ('__TEST_VERIFY__w1_sak', '__TEST_VERIFY__w1_sel_xss', 'W1 Key', ?, ?, 'FULL', 1, datetime('now'))`
        )
        .run(await computeSha256(storeSk), skPrefix);
      const { rawKey: buyerKey1, keyPrefix: b1p, keyHash: b1h } = await generateUserAiApiKey('__TEST_VERIFY__w1_buyer1');
      sqlite
        .prepare(
          `INSERT INTO user_ai_api_keys (id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions, daily_spend_limit, is_active, created_at)
           VALUES ('__TEST_VERIFY__w1_uak1', '__TEST_VERIFY__w1_buyer1', 'B1 Key', ?, ?, '["shopping"]', '{}', 500000, 1, datetime('now'))`
        )
        .run(b1h, b1p);

      // Seed 2 unpaid PENDING_PAYMENT orders & 1 released PAID order
      sqlite
        .prepare(
          `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
           VALUES ('__TEST_VERIFY__w1_unpaid1', 'W1-UNPAID-1', '__TEST_VERIFY__w1_buyer1', '__TEST_VERIFY__w1_sel_xss', 'prod_x', 'Item', 50000, 'PENDING_PAYMENT', datetime('now'), datetime('now')),
                  ('__TEST_VERIFY__w1_unpaid2', 'W1-UNPAID-2', '__TEST_VERIFY__w1_buyer2', '__TEST_VERIFY__w1_sel_xss', 'prod_x', 'Item', 50000, 'PENDING_PAYMENT', datetime('now'), datetime('now'))`
        )
        .run();
      sqlite
        .prepare(
          `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, released_at, created_at, updated_at)
           VALUES ('__TEST_VERIFY__w1_released', 'W1-REL-1', '__TEST_VERIFY__w1_buyer1', '__TEST_VERIFY__w1_sel_xss', 'prod_x', 'Item', 50000, 'PAID', datetime('now'), datetime('now'), datetime('now'))`
        )
        .run();

      const callReport = async (authHeader: Record<string, string>, orderId: string) => {
        const res = await worker.fetch(
          new Request('https://universal-mall-shop.pages.dev/api/mcp/buyer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeader },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name: 'report_order', arguments: { order_id: orderId, reason: 'FAKE_SABOTAGE' } },
            }),
          }),
          baseEnv,
          noopCtx
        );
        return (await res.json()) as any;
      };

      const r1 = await callReport({ 'X-User-AI-Key': buyerKey1 }, '__TEST_VERIFY__w1_unpaid1');
      assert.equal(r1.result.isError, true);
      assert.equal(r1.result.structuredContent.code, 'ORDER_NOT_REPORTABLE');

      const r2 = await callReport({ Authorization: `Bearer ${buyer2Tok}` }, '__TEST_VERIFY__w1_unpaid2');
      assert.equal(r2.result.isError, true);
      assert.equal(r2.result.structuredContent.code, 'ORDER_NOT_REPORTABLE');

      const r3 = await callReport({ 'X-User-AI-Key': buyerKey1 }, '__TEST_VERIFY__w1_released');
      assert.equal(r3.result.isError, true);
      assert.equal(r3.result.structuredContent.code, 'ORDER_NOT_REPORTABLE');

      const selAfter = sqlite
        .prepare("SELECT mcp_eligible FROM sellers WHERE id = '__TEST_VERIFY__w1_sel_xss'")
        .get() as any;
      const sakAfter = sqlite
        .prepare("SELECT is_active FROM seller_api_keys WHERE id = '__TEST_VERIFY__w1_sak'")
        .get() as any;
      assert.equal(Number(selAfter.mcp_eligible), 1, 'Seller MUST NOT be quarantined by unpaid reports');
      assert.equal(Number(sakAfter.is_active), 1, 'Seller API keys MUST remain active');
    });

    // 3. [P0-03] Web Push SSRF allowlist & redirect: manual
    await step('[P0-03] Web Push blocks SSRF endpoints at registration & delivery and sets redirect: manual', async () => {
      assert.equal(isAllowedWebPushEndpoint('https://169.254.169.254/latest/meta-data/').ok, false);
      assert.equal(isAllowedWebPushEndpoint('https://evil.example.com/push').ok, false);
      assert.equal(isAllowedWebPushEndpoint('https://127.0.0.1/push').ok, false);
      assert.equal(isAllowedWebPushEndpoint('http://fcm.googleapis.com/fcm/send/a').ok, false);
      assert.equal(isAllowedWebPushEndpoint('https://fcm.googleapis.com/fcm/send/abc').ok, true);
      assert.equal(isAllowedWebPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc').ok, true);
      assert.equal(isAllowedWebPushEndpoint('https://web.push.apple.com/Qtest').ok, true);

      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const vapidPub = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)));
      const vapidPriv = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey)));
      const uaKp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const p256dh = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', uaKp.publicKey)));
      const authB64 = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));
      const pushEnv = { ...baseEnv, VAPID_PUBLIC_KEY: vapidPub, VAPID_PRIVATE_KEY: vapidPriv };

      const badReg = await handleUserPushSubscriptionsRoute(
        new Request('https://universal-mall-shop.pages.dev/api/user/push-subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Tok}` },
          body: JSON.stringify({ endpoint: 'https://evil.example.com/ssrf', keys: { p256dh, auth: authB64 } }),
        }),
        pushEnv,
        false
      );
      assert.equal(badReg.status, 400);
      assert.equal(((await badReg.json()) as any).code, 'INVALID_PUSH_ENDPOINT');

      // Inject an unsafe row directly into DB + one valid FCM row, confirm unsafe is never fetched & valid uses redirect: manual
      sqlite
        .prepare(
          `INSERT INTO user_push_subscriptions (id, member_id, platform, endpoint, p256dh_b64, auth_b64, is_active, created_at, updated_at)
           VALUES ('__TEST_VERIFY__ups_bad', '__TEST_VERIFY__w1_buyer1', 'WEB_PWA', 'https://evil.example.com/ssrf2', ?, ?, 1, datetime('now'), datetime('now')),
                  ('__TEST_VERIFY__ups_ok', '__TEST_VERIFY__w1_buyer1', 'WEB_PWA', 'https://fcm.googleapis.com/fcm/send/ok_w1', ?, ?, 1, datetime('now'), datetime('now'))`
        )
        .run(p256dh, authB64, p256dh, authB64);

      const seenCalls: Array<{ url: string; redirect?: RequestRedirect }> = [];
      const res = await sendWebPushToMember(
        db,
        pushEnv,
        '__TEST_VERIFY__w1_buyer1',
        { title: 'Test', body: 'Hello' },
        (async (input: RequestInfo | URL, init?: RequestInit) => {
          seenCalls.push({ url: String(input), redirect: init?.redirect });
          return new Response('', { status: 201 });
        }) as typeof fetch
      );
      assert.equal(res.sent, 1);
      assert.equal(res.failed, 1);
      assert.equal(seenCalls.length, 1);
      assert.equal(seenCalls[0].url, 'https://fcm.googleapis.com/fcm/send/ok_w1');
      assert.equal(seenCalls[0].redirect, 'manual');
    });

    // 4. [P0-04] Email Broadcast PII isolation across Resend, Brevo, SendGrid
    await step('[P0-04] Email broadcast isolates multi-recipient headers across Resend, Brevo, and SendGrid', async () => {
      const origFetch = globalThis.fetch;
      const captured: Array<{ url: string; body: any }> = [];
      globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        captured.push({ url: String(input), body: JSON.parse(String(init?.body || '{}')) });
        return new Response(JSON.stringify({ id: 'msg_1', data: [{ id: 'msg_1' }], messageIds: ['b_1'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      try {
        const recips = ['alice@example.com', 'bob@example.com', 'carol@example.com'];
        await sendViaProviderConfig(
          { provider: 'resend', apiKey: 're_test_123', senderEmail: 'notify@myverifiedshop.com' },
          { to: recips, subject: 'Promo', html: '<p>Hi</p>' }
        );
        await sendViaProviderConfig(
          { provider: 'brevo', apiKey: 'xkeysib_test_123', senderEmail: 'notify@myverifiedshop.com' },
          { to: recips, subject: 'Promo', html: '<p>Hi</p>' }
        );
        await sendViaProviderConfig(
          { provider: 'sendgrid', apiKey: 'SG.test_123', senderEmail: 'notify@myverifiedshop.com' },
          { to: recips, subject: 'Promo', html: '<p>Hi</p>' }
        );

        assert.equal(captured.length, 3);
        // Resend batch endpoint: 3 separate items, each to: [single]
        assert.equal(captured[0].url, 'https://api.resend.com/emails/batch');
        assert.equal(Array.isArray(captured[0].body), true);
        assert.equal(captured[0].body.length, 3);
        assert.deepEqual(captured[0].body[0].to, ['alice@example.com']);
        assert.deepEqual(captured[0].body[1].to, ['bob@example.com']);
        // Brevo messageVersions: no shared top-level `to`, 3 messageVersions each with 1 recipient
        assert.equal(captured[1].body.to, undefined);
        assert.equal(captured[1].body.messageVersions.length, 3);
        assert.deepEqual(captured[1].body.messageVersions[2].to, [{ email: 'carol@example.com' }]);
        // SendGrid personalizations: 3 separate personalizations
        assert.equal(captured[2].body.personalizations.length, 3);
        assert.deepEqual(captured[2].body.personalizations[1].to, [{ email: 'bob@example.com' }]);
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    // 5. [P0-05] Cross-endpoint X402 tx_hash double-spend protection
    await step('[P0-05] X402 tx_hash settled on subscription cannot be replayed on marketplace order (and vice versa)', async () => {
      const walletAddr = '0x2222222222222222222222222222222222222222';
      const nowIso = new Date().toISOString();
      const laterIso = new Date(Date.now() + 3600 * 1000).toISOString();
      const txHashA = '0x' + 'a'.repeat(64);
      const blockTsHex = '0x' + Math.floor(Date.now() / 1000 + 60).toString(16);
      const mockRpc = makeUsdcEvmRpcFetch(walletAddr, '0x' + (2_000_000).toString(16).padStart(64, '0'), blockTsHex);

      sqlite
        .prepare(
          `INSERT INTO seller_crypto_config (
             seller_id, shop_id, provider, is_active, admin_locked, x402_network, x402_wallet_address, created_at, updated_at
           ) VALUES ('__TEST_VERIFY__w1_sel_xss', '__TEST_VERIFY__w1_sel_xss', 'X402_DIRECT', 1, 0, 'BASE_USDC', ?, ?, ?)`
        )
        .run(walletAddr, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_billing_subscriptions (
             id, seller_id, buyer_member_id, product_id, billing_mode, interval_hours, unit_price_core, status,
             current_period_start, current_period_end, next_due_at, created_at, updated_at
           ) VALUES ('__TEST_VERIFY__w1_sub1', '__TEST_VERIFY__w1_sel_xss', '__TEST_VERIFY__w1_buyer1', 'prod_x', 'PREPAID_CYCLE', 1, 50000, 'ACTIVE', ?, ?, ?, ?, ?)`
        )
        .run(nowIso, laterIso, laterIso, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_billing_cycles (
             id, subscription_id, seller_id, buyer_member_id, cycle_no, invoice_memo_code, amount_vnd,
             period_start, period_end, due_at, status, created_at, updated_at
           ) VALUES ('__TEST_VERIFY__w1_cyc1', '__TEST_VERIFY__w1_sub1', '__TEST_VERIFY__w1_sel_xss', '__TEST_VERIFY__w1_buyer1', 2, 'SUB-X402-W1', 50000, ?, ?, ?, 'PENDING', ?, ?)`
        )
        .run(nowIso, laterIso, laterIso, nowIso, nowIso);

      const subRes = await settleSubscriptionCycleFromX402Direct(
        db,
        { ...baseEnv, fetchImpl: mockRpc },
        {
          sellerId: '__TEST_VERIFY__w1_sel_xss',
          cycleId: '__TEST_VERIFY__w1_cyc1',
          txHash: txHashA,
          network: 'BASE_USDC',
          amountVnd: 50000,
        }
      );
      assert.equal(subRes.ok, true, `Expected subscription settlement ok, got ${JSON.stringify(subRes)}`);

      // Now try to replay the EXACT SAME txHashA against a marketplace order!
      sqlite
        .prepare(
          `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, payment_method, status, expires_at, created_at, updated_at)
           VALUES ('__TEST_VERIFY__w1_po_x402', 'PO-W1-X402', '__TEST_VERIFY__w1_buyer1', 50000, 'DIRECT_CRYPTO', 'PENDING_PAYMENT', ?, ?, ?)`
        )
        .run(laterIso, nowIso, nowIso);
      sqlite
        .prepare(
          `INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, seller_id, product_id, product_name, price_core, status, payment_channel, created_at, updated_at)
           VALUES ('__TEST_VERIFY__w1_so_x402', 'SO-W1-X402', '__TEST_VERIFY__w1_po_x402', '__TEST_VERIFY__w1_buyer1', '__TEST_VERIFY__w1_sel_xss', 'prod_x', 'Item', 50000, 'PENDING_PAYMENT', 'DIRECT_CRYPTO', ?, ?)`
        )
        .run(nowIso, nowIso);

      const cfgRow = sqlite
        .prepare("SELECT * FROM seller_crypto_config WHERE seller_id = '__TEST_VERIFY__w1_sel_xss'")
        .get() as SellerCryptoConfigRow;
      const replayRes = await verifyAndSettleX402DirectPayment({
        db,
        env: baseEnv,
        cfg: cfgRow,
        parentOrderId: '__TEST_VERIFY__w1_po_x402',
        pendingOrders: [
          {
            id: '__TEST_VERIFY__w1_so_x402',
            seller_id: '__TEST_VERIFY__w1_sel_xss',
            buyer_member_id: '__TEST_VERIFY__w1_buyer1',
            price_core: 50000,
            created_at: nowIso,
          },
        ],
        txHash: txHashA.toUpperCase(),
        fetchImpl: mockRpc,
      });
      assert.equal(replayRes.httpStatus, 409);
      assert.equal(replayRes.code, 'X402_TX_REPLAY_DETECTED');
    });

    // 6. [P0-06 & P0-07] pay-core.ts Phase 1/3 invariants & checkAndExpireSellerOrdersD1 live atomic wholesale refund
    await step('[P0-06 & P0-07] Atomic pay-core invariants + single-batch live affiliate wholesale refund & stock restore on expiry', async () => {
      const payCoreSrc = fs.readFileSync(
        path.join(ROOT, 'functions/api/seller-orders/multi/[id]/pay-core.ts'),
        'utf8'
      );
      assert.ok(payCoreSrc.includes('bad_phase1_children_invariant'), 'Phase 1 must guard child PENDING_PAYMENT count');
      assert.ok(payCoreSrc.includes('bad_phase3_entry_invariant'), 'Phase 3 must guard pending children + affiliate reserve');
      assert.ok(payCoreSrc.includes('bad_phase3_child_invariant'), 'Phase 3 must assert changes() = 1 on every child update');
      assert.ok(payCoreSrc.includes('bad_phase3_exit_children_invariant'), 'Phase 3 must verify all children transitioned to CORE');

      const gwInitSrc = fs.readFileSync(
        path.join(ROOT, 'functions/api/seller-orders/multi/[id]/gateway-init.ts'),
        'utf8'
      );
      assert.ok(gwInitSrc.includes('bad_uqr_rollback_invariant'), 'UQR affiliate rollback must be entry-guarded');
      assert.ok(gwInitSrc.includes('bad_gw_rollback_invariant'), 'rollbackAffiliateReserve must be entry-guarded');

      // Live integration test for checkAndExpireSellerOrdersD1 atomicity
      const pastIso = new Date(Date.now() - 600_000).toISOString();
      sqlite
        .prepare(
          `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, industry_id, fulfillment_mode, stock_quantity, created_at, updated_at)
           VALUES ('__TEST_VERIFY__w1_phys', '__TEST_VERIFY__w1_sel_xss', 'universal-digital', 'Phys Item', '/package-placeholder.svg', 150000, 'APPROVED', 'physical', 'physical_goods', 'PHYSICAL', 4, datetime('now'), datetime('now'))`
        )
        .run();
      sqlite
        .prepare(
          `INSERT INTO seller_orders (
             id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status,
             product_type, affiliate_wholesale_reserved_core, expires_at, created_at, updated_at
           ) VALUES ('__TEST_VERIFY__w1_exp_aff', 'W1-EXP-AFF', '__TEST_VERIFY__w1_buyer1', '__TEST_VERIFY__w1_sel_xss', '__TEST_VERIFY__w1_phys', 'Phys Item', 150000, 'PENDING_PAYMENT', 'physical', 120000, ?, datetime('now'), datetime('now'))`
        )
        .run(pastIso);

      const balBefore = Number(
        (sqlite.prepare("SELECT balance FROM members WHERE id = '__TEST_VERIFY__w1_owner'").get() as any).balance
      );
      const expiredCount1 = await checkAndExpireSellerOrdersD1(db, '__TEST_VERIFY__w1_exp_aff');
      const expiredCount2 = await checkAndExpireSellerOrdersD1(db, '__TEST_VERIFY__w1_exp_aff');
      assert.equal(expiredCount1, 1);
      assert.equal(expiredCount2, 0, 'Second expiry pass must be a strict no-op');

      const balAfter = Number(
        (sqlite.prepare("SELECT balance FROM members WHERE id = '__TEST_VERIFY__w1_owner'").get() as any).balance
      );
      const ordAfter = sqlite
        .prepare("SELECT status, affiliate_wholesale_reserved_core FROM seller_orders WHERE id = '__TEST_VERIFY__w1_exp_aff'")
        .get() as any;
      const stockAfter = Number(
        (sqlite.prepare("SELECT stock_quantity FROM seller_products WHERE id = '__TEST_VERIFY__w1_phys'").get() as any).stock_quantity
      );
      assert.equal(balAfter, balBefore + 120000, 'Owner must receive exact single wholesale reserve refund');
      assert.equal(ordAfter.status, 'EXPIRED');
      assert.equal(Number(ordAfter.affiliate_wholesale_reserved_core), 0);
      assert.equal(stockAfter, 5, 'Physical stock must be atomically restored by +1');
    });

    // 7. [P0-08..P0-11] Checkout UQR, loadAllGiveawaysD1, GiveawaysView PowerOff, 3 Admin fixes
    await step('[P0-08..P0-11] loadAllGiveawaysD1 has 0 ReferenceErrors + UI/Admin crash fixes verified', async () => {
      sqlite
        .prepare(
          `INSERT INTO giveaways (id, title, game_slug, game_name, description, rewards, total_codes, remaining_codes, claimed_codes, is_active, status, created_at, updated_at)
           VALUES ('__TEST_VERIFY__w1_gw1', 'Wave 1 Giveaway', 'test-game', 'Test Game', 'Desc', '100 Gems', 10, 7, 3, 1, 'ACTIVE', datetime('now'), datetime('now'))`
        )
        .run();
      const giveawaysFast = await loadAllGiveawaysD1(db, false, true);
      const found = giveawaysFast.find((g: any) => g.id === '__TEST_VERIFY__w1_gw1');
      assert.ok(found, 'loadAllGiveawaysD1 must return seeded giveaway without ReferenceError');
      assert.equal(found.remaining_codes, 7);
      assert.equal(found.claimed_codes, 3);
      assert.equal(found.total_codes, 10);
      assert.equal(found.description, 'Desc');
      assert.equal(found.rewards, '100 Gems');
      const giveawaysFull = await loadAllGiveawaysD1(db, true, true);
      assert.ok(giveawaysFull.some((g: any) => g.id === '__TEST_VERIFY__w1_gw1'));

      const checkoutSrc = fs.readFileSync(path.join(ROOT, 'src/components/ProductCheckoutModal.tsx'), 'utf8');
      assert.ok(checkoutSrc.includes('handleUniversalQrPaidConfirmed'), 'Universal QR must wire onPaid completion handler');
      assert.ok(checkoutSrc.includes("paymentMethod === 'universal_qr'"), 'startQrPolling must support universal_qr label');
      const uqrFnStart = checkoutSrc.indexOf('const handleCreateUniversalQrOrder');
      const uqrFnEnd = checkoutSrc.indexOf('const handleCreateDirectGatewayOrder');
      const uqrFnBody = checkoutSrc.slice(uqrFnStart, uqrFnEnd);
      assert.ok(uqrFnBody.includes('shipping_name: shippingName.trim()'), 'Universal QR must send physical shipping fields');
      assert.ok(uqrFnBody.includes('startQrPolling('), 'Universal QR must start polling after gateway-init');

      const gwViewSrc = fs.readFileSync(path.join(ROOT, 'src/components/GiveawaysView.tsx'), 'utf8');
      assert.ok(/import\s*\{[\s\S]*?\bPowerOff\b[\s\S]*?\}\s*from\s*'lucide-react'/.test(gwViewSrc));

      const newsSrc = fs.readFileSync(path.join(ROOT, 'src/admin/modules/NewsModule.tsx'), 'utf8');
      assert.ok(!newsSrc.includes('handleDelete(article.id)'), 'NewsModule must not call undefined handleDelete');
      assert.ok(newsSrc.includes('handleDeleteArticle(article.id, article.title)'));

      const crawlerSrc = fs.readFileSync(path.join(ROOT, 'src/admin/modules/CrawlerModule.tsx'), 'utf8');
      assert.ok(!crawlerSrc.includes('fetchD1Data()'), 'CrawlerModule must not call undefined fetchD1Data');

      const adminDataSrc = fs.readFileSync(path.join(ROOT, 'src/admin/services/adminDataService.ts'), 'utf8');
      assert.ok(!adminDataSrc.includes('this.saveGame('), 'adminDataService must not call nonexistent saveGame');
    });

    // 8. [P0-12] R2 workerd-compatible stream upload (FixedLengthStream + Multipart)
    await step('[P0-12] R2 upload uses FixedLengthStream / createMultipartUpload / Uint8Array without unknown-length put()', async () => {
      const payloadBytes = new TextEncoder().encode('hello-universal-mall-r2-wave1-payload');
      const expectedSha = crypto.createHash('sha256').update(payloadBytes).digest('hex');

      // Case A: Bucket with createMultipartUpload (workerd chunked upload, small < 5 MiB -> Uint8Array put)
      let receivedPutType = '';
      const workerdMockBucket: R2BucketLike = {
        put: async (_key, value) => {
          receivedPutType = value instanceof Uint8Array ? 'Uint8Array' : typeof value;
          return {};
        },
        get: async () => null,
        delete: async () => {},
        createMultipartUpload: async () => ({
          uploadPart: async (partNumber) => ({ partNumber, etag: `etag_${partNumber}` }),
          complete: async () => ({}),
          abort: async () => {},
        }),
      };
      const stream1 = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(payloadBytes);
          ctrl.close();
        },
      });
      const r1 = await streamUploadToR2WithSha256({
        bucket: workerdMockBucket,
        r2Key: 'test/file1.zip',
        body: stream1,
        contentType: 'application/zip',
        maxBytes: 250 * 1024 * 1024,
      });
      assert.equal(r1.sha256Hex, expectedSha);
      assert.equal(r1.byteLength, payloadBytes.byteLength);
      assert.equal(receivedPutType, 'Uint8Array', 'Chunked <5 MiB upload must pass known-length Uint8Array to bucket.put');

      // Case B: Bucket with createMultipartUpload receiving > 5 MiB (2 chunks -> multipart uploadPart + complete)
      const partA = new Uint8Array(5 * 1024 * 1024 + 128);
      partA.fill(0x41);
      const partB = new Uint8Array(1024);
      partB.fill(0x42);
      const expectedMultiSha = crypto.createHash('sha256').update(partA).update(partB).digest('hex');
      const uploadedPartNumbers: number[] = [];
      let completedCount = 0;
      const multipartBucket: R2BucketLike = {
        put: async () => {
          throw new Error('put() should not be called when multipart exceeds 5 MiB');
        },
        get: async () => null,
        delete: async () => {},
        createMultipartUpload: async () => ({
          uploadPart: async (partNumber) => {
            uploadedPartNumbers.push(partNumber);
            return { partNumber, etag: `etag_${partNumber}` };
          },
          complete: async (parts) => {
            completedCount = parts.length;
            return {};
          },
          abort: async () => {},
        }),
      };
      const stream2 = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(partA);
          ctrl.enqueue(partB);
          ctrl.close();
        },
      });
      const r2 = await streamUploadToR2WithSha256({
        bucket: multipartBucket,
        r2Key: 'test/large.zip',
        body: stream2,
        contentType: 'application/zip',
        maxBytes: 250 * 1024 * 1024,
      });
      assert.equal(r2.sha256Hex, expectedMultiSha);
      assert.equal(r2.byteLength, partA.byteLength + partB.byteLength);
      assert.deepEqual(uploadedPartNumbers, [1, 2]);
      assert.equal(completedCount, 2);
    });

    // 9. [P0-13, P0-14, P0-15, P0-16] ABA PayWay, Airwallex, NOWPayments, Deal Hunter & Viettel Post
    await step('[P0-13..P0-16] ABA PayWay, Airwallex, NOWPayments, Deal Hunter & Viettel Post pre-activation fixes', async () => {
      // P0-13: ABA PayWay data:image/png + abamobilebank:// + full HMAC preimage
      assert.ok(sanitizeUniversalQrImageUrl('data:image/png;base64,iVBORw0KGgo='), 'Valid raster PNG data URI must pass');
      assert.throws(() => sanitizeUniversalQrImageUrl('data:image/svg+xml;base64,PHN2Zz4='));
      assert.equal(
        sanitizeUniversalQrCheckoutOrDeeplinkUrl('abamobilebank://ababank.com?type=payway&qrcode=123'),
        'abamobilebank://ababank.com?type=payway&qrcode=123'
      );
      assert.throws(() => sanitizeUniversalQrCheckoutOrDeeplinkUrl('javascript:alert(1)'));

      const abaKey = 'aba_w1_secret_32_bytes_minimum_!!';
      const abaPrep = await prepareSellerQrGatewayWrite({
        provider_code: 'ABA_PAYWAY',
        display_label: 'ABA KHQR W1',
        settlement_currency: 'KHR',
        public_account: { sandbox_mode: false },
        credentials: { client_id: 'merch_w1', api_key: abaKey, webhook_secret: abaKey },
        secretKeyStr: TEST_CODE_KEY,
      });
      const abaGw: SellerQrGatewayRow = {
        id: 'gw_aba_w1',
        seller_id: '__TEST_VERIFY__w1_sel_xss',
        shop_id: null,
        ...abaPrep,
        admin_locked: 0,
        admin_lock_reason: null,
        last_verified_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      let abaSentBody: any = null;
      const { intent: abaIntent } = await createOrReuseUniversalQrIntent({
        db,
        env: baseEnv,
        parentOrderId: 'po_aba_w1',
        payeeSellerId: '__TEST_VERIFY__w1_sel_xss',
        orderIds: ['so_aba_w1'],
        orderCode: 'ORD-ABA-W1',
        amountCore: 63000,
        gateway: abaGw,
        origin: 'https://universal-mall-shop.pages.dev',
        fetchImpl: (async (_u: any, init: any) => {
          abaSentBody = JSON.parse(String(init?.body || '{}'));
          return new Response(
            JSON.stringify({
              tran_id: abaSentBody.tran_id,
              qrString: '000201010212KHQR',
              qrImage: 'data:image/png;base64,iVBORw0KGgo=',
              abapay_deeplink: 'abamobilebank://ababank.com?qrcode=123',
            }),
            { status: 200 }
          );
        }) as typeof fetch,
      });
      const expectedPreimage = `${abaSentBody.req_time}${abaSentBody.merchant_id}${abaSentBody.tran_id}${abaSentBody.amount}${abaSentBody.payment_option}${abaSentBody.callback_url}${abaSentBody.currency}${abaSentBody.lifetime}${abaSentBody.qr_image_template}`;
      const expectedAbaHash = crypto.createHmac('sha512', abaKey).update(expectedPreimage).digest('base64');
      assert.equal(abaSentBody.hash, expectedAbaHash, 'ABA PayWay HMAC-SHA512 preimage must match official v1 order');
      assert.equal(abaIntent.qr_image_url, 'data:image/png;base64,iVBORw0KGgo=');
      assert.equal(abaIntent.checkout_url, 'abamobilebank://ababank.com?qrcode=123');

      // P0-15: Airwallex /confirm sends [pmType]: { flow: 'qrcode' } and fails closed on 400
      const awxPrep = await prepareSellerQrGatewayWrite({
        provider_code: 'AIRWALLEX',
        display_label: 'Airwallex PayNow',
        settlement_currency: 'SGD',
        public_account: { sandbox_mode: true },
        credentials: { client_id: 'awx_w1', api_key: 'awx_secret_w1_123456', webhook_secret: 'awx_wh_w1_32bytes_minimum_key!!' },
        secretKeyStr: TEST_CODE_KEY,
      });
      const awxGw: SellerQrGatewayRow = {
        id: 'gw_awx_w1',
        seller_id: '__TEST_VERIFY__w1_sel_xss',
        shop_id: null,
        ...awxPrep,
        admin_locked: 0,
        admin_lock_reason: null,
        last_verified_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      let confirmBody: any = null;
      const { intent: awxIntent } = await createOrReuseUniversalQrIntent({
        db,
        env: baseEnv,
        parentOrderId: 'po_awx_w1',
        payeeSellerId: '__TEST_VERIFY__w1_sel_xss',
        orderIds: ['so_awx_w1'],
        orderCode: 'ORD-AWX-W1',
        amountCore: 200000,
        gateway: awxGw,
        origin: 'https://universal-mall-shop.pages.dev',
        fetchImpl: (async (u: any, init: any) => {
          const url = String(u);
          if (url.endsWith('/authentication/login')) {
            return new Response(JSON.stringify({ token: 'tok_w1', expires_at: new Date(Date.now() + 600_000).toISOString() }), { status: 200 });
          }
          if (url.endsWith('/payment_intents/create')) {
            return new Response(JSON.stringify({ id: 'int_awx_cfm_1' }), { status: 201 });
          }
          if (url.includes('/confirm')) {
            confirmBody = JSON.parse(String(init?.body || '{}'));
            return new Response(JSON.stringify({ id: 'int_awx_cfm_1', next_action: { qrcode: '000201PAYNOW_QR' } }), { status: 200 });
          }
          return new Response('not found', { status: 404 });
        }) as typeof fetch,
      });
      assert.equal(confirmBody?.payment_method?.type, 'paynow');
      assert.deepEqual(confirmBody?.payment_method?.paynow, { flow: 'qrcode' });
      assert.equal(awxIntent.qr_payload, '000201PAYNOW_QR');

      // Fail-closed when /confirm returns 400
      await assert.rejects(
        () =>
          createOrReuseUniversalQrIntent({
            db,
            env: baseEnv,
            parentOrderId: 'po_awx_w1_fail',
            payeeSellerId: '__TEST_VERIFY__w1_sel_xss',
            orderIds: ['so_awx_w1_fail'],
            orderCode: 'ORD-AWX-FAIL',
            amountCore: 200000,
            gateway: awxGw,
            origin: 'https://universal-mall-shop.pages.dev',
            fetchImpl: (async (u: any) => {
              const url = String(u);
              if (url.endsWith('/authentication/login')) {
                return new Response(JSON.stringify({ token: 'tok_w1', expires_at: new Date(Date.now() + 600_000).toISOString() }), { status: 200 });
              }
              if (url.endsWith('/payment_intents/create')) {
                return new Response(JSON.stringify({ id: 'int_awx_fail' }), { status: 201 });
              }
              return new Response(JSON.stringify({ message: 'Invalid flow' }), { status: 400 });
            }) as typeof fetch,
          }),
        (err: any) => err?.code === 'AIRWALLEX_CONFIRM_ERROR'
      );

      // P0-14: NOWPayments null coercion + ratio priority + UNDERPAID -> PAID promotion
      const npParsed = parseCryptoWebhookPayload('NOWPAYMENTS', {
        payment_id: 'np_w1_100',
        order_id: 'NP-W1-REF',
        payment_status: 'confirmed',
        price_amount: 10,
        pay_amount: 10,
        actually_paid: 10,
        actually_paid_at_fiat: null,
        outcome_amount: 9.85,
        outcome_currency: 'usd',
      });
      assert.equal(npParsed.paidUsdCents, 1000, 'Full crypto ratio must take priority over net outcome_amount and null fiat');

      // Seed prior UNDERPAID tx and promote it with a finished IPN
      sqlite
        .prepare(
          `INSERT INTO seller_crypto_transactions (
             id, shop_id, provider, amount_vnd, expected_usd_cents, paid_usd_cents,
             pay_currency, gateway_trans_id, status, exception_code, created_at
           ) VALUES ('__TEST_VERIFY__np_underpaid', '__TEST_VERIFY__w1_sel_xss', 'NOWPAYMENTS', 250000, 1000, 500, 'USDT', 'np_w1_promo_1', 'UNDERPAID', 'CRYPTO_UNDERPAID', datetime('now'))`
        )
        .run();
      const npCfg: SellerCryptoConfigRow = {
        seller_id: '__TEST_VERIFY__w1_sel_xss',
        provider: 'NOWPAYMENTS',
        is_enabled: 1,
        admin_locked: 0,
      } as any;
      const npPromoPayload = {
        payment_id: 'np_w1_promo_1',
        order_id: 'NONEXISTENT_REF_CHECK_PROMO',
        payment_status: 'finished',
        price_amount: 10,
        pay_amount: 10,
        actually_paid: 10,
        pay_currency: 'USDT',
        payin_hash: '0xnp1',
      };
      const promoRes = await processCryptoIpnWebhook({
        db,
        env: baseEnv,
        cfg: npCfg,
        payload: npPromoPayload,
        rawBodyText: JSON.stringify(npPromoPayload),
      });
      assert.notEqual(promoRes.status, 'DUPLICATE_IDEMPOTENT', 'Finished IPN with higher paidUsdCents must promote UNDERPAID tx');

      // P0-16: Deal Hunter shope.ee + trustedProviderOffer + TikTok Shop v2 HMAC sign
      assert.equal(ALLOWED_SHOPEE_HOSTS.has('shope.ee'), true);
      assert.equal(ALLOWED_SHORTENER_HOSTS.has('shope.ee'), true);
      const ttSign = await computeTikTokShopOpenApiV2Sign({
        appSecret: 'tt_sec_w1',
        apiPath: '/affiliate_buyer/202405/products/search',
        queryParams: { timestamp: '1700000000', app_key: 'tt_key_w1', access_token: 'ignored_token' },
        bodyText: '{"page_size":8}',
      });
      const expectedTtSign = crypto
        .createHmac('sha256', 'tt_sec_w1')
        .update('tt_sec_w1/affiliate_buyer/202405/products/searchapp_keytt_key_w1timestamp1700000000{"page_size":8}tt_sec_w1')
        .digest('hex');
      assert.equal(ttSign, expectedTtSign, 'TikTok Shop Open API v2 HMAC-SHA256 sign must match official spec');
      const trustedUrl = buildOutboundAffiliateLink({
        baseTargetUrl: 'https://s.shopee.vn/abc123',
        clickCode: 'clk_w1',
        platform: 'SHOPEE',
        credentialMode: 'PLATFORM_POOL',
        activeCredentials: {},
        trustedProviderOffer: true,
      });
      assert.ok(trustedUrl.includes('sub_id=clk_w1'));
      assert.throws(
        () =>
          buildOutboundAffiliateLink({
            baseTargetUrl: 'https://s.shopee.vn/abc123',
            clickCode: 'clk_w1',
            platform: 'SHOPEE',
            credentialMode: 'PLATFORM_POOL',
            activeCredentials: {},
            trustedProviderOffer: false,
          }),
        (err: any) => err?.code === 'SHORTLINK_FORBIDDEN_IN_PLATFORM_POOL'
      );

      // P0-16: Viettel Post getPrice & createOrderNlp required fields
      let vtpPriceSent: any = null;
      let vtpCreateSent: any = null;
      const vtpMockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.includes('/v2/categories/listDistrict')) {
          return new Response(
            JSON.stringify({ status: 200, data: [{ DISTRICT_ID: 1234, DISTRICT_NAME: 'Quận Cầu Giấy' }] }),
            { status: 200 }
          );
        }
        if (u.includes('/v2/order/getPrice')) {
          vtpPriceSent = JSON.parse(String(init?.body || '{}'));
          return new Response(JSON.stringify({ status: 200, error: false, data: { MONEY_TOTAL: 29000 } }), { status: 200 });
        }
        if (u.includes('/v2/order/createOrderNlp')) {
          vtpCreateSent = JSON.parse(String(init?.body || '{}'));
          return new Response(
            JSON.stringify({ status: 200, error: false, data: { ORDER_NUMBER: 'VTP-W1-001', MONEY_TOTAL: 29000 } }),
            { status: 200 }
          );
        }
        return new Response('not found', { status: 404 });
      }) as typeof fetch;

      const vtpEnv = { ...baseEnv, VIETTEL_POST_TOKEN: 'vtp_tok_w1' };
      const feeRes = await calculateCarrierFee(
        vtpEnv,
        { carrier: 'VTP', province: 'Hà Nội', district: 'Cầu Giấy', weightGrams: 500, orderValue: 150000 },
        vtpMockFetch
      );
      assert.equal(feeRes.payload.success, true);
      assert.equal(vtpPriceSent?.PRODUCT_TYPE, 'HH');
      assert.equal(vtpPriceSent?.NATIONAL_TYPE, 1);
      assert.equal(vtpPriceSent?.SENDER_DISTRICT, 1234);
      assert.equal(vtpPriceSent?.RECEIVER_DISTRICT, 1234);

      const shipRes = await createCarrierShipment(
        vtpEnv,
        {
          orderId: 'ORD-VTP-W1',
          carrier: 'VTP',
          customerName: 'Nguyen Van A',
          customerPhone: '0912345678',
          destinationAddress: '123 Cau Giay, Ha Noi',
          province: 'Hà Nội',
          district: 'Cầu Giấy',
          weightGrams: 500,
          orderValue: 150000,
          items: [{ name: 'USB Key', quantity: 1 }],
        },
        vtpMockFetch
      );
      assert.equal(shipRes.success, true);
      assert.equal(vtpCreateSent?.PRODUCT_TYPE, 'HH');
      assert.equal(vtpCreateSent?.ORDER_SERVICE_ADD, '');
    });

    console.log(`\n🎉 Suite #118 PASSED (${passed}/${passed} checks)`);
  } finally {
    sqlite.close();
  }
}

run().catch((err) => {
  console.error('❌ Suite #118 FAILED:', err);
  process.exit(1);
});
