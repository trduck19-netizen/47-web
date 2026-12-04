import { shipmentLayout, shippingAccess, ownedShipmentOrders, shippingDenied } from '../../services/shipping_access';
import { CORS_HEADERS, Env } from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } });
};

/**
 * GET /api/shipping/:id
 * Tra cứu hành trình vận đơn theo mã vận đơn (tracking_code) hoặc ID
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const idOrTracking = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    const access = await shippingAccess(context.request, env);
    const { source } = await shipmentLayout(env.DB);
    if (!access.manager && !access.memberId) {
      const status = await env.DB.prepare(
        `SELECT carrier, current_status, updated_at FROM ${source} WHERE tracking_code = ? LIMIT 1`
      ).bind(idOrTracking).first();
      return Response.json({ success: Boolean(status), data: status }, {
        status: status ? 200 : 404, headers: { 'Cache-Control': 'no-store' },
      });
    }
    const statement = access.manager
      ? env.DB.prepare(`SELECT * FROM ${source} WHERE id = ?1 OR tracking_code = ?1 OR order_id = ?1 LIMIT 1`).bind(idOrTracking)
      : env.DB.prepare(`SELECT * FROM ${source} WHERE order_id IN (${ownedShipmentOrders()})
          AND (id = ?2 OR tracking_code = ?2 OR order_id = ?2) LIMIT 1`).bind(access.memberId, idOrTracking);
    const order = await statement.first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không tìm thấy thông tin vận đơn.' }),
        { status: 404, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    let timeline = [];
    try { timeline = JSON.parse(order.timeline_json || '[]'); } catch {}

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          ...order,
          timeline,
        },
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi tra cứu vận đơn.' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  }
};

/**
 * DELETE /api/shipping/:id
 * Xóa vận đơn (Zero Test Artifacts)
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const idOrTracking = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    const access = await shippingAccess(context.request, env);
    if (!access.manager) return shippingDenied();
    await env.DB.prepare('DELETE FROM shipping_orders WHERE id = ? OR tracking_code = ?').bind(idOrTracking, idOrTracking).run();

    return new Response(
      JSON.stringify({ success: true, message: 'Đã xóa vận đơn thành công.' }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi xóa vận đơn.' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  }
};

/**
 * PATCH /api/shipping/:id
 * Cập nhật trạng thái và bổ sung bước tiến trình giao hàng (Timeline)
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const idOrTracking = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    const access = await shippingAccess(request, env);
    if (!access.manager && !access.memberId) return shippingDenied();
    const layout = await shipmentLayout(env.DB);
    const scope = access.manager ? '' : `AND order_id IN (${ownedShipmentOrders(true)})`;
    const key = access.manager ? '?1' : '?2';
    const params = access.manager ? [idOrTracking] : [access.memberId, idOrTracking];
    const existing = await env.DB.prepare(`SELECT * FROM ${layout.source}
      WHERE (id = ${key} OR tracking_code = ${key}) ${scope} LIMIT 1`).bind(...params).first<any>();
    const body: any = await request.json().catch(() => ({}));
    const { status, title, description, location } = body;

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không tìm thấy vận đơn để cập nhật.' }),
        { status: 404, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
      );
    }

    let timeline: any[] = [];
    try { timeline = JSON.parse(existing.timeline_json || '[]'); } catch {}

    const nowIso = new Date().toISOString();

    if (title || description) {
      // Đánh dấu các bước cũ hoàn thành
      timeline = timeline.map((step) => ({ ...step, current: false, completed: true }));
      timeline.push({
        title: title || `Cập nhật trạng thái: ${status}`,
        description: description || '',
        location: location || '',
        timestamp: nowIso,
        completed: status === 'DELIVERED',
        current: status !== 'DELIVERED',
      });
    }

    const newStatus = status ? String(status).toUpperCase() : existing.current_status;

    const args = access.manager ? [] : [access.memberId];
    const write = env.DB.prepare(`UPDATE shipping_orders SET ${layout.status} = ?, ${layout.timeline} = ?, updated_at = ?
      WHERE id = ? AND updated_at IS ? AND ${layout.timeline} IS ? ${scope.replace(/\?1/g, '?7')}`)
      .bind(newStatus, JSON.stringify(timeline), nowIso, existing.id, existing.updated_at, existing.timeline_json, ...args);
    const writes = [write];
    if (newStatus === 'DELIVERED') {
      writes.push(env.DB.prepare(`UPDATE orders SET shipping_status = 'DELIVERED', updated_at = ?
        WHERE (id = ? OR order_code = ?) AND changes() = 1`).bind(nowIso, existing.order_id, existing.order_id));
    }
    const result = await env.DB.batch(writes);
    if (!result[0].meta.changes) return Response.json({ success: false, code: 'SHIPMENT_CHANGED' }, { status: 409 });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Cập nhật hành trình vận đơn thành công!',
        data: { id: existing.id, current_status: newStatus, timeline },
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi cập nhật vận đơn.' }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'private, no-store' } }
    );
  }
};
