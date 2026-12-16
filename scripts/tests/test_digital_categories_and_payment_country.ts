/**
 * Suite #109 — 10 Digital Categories SSOT + Seller Payment Country Flags (Migration 0109, v1.2 Final)
 *
 * Covers all verification clusters (a)-(i) on real production schema (createProdSchemaD1Harness):
 *  (a) Migration 0109 DDL applies cleanly (including pre-0109 ALTER TABLE + post-ALTER index) & Trio sync.
 *  (b) AUTO mode: Alipay->CN, SePay->VN, SePay+Alipay->GLOBAL, Crypto/x402->GLOBAL, UQR THB->TH, UQR EUR->EU,
 *      0 gateways->null, EXTERNAL_LINK->null.
 *  (c) MANUAL mode: Anti-Spoof D4 hard-block (400 PAYMENT_COUNTRY_GATEWAY_REQUIRED), Crypto FORBIDDEN from
 *      verifying domestic flags, succeeds with live domestic gateway, auto-falls back to AUTO when disabled.
 *  (d) SUPPLIER_DIRECT vs RESELLER_DIRECT computes flags from payeeSellerId in loadAllStoreProductsD1 & /api/stores/:slug.
 *  (e) GET/PUT /api/seller/payment-country RBAC: unauth->401, wcg_sk_*->403, wcg_ai_usr_*->403, auth BEFORE
 *      payment_country_admin_lock (403 PAYMENT_COUNTRY_LOCKED_BY_ADMIN), valid OWNER updates D1 + bumps catalog epoch.
 *  (f) POST /api/admin/sellers/:id/payment-country-lock: unauth->401, non-admin->403, admin locks + resets to AUTO + bumps epoch.
 *  (g) EUROZONE_ISO_SET (DE, FR, IT, BG -> EU) & resolveSafeGeoCountry strips XX, T1, malformed headers -> null.
 *  (h) SSR HTML injects window.__WCG_GEO__ with Cache-Control: private, no-cache + CDN-Cache-Control: no-store + Vary,
 *      AND /api/sync-lite passes through payment-country fields while NEVER leaking CF-IPCountry / buyer geo.
 *  (i) LEGACY_CATEGORY_ALIAS_MAP maps all old D1 categories to the 10 canonical slugs & seller products API accepts both
 *      canonical + legacy digital slugs while preserving physical products.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  getCatalogEpoch,
  resetCatalogEpochMicroCacheForTests,
  resetOrderEpochCoalesceStateForTests,
} from '../../functions/services/cache_service';
import { loadAllStoreProductsD1 } from '../../functions/services/d1_service';
import { resetEdgeRateLimitStoreForTests } from '../../functions/services/edge_rate_limit_service';
import { buildWcgGeoInlineScript, resolveSafeGeoCountry } from '../../functions/services/geo_language_service';
import { computeSha256 } from '../../functions/services/mission_service';
import {
  CURRENCY_TO_COUNTRY_MAP,
  EUROZONE_ISO_SET,
  SUPPORTED_PAYMENT_COUNTRIES,
  mapEurozoneCountry,
  resolveSellerPaymentCountry,
  validateManualPaymentCountry,
} from '../../functions/services/payment_country_service';
import { resetSyncLiteInFlightForTests } from '../../functions/api/sync-lite';
import {
  DIGITAL_CATEGORY_SLUGS,
  LEGACY_CATEGORY_ALIAS_MAP,
  doesProductMatchDigitalCategory,
  isCanonicalDigitalCategory,
  resolveCanonicalDigitalCategory,
  resolveCanonicalProductCategory,
} from '../../src/config/digitalCategories';

const JWT_SECRET = 'test_jwt_secret_suite_109_strong_32bytes!';
const CODE_KEY = 'test_marketplace_code_key_109_32bytes!!';
const ORIGIN = 'https://universal-mall-shop.pages.dev';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}] ${name}`);
}

async function run() {
  resetEdgeRateLimitStoreForTests();
  resetCatalogEpochMicroCacheForTests();
  resetOrderEpochCoalesceStateForTests();
  resetSyncLiteInFlightForTests();

  const { db, raw } = createProdSchemaD1Harness();
  const mockAssets = {
    fetch: async () =>
      new Response(
        '<!doctype html><html lang="en"><head><title>Universal Mall</title><meta name="description" content="desc"><link rel="canonical" href="https://universal-mall-shop.pages.dev/" /><meta property="og:title" content="t"><meta property="og:description" content="d"><meta property="og:url" content="https://universal-mall-shop.pages.dev/"><meta property="og:locale" content="en_US"><meta name="twitter:title" content="t"><meta name="twitter:description" content="d"><meta name="twitter:url" content="https://universal-mall-shop.pages.dev/"></head><body><div id="root"></div></body></html>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      ),
  };

  const env: any = {
    DB: db,
    JWT_SECRET,
    MARKETPLACE_CODE_KEY: CODE_KEY,
    PEPPER_SALT: 'test_pepper_salt_suite_109_32bytes!',
    CRON_SECRET: 'test_cron_secret_suite_109_32bytes!',
    ASSETS: mockAssets,
  };
  const waitUntilTasks: Promise<any>[] = [];
  const ctx: any = {
    waitUntil: (p: Promise<any>) => {
      waitUntilTasks.push(Promise.resolve(p).catch(() => {}));
    },
  };

  const adminId = 'mem_109_admin';
  const ownerAId = 'mem_109_owner_a';
  const ownerBId = 'mem_109_owner_b';
  const buyerId = 'mem_109_buyer';
  const sellerAId = 'sel_109_shop_a';
  const sellerBId = 'sel_109_shop_b';

  try {
    // (a) Migration 0109 DDL applies cleanly on a pre-0109 DB & D1 Trio synced
    await step('(a) Migration 0109 DDL applies cleanly on pre-0109 SQLite & Trio registered', () => {
      const migPath = path.resolve('functions/migrations/0109_digital_categories_and_payment_country_v1.sql');
      const migSql = fs.readFileSync(migPath, 'utf8');
      assert.ok(migSql.includes('payment_country_mode'), '0109 SQL must add payment_country_mode');
      assert.ok(migSql.includes('payment_country_primary'), '0109 SQL must add payment_country_primary');
      assert.ok(migSql.includes('payment_country_admin_lock'), '0109 SQL must add payment_country_admin_lock');
      assert.ok(migSql.includes('payment_country_lock_reason'), '0109 SQL must add payment_country_lock_reason');
      assert.ok(
        migSql.indexOf('ALTER TABLE sellers ADD COLUMN payment_country_lock_reason') <
          migSql.indexOf('CREATE INDEX IF NOT EXISTS idx_sellers_payment_country_mode'),
        'ISSUE-410: CREATE INDEX must appear strictly AFTER ALTER TABLE'
      );

      // Apply on a minimal pre-0109 SQLite database
      const preDb = new DatabaseSync(':memory:');
      try {
        preDb.exec(`
          CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')));
          CREATE TABLE sellers (id TEXT PRIMARY KEY, owner_member_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL);
        `);
        preDb.exec(migSql);
        const cols = (preDb.prepare('PRAGMA table_info(sellers)').all() as any[]).map((c) => c.name);
        for (const col of [
          'payment_country_mode',
          'payment_country_primary',
          'payment_country_admin_lock',
          'payment_country_lock_reason',
        ]) {
          assert.ok(cols.includes(col), `Expected sellers.${col} after 0109 DDL`);
        }
        const idx = preDb
          .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_sellers_payment_country_mode'")
          .get();
        assert.ok(idx, 'idx_sellers_payment_country_mode must exist');
        const migRow = preDb
          .prepare("SELECT id FROM schema_migrations WHERE id='0109_digital_categories_and_payment_country_v1'")
          .get();
        assert.ok(migRow, 'schema_migrations must record 0109');
      } finally {
        preDb.close();
      }

      // Verify prod schema & verifier script
      const prodCols = (raw.prepare('PRAGMA table_info(sellers)').all() as any[]).map((c) => c.name);
      assert.ok(prodCols.includes('payment_country_mode'));
      assert.ok(prodCols.includes('payment_country_primary'));
      assert.ok(prodCols.includes('payment_country_admin_lock'));
      assert.ok(prodCols.includes('payment_country_lock_reason'));
      const verifierSrc = fs.readFileSync(path.resolve('scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');
      assert.ok(verifierSrc.includes('0109_digital_categories_and_payment_country_v1'));
    });

    // (b) AUTO mode resolution matrix + EXTERNAL_LINK
    await step('(b) AUTO resolution: Alipay->CN, SePay->VN, SePay+Alipay->GLOBAL, Crypto->GLOBAL, UQR THB->TH, UQR EUR->EU, 0->null, EXTERNAL_LINK->null', () => {
      assert.equal(SUPPORTED_PAYMENT_COUNTRIES.length, 23, '22 ISO + GLOBAL');
      assert.equal(CURRENCY_TO_COUNTRY_MAP.LAK, 'LA');
      assert.equal(CURRENCY_TO_COUNTRY_MAP.EUR, 'EU');
      assert.equal(CURRENCY_TO_COUNTRY_MAP.THB, 'TH');

      const alipayOnly = resolveSellerPaymentCountry({ qrOk: false, momoOk: false, cryptoOk: false, alipayOk: true });
      assert.equal(alipayOnly.payment_display_country, 'CN');
      assert.deepEqual(alipayOnly.payment_countries, ['CN']);
      assert.equal(alipayOnly.payment_country_mode, 'AUTO');
      assert.equal(alipayOnly.payment_country_verified, true);
      assert.deepEqual(alipayOnly.payment_active_gateways, ['alipay']);

      const sepayOnly = resolveSellerPaymentCountry({ qrOk: true, momoOk: false, cryptoOk: false, alipayOk: false });
      assert.equal(sepayOnly.payment_display_country, 'VN');
      assert.deepEqual(sepayOnly.payment_countries, ['VN']);
      assert.equal(sepayOnly.payment_country_verified, true);

      const sepayAndAlipay = resolveSellerPaymentCountry({ qrOk: true, momoOk: false, cryptoOk: false, alipayOk: true });
      assert.equal(sepayAndAlipay.payment_display_country, 'GLOBAL');
      assert.deepEqual(sepayAndAlipay.payment_countries, ['CN', 'VN']);
      assert.equal(sepayAndAlipay.payment_country_verified, true);

      const cryptoOnly = resolveSellerPaymentCountry({ qrOk: false, momoOk: false, cryptoOk: true, alipayOk: false });
      assert.equal(cryptoOnly.payment_display_country, 'GLOBAL');
      assert.deepEqual(cryptoOnly.payment_countries, ['GLOBAL']);
      assert.equal(cryptoOnly.payment_country_verified, true);

      const x402Only = resolveSellerPaymentCountry({ qrOk: false, momoOk: false, cryptoOk: false, x402Ok: true, alipayOk: false });
      assert.equal(x402Only.payment_display_country, 'GLOBAL');
      assert.deepEqual(x402Only.payment_active_gateways, ['x402']);

      const uqrThb = resolveSellerPaymentCountry({ qrOk: false, momoOk: false, cryptoOk: false, alipayOk: false, uqrCurrencies: ['THB'] });
      assert.equal(uqrThb.payment_display_country, 'TH');
      assert.deepEqual(uqrThb.payment_countries, ['TH']);
      assert.deepEqual(uqrThb.payment_active_gateways, ['uqr']);

      const uqrEur = resolveSellerPaymentCountry({ qrOk: false, momoOk: false, cryptoOk: false, alipayOk: false, uqrCurrencies: ['EUR'] });
      assert.equal(uqrEur.payment_display_country, 'EU');
      assert.deepEqual(uqrEur.payment_countries, ['EU']);

      const zeroGw = resolveSellerPaymentCountry({ qrOk: false, momoOk: false, cryptoOk: false, alipayOk: false });
      assert.equal(zeroGw.payment_display_country, null);
      assert.deepEqual(zeroGw.payment_countries, []);
      assert.equal(zeroGw.payment_country_verified, false);
      assert.deepEqual(zeroGw.payment_active_gateways, []);

      const extLink = resolveSellerPaymentCountry(
        { qrOk: true, momoOk: true, cryptoOk: true, alipayOk: true, uqrCurrencies: ['THB'] },
        { payment_country_mode: 'MANUAL', payment_country_primary: 'VN' },
        { fulfillmentMode: 'EXTERNAL_LINK' }
      );
      assert.equal(extLink.payment_display_country, null);
      assert.deepEqual(extLink.payment_countries, []);
      assert.equal(extLink.payment_country_mode, null);
      assert.equal(extLink.payment_country_verified, false);
      assert.deepEqual(extLink.payment_active_gateways, []);
    });

    // (c) MANUAL Anti-Spoof D4 hard block + Crypto forbidden + auto-fallback
    await step('(c) MANUAL: hard-block without domestic gateway, FORBID crypto verifying VN/CN, succeed when enabled, auto-fallback when disabled', () => {
      // Crypto-only MUST NOT verify VN or CN
      const cryptoSpoofVn = validateManualPaymentCountry('MANUAL', 'VN', {
        qrOk: false,
        momoOk: false,
        cryptoOk: true,
        x402Ok: true,
        alipayOk: false,
      });
      assert.equal(cryptoSpoofVn.ok, false);
      if (!cryptoSpoofVn.ok) {
        assert.equal(cryptoSpoofVn.code, 'PAYMENT_COUNTRY_GATEWAY_REQUIRED');
        assert.equal(cryptoSpoofVn.requiredCountry, 'VN');
        assert.ok(cryptoSpoofVn.suggestedGatewayHint);
      }

      const cryptoSpoofCn = validateManualPaymentCountry('MANUAL', 'CN', {
        qrOk: false,
        momoOk: false,
        cryptoOk: true,
        alipayOk: false,
      });
      assert.equal(cryptoSpoofCn.ok, false);
      if (!cryptoSpoofCn.ok) {
        assert.equal(cryptoSpoofCn.code, 'PAYMENT_COUNTRY_GATEWAY_REQUIRED');
        assert.equal(cryptoSpoofCn.requiredCountry, 'CN');
      }

      // Valid MANUAL with matching domestic gateway (SePay + Alipay -> MANUAL VN puts VN first)
      const validManualVn = validateManualPaymentCountry('MANUAL', 'VN', {
        qrOk: true,
        momoOk: false,
        cryptoOk: false,
        alipayOk: true,
      });
      assert.equal(validManualVn.ok, true);
      if (validManualVn.ok) {
        assert.equal(validManualVn.mode, 'MANUAL');
        assert.equal(validManualVn.primaryCountry, 'VN');
      }

      const manualDisplay = resolveSellerPaymentCountry(
        { qrOk: true, momoOk: false, cryptoOk: false, alipayOk: true },
        { payment_country_mode: 'MANUAL', payment_country_primary: 'VN' }
      );
      assert.equal(manualDisplay.payment_display_country, 'VN');
      assert.deepEqual(manualDisplay.payment_countries, ['VN', 'CN'], 'payment_display_country must come first');
      assert.equal(manualDisplay.payment_country_mode, 'MANUAL');
      assert.equal(manualDisplay.payment_country_verified, true);

      // Eurozone DE normalizes to EU when shop has UQR EUR
      const validEuroDe = validateManualPaymentCountry('MANUAL', 'DE', {
        qrOk: false,
        momoOk: false,
        cryptoOk: false,
        alipayOk: false,
        uqrCurrencies: ['EUR'],
      });
      assert.equal(validEuroDe.ok, true);
      if (validEuroDe.ok) {
        assert.equal(validEuroDe.primaryCountry, 'EU');
      }

      // Auto-fallback to AUTO when shop later disables VN gateway (only Alipay remains -> CN)
      const fallbackAfterDisable = resolveSellerPaymentCountry(
        { qrOk: false, momoOk: false, cryptoOk: false, alipayOk: true },
        { payment_country_mode: 'MANUAL', payment_country_primary: 'VN' }
      );
      assert.equal(fallbackAfterDisable.payment_display_country, 'CN');
      assert.equal(fallbackAfterDisable.payment_country_mode, 'AUTO');
      assert.equal(fallbackAfterDisable.payment_country_verified, true);

      // Admin lock forces AUTO even if DB still has MANUAL
      const lockedOverride = resolveSellerPaymentCountry(
        { qrOk: true, momoOk: false, cryptoOk: false, alipayOk: true },
        { payment_country_mode: 'MANUAL', payment_country_primary: 'VN', payment_country_admin_lock: 1 }
      );
      assert.equal(lockedOverride.payment_display_country, 'GLOBAL');
      assert.equal(lockedOverride.payment_country_mode, 'AUTO');
    });

    // Seed D1 fixtures for (d), (e), (f), (h), (i)
    const nowIso = new Date().toISOString();
    const adminToken = await createSignedToken(adminId, 'ADMIN', JWT_SECRET, 'admin109');
    const ownerAToken = await createSignedToken(ownerAId, 'MEMBER', JWT_SECRET, 'owner109a');
    const ownerBToken = await createSignedToken(ownerBId, 'MEMBER', JWT_SECRET, 'owner109b');
    const buyerToken = await createSignedToken(buyerId, 'MEMBER', JWT_SECRET, 'buyer109');

    const insMem = raw.prepare(
      `INSERT INTO members (id, username, full_name, email, password_hash, role, status, balance, trust_score, admin_scopes, session_token, created_at)
       VALUES (?, ?, ?, ?, 'pbkdf2_sha256$100000$salt$hash', ?, 'ACTIVE', ?, 100, ?, ?, ?)`
    );
    insMem.run(adminId, 'admin109', 'Admin 109', 'admin109@test.local', 'ADMIN', 0, '["MARKETPLACE_MANAGE","ADMIN_FULL"]', adminToken, nowIso);
    insMem.run(ownerAId, 'owner109a', 'Owner A', 'ownera109@test.local', 'MEMBER', 1000000, '[]', ownerAToken, nowIso);
    insMem.run(ownerBId, 'owner109b', 'Owner B', 'ownerb109@test.local', 'MEMBER', 1000000, '[]', ownerBToken, nowIso);
    insMem.run(buyerId, 'buyer109', 'Buyer 109', 'buyer109@test.local', 'MEMBER', 100000, '[]', buyerToken, nowIso);

    const insSeller = raw.prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
    );
    insSeller.run(sellerAId, ownerAId, 'Shop A Supplier CN', 'shop-a-109', nowIso, nowIso);
    insSeller.run(sellerBId, ownerBId, 'Shop B Reseller VN', 'shop-b-109', nowIso, nowIso);

    // Disable Platform Wallet & enable Affiliate Direct Settlement + Direct Gateways
    raw.prepare(
      `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
       VALUES ('wcg_marketplace_config_v1', ?, ?)`
    ).run(
      JSON.stringify({
        platform_wallet_enabled: false,
        affiliate_enabled: true,
        affiliate_direct_settlement_enabled: true,
        direct_sepay_global_enabled: true,
        direct_momo_global_enabled: true,
        direct_crypto_global_enabled: true,
        direct_alipay_global_enabled: true,
      }),
      nowIso
    );

    // Shop A: Alipay enabled (CN)
    raw.prepare(
      `INSERT INTO seller_alipay_config (
         seller_id, shop_id, provider_mode, app_id, private_key_encrypted, webhook_secret_encrypted,
         settlement_currency, environment, is_active, admin_locked, created_at, updated_at
       ) VALUES (?, ?, 'STRIPE_ALIPAY', '', 'enc_priv_a', 'enc_wh_a', 'CNY', 'production', 1, 0, ?, ?)`
    ).run(sellerAId, sellerAId, nowIso, nowIso);

    // Shop B: SePay enabled (VN) + Crypto enabled (for testing manual VN/GLOBAL)
    raw.prepare(
      `INSERT INTO seller_sepay_configs (
         seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder,
         payment_prefix, webhook_key_hash, webhook_key_prefix, created_at, updated_at
       ) VALUES (?, 1, 0, 'MBBank', '0987654321', 'SHOP B', 'SHPB', 'wh_hash_b', 'wh_b', ?, ?)`
    ).run(sellerBId, nowIso, nowIso);

    // Seed Store API Key (wcg_sk_*) & User AI API Key (wcg_ai_usr_*) for Owner A
    const rawStoreKey = 'wcg_sk_test109_secret_key_for_rbac_check_001';
    const storeKeyHash = await computeSha256(rawStoreKey);
    raw.prepare(
      `INSERT INTO seller_api_keys (id, seller_id, name, key_prefix, key_hash, scope, is_active, max_devices, created_at)
       VALUES ('sak_109_a', ?, 'Test Key A', 'wcg_sk_te', ?, 'FULL', 1, 5, ?)`
    ).run(sellerAId, storeKeyHash, nowIso);

    const rawUserKey = 'wcg_ai_usr_test109_personal_key_rbac_check_001';
    const userKeyHash = await computeSha256(rawUserKey);
    raw.prepare(
      `INSERT INTO user_ai_api_keys (id, member_id, name, key_prefix, key_hash, scopes, wallet_permissions, is_active, created_at)
       VALUES ('uak_109_a', ?, 'User AI Key A', 'wcg_ai_us', ?, '["full_account"]', '{}', 1, ?)`
    ).run(ownerAId, userKeyHash, nowIso);

    // Seed Supplier product (Shop A) + Reseller Affiliate listing (Shop B) + External Link product (Shop A)
    raw.prepare(
      `INSERT INTO seller_products (
         id, seller_id, game_slug, name, cover_url, description, price_core, product_type,
         industry_id, fulfillment_mode, stock_quantity, resell_enabled, resell_discount_pct,
         resell_commission_pct, status, is_paused, created_at, updated_at
       ) VALUES
         ('sp_109_sup_a', ?, 'universal-digital', 'AI Suite Pro', '/package-placeholder.svg', 'desc', 100000, 'digital', 'software_ai', 'MANUAL_SERVICE', 20, 1, 10, 10, 'APPROVED', 0, ?, ?),
         ('sp_109_ext_a', ?, 'universal-digital', 'External Deal', '/package-placeholder.svg', 'desc', 50000, 'digital', 'evouchers', 'EXTERNAL_LINK', 0, 0, 0, 0, 'APPROVED', 0, ?, ?)`
    ).run(sellerAId, nowIso, nowIso, sellerAId, nowIso, nowIso);

    raw.prepare(
      `INSERT INTO seller_affiliate_partnerships (
         id, supplier_seller_id, reseller_seller_id, status, api_key_hash, api_key_prefix, settlement_mode,
         reseller_credit_limit_vnd, open_reseller_debt_vnd, settlement_paused, created_at, updated_at
       ) VALUES ('sap_109_ab', ?, ?, 'APPROVED', 'aff_hash_109_ab', 'aff_109', 'SUPPLIER_DIRECT', 500000, 0, 0, ?, ?)`
    ).run(sellerAId, sellerBId, nowIso, nowIso);

    raw.prepare(
      `INSERT INTO seller_products (
         id, seller_id, game_slug, name, cover_url, description, price_core, product_type,
         industry_id, fulfillment_mode, stock_quantity, is_affiliate, origin_product_id, origin_seller_id,
         status, is_paused, created_at, updated_at
       ) VALUES ('sp_109_res_b', ?, 'universal-digital', 'AI Suite Pro (Reseller)', '/package-placeholder.svg', 'desc', 100000, 'digital', 'software_ai', 'MANUAL_SERVICE', 20, 1, 'sp_109_sup_a', ?, 'APPROVED', 0, ?, ?)`
    ).run(sellerBId, sellerAId, nowIso, nowIso);

    raw.prepare(
      `INSERT INTO seller_affiliate_listings (
         id, partnership_id, supplier_seller_id, reseller_seller_id, supplier_product_id, reseller_product_id,
         status, created_at, updated_at
       ) VALUES ('sal_109_ab', 'sap_109_ab', ?, ?, 'sp_109_sup_a', 'sp_109_res_b', 'ACTIVE', ?, ?)`
    ).run(sellerAId, sellerBId, nowIso, nowIso);

    // (d) SUPPLIER_DIRECT vs RESELLER_DIRECT computes flags from payeeSellerId
    await step('(d) SUPPLIER_DIRECT vs RESELLER_DIRECT computes payment flag from payeeSellerId', async () => {
      // 1. SUPPLIER_DIRECT -> Reseller's listing uses Supplier (Shop A = Alipay CN)
      const prodsSup = await loadAllStoreProductsD1(db, { skipSchemaCheck: true });
      const resProdSup = prodsSup.find((p) => p.id === 'sp_109_res_b');
      const extProd = prodsSup.find((p) => p.id === 'sp_109_ext_a');
      assert.ok(resProdSup, 'Reseller affiliate product must be loaded');
      assert.equal(resProdSup.payment_display_country, 'CN', 'SUPPLIER_DIRECT must compute flag from Supplier (Shop A -> CN)');
      assert.deepEqual(resProdSup.payment_countries, ['CN']);
      assert.equal(resProdSup.canonical_category, 'ai-tools', 'software_ai must normalize to ai-tools');
      assert.ok(extProd, 'External link product must be loaded');
      assert.equal(extProd.payment_display_country, null, 'EXTERNAL_LINK must emit null payment_display_country');
      assert.equal(extProd.canonical_category, 'vouchers-cards', 'evouchers must normalize to vouchers-cards');

      // Check /api/stores/:slug for Shop B with product_id=sp_109_res_b
      const storeSupRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/stores/shop-b-109?product_id=sp_109_res_b`, { method: 'GET' }),
        env,
        ctx
      );
      assert.equal(storeSupRes.status, 200);
      const storeSupJson: any = await storeSupRes.json();
      assert.equal(storeSupJson.store.payment_display_country, 'CN');
      assert.equal(storeSupJson.store.affiliate_listing_gateways['sp_109_res_b'].payment_display_country, 'CN');

      // 2. Switch partnership to RESELLER_DIRECT -> Reseller's listing uses Reseller (Shop B = SePay VN)
      raw.prepare("UPDATE seller_affiliate_partnerships SET settlement_mode = 'RESELLER_DIRECT' WHERE id = 'sap_109_ab'").run();
      const prodsRes = await loadAllStoreProductsD1(db, { skipSchemaCheck: true });
      const resProdRes = prodsRes.find((p) => p.id === 'sp_109_res_b');
      assert.equal(resProdRes.payment_display_country, 'VN', 'RESELLER_DIRECT must compute flag from Reseller (Shop B -> VN)');
      assert.deepEqual(resProdRes.payment_countries, ['VN']);

      const storeResRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/stores/shop-b-109?product_id=sp_109_res_b`, { method: 'GET' }),
        env,
        ctx
      );
      assert.equal(storeResRes.status, 200);
      const storeResJson: any = await storeResRes.json();
      assert.equal(storeResJson.store.payment_display_country, 'VN');
      assert.equal(storeResJson.store.affiliate_listing_gateways['sp_109_res_b'].payment_display_country, 'VN');
    });

    // (e) GET/PUT /api/seller/payment-country RBAC, Auth-before-Lock, Anti-Spoof, D1 Update + Epoch Bump
    await step('(e) /api/seller/payment-country: 401 unauth, 403 API keys, auth BEFORE admin_lock, 400 spoof block, 200 update + epoch bump', async () => {
      // Pre-lock Shop A to prove Auth 401/403 runs BEFORE admin_lock 403 PAYMENT_COUNTRY_LOCKED_BY_ADMIN
      raw.prepare("UPDATE sellers SET payment_country_admin_lock = 1, payment_country_lock_reason = 'Pre-lock test' WHERE id = ?").run(sellerAId);

      // 1. Unauthenticated -> 401
      const unauthPut = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'MANUAL', primary_country: 'CN' }),
        }),
        env,
        ctx
      );
      assert.equal(unauthPut.status, 401, 'Unauthenticated PUT must return 401 BEFORE admin_lock');

      // 2. wcg_sk_* Store API Key -> 403 INTERACTIVE_SESSION_REQUIRED (NOT PAYMENT_COUNTRY_LOCKED_BY_ADMIN)
      const skPut = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Store-Key': rawStoreKey },
          body: JSON.stringify({ mode: 'MANUAL', primary_country: 'CN' }),
        }),
        env,
        ctx
      );
      assert.equal(skPut.status, 403);
      const skJson: any = await skPut.json();
      assert.equal(skJson.code, 'INTERACTIVE_SESSION_REQUIRED', 'wcg_sk_* must fail auth BEFORE admin_lock');

      // 3. wcg_ai_usr_* User API Key -> 403 INTERACTIVE_SESSION_REQUIRED
      const uakPut = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${rawUserKey}` },
          body: JSON.stringify({ mode: 'MANUAL', primary_country: 'CN' }),
        }),
        env,
        ctx
      );
      assert.equal(uakPut.status, 403);
      const uakJson: any = await uakPut.json();
      assert.equal(uakJson.code, 'INTERACTIVE_SESSION_REQUIRED', 'wcg_ai_usr_* must fail auth BEFORE admin_lock');

      // 4. Valid OWNER session while locked -> 403 PAYMENT_COUNTRY_LOCKED_BY_ADMIN
      const lockedPut = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({ mode: 'MANUAL', primary_country: 'CN' }),
        }),
        env,
        ctx
      );
      assert.equal(lockedPut.status, 403);
      const lockedJson: any = await lockedPut.json();
      assert.equal(lockedJson.code, 'PAYMENT_COUNTRY_LOCKED_BY_ADMIN');

      // Unlock Shop A so OWNER can test GET + Anti-Spoof + valid PUT
      raw.prepare('UPDATE sellers SET payment_country_admin_lock = 0, payment_country_lock_reason = NULL WHERE id = ?').run(sellerAId);

      // 5. GET /api/seller/payment-country
      const getRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${ownerAToken}` },
        }),
        env,
        ctx
      );
      assert.equal(getRes.status, 200);
      const getJson: any = await getRes.json();
      assert.equal(getJson.resolved.payment_display_country, 'CN');
      assert.deepEqual(getJson.active_domestic_countries, ['CN']);
      assert.ok(Array.isArray(getJson.supported_countries) && getJson.supported_countries.length === 23);

      // 6. Anti-spoof: Shop A only has Alipay (CN), trying MANUAL VN -> 400 PAYMENT_COUNTRY_GATEWAY_REQUIRED
      const spoofPut = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({ mode: 'MANUAL', primary_country: 'VN' }),
        }),
        env,
        ctx
      );
      assert.equal(spoofPut.status, 400);
      const spoofJson: any = await spoofPut.json();
      assert.equal(spoofJson.code, 'PAYMENT_COUNTRY_GATEWAY_REQUIRED');
      assert.equal(spoofJson.error, 'PAYMENT_COUNTRY_GATEWAY_REQUIRED');
      assert.equal(spoofJson.requiredCountry, 'VN');
      assert.ok(spoofJson.suggestedGatewayHint);

      // 7. Valid OWNER update to MANUAL CN -> 200, updates D1, writes audit log, bumps catalog epoch
      const epochBefore = await getCatalogEpoch(db, { bypassMicroCache: true });
      const okPut = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/payment-country`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({ mode: 'MANUAL', primary_country: 'CN' }),
        }),
        env,
        ctx
      );
      assert.equal(okPut.status, 200);
      const okJson: any = await okPut.json();
      assert.equal(okJson.prefs.mode, 'MANUAL');
      assert.equal(okJson.prefs.primary, 'CN');
      assert.equal(okJson.resolved.payment_display_country, 'CN');

      const epochAfter = await getCatalogEpoch(db, { bypassMicroCache: true });
      assert.notEqual(epochAfter, epochBefore, 'PUT /api/seller/payment-country must bump catalog epoch');

      const sellerRow = raw.prepare('SELECT payment_country_mode, payment_country_primary FROM sellers WHERE id = ?').get(sellerAId) as any;
      assert.equal(sellerRow.payment_country_mode, 'MANUAL');
      assert.equal(sellerRow.payment_country_primary, 'CN');

      const auditRow = raw
        .prepare("SELECT action FROM security_logs WHERE target_id = ? AND action = 'SELLER_PAYMENT_COUNTRY_UPDATED' ORDER BY id DESC LIMIT 1")
        .get(sellerAId) as any;
      assert.ok(auditRow, 'Audit log SELLER_PAYMENT_COUNTRY_UPDATED must be written to security_logs');
    });

    // (f) POST /api/admin/sellers/:id/payment-country-lock
    await step('(f) POST /api/admin/sellers/:id/payment-country-lock: 401 unauth, 403 non-admin, admin locks + resets to AUTO + bumps epoch', async () => {
      const unauthAdmin = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/admin/sellers/${sellerAId}/payment-country-lock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locked: true, reason: 'Unauth test' }),
        }),
        env,
        ctx
      );
      assert.equal(unauthAdmin.status, 401);

      const nonAdmin = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/admin/sellers/${sellerAId}/payment-country-lock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ locked: true, reason: 'Non-admin test' }),
        }),
        env,
        ctx
      );
      assert.ok(nonAdmin.status === 401 || nonAdmin.status === 403, `Non-admin must be rejected with 401/403, got ${nonAdmin.status}`);

      const epochBefore = await getCatalogEpoch(db, { bypassMicroCache: true });
      const lockRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/admin/sellers/${sellerAId}/payment-country-lock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ locked: true, reason: 'Flag policy compliance', resetToAuto: true }),
        }),
        env,
        ctx
      );
      assert.equal(lockRes.status, 200);
      const lockJson: any = await lockRes.json();
      assert.equal(lockJson.locked, true);
      assert.equal(lockJson.prefs.mode, 'AUTO');
      assert.equal(lockJson.prefs.primary, null);
      assert.equal(lockJson.prefs.admin_lock, true);

      const epochAfter = await getCatalogEpoch(db, { bypassMicroCache: true });
      assert.notEqual(epochAfter, epochBefore, 'Admin lock must bump catalog epoch');

      const dbRow = raw
        .prepare('SELECT payment_country_mode, payment_country_primary, payment_country_admin_lock, payment_country_lock_reason FROM sellers WHERE id = ?')
        .get(sellerAId) as any;
      assert.equal(dbRow.payment_country_admin_lock, 1);
      assert.equal(dbRow.payment_country_lock_reason, 'Flag policy compliance');
      assert.equal(dbRow.payment_country_mode, 'AUTO');
      assert.equal(dbRow.payment_country_primary, null);

      const auditLock = raw
        .prepare("SELECT action FROM security_logs WHERE target_id = ? AND action = 'ADMIN_SELLER_PAYMENT_COUNTRY_LOCKED' ORDER BY id DESC LIMIT 1")
        .get(sellerAId) as any;
      assert.ok(auditLock, 'Admin lock must record ADMIN_SELLER_PAYMENT_COUNTRY_LOCKED in security_logs');
    });

    // (g) EUROZONE_ISO_SET & resolveSafeGeoCountry sanitization
    await step('(g) EUROZONE_ISO_SET (DE, FR, IT, BG -> EU) & resolveSafeGeoCountry strips XX, T1, malformed headers', () => {
      for (const iso of ['DE', 'FR', 'IT', 'BG', 'ES', 'NL']) {
        assert.ok(EUROZONE_ISO_SET.has(iso), `${iso} must be in EUROZONE_ISO_SET`);
        assert.equal(mapEurozoneCountry(iso), 'EU');
        const g = resolveSafeGeoCountry(new Request(`${ORIGIN}/en/`, { headers: { 'CF-IPCountry': iso } }));
        assert.deepEqual(g, { country: iso, paymentCountry: 'EU' });
      }
      assert.deepEqual(
        resolveSafeGeoCountry(new Request(`${ORIGIN}/en/`, { headers: { 'CF-IPCountry': 'VN' } })),
        { country: 'VN', paymentCountry: 'VN' }
      );
      for (const bad of ['XX', 'T1', 'xx', 't1', 'USA', '12', '<script>', 'V', '']) {
        const g = resolveSafeGeoCountry(new Request(`${ORIGIN}/en/`, { headers: bad ? { 'CF-IPCountry': bad } : {} }));
        assert.deepEqual(g, { country: null, paymentCountry: null }, `Bad CF-IPCountry "${bad}" must normalize to null`);
      }
      const inline = buildWcgGeoInlineScript({ country: 'DE', paymentCountry: 'EU' });
      assert.equal(inline, 'window.__WCG_GEO__={"country":"DE","paymentCountry":"EU"};');
    });

    // (h) SSR HTML injects window.__WCG_GEO__ with anti-poisoning headers AND /api/sync-lite NEVER leaks CF-IPCountry
    await step('(h) SSR HTML injects window.__WCG_GEO__ + private/no-store/Vary AND /api/sync-lite never leaks CF-IPCountry', async () => {
      const ssrDeRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/en/`, {
          method: 'GET',
          headers: { Accept: 'text/html', 'CF-IPCountry': 'DE' },
        }),
        env,
        ctx
      );
      assert.equal(ssrDeRes.status, 200);
      assert.equal(ssrDeRes.headers.get('Cache-Control'), 'private, no-cache');
      assert.equal(ssrDeRes.headers.get('CDN-Cache-Control'), 'no-store');
      assert.equal(ssrDeRes.headers.get('Vary'), 'CF-IPCountry, Cookie');
      const ssrDeHtml = await ssrDeRes.text();
      assert.ok(
        ssrDeHtml.includes('window.__WCG_GEO__={"country":"DE","paymentCountry":"EU"};'),
        'SSR HTML must inject window.__WCG_GEO__ for DE -> EU'
      );

      const ssrBadRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/en/`, {
          method: 'GET',
          headers: { Accept: 'text/html', 'CF-IPCountry': 'T1' },
        }),
        env,
        ctx
      );
      assert.equal(ssrBadRes.status, 200);
      const ssrBadHtml = await ssrBadRes.text();
      assert.ok(
        ssrBadHtml.includes('window.__WCG_GEO__={"country":null,"paymentCountry":null};'),
        'SSR HTML must strip T1 to null'
      );

      // P0 regression: Second SSR cache block (/news/<slug>) MUST also shard by ?__geo= & never serve public s-maxage with __WCG_GEO__
      const mockCacheMap = new Map<string, Response>();
      const prevCaches = (globalThis as any).caches;
      (globalThis as any).caches = {
        default: {
          match: async (req: Request) => {
            const hit = mockCacheMap.get(req.url);
            return hit ? hit.clone() : undefined;
          },
          put: async (req: Request, res: Response) => {
            mockCacheMap.set(req.url, res.clone());
          },
          delete: async (req: Request) => mockCacheMap.delete(req.url),
        },
      };
      const bgTasks: Promise<unknown>[] = [];
      const testCtx: any = { waitUntil: (p: Promise<unknown>) => { bgTasks.push(Promise.resolve(p)); } };
      try {
        const newsDe1 = await workerEntry.fetch(
          new Request(`${ORIGIN}/news/test-article`, { method: 'GET', headers: { Accept: 'text/html', 'CF-IPCountry': 'DE' } }),
          env,
          testCtx
        );
        assert.equal(newsDe1.status, 200);
        assert.equal(newsDe1.headers.get('Cache-Control'), 'private, no-cache');
        assert.equal(newsDe1.headers.get('CDN-Cache-Control'), 'no-store');
        assert.equal(newsDe1.headers.get('Vary'), 'CF-IPCountry, Cookie');
        assert.ok((await newsDe1.text()).includes('window.__WCG_GEO__={"country":"DE","paymentCountry":"EU"};'));
        await Promise.all(bgTasks.splice(0));

        // Second hit for DE -> HIT with private, no-cache & no-store
        const newsDeHit = await workerEntry.fetch(
          new Request(`${ORIGIN}/news/test-article`, { method: 'GET', headers: { Accept: 'text/html', 'CF-IPCountry': 'DE' } }),
          env,
          testCtx
        );
        assert.equal(newsDeHit.headers.get('X-Edge-Cache'), 'HIT');
        assert.equal(newsDeHit.headers.get('Cache-Control'), 'private, no-cache');
        assert.equal(newsDeHit.headers.get('CDN-Cache-Control'), 'no-store');
        assert.ok((await newsDeHit.text()).includes('window.__WCG_GEO__={"country":"DE","paymentCountry":"EU"};'));

        // Cross-country VN request (with lang pref cookie so it renders HTML rather than 302 redirecting) MUST NOT get DE's cached HTML!
        const newsVn = await workerEntry.fetch(
          new Request(`${ORIGIN}/news/test-article`, { method: 'GET', headers: { Accept: 'text/html', Cookie: 'pine_lang_pref=en', 'CF-IPCountry': 'VN' } }),
          env,
          testCtx
        );
        assert.equal(newsVn.status, 200);
        assert.equal(newsVn.headers.get('Cache-Control'), 'private, no-cache');
        assert.equal(newsVn.headers.get('CDN-Cache-Control'), 'no-store');
        assert.ok((await newsVn.text()).includes('window.__WCG_GEO__={"country":"VN","paymentCountry":"VN"};'));
      } finally {
        (globalThis as any).caches = prevCaches;
      }

      // /api/sync-lite MUST pass through payment-country fields on products & NEVER leak buyer CF-IPCountry
      const syncLiteRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/sync-lite?nocache=1`, {
          method: 'GET',
          headers: { 'CF-IPCountry': 'DE' },
        }),
        env,
        ctx
      );
      assert.equal(syncLiteRes.status, 200);
      const syncRawText = await syncLiteRes.text();
      assert.ok(!syncRawText.includes('__WCG_GEO__'), '/api/sync-lite must never include __WCG_GEO__');
      assert.ok(!syncRawText.includes('"DE"'), '/api/sync-lite must never leak buyer CF-IPCountry DE');
      const syncJson: any = JSON.parse(syncRawText);
      assert.equal(syncJson.geo, undefined);
      assert.equal(syncJson.buyer_country, undefined);
      const supProd = (syncJson.storeProducts || []).find((p: any) => p.id === 'sp_109_sup_a');
      assert.ok(supProd, 'sp_109_sup_a must be present in /api/sync-lite');
      assert.equal(supProd.canonical_category, 'ai-tools');
      assert.equal(supProd.payment_display_country, 'CN');
      assert.deepEqual(supProd.payment_countries, ['CN']);
      assert.equal(supProd.payment_country_mode, 'AUTO');
      assert.equal(supProd.payment_country_verified, true);
      assert.deepEqual(supProd.payment_active_gateways, ['alipay']);
    });

    // (i) 10 Digital Categories SSOT + LEGACY_CATEGORY_ALIAS_MAP + Seller Product Create/Update
    await step('(i) LEGACY_CATEGORY_ALIAS_MAP maps all legacy categories to 10 canonical slugs & seller products API accepts canonical + legacy + physical', async () => {
      assert.equal(DIGITAL_CATEGORY_SLUGS.length, 10);
      const legacyExpectations: Record<string, string> = {
        software_ai: 'ai-tools',
        accounts_keys: 'software-keys',
        agent_consumables: 'agent-resources',
        evouchers: 'vouchers-cards',
        voucher_ticket: 'vouchers-cards',
        gaming: 'vouchers-cards',
        entertainment: 'tickets-vip',
        services: 'other-digital',
        digital_service: 'other-digital',
        other: 'other-digital',
      };
      for (const [legacy, expected] of Object.entries(legacyExpectations)) {
        assert.equal(LEGACY_CATEGORY_ALIAS_MAP[legacy], expected, `LEGACY_CATEGORY_ALIAS_MAP[${legacy}]`);
        assert.equal(resolveCanonicalDigitalCategory(legacy), expected);
        assert.ok(isCanonicalDigitalCategory(expected));
      }
      assert.equal(resolveCanonicalProductCategory('fashion', 'physical'), 'fashion');
      assert.equal(resolveCanonicalProductCategory('home_living', 'physical'), 'home_living');
      assert.equal(resolveCanonicalProductCategory('food_grocery', 'physical'), 'food_grocery');
      assert.equal(resolveCanonicalProductCategory('other', 'physical'), 'other');
      assert.equal(doesProductMatchDigitalCategory({ product_type: 'physical', industry_id: 'home_living', category: 'home_living' }, 'other-digital'), false);
      assert.equal(doesProductMatchDigitalCategory({ product_type: 'physical', industry_id: 'food_grocery', category: 'food_grocery' }, 'other-digital'), false);
      assert.equal(doesProductMatchDigitalCategory({ product_type: 'physical', industry_id: 'other', category: 'other' }, 'other-digital'), false);
      assert.equal(doesProductMatchDigitalCategory({ product_type: 'physical', industry_id: 'home_living', category: 'home_living' }, 'all'), true);

      // Create digital product with canonical slug 'code-templates'
      const createCanonRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            name: '__TEST_VERIFY__ Automation Bot Script',
            price_core: 99000,
            product_type: 'digital',
            industry_id: 'code-templates',
            description: 'Clean TypeScript bot source template for automated tasks.',
          }),
        }),
        env,
        ctx
      );
      assert.equal(createCanonRes.status, 201);
      const createCanonJson: any = await createCanonRes.json();
      assert.equal(createCanonJson.product.industry_id, 'code-templates');
      assert.equal(createCanonJson.product.canonical_category, 'code-templates');

      // Create digital product with legacy alias 'accounts_keys' -> normalized to 'software-keys'
      const createLegacyRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            name: '__TEST_VERIFY__ IDE License Key',
            price_core: 150000,
            product_type: 'digital',
            industry_id: 'accounts_keys',
            description: 'Genuine annual software license activation key.',
          }),
        }),
        env,
        ctx
      );
      assert.equal(createLegacyRes.status, 201);
      const createLegacyJson: any = await createLegacyRes.json();
      assert.equal(createLegacyJson.product.industry_id, 'software-keys');
      assert.equal(createLegacyJson.product.canonical_category, 'software-keys');

      // Update product with canonical slug 'design-media'
      const updateRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/products/${createLegacyJson.product_id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            name: '__TEST_VERIFY__ UI Kit & Figma Pack',
            price_core: 150000,
            product_type: 'digital',
            industry_id: 'design-media',
            description: 'Complete design system templates and icon packs.',
          }),
        }),
        env,
        ctx
      );
      assert.equal(updateRes.status, 200);
      const updateJson: any = await updateRes.json();
      assert.equal(updateJson.industry_id, 'design-media');
      assert.equal(updateJson.canonical_category, 'design-media');

      // Physical product creation remains intact ('fashion')
      const createPhysRes = await workerEntry.fetch(
        new Request(`${ORIGIN}/api/seller/products`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
          body: JSON.stringify({
            name: '__TEST_VERIFY__ Cotton Jacket',
            price_core: 250000,
            product_type: 'physical',
            industry_id: 'fashion',
            weight_grams: 500,
            warehouse_address: 'Ho Chi Minh City',
            stock_quantity: 10,
            description: 'High quality physical jacket for test verification.',
          }),
        }),
        env,
        ctx
      );
      assert.equal(createPhysRes.status, 201);
      const createPhysJson: any = await createPhysRes.json();
      assert.equal(createPhysJson.product.product_type, 'physical');
      assert.equal(createPhysJson.product.industry_id, 'fashion');
    });

    await Promise.allSettled(waitUntilTasks);
    console.log(`\nALL ${passed} TESTS PASSED — Suite #109 (10 Digital Categories + Payment Country Flags)`);
  } finally {
    await Promise.allSettled(waitUntilTasks);
    resetSyncLiteInFlightForTests();
    resetCatalogEpochMicroCacheForTests();
    resetOrderEpochCoalesceStateForTests();
    raw.close();
  }
}

run().catch((err) => {
  console.error('Suite #109 FAILED:', err);
  process.exit(1);
});
