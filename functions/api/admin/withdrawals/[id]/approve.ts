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

    if (item.status !== 'PENDING') {
      return new Response(
        JSON.stringify({ success: false, error: `Withdrawal request is in ${item.status} status; only PENDING requests can be approved.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const adminName = auth.adminName || 'Admin';
    const nowIso = new Date().toISOString();

    const updRes: any = await env.DB.prepare(`
      UPDATE seller_withdrawals
      SET status = 'APPROVED',
          reviewed_by = ?,
          review_note = 'Administrator approved withdrawal request. Awaiting bank transfer.',
          updated_at = ?
      WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
    `).bind(adminName, nowIso, withdrawalId).run();

    if (Number(updRes?.meta?.changes ?? 0) !== 1) {
      return new Response(
        JSON.stringify({ success: false, error: 'Withdrawal request was already processed concurrently.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    await logAdminAudit(env.DB, {
      actorName: adminName,
      action: 'ADMIN_APPROVE_WITHDRAWAL',
      targetId: withdrawalId,
      details: {
        seller_id: item.seller_id,
        amount_core: item.amount_core,
        bank_name: item.bank_name,
        bank_account: item.bank_account,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Approved withdrawal request for ${item.amount_core.toLocaleString('vi-VN')} Core. Please complete the transfer and click Mark Paid.`,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[approveWithdrawal error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
