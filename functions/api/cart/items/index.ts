import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { authenticateCaller, getSigningSecret } from '../../../services/auth_service';
import {
  addCartItem,
  CartOpInvalidError,
  CartOpPayloadMismatchError,
  ClientCartItem,
} from '../../../services/cart_service';
import { parseOptionalItemOpId, serializeCartSummaryFields } from '../index';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Idempotency-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/cart/items: Add a product to cart (supports optional `op_id` / `X-Idempotency-Key` to prevent duplicate additions)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database is not configured.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Sign-in required.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Invalid session.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    let rawBody: any = null;
    try {
      rawBody = await request.json();
    } catch {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'CART_ITEM_INVALID_BODY',
          message: 'POST /api/cart/items payload must be valid JSON.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const parsedOp = parseOptionalItemOpId(request, rawBody && typeof rawBody === 'object' ? rawBody : null);
    if (!parsedOp.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: 'invalid_request',
          error_code: parsedOp.errorCode,
          batch_executed: false,
          message: parsedOp.message,
        }),
        { status: parsedOp.status, headers: CORS_HEADERS }
      );
    }

    const productId = String(rawBody?.productId || rawBody?.product_id || '').trim();
    if (!productId) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'CART_ITEM_INVALID_PRODUCT',
          message: 'Missing productId.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const spMeta = await env.DB
      .prepare('SELECT fulfillment_mode, external_platform, external_domain FROM seller_products WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(productId)
      .first<{ fulfillment_mode?: string; external_platform?: string; external_domain?: string }>()
      .catch(() => null);
    if (String(spMeta?.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
          error_code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
          message: 'External affiliate products cannot be added to the in-platform cart.',
          external_platform: spMeta?.external_platform || null,
          external_domain: spMeta?.external_domain || null,
          outbound_path: `/api/out/${productId}`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const rawQty = rawBody.quantity !== undefined ? Number(rawBody.quantity) : 1;
    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'CART_ITEM_INVALID_QUANTITY',
          message: 'Product quantity must be a positive number.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body: ClientCartItem = {
      productId,
      productName: rawBody.productName || rawBody.product_name || rawBody.title || 'Product',
      priceCore: Number(rawBody.priceCore ?? rawBody.price_core ?? rawBody.price ?? 0),
      sellerId: rawBody.sellerId || rawBody.seller_id || 'seller_universal_mall',
      sellerName: rawBody.sellerName || rawBody.seller_name,
      sellerSlug: rawBody.sellerSlug || rawBody.seller_slug,
      sellerAvatar: rawBody.sellerAvatar || rawBody.seller_avatar,
      coverUrl: rawBody.coverUrl || rawBody.cover_url || rawBody.image_url,
      variantId: rawBody.variantId || rawBody.variant_id,
      variantName: rawBody.variantName || rawBody.variant_name,
      attributes: rawBody.attributes,
      quantity: Math.floor(rawQty),
      productType: rawBody.productType || rawBody.product_type || 'digital',
      weightGrams: Number(rawBody.weightGrams ?? rawBody.weight_grams ?? 0),
    };

    const summary = await addCartItem(env.DB, authRes.member.id, body, { opId: parsedOp.opId });

    return new Response(
      JSON.stringify({
        success: true,
        message: summary.idempotentReplay ? 'This add-to-cart operation was already processed.' : 'Item added to cart.',
        idempotent_replay: Boolean(summary.idempotentReplay),
        batch_executed: Boolean(summary.batchExecuted),
        ...serializeCartSummaryFields(summary),
        owner_id: authRes.member.id,
        ...summary,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof CartOpPayloadMismatchError) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: 'op_payload_mismatch',
          error_code: err.errorCode,
          op_id: err.opId,
          existing_payload_hash: err.existingPayloadHash,
          received_payload_hash: err.receivedPayloadHash,
          batch_executed: false,
          message: err.message,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    if (err instanceof CartOpInvalidError) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: 'invalid_request',
          error_code: err.errorCode,
          batch_executed: false,
          message: err.message,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Error adding item to cart.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
