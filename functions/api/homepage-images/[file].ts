/**
 * Cloudflare Pages Functions - Homepage Section Image Serving Endpoint
 * Route: /api/homepage-images/[file]
 * 
 * Serves homepage section images with Edge Caching optimization:
 * - Edge Cache qua Cloudflare Cache API (caches.default)
 * - Queries Cloudflare D1 table homepage_section_images
 * - Immutable header: Cache-Control: public, max-age=31536000, immutable
 */

import { decode } from 'imagescript';

interface Env {
  DB?: D1Database;
  ASSETS?: {
    fetch: (request: Request) => Promise<Response>;
  };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
};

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
  const rawFile = (params.file || '').trim();

  // Prevent path traversal attacks
  if (
    !rawFile ||
    rawFile.includes('..') ||
    rawFile.includes('/') ||
    rawFile.includes('\\') ||
    rawFile.includes('%2e') ||
    rawFile.includes('%2f') ||
    rawFile.includes('%5c')
  ) {
    return new Response('Not Found', { status: 404 });
  }

  // 1. Check Cloudflare Edge Cache
  const urlObj = new URL(request.url);
  const bypassCache = urlObj.searchParams.has('nocache') ||
                      urlObj.searchParams.has('fresh') ||
                      request.headers.get('Cache-Control')?.includes('no-cache');
  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheKey = cache ? new Request(request.url, { method: 'GET' }) : null;

  if (cache && cacheKey && !bypassCache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return cached;
      }
    } catch {}
  }

  // 2. Query D1 table homepage_section_images
  if (!env.DB) {
    return new Response('Database Unavailable', { status: 503 });
  }

  try {
    const row = await env.DB
      .prepare('SELECT id, file_name, content_type, image_base64, size_bytes, is_compressed FROM homepage_section_images WHERE id = ? LIMIT 1')
      .bind(rawFile)
      .first<any>();

    if (!row || !row.image_base64) {
      return new Response('Image Not Found', { status: 404 });
    }

    // Decode Base64 to binary bytes
    const cleanB64 = String(row.image_base64).replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
    const binaryStr = atob(cleanB64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    let finalBytes = bytes;
    let finalContentType = row.content_type || (rawFile.endsWith('.webp') ? 'image/webp' : 'image/jpeg');

    // Support only 3 fixed resize tiers ?w=480 | 800 | 1200 for responsive srcSet (prevents CPU/Cache-Key DoS)
    const ALLOWED_RESIZE_WIDTHS = new Set([480, 800, 1200]);
    const reqWidth = parseInt(urlObj.searchParams.get('w') || '0', 10);
    if (ALLOWED_RESIZE_WIDTHS.has(reqWidth)) {
      try {
        const decoded: any = await decode(bytes);
        if (decoded && decoded.width > reqWidth) {
          const targetHeight = Math.max(1, Math.round((decoded.height * reqWidth) / decoded.width));
          decoded.resize(reqWidth, targetHeight);
          const quality = reqWidth <= 480 ? 70 : (reqWidth <= 800 ? 75 : 80);
          let encoded = await decoded.encodeWebP({ quality, effort: 4 });
          // Monotonic Byte Guard: ensure the resized image is smaller than the original in bytes
          if (encoded.length >= bytes.length) {
            const reEncoded = await decoded.encodeWebP({ quality: Math.max(45, quality - 20), effort: 4 });
            if (reEncoded.length < bytes.length) {
              encoded = reEncoded;
            }
          }
          finalBytes = encoded;
          finalContentType = 'image/webp';
        }
      } catch (resizeErr) {
        // Safe fallback to original image if resizing fails
        console.warn('[Image Resize] Fallback to original image:', resizeErr);
      }
    }

    const headers = new Headers({
      ...CORS_HEADERS,
      'Content-Type': finalContentType,
      'Content-Length': finalBytes.length.toString(),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'X-Image-Source': 'd1-homepage-section-images',
      'X-Image-Compressed': String(row.is_compressed || 0),
    });

    const imageResponse = new Response(finalBytes, { status: 200, headers });

    // Store in Edge Cache for subsequent requests
    if (cache && cacheKey && !bypassCache) {
      waitUntil(cache.put(cacheKey, imageResponse.clone()));
    }

    return imageResponse;
  } catch (err: any) {
    return new Response(`Error serving image: ${err?.message || 'Internal Server Error'}`, { status: 500 });
  }
};
