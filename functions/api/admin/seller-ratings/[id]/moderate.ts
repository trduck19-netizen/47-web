import { PagesFunction } from '@cloudflare/workers-types';
import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import {
  applyPairCappedPositiveTrust,
  applyTrustScoreChange,
  logTrustHookFailure,
} from '../../../../services/trust_service';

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

// POST /api/admin/seller-ratings/:id/moderate: Phê duyệt hoặc từ chối đánh giá gian hàng
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_RATINGS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên.' }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const ratingId = String(params.id || '').trim();
    const body = (await request.json().catch(() => ({}))) as any;
    const decision = String(body.decision || '').toUpperCase().trim();
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Hành động không hợp lệ (chỉ chấp nhận APPROVED hoặc REJECTED).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let rating = await env.DB
      .prepare('SELECT * FROM seller_ratings WHERE id = ? LIMIT 1')
      .bind(ratingId)
      .first<any>();

    // Nếu không tìm thấy trong seller_ratings, tìm và duyệt trong product_reviews (Việc 2)
    if (!rating) {
      const pr = await env.DB
        .prepare('SELECT * FROM product_reviews WHERE id = ? LIMIT 1')
        .bind(ratingId)
        .first<any>();

      if (pr) {
        const newStatus = decision === 'APPROVED' ? 'approved' : 'rejected';
        await env.DB
          .prepare('UPDATE product_reviews SET status = ?, admin_note = ?, updated_at = datetime("now") WHERE id = ?')
          .bind(newStatus, reason || (decision === 'APPROVED' ? 'Đã duyệt' : 'Từ chối'), ratingId)
          .run();

        return new Response(
          JSON.stringify({
            success: true,
            message: decision === 'APPROVED' ? 'Đã phê duyệt đánh giá sản phẩm thành công!' : 'Đã từ chối hiển thị đánh giá sản phẩm.',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy đánh giá này.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const moderatorName = (auth as any).member?.username || (auth as any).keyRecord?.key_name || 'Admin';
    const nowIso = new Date().toISOString();
    const rejectReason = decision === 'REJECTED' ? (reason || 'Nội dung không phù hợp với quy chuẩn đánh giá của sàn.') : null;

    await env.DB
      .prepare(`
        UPDATE seller_ratings
        SET status = ?,
            reject_reason = ?,
            moderated_by = ?,
            moderated_at = ?
        WHERE id = ?
      `)
      .bind(decision, rejectReason, moderatorName, nowIso, ratingId)
      .run();

    if (decision === 'APPROVED' && rating.status !== 'APPROVED' && rating.seller_id) {
      const stars = Number(rating.stars || 0);
      if (stars >= 4) {
        let verifiedOrderAmount: number | null = null;
        if (rating.order_id) {
          const sellerOrdRow = await env.DB
            .prepare('SELECT price_core FROM seller_orders WHERE id = ? LIMIT 1')
            .bind(rating.order_id)
            .first<{ price_core: number }>()
            .catch(() => null);
          if (sellerOrdRow) {
            verifiedOrderAmount = Number(sellerOrdRow.price_core || 0);
          } else {
            const legacyOrdRow = (await env.DB
              .prepare('SELECT total_amount FROM orders WHERE id = ? LIMIT 1')
              .bind(rating.order_id)
              .first()
              .catch(() => null)) as { total_amount?: number } | null;
            if (legacyOrdRow) {
              verifiedOrderAmount = Number(legacyOrdRow.total_amount || 0);
            }
          }
        }
        if (verifiedOrderAmount !== null && rating.buyer_member_id) {
          await applyPairCappedPositiveTrust(env.DB, {
            entityType: 'SELLER',
            entityId: String(rating.seller_id),
            counterpartyId: String(rating.buyer_member_id),
            delta: 1,
            reasonCode: 'RATING_GOOD',
            reasonText: `Nhận đánh giá tích cực (${stars} sao) được duyệt`,
            amountCore: verifiedOrderAmount,
            refType: 'SELLER_RATING',
            refId: ratingId,
            idempotencyKey: `rating_approved:${ratingId}`,
          }).catch((err) => logTrustHookFailure('moderateRatingPositive', err, { ratingId, sellerId: rating.seller_id }));
        }
      } else if (stars <= 2 && stars > 0) {
        await applyTrustScoreChange(env.DB, {
          entityType: 'SELLER',
          entityId: String(rating.seller_id),
          delta: -3,
          reasonCode: 'RATING_BAD',
          reasonText: `Nhận đánh giá thấp (${stars} sao) đã xác minh`,
          counterpartyId: String(rating.buyer_member_id || ''),
          refType: 'SELLER_RATING',
          refId: ratingId,
          actorId: moderatorName,
          idempotencyKey: `rating_approved:${ratingId}`,
        }).catch((err) => logTrustHookFailure('moderateRatingNegative', err, { ratingId, sellerId: rating.seller_id }));
      }
    }

    await logAdminAudit(env.DB, {
      adminEmail: moderatorName,
      action: 'MODERATE_SELLER_RATING',
      targetType: 'seller_ratings',
      targetId: ratingId,
      details: {
        seller_id: rating.seller_id,
        order_id: rating.order_id,
        stars: rating.stars,
        decision,
        reject_reason: rejectReason,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: decision === 'APPROVED' ? 'Đã duyệt đánh giá thành công!' : 'Đã từ chối đánh giá.',
        status: decision,
        reject_reason: rejectReason,
        moderated_at: nowIso,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Moderate Rating Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi xử lý kiểm duyệt đánh giá.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
