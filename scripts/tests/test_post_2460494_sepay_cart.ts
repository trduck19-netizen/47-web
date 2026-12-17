/**
 * Automated Regression & Hardening Test Suite (Post-2460494):
 * §1 Platform SePay Purge & Hardening + §7 Cart Orphan Pruning & Real Thumbnail Hydration
 *
 * Covers:
 * (a) Migration 0073_purge_unverified_sepay_and_orphan_carts:
 *     - Purges 10004681879 / SEPAY_KEY_MUSE_ACTIVE / 0987654321 / 0900000001 from
 *       wcg_admin_sepay_v4, wcg_admin_sepay_private_v1, wcg_sepay_config_v1, and wcg_master_state_v4
 *     - Deletes orphan cart_items (missing member or missing product), orphan seller_product_media,
 *       and orphan seller_sepay_configs while preserving real records
 *     - Preserves valid owner-configured SePay credentials untouched
 * (b) GET/PUT /api/admin/sepay/config, POST /api/admin/automation/test, POST /api/sync, and UI services:
 *     - Empty disconnected default on fresh DB
 *     - Rejects SEPAY_KEY_MUSE_ACTIVE & dummy placeholders (treats as "")
 *     - Forces isConnected: false & isActive: false when incomplete
 *     - Clears key & deletes private/legacy settings on explicit apiKey: "" or clearConfig: true
 *     - /api/admin/automation/test rejects dummy keys, supports pre-save body.apiKey, and NEVER mutates wcg_admin_sepay_v4
 *     - /api/sync strips masked •••• and dummy keys + unverified account numbers
 * (c) GET /api/cart, POST /api/cart/sync, and src/services/cartService.ts:
 *     - Prunes deleted/rejected products from cart_items & omits from response
 *     - Hydrates live cover_url / cover_image_url over stale 600x600 / red-block URLs
 *     - Client cartService purges known deleted test patterns & replaces local stale items on server sync
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ensureSchemaUpgrades,
  invalidateSettingMemoryCache,
  resetSchemaUpgradesCacheForTest,
  runMigration0073PurgeUnverifiedSepayAndOrphanCarts,
} from '../../functions/services/d1_service';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  onRequestGet as getSepayConfig,
  onRequestPut as putSepayConfig,
} from '../../functions/api/admin/sepay/config';
import { onRequestPost as postAutomationTest } from '../../functions/api/admin/automation/test';
import { onRequestGet as getSync, onRequestPost as postSync } from '../../functions/api/sync';
import { onRequestGet as getCart } from '../../functions/api/cart/index';
import { onRequestPost as postCartSync } from '../../functions/api/cart/sync';
import { cartService, isDeletedTestCartItem } from '../../src/services/cartService';

const TEST_ADMIN_KEY = 'TEST_ADMIN_MASTER_SECRET_99887766';
const TEST_SYNC_SECRET = 'TEST_SYNC_MASTER_SECRET_99887766';
const TEST_JWT_SECRET = 'TEST_JWT_SIGNING_SECRET_99887766';

function createInMemoryD1(): { db: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:');

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      executed_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS system_snapshots (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS soft_deletes (
      id TEXT PRIMARY KEY,
      entity_type TEXT,
      entity_id TEXT,
      entity_slug TEXT,
      is_active INTEGER DEFAULT 1,
      deleted_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id TEXT PRIMARY KEY,
      actor_name TEXT,
      actor_email TEXT,
      action TEXT,
      target_id TEXT,
      target_user TEXT,
      severity TEXT,
      ip_address TEXT,
      details_json TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS mission_ai_api_keys (
      id TEXT PRIMARY KEY,
      name TEXT,
      key_prefix TEXT,
      api_key_hash TEXT,
      scopes TEXT,
      is_active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      username TEXT,
      email TEXT,
      display_name TEXT,
      role TEXT DEFAULT 'member',
      status TEXT DEFAULT 'ACTIVE',
      wallet_balance INTEGER DEFAULT 0,
      session_token TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS sellers (
      id TEXT PRIMARY KEY,
      owner_member_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_disputes (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL DEFAULT '',
      buyer_member_id TEXT NOT NULL DEFAULT '',
      seller_id TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      detail TEXT DEFAULT NULL,
      seller_response TEXT DEFAULT NULL,
      seller_replacement_code TEXT DEFAULT NULL,
      seller_responded_at TEXT DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolution TEXT DEFAULT NULL,
      resolved_by TEXT DEFAULT NULL,
      resolution_note TEXT DEFAULT NULL,
      is_flagged_abusive INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_products (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      game_slug TEXT NOT NULL DEFAULT 'general',
      game_name TEXT DEFAULT 'General',
      name TEXT NOT NULL,
      cover_url TEXT NOT NULL DEFAULT '',
      price_core INTEGER NOT NULL DEFAULT 10000,
      product_type TEXT DEFAULT 'digital',
      status TEXT NOT NULL DEFAULT 'APPROVED',
      deleted_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS store_products (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      current_price INTEGER NOT NULL DEFAULT 10000,
      stock_quantity INTEGER NOT NULL DEFAULT 10,
      is_active INTEGER NOT NULL DEFAULT 1,
      cover_image_url TEXT DEFAULT '',
      game_icon_url TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      product_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      price_core INTEGER NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      variant_id TEXT,
      variant_name TEXT,
      attributes_json TEXT,
      product_type TEXT DEFAULT 'digital',
      weight_grams INTEGER DEFAULT 0,
      cover_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS seller_product_media (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      seller_id TEXT,
      media_url TEXT
    );
    CREATE TABLE IF NOT EXISTS seller_sepay_configs (
      seller_id TEXT PRIMARY KEY,
      bank_name TEXT,
      account_number TEXT,
      is_enabled INTEGER DEFAULT 0
    );
  `);

  // Pre-seed historical migrations so ensureSchemaUpgrades runs Migration 0073 cleanly on focused schema
  const priorMigrations = [
    'core_subschemas_v1',
    'fix_metadata_and_giveaways_v2',
    'heal_and_restore_wallets_v6',
    '0029_seed_multi_industry_categories_v1',
    '0031_purge_test_products_v1',
    '0032_purge_store_products_test_v1',
    '0033_product_reviews_and_escrow_v1',
    '0044_seller_disputes_columns_v1',
    '0054_seller_storefront_branding_v1',
    '0055_multi_industry_seller_products_v1',
    '0070_scam_risk_dot2_prep',
    '0071_scam_risk_dot2_appeals_and_sync',
  ];
  const insMig = sqlite.prepare('INSERT OR IGNORE INTO schema_migrations (id) VALUES (?)');
  for (const m of priorMigrations) {
    insMig.run(m);
  }

  const buildBound = (sql: string, args: any[]) => ({
    async first<T = any>(colName?: string): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...args) as any;
      if (!row) return null;
      if (colName) return (row[colName] as T) ?? null;
      return row as T;
    },
    async all<T = any>(): Promise<{ results: T[]; success: boolean; meta: any }> {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...args);
      return { results: (rows as T[]) || [], success: true, meta: { changes: 0 } };
    },
    async run(): Promise<{ success: boolean; meta: any }> {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...args);
      return {
        success: true,
        meta: { changes: Number(info?.changes || 0), last_row_id: Number(info?.lastInsertRowid || 0) },
      };
    },
  });

  const db = {
    prepare(sql: string) {
      return {
        ...buildBound(sql, []),
        bind(...args: any[]) {
          return buildBound(sql, args);
        },
      };
    },
    async batch(stmts: any[]) {
      const out: any[] = [];
      for (const s of stmts) {
        out.push(await s.run());
      }
      return out;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 1 };
    },
  } as unknown as D1Database;

  return { db, sqlite };
}

async function runSuite() {
  let passed = 0;
  const check = (name: string, cond: boolean, detail?: any) => {
    if (!cond) {
      console.error(`❌ FAIL: ${name}`, detail !== undefined ? detail : '');
      process.exit(1);
    }
    passed++;
    console.log(`✅ PASS [${passed}]: ${name}`);
  };

  // =========================================================================
  // (a) Migration 0073 SQL / Config Purge & Orphan Cleanup
  // =========================================================================
  {
    invalidateSettingMemoryCache();
    resetSchemaUpgradesCacheForTest();
    const { db, sqlite } = createInMemoryD1();

    // Seed tainted SePay settings & master state
    sqlite
      .prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)')
      .run(
        'wcg_admin_sepay_v4',
        JSON.stringify({
          bankName: 'TPBank',
          accountNumber: '10004681879',
          bankAccount: 'CODE GAME SHOP',
          isConnected: true,
          isActive: true,
          paymentPrefix: 'WCG',
        })
      );
    sqlite
      .prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)')
      .run('wcg_admin_sepay_private_v1', JSON.stringify({ apiKey: 'SEPAY_KEY_MUSE_ACTIVE' }));
    sqlite
      .prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)')
      .run('wcg_sepay_config_v1', JSON.stringify({ accountNumber: '0987654321', apiToken: 'SEPAY_KEY_MUSE_ACTIVE' }));
    sqlite
      .prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)')
      .run(
        'wcg_master_state_v4',
        JSON.stringify({
          timestamp: '2026-12-04T00:00:00Z',
          sepay: {
            bankName: 'TPBank',
            accountNumber: '10004681879',
            apiKey: 'SEPAY_KEY_MUSE_ACTIVE',
            isConnected: true,
          },
        })
      );

    // Seed real & orphan entities
    sqlite.prepare("INSERT INTO members (id, username, email) VALUES ('mem_1', 'wilson', 'wilson@example.com')").run();
    sqlite.prepare("INSERT INTO sellers (id, owner_member_id, name, slug) VALUES ('sel_1', 'mem_1', 'Real Shop', 'real-shop')").run();
    sqlite
      .prepare(
        "INSERT INTO seller_products (id, seller_id, name, cover_url, price_core, status) VALUES ('sprod_1', 'sel_1', 'Real Pack', 'https://cdn.example.com/real.webp', 50000, 'APPROVED')"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO store_products (id, title, current_price, cover_image_url) VALUES ('sp_1', 'Store Pack', 25000, 'https://cdn.example.com/store.webp')"
      )
      .run();

    // Cart items: 1 orphan user, 1 orphan deleted product, 2 valid
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity) VALUES ('c_orphan_usr', 'deleted_usr_99', 'sprod_1', 'sel_1', 'Real Pack', 50000, 1)"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity) VALUES ('c_orphan_prod', 'mem_1', 'sprod_deleted_99', 'sel_1', 'CartFix TEST Product', 10000, 1)"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity) VALUES ('c_valid_1', 'mem_1', 'sprod_1', 'sel_1', 'Real Pack', 50000, 2)"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity) VALUES ('c_valid_2', 'mem_1', 'sp_1', 'official', 'Store Pack', 25000, 1)"
      )
      .run();

    // Media & Seller SePay configs: 1 orphan + 1 valid each
    sqlite
      .prepare("INSERT INTO seller_product_media (id, product_id, seller_id, media_url) VALUES ('m_orphan', 'sprod_deleted_99', 'sel_1', '/product-media/orphan.webp')")
      .run();
    sqlite
      .prepare("INSERT INTO seller_product_media (id, product_id, seller_id, media_url) VALUES ('m_valid', 'sprod_1', 'sel_1', '/product-media/valid.webp')")
      .run();
    sqlite
      .prepare("INSERT INTO seller_sepay_configs (seller_id, bank_name, account_number) VALUES ('sel_deleted_99', 'MBBank', '0900000001')")
      .run();
    sqlite
      .prepare("INSERT INTO seller_sepay_configs (seller_id, bank_name, account_number) VALUES ('sel_1', 'Vietcombank', '9988776655')")
      .run();

    await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);

    const migRow = sqlite
      .prepare("SELECT id FROM schema_migrations WHERE id = '0073_purge_unverified_sepay_and_orphan_carts'")
      .get() as any;
    check('Migration 0073 records schema_migrations entry', migRow?.id === '0073_purge_unverified_sepay_and_orphan_carts');

    const privAfter = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1'").get();
    const legacyAfter = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_sepay_config_v1'").get();
    check('Migration 0073 deletes tainted wcg_admin_sepay_private_v1 & wcg_sepay_config_v1', !privAfter && !legacyAfter);

    const v4AfterRaw = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4'").get() as any;
    const v4After = JSON.parse(v4AfterRaw.value);
    check(
      'Migration 0073 resets wcg_admin_sepay_v4 to disconnected empty JSON with paymentPrefix UM',
      v4After.bankName === '' &&
        v4After.accountNumber === '' &&
        v4After.bankAccount === '' &&
        v4After.accountHolder === '' &&
        v4After.apiKey === '' &&
        v4After.isConnected === false &&
        v4After.isActive === false &&
        v4After.hasApiKey === false &&
        v4After.paymentPrefix === 'UM',
      v4After
    );

    const masterAfter = JSON.parse(
      (sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_master_state_v4'").get() as any).value
    );
    check(
      'Migration 0073 scrubs sepay inside wcg_master_state_v4',
      masterAfter.sepay.accountNumber === '' && masterAfter.sepay.apiKey === '' && masterAfter.sepay.isConnected === false,
      masterAfter.sepay
    );

    const remainingCartIds = (sqlite.prepare('SELECT id FROM cart_items ORDER BY id').all() as any[]).map((r) => r.id);
    check(
      'Migration 0073 deletes orphan user & orphan product cart_items while keeping valid rows',
      JSON.stringify(remainingCartIds) === JSON.stringify(['c_valid_1', 'c_valid_2']),
      remainingCartIds
    );

    // Koda §4: dead DELETE FROM seller_product_media removed (prod D1 stores media in seller_media_assets, verified 0 orphans)
    const remainingMediaIds = (sqlite.prepare('SELECT id FROM seller_product_media ORDER BY id').all() as any[]).map((r) => r.id);
    check(
      'Migration 0073 does not run dead seller_product_media DELETE (Koda §4)',
      JSON.stringify(remainingMediaIds) === JSON.stringify(['m_orphan', 'm_valid']),
      remainingMediaIds
    );

    const remainingSellerSepay = (sqlite.prepare('SELECT seller_id FROM seller_sepay_configs ORDER BY seller_id').all() as any[]).map(
      (r) => r.seller_id
    );
    check(
      'Migration 0073 deletes orphan seller_sepay_configs while keeping valid seller config',
      JSON.stringify(remainingSellerSepay) === JSON.stringify(['sel_1']),
      remainingSellerSepay
    );

    // Verify real owner-configured SePay credentials are NOT deleted if Migration 0073 runs again
    sqlite
      .prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_admin_sepay_v4', ?)")
      .run(
        JSON.stringify({
          bankName: 'ACB',
          accountNumber: '8866442200',
          bankAccount: 'WILSON OWNER',
          apiKey: 'SP_REAL_OWNER_TOKEN_88776655',
          isConnected: true,
        })
      );
    sqlite
      .prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_admin_sepay_private_v1', ?)")
      .run(JSON.stringify({ apiKey: 'SP_REAL_OWNER_TOKEN_88776655' }));
    await runMigration0073PurgeUnverifiedSepayAndOrphanCarts(db);
    const preservedPriv = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1'").get() as any;
    check(
      'Migration 0073 preserves legitimate owner SePay configuration',
      Boolean(preservedPriv) && JSON.parse(preservedPriv.value).apiKey === 'SP_REAL_OWNER_TOKEN_88776655'
    );
  }

  // =========================================================================
  // (b) GET/PUT /api/admin/sepay/config + /api/admin/automation/test + /api/sync
  // =========================================================================
  {
    invalidateSettingMemoryCache();
    resetSchemaUpgradesCacheForTest();
    const { db, sqlite } = createInMemoryD1();
    const env: any = {
      DB: db,
      ADMIN_API_KEY: TEST_ADMIN_KEY,
      SYNC_SECRET: TEST_SYNC_SECRET,
      JWT_SECRET: TEST_JWT_SECRET,
    };

    // 1. Fresh GET /api/admin/sepay/config -> completely empty & disconnected
    const getRes1 = await getSepayConfig({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay/config', {
        headers: { Authorization: `Bearer ${TEST_ADMIN_KEY}` },
      }),
      env,
    } as any);
    const getJson1 = await getRes1.json();
    check(
      'GET /api/admin/sepay/config defaults to empty & disconnected',
      getRes1.status === 200 &&
        getJson1.success === true &&
        getJson1.config.bankName === '' &&
        getJson1.config.accountNumber === '' &&
        getJson1.config.bankAccount === '' &&
        getJson1.config.apiKey === '' &&
        getJson1.config.hasApiKey === false &&
        getJson1.config.isConnected === false &&
        getJson1.config.isActive === false &&
        getJson1.config.paymentPrefix === 'UM',
      getJson1
    );

    // 2. PUT /api/admin/sepay/config rejects SEPAY_KEY_MUSE_ACTIVE (treats as "") & forces isConnected: false
    const putDummyRes = await putSepayConfig({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ADMIN_KEY}`,
        },
        body: JSON.stringify({
          bankName: 'MBBank',
          accountNumber: '8888999911',
          bankAccount: 'WILSON STORE',
          apiKey: 'SEPAY_KEY_MUSE_ACTIVE',
          isConnected: true,
          isActive: true,
        }),
      }),
      env,
    } as any);
    const putDummyJson = await putDummyRes.json();
    check(
      'PUT /api/admin/sepay/config rejects SEPAY_KEY_MUSE_ACTIVE and forces isConnected=false',
      putDummyRes.status === 200 &&
        putDummyJson.config.apiKey === '' &&
        putDummyJson.config.hasApiKey === false &&
        putDummyJson.config.isConnected === false &&
        putDummyJson.config.isActive === false,
      putDummyJson
    );

    // 3. PUT /api/admin/sepay/config forces isConnected: false when bankName or accountNumber missing
    const putIncompleteRes = await putSepayConfig({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ADMIN_KEY}`,
        },
        body: JSON.stringify({
          bankName: 'MBBank',
          accountNumber: '',
          bankAccount: 'WILSON STORE',
          apiKey: 'SP_LIVE_VALID_TOKEN_88776655',
          isConnected: true,
        }),
      }),
      env,
    } as any);
    const putIncompleteJson = await putIncompleteRes.json();
    check(
      'PUT /api/admin/sepay/config forces isConnected=false when accountNumber is empty',
      putIncompleteJson.config.hasApiKey === true &&
        putIncompleteJson.config.isConnected === false &&
        putIncompleteJson.config.isActive === false,
      putIncompleteJson
    );

    // 4. PUT /api/admin/sepay/config with complete valid credentials succeeds & masks key
    const putValidRes = await putSepayConfig({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ADMIN_KEY}`,
        },
        body: JSON.stringify({
          bankName: 'MBBank',
          accountNumber: '8888999911',
          bankAccount: 'WILSON STORE',
          apiKey: 'SP_LIVE_VALID_TOKEN_88776655',
          isConnected: true,
        }),
      }),
      env,
    } as any);
    const putValidJson = await putValidRes.json();
    check(
      'PUT /api/admin/sepay/config saves complete valid config and returns masked key',
      putValidJson.config.hasApiKey === true &&
        putValidJson.config.isConnected === true &&
        putValidJson.config.apiKey === 'SP_L••••••••6655',
      putValidJson
    );

    // 5. PUT /api/admin/sepay/config with explicit apiKey: "" clears key and DELETEs private/legacy rows
    sqlite
      .prepare("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('wcg_sepay_config_v1', ?)")
      .run(JSON.stringify({ apiToken: 'OLD_LEGACY_KEY' }));
    const putClearKeyRes = await putSepayConfig({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/sepay/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ADMIN_KEY}`,
        },
        body: JSON.stringify({
          apiKey: '',
        }),
      }),
      env,
    } as any);
    const putClearKeyJson = await putClearKeyRes.json();
    const privRowAfterClear = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1'").get();
    const legRowAfterClear = sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_sepay_config_v1'").get();
    check(
      'PUT /api/admin/sepay/config with apiKey: "" clears key, deletes private/legacy rows, and forces isConnected=false',
      putClearKeyJson.config.apiKey === '' &&
        putClearKeyJson.config.hasApiKey === false &&
        putClearKeyJson.config.isConnected === false &&
        putClearKeyJson.config.isActive === false &&
        !privRowAfterClear &&
        !legRowAfterClear,
      putClearKeyJson
    );

    // 6. POST /api/admin/automation/test rejects SEPAY_KEY_MUSE_ACTIVE & does NOT mutate wcg_admin_sepay_v4 on 200
    const beforeTestSetting = (sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4'").get() as any)
      ?.value;
    const testDummyRes = await postAutomationTest({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/automation/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TEST_ADMIN_KEY}`,
        },
        body: JSON.stringify({ serviceId: 'sepay', apiKey: 'SEPAY_KEY_MUSE_ACTIVE' }),
      }),
      env,
    } as any);
    const testDummyJson = await testDummyRes.json();
    check(
      'POST /api/admin/automation/test rejects SEPAY_KEY_MUSE_ACTIVE with success=false',
      testDummyJson.success === false,
      testDummyJson
    );

    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: any) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.includes('my.sepay.vn/userapi/transactions/list')) {
          return new Response(JSON.stringify({ status: 200, transactions: [] }), { status: 200 });
        }
        return new Response('Not found', { status: 404 });
      }) as any;

      const testPreSaveRes = await postAutomationTest({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/automation/test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${TEST_ADMIN_KEY}`,
          },
          body: JSON.stringify({ serviceId: 'sepay', apiKey: 'SP_LIVE_PRE_SAVE_TOKEN_99' }),
        }),
        env,
      } as any);
      const testPreSaveJson = await testPreSaveRes.json();
      const afterTestSetting = (sqlite.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4'").get() as any)
        ?.value;
      check(
        'POST /api/admin/automation/test accepts pre-save body.apiKey and does NOT mutate wcg_admin_sepay_v4',
        testPreSaveJson.success === true && afterTestSetting === beforeTestSetting,
        { testPreSaveJson, beforeTestSetting, afterTestSetting }
      );
    } finally {
      globalThis.fetch = origFetch;
    }

    // 7. POST /api/sync blocks client re-injection of 10004681879 / SEPAY_KEY_MUSE_ACTIVE / masked ••••
    const postSyncRes = await postSync({
      request: new Request('https://admin-universal-mall.pages.dev/api/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Sync-Key': TEST_SYNC_SECRET,
          Authorization: `Bearer ${TEST_SYNC_SECRET}`,
        },
        body: JSON.stringify({
          key: 'wcg_admin_sepay_v4',
          data: {
            bankName: 'TPBank',
            accountNumber: '10004681879',
            bankAccount: 'CODE GAME SHOP',
            apiKey: 'SEPAY_KEY_MUSE_ACTIVE',
            isConnected: true,
          },
        }),
      }),
      env,
    } as any);
    check('POST /api/sync returns 200 when scrubbing fake client SePay payload', postSyncRes.status === 200);

    const getSyncSepayRes = await getSync({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?key=wcg_admin_sepay_v4', {
        headers: {
          'X-Sync-Key': TEST_SYNC_SECRET,
          Authorization: `Bearer ${TEST_SYNC_SECRET}`,
        },
      }),
      env,
    } as any);
    const getSyncSepayJson = await getSyncSepayRes.json();
    check(
      'GET /api/sync?key=wcg_admin_sepay_v4 returns clean disconnected SePay after fake sync attempt',
      getSyncSepayRes.status === 200 &&
        getSyncSepayJson.data.accountNumber === '' &&
        getSyncSepayJson.data.bankName === '' &&
        getSyncSepayJson.data.apiKey === '' &&
        getSyncSepayJson.data.isConnected === false,
      getSyncSepayJson
    );
  }

  // =========================================================================
  // (c) /api/cart & /api/cart/sync Orphan Pruning + Live Thumbnail Hydration + cartService
  // =========================================================================
  {
    invalidateSettingMemoryCache();
    resetSchemaUpgradesCacheForTest();
    const { db, sqlite } = createInMemoryD1();
    const env: any = { DB: db, JWT_SECRET: TEST_JWT_SECRET };

    const buyerToken = await createSignedToken('buyer_cart_1', TEST_JWT_SECRET);
    sqlite
      .prepare(
        "INSERT INTO members (id, username, email, display_name, session_token) VALUES ('buyer_cart_1', 'buyer1', 'buyer1@example.com', 'Buyer One', ?)"
      )
      .run(buyerToken);
    sqlite
      .prepare("INSERT INTO sellers (id, owner_member_id, name, slug) VALUES ('sel_live', 'buyer_cart_1', 'Live Seller', 'live-seller')")
      .run();

    // Live APPROVED seller product + REJECTED seller product + live store product
    sqlite
      .prepare(
        "INSERT INTO seller_products (id, seller_id, name, cover_url, price_core, status) VALUES ('sprod_live', 'sel_live', 'Real Account Pack', 'https://cdn.example.com/live-seller-cover.webp', 80000, 'APPROVED')"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO seller_products (id, seller_id, name, cover_url, price_core, status) VALUES ('sprod_rejected', 'sel_live', 'Rejected Pack', 'https://placehold.co/600x600/ff0000/fff', 30000, 'REJECTED')"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO store_products (id, title, current_price, is_active, cover_image_url) VALUES ('sp_live_store', 'Official Game Card', 50000, 1, 'https://cdn.example.com/live-store-cover.webp')"
      )
      .run();

    // Seed cart_items with stale 600x600 covers + rejected product + deleted product
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity, cover_url) VALUES ('ci_1', 'buyer_cart_1', 'sprod_live', 'sel_live', 'Real Account Pack', 80000, 1, 'https://placehold.co/600x600?text=600+x+600')"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity, cover_url) VALUES ('ci_2', 'buyer_cart_1', 'sprod_rejected', 'sel_live', 'Rejected Pack', 30000, 1, 'https://placehold.co/600x600/ff0000/fff')"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity, cover_url) VALUES ('ci_3', 'buyer_cart_1', 'sprod_missing_404', 'sel_live', 'Deleted Item', 20000, 1, 'https://placehold.co/600x600')"
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO cart_items (id, user_id, product_id, seller_id, product_name, price_core, quantity, cover_url) VALUES ('ci_4', 'buyer_cart_1', 'sp_live_store', 'official', 'Official Game Card', 50000, 2, 'https://placehold.co/600x600')"
      )
      .run();

    const getCartRes = await getCart({
      request: new Request('https://universal-mall-shop.pages.dev/api/cart', {
        headers: { Authorization: `Bearer ${buyerToken}` },
      }),
      env,
    } as any);
    const getCartJson = await getCartRes.json();
    const returnedIds = (getCartJson.items || []).map((i: any) => i.productId).sort();
    check(
      'GET /api/cart prunes deleted & rejected products from response',
      getCartRes.status === 200 &&
        getCartJson.success === true &&
        JSON.stringify(returnedIds) === JSON.stringify(['sp_live_store', 'sprod_live']) &&
        getCartJson.totalCount === 3 &&
        getCartJson.subtotal === 180000,
      getCartJson
    );

    const hydratedSellerItem = getCartJson.items.find((i: any) => i.productId === 'sprod_live');
    const hydratedStoreItem = getCartJson.items.find((i: any) => i.productId === 'sp_live_store');
    check(
      'GET /api/cart hydrates live cover_url & cover_image_url over stale 600x600 URLs',
      hydratedSellerItem?.coverUrl === 'https://cdn.example.com/live-seller-cover.webp' &&
        hydratedStoreItem?.coverUrl === 'https://cdn.example.com/live-store-cover.webp',
      { hydratedSellerItem, hydratedStoreItem }
    );

    const dbCartIdsAfterGet = (
      sqlite.prepare("SELECT product_id FROM cart_items WHERE user_id = 'buyer_cart_1' ORDER BY product_id").all() as any[]
    ).map((r) => r.product_id);
    check(
      'GET /api/cart permanently deletes pruned rows from D1 cart_items',
      JSON.stringify(dbCartIdsAfterGet) === JSON.stringify(['sp_live_store', 'sprod_live']),
      dbCartIdsAfterGet
    );

    // POST /api/cart/sync + client cartService sync replacement & deleted test pattern purge
    const storageMap = new Map<string, string>();
    const origWindow = (globalThis as any).window;
    const origLocalStorage = (globalThis as any).localStorage;
    const origFetch = globalThis.fetch;

    try {
      const mockStorage = {
        getItem: (k: string) => (storageMap.has(k) ? storageMap.get(k)! : null),
        setItem: (k: string, v: string) => storageMap.set(k, String(v)),
        removeItem: (k: string) => storageMap.delete(k),
      };
      (globalThis as any).localStorage = mockStorage;
      (globalThis as any).window = {
        localStorage: mockStorage,
        dispatchEvent: () => true,
      };

      mockStorage.setItem('pine_auth_token', buyerToken);
      mockStorage.setItem(
        'pine_marketplace_cart_v1',
        JSON.stringify([
          {
            productId: 'sprod_test_1',
            productName: 'CartFix TEST Product',
            priceCore: 10000,
            sellerId: 'sel_live',
            sellerName: 'Live Seller',
            addedAt: new Date().toISOString(),
          },
          {
            productId: 'sprod_test_2',
            productName: 'G\u00f3i Test 10 \u1ea2nh Muse E2E',
            priceCore: 15000,
            sellerId: 'sel_live',
            sellerName: 'Live Seller',
            addedAt: new Date().toISOString(),
          },
          {
            productId: 'sprod_test_3',
            productName: '[TEST] Dot2Fix Product',
            priceCore: 20000,
            sellerId: 'sel_live',
            sellerName: 'Live Seller',
            addedAt: new Date().toISOString(),
          },
          {
            productId: 'sprod_stale_deleted',
            productName: 'Old Deleted Product',
            priceCore: 35000,
            sellerId: 'sel_live',
            sellerName: 'Live Seller',
            coverUrl: 'https://placehold.co/600x600',
            addedAt: new Date().toISOString(),
          },
        ])
      );

      const localAfterPatternPurge = cartService.getCart();
      check(
        'cartService.getCart() immediately purges known deleted test pattern items from localStorage',
        localAfterPatternPurge.length === 1 &&
          localAfterPatternPurge[0].productId === 'sprod_stale_deleted' &&
          isDeletedTestCartItem({ productId: 'x', productName: 'CartFix TEST Product' }),
        localAfterPatternPurge
      );

      globalThis.fetch = (async (input: any, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        const method = String(init?.method || 'GET').toUpperCase();
        if (url.endsWith('/api/cart/sync') && method === 'POST') {
          return postCartSync({
            request: new Request('https://universal-mall-shop.pages.dev/api/cart/sync', {
              method: 'POST',
              headers: init?.headers,
              body: init?.body,
            }),
            env,
          } as any);
        }
        if ((url === '/api/cart' || url.endsWith('/api/cart')) && method === 'GET') {
          return getCart({
            request: new Request('https://universal-mall-shop.pages.dev/api/cart', {
              method: 'GET',
              headers: init?.headers,
            }),
            env,
          } as any);
        }
        return new Response('Not found', { status: 404 });
      }) as any;

      const syncedItems = await cartService.syncWithServer();
      check(
        'cartService.syncWithServer() drops server-pruned stale items and hydrates live cart items',
        !syncedItems.some((i) => i.productId === 'sprod_stale_deleted') &&
          syncedItems.some(
            (i) => i.productId === 'sprod_live' && i.coverUrl === 'https://cdn.example.com/live-seller-cover.webp'
          ),
        syncedItems
      );
    } finally {
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origLocalStorage;
      globalThis.fetch = origFetch;
    }
  }

  // =========================================================================
  // (d) Source Integrity Checks (B7 isInitialLoading, CORS catch removal, 0000000000 sample)
  // =========================================================================
  {
    const adminDataSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/services/adminDataService.ts'), 'utf8');
    const sepayModSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/SePayModule.tsx'), 'utf8');
    const apiKeysSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    const walletSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/UserWalletModal.tsx'), 'utf8');

    check(
      'adminDataService.testSePayApiKey routes through /api/admin/automation/test with AbortSignal.timeout(10000)',
      adminDataSrc.includes("'/api/admin/automation/test'") &&
        adminDataSrc.includes('AbortSignal.timeout(10000)') &&
        !adminDataSrc.includes('Browser cross-origin limitation fallback')
    );
    check(
      'SePayModule preserves B7 isInitialLoading and does not auto-save inside handleTestApiKey',
      sepayModSrc.includes('const isInitialLoading = !hasLoaded && isLoading;') &&
        !/const handleTestApiKey[\s\S]*?updateSePayConfig/.test(sepayModSrc.slice(0, sepayModSrc.indexOf('const handleOpenSimulator')))
    );
    check(
      'ApiKeysModule uses 0000000000 sample instead of 10004681879',
      apiKeysSrc.includes('"accountNumber": "0000000000"') && !apiKeysSrc.includes('10004681879')
    );
    check(
      'UserWalletModal has no hardcoded 10004681879 fallback',
      !walletSrc.includes("|| '10004681879'")
    );
    const syncSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/api/sync.ts'), 'utf8');
    const d1SvcSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/services/d1_service.ts'), 'utf8');
    check(
      'GET /api/sync does NOT resurrect deleted storeProducts from savedStoreProductsRaw & filters explicit sp_test_1 without title regex',
      !syncSrc.includes('rawStoreProducts.push(sp)') &&
        syncSrc.includes("p.id !== 'sp_test_1'") &&
        !syncSrc.includes('STALE_TEST_STORE_PRODUCT_RE') &&
        !d1SvcSrc.includes("VALUES ('sp_test_1'")
    );
  }

  console.log(`\n🎉 ALL ${passed} CHECKS PASSED IN test_post_2460494_sepay_cart.ts!`);
}

runSuite().catch((err) => {
  console.error('❌ Uncaught error in test_post_2460494_sepay_cart.ts:', err);
  process.exit(1);
});
