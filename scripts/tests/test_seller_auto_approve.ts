/**
 * Suite #67 — Group 1: Auto-Approve New Sellers (SUPER_ADMIN Only, Fail-Closed Risk=0, Audit & UI Distinction)
 * Runs against real Pages Function handlers + production D1 schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import {
  assessShopRisk,
  hashNormalizedIdentifier,
  normalizeScamIdentifier,
} from '../../functions/services/scam_risk_service';
import { getMarketplaceConfigStrict } from '../../functions/services/marketplace_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import * as sellerConfigApi from '../../functions/api/admin/seller-config';
import * as sellerRegisterApi from '../../functions/api/seller/index';
import * as adminSellersListApi from '../../functions/api/admin/sellers/index';
import * as adminSellerApproveApi from '../../functions/api/admin/sellers/[id]/approve';

const TEST_JWT_SECRET = 'synthetic_suite67_jwt_secret_key_for_unit_test_01';
const TEST_PEPPER = 'synthetic_suite67_password_pepper_01';
const TEST_PEPPER_SALT = 'synthetic_suite67_pepper_salt_000001';
const TEST_MASTER_KEY = 'synthetic_suite67_master_admin_api_key_0001';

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
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function main() {
  console.log('=== Suite #67: Auto-Approve Sellers (Group 1) ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    PASSWORD_PEPPER: TEST_PEPPER,
    PEPPER_SALT: TEST_PEPPER_SALT,
    ADMIN_API_KEY: TEST_MASTER_KEY,
  };

  const superToken = await createSignedToken('usr_s67_super', TEST_JWT_SECRET);
  const adminToken = await createSignedToken('usr_s67_admin', TEST_JWT_SECRET);
  const memberTokens: string[] = [];
  for (let i = 1; i <= 6; i++) {
    memberTokens.push(await createSignedToken(`usr_s67_m${i}`, TEST_JWT_SECRET));
  }

  const pwHash = await hashPasswordPBKDF2('MySecretPass!67', TEST_PEPPER);

  const insertMember = sqlite.prepare(
    `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?, datetime('now'))`
  );
  insertMember.run('usr_s67_super', 's67_super', 'Super Admin 67', 'Super Admin 67', 'super67@example.com', 'SUPER_ADMIN', pwHash, superToken);
  insertMember.run('usr_s67_admin', 's67_admin', 'Regular Admin 67', 'Regular Admin 67', 'admin67@example.com', 'ADMIN', pwHash, adminToken);
  for (let i = 1; i <= 6; i++) {
    insertMember.run(
      `usr_s67_m${i}`,
      `s67_m${i}`,
      `Seller Owner ${i}`,
      `Seller Owner ${i}`,
      `seller67_${i}@example.com`,
      'MEMBER',
      pwHash,
      memberTokens[i - 1]
    );
  }

  // Seed a scoped MARKETPLACE_MANAGE API key (non-SUPER_ADMIN)
  const scopedKeyRaw = 'wcg_s67_scoped_marketplace_key_00000000000001';
  const scopedKeyHash = await computeSha256(scopedKeyRaw);
  sqlite
    .prepare(
      `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
       VALUES ('key_s67_scoped', 'Scoped Marketplace Key', ?, 'wcg_s67_sc••••', 'MARKETPLACE_MANAGE', '', 1, datetime('now'))`
    )
    .run(scopedKeyHash);

  // Seed a community scam report for a test phone number so risky registration scores > 0
  const riskyPhone = '0909888777';
  const normPhone = await normalizeScamIdentifier({ db, idType: 'PHONE', rawValue: riskyPhone });
  assert.ok(normPhone.ok, 'Normalized test risky phone');
  const riskyPhoneHash = await hashNormalizedIdentifier(normPhone.normalizedValue!, TEST_PEPPER_SALT);
  sqlite
    .prepare(
      `INSERT INTO scam_identifier_reports (
         id, id_hash, id_type, source, raw_preview, report_count, severity, is_official, hash_version, last_reported_at, status
       ) VALUES ('scam_s67_phone1', ?, 'PHONE', 'TEST_SUITE_67', '090***777', 3, 'OFFICIAL', 1, 1, datetime('now'), 'REPORTED')`
    )
    .run(riskyPhoneHash);

  let shop1Id = '';
  let shop2Id = '';
  let shop3Id = '';

  await step('Default auto-approve config is OFF (false) & target TRIAL; only SUPER_ADMIN can view/update', async () => {
    // 1. SUPER_ADMIN GET sees default false + TRIAL
    const resSuper = await sellerConfigApi.onRequestGet({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'GET', superToken),
      env,
    } as any);
    assert.equal(resSuper.status, 200);
    const dataSuper: any = await resSuper.json();
    assert.equal(dataSuper.can_manage_auto_approve_seller, true);
    assert.equal(dataSuper.config.auto_approve_seller_enabled, false);
    assert.equal(dataSuper.config.auto_approve_seller_target_status, 'TRIAL');

    // 2. Regular ADMIN GET must NOT see auto_approve fields
    const resAdmin = await sellerConfigApi.onRequestGet({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'GET', adminToken),
      env,
    } as any);
    assert.equal(resAdmin.status, 200);
    const dataAdmin: any = await resAdmin.json();
    assert.equal(dataAdmin.can_manage_auto_approve_seller, false);
    assert.equal('auto_approve_seller_enabled' in dataAdmin.config, false);
    assert.equal('auto_approve_seller_target_status' in dataAdmin.config, false);

    // 3. Regular ADMIN PUT attempting to modify auto-approve -> 403 SUPER_ADMIN_REQUIRED
    const resAdminPut = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', adminToken, {
        auto_approve_seller_enabled: true,
      }),
      env,
    } as any);
    assert.equal(resAdminPut.status, 403);
    const errAdminPut: any = await resAdminPut.json();
    assert.equal(errAdminPut.code, 'SUPER_ADMIN_REQUIRED');

    // 4. Scoped MARKETPLACE_MANAGE API Key GET omits fields & PUT -> 403
    const resKeyGet = await sellerConfigApi.onRequestGet({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'GET', undefined, undefined, {
        'X-Api-Key': scopedKeyRaw,
      }),
      env,
    } as any);
    assert.equal(resKeyGet.status, 200);
    const dataKeyGet: any = await resKeyGet.json();
    assert.equal(dataKeyGet.can_manage_auto_approve_seller, false);
    assert.equal('auto_approve_seller_enabled' in dataKeyGet.config, false);

    const resKeyPut = await sellerConfigApi.onRequestPut({
      request: makeReq(
        'https://admin-universal-mall.pages.dev/api/admin/seller-config',
        'PUT',
        undefined,
        { auto_approve_seller_target_status: 'ACTIVE' },
        { 'X-Api-Key': scopedKeyRaw }
      ),
      env,
    } as any);
    assert.equal(resKeyPut.status, 403);

    // 5. Regular ADMIN PUT updating unrelated config (hold_hours) succeeds without leaking/altering auto-approve
    const resAdminHold = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', adminToken, {
        hold_hours: 120,
      }),
      env,
    } as any);
    assert.equal(resAdminHold.status, 200);
    const dataAdminHold: any = await resAdminHold.json();
    assert.equal(dataAdminHold.config.hold_hours, 120);
    assert.equal('auto_approve_seller_enabled' in dataAdminHold.config, false);
  });

  await step('When auto-approve is OFF, safe new store registration stays PENDING', async () => {
    const res = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[0], {
        name: '__TEST_VERIFY__ Shop One',
        slug: 'test-verify-shop-one',
        contact_phone: '0911111101',
        bank_name: 'TPBank',
        bank_account: '1000000001',
        bank_account_name: 'NGUYEN TEST ONE',
      }),
      env,
    } as any);
    assert.equal(res.status, 201);
    const data: any = await res.json();
    assert.equal(data.status, 'PENDING');
    assert.equal(data.approval_mode, null);
    shop1Id = data.seller_id;

    const row: any = sqlite.prepare('SELECT status, approval_mode FROM sellers WHERE id = ?').get(shop1Id);
    assert.equal(row.status, 'PENDING');
    assert.equal(row.approval_mode, null);
  });

  await step('Turning ON (TRIAL) does NOT retroactively approve existing PENDING shop, and auto-approves new SAFE(score=0) shop + writes audit log', async () => {
    // Reject invalid target status first
    const badPut = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        auto_approve_seller_enabled: true,
        auto_approve_seller_target_status: 'INVALID_STATUS',
      }),
      env,
    } as any);
    assert.equal(badPut.status, 400);

    // Enable auto-approve -> TRIAL
    const enableRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        auto_approve_seller_enabled: true,
        auto_approve_seller_target_status: 'TRIAL',
        default_trial_product_limit: 7,
        default_trial_order_max: 350,
      }),
      env,
    } as any);
    assert.equal(enableRes.status, 200);

    // Prior PENDING Shop 1 MUST remain PENDING
    const shop1AfterToggle: any = sqlite.prepare('SELECT status, approval_mode FROM sellers WHERE id = ?').get(shop1Id);
    assert.equal(shop1AfterToggle.status, 'PENDING');
    assert.equal(shop1AfterToggle.approval_mode, null);

    // Safe Shop 2 registers -> auto-approved to TRIAL
    const reg2Res = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[1], {
        name: '__TEST_VERIFY__ Shop Two Safe',
        slug: 'test-verify-shop-two',
        contact_phone: '0911111102',
        bank_name: 'TPBank',
        bank_account: '1000000002',
        bank_account_name: 'NGUYEN TEST TWO',
      }),
      env,
    } as any);
    assert.equal(reg2Res.status, 201);
    const reg2Data: any = await reg2Res.json();
    assert.equal(reg2Data.status, 'TRIAL');
    assert.equal(reg2Data.approval_mode, 'AUTO');
    assert.equal(reg2Data.scam_risk?.risk_score, 0);
    shop2Id = reg2Data.seller_id;

    const shop2Row: any = sqlite
      .prepare('SELECT status, approval_mode, auto_approved_at, auto_approved_risk_score, trial_product_limit, trial_order_max FROM sellers WHERE id = ?')
      .get(shop2Id);
    assert.equal(shop2Row.status, 'TRIAL');
    assert.equal(shop2Row.approval_mode, 'AUTO');
    assert.ok(shop2Row.auto_approved_at);
    assert.equal(shop2Row.auto_approved_risk_score, 0);
    assert.equal(shop2Row.trial_product_limit, 7);
    assert.equal(shop2Row.trial_order_max, 350);

    // Audit log created
    const auditRow: any = sqlite
      .prepare("SELECT action, target_id, details FROM security_logs WHERE action = 'SELLER_AUTO_APPROVED' AND target_id = ?")
      .get(shop2Id);
    assert.ok(auditRow, 'SELLER_AUTO_APPROVED audit log must exist');
    const details = JSON.parse(auditRow.details);
    assert.equal(details.target_status, 'TRIAL');
    assert.equal(details.risk_score, 0);
  });

  await step('Switching target_status to ACTIVE auto-approves new SAFE(score=0) shop straight to ACTIVE', async () => {
    const activePut = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        auto_approve_seller_enabled: true,
        auto_approve_seller_target_status: 'ACTIVE',
      }),
      env,
    } as any);
    assert.equal(activePut.status, 200);

    const reg3Res = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[2], {
        name: '__TEST_VERIFY__ Shop Three Active',
        slug: 'test-verify-shop-three',
        contact_phone: '0911111103',
        bank_name: 'TPBank',
        bank_account: '1000000003',
        bank_account_name: 'NGUYEN TEST THREE',
      }),
      env,
    } as any);
    assert.equal(reg3Res.status, 201);
    const reg3Data: any = await reg3Res.json();
    assert.equal(reg3Data.status, 'ACTIVE');
    assert.equal(reg3Data.approval_mode, 'AUTO');
    shop3Id = reg3Data.seller_id;

    const auditRow: any = sqlite
      .prepare("SELECT action, details FROM security_logs WHERE action = 'SELLER_AUTO_APPROVED' AND target_id = ?")
      .get(shop3Id);
    assert.ok(auditRow);
    assert.equal(JSON.parse(auditRow.details).target_status, 'ACTIVE');
  });

  await step('Risky shop (risk_score > 0), missing PEPPER_SALT (fail-closed), and REJECTED resubmission stay PENDING', async () => {
    // 1. Risky phone -> score > 0 -> PENDING
    const riskyRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[3], {
        name: '__TEST_VERIFY__ Shop Four Risky',
        slug: 'test-verify-shop-four',
        contact_phone: riskyPhone,
        bank_name: 'TPBank',
        bank_account: '1000000004',
        bank_account_name: 'NGUYEN TEST FOUR',
      }),
      env,
    } as any);
    assert.equal(riskyRes.status, 201);
    const riskyData: any = await riskyRes.json();
    assert.equal(riskyData.status, 'PENDING');
    assert.equal(riskyData.approval_mode, null);
    assert.ok(Number(riskyData.scam_risk?.risk_score || 0) > 0, 'Risk score must be > 0');

    // 2. Fail-closed when PEPPER_SALT missing -> PENDING
    const noPepperEnv = { ...env, PEPPER_SALT: '' };
    const noPepperRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[4], {
        name: '__TEST_VERIFY__ Shop Five NoPepper',
        slug: 'test-verify-shop-five',
        contact_phone: '0911111105',
        bank_name: 'TPBank',
        bank_account: '1000000005',
        bank_account_name: 'NGUYEN TEST FIVE',
      }),
      env: noPepperEnv,
    } as any);
    assert.equal(noPepperRes.status, 201);
    const noPepperData: any = await noPepperRes.json();
    assert.equal(noPepperData.status, 'PENDING');
    assert.equal(noPepperData.approval_mode, null);

    // 3. Previously REJECTED shop resubmits -> stays PENDING even when auto-approve is ON
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reject_reason, created_at, updated_at)
         VALUES ('sel_s67_rejected', 'usr_s67_m6', '__TEST_VERIFY__ Shop Six Rejected', 'test-verify-shop-six', 'REJECTED', 'old reason', datetime('now'), datetime('now'))`
      )
      .run();
    const resubmitRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[5], {
        name: '__TEST_VERIFY__ Shop Six Resubmitted',
        slug: 'test-verify-shop-six',
        contact_phone: '0911111106',
        bank_name: 'TPBank',
        bank_account: '1000000006',
        bank_account_name: 'NGUYEN TEST SIX',
      }),
      env,
    } as any);
    assert.equal(resubmitRes.status, 201);
    const resubmitData: any = await resubmitRes.json();
    assert.equal(resubmitData.status, 'PENDING');
    assert.equal(resubmitData.approval_mode, null);
  });

  await step('Manual approve marks approval_mode=MANUAL and admin sellers list distinguishes AUTO vs MANUAL', async () => {
    const manualRes = await adminSellerApproveApi.onRequestPost({
      request: makeReq(`https://admin-universal-mall.pages.dev/api/admin/sellers/${shop1Id}/approve`, 'POST', adminToken, {
        status: 'TRIAL',
      }),
      env,
      params: { id: shop1Id },
    } as any);
    assert.equal(manualRes.status, 200);

    const listRes = await adminSellersListApi.onRequestGet({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/sellers?limit=50', 'GET', adminToken),
      env,
    } as any);
    assert.equal(listRes.status, 200);
    const listData: any = await listRes.json();
    const byId = new Map<string, any>((listData.sellers || []).map((s: any) => [s.id, s]));

    assert.equal(byId.get(shop1Id)?.approval_mode, 'MANUAL');
    assert.equal(byId.get(shop2Id)?.approval_mode, 'AUTO');
    assert.equal(byId.get(shop3Id)?.approval_mode, 'AUTO');
  });

  await step('Frontend Admin UI wires SUPER_ADMIN gate & 6-locale t(sellerAutoApprove.*) badges', () => {
    const panelSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/admin/modules/SellerMarketplaceConfigPanel.tsx'),
      'utf8'
    );
    const modSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/admin/modules/SellerModerationModule.tsx'),
      'utf8'
    );
    assert.ok(panelSrc.includes('canManageAutoApproveSeller'), 'Config panel must gate on canManageAutoApproveSeller');
    assert.ok(panelSrc.includes("t('sellerAutoApprove.sectionTitle')"));
    assert.ok(modSrc.includes("t('sellerAutoApprove.badgeAuto')"));
    assert.ok(modSrc.includes("t('sellerAutoApprove.badgeManual')"));
  });

  // ---------------------------------------------------------------------------
  // 8-12. Audit Hardening Regressions (P1-8, P1-9, P1-10, P2-2)
  // ---------------------------------------------------------------------------
  for (let i = 7; i <= 14; i++) {
    const tok = await createSignedToken(`usr_s67_m${i}`, TEST_JWT_SECRET);
    memberTokens.push(tok);
    insertMember.run(
      `usr_s67_m${i}`,
      `s67_m${i}`,
      `Seller Owner ${i}`,
      `Seller Owner ${i}`,
      `seller67_${i}@example.com`,
      'MEMBER',
      pwHash,
      tok
    );
  }

  await step('P1-8a: Block auto-approve when bank/phone missing, invalid/unlinked, or called via USER_API_KEY', async () => {
    // Ensure auto-approve is ON (ACTIVE)
    const onRes = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', superToken, {
        auto_approve_seller_enabled: true,
        auto_approve_seller_target_status: 'ACTIVE',
      }),
      env,
    } as any);
    assert.equal(onRes.status, 200);

    // 1. Missing bank_name / bank_account / contact_phone -> stays PENDING
    const noIdRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[6], {
        name: '__TEST_VERIFY__ Shop Missing Id',
        slug: 'test-verify-missing-id',
      }),
      env,
    } as any);
    assert.equal(noIdRes.status, 201);
    const noIdJson: any = await noIdRes.json();
    assert.equal(noIdJson.status, 'PENDING');
    assert.equal(noIdJson.approval_mode, null);

    // 2. Unnormalizable garbage phone/bank -> linkShopIdentifier skips -> stays PENDING
    const badIdRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[7], {
        name: '__TEST_VERIFY__ Shop Invalid Id',
        slug: 'test-verify-invalid-id',
        contact_phone: 'not-a-phone',
        bank_name: 'TPBank',
        bank_account: '---',
      }),
      env,
    } as any);
    assert.equal(badIdRes.status, 201);
    const badIdJson: any = await badIdRes.json();
    assert.equal(badIdJson.status, 'PENDING');
    assert.equal(badIdJson.approval_mode, null);

    // 3. Personal USER_API_KEY (wcg_ai_usr_*) -> stays PENDING (never auto-approved)
    const genUsrKey = await generateUserAiApiKey('usr_s67_m9');
    const nowIso = new Date().toISOString();
    sqlite
      .prepare(
        `INSERT INTO user_ai_api_keys (
           id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
           daily_spend_limit, daily_spent_today, daily_spent_date, daily_withdraw_limit, daily_withdrawn_today,
           max_devices, is_active, call_count, expires_at, revoked_at, created_at, updated_at
         ) VALUES (
           'uak_s67_m9', 'usr_s67_m9', 'Seller Reg Key', ?, ?, '["seller"]', '{}',
           0, 0, '', 0, 0, 5, 1, 0, NULL, NULL, ?, ?
         )`
      )
      .run(genUsrKey.keyHash, genUsrKey.keyPrefix, nowIso, nowIso);

    const apiKeyRegRes = await sellerRegisterApi.onRequestPost({
      request: makeReq(
        'https://universal-mall-shop.pages.dev/api/seller',
        'POST',
        genUsrKey.rawKey,
        {
          name: '__TEST_VERIFY__ Shop UserApiKey',
          slug: 'test-verify-user-apikey',
          contact_phone: '0911111109',
        },
        { 'CF-Connecting-IP': '203.0.113.67' }
      ),
      env,
    } as any);
    assert.equal(apiKeyRegRes.status, 201);
    const apiKeyRegJson: any = await apiKeyRegRes.json();
    assert.equal(apiKeyRegJson.status, 'PENDING');
    assert.equal(apiKeyRegJson.approval_mode, null);
  });

  await step('P1-8b: assessShopRisk propagates D1 read errors (fail-closed) so POST /api/seller stays PENDING on D1 outage', async () => {
    const makeFaultyDb = (failSubstr: string) => ({
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        if (sql.includes(failSubstr)) {
          return {
            bind(..._args: any[]) {
              return {
                all: async () => {
                  throw new Error(`D1_FAULT_INJECTED:${failSubstr}`);
                },
                first: async () => {
                  throw new Error(`D1_FAULT_INJECTED:${failSubstr}`);
                },
                run: async () => {
                  throw new Error(`D1_FAULT_INJECTED:${failSubstr}`);
                },
              };
            },
            all: async () => {
              throw new Error(`D1_FAULT_INJECTED:${failSubstr}`);
            },
            first: async () => {
              throw new Error(`D1_FAULT_INJECTED:${failSubstr}`);
            },
            run: async () => {
              throw new Error(`D1_FAULT_INJECTED:${failSubstr}`);
            },
          };
        }
        return stmt;
      },
      batch(stmts: any[]) {
        return db.batch(stmts);
      },
      exec(sql: string) {
        return db.exec(sql);
      },
    });

    // Direct assessShopRisk MUST reject when scam_identifier_reports fails
    await assert.rejects(
      () =>
        assessShopRisk({
          db: makeFaultyDb('FROM scam_identifier_reports') as any,
          sellerId: shop2Id,
        }),
      /D1_FAULT_INJECTED:FROM scam_identifier_reports/
    );

    // Direct assessShopRisk MUST reject when shop_identifier_links fails
    await assert.rejects(
      () =>
        assessShopRisk({
          db: makeFaultyDb('FROM shop_identifier_links WHERE seller_id = ? AND is_active = 1') as any,
          sellerId: shop2Id,
        }),
      /D1_FAULT_INJECTED/
    );

    // POST /api/seller with risky phone while scam_identifier_reports errors -> MUST fail-closed to PENDING (never AUTO ACTIVE)
    const faultyEnv = { ...env, DB: makeFaultyDb('FROM scam_identifier_reports') };
    const failClosedRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[9], {
        name: '__TEST_VERIFY__ Shop FaultyScamRead',
        slug: 'test-verify-faulty-scam-read',
        contact_phone: riskyPhone,
        bank_name: 'TPBank',
        bank_account: '1000000010',
        bank_account_name: 'NGUYEN TEST TEN',
      }),
      env: faultyEnv,
    } as any);
    assert.equal(failClosedRes.status, 201);
    const failClosedJson: any = await failClosedRes.json();
    assert.equal(failClosedJson.status, 'PENDING');
    assert.equal(failClosedJson.approval_mode, null);
  });

  await step('P1-9b: getMarketplaceConfigStrict distinguishes READ_ERROR/CORRUPT_DATA and PUT /api/admin/seller-config aborts 503 without overwriting auto_approve_seller_enabled', async () => {
    // 1. D1 READ_ERROR during regular ADMIN PUT hold_hours -> 503 CONFIG_READ_ERROR, auto_approve stays true!
    const faultyConfigDb = {
      prepare(sql: string) {
        if (sql.includes("key = 'wcg_marketplace_config_v1'") && /^SELECT/i.test(sql.trim())) {
          return {
            first: async () => {
              throw new Error('D1_CONFIG_TIMEOUT');
            },
            bind() {
              return this;
            },
          };
        }
        return db.prepare(sql);
      },
      batch: (s: any[]) => db.batch(s),
      exec: (s: string) => db.exec(s),
    };

    const strictReadErr = await getMarketplaceConfigStrict(faultyConfigDb as any);
    assert.equal(strictReadErr.ok, false);
    if (!strictReadErr.ok) assert.equal(strictReadErr.status, 'READ_ERROR');

    const put503 = await sellerConfigApi.onRequestPut({
      request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', adminToken, {
        hold_hours: 96,
      }),
      env: { ...env, DB: faultyConfigDb },
    } as any);
    assert.equal(put503.status, 503);
    const put503Json: any = await put503.json();
    assert.equal(put503Json.code, 'CONFIG_READ_ERROR');

    // Verify stored config was NOT overwritten
    const after503 = await getMarketplaceConfigStrict(db);
    assert.equal(after503.ok, true);
    if (after503.ok) {
      assert.equal(after503.config.auto_approve_seller_enabled, true);
    }

    // 2. CORRUPT_DATA JSON -> 503 CONFIG_CORRUPT_DATA
    const savedRow: any = sqlite
      .prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1'")
      .get();
    sqlite
      .prepare("UPDATE system_settings SET value = '{corrupt_json' WHERE key = 'wcg_marketplace_config_v1'")
      .run();
    try {
      const corruptRead = await getMarketplaceConfigStrict(db);
      assert.equal(corruptRead.ok, false);
      if (!corruptRead.ok) assert.equal(corruptRead.status, 'CORRUPT_DATA');

      const putCorrupt = await sellerConfigApi.onRequestPut({
        request: makeReq('https://admin-universal-mall.pages.dev/api/admin/seller-config', 'PUT', adminToken, {
          hold_hours: 48,
        }),
        env,
      } as any);
      assert.equal(putCorrupt.status, 503);
      const putCorruptJson: any = await putCorrupt.json();
      assert.equal(putCorruptJson.code, 'CONFIG_CORRUPT_DATA');
    } finally {
      sqlite
        .prepare("UPDATE system_settings SET value = ? WHERE key = 'wcg_marketplace_config_v1'")
        .run(savedRow.value);
    }
  });

  await step('P1-10: SUSPENDED shop blocked 403, soft-deleted slug returns clean 409 (no raw SQLite 500), and atomic db.batch() blocks duplicate bank_account race 409', async () => {
    // 1. SUSPENDED shop calling POST /api/seller -> 403 (status stays SUSPENDED)
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, approval_mode, created_at, updated_at)
         VALUES ('sel_s67_susp', 'usr_s67_m11', '__TEST_VERIFY__ Suspended Shop', 'test-verify-suspended', 'SUSPENDED', 'AUTO', datetime('now'), datetime('now'))`
      )
      .run();
    const suspRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[10], {
        name: '__TEST_VERIFY__ Suspended Reset Try',
        slug: 'test-verify-suspended-new',
        contact_phone: '0911111111',
        bank_name: 'TPBank',
        bank_account: '1000000011',
      }),
      env,
    } as any);
    assert.equal(suspRes.status, 403);
    const suspRow: any = sqlite.prepare("SELECT status FROM sellers WHERE id = 'sel_s67_susp'").get();
    assert.equal(suspRow.status, 'SUSPENDED', 'SUSPENDED shop must NOT self-reset to PENDING');

    // 2. Soft-deleted slug collision -> clean HTTP 409 without raw SQLite error leak
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, deleted_at, created_at, updated_at)
         VALUES ('sel_s67_softdel', 'usr_s67_m12', '__TEST_VERIFY__ SoftDel Shop', 'test-verify-softdel-slug', 'REJECTED', datetime('now'), datetime('now'), datetime('now'))`
      )
      .run();
    const softDelSlugRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[12], {
        name: '__TEST_VERIFY__ Fresh Name Same Slug',
        slug: 'test-verify-softdel-slug',
        contact_phone: '0911111113',
        bank_name: 'TPBank',
        bank_account: '1000000013',
      }),
      env,
    } as any);
    assert.equal(softDelSlugRes.status, 409);
    const softDelSlugText = await softDelSlugRes.text();
    assert.equal(softDelSlugText.includes('UNIQUE constraint'), false, 'Must not leak raw SQLite error text');

    // 3. Atomic db.batch() race simulation: rival shop claims bank_account AFTER pre-check passes, right before db.batch()
    let injectedRival = false;
    const racingDb = {
      prepare: (sql: string) => db.prepare(sql),
      exec: (sql: string) => db.exec(sql),
      batch: async (stmts: any[]) => {
        if (!injectedRival) {
          injectedRival = true;
          sqlite
            .prepare(
              `INSERT INTO sellers (id, owner_member_id, name, slug, bank_name, bank_account, status, created_at, updated_at)
               VALUES ('sel_s67_rival', 'usr_s67_m14', '__TEST_VERIFY__ Rival Bank', 'test-verify-rival-bank', 'TPBank', '9999888877', 'PENDING', datetime('now'), datetime('now'))`
            )
            .run();
        }
        return db.batch(stmts);
      },
    };
    const raceRes = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[12], {
        name: '__TEST_VERIFY__ Race Loser Shop',
        slug: 'test-verify-race-loser',
        contact_phone: '0911111113',
        bank_name: 'TPBank',
        bank_account: '9999888877',
      }),
      env: { ...env, DB: racingDb },
    } as any);
    assert.equal(raceRes.status, 409, 'Atomic db.batch() must reject concurrent duplicate bank_account with 409');
    const bankDupCount: any = sqlite
      .prepare("SELECT COUNT(*) as c FROM sellers WHERE bank_account = '9999888877' AND deleted_at IS NULL")
      .get();
    assert.equal(Number(bankDupCount.c), 1, 'Zero duplicate bank_account rows allowed after batch rollback');
  });

  await step('P2-2: approve.ts preserves AUTO only for TRIAL(AUTO)->ACTIVE; clears auto_approved_* on manual approvals & REJECTED resubmits', async () => {
    // 1. Promote shop2Id (TRIAL + AUTO) -> ACTIVE MUST preserve approval_mode='AUTO' & auto_approved_*
    const shop2Before: any = sqlite
      .prepare('SELECT status, approval_mode, auto_approved_at, auto_approved_risk_score FROM sellers WHERE id = ?')
      .get(shop2Id);
    assert.equal(shop2Before.status, 'TRIAL');
    assert.equal(shop2Before.approval_mode, 'AUTO');

    const promoteAutoRes = await adminSellerApproveApi.onRequestPost({
      request: makeReq(`https://admin-universal-mall.pages.dev/api/admin/sellers/${shop2Id}/approve`, 'POST', adminToken, {
        status: 'ACTIVE',
      }),
      env,
      params: { id: shop2Id },
    } as any);
    assert.equal(promoteAutoRes.status, 200);
    const shop2After: any = sqlite
      .prepare('SELECT status, approval_mode, auto_approved_at, auto_approved_risk_score FROM sellers WHERE id = ?')
      .get(shop2Id);
    assert.equal(shop2After.status, 'ACTIVE');
    assert.equal(shop2After.approval_mode, 'AUTO');
    assert.equal(shop2After.auto_approved_at, shop2Before.auto_approved_at);
    assert.equal(shop2After.auto_approved_risk_score, 0);

    // 2. Suspend shop3Id (was ACTIVE + AUTO), then Admin manually approves back to ACTIVE -> MANUAL + NULL auto_approved_*
    sqlite.prepare("UPDATE sellers SET status = 'SUSPENDED' WHERE id = ?").run(shop3Id);
    const reApproveSuspRes = await adminSellerApproveApi.onRequestPost({
      request: makeReq(`https://admin-universal-mall.pages.dev/api/admin/sellers/${shop3Id}/approve`, 'POST', adminToken, {
        status: 'ACTIVE',
      }),
      env,
      params: { id: shop3Id },
    } as any);
    assert.equal(reApproveSuspRes.status, 200);
    const shop3After: any = sqlite
      .prepare('SELECT status, approval_mode, auto_approved_at, auto_approved_risk_score FROM sellers WHERE id = ?')
      .get(shop3Id);
    assert.equal(shop3After.status, 'ACTIVE');
    assert.equal(shop3After.approval_mode, 'MANUAL');
    assert.equal(shop3After.auto_approved_at, null);
    assert.equal(shop3After.auto_approved_risk_score, null);

    // 3. REJECTED shop carrying stale approval_mode='AUTO' resubmits -> clears approval_mode & auto_approved_* to NULL
    sqlite
      .prepare(
        `UPDATE sellers
         SET status = 'REJECTED', approval_mode = 'AUTO', auto_approved_at = '2026-12-11T00:00:00.000Z', auto_approved_risk_score = 0
         WHERE id = 'sel_s67_rejected'`
      )
      .run();
    const resubmitCleared = await sellerRegisterApi.onRequestPost({
      request: makeReq('https://universal-mall-shop.pages.dev/api/seller', 'POST', memberTokens[5], {
        name: '__TEST_VERIFY__ Shop Six Resubmitted V2',
        slug: 'test-verify-shop-six-v2',
        contact_phone: '0911111106',
        bank_name: 'TPBank',
        bank_account: '1000000006',
        bank_account_name: 'NGUYEN TEST SIX',
      }),
      env,
    } as any);
    assert.equal(resubmitCleared.status, 201);
    const shop6Row: any = sqlite
      .prepare("SELECT status, approval_mode, auto_approved_at, auto_approved_risk_score FROM sellers WHERE id = 'sel_s67_rejected'")
      .get();
    assert.equal(shop6Row.status, 'PENDING');
    assert.equal(shop6Row.approval_mode, null);
    assert.equal(shop6Row.auto_approved_at, null);
    assert.equal(shop6Row.auto_approved_risk_score, null);
  });

  console.log(`\nALL SUITE #67 CHECKS PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Suite #67 failed:', err);
  process.exit(1);
});
