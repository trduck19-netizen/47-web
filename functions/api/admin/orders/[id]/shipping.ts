import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import {
  getOrderShipmentStateAuthoritative,
  updateAdminOrderShippingAuthoritative,
} from '../../../../services/order_shipping_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PATCH, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With, Idempotency-Key, X-Idempotency-Key',
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
};

function resolveTargetOrderId(request: Request, params: any): string {
  const fromParam = String(params?.id || '').trim();
  if (fromParam) return decodeURIComponent(fromParam);
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const shipIdx = parts.lastIndexOf('shipping');
  if (shipIdx > 0) {
    return decodeURIComponent(parts[shipIdx - 1]);
  }
  return '';
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/orders/:id/shipping
 * Read-only reconciliation of order shipping & tracking state by real order ID.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'DB_UNAVAILABLE',
          rollback_confirmed: true,
          error: 'Database not available',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    let auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    if (!auth.authorized) {
      auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    }
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'ADMIN_UNAUTHORIZED',
          rollback_confirmed: true,
          error: auth.error || 'Unauthorized',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const targetId = resolveTargetOrderId(request, params);
    const url = new URL(request.url);
    const checkShippingOpId = String(url.searchParams.get('check_shipping_op_id') || '').trim();
    const result = await getOrderShipmentStateAuthoritative(
      env.DB,
      targetId,
      {
        isAdmin: true,
        adminName: (auth as any).adminName || 'Admin',
      },
      { checkShippingOpId }
    );

    return new Response(JSON.stringify(result.body), {
      status: result.httpStatus,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error_code: 'SHIPPING_READ_ERROR',
        error: 'Failed to read shipment status: ' + String(err?.message || err),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PATCH /api/admin/orders/:id/shipping
 * Authoritative Admin shipping & tracking update across `orders` and `seller_orders`.
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'DB_UNAVAILABLE',
          rollback_confirmed: true,
          error: 'Database not available',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    let auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    if (!auth.authorized) {
      auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    }
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'ADMIN_UNAUTHORIZED',
          rollback_confirmed: true,
          error: auth.error || 'Unauthorized',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    const targetId = resolveTargetOrderId(request, params);
    let body: any = {};
    try {
      body = await request.json();
    } catch {}

    const shippingOpId = String(
      body?.shipping_op_id ||
        body?.shippingOpId ||
        request.headers.get('X-Idempotency-Key') ||
        request.headers.get('Idempotency-Key') ||
        ''
    ).trim();

    const ipAddress =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For') ||
      '';

    const result = await updateAdminOrderShippingAuthoritative(env.DB, {
      targetId,
      shippingOpId,
      carrier: String(body?.carrier || body?.shipping_carrier || 'GHTK'),
      trackingCode: String(body?.tracking_code ?? body?.trackingCode ?? ''),
      status: String(body?.status || 'SHIPPING'),
      shippingNote: typeof body?.shipping_note === 'string' ? body.shipping_note : body?.shippingNote,
      expectedStatus: typeof body?.expected_status === 'string' ? body.expected_status : body?.expectedStatus,
      actorName: (auth as any).adminName || (auth as any).member?.username || 'Admin',
      actorEmail: (auth as any).member?.email || '',
      ipAddress,
    });

    return new Response(JSON.stringify(result.body), {
      status: result.httpStatus,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error_code: 'SHIPPING_SERVER_ERROR',
        error: 'Server error while saving shipment details: ' + String(err?.message || err),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost = onRequestPatch;
