import { authenticateAdmin } from '../../services/auth_service';
import { ensureNotificationTablesD1 } from './_emailHelper';

interface Env {
  DB?: any;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

async function isAuthorizedAdmin(request: Request, env: Env): Promise<boolean> {
  const configuredSecret = (env.ADMIN_API_KEY || '').trim();
  const authHeader = request.headers.get('Authorization') || '';
  const syncKeyHeader = request.headers.get('X-Sync-Key') || '';
  const adminKeyHeader = request.headers.get('X-Admin-Key') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';

  if (configuredSecret && configuredSecret.length >= 16) {
    if (syncKeyHeader && syncKeyHeader === configuredSecret) return true;
    if (adminKeyHeader && adminKeyHeader === configuredSecret) return true;
    if (apiKeyHeader && apiKeyHeader === configuredSecret) return true;
    if (authHeader.startsWith('Bearer ') && authHeader.replace('Bearer ', '').trim() === configuredSecret) return true;
  }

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

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Lấy danh sách 100 log gửi email gần nhất cho Admin
 */
export const onRequestGet = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const auth = await isAuthorizedAdmin(request, env);
  if (!auth) {
    return new Response(
      JSON.stringify({ success: false, message: 'Yêu cầu quyền quản trị viên.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (env.DB) {
    await ensureNotificationTablesD1(env.DB);
    try {
      const rows: any = await env.DB.prepare(
        'SELECT * FROM email_notification_logs ORDER BY created_at DESC LIMIT 100'
      ).all().catch(() => ({ results: [] }));

      const logs = (rows?.results || []).map((r: any) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        subject: r.subject,
        recipientCount: Number(r.recipient_count || 0),
        successCount: Number(r.success_count || 0),
        status: r.status,
        sentBy: r.sent_by,
        errorMessage: r.error_message,
        createdAt: r.created_at,
      }));

      return new Response(
        JSON.stringify({ success: true, logs }),
        { headers: CORS_HEADERS }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({ success: false, message: err?.message || 'Lỗi đọc logs email' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return new Response(
    JSON.stringify({ success: false, message: 'D1 database không khả dụng.' }),
    { status: 500, headers: CORS_HEADERS }
  );
};
