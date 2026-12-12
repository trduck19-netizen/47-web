import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { recordLedgerTransaction } from '../../../../services/marketplace_service';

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

    if (item.status === 'PAID') {
      return new Response(
        JSON.stringify({ success: false, error: 'Yêu cầu rút này đã được xác nhận chi trả trước đó.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (item.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Yêu cầu rút đã bị từ chối, không thể xác nhận chuyển khoản.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const note = String(body.note || body.review_note || 'Đã chuyển khoản thành công qua ngân hàng.').trim();

    const adminName = auth.adminName || 'Admin';
    const nowIso = new Date().toISOString();
    const amount = Number(item.amount_core) || 0;

    // Lưu ý về sổ cái (§8):
    // Khi người bán gửi yêu cầu rút, số tiền đã được trừ khỏi available_balance_core để tạm khóa.
    // Nay khi xác nhận chuyển khoản ngoài thành công:
    // 1. Cập nhật trạng thái withdrawal sang PAID
    // 2. Ghi 1 dòng WITHDRAW vào seller_ledger
    // 3. Cộng withdrawn_balance_core của gian hàng
    const ledgerId = `ledg_wdr_${withdrawalId}`;

    // Bảo vệ nguyên tử: chỉ xác nhận chi trả đúng 1 lần khi status còn trong ('PENDING', 'APPROVED')
    try {
      await env.DB.batch([
        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_withdrawals
              WHERE id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
            )
            AND EXISTS (SELECT 1 FROM sellers WHERE id = ?)
            AND NOT EXISTS (SELECT 1 FROM seller_ledger WHERE id = ?)
            THEN 1
            ELSE json('{"bad_withdraw_mark_paid_invariant')
          END
        `).bind(withdrawalId, item.seller_id, ledgerId),

        // 1. Cập nhật withdrawal sang PAID có rào trạng thái
        env.DB.prepare(`
          UPDATE seller_withdrawals
          SET status = 'PAID',
              reviewed_by = ?,
              review_note = ?,
              updated_at = ?
          WHERE id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
        `).bind(adminName, note, nowIso, withdrawalId),

        // 2. Cập nhật withdrawn_balance_core cho gian hàng bằng phép cộng SQL tương đối
        env.DB.prepare(`
          UPDATE sellers
          SET withdrawn_balance_core = COALESCE(withdrawn_balance_core, 0) + ?, updated_at = ?
          WHERE id = ?
        `).bind(amount, nowIso, item.seller_id),

        // 3. Ghi sổ cái WITHDRAW đọc số dư trực tiếp sau khi cập nhật sellers
        env.DB.prepare(`
          INSERT INTO seller_ledger (
            id, seller_id, order_id, type, amount_core,
            balance_held_after, balance_available_after, balance_withdrawn_after,
            actor, reason, created_at
          )
          SELECT ?, s.id, ?, 'WITHDRAW', ?,
                 COALESCE(s.pending_balance_core, 0),
                 COALESCE(s.available_balance_core, 0),
                 COALESCE(s.withdrawn_balance_core, 0),
                 ?, ?, ?
          FROM sellers s
          WHERE s.id = ?
        `).bind(
          ledgerId,
          withdrawalId,
          -amount,
          adminName,
          `Xác nhận chuyển khoản ngân hàng thành công: ${amount.toLocaleString('vi-VN')} Core đến ${item.bank_name} - ${item.bank_account} (${item.bank_account_name})`,
          nowIso,
          item.seller_id
        ),

        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (SELECT 1 FROM seller_withdrawals WHERE id = ? AND status = 'PAID')
              AND EXISTS (SELECT 1 FROM seller_ledger WHERE id = ?)
            THEN 1
            ELSE json('{"bad_withdraw_mark_paid_invariant')
          END
        `).bind(withdrawalId, ledgerId),
      ]);
    } catch (batchErr: any) {
      if (/malformed JSON/i.test(String(batchErr?.message || batchErr || ''))) {
        return new Response(
          JSON.stringify({ success: false, error: 'Yêu cầu rút tiền đã được xác nhận chi trả hoặc bị từ chối đồng thời trước đó.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    await logAdminAudit(env.DB, {
      actorName: adminName,
      action: 'ADMIN_MARK_PAID_WITHDRAWAL',
      targetId: withdrawalId,
      details: {
        seller_id: item.seller_id,
        amount_core: amount,
        bank_name: item.bank_name,
        bank_account: item.bank_account,
        note,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã xác nhận chuyển khoản ${amount.toLocaleString('vi-VN')} Core thành công. Sổ cái đã ghi nhận dòng WITHDRAW.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[markPaidWithdrawal error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
