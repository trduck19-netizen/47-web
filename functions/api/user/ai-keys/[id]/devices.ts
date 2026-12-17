import { authenticateCaller } from '../../../../services/auth_service';
import { UserAiApiDeviceRecord, extractUserAiKeyFromRequest } from '../../../../services/user_ai_api_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/user/ai-keys/:id/devices
 * List recorded connected devices / IPs (Group 4)
 */
export async function onRequestGet(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    const keyId = params.id as string;
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(JSON.stringify({ success: false, error: 'Personal AI API keys cannot inspect their own connected devices.' }), { status: 403, headers: CORS_HEADERS });
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required.' }), { status: 401, headers: CORS_HEADERS });
    }

    const memberId = auth.member.id;
    const key = await env.DB
      .prepare('SELECT id, name, key_prefix, max_devices FROM user_ai_api_keys WHERE id = ? AND member_id = ? LIMIT 1')
      .bind(keyId, memberId)
      .first<{ id: string; name: string; key_prefix: string; max_devices: number }>();

    if (!key) {
      return new Response(JSON.stringify({ success: false, error: 'API key not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    const rows = await env.DB
      .prepare(`
        SELECT id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked
        FROM user_ai_api_devices
        WHERE key_id = ? AND member_id = ?
        ORDER BY last_seen_at DESC
      `)
      .bind(keyId, memberId)
      .all<UserAiApiDeviceRecord>();

    return new Response(
      JSON.stringify({
        success: true,
        key: { id: key.id, name: key.name, key_prefix: key.key_prefix, max_devices: key.max_devices },
        devices: (rows.results || []).map((d) => ({
          ...d,
          device_id: String(d.device_id || '').replace(/^hdr:/, ''),
        })),
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * DELETE /api/user/ai-keys/:id/devices
 * Remove a connected device / IP to free a slot for the key
 */
export async function onRequestDelete(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    const keyId = params.id as string;
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(JSON.stringify({ success: false, error: 'Personal AI API keys cannot remove their own connected devices.' }), { status: 403, headers: CORS_HEADERS });
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required.' }), { status: 401, headers: CORS_HEADERS });
    }

    const memberId = auth.member.id;
    const body: any = await request.json().catch(() => ({}));
    const deviceRowId = String(body.deviceRowId || '').trim();

    if (!deviceRowId) {
      return new Response(JSON.stringify({ success: false, error: 'Missing deviceRowId to remove.' }), { status: 400, headers: CORS_HEADERS });
    }

    const res: any = await env.DB
      .prepare('DELETE FROM user_ai_api_devices WHERE id = ? AND key_id = ? AND member_id = ?')
      .bind(deviceRowId, keyId, memberId)
      .run();

    const changes = res?.meta?.changes || 0;
    if (changes === 0) {
      return new Response(JSON.stringify({ success: false, error: 'Connected device record not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    return new Response(JSON.stringify({ success: true, message: 'Connected device removed successfully. Connection slot released!' }), { headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}
