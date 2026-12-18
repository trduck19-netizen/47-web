import { verifyAdminAuth } from '../services/mission_service';
import { ensureSchemaUpgrades, logAdminAudit } from '../services/d1_service';
import { getCatalogEpoch, matchesIfNoneMatch } from '../services/cache_service';
import { getPublicReadDb, resolveCanonicalDbKey } from '../services/d1_read_replica_service';
import {
  mergeHomepageSectionsConfig,
  validateHomepageSectionsPayload,
} from '../../src/config/homepageSections';
import {
  isVerifiedAdminBilingualScope,
  resolvePublicApiLang,
  sanitizeHomepageSectionsForNonVi,
} from '../services/f12_locale_filter_service';

const inFlightSectionsByDb = new WeakMap<object, Map<string, Promise<string>>>();
const inFlightSectionsFallback = new Map<string, Promise<string>>();

function getInFlightSectionsMap(db?: unknown): Map<string, Promise<string>> {
  const key = resolveCanonicalDbKey(db);
  if (!key) return inFlightSectionsFallback;
  let m = inFlightSectionsByDb.get(key);
  if (!m) {
    m = new Map<string, Promise<string>>();
    inFlightSectionsByDb.set(key, m);
  }
  return m;
}

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag, X-Catalog-Epoch, X-Cache-Status, X-Build-Id',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Public homepage section visibility configuration for Storefront
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, waitUntil } = context;

  // 1. Instant sync via Catalog Epoch + ETag / 304 + epoch-keyed Edge Cache
  const urlObj = new URL(request.url);
  const hasIfNoneMatch = Boolean(request.headers.get('If-None-Match'));
  const explicitBypass = urlObj.searchParams.has('fresh') || urlObj.searchParams.has('nocache');
  const bypassCache = explicitBypass ||
                      (!hasIfNoneMatch && Boolean(request.headers.get('Cache-Control')?.includes('no-cache')));
  const readDb = getPublicReadDb(env) || env.DB;
  const currentEpoch = readDb ? await getCatalogEpoch(readDb, bypassCache ? { bypassMicroCache: true } : undefined) : '0';
  const apiLang = resolvePublicApiLang(request);
  const allowBilingual = apiLang === 'vi' || (await isVerifiedAdminBilingualScope(request, env));
  const langTag = allowBilingual ? 'vi' : 'en';
  const etag = allowBilingual
    ? `W/"sections-v2-${currentEpoch}-vi"`
    : `W/"sections-v2-${currentEpoch}"`;

  if (!bypassCache && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'ETag': etag,
        'X-Catalog-Epoch': currentEpoch,
        'X-Cache-Status': 'NOT-MODIFIED',
      },
    });
  }

  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheKey = cache
    ? new Request(`${urlObj.origin}${urlObj.pathname}?_v=2&_epoch=${encodeURIComponent(currentEpoch)}&_lang=${langTag}`, { method: 'GET' })
    : null;

  if (cache && cacheKey && !bypassCache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const outHeaders = new Headers(cached.headers);
        outHeaders.set('Cache-Control', 'public, max-age=0, must-revalidate');
        outHeaders.set('CDN-Cache-Control', 'no-store');
        outHeaders.set('ETag', etag);
        outHeaders.set('X-Catalog-Epoch', currentEpoch);
        outHeaders.set('X-Cache-Status', 'HIT-EDGE');
        return new Response(cached.body, { status: cached.status, headers: outHeaders });
      }
    } catch {}
  }

  try {
    // NEVER call ensureSchemaUpgrades on a public GET route (causes 10-16s stalls running 40+ migrations)
    const loadSectionsBody = async (): Promise<string> => {
      const row = await readDb
        .prepare("SELECT value, updated_at FROM system_settings WHERE key = 'homepage_sections' LIMIT 1")
        .first<any>();

      let rawSections: any = null;
      if (row && row.value) {
        try {
          rawSections = JSON.parse(row.value);
        } catch {}
      }

      const mergedSections = mergeHomepageSectionsConfig(rawSections);
      const sections = allowBilingual ? mergedSections : sanitizeHomepageSectionsForNonVi(mergedSections);
      return JSON.stringify({
        success: true,
        catalogEpoch: currentEpoch,
        sections,
        updated_at: row?.updated_at || null,
      });
    };

    let bodyStr: string;
    let isSingleFlightWaiter = false;
    if (!bypassCache) {
      const flightMap = getInFlightSectionsMap(readDb);
      const flightKey = `${currentEpoch}:${langTag}`;
      const existingFlight = flightMap.get(flightKey);
      if (existingFlight) {
        isSingleFlightWaiter = true;
        bodyStr = await existingFlight;
      } else {
        const flightPromise = loadSectionsBody().finally(() => {
          flightMap.delete(flightKey);
        });
        flightMap.set(flightKey, flightPromise);
        bodyStr = await flightPromise;
      }
    } else {
      bodyStr = await loadSectionsBody();
    }

    const response = new Response(bodyStr, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': bypassCache ? 'no-cache, no-store, must-revalidate' : 'public, max-age=0, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'ETag': etag,
        'X-Catalog-Epoch': currentEpoch,
        'X-Cache-Status': bypassCache ? 'BYPASS' : 'DYNAMIC',
        'X-Single-Flight': isSingleFlightWaiter ? 'COALESCED' : 'LEADER',
      },
    });

    if (cache && cacheKey && !bypassCache && !isSingleFlightWaiter && typeof waitUntil === 'function') {
      try {
        const edgeHeaders = new Headers(response.headers);
        edgeHeaders.set('Cache-Control', 'public, max-age=300');
        edgeHeaders.delete('CDN-Cache-Control');
        waitUntil(cache.put(cacheKey, new Response(bodyStr, { status: 200, headers: edgeHeaders })));
      } catch {}
    }

    return response;
  } catch (err: any) {
    // Safe fallback on error: return default configuration (100% sections enabled)
    const fallbackSections = mergeHomepageSectionsConfig(null);
    return new Response(
      JSON.stringify({
        success: true,
        sections: allowBilingual ? fallbackSections : sanitizeHomepageSectionsForNonVi(fallbackSections),
        fallback: true,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }
};

// PUT: Update configuration (Admin only, rejects regular accounts with 401/403)
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'HOMEPAGE_SECTIONS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Access denied: only administrators may modify homepage configuration.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = await request.json().catch(() => ({}));
    const validation = validateHomepageSectionsPayload(body);

    if (!validation.valid || !validation.sanitized) {
      return new Response(
        JSON.stringify({ success: false, error: validation.error || 'Invalid configuration payload.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const sanitizedSections = validation.sanitized;
    const jsonValue = JSON.stringify(sanitizedSections);
    const nowIso = new Date().toISOString();

    await env.DB
      .prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('homepage_sections', ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at
      `)
      .bind(jsonValue, nowIso)
      .run();

    const details = JSON.stringify({
      total_sections: sanitizedSections.length,
      disabled_count: sanitizedSections.filter((s) => !s.enabled).length,
      disabled_ids: sanitizedSections.filter((s) => !s.enabled).map((s) => s.id),
      order_sequence: sanitizedSections.map((s) => s.id),
      actor: auth.adminName || 'Admin',
    });

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      actorEmail: auth.adminId || auth.adminName || '',
      action: 'UPDATE_HOMEPAGE_SECTIONS',
      targetId: 'homepage_sections',
      ipAddress: request.headers.get('cf-connecting-ip') || '127.0.0.1',
      details,
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Homepage section visibility settings saved successfully.',
        sections: sanitizedSections,
        updated_at: nowIso,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error saving configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
