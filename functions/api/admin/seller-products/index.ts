import { verifyAdminAuth } from '../../../services/mission_service';
import { ensureMarketplaceSchema } from '../../../services/d1_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: List marketplace products for moderation / management (§5.3)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const statusFilter = url.searchParams.get('status') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(10, parseInt(url.searchParams.get('limit') || '30', 10)));
    const offset = (page - 1) * limit;

    let query = `
      SELECT sp.*, s.name as seller_name, s.slug as seller_slug, s.status as seller_status,
             (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) as in_stock_count
      FROM seller_products sp
      JOIN sellers s ON sp.seller_id = s.id
      WHERE sp.deleted_at IS NULL
    `;
    const binds: any[] = [];

    if (statusFilter) {
      query += ` AND sp.status = ?`;
      binds.push(statusFilter);
    }

    query += ` ORDER BY CASE sp.status WHEN 'PENDING_REVIEW' THEN 0 WHEN 'REJECTED' THEN 1 ELSE 2 END, sp.created_at DESC LIMIT ? OFFSET ?`;
    binds.push(limit, offset);

    const prodsResult = await env.DB.prepare(query).bind(...binds).all<any>();

    let countQuery = `SELECT COUNT(*) as total FROM seller_products WHERE deleted_at IS NULL`;
    const countBinds: any[] = [];
    if (statusFilter) {
      countQuery += ` AND status = ?`;
      countBinds.push(statusFilter);
    }
    const [countResult, groupedCountsRes] = await Promise.all([
      env.DB.prepare(countQuery).bind(...countBinds).first<{ total: number }>(),
      env.DB
        .prepare("SELECT status, COUNT(*) as c FROM seller_products WHERE deleted_at IS NULL GROUP BY status")
        .all<{ status: string; c: number }>()
        .catch(() => ({ results: [] as Array<{ status: string; c: number }> })),
    ]);

    const statusCounts = {
      total: 0,
      pending_review: 0,
      approved: 0,
      rejected: 0,
    };
    for (const row of groupedCountsRes?.results || []) {
      const cnt = Number(row.c || 0);
      statusCounts.total += cnt;
      if (row.status === 'PENDING_REVIEW') statusCounts.pending_review += cnt;
      else if (row.status === 'APPROVED') statusCounts.approved += cnt;
      else if (row.status === 'REJECTED') statusCounts.rejected += cnt;
    }

    return new Response(
      JSON.stringify({
        success: true,
        products: prodsResult.results || [],
        counts: statusCounts,
        pagination: {
          page,
          limit,
          total: countResult?.total || 0,
          totalPages: Math.ceil((countResult?.total || 0) / limit),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
