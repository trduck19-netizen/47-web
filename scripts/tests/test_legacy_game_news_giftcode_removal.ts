/**
 * Suite #123 — Complete Legacy Game News & Free Giftcode Removal Guardrails
 *
 * Verifies:
 * 1. All retired legacy game news, game events, upcoming games, crawler & free giftcode UI/API routes
 *    return 410 LEGACY_GAME_PORTAL_DISABLED (including localized /vi, /en, /zh, /th, /lo, /ru prefixes).
 * 2. Auth-First 401 -> 410 contract (ISSUE-424) holds on retired write/admin/crawler endpoints.
 * 3. Commercial endpoints (/api/events/schedule, /sitemap.xml, /api/sync-lite, exempt commercial icons)
 *    remain operational and clean of legacy news/game bloat.
 * 4. Anti-resurrection filesystem checks: deleted legacy static/UI/backend/skill files stay gone,
 *    public/game_icons <= 1 MB (only exempt commercial icons), giveaways.json = [] (Option A),
 *    Lucky Wheel & commercial Giveaway framework preserved.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import worker from '../../functions/_worker';
import { createSignedToken, hashPasswordPBKDF2 } from '../../functions/services/auth_service';

const ROOT = process.cwd();
const TEST_JWT_SECRET = 'synthetic_suite123_jwt_secret_key_32_chars_01';
const TEST_PEPPER = 'synthetic_suite123_pepper_key_32_chars_01';
const TEST_MASTER_KEY = 'synthetic_suite123_master_admin_key_01';

const noopCtx: any = {
  waitUntil: () => {},
  passThroughOnException: () => {},
};

function countLeafKeys(obj: any): number {
  if (!obj || typeof obj !== 'object') return 0;
  let count = 0;
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      count += countLeafKeys(val);
    } else {
      count += 1;
    }
  }
  return count;
}

async function main() {
  console.log('=== Suite #123: Legacy Game News & Giftcode Complete Removal Guardrails ===');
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
      ASSETS: {
        fetch: async (req: Request) => {
          const p = new URL(req.url).pathname;
          if (p.endsWith('.webp')) return validWebp();
          return spaHtml();
        },
      },
    };

    const superToken = await createSignedToken('__TEST_VERIFY__s123_super', TEST_JWT_SECRET);
    const memberToken = await createSignedToken('__TEST_VERIFY__s123_mem', TEST_JWT_SECRET);
    const pwHash = await hashPasswordPBKDF2('Suite123!Pass', TEST_PEPPER);

    sqlite
      .prepare(
        `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?, datetime('now'))`
      )
      .run('__TEST_VERIFY__s123_super', 'tv_s123_super', 'Super 123', 'Super 123', 'tv_s123_super@test.local', 'SUPER_ADMIN', pwHash, superToken);
    sqlite
      .prepare(
        `INSERT INTO members (id, username, full_name, display_name, email, role, status, balance, password_hash, session_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?, datetime('now'))`
      )
      .run('__TEST_VERIFY__s123_mem', 'tv_s123_mem', 'Member 123', 'Member 123', 'tv_s123_mem@test.local', 'MEMBER', pwHash, memberToken);

    // 1. Retired UI paths (root + all 6 language prefixes) -> 410 Gone + X-Robots-Tag: noindex, nofollow
    const retiredUiPaths = [
      '/news',
      '/news/giftcode-moi-nhat',
      '/tin-tuc',
      '/tin-tuc/su-kien-game',
      '/vi/news',
      '/vi/tin-tuc',
      '/en/news',
      '/zh/news',
      '/th/tin-tuc',
      '/lo/events',
      '/ru/su-kien',
      '/events',
      '/su-kien',
      '/upcoming',
      '/sap-ra-mat',
      '/games',
      '/free-codes',
      '/submit-code',
      '/ma-hom-nay',
      '/danh-sach-game-a-z',
      '/the-loai/nhap-vai',
    ];
    for (const p of retiredUiPaths) {
      const res = await worker.fetch(new Request(`https://universal-mall-shop.pages.dev${p}`), env, noopCtx);
      assert.equal(res.status, 410, `Expected 410 on retired UI path ${p}, got ${res.status}`);
      const robots = String(res.headers.get('X-Robots-Tag') || '').toLowerCase();
      assert.ok(robots.includes('noindex'), `Expected X-Robots-Tag noindex on ${p}, got "${robots}"`);
    }

    // 2. Retired public GET API endpoints -> 410 LEGACY_GAME_PORTAL_DISABLED
    const retiredPublicApis = [
      '/api/news',
      '/api/news/sample-article',
      '/api/events',
      '/api/events/ev-1',
      '/api/games',
      '/api/game-icon?slug=genshin-impact',
      '/api/codes/today',
      '/api/games/genshin-impact/comments',
    ];
    for (const p of retiredPublicApis) {
      const res = await worker.fetch(new Request(`https://universal-mall-shop.pages.dev${p}`), env, noopCtx);
      assert.equal(res.status, 410, `Expected 410 on GET ${p}, got ${res.status}`);
      const body: any = await res.json();
      assert.equal(body.code, 'LEGACY_GAME_PORTAL_DISABLED', `Expected code on ${p}`);
    }

    // 3. Auth-First 401 -> 410 contract on retired admin/crawler/member write endpoints
    const adminRetiredWrites: Array<[string, string]> = [
      ['POST', '/api/news'],
      ['PUT', '/api/news/art-1'],
      ['DELETE', '/api/news/art-1'],
      ['POST', '/api/events'],
      ['DELETE', '/api/events/ev-1'],
      ['POST', '/api/crawl-article'],
      ['POST', '/api/games/upload-icon'],
      ['POST', '/api/crawler/ingest-codes'],
      ['POST', '/api/crawler/ingest-upcoming-games'],
      ['POST', '/api/crawler/marketing'],
    ];
    for (const [method, p] of adminRetiredWrites) {
      const unauth = await worker.fetch(
        new Request(`https://universal-mall-shop.pages.dev${p}`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
        env,
        noopCtx
      );
      assert.equal(unauth.status, 401, `Expected 401 unauth on ${method} ${p}, got ${unauth.status}`);

      const authed = await worker.fetch(
        new Request(`https://universal-mall-shop.pages.dev${p}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${superToken}`,
          },
          body: '{}',
        }),
        env,
        noopCtx
      );
      assert.equal(authed.status, 410, `Expected 410 authed admin on ${method} ${p}, got ${authed.status}`);
    }

    const memberRetiredWrites: Array<[string, string]> = [
      ['POST', '/api/code-reports'],
      ['POST', '/api/games/genshin-impact/comments'],
      ['PUT', '/api/games/genshin-impact/comments/c1'],
      ['DELETE', '/api/games/genshin-impact/comments/c1'],
    ];
    for (const [method, p] of memberRetiredWrites) {
      const unauth = await worker.fetch(
        new Request(`https://universal-mall-shop.pages.dev${p}`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
        env,
        noopCtx
      );
      assert.equal(unauth.status, 401, `Expected 401 unauth on ${method} ${p}, got ${unauth.status}`);

      const authed = await worker.fetch(
        new Request(`https://universal-mall-shop.pages.dev${p}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${memberToken}`,
          },
          body: '{}',
        }),
        env,
        noopCtx
      );
      assert.equal(authed.status, 410, `Expected 410 authed member on ${method} ${p}, got ${authed.status}`);
    }

    // 4. Holiday Theme Scheduler (/api/events/schedule) stays alive (NOT 410; admin-guarded)
    const schedUnauth = await worker.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/events/schedule'),
      env,
      noopCtx
    );
    assert.notEqual(schedUnauth.status, 410, '/api/events/schedule (Holiday Theme Scheduler) must remain active');
    const schedAuthed = await worker.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/events/schedule', {
        headers: { Authorization: `Bearer ${superToken}` },
      }),
      env,
      noopCtx
    );
    assert.notEqual(schedAuthed.status, 410, 'Authenticated /api/events/schedule must not return 410');
    assert.equal(schedAuthed.status, 200, `Expected 200 on authed /api/events/schedule, got ${schedAuthed.status}`);

    // 5. Exempt commercial game_icons return 200; dead game icons return 410
    for (const keptIcon of [
      '/game_icons/physical-default.webp',
      '/game_icons/hiep-khach-hanh.webp',
      '/game_icons/shadow-fight-4-arena-vtc-game.webp',
    ]) {
      const r = await worker.fetch(new Request(`https://universal-mall-shop.pages.dev${keptIcon}`), env, noopCtx);
      assert.equal(r.status, 200, `Exempt commercial icon ${keptIcon} must return 200, got ${r.status}`);
    }
    const deadIconRes = await worker.fetch(
      new Request('https://universal-mall-shop.pages.dev/game_icons/genshin-impact.webp'),
      env,
      noopCtx
    );
    assert.equal(deadIconRes.status, 410, 'Retired game icon must return 410');

    // 6. Sitemap has zero legacy game/news URLs and keeps commerce URLs
    const smRes = await worker.fetch(new Request('https://universal-mall-shop.pages.dev/sitemap.xml'), env, noopCtx);
    assert.equal(smRes.status, 200);
    const smXml = await smRes.text();
    assert.ok(smXml.includes('/store'), 'Sitemap must retain /store');
    for (const forbidden of ['/news', '/tin-tuc', '/su-kien', '/ma-hom-nay', '/danh-sach-game-a-z', '/game/', '/the-loai/']) {
      assert.ok(!smXml.includes(forbidden), `Sitemap must NOT contain legacy path "${forbidden}"`);
    }

    // 7. /api/sync-lite returns empty legacy arrays
    const syncLiteRes = await worker.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/sync-lite?fresh=1'),
      env,
      noopCtx
    );
    assert.equal(syncLiteRes.status, 200);
    const syncLiteJson: any = await syncLiteRes.json();
    assert.deepEqual(syncLiteJson.games, [], 'sync-lite games must be []');
    assert.deepEqual(syncLiteJson.upcomingGames, [], 'sync-lite upcomingGames must be []');
    assert.deepEqual(syncLiteJson.gameEvents, [], 'sync-lite gameEvents must be []');
    assert.deepEqual(syncLiteJson.newsArticles, [], 'sync-lite newsArticles must be []');

    // 8. Anti-resurrection filesystem & budget checks
    const mustNotExist = [
      'public/data',
      'public/news_covers',
      'src/data/seedNews.ts',
      'src/data/games188.json',
      'src/data/crawled_codes_188.json',
      'src/data/defaultUpcomingGames.ts',
      'src/data/seedGameEvents.ts',
      'src/data/crawler_sources.json',
      'src/components/NewsView.tsx',
      'src/components/NewsDetailModal.tsx',
      'src/components/GameEventsList.tsx',
      'src/components/TodayCodesView.tsx',
      'src/components/AllUpcomingGamesModal.tsx',
      'src/components/CodePlaygroundModal.tsx',
      'src/admin/modules/NewsModule.tsx',
      'src/admin/modules/GamesModule.tsx',
      'src/admin/modules/FreeCodesModule.tsx',
      'src/admin/modules/GiftcodesModerationModule.tsx',
      'src/admin/modules/CrawlerModule.tsx',
      'src/admin/modules/AdminGameEventsSubModule.tsx',
      'src/admin/modules/UpcomingGamesSection.tsx',
      'functions/api/news/index.ts',
      'functions/api/events/index.ts',
      'functions/api/games.ts',
      'functions/api/crawler/ingest-codes.ts',
      'functions/services/sync_crawler_actions_service.ts',
      'functions/data/compact_games_fallback.json',
      'functions/data/compact_fallback_codes.json',
      'functions/data/compact_seed_news.ts',
      '.agents/skills/game-code-crawler-sync',
    ];
    for (const rel of mustNotExist) {
      assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `Retired legacy artifact must stay deleted: ${rel}`);
    }

    // 9. Preserved commercial modules & Option A giveaways.json
    const mustExist = [
      'src/components/GiveawaysView.tsx',
      'src/components/LuckyWheelSection.tsx',
      'src/admin/modules/PrivateCodesModule.tsx',
      'src/admin/modules/CodeInventoryModule.tsx',
      'src/admin/modules/EventSchedulerModule.tsx',
      'src/admin/components/ui/SearchableGameSelect.tsx',
      'src/data/seedData.ts',
      'functions/api/event-scheduler/index.ts',
    ];
    for (const rel of mustExist) {
      assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Commercial module must remain intact: ${rel}`);
    }

    const giveawaysSeed = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/giveaways.json'), 'utf8'));
    assert.deepEqual(giveawaysSeed, [], 'Option A: src/data/giveaways.json must be empty []');

    const iconsDir = path.join(ROOT, 'public/game_icons');
    const iconFiles = fs.readdirSync(iconsDir);
    assert.ok(iconFiles.length <= 10, `public/game_icons should contain only exempt commercial icons (got ${iconFiles.length})`);
    assert.ok(iconFiles.includes('physical-default.webp'));
    assert.ok(iconFiles.includes('hiep-khach-hanh.webp'));
    assert.ok(iconFiles.includes('shadow-fight-4-arena-vtc-game.webp'));
    const totalIconBytes = iconFiles.reduce((acc, f) => acc + fs.statSync(path.join(iconsDir, f)).size, 0);
    assert.ok(totalIconBytes < 1024 * 1024, `public/game_icons must be < 1 MB (got ${totalIconBytes} B)`);

    const ccsRaw = fs.readFileSync(path.join(ROOT, 'functions/data/compact_canonical_state.json'), 'utf8');
    assert.ok(Buffer.byteLength(ccsRaw, 'utf8') < 25 * 1024, 'compact_canonical_state.json must be slimmed (< 25 KB)');
    const ccsObj = JSON.parse(ccsRaw);
    assert.equal('crawlerPendingGames' in ccsObj, false);
    assert.equal('upcomingGames' in ccsObj, false);
    assert.equal('newsArticles' in ccsObj, false);

    // 10. Locale leaf floor (ISSUE-443: >= 5,618 keys) preserved
    const viLeaf = countLeafKeys(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/locales/vi.json'), 'utf8')));
    const enLeaf = countLeafKeys(JSON.parse(fs.readFileSync(path.join(ROOT, 'src/locales/en.json'), 'utf8')));
    assert.ok(viLeaf >= 5618, `vi.json leaf count (${viLeaf}) must stay >= 5618`);
    assert.ok(enLeaf >= 5618, `en.json leaf count (${enLeaf}) must stay >= 5618`);

    console.log(
      JSON.stringify({
        suite: 'test_legacy_game_news_giftcode_removal',
        status: 'PASS',
        retiredUiChecked: retiredUiPaths.length,
        retiredPublicApiChecked: retiredPublicApis.length,
        authFirstWritesChecked: adminRetiredWrites.length + memberRetiredWrites.length,
        keptCommercialIcons: iconFiles.length,
        keptCommercialIconsBytes: totalIconBytes,
        compactCanonicalBytes: Buffer.byteLength(ccsRaw, 'utf8'),
        viLeaf,
        enLeaf,
      })
    );
  } finally {
    try {
      sqlite.prepare(`DELETE FROM members WHERE id LIKE '__TEST_VERIFY__%'`).run();
    } catch {}
    sqlite.close();
  }
}

main().catch((err) => {
  console.error('❌ Suite #123 FAILED:', err);
  process.exit(1);
});
