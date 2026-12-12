import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const withdrawalId = String(params.id || '').trim();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database chưa sẵn sàng.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_FINANCE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (MARKETPLACE_MANAGE).' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (!withdrawalId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã yêu cầu rút tiền.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const item = await env.DB.prepare(`
      SELECT * FROM seller_withdrawals WHERE id = ? AND deleted_at IS NULL LIMIT 1
    `).bind(withdrawalId).first<any>();

    if (!item) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy yêu cầu rút tiền.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (item.status === 'PAID' || item.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: `Yêu cầu rút đang ở trạng thái ${item.status}, không thể từ chối.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const rejectReason = String(body.reason || body.reject_reason || body.note || '').trim();

    if (!rejectReason) {
      return new Response(
        JSON.stringify({ success: false, error: 'Lý do từ chối là bắt buộc để thông báo cho người bán.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const adminName = auth.adminName || 'Admin';
    const nowIso = new Date().toISOString();
    const amountToRefund = Number(item.amount_core) || 0;

    // Hoàn trả nguyên tử số tiền tạm khóa về lại available_balance_core của gian hàng (§8)
    try {
      await env.DB.batch([
        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_withdrawals
              WHERE id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
            )
            THEN 1
            ELSE json('{"bad_withdraw_reject_invariant')
          END
        `).bind(withdrawalId),

        env.DB.prepare(`
          UPDATE seller_withdrawals
          SET status = 'REJECTED',
              reviewed_by = ?,
              review_note = ?,
              updated_at = ?
          WHERE id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
        `).bind(adminName, rejectReason, nowIso, withdrawalId),

        env.DB.prepare(`
          UPDATE sellers
          SET available_balance_core = COALESCE(available_balance_core, 0) + ?, updated_at = ?
          WHERE id = ?
        `).bind(amountToRefund, nowIso, item.seller_id),

        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_withdrawals
              WHERE id = ? AND status = 'REJECTED'
            )
            THEN 1
            ELSE json('{"bad_withdraw_reject_invariant')
          END
        `).bind(withdrawalId),
      ]);
    } catch (batchErr: any) {
      if (/malformed JSON/i.test(String(batchErr?.message || batchErr || ''))) {
        return new Response(
          JSON.stringify({ success: false, error: 'Yêu cầu rút tiền này đã được xử lý hoặc từ chối đồng thời trước đó.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    await logAdminAudit(env.DB, {
      actorName: adminName,
      action: 'ADMIN_REJECT_WITHDRAWAL',
      targetId: withdrawalId,
      details: {
        seller_id: item.seller_id,
        amount_core: amountToRefund,
        reason: rejectReason,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã từ chối yêu cầu rút tiền và hoàn lại ${amountToRefund.toLocaleString('vi-VN')} Core về số dư khả dụng của gian hàng.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[rejectWithdrawal error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
