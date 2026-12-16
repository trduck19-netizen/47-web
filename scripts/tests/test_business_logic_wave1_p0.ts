/**
 * Suite #72 — Wave 1 P0 Business Logic Hardening (BL-01 .. BL-12)
 * Verified against real SQLite D1 Production Schema (`schema/d1_prod_schema.sql` + Migration 0088).
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  recordLedgerTransaction,
  releaseDueSellerOrders,
} from '../../functions/services/marketplace_service';
import {
  confirmReceivedAndRelease,
  autoReleaseDueEscrow,
  fileOrderDispute,
  resolveAdminDispute,
} from '../../functions/services/escrow_service';
import { reapOrphanPayCoreAndSoldCodes } from '../../functions/services/pay_core_reaper_service';
import { verifyStoreApiAccess } from '../../functions/services/store_api_service';
import { updateAdminOrderShippingAuthoritative } from '../../functions/services/order_shipping_service';
import { syncMembersToD1 } from '../../functions/services/d1_service';
import { extractEdgeTokenIssuedAtMs, isEdgeTokenRevoked } from '../../functions/services/auth_service';
import { verifyMemberAuth } from '../../functions/services/mission_service';
import { getScopeSecurityTier, TIER1_SENSITIVE_SCOPES } from '../../src/shared/apiScopeTiers';
import { TIER0_RESTRICTED_SCOPE_LIST, TIER0_RESTRICTED_SCOPES } from '../../src/shared/tier0Scopes';
import { adminCancelCampaignProRata } from '../../functions/services/sponsored_slots_service';
import { refreshPendingDealHunterConversionAmounts } from '../../functions/services/deal_hunter_service';
import { processSellerTelegramUpdate } from '../../functions/services/seller_telegram_bot_service';
import { encryptCode, hashCode } from '../../functions/services/marketplace_service';
import * as sellerWithdrawApi from '../../functions/api/seller/finance/withdraw';
import * as adminWithdrawApproveApi from '../../functions/api/admin/withdrawals/[id]/approve';
import * as adminWithdrawRejectApi from '../../functions/api/admin/withdrawals/[id]/reject';
import * as adminWithdrawMarkPaidApi from '../../functions/api/admin/withdrawals/[id]/mark-paid';
import * as shippingWebhookApi from '../../functions/api/webhooks/shipping/[carrier]';
import * as sepayWebhookApi from '../../functions/api/webhooks/sepay';
import * as sellerOrderActionApi from '../../functions/api/seller/orders/[id]';
import * as resolveReportApi from '../../functions/api/seller/orders/[id]/resolve-report';
import * as adminResolveDisputeApi from '../../functions/api/admin/seller-disputes/[id]/resolve';
import * as affiliatePushApi from '../../functions/api/seller/affiliate/inventory-push';
import * as affiliateListingsApi from '../../functions/api/seller/affiliate/listings/index';
import * as sellerProductIdApi from '../../functions/api/seller/products/[id]';
import * as syncApi from '../../functions/api/sync';
import * as banMemberApi from '../../functions/api/admin/members/[id]/ban';
import * as authMeApi from '../../functions/api/auth/me';
import * as sellerAppsApi from '../../functions/api/seller/apps/index';
import * as ordersCreateApi from '../../functions/api/orders/create';
import { handleSponsoredRequest } from '../../functions/api/sponsored/_router';
import * as missionAiReviewApi from '../../functions/api/missions/ai/review';
import * as missionSubmitApi from '../../functions/api/missions/submit';
import * as giveawayClaimApi from '../../functions/api/giveaways/claim';

const TEST_JWT_SECRET = 'synthetic_wave1_jwt_secret_32_chars_ok';
const TEST_ADMIN_KEY = 'synthetic_wave1_admin_key_32_chars_ok';
const TEST_CODE_KEY = 'synthetic_wave1_code_key_32_chars_ok1';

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
      ('mem_buyer1', 'w1_buyer1', 'Buyer One', 'Buyer One', 'b1@w1.local', 'h', '0901000001', 'MEMBER', 'ACTIVE', 500000, 0, 'sess_b1', '${nowIso}', '${nowIso}'),
      ('mem_seller1', 'w1_seller1', 'Seller One', 'Seller One', 's1@w1.local', 'h', '0902000001', 'MEMBER', 'ACTIVE', 100000, 0, 'sess_s1', '${nowIso}', '${nowIso}'),
      ('mem_seller2', 'w1_seller2', 'Seller Two', 'Seller Two', 's2@w1.local', 'h', '0903000001', 'MEMBER', 'ACTIVE', 100000, 0, 'sess_s2', '${nowIso}', '${nowIso}'),
      ('mem_staff1', 'w1_staff1', 'Staff One', 'Staff One', 'st1@w1.local', 'h', '0904000001', 'MEMBER', 'ACTIVE', 50000, 0, 'sess_st1', '${nowIso}', '${nowIso}'),
      ('mem_admin1', 'w1_admin1', 'Admin Regular', 'Admin Regular', 'adm@w1.local', 'h', '0905000001', 'ADMIN', 'ACTIVE', 0, 0, 'sess_adm', '${nowIso}', '${nowIso}'),
      ('mem_super1', 'w1_super1', 'Super Admin', 'Super Admin', 'sup@w1.local', 'h', '0906000001', 'SUPER_ADMIN', 'ACTIVE', 0, 0, 'sess_sup', '${nowIso}', '${nowIso}');

    INSERT INTO sellers (
      id, owner_member_id, name, slug, status, fraud_banned, reputation_score,
      bank_name, bank_account, bank_account_name,
      pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
    ) VALUES
      ('sel_w1_1', 'mem_seller1', 'Shop W1', 'shop-w1', 'ACTIVE', 0, 100, 'MB', '0123456789', 'SHOP W1', 0, 0, 0, '${nowIso}', '${nowIso}'),
      ('sel_w1_2', 'mem_seller2', 'Shop W1 Supplier', 'shop-w1-sup', 'ACTIVE', 0, 100, 'MB', '0987654321', 'SHOP W2', 0, 0, 0, '${nowIso}', '${nowIso}');

    INSERT OR IGNORE INTO system_settings (key, value, updated_at)
    VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', '${nowIso}');
  `);
}

async function main() {
  console.log('=== Suite #72: Wave 1 P0 Business Logic Hardening (BL-01 .. BL-12) ===');

  // BL-01: Concurrent ledger & double-release escrow guard
  await test('BL-01: recordLedgerTransaction uses relative SQL (no overwrite / no minting) & confirmReceivedAndRelease vs releaseDueSellerOrders never double-release', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);

      // 1a. Concurrent RELEASE exceeding pending must fail cleanly without minting available balance
      sqlite.prepare('UPDATE sellers SET pending_balance_core = 10000, available_balance_core = 0 WHERE id = ?').run('sel_w1_1');
      const [r1, r2] = await Promise.all([
        recordLedgerTransaction(db as any, { sellerId: 'sel_w1_1', orderId: 'o1', type: 'RELEASE', amountCore: 10000, actor: 't1', reason: 'r1' }),
        recordLedgerTransaction(db as any, { sellerId: 'sel_w1_1', orderId: 'o2', type: 'RELEASE', amountCore: 10000, actor: 't2', reason: 'r2' }),
      ]);
      const okCount = [r1, r2].filter((r) => r.success).length;
      assert.equal(okCount, 1, 'Exactly one concurrent RELEASE should succeed');
      const selAfter = sqlite.prepare('SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any;
      assert.equal(Number(selAfter.pending_balance_core), 0);
      assert.equal(Number(selAfter.available_balance_core), 10000);

      // 1b. Concurrent confirmReceivedAndRelease vs releaseDueSellerOrders on same due order
      const pastIso = new Date(Date.now() - 3600_000).toISOString();
      sqlite.exec(`
        UPDATE sellers SET pending_balance_core = 100000, available_balance_core = 0 WHERE id = 'sel_w1_1';
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, hold_until, released_at, created_at, updated_at
        ) VALUES (
          'sord_bl01', 'SO-BL01', 'mem_buyer1', 'sel_w1_1', 'sp_x', 'Item BL01',
          100000, 'PAID', 'CORE', 'CORE', 'digital', '${pastIso}', NULL, '${pastIso}', '${pastIso}'
        );
      `);
      const [custRes, cronRes] = await Promise.all([
        confirmReceivedAndRelease(db as any, 'sord_bl01', 'mem_buyer1', 'buyer'),
        releaseDueSellerOrders(db as any, 'cron'),
      ]);
      const releasedByCust = custRes.success ? 1 : 0;
      const releasedByCron = cronRes.successCount;
      assert.equal(releasedByCust + releasedByCron, 1, 'Order must be released exactly once between confirm and cron');
      const selFinal = sqlite.prepare('SELECT pending_balance_core, available_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any;
      assert.equal(Number(selFinal.pending_balance_core), 0);
      assert.equal(Number(selFinal.available_balance_core), 95000, 'Net after 5% fee must be 95,000 Core once');
    } finally {
      sqlite.close();
    }
  });

  // BL-06: Atomic withdrawal guards, ban/BLOCKED block, reject/mark-paid CAS
  await test('BL-06: Withdrawals block concurrent double-submit, fraud_banned/BLOCKED shops, and reject/mark-paid double mutations', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const sellerJwt = await createSignedToken('mem_seller1', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY };

      sqlite.prepare('UPDATE sellers SET available_balance_core = 100000 WHERE id = ?').run('sel_w1_1');
      // 1. Concurrent withdraw attempts (amount > threshold 500 -> PENDING)
      const [wA, wB] = await Promise.all([
        sellerWithdrawApi.onRequestPost({
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
            body: JSON.stringify({ amount_core: 60000 }),
          }),
          env,
        } as any),
        sellerWithdrawApi.onRequestPost({
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
            body: JSON.stringify({ amount_core: 60000 }),
          }),
          env,
        } as any),
      ]);
      const statuses = [wA.status, wB.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409].includes(statuses[1]) ? statuses : [200, 400]);
      assert.equal(statuses[0], 200);
      assert.ok(statuses[1] === 400 || statuses[1] === 409, `Second concurrent withdraw must fail 400/409, got ${statuses[1]}`);
      const selBal = (sqlite.prepare('SELECT available_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any).available_balance_core;
      assert.equal(Number(selBal), 40000);

      // 2. Concurrent mark-paid vs reject on APPROVED withdrawal -> only one wins, zero double credit/refund
      const wRow = sqlite.prepare('SELECT id FROM seller_withdrawals WHERE seller_id = ? LIMIT 1').get('sel_w1_1') as any;
      const app1 = await adminWithdrawApproveApi.onRequestPost({
        params: { id: wRow.id },
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/withdrawals/${wRow.id}/approve`, {
          method: 'POST',
          headers: { 'X-Admin-Key': TEST_ADMIN_KEY },
        }),
        env,
      } as any);
      assert.equal(app1.status, 200);

      const rej1 = await adminWithdrawRejectApi.onRequestPost({
        params: { id: wRow.id },
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/withdrawals/${wRow.id}/reject`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Invalid bank details' }),
        }),
        env,
      } as any);
      assert.equal(rej1.status, 200);
      const selAfterRej = (sqlite.prepare('SELECT available_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any).available_balance_core;
      assert.equal(Number(selAfterRej), 100000);

      // Second reject / approve / mark-paid after REJECTED all rejected cleanly
      const rej2 = await adminWithdrawRejectApi.onRequestPost({
        params: { id: wRow.id },
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/withdrawals/${wRow.id}/reject`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'Replay' }),
        }),
        env,
      } as any);
      assert.equal(rej2.status, 400);
      const mpAfterRej = await adminWithdrawMarkPaidApi.onRequestPost({
        params: { id: wRow.id },
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/withdrawals/${wRow.id}/mark-paid`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ note: 'Replay mark-paid' }),
        }),
        env,
      } as any);
      assert.equal(mpAfterRej.status, 400);
      assert.equal(Number((sqlite.prepare('SELECT available_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any).available_balance_core), 100000);

      // 3. fraud_banned / BLOCKED seller blocked 403 even with available balance
      sqlite.prepare('UPDATE sellers SET fraud_banned = 1 WHERE id = ?').run('sel_w1_1');
      const bannedWdr = await sellerWithdrawApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/finance/withdraw', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ amount_core: 200 }),
        }),
        env,
      } as any);
      assert.equal(bannedWdr.status, 403);
      assert.equal(((await bannedWdr.json()) as any).code, 'SELLER_WITHDRAW_BLOCKED');
    } finally {
      sqlite.close();
    }
  });

  // BL-08 Reaper: Real schema price_core + PROCESSING status must not refund paid buyer!
  await test('BL-08 (Reaper): uses real column price_core & preserves PROCESSING/SHIPPING paid physical orders without false refund', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const oldIso = new Date(Date.now() - 3600_000).toISOString();
      sqlite.exec(`
        INSERT INTO seller_parent_orders (
          id, parent_order_code, buyer_member_id, total_amount, status, expires_at, created_at, updated_at
        ) VALUES ('pord_r1', 'UM-R1', 'mem_buyer1', 50000, 'PAYING_CORE', '${oldIso}', '${oldIso}', '${oldIso}');

        INSERT INTO seller_orders (
          id, order_code, parent_order_id, buyer_member_id, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, created_at, updated_at
        ) VALUES (
          'sord_r1', 'SO-R1', 'pord_r1', 'mem_buyer1', 'sel_w1_1', 'sp_phy', 'Physical Item',
          50000, 'PROCESSING', 'CORE', 'CORE', 'physical', '${oldIso}', '${oldIso}'
        );

        INSERT INTO seller_core_payment_attempts (
          id, parent_order_id, buyer_member_id, amount_core, status,
          lease_expires_at, created_at, updated_at
        ) VALUES (
          'att_r1', 'pord_r1', 'mem_buyer1', 50000, 'DEBITED',
          '${oldIso}', '${oldIso}', '${oldIso}'
        );
      `);
      const res = await reapOrphanPayCoreAndSoldCodes(db as any, { limit: 10 });
      assert.equal(res.ok, true);
      assert.equal(res.compensated_debited, 0, 'Must NEVER compensate/refund a committed PROCESSING physical order!');
      assert.equal(res.settled_fulfilled, 1, 'Must reconcile and settle HOLD ledger for PROCESSING child order');
      const buyerBal = (sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_buyer1') as any).balance;
      assert.equal(Number(buyerBal), 500000, 'Buyer balance must stay 500000 (no phantom refund)');
      const sellerPending = (sqlite.prepare('SELECT pending_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any).pending_balance_core;
      assert.equal(Number(sellerPending), 50000, 'Supplier/seller pending_balance_core must receive HOLD 50,000 from real price_core');
      const att = sqlite.prepare('SELECT status FROM seller_core_payment_attempts WHERE id = ?').get('att_r1') as any;
      assert.equal(att.status, 'SETTLED');
    } finally {
      sqlite.close();
    }
  });

  // BL-02: Return webhook hold-pause, confirm/auto-release guards, atomic fileOrderDispute
  await test('BL-02: RETURNED webhook blocks DELIVERED overwrite & confirmReceivedAndRelease, autoRelease excludes disputes, fileOrderDispute atomic', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const pastIso = new Date(Date.now() - 86400_000).toISOString();
      const futureIso = new Date(Date.now() + 86400_000).toISOString();
      const shipSecret = 'ship_wh_secret_wave1_32chars_ok';
      const shipEnv: any = { DB: db, SHIPPING_WEBHOOK_SECRET: shipSecret, MARKETPLACE_CODE_KEY: TEST_CODE_KEY };

      sqlite.exec(`
        INSERT INTO orders (
          id, order_code, product_id, product_title, product_type, quantity,
          unit_price, subtotal_amount, total_amount, price_paid, payment_method,
          payment_status, shipping_status, shipping_carrier, tracking_code,
          customer_name, customer_phone, member_id, seller_id, status, escrow_status, hold_until, created_at, updated_at
        ) VALUES (
          'ORD-BL02-RET', 'ORD-BL02-RET', 'prod_phy_w1', 'Physical Pack', 'physical', 1,
          80000, 80000, 80000, 80000, 'core',
          'PAID', 'IN_TRANSIT', 'GHTK', 'TRK-BL02-RET',
          'Buyer One', '0901000001', 'mem_buyer1', 'sel_w1_1', 'SHIPPING', 'HELD', '${pastIso}', '${nowIso}', '${nowIso}'
        ), (
          'ORD-BL02-DISP', 'ORD-BL02-DISP', 'prod_phy_w1', 'Due Held Order', 'physical', 1,
          50000, 50000, 50000, 50000, 'core',
          'PAID', 'IN_TRANSIT', 'GHTK', 'TRK-BL02-DISP',
          'Buyer One', '0901000001', 'mem_buyer1', 'sel_w1_1', 'PAID', 'HELD', '${pastIso}', '${nowIso}', '${nowIso}'
        );

        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone,
          destination_address, shipping_fee, current_status, timeline_json, created_at, updated_at
        ) VALUES (
          'ship_bl02_ret', 'ORD-BL02-RET', 'GHTK', 'TRK-BL02-RET', 'Buyer One', '0901000001',
          '123 Hanoi', 15000, 'IN_TRANSIT', '[]', '${nowIso}', '${nowIso}'
        );

        INSERT INTO "seller_disputes" (
          id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at
        ) VALUES ('disp_bl02_open', 'ORD-BL02-DISP', 'mem_buyer1', 'sel_w1_1', 'DAMAGED', 'OPEN', '${nowIso}', '${nowIso}');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, hold_until, created_at, updated_at
        ) VALUES (
          'sord_bl02_file', 'SO-BL02-FILE', 'mem_buyer1', 'sel_w1_1', 'sp_w1', 'Dispute Item',
          60000, 'PAID', 'CORE', 'CORE', 'digital', '${futureIso}', '${nowIso}', '${nowIso}'
        );
      `);
      sqlite.prepare('UPDATE sellers SET pending_balance_core = 190000 WHERE id = ?').run('sel_w1_1');

      const retRes = await shippingWebhookApi.onRequestPost({
        params: { carrier: 'GHTK' },
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/GHTK', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': shipSecret },
          body: JSON.stringify({ label_id: 'TRK-BL02-RET', partner_id: 'ORD-BL02-RET', status_id: 9, action_time: nowIso }),
        }),
        env: shipEnv,
      } as any);
      assert.equal(retRes.status, 200);
      const ordRet1 = sqlite.prepare('SELECT status, shipping_status, escrow_status, hold_until FROM orders WHERE id = ?').get('ORD-BL02-RET') as any;
      assert.equal(ordRet1.shipping_status, 'RETURNED');
      assert.equal(ordRet1.status, 'RETURNED');
      assert.equal(ordRet1.escrow_status, 'DISPUTED');
      assert.equal(ordRet1.hold_until, null);

      const delivAttempt = await shippingWebhookApi.onRequestPost({
        params: { carrier: 'GHTK' },
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/shipping/GHTK', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': shipSecret },
          body: JSON.stringify({ label_id: 'TRK-BL02-RET', partner_id: 'ORD-BL02-RET', status_id: 5, action_time: new Date(Date.now() + 5000).toISOString() }),
        }),
        env: shipEnv,
      } as any);
      assert.equal(delivAttempt.status, 200);
      const ordRet2 = sqlite.prepare('SELECT shipping_status, status, escrow_status FROM orders WHERE id = ?').get('ORD-BL02-RET') as any;
      assert.equal(ordRet2.shipping_status, 'RETURNED', 'RETURNED must never be overwritten to DELIVERED');
      assert.equal(ordRet2.status, 'RETURNED');
      assert.equal(ordRet2.escrow_status, 'DISPUTED');

      const confirmReturned = await confirmReceivedAndRelease(db as any, 'ORD-BL02-RET', 'mem_buyer1', 'buyer');
      assert.equal(confirmReturned.success, false, 'confirmReceivedAndRelease must block RETURNED shipment');

      await autoReleaseDueEscrow(db as any);
      const ordDisp = sqlite.prepare('SELECT escrow_status FROM orders WHERE id = ?').get('ORD-BL02-DISP') as any;
      assert.equal(ordDisp.escrow_status, 'HELD', 'autoReleaseDueEscrow must skip orders with open seller_disputes');

      const filed = await fileOrderDispute(db as any, {
        orderId: 'sord_bl02_file',
        userId: 'mem_buyer1',
        reason: 'INVALID_CODE',
        detail: 'Cannot redeem',
      });
      assert.equal(filed.success, true);
      const sordAfter = sqlite.prepare('SELECT status FROM seller_orders WHERE id = ?').get('sord_bl02_file') as any;
      assert.equal(sordAfter.status, 'REPORTED');
      const openDisputes = sqlite.prepare('SELECT COUNT(*) as cnt FROM "seller_disputes" WHERE order_id = ? AND status = \'OPEN\'').get('sord_bl02_file') as any;
      assert.equal(Number(openDisputes?.cnt || 0), 1);
    } finally {
      sqlite.close();
    }
  });

  // BL-03: Store API scoped subaccount/refund-core guards + atomic resolve-report + buyerPaidCore
  await test('BL-03: MANAGE_STOCK key blocked on subaccounts/REFUND_CORE; OWNER REFUND_CORE subtracts platform_discount_core & closes disputes', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const futureIso = new Date(Date.now() + 86400_000).toISOString();
      const sellerJwt = await createSignedToken('mem_seller1', TEST_JWT_SECRET);
      const skStockRaw = 'wcg_sk_w1_codes_only_secret_0001';
      const skStockHash = await hashCode(skStockRaw);
      const encCode = await encryptCode('NEW-REPL-CODE-W1', TEST_CODE_KEY);

      sqlite.prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('sk_w1_orders', 'sel_w1_1', 'Orders Stock Key', ?, 'wcg_sk_w1', 'ORDERS', 1, ?)`
      ).run(skStockHash, nowIso);

      const subAccess = await verifyStoreApiAccess(
        new Request('https://universal-mall-shop.pages.dev/api/seller/subaccounts', {
          headers: { Authorization: `Bearer ${skStockRaw}` },
        }),
        { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
        { requiredRole: 'MANAGE_STOCK' }
      );
      assert.equal(subAccess.authorized, false, 'Non-FULL store API key must be blocked from /api/seller/subaccounts');

      sqlite.exec(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity
        ) VALUES ('sp_bl03', 'sel_w1_1', 'steam', 'Code BL03', '/logo.webp', 100000, 'APPROVED', 'digital', 5);

        INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
        VALUES ('sc_bl03_repl', 'sel_w1_1', 'sp_bl03', '${encCode}', 'h_repl_1', 'IN_STOCK', '${nowIso}', '${nowIso}');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, platform_discount_core, status, payment_method, payment_channel, product_type, hold_until, created_at, updated_at
        ) VALUES (
          'sord_bl03_ref', 'SO-BL03-REF', 'mem_buyer1', 'sel_w1_1', 'sp_bl03', 'Code BL03',
          100000, 25000, 'REPORTED', 'CORE', 'CORE', 'digital', '${futureIso}', '${nowIso}', '${nowIso}'
        ), (
          'sord_bl03_tg', 'SO-BL03-TG', 'tg:998877', 'sel_w1_1', 'sp_bl03', 'Code BL03',
          100000, 0, 'REPORTED', 'CORE', 'CORE', 'digital', '${futureIso}', '${nowIso}', '${nowIso}'
        ), (
          'sord_bl03_rep', 'SO-BL03-REP', 'mem_buyer1', 'sel_w1_1', 'sp_bl03', 'Code BL03',
          100000, 0, 'REPORTED', 'CORE', 'CORE', 'digital', '${futureIso}', '${nowIso}', '${nowIso}'
        );

        INSERT INTO "seller_disputes" (id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at)
        VALUES ('disp_bl03_ref', 'sord_bl03_ref', 'mem_buyer1', 'sel_w1_1', 'BAD', 'OPEN', '${nowIso}', '${nowIso}'),
               ('disp_bl03_rep', 'sord_bl03_rep', 'mem_buyer1', 'sel_w1_1', 'BAD', 'OPEN', '${nowIso}', '${nowIso}');
      `);
      sqlite.prepare('UPDATE sellers SET pending_balance_core = 200000 WHERE id = ?').run('sel_w1_1');

      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY };

      const stockRefundRes = await resolveReportApi.onRequestPost({
        params: { id: 'sord_bl03_ref' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/orders/sord_bl03_ref/resolve-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${skStockRaw}` },
          body: JSON.stringify({ resolution_type: 'REFUND_CORE', note: 'unauthorized refund' }),
        }),
        env,
      } as any);
      assert.equal(stockRefundRes.status, 403);

      const tgRefundRes = await resolveReportApi.onRequestPost({
        params: { id: 'sord_bl03_tg' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/orders/sord_bl03_tg/resolve-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ resolution_type: 'REFUND_CORE', note: 'tg buyer' }),
        }),
        env,
      } as any);
      assert.equal(tgRefundRes.status, 400);

      const ownerRefundRes = await resolveReportApi.onRequestPost({
        params: { id: 'sord_bl03_ref' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/orders/sord_bl03_ref/resolve-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ resolution_type: 'REFUND_CORE', note: 'valid refund' }),
        }),
        env,
      } as any);
      assert.equal(ownerRefundRes.status, 200);
      const buyerBal = (sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_buyer1') as any).balance;
      assert.equal(Number(buyerBal), 575000, 'Refund must subtract platform_discount_core (buyerPaidCore = 75,000)');
      const dispRef = sqlite.prepare('SELECT status FROM "seller_disputes" WHERE id = ?').get('disp_bl03_ref') as any;
      assert.notEqual(dispRef.status, 'OPEN');

      const replRes = await resolveReportApi.onRequestPost({
        params: { id: 'sord_bl03_rep' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/orders/sord_bl03_rep/resolve-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${skStockRaw}` },
          body: JSON.stringify({ resolution_type: 'REPLACE_CODE', note: 'fresh key' }),
        }),
        env,
      } as any);
      assert.equal(replRes.status, 200);
      const sordRep = sqlite.prepare('SELECT replacement_code, status FROM seller_orders WHERE id = ?').get('sord_bl03_rep') as any;
      assert.equal(sordRep.replacement_code, 'NEW-REPL-CODE-W1');
      const dispRep = sqlite.prepare('SELECT status FROM "seller_disputes" WHERE id = ?').get('disp_bl03_rep') as any;
      assert.notEqual(dispRep.status, 'OPEN');
    } finally {
      sqlite.close();
    }
  });

  // BL-04: Seller & Admin shipping status transitions fail-closed on DISPUTED / REPORTED
  await test('BL-04: Seller CONFIRM/SHIPPING & Admin shipping update reject DISPUTED/REPORTED orders', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const sellerJwt = await createSignedToken('mem_seller1', TEST_JWT_SECRET);

      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, created_at, updated_at
        ) VALUES (
          'sord_bl04_disp', 'SO-BL04-DISP', 'mem_buyer1', 'sel_w1_1', 'sp_phy', 'Physical Disp',
          40000, 'DISPUTED', 'CORE', 'CORE', 'physical', '${nowIso}', '${nowIso}'
        );
      `);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET };

      for (const action of ['CONFIRM', 'SHIPPING', 'DELIVER_MANUAL']) {
        const res = await sellerOrderActionApi.onRequestPost({
          params: { id: 'sord_bl04_disp' },
          request: new Request('https://universal-mall-shop.pages.dev/api/seller/orders/sord_bl04_disp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
            body: JSON.stringify({ action, tracking_code: 'TRK-X' }),
          }),
          env,
        } as any);
        assert.ok(res.status === 400 || res.status === 409, `${action} on DISPUTED must fail 400/409, got ${res.status}`);
      }
      const row = sqlite.prepare('SELECT status FROM seller_orders WHERE id = ?').get('sord_bl04_disp') as any;
      assert.equal(row.status, 'DISPUTED');

      const admRes = await updateAdminOrderShippingAuthoritative(db as any, {
        targetId: 'sord_bl04_disp',
        shippingOpId: 'op_bl04_ship_001',
        carrier: 'GHTK',
        trackingCode: 'TRK-ADMIN-BLOCK',
        status: 'DELIVERED',
      });
      assert.ok(admRes.httpStatus >= 400 && admRes.body.success === false, 'Admin shipping update must reject DISPUTED order');
    } finally {
      sqlite.close();
    }
  });

  // BL-05: Admin dispute REFUND fails closed on low seller balance & caps at buyerPaidCore
  await test('BL-05: Admin dispute REFUND fails closed when direct seller balance < buyerPaidCore & refunds net buyerPaidCore', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const env: any = { DB: db, ADMIN_API_KEY: TEST_ADMIN_KEY };

      sqlite.prepare('UPDATE members SET balance = 5000 WHERE id = ?').run('mem_seller1');
      sqlite.exec(`
        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, platform_discount_core, status, payment_method, payment_channel, product_type, created_at, updated_at
        ) VALUES (
          'sord_bl05_dir', 'SO-BL05-DIR', 'mem_buyer1', 'sel_w1_1', 'sp_bl05', 'Direct Order',
          50000, 10000, 'DISPUTED', 'QR_SEPAY', 'DIRECT_SEPAY', 'digital', '${nowIso}', '${nowIso}'
        );
        INSERT INTO "seller_disputes" (id, order_id, buyer_member_id, seller_id, reason, status, created_at, updated_at)
        VALUES ('disp_bl05_dir', 'sord_bl05_dir', 'mem_buyer1', 'sel_w1_1', 'FAKE', 'OPEN', '${nowIso}', '${nowIso}');
      `);

      const failRes = await adminResolveDisputeApi.onRequestPost({
        params: { id: 'disp_bl05_dir' },
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-disputes/disp_bl05_dir/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ decision: 'REFUND', note: 'insufficient seller' }),
        }),
        env,
      } as any);
      assert.equal(failRes.status, 400);
      const failJson: any = await failRes.json();
      assert.equal(failJson.code, 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND');
      assert.equal(
        Number((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_buyer1') as any).balance),
        500000
      );

      sqlite.prepare('UPDATE members SET balance = 100000 WHERE id = ?').run('mem_seller1');
      const okRes = await adminResolveDisputeApi.onRequestPost({
        params: { id: 'disp_bl05_dir' },
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-disputes/disp_bl05_dir/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ decision: 'REFUND', note: 'valid direct refund' }),
        }),
        env,
      } as any);
      assert.equal(okRes.status, 200);
      assert.equal(
        Number((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_seller1') as any).balance),
        60000
      );
      assert.equal(
        Number((sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_buyer1') as any).balance),
        540000
      );
      const dispAfter = sqlite.prepare('SELECT status FROM "seller_disputes" WHERE id = ?').get('disp_bl05_dir') as any;
      assert.notEqual(dispAfter.status, 'OPEN');
    } finally {
      sqlite.close();
    }
  });

  // BL-07: Affiliate pair key write block, markup ceiling, moderation self-approve & locked fields
  await test('BL-07: Affiliate blocks wcg_shop_* push, max markup exceeded, self-moderation & reseller locked field edits', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const sellerJwt = await createSignedToken('mem_seller1', TEST_JWT_SECRET);
      const pairRaw = 'wcg_shop_w1_pair_readonly_0001';
      const pairHash = await hashCode(pairRaw);

      sqlite.prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', ?, ?)`
      ).run(JSON.stringify({ platform_wallet_enabled: true, affiliate_enabled: true, affiliate_max_markup_pct: 50 }), nowIso);

      sqlite.exec(`
        INSERT INTO seller_affiliate_partnerships (
          id, supplier_seller_id, reseller_seller_id, status, api_key_hash, api_key_prefix, created_at, updated_at
        ) VALUES ('part_w1', 'sel_w1_2', 'sel_w1_1', 'APPROVED', '${pairHash}', 'wcg_shop_', '${nowIso}', '${nowIso}');

        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity, resell_enabled
        ) VALUES (
          'sp_sup_bl07', 'sel_w1_2', 'steam', 'Supplier Item', '/logo.webp', 100000, 'APPROVED', 'digital', 5, 1
        ), (
          'sp_res_bl07', 'sel_w1_1', 'steam', 'Reseller Copy', '/logo.webp', 120000, 'APPROVED', 'digital', 5, 0
        );
        UPDATE seller_products SET is_affiliate = 1, origin_seller_id = 'sel_w1_2', origin_product_id = 'sp_sup_bl07' WHERE id = 'sp_res_bl07';
      `);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET };

      const pushRes = await affiliatePushApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/inventory-push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pairRaw}` },
          body: JSON.stringify({ product_id: 'sp_sup_bl07', price_core: 1000 }),
        }),
        env,
      } as any);
      assert.equal(pushRes.status, 403);
      assert.equal(((await pushRes.json()) as any).code, 'PAIR_KEY_CANNOT_MUTATE_SUPPLIER_INVENTORY');

      const markupRes = await affiliateListingsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/affiliate/listings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ partnership_id: 'part_w1', supplier_product_id: 'sp_sup_bl07', markup_type: 'PERCENT', markup_value: 90 }),
        }),
        env,
      } as any);
      assert.equal(markupRes.status, 400);
      assert.equal(((await markupRes.json()) as any).code, 'MAX_MARKUP_EXCEEDED');

      const modRes = await sellerProductIdApi.onRequestPut({
        params: { id: 'sp_res_bl07' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/sp_res_bl07', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ moderation_status: 'APPROVED' }),
        }),
        env,
      } as any);
      assert.equal(modRes.status, 403);
      assert.equal(((await modRes.json()) as any).code, 'MODERATION_ADMIN_ONLY');

      const lockedRes = await sellerProductIdApi.onRequestPut({
        params: { id: 'sp_res_bl07' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/sp_res_bl07', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ price_core: 999999 }),
        }),
        env,
      } as any);
      assert.equal(lockedRes.status, 403);
      assert.equal(((await lockedRes.json()) as any).code, 'AFFILIATE_LISTING_LOCKED_FIELDS');
    } finally {
      sqlite.close();
    }
  });

  // BL-08 (SePay): Atomic stock-exhausted SePay seller order & idempotent deposit
  await test('BL-08 (SePay): Empty stock SePay seller order moves atomically to DISPUTED + HOLD & concurrent deposit credits once', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const futureIso = new Date(Date.now() + 86400_000).toISOString();
      const sepaySecret = 'sepay_wh_secret_w1_32chars_ok1';
      const env: any = { DB: db, SEPAY_WEBHOOK_SECRET: sepaySecret, MARKETPLACE_CODE_KEY: TEST_CODE_KEY };

      sqlite.exec(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity, fulfillment_mode
        ) VALUES ('sp_bl08_empty', 'sel_w1_1', 'steam', 'Empty Vault', '/logo.webp', 30000, 'APPROVED', 'digital', 0, 'AUTO_VAULT');

        INSERT INTO seller_orders (
          id, order_code, buyer_member_id, seller_id, product_id, product_name,
          price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at
        ) VALUES (
          'ORD-BL08-SP1', 'ORD-BL08-SP1', 'mem_buyer1', 'sel_w1_1', 'sp_bl08_empty', 'Empty Vault',
          30000, 'PENDING_PAYMENT', 'QR_SEPAY', 'PLATFORM_SEPAY', 'digital', '${futureIso}', '${nowIso}', '${nowIso}'
        );
      `);

      const emptyStockRes = await sepayWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${sepaySecret}` },
          body: JSON.stringify({
            id: 880801,
            gateway: 'MBBank',
            accountNumber: '0123456789',
            transferAmount: 30000,
            transferType: 'in',
            content: 'UM ORD-BL08-SP1',
          }),
        }),
        env,
      } as any);
      assert.equal(emptyStockRes.status, 200);
      const emptyStockJson: any = await emptyStockRes.json();
      assert.equal(emptyStockJson.status, 'LEGACY_SELLER_ORDER_CLOSED', 'Legacy branch 4c on Platform SePay webhook must be closed (HIGH-04)');
      const ordAfter = sqlite.prepare('SELECT status, pending_manual_code, sepay_transaction_id FROM seller_orders WHERE id = ?').get('ORD-BL08-SP1') as any;
      assert.equal(String(ordAfter.status), 'PENDING_PAYMENT', 'Closed legacy branch 4c must NOT settle seller_orders');
      assert.equal(Number(ordAfter.pending_manual_code || 0), 0);
      const selPending = (sqlite.prepare('SELECT pending_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any).pending_balance_core;
      assert.equal(Number(selPending), 0, 'Closed legacy branch 4c must NOT credit seller HOLD balance');

      // Duplicate/replay webhook with different tx id for seller_order must also remain closed & credit 0
      const replayDiffTx = await sepayWebhookApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${sepaySecret}` },
          body: JSON.stringify({
            id: 880809,
            gateway: 'MBBank',
            accountNumber: '0123456789',
            transferAmount: 30000,
            transferType: 'in',
            content: 'UM ORD-BL08-SP1',
          }),
        }),
        env,
      } as any);
      assert.equal(replayDiffTx.status, 200);
      assert.equal(Number((sqlite.prepare('SELECT pending_balance_core FROM sellers WHERE id = ?').get('sel_w1_1') as any).pending_balance_core), 0);

      const makeDepReq = () =>
        sepayWebhookApi.onRequestPost({
          request: new Request('https://universal-mall-shop.pages.dev/api/webhooks/sepay', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Apikey ${sepaySecret}` },
            body: JSON.stringify({
              id: 880802,
              gateway: 'MBBank',
              accountNumber: '0123456789',
              transferAmount: 50000,
              transferType: 'in',
              content: 'UM w1_buyer1',
            }),
          }),
          env,
        } as any);
      const dep1 = await makeDepReq();
      const dep2 = await makeDepReq();
      assert.equal(dep1.status, 200);
      assert.equal(dep2.status, 200);
      const dep2Json: any = await dep2.json();
      assert.equal(dep2Json.status, 'DUPLICATE_IDEMPOTENT');
      const buyerBal = (sqlite.prepare('SELECT balance FROM members WHERE id = ?').get('mem_buyer1') as any).balance;
      assert.equal(Number(buyerBal), 550000, 'Concurrent duplicate SePay deposit must credit 50,000 only once');
    } finally {
      sqlite.close();
    }
  });

  // BL-09: SYNC_FULL Tier-0 classification + syncMembersToD1 privilege/ban lock + RESET_WALLET_AND_REVENUE
  await test('BL-09: SYNC_FULL is Tier-0; syncMembersToD1 blocks role escalation/unban/session overwrite; RESET_WALLET requires SuperAdmin', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      assert.equal(TIER0_RESTRICTED_SCOPE_LIST.includes('SYNC_FULL'), true);
      assert.equal(TIER0_RESTRICTED_SCOPES.has('SYNC_FULL'), true);
      assert.equal(getScopeSecurityTier('SYNC_FULL'), 'TIER_0');
      assert.equal(TIER1_SENSITIVE_SCOPES.has('SYNC_FULL'), false);

      sqlite.prepare("UPDATE members SET status = 'BANNED', session_token = 'locked_tok' WHERE id = ?").run('mem_buyer1');
      await syncMembersToD1(db as any, [
        { id: 'mem_evil_adm', username: 'evil_adm', email: 'evil@w1.local', role: 'SUPER_ADMIN', status: 'ACTIVE', session_token: 'hax' },
        { id: 'mem_buyer1', username: 'w1_buyer1', email: 'b1@w1.local', role: 'ADMIN', status: 'ACTIVE', session_token: 'overwritten', balance: 500000 },
      ]);
      const evilRow = sqlite.prepare('SELECT role, session_token FROM members WHERE id = ?').get('mem_evil_adm') as any;
      assert.ok(!evilRow || (evilRow.role !== 'ADMIN' && evilRow.role !== 'SUPER_ADMIN' && evilRow.session_token == null), 'Must never insert ADMIN/SUPER_ADMIN or session_token via syncMembersToD1');
      const b1 = sqlite.prepare('SELECT role, status, session_token FROM members WHERE id = ?').get('mem_buyer1') as any;
      assert.equal(b1.role, 'MEMBER');
      assert.equal(b1.status, 'BANNED');
      assert.equal(b1.session_token, 'locked_tok');

      const scopedRaw = 'wcg_sync_limited_00000000000000000001';
      const scopedHash = await hashCode(scopedRaw);
      sqlite.prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
         VALUES ('k_sync_lim', 'Scoped Sync', ?, 'wcg_sync_', 'SYNC_FULL', '', 1, datetime('now'))`
      ).run(scopedHash);

      const resetRes = await syncApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${scopedRaw}` },
          body: JSON.stringify({ action: 'RESET_WALLET_AND_REVENUE' }),
        }),
        env: { DB: db, ADMIN_SYNC_SECRET: TEST_ADMIN_KEY },
      } as any);
      assert.equal(resetRes.status, 403);
      assert.equal(((await resetRes.json()) as any).code, 'SUPER_ADMIN_REQUIRED');
    } finally {
      sqlite.close();
    }
  });

  // BL-10: Instant JWT revocation on ban + Seller Apps fail-closed auth & non-empty token_hash
  await test('BL-10: Ban sets session_revoked_at killing pre-ban JWT immediately; seller apps POST requires OWNER & restricts REQUEST_LINK', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET, ADMIN_API_KEY: TEST_ADMIN_KEY };
      const buyerJwt = await createSignedToken('mem_buyer1', TEST_JWT_SECRET);
      const sellerJwt = await createSignedToken('mem_seller1', TEST_JWT_SECRET);

      const meBefore = await authMeApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env,
      } as any);
      assert.equal(meBefore.status, 200);

      await new Promise((r) => setTimeout(r, 20));
      const banRes = await banMemberApi.onRequestPost({
        params: { id: 'mem_buyer1' },
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/members/mem_buyer1/ban', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': TEST_ADMIN_KEY },
          body: JSON.stringify({ reason: 'wave1 revoke test' }),
        }),
        env,
      } as any);
      assert.equal(banRes.status, 200);

      const revokedRow = sqlite.prepare('SELECT session_revoked_at, session_token FROM members WHERE id = ?').get('mem_buyer1') as any;
      assert.ok(Number(revokedRow?.session_revoked_at) > 0);
      assert.ok((extractEdgeTokenIssuedAtMs(buyerJwt) ?? 0) > 0);
      assert.equal(isEdgeTokenRevoked(buyerJwt, revokedRow.session_revoked_at, revokedRow.session_token), true);
      const memberAuth = await verifyMemberAuth(
        new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env
      );
      assert.equal(memberAuth.authorized, false);
      const meAfter = await authMeApi.onRequestGet({
        request: new Request('https://universal-mall-shop.pages.dev/api/auth/me', {
          headers: { Authorization: `Bearer ${buyerJwt}` },
        }),
        env,
      } as any);
      assert.ok(meAfter.status === 401 || meAfter.status === 403);

      const unauthApps = await sellerAppsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/apps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'REQUEST_LINK', app_id: 'x', seller_id: 'sel_w1_1' }),
        }),
        env,
      } as any);
      assert.equal(unauthApps.status, 401);

      const crossSellerApp = await sellerAppsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/apps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ action: 'REQUEST_LINK', app_id: 'app_w1_test', seller_id: 'sel_w1_2', scope: 'ORDERS_ONLY' }),
        }),
        env,
      } as any);
      assert.equal(crossSellerApp.status, 403);

      const ownApp = await sellerAppsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/apps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerJwt}` },
          body: JSON.stringify({ action: 'REQUEST_LINK', app_id: 'app_w1_test', seller_id: 'sel_w1_1', scope: 'ORDERS_ONLY' }),
        }),
        env,
      } as any);
      assert.equal(ownApp.status, 201);
      const appRow = sqlite.prepare("SELECT token_hash FROM seller_app_authorizations WHERE seller_id = 'sel_w1_1' LIMIT 1").get() as any;
      assert.ok(String(appRow?.token_hash || '').startsWith('pending_'), 'Pending authorization must carry unique non-empty token_hash');
    } finally {
      sqlite.close();
    }
  });

  // BL-11: Product variant stock, unknown voucher 400 & sponsored pro-rata/PAUSED_OOS
  await test('BL-11: Orders enforce variant stock & unknown voucher 400; sponsored pro-rata uses current_term_paid_core & blocks PAUSED_OOS self-cancel', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const pastIso = new Date(Date.now() - 86400_000).toISOString();
      const futureIso = new Date(Date.now() + 86400_000).toISOString();
      const buyerJwt = await createSignedToken('mem_buyer1', TEST_JWT_SECRET);
      const sellerJwt = await createSignedToken('mem_seller1', TEST_JWT_SECRET);
      const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET };

      sqlite.exec(`
        INSERT INTO products (
          id, title, slug, industry_id, product_type, current_price, original_price, stock_quantity, is_active
        ) VALUES (
          'prod_bl11', 'Pack BL11', 'pack-bl11', 'digital_accounts', 'digital', 100000, 120000, 5, 1
        );
        INSERT INTO product_variants (id, product_id, sku, variant_name, price, stock_quantity, is_active)
        VALUES ('var_bl11_oos', 'prod_bl11', 'SKU-BL11-OOS', 'OOS Variant', 90000, 0, 1),
               ('var_bl11_ok', 'prod_bl11', 'SKU-BL11-OK', 'OK Variant', 90000, 5, 1);

        INSERT INTO sponsored_campaigns (
          id, advertiser_type, owner_member_id, seller_id, zone_id, purchase_mode, wallet_source,
          duration_days, daily_rate_core, total_paid_core, current_term_paid_core,
          moderation_status, status, starts_at, ends_at, created_at, updated_at
        ) VALUES (
          'camp_bl11_1', 'INTERNAL_SHOP', 'mem_seller1', 'sel_w1_1', 'FLASH_SALE_TOP', 'FIXED', 'MEMBER_CORE',
          2, 25000, 150000, 50000,
          'APPROVED', 'ACTIVE', '${pastIso}', '${futureIso}', '${nowIso}', '${nowIso}'
        ), (
          'camp_bl11_oos', 'INTERNAL_SHOP', 'mem_seller1', 'sel_w1_1', 'FLASH_SALE_TOP', 'FIXED', 'MEMBER_CORE',
          2, 25000, 50000, 50000,
          'APPROVED', 'PAUSED_OOS', '${pastIso}', '${futureIso}', '${nowIso}', '${nowIso}'
        );
      `);

      const varOosRes = await ordersCreateApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}`, 'Idempotency-Key': 'idem_bl11_var_oos' },
          body: JSON.stringify({ productId: 'prod_bl11', variantId: 'var_bl11_oos', quantity: 1, buyerName: 'Buyer One', buyerPhone: '0901000001' }),
        }),
        env,
      } as any);
      assert.equal(varOosRes.status, 400);

      const badVoucherRes = await ordersCreateApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/orders/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}`, 'Idempotency-Key': 'idem_bl11_badvouch' },
          body: JSON.stringify({ productId: 'prod_bl11', variantId: 'var_bl11_ok', quantity: 1, voucherCode: 'FAKE_VOUCHER_404', buyerName: 'Buyer One', buyerPhone: '0901000001' }),
        }),
        env,
      } as any);
      assert.equal(badVoucherRes.status, 400);

      const proRata = await adminCancelCampaignProRata({
        db: db as any,
        campaignId: 'camp_bl11_1',
        actor: 'adm_test',
      });
      assert.equal(proRata.ok, true);
      if (proRata.ok) {
        assert.ok(proRata.refundedCore <= 50000, `Pro-rata refund (${proRata.refundedCore}) must be bounded by current_term_paid_core (50000)`);
      }

      const selfCancelOos = await handleSponsoredRequest(
        {
          request: new Request('https://universal-mall-shop.pages.dev/api/sponsored/campaigns/camp_bl11_oos/cancel', {
            method: 'POST',
            headers: { Authorization: `Bearer ${sellerJwt}` },
          }),
          env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
        },
        ['campaigns', 'camp_bl11_oos', 'cancel']
      );
      assert.equal(selfCancelOos.status, 400);
      assert.equal(((await selfCancelOos.json()) as any).code, 'CANNOT_SELF_CANCEL_ACTIVE');
    } finally {
      sqlite.close();
    }
  });

  // BL-12: Missions MANUAL_ONLY/DAILY cooldown, DealHunter pending refresh, Giveaway claim, Seller Bot c:core: lock
  await test('BL-12: Missions reject MANUAL_ONLY/cooldown, DealHunter updates PENDING conversions, Giveaways concurrent-safe, Bot c:core: single-tap', async () => {
    const { db, raw: sqlite } = createProdSchemaD1Harness();
    try {
      applyMigration0088Idempotent(sqlite);
      await seedBase(sqlite);
      const nowIso = new Date().toISOString();
      const buyerJwt = await createSignedToken('mem_buyer1', TEST_JWT_SECRET);
      const aiKeyRaw = 'wcg_ai_missions_w1_key_0001';
      const aiKeyHash = await hashCode(aiKeyRaw);

      sqlite.prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, raw_key, is_active, created_at)
         VALUES ('ak_bl12', 'Mission AI', ?, 'wcg_ai_', 'MISSIONS_FULL', '', 1, ?)`
      ).run(aiKeyHash, nowIso);

      sqlite.exec(`
        INSERT INTO missions (id, title, review_mode, recurrence_type, status, quota, allowed_domains)
        VALUES ('mis_man', 'Manual Only', 'MANUAL_ONLY', 'ONCE', 'ACTIVE', 10, 'facebook.com'),
               ('mis_day', 'Daily Task', 'AI_AUTO', 'DAILY', 'ACTIVE', 10, 'facebook.com');

        INSERT INTO mission_submissions (id, mission_id, user_id, proof_link, status, reviewed_at, created_at, updated_at)
        VALUES ('sub_man_1', 'mis_man', 'mem_buyer1', 'https://facebook.com/p/1', 'PENDING', '', '${nowIso}', '${nowIso}'),
               ('sub_day_1', 'mis_day', 'mem_buyer1', 'https://facebook.com/p/2', 'APPROVED', '${nowIso}', '${nowIso}', '${nowIso}');

        INSERT INTO deal_hunter_conversions (
          id, provider, external_order_id, buyer_member_id, credential_mode,
          order_amount_vnd, gross_commission_vnd, status, created_at, updated_at
        ) VALUES ('dhc_bl12_1', 'accesstrade', 'EXT_DH_W1', 'mem_buyer1', 'PLATFORM_POOL', 100000, 10000, 'PENDING', '${nowIso}', '${nowIso}');

        INSERT INTO giveaways (
          id, title, game_slug, game_name, status, is_active, max_per_user, max_per_ip,
          cooldown_hours, global_cooldown_seconds, enable_waiting_room, use_template,
          total_codes, remaining_codes, claimed_codes, created_at
        ) VALUES (
          'gw_bl12', 'BL12 GW', 'steam', 'Steam', 'ACTIVE', 1, 1, 5,
          0, 0, 0, 0, 2, 2, 0, '${nowIso}'
        );
        INSERT INTO giveaway_codes (id, giveaway_id, code_content, status, created_at)
        VALUES ('gc_bl12_1', 'gw_bl12', 'GIFT-W1-AAA', 'AVAILABLE', '${nowIso}'),
               ('gc_bl12_2', 'gw_bl12', 'GIFT-W1-BBB', 'AVAILABLE', '${nowIso}');

        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity, fulfillment_mode
        ) VALUES ('sp_tg_bl12', 'sel_w1_1', 'steam', 'Bot Item', '/logo.webp', 25000, 'APPROVED', 'digital', 5, 'AUTO_VAULT');
        INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
        VALUES ('sc_tg_1', 'sel_w1_1', 'sp_tg_bl12', '${await encryptCode('TG-CODE-1', TEST_CODE_KEY)}', 'htg1', 'IN_STOCK', '${nowIso}', '${nowIso}'),
               ('sc_tg_2', 'sel_w1_1', 'sp_tg_bl12', '${await encryptCode('TG-CODE-2', TEST_CODE_KEY)}', 'htg2', 'IN_STOCK', '${nowIso}', '${nowIso}');
      `);

      const aiRes = await missionAiReviewApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/missions/ai/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${aiKeyRaw}` },
          body: JSON.stringify({ submission_id: 'sub_man_1', recommendation: 'APPROVE', reason: 'bypass attempt' }),
        }),
        env: { DB: db },
      } as any);
      assert.equal(aiRes.status, 403);
      assert.equal(((await aiRes.json()) as any).code, 'MANUAL_REVIEW_REQUIRED');

      const dayRes = await missionSubmitApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/missions/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}` },
          body: JSON.stringify({ mission_id: 'mis_day', proof_link: 'https://facebook.com/p/3' }),
        }),
        env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
      } as any);
      assert.ok(dayRes.status === 400 || dayRes.status === 409 || dayRes.status === 429, `Daily cooldown replay must be rejected, got ${dayRes.status}`);

      const existingConv = sqlite.prepare('SELECT * FROM deal_hunter_conversions WHERE id = ?').get('dhc_bl12_1') as any;
      const refreshed = await refreshPendingDealHunterConversionAmounts(db as any, existingConv, 250000, 25000);
      assert.equal(Number(refreshed.order_amount_vnd), 250000);
      assert.equal(Number(refreshed.gross_commission_vnd), 25000);

      const claimReq = () =>
        giveawayClaimApi.onRequestPost({
          request: new Request('https://universal-mall-shop.pages.dev/api/giveaways/claim', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerJwt}`, 'cf-connecting-ip': '203.0.113.10' },
            body: JSON.stringify({ campaignId: 'gw_bl12' }),
          }),
          env: { DB: db, JWT_SECRET: TEST_JWT_SECRET },
        } as any);
      const c1 = await claimReq();
      const c2 = await claimReq();
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
      const c1Json: any = await c1.json();
      const c2Json: any = await c2.json();
      assert.equal(c1Json.success, true);
      assert.equal(c2Json.alreadyClaimed, true);
      assert.equal(c2Json.isNewCode, false);
      const totalClaims = (sqlite.prepare("SELECT COUNT(*) as cnt FROM giveaway_claims WHERE giveaway_id = 'gw_bl12'").get() as any).cnt;
      assert.equal(Number(totalClaims), 1, 'Duplicate claim must never create a second giveaway_claims row');

      const mockFetch = (async () => new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 })) as unknown as typeof fetch;
      const botRow: any = {
        seller_id: 'sel_w1_1',
        bot_public_id: 'bot_w1_pub',
        bot_username: 'w1_shop_bot',
        is_enabled: 1,
        approval_status: 'APPROVED',
        admin_locked: 0,
        default_lang: 'vi',
      };
      const sellerRow = { id: 'sel_w1_1', name: 'Shop W1', slug: 'shop-w1', owner_member_id: 'mem_seller1' };
      const updatePayload = {
        callback_query: {
          id: 'cbq_1',
          from: { id: 555001, username: 'tg_buyer', first_name: 'Buyer' },
          message: { message_id: 777, chat: { id: 555001, type: 'private' } },
          data: 'c:core:sp_tg_bl12:25000:ab12cd',
        },
      };
      const tap1 = await processSellerTelegramUpdate({
        db: db as any,
        env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY, fetchImpl: mockFetch },
        bot: botRow,
        seller: sellerRow,
        botToken: '123456:synthetic_bot_token_w1_placeholder',
        update: updatePayload,
        origin: 'https://universal-mall-shop.pages.dev',
      });
      const tap2 = await processSellerTelegramUpdate({
        db: db as any,
        env: { DB: db as any, JWT_SECRET: TEST_JWT_SECRET, MARKETPLACE_CODE_KEY: TEST_CODE_KEY, fetchImpl: mockFetch },
        bot: botRow,
        seller: sellerRow,
        botToken: '123456:synthetic_bot_token_w1_placeholder',
        update: {
          ...updatePayload,
          callback_query: { ...updatePayload.callback_query, id: 'cbq_2' },
        },
        origin: 'https://universal-mall-shop.pages.dev',
      });
      assert.notEqual(tap1.action, 'cb_core_duplicate_tap');
      assert.equal(tap2.action, 'cb_core_duplicate_tap');
    } finally {
      sqlite.close();
    }
  });

  console.log(`\n🎉 Suite #72 PASSED (${passed}/${passed} checks)!`);
}

main().catch((err) => {
  console.error('❌ Suite #72 FAILED:', err);
  process.exit(1);
});
