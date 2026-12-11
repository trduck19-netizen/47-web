/**
 * Suite #68 — Group 2: D1 Billing Kill Switch (15-min Cron Worker, KV Gate, Admin UI/RBAC, Telegram & Audit)
 * Runs against real _worker.ts + /api/admin/d1-guard + d1-billing-guard-worker + production D1 schema.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { computeSha256 } from '../../functions/services/mission_service';
import {
  D1_GUARD_STATE_KEY,
  computeBillingPeriodStart,
  evaluateAndApplyD1Guard,
  invalidateKillSwitchIsolateCache,
  isKillSwitchExemptRequest,
} from '../../functions/services/d1_billing_guard_service';
import workerEntry from '../../functions/_worker';
import cronWorker from '../../workers/d1-billing-guard-worker';
import * as d1GuardApi from '../../functions/api/admin/d1-guard';

const TEST_MASTER_KEY = 'synthetic_suite68_master_admin_api_key_0001';
const TEST_JWT_SECRET = 'synthetic_suite68_jwt_secret_key_for_unit_test_01';
const TEST_CRON_SECRET = 'synthetic_suite68_cron_secret_key_0001';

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
  async put(key: string, value: string | ArrayBuffer | ArrayBufferView | ReadableStream): Promise<void> {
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

async function seedScopedKey(db: D1Database, id: string, rawKey: string, scope: string) {
  const hash = await computeSha256(rawKey);
  await db
    .prepare(`
      INSERT INTO mission_ai_api_keys (
        id, key_name, api_key_hash, key_prefix, scope, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, datetime('now'))
    `)
    .bind(id, `Test ${id}`, hash, `${rawKey.slice(0, 10)}...`, scope)
    .run();
}

async function main() {
  console.log('=== Suite #68: D1 Billing Kill Switch (Group 2) ===');

  await step('Billing period calculation handles >= cycleDay and < cycleDay (including Jan -> Dec)', () => {
    assert.equal(computeBillingPeriodStart(new Date('2026-12-11T10:00:00Z'), 1), '2026-12-01');
    assert.equal(computeBillingPeriodStart(new Date('2026-12-05T10:00:00Z'), 10), '2026-11-10');
    assert.equal(computeBillingPeriodStart(new Date('2026-01-03T10:00:00Z'), 15), '2025-12-15');
    assert.equal(computeBillingPeriodStart(new Date('2026-12-15T00:00:00Z'), 15), '2026-12-15');
  });

  await step('Auto warn, trip on threshold, preserve on GraphQL error, and auto recover when usage drops', async () => {
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    let mockRowsRead = 6_000_000_000;
    let shouldFailGraphql = false;
    const telegramMessages: string[] = [];

    const mockFetch: typeof fetch = (async (input: any, init?: any) => {
      const urlStr = String(input);
      if (urlStr.includes('/graphql')) {
        if (shouldFailGraphql) {
          return new Response('GraphQL timeout', { status: 502 });
        }
        return new Response(
          JSON.stringify({
            data: {
              viewer: {
                accounts: [
                  {
                    d1AnalyticsAdaptiveGroups: [
                      { sum: { rowsRead: mockRowsRead, rowsWritten: 120_000 } },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.includes('api.telegram.org')) {
        const body = JSON.parse(String(init?.body || '{}'));
        telegramMessages.push(String(body.text || ''));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    }) as any;

    const env = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      CF_ACCOUNT_ID: 'acc_synthetic_001',
      CF_ANALYTICS_API_TOKEN: 'cf_synthetic_analytics_tok',
      TELEGRAM_BOT_TOKEN: '123456:synthetic_tg_token',
      TELEGRAM_ADMIN_CHAT_ID: '-1001234567890',
    };

    // 1. Cross warn threshold (6B >= 5B, < 20B) -> active=false, warn alert sent ONCE
    const resWarn1 = await evaluateAndApplyD1Guard(env, {
      trigger: 'cron',
      now: new Date('2026-12-11T01:00:00Z'),
      fetchImpl: mockFetch,
    });
    assert.equal(resWarn1.state.active, false);
    assert.equal(resWarn1.warnTriggered, true);
    assert.equal(telegramMessages.length, 1);

    // Repeat warn in same billing period -> no duplicate Telegram warn spam
    const resWarn2 = await evaluateAndApplyD1Guard(env, {
      trigger: 'cron',
      now: new Date('2026-12-11T01:15:00Z'),
      fetchImpl: mockFetch,
    });
    assert.equal(resWarn2.warnTriggered, false);
    assert.equal(telegramMessages.length, 1);

    // 2. Exceed trip threshold (22B >= 20B) -> active=true, TRIPPED audit + Telegram alert
    mockRowsRead = 22_000_000_000;
    const resTrip = await evaluateAndApplyD1Guard(env, {
      trigger: 'cron',
      now: new Date('2026-12-11T01:30:00Z'),
      fetchImpl: mockFetch,
    });
    assert.equal(resTrip.state.active, true);
    assert.equal(resTrip.transitioned, 'TRIPPED');
    assert.equal(telegramMessages.length, 2);
    assert.ok(telegramMessages[1].includes('TRIPPED'));

    // 3. Transient GraphQL error preserves active=true kill switch (fail-safe)
    shouldFailGraphql = true;
    const resErr = await evaluateAndApplyD1Guard(env, {
      trigger: 'cron',
      now: new Date('2026-12-11T01:45:00Z'),
      fetchImpl: mockFetch,
    });
    assert.equal(resErr.state.active, true);
    assert.ok(resErr.analyticsError);

    // 4. Usage drops below threshold -> auto RECOVERED + audit + Telegram
    shouldFailGraphql = false;
    mockRowsRead = 1_500_000_000;
    const resRecover = await evaluateAndApplyD1Guard(env, {
      trigger: 'cron',
      now: new Date('2026-12-11T02:00:00Z'),
      fetchImpl: mockFetch,
    });
    assert.equal(resRecover.state.active, false);
    assert.equal(resRecover.transitioned, 'RECOVERED');
    assert.equal(telegramMessages.length, 3);
    assert.ok(telegramMessages[2].includes('RECOVERED'));

    const logs = await harness.db
      .prepare(`SELECT action, details FROM security_logs WHERE action LIKE 'D1_KILL_SWITCH_%' ORDER BY created_at ASC, rowid ASC`)
      .all<any>();
    const actions = (logs.results || []).map((r: any) => r.action);
    assert.deepEqual(actions, ['D1_KILL_SWITCH_WARN', 'D1_KILL_SWITCH_TRIPPED', 'D1_KILL_SWITCH_RECOVERED']);
    harness.raw.close();
  });

  await step('Edge 503 gate blocks public routes with 0 D1 queries while NEVER blocking Admin, /api/health, Auth, or static assets', async () => {
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    invalidateKillSwitchIsolateCache();

    let d1PrepareCount = 0;
    const spyDb: D1Database = new Proxy(harness.db as any, {
      get(target, prop, receiver) {
        if (prop === 'prepare') {
          return (sql: string) => {
            d1PrepareCount += 1;
            return target.prepare(sql);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    await kv.put(
      D1_GUARD_STATE_KEY,
      JSON.stringify({
        active: true,
        mode: 'AUTO',
        reason: 'THRESHOLD_EXCEEDED',
        rows_read: 25_000_000_000,
        rows_written: 0,
        warn_rows_read: 5_000_000_000,
        trip_rows_read: 20_000_000_000,
        billing_period_start: '2026-12-01',
        checked_at: '2026-12-11T02:00:00.000Z',
      })
    );

    const env = {
      DB: spyDb,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      ASSETS: {
        async fetch() {
          return new Response('<html><body>Admin SPA OK</body></html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        },
      },
    };

    // Exempt helper checks
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/api/health'), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/admin'), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/en/admin/dashboard'), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://admin-universal-mall.pages.dev/'), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/api/admin/d1-guard'), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/api/auth/login'), 'POST'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/assets/app.js'), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/api/sync'), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL('https://universal-mall-shop.pages.dev/'), 'GET'), false);

    // 1. Storefront API /api/sync -> 503 JSON, Retry-After: 900, ZERO D1 queries
    const d1BeforeSync = d1PrepareCount;
    const sync503 = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/sync'),
      env as any,
      makeCtx()
    );
    assert.equal(sync503.status, 503);
    assert.equal(sync503.headers.get('Retry-After'), '900');
    assert.equal(sync503.headers.get('X-D1-Kill-Switch'), 'active');
    const syncBody: any = await sync503.json();
    assert.equal(syncBody.code, 'D1_BILLING_KILL_SWITCH_ACTIVE');
    assert.equal(d1PrepareCount, d1BeforeSync, 'Blocked /api/sync must trigger 0 D1 prepare calls');

    // 2. Storefront /en/ page -> 503 bilingual HTML, ZERO D1 queries
    const page503 = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/en/'),
      env as any,
      makeCtx()
    );
    assert.equal(page503.status, 503);
    const html503 = await page503.text();
    assert.ok(html503.includes('Temporary Maintenance Mode') && html503.includes('HTTP 503'));
    assert.equal(d1PrepareCount, d1BeforeSync, 'Blocked /en/ must trigger 0 D1 prepare calls');

    // 3. /api/health, /admin, /api/admin/d1-guard, admin-universal-mall NEVER blocked!
    const healthRes = await workerEntry.fetch(
      new Request('https://universal-mall-shop.pages.dev/api/health'),
      env as any,
      makeCtx()
    );
    assert.equal(healthRes.status, 200);

    const adminPageRes = await workerEntry.fetch(
      new Request('https://admin-universal-mall.pages.dev/admin'),
      env as any,
      makeCtx()
    );
    assert.equal(adminPageRes.status, 200);

    const adminApiRes = await workerEntry.fetch(
      new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        headers: { Authorization: `Bearer ${TEST_MASTER_KEY}` },
      }),
      env as any,
      makeCtx()
    );
    assert.equal(adminApiRes.status, 200);
    const adminApiJson: any = await adminApiRes.json();
    assert.equal(adminApiJson.state.active, true);
    harness.raw.close();
  });

  await step('Admin API /api/admin/d1-guard enforces Tier-0 D1_GUARD_MANAGE RBAC and supports FORCE_ON / FORCE_OFF override', async () => {
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    invalidateKillSwitchIsolateCache();

    await seedScopedKey(harness.db, 'key_tier1_mkt', 'wcg_mkt_only_secret_68_0001', 'MARKETPLACE_MANAGE');
    await seedScopedKey(harness.db, 'key_univ_mall', 'wcg_univ_only_secret_68_0001', 'UNIVERSAL_MALL_FULL');
    await seedScopedKey(harness.db, 'key_d1_guard', 'wcg_d1_guard_secret_68_0001', 'D1_GUARD_MANAGE');

    const env = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
    };

    const unauth = await d1GuardApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard'),
      env: env as any,
    } as any);
    assert.equal(unauth.status, 401);

    const tier1 = await d1GuardApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        headers: { Authorization: 'Bearer wcg_mkt_only_secret_68_0001' },
      }),
      env: env as any,
    } as any);
    assert.equal(tier1.status, 403);

    const univFull = await d1GuardApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        method: 'PUT',
        headers: { Authorization: 'Bearer wcg_univ_only_secret_68_0001', 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'FORCE_ON' }),
      }),
      env: env as any,
    } as any);
    assert.equal(univFull.status, 403, 'UNIVERSAL_MALL_FULL must NEVER access Tier-0 D1_GUARD_MANAGE');

    // Authorized D1_GUARD_MANAGE key toggles FORCE_ON -> active=true, then FORCE_OFF -> active=false
    const forceOn = await d1GuardApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        method: 'PUT',
        headers: { Authorization: 'Bearer wcg_d1_guard_secret_68_0001', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: true,
          mode: 'FORCE_ON',
          warn_rows_read: 500,
          trip_rows_read: 1000,
          billing_cycle_day: 1,
        }),
      }),
      env: env as any,
    } as any);
    assert.equal(forceOn.status, 200);
    const forceOnJson: any = await forceOn.json();
    assert.equal(forceOnJson.state.active, true);
    assert.equal(forceOnJson.transitioned, 'TRIPPED');

    const forceOff = await d1GuardApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        method: 'PUT',
        headers: { Authorization: 'Bearer wcg_d1_guard_secret_68_0001', 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'FORCE_OFF' }),
      }),
      env: env as any,
    } as any);
    assert.equal(forceOff.status, 200);
    const forceOffJson: any = await forceOff.json();
    assert.equal(forceOffJson.state.active, false);
    assert.equal(forceOffJson.transitioned, 'RECOVERED');
    harness.raw.close();
  });

  await step('Standalone cron worker /health and /run-now enforce CRON_SECRET and omit raw secrets', async () => {
    const kv = new MemoryKVNamespace();
    const env = {
      D1_GUARD_KV: kv as any,
      CRON_SECRET: TEST_CRON_SECRET,
      CF_ANALYTICS_API_TOKEN: 'synthetic_cf_analytics_secret',
    };
    const health = await cronWorker.fetch(new Request('https://d1-billing-guard-worker.synqpe.workers.dev/health'), env as any);
    assert.equal(health.status, 200);
    const hText = await health.text();
    assert.equal(hText.includes(TEST_CRON_SECRET), false);
    assert.equal(hText.includes('synthetic_cf_analytics_secret'), false);
    const hJson = JSON.parse(hText);
    assert.equal(hJson.ok, true);
    assert.equal(hJson.cron_secret_configured, true);

    const badRun = await cronWorker.fetch(
      new Request('https://d1-billing-guard-worker.synqpe.workers.dev/run-now', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong_secret' },
      }),
      env as any
    );
    assert.equal(badRun.status, 401);

    const localesDir = path.resolve(process.cwd(), 'src/locales');
    for (const loc of ['vi', 'en', 'zh', 'lo', 'th', 'ru']) {
      const json = JSON.parse(fs.readFileSync(path.join(localesDir, `${loc}.json`), 'utf8'));
      assert.ok(json.d1Guard?.title, `${loc}.json missing d1Guard.title`);
      assert.ok(json.d1Guard?.actionTripped, `${loc}.json missing d1Guard.actionTripped`);
    }
  });

  console.log(`=== Suite #68 COMPLETE: ${passed}/5 passed ===`);
}

main().catch((err) => {
  console.error('[Suite #68 FAILED]', err);
  process.exit(1);
});
