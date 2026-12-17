import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { onRequestPost as createSellerProduct } from '../../functions/api/seller/products/index';
import { onRequestPut as updateSellerProduct } from '../../functions/api/seller/products/[id]';
import { onRequestGet as getPublicProduct } from '../../functions/api/products/[id]';
import { onRequestGet as getPublicStoreProducts } from '../../functions/api/stores/[slug]/products';
import { resolveSeoEntityMetadata } from '../../functions/routes/seo_entity_resolvers';
import { decryptCode } from '../../functions/services/marketplace_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateStoreApiKey } from '../../functions/services/store_api_service';
import { resolveDefaultFulfillmentModeForIndustry } from '../../src/components/seller/SellerProductEditorModal';
import {
  resolveFulfillmentPolicyCode,
  resolveProductFulfillmentAndEscrow,
} from '../../src/utils/fulfillmentAndEscrowPolicy';
import { extractProductPageIdFromUrl } from '../../src/utils/appRoutingHelpers';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';

const TEST_CODE_KEY = 'plan08_test_code_encryption_secret_32_bytes_ok';
const TEST_JWT_SECRET = 'plan08_test_jwt_secret_key_for_unit_tests_32b';
let activeStoreApiKey = '';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.stack || err?.message || err}`);
  }
}

async function seedSellerAndAuth(raw: any, db: any) {
  const now = new Date().toISOString();
  const sellerId = 'sel_plan08_owner';
  const memberId = 'mem_plan08_owner';
  const generatedKey = generateStoreApiKey(sellerId);
  activeStoreApiKey = generatedKey.rawKey;
  const keyHash = await computeSha256(generatedKey.rawKey);

  raw
    .prepare(
      `INSERT INTO members (id, username, email, full_name, password_hash, role, status, balance, created_at, updated_at)
       VALUES (?, 'plan08_seller', 'plan08@example.com', 'Plan08 Seller', 'hashed_pw', 'customer', 'active', 500000, ?, ?)`
    )
    .run(memberId, now, now);

  raw
    .prepare(
      `INSERT INTO sellers (
         id, owner_member_id, name, slug, description, avatar_url, status,
         reputation_score, seller_kyc_tier, max_products_override, created_at, updated_at
       ) VALUES (?, ?, 'Plan08 Official Shop', 'plan08-official-shop', 'Trusted digital shop',
                 'https://cdn.example.com/shop-avatar.webp', 'ACTIVE', 96, 'VERIFIED', 100, ?, ?)`
    )
    .run(sellerId, memberId, now, now);

  raw
    .prepare(
      `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, created_at)
       VALUES ('sak_plan08_1', ?, 'Plan08 Test Key', ?, ?, 'FULL', 10, 1, ?)`
    )
    .run(sellerId, keyHash, generatedKey.keyPrefix, now);

  raw
    .prepare(
      `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
       VALUES ('marketplace_auto_approve_products', 'true', ?)`
    )
    .run(now);

  // Enable real SePay payment config in seller_sepay_configs so payment_active_gateways reflects live D1 data
  raw
    .prepare(
      `INSERT INTO seller_sepay_configs (
         seller_id, is_enabled, admin_locked, bank_name, account_number,
         account_holder, webhook_key_hash, connection_verified, created_at, updated_at
       ) VALUES (?, 1, 0, 'MB', '1234567890', 'PLAN08 SHOP', 'sha256_plan08_sepay_verified_hash', 1, ?, ?)`
    )
    .run(sellerId, now, now);

  return { sellerId, memberId, db };
}

function makeSellerRequest(url: string, method: string, body?: any) {
  return new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Store-Key': activeStoreApiKey,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function createSeoBrand() {
  return {
    brandName: 'Universal Mall',
    shortName: 'Universal Mall',
    coreUnitName: 'VND',
    sellerPortalName: 'Seller Center',
    taglineVi: 'Multi-category marketplace',
    taglineEn: 'Multi-category marketplace',
    logoUrl: '/logo.webp',
  };
}

function createPinnedTitles() {
  return {
    termsVi: 'Terms VI',
    termsEn: 'Terms EN',
    sellerRulesVi: 'Seller Rules VI',
    sellerRulesEn: 'Seller Rules EN',
    supportVi: 'Support VI',
    supportEn: 'Support EN',
    privacyVi: 'Privacy VI',
    privacyEn: 'Privacy EN',
  };
}

async function run() {
  console.log('\n=== Suite #130: PLAN-08 Product Sales Page & Seller Product Controls ===\n');

  await test('1. POST AUTO_VAULT with require_initial_codes=true and 0 codes returns 400 AUTO_VAULT_CODES_REQUIRED', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    await seedSellerAndAuth(raw, db);

    const res = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Auto Vault Missing Codes',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'AUTO_VAULT',
        price_core: 99000,
        require_initial_codes: true,
        initial_codes: [],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);

    const data: any = await res.json();
    assert.equal(res.status, 400, `Expected 400, got ${res.status}: ${JSON.stringify(data)}`);
    assert.equal(data.success, false);
    assert.equal(data.errorCode, 'AUTO_VAULT_CODES_REQUIRED');
  });

  await test('2. Legacy API/MCP POST AUTO_VAULT omitting require_initial_codes still succeeds with stock_quantity=0 (ignoring raw stock_quantity)', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    await seedSellerAndAuth(raw, db);

    const res = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Legacy MCP Auto Vault Key',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'AUTO_VAULT',
        stock_quantity: 99,
        price_core: 120000,
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);

    const data: any = await res.json();
    assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(data)}`);
    assert.equal(data.success, true);
    const prodId = data.product?.id || data.product_id;
    assert.ok(prodId, 'Product ID returned');

    const row: any = raw.prepare('SELECT stock_quantity, fulfillment_mode FROM seller_products WHERE id = ?').get(prodId);
    assert.equal(Number(row.stock_quantity), 0, 'AUTO_VAULT with 0 vault codes must ignore arbitrary body.stock_quantity');
    assert.equal(row.fulfillment_mode, 'AUTO_VAULT');
  });

  await test('3. POST AUTO_VAULT with 120 unique codes (+duplicates) chunks 100+20 (<=128 D1 cap), encrypts all, syncs stock=120, and fails closed without MARKETPLACE_CODE_KEY', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    await seedSellerAndAuth(raw, db);

    // 3a. Fail-closed 503 when MARKETPLACE_CODE_KEY is missing/weak
    const failClosedRes = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Fail Closed Product',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'AUTO_VAULT',
        price_core: 50000,
        require_initial_codes: true,
        initial_codes: ['SECRET-KEY-0001'],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: 'short' },
      params: {},
    } as any);
    assert.equal(failClosedRes.status, 503, 'Missing/weak MARKETPLACE_CODE_KEY must fail-closed with 503');

    // 3b. Record db.batch sizes for 120 unique codes + 5 duplicate lines + 2 blank lines
    const batchSizes: number[] = [];
    const wrappedDb = {
      ...db,
      async batch(stmts: any[]) {
        batchSizes.push(stmts.length);
        assert.ok(stmts.length <= 128, `D1 batch cap exceeded: ${stmts.length} > 128`);
        return db.batch(stmts);
      },
    };

    const rawCodes: string[] = [];
    for (let i = 1; i <= 120; i++) {
      rawCodes.push(`PLAN08-LIC-${String(i).padStart(4, '0')}`);
    }
    rawCodes.push('PLAN08-LIC-0001', 'PLAN08-LIC-0002', '  ', '', 'PLAN08-LIC-0120');

    const res = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Chunked 120-Code Auto Vault',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'AUTO_VAULT',
        price_core: 150000,
        require_initial_codes: true,
        initial_codes: rawCodes,
      }),
      env: { DB: wrappedDb as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);

    const data: any = await res.json();
    assert.equal(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(data)}`);
    assert.equal(data.success, true);
    const prodId = data.product?.id || data.product_id;
    assert.ok(prodId);

    // Must execute Batch 1 (1 product + 100 codes = 101) and Batch 2 (20 codes)
    assert.ok(batchSizes.includes(101), `Expected first atomic batch size 101 (1 product + 100 codes), got ${JSON.stringify(batchSizes)}`);
    assert.ok(batchSizes.includes(20), `Expected second chunk batch size 20, got ${JSON.stringify(batchSizes)}`);

    const prodRow: any = raw.prepare('SELECT stock_quantity FROM seller_products WHERE id = ?').get(prodId);
    assert.equal(Number(prodRow.stock_quantity), 120, 'stock_quantity must sync to 120');

    const codeRows: any[] = raw
      .prepare("SELECT code_encrypted, code_hash, status FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK'")
      .all(prodId);
    assert.equal(codeRows.length, 120, 'Exactly 120 deduplicated IN_STOCK codes in seller_codes');

    // Verify ZERO plaintext leakage & real AES-GCM decrypt round-trip
    for (const row of codeRows) {
      assert.ok(String(row.code_encrypted).startsWith('enc_v1:'), 'Code must be encrypted with enc_v1 prefix');
      assert.ok(!String(row.code_encrypted).includes('PLAN08-LIC-'), 'Plaintext code must never appear in code_encrypted');
      assert.ok(String(row.code_hash || '').length >= 32, 'code_hash must be populated');
    }
    const decryptedFirst = await decryptCode(codeRows[0].code_encrypted, TEST_CODE_KEY);
    assert.equal(decryptedFirst, 'PLAN08-LIC-0001', 'First encrypted code decrypts back cleanly');
    const decryptedLast = await decryptCode(codeRows[119].code_encrypted, TEST_CODE_KEY);
    assert.equal(decryptedLast, 'PLAN08-LIC-0120', '120th encrypted code decrypts back cleanly');
  });

  await test('4. Warranty Yes/No honest persistence (0 -> NONE/NULL, never 0H) + warranty_policy_text & usage_guide_text round-trip via GET /api/products/:id', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    await seedSellerAndAuth(raw, db);

    // 4a. Create with warranty_enabled=false + empty description & empty usage_guide_text
    const noWarRes = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'No Warranty Honest Item',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'MANUAL_SERVICE',
        stock_quantity: 10,
        price_core: 45000,
        warranty_enabled: false,
        warranty_hours: 24,
        warranty_policy_text: 'Should be cleared when warranty_enabled is false',
        description: '   ',
        usage_guide_text: '',
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);
    const noWarData: any = await noWarRes.json();
    assert.equal(noWarRes.status, 201, `No-warranty create failed: ${JSON.stringify(noWarData)}`);
    const noWarId = noWarData.product?.id || noWarData.product_id;

    // Force APPROVED if auto-approve left pending
    raw.prepare("UPDATE seller_products SET status = 'APPROVED', is_paused = 0 WHERE id = ?").run(noWarId);

    const noWarRow: any = raw
      .prepare('SELECT warranty_hours, warranty_type, warranty_policy_text, usage_guide_text, description FROM seller_products WHERE id = ?')
      .get(noWarId);
    assert.equal(Number(noWarRow.warranty_hours), 0);
    assert.equal(noWarRow.warranty_type, 'NONE', 'Must persist NONE, never 0H');
    assert.equal(noWarRow.warranty_policy_text, null, 'warranty_policy_text must be NULL when warranty disabled');
    assert.equal(noWarRow.usage_guide_text, null, 'Empty usage_guide_text must be NULL');
    assert.equal(noWarRow.description, null, 'Empty description must be NULL (zero fabricated copy)');

    // 4b. Create with warranty_enabled=true (72h) + custom policy + usage guide
    const withWarRes = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Verified 72h Warranty Suite',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'AUTO_VAULT',
        price_core: 250000,
        require_initial_codes: true,
        initial_codes: ['SUITE-72H-001', 'SUITE-72H-002'],
        warranty_enabled: true,
        warranty_hours: 72,
        warranty_policy_text: '1-for-1 replacement within 72h if key fails activation.',
        usage_guide_text: 'Step 1: Open portal.\nStep 2: Paste license key.',
        description: 'Official single-seat license.',
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);
    const withWarData: any = await withWarRes.json();
    assert.equal(withWarRes.status, 201, `With-warranty create failed: ${JSON.stringify(withWarData)}`);
    const withWarId = withWarData.product?.id || withWarData.product_id;
    raw.prepare("UPDATE seller_products SET status = 'APPROVED', is_paused = 0 WHERE id = ?").run(withWarId);

    // 4c. Public GET /api/products/:id returns all PLAN-08 honest fields + seller trust metadata
    const pubRes = await getPublicProduct({
      request: new Request(`https://universal-mall-shop.pages.dev/api/products/${withWarId}`),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET },
      params: { id: withWarId },
    } as any);
    const pubData: any = await pubRes.json();
    assert.equal(pubRes.status, 200);
    const p = pubData.data;
    assert.equal(Number(p.warranty_hours), 72);
    assert.equal(p.warranty_type, '72H');
    assert.equal(p.warranty_policy_text, '1-for-1 replacement within 72h if key fails activation.');
    assert.equal(p.usage_guide_text, 'Step 1: Open portal.\nStep 2: Paste license key.');
    assert.equal(p.fulfillment_mode, 'AUTO_VAULT');
    assert.equal(p.seller_name, 'Plan08 Official Shop');
    assert.equal(p.seller_slug, 'plan08-official-shop');
    assert.equal(p.seller_avatar_url, 'https://cdn.example.com/shop-avatar.webp');
    assert.equal(Number(p.seller_reputation_score), 96);
    assert.equal(p.seller_verified, true);
    assert.ok(
      Array.isArray(p.payment_active_gateways) && p.payment_active_gateways.includes('SEPAY'),
      `Expected SEPAY in payment_active_gateways, got ${JSON.stringify(p.payment_active_gateways)}`
    );

    // 4c-2. GET /api/stores/:slug/products also exposes real seller_slug, seller_avatar_url, seller_reputation_score, warranty/guide
    const storeListRes = await getPublicStoreProducts({
      request: new Request('https://universal-mall-shop.pages.dev/api/stores/plan08-official-shop/products'),
      env: { DB: db as any },
      params: { slug: 'plan08-official-shop' },
    } as any);
    assert.equal(storeListRes.status, 200);
    const storeListData: any = await storeListRes.json();
    const matchedStoreItem = (storeListData.products || []).find((item: any) => item.id === withWarId);
    assert.ok(matchedStoreItem, 'Store products list includes newly approved product');
    assert.equal(matchedStoreItem.seller_slug, 'plan08-official-shop');
    assert.equal(matchedStoreItem.seller_avatar_url, 'https://cdn.example.com/shop-avatar.webp');
    assert.equal(Number(matchedStoreItem.seller_reputation_score), 96);
    assert.equal(matchedStoreItem.warranty_policy_text, '1-for-1 replacement within 72h if key fails activation.');
    assert.equal(matchedStoreItem.usage_guide_text, 'Step 1: Open portal.\nStep 2: Paste license key.');

    // 4d. PUT toggling warranty back to false -> 0 / 'NONE' / NULL (never '0H')
    const putOffRes = await updateSellerProduct({
      request: makeSellerRequest(`https://universal-mall-shop.pages.dev/api/seller/products/${withWarId}`, 'PUT', {
        warranty_enabled: false,
        warranty_hours: 0,
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: { id: withWarId },
    } as any);
    assert.equal(putOffRes.status, 200);
    const afterPutRow: any = raw
      .prepare('SELECT warranty_hours, warranty_type, warranty_policy_text FROM seller_products WHERE id = ?')
      .get(withWarId);
    assert.equal(Number(afterPutRow.warranty_hours), 0);
    assert.equal(afterPutRow.warranty_type, 'NONE');
    assert.equal(afterPutRow.warranty_policy_text, null);
  });

  await test('5. PUT MANUAL_SERVICE -> AUTO_VAULT guard (400 AUTO_VAULT_CODES_REQUIRED) and chunked initial_codes append', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    await seedSellerAndAuth(raw, db);

    const createRes = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Manual Switching Product',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'MANUAL_SERVICE',
        stock_quantity: 5,
        price_core: 80000,
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);
    const created: any = await createRes.json();
    assert.equal(createRes.status, 201);
    const prodId = created.product?.id || created.product_id;

    // Switching to AUTO_VAULT with 0 codes & require_initial_codes=true -> 400
    const blockedSwitch = await updateSellerProduct({
      request: makeSellerRequest(`https://universal-mall-shop.pages.dev/api/seller/products/${prodId}`, 'PUT', {
        fulfillment_mode: 'AUTO_VAULT',
        require_initial_codes: true,
        initial_codes: [],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: { id: prodId },
    } as any);
    const blockedJson: any = await blockedSwitch.json();
    assert.equal(blockedSwitch.status, 400);
    assert.equal(blockedJson.errorCode, 'AUTO_VAULT_CODES_REQUIRED');

    // Switching to AUTO_VAULT with 3 initial_codes -> 200 & stock synced to 3
    const okSwitch = await updateSellerProduct({
      request: makeSellerRequest(`https://universal-mall-shop.pages.dev/api/seller/products/${prodId}`, 'PUT', {
        fulfillment_mode: 'AUTO_VAULT',
        require_initial_codes: true,
        initial_codes: ['SWITCH-01', 'SWITCH-02', 'SWITCH-03'],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: { id: prodId },
    } as any);
    const okJson: any = await okSwitch.json();
    assert.equal(okSwitch.status, 200, `Expected 200, got ${okSwitch.status}: ${JSON.stringify(okJson)}`);
    const stockRow: any = raw.prepare('SELECT stock_quantity, fulfillment_mode FROM seller_products WHERE id = ?').get(prodId);
    assert.equal(stockRow.fulfillment_mode, 'AUTO_VAULT');
    assert.equal(Number(stockRow.stock_quantity), 3);

    // 5b. Unpausing a paused AUTO_VAULT draft with 0 codes & require_initial_codes=true -> 400 AUTO_VAULT_CODES_REQUIRED
    const draftRes = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Paused Auto Vault Draft',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'AUTO_VAULT',
        is_paused: 1,
        price_core: 60000,
        require_initial_codes: true,
        initial_codes: [],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);
    const draftData: any = await draftRes.json();
    assert.equal(draftRes.status, 201, `Paused draft create should succeed: ${JSON.stringify(draftData)}`);
    const draftId = draftData.product?.id || draftData.product_id;

    const unpauseBlocked = await updateSellerProduct({
      request: makeSellerRequest(`https://universal-mall-shop.pages.dev/api/seller/products/${draftId}`, 'PUT', {
        fulfillment_mode: 'AUTO_VAULT',
        is_paused: 0,
        require_initial_codes: true,
        initial_codes: [],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: { id: draftId },
    } as any);
    const unpauseJson: any = await unpauseBlocked.json();
    assert.equal(unpauseBlocked.status, 400, 'Unpausing 0-code AUTO_VAULT with require_initial_codes=true must fail 400');
    assert.equal(unpauseJson.errorCode, 'AUTO_VAULT_CODES_REQUIRED');

    // 5b-2. Switching WEBHOOK -> AUTO_VAULT with 0 codes & require_initial_codes=true -> 400 AUTO_VAULT_CODES_REQUIRED
    const webhookRes = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Webhook Switching Product',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'WEBHOOK',
        webhook_url: 'https://hooks.example.com/fulfill',
        price_core: 85000,
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);
    const webhookData: any = await webhookRes.json();
    assert.equal(webhookRes.status, 201);
    const webhookId = webhookData.product?.id || webhookData.product_id;

    const webhookSwitchBlocked = await updateSellerProduct({
      request: makeSellerRequest(`https://universal-mall-shop.pages.dev/api/seller/products/${webhookId}`, 'PUT', {
        fulfillment_mode: 'AUTO_VAULT',
        require_initial_codes: true,
        initial_codes: [],
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: { id: webhookId },
    } as any);
    const webhookSwitchJson: any = await webhookSwitchBlocked.json();
    assert.equal(webhookSwitchBlocked.status, 400, 'Switching WEBHOOK -> AUTO_VAULT with 0 codes must fail 400');
    assert.equal(webhookSwitchJson.errorCode, 'AUTO_VAULT_CODES_REQUIRED');

    // 5c. Switching MANUAL_SERVICE (stock=50) -> AUTO_VAULT (paused/legacy without codes) syncs stale stock to 0
    const manual50Res = await createSellerProduct({
      request: makeSellerRequest('https://universal-mall-shop.pages.dev/api/seller/products', 'POST', {
        name: 'Manual 50 Stock Switching',
        industry_id: 'software_ai',
        product_type: 'digital',
        fulfillment_mode: 'MANUAL_SERVICE',
        stock_quantity: 50,
        price_core: 75000,
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: {},
    } as any);
    const manual50Data: any = await manual50Res.json();
    assert.equal(manual50Res.status, 201);
    const manual50Id = manual50Data.product?.id || manual50Data.product_id;

    const switchPaused = await updateSellerProduct({
      request: makeSellerRequest(`https://universal-mall-shop.pages.dev/api/seller/products/${manual50Id}`, 'PUT', {
        fulfillment_mode: 'AUTO_VAULT',
        is_paused: 1,
        stock_quantity: 50,
      }),
      env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY },
      params: { id: manual50Id },
    } as any);
    assert.equal(switchPaused.status, 200);
    const syncedZeroRow: any = raw.prepare('SELECT stock_quantity, fulfillment_mode FROM seller_products WHERE id = ?').get(manual50Id);
    assert.equal(syncedZeroRow.fulfillment_mode, 'AUTO_VAULT');
    assert.equal(Number(syncedZeroRow.stock_quantity), 0, 'Stale manual stock_quantity=50 must resync to 0 vault codes');
  });

  await test('6. SSR SEO resolves /vi/san-pham/:id, /en/product/:id, and ?pkg=:id from seller_products FIRST, falls back to store_products, and preserves /san-pham-cam-ban', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    const { sellerId } = await seedSellerAndAuth(raw, db);
    const now = new Date().toISOString();

    raw
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, game_slug, name, description, cover_url, price_core,
           original_price_core, product_type, fulfillment_mode, stock_quantity,
           status, is_paused, created_at, updated_at
         ) VALUES (
           'sp_seo_plan08', ?, 'software_ai', 'Claude Enterprise Seat',
           'Dedicated seat with instant vault delivery', 'https://cdn.example.com/claude-seat.webp',
           350000, 420000, 'digital', 'MANUAL_SERVICE', 12, 'APPROVED', 0, ?, ?
         )`
      )
      .run(sellerId, now, now);

    raw
      .prepare(
        `INSERT INTO store_products (
           id, title, game_slug, game_name, description, current_price, original_price,
           cover_image_url, is_active, stock_quantity, created_at
         ) VALUES (
           'store_only_plan08', 'Store Fallback Package', 'software_ai', 'Software',
           'Store fallback description', 90000, 110000, 'https://cdn.example.com/fallback.webp',
           1, 7, ?
         )`
      )
      .run(now);

    // 6a. /vi/san-pham/sp_seo_plan08 -> resolves from seller_products with Product + Offer + BreadcrumbList
    const viMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/vi/san-pham/sp_seo_plan08'),
      env: { DB: db as any } as any,
      pathname: '/vi/san-pham/sp_seo_plan08',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'vi',
      targetBcp47: 'vi-VN',
      isViPath: true,
      isEnglishPath: false,
      isNonViPath: false,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(viMeta, 'VI product page SEO metadata must resolve');
    assert.ok(viMeta!.title.includes('Claude Enterprise Seat'), `Title missing product name: ${viMeta!.title}`);
    assert.equal(viMeta!.ogImage, 'https://cdn.example.com/claude-seat.webp');
    assert.ok(Array.isArray(viMeta!.extraLdJson), 'extraLdJson should contain Product and BreadcrumbList');
    const productLd = viMeta!.extraLdJson.find((item: any) => item['@type'] === 'Product');
    const breadcrumbLd = viMeta!.extraLdJson.find((item: any) => item['@type'] === 'BreadcrumbList');
    assert.ok(productLd && productLd.offers?.['@type'] === 'Offer', 'Schema.org Product + Offer required');
    assert.equal(Number(productLd.offers.price), 350000);
    assert.ok(breadcrumbLd && breadcrumbLd.itemListElement.length >= 3, 'Schema.org BreadcrumbList required');

    // 6b. /en/product/sp_seo_plan08 -> resolves from seller_products
    const enMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/en/product/sp_seo_plan08'),
      env: { DB: db as any } as any,
      pathname: '/en/product/sp_seo_plan08',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'en',
      targetBcp47: 'en-US',
      isViPath: false,
      isEnglishPath: true,
      isNonViPath: true,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(enMeta);
    assert.ok(enMeta!.title.includes('Claude Enterprise Seat'));
    assert.equal(enMeta!.canonicalPath, '/product/sp_seo_plan08');

    // 6c. Fallback to store_products when ID not in seller_products
    const fallbackMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/en/product/store_only_plan08'),
      env: { DB: db as any } as any,
      pathname: '/en/product/store_only_plan08',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'en',
      targetBcp47: 'en-US',
      isViPath: false,
      isEnglishPath: true,
      isNonViPath: true,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(fallbackMeta && fallbackMeta.title.includes('Store Fallback Package'), 'store_products fallback must resolve');

    // 6c-2. ?pkg=:id on BOTH /store?pkg= and /?pkg= & /vi/?pkg= resolves from seller_products
    const storePkgMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/store?pkg=sp_seo_plan08'),
      env: { DB: db as any } as any,
      pathname: '/store',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'en',
      targetBcp47: 'en-US',
      isViPath: false,
      isEnglishPath: true,
      isNonViPath: true,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(storePkgMeta && storePkgMeta.title.includes('Claude Enterprise Seat'), '/store?pkg=:id must resolve seller_products');

    const rootPkgMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/?pkg=sp_seo_plan08'),
      env: { DB: db as any } as any,
      pathname: '/',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'en',
      targetBcp47: 'en-US',
      isViPath: false,
      isEnglishPath: true,
      isNonViPath: true,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(rootPkgMeta && rootPkgMeta.title.includes('Claude Enterprise Seat'), '/?pkg=:id must resolve seller_products');
    assert.equal(rootPkgMeta!.canonicalPath, '/product/sp_seo_plan08');

    const viRootPkgMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/vi/?pkg=sp_seo_plan08'),
      env: { DB: db as any } as any,
      pathname: '/vi/',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'vi',
      targetBcp47: 'vi-VN',
      isViPath: true,
      isEnglishPath: false,
      isNonViPath: false,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(viRootPkgMeta && viRootPkgMeta.title.includes('Claude Enterprise Seat'), '/vi/?pkg=:id must resolve seller_products');
    assert.equal(viRootPkgMeta!.canonicalPath, '/vi/san-pham/sp_seo_plan08');

    // 6c-3. Malformed percent-encoding on /san-pham/%ZZ must NOT throw URIError (500)
    const malformedMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/san-pham/%ZZ'),
      env: { DB: db as any } as any,
      pathname: '/san-pham/%ZZ',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'en',
      targetBcp47: 'en-US',
      isViPath: false,
      isEnglishPath: true,
      isNonViPath: true,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(malformedMeta && malformedMeta.title.includes('%ZZ'), 'Malformed percent-encoding must degrade gracefully without throwing');

    // 6d. /vi/san-pham-cam-ban MUST NOT be hijacked by product route
    assert.equal(extractProductPageIdFromUrl('/vi/san-pham-cam-ban'), null, 'SPA route parser must exclude /san-pham-cam-ban');
    assert.equal(extractProductPageIdFromUrl('/san-pham-cam-ban'), null, 'SPA route parser must exclude root /san-pham-cam-ban');
    assert.equal(extractProductPageIdFromUrl('/vi/san-pham/sp_seo_plan08'), 'sp_seo_plan08');
    assert.equal(extractProductPageIdFromUrl('/en/product/sp_seo_plan08'), 'sp_seo_plan08');

    const prohibitedMeta = await resolveSeoEntityMetadata({
      request: new Request('https://universal-mall-shop.pages.dev/vi/san-pham-cam-ban'),
      env: { DB: db as any } as any,
      pathname: '/vi/san-pham-cam-ban',
      origin: 'https://universal-mall-shop.pages.dev',
      brand: createSeoBrand(),
      targetHtmlLang: 'vi',
      targetBcp47: 'vi-VN',
      isViPath: true,
      isEnglishPath: false,
      isNonViPath: false,
      pinnedTitles: createPinnedTitles(),
    });
    assert.ok(prohibitedMeta, 'Prohibited items policy route must still resolve');
    assert.ok(
      prohibitedMeta!.title.toLowerCase().includes('prohibited'),
      `Expected Prohibited items title, got: ${prohibitedMeta!.title}`
    );
    assert.equal(prohibitedMeta!.canonicalPath, '/vi/dieu-khoan');
    assert.ok(
      !Array.isArray(prohibitedMeta!.extraLdJson) ||
        !prohibitedMeta!.extraLdJson.some((x: any) => x?.['@type'] === 'Product'),
      '/vi/san-pham-cam-ban must never emit Product schema'
    );
  });

  await test('7. Seller editor default AUTO_VAULT + honest policy helpers + UI/architecture invariants', async () => {
    assert.equal(
      resolveDefaultFulfillmentModeForIndustry('digital'),
      'AUTO_VAULT',
      'Digital default fulfillment mode must be AUTO_VAULT'
    );
    assert.equal(
      resolveDefaultFulfillmentModeForIndustry('physical'),
      'SHIPPING',
      'Physical default fulfillment mode remains SHIPPING'
    );

    // Honest warranty policy helper: 0h / NONE => hasExplicitWarranty=false & No Warranty
    const noWarPolicy = resolveProductFulfillmentAndEscrow({
      product_type: 'digital',
      fulfillment_mode: 'MANUAL_SERVICE',
      warranty_hours: 0,
      warranty_type: 'NONE',
    });
    assert.equal(resolveFulfillmentPolicyCode({ fulfillment_mode: 'MANUAL_SERVICE' }), 'DIGITAL_MANUAL');
    assert.equal(noWarPolicy.warranty.hasExplicitWarranty, false);
    assert.equal(noWarPolicy.warranty.label.i18nKey, 'sfModulesExt.psNoWarranty');

    // Static invariants on ProductDetailModal, extracted subcomponents, App.tsx, _worker.ts
    const root = process.cwd();
    const pdm = fs.readFileSync(path.join(root, 'src/components/ProductDetailModal.tsx'), 'utf8');
    assert.ok(pdm.includes("displayMode?: 'modal' | 'page'"), 'ProductDetailModal supports page displayMode');
    assert.ok(pdm.includes('ProductSellerTrustCard'), 'ProductDetailModal uses extracted ProductSellerTrustCard');
    assert.ok(pdm.includes('ProductRelatedGrid'), 'ProductDetailModal uses extracted ProductRelatedGrid');
    assert.ok(pdm.includes('line-clamp-2'), 'Heading uses line-clamp-2 to prevent mobile wrap overflow');
    assert.ok(pdm.includes('lg:col-span-5') && pdm.includes('lg:col-span-7') && pdm.includes('lg:col-span-12'), '12-col desktop Buy Box layout');
    const infoBlockIdx = pdm.indexOf('data-testid="product-detail-info-block"');
    const infoPrefix = pdm.slice(Math.max(0, infoBlockIdx - 280), infoBlockIdx);
    assert.ok(
      infoPrefix.includes('</div>') && infoPrefix.includes('<div className="mt-5 sm:mt-6 grid grid-cols-1 lg:grid-cols-12">'),
      'Top 2-column sticky Buy Box grid must close before rendering product-detail-info-block sibling container'
    );
    assert.ok(pdm.includes('<ProductReviewsSection'), 'ProductReviewsSection stays mounted');
    assert.ok(!pdm.includes('productDetailModal.trustAuthentic'), 'Fabricated trustAuthentic removed');
    assert.ok(!pdm.includes('productDetailModal.warrantyDefault'), 'Fabricated warrantyDefault removed');
    assert.ok(!pdm.includes('productDetailModal.voucherOff15k'), 'Fabricated voucherOff15k removed');
    assert.ok(!pdm.includes('dangerouslySetInnerHTML'), 'Never render seller warranty/guide with dangerouslySetInnerHTML');
    assert.ok(
      pdm.includes('const buyBoxSubtotal = totalPrice + offerDiscountAmount;'),
      'Buy Box Subtotal must satisfy Subtotal - Discount === Total'
    );

    const appSrc = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    const routeActionsSrc = fs.readFileSync(path.join(root, 'src/hooks/useAppRouteAndProductActions.ts'), 'utf8');
    assert.ok(
      appSrc.includes('onOpenAuthFromProduct={openAuthModalFromProductPage}') &&
        (appSrc.includes('restoreFocusRequest={productRestoreFocusReq}') ||
          appSrc.includes('productRestoreFocusRequest={productRestoreFocusReq}')),
      'Product Sales Page must use openAuthModalFromProductPage and wire productRestoreFocusReq to restore page focus without stacking duplicate modal on auth return'
    );
    const pageHandlerIdx = routeActionsSrc.indexOf('const openAuthModalFromProductPage');
    assert.ok(
      pageHandlerIdx > 0 &&
        !routeActionsSrc.slice(pageHandlerIdx, pageHandlerIdx + 600).includes('setSelectedProduct(') &&
        routeActionsSrc.includes('if (!isDedicatedProductPageActive())'),
      'openAuthModalFromProductPage must never call setSelectedProduct and handleAuthModal* must guard !isDedicatedProductPageActive() to prevent modal stacking on page mode'
    );
    const appLines = appSrc.split(/\r?\n/).length;
    const workerLines = fs.readFileSync(path.join(root, 'functions/_worker.ts'), 'utf8').split(/\r?\n/).length;
    assert.ok(appLines <= 1500, `src/App.tsx exceeds 1,500 lines: ${appLines}`);
    assert.ok(workerLines <= 3600, `functions/_worker.ts exceeds 3,600 lines: ${workerLines}`);

    assert.equal(ALL_SELLER_TABS.length, 17, `ALL_SELLER_TABS must stay 17, got ${ALL_SELLER_TABS.length}`);
  });

  console.log(`\nSuite #130 summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Suite #130 fatal error:', err);
  process.exit(1);
});
