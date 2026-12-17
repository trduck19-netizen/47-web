/**
 * Suite #77: Platform Wallet Fail-Closed Kill-Switch & Go-Live P0/P1 Consolidation (T1..T10)
 * Verifies Contracts 1-7 + Go-Live P0-1/P0-2/P0-3 + Sitemap + Sync-Lite against real SQLite D1 Production Schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';

function serializeBatchDb<T extends { batch: (stmts: any[]) => Promise<any> }>(db: T): T {
  let batchQueue: Promise<unknown> = Promise.resolve();
  return {
    ...db,
    prepare: db.prepare.bind(db),
    exec: (db as any).exec?.bind(db),
    batch(stmts: any[]) {
      const run = batchQueue.then(() => db.batch(stmts));
      batchQueue = run.catch(() => {});
      return run;
    },
  };
}
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256, executeApproveReward } from '../../functions/services/mission_service';
import {
  DEFAULT_MARKETPLACE_CONFIG,
  assertAffiliateOperational,
  assertPlatformWalletEnabled,
  getEffectiveDirectSepayFeePct,
  isAffiliateDirectSettlementEnabled,
  readPlatformWalletEnabledStrict,
} from '../../functions/services/marketplace_service';
import { getCatalogEpoch } from '../../functions/services/cache_service';
import {
  settleDailyAuctions,
  syncOosPauseAndAutoRenew,
} from '../../functions/services/sponsored_slots_service';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_service';
import { autoReleaseDueEscrow, resolveAdminDispute } from '../../functions/services/escrow_service';
import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import {
  evaluateSellerQrEligibility,
  hashSecretSha256,
  settleDirectSepayTransfer,
} from '../../functions/services/seller_sepay_service';
import { processSellerTelegramUpdate } from '../../functions/services/seller_telegram_bot_service';
import { createDigitalBundleQuote } from '../../functions/services/digital_bundle_service';
import { evaluateAndSweepBillingState } from '../../functions/services/billing_service';

import workerEntry from '../../functions/_worker';
import * as sellerConfigApi from '../../functions/api/admin/seller-config';
import * as brandApi from '../../functions/api/brand';
import * as syncLiteApi from '../../functions/api/sync-lite';
import * as portalConfigApi from '../../functions/api/seller/portal-config';
import * as sellerIndexApi from '../../functions/api/seller/index';
import * as sellerBillingApi from '../../functions/api/seller/billing/index';
import * as ordersCreateApi from '../../functions/api/orders/create';
import * as ordersCreateQrApi from '../../functions/api/orders/create-qr';
import * as sellerOrdersSingleApi from '../../functions/api/seller-orders/index';
import * as sellerOrdersMultiApi from '../../functions/api/seller-orders/multi';
import * as sellerOrdersMultiIdApi from '../../functions/api/seller-orders/multi/[id]';
import * as gatewayInitApi from '../../functions/api/seller-orders/multi/[id]/gateway-init';
import * as payCoreApi from '../../functions/api/seller-orders/multi/[id]/pay-core';
import * as sepayWebhookApi from '../../functions/api/webhooks/sepay';
import * as syncApi from '../../functions/api/sync';
import * as storeManageApi from '../../functions/api/store/manage';
import { handleSponsoredRequest } from '../../functions/api/sponsored/_router';
import { handleAdminSponsoredRequest } from '../../functions/api/admin/sponsored/[[path]]';
import * as affListingsApi from '../../functions/api/seller/affiliate/listings/index';
import * as affListingIdApi from '../../functions/api/seller/affiliate/listings/[id]';
import * as affRequestsApi from '../../functions/api/seller/affiliate/requests';
import * as affApproveApi from '../../functions/api/seller/affiliate/requests/[id]/approve';
import * as dealConfigApi from '../../functions/api/deal-hunter/config';
import * as dealResolveApi from '../../functions/api/deal-hunter/resolve';
import * as dealMyCashbackApi from '../../functions/api/deal-hunter/my-cashback';
import * as missionsIndexApi from '../../functions/api/missions/index';
import * as missionDetailApi from '../../functions/api/missions/[id]';
import * as missionSubmitApi from '../../functions/api/missions/submit';
import * as missionSubsApi from '../../functions/api/missions/submissions';
import * as sellerLinkApi from '../../functions/api/telegram/seller-link';
import * as sellerBotApi from '../../functions/api/seller/telegram-bot/index';
import * as resolveReportApi from '../../functions/api/seller/orders/[id]/resolve-report';
import * as payDebtApi from '../../functions/api/seller/sepay/pay-debt';
import * as loginApi from '../../functions/api/auth/login';
import * as resetPasswordApi from '../../functions/api/auth/reset-password';
import * as verifyEmailApi from '../../functions/api/auth/verify-email';

const TEST_JWT_SECRET = 'synthetic_wallet_gate_jwt_secret_00001';
const TEST_PEPPER = 'synthetic_wallet_gate_pepper_00001';
const TEST_PEPPER_SALT = 'synthetic_wallet_gate_salt_0000001';
const TEST_MASTER_KEY = 'synthetic_wallet_gate_master_key_0001';
const TEST_CODE_KEY = 'synthetic_wallet_gate_code_key_000001';
const TEST_SEPAY_KEY = 'synthetic_wallet_gate_sepay_key_0001';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function makeReq(url: string, method: string, token?: string, body?: any, extraHeaders: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function setPlatformWalletFlag(sqlite: any, enabled: boolean | undefined, extra: Record<string, any> = {}) {
  const row = sqlite
    .prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1' LIMIT 1")
    .get() as { value?: string } | undefined;
  let current: Record<string, any> = {
    ...DEFAULT_MARKETPLACE_CONFIG,
    ...extra,
  };
  if (row?.value) {
    try {
      current = { ...current, ...JSON.parse(row.value), ...extra };
    } catch {}
  }
  if (enabled === undefined) {
    delete current.platform_wallet_enabled;
  } else {
    current.platform_wallet_enabled = enabled;
  }
  sqlite
    .prepare(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('wcg_marketplace_config_v1', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .run(JSON.stringify(current));
}

async function main() {
  console.log('=== Suite #77: Platform Wallet Kill-Switch & Go-Live P0/P1 Consolidation (T1..T10) ===');
  const { db: rawD1, raw: sqlite } = createProdSchemaD1Harness();
  const db = serializeBatchDb(rawD1 as any) as unknown as D1Database;
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    PASSWORD_PEPPER: TEST_PEPPER,
    PEPPER_SALT: TEST_PEPPER_SALT,
    ADMIN_API_KEY: TEST_MASTER_KEY,
    SYNC_SECRET: TEST_MASTER_KEY,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    SEPAY_API_KEY: TEST_SEPAY_KEY,
  };

  // Ensure deal hunter schema exists without touching marketplace kill-switch
  await dealConfigApi.onRequestGet({
    request: new Request('https://universal-mall-shop.pages.dev/api/deal-hunter/config'),
    env,
  } as any);

  const superToken = await createSignedToken('usr_wg_super', TEST_JWT_SECRET);
  const adminToken = await createSignedToken('usr_wg_admin', TEST_JWT_SECRET);
  const buyerToken = await createSignedToken('usr_wg_buyer', TEST_JWT_SECRET);
  const seller1Token = await createSignedToken('usr_wg_s1', TEST_JWT_SECRET);
  const seller2Token = await createSignedToken('usr_wg_s2', TEST_JWT_SECRET);
  const seller3Token = await createSignedToken('usr_wg_s3', TEST_JWT_SECRET);
  const seller4Token = await createSignedToken('usr_wg_s4', TEST_JWT_SECRET);
  const pwHash = await hashPasswordPBKDF2('WalletGatePass!99', 'wg_salt_0001', TEST_PEPPER);

  const insMember = sqlite.prepare(
    `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, email_verified, trust_score, password_hash, session_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, 1, 100, ?, ?, datetime('now'))`
  );
  insMember.run('usr_wg_super', 'wg_super', 'Super Admin', 'Super Admin', 'super@wg.local', 'SUPER_ADMIN', 1000000, pwHash, superToken);
  insMember.run('usr_wg_admin', 'wg_admin', 'Regular Admin', 'Regular Admin', 'admin@wg.local', 'ADMIN', 0, pwHash, adminToken);
  insMember.run('usr_wg_buyer', 'wg_buyer', 'Buyer Test', 'Buyer Test', 'buyer@wg.local', 'MEMBER', 500000, pwHash, buyerToken);
  insMember.run('usr_wg_s1', 'wg_s1', 'Seller One', 'Seller One', 's1@wg.local', 'MEMBER', 500000, pwHash, seller1Token);
  insMember.run('usr_wg_s2', 'wg_s2', 'Seller Two', 'Seller Two', 's2@wg.local', 'MEMBER', 500000, pwHash, seller2Token);
  insMember.run('usr_wg_s3', 'wg_s3', 'Seller Three', 'Seller Three', 's3@wg.local', 'MEMBER', 500000, pwHash, seller3Token);
  insMember.run('usr_wg_s4', 'wg_s4', 'Seller Four', 'Seller Four', 's4@wg.local', 'MEMBER', 500000, pwHash, seller4Token);

  // Scoped STORE_FULL + MARKETPLACE_MANAGE non-SUPER_ADMIN key
  const scopedKeyRaw = 'wcg_wg_scoped_admin_key_00000000000000001';
  const scopedKeyHash = await computeSha256(scopedKeyRaw);
  sqlite
    .prepare(
      `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
       VALUES ('key_wg_scoped', 'Scoped Admin', ?, 'wcg_wg_sc••••', 'STORE_FULL,MARKETPLACE_MANAGE', '', 1, datetime('now'))`
    )
    .run(scopedKeyHash);

  // Seed sellers: sel_qr (VietQR active), sel_momo (MoMo only), sel_none (neither), sel_sup (supplier)
  const insSeller = sqlite.prepare(
    `INSERT INTO sellers (id, owner_member_id, name, slug, status, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'ACTIVE', datetime('now', '+30 days'), datetime('now'), datetime('now'))`
  );
  insSeller.run('sel_qr', 'usr_wg_s1', 'Shop QR', 'shop-qr');
  insSeller.run('sel_momo', 'usr_wg_s2', 'Shop MoMo', 'shop-momo');
  insSeller.run('sel_none', 'usr_wg_s3', 'Shop None', 'shop-none');
  insSeller.run('sel_sup', 'usr_wg_s4', 'Shop Supplier', 'shop-sup');

  const sepayHash = await hashSecretSha256('whk_test_qr_secret');
  sqlite
    .prepare(
      `INSERT INTO seller_sepay_configs (seller_id, is_enabled, bank_name, account_number, account_holder, payment_prefix, webhook_key_hash, fee_debt_core)
       VALUES ('sel_qr', 1, 'MBBank', '0901234567', 'SHOP QR', 'SQR', ?, 600000)`
    )
    .run(sepayHash);

  // MoMo config for sel_momo with dummy credentials (real columns from schema/d1_prod_schema.sql)
  sqlite
    .prepare(
      `INSERT INTO seller_momo_config (seller_id, shop_id, partner_code, access_key_encrypted, secret_key_encrypted, is_active, admin_locked, updated_at)
       VALUES ('sel_momo', 'shop_momo_01', 'MOMOTEST', 'bad_cipher_access', 'bad_cipher_secret', 1, 0, datetime('now'))`
    )
    .run();

  // Products
  const insProd = sqlite.prepare(
    `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, status, stock_quantity, is_affiliate, origin_product_id, origin_seller_id, created_at, updated_at)
     VALUES (?, ?, 'lien-quan-mobile', ?, '/game_icons/placeholder.webp', ?, ?, ?, 'APPROVED', 20, ?, ?, ?, datetime('now'), datetime('now'))`
  );
  insProd.run('prod_qr', 'sel_qr', 'San pham QR', 50000, 'physical', 'SHIPPING', 0, null, null);
  insProd.run('prod_tg_dig', 'sel_qr', 'Ma So Telegram', 50000, 'digital', 'AUTO_VAULT', 0, null, null);
  insProd.run('prod_tg_dig_2', 'sel_qr', 'Ma So Combo 2', 50000, 'digital', 'AUTO_VAULT', 0, null, null);
  insProd.run('prod_momo', 'sel_momo', 'San pham MoMo', 50000, 'physical', 'SHIPPING', 0, null, null);
  insProd.run('prod_none', 'sel_none', 'San pham Khong Cong', 50000, 'physical', 'SHIPPING', 0, null, null);
  insProd.run('prod_aff', 'sel_qr', 'San pham Lien Shop', 60000, 'physical', 'SHIPPING', 1, 'prod_momo', 'sel_sup');

  const insCode = sqlite.prepare(
    `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at)
     VALUES (?, 'sel_qr', ?, ?, 'IN_STOCK', datetime('now'))`
  );
  insCode.run('sc_tg_1', 'prod_tg_dig', 'enc_dummy_tg_code_1');
  insCode.run('sc_tg_2', 'prod_tg_dig', 'enc_dummy_tg_code_2');
  insCode.run('sc_tg_3', 'prod_tg_dig', 'enc_dummy_tg_code_3');
  insCode.run('sc_tg2_1', 'prod_tg_dig_2', 'enc_dummy_tg2_code_1');
  insCode.run('sc_tg2_2', 'prod_tg_dig_2', 'enc_dummy_tg2_code_2');

  // ── T1: Default-OFF, Fail-Closed Reader, Migration 0090, SUPER_ADMIN RBAC, Epoch Bump, Brand/Sync-Lite/Seller Sync ──
  await step('T1: Fail-closed reader (UNINITIALIZED/CORRUPT_DATA/READ_ERROR), 0090 idempotency, SUPER_ADMIN RBAC, epoch bump & sync', async () => {
    assert.equal(DEFAULT_MARKETPLACE_CONFIG.platform_wallet_enabled, false);
    assert.deepEqual(DEFAULT_MARKETPLACE_CONFIG.test_seller_ids, []);

    const rUninit = await readPlatformWalletEnabledStrict(db);
    assert.equal(rUninit.status, 'UNINITIALIZED');
    assert.equal(rUninit.enabled, false);

    sqlite.prepare("INSERT INTO system_settings (key, value) VALUES ('wcg_marketplace_config_v1', '{bad-json')").run();
    const rCorrupt = await readPlatformWalletEnabledStrict(db);
    assert.equal(rCorrupt.ok, false);
    assert.equal(rCorrupt.status, 'CORRUPT_DATA');
    assert.equal(rCorrupt.enabled, false);

    const brokenDb: any = {
      prepare: () => ({
        first: async () => {
          throw new Error('D1 read timeout');
        },
      }),
    };
    const rErr = await readPlatformWalletEnabledStrict(brokenDb);
    assert.equal(rErr.ok, false);
    assert.equal(rErr.status, 'READ_ERROR');
    assert.equal(rErr.enabled, false);

    // String "true" must fail-closed to false
    sqlite.prepare("UPDATE system_settings SET value = '{\"platform_wallet_enabled\":\"true\"}' WHERE key = 'wcg_marketplace_config_v1'").run();
    const rStr = await readPlatformWalletEnabledStrict(db);
    assert.equal(rStr.status, 'OK');
    assert.equal(rStr.enabled, false);

    const res503 = await assertPlatformWalletEnabled(db, { 'Access-Control-Allow-Origin': '*' });
    assert.ok(res503 instanceof Response);
    assert.equal(res503.status, 503);
    assert.equal(((await res503.json()) as any).code, 'PLATFORM_WALLET_DISABLED');

    assert.equal(getEffectiveDirectSepayFeePct({ platform_wallet_enabled: false, direct_sepay_fee_pct: 5 }), 0);
    assert.equal(getEffectiveDirectSepayFeePct({ platform_wallet_enabled: true, direct_sepay_fee_pct: 5 }), 5);

    // Migration 0090 idempotency: adds false when missing, never overwrites true -> false
    const sql0090 = fs.readFileSync(
      path.resolve(process.cwd(), 'functions/migrations/0090_platform_wallet_kill_switch_v1.sql'),
      'utf8'
    );
    sqlite.prepare("UPDATE system_settings SET value = '{\"hold_hours\":72,\"direct_sepay_fee_pct\":3}' WHERE key = 'wcg_marketplace_config_v1'").run();
    sqlite.exec(sql0090);
    const afterMissing = JSON.parse(
      (sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1'").get() as any).value
    );
    assert.equal(afterMissing.platform_wallet_enabled, false);
    assert.equal(afterMissing.hold_hours, 72);
    assert.equal(afterMissing.direct_sepay_fee_pct, 3);
    const migRow = sqlite.prepare("SELECT id FROM schema_migrations WHERE id = '0090_platform_wallet_kill_switch_v1'").get() as any;
    assert.equal(migRow?.id, '0090_platform_wallet_kill_switch_v1');

    setPlatformWalletFlag(sqlite, true, { direct_sepay_fee_pct: 4 });
    sqlite.exec(sql0090);
    assert.equal((await readPlatformWalletEnabledStrict(db)).enabled, true);

    // Reset OFF for Wallet-OFF checks
    setPlatformWalletFlag(sqlite, false, { direct_sepay_fee_pct: 4, direct_sepay_debt_limit_core: 500000 });

    // Non-SUPER_ADMIN GET / PUT RBAC
    const getAdminJson: any = await (
      await sellerConfigApi.onRequestGet({
        request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'GET', adminToken),
        env,
      } as any)
    ).json();
    assert.equal(getAdminJson.config.platform_wallet_enabled, false);
    assert.equal(getAdminJson.can_manage_platform_wallet, false);

    const putAdminRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', adminToken, {
        platform_wallet_enabled: true,
      }),
      env,
    } as any);
    assert.equal(putAdminRes.status, 403);
    assert.equal(((await putAdminRes.json()) as any).code, 'SUPER_ADMIN_REQUIRED');

    const badTypeRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: 'true',
      }),
      env,
    } as any);
    assert.equal(badTypeRes.status, 400);
    assert.equal(((await badTypeRes.json()) as any).code, 'INVALID_PLATFORM_WALLET_ENABLED');

    // Sync checks across /api/brand, /api/seller/portal-config, /api/sync-lite, /api/seller
    const bOff = await brandApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/brand', 'GET'),
      env,
    } as any);
    const bOffEtag = bOff.headers.get('ETag') || '';
    assert.equal(((await bOff.json()) as any).features.platform_wallet_enabled, false);

    const pOffJson: any = await (
      await portalConfigApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/seller/portal-config', 'GET'),
        env,
      } as any)
    ).json();
    assert.equal(pOffJson.portal_config.platform_wallet_enabled, false);
    assert.equal(pOffJson.highlights.platform_wallet_enabled, false);
    assert.equal(pOffJson.highlights.direct_sepay_fee_pct, 0);

    const slOffJson: any = await (
      await syncLiteApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/sync-lite?nocache=1', 'GET'),
        env,
      } as any)
    ).json();
    assert.equal(slOffJson.features.platform_wallet_enabled, false);

    const sellerOffJson: any = await (
      await sellerIndexApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'GET', seller1Token),
        env,
      } as any)
    ).json();
    assert.equal(sellerOffJson.portal_config.platform_wallet_enabled, false);

    // Toggle ON -> verify CatalogEpoch bumps, /api/brand ETag changes, /api/sync-lite + /api/seller reflect true -> toggle OFF
    const epochBefore = await getCatalogEpoch(db);
    const toggleOnRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: true,
        direct_sepay_fee_pct: 4,
      }),
      env,
    } as any);
    assert.equal(toggleOnRes.status, 200);
    const epochAfter = await getCatalogEpoch(db);
    assert.notEqual(epochAfter, epochBefore, 'CatalogEpoch must bump on platform_wallet_enabled toggle');

    const bOn = await brandApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/brand', 'GET', undefined, undefined, {
        'If-None-Match': bOffEtag,
      }),
      env,
    } as any);
    assert.equal(bOn.status, 200);
    assert.notEqual(bOn.headers.get('ETag'), bOffEtag);
    assert.equal(((await bOn.json()) as any).features.platform_wallet_enabled, true);

    const slOnJson: any = await (
      await syncLiteApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/sync-lite?nocache=1', 'GET'),
        env,
      } as any)
    ).json();
    assert.equal(slOnJson.features.platform_wallet_enabled, true);

    const pOnJson: any = await (
      await portalConfigApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/seller/portal-config', 'GET'),
        env,
      } as any)
    ).json();
    assert.equal(pOnJson.highlights.platform_wallet_enabled, true);
    assert.equal(pOnJson.highlights.direct_sepay_fee_pct, 4);

    // Toggle back OFF
    const toggleOffRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: false,
      }),
      env,
    } as any);
    assert.equal(toggleOffRes.status, 200);
    const audits = sqlite.prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'PLATFORM_WALLET_TOGGLE'").get() as any;
    assert.ok(Number(audits.cnt) >= 2);
  });

  // ── T2: Core Checkout Blocked & Zero Fallback to CORE ──
  await step('T2: Wallet OFF blocks Core endpoints (503) & multi checkout rejects CORE/platform_voucher/no-gateway without CORE fallback', async () => {
    // ISSUE-424: Unauthenticated requests to seller-orders/index & pay-core MUST return 401 before 503 even when Wallet is OFF
    for (const fn of [sellerOrdersSingleApi.onRequestPost, payCoreApi.onRequestPost]) {
      const unauthRes = await fn({
        params: { id: 'spord_none' },
        request: makeReq('https://universal-mall-shop.pages.dev/api/test', 'POST', undefined, { product_id: 'prod_qr' }),
        env,
      } as any);
      assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401 before 503 PLATFORM_WALLET_DISABLED');
    }

    for (const fn of [
      ordersCreateApi.onRequestPost,
      ordersCreateQrApi.onRequestPost,
      sellerOrdersSingleApi.onRequestPost,
      payCoreApi.onRequestPost,
    ]) {
      const r = await fn({
        params: { id: 'spord_none' },
        request: makeReq('https://universal-mall-shop.pages.dev/api/test', 'POST', buyerToken, { product_id: 'prod_qr' }),
        env,
      } as any);
      assert.equal(r.status, 503);
      assert.equal(((await r.json()) as any).code, 'PLATFORM_WALLET_DISABLED');
    }

    const mCore = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        payment_preference: 'CORE',
      }),
      env,
    } as any);
    assert.equal(mCore.status, 503);
    assert.equal(((await mCore.json()) as any).code, 'PLATFORM_WALLET_DISABLED');

    const mPv = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        platform_voucher_code: 'PLAT10',
      }),
      env,
    } as any);
    assert.equal(mPv.status, 400);
    assert.equal(((await mPv.json()) as any).code, 'PLATFORM_VOUCHER_REQUIRES_WALLET');

    const mNone = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_none' }],
        shipping_name: 'Nguyen A',
        shipping_phone: '0901112223',
        shipping_address: '123 Test St',
      }),
      env,
    } as any);
    assert.equal(mNone.status, 400);
    assert.equal(((await mNone.json()) as any).code, 'SELLER_DIRECT_GATEWAY_REQUIRED');

    const mMomo = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_momo' }],
        shipping_name: 'Nguyen A',
        shipping_phone: '0901112223',
        shipping_address: '123 Test St',
      }),
      env,
    } as any);
    assert.equal(mMomo.status, 200);
    const mMomoJson: any = await mMomo.json();
    assert.equal(mMomoJson.parent_order.payment_channel, 'DIRECT_MOMO');
    assert.equal(mMomoJson.parent_order.payment_method, 'MOMO_DIRECT');
    assert.equal(mMomoJson.shop_groups[0].available_gateways.core, false);

    const parentIdMomo = mMomoJson.parent_order.id;
    const mDetail: any = await (
      await sellerOrdersMultiIdApi.onRequestGet({
        params: { id: parentIdMomo },
        request: makeReq(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${parentIdMomo}`, 'GET', buyerToken),
        env,
      } as any)
    ).json();
    assert.equal(mDetail.shop_groups[0].available_gateways.core, false);

    const gBadGw = await gatewayInitApi.onRequestPost({
      params: { id: parentIdMomo },
      request: makeReq(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${parentIdMomo}/gateway-init`, 'POST', buyerToken, {
        gateway: 'UNKNOWN',
        seller_id: 'sel_momo',
      }),
      env,
    } as any);
    assert.equal(gBadGw.status, 400);
    assert.ok(!((await gBadGw.json()) as any).fallback_methods.includes('CORE'));

    const gMomoFail = await gatewayInitApi.onRequestPost({
      params: { id: parentIdMomo },
      request: makeReq(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${parentIdMomo}/gateway-init`, 'POST', buyerToken, {
        gateway: 'MOMO',
        seller_id: 'sel_momo',
      }),
      env,
    } as any);
    const gFailJson: any = await gMomoFail.json();
    assert.ok(!(gFailJson.fallback_methods || []).includes('CORE'));
    const ordRowAfter = sqlite
      .prepare('SELECT payment_channel, payment_method FROM seller_orders WHERE parent_order_id = ? LIMIT 1')
      .get(parentIdMomo) as any;
    assert.equal(ordRowAfter.payment_channel, 'DIRECT_MOMO');
    assert.equal(ordRowAfter.payment_method, 'MOMO_DIRECT');
  });

  // ── T3: Wallet OFF Preserves DIRECT_SEPAY, DIRECT_MOMO, seller_vouchers, PickBundle QR, Daily Billing & Bot b:sepay:/b:momo: ──
  await step('T3: Wallet OFF preserves DIRECT_SEPAY + seller_vouchers, DIRECT_MOMO, PickBundle QR, Daily Billing & Bot Direct gateways', async () => {
    // 3a. seller_vouchers on Direct SePay
    sqlite
      .prepare(
        `INSERT INTO seller_vouchers (id, seller_id, code, title, discount_type, discount_value, min_order_core, usage_limit, used_count, is_active, admin_status, scope_mode, target_product_ids_json)
         VALUES ('sv_wg_1', 'sel_qr', 'SAVE10K', 'Giam 10K Shop', 'FIXED', 10000, 0, 50, 0, 1, 'APPROVED', 'SELECTED_PRODUCTS', ?)`
      )
      .run(JSON.stringify(['prod_qr']));

    const mQrVoucher = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        voucher_code: 'SAVE10K',
        shipping_name: 'Nguyen A',
        shipping_phone: '0901112223',
        shipping_address: '123 Test St',
      }),
      env,
    } as any);
    assert.equal(mQrVoucher.status, 200);
    const mQrVoucherJson: any = await mQrVoucher.json();
    assert.equal(mQrVoucherJson.parent_order.payment_channel, 'DIRECT_SEPAY');
    assert.equal(mQrVoucherJson.shop_groups[0].applied_shop_voucher, 'SAVE10K');
    assert.equal(mQrVoucherJson.shop_groups[0].shop_discount_core, 10000);

    // 3b. PickBundle quote + Direct SePay checkout
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('digital_feature.pick_bundle', ?, datetime('now'))`
      )
      .run(JSON.stringify({ enabled: true, version: 1 }));
    sqlite
      .prepare(
        `INSERT INTO digital_bundle_campaigns (id, seller_id, title_vi, title_en, required_pick_count, discount_type, discount_value, status)
         VALUES ('dbc_wg_1', 'sel_qr', 'Combo 2 Ma', 'Pick 2 Bundle', 2, 'FIXED_CORE', 15000, 'ACTIVE')`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO digital_bundle_items (id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, is_active)
         VALUES
           ('dbi_wg_1', 'dbc_wg_1', 'sel_qr', 'prod_tg_dig', 'default', 2, 1, 1),
           ('dbi_wg_2', 'dbc_wg_1', 'sel_qr', 'prod_tg_dig_2', 'default', 2, 2, 1)`
      )
      .run();

    const quoteRes = await createDigitalBundleQuote(db, {
      campaignId: 'dbc_wg_1',
      buyerId: 'usr_wg_buyer',
      selections: [
        { product_id: 'prod_tg_dig', quantity: 1 },
        { product_id: 'prod_tg_dig_2', quantity: 1 },
      ],
    });
    assert.equal(quoteRes.ok, true, `createDigitalBundleQuote failed: ${JSON.stringify(quoteRes)}`);
    const mBundleRes = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        bundle_quote_id: quoteRes.quote!.quote_id,
      }),
      env,
    } as any);
    const mBundleJson: any = await mBundleRes.json();
    assert.equal(mBundleRes.status, 200, `mBundleRes failed: ${JSON.stringify(mBundleJson)}`);
    assert.equal(mBundleJson.parent_order.payment_channel, 'DIRECT_SEPAY');
    assert.equal(mBundleJson.parent_order.total_amount, 85000);

    // 3c. Daily Billing continues normally when Wallet OFF
    const billOverviewRes = await sellerBillingApi.handleSellerBillingRequest(
      {
        request: makeReq('https://universal-mall-shop.pages.dev/api/seller/billing/overview', 'GET', seller1Token),
        env,
      } as any,
      ['overview']
    );
    assert.equal(billOverviewRes.status, 200);
    const sweepRes = await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_qr' });
    assert.equal(typeof sweepRes.sweptSubscriptions, 'number');

    // 3d. Seller Telegram Bot hides Core UI & blocks b:core:/c:core:/seller-link while b:sepay:/b:momo: remain active
    sqlite
      .prepare(
        `INSERT INTO seller_telegram_bots (seller_id, bot_public_id, bot_token_encrypted, bot_token_hash, bot_token_prefix, bot_username, webhook_secret_encrypted, webhook_secret_hash, is_enabled, approval_status, updated_at)
         VALUES ('sel_qr', 'botpub_wg_1', 'enc_tok', 'tokhash_wg_1', '123456:AA••', 'shop_qr_bot', 'enc_whk', 'whk_hash_wg_1', 1, 'APPROVED', datetime('now'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO seller_telegram_customers (id, seller_id, telegram_user_id, telegram_chat_id, linked_member_id, preferred_lang, created_at)
         VALUES ('tgc_1', 'sel_qr', '90001', '90001', 'usr_wg_buyer', 'vi', datetime('now'))`
      )
      .run();

    const sellerBotStatus: any = await (
      await sellerBotApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', 'GET', seller1Token),
        env,
      } as any)
    ).json();
    assert.equal(sellerBotStatus.payment_readiness.core_wallet_supported, false);

    const sellerLinkRes = await sellerLinkApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/telegram/seller-link', 'POST', buyerToken, {
        seller_id: 'sel_qr',
      }),
      env,
    } as any);
    assert.equal(sellerLinkRes.status, 503);

    const sentPayloads: any[] = [];
    const mockFetch: any = async (_url: string, init: any) => {
      try {
        sentPayloads.push(JSON.parse(String(init?.body || '{}')));
      } catch {}
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
    };

    const botRow = sqlite.prepare("SELECT * FROM seller_telegram_bots WHERE seller_id = 'sel_qr'").get() as any;
    const sellerRow = sqlite.prepare("SELECT id, name, slug, owner_member_id FROM sellers WHERE id = 'sel_qr'").get() as any;
    const botEnv = { ...env, fetchImpl: mockFetch };

    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { message: { chat: { id: 90001 }, from: { id: 90001 }, text: '/start' } },
    });
    const startMsg = sentPayloads[sentPayloads.length - 1];
    assert.ok(JSON.stringify(startMsg?.reply_markup || {}).includes('p:chat:0'));
    assert.ok(!JSON.stringify(startMsg?.reply_markup || {}).includes('u:link'));
    assert.ok(!String(startMsg?.text || '').includes('V\u00ed Core'));

    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_1', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'i:prod_tg_dig' } },
    });
    const detailMsg = sentPayloads.find((p) => JSON.stringify(p?.reply_markup || {}).includes('bw:start:'));
    assert.ok(detailMsg, 'sendProductDetail should include in-chat checkout wizard button bw:start:*');
    assert.ok(!JSON.stringify(detailMsg.reply_markup || {}).includes('b:core:prod_tg_dig'));

    const startBtnMatch = JSON.stringify(detailMsg.reply_markup || {}).match(/bw:start:\d+/);
    assert.ok(startBtnMatch, 'sendProductDetail should expose indexed bw:start:<idx> callback');
    const beforeWizCount = sentPayloads.length;
    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_wiz_start', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: startBtnMatch![0] } },
    });
    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_wiz_q1', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'bw:q:1' } },
    });
    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_wiz_vch_skip', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'bw:vch:skip' } },
    });
    const wizPayloads = sentPayloads.slice(beforeWizCount);
    const wizSePayMsg = wizPayloads.find((p) => JSON.stringify(p?.reply_markup || {}).includes('bw:pm:sepay'));
    assert.ok(wizSePayMsg, 'In-chat wizard payment step should expose bw:pm:sepay when Wallet OFF');
    assert.ok(!JSON.stringify(wizSePayMsg.reply_markup || {}).includes('bw:pm:core'), 'In-chat wizard must hide bw:pm:core when Wallet OFF');
    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_wiz_cancel', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'bw:cancel' } },
    });

    const bSepayRes = await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_sepay', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'b:sepay:prod_tg_dig' } },
    });
    assert.notEqual(bSepayRes.action, 'cb_core_disabled_wallet_off');

    const bCoreRes = await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_2', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'b:core:prod_tg_dig' } },
    });
    assert.equal(bCoreRes.action, 'cb_core_disabled_wallet_off');

    const cCoreRes = await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_3', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'c:core:prod_tg_dig:50000:abcdef' } },
    });
    assert.equal(cCoreRes.action, 'cb_core_confirm_disabled_wallet_off');

    // MoMo digital product button b:momo: appears for MoMo-enabled seller even when Wallet OFF
    sqlite
      .prepare(
        `INSERT INTO seller_telegram_bots (seller_id, bot_public_id, bot_token_encrypted, bot_token_hash, bot_token_prefix, bot_username, webhook_secret_encrypted, webhook_secret_hash, is_enabled, approval_status, updated_at)
         VALUES ('sel_momo', 'botpub_wg_momo', 'enc_tok_m', 'tokhash_wg_m', '223456:AA••', 'shop_momo_bot', 'enc_whk_m', 'whk_hash_wg_m', 1, 'APPROVED', datetime('now'))`
      )
      .run();
    insProd.run('prod_momo_dig', 'sel_momo', 'Ma So MoMo', 50000, 'digital', 'AUTO_VAULT', 0, null, null);
    sqlite
      .prepare(
        `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at)
         VALUES ('sc_momo_1', 'sel_momo', 'prod_momo_dig', 'enc_dummy_momo_code', 'IN_STOCK', datetime('now'))`
      )
      .run();
    const momoPayloads: any[] = [];
    const momoBotRow = sqlite.prepare("SELECT * FROM seller_telegram_bots WHERE seller_id = 'sel_momo'").get() as any;
    const momoSellerRow = sqlite.prepare("SELECT id, name, slug, owner_member_id FROM sellers WHERE id = 'sel_momo'").get() as any;
    const momoBotEnv = {
      ...env,
      fetchImpl: async (_u: string, init: any) => {
        try { momoPayloads.push(JSON.parse(String(init?.body || '{}'))); } catch {}
        return new Response(JSON.stringify({ ok: true, result: { message_id: 2 } }), { status: 200 });
      },
    };
    await processSellerTelegramUpdate({
      db,
      env: momoBotEnv,
      bot: momoBotRow,
      seller: momoSellerRow,
      botToken: '223456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_momo_detail', from: { id: 90002 }, message: { chat: { id: 90002 } }, data: 'i:prod_momo_dig' } },
    });
    const momoDetailMsg = momoPayloads.find((p) => JSON.stringify(p?.reply_markup || {}).includes('bw:start:'));
    assert.ok(momoDetailMsg, 'MoMo seller detail must expose in-chat checkout wizard trigger bw:start:* when Wallet OFF');
    const momoStartMatch = JSON.stringify(momoDetailMsg.reply_markup || {}).match(/bw:start:\d+/);
    assert.ok(momoStartMatch, 'MoMo seller detail must expose indexed bw:start:<idx> callback');
    await processSellerTelegramUpdate({
      db,
      env: momoBotEnv,
      bot: momoBotRow,
      seller: momoSellerRow,
      botToken: '223456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_momo_start', from: { id: 90002 }, message: { chat: { id: 90002 } }, data: momoStartMatch![0] } },
    });
    await processSellerTelegramUpdate({
      db,
      env: momoBotEnv,
      bot: momoBotRow,
      seller: momoSellerRow,
      botToken: '223456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_momo_q1', from: { id: 90002 }, message: { chat: { id: 90002 } }, data: 'bw:q:1' } },
    });
    await processSellerTelegramUpdate({
      db,
      env: momoBotEnv,
      bot: momoBotRow,
      seller: momoSellerRow,
      botToken: '223456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_momo_vch_skip', from: { id: 90002 }, message: { chat: { id: 90002 } }, data: 'bw:vch:skip' } },
    });
    const momoPmMsg = momoPayloads.find((p) => JSON.stringify(p?.reply_markup || {}).includes('bw:pm:momo'));
    assert.ok(momoPmMsg, 'MoMo seller wizard payment step must expose bw:pm:momo when Wallet OFF');
    assert.ok(!JSON.stringify(momoPmMsg.reply_markup || {}).includes('bw:pm:core'), 'MoMo seller wizard must hide bw:pm:core when Wallet OFF');
  });

  // ── T4: Affiliate Direct Default-ON vs Dual Kill-Switch (403), 0% SePay Fee (No Debt Lockout), REFUND_CORE & pay-debt Blocked ──
  await step('T4: Affiliate direct default-ON / dual kill-switch blocked (403), SePay fee clamped 0% without debt lock, REFUND_CORE & pay-debt blocked (503)', async () => {
    sqlite.prepare("UPDATE seller_parent_orders SET status = 'CANCELLED' WHERE buyer_member_id = 'usr_wg_buyer' AND status = 'PENDING_PAYMENT'").run();

    // Default affiliate_direct_settlement_enabled (true) allows affiliate operations even when platform_wallet_enabled = false
    assert.equal(await isAffiliateDirectSettlementEnabled(db), true);
    const affOpDefault = await assertAffiliateOperational(db, { 'Access-Control-Allow-Origin': '*' });
    assert.equal(affOpDefault.allowed, true);
    if (affOpDefault.allowed) {
      assert.equal(affOpDefault.walletEnabled, false);
      assert.equal(affOpDefault.directEnabled, true);
    }
    const affDefaultListingsPost = await affListingsApi.onRequestPost({
      params: { id: 'id_1' },
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', 'POST', seller1Token, {}),
      env,
    } as any);
    assert.equal(affDefaultListingsPost.status, 400);

    // Explicit dual kill-switch: platform_wallet_enabled=false AND affiliate_direct_settlement_enabled=false -> 403 fail-closed
    setPlatformWalletFlag(sqlite, false, {
      direct_sepay_fee_pct: 4,
      direct_sepay_debt_limit_core: 500000,
      affiliate_direct_settlement_enabled: false,
    });
    const mAff = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_aff' }],
      }),
      env,
    } as any);
    assert.equal(mAff.status, 403);
    const mAffJson = (await mAff.json()) as any;
    assert.equal(mAffJson.code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');
    assert.equal(mAffJson.error_code, 'PLATFORM_WALLET_DISABLED');

    for (const [fn, req] of [
      [affListingsApi.onRequestPost, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', 'POST', seller1Token, {})],
      [affListingIdApi.onRequestPut, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings/l_1', 'PUT', seller1Token, {})],
      [affRequestsApi.onRequestPost, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/requests', 'POST', seller1Token, {})],
      [affApproveApi.onRequestPost, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/requests/r_1/approve', 'POST', seller1Token, {})],
    ] as const) {
      const r = await (fn as any)({ params: { id: 'id_1' }, request: req, env });
      assert.equal(r.status, 403);
      const rJson = (await r.json()) as any;
      assert.equal(rJson.code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');
      assert.equal(rJson.error_code, 'PLATFORM_WALLET_DISABLED');
    }
    const affGetRes = await affListingsApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', 'GET', seller1Token),
      env,
    } as any);
    assert.equal(affGetRes.status, 200);

    // Restore default direct settlement flag for subsequent tests
    setPlatformWalletFlag(sqlite, false, {
      direct_sepay_fee_pct: 4,
      direct_sepay_debt_limit_core: 500000,
      affiliate_direct_settlement_enabled: true,
    });

    // Direct SePay debt lockout bypassed & settleDirectSepayTransfer charges 0% fee even when direct_sepay_fee_pct=4
    const sepayCfg = sqlite.prepare("SELECT * FROM seller_sepay_configs WHERE seller_id = 'sel_qr'").get() as any;
    const eligOff = evaluateSellerQrEligibility({
      sepayConfig: sepayCfg,
      marketplaceConfig: { ...DEFAULT_MARKETPLACE_CONFIG, platform_wallet_enabled: false, direct_sepay_debt_limit_core: 500000 },
    });
    assert.equal(eligOff.eligible, true);

    sqlite
      .prepare(
        `INSERT INTO seller_orders (id, order_code, seller_id, product_id, product_name, buyer_member_id, buyer_email, price_core, payment_method, payment_channel, status, created_at)
         VALUES ('ord_sepay_fee0', 'ORD-QR-S-FEE001', 'sel_qr', 'prod_qr', 'San pham QR', 'usr_wg_buyer', 'buyer@wg.local', 50000, 'QR_SEPAY', 'DIRECT_SEPAY', 'PENDING_PAYMENT', datetime('now'))`
      )
      .run();
    const debtBefore = Number(sepayCfg.fee_debt_core || 0);
    const settleRes = await settleDirectSepayTransfer(db, env, sepayCfg, {
      sellerId: 'sel_qr',
      sepayTxId: 'TX_FEE0_VERIFY_01',
      gateway: 'MBBank',
      accountNumber: '0901234567',
      amount: 50000,
      content: 'ORD-QR-S-FEE001',
    });
    assert.equal(settleRes.success, true);
    const txFeeRow = sqlite
      .prepare("SELECT fee_charged_core FROM seller_sepay_transactions WHERE seller_id = 'sel_qr' AND sepay_tx_id = 'TX_FEE0_VERIFY_01'")
      .get() as any;
    assert.equal(Number(txFeeRow?.fee_charged_core || 0), 0);
    const debtAfter = Number((sqlite.prepare("SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = 'sel_qr'").get() as any).fee_debt_core || 0);
    assert.equal(debtAfter, debtBefore);

    // Reported DIRECT_SEPAY order: REFUND_CORE blocked 503
    sqlite
      .prepare(
        `INSERT INTO seller_orders (id, order_code, seller_id, product_id, product_name, buyer_member_id, buyer_email, price_core, payment_method, payment_channel, status, report_reason, created_at)
         VALUES
           ('ord_dir_rep', 'ORD-DIR-1', 'sel_qr', 'prod_qr', 'San pham QR', 'usr_wg_buyer', 'buyer@wg.local', 50000, 'QR_SEPAY', 'DIRECT_SEPAY', 'REPORTED', 'Bad item', datetime('now')),
           ('ord_core_rep', 'ORD-CORE-1', 'sel_qr', 'prod_qr', 'San pham QR', 'usr_wg_buyer', 'buyer@wg.local', 50000, 'CORE', 'CORE', 'DISPUTED', 'Pre-existing core order', datetime('now'))`
      )
      .run();

    const repBlocked = await resolveReportApi.onRequestPost({
      params: { id: 'ord_dir_rep' },
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/orders/ord_dir_rep/resolve-report', 'POST', seller1Token, {
        resolution_type: 'REFUND_CORE',
      }),
      env,
    } as any);
    assert.equal(repBlocked.status, 503);
    assert.equal(((await repBlocked.json()) as any).code, 'PLATFORM_WALLET_DISABLED');

    const dispBlocked = await resolveAdminDispute(db, {
      orderId: 'ord_dir_rep',
      resolution: 'REFUND',
      adminId: 'adm_wg_super',
      note: 'Test',
    });
    assert.equal(dispBlocked.success, false);
    assert.equal(dispBlocked.code, 'PLATFORM_WALLET_DISABLED');

    const debtRes = await payDebtApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', 'POST', seller1Token, {
        amount_core: 1000,
      }),
      env,
    } as any);
    assert.equal(debtRes.status, 503);
    assert.equal(((await debtRes.json()) as any).code, 'PLATFORM_WALLET_DISABLED');
  });

  // ── T5: Sponsored, Deal Hunter & Missions ──
  await step('T5: Sponsored blocks /purchase+/bids (keeps grant-free), Deal Hunter core_cashback=false, Missions block WALLET_BALANCE (keep CODE)', async () => {
    for (const urlPath of ['/api/sponsored/purchase', '/api/sponsored/bids', '/api/sponsored/campaigns/cmp_1/toggle-renew']) {
      const r = await handleSponsoredRequest(
        {
          request: makeReq(`https://universal-mall-shop.pages.dev${urlPath}`, 'POST', seller1Token, {}),
          env,
        } as any,
        urlPath.replace('/api/sponsored/', '').split('/')
      );
      assert.equal(r.status, 503);
      assert.equal(((await r.json()) as any).code, 'PLATFORM_WALLET_DISABLED');
    }

    const zRes = await handleSponsoredRequest(
      { request: makeReq('https://universal-mall-shop.pages.dev/api/sponsored/zones', 'GET'), env } as any,
      ['zones']
    );
    assert.equal(zRes.status, 200);

    // Admin grant-free 0-Core works even while Wallet OFF
    const grantRes = await handleAdminSponsoredRequest(
      {
        request: makeReq('https://admin-universal-mall.pages.dev/api/admin/sponsored/grant-free', 'POST', superToken, {
          advertiser_type: 'INTERNAL_SHOP',
          seller_id: 'sel_qr',
          product_id: 'prod_qr',
          zone_id: 'FLASH_SALE_TOP',
          target_industry_id: 'game',
          duration_days: 3,
          note: 'Go-live free slot while wallet OFF',
        }),
        env,
      } as any,
      ['grant-free']
    );
    assert.equal(grantRes.status, 200);
    assert.equal(((await grantRes.json()) as any).success, true);

    // Deal Hunter
    const dcJson: any = await (
      await dealConfigApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/deal-hunter/config'),
        env,
      } as any)
    ).json();
    assert.equal(dcJson.effective_mechanisms.core_cashback, false);
    assert.equal(dcJson.effective_mechanisms.internal_shop_match, true);
    assert.equal(dcJson.effective_mechanisms.cross_platform_compare, true);
    assert.equal(dcJson.effective_mechanisms.hidden_vouchers, true);
    assert.equal(dcJson.effective_mechanisms.video_live_deals, true);

    sqlite
      .prepare(
        `INSERT INTO deal_hunter_curated_offers (id, scope_seller_id, platform, external_item_id, title, normalized_keywords, listed_price_vnd, original_price_vnd, commission_pct, target_url, is_active, updated_at)
         VALUES ('dho_wg_1', NULL, 'SHOPEE', '99887766', 'Tai nghe Gaming Test', 'tai nghe gaming', 200000, 300000, 10, 'https://shopee.vn/product/123/99887766', 1, datetime('now'))`
      )
      .run();
    const resRes = await dealResolveApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/deal-hunter/resolve', 'POST', buyerToken, {
        input_text: 'https://shopee.vn/product/123/99887766',
      }),
      env,
    } as any);
    assert.equal(resRes.status, 200);
    const resJson: any = await resRes.json();
    assert.equal(resJson.effective_mechanisms.core_cashback, false);
    assert.equal(resJson.source_offer.estimated_cashback_core, 0);

    const mcJson: any = await (
      await dealMyCashbackApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/deal-hunter/my-cashback', 'GET', buyerToken),
        env,
      } as any)
    ).json();
    assert.equal(mcJson.success, true);
    assert.equal(mcJson.enabled, false);
    assert.equal(mcJson.wallet_disabled, true);

    // Missions
    sqlite
      .prepare(
        `INSERT INTO missions (id, title, task_type, reward_type, reward_value, quota, completed_count, status, created_at, updated_at)
         VALUES
           ('ms_wg_wallet', 'Wallet Mission', 'POST_SHARE_GROUP_PAGE', 'WALLET_BALANCE', 10000, 10, 0, 'ACTIVE', datetime('now'), datetime('now')),
           ('ms_wg_code', 'Code Mission', 'POST_SHARE_GROUP_PAGE', 'CODE', 0, 10, 0, 'ACTIVE', datetime('now'), datetime('now'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO mission_reward_pools (id, mission_id, code_content, status, created_at)
         VALUES ('pool_wg_1', 'ms_wg_code', 'GIFT-CODE-OK', 'AVAILABLE', datetime('now'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO mission_submissions (id, mission_id, user_id, user_name, user_email, proof_link, status, created_at, updated_at)
         VALUES ('sub_wg_wallet', 'ms_wg_wallet', 'usr_wg_buyer', 'Buyer', 'buyer@wg.local', 'https://facebook.com/p/1', 'PENDING', datetime('now'), datetime('now'))`
      )
      .run();

    const pubList: any = await (
      await missionsIndexApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/missions', 'GET'),
        env,
      } as any)
    ).json();
    const ids = (pubList.missions || []).map((m: any) => m.id);
    assert.ok(ids.includes('ms_wg_code'));
    assert.ok(!ids.includes('ms_wg_wallet'));

    const pubDetail = await missionDetailApi.onRequestGet({
      params: { id: 'ms_wg_wallet' },
      request: makeReq('https://universal-mall-shop.pages.dev/api/missions/ms_wg_wallet', 'GET'),
      env,
    } as any);
    assert.equal(pubDetail.status, 404);

    const createWallet = await missionsIndexApi.onRequestPost({
      request: makeReq('https://admin-universal-mall.pages.dev/api/missions', 'POST', superToken, {
        title: 'New Wallet Mission',
        reward_type: 'WALLET_BALANCE',
        reward_value: 5000,
      }),
      env,
    } as any);
    assert.equal(createWallet.status, 503);

    const subWallet = await missionSubmitApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/missions/submit', 'POST', buyerToken, {
        mission_id: 'ms_wg_wallet',
        proof_link: 'https://facebook.com/post/2',
      }),
      env,
    } as any);
    assert.equal(subWallet.status, 503);

    const appWallet = await missionSubsApi.onRequestPost({
      request: makeReq('https://admin-universal-mall.pages.dev/api/missions/submissions', 'POST', superToken, {
        action: 'APPROVE',
        submission_id: 'sub_wg_wallet',
      }),
      env,
    } as any);
    assert.equal(appWallet.status, 503);

    const svcApprove = await executeApproveReward(db, 'sub_wg_wallet', 'ADMIN');
    assert.equal(svcApprove.success, false);
    assert.equal(svcApprove.code, 'PLATFORM_WALLET_DISABLED');

    const subCode = await missionSubmitApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/missions/submit', 'POST', buyerToken, {
        mission_id: 'ms_wg_code',
        proof_link: 'https://facebook.com/post/999',
      }),
      env,
    } as any);
    assert.equal(subCode.status, 201);
    const subRow = sqlite.prepare("SELECT id FROM mission_submissions WHERE mission_id = 'ms_wg_code' LIMIT 1").get() as any;
    const appCode = await executeApproveReward(db, subRow.id, 'ADMIN');
    assert.equal(appCode.success, true);
    assert.equal(appCode.rewardDelivered, 'GIFT-CODE-OK');
  });

  // ── T6: SePay Webhook IGNORED_WALLET_DISABLED, Sync Strip, Reconcile RBAC & Wind-Down Preserved ──
  await step('T6: SePay webhook IGNORED_WALLET_DISABLED, sync strip, reconcile RBAC & wind-down (escrow, reaper, auction)', async () => {
    const beforeBal = (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_buyer'").get() as any).balance;
    const whRes = await sepayWebhookApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/webhooks/sepay', 'POST', undefined, {
        id: 'TX_WG_OFF_001',
        gateway: 'MBBank',
        accountNumber: '10004681879',
        transferType: 'in',
        transferAmount: 100000,
        content: 'UM NAP usr_wg_buyer',
      }, { Authorization: `Apikey ${TEST_SEPAY_KEY}` }),
      env,
    } as any);
    assert.equal(whRes.status, 200);
    const whJson: any = await whRes.json();
    assert.equal(whJson.ignored, true);
    assert.equal(whJson.code, 'IGNORED_WALLET_DISABLED');

    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_buyer'").get() as any).balance, beforeBal);
    const txRow = sqlite.prepare("SELECT status FROM sepay_transactions WHERE transaction_id = 'TX_WG_OFF_001'").get() as any;
    assert.equal(txRow?.status, 'IGNORED_WALLET_DISABLED');
    const whAudit = sqlite.prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'SEPAY_WEBHOOK_IGNORED_WALLET_DISABLED'").get() as any;
    assert.ok(Number(whAudit.cnt) >= 1);

    sqlite.prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_admin_sepay_v4', '{\"bankName\":\"TPBank\",\"accountNumber\":\"123456789\",\"isConnected\":true}')").run();
    const syncGuestJson: any = await (
      await syncApi.onRequestGet({ request: makeReq('https://universal-mall-shop.pages.dev/api/sync?nocache=1', 'GET'), env } as any)
    ).json();
    assert.equal(syncGuestJson.publicPayment, null);
    assert.equal(syncGuestJson.sepay, null);

    const syncAdminJson: any = await (
      await syncApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/sync?nocache=1', 'GET', undefined, undefined, {
          'X-Sync-Key': TEST_MASTER_KEY,
        }),
        env,
      } as any)
    ).json();
    assert.equal(syncAdminJson.sepay.bankName, 'TPBank');

    const recDenied = await storeManageApi.onRequestPost({
      request: makeReq('https://admin-universal-mall.pages.dev/api/store/manage', 'POST', scopedKeyRaw, {
        action: 'reconcile_member_balance',
        member_id: 'usr_wg_buyer',
        balance: 999999,
      }),
      env,
    } as any);
    assert.equal(recDenied.status, 403);
    assert.equal(((await recDenied.json()) as any).code, 'SUPER_ADMIN_REQUIRED');

    const recOk = await storeManageApi.onRequestPost({
      request: makeReq('https://admin-universal-mall.pages.dev/api/store/manage', 'POST', superToken, {
        action: 'reconcile_member_balance',
        member_id: 'usr_wg_buyer',
        balance: 500000,
      }),
      env,
    } as any);
    assert.equal(recOk.status, 200);

    // Wind-down 1: Sponsored auto_renew skipped & past HELD bid refunded
    sqlite
      .prepare(
        `INSERT INTO sponsored_campaigns (id, advertiser_type, owner_member_id, seller_id, zone_id, target_industry_id, product_id, purchase_mode, wallet_source, duration_days, daily_rate_core, total_paid_core, current_term_paid_core, moderation_status, status, auto_renew, starts_at, ends_at, created_at, updated_at)
         VALUES ('cmp_wg_renew', 'INTERNAL_SHOP', 'usr_wg_s1', 'sel_qr', 'FLASH_SALE_TOP', 'game', 'prod_qr', 'FIXED', 'MEMBER_CORE', 1, 50000, 50000, 50000, 'APPROVED', 'ACTIVE', 1, datetime('now', '-2 days'), datetime('now', '-1 hour'), datetime('now', '-2 days'), datetime('now', '-1 hour'))`
      )
      .run();
    const s1Before = (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_s1'").get() as any).balance;
    const syncCronRes = await syncOosPauseAndAutoRenew(db);
    assert.equal(syncCronRes.auto_renewed, 0);
    assert.equal((sqlite.prepare("SELECT status FROM sponsored_campaigns WHERE id = 'cmp_wg_renew'").get() as any).status, 'COMPLETED');
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_s1'").get() as any).balance, s1Before);

    sqlite
      .prepare(
        `INSERT INTO sponsored_auction_bids (id, campaign_id, owner_member_id, seller_id, zone_id, target_industry_id, auction_date, bid_amount_core, wallet_source, hold_status, created_at, updated_at)
         VALUES ('bid_wg_past', 'cmp_wg_renew', 'usr_wg_s1', 'sel_qr', 'FLASH_SALE_TOP', 'game', '2025-01-01', 25000, 'MEMBER_CORE', 'HELD', datetime('now'), datetime('now'))`
      )
      .run();
    const aucRes = await settleDailyAuctions(db, '2026-12-12');
    assert.ok(aucRes.refunded_expired_past >= 1);
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_s1'").get() as any).balance, s1Before + 25000);

    // Wind-down 2: Pre-existing CORE dispute refund & autoReleaseDueEscrow still work
    sqlite.prepare("UPDATE sellers SET pending_balance_core = 100000 WHERE id = 'sel_qr'").run();
    sqlite
      .prepare(
        `INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
         VALUES ('sl_wg_core_1', 'sel_qr', 'ord_core_rep', 'HOLD', 50000, 100000, 0, 0, 'SYSTEM', 'Hold', datetime('now'))`
      )
      .run();
    const coreWindDown = await resolveAdminDispute(db, {
      orderId: 'ord_core_rep',
      resolution: 'REFUND',
      adminId: 'adm_wg_super',
      note: 'Wind down pre-existing CORE order',
    });
    assert.equal(coreWindDown.success, true, `coreWindDown failed: ${JSON.stringify(coreWindDown)}`);

    sqlite
      .prepare(
        `INSERT INTO seller_orders (id, order_code, seller_id, product_id, product_name, buyer_member_id, buyer_email, price_core, fee_core, payment_method, payment_channel, status, hold_until, released_at, pending_manual_code, created_at)
         VALUES ('ord_core_due', 'ORD-CORE-DUE', 'sel_qr', 'prod_qr', 'San pham QR', 'usr_wg_buyer', 'buyer@wg.local', 50000, 0, 'CORE', 'CORE', 'PAID', datetime('now', '-2 hours'), NULL, 0, datetime('now', '-5 days'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
         VALUES ('sl_wg_core_due', 'sel_qr', 'ord_core_due', 'HOLD', 50000, 50000, 0, 0, 'SYSTEM', 'Hold due', datetime('now', '-5 days'))`
      )
      .run();
    const relRes = await autoReleaseDueEscrow(db, 'test_wind_down');
    assert.ok(relRes.successCount >= 1, `autoReleaseDueEscrow must release due CORE order: ${JSON.stringify(relRes)}`);
    const ordDueAfter = sqlite.prepare("SELECT released_at FROM seller_orders WHERE id = 'ord_core_due'").get() as any;
    assert.ok(Boolean(ordDueAfter?.released_at));

    // Wind-down 3: Pay-Core Reaper compensates stale DEBITED attempt back to member wallet when OFF
    sqlite
      .prepare(
        `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at)
         VALUES ('spo_reap_wg', 'SPO-REAP-WG1', 'usr_wg_buyer', 'buyer@wg.local', 30000, 'CORE', 'CORE', 'PENDING_PAYMENT', datetime('now', '+1 day'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO seller_core_payment_attempts (id, parent_order_id, buyer_member_id, amount_core, status, debited_at, lease_expires_at)
         VALUES ('att_reap_wg', 'spo_reap_wg', 'usr_wg_buyer', 30000, 'DEBITED', datetime('now', '-10 minutes'), '2020-01-01T00:00:00.000Z')`
      )
      .run();
    const buyerBalBeforeReap = Number((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_buyer'").get() as any).balance);
    const reapRes = await reapOrphanPayCoreAndSoldCodes(db, { nowMs: Date.now() });
    assert.equal(reapRes.ok, true);
    assert.ok(reapRes.compensated_debited >= 1);
    const buyerBalAfterReap = Number((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_buyer'").get() as any).balance);
    assert.equal(buyerBalAfterReap, buyerBalBeforeReap + 30000);

    await checkAndExpireSellerOrdersD1(db, 'non_existent');
  });

  // ── T7: Toggle ON Restores Core Checkout & Features ──
  await step('T7: Toggling platform_wallet_enabled = true restores Core checkout, Deal Hunter cashback, WALLET_BALANCE missions & Sponsored', async () => {
    const toggleOn = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: true,
      }),
      env,
    } as any);
    assert.equal(toggleOn.status, 200);

    const dcOn: any = await (
      await dealConfigApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/deal-hunter/config'),
        env,
      } as any)
    ).json();
    assert.equal(dcOn.effective_mechanisms.core_cashback, true);

    const msOn: any = await (
      await missionsIndexApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/missions', 'GET'),
        env,
      } as any)
    ).json();
    assert.ok((msOn.missions || []).some((m: any) => m.id === 'ms_wg_wallet'));

    const spPurchaseOn = await handleSponsoredRequest(
      {
        request: makeReq('https://universal-mall-shop.pages.dev/api/sponsored/purchase', 'POST', seller1Token, {}),
        env,
      } as any,
      ['purchase']
    );
    assert.notEqual(spPurchaseOn.status, 503);

    sqlite.prepare("UPDATE seller_parent_orders SET status = 'CANCELLED' WHERE buyer_member_id = 'usr_wg_buyer' AND status = 'PENDING_PAYMENT'").run();
    const mCoreOn = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        payment_preference: 'CORE',
        shipping_name: 'Nguyen A',
        shipping_phone: '0901112223',
        shipping_address: '123 Test St',
      }),
      env,
    } as any);
    assert.equal(mCoreOn.status, 200);
    assert.equal(((await mCoreOn.json()) as any).parent_order.payment_channel, 'CORE');

    // Toggle back OFF for subsequent tests / default invariant
    const toggleOff = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: false,
      }),
      env,
    } as any);
    assert.equal(toggleOff.status, 200);
  });

  // ── T8: P0-2 login.ts Asymmetric Admin Turnstile Bypass + Dual-Axis Rate Limit Fail-Closed + CF-Connecting-IP ──
  await step('T8: login.ts enforces Admin Turnstile even when isAdminLogin=false, dual-axis LOGIN_ACCT lockout, cf-connecting-ip only & 503 Fail-Closed', async () => {
    const origFetch = globalThis.fetch;
    let turnstileCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (urlStr.includes('challenges.cloudflare.com/turnstile/v0/siteverify')) {
        turnstileCalls += 1;
        return new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      const loginEnv = {
        ...env,
        ADMIN_TURNSTILE_ENABLED: 'true',
        GUEST_TURNSTILE_ENABLED: 'false',
        TURNSTILE_SECRET_KEY: 'ts_test_secret_key_00001',
      };

      // 8a: Admin sends isAdminLogin=false with NO turnstileToken -> MUST fail Turnstile (400), NOT 401!
      const admBypassRes = await loginApi.onRequestPost({
        request: makeReq(
          'https://universal-mall-shop.pages.dev/api/auth/login',
          'POST',
          undefined,
          { identifier: 'admin@wg.local', password: 'WrongPassword!', isAdminLogin: false },
          { 'cf-connecting-ip': '203.0.113.10' }
        ),
        env: loginEnv,
      } as any);
      assert.equal(admBypassRes.status, 400, 'Admin with isAdminLogin=false must still require Turnstile');

      // 8b: Regular member with isAdminLogin=false skips Turnstile when GUEST_TURNSTILE_ENABLED=false -> hits 401
      const memNoTsRes = await loginApi.onRequestPost({
        request: makeReq(
          'https://universal-mall-shop.pages.dev/api/auth/login',
          'POST',
          undefined,
          { identifier: 'buyer@wg.local', password: 'WrongPassword!', isAdminLogin: false },
          { 'cf-connecting-ip': '203.0.113.11' }
        ),
        env: loginEnv,
      } as any);
      assert.equal(memNoTsRes.status, 401);

      // 8c: Spoofed x-forwarded-for without cf-connecting-ip -> client_ip must resolve to 'noip:pool'
      const xffRes = await loginApi.onRequestPost({
        request: makeReq(
          'https://universal-mall-shop.pages.dev/api/auth/login',
          'POST',
          undefined,
          { identifier: 'buyer@wg.local', password: 'WalletGatePass!99', isAdminLogin: false },
          { 'x-forwarded-for': '8.8.8.8' }
        ),
        env: { ...env, ADMIN_TURNSTILE_ENABLED: 'false', GUEST_TURNSTILE_ENABLED: 'false' },
      } as any);
      assert.equal(xffRes.status, 200);
      assert.equal(((await xffRes.json()) as any).client_ip, 'noip:pool');

      // 8d: Dual-Axis LOGIN_ACCT locks account after 5 failures even across 5 distinct cf-connecting-ip values
      const noTsEnv = { ...env, ADMIN_TURNSTILE_ENABLED: 'false', GUEST_TURNSTILE_ENABLED: 'false' };
      for (let i = 1; i <= 5; i++) {
        const failRes = await loginApi.onRequestPost({
          request: makeReq(
            'https://universal-mall-shop.pages.dev/api/auth/login',
            'POST',
            undefined,
            { identifier: 's3@wg.local', password: 'BadPassword!' },
            { 'cf-connecting-ip': `203.0.113.${50 + i}` }
          ),
          env: noTsEnv,
        } as any);
        assert.equal(failRes.status, i === 5 ? 429 : 401);
      }
      const locked6th = await loginApi.onRequestPost({
        request: makeReq(
          'https://universal-mall-shop.pages.dev/api/auth/login',
          'POST',
          undefined,
          { identifier: 's3@wg.local', password: 'WalletGatePass!99' },
          { 'cf-connecting-ip': '203.0.113.99' }
        ),
        env: noTsEnv,
      } as any);
      assert.equal(locked6th.status, 429);

      // 8e: Fail-Closed 503 RATE_LIMIT_ERROR when ip_rate_limits D1 query fails
      const faultDb: any = {
        prepare(sql: string) {
          const base = db.prepare(sql);
          if (sql.includes('ip_rate_limits')) {
            return {
              bind: () => ({
                first: async () => { throw new Error('Simulated D1 rate-limit failure'); },
                all: async () => { throw new Error('Simulated D1 rate-limit failure'); },
                run: async () => { throw new Error('Simulated D1 rate-limit failure'); },
              }),
            };
          }
          return base;
        },
        batch: (stmts: any[]) => db.batch(stmts),
      };
      const rl503 = await loginApi.onRequestPost({
        request: makeReq(
          'https://universal-mall-shop.pages.dev/api/auth/login',
          'POST',
          undefined,
          { identifier: 'buyer@wg.local', password: 'WalletGatePass!99' },
          { 'cf-connecting-ip': '203.0.113.120' }
        ),
        env: { ...noTsEnv, DB: faultDb },
      } as any);
      assert.equal(rl503.status, 503);
      assert.equal(((await rl503.json()) as any).code, 'RATE_LIMIT_ERROR');
      assert.equal(turnstileCalls, 0, 'Missing token returns 400 before external siteverify call');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // ── T9: P0-3 Unified email_service.ts across reset-password.ts & verify-email.ts ──
  await step('T9: Unified email_service.ts fail-closed (503), D1 wcg_email_provider_config_v1, Env priority & zero legacy/MailChannels', async () => {
    // 9a: Static check for zero legacy domains & zero MailChannels
    for (const rel of [
      'functions/services/email_service.ts',
      'functions/api/auth/reset-password.ts',
      'functions/api/auth/verify-email.ts',
      'functions/api/notifications/_emailHelper.ts',
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      assert.equal(src.includes('mailchannels.net'), false, `${rel} must not contain mailchannels.net`);
      assert.equal(/@webcodegame\.vn|@codegame\.shop/i.test(src), false, `${rel} must not hardcode legacy sender domains`);
    }

    const origFetch = globalThis.fetch;
    const sentEmails: Array<{ url: string; headers: any; body: any }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (urlStr.includes('api.resend.com/emails')) {
        sentEmails.push({
          url: urlStr,
          headers: init?.headers || {},
          body: JSON.parse(String(init?.body || '{}')),
        });
        return new Response(JSON.stringify({ id: 'msg_resend_test_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(input, init);
    }) as typeof fetch;

    try {
      // 9b: Unconfigured provider -> 503 EMAIL_PROVIDER_NOT_CONFIGURED; legacy/missing sender with API key -> 503 EMAIL_SENDER_NOT_CONFIGURED (& 0 fetches)
      const unconfProviderReset = await resetPasswordApi.onRequestPost({
        request: makeReq('https://universal-mall-shop.pages.dev/api/auth/reset-password', 'POST', undefined, {
          action: 'request_otp',
          identifier: 'buyer@wg.local',
        }, { 'cf-connecting-ip': '203.0.113.200' }),
        env,
      } as any);
      assert.equal(unconfProviderReset.status, 503);
      assert.equal(((await unconfProviderReset.json()) as any).code, 'EMAIL_PROVIDER_NOT_CONFIGURED');

      const legacySenderReset = await resetPasswordApi.onRequestPost({
        request: makeReq('https://universal-mall-shop.pages.dev/api/auth/reset-password', 'POST', undefined, {
          action: 'request_otp',
          identifier: 's1@wg.local',
        }, { 'cf-connecting-ip': '203.0.113.202' }),
        env: { ...env, RESEND_API_KEY: 're_test_key_no_sender', EMAIL_FROM: 'no-reply@codegame.shop' },
      } as any);
      assert.equal(legacySenderReset.status, 503);
      assert.equal(((await legacySenderReset.json()) as any).code, 'EMAIL_SENDER_NOT_CONFIGURED');
      assert.equal(sentEmails.length, 0);

      // 9c: Unified D1 config wcg_email_provider_config_v1 drives both reset-password & verify-email
      sqlite
        .prepare(
          `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
           VALUES ('wcg_email_provider_config_v1', ?, datetime('now'))`
        )
        .run(
          JSON.stringify({
            provider: 'resend',
            resendApiKey: 're_d1_test_key_0001',
            senderEmail: 'noreply@pinemall.example',
            senderName: 'Pine Mall Auth',
            isEnabled: true,
          })
        );
      const d1Reset = await resetPasswordApi.onRequestPost({
        request: makeReq('https://universal-mall-shop.pages.dev/api/auth/reset-password', 'POST', undefined, {
          action: 'request_otp',
          identifier: 's2@wg.local',
        }, { 'cf-connecting-ip': '203.0.113.201' }),
        env,
      } as any);
      assert.equal(d1Reset.status, 200);
      assert.equal(sentEmails[sentEmails.length - 1].body.from.includes('noreply@pinemall.example'), true);

      // 9d: Env Secrets Priority 1 overrides D1 sender/key in verify-email.ts
      sqlite.prepare("UPDATE members SET email_verified = 0, email_verify_expires_at = NULL WHERE id = 'usr_wg_buyer'").run();
      const envOverrideRes = await verifyEmailApi.onRequestPost({
        request: makeReq('https://universal-mall-shop.pages.dev/api/auth/verify-email', 'POST', buyerToken, {
          action: 'send_code',
        }),
        env: {
          ...env,
          RESEND_API_KEY: 're_env_override_0002',
          EMAIL_FROM: 'security@envverified.example',
        },
      } as any);
      assert.equal(envOverrideRes.status, 200);
      const lastMail = sentEmails[sentEmails.length - 1];
      assert.equal(lastMail.body.from.includes('security@envverified.example'), true);
      assert.equal(String(lastMail.headers.Authorization || ''), 'Bearer re_env_override_0002');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  // ── T10: P0-1 POST /api/seller DORMANT -> TRIAL + Dynamic /sitemap.xml ──
  await step('T10: POST /api/seller transitions DORMANT -> TRIAL (SAFE risk=0), keeps risky/REJECTED PENDING, and /sitemap.xml emits shops/products/6-locales', async () => {
    // 10a: Clean DORMANT shop -> TRIAL via POST /api/seller when risk SAFE score === 0
    const dormantTok = await createSignedToken('usr_wg_dormant', TEST_JWT_SECRET);
    insMember.run('usr_wg_dormant', 'wg_dormant', 'Dormant User', 'Dormant User', 'dormant@wg.local', 'MEMBER', 0, pwHash, dormantTok);
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
         VALUES ('sel_dormant_t10', 'usr_wg_dormant', 'Dormant Draft', 'dormant-draft-t10', 'DORMANT', 1, datetime('now'), datetime('now'))`
      )
      .run();

    const okDormantRes = await sellerIndexApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', dormantTok, {
        name: 'Clean Trial Shop T10',
        slug: 'clean-trial-shop-t10',
        contact_phone: '0988776655',
        bank_name: 'Vietcombank',
        bank_account: '1099887766',
        bank_account_name: 'CLEAN TRIAL T10',
        description: 'Clean storefront',
      }),
      env,
      waitUntil: () => {},
    } as any);
    assert.equal(okDormantRes.status, 201);
    const okDormantJson: any = await okDormantRes.json();
    assert.equal(okDormantJson.status, 'TRIAL');
    assert.equal(okDormantJson.approval_mode, 'AUTO_PROVISION_PROFILE');
    assert.ok(okDormantJson.trial_clock_started_at && okDormantJson.expires_at);

    // 10b: REJECTED resubmission stays PENDING even with clean risk
    const rejTok = await createSignedToken('usr_wg_rej', TEST_JWT_SECRET);
    insMember.run('usr_wg_rej', 'wg_rej', 'Rejected User', 'Rejected User', 'rej@wg.local', 'MEMBER', 0, pwHash, rejTok);
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
         VALUES ('sel_rej_t10', 'usr_wg_rej', 'Rej Draft', 'rej-draft-t10', 'REJECTED', 0, datetime('now'), datetime('now'))`
      )
      .run();
    const rejRes = await sellerIndexApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', rejTok, {
        name: 'Rejected Resubmit T10',
        slug: 'rejected-resubmit-t10',
        contact_phone: '0988112233',
        bank_name: 'ACB',
        bank_account: '2099887766',
        bank_account_name: 'REJ RESUBMIT T10',
      }),
      env,
      waitUntil: () => {},
    } as any);
    assert.equal(rejRes.status, 201);
    assert.equal(((await rejRes.json()) as any).status, 'PENDING');

    // 10b2: DORMANT shop stays PENDING when risk assessment fails/unavailable (fail-closed)
    const riskyTok = await createSignedToken('usr_wg_risky', TEST_JWT_SECRET);
    insMember.run('usr_wg_risky', 'wg_risky', 'Risky User', 'Risky User', 'risky@wg.local', 'MEMBER', 0, pwHash, riskyTok);
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, is_auto_provisioned, created_at, updated_at)
         VALUES ('sel_risky_t10', 'usr_wg_risky', 'Risky Draft', 'risky-draft-t10', 'DORMANT', 1, datetime('now'), datetime('now'))`
      )
      .run();
    const noPepperEnv = { ...env };
    delete noPepperEnv.PEPPER_SALT;
    const riskyDormantRes = await sellerIndexApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', riskyTok, {
        name: 'Risky Trial Shop T10',
        slug: 'risky-trial-shop-t10',
        contact_phone: '0988776644',
        bank_name: 'Techcombank',
        bank_account: '1900887766',
        bank_account_name: 'RISKY SHOP T10',
      }),
      env: noPepperEnv,
      waitUntil: () => {},
    } as any);
    assert.equal(riskyDormantRes.status, 201);
    assert.equal(((await riskyDormantRes.json()) as any).status, 'PENDING');

    // 10c: Dynamic /sitemap.xml includes /gian-hang/, /en/gian-hang/, /product/:id, /san-gia, and 6 locales (en/zh/lo/th/ru)
    const sitemapRes = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/sitemap.xml', { method: 'GET' }),
      {
        ...env,
        ASSETS: { fetch: async () => new Response('', { status: 404 }) },
      } as any,
      { waitUntil: () => {}, passThroughOnException: () => {} } as any
    );
    assert.equal(sitemapRes.status, 200);
    const xml = await sitemapRes.text();
    for (const expectedLoc of [
      '/gian-hang/shop-qr</loc>',
      '/en/gian-hang/shop-qr</loc>',
      '/gian-hang/clean-trial-shop-t10</loc>',
      '/product/prod_qr</loc>',
      '/vi/san-pham/prod_qr</loc>',
      '/san-gia</loc>',
      '/en/san-gia</loc>',
      '/zh/san-gia</loc>',
      '/lo/san-gia</loc>',
      '/th/san-gia</loc>',
      '/ru/san-gia</loc>',
      'https://universal-mall-shop.pages.dev/zh/</loc>',
      'https://universal-mall-shop.pages.dev/lo/</loc>',
      'https://universal-mall-shop.pages.dev/th/</loc>',
      'https://universal-mall-shop.pages.dev/ru/</loc>',
    ]) {
      assert.ok(xml.includes(expectedLoc), `Sitemap missing expected URL fragment: ${expectedLoc}`);
    }
  });

  console.log(`\n🎉 ALL ${passed} CHECKS PASSED IN test_platform_wallet_kill_switch_and_golive.ts!`);
}

main().catch((err) => {
  console.error('❌ Uncaught error in test_platform_wallet_kill_switch_and_golive.ts:', err);
  process.exit(1);
});
