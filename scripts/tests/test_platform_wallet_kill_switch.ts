/**
 * Regression Suite: Platform Wallet Fail-Closed Kill-Switch & 8 Coupling Traps
 * Verifies Contracts 1-7 against real SQLite D1 Production Schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256, executeApproveReward } from '../../functions/services/mission_service';
import {
  DEFAULT_MARKETPLACE_CONFIG,
  assertPlatformWalletEnabled,
  getEffectiveDirectSepayFeePct,
  readPlatformWalletEnabledStrict,
} from '../../functions/services/marketplace_service';
import { bumpCatalogEpoch } from '../../functions/services/cache_service';
import {
  settleDailyAuctions,
  syncOosPauseAndAutoRenew,
} from '../../functions/services/sponsored_slots_service';
import { checkAndExpireSellerOrdersD1 } from '../../functions/services/d1_service';
import { resolveAdminDispute } from '../../functions/services/escrow_service';
import {
  evaluateSellerQrEligibility,
  hashSecretSha256,
  settleDirectSepayTransfer,
} from '../../functions/services/seller_sepay_service';
import { processSellerTelegramUpdate } from '../../functions/services/seller_telegram_bot_service';

import * as sellerConfigApi from '../../functions/api/admin/seller-config';
import * as brandApi from '../../functions/api/brand';
import * as portalConfigApi from '../../functions/api/seller/portal-config';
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
  console.log('=== Platform Wallet Kill-Switch & 8 Coupling Traps Suite ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();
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
  const pwHash = await hashPasswordPBKDF2('WalletGatePass!99', TEST_PEPPER);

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
    `INSERT INTO sellers (id, owner_member_id, name, slug, status, expires_at, created_at)
     VALUES (?, ?, ?, ?, 'ACTIVE', datetime('now', '+30 days'), datetime('now'))`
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
    `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, status, stock_quantity, is_affiliate, origin_product_id, origin_seller_id, created_at)
     VALUES (?, ?, 'lien-quan-mobile', ?, '/game_icons/placeholder.webp', ?, ?, 'APPROVED', 20, ?, ?, ?, datetime('now'))`
  );
  insProd.run('prod_qr', 'sel_qr', 'San pham QR', 50000, 'physical', 0, null, null);
  insProd.run('prod_tg_dig', 'sel_qr', 'Ma So Telegram', 50000, 'digital', 0, null, null);
  insProd.run('prod_momo', 'sel_momo', 'San pham MoMo', 50000, 'physical', 0, null, null);
  insProd.run('prod_none', 'sel_none', 'San pham Khong Cong', 50000, 'physical', 0, null, null);
  insProd.run('prod_aff', 'sel_qr', 'San pham Lien Shop', 60000, 'physical', 1, 'prod_momo', 'sel_sup');

  sqlite
    .prepare(
      `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at)
       VALUES ('sc_tg_1', 'sel_qr', 'prod_tg_dig', 'enc_dummy_tg_code', 'IN_STOCK', datetime('now'))`
    )
    .run();

  // ── 1. Default-OFF & Strict Config Reader ──
  await step('Contract 1: Strict Fail-Closed reader on UNINITIALIZED, CORRUPT_DATA, READ_ERROR & defaults', async () => {
    assert.equal(DEFAULT_MARKETPLACE_CONFIG.platform_wallet_enabled, false);
    assert.deepEqual(DEFAULT_MARKETPLACE_CONFIG.test_seller_ids, []);

    const rUninit = await readPlatformWalletEnabledStrict(db);
    assert.equal(rUninit.status, 'UNINITIALIZED');
    assert.equal(rUninit.enabled, false);

    sqlite
      .prepare("INSERT INTO system_settings (key, value) VALUES ('wcg_marketplace_config_v1', '{bad-json')")
      .run();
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
    sqlite
      .prepare("UPDATE system_settings SET value = '{\"platform_wallet_enabled\":\"true\"}' WHERE key = 'wcg_marketplace_config_v1'")
      .run();
    const rStr = await readPlatformWalletEnabledStrict(db);
    assert.equal(rStr.status, 'OK');
    assert.equal(rStr.enabled, false);

    const res503 = await assertPlatformWalletEnabled(db, { 'Access-Control-Allow-Origin': '*' });
    assert.ok(res503 instanceof Response);
    assert.equal(res503.status, 503);
    const j503: any = await res503.json();
    assert.equal(j503.code, 'PLATFORM_WALLET_DISABLED');

    assert.equal(getEffectiveDirectSepayFeePct({ platform_wallet_enabled: false, direct_sepay_fee_pct: 5 }), 0);
    assert.equal(getEffectiveDirectSepayFeePct({ platform_wallet_enabled: true, direct_sepay_fee_pct: 5 }), 5);
  });

  // ── 2. Migration 0090 Idempotency ──
  await step('Contract 2: Migration 0090 sets platform_wallet_enabled=false if missing without overwriting true', async () => {
    const sql0090 = fs.readFileSync(
      path.resolve(process.cwd(), 'functions/migrations/0090_platform_wallet_kill_switch_v1.sql'),
      'utf8'
    );
    sqlite
      .prepare("UPDATE system_settings SET value = '{\"hold_hours\":72,\"direct_sepay_fee_pct\":3}' WHERE key = 'wcg_marketplace_config_v1'")
      .run();
    sqlite.exec(sql0090);
    const afterMissing = JSON.parse(
      (sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1'").get() as any).value
    );
    assert.equal(afterMissing.platform_wallet_enabled, false);
    assert.equal(afterMissing.hold_hours, 72);
    assert.equal(afterMissing.direct_sepay_fee_pct, 3);
    const migRow = sqlite
      .prepare("SELECT id FROM schema_migrations WHERE id = '0090_platform_wallet_kill_switch_v1'")
      .get() as any;
    assert.equal(migRow?.id, '0090_platform_wallet_kill_switch_v1');

    // Now set true and re-run 0090 SQL: must NOT overwrite true -> false
    setPlatformWalletFlag(sqlite, true, { direct_sepay_fee_pct: 4 });
    sqlite.exec(sql0090);
    const rStillOn = await readPlatformWalletEnabledStrict(db);
    assert.equal(rStillOn.enabled, true);

    // Reset OFF for subsequent kill-switch tests
    setPlatformWalletFlag(sqlite, false, { direct_sepay_fee_pct: 4, direct_sepay_debt_limit_core: 500000 });
  });

  // ── 3 & 4. Admin seller-config, brand, portal-config ──
  await step('Contracts 3 & 4: RBAC toggle, PLATFORM_WALLET_TOGGLE audit, brand ETag & portal-config', async () => {
    // Non-super admin GET sees platform_wallet_enabled + can_manage_platform_wallet=false
    const getAdminRes = await sellerConfigApi.onRequestGet({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'GET', adminToken),
      env,
    } as any);
    assert.equal(getAdminRes.status, 200);
    const getAdminJson: any = await getAdminRes.json();
    assert.equal(getAdminJson.config.platform_wallet_enabled, false);
    assert.equal(getAdminJson.can_manage_platform_wallet, false);

    // Non-super admin PUT trying to toggle -> 403 SUPER_ADMIN_REQUIRED
    const putAdminRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', adminToken, {
        platform_wallet_enabled: true,
      }),
      env,
    } as any);
    assert.equal(putAdminRes.status, 403);
    assert.equal(((await putAdminRes.json()) as any).code, 'SUPER_ADMIN_REQUIRED');

    // SUPER_ADMIN invalid non-boolean -> 400 INVALID_PLATFORM_WALLET_ENABLED
    const badTypeRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: 'true',
      }),
      env,
    } as any);
    assert.equal(badTypeRes.status, 400);
    assert.equal(((await badTypeRes.json()) as any).code, 'INVALID_PLATFORM_WALLET_ENABLED');

    // Brand GET when OFF
    const bOff = await brandApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/brand', 'GET'),
      env,
    } as any);
    assert.equal(bOff.status, 200);
    const bOffEtag = bOff.headers.get('ETag') || '';
    const bOffJson: any = await bOff.json();
    assert.equal(bOffJson.features.platform_wallet_enabled, false);

    // Portal config when OFF: fee pct must be forced to 0
    const pOff = await portalConfigApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/portal-config', 'GET'),
      env,
    } as any);
    const pOffJson: any = await pOff.json();
    assert.equal(pOffJson.portal_config.platform_wallet_enabled, false);
    assert.equal(pOffJson.highlights.platform_wallet_enabled, false);
    assert.equal(pOffJson.highlights.direct_sepay_fee_pct, 0);

    // SUPER_ADMIN toggles ON -> audit logged + brand ETag changes -> toggle back OFF
    const toggleOnRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        platform_wallet_enabled: true,
        direct_sepay_fee_pct: 4,
      }),
      env,
    } as any);
    assert.equal(toggleOnRes.status, 200);
    const toggleOnJson: any = await toggleOnRes.json();
    assert.equal(toggleOnJson.config.platform_wallet_enabled, true);
    assert.equal(toggleOnJson.can_manage_platform_wallet, true);

    const bOn = await brandApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/brand', 'GET', undefined, undefined, {
        'If-None-Match': bOffEtag,
      }),
      env,
    } as any);
    assert.equal(bOn.status, 200);
    assert.notEqual(bOn.headers.get('ETag'), bOffEtag);
    assert.equal(((await bOn.json()) as any).features.platform_wallet_enabled, true);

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
    const audits = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'PLATFORM_WALLET_TOGGLE'")
      .get() as any;
    assert.ok(Number(audits.cnt) >= 2);
  });

  // ── 5. Core Checkout & Zero Fallback to CORE ──
  await step('Contract 5: Core endpoints fail-closed 503 & multi checkout zero CORE fallback', async () => {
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

    // multi: reject payment_preference CORE -> 503
    const mCore = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        payment_preference: 'CORE',
      }),
      env,
    } as any);
    assert.equal(mCore.status, 503);
    assert.equal(((await mCore.json()) as any).code, 'PLATFORM_WALLET_DISABLED');

    // multi: reject platform_voucher_code -> 400 PLATFORM_VOUCHER_REQUIRES_WALLET
    const mPv = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        platform_voucher_code: 'PLAT10',
      }),
      env,
    } as any);
    assert.equal(mPv.status, 400);
    assert.equal(((await mPv.json()) as any).code, 'PLATFORM_VOUCHER_REQUIRES_WALLET');

    // multi: reject affiliate item -> 400 AFFILIATE_REQUIRES_PLATFORM_WALLET
    const mAff = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_aff' }],
      }),
      env,
    } as any);
    assert.equal(mAff.status, 400);
    assert.equal(((await mAff.json()) as any).code, 'AFFILIATE_REQUIRES_PLATFORM_WALLET');

    // multi: shop without QR or MoMo -> 400 SELLER_DIRECT_GATEWAY_REQUIRED (NOT fallback to CORE!)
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

    // multi: MoMo-only shop without explicit paymentPreference -> routes to DIRECT_MOMO / MOMO_DIRECT (never CORE)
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

    // gateway-init: unsupported gateway omits CORE in fallback_methods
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

    // gateway-init MoMo failure (bad credentials) returns 500/502 WITHOUT 'CORE' fallback & WITHOUT reverting order to CORE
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

    // multi: Direct QR checkout succeeds even though shop has fee_debt_core > debt_limit (debt lock bypassed when wallet OFF)
    const mQr = await sellerOrdersMultiApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller-orders/multi', 'POST', buyerToken, {
        items: [{ product_id: 'prod_qr' }],
        shipping_name: 'Nguyen A',
        shipping_phone: '0901112223',
        shipping_address: '123 Test St',
      }),
      env,
    } as any);
    assert.equal(mQr.status, 200);
    const mQrJson: any = await mQr.json();
    assert.equal(mQrJson.parent_order.payment_channel, 'DIRECT_SEPAY');
  });

  // ── 6. SePay Webhook, Sync & Store Manage ──
  await step('Contract 6: Platform SePay webhook IGNORED_WALLET_DISABLED, sync strip & reconcile RBAC', async () => {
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

    const afterBal = (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_buyer'").get() as any).balance;
    assert.equal(afterBal, beforeBal);
    const txRow = sqlite
      .prepare("SELECT status, amount_in FROM sepay_transactions WHERE transaction_id = 'TX_WG_OFF_001'")
      .get() as any;
    assert.equal(txRow?.status, 'IGNORED_WALLET_DISABLED');
    const whAudit = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'SEPAY_WEBHOOK_IGNORED_WALLET_DISABLED'")
      .get() as any;
    assert.ok(Number(whAudit.cnt) >= 1);

    // Sync public strip
    sqlite
      .prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_admin_sepay_v4', '{\"bankName\":\"TPBank\",\"accountNumber\":\"123456789\",\"isConnected\":true}')")
      .run();
    const syncGuestJson: any = await (
      await syncApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/sync?nocache=1', 'GET'),
        env,
      } as any)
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

    // store/manage reconcile_member_balance: scoped key denied 403 + security_logs audit; SUPER_ADMIN succeeds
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
    const deniedAud = sqlite
      .prepare("SELECT COUNT(*) AS cnt FROM security_logs WHERE action = 'RECONCILE_MEMBER_BALANCE_DENIED'")
      .get() as any;
    assert.ok(Number(deniedAud.cnt) >= 1);

    const recOk = await storeManageApi.onRequestPost({
      request: makeReq('https://admin-universal-mall.pages.dev/api/store/manage', 'POST', superToken, {
        action: 'reconcile_member_balance',
        member_id: 'usr_wg_buyer',
        balance: 500000,
      }),
      env,
    } as any);
    assert.equal(recOk.status, 200);
  });

  // ── 7. Sponsored, Affiliate, Deal Hunter, Missions, Telegram Bot, Refunds & SePay Debt ──
  await step('Contract 7a: Sponsored & Affiliate fail-closed + cron wind-down', async () => {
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

    // GET /api/sponsored/zones stays active
    const zRes = await handleSponsoredRequest(
      { request: makeReq('https://universal-mall-shop.pages.dev/api/sponsored/zones', 'GET'), env } as any,
      ['zones']
    );
    assert.equal(zRes.status, 200);

    // Expired auto_renew=1 campaign completes without debiting balance when wallet OFF
    sqlite
      .prepare(
        `INSERT INTO sponsored_campaigns (id, advertiser_type, owner_member_id, seller_id, zone_id, target_industry_id, product_id, purchase_mode, wallet_source, duration_days, daily_rate_core, total_paid_core, current_term_paid_core, moderation_status, status, auto_renew, starts_at, ends_at, created_at, updated_at)
         VALUES ('cmp_wg_renew', 'INTERNAL_SHOP', 'usr_wg_s1', 'sel_qr', 'FLASH_SALE_TOP', 'game', 'prod_qr', 'FIXED', 'MEMBER_CORE', 1, 50000, 50000, 50000, 'APPROVED', 'ACTIVE', 1, datetime('now', '-2 days'), datetime('now', '-1 hour'), datetime('now', '-2 days'), datetime('now', '-1 hour'))`
      )
      .run();
    const s1Before = (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_s1'").get() as any).balance;
    const syncCronRes = await syncOosPauseAndAutoRenew(db);
    assert.equal(syncCronRes.auto_renewed, 0);
    const cmpStatus = (sqlite.prepare("SELECT status FROM sponsored_campaigns WHERE id = 'cmp_wg_renew'").get() as any).status;
    assert.equal(cmpStatus, 'COMPLETED');
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_s1'").get() as any).balance, s1Before);

    // Past HELD bid still refunds when wallet OFF (wind-down safety)
    sqlite
      .prepare(
        `INSERT INTO sponsored_auction_bids (id, campaign_id, owner_member_id, seller_id, zone_id, target_industry_id, auction_date, bid_amount_core, wallet_source, hold_status, created_at, updated_at)
         VALUES ('bid_wg_past', 'cmp_wg_renew', 'usr_wg_s1', 'sel_qr', 'FLASH_SALE_TOP', 'game', '2025-01-01', 25000, 'MEMBER_CORE', 'HELD', datetime('now'), datetime('now'))`
      )
      .run();
    const aucRes = await settleDailyAuctions(db, '2026-12-12');
    assert.ok(aucRes.refunded_expired_past >= 1);
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_wg_s1'").get() as any).balance, s1Before + 25000);

    // Affiliate mutating endpoints fail-closed 503
    for (const [fn, req] of [
      [affListingsApi.onRequestPost, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', 'POST', seller1Token, {})],
      [affListingIdApi.onRequestPut, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings/l_1', 'PUT', seller1Token, {})],
      [affRequestsApi.onRequestPost, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/requests', 'POST', seller1Token, {})],
      [affApproveApi.onRequestPost, makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/requests/r_1/approve', 'POST', seller1Token, {})],
    ] as const) {
      const r = await (fn as any)({ params: { id: 'id_1' }, request: req, env });
      assert.equal(r.status, 503);
      assert.equal(((await r.json()) as any).code, 'PLATFORM_WALLET_DISABLED');
    }
    const affGetRes = await affListingsApi.onRequestGet({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', 'GET', seller1Token),
      env,
    } as any);
    assert.equal(affGetRes.status, 200);
  });

  await step('Contract 7b: Deal Hunter forces core_cashback=false & estimated_cashback_core=0 while 4 mechanisms stay ON', async () => {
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

    // Seed D1 curated offer for resolve test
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
  });

  await step('Contract 7c: Missions hide & block WALLET_BALANCE while keeping CODE missions active', async () => {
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

    // Public GET hides WALLET_BALANCE, keeps CODE
    const pubList: any = await (
      await missionsIndexApi.onRequestGet({
        request: makeReq('https://universal-mall-shop.pages.dev/api/missions', 'GET'),
        env,
      } as any)
    ).json();
    const ids = (pubList.missions || []).map((m: any) => m.id);
    assert.ok(ids.includes('ms_wg_code'));
    assert.ok(!ids.includes('ms_wg_wallet'));

    // Public detail hides WALLET_BALANCE -> 404
    const pubDetail = await missionDetailApi.onRequestGet({
      params: { id: 'ms_wg_wallet' },
      request: makeReq('https://universal-mall-shop.pages.dev/api/missions/ms_wg_wallet', 'GET'),
      env,
    } as any);
    assert.equal(pubDetail.status, 404);

    // Admin create WALLET_BALANCE -> 503
    const createWallet = await missionsIndexApi.onRequestPost({
      request: makeReq('https://admin-universal-mall.pages.dev/api/missions', 'POST', superToken, {
        title: 'New Wallet Mission',
        reward_type: 'WALLET_BALANCE',
        reward_value: 5000,
      }),
      env,
    } as any);
    assert.equal(createWallet.status, 503);

    // Submit & Approve WALLET_BALANCE -> 503 / PLATFORM_WALLET_DISABLED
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

    // CODE mission works
    const subCode = await missionSubmitApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/missions/submit', 'POST', buyerToken, {
        mission_id: 'ms_wg_code',
        proof_link: 'https://facebook.com/post/999',
      }),
      env,
    } as any);
    assert.equal(subCode.status, 201);
    const subRow = sqlite
      .prepare("SELECT id FROM mission_submissions WHERE mission_id = 'ms_wg_code' LIMIT 1")
      .get() as any;
    const appCode = await executeApproveReward(db, subRow.id, 'ADMIN');
    assert.equal(appCode.success, true);
    assert.equal(appCode.rewardDelivered, 'GIFT-CODE-OK');
  });

  await step('Contract 7d: Seller Telegram Bot hides Core UI & rejects link/b:core/c:core while VietQR works', async () => {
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
    const startMarkup = JSON.stringify(startMsg?.reply_markup || {});
    assert.ok(startMarkup.includes('p:chat:0'));
    assert.ok(!startMarkup.includes('u:link'));
    assert.ok(!String(startMsg?.text || '').includes('Ví Core'));

    await processSellerTelegramUpdate({
      db,
      env: botEnv,
      bot: botRow,
      seller: sellerRow,
      botToken: '123456:TESTTOKEN_SYNTHETIC',
      origin: 'https://universal-mall-shop.pages.dev',
      update: { callback_query: { id: 'cb_1', from: { id: 90001 }, message: { chat: { id: 90001 } }, data: 'i:prod_tg_dig' } },
    });
    const detailMsg = sentPayloads.find((p) => JSON.stringify(p?.reply_markup || {}).includes('b:sepay:prod_tg_dig'));
    assert.ok(detailMsg, 'sendProductDetail should include VietQR button b:sepay:prod_tg_dig');
    const detailMarkup = JSON.stringify(detailMsg.reply_markup || {});
    assert.ok(!detailMarkup.includes('b:core:prod_tg_dig'));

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
  });

  await step('Contract 7e: Direct refunds & pay-debt blocked when OFF, pre-existing CORE wind-down & 0% SePay fee active', async () => {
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

    // Pre-existing CORE order wind-down STILL allowed!
    sqlite.prepare("UPDATE sellers SET pending_balance_core = 50000 WHERE id = 'sel_qr'").run();
    const coreLedger = sqlite
      .prepare(
        `INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
         VALUES ('sl_wg_core_1', 'sel_qr', 'ord_core_rep', 'HOLD', 50000, 50000, 0, 0, 'SYSTEM', 'Hold', datetime('now'))`
      )
      .run();
    assert.ok(coreLedger);
    const coreWindDown = await resolveAdminDispute(db, {
      orderId: 'ord_core_rep',
      resolution: 'REFUND',
      adminId: 'adm_wg_super',
      note: 'Wind down pre-existing CORE order',
    });
    assert.equal(coreWindDown.success, true, `coreWindDown failed: ${JSON.stringify(coreWindDown)}`);

    // SePay pay-debt blocked 503 when OFF
    const debtRes = await payDebtApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', 'POST', seller1Token, {
        amount_core: 1000,
      }),
      env,
    } as any);
    assert.equal(debtRes.status, 503);
    assert.equal(((await debtRes.json()) as any).code, 'PLATFORM_WALLET_DISABLED');

    // Debt >= limit bypassed when wallet OFF & settlement charges 0% fee
    const sepayCfg = sqlite.prepare("SELECT * FROM seller_sepay_configs WHERE seller_id = 'sel_qr'").get() as any;
    const eligOff = evaluateSellerQrEligibility({
      sepayConfig: sepayCfg,
      marketplaceConfig: { ...DEFAULT_MARKETPLACE_CONFIG, platform_wallet_enabled: false, direct_sepay_debt_limit_core: 500000 },
    });
    assert.equal(eligOff.eligible, true);

    // Expired order cleanup still works
    await checkAndExpireSellerOrdersD1(db, 'non_existent');
  });

  console.log(`\n🎉 ALL ${passed} CHECKS PASSED IN test_platform_wallet_kill_switch.ts!`);
}

main().catch((err) => {
  console.error('❌ Uncaught error in test_platform_wallet_kill_switch.ts:', err);
  process.exit(1);
});
