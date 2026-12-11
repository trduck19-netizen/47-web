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
  D1_GUARD_CONFIG_KEY,
  D1_GUARD_STATE_KEY,
  computeBillingPeriodStart,
  evaluateAndApplyD1Guard,
  getD1GuardConfig,
  invalidateKillSwitchIsolateCache,
  isKillSwitchExemptRequest,
  isKillSwitchExemptWebhookRoute,
  normalizeD1GuardConfig,
  readCachedKillSwitchState,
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
  /** Keys whose reads throw a transient transport error (P1-4 fault injection). */
  public failReadKeys = new Set<string>();
  async get(key: string, type?: any): Promise<any> {
    if (this.failReadKeys.has(key)) {
      throw new Error(`Synthetic KV transport error for ${key}`);
    }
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

  // ===================== Remediation wave 11/12 (P0-1, P0-2, P1-4, P1-5, P2-4, P2-5) =====================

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

  const ACTIVE_TRIPPED_STATE = {
    active: true,
    mode: 'AUTO',
    reason: 'THRESHOLD_EXCEEDED',
    rows_read: 25_000_000_000,
    rows_written: 0,
    warn_rows_read: 5_000_000_000,
    trip_rows_read: 20_000_000_000,
    billing_period_start: '2026-12-01',
    checked_at: '2026-12-11T02:00:00.000Z',
  };

  await step('P0-1 (H3-1): Admin host is NOT a blanket bypass and static extensions never exempt /api/* (0 D1 reads on bypass PoCs)', async () => {
    const admin = 'https://admin-universal-mall.pages.dev';
    const shop = 'https://universal-mall-shop.pages.dev';
    // Exemption helper matrix
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/api/sync?fresh=1&include_games=1`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/api/products`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/api/products/probe.png`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/api/products/probe.png`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/api/stores/x/logo.webp`), 'HEAD'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/manifest.json`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/api/sync`), 'POST'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/logo.png`), 'POST'), false, 'Static exemption is GET/HEAD only');
    // Double-slash bypass attempts on both Admin and Storefront hosts must collapse before matching
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}//api/sync`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}///api/sync?fresh=1`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}//manifest.json`), 'GET'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}//api/products/probe.png`), 'GET'), false);
    // Admin SPA shell + explicit admin/auth API paths remain reachable
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/`), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/admin`), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/en/admin/dashboard`), 'HEAD'), true);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/assets/AdminApp-abc.js`), 'GET'), true);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/api/admin/d1-guard`), 'PUT'), true);
    assert.equal(isKillSwitchExemptRequest(new URL(`${admin}/api/auth/login`), 'POST'), true);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/game_icons/genshin.webp`), 'GET'), true);

    // Worker-level PoC replay with an ACTIVE kill switch: all bypass vectors (incl. double-slash) 503 JSON with ZERO D1 prepares
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    invalidateKillSwitchIsolateCache();
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify(ACTIVE_TRIPPED_STATE));
    const { spy, sqlLog } = makeSpyDb(harness.db);
    const env = {
      DB: spy,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      ASSETS: { async fetch() { return new Response('ok', { status: 200 }); } },
    };
    for (const target of [
      `${admin}/api/sync?fresh=1&include_games=1`,
      `${admin}//api/sync`,
      `${admin}///api/sync?fresh=1&include_games=1`,
      `${shop}//api/sync`,
      `${shop}/api/products/probe.png`,
      `${shop}//api/products/probe.png`,
      `${admin}/api/products/probe.png`,
    ]) {
      const before = sqlLog.length;
      const res = await workerEntry.fetch(new Request(target), env as any, makeCtx());
      assert.equal(res.status, 503, `${target} must be blocked by the active kill switch`);
      assert.equal(res.headers.get('X-D1-Kill-Switch'), 'active');
      assert.ok((res.headers.get('Content-Type') || '').includes('application/json'), `${target} must return JSON 503`);
      assert.equal(sqlLog.length, before, `${target} must trigger 0 D1 prepare calls`);
    }
    harness.raw.close();
  });

  await step('P0-2 (H3-2): signed inbound webhooks pass active kill switch while unsigned spoofed POSTs get 503 with 0 D1 prepares', async () => {
    const shop = 'https://universal-mall-shop.pages.dev';
    const exemptPosts = [
      '/api/webhooks/sepay',
      '/api/webhooks',
      '/api/webhooks/sepay/seller/seller_abc',
      '/api/webhooks/momo/seller/seller_abc',
      '/api/webhooks/shipping/ghtk',
      '/api/webhooks/affiliate-postback',
      '/api/webhooks/deal-hunter/accesstrade',
      '/api/webhooks/telegram/seller/bot_pub_1',
      '/api/telegram/webhook',
    ];
    // 2-arg calls remain backwards-compatible for URL-pattern checks
    for (const p of exemptPosts) {
      assert.equal(isKillSwitchExemptRequest(new URL(`${shop}${p}`), 'POST'), true, `POST ${p} must be exempt (2-arg)`);
      assert.equal(isKillSwitchExemptWebhookRoute(p, 'POST'), true);
      assert.equal(isKillSwitchExemptRequest(new URL(`${shop}${p}`), 'GET'), false, `GET ${p} must stay blocked`);
    }
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/api/webhooks/sepay/seller/a/b`), 'POST'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/api/webhooks-evil/sepay`), 'POST'), false);
    assert.equal(isKillSwitchExemptRequest(new URL(`${shop}/api/orders/create`), 'POST'), false);

    // 3-arg calls with empty headers reject unsigned spoofs; empty "Bearer " alone is also rejected
    for (const p of exemptPosts) {
      assert.equal(
        isKillSwitchExemptRequest(new URL(`${shop}${p}`), 'POST', new Headers()),
        false,
        `Unsigned POST ${p} must NOT bypass kill switch`
      );
      assert.equal(
        isKillSwitchExemptRequest(new URL(`${shop}${p}`), 'POST', new Headers({ Authorization: 'Bearer   ' })),
        false,
        `Blank Bearer POST ${p} must NOT bypass kill switch`
      );
    }
    // Oversized Content-Length (> 64 KB) rejected even with auth header
    assert.equal(
      isKillSwitchExemptRequest(
        new URL(`${shop}/api/webhooks/sepay`),
        'POST',
        new Headers({ Authorization: 'Apikey valid_looking_key', 'Content-Length': '999999' })
      ),
      false
    );
    assert.equal(
      isKillSwitchExemptRequest(
        new URL(`${shop}/api/webhooks/momo/seller/seller_abc`),
        'POST',
        new Headers({ 'Content-Type': 'application/json', 'Content-Length': '999999' })
      ),
      false
    );

    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    invalidateKillSwitchIsolateCache();
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify(ACTIVE_TRIPPED_STATE));
    const { spy, sqlLog } = makeSpyDb(harness.db);
    const env = {
      DB: spy,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      ASSETS: { async fetch() { return new Response('ok', { status: 200 }); } },
    };

    // 1. Unsigned spoofed POSTs with `{}` and 0 auth headers -> 503 at Edge with ZERO D1 prepares!
    for (const p of exemptPosts) {
      const before = sqlLog.length;
      const res = await workerEntry.fetch(
        new Request(`${shop}${p}`, { method: 'POST', body: '{}' }),
        env as any,
        makeCtx()
      );
      assert.equal(res.status, 503, `Unsigned spoofed POST ${p} must get 503 at Edge`);
      assert.equal(res.headers.get('X-D1-Kill-Switch'), 'active');
      assert.equal(sqlLog.length, before, `Unsigned spoofed POST ${p} must trigger 0 D1 prepares`);
    }

    // 2. Signed POSTs carrying the route's auth header (or ?secret= / MoMo JSON+Content-Length) pass through the kill switch
    const signedCases: Array<{ url: string; headers: Record<string, string> }> = [
      { url: `${shop}/api/webhooks/sepay`, headers: { 'Content-Type': 'application/json', Authorization: 'Apikey synthetic_sepay_key' } },
      { url: `${shop}/api/webhooks/sepay/seller/seller_abc`, headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'synthetic_seller_sepay' } },
      { url: `${shop}/api/webhooks/momo/seller/seller_abc`, headers: { 'Content-Type': 'application/json', 'Content-Length': '64' } },
      { url: `${shop}/api/webhooks/shipping/ghtk`, headers: { 'Content-Type': 'application/json', 'X-Shipping-Secret': 'synthetic_ship_sec' } },
      { url: `${shop}/api/webhooks/shipping/ghtk?secret=synthetic_query_sec`, headers: { 'Content-Type': 'application/json' } },
      { url: `${shop}/api/webhooks/affiliate-postback`, headers: { 'Content-Type': 'application/json', 'X-WCG-Signature': 'sha256=synthetic' } },
      { url: `${shop}/api/webhooks/deal-hunter/shopee`, headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'synthetic_dh_sec' } },
      { url: `${shop}/api/webhooks/telegram/seller/bot_pub_123456`, headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'synthetic_tg_sec' } },
      { url: `${shop}/api/telegram/webhook`, headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'synthetic_tg_sec' } },
    ];
    for (const c of signedCases) {
      const res = await workerEntry.fetch(
        new Request(c.url, {
          method: 'POST',
          headers: c.headers,
          body: JSON.stringify({ synthetic: true }),
        }),
        env as any,
        makeCtx()
      );
      assert.notEqual(res.headers.get('X-D1-Kill-Switch'), 'active', `Signed POST ${c.url} must pass kill switch (status ${res.status})`);
      const bodyText = await res.text();
      assert.equal(bodyText.includes('D1_BILLING_KILL_SWITCH_ACTIVE'), false, `Signed POST ${c.url} must reach its own handler`);
    }

    // Storefront order creation is still blocked even with Authorization header
    const orderRes = await workerEntry.fetch(
      new Request(`${shop}/api/orders/create`, {
        method: 'POST',
        headers: { Authorization: 'Bearer some_token', 'Content-Type': 'application/json' },
        body: '{}',
      }),
      env as any,
      makeCtx()
    );
    assert.equal(orderRes.status, 503);
    harness.raw.close();
  });

  await step('P1-4 (H3-4): getD1GuardConfig 3-state status + KV READ_ERROR/CORRUPT_DATA never disarm FORCE_ON', async () => {
    const kv = new MemoryKVNamespace();
    assert.equal((await getD1GuardConfig(kv as any)).status, 'UNINITIALIZED');
    await kv.put(D1_GUARD_CONFIG_KEY, JSON.stringify({ enabled: true, mode: 'FORCE_ON', warn_rows_read: 500, trip_rows_read: 1000, billing_cycle_day: 1 }));
    const okRead = await getD1GuardConfig(kv as any);
    assert.equal(okRead.status, 'OK');
    assert.equal(okRead.config.mode, 'FORCE_ON');
    kv.failReadKeys.add(D1_GUARD_CONFIG_KEY);
    const errRead = await getD1GuardConfig(kv as any);
    assert.equal(errRead.status, 'READ_ERROR');
    assert.ok(errRead.error);
    kv.failReadKeys.delete(D1_GUARD_CONFIG_KEY);

    const harness = await createProdSchemaD1Harness();
    const telegram: string[] = [];
    const mockFetch: typeof fetch = (async (input: any, init?: any) => {
      const u = String(input);
      if (u.includes('/graphql')) {
        return new Response(JSON.stringify({ data: { viewer: { accounts: [{ d1AnalyticsAdaptiveGroups: [{ sum: { rowsRead: 10, rowsWritten: 1 } }] }] } } }), { status: 200 });
      }
      if (u.includes('api.telegram.org')) {
        telegram.push(String(JSON.parse(String(init?.body || '{}')).text || ''));
        return new Response('{"ok":true}', { status: 200 });
      }
      throw new Error(`Unexpected fetch ${u}`);
    }) as any;
    const env = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      CF_ACCOUNT_ID: 'acc_synthetic_p14',
      CF_ANALYTICS_API_TOKEN: 'cf_synthetic_p14',
      TELEGRAM_BOT_TOKEN: '123456:synthetic_tg_token',
      TELEGRAM_ADMIN_CHAT_ID: '-1001234567890',
    };
    const now = new Date('2026-12-11T05:00:00Z');
    const forceOnState = {
      ...ACTIVE_TRIPPED_STATE,
      mode: 'FORCE_ON',
      reason: 'MANUAL_FORCE_ON',
      rows_read: 10,
      billing_period_start: computeBillingPeriodStart(now, 1),
    };
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify(forceOnState));

    // Transient READ_ERROR on config -> abort, keep active + FORCE_ON, no RECOVERED alert
    kv.failReadKeys.add(D1_GUARD_CONFIG_KEY);
    const resErr = await evaluateAndApplyD1Guard(env, { trigger: 'cron', now, fetchImpl: mockFetch });
    assert.equal(resErr.aborted, true);
    assert.equal(resErr.configStatus, 'READ_ERROR');
    assert.equal(resErr.ok, false);
    assert.equal(resErr.transitioned, 'NONE');
    assert.equal(resErr.state.active, true);
    assert.equal(resErr.state.mode, 'FORCE_ON');
    assert.equal(telegram.length, 0, 'No fake RECOVERED Telegram alert');
    const persistedAfterErr = JSON.parse(kv.store.get(D1_GUARD_STATE_KEY)!);
    assert.equal(persistedAfterErr.active, true);
    assert.equal(persistedAfterErr.mode, 'FORCE_ON');
    assert.ok(String(persistedAfterErr.last_error || '').includes('D1_GUARD_CONFIG_READ_ERROR'));
    kv.failReadKeys.delete(D1_GUARD_CONFIG_KEY);

    // CORRUPT_DATA config -> same fail-safe behaviour
    kv.store.set(D1_GUARD_CONFIG_KEY, '{"bad_invariant');
    assert.equal((await getD1GuardConfig(kv as any)).status, 'CORRUPT_DATA');
    const resCorrupt = await evaluateAndApplyD1Guard(env, { trigger: 'cron', now, fetchImpl: mockFetch });
    assert.equal(resCorrupt.configStatus, 'CORRUPT_DATA');
    assert.equal(resCorrupt.state.active, true);
    assert.equal(JSON.parse(kv.store.get(D1_GUARD_STATE_KEY)!).active, true);
    kv.store.set(D1_GUARD_CONFIG_KEY, '[1,2,3]');
    assert.equal((await getD1GuardConfig(kv as any)).status, 'CORRUPT_DATA');

    // READ_ERROR on the state key itself -> abort WITHOUT overwriting the unreadable state
    kv.store.set(D1_GUARD_CONFIG_KEY, JSON.stringify({ enabled: true, mode: 'AUTO', warn_rows_read: 500, trip_rows_read: 1000, billing_cycle_day: 1 }));
    const rawStateBefore = kv.store.get(D1_GUARD_STATE_KEY);
    kv.failReadKeys.add(D1_GUARD_STATE_KEY);
    const resStateErr = await evaluateAndApplyD1Guard(env, { trigger: 'cron', now, fetchImpl: mockFetch });
    assert.equal(resStateErr.stateStatus, 'READ_ERROR');
    assert.equal(resStateErr.aborted, true);
    kv.failReadKeys.delete(D1_GUARD_STATE_KEY);
    assert.equal(kv.store.get(D1_GUARD_STATE_KEY), rawStateBefore, 'Unreadable state must never be overwritten');

    // Healthy config read: explicit FORCE_OFF still works normally (no regression)
    kv.store.set(D1_GUARD_CONFIG_KEY, JSON.stringify({ enabled: true, mode: 'FORCE_OFF', warn_rows_read: 500, trip_rows_read: 1000, billing_cycle_day: 1 }));
    const resOff = await evaluateAndApplyD1Guard(env, { trigger: 'cron', now, fetchImpl: mockFetch });
    assert.equal(resOff.configStatus, 'OK');
    assert.equal(resOff.state.active, false);
    assert.equal(resOff.transitioned, 'RECOVERED');
    harness.raw.close();
  });

  await step('P1-5 (H3-6): period rollover resets rows baseline (no stale tripped rows under new period) + billing_cycle_day 1..31 clamped per UTC month', async () => {
    // 1..31 clamping
    assert.equal(computeBillingPeriodStart(new Date('2026-02-15T10:00:00Z'), 31), '2026-01-31');
    assert.equal(computeBillingPeriodStart(new Date('2026-02-28T00:00:00Z'), 31), '2026-02-28');
    assert.equal(computeBillingPeriodStart(new Date('2026-03-05T00:00:00Z'), 31), '2026-02-28');
    assert.equal(computeBillingPeriodStart(new Date('2026-04-30T12:00:00Z'), 31), '2026-04-30');
    assert.equal(computeBillingPeriodStart(new Date('2026-05-30T12:00:00Z'), 31), '2026-04-30');
    assert.equal(computeBillingPeriodStart(new Date('2028-02-29T12:00:00Z'), 30), '2028-02-29');
    assert.equal(computeBillingPeriodStart(new Date('2026-12-29T00:00:00Z'), 29), '2026-12-29');
    assert.equal(normalizeD1GuardConfig({ billing_cycle_day: 31 }).billing_cycle_day, 31);
    assert.equal(normalizeD1GuardConfig({ billing_cycle_day: 32 }).billing_cycle_day, 1);

    // Rollover + GraphQL 504 exactly at period boundary
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify({ ...ACTIVE_TRIPPED_STATE, billing_period_start: '2026-11-01' }));
    const failingFetch: typeof fetch = (async (input: any) => {
      if (String(input).includes('/graphql')) return new Response('Gateway Timeout', { status: 504 });
      return new Response('{"ok":true}', { status: 200 });
    }) as any;
    const env = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      CF_ACCOUNT_ID: 'acc_synthetic_p15',
      CF_ANALYTICS_API_TOKEN: 'cf_synthetic_p15',
    };
    const res = await evaluateAndApplyD1Guard(env, { trigger: 'cron', now: new Date('2026-12-01T00:10:00Z'), fetchImpl: failingFetch });
    assert.ok(res.analyticsError);
    assert.equal(res.state.billing_period_start, '2026-12-01');
    assert.equal(res.state.rows_read, 0, 'Prior-period 25B rows must NOT be stamped onto the new period');
    assert.equal(res.state.rows_written, 0);
    assert.equal(res.state.active, false, 'Prior-period AUTO trip must not keep the store in 503 for the new period');

    // Same-period GraphQL error still preserves an active trip (no regression of fail-safe)
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify({ ...ACTIVE_TRIPPED_STATE, billing_period_start: '2026-12-01' }));
    const resSame = await evaluateAndApplyD1Guard(env, { trigger: 'cron', now: new Date('2026-12-11T00:10:00Z'), fetchImpl: failingFetch });
    assert.equal(resSame.state.active, true);
    assert.equal(resSame.state.rows_read, 25_000_000_000);

    // Admin PUT accepts 29/30/31 and rejects 32
    const putEnv = { DB: harness.db, D1_GUARD_KV: kv as any, ADMIN_API_KEY: TEST_MASTER_KEY, JWT_SECRET: TEST_JWT_SECRET };
    for (const day of [29, 30, 31]) {
      const r = await d1GuardApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${TEST_MASTER_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ billing_cycle_day: day }),
        }),
        env: putEnv as any,
      } as any);
      assert.equal(r.status, 200, `billing_cycle_day=${day} must be accepted`);
      const j: any = await r.json();
      assert.equal(j.config.billing_cycle_day, day);
    }
    const bad = await d1GuardApi.onRequestPut({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        method: 'PUT',
        headers: { Authorization: `Bearer ${TEST_MASTER_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ billing_cycle_day: 32 }),
      }),
      env: putEnv as any,
    } as any);
    assert.equal(bad.status, 400);
    harness.raw.close();
  });

  await step('P2-4 (H3-5): PUT AUTO recomputes immediately against new trip threshold, and PUT never trusts a KV READ_ERROR default', async () => {
    const harness = await createProdSchemaD1Harness();
    const kv = new MemoryKVNamespace();
    invalidateKillSwitchIsolateCache();
    const currentPeriod = computeBillingPeriodStart(new Date(), 1);
    await kv.put(D1_GUARD_CONFIG_KEY, JSON.stringify({ enabled: true, mode: 'AUTO', warn_rows_read: 5_000_000_000, trip_rows_read: 20_000_000_000, billing_cycle_day: 1 }));
    await kv.put(D1_GUARD_STATE_KEY, JSON.stringify({ ...ACTIVE_TRIPPED_STATE, billing_period_start: currentPeriod }));
    const env = { DB: harness.db, D1_GUARD_KV: kv as any, ADMIN_API_KEY: TEST_MASTER_KEY, JWT_SECRET: TEST_JWT_SECRET };
    const putReq = (body: any) =>
      d1GuardApi.onRequestPut({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${TEST_MASTER_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        env: env as any,
      } as any);

    const raised = await putReq({ mode: 'AUTO', trip_rows_read: 30_000_000_000 });
    assert.equal(raised.status, 200);
    const raisedJson: any = await raised.json();
    assert.equal(raisedJson.state.active, false, 'Raising trip above rows_read must release 503 instantly');
    assert.notEqual(raisedJson.state.reason, 'AUTO_PENDING_CRON_RECHECK');
    assert.equal(raisedJson.transitioned, 'RECOVERED');
    assert.equal(raisedJson.state.rows_read, 25_000_000_000);

    // Isolate cache is primed by saveD1KillSwitchState (no redundant invalidation): a raw KV change is
    // NOT visible until TTL expiry, proving the PUT left the fresh state cached.
    kv.store.set(D1_GUARD_STATE_KEY, JSON.stringify({ ...ACTIVE_TRIPPED_STATE, billing_period_start: currentPeriod }));
    const cached = await readCachedKillSwitchState(kv as any);
    assert.equal(cached.active, false);
    invalidateKillSwitchIsolateCache();

    // Lowering trip below rows_read re-trips immediately
    const lowered = await putReq({ mode: 'AUTO', trip_rows_read: 21_000_000_000 });
    const loweredJson: any = await lowered.json();
    assert.equal(loweredJson.state.active, true);
    assert.equal(loweredJson.state.reason, 'THRESHOLD_EXCEEDED');

    // KV READ_ERROR on current config -> PUT aborts with 503 (never overwrites FORCE_ON with defaults)
    kv.failReadKeys.add(D1_GUARD_CONFIG_KEY);
    const configBefore = kv.store.get(D1_GUARD_CONFIG_KEY);
    const aborted = await putReq({ warn_rows_read: 1000 });
    assert.equal(aborted.status, 503);
    const abortedJson: any = await aborted.json();
    assert.equal(abortedJson.code, 'D1_GUARD_KV_READ_ERROR');
    kv.failReadKeys.delete(D1_GUARD_CONFIG_KEY);
    assert.equal(kv.store.get(D1_GUARD_CONFIG_KEY), configBefore);

    // GET surfaces KV READ_ERROR as 503 (no fake green STANDBY)
    kv.failReadKeys.add(D1_GUARD_STATE_KEY);
    const getErr = await d1GuardApi.onRequestGet({
      request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
        headers: { Authorization: `Bearer ${TEST_MASTER_KEY}` },
      }),
      env: env as any,
    } as any);
    assert.equal(getErr.status, 503);
    kv.failReadKeys.delete(D1_GUARD_STATE_KEY);

    const putSrc = fs.readFileSync(path.resolve(process.cwd(), 'functions/api/admin/d1-guard.ts'), 'utf8');
    assert.equal(
      /saveD1KillSwitchState\(env\.D1_GUARD_KV, nextState\);\s*invalidateKillSwitchIsolateCache\(\);/.test(putSrc),
      false,
      'Redundant invalidateKillSwitchIsolateCache() right after saveD1KillSwitchState must be removed'
    );
    assert.equal(putSrc.includes("'AUTO_PENDING_CRON_RECHECK'"), false, 'PUT must not emit the AUTO_PENDING_CRON_RECHECK reason anymore');
    harness.raw.close();
  });

  await step('P2-5 (H3-7): cron /run-now requires CRON_SECRET >= 16 + strict Bearer + SHA-256 digest compare, returns 502 on analytics error; Admin POST & card fail visibly', async () => {
    const kv = new MemoryKVNamespace();
    const runNow = (env: any, headers: Record<string, string>) =>
      cronWorker.fetch(new Request('https://d1-billing-guard-worker.synqpe.workers.dev/run-now', { method: 'POST', headers }), env);

    // Short secret (< 16) -> fail-closed 503 even with the matching secret; /health reports not configured
    const shortEnv = { D1_GUARD_KV: kv as any, CRON_SECRET: 'short_secret' };
    assert.equal((await runNow(shortEnv, { Authorization: 'Bearer short_secret' })).status, 503);
    const shortHealth: any = await (await cronWorker.fetch(new Request('https://d1-billing-guard-worker.synqpe.workers.dev/health'), shortEnv as any)).json();
    assert.equal(shortHealth.cron_secret_configured, false);

    // Strict Bearer parsing
    const env = { D1_GUARD_KV: kv as any, CRON_SECRET: TEST_CRON_SECRET };
    assert.equal((await runNow(env, { Authorization: TEST_CRON_SECRET })).status, 401, 'Raw secret without Bearer scheme must be rejected');
    assert.equal((await runNow(env, { Authorization: `Token ${TEST_CRON_SECRET}` })).status, 401);
    assert.equal((await runNow(env, { Authorization: `Bearer ${TEST_CRON_SECRET}x` })).status, 401);
    assert.equal((await runNow(env, { Authorization: 'Bearer ' })).status, 401);

    // Authorized but analytics token missing in AUTO -> HTTP 502 + success:false (no fake green toast)
    const okAuth = await runNow(env, { Authorization: `bearer ${TEST_CRON_SECRET}` });
    assert.equal(okAuth.status, 502);
    const okAuthJson: any = await okAuth.json();
    assert.equal(okAuthJson.success, false);
    assert.ok(okAuthJson.analyticsError);
    assert.equal((await runNow(env, { 'X-Cron-Secret': TEST_CRON_SECRET })).status, 502);

    const workerSrc = fs.readFileSync(path.resolve(process.cwd(), 'workers/d1-billing-guard-worker.ts'), 'utf8');
    assert.ok(workerSrc.includes("crypto.subtle.digest('SHA-256'"));
    assert.ok(workerSrc.includes('/^Bearer\\s+(.+)$/i'));
    assert.ok(workerSrc.includes('MIN_CRON_SECRET_LENGTH = 16'));

    // Admin POST /api/admin/d1-guard surfaces worker 502 / analyticsError as HTTP 502
    const harness = await createProdSchemaD1Harness();
    const adminEnvBase = {
      DB: harness.db,
      D1_GUARD_KV: kv as any,
      ADMIN_API_KEY: TEST_MASTER_KEY,
      JWT_SECRET: TEST_JWT_SECRET,
      D1_GUARD_WORKER_URL: 'https://d1-billing-guard-worker.synqpe.workers.dev',
    };
    const postRunNow = (env: any) =>
      d1GuardApi.onRequestPost({
        request: new Request('https://admin-universal-mall.pages.dev/api/admin/d1-guard', {
          method: 'POST',
          headers: { Authorization: `Bearer ${TEST_MASTER_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'run_now' }),
        }),
        env,
      } as any);
    const shortPost = await postRunNow({ ...adminEnvBase, D1_GUARD_CRON_SECRET: 'too_short' });
    assert.equal(shortPost.status, 503);
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async (input: any, init?: any) => {
        if (String(input).endsWith('/run-now')) return cronWorker.fetch(new Request(String(input), init), env as any);
        throw new Error(`Unexpected fetch ${String(input)}`);
      }) as any;
      const failedPost = await postRunNow({ ...adminEnvBase, D1_GUARD_CRON_SECRET: TEST_CRON_SECRET });
      assert.equal(failedPost.status, 502);
      const failedJson: any = await failedPost.json();
      assert.equal(failedJson.success, false);
      assert.equal(failedJson.code, 'D1_GUARD_ANALYTICS_ERROR');
      assert.ok(failedJson.state, 'Failure payload still carries state so the card can render last_error');
    } finally {
      globalThis.fetch = originalFetch;
    }
    harness.raw.close();

    // D1BillingGuardCard: loadError disables Save, hides green badge, renders last_error with 6-locale keys
    const cardSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/admin/modules/D1BillingGuardCard.tsx'), 'utf8');
    assert.ok(cardSrc.includes('const [loadError, setLoadError]'));
    assert.ok(cardSrc.includes('disabled={saving || loading || Boolean(loadError)}'));
    assert.ok(cardSrc.includes('{!loading && !forbidden && !loadError && ('));
    assert.ok(cardSrc.includes('state?.last_error'));
    assert.ok(cardSrc.includes('max={31}'));
    for (const key of ['loadErrorBanner', 'lastCheckErrorLabel', 'saveDisabledOnLoadError']) {
      assert.ok(cardSrc.includes(`t('d1Guard.${key}')`), `Card must use d1Guard.${key}`);
    }
    const localesDir = path.resolve(process.cwd(), 'src/locales');
    for (const loc of ['vi', 'en', 'zh', 'lo', 'th', 'ru']) {
      const json = JSON.parse(fs.readFileSync(path.join(localesDir, `${loc}.json`), 'utf8'));
      for (const key of ['loadErrorBanner', 'lastCheckErrorLabel', 'saveDisabledOnLoadError']) {
        assert.ok(String(json.d1Guard?.[key] || '').trim(), `${loc}.json missing d1Guard.${key}`);
      }
    }
  });

  console.log(`=== Suite #68 COMPLETE: ${passed}/11 passed ===`);
}

main().catch((err) => {
  console.error('[Suite #68 FAILED]', err);
  process.exit(1);
});
