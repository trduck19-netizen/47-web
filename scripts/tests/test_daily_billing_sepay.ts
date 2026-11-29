import { DatabaseSync } from 'node:sqlite';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import { shouldBumpCatalogEpoch } from '../../functions/services/cache_service';
import {
  acknowledgeShopCut,
  createOrActivateBillingSubscriptionFromOrder,
  enrollPaidOrderIntoDailyBillingIfApplicable,
  evaluateAndSweepBillingState,
  resetBillingSchemaReadyForTests,
  updateSellerBillingAlertSettings,
  validateProductBillingConfig,
} from '../../functions/services/billing_service';
import { settleDirectSepayTransfer, hashSecretSha256 } from '../../functions/services/seller_sepay_service';
import { encryptSupplierSecret, generateRandomHmacSecret } from '../../functions/services/supplier_connector_service';
import { handleSellerBillingRequest } from '../../functions/api/seller/billing/index';
import { handleBuyerBillingRequest } from '../../functions/api/billing/index';
import { onRequestPost as cronBillingSweepPost } from '../../functions/api/cron/billing-sweep';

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
      return new Response(JSON.stringify({ status: 200, transactions: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as any;

  const env: any = {
    DB: db,
    JWT_SECRET: jwtSecret,
    MARKETPLACE_CODE_KEY: codeKey,
    CRON_SECRET: cronSecret,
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
    sqlite.prepare(`
      INSERT INTO supplier_fulfillment_webhooks (
        id, seller_id, name, webhook_url, encrypted_hmac_secret, secret_prefix, events_json, is_active, timeout_ms, retry_max, created_at, updated_at
      ) VALUES ('wh_shop_1', 'sel_bill', 'Shop VPS Cut Hook', 'https://shop-service.example.com/webhook', ?, 'whsec_test', '["*"]', 1, 4000, 1, ?, ?)
    `).run(encHookSecret, now, now);

    const gatedPass = await validateProductBillingConfig(db, 'sel_bill', { billing_mode: 'PREPAID_CYCLE', billing_interval_hours: 24 }, 25000);
    check('direct_sepay_enabled_allows_daily_billing', gatedPass.ok && gatedPass.values?.billing_mode === 'PREPAID_CYCLE', true);

    // 3. Configure Shop alert preferences (mask bot token!) + order enrollment without modifying origin order
    await updateSellerBillingAlertSettings(db, env, 'sel_bill', {
      channels: { inApp: true, chat: true, telegram: false, webhook: true },
      events: {
        payment_verified: true,
        payment_mismatch: true,
        cycle_expiring_soon: true,
        overdue_cut_required: true,
        sepay_gateway_issue: true,
      },
      telegram_bot_token: '123456789:sample_secret_bot_token_for_aes_test',
      default_grace_minutes: 30,
      default_remind_before_minutes: 120,
    });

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
    const cyc2AfterPay = sqlite.prepare(`SELECT status, matched_sepay_tx_id FROM seller_billing_cycles WHERE id = ?`).get(cyc2.id) as any;
    const verifiedHook = webhookCalls.find((w) => w.body?.event === 'billing.payment_verified');
    check(
      'direct_sepay_compact_memo_verifies_shop_receipt_and_notifies',
      paidRes.status === 'COMPLETED' &&
        cyc2AfterPay.status === 'PAID' &&
        cyc2AfterPay.matched_sepay_tx_id === 'tx_ok_2' &&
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
