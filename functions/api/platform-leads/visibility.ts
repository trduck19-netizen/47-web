import { CORS_HEADERS, Env, verifyAdminAuth } from '../../services/mission_service';
import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../services/d1_ip_rate_limit';
import { secureRandomFloat } from '../../services/secure_random';

export const PLATFORM_SOLUTIONS_VISIBILITY_KEY = 'platform_solutions_public_enabled';

const NO_STORE_HEADERS = {
  ...CORS_HEADERS,
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'CDN-Cache-Control': 'no-store',
};

export type PlatformSolutionsVisibilityRead =
  | { status: 'OK'; enabled: boolean; initialized: boolean; updated_at: string | null }
  | { status: 'CORRUPT_DATA'; rawValue: string }
  | { status: 'READ_ERROR'; error: string };

/**
 * Strictly reads `platform_solutions_public_enabled` from D1 `system_settings` (bypassing any cache).
 * Distinguishes UNINITIALIZED (null -> default enabled=true), explicit 'true'/'1'/'false'/'0',
 * CORRUPT_DATA, and READ_ERROR (never uses `Boolean("false")` or swallows DB errors).
 */
export async function readPlatformSolutionsVisibility(
  db: D1Database
): Promise<PlatformSolutionsVisibilityRead> {
  try {
    const row = await db
      .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
      .bind(PLATFORM_SOLUTIONS_VISIBILITY_KEY)
      .first<{ value?: string | null; updated_at?: string | null }>();

    if (!row || row.value === null || row.value === undefined) {
      return { status: 'OK', enabled: true, initialized: false, updated_at: null };
    }

    const normalized = String(row.value).trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') {
      return {
        status: 'OK',
        enabled: true,
        initialized: true,
        updated_at: row.updated_at ? String(row.updated_at) : null,
      };
    }
    if (normalized === 'false' || normalized === '0') {
      return {
        status: 'OK',
        enabled: false,
        initialized: true,
        updated_at: row.updated_at ? String(row.updated_at) : null,
      };
    }

    return { status: 'CORRUPT_DATA', rawValue: String(row.value).slice(0, 64) };
  } catch (err: any) {
    return { status: 'READ_ERROR', error: String(err?.message || 'D1_READ_ERROR') };
  }
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...NO_STORE_HEADERS, Allow: PLATFORM_LEADS_VISIBILITY_ALLOW_METHODS } });

/** Method dispatcher: supports GET, HEAD, PUT, PATCH, OPTIONS; returns 405 + Allow for all other methods. */
export const onRequest: PagesFunction<Env> = async (context) => {
  const m = String(context.request?.method || 'GET').toUpperCase();
  if (m === 'OPTIONS') return onRequestOptions(context as any);
  if (m === 'GET' || m === 'HEAD') return onRequestGet(context);
  if (m === 'PUT' || m === 'PATCH') return onRequestPut(context);
  return visibilityMethodNotAllowed();
};

export const PLATFORM_LEADS_VISIBILITY_ALLOW_METHODS = 'GET, HEAD, PUT, PATCH, OPTIONS';
export const VISIBILITY_GET_RATE_ACTION = 'PLATFORM_LEADS_VISIBILITY_GET';
export const VISIBILITY_GET_MAX_PER_WINDOW = 120;
export const VISIBILITY_GET_RATE_WINDOW_SEC = 60;

function visibilityMethodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }),
    { status: 405, headers: { ...NO_STORE_HEADERS, Allow: PLATFORM_LEADS_VISIBILITY_ALLOW_METHODS } }
  );
}

function visibilityRateLimitUnavailable(): Response {
  return new Response(
    JSON.stringify({
      success: false,
      code: 'RATE_LIMIT_UNAVAILABLE',
      message: 'Rate limiting service is temporarily unavailable. Please try again later.',
    }),
    { status: 503, headers: NO_STORE_HEADERS }
  );
}

/**
 * GET /api/platform-leads/visibility (public read-only)
 * Per-IP atomic D1 rate limit (`ip_rate_limits`, action PLATFORM_LEADS_VISIBILITY_GET, 120 req / 60s, ms epoch):
 * over limit -> 429 + Retry-After; limiter failure -> fail-closed 503 RATE_LIMIT_UNAVAILABLE
 * (a D1 that is down for the read itself still reports READ_ERROR / CORRUPT_SETTING first).
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;
  const method = String(request?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return visibilityMethodNotAllowed();
  }
  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, code: 'DB_NOT_READY', message: 'D1 Database is not configured.' }),
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let limiterUnavailable = false;
  try {
    const clientKey = await resolveRateLimitClientKey(request);
    const rate = await consumeD1RateBucket(
      env.DB,
      clientKey,
      VISIBILITY_GET_RATE_ACTION,
      VISIBILITY_GET_MAX_PER_WINDOW,
      VISIBILITY_GET_RATE_WINDOW_SEC
    );
    if (!rate.ok && rate.status === 429) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMITED',
          message: `Too many requests (max ${VISIBILITY_GET_MAX_PER_WINDOW} requests/minute). Please try again in ${rate.retryAfter} seconds.`,
        }),
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            'Retry-After': String(rate.retryAfter || 1),
            'Access-Control-Expose-Headers': 'Retry-After',
          },
        }
      );
    }
    limiterUnavailable = !rate.ok;
  } catch {
    limiterUnavailable = true;
  }

  const read = await readPlatformSolutionsVisibility(env.DB);
  if (read.status === 'CORRUPT_DATA') {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'CORRUPT_SETTING',
        message: 'Platform Lease / Purchase visibility setting in database is invalid.',
      }),
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (read.status === 'READ_ERROR') {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'READ_ERROR',
        message: 'Unable to read Platform Lease / Purchase visibility status from database.',
      }),
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  if (limiterUnavailable) {
    return visibilityRateLimitUnavailable();
  }

  return new Response(
    JSON.stringify({
      success: true,
      enabled: read.enabled,
      initialized: read.initialized,
      updated_at: read.updated_at,
    }),
    { status: 200, headers: NO_STORE_HEADERS }
  );
};

/**
 * PUT /api/platform-leads/visibility (Admin / PLATFORM_LEADS_FULL only)
 * Atomically updates `system_settings` + writes audit log in `security_logs` inside 1 `db.batch()`.
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const putMethod = String(request?.method || 'PUT').toUpperCase();
  if (putMethod !== 'PUT' && putMethod !== 'PATCH') {
    return visibilityMethodNotAllowed();
  }
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_NOT_READY', message: 'D1 Database is not configured.' }),
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: adminCheck.statusCode === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message:
            adminCheck.error ||
            'Administrator permission (PLATFORM_LEADS_FULL) is required to toggle Platform Lease / Purchase visibility.',
        }),
        { status: adminCheck.statusCode || 401, headers: NO_STORE_HEADERS }
      );
    }

    const actorName = String(adminCheck.adminName || adminCheck.adminId || 'Admin');
    const actorEmail = '';

    const body: any = await request.json().catch(() => null);
    if (!body || typeof body.enabled !== 'boolean') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_PAYLOAD',
          message: 'Field `enabled` (boolean) is required.',
        }),
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const nextEnabled: boolean = body.enabled;
    const nextValue = nextEnabled ? 'true' : 'false';
    const nowIso = new Date().toISOString();
    const auditId = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           value = excluded.value,
           updated_at = excluded.updated_at`
      ).bind(PLATFORM_SOLUTIONS_VISIBILITY_KEY, nextValue, nowIso),
      env.DB.prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
         VALUES (?, ?, ?, 'PLATFORM_SOLUTIONS_VISIBILITY_UPDATE', ?, ?, ?, datetime('now'))`
      ).bind(
        auditId,
        actorName,
        actorEmail,
        PLATFORM_SOLUTIONS_VISIBILITY_KEY,
        nextEnabled ? 'INFO' : 'WARN',
        JSON.stringify({ enabled: nextEnabled, updated_at: nowIso })
      ),
      env.DB.prepare(
        `SELECT CASE WHEN (
           (SELECT value FROM system_settings WHERE key = ?) = ?
         ) THEN 1 ELSE json('{"bad_invariant') END`
      ).bind(PLATFORM_SOLUTIONS_VISIBILITY_KEY, nextValue),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        enabled: nextEnabled,
        updated_at: nowIso,
      }),
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'UPDATE_FAILED',
        message: err?.message || 'Unable to update Platform Lease / Purchase visibility status.',
      }),
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
};
