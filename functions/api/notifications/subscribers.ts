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
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

async function isAuthorizedAdmin(request: Request, env: Env): Promise<boolean> {
  const auth = await verifyAdminAuth(request, env as any, 'NOTIFICATIONS_FULL');
  return auth.authorized;
}

export const onRequestOptions = async () => new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * List email subscribers for Admin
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
        'SELECT * FROM email_subscribers ORDER BY created_at DESC LIMIT 500'
      ).all().catch(() => ({ results: [] }));

      const subscribers = (rows?.results || []).map((r: any) => {
        let games = [];
        try { games = JSON.parse(r.subscribed_games || '[]'); } catch {}
        return {
          id: r.id,
          email: r.email,
          userId: r.user_id,
          notifyFollowedCodes: Boolean(r.notify_followed_codes),
          notifyGiveaways: Boolean(r.notify_giveaways),
          notifySales: Boolean(r.notify_sales),
          subscribedGames: games,
          isActive: Boolean(r.is_active),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });

      return new Response(
        JSON.stringify({ success: true, subscribers }),
        { headers: CORS_HEADERS }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({ success: false, message: err?.message || 'Error reading subscribers list' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return new Response(
    JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
    { status: 500, headers: CORS_HEADERS }
  );
};

/**
 * Delete or update subscriber status
 */
export const onRequestDelete = async (context: { request: Request; env: Env }) => {
  const { request, env } = context;

  const auth = await isAuthorizedAdmin(request, env);
  if (!auth) {
    return new Response(
      JSON.stringify({ success: false, message: 'Administrator permission required.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id');

    if (!id) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing subscriber ID to delete.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (env.DB) {
      await env.DB.prepare('DELETE FROM email_subscribers WHERE id = ?').bind(id).run();
      return new Response(
        JSON.stringify({ success: true, message: 'Subscriber deleted successfully.' }),
        { headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, message: 'D1 database is unavailable.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Error deleting subscriber' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
