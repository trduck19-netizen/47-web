import { shipmentLayout, ownedShipmentOrders, shippingAccess, shippingDenied } from '../../services/shipping_access';
import { CORS_HEADERS, Env } from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } });
};

/**
 * GET /api/shipping
 * Danh sách vận đơn bưu chính (GHTK, GHN, Viettel Post)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    const url = new URL(request.url);
    const carrier = url.searchParams.get('carrier') || '';
    const status = url.searchParams.get('status') || '';
    const search = url.searchParams.get('search') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];

    const access = await shippingAccess(request, env);
    if (!access.manager) {
      if (!access.memberId) return shippingDenied();
      conditions.push(`order_id IN (${ownedShipmentOrders()})`);
      params.push(access.memberId);
    }

    if (carrier) {
      conditions.push('carrier = ?');
      params.push(carrier.toUpperCase());
    }

    if (status) {
      conditions.push('current_status = ?');
      params.push(status.toUpperCase());
    }

    if (search.trim()) {
      conditions.push('(tracking_code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ? OR order_id LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { source } = await shipmentLayout(env.DB);
    const countQuery = `SELECT COUNT(*) as total FROM ${source} ${whereClause}`;
    const totalRow = await env.DB.prepare(countQuery).bind(...params).first<any>();
    const total = Number(totalRow?.total || 0);

    const query = `
      SELECT id, order_id, carrier, tracking_code, customer_name, customer_phone,
             destination_address, package_weight_grams, shipping_fee, current_status,
             timeline_json, created_at, updated_at
      FROM ${source}
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `;

    const { results } = await env.DB.prepare(query).bind(...params, limit, offset).all<any>();

    const items = (results || []).map((s: any) => {
      let timeline = [];
      try { timeline = JSON.parse(s.timeline_json || '[]'); } catch {}
      return { ...s, timeline };
    });

    return new Response(
      JSON.stringify({
        success: true,
        data: items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tải danh sách vận đơn.' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  }
};

/**
 * POST /api/shipping
 * Tạo đơn vận chuyển tự động (Đấu nối GHTK / GHN / Viettel Post)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      order_id,
      customer_name,
      customer_phone,
      destination_address,
    } = body;

    if (!order_id || !customer_name || !customer_phone || !destination_address) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Vui lòng cung cấp đầy đủ: order_id, customer_name, customer_phone, destination_address.',
        }),
        { status: 400, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    const access = await shippingAccess(request, env);
    if (!access.manager) {
      if (!access.memberId) return shippingDenied();
      const owned = await env.DB.prepare(`SELECT 1 WHERE ?2 IN (${ownedShipmentOrders(true)})`)
        .bind(access.memberId, order_id).first();
      if (!owned) return shippingDenied();
    }
    return Response.json({ success: false, code: 'CARRIER_BOOKING_NOT_CONFIGURED' }, { status: 503 });
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tạo vận đơn.' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  }
};
