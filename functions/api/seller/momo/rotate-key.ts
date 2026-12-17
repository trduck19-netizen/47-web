import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { SellerGatewayConfigError, hashSecretSha256 } from '../../../services/seller_gateway_shared';
import { ensureSellerMomoSchema } from '../../../services/seller_momo_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/seller/momo/rotate-key
 * Regenerate auxiliary MoMo Webhook secret (shown once; only SHA-256 hash stored in D1).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can rotate the MoMo webhook secret.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const nowIso = new Date().toISOString();
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const rawSecret =
      'whsec_momo_' +
      Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    const hashed = await hashSecretSha256(rawSecret);

    await env.DB.prepare(`
      INSERT INTO seller_momo_config (
        seller_id, shop_id, partner_code, webhook_secret_hash, environment, is_active, created_at, updated_at
      ) VALUES (?, ?, '', ?, 'sandbox', 0, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        webhook_secret_hash = excluded.webhook_secret_hash,
        unauth_fail_count_1h = 0,
        unauth_fail_window_started_at = NULL,
        updated_at = excluded.updated_at
    `)
      .bind(sellerId, sellerId, hashed, nowIso, nowIso)
      .run();

    const webhookUrl = `${new URL(request.url).origin}/api/webhooks/momo/seller/${encodeURIComponent(sellerId)}`;

    return new Response(
      JSON.stringify({
        success: true,
        webhook_secret: rawSecret,
        webhook_url: webhookUrl,
        message: 'New MoMo Webhook verification secret generated (shown only once).',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 500, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to rotate MoMo Webhook secret.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
