import type { Env, SitemapEntry } from './route_types';
import { getCatalogEpoch } from '../services/cache_service';

export function parseDateMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') {
    return val > 0 && val < 3000000000000 ? val : 0;
  }
  const str = String(val).trim();
  if (!str) return 0;
  const normalized = str.includes(' ') && !str.includes('T') ? str.replace(' ', 'T') + 'Z' : str;
  const t = new Date(normalized).getTime();
  return isNaN(t) ? 0 : t;
}

export function formatDate(ms: number, todayStr: string): string {
  if (!ms || ms <= 0) return '2026-10-22';
  const dStr = new Date(ms).toISOString().slice(0, 10);
  return dStr > todayStr ? todayStr : dStr;
}

export function escapeSitemapXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Handle dynamic sitemap.xml requests with multi-tier caching (Isolate RAM + Edge Cache)
 */
export async function handleDynamicSitemap(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  getStaticPolicyEntries?: (baseUrl: string) => SitemapEntry[]
): Promise<Response> {
  const url = new URL(request.url);
  const isHead = request.method === 'HEAD';

  // Admin portal admin-universal-mall is not SEO-indexed — return empty 200 urlset instead of 404 or leaking shop URLs
  if (url.hostname.toLowerCase().includes('admin-universal-mall')) {
    const emptyXml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>';
    return new Response(isHead ? null : emptyXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const forceFresh = url.searchParams.get('fresh') === '1' || url.searchParams.has('_t');

  const cfCache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  const catalogEpoch = env.DB ? await getCatalogEpoch(env.DB) : '0';
  const cacheKey = new Request(`https://universal-mall-shop.pages.dev/__edge_cache_v/${buildTag}/${catalogEpoch}/sitemap.xml`, { method: 'GET' });

  // 1. Check Cloudflare Edge Cache unless fresh regeneration is requested
  if (cfCache && !forceFresh) {
    try {
      const cached = await cfCache.match(cacheKey);
      if (cached) {
        const res = new Response(isHead ? null : cached.body, cached);
        res.headers.set('cf-cache-status', 'HIT');
        return res;
      }
    } catch {}
  }

  // 2. Check Worker isolate memory (RAM cache)
  const gScope = globalThis as any;
  const now = Date.now();
  const ramCacheTag = `${buildTag}:${catalogEpoch}:commerce`;
  if (!forceFresh && gScope.__wcg_sitemap_xml && gScope.__wcg_sitemap_tag === ramCacheTag && (now - (gScope.__wcg_sitemap_time || 0) < 30 * 60 * 1000)) {
    const cachedXml = String(gScope.__wcg_sitemap_xml);
    const res = new Response(isHead ? null : cachedXml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Sitemap-Source': 'isolate-cache',
      },
    });
    if (cfCache && ctx.waitUntil && cachedXml.length > 50) {
      try {
        const toCacheSitemap = new Response(cachedXml, {
          status: 200,
          headers: res.headers,
        });
        ctx.waitUntil(Promise.resolve(cfCache.put(cacheKey, toCacheSitemap)).catch(() => {}));
      } catch {}
    }
    return res;
  }

  // 3. Rebuild real-time sitemap XML containing only Universal Mall commercial routes from D1
  try {
    const xml = await generateDynamicSitemapXml(env, getStaticPolicyEntries);
    gScope.__wcg_sitemap_xml = xml;
    gScope.__wcg_sitemap_tag = ramCacheTag;
    gScope.__wcg_sitemap_time = now;

    const res = new Response(isHead ? null : xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Sitemap-Source': 'live-d1',
      },
    });

    if (cfCache && ctx.waitUntil && xml && xml.length > 50) {
      try {
        const toCacheSitemap = new Response(xml, {
          status: 200,
          headers: res.headers,
        });
        ctx.waitUntil(Promise.resolve(cfCache.put(cacheKey, toCacheSitemap)).catch(() => {}));
      } catch {}
    }
    return res;
  } catch (err: any) {
    console.error('[Worker] Dynamic sitemap generation error:', err);
    return await env.ASSETS.fetch(request);
  }
}

/**
 * Generate dynamic sitemap XML containing only Universal Mall commercial routes (0 legacy game news/giftcodes)
 */
export async function generateDynamicSitemapXml(
  env: Env,
  getStaticPolicyEntries?: (baseUrl: string) => SitemapEntry[]
): Promise<string> {
  const BASE_URL = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');
  const todayStr = new Date().toISOString().slice(0, 10);

  let d1Giveaways: any[] = [];
  let d1Sellers: Array<{ slug: string; updated_at?: string | null }> = [];
  let d1SellerProducts: Array<{ id: string; updated_at?: string | null }> = [];

  if (env.DB) {
    try {
      const [gwRes, sellersRes, sellerProductsRes] = await Promise.allSettled([
        env.DB.prepare(
          "SELECT id, created_at, updated_at, start_time FROM giveaways WHERE UPPER(COALESCE(status, 'ACTIVE')) NOT IN ('DELETED', 'ENDED', 'PAUSED', 'CLOSED') AND COALESCE(is_active, 1) = 1 ORDER BY COALESCE(updated_at, start_time, created_at) DESC LIMIT 200"
        ).all<any>().catch(async () =>
          await env.DB!.prepare(
            "SELECT id, created_at, updated_at, start_time FROM giveaways WHERE UPPER(COALESCE(status, 'ACTIVE')) NOT IN ('DELETED', 'ENDED', 'PAUSED', 'CLOSED') ORDER BY COALESCE(updated_at, start_time, created_at) DESC LIMIT 200"
          ).all<any>()
        ),

        env.DB.prepare(
          "SELECT slug, updated_at FROM sellers WHERE status IN ('ACTIVE', 'TRIAL') AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500"
        ).all<{ slug: string; updated_at?: string | null }>(),

        env.DB.prepare(
          "SELECT sp.id, sp.updated_at FROM seller_products sp INNER JOIN sellers s ON s.id = sp.seller_id WHERE sp.status IN ('APPROVED', 'ACTIVE') AND sp.deleted_at IS NULL AND COALESCE(sp.is_paused, 0) = 0 AND s.status IN ('ACTIVE', 'TRIAL') AND s.deleted_at IS NULL ORDER BY sp.updated_at DESC LIMIT 1000"
        ).all<{ id: string; updated_at?: string | null }>().catch(async () =>
          await env.DB!.prepare(
            "SELECT id, updated_at FROM seller_products WHERE status IN ('APPROVED', 'ACTIVE') AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000"
          ).all<{ id: string; updated_at?: string | null }>()
        ),
      ]);

      if (gwRes.status === 'fulfilled' && gwRes.value?.results) {
        d1Giveaways = gwRes.value.results;
      }

      if (sellersRes.status === 'fulfilled' && sellersRes.value?.results) {
        d1Sellers = sellersRes.value.results;
      }

      if (sellerProductsRes.status === 'fulfilled' && sellerProductsRes.value?.results) {
        d1SellerProducts = sellerProductsRes.value.results;
      }
    } catch (dbErr) {
      console.warn('[generateDynamicSitemapXml] D1 query error:', dbErr);
    }
  }

  let latestGwTime = 0;
  const giveawayUrls: SitemapEntry[] = [];
  for (const gw of d1Giveaways) {
    const gwId = String(gw?.id || '').trim();
    if (!gwId) continue;
    const gwTime = Math.max(parseDateMs(gw.updated_at), parseDateMs(gw.start_time), parseDateMs(gw.created_at));
    if (gwTime > latestGwTime) latestGwTime = gwTime;
    const gwLastmod = formatDate(gwTime || new Date('2026-10-25T00:00:00Z').getTime(), todayStr);
    giveawayUrls.push({
      loc: `${BASE_URL}/giveaways/${encodeURIComponent(gwId)}`,
      lastmod: gwLastmod,
      changefreq: 'daily',
      priority: '0.8',
    });
  }

  let latestMarketplaceTime = 0;
  const sellerUrls: SitemapEntry[] = [];
  for (const sRow of d1Sellers) {
    const sSlug = String(sRow?.slug || '').trim();
    if (!sSlug) continue;
    const sTime = parseDateMs(sRow?.updated_at);
    if (sTime > latestMarketplaceTime) latestMarketplaceTime = sTime;
    const sLastmod = formatDate(sTime, todayStr);
    const encodedSlug = encodeURIComponent(sSlug);
    sellerUrls.push({
      loc: `${BASE_URL}/gian-hang/${encodedSlug}`,
      lastmod: sLastmod,
      changefreq: 'daily',
      priority: '0.8',
    });
    sellerUrls.push({
      loc: `${BASE_URL}/vi/gian-hang/${encodedSlug}`,
      lastmod: sLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
    sellerUrls.push({
      loc: `${BASE_URL}/en/gian-hang/${encodedSlug}`,
      lastmod: sLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
  }

  const sellerProductUrls: SitemapEntry[] = [];
  for (const pRow of d1SellerProducts) {
    const pId = String(pRow?.id || '').trim();
    if (!pId) continue;
    const pTime = parseDateMs(pRow?.updated_at);
    if (pTime > latestMarketplaceTime) latestMarketplaceTime = pTime;
    const pLastmod = formatDate(pTime, todayStr);
    const encodedPid = encodeURIComponent(pId);
    sellerProductUrls.push({
      loc: `${BASE_URL}/product/${encodedPid}`,
      lastmod: pLastmod,
      changefreq: 'daily',
      priority: '0.8',
    });
    sellerProductUrls.push({
      loc: `${BASE_URL}/vi/san-pham/${encodedPid}`,
      lastmod: pLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
  }

  const homeLastmod = formatDate(Math.max(latestGwTime, latestMarketplaceTime), todayStr);
  const storeLastmod = formatDate(latestMarketplaceTime, todayStr);
  const gwIndexLastmod = formatDate(latestGwTime || latestMarketplaceTime, todayStr);

  const sitemapMap = new Map<string, SitemapEntry>();

  const addEntry = (item: SitemapEntry) => {
    if (!item || !item.loc) return;
    sitemapMap.set(item.loc, item);
  };

  // 1. Static Core Pages & 6-Language Storefront / Price-Comparison Hubs
  const sitemapLangPrefixes = ['', '/en', '/zh', '/th', '/vi', '/lo', '/ru'];
  for (const prefix of sitemapLangPrefixes) {
    addEntry({
      loc: `${BASE_URL}${prefix}/`,
      priority: prefix ? '0.95' : '1.0',
      changefreq: 'daily',
      lastmod: homeLastmod,
    });
  }
  addEntry({ loc: `${BASE_URL}/giveaways`, priority: '0.9', changefreq: 'daily', lastmod: gwIndexLastmod });
  addEntry({ loc: `${BASE_URL}/store`, priority: '0.9', changefreq: 'daily', lastmod: storeLastmod });
  addEntry({ loc: `${BASE_URL}/vi/store`, priority: '0.85', changefreq: 'daily', lastmod: storeLastmod });
  addEntry({ loc: `${BASE_URL}/en/store`, priority: '0.85', changefreq: 'daily', lastmod: storeLastmod });
  for (const prefix of sitemapLangPrefixes) {
    addEntry({
      loc: `${BASE_URL}${prefix}/san-gia`,
      priority: prefix ? '0.8' : '0.85',
      changefreq: 'daily',
      lastmod: storeLastmod,
    });
    addEntry({
      loc: `${BASE_URL}${prefix}${prefix === '/vi' ? '/tinh-nang-san' : '/features'}`,
      priority: prefix ? '0.8' : '0.85',
      changefreq: 'weekly',
      lastmod: storeLastmod,
    });
  }
  addEntry({ loc: `${BASE_URL}/utilities`, priority: '0.9', changefreq: 'daily', lastmod: '2026-10-27' });

  if (getStaticPolicyEntries) {
    for (const entry of getStaticPolicyEntries(BASE_URL)) {
      addEntry(entry);
    }
  }

  // 2. Active Commercial Giveaways
  for (const gwUrl of giveawayUrls) addEntry(gwUrl);

  // 3. Active & Trial Sellers
  for (const sUrl of sellerUrls) addEntry(sUrl);

  // 4. Approved & Active Marketplace Products
  for (const pUrl of sellerProductUrls) addEntry(pUrl);

  const allEntries = Array.from(sitemapMap.values());
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    allEntries.map((u) => `  <url>\n    <loc>${escapeSitemapXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n') +
    `\n</urlset>`;
}
