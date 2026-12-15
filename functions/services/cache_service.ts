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

import { resolveCanonicalDbKey } from './d1_read_replica_service';

export const CATALOG_EPOCH_SETTING_KEY = 'wcg_catalog_epoch_v1';
export const CATALOG_EPOCH_MICRO_TTL_MS = 3_000;
export const ORDER_EPOCH_COALESCE_WINDOW_MS = 15_000;

const bumpedRequests = new WeakSet<Request>();
let epochMicroCacheByDb = new WeakMap<object, { epoch: string; cachedAt: number }>();
let inFlightEpochByDb = new WeakMap<object, Promise<string>>();
let orderEpochCoalesceByDb = new WeakMap<object, { lastBumpAt: number; lastEpoch: string }>();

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
    orderEpochCoalesceByDb.delete(key);
  } else {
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
 * Đọc mã phiên bản Catalog Epoch chung từ SQL D1 (1 row PK lookup duy nhất).
 * Hỗ trợ Isolate Micro-TTL (mặc định 3s trên Cloudflare Edge) & Single-Flight chống stampede.
 */
export async function getCatalogEpoch(
  db?: D1Database | null,
  options?: { bypassMicroCache?: boolean; microTtlMs?: number; nowMs?: number }
): Promise<string> {
  if (!db) return '0';
  const dbKey = resolveCanonicalDbKey(db);
  const isEdgeRuntime = typeof caches !== 'undefined' && Boolean((caches as any).default);
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();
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

/**
 * Tăng Catalog Epoch trong SQL D1 ngay lập tức sau mỗi thao tác ghi danh mục/sản phẩm/banner/tồn kho.
 * Đồng thời xóa RAM cache & micro-TTL epoch của isolate hiện tại.
 */
export async function bumpCatalogEpoch(
  db?: D1Database | null,
  _reason?: string
): Promise<string> {
  const rand = Math.random().toString(36).slice(2, 6);
  const newEpoch = `${Date.now()}_${rand}`;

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

  const dbKey = resolveCanonicalDbKey(db);
  if (dbKey) {
    epochMicroCacheByDb.delete(dbKey);
    inFlightEpochByDb.delete(dbKey);
  }

  if (!db) return newEpoch;

  try {
    await db
      .prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at
      `)
      .bind(CATALOG_EPOCH_SETTING_KEY, newEpoch)
      .run();
    if (dbKey) {
      const now = Date.now();
      epochMicroCacheByDb.set(dbKey, { epoch: newEpoch, cachedAt: now });
      orderEpochCoalesceByDb.set(dbKey, { lastBumpAt: now, lastEpoch: newEpoch });
    }
  } catch (err: any) {
    console.warn('[CatalogEpoch] Failed to persist epoch in D1:', err?.message || err);
  }

  return newEpoch;
}

/**
 * Nhận diện tuyến thanh toán/tạo đơn hàng để áp dụng gộp epoch cooldown 15s khi còn tồn kho.
 * Thao tác Admin/Seller hoặc hết hàng (forceImmediate) luôn bump tức thì.
 */
export function isOrderCheckoutPath(pathname: string, method: string): boolean {
  if (String(method || '').toUpperCase() !== 'POST') return false;
  const p = (pathname || '').replace(/\/+$/, '') || '/';
  return (
    p === '/api/orders/create' ||
    p.startsWith('/api/orders/create/') ||
    p === '/api/seller-orders' ||
    p === '/api/seller-orders/multi' ||
    /^\/api\/seller-orders\/[^/]+\/pay-core$/.test(p)
  );
}

/**
 * Gộp lượt bumpCatalogEpoch trong cửa sổ cooldown (mặc định 15s) cho luồng checkout còn tồn kho,
 * tránh bão ghi `system_settings` và xóa cache hàng loạt trong Flash Sale.
 */
export async function bumpCatalogEpochCoalesced(
  db?: D1Database | null,
  reason?: string,
  options?: { cooldownMs?: number; forceImmediate?: boolean; nowMs?: number }
): Promise<{ epoch: string; bumped: boolean; coalesced: boolean }> {
  const cooldownMs = Math.max(0, options?.cooldownMs ?? ORDER_EPOCH_COALESCE_WINDOW_MS);
  const nowMs = typeof options?.nowMs === 'number' ? options.nowMs : Date.now();
  const dbKey = resolveCanonicalDbKey(db);

  if (!options?.forceImmediate && cooldownMs > 0 && dbKey) {
    const prev = orderEpochCoalesceByDb.get(dbKey);
    if (prev && nowMs - prev.lastBumpAt < cooldownMs) {
      return {
        epoch: prev.lastEpoch,
        bumped: false,
        coalesced: true,
      };
    }
  }

  const epoch = await bumpCatalogEpoch(db, reason);
  if (dbKey) {
    orderEpochCoalesceByDb.set(dbKey, { lastBumpAt: nowMs, lastEpoch: epoch });
  }
  return {
    epoch,
    bumped: true,
    coalesced: false,
  };
}

/**
 * So khớp header If-None-Match với ETag hiện tại theo RFC 7232 (weak comparison).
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
 * Phân loại các tuyến ghi (POST/PUT/PATCH/DELETE) làm thay đổi dữ liệu hiển thị trên trang khách
 * để tự động tăng Catalog Epoch trong D1.
 */
export function shouldBumpCatalogEpoch(pathname: string, method: string): boolean {
  const m = String(method || '').toUpperCase();
  if (m !== 'POST' && m !== 'PUT' && m !== 'PATCH' && m !== 'DELETE') {
    return false;
  }

  const p = (pathname || '').replace(/\/+$/, '') || '/';

  // Loại trừ các tuyến không ảnh hưởng danh mục công khai (auth, wishlist, logs, telemetry, tracking)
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
    p.startsWith('/api/cron/')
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
    '/api/admin/seller-products',
    '/api/admin/sellers',
    '/api/admin/seller-sepay',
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

  // PA1 Nhóm 4: 4 tuyến ghi còn sót làm thay đổi dữ liệu công khai trên kệ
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
 * Gọi Cloudflare Purge Cache REST API để xóa cache trên toàn bộ 300+ Edge PoP của Cloudflare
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
      message: 'CLOUDFLARE_ZONE_ID hoặc API_TOKEN chưa được cấu hình. Đã hoàn tất tăng Catalog Epoch D1 và xóa PoP cục bộ.',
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
        message: 'Cloudflare Global Cache Purge API đã xóa thành công trên toàn bộ CDN Edge.',
        purgedUrls: urls,
        details: data,
      };
    } else {
      return {
        success: false,
        zonePurged: false,
        message: 'Lỗi phản hồi từ Cloudflare Purge API: ' + (data?.errors?.[0]?.message || resp.statusText),
        purgedUrls: urls,
        details: data,
      };
    }
  } catch (err: any) {
    return {
      success: false,
      zonePurged: false,
      message: 'Ngoại lệ khi gọi Cloudflare Purge API: ' + (err?.message || String(err)),
      purgedUrls: urls,
    };
  }
}

/**
 * Xóa cache đồng bộ: Tăng Catalog Epoch trên D1 chung + Xóa RAM isolate + Xóa PoP cục bộ + Global Purge API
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

  // 0. Tăng Catalog Epoch chung trong SQL D1 (hỗ trợ coalesce 15s khi đơn còn hàng)
  let newEpoch: string;
  if (options?.coalesceCooldownMs && options.coalesceCooldownMs > 0 && !options.forceImmediate) {
    const res = await bumpCatalogEpochCoalesced(env?.DB, url.pathname, {
      cooldownMs: options.coalesceCooldownMs,
      forceImmediate: false,
    });
    newEpoch = res.epoch;
    if (res.coalesced) {
      return newEpoch;
    }
  } else {
    newEpoch = await bumpCatalogEpoch(env?.DB, url.pathname);
  }

  // 1. Chỉ xóa các khóa PoP cục bộ thực sự lưu dưới URL tĩnh trên đúng origin hiện tại
  // (Các route /api/sync, /api/sync-lite, /api/homepage-sections, HTML shell đã cách ly theo Catalog Epoch
  // nên việc bumpCatalogEpoch ở trên tự động vô hiệu hóa tức thì mà không sinh 404 cache-delete miss!)
  const origin = url.origin;
  const localDeleteUrls = Array.from(
    new Set([
      `${origin}/api/realtime-events`,
      `${origin}/api/metrics/synced`,
      ...extraUrls,
    ])
  );

  if (typeof caches !== 'undefined' && (caches as any).default) {
    const cache = (caches as any).default;
    for (const u of localDeleteUrls) {
      try {
        ctx.waitUntil(Promise.resolve(cache.delete(new Request(u, { method: 'GET' }))).catch(() => false));
      } catch {}
    }
  }

  // 2. Kích hoạt Cloudflare Global Purge REST API không đồng bộ (chỉ khi có cấu hình Zone ID + Token)
  if (env?.CLOUDFLARE_ZONE_ID && env?.CLOUDFLARE_API_TOKEN && ctx && typeof ctx.waitUntil === 'function') {
    const globalPurgeUrls = Array.from(
      new Set([
        cleanUrl,
        'https://universal-mall-shop.pages.dev/sitemap.xml',
        'https://universal-mall-shop.pages.dev/api/realtime-events',
        'https://universal-mall-shop.pages.dev/api/metrics/synced',
        ...extraUrls,
      ])
    );
    ctx.waitUntil(purgeCloudflareGlobalCache(globalPurgeUrls, env).catch(() => null));
  }

  return newEpoch;
}
