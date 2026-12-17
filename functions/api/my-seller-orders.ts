import { ensureMarketplaceSchema } from '../services/d1_service';
import { authenticateCaller } from '../services/auth_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Customer purchased code vault (§6.3)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    if (!auth.authenticated || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please sign in with a valid account to view your purchased codes.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const buyerId = auth.member.id;
    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(50, Math.max(5, parseInt(url.searchParams.get('limit') || '20', 10)));
    const offset = (page - 1) * limit;

    const ordersResult = await env.DB
      .prepare(`
        SELECT 
          so.id, so.order_code, so.seller_id, s.name as seller_name, s.slug as seller_slug,
          so.product_id, so.product_name, so.product_type, so.game_slug, so.delivered_code, so.replacement_code,
          so.price_core, so.status, so.report_reason, so.resolution_type, so.resolution_note,
          so.reported_at, so.resolved_at, so.created_at, sp.cover_url, sp.warranty_type,
          so.shipping_address, so.shipping_carrier, so.tracking_code, so.fulfillment_note, so.selected_variant_json,
          sr.id as rating_id, sr.stars as rating_stars, sr.comment as rating_comment,
          sr.status as rating_status, sr.reject_reason as rating_reject_reason,
          sd.id as dispute_id, sd.status as dispute_status, sd.reason as dispute_reason,
          sd.detail as dispute_detail, sd.seller_response as dispute_seller_response,
          sd.resolution_note as dispute_resolution_note
        FROM seller_orders so
        LEFT JOIN sellers s ON so.seller_id = s.id
        LEFT JOIN seller_products sp ON so.product_id = sp.id
        LEFT JOIN seller_ratings sr ON so.id = sr.order_id
        LEFT JOIN seller_disputes sd ON so.id = sd.order_id
        WHERE so.buyer_member_id = ?
        ORDER BY so.created_at DESC
        LIMIT ? OFFSET ?
      `)
      .bind(buyerId, limit, offset)
      .all<any>();

    const rawOrders = ordersResult.results || [];
    const grantByOrderId = new Map<string, any>();
    if (rawOrders.length > 0) {
      const orderIds = rawOrders.map((o: any) => String(o.id || '')).filter(Boolean);
      if (orderIds.length > 0) {
        const placeholders = orderIds.map(() => '?').join(', ');
        const grantRows = await env.DB
          .prepare(
            `SELECT dfg.id, dfg.order_id, dfg.release_id, dfg.updates_policy,
                    dfg.max_downloads, dfg.download_count, dfg.status, dfg.last_downloaded_at,
                    r.version AS release_version, r.file_name AS release_file_name,
                    r.file_size_bytes AS release_file_size_bytes, r.sha256_hex AS release_sha256_hex
             FROM digital_file_grants dfg
             LEFT JOIN seller_product_releases r ON r.id = dfg.release_id
             WHERE dfg.buyer_member_id = ?
               AND dfg.status = 'ACTIVE'
               AND dfg.order_id IN (${placeholders})
             ORDER BY dfg.created_at DESC`
          )
          .bind(buyerId, ...orderIds)
          .all<any>()
          .catch(() => ({ results: [] as any[] }));
        for (const g of grantRows?.results || []) {
          const oid = String(g.order_id || '');
          if (oid && !grantByOrderId.has(oid)) {
            const maxDl = Math.max(1, Number(g.max_downloads || 5));
            const dlCount = Math.max(0, Number(g.download_count || 0));
            grantByOrderId.set(oid, {
              id: String(g.id),
              release_id: String(g.release_id || ''),
              updates_policy: String(g.updates_policy || 'PINNED_VERSION'),
              version: g.release_version ? String(g.release_version) : null,
              file_name: g.release_file_name ? String(g.release_file_name) : null,
              file_size_bytes: Number(g.release_file_size_bytes || 0),
              sha256_hex: g.release_sha256_hex ? String(g.release_sha256_hex) : null,
              download_count: dlCount,
              max_downloads: maxDl,
              remaining_downloads: Math.max(0, maxDl - dlCount),
              status: String(g.status || 'ACTIVE'),
              last_downloaded_at: g.last_downloaded_at || null,
            });
          }
        }
      }
    }
    const enrichedOrders = rawOrders.map((o: any) => {
      const stUpper = String(o.status || '').toUpperCase().trim();
      const isRefunded =
        stUpper === 'REFUNDED' ||
        stUpper === 'RESOLVED_REFUNDED' ||
        stUpper === 'REFUNDED_SUPPLIER_ERROR';
      return {
        ...o,
        delivered_code: isRefunded ? null : o.delivered_code,
        replacement_code: isRefunded ? null : o.replacement_code,
        digital_file_grant: isRefunded ? null : grantByOrderId.get(String(o.id || '')) || null,
      };
    });

    const countResult = await env.DB
      .prepare("SELECT COUNT(*) as total FROM seller_orders WHERE buyer_member_id = ?")
      .bind(buyerId)
      .first<{ total: number }>();

    return new Response(
      JSON.stringify({
        success: true,
        orders: enrichedOrders,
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
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
