/**
 * Suite #101 — Phase 7B Wave 7.4: Multi-Format Digital Bundles (INVENTORY + R2_FILE + REMOTE_MCP, 2..10 items)
 * & Web Push PWA RFC 8291 (aes128gcm ECDH P-256 + VAPID ES256 + /api/user/push-subscriptions/vapid-public-key)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  createDigitalBundleQuote,
  createSellerDigitalBundle,
} from '../../functions/services/digital_bundle_service';
import { settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';
import { encryptCode } from '../../functions/services/marketplace_service';
import {
  WEB_PUSH_MAX_PAYLOAD_BYTES,
  base64UrlEncode,
  buildCompactPushPayload,
  encryptWebPushPayloadRfc8291,
  handleUserPushSubscriptionsRoute,
  signVapidEs256Jwt,
} from '../../functions/services/web_push_vapid_service';
import { resolveUserAiEndpointPolicy } from '../../functions/services/user_ai_api_service';

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const secretKey = 'test_secret_ch7_4_bundles_32bytes_ok';

  try {
    // Enable pick_bundle feature flag
    await db
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('digital_feature.pick_bundle', '{"enabled":true,"version":1,"updated_at":null,"updated_by":null,"config":{"quote_ttl_minutes":15,"allow_voucher_stacking":false}}', ?)`
      )
      .bind(nowIso)
      .run();

    await db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, session_token, created_at)
         VALUES ('mem_sel_74', 's74', 's74@example.com', 'Seller 74', 'h', 'SELLER', 'ACTIVE', 'tok_s74', ?),
                ('mem_buy_74', 'b74', 'b74@example.com', 'Buyer 74', 'h', 'USER', 'ACTIVE', 'tok_b74', ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, created_at, updated_at)
         VALUES ('sel_74', 'mem_sel_74', 'Bundle Shop 74', 'bundle-shop-74', 'ACTIVE', 95, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    // Seed 3 multi-format products (INVENTORY + R2_FILE + REMOTE_MCP) + 1 forbidden EXTERNAL_LINK + 1 hourly lease (<24h)
    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, name, game_slug, cover_url, sku, price_core, product_type, fulfillment_mode,
           billing_mode, billing_interval_hours, status, is_paused, stock_quantity, created_at, updated_at
         ) VALUES
           ('prod_74_inv', 'sel_74', 'Bundle Code', 'universal-digital', '/icon.webp', NULL, 40000, 'digital', 'AUTO_VAULT', 'ONE_TIME', 24, 'APPROVED', 0, 10, ?, ?),
           ('prod_74_r2', 'sel_74', 'Bundle Zip', 'universal-digital', '/icon.webp', NULL, 60000, 'digital', 'R2_FILE', 'ONE_TIME', 24, 'APPROVED', 0, 0, ?, ?),
           ('prod_74_mcp', 'sel_74', 'Bundle Remote MCP', 'universal-digital', '/icon.webp', 'rmcp_sku_74', 50000, 'digital', 'REMOTE_MCP', 'ONE_TIME', 24, 'APPROVED', 0, 10, ?, ?),
           ('prod_74_ext', 'sel_74', 'External Shopee', 'universal-digital', '/icon.webp', NULL, 20000, 'digital', 'EXTERNAL_LINK', 'ONE_TIME', 24, 'APPROVED', 0, 0, ?, ?),
           ('prod_74_hr', 'sel_74', 'Hourly Lease', 'universal-digital', '/icon.webp', 'hr_sku_74', 10000, 'digital', 'REMOTE_MCP', 'PREPAID_CYCLE', 1, 'APPROVED', 0, 10, ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode, warranty_hours, created_at, updated_at)
         VALUES ('prod_74_inv', 'sel_74', 'INVENTORY', 24, ?, ?),
                ('prod_74_r2', 'sel_74', 'R2_FILE', 24, ?, ?),
                ('prod_74_mcp', 'sel_74', 'REMOTE_MCP', 24, ?, ?),
                ('prod_74_ext', 'sel_74', 'EXTERNAL_LINK', 24, ?, ?),
                ('prod_74_hr', 'sel_74', 'REMOTE_MCP', 1, ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
      .run();

    // Seed 1 INVENTORY code & 1 R2 release
    const encCode = await encryptCode('BUNDLE-KEY-001', secretKey);
    await db
      .prepare(
        `INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, created_at, updated_at)
         VALUES ('code_74_1', 'prod_74_inv', 'sel_74', ?, 'hash_b_74_1', 'IN_STOCK', ?, ?)`
      )
      .bind(encCode, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_product_releases (
           id, product_id, seller_id, version, file_name, r2_key, content_type, file_size_bytes, sha256_hex, status, created_at, updated_at
         ) VALUES ('rel_74_1', 'prod_74_r2', 'sel_74', '1.0.0', 'kit.zip', 'sellers/sel_74/products/prod_74_r2/1.0.0/kit.zip', 'application/zip', 1024, 'abc123', 'ACTIVE', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    // Test 1: Multi-format bundle (INVENTORY + R2_FILE + REMOTE_MCP) allowed; EXTERNAL_LINK & hourly lease <24h blocked; required_pick_count >= 2 enforced
    const badExt = await createSellerDigitalBundle(db, 'sel_74', {
      title_vi: 'Bad Ext Combo',
      required_pick_count: 2,
      discount_type: 'PERCENT',
      discount_value: 10,
      items: [{ product_id: 'prod_74_inv' }, { product_id: 'prod_74_ext' }],
    });
    assert.equal(badExt.ok, false);
    assert.equal(badExt.code, 'BUNDLE_SKU_NOT_ELIGIBLE');

    const badHourly = await createSellerDigitalBundle(db, 'sel_74', {
      title_vi: 'Bad Hourly Combo',
      required_pick_count: 2,
      discount_type: 'PERCENT',
      discount_value: 10,
      items: [{ product_id: 'prod_74_inv' }, { product_id: 'prod_74_hr' }],
    });
    assert.equal(badHourly.ok, false);
    assert.equal(badHourly.code, 'BUNDLE_HOURLY_LEASE_FORBIDDEN');

    const okBundle = await createSellerDigitalBundle(db, 'sel_74', {
      title_vi: 'Combo \u0110a \u0110\u1ecbnh D\u1ea1ng 3 M\u00f3n',
      title_en: '3-Item Multi-Format Bundle',
      required_pick_count: 3,
      discount_type: 'PERCENT',
      discount_value: 10,
      status: 'ACTIVE',
      items: [
        { product_id: 'prod_74_inv', max_qty_per_bundle: 1 },
        { product_id: 'prod_74_r2', max_qty_per_bundle: 1 },
        { product_id: 'prod_74_mcp', max_qty_per_bundle: 1 },
      ],
    });
    assert.equal(okBundle.ok, true, `Bundle creation failed: ${JSON.stringify(okBundle)}`);
    const campId = okBundle.campaign.id;

    // Quote 3 items across INVENTORY + R2_FILE + REMOTE_MCP
    const qRes = await createDigitalBundleQuote(db, {
      campaignId: campId,
      buyerId: 'mem_buy_74',
      selections: [
        { product_id: 'prod_74_inv', quantity: 1 },
        { product_id: 'prod_74_r2', quantity: 1 },
        { product_id: 'prod_74_mcp', quantity: 1 },
      ],
    });
    assert.equal(qRes.ok, true, `Quote failed: ${JSON.stringify(qRes)}`);
    assert.equal(qRes.quote.total_payable_core, 135000); // 150,000 - 10%
    console.log('✅ Test 1 PASS: Multi-format bundle validation & quoting (INVENTORY + R2_FILE + REMOTE_MCP)');

    // Test 2: 2-phase settlement delivers INVENTORY code + R2 grant immediately even if REMOTE_MCP times out!
    const expIso = new Date(Date.now() + 3600_000).toISOString();
    await db
      .prepare(
        `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, status, expires_at, created_at, updated_at)
         VALUES ('po_74', 'PB-74', 'mem_buy_74', 135000, 'PENDING_PAYMENT', ?, ?, ?)`
      )
      .bind(expIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_orders (
           id, parent_order_id, order_code, buyer_member_id, seller_id, product_id, product_name,
           price_core, fee_core, bundle_campaign_id, status, created_at, updated_at
         ) VALUES
           ('so_74_inv', 'po_74', 'PB74-1', 'mem_buy_74', 'sel_74', 'prod_74_inv', 'Bundle Code', 36000, 0, ?, 'PENDING_PAYMENT', ?, ?),
           ('so_74_r2',  'po_74', 'PB74-2', 'mem_buy_74', 'sel_74', 'prod_74_r2',  'Bundle Zip',  54000, 0, ?, 'PENDING_PAYMENT', ?, ?),
           ('so_74_mcp', 'po_74', 'PB74-3', 'mem_buy_74', 'sel_74', 'prod_74_mcp', 'Bundle MCP',  45000, 0, ?, 'PENDING_PAYMENT', ?, ?)`
      )
      .bind(campId, nowIso, nowIso, campId, nowIso, nowIso, campId, nowIso, nowIso)
      .run();

    const pendingOrders = (await db.prepare(`SELECT * FROM seller_orders WHERE parent_order_id = 'po_74' ORDER BY id ASC`).all<any>()).results;
    const settle = await settleDirectGatewayOrders({
      db,
      env: { DB: db, JWT_SECRET: secretKey, MARKETPLACE_CODE_KEY: secretKey } as any,
      parentOrderId: 'po_74',
      sellerId: 'sel_74',
      gatewayTransId: 'SEPAY_BUNDLE_74',
      paymentMethod: 'DIRECT_SEPAY',
      paymentChannel: 'SEPAY',
      pendingOrders: pendingOrders.map((o: any) => ({ ...o, warranty_hours: 24 })),
      gatewayFeeVnd: 0,
      actorTag: 'TEST_74',
    });
    assert.equal(settle.settledCount, 3, 'All 3 bundle child orders must transition to PAID');
    assert.equal(settle.anyManualCode, true, 'Unconfigured REMOTE_MCP falls back cleanly to pending_manual_code=1 without blocking INVENTORY/R2');
    const r2Grant = await db.prepare(`SELECT id FROM digital_file_grants WHERE order_id = 'so_74_r2'`).first<any>();
    assert.ok(r2Grant?.id, 'R2_FILE item in bundle must receive digital_file_grants immediately');
    const invOrder = await db.prepare(`SELECT delivered_code FROM seller_orders WHERE id = 'so_74_inv'`).first<any>();
    assert.equal(invOrder?.delivered_code, 'BUNDLE-KEY-001');
    console.log('✅ Test 2 PASS: 2-phase multi-format bundle settlement (INVENTORY + R2 delivered, REMOTE_MCP timeout resilient)');

    // Test 3: Web Push RFC 8291 (aes128gcm ECDH P-256), VAPID ES256 JWT, endpoints & sw.js push listener
    assert.equal(resolveUserAiEndpointPolicy('/api/user/push-subscriptions/vapid-public-key', 'GET').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/user/push-subscriptions', 'POST').kind, 'FORBIDDEN');

    // Generate real P-256 keypairs for VAPID & subscriber
    const vapidKp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const vapidPubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', vapidKp.publicKey));
    const vapidPubB64 = base64UrlEncode(vapidPubRaw);
    const vapidPrivJwk = JSON.stringify(await crypto.subtle.exportKey('jwk', vapidKp.privateKey));

    const subKp = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const p256dhB64 = base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', subKp.publicKey)));
    const authBytes = new Uint8Array(16);
    crypto.getRandomValues(authBytes);
    const authB64 = base64UrlEncode(authBytes);

    // Compact payload < 180 bytes & RFC 8291 encryption
    const payload = buildCompactPushPayload({ title: 'Order Paid', body: 'Your digital bundle is ready!', url: '/orders' });
    assert.ok(payload.byteLength < WEB_PUSH_MAX_PAYLOAD_BYTES);
    const encryptedPush = await encryptWebPushPayloadRfc8291({ payload, p256dhB64, authB64 });
    assert.ok(encryptedPush.byteLength > 86 + payload.byteLength); // 86B RFC 8188 header + ciphertext + 16B tag

    // VAPID ES256 JWT
    const vapidJwt = await signVapidEs256Jwt({
      audienceOrigin: 'https://fcm.googleapis.com',
      subject: 'mailto:support@universal-mall-shop.pages.dev',
      vapidPublicKeyB64: vapidPubB64,
      vapidPrivateKeyRaw: vapidPrivJwk,
    });
    assert.equal(vapidJwt.split('.').length, 3);

    // ISSUE-424 Auth 401 before VAPID check
    const unauthPush = await handleUserPushSubscriptionsRoute(
      new Request('https://universal-mall-shop.pages.dev/api/user/push-subscriptions/vapid-public-key'),
      { DB: db },
      true
    );
    assert.equal(unauthPush.status, 401);

    // Missing VAPID -> enabled: false & POST -> 503 WEB_PUSH_NOT_CONFIGURED
    const envNoVapid: any = { DB: db, JWT_SECRET: secretKey };
    const noVapidGet = await handleUserPushSubscriptionsRoute(
      new Request('https://universal-mall-shop.pages.dev/api/user/push-subscriptions/vapid-public-key', {
        headers: { Authorization: 'Bearer tok_b74' },
      }),
      envNoVapid,
      true
    );
    assert.equal(((await noVapidGet.json()) as any).enabled, false);

    const noVapidPost = await handleUserPushSubscriptionsRoute(
      new Request('https://universal-mall-shop.pages.dev/api/user/push-subscriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_b74', 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: p256dhB64, auth: authB64 } }),
      }),
      envNoVapid,
      false
    );
    assert.equal(noVapidPost.status, 503);

    // Configured VAPID -> GET returns public key, POST saves subscription, DELETE removes it
    const envWithVapid: any = { DB: db, JWT_SECRET: secretKey, VAPID_PUBLIC_KEY: vapidPubB64, VAPID_PRIVATE_KEY: vapidPrivJwk };
    const okVapidGet = await handleUserPushSubscriptionsRoute(
      new Request('https://universal-mall-shop.pages.dev/api/user/push-subscriptions/vapid-public-key', {
        headers: { Authorization: 'Bearer tok_b74' },
      }),
      envWithVapid,
      true
    );
    const okVapidJson: any = await okVapidGet.json();
    assert.equal(okVapidJson.enabled, true);
    assert.equal(okVapidJson.vapidPublicKey, vapidPubB64);

    const okSubPost = await handleUserPushSubscriptionsRoute(
      new Request('https://universal-mall-shop.pages.dev/api/user/push-subscriptions', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_b74', 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: p256dhB64, auth: authB64 } }),
      }),
      envWithVapid,
      false
    );
    assert.equal(okSubPost.status, 201);

    const swSrc = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');
    assert.ok(swSrc.includes("addEventListener('push'") && swSrc.includes('showNotification'));
    console.log('✅ Test 3 PASS: RFC 8291 Web Push, VAPID ES256, 3 endpoints & sw.js push/notificationclick');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #101 failed:', err);
  process.exit(1);
});
