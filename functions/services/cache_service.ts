/**
 * Global Edge Cache, Shared D1 Catalog Epoch & Purge Management Service
 * Provides:
 * 1. Shared D1 Catalog Epoch (`wcg_catalog_epoch_v1` in `system_settings`) so writes on
 *    `admin-universal-mall.pages.dev` immediately invalidate `universal-mall-shop.pages.dev`
 *    across all isolates and all 300+ Cloudflare PoPs with 1 single PK row read.
 * 2. RFC 7232 ETag / `If-None-Match` matcher for zero-byte `304 Not Modified` responses.
 * 3. Centralized route write classifier (`shouldBumpCatalogEpoch`).
 * 4. Local PoP Edge Cache Invalidation (`caches.default.delete`) & optional Global Zone Purge.
 */

import { resolveCanonicalDbKey, resolvePrimaryDb } from './d1_read_replica_service';
import { secureRandomFloat } from './secure_random';

export const CATALOG_EPOCH_SETTING_KEY = 'wcg_catalog_epoch_v1';
export const CATALOG_EPOCH_MICRO_TTL_MS = 3_000;
export const ORDER_EPOCH_COALESCE_WINDOW_MS = 15_000;

export interface WaitUntilContextLike {
  waitUntil?: (promise: Promise<any>) => void;
}

interface OrderEpochCoalesceState {
  lastBumpAt: number;
  lastEpoch: string;
  cooldownMs: number;
  pendingDirty: boolean;
  trailingTimerActive: boolean;
  timerGeneration: number;
  activeTimerCancel: (() => void) | null;
  inFlightFlush: Promise<string> | null;
  lastReason?: string;
}

const bumpedRequests = new WeakSet<Request>();
const activeTrailingStates = new Set<OrderEpochCoalesceState>();
let epochMicroCacheByDb = new WeakMap<object, { epoch: string; cachedAt: number }>();
let inFlightEpochByDb = new WeakMap<object, Promise<string>>();
let orderEpochCoalesceByDb = new WeakMap<object, OrderEpochCoalesceState>();

function clearTrailingTimer(state?: OrderEpochCoalesceState | null): void {
  if (!state) return;
  const cancel = state.activeTimerCancel;
  state.activeTimerCancel = null;
  state.trailingTimerActive = false;
  activeTrailingStates.delete(state);
  if (typeof cancel === 'function') {
    try {
      cancel();
    } catch {}
  }
}

export function resetCatalogEpochMicroCacheForTests(db?: object | null): void {
  const key = resolveCanonicalDbKey(db);
  if (key) {
    epochMicroCacheByDb.delete(key);
    inFlightEpochByDb.delete(key);
  } else {
    epochMicroCacheByDb = new WeakMap();
    inFlightEpochByDb = new WeakMap();
  }
}

export function resetOrderEpochCoalesceStateForTests(db?: object | null): void {
  const key = resolveCanonicalDbKey(db);
  if (key) {
    clearTrailingTimer(orderEpochCoalesceByDb.get(key));
    orderEpochCoalesceByDb.delete(key);
  } else {
    for (const st of Array.from(activeTrailingStates)) {
      clearTrailingTimer(st);
    }
    orderEpochCoalesceByDb = new WeakMap();
  }
}

export interface PurgeResult {
  success: boolean;
  message: string;
  purgedUrls: string[];
  zonePurged?: boolean;
  localPurged?: boolean;
  details?: any;
}

export function wasEpochBumpedForRequest(request: Request): boolean {
  return bumpedRequests.has(request);
}

/**
 * Reads the shared Catalog Epoch version from D1 SQL (single-row PK lookup).
 * Supports Isolate Micro-TTL (default 3s on Cloudflare Edge) & Single-Flight stampede protection.
 */
export async function getCatalogEpoch(
  db?: D1Database | null,
  options?: { bypassMicroCache?: boolean; microTtlMs?: number; nowMs?: number }
): Promise<string> {
  if (!db) return '0';
  const dbKey = resolveCanonicalDbKey(db);
  const isEdgeRuntime = typeof caches !== 'undefined' && Boolean((caches as any).default);
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();

  const coalState = dbKey ? orderEpochCoalesceByDb.get(dbKey) : undefined;
  if (coalState) {
    if (coalState.inFlightFlush) {
      await coalState.inFlightFlush;
    } else if (coalState.pendingDirty && nowMs - coalState.lastBumpAt >= coalState.cooldownMs) {
      await flushPendingCoalescedEpoch(
        db,
        coalState,
        `${coalState.lastReason || 'lazy_flush'}:lazy`,
        nowMs
      );
    }
  }

  const effectiveTtlMs = options?.bypassMicroCache
    ? 0
    : typeof options?.microTtlMs === 'number'
      ? Math.max(0, options.microTtlMs)
      : isEdgeRuntime
        ? CATALOG_EPOCH_MICRO_TTL_MS
        : 0;

  if (dbKey && effectiveTtlMs > 0) {
    const cached = epochMicroCacheByDb.get(dbKey);
    if (cached && nowMs >= cached.cachedAt && nowMs - cached.cachedAt < effectiveTtlMs) {
      return cached.epoch;
    }
  }

  if (dbKey && !options?.bypassMicroCache) {
    const existingFlight = inFlightEpochByDb.get(dbKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const readPromise = (async () => {
    try {
      const row = await db
        .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
        .bind(CATALOG_EPOCH_SETTING_KEY)
        .first<{ value?: string }>();
      const val = String(row?.value || '').trim() || '0';
      if (dbKey && effectiveTtlMs > 0) {
        epochMicroCacheByDb.set(dbKey, { epoch: val, cachedAt: nowMs });
      }
      return val;
    } catch {
      return '0';
    } finally {
      if (dbKey && !options?.bypassMicroCache) {
        inFlightEpochByDb.delete(dbKey);
      }
    }
  })();

  if (dbKey && !options?.bypassMicroCache) {
    inFlightEpochByDb.set(dbKey, readPromise);
  }
  return readPromise;
}

function clearGlobalCatalogCaches(newEpoch: string): void {
  const gScope = globalThis as any;
  gScope.__wcg_metrics_snapshot = null;
  gScope.__wcg_public_sync_cache = null;
  gScope.__wcg_sync_lite_cache = null;
  gScope.__wcg_brand_identity_cache = null;
  gScope.__wcg_hub = null;
  gScope.__wcg_hub_loaded_at = 0;
  gScope.__wcg_sitemap_xml = null;
  gScope.__wcg_sitemap_time = 0;
  gScope.__wcg_catalog_epoch = newEpoch;
}

async function persistCatalogEpochToD1(
  db: D1Database,
  reason?: string,
  nowMs?: number
): Promise<string> {
  const rand = secureRandomFloat().toString(36).slice(2, 6);
  const newEpoch = `${Date.now()}_${rand}`;
  clearGlobalCatalogCaches(newEpoch);

  const dbKey = resolveCanonicalDbKey(db);
  const writeDb = resolvePrimaryDb(db) || db;
  let existing: OrderEpochCoalesceState | undefined;
  let wasPendingDirty = false;
  if (dbKey) {
    epochMicroCacheByDb.delete(dbKey);
    inFlightEpochByDb.delete(dbKey);
    existing = orderEpochCoalesceByDb.get(dbKey);
    if (existing) {
      wasPendingDirty = existing.pendingDirty;
      clearTrailingTimer(existing);
      existing.timerGeneration += 1;
      existing.pendingDirty = false;
    }
  }

  try {
    await writeDb
      .prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at
      `)
      .bind(CATALOG_EPOCH_SETTING_KEY, newEpoch)
      .run();
  } catch (err) {
    if (existing) {
      existing.pendingDirty = wasPendingDirty;
    }
    throw err;
  }

  const effectiveNow = typeof nowMs === 'number' ? nowMs : Date.now();
  if (dbKey) {
    epochMicroCacheByDb.set(dbKey, { epoch: newEpoch, cachedAt: effectiveNow });
    const latestState = orderEpochCoalesceByDb.get(dbKey) || existing;
    if (latestState) {
      latestState.lastBumpAt = effectiveNow;
      latestState.lastEpoch = newEpoch;
      latestState.pendingDirty = false;
      if (reason) latestState.lastReason = reason;
    } else {
      orderEpochCoalesceByDb.set(dbKey, {
        lastBumpAt: effectiveNow,
        lastEpoch: newEpoch,
        cooldownMs: ORDER_EPOCH_COALESCE_WINDOW_MS,
        pendingDirty: false,
        trailingTimerActive: false,
        timerGeneration: 1,
        activeTimerCancel: null,
        inFlightFlush: null,
        lastReason: reason,
      });
    }
  }

  return newEpoch;
}

async function flushPendingCoalescedEpoch(
  db: D1Database | null | undefined,
  state: OrderEpochCoalesceState,
  reason: string,
  nowMs: number,
  onFlushed?: (epoch: string) => Promise<void> | void
): Promise<string> {
  if (state.inFlightFlush) {
    return state.inFlightFlush;
  }
  if (!state.pendingDirty) {
    return state.lastEpoch;
  }
  const writeDb = resolvePrimaryDb(db);
  if (!writeDb) {
    return state.lastEpoch;
  }

  const prevLastBumpAt = state.lastBumpAt;
  const prevCooldownMs = state.cooldownMs;
  state.pendingDirty = false;
  state.lastBumpAt = nowMs;
  clearTrailingTimer(state);
  state.timerGeneration += 1;

  let flushPromise: Promise<string> | null = null;
  flushPromise = (async (): Promise<string> => {
    try {
      const flushedEpoch = await persistCatalogEpochToD1(writeDb, reason, nowMs);
      if (typeof onFlushed === 'function') {
        await Promise.resolve(onFlushed(flushedEpoch)).catch(() => {});
      }
      return flushedEpoch;
    } catch (err: any) {
      state.pendingDirty = true;
      state.lastBumpAt = prevLastBumpAt;
      state.cooldownMs = prevCooldownMs;
      console.warn('[CatalogEpoch] Failed to flush coalesced epoch in D1:', err?.message || err);
      return state.lastEpoch;
    } finally {
      if (state.inFlightFlush === flushPromise) {
        state.inFlightFlush = null;
      }
    }
  })();

  state.inFlightFlush = flushPromise;
  return flushPromise;
}

/**
 * Increments Catalog Epoch in D1 SQL immediately after any category/product/banner/inventory write.
 * Also clears RAM cache & micro-TTL epoch for the current isolate.
 */
export async function bumpCatalogEpoch(
  db?: D1Database | null,
  reason?: string,
  options?: { nowMs?: number }
): Promise<string> {
  if (!db) {
    const rand = secureRandomFloat().toString(36).slice(2, 6);
    const newEpoch = `${Date.now()}_${rand}`;
    clearGlobalCatalogCaches(newEpoch);
    return newEpoch;
  }

  try {
    return await persistCatalogEpochToD1(db, reason, options?.nowMs);
  } catch (err: any) {
    const rand = secureRandomFloat().toString(36).slice(2, 6);
    const fallbackEpoch = `${Date.now()}_${rand}`;
    console.warn('[CatalogEpoch] Failed to persist epoch in D1:', err?.message || err);
    return fallbackEpoch;
  }
}

/**
 * Detects checkout/order-creation routes to apply 15s epoch coalescing cooldown while stock remains.
 * Admin/Seller writes or out-of-stock transitions (forceImmediate) always bump immediately.
 */
export function isOrderCheckoutPath(pathname: string, method: string): boolean {
  if (String(method || '').toUpperCase() !== 'POST') return false;
  const p = (pathname || '').replace(/\/+$/, '') || '/';
  return (
    p === '/api/orders/create' ||
    p.startsWith('/api/orders/create/') ||
    p === '/api/seller-orders' ||
    p === '/api/seller-orders/multi' ||
    /^\/api\/seller-orders\/(?:multi\/)?[^/]+\/pay-core$/.test(p) ||
    /^\/api\/seller-orders\/multi\/[^/]+\/verify-sepay$/.test(p)
  );
}

/**
 * Coalesces bumpCatalogEpoch calls within the cooldown window (default 15s) for in-stock checkout flows,
 * with Trailing Flush (ctx.waitUntil) and Lazy Flush (single-flight on Primary DB) to never drop the final order state.
 */
export async function bumpCatalogEpochCoalesced(
  db?: D1Database | null,
  reason?: string,
  options?: {
    cooldownMs?: number;
    forceImmediate?: boolean;
    nowMs?: number;
    ctx?: WaitUntilContextLike | null;
    onTrailingFlush?: (epoch: string) => Promise<void> | void;
  }
): Promise<{ epoch: string; bumped: boolean; coalesced: boolean }> {
  const cooldownMs = Math.max(0, options?.cooldownMs ?? ORDER_EPOCH_COALESCE_WINDOW_MS);
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();
  const dbKey = resolveCanonicalDbKey(db);

  if (!options?.forceImmediate && cooldownMs > 0 && dbKey) {
    const prev = orderEpochCoalesceByDb.get(dbKey);
    if (prev && nowMs - prev.lastBumpAt < cooldownMs) {
      prev.pendingDirty = true;
      prev.cooldownMs = cooldownMs;
      prev.lastReason = reason || prev.lastReason || 'coalesced_order';

      if (options?.ctx && typeof options.ctx.waitUntil === 'function' && !prev.trailingTimerActive) {
        const remainingMs = Math.max(1, cooldownMs - Math.max(0, nowMs - prev.lastBumpAt));
        prev.trailingTimerActive = true;
        const scheduledGen = prev.timerGeneration;
        const flushReason = `${prev.lastReason}:trailing`;
        const flushCb = options.onTrailingFlush;

        const trailingTask = new Promise<void>((resolve) => {
          let finished = false;
          let timerHandle: ReturnType<typeof setTimeout> | null = null;
          const finish = () => {
            if (finished) return;
            finished = true;
            resolve();
          };
          prev.activeTimerCancel = () => {
            if (timerHandle !== null) {
              clearTimeout(timerHandle);
              timerHandle = null;
            }
            finish();
          };
          activeTrailingStates.add(prev);
          timerHandle = setTimeout(async () => {
            timerHandle = null;
            prev.activeTimerCancel = null;
            prev.trailingTimerActive = false;
            activeTrailingStates.delete(prev);
            try {
              if (prev.timerGeneration === scheduledGen && prev.pendingDirty) {
                await flushPendingCoalescedEpoch(
                  db,
                  prev,
                  flushReason,
                  Date.now(),
                  flushCb
                );
              }
            } finally {
              finish();
            }
          }, remainingMs);
          if (remainingMs > 1_000 && timerHandle && typeof (timerHandle as any).unref === 'function') {
            (timerHandle as any).unref();
          }
        });

        try {
          options.ctx.waitUntil(trailingTask);
        } catch {
          clearTrailingTimer(prev);
        }
      }

      return {
        epoch: prev.lastEpoch,
        bumped: false,
        coalesced: true,
      };
    }
  }

  const epoch = await bumpCatalogEpoch(db, reason, { nowMs });
  if (dbKey) {
    const st = orderEpochCoalesceByDb.get(dbKey);
    if (st) {
      st.lastBumpAt = nowMs;
      st.lastEpoch = epoch;
      st.cooldownMs = cooldownMs > 0 ? cooldownMs : ORDER_EPOCH_COALESCE_WINDOW_MS;
      st.pendingDirty = false;
      if (reason) st.lastReason = reason;
    }
  }
  return {
    epoch,
    bumped: true,
    coalesced: false,
  };
}

/**
 * Matches the If-None-Match header against the current ETag per RFC 7232 (weak comparison).
 */
export function matchesIfNoneMatch(ifNoneMatchHeader: string | null | undefined, currentEtag: string): boolean {
  if (!ifNoneMatchHeader || !currentEtag) return false;
  const raw = ifNoneMatchHeader.trim();
  if (!raw) return false;
  if (raw === '*') return true;

  const normalize = (tag: string): string => {
    let t = tag.trim();
    if (t.startsWith('W/') || t.startsWith('w/')) {
      t = t.slice(2).trim();
    }
    return t;
  };

  const target = normalize(currentEtag);
  if (!target) return false;

  const candidates = raw.split(',');
  for (const cand of candidates) {
    if (normalize(cand) === target) {
      return true;
    }
  }
  return false;
}

/**
 * Classifies write routes (POST/PUT/PATCH/DELETE) that mutate storefront-visible data
 * to automatically bump Catalog Epoch in D1.
 */
export function shouldBumpCatalogEpoch(pathname: string, method: string): boolean {
  const m = String(method || '').toUpperCase();
  if (m !== 'POST' && m !== 'PUT' && m !== 'PATCH' && m !== 'DELETE') {
    return false;
  }

  const p = (pathname || '').replace(/\/+$/, '') || '/';

  // Exclude routes that do not affect the public catalog (auth, wishlist, logs, telemetry, tracking)
  if (
    p.startsWith('/api/auth/') ||
    p.startsWith('/api/user/') ||
    p.startsWith('/api/admin/members') ||
    p.startsWith('/api/admin/audit-log') ||
    p.startsWith('/api/admin/security') ||
    p.startsWith('/api/admin/automation') ||
    p.startsWith('/api/admin/suppliers/webhooks') ||
    p.startsWith('/api/seller/webhooks') ||
    p.startsWith('/api/webhooks/') ||
    p.startsWith('/api/telegram/') ||
    p === '/api/messages' ||
    p.startsWith('/api/messages/') ||
    p === '/api/seller/messages' ||
    p.startsWith('/api/seller/messages/') ||
    p === '/api/admin/messages' ||
    p.startsWith('/api/admin/messages/') ||
    p === '/api/billing' ||
    p.startsWith('/api/billing/') ||
    p === '/api/seller/billing' ||
    p.startsWith('/api/seller/billing/') ||
    p.startsWith('/api/admin/seller-sepay/billing') ||
    p.startsWith('/api/cron/') ||
    (m === 'POST' && /^\/api\/seller-orders\/multi\/[^/]+\/gateway-init$/.test(p)) ||
    (m === 'POST' && /^\/api\/seller\/(?:momo|crypto|alipay)\/test-connection$/.test(p)) ||
    (m === 'POST' && /^\/api\/seller\/qr-gateways\/[^/]+\/test-preview$/.test(p))
  ) {
    return false;
  }

  const prefixes = [
    '/api/sync',
    '/api/store/manage',
    '/api/store',
    '/api/products',
    '/api/categories',
    '/api/seller/products',
    '/api/seller/media',
    '/api/seller/vouchers',
    '/api/seller/sepay',
    '/api/seller/momo',
    '/api/seller/crypto',
    '/api/seller/alipay',
    '/api/seller/qr-gateways',
    '/api/admin/seller-products',
    '/api/admin/sellers',
    '/api/admin/seller-sepay',
    '/api/admin/seller-momo',
    '/api/admin/seller-crypto',
    '/api/admin/seller-alipay',
    '/api/admin/seller-qr-gateways',
    '/api/admin/affiliate',
    '/api/seller/affiliate/inventory-push',
    '/api/seller/affiliate/listings',
    '/api/admin/homepage-sections',
    '/api/homepage-sections',
    '/api/admin/content',
    '/api/admin/brand',
    '/api/admin/growth',
    '/api/admin/marketing/config',
    '/api/admin/utilities',
    '/api/admin/store/products',
    '/api/admin/escalating',
    '/api/orders/create',
    '/api/seller-orders',
    '/api/vouchers',
    '/api/admin/vouchers',
    '/api/admin/first-purchase',
    '/api/admin/store/first-purchase',
    '/api/games',
    '/api/news',
    '/api/events',
    '/api/event-scheduler',
    '/api/crawler/ingest-codes',
    '/api/crawler/ingest-upcoming-games',
    '/api/admin/crawler/sources',
    '/api/giveaways',
  ];

  if (p === '/api/seller' && (m === 'POST' || m === 'PUT' || m === 'PATCH')) {
    return true;
  }

  // PA1 Group 4: remaining 4 write routes that mutate public storefront catalog data
  if (
    (m === 'POST' && /^\/api\/seller\/orders\/[^/]+\/resolve-report$/.test(p)) ||
    (m === 'POST' && /^\/api\/admin\/orders\/[^/]+\/refund$/.test(p)) ||
    (m === 'DELETE' && /^\/api\/seller\/codes\/[^/]+$/.test(p)) ||
    (m === 'DELETE' && /^\/api\/seller\/affiliate\/partners\/[^/]+$/.test(p))
  ) {
    return true;
  }

  return prefixes.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

/**
 * Calls Cloudflare Purge Cache REST API to purge cache across all 300+ Cloudflare Edge PoPs
 */
export async function purgeCloudflareGlobalCache(
  urls: string[],
  env: any
): Promise<PurgeResult> {
  const zoneId = (env?.CLOUDFLARE_ZONE_ID || env?.CF_ZONE_ID || '').trim();
  const apiToken = (env?.CLOUDFLARE_API_TOKEN || env?.CF_API_TOKEN || '').trim();

  if (!zoneId || !apiToken) {
    return {
      success: true,
      zonePurged: false,
      message: 'CLOUDFLARE_ZONE_ID or API_TOKEN is not configured. Completed D1 Catalog Epoch bump and local PoP purge.',
      purgedUrls: urls,
    };
  }

  try {
    const purgeUrl = `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`;
    const resp = await fetch(purgeUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ files: urls }),
    });

    const data: any = await resp.json().catch(() => ({}));
    if (resp.ok && data?.success) {
      return {
        success: true,
        zonePurged: true,
        message: 'Cloudflare Global Cache Purge API succeeded across the entire CDN Edge.',
        purgedUrls: urls,
        details: data,
      };
    } else {
      return {
        success: false,
        zonePurged: false,
        message: 'Error response from Cloudflare Purge API: ' + (data?.errors?.[0]?.message || resp.statusText),
        purgedUrls: urls,
        details: data,
      };
    }
  } catch (err: any) {
    return {
      success: false,
      zonePurged: false,
      message: 'Exception calling Cloudflare Purge API: ' + (err?.message || String(err)),
      purgedUrls: urls,
    };
  }
}

/**
 * Shared stock-depletion check (single SQL batch) for both regular shops and Affiliates:
 * - Physical items (`physical`) or manual digital (`MANUAL_SERVICE`): reads `stock_quantity <= 0` on the source product.
 * - Automated digital (`AUTO_VAULT`): checks whether `seller_codes` still has `IN_STOCK` (`deleted_at IS NULL`) records on the source product.
 */
export async function checkAnyProductStockDepleted(
  db: D1Database | null | undefined,
  productIds: Array<string | null | undefined>
): Promise<boolean> {
  if (!db || !Array.isArray(productIds) || productIds.length === 0) {
    return false;
  }
  const uniqIds = Array.from(
    new Set(
      productIds
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 24);
  if (uniqIds.length === 0) return false;

  try {
    const placeholders = uniqIds.map(() => '?').join(', ');
    const rowsRes = await db
      .prepare(`
        SELECT
          sp.id,
          LOWER(COALESCE(sp_orig.product_type, sp.product_type, '')) AS effective_type,
          UPPER(COALESCE(sp_orig.fulfillment_mode, sp.fulfillment_mode, '')) AS effective_mode,
          COALESCE(sp_orig.stock_quantity, sp.stock_quantity, 0) AS effective_stock_qty,
          EXISTS (
            SELECT 1 FROM seller_codes sc
            WHERE sc.product_id = CASE
              WHEN COALESCE(sp.is_affiliate, 0) = 1
                AND sp.origin_product_id IS NOT NULL
                AND TRIM(sp.origin_product_id) != ''
              THEN sp.origin_product_id
              ELSE sp.id
            END
              AND sc.status = 'IN_STOCK'
              AND sc.deleted_at IS NULL
          ) AS has_in_stock_code
        FROM seller_products sp
        LEFT JOIN seller_products sp_orig
          ON COALESCE(sp.is_affiliate, 0) = 1
          AND sp_orig.id = sp.origin_product_id
        WHERE sp.id IN (${placeholders})
      `)
      .bind(...uniqIds)
      .all<{
        id: string;
        effective_type: string;
        effective_mode: string;
        effective_stock_qty: number;
        has_in_stock_code: number;
      }>();

    for (const row of rowsRes?.results || []) {
      const usesStockQty = row.effective_type === 'physical' || row.effective_mode === 'MANUAL_SERVICE';
      if (usesStockQty) {
        if (Number(row.effective_stock_qty ?? 0) <= 0) {
          return true;
        }
      } else if (Number(row.has_in_stock_code ?? 0) === 0) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

async function purgeLocalEdgeCacheUrls(
  origin: string,
  extraUrls: string[],
  ctx?: ExecutionContext | null
): Promise<void> {
  if (typeof caches === 'undefined' || !(caches as any).default) return;
  const cache = (caches as any).default;
  const localDeleteUrls = Array.from(
    new Set([
      `${origin}/api/realtime-events`,
      `${origin}/api/metrics/synced`,
      ...extraUrls,
    ])
  );
  const ops = localDeleteUrls.map((u) =>
    Promise.resolve(cache.delete(new Request(u, { method: 'GET' }))).catch(() => false)
  );
  if (ctx && typeof ctx.waitUntil === 'function') {
    for (const p of ops) {
      try {
        ctx.waitUntil(p);
      } catch {}
    }
  } else {
    await Promise.all(ops);
  }
}

/**
 * Synchronized cache invalidation: bumps shared D1 Catalog Epoch + clears isolate RAM + purges local PoP + Global Purge API
 */
export async function invalidateCatalogEdgeCache(
  ctx: ExecutionContext,
  request: Request,
  env: any,
  extraUrls: string[] = [],
  options?: { coalesceCooldownMs?: number; forceImmediate?: boolean }
): Promise<string> {
  bumpedRequests.add(request);

  const url = new URL(request.url);
  url.search = '';
  const cleanUrl = url.toString();

  const globalPurgeUrls = Array.from(
    new Set([
      cleanUrl,
      'https://universal-mall-shop.pages.dev/sitemap.xml',
      'https://universal-mall-shop.pages.dev/api/realtime-events',
      'https://universal-mall-shop.pages.dev/api/metrics/synced',
      ...extraUrls,
    ])
  );

  // 0. Bump shared Catalog Epoch in D1 SQL (supports 15s coalescing + Trailing Flush while stock remains)
  let newEpoch: string;
  if (options?.coalesceCooldownMs && options.coalesceCooldownMs > 0 && !options.forceImmediate) {
    const res = await bumpCatalogEpochCoalesced(env?.DB, url.pathname, {
      cooldownMs: options.coalesceCooldownMs,
      forceImmediate: false,
      ctx,
      onTrailingFlush: async () => {
        await purgeLocalEdgeCacheUrls(url.origin, extraUrls);
        if (env?.CLOUDFLARE_ZONE_ID && env?.CLOUDFLARE_API_TOKEN) {
          await purgeCloudflareGlobalCache(globalPurgeUrls, env).catch(() => null);
        }
      },
    });
    newEpoch = res.epoch;
    if (res.coalesced) {
      return newEpoch;
    }
  } else {
    newEpoch = await bumpCatalogEpoch(env?.DB, url.pathname);
  }

  // 1. Only delete local PoP keys actually stored under static URLs on the current origin
  // (/api/sync, /api/sync-lite, /api/homepage-sections, and HTML shell are isolated by Catalog Epoch,
  // so bumpCatalogEpoch above invalidates them instantaneously without generating 404 cache-delete misses!)
  await purgeLocalEdgeCacheUrls(url.origin, extraUrls, ctx);

  // 2. Trigger Cloudflare Global Purge REST API asynchronously (only when Zone ID + Token are configured)
  if (env?.CLOUDFLARE_ZONE_ID && env?.CLOUDFLARE_API_TOKEN && ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(purgeCloudflareGlobalCache(globalPurgeUrls, env).catch(() => null));
  }

  return newEpoch;
}
