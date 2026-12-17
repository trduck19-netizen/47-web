import { DatabaseSync } from 'node:sqlite';
import { ensureSchemaUpgrades, loadAllStoreProductsD1 } from '../../functions/services/d1_service';
import { shouldBumpCatalogEpoch } from '../../functions/services/cache_service';
import {
  acknowledgeShopCut,
  acquireBillingSweepLock,
  createManualNextCycleForSubscription,
  createOrActivateBillingSubscriptionFromOrder,
  dispatchBillingAlert,
  enrollPaidOrderIntoDailyBillingIfApplicable,
  evaluateAndSweepBillingState,
  releaseBillingSweepLock,
  resetBillingSchemaReadyForTests,
  resumeSellerBillingSubscription,
  updateSellerBillingAlertSettings,
  validateProductBillingConfig,
} from '../../functions/services/billing_service';
import { settleDirectSepayTransfer, hashSecretSha256 } from '../../functions/services/seller_sepay_service';
import { encryptSupplierSecret, generateRandomHmacSecret } from '../../functions/services/supplier_connector_service';
import { handleSellerBillingRequest } from '../../functions/api/seller/billing/index';
import { handleBuyerBillingRequest } from '../../functions/api/billing/index';
import { onRequestPost as cronBillingSweepPost } from '../../functions/api/cron/billing-sweep';
import { onRequestPost as sellerSingleOrderPost } from '../../functions/api/seller-orders/index';
import { onRequestPost as sellerMultiOrderPost } from '../../functions/api/seller-orders/multi';
import { onRequestPost as sellerPayCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';
import { onRequestGet as syncLiteGet } from '../../functions/api/sync-lite';
import { handleAdminSellerSepayRequest } from '../../functions/api/admin/seller-sepay/index';
import { onRequestPost as aiGenerateImagePost } from '../../functions/api/admin/homepage-sections/ai-generate-image';
import { onRequestPost as aiSuggestPost } from '../../functions/api/admin/homepage-sections/ai-suggest';
import { onRequestPost as uploadHomepageImagePost } from '../../functions/api/admin/homepage-sections/upload-image';
import { verifyAdminAuth } from '../../functions/services/mission_service';
import fs from 'node:fs';
import path from 'node:path';

interface CheckResult {
  name: string;
  pass: boolean;
  actual: unknown;
  expected: unknown;
}

const results: CheckResult[] = [];
function check(name: string, actual: unknown, expected: unknown) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected);
  results.push({ name, pass, actual, expected });
}

async function mintEdgeSessionToken(userId: string, jwtSecret: string): Promise<string> {
  const timestamp = Date.now().toString(36);
  const random = 'd1b2c3d4e5f6';
  const payload = `${userId}.${timestamp}.${random}`;
  const data = new TextEncoder().encode(`${payload}:${jwtSecret}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const sig = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .substring(0, 16);
  return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;
}

function createSqliteD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      display_name TEXT NOT NULL DEFAULT '',
      email TEXT UNIQUE,
      password_hash TEXT,
      salt TEXT,
      role TEXT DEFAULT 'MEMBER',
      status TEXT DEFAULT 'ACTIVE',
      balance INTEGER DEFAULT 0,
      session_token TEXT,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, icon_url TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, actor_ip TEXT,
      action TEXT, target_id TEXT, severity TEXT, details TEXT, created_at TEXT
    );
  `);

  const normalizeBindings = (args: unknown[]) =>
    args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

  const db: any = {
    prepare(sql: string) {
      let bindings: unknown[] = [];
      return {
        bind(...args: unknown[]) {
          bindings = normalizeBindings(args);
          return this;
        },
        async run() {
          const stmt = sqlite.prepare(sql);
          const info = stmt.run(...(bindings as any[]));
          return {
            success: true,
            changes: Number(info.changes || 0),
            meta: { changes: Number(info.changes || 0), last_row_id: Number(info.lastInsertRowid || 0) },
          };
        },
        async first() {
          const stmt = sqlite.prepare(sql);
          return stmt.get(...(bindings as any[])) ?? null;
        },
        async all() {
          const stmt = sqlite.prepare(sql);
          return { success: true, results: stmt.all(...(bindings as any[])) };
        },
      };
    },
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  };
  return { sqlite, db };
}

async function main() {
  resetBillingSchemaReadyForTests();
  const { sqlite, db } = createSqliteD1Adapter();
  const jwtSecret = 'test_jwt_secret_key_for_billing_suite_123456';
  const codeKey = 'test_marketplace_code_aes256_secret_123456';
  const cronSecret = 'test_cron_secret_at_least_16_chars';

  let mockSepayStatementTx: any[] = [];
  const webhookCalls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
  const mockFetch: typeof fetch = (async (input: any, init?: any) => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    if (urlStr.startsWith('https://shop-service.example.com/webhook')) {
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      webhookCalls.push({
        url: urlStr,
        headers: (init?.headers as Record<string, string>) || {},
        body: parsedBody,
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (urlStr.includes('my.sepay.vn/userapi/transactions/list')) {
      return new Response(JSON.stringify({ status: 200, transactions: mockSepayStatementTx }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as any;

  const env: any = {
    DB: db,
    JWT_SECRET: jwtSecret,
    MARKETPLACE_CODE_KEY: codeKey,
    CRON_SECRET: cronSecret,
    ADMIN_SYNC_SECRET: 'test_admin_sync_secret_key_for_billing_1234',
    fetchImpl: mockFetch,
  };

  try {
    await ensureSchemaUpgrades(db);

    const now = new Date().toISOString();
    const ownerToken = await mintEdgeSessionToken('usr_owner', jwtSecret);
    const buyerToken = await mintEdgeSessionToken('usr_buyer', jwtSecret);

    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, created_at, updated_at) VALUES ('usr_owner', 'owner_shop', 'Owner Shop', 'owner@example.com', 'MEMBER', 'ACTIVE', 0, ?, ?, ?)`).run(ownerToken, now, now);
    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, created_at, updated_at) VALUES ('usr_buyer', 'buyer_vip', 'Buyer VIP', 'buyer@example.com', 'MEMBER', 'ACTIVE', 0, ?, ?, ?)`).run(buyerToken, now, now);
    sqlite.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at) VALUES ('sel_bill', 'usr_owner', 'Shop VPS Daily', 'shop-vps-daily', 'ACTIVE', ?, ?)`).run(now, now);
    sqlite.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity, billing_mode, billing_interval_hours, billing_unit_price_core, billing_grace_minutes, created_at, updated_at) VALUES ('prod_vps', 'sel_bill', 'software', 'Goi VPS 1 Ngay', '/logo.webp', 25000, 'APPROVED', 'physical', 99, 'PREPAID_CYCLE', 24, 25000, 30, ?, ?)`).run(now, now);
    sqlite.prepare(`INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, payment_channel, created_at, updated_at) VALUES ('ord_orig_1', 'ORD-ORIG-001', 'usr_buyer', 'sel_bill', 'prod_vps', 'Goi VPS 1 Ngay', 25000, 'PAID', 'DIRECT_SEPAY', ?, ?)`).run(now, now);

    // 1. Catalog epoch exclusions include billing & cron routes
    check(
      'catalog_epoch_excludes_billing_and_cron',
      !shouldBumpCatalogEpoch('/api/seller/billing/alert-settings', 'PUT') &&
        !shouldBumpCatalogEpoch('/api/billing/cycles/cyc_1/verify-sepay', 'POST') &&
        !shouldBumpCatalogEpoch('/api/cron/billing-sweep', 'POST'),
      true
    );

    // 2. Direct SePay mandatory check blocks daily billing product config until enabled
    const gatedFail = await validateProductBillingConfig(db, 'sel_bill', { billing_mode: 'PREPAID_CYCLE', billing_interval_hours: 24 }, 25000);
    check('direct_sepay_required_before_enabling_daily_billing', gatedFail.ok === false && gatedFail.code === 'DIRECT_SEPAY_REQUIRED_FOR_DAILY_BILLING', true);

    // Enable Direct SePay + Outbound HMAC Webhook on shop
    const whHash = await hashSecretSha256('wcg_shp_whk_test_0000000000000000000001');
    sqlite.prepare(`
      INSERT INTO seller_sepay_configs (
        seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder,
        payment_prefix, webhook_key_hash, webhook_key_prefix, created_at, updated_at
      ) VALUES ('sel_bill', 1, 0, 'MBBank', '0900000001', 'NGUYEN VAN A', 'SHP', ?, 'wcg_shp_whk_0001', ?, ?)
    `).run(whHash, now, now);

    const encHookSecret = await encryptSupplierSecret(generateRandomHmacSecret(), { MARKETPLACE_CODE_KEY: codeKey });
    // Start with default ['order.paid'] event (real Affiliate default!) to verify auto-upgrade to 'billing.*'
    sqlite.prepare(`
      INSERT INTO supplier_fulfillment_webhooks (
        id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at
      ) VALUES ('wh_shop_1', 'sel_bill', 'Shop VPS Cut Hook', 'https://shop-service.example.com/webhook', ?, 'whsec_test', '["order.paid"]', 1, 4000, 1, ?, ?)
    `).run(encHookSecret, now, now);

    const gatedPass = await validateProductBillingConfig(db, 'sel_bill', { billing_mode: 'PREPAID_CYCLE', billing_interval_hours: 24 }, 25000);
    check('direct_sepay_enabled_allows_daily_billing', gatedPass.ok && gatedPass.values?.billing_mode === 'PREPAID_CYCLE', true);

    // 3. Configure Shop alert preferences via HTTP PUT with selected webhook -> auto-subscribes 'billing.*' & receives test-alert
    const saveSettingsHttpRes = await handleSellerBillingRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/billing/alert-settings', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            channels: { inApp: true, chat: true, telegram: false, webhook: true },
            events: {
              payment_verified: true,
              payment_mismatch: true,
              cycle_expiring_soon: true,
              overdue_cut_required: true,
              sepay_gateway_issue: true,
            },
            webhook_ids: ['wh_shop_1'],
            telegram_bot_token: '123456789:sample_secret_bot_token_for_aes_test',
            default_grace_minutes: 30,
            default_remind_before_minutes: 120,
            postpaid_max_unpaid_cycles: 1,
          }),
        }),
        env,
      },
      ['alert-settings']
    );
    const saveSettingsJson: any = await saveSettingsHttpRes.json();
    const updatedHookRow = sqlite.prepare(`SELECT events_json FROM supplier_fulfillment_webhooks WHERE id = 'wh_shop_1'`).get() as any;
    const upgradedEvents = JSON.parse(updatedHookRow?.events_json || '[]');
    const testAlertHttpRes = await handleSellerBillingRequest(
      {
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/billing/test-alert', {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        }),
        env: { ...env },
      },
      ['test-alert']
    );
    // testAlertHttpRes uses global fetch unless dispatch uses env.fetchImpl -> verify handleSellerBillingRequest returns ok and webhook events upgraded
    const { dispatchBillingAlert } = await import('../../functions/services/billing_service');
    const directTestAlert = await dispatchBillingAlert(db, env, {
      sellerId: 'sel_bill',
      eventType: 'overdue_cut_required',
      webhookEventName: 'billing.test_alert',
      title: 'Test Hook',
      message: 'Ping billing hook',
      bypassEventToggle: true,
      bypassCooldown: true,
      fetchImpl: mockFetch,
    });
    check(
      'selected_order_paid_webhook_auto_upgraded_to_billing_and_dispatches_test',
      saveSettingsHttpRes.status === 200 &&
        testAlertHttpRes.status === 200 &&
        upgradedEvents.includes('order.paid') &&
        upgradedEvents.includes('billing.*') &&
        Array.isArray(saveSettingsJson?.webhooks) &&
        directTestAlert.sentChannels.includes('webhook') &&
        webhookCalls.some((w) => w.body?.event === 'billing.test_alert'),
      true
    );

    await enrollPaidOrderIntoDailyBillingIfApplicable(
      db,
      { id: 'ord_orig_1', order_code: 'ORD-ORIG-001', seller_id: 'sel_bill', buyer_member_id: 'usr_buyer', product_id: 'prod_vps', price_core: 25000 },
      'sepay_tx_init_1'
    );
    const subRow = sqlite.prepare(`SELECT * FROM seller_billing_subscriptions WHERE origin_order_id = 'ord_orig_1'`).get() as any;
    check('order_enrolled_creates_active_subscription_and_cycle_1_paid', Boolean(subRow?.id) && subRow.status === 'ACTIVE', true);

    // 4. Advance time into reminder window (+23h) -> sweeps & mints Cycle #2 + sends cycle_expiring_soon alert
    const subPeriodEndMs = Date.parse(subRow.current_period_end);
    const sweepRemind = await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: subPeriodEndMs - 60 * 60 * 1000 });
    const cyc2 = sqlite.prepare(`SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND cycle_no = 2`).get(subRow.id) as any;
    check(
      'reminder_window_mints_cycle_2_and_dispatches_due_soon_alert',
      sweepRemind.createdCycles === 1 &&
        sweepRemind.remindedCycles === 1 &&
        cyc2?.status === 'PENDING' &&
        String(cyc2?.invoice_memo_code).startsWith('SUB-QR-'),
      true
    );

    // 5. Underpaid transfer -> logged as UNDERPAID + payment_mismatch alert, cycle remains PENDING
    const cfgRow = sqlite.prepare(`SELECT * FROM seller_sepay_configs WHERE seller_id = 'sel_bill'`).get() as any;
    const underRes = await settleDirectSepayTransfer(db, env, cfgRow, {
      sellerId: 'sel_bill',
      sepayTxId: 'tx_under_1',
      gateway: 'MBBank',
      accountNumber: '0900000001',
      amount: 10000,
      content: `Chuyen tien ${cyc2.invoice_memo_code}`,
    });
    const cyc2AfterUnder = sqlite.prepare(`SELECT status FROM seller_billing_cycles WHERE id = ?`).get(cyc2.id) as any;
    check('underpaid_transfer_rejected_and_alerts_mismatch', underRes.status === 'UNDERPAID' && cyc2AfterUnder.status === 'PENDING', true);

    // 6. Full payment with bank dash-stripped memo (SUBQR...) -> verifies money straight to Shop bank, advances schedule, sends Webhook + Chat
    const compactMemo = String(cyc2.invoice_memo_code).replace(/-/g, '');
    const paidRes = await settleDirectSepayTransfer(db, env, cfgRow, {
      sellerId: 'sel_bill',
      sepayTxId: 'tx_ok_2',
      gateway: 'MBBank',
      accountNumber: '0900000001',
      amount: 25000,
      content: `TT ${compactMemo}`,
    });
    const cyc2AfterPay = sqlite.prepare(`SELECT status, matched_sepay_tx_id, period_end FROM seller_billing_cycles WHERE id = ?`).get(cyc2.id) as any;
    const subAfterPay2 = sqlite.prepare(`SELECT current_period_end, next_due_at FROM seller_billing_subscriptions WHERE id = ?`).get(subRow.id) as any;
    const verifiedHook = webhookCalls.find((w) => w.body?.event === 'billing.payment_verified');
    check(
      'direct_sepay_compact_memo_verifies_shop_receipt_and_advances_exact_one_period',
      paidRes.status === 'COMPLETED' &&
        cyc2AfterPay.status === 'PAID' &&
        cyc2AfterPay.matched_sepay_tx_id === 'tx_ok_2' &&
        subAfterPay2.current_period_end === cyc2AfterPay.period_end &&
        subAfterPay2.next_due_at === cyc2AfterPay.period_end &&
        Boolean(verifiedHook),
      true
    );

    // 7. Create Cycle #3 -> jump past due_at + grace_minutes -> fires CUT_SERVICE webhook & keeps origin order untouched
    const subAfterC2 = sqlite.prepare(`SELECT * FROM seller_billing_subscriptions WHERE id = ?`).get(subRow.id) as any;
    const c2EndMs = Date.parse(subAfterC2.current_period_end);
    await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: c2EndMs - 30 * 60 * 1000 });
    const cyc3 = sqlite.prepare(`SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND cycle_no = 3`).get(subRow.id) as any;

    const sweepOverdue = await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: c2EndMs + 45 * 60 * 1000 });
    const subOverdue = sqlite.prepare(`SELECT status FROM seller_billing_subscriptions WHERE id = ?`).get(subRow.id) as any;
    const origOrderIntact = sqlite.prepare(`SELECT status FROM seller_orders WHERE id = 'ord_orig_1'`).get() as any;
    const cutHook = webhookCalls.find((w) => w.body?.event === 'billing.cycle_overdue_cut_required');

    check(
      'overdue_fires_cut_webhook_while_preserving_original_order',
      sweepOverdue.overdueCutAlertsSent === 1 &&
        subOverdue.status === 'OVERDUE_CUT_REQUIRED' &&
        origOrderIntact.status === 'PAID' &&
        cutHook?.body?.data?.action === 'CUT_SERVICE',
      true
    );

    // 8. Shop acknowledges cut -> then buyer late-pays Cycle #3 -> fires billing.service_resumed & restores ACTIVE
    await acknowledgeShopCut(db, 'sel_bill', subRow.id, 'Da ngat VPS');
    const subAcked = sqlite.prepare(`SELECT status FROM seller_billing_subscriptions WHERE id = ?`).get(subRow.id) as any;
    await settleDirectSepayTransfer(db, env, cfgRow, {
      sellerId: 'sel_bill',
      sepayTxId: 'tx_late_resume_3',
      gateway: 'MBBank',
      accountNumber: '0900000001',
      amount: 25000,
      content: `Gia han ${cyc3.invoice_memo_code}`,
    });
    const subResumed = sqlite.prepare(`SELECT status FROM seller_billing_subscriptions WHERE id = ?`).get(subRow.id) as any;
    const resumeHook = webhookCalls.find((w) => w.body?.event === 'billing.service_resumed');
    check(
      'ack_cut_and_late_payment_resumes_service',
      subAcked.status === 'SHOP_CONFIRMED_CUT' && subResumed.status === 'ACTIVE' && Boolean(resumeHook),
      true
    );

    // 9. POSTPAID_DAILY model enrollment + Seller & Buyer HTTP endpoints + CRON Fail-Closed checks
    await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'POSTPAID_DAILY',
      intervalHours: 24,
      unitPriceCore: 15000,
      graceMinutes: 45,
      initialPeriodPaid: false,
    });

    const sellerOverviewRes = await handleSellerBillingRequest({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/billing/overview', {
        headers: { Authorization: `Bearer ${ownerToken}` },
      }),
      env,
    });
    const sellerOverviewJson: any = await sellerOverviewRes.json();

    const buyerSubsRes = await handleBuyerBillingRequest({
      request: new Request('https://universal-mall-shop.pages.dev/api/billing/my-subscriptions', {
        headers: { Authorization: `Bearer ${buyerToken}` },
      }),
      env,
    });
    const buyerSubsJson: any = await buyerSubsRes.json();

    const cronNoSecret = await cronBillingSweepPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', { method: 'POST' }),
      env: { DB: db, CRON_SECRET: 'short' },
    } as any);
    const cronWrongSecret = await cronBillingSweepPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong_cron_secret_123456' },
      }),
      env,
    } as any);
    const cronOk = await cronBillingSweepPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/cron/billing-sweep', {
        method: 'POST',
        headers: { Authorization: `Bearer ${cronSecret}` },
      }),
      env,
    } as any);

    const hasTelegramSecretLeaked = JSON.stringify(sellerOverviewJson).includes('sample_secret_bot_token');

    check(
      'seller_buyer_cron_endpoints_and_secret_masking',
      sellerOverviewRes.status === 200 &&
        sellerOverviewJson.subscriptions?.length === 2 &&
        sellerOverviewJson.settings?.has_telegram_bot_token === true &&
        !hasTelegramSecretLeaked &&
        buyerSubsRes.status === 200 &&
        buyerSubsJson.subscriptions?.some((s: any) => s.billing_mode === 'POSTPAID_DAILY' && s.current_cycle?.qr_url?.includes('SUB-QR-')) &&
        cronNoSecret.status === 503 &&
        cronWrongSecret.status === 401 &&
        cronOk.status === 200,
      true
    );

    // 10. POSTPAID_DAILY multi-cycle (Cycle #1 PAID on checkout, Cycle #2 due at Day 2 + max_unpaid_cycles = 2)
    await updateSellerBillingAlertSettings(db, env, 'sel_bill', { postpaid_max_unpaid_cycles: 2, default_grace_minutes: 30, default_remind_before_minutes: 120 });
    const postpaidSub = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'POSTPAID_DAILY',
      intervalHours: 24,
      unitPriceCore: 20000,
      graceMinutes: 30,
      initialPeriodPaid: true,
      sepayTxId: 'sepay_init_postpaid',
    });
    const ppC1 = sqlite.prepare(`SELECT status FROM seller_billing_cycles WHERE id = ?`).get(postpaidSub.cycleId) as any;
    const ppRow0 = sqlite.prepare(`SELECT * FROM seller_billing_subscriptions WHERE id = ?`).get(postpaidSub.subscriptionId) as any;
    const ppDay1EndMs = Date.parse(ppRow0.current_period_end);

    // At Day 1 + 1h -> Day 2 starts: mints Cycle #2 with due_at = Day 2 end, status stays ACTIVE (no false cut!)
    await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: ppDay1EndMs + 60 * 60 * 1000 });
    const ppC2 = sqlite.prepare(`SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND cycle_no = 2`).get(postpaidSub.subscriptionId) as any;
    const ppAfterMintC2 = sqlite.prepare(`SELECT status, next_due_at FROM seller_billing_subscriptions WHERE id = ?`).get(postpaidSub.subscriptionId) as any;

    // Past Day 2 end + grace (Cycle #2 unpaid = 1 < max 2) -> soft EXPIRING_SOON, no OVERDUE_CUT_REQUIRED yet
    const ppDay2EndMs = Date.parse(ppC2.due_at);
    await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: ppDay2EndMs + 45 * 60 * 1000 });
    const ppAfter1Overdue = sqlite.prepare(`SELECT status FROM seller_billing_subscriptions WHERE id = ?`).get(postpaidSub.subscriptionId) as any;

    // Mint Cycle #3 & miss Day 3 + grace -> unpaid = 2 >= max 2 -> NOW triggers OVERDUE_CUT_REQUIRED
    await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: ppDay2EndMs + 23 * 3600 * 1000 });
    const ppC3 = sqlite.prepare(`SELECT * FROM seller_billing_cycles WHERE subscription_id = ? AND cycle_no = 3`).get(postpaidSub.subscriptionId) as any;
    const ppDay3EndMs = Date.parse(ppC3.due_at);
    await evaluateAndSweepBillingState(db, env, { sellerId: 'sel_bill', nowMs: ppDay3EndMs + 45 * 60 * 1000 });
    const ppAfter2Overdue = sqlite.prepare(`SELECT status FROM seller_billing_subscriptions WHERE id = ?`).get(postpaidSub.subscriptionId) as any;

    check(
      'postpaid_daily_avoids_day1_double_charge_and_enforces_max_unpaid_cycles',
      ppC1?.status === 'PAID' &&
        ppC2?.status === 'PENDING' &&
        ppAfterMintC2?.status === 'ACTIVE' &&
        ppAfter1Overdue?.status === 'EXPIRING_SOON' &&
        ppC3?.cycle_no === 3 &&
        ppAfter2Overdue?.status === 'OVERDUE_CUT_REQUIRED',
      true
    );

    // 11. MANUAL_SERVICE daily product through POST /api/seller-orders AND POST /api/seller-orders/multi + /pay-core
    sqlite.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', ?)`).run(now);
    sqlite.prepare(`UPDATE members SET balance = 500000 WHERE id = 'usr_buyer'`).run();
    sqlite.prepare(`INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode, stock_quantity, billing_mode, billing_interval_hours, billing_unit_price_core, billing_grace_minutes, created_at, updated_at) VALUES ('prod_manual_daily', 'sel_bill', 'software', 'Thue Tai Khoan Theo Ngay', '/logo.webp', 30000, 'APPROVED', 'digital', 'MANUAL_SERVICE', 10, 'PREPAID_CYCLE', 24, 30000, 30, ?, ?)`).run(now, now);

    const pendingBg: Promise<any>[] = [];
    const singleOrderRes = await sellerSingleOrderPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders', {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: 'prod_manual_daily' }),
      }),
      env,
      waitUntil: (p: Promise<any>) => pendingBg.push(p),
    } as any);
    await Promise.allSettled(pendingBg);
    const singleOrderJson: any = await singleOrderRes.json();
    const subFromSingle = sqlite.prepare(`SELECT * FROM seller_billing_subscriptions WHERE origin_order_id = ?`).get(singleOrderJson?.order?.id) as any;

    const multiOrderRes = await sellerMultiOrderPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi', {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ product_id: 'prod_manual_daily', quantity: 1 }] }),
      }),
      env,
    } as any);
    const multiOrderJson: any = await multiOrderRes.json();
    const payCoreRes = await sellerPayCorePost({
      params: { id: multiOrderJson?.parent_order?.id },
      request: new Request(`https://universal-mall-shop.pages.dev/api/seller-orders/multi/${multiOrderJson?.parent_order?.id}/pay-core`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerToken}` },
      }),
      env,
    } as any);
    const payCoreJson: any = await payCoreRes.json();
    const multiChildId = multiOrderJson?.child_orders?.[0]?.id;
    const multiOrderRow = sqlite.prepare(`SELECT status, pending_manual_code FROM seller_orders WHERE id = ?`).get(multiChildId) as any;
    const subFromMulti = sqlite.prepare(`SELECT * FROM seller_billing_subscriptions WHERE origin_order_id = ?`).get(multiChildId) as any;

    check(
      'manual_service_daily_product_supported_across_single_and_multi_core_orders',
      singleOrderRes.status === 201 &&
        Boolean(subFromSingle?.id) &&
        multiOrderRes.status === 200 &&
        payCoreRes.status === 200 &&
        payCoreJson?.success === true &&
        multiOrderRow?.status === 'PAID' &&
        Number(multiOrderRow?.pending_manual_code || 0) === 0 &&
        Boolean(subFromMulti?.id),
      true
    );

    // 12. loadAllStoreProductsD1 & /api/sync-lite project billing_* fields cleanly
    const projectedProducts = await loadAllStoreProductsD1(db);
    const projectedManual = projectedProducts.find((p: any) => p.id === 'prod_manual_daily');
    const syncLiteRes = await syncLiteGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite?nocache=1'),
      env,
    } as any);
    const syncLiteJson: any = await syncLiteRes.json();
    const syncLiteManual = (syncLiteJson?.storeProducts || []).find((p: any) => p.id === 'prod_manual_daily');
    check(
      'load_all_store_products_d1_projects_billing_fields',
      projectedManual?.billing_mode === 'PREPAID_CYCLE' &&
        Number(projectedManual?.billing_interval_hours) === 24 &&
        Number(projectedManual?.billing_unit_price_core) === 30000 &&
        Number(projectedManual?.billing_grace_minutes) === 30 &&
        syncLiteRes.status === 200 &&
        syncLiteManual?.billing_mode === 'PREPAID_CYCLE' &&
        Number(syncLiteManual?.billing_interval_hours) === 24 &&
        Number(syncLiteManual?.billing_unit_price_core) === 30000 &&
        Number(syncLiteManual?.billing_grace_minutes) === 30,
      true
    );

    // 13. Outgoing SePay statement item (transferType: 'out') must be ignored by verify-sepay API
    const encSepayTok = await import('../../functions/services/seller_sepay_service').then((m) =>
      m.encryptSellerSepayToken('sepay_ro_token_123456', codeKey)
    );
    sqlite.prepare(`UPDATE seller_sepay_configs SET api_token_encrypted = ? WHERE seller_id = 'sel_bill'`).run(encSepayTok);
    const buyerNextRes = await handleBuyerBillingRequest(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/billing/subscriptions/${subFromMulti.id}/next-cycle`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerToken}` },
        }),
        env,
      },
      ['subscriptions', subFromMulti.id, 'next-cycle']
    );
    const buyerNextJson: any = await buyerNextRes.json();
    const buyerNextIdemRes = await handleBuyerBillingRequest(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/billing/subscriptions/${subFromMulti.id}/next-cycle`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerToken}` },
        }),
        env,
      },
      ['subscriptions', subFromMulti.id, 'next-cycle']
    );
    const buyerNextIdemJson: any = await buyerNextIdemRes.json();

    mockSepayStatementTx = [
      {
        id: 'tx_out_ignored',
        gateway: 'MBBank',
        account_number: '0900000001',
        amount_in: 0,
        transferAmount: 30000,
        transferType: 'out',
        transaction_content: buyerNextJson?.cycle?.invoice_memo_code || 'SUB-QR-OUT',
      },
    ];
    const verifyOutRes = await handleBuyerBillingRequest(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/billing/cycles/${buyerNextJson?.cycle?.id}/verify-sepay`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerToken}` },
        }),
        env,
      },
      ['cycles', buyerNextJson?.cycle?.id, 'verify-sepay']
    );
    const verifyOutJson: any = await verifyOutRes.json();

    check(
      'buyer_next_cycle_idempotent_and_sepay_verify_ignores_outgoing_tx',
      buyerNextRes.status === 200 &&
        buyerNextJson?.created === true &&
        String(buyerNextJson?.cycle?.invoice_memo_code || '').startsWith('SUB-QR-') &&
        buyerNextIdemRes.status === 200 &&
        buyerNextIdemJson?.created === false &&
        buyerNextIdemJson?.cycle?.id === buyerNextJson?.cycle?.id &&
        verifyOutRes.status === 200 &&
        verifyOutJson?.checked === true &&
        verifyOutJson?.matched === false,
      true
    );

    // 14. Admin /api/admin/seller-sepay/billing auth guard (401 for unauth & normal MEMBER), KPI, filters & manual sweep
    const superAdminToken = await mintEdgeSessionToken('usr_superadmin_bill', jwtSecret);
    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, created_at, updated_at) VALUES ('usr_superadmin_bill', 'super_admin_bill', 'Super Admin', 'sa_bill@example.com', 'SUPER_ADMIN', 'ACTIVE', 0, ?, ?, ?)`).run(superAdminToken, now, now);

    const adminUnauthRes = await handleAdminSellerSepayRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing'),
        env,
      },
      ['billing']
    );
    const memberForbiddenRes = await handleAdminSellerSepayRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', {
          headers: { Authorization: `Bearer ${buyerToken}` },
        }),
        env,
      },
      ['billing']
    );
    const adminBillingRes = await handleAdminSellerSepayRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing?status=all&q=Shop%20VPS', {
          headers: { Authorization: `Bearer ${superAdminToken}` },
        }),
        env,
      },
      ['billing']
    );
    const adminBillingJson: any = await adminBillingRes.json();
    const adminSweepRes = await handleAdminSellerSepayRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/sweep', {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}` },
        }),
        env,
      },
      ['billing', 'sweep']
    );
    const adminSweepJson: any = await adminSweepRes.json();

    check(
      'admin_billing_overview_auth_guard_filters_and_manual_sweep',
      adminUnauthRes.status === 401 &&
        memberForbiddenRes.status === 401 &&
        adminBillingRes.status === 200 &&
        adminBillingJson?.success === true &&
        Number(adminBillingJson?.kpi?.totalSubscriptions || 0) >= 4 &&
        Number(adminBillingJson?.kpi?.paidRevenueVnd || 0) > 0 &&
        Array.isArray(adminBillingJson?.alerts) &&
        adminSweepRes.status === 200 &&
        adminSweepJson?.success === true &&
        !shouldBumpCatalogEpoch('/api/admin/seller-sepay/billing/sweep', 'POST'),
      true
    );

    // 15. Admin pause & resume subscription preserves original seller_orders
    const adminPauseRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${subFromMulti.id}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED', note: 'Admin review' }),
        }),
        env,
      },
      ['billing', 'subscriptions', subFromMulti.id, 'status']
    );
    const adminPauseJson: any = await adminPauseRes.json();
    const adminResumeRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${subFromMulti.id}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'ACTIVE', note: 'Verified OK' }),
        }),
        env,
      },
      ['billing', 'subscriptions', subFromMulti.id, 'status']
    );
    const adminResumeJson: any = await adminResumeRes.json();
    const multiOrigOrderCheck = sqlite.prepare(`SELECT status FROM seller_orders WHERE id = ?`).get(multiChildId) as any;

    check(
      'admin_pause_and_resume_subscription_preserves_original_order',
      adminPauseRes.status === 200 &&
        adminPauseJson?.subscription?.status === 'PAUSED' &&
        adminResumeRes.status === 200 &&
        adminResumeJson?.subscription?.status === 'ACTIVE' &&
        multiOrigOrderCheck?.status === 'PAID',
      true
    );

    // 16. Group 2: Default ["order.paid"] webhook auto-upgrades to include "billing.*" even without saving #/billing settings,
    // while custom non-default webhook lists without "billing.*" are respected
    const autoHookId = 'wh_auto_default_billing';
    const customHookSeller = 'seller_custom_hook_respect';
    const customHookId = 'wh_custom_only_refund';
    const hmacSecretEnc = await encryptSupplierSecret(generateRandomHmacSecret(), env);

    sqlite
      .prepare(
        `INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at)
         VALUES ('m_custom_hk', 'customhk', 'Custom HK', 'customhk@example.com', 'MEMBER', 'ACTIVE', 0, datetime('now'), datetime('now'))`
      )
      .run();
    sqlite
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at)
         VALUES (?, 'm_custom_hk', 'Custom Hook Shop', 'custom-hook-shop', 'ACTIVE', datetime('now'), datetime('now'))`
      )
      .run(customHookSeller);
    sqlite
      .prepare(
        `INSERT INTO seller_sepay_configs (seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder, payment_prefix, webhook_key_hash, webhook_key_prefix, created_at, updated_at)
         VALUES (?, 1, 0, 'MBBank', '88889999', 'CUSTOM SHOP', 'SHP', 'hash_custom', 'wcg_shp_cust', datetime('now'), datetime('now'))`
      )
      .run(customHookSeller);

    sqlite
      .prepare(
        `INSERT INTO supplier_fulfillment_webhooks (id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at)
         VALUES (?, 'sel_bill', 'Affiliate Default Hook', 'https://shop-auto.example.com/hook', ?, 'whsec_aa', '["order.paid"]', 1, 4000, 1, datetime('now'), datetime('now'))`
      )
      .run(autoHookId, hmacSecretEnc);

    sqlite
      .prepare(
        `INSERT INTO supplier_fulfillment_webhooks (id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at)
         VALUES (?, ?, 'Custom Multi Events', 'https://shop-custom.example.com/hook', ?, 'whsec_cc', '["order.paid","order.refunded"]', 1, 4000, 1, datetime('now'), datetime('now'))`
      )
      .run(customHookId, customHookSeller, hmacSecretEnc);

    // Temporarily delete sel_bill settings row so it simulates a shop that NEVER saved #/billing settings
    sqlite.prepare(`DELETE FROM seller_billing_alert_settings WHERE seller_id = 'sel_bill'`).run();
    sqlite.prepare(`UPDATE supplier_fulfillment_webhooks SET is_active = 0 WHERE id = 'wh_shop_1'`).run();

    const prodCfgAutoRes = await validateProductBillingConfig(db, 'sel_bill', {
      billing_mode: 'POSTPAID_DAILY',
      billing_interval_hours: 24,
      billing_unit_price_core: 25000,
    }, 25000);
    const autoHookAfterProductSave = sqlite
      .prepare(`SELECT events_json FROM supplier_fulfillment_webhooks WHERE id = ?`)
      .get(autoHookId) as any;

    // Revert autoHookId back to raw ['order.paid'] and verify dispatchBillingAlert ALSO upgrades default hook & dispatches webhook
    sqlite.prepare(`UPDATE supplier_fulfillment_webhooks SET events_json = '["order.paid"]' WHERE id = ?`).run(autoHookId);
    const dispatchedAutoUrls: string[] = [];
    const dispatchAutoRes = await dispatchBillingAlert(db, env, {
      sellerId: 'sel_bill',
      subscriptionId: subFromMulti.id,
      eventType: 'overdue_cut_required',
      webhookEventName: 'billing.cycle_overdue_cut_required',
      title: 'Test auto-upgrade webhook on cut',
      message: 'Should auto-upgrade default order.paid webhook',
      bypassCooldown: true,
      fetchImpl: (async (url: string) => {
        dispatchedAutoUrls.push(String(url));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }) as any,
    });

    await validateProductBillingConfig(db, customHookSeller, {
      billing_mode: 'POSTPAID_DAILY',
      billing_interval_hours: 24,
      billing_unit_price_core: 25000,
    }, 25000);
    const customHookRow = sqlite
      .prepare(`SELECT events_json FROM supplier_fulfillment_webhooks WHERE id = ?`)
      .get(customHookId) as any;

    // Restore original settings & webhook state on sel_bill
    sqlite.prepare(`UPDATE supplier_fulfillment_webhooks SET is_active = 1 WHERE id = 'wh_shop_1'`).run();
    sqlite.prepare(`UPDATE supplier_fulfillment_webhooks SET is_active = 0 WHERE id = ?`).run(autoHookId);
    await updateSellerBillingAlertSettings(db, env, 'sel_bill', {
      channels: { inApp: true, chat: true, telegram: false, webhook: true },
      webhook_ids: ['wh_shop_1'],
      postpaid_max_unpaid_cycles: 1,
    });

    check(
      'default_order_paid_webhook_auto_upgrades_while_custom_preserved',
      prodCfgAutoRes.ok === true &&
        String(autoHookAfterProductSave?.events_json || '').includes('billing.*') &&
        dispatchAutoRes.sentChannels.includes('webhook') &&
        dispatchedAutoUrls.includes('https://shop-auto.example.com/hook') &&
        customHookRow?.events_json === '["order.paid","order.refunded"]',
      true
    );

    // 17. Group 3: Resume must fail 409 on ACTIVE / EXPIRING_SOON / CANCELLED and preserve future due dates on PAUSED
    const activeResumeSub = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'PREPAID_CYCLE',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    const activeSubBefore = sqlite
      .prepare(`SELECT status, next_due_at FROM seller_billing_subscriptions WHERE id = ?`)
      .get(activeResumeSub.subscriptionId) as any;

    const resumeActiveHttp = await handleSellerBillingRequest(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller/billing/subscriptions/${activeResumeSub.subscriptionId}/resume`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({}),
        }),
        env,
      },
      ['subscriptions', activeResumeSub.subscriptionId, 'resume']
    );
    const activeSubAfter = sqlite
      .prepare(`SELECT status, next_due_at FROM seller_billing_subscriptions WHERE id = ?`)
      .get(activeResumeSub.subscriptionId) as any;

    sqlite.prepare(`UPDATE seller_billing_subscriptions SET status = 'EXPIRING_SOON' WHERE id = ?`).run(activeResumeSub.subscriptionId);
    const resumeExpiringRes = await resumeSellerBillingSubscription(db, 'sel_bill', activeResumeSub.subscriptionId);

    sqlite.prepare(`UPDATE seller_billing_subscriptions SET status = 'CANCELLED' WHERE id = ?`).run(activeResumeSub.subscriptionId);
    const resumeCancelledRes = await resumeSellerBillingSubscription(db, 'sel_bill', activeResumeSub.subscriptionId);

    // Pause with next_due_at still in future -> resume keeps remaining paid time intact
    sqlite.prepare(`UPDATE seller_billing_subscriptions SET status = 'PAUSED' WHERE id = ?`).run(activeResumeSub.subscriptionId);
    const resumePausedRes = await resumeSellerBillingSubscription(db, 'sel_bill', activeResumeSub.subscriptionId);

    // Cut state with OVERDUE cycle -> resume marks OVERDUE as WAIVED and activates cleanly
    sqlite.prepare(`UPDATE seller_billing_subscriptions SET status = 'SHOP_CONFIRMED_CUT', next_due_at = datetime('now', '-2 hours') WHERE id = ?`).run(activeResumeSub.subscriptionId);
    sqlite
      .prepare(
        `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
         VALUES ('cyc_overdue_res_t', ?, 'sel_bill', 'usr_buyer', 2, 25000, 'SUB-QR-RES002', datetime('now', '-26 hours'), datetime('now', '-2 hours'), datetime('now', '-2 hours'), 'OVERDUE')`
      )
      .run(activeResumeSub.subscriptionId);
    const resumeCutRes = await resumeSellerBillingSubscription(db, 'sel_bill', activeResumeSub.subscriptionId);
    const waivedCheck = sqlite.prepare(`SELECT status FROM seller_billing_cycles WHERE id = 'cyc_overdue_res_t'`).get() as any;

    check(
      'resume_blocks_active_expiring_cancelled_and_preserves_paused_due_date',
      resumeActiveHttp.status === 409 &&
        activeSubAfter?.next_due_at === activeSubBefore?.next_due_at &&
        resumeExpiringRes.httpStatus === 409 &&
        resumeCancelledRes.httpStatus === 409 &&
        resumePausedRes.httpStatus === 200 &&
        resumePausedRes.next_due_at === activeSubBefore?.next_due_at &&
        resumeCutRes.httpStatus === 200 &&
        waivedCheck?.status === 'WAIVED',
      true
    );

    // 18. Group 4: SQLite UNIQUE indexes (sub+cycle_no, single PENDING) + concurrent next-cycle idempotency + global sweep lock
    const concSub = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'PREPAID_CYCLE',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    let dupCycleNoBlocked = false;
    try {
      sqlite
        .prepare(
          `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
           VALUES ('cyc_dup_no', ?, 'sel_bill', 'usr_buyer', 1, 25000, 'SUB-QR-DUP001', datetime('now'), datetime('now', '+24 hours'), datetime('now', '+24 hours'), 'PENDING')`
        )
        .run(concSub.subscriptionId);
    } catch {
      dupCycleNoBlocked = true;
    }

    const [man1, man2] = await Promise.all([
      createManualNextCycleForSubscription(db, concSub.subscriptionId, 'usr_buyer'),
      createManualNextCycleForSubscription(db, concSub.subscriptionId, 'usr_buyer'),
    ]);
    let dupPendingBlocked = false;
    try {
      sqlite
        .prepare(
          `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
           VALUES ('cyc_dup_pend', ?, 'sel_bill', 'usr_buyer', 99, 25000, 'SUB-QR-DUP099', datetime('now'), datetime('now', '+24 hours'), datetime('now', '+24 hours'), 'PENDING')`
        )
        .run(concSub.subscriptionId);
    } catch {
      dupPendingBlocked = true;
    }
    const concPendingCount = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM seller_billing_cycles WHERE subscription_id = ? AND status = 'PENDING'`)
      .get(concSub.subscriptionId) as any;

    const lockHeld = await acquireBillingSweepLock(db, 'global_billing_sweep', 60);
    const sweepWhileLocked = await evaluateAndSweepBillingState(db, env);
    await releaseBillingSweepLock(db, 'global_billing_sweep', lockHeld.ownerToken);
    const lockAfterRelease = await acquireBillingSweepLock(db, 'global_billing_sweep', 60);
    await releaseBillingSweepLock(db, 'global_billing_sweep', lockAfterRelease.ownerToken);

    check(
      'unique_cycle_constraints_and_sweep_lock_prevent_duplicates',
      dupCycleNoBlocked === true &&
        dupPendingBlocked === true &&
        man1.ok === true &&
        man2.ok === true &&
        man1.cycle?.id === man2.cycle?.id &&
        Number(concPendingCount?.cnt) === 1 &&
        lockHeld.acquired === true &&
        sweepWhileLocked.skippedBecauseLocked === true &&
        lockAfterRelease.acquired === true,
      true
    );

    // 19. Late payment of older cycle memo must NOT push next_due_at past newer PENDING/OVERDUE cycle or falsely emit service_resumed
    const lateSub = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'PREPAID_CYCLE',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    const tPast1 = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
    const tPast2 = new Date(Date.now() - 6 * 3600 * 1000).toISOString();
    const tFuture2 = new Date(Date.now() + 18 * 3600 * 1000).toISOString();

    sqlite.prepare(`DELETE FROM seller_billing_cycles WHERE subscription_id = ?`).run(lateSub.subscriptionId);
    sqlite
      .prepare(
        `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
         VALUES ('cyc_late_old_1', ?, 'sel_bill', 'usr_buyer', 1, 25000, 'SUB-QR-LATE01', ?, ?, ?, 'OVERDUE')`
      )
      .run(lateSub.subscriptionId, tPast1, tPast2, tPast2);
    sqlite
      .prepare(
        `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
         VALUES ('cyc_late_new_2', ?, 'sel_bill', 'usr_buyer', 2, 25000, 'SUB-QR-LATE02', ?, ?, ?, 'PENDING')`
      )
      .run(lateSub.subscriptionId, tPast2, tFuture2, tFuture2);
    sqlite
      .prepare(`UPDATE seller_billing_subscriptions SET status = 'OVERDUE_CUT_REQUIRED', current_period_start = ?, current_period_end = ?, next_due_at = ? WHERE id = ?`)
      .run(tPast2, tFuture2, tFuture2, lateSub.subscriptionId);

    await settleDirectSepayTransfer(db, env, cfgRow, {
      sellerId: 'sel_bill',
      sepayTxId: 'sepay_tx_late_old_01',
      gateway: 'MBBank',
      accountNumber: '0900000001',
      amount: 25000,
      content: 'Tra bu SUB-QR-LATE01',
    });
    const lateSubAfter1 = sqlite
      .prepare(`SELECT status, next_due_at FROM seller_billing_subscriptions WHERE id = ?`)
      .get(lateSub.subscriptionId) as any;

    // Also test POSTPAID with 2 OVERDUE cycles: paying older #1 keeps OVERDUE_CUT_REQUIRED & keeps #2 due_at
    const latePostSub = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'POSTPAID_DAILY',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    sqlite.prepare(`DELETE FROM seller_billing_cycles WHERE subscription_id = ?`).run(latePostSub.subscriptionId);
    sqlite
      .prepare(
        `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
         VALUES ('cyc_post_old_1', ?, 'sel_bill', 'usr_buyer', 1, 25000, 'SUB-QR-POSTL1', ?, ?, ?, 'OVERDUE')`
      )
      .run(latePostSub.subscriptionId, tPast1, tPast2, tPast2);
    sqlite
      .prepare(
        `INSERT INTO seller_billing_cycles (id, subscription_id, seller_id, buyer_member_id, cycle_no, amount_vnd, invoice_memo_code, period_start, period_end, due_at, status)
         VALUES ('cyc_post_old_2', ?, 'sel_bill', 'usr_buyer', 2, 25000, 'SUB-QR-POSTL2', ?, ?, ?, 'OVERDUE')`
      )
      .run(latePostSub.subscriptionId, tPast2, tFuture2, tFuture2);
    sqlite
      .prepare(`UPDATE seller_billing_subscriptions SET status = 'OVERDUE_CUT_REQUIRED', current_period_start = ?, current_period_end = ?, next_due_at = ? WHERE id = ?`)
      .run(tPast2, tFuture2, tFuture2, latePostSub.subscriptionId);

    const resumedAlertsBefore = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM seller_billing_alert_logs WHERE subscription_id = ? AND event_type = 'service_resumed'`)
      .get(latePostSub.subscriptionId) as any;
    await settleDirectSepayTransfer(db, env, cfgRow, {
      sellerId: 'sel_bill',
      sepayTxId: 'sepay_tx_post_late_01',
      gateway: 'MBBank',
      accountNumber: '0900000001',
      amount: 25000,
      content: 'Tra muon SUB-QR-POSTL1',
    });
    const latePostAfter = sqlite
      .prepare(`SELECT status, next_due_at FROM seller_billing_subscriptions WHERE id = ?`)
      .get(latePostSub.subscriptionId) as any;
    const resumedAlertsAfter = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM seller_billing_alert_logs WHERE subscription_id = ? AND event_type = 'service_resumed'`)
      .get(latePostSub.subscriptionId) as any;

    check(
      'late_payment_old_memo_keeps_newer_cycle_due_at_and_blocks_false_resume',
      lateSubAfter1?.next_due_at === tFuture2 &&
        lateSubAfter1?.status === 'ACTIVE' &&
        latePostAfter?.next_due_at === tFuture2 &&
        latePostAfter?.status === 'OVERDUE_CUT_REQUIRED' &&
        Number(resumedAlertsAfter?.cnt || 0) === Number(resumedAlertsBefore?.cnt || 0),
      true
    );

    // 22. Group 1 — Regular ADMIN JWT & under-scoped API key get 403 on SELLER_SEPAY_MANAGE endpoints, while SUPER_ADMIN JWT & scoped API key get 200 (and operational ADMIN routes remain accessible)
    const regularAdminToken = await mintEdgeSessionToken('usr_admin_regular_bill', jwtSecret);
    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, created_at, updated_at) VALUES ('usr_admin_regular_bill', 'admin_reg_bill', 'Regular Admin', 'reg_admin_bill@example.com', 'ADMIN', 'ACTIVE', 0, ?, ?, ?)`).run(regularAdminToken, now, now);

    const apiKeyGoodRaw = `tok_test_${crypto.randomUUID().replace(/-/g, '')}`;
    const apiKeyBadRaw = `tok_test_${crypto.randomUUID().replace(/-/g, '')}`;
    const apiKeyGoodHash = await hashSecretSha256(apiKeyGoodRaw);
    const apiKeyBadHash = await hashSecretSha256(apiKeyBadRaw);
    sqlite.prepare(`INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active, created_at) VALUES ('key_bill_ok', 'Sepay Manager Key', ?, 'tok_test_good', 'SELLER_SEPAY_MANAGE', 1, ?)`).run(apiKeyGoodHash, now);
    sqlite.prepare(`INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active, created_at) VALUES ('key_bill_no', 'Games Only Key', ?, 'tok_test_bad', 'GAMES_FULL', 1, ?)`).run(apiKeyBadHash, now);

    const regAdminGetRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', { headers: { Authorization: `Bearer ${regularAdminToken}` } }), env },
      ['billing']
    );
    const regAdminSweepRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/sweep', { method: 'POST', headers: { Authorization: `Bearer ${regularAdminToken}` } }), env },
      ['billing', 'sweep']
    );
    const regAdminStatusRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${lateSub.subscriptionId}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${regularAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED' }),
        }),
        env,
      },
      ['billing', 'subscriptions', lateSub.subscriptionId, 'status']
    );

    const badKeyGetRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', { headers: { 'X-Api-Key': apiKeyBadRaw } }), env },
      ['billing']
    );
    const badKeySweepRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/sweep', { method: 'POST', headers: { 'X-Api-Key': apiKeyBadRaw } }), env },
      ['billing', 'sweep']
    );
    const badKeyStatusRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${lateSub.subscriptionId}/status`, {
          method: 'POST',
          headers: { 'X-Api-Key': apiKeyBadRaw, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED' }),
        }),
        env,
      },
      ['billing', 'subscriptions', lateSub.subscriptionId, 'status']
    );

    const goodKeyGetRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', { headers: { 'X-Api-Key': apiKeyGoodRaw } }), env },
      ['billing']
    );
    const goodKeySweepRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/sweep', { method: 'POST', headers: { 'X-Api-Key': apiKeyGoodRaw } }), env },
      ['billing', 'sweep']
    );
    const regAdminOpAuth = await verifyAdminAuth(
      new Request('https://admin-universal-mall.pages.dev/api/admin/free-codes', { headers: { Authorization: `Bearer ${regularAdminToken}` } }),
      env as any,
      'GAMES_FULL'
    );
    const regAdminSensitiveAuth = await verifyAdminAuth(
      new Request('https://admin-universal-mall.pages.dev/api/admin/settings', { headers: { Authorization: `Bearer ${regularAdminToken}` } }),
      env as any,
      'SYSTEM_SETTINGS_FULL'
    );

    check(
      'admin_billing_jwt_role_and_api_key_scope_gating',
      regAdminGetRes.status === 403 &&
        regAdminSweepRes.status === 403 &&
        regAdminStatusRes.status === 403 &&
        badKeyGetRes.status === 403 &&
        badKeySweepRes.status === 403 &&
        badKeyStatusRes.status === 403 &&
        goodKeyGetRes.status === 200 &&
        goodKeySweepRes.status === 200 &&
        adminBillingRes.status === 200 &&
        regAdminOpAuth.authorized === true &&
        regAdminSensitiveAuth.authorized === false &&
        regAdminSensitiveAuth.statusCode === 403,
      true
    );

    // 23. Group 2 — Subscription status state machine: CANCELLED terminal, PAUSED->ACTIVE clears shop_cut_acknowledged_at, seller ack-cut restricted to OVERDUE_CUT_REQUIRED + UI guards
    const smSubCancel = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'PREPAID_CYCLE',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    const toCancelRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${smSubCancel.subscriptionId}/status`, {
          method: 'POST',
          headers: { 'X-Api-Key': apiKeyGoodRaw, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'CANCELLED', note: 'Close permanently' }),
        }),
        env,
      },
      ['billing', 'subscriptions', smSubCancel.subscriptionId, 'status']
    );
    const cancelToActiveRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${smSubCancel.subscriptionId}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'ACTIVE', note: 'Try resurrect' }),
        }),
        env,
      },
      ['billing', 'subscriptions', smSubCancel.subscriptionId, 'status']
    );
    const cancelToPausedRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${smSubCancel.subscriptionId}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED' }),
        }),
        env,
      },
      ['billing', 'subscriptions', smSubCancel.subscriptionId, 'status']
    );
    const smSubCancelRow = sqlite.prepare(`SELECT status, shop_note FROM seller_billing_subscriptions WHERE id = ?`).get(smSubCancel.subscriptionId) as any;

    const smSubAck = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_bill',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_vps',
      billingMode: 'PREPAID_CYCLE',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    const ackActiveRes = await handleSellerBillingRequest(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller/billing/subscriptions/${smSubAck.subscriptionId}/ack-cut`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: 'Should reject on ACTIVE' }),
        }),
        env,
      },
      ['subscriptions', smSubAck.subscriptionId, 'ack-cut']
    );
    const smSubAfterBadAck = sqlite.prepare(`SELECT status, shop_cut_acknowledged_at FROM seller_billing_subscriptions WHERE id = ?`).get(smSubAck.subscriptionId) as any;

    sqlite.prepare(`UPDATE seller_billing_subscriptions SET status = 'OVERDUE_CUT_REQUIRED' WHERE id = ?`).run(smSubAck.subscriptionId);
    const ackOverdueRes = await handleSellerBillingRequest(
      {
        request: new Request(`https://universal-mall-shop.pages.dev/api/seller/billing/subscriptions/${smSubAck.subscriptionId}/ack-cut`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ note: 'Cut confirmed' }),
        }),
        env,
      },
      ['subscriptions', smSubAck.subscriptionId, 'ack-cut']
    );
    const smSubAfterGoodAck = sqlite.prepare(`SELECT status, shop_cut_acknowledged_at FROM seller_billing_subscriptions WHERE id = ?`).get(smSubAck.subscriptionId) as any;

    const cutToPausedRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${smSubAck.subscriptionId}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PAUSED' }),
        }),
        env,
      },
      ['billing', 'subscriptions', smSubAck.subscriptionId, 'status']
    );
    const pausedToActiveRes = await handleAdminSellerSepayRequest(
      {
        request: new Request(`https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing/subscriptions/${smSubAck.subscriptionId}/status`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${superAdminToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'ACTIVE', note: 'Admin resumed' }),
        }),
        env,
      },
      ['billing', 'subscriptions', smSubAck.subscriptionId, 'status']
    );
    const smSubAfterAdminResume = sqlite.prepare(`SELECT status, shop_cut_acknowledged_at FROM seller_billing_subscriptions WHERE id = ?`).get(smSubAck.subscriptionId) as any;

    const adminUiSrc = fs.readFileSync(path.join(process.cwd(), 'src/admin/modules/AdminDailyBillingSubPanel.tsx'), 'utf8');
    const sellerUiSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/seller/SellerDailyBillingManager.tsx'), 'utf8');

    check(
      'billing_subscription_state_machine_admin_and_seller_ack_cut',
      toCancelRes.status === 200 &&
        cancelToActiveRes.status === 409 &&
        cancelToPausedRes.status === 409 &&
        smSubCancelRow?.status === 'CANCELLED' &&
        smSubCancelRow?.shop_note === 'Close permanently' &&
        ackActiveRes.status === 409 &&
        smSubAfterBadAck?.status === 'ACTIVE' &&
        smSubAfterBadAck?.shop_cut_acknowledged_at === null &&
        ackOverdueRes.status === 200 &&
        smSubAfterGoodAck?.status === 'SHOP_CONFIRMED_CUT' &&
        Boolean(smSubAfterGoodAck?.shop_cut_acknowledged_at) &&
        cutToPausedRes.status === 200 &&
        pausedToActiveRes.status === 200 &&
        smSubAfterAdminResume?.status === 'ACTIVE' &&
        smSubAfterAdminResume?.shop_cut_acknowledged_at === null &&
        adminUiSrc.includes("sub.status === 'CANCELLED'") &&
        !adminUiSrc.includes("sub.status === 'PAUSED' || sub.status === 'CANCELLED'") &&
        sellerUiSrc.includes("{sub.status === 'OVERDUE_CUT_REQUIRED' && (") &&
        !sellerUiSrc.includes("sub.status === 'ACTIVE' || sub.status === 'EXPIRING_SOON' || sub.status === 'OVERDUE_CUT_REQUIRED'"),
      true
    );

    // 24. Group 3 — Scoped billing sweep acquires per-seller lock so concurrent scoped sweeps do not run concurrently or duplicate alerts
    sqlite.prepare(`INSERT OR IGNORE INTO sellers (id, owner_member_id, name, slug, status, created_at, updated_at) VALUES ('sel_lock_conc', 'usr_owner', 'Shop Lock Concurrent', 'shop-lock-conc', 'ACTIVE', ?, ?)`).run(now, now);
    sqlite.prepare(`INSERT OR IGNORE INTO seller_sepay_configs (seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder, payment_prefix, connection_verified, created_at, updated_at) VALUES ('sel_lock_conc', 1, 0, 'MBBank', '0900000002', 'SHOP LOCK CONC', 'LCK', 1, ?, ?)`).run(now, now);
    sqlite.prepare(`INSERT OR IGNORE INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, stock_quantity, billing_mode, billing_interval_hours, billing_unit_price_core, billing_grace_minutes, created_at, updated_at) VALUES ('prod_lock_conc', 'sel_lock_conc', 'software', 'VPS Lock Conc', '/logo.webp', 25000, 'APPROVED', 'physical', 10, 'PREPAID_CYCLE', 24, 25000, 60, ?, ?)`).run(now, now);
    const lockWebhookSecret = generateRandomHmacSecret();
    const lockWebhookEnc = await encryptSupplierSecret(lockWebhookSecret, { MARKETPLACE_CODE_KEY: codeKey });
    sqlite.prepare(`INSERT OR IGNORE INTO supplier_fulfillment_webhooks (id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at) VALUES ('whk_lock_conc', 'sel_lock_conc', 'Lock Conc Hook', 'https://shop-lock-conc.example.com/hook', ?, 'whsec_lck', '["order.paid","billing.*"]', 1, 4000, 1, ?, ?)`).run(lockWebhookEnc, now, now);

    const concLockSub = await createOrActivateBillingSubscriptionFromOrder(db, {
      sellerId: 'sel_lock_conc',
      buyerMemberId: 'usr_buyer',
      productId: 'prod_lock_conc',
      billingMode: 'PREPAID_CYCLE',
      intervalHours: 24,
      unitPriceCore: 25000,
      graceMinutes: 60,
      initialPeriodPaid: true,
    });
    const pastEndConc = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const pastStartConc = new Date(Date.now() - 26 * 3600 * 1000).toISOString();
    sqlite.prepare(`UPDATE seller_billing_subscriptions SET current_period_start = ?, current_period_end = ?, next_due_at = ? WHERE id = ?`).run(pastStartConc, pastEndConc, pastEndConc, concLockSub.subscriptionId);
    sqlite.prepare(`UPDATE seller_billing_cycles SET status = 'PENDING', period_end = ?, due_at = ? WHERE subscription_id = ?`).run(pastEndConc, pastEndConc, concLockSub.subscriptionId);

    const concWebhookDeliveries: any[] = [];
    const envSlowConc = {
      ...env,
      fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
        await new Promise((r) => setTimeout(r, 40));
        concWebhookDeliveries.push({ url: String(input), body: String(init?.body || '') });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    };

    const scopedHeld = await acquireBillingSweepLock(db, 'seller_billing_sweep:sel_lock_conc', 60);
    const scopedWhileHeld = await evaluateAndSweepBillingState(db, envSlowConc, { sellerId: 'sel_lock_conc' });
    await releaseBillingSweepLock(db, 'seller_billing_sweep:sel_lock_conc', scopedHeld.ownerToken);

    const [par1, par2] = await Promise.all([
      evaluateAndSweepBillingState(db, envSlowConc, { sellerId: 'sel_lock_conc' }),
      evaluateAndSweepBillingState(db, envSlowConc, { sellerId: 'sel_lock_conc' }),
    ]);
    const parResults = [par1, par2];
    const ranCount = parResults.filter((x) => !x.skippedBecauseLocked).length;
    const skippedCount = parResults.filter((x) => x.skippedBecauseLocked === true).length;
    const cutAlertsByChannel = sqlite
      .prepare(`SELECT channel, COUNT(*) AS cnt FROM seller_billing_alert_logs WHERE subscription_id = ? AND event_type = 'overdue_cut_required' GROUP BY channel`)
      .all(concLockSub.subscriptionId) as Array<{ channel: string; cnt: number }>;
    const channelCountMap = Object.fromEntries(cutAlertsByChannel.map((r) => [r.channel, Number(r.cnt || 0)]));

    check(
      'scoped_sweep_lock_prevents_concurrent_duplicate_execution_and_alerts',
      {
        scopedHeld: scopedHeld.acquired,
        skippedWhileHeld: scopedWhileHeld.skippedBecauseLocked === true,
        ranCount,
        skippedCount,
        inAppAlertCount: channelCountMap['in_app'] || 0,
        chatAlertCount: channelCountMap['chat'] || 0,
        webhookLogCount: channelCountMap['webhook'] || 0,
        cutWebhookCount: concWebhookDeliveries.filter((d) => d.body.includes('CUT_SERVICE')).length,
      },
      {
        scopedHeld: true,
        skippedWhileHeld: true,
        ranCount: 1,
        skippedCount: 1,
        inAppAlertCount: 1,
        chatAlertCount: 1,
        webhookLogCount: 1,
        cutWebhookCount: 1,
      }
    );

    // 25. Group 1 (#514) — 3 SYSTEM_SETTINGS_UPDATE routes return 403 on missing scope (ADMIN JWT / bad API Key) and 401 when unauthenticated
    const hsAiGenUnauth = await aiGenerateImagePost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/ai-generate-image', { method: 'POST', body: '{}' }), env } as any);
    const hsAiSugUnauth = await aiSuggestPost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/ai-suggest', { method: 'POST', body: '{}' }), env } as any);
    const hsUploadUnauth = await uploadHomepageImagePost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/upload-image', { method: 'POST', body: '{}' }), env } as any);

    const hsAiGenAdmin = await aiGenerateImagePost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/ai-generate-image', { method: 'POST', headers: { Authorization: `Bearer ${regularAdminToken}` }, body: '{}' }), env } as any);
    const hsAiSugAdmin = await aiSuggestPost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/ai-suggest', { method: 'POST', headers: { Authorization: `Bearer ${regularAdminToken}` }, body: '{}' }), env } as any);
    const hsUploadAdmin = await uploadHomepageImagePost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/upload-image', { method: 'POST', headers: { Authorization: `Bearer ${regularAdminToken}` }, body: '{}' }), env } as any);

    const hsAiGenBadKey = await aiGenerateImagePost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/ai-generate-image', { method: 'POST', headers: { 'X-Api-Key': apiKeyBadRaw }, body: '{}' }), env } as any);
    const hsAiSugBadKey = await aiSuggestPost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/ai-suggest', { method: 'POST', headers: { 'X-Api-Key': apiKeyBadRaw }, body: '{}' }), env } as any);
    const hsUploadBadKey = await uploadHomepageImagePost({ request: new Request('https://admin-universal-mall.pages.dev/api/admin/homepage-sections/upload-image', { method: 'POST', headers: { 'X-Api-Key': apiKeyBadRaw }, body: '{}' }), env } as any);

    check(
      'homepage_ai_and_upload_routes_return_403_for_scope_missing_and_401_unauth',
      {
        unauthStatuses: [hsAiGenUnauth.status, hsAiSugUnauth.status, hsUploadUnauth.status],
        regAdminStatuses: [hsAiGenAdmin.status, hsAiSugAdmin.status, hsUploadAdmin.status],
        badKeyStatuses: [hsAiGenBadKey.status, hsAiSugBadKey.status, hsUploadBadKey.status],
      },
      {
        unauthStatuses: [401, 401, 401],
        regAdminStatuses: [403, 403, 403],
        badKeyStatuses: [403, 403, 403],
      }
    );

    // 26. Group 3 (#514) — Migration 0062 adds members.admin_scopes; valid JSON array grants 200 while empty/malformed JSON fails closed (403, no crash)
    const mig62Row = sqlite.prepare(`SELECT id FROM schema_migrations WHERE id = '0062_member_admin_scopes_v1'`).get() as any;
    const memberCols = sqlite.prepare(`PRAGMA table_info(members)`).all() as Array<{ name: string }>;
    const hasAdminScopesCol = memberCols.some((c) => c.name === 'admin_scopes');

    const grantedAdminTok = await mintEdgeSessionToken('usr_admin_granted_62', jwtSecret);
    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, admin_scopes, created_at, updated_at) VALUES ('usr_admin_granted_62', 'admin_grant_62', 'Admin Granted', 'grant62@example.com', 'ADMIN', 'ACTIVE', 0, ?, '["SELLER_SEPAY_MANAGE"]', ?, ?)`).run(grantedAdminTok, now, now);

    const malformedAdminTok = await mintEdgeSessionToken('usr_admin_malformed_62', jwtSecret);
    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, admin_scopes, created_at, updated_at) VALUES ('usr_admin_malformed_62', 'admin_bad_json_62', 'Admin Malformed', 'badjson62@example.com', 'ADMIN', 'ACTIVE', 0, ?, '["SELLER_SEPAY_MANAGE", broken', ?, ?)`).run(malformedAdminTok, now, now);

    const objJsonAdminTok = await mintEdgeSessionToken('usr_admin_obj_62', jwtSecret);
    sqlite.prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, session_token, admin_scopes, created_at, updated_at) VALUES ('usr_admin_obj_62', 'admin_obj_json_62', 'Admin Obj', 'objjson62@example.com', 'ADMIN', 'ACTIVE', 0, ?, '{"SELLER_SEPAY_MANAGE":true}', ?, ?)`).run(objJsonAdminTok, now, now);

    const grantGetRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', { headers: { Authorization: `Bearer ${grantedAdminTok}` } }), env },
      ['billing']
    );
    const malformedGetRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', { headers: { Authorization: `Bearer ${malformedAdminTok}` } }), env },
      ['billing']
    );
    const objJsonGetRes = await handleAdminSellerSepayRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-sepay/billing', { headers: { Authorization: `Bearer ${objJsonAdminTok}` } }), env },
      ['billing']
    );

    check(
      'member_admin_scopes_migration_grant_and_malformed_json_fail_closed',
      {
        mig62Applied: Boolean(mig62Row?.id),
        hasAdminScopesCol,
        grantedAdminStatus: grantGetRes.status,
        noGrantAdminStatus: regAdminGetRes.status,
        malformedJsonAdminStatus: malformedGetRes.status,
        objJsonAdminStatus: objJsonGetRes.status,
      },
      {
        mig62Applied: true,
        hasAdminScopesCol: true,
        grantedAdminStatus: 200,
        noGrantAdminStatus: 403,
        malformedJsonAdminStatus: 403,
        objJsonAdminStatus: 403,
      }
    );

    // 27. Group 4 (#514) — Atomic global-vs-scoped lock mutual exclusion: scoped yields cleanly & releases its lock when global holds lock, and global skips sellers locked by active scoped sweep
    const globalHeld27 = await acquireBillingSweepLock(db, 'global_billing_sweep', 60);
    const scopedYieldedRes = await evaluateAndSweepBillingState(db, envSlowConc, { sellerId: 'sel_lock_conc' });
    const orphanedScopedLock = sqlite.prepare(`SELECT lock_key FROM billing_sweep_locks WHERE lock_key = 'seller_billing_sweep:sel_lock_conc' AND expires_at > ?`).get(new Date().toISOString()) as any;
    await releaseBillingSweepLock(db, 'global_billing_sweep', globalHeld27.ownerToken);

    // Conversely, hold scoped lock for sel_lock_conc and reset subscription back to ACTIVE + PENDING past due, then run global sweep -> must skip sel_lock_conc
    sqlite.prepare(`UPDATE seller_billing_subscriptions SET status = 'ACTIVE' WHERE id = ?`).run(concLockSub.subscriptionId);
    sqlite.prepare(`UPDATE seller_billing_cycles SET status = 'PENDING', cut_alert_sent_at = NULL WHERE subscription_id = ?`).run(concLockSub.subscriptionId);
    const scopedHeld27 = await acquireBillingSweepLock(db, 'seller_billing_sweep:sel_lock_conc', 60);
    const globalWhileScopedHeld = await evaluateAndSweepBillingState(db, envSlowConc);
    const subAfterSkippedGlobal = sqlite.prepare(`SELECT status FROM seller_billing_subscriptions WHERE id = ?`).get(concLockSub.subscriptionId) as any;
    await releaseBillingSweepLock(db, 'seller_billing_sweep:sel_lock_conc', scopedHeld27.ownerToken);

    check(
      'global_and_scoped_sweep_locks_are_mutually_safe',
      {
        scopedSkippedWhenGlobalHeld: scopedYieldedRes.skippedBecauseLocked === true,
        scopedLockReleasedOnYield: !orphanedScopedLock,
        globalSkippedLockedSellerSub: globalWhileScopedHeld.skippedBecauseLocked !== true && subAfterSkippedGlobal?.status === 'ACTIVE',
      },
      {
        scopedSkippedWhenGlobalHeld: true,
        scopedLockReleasedOnYield: true,
        globalSkippedLockedSellerSub: true,
      }
    );

    for (const r of results) {
      console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name} | actual=${JSON.stringify(r.actual)} | expected=${JSON.stringify(r.expected)}`);
    }
    const failed = results.filter((r) => !r.pass);
    console.log(`\nSummary: ${results.length - failed.length}/${results.length} PASS`);
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    try {
      sqlite.close();
    } catch {}
    resetBillingSchemaReadyForTests();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
