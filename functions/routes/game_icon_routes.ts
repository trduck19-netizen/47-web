import type { Env } from './route_types';
import {
  buildLegacyPortalGoneResponse,
  hasActiveCommercialProductForIcon,
  isExemptCommercialAssetPath,
  isLegacyGamePortalEnabled,
} from '../services/legacy_gate_service';

export interface GameIconStaticAssetOpts {
  cache: any;
  cacheKey: Request | null;
  buildTag: string;
  baseSlug: string;
  filename: string;
  isValidImageResponse: (res: Response | null | undefined) => res is Response;
}

export interface GameIconStaticAssetHandlers {
  fetchStaticAsset: (
    request: Request,
    env: Env,
    ctx: ExecutionContext,
    opts: GameIconStaticAssetOpts
  ) => Promise<Response | null>;
  finalizeHeadResponse: (res: Response, isHeadRequest: boolean) => Response;
}

/**
 * Directly serves game icon files from Cloudflare Pages static assets or Cloudflare D1
 * Route: /game_icons/<slug>.<ext>
 * Ensures uploaded images render immediately without requiring a redeploy.
 * Supports 30-day Edge Cache (zero D1 reads for repeated requests).
 */
export async function handleGameIconRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  pathname: string,
  staticHandlers: GameIconStaticAssetHandlers
): Promise<Response> {
  const filename = pathname.replace(/^\/game_icons\//, '').trim();

  // Prevent path traversal: reject .., /, \, %2f, %5c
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
      return buildLegacyPortalGoneResponse();
    }
  }

  // 1. Check Cloudflare Edge Cache (keyed by __BUILD_ID__ to automatically isolate stale cache across deploys)
  const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'live';
  const urlObj = new URL(request.url);
  const bypassCache = urlObj.searchParams.has('nocache') ||
                      urlObj.searchParams.has('fresh') ||
                      request.headers.get('Cache-Control')?.includes('no-cache');
  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheUrl = new URL(request.url);
  cacheUrl.searchParams.set('b', buildTag);
  const cacheKey = cache ? new Request(cacheUrl.toString(), { method: 'GET' }) : null;
  const isValidImageResponse = (res: Response | null | undefined): res is Response => {
    if (!res || res.status !== 200) return false;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    return ct.startsWith('image/');
  };

  const isHeadRequest = request.method.toUpperCase() === 'HEAD';

  if (cache && cacheKey && !bypassCache) {
    try {
      const cached = await cache.match(cacheKey);
      if (isValidImageResponse(cached)) {
        return staticHandlers.finalizeHeadResponse(cached, isHeadRequest);
      }
    } catch {}
  }

  // 2. Query D1 uploaded_game_icons first (strictly prioritize latest uploaded icon over older static files)
  // Defensive exception: idle-cat-gunner has an optimized 24.4 KiB static Edge Asset; skip legacy 275 KiB D1 copy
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

        const cacheControl = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400';

        const rawRowContentType =
          typeof row.content_type === 'string' ? row.content_type.split(';')[0].trim().toLowerCase() : '';
        const safeRowContentType = /^image\/[a-z0-9.+-]+$/.test(rawRowContentType)
          ? rawRowContentType
          : 'image/webp';
        const contentType = filename.toLowerCase().endsWith('.webp') ? 'image/webp' : safeRowContentType;
        const headers = new Headers({
          'Content-Type': contentType,
          'Content-Length': len.toString(),
          'Cache-Control': cacheControl,
          'Access-Control-Allow-Origin': '*',
          'X-Content-Type-Options': 'nosniff',
          'X-Icon-Source': 'd1-uploaded',
          'X-Build-Id': buildTag,
        });

        if (isHeadRequest) {
          if (cache && cacheKey) {
            ctx.waitUntil(Promise.resolve(cache.put(cacheKey, new Response(bytes, { status: 200, headers }))).catch(() => {}));
          }
          return new Response(null, { status: 200, headers });
        }

        const iconResponse = new Response(bytes, { status: 200, headers });

        if (cache && cacheKey) {
          ctx.waitUntil(Promise.resolve(cache.put(cacheKey, iconResponse.clone())).catch(() => {}));
        }

        return iconResponse;
      }
    } catch (err) {
      console.warn('[GameIconRoute] D1 read error for uploaded_game_icons:', err);
    }
  }

  // 3. Static asset fallback (MUST verify image/* content-type to block 200 text/html SPA fallback)
  // Store in Edge Cache (cache.put) after first static read so repeated requests hit Edge Cache with 0 D1 reads
  try {
    const staticAssetRes = await staticHandlers.fetchStaticAsset(request, env, ctx, {
      cache,
      cacheKey,
      buildTag,
      baseSlug,
      filename,
      isValidImageResponse,
    });
    if (staticAssetRes) {
      return staticAssetRes;
    }
  } catch {}

  return new Response('Icon not found', {
    status: 404,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    },
  });
}
