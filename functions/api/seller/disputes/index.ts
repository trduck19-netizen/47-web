import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET /api/seller/disputes: Seller lists disputes for their store (§B)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;

    const url = new URL(request.url);
    const statusFilter = (url.searchParams.get('status') || '').toUpperCase().trim();
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(10, parseInt(url.searchParams.get('limit') || '30', 10)));
    const offset = (page - 1) * limit;

    // Count unresolved disputes (OPEN or WAITING_SELLER)
    const countUnresolvedRow = await env.DB
      .prepare(`
        SELECT COUNT(*) as unresolved_count
        FROM seller_disputes
        WHERE seller_id = ? AND status IN ('OPEN', 'WAITING_SELLER')
      `)
      .bind(seller.id)
      .first<any>();

    let sql = `
      SELECT 
        sd.*,
        so.order_code,
        so.product_name,
        so.price_core,
        so.delivered_code,
        so.replacement_code as order_replacement_code,
        so.is_affiliate_order,
        so.supplier_seller_id,
        so.hold_until,
        so.status as order_status,
        m.username as buyer_username
      FROM seller_disputes sd
      LEFT JOIN seller_orders so ON sd.order_id = so.id
      LEFT JOIN members m ON sd.buyer_member_id = m.id
      WHERE sd.seller_id = ?
    `;
    const binds: any[] = [seller.id];

    if (statusFilter && statusFilter !== 'ALL') {
      sql += ` AND sd.status = ?`;
      binds.push(statusFilter);
    }

    let countSql = `SELECT COUNT(*) as count FROM seller_disputes WHERE seller_id = ?`;
    const countBinds: any[] = [seller.id];
    if (statusFilter && statusFilter !== 'ALL') {
      countSql += ` AND status = ?`;
      countBinds.push(statusFilter);
    }

    const countRes = await env.DB.prepare(countSql).bind(...countBinds).first<any>();
    const totalFiltered = Number(countRes?.count) || 0;

    sql += ` ORDER BY sd.created_at DESC LIMIT ? OFFSET ?`;
    binds.push(limit, offset);

    const rowsRes = await env.DB.prepare(sql).bind(...binds).all<any>();
    const scopeUpper = String(storeAuth.scope || '').toUpperCase();
    const isReadOnlyCaller = storeAuth.role === 'VIEW_ORDERS' || scopeUpper === 'READ_ONLY';
    const safeDisputes = (rowsRes?.results || []).map((row: any) => {
      const isAffiliateReseller =
        Number(row.is_affiliate_order || 0) === 1 &&
        Boolean(row.supplier_seller_id) &&
        String(row.supplier_seller_id) !== String(seller.id);
      const ordStatusUpper = String(row.order_status || '').toUpperCase().trim();
      const isRefunded =
        ordStatusUpper === 'REFUNDED' ||
        ordStatusUpper === 'RESOLVED_REFUNDED' ||
        ordStatusUpper === 'REFUNDED_SUPPLIER_ERROR';
      if (isReadOnlyCaller || isAffiliateReseller || isRefunded) {
        return {
          ...row,
          delivered_code: null,
          order_replacement_code: null,
          seller_replacement_code: null,
          code_masked: true,
        };
      }
      return row;
    });

    return new Response(
      JSON.stringify({
        success: true,
        seller_id: seller.id,
        seller_name: seller.name,
        unresolved_count: Number(countUnresolvedRow?.unresolved_count) || 0,
        disputes: safeDisputes,
        pagination: {
          page,
          limit,
          total: totalFiltered,
          total_pages: Math.ceil(totalFiltered / limit),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Seller Get Disputes Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to fetch store disputes.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
