import { ensureOrdersSchema, ensureSchemaUpgrades, logAdminAudit } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/admin/orders/:id/refund
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request, params } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'STORE_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureOrdersSchema(env.DB);
    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    let targetId = String(params?.id || '').trim();
    if (!targetId) {
      const parts = url.pathname.split('/').filter(Boolean);
      const refundIdx = parts.lastIndexOf('refund');
      if (refundIdx > 0) {
        targetId = parts[refundIdx - 1];
      }
    }

    if (!targetId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã đơn hàng (:id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let reason = 'Quản trị viên hoàn tiền đơn hàng';
    try {
      const body: any = await request.json();
      if (body?.reason) reason = String(body.reason).trim();
    } catch {}

    const order = await env.DB.prepare(`
      SELECT *
      FROM orders
      WHERE id = ?
      LIMIT 1
    `).bind(targetId).first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error: `Không tìm thấy đơn hàng "${targetId}".` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (order.status === 'REFUNDED') return Response.json({ success: true, status: 'REFUNDED', orderId: order.id });
    const conflict = () => Response.json({ success: false, code: 'REFUND_RECONCILIATION_REQUIRED' }, { status: 409 });
    if (order.payment_status === 'REFUND_PENDING') return Response.json({ success: true, status: 'REFUND_PENDING' }, { status: 202 });
    if (order.payment_status !== 'PAID') return conflict();
    if (!['WALLET', 'CORE'].includes(String(order.payment_method).toUpperCase())) {
      const queued = await env.DB.prepare(`UPDATE orders SET payment_status = 'REFUND_PENDING', escrow_status = 'DISPUTED'
        WHERE id = ? AND payment_status = 'PAID' AND status <> 'REFUNDED' AND released_at IS NULL`).bind(order.id).run();
      if (!queued.meta.changes) return conflict();
      await logAdminAudit(env.DB, { actorName: auth.adminName, action: 'REQUEST_PROVIDER_REFUND',
        targetId: order.id, details: { reason, method: order.payment_method } });
      return Response.json({ success: true, status: 'REFUND_PENDING', orderId: order.id }, { status: 202 });
    }

    const payment = await env.DB.prepare(`SELECT -amount AS paid FROM wallet_transactions
      WHERE order_id = ? AND member_id = ? AND type = 'ORDER_PAYMENT' AND status = 'COMPLETED' AND amount < 0`)
      .bind(order.id, order.member_id).all<{ paid: number }>();
    const refundAmount = Number(payment.results?.[0]?.paid);
    if (payment.results?.length !== 1 || !Number.isSafeInteger(refundAmount) || !(refundAmount > 0)) return conflict();
    const txId = 'order_refund_' + order.id;
    const writes = [
      env.DB.prepare(`INSERT INTO wallet_transactions
        (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id)
        SELECT ?1, m.id, COALESCE(m.email, ''), 'REFUND', ?2, m.balance, m.balance + ?2, ?3, 'COMPLETED', o.id
        FROM orders o JOIN members m ON m.id = o.member_id
        WHERE o.id = ?4 AND o.payment_status = 'PAID' AND o.status <> 'REFUNDED'
          AND NOT EXISTS (SELECT 1 FROM wallet_transactions WHERE order_id = o.id AND type = 'REFUND')
          AND NOT EXISTS (SELECT 1 FROM seller_ledger WHERE order_id = o.id AND type IN ('RELEASE', 'REFUND'))
          AND NOT EXISTS (SELECT 1 FROM seller_ledger WHERE order_id = o.id AND type = 'HOLD' GROUP BY seller_id HAVING COUNT(*) > 1)
          AND NOT EXISTS (SELECT 1 FROM seller_ledger h LEFT JOIN sellers s ON s.id = h.seller_id
            WHERE h.order_id = o.id AND h.type = 'HOLD' AND (s.id IS NULL OR s.pending_balance_core < h.amount_core))
        ON CONFLICT(id) DO NOTHING`).bind(txId, refundAmount, reason, order.id),
      env.DB.prepare('UPDATE members SET balance = balance + ? WHERE id = ? AND changes() = 1')
        .bind(refundAmount, order.member_id),
      env.DB.prepare(`UPDATE orders SET status = 'REFUNDED', payment_status = 'REFUNDED', escrow_status = 'REFUNDED'
        WHERE id = ? AND changes() = 1`).bind(order.id),
      env.DB.prepare(`INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after,
        balance_available_after, balance_withdrawn_after, actor, reason)
        SELECT 'reverse_' || h.id, s.id, h.order_id, 'REFUND', h.amount_core, s.pending_balance_core - h.amount_core,
          s.available_balance_core, s.withdrawn_balance_core, ?, ? FROM seller_ledger h JOIN sellers s ON s.id = h.seller_id
        WHERE h.order_id = ? AND h.type = 'HOLD' AND changes() = 1`).bind(auth.adminName || 'Admin', reason, order.id),
      env.DB.prepare(`UPDATE sellers SET pending_balance_core = pending_balance_core -
          (SELECT SUM(amount_core) FROM seller_ledger WHERE order_id = ?1 AND seller_id = sellers.id AND type = 'HOLD')
        WHERE changes() > 0 AND id IN (SELECT seller_id FROM seller_ledger WHERE order_id = ?1 AND type = 'HOLD')`).bind(order.id),
    ];
    const results = await env.DB.batch(writes);
    if (!results[0].meta.changes) {
      const latest = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(order.id).first<any>();
      if (latest?.status === 'REFUNDED') return Response.json({ success: true, status: 'REFUNDED', orderId: order.id });
      return conflict();
    }

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'REFUND_ORDER',
      targetId: order.id,
      targetUser: order.buyer_email || order.member_id,
      details: {
        orderId: order.id,
        refundAmount,
        reason,
        productTitle: order.product_title,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã hoàn tiền đơn hàng #${order.id} thành công (${refundAmount.toLocaleString('vi-VN')} Core).`,
        orderId: order.id,
        status: 'REFUNDED',
        refundedAmount: refundAmount,
        reason,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Lỗi máy chủ khi hoàn tiền đơn hàng: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
