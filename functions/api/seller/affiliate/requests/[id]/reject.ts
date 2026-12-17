import { verifyStoreApiAccess } from '../../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../../services/d1_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/seller/affiliate/requests/:id/reject
 * Supplier rejects a resale partnership request (Group 1)
 */
export async function onRequestPost(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Sign-in required or invalid store permissions.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const supplier = auth.seller;

    const requestId = params.id;
    const reqRecord = await env.DB
      .prepare('SELECT id, supplier_seller_id, status FROM seller_affiliate_partnerships WHERE id = ? LIMIT 1')
      .bind(requestId)
      .first<any>();

    if (!reqRecord) {
      return new Response(JSON.stringify({ success: false, error: 'Partnership request not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (reqRecord.supplier_seller_id !== supplier.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to reject another store request.' }), { status: 403, headers: CORS_HEADERS });
    }

    if (reqRecord.status !== 'PENDING') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_PARTNERSHIP_STATE',
          error: `Only pending requests can be rejected (current status: ${reqRecord.status}).`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const rejRes: any = await env.DB
      .prepare("UPDATE seller_affiliate_partnerships SET status = 'REJECTED', updated_at = datetime('now') WHERE id = ? AND status = 'PENDING'")
      .bind(requestId)
      .run();
    const rejChanges = Number(rejRes?.meta?.changes ?? rejRes?.changes ?? 0);
    if (rejChanges !== 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_PARTNERSHIP_STATE', error: 'Partnership request status just changed.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    return new Response(JSON.stringify({
      success: true,
      message: 'Resale partnership request rejected.'
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to reject partnership request.' }), { status: 500, headers: CORS_HEADERS });
  }
}
