import { DatabaseSync } from 'node:sqlite';
import {
  checkAndExpireSellerOrdersD1,
  ensureMarketplaceSchema,
  ensureSchemaUpgrades,
} from '../../functions/services/d1_service';
import {
  validateHiddenVoucherCode,
  validateSellerVoucherForItems,
} from '../../functions/services/voucher_helper';
import { confirmReceivedAndRelease } from '../../functions/services/escrow_service';
import { onRequestGet as publicVouchersGet } from '../../functions/api/vouchers/index';
import { onRequestGet as storeSlugGet } from '../../functions/api/stores/[slug]/index';
import { onRequestGet as sellerVouchersGet, onRequestPost as sellerVouchersPost } from '../../functions/api/seller/vouchers/index';
import { onRequestPatch as sellerVoucherPatch } from '../../functions/api/seller/vouchers/[id]';
import {
  onRequestGet as adminSellerVouchersGet,
  onRequestPut as adminSellerVouchersPolicyPut,
} from '../../functions/api/admin/seller-vouchers/index';
import {
  onRequestPatch as adminSellerVoucherPatch,
  onRequestDelete as adminSellerVoucherDelete,
} from '../../functions/api/admin/seller-vouchers/[id]';
import { onRequestPost as sellerOrderSinglePost } from '../../functions/api/seller-orders/index';
import { onRequestPost as sellerOrdersMultiPost } from '../../functions/api/seller-orders/multi';
import { onRequestPost as sellerOrdersMultiPayCorePost } from '../../functions/api/seller-orders/multi/[id]/pay-core';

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
  const random = 'p2voucher123';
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
      admin_scopes TEXT DEFAULT '',
      session_token TEXT,
      trust_score INTEGER DEFAULT 100,
      reputation_score INTEGER DEFAULT 100,
      total_orders_completed INTEGER DEFAULT 0,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, icon_url TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY, member_id TEXT, voucher_code TEXT, total_amount INTEGER DEFAULT 0, status TEXT DEFAULT 'PROCESSING', created_at TEXT, updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      voucher_type TEXT NOT NULL DEFAULT 'platform',
      discount_type TEXT NOT NULL,
      discount_value INTEGER NOT NULL,
      min_order_amount INTEGER NOT NULL DEFAULT 0,
      max_discount_amount INTEGER,
      usage_limit INTEGER NOT NULL DEFAULT 1000,
      usage_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      start_date TEXT,
      end_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      avatar_url TEXT,
      cover_url TEXT,
      banner_preset TEXT DEFAULT 'aurora_indigo',
      holiday_opt_in INTEGER DEFAULT 0,
      holiday_preset TEXT,
      holiday_fx_enabled INTEGER DEFAULT 1,
      pinned_notice TEXT,
      shop_categories_json TEXT,
      description TEXT,
      support_hours TEXT,
      warranty_policy TEXT,
      refund_policy TEXT,
      reputation_score INTEGER DEFAULT 100,
      pending_balance_core INTEGER DEFAULT 0,
      available_balance_core INTEGER DEFAULT 0,
      withdrawn_balance_core INTEGER DEFAULT 0,
      is_vacation INTEGER DEFAULT 0,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      name TEXT NOT NULL,
      game_slug TEXT,
      game_name TEXT,
      product_type TEXT DEFAULT 'digital',
      fulfillment_mode TEXT DEFAULT 'AUTO',
      price_core INTEGER NOT NULL,
      original_price_core INTEGER,
      stock_quantity INTEGER DEFAULT 10,
      status TEXT DEFAULT 'APPROVED',
      is_paused INTEGER DEFAULT 0,
      shop_category TEXT,
      warranty_hours INTEGER DEFAULT 48,
      billing_mode TEXT DEFAULT 'ONE_TIME',
      is_affiliate INTEGER DEFAULT 0,
      origin_product_id TEXT,
      origin_seller_id TEXT,
      variants_json TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_codes (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      code_encrypted TEXT NOT NULL,
      status TEXT DEFAULT 'IN_STOCK',
      order_id TEXT,
      sold_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_vouchers (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      discount_type TEXT NOT NULL DEFAULT 'FIXED',
      discount_value INTEGER NOT NULL,
      max_discount_core INTEGER,
      min_order_core INTEGER NOT NULL DEFAULT 0,
      usage_limit INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(seller_id, code)
    );
    CREATE TABLE IF NOT EXISTS seller_orders (
      id TEXT PRIMARY KEY,
      order_code TEXT,
      parent_order_id TEXT,
      buyer_member_id TEXT,
      buyer_name TEXT,
      buyer_email TEXT,
      seller_id TEXT,
      product_id TEXT,
      product_name TEXT,
      game_slug TEXT,
      code_id TEXT,
      delivered_code TEXT,
      price_core INTEGER DEFAULT 0,
      discount_core INTEGER DEFAULT 0,
      voucher_code TEXT,
      fee_core INTEGER DEFAULT 0,
      payment_method TEXT DEFAULT 'CORE',
      payment_channel TEXT DEFAULT 'CORE',
      shop_qr_group_code TEXT,
      product_type TEXT DEFAULT 'digital',
      hold_until TEXT,
      selected_variant_json TEXT,
      buyer_note TEXT,
      status TEXT DEFAULT 'PAID',
      released_at TEXT,
      expires_at TEXT,
      supplier_seller_id TEXT,
      is_affiliate_order INTEGER DEFAULT 0,
      affiliate_breakdown TEXT,
      affiliate_wholesale_reserved_core INTEGER DEFAULT 0,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT,
      buyer_email TEXT,
      total_amount INTEGER DEFAULT 0,
      payment_method TEXT,
      payment_channel TEXT,
      status TEXT DEFAULT 'PENDING_PAYMENT',
      expires_at TEXT,
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_ledger (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      order_id TEXT,
      type TEXT NOT NULL,
      amount_core INTEGER NOT NULL,
      balance_held_after INTEGER DEFAULT 0,
      balance_available_after INTEGER DEFAULT 0,
      balance_withdrawn_after INTEGER DEFAULT 0,
      actor TEXT,
      reason TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_sepay_configs (
      id TEXT PRIMARY KEY,
      seller_id TEXT UNIQUE NOT NULL,
      bank_name TEXT,
      account_number TEXT,
      account_holder TEXT,
      payment_prefix TEXT DEFAULT 'SHP',
      webhook_key_hash TEXT,
      api_token_encrypted TEXT,
      is_verified INTEGER DEFAULT 0,
      is_enabled INTEGER DEFAULT 0,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS seller_ratings (
      id TEXT PRIMARY KEY, seller_id TEXT, order_id TEXT, buyer_member_id TEXT, stars INTEGER, comment TEXT, created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS security_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, action TEXT, target_id TEXT, severity TEXT, details TEXT, created_at TEXT
    );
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
          return { success: true, results: stmt.all(...(bindings as any[])) || [] };
        },
      };
    },
    async batch(stmts: any[]) {
      const out = [];
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        for (const s of stmts) {
          out.push(await s.run());
        }
        sqlite.exec('COMMIT');
        return out;
      } catch (err) {
        sqlite.exec('ROLLBACK');
        throw err;
      }
    },
  };

  return { db, sqlite };
}

async function run() {
  const { db, sqlite } = createSqliteD1Adapter();
  const jwtSecret = 'test-p2-voucher-jwt-secret-key-987654';
  const codeKey = 'test_marketplace_code_encryption_key_32b';

  await ensureSchemaUpgrades(db);
  await ensureMarketplaceSchema(db);

  // Enable Direct SePay & Platform Wallet on marketplace config for Core + QR Voucher tests
  sqlite.exec(`
    INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (
      'wcg_marketplace_config_v1',
      '{"hold_hours":168,"commission_pct":5,"direct_sepay_global_enabled":true,"direct_sepay_fee_pct":0,"platform_wallet_enabled":true}',
      datetime('now')
    );
  `);

  // Seed Members: Admin, Seller1 Owner, Seller2 Owner, Buyer1, Buyer2
  const adminToken = await mintEdgeSessionToken('mem_admin', jwtSecret);
  const seller1Token = await mintEdgeSessionToken('mem_s1', jwtSecret);
  const buyer1Token = await mintEdgeSessionToken('mem_b1', jwtSecret);
  const buyer2Token = await mintEdgeSessionToken('mem_b2', jwtSecret);

  sqlite.exec(`
    INSERT INTO members (id, username, display_name, email, role, status, balance, session_token) VALUES
      ('mem_admin', 'sysadmin', 'Admin', 'admin@example.com', 'ADMIN', 'ACTIVE', 0, '${adminToken}'),
      ('mem_s1', 'sellerone', 'Seller One', 's1@example.com', 'MEMBER', 'ACTIVE', 50000, '${seller1Token}'),
      ('mem_s2', 'sellertwo', 'Seller Two', 's2@example.com', 'MEMBER', 'ACTIVE', 50000, 'tok_s2'),
      ('mem_b1', 'buyerone', 'Buyer One', 'b1@example.com', 'MEMBER', 'ACTIVE', 500000, '${buyer1Token}'),
      ('mem_b2', 'buyertwo', 'Buyer Two', 'b2@example.com', 'MEMBER', 'ACTIVE', 500000, '${buyer2Token}');

    INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES
      ('sel_1', 'mem_s1', 'Digital Alpha Shop', 'alpha-shop', 'ACTIVE'),
      ('sel_2', 'mem_s2', 'Digital Beta Shop', 'beta-shop', 'ACTIVE');

    INSERT INTO seller_sepay_configs (id, seller_id, bank_name, account_number, account_holder, payment_prefix, webhook_key_hash, is_verified, is_enabled) VALUES
      ('ss_1', 'sel_1', 'MBBank', '0900000001', 'ALPHA TEST', 'SHP', 'hash_sepay_alpha_test', 1, 1);

    INSERT INTO seller_products (id, seller_id, name, game_slug, product_type, fulfillment_mode, price_core, stock_quantity, status, shop_category) VALUES
      ('prod_1', 'sel_1', 'Alpha Key 100K', 'steam-wallet', 'digital', 'MANUAL_SERVICE', 100000, 50, 'APPROVED', 'VIP Keys'),
      ('prod_2', 'sel_1', 'Alpha Key 40K', 'valorant', 'digital', 'MANUAL_SERVICE', 40000, 50, 'APPROVED', 'Standard Keys'),
      ('prod_3', 'sel_2', 'Beta Key 60K', 'steam-wallet', 'digital', 'MANUAL_SERVICE', 60000, 50, 'APPROVED', 'Bundles');

    INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, min_order_amount, usage_limit, is_active, title, scope_type, per_user_limit) VALUES
      ('pv_digi15', 'DIGI15K', 'platform', 'fixed', 15000, 80000, 100, 1, 'Platform Digital 15K', 'digital_only', 5);
  `);

  const env: any = { DB: db, JWT_SECRET: jwtSecret, MARKETPLACE_CODE_KEY: codeKey };

  // 1. Test Point #7: validateHiddenVoucherCode
  check('1a. Hidden code <6 chars rejected', validateHiddenVoucherCode('VIP12', 'alpha-shop').valid, false);
  check('1b. Hidden code blacklist FREE100 rejected', validateHiddenVoucherCode('FREE100', 'alpha-shop').valid, false);
  check('1c. Hidden code <slug><digits> rejected', validateHiddenVoucherCode('ALPHASHOP12', 'alpha-shop').valid, false);
  check('1d. Strong hidden code accepted', validateHiddenVoucherCode('X9ALPHA88K', 'alpha-shop').valid, true);

  // 2. Seller creates voucher -> MUST start as PENDING and be invisible/blocked until Admin approves
  const createRes = await sellerVouchersPost({
    request: new Request('https://test.local/api/seller/vouchers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${seller1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: 'ALPHA10K',
        title: 'Alpha 10K Off',
        discount_type: 'FIXED',
        discount_value: 10000,
        min_order_core: 50000,
        usage_limit: 10,
        per_user_limit: 1,
        is_public: 1,
      }),
    }),
    env,
  } as any);
  const createJson: any = await createRes.json();
  check('2a. POST /api/seller/vouchers succeeds (201)', createRes.status, 201);
  check('2b. New shop voucher forces admin_status = PENDING', createJson?.voucher?.admin_status, 'PENDING');
  const vAlphaId = String(createJson?.voucher?.id);

  // Check storefront & /api/vouchers?include_shop_vouchers=1 exclude PENDING voucher
  const pubVouchersPendingRes = await publicVouchersGet({
    request: new Request('https://test.local/api/vouchers?include_shop_vouchers=1'),
    env,
  } as any);
  const pubVouchersPending: any = await pubVouchersPendingRes.json();
  check(
    '2c. Public /api/vouchers excludes PENDING shop voucher',
    (pubVouchersPending.shop_vouchers || []).some((v: any) => v.code === 'ALPHA10K'),
    false
  );

  const storePendingRes = await storeSlugGet({
    request: new Request('https://test.local/api/stores/alpha-shop'),
    params: { slug: 'alpha-shop' },
    env,
  } as any);
  const storePending: any = await storePendingRes.json();
  check(
    '2d. Public /api/stores/alpha-shop excludes PENDING voucher',
    (storePending?.store?.vouchers || []).some((v: any) => v.code === 'ALPHA10K'),
    false
  );

  const checkoutPendingRes = await sellerOrderSinglePost({
    request: new Request('https://test.local/api/seller-orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: 'prod_1', voucher_code: 'ALPHA10K' }),
    }),
    env,
  } as any);
  check('2e. Checkout rejects PENDING shop voucher with HTTP 400', checkoutPendingRes.status, 400);

  // 3. Admin moderates PENDING -> APPROVE_AND_FEATURE
  const adminListRes = await adminSellerVouchersGet({
    request: new Request('https://test.local/api/admin/seller-vouchers', {
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env,
  } as any);
  const adminListJson: any = await adminListRes.json();
  check('3a. Admin GET pending_count is 1', adminListJson?.summary?.pending_count, 1);

  const approveRes = await adminSellerVoucherPatch({
    request: new Request(`https://test.local/api/admin/seller-vouchers/${vAlphaId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE_AND_FEATURE' }),
    }),
    params: { id: vAlphaId },
    env,
  } as any);
  const approveJson: any = await approveRes.json();
  check('3b. Admin APPROVE_AND_FEATURE returns APPROVED + featured=1', [approveJson?.voucher?.admin_status, Number(approveJson?.voucher?.is_featured_on_mall)], ['APPROVED', 1]);

  // Now public endpoints expose ALPHA10K
  const pubVouchersApproved: any = await (
    await publicVouchersGet({ request: new Request('https://test.local/api/vouchers?include_shop_vouchers=1'), env } as any)
  ).json();
  check(
    '3c. Public /api/vouchers now exposes APPROVED ALPHA10K',
    (pubVouchersApproved.shop_vouchers || []).some((v: any) => v.code === 'ALPHA10K' && Number(v.is_featured_on_mall) === 1),
    true
  );

  // 4. Seller toggle preserves APPROVED; Seller core edit resets PENDING & clears is_featured_on_mall
  const toggleOffRes: any = await (
    await sellerVoucherPatch({
      request: new Request(`https://test.local/api/seller/vouchers/${vAlphaId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${seller1Token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: 0 }),
      }),
      params: { id: vAlphaId },
      env,
    } as any)
  ).json();
  check('4a. Toggle is_active=0 preserves APPROVED', [toggleOffRes?.is_active, toggleOffRes?.admin_status], [0, 'APPROVED']);

  await sellerVoucherPatch({
    request: new Request(`https://test.local/api/seller/vouchers/${vAlphaId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${seller1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: 1 }),
    }),
    params: { id: vAlphaId },
    env,
  } as any);

  const coreEditRes: any = await (
    await sellerVoucherPatch({
      request: new Request(`https://test.local/api/seller/vouchers/${vAlphaId}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${seller1Token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ discount_value: 12000 }),
      }),
      params: { id: vAlphaId },
      env,
    } as any)
  ).json();
  check(
    '4b. Core edit resets admin_status to PENDING & clears featured',
    [coreEditRes?.voucher?.admin_status, Number(coreEditRes?.voucher?.is_featured_on_mall || 0)],
    ['PENDING', 0]
  );

  // Re-approve ALPHA10K (now 12,000 Core off) for checkout tests
  await adminSellerVoucherPatch({
    request: new Request(`https://test.local/api/admin/seller-vouchers/${vAlphaId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'APPROVE' }),
    }),
    params: { id: vAlphaId },
    env,
  } as any);

  // 5. Reject & Suspend cannot be self-enabled by seller
  const rejPost: any = await (
    await sellerVouchersPost({
      request: new Request('https://test.local/api/seller/vouchers', {
        method: 'POST',
        headers: { Authorization: `Bearer ${seller1Token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'BADCODE99', title: 'Test Reject', discount_type: 'FIXED', discount_value: 5000 }),
      }),
      env,
    } as any)
  ).json();
  const badId = rejPost?.voucher?.id;
  await adminSellerVoucherPatch({
    request: new Request(`https://test.local/api/admin/seller-vouchers/${badId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REJECT', admin_note: 'Violated floor-price policy' }),
    }),
    params: { id: badId },
    env,
  } as any);
  const selfEnableRes = await sellerVoucherPatch({
    request: new Request(`https://test.local/api/seller/vouchers/${badId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${seller1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_active: 1 }),
    }),
    params: { id: badId },
    env,
  } as any);
  check('5. Seller cannot self-enable REJECTED voucher', selfEnableRes.status, 400);

  // 6. Test 5 Digital Modes directly via validateSellerVoucherForItems
  sqlite.exec(`
    INSERT INTO seller_vouchers (id, seller_id, code, title, discount_type, discount_value, min_order_core, min_qty, first_shop_order_only, scope_mode, target_product_ids_json, is_public, admin_status, is_active, starts_at, expires_at) VALUES
      ('sv_flash_wait', 'sel_1', 'FLASHWAIT', 'Future Flash', 'FIXED', 5000, 0, 1, 0, 'ALL_SHOP', NULL, 1, 'APPROVED', 1, '2099-01-01T00:00:00Z', '2099-01-02T00:00:00Z'),
      ('sv_combo2', 'sel_1', 'COMBO2', 'Combo 2 Items', 'FIXED', 10000, 0, 2, 0, 'SPECIFIC_PRODUCTS', '["prod_1","prod_2"]', 1, 'APPROVED', 1, NULL, NULL),
      ('sv_first', 'sel_1', 'NEWBUYER', 'First Order Only', 'PERCENT', 20, 50000, 1, 1, 'ALL_SHOP', NULL, 1, 'APPROVED', 1, NULL, NULL),
      ('sv_hidden', 'sel_1', 'X9HIDDEN7', 'Secret VIP', 'FIXED', 10000, 0, 1, 0, 'ALL_SHOP', NULL, 0, 'APPROVED', 1, NULL, NULL);
  `);

  const flashFuture = await validateSellerVoucherForItems(db, {
    sellerId: 'sel_1',
    code: 'FLASHWAIT',
    memberId: 'mem_b2',
    items: [{ product_id: 'prod_1', price_core: 100000, quantity: 1 }],
  });
  check('6a. Future Flash Drop is blocked before starts_at', flashFuture.valid, false);

  const combo1 = await validateSellerVoucherForItems(db, {
    sellerId: 'sel_1',
    code: 'COMBO2',
    memberId: 'mem_b2',
    items: [{ product_id: 'prod_1', price_core: 100000, quantity: 1 }],
  });
  const combo2 = await validateSellerVoucherForItems(db, {
    sellerId: 'sel_1',
    code: 'COMBO2',
    memberId: 'mem_b2',
    items: [{ product_id: 'prod_1', price_core: 100000, quantity: 2 }],
  });
  check('6b. Combo min_qty=2 blocks qty=1 and passes qty=2', [combo1.valid, combo2.valid], [false, true]);

  const hiddenPubRes: any = await (
    await publicVouchersGet({ request: new Request('https://test.local/api/vouchers?include_shop_vouchers=1'), env } as any)
  ).json();
  const hiddenManualValid = await validateSellerVoucherForItems(db, {
    sellerId: 'sel_1',
    code: 'X9HIDDEN7',
    memberId: 'mem_b2',
    items: [{ product_id: 'prod_1', price_core: 100000, quantity: 1 }],
  });
  check(
    '6c. Hidden voucher is excluded from public APIs but redeemable by exact code',
    [(hiddenPubRes.shop_vouchers || []).some((v: any) => v.code === 'X9HIDDEN7'), hiddenManualValid.valid],
    [false, true]
  );

  // 7. Test Single Core Checkout stacking 1 Shop Voucher (ALPHA10K = 12,000) + 1 Platform Voucher (DIGI15K = 15,000)
  // Buyer starts with 500,000. Gross = 100,000 -> Shop discount = 12,000 -> Seller gets 88,000 -> Plat discount = 15,000 -> Buyer pays 73,000.
  const singleCoreRes = await sellerOrderSinglePost({
    request: new Request('https://test.local/api/seller-orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        product_id: 'prod_1',
        voucher_code: 'ALPHA10K',
        platform_voucher_code: 'DIGI15K',
      }),
    }),
    env,
  } as any);
  const singleCoreJson: any = await singleCoreRes.json();
  const buyer1After = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b1'").get() as any;
  const sel1Pending = sqlite.prepare("SELECT pending_balance_core FROM sellers WHERE id = 'sel_1'").get() as any;
  const pvlCount = sqlite.prepare("SELECT COUNT(*) as c, SUM(platform_discount_core) as s FROM platform_voucher_ledger WHERE voucher_code = 'DIGI15K'").get() as any;

  check('7a. Single Core stacked order succeeds (201)', singleCoreRes.status, 201);
  check(
    '7b. Single Core accounting: buyer paid 73,000 (500k->427k), seller held 88,000, ledger recorded 15,000',
    [singleCoreJson?.order?.buyer_paid_core, buyer1After?.balance, sel1Pending?.pending_balance_core, pvlCount?.s],
    [73000, 427000, 88000, 15000]
  );

  // Buyer 1 tries ALPHA10K a 2nd time -> per_user_limit = 1 must block it!
  const secondUseRes = await sellerOrderSinglePost({
    request: new Request('https://test.local/api/seller-orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer1Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ product_id: 'prod_1', voucher_code: 'ALPHA10K' }),
    }),
    env,
  } as any);
  check('7c. per_user_limit=1 blocks 2nd redemption by same buyer', secondUseRes.status, 400);

  // Buyer 1 tries first_shop_order_only voucher NEWBUYER after completing an order in sel_1 -> blocked!
  const firstOrderAfterRes = await validateSellerVoucherForItems(db, {
    sellerId: 'sel_1',
    code: 'NEWBUYER',
    memberId: 'mem_b1',
    items: [{ product_id: 'prod_1', price_core: 100000, quantity: 1 }],
  });
  check('7d. first_shop_order_only blocks returning buyer mem_b1', firstOrderAfterRes.valid, false);

  // 8. Test Multi-Shop Core Stacking & QR SePay Shop-Only Enforcement
  sqlite.exec(`
    INSERT INTO seller_vouchers (id, seller_id, code, title, discount_type, discount_value, min_order_core, usage_limit, per_user_limit, is_public, admin_status, is_active) VALUES
      ('sv_beta5k', 'sel_2', 'BETA5K', 'Beta 5K Off', 'FIXED', 5000, 0, 20, 2, 1, 'APPROVED', 1);
  `);

  // Buyer 2 creates QR SePay order trying to sneak platform_voucher_code -> BLOCKED!
  const qrPlatBlockedRes = await sellerOrdersMultiPost({
    request: new Request('https://test.local/api/seller-orders/multi', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer2Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ product_id: 'prod_1', quantity: 1 }],
        shop_vouchers: { sel_1: 'ALPHA10K' },
        platform_voucher_code: 'DIGI15K',
        payment_preference: 'QR',
      }),
    }),
    env,
  } as any);
  check('8a. Direct SePay QR rejects platform_voucher_code (HTTP 400)', qrPlatBlockedRes.status, 400);

  // Buyer 2 creates QR SePay order with Shop Voucher ONLY -> succeeds, QR payload amount = 100,000 - 12,000 = 88,000!
  const qrShopRes = await sellerOrdersMultiPost({
    request: new Request('https://test.local/api/seller-orders/multi', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer2Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ product_id: 'prod_1', quantity: 1 }],
        shop_vouchers: { sel_1: 'ALPHA10K' },
        payment_preference: 'QR',
      }),
    }),
    env,
  } as any);
  const qrShopJson: any = await qrShopRes.json();
  check('8b. Direct SePay QR with Shop Voucher succeeds (88,000 amount)', [qrShopRes.status, qrShopJson?.shop_groups?.[0]?.total_amount], [200, 88000]);

  // Simulate 15-min expiry on that QR order -> releases ALPHA10K slot for Buyer 2!
  const qrParentId = qrShopJson?.parent_order?.id;
  sqlite.prepare("UPDATE seller_orders SET expires_at = '2020-01-01T00:00:00Z' WHERE parent_order_id = ?").run(qrParentId);
  await checkAndExpireSellerOrdersD1(db, qrParentId);
  const redAfterExpire = sqlite.prepare("SELECT status FROM seller_voucher_redemptions WHERE parent_order_id = ?").get(qrParentId) as any;
  check('8c. Expiry of PENDING_PAYMENT releases shop voucher slot', redAfterExpire?.status, 'RELEASED');

  // Now Buyer 2 uses Multi-Shop Core Checkout: prod_1 (100k, -12k ALPHA10K) + prod_3 (60k, -5k BETA5K) + Platform DIGI15K (-15k)
  // Gross = 160,000 -> Shop discounts = 17,000 -> Seller totals = 143,000 -> Plat discount = 15,000 -> Net Pay = 128,000!
  const multiCoreCreateRes = await sellerOrdersMultiPost({
    request: new Request('https://test.local/api/seller-orders/multi', {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer2Token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [
          { product_id: 'prod_1', quantity: 1 },
          { product_id: 'prod_3', quantity: 1 },
        ],
        shop_vouchers: { sel_1: 'ALPHA10K', sel_2: 'BETA5K' },
        platform_voucher_code: 'DIGI15K',
        payment_preference: 'CORE',
      }),
    }),
    env,
  } as any);
  const multiCoreJson: any = await multiCoreCreateRes.json();
  check('8d. Multi-shop Core checkout creates stacked parent total 128,000', [multiCoreCreateRes.status, multiCoreJson?.parent_order?.total_amount], [200, 128000]);

  const payCoreRes = await sellerOrdersMultiPayCorePost({
    request: new Request(`https://test.local/api/seller-orders/multi/${multiCoreJson.parent_order.id}/pay-core`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${buyer2Token}` },
    }),
    params: { id: multiCoreJson.parent_order.id },
    env,
  } as any);
  const payCoreJson: any = await payCoreRes.json();
  const buyer2BalAfter = sqlite.prepare("SELECT balance FROM members WHERE id = 'mem_b2'").get() as any;
  check('8e. Multi-shop pay-core settles exact 128,000 Core (500k->372k)', [payCoreRes.status, payCoreJson?.total_paid, buyer2BalAfter?.balance], [200, 128000, 372000]);

  // 9. Point #4: escrow_service release awards positive trust based on PRE-DISCOUNT gross >= 10,000
  sqlite.exec(`
    INSERT INTO members (id, username, email, role, status, trust_score) VALUES ('mem_b3', 'buyerthree', 'b3@example.com', 'MEMBER', 'ACTIVE', 70);
    INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, discount_core, voucher_code, payment_method, payment_channel, status) VALUES
      ('ord_trust_high', 'ORD-TH1', 'mem_b3', 'sel_2', 'prod_3', 'Trust High Pre-Disc', 8000, 3000, 'BETA5K', 'QR_SEPAY', 'DIRECT_SEPAY', 'PAID'),
      ('ord_trust_low', 'ORD-TL1', 'mem_b3', 'sel_2', 'prod_3', 'Trust Low Pre-Disc', 8000, 1000, 'BETA5K', 'QR_SEPAY', 'DIRECT_SEPAY', 'PAID');
  `);
  const trustBefore = (sqlite.prepare("SELECT trust_score FROM members WHERE id = 'mem_b3'").get() as any).trust_score;
  await confirmReceivedAndRelease(db, 'ord_trust_low', 'mem_b3', 'buyerthree');
  const trustAfterLow = (sqlite.prepare("SELECT trust_score FROM members WHERE id = 'mem_b3'").get() as any).trust_score;
  await confirmReceivedAndRelease(db, 'ord_trust_high', 'mem_b3', 'buyerthree');
  const trustAfterHigh = (sqlite.prepare("SELECT trust_score FROM members WHERE id = 'mem_b3'").get() as any).trust_score;
  check('9. Trust awards on gross=11,000 (>=10k) and skips on gross=9,000 (<10k)', [trustAfterLow === trustBefore, trustAfterHigh > trustBefore], [true, true]);

  // 10. Verify Admin Policy PUT + Admin Delete (soft suspend when redemptions exist)
  const policyPutRes = await adminSellerVouchersPolicyPut({
    request: new Request('https://test.local/api/admin/seller-vouchers', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ max_active_per_shop: 8, max_percent_discount: 70, allow_platform_shop_stacking: true }),
    }),
    env,
  } as any);
  const policyPutJson: any = await policyPutRes.json();
  check('10a. Admin Policy PUT saves custom thresholds', [policyPutRes.status, policyPutJson?.policy?.max_active_per_shop], [200, 8]);

  const delUsedRes: any = await (
    await adminSellerVoucherDelete({
      request: new Request(`https://test.local/api/admin/seller-vouchers/${vAlphaId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      params: { id: vAlphaId },
      env,
    } as any)
  ).json();
  check('10b. Admin DELETE on redeemed voucher performs soft-suspend', delUsedRes?.softDeleted, true);

  let failed = 0;
  for (const r of results) {
    console.log(`${r.pass ? '[PASS]' : '[FAIL]'} ${r.name}`);
    if (!r.pass) {
      failed++;
      console.log('  Expected:', JSON.stringify(r.expected));
      console.log('  Actual:  ', JSON.stringify(r.actual));
    }
  }
  console.log(`\nPhase 2 Shop Vouchers Summary: ${results.length - failed}/${results.length} passed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('[test_shop_vouchers_phase2] Fatal:', err);
  process.exit(1);
});
