/**
 * Suite #129 — PLAN-07: Seller Telegram Bot Traditional Direct In-Chat Checkout & Full 6-Language Support
 * Runs against real Cloudflare Pages Function handlers + production schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { encryptGatewaySecret, hashSecretSha256 } from '../../functions/services/seller_gateway_shared';
import { handleSignedDownloadRoute, verifyDownloadGrantSignature } from '../../functions/services/r2_digital_delivery_service';
import {
  SUPPORTED_SELLER_BOT_LANGS,
  classifyProductTelegramChannel,
  getActiveCheckoutWizardSession,
  normalizeSellerBotLang,
  notifySellerTelegramBotOrderSettled,
  notifySellerTelegramBotOrderShipped,
  processSellerTelegramUpdate,
  resetSellerTelegramSchemaCacheForTest,
  resolveBotInChatEligibility,
  resolveTelegramBotLang,
  selectBestTelegramPhotoForSlip,
} from '../../functions/services/seller_telegram_bot_service';
import { ALL_SELLER_TABS } from '../../src/components/seller/sellerPortalTheme';
import * as sellerBotApi from '../../functions/api/seller/telegram-bot/index';
import * as sellerOrdersIdApi from '../../functions/api/seller/orders/[id]';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_plan07_tg_jwt_secret_unit_test_0001';
const TEST_CODE_KEY = 'synthetic_plan07_code_key_32chars_00000001';
const TEST_BOT_TOKEN = ['818000777', 'SYNTHETIC_PLAN07_BOT_TOKEN_SECRET_00001'].join(':');

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  PASS [${passed}]: ${name}`);
}

interface TgLogEntry {
  method: string;
  body: any;
  url: string;
}

interface MockFetchState {
  tgLogs: TgLogEntry[];
  fileBytesByPath: Record<string, Uint8Array>;
  fileSizeById: Record<string, number>;
  filePathById: Record<string, string>;
  easySlipResponder: (req: Request) => Response;
  easySlipCalls: number;
}

function createMockFetch(state: MockFetchState): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);

    // EasySlip OCR mock
    if (url.startsWith('https://developer.easyslip.com/')) {
      state.easySlipCalls += 1;
      return state.easySlipResponder(new Request(url, init));
    }

    // Telegram file download mock
    const fileMatch = url.match(/^https:\/\/api\.telegram\.org\/file\/bot[^/]+\/(.+)$/);
    if (fileMatch) {
      const fPath = fileMatch[1];
      const bytes = state.fileBytesByPath[fPath];
      if (!bytes) {
        return new Response('not found', { status: 404 });
      }
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(bytes.byteLength),
        },
      });
    }

    // Telegram Bot API mock
    const apiMatch = url.match(/api\.telegram\.org\/bot[^/]+\/([A-Za-z0-9_]+)/);
    const method = apiMatch ? apiMatch[1] : 'unknown';
    const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : {};
    state.tgLogs.push({ method, body, url });

    if (method === 'getMe') {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { id: 818000777, is_bot: true, first_name: 'Plan07 Shop Bot', username: 'plan07_shop_bot' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (method === 'getFile') {
      const fileId = String(body.file_id || '');
      const fPath = state.filePathById[fileId] || `photos/${fileId}.jpg`;
      const fSize = state.fileSizeById[fileId] ?? state.fileBytesByPath[fPath]?.byteLength ?? 1024;
      return new Response(
        JSON.stringify({
          ok: true,
          result: { file_id: fileId, file_path: fPath, file_size: fSize },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: state.tgLogs.length } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}

function assertAllCallbackDataWithin64Bytes(logs: TgLogEntry[]): void {
  const encoder = new TextEncoder();
  for (const entry of logs) {
    const kb = entry.body?.reply_markup?.inline_keyboard;
    if (!Array.isArray(kb)) continue;
    for (const row of kb) {
      if (!Array.isArray(row)) continue;
      for (const btn of row) {
        if (typeof btn?.callback_data === 'string') {
          const byteLen = encoder.encode(btn.callback_data).byteLength;
          assert.ok(
            byteLen <= 64,
            `callback_data exceeds 64B UTF-8 (${byteLen}B): "${btn.callback_data}"`
          );
          if (btn.callback_data.startsWith('bw:')) {
            assert.ok(
              byteLen < 32,
              `Wizard callback_data must be < 32B (${byteLen}B): "${btn.callback_data}"`
            );
          }
        }
      }
    }
  }
}

async function run() {
  console.log('\n=== Suite #129: PLAN-07 Telegram Bot Direct In-Chat Checkout & 6-Language Support ===');
  resetSellerTelegramSchemaCacheForTest();

  const harness = await createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;

  const mockState: MockFetchState = {
    tgLogs: [],
    fileBytesByPath: {},
    fileSizeById: {},
    filePathById: {},
    easySlipCalls: 0,
    easySlipResponder: () => new Response(JSON.stringify({ message: 'default' }), { status: 400 }),
  };
  const fetchImpl = createMockFetch(mockState);
  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    fetchImpl,
  };
  const origin = 'https://universal-mall-shop.pages.dev';

  const nowIso = new Date().toISOString();
  const futureIso = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

  // Seed members, seller, SePay config, EasySlip SLIP_OCR gateway, vouchers, products (all 5 modes), codes & R2 release
  await db.batch([
    db.prepare(`INSERT INTO members (id, full_name, username, email, password_hash, role, balance, status, admin_scopes) VALUES
      ('mem_p07_owner', 'P07 Owner', 'p07owner', 'p07owner@test.local', 'h1', 'USER', 500000, 'active', ''),
      ('mem_p07_buyer', 'P07 Buyer', 'p07buyer', 'p07buyer@test.local', 'h2', 'USER', 2000000, 'active', '')`),
    db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES
      ('seller_p07', 'mem_p07_owner', 'Plan07 Global Store', 'plan07-global', 'ACTIVE')`),
    db.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES
      ('seller_telegram_bot_global_enabled', 'true', datetime('now')),
      ('seller_telegram_bot_require_approval', 'false', datetime('now')),
      ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`),
    db.prepare(`INSERT INTO seller_sepay_configs (
      seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder,
      webhook_key_hash, webhook_key_prefix, connection_verified
    ) VALUES ('seller_p07', 1, 0, 'MBBank', '0911223344', 'PLAN07 STORE', ?, 'sk_p07', 1)`).bind(
      await hashSecretSha256('sepay_secret_p07')
    ),
    db.prepare(`INSERT INTO seller_products (
      id, seller_id, game_slug, name, cover_url, price_core, status, product_type,
      fulfillment_mode, billing_mode, low_stock_threshold, warranty_hours, stock_quantity,
      variants_json, buyer_note_prompt, is_affiliate
    ) VALUES
      ('prod_p07_var', 'seller_p07', 'steam', 'Steam Gift Card', '/logo.webp', 50000, 'APPROVED', 'digital', 'AUTO_VAULT', 'ONE_TIME', 2, 24, 30, '[{"id":"v50","label":"50K Tier","price_core":50000},{"id":"v100","label":"100K Pro","price_core":100000}]', NULL, 0),
      ('prod_p07_r2', 'seller_p07', 'ebook', 'Ultimate Trading Kit ZIP', '/logo.webp', 120000, 'APPROVED', 'digital', 'R2_FILE', 'ONE_TIME', 1, 48, 0, NULL, NULL, 0),
      ('prod_p07_phys', 'seller_p07', 'gear', 'Mechanical Keyboard 75%', '/logo.webp', 650000, 'APPROVED', 'physical', 'MANUAL', 'ONE_TIME', 1, 168, 10, NULL, NULL, 0),
      ('prod_p07_manual', 'seller_p07', 'service', 'Rank Boost Service', '/logo.webp', 150000, 'APPROVED', 'digital', 'MANUAL', 'ONE_TIME', 1, 24, 20, NULL, 'Enter your Game UID & Server', 0),
      ('prod_p07_mcp', 'seller_p07', 'ai', 'Remote MCP Token Pack', '/logo.webp', 80000, 'APPROVED', 'digital', 'REMOTE_MCP', 'ONE_TIME', 1, 24, 15, NULL, NULL, 0),
      ('prod_p07_postpaid', 'seller_p07', 'vps', 'Daily Postpaid Proxy', '/logo.webp', 10000, 'APPROVED', 'digital', 'AUTO_VAULT', 'POSTPAID_DAILY', 1, 24, 10, NULL, NULL, 0),
      ('prod_p07_aff', 'seller_p07', 'aff', 'Partner Affiliate Item', '/logo.webp', 45000, 'APPROVED', 'digital', 'AUTO_VAULT', 'ONE_TIME', 1, 24, 5, NULL, NULL, 1)`),
    db.prepare(`INSERT INTO seller_product_releases (
      id, product_id, seller_id, version, file_name, r2_key, content_type,
      file_size_bytes, sha256_hex, status, created_at, updated_at
    ) VALUES ('rel_p07_r2', 'prod_p07_r2', 'seller_p07', '2.1.0', 'trading-kit-v2.zip', 'releases/seller_p07/trading-kit-v2.zip', 'application/zip', 4096, 'deadbeef00000000000000000000000000000000000000000000000000000001', 'ACTIVE', ?, ?)`).bind(nowIso, nowIso),
    db.prepare(`INSERT INTO seller_vouchers (
      id, seller_id, code, title, discount_type, discount_value, max_discount_core,
      min_order_core, usage_limit, used_count, expires_at, is_active, admin_status,
      per_user_limit, min_qty, scope_mode
    ) VALUES ('vch_p07_save20', 'seller_p07', 'SAVE20', 'Save 20K Promo', 'FIXED', 20000, 20000, 50000, 50, 0, ?, 1, 'APPROVED', 5, 1, 'ALL_SHOP')`).bind(futureIso),
  ]);

  // Seed EasySlip SLIP_OCR gateway in seller_qr_gateways
  const easySlipCredsEnc = await encryptGatewaySecret(
    JSON.stringify({ api_key: 'synthetic_easyslip_key_0001' }),
    TEST_CODE_KEY
  );
  await db
    .prepare(
      `INSERT INTO seller_qr_gateways (
         id, seller_id, provider_code, preset_code, engine_type, display_label,
         settlement_currency, match_mode, public_account_json, credentials_encrypted,
         is_enabled, admin_locked, priority_order
       ) VALUES ('gw_p07_easyslip', 'seller_p07', 'EASYSLIP', '', 'SLIP_OCR', 'PromptPay Thailand (EasySlip)',
         'THB', 'SLIP_OCR_VERIFY', ?, ?, 1, 0, 10)`
    )
    .bind(
      JSON.stringify({
        local_qr_standard: 'LOCAL_PROMPTPAY',
        proxy_type: 'MOBILE',
        proxy_value: '0812345678',
        account_number: '1234567890',
        bank_code: '004',
        account_name: 'PLAN07 STORE',
      }),
      easySlipCredsEnc
    )
    .run();

  // Seed 25 IN_STOCK encrypted codes for prod_p07_var
  for (let i = 1; i <= 25; i++) {
    const codeText = `P07-STEAM-KEY-${String(i).padStart(3, '0')}`;
    const enc = await encryptCode(codeText, TEST_CODE_KEY);
    await db
      .prepare(
        `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status)
         VALUES (?, 'seller_p07', 'prod_p07_var', ?, ?, 'IN_STOCK')`
      )
      .bind(`scd_p07_${i}`, enc, await hashSecretSha256(codeText))
      .run();
  }

  const ownerToken = await createSignedToken('mem_p07_owner', TEST_JWT_SECRET);
  const sellerObj = { id: 'seller_p07', name: 'Plan07 Global Store', slug: 'plan07-global', owner_member_id: 'mem_p07_owner' };

  // -------------------------------------------------------------------------
  // T1: Audit Fix #5 — Backend-only 6-lang dictionaries & eligibility rules
  // -------------------------------------------------------------------------
  await step('T1: Backend-only 6-lang dictionaries (outside src/locales/packs/), accented VI & resolveBotInChatEligibility', () => {
    const viDiacriticRe = /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;
    const packsDir = path.join(REPO_ROOT, 'src', 'locales', 'packs');
    for (const f of fs.readdirSync(packsDir)) {
      assert.ok(!f.startsWith('telegram-bot-'), `Audit Fix #5 violated: ${f} must NOT live in src/locales/packs/`);
    }
    const viBotRaw = fs.readFileSync(path.join(REPO_ROOT, 'functions', 'locales', 'telegram-bot-vi.json'), 'utf8');
    assert.ok(viDiacriticRe.test(viBotRaw), 'functions/locales/telegram-bot-vi.json must retain natural accented Vietnamese');
    const refKeys = Object.keys(JSON.parse(viBotRaw)).sort();
    assert.ok(refKeys.length >= 65, `Expected >= 65 symmetric keys, got ${refKeys.length}`);
    for (const l of SUPPORTED_SELLER_BOT_LANGS) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, 'functions', 'locales', `telegram-bot-${l}.json`), 'utf8');
      assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), refKeys, `Key parity mismatch for telegram-bot-${l}.json`);
    }

    assert.equal(normalizeSellerBotLang('zh-Hans'), 'zh');
    assert.equal(normalizeSellerBotLang('th-TH'), 'th');
    assert.equal(normalizeSellerBotLang('lo-LA'), 'lo');
    assert.equal(normalizeSellerBotLang('ru-RU'), 'ru');
    assert.equal(resolveTelegramBotLang(null, 'zh-CN', 'en'), 'zh');
    assert.equal(resolveTelegramBotLang('th', 'en', 'vi'), 'th');

    // Preserve 2-arg classifyProductTelegramChannel 100% intact
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'physical', fulfillment_mode: 'MANUAL', billing_mode: 'ONE_TIME' }, true).channel_mode,
      'MINI_APP_REDIRECT'
    );
    // New resolveBotInChatEligibility supports AUTO_VAULT, R2_FILE, REMOTE_MCP, MANUAL_SERVICE, PHYSICAL
    assert.equal(resolveBotInChatEligibility({ product_type: 'physical', fulfillment_mode: 'MANUAL', billing_mode: 'ONE_TIME', bot_visible: true }, 'HYBRID_CHAT_FIRST').in_chat_eligible, true);
    assert.equal(resolveBotInChatEligibility({ product_type: 'digital', fulfillment_mode: 'R2_FILE', billing_mode: 'ONE_TIME', bot_visible: true }, 'CHAT_ONLY').in_chat_eligible, true);
    assert.equal(resolveBotInChatEligibility({ product_type: 'digital', fulfillment_mode: 'REMOTE_MCP', billing_mode: 'ONE_TIME', bot_visible: true }, 'HYBRID_CHAT_FIRST').in_chat_eligible, true);
    assert.equal(resolveBotInChatEligibility({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', billing_mode: 'POSTPAID_DAILY', bot_visible: true }, 'HYBRID_CHAT_FIRST').in_chat_eligible, false);
    assert.equal(resolveBotInChatEligibility({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', billing_mode: 'ONE_TIME', is_affiliate: 1, bot_visible: true }, 'HYBRID_CHAT_FIRST').in_chat_eligible, false);
    assert.equal(resolveBotInChatEligibility({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', billing_mode: 'ONE_TIME', bot_visible: false }, 'HYBRID_CHAT_FIRST').effective_channel_mode, 'HIDDEN');
    assert.equal(resolveBotInChatEligibility({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', billing_mode: 'ONE_TIME', bot_visible: true }, 'MINI_APP_ONLY').in_chat_eligible, false);
    assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must remain 17');
  });

  // -------------------------------------------------------------------------
  // T2: Seller Bot PUT 6 langs & 3 checkout_modes (zero SQLITE_CONSTRAINT), auto-detect, l:menu 2x3 & CHAT_ONLY
  // -------------------------------------------------------------------------
  let botRow: any = null;
  await step('T2: PUT 6 langs + 3 checkout_modes without SQLITE_CONSTRAINT, from.language_code auto-detect, 2x3 language grid & CHAT_ONLY', async () => {
    for (const langCode of SUPPORTED_SELLER_BOT_LANGS) {
      const putRes = await sellerBotApi.onRequestPut({
        request: new Request(`${origin}/api/seller/telegram-bot`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({
            ...(langCode === 'vi' ? { bot_token: TEST_BOT_TOKEN } : {}),
            lang_code: langCode,
            checkout_mode: langCode === 'th' ? 'CHAT_ONLY' : langCode === 'ru' ? 'MINI_APP_ONLY' : 'HYBRID_CHAT_FIRST',
            owner_notify_chat_id: '700999111',
            notify_new_order: true,
            notify_low_stock: true,
          }),
        }),
        env,
      } as any);
      assert.equal(putRes.status, 200, `PUT failed for lang_code=${langCode}`);
      const json: any = await putRes.json();
      assert.equal(json.bot.lang_code, langCode);
      assert.ok(json.bot.mini_app_url.includes(`/${langCode}/gian-hang/plan07-global`), `Mini App URL must sync /${langCode}/gian-hang/`);
    }

    // Reset bot to HYBRID_CHAT_FIRST / en default for interactive tests
    await sellerBotApi.onRequestPut({
      request: new Request(`${origin}/api/seller/telegram-bot`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ lang_code: 'en', checkout_mode: 'HYBRID_CHAT_FIRST', owner_notify_chat_id: '700999111' }),
      }),
      env,
    } as any);
    botRow = await db.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ?').bind('seller_p07').first<any>();
    assert.ok(botRow);

    // First /start auto-detects Thai (th-TH) without SQLITE_CONSTRAINT
    mockState.tgLogs.length = 0;
    const startTh = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      update: {
        update_id: 7001,
        message: { from: { id: 607001, username: 'th_buyer', language_code: 'th-TH' }, chat: { id: 607001, type: 'private' }, text: '/start' },
      },
      origin,
    });
    assert.equal(startTh.action, 'start');
    const custTh = await db
      .prepare("SELECT lang_code, preferred_lang FROM seller_telegram_customers WHERE seller_id = 'seller_p07' AND telegram_user_id = '607001'")
      .first<any>();
    assert.equal(custTh?.lang_code, 'th');
    assert.equal(custTh?.preferred_lang, 'en', 'Legacy preferred_lang must stay in (vi,en)');
    const welcomeTh = mockState.tgLogs.find((c) => c.method === 'sendMessage');
    assert.ok(JSON.stringify(welcomeTh?.body?.reply_markup).includes('/th/gian-hang/plan07-global'), 'Mini App link must use /th/');
    assert.ok(JSON.stringify(welcomeTh?.body?.reply_markup).includes('l:menu'), 'Main menu must expose l:menu button');

    // Open 2x3 language grid via l:menu and switch through all 6 langs via l:set:*
    mockState.tgLogs.length = 0;
    const menuRes = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      update: {
        update_id: 7002,
        callback_query: { id: 'cb_lmenu', from: { id: 607001 }, message: { chat: { id: 607001, type: 'private' } }, data: 'l:menu' },
      },
      origin,
    });
    assert.equal(menuRes.action, 'cb_lang_menu');
    const gridMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage');
    assert.equal(gridMsg?.body?.reply_markup?.inline_keyboard?.[0]?.length, 3);
    assert.equal(gridMsg?.body?.reply_markup?.inline_keyboard?.[1]?.length, 3);

    for (const targetLang of SUPPORTED_SELLER_BOT_LANGS) {
      mockState.tgLogs.length = 0;
      const setRes = await processSellerTelegramUpdate({
        db,
        env,
        bot: botRow,
        seller: sellerObj,
        botToken: TEST_BOT_TOKEN,
        update: {
          update_id: 7010 + SUPPORTED_SELLER_BOT_LANGS.indexOf(targetLang),
          callback_query: { id: `cb_l_${targetLang}`, from: { id: 607001 }, message: { chat: { id: 607001, type: 'private' } }, data: `l:set:${targetLang}` },
        },
        origin,
      });
      assert.equal(setRes.action, 'cb_lang');
      const cRow = await db
        .prepare("SELECT lang_code, preferred_lang FROM seller_telegram_customers WHERE seller_id = 'seller_p07' AND telegram_user_id = '607001'")
        .first<any>();
      assert.equal(cRow?.lang_code, targetLang);
      assert.equal(cRow?.preferred_lang, targetLang === 'vi' ? 'vi' : 'en');
      const msg = mockState.tgLogs.find((c) => c.method === 'sendMessage');
      assert.ok(JSON.stringify(msg?.body?.reply_markup).includes(`/${targetLang}/gian-hang/plan07-global`));
    }

    // CHAT_ONLY mode hides Mini App web_app button everywhere
    mockState.tgLogs.length = 0;
    const chatOnlyBot = { ...botRow, checkout_mode: 'CHAT_ONLY' };
    await processSellerTelegramUpdate({
      db,
      env,
      bot: chatOnlyBot,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      update: {
        update_id: 7020,
        message: { from: { id: 607001 }, chat: { id: 607001, type: 'private' }, text: '/start' },
      },
      origin,
    });
    const chatOnlyMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage');
    assert.ok(!JSON.stringify(chatOnlyMsg?.body?.reply_markup).includes('web_app'), 'CHAT_ONLY must hide Mini App web_app button');
    assertAllCallbackDataWithin64Bytes(mockState.tgLogs);
  });

  // Helper to send callback or text as buyer
  let nextUpdateId = 7100;
  const sendCb = async (userId: number, data: string, botOverride = botRow) => {
    await db
      .prepare('UPDATE seller_telegram_customers SET rate_window_count = 0 WHERE seller_id = ? AND telegram_user_id = ?')
      .bind('seller_p07', String(userId))
      .run();
    const uid = ++nextUpdateId;
    return processSellerTelegramUpdate({
      db,
      env,
      bot: botOverride,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      update: {
        update_id: uid,
        callback_query: {
          id: `cb_${uid}`,
          from: { id: userId, username: `buyer_${userId}`, language_code: 'vi' },
          message: { chat: { id: userId, type: 'private' } },
          data,
        },
      },
      origin,
    });
  };
  const sendText = async (userId: number, text: string, botOverride = botRow) => {
    await db
      .prepare('UPDATE seller_telegram_customers SET rate_window_count = 0 WHERE seller_id = ? AND telegram_user_id = ?')
      .bind('seller_p07', String(userId))
      .run();
    const uid = ++nextUpdateId;
    return processSellerTelegramUpdate({
      db,
      env,
      bot: botOverride,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN,
      update: {
        update_id: uid,
        message: {
          from: { id: userId, username: `buyer_${userId}`, language_code: 'vi' },
          chat: { id: userId, type: 'private' },
          text,
        },
      },
      origin,
    });
  };

  // Link buyer 607002 to mem_p07_buyer for Core Wallet & R2 tests
  await db
    .prepare(
      `INSERT INTO seller_telegram_customers (id, seller_id, telegram_user_id, telegram_chat_id, telegram_username, preferred_lang, lang_code, linked_member_id)
       VALUES ('tgc_p07_linked', 'seller_p07', '607002', '607002', 'linked_buyer', 'vi', 'vi', 'mem_p07_buyer')`
    )
    .run();

  // -------------------------------------------------------------------------
  // T3: AUTO_VAULT Wizard (variant + qty=2 + shop voucher SAVE20 + SePay QR) + callback_data <= 64B
  // -------------------------------------------------------------------------
  await step('T3: AUTO_VAULT Wizard with variant + qty + shop voucher SAVE20 + SePay QR & callback_data <= 64B', async () => {
    mockState.tgLogs.length = 0;
    await sendCb(607002, 'i:prod_p07_var');
    const detailMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage');
    const startBtn = detailMsg?.body?.reply_markup?.inline_keyboard?.flat().find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(startBtn, 'Product detail must expose bw:start:<idx> button');

    const rStart = await sendCb(607002, startBtn.callback_data);
    assert.equal(rStart.action, 'wiz_step_variant');

    // Pick variant 1 (100K Pro = 100,000 VND)
    const rVar = await sendCb(607002, 'bw:v:1');
    assert.equal(rVar.action, 'wiz_variant_selected');

    // Pick quantity 2 -> subtotal 200,000 VND
    const rQty = await sendCb(607002, 'bw:q:2');
    assert.equal(rQty.action, 'wiz_prompt_voucher');

    // Apply shop voucher SAVE20 (-20,000 -> final 180,000 VND)
    const rVchPrompt = await sendCb(607002, 'bw:vch:input');
    assert.equal(rVchPrompt.action, 'wiz_voucher_prompt_input');
    const rVchText = await sendText(607002, 'save20');
    assert.equal(rVchText.action, 'wiz_prompt_payment');

    // Choose VietQR SePay
    const rPay = await sendCb(607002, 'bw:pm:sepay');
    assert.equal(rPay.action, 'wiz_pay_sepay_ok');

    const parentRow = await db
      .prepare("SELECT total_amount, status FROM seller_parent_orders WHERE buyer_member_id = 'mem_p07_buyer' ORDER BY created_at DESC LIMIT 1")
      .first<any>();
    assert.equal(Number(parentRow?.total_amount), 180000, 'Final order must recompute 2 * 100,000 - 20,000 = 180,000 VND');
    assert.equal(parentRow?.status, 'PENDING_PAYMENT');

    const children = await db
      .prepare("SELECT id, voucher_code, selected_variant_json, code_id FROM seller_orders WHERE product_id = 'prod_p07_var' AND status = 'PENDING_PAYMENT'")
      .all<any>();
    assert.equal(children.results.length, 2, 'Qty=2 must reserve 2 child orders & 2 vault codes');
    assert.equal(children.results[0].voucher_code, 'SAVE20');
    assert.ok(String(children.results[0].selected_variant_json).includes('100K Pro'));

    // Cancel to free pending slots & stock cleanly
    const cancelRes = await sendCb(607002, `x:${children.results[0].id}`);
    assert.equal(cancelRes.action, 'cb_cancel');
    const reservedLeft = await db
      .prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_p07_var' AND status = 'RESERVED'")
      .first<{ cnt: number }>();
    assert.equal(Number(reservedLeft?.cnt || 0), 0, 'Cancelling multi-qty order must release ALL reserved codes');
    assertAllCallbackDataWithin64Bytes(mockState.tgLogs);
  });

  // -------------------------------------------------------------------------
  // T4: R2_FILE Wizard + Core settle + dl:<grantId> signed download & limit enforcement
  // -------------------------------------------------------------------------
  await step('T4: R2_FILE Wizard + settlement issues digital_file_grants + dl:<grantId> signed URL & limit guard', async () => {
    mockState.tgLogs.length = 0;
    await sendCb(607002, 'i:prod_p07_r2');
    const startBtn = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(startBtn);

    await sendCb(607002, startBtn.callback_data);
    await sendCb(607002, 'bw:q:1');
    await sendCb(607002, 'bw:vch:skip');
    mockState.tgLogs.length = 0;
    const rCore = await sendCb(607002, 'bw:pm:core');
    assert.equal(rCore.action, 'wiz_pay_core_ok');

    const buyerR2Msg = mockState.tgLogs.find((c) => c.method === 'sendMessage' && String(c.body.chat_id) === '607002');
    const dlBtn = buyerR2Msg?.body?.reply_markup?.inline_keyboard?.flat().find((b: any) => String(b?.callback_data || '').startsWith('dl:'));
    assert.ok(dlBtn, 'R2_FILE settlement must send dl:<grantId> button');
    const grantId = String(dlBtn.callback_data).slice(3);

    // Tap dl:<grantId> -> issues valid HMAC-signed URL
    mockState.tgLogs.length = 0;
    const dlRes = await sendCb(607002, `dl:${grantId}`);
    assert.equal(dlRes.action, 'cb_dl_signed');
    const linkMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage' && String(c.body.chat_id) === '607002');
    const urlBtn = linkMsg?.body?.reply_markup?.inline_keyboard?.flat().find((b: any) => typeof b?.url === 'string');
    assert.ok(urlBtn && urlBtn.url.includes(`/api/downloads/${grantId}`), 'Must emit signed download URL');
    const parsed = new URL(urlBtn.url);
    const sigCheck = await verifyDownloadGrantSignature({
      grantId,
      expRaw: parsed.searchParams.get('exp'),
      sigRaw: parsed.searchParams.get('sig'),
      env,
    });
    assert.equal(sigCheck.ok, true, 'Issued R2 download link signature must verify cleanly');

    // Verify dl:<grantId> does NOT pre-increment download_count (no double-counting!),
    // and real GET /api/downloads/:grantId streams 200 OK with single atomic CAS 0 -> 1
    const grantBeforeGet = await db
      .prepare('SELECT download_count, max_downloads FROM digital_file_grants WHERE id = ?')
      .bind(grantId)
      .first<{ download_count: number; max_downloads: number }>();
    assert.equal(Number(grantBeforeGet?.download_count || 0), 0, 'dl:<grantId> must not double-count download_count before GET');

    const mockR2Env = {
      ...env,
      DIGITAL_ASSETS_BUCKET: {
        get: async () => ({ body: new TextEncoder().encode('PK-MOCK-ZIP-PAYLOAD') }),
      },
    };
    const streamRes = await handleSignedDownloadRoute(new Request(urlBtn.url, { method: 'GET' }), mockR2Env, grantId, false);
    assert.equal(streamRes.status, 200, 'Signed R2 download URL must stream 200 OK');
    const grantAfterGet = await db
      .prepare('SELECT order_id, download_count FROM digital_file_grants WHERE id = ?')
      .bind(grantId)
      .first<{ order_id: string; download_count: number }>();
    assert.equal(Number(grantAfterGet?.download_count || 0), 1, 'GET /api/downloads/:grantId must atomically increment download_count 0 -> 1');

    // Refunded order must be blocked on dl:<grantId> even if grant row is still ACTIVE!
    mockState.tgLogs.length = 0;
    await db.prepare("UPDATE seller_orders SET status = 'REFUNDED' WHERE id = ?").bind(grantAfterGet!.order_id).run();
    const dlRefunded = await sendCb(607002, `dl:${grantId}`);
    assert.equal(dlRefunded.action, 'cb_dl_order_not_paid', 'REFUNDED order must be blocked from minting signed R2 download link');
    assert.ok(
      !mockState.tgLogs.some((c) => JSON.stringify(c.body).includes('/api/downloads/')),
      'No signed URL may be emitted for a REFUNDED order'
    );
    await db.prepare("UPDATE seller_orders SET status = 'PAID' WHERE id = ?").bind(grantAfterGet!.order_id).run();

    // Exhaust download_count -> both dl:<grantId> AND GET /api/downloads/:grantId must reject atomically
    await db.prepare('UPDATE digital_file_grants SET download_count = max_downloads WHERE id = ?').bind(grantId).run();
    const dlExhausted = await sendCb(607002, `dl:${grantId}`);
    assert.equal(dlExhausted.action, 'cb_dl_limit_exceeded');
    const streamExhausted = await handleSignedDownloadRoute(new Request(urlBtn.url, { method: 'GET' }), mockR2Env, grantId, false);
    assert.equal(streamExhausted.status, 403, 'Exhausted grant must return 403 DOWNLOAD_LIMIT_EXCEEDED');
    assertAllCallbackDataWithin64Bytes(mockState.tgLogs);
  });

  // -------------------------------------------------------------------------
  // T5: PHYSICAL Wizard (save address + 1-tap bw:addr:saved) & MANUAL_SERVICE Wizard (buyer note)
  // -------------------------------------------------------------------------
  let physicalOrderId = '';
  await step('T5: PHYSICAL saved shipping address (1-tap bw:addr:saved) & MANUAL_SERVICE buyer note + owner alerts', async () => {
    // 5a. PHYSICAL first order -> saves shipping address
    mockState.tgLogs.length = 0;
    await sendCb(607002, 'i:prod_p07_phys');
    const physStart = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(physStart);
    await sendCb(607002, physStart.callback_data);
    const rPhysQty = await sendCb(607002, 'bw:q:1');
    assert.equal(rPhysQty.action, 'wiz_prompt_address');
    const rPhysAddr = await sendText(607002, 'Nguyen Van A | 0901234567 | 123 Le Loi, Q1, HCMC');
    assert.equal(rPhysAddr.action, 'wiz_prompt_voucher');

    // Saved to customer profile
    const savedRow = await db
      .prepare("SELECT saved_shipping_address_json FROM seller_telegram_customers WHERE seller_id = 'seller_p07' AND telegram_user_id = '607002'")
      .first<{ saved_shipping_address_json: string | null }>();
    assert.ok(savedRow?.saved_shipping_address_json && savedRow.saved_shipping_address_json.includes('0901234567'));

    await sendCb(607002, 'bw:vch:skip');
    mockState.tgLogs.length = 0;
    const rPhysPay = await sendCb(607002, 'bw:pm:core');
    assert.equal(rPhysPay.action, 'wiz_pay_core_ok');
    const ownerPhysMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage' && String(c.body.chat_id) === '700999111');
    assert.ok(ownerPhysMsg && String(ownerPhysMsg.body.text).includes('0901234567'), 'Owner alert must include shipping address');

    const physOrd = await db
      .prepare("SELECT id FROM seller_orders WHERE product_id = 'prod_p07_phys' ORDER BY created_at DESC LIMIT 1")
      .first<{ id: string }>();
    physicalOrderId = physOrd!.id;

    // 5b. PHYSICAL 2nd order -> offers 1-tap bw:addr:saved
    await sendCb(607002, physStart.callback_data);
    const rPhys2Qty = await sendCb(607002, 'bw:q:1');
    assert.equal(rPhys2Qty.action, 'wiz_prompt_address_saved');
    const rSavedTap = await sendCb(607002, 'bw:addr:saved');
    assert.equal(rSavedTap.action, 'wiz_addr_saved_wiz_prompt_voucher');
    await sendCb(607002, 'bw:cancel');

    // 5c. MANUAL_SERVICE -> captures buyer note & delivers receipt + owner alert with note
    mockState.tgLogs.length = 0;
    await sendCb(607002, 'i:prod_p07_manual');
    const manStart = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(manStart);
    await sendCb(607002, manStart.callback_data);
    const rManQty = await sendCb(607002, 'bw:q:1');
    assert.equal(rManQty.action, 'wiz_prompt_note');
    const rManNote = await sendText(607002, 'UID: 9988776655 Server Asia');
    assert.equal(rManNote.action, 'wiz_prompt_voucher');
    await sendCb(607002, 'bw:vch:skip');
    mockState.tgLogs.length = 0;
    const rManPay = await sendCb(607002, 'bw:pm:core');
    assert.equal(rManPay.action, 'wiz_pay_core_ok');
    const ownerManMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage' && String(c.body.chat_id) === '700999111');
    const buyerManMsg = mockState.tgLogs.find((c) => c.method === 'sendMessage' && String(c.body.chat_id) === '607002');
    assert.ok(ownerManMsg && String(ownerManMsg.body.text).includes('UID: 9988776655'), 'Owner alert must include buyer note');
    assert.ok(buyerManMsg && String(buyerManMsg.body.text).includes('UID: 9988776655'), 'Buyer receipt must include buyer note');
    assertAllCallbackDataWithin64Bytes(mockState.tgLogs);
  });

  // -------------------------------------------------------------------------
  // T6: 20-code AUTO_VAULT auto-splitting <= 3,500 chars with (1/N) numbering
  // -------------------------------------------------------------------------
  await step('T6: 20-code AUTO_VAULT delivery splits cleanly into numbered (1/N) messages each <= 3,500 chars', async () => {
    const bulkParentId = 'tgpo_bulk20_test';
    const bulkOrders: any[] = [];
    const deliveredCodes: any[] = [];
    const insertStmts: D1PreparedStatement[] = [
      db.prepare(
        `INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, total_amount, payment_method, status, expires_at)
         VALUES (?, 'PO-BULK-20', 'mem_p07_buyer', 1000000, 'QR_SEPAY', 'PAID', ?)`
      ).bind(bulkParentId, futureIso),
    ];

    for (let i = 1; i <= 20; i++) {
      const oid = `ord_bulk20_${i}`;
      const ocode = `ORD-B20-${String(i).padStart(2, '0')}`;
      const longCode = `BULK-KEY-${String(i).padStart(2, '0')}-` + 'X'.repeat(230);
      insertStmts.push(
        db.prepare(
          `INSERT INTO seller_orders (
             id, order_code, parent_order_id, buyer_member_id, buyer_name, seller_id,
             product_id, product_name, delivered_code, price_core, status, payment_method, product_type
           ) VALUES (?, ?, ?, 'mem_p07_buyer', 'BulkBuyer', 'seller_p07', 'prod_p07_var', 'Steam Gift Card', ?, 50000, 'PAID', 'QR_SEPAY', 'digital')`
        ).bind(oid, ocode, bulkParentId, longCode),
        db.prepare(
          `INSERT INTO seller_telegram_bot_orders (
             order_id, parent_order_id, seller_id, bot_public_id, telegram_user_id, telegram_chat_id, delivery_notify_status, owner_notify_status
           ) VALUES (?, ?, 'seller_p07', ?, '607002', '607002', 'PENDING', 'SENT')`
        ).bind(oid, bulkParentId, botRow.bot_public_id)
      );
      bulkOrders.push({
        id: oid,
        order_code: ocode,
        product_id: 'prod_p07_var',
        product_name: 'Steam Gift Card',
        price_core: 50000,
        delivered_code: longCode,
      });
      deliveredCodes.push({ orderId: oid, orderCode: ocode, deliveredCode: longCode });
    }
    await db.batch(insertStmts);

    mockState.tgLogs.length = 0;
    const hookRes = await notifySellerTelegramBotOrderSettled(db, env, {
      sellerId: 'seller_p07',
      orders: bulkOrders,
      deliveredCodes,
      paymentChannel: 'DIRECT_SEPAY',
    });
    assert.equal(hookRes.buyerSentCount, 20);
    const buyerChunks = mockState.tgLogs.filter((c) => c.method === 'sendMessage' && String(c.body.chat_id) === '607002');
    assert.ok(buyerChunks.length >= 2, `Expected >= 2 split messages for 20 long codes, got ${buyerChunks.length}`);
    for (const chunk of buyerChunks) {
      assert.ok(String(chunk.body.text).length <= 3500, `Chunk length ${String(chunk.body.text).length} exceeded 3500 chars`);
    }
    const combined = buyerChunks.map((c) => String(c.body.text)).join('\n');
    assert.ok(combined.includes('(1/'), 'First chunk must contain (1/N) part indicator');
    for (let i = 1; i <= 20; i++) {
      assert.ok(combined.includes(`BULK-KEY-${String(i).padStart(2, '0')}-`), `Missing code #${i} in split delivery`);
    }
  });

  // -------------------------------------------------------------------------
  // T7: Universal QR EasySlip Thai Slip OCR in Chat (Audit Fix #4 & #6)
  // -------------------------------------------------------------------------
  await step('T7: Thai Slip OCR in chat — <= 1 MiB photo guard, stale timestamp & non-THB rejection, idempotent single delivery', async () => {
    // 7a. Unit test selectBestTelegramPhotoForSlip
    const pickedValid = selectBestTelegramPhotoForSlip([
      { file_id: 'small', file_size: 120_000, width: 320, height: 320 },
      { file_id: 'medium_ok', file_size: 850_000, width: 1024, height: 1024 },
      { file_id: 'too_big', file_size: 1_800_000, width: 2048, height: 2048 },
    ]);
    assert.equal(pickedValid?.file_id, 'medium_ok', 'Must select largest photo <= 1 MiB');

    const pickedFallback = selectBestTelegramPhotoForSlip([
      { file_id: 'big_a', file_size: 1_500_000, width: 1400, height: 1400 },
      { file_id: 'big_b', file_size: 2_400_000, width: 2000, height: 2000 },
    ]);
    assert.equal(pickedFallback?.file_id, 'big_a', 'Must fallback to smallest photo when all exceed 1 MiB');

    // 7b. Create Universal QR EasySlip order via Wizard
    mockState.tgLogs.length = 0;
    await sendCb(607001, 'i:prod_p07_var');
    const varStart = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(varStart);
    await sendCb(607001, varStart.callback_data);
    await sendCb(607001, 'bw:v:0'); // 50,000 VND
    await sendCb(607001, 'bw:q:1');
    await sendCb(607001, 'bw:vch:skip');

    mockState.tgLogs.length = 0;
    const rUqr = await sendCb(607001, 'bw:pm:uqr:easyslip');
    assert.equal(rUqr.action, 'wiz_pay_uqr_slip_await');

    const pendingIntent = await db
      .prepare("SELECT * FROM seller_qr_payment_intents WHERE seller_id = 'seller_p07' AND engine_type = 'SLIP_OCR' AND status = 'PENDING' ORDER BY created_at DESC LIMIT 1")
      .first<any>();
    assert.ok(pendingIntent, 'EasySlip intent must exist');

    // State-machine lock while AWAIT_SLIP: stale bw:pm:* / bw:v:* / bw:q:* / bw:vch:* MUST NOT duplicate order or overwrite pending_order_id
    const ordersBeforeSlipLock = Number(
      (await db.prepare("SELECT COUNT(*) AS cnt FROM seller_orders WHERE seller_id = 'seller_p07'").first<{ cnt: number }>())?.cnt || 0
    );
    for (const staleCb of ['bw:pm:sepay', 'bw:pm:uqr:easyslip', 'bw:v:1', 'bw:q:2', 'bw:vch:skip']) {
      const lockRes = await sendCb(607001, staleCb);
      assert.equal(lockRes.action, 'wiz_await_slip_locked', `Stale callback ${staleCb} must be blocked during AWAIT_SLIP`);
    }
    const ordersAfterSlipLock = Number(
      (await db.prepare("SELECT COUNT(*) AS cnt FROM seller_orders WHERE seller_id = 'seller_p07'").first<{ cnt: number }>())?.cnt || 0
    );
    assert.equal(ordersAfterSlipLock, ordersBeforeSlipLock, 'Stale callbacks during AWAIT_SLIP must create 0 new orders');
    const sessStillSlip = await getActiveCheckoutWizardSession(db, 'seller_p07', '607001');
    assert.equal(sessStillSlip.session?.step, 'AWAIT_SLIP');
    assert.equal(sessStillSlip.session?.pending_order_id, pendingIntent.id);
    const expectedMajorThb = (Number(pendingIntent.payable_minor_amount) / 100).toFixed(2);

    const sendPhotoUpdate = async (photos: any[]) => {
      const uid = ++nextUpdateId;
      return processSellerTelegramUpdate({
        db,
        env,
        bot: botRow,
        seller: sellerObj,
        botToken: TEST_BOT_TOKEN,
        update: {
          update_id: uid,
          message: {
            from: { id: 607001, username: 'th_buyer' },
            chat: { id: 607001, type: 'private' },
            photo: photos,
          },
        },
        origin,
      });
    };

    // 7c. Oversized > 1 MiB photo rejected BEFORE calling EasySlip OCR!
    mockState.easySlipCalls = 0;
    mockState.filePathById['photo_oversize'] = 'photos/oversize.jpg';
    mockState.fileSizeById['photo_oversize'] = 1_500_000;
    mockState.fileBytesByPath['photos/oversize.jpg'] = new Uint8Array(1_100_000);
    const overRes = await sendPhotoUpdate([{ file_id: 'photo_oversize', file_size: 1_500_000 }]);
    assert.equal(overRes.action, 'photo_slip_too_large');
    assert.equal(mockState.easySlipCalls, 0, 'Oversized photo must NEVER invoke OCR provider');

    // 7d. Stale timestamp (< created_at - 120s) rejected BEFORE burning transRef!
    mockState.filePathById['photo_ok'] = 'photos/ok_slip.jpg';
    mockState.fileSizeById['photo_ok'] = 2048;
    mockState.fileBytesByPath['photos/ok_slip.jpg'] = new Uint8Array(2048).fill(0xab);
    const staleDateIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    mockState.easySlipResponder = () =>
      new Response(
        JSON.stringify({
          data: {
            transRef: 'TH_SLIP_STALE_001',
            date: staleDateIso,
            amount: { amount: Number(expectedMajorThb), currency: 'THB' },
            receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-x6789-0' }, name: { th: 'PLAN07 STORE' } } },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const staleRes = await sendPhotoUpdate([{ file_id: 'photo_ok', file_size: 2048 }]);
    assert.equal(staleRes.action, 'photo_slip_stale_timestamp');
    const burnedStale = await db
      .prepare("SELECT id FROM seller_qr_webhook_events WHERE external_tx_id = 'TH_SLIP_STALE_001'")
      .first();
    assert.equal(burnedStale, null, 'Stale slip must NOT burn transRef');

    // 7e. Non-THB currency rejected BEFORE burning transRef!
    mockState.easySlipResponder = () =>
      new Response(
        JSON.stringify({
          data: {
            transRef: 'TH_SLIP_USD_001',
            date: new Date().toISOString(),
            amount: { amount: Number(expectedMajorThb), currency: 'USD' },
            receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-x6789-0' }, name: { th: 'PLAN07 STORE' } } },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const usdRes = await sendPhotoUpdate([{ file_id: 'photo_ok', file_size: 2048 }]);
    assert.equal(usdRes.action, 'photo_slip_currency_mismatch');
    const burnedUsd = await db
      .prepare("SELECT id FROM seller_qr_webhook_events WHERE external_tx_id = 'TH_SLIP_USD_001'")
      .first();
    assert.equal(burnedUsd, null, 'Non-THB slip must NOT burn transRef');

    // 7f. Valid THB slip settles idempotently and delivers code EXACTLY ONCE (Audit Fix #4)
    mockState.tgLogs.length = 0;
    mockState.easySlipResponder = () =>
      new Response(
        JSON.stringify({
          data: {
            transRef: 'TH_SLIP_VALID_999',
            date: new Date().toISOString(),
            amount: { amount: Number(expectedMajorThb), currency: 'THB' },
            receiver: { bank: { id: '004' }, account: { bank: { account: 'xxx-x-x6789-0' }, name: { th: 'PLAN07 STORE' } } },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    const validSlipRes = await sendPhotoUpdate([
      { file_id: 'photo_tiny', file_size: 100 },
      { file_id: 'photo_ok', file_size: 2048 },
      { file_id: 'photo_oversize', file_size: 1_500_000 },
    ]);
    assert.equal(validSlipRes.action, 'photo_slip_settled');

    const buyerDeliveryMsgs = mockState.tgLogs.filter(
      (c) => c.method === 'sendMessage' && String(c.body.chat_id) === '607001' && String(c.body.text).includes('P07-STEAM-KEY-')
    );
    assert.equal(buyerDeliveryMsgs.length, 1, 'Audit Fix #4: Universal QR settlement must deliver code EXACTLY ONCE');
    const sessAfterSlip = await getActiveCheckoutWizardSession(db, 'seller_p07', '607001');
    assert.equal(sessAfterSlip.session, null, 'Wizard AWAIT_SLIP session must be cleared after settlement');
  });

  // -------------------------------------------------------------------------
  // T8: Wizard Guardrails (<= 3 pending cap, /start exits Wizard, Owner /stock priority) & Order Shipped Hook
  // -------------------------------------------------------------------------
  await step('T8: <= 3 pending cap, /start exits Wizard, owner /stock priority & notifySellerTelegramBotOrderShipped on POST /api/seller/orders/:id', async () => {
    // 8a. 3 pending Wizard orders succeed; 4th is blocked
    mockState.tgLogs.length = 0;
    await sendCb(607003, 'i:prod_p07_var');
    const startBtn = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(startBtn);

    for (let n = 1; n <= 3; n++) {
      await sendCb(607003, startBtn.callback_data);
      await sendCb(607003, 'bw:v:0');
      await sendCb(607003, 'bw:q:1');
      await sendCb(607003, 'bw:vch:skip');
      const rOk = await sendCb(607003, 'bw:pm:sepay');
      assert.equal(rOk.action, 'wiz_pay_sepay_ok', `Pending Wizard order #${n} should succeed`);
    }
    await sendCb(607003, startBtn.callback_data);
    await sendCb(607003, 'bw:v:0');
    await sendCb(607003, 'bw:q:1');
    await sendCb(607003, 'bw:vch:skip');
    const r4 = await sendCb(607003, 'bw:pm:sepay');
    assert.equal(r4.action, 'wiz_pay_err_MAX_PENDING_ORDERS_REACHED', '4th concurrent pending Wizard order must be blocked');

    // 8b. State-machine bypass protection: bw:pm:* on VARIANT / ADDRESS / NOTE steps must be rejected with 0 new orders
    const ordersBeforeBypass = Number(
      (await db.prepare("SELECT COUNT(*) AS cnt FROM seller_orders WHERE seller_id = 'seller_p07'").first<{ cnt: number }>())?.cnt || 0
    );
    // On VARIANT step (prod_p07_var has variants; variant_index is null)
    await sendCb(607003, startBtn.callback_data);
    const bypassVar = await sendCb(607003, 'bw:pm:sepay');
    assert.equal(bypassVar.action, 'wiz_step_mismatch', 'bw:pm:* must be rejected on VARIANT step');
    const bypassQtyEarly = await sendCb(607003, 'bw:q:1');
    assert.equal(bypassQtyEarly.action, 'wiz_step_mismatch', 'bw:q:* must be rejected before variant is chosen');

    // On ADDRESS step (PHYSICAL product without shipping address yet)
    mockState.tgLogs.length = 0;
    await sendCb(607003, 'i:prod_p07_phys');
    const physStart8 = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(physStart8);
    await sendCb(607003, physStart8.callback_data);
    await sendCb(607003, 'bw:q:1'); // now in step ADDRESS
    const bypassAddr = await sendCb(607003, 'bw:pm:sepay');
    assert.equal(bypassAddr.action, 'wiz_step_mismatch', 'bw:pm:* must be rejected on ADDRESS step');

    // On NOTE step (MANUAL_SERVICE with required buyer_note_prompt)
    mockState.tgLogs.length = 0;
    await sendCb(607003, 'i:prod_p07_manual');
    const manStart8 = mockState.tgLogs
      .find((c) => c.method === 'sendMessage')
      ?.body?.reply_markup?.inline_keyboard?.flat()
      .find((b: any) => String(b?.callback_data || '').startsWith('bw:start:'));
    assert.ok(manStart8);
    await sendCb(607003, manStart8.callback_data);
    await sendCb(607003, 'bw:q:1'); // now in step NOTE
    const bypassNote = await sendCb(607003, 'bw:pm:sepay');
    assert.equal(bypassNote.action, 'wiz_step_mismatch', 'bw:pm:* must be rejected on NOTE step');

    const ordersAfterBypass = Number(
      (await db.prepare("SELECT COUNT(*) AS cnt FROM seller_orders WHERE seller_id = 'seller_p07'").first<{ cnt: number }>())?.cnt || 0
    );
    assert.equal(ordersAfterBypass, ordersBeforeBypass, 'Step-bypass attempts must create 0 new orders');

    // 8c. /start immediately clears active Wizard session
    await sendCb(607003, startBtn.callback_data);
    const activeBefore = await getActiveCheckoutWizardSession(db, 'seller_p07', '607003');
    assert.ok(activeBefore.session, 'Wizard session should be active before /start');
    await sendText(607003, '/start');
    const activeAfter = await getActiveCheckoutWizardSession(db, 'seller_p07', '607003');
    assert.equal(activeAfter.session, null, '/start must immediately exit/clear Wizard session');

    // 8c. Verified owner /stock session takes strict priority over buyer Wizard text input
    //     even when BOTH an active owner_session AND an active checkout_session exist concurrently!
    const ownerChatId = 700999111;
    await sendText(ownerChatId, '/start');
    await sendCb(ownerChatId, startBtn.callback_data);
    await sendCb(ownerChatId, 'bw:v:0');
    await sendCb(ownerChatId, 'bw:q:custom'); // Wizard now awaiting QTY text
    const stockPrompt = await sendText(ownerChatId, '/stock prod_p07_var');
    assert.equal(stockPrompt.action, 'owner_stock_prompt');
    // Re-seed an active buyer checkout wizard session alongside the active owner /stock session
    await db
      .prepare(
        `INSERT OR REPLACE INTO seller_telegram_checkout_sessions
         (seller_id, telegram_chat_id, telegram_user_id, step, product_id, quantity, expires_at, updated_at)
         VALUES ('seller_p07', ?, ?, 'QTY', 'prod_p07_var', 1, ?, datetime('now'))`
      )
      .bind(String(ownerChatId), String(ownerChatId), new Date(Date.now() + 10 * 60 * 1000).toISOString())
      .run();
    const stockImport = await sendText(ownerChatId, 'OWNER-PRIORITY-CODE-001');
    assert.equal(stockImport.action, 'owner_stock_imported', 'Owner /stock session must take strict priority over concurrent buyer Wizard');

    // 8d. POST /api/seller/orders/:id (action: SHIPPING) triggers notifySellerTelegramBotOrderShipped!
    mockState.tgLogs.length = 0;
    const shipRes = await sellerOrdersIdApi.onRequestPost({
      params: { id: physicalOrderId },
      request: new Request(`${origin}/api/seller/orders/${physicalOrderId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({
          action: 'SHIPPING',
          carrier: 'GHN',
          tracking_code: 'GHN-P07-778899',
          note: 'Deliver during office hours',
        }),
      }),
      env,
    } as any);
    assert.equal(shipRes.status, 200);
    const buyerShipMsg = mockState.tgLogs.find(
      (c) => c.method === 'sendMessage' && String(c.body.chat_id) === '607002' && String(c.body.text).includes('GHN-P07-778899')
    );
    assert.ok(buyerShipMsg, 'Buyer must receive Telegram tracking code notification on SHIPPING update');

    // Direct helper smoke check on non-bot order returns notified: false cleanly
    const nonBotShip = await notifySellerTelegramBotOrderShipped(db, env, {
      orderId: 'ord_nonexistent_000',
      sellerId: 'seller_p07',
      trackingCode: 'GHN-NONE',
    });
    assert.equal(nonBotShip.notified, false);

    // Static check: SellerTelegramBotManager exposes 6 languages + 3 checkout modes
    const uiSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/components/seller/SellerTelegramBotManager.tsx'), 'utf8');
    for (const l of SUPPORTED_SELLER_BOT_LANGS) {
      assert.ok(uiSrc.includes(`<option value="${l}">`), `SellerTelegramBotManager missing language option ${l}`);
    }
    assert.ok(uiSrc.includes('HYBRID_CHAT_FIRST') && uiSrc.includes('CHAT_ONLY') && uiSrc.includes('MINI_APP_ONLY'));
    assert.ok(
      uiSrc.includes('{Boolean(bot?.admin_locked) && (') && !uiSrc.includes('{bot?.admin_locked && ('),
      'SellerTelegramBotManager must guard SQLite integer admin_locked with Boolean() to prevent JSX falsy-zero leak'
    );
  });

  harness.raw?.close?.();
  console.log(`\nSuite #129 PASSED (${passed}/${passed} checks)!\n`);
}

run().catch((err) => {
  console.error('Suite #129 FAILED:', err);
  process.exit(1);
});
