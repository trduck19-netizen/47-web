import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import {
  normalizePlatformOrderStates,
  normalizeSellerOrderStates,
  resolvePaymentMethodGroup,
  resolveSpecificPlatformPaymentMethod,
  resolveSpecificSellerPaymentMethod,
} from '../../../services/order_status_service';
import { secureRandomFloat } from '../../../services/secure_random';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/orders/:id
 * Load full order details (including delivered inventory codes) for both platform (`orders`) and seller (`seller_orders`) orders.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    let targetId = String(params?.id || '').trim();
    if (!targetId) {
      const parts = url.pathname.split('/').filter(Boolean);
      const lastPart = parts[parts.length - 1];
      if (lastPart && lastPart !== 'orders') {
        targetId = lastPart;
      }
    }

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing order ID (:id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Lookup platform order
    const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ? OR order_code = ? LIMIT 1')
      .bind(targetId, targetId)
      .first<any>()
      .catch(() => null);

    if (order) {
      const deliveredCodes = await env.DB.prepare(
        'SELECT id, code_content, status, sold_at FROM inventory_codes WHERE order_id = ?'
      )
        .bind(order.id)
        .all<any>()
        .catch(() => ({ results: [] as any[] }));

      let inlineCodes: string[] = [];
      const rawJson = order.delivered_codes || order.delivered_codes_json;
      if (typeof rawJson === 'string' && rawJson.trim()) {
        try {
          const parsed = JSON.parse(rawJson);
          inlineCodes = Array.isArray(parsed) ? parsed.map(String) : [String(rawJson)];
        } catch {
          inlineCodes = [String(rawJson)];
        }
      } else if (Array.isArray(rawJson)) {
        inlineCodes = rawJson.map(String);
      }

      const dbCodeItems = (deliveredCodes?.results || []).map((c: any) => ({
        id: c.id,
        codeContent: c.code_content,
        status: c.status,
        soldAt: c.sold_at,
      }));
      const codeStrings =
        dbCodeItems.length > 0 ? dbCodeItems.map((c: any) => String(c.codeContent || '')).filter(Boolean) : inlineCodes;

      const norm = normalizePlatformOrderStates(order);
      const specificMethod = resolveSpecificPlatformPaymentMethod(order);
      const methodGroup = resolvePaymentMethodGroup({ paymentMethod: specificMethod, orderId: order.id });
      const amountNum = Number(order.total_amount ?? order.amount ?? 0);

      return new Response(
        JSON.stringify({
          success: true,
          order: {
            id: order.id,
            orderCode: order.order_code || order.id,
            orderSource: 'PLATFORM',
            memberId: order.member_id || order.user_id || '',
            buyerName: order.customer_name || order.buyer_email || order.customer_email || 'Customer',
            buyerEmail: order.buyer_email || order.customer_email || '',
            buyerPhone: order.customer_phone || order.shipping_phone || '',
            shippingName: order.shipping_name || order.customer_name || '',
            shippingPhone: order.shipping_phone || order.customer_phone || '',
            shippingNote: order.shipping_notes || order.shipping_note || '',
            carrier: order.shipping_carrier || order.carrier || '',
            productId: order.product_id || '',
            productTitle: order.product_title || '',
            productType: norm.orderType === 'PHYSICAL' ? 'physical' : 'digital',
            orderType: norm.orderType,
            quantity: Number(order.quantity || 1),
            unitPrice: Number(order.unit_price || 0),
            subtotalAmount: Number(order.subtotal_amount ?? amountNum),
            shippingFee: Number(order.shipping_fee || 0),
            amount: amountNum,
            totalAmount: amountNum,
            originalPrice: order.original_price !== null && order.original_price !== undefined ? Number(order.original_price) : null,
            pricePaid: order.price_paid !== null && order.price_paid !== undefined ? Number(order.price_paid) : amountNum,
            discountType: order.discount_type || null,
            discountAmount: Number(order.discount_amount || 0),
            priceRule: order.price_rule || null,
            paymentMethod: specificMethod,
            paymentMethodGroup: methodGroup,
            paymentStatus: norm.paymentStatus,
            shippingStatus: norm.shippingStatus,
            shippingCarrier: order.shipping_carrier || null,
            trackingCode: order.tracking_code || null,
            shippingAddress: order.shipping_address || '',
            status: norm.status,
            rawStatus: norm.rawStatus,
            expiresAt: order.expires_at || null,
            paidAt: order.paid_at || null,
            sepayTransactionId: order.sepay_transaction_id || null,
            deliveredCodes: dbCodeItems.length > 0 ? dbCodeItems : codeStrings.map((code, idx) => ({ id: `inline_${idx}`, codeContent: code, status: 'SOLD', soldAt: order.paid_at || order.created_at })),
            deliveredCodeStrings: codeStrings,
            createdAt: order.created_at,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. Fallback lookup in seller_orders (excluding deleted_at)
    const sellerOrder = await env.DB.prepare(
      `SELECT so.*, spo.parent_order_code, sp.fulfillment_mode, sp.delivery_type
       FROM seller_orders so
       LEFT JOIN seller_parent_orders spo ON spo.id = so.parent_order_id
       LEFT JOIN seller_products sp ON sp.id = so.product_id
       WHERE (so.id = ? OR so.order_code = ?) AND so.deleted_at IS NULL
       LIMIT 1`
    )
      .bind(targetId, targetId)
      .first<any>()
      .catch(async () =>
        env.DB.prepare('SELECT * FROM seller_orders WHERE (id = ? OR order_code = ?) AND deleted_at IS NULL LIMIT 1')
          .bind(targetId, targetId)
          .first<any>()
          .catch(() => null)
      );

    if (!sellerOrder) {
      return new Response(
        JSON.stringify({ success: false, error: `Order "${targetId}" not found.` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const norm = normalizeSellerOrderStates(sellerOrder);
    const specificMethod = resolveSpecificSellerPaymentMethod(sellerOrder);
    const methodGroup = resolvePaymentMethodGroup({
      paymentMethod: specificMethod,
      paymentChannel: sellerOrder.payment_channel,
      orderId: sellerOrder.id,
    });
    const sellerGrossCore = Number(sellerOrder.price_core || 0);
    const shopDiscountNum = Number(sellerOrder.discount_core) || 0;
    const platDiscountNum = Number(sellerOrder.platform_discount_core) || 0;
    const amountNum = Math.max(0, sellerGrossCore - platDiscountNum);
    const discountNum = shopDiscountNum + platDiscountNum;
    const codeStrings = sellerOrder.delivered_code ? [String(sellerOrder.delivered_code)] : [];
    let varMeta: any = {};
    if (sellerOrder.selected_variant_json) {
      try {
        const parsed = JSON.parse(String(sellerOrder.selected_variant_json));
        if (parsed && typeof parsed === 'object') varMeta = parsed;
      } catch {}
    }
    const shipFeeNum = Math.max(0, Number(varMeta.shipping_fee || 0));
    const shipNameVal = String(varMeta.recipient_name || (norm.orderType === 'PHYSICAL' ? sellerOrder.buyer_name || '' : ''));
    const shipPhoneVal = String(varMeta.recipient_phone || '');
    const shipNoteVal = String(sellerOrder.fulfillment_note || varMeta.shipping_note || '');

    return new Response(
      JSON.stringify({
        success: true,
        order: {
          id: sellerOrder.id,
          orderCode: sellerOrder.order_code || sellerOrder.parent_order_code || sellerOrder.id,
          parentOrderCode: sellerOrder.parent_order_code || null,
          orderSource: 'MARKETPLACE',
          memberId: sellerOrder.buyer_member_id || '',
          buyerName: sellerOrder.buyer_name || sellerOrder.buyer_email || 'Customer',
          buyerEmail: sellerOrder.buyer_email || '',
          buyerPhone: shipPhoneVal,
          shippingName: shipNameVal,
          shippingPhone: shipPhoneVal,
          shippingNote: shipNoteVal,
          carrier: sellerOrder.shipping_carrier || '',
          variantName: String(varMeta.variant_name || ''),
          productId: sellerOrder.product_id || '',
          productTitle: sellerOrder.product_name || '',
          productType: norm.orderType === 'PHYSICAL' ? 'physical' : 'digital',
          orderType: norm.orderType,
          quantity: 1,
          unitPrice: shipFeeNum > 0 ? Math.max(0, sellerGrossCore - shipFeeNum) : sellerGrossCore,
          subtotalAmount: Math.max(0, sellerGrossCore - shipFeeNum + shopDiscountNum),
          shippingFee: shipFeeNum,
          discountAmount: discountNum,
          amount: amountNum,
          totalAmount: amountNum,
          paymentMethod: specificMethod,
          paymentMethodGroup: methodGroup,
          paymentStatus: norm.paymentStatus,
          shippingStatus: norm.shippingStatus,
          shippingCarrier: sellerOrder.shipping_carrier || null,
          trackingCode: sellerOrder.tracking_code || null,
          shippingAddress: sellerOrder.shipping_address || '',
          pendingManualCode: norm.pendingManualDelivery,
          status: norm.status,
          rawStatus: norm.rawStatus,
          expiresAt: sellerOrder.expires_at || null,
          paidAt: norm.paymentStatus === 'PAID' ? sellerOrder.updated_at || sellerOrder.created_at : null,
          sepayTransactionId: sellerOrder.sepay_transaction_id || null,
          deliveredCodes: codeStrings.map((c, idx) => ({
            id: sellerOrder.code_id || `scd_${idx}`,
            codeContent: c,
            status: 'SOLD',
            soldAt: sellerOrder.updated_at || sellerOrder.created_at,
          })),
          deliveredCodeStrings: codeStrings,
          createdAt: sellerOrder.created_at,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Server error while fetching order details: ' + (err?.message || String(err)),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/admin/orders/:id
 * Clean up test orders per Rule 7 (Zero Test Artifacts on Production)
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    let targetId = String(params?.id || url.searchParams.get('id') || '').trim();
    if (!targetId) {
      const parts = url.pathname.split('/').filter(Boolean);
      const lastPart = parts[parts.length - 1];
      if (lastPart && lastPart !== 'orders') {
        targetId = lastPart;
      }
    }

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing order ID (:id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const isTestOrderTarget =
      /^(__TEST_VERIFY__|test_verify_)/i.test(targetId) || targetId.includes('__TEST_VERIFY__');
    if (!isTestOrderTarget) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'PRODUCTION_ORDER_DELETE_FORBIDDEN',
          error: 'Deleting real orders is forbidden; only test orders prefixed with __TEST_VERIFY__ / test_verify_ may be removed.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM orders WHERE id = ? OR order_code = ?').bind(targetId, targetId).run();
    await env.DB.prepare(
      `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at)
       VALUES (?, ?, ?, 'ADMIN_DELETE_TEST_ORDER', ?, '', ?, 'INFO', ?, ?)`
    )
      .bind(
        `sec_delord_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`,
        (auth as any).adminName || 'Admin',
        (auth as any).member?.email || '',
        targetId,
        request.headers.get('CF-Connecting-IP') || '',
        JSON.stringify({ targetId }),
        new Date().toISOString()
      )
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({ success: true, message: `Deleted order "${targetId}".` }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Server error while deleting order: ' + (err?.message || String(err)),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
