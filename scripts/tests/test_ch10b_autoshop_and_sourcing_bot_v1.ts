/**
 * Suite #117 — Wave 3 (Chặng 10B):
 *  1. Migration 0111 Bộ 3 Đồng Bộ D1 + DDL constraints & system_settings seeds
 *  2. Auto-Shop Anti-Spam Guard (reserved slugs, banned member, 24h IP velocity cap, soft risk queue, audit logs)
 *  3. Seller API Sourcing Config CRUD + SSRF blocking + AES-256-GCM encryption + RBAC (wcg_sk_* & VIEW_ORDERS blocked)
 *  4. Mode 1 (APPROVAL_REQUIRED default) + Telegram Owner Inline Keyboard (`src_ok:`/`src_no:`) + /api/mcp/seller bridge
 *     + atomic CAS double-click idempotency + non-owner denial
 *  5. Mode 2 (AUTO_PUBLISH) + daily_publish_limit overflow graceful fallback + Telegram `/source_mode` & `/source_scan`
 *     + Admin global kill-switches (`global_enabled`, `allow_auto_publish`) & per-seller `admin_locked`
 *  6. Admin API Auth + Rule 8 Scope (`SELLER_SOURCING_BOT_MANAGE`) + UI/Locale/Tab invariants
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256, hasScope } from '../../functions/services/mission_service';
import { encryptGatewaySecret } from '../../functions/services/seller_gateway_shared';
import { processSellerTelegramUpdate } from '../../functions/services/seller_telegram_bot_service';
import * as sellerRegisterApi from '../../functions/api/seller/index';
import * as sellerConfigApi from '../../functions/api/admin/seller-config';
import { handleSourcingBotRoutes } from '../../functions/routes/sourcing_bot_routes';
import { TIER0_RESTRICTED_SCOPE_LIST } from '../../src/shared/tier0Scopes';
import { TIER1_SENSITIVE_SCOPES } from '../../src/shared/apiScopeTiers';

const ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_ch10b_jwt_secret_key_for_unit_test_001';
const TEST_CODE_KEY = 'synthetic_ch10b_code_key_for_unit_test_32chars!!';
const TEST_PEPPER = 'synthetic_ch10b_password_pepper_001';
const TEST_PEPPER_SALT = 'synthetic_ch10b_pepper_salt_000001';
const TEST_BOT_TOKEN = ['777000111', 'SYNTHETIC_CH10B_TG_BOT_SECRET_0001'].join(':');

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

function makeReq(
  url: string,
  method: string,
  headersMap: Record<string, string> = {},
  body?: any
): Request {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...headersMap,
  };
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

async function callSourcingRoute(
  env: any,
  pathname: string,
  method: string,
  headersMap: Record<string, string> = {},
  body?: any,
  query = ''
): Promise<Response> {
  const urlStr = `https://universal-mall-shop.pages.dev${pathname}${query}`;
  const request = makeReq(urlStr, method, headersMap, body);
  const res = await handleSourcingBotRoutes({
    context: { request, env, params: {} } as any,
    request,
    env,
    url: new URL(urlStr),
    pathname,
    method,
  });
  assert.ok(res, `Expected route response for ${method} ${pathname}`);
  return res;
}

async function main() {
  console.log('=== Suite #117: Chặng 10B Auto-Shop Anti-Spam & Telegram API Sourcing Bot -> MCP ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();

  // Apply Migration 0111 DDL on top of prod schema (must be idempotent)
  const mig0111Sql = fs.readFileSync(
    path.join(ROOT, 'functions/migrations/0111_ch10b_autoshop_and_sourcing_bot_v1.sql'),
    'utf8'
  );
  sqlite.exec(mig0111Sql);

  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    PASSWORD_PEPPER: TEST_PEPPER,
    PEPPER_SALT: TEST_PEPPER_SALT,
    __TEST_SKIP_DNS_CHECK: true,
  };

  // Seed users: super admin, clean owners, banned user, staff member
  const pwHash = await hashPasswordPBKDF2('Ch10bPass!2026', TEST_PEPPER);
  const superToken = await createSignedToken('usr_117_super', TEST_JWT_SECRET);
  const owner1Token = await createSignedToken('usr_117_owner1', TEST_JWT_SECRET);
  const owner2Token = await createSignedToken('usr_117_owner2', TEST_JWT_SECRET);
  const owner3Token = await createSignedToken('usr_117_owner3', TEST_JWT_SECRET);
  const owner4Token = await createSignedToken('usr_117_owner4', TEST_JWT_SECRET);
  const owner5Token = await createSignedToken('usr_117_owner5', TEST_JWT_SECRET);
  const bannedToken = await createSignedToken('usr_117_banned', TEST_JWT_SECRET);
  const staffToken = await createSignedToken('usr_117_staff', TEST_JWT_SECRET);

  const insertMember = sqlite.prepare(
    `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, datetime('now'))`
  );
  insertMember.run('usr_117_super', 's117_super', 'Super 117', 'Super 117', 'super117@example.com', 'SUPER_ADMIN', 'ACTIVE', pwHash, superToken);
  insertMember.run('usr_117_owner1', 's117_owner1', 'Owner 1', 'Owner 1', 'owner1_117@example.com', 'MEMBER', 'ACTIVE', pwHash, owner1Token);
  insertMember.run('usr_117_owner2', 's117_owner2', 'Owner 2', 'Owner 2', 'owner2_117@example.com', 'MEMBER', 'ACTIVE', pwHash, owner2Token);
  insertMember.run('usr_117_owner3', 's117_owner3', 'Owner 3', 'Owner 3', 'owner3_117@example.com', 'MEMBER', 'ACTIVE', pwHash, owner3Token);
  insertMember.run('usr_117_owner4', 's117_owner4', 'Owner 4', 'Owner 4', 'owner4_117@example.com', 'MEMBER', 'ACTIVE', pwHash, owner4Token);
  insertMember.run('usr_117_owner5', 's117_owner5', 'Owner 5', 'Owner 5', 'owner5_117@example.com', 'MEMBER', 'ACTIVE', pwHash, owner5Token);
  insertMember.run('usr_117_banned', 's117_banned', 'Suspended 117', 'Suspended 117', 'banned117@example.com', 'MEMBER', 'SUSPENDED', pwHash, bannedToken);
  insertMember.run('usr_117_staff', 's117_staff', 'Staff 117', 'Staff 117', 'staff117@example.com', 'MEMBER', 'ACTIVE', pwHash, staffToken);

  // Seed 2 Admin API keys: one READ_ONLY and one with SELLER_SOURCING_BOT_MANAGE
  const rawAdminReadKey = 'wcg_sample_117_readonly_00000000000000000001';
  const rawAdminSourcingKey = 'wcg_sample_117_sourcing_00000000000000000002';
  const insertAdminKey = sqlite.prepare(
    `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, raw_key, scope, is_active, created_at)
     VALUES (?, ?, ?, ?, '', ?, 1, datetime('now'))`
  );
  insertAdminKey.run('ak_117_ro', 'Test ReadOnly', await computeSha256(rawAdminReadKey), 'wcg_sample_117_ro...', 'READ_ONLY');
  insertAdminKey.run(
    'ak_117_src',
    'Test Sourcing Governance',
    await computeSha256(rawAdminSourcingKey),
    'wcg_sample_117_sr...',
    'SELLER_SOURCING_BOT_MANAGE'
  );

  // 1. Migration 0111 Bộ 3 Đồng Bộ D1 & DDL Constraints
  await step('Migration 0111 Bộ 3 Đồng Bộ D1 + system_settings seeds + CHECK constraints', () => {
    const prodSchema = fs.readFileSync(path.join(ROOT, 'schema/d1_prod_schema.sql'), 'utf8');
    const runnerSrc = fs.readFileSync(path.join(ROOT, 'scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');
    for (const tbl of ['seller_sourcing_configs', 'seller_sourcing_candidates', 'auto_shop_onboarding_logs']) {
      assert.ok(
        prodSchema.includes(`CREATE TABLE ${tbl}`) || prodSchema.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`),
        `Missing ${tbl} in schema/d1_prod_schema.sql`
      );
      const exists = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
        .get(tbl);
      assert.ok(exists, `Table ${tbl} not created in sqlite`);
    }
    assert.ok(runnerSrc.includes('0111_ch10b_autoshop_and_sourcing_bot_v1'), 'Migration 0111 missing in verify-and-apply-d1-migrations.mjs');

    const globalSetting = sqlite
      .prepare("SELECT value FROM system_settings WHERE key = 'sourcing_bot_global_enabled'")
      .get() as any;
    const autoSetting = sqlite
      .prepare("SELECT value FROM system_settings WHERE key = 'sourcing_bot_allow_auto_publish'")
      .get() as any;
    assert.equal(globalSetting?.value, 'true');
    assert.equal(autoSetting?.value, 'true');

    // CHECK constraint rejects invalid publish_mode & daily_publish_limit
    assert.throws(() => {
      sqlite
        .prepare(
          `INSERT INTO seller_sourcing_configs (id, seller_id, source_api_url, publish_mode)
           VALUES ('bad_1', 'sel_bad_1', 'https://example.com/a', 'INVALID_MODE')`
        )
        .run();
    });
    assert.throws(() => {
      sqlite
        .prepare(
          `INSERT INTO seller_sourcing_configs (id, seller_id, source_api_url, daily_publish_limit)
           VALUES ('bad_2', 'sel_bad_2', 'https://example.com/a', 999)`
        )
        .run();
    });
  });

  // 2. Auto-Shop Anti-Spam Guard on POST /api/seller
  let seller1Id = '';
  await step('Auto-Shop Anti-Spam Guard: reserved slug, banned account, 24h IP cap, soft-risk QUEUED_REVIEW, clean AUTO_APPROVED', async () => {
    // Turn ON auto-approve sellers (TRIAL) as SUPER_ADMIN
    const cfgRes = await sellerConfigApi.onRequestPut({
      request: makeReq(
        'https://universal-mall-shop.pages.dev/api/admin/seller-config',
        'PUT',
        { Authorization: `Bearer ${superToken}` },
        { auto_approve_seller_enabled: true, auto_approve_seller_target_status: 'TRIAL' }
      ),
      env,
      params: {},
    } as any);
    assert.equal(cfgRes.status, 200);

    // 2a. Reserved slug blocked 400 RESERVED_SHOP_SLUG
    const reservedRes = await sellerRegisterApi.onRequestPost({
      request: makeReq(
        'https://universal-mall-shop.pages.dev/api/seller',
        'POST',
        { Authorization: `Bearer ${owner1Token}` },
        {
          name: 'Universal Mall Admin',
          slug: 'universal-mall',
          contact_phone: '0901112233',
          bank_name: 'Vietcombank',
          bank_account: '1010101010',
          bank_account_name: 'OWNER ONE',
        }
      ),
      env,
      params: {},
    } as any);
    assert.equal(reservedRes.status, 400);
    const reservedBody = (await reservedRes.json()) as any;
    assert.equal(reservedBody.code, 'RESERVED_SHOP_SLUG');

    // 2b. Banned member blocked 403 ACCOUNT_BLOCKED_FROM_SHOP
    const bannedRes = await sellerRegisterApi.onRequestPost({
      request: makeReq(
        'https://universal-mall-shop.pages.dev/api/seller',
        'POST',
        { Authorization: `Bearer ${bannedToken}` },
        {
          name: 'Banned Try Shop',
          slug: 'banned-try-shop',
          contact_phone: '0901112244',
          bank_name: 'ACB',
          bank_account: '2020202020',
          bank_account_name: 'BANNED USER',
        }
      ),
      env,
      params: {},
    } as any);
    assert.equal(bannedRes.status, 403);
    const bannedBody = (await bannedRes.json()) as any;
    assert.equal(bannedBody.code, 'ACCOUNT_BLOCKED_FROM_SHOP');

    // 2c. Clean member #1, #2, #3 from same IP -> AUTO_APPROVED TRIAL
    const sharedIp = '203.0.113.47';
    const cleanOwners = [
      { tok: owner1Token, name: 'Shop Alpha 117', slug: 'shop-alpha-117', phone: '0901234501', bank: '3000000001' },
      { tok: owner2Token, name: 'Shop Beta 117', slug: 'shop-beta-117', phone: '0901234502', bank: '3000000002' },
      { tok: owner3Token, name: 'Shop Gamma 117', slug: 'shop-gamma-117', phone: '0901234503', bank: '3000000003' },
    ];
    for (let i = 0; i < cleanOwners.length; i++) {
      const o = cleanOwners[i];
      const regRes = await sellerRegisterApi.onRequestPost({
        request: makeReq(
          'https://universal-mall-shop.pages.dev/api/seller',
          'POST',
          { Authorization: `Bearer ${o.tok}`, 'CF-Connecting-IP': sharedIp },
          {
            name: o.name,
            slug: o.slug,
            contact_phone: o.phone,
            bank_name: 'Vietcombank',
            bank_account: o.bank,
            bank_account_name: `OWNER ${i + 1}`,
          }
        ),
        env,
        params: {},
      } as any);
      assert.equal(regRes.status, 201, `Clean owner ${i + 1} should register 201`);
      const regBody = (await regRes.json()) as any;
      assert.equal(regBody.status, 'TRIAL', `Clean owner ${i + 1} should auto-approve to TRIAL`);
      if (i === 0) seller1Id = String(regBody.seller_id);
    }
    assert.ok(seller1Id, 'seller1Id must be captured');

    // 2d. 4th registration from same IP within 24h -> blocked 429 SHOP_ONBOARDING_RATE_LIMIT
    const floodRes = await sellerRegisterApi.onRequestPost({
      request: makeReq(
        'https://universal-mall-shop.pages.dev/api/seller',
        'POST',
        { Authorization: `Bearer ${owner4Token}`, 'CF-Connecting-IP': sharedIp },
        {
          name: 'Shop Flood 117',
          slug: 'shop-flood-117',
          contact_phone: '0901234504',
          bank_name: 'Vietcombank',
          bank_account: '3000000004',
          bank_account_name: 'OWNER FOUR',
        }
      ),
      env,
      params: {},
    } as any);
    assert.equal(floodRes.status, 429);
    const floodBody = (await floodRes.json()) as any;
    assert.equal(floodBody.code, 'SHOP_ONBOARDING_RATE_LIMIT');

    // 2e. Soft risk signal (impersonation brand substring `sepay-official`) -> 201 PENDING (QUEUED_REVIEW), NOT auto-approved
    const softRiskRes = await sellerRegisterApi.onRequestPost({
      request: makeReq(
        'https://universal-mall-shop.pages.dev/api/seller',
        'POST',
        { Authorization: `Bearer ${owner5Token}`, 'CF-Connecting-IP': '198.51.100.88' },
        {
          name: 'Partner SePay Helper',
          slug: 'my-sepay-official-store',
          contact_phone: '0901234505',
          bank_name: 'Vietcombank',
          bank_account: '3000000005',
          bank_account_name: 'OWNER FIVE',
        }
      ),
      env,
      params: {},
    } as any);
    assert.equal(softRiskRes.status, 201);
    const softRiskBody = (await softRiskRes.json()) as any;
    assert.equal(softRiskBody.status, 'PENDING', 'Suspicious brand substring must stay PENDING (QUEUED_REVIEW)');

    const logCount = sqlite.prepare('SELECT COUNT(*) AS cnt FROM auto_shop_onboarding_logs').get() as any;
    assert.ok(Number(logCount?.cnt || 0) >= 6, 'Onboarding guard must persist audit entries');
  });

  // 3. Seller Sourcing Config CRUD + SSRF + Encryption + RBAC
  await step('Seller Sourcing Config CRUD: SSRF blocked, AES-256-GCM encrypted, wcg_sk_* & VIEW_ORDERS rejected', async () => {
    // Promote seller1 to ACTIVE and attach a VIEW_ORDERS staff + Store API key (wcg_sk_*)
    sqlite.prepare("UPDATE sellers SET status = 'ACTIVE' WHERE id = ?").run(seller1Id);
    sqlite
      .prepare(
        `INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by, created_at, updated_at)
         VALUES ('stf_117_vo', ?, 'usr_117_staff', 'staff117@example.com', 'VIEW_ORDERS', 'usr_117_owner1', datetime('now'), datetime('now'))`
      )
      .run(seller1Id);
    const rawStoreKey = 'wcg_sk_sample_117_full_00000000000000000001';
    sqlite
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_prefix, key_hash, scope, is_active, created_at)
         VALUES ('sak_117_1', ?, 'Full Store Key', 'wcg_sk_sample_117', ?, 'FULL', 1, datetime('now'))`
      )
      .run(seller1Id, await computeSha256(rawStoreKey));

    // Unauthenticated -> 401
    const unauthRes = await callSourcingRoute(env, '/api/seller/sourcing-config', 'GET');
    assert.equal(unauthRes.status, 401);

    // Store API Key (wcg_sk_*) PUT -> 403 INTERACTIVE_SESSION_REQUIRED
    const skPutRes = await callSourcingRoute(
      env,
      '/api/seller/sourcing-config',
      'PUT',
      { 'X-Store-Key': rawStoreKey },
      { source_api_url: 'https://partner.example.com/feed' }
    );
    assert.equal(skPutRes.status, 403);
    const skPutBody = (await skPutRes.json()) as any;
    assert.equal(skPutBody.code, 'INTERACTIVE_SESSION_REQUIRED');

    // VIEW_ORDERS staff -> 403
    const staffGetRes = await callSourcingRoute(
      env,
      '/api/seller/sourcing-config',
      'GET',
      { Authorization: `Bearer ${staffToken}` }
    );
    assert.equal(staffGetRes.status, 403);

    // SSRF blocked URLs: http://, 127.0.0.1, 169.254.169.254
    for (const badUrl of [
      'http://partner.example.com/catalog',
      'https://127.0.0.1/catalog',
      'https://169.254.169.254/latest/meta-data',
    ]) {
      const ssrfRes = await callSourcingRoute(
        env,
        '/api/seller/sourcing-config',
        'PUT',
        { Authorization: `Bearer ${owner1Token}` },
        { source_api_url: badUrl }
      );
      assert.equal(ssrfRes.status, 400, `SSRF URL must be blocked: ${badUrl}`);
      const ssrfBody = (await ssrfRes.json()) as any;
      assert.equal(ssrfBody.code, 'SSRF_URL_BLOCKED');
    }

    // Valid HTTPS config saves encrypted secret & never leaks raw/encrypted secret
    const saveRes = await callSourcingRoute(
      env,
      '/api/seller/sourcing-config',
      'PUT',
      { Authorization: `Bearer ${owner1Token}` },
      {
        source_api_url: 'https://partner-feed.example.com/api/catalog',
        auth_type: 'BEARER',
        api_secret: 'CHANGE_ME_SUPPLIER_TOKEN_999',
        publish_mode: 'APPROVAL_REQUIRED',
        markup_type: 'PERCENT',
        markup_value: 20,
        min_margin_pct: 10,
        max_unit_price_core: 500000,
        daily_publish_limit: 2,
      }
    );
    assert.equal(saveRes.status, 200);
    const saveBody = (await saveRes.json()) as any;
    assert.equal(saveBody.config.publish_mode, 'APPROVAL_REQUIRED');
    assert.equal(saveBody.config.has_credentials, true);
    assert.equal(saveBody.config.credentials_encrypted, undefined);
    assert.ok(!JSON.stringify(saveBody).includes('CHANGE_ME_SUPPLIER_TOKEN_999'), 'Raw secret must NEVER leak');

    const dbRow = sqlite
      .prepare('SELECT credentials_encrypted FROM seller_sourcing_configs WHERE seller_id = ?')
      .get(seller1Id) as any;
    assert.ok(String(dbRow?.credentials_encrypted || '').startsWith('enc_v1:'), 'Secret must be AES-256-GCM encrypted');
  });

  // 4. Mode 1 (APPROVAL_REQUIRED) + Telegram Inline Keyboard + MCP Bridge + Idempotency + Owner-Only RBAC
  let sellerBotRow: any = null;
  const tgOutbox: Array<{ url: string; body: any }> = [];
  await step('Mode 1 (APPROVAL_REQUIRED): scan -> Telegram Inline Keyboard -> owner approve via MCP bridge -> double-click idempotent -> non-owner denied', async () => {
    const encBotToken = await encryptGatewaySecret(TEST_BOT_TOKEN, TEST_CODE_KEY);
    const encWhSecret = await encryptGatewaySecret('wh_secret_117', TEST_CODE_KEY);
    sqlite
      .prepare(
        `INSERT INTO seller_telegram_bots (
           seller_id, bot_public_id, bot_username, bot_display_name,
           bot_token_encrypted, bot_token_hash, bot_token_prefix,
           webhook_secret_encrypted, webhook_secret_hash,
           owner_notify_chat_id, is_enabled, approval_status, admin_locked,
           created_at, updated_at
         ) VALUES (
           ?, 'botpub_117_1', 'shop_alpha_117_bot', 'Shop Alpha 117 Bot',
           ?, ?, '777000111:SYN...', ?, ?, '555001', 1, 'APPROVED', 0, datetime('now'), datetime('now')
         )`
      )
      .run(
        seller1Id,
        encBotToken,
        await computeSha256(TEST_BOT_TOKEN),
        encWhSecret,
        await computeSha256('wh_secret_117')
      );
    sellerBotRow = sqlite.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ?').get(seller1Id);

    const mockUpstreamItems = [
      {
        id: 'ext_sku_001',
        title: 'Steam Wallet 100K Digital Key',
        description: 'Instant auto-vault Steam code',
        cost_core: 80000,
        codes: ['STM-117-AAAA-0001', 'STM-117-BBBB-0002'],
      },
      {
        id: 'ext_sku_002',
        title: 'Game Pass 1 Month Code',
        description: 'Monthly subscription key',
        cost_core: 100000,
        codes: ['GP-117-CCCC-0003'],
      },
      {
        id: 'ext_sku_overcap',
        title: 'Luxury Enterprise Bundle',
        description: 'Exceeds max_unit_price_core=500000',
        cost_core: 600000,
        codes: ['LUX-999'],
      },
    ];

    const mockFetch: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://partner-feed.example.com/')) {
        return new Response(JSON.stringify({ items: mockUpstreamItems }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.telegram.org/bot')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        tgOutbox.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: tgOutbox.length } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected outbound URL: ${url}`);
    }) as typeof fetch;

    env.__TEST_FETCH_IMPL = mockFetch;
    env.__TEST_TG_FETCH_IMPL = mockFetch;
    env.fetchImpl = mockFetch;

    const scanRes = await callSourcingRoute(
      env,
      '/api/seller/sourcing-scan',
      'POST',
      { Authorization: `Bearer ${owner1Token}` },
      {}
    );
    assert.equal(scanRes.status, 200);
    const scanBody = (await scanRes.json()) as any;
    assert.equal(scanBody.effectiveMode, 'APPROVAL_REQUIRED');
    assert.equal(scanBody.scanned, 3);
    assert.equal(scanBody.queuedApproval, 2);
    assert.equal(scanBody.skippedGuard, 1);
    assert.equal(scanBody.autoPublished, 0);

    const cand1 = scanBody.candidates.find((c: any) => c.external_item_id === 'ext_sku_001');
    const cand2 = scanBody.candidates.find((c: any) => c.external_item_id === 'ext_sku_002');
    assert.ok(cand1 && cand2);
    assert.equal(cand1.sell_price_core, 96000); // 80,000 * 1.20

    // Verify Telegram Inline Keyboard sent to owner_notify_chat_id = 555001
    const cardMsg = tgOutbox.find((m) =>
      JSON.stringify(m.body?.reply_markup || {}).includes(`src_ok:${cand1.id}`)
    );
    assert.ok(cardMsg, 'Expected Telegram Inline Keyboard with src_ok:<cand1.id>');
    assert.equal(String(cardMsg.body.chat_id), '555001');

    const sellerObj = { id: seller1Id, name: 'Shop Alpha 117', slug: 'shop-alpha-117', owner_member_id: 'usr_117_owner1' };

    // Non-owner Telegram user trying src_ok:<cand1.id> or /source_scan -> DENIED
    const nonOwnerCb = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        callback_query: {
          id: 'cb_non_owner_1',
          from: { id: 999999, first_name: 'Intruder' },
          message: { chat: { id: 999999, type: 'private' } },
          data: `src_ok:${cand1.id}`,
        },
      },
    });
    assert.equal(nonOwnerCb.action, 'sourcing_owner_only_denied');

    const nonOwnerCmd = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        message: {
          from: { id: 999999, first_name: 'Intruder' },
          chat: { id: 999999, type: 'private' },
          text: '/source_mode auto',
        },
      },
    });
    assert.equal(nonOwnerCmd.action, 'sourcing_owner_only_denied');

    // Verified Owner tapping src_ok:<cand1.id> -> publishes to seller_products + encrypted seller_codes via MCP bridge
    const ownerApprove = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        callback_query: {
          id: 'cb_owner_ok_1',
          from: { id: 555001, first_name: 'ShopOwner' },
          message: { chat: { id: 555001, type: 'private' } },
          data: `src_ok:${cand1.id}`,
        },
      },
    });
    assert.equal(ownerApprove.action, 'cb_sourcing_approve');

    const cand1Row = sqlite
      .prepare('SELECT status, published_product_id FROM seller_sourcing_candidates WHERE id = ?')
      .get(cand1.id) as any;
    assert.equal(cand1Row.status, 'APPROVED_PUBLISHED');
    assert.ok(cand1Row.published_product_id, 'published_product_id must be linked');

    const prod1 = sqlite
      .prepare('SELECT id, name, price_core, stock_quantity FROM seller_products WHERE id = ?')
      .get(cand1Row.published_product_id) as any;
    assert.equal(prod1.name, 'Steam Wallet 100K Digital Key');
    assert.equal(prod1.price_core, 96000);
    assert.equal(prod1.stock_quantity, 2);

    const codeRows = sqlite
      .prepare("SELECT code_encrypted, status FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK'")
      .all(cand1Row.published_product_id) as any[];
    assert.equal(codeRows.length, 2);
    assert.ok(!JSON.stringify(codeRows).includes('STM-117-AAAA-0001'), 'Vault codes must be encrypted in D1');

    // Double-click idempotency: tapping src_ok:<cand1.id> again must NOT create duplicate product
    const ownerDoubleClick = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        callback_query: {
          id: 'cb_owner_ok_dup',
          from: { id: 555001, first_name: 'ShopOwner' },
          message: { chat: { id: 555001, type: 'private' } },
          data: `src_ok:${cand1.id}`,
        },
      },
    });
    assert.equal(ownerDoubleClick.action, 'cb_sourcing_already_processed');
    const prodCountAfterDup = sqlite
      .prepare('SELECT COUNT(*) AS cnt FROM seller_products WHERE seller_id = ?')
      .get(seller1Id) as any;
    assert.equal(Number(prodCountAfterDup.cnt), 1);

    // Owner rejecting cand2 via src_no:<cand2.id>
    const ownerReject = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        callback_query: {
          id: 'cb_owner_no_2',
          from: { id: 555001, first_name: 'ShopOwner' },
          message: { chat: { id: 555001, type: 'private' } },
          data: `src_no:${cand2.id}`,
        },
      },
    });
    assert.equal(ownerReject.action, 'cb_sourcing_reject');
    const cand2Row = sqlite.prepare('SELECT status FROM seller_sourcing_candidates WHERE id = ?').get(cand2.id) as any;
    assert.equal(cand2Row.status, 'REJECTED');
  });

  // 5. Mode 2 (AUTO_PUBLISH) + Daily Publish Limit + Telegram /source_mode & /source_scan + Admin Kill-Switches
  await step('Mode 2 (AUTO_PUBLISH): /source_mode auto -> daily_publish_limit overflow -> Admin kill-switches', async () => {
    const sellerObj = { id: seller1Id, name: 'Shop Alpha 117', slug: 'shop-alpha-117', owner_member_id: 'usr_117_owner1' };

    // Owner switches mode via Telegram /source_mode auto
    const modeRes = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        message: {
          from: { id: 555001, first_name: 'ShopOwner' },
          chat: { id: 555001, type: 'private' },
          text: '/source_mode auto',
        },
      },
    });
    assert.equal(modeRes.action, 'owner_source_mode_updated');

    // Feed now has 2 brand-new items; daily_publish_limit=2 and 1 was already published today -> 1 auto-published, 1 queued!
    const batch2Items = [
      { id: 'ext_auto_001', title: 'Xbox Gift Card 200K', cost_core: 150000, codes: ['XBX-117-001'] },
      { id: 'ext_auto_002', title: 'PlayStation Plus 1M', cost_core: 160000, codes: ['PSN-117-002'] },
    ];
    const mockFetch2: typeof fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://partner-feed.example.com/')) {
        return new Response(JSON.stringify({ data: batch2Items }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.telegram.org/bot')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        tgOutbox.push({ url, body });
        return new Response(JSON.stringify({ ok: true, result: { message_id: tgOutbox.length } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;
    env.__TEST_FETCH_IMPL = mockFetch2;
    env.__TEST_TG_FETCH_IMPL = mockFetch2;
    env.fetchImpl = mockFetch2;

    const tgScanRes = await processSellerTelegramUpdate({
      db,
      env,
      bot: sellerBotRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      origin: 'https://universal-mall-shop.pages.dev',
      update: {
        message: {
          from: { id: 555001, first_name: 'ShopOwner' },
          chat: { id: 555001, type: 'private' },
          text: '/source_scan',
        },
      },
    });
    assert.equal(tgScanRes.action, 'owner_source_scan_ok');

    const autoRow1 = sqlite
      .prepare("SELECT status, published_product_id FROM seller_sourcing_candidates WHERE external_item_id = 'ext_auto_001'")
      .get() as any;
    const autoRow2 = sqlite
      .prepare("SELECT status, published_product_id FROM seller_sourcing_candidates WHERE external_item_id = 'ext_auto_002'")
      .get() as any;
    assert.equal(autoRow1.status, 'AUTO_PUBLISHED', 'Slot 2/2 must AUTO_PUBLISH directly via MCP');
    assert.ok(autoRow1.published_product_id);
    assert.equal(autoRow2.status, 'PENDING_APPROVAL', 'Item exceeding daily_publish_limit must safely queue as PENDING_APPROVAL');
    assert.equal(autoRow2.published_product_id, null);

    // Admin disables global allow_auto_publish -> seller cannot switch to AUTO_PUBLISH & scan downgrades to APPROVAL_REQUIRED
    const adminDisableAuto = await callSourcingRoute(
      env,
      '/api/admin/sourcing-bots',
      'POST',
      { 'X-API-Key': rawAdminSourcingKey },
      { action: 'update_policy', allow_auto_publish: false }
    );
    assert.equal(adminDisableAuto.status, 200);
    const adminDisableBody = (await adminDisableAuto.json()) as any;
    assert.equal(adminDisableBody.global_policy.allow_auto_publish, false);

    const deniedSwitch = await callSourcingRoute(
      env,
      '/api/seller/sourcing-config',
      'PUT',
      { Authorization: `Bearer ${owner1Token}` },
      { publish_mode: 'AUTO_PUBLISH' }
    );
    assert.equal(deniedSwitch.status, 403);
    assert.equal(((await deniedSwitch.json()) as any).code, 'AUTO_PUBLISH_DISABLED_BY_ADMIN');

    // Admin locks seller sourcing config -> scan & config update both 403 SOURCING_CONFIG_ADMIN_LOCKED
    const lockRes = await callSourcingRoute(
      env,
      '/api/admin/sourcing-bots',
      'POST',
      { 'X-API-Key': rawAdminSourcingKey },
      { action: 'lock_seller', seller_id: seller1Id, admin_locked: true, reason: 'Suspicious feed review' }
    );
    assert.equal(lockRes.status, 200);

    const lockedScanRes = await callSourcingRoute(
      env,
      '/api/seller/sourcing-scan',
      'POST',
      { Authorization: `Bearer ${owner1Token}` },
      {}
    );
    assert.equal(lockedScanRes.status, 403);
    assert.equal(((await lockedScanRes.json()) as any).code, 'SOURCING_CONFIG_ADMIN_LOCKED');

    // Admin disables global_enabled -> 403 SOURCING_BOT_GLOBALLY_DISABLED
    await callSourcingRoute(
      env,
      '/api/admin/sourcing-bots',
      'POST',
      { 'X-API-Key': rawAdminSourcingKey },
      { action: 'lock_seller', seller_id: seller1Id, admin_locked: false }
    );
    await callSourcingRoute(
      env,
      '/api/admin/sourcing-bots',
      'POST',
      { 'X-API-Key': rawAdminSourcingKey },
      { action: 'update_policy', global_enabled: false }
    );
    const globalOffScan = await callSourcingRoute(
      env,
      '/api/seller/sourcing-scan',
      'POST',
      { Authorization: `Bearer ${owner1Token}` },
      {}
    );
    assert.equal(globalOffScan.status, 403);
    assert.equal(((await globalOffScan.json()) as any).code, 'SOURCING_BOT_GLOBALLY_DISABLED');
  });

  // 6. Admin Auth + Rule 8 Scope + UI / Locale / Tab Invariants
  await step('Admin RBAC, Rule 8 Scope (SELLER_SOURCING_BOT_MANAGE), UI Rule 9 & 6-lang pack invariants', async () => {
    // 401 unauth
    const adminUnauth = await callSourcingRoute(env, '/api/admin/sourcing-bots', 'GET');
    assert.equal(adminUnauth.status, 401);

    // 403 insufficient scope
    const adminForbidden = await callSourcingRoute(env, '/api/admin/sourcing-bots', 'GET', {
      'X-API-Key': rawAdminReadKey,
    });
    assert.equal(adminForbidden.status, 403);

    // 200 valid scope SELLER_SOURCING_BOT_MANAGE & zero secret leak
    const adminOk = await callSourcingRoute(env, '/api/admin/sourcing-bots', 'GET', {
      'X-API-Key': rawAdminSourcingKey,
    });
    assert.equal(adminOk.status, 200);
    const adminBody = (await adminOk.json()) as any;
    assert.equal(adminBody.success, true);
    assert.ok(Array.isArray(adminBody.configs) && adminBody.configs.length >= 1);
    assert.ok(Array.isArray(adminBody.onboarding_logs) && adminBody.onboarding_logs.length >= 6);
    assert.ok(!JSON.stringify(adminBody).includes('credentials_encrypted'), 'Admin overview must not leak encrypted blob');

    // hasScope unit checks
    assert.equal(hasScope('SELLER_SOURCING_BOT_MANAGE', 'SELLER_SOURCING_BOT_MANAGE'), true);
    assert.equal(hasScope('ADMIN_FULL', 'SELLER_SOURCING_BOT_MANAGE'), true);
    assert.equal(hasScope('MARKETPLACE_MANAGE', 'SELLER_SOURCING_BOT_MANAGE'), true);
    assert.equal(hasScope('READ_ONLY', 'SELLER_SOURCING_BOT_MANAGE'), false);

    // Rule 8 registration & Tier-0 pin invariant
    assert.equal(TIER0_RESTRICTED_SCOPE_LIST.length, 28, 'TIER0_RESTRICTED_SCOPE_LIST must remain pinned at 28');
    assert.equal(TIER1_SENSITIVE_SCOPES.has('SELLER_SOURCING_BOT_MANAGE'), true);
    const apiKeysSrc = fs.readFileSync(path.join(ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(apiKeysSrc.includes("'SELLER_SOURCING_BOT_MANAGE'"), 'Rule 8: ApiKeysModule must register SELLER_SOURCING_BOT_MANAGE');

    // ALL_SELLER_TABS === 17 invariant
    const sellerTabsSrc = fs.readFileSync(path.join(ROOT, 'src/components/seller/sellerPortalTheme.ts'), 'utf8');
    const tabsMatch = sellerTabsSrc.match(/export const ALL_SELLER_TABS[^=]*=\s*\[([\s\S]*?)\]/);
    assert.ok(tabsMatch, 'ALL_SELLER_TABS not found');
    const tabIds = tabsMatch[1].match(/'[a-z0-9_-]+'/g) || [];
    assert.equal(tabIds.length, 17, `ALL_SELLER_TABS must remain 17, got ${tabIds.length}`);

    // Rule 9 Light/Dark + table-fixed w-full checks on new UI panels
    const sellerPanelSrc = fs.readFileSync(path.join(ROOT, 'src/components/seller/SellerSourcingBotPanel.tsx'), 'utf8');
    const adminPanelSrc = fs.readFileSync(path.join(ROOT, 'src/admin/components/AdminSourcingBotsPanel.tsx'), 'utf8');
    assert.ok(sellerPanelSrc.includes('table-fixed w-full') && sellerPanelSrc.includes('bg-white dark:bg-slate-900'));
    assert.ok(adminPanelSrc.includes('table-fixed w-full') && adminPanelSrc.includes('bg-white dark:bg-slate-900'));

    // 6-language domain pack symmetry
    for (const lang of ['vi', 'en', 'zh', 'th', 'lo', 'ru']) {
      const ag = JSON.parse(fs.readFileSync(path.join(ROOT, `src/locales/packs/admin-growth-${lang}.json`), 'utf8'));
      const sp = JSON.parse(fs.readFileSync(path.join(ROOT, `src/locales/packs/seller-${lang}.json`), 'utf8'));
      const ao = JSON.parse(fs.readFileSync(path.join(ROOT, `src/locales/packs/admin-ops-${lang}.json`), 'utf8'));
      assert.ok(ag.admApiExt?.akScope_SELLER_SOURCING_BOT_MANAGE_name, `Missing scope name in admin-growth-${lang}`);
      assert.ok(ag.admApiExt?.akScope_SELLER_SOURCING_BOT_MANAGE_desc, `Missing scope desc in admin-growth-${lang}`);
      assert.ok(sp.sellerSourcingBot?.tabSourcing && sp.sellerSourcingBot?.modeAutoTitle, `Missing sellerSourcingBot in seller-${lang}`);
      assert.ok(ao.adminSourcingBots?.tabSourcing && ao.adminSourcingBots?.switchAutoTitle, `Missing adminSourcingBots in admin-ops-${lang}`);
    }
  });

  console.log(`\nALL SUITE #117 CHECKS PASSED (${passed}/${passed})`);
}

main().catch((err) => {
  console.error('❌ Suite #117 FAILED:', err);
  process.exit(1);
});
