import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';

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
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function normalizePlatformOrder(o: any) {
  let delCodes: string[] = [];
  try {
    delCodes =
      typeof o.delivered_codes === 'string'
        ? JSON.parse(o.delivered_codes)
        : Array.isArray(o.delivered_codes)
          ? o.delivered_codes
          : [];
  } catch {
    delCodes = o.delivered_codes ? [String(o.delivered_codes)] : [];
  }
  return {
    id: String(o.id),
    orderCode: String(o.order_code || o.id),
    orderSource: 'PLATFORM' as const,
    memberId: String(o.member_id || o.user_id || ''),
    buyerName: String(o.buyer_display_name || o.buyer_name || o.customer_name || o.buyer_email || o.customer_email || 'Khách hàng'),
    buyerEmail: String(o.buyer_email || o.customer_email || ''),
    buyerPhone: String(o.shipping_phone || o.customer_phone || ''),
    productId: String(o.product_id || ''),
    productTitle: String(o.product_title || ''),
    quantity: Number(o.quantity) || 1,
    unitPrice: Number(o.unit_price ?? 0) || 0,
    amount: Number(o.total_amount ?? o.amount ?? 0) || 0,
    paymentMethod: String(o.payment_method || 'WALLET').toUpperCase() === 'VIETQR' ? 'VIETQR' : 'WALLET',
    payment_method: String(o.payment_method || 'wallet').toLowerCase(),
    payment_status:
      o.payment_status ||
      (o.status === 'COMPLETED' ? 'PAID' : o.status === 'CANCELLED' ? 'EXPIRED' : 'PENDING_PAYMENT'),
    expires_at: o.expires_at || null,
    paid_at: o.paid_at || null,
    sepay_transaction_id: o.sepay_transaction_id || null,
    deliveredCodes: delCodes,
    status: String(o.status || 'COMPLETED').toUpperCase(),
    createdAt: o.created_at || new Date().toISOString(),
    orderType: String(o.order_type || (o.product_type === 'physical' ? 'PHYSICAL' : 'DIGITAL')).toUpperCase(),
    shippingName: String(o.shipping_name || o.customer_name || ''),
    shippingPhone: String(o.shipping_phone || o.customer_phone || ''),
    shippingAddress: String(o.shipping_address || ''),
    shippingNote: String(o.shipping_note || ''),
    carrier: String(o.carrier || o.shipping_carrier || ''),
    carrierName: String(o.carrier_name || o.carrier || o.shipping_carrier || ''),
    trackingCode: String(o.tracking_code || ''),
    shippingFee: Number(o.shipping_fee ?? 0) || 0,
    voucherCode: String(o.voucher_code || ''),
    voucherDiscount: Number(o.voucher_discount ?? o.discount_amount ?? 0) || 0,
    variantName: String(o.variant_name || ''),
  };
}

function normalizeSellerOrder(so: any) {
  const rawStatus = String(so.status || 'PENDING_PAYMENT').toUpperCase();
  const isPhys = String(so.product_type || '').toLowerCase() === 'physical';
  const isQrOrMomoChannel =
    so.payment_channel === 'DIRECT_SEPAY' ||
    so.payment_channel === 'DIRECT_MOMO' ||
    so.payment_method === 'QR_SEPAY' ||
    so.payment_method === 'MOMO_DIRECT' ||
    rawStatus === 'PENDING_PAYMENT';
  const mappedStatus =
    rawStatus === 'PENDING_PAYMENT'
      ? 'PENDING'
      : rawStatus === 'EXPIRED' || rawStatus === 'CANCELLED'
        ? 'CANCELLED'
        : rawStatus === 'REFUNDED'
          ? 'REFUNDED'
          : isPhys && rawStatus === 'PAID'
            ? so.tracking_code
              ? 'SHIPPING'
              : 'PROCESSING'
            : 'COMPLETED';
  const mappedPaymentStatus =
    rawStatus === 'PENDING_PAYMENT'
      ? 'PENDING_PAYMENT'
      : rawStatus === 'EXPIRED' || rawStatus === 'CANCELLED'
        ? 'EXPIRED'
        : rawStatus === 'REFUNDED'
          ? 'REFUNDED'
          : 'PAID';
  const codeArr = so.delivered_code ? [String(so.delivered_code)] : [];
  return {
    id: String(so.id),
    orderCode: String(so.order_code || so.parent_order_code || so.id),
    parentOrderCode: so.parent_order_code ? String(so.parent_order_code) : undefined,
    orderSource: 'MARKETPLACE' as const,
    memberId: String(so.buyer_member_id || ''),
    buyerName: String(so.resolved_buyer_name || so.buyer_name || so.buyer_email || 'Khách hàng'),
    buyerEmail: String(so.buyer_email || ''),
    buyerPhone: '',
    productId: String(so.product_id || ''),
    productTitle: String(so.product_name || ''),
    quantity: 1,
    unitPrice: Number(so.price_core) || 0,
    amount: Number(so.price_core) || 0,
    paymentMethod: isQrOrMomoChannel ? 'VIETQR' : 'WALLET',
    payment_method: String(so.payment_method || 'CORE').toLowerCase(),
    payment_status: mappedPaymentStatus,
    expires_at: so.expires_at || null,
    paid_at: rawStatus === 'PAID' || rawStatus === 'COMPLETED' ? so.updated_at || so.created_at : null,
    sepay_transaction_id: so.sepay_transaction_id || null,
    deliveredCodes: codeArr,
    status: mappedStatus,
    createdAt: so.created_at || new Date().toISOString(),
    orderType: isPhys ? 'PHYSICAL' : 'DIGITAL',
    shippingName: '',
    shippingPhone: '',
    shippingAddress: String(so.shipping_address || ''),
    shippingNote: String(so.fulfillment_note || ''),
    carrier: String(so.shipping_carrier || ''),
    carrierName: String(so.shipping_carrier || ''),
    trackingCode: String(so.tracking_code || ''),
    shippingFee: 0,
    voucherCode: [so.platform_voucher_code, so.voucher_code].filter(Boolean).join(', '),
    voucherDiscount: (Number(so.discount_core) || 0) + (Number(so.platform_discount_core) || 0),
    variantName: '',
  };
}

/**
 * GET /api/admin/orders (P1.3 Unified Paginated Admin Orders API)
 * Hợp nhất đầy đủ cả 2 nguồn `orders` (nền tảng) + `seller_orders` (gian hàng marketplace, excluding deleted_at).
 * Không bị giới hạn 500 dòng như `/api/sync`, không nuốt lỗi SQL thành mảng rỗng (trả HTTP 500 khi lỗi DB).
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized: Yêu cầu quyền ORDERS_FULL, STORE_FULL hoặc ADMIN_FULL.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '25', 10) || 25));
    const sourceFilter = (url.searchParams.get('source') || 'ALL').toUpperCase().trim();
    const statusFilter = (url.searchParams.get('status') || 'ALL').toUpperCase().trim();
    const methodFilter = (url.searchParams.get('paymentMethod') || url.searchParams.get('method') || 'ALL').toUpperCase().trim();
    const typeFilter = (url.searchParams.get('orderType') || url.searchParams.get('type') || 'ALL').toUpperCase().trim();
    const search = (url.searchParams.get('q') || url.searchParams.get('search') || '').trim().toLowerCase();

    const includePlatform = sourceFilter === 'ALL' || sourceFilter === 'PLATFORM';
    const includeSeller = sourceFilter === 'ALL' || sourceFilter === 'MARKETPLACE' || sourceFilter === 'SELLER';

    const [platformRes, sellerRes] = await Promise.all([
      includePlatform
        ? env.DB.prepare(`
            SELECT
              o.*,
              COALESCE(m.display_name, m.username, o.buyer_email) as buyer_display_name
            FROM orders o
            LEFT JOIN members m ON o.member_id = m.id
            ORDER BY o.created_at DESC
          `).all<any>()
        : Promise.resolve({ results: [] as any[] }),
      includeSeller
        ? env.DB.prepare(`
            SELECT
              so.*,
              spo.parent_order_code,
              COALESCE(m.display_name, m.username, so.buyer_name, so.buyer_email) as resolved_buyer_name
            FROM seller_orders so
            LEFT JOIN seller_parent_orders spo ON so.parent_order_id = spo.id
            LEFT JOIN members m ON so.buyer_member_id = m.id
            WHERE so.deleted_at IS NULL
            ORDER BY so.created_at DESC
          `)
            .all<any>()
            .catch(() =>
              env.DB.prepare(
                'SELECT * FROM seller_orders WHERE deleted_at IS NULL ORDER BY created_at DESC'
              ).all<any>()
            )
        : Promise.resolve({ results: [] as any[] }),
    ]);

    const platformOrders = (platformRes?.results || []).map(normalizePlatformOrder);
    const sellerOrders = (sellerRes?.results || []).map(normalizeSellerOrder);

    const dedup = new Map<string, any>();
    for (const o of platformOrders) dedup.set(o.id, o);
    for (const so of sellerOrders) {
      if (!dedup.has(so.id)) dedup.set(so.id, so);
    }

    let combined = Array.from(dedup.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );

    if (statusFilter !== 'ALL' && statusFilter !== '') {
      combined = combined.filter((o) => {
        if (statusFilter === 'PENDING') {
          return o.status === 'PENDING' || o.payment_status === 'PENDING_PAYMENT';
        }
        return o.status === statusFilter;
      });
    }

    if (methodFilter !== 'ALL' && methodFilter !== '') {
      combined = combined.filter((o) => {
        const isQr = o.paymentMethod === 'VIETQR' || o.payment_method === 'vietqr' || String(o.id).startsWith('ORD-QR');
        return methodFilter === 'VIETQR' ? isQr : !isQr;
      });
    }

    if (typeFilter !== 'ALL' && typeFilter !== '') {
      combined = combined.filter((o) => {
        const isPhys = o.orderType === 'PHYSICAL' || Boolean(o.shippingAddress);
        return typeFilter === 'PHYSICAL' ? isPhys : !isPhys;
      });
    }

    if (search) {
      combined = combined.filter((o) => {
        const haystack = [
          o.id,
          o.orderCode,
          o.parentOrderCode,
          o.buyerName,
          o.buyerEmail,
          o.buyerPhone,
          o.shippingName,
          o.shippingPhone,
          o.shippingAddress,
          o.productTitle,
          o.trackingCode,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(search);
      });
    }

    const total = combined.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;
    const pagedOrders = combined.slice(offset, offset + limit);

    return new Response(
      JSON.stringify({
        success: true,
        timestamp: new Date().toISOString(),
        page: safePage,
        limit,
        total,
        totalPages,
        sources: {
          platformTotal: platformOrders.length,
          sellerTotal: sellerOrders.length,
        },
        orders: pagedOrders,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[GET /api/admin/orders Error]', err);
    return new Response(
      JSON.stringify({
        success: false,
        code: 'ORDERS_QUERY_FAILED',
        error: 'Lỗi máy chủ khi lấy danh sách đơn hàng: ' + (err?.message || String(err)),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
