import { verifyMemberAuth } from '../../../services/mission_service';
import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import {
  computeDisputeSlaDeadlineIso,
  parseOrderContractSnapshot,
  readWarrantyHoursFromOrderSnapshot,
} from '../../../services/contract_sla_service';
import { isRefundedOrderStatus } from '../../../services/order_refund_service';
import { secureRandomFloat } from '../../../services/secure_random';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

const VALID_REASONS = ['WRONG_CODE', 'USED_CODE', 'EXPIRED_CODE', 'NOT_AS_DESCRIBED'];

// POST: Buyer submits an automatic dispute for a child order during the escrow hold period (PAID) (§B)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to submit a dispute.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const orderId = String(params.id || '').trim();
    const buyerId = auth.member.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const reason = String(body.reason || '').toUpperCase().trim();
    const detail = typeof body.detail === 'string' ? body.detail.trim() : '';

    if (!VALID_REASONS.includes(reason)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Invalid dispute reason. Choose 1 of 4 reasons: Wrong code (WRONG_CODE), Used code (USED_CODE), Expired code (EXPIRED_CODE), or Not as described (NOT_AS_DESCRIBED).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (detail.length > 500) {
      return new Response(
        JSON.stringify({ success: false, error: 'Detailed description must not exceed 500 characters.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Verify the order belongs to the current buyer
    const order = await env.DB
      .prepare(`
        SELECT id, order_code, seller_id, buyer_member_id, status, price_core, hold_until, released_at,
               is_affiliate_order, supplier_seller_id, contract_snapshot_json, created_at, updated_at
        FROM seller_orders
        WHERE id = ? AND buyer_member_id = ?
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

    // Only allow disputes while the order is in escrow hold and not yet released (released_at IS NULL)
    if (order.status === 'COMPLETED' || order.released_at) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'This order has been completed and settled, so an automatic dispute cannot be opened. Please contact an Administrator for manual support.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (order.status === 'DISPUTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'This order already has an active dispute under review.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (order.status === 'REFUNDED') {
      return new Response(
        JSON.stringify({ success: false, error: 'This order has already been refunded.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Wave 5.2: Prefer reading frozen warranty_hours from contract_snapshot_json (preserving exact 0h!)
    const frozenSnapshot = parseOrderContractSnapshot(order.contract_snapshot_json);
    const effectiveWarrantyHours = readWarrantyHoursFromOrderSnapshot(order, 24);
    if (
      frozenSnapshot &&
      effectiveWarrantyHours === 0 &&
      frozenSnapshot.refund_policy_code === 'FINAL_AFTER_REVEAL' &&
      order.status === 'DELIVERED'
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'WARRANTY_ZERO_FINAL_AFTER_REVEAL',
          error: 'This order is under the FINAL_AFTER_REVEAL policy with a 0-hour warranty after code delivery.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const ALLOWED_DISPUTE_STATUSES = ['PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'REPORTED'];
    if (!ALLOWED_DISPUTE_STATUSES.includes(order.status)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Disputes are only allowed for orders within the escrow hold window (eligible statuses: PAID, DELIVERED, REPORTED; current status: ${order.status}).`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Check whether the order already has an open dispute
    const existingDispute = await env.DB
      .prepare(`
        SELECT id, status FROM seller_disputes
        WHERE order_id = ? AND status IN ('OPEN', 'WAITING_SELLER')
        LIMIT 1
      `)
      .bind(orderId)
      .first<any>();

    if (existingDispute) {
      return new Response(
        JSON.stringify({ success: false, error: 'This order already has an unresolved open dispute.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3. Anti-abuse check: count buyer's REJECTED disputes over the past 30 days
    const rejectedCountRow = await env.DB
      .prepare(`
        SELECT COUNT(*) as count 
        FROM seller_disputes 
        WHERE buyer_member_id = ? 
          AND status = 'REJECTED' 
          AND datetime(created_at) >= datetime('now', '-30 days')
      `)
      .bind(buyerId)
      .first<any>();

    const config = await getMarketplaceConfig(env.DB);
    const threshold = config.max_rejected_disputes_30d || 3;
    const isFlaggedAbusive = (Number(rejectedCountRow?.count) || 0) >= threshold ? 1 : 0;

    const disputeId = `sdisp_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();
    const slaDeadlineIso = computeDisputeSlaDeadlineIso(nowIso);

    // 4. Atomic batch: guard unreleased order status + insert seller_disputes (with 24h SLA) + update child order to DISPUTED
    const batchStatements: any[] = [
      env.DB.prepare(`
        SELECT CASE
          WHEN EXISTS (
            SELECT 1 FROM seller_orders
            WHERE id = ? AND buyer_member_id = ?
              AND status IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'REPORTED')
              AND released_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM seller_disputes
            WHERE order_id = ? AND status IN ('OPEN', 'WAITING_SELLER')
          )
          THEN 1
          ELSE json('{"bad_invariant')
        END
      `).bind(orderId, buyerId, orderId),
      env.DB.prepare(`
        INSERT INTO seller_disputes (
          id, order_id, buyer_member_id, seller_id, reason, detail,
          status, is_flagged_abusive, seller_sla_deadline_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)
      `).bind(
        disputeId,
        orderId,
        buyerId,
        order.seller_id,
        reason,
        detail || null,
        isFlaggedAbusive,
        slaDeadlineIso,
        nowIso,
        nowIso
      ),
      env.DB.prepare(`
        UPDATE seller_orders
        SET status = 'DISPUTED',
            report_reason = ?,
            reported_at = ?,
            updated_at = ?
        WHERE id = ?
          AND status IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'REPORTED')
          AND released_at IS NULL
      `).bind(reason, nowIso, nowIso, orderId),
    ];

    let supplierDisputeId: string | null = null;
    if (Number(order.is_affiliate_order) === 1 && order.supplier_seller_id) {
      supplierDisputeId = `sdisp_${Date.now()}_sup_${secureRandomFloat().toString(36).substring(2, 7)}`;
      batchStatements.push(
        env.DB.prepare(`
          INSERT INTO seller_disputes (
            id, order_id, buyer_member_id, seller_id, reason, detail,
            status, is_flagged_abusive, seller_sla_deadline_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)
        `).bind(
          supplierDisputeId,
          orderId,
          buyerId,
          order.supplier_seller_id,
          reason,
          detail || null,
          isFlaggedAbusive,
          slaDeadlineIso,
          nowIso,
          nowIso
        )
      );
    }

    try {
      await env.DB.batch(batchStatements);
    } catch (batchErr: any) {
      const msg = String(batchErr?.message || batchErr || '');
      if (/malformed JSON/i.test(msg)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'ORDER_STATE_CHANGED_CANNOT_DISPUTE',
            error: 'The order status just changed, or the order was already settled or disputed.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    try {
      const { enqueueSellerEventWebhook } = await import('../../../services/seller_event_webhook_service');
      enqueueSellerEventWebhook({
        db: env.DB,
        env: env as any,
        ctx: context as any,
        sellerId: String(order.seller_id),
        eventType: 'order.disputed',
        data: {
          dispute_id: disputeId,
          order_id: orderId,
          order_code: order.order_code || null,
          reason,
          sla_deadline_at: slaDeadlineIso,
        },
      });
      if (supplierDisputeId && order.supplier_seller_id) {
        enqueueSellerEventWebhook({
          db: env.DB,
          env: env as any,
          ctx: context as any,
          sellerId: String(order.supplier_seller_id),
          eventType: 'order.disputed',
          data: {
            dispute_id: supplierDisputeId,
            order_id: orderId,
            order_code: order.order_code || null,
            reason,
            sla_deadline_at: slaDeadlineIso,
          },
        });
      }
    } catch {}

    return new Response(
      JSON.stringify({
        success: true,
        message: isFlaggedAbusive
          ? 'Dispute submitted successfully. Note: Due to multiple recently rejected disputes, this case has been routed for special review by an Administrator.'
          : 'Dispute submitted successfully! The order has been moved to DISPUTED status and escrow release has been paused for seller and Administrator review.',
        dispute_id: disputeId,
        status: 'OPEN',
        is_flagged_abusive: Boolean(isFlaggedAbusive),
        created_at: nowIso,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Create Dispute Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to submit order dispute.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// GET: Buyer views dispute details for an order
export const onRequestGet: PagesFunction<Env> = async (context) => {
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

    const orderId = String(params.id || '').trim();
    const buyerId = auth.member.id;

    const dispute = await env.DB
      .prepare(`
        SELECT sd.*, s.name as seller_name, so.order_code, so.product_name, so.price_core,
               so.status as order_status, so.delivered_code, so.replacement_code as order_replacement_code
        FROM seller_disputes sd
        JOIN sellers s ON sd.seller_id = s.id
        JOIN seller_orders so ON sd.order_id = so.id
        WHERE sd.order_id = ? AND sd.buyer_member_id = ?
        ORDER BY sd.created_at DESC
        LIMIT 1
      `)
      .bind(orderId, buyerId)
      .first<any>();

    if (!dispute) {
      return new Response(
        JSON.stringify({ success: false, error: 'No dispute has been filed for this order yet.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const orderStatusUpper = String(dispute.order_status || '').trim().toUpperCase();
    const disputeStatusUpper = String(dispute.status || '').trim().toUpperCase();
    const isRefunded =
      isRefundedOrderStatus(orderStatusUpper) ||
      isRefundedOrderStatus(disputeStatusUpper) ||
      disputeStatusUpper === 'RESOLVED_BUYER_REFUND' ||
      disputeStatusUpper === 'RESOLVED_DIRECT_REFUND' ||
      orderStatusUpper === 'CANCELLED' ||
      orderStatusUpper === 'CANCELED';

    const safeDispute = isRefunded
      ? {
          ...dispute,
          delivered_code: null,
          order_replacement_code: null,
          seller_replacement_code: null,
          code_masked: true,
        }
      : dispute;

    return new Response(
      JSON.stringify({ success: true, dispute: safeDispute }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Get Order Dispute Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to retrieve dispute details.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
