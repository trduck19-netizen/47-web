import { verifyAdminAuth } from '../../../services/mission_service';
import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { decode } from 'imagescript';
import {
  checkSectionImageLimit,
  insertSectionImage,
  postInsertAtomicCheckAndRollback,
} from '../../../services/homepage_image_service';
import { secureRandomFloat } from '../../../services/secure_random';

interface Env {
  DB: D1Database;
  TINYPNG_API_KEY?: string;
  TINIFY_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

import {
  parseIpv4ToNumber,
  isPrivateIpv4,
  isPrivateIpv6,
  isSafeExternalUrl,
  resolveAndValidateHostDns,
  validateImageMagicBytes,
} from '../../../services/ssrf_service';

export {
  parseIpv4ToNumber,
  isPrivateIpv4,
  isPrivateIpv6,
  isSafeExternalUrl,
  resolveAndValidateHostDns,
  validateImageMagicBytes,
};
const detectImageMime = validateImageMagicBytes;

// Safely download external image: HEAD check for size & Content-Type, safe redirect following
async function fetchSafeExternalImage(
  initialUrl: string,
  maxHops = 3
): Promise<{ ok: boolean; bytes?: Uint8Array; contentType?: string; error?: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop < maxHops; hop++) {
    if (!isSafeExternalUrl(currentUrl)) {
      return { ok: false, error: 'Image URL blocked for security reasons (private IP / SSRF protection).' };
    }

    try {
      const urlObj = new URL(currentUrl);
      const dnsCheck = await resolveAndValidateHostDns(urlObj.hostname);
      if (!dnsCheck.ok) {
        return { ok: false, error: dnsCheck.error };
      }
    } catch {
      return { ok: false, error: 'Invalid URL.' };
    }

    // 1. Quick pre-check via HEAD
    try {
      const headRes = await fetch(currentUrl, {
        method: 'HEAD',
        headers: {
          'User-Agent': 'UniversalMall-ImageOptimizer/1.0',
          Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
      });

      if ([301, 302, 303, 307, 308].includes(headRes.status)) {
        const nextLoc = headRes.headers.get('Location');
        if (!nextLoc) return { ok: false, error: 'Redirect response missing Location header.' };
        currentUrl = new URL(nextLoc, currentUrl).toString();
        continue;
      }

      const contentLength = headRes.headers.get('Content-Length');
      if (contentLength && parseInt(contentLength, 10) > 10 * 1024 * 1024) {
        return { ok: false, error: 'External image exceeds the 10MB limit.' };
      }
      const cType = headRes.headers.get('Content-Type') || '';
      if (cType && !cType.toLowerCase().startsWith('image/')) {
        return { ok: false, error: `URL did not return a valid image (Content-Type: ${cType}).` };
      }
    } catch {
      // Fall back to GET if server does not support HEAD
    }

    // 2. Fetch full body via GET with manual redirects
    const getRes = await fetch(currentUrl, {
      headers: {
        'User-Agent': 'UniversalMall-ImageOptimizer/1.0',
        Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    });

    if ([301, 302, 303, 307, 308].includes(getRes.status)) {
      const nextLoc = getRes.headers.get('Location');
      if (!nextLoc) return { ok: false, error: 'Redirect response missing Location header.' };
      currentUrl = new URL(nextLoc, currentUrl).toString();
      continue;
    }

    if (!getRes.ok) {
      return { ok: false, error: `External server returned HTTP ${getRes.status}: ${getRes.statusText}` };
    }

    const cType = getRes.headers.get('Content-Type') || '';
    if (cType && !cType.toLowerCase().startsWith('image/')) {
      return { ok: false, error: `External URL is not an image (Content-Type: ${cType}).` };
    }

    const ab = await getRes.arrayBuffer();
    if (ab.byteLength > 10 * 1024 * 1024) {
      return { ok: false, error: 'Downloaded image exceeds the 10MB limit.' };
    }

    return {
      ok: true,
      bytes: new Uint8Array(ab),
      contentType: cType,
    };
  }

  return { ok: false, error: 'Too many redirects (exceeded 3 hops).' };
}

// Compute SHA-256 hash using native WebCrypto on Cloudflare Workers
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Check TinyPNG optimized image cache
async function getCachedTinyPng(db: D1Database, hash: string): Promise<Uint8Array | null> {
  try {
    const row = await db
      .prepare('SELECT image_base64 FROM homepage_section_images WHERE source = ? AND is_compressed = 1 LIMIT 1')
      .bind(`tinypng_cache_${hash}`)
      .first<any>();
    if (row?.image_base64) {
      return base64ToUint8(row.image_base64);
    }
  } catch {}
  return null;
}

// Save TinyPNG image cache keyed by SHA-256 hash
async function saveCachedTinyPng(db: D1Database, hash: string, bytes: Uint8Array): Promise<void> {
  try {
    const b64 = uint8ToBase64(bytes);
    await db
      .prepare(`
        INSERT INTO homepage_section_images (id, file_name, content_type, image_base64, original_size_bytes, size_bytes, width, height, is_compressed, source, created_at, updated_at)
        VALUES (?, ?, 'image/webp', ?, ?, ?, 0, 0, 1, ?, datetime('now'), datetime('now'))
        ON CONFLICT(id) DO UPDATE SET image_base64 = excluded.image_base64
      `)
      .bind(`tinypng_${hash.slice(0, 16)}`, `tinypng_${hash.slice(0, 8)}.webp`, b64, bytes.length, bytes.length, `tinypng_cache_${hash}`)
      .run();
  } catch {}
}

// Structure tracking real TinyPNG API quota usage
interface TinyPngUsageTracker {
  month: string;        // e.g. "2026-11"
  monthlyCalls: number; // max 500 images/month
  day: string;          // e.g. "2026-11-22"
  dailyCalls: number;   // max 20 images/day
}

// Check dual TinyPNG quota limits (max 20 images/day and max 500 images/month)
async function checkTinyPngQuota(db: D1Database): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const now = new Date();
    const curMonth = now.toISOString().slice(0, 7);
    const curDay = now.toISOString().slice(0, 10);

    const setting = await db.prepare("SELECT value FROM system_settings WHERE key = 'tinypng_usage_tracker' LIMIT 1")
      .first<{ value: string }>();

    let tracker: TinyPngUsageTracker = {
      month: curMonth,
      monthlyCalls: 0,
      day: curDay,
      dailyCalls: 0,
    };

    if (setting?.value) {
      try {
        const parsed = JSON.parse(setting.value);
        if (parsed.month === curMonth) {
          tracker.monthlyCalls = Number(parsed.monthlyCalls) || 0;
        }
        if (parsed.day === curDay) {
          tracker.dailyCalls = Number(parsed.dailyCalls) || 0;
        }
      } catch {}
    }

    if (tracker.monthlyCalls >= 500) {
      return { allowed: false, reason: 'Reached TinyPNG monthly quota limit (500 images/month).' };
    }
    if (tracker.dailyCalls >= 20) {
      return { allowed: false, reason: 'Reached TinyPNG daily quota limit (20 images/day).' };
    }
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

// Record real TinyPNG API call and persist error log on failure
async function recordTinyPngCall(db: D1Database, isSuccess: boolean, errorMessage?: string): Promise<void> {
  try {
    const now = new Date();
    const curMonth = now.toISOString().slice(0, 7);
    const curDay = now.toISOString().slice(0, 10);

    const setting = await db.prepare("SELECT value FROM system_settings WHERE key = 'tinypng_usage_tracker' LIMIT 1")
      .first<{ value: string }>();

    let tracker: TinyPngUsageTracker = {
      month: curMonth,
      monthlyCalls: 0,
      day: curDay,
      dailyCalls: 0,
    };

    if (setting?.value) {
      try {
        const parsed = JSON.parse(setting.value);
        if (parsed.month === curMonth) tracker.monthlyCalls = Number(parsed.monthlyCalls) || 0;
        if (parsed.day === curDay) tracker.dailyCalls = Number(parsed.dailyCalls) || 0;
      } catch {}
    }

    tracker.monthlyCalls += 1;
    tracker.dailyCalls += 1;

    await db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('tinypng_usage_tracker', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).bind(JSON.stringify(tracker)).run();

    if (!isSuccess && errorMessage) {
      const logId = `sec_tpng_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
      await db.prepare(`
        INSERT INTO security_logs (id, action, details, ip_address, created_at)
        VALUES (?, 'TINYPNG_API_ERROR', ?, '127.0.0.1', datetime('now'))
      `).bind(logId, JSON.stringify({ error: errorMessage, tracker, timestamp: now.toISOString() })).run().catch(() => null);
    }
  } catch (e) {
    console.warn('[TinyPNG Tracker] Failed to record call:', e);
  }
}

// Server-side WebP compression using ImageScript (Groups 1 & 2)
async function compressServerWebp(
  inputBytes: Uint8Array,
  maxDimension: number,
  maxSizeBytes: number
): Promise<{
  success: boolean;
  webpBytes?: Uint8Array;
  width?: number;
  height?: number;
  error?: string;
}> {
  try {
    const decoded: any = await decode(inputBytes);
    if (!decoded || !decoded.width || !decoded.height) {
      return { success: false, error: 'Server unable to decode image data.' };
    }

    const origWidth = decoded.width;
    const origHeight = decoded.height;

    let targetWidth = origWidth;
    let targetHeight = origHeight;

    if (origWidth > maxDimension || origHeight > maxDimension) {
      if (origWidth >= origHeight) {
        targetWidth = maxDimension;
        targetHeight = Math.max(1, Math.round((origHeight * maxDimension) / origWidth));
      } else {
        targetHeight = maxDimension;
        targetWidth = Math.max(1, Math.round((origWidth * maxDimension) / origHeight));
      }
      decoded.resize(targetWidth, targetHeight);
    }

    // Step 1 compression at quality 80
    let quality = 80;
    let webpUint8 = await decoded.encodeWebP(quality);

    // If size exceeds limit, lower quality to 65
    if (webpUint8.length > maxSizeBytes) {
      quality = 65;
      const retryUint8 = await decoded.encodeWebP(quality);
      if (retryUint8.length < webpUint8.length) {
        webpUint8 = retryUint8;
      }
    }

    // If still over limit, lower quality to 50
    if (webpUint8.length > maxSizeBytes) {
      quality = 50;
      const retryUint8 = await decoded.encodeWebP(quality);
      if (retryUint8.length < webpUint8.length) {
        webpUint8 = retryUint8;
      }
    }

    const isWithinLimits = webpUint8.length <= maxSizeBytes;

    return {
      success: true,
      webpBytes: webpUint8,
      width: targetWidth,
      height: targetHeight,
      error: !isWithinLimits
        ? `Server-compressed image (${(webpUint8.length / 1024).toFixed(0)}KB) exceeds limit ${(maxSizeBytes / 1024).toFixed(0)}KB.`
        : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Server-side WebP compression failed.',
    };
  }
}

// Optimize image via external TinyPNG / Tinify API (Groups 3 & 4)
async function compressWithTinyPng(
  bytes: Uint8Array,
  apiKey: string
): Promise<{ success: boolean; bytes?: Uint8Array; error?: string }> {
  try {
    const authHeader = 'Basic ' + btoa('api:' + apiKey.trim());
    const res = await fetch('https://api.tinify.com/shrink', {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'User-Agent': 'UniversalMall-ImageOptimizer/1.0',
      },
      body: bytes.slice().buffer,
      signal: AbortSignal.timeout(8000),
    });

    if (res.status === 201) {
      const data: any = await res.json().catch(() => null);
      const downloadUrl = data?.output?.url;
      if (downloadUrl) {
        const downloadRes = await fetch(downloadUrl, {
          signal: AbortSignal.timeout(8000),
        });
        if (downloadRes.ok) {
          const ab = await downloadRes.arrayBuffer();
          return { success: true, bytes: new Uint8Array(ab) };
        }
      }
    } else if (res.status === 429) {
      return { success: false, error: 'TinyPNG exceeded free tier rate limit (HTTP 429).' };
    } else {
      const errText = await res.text().catch(() => '');
      return { success: false, error: `TinyPNG API error HTTP ${res.status}: ${errText.slice(0, 100)}` };
    }
    return { success: false, error: 'TinyPNG did not return an output image URL.' };
  } catch (err: any) {
    return { success: false, error: `TinyPNG connection error: ${err.message || err}` };
  }
}

// Convert Uint8Array to base64 safely on Cloudflare Workers
function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Convert base64 to Uint8Array
function base64ToUint8(b64: string): Uint8Array {
  const cleanB64 = b64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '').trim();
  const binary = atob(cleanB64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    await ensureSchemaUpgrades(env.DB);

    // Verify administrator permissions
    const auth = await verifyAdminAuth(request, env as any, 'HOMEPAGE_SECTIONS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required to upload or compress images.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || 'upload').trim();
    const targetType = body.target_type === 'banner' ? 'banner' : 'icon';
    const maxDimension = targetType === 'banner' ? 1200 : 400;
    const maxSizeBytes = targetType === 'banner' ? 300 * 1024 : 100 * 1024;

    // =========================================================================
    // ACTION 1: RETRY COMPRESSION FOR UNOPTIMIZED IMAGE (Group 1 - "Recompress" button)
    // =========================================================================
    if (action === 'retry_compress') {
      const imageId = String(body.image_id || '').trim();
      if (!imageId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing image identifier (image_id).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const existing = await env.DB
        .prepare('SELECT id, file_name, content_type, image_base64, original_size_bytes FROM homepage_section_images WHERE id = ? LIMIT 1')
        .bind(imageId)
        .first<any>();

      if (!existing || !existing.image_base64) {
        return new Response(
          JSON.stringify({ success: false, error: `Image not found with ID: ${imageId}` }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const rawBytes = base64ToUint8(existing.image_base64);
      const compressResult = await compressServerWebp(rawBytes, maxDimension, maxSizeBytes);

      if (compressResult.success && compressResult.webpBytes) {
        const newBase64 = uint8ToBase64(compressResult.webpBytes);
        const finalSize = compressResult.webpBytes.length;

        await env.DB
          .prepare(`
            UPDATE homepage_section_images
            SET image_base64 = ?,
                content_type = 'image/webp',
                size_bytes = ?,
                width = ?,
                height = ?,
                is_compressed = 1,
                compression_error = NULL,
                updated_at = datetime('now')
            WHERE id = ?
          `)
          .bind(newBase64, finalSize, compressResult.width || 0, compressResult.height || 0, imageId)
          .run();

        return new Response(
          JSON.stringify({
            success: true,
            image_url: `/api/homepage-images/${imageId}`,
            image_id: imageId,
            original_size: existing.original_size_bytes || rawBytes.length,
            compressed_size: finalSize,
            is_compressed: true,
            compression_status: 'compressed',
            width: compressResult.width,
            height: compressResult.height,
            message: 'Recompressed to compliant WebP successfully.',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      } else {
        // Recompression failed: keep original and update error message
        await env.DB
          .prepare("UPDATE homepage_section_images SET compression_error = ?, updated_at = datetime('now') WHERE id = ?")
          .bind(compressResult.error || 'Recompression failed', imageId)
          .run();

        return new Response(
          JSON.stringify({
            success: true,
            image_url: `/api/homepage-images/${imageId}`,
            image_id: imageId,
            original_size: existing.original_size_bytes || rawBytes.length,
            compressed_size: rawBytes.length,
            is_compressed: false,
            compression_status: 'failed',
            compression_error: compressResult.error || 'Recompression failed',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // =========================================================================
    // ACTIONS 2 & 3: DIRECT IMAGE UPLOAD OR EXTERNAL URL IMPORT (Groups 1, 2, 3)
    // =========================================================================
    let rawBytes: Uint8Array | null = null;
    let fileName = String(body.file_name || 'image').trim();
    let sourceMode: 'upload' | 'url_mirror' | 'ai_generated' =
      body.source === 'ai_generated' ? 'ai_generated' : 'upload';

    if (action === 'mirror_url' || body.url) {
      sourceMode = 'url_mirror';
      const targetUrl = String(body.url || '').trim();

      const mirrorRes = await fetchSafeExternalImage(targetUrl);
      if (!mirrorRes.ok || !mirrorRes.bytes) {
        return new Response(
          JSON.stringify({
            success: false,
            error: mirrorRes.error || 'Unable to fetch image from external URL.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      rawBytes = mirrorRes.bytes;

      try {
        const urlPath = new URL(targetUrl).pathname;
        const extractedName = urlPath.split('/').pop() || 'mirrored-image';
        fileName = decodeURIComponent(extractedName);
      } catch {
        fileName = 'mirrored-image';
      }
    } else {
      // Direct image upload (Base64 Data URL or raw base64)
      const base64Data = String(body.image_base64 || body.file_data || '').trim();
      if (!base64Data) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing image data (image_base64).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      try {
        rawBytes = base64ToUint8(base64Data);
      } catch {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid base64 image data.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    if (!rawBytes || rawBytes.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Image data is empty.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Enforce 10MB max raw upload size before compression
    if (rawBytes.length > 10 * 1024 * 1024) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Original image is too large (${(rawBytes.length / (1024 * 1024)).toFixed(1)}MB). Maximum allowed is 10MB.`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Limit images per section (max 10 images/section) - requires section_id (Fail-Closed)
    const sectionId = String(body.section_id || body.item_id || '').trim();
    const quotaCheck = await checkSectionImageLimit(env.DB, sectionId);
    if (!quotaCheck.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          error: quotaCheck.error,
        }),
        { status: quotaCheck.status, headers: CORS_HEADERS }
      );
    }
    const safeSectionId = sectionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'sec';

    // Inspect Magic Bytes to verify actual image format (Group 5)
    const detected = detectImageMime(rawBytes);
    if (!detected) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'File is not a valid image format (only JPEG, PNG, WebP, GIF, AVIF are accepted; SVG is rejected).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const originalSizeBytes = rawBytes.length;

    // Generate unique storage ID with section prefix for accurate quota counting and management
    const timestamp = Date.now();
    const randomHex = secureRandomFloat().toString(36).substring(2, 10);
    const imageId = `sec_${safeSectionId}_${timestamp}_${randomHex}.webp`;

    // =========================================================================
    // SERVER-SIDE IMAGE COMPRESSION (External TinyPNG API + ImageScript WebP + Safe Fallback)
    // =========================================================================
    let bytesToCompress = rawBytes;
    const compressionNotes: string[] = [];
    const tinyPngKey = (env.TINYPNG_API_KEY || env.TINIFY_API_KEY || '').trim();

    if (tinyPngKey) {
      // 1. Check SHA-256 image cache to avoid duplicate API calls
      const imgHash = await sha256Hex(rawBytes);
      const cached = await getCachedTinyPng(env.DB, imgHash);
      if (cached) {
        bytesToCompress = cached;
        compressionNotes.push('Optimized via TinyPNG (from SHA-256 cache)');
      } else {
        const quotaCheck = await checkTinyPngQuota(env.DB);
        if (quotaCheck.allowed) {
          const tinyResult = await compressWithTinyPng(rawBytes, tinyPngKey);
          await recordTinyPngCall(env.DB, tinyResult.success, tinyResult.error);
          if (tinyResult.success && tinyResult.bytes) {
            bytesToCompress = tinyResult.bytes;
            await saveCachedTinyPng(env.DB, imgHash, tinyResult.bytes);
            compressionNotes.push('Pre-optimized via TinyPNG API');
          } else {
            console.error(`[TinyPNG API Error] ${tinyResult.error}`);
            compressionNotes.push(`TinyPNG (${tinyResult.error || 'Error'}). Automatically fell back to built-in compressor.`);
          }
        } else {
          compressionNotes.push(`${quotaCheck.reason || 'TinyPNG quota limit reached'}, using built-in ImageScript compressor.`);
        }
      }
    }

    let finalBytes = bytesToCompress;
    let finalContentType = detected.mime;
    let isCompressed = false;
    let compressionError: string | undefined = undefined;
    let imageWidth = 0;
    let imageHeight = 0;

    const serverCompress = await compressServerWebp(bytesToCompress, maxDimension, maxSizeBytes);

    if (serverCompress.success && serverCompress.webpBytes) {
      finalBytes = serverCompress.webpBytes;
      finalContentType = 'image/webp';
      isCompressed = true;
      compressionError = serverCompress.error; // Only assign if serverCompress actually returned a warning/error
      imageWidth = serverCompress.width || 0;
      imageHeight = serverCompress.height || 0;
    } else {
      // Compression failed -> Fall back to best available binary and flag for later admin recompression (non-blocking upload!)
      isCompressed = false;
      compressionError = serverCompress.error || 'Server could not compress to WebP; original file saved.';
    }

    // Fix: Only append compressionNotes into compressionError when compression actually failed (isCompressed === false)!
    // When compression succeeds, never write informational notes into compressionError!
    if (!isCompressed && compressionNotes.length > 0) {
      compressionError = compressionError
        ? `${compressionNotes.join(' | ')} - ${compressionError}`
        : compressionNotes.join(' | ');
    }

    const finalSizeBytes = finalBytes.length;
    const finalBase64 = uint8ToBase64(finalBytes);

    // Store in D1 homepage_section_images table (never in system_settings to prevent DB bloat)
    await insertSectionImage(env.DB, {
      id: imageId,
      file_name: fileName,
      content_type: finalContentType,
      image_base64: finalBase64,
      original_size_bytes: originalSizeBytes,
      size_bytes: finalSizeBytes,
      width: imageWidth,
      height: imageHeight,
      is_compressed: isCompressed ? 1 : 0,
      compression_error: compressionError || null,
      source: sourceMode,
      section_id: sectionId,
    });

    // Post-Insert Atomic Concurrency Guard to prevent quota race conditions
    const postCheck = await postInsertAtomicCheckAndRollback(env.DB, sectionId, imageId);
    if (!postCheck.valid) {
      return new Response(
        JSON.stringify({
          success: false,
          error: postCheck.error,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const imageUrl = `/api/homepage-images/${imageId}`;

    return new Response(
      JSON.stringify({
        success: true,
        image_url: imageUrl,
        image_id: imageId,
        file_name: fileName,
        original_size: originalSizeBytes,
        compressed_size: finalSizeBytes,
        is_compressed: isCompressed,
        compression_status: isCompressed ? 'compressed' : 'original_fallback',
        compression_error: compressionError || null,
        width: imageWidth,
        height: imageHeight,
        content_type: finalContentType,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error while processing image.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
