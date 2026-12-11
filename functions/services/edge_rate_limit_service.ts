/**
 * Zero-D1-Read Edge Sliding-Window Rate Limiter (Nhóm 3)
 *
 * Uses per-isolate bounded memory (<= 5,000 keys) with two-window approximation
 * so bursts are blocked cleanly at Cloudflare Edge with HTTP 429 + Retry-After
 * without incurring any D1 rows read or KV write quota.
 */

export interface EdgeRateLimitPolicy {
  bucketName: string;
  windowMs: number;
  ipLimit: number;
  apiKeyLimit?: number;
}

interface CounterBucket {
  currWindowStart: number;
  currCount: number;
  prevCount: number;
  lastSeenMs: number;
}

const MAX_BUCKETS = 5000;
const counterStore = new Map<string, CounterBucket>();

export function resetEdgeRateLimitStoreForTests(): void {
  counterStore.clear();
}

export function extractEdgeClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim().slice(0, 80);
  const xff = request.headers.get('X-Forwarded-For');
  if (xff && xff.trim()) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  return 'noip:pool';
}

export function extractEdgeApiKeyToken(request: Request): string {
  const xApiKey = request.headers.get('X-Api-Key')?.trim();
  if (xApiKey) return xApiKey;
  const xAdminKey = request.headers.get('X-Admin-Key')?.trim();
  if (xAdminKey) return xAdminKey;
  const xSyncKey = request.headers.get('X-Sync-Key')?.trim();
  if (xSyncKey) return xSyncKey;
  const auth = request.headers.get('Authorization')?.trim() || '';
  if (/^Bearer\s+/i.test(auth)) {
    const tok = auth.replace(/^Bearer\s+/i, '').trim();
    if (tok.startsWith('wcg_')) return tok;
  }
  return '';
}

async function hashApiKeyPrefix16(rawKey: string): Promise<string> {
  const bytes = new TextEncoder().encode(rawKey);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function matchEdgeRateLimitPolicy(
  pathname: string,
  method: string,
  request: Request
): EdgeRateLimitPolicy | null {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (upperMethod === 'OPTIONS') return null;

  const lower = pathname.toLowerCase();
  // Never rate-limit health checks, Admin console APIs, webhooks, or static assets
  if (
    lower === '/api/health' ||
    lower.startsWith('/api/admin/') ||
    lower.startsWith('/api/webhooks/') ||
    !lower.startsWith('/api/')
  ) {
    return null;
  }

  if (lower === '/api/sync' && upperMethod === 'GET') {
    const hasBearerOrKey = Boolean(
      request.headers.get('Authorization')?.trim() ||
      request.headers.get('X-Api-Key')?.trim() ||
      request.headers.get('X-Admin-Key')?.trim() ||
      request.headers.get('X-Sync-Key')?.trim()
    );
    return {
      bucketName: hasBearerOrKey ? 'sync_auth' : 'sync_public',
      windowMs: 60_000,
      ipLimit: hasBearerOrKey ? 60 : 30,
      apiKeyLimit: 60,
    };
  }

  if (lower === '/api/sync-lite' && upperMethod === 'GET') {
    return {
      bucketName: 'sync_lite',
      windowMs: 60_000,
      ipLimit: 60,
      apiKeyLimit: 120,
    };
  }

  if (
    upperMethod === 'GET' &&
    (lower === '/api/games' ||
      lower === '/api/search' ||
      lower.startsWith('/api/marketplace/search') ||
      lower === '/api/products' ||
      lower.startsWith('/api/products/') ||
      lower.startsWith('/api/stores/'))
  ) {
    return {
      bucketName: 'catalog_read',
      windowMs: 60_000,
      ipLimit: 60,
      apiKeyLimit: 120,
    };
  }

  if (lower === '/api/auth/login' && upperMethod === 'POST') {
    return {
      bucketName: 'auth_login',
      windowMs: 60_000,
      ipLimit: 15,
      apiKeyLimit: 30,
    };
  }

  return null;
}

function pruneStoreIfNeeded(nowMs: number, windowMs: number): void {
  if (counterStore.size < MAX_BUCKETS) return;
  const staleBefore = nowMs - windowMs * 2;
  for (const [k, v] of counterStore.entries()) {
    if (v.lastSeenMs < staleBefore) {
      counterStore.delete(k);
    }
    if (counterStore.size < MAX_BUCKETS * 0.8) break;
  }
  while (counterStore.size >= MAX_BUCKETS) {
    const oldestKey = counterStore.keys().next().value;
    if (!oldestKey) break;
    counterStore.delete(oldestKey);
  }
}

function checkAndIncrementSlidingWindow(
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number
): { allowed: boolean; remaining: number; resetEpochSec: number; retryAfterSec: number } {
  const windowStart = Math.floor(nowMs / windowMs) * windowMs;
  const elapsedFraction = (nowMs - windowStart) / windowMs;
  const prevWeight = Math.max(0, 1 - elapsedFraction);

  let entry = counterStore.get(key);
  if (!entry) {
    pruneStoreIfNeeded(nowMs, windowMs);
    entry = {
      currWindowStart: windowStart,
      currCount: 0,
      prevCount: 0,
      lastSeenMs: nowMs,
    };
    counterStore.set(key, entry);
  } else {
    if (windowStart > entry.currWindowStart) {
      const windowsPassed = Math.floor((windowStart - entry.currWindowStart) / windowMs);
      entry.prevCount = windowsPassed === 1 ? entry.currCount : 0;
      entry.currCount = 0;
      entry.currWindowStart = windowStart;
    }
    entry.lastSeenMs = nowMs;
  }

  const effectiveCount = entry.currCount + entry.prevCount * prevWeight;
  const resetEpochSec = Math.ceil((windowStart + windowMs) / 1000);
  const retryAfterSec = Math.max(1, Math.ceil((windowStart + windowMs - nowMs) / 1000));

  if (effectiveCount >= limit) {
    return {
      allowed: false,
      remaining: 0,
      resetEpochSec,
      retryAfterSec,
    };
  }

  entry.currCount += 1;
  const nextRemaining = Math.max(0, Math.floor(limit - (entry.currCount + entry.prevCount * prevWeight)));
  return {
    allowed: true,
    remaining: nextRemaining,
    resetEpochSec,
    retryAfterSec,
  };
}

export async function enforceEdgeRateLimit(
  request: Request,
  pathname: string,
  method: string,
  nowMs = Date.now()
): Promise<Response | null> {
  const policy = matchEdgeRateLimitPolicy(pathname, method, request);
  if (!policy) return null;

  const clientIp = extractEdgeClientIp(request);
  const ipResult = checkAndIncrementSlidingWindow(
    `${policy.bucketName}:ip:${clientIp}`,
    policy.ipLimit,
    policy.windowMs,
    nowMs
  );

  if (!ipResult.allowed) {
    return build429Response(policy.ipLimit, ipResult.retryAfterSec, ipResult.resetEpochSec, 'ip');
  }

  const rawApiKey = extractEdgeApiKeyToken(request);
  if (rawApiKey && policy.apiKeyLimit) {
    const keyHash16 = await hashApiKeyPrefix16(rawApiKey);
    const keyResult = checkAndIncrementSlidingWindow(
      `${policy.bucketName}:apikey:${keyHash16}`,
      policy.apiKeyLimit,
      policy.windowMs,
      nowMs
    );
    if (!keyResult.allowed) {
      return build429Response(
        policy.apiKeyLimit,
        keyResult.retryAfterSec,
        keyResult.resetEpochSec,
        'api_key'
      );
    }
  }

  return null;
}

function build429Response(
  limit: number,
  retryAfterSeconds: number,
  resetEpochSec: number,
  scope: 'ip' | 'api_key'
): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: 'RATE_LIMIT_EXCEEDED',
      code: 'EDGE_RATE_LIMIT_EXCEEDED',
      scope,
      message: 'Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít giây.',
      message_en: 'Too many requests. Please slow down and try again shortly.',
      retry_after_seconds: retryAfterSeconds,
    }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(retryAfterSeconds),
        'X-RateLimit-Limit': String(limit),
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(resetEpochSec),
        'X-RateLimit-Scope': scope,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Scope',
      },
    }
  );
}
