/**
 * Suite #69 — Group 3: Lightweight /api/sync (< 300 KB + SWR Edge Cache),
 * Zero-D1-Read Edge Rate Limiter (IP + API Key 429), and /api/health D1+KV Check & Cron Alerting.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  D1_GUARD_STATE_KEY,
  evaluateHealthMonitorTick,
  invalidateKillSwitchIsolateCache,
} from '../../functions/services/d1_billing_guard_service';
import {
  EDGE_RATE_LIMIT_STORE_CAPACITY,
  enforceEdgeRateLimit,
  extractEdgeClientIp,
  getEdgeRateLimitStoreSizesForTests,
  matchEdgeRateLimitPolicy,
  resetEdgeRateLimitStoreForTests,
} from '../../functions/services/edge_rate_limit_service';
import workerEntry from '../../functions/_worker';
import * as syncApi from '../../functions/api/sync';

const TEST_MASTER_KEY = 'synthetic_suite69_master_admin_api_key_0001';
const TEST_JWT_SECRET = 'synthetic_suite69_jwt_secret_key_for_unit_test_01';

let passed = 0;
async function step(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`  ✅ [${passed}] ${name}`);
}

class MemoryKVNamespace {
  public store = new Map<string, string>();
  async get(key: string, type?: any): Promise<any> {
    if (!this.store.has(key)) return null;
    const raw = this.store.get(key)!;
    if (type === 'json') return JSON.parse(raw);
    return raw;
  }
  async put(key: string, value: string): Promise<void> {
    this.store.set(key, typeof value === 'string' ? value : String(value));
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
  async list(): Promise<any> {
    return {
      keys: [...this.store.keys()].map((name) => ({ name })),
      list_complete: true,
      cacheStatus: null,
    };
  }
}

function makeCtx(): ExecutionContext {
  const pending: Promise<any>[] = [];
  return {
    waitUntil(p: Promise<any>) {
      pending.push(p);
    },
    passThroughOnException() {},
    props: {},
  } as any;
}

async function main() {
  console.log('=== Suite #69: Sync Optimization, Edge Rate Limiter & Health Check (Group 3) ===');

  await step('Public /api/sync omits 593 games (< 300 KB) with SWR caching, while ?include_games=1 & Admin preserve games', async () => {
    resetEdgeRateLimitStoreForTests();
    invalidateKillSwitchIsolateCache();
    (globalThis as any).__wcg_public_sync_cache = null;
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();

    const sampleGames = Array.from({ length: 10 }, (_, i) => ({
      id: `g_${i}`,
      name: `Sample Game ${i}`,
      slug: `sample-game-${i}`,
      codesCount: 5,
    }));
    await harness.db
      .prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('wcg_admin_games_v5', ?, datetime('now'))")
      .bind(JSON.stringify(sampleGames))
      .run();

    const env = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      ENABLE_LEGACY_GAME_PORTAL: 'true',
    };

    // 0. When ENABLE_LEGACY_GAME_PORTAL is unset, ?include_games=1 returns games: [], codes: []
    const disabledFullRes = await syncApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?include_games=1'),
      env: {
        DB: harness.db,
        D1_GUARD_KV: kv as any,
        ADMIN_API_KEY: TEST_MASTER_KEY,
        JWT_SECRET: TEST_JWT_SECRET,
      } as any,
      waitUntil: () => {},
    } as any);
    assert.equal(disabledFullRes.status, 200);
    const disabledFullJson: any = await disabledFullRes.json();
    assert.deepEqual(disabledFullJson.games, []);
    assert.deepEqual(disabledFullJson.codes, []);

    // 1. Default public /api/sync -> games omitted, < 300 KB, SWR Cache-Control
    const pubRes = await syncApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync'),
      env: env as any,
      waitUntil: () => {},
    } as any);
    assert.equal(pubRes.status, 200);
    const pubCacheCtrl = pubRes.headers.get('Cache-Control') || '';
    assert.ok(pubCacheCtrl.includes('max-age=60') && pubCacheCtrl.includes('stale-while-revalidate=300'), `Unexpected Cache-Control: ${pubCacheCtrl}`);
    // P2-7 (H4-4): shared CDN must not store; Worker caches by catalog epoch in caches.default instead
    assert.equal(pubRes.headers.get('CDN-Cache-Control'), 'no-store');
    assert.ok((pubRes.headers.get('Vary') || '').includes('X-Api-Key'));
    const pubText = await pubRes.text();
    const pubBytes = Buffer.byteLength(pubText, 'utf8');
    assert.ok(pubBytes < 300 * 1024, `Expected public /api/sync < 300 KiB, got ${pubBytes} B`);
    const pubJson = JSON.parse(pubText);
    assert.equal(pubJson.success, true);
    assert.deepEqual(pubJson.games, []);
    assert.equal(pubJson.games_omitted, true);
    assert.equal(pubJson.games_endpoint, '/api/games');

    // 2. ?include_games=1 keeps full games list cleanly without colliding isolate cache
    const fullRes = await syncApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync?include_games=1'),
      env: env as any,
      waitUntil: () => {},
    } as any);
    assert.equal(fullRes.status, 200);
    const fullJson: any = await fullRes.json();
    assert.equal(fullJson.games_omitted, false);
    assert.ok(Array.isArray(fullJson.games) && fullJson.games.length >= 10);

    // 3. Authenticated Admin /api/sync keeps full games list with no-store
    const adminRes = await syncApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/sync', {
        headers: { Authorization: `Bearer ${TEST_MASTER_KEY}` },
      }),
      env: env as any,
      waitUntil: () => {},
    } as any);
    assert.equal(adminRes.status, 200);
    assert.ok((adminRes.headers.get('Cache-Control') || '').includes('no-store'));
    const adminJson: any = await adminRes.json();
    assert.equal(adminJson.games_omitted, false);
    assert.ok(Array.isArray(adminJson.games) && adminJson.games.length >= 10);

    harness.raw.close();
  });

  await step('Edge Rate Limiter enforces IP, API key, and noip:pool limits with 429 + Retry-After while exempting /api/health & /api/admin/*', async () => {
    resetEdgeRateLimitStoreForTests();
    const now = 1_800_000_000_000;

    // 1. IP limit on public GET /api/sync (30 allowed, 31st -> 429)
    for (let i = 0; i < 30; i += 1) {
      const r = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/sync', {
          headers: { 'CF-Connecting-IP': '203.0.113.10' },
        }),
        '/api/sync',
        'GET',
        now + i * 10
      );
      assert.equal(r, null, `Request ${i + 1} should pass`);
    }
    const blockedIp = await enforceEdgeRateLimit(
      new Request('https://universal-mall-shop.pages.dev/api/sync', {
        headers: { 'CF-Connecting-IP': '203.0.113.10' },
      }),
      '/api/sync',
      'GET',
      now + 500
    );
    assert.ok(blockedIp && blockedIp.status === 429);
    assert.ok(Number(blockedIp.headers.get('Retry-After')) >= 1);
    assert.equal(blockedIp.headers.get('X-RateLimit-Remaining'), '0');
    const b429: any = await blockedIp.json();
    assert.equal(b429.code, 'EDGE_RATE_LIMIT_EXCEEDED');

    // Different normal user IP is completely unaffected
    const otherUserOk = await enforceEdgeRateLimit(
      new Request('https://universal-mall-shop.pages.dev/api/sync', {
        headers: { 'CF-Connecting-IP': '203.0.113.99' },
      }),
      '/api/sync',
      'GET',
      now + 600
    );
    assert.equal(otherUserOk, null, 'Different client IP must not be blocked');

    // /api/health has its OWN bucket (P1-3) and /api/admin/* is never limited, even from a rate-limited IP
    const healthExempt = await enforceEdgeRateLimit(
      new Request('https://universal-mall-shop.pages.dev/api/health', {
        headers: { 'CF-Connecting-IP': '203.0.113.10' },
      }),
      '/api/health',
      'GET',
      now + 700
    );
    assert.equal(healthExempt, null);
    const adminExempt = await enforceEdgeRateLimit(
      new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        headers: { 'CF-Connecting-IP': '203.0.113.10' },
      }),
      '/api/admin/d1-guard',
      'GET',
      now + 800
    );
    assert.equal(adminExempt, null);

    // 2. API key bucket blocks across rotating client IPs
    resetEdgeRateLimitStoreForTests();
    for (let i = 0; i < 60; i += 1) {
      const r = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/sync', {
          headers: {
            'CF-Connecting-IP': `198.51.100.${(i % 200) + 1}`,
            'X-Api-Key': 'wcg_synthetic_key_rotation_test_0001',
          },
        }),
        '/api/sync',
        'GET',
        now + i * 5
      );
      assert.equal(r, null);
    }
    const blockedKey = await enforceEdgeRateLimit(
      new Request('https://universal-mall-shop.pages.dev/api/sync', {
        headers: {
          'CF-Connecting-IP': '198.51.100.250',
          'X-Api-Key': 'wcg_synthetic_key_rotation_test_0001',
        },
      }),
      '/api/sync',
      'GET',
      now + 1000
    );
    assert.ok(blockedKey && blockedKey.status === 429);
    assert.equal(blockedKey.headers.get('X-RateLimit-Scope'), 'api_key');

    // 3. Missing CF-Connecting-IP uses safe shared 'noip:pool' bucket (not bypassable)
    resetEdgeRateLimitStoreForTests();
    for (let i = 0; i < 15; i += 1) {
      const r = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', { method: 'POST' }),
        '/api/auth/login',
        'POST',
        now + i * 5
      );
      assert.equal(r, null);
    }
    const blockedLoginNoIp = await enforceEdgeRateLimit(
      new Request('https://universal-mall-shop.pages.dev/api/auth/login', { method: 'POST' }),
      '/api/auth/login',
      'POST',
      now + 500
    );
    assert.ok(blockedLoginNoIp && blockedLoginNoIp.status === 429);
  });

  await step('/api/health verifies D1 + KV guard (200 healthy, 503 degraded) without leaking secrets', async () => {
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify({ active: false, checked_at: '2026-12-11T00:00:00Z' }));

    const envHealthy = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      CF_ANALYTICS_API_TOKEN: 'cf_secret_should_never_leak',
    };
    const hOk = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/health'),
      envHealthy as any,
      makeCtx()
    );
    assert.equal(hOk.status, 200);
    const hText = await hOk.text();
    assert.equal(hText.includes('cf_secret_should_never_leak'), false);
    assert.equal(hText.includes(TEST_MASTER_KEY), false);
    const hJson = JSON.parse(hText);
    assert.equal(hJson.ok, true);
    assert.equal(hJson.d1_ok, true);
    assert.equal(hJson.kv_ok, true);
    assert.equal(hJson.checks?.d1?.ok, true);
    assert.equal(hJson.checks?.kv_guard?.ok, true);
    assert.equal(hJson.checks?.kv_guard?.bound, true);
    assert.equal(hJson.checks?.kv_guard?.kill_switch_active, false);

    // D1 error -> 503 degraded
    const brokenDb = {
      prepare() {
        return {
          first() {
            return Promise.reject(new Error('D1_INTERNAL_SECRET_DIAGNOSTIC'));
          },
        };
      },
    };
    const hFail = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/health'),
      { ...envHealthy, DB: brokenDb as any } as any,
      makeCtx()
    );
    assert.equal(hFail.status, 503);
    const failText = await hFail.text();
    assert.equal(failText.includes('D1_INTERNAL_SECRET_DIAGNOSTIC'), false, 'Error message must NOT leak into /api/health');
    const failJson = JSON.parse(failText);
    assert.equal(failJson.ok, false);
    assert.equal(failJson.status, 'degraded');
    assert.equal(failJson.checks?.d1?.ok, false);

    harness.raw.close();
  });

  await step('Cron health monitor alerts on >= 2 consecutive failures and notifies on recovery', async () => {
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    const sentTg: string[] = [];
    let healthStatus = 503;

    const mockFetch: typeof fetch = (async (input: any, init?: any) => {
      const u = String(input);
      if (u.endsWith('/api/health')) {
        return new Response(
          JSON.stringify({ ok: healthStatus === 200, status: healthStatus === 200 ? 'healthy' : 'degraded' }),
          { status: healthStatus }
        );
      }
      if (u.includes('api.telegram.org')) {
        const body = JSON.parse(String(init?.body || '{}'));
        sentTg.push(String(body.text || ''));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      throw new Error(`Unexpected fetch: ${u}`);
    }) as any;

    const env = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      SHOP_ORIGIN: 'https://universal-mall-shop.pages.dev',
      ADMIN_ORIGIN: 'https://admin-universal-mall.pages.dev',
      TELEGRAM_BOT_TOKEN: '123456:synthetic_tg_token',
      TELEGRAM_ADMIN_CHAT_ID: '-1001234567890',
    };

    // Tick 1 fails -> consecutive=1, no alert yet
    const t1 = await evaluateHealthMonitorTick(env, { fetchImpl: mockFetch, now: new Date('2026-12-11T10:00:00Z') });
    assert.equal(t1.allHealthy, false);
    assert.equal(t1.consecutive_failures, 1);
    assert.equal(t1.alerted, false);
    assert.equal(sentTg.length, 0);

    // Tick 2 fails -> consecutive=2, alert dispatched + HEALTH_CHECK_DEGRADED logged
    const t2 = await evaluateHealthMonitorTick(env, { fetchImpl: mockFetch, now: new Date('2026-12-11T10:15:00Z') });
    assert.equal(t2.consecutive_failures, 2);
    assert.equal(t2.alerted, true);
    assert.equal(sentTg.length, 1);

    // Tick 3 still fails -> no duplicate alert
    const t3 = await evaluateHealthMonitorTick(env, { fetchImpl: mockFetch, now: new Date('2026-12-11T10:30:00Z') });
    assert.equal(t3.alerted, false);
    assert.equal(sentTg.length, 1);

    // Tick 4 recovers -> recovery alert + HEALTH_CHECK_RECOVERED logged
    healthStatus = 200;
    const t4 = await evaluateHealthMonitorTick(env, { fetchImpl: mockFetch, now: new Date('2026-12-11T10:45:00Z') });
    assert.equal(t4.allHealthy, true);
    assert.equal(t4.recovered, true);
    assert.equal(t4.consecutive_failures, 0);
    assert.equal(sentTg.length, 2);

    const logRows = await harness.db
      .prepare("SELECT action FROM security_logs WHERE action LIKE 'HEALTH_CHECK_%' ORDER BY created_at ASC, rowid ASC")
      .all<any>();
    assert.deepEqual(
      (logRows.results || []).map((r: any) => r.action),
      ['HEALTH_CHECK_DEGRADED', 'HEALTH_CHECK_RECOVERED']
    );
    harness.raw.close();
  });

  // ===================== Remediation wave 11/12 (P1-1, P1-2, P1-3, P2-6, P2-7, P2-8) =====================

  const NOW = 1_800_000_000_000;
  const syncReq = (headers: Record<string, string> = {}, query = '') =>
    new Request(`https://universal-mall-shop.pages.dev/api/sync${query}`, { headers });

  function makeSpyDb(db: D1Database) {
    const sqlLog: string[] = [];
    const spy: D1Database = new Proxy(db as any, {
      get(target, prop, receiver) {
        if (prop === 'prepare') {
          return (sql: string) => {
            sqlLog.push(String(sql));
            return target.prepare(sql);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    return { spy, sqlLog };
  }

  await step('P1-1a (H4-1 / ISSUE-412): only CF-Connecting-IP is trusted; rotating X-Forwarded-For consumes shared noip:pool first', async () => {
    resetEdgeRateLimitStoreForTests();
    assert.equal(extractEdgeClientIp(new Request('https://x.dev/', { headers: { 'X-Forwarded-For': '1.2.3.4' } })), 'noip:pool');
    assert.equal(extractEdgeClientIp(new Request('https://x.dev/', { headers: { 'CF-Connecting-IP': '9.9.9.9', 'X-Forwarded-For': '1.2.3.4' } })), '9.9.9.9');

    let allowed = 0;
    for (let i = 0; i < 45; i += 1) {
      const r = await enforceEdgeRateLimit(
        syncReq({ 'X-Forwarded-For': `100.64.${Math.floor(i / 250)}.${(i % 250) + 1}` }),
        '/api/sync',
        'GET',
        NOW + i
      );
      if (r === null) allowed += 1;
    }
    assert.equal(allowed, 30, `Rotating XFF must be capped by noip:pool (30), got ${allowed}/45`);

    resetEdgeRateLimitStoreForTests();
    let allowedTci = 0;
    for (let i = 0; i < 25; i += 1) {
      const r = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', { method: 'POST', headers: { 'True-Client-IP': `198.19.0.${i + 1}` } }),
        '/api/auth/login',
        'POST',
        NOW + i
      );
      if (r === null) allowedTci += 1;
    }
    assert.equal(allowedTci, 15, 'Rotating True-Client-IP must be capped by the login noip:pool (15)');

    // With a verified CF IP, spoofed XFF variations share ONE bucket
    resetEdgeRateLimitStoreForTests();
    let allowedCf = 0;
    for (let i = 0; i < 20; i += 1) {
      const r = await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/auth/login', {
          method: 'POST',
          headers: { 'CF-Connecting-IP': '203.0.113.77', 'X-Forwarded-For': `10.0.0.${i + 1}` },
        }),
        '/api/auth/login',
        'POST',
        NOW + i
      );
      if (r === null) allowedCf += 1;
    }
    assert.equal(allowedCf, 15);
  });

  await step('P1-1b (H4-1): 10,000 bogus X-Api-Key buckets can NEVER evict an active POST /api/auth/login 429 block (isolated LRU stores)', async () => {
    resetEdgeRateLimitStoreForTests();
    const loginReq = (ip: string) =>
      new Request('https://universal-mall-shop.pages.dev/api/auth/login', { method: 'POST', headers: { 'CF-Connecting-IP': ip } });
    for (let i = 0; i < 15; i += 1) {
      assert.equal(await enforceEdgeRateLimit(loginReq('203.0.113.50'), '/api/auth/login', 'POST', NOW + i), null);
    }
    const blocked = await enforceEdgeRateLimit(loginReq('203.0.113.50'), '/api/auth/login', 'POST', NOW + 20);
    assert.ok(blocked && blocked.status === 429);

    const ipFor = (i: number) => `10.${Math.floor(i / 65536) % 256}.${Math.floor(i / 256) % 256}.${i % 256}`;
    for (let i = 0; i < 10_000; i += 1) {
      await enforceEdgeRateLimit(
        new Request('https://universal-mall-shop.pages.dev/api/games', {
          headers: { 'CF-Connecting-IP': ipFor(i), 'X-Api-Key': `wcg_bogus_flood_key_${i}` },
        }),
        '/api/games',
        'GET',
        NOW + 100 + (i % 1000)
      );
    }
    const sizes = getEdgeRateLimitStoreSizesForTests();
    assert.ok(sizes.apikey <= EDGE_RATE_LIMIT_STORE_CAPACITY.apikey, `apikey store bounded (${sizes.apikey})`);
    assert.ok(sizes.ip <= EDGE_RATE_LIMIT_STORE_CAPACITY.ip, `ip store bounded (${sizes.ip})`);
    assert.equal(sizes.auth, 1, 'Auth store untouched by the X-Api-Key flood');
    const stillBlocked = await enforceEdgeRateLimit(loginReq('203.0.113.50'), '/api/auth/login', 'POST', NOW + 1500);
    assert.ok(stillBlocked && stillBlocked.status === 429, 'Login 429 must survive the 10,000-key flood');

    // LRU refresh: an actively hit auth bucket survives capacity pressure inside its own store
    resetEdgeRateLimitStoreForTests();
    for (let i = 0; i < 16; i += 1) {
      await enforceEdgeRateLimit(loginReq('203.0.113.51'), '/api/auth/login', 'POST', NOW + i);
    }
    for (let i = 0; i < EDGE_RATE_LIMIT_STORE_CAPACITY.auth - 2; i += 1) {
      await enforceEdgeRateLimit(loginReq(ipFor(i)), '/api/auth/login', 'POST', NOW + 100);
    }
    const refresh = await enforceEdgeRateLimit(loginReq('203.0.113.51'), '/api/auth/login', 'POST', NOW + 200);
    assert.ok(refresh && refresh.status === 429);
    for (let i = 0; i < 60; i += 1) {
      await enforceEdgeRateLimit(loginReq(ipFor(200_000 + i)), '/api/auth/login', 'POST', NOW + 300);
    }
    assert.ok(getEdgeRateLimitStoreSizesForTests().auth <= EDGE_RATE_LIMIT_STORE_CAPACITY.auth);
    const afterPressure = await enforceEdgeRateLimit(loginReq('203.0.113.51'), '/api/auth/login', 'POST', NOW + 400);
    assert.ok(afterPressure && afterPressure.status === 429, 'Recently-used block must not be FIFO-evicted');
  });

  await step('P1-2 (H4-2): ONE unified per-IP ceiling on GET /api/sync; invalid explicit credentials -> 401/403 BEFORE catalog D1 reads; fresh/no-cache ignored for anonymous', async () => {
    resetEdgeRateLimitStoreForTests();
    let allowed = 0;
    for (let i = 0; i < 120; i += 1) {
      const headers: Record<string, string> = { 'CF-Connecting-IP': '203.0.113.60' };
      if (i % 2 === 1) headers.Authorization = 'Bearer fake';
      const r = await enforceEdgeRateLimit(syncReq(headers, '?fresh=1&include_games=1'), '/api/sync', 'GET', NOW + i);
      if (r === null) allowed += 1;
    }
    assert.ok(allowed <= 60, `Header splitting must not exceed the unified 60/min ceiling (got ${allowed})`);
    const policyAnon = matchEdgeRateLimitPolicy('/api/sync', 'GET', syncReq());
    const policyAuth = matchEdgeRateLimitPolicy('/api/sync', 'GET', syncReq({ Authorization: 'Bearer x' }));
    assert.equal(policyAnon?.bucketName, 'sync');
    assert.equal(policyAuth?.bucketName, 'sync', 'Same bucket regardless of unverified headers');

    (globalThis as any).__wcg_public_sync_cache = null;
    const harness = await createProdSchemaD1Harness();
    const { spy, sqlLog } = makeSpyDb(harness.db);
    const env = { DB: spy, ADMIN_API_KEY: TEST_MASTER_KEY, JWT_SECRET: TEST_JWT_SECRET };
    const catalogSql = /system_settings|store_products|utilities|giveaways|seller_products|\borders\b/i;
    for (const headers of [
      { Authorization: 'Bearer fake' },
      { 'X-Api-Key': 'wcg_fake_key_000000000000' },
      { 'X-Admin-Key': 'fake_admin_key_value' },
      { 'X-Sync-Key': 'fake_sync_key_value' },
    ] as Array<Record<string, string>>) {
      const before = sqlLog.length;
      const res = await syncApi.onRequestGet({ request: syncReq(headers, '?fresh=1&include_games=1'), env: env as any, waitUntil: () => {} } as any);
      assert.ok(res.status === 401 || res.status === 403, `Invalid ${Object.keys(headers)[0]} must be rejected (got ${res.status})`);
      assert.ok((res.headers.get('Cache-Control') || '').includes('no-store'));
      const issued = sqlLog.slice(before);
      assert.equal(issued.some((s) => catalogSql.test(s)), false, `No catalog/settings SQL before rejection: ${issued.join(' | ')}`);
    }

    // Anonymous ?fresh=1 is served from the epoch-keyed isolate cache instead of re-scanning D1
    const epochHeaders = { 'X-Internal-Catalog-Epoch': 'epoch_p12' };
    const first = await syncApi.onRequestGet({ request: syncReq(epochHeaders), env: env as any, waitUntil: () => {} } as any);
    assert.equal(first.status, 200);
    const beforeFresh = sqlLog.length;
    const fresh = await syncApi.onRequestGet({
      request: syncReq({ ...epochHeaders, 'Cache-Control': 'no-cache', Pragma: 'no-cache' }, '?fresh=1&nocache=1'),
      env: env as any,
      waitUntil: () => {},
    } as any);
    assert.equal(fresh.status, 200);
    assert.equal(fresh.headers.get('X-Cache-Status'), 'HIT-ISOLATE');
    assert.equal(sqlLog.length, beforeFresh, 'Anonymous fresh/no-cache must not hit D1');

    // Valid admin credential still bypasses caches
    const adminRes = await syncApi.onRequestGet({
      request: syncReq({ ...epochHeaders, Authorization: `Bearer ${TEST_MASTER_KEY}` }, '?fresh=1'),
      env: env as any,
      waitUntil: () => {},
    } as any);
    assert.equal(adminRes.status, 200);
    assert.equal(adminRes.headers.get('X-Cache-Status'), 'BYPASS');
    (globalThis as any).__wcg_public_sync_cache = null;
    harness.raw.close();
  });

  await step('P1-3 (H3-8 + H4-3a): /api/health is rate-limited (60/min/IP), uses cached kill-switch read, skips D1 while kill switch active, memoizes healthy probe', async () => {
    resetEdgeRateLimitStoreForTests();
    invalidateKillSwitchIsolateCache();
    const harness = await createProdSchemaD1Harness();
    const { spy, sqlLog } = makeSpyDb(harness.db);
    const kv = new MemoryKVNamespace();
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify({ active: false, checked_at: '2026-12-11T00:00:00Z' }));
    const env = { DB: spy, D1_GUARD_KV: kv as any, ADMIN_API_KEY: TEST_MASTER_KEY, JWT_SECRET: TEST_JWT_SECRET };
    const healthReq = (ip: string) =>
      new Request('https://universal-mall-shop.pages.dev/api/health', { headers: { 'CF-Connecting-IP': ip } });
    const probeCount = () => sqlLog.filter((s) => /SELECT 1 as ok/i.test(s)).length;

    // Memoized healthy probe: 2 calls -> 1 D1 probe
    const p0 = probeCount();
    const h1: any = await (await workerEntry.fetch(healthReq('198.18.0.1'), env as any, makeCtx())).json();
    const h2: any = await (await workerEntry.fetch(healthReq('198.18.0.1'), env as any, makeCtx())).json();
    assert.equal(h1.ok, true);
    assert.equal(h2.ok, true);
    assert.equal(h2.d1_cached, true);
    assert.equal(probeCount() - p0, 1, 'Healthy D1 probe memoized per isolate');

    // Kill switch active -> 200 ok:true, d1_skipped_by_kill_switch, ZERO D1 probes
    const kvActive = new MemoryKVNamespace();
    await kvActive.put(D1_GUARD_STATE_KEY, JSON.stringify({ active: true, mode: 'FORCE_ON', reason: 'MANUAL_FORCE_ON', checked_at: '2026-12-11T00:00:00Z' }));
    const harness2 = await createProdSchemaD1Harness();
    const spy2 = makeSpyDb(harness2.db);
    const killRes = await workerEntry.fetch(healthReq('198.18.0.2'), { ...env, DB: spy2.spy, D1_GUARD_KV: kvActive as any } as any, makeCtx());
    assert.equal(killRes.status, 200);
    const killJson: any = await killRes.json();
    assert.equal(killJson.ok, true);
    assert.equal(killJson.d1_skipped_by_kill_switch, true);
    assert.equal(killJson.checks?.kv_guard?.kill_switch_active, true);
    assert.equal(spy2.sqlLog.filter((s) => /SELECT 1 as ok/i.test(s)).length, 0, 'No D1 probe while kill switch active');

    // Dedicated health bucket: 60/min/IP then 429
    resetEdgeRateLimitStoreForTests();
    let allowed = 0;
    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      const r = await workerEntry.fetch(healthReq('198.18.0.61'), env as any, makeCtx());
      lastStatus = r.status;
      if (r.status === 200) allowed += 1;
    }
    assert.equal(allowed, 60);
    assert.equal(lastStatus, 429);
    assert.equal(matchEdgeRateLimitPolicy('/api/health', 'GET', healthReq('1.1.1.1'))?.bucketName, 'health');

    // Source guards: cached reader (no raw KV.get), limiter before handler, timers cleared in finally
    const workerSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/_worker.ts'), 'utf8');
    assert.equal(workerSrc.includes("D1_GUARD_KV.get('d1_kill_switch_v1'"), false);
    assert.ok(/finally\s*\{\s*if \(timer !== undefined\) clearTimeout\(timer\);/.test(workerSrc));
    const limiterIdx = workerSrc.indexOf('const edgeRateLimitRes = await enforceEdgeRateLimit(request, pathname, method);');
    const healthIdx = workerSrc.indexOf('return await handleHealthCheckRequest(env, url, method);');
    assert.ok(limiterIdx > 0 && healthIdx > limiterIdx, '/api/health must be routed after enforceEdgeRateLimit');
    harness.raw.close();
    harness2.raw.close();
  });

  await step('P2-6 (H4-3b): Edge sliding-window policies cover auth writes, /api/auth/me, POST /api/sync, deal-hunter, orders, giveaways claim, vouchers redeem and /api/ai/* (admin & webhooks exempt)', async () => {
    const req = (method = 'GET') => new Request('https://universal-mall-shop.pages.dev/x', { method });
    const expectations: Array<[string, string, string]> = [
      ['/api/auth/register', 'POST', 'auth_register'],
      ['/api/auth/reset-password', 'POST', 'auth_reset_password'],
      ['/api/auth/verify-email', 'POST', 'auth_verify_email'],
      ['/api/auth/me', 'GET', 'auth_me'],
      ['/api/sync', 'POST', 'sync_write'],
      ['/api/deal-hunter/resolve', 'POST', 'deal_hunter_resolve'],
      ['/api/deal-hunter/my-cashback', 'GET', 'deal_hunter'],
      ['/api/deal-hunter/config', 'GET', 'deal_hunter'],
      ['/api/orders/create', 'POST', 'orders_write'],
      ['/api/orders/create-qr', 'POST', 'orders_write'],
      ['/api/orders/status', 'GET', 'orders_read'],
      ['/api/giveaways/claim', 'POST', 'giveaways_claim'],
      ['/api/vouchers/redeem', 'POST', 'vouchers_redeem'],
      ['/api/ai/chat', 'POST', 'ai'],
    ];
    for (const [p, m, bucket] of expectations) {
      assert.equal(matchEdgeRateLimitPolicy(p, m, req(m))?.bucketName, bucket, `${m} ${p}`);
    }
    // P0-1 double-slash bypass regression: repeated slashes must collapse before matching
    assert.equal(matchEdgeRateLimitPolicy('//api/auth/login', 'POST', req('POST'))?.bucketName, 'auth_login');
    assert.equal(matchEdgeRateLimitPolicy('///api//sync', 'GET', req('GET'))?.bucketName, 'sync');
    assert.equal(matchEdgeRateLimitPolicy('//api/health', 'GET', req('GET'))?.bucketName, 'health');
    for (const [p, m] of [
      ['/api/admin/d1-guard', 'PUT'],
      ['/api/admin/sellers', 'GET'],
      ['/api/webhooks/sepay', 'POST'],
      ['/api/webhooks/deal-hunter/accesstrade', 'POST'],
      ['/api/sync', 'OPTIONS'],
    ]) {
      assert.equal(matchEdgeRateLimitPolicy(p, m, req(m === 'OPTIONS' ? 'GET' : m)), null, `${m} ${p} must stay exempt`);
    }

    resetEdgeRateLimitStoreForTests();
    for (const [p, limit] of [['/api/auth/register', 10], ['/api/giveaways/claim', 10]] as Array<[string, number]>) {
      let allowed = 0;
      for (let i = 0; i <= limit; i += 1) {
        const r = await enforceEdgeRateLimit(
          new Request(`https://universal-mall-shop.pages.dev${p}`, { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.90' } }),
          p,
          'POST',
          NOW + i
        );
        if (r === null) allowed += 1;
        else assert.equal(r.status, 429);
      }
      assert.equal(allowed, limit, `${p} capped at ${limit}/min/IP`);
    }
  });

  await step('P2-7 (H4-4): every GET /api/sync carries Vary on credential headers, CDN-Cache-Control: no-store, and the whole non-public branch is private/no-store', async () => {
    resetEdgeRateLimitStoreForTests();
    invalidateKillSwitchIsolateCache();
    (globalThis as any).__wcg_public_sync_cache = null;
    const harness = await createProdSchemaD1Harness();
    const env = { DB: harness.db, ADMIN_API_KEY: TEST_MASTER_KEY, JWT_SECRET: TEST_JWT_SECRET };
    const call = (headers: Record<string, string>, query = '') =>
      workerEntry.fetch(syncReq({ 'CF-Connecting-IP': `198.51.100.${Math.floor(Math.random() * 200) + 1}`, ...headers }, query), env as any, makeCtx());
    const assertVary = (res: Response) => {
      const vary = res.headers.get('Vary') || '';
      for (const h of ['Authorization', 'X-Sync-Key', 'X-Admin-Key', 'X-Api-Key']) {
        assert.ok(vary.includes(h), `Vary must include ${h} (got "${vary}")`);
      }
      assert.equal(res.headers.get('CDN-Cache-Control'), 'no-store');
    };

    const pub = await call({});
    assert.equal(pub.status, 200);
    assertVary(pub);
    assert.equal(pub.headers.get('Cache-Control'), 'public, max-age=60, stale-while-revalidate=300');

    const pubFresh = await call({ 'Cache-Control': 'no-cache' }, '?fresh=1');
    assert.equal(pubFresh.status, 200);
    assert.equal(pubFresh.headers.get('Cache-Control'), 'public, max-age=60, stale-while-revalidate=300', 'Anonymous fresh stays on the public cached path');

    for (const headers of [{ 'X-Api-Key': 'wcg_fake_scope_key_0000000' }, { Authorization: 'Bearer fake' }]) {
      const rejected = await call(headers);
      assert.equal(rejected.status, 401);
      assertVary(rejected);
      assert.equal(rejected.headers.get('Cache-Control'), 'private, no-cache, no-store, must-revalidate');
    }

    const admin = await call({ Authorization: `Bearer ${TEST_MASTER_KEY}` });
    assert.equal(admin.status, 200);
    assertVary(admin);
    assert.equal(admin.headers.get('Cache-Control'), 'private, no-cache, no-store, must-revalidate');

    const keyQuery = await call({}, '?key=wcg_admin_content_v4');
    assert.equal(keyQuery.status, 200);
    assertVary(keyQuery);
    assert.equal(keyQuery.headers.get('Cache-Control'), 'private, no-cache, no-store, must-revalidate');

    const workerSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/_worker.ts'), 'utf8');
    assert.ok(workerSrc.includes("edgeHeaders.delete('CDN-Cache-Control');"), 'Cache API copy must never carry CDN-Cache-Control: no-store (KNOWN_ISSUES §1.C.2)');
    (globalThis as any).__wcg_public_sync_cache = null;
    harness.raw.close();
  });

  await step('P2-8 (H4-5): client services recognize admin-universal-mall, skip retired /api/games on storefront, and handle 401/403 cleanly', async () => {
    resetEdgeRateLimitStoreForTests();
    const dataSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/dataService.ts'), 'utf8');
    const adminSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/services/adminDataService.ts'), 'utf8');
    assert.ok(dataSrc.includes("window.location.hostname.includes('admin-universal-mall')"));
    assert.ok(dataSrc.includes('Legacy Game/Giftcode portal retired'));
    assert.ok(/res\.status === 401 \|\| res\.status === 403/.test(dataSrc));
    assert.ok(/json\.games_omitted === true[\s\S]{0,400}hydrateGamesFromCatalogApi\(\)/.test(adminSrc));
    assert.ok(adminSrc.includes('/api/games?page=${page}&limit=100'));
    assert.ok(adminSrc.includes("res.status === 401 || res.status === 403"));
    assert.ok(adminSrc.includes('pine_admin_sync_auth_rejected'));

    // Server contract: /api/games returns 410 when disabled and 200 when ENABLE_LEGACY_GAME_PORTAL='true'
    (globalThis as any).__wcg_public_sync_cache = null;
    const harness = await createProdSchemaD1Harness();
    const env = { DB: harness.db, ADMIN_API_KEY: TEST_MASTER_KEY, JWT_SECRET: TEST_JWT_SECRET };
    const syncRes = await syncApi.onRequestGet({ request: syncReq(), env: env as any, waitUntil: () => {} } as any);
    const syncJson: any = await syncRes.json();
    assert.equal(syncJson.games_omitted, true);
    assert.equal(syncJson.games_endpoint, '/api/games');

    const gamesGoneRes = await workerEntry.fetch(
      new Request('https://admin-universal-mall.pages.dev/api/games?page=1&limit=100', { headers: { 'CF-Connecting-IP': '203.0.113.120' } }),
      env as any,
      makeCtx()
    );
    assert.equal(gamesGoneRes.status, 410);

    const gamesRes = await workerEntry.fetch(
      new Request('https://admin-universal-mall.pages.dev/api/games?page=1&limit=100', { headers: { 'CF-Connecting-IP': '203.0.113.120' } }),
      { ...env, ENABLE_LEGACY_GAME_PORTAL: 'true' } as any,
      makeCtx()
    );
    assert.equal(gamesRes.status, 200);
    const gamesJson: any = await gamesRes.json();
    assert.equal(gamesJson.success, true);
    assert.ok(Array.isArray(gamesJson.games) && gamesJson.games.length > 0, 'Legacy catalog page must contain games when flag enabled');
    assert.equal(typeof gamesJson.hasMore, 'boolean');
    (globalThis as any).__wcg_public_sync_cache = null;
    harness.raw.close();
  });

  console.log(`=== Suite #69 COMPLETE: ${passed}/11 passed ===`);
}

main().catch((err) => {
  console.error('[Suite #69 FAILED]', err);
  process.exit(1);
});
