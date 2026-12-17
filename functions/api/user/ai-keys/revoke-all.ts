import { authenticateCaller } from '../../../services/auth_service';
import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { extractUserAiKeyFromRequest } from '../../../services/user_ai_api_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/user/ai-keys/revoke-all
 * Emergency "Disconnect All" button: revoke all API keys of the account in one action (Group 1)
 */
export async function onRequestPost(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(
        JSON.stringify({ success: false, code: 'API_KEY_CANNOT_SELF_MANAGE', error: 'Personal API keys cannot revoke other keys.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(JSON.stringify({ success: false, error: 'Sign-in required.' }), { status: 401, headers: CORS_HEADERS });
    }

    const memberId = auth.member.id;
    const nowIso = new Date().toISOString();

    const res: any = await env.DB
      .prepare(`
        UPDATE user_ai_api_keys
        SET is_active = 0, revoked_at = ?, updated_at = ?
        WHERE member_id = ? AND is_active = 1
      `)
      .bind(nowIso, nowIso, memberId)
      .run();

    const revokedCount = res?.meta?.changes || 0;

    return new Response(
      JSON.stringify({
        success: true,
        message: `Emergency disconnect complete! Revoked ${revokedCount} API key(s) on your account.`,
        revokedCount,
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: String(err?.message || err) }), { status: 500, headers: CORS_HEADERS });
  }
}
