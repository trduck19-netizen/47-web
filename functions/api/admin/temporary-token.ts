/**
 * Cloudflare Pages Function: Admin Temporary Audit Token Management API
 * Route: /api/admin/temporary-token
 * 
 * Cho phép Quản trị viên (đã xác thực Admin) quản lý vòng đời Khóa Kiểm Toán Tạm Thời:
 * 1. GET: Kiểm tra trạng thái token hiện tại, thời gian còn lại.
 * 2. POST (action: generate): Tạo token mới với thời hạn tùy chọn (1h, 2h, 4h, 12h, 24h).
 * 3. POST (action: revoke): Thu hồi và vô hiệu hóa token ngay lập tức.
 */

import { createTemporaryAuditToken, getSigningSecret, authenticateAdmin } from '../../services/auth_service';
import { getSettingD1, setSettingD1 } from '../../services/d1_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

async function isAuthorizedAdmin(request: Request, env: Env): Promise<boolean> {
  const configuredSecret = (env.ADMIN_API_KEY || '').trim();
  const authHeader = request.headers.get('Authorization') || '';
  const syncKeyHeader = request.headers.get('X-Sync-Key') || '';
  const adminKeyHeader = request.headers.get('X-Admin-Key') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';

  // 1. Admin API Key (Cloudflare env)
  if (configuredSecret && configuredSecret.length >= 16) {
    if (syncKeyHeader && syncKeyHeader === configuredSecret) return true;
    if (adminKeyHeader && adminKeyHeader === configuredSecret) return true;
    if (apiKeyHeader && apiKeyHeader === configuredSecret) return true;
    if (authHeader.startsWith('Bearer ') && authHeader.replace(/^Bearer\s+/i, '').trim() === configuredSecret) return true;
  }

  // 2. Admin Session Token or D1 Master/ADMIN_FULL API Key
  const candidateToken = (
    authHeader.replace(/^Bearer\s+/i, '').trim() ||
    adminKeyHeader.trim() ||
    apiKeyHeader.trim() ||
    syncKeyHeader.trim()
  );
  if (candidateToken && env.DB) {
    const adminAuth = await authenticateAdmin(env.DB, candidateToken, env);
    if (adminAuth.authenticated) return true;
  }

  return false;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET: Đọc trạng thái token kiểm toán hiện tại
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const authorized = await isAuthorizedAdmin(request, env);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: Bạn không có quyền quản trị.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    let activeData: any = null;
    if (env.DB) {
      try {
        activeData = await getSettingD1(env.DB, 'wcg_active_temp_audit_token_v1');
      } catch {}
    }

    if (!activeData || !activeData.token) {
      return new Response(
        JSON.stringify({
          success: true,
          hasActiveToken: false,
          tokenData: null,
        }),
        { headers: CORS_HEADERS }
      );
    }

    const now = Date.now();
    const isExpired = now > Number(activeData.expiresAtMs || 0);
    const isRevoked = Boolean(activeData.isRevoked);
    const remainingSeconds = Math.max(0, Math.floor((Number(activeData.expiresAtMs || 0) - now) / 1000));

    return new Response(
      JSON.stringify({
        success: true,
        hasActiveToken: !isExpired && !isRevoked,
        tokenData: {
          token: activeData.token,
          createdAt: activeData.createdAt,
          expiresAtMs: activeData.expiresAtMs,
          expiresAtVn: activeData.expiresAtVn,
          remainingSeconds,
          isExpired,
          isRevoked,
          durationHours: activeData.durationHours || 2,
        },
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || String(err) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST: Tạo hoặc thu hồi token kiểm toán
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const authorized = await isAuthorizedAdmin(request, env);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: Bạn không có quyền quản trị.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const action = String(body.action || 'generate').trim();

    // 1. Thu hồi token (Revoke)
    if (action === 'revoke') {
      if (env.DB) {
        let current: any = {};
        try {
          current = (await getSettingD1(env.DB, 'wcg_active_temp_audit_token_v1')) || {};
        } catch {}
        await setSettingD1(env.DB, 'wcg_active_temp_audit_token_v1', {
          ...current,
          isRevoked: true,
          revokedAt: new Date().toISOString(),
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Đã thu hồi và vô hiệu hóa khóa kiểm toán tạm thời thành công.',
        }),
        { headers: CORS_HEADERS }
      );
    }

    // 2. Tạo token mới (Generate)
    const secret = (env.JWT_SECRET || getSigningSecret(env)).trim();
    const durationHours = Math.max(0.5, Math.min(72, Number(body.expiresInHours) || 2));
    const expiresInMs = Math.round(durationHours * 3600 * 1000);

    const tokenResult = await createTemporaryAuditToken(secret, expiresInMs);

    if (env.DB) {
      await setSettingD1(env.DB, 'wcg_active_temp_audit_token_v1', {
        token: tokenResult.token,
        createdAt: new Date().toISOString(),
        expiresAtMs: tokenResult.expiresAtMs,
        expiresAtIso: tokenResult.expiresAtIso,
        expiresAtVn: tokenResult.expiresAtVn,
        durationHours,
        isRevoked: false,
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã tạo khóa kiểm toán tạm thời mới có hiệu lực trong ${durationHours} giờ.`,
        tokenData: {
          token: tokenResult.token,
          expiresAtMs: tokenResult.expiresAtMs,
          expiresAtVn: tokenResult.expiresAtVn,
          remainingSeconds: tokenResult.remainingSeconds,
          durationHours,
          isExpired: false,
          isRevoked: false,
        },
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || String(err) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
