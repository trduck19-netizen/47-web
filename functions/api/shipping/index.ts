import { CORS_HEADERS, Env, verifyAdminAuth } from '../../services/mission_service';
import {
  createCarrierShipment,
  getTrackingLookupUrl,
  normalizeCarrierCode,
} from '../../services/shipping_carrier_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/shipping
 * Danh sách vận đơn bưu chính (GHTK, GHN, Viettel Post) — yêu cầu quyền SHIPPING_FULL
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Yêu cầu quyền quản trị Vận Chuyển (SHIPPING_FULL).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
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

    if (carrier) {
      conditions.push('carrier = ?');
      params.push(normalizeCarrierCode(carrier));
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

    const countQuery = `SELECT COUNT(*) as total FROM shipping_orders ${whereClause}`;
    const totalRow = await env.DB.prepare(countQuery).bind(...params).first<any>();
    const total = Number(totalRow?.total || 0);

    const query = `
      SELECT id, order_id, carrier, tracking_code, customer_name, customer_phone,
             destination_address, package_weight_grams, shipping_fee, current_status,
             timeline_json, created_at, updated_at
      FROM shipping_orders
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
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tải danh sách vận đơn.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/shipping
 * Tạo đơn vận chuyển thật qua API hãng (GHTK / GHN / Viettel Post) hoặc ghi nhận mã vận đơn thủ công (`manual_tracking_code`)
 * Fail-Closed: Không tự sinh mã vận đơn giả khi chưa cấu hình token hãng!
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Yêu cầu quyền quản trị Vận Chuyển (SHIPPING_FULL).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      order_id,
      carrier = 'GHTK',
      customer_name,
      customer_phone,
      destination_address,
      province,
      district,
      ward,
      to_district_id,
      to_ward_code,
      package_weight_grams = 500,
      shipping_fee = 30000,
      cod_amount_vnd = 0,
      order_value_vnd = 0,
      note = '',
      manual_tracking_code = '',
      items,
    } = body;

    if (!order_id || !customer_name || !customer_phone || !destination_address) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Vui lòng cung cấp đầy đủ: order_id, customer_name, customer_phone, destination_address.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanCarrier = normalizeCarrierCode(carrier);
    const cleanManualCode = String(manual_tracking_code || '').trim();
    let trackingCode = cleanManualCode;
    let effectiveFee = Number(shipping_fee) || 0;
    let source = 'MANUAL_WAYBILL';

    if (!cleanManualCode) {
      const liveRes = await createCarrierShipment(env as any, {
        orderId: String(order_id),
        carrier: cleanCarrier,
        customerName: String(customer_name),
        customerPhone: String(customer_phone),
        destinationAddress: String(destination_address),
        province,
        district,
        ward,
        toDistrictId: to_district_id ? Number(to_district_id) : undefined,
        toWardCode: to_ward_code ? String(to_ward_code) : undefined,
        packageWeightGrams: Number(package_weight_grams) || 500,
        codAmountVnd: Number(cod_amount_vnd) || 0,
        orderValueVnd: Number(order_value_vnd) || 0,
        note: String(note || ''),
        items: Array.isArray(items) ? items : undefined,
      });

      if (!liveRes.success || !liveRes.trackingCode) {
        const status = liveRes.configured === false ? 400 : 502;
        return new Response(
          JSON.stringify({
            success: false,
            configured: liveRes.configured,
            code: liveRes.code || 'CARRIER_WAYBILL_FAILED',
            carrier: cleanCarrier,
            message: liveRes.error || 'Không thể tạo vận đơn qua API hãng vận chuyển.',
          }),
          { status, headers: CORS_HEADERS }
        );
      }

      trackingCode = liveRes.trackingCode;
      if (liveRes.shippingFee && liveRes.shippingFee > 0) {
        effectiveFee = liveRes.shippingFee;
      }
      source = liveRes.source || `LIVE_${cleanCarrier}_API`;
    }

    const id = `ship_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    const initialTimeline = [
      {
        title: cleanManualCode ? 'Đã cập nhật mã vận đơn thủ công' : 'Đơn hàng đã được đẩy lên hãng vận chuyển',
        description: `Mã vận đơn ${trackingCode} (${cleanCarrier} — ${source}). Đang chờ bưu tá lấy hàng.`,
        timestamp: nowIso,
        completed: true,
        current: true,
      },
    ];

    await env.DB.prepare(`
      INSERT INTO shipping_orders (
        id, order_id, carrier, tracking_code, customer_name, customer_phone,
        destination_address, package_weight_grams, shipping_fee, current_status,
        timeline_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CREATED', ?, ?, ?)
    `).bind(
      id,
      order_id,
      cleanCarrier,
      trackingCode,
      customer_name,
      customer_phone,
      destination_address,
      Number(package_weight_grams) || 500,
      effectiveFee,
      JSON.stringify(initialTimeline),
      nowIso,
      nowIso
    ).run();

    // Cập nhật ngược tracking_code và carrier vào bảng orders nếu có
    await env.DB.prepare(`
      UPDATE orders
      SET tracking_code = ?, shipping_carrier = ?, shipping_status = 'PICKING', updated_at = ?
      WHERE id = ? OR order_code = ?
    `).bind(trackingCode, cleanCarrier, nowIso, order_id, order_id).run().catch(() => {});

    const trackingLookupUrl = getTrackingLookupUrl(cleanCarrier, trackingCode);

    return new Response(
      JSON.stringify({
        success: true,
        configured: true,
        source,
        message: 'Tạo mã vận đơn bưu chính thành công!',
        data: {
          id,
          order_id,
          carrier: cleanCarrier,
          tracking_code: trackingCode,
          tracking_lookup_url: trackingLookupUrl,
          shipping_fee: effectiveFee,
          status: 'CREATED',
          source,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tạo vận đơn.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
