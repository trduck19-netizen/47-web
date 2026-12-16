import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { enforceUserApiPaymentGuard } from '../../../services/user_ai_api_service';
import { SellerGatewayConfigError } from '../../../services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  ensureSellerMomoSchema,
  refundMomoTransaction,
} from '../../../services/seller_momo_service';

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
 * GET /api/seller/momo/transactions
 * Nhật ký giao dịch & ngoại lệ MoMo Direct riêng của Gian Hàng.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chưa xác thực gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const viewGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'wallet_view',
      amountCore: 0,
      endpoint: '/api/seller/momo/transactions',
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
      whereExtra = "AND status IN ('UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED')";
    } else if (filter === 'success') {
      whereExtra = "AND status IN ('SUCCESS', 'RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK', 'REFUNDED')";
    }

    const [rowsRes, summaryRow] = await Promise.all([
      env.DB.prepare(`
        SELECT id, order_id, parent_order_id, shop_id, buyer_member_id,
               amount_vnd, gateway_trans_id, request_id, pay_type, gateway_fee_vnd,
               status, exception_code, seller_resolution_note, created_at
        FROM seller_momo_transactions
        WHERE shop_id = ? ${whereExtra}
        ORDER BY created_at DESC
        LIMIT ?
      `)
        .bind(storeAuth.seller.id, limit)
        .all<any>(),
      env.DB.prepare(`
        SELECT
          COUNT(*) as total_count,
          SUM(CASE WHEN status IN ('UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED') THEN 1 ELSE 0 END) as open_exceptions,
          SUM(CASE WHEN status IN ('SUCCESS', 'RESOLVED_DELIVERED') THEN amount_vnd ELSE 0 END) as total_volume_vnd,
          SUM(CASE WHEN status IN ('SUCCESS', 'RESOLVED_DELIVERED') THEN gateway_fee_vnd ELSE 0 END) as total_fee_vnd
        FROM seller_momo_transactions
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải giao dịch MoMo gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/seller/momo/transactions/:txId/resolve
 * Chủ gian hàng đánh dấu đã hoàn tiền MoMo thủ công cho giao dịch ngoại lệ.
 */
export const handleResolveSellerMomoTx = async (
  context: { request: Request; env: Env },
  txId: string
): Promise<Response> => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ chủ gian hàng mới được xử lý ngoại lệ MoMo.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const tx = await env.DB.prepare('SELECT id, shop_id, status, amount_vnd FROM seller_momo_transactions WHERE id = ? AND shop_id = ? LIMIT 1')
      .bind(txId, storeAuth.seller.id)
      .first<{ id: string; shop_id: string; status: string; amount_vnd?: number }>();
    if (!tx) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy giao dịch MoMo thuộc gian hàng của bạn.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const resolveGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'seller_withdraw',
      amountCore: Math.max(0, Math.round(Number(tx.amount_vnd || 0))),
      endpoint: '/api/seller/momo/transactions/resolve',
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

    const body = (await request.json().catch(() => ({}))) as any;
    const note = String(body.note || '').trim().slice(0, 300) || 'Chủ shop đã đối soát và xử lý thủ công qua MoMo Business.';

    try {
      await env.DB.prepare('UPDATE seller_momo_transactions SET status = ?, seller_resolution_note = ? WHERE id = ?')
        .bind('RESOLVED_REFUNDED_BANK', note, txId)
        .run();
    } catch (dbErr) {
      await resolveGuard.releaseReservation();
      throw dbErr;
    }

    return new Response(
      JSON.stringify({ success: true, message: 'Đã cập nhật trạng thái xử lý giao dịch MoMo.' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi xử lý ngoại lệ MoMo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/seller/momo/transactions/:txId/refund
 * Chủ gian hàng hoàn tiền MoMo 1-Click qua API v2 (/v2/gateway/api/refund) cho giao dịch trùng / ngoại lệ thuộc shop của mình.
 */
export const handleRefundSellerMomoTx = async (
  context: { request: Request; env: Env },
  txId: string
): Promise<Response> => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ chủ gian hàng mới được hoàn tiền MoMo trực tiếp.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const txRow = await env.DB.prepare(
      'SELECT * FROM seller_momo_transactions WHERE id = ? AND shop_id = ? LIMIT 1'
    )
      .bind(txId, storeAuth.seller.id)
      .first<any>();
    if (!txRow) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy giao dịch MoMo thuộc gian hàng của bạn.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }
    if (txRow.status === 'REFUNDED' || txRow.status === 'REFUNDING') {
      return new Response(
        JSON.stringify({
          success: false,
          error: txRow.status === 'REFUNDING'
            ? 'Giao dịch này đang được hoàn tiền ở một yêu cầu khác.'
            : 'Giao dịch này đã được hoàn tiền trước đó.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    const originalStatus = String(txRow.status || '');
    if (!['DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED'].includes(originalStatus)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Chỉ hỗ trợ hoàn tiền MoMo cho giao dịch ngoại lệ / thanh toán trùng.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cfg = await env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
      .bind(storeAuth.seller.id)
      .first<SellerMomoConfigRow>();
    if (!cfg) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy cấu hình MoMo của gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const note = String(body.note || '').trim().slice(0, 300) || 'Chủ shop hoàn tiền giao dịch MoMo trùng lặp / ngoại lệ';
    const refundRandBytes = new Uint8Array(3);
    crypto.getRandomValues(refundRandBytes);
    const refundRandHex = Array.from(refundRandBytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const refundOrderId = `MMRF-${Date.now()}-${refundRandHex}`;

    const refundGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'seller_withdraw',
      amountCore: Math.max(0, Math.round(Number(txRow.amount_vnd || 0))),
      endpoint: '/api/seller/momo/transactions/refund',
    });
    if (!refundGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: refundGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: refundGuard.error,
        }),
        { status: refundGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const stableRefundReqId =
      String(txRow.refund_request_id || '').trim() ||
      `MMRF-${String(txRow.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28)}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const casLock: any = await env.DB.prepare(`
      UPDATE seller_momo_transactions
      SET status = 'REFUNDING',
          refund_request_id = COALESCE(NULLIF(refund_request_id, ''), ?)
      WHERE id = ? AND shop_id = ?
        AND status IN ('DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED')
    `)
      .bind(stableRefundReqId, txRow.id, storeAuth.seller.id)
      .run();

    if (Number(casLock?.meta?.changes ?? casLock?.changes ?? 0) !== 1) {
      await refundGuard.releaseReservation();
      return new Response(
        JSON.stringify({ success: false, error: 'Giao dịch đang được hoàn hoặc đã hoàn bởi thao tác khác.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const lockedSellerId = storeAuth.seller.id;
    const revertedOnFail = async () => {
      await env.DB.prepare(`
        UPDATE seller_momo_transactions
        SET status = ?
        WHERE id = ? AND shop_id = ? AND status = 'REFUNDING'
      `)
        .bind(originalStatus, txRow.id, lockedSellerId)
        .run()
        .catch(() => {});
    };

    let refundRes: Awaited<ReturnType<typeof refundMomoTransaction>>;
    try {
      refundRes = await refundMomoTransaction({
        cfg,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        orderId: refundOrderId,
        transId: txRow.gateway_trans_id,
        amountVnd: Number(txRow.amount_vnd || 0),
        description: note,
        requestId: stableRefundReqId,
      });
    } catch (refundErr) {
      await revertedOnFail();
      await refundGuard.releaseReservation();
      throw refundErr;
    }

    if (!refundRes.success) {
      await revertedOnFail();
      await refundGuard.releaseReservation();
      return new Response(
        JSON.stringify({
          success: false,
          error: refundRes.message,
          result_code: refundRes.resultCode,
          request_id: refundRes.requestId,
        }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    const resolvedNote = `${note} (MoMo Refund req=${refundRes.requestId}${refundRes.refundTransId ? `, refundTransId=${refundRes.refundTransId}` : ''})`;
    await env.DB.prepare(`
      UPDATE seller_momo_transactions
      SET status = 'REFUNDED',
          exception_code = 'REFUNDED_BY_SELLER',
          refund_request_id = ?,
          seller_resolution_note = ?
      WHERE id = ? AND shop_id = ? AND status = 'REFUNDING'
    `)
      .bind(refundRes.requestId, resolvedNote, txRow.id, storeAuth.seller.id)
      .run();

    const logId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await env.DB.prepare(`
      INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
      VALUES (?, ?, 'system@pine-mall.internal', 'SELLER_MOMO_TRANSACTION_REFUNDED', ?, ?, 'INFO', ?, datetime('now'))
    `)
      .bind(
        logId,
        storeAuth.seller.name || storeAuth.seller.id,
        txRow.id,
        request.headers.get('cf-connecting-ip') || '127.0.0.1',
        JSON.stringify({
          shop_id: storeAuth.seller.id,
          gateway_trans_id: txRow.gateway_trans_id,
          amount_vnd: txRow.amount_vnd,
          refund_request_id: refundRes.requestId,
          refund_trans_id: refundRes.refundTransId || null,
        })
      )
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã hoàn tiền MoMo ${Number(txRow.amount_vnd || 0).toLocaleString('vi-VN')}đ cho giao dịch ${txRow.gateway_trans_id}.`,
        refund_request_id: refundRes.requestId,
        refund_trans_id: refundRes.refundTransId || null,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 500, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hoàn tiền MoMo gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
