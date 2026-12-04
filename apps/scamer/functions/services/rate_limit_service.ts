/**
 * Dual-Axis Fail-Closed Rate Limiting Service (Principle 4 - PROJECT_MEMORY.md)
 * - Axis 1: IP address (ip:<ip>:<endpoint>)
 * - Axis 2: Account / Contact / API key (acc:<key>:<endpoint>)
 * - Fail-Closed: D1 error returns HTTP 503 RATE_LIMIT_ERROR instead of silently allowing
 * - Resets attempt counter back to 1 when lock or window expires
 */

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
  httpStatus: number;
  code?: string;
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

async function checkSingleAxis(
  db: D1Database,
  rateKey: string,
  maxAttempts: number,
  windowMs: number,
  lockMs: number,
  nowMs: number
): Promise<RateLimitResult> {
  const row = await db
    .prepare('SELECT attempts, window_start_ms, locked_until_ms FROM scamer_rate_limits WHERE rate_key = ?')
    .bind(rateKey)
    .first<{ attempts: number; window_start_ms: number; locked_until_ms: number }>();

  if (!row) {
    await db
      .prepare(
        `INSERT INTO scamer_rate_limits (rate_key, attempts, window_start_ms, locked_until_ms, updated_at)
         VALUES (?, 1, ?, 0, datetime('now'))`
      )
      .bind(rateKey, nowMs)
      .run();
    return { allowed: true, retryAfterSec: 0, httpStatus: 200 };
  }

  if (row.locked_until_ms > nowMs) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((row.locked_until_ms - nowMs) / 1000)),
      httpStatus: 429,
      code: 'RATE_LIMITED',
    };
  }

  const expiredWindow = nowMs - row.window_start_ms >= windowMs || (row.locked_until_ms > 0 && nowMs >= row.locked_until_ms);
  if (expiredWindow) {
    await db
      .prepare(
        `UPDATE scamer_rate_limits
         SET attempts = 1, window_start_ms = ?, locked_until_ms = 0, updated_at = datetime('now')
         WHERE rate_key = ?`
      )
      .bind(nowMs, rateKey)
      .run();
    return { allowed: true, retryAfterSec: 0, httpStatus: 200 };
  }

  const nextAttempts = Number(row.attempts || 0) + 1;
  if (nextAttempts > maxAttempts) {
    const lockedUntil = nowMs + lockMs;
    await db
      .prepare(
        `UPDATE scamer_rate_limits
         SET attempts = ?, locked_until_ms = ?, updated_at = datetime('now')
         WHERE rate_key = ?`
      )
      .bind(nextAttempts, lockedUntil, rateKey)
      .run();
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil(lockMs / 1000)),
      httpStatus: 429,
      code: 'RATE_LIMITED',
    };
  }

  await db
    .prepare(
      `UPDATE scamer_rate_limits
       SET attempts = ?, updated_at = datetime('now')
       WHERE rate_key = ?`
    )
    .bind(nextAttempts, rateKey)
    .run();

  return { allowed: true, retryAfterSec: 0, httpStatus: 200 };
}

export async function enforceDualAxisRateLimit(
  db: D1Database,
  opts: {
    endpoint: string;
    ip: string;
    accountKey?: string | null;
    maxIpAttempts: number;
    maxAccountAttempts?: number;
    windowMs: number;
    lockMs: number;
    nowMs?: number;
  }
): Promise<RateLimitResult> {
  const nowMs = opts.nowMs ?? Date.now();
  try {
    const ipCheck = await checkSingleAxis(
      db,
      `ip:${opts.ip}:${opts.endpoint}`,
      opts.maxIpAttempts,
      opts.windowMs,
      opts.lockMs,
      nowMs
    );
    if (!ipCheck.allowed) return ipCheck;

    const acc = String(opts.accountKey || '').trim().toLowerCase();
    if (acc) {
      const accCheck = await checkSingleAxis(
        db,
        `acc:${acc}:${opts.endpoint}`,
        opts.maxAccountAttempts ?? opts.maxIpAttempts,
        opts.windowMs,
        opts.lockMs,
        nowMs
      );
      if (!accCheck.allowed) return accCheck;
    }

    return { allowed: true, retryAfterSec: 0, httpStatus: 200 };
  } catch {
    // Fail-Closed: never swallow DB errors into allow=true
    return {
      allowed: false,
      retryAfterSec: 30,
      httpStatus: 503,
      code: 'RATE_LIMIT_ERROR',
    };
  }
}
