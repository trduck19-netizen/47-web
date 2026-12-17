import { DatabaseSync } from 'node:sqlite';
import { ensureSchemaUpgrades } from '../../functions/services/d1_service';
import {
  claimPlatformVoucherSlot,
  recordPlatformVoucherSubsidy,
  validatePlatformVoucher,
} from '../../functions/services/voucher_helper';
import { onRequestGet as vouchersGet, onRequestPost as vouchersPost } from '../../functions/api/vouchers/index';
import { onRequestPut as voucherPut, onRequestDelete as voucherDelete } from '../../functions/api/vouchers/[id]';
import { onRequestPost as voucherVerifyPost } from '../../functions/api/vouchers/verify';
import { voucherService } from '../../src/services/voucherService';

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
  const random = 'p1voucher123';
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
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS games (id TEXT PRIMARY KEY, slug TEXT UNIQUE, name TEXT, icon_url TEXT, created_at TEXT);
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      member_id TEXT,
      voucher_code TEXT,
      total_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PROCESSING',
      created_at TEXT,
      updated_at TEXT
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
      buyer_member_id TEXT,
      seller_id TEXT,
      price_core INTEGER DEFAULT 0,
      discount_core INTEGER DEFAULT 0,
      voucher_code TEXT,
      status TEXT DEFAULT 'PAID',
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS seller_parent_orders (
      id TEXT PRIMARY KEY,
      parent_order_code TEXT,
      buyer_member_id TEXT,
      total_amount INTEGER DEFAULT 0,
      status TEXT DEFAULT 'PENDING_PAYMENT',
      created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS security_audit_logs (
      id TEXT PRIMARY KEY, actor_name TEXT, actor_email TEXT, actor_ip TEXT,
      action TEXT, target_id TEXT, severity TEXT, details TEXT, created_at TEXT
    );
  `);

  const legacyShipType = 'free' + 'ship';
  const legacyShipCode = `${legacyShipType.toUpperCase()}30K`;
  sqlite.exec(`
    INSERT INTO vouchers (id, code, voucher_type, discount_type, discount_value, min_order_amount, is_active) VALUES
      ('v_free_01', '${legacyShipCode}', '${legacyShipType}', 'fixed', 30000, 100000, 1),
      ('v_disc_01', 'MALL50K', 'discount', 'fixed', 50000, 200000, 1);
    INSERT INTO seller_vouchers (id, seller_id, code, title, discount_type, discount_value, is_active) VALUES
      ('sv_legacy_active', 'sel_1', 'OLDSHOP10', 'Legacy Active Shop Voucher', 'FIXED', 10000, 1),
      ('sv_legacy_paused', 'sel_1', 'OLDPAUSED', 'Legacy Paused Shop Voucher', 'FIXED', 5000, 0);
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
  const { sqlite, db } = createSqliteD1Adapter();
  await ensureSchemaUpgrades(db);

  const jwtSecret = 'voucher_p1_jwt_secret_1234567890';
  const nowIso = new Date().toISOString();

  await db
    .prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'SUPER_ADMIN', 'ACTIVE', 500000, ?, ?)`)
    .bind('mem_admin', 'admin1', 'Admin One', 'admin1@example.com', nowIso, nowIso)
    .run();
  await db
    .prepare(`INSERT INTO members (id, username, display_name, email, role, status, balance, created_at, updated_at) VALUES (?, ?, ?, ?, 'MEMBER', 'ACTIVE', 500000, ?, ?)`)
    .bind('mem_buyer', 'buyer1', 'Buyer One', 'buyer1@example.com', nowIso, nowIso)
    .run();

  const adminTok = await mintEdgeSessionToken('mem_admin', jwtSecret);
  await db.prepare('UPDATE members SET session_token = ? WHERE id = ?').bind(adminTok, 'mem_admin').run();

  const env = { DB: db, JWT_SECRET: jwtSecret };

  // 1. Verify Migration 0065: legacy vouchers deactivated + grandfather active seller_vouchers
  const mig65Row = await db.prepare("SELECT id FROM schema_migrations WHERE id = '0065_digital_voucher_ecosystem_v1'").first<any>();
  check('0065_migration_recorded', Boolean(mig65Row?.id), true);

  const legacyRows = await db.prepare("SELECT id, is_active FROM vouchers WHERE id IN ('v_free_01', 'v_disc_01') ORDER BY id").all<any>();
  check('legacy_presets_soft_disabled', legacyRows.results.map((r: any) => r.is_active), [0, 0]);

  const gfRows = await db.prepare("SELECT id, admin_status, reviewed_by FROM seller_vouchers ORDER BY id").all<any>();
  const gfActive = gfRows.results.find((r: any) => r.id === 'sv_legacy_active');
  const gfPaused = gfRows.results.find((r: any) => r.id === 'sv_legacy_paused');
  check('grandfather_active_seller_voucher_approved', gfActive?.admin_status, 'APPROVED');
  check('grandfather_paused_seller_voucher_kept_pending', gfPaused?.admin_status, 'PENDING');

  // 2. Verify GET /api/vouchers returns 0 legacy items by default
  const initGetRes = await vouchersGet({
    request: new Request('https://example.com/api/vouchers'),
    env,
  } as any);
  const initGetJson: any = await initGetRes.json();
  check('public_vouchers_initially_empty_no_legacy', initGetJson.data?.length, 0);

  // 3. Reject legacy shipping voucher type creation via POST /api/vouchers
  const legacyPostRes = await vouchersPost({
    request: new Request('https://example.com/api/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ code: 'SHIP99', voucher_type: 'free' + 'ship', discount_value: 20000 }),
    }),
    env,
  } as any);
  check('reject_legacy_ship_voucher_creation', legacyPostRes.status, 400);

  // 4. Create real Digital Platform Voucher in D1
  const createRes = await vouchersPost({
    request: new Request('https://example.com/api/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({
        code: 'DIGI20K',
        title: 'Digital Goods 20K Deal',
        description: 'Save 20,000 Core on digital product orders from 100,000 Core',
        discount_type: 'fixed',
        discount_value: 20000,
        min_order_amount: 100000,
        usage_limit: 5,
        per_user_limit: 1,
        scope_type: 'digital_only',
        badge_text: 'Digital Platform Voucher',
      }),
    }),
    env,
  } as any);
  const createJson: any = await createRes.json();
  check('create_platform_voucher_d1_status', createRes.status, 201);
  const createdId = createJson.data?.id;
  check('create_platform_voucher_d1_code', createJson.data?.code, 'DIGI20K');

  // 5. Verify PUT /api/vouchers/:id updates D1 persisted title & discount_value
  const putRes = await voucherPut({
    request: new Request(`https://example.com/api/vouchers/${createdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ title: 'Digital Pro 25K Deal', discount_value: 25000 }),
    }),
    params: { id: createdId },
    env,
  } as any);
  const putJson: any = await putRes.json();
  check('update_platform_voucher_d1', [putRes.status, putJson.data?.discount_value], [200, 25000]);

  // 6. Verify pre-discount gross rule & digital_only check via /api/vouchers/verify
  const verifyFailLow = await voucherVerifyPost({
    request: new Request('https://example.com/api/vouchers/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'DIGI20K', order_amount: 99999, is_physical: false, member_id: 'mem_buyer' }),
    }),
    env,
  } as any);
  const verifyFailLowJson: any = await verifyFailLow.json();
  check('verify_fails_below_min_gross', verifyFailLowJson.valid, false);

  const verifyFailPhys = await voucherVerifyPost({
    request: new Request('https://example.com/api/vouchers/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'DIGI20K', order_amount: 120000, is_physical: true, member_id: 'mem_buyer' }),
    }),
    env,
  } as any);
  const verifyFailPhysJson: any = await verifyFailPhys.json();
  check('verify_digital_only_blocks_physical', verifyFailPhysJson.valid, false);

  const verifyOk = await voucherVerifyPost({
    request: new Request('https://example.com/api/vouchers/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'DIGI20K', order_amount: 100000, is_physical: false, member_id: 'mem_buyer' }),
    }),
    env,
  } as any);
  const verifyOkJson: any = await verifyOk.json();
  check('verify_passes_at_exact_min_gross', [verifyOkJson.valid, verifyOkJson.data?.discount_amount], [true, 25000]);

  // 7. Anti-race per_user_limit + platform_voucher_ledger recording
  const slot1 = await claimPlatformVoucherSlot(db, {
    voucherId: createdId,
    code: 'DIGI20K',
    orderId: 'ord_p1_001',
    memberId: 'mem_buyer',
    discountAmount: 25000,
    perUserLimit: 1,
  });
  check('claim_slot_1_succeeds', slot1.ok, true);

  const slot2 = await claimPlatformVoucherSlot(db, {
    voucherId: createdId,
    code: 'DIGI20K',
    orderId: 'ord_p1_002',
    memberId: 'mem_buyer',
    discountAmount: 25000,
    perUserLimit: 1,
  });
  check('claim_slot_2_blocked_by_per_user_limit', slot2.ok, false);

  // Direct constraint race test: force inserting duplicate slot_no=1 for same (voucher_id, member_id)
  let uniqueConstraintTriggered = false;
  try {
    await db
      .prepare("INSERT INTO voucher_redemptions (id, order_id, code, member_id, voucher_id, slot_no) VALUES ('vred_dup', 'ord_p1_003', 'DIGI20K', 'mem_buyer', ?, 1)")
      .bind(createdId)
      .run();
  } catch (e: any) {
    uniqueConstraintTriggered = String(e?.message || '').includes('UNIQUE');
  }
  check('db_unique_index_blocks_slot_race', uniqueConstraintTriggered, true);

  const ledRes = await recordPlatformVoucherSubsidy(db, {
    voucherId: createdId,
    voucherCode: 'DIGI20K',
    orderId: 'ord_p1_001',
    orderTable: 'orders',
    buyerMemberId: 'mem_buyer',
    platformDiscountCore: 25000,
    grossAmountCore: 100000,
    netAmountCore: 75000,
  });
  const ledRow = await db.prepare("SELECT voucher_code, platform_discount_core, gross_amount_core, net_amount_core FROM platform_voucher_ledger WHERE order_id = 'ord_p1_001'").first<any>();
  check('platform_voucher_ledger_recorded', [ledRes.recorded, ledRow?.voucher_code, ledRow?.platform_discount_core], [true, 'DIGI20K', 25000]);

  // 8. Soft-delete voucher that has ledger/redemption references vs hard-delete unreferenced voucher
  const softDelRes = await voucherDelete({
    request: new Request(`https://example.com/api/vouchers/${createdId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    }),
    params: { id: createdId },
    env,
  } as any);
  const softDelJson: any = await softDelRes.json();
  const afterSoft = await db.prepare('SELECT is_active FROM vouchers WHERE id = ?').bind(createdId).first<any>();
  check('referenced_voucher_soft_deleted', [softDelJson.softDeleted, afterSoft?.is_active], [true, 0]);

  // Unreferenced voucher -> hard delete
  const unrefCreate = await vouchersPost({
    request: new Request('https://example.com/api/vouchers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
      body: JSON.stringify({ code: 'TEMP10', title: 'Temp', discount_value: 10000 }),
    }),
    env,
  } as any);
  const unrefJson: any = await unrefCreate.json();
  const hardDelRes = await voucherDelete({
    request: new Request(`https://example.com/api/vouchers/${unrefJson.data.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminTok}` },
    }),
    params: { id: unrefJson.data.id },
    env,
  } as any);
  const hardDelJson: any = await hardDelRes.json();
  check('unreferenced_voucher_hard_deleted', hardDelJson.softDeleted, false);

  // 9. Frontend stacking service check (2-tier platform + shop, no negative total)
  const stack = voucherService.calculateStacking({
    productTotal: 100000,
    platformVoucher: {
      id: 'p1', code: 'SAN20', title: 'San 20K', description: '', voucherType: 'platform',
      discountType: 'fixed', discountValue: 20000, minOrderValue: 0, scopeType: 'digital_only',
      totalUsage: 10, usedCount: 0, startDate: '', endDate: '', isActive: true,
    },
    shopVoucher: {
      id: 's1', code: 'SHOP10', title: 'Shop 10%', description: '', voucherType: 'shop',
      discountType: 'percent', discountValue: 10, maxDiscount: 15000, minOrderValue: 0, scopeType: 'all',
      totalUsage: 10, usedCount: 0, startDate: '', endDate: '', isActive: true,
    },
  });
  check('frontend_two_tier_stacking_math', [stack.shopDiscount, stack.platformDiscount, stack.finalTotal], [10000, 20000, 70000]);

  sqlite.close();

  const failed = results.filter((r) => !r.pass);
  for (const r of results) {
    console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name} | actual=${JSON.stringify(r.actual)} | expected=${JSON.stringify(r.expected)}`);
  }
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) process.exit(1);
}

main().catch((err) => {
  console.error('TEST_ERROR:', err);
  process.exit(1);
});
