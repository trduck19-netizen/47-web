/**
 * Suite #60 — Comprehensive Admin 3-Tier API RBAC + Personal User Account API & Manual Payment Switch
 * Runs against real Cloudflare Pages Function handlers + production D1 schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  createSignedToken,
  hashPasswordPBKDF2,
} from '../../functions/services/auth_service';
import {
  ADMIN_SCOPE_BUNDLES,
  TIER0_RESTRICTED_SCOPES as BACKEND_TIER0_SCOPES,
  computeSha256,
  hasScope,
  verifyAdminAuth,
} from '../../functions/services/mission_service';
import {
  TIER0_RESTRICTED_SCOPE_LIST,
  TIER0_RESTRICTED_SCOPES as SHARED_TIER0_SCOPES,
} from '../../src/shared/tier0Scopes';
import {
  ALL_USER_AI_SCOPES,
  enforceUserApiPaymentGuard,
  resolveUserAiEndpointPolicy,
  verifyUserAiApiAccess,
} from '../../functions/services/user_ai_api_service';
import { authenticateMarketingAuditor } from '../../functions/services/marketingAuditService';

import * as migrateApi from '../../functions/api/migrate';
import * as translationsApi from '../../functions/api/translations/index';
import * as floatingNotifApi from '../../functions/api/admin/floating-notification';
import * as apiKeysIndexApi from '../../functions/api/api-keys/index';
import * as apiKeysIdApi from '../../functions/api/api-keys/[id]';
import * as apiKeysSetPermApi from '../../functions/api/api-keys/set-permissions';
import * as missionsAiKeysApi from '../../functions/api/missions/ai-keys';
import * as adminMemberIdApi from '../../functions/api/admin/members/[id]';
import * as adminMemberBanApi from '../../functions/api/admin/members/[id]/ban';
import * as adminMemberUnbanApi from '../../functions/api/admin/members/[id]/unban';
import * as adminMemberResetPwApi from '../../functions/api/admin/members/[id]/reset-password';
import * as adminAdjustBalanceApi from '../../functions/api/admin/members/adjust-balance';
import * as adminSepayCreditApi from '../../functions/api/admin/sepay-credit';
import { syncTransactionsToD1 } from '../../functions/services/d1_service';
import * as adminAutomationTestApi from '../../functions/api/admin/automation/test';
import * as sellerIndexApi from '../../functions/api/seller/index';
import * as sellerFinanceIndexApi from '../../functions/api/seller/finance/index';
import * as sellerWithdrawalsApi from '../../functions/api/seller/finance/withdrawals';
import * as sellerSepayIndexApi from '../../functions/api/seller/sepay/index';
import * as sellerSepayTxApi from '../../functions/api/seller/sepay/transactions';
import * as sellerSepayTestApi from '../../functions/api/seller/sepay/test-connection';
import * as sellerMomoIndexApi from '../../functions/api/seller/momo/index';
import * as sellerMomoTxApi from '../../functions/api/seller/momo/transactions';
import * as sellerMomoTestApi from '../../functions/api/seller/momo/test-connection';
import * as giveawaysClaimApi from '../../functions/api/giveaways/claim';
import workerEntry from '../../functions/_worker';
import * as adminReviewsApi from '../../functions/api/admin/reviews/index';
import * as notifLogsApi from '../../functions/api/notifications/logs';
import * as giveawaySimApi from '../../functions/api/giveaways/simulate';
import * as auditCountersApi from '../../functions/api/admin/audit-counters';
import * as tempTokenApi from '../../functions/api/admin/temporary-token';
import * as freeCodesApi from '../../functions/api/admin/free-codes/index';
import * as utilitiesApi from '../../functions/api/admin/utilities/index';
import * as platformLeadIdApi from '../../functions/api/platform-leads/[id]';
import * as sellerConfigApi from '../../functions/api/admin/seller-config';

import * as userAiKeysIndexApi from '../../functions/api/user/ai-keys/index';
import * as userAiKeysIdApi from '../../functions/api/user/ai-keys/[id]';
import * as userAiKeysRevokeAllApi from '../../functions/api/user/ai-keys/revoke-all';
import * as authMeApi from '../../functions/api/auth/me';
import * as verifyEmailApi from '../../functions/api/auth/verify-email';
import * as ordersCreateApi from '../../functions/api/orders/create';
import * as ordersCreateQrApi from '../../functions/api/orders/create-qr';
import * as sellerOrdersApi from '../../functions/api/seller-orders/index';
import * as payCoreApi from '../../functions/api/seller-orders/multi/[id]/pay-core';
import * as gatewayInitApi from '../../functions/api/seller-orders/multi/[id]/gateway-init';
import * as verifySepayApi from '../../functions/api/seller-orders/multi/[id]/verify-sepay';
import * as sellerSepayPayDebtApi from '../../functions/api/seller/sepay/pay-debt';
import * as sellerWithdrawApi from '../../functions/api/seller/finance/withdraw';
import * as sellerResolveReportApi from '../../functions/api/seller/orders/[id]/resolve-report';
import * as gameCommentIdApi from '../../functions/api/games/[slug]/comments/[id]';
import { handlePortalMessagingRequest } from '../../functions/api/messages/_router';
import { handleSponsoredRequest } from '../../functions/api/sponsored/_router';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_suite60_jwt_secret_key_for_unit_test_001';
const TEST_PEPPER = 'synthetic_suite60_password_pepper_001';
const TEST_MASTER_KEY = 'synthetic_suite60_master_admin_api_key_000001';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

async function seedAdminKey(
  raw: any,
  id: string,
  rawKey: string,
  scope: string,
  name = 'Test Key'
) {
  const hash = await computeSha256(rawKey);
  raw
    .prepare(
      `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, '', 1, datetime('now'))`
    )
    .run(id, name, hash, `${rawKey.slice(0, 10)}••••`, scope);
}

async function main() {
  console.log('=== Suite #60: Admin 3-Tier API RBAC & Personal User Account API ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    PASSWORD_PEPPER: TEST_PEPPER,
    ADMIN_API_KEY: TEST_MASTER_KEY,
    MARKETPLACE_CODE_KEY: 'synthetic_suite60_code_key_32chars_00000001',
  };

  // Seed Members (Super Admin, Regular Admin, Password Buyer/Seller, Google OAuth User)
  const superToken = await createSignedToken('usr_s60_super', TEST_JWT_SECRET);
  const regAdminToken = await createSignedToken('usr_s60_admin', TEST_JWT_SECRET);
  const userPassToken = await createSignedToken('usr_s60_member', TEST_JWT_SECRET);
  const userOauthToken = await createSignedToken('usr_s60_oauth', TEST_JWT_SECRET);

  const memberPwHash = await hashPasswordPBKDF2('MySecretPass!60', TEST_PEPPER);

  sqlite
    .prepare(
      `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, datetime('now'))`
    )
    .run('usr_s60_super', 's60_super', 'Super Admin', 'Super Admin', 'super60@example.com', 'SUPER_ADMIN', 0, memberPwHash, superToken);
  sqlite
    .prepare(
      `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, datetime('now'))`
    )
    .run('usr_s60_admin', 's60_admin', 'Regular Admin', 'Regular Admin', 'admin60@example.com', 'ADMIN', 0, memberPwHash, regAdminToken);
  sqlite
    .prepare(
      `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, datetime('now'))`
    )
    .run('usr_s60_member', 's60_member', 'Member 60', 'Member 60', 'member60@example.com', 'MEMBER', 500000, memberPwHash, userPassToken);
  sqlite
    .prepare(
      `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, '', ?, datetime('now'))`
    )
    .run('usr_s60_oauth', 's60_oauth', 'OAuth User 60', 'OAuth User 60', 'oauth60@example.com', 'MEMBER', 300000, userOauthToken);

  // Seed Seller for usr_s60_member (for withdraw & pay-debt tests)
  sqlite
    .prepare(
      `INSERT INTO sellers (
         id, owner_member_id, name, slug, status, available_balance_core,
         bank_name, bank_account, bank_account_name, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 'ACTIVE', ?, 'Vietcombank', '0123456789', 'NGUYEN VAN TEST', datetime('now'), datetime('now'))`
    )
    .run('sel_s60_shop', 'usr_s60_member', 'Suite 60 Shop', 'suite-60-shop', 120000);

  sqlite
    .prepare(
      `INSERT INTO seller_sepay_configs (seller_id, is_enabled, fee_debt_core, updated_at)
       VALUES ('sel_s60_shop', 1, 25000, datetime('now'))`
    )
    .run();

  // Seed Product & Inventory Code for orders/create test
  sqlite
    .prepare(
      `INSERT INTO store_products (id, title, game_slug, game_name, current_price, original_price, is_active, created_at)
       VALUES ('sp_s60_1', 'Gói Test 60', 'test-game', 'Test Game', 30000, 30000, 1, datetime('now'))`
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO inventory_codes (id, product_id, code_content, status, created_at)
       VALUES ('ic_s60_1', 'sp_s60_1', 'CODE-S60-ALPHA', 'AVAILABLE', datetime('now'))`
    )
    .run();

  // Seed Scoped Admin Keys
  const kAdminFull = 'wcg_adm_suite60_full_0000000000000000000001';
  const kMissions = 'wcg_mis_suite60_only_0000000000000000000002';
  const kApiKeysOnly = 'wcg_sec_suite60_apikeys_0000000000000000003';
  const kMembersOnly = 'wcg_mem_suite60_only_0000000000000000000004';
  const kReviews = 'wcg_rev_suite60_only_0000000000000000000005';
  const kNotif = 'wcg_ntf_suite60_only_0000000000000000000006';
  const kDiag = 'wcg_dig_suite60_only_0000000000000000000007';
  const kMaint = 'wcg_mnt_suite60_only_0000000000000000000008';
  const kTranslations = 'wcg_trn_suite60_only_0000000000000000000009';
  const kFloating = 'wcg_flt_suite60_only_0000000000000000000010';
  const kFreeCodes = 'wcg_fcd_suite60_only_0000000000000000000011';
  const kUtilities = 'wcg_utl_suite60_only_0000000000000000000012';
  const kMarketingAudit = 'wcg_mka_suite60_only_0000000000000000000013';
  const kBundleContent = 'wcg_bnd_suite60_content_0000000000000000014';
  const kWalletAdjust = 'wcg_wad_suite60_only_0000000000000000000015';

  await seedAdminKey(sqlite, 'ak_s60_full', kAdminFull, 'ADMIN_FULL', 'Admin Full 60');
  await seedAdminKey(sqlite, 'ak_s60_mis', kMissions, 'MISSIONS_FULL', 'Missions Only 60');
  await seedAdminKey(sqlite, 'ak_s60_ak', kApiKeysOnly, 'API_KEYS_FULL', 'ApiKeys Manager 60');
  await seedAdminKey(sqlite, 'ak_s60_mem', kMembersOnly, 'MEMBERS_FULL', 'Members Only 60');
  await seedAdminKey(sqlite, 'ak_s60_rev', kReviews, 'REVIEWS_MANAGE', 'Reviews Only 60');
  await seedAdminKey(sqlite, 'ak_s60_ntf', kNotif, 'NOTIFICATIONS_FULL', 'Notif Only 60');
  await seedAdminKey(sqlite, 'ak_s60_dig', kDiag, 'SYSTEM_DIAGNOSTICS_READ', 'Diag Only 60');
  await seedAdminKey(sqlite, 'ak_s60_mnt', kMaint, 'SYSTEM_MAINTENANCE_MANAGE', 'Maint Only 60');
  await seedAdminKey(sqlite, 'ak_s60_trn', kTranslations, 'TRANSLATIONS_MANAGE', 'Translations Only 60');
  await seedAdminKey(sqlite, 'ak_s60_flt', kFloating, 'FLOATING_NOTIFICATIONS_MANAGE', 'Floating Only 60');
  await seedAdminKey(sqlite, 'ak_s60_fcd', kFreeCodes, 'FREE_CODES_FULL', 'FreeCodes Only 60');
  await seedAdminKey(sqlite, 'ak_s60_utl', kUtilities, 'UTILITIES_FULL', 'Utilities Only 60');
  await seedAdminKey(sqlite, 'ak_s60_mka', kMarketingAudit, 'MARKETING_AUDIT_READ', 'MarketingAudit Only 60');
  await seedAdminKey(sqlite, 'ak_s60_bnd', kBundleContent, 'BUNDLE_CONTENT_SEO', 'Bundle Content 60');
  await seedAdminKey(sqlite, 'ak_s60_wad', kWalletAdjust, 'WALLET_ADJUST_MANAGE', 'Wallet Adjust 60');

  // ---------------------------------------------------------------------------
  // 1. Admin 3-Tier Scope Engine & Zero Inverted Escalations
  // ---------------------------------------------------------------------------
  await step('Admin 3-tier hasScope(), 6 role bundles, ADMIN_FULL 100%, zero inverted escalations', () => {
    assert.equal(Object.keys(ADMIN_SCOPE_BUNDLES).length, 6);

    const allCriticalTargets = [
      'REVIEWS_MANAGE',
      'ORDERS_DISPUTES_MANAGE',
      'ESCROW_MANAGE',
      'WALLET_ADJUST_MANAGE',
      'MARKETING_AUDIT_READ',
      'TRANSLATIONS_MANAGE',
      'FLOATING_NOTIFICATIONS_MANAGE',
      'HOMEPAGE_SECTIONS_READ',
      'HOMEPAGE_SECTIONS_MANAGE',
      'SYSTEM_SETTINGS_FULL',
      'SYSTEM_DIAGNOSTICS_READ',
      'SYSTEM_MAINTENANCE_MANAGE',
      'API_KEYS_FULL',
      'MESSAGES_OVERSIGHT',
      'CARRIER_API_MANAGE',
      'SELLER_SEPAY_MANAGE',
    ];
    for (const sc of allCriticalTargets) {
      assert.equal(hasScope('ADMIN_FULL', sc), true, `ADMIN_FULL must cover ${sc}`);
    }

    // Bundles expand cleanly without Tier-0 leaks
    assert.equal(hasScope('BUNDLE_CONTENT_SEO', 'TRANSLATIONS_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_CONTENT_SEO', 'FLOATING_NOTIFICATIONS_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_CONTENT_SEO', 'WALLET_ADJUST_MANAGE'), false);
    assert.equal(hasScope('BUNDLE_CONTENT_SEO', 'API_KEYS_FULL'), false);

    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'REVIEWS_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'ESCROW_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'API_KEYS_FULL'), false);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'SYSTEM_SETTINGS_FULL'), false);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'WALLET_ADJUST_MANAGE'), false);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'SYSTEM_MAINTENANCE_MANAGE'), false);

    assert.equal(hasScope('BUNDLE_FINANCE_WALLET', 'WALLET_ADJUST_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_FINANCE_WALLET', 'ESCROW_MANAGE'), true);

    // Zero inverted escalations
    assert.equal(hasScope('MARKETPLACE_RATINGS_MANAGE', 'MARKETPLACE_MANAGE'), false);
    assert.equal(hasScope('STORE_FULL', 'WALLET_MANAGE'), false);
    assert.equal(hasScope('STORE_FULL', 'MEMBERS_FULL'), false);
    assert.equal(hasScope('HOMEPAGE_SECTIONS_MANAGE', 'SYSTEM_SETTINGS_FULL'), false);
    assert.equal(hasScope('WALLET_MANAGE', 'WALLET_ADJUST_MANAGE'), false);
    assert.equal(hasScope('SHIPPING_FULL', 'CARRIER_API_MANAGE'), false);
    assert.equal(hasScope('CARRIER_API_MANAGE', 'SHIPPING_FULL'), true);
    assert.equal(hasScope('SEPAY_FULL', 'SELLER_SEPAY_MANAGE'), true);
    assert.equal(hasScope('SELLER_SEPAY_MANAGE', 'SELLER_GATEWAYS_MANAGE'), true);
  });

  // ---------------------------------------------------------------------------
  // 2. Legacy 0-Auth & Privilege Escalation Locks
  // ---------------------------------------------------------------------------
  await step('GET /api/migrate permanently locked 403; /api/translations POST gated; /api/admin/floating-notification D1+audit', async () => {
    const migRes = await migrateApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/migrate', {
        headers: { 'X-Admin-Key': TEST_MASTER_KEY },
      }),
      env,
    } as any);
    assert.equal(migRes.status, 403);

    // Unauth POST /api/translations -> 401
    const trUnauth = await translationsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/translations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ object_type: 'category', object_id: 's60', field: 'name', language: 'en', content: 'Hacked' }),
      }),
      env,
    } as any);
    assert.equal(trUnauth.status, 401);

    // MISSIONS_FULL key POST /api/translations -> 403
    const trMis = await translationsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/translations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMissions },
        body: JSON.stringify({ object_type: 'category', object_id: 's60', field: 'name', language: 'en', content: 'Blocked' }),
      }),
      env,
    } as any);
    assert.equal(trMis.status, 403);

    // TRANSLATIONS_MANAGE key POST + GET -> 200
    const trOk = await translationsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/translations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kTranslations },
        body: JSON.stringify({ object_type: 'category', object_id: 's60', field: 'name', language: 'en', content: 'Suite 60 Cat' }),
      }),
      env,
    } as any);
    assert.equal(trOk.status, 200);
    const trGet = await translationsApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/translations?lang=en'),
      env,
    } as any);
    assert.equal(trGet.status, 200);

    // Floating notification: MISSIONS_FULL -> 403; FLOATING_NOTIFICATIONS_MANAGE -> 200 + security_logs WARN
    const flBad = await floatingNotifApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/floating-notification', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMissions },
        body: JSON.stringify({ config: { enabled: true, title: 'No' } }),
      }),
      env,
    } as any);
    assert.equal(flBad.status, 403);

    const flOk = await floatingNotifApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/floating-notification', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kFloating },
        body: JSON.stringify({ config: { enabled: true, title: 'S60 Notice', message: 'Hello' } }),
      }),
      env,
    } as any);
    assert.equal(flOk.status, 200);
    const flLog: any = sqlite
      .prepare("SELECT severity FROM security_logs WHERE action = 'FLOATING_NOTIFICATION_UPDATE' LIMIT 1")
      .get();
    assert.equal(flLog?.severity, 'INFO');

    // BUNDLE_CONTENT_SEO can read floating notification too
    const flBundleGet = await floatingNotifApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/floating-notification', {
        headers: { 'X-Api-Key': kBundleContent },
      }),
      env,
    } as any);
    assert.equal(flBundleGet.status, 200);
  });

  await step('MISSIONS_FULL blocked on /api/api-keys, /api/missions/ai-keys, /api/platform-leads/:id, adjust-balance; SUPER_ADMIN promotion guard', async () => {
    const akGetMis = await apiKeysIndexApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', { headers: { 'X-Api-Key': kMissions } }),
      env,
    } as any);
    assert.equal(akGetMis.status, 403);

    const akPostMis = await apiKeysIndexApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMissions },
        body: JSON.stringify({ key_name: 'Escalate', scope: 'NEWS_FULL' }),
      }),
      env,
    } as any);
    assert.equal(akPostMis.status, 403);

    const akDelMis = await apiKeysIdApi.onRequestDelete({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/ak_s60_rev', {
        method: 'DELETE',
        headers: { 'X-Api-Key': kMissions },
      }),
      params: { id: 'ak_s60_rev' },
      env,
    } as any);
    assert.equal(akDelMis.status, 403);

    // /api/missions/ai-keys: MISSIONS_FULL -> 403; API_KEYS_FULL requesting FULL -> 403; API_KEYS_FULL default -> MISSIONS_REVIEW
    const makMis = await missionsAiKeysApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/missions/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMissions },
        body: JSON.stringify({ key_name: 'Escalated' }),
      }),
      env,
    } as any);
    assert.equal(makMis.status, 403);

    const makEscFull = await missionsAiKeysApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/missions/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
        body: JSON.stringify({ key_name: 'Try Full', scope: 'FULL' }),
      }),
      env,
    } as any);
    assert.equal(makEscFull.status, 403);

    const makSafe = await missionsAiKeysApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/missions/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
        body: JSON.stringify({ key_name: 'Reviewer Default' }),
      }),
      env,
    } as any);
    assert.equal(makSafe.status, 201);
    const makSafeJson: any = await makSafe.json();
    assert.equal(makSafeJson.key?.scope, 'MISSIONS_REVIEW');

    // /api/platform-leads/:id: MISSIONS_FULL blocked 403
    const plMis = await platformLeadIdApi.onRequestPatch({
      request: new Request('https://admin-universal-mall.pages.dev/api/platform-leads/lead_none', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMissions },
        body: JSON.stringify({ status: 'CONTACTED' }),
      }),
      params: { id: 'lead_none' },
      env,
    } as any);
    assert.equal(plMis.status, 403);

    // /api/admin/members/:id: MEMBERS_FULL cannot promote to SUPER_ADMIN (403)
    const promBad = await adminMemberIdApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_member', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
        body: JSON.stringify({ role: 'SUPER_ADMIN' }),
      }),
      params: { id: 'usr_s60_member' },
      env,
    } as any);
    assert.equal(promBad.status, 403);

    // /api/admin/members/adjust-balance: MEMBERS_FULL blocked (403), WALLET_ADJUST_MANAGE allowed (validation 400 passes auth)
    const adjBad = await adminAdjustBalanceApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/adjust-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
        body: JSON.stringify({ memberId: 'usr_s60_member', amount: 1000, type: 'ADD', reason: 'Test' }),
      }),
      env,
    } as any);
    assert.equal(adjBad.status, 403);

    const adjGoodAuth = await adminAdjustBalanceApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/adjust-balance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kWalletAdjust },
        body: JSON.stringify({ memberId: '', amount: 0 }),
      }),
      env,
    } as any);
    assert.equal(adjGoodAuth.status, 400); // Passed 403 auth gate, hit payload validation
  });

  // ---------------------------------------------------------------------------
  // 3. Newly Covered Admin Endpoints & Granular Sub-Scopes
  // ---------------------------------------------------------------------------
  await step('Newly covered Admin endpoints (reviews, notifications, giveaways/sim, diagnostics, temp-token, marketing audit) & granular sub-scopes', async () => {
    const revBad = await adminReviewsApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/reviews', { headers: { 'X-Api-Key': kMissions } }),
      env,
    } as any);
    assert.equal(revBad.status, 403);
    const revOk = await adminReviewsApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/reviews', { headers: { 'X-Api-Key': kReviews } }),
      env,
    } as any);
    assert.equal(revOk.status, 200);

    const ntfBad = await notifLogsApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/notifications/logs', { headers: { 'X-Api-Key': kMissions } }),
      env,
    } as any);
    assert.equal(ntfBad.status, 401);
    const ntfOk = await notifLogsApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/notifications/logs', { headers: { 'X-Api-Key': kNotif } }),
      env,
    } as any);
    assert.equal(ntfOk.status, 200);

    const simBad = await giveawaySimApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/giveaways/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kReviews },
        body: JSON.stringify({ bypassCooldown: true }),
      }),
      env,
    } as any);
    assert.equal(simBad.status, 401);

    const diagBad = await auditCountersApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/audit-counters', { headers: { 'X-Api-Key': kReviews } }),
      env,
    } as any);
    assert.equal(diagBad.status, 401);
    const diagOk = await auditCountersApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/audit-counters', { headers: { 'X-Api-Key': kDiag } }),
      env,
    } as any);
    assert.equal(diagOk.status, 200);

    const tmpRegAdmin = await tempTokenApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/temporary-token', {
        headers: { Authorization: `Bearer ${regAdminToken}` },
      }),
      env,
    } as any);
    assert.equal(tmpRegAdmin.status, 401);
    const tmpMaintOk = await tempTokenApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/temporary-token', {
        headers: { 'X-Api-Key': kMaint },
      }),
      env,
    } as any);
    assert.equal(tmpMaintOk.status, 200);

    // Marketing audit accepts D1 MARKETING_AUDIT_READ key
    const mkaOk = await authenticateMarketingAuditor(
      new Request('https://admin-universal-mall.pages.dev/api/crawler/marketing', {
        headers: { Authorization: `Bearer ${kMarketingAudit}` },
      }),
      env
    );
    assert.equal(mkaOk.authorized, true);

    // Granular isolation: FREE_CODES_FULL works on free-codes when legacy enabled, returns 410 when disabled; Auth/RBAC checked BEFORE 410 (ISSUE-424)
    const legacyEnv = { ...env, ENABLE_LEGACY_GAME_PORTAL: 'true' };
    const fcGoneWhenDisabled = await freeCodesApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/free-codes', { headers: { 'X-Api-Key': kFreeCodes } }),
      env,
    } as any);
    assert.equal(fcGoneWhenDisabled.status, 410);
    const fcOk = await freeCodesApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/free-codes', { headers: { 'X-Api-Key': kFreeCodes } }),
      env: legacyEnv,
    } as any);
    assert.equal(fcOk.status, 200);
    const fcOnUtil = await utilitiesApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/utilities', { headers: { 'X-Api-Key': kFreeCodes } }),
      env,
    } as any);
    assert.equal(fcOnUtil.status, 403);
    const utilOk = await utilitiesApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/utilities', { headers: { 'X-Api-Key': kUtilities } }),
      env,
    } as any);
    assert.equal(utilOk.status, 200);
    const utilOnFc = await freeCodesApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/free-codes', { headers: { 'X-Api-Key': kUtilities } }),
      env,
    } as any);
    assert.equal(utilOnFc.status, 403);
  });

  // ---------------------------------------------------------------------------
  // 4. Personal User Account API Keys: Creation forces payment OFF, Self-Manage Hard-Blocked,
  //    Admin Escalation Blocked, Profile Edits Allowed vs Password/Email Hard-Blocked
  // ---------------------------------------------------------------------------
  let userRawKey = '';
  let userKeyId = '';
  let oauthKeyId = '';

  await step('POST /api/user/ai-keys creates 12-scope key & ALWAYS forces payment OFF + 0 limits', async () => {
    const createRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          name: 'My Full Account Bot',
          scopes: ['full_account'],
          // Attacker tries to force payment ON during creation — server MUST ignore and keep OFF!
          wallet_permissions: { payment_enabled: true, auto_approve_pay: true, wallet_pay: true, seller_withdraw: true },
          daily_spend_limit: 9999999,
          daily_withdraw_limit: 9999999,
        }),
      }),
      env,
    });
    assert.equal(createRes.status, 200);
    const data: any = await createRes.json();
    assert.equal(data.success, true);
    userRawKey = data.key.rawKey;
    userKeyId = data.key.id;
    assert.ok(userRawKey.startsWith('wcg_ai_usr_'));
    assert.equal(data.key.scopes.length, ALL_USER_AI_SCOPES.length);
    assert.equal(data.key.wallet_permissions.payment_enabled, false);
    assert.equal(data.key.wallet_permissions.auto_approve_pay, false);
    assert.equal(data.key.wallet_permissions.wallet_pay, false);
    assert.equal(data.key.wallet_permissions.seller_withdraw, false);
    assert.equal(data.key.daily_spend_limit, 0);
    assert.equal(data.key.daily_withdraw_limit, 0);

    // Also create a key for SUPER_ADMIN member and verify it CANNOT authenticate as Admin!
    const superUserKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ name: 'Super Personal Key' }),
      }),
      env,
    });
    const superUserKeyJson: any = await superUserKeyRes.json();
    const superPersonalRaw = superUserKeyJson.key.rawKey;
    const escCheck = await verifyAdminAuth(
      new Request('https://admin-universal-mall.pages.dev/api/admin/settings', {
        headers: { Authorization: `Bearer ${superPersonalRaw}` },
      }),
      env,
      'SYSTEM_SETTINGS_FULL'
    );
    assert.equal(escCheck.authorized, false, 'Personal User API key of SUPER_ADMIN must NEVER escalate to Admin');

    // Create key for OAuth-only user
    const oauthCreate = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userOauthToken}` },
        body: JSON.stringify({ name: 'OAuth Assistant' }),
      }),
      env,
    });
    const oauthData: any = await oauthCreate.json();
    oauthKeyId = oauthData.key.id;
  });

  await step('User API Key hard-blocked from self-managing keys, changing password/email, or accessing Admin/Seller creds', async () => {
    const selfGet = await userAiKeysIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        headers: { 'X-User-AI-Key': userRawKey },
      }),
      env,
    });
    assert.equal(selfGet.status, 403);

    const selfEnablePay = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userRawKey}` },
        body: JSON.stringify({
          wallet_permissions: { payment_enabled: true, wallet_pay: true, auto_approve_pay: true },
          daily_spend_limit: 500000,
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(selfEnablePay.status, 403);

    const selfRevokeAll = await userAiKeysRevokeAllApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys/revoke-all', {
        method: 'POST',
        headers: { 'X-User-AI-Key': userRawKey },
      }),
      env,
    });
    assert.equal(selfRevokeAll.status, 403);

    // Profile edit allowed, password change blocked 403
    const profOk = await authMeApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ displayName: 'Member 60 Renamed', phone: '0901234567' }),
      }),
      env,
    } as any);
    assert.equal(profOk.status, 200);

    const pwBlocked = await authMeApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ oldPassword: 'MySecretPass!60', newPassword: 'NewPassword!99' }),
      }),
      env,
    } as any);
    assert.equal(pwBlocked.status, 403);

    const verifyEmailBlocked = await verifyEmailApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ action: 'send' }),
      }),
      env,
    } as any);
    assert.equal(verifyEmailBlocked.status, 403);

    // Worker policy mapping checks
    assert.equal(resolveUserAiEndpointPolicy('/api/admin/settings', 'GET').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/user/ai-keys', 'POST').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/api-keys', 'POST').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/apps/auth', 'POST').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/subaccounts', 'POST').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/sepay/rotate-key', 'POST').kind, 'FORBIDDEN');
    assert.deepEqual(resolveUserAiEndpointPolicy('/api/seller-orders/multi', 'POST'), { kind: 'SCOPED', scope: 'shopping' });
    assert.deepEqual(resolveUserAiEndpointPolicy('/api/peer-market/listings', 'POST'), { kind: 'SCOPED', scope: 'peer_market' });
    assert.deepEqual(resolveUserAiEndpointPolicy('/api/messages/rooms', 'GET'), { kind: 'SCOPED', scope: 'messages' });
  });

  // ---------------------------------------------------------------------------
  // 5. All Payment Endpoints Blocked When OFF, Step-Up Auth (Password & OAuth),
  //    AI Auto-Approve Gate, Atomic Quota & Withdraw TDZ Fix
  // ---------------------------------------------------------------------------
  await step('Payment endpoints return 403 PAYMENT_PERMISSION_DISABLED when master switch is OFF', async () => {
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`
      )
      .run();
    const rOrderCreate = await ordersCreateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey, 'Idempotency-Key': 'idem_s60_1' },
        body: JSON.stringify({ productId: 'sp_s60_1', quantity: 1 }),
      }),
      env,
    } as any);
    assert.equal(rOrderCreate.status, 403);
    const jOrderCreate: any = await rOrderCreate.json();
    assert.equal(jOrderCreate.code, 'PAYMENT_PERMISSION_DISABLED');

    const rQr = await ordersCreateQrApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create-qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ productId: 'sp_s60_1', quantity: 1 }),
      }),
      env,
    } as any);
    assert.equal(rQr.status, 403);

    const rPayCore = await payCoreApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_fake/pay-core', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
      }),
      params: { id: 'pord_fake' },
      env,
    } as any);
    assert.equal(rPayCore.status, 403);

    const rGwInit = await gatewayInitApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_fake/gateway-init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ gateway: 'MOMO' }),
      }),
      params: { id: 'pord_fake' },
      env,
    } as any);
    assert.equal(rGwInit.status, 403);

    const rVerifySepay = await verifySepayApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_fake/verify-sepay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
      }),
      params: { id: 'pord_fake' },
      env,
    } as any);
    assert.equal(rVerifySepay.status, 403);

    const rPayDebt = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ amount_core: 10000 }),
      }),
      env,
    } as any);
    assert.equal(rPayDebt.status, 403);

    const rWithdraw = await sellerWithdrawApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ amount_core: 20000 }),
      }),
      env,
    } as any);
    assert.equal(rWithdraw.status, 403);

    const rSponsoredBuy = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/purchase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
          body: JSON.stringify({ zone_id: 'FEATURED_STORES_STRIP', duration_days: 1 }),
        }),
        env,
      },
      ['purchase']
    );
    assert.equal(rSponsoredBuy.status, 403);

    const rSponsoredBid = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/bids', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
          body: JSON.stringify({ zone_id: 'FEATURED_STORES_STRIP', bid_amount_core: 10000 }),
        }),
        env,
      },
      ['bids']
    );
    assert.equal(rSponsoredBid.status, 403);
  });

  await step('Step-Up Auth (Password & OAuth) required to enable Payment or increase limits; 1-click disable needs no password', async () => {
    // Missing password -> 403 STEP_UP_AUTH_REQUIRED
    const noPw = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: { payment_enabled: true, wallet_pay: true, auto_approve_pay: false, wallet_view: true },
          daily_spend_limit: 100000,
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(noPw.status, 403);

    // Wrong password -> 401 INVALID_PASSWORD
    const badPw = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: { payment_enabled: true, wallet_pay: true, auto_approve_pay: false, wallet_view: true },
          daily_spend_limit: 100000,
          current_password: 'WrongPassword!',
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(badPw.status, 401);

    // Correct password -> 200 + security_logs WARN
    const okPw = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            auto_approve_pay: false,
            wallet_view: true,
            wallet_deposit: true,
            wallet_pay: true,
            seller_withdraw: true,
            per_order_spend_limit: 60000,
          },
          daily_spend_limit: 100000,
          daily_withdraw_limit: 50000,
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(okPw.status, 200);
    const toggleLog: any = sqlite
      .prepare("SELECT severity FROM security_logs WHERE action = 'USER_API_PAYMENT_TOGGLE' AND target_id = ? LIMIT 1")
      .get(userKeyId);
    assert.equal(toggleLog?.severity, 'WARN');

    // AI auto_approve_pay is STILL OFF -> orders/create MUST return 403 AI_AUTO_APPROVE_DISABLED!
    const autoOffRes = await ordersCreateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey, 'Idempotency-Key': 'idem_s60_auto_off' },
        body: JSON.stringify({ productId: 'sp_s60_1', quantity: 1 }),
      }),
      env,
    } as any);
    assert.equal(autoOffRes.status, 403);
    const autoOffJson: any = await autoOffRes.json();
    assert.equal(autoOffJson.code, 'AI_AUTO_APPROVE_DISABLED');

    // Raising limit without password -> 403
    const raiseNoPw = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ daily_spend_limit: 200000 }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(raiseNoPw.status, 403);

    // OAuth-only user step-up: missing phrase -> 403; matching email + ENABLE_PAYMENT -> 200; 1-click disable -> 200 without phrase
    const oauthBad = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${oauthKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userOauthToken}` },
        body: JSON.stringify({
          wallet_permissions: { payment_enabled: true, wallet_view: true },
          oauth_confirm_email: 'oauth60@example.com',
          confirm_phrase: 'WRONG',
        }),
      }),
      params: { id: oauthKeyId },
      env,
    });
    assert.equal(oauthBad.status, 403);

    const oauthOk = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${oauthKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userOauthToken}` },
        body: JSON.stringify({
          wallet_permissions: { payment_enabled: true, wallet_view: true },
          oauth_confirm_email: 'oauth60@example.com',
          confirm_phrase: 'ENABLE_PAYMENT',
        }),
      }),
      params: { id: oauthKeyId },
      env,
    });
    assert.equal(oauthOk.status, 200);

    const oauthQuickOff = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${oauthKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userOauthToken}` },
        body: JSON.stringify({ wallet_permissions: { payment_enabled: false } }),
      }),
      params: { id: oauthKeyId },
      env,
    });
    assert.equal(oauthQuickOff.status, 200);
    const oauthOffJson: any = await oauthQuickOff.json();
    assert.equal(oauthOffJson.wallet_permissions.payment_enabled, false);
    assert.equal(oauthOffJson.wallet_permissions.wallet_view, false);
  });

  await step('Atomic per-order/daily spend quota reservation + releaseReservation() + withdraw TDZ fix verified live on D1', async () => {
    // Enable auto_approve_pay with password
    const enableAuto = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            auto_approve_pay: true,
            wallet_view: true,
            wallet_deposit: true,
            wallet_pay: true,
            seller_withdraw: true,
            per_order_spend_limit: 60000,
          },
          daily_spend_limit: 100000,
          daily_withdraw_limit: 50000,
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(enableAuto.status, 200);

    const fakeAuth = { authSource: 'USER_API_KEY', apiKey: { id: userKeyId } };

    // 70,000 exceeds per-order cap (60,000)
    const gOverOrder = await enforceUserApiPaymentGuard(db, fakeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 70000,
    });
    assert.equal(gOverOrder.allowed, false);
    assert.equal(gOverOrder.code, 'WALLET_PER_ORDER_LIMIT_EXCEEDED');

    // Reserve 60,000 -> allowed
    const g1 = await enforceUserApiPaymentGuard(db, fakeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 60000,
    });
    assert.equal(g1.allowed, true);

    // Reserve another 50,000 -> exceeds daily 100,000
    const g2 = await enforceUserApiPaymentGuard(db, fakeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 50000,
    });
    assert.equal(g2.allowed, false);
    assert.equal(g2.code, 'WALLET_DAILY_LIMIT_EXCEEDED');

    // Release first reservation -> 50,000 now allowed!
    await g1.releaseReservation();
    const g3 = await enforceUserApiPaymentGuard(db, fakeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 50000,
    });
    assert.equal(g3.allowed, true);
    await g3.releaseReservation();

    // Seller withdraw with User API Key (verifies TDZ `amount` bug is GONE + atomic daily_withdraw_limit works!)
    const w1 = await sellerWithdrawApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ amount_core: 35000 }),
      }),
      env,
    } as any);
    assert.equal(w1.status, 200);

    // Clear pending status so second request tests daily_withdraw_limit (50,000 - 35,000 = 15,000 remaining; 20,000 blocked!)
    sqlite.prepare("UPDATE seller_withdrawals SET status = 'PAID' WHERE seller_id = 'sel_s60_shop'").run();
    const w2 = await sellerWithdrawApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
        body: JSON.stringify({ amount_core: 20000 }),
      }),
      env,
    } as any);
    assert.equal(w2.status, 403);
    const w2Json: any = await w2.json();
    assert.equal(w2Json.code, 'WALLET_DAILY_WITHDRAW_EXCEEDED');
  });

  // ---------------------------------------------------------------------------
  // 6. UI Structural & Bilingual Contracts
  // ---------------------------------------------------------------------------
  await step('UI structural & bilingual VI/EN contracts verified for Admin ApiKeysModule & User /tai-khoan Personal API', () => {
    const adminSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(adminSrc.includes('ADMIN_ROLE_BUNDLES_UI'), 'ApiKeysModule must export ADMIN_ROLE_BUNDLES_UI');
    for (const bundleId of Object.keys(ADMIN_SCOPE_BUNDLES)) {
      assert.ok(adminSrc.includes(bundleId), `ApiKeysModule must register ${bundleId}`);
    }
    assert.ok(adminSrc.includes('TRANSLATIONS_MANAGE'));
    assert.ok(adminSrc.includes('FLOATING_NOTIFICATIONS_MANAGE'));
    assert.ok(adminSrc.includes('WALLET_ADJUST_MANAGE'));
    assert.ok(adminSrc.includes('REVIEWS_MANAGE'));

    const mallSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/mall/UniversalMallView.tsx'), 'utf8');
    assert.ok(mallSrc.includes('account-personal-api-section'), 'UniversalMallView must render Personal API section in /tai-khoan');
    assert.ok(mallSrc.includes("import('../UserAiKeysManager')"), 'UniversalMallView must lazy-load UserAiKeysManager');

    const userMgrSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/UserAiKeysManager.tsx'), 'utf8');
    assert.ok(userMgrSrc.includes('AccessibleModalShell'), 'UserAiKeysManager must use Top-Layer AccessibleModalShell');
    assert.ok(!/window\.confirm\s*\(/.test(userMgrSrc), 'UserAiKeysManager must not call window.confirm()');
    assert.ok(!/\bisEn\s*\?/.test(userMgrSrc), 'UserAiKeysManager must use t() instead of raw isEn ?');
    assert.ok(userMgrSrc.includes('role="switch"'), 'UserAiKeysManager must use accessible role="switch" toggles');
    assert.ok(userMgrSrc.includes('ENABLE_PAYMENT'), 'UserAiKeysManager must support OAuth step-up phrase');
    assert.ok(adminSrc.includes('TIER0_RESTRICTED_SCOPES'), 'ApiKeysModule must hide all Tier-0 scopes via shared TIER0_RESTRICTED_SCOPES SSOT');

    const viJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/vi.json'), 'utf8'));
    const enJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src/locales/en.json'), 'utf8'));
    for (const k of Object.keys(viJson.aiApiKeys)) {
      assert.ok(k in enJson.aiApiKeys, `Missing en.json aiApiKeys.${k}`);
    }
    for (const k of Object.keys(viJson.apiKeys)) {
      assert.ok(k in enJson.apiKeys, `Missing en.json apiKeys.${k}`);
    }
  });

  // ---------------------------------------------------------------------------
  // 7. Cold-Review Round 1 Hardening Regressions (All 12 Findings Locked)
  // ---------------------------------------------------------------------------
  await step('Cold-review Tier-0 containment, member takeover guards, and scope isolation', async () => {
    // P0 #3: No non-Tier0 scope can ever satisfy Tier-0 carrier/sepay/telegram/trust scopes
    assert.equal(hasScope('MARKETPLACE_MANAGE', 'SELLER_SEPAY_MANAGE'), false);
    assert.equal(hasScope('MARKETPLACE_FINANCE_MANAGE', 'SELLER_SEPAY_MANAGE'), false);
    assert.equal(hasScope('UNIVERSAL_MALL_FULL', 'SELLER_SEPAY_MANAGE'), false);
    assert.equal(hasScope('UNIVERSAL_MALL_FULL', 'CARRIER_API_MANAGE'), false);
    assert.equal(hasScope('SHIPPING_FULL', 'CARRIER_API_MANAGE'), false);
    assert.equal(hasScope('BUNDLE_MARKETPLACE_MOD', 'TRUST_MANAGE'), false);
    assert.equal(hasScope('BUNDLE_MARKETPLACE_MOD', 'SELLER_TELEGRAM_BOT_MANAGE'), false);
    assert.equal(hasScope('SEPAY_FULL', 'SELLER_SEPAY_MANAGE'), true);
    assert.equal(hasScope('SELLER_SEPAY_MANAGE', 'SELLER_GATEWAYS_MANAGE'), true);

    // P0 #1: Non-super API_KEYS_FULL key CANNOT mint or set ANY Tier-0 scope
    const kApiKeysOnly = 'wcg_s60_apikeys_only_0000000000000000000001';
    await seedAdminKey(sqlite, 'key_s60_apikeys_only', kApiKeysOnly, 'API_KEYS_FULL', 'Delegated Key Mgr');

    for (const forbiddenScope of ['MESSAGES_OVERSIGHT', 'WALLET_ADJUST_MANAGE', 'BUNDLE_FINANCE_WALLET', 'SYSTEM_SETTINGS_FULL', 'CARRIER_API_MANAGE']) {
      const mintTier0 = await apiKeysIndexApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
          body: JSON.stringify({ key_name: 'Escalation Try', scope: forbiddenScope }),
        }),
        env,
      } as any);
      assert.equal(mintTier0.status, 403, `API_KEYS_FULL must NOT mint Tier-0 scope ${forbiddenScope}`);
    }

    // P0 #1 chain: MESSAGES_OVERSIGHT key must NOT gain isSuperAdminOwner on /api/api-keys
    const kMsgOversight = 'wcg_s60_msg_oversight_000000000000000000001';
    await seedAdminKey(sqlite, 'key_s60_msg_over', kMsgOversight, 'MESSAGES_OVERSIGHT,API_KEYS_FULL', 'Oversight+Key');
    const oversightEsc = await apiKeysIndexApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMsgOversight },
        body: JSON.stringify({ key_name: 'Try AdminFull', scope: 'ADMIN_FULL' }),
      }),
      env,
    } as any);
    assert.equal(oversightEsc.status, 403, 'MESSAGES_OVERSIGHT must NOT grant isSuperAdminOwner to mint ADMIN_FULL');

    // P2 #11: set-permissions rejects key_system_master even when addressed by raw key_code hash (400),
    // rejects fuzzy prefix (404), and blocks non-super from setting Tier-0 scope on normal key (403)
    const masterRowRaw = 'wcg_s60_sys_master_hash_0000000000000000001';
    await seedAdminKey(sqlite, 'key_system_master', masterRowRaw, 'ADMIN_FULL', 'System Master');
    const mutateMaster = await apiKeysSetPermApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/set-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
        body: JSON.stringify({ key_code: masterRowRaw, scopes: ['NEWS_FULL'] }),
      }),
      env,
    } as any);
    assert.equal(mutateMaster.status, 400, 'set-permissions must reject mutating key_system_master by key_code hash');

    const fuzzyPrefixTry = await apiKeysSetPermApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/set-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
        body: JSON.stringify({ key_code: masterRowRaw.slice(0, 10), scopes: ['NEWS_FULL'] }),
      }),
      env,
    } as any);
    assert.equal(fuzzyPrefixTry.status, 404, 'set-permissions must NOT fuzzy-match by key_prefix');

    const setTier0OnNormal = await apiKeysSetPermApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/api-keys/set-permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
        body: JSON.stringify({ key_id: 'ak_s60_rev', scopes: ['REVIEWS_MANAGE', 'WALLET_ADJUST_MANAGE'] }),
      }),
      env,
    } as any);
    assert.equal(setTier0OnNormal.status, 403, 'API_KEYS_FULL must NOT grant Tier-0 scope via set-permissions');

    // P0 #2: MEMBERS_FULL / regular ADMIN cannot edit SUPER_ADMIN, promote MEMBER->ADMIN, or reset ADMIN/SUPER_ADMIN password
    const editSuperEmail = await adminMemberIdApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_super', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
        body: JSON.stringify({ email: 'attacker@example.com' }),
      }),
      params: { id: 'usr_s60_super' },
      env,
    } as any);
    assert.equal(editSuperEmail.status, 403, 'Non-super must NOT edit SUPER_ADMIN email');

    const promoteMember = await adminMemberIdApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_member', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdminToken}` },
        body: JSON.stringify({ role: 'ADMIN' }),
      }),
      params: { id: 'usr_s60_member' },
      env,
    } as any);
    assert.equal(promoteMember.status, 403, 'Regular ADMIN must NOT promote MEMBER to ADMIN');

    const resetSuperPw = await adminMemberResetPwApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_super/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdminToken}` },
        body: JSON.stringify({ newPassword: 'HackedPassword!123' }),
      }),
      params: { id: 'usr_s60_super' },
      env,
    } as any);
    assert.equal(resetSuperPw.status, 403, 'Regular ADMIN must NOT reset SUPER_ADMIN password');

    const resetOtherAdminPw = await adminMemberResetPwApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_admin/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
        body: JSON.stringify({ newPassword: 'HackedPassword!456' }),
      }),
      params: { id: 'usr_s60_admin' },
      env,
    } as any);
    assert.equal(resetOtherAdminPw.status, 403, 'MEMBERS_FULL key must NOT reset ADMIN password');

    // P1 #10: POST /api/admin/audit-counters (mutation) rejects read-only SYSTEM_DIAGNOSTICS_READ, accepts SYSTEM_MAINTENANCE_MANAGE
    const postDiagReadOnly = await auditCountersApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/audit-counters', {
        method: 'POST',
        headers: { 'X-Api-Key': kDiag },
      }),
      env,
    } as any);
    assert.equal(postDiagReadOnly.status, 401, 'Read-only SYSTEM_DIAGNOSTICS_READ must NOT run POST audit-counters rebalance');

    const postDiagMaint = await auditCountersApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/audit-counters', {
        method: 'POST',
        headers: { 'X-Api-Key': kMaint },
      }),
      env,
    } as any);
    assert.equal(postDiagMaint.status, 200, 'SYSTEM_MAINTENANCE_MANAGE can run POST audit-counters rebalance');
  });

  await step('Cold-review User API fixes: sponsored zone_id cap, resolve-report guard, per-order cap removal step-up, wallet_balance masking, blocked device, messages scope & no isAdmin leak', async () => {
    // P0 #4: Sponsored purchase computes REAL estimatedSpendCore via zone.zone_id and enforces per-order cap (60,000)
    // Seed sponsored_zones_config with base_daily_core = 80,000 (> 60,000 per-order cap)
    sqlite
      .prepare(
        `INSERT OR REPLACE INTO sponsored_zones_config (
           zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
           base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json, updated_at
         ) VALUES ('FEATURED_STORES_STRIP', 'Gian hàng nổi bật', 'Featured Stores', 1, 'HYBRID_BOTH', 6, 2, 80000, 50000, 5000, '{"1":0,"3":5,"7":12,"30":25}', datetime('now'))`
      )
      .run();
    const sponOverCap = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/purchase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': userRawKey },
          body: JSON.stringify({ zone_id: 'FEATURED_STORES_STRIP', duration_days: 1 }),
        }),
        env,
      },
      ['purchase']
    );
    assert.equal(sponOverCap.status, 403, 'Sponsored purchase above per-order cap must be blocked by real zone_id pricing');
    const sponOverJson: any = await sponOverCap.json();
    assert.equal(sponOverJson.code, 'WALLET_PER_ORDER_LIMIT_EXCEEDED');

    // P0 #6: Removing per_order_spend_limit (60000 -> 0) MUST require Step-Up Auth!
    const removeCapNoPw = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            auto_approve_pay: true,
            wallet_view: true,
            wallet_deposit: true,
            wallet_pay: true,
            seller_withdraw: true,
            per_order_spend_limit: 0,
          },
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(removeCapNoPw.status, 403, 'Lowering per_order_spend_limit from >0 to 0 (unlimited) must require Step-Up Auth');

    const removeCapWithPw = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${userKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            auto_approve_pay: true,
            wallet_view: true,
            wallet_deposit: true,
            wallet_pay: true,
            seller_withdraw: true,
            per_order_spend_limit: 0,
          },
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: userKeyId },
      env,
    });
    assert.equal(removeCapWithPw.status, 200);

    // P0 #5: resolve-report REFUND_CORE blocked when payment_enabled = false
    // Create a fresh key with payment OFF for usr_s60_member (who owns sel_s60_shop)
    const payOffKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'Seller Safe Key', scopes: ['seller', 'messages'] }),
      }),
      env,
    });
    const payOffKeyJson: any = await payOffKeyRes.json();
    const payOffRaw = payOffKeyJson.key.rawKey;
    const payOffKeyId = payOffKeyJson.key.id;

    sqlite
      .prepare(
        `INSERT INTO seller_orders (id, order_code, buyer_member_id, buyer_name, buyer_email, seller_id, product_id, product_name, game_slug, price_core, status, payment_method, created_at, updated_at)
         VALUES ('sord_s60_rep1', 'CGM-S60-REP1', 'usr_s60_oauth', 'OAuth Buyer', 'oauth60@example.com', 'sel_s60_shop', 'sp_s60_1', 'Test Item', 'test', 25000, 'REPORTED', 'CORE', datetime('now'), datetime('now'))`
      )
      .run();

    const refundBlocked = await sellerResolveReportApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/orders/sord_s60_rep1/resolve-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffRaw },
        body: JSON.stringify({ resolution_type: 'REFUND_CORE', note: 'Refund test' }),
      }),
      params: { id: 'sord_s60_rep1' },
      env,
    } as any);
    assert.equal(refundBlocked.status, 403, 'resolve-report REFUND_CORE must be blocked when payment_enabled=false');

    // P2 #11: /api/auth/me hides wallet_balance when wallet_view = false, shows it when wallet_view = true
    const meHidden = await authMeApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        headers: { 'X-User-AI-Key': payOffRaw },
      }),
      env,
    } as any);
    assert.equal(meHidden.status, 200);
    const meHiddenJson: any = await meHidden.json();
    assert.equal(meHiddenJson.user.wallet_balance, null, 'wallet_balance must be masked when wallet_view=false');
    assert.equal(meHiddenJson.user.wallet_hidden, true);

    const meVisible = await authMeApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        headers: { 'X-User-AI-Key': userRawKey },
      }),
      env,
    } as any);
    assert.equal(meVisible.status, 200);
    const meVisibleJson: any = await meVisible.json();
    assert.equal(typeof meVisibleJson.user.wallet_balance, 'number');
    assert.equal(meVisibleJson.user.wallet_hidden, false);

    // P1 #8: messages/_router.ts accepts X-User-AI-Key with ONLY ['messages'] scope
    const msgOnlyKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'Messages Only Bot', scopes: ['messages'] }),
      }),
      env,
    });
    const msgOnlyJson: any = await msgOnlyKeyRes.json();
    const msgOnlyRaw = msgOnlyJson.key.rawKey;
    const msgRes = await handlePortalMessagingRequest(
      'BUYER',
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/messages/unread-summary', {
          headers: { 'X-User-AI-Key': msgOnlyRaw },
        }),
        env,
      },
      ['unread-summary']
    );
    assert.equal(msgRes.status, 200, 'BUYER messages route must accept X-User-AI-Key with messages scope');

    // P1 #7: SUPER_ADMIN personal API key does NOT inherit isAdmin bypass on games/[slug]/comments/[id]
    const superPersRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ name: 'Super Reviews Key', scopes: ['reviews'] }),
      }),
      env,
    });
    const superPersJson: any = await superPersRes.json();
    const superPersRaw = superPersJson.key.rawKey;
    sqlite
      .prepare(
        `INSERT INTO game_comments (id, game_slug, user_id, user_name, rating, content, status, created_at)
         VALUES ('gcm_s60_1', 'test-game', 'usr_s60_member', 'Member 60', 5, 'Nice game', 'APPROVED', datetime('now'))`
      )
      .run();
    const delOtherComment = await gameCommentIdApi.onRequestDelete({
      request: new Request('https://universal-mall-shop.pages.dev/api/games/test-game/comments/gcm_s60_1', {
        method: 'DELETE',
        headers: { 'X-User-AI-Key': superPersRaw },
      }),
      params: { slug: 'test-game', id: 'gcm_s60_1' },
      env: { ...env, ENABLE_LEGACY_GAME_PORTAL: 'true' },
    } as any);
    assert.equal(delOtherComment.status, 403, 'Personal User API key of SUPER_ADMIN must NOT delete another user comment');

    const delCommentGone = await gameCommentIdApi.onRequestDelete({
      request: new Request('https://universal-mall-shop.pages.dev/api/games/test-game/comments/gcm_s60_1', {
        method: 'DELETE',
        headers: { 'X-User-AI-Key': superPersRaw },
      }),
      params: { slug: 'test-game', id: 'gcm_s60_1' },
      env,
    } as any);
    assert.equal(delCommentGone.status, 410);

    // P2 #11: Blocked device in user_ai_api_devices returns 403 DEVICE_BLOCKED
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_devices (id, key_id, member_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked)
         VALUES ('dev_s60_blk', ?, 'usr_s60_member', '203.0.113.99', 'blocked-bot-1', datetime('now'), datetime('now'), 1)`
      )
      .run(payOffKeyId);
    const blockedDevRes = await verifyUserAiApiAccess(
      new Request('https://universal-mall-shop.pages.dev/api/user/addresses', {
        headers: {
          'X-User-AI-Key': payOffRaw,
          'cf-connecting-ip': '203.0.113.99',
          'X-Device-Id': 'blocked-bot-1',
        },
      }),
      env,
      { requiredScope: 'seller' }
    );
    assert.equal(blockedDevRes.authorized, false);
    assert.equal(blockedDevRes.status, 403);
    assert.equal(blockedDevRes.errorCode, 'DEVICE_BLOCKED');
  });

  // ---------------------------------------------------------------------------
  // 8. Cold-Review Round 2 Hardening Regressions (All 7 Findings Locked)
  // ---------------------------------------------------------------------------
  await step('Cold-review R2: SEPAY_FULL Tier-0 lock, missions/ai-keys Tier-0 guard, ADMIN member hijack/ban guard, disputes confirm-received, PUT /me & sponsored/my balance masking, multi-row blocked device', async () => {
    // P0-1: WALLET_MANAGE & BUNDLE_FULL_OPERATIONS cannot satisfy Tier-0 SEPAY_FULL; sepay-credit blocks WALLET_MANAGE & regular ADMIN
    assert.equal(hasScope('WALLET_MANAGE', 'SEPAY_FULL'), false);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'SEPAY_FULL'), false);
    assert.equal(hasScope('UNIVERSAL_MALL_FULL', 'SEPAY_FULL'), false);
    assert.equal(hasScope('BUNDLE_FINANCE_WALLET', 'SEPAY_FULL'), true);

    const kWalletOnly = 'wcg_s60_wallet_only_0000000000000000000001';
    const kSepayOnly = 'wcg_s60_sepay_only_00000000000000000000002';
    await seedAdminKey(sqlite, 'ak_s60_wal', kWalletOnly, 'WALLET_MANAGE', 'Wallet Only 60');
    await seedAdminKey(sqlite, 'ak_s60_sep', kSepayOnly, 'SEPAY_FULL', 'SePay Full 60');

    const scWalletBlocked = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kWalletOnly },
        body: JSON.stringify({ memberId: 'usr_s60_member', amount: 10000 }),
      }),
      env,
    } as any);
    assert.equal(scWalletBlocked.status, 403, 'WALLET_MANAGE must NOT authorize /api/admin/sepay-credit');

    const scRegAdminBlocked = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${regAdminToken}` },
        body: JSON.stringify({ memberId: 'usr_s60_member', amount: 10000 }),
      }),
      env,
    } as any);
    assert.equal(scRegAdminBlocked.status, 403, 'Regular ADMIN session must NOT authorize /api/admin/sepay-credit');

    const scSepayAuthOk = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kSepayOnly },
        body: JSON.stringify({ memberId: '', amount: 0 }),
      }),
      env,
    } as any);
    assert.equal(scSepayAuthOk.status, 400, 'SEPAY_FULL key must pass auth gate on /api/admin/sepay-credit');

    // P0-2: /api/missions/ai-keys blocks non-super API_KEYS_FULL from tampering with Tier-0 keys (ak_s60_wad)
    const missionsPutTier0 = await missionsAiKeysApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/missions/ai-keys', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kApiKeysOnly },
        body: JSON.stringify({ id: 'ak_s60_wad', is_active: 0 }),
      }),
      env,
    } as any);
    assert.equal(missionsPutTier0.status, 403, 'API_KEYS_FULL must NOT toggle Tier-0 key via /api/missions/ai-keys PUT');

    const missionsDelTier0 = await missionsAiKeysApi.onRequestDelete({
      request: new Request('https://admin-universal-mall.pages.dev/api/missions/ai-keys?id=ak_s60_wad', {
        method: 'DELETE',
        headers: { 'X-Api-Key': kApiKeysOnly },
      }),
      env,
    } as any);
    assert.equal(missionsDelTier0.status, 403, 'API_KEYS_FULL must NOT delete Tier-0 key via /api/missions/ai-keys DELETE');

    // P0-3: Non-super MEMBERS_FULL cannot edit ADMIN email or ban ADMIN
    const editAdminEmail = await adminMemberIdApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_admin', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
        body: JSON.stringify({ email: 'hijack-admin@evil.example' }),
      }),
      params: { id: 'usr_s60_admin' },
      env,
    } as any);
    assert.equal(editAdminEmail.status, 403, 'Non-super MEMBERS_FULL must NOT edit ADMIN email');

    const banAdmin = await adminMemberBanApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_admin/ban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
        body: JSON.stringify({ reason: 'Unauthorized ban try' }),
      }),
      params: { id: 'usr_s60_admin' },
      env,
    } as any);
    assert.equal(banAdmin.status, 403, 'Non-super MEMBERS_FULL must NOT ban ADMIN');

    // P1-1: Single-scope ['disputes'] key works end-to-end on POST /api/orders/:id/confirm-received via _worker.ts (no scope deadlock)
    const dispKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'Disputes Only Bot', scopes: ['disputes'] }),
      }),
      env,
    });
    const dispKeyJson: any = await dispKeyRes.json();
    const dispRaw = dispKeyJson.key.rawKey;
    const confirmRes = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/orders/nonexistent_ord_s60/confirm-received', {
        method: 'POST',
        headers: { 'X-User-AI-Key': dispRaw },
      }),
      env,
      { waitUntil: () => {} } as any
    );
    assert.equal(confirmRes.status, 400, 'Single-scope disputes key must pass both worker middleware & route auth on confirm-received');

    // P1-2: PUT /api/auth/me & GET /api/sponsored/my mask wallet_balance / available_balance_core when wallet_view=false
    const profOnlyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'Profile+Sponsored Read Bot', scopes: ['profile', 'sponsored_read'] }),
      }),
      env,
    });
    const profOnlyJson: any = await profOnlyRes.json();
    const profOnlyRaw = profOnlyJson.key.rawKey;
    const profOnlyId = profOnlyJson.key.id;

    const putMeRes = await authMeApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': profOnlyRaw },
        body: JSON.stringify({ displayName: 'Member 60 R2' }),
      }),
      env,
    } as any);
    assert.equal(putMeRes.status, 200);
    const putMeJson: any = await putMeRes.json();
    assert.equal(putMeJson.user.wallet_balance, null, 'PUT /api/auth/me must mask wallet_balance when wallet_view=false');
    assert.equal(putMeJson.user.wallet_hidden, true);

    const sponMyRes = await handleSponsoredRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/my', {
          headers: { 'X-User-AI-Key': profOnlyRaw },
        }),
        env,
      },
      ['my']
    );
    assert.equal(sponMyRes.status, 200);
    const sponMyJson: any = await sponMyRes.json();
    assert.equal(sponMyJson.member.balance_core, null, 'GET /api/sponsored/my must mask member.balance_core when wallet_view=false');
    assert.equal(sponMyJson.seller.available_balance_core, null, 'GET /api/sponsored/my must mask seller.available_balance_core when wallet_view=false');

    // P2-1: Blocked device row AFTER an unblocked row must still block matching device_id or ip_address
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_devices (id, key_id, member_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked)
         VALUES ('dev_s60_r2_ok', ?, 'usr_s60_member', '203.0.113.10', 'clean-dev-1', datetime('now'), datetime('now'), 0)`
      )
      .run(profOnlyId);
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_devices (id, key_id, member_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked)
         VALUES ('dev_s60_r2_blk', ?, 'usr_s60_member', '203.0.113.20', 'blocked-dev-2', datetime('now'), datetime('now'), 1)`
      )
      .run(profOnlyId);
    const mixedDevRes = await verifyUserAiApiAccess(
      new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
        headers: {
          'X-User-AI-Key': profOnlyRaw,
          'cf-connecting-ip': '203.0.113.10',
          'X-Device-Id': 'blocked-dev-2',
        },
      }),
      env,
      { requiredScope: 'profile' }
    );
    assert.equal(mixedDevRes.authorized, false);
    assert.equal(mixedDevRes.status, 403);
    assert.equal(mixedDevRes.errorCode, 'DEVICE_BLOCKED');
  });

  // ---------------------------------------------------------------------------
  // 9. Cold-Review Round 3 Hardening Regressions (All 6 Findings Locked)
  // ---------------------------------------------------------------------------
  await step('Cold-review R3: Seller bank/gateway hijack blocked, unban ADMIN blocked, 7 balance/oracle leaks closed, automation sepay Tier-0, SYSTEM_SETTINGS_UPDATE isolation, X-User-AI-Key forwarding', async () => {
    // Fresh payment-OFF key with full_account (12 scopes) for usr_s60_member (owner of sel_s60_shop)
    const r3SafeRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'R3 Full Safe Key', scopes: ['full_account'] }),
      }),
      env,
    });
    const r3SafeJson: any = await r3SafeRes.json();
    const r3SafeRaw = r3SafeJson.key.rawKey;

    // P0-1: PUT /api/seller/sepay, PUT /api/seller/momo, and PUT /api/seller (bank change) hard-blocked 403 for USER_API_KEY
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/sepay', 'PUT').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/momo', 'PUT').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/sepay', 'GET').kind, 'SCOPED');

    const putSepayDirect = await sellerSepayIndexApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': r3SafeRaw },
        body: JSON.stringify({ bank_name: 'EvilBank', account_number: '999999999', is_enabled: true }),
      }),
      env,
    } as any);
    assert.equal(putSepayDirect.status, 403, 'PUT /api/seller/sepay must be blocked 403 for USER_API_KEY');

    const putMomoDirect = await sellerMomoIndexApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': r3SafeRaw },
        body: JSON.stringify({ partner_code: 'EVIL', is_active: true }),
      }),
      env,
    } as any);
    assert.equal(putMomoDirect.status, 403, 'PUT /api/seller/momo must be blocked 403 for USER_API_KEY');

    const putSellerBank = await sellerIndexApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': r3SafeRaw },
        body: JSON.stringify({ bank_name: 'EvilBank', bank_account: '999999999', bank_account_name: 'ATTACKER' }),
      }),
      env,
    } as any);
    assert.equal(putSellerBank.status, 403, 'PUT /api/seller changing bank_account must be blocked 403 for USER_API_KEY');

    // Non-bank shop description edit succeeds 200 AND masks balances/bank when wallet_view=false
    const putSellerDesc = await sellerIndexApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': r3SafeRaw },
        body: JSON.stringify({ description: 'Updated safely by AI' }),
      }),
      env,
    } as any);
    assert.equal(putSellerDesc.status, 200);
    const putSellerDescJson: any = await putSellerDesc.json();
    assert.equal(putSellerDescJson.seller.available_balance_core, null);
    assert.equal(putSellerDescJson.seller.bank_account, null);

    // P1-1: POST /api/admin/members/:adminId/unban blocked 403 for non-super MEMBERS_FULL
    const unbanAdmin = await adminMemberUnbanApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/usr_s60_admin/unban', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': kMembersOnly },
      }),
      params: { id: 'usr_s60_admin' },
      env,
    } as any);
    assert.equal(unbanAdmin.status, 403, 'Non-super MEMBERS_FULL must NOT unban ADMIN');

    // P1-2: All 7 balance dumps & pre-guard balance oracles closed when payment_enabled=false / wallet_view=false
    const finBlocked = await sellerFinanceIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance', {
        headers: { 'X-User-AI-Key': r3SafeRaw },
      }),
      env,
    } as any);
    assert.equal(finBlocked.status, 403, 'GET /api/seller/finance must be blocked when wallet_view=false');

    const wdrListBlocked = await sellerWithdrawalsApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdrawals', {
        headers: { 'X-User-AI-Key': r3SafeRaw },
      }),
      env,
    } as any);
    assert.equal(wdrListBlocked.status, 403, 'GET /api/seller/finance/withdrawals must be blocked when wallet_view=false');

    const sepayGetMasked = await sellerSepayIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay', {
        headers: { 'X-User-AI-Key': r3SafeRaw },
      }),
      env,
    } as any);
    assert.equal(sepayGetMasked.status, 200);
    const sepayGetJson: any = await sepayGetMasked.json();
    assert.equal(sepayGetJson.config.owner_core_balance, null, 'GET /api/seller/sepay must mask owner_core_balance when wallet_view=false');
    assert.equal(sepayGetJson.config.wallet_hidden, true);

    const sellerGetMasked = await sellerIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller', {
        headers: { 'X-User-AI-Key': r3SafeRaw },
      }),
      env,
    } as any);
    assert.equal(sellerGetMasked.status, 200);
    const sellerGetJson: any = await sellerGetMasked.json();
    assert.equal(sellerGetJson.seller.available_balance_core, null);
    assert.equal(sellerGetJson.seller.bank_account, null);
    assert.equal(sellerGetJson.stats.pending_balance_core, null);

    // Pre-guard balance oracles: huge quantity / amount_core must return 403 PAYMENT_PERMISSION_DISABLED, NEVER 400 leaking balance!
    const oracleOrder = await ordersCreateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': r3SafeRaw, 'Idempotency-Key': 'idem_s60_oracle' },
        body: JSON.stringify({ productId: 'sp_s60_1', quantity: 999 }),
      }),
      env,
    } as any);
    assert.equal(oracleOrder.status, 403, 'orders/create must fail 403 BEFORE leaking member.balance');

    const oracleWithdraw = await sellerWithdrawApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': r3SafeRaw },
        body: JSON.stringify({ amount_core: 999999999 }),
      }),
      env,
    } as any);
    assert.equal(oracleWithdraw.status, 403, 'seller/finance/withdraw must fail 403 BEFORE leaking available_balance');

    // P2-1: POST /api/admin/automation/test (sepay) rejects WALLET_MANAGE
    const autoTestWalletBlocked = await adminAutomationTestApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/automation/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'wcg_s60_wallet_only_0000000000000000000001' },
        body: JSON.stringify({ serviceId: 'sepay' }),
      }),
      env,
    } as any);
    assert.equal(autoTestWalletBlocked.status, 403, 'WALLET_MANAGE must NOT ping Tier-0 SePay via /api/admin/automation/test');

    // P2-2: HOMEPAGE_SECTIONS_MANAGE cannot satisfy SYSTEM_SETTINGS_UPDATE / SYSTEM_SETTINGS_WRITE
    assert.equal(hasScope('HOMEPAGE_SECTIONS_MANAGE', 'SYSTEM_SETTINGS_UPDATE'), false);
    assert.equal(hasScope('HOMEPAGE_SECTIONS_MANAGE', 'SYSTEM_SETTINGS_WRITE'), false);
    assert.equal(hasScope('SYSTEM_SETTINGS_FULL', 'SYSTEM_SETTINGS_UPDATE'), true);

    // P2-3: X-User-AI-Key header (without Authorization) works seamlessly through _worker.ts on authenticateCaller routes (GET & POST)
    const workerGetAddr = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/user/addresses', {
        method: 'GET',
        headers: { 'X-User-AI-Key': r3SafeRaw },
      }),
      env,
      { waitUntil: () => {} } as any
    );
    assert.equal(workerGetAddr.status, 200, 'X-User-AI-Key without Authorization must succeed on GET /api/user/addresses via _worker.ts');

    const workerGetOrders = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/my-seller-orders', {
        method: 'GET',
        headers: { 'X-User-AI-Key': r3SafeRaw },
      }),
      env,
      { waitUntil: () => {} } as any
    );
    assert.equal(workerGetOrders.status, 200, 'X-User-AI-Key without Authorization must succeed on GET /api/my-seller-orders via _worker.ts');
  });

  // ---------------------------------------------------------------------------
  // 10. Cold-Review Round 4 Hardening Regressions (All 4 Findings Locked)
  // ---------------------------------------------------------------------------
  await step('Cold-review R4: giveaways/claim no isAdmin bypass, orders/create replay blocked when payment OFF, balance oracle redacted when wallet_view OFF, gateway test-connection/transactions/fields gated', async () => {
    // P1-1: SUPER_ADMIN personal API key must NOT bypass giveaway max_per_user limit
    const superRewardsRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({ name: 'Super Rewards Bot', scopes: ['rewards'] }),
      }),
      env,
    });
    const superRewardsJson: any = await superRewardsRes.json();
    const superRewardsRaw = superRewardsJson.key.rawKey;

    sqlite
      .prepare(
        `INSERT INTO giveaways (id, title, game_slug, game_name, status, max_per_user, max_per_ip, cooldown_hours, total_codes, remaining_codes, claimed_codes, created_at)
         VALUES ('gw_s60_cap1', 'Cap 1 Test', 'test-game', 'Test Game', 'active', 1, 10, 0, 5, 4, 1, datetime('now'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO giveaway_codes (id, giveaway_id, code_content, status, created_at)
         VALUES ('gwcd_s60_1', 'gw_s60_cap1', 'GW-USED-1', 'CLAIMED', datetime('now')),
                ('gwcd_s60_2', 'gw_s60_cap1', 'GW-AVAIL-2', 'AVAILABLE', datetime('now'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO giveaway_claims (id, giveaway_id, member_id, client_ip, code_id, claimed_at)
         VALUES ('gwc_s60_1', 'gw_s60_cap1', 'usr_s60_super', '198.51.100.1', 'gwcd_s60_1', datetime('now'))`
      )
      .run();
    const gwBypassTry = await giveawaysClaimApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/giveaways/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superRewardsRaw}` },
        body: JSON.stringify({ campaignId: 'gw_s60_cap1' }),
      }),
      env,
    } as any);
    assert.equal(gwBypassTry.status, 200);
    const gwBypassJson: any = await gwBypassTry.json();
    assert.equal(gwBypassJson.alreadyClaimed, true, 'SUPER_ADMIN personal API key must hit max_per_user cap (alreadyClaimed=true)');
    assert.equal(gwBypassJson.isNewCode, false, 'SUPER_ADMIN personal API key must NOT claim a new code via isAdmin bypass');
    assert.equal(gwBypassJson.code, 'GW-USED-1', 'Must return existing code, never GW-AVAIL-2');

    // P1-2: orders/create idempotency replay blocked 403 when payment_enabled = false
    const payOffReplayKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'Replay & Gateway Key', scopes: ['full_account'] }),
      }),
      env,
    });
    const payOffReplayJson: any = await payOffReplayKeyRes.json();
    const payOffReplayRaw = payOffReplayJson.key.rawKey;
    const payOffReplayId = payOffReplayJson.key.id;

    sqlite
      .prepare(
        `INSERT INTO orders (id, order_code, member_id, buyer_email, product_id, product_title, product_type, quantity, unit_price, subtotal_amount, total_amount, customer_name, customer_phone, status, idempotency_key, created_at)
         VALUES ('ord_s60_idem1', 'ORD-S60-IDEM1', 'usr_s60_member', 'member60@example.com', 'sp_s60_1', 'Gói Test 60', 'digital', 1, 30000, 30000, 30000, 'Member 60', '0901234567', 'completed', 'idem_s60_replay_leak', datetime('now'))`
      )
      .run();
    const replayBlocked = await ordersCreateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw, 'Idempotency-Key': 'idem_s60_replay_leak' },
        body: JSON.stringify({ productId: 'sp_s60_1', quantity: 1 }),
      }),
      env,
    } as any);
    assert.equal(replayBlocked.status, 403, 'orders/create idempotency replay must be blocked 403 when payment_enabled=false');

    // P2-1: Enable payment_enabled + wallet_pay + auto_approve_pay + seller_withdraw WITH wallet_view = FALSE -> 400 insufficient balance MUST NOT leak numeric balance!
    const enableNoViewRes = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${payOffReplayId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            auto_approve_pay: true,
            wallet_view: false,
            wallet_deposit: false,
            wallet_pay: true,
            seller_withdraw: true,
            per_order_spend_limit: 0,
          },
          daily_spend_limit: 100000,
          daily_withdraw_limit: 50000,
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: payOffReplayId },
      env,
    });
    assert.equal(enableNoViewRes.status, 200);

    const oraclePayNoView = await ordersCreateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw, 'Idempotency-Key': 'idem_s60_noview_oracle' },
        body: JSON.stringify({ productId: 'sp_s60_1', quantity: 999 }),
      }),
      env,
    } as any);
    // Dry-run quota check runs BEFORE balance check -> oversized quantity hits 403 WALLET_DAILY_LIMIT_EXCEEDED (zero binary-search oracle!)
    assert.equal(oraclePayNoView.status, 403, 'Oversized order must hit 403 quota guard BEFORE 400 balance check');

    const oracleWdrNoView = await sellerWithdrawApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({ amount_core: 9999999 }),
      }),
      env,
    } as any);
    // Dry-run withdraw limit runs BEFORE balance check -> oversized amount hits 403 WALLET_DAILY_WITHDRAW_EXCEEDED (zero binary-search oracle!)
    assert.equal(oracleWdrNoView.status, 403, 'Oversized withdraw must hit 403 daily_withdraw_limit BEFORE 400 balance check');

    // Within quota (amount=30000 <= 50000) when available_balance < 30000 still hides exact numeric balance on 400!
    sqlite.prepare("UPDATE sellers SET available_balance_core = 10000 WHERE id = 'sel_s60_shop'").run();
    const wdrWithinQuotaLowBal = await sellerWithdrawApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({ amount_core: 30000 }),
      }),
      env,
    } as any);
    assert.equal(wdrWithinQuotaLowBal.status, 400);
    const wdrLowBalJson: any = await wdrWithinQuotaLowBal.json();
    assert.equal(wdrLowBalJson.available_balance, undefined, 'withdraw 400 must NOT expose available_balance when wallet_view=false');
    assert.equal(wdrLowBalJson.wallet_hidden, true);
    sqlite.prepare("UPDATE sellers SET available_balance_core = 120000 WHERE id = 'sel_s60_shop'").run();

    // P2-3: pay-debt returns 403 BEFORE 200 even when fee_debt_core = 0 if payment_enabled = false
    const payOffZeroDebtKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'PayDebt Zero Oracle Key', scopes: ['seller'] }),
      }),
      env,
    });
    const payOffZeroDebtRaw = ((await payOffZeroDebtKeyRes.json()) as any).key.rawKey;
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 0 WHERE seller_id = 'sel_s60_shop'").run();
    const payDebtOracle = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffZeroDebtRaw },
        body: JSON.stringify({ amount_core: 1000 }),
      }),
      env,
    } as any);
    assert.equal(payDebtOracle.status, 403, 'pay-debt must return 403 when payment_enabled=false even if fee_debt_core=0');

    // When wallet_view=false + payment_enabled=true + huge amount_core, pay-debt returns 403 without echoing fee_debt_core
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 123456 WHERE seller_id = 'sel_s60_shop'").run();
    const payDebtHugeNoView = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({ amount_core: 9999999 }),
      }),
      env,
    } as any);
    assert.equal(payDebtHugeNoView.status, 403);
    const payDebtHugeText = await payDebtHugeNoView.text();
    assert.ok(!payDebtHugeText.includes('123.456') && !payDebtHugeText.includes('123456'), 'pay-debt 403 must NOT echo fee_debt_core when wallet_view=false');

    // R6 P2-1: Omitting amount_core ({}) when fee_debt_core (123456) > daily_spend_limit (100000) & wallet_view=false must NOT echo exact debt in 403!
    const payDebtEmptyBodyNoView = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({}),
      }),
      env,
    } as any);
    assert.equal(payDebtEmptyBodyNoView.status, 403);
    const payDebtEmptyText = await payDebtEmptyBodyNoView.text();
    assert.ok(!payDebtEmptyText.includes('123.456') && !payDebtEmptyText.includes('123456'), 'pay-debt {} 403 must NOT echo exact fee_debt_core when wallet_view=false');

    // R6 P2-1: daily_spend_limit = 0 & fee_debt_core = 0 still returns 403 BEFORE 200 (no debt-existence oracle)
    sqlite.prepare("UPDATE user_ai_api_keys SET daily_spend_limit = 0 WHERE id = ?").run(payOffReplayId);
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 0 WHERE seller_id = 'sel_s60_shop'").run();
    const payDebtZeroLimZeroDebt = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({}),
      }),
      env,
    } as any);
    assert.equal(payDebtZeroLimZeroDebt.status, 403, 'pay-debt with daily_spend_limit=0 must return 403 even when fee_debt_core=0');
    sqlite.prepare("UPDATE user_ai_api_keys SET daily_spend_limit = 100000 WHERE id = ?").run(payOffReplayId);
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 25000 WHERE seller_id = 'sel_s60_shop'").run();

    // P2-2: Direct SePay/MoMo test-connection hard-blocked 403; GET /sepay & /momo mask bank/fee/volume; GET /transactions blocked 403 when wallet_view=false
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/sepay/test-connection', 'POST').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/seller/momo/test-connection', 'POST').kind, 'FORBIDDEN');

    const sepayTestBlk = await sellerSepayTestApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({}),
      }),
      env,
    } as any);
    assert.equal(sepayTestBlk.status, 403);

    const momoTestBlk = await sellerMomoTestApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': payOffReplayRaw },
        body: JSON.stringify({}),
      }),
      env,
    } as any);
    assert.equal(momoTestBlk.status, 403);

    const sepayTxBlk = await sellerSepayTxApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/transactions', {
        headers: { 'X-User-AI-Key': payOffReplayRaw },
      }),
      env,
    } as any);
    assert.equal(sepayTxBlk.status, 403);

    const momoTxBlk = await sellerMomoTxApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo/transactions', {
        headers: { 'X-User-AI-Key': payOffReplayRaw },
      }),
      env,
    } as any);
    assert.equal(momoTxBlk.status, 403);

    const sepayGetRedacted = await sellerSepayIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay', {
        headers: { 'X-User-AI-Key': payOffReplayRaw },
      }),
      env,
    } as any);
    assert.equal(sepayGetRedacted.status, 200);
    const sepayRedJson: any = await sepayGetRedacted.json();
    assert.equal(sepayRedJson.config.account_number, null);
    assert.equal(sepayRedJson.config.fee_debt_core, null);
    assert.equal(sepayRedJson.config.total_direct_volume_vnd, null);

    const momoGetRedacted = await sellerMomoIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/momo', {
        headers: { 'X-User-AI-Key': payOffReplayRaw },
      }),
      env,
    } as any);
    assert.equal(momoGetRedacted.status, 200);
    const momoRedJson: any = await momoGetRedacted.json();
    assert.equal(momoRedJson.config.fee_debt_core, null);
    assert.equal(momoRedJson.config.total_volume_vnd, null);
    assert.equal(momoRedJson.config.wallet_hidden, true);
  });

  // ---------------------------------------------------------------------------
  // 16. Tier-0 SSOT (24/24 Backend == UI) + Atomic pay-debt db.batch() & Idempotency-Key
  // ---------------------------------------------------------------------------
  await step('Tier-0 SSOT 24/24 parity (mission_service == ApiKeysModule) + Deal Hunter Tier-0/Tier-1 RBAC + pay-debt atomic db.batch() & Idempotency-Key', async () => {
    // 16a. Exact SSOT parity between src/shared/tier0Scopes.ts, mission_service.ts, and ApiKeysModule.tsx (now includes SELLER_DISCORD_BOT_MANAGE & BUNDLE_FULL_OPERATIONS)
    assert.equal(TIER0_RESTRICTED_SCOPE_LIST.length, 28, 'TIER0_RESTRICTED_SCOPE_LIST must contain all 28 canonical+legacy scopes');
    assert.equal(SHARED_TIER0_SCOPES.size, 28);
    assert.equal(SHARED_TIER0_SCOPES.has('SELLER_DISCORD_BOT_MANAGE'), true, 'SELLER_DISCORD_BOT_MANAGE must be strictly Tier-0');
    assert.equal(SHARED_TIER0_SCOPES.has('BUNDLE_FULL_OPERATIONS'), true, 'BUNDLE_FULL_OPERATIONS must be strictly Tier-0');
    assert.equal(SHARED_TIER0_SCOPES.has('D1_GUARD_MANAGE'), true, 'D1_GUARD_MANAGE must be strictly Tier-0');
    assert.equal(hasScope('UNIVERSAL_MALL_FULL', 'D1_GUARD_MANAGE'), false, 'UNIVERSAL_MALL_FULL must NOT grant D1_GUARD_MANAGE');
    assert.equal(hasScope('D1_GUARD_MANAGE', 'D1_GUARD_MANAGE'), true);
    assert.equal(BACKEND_TIER0_SCOPES, SHARED_TIER0_SCOPES, 'mission_service must re-export shared TIER0_RESTRICTED_SCOPES SSOT');
    assert.equal(SHARED_TIER0_SCOPES.has('DEAL_HUNTER_SETTLE'), true, 'DEAL_HUNTER_SETTLE must be strictly Tier-0');
    assert.equal(SHARED_TIER0_SCOPES.has('DEAL_HUNTER_MANAGE'), false, 'DEAL_HUNTER_MANAGE must remain Tier-1 operational');
    assert.equal(hasScope('DEAL_HUNTER_MANAGE', 'DEAL_HUNTER_MANAGE'), true);
    assert.equal(hasScope('DEAL_HUNTER_MANAGE', 'DEAL_HUNTER_SETTLE'), false, 'DEAL_HUNTER_MANAGE must NEVER escalate to DEAL_HUNTER_SETTLE');
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'DEAL_HUNTER_MANAGE'), true);
    assert.equal(hasScope('BUNDLE_FULL_OPERATIONS', 'DEAL_HUNTER_SETTLE'), false);
    assert.equal(hasScope('BUNDLE_FINANCE_WALLET', 'DEAL_HUNTER_SETTLE'), false, 'Generic finance bundle must NOT settle Deal Hunter Core');
    assert.equal(hasScope('UNIVERSAL_MALL_FULL', 'DEAL_HUNTER_MANAGE'), true);
    assert.equal(hasScope('UNIVERSAL_MALL_FULL', 'DEAL_HUNTER_SETTLE'), false, 'DEAL_HUNTER_SETTLE requires explicit grant or ADMIN_FULL');
    assert.equal(hasScope('DEAL_HUNTER_SETTLE', 'DEAL_HUNTER_SETTLE'), true);
    assert.equal(hasScope('DEAL_HUNTER_SETTLE', 'DEAL_HUNTER_MANAGE'), true);
    assert.equal(hasScope('ADMIN_FULL', 'DEAL_HUNTER_SETTLE'), true);

    const apiKeysUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(
      apiKeysUiSrc.includes("from '../../shared/tier0Scopes'"),
      'ApiKeysModule.tsx must import TIER0_RESTRICTED_SCOPES from src/shared/tier0Scopes.ts'
    );
    assert.equal(
      apiKeysUiSrc.includes('TIER0_RESTRICTED_SCOPE_IDS'),
      false,
      'ApiKeysModule.tsx must NOT keep a separate hardcoded TIER0_RESTRICTED_SCOPE_IDS Set'
    );

    const sepayMgrSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/seller/SellerSepayManager.tsx'), 'utf8');
    assert.ok(sepayMgrSrc.includes("'Idempotency-Key'"), 'SellerSepayManager.tsx must attach Idempotency-Key on pay-debt');

    // 16b. Atomic pay-debt with Idempotency-Key + exact daily-limit replay + rollback checks
    const atomicKeyRes = await userAiKeysIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/user/ai-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ name: 'PayDebt Atomic Idem Key', scopes: ['seller'] }),
      }),
      env,
    });
    assert.equal(atomicKeyRes.status, 200);
    const atomicKeyData: any = await atomicKeyRes.json();
    const atomicKeyId = atomicKeyData.key.id;
    const atomicRawKey = atomicKeyData.key.rawKey;

    const enableAtomic = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${atomicKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            wallet_view: true,
            wallet_pay: true,
            auto_approve_pay: true,
            per_order_spend_limit: 0,
          },
          daily_spend_limit: 15000, // Exact amount of our first pay-debt call!
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: atomicKeyId },
      env,
    });
    assert.equal(enableAtomic.status, 200);

    // Invalid Idempotency-Key format -> 400 INVALID_IDEMPOTENCY_KEY
    const badIdemRes = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': 'ab' },
        body: JSON.stringify({ amount_core: 5000 }),
      }),
      env,
    } as any);
    assert.equal(badIdemRes.status, 400);
    assert.equal(((await badIdemRes.json()) as any).code, 'INVALID_IDEMPOTENCY_KEY');

    // P2-3: Explicit non-positive or non-numeric amount_core MUST return 400 INVALID_AMOUNT (never fail-open full debt)
    for (const badAmt of [0, -500, 'abc', 12.5]) {
      const badAmtRes = await sellerSepayPayDebtApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey },
          body: JSON.stringify({ amount_core: badAmt }),
        }),
        env,
      } as any);
      assert.equal(badAmtRes.status, 400, `amount_core=${String(badAmt)} must return 400`);
      assert.equal(((await badAmtRes.json()) as any).code, 'INVALID_AMOUNT');
    }

    // Prepare known balance (50,000) & debt (25,000)
    sqlite.prepare("UPDATE members SET balance = 50000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 25000 WHERE seller_id = 'sel_s60_shop'").run();

    // 1st call: pay 15,000 Core with Idempotency-Key -> atomic deduction + security_logs record
    const idemKey1 = 'idem_paydebt_atomic_001';
    const firstPay = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': idemKey1 },
        body: JSON.stringify({ amount_core: 15000 }),
      }),
      env,
    } as any);
    assert.equal(firstPay.status, 200);
    const firstJson: any = await firstPay.json();
    assert.equal(firstJson.success, true);
    assert.equal(firstJson.paid_core, 15000);
    assert.equal(firstJson.remaining_debt_core, 10000);
    assert.equal(firstJson.idempotent_replay, false);

    const balAfter1 = (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance;
    const debtAfter1 = (sqlite.prepare("SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = 'sel_s60_shop'").get() as any).fee_debt_core;
    const spentAfter1 = (sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today;
    assert.equal(balAfter1, 35000, 'balance must drop atomically 50000 -> 35000');
    assert.equal(debtAfter1, 10000, 'fee_debt_core must drop atomically 25000 -> 10000');
    assert.equal(spentAfter1, 15000, 'daily_spent_today must equal 15000 (100% of daily_spend_limit)');

    // 2nd call with SAME Idempotency-Key EVEN when daily_spent_today === daily_spend_limit -> 200 idempotent_replay: true, 0 extra charge!
    const replayPay = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': idemKey1 },
        body: JSON.stringify({ amount_core: 15000 }),
      }),
      env,
    } as any);
    assert.equal(replayPay.status, 200);
    const replayJson: any = await replayPay.json();
    assert.equal(replayJson.success, true);
    assert.equal(replayJson.idempotent_replay, true);
    assert.equal(replayJson.paid_core, 15000);
    assert.equal(replayJson.remaining_debt_core, 10000);

    // P2-1: Reusing SAME Idempotency-Key with DIFFERENT amount_core (or {}) -> 409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH
    const mismatchPay = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': idemKey1 },
        body: JSON.stringify({ amount_core: 99999 }),
      }),
      env,
    } as any);
    assert.equal(mismatchPay.status, 409);
    assert.equal(((await mismatchPay.json()) as any).code, 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH');

    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance, 35000, 'replay must NOT double-deduct balance');
    assert.equal((sqlite.prepare("SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = 'sel_s60_shop'").get() as any).fee_debt_core, 10000, 'replay must NOT double-deduct debt');
    assert.equal((sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today, 15000, 'replay must NOT double-burn daily quota');

    // LOW-1: Lowering daily_spend_limit to 0 blocks even Stage B replay (403 WALLET_SPEND_LIMIT_ZERO)
    sqlite.prepare('UPDATE user_ai_api_keys SET daily_spend_limit = 0 WHERE id = ?').run(atomicKeyId);
    const zeroLimReplay = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': idemKey1 },
        body: JSON.stringify({ amount_core: 15000 }),
      }),
      env,
    } as any);
    assert.equal(zeroLimReplay.status, 403);
    assert.equal(((await zeroLimReplay.json()) as any).code, 'WALLET_SPEND_LIMIT_ZERO');
    sqlite.prepare('UPDATE user_ai_api_keys SET daily_spend_limit = 15000 WHERE id = ?').run(atomicKeyId);

    // Turn OFF payment_enabled -> replaying the SAME existing Idempotency-Key MUST STILL return 403!
    const disableAtomic = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${atomicKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({ wallet_permissions: { payment_enabled: false } }),
      }),
      params: { id: atomicKeyId },
      env,
    });
    assert.equal(disableAtomic.status, 200);

    const replayBlockedWhenOff = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': idemKey1 },
        body: JSON.stringify({ amount_core: 15000 }),
      }),
      env,
    } as any);
    assert.equal(replayBlockedWhenOff.status, 403, 'disabled payment key must NOT replay prior pay-debt receipt');

    // Re-enable with wallet_view=false & high limit -> verify replay masking + rollback + concurrent races!
    const reEnableRes = await userAiKeysIdApi.onRequestPut({
      request: new Request(`https://universal-mall-shop.pages.dev/api/user/ai-keys/${atomicKeyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}` },
        body: JSON.stringify({
          wallet_permissions: {
            payment_enabled: true,
            wallet_view: false,
            wallet_pay: true,
            auto_approve_pay: true,
            per_order_spend_limit: 0,
          },
          daily_spend_limit: 200000,
          current_password: 'MySecretPass!60',
        }),
      }),
      params: { id: atomicKeyId },
      env,
    });
    assert.equal(reEnableRes.status, 200);

    // Replay with wallet_view=false masks paid_core & remaining_debt_core to null
    const replayNoView = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': idemKey1 },
        body: JSON.stringify({ amount_core: 15000 }),
      }),
      env,
    } as any);
    assert.equal(replayNoView.status, 200);
    const replayNoViewJson: any = await replayNoView.json();
    assert.equal(replayNoViewJson.idempotent_replay, true);
    assert.equal(replayNoViewJson.paid_core, null);
    assert.equal(replayNoViewJson.remaining_debt_core, null);
    assert.equal(replayNoViewJson.wallet_hidden, true);

    sqlite.prepare("UPDATE members SET balance = 2000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 10000 WHERE seller_id = 'sel_s60_shop'").run();
    const spentBeforeLowBal = (sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today;

    const lowBalRes = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': 'idem_paydebt_lowbal_002' },
        body: JSON.stringify({ amount_core: 10000 }),
      }),
      env,
    } as any);
    assert.equal(lowBalRes.status, 400);
    const lowBalJson: any = await lowBalRes.json();
    assert.equal(lowBalJson.code, 'INSUFFICIENT_CORE_BALANCE');
    assert.ok(!String(lowBalJson.error || '').includes('10.000'), 'wallet_view=false must mask exact amount in 400 error');
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance, 2000, 'balance untouched on rollback');
    assert.equal((sqlite.prepare("SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = 'sel_s60_shop'").get() as any).fee_debt_core, 10000, 'debt untouched on rollback');
    assert.equal((sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today, spentBeforeLowBal, 'daily quota released on rollback');

    // Pre-invariant conflict test: concurrent debt drop right before batch commits -> Stmt #1 trips & returns 409 DEBT_CHANGED_CONCURRENTLY
    sqlite.prepare("UPDATE members SET balance = 50000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 10000 WHERE seller_id = 'sel_s60_shop'").run();
    const conflictBatchEnv = {
      ...env,
      DB: {
        prepare: env.DB.prepare.bind(env.DB),
        batch: async (stmts: any[]) => {
          sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 1000 WHERE seller_id = 'sel_s60_shop'").run();
          return env.DB.batch(stmts);
        },
      },
    };
    const conflictRes = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': 'idem_paydebt_race_003' },
        body: JSON.stringify({ amount_core: 10000 }),
      }),
      env: conflictBatchEnv,
    } as any);
    assert.equal(conflictRes.status, 409);
    assert.equal(((await conflictRes.json()) as any).code, 'DEBT_CHANGED_CONCURRENTLY');
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance, 50000, 'members.balance MUST NOT be deducted when debt changed concurrently');
    assert.equal((sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today, spentBeforeLowBal, 'daily quota MUST be released on 409');

    // P1-1 Race #1 (Full-debt concurrent retry hitting Stmt #1 malformed JSON after winner cleared debt):
    // Winner commits full 25,000 while Request B is between Stage B and Stage E -> Request B MUST return 200 idempotent_replay: true!
    sqlite.prepare("UPDATE members SET balance = 50000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 25000 WHERE seller_id = 'sel_s60_shop'").run();
    const raceFullKey = 'idem_paydebt_race_full_004';
    const spentBeforeRace1 = (sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today;
    let raceFullInjected = false;
    const raceFullEnv = {
      ...env,
      DB: {
        prepare: env.DB.prepare.bind(env.DB),
        batch: async (stmts: any[]) => {
          if (!raceFullInjected) {
            raceFullInjected = true;
            // Simulate Request A winning the exact same Idempotency-Key right before Request B enters db.batch()
            const winnerRes = await sellerSepayPayDebtApi.onRequestPost({
              request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}`, 'Idempotency-Key': raceFullKey },
                body: JSON.stringify({}),
              }),
              env,
            } as any);
            assert.equal(winnerRes.status, 200);
          }
          return env.DB.batch(stmts);
        },
      },
    };
    const loserFullRes = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': raceFullKey },
        body: JSON.stringify({}),
      }),
      env: raceFullEnv,
    } as any);
    assert.equal(loserFullRes.status, 200, 'P1-1: concurrent same-key full-debt race loser must return 200 idempotent_replay, NOT 400/409');
    const loserFullJson: any = await loserFullRes.json();
    assert.equal(loserFullJson.idempotent_replay, true);
    assert.equal(loserFullJson.wallet_hidden, true);
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance, 25000, 'balance deducted exactly ONCE');
    assert.equal((sqlite.prepare("SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = 'sel_s60_shop'").get() as any).fee_debt_core, 0, 'debt cleared exactly ONCE');
    assert.equal((sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today, spentBeforeRace1, 'loser released daily quota cleanly');

    // P1-1 Race #2 (True mid-batch rollback on Stmt #4 UNIQUE constraint failed AFTER Stmt #2 & Stmt #3 executed!):
    // Balance 50,000, debt 25,000, partial amount 5,000 -> winner leaves 45,000 & 20,000 -> loser passes Stmt #1, runs Stmt #2 & #3,
    // hits REAL SQLite UNIQUE constraint on security_logs.id at Stmt #4 -> SQLite rolls back Stmt #2 & #3 cleanly -> returns 200 idempotent_replay!
    sqlite.prepare("UPDATE members SET balance = 50000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 25000 WHERE seller_id = 'sel_s60_shop'").run();
    const raceUniqueKey = 'idem_paydebt_unique_rb_005';
    let raceUniqueInjected = false;
    const raceUniqueEnv = {
      ...env,
      DB: {
        prepare: env.DB.prepare.bind(env.DB),
        batch: async (stmts: any[]) => {
          if (!raceUniqueInjected) {
            raceUniqueInjected = true;
            const winnerPartial = await sellerSepayPayDebtApi.onRequestPost({
              request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}`, 'Idempotency-Key': raceUniqueKey },
                body: JSON.stringify({ amount_core: 5000 }),
              }),
              env,
            } as any);
            assert.equal(winnerPartial.status, 200);
          }
          return env.DB.batch(stmts);
        },
      },
    };
    const loserUniqueRes = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-AI-Key': atomicRawKey, 'Idempotency-Key': raceUniqueKey },
        body: JSON.stringify({ amount_core: 5000 }),
      }),
      env: raceUniqueEnv,
    } as any);
    assert.equal(loserUniqueRes.status, 200, 'Stmt #4 UNIQUE race loser must roll back Stmt #2 & #3 and return 200 idempotent_replay');
    assert.equal(((await loserUniqueRes.json()) as any).idempotent_replay, true);
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance, 45000, 'Stmt #2 balance update rolled back atomically on Stmt #4 UNIQUE');
    assert.equal((sqlite.prepare("SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = 'sel_s60_shop'").get() as any).fee_debt_core, 20000, 'Stmt #3 debt update rolled back atomically on Stmt #4 UNIQUE');
    assert.equal((sqlite.prepare('SELECT daily_spent_today FROM user_ai_api_keys WHERE id = ?').get(atomicKeyId) as any).daily_spent_today, spentBeforeRace1, 'quota released on Stmt #4 UNIQUE rollback');

    // LOW-4 + P2-2: Fractional REAL fee_debt_core (10000.9) settles 10000 via Math.floor & reads remaining_debt_core atomically inside batch
    sqlite.prepare("UPDATE members SET balance = 50000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 10000.9 WHERE seller_id = 'sel_s60_shop'").run();
    const fracRes = await sellerSepayPayDebtApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/pay-debt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userPassToken}`, 'Idempotency-Key': 'idem_paydebt_frac_006' },
        body: JSON.stringify({}),
      }),
      env,
    } as any);
    assert.equal(fracRes.status, 200);
    const fracJson: any = await fracRes.json();
    assert.equal(fracJson.paid_core, 10000);
    assert.equal(fracJson.remaining_debt_core, 0);

    // Restore clean balance & debt for hygiene
    sqlite.prepare("UPDATE members SET balance = 500000 WHERE id = 'usr_s60_member'").run();
    sqlite.prepare("UPDATE seller_sepay_configs SET fee_debt_core = 25000 WHERE seller_id = 'sel_s60_shop'").run();
  });

  // ---------------------------------------------------------------------------
  // 17. Manual SePay Credit No-Duplicate Ledger Guard (Backend + AdminDataService)
  // ---------------------------------------------------------------------------
  await step('Manual SePay credit prevents ghost wallet_transactions row: fail-closed UI, canonical TX-MANUAL-${txId}, zero /api/sync pushback', async () => {
    const testTxNum = '97109999';
    const expectedWalletTxId = `TX-MANUAL-${testTxNum}`;
    const balBefore = (sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance;

    // 17a. Backend POST /api/admin/sepay-credit writes exactly 1 row (`TX-MANUAL-97109999`) & returns `walletTransactionId`
    const creditRes = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          memberId: 'usr_s60_member',
          amount: 2000,
          transactionId: testTxNum,
          note: `Bù nạp SePay (GD: ${testTxNum} - WCG usr_s60_member)`,
          gateway: 'MBBank',
        }),
      }),
      env,
    } as any);
    assert.equal(creditRes.status, 200);
    const creditJson: any = await creditRes.json();
    assert.equal(creditJson.success, true);
    assert.equal(creditJson.walletTransactionId, expectedWalletTxId);
    assert.equal(creditJson.member.balanceBefore, balBefore);
    assert.equal(creditJson.member.balanceAfter, balBefore + 2000);

    const rowsAfter1 = sqlite
      .prepare("SELECT id, amount, balance_before, balance_after, description FROM wallet_transactions WHERE id LIKE ? OR description LIKE ?")
      .all(`%${testTxNum}%`, `%${testTxNum}%`) as any[];
    assert.equal(rowsAfter1.length, 1, 'Backend must insert strictly 1 wallet_transactions row');
    assert.equal(rowsAfter1[0].id, expectedWalletTxId);

    // 17b. Duplicate retry (even if sepay_transactions were later purged!) MUST return 409 isDuplicate & keep balance unchanged
    const dupRes = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          memberId: 'usr_s60_member',
          amount: 2000,
          transactionId: testTxNum,
          note: `Bù nạp SePay (GD: ${testTxNum} - WCG usr_s60_member)`,
          gateway: 'MBBank',
        }),
      }),
      env,
    } as any);
    assert.equal(dupRes.status, 409);
    assert.equal(((await dupRes.json()) as any).isDuplicate, true);

    sqlite.prepare('DELETE FROM sepay_transactions WHERE transaction_id = ?').run(testTxNum);
    const dupAfterPurgeRes = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          memberId: 'usr_s60_member',
          amount: 2000,
          transactionId: testTxNum,
          note: `Bù nạp SePay (GD: ${testTxNum} - WCG usr_s60_member)`,
          gateway: 'MBBank',
        }),
      }),
      env,
    } as any);
    assert.equal(dupAfterPurgeRes.status, 409, 'Pre-invariant must block double credit even if sepay_transactions was purged');
    assert.equal(((await dupAfterPurgeRes.json()) as any).isDuplicate, true);
    assert.equal((sqlite.prepare("SELECT balance FROM members WHERE id = 'usr_s60_member'").get() as any).balance, balBefore + 2000);

    // 17b-ii. Pre-existing webhook TX-DEP-<id> row MUST also block manual credit with 409 isDuplicate
    const webhookDupNum = '97108888';
    sqlite
      .prepare(
        `INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
         VALUES (?, 'usr_s60_member', 'member60@example.com', 'DEPOSIT', 2000, 1000, 3000, 'Nạp tự động SePay #97108888', 'COMPLETED', datetime('now'))`
      )
      .run(`TX-DEP-${webhookDupNum}`);
    const dupWebhookRes = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          memberId: 'usr_s60_member',
          amount: 2000,
          transactionId: webhookDupNum,
          note: `Bù nạp SePay (GD: ${webhookDupNum})`,
        }),
      }),
      env,
    } as any);
    assert.equal(dupWebhookRes.status, 409, 'Pre-existing webhook TX-DEP-* must block manual credit 409');
    assert.equal(((await dupWebhookRes.json()) as any).isDuplicate, true);
    sqlite.prepare('DELETE FROM wallet_transactions WHERE id = ?').run(`TX-DEP-${webhookDupNum}`);

    // 17b-iii. UNMATCHED -> SUCCESS atomic upsert + post-invariant exit guard
    const unmatchedNum = '97107777';
    sqlite
      .prepare(
        `INSERT INTO sepay_transactions (transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, note, created_at)
         VALUES (?, 'MBBank', '0123456', 3000, 'WCG unmatched', NULL, 'UNMATCHED', 'pending', datetime('now'))`
      )
      .run(unmatchedNum);
    const upgradeRes = await adminSepayCreditApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay-credit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({
          memberId: 'usr_s60_member',
          amount: 3000,
          transactionId: unmatchedNum,
          note: `Bù nạp SePay UNMATCHED (GD: ${unmatchedNum})`,
          gateway: 'MBBank',
        }),
      }),
      env,
    } as any);
    assert.equal(upgradeRes.status, 200);
    const upgradedSepayRow = sqlite.prepare('SELECT status, member_id FROM sepay_transactions WHERE transaction_id = ?').get(unmatchedNum) as any;
    assert.equal(upgradedSepayRow?.status, 'SUCCESS');
    assert.equal(upgradedSepayRow?.member_id, 'usr_s60_member');
    assert.equal(
      (sqlite.prepare('SELECT COUNT(*) AS cnt FROM wallet_transactions WHERE id = ?').get(`TX-MANUAL-${unmatchedNum}`) as any).cnt,
      1
    );
    sqlite.prepare('DELETE FROM wallet_transactions WHERE id = ?').run(`TX-MANUAL-${unmatchedNum}`);
    sqlite.prepare('DELETE FROM sepay_transactions WHERE transaction_id = ?').run(unmatchedNum);
    sqlite.prepare("UPDATE members SET balance = ? WHERE id = 'usr_s60_member'").run(balBefore + 2000);

    // 17c. Even if a later unrelated sync calls syncTransactionsToD1 with canonical TX-MANUAL-* id, ON CONFLICT(id) produces 0 duplicate rows
    await syncTransactionsToD1(env.DB, [
      {
        id: expectedWalletTxId,
        memberId: 'usr_s60_member',
        memberEmail: 'member60@example.com',
        type: 'DEPOSIT',
        amount: 2000,
        balanceBefore: balBefore,
        balanceAfter: balBefore + 2000,
        note: `Bù nạp SePay (GD: ${testTxNum} - WCG usr_s60_member)`,
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
      },
    ]);
    const rowsAfterSync = sqlite
      .prepare("SELECT id FROM wallet_transactions WHERE id LIKE ? OR description LIKE ?")
      .all(`%${testTxNum}%`, `%${testTxNum}%`) as any[];
    assert.equal(rowsAfterSync.length, 1, 'syncTransactionsToD1 with canonical TX-MANUAL-* id must NOT create a 2nd row');

    // 17d. Static & runtime behavior check of adminDataService.creditSepayDepositManually()
    const adminSvcSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/services/adminDataService.ts'), 'utf8');
    const methodStart = adminSvcSrc.indexOf('public async creditSepayDepositManually(');
    const methodEnd = adminSvcSrc.indexOf('// --- MODULE 11: CONTENT CMS ---', methodStart);
    assert.ok(methodStart > 0 && methodEnd > methodStart, 'Must locate creditSepayDepositManually method body');
    const methodBody = adminSvcSrc.slice(methodStart, methodEnd);

    assert.equal(methodBody.includes('this.saveTransactions()'), false, 'creditSepayDepositManually must NOT call saveTransactions() -> /api/sync');
    assert.equal(methodBody.includes('this.saveMembers()'), false, 'creditSepayDepositManually must NOT call saveMembers() -> pushFullStateToKV');
    assert.equal(methodBody.includes('this.saveSePayLogs()'), false, 'creditSepayDepositManually must NOT call saveSePayLogs() -> /api/sync');
    assert.equal(methodBody.includes('id: `tx_${Date.now()}`'), false, 'creditSepayDepositManually must NOT invent ghost tx_${Date.now()} IDs');
    assert.equal(methodBody.includes('Nạp duyệt thủ công:'), false, 'creditSepayDepositManually must NOT prepend duplicate ghost description prefix');
    assert.ok(methodBody.includes("fetch('/api/admin/sepay-credit'"), 'creditSepayDepositManually must call strictly same-origin /api/admin/sepay-credit');
    assert.equal(methodBody.includes('universal-mall-shop.pages.dev/api/admin/sepay-credit'), false, 'creditSepayDepositManually must NOT retry cross-origin prod hosts');
    assert.ok(methodBody.includes('if (!serverResponse || serverResponse.success !== true)'), 'creditSepayDepositManually must fail closed when backend fails');
    assert.ok(methodBody.includes('`TX-MANUAL-${canonicalBackendTxId}`'), 'creditSepayDepositManually must use canonical TX-MANUAL-${txId}');

    // Runtime execution of adminDataService.creditSepayDepositManually() with mocked fetch
    const origFetch = globalThis.fetch;
    const origWindow = (globalThis as any).window;
    const origDocument = (globalThis as any).document;
    const origLocalStorage = (globalThis as any).localStorage;
    const origSessionStorage = (globalThis as any).sessionStorage;
    const memStorage = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
      setItem: (k: string, v: string) => memStorage.set(k, String(v)),
      removeItem: (k: string) => memStorage.delete(k),
      clear: () => memStorage.clear(),
    };
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).sessionStorage = mockStorage;
    (globalThis as any).document = {
      addEventListener: () => {},
      removeEventListener: () => {},
      createElement: () => ({ style: {}, setAttribute: () => {} }),
      body: { appendChild: () => {} },
      visibilityState: 'visible',
      cookie: '',
    };
    (globalThis as any).window = {
      location: { hostname: 'admin-universal-mall.pages.dev', origin: 'https://admin-universal-mall.pages.dev' },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
      localStorage: mockStorage,
      sessionStorage: mockStorage,
    };
    // Prevent background constructor network fetches from hitting live network during unit import
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as any;
    try {
      const { adminDataService } = await import('../../src/admin/services/adminDataService');
      // Seed active admin credentials AFTER import so syncToCloudflareKV() is LIVE (proving non-vacuous /api/sync assertions!)
      mockStorage.setItem('pine_auth_token', 'test_admin_jwt_step17');
      const svcAny = adminDataService as any;
      svcAny.members = [
        { id: 'usr_s60_member', username: 's60_member', email: 'member60@example.com', balance: 27 },
      ];
      svcAny.walletTransactions = [];
      svcAny.sepayLogs = [];

      const fetchedCalls: { url: string; body: string }[] = [];

      // Case 1: Backend returns 500, 409, 403, 400, 200 {success:false}, 200 {}, and network throw ->
      // EVERY single one MUST make strictly 1 same-origin call, fail closed, mutate 0 state, and make 0 /api/sync calls!
      const failureScenarios: Array<{ label: string; handler: () => Promise<Response> }> = [
        {
          label: 'HTTP 500',
          handler: async () => new Response(JSON.stringify({ success: false, error: 'DB unavailable' }), { status: 500 }),
        },
        {
          label: 'HTTP 409',
          handler: async () => new Response(JSON.stringify({ success: false, isDuplicate: true, error: 'Dup' }), { status: 409 }),
        },
        {
          label: 'HTTP 403',
          handler: async () => new Response(JSON.stringify({ success: false, error: 'Forbidden' }), { status: 403 }),
        },
        {
          label: 'HTTP 400',
          handler: async () => new Response(JSON.stringify({ success: false, error: 'Bad req' }), { status: 400 }),
        },
        {
          label: 'HTTP 200 {success:false}',
          handler: async () => new Response(JSON.stringify({ success: false, error: 'Rejected' }), { status: 200 }),
        },
        {
          label: 'HTTP 200 {} malformed',
          handler: async () => new Response(JSON.stringify({}), { status: 200 }),
        },
        {
          label: 'Network reject',
          handler: async () => {
            throw new TypeError('Failed to fetch');
          },
        },
      ];

      for (const sc of failureScenarios) {
        const storageBeforeFail = new Map(memStorage);
        fetchedCalls.length = 0;
        globalThis.fetch = (async (url: any, init?: any) => {
          fetchedCalls.push({ url: String(url), body: String(init?.body || '') });
          return sc.handler();
        }) as any;

        const failRes = await adminDataService.creditSepayDepositManually({
          memberId: 'usr_s60_member',
          amount: 2000,
          transactionId: '97104172',
          note: 'Bù nạp SePay (GD: 97104172)',
        });
        assert.equal(failRes.success, false, `${sc.label} must return success: false`);
        assert.equal(fetchedCalls.length, 1, `${sc.label} must issue strictly 1 same-origin POST (no cross-origin retries)`);
        assert.equal(fetchedCalls[0].url, '/api/admin/sepay-credit', `${sc.label} must target same-origin /api/admin/sepay-credit`);
        assert.equal(svcAny.members[0].balance, 27, `${sc.label} must NOT mutate member balance`);
        assert.equal(svcAny.walletTransactions.length, 0, `${sc.label} must NOT insert ghost wallet tx`);
        assert.equal(svcAny.sepayLogs.length, 0, `${sc.label} must NOT mutate sepayLogs`);
        assert.deepEqual([...memStorage.entries()], [...storageBeforeFail.entries()], `${sc.label} must NOT mutate localStorage`);
        assert.equal(fetchedCalls.some((c) => c.url.includes('/api/sync')), false, `${sc.label} must NEVER call /api/sync`);
      }

      // Case 2: Backend returns 200 OK -> updates local UI with exact TX-MANUAL-97104172.
      // With active admin credentials, syncToCloudflareKV IS live (logAction pushes pine_admin_security_logs_v4),
      // while ZERO /api/sync calls push transactions/members/sepay_logs!
      fetchedCalls.length = 0;
      globalThis.fetch = (async (url: any, init?: any) => {
        fetchedCalls.push({ url: String(url), body: String(init?.body || '') });
        if (String(url) === '/api/admin/sepay-credit') {
          return new Response(
            JSON.stringify({
              success: true,
              message: 'OK',
              transactionId: '97104172',
              walletTransactionId: 'TX-MANUAL-97104172',
              creditedCore: 2000,
              member: {
                id: 'usr_s60_member',
                email: 'member60@example.com',
                balanceBefore: 27,
                balanceAfter: 2027,
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }) as any;

      const okRes = await adminDataService.creditSepayDepositManually({
        memberId: 'usr_s60_member',
        amount: 2000,
        transactionId: '97104172',
        note: 'Bù nạp SePay (GD: 97104172 - WCG usr_s60_member)',
      });
      assert.equal(okRes.success, true);
      assert.equal(svcAny.members[0].balance, 2027);
      assert.equal(svcAny.walletTransactions.length, 1);
      assert.equal(svcAny.walletTransactions[0].id, 'TX-MANUAL-97104172');
      assert.equal(svcAny.walletTransactions[0].balanceBefore, 27);
      assert.equal(svcAny.walletTransactions[0].balanceAfter, 2027);
      assert.equal(svcAny.walletTransactions[0].note, 'Bù nạp SePay (GD: 97104172 - WCG usr_s60_member)');
      assert.equal(
        fetchedCalls.filter((c) => c.url === '/api/admin/sepay-credit').length,
        1,
        'Must call same-origin /api/admin/sepay-credit exactly once'
      );
      // Strict allowlist on ALL /api/sync calls: syncToCloudflareKV is live (security log pushed),
      // and ZERO non-security-log keys (pine_admin_transactions_v4 / pine_admin_members_v4 / pine_admin_sepay_logs_v4) may be pushed!
      const syncCalls = fetchedCalls.filter((c) => c.url.includes('/api/sync'));
      const secSyncPushes = syncCalls.filter((c) => c.body.includes('pine_admin_security_logs_v4'));
      assert.ok(secSyncPushes.length >= 1, 'syncToCloudflareKV must be active in test so non-push assertion is non-vacuous');
      const unexpectedSyncPushes = syncCalls.filter((c) => !c.body.includes('pine_admin_security_logs_v4'));
      assert.equal(
        unexpectedSyncPushes.length,
        0,
        `Must NEVER push non-security-log keys (transactions/members/sepay_logs) to /api/sync; got: ${JSON.stringify(unexpectedSyncPushes)}`
      );
      assert.equal(
        svcAny.walletTransactions.some((t: any) => /^tx_\d+$/.test(String(t.id))),
        false,
        'Zero ghost tx_<timestamp> rows allowed'
      );
    } finally {
      globalThis.fetch = origFetch;
      (globalThis as any).window = origWindow;
      (globalThis as any).document = origDocument;
      (globalThis as any).localStorage = origLocalStorage;
      (globalThis as any).sessionStorage = origSessionStorage;
    }

    // Cleanup test balance & tx in isolated sqlite harness
    sqlite.prepare("UPDATE members SET balance = ? WHERE id = 'usr_s60_member'").run(balBefore);
    sqlite.prepare('DELETE FROM wallet_transactions WHERE id = ?').run(expectedWalletTxId);
  });

  await step('P1-9a: Hardcoded key_system_master ID never auto-elevates to OWNER_MASTER when scope is downgraded to MARKETPLACE_MANAGE', async () => {
    const downgradedRaw = 'wcg_s60_downgraded_master_id_key_0000000001';
    const downgradedHash = await computeSha256(downgradedRaw);
    const prevMasterRow: any = sqlite
      .prepare("SELECT * FROM mission_ai_api_keys WHERE id = 'key_system_master'")
      .get();
    sqlite.prepare("DELETE FROM mission_ai_api_keys WHERE id = 'key_system_master'").run();
    sqlite
      .prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
         VALUES ('key_system_master', 'Downgraded System Master', ?, 'wcg_s60_do••••', 'MARKETPLACE_MANAGE', '', 1, datetime('now'))`
      )
      .run(downgradedHash);

    try {
      // 1. verifyAdminAuth for MARKETPLACE_MANAGE must NOT elevate to OWNER_MASTER / FULL
      const authMp = await verifyAdminAuth(
        new Request('https://admin-universal-mall.pages.dev/api/admin/seller-config', {
          headers: { 'X-Api-Key': downgradedRaw },
        }),
        env,
        'MARKETPLACE_MANAGE'
      );
      assert.equal(authMp.authorized, true);
      assert.equal(authMp.adminRole, 'API_KEY', 'Downgraded key_system_master must NOT get OWNER_MASTER');
      assert.equal(authMp.isSuperAdminOwner, false, 'Downgraded key_system_master must NOT get isSuperAdminOwner=true');
      assert.equal(authMp.scope, 'MARKETPLACE_MANAGE');

      // 2. verifyAdminAuth for Tier-0 SYSTEM_SETTINGS_FULL -> 403
      const authTier0 = await verifyAdminAuth(
        new Request('https://admin-universal-mall.pages.dev/api/admin/settings', {
          headers: { 'X-Api-Key': downgradedRaw },
        }),
        env,
        'SYSTEM_SETTINGS_FULL'
      );
      assert.equal(authTier0.authorized, false);
      assert.equal(authTier0.statusCode, 403);

      // 3. PUT /api/admin/seller-config toggling auto_approve_seller_enabled -> 403 SUPER_ADMIN_REQUIRED
      const putRes = await sellerConfigApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': downgradedRaw },
          body: JSON.stringify({ auto_approve_seller_enabled: true }),
        }),
        env,
      } as any);
      assert.equal(putRes.status, 403);
      const putJson: any = await putRes.json();
      assert.equal(putJson.code, 'SUPER_ADMIN_REQUIRED');

      // 4. Genuine ADMIN_FULL key_system_master STILL retains OWNER_MASTER & 200 OK
      sqlite.prepare("UPDATE mission_ai_api_keys SET scope = 'ADMIN_FULL' WHERE id = 'key_system_master'").run();
      const authFull = await verifyAdminAuth(
        new Request('https://admin-universal-mall.pages.dev/api/admin/settings', {
          headers: { 'X-Api-Key': downgradedRaw },
        }),
        env,
        'SYSTEM_SETTINGS_FULL'
      );
      assert.equal(authFull.authorized, true);
      assert.equal(authFull.adminRole, 'OWNER_MASTER');
      assert.equal(authFull.isSuperAdminOwner, true);
      assert.equal(authFull.scope, 'FULL');

      const putFullOk = await sellerConfigApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Api-Key': downgradedRaw },
          body: JSON.stringify({ auto_approve_seller_enabled: false }),
        }),
        env,
      } as any);
      assert.equal(putFullOk.status, 200);
    } finally {
      sqlite.prepare("DELETE FROM mission_ai_api_keys WHERE id = 'key_system_master'").run();
      if (prevMasterRow) {
        sqlite
          .prepare(
            `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            prevMasterRow.id,
            prevMasterRow.key_name,
            prevMasterRow.api_key_hash,
            prevMasterRow.key_prefix,
            prevMasterRow.scope,
            prevMasterRow.raw_key,
            prevMasterRow.is_active,
            prevMasterRow.created_at
          );
      }
    }
  });

  console.log(`\n🎉 Suite #60 PASSED (${passed}/${passed} checks)!`);
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ Suite #60 FAILED:', err);
  process.exit(1);
});
