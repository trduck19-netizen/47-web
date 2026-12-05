import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { readJsonBodyWithLimit } from '../../../services/security_utils';
import {
  CarrierCode,
  normalizeCarrierCode,
  resolveShippingCredentials,
  ShippingCarrierEnv,
  timingSafeEqualShipping,
} from '../../../services/shipping_carrier_service';

interface Env extends ShippingCarrierEnv {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Shipping-Secret, X-Webhook-Secret, Token',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

type NormalizedShippingStatus =
  | 'CREATED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'RETURNED'
  | 'CANCELLED';

function mapCarrierWebhookPayload(carrier: CarrierCode, body: any): {
  trackingCode: string;
  status: NormalizedShippingStatus;
  statusTitle: string;
  description: string;
} {
  if (carrier === 'GHTK') {
    const trackingCode = String(body?.label_id || body?.partner_id || body?.tracking_code || '').trim();
    const statusId = Number(body?.status_id);
    let status: NormalizedShippingStatus = 'IN_TRANSIT';
    if (statusId === -1) status = 'CANCELLED';
    else if (statusId === 1 || statusId === 2) status = 'CREATED';
    else if (statusId === 3) status = 'PICKED_UP';
    else if (statusId === 4) status = 'OUT_FOR_DELIVERY';
    else if (statusId === 5 || statusId === 6) status = 'DELIVERED';
    else if (statusId === 9 || statusId === 11 || statusId === 20 || statusId === 21) status = 'RETURNED';
    return {
      trackingCode,
      status,
      statusTitle: `GHTK: ${status}`,
      description: String(body?.reason || body?.action_time || `Cập nhật trạng thái GHTK (mã ${statusId})`).trim(),
    };
  }

  if (carrier === 'GHN') {
    const trackingCode = String(body?.OrderCode || body?.order_code || body?.tracking_code || '').trim();
    const raw = String(body?.Status || body?.status || '').toLowerCase().trim();
    let status: NormalizedShippingStatus = 'IN_TRANSIT';
    if (raw === 'cancel' || raw === 'cancelled') status = 'CANCELLED';
    else if (raw === 'ready_to_pick' || raw === 'picking') status = 'CREATED';
    else if (raw === 'picked' || raw === 'storing') status = 'PICKED_UP';
    else if (raw === 'delivering') status = 'OUT_FOR_DELIVERY';
    else if (raw === 'delivered') status = 'DELIVERED';
    else if (raw.includes('return') || raw === 'delivery_fail') status = 'RETURNED';
    return {
      trackingCode,
      status,
      statusTitle: `GHN: ${status}`,
      description: String(body?.Description || body?.Reason || `Cập nhật trạng thái GHN (${raw || status})`).trim(),
    };
  }

  // Viettel Post (VTP)
  const data = body?.DATA || body?.data || body || {};
  const trackingCode = String(data?.ORDER_NUMBER || body?.tracking_code || '').trim();
  const vtpCode = Number(data?.ORDER_STATUS);
  let status: NormalizedShippingStatus = 'IN_TRANSIT';
  if (vtpCode === 107 || vtpCode === 201) status = 'CANCELLED';
  else if (vtpCode === 100 || vtpCode === 102 || vtpCode === 103) status = 'CREATED';
  else if (vtpCode === 105 || vtpCode === 200) status = 'PICKED_UP';
  else if (vtpCode === 500) status = 'OUT_FOR_DELIVERY';
  else if (vtpCode === 501) status = 'DELIVERED';
  else if (vtpCode === 502 || vtpCode === 504 || vtpCode === 505) status = 'RETURNED';
  return {
    trackingCode,
    status,
    statusTitle: `Viettel Post: ${status}`,
    description: String(data?.NOTE || data?.STATUS_NAME || `Cập nhật trạng thái Viettel Post (mã ${vtpCode})`).trim(),
  };
}

/**
 * POST /api/webhooks/shipping/:carrier
 * Webhook nhận cập nhật hành trình tự động từ GHTK / GHN / Viettel Post (Fail-Closed shared secret)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database unavailable' }), { status: 500, headers: CORS_HEADERS });
    }

    const creds = await resolveShippingCredentials(env);
    if (!creds.webhookSecret) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SHIPPING_WEBHOOK_SECRET_NOT_CONFIGURED',
          error: 'Chưa cấu hình SHIPPING_WEBHOOK_SECRET. Webhook vận chuyển tạm khóa fail-closed cho tới khi bạn thêm secret.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const incomingSecret = String(
      request.headers.get('X-Shipping-Secret') ||
        request.headers.get('X-Webhook-Secret') ||
        request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ||
        url.searchParams.get('secret') ||
        ''
    ).trim();

    if (!incomingSecret || !timingSafeEqualShipping(incomingSecret, creds.webhookSecret)) {
      return new Response(
        JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Invalid shipping webhook secret.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    const carrier = normalizeCarrierCode(String(params?.carrier || 'GHTK'));
    const bodyRead = await readJsonBodyWithLimit<any>(request, 65536);
    if (!bodyRead.ok) {
      return new Response(
        JSON.stringify({ success: false, code: bodyRead.code, error: bodyRead.error }),
        { status: bodyRead.status, headers: CORS_HEADERS }
      );
    }
    const body = bodyRead.data;
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ success: false, error: 'JSON payload required' }), { status: 400, headers: CORS_HEADERS });
    }

    const parsed = mapCarrierWebhookPayload(carrier, body);
    if (!parsed.trackingCode) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing tracking code in carrier webhook payload.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const row = await env.DB.prepare(
      'SELECT id, order_id, timeline_json, current_status FROM shipping_orders WHERE tracking_code = ? LIMIT 1'
    )
      .bind(parsed.trackingCode)
      .first<any>();

    if (!row) {
      return new Response(
        JSON.stringify({
          success: true,
          matched: false,
          carrier,
          tracking_code: parsed.trackingCode,
          message: 'Tracking code not found in shipping_orders (acknowledged).',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    let timeline: any[] = [];
    try {
      const parsedTl = JSON.parse(row.timeline_json || '[]');
      if (Array.isArray(parsedTl)) timeline = parsedTl;
    } catch {}

    // Idempotency: tránh nối trùng mốc timeline khi hãng vận chuyển gửi lại cùng 1 webhook sự kiện
    const eventKey = `${carrier}:${parsed.status}:${parsed.statusTitle}:${parsed.description}`.slice(0, 240);
    const lastEntry = timeline.length > 0 ? timeline[timeline.length - 1] : null;
    const isDuplicateEvent =
      Boolean(lastEntry && lastEntry.event_key === eventKey) ||
      (String(row.current_status || '').toUpperCase() === parsed.status &&
        lastEntry &&
        String(lastEntry.title || '') === parsed.statusTitle &&
        String(lastEntry.description || '') === parsed.description);

    if (isDuplicateEvent) {
      return new Response(
        JSON.stringify({
          success: true,
          matched: true,
          idempotent: true,
          carrier,
          tracking_code: parsed.trackingCode,
          order_id: row.order_id,
          status: parsed.status,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    timeline = timeline.map((step) => ({ ...step, current: false, completed: true }));
    timeline.push({
      event_key: eventKey,
      title: parsed.statusTitle,
      description: parsed.description,
      timestamp: nowIso,
      completed: true,
      current: true,
    });

    await env.DB.prepare(
      'UPDATE shipping_orders SET current_status = ?, timeline_json = ?, updated_at = ? WHERE id = ?'
    )
      .bind(parsed.status, JSON.stringify(timeline), nowIso, row.id)
      .run();

    const mappedOrderShippingStatus =
      parsed.status === 'DELIVERED'
        ? 'DELIVERED'
        : parsed.status === 'CANCELLED' || parsed.status === 'RETURNED'
          ? 'CANCELLED'
          : 'SHIPPING';

    if (row.order_id) {
      await env.DB.prepare(
        'UPDATE orders SET shipping_status = ?, updated_at = ? WHERE id = ? OR order_code = ?'
      )
        .bind(mappedOrderShippingStatus, nowIso, row.order_id, row.order_id)
        .run()
        .catch(() => {});
    }

    // Đồng bộ trạng thái vận chuyển sang đơn vật lý gian hàng (seller_orders) theo order_id / order_code / tracking_code
    const orderMatchKey = String(row.order_id || '').trim();
    await env.DB.prepare(
      `UPDATE seller_orders
       SET status = ?, updated_at = ?
       WHERE product_type = 'physical'
         AND status NOT IN ('COMPLETED', 'REFUNDED')
         AND (tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?)))`
    )
      .bind(mappedOrderShippingStatus, nowIso, parsed.trackingCode, orderMatchKey, orderMatchKey, orderMatchKey)
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        matched: true,
        idempotent: false,
        carrier,
        tracking_code: parsed.trackingCode,
        order_id: row.order_id,
        status: parsed.status,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Shipping webhook processing failed.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
