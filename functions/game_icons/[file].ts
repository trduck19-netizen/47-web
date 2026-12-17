/**
 * Cloudflare Pages Functions - Direct Game Icon Serving Endpoint
 * Route: /game_icons/[file]
 * 
 * Ensures reliable game icon image delivery:
 * 1. Check Edge Cache
 * 2. Query D1 uploaded_game_icons override table
 * 3. Fall back to Static Assets if not found in D1
 */

import {
  buildLegacyPortalGoneResponse,
  hasActiveCommercialProductForIcon,
  isExemptCommercialAssetPath,
  isLegacyGamePortalEnabled,
} from '../services/legacy_gate_service';

interface Env {
  DB?: D1Database;
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>;
  };
  ENABLE_LEGACY_GAME_PORTAL?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
};

const ICON_CACHE_CONTROL = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';
const NOT_FOUND_CACHE_CONTROL = 'no-store, no-cache, must-revalidate, max-age=0';

function isValidImageResponse(res: Response | null | undefined): res is Response {
  if (!res || res.status !== 200) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.startsWith('image/');
}

export const onRequestOptions = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestGet = async (context: {
  request: Request;
  env: Env;
  params: { file?: string };
  waitUntil: (p: Promise<any>) => void;
}) => {
  const { request, env, params, waitUntil } = context;
  const filename = (params.file || '').trim();

  // Prevent path traversal
  if (
    !filename ||
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('%2e') ||
    filename.includes('%2f') ||
    filename.includes('%5c')
  ) {
    return new Response('Not Found', { status: 404 });
  }
  const dotIndex = filename.lastIndexOf('.');
  const slug = (dotIndex >= 0 ? filename.slice(0, dotIndex) : filename).toLowerCase().trim();
  const isThumb = slug.includes('-thumb');
  const baseSlug = slug.replace(/-thumb(?:-256)?$/i, '');

  if (!isExemptCommercialAssetPath(filename) && !isLegacyGamePortalEnabled(env)) {
    const isActiveProductIcon = await hasActiveCommercialProductForIcon(env.DB, baseSlug);
    if (!isActiveProductIcon) {
      return buildLegacyPortalGoneResponse(CORS_HEADERS);
    }
  }

  // 1. Check Cloudflare Edge Cache (bypass when client requests ?nocache/?fresh or Cache-Control: no-cache)
  const urlObj = new URL(request.url);
  const bypassCache = urlObj.searchParams.has('nocache') ||
                      urlObj.searchParams.has('fresh') ||
                      request.headers.get('Cache-Control')?.includes('no-cache');
  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheKey = cache ? new Request(request.url, { method: 'GET' }) : null;
  if (cache && cacheKey && !bypassCache) {
    try {
      const cached = await cache.match(cacheKey);
      if (isValidImageResponse(cached)) {
        return cached;
      }
    } catch {}
  }

  // 2. Check D1 uploaded_game_icons first (latest uploaded icon overrides older static assets)
  // Defensive exception: idle-cat-gunner has an optimized 24.4 KiB static Edge Asset; skip the legacy 275 KiB D1 copy
  if (env.DB && baseSlug !== 'idle-cat-gunner') {
    try {
      // For thumbnails, match the exact thumbnail slug in D1 ONLY without falling back to baseSlug
      const row: any = isThumb
        ? await env.DB.prepare('SELECT content_type, image_base64, size_bytes FROM uploaded_game_icons WHERE slug = ? LIMIT 1').bind(slug).first()
        : await env.DB.prepare('SELECT content_type, image_base64, size_bytes FROM uploaded_game_icons WHERE slug = ? OR slug = ? LIMIT 1').bind(slug, baseSlug).first();

      if (row && row.image_base64) {
        const cleanB64 = String(row.image_base64).replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
        const binaryStr = atob(cleanB64);
        const len = binaryStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        const cacheControl = ICON_CACHE_CONTROL;

        const rawRowContentType =
          typeof row.content_type === 'string' ? row.content_type.split(';')[0].trim().toLowerCase() : '';
        const safeRowContentType = /^image\/[a-z0-9.+-]+$/.test(rawRowContentType)
          ? rawRowContentType
          : 'image/webp';
        const contentType = filename.toLowerCase().endsWith('.webp') ? 'image/webp' : safeRowContentType;
        const headers = new Headers({
          ...CORS_HEADERS,
          'Content-Type': contentType,
          'Content-Length': len.toString(),
          'Cache-Control': cacheControl,
          'X-Content-Type-Options': 'nosniff',
          'X-Icon-Source': 'd1-uploaded',
        });

        const iconResponse = new Response(bytes, { status: 200, headers });

        if (cache && cacheKey) {
          waitUntil(cache.put(cacheKey, iconResponse.clone()));
        }

        return iconResponse;
      }
    } catch (err) {
      console.warn('[GameIconFunction] D1 read error:', err);
    }
  }

  // 3. If not in D1, try static assets (MUST verify image/* content-type to block 200 text/html SPA fallback)
  // Store in Edge Cache (cache.put) so subsequent hits serve directly from CDN with 0 D1 reads
  const cacheAndReturnStaticIcon = (rawRes: Response, sourceTag: string): Response => {
    const headers = new Headers(rawRes.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('Cache-Control', 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('X-Icon-Source', sourceTag);
    headers.delete('Set-Cookie');
    const outRes = new Response(rawRes.body, { status: 200, headers });
    if (cache && cacheKey) {
      waitUntil(Promise.resolve(cache.put(cacheKey, outRes.clone())).catch(() => {}));
    }
    return outRes;
  };

  if (env.ASSETS) {
    try {
      const assetRes = await env.ASSETS.fetch(request);
      if (isValidImageResponse(assetRes)) {
        return cacheAndReturnStaticIcon(assetRes, 'static-asset');
      }

      // Fallback 3a: If -thumb-256.webp is missing in static assets, try -thumb.webp (lightweight 128px)
      if (filename.toLowerCase().endsWith('-thumb-256.webp')) {
        const thumbUrl = new URL(request.url);
        thumbUrl.pathname = `/game_icons/${baseSlug}-thumb.webp`;
        const thumbRes = await env.ASSETS.fetch(new Request(thumbUrl, request));
        if (isValidImageResponse(thumbRes)) {
          return cacheAndReturnStaticIcon(thumbRes, 'static-asset-thumb');
        }
      }

      // Fallback 3b: If .jpg / .jpeg / .png is missing in static assets, serve the corresponding .webp
      if (/\.(jpg|jpeg|png)$/i.test(filename)) {
        const webpUrl = new URL(request.url);
        webpUrl.pathname = `/game_icons/${baseSlug}.webp`;
        const webpRes = await env.ASSETS.fetch(new Request(webpUrl, request));
        if (isValidImageResponse(webpRes)) {
          return cacheAndReturnStaticIcon(webpRes, 'static-asset-webp');
        }
      }
    } catch (err) {
      console.warn('[GameIconFunction] Asset fetch error:', err);
    }
  }

  return new Response('Icon not found', {
    status: 404,
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': NOT_FOUND_CACHE_CONTROL,
    },
  });
};
