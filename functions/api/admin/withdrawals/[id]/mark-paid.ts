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

    if (item.status === 'PAID') {
      return new Response(
        JSON.stringify({ success: false, error: 'This withdrawal request was already marked as paid.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (item.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Withdrawal request was rejected and cannot be marked as paid.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const note = String(body.note || body.review_note || 'Bank transfer completed successfully.').trim();

    const adminName = auth.adminName || 'Admin';
    const nowIso = new Date().toISOString();
    const amount = Number(item.amount_core) || 0;

    // Ledger accounting note (§8):
    // When the seller submitted the withdrawal request, the amount was already deducted from available_balance_core and held.
    // Now, upon confirming the external bank payout:
    // 1. Update withdrawal status to PAID
    // 2. Insert a WITHDRAW entry into seller_ledger
    // 3. Increment store withdrawn_balance_core
    const ledgerId = `ledg_wdr_${withdrawalId}`;

    // Atomic guard: mark paid exactly once only while status is in ('PENDING', 'APPROVED')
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

        // 1. Update withdrawal to PAID with status precondition
        env.DB.prepare(`
          UPDATE seller_withdrawals
          SET status = 'PAID',
              reviewed_by = ?,
              review_note = ?,
              updated_at = ?
          WHERE id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
        `).bind(adminName, note, nowIso, withdrawalId),

        // 2. Update store withdrawn_balance_core via relative SQL addition
        env.DB.prepare(`
          UPDATE sellers
          SET withdrawn_balance_core = COALESCE(withdrawn_balance_core, 0) + ?, updated_at = ?
          WHERE id = ?
        `).bind(amount, nowIso, item.seller_id),

        // 3. Insert WITHDRAW ledger entry reading balance directly after sellers update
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
          `Confirmed bank payout: ${amount.toLocaleString('vi-VN')} Core to ${item.bank_name} - ${item.bank_account} (${item.bank_account_name})`,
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
          JSON.stringify({ success: false, error: 'Withdrawal request was already marked paid or rejected concurrently.' }),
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
        message: `Confirmed payout of ${amount.toLocaleString('vi-VN')} Core successfully. Ledger WITHDRAW entry recorded.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[markPaidWithdrawal error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
