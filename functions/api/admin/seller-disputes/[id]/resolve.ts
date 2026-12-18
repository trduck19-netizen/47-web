import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { resolveAdminDispute } from '../../../../services/escrow_service';
import { applyTrustScoreChange, logTrustHookFailure } from '../../../../services/trust_service';
import { reverseOrderSponsoredAttribution, logSponsoredRoasSyncError } from '../../../../services/sponsored_slots_service';
import { secureRandomFloat } from '../../../../services/secure_random';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST /api/admin/seller-disputes/:id/resolve: Administrator resolves dispute (REFUND | REPLACE | REJECT) (§B)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_DISPUTES_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const disputeId = String(params.id || '').trim();
    const body = (await request.json().catch(() => ({}))) as any;
    const decision = String(body.decision || '').toUpperCase().trim();
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    const replacementCode = typeof body.replacement_code === 'string' ? body.replacement_code.trim() : '';

    if (!['REFUND', 'REPLACE', 'REJECT'].includes(decision)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Invalid decision. Choose one of: REFUND, REPLACE, or REJECT.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!note) {
      return new Response(
        JSON.stringify({ success: false, error: 'A resolution reason/note is required for this dispute.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Look up dispute record along with order
    const dispute = await env.DB
      .prepare(`
        SELECT 
          sd.*,
          so.id as order_id,
          so.order_code,
          so.price_core,
          so.seller_id as order_seller_id,
          so.delivered_code,
          so.code_id,
          so.status as order_status,
          so.payment_channel,
          so.released_at,
          so.hold_until,
          s.owner_member_id as seller_owner_member_id
        FROM seller_disputes sd
        JOIN seller_orders so ON sd.order_id = so.id
        LEFT JOIN sellers s ON so.seller_id = s.id
        WHERE sd.id = ?
        LIMIT 1
      `)
      .bind(disputeId)
      .first<any>();

    if (!dispute) {
      return new Response(
        JSON.stringify({ success: false, error: 'Dispute not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (
      ['RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE'].includes(dispute.status) ||
      ['REFUNDED', 'CANCELLED', 'CANCELED', 'COMPLETED'].includes(String(dispute.order_status || '').toUpperCase())
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `This dispute was already resolved (dispute status: ${dispute.status}, order status: ${dispute.order_status}).`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const adminActor = (auth as any).member?.username || (auth as any).keyRecord?.key_name || 'Admin';
    const nowIso = new Date().toISOString();

    // 2. Branch handling by decision
    if (decision === 'REFUND') {
      // ===== BRANCH 1: REFUND — ATOMICALLY DELEGATED TO resolveAdminDispute =====
      const codeViewRow = dispute.code_id
        ? await env.DB
            .prepare('SELECT id FROM seller_code_views WHERE code_id = ? LIMIT 1')
            .bind(dispute.code_id)
            .first<any>()
        : null;

      const hasViewedCode = Boolean(codeViewRow);
      const finalResolutionNote = hasViewedCode
        ? `[Buyer already viewed code - CODE_VIEWED_REFUND exception] ${note}`
        : note;

      const refundRes = await resolveAdminDispute(env.DB, {
        orderId: String(dispute.order_id),
        resolution: 'REFUND',
        adminId: adminActor,
        note: finalResolutionNote,
        disputeFinalStatus: 'RESOLVED_REFUNDED',
      });

      if (!refundRes.success) {
        if (refundRes.code === 'PLATFORM_WALLET_DISABLED') {
          return new Response(
            JSON.stringify({
              success: false,
              code: refundRes.code,
              error: refundRes.message,
            }),
            { status: 503, headers: CORS_HEADERS }
          );
        }
        const isInsufficientOrBlocked =
          refundRes.code === 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND' ||
          refundRes.code === 'TELEGRAM_BUYER_CANNOT_RECEIVE_CORE_REFUND' ||
          refundRes.code === 'BUYER_MEMBER_NOT_FOUND' ||
          refundRes.code === 'DISPUTE_REFUND_CONFLICT_OR_INSUFFICIENT_ESCROW';
        return new Response(
          JSON.stringify({
            success: false,
            code: refundRes.code,
            error: refundRes.message,
          }),
          { status: isInsufficientOrBlocked ? 400 : 500, headers: CORS_HEADERS }
        );
      }

      const refundedCore = Number(refundRes.amountRefundedCore ?? dispute.price_core ?? 0);

      if (!hasViewedCode) {
        if (dispute.code_id) {
          await env.DB
            .prepare("UPDATE seller_codes SET status = 'RECALLED', updated_at = ? WHERE id = ?")
            .bind(nowIso, dispute.code_id)
            .run()
            .catch(() => {});
        }
      } else {
        const exId = `ex_viewed_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
        await env.DB
          .prepare(`
            INSERT INTO reconciliation_exceptions (
              id, run_id, source, reference_id, expected_amount, actual_amount,
              suggested_cause, status, resolved_by, resolved_note, created_at, updated_at
            ) VALUES (?, 'manual_dispute_refund', 'DISPUTE_CODE_VIEWED', ?, ?, 0, ?, 'RESOLVED', ?, ?, ?, ?)
          `)
          .bind(
            exId,
            dispute.order_code || dispute.order_id,
            refundedCore,
            `Refunded dispute ${dispute.id} for order ${dispute.order_code} despite prior code reveal. Note: ${note}`,
            adminActor,
            note,
            nowIso,
            nowIso
          )
          .run()
          .catch(() => {});
      }

      await reverseOrderSponsoredAttribution(env.DB, String(dispute.order_id)).catch((err) =>
        logSponsoredRoasSyncError(env.DB, { operation: 'reverse', source: 'admin_dispute_resolve', orderId: String(dispute.order_id) }, err)
      );

      const sellerTargetId = String(dispute.order_seller_id || dispute.seller_id || '').trim();
      await logAdminAudit(env.DB, {
        actorEmail: adminActor,
        action: 'RESOLVE_DISPUTE_REFUND',
        targetId: disputeId,
        details: {
          target_type: 'seller_disputes',
          order_id: dispute.order_id,
          order_code: dispute.order_code,
          seller_id: sellerTargetId,
          buyer_member_id: dispute.buyer_member_id,
          amount_refunded_core: refundedCore,
          has_viewed_code: hasViewedCode,
          note: finalResolutionNote,
        },
      });

      if (sellerTargetId) {
        await applyTrustScoreChange(env.DB, {
          entityType: 'SELLER',
          entityId: sellerTargetId,
          delta: -6,
          reasonCode: 'DISPUTE_REFUND_SELLER',
          reasonText: `Lost refund dispute for order #${dispute.order_code || dispute.order_id}`,
          counterpartyId: String(dispute.buyer_member_id || ''),
          refType: 'SELLER_DISPUTE',
          refId: disputeId,
          actorId: adminActor,
          idempotencyKey: `dispute_resolve:${disputeId}:seller_refund`,
        }).catch((err) => logTrustHookFailure('disputeRefundSeller', err, { disputeId, sellerTargetId }));

        if (!String(dispute.seller_response || '').trim()) {
          await applyTrustScoreChange(env.DB, {
            entityType: 'SELLER',
            entityId: sellerTargetId,
            delta: -3,
            reasonCode: 'DISPUTE_NO_RESPONSE',
            reasonText: `Did not respond to dispute before refund ruling (#${dispute.order_code || dispute.order_id})`,
            counterpartyId: String(dispute.buyer_member_id || ''),
            refType: 'SELLER_DISPUTE',
            refId: disputeId,
            actorId: adminActor,
            idempotencyKey: `dispute_resolve:${disputeId}:no_resp`,
          }).catch((err) => logTrustHookFailure('disputeNoResponseSeller', err, { disputeId, sellerTargetId }));
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: `Refunded ${refundedCore} Core to customer wallet successfully. Order status changed to REFUNDED.`,
          decision: 'REFUND',
          status: 'RESOLVED_REFUNDED',
          resolution_note: finalResolutionNote,
          amount_refunded_core: refundedCore,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } else if (decision === 'REPLACE') {
      // ===== BRANCH 2: REPLACE WITH NEW CODE =====
      const finalCode = (replacementCode || dispute.seller_replacement_code || '').trim();
      if (!finalCode) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'No replacement code provided. Ask the seller to supply one or enter a replacement code directly.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // Atomically update sub-order & all open disputes for the order
      try {
        await env.DB.batch([
          env.DB.prepare(`
            SELECT CASE
              WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status NOT IN ('REFUNDED', 'COMPLETED'))
               AND EXISTS (
                 SELECT 1 FROM seller_disputes
                 WHERE id = ?
                   AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
               )
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `).bind(dispute.order_id, disputeId),
          env.DB.prepare(`
            UPDATE seller_orders
            SET replacement_code = ?,
                status = 'PAID',
                resolution_type = 'REPLACE',
                resolution_note = ?,
                resolved_at = ?,
                updated_at = ?
            WHERE id = ? AND status NOT IN ('REFUNDED', 'COMPLETED')
          `).bind(finalCode, note, nowIso, nowIso, dispute.order_id),
          env.DB.prepare(`
            UPDATE seller_disputes
            SET status = 'RESOLVED_REPLACED',
                seller_replacement_code = ?,
                resolved_by = ?,
                resolution_note = ?,
                updated_at = ?
            WHERE order_id = ?
              AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
          `).bind(finalCode, adminActor, note, nowIso, dispute.order_id),
        ]);
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Dispute or order status changed concurrently; cannot replace code.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      const sellerTargetId = String(dispute.order_seller_id || dispute.seller_id || '').trim();
      await logAdminAudit(env.DB, {
        actorEmail: adminActor,
        action: 'RESOLVE_DISPUTE_REPLACE',
        targetId: disputeId,
        details: {
          target_type: 'seller_disputes',
          order_id: dispute.order_id,
          order_code: dispute.order_code,
          seller_id: sellerTargetId,
          buyer_member_id: dispute.buyer_member_id,
          note,
        },
      });

      if (sellerTargetId) {
        await applyTrustScoreChange(env.DB, {
          entityType: 'SELLER',
          entityId: sellerTargetId,
          delta: -2,
          reasonCode: 'DISPUTE_REPLACE',
          reasonText: `Required to issue replacement code/item for dispute on order #${dispute.order_code || dispute.order_id}`,
          counterpartyId: String(dispute.buyer_member_id || ''),
          refType: 'SELLER_DISPUTE',
          refId: disputeId,
          actorId: adminActor,
          idempotencyKey: `dispute_resolve:${disputeId}:seller_replace`,
        }).catch((err) => logTrustHookFailure('disputeReplaceSeller', err, { disputeId, sellerTargetId }));
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Issued replacement code to customer. Order returned to PAID status with original escrow release schedule.',
          decision: 'REPLACE',
          status: 'RESOLVED_REPLACED',
          replacement_code: finalCode,
          resolution_note: note,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } else {
      // ===== BRANCH 3: REJECT DISPUTE =====
      try {
        await env.DB.batch([
          env.DB.prepare(`
            SELECT CASE
              WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status NOT IN ('REFUNDED', 'COMPLETED'))
               AND EXISTS (
                 SELECT 1 FROM seller_disputes
                 WHERE id = ?
                   AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
               )
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `).bind(dispute.order_id, disputeId),
          env.DB.prepare(`
            UPDATE seller_orders
            SET status = 'PAID',
                resolution_type = 'REJECT',
                resolution_note = ?,
                resolved_at = ?,
                updated_at = ?
            WHERE id = ? AND status NOT IN ('REFUNDED', 'COMPLETED')
          `).bind(note, nowIso, nowIso, dispute.order_id),
          env.DB.prepare(`
            UPDATE seller_disputes
            SET status = 'REJECTED',
                resolved_by = ?,
                resolution_note = ?,
                updated_at = ?
            WHERE order_id = ?
              AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
          `).bind(adminActor, note, nowIso, dispute.order_id),
        ]);
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Dispute or order status changed concurrently; cannot reject dispute.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      const sellerTargetId = String(dispute.order_seller_id || dispute.seller_id || '').trim();
      await logAdminAudit(env.DB, {
        actorEmail: adminActor,
        action: 'RESOLVE_DISPUTE_REJECT',
        targetId: disputeId,
        details: {
          target_type: 'seller_disputes',
          order_id: dispute.order_id,
          order_code: dispute.order_code,
          seller_id: sellerTargetId,
          buyer_member_id: dispute.buyer_member_id,
          note,
        },
      });

      if (dispute.buyer_member_id) {
        await applyTrustScoreChange(env.DB, {
          entityType: 'MEMBER',
          entityId: String(dispute.buyer_member_id),
          delta: -5,
          reasonCode: 'DISPUTE_FALSE_CLAIM',
          reasonText: `Dispute rejected after review (#${dispute.order_code || dispute.order_id})`,
          counterpartyId: sellerTargetId,
          refType: 'SELLER_DISPUTE',
          refId: disputeId,
          actorId: adminActor,
          idempotencyKey: `dispute_resolve:${disputeId}:buyer_reject`,
        }).catch((err) => logTrustHookFailure('disputeRejectBuyer', err, { disputeId, buyerId: dispute.buyer_member_id }));
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Dispute rejected. Order returned to PAID status and escrow release continues normally.',
          decision: 'REJECT',
          status: 'REJECTED',
          resolution_note: note,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }
  } catch (err: any) {
    console.error('[Admin Resolve Dispute Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to resolve dispute.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
