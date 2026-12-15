import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATALOG_EPOCH_SETTING_KEY,
  bumpCatalogEpoch,
  bumpCatalogEpochCoalesced,
  getCatalogEpoch,
  invalidateCatalogEdgeCache,
  isOrderCheckoutPath,
  resetCatalogEpochMicroCacheForTests,
  resetOrderEpochCoalesceStateForTests,
} from '../../functions/services/cache_service';
import {
  getPublicReadDb,
  isReadReplicaSessionAvailable,
  resolveCanonicalDbKey,
} from '../../functions/services/d1_read_replica_service';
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

  const makeAdapter = () => ({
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
      return makeAdapter();
    },
  });

  const db = makeAdapter() as any;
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
    const responses = await Promise.all(
      Array.from({ length: 30 }, () =>
        gamesGet({
          request: new Request('https://universal-mall-shop.pages.dev/api/games?page=1&limit=5'),
          env: { DB: db },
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

  console.log(`\n=== Suite #83 COMPLETE: ${passed}/10 checks passed ===`);
}

main().catch((err) => {
  console.error('Suite #83 failed:', err);
  process.exit(1);
});
