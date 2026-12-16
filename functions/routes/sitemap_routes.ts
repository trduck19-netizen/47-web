import { getMultipleSettingsD1 } from '../services/d1_service';
import { isNewsArticlePubliclyVisible } from '../services/news_visibility_service';
import fallbackGiveawaysData from '../../src/data/giveaways.json';
import fallbackGamesData from '../data/compact_games_fallback.json';
import fallbackCodesData from '../data/compact_fallback_codes.json';
import type { Env, SitemapEntry } from './route_types';
import { isLegacyGamePortalEnabled } from '../services/legacy_gate_service';

/**
 * Danh sách bí danh (aliases) chuẩn hóa về Slug chính để tránh Google index trùng lặp
 */
const GAME_CANONICAL_ALIASES: Record<string, string> = {
  'dau-truong-chan-ly-mobile': 'dau-truong-chan-ly',
  'ta-la-hac-ngo-khong-vplay': 'ta-la-hac-ngo-khong',
  'tam-quoc-huyen-tuong': 'tam-quoc-huyen-tuong-vng',
  'x-wukong-dai-chien-tam-gioi': 'x-wukong',
  'huyen-thoai-hai-tac': 'pirate-legends',
  'seven-deadly-sins-grand-cross': 'the-seven-deadly-sins-grand-cross',
  'where-winds-meet-mobile': 'yen-van-thap-luc-thanh',
  'loan-the-3q': 'loan-the-3q-than-ma-lenh-oeg',
};

const TOPIC_CLUSTERS = [
  {
    slug: 'kiem-hiep-tien-hiep',
    name: 'Kiếm Hiệp & Tiên Hiệp',
    match: (c: string) => /kiếm hiệp|tiên hiệp|võ hiệp|tu tiên/i.test(c),
  },
  {
    slug: 'nhap-vai-gacha-anime',
    name: 'Nhập Vai Gacha & Anime',
    match: (c: string) => /anime|gacha|waifu/i.test(c),
  },
  {
    slug: 'ban-sung-sinh-ton',
    name: 'Bắn Súng & Sinh Tồn',
    match: (c: string) => /bắn súng|sinh tồn|battle royale/i.test(c),
  },
  {
    slug: 'tam-quoc-chien-thuat',
    name: 'Tam Quốc & Chiến Thuật',
    match: (c: string) => /tam quốc|chiến thuật|chiến lược|slg|đế chế|thẻ tướng/i.test(c),
  },
  {
    slug: 'roblox-mini-game',
    name: 'Roblox & Mini Game',
    match: (c: string) => /roblox|mini game/i.test(c),
  },
  {
    slug: 'nhap-vai-mmorpg',
    name: 'Nhập Vai & MMORPG',
    match: (c: string) => /mmorpg|nhập vai|arpg/i.test(c),
  },
];

export function getClusterSlug(category: string = ''): string {
  const c = String(category || '').toLowerCase();
  for (const cluster of TOPIC_CLUSTERS) {
    if (cluster.match(c)) return cluster.slug;
  }
  return 'nhap-vai-mmorpg';
}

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
 * Xử lý request sitemap.xml động với chiến lược bộ đệm đa tầng (RAM Isolate + Edge Cache)
 */
export async function handleDynamicSitemap(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  getStaticPolicyEntries?: (baseUrl: string) => SitemapEntry[]
): Promise<Response> {
  const url = new URL(request.url);
  const isHead = request.method === 'HEAD';

  // Cổng quản trị admin-universal-mall không lập chỉ mục SEO — trả urlset rỗng 200 thay vì 404/lẫn URL shop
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

  const legacyEnabled = isLegacyGamePortalEnabled(env);
  const cfCache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  const cacheKey = new Request(`https://universal-mall-shop.pages.dev/__edge_cache_v/${buildTag}/sitemap.xml?lg=${legacyEnabled ? '1' : '0'}`, { method: 'GET' });

  // 1. Kiểm tra Cloudflare Edge Cache nếu không yêu cầu fresh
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

  // 2. Kiểm tra bộ nhớ Worker isolate (RAM cache)
  const gScope = globalThis as any;
  const now = Date.now();
  const ramCacheTag = `${buildTag}:${legacyEnabled ? '1' : '0'}`;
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

  // 3. Tái tạo sitemap XML thời gian thực từ D1 + Fallback State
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
    console.error('[Worker] Lỗi tạo sitemap động:', err);
    return await env.ASSETS.fetch(request);
  }
}

/**
 * Tạo nội dung sitemap XML động với lastmod thực tế từ D1 và fallbacks
 */
export async function generateDynamicSitemapXml(
  env: Env,
  getStaticPolicyEntries?: (baseUrl: string) => SitemapEntry[]
): Promise<string> {
  const BASE_URL = (env?.SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');
  const todayStr = new Date().toISOString().slice(0, 10);
  const legacyEnabled = isLegacyGamePortalEnabled(env);

  const maxCodeTimeBySlug = new Map<string, number>();

  // 1. Nạp timestamp ban đầu từ fallbackCodesData (chỉ khi legacy portal bật)
  if (legacyEnabled && Array.isArray(fallbackCodesData)) {
    for (const c of fallbackCodesData as any[]) {
      if (!c) continue;
      const slug = String(c.gameSlug || c.slug || c.gameId || '').trim().toLowerCase();
      if (!slug) continue;
      const t = parseDateMs(c.added_at || c.updated_at || c.created_at);
      if (t > 0 && t > (maxCodeTimeBySlug.get(slug) || 0)) {
        maxCodeTimeBySlug.set(slug, t);
      }
    }
  }

  let d1Games: any[] = [];
  let d1Giveaways: any[] = [];
  let newsArticles: any[] = [];
  let d1Sellers: Array<{ slug: string; updated_at?: string | null }> = [];
  let d1SellerProducts: Array<{ id: string; updated_at?: string | null }> = [];

  if (env.DB) {
    try {
      const [codesRes, settingsRes, gamesRes, gwRes, sellersRes, sellerProductsRes] = await Promise.allSettled([
        legacyEnabled
          ? env.DB.prepare(
              'SELECT game_slug, MAX(COALESCE(added_at, created_at)) as max_time FROM codes GROUP BY game_slug'
            ).all<any>()
          : Promise.resolve({ results: [] as any[] }),

        getMultipleSettingsD1(env.DB, [
          'wcg_news_articles_v1',
          ...(legacyEnabled
            ? [
                'wcg_admin_custom_free_codes_v1',
                'wcg_admin_free_codes_v5',
                'wcg_admin_free_codes_v4',
                'wcg_admin_games_v5',
                'wcg_games_catalog_v2',
              ]
            : []),
        ]),

        legacyEnabled
          ? env.DB.prepare(
              "SELECT id, name, slug, publisher, category, is_active, status, created_at, updated_at, last_code_at FROM games WHERE is_active = 1 AND (status IS NULL OR UPPER(status) IN ('ACTIVE', 'PUBLISHED', 'APPROVED'))"
            ).all<any>()
          : Promise.resolve({ results: [] as any[] }),

        env.DB.prepare(
          "SELECT id, created_at, updated_at, start_time FROM giveaways WHERE status != 'DELETED'"
        ).all<any>(),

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

      if (codesRes.status === 'fulfilled' && codesRes.value?.results) {
        for (const row of codesRes.value.results) {
          const s = String(row.game_slug || '').trim().toLowerCase();
          const t = parseDateMs(row.max_time);
          if (s && t > 0 && t > (maxCodeTimeBySlug.get(s) || 0)) {
            maxCodeTimeBySlug.set(s, t);
          }
        }
      }

      if (settingsRes.status === 'fulfilled' && settingsRes.value) {
        const settings = settingsRes.value;
        const customCodes = settings['wcg_admin_custom_free_codes_v1'];
        if (Array.isArray(customCodes)) {
          for (const item of customCodes) {
            const s = String(item.gameSlug || item.game_slug || item.slug || '').trim().toLowerCase();
            const t = parseDateMs(item.added_at || item.added || item.updatedAt || item.updated_at || item.createdAt || item.created_at || item.timestamp);
            if (s && t > 0 && t > (maxCodeTimeBySlug.get(s) || 0)) {
              maxCodeTimeBySlug.set(s, t);
            }
          }
        }

        const d1CrawlerCodes = settings['wcg_admin_free_codes_v5'] || settings['wcg_admin_free_codes_v4'];
        if (Array.isArray(d1CrawlerCodes)) {
          for (const item of d1CrawlerCodes) {
            const s = String(item.gameSlug || item.game_slug || item.slug || '').trim().toLowerCase();
            const t = parseDateMs(item.added_at || item.added || item.updatedAt || item.updated_at || item.createdAt || item.created_at || item.timestamp);
            if (s && t > 0 && t > (maxCodeTimeBySlug.get(s) || 0)) {
              maxCodeTimeBySlug.set(s, t);
            }
          }
        }

        if (Array.isArray(settings['wcg_news_articles_v1'])) {
          newsArticles = settings['wcg_news_articles_v1'];
        }

        const d1AdminGames = settings['wcg_admin_games_v5'];
        if (Array.isArray(d1AdminGames)) {
          for (const ag of d1AdminGames) {
            if (ag && (ag.slug || ag.id)) {
              d1Games.push(ag);
            }
          }
        }
      }

      if (gamesRes.status === 'fulfilled' && gamesRes.value?.results) {
        d1Games.push(...gamesRes.value.results);
      }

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
      console.warn('[generateDynamicSitemapXml] Lỗi truy vấn D1:', dbErr);
    }
  }

  const getEffectiveCodeTime = (rawSlug: string, rawId?: string): number => {
    const s1 = String(rawSlug || '').trim().toLowerCase();
    const s2 = s1.replace(/-mobile$/i, '');
    const s3 = String(rawId || '').trim().toLowerCase();
    const canon = GAME_CANONICAL_ALIASES[s1] || s1;
    const isWwm = s1 === 'yen-van-thap-luc-thanh' || s1 === 'where-winds-meet' || s1 === 'where-winds-meet-mobile';
    const isTienNghich = s1 === 'tien-nghich' || s1 === 'tien-nghich-mobile';
    const isKiemDe = s1 === 'kiem-de' || s1 === 'kiem-de-origin';
    const isDttl = s1 === 'dau-truong-chan-ly' || s1 === 'dau-truong-chan-ly-mobile';
    const isSds = s1 === 'the-seven-deadly-sins-grand-cross' || s1 === 'seven-deadly-sins-grand-cross';
    const isTqht = s1 === 'tam-quoc-huyen-tuong-vng' || s1 === 'tam-quoc-huyen-tuong';
    const isWukong = s1 === 'x-wukong' || s1 === 'x-wukong-dai-chien-tam-gioi';
    const isHkht = s1 === 'pirate-legends' || s1 === 'huyen-thoai-hai-tac';
    const isHnk = s1 === 'ta-la-hac-ngo-khong' || s1 === 'ta-la-hac-ngo-khong-vplay';

    return Math.max(
      maxCodeTimeBySlug.get(s1) || 0,
      maxCodeTimeBySlug.get(s2) || 0,
      maxCodeTimeBySlug.get(s3) || 0,
      maxCodeTimeBySlug.get(canon) || 0,
      isWwm ? (maxCodeTimeBySlug.get('where-winds-meet-mobile') || maxCodeTimeBySlug.get('yen-van-thap-luc-thanh') || maxCodeTimeBySlug.get('where-winds-meet') || 0) : 0,
      isTienNghich ? (maxCodeTimeBySlug.get('tien-nghich-mobile') || maxCodeTimeBySlug.get('tien-nghich') || 0) : 0,
      isKiemDe ? (maxCodeTimeBySlug.get('kiem-de-origin') || maxCodeTimeBySlug.get('kiem-de') || 0) : 0,
      isDttl ? (maxCodeTimeBySlug.get('dau-truong-chan-ly-mobile') || maxCodeTimeBySlug.get('dau-truong-chan-ly') || 0) : 0,
      isSds ? (maxCodeTimeBySlug.get('seven-deadly-sins-grand-cross') || maxCodeTimeBySlug.get('the-seven-deadly-sins-grand-cross') || 0) : 0,
      isTqht ? (maxCodeTimeBySlug.get('tam-quoc-huyen-tuong') || maxCodeTimeBySlug.get('tam-quoc-huyen-tuong-vng') || 0) : 0,
      isWukong ? (maxCodeTimeBySlug.get('x-wukong-dai-chien-tam-gioi') || maxCodeTimeBySlug.get('x-wukong') || 0) : 0,
      isHkht ? (maxCodeTimeBySlug.get('huyen-thoai-hai-tac') || maxCodeTimeBySlug.get('pirate-legends') || 0) : 0,
      isHnk ? (maxCodeTimeBySlug.get('ta-la-hac-ngo-khong-vplay') || maxCodeTimeBySlug.get('ta-la-hac-ngo-khong') || 0) : 0
    );
  };

  // Hợp nhất danh sách game (D1 + fallback)
  const gamesBySlug = new Map<string, any>();
  if (Array.isArray(fallbackGamesData)) {
    for (const g of fallbackGamesData as any[]) {
      if (g && (g.slug || g.id)) {
        const slug = String(g.slug || g.id).trim().toLowerCase();
        gamesBySlug.set(slug, g);
      }
    }
  }
  for (const g of d1Games) {
    if (g && (g.slug || g.id)) {
      const slug = String(g.slug || g.id).trim().toLowerCase();
      gamesBySlug.set(slug, { ...(gamesBySlug.get(slug) || {}), ...g });
    }
  }

  let latestGlobalGameOrCodeTime = 0;
  const clusterMaxTimes = new Map<string, number>();

  for (const [slug, game] of gamesBySlug.entries()) {
    if (!slug || GAME_CANONICAL_ALIASES[slug]) continue;
    if (game.is_active === 0 || game.is_active === false || game.status === 'DELETED' || game.status === 'INACTIVE') continue;

    const codeTime = getEffectiveCodeTime(slug, game.id);
    const maxTime = Math.max(
      codeTime,
      parseDateMs(game.updated_at),
      parseDateMs(game.created_at),
      parseDateMs(game.last_code_at)
    ) || new Date('2026-10-22T00:00:00Z').getTime();

    if (maxTime > latestGlobalGameOrCodeTime) {
      latestGlobalGameOrCodeTime = maxTime;
    }

    const clusterSlug = getClusterSlug(game.category);
    const prevClusterTime = clusterMaxTimes.get(clusterSlug) || 0;
    if (maxTime > prevClusterTime) {
      clusterMaxTimes.set(clusterSlug, maxTime);
    }
  }

  let latestNewsTime = 0;
  const newsUrls: SitemapEntry[] = [];
  const nowMs = Date.now();
  for (const a of newsArticles) {
    if (!a) continue;
    const aSlug = a.slug || a.id;
    if (!aSlug) continue;
    if (!isNewsArticlePubliclyVisible(a, undefined, nowMs)) {
      continue;
    }
    const aTime = Math.max(parseDateMs(a.updated_at), parseDateMs(a.published_at), parseDateMs(a.created_at));
    if (aTime > latestNewsTime) latestNewsTime = aTime;
    const aLastmod = formatDate(aTime || new Date('2026-10-13T00:00:00Z').getTime(), todayStr);
    newsUrls.push({
      loc: `${BASE_URL}/news/${encodeURIComponent(aSlug)}`,
      lastmod: aLastmod,
      changefreq: 'weekly',
      priority: '0.8',
    });
  }

  let latestGwTime = 0;
  const gwMap = new Map<string, any>();
  if (Array.isArray(fallbackGiveawaysData)) {
    for (const gw of fallbackGiveawaysData as any[]) {
      if (gw && gw.id) gwMap.set(String(gw.id), gw);
    }
  }
  for (const gw of d1Giveaways) {
    if (gw && gw.id) gwMap.set(String(gw.id), { ...(gwMap.get(String(gw.id)) || {}), ...gw });
  }

  const giveawayUrls: SitemapEntry[] = [];
  for (const [gwId, gw] of gwMap.entries()) {
    if (!gwId || gw.status === 'DELETED') continue;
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
    sellerProductUrls.push({
      loc: `${BASE_URL}/store?pkg=${encodeURIComponent(pId)}`,
      lastmod: pLastmod,
      changefreq: 'daily',
      priority: '0.75',
    });
  }

  const homeLastmod = formatDate(
    Math.max(latestGlobalGameOrCodeTime, latestNewsTime, latestGwTime, latestMarketplaceTime),
    todayStr
  );
  const storeLastmod = formatDate(
    Math.max(latestMarketplaceTime, latestGlobalGameOrCodeTime),
    todayStr
  );
  const azLastmod = formatDate(latestGlobalGameOrCodeTime, todayStr);
  const newsIndexLastmod = formatDate(latestNewsTime || latestGlobalGameOrCodeTime, todayStr);
  const suKienLastmod = formatDate(latestGwTime || latestGlobalGameOrCodeTime, todayStr);
  const gwIndexLastmod = formatDate(latestGwTime || latestGlobalGameOrCodeTime, todayStr);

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
  if (legacyEnabled) {
    addEntry({ loc: `${BASE_URL}/danh-sach-game-a-z`, priority: '0.9', changefreq: 'daily', lastmod: azLastmod });
    addEntry({ loc: `${BASE_URL}/ma-hom-nay`, priority: '0.9', changefreq: 'daily', lastmod: todayStr });
  }
  addEntry({ loc: `${BASE_URL}/news/`, priority: '0.9', changefreq: 'daily', lastmod: newsIndexLastmod });
  addEntry({ loc: `${BASE_URL}/su-kien`, priority: '0.9', changefreq: 'daily', lastmod: suKienLastmod });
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

  // 2. Chuyên Mục Thể Loại (Topic Clusters - chỉ khi legacy portal bật)
  if (legacyEnabled) {
    for (const c of TOPIC_CLUSTERS) {
      const clusterTime = clusterMaxTimes.get(c.slug) || latestGlobalGameOrCodeTime;
      const clusterLastmod = formatDate(clusterTime, todayStr);
      addEntry({
        loc: `${BASE_URL}/the-loai/${c.slug}`,
        priority: '0.85',
        changefreq: 'daily',
        lastmod: clusterLastmod,
      });
    }
  }

  // 3. Games URLs removed (routes /game/:slug redirect 301 to /)

  // 4. News Articles
  for (const nUrl of newsUrls) addEntry(nUrl);

  // 5. Giveaways
  for (const gwUrl of giveawayUrls) addEntry(gwUrl);

  // 6. Active & Trial Sellers
  for (const sUrl of sellerUrls) addEntry(sUrl);

  // 7. Approved & Active Marketplace Products
  for (const pUrl of sellerProductUrls) addEntry(pUrl);

  const allEntries = Array.from(sitemapMap.values());
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    allEntries.map((u) => `  <url>\n    <loc>${escapeSitemapXml(u.loc)}</loc>\n    <lastmod>${u.lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n') +
    `\n</urlset>`;
}
