import { ensureSchemaUpgrades, logAdminAudit } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import { computeAuthPepperFingerprint, hashPasswordPBKDF2 } from '../../../../services/auth_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
  PASSWORD_PEPPER?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function extractTargetId(url: URL): string {
  const match = url.pathname.match(/^\/api\/admin\/members\/([^/]+)\/reset-password$/);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return '';
  }
}

/**
 * POST /api/admin/members/:id/reset-password
 * Admin resets a member's password using server-side PBKDF2 with environment pepper
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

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
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    const targetId = extractTargetId(new URL(request.url));
    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã thành viên (:id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Chống leo thang chiếm tài khoản SUPER_ADMIN / ADMIN qua reset-password từ regular ADMIN / MEMBERS_FULL
    const targetRow = await env.DB.prepare('SELECT id, role FROM members WHERE id = ? LIMIT 1')
      .bind(targetId)
      .first<{ id: string; role?: string }>();
    if (!targetRow) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy thành viên để đổi mật khẩu.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }
    const targetRoleUpper = String(targetRow.role || '').toUpperCase();
    const callerIsSuper =
      auth.adminRole === 'SUPER_ADMIN' ||
      auth.adminRole === 'OWNER_MASTER' ||
      auth.scope === 'FULL' ||
      auth.scope === 'ADMIN_FULL';
    if ((targetRoleUpper === 'SUPER_ADMIN' || targetRoleUpper === 'ADMIN') && !callerIsSuper) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_PRIVILEGED_PASSWORD_RESET',
          error: 'Chỉ SUPER_ADMIN hoặc Master Key mới có quyền đặt lại mật khẩu cho tài khoản quản trị viên.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const submittedPassword = body?.newPassword ?? body?.password;
    const newPassword = typeof submittedPassword === 'string' ? submittedPassword.trim() : '';

    if (!newPassword || newPassword.length < 6) {
      return new Response(
        JSON.stringify({ success: false, error: 'Mật khẩu mới phải có độ dài tối thiểu 6 ký tự.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Fail-closed pepper check
    const pepper = (env.PASSWORD_PEPPER || '').trim();
    if (!pepper || pepper.length < 8) {
      return new Response(
        JSON.stringify({ success: false, error: 'Hệ thống bảo mật chưa sẵn sàng (Thiếu cấu hình pepper bảo mật).' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // Fail-closed WebCrypto check
    if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
      return new Response(
        JSON.stringify({ success: false, error: 'WebCrypto không khả dụng để sinh salt an toàn.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // Server generates salt via WebCrypto and hashes with PBKDF2 100,000 iterations
    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    const finalSalt = 'wcg_salt_' + Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const finalPasswordHash = await hashPasswordPBKDF2(newPassword, finalSalt, pepper);

    const authPepperFingerprint = await computeAuthPepperFingerprint(pepper);
    // Only the selected member ID can be updated. RETURNING confirms the
    // write in the same statement rather than reporting success for no row.
    const revokedAtMs = Date.now();
    let member: {
      id: string;
      username: string;
      display_name: string | null;
    } | null = null;
    try {
      member = await env.DB.prepare(`
        UPDATE members
        SET password_hash = ?,
            salt = ?,
            session_token = NULL,
            session_revoked_at = ?,
            updated_at = datetime('now')
        WHERE id = ?
        RETURNING id, username, display_name
      `).bind(finalPasswordHash, finalSalt, revokedAtMs, targetId).first<{
        id: string;
        username: string;
        display_name: string | null;
      }>();
    } catch (revErr: any) {
      if (!String(revErr?.message || revErr || '').toLowerCase().includes('session_revoked_at')) {
        throw revErr;
      }
      member = await env.DB.prepare(`
        UPDATE members
        SET password_hash = ?,
            salt = ?,
            session_token = NULL,
            updated_at = datetime('now')
        WHERE id = ?
        RETURNING id, username, display_name
      `).bind(finalPasswordHash, finalSalt, targetId).first<{
        id: string;
        username: string;
        display_name: string | null;
      }>();
    }

    if (!member) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy thành viên để đổi mật khẩu.' }),
        { status: 404, headers: CORS_HEADERS }
      );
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
      action: 'ADMIN_RESET_MEMBER_PASSWORD',
      targetId: member.id,
      targetUser: member.username,
      details: {
        memberId: member.id,
        username: member.username,
        algorithm: 'PBKDF2-SHA256-100K',
        auth_pepper_fingerprint: authPepperFingerprint,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        auth_pepper_fingerprint: authPepperFingerprint,
        message: `Đã đổi mật khẩu cho tài khoản ${member.display_name || member.username} thành công bằng chuẩn PBKDF2.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Lỗi máy chủ khi đổi mật khẩu: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
