import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { enforceUserApiPaymentGuard } from '../../../services/user_ai_api_service';
import { SellerGatewayConfigError } from '../../../services/seller_gateway_shared';
import {
  ensureSellerCryptoSchema,
  resolveCryptoExceptionTransaction,
} from '../../../services/seller_crypto_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/seller/crypto/transactions
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerCryptoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Store authentication required.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const viewGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'wallet_view',
      amountCore: 0,
      endpoint: '/api/seller/crypto/transactions',
    });
    if (!viewGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: viewGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: viewGuard.error,
        }),
        { status: viewGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const filter = (url.searchParams.get('filter') || 'all').toLowerCase();
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') || 50)));

    let whereExtra = '';
    if (filter === 'exceptions') {
      whereExtra =
        "AND status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED')";
    } else if (filter === 'success') {
      whereExtra = "AND status IN ('SUCCESS', 'RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')";
    }

    const [rowsRes, summaryRow] = await Promise.all([
      env.DB.prepare(`
        SELECT id, order_id, parent_order_id, shop_id, buyer_member_id,
               provider, amount_vnd, expected_usd_cents, paid_usd_cents,
               pay_currency, pay_amount_crypto, tx_hash, gateway_trans_id, gateway_fee_vnd,
               status, exception_code, seller_resolution_note, resolved_at, created_at
        FROM seller_crypto_transactions
        WHERE shop_id = ? ${whereExtra}
        ORDER BY created_at DESC
        LIMIT ?
      `)
        .bind(storeAuth.seller.id, limit)
        .all<any>(),
      env.DB.prepare(`
        SELECT
          COUNT(*) as total_count,
          SUM(CASE WHEN status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED') THEN 1 ELSE 0 END) as open_exceptions,
          SUM(CASE WHEN status IN ('SUCCESS', 'RESOLVED_DELIVERED') THEN amount_vnd ELSE 0 END) as total_volume_vnd,
          SUM(CASE WHEN status IN ('SUCCESS', 'RESOLVED_DELIVERED') THEN gateway_fee_vnd ELSE 0 END) as total_fee_vnd
        FROM seller_crypto_transactions
        WHERE shop_id = ?
      `)
        .bind(storeAuth.seller.id)
        .first<any>(),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        transactions: rowsRes?.results || [],
        summary: {
          total_count: Number(summaryRow?.total_count || 0),
          open_exceptions: Number(summaryRow?.open_exceptions || 0),
          total_volume_vnd: Number(summaryRow?.total_volume_vnd || 0),
          total_fee_vnd: Number(summaryRow?.total_fee_vnd || 0),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load store Crypto transactions.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/seller/crypto/transactions/:txId/resolve
 * action = 'DELIVER_ORDER' | 'MARK_REFUNDED'
 */
export const handleResolveSellerCryptoTx = async (
  context: { request: Request; env: Env },
  txId: string
): Promise<Response> => {
  const { request, env } = context;
  try {
    await ensureSellerCryptoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can resolve Crypto exceptions.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body.action || '').toUpperCase().trim();
    if (action !== 'DELIVER_ORDER' && action !== 'MARK_REFUNDED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid action (must be DELIVER_ORDER or MARK_REFUNDED).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const tx = await env.DB.prepare(
      'SELECT id, shop_id, status, amount_vnd FROM seller_crypto_transactions WHERE id = ? AND shop_id = ? LIMIT 1'
    )
      .bind(txId, storeAuth.seller.id)
      .first<{ id: string; shop_id: string; status: string; amount_vnd?: number }>();
    if (!tx) {
      return new Response(
        JSON.stringify({ success: false, error: 'No Crypto transaction found for your store.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const resolveGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'seller_withdraw',
      amountCore: Math.max(0, Math.round(Number(tx.amount_vnd || 0))),
      endpoint: '/api/seller/crypto/transactions/resolve',
    });
    if (!resolveGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: resolveGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: resolveGuard.error,
        }),
        { status: resolveGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    let committed = false;
    try {
      const res = await resolveCryptoExceptionTransaction({
        db: env.DB,
        env,
        sellerId: storeAuth.seller.id,
        txId,
        action,
        orderId: typeof body.order_id === 'string' ? body.order_id.trim() : undefined,
        manualCode: typeof body.manual_code === 'string' ? body.manual_code.trim() : undefined,
        note: typeof body.note === 'string' ? body.note.trim().slice(0, 300) : undefined,
      });
      committed = true;
      return new Response(
        JSON.stringify({
          success: true,
          status: res.status,
          order_id: res.orderId,
          message: res.message,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } finally {
      if (!committed) {
        await resolveGuard.releaseReservation().catch(() => {});
      }
    }
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 500, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to process Crypto exception.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
