import { verifyAdminAuth } from '../../../services/mission_service';
import { ensureScamRiskTables } from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureScamRiskTables(env.DB);
    const url = new URL(request.url);
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 100), 1), 200);
    const eventFilter = String(url.searchParams.get('event_type') || '').trim().toUpperCase();

    const query = eventFilter && eventFilter !== 'ALL'
      ? env.DB
          .prepare(`
            SELECT l.*, s.name as seller_name, s.slug as seller_slug
            FROM risk_decision_logs l
            LEFT JOIN sellers s ON l.seller_id = s.id
            WHERE l.event_type = ?
            ORDER BY l.created_at DESC
            LIMIT ?
          `)
          .bind(eventFilter, limit)
      : env.DB
          .prepare(`
            SELECT l.*, s.name as seller_name, s.slug as seller_slug
            FROM risk_decision_logs l
            LEFT JOIN sellers s ON l.seller_id = s.id
            ORDER BY l.created_at DESC
            LIMIT ?
          `)
          .bind(limit);

    const res = await query.all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        logs: res?.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load risk decision logs.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
