import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { authenticateCaller, getSigningSecret } from '../../../services/auth_service';
import {
  updateCartItemQuantity,
  removeCartItem,
  CartOpInvalidError,
  CartOpPayloadMismatchError,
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
  'Access-Control-Allow-Methods': 'PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Idempotency-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * PUT /api/cart/items/[id]: Cập nhật số lượng sản phẩm trong giỏ (hỗ trợ `op_id` / `X-Idempotency-Key`)
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu đăng nhập.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập không hợp lệ.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const productId = String(params.id || '').trim();
    const spMeta = productId
      ? await env.DB
          .prepare('SELECT fulfillment_mode, external_platform, external_domain FROM seller_products WHERE id = ? AND deleted_at IS NULL LIMIT 1')
          .bind(productId)
          .first<{ fulfillment_mode?: string; external_platform?: string; external_domain?: string }>()
          .catch(() => null)
      : null;
    if (String(spMeta?.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
          error_code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
          message: 'Sản phẩm liên kết sàn ngoài không hỗ trợ thao tác giỏ hàng nội sàn.',
          external_platform: spMeta?.external_platform || null,
          external_domain: spMeta?.external_domain || null,
          outbound_path: `/api/out/${productId}`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    let body: { quantity: number; variantId?: string; op_id?: string; opId?: string } | null = null;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'CART_ITEM_INVALID_BODY',
          message: 'Payload PUT /api/cart/items phải là JSON hợp lệ.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const parsedOp = parseOptionalItemOpId(request, body && typeof body === 'object' ? (body as any) : null);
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

    const summary = await updateCartItemQuantity(
      env.DB,
      authRes.member.id,
      productId,
      Number(body?.quantity) || 0,
      body?.variantId,
      { opId: parsedOp.opId }
    );

    return new Response(
      JSON.stringify({
        success: true,
        message: summary.idempotentReplay ? 'Thao tác cập nhật giỏ hàng này đã được xử lý trước đó.' : 'Cập nhật giỏ hàng thành công.',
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
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Lỗi cập nhật giỏ hàng.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

/**
 * DELETE /api/cart/items/[id]: Xóa sản phẩm khỏi giỏ (hỗ trợ `op_id` / `X-Idempotency-Key`)
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu đăng nhập.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập không hợp lệ.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const productId = String(params.id || '').trim();
    const url = new URL(request.url);
    const variantId = url.searchParams.get('variantId') || undefined;

    let bodyObj: Record<string, unknown> | null = null;
    const rawText = await request.text().catch(() => '');
    if (rawText.trim().length > 0) {
      try {
        const parsedBody = JSON.parse(rawText);
        if (parsedBody && typeof parsedBody === 'object' && !Array.isArray(parsedBody)) {
          bodyObj = parsedBody as Record<string, unknown>;
        }
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            error_code: 'CART_ITEM_INVALID_BODY',
            message: 'Payload DELETE /api/cart/items phải là JSON hợp lệ.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const parsedOp = parseOptionalItemOpId(request, bodyObj);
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

    const summary = await removeCartItem(env.DB, authRes.member.id, productId, variantId, { opId: parsedOp.opId });

    return new Response(
      JSON.stringify({
        success: true,
        message: summary.idempotentReplay ? 'Thao tác xóa sản phẩm này đã được xử lý trước đó.' : 'Đã xóa sản phẩm khỏi giỏ hàng.',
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
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Lỗi xóa khỏi giỏ hàng.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
