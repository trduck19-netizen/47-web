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
  hashNormalizedIdentifier,
  normalizeScamIdentifier,
} from '../../functions/services/scam_risk_service';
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

  console.log(`\nALL SUITE #67 CHECKS PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Suite #67 failed:', err);
  process.exit(1);
});
