import { verifyAdminAuth } from '../../services/mission_service';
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
  const auth = await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
  return auth.authorized;
}

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Fetch the 100 most recent email dispatch logs for Admin
 */
export const onRequestGet = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const auth = await isAuthorizedAdmin(request, env);
  if (!auth) {
    return new Response(
      JSON.stringify({ success: false, message: 'Administrator permission required.' }),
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
        JSON.stringify({ success: false, message: err?.message || 'Error reading email logs' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return new Response(
    JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
    { status: 500, headers: CORS_HEADERS }
  );
};
