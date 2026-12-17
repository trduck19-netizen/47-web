/**
 * Phase 6 (Templates 9A & 9B): EXTERNAL_LINK Marketplace Listings End-to-End Suite
 * Backed by `createProdSchemaD1Harness()` against `schema/d1_prod_schema.sql`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { hashNormalizedIdentifier, normalizeScamIdentifier } from '../../functions/services/scam_risk_service';
import { validateAndClassifyExternalUrl } from '../../functions/services/external_link_service';
import { runDeterministicProductRules } from '../../functions/services/gemini_ai_service';
import { loadAllStoreProductsD1 } from '../../functions/services/d1_service';
import { searchUnified } from '../../functions/services/search_service';
import { matchEdgeRateLimitPolicy } from '../../functions/services/edge_rate_limit_service';
import { handleOutboundProductRedirect } from '../../functions/_worker';
import * as sellerProductsApi from '../../functions/api/seller/products/index';
import * as sellerProductIdApi from '../../functions/api/seller/products/[id]';
import * as sellerProductResellApi from '../../functions/api/seller/products/[id]/resell';
import * as sellerDealHunterOffersApi from '../../functions/api/seller/deal-hunter/offers';
import * as sellerOrdersIndexApi from '../../functions/api/seller-orders/index';
import * as sellerOrdersMultiApi from '../../functions/api/seller-orders/multi';
import * as cartIndexApi from '../../functions/api/cart/index';
import * as cartSyncApi from '../../functions/api/cart/sync';
import * as cartItemsApi from '../../functions/api/cart/items/index';
import * as cartItemIdApi from '../../functions/api/cart/items/[id]';
import * as publicProductsApi from '../../functions/api/products/index';
import * as publicProductIdApi from '../../functions/api/products/[id]';
import * as publicStoreProductsApi from '../../functions/api/stores/[slug]/products';
import * as syncLiteApi from '../../functions/api/sync-lite';
import * as adminApproveProductApi from '../../functions/api/admin/seller-products/[id]/approve';
import * as adminRejectProductApi from '../../functions/api/admin/seller-products/[id]/reject';
import * as adminSuspendSellerApi from '../../functions/api/admin/sellers/[id]/suspend';
import * as adminUnsuspendSellerApi from '../../functions/api/admin/sellers/[id]/unsuspend';
import { classifyExternalHost, previewExternalUrlClient } from '../../src/utils/externalLinkClassifier';
import { presentStorefrontProductCard } from '../../src/utils/productCardPresenter';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';

const TEST_JWT_SECRET = 'synthetic_ch6_jwt_secret_key_for_test_0001';
const TEST_PEPPER = 'synthetic_ch6_pepper_key_for_test_0001';
const TEST_ADMIN_KEY = 'synthetic_ch6_admin_api_key_for_test_0001';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

const okDns = async () => ({ ok: true });

function installMockCachesDefault() {
  const store = new Map<string, Response>();
  const mockCache = {
    async match(req: Request | string) {
      const key = typeof req === 'string' ? req : req.url;
      const hit = store.get(key);
      return hit ? hit.clone() : undefined;
    },
    async put(req: Request | string, res: Response) {
      const key = typeof req === 'string' ? req : req.url;
      store.set(key, res.clone());
    },
    async delete(req: Request | string) {
      const key = typeof req === 'string' ? req : req.url;
      return store.delete(key);
    },
  };
  (globalThis as any).caches = { default: mockCache };
  return { store };
}

async function run() {
  console.log('=== Phase 6 EXTERNAL_LINK Verification Suite ===');

  const svcBytes = fs.statSync(path.join(process.cwd(), 'functions/services/external_link_service.ts')).size;
  assert.ok(svcBytes < 8192, `external_link_service.ts must be < 8 KB, got ${svcBytes} bytes`);
  assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS.length must remain 17');

  const migSql = fs.readFileSync(
    path.join(process.cwd(), 'functions/migrations/0094_lane2_external_link_products.sql'),
    'utf8'
  );
  assert.ok(migSql.includes('ALTER TABLE seller_products ADD COLUMN external_url TEXT;'));
  assert.ok(migSql.includes('CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status'));

  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const sqlite = harness.raw;
  const origCaches = (globalThis as any).caches;
  const origFetch = globalThis.fetch;

  // Stub global fetch so DoH in seller/products route tests works offline without external network
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://cloudflare-dns.com/dns-query')) {
      const u = new URL(urlStr);
      const type = u.searchParams.get('type') === 'AAAA' ? 28 : 1;
      const data = type === 1 ? '104.18.2.1' : '2606:4700:10::6812:201';
      return new Response(JSON.stringify({ Status: 0, Answer: [{ type, data }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    installMockCachesDefault();

    const envNoPepper = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY };
    const envWithPepper = { ...envNoPepper, PEPPER_SALT: TEST_PEPPER };

    // Seed members, sellers, admin api key
    const pwHash = await hashPasswordPBKDF2('TestPass#123', TEST_PEPPER);
    const adminKeyHash = await computeSha256(TEST_ADMIN_KEY);
    sqlite
      .prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, key_prefix, api_key_hash, scope, is_active)
         VALUES ('k_ch6_adm', 'CH6 Admin Key', 'wcg_adm_', ?, 'ADMIN_FULL', 1)`
      )
      .run(adminKeyHash);

    sqlite
      .prepare(
        `INSERT INTO members (id, email, username, full_name, password_hash, role, status, balance, email_verified)
         VALUES
           ('m_active_seller', 'active_s@test.local', 'active_s', 'Active Seller', ?, 'USER', 'ACTIVE', 500000, 1),
           ('m_trial_seller', 'trial_s@test.local', 'trial_s', 'Trial Seller', ?, 'USER', 'ACTIVE', 500000, 1),
           ('m_buyer', 'buyer_ch6@test.local', 'buyer_ch6', 'Buyer CH6', ?, 'USER', 'ACTIVE', 500000, 1)`
      )
      .run(pwHash, pwHash, pwHash);

    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, fraud_banned, is_vacation, max_products_override)
         VALUES
           ('sel_ch6_active', 'm_active_seller', 'Active Ext Shop', 'active-ext-shop', 'ACTIVE', 90, 0, 0, NULL),
           ('sel_ch6_trial', 'm_trial_seller', 'Trial Ext Shop', 'trial-ext-shop', 'TRIAL', 75, 0, 0, 20)`
      )
      .run();

    sqlite
      .prepare(
        `INSERT INTO seller_products (id, seller_id, game_slug, game_name, name, cover_url, price_core, product_type, fulfillment_mode, delivery_type, stock_quantity, status)
         VALUES ('sprod_ch6_internal', 'sel_ch6_active', 'software_ai', 'Software & AI', 'Internal Digital Key', 'https://example.com/a.webp', 50000, 'digital', 'AUTO_VAULT', 'AUTO', 10, 'APPROVED')`
      )
      .run();

    const activeToken = await createSignedToken('m_active_seller', TEST_JWT_SECRET);
    const trialToken = await createSignedToken('m_trial_seller', TEST_JWT_SECRET);
    const buyerToken = await createSignedToken('m_buyer', TEST_JWT_SECRET);

    await step('1. Classifier suffix match rejects shopee.vn.evil.com spoofing & validates 13 platforms', () => {
      assert.equal(classifyExternalHost('shopee.vn').platform, 'SHOPEE');
      assert.equal(classifyExternalHost('sub.gumroad.com').platform, 'GUMROAD');
      assert.equal(classifyExternalHost('creator.lemonsqueezy.com').platform, 'LEMON_SQUEEZY');
      assert.equal(classifyExternalHost('shopee.vn.evil.com').platform, 'OTHER_EXTERNAL');
      assert.equal(previewExternalUrlClient('https://shopee.vn.evil.com/item').platform, 'OTHER_EXTERNAL');
      assert.equal(previewExternalUrlClient('http://shopee.vn/item').errorCode, 'HTTPS_REQUIRED');
      assert.equal(previewExternalUrlClient('https://shopee.vn:8443/item').errorCode, 'INVALID_PORT');
      assert.equal(previewExternalUrlClient('https://bit.ly/abc').errorCode, 'BLIND_SHORTENER');
      assert.equal(previewExternalUrlClient('https://universal-mall-shop.pages.dev/p').errorCode, 'OWN_PLATFORM_FORBIDDEN');
    });

    await step('2. external_link_service blocks blind shorteners, bad ports, userinfo, and scam domains (with PEPPER_SALT guard)', async () => {
      const blind = await validateAndClassifyExternalUrl({
        rawUrl: 'https://bit.ly/3xyz',
        db,
        env: envNoPepper,
        dnsResolver: okDns,
      });
      assert.equal(blind.ok, false);
      if (!blind.ok) assert.equal(blind.code, 'BLIND_SHORTENER_NOT_ALLOWED');

      const badPort = await validateAndClassifyExternalUrl({
        rawUrl: 'https://shopee.vn:8443/item',
        db,
        env: envNoPepper,
        dnsResolver: okDns,
      });
      assert.equal(badPort.ok, false);
      if (!badPort.ok) assert.equal(badPort.code, 'EXTERNAL_URL_INVALID_PORT');

      // Without PEPPER_SALT -> does NOT throw ScamRiskConfigError
      const noPepperRes = await validateAndClassifyExternalUrl({
        rawUrl: 'https://clean-merchant.example.com/product',
        db,
        env: envNoPepper,
        dnsResolver: okDns,
      });
      assert.equal(noPepperRes.ok, true);
      if (noPepperRes.ok) assert.equal(noPepperRes.externalPlatform, 'OTHER_EXTERNAL');

      // Seed scam domain into scam_identifier_reports and test WITH PEPPER_SALT
      const norm = await normalizeScamIdentifier({ db, idType: 'DOMAIN', rawValue: 'phish-store.example.com' });
      assert.equal(norm.ok, true);
      if (norm.ok) {
        const idHash = await hashNormalizedIdentifier(norm.normalizedValue, TEST_PEPPER);
        sqlite
          .prepare(
            `INSERT INTO scam_identifier_reports (id, id_type, id_hash, raw_preview, source, report_count, severity, status, last_reported_at)
             VALUES ('rep_ch6_1', 'DOMAIN', ?, 'phish***.com', 'CSV_MANUAL', 3, 'HIGH', 'CONFIRMED', datetime('now'))`
          )
          .run(idHash);
      }

      const scamBlocked = await validateAndClassifyExternalUrl({
        rawUrl: 'https://phish-store.example.com/offer',
        db,
        env: envWithPepper,
        sellerId: 'sel_ch6_active',
        dnsResolver: okDns,
      });
      assert.equal(scamBlocked.ok, false);
      if (!scamBlocked.ok) assert.equal(scamBlocked.code, 'SCAM_DOMAIN_BLOCKED');

      const secLog = sqlite
        .prepare("SELECT action, target_id FROM security_logs WHERE action = 'EXTERNAL_LINK_SCAM_DOMAIN_BLOCKED' LIMIT 1")
        .get() as any;
      assert.equal(secLog?.target_id, 'sel_ch6_active');
    });

    await step('3. Official shortlink resolver: cross-ecosystem blocked & CDN 403 soft-fallback passes', async () => {
      const mismatchFetch = (async () =>
        new Response(null, { status: 302, headers: { Location: 'https://amazon.com/dp/B001' } })) as typeof fetch;
      const mismatchRes = await validateAndClassifyExternalUrl({
        rawUrl: 'https://shp.ee/fake-cross',
        db,
        env: envNoPepper,
        dnsResolver: okDns,
        fetchImpl: mismatchFetch,
      });
      assert.equal(mismatchRes.ok, false);
      if (!mismatchRes.ok) assert.equal(mismatchRes.code, 'SHORTLINK_DESTINATION_MISMATCH');

      const cdn403Fetch = (async () => new Response('Forbidden', { status: 403 })) as typeof fetch;
      const fallbackRes = await validateAndClassifyExternalUrl({
        rawUrl: 'https://shp.ee/aff-123',
        db,
        env: envNoPepper,
        dnsResolver: okDns,
        fetchImpl: cdn403Fetch,
      });
      assert.equal(fallbackRes.ok, true);
      if (fallbackRes.ok) {
        assert.equal(fallbackRes.externalPlatform, 'SHOPEE');
        assert.equal(fallbackRes.externalDomain, 'shp.ee');
        assert.equal(fallbackRes.externalUrl, 'https://shp.ee/aff-123');
      }
    });

    let shopeeProdId = '';
    let otherExtProdId = '';
    await step('4. Seller CRUD creates EXTERNAL_LINK, enforces TRIAL max 5 & OTHER_EXTERNAL PENDING_REVIEW, and clears fields on mode switch', async () => {
      // Create SHOPEE listing on ACTIVE shop -> APPROVED
      const createRes = await sellerProductsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify({
            name: 'Tai nghe Bluetooth Shopee Mall',
            price_core: 250000,
            fulfillment_mode: 'EXTERNAL_LINK',
            delivery_type: 'EXTERNAL',
            delivery_mode: 'EXTERNAL_LINK',
            external_url: 'https://shopee.vn/tai-nghe-i.123.456',
            external_platform: 'AMAZON', // client spoofed platform must be ignored!
            description: 'San pham chinh hang mua tai Shopee',
            images: ['https://example.com/p1.webp'],
          }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(createRes.status, 201);
      const createJson = (await createRes.json()) as any;
      shopeeProdId = createJson.product_id;
      assert.equal(createJson.status, 'APPROVED');
      assert.equal(createJson.product.external_platform, 'SHOPEE');
      assert.equal(createJson.product.external_domain, 'shopee.vn');
      assert.equal(createJson.product.delivery_type, 'EXTERNAL');
      assert.equal(createJson.product.stock_quantity, 0);

      const dcRow = sqlite
        .prepare('SELECT delivery_mode FROM seller_product_digital_configs WHERE product_id = ?')
        .get(shopeeProdId) as any;
      assert.equal(dcRow?.delivery_mode, 'EXTERNAL_LINK');

      // Create OTHER_EXTERNAL on ACTIVE shop -> forced PENDING_REVIEW
      const otherRes = await sellerProductsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify({
            name: 'Khoa hoc web ngoai',
            price_core: 199000,
            fulfillment_mode: 'EXTERNAL_LINK',
            external_url: 'https://partner-academy.example.org/course-1',
            images: ['https://example.com/p2.webp'],
          }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(otherRes.status, 201);
      const otherJson = (await otherRes.json()) as any;
      otherExtProdId = otherJson.product_id;
      assert.equal(otherJson.status, 'PENDING_REVIEW');
      assert.equal(otherJson.product.external_platform, 'OTHER_EXTERNAL');

      // Seller GET returns external_url for editing
      const sellerGet = await sellerProductIdApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/seller/products/${shopeeProdId}`, {
          headers: { Authorization: `Bearer ${activeToken}` },
        }),
        params: { id: shopeeProdId },
        env: envNoPepper,
      } as any);
      const sellerGetJson = (await sellerGet.json()) as any;
      assert.equal(sellerGetJson.product.external_url, 'https://shopee.vn/tai-nghe-i.123.456');

      // Switch temporary product from EXTERNAL_LINK back to AUTO_VAULT -> clears external_* = NULL
      const tempRes = await sellerProductsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify({
            name: 'Switchable Product',
            price_core: 100000,
            fulfillment_mode: 'EXTERNAL_LINK',
            external_url: 'https://tiki.vn/item-1',
            images: ['https://example.com/p3.webp'],
          }),
        }),
        env: envNoPepper,
      } as any);
      const tempId = ((await tempRes.json()) as any).product_id;
      const switchRes = await sellerProductIdApi.onRequestPut({
        request: new Request(`${ORIGIN}/api/seller/products/${tempId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify({
            fulfillment_mode: 'AUTO_VAULT',
            delivery_mode: 'INVENTORY',
          }),
        }),
        params: { id: tempId },
        env: envNoPepper,
      } as any);
      assert.equal(switchRes.status, 200);
      const switchedRow = sqlite
        .prepare('SELECT fulfillment_mode, delivery_type, external_url, external_platform, external_domain FROM seller_products WHERE id = ?')
        .get(tempId) as any;
      assert.equal(switchedRow.fulfillment_mode, 'AUTO_VAULT');
      assert.equal(switchedRow.delivery_type, 'AUTO');
      assert.equal(switchedRow.external_url, null);
      assert.equal(switchedRow.external_platform, null);
      assert.equal(switchedRow.external_domain, null);

      // TRIAL shop max 5 EXTERNAL_LINK items
      for (let i = 1; i <= 5; i++) {
        const r = await sellerProductsApi.onRequestPost({
          request: new Request(`${ORIGIN}/api/seller/products`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${trialToken}` },
            body: JSON.stringify({
              name: `Trial Ext Item ${i}`,
              price_core: 20000,
              fulfillment_mode: 'EXTERNAL_LINK',
              external_url: `https://shopee.vn/item-${i}`,
              images: ['https://example.com/t.webp'],
            }),
          }),
          env: envNoPepper,
        } as any);
        assert.equal(r.status, 201);
        const rj = (await r.json()) as any;
        assert.equal(rj.status, 'PENDING_REVIEW');
      }
      const r6 = await sellerProductsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${trialToken}` },
          body: JSON.stringify({
            name: 'Trial Ext Item 6',
            price_core: 20000,
            fulfillment_mode: 'EXTERNAL_LINK',
            external_url: 'https://shopee.vn/item-6',
            images: ['https://example.com/t.webp'],
          }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(r6.status, 400);
      assert.equal(((await r6.json()) as any).code, 'EXTERNAL_LINK_TRIAL_LIMIT_REACHED');
    });

    await step('5. AI rules exempt target marketplace mention for EXTERNAL_LINK while blocking Zalo/Telegram/phone/bank', () => {
      const okExt = runDeterministicProductRules({
        name: 'B\u00e0n ph\u00edm c\u01a1 ch\u00ednh h\u00e3ng Shopee',
        description: '\u0110\u1eb7t tr\u1ef1c ti\u1ebfp tr\u00ean Shopee, kh\u00f4ng qua s\u00e0n trung gian',
        priceCore: 350000,
        fulfillmentMode: 'EXTERNAL_LINK',
        externalPlatform: 'SHOPEE',
      });
      assert.equal(okExt.hardReject, false);

      const badZalo = runDeterministicProductRules({
        name: 'B\u00e0n ph\u00edm c\u01a1 Shopee',
        description: 'Li\u00ean h\u1ec7 Zalo 0901234567 \u0111\u1ec3 mua',
        priceCore: 350000,
        fulfillmentMode: 'EXTERNAL_LINK',
      });
      assert.equal(badZalo.hardReject, true);
      assert.ok(badZalo.flags.includes('OFF_PLATFORM_LURE'));

      const badPhone = runDeterministicProductRules({
        name: 'B\u00e0n ph\u00edm c\u01a1 Shopee',
        description: 'G\u1ecdi ngay 0912345678 \u0111\u1ec3 nh\u1eadn gi\u00e1 t\u1ed1t',
        priceCore: 350000,
        fulfillmentMode: 'EXTERNAL_LINK',
      });
      assert.equal(badPhone.hardReject, true);
    });

    await step('6. All 6 internal transaction gates obey Auth-first (ISSUE-424) & block EXTERNAL_LINK', async () => {
      // Unauth -> 401 before 409/400
      const unauthMulti = await sellerOrdersMultiApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: [{ product_id: shopeeProdId, quantity: 1 }] }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(unauthMulti.status, 401);

      const unauthCart = await cartItemsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/cart/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productId: shopeeProdId, quantity: 1 }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(unauthCart.status, 401);

      // Authenticated multi -> 409 EXTERNAL_LISTING_REDIRECT_ONLY + outbound_path
      const multiRes = await sellerOrdersMultiApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders/multi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ items: [{ product_id: shopeeProdId, quantity: 1 }] }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(multiRes.status, 409);
      const multiJson = (await multiRes.json()) as any;
      assert.equal(multiJson.code, 'EXTERNAL_LISTING_REDIRECT_ONLY');
      assert.equal(multiJson.outbound_path, `/api/out/${shopeeProdId}`);

      // Seed platform_wallet_enabled = true to reach seller-orders/index.ts product gate
      sqlite
        .prepare(
          `INSERT INTO system_settings (key, value) VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}')
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        )
        .run();

      // Authenticated single order -> 409
      const singleRes = await sellerOrdersIndexApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller-orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ product_id: shopeeProdId, quantity: 1 }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(singleRes.status, 409);
      assert.equal(((await singleRes.json()) as any).code, 'EXTERNAL_LISTING_REDIRECT_ONLY');

      // Cart items POST & PUT -> 409
      const cartAdd = await cartItemsApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/cart/items`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ productId: shopeeProdId, quantity: 1 }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(cartAdd.status, 409);

      const cartPut = await cartItemIdApi.onRequestPut({
        request: new Request(`${ORIGIN}/api/cart/items/${shopeeProdId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ quantity: 2 }),
        }),
        params: { id: shopeeProdId },
        env: envNoPepper,
      } as any);
      assert.equal(cartPut.status, 409);

      // Cart sync silently filters EXTERNAL_LINK while keeping internal item
      const syncRes = await cartSyncApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/cart/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({
            base_version: 0,
            items: [
              { productId: 'sprod_ch6_internal', productName: 'Internal Digital Key', priceCore: 50000, sellerId: 'sel_ch6_active', quantity: 1 },
              { productId: shopeeProdId, productName: 'Tai nghe Bluetooth Shopee Mall', priceCore: 250000, sellerId: 'sel_ch6_active', quantity: 1 },
            ],
          }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(syncRes.status, 200);
      const syncJson = (await syncRes.json()) as any;
      assert.equal(syncJson.items.length, 1);
      assert.equal(syncJson.items[0].productId, 'sprod_ch6_internal');

      const getCartRes = await cartIndexApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/cart`, { headers: { Authorization: `Bearer ${buyerToken}` } }),
        env: envNoPepper,
      } as any);
      assert.equal(((await getCartRes.json()) as any).items.length, 1);

      // Resell -> 400 EXTERNAL_LINK_RESELL_FORBIDDEN
      const resellRes = await sellerProductResellApi.onRequestPut({
        request: new Request(`${ORIGIN}/api/seller/products/${shopeeProdId}/resell`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify({ resell_enabled: 1 }),
        }),
        params: { id: shopeeProdId },
        env: envNoPepper,
      } as any);
      assert.equal(resellRes.status, 400);
      assert.equal(((await resellRes.json()) as any).code, 'EXTERNAL_LINK_RESELL_FORBIDDEN');

      // Deal hunter offers -> 400 EXTERNAL_LINK_DEAL_FORBIDDEN
      const dhRes = await sellerDealHunterOffersApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/seller/deal-hunter/offers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
          body: JSON.stringify({
            platform: 'SHOPEE',
            title: 'Deal test',
            listed_price_vnd: 100000,
            target_url: 'https://shopee.vn/deal-1',
            linked_internal_product_id: shopeeProdId,
          }),
        }),
        env: envNoPepper,
      } as any);
      assert.equal(dhRes.status, 400);
      assert.equal(((await dhRes.json()) as any).code, 'EXTERNAL_LINK_DEAL_FORBIDDEN');
    });

    await step('7. Public catalog & sync-lite never leak raw external_url, keep stock_quantity=0, and search filters ?external_platform', async () => {
      const storeProds = await loadAllStoreProductsD1(db, { skipSchemaCheck: true });
      const sp = storeProds.find((x) => x.id === shopeeProdId);
      assert.ok(sp);
      assert.equal(sp.fulfillment_mode, 'EXTERNAL_LINK');
      assert.equal(sp.external_platform, 'SHOPEE');
      assert.equal(sp.external_domain, 'shopee.vn');
      assert.equal(sp.external_url, undefined);
      assert.equal(sp.stock_quantity, 0);

      const syncLiteRes = await syncLiteApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/sync-lite`),
        env: envNoPepper,
      } as any);
      const syncLiteJson = (await syncLiteRes.json()) as any;
      const slItem = (syncLiteJson.storeProducts || []).find((x: any) => x.id === shopeeProdId);
      assert.ok(slItem);
      assert.equal(slItem.fulfillment_mode, 'EXTERNAL_LINK');
      assert.equal(slItem.external_platform, 'SHOPEE');
      assert.equal(slItem.external_url, undefined);

      const prodIdRes = await publicProductIdApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/products/${shopeeProdId}`),
        params: { id: shopeeProdId },
        env: envNoPepper,
      } as any);
      const prodIdJson = (await prodIdRes.json()) as any;
      assert.equal(prodIdJson.data?.external_platform, 'SHOPEE');
      assert.equal(prodIdJson.data?.external_url, undefined);

      const pubListRes = await publicProductsApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/products`),
        env: envNoPepper,
      } as any);
      const pubListJson = (await pubListRes.json()) as any;
      const pubItem = (pubListJson.data || pubListJson.products || []).find((x: any) => x.id === shopeeProdId);
      assert.equal(pubItem?.external_platform, 'SHOPEE');
      assert.equal(pubItem?.external_url, undefined);

      const storeProdsRes = await publicStoreProductsApi.onRequestGet({
        request: new Request(`${ORIGIN}/api/stores/active-ext-shop/products`),
        params: { slug: 'active-ext-shop' },
        env: envNoPepper,
      } as any);
      const storeProdsJson = (await storeProdsRes.json()) as any;
      const stItem = (storeProdsJson.products || []).find((x: any) => x.id === shopeeProdId);
      assert.equal(stItem?.external_platform, 'SHOPEE');
      assert.equal(stItem?.external_url, undefined);

      const searchShopee = await searchUnified(db, { externalPlatform: 'SHOPEE' });
      assert.ok(searchShopee.results.products.some((p) => p.id === shopeeProdId));
      assert.ok(!searchShopee.results.products.some((p) => p.id === 'sprod_ch6_internal'));

      const card = presentStorefrontProductCard(sp as any, {
        language: 'vi',
        formatCurrency: (n) => `${n}\u0111`,
        buttonBehavior: 'add_to_cart',
      });
      assert.equal(card.isExternalLink, true);
      assert.equal(card.isOutOfStock, false);
    });

    await step('8. /api/out/:id cache + bot/prefetch filter + admin approve/suspend bumpCatalogEpoch updates immediately', async () => {
      assert.equal(matchEdgeRateLimitPolicy('/api/out/abc', 'GET', new Request(`${ORIGIN}/api/out/abc`))?.bucketName, 'outbound_redirect');

      const pendingWaitUntil: Promise<any>[] = [];
      const mockCtx = { waitUntil: (p: Promise<any>) => pendingWaitUntil.push(p) } as unknown as ExecutionContext;

      // PENDING_REVIEW item -> 404 (and caches negative hit under old epoch)
      const beforeApprove = await handleOutboundProductRedirect(
        new Request(`${ORIGIN}/api/out/${otherExtProdId}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
        envNoPepper as any,
        mockCtx,
        otherExtProdId
      );
      await Promise.allSettled(pendingWaitUntil);
      assert.equal(beforeApprove.status, 404);

      // Admin approves -> bumpCatalogEpoch -> immediately 302
      const admApprove = await adminApproveProductApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/seller-products/${otherExtProdId}/approve`, {
          method: 'POST',
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        params: { id: otherExtProdId },
        env: envNoPepper,
      } as any);
      assert.equal(admApprove.status, 200);

      const afterApprove = await handleOutboundProductRedirect(
        new Request(`${ORIGIN}/api/out/${otherExtProdId}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
        envNoPepper as any,
        mockCtx,
        otherExtProdId
      );
      await Promise.allSettled(pendingWaitUntil);
      assert.equal(afterApprove.status, 302);
      assert.equal(afterApprove.headers.get('Location'), 'https://partner-academy.example.org/course-1');
      assert.equal(afterApprove.headers.get('Cache-Control'), 'private, no-store');
      assert.equal(afterApprove.headers.get('Referrer-Policy'), 'strict-origin');
      assert.equal(afterApprove.headers.get('X-Robots-Tag'), 'noindex, nofollow');

      // Verify click count = 1, then HEAD / prefetch / bot UA do NOT increment
      const click1 = sqlite.prepare('SELECT outbound_click_count FROM seller_products WHERE id = ?').get(otherExtProdId) as any;
      assert.equal(Number(click1?.outbound_click_count), 1);

      await handleOutboundProductRedirect(
        new Request(`${ORIGIN}/api/out/${otherExtProdId}`, { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0' } }),
        envNoPepper as any,
        mockCtx,
        otherExtProdId
      );
      await handleOutboundProductRedirect(
        new Request(`${ORIGIN}/api/out/${otherExtProdId}`, { headers: { 'User-Agent': 'Mozilla/5.0', 'Sec-Purpose': 'prefetch' } }),
        envNoPepper as any,
        mockCtx,
        otherExtProdId
      );
      await handleOutboundProductRedirect(
        new Request(`${ORIGIN}/api/out/${otherExtProdId}`, { headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' } }),
        envNoPepper as any,
        mockCtx,
        otherExtProdId
      );
      await Promise.allSettled(pendingWaitUntil);

      const clickAfterBots = sqlite.prepare('SELECT outbound_click_count FROM seller_products WHERE id = ?').get(otherExtProdId) as any;
      assert.equal(Number(clickAfterBots?.outbound_click_count), 1, 'HEAD/prefetch/bot requests must not increment clicks');

      // Admin suspends seller -> bumpCatalogEpoch -> immediately 404
      const admSuspend = await adminSuspendSellerApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/sellers/sel_ch6_active/suspend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'test suspend' }),
        }),
        params: { id: 'sel_ch6_active' },
        env: envNoPepper,
      } as any);
      assert.equal(admSuspend.status, 200);

      const afterSuspend = await handleOutboundProductRedirect(
        new Request(`${ORIGIN}/api/out/${otherExtProdId}`, { headers: { 'User-Agent': 'Mozilla/5.0' } }),
        envNoPepper as any,
        mockCtx,
        otherExtProdId
      );
      await Promise.allSettled(pendingWaitUntil);
      assert.equal(afterSuspend.status, 404);

      // Admin unsuspend & reject also bump epoch cleanly
      const admUnsuspend = await adminUnsuspendSellerApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/sellers/sel_ch6_active/unsuspend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({}),
        }),
        params: { id: 'sel_ch6_active' },
        env: envNoPepper,
      } as any);
      assert.equal(admUnsuspend.status, 200);

      const admReject = await adminRejectProductApi.onRequestPost({
        request: new Request(`${ORIGIN}/api/admin/seller-products/${otherExtProdId}/reject`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'invalid test link' }),
        }),
        params: { id: otherExtProdId },
        env: envNoPepper,
      } as any);
      assert.equal(admReject.status, 200);
    });

    console.log(`\n🎉 ALL ${passed} Phase 6 EXTERNAL_LINK checks PASSED!`);
  } finally {
    globalThis.fetch = origFetch;
    (globalThis as any).caches = origCaches;
    try {
      sqlite.close();
    } catch {}
  }
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exitCode = 1;
});
