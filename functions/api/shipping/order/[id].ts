import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth, verifyMemberAuth } from '../../../services/mission_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import {
  createOrderCarrierShipmentAuthoritative,
  getOrderShipmentStateAuthoritative,
  ShipmentCallerIdentity,
} from '../../../services/order_shipping_service';
import { ShippingCarrierEnv } from '../../../services/shipping_carrier_service';

interface Env extends ShippingCarrierEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Store-Key, X-Admin-Key, X-Sync-Key, Idempotency-Key, X-Idempotency-Key',
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
};

function resolveOrderTargetId(request: Request, params: any): string {
  const fromParam = String(params?.id || '').trim();
  if (fromParam) return decodeURIComponent(fromParam);
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const orderIdx = parts.indexOf('order');
  if (orderIdx >= 0 && parts[orderIdx + 1]) {
    return decodeURIComponent(parts[orderIdx + 1]);
  }
  return '';
}

async function resolveShipmentCaller(request: Request, env: Env): Promise<ShipmentCallerIdentity> {
  const ipAddress = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '';

  const adminCheck = await verifyAdminAuth(request, env as any, 'ORDERS_FULL').catch(() => ({ authorized: false } as any));
  if (adminCheck?.authorized) {
    return {
      isAdmin: true,
      adminName: adminCheck.adminName || 'Admin',
      adminEmail: adminCheck.member?.email || '',
      memberId: adminCheck.member?.id,
      ipAddress,
    };
  }
  const shipAdminCheck = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL').catch(() => ({ authorized: false } as any));
  if (shipAdminCheck?.authorized) {
    return {
      isAdmin: true,
      adminName: shipAdminCheck.adminName || 'Admin',
      adminEmail: shipAdminCheck.member?.email || '',
      memberId: shipAdminCheck.member?.id,
      ipAddress,
    };
  }

  const memberCheck = await verifyMemberAuth(request, env as any).catch(() => ({ authorized: false } as any));
  let sellerId: string | undefined;
  if (request.headers.get('X-Store-Key') || memberCheck?.authorized) {
    const requiredRole = request.method.toUpperCase() === 'POST' ? 'MANAGE_STOCK' : 'ANY';
    const storeCheck = await verifyStoreApiAccess(request, env as any, { requiredRole }).catch(() => ({ authorized: false } as any));
    if (storeCheck?.authorized && storeCheck?.seller?.id) {
      sellerId = String(storeCheck.seller.id);
    }
  }

  return {
    isAdmin: false,
    memberId: memberCheck?.authorized && memberCheck?.member?.id ? String(memberCheck.member.id) : undefined,
    sellerId,
    ipAddress,
  };
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/shipping/order/:id
 * Authoritative shipment status & timeline by order ID for Buyer, Seller, or Admin.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error_code: 'DB_UNAVAILABLE', error: 'Database unavailable' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const targetId = resolveOrderTargetId(request, params);
    const caller = await resolveShipmentCaller(request, env);
    if (!caller.isAdmin && !caller.memberId && !caller.sellerId) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPMENT_UNAUTHORIZED',
          error: 'Vui lòng đăng nhập để tra cứu vận đơn của đơn hàng này.',
          error_en: 'Please sign in to inspect shipment details for this order.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    const result = await getOrderShipmentStateAuthoritative(env.DB, targetId, caller);

    return new Response(JSON.stringify(result.body), {
      status: result.httpStatus,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error_code: 'SHIPMENT_LOOKUP_ERROR',
        error: err?.message || 'Lỗi tra cứu vận đơn theo mã đơn hàng.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/shipping/order/:id
 * Triggers server-side carrier shipment creation bound to `shipment_op_id` (0 fake client tracking codes, 0 duplicate parcels).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error_code: 'DB_UNAVAILABLE', error: 'Database unavailable' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const targetId = resolveOrderTargetId(request, params);
    const caller = await resolveShipmentCaller(request, env);
    if (!caller.isAdmin && !caller.memberId && !caller.sellerId) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPMENT_UNAUTHORIZED',
          error: 'Vui lòng đăng nhập để khởi tạo vận đơn cho đơn hàng này.',
          error_en: 'Please sign in to create a shipment for this order.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    await ensureSchemaUpgrades(env.DB);
    const body: any = await request.json().catch(() => ({}));
    const shipmentOpId = String(
      body?.shipment_op_id ||
        body?.shipmentOpId ||
        request.headers.get('X-Idempotency-Key') ||
        request.headers.get('Idempotency-Key') ||
        ''
    ).trim();

    const result = await createOrderCarrierShipmentAuthoritative(env, {
      targetId,
      shipmentOpId,
      carrierOverride: typeof body?.carrier === 'string' ? body.carrier : undefined,
      allowRetryAfterRecheck: Boolean(body?.allow_retry_after_recheck),
      caller,
    });

    return new Response(JSON.stringify(result.body), {
      status: result.httpStatus,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error_code: 'SHIPMENT_CREATE_ERROR',
        error: err?.message || 'Lỗi khởi tạo vận đơn trên máy chủ.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
