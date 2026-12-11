/**
 * Suite #69 — Group 3: Lightweight /api/sync (< 300 KB + SWR Edge Cache),
 * Zero-D1-Read Edge Rate Limiter (IP + API Key 429), and /api/health D1+KV Check & Cron Alerting.
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  D1_GUARD_STATE_KEY,
  evaluateHealthMonitorTick,
  invalidateKillSwitchIsolateCache,
} from '../../functions/services/d1_billing_guard_service';
import {
  enforceEdgeRateLimit,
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
    };

    // 1. Default public /api/sync -> games omitted, < 300 KB, SWR Cache-Control
    const pubRes = await syncApi.onRequestGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/sync'),
      env: env as any,
      waitUntil: () => {},
    } as any);
    assert.equal(pubRes.status, 200);
    const pubCacheCtrl = pubRes.headers.get('Cache-Control') || '';
    assert.ok(pubCacheCtrl.includes('max-age=60') && pubCacheCtrl.includes('stale-while-revalidate=300'), `Unexpected Cache-Control: ${pubCacheCtrl}`);
    assert.notEqual(pubRes.headers.get('CDN-Cache-Control'), 'no-store');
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

    // /api/health and /api/admin/* NEVER blocked even from rate-limited IP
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

  console.log(`=== Suite #69 COMPLETE: ${passed}/4 passed ===`);
}

main().catch((err) => {
  console.error('[Suite #69 FAILED]', err);
  process.exit(1);
});
