/**
 * Suite #102 — Phase 7B Wave 7.5 (Template 10E): Seller Pro SaaS B2B
 * - Security gates (ISSUE-424 Auth before feature gate, blocks wcg_ai_usr_* & wcg_sk_* on mutations, Fail-Closed Rule 10 webhook secret)
 * - B2B SePay webhook (`POST /api/webhooks/sepay/platform-saas` before `/api/webhooks/sepay/seller/:sellerId`)
 * - PRO voucher (`discount_pct = 100`, `finalCore === 0`, `target_seller_id`) works on BOTH `purchaseFixedSponsoredSlot` AND `POST /api/sponsored/purchase` while `Platform Wallet OFF`
 * - Cross-seller voucher theft blocked (`403 VOUCHER_NOT_OWNED` in `previewAdVoucher` + CAS `L1988`)
 * - Atomic R2 storage quota CAS race condition across BOTH release uploads (Wave 5.1) AND trial preview uploads (Wave 7.1)
 * - 72-hour grace downgrade lowers `r2_quota_bytes` to 200 MiB while preserving 100% of existing paid `digital_file_grants` downloads
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  FREE_R2_QUOTA_BYTES,
  PRO_R2_QUOTA_BYTES,
  downgradeExpiredProSellers,
  handlePlatformSaasSepayWebhookRoute,
  handleSellerSaasRoute,
} from '../../functions/services/seller_saas_service';
import { handleSellerGatewaysRoutes } from '../../functions/routes/seller_gateways_routes';
import {
  handleSellerProductReleasesRoute,
  handleSignedDownloadRoute,
} from '../../functions/services/r2_digital_delivery_service';
import { handleSellerTrialPreviewUploadRoute } from '../../functions/services/product_trial_service';
import {
  previewAdVoucher,
  purchaseFixedSponsoredSlot,
} from '../../functions/services/sponsored_slots_service';
import { handleSponsoredRequest } from '../../functions/api/sponsored/_router';
import { resolveUserAiEndpointPolicy } from '../../functions/services/user_ai_api_service';

function createMockR2Bucket() {
  const store = new Map<string, { bytes: Uint8Array; httpMetadata?: any; customMetadata?: any }>();
  return {
    store,
    async put(key: string, value: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer | string, opts?: any) {
      let bytes: Uint8Array;
      if (value instanceof ReadableStream) {
        const chunks: Uint8Array[] = [];
        const reader = value.getReader();
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (chunk) chunks.push(chunk);
        }
        const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        bytes = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          bytes.set(c, offset);
          offset += c.byteLength;
        }
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof Uint8Array) {
        bytes = value;
      } else {
        bytes = new Uint8Array(value);
      }
      store.set(key, { bytes, httpMetadata: opts?.httpMetadata, customMetadata: opts?.customMetadata });
      return { key, size: bytes.byteLength };
    },
    async get(key: string) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        key,
        size: entry.bytes.byteLength,
        httpMetadata: entry.httpMetadata,
        customMetadata: entry.customMetadata,
        body: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(entry.bytes);
            controller.close();
          },
        }),
      };
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

function makeStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

async function sha256Hex(input: string): Promise<string> {
  return crypto.createHash('sha256').update(input).digest('hex');
}

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const jwtSecret = 'test_jwt_secret_ch7_5_seller_saas_32chars';
  const codeKey = 'test_marketplace_code_key_ch7_5_32chars';
  const saasWebhookSecret = 'test_saas_operator_sepay_secret_32chars';
  const bucket = createMockR2Bucket();

  try {
    // Seed Platform Wallet OFF explicitly
    await db
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', ?, ?)`
      )
      .bind(JSON.stringify({ platform_wallet_enabled: false }), nowIso)
      .run();

    // Seed sponsored zone (FLASH_SALE_TOP, 50,000 Core/day)
    await db
      .prepare(
        `INSERT OR REPLACE INTO sponsored_zones_config (
           zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
           base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json, updated_at
         ) VALUES ('FLASH_SALE_TOP', 'N\u1ed5i B\u1eadt', 'Spotlight', 1, 'HYBRID_BOTH', 6, 2, 50000, 40000, 5000, '{"1":0,"3":5,"7":12,"30":25}', ?)`
      )
      .bind(nowIso)
      .run();

    // Seed Seller A (mem_saas_a), Seller B (mem_saas_b), Buyer (mem_saas_buyer)
    const tokenA = 'tok_saas_seller_a';
    const tokenB = 'tok_saas_seller_b';
    const tokenBuyer = 'tok_saas_buyer_1';
    for (const [id, email, name, tok] of [
      ['mem_saas_a', 'saasa@example.com', 'Seller A', tokenA],
      ['mem_saas_b', 'saasb@example.com', 'Seller B', tokenB],
      ['mem_saas_buyer', 'saasbuyer@example.com', 'Buyer 75', tokenBuyer],
    ]) {
      await db
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, balance, session_token, created_at)
           VALUES (?, ?, ?, 'hash', 'USER', 'ACTIVE', 0, ?, ?)`
        )
        .bind(id, email, name, tok, nowIso)
        .run();
    }

    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, saas_plan_tier, r2_quota_bytes, r2_used_bytes, created_at, updated_at)
         VALUES ('sel_saas_a', 'mem_saas_a', 'Pro Studio A', 'pro-studio-a', 'ACTIVE', 95, 'FREE', ?, 0, ?, ?),
                ('sel_saas_b', 'mem_saas_b', 'Shop B', 'shop-b', 'ACTIVE', 95, 'FREE', ?, 0, ?, ?)`
      )
      .bind(FREE_R2_QUOTA_BYTES, nowIso, nowIso, FREE_R2_QUOTA_BYTES, nowIso, nowIso)
      .run();

    // Seed Store API key (wcg_sk_*) for Seller A to verify interactive session enforcement
    const rawStoreKey = 'wcg_sk_75000000000000000000000000000075';
    const storeKeyHash = await sha256Hex(rawStoreKey);
    await db
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('sak_75_a', 'sel_saas_a', 'Key A', ?, 'wcg_sk_7500', 'FULL', 1, ?)`
      )
      .bind(storeKeyHash, nowIso)
      .run();

    // Seed approved products for Seller A and Seller B
    await db
      .prepare(
        `INSERT INTO seller_products (id, seller_id, game_slug, cover_url, delivery_type, name, description, price_core, stock_quantity, status, is_paused, product_type, fulfillment_mode, created_at, updated_at)
         VALUES ('prod_saas_a1', 'sel_saas_a', 'digital-assets', '/icon.webp', 'AUTO', 'Digital Asset A1', 'High quality template pack', 25000, 10, 'APPROVED', 0, 'digital', 'R2_FILE', ?, ?),
                ('prod_saas_a2', 'sel_saas_a', 'digital-assets', '/icon.webp', 'AUTO', 'Digital Asset A2', 'Another digital kit', 25000, 10, 'APPROVED', 0, 'digital', 'R2_FILE', ?, ?),
                ('prod_saas_b1', 'sel_saas_b', 'digital-assets', '/icon.webp', 'AUTO', 'Digital Asset B1', 'Shop B template', 25000, 10, 'APPROVED', 0, 'digital', 'R2_FILE', ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
      .run();

    const envDisabled: any = {
      DB: db,
      JWT_SECRET: jwtSecret,
      MARKETPLACE_CODE_KEY: codeKey,
      DIGITAL_ASSETS_BUCKET: bucket,
    };
    const envEnabled: any = {
      ...envDisabled,
      SAAS_BILLING_ENABLED: 'true',
      SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET: saasWebhookSecret,
    };

    // ── Test 1: Security Gates (ISSUE-424, wcg_ai_usr_*, wcg_sk_*, Rule 10 Webhook Fail-Closed) ──
    const policyCheck = resolveUserAiEndpointPolicy('/api/seller/saas/upgrade', 'POST');
    assert.equal(policyCheck.kind, 'FORBIDDEN', 'wcg_ai_usr_* must be FORBIDDEN on /api/seller/saas/*');

    const unauthStatus = await handleSellerSaasRoute(
      { request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/status'), env: envDisabled },
      'status'
    );
    assert.equal(unauthStatus.status, 401, 'ISSUE-424: unauthenticated /api/seller/saas/status must return 401');

    const unauthUpgrade = await handleSellerSaasRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/upgrade', { method: 'POST' }),
        env: envDisabled,
      },
      'upgrade'
    );
    assert.equal(unauthUpgrade.status, 401, 'ISSUE-424: unauthenticated /api/seller/saas/upgrade must return 401 BEFORE 503');

    const userAiBlocked = await handleSellerSaasRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/status', {
          headers: { 'X-User-AI-Key': 'wcg_ai_usr_00000000000000000000000000000000' },
        }),
        env: envEnabled,
      },
      'status'
    );
    assert.equal(userAiBlocked.status, 403, 'User AI key must be rejected with 403');

    const skUpgradeBlocked = await handleSellerSaasRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/upgrade', {
          method: 'POST',
          headers: { 'X-Store-Key': rawStoreKey },
        }),
        env: envEnabled,
      },
      'upgrade'
    );
    assert.equal(skUpgradeBlocked.status, 403, 'wcg_sk_* must be blocked on POST /api/seller/saas/upgrade');
    assert.equal(((await skUpgradeBlocked.json()) as any).code, 'INTERACTIVE_SESSION_REQUIRED');

    const skStatusAllowed = await handleSellerSaasRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/status', {
          headers: { 'X-Store-Key': rawStoreKey },
        }),
        env: envDisabled,
      },
      'status'
    );
    assert.equal(skStatusAllowed.status, 200, 'wcg_sk_* read-only GET /api/seller/saas/status should succeed');

    const disabledUpgrade = await handleSellerSaasRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/upgrade', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
        env: envDisabled,
      },
      'upgrade'
    );
    assert.equal(disabledUpgrade.status, 503, 'Authenticated upgrade with SAAS_BILLING_ENABLED off returns 503');
    assert.equal(((await disabledUpgrade.json()) as any).code, 'SAAS_BILLING_DISABLED');

    const whNoSecret = await handlePlatformSaasSepayWebhookRoute(
      new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/platform-saas', { method: 'POST' }),
      envDisabled
    );
    assert.equal(whNoSecret.status, 503, 'Rule 10 Fail-Closed: missing SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET -> 503');

    const whBadSecret = await handlePlatformSaasSepayWebhookRoute(
      new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/platform-saas', {
        method: 'POST',
        headers: { Authorization: 'Apikey wrong_secret_value_123456' },
      }),
      envEnabled
    );
    assert.equal(whBadSecret.status, 401, 'Wrong webhook secret -> 401');

    // ── Test 2: B2B Upgrade Webhook + PRO Voucher (discount_pct=100, finalCore=0) with Platform Wallet OFF + Cross-Seller Block ──
    const createInvRes = await handleSellerSaasRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/saas/upgrade', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenA}` },
        }),
        env: envEnabled,
      },
      'upgrade'
    );
    assert.equal(createInvRes.status, 201, 'Seller A should create SaaS PRO invoice');
    const invJson = (await createInvRes.json()) as any;
    const invoiceCode = String(invJson.invoice.invoice_code);
    assert.ok(invoiceCode.startsWith('SAASPRO'), 'Invoice code must have SAASPRO prefix');

    // Route through handleSellerGatewaysRoutes to prove it intercepts BEFORE /api/webhooks/sepay/seller/:sellerId
    const webhookReq = new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/platform-saas', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Apikey ${saasWebhookSecret}`,
      },
      body: JSON.stringify({
        id: 99887766,
        transferType: 'in',
        transferAmount: 199000,
        content: `CHUYEN KHOAN ${invoiceCode} PRO`,
      }),
    });
    const whRes = await handleSellerGatewaysRoutes({
      context: { request: webhookReq, env: envEnabled, params: {} } as any,
      pathname: '/api/webhooks/sepay/platform-saas',
      method: 'POST',
    });
    assert.ok(whRes, 'handleSellerGatewaysRoutes must handle /api/webhooks/sepay/platform-saas');
    assert.equal(whRes!.status, 200, 'Valid B2B SePay webhook must settle invoice');
    const whJson = (await whRes!.json()) as any;
    assert.equal(whJson.plan_tier, 'PRO');
    assert.equal(whJson.r2_quota_bytes, PRO_R2_QUOTA_BYTES);
    const proVoucherCode = String(whJson.issued_voucher_code || '');
    assert.ok(proVoucherCode.startsWith('PROAD-'), 'Issued PRO ad voucher must start with PROAD-');

    // Idempotent replay does NOT mint a second voucher
    const whReplayRes = await handlePlatformSaasSepayWebhookRoute(
      new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay/platform-saas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${saasWebhookSecret}` },
        body: JSON.stringify({ id: 99887766, transferType: 'in', transferAmount: 199000, content: invoiceCode }),
      }),
      envEnabled
    );
    assert.equal(whReplayRes.status, 200);
    assert.equal(((await whReplayRes.json()) as any).already_paid, true);

    const voucherCountRow = await db
      .prepare('SELECT COUNT(*) AS cnt FROM sponsored_ad_vouchers WHERE target_seller_id = ?')
      .bind('sel_saas_a')
      .first<{ cnt: number }>();
    assert.equal(Number(voucherCountRow?.cnt || 0), 1, 'Webhook replay must not mint duplicate vouchers');

    // Cross-seller voucher theft block in previewAdVoucher AND HTTP endpoints
    const theftPreview = await previewAdVoucher(db, proVoucherCode, 50000, 'INTERNAL_SHOP', 'sel_saas_b');
    assert.equal(theftPreview.ok, false);
    assert.equal(theftPreview.code, 'VOUCHER_NOT_OWNED', 'Seller B must be blocked with VOUCHER_NOT_OWNED in previewAdVoucher');

    const theftHttpPreview = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/vouchers/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
          body: JSON.stringify({ code: proVoucherCode, subtotal_core: 50000, advertiser_type: 'INTERNAL_SHOP' }),
        }),
        env: envEnabled,
      },
      ['vouchers', 'preview']
    );
    assert.equal(theftHttpPreview.status, 403, 'HTTP vouchers/preview must return 403 VOUCHER_NOT_OWNED for Seller B');
    assert.equal(((await theftHttpPreview.json()) as any).code, 'VOUCHER_NOT_OWNED');

    const theftPurchase = await purchaseFixedSponsoredSlot({
      db,
      env: envEnabled,
      memberId: 'mem_saas_b',
      memberEmail: 'saasb@example.com',
      advertiserType: 'INTERNAL_SHOP',
      zoneId: 'FLASH_SALE_TOP',
      productId: 'prod_saas_b1',
      durationDays: 1,
      walletSource: 'MEMBER_CORE',
      voucherCode: proVoucherCode,
    });
    assert.equal(theftPurchase.ok, false);
    assert.equal(theftPurchase.code, 'VOUCHER_NOT_OWNED');

    // Verify Seller A WITHOUT voucher is STILL blocked when Platform Wallet OFF
    const noVoucherBlocked = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/purchase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({
            advertiser_type: 'INTERNAL_SHOP',
            zone_id: 'FLASH_SALE_TOP',
            product_id: 'prod_saas_a1',
            duration_days: 1,
            wallet_source: 'MEMBER_CORE',
          }),
        }),
        env: envEnabled,
      },
      ['purchase']
    );
    assert.equal(noVoucherBlocked.status, 503, 'Paid sponsored purchase without 100% PRO voucher must stay blocked when Platform Wallet OFF');
    assert.equal(((await noVoucherBlocked.json()) as any).code, 'PLATFORM_WALLET_DISABLED');

    // Seller A purchases 1-day fixed sponsored slot via HTTP with PRO voucher (finalCore === 0) while Platform Wallet OFF & 0 Core balance!
    const proPurchaseRes = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/purchase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
          body: JSON.stringify({
            advertiser_type: 'INTERNAL_SHOP',
            zone_id: 'FLASH_SALE_TOP',
            product_id: 'prod_saas_a1',
            duration_days: 1,
            wallet_source: 'MEMBER_CORE',
            voucher_code: proVoucherCode,
          }),
        }),
        env: envEnabled,
      },
      ['purchase']
    );
    assert.equal(proPurchaseRes.status, 200, 'PRO 100% voucher fixed slot purchase must succeed with Platform Wallet OFF');
    const proPurchaseJson = (await proPurchaseRes.json()) as any;
    assert.equal(proPurchaseJson.success, true);
    assert.equal(Number(proPurchaseJson.campaign?.total_paid_core ?? -1), 0, 'finalCore must be 0');
    assert.equal(proPurchaseJson.campaign?.voucher_code, proVoucherCode);

    // Second attempt using same single-use PRO voucher must fail with VOUCHER_EXHAUSTED
    const reuseRes = await previewAdVoucher(db, proVoucherCode, 50000, 'INTERNAL_SHOP', 'sel_saas_a');
    assert.equal(reuseRes.ok, false);
    assert.equal(reuseRes.code, 'VOUCHER_EXHAUSTED');

    // ── Test 3: Concurrent R2 Quota CAS Race Condition (Wave 5.1 release + Wave 7.1 trial preview) ──
    await db
      .prepare('UPDATE sellers SET r2_quota_bytes = 1000, r2_used_bytes = 0 WHERE id = ?')
      .bind('sel_saas_a')
      .run();

    const payload700 = new Uint8Array(700).fill(65);
    const [resRel, resPrev] = await Promise.all([
      handleSellerProductReleasesRoute(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_saas_a1/releases', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${tokenA}`,
              'Content-Type': 'application/zip',
              'X-Release-Version': '1.0.0',
              'X-File-Name': 'bundle-a1.zip',
            },
            body: makeStream(payload700),
            duplex: 'half',
          } as RequestInit),
          env: envEnabled,
        },
        'prod_saas_a1'
      ),
      handleSellerTrialPreviewUploadRoute(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_saas_a2/trial-preview', {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${tokenA}`,
              'Content-Type': 'application/pdf',
              'X-File-Name': 'preview-a2.pdf',
            },
            body: makeStream(payload700),
            duplex: 'half',
          } as RequestInit),
          env: envEnabled,
        },
        'prod_saas_a2'
      ),
    ]);

    const statuses = [resRel.status, resPrev.status].sort((a, b) => a - b);
    assert.ok(
      (statuses[0] === 200 || statuses[0] === 201) && statuses[1] === 413,
      `Exactly one 700-byte upload must succeed and one must fail 413 R2_QUOTA_EXCEEDED under 1000-byte cap, got ${JSON.stringify(statuses)}`
    );
    const usedRowAfterRace = await db
      .prepare('SELECT r2_used_bytes FROM sellers WHERE id = ?')
      .bind('sel_saas_a')
      .first<{ r2_used_bytes: number }>();
    assert.equal(Number(usedRowAfterRace?.r2_used_bytes || 0), 700, 'r2_used_bytes must stay strictly at 700 (no race overshoot)');
    assert.equal(bucket.store.size, 1, 'Losing upload R2 object must be cleaned up (no orphan blob)');

    // If the release won, deleting that draft release (0 active grants) must restore r2_used_bytes to 0
    if (resRel.status === 201) {
      const relJson = (await resRel.json()) as any;
      const delRes = await handleSellerProductReleasesRoute(
        {
          request: new Request(
            `https://universal-mall-shop.pages.dev/api/seller/products/prod_saas_a1/releases/${relJson.release.id}`,
            { method: 'DELETE', headers: { Authorization: `Bearer ${tokenA}` } }
          ),
          env: envEnabled,
        },
        'prod_saas_a1',
        relJson.release.id
      );
      assert.equal(delRes.status, 200);
      const afterDel = await db
        .prepare('SELECT r2_used_bytes FROM sellers WHERE id = ?')
        .bind('sel_saas_a')
        .first<{ r2_used_bytes: number }>();
      assert.equal(Number(afterDel?.r2_used_bytes || 0), 0, 'Deleting draft release must release r2_used_bytes');
    }

    // ── Test 4: 72-Hour Grace Downgrade Preserves Existing Paid `digital_file_grants` Downloads ──
    await db
      .prepare(`UPDATE sellers SET saas_plan_tier = 'PRO', r2_quota_bytes = ?, r2_used_bytes = 0 WHERE id = ?`)
      .bind(PRO_R2_QUOTA_BYTES, 'sel_saas_a')
      .run();

    const paidFileBytes = new TextEncoder().encode('PAID_RELEASE_PAYLOAD_PRESERVED_AFTER_PRO_DOWNGRADE_v2');
    const paidUploadRes = await handleSellerProductReleasesRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_saas_a1/releases', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenA}`,
            'Content-Type': 'application/octet-stream',
            'X-Release-Version': '2.0.0',
            'X-File-Name': 'pro-asset-v2.zip',
          },
          body: makeStream(paidFileBytes),
          duplex: 'half',
        } as RequestInit),
        env: envEnabled,
      },
      'prod_saas_a1'
    );
    assert.equal(paidUploadRes.status, 201);
    const paidRelId = ((await paidUploadRes.json()) as any).release.id;

    // Seed backing PAID seller_orders row and issue paid digital_file_grants for Buyer
    await db
      .prepare(
        `INSERT INTO seller_orders (
           id, order_code, buyer_member_id, seller_id, product_id, product_name, game_slug,
           price_core, status, payment_method, payment_channel, product_type, created_at, updated_at
         ) VALUES ('ord_saas_75', 'ORD-SAAS-75', 'mem_saas_buyer', 'sel_saas_a', 'prod_saas_a1', 'Pro Asset v2', 'universal-digital', 50000, 'PAID', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO digital_file_grants (
           id, order_id, product_id, seller_id, buyer_member_id, release_id,
           updates_policy, download_count, max_downloads, status, created_at, updated_at
         ) VALUES ('dfg_saas_75', 'ord_saas_75', 'prod_saas_a1', 'sel_saas_a', 'mem_saas_buyer', ?, 'LIFETIME_UPDATES', 0, 5, 'ACTIVE', ?, ?)`
      )
      .bind(paidRelId, nowIso, nowIso)
      .run();

    // Simulate Seller A used 250 MiB while PRO, and expired 73 hours ago (> 72h grace)
    const overFreeUsed = 250 * 1024 * 1024;
    const expired73hAgo = new Date(Date.now() - 73 * 3600 * 1000).toISOString();
    await db
      .prepare('UPDATE sellers SET r2_used_bytes = ?, saas_plan_expires_at = ? WHERE id = ?')
      .bind(overFreeUsed, expired73hAgo, 'sel_saas_a')
      .run();

    const dg = await downgradeExpiredProSellers(db);
    assert.equal(dg.downgradedCount, 1, 'Expired PRO seller (> 72h grace) must be downgraded');

    const selAfterDg = await db
      .prepare('SELECT saas_plan_tier, r2_quota_bytes, r2_used_bytes FROM sellers WHERE id = ?')
      .bind('sel_saas_a')
      .first<{ saas_plan_tier: string; r2_quota_bytes: number; r2_used_bytes: number }>();
    assert.equal(selAfterDg?.saas_plan_tier, 'FREE');
    assert.equal(Number(selAfterDg?.r2_quota_bytes), FREE_R2_QUOTA_BYTES);
    assert.equal(Number(selAfterDg?.r2_used_bytes), overFreeUsed);

    // New upload by downgraded seller is blocked (250 MiB > 200 MiB FREE cap)
    const blockedUpload = await handleSellerProductReleasesRoute(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_saas_a1/releases', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenA}`,
            'Content-Type': 'application/zip',
            'X-Release-Version': '2.1.0',
            'X-File-Name': 'new-over-cap.zip',
          },
          body: makeStream(new Uint8Array(128).fill(90)),
          duplex: 'half',
        } as RequestInit),
        env: envEnabled,
      },
      'prod_saas_a1'
    );
    assert.equal(blockedUpload.status, 413, 'Downgraded seller over 200 MiB cap must be blocked from new uploads');

    // Existing PAID buyer STILL signs and downloads the file cleanly!
    const signRes = await handleSignedDownloadRoute(
      new Request('https://universal-mall-shop.pages.dev/api/downloads/dfg_saas_75/sign', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenBuyer}` },
      }),
      envEnabled,
      'dfg_saas_75',
      true
    );
    assert.equal(signRes.status, 200, 'Paid buyer must still obtain signed download URL after seller PRO downgrade');
    const signedUrl = ((await signRes.json()) as any).download_url as string;

    const dlRes = await handleSignedDownloadRoute(
      new Request(`https://universal-mall-shop.pages.dev${signedUrl}`),
      envEnabled,
      'dfg_saas_75',
      false
    );
    assert.equal(dlRes.status, 200, 'Paid buyer must still download file cleanly after seller PRO downgrade');
    const downloadedText = await dlRes.text();
    assert.equal(downloadedText, 'PAID_RELEASE_PAYLOAD_PRESERVED_AFTER_PRO_DOWNGRADE_v2');

    console.log('✅ Suite #102 (Wave 7.5 Seller Pro SaaS B2B): 4/4 tests PASSED');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #102 FAILED:', err);
  process.exit(1);
});
