import { verifyMemberAuth } from '../../../services/mission_service';
import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { secureRandomFloat } from '../../../services/secure_random';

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

// POST /api/seller-orders/:id/rate: Buyer rates a store for a purchased child order (PAID or COMPLETED)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to rate this store.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const orderId = String(params.id || '').trim();
    const buyerId = auth.member.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const rawStars = Number(body.stars);
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';

    if (!Number.isInteger(rawStars) || rawStars < 1 || rawStars > 5) {
      return new Response(
        JSON.stringify({ success: false, error: 'Rating stars must be an integer between 1 and 5.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (comment.length > 500) {
      return new Response(
        JSON.stringify({ success: false, error: 'Comment must not exceed 500 characters.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Verify the order belongs to the buyer and has status PAID or COMPLETED
    const order = await env.DB
      .prepare(`
        SELECT id, order_code, seller_id, buyer_member_id, status 
        FROM seller_orders 
        WHERE id = ? AND buyer_member_id = ?
        LIMIT 1
      `)
      .bind(orderId, buyerId)
      .first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error: 'Order not found or does not belong to you.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (order.status !== 'PAID' && order.status !== 'COMPLETED' && order.status !== 'DELIVERED') {
      return new Response(
        JSON.stringify({ success: false, error: `Only paid or delivered orders can be rated (current status: ${order.status}).` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Check whether this order has already been rated
    const existingRating = await env.DB
      .prepare('SELECT id FROM seller_ratings WHERE order_id = ? LIMIT 1')
      .bind(orderId)
      .first<any>();

    if (existingRating) {
      return new Response(
        JSON.stringify({ success: false, error: 'This order has already been rated. Each child order can only be rated once.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3. Anti-spam: check for verbatim duplicate comments from the same buyer
    if (comment.length > 0) {
      const duplicateComment = await env.DB
        .prepare('SELECT id FROM seller_ratings WHERE buyer_member_id = ? AND TRIM(comment) = ? LIMIT 1')
        .bind(buyerId, comment)
        .first<any>();

      if (duplicateComment) {
        return new Response(
          JSON.stringify({ success: false, error: 'Comment text is an exact duplicate of one of your previous reviews.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const ratingId = `srat_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    await env.DB
      .prepare(`
        INSERT INTO seller_ratings (
          id, seller_id, order_id, buyer_member_id, stars, comment, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)
      `)
      .bind(ratingId, order.seller_id, orderId, buyerId, rawStars, comment || null, nowIso)
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Store review submitted successfully! Your review is pending moderation before being displayed publicly.',
        rating: {
          id: ratingId,
          seller_id: order.seller_id,
          order_id: orderId,
          stars: rawStars,
          comment: comment || null,
          status: 'PENDING',
          created_at: nowIso,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Rate Store Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to process store rating.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
