/**
 * Shared atomic D1 fixed-window rate limiter on the existing `ip_rate_limits` table
 * (0 new migrations). Timestamps are Unix MILLISECONDS (aligned with login.ts /
 * reset-password.ts / miniapp-auth.ts). Fail-closed: any D1 error or missing RETURNING row
 * yields `503 RATE_LIMIT_UNAVAILABLE` instead of silently allowing traffic.
 */

const ipRateTableReadyDbs = new WeakSet<object>();

export async function ensureIpRateLimitsTable(db: D1Database): Promise<void> {
  const key = db as unknown as object;
  if (ipRateTableReadyDbs.has(key)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS ip_rate_limits (
        ip_address TEXT NOT NULL,
        action_type TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        locked_until INTEGER DEFAULT 0,
        last_attempt INTEGER NOT NULL,
        PRIMARY KEY (ip_address, action_type)
      )`
    )
    .run();
  ipRateTableReadyDbs.add(key);
}

async function sha256HexShort(input: string, hexChars = 16): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, hexChars);
}

/**
 * Resolves the rate-limit bucket key for a client:
 * - Verified Cloudflare Edge header `CF-Connecting-IP` -> raw IP bucket (single-query fast path).
 * - Without `CF-Connecting-IP`, all client-supplied headers (`True-Client-IP`, `X-Forwarded-For`,
 *   `User-Agent`, `Accept-Language|Origin`) are hashed into untrusted buckets (`xff:` / `ua:` / `fp:` / `noip:anonymous`)
 *   and classified as IP-less so they are ALL capped by the shared `noip:pool` ceiling (`<actionType>:NOIP_POOL`)
 *   BEFORE any per-key row is written (preventing both UA/XFF rotation bypasses and D1 row bloat).
 */
export async function resolveRateLimitClientKey(request: Request): Promise<string> {
  const cfIp = String(request.headers.get('CF-Connecting-IP') || '').trim();
  if (cfIp) return cfIp.slice(0, 120);
  const untrustedProxyIp =
    String(request.headers.get('True-Client-IP') || '').trim() ||
    String(request.headers.get('X-Forwarded-For') || '')
      .split(',')[0]
      .trim();
  if (untrustedProxyIp) return `xff:${await sha256HexShort(untrustedProxyIp.slice(0, 256))}`;
  const ua = String(request.headers.get('User-Agent') || '').trim();
  if (ua) return `ua:${await sha256HexShort(ua.slice(0, 512))}`;
  const fp = [request.headers.get('Accept-Language') || '', request.headers.get('Origin') || '']
    .map((v) => String(v).trim())
    .filter(Boolean)
    .join('|');
  if (fp) return `fp:${await sha256HexShort(fp.slice(0, 512))}`;
  return 'noip:anonymous';
}

export function isIpLessRateLimitKey(bucketKey: string): boolean {
  const clean = String(bucketKey || '').trim().toLowerCase();
  return (
    clean.startsWith('xff:') ||
    clean.startsWith('ua:') ||
    clean.startsWith('fp:') ||
    (clean.startsWith('noip:') && clean !== 'noip:pool')
  );
}

export type D1RateBucketResult =
  | { ok: true; attempts: number }
  | { ok: false; status: 429 | 503; code: 'RATE_LIMITED' | 'RATE_LIMIT_UNAVAILABLE'; retryAfter?: number };

async function consumeSingleD1RateBucket(
  db: D1Database,
  bucketKey: string,
  actionType: string,
  maxPerWindow: number,
  windowSec: number,
  nowMs: number
): Promise<D1RateBucketResult> {
  const nextWindowEndMs = nowMs + windowSec * 1000;
  try {
    await ensureIpRateLimitsTable(db);
    const row = await db
      .prepare(
        `INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT(ip_address, action_type) DO UPDATE SET
           attempts = CASE
             WHEN COALESCE(ip_rate_limits.locked_until, 0) <= excluded.last_attempt THEN 1
             ELSE ip_rate_limits.attempts + 1
           END,
           locked_until = CASE
             WHEN COALESCE(ip_rate_limits.locked_until, 0) <= excluded.last_attempt THEN excluded.locked_until
             ELSE ip_rate_limits.locked_until
           END,
           last_attempt = excluded.last_attempt
         RETURNING attempts, locked_until`
      )
      .bind(String(bucketKey).slice(0, 160), actionType, nextWindowEndMs, nowMs)
      .first<{ attempts?: number; locked_until?: number }>();

    if (!row || !Number.isFinite(Number(row.attempts))) {
      return { ok: false, status: 503, code: 'RATE_LIMIT_UNAVAILABLE' };
    }
    const attempts = Number(row.attempts);
    const lockedUntilMs = Number(row.locked_until || nextWindowEndMs);
    if (attempts > maxPerWindow) {
      const retryAfter = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 1000));
      return { ok: false, status: 429, code: 'RATE_LIMITED', retryAfter };
    }
    return { ok: true, attempts };
  } catch (err: any) {
    console.warn('[d1_ip_rate_limit] bucket consume failed (fail-closed 503):', String(err?.message || err));
    return { ok: false, status: 503, code: 'RATE_LIMIT_UNAVAILABLE' };
  }
}

/**
 * Atomically consumes one hit of bucket (`bucketKey`, `actionType`) with a single
 * `INSERT … ON CONFLICT DO UPDATE … RETURNING` statement (no read-then-write race).
 * When `bucketKey` is an IP-less fallback (`ua:`/`fp:`/`noip:anonymous`), also enforces
 * a shared `noip:pool` ceiling (`${actionType}:NOIP_POOL`) so rotating User-Agent headers
 * can never exceed `maxPerWindow`. Real Cloudflare Edge traffic carrying `CF-Connecting-IP`
 * incurs zero extra queries.
 */
export async function consumeD1RateBucket(
  db: D1Database,
  bucketKey: string,
  actionType: string,
  maxPerWindow: number,
  windowSec: number,
  nowMs: number = Date.now()
): Promise<D1RateBucketResult> {
  // Check shared `noip:pool` FIRST for requests lacking verified `CF-Connecting-IP`,
  // so spoofed XFF/True-Client-IP/User-Agent floods cannot bypass rate limits or bloat D1 rows.
  if (isIpLessRateLimitKey(bucketKey)) {
    const poolAction = `${String(actionType || 'RATE').slice(0, 120)}:NOIP_POOL`;
    const pool = await consumeSingleD1RateBucket(db, 'noip:pool', poolAction, maxPerWindow, windowSec, nowMs);
    if (!pool.ok) return pool;
  }

  return consumeSingleD1RateBucket(db, bucketKey, actionType, maxPerWindow, windowSec, nowMs);
}
