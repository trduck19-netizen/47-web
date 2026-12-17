import { ensureSchemaUpgrades, logAdminAudit } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/admin/members/:id/ban
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'MEMBERS_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    let targetId = String(params?.id || '').trim();
    if (!targetId) {
      const parts = url.pathname.split('/').filter(Boolean);
      // path looks like /api/admin/members/:id/ban
      const banIdx = parts.lastIndexOf('ban');
      if (banIdx > 0) {
        targetId = parts[banIdx - 1];
      }
    }

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing member ID (:id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let reason = 'Violation of platform policies';
    try {
      const body: any = await request.json();
      if (body?.reason) reason = String(body.reason).trim();
    } catch {}

    const member = await env.DB.prepare(`
      SELECT id, username, display_name, email, role, status
      FROM members
      WHERE id = ? OR username = ? OR email = ?
      LIMIT 1
    `).bind(targetId, targetId, targetId).first<any>();

    if (!member) {
      return new Response(
        JSON.stringify({ success: false, error: `Member "${targetId}" not found.` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const targetRoleUpper = String(member.role || '').toUpperCase();
    const callerIsSuper =
      auth.adminRole === 'SUPER_ADMIN' ||
      auth.adminRole === 'OWNER_MASTER' ||
      auth.scope === 'FULL' ||
      auth.scope === 'ADMIN_FULL';

    if (targetRoleUpper === 'SUPER_ADMIN') {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN_SUPER_ADMIN_TARGET', error: 'Cannot ban a SUPER_ADMIN account.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    if (targetRoleUpper === 'ADMIN' && !callerIsSuper) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN_ADMIN_TARGET', error: 'Only SUPER_ADMIN or an ADMIN_FULL key may ban an ADMIN account.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const revokedAtMs = Date.now();
    try {
      await env.DB.prepare(`
        UPDATE members
        SET status = 'BANNED', session_token = NULL, session_revoked_at = ?
        WHERE id = ?
      `).bind(revokedAtMs, member.id).run();
    } catch (revErr: any) {
      if (!String(revErr?.message || revErr || '').toLowerCase().includes('session_revoked_at')) {
        throw revErr;
      }
      await env.DB.prepare(`
        UPDATE members
        SET status = 'BANNED', session_token = NULL
        WHERE id = ?
      `).bind(member.id).run();
    }

    const revokeKeyIso = new Date(revokedAtMs).toISOString();
    await env.DB.prepare(`
      UPDATE user_ai_api_keys
      SET is_active = 0, revoked_at = COALESCE(revoked_at, ?), updated_at = ?
      WHERE member_id = ? AND is_active = 1
    `).bind(revokeKeyIso, revokeKeyIso, member.id).run().catch(() => {});
    await env.DB.prepare('DELETE FROM member_passkeys WHERE member_id = ?')
      .bind(member.id)
      .run()
      .catch(() => {});

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'BAN_MEMBER',
      targetId: member.id,
      targetUser: member.username,
      severity: 'WARN',
      details: { reason, previousStatus: member.status },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Banned member account "${member.display_name || member.username}".`,
        member: {
          id: member.id,
          username: member.username,
          status: 'BANNED',
          reason,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Server error while banning account: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
