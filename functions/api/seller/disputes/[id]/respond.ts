import { ensureMarketplaceSchema } from '../../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST /api/seller/disputes/:id/respond: Seller responds to a dispute (optionally with a replacement code) (§B)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const disputeId = String(params.id || '').trim();
    const sellerId = storeAuth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const replacementCode = typeof body.replacement_code === 'string' ? body.replacement_code.trim() : '';

    if (!message) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please enter a response message for the dispute.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (message.length > 1000) {
      return new Response(
        JSON.stringify({ success: false, error: 'Response message must not exceed 1000 characters.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Verify the dispute exists and belongs to this store
    const dispute = await env.DB
      .prepare('SELECT * FROM seller_disputes WHERE id = ? AND seller_id = ? LIMIT 1')
      .bind(disputeId, sellerId)
      .first<any>();

    if (!dispute) {
      return new Response(
        JSON.stringify({ success: false, error: 'Dispute not found in your store.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (dispute.status !== 'OPEN' && dispute.status !== 'WAITING_SELLER') {
      return new Response(
        JSON.stringify({ success: false, error: `This dispute is already closed with status ${dispute.status} and cannot receive further responses.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();

    // 3. Record seller response and transition status to WAITING_SELLER
    await env.DB
      .prepare(`
        UPDATE seller_disputes
        SET seller_response = ?,
            seller_replacement_code = ?,
            seller_responded_at = ?,
            status = 'WAITING_SELLER',
            updated_at = ?
        WHERE id = ?
      `)
      .bind(
        message,
        replacementCode || dispute.seller_replacement_code || null,
        nowIso,
        nowIso,
        disputeId
      )
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Dispute response submitted successfully! Your response has been shared with the Administrator and Buyer.',
        dispute_status: 'WAITING_SELLER',
        seller_response: message,
        seller_replacement_code: replacementCode || dispute.seller_replacement_code || null,
        updated_at: nowIso,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Seller Respond Dispute Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to submit dispute response.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
