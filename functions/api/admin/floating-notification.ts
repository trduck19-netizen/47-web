import { CORS_HEADERS, Env, verifyAdminAuth } from '../../services/mission_service';
import { secureRandomFloat } from '../../services/secure_random';

const CONTENT_SETTING_KEY = 'wcg_admin_content_v4';
const NO_STORE_HEADERS = {
  ...CORS_HEADERS,
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'CDN-Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: NO_STORE_HEADERS });

/**
 * GET /api/admin/floating-notification
 * Requires FLOATING_NOTIFICATIONS_MANAGE (or CONTENT_FULL / MARKETING_FULL / ADMIN_FULL).
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    const auth = await verifyAdminAuth(request, env, 'FLOATING_NOTIFICATIONS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: auth.statusCode === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message: auth.error || 'FLOATING_NOTIFICATIONS_MANAGE permission required.',
        }),
        { status: auth.statusCode || 401, headers: NO_STORE_HEADERS }
      );
    }

    const row = await env.DB
      .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
      .bind(CONTENT_SETTING_KEY)
      .first<{ value?: string; updated_at?: string }>();

    let items: any[] = [];
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value);
        if (Array.isArray(parsed)) items = parsed;
      } catch {
        items = [];
      }
    }
    const floatingItem = items.find((c) => c && c.key === 'floating_notification') || null;
    const config = floatingItem
      ? {
          ...(floatingItem.extraData || {}),
          title: floatingItem.title ?? floatingItem.extraData?.title ?? '',
          message: floatingItem.content ?? floatingItem.extraData?.message ?? '',
          updatedAt: floatingItem.updatedAt || row?.updated_at || null,
        }
      : null;

    return new Response(
      JSON.stringify({ success: true, config, updated_at: row?.updated_at || null }),
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Failed to read floating notification configuration.' }),
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
};

/**
 * PUT / POST /api/admin/floating-notification
 * Atomically updates `floating_notification` inside `system_settings.wcg_admin_content_v4` + writes `security_logs`.
 */
export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    const auth = await verifyAdminAuth(request, env, 'FLOATING_NOTIFICATIONS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: auth.statusCode === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
          message: auth.error || 'FLOATING_NOTIFICATIONS_MANAGE permission required.',
        }),
        { status: auth.statusCode || 401, headers: NO_STORE_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => null);
    const inputConfig = body?.config && typeof body.config === 'object' ? body.config : body;
    if (!inputConfig || typeof inputConfig !== 'object' || Array.isArray(inputConfig)) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_PAYLOAD', message: 'Invalid floating notification configuration payload.' }),
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const row = await env.DB
      .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
      .bind(CONTENT_SETTING_KEY)
      .first<{ value?: string }>();

    let items: any[] = [];
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value);
        if (Array.isArray(parsed)) items = parsed;
      } catch {
        return new Response(
          JSON.stringify({ success: false, code: 'CORRUPT_CONTENT_STORE', message: 'Invalid wcg_admin_content_v4 data.' }),
          { status: 500, headers: NO_STORE_HEADERS }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const updatedItem = {
      id: 'content_floating_notification',
      key: 'floating_notification',
      title: String(inputConfig.title || ''),
      content: String(inputConfig.message || ''),
      extraData: { ...inputConfig, updatedAt: nowIso },
      updatedAt: nowIso,
    };

    const idx = items.findIndex((c) => c && c.key === 'floating_notification');
    if (idx >= 0) items[idx] = { ...items[idx], ...updatedItem };
    else items.push(updatedItem);

    const serialized = JSON.stringify(items);
    const auditId = `sec_flt_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      ).bind(CONTENT_SETTING_KEY, serialized, nowIso),
      env.DB.prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
         VALUES (?, ?, '', 'FLOATING_NOTIFICATION_UPDATE', 'floating_notification', 'INFO', ?, datetime('now'))`
      ).bind(
        auditId,
        String(auth.adminName || auth.adminId || 'Admin'),
        JSON.stringify({ enabled: Boolean(inputConfig.enabled), title: updatedItem.title.slice(0, 120), updatedAt: nowIso })
      ),
      env.DB.prepare(
        `SELECT CASE WHEN ((SELECT updated_at FROM system_settings WHERE key = ?) = ?) THEN 1 ELSE json('{"bad_invariant') END`
      ).bind(CONTENT_SETTING_KEY, nowIso),
    ]);

    return new Response(
      JSON.stringify({ success: true, config: updatedItem.extraData, updated_at: nowIso }),
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Failed to save floating notification configuration.' }),
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
};

export const onRequestPost = onRequestPut;
