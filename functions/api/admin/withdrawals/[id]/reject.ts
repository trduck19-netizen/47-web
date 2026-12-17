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
        JSON.stringify({ success: false, error: 'D1 Database is not ready.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_FINANCE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (!withdrawalId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing withdrawal request ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const item = await env.DB.prepare(`
      SELECT * FROM seller_withdrawals WHERE id = ? AND deleted_at IS NULL LIMIT 1
    `).bind(withdrawalId).first<any>();

    if (!item) {
      return new Response(
        JSON.stringify({ success: false, error: 'Withdrawal request not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (item.status === 'PAID' || item.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: `Withdrawal request is in ${item.status} status and cannot be rejected.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const rejectReason = String(body.reason || body.reject_reason || body.note || '').trim();

    if (!rejectReason) {
      return new Response(
        JSON.stringify({ success: false, error: 'A rejection reason is required to notify the seller.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const adminName = auth.adminName || 'Admin';
    const nowIso = new Date().toISOString();
    const amountToRefund = Number(item.amount_core) || 0;

    // Atomically refund held withdrawal amount back to store available_balance_core (§8)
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
          JSON.stringify({ success: false, error: 'This withdrawal request was already processed or rejected concurrently.' }),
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
        message: `Rejected withdrawal request and refunded ${amountToRefund.toLocaleString('vi-VN')} Core back to store available balance.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[rejectWithdrawal error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
