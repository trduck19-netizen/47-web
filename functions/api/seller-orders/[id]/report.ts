import { verifyMemberAuth } from '../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../services/d1_service';
import { checkAndFreezeBatchIfHighErrorRate } from '../../../services/marketplace_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST: Buyer submits a one-tap faulty-code report for a purchased order (§6.3)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const orderId = params.id as string;
    const buyerId = auth.member.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const { reason, note } = body;

    // Standard reasons per spec: not_working or expired
    const validReason = reason === 'expired' ? 'expired' : 'not_working';

    // 1. Verify the order belongs to the current buyer
    const order = await env.DB
      .prepare(`
        SELECT so.*, sc.batch_id
        FROM seller_orders so
        LEFT JOIN seller_codes sc ON so.code_id = sc.id
        WHERE so.id = ? AND so.buyer_member_id = ?
        LIMIT 1
      `)
      .bind(orderId, buyerId)
      .first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error: 'Your order was not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (order.status === 'REPORTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'A faulty-code report has already been submitted for this order and is awaiting seller resolution.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (order.released_at || order.status === 'COMPLETED' || order.status === 'REFUNDED') {
      return new Response(
        JSON.stringify({ success: false, error: 'This order has already been settled or refunded and can no longer be reported automatically.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!['PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED'].includes(String(order.status || ''))) {
      return new Response(
        JSON.stringify({ success: false, error: `Cannot report an order currently in status ${order.status}.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();

    // 2. Atomically transition order and inventory code to REPORTED (preventing concurrent release)
    const batchUpdates: D1PreparedStatement[] = [
      env.DB.prepare(`
        SELECT CASE
          WHEN EXISTS (
            SELECT 1 FROM seller_orders
            WHERE id = ? AND buyer_member_id = ?
              AND status IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED')
              AND released_at IS NULL
          )
          THEN 1
          ELSE json('{"bad_invariant')
        END
      `).bind(order.id, buyerId),
      env.DB.prepare(`
        UPDATE seller_orders
        SET status = 'REPORTED',
            report_reason = ?,
            report_note = ?,
            reported_at = ?,
            updated_at = ?
        WHERE id = ?
          AND status IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED')
          AND released_at IS NULL
      `).bind(
        validReason,
        note?.trim() || null,
        nowIso,
        nowIso,
        order.id
      ),
    ];

    if (order.code_id) {
      batchUpdates.push(
        env.DB.prepare(`
          UPDATE seller_codes
          SET status = 'REPORTED', reported_at = ?, updated_at = ?
          WHERE id = ?
        `).bind(nowIso, nowIso, order.code_id)
      );
    }

    try {
      await env.DB.batch(batchUpdates);
    } catch (batchErr: any) {
      const msg = String(batchErr?.message || batchErr || '');
      if (/malformed JSON/i.test(msg)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'ORDER_STATE_CHANGED_CANNOT_REPORT',
            error: 'The order status just changed or has already been settled, so it cannot be reported.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    // 3. Automatically check the batch defect rate and freeze the batch if it exceeds 25% (§5.2)
    if (order.batch_id) {
      await checkAndFreezeBatchIfHighErrorRate(env.DB, order.batch_id);
    }

    // Ghi audit log
    await logAdminAudit(env.DB, {
      actorName: auth.member.username || auth.member.email,
      actorEmail: auth.member.email,
      action: 'SELLER_ORDER_REPORT_CODE',
      targetId: order.id,
      details: {
        reason: validReason,
        product_name: order.product_name,
        seller_id: order.seller_id,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Report submitted successfully! Your request has been sent to the seller for code replacement or refund.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
