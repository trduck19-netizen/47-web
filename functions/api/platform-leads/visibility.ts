import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';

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
  new Response(null, { status: 204, headers: NO_STORE_HEADERS });

/**
 * GET /api/platform-leads/visibility (public read-only)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;
  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, code: 'DB_NOT_READY', message: 'D1 Database chưa được cấu hình.' }),
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  const read = await readPlatformSolutionsVisibility(env.DB);
  if (read.status === 'CORRUPT_DATA') {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'CORRUPT_SETTING',
        message: 'Cấu hình hiển thị Thuê / Mua Sàn trong CSDL không hợp lệ.',
      }),
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
  if (read.status === 'READ_ERROR') {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'READ_ERROR',
        message: 'Không thể đọc trạng thái hiển thị Thuê / Mua Sàn từ CSDL.',
      }),
      { status: 503, headers: NO_STORE_HEADERS }
    );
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
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_NOT_READY', message: 'D1 Database chưa được cấu hình.' }),
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env);
    let isAuthorized = adminCheck.authorized;
    let actorName = adminCheck.adminName || 'Admin';
    let actorEmail = '';
    if (!isAuthorized) {
      const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'PLATFORM_LEADS_FULL');
      if (aiCheck.authorized) {
        isAuthorized = true;
        actorName = String(aiCheck.keyRecord?.name || 'API_KEY');
      }
    }

    if (!isAuthorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'UNAUTHORIZED',
          message: 'Yêu cầu quyền Quản trị viên (PLATFORM_LEADS_FULL) để đổi hiển thị Thuê / Mua Sàn.',
        }),
        { status: adminCheck.statusCode === 401 ? 401 : 403, headers: NO_STORE_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => null);
    if (!body || typeof body.enabled !== 'boolean') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_PAYLOAD',
          message: 'Trường `enabled` (boolean) là bắt buộc.',
        }),
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const nextEnabled: boolean = body.enabled;
    const nextValue = nextEnabled ? 'true' : 'false';
    const nowIso = new Date().toISOString();
    const auditId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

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
        message: err?.message || 'Không thể cập nhật trạng thái hiển thị Thuê / Mua Sàn.',
      }),
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
};
