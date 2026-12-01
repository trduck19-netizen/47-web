import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { ensureSellerMomoSchema } from '../../../services/seller_momo_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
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
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chưa xác thực gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const filter = (url.searchParams.get('filter') || 'all').toLowerCase();
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') || 50)));

    let whereExtra = '';
    if (filter === 'exceptions') {
      whereExtra = "AND status IN ('UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED')";
    } else if (filter === 'success') {
      whereExtra = "AND status IN ('SUCCESS', 'RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')";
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

    const tx = await env.DB.prepare('SELECT id, shop_id, status FROM seller_momo_transactions WHERE id = ? AND shop_id = ? LIMIT 1')
      .bind(txId, storeAuth.seller.id)
      .first<{ id: string; shop_id: string; status: string }>();
    if (!tx) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy giao dịch MoMo thuộc gian hàng của bạn.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const note = String(body.note || '').trim().slice(0, 300) || 'Chủ shop đã đối soát và xử lý thủ công qua MoMo Business.';

    await env.DB.prepare('UPDATE seller_momo_transactions SET status = ?, seller_resolution_note = ? WHERE id = ?')
      .bind('RESOLVED_REFUNDED_BANK', note, txId)
      .run();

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
