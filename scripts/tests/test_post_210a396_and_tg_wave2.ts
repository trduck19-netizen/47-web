/**
 * Suite #59 — Post-210a396 Audit Fixes (§1–§7) & Seller Telegram Bot Wave 2
 * Runs against real Cloudflare Pages Function handlers + production schema (`schema/d1_prod_schema.sql`).
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import { decryptCode, encryptCode } from '../../functions/services/marketplace_service';
import {
  PER_CHAT_MAX_UPDATES_PER_WINDOW,
  notifySellerTelegramBotOrderSettled,
  parseOwnerStockPayload,
  processSellerTelegramUpdate,
  resetSellerTelegramSchemaCacheForTest,
} from '../../functions/services/seller_telegram_bot_service';
import {
  applyHtmlSecurityHeaders,
  STANDARD_HTML_CSP,
  TELEGRAM_MINIAPP_STORE_HTML_CSP,
} from '../../functions/services/html_security_headers';
import * as sellerBotApi from '../../functions/api/seller/telegram-bot/index';
import * as sellerBotActionsApi from '../../functions/api/seller/telegram-bot/actions';
import * as adminSellerBotsApi from '../../functions/api/admin/seller-telegram-bots/index';
import * as miniAppAuthApi from '../../functions/api/telegram/miniapp-auth';
import * as adminWalletTxApi from '../../functions/api/admin/wallets/transactions';
import * as sellerCodesApi from '../../functions/api/seller/products/[id]/codes';
import * as platformLeadsVisibilityApi from '../../functions/api/platform-leads/visibility';
import * as platformLeadsIndexApi from '../../functions/api/platform-leads/index';

const REPO_ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_suite59_jwt_secret_key_for_unit_test_001';
const TEST_CODE_KEY = 'synthetic_suite59_code_key_32chars_00000001';
const TEST_ADMIN_SYNC_SECRET = 'synthetic_suite59_admin_sync_secret_000001';
const TEST_BOT_TOKEN_1 = ['777000111', 'SYNTHETIC_SUITE59_BOT_TOKEN_ALPHA_00001'].join(':');
const TEST_BOT_TOKEN_2 = ['777000222', 'SYNTHETIC_SUITE59_BOT_TOKEN_BETA_000002'].join(':');

function readRepo(rel: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
}

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

interface TgCall {
  method: string;
  body: any;
}

function createMockTgFetch(logs: TgCall[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const m = url.match(/api\.telegram\.org\/bot([^/]+)\/([A-Za-z0-9_]+)/);
    const tok = m ? m[1] : '';
    const method = m ? m[2] : 'unknown';
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    logs.push({ method, body });
    if (method === 'getMe') {
      const isSecond = tok.startsWith('777000222');
      return new Response(
        JSON.stringify({
          ok: true,
          result: {
            id: isSecond ? 777000222 : 777000111,
            is_bot: true,
            first_name: isSecond ? 'Wave2 Shop Bot V2' : 'Wave2 Shop Bot',
            username: isSecond ? 'wave2_shop_v2_bot' : 'wave2_shop_bot',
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

async function buildSignedTelegramInitData(params: {
  botToken: string;
  user: Record<string, any>;
  authDateSec: number;
  tamperHash?: boolean;
}): Promise<string> {
  const entries: Array<[string, string]> = [
    ['auth_date', String(params.authDateSec)],
    ['query_id', 'AAHdF6IQAAAAAN0XohDhrOrc'],
    ['user', JSON.stringify(params.user)],
  ];
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const webAppKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretBytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', webAppKey, new TextEncoder().encode(params.botToken))
  );
  const dataKey = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', dataKey, new TextEncoder().encode(dataCheckString))
  );
  let hashHex = Array.from(sigBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (params.tamperHash) {
    hashHex = (hashHex[0] === 'a' ? 'b' : 'a') + hashHex.slice(1);
  }
  const sp = new URLSearchParams();
  for (const [k, v] of entries) sp.set(k, v);
  sp.set('hash', hashHex);
  return sp.toString();
}

async function run() {
  console.log('\n=== Suite #59: Post-210a396 Audit Fixes (§1–§7) & Seller Bot Wave 2 ===');
  resetSellerTelegramSchemaCacheForTest();
  sellerBotActionsApi.resetTestNotifyRateLimitForTest();

  const harness = await createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const sqlite = harness.raw;
  const tgLogs: TgCall[] = [];
  const mockFetch = createMockTgFetch(tgLogs);

  const env: any = {
    DB: db,
    JWT_SECRET: TEST_JWT_SECRET,
    MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
    ADMIN_SYNC_SECRET: TEST_ADMIN_SYNC_SECRET,
    fetchImpl: mockFetch,
  };

  await db.batch([
    db.prepare(`INSERT INTO members (id, full_name, username, email, password_hash, role, balance, status, admin_scopes) VALUES
      ('mem_w2_owner', 'Wave2 Owner', 'w2owner', 'w2owner@test.local', 'h1', 'USER', 200000, 'active', ''),
      ('mem_w2_buyer', 'Wave2 Buyer', 'w2buyer', 'w2buyer@test.local', 'h2', 'USER', 300000, 'active', ''),
      ('mem_w2_admin', 'Wave2 Admin', 'w2admin', 'w2admin@test.local', 'h3', 'admin', 0, 'active', 'SELLER_TELEGRAM_BOT_MANAGE,ADMIN_FULL')`),
    db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES
      ('seller_w2', 'mem_w2_owner', 'Wave2 Digital Store', 'wave2-store', 'ACTIVE')`),
    db.prepare(`INSERT INTO seller_products (
      id, seller_id, game_slug, game_name, name, cover_url, price_core, warranty_hours,
      delivery_type, fulfillment_mode, product_type, status, stock_quantity
    ) VALUES
      ('prod_w2_instock', 'seller_w2', 'roblox', 'Roblox', 'Robux 400 Instant', '/logo.webp', 50000, 24, 'AUTO', 'AUTO_VAULT', 'digital', 'APPROVED', 1),
      ('prod_w2_oos', 'seller_w2', 'valorant', 'Valorant', 'VP 1000 OOS', '/logo.webp', 99000, 24, 'AUTO', 'AUTO_VAULT', 'digital', 'APPROVED', 0),
      ('prod_w2_manual', 'seller_w2', 'service', 'Service', 'Manual Boost Service', '/logo.webp', 150000, 24, 'MANUAL', 'MANUAL', 'digital', 'APPROVED', 500)`),
    db.prepare(`INSERT INTO system_settings (key, value) VALUES
      ('seller_telegram_bot_global_enabled', 'true'),
      ('seller_telegram_bot_require_approval', 'true')
      ON CONFLICT(key) DO UPDATE SET value = excluded.value`),
  ]);

  const encInit = await encryptCode('INITIAL-CODE-001', TEST_CODE_KEY);
  await db
    .prepare(
      `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, batch_id)
       VALUES ('scd_w2_init', 'seller_w2', 'prod_w2_instock', ?, 'hash_init_001', 'IN_STOCK', 'bat_init')`
    )
    .bind(encInit)
    .run();

  const ownerToken = await createSignedToken('mem_w2_owner', TEST_JWT_SECRET);
  const buyerToken = await createSignedToken('mem_w2_buyer', TEST_JWT_SECRET);
  const adminToken = await createSignedToken('mem_w2_admin', TEST_JWT_SECRET);

  // -------------------------------------------------------------------------
  // 1. §1 — /en/ SSR + notranslate + LanguageContext localeRenderNonce + FloatingAnnouncement + NewsView popstate guard
  // -------------------------------------------------------------------------
  await step('§1: EN SSR routes, notranslate guard, LanguageContext re-click nonce, and NewsView popstate guard', () => {
    const indexHtml = readRepo('index.html');
    assert.equal(/<html[^>]*translate\s*=\s*["']no["']/i.test(indexHtml), false, 'index.html must NOT place global translate="no" on VI <html> (I1.1)');
    assert.ok(indexHtml.includes('if (isEnBoot)'), 'index.html boot script must scope notranslate guard to EN routes');
    assert.ok(indexHtml.includes("document.documentElement.lang = isEnBoot ? 'en' : 'vi'"), 'index.html boot script must set html lang early');

    const workerSrc = readRepo('functions/_worker.ts');
    assert.ok(workerSrc.includes("pathname === '/en/news'"), '_worker.ts must route /en/news through dynamic SSR shell');
    assert.ok(workerSrc.includes("pathname === '/en/store'"), '_worker.ts must route /en/store through dynamic SSR shell');
    assert.ok(workerSrc.includes("'Content-Language': targetBcp47"), '_worker.ts must emit BCP-47 Content-Language header (vi-VN/en-US/zh-CN/lo-LA/th-TH/ru-RU)');
    assert.ok(workerSrc.includes('if (isEnglishPath)'), '_worker.ts must scope SSR notranslate to EN routes');

    const langSrc = readRepo('src/context/LanguageContext.tsx');
    assert.ok(langSrc.includes('localeRenderNonce'), 'LanguageContext must expose localeRenderNonce');
    assert.ok(langSrc.includes('if (isSameLang)'), 'LanguageContext setLanguage must bump nonce when re-selecting active language');

    const appSrc = readRepo('src/App.tsx');
    assert.ok(appSrc.includes('key={`mall-locale-${localeRenderNonce}`}'), 'App must key UniversalMallView by localeRenderNonce');

    const floatSrc = readRepo('src/components/FloatingAnnouncement.tsx');
    assert.ok(
      floatSrc.includes("replace(/^\\/(en|vi|zh|lo|th|ru)(?=\\/|$)/i, '')"),
      'FloatingAnnouncement home_only must recognize all 6 storefront locale prefixes (/en, /vi, /zh, /lo, /th, /ru)'
    );

    const newsSrc = readRepo('src/components/NewsView.tsx');
    assert.ok(newsSrc.includes('if (!isNewsRoute) return;'), 'NewsView popstate listener must ignore non-news routes');
  });

  // -------------------------------------------------------------------------
  // 2. §2 + §7(c) — Unified news count, localized EN pagination & homepage news thumbnails
  // -------------------------------------------------------------------------
  await step('§2 & §7(c): Unified news SSOT count, localized pagination, homepage thumbnails & refined VI scope copy', () => {
    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(mallSrc.includes('const [publishedNewsArticles, setPublishedNewsArticles]'), 'UniversalMallView must derive news count synchronously from newsService');
    assert.ok(mallSrc.includes('<SafeNewsCover'), 'Homepage news cards must render SafeNewsCover thumbnail');
    assert.equal(mallSrc.includes('fetch(`/api/news?limit=1'), false, 'Homepage must NOT split count between /api/news?limit=1 (10) and newsService (253)');

    const newsSrc = readRepo('src/components/NewsView.tsx');
    assert.ok(newsSrc.includes("t('news.paginationShowing'"), 'NewsView pagination must use i18n key news.paginationShowing');
    assert.ok(newsSrc.includes("t('news.paginationFirst')"), 'NewsView pagination tooltips must use i18n keys');
    assert.equal(newsSrc.includes('trong tổng số'), false, 'NewsView must NOT contain hardcoded Vietnamese pagination text');
    assert.equal(newsSrc.includes('title="Trang đầu"'), false, 'NewsView must NOT contain hardcoded Vietnamese button titles');

    const vi = JSON.parse(readRepo('src/locales/vi.json'));
    const en = JSON.parse(readRepo('src/locales/en.json'));
    assert.equal(vi.mall.newsPreview.showingOfTotal, 'Hiển thị {shown} bài mới nhất trên {total} bài');
    assert.equal(en.mall.breadcrumb.news, 'Game News ({count} Articles)');
    assert.ok(en.news.paginationShowing.includes('Showing {from}'));
    assert.ok(vi.news.paginationShowing.includes('Hiển thị {from}'));
  });

  // -------------------------------------------------------------------------
  // 3. §3 — PublicStoreView Find Similar button
  // -------------------------------------------------------------------------
  await step('§3: PublicStoreView exposes Find Similar button and UniversalMallView wires onFindSimilar', () => {
    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(mallSrc.includes('<PublicStoreView') && mallSrc.includes('onFindSimilar={onFindSimilar}'));
    const pubSrc = readRepo('src/components/seller/PublicStoreView.tsx');
    assert.ok(pubSrc.includes('data-testid="public-store-find-similar-btn"'));
    assert.ok(pubSrc.includes('closeProductModal();\n                            onFindSimilar(adaptedProduct);'));
  });

  // -------------------------------------------------------------------------
  // 4. §4(c) — CSP hardening (no unsafe-eval, no my.sepay.vn, host-scoped /gian-hang/* via Worker only)
  // -------------------------------------------------------------------------
  await step('§4(c): public/_headers removes host-unscoped /gian-hang/* and CSP removes unsafe-eval + unused my.sepay.vn', () => {
    const headersText = readRepo('public/_headers');
    assert.equal(headersText.includes("'unsafe-eval'"), false, 'public/_headers must NOT contain unsafe-eval');
    assert.equal(headersText.includes('my.sepay.vn'), false, 'public/_headers must NOT contain unused my.sepay.vn in connect-src');
    assert.equal(/^\/gian-hang\/\*/m.test(headersText), false, 'public/_headers must NOT carry host-unscoped /gian-hang/* override');

    assert.equal(STANDARD_HTML_CSP.includes("'unsafe-eval'"), false);
    assert.equal(TELEGRAM_MINIAPP_STORE_HTML_CSP.includes("'unsafe-eval'"), false);
    assert.equal(STANDARD_HTML_CSP.includes('my.sepay.vn'), false);

    const hShop = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
    applyHtmlSecurityHeaders(hShop, '/gian-hang/wave2-store', new URL('https://universal-mall-shop.pages.dev/gian-hang/wave2-store'));
    assert.equal(hShop.get('X-Frame-Options'), null);
    assert.ok((hShop.get('Content-Security-Policy') || '').includes('https://web.telegram.org'));

    const hAdmin = new Headers({ 'Content-Type': 'text/html; charset=utf-8' });
    applyHtmlSecurityHeaders(hAdmin, '/gian-hang/wave2-store', new URL('https://admin-universal-mall.pages.dev/gian-hang/wave2-store'));
    assert.equal(hAdmin.get('X-Frame-Options'), 'DENY');
    assert.ok((hAdmin.get('Content-Security-Policy') || '').includes("frame-ancestors 'none'"));
  });

  // -------------------------------------------------------------------------
  // 5. §4(a) & §4(b) — Connect bot, approve, test_owner_notify strict lock + rate limit, token swap clears approval metadata
  // -------------------------------------------------------------------------
  let botRow: any = null;
  await step('§4(a) & §4(b): test_owner_notify enforces saved+started owner chat & rate limit; token swap clears approved_by/approved_at', async () => {
    // Connect Bot 1 with owner chat ID 555111222
    const put1 = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({
          bot_token: TEST_BOT_TOKEN_1,
          owner_notify_chat_id: '555111222',
          default_lang: 'vi',
        }),
      }),
      env,
    } as any);
    assert.equal(put1.status, 200);

    // Admin approves Bot 1
    const appr = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots/seller_w2/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({}),
        }),
        env,
      },
      ['seller_w2', 'approve']
    );
    assert.equal(appr.status, 200);

    botRow = await db.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ?').bind('seller_w2').first<any>();
    assert.equal(botRow.approval_status, 'APPROVED');
    assert.ok(botRow.approved_by && botRow.approved_at, 'Approved bot must record approved_by and approved_at');

    // §4(a): Arbitrary chat_id in body MUST be rejected with OWNER_CHAT_MISMATCH
    const arbRes = await sellerBotActionsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ action: 'test_owner_notify', owner_notify_chat_id: '999888777' }),
      }),
      env,
    } as any);
    assert.equal(arbRes.status, 400);
    assert.equal(((await arbRes.json()) as any).code, 'OWNER_CHAT_MISMATCH');

    // §4(a): Saved private owner chat that has NOT sent /start MUST be rejected with OWNER_CHAT_NOT_STARTED
    const noStartRes = await sellerBotActionsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ action: 'test_owner_notify', owner_notify_chat_id: '555111222' }),
      }),
      env,
    } as any);
    assert.equal(noStartRes.status, 400);
    assert.equal(((await noStartRes.json()) as any).code, 'OWNER_CHAT_NOT_STARTED');

    // Owner sends /start in private chat -> now test_owner_notify succeeds up to 5 times, 6th hits 429
    await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: { id: 'seller_w2', name: 'Wave2 Digital Store', slug: 'wave2-store', owner_member_id: 'mem_w2_owner' },
      botToken: TEST_BOT_TOKEN_1,
      update: { update_id: 1, message: { from: { id: 555111222, username: 'shopowner', first_name: 'Owner' }, chat: { id: 555111222, type: 'private' }, text: '/start' } },
      origin: 'https://universal-mall-shop.pages.dev',
    });

    for (let i = 1; i <= 5; i++) {
      const okRes = await sellerBotActionsApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
          body: JSON.stringify({ action: 'test_owner_notify' }),
        }),
        env,
      } as any);
      assert.equal(okRes.status, 200, `Attempt ${i} should pass`);
    }
    const rlRes = await sellerBotActionsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ action: 'test_owner_notify' }),
      }),
      env,
    } as any);
    assert.equal(rlRes.status, 429);
    assert.equal(((await rlRes.json()) as any).code, 'TEST_NOTIFY_RATE_LIMITED');

    // §4(b): Swapping token via PUT resets approval_status to PENDING_APPROVAL AND clears approved_by/approved_at/webhook_synced_at
    const putSwap = await sellerBotApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/telegram-bot', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ bot_token: TEST_BOT_TOKEN_2, owner_notify_chat_id: '555111222' }),
      }),
      env,
    } as any);
    assert.equal(putSwap.status, 200);
    const afterSwap = await db.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ?').bind('seller_w2').first<any>();
    assert.equal(afterSwap.approval_status, 'PENDING_APPROVAL');
    assert.equal(afterSwap.approved_by, null, 'approved_by must be cleared on token swap');
    assert.equal(afterSwap.approved_at, null, 'approved_at must be cleared on token swap');
    assert.equal(afterSwap.webhook_synced_at, null, 'webhook_synced_at must be cleared on token swap');

    // Re-approve Bot 2 for Wave 2 tests
    const appr2 = await adminSellerBotsApi.handleAdminSellerTelegramBotsRequest(
      {
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/seller-telegram-bots/seller_w2/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({}),
        }),
        env,
      },
      ['seller_w2', 'approve']
    );
    assert.equal(appr2.status, 200);
    botRow = await db.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ?').bind('seller_w2').first<any>();
  });

  // -------------------------------------------------------------------------
  // 6. Wave 2.1 — Mini App initData HMAC Verification (timing-safe before auth_date) & Zero Account Takeover
  // -------------------------------------------------------------------------
  await step('Wave 2.1: /api/telegram/miniapp-auth verifies HMAC before auth_date, issues seller-scoped session (never Member JWT), and blocks direct auto_link wallet hijack (P0-1)', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const expiredTs = nowSec - 90_000;

    // 1. Tampered HMAC + expired auth_date -> MUST report INVALID_SIGNATURE (never auth_date oracle)
    const tamperedExpired = await buildSignedTelegramInitData({
      botToken: TEST_BOT_TOKEN_2,
      user: { id: 8881001, username: 'tg_buyer', first_name: 'Alice' },
      authDateSec: expiredTs,
      tamperHash: true,
    });
    const resTamper = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: tamperedExpired }),
      }),
      env,
    } as any);
    assert.equal(resTamper.status, 401);
    assert.equal(((await resTamper.json()) as any).code, 'INVALID_SIGNATURE');

    // 2. Valid HMAC + expired auth_date -> EXPIRED_INIT_DATA
    const validExpired = await buildSignedTelegramInitData({
      botToken: TEST_BOT_TOKEN_2,
      user: { id: 8881001, username: 'tg_buyer', first_name: 'Alice' },
      authDateSec: expiredTs,
    });
    const resExp = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: validExpired }),
      }),
      env,
    } as any);
    assert.equal(resExp.status, 401);
    assert.equal(((await resExp.json()) as any).code, 'EXPIRED_INIT_DATA');

    // 3. Valid fresh initData -> seller-scoped session ONLY, never issues site JWT, stores 'miniapp_only' chat_id
    const freshInit = await buildSignedTelegramInitData({
      botToken: TEST_BOT_TOKEN_2,
      user: { id: 8881001, username: 'tg_buyer', first_name: 'Alice', language_code: 'en' },
      authDateSec: nowSec - 30,
    });
    const resFresh = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit }),
      }),
      env,
    } as any);
    assert.equal(resFresh.status, 200);
    const freshBody: any = await resFresh.json();
    assert.equal(freshBody.mode, 'telegram_miniapp_scoped');
    assert.ok(String(freshBody.miniapp_session_token || '').startsWith('tgma_v1.'));
    assert.equal(freshBody.token, undefined, 'MUST NEVER issue a site-wide Member JWT from seller-owned bot token');
    assert.equal(freshBody.wallet_linked, false);
    assert.equal(freshBody.auto_linked_now, false);
    const miniCust = await db
      .prepare('SELECT telegram_chat_id, linked_member_id FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ?')
      .bind('seller_w2', '8881001')
      .first<any>();
    assert.equal(miniCust?.telegram_chat_id, 'miniapp_only', 'Mini App visit must not spoof numeric telegram_chat_id for /start');
    assert.equal(miniCust?.linked_member_id, null);

    // 4. P0-1 Security Gate: auto_link: true MUST BE REJECTED (403 DIRECT_AUTOLINK_DISABLED) even with valid Member JWT!
    const resHijack = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit, auto_link: true }),
      }),
      env,
    } as any);
    assert.equal(resHijack.status, 403);
    assert.equal(((await resHijack.json()) as any).code, 'DIRECT_AUTOLINK_DISABLED');
    const afterHijack = await db
      .prepare('SELECT linked_member_id FROM seller_telegram_customers WHERE seller_id = ? AND telegram_user_id = ?')
      .bind('seller_w2', '8881001')
      .first<any>();
    assert.equal(afterHijack?.linked_member_id, null, 'Blocked auto_link MUST NOT mutate linked_member_id');

    // 5. LOW-3: Duplicate query parameter pollution MUST be rejected with DUPLICATE_PARAM
    const dupInit = `${freshInit}&auth_date=${nowSec}`;
    const resDup = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: dupInit }),
      }),
      env,
    } as any);
    assert.equal(resDup.status, 401);
    assert.equal(((await resDup.json()) as any).code, 'DUPLICATE_PARAM');

    // 6. Per-IP atomic rate limit on /api/telegram/miniapp-auth (30 req / 60s -> 31st returns 429 + Retry-After)
    const spamIp = '203.0.113.77';
    for (let i = 1; i <= miniAppAuthApi.MINIAPP_AUTH_MAX_PER_WINDOW; i++) {
      const rOk = await miniAppAuthApi.onRequestPost({
        request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': spamIp },
          body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit }),
        }),
        env,
      } as any);
      assert.equal(rOk.status, 200, `MiniApp auth call ${i} from ${spamIp} should pass`);
    }
    const r429 = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': spamIp },
        body: JSON.stringify({ seller_slug: 'nonexistent-store-slug', init_data: 'bad' }),
      }),
      env,
    } as any);
    assert.equal(r429.status, 429, '31st MiniApp auth request MUST return 429 BEFORE seller/bot lookup (never 404)');
    assert.equal(((await r429.json()) as any).code, 'RATE_LIMITED');
    assert.ok(Number(r429.headers.get('Retry-After')) >= 1, '429 response MUST include Retry-After header');
    assert.equal(r429.headers.get('Access-Control-Expose-Headers'), 'Retry-After');

    // P1-1 regression guard: millisecond-based prune must NOT delete active TG_MINIAPP_AUTH rate-limit rows
    await db
      .prepare('DELETE FROM ip_rate_limits WHERE locked_until > 0 AND locked_until < ?')
      .bind(Date.now())
      .run();
    const rStill429 = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': spamIp },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit }),
      }),
      env,
    } as any);
    assert.equal(rStill429.status, 429, 'Active TG_MINIAPP_AUTH bucket MUST survive millisecond-based expired-row prune');

    // Window expiry resets attempts cleanly back to 1
    await db
      .prepare("UPDATE ip_rate_limits SET locked_until = ? WHERE ip_address = ? AND action_type = 'TG_MINIAPP_AUTH'")
      .bind(Date.now() - 1000, spamIp)
      .run();
    const rAfterExpire = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': spamIp },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit }),
      }),
      env,
    } as any);
    assert.equal(rAfterExpire.status, 200, 'Expired rate-limit window MUST reset cleanly to allow requests');

    // Fail-closed 503 when D1 rate limiter throws
    const brokenDbEnv = {
      ...env,
      DB: {
        prepare() {
          throw new Error('SIMULATED_D1_RATE_LIMIT_FAULT');
        },
      },
    };
    const r503 = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.99' },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit }),
      }),
      env: brokenDbEnv,
    } as any);
    assert.equal(r503.status, 503, 'D1 failure in MiniApp rate limiter MUST fail closed with 503');
    assert.equal(((await r503.json()) as any).code, 'RATE_LIMIT_UNAVAILABLE');

    // Distinct IP remains unaffected
    const rOtherIp = await miniAppAuthApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/telegram/miniapp-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.42' },
        body: JSON.stringify({ seller_slug: 'wave2-store', init_data: freshInit }),
      }),
      env,
    } as any);
    assert.equal(rOtherIp.status, 200, 'Distinct IP must not be blocked by spam IP rate limit');
  });

  // -------------------------------------------------------------------------
  // 7. Wave 2.2 + Wave 2.3 — Restock Watch + Owner /stock & /stock_block + Auto Restock Alert
  // -------------------------------------------------------------------------
  await step('Wave 2.2 & 2.3: Buyer enables restock watch on OOS item; non-owner /stock blocked; owner /stock & /stock_block import encrypted codes & trigger restock alert', async () => {
    const sellerObj = { id: 'seller_w2', name: 'Wave2 Digital Store', slug: 'wave2-store', owner_member_id: 'mem_w2_owner' };
    const lineParse = parseOwnerStockPayload('CODE-A\n\nCODE-B\n', 'STOCK_LINES');
    assert.deepEqual(lineParse.items, ['CODE-A', 'CODE-B']);
    const blockParse = parseOwnerStockPayload('user1:pass1\n2fa:111\n|\nuser2:pass2\n2fa:222', 'STOCK_BLOCK');
    assert.equal(blockParse.items.length, 2);
    assert.ok(blockParse.items[0].includes('2fa:111') && blockParse.items[1].includes('2fa:222'));

    // Buyer views OOS product -> gets w:on:prod_w2_oos button
    tgLogs.length = 0;
    await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 10,
        callback_query: { id: 'cb10', from: { id: 8881001, username: 'tg_buyer' }, message: { chat: { id: 8881001, type: 'private' } }, data: 'i:prod_w2_oos' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    const detailCall = tgLogs.find((c) => c.method === 'sendMessage');
    assert.ok(JSON.stringify(detailCall?.body?.reply_markup || {}).includes('w:on:prod_w2_oos'), 'OOS product detail must expose restock watch button');

    // Buyer activates restock watch
    const wOn = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 11,
        callback_query: { id: 'cb11', from: { id: 8881001, username: 'tg_buyer' }, message: { chat: { id: 8881001, type: 'private' } }, data: 'w:on:prod_w2_oos' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(wOn.action, 'cb_watch_on');

    // Non-owner trying /stock must NOT open owner import session
    const nonOwnerStock = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: { update_id: 12, message: { from: { id: 8881001, username: 'tg_buyer' }, chat: { id: 8881001, type: 'private' }, text: '/stock prod_w2_oos' } },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(nonOwnerStock.action, 'fallback_welcome');

    // P1-3: Owner trying /stock on a MANUAL digital product MUST be rejected & stock_quantity=500 stays untouched!
    const manualStockAttempt = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: { update_id: 1201, message: { from: { id: 555111222 }, chat: { id: 555111222, type: 'private' }, text: '/stock prod_w2_manual' } },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(manualStockAttempt.action, 'owner_stock_prompt');
    const manualProdAfter = await db.prepare('SELECT stock_quantity FROM seller_products WHERE id = ?').bind('prod_w2_manual').first<any>();
    assert.equal(Number(manualProdAfter?.stock_quantity), 500, 'MANUAL product stock_quantity must remain untouched');
    const sessManual = await db.prepare('SELECT * FROM seller_telegram_owner_sessions WHERE seller_id = ?').bind('seller_w2').first<any>();
    assert.equal(sessManual, null, 'MANUAL product must NOT create an owner stock import session');
    const badSess = await db.prepare('SELECT * FROM seller_telegram_owner_sessions WHERE telegram_chat_id = ?').bind('8881001').first();
    assert.equal(badSess, null);

    // Verified owner opens /stock prod_w2_oos and sends 3 lines (1 duplicate)
    const ownerPrompt = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: { update_id: 13, message: { from: { id: 555111222 }, chat: { id: 555111222, type: 'private' }, text: '/stock prod_w2_oos' } },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(ownerPrompt.action, 'owner_stock_prompt');

    tgLogs.length = 0;
    const ownerImport = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 14,
        message: { from: { id: 555111222 }, chat: { id: 555111222, type: 'private' }, text: 'VP-NEW-001\nVP-NEW-002\nVP-NEW-001' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(ownerImport.action, 'owner_stock_imported');

    // Verify 2 encrypted codes in DB + stock_quantity updated + zero plaintext in security_logs + restock alert sent to buyer 8881001!
    const codesRows = await db
      .prepare("SELECT code_encrypted FROM seller_codes WHERE product_id = 'prod_w2_oos' AND status = 'IN_STOCK'")
      .all<{ code_encrypted: string }>();
    assert.equal(codesRows.results.length, 2);
    const decrypted = await Promise.all(codesRows.results.map((r) => decryptCode(r.code_encrypted, TEST_CODE_KEY)));
    assert.deepEqual(decrypted.sort(), ['VP-NEW-001', 'VP-NEW-002']);

    const stockSec = await db
      .prepare("SELECT details FROM security_logs WHERE action = 'SELLER_TG_BOT_OWNER_STOCK_IMPORT' LIMIT 1")
      .first<{ details: string }>();
    assert.ok(stockSec && !stockSec.details.includes('VP-NEW-001'), 'security_logs must NEVER store plaintext codes');

    const buyerRestockPush = tgLogs.find((c) => c.method === 'sendMessage' && String(c.body?.chat_id) === '8881001');
    assert.ok(buyerRestockPush, 'Waiting buyer must receive restock Telegram alert automatically');
    const watchAfter = await db
      .prepare("SELECT status FROM seller_telegram_stock_watches WHERE seller_id = 'seller_w2' AND product_id = 'prod_w2_oos' AND telegram_user_id = '8881001'")
      .first<{ status: string }>();
    assert.equal(watchAfter?.status, 'NOTIFIED');

    // Also verify Portal restock endpoint triggers restock alert for a new watcher
    await db
      .prepare(
        `UPDATE seller_telegram_stock_watches SET status = 'ACTIVE', notified_at = NULL
         WHERE seller_id = 'seller_w2' AND product_id = 'prod_w2_oos' AND telegram_user_id = '8881001'`
      )
      .run();
    tgLogs.length = 0;
    const portalRes = await sellerCodesApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/products/prod_w2_oos/codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
        body: JSON.stringify({ codes: ['VP-PORTAL-003'] }),
      }),
      env,
      params: { id: 'prod_w2_oos' },
    } as any);
    assert.equal(portalRes.status, 201);
    assert.ok(
      tgLogs.some((c) => c.method === 'sendMessage' && String(c.body?.chat_id) === '8881001'),
      'Seller Portal restock must also notify Telegram restock watchers'
    );
  });

  // -------------------------------------------------------------------------
  // 8. Wave 2.3 — Delivered Order Issue / Warranty Report Button (2-step atomic REPORTED + owner alert)
  // -------------------------------------------------------------------------
  await step('Wave 2.3: Delivered bot order shows Report Issue button, commits REPORTED atomically, alerts owner & blocks duplicate report', async () => {
    const sellerObj = { id: 'seller_w2', name: 'Wave2 Digital Store', slug: 'wave2-store', owner_member_id: 'mem_w2_owner' };
    const nowIso = new Date().toISOString();
    await db.batch([
      db.prepare(
        `INSERT INTO seller_orders (
           id, order_code, buyer_member_id, buyer_name, seller_id, product_id, product_name,
           code_id, delivered_code, price_core, status, payment_method, created_at, updated_at
         ) VALUES ('ord_w2_1', 'TGB-W2-0001', 'mem_w2_buyer', 'Alice', 'seller_w2', 'prod_w2_instock', 'Robux 400 Instant',
           'scd_w2_init', 'INITIAL-CODE-001', 50000, 'DELIVERED', 'CORE', ?, ?)`
      ).bind(nowIso, nowIso),
      db.prepare(
        `INSERT INTO seller_telegram_bot_orders (
           order_id, seller_id, bot_public_id, telegram_user_id, telegram_chat_id, delivery_notify_status, owner_notify_status
         ) VALUES ('ord_w2_1', 'seller_w2', ?, '8881001', '8881001', 'PENDING', 'SENT')`
      ).bind(botRow.bot_public_id),
    ]);

    // Delivery notification includes rp:ord_w2_1 inline button
    tgLogs.length = 0;
    await notifySellerTelegramBotOrderSettled(db, env, {
      sellerId: 'seller_w2',
      orders: [{ id: 'ord_w2_1', order_code: 'TGB-W2-0001', product_id: 'prod_w2_instock', product_name: 'Robux 400 Instant', price_core: 50000, delivered_code: 'INITIAL-CODE-001' }],
      paymentChannel: 'CORE',
    });
    const delivMsg = tgLogs.find((c) => c.method === 'sendMessage' && String(c.body?.chat_id) === '8881001');
    assert.ok(JSON.stringify(delivMsg?.body?.reply_markup || {}).includes('rp:ord_w2_1'));

    // Step 1: Buyer clicks rp:ord_w2_1 -> reason picker
    const rp1 = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 20,
        callback_query: { id: 'cb20', from: { id: 8881001, username: 'tg_buyer' }, message: { chat: { id: 8881001, type: 'private' } }, data: 'rp:ord_w2_1' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rp1.action, 'cb_report_prompt');

    // Step 2: Buyer confirms rpr:not_working:ord_w2_1 -> atomic REPORTED + owner chat notified
    tgLogs.length = 0;
    const rp2 = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 21,
        callback_query: { id: 'cb21', from: { id: 8881001, username: 'tg_buyer' }, message: { chat: { id: 8881001, type: 'private' } }, data: 'rpr:not_working:ord_w2_1' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rp2.action, 'cb_report_submitted');

    const ordAfter = await db.prepare('SELECT status, report_reason FROM seller_orders WHERE id = ?').bind('ord_w2_1').first<any>();
    assert.equal(ordAfter?.status, 'REPORTED');
    assert.equal(ordAfter?.report_reason, 'not_working');
    const codeAfter = await db.prepare('SELECT status FROM seller_codes WHERE id = ?').bind('scd_w2_init').first<any>();
    assert.equal(codeAfter?.status, 'REPORTED');
    assert.ok(tgLogs.some((c) => c.method === 'sendMessage' && String(c.body?.chat_id) === '555111222'), 'Owner must receive report alert');

    // Duplicate retry must be rejected cleanly
    const rpDup = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 22,
        callback_query: { id: 'cb22', from: { id: 8881001, username: 'tg_buyer' }, message: { chat: { id: 8881001, type: 'private' } }, data: 'rpr:not_working:ord_w2_1' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rpDup.action, 'cb_report_conflict');

    // P1-2: Direct Step 2 click (rpr:) on an EXPIRED-WARRANTY order MUST be rejected (cb_report_expired_warranty)
    const expiredIso = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
    await db.batch([
      db.prepare(`INSERT INTO seller_orders (
        id, order_code, buyer_member_id, buyer_name, seller_id, product_id, product_name,
        price_core, status, payment_method, created_at, updated_at
      ) VALUES ('ord_w2_expired', 'TGB-W2-EXP', 'mem_w2_buyer', 'tg_buyer', 'seller_w2', 'prod_w2_instock', 'Robux 400 Instant', 50000, 'DELIVERED', 'SEPAY_DIRECT', ?, ?)`).bind(expiredIso, expiredIso),
      db.prepare(`INSERT INTO seller_telegram_bot_orders (
        order_id, seller_id, bot_public_id, telegram_user_id, telegram_chat_id, delivery_notify_status, owner_notify_status
      ) VALUES ('ord_w2_expired', 'seller_w2', ?, '8881001', '8881001', 'SENT', 'SENT')`).bind(botRow.bot_public_id),
    ]);
    const rpExp = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 23,
        callback_query: { id: 'cb23', from: { id: 8881001, username: 'tg_buyer' }, message: { chat: { id: 8881001, type: 'private' } }, data: 'rpr:not_working:ord_w2_expired' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rpExp.action, 'cb_report_expired_warranty', 'Step 2 rpr: MUST re-enforce warranty window');
    const expAfter = await db.prepare('SELECT status FROM seller_orders WHERE id = ?').bind('ord_w2_expired').first<any>();
    assert.equal(expAfter?.status, 'DELIVERED', 'Expired order status must remain DELIVERED');
  });

  // -------------------------------------------------------------------------
  // 9. §4(d) — Per-chat D1 sliding-window rate limit in processSellerTelegramUpdate
  // -------------------------------------------------------------------------
  await step('§4(d): processSellerTelegramUpdate enforces per-chat D1 rate limit (20/min) without outbound amplification', async () => {
    const sellerObj = { id: 'seller_w2', name: 'Wave2 Digital Store', slug: 'wave2-store', owner_member_id: 'mem_w2_owner' };
    for (let i = 1; i <= PER_CHAT_MAX_UPDATES_PER_WINDOW; i++) {
      const res = await processSellerTelegramUpdate({
        db,
        env,
        bot: botRow,
        seller: sellerObj,
        botToken: TEST_BOT_TOKEN_2,
        update: { update_id: 100 + i, message: { from: { id: 9993331 }, chat: { id: 9993331, type: 'private' }, text: '/help' } },
        origin: 'https://universal-mall-shop.pages.dev',
      });
      assert.equal(res.action, 'help');
    }

    // 21st update -> rate_limited + sends 1 warning
    tgLogs.length = 0;
    const rl1 = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: { update_id: 201, message: { from: { id: 9993331 }, chat: { id: 9993331, type: 'private' }, text: '/help' } },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rl1.action, 'rate_limited');
    assert.equal(tgLogs.filter((c) => c.method === 'sendMessage').length, 1);

    // 22nd update -> rate_limited + sends 0 additional messages
    tgLogs.length = 0;
    const rl2 = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: { update_id: 202, message: { from: { id: 9993331 }, chat: { id: 9993331, type: 'private' }, text: '/help' } },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rl2.action, 'rate_limited');
    assert.equal(tgLogs.filter((c) => c.method === 'sendMessage').length, 0);

    // P2-2: 23rd update as callback_query -> rate_limited + ZERO answerCallbackQuery/sendMessage amplification
    tgLogs.length = 0;
    const rl3 = await processSellerTelegramUpdate({
      db,
      env,
      bot: botRow,
      seller: sellerObj,
      botToken: TEST_BOT_TOKEN_2,
      update: {
        update_id: 203,
        callback_query: { id: 'cb_rl_203', from: { id: 9993331 }, message: { chat: { id: 9993331, type: 'private' } }, data: 'm:home' },
      },
      origin: 'https://universal-mall-shop.pages.dev',
    });
    assert.equal(rl3.action, 'rate_limited');
    assert.equal(tgLogs.length, 0, 'Rate-limited callback bursts beyond threshold+1 must make ZERO outbound Telegram API calls');
  });

  // -------------------------------------------------------------------------
  // 10. §6(b) & §7(a)-(b) — SePay reconciliation error returns null+'error' (never silent 0) + popstate bounded wait + Dashboard chip "—"
  // -------------------------------------------------------------------------
  await step('§6(b) & §7(a)-(b): SePay query error returns null+error (never silent 0), Dashboard clears stale chip to "—", popstate awaits bounded risk', async () => {
    // Recreate sepay_transactions WITHOUT amount_in column so SELECT throws a real SQL error!
    sqlite.exec('DROP TABLE IF EXISTS sepay_transactions; CREATE TABLE sepay_transactions (id TEXT PRIMARY KEY);');
    const resErr = await adminWalletTxApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/wallets/transactions?limit=10&page=1', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      env: { DB: db, JWT_SECRET: TEST_JWT_SECRET } as any,
    } as any);
    assert.equal(resErr.status, 200);
    const bodyErr: any = await resErr.json();
    assert.equal(bodyErr.summary.sepayReceivedVnd, null, 'SePay SQL error MUST return null instead of silent 0');
    assert.equal(bodyErr.summary.sepayReconciliationStatus, 'error');
    assert.ok(typeof bodyErr.summary.sepayReconciliationError === 'string' && bodyErr.summary.sepayReconciliationError.length > 0);

    const dashSrc = readRepo('src/admin/modules/DashboardModule.tsx');
    const adminCoreEn = JSON.parse(readRepo('src/locales/packs/admin-core-en.json'));
    assert.ok(
      dashSrc.includes('sepayReconcileError') &&
        String(adminCoreEn?.admShellExt?.dashWalletTopupsReconcileErr || '').includes('SePay: —')
    );
    assert.ok(
      dashSrc.includes(": sepayVnd !== null\n          ? t('admShellExt.dashWalletTopupsWithSepay'"),
      'Dashboard chip must always display SePay amount including 0 VND when healthy'
    );
    assert.ok(dashSrc.includes("const d1WalletSummary = d1WalletState.status === 'ready' ? d1WalletState.summary : null;"));

    const newsSrc = readRepo('src/components/NewsView.tsx');
    assert.ok(newsSrc.includes("t('news.paginationShowingWithHero'"), 'NewsView pagination must clarify total including featured hero article');

    const appSrc = readRepo('src/App.tsx');
    assert.ok(appSrc.includes('popStateSeqRef') && appSrc.includes('waitBounded(fetchShopRiskBatches({ sellerKey: popSellerId }), 600)'));

    const metricsScript = readRepo('scripts/extract-release-metrics.mjs');
    assert.ok(metricsScript.includes('--require-exact'));
  });

  // -------------------------------------------------------------------------
  // 11. Admin Toggle for Buy/Rent Platform Visibility (GET/PUT /api/platform-leads/visibility + public POST guard)
  // -------------------------------------------------------------------------
  await step('Platform Solutions Visibility Toggle: default ON, scoped auth, no-store, fail-closed 500/503, D1 + security_logs & storefront wiring', async () => {
    const sha256Hex = (val: string) => createHash('sha256').update(val).digest('hex');
    const missionsOnlyKey = 'synthetic_suite59_missions_only_key_0001';
    const platformLeadsKey = 'synthetic_suite59_platform_leads_key_0002';

    await db
      .prepare(
        `INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active)
         VALUES (?, ?, ?, ?, ?, 1), (?, ?, ?, ?, ?, 1)`
      )
      .bind(
        'key_suite59_missions',
        'Missions Only Bot Key',
        sha256Hex(missionsOnlyKey),
        'syn_mis_',
        'MISSIONS_FULL',
        'key_suite59_leads',
        'Leads Ops Key',
        sha256Hex(platformLeadsKey),
        'syn_led_',
        'PLATFORM_LEADS_FULL'
      )
      .run();

    // 1. Default uninitialized -> enabled: true + strict no-store headers
    const g1 = await platformLeadsVisibilityApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads/visibility'),
      env,
    } as any);
    assert.equal(g1.status, 200);
    assert.ok((g1.headers.get('Cache-Control') || '').includes('no-store'));
    assert.ok((g1.headers.get('CDN-Cache-Control') || '').includes('no-store'));
    const b1: any = await g1.json();
    assert.equal(b1.success, true);
    assert.equal(b1.enabled, true);
    assert.equal(b1.initialized, false);

    // 2. Unauthenticated PUT -> rejected (401)
    const pUnauth = await platformLeadsVisibilityApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/platform-leads/visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      }),
      env,
    } as any);
    assert.equal(pUnauth.status, 401);
    assert.ok((pUnauth.headers.get('Cache-Control') || '').includes('no-store'));

    // 2b. MISSIONS_FULL-only API key -> REJECTED (403, no default MISSIONS_FULL scope bypass!)
    const pLowScope = await platformLeadsVisibilityApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/platform-leads/visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': missionsOnlyKey },
        body: JSON.stringify({ enabled: false }),
      }),
      env,
    } as any);
    assert.equal(pLowScope.status, 403);

    // 3. Invalid non-boolean payload from Admin -> 400
    const pBad = await platformLeadsVisibilityApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/platform-leads/visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ enabled: 'false' }),
      }),
      env,
    } as any);
    assert.equal(pBad.status, 400);

    // 4. PLATFORM_LEADS_FULL API key PUT { enabled: false } -> persists 'false' in D1 + writes security_logs with real key_name
    const pOff = await platformLeadsVisibilityApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/platform-leads/visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': platformLeadsKey },
        body: JSON.stringify({ enabled: false }),
      }),
      env,
    } as any);
    assert.equal(pOff.status, 200);
    assert.ok((pOff.headers.get('Cache-Control') || '').includes('no-store'));
    assert.ok((pOff.headers.get('CDN-Cache-Control') || '').includes('no-store'));
    assert.equal(((await pOff.json()) as any).enabled, false);

    const gOff = await platformLeadsVisibilityApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads/visibility'),
      env,
    } as any);
    assert.equal(gOff.status, 200);
    assert.equal(((await gOff.json()) as any).enabled, false);

    const auditRow = await db
      .prepare("SELECT actor_name, action, severity FROM security_logs WHERE action = 'PLATFORM_SOLUTIONS_VISIBILITY_UPDATE' ORDER BY rowid DESC LIMIT 1")
      .first<any>();
    assert.equal(auditRow?.severity, 'WARN');
    assert.equal(auditRow?.actor_name, 'Leads Ops Key');

    // 5. Public POST & MISSIONS_FULL-only key POST /api/platform-leads blocked with 403 PLATFORM_SOLUTIONS_DISABLED while OFF
    const pubPostBlocked = await platformLeadsIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: 'Public Guest', phone: '0900000111' }),
      }),
      env,
    } as any);
    assert.equal(pubPostBlocked.status, 403);
    assert.equal(((await pubPostBlocked.json()) as any).code, 'PLATFORM_SOLUTIONS_DISABLED');

    const lowScopePostBlocked = await platformLeadsIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/tenant-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': missionsOnlyKey },
        body: JSON.stringify({ full_name: 'Low Scope Key', phone: '0900000112' }),
      }),
      env,
    } as any);
    assert.equal(lowScopePostBlocked.status, 403);
    assert.equal(((await lowScopePostBlocked.json()) as any).code, 'PLATFORM_SOLUTIONS_DISABLED');

    // 6. Admin POST /api/tenant-leads with frontend alias fields (plan_type/expected_domain/industry) STILL succeeds while OFF
    const adminPostOk = await platformLeadsIndexApi.onRequestPost({
      request: new Request('https://admin-universal-mall.pages.dev/api/tenant-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          full_name: 'Admin Added Lead',
          phone: '0900000222',
          email: 'adminlead@test.local',
          plan_type: 'buyout_full',
          expected_domain: 'shop.example.com',
          industry: 'gaming',
        }),
      }),
      env,
    } as any);
    assert.equal(adminPostOk.status, 201);
    const savedLead = await db
      .prepare('SELECT package_type, domain_requested, industry_focus FROM platform_leads WHERE phone = ? LIMIT 1')
      .bind('0900000222')
      .first<any>();
    assert.equal(savedLead?.package_type, 'buyout_full');
    assert.equal(savedLead?.domain_requested, 'shop.example.com');
    assert.equal(savedLead?.industry_focus, 'gaming');

    // 7. Corrupt DB value fails closed (500 CORRUPT_SETTING on GET, 503 VISIBILITY_UNAVAILABLE on public POST)
    await db
      .prepare("UPDATE system_settings SET value = 'not_a_bool' WHERE key = 'platform_solutions_public_enabled'")
      .run();
    const gCorrupt = await platformLeadsVisibilityApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads/visibility'),
      env,
    } as any);
    assert.equal(gCorrupt.status, 500);
    assert.equal(((await gCorrupt.json()) as any).code, 'CORRUPT_SETTING');

    const postCorrupt = await platformLeadsIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: 'Public Guest Corrupt', phone: '0900000113' }),
      }),
      env,
    } as any);
    assert.equal(postCorrupt.status, 503);
    assert.equal(((await postCorrupt.json()) as any).code, 'VISIBILITY_UNAVAILABLE');

    // 7b. D1 READ_ERROR fails closed (503 READ_ERROR on GET, 503 on public POST)
    const brokenEnv = {
      ...env,
      DB: {
        prepare: () => {
          throw new Error('simulated D1 read timeout');
        },
      },
    };
    const gReadErr = await platformLeadsVisibilityApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads/visibility'),
      env: brokenEnv,
    } as any);
    assert.equal(gReadErr.status, 503);
    assert.equal(((await gReadErr.json()) as any).code, 'READ_ERROR');
    assert.ok((gReadErr.headers.get('Cache-Control') || '').includes('no-store'));

    const postReadErr = await platformLeadsIndexApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/platform-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ full_name: 'Public Guest ReadErr', phone: '0900000114' }),
      }),
      env: brokenEnv,
    } as any);
    assert.equal(postReadErr.status, 503);

    // 8. Admin PUT { enabled: true } restores ON cleanly
    const pOn = await platformLeadsVisibilityApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/platform-leads/visibility', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ enabled: true }),
      }),
      env,
    } as any);
    assert.equal(pOn.status, 200);
    assert.equal(((await pOn.json()) as any).enabled, true);

    // 9. Static routing, Tailwind v3 switch, fail-closed storefront & submitTenantLead guard checks
    const workerSrc = readRepo('functions/_worker.ts');
    const visRouteIdx = workerSrc.indexOf("pathname === '/api/platform-leads/visibility' || pathname === '/api/platform-solutions/visibility'");
    const wildcardIdx = workerSrc.indexOf("pathname.startsWith('/api/platform-leads/') || pathname.startsWith('/api/tenant-leads/')");
    assert.ok(visRouteIdx > 0 && wildcardIdx > visRouteIdx, 'visibility routes must be matched before :id wildcard');
    assert.ok(workerSrc.includes("code: 'METHOD_NOT_ALLOWED'"), 'visibility route must return 405 on unsupported methods');

    const modSrc = readRepo('src/admin/modules/PlatformLeadsModule.tsx');
    assert.ok(modSrc.includes('data-testid="platform-solutions-visibility-toggle"'));
    assert.ok(modSrc.includes('/api/platform-leads/visibility'));
    assert.ok(modSrc.includes("publicEnabled ? 'translate-x-6' : 'translate-x-1'"), 'must use standard Tailwind v3 translate classes');
    assert.ok(!modSrc.includes('translate-x-4.5') && !modSrc.includes('shadow-xs'), 'must not use Tailwind v4-only utilities');

    const footerSrc = readRepo('src/components/mall/MallFooter.tsx');
    assert.ok(footerSrc.includes('{showPlatformSolutions && ('));

    const mallSrc = readRepo('src/components/mall/UniversalMallView.tsx');
    assert.ok(mallSrc.includes("useState<'loading' | 'on' | 'off'>('loading')"), 'storefront must initialize to loading and fail closed');
    assert.ok(mallSrc.includes('data-testid="platform-solutions-loading"'));
    assert.ok(mallSrc.includes('data-testid="platform-solutions-hidden-notice"'));

    const dataSrc = readRepo('src/services/dataService.ts');
    assert.ok(dataSrc.includes('!response.ok || (payload && payload.success === false)'), 'submitTenantLead must fail closed on 403/503');
    const adminDataSrc = readRepo('src/admin/services/adminDataService.ts');
    assert.ok(adminDataSrc.includes('return dataService.submitTenantLead(leadInput, { headers })'), 'admin createTenantLead must pass auth headers');
  });

  harness.raw?.close?.();
  console.log(`\n🎉 Suite #59 PASSED (${passed}/${passed} checks)!\n`);
}

run().catch((err) => {
  console.error('❌ Suite #59 FAILED:', err);
  process.exit(1);
});
