/**
 * Suite #114: Wave P2 Security Hardening & Final Pre-Activation Configs
 * Covers HIGH-06 (SSRF + OCR cap), Part II #7/#16/#17 (GHN/VTP, Web Push VAPID, PA1, X402 Cycle 2+),
 * and all MEDIUM #16 controls on real `createProdSchemaD1Harness()` (`schema/d1_prod_schema.sql`).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';

import { isSafeExternalUrl, safeFetchExternalBytes } from '../../functions/services/ssrf_service';
import { onRequest as crawlArticleHandler } from '../../functions/api/crawl-article';
import { onRequestPost as verifyQrSlipPost } from '../../functions/api/seller-orders/multi/[id]/verify-qr-slip';
import { createSignedToken } from '../../functions/services/auth_service';
import { encryptGatewaySecret } from '../../functions/services/seller_gateway_shared';
import { createCarrierShipment, encryptShippingSecret } from '../../functions/services/shipping_carrier_service';
import { onRequestPost as shippingWebhookPost } from '../../functions/api/webhooks/shipping/[carrier]';
import { isKillSwitchExemptWebhookRoute } from '../../functions/services/d1_billing_guard_service';
import { sendWebPushToMember } from '../../functions/services/web_push_vapid_service';
import { handleAdminSupplierByIdRequest } from '../../functions/api/admin/suppliers/[id]';
import { encryptSupplierSecret } from '../../functions/services/supplier_connector_service';
import { handleCh5Ch7Routes } from '../../functions/routes/ch5_ch7_routes';
import { sanitizeSafeNavUrl } from '../../src/utils/safeUrl';
import { sanitizeUniversalQrExternalUrl } from '../../functions/services/seller_universal_qr_service';
import { onRequestGet as homepageImageGet } from '../../functions/api/homepage-images/[file]';
import { onRequestGet as productMediaGet } from '../../functions/api/product-media/[file]';
import { onRequestPost as sellerOrderPost } from '../../functions/api/seller/orders/[id]';
import { onRequestPost as sellerWithdrawPost } from '../../functions/api/seller/finance/withdraw';
import { handlePasskeyRoutes } from '../../functions/routes/passkey_routes';
import { base64UrlEncode } from '../../functions/services/webauthn_service';
import { onRequestGet as notificationsSubscribeGet } from '../../functions/api/notifications/subscribe';
import { onRequestGet as missionsListGet } from '../../functions/api/missions/index';
import { onRequestGet as missionDetailGet } from '../../functions/api/missions/[id]';
import { handleSupportChatAi } from '../../functions/services/gemini_ai_service';
import { handleSellerProductReleasesRoute } from '../../functions/services/r2_digital_delivery_service';
import { handleSellerTrialPreviewUploadRoute } from '../../functions/services/product_trial_service';
import { computeSha256 } from '../../functions/services/mission_service';

const JWT_SECRET = 'suite114_jwt_secret_key_for_testing_only_32chars';
const CODE_KEY = 'suite114_code_key_aes256_gcm_test_secret_32chars';
const ADMIN_KEY = 'suite114_admin_sync_secret_key_32chars_test';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    console.error(`  ❌ ${name}:`, err);
    throw err;
  }
}

// Valid minimal 1x1 PNG bytes (with genuine PNG magic header)
const TINY_PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

async function generateTestVapidKeyPair(): Promise<{ publicKeyB64: string; privateKeyJwk: string }> {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const privJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return {
    publicKeyB64: base64UrlEncode(rawPub),
    privateKeyJwk: JSON.stringify(privJwk),
  };
}

async function main() {
  console.log('🧪 [Suite #114] Wave P2 Security Hardening & Final Pre-Activation Configs');

  // 1. SSRF Layer 1+2 + redirect: manual + byte cap across crawl-article, ingest-upcoming-games & upload-icon
  await test('1. [HIGH-06] SSRF blocks [::1], [fc00::1], decimal IP 2130706433, private DNS & 302 -> 169.254.169.254', async () => {
    assert.equal(isSafeExternalUrl('http://[::1]/secret'), false);
    assert.equal(isSafeExternalUrl('http://[fc00::1]/internal'), false);
    assert.equal(isSafeExternalUrl('http://2130706433/admin'), false);
    assert.equal(isSafeExternalUrl('http://169.254.169.254/latest/meta-data/'), false);

    // safeFetchExternalBytes blocks DNS rebinding to private IP
    const rebindRes = await safeFetchExternalBytes('https://rebind.example.com/icon.png', {
      maxRedirects: 0,
      dnsFetchImpl: (async (u: any) => {
        if (String(u).includes('type=A')) {
          return Response.json({ Answer: [{ type: 1, data: '127.0.0.1' }] });
        }
        return Response.json({ Answer: [] });
      }) as any,
      fetchImpl: (async () => {
        throw new Error('fetch MUST NOT be called after DNS rebind block');
      }) as any,
    });
    assert.equal(rebindRes.ok, false);
    assert.equal((rebindRes as any).code, 'SSRF_DNS_BLOCKED');

    // safeFetchExternalBytes blocks 302 redirect to AWS metadata IP
    const redirRes = await safeFetchExternalBytes('https://public-cdn.example.com/img.png', {
      maxRedirects: 2,
      skipDnsCheck: true,
      fetchImpl: (async () =>
        new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest/meta-data/' } })) as any,
    });
    assert.equal(redirRes.ok, false);
    assert.equal((redirRes as any).code, 'SSRF_URL_BLOCKED');

    // crawl-article blocks decimal IP & 302 redirect to metadata IP
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const decRes = await crawlArticleHandler({
        request: new Request(`${ORIGIN}/api/crawl-article`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': ADMIN_KEY },
          body: JSON.stringify({ url: 'http://2130706433/secret' }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY },
      });
      assert.equal(decRes.status, 400);

      const crawlRedirRes = await crawlArticleHandler({
        request: new Request(`${ORIGIN}/api/crawl-article`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': ADMIN_KEY },
          body: JSON.stringify({ url: 'https://news.example.com/post' }),
        }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY },
        dnsFetchImpl: (async (u: any) =>
          String(u).includes('type=A') ? Response.json({ Answer: [{ type: 1, data: '93.184.216.34' }] }) : Response.json({ Answer: [] })) as any,
        fetchImpl: (async () =>
          new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest/' } })) as any,
      });
      assert.equal(crawlRedirRes.status, 400);
      const crawlRedirJson: any = await crawlRedirRes.json();
      assert.equal(crawlRedirJson.code, 'SSRF_REDIRECT_BLOCKED');

      // Source guards for ingest-upcoming-games & upload-icon using safeFetchExternalBytes + maxRedirects: 0
      const ingestSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/crawler/ingest-upcoming-games.ts'), 'utf8');
      const uploadSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/games/upload-icon.ts'), 'utf8');
      assert.ok(ingestSrc.includes('safeFetchExternalBytes') && ingestSrc.includes('maxRedirects: 0'));
      assert.ok(uploadSrc.includes('safeFetchExternalBytes') && uploadSrc.includes('maxRedirects: 0'));
    } finally {
      harness.raw.close();
    }
  });

  // 2. verify-qr-slip.ts: fake magic bytes, wcg_ai_usr_* payment_enabled=false, and 5-attempt OCR cap (6th -> 429)
  await test('2. [HIGH-06] verify-qr-slip blocks fake magic bytes, wcg_ai_usr_* without payment_enabled, and caps OCR at 5 attempts (6th -> 429)', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const expIso = new Date(Date.now() + 1800_000).toISOString();
      const buyerToken = await createSignedToken(
        { id: 'mem_ocr114', username: 'ocrbuyer', role: 'USER', email: 'ocr114@example.com' },
        JWT_SECRET
      );
      const rawAiKey = 'wcg_ai_usr_suite114_test_key_0000000000000000000000000000';
      const aiKeyHash = await computeSha256(rawAiKey);
      const encCreds = await encryptGatewaySecret(JSON.stringify({ api_key: 'easyslip_test_key_114' }), CODE_KEY);

      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_ocr114', 'ocrbuyer', 'OCR Buyer', 'ocr114@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`).bind(buyerToken, nowIso, nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
                    VALUES ('mem_sel_ocr114', 'ocrseller', 'OCR Seller', 'ocrs114@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_ocr114', 'mem_sel_ocr114', 'Thai Shop', 'thai-shop-114', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO user_ai_api_keys (id, member_id, name, key_prefix, key_hash, scopes, wallet_permissions, is_active, created_at)
                    VALUES ('uak_114', 'mem_ocr114', 'ReadOnly AI', 'wcg_ai_usr_su', ?, '["ORDERS_READ"]', '{"payment_enabled":false}', 1, ?)`).bind(aiKeyHash, nowIso),
        db.prepare(`INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, payment_method, status, expires_at, created_at, updated_at)
                    VALUES ('po_ocr114', 'PO-OCR-114', 'mem_ocr114', 100000, 'UNIVERSAL_QR', 'PENDING_PAYMENT', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_qr_gateways (id, seller_id, shop_id, provider_code, preset_code, engine_type, display_label, settlement_currency, match_mode, public_account_json, credentials_encrypted, is_enabled, admin_locked, created_at, updated_at)
                    VALUES ('gw_ocr114', 'sel_ocr114', 'sel_ocr114', 'EASYSLIP', '', 'SLIP_OCR', 'EasySlip', 'THB', 'SLIP_OCR_VERIFY', '{"receiving_bank_code":"KBANK","account_number":"1234564829"}', ?, 1, 0, ?, ?)`).bind(encCreds, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_qr_payment_intents (id, parent_order_id, seller_id, order_ids_json, gateway_id, provider_code, preset_code, engine_type, match_mode, amount_core, settlement_currency, currency_exponent, fx_vnd_per_unit_snapshot, fx_spread_pct_snapshot, base_minor_amount, unique_suffix_minor, payable_minor_amount, paid_minor_amount, payment_memo_code, status, expires_at, created_at, updated_at)
                    VALUES ('qri_ocr114', 'po_ocr114', 'sel_ocr114', '[]', 'gw_ocr114', 'EASYSLIP', '', 'SLIP_OCR', 'SLIP_OCR_VERIFY', 100000, 'THB', 2, 730, 0, 13700, 0, 13700, 0, 'P47OCR114', 'PENDING', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
      ]);

      // 2a. wcg_ai_usr_* with payment_enabled=false -> 403
      const aiKeyRes = await verifyQrSlipPost({
        params: { id: 'po_ocr114' },
        request: new Request(`${ORIGIN}/api/seller-orders/multi/po_ocr114/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': rawAiKey },
          body: JSON.stringify({ intent_id: 'qri_ocr114', slip_payload: '00410006000001010300402201234' }),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(aiKeyRes.status, 403);

      // 2b. Fake magic bytes (HTML disguised as image/png) -> 400 INVALID_SLIP_IMAGE_MAGIC
      const form = new FormData();
      form.append('intent_id', 'qri_ocr114');
      form.append('file', new File([new TextEncoder().encode('<svg><script>alert(1)</script></svg>')], 'slip.png', { type: 'image/png' }));
      const magicRes = await verifyQrSlipPost({
        params: { id: 'po_ocr114' },
        request: new Request(`${ORIGIN}/api/seller-orders/multi/po_ocr114/verify-qr-slip`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerToken}` },
          body: form,
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(magicRes.status, 400);
      const magicJson: any = await magicRes.json();
      assert.equal(magicJson.code, 'INVALID_SLIP_IMAGE_MAGIC');

      // 2c. 5 OCR attempts allowed, 6th attempt -> 429 SLIP_OCR_ATTEMPT_LIMIT with 0 upstream OCR calls
      let ocrFetchCalls = 0;
      const mockOcrFetch: typeof fetch = (async () => {
        ocrFetchCalls += 1;
        return Response.json({
          status: 200,
          data: {
            transRef: `REF-${ocrFetchCalls}`,
            amount: { amount: 137 },
            date: new Date().toISOString(),
            receiver: { bank: { id: '014' }, account: { bank: { account: 'xxx-9999' } } },
          },
        });
      }) as any;

      for (let i = 1; i <= 5; i++) {
        const r = await verifyQrSlipPost({
          params: { id: 'po_ocr114' },
          request: new Request(`${ORIGIN}/api/seller-orders/multi/po_ocr114/verify-qr-slip`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
            body: JSON.stringify({ intent_id: 'qri_ocr114', slip_payload: `SLIP_TRY_${i}` }),
          }),
          env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
          fetchImpl: mockOcrFetch,
        } as any);
        assert.equal(r.status, 400); // receiver mismatch on attempts 1..5
      }
      assert.equal(ocrFetchCalls, 5);

      const sixth = await verifyQrSlipPost({
        params: { id: 'po_ocr114' },
        request: new Request(`${ORIGIN}/api/seller-orders/multi/po_ocr114/verify-qr-slip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ intent_id: 'qri_ocr114', slip_payload: 'SLIP_TRY_6' }),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
        fetchImpl: mockOcrFetch,
      } as any);
      assert.equal(sixth.status, 429);
      const sixthJson: any = await sixth.json();
      assert.equal(sixthJson.code, 'SLIP_OCR_ATTEMPT_LIMIT');
      assert.equal(ocrFetchCalls, 5, '6th attempt MUST NOT call upstream OCR provider');
    } finally {
      harness.raw.close();
    }
  });

  // 3. GHN dynamic master-data + VTP createOrderNlp + VTP Token webhook header + D1 Guard + OrdersModule ?secret= hint
  await test('3. [P2 #7] GHN dynamic lookup (no hardcoded 20308/1485), VTP createOrderNlp, VTP Token header & D1 Guard exemption', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      let ghnCreateBody: any = null;
      let vtpCreateUrl = '';
      const mockFetch: typeof fetch = (async (u: any, init?: any) => {
        const url = String(u);
        if (url.includes('/master-data/province')) {
          return Response.json({ code: 200, data: [{ ProvinceID: 203, ProvinceName: 'Đà Nẵng' }] });
        }
        if (url.includes('/master-data/district')) {
          return Response.json({ code: 200, data: [{ DistrictID: 1526, DistrictName: 'Quận Hải Châu' }] });
        }
        if (url.includes('/master-data/ward')) {
          return Response.json({ code: 200, data: [{ WardCode: '40103', WardName: 'Phường Thạch Thang' }] });
        }
        if (url.includes('/v2/shipping-order/create')) {
          ghnCreateBody = JSON.parse(String(init?.body || '{}'));
          return Response.json({ code: 200, data: { order_code: 'GHN-DN-114', total_fee: 29000 } });
        }
        if (url.includes('/v2/order/createOrderNlp')) {
          vtpCreateUrl = url;
          return Response.json({ status: 200, error: false, data: { ORDER_NUMBER: 'VTP-NLP-114', MONEY_TOTAL: 31000 } });
        }
        return new Response('not found', { status: 404 });
      }) as any;

      const shipEnv = {
        DB: db,
        MARKETPLACE_CODE_KEY: CODE_KEY,
        GHN_API_TOKEN: 'ghn_tok_114',
        GHN_SHOP_ID: '123456',
        VIETTEL_POST_TOKEN: 'vtp_tok_114',
        SHIPPING_WEBHOOK_SECRET: 'vtp_secret_token_114',
      };

      const ghnRes = await createCarrierShipment(
        shipEnv,
        {
          orderId: 'ORD-GHN-114',
          carrier: 'GHN',
          customerName: 'Nguyen Van B',
          customerPhone: '0901234567',
          destinationAddress: '12 Bạch Đằng, Phường Thạch Thang, Quận Hải Châu, Đà Nẵng',
          province: 'Đà Nẵng',
          district: 'Quận Hải Châu',
          ward: 'Phường Thạch Thang',
        },
        mockFetch
      );
      assert.equal(ghnRes.success, true);
      assert.equal(ghnCreateBody.to_district_id, 1526);
      assert.equal(ghnCreateBody.to_ward_code, '40103');
      assert.notEqual(ghnCreateBody.to_ward_code, '20308');

      const vtpRes = await createCarrierShipment(
        shipEnv,
        {
          orderId: 'ORD-VTP-114',
          carrier: 'VTP',
          customerName: 'Tran Thi C',
          customerPhone: '0909876543',
          destinationAddress: '12 Bạch Đằng, Hải Châu, Đà Nẵng',
        },
        mockFetch
      );
      assert.equal(vtpRes.success, true);
      assert.ok(vtpCreateUrl.includes('/v2/order/createOrderNlp'), 'VTP must call /v2/order/createOrderNlp');

      // VTP webhook accepts `Token` header + D1 Guard exempts it
      const vtpHeaders = new Headers({ 'Content-Type': 'application/json', Token: 'vtp_secret_token_114' });
      assert.equal(
        isKillSwitchExemptWebhookRoute('/api/webhooks/shipping/vtp', 'POST', vtpHeaders, new URL(`${ORIGIN}/api/webhooks/shipping/vtp`)),
        true
      );
      const whRes = await shippingWebhookPost({
        params: { carrier: 'vtp' },
        request: new Request(`${ORIGIN}/api/webhooks/shipping/vtp`, {
          method: 'POST',
          headers: vtpHeaders,
          body: JSON.stringify({ DATA: { ORDER_NUMBER: 'VTP-NONEXISTENT-114', ORDER_STATUS: 501 } }),
        }),
        env: shipEnv,
      } as any);
      assert.notEqual(whRes.status, 401, 'VTP webhook must authenticate via Token header');

      const ordUiSrc = fs.readFileSync(path.join(process.cwd(), 'src/admin/modules/OrdersModule.tsx'), 'utf8');
      assert.ok(ordUiSrc.includes('?secret=') && ordUiSrc.includes('ordWebhookSecretUrlHint'));
      assert.ok(typeof encryptShippingSecret === 'function');
    } finally {
      harness.raw.close();
    }
  });

  // 4. Web Push RFC 8291 dispatch + 410 pruning, PA1 Supplier Test decrypted auth header, & X402 Cycle 2+ Renewal route
  await test('4. [P2 #16-#17] sendWebPushToMember (RFC 8291 + 410 prune), PA1 test auth header & POST /api/billing/subscriptions/:id/x402-renew', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const vapid = await generateTestVapidKeyPair();
      const uaKp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
      const uaPubB64 = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', uaKp.publicKey)));
      const authB64 = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));

      await db.batch([
        db.prepare(`INSERT INTO user_push_subscriptions (id, member_id, platform, endpoint, p256dh_b64, auth_b64, is_active, created_at, updated_at)
                    VALUES ('ups_ok_114', 'mem_push114', 'WEB_PWA', 'https://fcm.googleapis.com/fcm/send/ok114', ?, ?, 1, ?, ?)`).bind(uaPubB64, authB64, nowIso, nowIso),
        db.prepare(`INSERT INTO user_push_subscriptions (id, member_id, platform, endpoint, p256dh_b64, auth_b64, is_active, created_at, updated_at)
                    VALUES ('ups_gone_114', 'mem_push114', 'WEB_PWA', 'https://fcm.googleapis.com/fcm/send/gone114', ?, ?, 1, ?, ?)`).bind(uaPubB64, authB64, nowIso, nowIso),
      ]);

      const capturedPushHeaders: Array<{ url: string; encoding: string | null; auth: string | null }> = [];
      const pushOut = await sendWebPushToMember(
        db,
        { VAPID_PUBLIC_KEY: vapid.publicKeyB64, VAPID_PRIVATE_KEY: vapid.privateKeyJwk },
        'mem_push114',
        { title: 'Order Paid', body: 'Your order is ready', url: '/orders' },
        (async (u: any, init?: any) => {
          const h = new Headers(init?.headers || {});
          capturedPushHeaders.push({ url: String(u), encoding: h.get('Content-Encoding'), auth: h.get('Authorization') });
          if (String(u).includes('gone114')) return new Response('Gone', { status: 410 });
          return new Response('', { status: 201 });
        }) as any
      );
      assert.equal(pushOut.sent, 1);
      assert.equal(pushOut.cleaned, 1);
      assert.equal(capturedPushHeaders[0].encoding, 'aes128gcm');
      assert.ok(String(capturedPushHeaders[0].auth || '').startsWith('vapid t='));
      const goneRow = await db.prepare("SELECT id FROM user_push_subscriptions WHERE id = 'ups_gone_114'").first();
      assert.equal(goneRow, null, '410 stale push subscription must be pruned from D1');

      // 4b. PA1 Supplier Test sends decrypted Bearer auth header
      const encSupKey = await encryptSupplierSecret('pa1_live_bearer_secret_114', { MARKETPLACE_CODE_KEY: CODE_KEY });
      await db.prepare(`
        INSERT INTO external_suppliers (id, name, code, mode, base_url, auth_type, auth_header_name, encrypted_api_key, balance_path, is_active, created_at, updated_at)
        VALUES ('sup_114', 'PA1 Partner', 'PA1_114', 'PA1', 'https://partner.example.com', 'BEARER', 'Authorization', ?, '/v1/balance', 1, ?, ?)
      `).bind(encSupKey, nowIso, nowIso).run();

      let seenAuthHeader = '';
      const origFetch = globalThis.fetch;
      globalThis.fetch = (async (u: any) => {
        if (String(u).includes('cloudflare-dns.com')) {
          return String(u).includes('type=A')
            ? Response.json({ Answer: [{ type: 1, data: '93.184.216.34' }] })
            : Response.json({ Answer: [] });
        }
        return Response.json({ balance: 100 });
      }) as any;
      try {
        const supRes = await handleAdminSupplierByIdRequest(
          {
            params: { id: 'sup_114' },
            request: new Request('https://admin-universal-mall.pages.dev/api/admin/suppliers/sup_114/test', {
              method: 'POST',
              headers: { 'X-Admin-Key': ADMIN_KEY },
            }),
            env: { DB: db, ADMIN_API_KEY: ADMIN_KEY, MARKETPLACE_CODE_KEY: CODE_KEY },
            fetchImpl: (async (_u: any, init?: any) => {
              seenAuthHeader = new Headers(init?.headers || {}).get('Authorization') || '';
              return Response.json({ ok: true });
            }) as any,
          } as any,
          ['sup_114', 'test']
        );
        assert.equal(supRes.status, 200);
        assert.equal(seenAuthHeader, 'Bearer pa1_live_bearer_secret_114');
      } finally {
        globalThis.fetch = origFetch;
      }

      // 4c. POST /api/billing/subscriptions/:id/x402-renew settles Cycle #2+ with real RPC verification
      const sellerWallet = '0x1111111111111111111111111111111111111111';
      const usdcBase = '0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913'.toLowerCase();
      const txHash = '0x' + 'a'.repeat(64);
      const buyerToken = await createSignedToken(
        { id: 'mem_x402b', username: 'x402buyer', role: 'USER', email: 'x402b@example.com' },
        JWT_SECRET
      );
      const periodEndFuture = new Date(Date.now() + 24 * 3600_000).toISOString();
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_x402b', 'x402buyer', 'X402 Buyer', 'x402b@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`).bind(buyerToken, nowIso, nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
                    VALUES ('mem_x402s', 'x402seller', 'X402 Seller', 'x402s@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
                    VALUES ('sel_x402', 'mem_x402s', 'X402 Shop', 'x402-shop-114', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_crypto_config (seller_id, shop_id, provider, is_active, x402_network, x402_wallet_address, created_at, updated_at)
                    VALUES ('sel_x402', 'sel_x402', 'X402_DIRECT', 1, 'BASE_USDC', ?, ?, ?)`).bind(sellerWallet, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_billing_subscriptions (id, seller_id, buyer_member_id, product_id, billing_mode, interval_hours, unit_price_core, status, current_period_start, current_period_end, next_due_at, created_at, updated_at)
                    VALUES ('sub_x402_114', 'sel_x402', 'mem_x402b', 'prod_x402_114', 'PREPAID_CYCLE', 24, 25000, 'ACTIVE', ?, ?, ?, ?, ?)`).bind(nowIso, periodEndFuture, periodEndFuture, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status, created_at, updated_at)
                    VALUES ('cyc_x402_2', 'sub_x402_114', 'sel_x402', 'mem_x402b', 2, 25000, 'SUBX402C2', ?, ?, ?, 'PENDING', ?, ?)`).bind(nowIso, periodEndFuture, periodEndFuture, nowIso, nowIso),
      ]);

      const paddedTo = '0x' + '0'.repeat(24) + sellerWallet.slice(2);
      const amountUsdcUnitsHex = '0x' + (2_000_000).toString(16).padStart(64, '0'); // 2.00 USDC >= 25,000 VND
      const nowBlockHex = '0x' + Math.floor(Date.now() / 1000).toString(16);
      const mockRpcFetch: typeof fetch = (async (_u: any, init?: any) => {
        const payload = JSON.parse(String(init?.body || '{}'));
        if (payload.method === 'eth_getTransactionReceipt') {
          return Response.json({
            jsonrpc: '2.0',
            id: 1,
            result: {
              status: '0x1',
              blockNumber: '0x10',
              logs: [
                {
                  address: usdcBase,
                  topics: [
                    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
                    '0x' + '0'.repeat(64),
                    paddedTo,
                  ],
                  data: amountUsdcUnitsHex,
                },
              ],
            },
          });
        }
        if (payload.method === 'eth_chainId') {
          return Response.json({ jsonrpc: '2.0', id: 0, result: '0x2105' });
        }
        if (payload.method === 'eth_blockNumber') {
          return Response.json({ jsonrpc: '2.0', id: 3, result: '0x20' });
        }
        if (payload.method === 'eth_getBlockByNumber') {
          return Response.json({ jsonrpc: '2.0', id: 2, result: { timestamp: nowBlockHex } });
        }
        return Response.json({ jsonrpc: '2.0', id: 3, result: null });
      }) as any;

      const renewReq = new Request(`${ORIGIN}/api/billing/subscriptions/sub_x402_114/x402-renew`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
        body: JSON.stringify({ tx_hash: txHash, network: 'BASE_USDC' }),
      });
      const renewRes = await handleCh5Ch7Routes({
        context: { request: renewReq, env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY, fetchImpl: mockRpcFetch } as any },
        request: renewReq,
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY, fetchImpl: mockRpcFetch } as any,
        url: new URL(renewReq.url),
        pathname: '/api/billing/subscriptions/sub_x402_114/x402-renew',
        method: 'POST',
      } as any);
      const renewJson: any = await renewRes!.json();
      assert.equal(renewRes?.status, 200, `x402-renew failed: ${JSON.stringify(renewJson)}`);
      assert.equal(renewJson.success, true);
      assert.equal(renewJson.cycleId, 'cyc_x402_2');
    } finally {
      harness.raw.close();
    }
  });

  // 5. Frontend URL sanitizer & Universal QR external URL sanitizer
  await test('5. [MEDIUM #16] sanitizeSafeNavUrl & sanitizeUniversalQrExternalUrl reject javascript:/data:/vbscript:/protocol-relative URLs', async () => {
    assert.equal(sanitizeSafeNavUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeSafeNavUrl('  JAVASCRIPT:alert(document.cookie)'), null);
    assert.equal(sanitizeSafeNavUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(sanitizeSafeNavUrl('vbscript:msgbox(1)'), null);
    assert.equal(sanitizeSafeNavUrl('//evil.com/phish'), null);
    assert.equal(sanitizeSafeNavUrl('https://universal-mall-shop.pages.dev/orders'), 'https://universal-mall-shop.pages.dev/orders');
    assert.equal(sanitizeSafeNavUrl('/vi/cua-hang'), '/vi/cua-hang');
    assert.equal(sanitizeSafeNavUrl('#top'), '#top');

    assert.throws(() => sanitizeUniversalQrExternalUrl('javascript:alert(1)'), (e: any) => e?.code === 'INVALID_GATEWAY_URL');
    assert.throws(() => sanitizeUniversalQrExternalUrl('//evil.com/qr.png'), (e: any) => e?.code === 'INVALID_GATEWAY_URL');
    assert.equal(sanitizeUniversalQrExternalUrl('https://pay.example.com/qr.png'), 'https://pay.example.com/qr.png');
  });

  // 6. homepage-images & product-media: fixed resize widths 480|800|1200 + X-Content-Type-Options: nosniff
  await test('6. [MEDIUM #16] homepage-images & product-media restrict ?w= to {480,800,1200} and always emit X-Content-Type-Options: nosniff', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const pngB64 = bytesToBase64(TINY_PNG_BYTES);
      await db.batch([
        db.prepare(`INSERT INTO homepage_section_images (id, file_name, content_type, image_base64, size_bytes, is_compressed, created_at, updated_at)
                    VALUES ('hp_114.png', 'hp_114.png', 'image/png', ?, ?, 0, ?, ?)`).bind(pngB64, TINY_PNG_BYTES.length, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_media_assets (id, seller_id, sha256_hash, content_type, image_base64, size_bytes, created_at)
                    VALUES ('pm_114', 'sel_114', 'sha_pm_114', 'image/png', ?, ?, ?)`).bind(pngB64, TINY_PNG_BYTES.length, nowIso),
      ]);

      const hpRes = await homepageImageGet({
        request: new Request(`${ORIGIN}/api/homepage-images/hp_114.png?w=481`),
        env: { DB: db },
        params: { file: 'hp_114.png' },
        waitUntil: () => {},
      });
      assert.equal(hpRes.status, 200);
      assert.equal(hpRes.headers.get('X-Content-Type-Options'), 'nosniff');

      const pmRes = await productMediaGet({
        request: new Request(`${ORIGIN}/api/product-media/pm_114.png?w=481`),
        env: { DB: db },
        params: { file: 'pm_114.png' },
        waitUntil: () => {},
      });
      assert.equal(pmRes.status, 200);
      assert.equal(pmRes.headers.get('X-Content-Type-Options'), 'nosniff');

      const hpSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/homepage-images/[file].ts'), 'utf8');
      const pmSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/product-media/[file].ts'), 'utf8');
      assert.ok(hpSrc.includes('new Set([480, 800, 1200])'));
      assert.ok(pmSrc.includes('new Set([480, 800, 1200])'));
    } finally {
      harness.raw.close();
    }
  });

  // 7. DELIVER_MANUAL clears pending_manual_code = 0; withdraw blocks consecutive <= 500 Core auto-approved withdrawals
  await test('7. [MEDIUM #16] DELIVER_MANUAL sets pending_manual_code=0 & withdraw.ts blocks consecutive APPROVED withdrawals', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const sellerTok = await createSignedToken(
        { id: 'mem_wd114', username: 'wdseller', role: 'SELLER', email: 'wd114@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO system_settings (key, value, updated_at)
                    VALUES ('wcg_marketplace_config_v1', ?, ?)`).bind(JSON.stringify({ platform_wallet_enabled: true, withdraw_approval_threshold_core: 500 }), nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_wd114', 'wdseller', 'WD Seller', 'wd114@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?, ?)`).bind(sellerTok, nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, available_balance_core, bank_name, bank_account, bank_account_name, created_at, updated_at)
                    VALUES ('sel_wd114', 'mem_wd114', 'WD Shop', 'wd-shop-114', 'ACTIVE', 2000, 'TPBank', '0011223344', 'NGUYEN A', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_orders (id, order_code, seller_id, buyer_member_id, product_id, product_name, price_core, status, pending_manual_code, created_at, updated_at)
                    VALUES ('so_man114', 'SO-MAN-114', 'sel_wd114', 'mem_buyer_x', 'prod_x', 'Manual Item', 100, 'PAID', 1, ?, ?)`).bind(nowIso, nowIso),
      ]);

      const delivRes = await sellerOrderPost({
        params: { id: 'so_man114' },
        request: new Request(`${ORIGIN}/api/seller/orders/so_man114`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ action: 'DELIVER_MANUAL', delivered_content: 'KEY-ABC-114' }),
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(delivRes.status, 200);
      const afterOrder = await db.prepare("SELECT status, pending_manual_code FROM seller_orders WHERE id = 'so_man114'").first<any>();
      assert.equal(afterOrder.status, 'DELIVERED');
      assert.equal(Number(afterOrder.pending_manual_code), 0);

      // 1st withdrawal <= 500 Core -> auto-APPROVED (200)
      const wd1 = await sellerWithdrawPost({
        request: new Request(`${ORIGIN}/api/seller/finance/withdraw`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ amount_core: 500, bank_name: 'TPBank', bank_account: '0011223344', bank_account_name: 'NGUYEN A' }),
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(wd1.status, 200);
      const wd1Json: any = await wd1.json();
      assert.equal(wd1Json.withdrawal?.status, 'APPROVED');

      // 2nd consecutive withdrawal while 1st is APPROVED -> blocked (400)
      const wd2 = await sellerWithdrawPost({
        request: new Request(`${ORIGIN}/api/seller/finance/withdraw`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerTok}` },
          body: JSON.stringify({ amount_core: 500, bank_name: 'TPBank', bank_account: '0011223344', bank_account_name: 'NGUYEN A' }),
        }),
        env: { DB: db, JWT_SECRET },
      } as any);
      assert.equal(wd2.status, 400);
    } finally {
      harness.raw.close();
    }
  });

  // 8. Passkey authenticatorData, GET /api/notifications/subscribe auth, & GET /api/missions strips ai_prompt_guidelines
  await test('8. [MEDIUM #16] Passkey requires valid authenticatorData (RP ID + UP|AT); subscribe GET requires auth; missions strips ai_prompt_guidelines', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const userTok = await createSignedToken(
        { id: 'mem_pk114', username: 'pk114', role: 'USER', email: 'pk114@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_pk114', 'pk114', 'PK User', 'pk114@example.com', 'h', 'USER', 'ACTIVE', ?, ?, ?)`).bind(userTok, nowIso, nowIso),
        db.prepare(`INSERT INTO email_subscribers (id, email, user_id, notify_followed_codes, notify_giveaways, notify_sales, subscribed_games, is_active, unsubscribe_token, created_at, updated_at)
                    VALUES ('esub_114', 'other@example.com', 'mem_other', 1, 1, 1, '[]', 1, 'unsub_tok_114', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO missions (id, title, description, reward_type, reward_value, status, ai_prompt_guidelines, created_at, updated_at)
                    VALUES ('mis_114', 'Public Mission', 'Do task', 'CODE', '100', 'ACTIVE', 'SECRET_INTERNAL_RUBRIC_114', ?, ?)`).bind(nowIso, nowIso),
      ]);

      // 8a. Passkey register/verify rejects missing authenticatorData and wrong RP ID
      const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
      const spkiB64 = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey)));
      const optRes = await handlePasskeyRoutes({
        request: new Request(`${ORIGIN}/api/auth/passkey/register/options`, { method: 'POST', headers: { Authorization: `Bearer ${userTok}` } }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/register/options',
        method: 'POST',
      } as any);
      const optJson: any = await optRes!.json();
      const clientData = base64UrlEncode(
        new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: optJson.options.challenge, origin: ORIGIN }))
      );

      const noAuthData = await handlePasskeyRoutes({
        request: new Request(`${ORIGIN}/api/auth/passkey/register/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userTok}` },
          body: JSON.stringify({ credential_id: 'c114_1', public_key_spki_b64: spkiB64, alg: -7, clientDataJSON: clientData }),
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/register/verify',
        method: 'POST',
      } as any);
      assert.equal(noAuthData?.status, 400);

      const wrongRpBytes = new Uint8Array(37);
      wrongRpBytes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('evil.example.com'))), 0);
      wrongRpBytes[32] = 0x41;
      const badRp = await handlePasskeyRoutes({
        request: new Request(`${ORIGIN}/api/auth/passkey/register/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userTok}` },
          body: JSON.stringify({
            credential_id: 'c114_2',
            public_key_spki_b64: spkiB64,
            alg: -7,
            clientDataJSON: clientData,
            authenticatorData: base64UrlEncode(wrongRpBytes),
          }),
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/register/verify',
        method: 'POST',
      } as any);
      assert.equal(badRp?.status, 400);
      const badRpJson: any = await badRp!.json();
      assert.equal(badRpJson.code, 'RP_ID_HASH_MISMATCH');

      // 8b. GET /api/notifications/subscribe: unauth -> 401; member querying another email -> 403
      const subUnauth = await notificationsSubscribeGet({
        request: new Request(`${ORIGIN}/api/notifications/subscribe?email=other@example.com`),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(subUnauth.status, 401);

      const subCross = await notificationsSubscribeGet({
        request: new Request(`${ORIGIN}/api/notifications/subscribe?email=other@example.com`, {
          headers: { Authorization: `Bearer ${userTok}` },
        }),
        env: { DB: db, JWT_SECRET },
      });
      assert.equal(subCross.status, 403);

      // 8c. GET /api/missions & /api/missions/:id strip ai_prompt_guidelines for public callers, keep for Admin
      const pubList = await missionsListGet({
        request: new Request(`${ORIGIN}/api/missions`),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY },
        waitUntil: () => {},
      } as any);
      const pubListJson: any = await pubList.json();
      assert.equal(pubListJson.missions[0].ai_prompt_guidelines, undefined);

      const pubDet = await missionDetailGet({
        params: { id: 'mis_114' },
        request: new Request(`${ORIGIN}/api/missions/mis_114`),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY },
      } as any);
      const pubDetJson: any = await pubDet.json();
      assert.equal(pubDetJson.mission.ai_prompt_guidelines, undefined);

      const admDet = await missionDetailGet({
        params: { id: 'mis_114' },
        request: new Request(`${ORIGIN}/api/missions/mis_114`, { headers: { Authorization: `Bearer ${ADMIN_KEY}` } }),
        env: { DB: db, ADMIN_API_KEY: ADMIN_KEY },
      } as any);
      const admDetJson: any = await admDet.json();
      assert.equal(admDetJson.mission.ai_prompt_guidelines, 'SECRET_INTERNAL_RUBRIC_114');
    } finally {
      harness.raw.close();
    }
  });

  // 9. AI CSKH per-account rate limit & R2 quota pre-check BEFORE bucket.put()
  await test('9. [MEDIUM #16] AI CSKH enforces per-account rate limit & R2 upload rejects 413 BEFORE bucket.put()', async () => {
    const harness = createProdSchemaD1Harness();
    const db = harness.db as unknown as D1Database;
    try {
      const nowIso = new Date().toISOString();
      const sellerTok = await createSignedToken(
        { id: 'mem_r2q114', username: 'r2qseller', role: 'SELLER', email: 'r2q114@example.com' },
        JWT_SECRET
      );
      await db.batch([
        db.prepare(`INSERT INTO system_settings (key, value, updated_at)
                    VALUES ('wcg_ai_automation_config_v1', ?, ?)`).bind(
          JSON.stringify({ ai_cskh_enabled: true, cskh_auto_reply_buyer: true, cskh_min_confidence: 0.7 }),
          nowIso
        ),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, session_token, created_at, updated_at)
                    VALUES ('mem_r2q114', 'r2qseller', 'R2 Seller', 'r2q114@example.com', 'h', 'SELLER', 'ACTIVE', ?, ?, ?)`).bind(sellerTok, nowIso, nowIso),
        db.prepare(`INSERT INTO members (id, username, full_name, email, password_hash, role, status, created_at, updated_at)
                    VALUES ('mem_chat114', 'chatbuyer', 'Chat Buyer', 'chat114@example.com', 'h', 'USER', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, r2_used_bytes, r2_quota_bytes, saas_plan_tier, created_at, updated_at)
                    VALUES ('sel_r2q114', 'mem_r2q114', 'Full R2 Shop', 'full-r2-114', 'ACTIVE', 209715100, 209715200, 'FREE', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode, delivery_type, created_at, updated_at)
                    VALUES ('prod_r2q114', 'sel_r2q114', 'digital-assets', 'Big Kit', '/logo.webp', 10000, 'APPROVED', 'digital', 'R2_FILE', 'AUTO', ?, ?)`).bind(nowIso, nowIso),
        db.prepare(`INSERT INTO chat_conversations (id, channel_type, buyer_member_id, participant_key, status, last_message_at, created_at, updated_at)
                    VALUES ('conv_cskh114', 'BUYER_ADMIN', 'mem_chat114', 'BUYER_ADMIN:mem_chat114', 'OPEN', ?, ?, ?)`).bind(nowIso, nowIso, nowIso),
        db.prepare(`INSERT INTO chat_messages (conversation_id, sender_role, sender_member_id, sender_display_name, body, created_at)
                    VALUES ('conv_cskh114', 'BUYER', 'mem_chat114', 'Chat Buyer', 'Hello support', ?)`).bind(nowIso),
      ]);

      // 9a. AI CSKH rate limit: max 2 calls / 10m -> 3rd call skips without invoking fetchImpl
      let geminiCalls = 0;
      const mockGeminiFetch: typeof fetch = (async () => {
        geminiCalls += 1;
        return Response.json({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ intent: 'FAQ', confidence: 0.9, escalate: false, reply: 'Xin chào' }) }],
              },
            },
          ],
        });
      }) as any;

      const aiEnv: any = { DB: db, GEMINI_API_KEY: 'AIzaSySuite114FakeKeyForMockTest123456', AI_CSKH_MAX_PER_10M: '2' };
      await handleSupportChatAi({ env: aiEnv, conversationId: 'conv_cskh114', triggerRole: 'BUYER', fetchImpl: mockGeminiFetch });
      await handleSupportChatAi({ env: aiEnv, conversationId: 'conv_cskh114', triggerRole: 'BUYER', fetchImpl: mockGeminiFetch });
      const callsAfterTwo = geminiCalls;
      const thirdRes = await handleSupportChatAi({ env: aiEnv, conversationId: 'conv_cskh114', triggerRole: 'BUYER', fetchImpl: mockGeminiFetch });
      assert.equal(thirdRes.action, 'SKIPPED');
      assert.equal(geminiCalls, callsAfterTwo, '3rd AI CSKH call past per-account cap MUST NOT invoke Gemini');

      // 9b. R2 release & trial preview upload reject 413 R2_QUOTA_EXCEEDED BEFORE calling bucket.put()
      let bucketPutCalls = 0;
      const mockBucket = {
        async put() {
          bucketPutCalls += 1;
          return {};
        },
        async get() { return null; },
        async delete() {},
      };

      const relRes = await handleSellerProductReleasesRoute(
        {
          request: new Request(`${ORIGIN}/api/seller/products/prod_r2q114/releases`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${sellerTok}`,
              'X-Release-Version': '1.0.0',
              'X-File-Name': 'kit.zip',
              'Content-Type': 'application/zip',
              'Content-Length': '500',
            },
            body: new Uint8Array(500),
          }),
          env: { DB: db, JWT_SECRET, DIGITAL_ASSETS_BUCKET: mockBucket },
        },
        'prod_r2q114'
      );
      assert.equal(relRes.status, 413);
      const relJson: any = await relRes.json();
      assert.equal(relJson.code, 'R2_QUOTA_EXCEEDED');
      assert.equal(bucketPutCalls, 0, 'Release upload over quota MUST NOT call bucket.put()');

      const prevRes = await handleSellerTrialPreviewUploadRoute(
        {
          request: new Request(`${ORIGIN}/api/seller/products/prod_r2q114/trial-preview`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${sellerTok}`,
              'X-File-Name': 'sample.pdf',
              'Content-Type': 'application/pdf',
              'Content-Length': '500',
            },
            body: new Uint8Array(500),
          }),
          env: { DB: db, JWT_SECRET, DIGITAL_ASSETS_BUCKET: mockBucket },
        },
        'prod_r2q114'
      );
      assert.equal(prevRes.status, 413);
      const prevJson: any = await prevRes.json();
      assert.equal(prevJson.code, 'R2_QUOTA_EXCEEDED');
      assert.equal(bucketPutCalls, 0, 'Trial preview upload over quota MUST NOT call bucket.put()');
    } finally {
      harness.raw.close();
    }
  });

  console.log(`\n🎉 [Suite #114] ALL ${passed}/9 Wave P2 Security & Pre-Activation checks PASSED!`);
}

main().catch((err) => {
  console.error('❌ [Suite #114] FAILED:', err);
  process.exit(1);
});
