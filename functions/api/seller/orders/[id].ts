import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Store order details
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in or provide a valid API key.' }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const orderId = params.id as string;
    const sellerId = auth.seller.id;

    const order = await env.DB
      .prepare(`
        SELECT so.*, 
               (SELECT code_encrypted FROM seller_codes WHERE id = so.code_id) as delivered_code_encrypted
        FROM seller_orders so
        WHERE so.id = ? AND so.seller_id = ?
        LIMIT 1
      `)
      .bind(orderId, sellerId)
      .first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error: 'Order does not exist or does not belong to your store.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const scopeUpper = String(auth.scope || '').toUpperCase();
    const isReadOnlyCaller = auth.role === 'VIEW_ORDERS' || scopeUpper === 'READ_ONLY';
    const isAffiliateReseller =
      Number(order.is_affiliate_order || 0) === 1 &&
      Boolean(order.supplier_seller_id) &&
      String(order.supplier_seller_id) !== String(sellerId);
    const orderStatusUpper = String(order.status || '').toUpperCase().trim();
    const isRefundedOrder =
      orderStatusUpper === 'REFUNDED' ||
      orderStatusUpper === 'RESOLVED_REFUNDED' ||
      orderStatusUpper === 'REFUNDED_SUPPLIER_ERROR';
    const safeOrder =
      isReadOnlyCaller || isAffiliateReseller || isRefundedOrder
        ? {
            ...order,
            delivered_code: null,
            replacement_code: null,
            delivered_code_encrypted: null,
            code_masked: true,
          }
        : order;

    return new Response(
      JSON.stringify({ success: true, order: safeOrder }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// POST: Perform order actions (CONFIRM: confirm order, SHIPPING: update shipping/delivery)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in or provide a valid API key.' }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const orderId = params.id as string;
    const sellerId = auth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body.action || 'CONFIRM').toUpperCase().trim();
    const nowIso = new Date().toISOString();

    const order = await env.DB
      .prepare('SELECT * FROM seller_orders WHERE id = ? AND seller_id = ? LIMIT 1')
      .bind(orderId, sellerId)
      .first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error: 'Order does not exist or does not belong to your store.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (action === 'CONFIRM') {
      if (order.status !== 'PAID') {
        return new Response(
          JSON.stringify({ success: false, error: `Cannot confirm an order in status "${order.status}".` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const confirmRes = await env.DB
        .prepare("UPDATE seller_orders SET status = 'DELIVERED', updated_at = ? WHERE id = ? AND status = 'PAID'")
        .bind(nowIso, orderId)
        .run();

      if ((confirmRes.meta?.changes ?? 0) === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Order status has already changed and cannot be confirmed again.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: `Order "${order.order_code || orderId}" confirmed successfully.`,
          status: 'DELIVERED',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'SHIPPING' || action === 'DELIVER_MANUAL') {
      const currentStatusUpper = String(order.status || '').toUpperCase().trim();
      if (!['PAID', 'PROCESSING', 'SHIPPING'].includes(currentStatusUpper)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Cannot update shipping / fulfillment for an order in status "${order.status}".`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const trackingCode = String(body.tracking_code || '').trim();
      const carrier = String(body.carrier || body.shipping_carrier || '').trim();
      const shippingNote = String(body.note || body.fulfillment_note || '').trim();
      const deliveredPayload = body.delivered_content ? String(body.delivered_content).trim() : null;

      const detailsJson = JSON.stringify({
        tracking_code: trackingCode,
        carrier,
        shipping_note: shippingNote,
        updated_at: nowIso,
      });

      const nextOrderStatus =
        action === 'DELIVER_MANUAL'
          ? 'DELIVERED'
          : action === 'SHIPPING'
            ? 'SHIPPING'
            : order.status;

      const updateRes = await env.DB
        .prepare(`
          UPDATE seller_orders
          SET status = ?,
              tracking_code = COALESCE(?, tracking_code),
              shipping_carrier = COALESCE(?, shipping_carrier),
              fulfillment_note = COALESCE(?, fulfillment_note),
              delivered_code = COALESCE(?, delivered_code),
              pending_manual_code = CASE WHEN ? = 'DELIVER_MANUAL' THEN 0 ELSE pending_manual_code END,
              resolution_note = ?,
              updated_at = ?
          WHERE id = ?
            AND UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING')
        `)
        .bind(
          nextOrderStatus,
          trackingCode || null,
          carrier || null,
          shippingNote || null,
          deliveredPayload,
          action,
          detailsJson,
          nowIso,
          orderId
        )
        .run();

      if ((updateRes.meta?.changes ?? 0) === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Order status changed concurrently; unable to update shipping / fulfillment.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      if (action === 'SHIPPING' && trackingCode) {
        try {
          const { notifySellerTelegramBotOrderShipped } = await import('../../../services/seller_telegram_bot_service');
          await notifySellerTelegramBotOrderShipped(env.DB, env as any, {
            orderId,
            sellerId,
            orderCode: order.order_code || orderId,
            productName: order.product_name || 'Order',
            carrier: carrier || order.shipping_carrier || 'Carrier',
            trackingCode,
            shippingNote: shippingNote || null,
          });
        } catch {
          // Non-blocking notification; shipping status already committed to D1
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          message:
            action === 'DELIVER_MANUAL'
              ? 'Service / order deliverables marked as fulfilled for the buyer!'
              : 'Shipping details and tracking number updated successfully!',
          status: nextOrderStatus,
          tracking_code: trackingCode,
          carrier,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Invalid action. Please choose CONFIRM or SHIPPING.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
