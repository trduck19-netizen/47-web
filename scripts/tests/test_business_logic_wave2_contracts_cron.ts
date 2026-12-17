/**
 * Suite #73 — Wave 2 P0/P1 Contracts, Cron, Schema Drift, Scam Risk & Affiliate Hardening (BL-13 .. BL-20)
 * Verified against real SQLite D1 Production Schema (`schema/d1_prod_schema.sql` + Migration 0088).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashOtp } from '../../functions/services/auth_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import {
  confirmReceivedAndRelease,
  autoReleaseDueEscrow,
} from '../../functions/services/escrow_service';
import {
  createQrOrderD1,
  completeQrOrderD1,
  checkAndExpireSellerOrdersD1,
} from '../../functions/services/d1_service';
import { validatePlatformVoucher } from '../../functions/services/voucher_helper';
import {
  assessShopRisk,
  submitSellerRiskAppeal,
  syncSellerPaymentIdentifiersAndAssess,
} from '../../functions/services/scam_risk_service';
import { applyPairCappedPositiveTrust } from '../../functions/services/trust_service';
import { restoreSoftDeletedRecord } from '../../functions/services/soft_delete_service';
import { syncAffiliatePriceAndStock } from '../../functions/services/seller_affiliate_service';
import worker from '../../functions/_worker';
import * as vouchersRedeemApi from '../../functions/api/vouchers/redeem';
import * as syncApi from '../../functions/api/sync';
import * as banMemberApi from '../../functions/api/admin/members/[id]/ban';
import * as unbanMemberApi from '../../functions/api/admin/members/[id]/unban';
import * as billingSweepApi from '../../functions/api/cron/billing-sweep';
import * as verifyEmailApi from '../../functions/api/auth/verify-email';
import * as adminHistoryApi from '../../functions/api/admin/history';
import * as sellerProfileApi from '../../functions/api/seller/index';
import * as sellerSepayApi from '../../functions/api/seller/sepay/index';
import * as sellerOrdersMultiApi from '../../functions/api/seller-orders/multi';
import * as sellerMultiPayCoreApi from '../../functions/api/seller-orders/multi/[id]/pay-core';
import * as sellerSingleOrderApi from '../../functions/api/seller-orders/index';
import * as affiliateListingsApi from '../../functions/api/seller/affiliate/listings/index';
import * as affiliateListingIdApi from '../../functions/api/seller/affiliate/listings/[id]';
import * as affiliateRequestsApi from '../../functions/api/seller/affiliate/requests';
import * as affiliateRejectApi from '../../functions/api/seller/affiliate/requests/[id]/reject';
import * as affiliatePartnersIdApi from '../../functions/api/seller/affiliate/partners/[id]';

const TEST_JWT_SECRET = 'synthetic_wave2_jwt_secret_32_chars_ok';
const TEST_ADMIN_KEY = 'synthetic_wave2_admin_key_32_chars_ok';
const TEST_CODE_KEY = 'synthetic_wave2_code_key_32_chars_ok1';
const TEST_PEPPER = 'synthetic_wave2_pepper_salt_32chars';
const TEST_CRON_SECRET = 'synthetic_wave2_cron_secret_32chars';

let passed = 0;

function applyMigration0088Idempotent(sqlite: any): void {
  const memberCols = new Set(
    (sqlite.prepare('PRAGMA table_info(members)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!memberCols.has('session_revoked_at')) {
    sqlite.exec('ALTER TABLE members ADD COLUMN session_revoked_at INTEGER DEFAULT NULL;');
  }
  const spCols = new Set(
    (sqlite.prepare('PRAGMA table_info(sponsored_campaigns)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!spCols.has('current_term_paid_core')) {
    sqlite.exec('ALTER TABLE sponsored_campaigns ADD COLUMN current_term_paid_core INTEGER DEFAULT NULL;');
  }
  const smtCols = new Set(
    (sqlite.prepare('PRAGMA table_info(seller_momo_transactions)').all() as Array<{ name: string }>).map((r) => r.name)
  );
  if (!smtCols.has('refund_request_id')) {
    sqlite.exec('ALTER TABLE seller_momo_transactions ADD COLUMN refund_request_id TEXT DEFAULT NULL;');
  }
  sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_members_username_lower_unique
      ON members(LOWER(TRIM(username)))
      WHERE username IS NOT NULL AND TRIM(username) != '';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_giveaway_codes_unique_content
      ON giveaway_codes(giveaway_id, code_content);
    CREATE INDEX IF NOT EXISTS idx_mission_sub_user_mission_created
      ON mission_submissions(mission_id, user_id, created_at DESC);
    INSERT OR IGNORE INTO schema_migrations (id) VALUES ('0088_business_logic_hardening_v1');
  `);
}

async function test(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

async function seedBase(sqlite: any) {
  const nowIso = new Date().toISOString();
  sqlite.exec(`
    INSERT INTO members (
      id, username, full_name, display_name, email, password_hash, phone,
      role, status, balance, total_spent, session_token, created_at, updated_at
    ) VALUES
      ('mem_buyer2', 'w2_buyer', 'Buyer Two', 'Buyer Two', 'b2@w2.local', 'h', '0901000002', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_w2_b2', '${nowIso}', '${nowIso}'),
      ('mem_sel_sup', 'w2_sup', 'Supplier Owner', 'Supplier Owner', 'sup@w2.local', 'h', '0902000002', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_w2_sup', '${nowIso}', '${nowIso}'),
      ('mem_sel_res', 'w2_res', 'Reseller Owner', 'Reseller Owner', 'res@w2.local', 'h', '0903000002', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_w2_res', '${nowIso}', '${nowIso}'),
      ('mem_admin2', 'w2_admin', 'Admin Two', 'Admin Two', 'adm@w2.local', 'h', '0904000002', 'SUPER_ADMIN', 'ACTIVE', 0, 0, 'sess_w2_adm', '${nowIso}', '${nowIso}');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, contact_phone, status, fraud_banned, reputation_score,
      bank_name, bank_account, bank_account_name,
      pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
    ) VALUES
      ('sel_w2_sup', 'mem_sel_sup', 'Supplier W2', 'supplier-w2', '0908000001', 'ACTIVE', 0, 100, 'MBBank', '8881110001', 'SUPPLIER W2', 0, 0, 0, '${nowIso}', '${nowIso}'),
      ('sel_w2_res', 'mem_sel_res', 'Reseller W2', 'reseller-w2', '0908000002', 'ACTIVE', 0, 100, 'MBBank', '8881110002', 'RESELLER W2', 0, 0, 0, '${nowIso}', '${nowIso}');

    INSERT OR IGNORE INTO system_settings (key, value, updated_at)
    VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', '${nowIso}');
  `);
}

async function main() {
  console.log('=== Suite #73: Wave 2 P0/P1 Contracts, Cron, Schema Drift & Affiliate (BL-13 .. BL-20) ===');

  // BL-13: Checkout contracts + paid-only /api/vouchers/redeem
  await test('BL-13: ProductCheckoutModal/dataService voucher contracts & /api/vouchers/redeem paid-only + parent canonicalization', async () => {
    const checkoutSrc = fs.readFileSync(path.resolve('src/components/ProductCheckoutModal.tsx'), 'utf8');
    const dataSvcSrc = fs.readFileSync(path.resolve('src/services/dataService.ts'), 'utf8');
    assert.ok(dataSvcSrc.includes('expectedTotalPrice?: number'), 'dataService.createOrder accepts expectedTotalPrice');
    assert.ok(checkoutSrc.includes('expectedTotalPrice: expectedProductPrice'), 'Checkout passes expectedTotalPrice');
    assert.ok(!checkoutSrc.includes('voucherService.recordUsage('), 'Checkout delegates usage claim cleanly to server');
    assert.ok(checkoutSrc.includes("payment_preference: 'QR'"), 'Checkout QR multi passes payment_preference QR');

    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const buyerJwt = await createSignedToken('mem_buyer2', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY };
      const nowIso = new Date().toISOString();

      sqlite.exec(`
        INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, usage_limit, usage_count, is_active, scope_type, per_user_limit)
        VALUES ('v_bl13', 'BL13SAVE', 'platform', 'FIXED', 5000, 10, 0, 1, 'digital_only', 2);

        INSERT INTO orders (
          id, order_code, member_id, user_id, product_id, product_title, product_type,
          quantity, unit_price, subtotal_amount, total_amount, customer_name, customer_phone,
          status, payment_status, created_at, updated_at
        ) VALUES
          ('ord_unpaid_13', 'ORD-U13', 'mem_buyer2', 'mem_buyer2', 'sp_1', 'Test Pack', 'digital', 1, 50000, 50000, 50000, 'Buyer Two', '0901', 'PENDING', 'PENDING_PAYMENT', '${nowIso}', '${nowIso}');

        INSERT INTO seller_parent_orders (
          id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at
        ) VALUES
          ('po_bl13', 'CGM-BL13', 'mem_buyer2', 'b2@w2.local', 45000, 'CORE', 'CORE', 'PAID', '2099-01-01T00:00:00Z', '${nowIso}', '${nowIso}');

        INSERT INTO seller_orders (
          id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          price_core, payment_method, payment_channel, product_type, status, created_at, updated_at
        ) VALUES
          ('so_child_13', 'SO-BL13', 'po_bl13', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_1', 'Paid Item', 45000, 'CORE', 'CORE', 'digital', 'PAID', '${nowIso}', '${nowIso}');
      `);

      const unpaidRes = await vouchersRedeemApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/vouchers/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ code: 'BL13SAVE', order_id: 'ord_unpaid_13', discount_amount: 5000 }),
        }),
        env,
      } as any);
      assert.equal(unpaidRes.status, 400);
      const unpaidJson: any = await unpaidRes.json();
      assert.equal(unpaidJson.code, 'ORDER_NOT_PAID');

      const paidChildRes = await vouchersRedeemApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/vouchers/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ code: 'BL13SAVE', order_id: 'so_child_13', discount_amount: 5000 }),
        }),
        env,
      } as any);
      assert.equal(paidChildRes.status, 200);
      const paidChildJson: any = await paidChildRes.json();
      assert.equal(paidChildJson.data?.order_id, 'po_bl13', 'Child order_id must canonicalize to parent_order_id');
      const redRow = sqlite.prepare('SELECT order_id FROM voucher_redemptions WHERE code = ?').get('BL13SAVE') as any;
      assert.equal(redRow?.order_id, 'po_bl13');
    } finally {
      sqlite.close();
    }
  });

  // BL-14: voucherService clean helper, sync.ts pine_ alias, MembersModule + ban/unban D1
  await test('BL-14: sync.ts pine_->wcg_ alias canonicalization, ban/unban D1 persistence & voucherService static contract', async () => {
    const voucherSvcSrc = fs.readFileSync(path.resolve('src/services/voucherService.ts'), 'utf8');
    const membersModSrc = fs.readFileSync(path.resolve('src/admin/modules/MembersModule.tsx'), 'utf8');
    const dataSvcSrc = fs.readFileSync(path.resolve('src/services/dataService.ts'), 'utf8');
    assert.ok(!voucherSvcSrc.includes('buildVoucherAuthHeaders'), 'No ReferenceError call to buildVoucherAuthHeaders');
    assert.ok(voucherSvcSrc.includes('getVoucherAuthHeaders('));
    assert.ok(dataSvcSrc.includes("pushToCloudflareKV('wcg_admin_submissions_v4'"));
    assert.ok(membersModSrc.includes('banMemberD1') && membersModSrc.includes('unbanMemberD1'));

    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY };

      const syncRes = await syncApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ key: 'pine_admin_submissions_v4', data: [{ id: 'sub_1', status: 'PENDING' }] }),
        }),
        env,
      } as any);
      assert.equal(syncRes.status, 200);
      const wcgRow = sqlite.prepare('SELECT value FROM system_settings WHERE key = ?').get('wcg_admin_submissions_v4') as any;
      const pineRow = sqlite.prepare('SELECT value FROM system_settings WHERE key = ?').get('pine_admin_submissions_v4') as any;
      assert.ok(wcgRow?.value && wcgRow.value.includes('sub_1'), 'Canonical wcg_ key stored');
      assert.equal(pineRow, undefined, 'Legacy pine_ key must not duplicate');

      const banRes = await banMemberApi.onRequestPost({
        params: { id: 'mem_buyer2' },
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/mem_buyer2/ban', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Wave 2 test ban' }),
        }),
        env,
      } as any);
      assert.equal(banRes.status, 200);
      assert.equal((sqlite.prepare('SELECT status FROM members WHERE id = ?').get('mem_buyer2') as any).status, 'BANNED');

      const unbanRes = await unbanMemberApi.onRequestPost({
        params: { id: 'mem_buyer2' },
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/mem_buyer2/unban', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({}),
        }),
        env,
      } as any);
      assert.equal(unbanRes.status, 200);
      assert.equal((sqlite.prepare('SELECT status FROM members WHERE id = ?').get('mem_buyer2') as any).status, 'ACTIVE');
    } finally {
      sqlite.close();
    }
  });

  // BL-15: Auto-release POST+secret, SHIPPING/report_reason guards, 7-phase cron, DIRECT_SEPAY + pending_manual_code expiry safety
  await test('BL-15: Escrow SHIPPING release, report_reason block, auto-release GET 405, 7-phase cron & DIRECT_SEPAY/MANUAL_SERVICE expiry guards', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const env: any = {
        DB: db,
        JWT_SECRET: TEST_JWT_SECRET,
        ADMIN_API_KEY: TEST_ADMIN_KEY,
        CRON_SECRET: TEST_CRON_SECRET,
        MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
      };
      const ctx: any = { waitUntil() {}, passThroughOnException() {} };
      const pastHoldIso = new Date(Date.now() - 2 * 3600_000).toISOString();
      const expiredIso = new Date(Date.now() - 30 * 60_000).toISOString();

      const getAutoRelRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/orders/auto-release-escrow', { method: 'GET' }),
        env,
        ctx
      );
      assert.equal(getAutoRelRes.status, 405, 'GET /api/orders/auto-release-escrow must reject 405');

      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 120000, available_balance_core = 0 WHERE id = 'sel_w2_sup';

        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, stock_quantity, status)
        VALUES ('sp_srv_15', 'sel_w2_sup', 'g1', 'Manual Boost', 'https://cdn.example.com/a.webp', 50000, 'digital', 'MANUAL_SERVICE', 3, 'APPROVED');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          price_core, payment_method, payment_channel, product_type, status, hold_until, released_at, report_reason, created_at, updated_at
        ) VALUES
          ('so_ship_due', 'SO-SH15', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_srv_15', 'Physical Due', 60000, 'CORE', 'CORE', 'physical', 'SHIPPING', '${pastHoldIso}', NULL, NULL, '${pastHoldIso}', '${pastHoldIso}'),
          ('so_ship_rep', 'SO-RP15', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_srv_15', 'Physical Reported', 60000, 'CORE', 'CORE', 'physical', 'SHIPPING', '${pastHoldIso}', NULL, 'Missing items', '${pastHoldIso}', '${pastHoldIso}');

        INSERT INTO seller_parent_orders (
          id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at
        ) VALUES
          ('po_mix_15', 'CGM-MIX15', 'mem_buyer2', 'b2@w2.local', 150000, 'QR_SEPAY', 'DIRECT_SEPAY', 'PARTIALLY_PAID', '${expiredIso}', '${expiredIso}', '${expiredIso}');

        INSERT INTO seller_orders (
          id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name,
          price_core, payment_method, payment_channel, product_type, status, pending_manual_code, expires_at, created_at, updated_at
        ) VALUES
          ('so_paid_sepay', 'SO-SP15', 'po_mix_15', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_srv_15', 'Paid Manual Pending', 50000, 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', 'PAID', 1, '${expiredIso}', '${expiredIso}', '${expiredIso}'),
          ('so_exp_srv', 'SO-EX15', 'po_mix_15', 'mem_buyer2', 'b2@w2.local', 'sel_w2_res', 'sp_srv_15', 'Expired Manual Service', 50000, 'CORE', 'CORE', 'digital', 'PENDING_PAYMENT', 0, '${expiredIso}', '${expiredIso}', '${expiredIso}');
      `);

      // Confirm reported order is blocked by confirmReceivedAndRelease
      const repConfirm = await confirmReceivedAndRelease(db as any, 'so_ship_rep', 'mem_buyer2', 'buyer');
      assert.equal(repConfirm.success, false);

      // Cron sweep runs all 7 phases!
      const sweepRes = await billingSweepApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
          method: 'POST',
          headers: { 'X-Cron-Secret': TEST_CRON_SECRET },
        }),
        env,
      } as any);
      assert.equal(sweepRes.status, 200);
      const sweepJson: any = await sweepRes.json();
      assert.equal(sweepJson.ok, true);
      assert.ok(sweepJson.escrow_auto_release && typeof sweepJson.escrow_auto_release.success_count === 'number');
      assert.ok(sweepJson.unpaid_order_expiry && typeof sweepJson.unpaid_order_expiry.expired_seller_orders === 'number');
      assert.equal(sweepJson.escrow_auto_release.success_count, 1, 'Only non-reported SHIPPING order released');

      const shipDueAfter = sqlite.prepare('SELECT status, released_at FROM seller_orders WHERE id = ?').get('so_ship_due') as any;
      const shipRepAfter = sqlite.prepare('SELECT status, released_at FROM seller_orders WHERE id = ?').get('so_ship_rep') as any;
      assert.equal(shipDueAfter.status, 'COMPLETED');
      assert.ok(shipDueAfter.released_at);
      assert.equal(shipRepAfter.status, 'SHIPPING');
      assert.equal(shipRepAfter.released_at, null);

      const paidSepayAfter = sqlite.prepare('SELECT status, pending_manual_code FROM seller_orders WHERE id = ?').get('so_paid_sepay') as any;
      const expSrvAfter = sqlite.prepare('SELECT status FROM seller_orders WHERE id = ?').get('so_exp_srv') as any;
      const mixParentAfter = sqlite.prepare('SELECT status FROM seller_parent_orders WHERE id = ?').get('po_mix_15') as any;
      const stockAfter = sqlite.prepare('SELECT stock_quantity FROM seller_products WHERE id = ?').get('sp_srv_15') as any;
      assert.equal(paidSepayAfter.status, 'PAID', 'Paid pending_manual_code sibling must NOT expire');
      assert.equal(expSrvAfter.status, 'EXPIRED');
      assert.equal(mixParentAfter.status, 'PARTIALLY_PAID', 'Parent with paid sibling stays PARTIALLY_PAID');
      assert.equal(Number(stockAfter.stock_quantity), 4, 'MANUAL_SERVICE stock restored on expiry');
    } finally {
      sqlite.close();
    }
  });

  // BL-16: _worker DELETE /api/admin/seller-products/:id, OPTIONS headers/PATCH, profile password rules
  await test('BL-16: _worker OPTIONS headers/PATCH + DELETE /api/admin/seller-products/:id + passwordChanged/8-char UI contract', async () => {
    const authSvcSrc = fs.readFileSync(path.resolve('src/services/authService.ts'), 'utf8');
    const profileSrc = fs.readFileSync(path.resolve('src/components/UserProfileModal.tsx'), 'utf8');
    assert.ok(authSvcSrc.includes('passwordChanged'));
    assert.ok(profileSrc.includes('newPassword.length < 8'));

    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY };
      const ctx: any = { waitUntil() {}, passThroughOnException() {} };

      const optRes = await worker.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/seller-orders', { method: 'OPTIONS' }),
        env,
        ctx
      );
      assert.equal(optRes.status, 204);
      const allowMethods = optRes.headers.get('Access-Control-Allow-Methods') || '';
      const allowHeaders = optRes.headers.get('Access-Control-Allow-Headers') || '';
      assert.ok(allowMethods.includes('PATCH'), 'OPTIONS exposes PATCH');
      assert.ok(allowHeaders.includes('X-Idempotency-Key') && allowHeaders.includes('X-Cart-Expected-Version'));

      sqlite.exec(`
        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, status)
        VALUES ('sp_del_16', 'sel_w2_sup', 'g1', 'Delete Target', 'https://cdn.example.com/a.webp', 10000, 'digital', 'APPROVED');
      `);

      const delRes = await worker.fetch(
        new Request('https://admin-universal-mall.pages.dev/api/admin/seller-products/sp_del_16', {
          method: 'DELETE',
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env,
        ctx
      );
      assert.equal(delRes.status, 200);
      const spRow = sqlite.prepare('SELECT id FROM seller_products WHERE id = ?').get('sp_del_16') as any;
      assert.equal(spRow, undefined, 'DELETE /api/admin/seller-products/:id deleted record in D1 via _worker router');
    } finally {
      sqlite.close();
    }
  });

  // BL-17: Real D1 column alignment across verify-email, scam disputes, trust, soft_delete, admin/history, pay-core warranty
  await test('BL-17: D1 schema alignment (verify-email, seller_disputes, trust isSelfDealingPair, soft_delete restore, admin/history, warranty_hours)', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const buyerJwt = await createSignedToken('mem_buyer2', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY, MARKETPLACE_CODE_KEY: TEST_CODE_KEY, PEPPER_SALT: TEST_PEPPER };

      // 1. verify-email without nonexistent email_verified_at
      const otpHash = await hashOtp('654321', 'email_verify_salt_17');
      const expFuture = new Date(Date.now() + 600_000).toISOString();
      sqlite.prepare('UPDATE members SET salt = ?, email_verify_code_hash = ?, email_verify_expires_at = ?, email_verified = 0 WHERE id = ?')
        .run('salt_17', otpHash, expFuture, 'mem_buyer2');
      const verRes = await verifyEmailApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ code: '654321' }),
        }),
        env,
      } as any);
      assert.equal(verRes.status, 200);
      assert.equal((sqlite.prepare('SELECT email_verified FROM members WHERE id = ?').get('mem_buyer2') as any).email_verified, 1);

      // 2. scam_risk_service counts seller_disputes by status
      sqlite.exec(`
        INSERT INTO seller_disputes (id, order_id, seller_id, buyer_member_id, reason, status)
        VALUES
          ('disp_17_1', 'ord_d1', 'sel_w2_sup', 'mem_buyer2', 'Defect', 'OPEN'),
          ('disp_17_2', 'ord_d2', 'sel_w2_sup', 'mem_buyer2', 'Defect', 'RESOLVED_REFUND');
      `);
      const riskRes = await assessShopRisk({ db: db as any, sellerId: 'sel_w2_sup', computedBy: 'ADMIN_MANUAL' });
      assert.ok(riskRes.internal_score >= 15, `seller_disputes status count updates internal_score cleanly (${riskRes.internal_score})`);

      // 3. trust_service isSelfDealingPair detects self-dealing without seller_subaccounts.status error
      const selfTrust = await applyPairCappedPositiveTrust(db as any, {
        entityType: 'SELLER',
        entityId: 'sel_w2_sup',
        counterpartyId: 'mem_sel_sup',
        delta: 1,
        reasonCode: 'ORDER_COMPLETED',
        reasonText: 'Test',
        amountCore: 50000,
        idempotencyKey: 'idem_trust_17',
      });
      assert.equal(selfTrust.applied, false);
      assert.equal(selfTrust.skippedReason, 'SELF_DEALING_BLOCKED');

      // 4. soft_delete_service restore (game & utility) + admin/history GET
      const gamePayload = JSON.stringify({ id: 'game_17', name: 'Game 17', slug: 'game-17', isActive: true, activeCodes: 2, totalCodes: 5 });
      const utilPayload = JSON.stringify({ id: 'util_17', title: 'Util 17', slug: 'game-17', originalPrice: 20000, currentPrice: 15000, stockQuantity: 4 });
      sqlite.exec(`
        INSERT INTO deleted_records_history (id, record_type, record_id, record_slug, title, deleted_at, deleted_by, original_data)
        VALUES
          ('del_g17', 'game', 'game_17', 'game-17', 'Game 17', datetime('now'), 'admin', '${gamePayload}'),
          ('del_u17', 'utility', 'util_17', 'game-17', 'Util 17', datetime('now'), 'admin', '${utilPayload}');
      `);
      const restG = await restoreSoftDeletedRecord(db as any, { id: 'del_g17', actor: 'admin' });
      const restU = await restoreSoftDeletedRecord(db as any, { id: 'del_u17', actor: 'admin' });
      assert.equal(restG.success, true);
      assert.equal(restU.success, true);
      assert.ok(sqlite.prepare('SELECT id, active_codes_count FROM games WHERE id = ?').get('game_17'));
      assert.ok(sqlite.prepare('SELECT id, game_slug FROM utilities WHERE id = ?').get('util_17'));

      const histRes = await adminHistoryApi.onRequestGet({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/history', {
          headers: { Authorization: `Bearer ${TEST_ADMIN_KEY}` },
        }),
        env,
      } as any);
      assert.equal(histRes.status, 200);

      // 5. pay-core uses seller_product_digital_configs.warranty_hours = 72
      const encCode = await encryptCode('W2-WARRANTY-72H', TEST_CODE_KEY);
      const nowIso = new Date().toISOString();
      sqlite.exec(`
        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, warranty_hours, status)
        VALUES ('sp_w72', 'sel_w2_sup', 'g1', 'Warranty 72h', 'https://cdn.example.com/a.webp', 10000, 'digital', 'AUTO_VAULT', 24, 'APPROVED');
        INSERT INTO seller_product_digital_configs (product_id, seller_id, delivery_mode, warranty_hours)
        VALUES ('sp_w72', 'sel_w2_sup', 'INVENTORY', 72);
        INSERT INTO seller_codes (id, seller_id, product_id, order_id, code_encrypted, status, created_at, updated_at)
        VALUES ('sc_w72', 'sel_w2_sup', 'sp_w72', 'so_w72', '${encCode}', 'RESERVED', '${nowIso}', '${nowIso}');
        INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at)
        VALUES ('po_w72', 'CGM-W72', 'mem_buyer2', 'b2@w2.local', 10000, 'CORE', 'CORE', 'PENDING_PAYMENT', '2099-01-01T00:00:00Z', '${nowIso}', '${nowIso}');
        INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name, code_id, price_core, payment_method, payment_channel, product_type, status, created_at, updated_at)
        VALUES ('so_w72', 'SO-W72', 'po_w72', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_w72', 'Warranty 72h', 'sc_w72', 10000, 'CORE', 'CORE', 'digital', 'PENDING_PAYMENT', '${nowIso}', '${nowIso}');
      `);
      const pay72 = await sellerMultiPayCoreApi.onRequestPost({
        params: { id: 'po_w72' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/po_w72/pay-core', {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env,
      } as any);
      assert.equal(pay72.status, 200);
      const so72 = sqlite.prepare('SELECT hold_until FROM seller_orders WHERE id = ?').get('so_w72') as any;
      const diffHours = (new Date(so72.hold_until).getTime() - Date.now()) / 3600_000;
      assert.ok(diffHours > 70 && diffHours < 74, `Expected ~72h hold_until from spdc, got ${diffHours.toFixed(2)}h`);
    } finally {
      sqlite.close();
    }
  });

  // BL-18: Scam link source isolation, identifier lock, anti-self-clear & fraud_banned appeal guards
  await test('BL-18: SEPAY vs PROFILE link isolation, RISK_REVIEW_LOCKED_IDENTIFIERS, SELLER_SELF_REFRESH block & appeal guards', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const resJwt = await createSignedToken('mem_sel_res', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY, PEPPER_SALT: TEST_PEPPER };
      const nowIso = new Date().toISOString();

      await syncSellerPaymentIdentifiersAndAssess({
        db: db as any,
        env: { DB: db as any, PEPPER_SALT: TEST_PEPPER },
        sellerId: 'sel_w2_res',
        bankName: 'MBBank',
        bankAccount: '111222333',
        contactPhone: '0908000002',
        linkSource: 'SELLER_REGISTER',
      });
      await syncSellerPaymentIdentifiersAndAssess({
        db: db as any,
        env: { DB: db as any, PEPPER_SALT: TEST_PEPPER },
        sellerId: 'sel_w2_res',
        bankName: 'Vietcombank',
        bankAccount: '444555666',
        linkSource: 'SELLER_SEPAY',
      });
      const activeBankLinks = sqlite
        .prepare("SELECT link_source FROM shop_identifier_links WHERE seller_id = 'sel_w2_res' AND id_type = 'BANK_ACCOUNT' AND is_active = 1")
        .all() as any[];
      assert.equal(activeBankLinks.length, 2, 'SELLER_REGISTER and SELLER_SEPAY bank links remain simultaneously active');

      // Elevate seller to BLOCKED + open queue and test locks
      sqlite.exec(`
        INSERT OR REPLACE INTO shop_risk_assessments (seller_id, risk_score, risk_tier, official_flag, internal_ban_flag, computed_by, assessed_at, updated_at)
        VALUES ('sel_w2_res', 100, 'BLOCKED', 1, 0, 'ADMIN_MANUAL', '${nowIso}', '${nowIso}');
        INSERT INTO risk_review_queue (id, seller_id, risk_tier, risk_score, status, trigger_source, created_at, updated_at)
        VALUES ('rq_bl18', 'sel_w2_res', 'BLOCKED', 100, 'PENDING', 'NCSC', '${nowIso}', '${nowIso}');
      `);

      const selfClearRes = await assessShopRisk({ db: db as any, sellerId: 'sel_w2_res', computedBy: 'SELLER_SELF_REFRESH' });
      assert.equal(selfClearRes.risk_tier, 'BLOCKED', 'SELLER_SELF_REFRESH cannot downgrade BLOCKED');
      const rqStillOpen = sqlite.prepare('SELECT status FROM risk_review_queue WHERE id = ?').get('rq_bl18') as any;
      assert.equal(rqStillOpen.status, 'PENDING', 'SELLER_SELF_REFRESH cannot mark PENDING queue CLEARED');

      const lockProfile = await sellerProfileApi.onRequestPut({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ bank_name: 'Techcombank', bank_account: '999888777' }),
        }),
        env,
      } as any);
      assert.equal(lockProfile.status, 403);
      assert.equal(((await lockProfile.json()) as any).code, 'RISK_REVIEW_LOCKED_IDENTIFIERS');

      const lockSepay = await sellerSepayApi.onRequestPut({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ bank_name: 'Techcombank', account_number: '999888777', is_enabled: true }),
        }),
        env,
      } as any);
      assert.equal(lockSepay.status, 403);
      assert.equal(((await lockSepay.json()) as any).code, 'RISK_REVIEW_LOCKED_IDENTIFIERS');

      // Test finalized REJECTED queue row immutability on appeal & fraud_banned 403
      sqlite.prepare("UPDATE risk_review_queue SET status = 'REJECTED' WHERE id = 'rq_bl18'").run();
      await submitSellerRiskAppeal({ db: db as any, sellerId: 'sel_w2_res', reason: 'First honest appeal' });
      const rqRej = sqlite.prepare('SELECT status FROM risk_review_queue WHERE id = ?').get('rq_bl18') as any;
      assert.equal(rqRej.status, 'REJECTED', 'Finalized REJECTED queue row stays immutable');

      sqlite.prepare("UPDATE sellers SET fraud_banned = 1 WHERE id = 'sel_w2_res'").run();
      let gotAppealBan = false;
      try {
        await submitSellerRiskAppeal({ db: db as any, sellerId: 'sel_w2_res', reason: 'Second appeal while fraud banned' });
      } catch (err: any) {
        gotAppealBan = err?.httpStatus === 403 && err?.code === 'APPEAL_FORBIDDEN_FRAUD_BANNED';
      }
      assert.equal(gotAppealBan, true);
    } finally {
      sqlite.close();
    }
  });

  // BL-19: Category scope fail-closed, mixed cart voucher split, PARTIALLY_PAID + DIRECT_SEPAY sibling safety, paused/risk gates, QR concurrency
  await test('BL-19: Platform voucher scope fail-closed, mixed cart filtering, PARTIALLY_PAID Pay-Core safety & concurrent QR race barriers', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const buyerJwt = await createSignedToken('mem_buyer2', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY, MARKETPLACE_CODE_KEY: TEST_CODE_KEY, PEPPER_SALT: TEST_PEPPER };
      const nowIso = new Date().toISOString();
      const encA = await encryptCode('CODE-DIG-A1', TEST_CODE_KEY);
      const encB = await encryptCode('CODE-DIG-B1', TEST_CODE_KEY);

      sqlite.exec(`
        INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, usage_limit, usage_count, is_active, scope_type, target_category, per_user_limit)
        VALUES
          ('v_cat19', 'CATGAME1', 'platform', 'FIXED', 2000, 10, 0, 1, 'category', 'lien-quan', 5),
          ('v_dig19', 'DIGONLY19', 'platform', 'FIXED', 5000, 10, 0, 1, 'digital_only', NULL, 5);

        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, stock_quantity, is_paused, status)
        VALUES
          ('sp_dig_19', 'sel_w2_sup', 'lien-quan', 'Digital Pack', 'https://cdn.example.com/a.webp', 30000, 'digital', 'AUTO_VAULT', 1, 0, 'APPROVED'),
          ('sp_phy_19', 'sel_w2_sup', 'gear', 'Mouse Pad', 'https://cdn.example.com/b.webp', 40000, 'physical', 'AUTO_VAULT', 5, 0, 'APPROVED'),
          ('sp_paused_19', 'sel_w2_sup', 'lien-quan', 'Paused Pack', 'https://cdn.example.com/c.webp', 20000, 'digital', 'AUTO_VAULT', 1, 1, 'APPROVED');

        INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at, updated_at)
        VALUES ('sc_dig_19', 'sel_w2_sup', 'sp_dig_19', '${encA}', 'IN_STOCK', '${nowIso}', '${nowIso}');
      `);

      // 1. Category scope fail-closed without productCategory
      const vCatMiss = await validatePlatformVoucher(db as any, { code: 'CATGAME1', memberId: 'mem_buyer2', grossAmountCore: 30000, isPhysical: false, productCategory: '' });
      assert.equal(vCatMiss.valid, false);
      const vCatHit = await validatePlatformVoucher(db as any, { code: 'CATGAME1', memberId: 'mem_buyer2', grossAmountCore: 30000, isPhysical: false, productCategory: 'lien-quan' });
      assert.equal(vCatHit.valid, true);

      // 2. multi.ts pure physical cart rejects digital_only voucher; mixed cart discounts ONLY digital item
      const purePhyRes = await sellerOrdersMultiApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            items: [{ product_id: 'sp_phy_19' }],
            platform_voucher_code: 'DIGONLY19',
            shipping_name: 'Buyer Test',
            shipping_phone: '0901234567',
            shipping_address: '123 Le Loi, Hanoi',
            shipping_carrier: 'GHTK',
          }),
        }),
        env,
      } as any);
      assert.equal(purePhyRes.status, 400);

      const mixedRes = await sellerOrdersMultiApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            items: [{ product_id: 'sp_dig_19' }, { product_id: 'sp_phy_19' }],
            platform_voucher_code: 'DIGONLY19',
            shipping_name: 'Buyer Test',
            shipping_phone: '0901234567',
            shipping_address: '123 Le Loi, Hanoi',
            shipping_carrier: 'GHTK',
          }),
        }),
        env,
      } as any);
      assert.equal(mixedRes.status, 200);
      const mixedJson: any = await mixedRes.json();
      const digChild = mixedJson.child_orders.find((c: any) => c.product_id === 'sp_dig_19');
      const phyChild = mixedJson.child_orders.find((c: any) => c.product_id === 'sp_phy_19');
      assert.equal(digChild.platform_discount_core, 5000);
      assert.equal(phyChild.platform_discount_core, 0, 'Physical sibling must receive 0 discount from digital_only voucher');

      // 3. PARTIALLY_PAID parent protects paid DIRECT_SEPAY sibling on Pay-Core failure, then completes on top-up
      sqlite.exec(`
        UPDATE members SET balance = 5000 WHERE id = 'mem_buyer2';
        INSERT INTO seller_codes (id, seller_id, product_id, order_id, code_encrypted, status, created_at, updated_at)
        VALUES ('sc_core_b19', 'sel_w2_res', 'sp_dig_19', 'so_p_core_b', '${encB}', 'RESERVED', '${nowIso}', '${nowIso}');
        INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at)
        VALUES ('po_part_19', 'CGM-PP19', 'mem_buyer2', 'b2@w2.local', 60000, 'CORE', 'CORE', 'PARTIALLY_PAID', '2099-01-01T00:00:00Z', '${nowIso}', '${nowIso}');
        INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name, delivered_code, price_core, payment_method, payment_channel, product_type, status, created_at, updated_at)
        VALUES
          ('so_p_sepay_a', 'SO-PA19', 'po_part_19', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_dig_19', 'Paid Sepay Sibling', 'DELIVERED-SEPAY', 30000, 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', 'PAID', '${nowIso}', '${nowIso}');
        INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name, code_id, price_core, payment_method, payment_channel, product_type, status, created_at, updated_at)
        VALUES
          ('so_p_core_b', 'SO-PB19', 'po_part_19', 'mem_buyer2', 'b2@w2.local', 'sel_w2_res', 'sp_dig_19', 'Pending Core Sibling', 'sc_core_b19', 30000, 'CORE', 'CORE', 'digital', 'PENDING_PAYMENT', '${nowIso}', '${nowIso}');
      `);
      const lowBalPay = await sellerMultiPayCoreApi.onRequestPost({
        params: { id: 'po_part_19' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/po_part_19/pay-core', {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env,
      } as any);
      assert.equal(lowBalPay.status, 400);
      assert.equal((sqlite.prepare('SELECT status, delivered_code FROM seller_orders WHERE id = ?').get('so_p_sepay_a') as any).delivered_code, 'DELIVERED-SEPAY');

      sqlite.prepare('UPDATE members SET balance = 500000 WHERE id = ?').run('mem_buyer2');
      const okPartPay = await sellerMultiPayCoreApi.onRequestPost({
        params: { id: 'po_part_19' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/po_part_19/pay-core', {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env,
      } as any);
      assert.equal(okPartPay.status, 200);
      assert.equal((sqlite.prepare('SELECT status FROM seller_parent_orders WHERE id = ?').get('po_part_19') as any).status, 'PAID');

      // 4. Paused product & Risk Gate inside pay-core
      sqlite.exec(`
        INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at)
        VALUES ('po_pau_19', 'CGM-PAU19', 'mem_buyer2', 'b2@w2.local', 20000, 'CORE', 'CORE', 'PENDING_PAYMENT', '2099-01-01T00:00:00Z', '${nowIso}', '${nowIso}');
        INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, buyer_email, seller_id, product_id, product_name, price_core, payment_method, payment_channel, product_type, status, created_at, updated_at)
        VALUES ('so_pau_19', 'SO-PAU19', 'po_pau_19', 'mem_buyer2', 'b2@w2.local', 'sel_w2_sup', 'sp_paused_19', 'Paused Pack', 20000, 'CORE', 'CORE', 'digital', 'PENDING_PAYMENT', '${nowIso}', '${nowIso}');
      `);
      const pausedPay = await sellerMultiPayCoreApi.onRequestPost({
        params: { id: 'po_pau_19' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/po_pau_19/pay-core', {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env,
      } as any);
      assert.equal(pausedPay.status, 400);
      assert.equal(((await pausedPay.json()) as any).code, 'PRODUCT_PAUSED_OR_UNAVAILABLE');

      // 5. createQrOrderD1 & completeQrOrderD1 in-batch atomic race barriers (TOCTOU stock/code steal)
      sqlite.exec(`
        INSERT INTO store_products (id, title, game_slug, original_price, current_price, stock_quantity, is_active, seller_id)
        VALUES ('st_qr_19', 'QR Pack 19', 'g1', 15000, 15000, 1, 1, 'sel_w2_sup');
        INSERT INTO inventory_codes (id, product_id, code_content, status)
        VALUES ('ic_qr_19', 'st_qr_19', 'QR-CODE-19', 'AVAILABLE');
      `);
      const qrWin = await createQrOrderD1(db as any, {
        userId: 'mem_buyer2',
        buyerEmail: 'b2@w2.local',
        productId: 'st_qr_19',
        productTitle: 'QR Pack 19',
        productType: 'physical',
        quantity: 1,
        unitPrice: 15000,
        totalAmount: 15000,
        shippingAddress: '123 Hanoi',
      });
      assert.equal(qrWin.success, true);

      // TOCTOU race simulation: pre-SELECT sees stock=1 on another item, then concurrent buyer steals stock before db.batch
      sqlite.exec(`
        INSERT INTO store_products (id, title, game_slug, original_price, current_price, stock_quantity, is_active, seller_id)
        VALUES ('st_qr_race', 'QR Race 19', 'g1', 15000, 15000, 1, 1, 'sel_w2_sup');
      `);
      let stealOnce = true;
      const raceDb = {
        prepare: (db as any).prepare.bind(db),
        exec: (db as any).exec.bind(db),
        async batch(stmts: any[]) {
          if (stealOnce) {
            stealOnce = false;
            sqlite.prepare('UPDATE store_products SET stock_quantity = 0 WHERE id = ?').run('st_qr_race');
          }
          return await (db as any).batch(stmts);
        },
      };
      const qrLost = await createQrOrderD1(raceDb as any, {
        userId: 'mem_buyer2',
        buyerEmail: 'b2@w2.local',
        productId: 'st_qr_race',
        productTitle: 'QR Race 19',
        productType: 'physical',
        quantity: 1,
        unitPrice: 15000,
        totalAmount: 15000,
        shippingAddress: '123 Hanoi',
      });
      assert.equal(qrLost.success, false);
      assert.equal(qrLost.code, 'OUT_OF_STOCK');

      const winQrOrderId = String(qrWin.orderId);
      const cmp1 = await completeQrOrderD1(db as any, {
        orderId: winQrOrderId,
        sepayTxId: 'sepay_19_1',
        amount: 15000,
        gateway: 'MB',
        accountNumber: '123',
        content: winQrOrderId,
      });
      assert.equal(cmp1.success, true);
      const cmp2 = await completeQrOrderD1(db as any, {
        orderId: winQrOrderId,
        sepayTxId: 'sepay_19_2',
        amount: 15000,
        gateway: 'MB',
        accountNumber: '123',
        content: winQrOrderId,
      });
      assert.equal(cmp2.success, false);
      assert.equal(cmp2.reason, 'ALREADY_COMPLETED');
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      sqlite.close();
    }
  });

  // BL-20: Affiliate active/paused/supplier/anti-loss/shipping-split + request/reject/revoke + sync guards
  await test('BL-20: Affiliate listings/edits anti-loss & active supplier gates, reject/revoke hygiene, shipping split & sync guards', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const supJwt = await createSignedToken('mem_sel_sup', TEST_JWT_SECRET);
      const resJwt = await createSignedToken('mem_sel_res', TEST_JWT_SECRET);
      const buyerJwt = await createSignedToken('mem_buyer2', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY };
      const nowIso = new Date().toISOString();

      // Self-link by slug blocked 400
      const selfReq = await affiliateRequestsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ supplier_seller_id: 'reseller-w2' }),
        }),
        env,
      } as any);
      assert.equal(selfReq.status, 400);

      sqlite.exec(`
        INSERT INTO seller_affiliate_partnerships (id, supplier_seller_id, reseller_seller_id, status, api_key_hash, api_key_prefix, one_time_raw_key, created_at, updated_at)
        VALUES
          ('sap_ok_20', 'sel_w2_sup', 'sel_w2_res', 'APPROVED', 'h_ok', 'wcg_shop_', 'raw_secret_20', '${nowIso}', '${nowIso}');

        INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, industry_id, stock_quantity, resell_enabled, resell_discount_pct, resell_commission_pct, status, created_at, updated_at)
        VALUES
          ('sp_orig_20', 'sel_w2_sup', 'gear', 'Orig Mouse', 'https://cdn.example.com/m.webp', 100000, 'physical', 'AUTO_VAULT', 'gear', 5, 1, 0, 5, 'APPROVED', '${nowIso}', '${nowIso}'),
          ('sp_pau_20', 'sel_w2_sup', 'gear', 'Paused Orig', 'https://cdn.example.com/p.webp', 50000, 'digital', 'AUTO_VAULT', 'game', 5, 1, 0, 5, 'APPROVED', '${nowIso}', '${nowIso}');
        UPDATE seller_products SET is_paused = 1 WHERE id = 'sp_pau_20';
      `);

      // Rejecting APPROVED partnership fails 409 INVALID_PARTNERSHIP_STATE
      const badRej = await affiliateRejectApi.onRequestPost({
        params: { id: 'sap_ok_20' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/requests/sap_ok_20/reject', {
          method: 'POST',
          headers: { Authorization: `Bearer ${supJwt}` },
        }),
        env,
      } as any);
      assert.equal(badRej.status, 409);

      // Creating listing from paused origin fails 400
      const pausedListRes = await affiliateListingsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ partnership_id: 'sap_ok_20', supplier_product_id: 'sp_pau_20', markup_type: 'FIXED', markup_value: 5000 }),
        }),
        env,
      } as any);
      assert.equal(pausedListRes.status, 400);

      // Valid listing preserves industry_id & fulfillment_mode
      const okListRes = await affiliateListingsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ partnership_id: 'sap_ok_20', supplier_product_id: 'sp_orig_20', markup_type: 'FIXED', markup_value: 20000 }),
        }),
        env,
      } as any);
      assert.equal(okListRes.status, 201);
      const listJson: any = await okListRes.json();
      const createdResProd = sqlite.prepare('SELECT id, industry_id, fulfillment_mode FROM seller_products WHERE origin_product_id = ?').get('sp_orig_20') as any;
      assert.equal(createdResProd.industry_id, 'gear');
      assert.equal(createdResProd.fulfillment_mode, 'AUTO_VAULT');

      // Below-base LOCKED edit rejected 400
      const lowLockRes = await affiliateListingIdApi.onRequestPut({
        params: { id: listJson.listing_id },
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller/affiliate/listings/${listJson.listing_id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ markup_type: 'FIXED', markup_value: 0, price_mode: 'LOCKED', locked_price: 50000 }),
        }),
        env,
      } as any);
      assert.equal(lowLockRes.status, 400);

      // ADMIN_SUSPENDED listing blocked from PUT edit (403) and preserved during syncAffiliatePriceAndStock
      sqlite.prepare("UPDATE seller_affiliate_listings SET status = 'ADMIN_SUSPENDED' WHERE id = ?").run(listJson.listing_id);
      const lockedEditRes = await affiliateListingIdApi.onRequestPut({
        params: { id: listJson.listing_id },
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller/affiliate/listings/${listJson.listing_id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resJwt}` },
          body: JSON.stringify({ markup_type: 'FIXED', markup_value: 25000 }),
        }),
        env,
      } as any);
      assert.equal(lockedEditRes.status, 403);

      await syncAffiliatePriceAndStock(db as any, 'sp_orig_20', 'STOCK_CHANGE', { newStock: 10 });
      assert.equal((sqlite.prepare('SELECT status FROM seller_affiliate_listings WHERE id = ?').get(listJson.listing_id) as any).status, 'ADMIN_SUSPENDED');

      // Re-activate listing -> single order includes shippingFee in affiliate_breakdown
      sqlite.prepare("UPDATE seller_affiliate_listings SET status = 'ACTIVE' WHERE id = ?").run(listJson.listing_id);
      const affOrdRes = await sellerSingleOrderApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({
            product_id: createdResProd.id,
            shipping_name: 'Buyer Two',
            shipping_phone: '0901234567',
            shipping_address: '123 Cau Giay, Hanoi',
            shipping_carrier: 'GHTK',
          }),
        }),
        env,
      } as any);
      assert.equal(affOrdRes.status, 201);
      const affOrdJson: any = await affOrdRes.json();
      const savedOrd = sqlite.prepare('SELECT affiliate_breakdown FROM seller_orders WHERE id = ?').get(affOrdJson.order.id) as any;
      const bd = JSON.parse(savedOrd.affiliate_breakdown);
      assert.ok(bd.shippingFee > 0, `shippingFee recorded in affiliate_breakdown (${bd.shippingFee})`);

      // Revoking partnership wipes API hashes and one-time raw key
      const revRes = await affiliatePartnersIdApi.onRequestDelete({
        params: { id: 'sap_ok_20' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/partners/sap_ok_20', {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${supJwt}` },
        }),
        env,
      } as any);
      assert.equal(revRes.status, 200);
      const partAfter = sqlite.prepare('SELECT status, api_key_hash, api_key_prefix, one_time_raw_key FROM seller_affiliate_partnerships WHERE id = ?').get('sap_ok_20') as any;
      assert.equal(partAfter.status, 'REVOKED');
      assert.equal(partAfter.api_key_hash, '');
      assert.equal(partAfter.api_key_prefix, '');
      assert.equal(partAfter.one_time_raw_key, null);
    } finally {
      sqlite.close();
    }
  });

  console.log(`\n🎉 Suite #73 PASSED (${passed}/${passed} checks)!`);
}

main().catch((err) => {
  console.error('❌ Suite #73 FAILED:', err);
  process.exit(1);
});
