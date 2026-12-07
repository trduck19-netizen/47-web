import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import {
  executeAdminOrderRefundAuthoritative,
  reconcileAdminOrderRefund,
} from '../../../../services/order_refund_service';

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
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With, Idempotency-Key, X-Idempotency-Key',
  'Cache-Control': 'private, no-store, no-cache, must-revalidate',
};

function resolveTargetOrderId(request: Request, params: any): string {
  const fromParam = String(params?.id || '').trim();
  if (fromParam) return decodeURIComponent(fromParam);
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const refundIdx = parts.lastIndexOf('refund');
  if (refundIdx > 0) {
    return decodeURIComponent(parts[refundIdx - 1]);
  }
  return '';
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/orders/:id/refund?check_refund_op_id=...
 * Read-only reconciliation of a refund operation when a previous POST lost its HTTP response.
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

    const auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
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
    const url = new URL(request.url);
    const checkRefundOpId =
      url.searchParams.get('check_refund_op_id') ||
      request.headers.get('X-Idempotency-Key') ||
      request.headers.get('Idempotency-Key') ||
      undefined;

    const result = await reconcileAdminOrderRefund(env.DB, targetId, checkRefundOpId);
    return new Response(JSON.stringify(result.body), {
      status: result.httpStatus,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error_code: 'REFUND_RECONCILE_ERROR',
        error: 'Lỗi đối soát trạng thái hoàn tiền: ' + String(err?.message || err),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/admin/orders/:id/refund
 * Atomic, receipt-guarded Admin refund across both `orders` (PLATFORM) and `seller_orders` (MARKETPLACE).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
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

    const auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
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

    const refundOpId = String(
      body?.refund_op_id ||
        body?.refundOpId ||
        request.headers.get('X-Idempotency-Key') ||
        request.headers.get('Idempotency-Key') ||
        ''
    ).trim();
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const ipAddress =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For') ||
      '';

    const result = await executeAdminOrderRefundAuthoritative(env.DB, {
      targetId,
      refundOpId,
      reason,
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
        error_code: 'REFUND_SERVER_ERROR',
        error: 'Lỗi máy chủ khi hoàn tiền đơn hàng: ' + String(err?.message || err),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
