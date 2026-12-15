import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATALOG_EPOCH_SETTING_KEY,
  bumpCatalogEpoch,
  bumpCatalogEpochCoalesced,
  checkAnyProductStockDepleted,
  getCatalogEpoch,
  invalidateCatalogEdgeCache,
  isOrderCheckoutPath,
  resetCatalogEpochMicroCacheForTests,
  resetOrderEpochCoalesceStateForTests,
  shouldBumpCatalogEpoch,
} from '../../functions/services/cache_service';
import {
  getPublicReadDb,
  isReadReplicaSessionAvailable,
  resolveCanonicalDbKey,
  resolvePrimaryDb,
} from '../../functions/services/d1_read_replica_service';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { createSignedToken } from '../../functions/services/auth_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { settleDirectGatewayOrders } from '../../functions/services/seller_gateway_shared';
import { onRequestPost as verifySepayPost } from '../../functions/api/seller-orders/multi/[id]/verify-sepay';
import {
  onRequestGet as syncLiteGet,
  resetSyncLiteInFlightForTests,
} from '../../functions/api/sync-lite';
import { onRequestGet as homepageSectionsGet } from '../../functions/api/homepage-sections';
import { onRequestGet as gamesGet } from '../../functions/api/games';
import { onRequestGet as metricsSyncedGet } from '../../functions/api/metrics/synced';
import { getOrRefreshSnapshot } from '../../functions/services/snapshotService';
import { logAdminAudit } from '../../functions/services/d1_service';
import {
  computeJitteredIntervalMs,
  createAdaptivePollerGate,
  parseRetryAfterMs,
  resetSharedPollerGatesForTest,
} from '../../src/utils/pollerBackoff';

let passed = 0;

async function step(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  ✅ [${passed}] ${name}`);
  } catch (err: any) {
    console.error(`  ❌ [FAIL] ${name}:`, err?.stack || err);
    throw err;
  }
}

function createCountingMockDb(options: { auditInsertDelayMs?: number } = {}) {
  const settingsMap = new Map<string, string>();
  settingsMap.set(CATALOG_EPOCH_SETTING_KEY, 'ep_init_1');

  const counts = {
    epochReads: 0,
    epochWrites: 0,
    sessionWrites: 0,
    settingsBatchReads: 0,
    storeProductsReads: 0,
    tombstonesReads: 0,
    homepageSectionsReads: 0,
    snapshotReads: 0,
    gamesTotalCountReads: 0,
    gamesListReads: 0,
    schemaMigrationsReads: 0,
    securityLogInserts: 0,
    withSessionCalls: 0,
    withSessionConstraints: [] as string[],
  };

  const makeAdapter = (isReplicaSession = false) => ({
    prepare(sql: string) {
      let bound: any[] = [];
      const s = sql.replace(/\s+/g, ' ').trim();
      return {
        bind(...args: any[]) {
          bound = args;
          return this;
        },
        async first() {
          if (s.includes('FROM system_settings WHERE key = ?')) {
            const key = String(bound[0] || '');
            if (key === CATALOG_EPOCH_SETTING_KEY) {
              counts.epochReads += 1;
              await new Promise((r) => setTimeout(r, 8));
            }
            const val = settingsMap.get(key);
            return val !== undefined ? { value: val } : null;
          }
          if (s.includes("FROM system_settings WHERE key = 'homepage_sections'")) {
            counts.homepageSectionsReads += 1;
            await new Promise((r) => setTimeout(r, 12));
            return {
              value: JSON.stringify([{ id: 'hero', enabled: true }]),
              updated_at: '2026-12-13T00:00:00Z',
            };
          }
          if (s.includes('FROM system_snapshots WHERE id = ?')) {
            counts.snapshotReads += 1;
            await new Promise((r) => setTimeout(r, 12));
            return {
              payload: JSON.stringify({
                generatedAt: Date.now(),
                updated_at: Date.now(),
                serverTime: Date.now(),
                products: {
                  sp_hot_1: { sold: 12, stock: 25 },
                },
                giveaways: {},
                stats: { totalMasterCopies: 1000 },
              }),
              updated_at: Date.now(),
            };
          }
          if (s.includes('SELECT COUNT(*) as cnt FROM games')) {
            return { cnt: 50 };
          }
          if (s.includes('SELECT COUNT(*) as total FROM games')) {
            counts.gamesTotalCountReads += 1;
            await new Promise((r) => setTimeout(r, 12));
            return { total: 1 };
          }
          return null;
        },
        async all() {
          if (s.includes('FROM system_settings WHERE key IN')) {
            counts.settingsBatchReads += 1;
            await new Promise((r) => setTimeout(r, 15));
            return { results: [] };
          }
          if (s.includes('FROM deleted_records_history')) {
            counts.tombstonesReads += 1;
            return { results: [] };
          }
          if (s.includes('FROM store_products')) {
            counts.storeProductsReads += 1;
            await new Promise((r) => setTimeout(r, 15));
            return {
              results: [
                {
                  id: 'sp_hot_1',
                  title: 'High Traffic Product',
                  current_price: 50000,
                  is_active: 1,
                  product_type: 'digital',
                  stock_quantity: 25,
                },
              ],
            };
          }
          if (s.includes('FROM seller_products')) {
            return { results: [] };
          }
          if (s.includes('FROM schema_migrations')) {
            counts.schemaMigrationsReads += 1;
            return { results: [] };
          }
          if (s.includes('SELECT DISTINCT category FROM games')) {
            return { results: [{ category: 'RPG' }] };
          }
          if (s.includes('FROM games') && s.includes('LIMIT ? OFFSET ?')) {
            counts.gamesListReads += 1;
            await new Promise((r) => setTimeout(r, 15));
            return {
              results: [
                {
                  id: 'game_hot_1',
                  name: 'Test RPG',
                  slug: 'test-rpg',
                  publisher: 'Pub',
                  category: 'RPG',
                  platform: 'Android',
                  rating: 4.9,
                  icon_url: '/game_icons/test-rpg.webp',
                  active_codes_count: 5,
                  total_codes_count: 5,
                  last_code_at: '2026-12-01T00:00:00Z',
                  is_hot: 1,
                  is_new: 1,
                  is_featured: 1,
                },
              ],
            };
          }
          return { results: [] };
        },
        async run() {
          if (s.includes('INSERT INTO system_settings') && bound[0] === CATALOG_EPOCH_SETTING_KEY) {
            if (isReplicaSession) {
              counts.sessionWrites += 1;
            }
            counts.epochWrites += 1;
            settingsMap.set(CATALOG_EPOCH_SETTING_KEY, String(bound[1]));
            return { success: true, meta: { changes: 1 } };
          }
          if (s.includes('INSERT INTO security_logs')) {
            if (options.auditInsertDelayMs && options.auditInsertDelayMs > 0) {
              await new Promise((r) => setTimeout(r, options.auditInsertDelayMs));
            }
            counts.securityLogInserts += 1;
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
    },
    withSession(constraint: string) {
      counts.withSessionCalls += 1;
      counts.withSessionConstraints.push(constraint);
      return makeAdapter(true);
    },
  });

  const db = makeAdapter(false) as any;
  return { db, settingsMap, counts };
}

async function main(): Promise<void> {
  console.log('=== Suite #83: High-Traffic Resilience (Pha 1 Vertical Slice + Full Verification) ===');

  await step('Single-Flight Coalescing on /api/sync-lite: 100 concurrent cache-miss requests emit only 1 D1 query batch', async () => {
    const { db, counts } = createCountingMockDb();
    resetCatalogEpochMicroCacheForTests(db);
    resetSyncLiteInFlightForTests(db);
    (globalThis as any).__wcg_sync_lite_cache = null;

    const results = await Promise.all(
      Array.from({ length: 100 }, () =>
        syncLiteGet({
          request: new Request('https://universal-mall-shop.pages.dev/api/sync-lite'),
          env: { DB: db },
          waitUntil: () => {},
        } as any)
      )
    );

    assert.equal(results.length, 100);
    for (const res of results) {
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('CDN-Cache-Control'), 'no-store');
      const json: any = await res.json();
      assert.equal(json.success, true);
      assert.equal(json.storeProducts?.[0]?.id, 'sp_hot_1');
    }

    assert.equal(counts.settingsBatchReads, 1, `Expected 1 settings batch read, got ${counts.settingsBatchReads}`);
    assert.equal(counts.storeProductsReads, 1, `Expected 1 store_products read, got ${counts.storeProductsReads}`);
    assert.equal(counts.tombstonesReads, 1, `Expected 1 tombstones read, got ${counts.tombstonesReads}`);
    const coalescedCount = results.filter((r) => r.headers.get('X-Single-Flight') === 'COALESCED').length;
    assert.equal(coalescedCount, 99, `Expected 99 coalesced responses, got ${coalescedCount}`);
  });

  await step('Isolate Micro-TTL Epoch (3s): 50 calls within 3s hit D1 once; expires after 3s; bumpCatalogEpoch clears immediately', async () => {
    const { db, settingsMap, counts } = createCountingMockDb();
    resetCatalogEpochMicroCacheForTests(db);

    const prevCaches = (globalThis as any).caches;
    (globalThis as any).caches = { default: { match: async () => null, put: async () => {} } };
    try {
      const readDb = getPublicReadDb({ DB: db });
      assert.equal(resolveCanonicalDbKey(readDb), db);

      const batch50 = await Promise.all(
        Array.from({ length: 50 }, () => getCatalogEpoch(readDb, { microTtlMs: 3_000, nowMs: 1_000_000 }))
      );
      assert.ok(batch50.every((e) => e === 'ep_init_1'));
      assert.equal(counts.epochReads, 1);

      const cachedWithinWindow = await getCatalogEpoch(readDb, { microTtlMs: 3_000, nowMs: 1_002_500 });
      assert.equal(cachedWithinWindow, 'ep_init_1');
      assert.equal(counts.epochReads, 1);

      settingsMap.set(CATALOG_EPOCH_SETTING_KEY, 'ep_external_2');
      const afterExpire = await getCatalogEpoch(readDb, { microTtlMs: 3_000, nowMs: 1_003_500 });
      assert.equal(afterExpire, 'ep_external_2');
      assert.equal(counts.epochReads, 2);

      const bumpedEpoch = await bumpCatalogEpoch(db, '/api/products');
      const immediateAfterBump = await getCatalogEpoch(readDb, { microTtlMs: 3_000, nowMs: 1_003_600 });
      assert.equal(immediateAfterBump, bumpedEpoch);
    } finally {
      if (prevCaches === undefined) {
        delete (globalThis as any).caches;
      } else {
        (globalThis as any).caches = prevCaches;
      }
    }
  });

  await step('Order-Epoch Debounce (15s when stock > 0) vs immediate bump on stock === 0 (X-Stock-Depleted: 1) & Admin edit', async () => {
    const { db, counts } = createCountingMockDb();
    resetOrderEpochCoalesceStateForTests(db);

    assert.equal(isOrderCheckoutPath('/api/orders/create', 'POST'), true);
    assert.equal(isOrderCheckoutPath('/api/seller-orders', 'POST'), true);
    assert.equal(isOrderCheckoutPath('/api/seller-orders/multi', 'POST'), true);
    assert.equal(isOrderCheckoutPath('/api/seller-orders/ord_1/pay-core', 'POST'), true);
    assert.equal(isOrderCheckoutPath('/api/admin/products', 'PUT'), false);
    assert.equal(isOrderCheckoutPath('/api/seller-orders/so_1/resolve-report', 'POST'), false);

    const first = await bumpCatalogEpochCoalesced(db, '/api/orders/create', { nowMs: 2_000_000 });
    assert.equal(first.bumped, true);
    assert.equal(first.coalesced, false);
    assert.equal(counts.epochWrites, 1);

    for (let i = 1; i <= 4; i += 1) {
      const coalesced = await bumpCatalogEpochCoalesced(db, '/api/seller-orders', { nowMs: 2_000_000 + i * 2_000 });
      assert.equal(coalesced.bumped, false);
      assert.equal(coalesced.coalesced, true);
      assert.equal(coalesced.epoch, first.epoch);
    }
    assert.equal(counts.epochWrites, 1);

    const depleted = await bumpCatalogEpochCoalesced(db, '/api/orders/create', {
      forceImmediate: true,
      nowMs: 2_005_000,
    });
    assert.equal(depleted.bumped, true);
    assert.equal(depleted.coalesced, false);
    assert.notEqual(depleted.epoch, first.epoch);
    assert.equal(counts.epochWrites, 2);

    const adminEpoch = await invalidateCatalogEdgeCache(
      { waitUntil: () => {} } as any,
      new Request('https://admin-universal-mall.pages.dev/api/products/sp_1', { method: 'PUT' }),
      { DB: db }
    );
    assert.notEqual(adminEpoch, depleted.epoch);
    assert.equal(counts.epochWrites, 3);
  });

  await step('D1 Read Replication getPublicReadDb enforces first-unconstrained and cleanly falls back on mock/node:sqlite', () => {
    const { db, counts } = createCountingMockDb();
    assert.equal(isReadReplicaSessionAvailable(db), true);
    const sessionDb = getPublicReadDb({ DB: db });
    assert.ok(sessionDb && typeof sessionDb.prepare === 'function');
    assert.equal(counts.withSessionCalls, 1);
    assert.deepEqual(counts.withSessionConstraints, ['first-unconstrained']);
    assert.equal(resolveCanonicalDbKey(sessionDb), db);

    const plainMockDb = { prepare: () => ({ bind: () => ({ first: async () => null }) }) } as any;
    assert.equal(isReadReplicaSessionAvailable(plainMockDb), false);
    assert.equal(getPublicReadDb({ DB: plainMockDb }), plainMockDb);
    assert.equal(getPublicReadDb({ DB: null }), null);

    // Ensure transactional routes never call getPublicReadDb
    const createSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/orders/create.ts'), 'utf8');
    const sellerOrdersSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller-orders/index.ts'), 'utf8');
    assert.equal(createSrc.includes('getPublicReadDb'), false);
    assert.equal(sellerOrdersSrc.includes('getPublicReadDb'), false);
  });

  await step('Single-Flight + Read Replica on /api/homepage-sections, snapshotService, and /api/metrics/synced', async () => {
    const { db, counts } = createCountingMockDb();
    resetCatalogEpochMicroCacheForTests(db);
    (globalThis as any).__wcg_metrics_snapshot = null;
    (globalThis as any).__wcg_metrics_snapshot_syncing = false;

    const sectionResponses = await Promise.all(
      Array.from({ length: 40 }, () =>
        homepageSectionsGet({
          request: new Request('https://universal-mall-shop.pages.dev/api/homepage-sections'),
          env: { DB: db },
          waitUntil: () => {},
        } as any)
      )
    );
    assert.equal(sectionResponses.length, 40);
    for (const res of sectionResponses) {
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('CDN-Cache-Control'), 'no-store');
    }
    assert.equal(counts.homepageSectionsReads, 1, `Expected 1 homepage_sections D1 read, got ${counts.homepageSectionsReads}`);
    assert.equal(sectionResponses.filter((r) => r.headers.get('X-Single-Flight') === 'COALESCED').length, 39);
    assert.ok(counts.withSessionConstraints.includes('first-unconstrained'));

    // 304 conditional check does not touch homepage_sections row
    const etag = sectionResponses[0].headers.get('ETag') || '';
    assert.ok(etag.length > 0);
    const notModifiedRes = await homepageSectionsGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/homepage-sections', {
        headers: { 'If-None-Match': etag },
      }),
      env: { DB: db },
      waitUntil: () => {},
    } as any);
    assert.equal(notModifiedRes.status, 304);
    assert.equal(counts.homepageSectionsReads, 1);

    // Concurrent snapshot fetches coalesce and never call ensureSchemaUpgrades on read path
    const snapBatch = await Promise.all(
      Array.from({ length: 25 }, () => getOrRefreshSnapshot({ DB: db }))
    );
    assert.equal(snapBatch.length, 25);
    assert.equal(counts.snapshotReads, 1, `Expected 1 snapshot read, got ${counts.snapshotReads}`);
    assert.equal(counts.schemaMigrationsReads, 0, 'Read path must not trigger ensureSchemaUpgrades');

    const metricsRes = await metricsSyncedGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/metrics/synced'),
      env: { DB: db },
      waitUntil: () => {},
    } as any);
    assert.equal(metricsRes.status, 200);
    assert.ok(metricsRes.headers.get('Cache-Control')?.includes('s-maxage=5'));
  });

  await step('Single-Flight + Read Replica on /api/games paginated SQL and login schema guard removal', async () => {
    const { db, counts } = createCountingMockDb();
    const goneRes = await gamesGet({
      request: new Request('https://universal-mall-shop.pages.dev/api/games?page=1&limit=5'),
      env: { DB: db },
      waitUntil: () => {},
    } as any);
    assert.equal(goneRes.status, 410);
    const goneBody: any = await goneRes.json();
    assert.equal(goneBody.code, 'LEGACY_GAME_PORTAL_DISABLED');

    const responses = await Promise.all(
      Array.from({ length: 30 }, () =>
        gamesGet({
          request: new Request('https://universal-mall-shop.pages.dev/api/games?page=1&limit=5'),
          env: { DB: db, ENABLE_LEGACY_GAME_PORTAL: 'true' },
          waitUntil: () => {},
        } as any)
      )
    );
    assert.equal(responses.length, 30);
    for (const res of responses) {
      assert.equal(res.status, 200);
      const body: any = await res.json();
      assert.equal(body.success, true);
      assert.equal(body.games?.[0]?.slug, 'test-rpg');
    }
    assert.equal(counts.gamesTotalCountReads, 1, `Expected 1 COUNT(*) query, got ${counts.gamesTotalCountReads}`);
    assert.equal(counts.gamesListReads, 1, `Expected 1 paginated games list query, got ${counts.gamesListReads}`);
    assert.equal(responses.filter((r) => r.headers.get('X-Single-Flight') === 'COALESCED').length, 29);
    assert.ok(counts.withSessionConstraints.includes('first-unconstrained'));

    const loginSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/auth/login.ts'), 'utf8');
    assert.equal(loginSrc.includes('ensureSchemaUpgrades'), false, 'login.ts hot path must not call ensureSchemaUpgrades');
    assert.ok(loginSrc.includes('verifyPasswordPBKDF2'), 'login.ts must retain PBKDF2 100k verification');
    assert.ok(loginSrc.includes('ip_rate_limits'), 'login.ts must keep dual-axis rate limit before DB lookup');
  });

  await step('Checkout X-Stock-Depleted hook bypasses 15s order-epoch debounce immediately', async () => {
    const { db, counts } = createCountingMockDb();
    resetOrderEpochCoalesceStateForTests(db);
    resetCatalogEpochMicroCacheForTests(db);

    const epoch1 = await invalidateCatalogEdgeCache(
      { waitUntil: () => {} } as any,
      new Request('https://universal-mall-shop.pages.dev/api/orders/create', { method: 'POST' }),
      { DB: db },
      [],
      { coalesceCooldownMs: 15_000, forceImmediate: false }
    );
    const epoch2 = await invalidateCatalogEdgeCache(
      { waitUntil: () => {} } as any,
      new Request('https://universal-mall-shop.pages.dev/api/seller-orders', { method: 'POST' }),
      { DB: db },
      [],
      { coalesceCooldownMs: 15_000, forceImmediate: false }
    );
    assert.equal(epoch2, epoch1);
    assert.equal(counts.epochWrites, 1);

    const epoch3 = await invalidateCatalogEdgeCache(
      { waitUntil: () => {} } as any,
      new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/so_1/pay-core', { method: 'POST' }),
      { DB: db },
      [],
      { coalesceCooldownMs: 15_000, forceImmediate: true }
    );
    assert.notEqual(epoch3, epoch1);
    assert.equal(counts.epochWrites, 2);

    const workerSrc = fs.readFileSync(path.join(process.cwd(), 'functions/_worker.ts'), 'utf8');
    const createSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/orders/create.ts'), 'utf8');
    const sellerOrderSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller-orders/index.ts'), 'utf8');
    const payCoreSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller-orders/multi/[id]/pay-core.ts'), 'utf8');
    assert.ok(workerSrc.includes("res.headers.get('X-Stock-Depleted') === '1'"));
    assert.ok(createSrc.includes("'X-Stock-Depleted'"));
    assert.ok(sellerOrderSrc.includes("'X-Stock-Depleted'"));
    assert.ok(payCoreSrc.includes("'X-Stock-Depleted'"));
    assert.equal(payCoreSrc.includes('getPublicReadDb'), false);
  });

  await step('logAdminAudit offloads INFO writes via ctx.waitUntil while awaiting WARN/CRITICAL synchronously', async () => {
    const { db, counts } = createCountingMockDb({ auditInsertDelayMs: 25 });
    const waitUntilTasks: Promise<any>[] = [];
    const ctx = { waitUntil: (p: Promise<any>) => { waitUntilTasks.push(p); } };

    await logAdminAudit(db, { action: 'AUDIT_INFO_TEST', severity: 'INFO' }, ctx);
    assert.equal(waitUntilTasks.length, 1, 'INFO audit log should schedule via waitUntil');
    assert.equal(counts.securityLogInserts, 0, 'INFO audit log should not block caller synchronously');
    await Promise.all(waitUntilTasks);
    assert.equal(counts.securityLogInserts, 1);

    await logAdminAudit(db, { action: 'AUDIT_WARN_TEST', severity: 'WARN' }, ctx);
    assert.equal(waitUntilTasks.length, 1, 'WARN audit log must not defer to waitUntil');
    assert.equal(counts.securityLogInserts, 2, 'WARN audit log must complete synchronously before returning');

    await logAdminAudit(db, { action: 'AUDIT_CRIT_TEST', severity: 'CRITICAL' }, ctx);
    assert.equal(waitUntilTasks.length, 1, 'CRITICAL audit log must not defer to waitUntil');
    assert.equal(counts.securityLogInserts, 3, 'CRITICAL audit log must complete synchronously before returning');
  });

  await step('Adaptive Poller Backoff (jitter, cross-tab storage, focus cooldown, 429/503 Retry-After) & QR 3.5s preserved', async () => {
    const mockStorage = new Map<string, string>();
    const prevLocalStorage = (globalThis as any).localStorage;
    (globalThis as any).localStorage = {
      getItem: (k: string) => mockStorage.get(k) ?? null,
      setItem: (k: string, v: string) => { mockStorage.set(k, v); },
      removeItem: (k: string) => { mockStorage.delete(k); },
    };

    try {
      resetSharedPollerGatesForTest();
      assert.equal(computeJitteredIntervalMs(100_000, 0.15, () => 0), 85_000);
      assert.equal(computeJitteredIntervalMs(100_000, 0.15, () => 0.5), 100_000);
      assert.equal(computeJitteredIntervalMs(100_000, 0.15, () => 1), 115_000);
      assert.equal(parseRetryAfterMs('45'), 45_000);
      assert.equal(parseRetryAfterMs('2026-12-15T12:00:30.000Z', Date.parse('2026-12-15T12:00:00.000Z')), 30_000);

      const tab1 = createAdaptivePollerGate({ key: 'test_sync', baseIntervalMs: 60_000, focusCooldownMs: 25_000 });
      const tab2 = createAdaptivePollerGate({ key: 'test_sync', baseIntervalMs: 60_000, focusCooldownMs: 25_000 });

      assert.equal(tab1.canRun({ nowMs: 1_000, isFocusEvent: true }), true);
      tab1.markRun(1_000);
      assert.equal(tab1.canRun({ nowMs: 10_000, isFocusEvent: true }), false);
      assert.equal(tab2.canRun({ nowMs: 10_000, isFocusEvent: true }), false, 'Sibling tab must respect focus cooldown via shared state');
      assert.equal(tab2.canRun({ nowMs: 27_000, isFocusEvent: true }), true);

      const d1 = tab1.recordBackoff(
        { status: 429, headers: new Headers({ 'Retry-After': '180' }) },
        30_000
      );
      assert.equal(d1, 180_000);
      assert.equal(tab1.canRun({ nowMs: 100_000 }), false);
      assert.equal(tab2.canRun({ nowMs: 100_000 }), false, 'Sibling tab must pause during 429 Retry-After window');

      const d2 = tab1.recordBackoff({ status: 503, headers: new Headers() }, 215_000);
      assert.equal(d2, 240_000); // 60s * 2^2 = 240s exponential backoff
      const d3 = tab1.recordBackoff({ status: 503, headers: new Headers() }, 460_000);
      assert.equal(d3, 480_000);
      const d4 = tab1.recordBackoff({ status: 503, headers: new Headers() }, 950_000);
      assert.equal(d4, 600_000); // capped at 10m (600,000 ms)

      tab1.recordSuccess(1_600_000);
      assert.equal(tab1.getState().consecutiveBackoffs, 0);
      assert.equal(tab1.canRun({ nowMs: 1_665_000 }), true);
      tab1.dispose();
      tab2.dispose();
    } finally {
      if (prevLocalStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = prevLocalStorage;
      }
    }

    const bootstrapSrc = fs.readFileSync(path.join(process.cwd(), 'src/hooks/useAppDataBootstrap.ts'), 'utf8');
    const dataSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/dataService.ts'), 'utf8');
    const secSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/homepageSectionsService.ts'), 'utf8');
    const mktSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src/services/marketingService.ts'), 'utf8');
    const cartSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/cart/CartDrawerModal.tsx'), 'utf8');

    assert.equal(bootstrapSrc.includes('setTimeout(syncUser, 2000)'), false);
    assert.ok(bootstrapSrc.includes('getActivePlatformWalletEnabled()'));
    assert.ok(bootstrapSrc.includes('balancePollerGate'));
    assert.ok(dataSvcSrc.includes("'If-None-Match'") && dataSvcSrc.includes('resLite.status === 304') && dataSvcSrc.includes('syncLitePollerGate'));
    assert.ok(secSvcSrc.includes('homepageSectionsPollerGate'));
    assert.ok(mktSvcSrc.includes('marketingPollerGate'));
    assert.ok(cartSrc.includes('setInterval(pollStatus, 3500)'), 'Active 3.5s QR payment poller must remain untouched');
  });

  await step('Seller WebP pre-compression (<= 350 KB + fallback) & modular line budget invariants', () => {
    const compressorSrc = fs.readFileSync(path.join(process.cwd(), 'src/utils/imageCompressor.ts'), 'utf8');
    const uploaderSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/seller/SellerProductGalleryUploader.tsx'), 'utf8');
    assert.ok(compressorSrc.includes('maxBytes?: number'));
    assert.ok(compressorSrc.includes("format === 'image/webp'") && compressorSrc.includes("canvas.toDataURL('image/jpeg'"));
    assert.ok(uploaderSrc.includes('maxBytes: 350 * 1024') && uploaderSrc.includes("format: 'image/webp'"));
    assert.ok(uploaderSrc.includes('readAsDataURL'), 'Gallery uploader must have FileReader fallback if canvas compression throws');

    const workerLines = fs.readFileSync(path.join(process.cwd(), 'functions/_worker.ts'), 'utf8').split(/\r?\n/).length;
    const appLines = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf8').split(/\r?\n/).length;
    assert.ok(workerLines <= 3600, `functions/_worker.ts line budget exceeded: ${workerLines}`);
    assert.ok(appLines <= 1500, `src/App.tsx line budget exceeded: ${appLines}`);
  });

  await step('checkAnyProductStockDepleted (real D1 schema) covers AUTO_VAULT, physical, MANUAL_SERVICE (no false-positive), & Affiliate origin', async () => {
    const { db, raw } = createProdSchemaD1Harness();
    try {
      raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status) VALUES ('m_sup_83', 'sup83@example.com', 'Sup 83', 'hash', 'seller', 'active')`
        )
        .run();
      raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status) VALUES ('m_res_83', 'res83@example.com', 'Res 83', 'hash', 'seller', 'active')`
        )
        .run();
      raw
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_sup_83', 'm_sup_83', 'Sup Shop 83', 'sup-shop-83', 'ACTIVE')`
        )
        .run();
      raw
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_res_83', 'm_res_83', 'Res Shop 83', 'res-shop-83', 'ACTIVE')`
        )
        .run();

      const insertProd = raw.prepare(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, stock_quantity, is_affiliate, origin_seller_id, origin_product_id, status
        ) VALUES (?, ?, 'universal-digital', ?, '/img.webp', 10000, ?, ?, ?, ?, ?, ?, 'APPROVED')
      `);
      insertProd.run('sp_auto_83', 'sel_sup_83', 'Auto Key', 'digital', 'AUTO_VAULT', 0, 0, null, null);
      insertProd.run('sp_phys_83', 'sel_sup_83', 'Phys Box', 'physical', 'SHIPPING', 2, 0, null, null);
      insertProd.run('sp_manual_83', 'sel_sup_83', 'Manual Service', 'digital', 'MANUAL_SERVICE', 5, 0, null, null);
      insertProd.run('sp_orig_aff_83', 'sel_sup_83', 'Orig Vault', 'digital', 'AUTO_VAULT', 0, 0, null, null);
      insertProd.run('sp_res_aff_83', 'sel_res_83', 'Resell Vault', 'digital', 'AUTO_VAULT', 0, 1, 'sel_sup_83', 'sp_orig_aff_83');
      insertProd.run('sp_orig_man_83', 'sel_sup_83', 'Orig Manual', 'digital', 'MANUAL_SERVICE', 3, 0, null, null);
      insertProd.run('sp_res_man_83', 'sel_res_83', 'Resell Manual', 'digital', 'MANUAL_SERVICE', 0, 1, 'sel_sup_83', 'sp_orig_man_83');

      const insertCode = raw.prepare(`
        INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES (?, 'sel_sup_83', ?, 'enc_x', ?)
      `);
      insertCode.run('sc_auto_1', 'sp_auto_83', 'IN_STOCK');
      insertCode.run('sc_auto_2', 'sp_auto_83', 'IN_STOCK');
      insertCode.run('sc_orig_aff_1', 'sp_orig_aff_83', 'IN_STOCK');

      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_auto_83']), false);
      raw.prepare("UPDATE seller_codes SET status = 'RESERVED' WHERE id = 'sc_auto_1'").run();
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_auto_83']), false);
      raw.prepare("UPDATE seller_codes SET status = 'RESERVED' WHERE id = 'sc_auto_2'").run();
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_auto_83']), true);

      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_phys_83']), false);
      raw.prepare("UPDATE seller_products SET stock_quantity = 0 WHERE id = 'sp_phys_83'").run();
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_phys_83']), true);

      // MANUAL_SERVICE has 0 rows in seller_codes and tracks stock_quantity: must NOT false-positive!
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_manual_83']), false);
      raw.prepare("UPDATE seller_products SET stock_quantity = 0 WHERE id = 'sp_manual_83'").run();
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_manual_83']), true);

      // Affiliate checks origin product inventory (AUTO_VAULT + MANUAL_SERVICE)
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_res_aff_83']), false);
      raw.prepare("UPDATE seller_codes SET status = 'SOLD' WHERE id = 'sc_orig_aff_1'").run();
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_res_aff_83']), true);

      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_res_man_83']), false);
      raw.prepare("UPDATE seller_products SET stock_quantity = 0 WHERE id = 'sp_orig_man_83'").run();
      assert.equal(await checkAnyProductStockDepleted(db as any, ['sp_res_man_83']), true);
    } finally {
      raw.close();
    }
  });

  await step('Wallet OFF flows: Affiliate settlement forces immediate epoch bump on last IN_STOCK code, & verify-sepay matched=false emits X-Epoch-Skip=1', async () => {
    assert.equal(isOrderCheckoutPath('/api/seller-orders/multi/ord_1/pay-core', 'POST'), true);
    assert.equal(isOrderCheckoutPath('/api/seller-orders/multi/ord_1/verify-sepay', 'POST'), true);
    assert.equal(shouldBumpCatalogEpoch('/api/seller-orders/multi/ord_1/gateway-init', 'POST'), false);
    assert.equal(shouldBumpCatalogEpoch('/api/seller-orders/multi/ord_1/verify-sepay', 'POST'), true);

    const { db, raw } = createProdSchemaD1Harness();
    let epochWrites = 0;
    const trackedDb: any = {
      prepare(sql: string) {
        const stmt = db.prepare(sql);
        const isEpochWrite = sql.includes('INSERT INTO system_settings');
        return {
          ...stmt,
          bind(...args: any[]) {
            const bound = stmt.bind(...args);
            return {
              ...bound,
              async run() {
                if (isEpochWrite && String(args[0] || '') === CATALOG_EPOCH_SETTING_KEY) {
                  epochWrites += 1;
                }
                return bound.run();
              },
            };
          },
        };
      },
      batch: (stmts: any[]) => db.batch(stmts),
      exec: (sql: string) => db.exec(sql),
    };

    try {
      resetOrderEpochCoalesceStateForTests(trackedDb);
      resetCatalogEpochMicroCacheForTests(trackedDb);

      const jwtSecret = 'test_jwt_secret_suite_83_0123456789abcdef';
      const codeKey = 'test_code_key_suite_83_0123456789abcdef';
      const buyerToken = await createSignedToken('m_buyer_83', jwtSecret);
      const futureIso = new Date(Date.now() + 15 * 60_000).toISOString();

      raw
        .prepare(
          `INSERT INTO system_settings (key, value) VALUES ('wcg_marketplace_config_v1', ?)`
        )
        .run(JSON.stringify({ platform_wallet_enabled: false, affiliate_direct_settlement_enabled: true }));
      raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status, session_token) VALUES ('m_buyer_83', 'buyer83@example.com', 'Buyer 83', 'hash', 'customer', 'active', ?)`
        )
        .run(buyerToken);
      raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status) VALUES ('m_s_a83', 'sa83@example.com', 'Seller A', 'hash', 'seller', 'active')`
        )
        .run();
      raw
        .prepare(
          `INSERT INTO members (id, email, full_name, password_hash, role, status) VALUES ('m_s_b83', 'sb83@example.com', 'Seller B', 'hash', 'seller', 'active')`
        )
        .run();
      raw
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_sup_direct', 'm_s_a83', 'Sup Direct', 'sup-direct-83', 'ACTIVE')`
        )
        .run();
      raw
        .prepare(
          `INSERT INTO sellers (id, owner_member_id, name, slug, status) VALUES ('sel_res_direct', 'm_s_b83', 'Res Direct', 'res-direct-83', 'ACTIVE')`
        )
        .run();
      raw
        .prepare(`
          INSERT INTO seller_affiliate_partnerships (
            id, supplier_seller_id, reseller_seller_id, status, api_key_hash, api_key_prefix, settlement_mode
          ) VALUES ('part_83', 'sel_sup_direct', 'sel_res_direct', 'ACTIVE', 'hash_83', 'wcg_shop_83', 'SUPPLIER_DIRECT')
        `)
        .run();
      raw
        .prepare(`
          INSERT INTO seller_products (
            id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, stock_quantity, is_affiliate, origin_seller_id, origin_product_id, status
          ) VALUES ('sp_sup_last_83', 'sel_sup_direct', 'universal-digital', 'Sup Last Key', '/a.webp', 50000, 'digital', 'AUTO_VAULT', 0, 0, NULL, NULL, 'APPROVED')
        `)
        .run();
      raw
        .prepare(`
          INSERT INTO seller_products (
            id, seller_id, game_slug, name, cover_url, price_core, product_type, fulfillment_mode, stock_quantity, is_affiliate, origin_seller_id, origin_product_id, resell_commission_pct, status
          ) VALUES ('sp_res_last_83', 'sel_res_direct', 'universal-digital', 'Res Last Key', '/b.webp', 60000, 'digital', 'AUTO_VAULT', 0, 1, 'sel_sup_direct', 'sp_sup_last_83', 10, 'APPROVED')
        `)
        .run();

      const encryptedLastCode = await encryptCode('LAST-KEY-SUITE-83', codeKey);
      raw
        .prepare(`
          INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status) VALUES ('sc_last_83', 'sel_sup_direct', 'sp_sup_last_83', ?, 'IN_STOCK')
        `)
        .run(encryptedLastCode);

      raw
        .prepare(`
          INSERT INTO seller_parent_orders (
            id, parent_order_code, buyer_member_id, total_amount, payment_method, payment_channel, status, expires_at
          ) VALUES ('spo_83', 'SPO83', 'm_buyer_83', 60000, 'MOMO_DIRECT', 'DIRECT_MOMO', 'PENDING_PAYMENT', ?)
        `)
        .run(futureIso);
      raw
        .prepare(`
          INSERT INTO seller_orders (
            id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, parent_order_id, payment_method, payment_channel, product_type, supplier_seller_id, is_affiliate_order, gateway_payee_seller_id, affiliate_settlement_mode, affiliate_partnership_id, shop_qr_group_code, expires_at
          ) VALUES ('so_aff_83', 'SO83AFF', 'm_buyer_83', 'sel_res_direct', 'sp_res_last_83', 'Res Last Key', 60000, 'PENDING_PAYMENT', 'spo_83', 'MOMO_DIRECT', 'DIRECT_MOMO', 'digital', 'sel_sup_direct', 1, 'sel_sup_direct', 'SUPPLIER_DIRECT', 'part_83', 'SHOP83', ?)
        `)
        .run(futureIso);

      // 1) Window starts with initial checkout bump (epochWrites = 1)
      await bumpCatalogEpochCoalesced(trackedDb, '/api/seller-orders/multi', { cooldownMs: 15_000 });
      assert.equal(epochWrites, 1);

      // 2) verify-sepay polling when seller has no API token (matched=false) MUST emit X-Epoch-Skip: 1 and 0 D1 writes
      const pollRes = await verifySepayPost({
        params: { id: 'spo_83' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/spo_83/verify-sepay', {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerToken}` },
        }),
        env: { DB: trackedDb, JWT_SECRET: jwtSecret, MARKETPLACE_CODE_KEY: codeKey },
      } as any);
      assert.equal(pollRes.status, 200);
      const pollJson: any = await pollRes.json();
      assert.equal(pollJson.matched, false);
      assert.equal(pollRes.headers.get('X-Epoch-Skip'), '1');
      assert.equal(epochWrites, 1, 'Unmatched verify-sepay poll must not write catalog epoch');

      // 3) Direct gateway settlement claims LAST IN_STOCK affiliate code within <15s cooldown -> forceImmediate!
      const pendingOrderRow = raw.prepare("SELECT * FROM seller_orders WHERE id = 'so_aff_83'").get();
      const outcome = await settleDirectGatewayOrders({
        db: trackedDb,
        env: { MARKETPLACE_CODE_KEY: codeKey },
        sellerId: 'sel_sup_direct',
        paymentMethod: 'MOMO_DIRECT',
        paymentChannel: 'DIRECT_MOMO',
        gatewayTransId: 'MOMO_TX_83',
        pendingOrders: [pendingOrderRow],
        parentOrderId: 'spo_83',
        gatewayFeeVnd: 0,
        actorTag: 'direct_momo_affiliate',
      });
      assert.equal(outcome.settledCount, 1);
      assert.equal(outcome.stockDepleted, true);
      assert.equal(epochWrites, 2, 'Settling last affiliate IN_STOCK code via direct gateway must forceImmediate D1 epoch bump');

      const workerSrc = fs.readFileSync(path.join(process.cwd(), 'functions/_worker.ts'), 'utf8');
      const multiSrc = fs.readFileSync(path.join(process.cwd(), 'functions/api/seller-orders/multi.ts'), 'utf8');
      assert.ok(workerSrc.includes("res.headers.get('X-Epoch-Skip') !== '1'"));
      assert.ok(multiSrc.includes("'X-Stock-Depleted'"));
    } finally {
      resetOrderEpochCoalesceStateForTests(trackedDb);
      raw.close();
    }
  });

  await step('Trailing Flush (ctx.waitUntil) + Lazy Flush (Read Replica -> Primary DB + 50x single-flight)', async () => {
    // Part A: Trailing Flush via ctx.waitUntil -> exact 1 initial write + 1 trailing flush write
    {
      const { db, counts } = createCountingMockDb();
      resetOrderEpochCoalesceStateForTests(db);
      resetCatalogEpochMicroCacheForTests(db);

      const waitUntilTasks: Promise<any>[] = [];
      const ctx = { waitUntil: (p: Promise<any>) => { waitUntilTasks.push(p); } };
      let trailingHookCalls = 0;
      const baseNow = Date.now();

      const r1 = await bumpCatalogEpochCoalesced(db, '/api/seller-orders/multi', {
        cooldownMs: 45,
        nowMs: baseNow,
        ctx,
        onTrailingFlush: async () => { trailingHookCalls += 1; },
      });
      assert.equal(r1.bumped, true);
      assert.equal(counts.epochWrites, 1);

      for (let i = 1; i <= 3; i += 1) {
        const r = await bumpCatalogEpochCoalesced(db, '/api/seller-orders/multi', {
          cooldownMs: 45,
          nowMs: baseNow + i * 5,
          ctx,
          onTrailingFlush: async () => { trailingHookCalls += 1; },
        });
        assert.equal(r.coalesced, true);
      }
      assert.equal(counts.epochWrites, 1);
      assert.equal(waitUntilTasks.length, 1, 'Expected exactly 1 trailing waitUntil task armed per window');

      await Promise.all(waitUntilTasks);
      assert.equal(counts.epochWrites, 2, 'Trailing Flush must persist final coalesced state once');
      assert.equal(trailingHookCalls, 1);
      const latestEpoch = await getCatalogEpoch(db, { bypassMicroCache: true });
      assert.notEqual(latestEpoch, r1.epoch);
      resetOrderEpochCoalesceStateForTests(db);
    }

    // Part B: Lazy Flush without ctx on Read Replica session + 50 concurrent single-flight readers
    {
      const { db, counts } = createCountingMockDb();
      resetOrderEpochCoalesceStateForTests(db);
      resetCatalogEpochMicroCacheForTests(db);

      const first = await bumpCatalogEpochCoalesced(db, '/api/seller-orders/multi', {
        cooldownMs: 15_000,
        nowMs: 5_000_000,
      });
      const coalescedNoCtx = await bumpCatalogEpochCoalesced(db, '/api/seller-orders/multi', {
        cooldownMs: 15_000,
        nowMs: 5_004_000,
      });
      assert.equal(coalescedNoCtx.coalesced, true);
      assert.equal(counts.epochWrites, 1);

      const readDb = getPublicReadDb({ DB: db });
      assert.equal(resolvePrimaryDb(readDb), db);

      // Still inside cooldown -> no Lazy Flush
      const insideWindow = await getCatalogEpoch(readDb, { microTtlMs: 3_000, nowMs: 5_010_000 });
      assert.equal(insideWindow, first.epoch);
      assert.equal(counts.epochWrites, 1);

      // Cooldown elapsed -> 50 concurrent readers coalesce into 1 single D1 write strictly on Primary DB
      const afterWindow50 = await Promise.all(
        Array.from({ length: 50 }, () =>
          getCatalogEpoch(readDb, { microTtlMs: 3_000, nowMs: 5_016_000 })
        )
      );
      assert.equal(counts.epochWrites, 2, '50 concurrent readers must trigger only 1 Lazy Flush write');
      assert.equal(counts.sessionWrites, 0, 'Lazy Flush must write to Primary DB, never Read Replica session');
      assert.ok(afterWindow50.every((ep) => ep === afterWindow50[0] && ep !== first.epoch));
    }
  });

  await step('Mid-window forceImmediate cancels pending Trailing Flush immediately (0 duplicate D1 writes)', async () => {
    const { db, counts } = createCountingMockDb();
    resetOrderEpochCoalesceStateForTests(db);
    resetCatalogEpochMicroCacheForTests(db);

    const waitUntilTasks: Promise<any>[] = [];
    const ctx = { waitUntil: (p: Promise<any>) => { waitUntilTasks.push(p); } };
    const t0 = Date.now();

    await bumpCatalogEpochCoalesced(db, '/api/orders/create', { cooldownMs: 10_000, nowMs: t0, ctx });
    await bumpCatalogEpochCoalesced(db, '/api/seller-orders/multi', { cooldownMs: 10_000, nowMs: t0 + 10, ctx });
    assert.equal(counts.epochWrites, 1);
    assert.equal(waitUntilTasks.length, 1);

    const startedWait = Date.now();
    await bumpCatalogEpochCoalesced(db, '/api/seller-orders/multi', {
      cooldownMs: 10_000,
      forceImmediate: true,
      nowMs: t0 + 50,
    });
    await Promise.all(waitUntilTasks);
    const elapsedMs = Date.now() - startedWait;

    assert.equal(counts.epochWrites, 2, 'Mid-window forceImmediate must cancel pending trailing timer without 3rd write');
    assert.ok(elapsedMs < 1_000, `Expected immediate timer cancellation without waiting 10s, took ${elapsedMs}ms`);
    resetOrderEpochCoalesceStateForTests(db);
  });

  console.log(`\n=== Suite #83 COMPLETE: ${passed}/14 checks passed ===`);
}

main().catch((err) => {
  console.error('Suite #83 failed:', err);
  process.exit(1);
});
