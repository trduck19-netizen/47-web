import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import worker from '../../functions/_worker';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { generateStoreApiKey, verifyStoreApiAccess } from '../../functions/services/store_api_service';
import * as automationStatusApi from '../../functions/api/admin/automation/status';
import * as securityLogsApi from '../../functions/api/admin/security-logs/index';
import * as sellerSepayApi from '../../functions/api/seller/sepay/index';
import * as sellerSepayRotateApi from '../../functions/api/seller/sepay/rotate-key';
import * as sellerApiKeysIndexApi from '../../functions/api/seller/api-keys/index';
import * as sellerApiKeysIdApi from '../../functions/api/seller/api-keys/[id]';
import * as sellerProductsApi from '../../functions/api/seller/products/index';
import { handleSellerWebhooksRequest } from '../../functions/api/seller/webhooks/index';
import { onRequestGet as gameIconsFnGet } from '../../functions/game_icons/[file]';

const TEST_JWT_SECRET = 'synthetic_ch1_jwt_secret_key_32_chars_0001';
const TEST_PEPPER = 'synthetic_ch1_pepper_key_32_chars_0001';
const TEST_MASTER_KEY = 'synthetic_ch1_master_admin_key_0001';
const TEST_CODE_KEY = 'synthetic_ch1_code_key_32_chars_0001';

const noopCtx: any = {
  waitUntil: () => {},
  passThroughOnException: () => {},
};

async function main() {
  console.log('=== Phase 1 Suite: Legacy 410 Gone, Auth-First, Non-Custodial Status & wcg_sk_* Lock ===');
  const { db, raw: sqlite } = createProdSchemaD1Harness();

  try {
    const validWebp = () =>
      new Response(new Uint8Array([82, 73, 70, 70]), {
        status: 200,
        headers: { 'Content-Type': 'image/webp' },
      });
    const spaHtml = () =>
      new Response('<!doctype html><html><body>OK</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });

    const env: any = {
      DB: db,
      JWT_SECRET: TEST_JWT_SECRET,
      PASSWORD_PEPPER: TEST_PEPPER,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      MARKETPLACE_CODE_KEY: TEST_CODE_KEY,
      ASSETS: {
        fetch: async (req: Request) => {
          const p = new URL(req.url).pathname;
          if (p.endsWith('.webp')) return validWebp();
          return spaHtml();
        },
      },
    };

    const superToken = await createSignedToken('__TEST_VERIFY__super1', TEST_JWT_SECRET);
    const memberToken = await createSignedToken('__TEST_VERIFY__seller1', TEST_JWT_SECRET);
    const pwHash = await hashPasswordPBKDF2('PassCh1!123', TEST_PEPPER);

    sqlite
      .prepare(
        `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, datetime('now'))`
      )
      .run('__TEST_VERIFY__super1', 'tv_super1', 'Super 1', 'Super 1', 'tv_super1@test.local', 'SUPER_ADMIN', 0, pwHash, superToken);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, datetime('now'))`
      )
      .run('__TEST_VERIFY__seller1', 'tv_seller1', 'Seller 1', 'Seller 1', 'tv_seller1@test.local', 'MEMBER', 0, pwHash, memberToken);

    sqlite
      .prepare(
        `INSERT INTO sellers (
           id, owner_member_id, name, slug, status, bank_name, bank_account, bank_account_name,
           reputation_score, created_at, updated_at
         ) VALUES ('__TEST_VERIFY__sel1', '__TEST_VERIFY__seller1', 'Test Shop 1', 'test-shop-1', 'ACTIVE', 'TPBANK', '0123456789', 'TEST SHOP 1', 80, datetime('now'), datetime('now'))`
      )
      .run();

    // Seed Store API Key (wcg_sk_*, scope FULL)
    const { rawKey: storeSkFull, keyPrefix: storeSkPrefix } = generateStoreApiKey('__TEST_VERIFY__sel1');
    const storeSkHash = await computeSha256(storeSkFull);
    sqlite
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, is_active, created_at)
         VALUES ('__TEST_VERIFY__sak1', '__TEST_VERIFY__sel1', 'Full Store Key', ?, ?, 'FULL', 1, datetime('now'))`
      )
      .run(storeSkHash, storeSkPrefix);

    // 1. Wave 1.1: Public legacy endpoints & UI paths return 410 LEGACY_GAME_PORTAL_DISABLED when unset
    const legacyPaths: Array<[string, string]> = [
      ['/api/games', 'GET'],
      ['/api/codes/today', 'GET'],
      ['/api/game-icon?slug=genshin-impact', 'GET'],
      ['/game_icons/genshin-impact.webp', 'GET'],
      ['/api/crawler/ingest-upcoming-games', 'GET'],
      ['/api/crawler/marketing', 'GET'],
      ['/games', 'GET'],
      ['/free-codes', 'GET'],
      ['/submit-code', 'GET'],
      ['/ma-hom-nay', 'GET'],
      ['/danh-sach-game-a-z', 'GET'],
      ['/the-loai/nhap-vai-gacha-anime', 'GET'],
    ];
    for (const [p, m] of legacyPaths) {
      const res = await worker.fetch(new Request(`https://universal-mall-shop.pages.dev${p}`, { method: m }), env, noopCtx);
      assert.equal(res.status, 410, `Expected 410 on ${m} ${p}, got ${res.status}`);
      const j: any = await res.json();
      assert.equal(j.code, 'LEGACY_GAME_PORTAL_DISABLED', `Expected code on ${p}`);
    }

    // Exempt commercial icon /game_icons/physical-default.webp returns 200; Retired News & Events routes return 410 Gone
    const physRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/game_icons/physical-default.webp'), env, noopCtx);
    assert.equal(physRes.status, 200);
    for (const retiredPath of ['/news/tin-tuc-moi', '/vi/tin-tuc', '/en/news', '/events', '/su-kien', '/api/news', '/api/events']) {
      const retiredRes = await worker.fetch(new Request(`https://universal-mall-shop.pages.dev${retiredPath}`), env, noopCtx);
      assert.equal(retiredRes.status, 410, `Expected 410 Gone on ${retiredPath}, got ${retiredRes.status}`);
    }

    // Active APPROVED commercial seller_products referencing /game_icons/<slug>.webp are exempted (200),
    // while unreferenced legacy game icons (/game_icons/genshin-impact.webp) still return 410.
    sqlite
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, game_slug, game_name, name, cover_url, price_core, status,
           product_type, industry_id, fulfillment_mode, stock_quantity, created_at, updated_at
         ) VALUES (
           '__TEST_VERIFY__comm_icon_prod', '__TEST_VERIFY__sel1', 'universal-digital', 'Software & AI',
           'Shadow Fight 4 VIP', '/game_icons/shadow-fight-4-arena-vtc-game.webp', 150000, 'APPROVED',
           'digital', 'software_ai', 'AUTO_VAULT', 1, datetime('now'), datetime('now')
         )`
      )
      .run();
    const activeProdIconRes = await worker.fetch(
      new Request('https://universal-mall-shop.pages.dev/game_icons/shadow-fight-4-arena-vtc-game.webp'),
      env,
      noopCtx
    );
    assert.equal(activeProdIconRes.status, 200, 'Active APPROVED seller_products icon must be exempted (200)');

    const directFnActiveRes = await gameIconsFnGet({
      request: new Request('https://universal-mall-shop.pages.dev/game_icons/shadow-fight-4-arena-vtc-game.webp'),
      env,
      params: { file: 'shadow-fight-4-arena-vtc-game.webp' },
      waitUntil: () => {},
    });
    assert.equal(directFnActiveRes.status, 200, 'Direct Pages Function must serve active commercial product icon (200)');

    const directFnLegacyRes = await gameIconsFnGet({
      request: new Request('https://universal-mall-shop.pages.dev/game_icons/genshin-impact.webp'),
      env,
      params: { file: 'genshin-impact.webp' },
      waitUntil: () => {},
    });
    assert.equal(directFnLegacyRes.status, 410, 'Unreferenced legacy game icon must still return 410');

    // Sitemap strips legacy game URLs when disabled
    const smRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/sitemap.xml?fresh=1'), env, noopCtx);
    assert.equal(smRes.status, 200);
    const smXml = await smRes.text();
    assert.equal(smXml.includes('/danh-sach-game-a-z'), false);
    assert.equal(smXml.includes('/ma-hom-nay'), false);
    assert.equal(smXml.includes('/the-loai/'), false);
    assert.equal(smXml.includes('/store'), true);
    assert.equal(smXml.includes('/news/'), false);
    assert.equal(smXml.includes('/su-kien'), false);

    // Sync & sync-lite return games: [], codes: []
    const syncLiteRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/api/sync-lite?fresh=1'), env, noopCtx);
    assert.equal(syncLiteRes.status, 200);
    const syncLiteJson: any = await syncLiteRes.json();
    assert.deepEqual(syncLiteJson.games, []);
    assert.deepEqual(syncLiteJson.codes, []);
    assert.deepEqual(syncLiteJson.upcomingGames, []);

    const syncRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/api/sync?include_games=1'), env, noopCtx);
    assert.equal(syncRes.status, 200);
    const syncJson: any = await syncRes.json();
    assert.deepEqual(syncJson.games, []);
    assert.deepEqual(syncJson.codes, []);

    // 2. ISSUE-424 Auth BEFORE Feature Gate (401 unauthed, 410 authed)
    const authBefore410Targets: Array<{ url: string; method: string; body?: string; adminAuth?: boolean }> = [
      { url: '/api/games/upload-icon', method: 'POST', body: JSON.stringify({ slug: 'test', imageUrl: 'https://cdn.example.com/a.png' }), adminAuth: true },
      { url: '/api/code-reports', method: 'POST', body: JSON.stringify({ game_slug: 'test', code: 'CODE1' }), adminAuth: false },
      { url: '/api/games/test/comments', method: 'POST', body: JSON.stringify({ rating: 5, content: 'Nice' }), adminAuth: false },
      { url: '/api/games/test/comments/c1', method: 'PUT', body: JSON.stringify({ rating: 5, content: 'Edit' }), adminAuth: false },
      { url: '/api/admin/free-codes', method: 'GET', adminAuth: true },
      { url: '/api/admin/crawler/sources', method: 'GET', adminAuth: true },
      { url: '/api/admin/crawler/trigger', method: 'POST', body: '{}', adminAuth: true },
      { url: '/api/crawler/ingest-codes', method: 'POST', body: '{}', adminAuth: true },
    ];
    for (const item of authBefore410Targets) {
      const unauth = await worker.fetch(
        new Request(`https://admin-universal-mall.pages.dev${item.url}`, {
          method: item.method,
          headers: item.body ? { 'Content-Type': 'application/json' } : {},
          body: item.body,
        }),
        env,
        noopCtx
      );
      assert.equal(unauth.status, 401, `Expected 401 before 410 on unauthed ${item.method} ${item.url}, got ${unauth.status}`);

      const authed = await worker.fetch(
        new Request(`https://admin-universal-mall.pages.dev${item.url}`, {
          method: item.method,
          headers: {
            ...(item.body ? { 'Content-Type': 'application/json' } : {}),
            Authorization: `Bearer ${item.adminAuth ? TEST_MASTER_KEY : memberToken}`,
          },
          body: item.body,
        }),
        env,
        noopCtx
      );
      assert.equal(authed.status, 410, `Expected 410 after auth on ${item.method} ${item.url}, got ${authed.status}`);
    }

    // 3. New digital seller product defaults game_slug = 'universal-digital' & '/package-placeholder.svg'
    const prodRes = await sellerProductsApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
        body: JSON.stringify({
          name: '__TEST_VERIFY__ Digital Key',
          price_core: 25000,
          product_type: 'digital',
          industry_id: 'software_ai',
          description: 'Clean digital license package for verification tests.',
        }),
      }),
      env,
      waitUntil: () => {},
    } as any);
    assert.equal(prodRes.status, 201);
    const prodJson: any = await prodRes.json();
    assert.equal(prodJson.product?.game_slug, 'universal-digital');
    assert.equal(prodJson.product?.cover_url, '/package-placeholder.svg');

    // 4. Wave 1.2: Non-Custodial automation status excludes disabled platform wallet from degraded denominator
    await db
      .prepare(
        `INSERT OR REPLACE INTO system_settings (key, value, updated_at)
         VALUES ('wcg_marketplace_config_v1', ?, datetime('now'))`
      )
      .bind(JSON.stringify({ platform_wallet_enabled: false }))
      .run();
    const autoRes = await automationStatusApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/automation/status', {
        headers: { Authorization: `Bearer ${TEST_MASTER_KEY}` },
      }),
      env: {
        ...env,
        TELEGRAM_BOT_TOKEN: '123456:ABCdefGHIjklMNOpqrsTUVwxyz',
        RESEND_API_KEY: 're_synthetic_valid_key_123456',
        GHTK_API_TOKEN: 'synthetic_ghtk_token_123456',
        GOOGLE_CLIENT_ID: '1234567890-abcdef.apps.googleusercontent.com',
      },
    } as any);
    assert.equal(autoRes.status, 200);
    const autoJson: any = await autoRes.json();
    const sepaySvc = autoJson.services.find((s: any) => s.id === 'sepay');
    assert.equal(sepaySvc.status, 'disabled');
    assert.equal(sepaySvc.statusLabel, 'DISABLED (Non-Custodial Direct Mode)');
    assert.equal(autoJson.summary.totalServices, 5);
    assert.equal(autoJson.summary.overallStatus, 'healthy');

    // 5. Wave 1.3: wcg_sk_* (STORE_API_KEY even FULL) blocked 403 INTERACTIVE_SESSION_REQUIRED on sensitive writes & api-keys/rotate-key
    const putSepaySk = await sellerSepayApi.onRequestPut({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Store-Key': storeSkFull },
        body: JSON.stringify({ bank_name: 'ACB', account_number: '987654321', account_holder: 'ATTACKER', is_enabled: true }),
      }),
      env,
      waitUntil: () => {},
    } as any);
    assert.equal(putSepaySk.status, 403);
    const putSepaySkJson: any = await putSepaySk.json();
    assert.equal(putSepaySkJson.code, 'INTERACTIVE_SESSION_REQUIRED');

    const rotateSk = await sellerSepayRotateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/rotate-key', {
        method: 'POST',
        headers: { 'X-Store-Key': storeSkFull },
      }),
      env,
    } as any);
    assert.equal(rotateSk.status, 403);
    assert.equal(((await rotateSk.json()) as any).code, 'INTERACTIVE_SESSION_REQUIRED');

    const postWhSk = await handleSellerWebhooksRequest({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Store-Key': storeSkFull },
        body: JSON.stringify({ name: 'Evil Hook', webhook_url: 'https://example.com/hook' }),
      }),
      env,
    });
    assert.equal(postWhSk.status, 403);
    assert.equal(((await postWhSk.json()) as any).code, 'INTERACTIVE_SESSION_REQUIRED');

    const getApiKeysSk = await sellerApiKeysIndexApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/api-keys', {
        headers: { 'X-Store-Key': storeSkFull },
      }),
      env,
    } as any);
    assert.equal(getApiKeysSk.status, 403);
    assert.equal(((await getApiKeysSk.json()) as any).code, 'INTERACTIVE_SESSION_REQUIRED');

    const delApiKeysSk = await sellerApiKeysIdApi.onRequestDelete({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/api-keys/__TEST_VERIFY__sak1', {
        method: 'DELETE',
        headers: { 'X-Store-Key': storeSkFull },
      }),
      params: { id: '__TEST_VERIFY__sak1' },
      env,
    } as any);
    assert.equal(delApiKeysSk.status, 403);
    assert.equal(((await delApiKeysSk.json()) as any).code, 'INTERACTIVE_SESSION_REQUIRED');

    // Crypto / MoMo / Alipay / MCP-endpoint writes also blocked for wcg_sk_*, while GET masked read-only stays allowed
    for (const p of ['/api/seller/crypto', '/api/seller/momo', '/api/seller/alipay', '/api/seller/mcp-endpoint']) {
      const writeBlocked = await verifyStoreApiAccess(
        new Request(`https://universal-mall-shop.pages.dev${p}`, {
          method: 'PUT',
          headers: { 'X-Store-Key': storeSkFull },
        }),
        env
      );
      assert.equal(writeBlocked.authorized, false);
      assert.equal(writeBlocked.status, 403);
      assert.equal(writeBlocked.errorCode, 'INTERACTIVE_SESSION_REQUIRED');
    }
    const getSepaySk = await sellerSepayApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay', {
        headers: { 'X-Store-Key': storeSkFull },
      }),
      env,
    } as any);
    assert.equal(getSepaySk.status, 200);

    // Interactive session gateway update logs to security_logs with valid severity, readable by GET /api/admin/security-logs
    const rotateSession = await sellerSepayRotateApi.onRequestPost({
      request: new Request('https://universal-mall-shop.pages.dev/api/seller/sepay/rotate-key', {
        method: 'POST',
        headers: { Authorization: `Bearer ${memberToken}` },
      }),
      env,
    } as any);
    assert.equal(rotateSession.status, 200);

    const secLogsRes = await securityLogsApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/security-logs?severity=WARN&page=1&limit=10', {
        headers: { Authorization: `Bearer ${TEST_MASTER_KEY}` },
      }),
      env,
    } as any);
    assert.equal(secLogsRes.status, 200);
    const secLogsJson: any = await secLogsRes.json();
    assert.equal(secLogsJson.success, true);
    assert.ok(Array.isArray(secLogsJson.data) && secLogsJson.data.some((r: any) => r.action === 'SELLER_SEPAY_KEY_ROTATED'));
    assert.equal(secLogsJson.pagination.page, 1);

    console.log('ALL PHASE 1 LEGACY 410 + AUTH-FIRST + NON-CUSTODIAL + SECURITY TESTS PASSED');
  } finally {
    sqlite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
