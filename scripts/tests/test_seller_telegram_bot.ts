/**
 * Suite #57 — Per-Seller Telegram Bot Storefront (Hybrid Chat + Mini App, 0-VPS) & Admin Governance
 * Runs against real Cloudflare Pages Function handlers + production schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import {
  classifyProductTelegramChannel,
  getSellerTelegramBotGlobalPolicy,
  notifySellerTelegramBotOrderSettled,
  resetSellerTelegramSchemaCacheForTest,
} from '../../functions/services/seller_telegram_bot_service';
import {
  hashSecretSha256,
  settleDirectSepayTransfer,
} from '../../functions/services/seller_sepay_service';
import {
  applyHtmlSecurityHeaders,
  STANDARD_HTML_CSP,
  TELEGRAM_MINIAPP_STORE_HTML_CSP,
} from '../../functions/services/html_security_headers';
import * as sellerBotApi from '../../functions/api/seller/telegram-bot/index';
import * as sellerBotActionsApi from '../../functions/api/seller/telegram-bot/actions';
import * as sellerBotWebhookApi from '../../functions/api/webhooks/telegram/seller/[botPublicId]';
import * as adminSellerBotsApi from '../../functions/api/admin/seller-telegram-bots/index';
import * as sellerLinkApi from '../../functions/api/telegram/seller-link';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_seller_tg_bot_jwt_secret_unit_test_001';
const TEST_CODE_KEY = 'synthetic_marketplace_code_key_unit_test_32chars';
const TEST_ADMIN_SYNC_SECRET = 'synthetic_admin_sync_secret_for_unit_test_only';
const TEST_PLATFORM_BOT_TOKEN = ['999000111', 'SYNTHETIC_PLATFORM_BOT_SECRET_00000001'].join(':');
const TEST_SELLER_BOT_TOKEN = ['888000222', 'SYNTHETIC_SELLER_BOT_SECRET_0000000002'].join(':');

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

interface TelegramCallLog {
  method: string;
  body: any;
  url: string;
}

function createMockTelegramFetch(logs: TelegramCallLog[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const match = url.match(/api\.telegram\.org\/bot[^/]+\/([A-Za-z0-9_]+)/);
    const method = match ? match[1] : 'unknown';
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    logs.push({ method, body, url });

    if (method === 'getMe') {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { id: 888000222, is_bot: true, first_name: 'Shop Alpha Bot', username: 'shop_alpha_test_bot' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (method === 'getWebhookInfo') {
      const setCall = [...logs].reverse().find((c) => c.method === 'setWebhook');
      return new Response(
        JSON.stringify({
          ok: true,
          result: {
            url: setCall?.body?.url || '',
            pending_update_count: 0,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: logs.length } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}

async function run() {
  console.log('\n=== Suite #57: Seller Telegram Bot Storefront & Admin Governance ===');
  resetSellerTelegramSchemaCacheForTest();

  const harness = await createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const tgLogs: TelegramCallLog[] = [];
  const mockFetch = createMockTelegramFetch(tgLogs);

  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    ADMIN_SYNC_SECRET: TEST_ADMIN_SYNC_SECRET,
    TELEGRAM_BOT_TOKEN: TEST_PLATFORM_BOT_TOKEN,
    fetchImpl: mockFetch,
  };

  // Seed members, sellers, staff subaccount, products, SePay config, and encrypted vault codes
  await db.batch([
    db.prepare(`INSERT INTO members (id, full_name, username, email, password_hash, role, balance, status, admin_scopes) VALUES
      ('mem_owner1', 'Owner One', 'owner1', 'owner1@test.local', 'h1', 'USER', 500000, 'active', ''),
      ('mem_owner2', 'Owner Two', 'owner2', 'owner2@test.local', 'h2', 'USER', 100000, 'active', ''),
      ('mem_staff1', 'Staff One', 'staff1', 'staff1@test.local', 'h3', 'USER', 0, 'active', ''),
      ('mem_buyer1', 'Buyer One', 'buyer1', 'buyer1@test.local', 'h4', 'USER', 200000, 'active', ''),
      ('mem_admin1', 'Admin One', 'admin1', 'admin1@test.local', 'h5', 'admin', 0, 'active', 'SELLER_TELEGRAM_BOT_MANAGE')`),
    db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES
      ('seller_alpha', 'mem_owner1', 'Alpha Digital Shop', 'alpha-digital', 'ACTIVE'),
      ('seller_beta', 'mem_owner2', 'Beta Shop', 'beta-shop', 'ACTIVE')`),
    db.prepare(`INSERT INTO seller_subaccounts (id, seller_id, member_id, member_email, role, invited_by) VALUES
      ('sub_staff1', 'seller_alpha', 'mem_staff1', 'staff1@test.local', 'MANAGE_STOCK', 'mem_owner1')`),
    db.prepare(`INSERT INTO system_settings (key, value, updated_at) VALUES
      ('seller_telegram_bot_global_enabled', 'true', datetime('now')),
      ('seller_telegram_bot_require_approval', 'true', datetime('now'))`),
    db.prepare(`INSERT INTO seller_sepay_configs (
      seller_id, is_enabled, admin_locked, bank_name, account_number, account_holder,
      webhook_key_hash, webhook_key_prefix, connection_verified
    ) VALUES ('seller_alpha', 1, 0, 'MBBank', '0900112233', 'ALPHA SHOP', ?, 'sk_test', 1)`).bind(
      await hashSecretSha256('sepay_wh_secret_alpha')
    ),
    db.prepare(`INSERT INTO seller_products (
      id, seller_id, game_slug, name, cover_url, price_core, status, product_type,
      fulfillment_mode, billing_mode, low_stock_threshold, warranty_hours, stock_quantity
    ) VALUES
      ('prod_auto1', 'seller_alpha', 'steam', 'Steam Key 50K', 'https://cdn.test/1.webp', 50000, 'APPROVED', 'digital', 'AUTO_VAULT', 'ONE_TIME', 2, 24, 3),
      ('prod_phys1', 'seller_alpha', 'gear', 'Gaming Mouse Pro', 'https://cdn.test/2.webp', 350000, 'APPROVED', 'physical', 'MANUAL', 'ONE_TIME', 1, 168, 10),
      ('prod_var1', 'seller_alpha', 'netflix', 'Netflix VIP Plans', 'https://cdn.test/3.webp', 80000, 'APPROVED', 'digital', 'AUTO_VAULT', 'ONE_TIME', 1, 24, 5)`),
    db.prepare(`UPDATE seller_products SET variants_json = '[{"id":"v1","label":"1 Month"}]' WHERE id = 'prod_var1'`),
  ]);

  // Seed 3 encrypted IN_STOCK vault codes for prod_auto1
  for (let i = 1; i <= 3; i++) {
    const enc = await encryptCode(`STEAM-TEST-CODE-000${i}`, TEST_CODE_KEY);
    await db
      .prepare(
        `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status)
         VALUES (?, 'seller_alpha', 'prod_auto1', ?, ?, 'IN_STOCK')`
      )
      .bind(`code_${i}`, enc, await hashSecretSha256(`STEAM-TEST-CODE-000${i}`))
      .run();
  }

  const owner1Token = await createSignedToken('mem_owner1', TEST_JWT_SECRET);
  const owner2Token = await createSignedToken('mem_owner2', TEST_JWT_SECRET);
  const staff1Token = await createSignedToken('mem_staff1', TEST_JWT_SECRET);
  const buyer1Token = await createSignedToken('mem_buyer1', TEST_JWT_SECRET);
  const adminToken = await createSignedToken('mem_admin1', TEST_JWT_SECRET);
  const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` };

  // -------------------------------------------------------------------------
  // 1. Product channel classification SSOT
  // -------------------------------------------------------------------------
  await step('1. classifyProductTelegramChannel explicitly separates Bot Chat vs Mini App vs Hidden', () => {
    assert.deepEqual(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', billing_mode: 'ONE_TIME' }, true),
      { channel_mode: 'BOT_CHAT_DIRECT', channel_reason: 'AUTO_VAULT_READY', has_variants: false, requires_buyer_note: false }
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'physical', fulfillment_mode: 'MANUAL', billing_mode: 'ONE_TIME' }, true).channel_reason,
      'PHYSICAL_PRODUCT'
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', variants_json: '[{"id":"a"}]' }, true).channel_reason,
      'HAS_VARIANTS'
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', buyer_note_prompt: 'Enter UID' }, true).channel_reason,
      'REQUIRES_BUYER_NOTE'
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'MANUAL' }, true).channel_reason,
      'MANUAL_FULFILLMENT'
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', billing_mode: 'POSTPAID_DAILY' }, true).channel_reason,
      'SUBSCRIPTION_BILLING'
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT', is_affiliate: 1 }, true).channel_reason,
      'AFFILIATE_PRODUCT'
    );
    assert.equal(
      classifyProductTelegramChannel({ product_type: 'digital', fulfillment_mode: 'AUTO_VAULT' }, false).channel_mode,
      'HIDDEN'
    );
  });

  // -------------------------------------------------------------------------
  // 2. Fail-closed crypto, platform bot block, Seller connect & duplicate block
  // -------------------------------------------------------------------------
  let botPublicId = '';
  let plainWebhookSecret = '';

  await step('2. Fail-closed encryption, platform-bot anti-hijack, Seller connect (PENDING_APPROVAL) & duplicate token rejection', async () => {
    // 2a. Missing MARKETPLACE_CODE_KEY -> 500 fail-closed
    const noKeyRes = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner1Token}` },
        body: JSON.stringify({ bot_token: TEST_SELLER_BOT_TOKEN }),
      }),
      env: { ...env, MARKETPLACE_CODE_KEY: '' },
    } as any);
    assert.equal(noKeyRes.status, 500);

    // 2b. Platform bot token -> 403 forbidden
    const platRes = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner1Token}` },
        body: JSON.stringify({ bot_token: TEST_PLATFORM_BOT_TOKEN }),
      }),
      env,
    } as any);
    assert.equal(platRes.status, 403);
    const platJson = (await platRes.json()) as any;
    assert.equal(platJson.code, 'PLATFORM_BOT_TOKEN_FORBIDDEN');

    // 2c. Valid Seller Alpha connect -> encrypted, PENDING_APPROVAL (no setWebhook yet because require_approval=true)
    const putRes = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner1Token}` },
        body: JSON.stringify({
          bot_token: TEST_SELLER_BOT_TOKEN,
          owner_notify_chat_id: '777000999',
          support_contact: '@alpha_support',
          notify_new_order: true,
          notify_low_stock: true,
        }),
      }),
      env,
    } as any);
    assert.equal(putRes.status, 200);
    const putJson = (await putRes.json()) as any;
    assert.equal(putJson.success, true);
    assert.equal(putJson.bot.approval_status, 'PENDING_APPROVAL');
    assert.equal(putJson.bot.bot_username, 'shop_alpha_test_bot');
    assert.ok(!JSON.stringify(putJson).includes(TEST_SELLER_BOT_TOKEN), 'Raw bot token must NEVER leak in API response');
    assert.equal(tgLogs.filter((c) => c.method === 'setWebhook').length, 0, 'Must NOT call setWebhook while PENDING_APPROVAL');
    botPublicId = putJson.bot.bot_public_id;

    // 2d. Seller Beta tries to reuse SAME token -> 409 DUPLICATE_BOT_TOKEN
    const dupRes = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner2Token}` },
        body: JSON.stringify({ bot_token: TEST_SELLER_BOT_TOKEN }),
      }),
      env,
    } as any);
    assert.equal(dupRes.status, 409);
    const dupJson = (await dupRes.json()) as any;
    assert.equal(dupJson.code, 'DUPLICATE_BOT_TOKEN');
  });

  // -------------------------------------------------------------------------
  // 3. RBAC enforcement: Staff read-only GET allowed, write PUT/POST/DELETE forbidden
  // -------------------------------------------------------------------------
  await step('3. Staff subaccount can GET read-only with explicit product channels, blocked 403 on PUT/actions/DELETE', async () => {
    const getRes = await sellerBotApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        headers: { Authorization: `Bearer ${staff1Token}` },
      }),
      env,
    } as any);
    assert.equal(getRes.status, 200);
    const getJson = (await getRes.json()) as any;
    assert.equal(getJson.can_edit, false);
    assert.equal(getJson.channel_summary.bot_chat_direct, 1);
    assert.equal(getJson.channel_summary.mini_app_redirect, 2);

    const staffPut = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
        body: JSON.stringify({ is_enabled: false }),
      }),
      env,
    } as any);
    assert.equal(staffPut.status, 403);

    const staffAct = await sellerBotActionsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
        body: JSON.stringify({ action: 'toggle_product_visibility', product_id: 'prod_phys1', bot_visible: false }),
      }),
      env,
    } as any);
    assert.equal(staffAct.status, 403);
  });

  // -------------------------------------------------------------------------
  // 4. Admin Full Governance: unauth 401, Approve -> setWebhook + Mini App menu, Hot-Lock -> deleteWebhook, Global Switch
  // -------------------------------------------------------------------------
  await step('4. Admin Governance: Approve activates setWebhook + Mini App, Hot-Lock calls deleteWebhook, Kill-Switch & Corrupt Policy fail-closed', async () => {
    // 4a. Unauth 401
    const unauth = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots'), env },
      []
    );
    assert.equal(unauth.status, 401);

    // 4b. Admin list sees 1 pending bot
    const listRes = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      { request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots', { headers: adminHeaders }), env },
      []
    );
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as any;
    assert.equal(listJson.kpi.pending_approval, 1);
    assert.equal(listJson.policy.global_enabled, true);
    assert.equal(listJson.policy.require_approval, true);

    // 4c. Admin Approves -> triggers setWebhook (with secret_token) & setChatMenuButton (web_app)
    const appRes = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots/seller_alpha/approve', {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ note: 'Verified shop' }),
        }),
        env,
      },
      ['seller_alpha', 'approve']
    );
    assert.equal(appRes.status, 200);
    const setWhCall = tgLogs.find((c) => c.method === 'setWebhook');
    assert.ok(setWhCall, 'Approve MUST invoke Telegram setWebhook');
    assert.ok(setWhCall!.body.url.endsWith(`/api/webhooks/telegram/seller/${botPublicId}`));
    plainWebhookSecret = String(setWhCall!.body.secret_token || '');
    assert.ok(plainWebhookSecret.length >= 32);

    const menuCall = tgLogs.find((c) => c.method === 'setChatMenuButton');
    assert.ok(menuCall, 'Approve MUST invoke setChatMenuButton');
    assert.ok(menuCall!.body.menu_button.web_app.url.includes('/gian-hang/alpha-digital?src=tg_bot'));

    // 4d. Admin Inspect getWebhookInfo
    const inspRes = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots/seller_alpha/inspect', {
          method: 'POST',
          headers: adminHeaders,
        }),
        env,
      },
      ['seller_alpha', 'inspect']
    );
    assert.equal(inspRes.status, 200);
    const inspJson = (await inspRes.json()) as any;
    assert.equal(inspJson.webhook_info.expected_url_matches, true);

    // 4e. Admin Hot-Lock -> D1 locked + deleteWebhook called + webhook ignores incoming update + DELETE/test_notify blocked (P0-1, P1-2)
    const lockRes = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots/seller_alpha/lock', {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ admin_locked: true, reason: 'Policy violation test' }),
        }),
        env,
      },
      ['seller_alpha', 'lock']
    );
    assert.equal(lockRes.status, 200);
    assert.ok(tgLogs.some((c) => c.method === 'deleteWebhook'), 'Hot-Lock MUST invoke deleteWebhook');

    // P0-1: Locked seller CANNOT wipe lock/audit record via DELETE
    const delLockedRes = await sellerBotApi.onRequestDelete({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${owner1Token}` },
      }),
      env,
    } as any);
    assert.equal(delLockedRes.status, 403);
    assert.equal(((await delLockedRes.json()) as any).code, 'BOT_ADMIN_LOCKED');

    // P1-2: Locked seller CANNOT relay outbound messages via test_owner_notify
    const testLockedRes = await sellerBotActionsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner1Token}` },
        body: JSON.stringify({ action: 'test_owner_notify', owner_notify_chat_id: '777000999' }),
      }),
      env,
    } as any);
    assert.equal(testLockedRes.status, 403);
    assert.equal(((await testLockedRes.json()) as any).code, 'BOT_ADMIN_LOCKED');

    const lockedWhRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({ update_id: 9001, message: { from: { id: 5001 }, chat: { id: 5001, type: 'private' }, text: '/start' } }),
      }),
      env,
    } as any);
    assert.equal(lockedWhRes.status, 200);
    assert.equal(((await lockedWhRes.json()) as any).reason, 'BOT_INACTIVE_OR_LOCKED');

    // Unlock again for subsequent tests
    const unlockRes = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots/seller_alpha/lock', {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify({ admin_locked: false }),
        }),
        env,
      },
      ['seller_alpha', 'lock']
    );
    assert.equal(unlockRes.status, 200);

    // 4f. Corrupt policy value in system_settings fails closed
    await db
      .prepare(`UPDATE system_settings SET value = 'CORRUPTED_VAL' WHERE key = 'seller_telegram_bot_global_enabled'`)
      .run();
    const corruptPolicy = await getSellerTelegramBotGlobalPolicy(db);
    assert.equal(corruptPolicy.state, 'CORRUPT_DATA');
    assert.equal(corruptPolicy.global_enabled, false);
    await db
      .prepare(`UPDATE system_settings SET value = 'true' WHERE key = 'seller_telegram_bot_global_enabled'`)
      .run();
  });

  // -------------------------------------------------------------------------
  // 5. Webhook fail-closed auth & update_id idempotency
  // -------------------------------------------------------------------------
  await step('5. Webhook rejects wrong secret with 403 & deduplicates duplicate update_id', async () => {
    const badRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong_secret_token' },
        body: JSON.stringify({ update_id: 1000 }),
      }),
      env,
    } as any);
    assert.equal(badRes.status, 403);

    const beforeMsgs = tgLogs.filter((c) => c.method === 'sendMessage').length;
    const okReq = () =>
      sellerBotWebhookApi.onRequestPost({
        params: { botPublicId },
        request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
          body: JSON.stringify({
            update_id: 1001,
            message: { from: { id: 6001, username: 'guest_tg' }, chat: { id: 6001, type: 'private' }, text: '/start' },
          }),
        }),
        env,
      } as any);

    const first = await okReq();
    assert.equal(first.status, 200);
    const afterFirst = tgLogs.filter((c) => c.method === 'sendMessage').length;
    assert.equal(afterFirst, beforeMsgs + 1);

    const second = await okReq();
    assert.equal(second.status, 200);
    assert.equal(((await second.json()) as any).duplicate, true);
    assert.equal(tgLogs.filter((c) => c.method === 'sendMessage').length, afterFirst, 'Duplicate update_id must not send another message');
  });

  // -------------------------------------------------------------------------
  // 6. Guest VietQR order flow, MAX 2 pending DoS cap & cancel reservation release
  // -------------------------------------------------------------------------
  let order1Id = '';
  let order1GroupCode = '';
  let order2Id = '';

  await step('6. Guest Telegram SePay VietQR purchase, anti-DoS cap (max 2 pending) & atomic cancel releasing stock', async () => {
    const sendCb = async (updateId: number, cbData: string) =>
      sellerBotWebhookApi.onRequestPost({
        params: { botPublicId },
        request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
          body: JSON.stringify({
            update_id: updateId,
            callback_query: {
              id: `cb_${updateId}`,
              from: { id: 6001, username: 'guest_tg' },
              message: { chat: { id: 6001, type: 'private' } },
              data: cbData,
            },
          }),
        }),
        env,
      } as any);

    // Order #1 via VietQR SePay
    const r1 = await sendCb(2001, 'b:sepay:prod_auto1');
    assert.equal(((await r1.json()) as any).action, 'cb_buy_sepay_ok');
    const photoCall = [...tgLogs].reverse().find((c) => c.method === 'sendPhoto');
    assert.ok(photoCall && String(photoCall.body.photo).includes('amount=50000') && String(photoCall.body.photo).includes('des=SHP-QR-'), 'VietQR URL must include exact amount=50000 & des=SHP-QR-');
    // Order #2 via VietQR SePay
    const r2 = await sendCb(2002, 'b:sepay:prod_auto1');
    assert.equal(((await r2.json()) as any).action, 'cb_buy_sepay_ok');
    // Order #3 MUST BE BLOCKED (MAX_PENDING_ORDERS_REACHED = 2)
    const r3 = await sendCb(2003, 'b:sepay:prod_auto1');
    assert.equal(((await r3.json()) as any).action, 'cb_buy_err_MAX_PENDING_ORDERS_REACHED');

    const ordersRes = await db
      .prepare(`SELECT id, shop_qr_group_code, status, code_id FROM seller_orders WHERE seller_id = 'seller_alpha' ORDER BY created_at ASC`)
      .all<any>();
    assert.equal(ordersRes.results.length, 2);
    order1Id = ordersRes.results[0].id;
    order1GroupCode = ordersRes.results[0].shop_qr_group_code;
    order2Id = ordersRes.results[1].id;

    // Cancel order #2 -> releases its RESERVED code back to IN_STOCK
    const rCancel = await sendCb(2004, `x:${order2Id}`);
    assert.equal(((await rCancel.json()) as any).action, 'cb_cancel');
    const stockAfterCancel = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'prod_auto1' AND status = 'IN_STOCK'`)
      .first<{ cnt: number }>();
    assert.equal(Number(stockAfterCancel?.cnt || 0), 2, 'Cancelling order #2 must restore its code to IN_STOCK');
  });

  // -------------------------------------------------------------------------
  // 7. Real settleDirectSepayTransfer triggers idempotent Telegram delivery + owner alert + low-stock cooldown
  // -------------------------------------------------------------------------
  await step('7. SePay settlement delivers decrypted code to Telegram buyer exactly once, notifies owner & respects low-stock cooldown', async () => {
    const beforeLogCount = tgLogs.length;
    const sepayCfg = await db
      .prepare(`SELECT * FROM seller_sepay_configs WHERE seller_id = 'seller_alpha' LIMIT 1`)
      .first<any>();

    const settle = await settleDirectSepayTransfer(db, env, sepayCfg, {
      sellerId: 'seller_alpha',
      sepayTxId: 'sepay_tg_tx_001',
      gateway: 'MBBank',
      accountNumber: '0900112233',
      amount: 50000,
      content: `CK ${order1GroupCode}`,
    });
    assert.equal(settle.status, 'COMPLETED');

    const newMessages = tgLogs.slice(beforeLogCount).filter((c) => c.method === 'sendMessage');
    const buyerDeliveryMsg = newMessages.find((m) => String(m.body.chat_id) === '6001');
    const ownerOrderMsg = newMessages.find((m) => String(m.body.chat_id) === '777000999' && String(m.body.text).includes('New Paid Order'));
    const ownerLowStockMsg = newMessages.find((m) => String(m.body.chat_id) === '777000999' && String(m.body.text).includes('Low Code Stock Alert'));

    assert.ok(buyerDeliveryMsg, 'Buyer must receive delivered code in Telegram chat');
    assert.ok(String(buyerDeliveryMsg!.body.text).includes('STEAM-TEST-CODE-'), 'Delivered message must include decrypted code');
    assert.ok(ownerOrderMsg, 'Shop owner must receive new order alert');
    assert.ok(ownerLowStockMsg, 'Shop owner must receive low-stock alert when remaining <= threshold (2 <= 2)');

    // Second invocation MUST NOT duplicate buyer delivery or low-stock alert
    const secondHook = await notifySellerTelegramBotOrderSettled(db, env, {
      sellerId: 'seller_alpha',
      orders: [{ id: order1Id, order_code: 'ORD-DUP', product_id: 'prod_auto1', product_name: 'Steam Key 50K', price_core: 50000 }],
      paymentChannel: 'DIRECT_SEPAY',
    });
    assert.equal(secondHook.buyerSentCount, 0, 'Idempotent delivery guard must prevent duplicate buyer code message');
    assert.equal(secondHook.lowStockAlerts, 0, '6h low-stock cooldown must prevent duplicate low-stock spam');
  });

  // -------------------------------------------------------------------------
  // 8. Member 1-time link (/api/telegram/seller-link) & 2-step Core Wallet checkout
  // -------------------------------------------------------------------------
  await step('8. Member account link token + 2-step Core Wallet checkout atomically debits balance & delivers code', async () => {
    await db
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', '{"platform_wallet_enabled":true}', datetime('now'))`
      )
      .run();
    // Guest cannot buy via Core before linking
    const unlinkedCore = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3001,
          callback_query: { id: 'cb_3001', from: { id: 6001 }, message: { chat: { id: 6001, type: 'private' } }, data: 'c:core:prod_auto1' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await unlinkedCore.json()) as any).action, 'cb_buy_err_MEMBER_NOT_LINKED');

    // Member generates 1-time link
    const linkRes = await sellerLinkApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/seller-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyer1Token}` },
        body: JSON.stringify({ seller_slug: 'alpha-digital' }),
      }),
      env,
    } as any);
    assert.equal(linkRes.status, 200);
    const linkJson = (await linkRes.json()) as any;
    const tokenParam = new URL(linkJson.deep_link).searchParams.get('start') || '';
    assert.ok(tokenParam.startsWith('link_'));

    // Telegram buyer sends /start link_<token>
    const startLinkRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3002,
          message: { from: { id: 6001 }, chat: { id: 6001, type: 'private' }, text: `/start ${tokenParam}` },
        }),
      }),
      env,
    } as any);
    assert.equal(((await startLinkRes.json()) as any).action, 'start_link_success');

    // Reusing token fails
    const replayLinkRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3003,
          message: { from: { id: 6002 }, chat: { id: 6002, type: 'private' }, text: `/start ${tokenParam}` },
        }),
      }),
      env,
    } as any);
    assert.equal(((await replayLinkRes.json()) as any).action, 'start_link_expired');

    // Step 1: b:core:prod_auto1 only prompts confirmation (0 balance deducted) & encodes quoted price (P1-1)
    const promptRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3004,
          callback_query: { id: 'cb_3004', from: { id: 6001 }, message: { chat: { id: 6001, type: 'private' } }, data: 'b:core:prod_auto1' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await promptRes.json()) as any).action, 'cb_core_confirm_prompt');
    const balBefore = await db.prepare(`SELECT balance FROM members WHERE id = 'mem_buyer1'`).first<{ balance: number }>();
    assert.equal(Number(balBefore?.balance), 200000);

    // P1-1: Price bait-and-switch protection (stale quoted price 40000 vs current 50000 -> re-prompts, 0 debit)
    const stalePriceRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 30041,
          callback_query: { id: 'cb_30041', from: { id: 6001 }, message: { chat: { id: 6001, type: 'private' } }, data: 'c:core:prod_auto1:40000' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await stalePriceRes.json()) as any).action, 'cb_core_price_changed');
    const balStill = await db.prepare(`SELECT balance FROM members WHERE id = 'mem_buyer1'`).first<{ balance: number }>();
    assert.equal(Number(balStill?.balance), 200000);

    // P0-3: BANNED member cannot debit Core Wallet via Telegram Bot
    await db.prepare(`UPDATE members SET status = 'BANNED' WHERE id = 'mem_buyer1'`).run();
    const bannedRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 30042,
          callback_query: { id: 'cb_30042', from: { id: 6001 }, message: { chat: { id: 6001, type: 'private' } }, data: 'c:core:prod_auto1:50000' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await bannedRes.json()) as any).action, 'cb_buy_err_MEMBER_BANNED');
    await db.prepare(`UPDATE members SET status = 'active' WHERE id = 'mem_buyer1'`).run();

    // Step 2: c:core:prod_auto1:50000 debits 50,000 Core, records GROSS 50,000 HOLD ledger (P0-2) & delivers code
    const confirmRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3005,
          callback_query: { id: 'cb_3005', from: { id: 6001 }, message: { chat: { id: 6001, type: 'private' } }, data: 'c:core:prod_auto1:50000' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await confirmRes.json()) as any).action, 'cb_buy_core_ok');
    const balAfter = await db.prepare(`SELECT balance FROM members WHERE id = 'mem_buyer1'`).first<{ balance: number }>();
    assert.equal(Number(balAfter?.balance), 150000);

    // Verify P0-2 escrow contract: HOLD = gross 50000 and seller_orders.fee_core = 0
    const coreOrderRow = await db
      .prepare(`SELECT id, fee_core FROM seller_orders WHERE seller_id = 'seller_alpha' AND payment_method = 'CORE' LIMIT 1`)
      .first<{ id: string; fee_core: number }>();
    assert.equal(Number(coreOrderRow?.fee_core), 0, 'Core order must keep fee_core=0 until escrow release');
    const holdLedger = await db
      .prepare(`SELECT amount_core FROM seller_ledger WHERE seller_id = 'seller_alpha' AND order_id = ? AND type = 'HOLD' LIMIT 1`)
      .bind(coreOrderRow!.id)
      .first<{ amount_core: number }>();
    assert.equal(Number(holdLedger?.amount_core), 50000, 'Escrow HOLD ledger must record full gross price_core');

    // P0-3: Shop owner self-purchase via linked Core Wallet MUST be blocked
    await db
      .prepare(
        `INSERT INTO seller_telegram_customers (id, seller_id, telegram_user_id, telegram_chat_id, linked_member_id)
         VALUES ('tgc_self', 'seller_alpha', '7777', '7777', 'mem_owner1')`
      )
      .run();
    const selfBuyRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3006,
          callback_query: { id: 'cb_3006', from: { id: 7777 }, message: { chat: { id: 7777, type: 'private' } }, data: 'c:core:prod_auto1:50000' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await selfBuyRes.json()) as any).action, 'cb_buy_err_SELF_PURCHASE_FORBIDDEN');

    // P0-4: Custom /start welcome HTML is strictly escaped
    await db
      .prepare(`UPDATE seller_telegram_bots SET welcome_message_vi = 'Gi\u00e1 < 50k & <a href="https://evil.test">phish</a>' WHERE seller_id = 'seller_alpha'`)
      .run();
    const beforeHtmlIdx = tgLogs.length;
    await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3007,
          message: { from: { id: 6001 }, chat: { id: 6001, type: 'private' }, text: '/start' },
        }),
      }),
      env,
    } as any);
    const welcomeMsg = tgLogs.slice(beforeHtmlIdx).find((c) => c.method === 'sendMessage');
    assert.ok(welcomeMsg && String(welcomeMsg.body.text).includes('&lt;a href=') && !String(welcomeMsg.body.text).includes('<a href='), 'Custom welcome MUST escape raw HTML tags');

    // P1-6: /unlink clears linked_member_id cleanly
    const unlinkRes = await sellerBotWebhookApi.onRequestPost({
      params: { botPublicId },
      request: new Request(`https://universal-mall-shop.pages.dev/api/webhooks/telegram/seller/${botPublicId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': plainWebhookSecret },
        body: JSON.stringify({
          update_id: 3008,
          message: { from: { id: 6001 }, chat: { id: 6001, type: 'private' }, text: '/unlink' },
        }),
      }),
      env,
    } as any);
    assert.equal(((await unlinkRes.json()) as any).action, 'unlink');
    const unlinkedCust = await db
      .prepare(`SELECT linked_member_id FROM seller_telegram_customers WHERE seller_id = 'seller_alpha' AND telegram_user_id = '6001'`)
      .first<{ linked_member_id: string | null }>();
    assert.equal(unlinkedCust?.linked_member_id, null);
  });

  // -------------------------------------------------------------------------
  // 9. Static wiring & guardrails check
  // -------------------------------------------------------------------------
  await step('9. Static wiring: Migration 0080, Rule 8 scope, PublicStoreView Mini App deep-link & i18n guard', () => {
    const mig = fs.readFileSync(path.join(REPO_ROOT, 'scripts/verify-and-apply-d1-migrations.mjs'), 'utf8');
    assert.ok(mig.includes('0080_seller_telegram_bot_v1'));
    const apiKeys = fs.readFileSync(path.join(REPO_ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
    assert.ok(apiKeys.includes('SELLER_TELEGRAM_BOT_MANAGE'));
    const pubStore = fs.readFileSync(path.join(REPO_ROOT, 'src/components/seller/PublicStoreView.tsx'), 'utf8');
    assert.ok(pubStore.includes('deepLinkProductHandledRef'));
    const i18nCheck = fs.readFileSync(path.join(REPO_ROOT, 'scripts/check-hardcoded-i18n.cjs'), 'utf8');
    assert.ok(i18nCheck.includes('SellerTelegramBotManager.tsx'));
    assert.ok(i18nCheck.includes('AdminSellerTelegramBotsModule.tsx'));
  });

  // -------------------------------------------------------------------------
  // 10. Worker HTML Security Headers: Telegram Mini App framing scoped strictly to storefront /gian-hang/*
  // -------------------------------------------------------------------------
  await step('10. Worker HTML Security Headers allow Telegram Web framing ONLY on storefront /gian-hang/* & /en/gian-hang/*', () => {
    for (const urlStr of [
      'https://universal-mall-shop.pages.dev/gian-hang/alpha-digital',
      'https://universal-mall-shop.pages.dev/en/gian-hang/alpha-digital',
    ]) {
      const h = new Headers({ 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY' });
      const u = new URL(urlStr);
      assert.equal(applyHtmlSecurityHeaders(h, u.pathname, u), true);
      assert.equal(h.get('X-Frame-Options'), null);
      assert.equal(h.get('Content-Security-Policy'), TELEGRAM_MINIAPP_STORE_HTML_CSP);
      assert.ok((h.get('Content-Security-Policy') || '').includes('https://web.telegram.org'));
      assert.ok((h.get('Content-Security-Policy') || '').includes('https://webk.telegram.org'));
      assert.ok((h.get('Content-Security-Policy') || '').includes('https://webz.telegram.org'));
    }

    for (const urlStr of [
      'https://universal-mall-shop.pages.dev/',
      'https://universal-mall-shop.pages.dev/seller',
      'https://universal-mall-shop.pages.dev/gian-hang',
      'https://admin-universal-mall.pages.dev/admin',
      'https://admin-universal-mall.pages.dev/gian-hang/alpha-digital',
    ]) {
      const h = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
      const u = new URL(urlStr);
      assert.equal(applyHtmlSecurityHeaders(h, u.pathname, u), true);
      assert.equal(h.get('X-Frame-Options'), 'DENY');
      assert.equal(h.get('Content-Security-Policy'), STANDARD_HTML_CSP);
      assert.ok((h.get('Content-Security-Policy') || '').includes("frame-ancestors 'none'"));
    }
  });

  harness.sqlite?.close?.();
  console.log(`\n🎉 Suite #57 PASSED (${passed}/${passed} checks)!\n`);
}

run().catch((err) => {
  console.error('❌ Suite #57 FAILED:', err);
  process.exit(1);
});
