import { readJsonBodyWithLimit } from '../../../../services/security_utils';
import {
  SellerGatewayConfigError,
  evaluateGatewayRateLimit,
  recordGatewayAuthFailure,
} from '../../../../services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  ensureSellerMomoSchema,
  processMomoIpnWebhook,
  verifyMomoIpnPayloadSignature,
} from '../../../../services/seller_momo_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Momo-Signature',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/webhooks/momo/seller/:sellerId
 * Endpoint kiểm tra trạng thái sẵn sàng của Webhook MoMo riêng cho từng Shop.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Thiếu sellerId trên URL webhook MoMo.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }
  try {
    await ensureSellerMomoSchema(env.DB);
    const cfg = await env.DB.prepare(
      'SELECT seller_id, shop_id, partner_code, environment, is_active, admin_locked, last_webhook_at FROM seller_momo_config WHERE seller_id = ? LIMIT 1'
    )
      .bind(sellerId)
      .first<Pick<SellerMomoConfigRow, 'seller_id' | 'shop_id' | 'partner_code' | 'environment' | 'is_active' | 'admin_locked' | 'last_webhook_at'>>();

    return new Response(
      JSON.stringify({
        success: true,
        status: 'ready',
        gateway: 'momo_v2',
        seller_id: sellerId,
        configured: Boolean(cfg && cfg.partner_code),
        active: Number(cfg?.is_active || 0) === 1,
        admin_locked: Number(cfg?.admin_locked || 0) === 1,
        environment: cfg?.environment || 'sandbox',
        last_webhook_at: cfg?.last_webhook_at || null,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi kiểm tra webhook MoMo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/webhooks/momo/seller/:sellerId
 * Nhận IPN từ MoMo API v2, xác thực chữ ký HMAC-SHA256 bằng Secret Key riêng của Shop,
 * áp dụng Rate Limit (10 lỗi / 1h -> 429) và tất toán đơn MoMo Direct.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const sellerId = String(params?.sellerId || '').trim();

  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Thiếu sellerId trên URL webhook MoMo.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    await ensureSellerMomoSchema(env.DB);
    const nowIso = new Date().toISOString();

    const cfg = await env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerMomoConfigRow>();

    if (!cfg) {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng chưa khởi tạo cổng thanh toán MoMo.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (Number(cfg.admin_locked || 0) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_ADMIN_LOCKED',
          error: cfg.admin_lock_reason || 'Cổng MoMo của gian hàng đang tạm khóa bởi Quản trị viên.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const rateLimit = evaluateGatewayRateLimit(cfg);
    if (rateLimit.blocked) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMITED',
          error: 'Vượt quá ngưỡng xác thực chữ ký MoMo sai liên tiếp. Vui lòng thử lại sau.',
          retry_after_seconds: rateLimit.retryAfterSeconds,
        }),
        {
          status: 429,
          headers: {
            ...CORS_HEADERS,
            'Retry-After': String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const bodyRead = await readJsonBodyWithLimit<Record<string, any>>(request, 65536);
    if (!bodyRead.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: bodyRead.code,
          error: bodyRead.code === 'PAYLOAD_TOO_LARGE' ? bodyRead.error : 'Payload JSON IPN MoMo không hợp lệ.',
        }),
        { status: bodyRead.status, headers: CORS_HEADERS }
      );
    }
    const payload: Record<string, any> =
      bodyRead.data && typeof bodyRead.data === 'object' ? bodyRead.data : {};
    const rawBodyText = JSON.stringify(payload);

    const incomingPartner = String(payload.partnerCode || '').trim();
    if (!cfg.partner_code || (incomingPartner && incomingPartner !== cfg.partner_code.trim())) {
      const failCount = await recordGatewayAuthFailure(env.DB, 'seller_momo_config', cfg, nowIso);
      const status = failCount >= 10 ? 429 : 401;
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PARTNER_CODE_MISMATCH',
          error: 'PartnerCode trong IPN không khớp cấu hình MoMo của gian hàng.',
          fail_count_1h: failCount,
        }),
        {
          status,
          headers: status === 429 ? { ...CORS_HEADERS, 'Retry-After': '3600' } : CORS_HEADERS,
        }
      );
    }

    let signatureValid = false;
    try {
      signatureValid = await verifyMomoIpnPayloadSignature({
        cfg,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        payload,
      });
    } catch (err: any) {
      if (err instanceof SellerGatewayConfigError) {
        return new Response(
          JSON.stringify({ success: false, code: err.code, error: err.message }),
          { status: err.httpStatus || 500, headers: CORS_HEADERS }
        );
      }
      throw err;
    }

    if (!signatureValid) {
      const failCount = await recordGatewayAuthFailure(env.DB, 'seller_momo_config', cfg, nowIso);
      const status = failCount >= 10 ? 429 : 401;
      return new Response(
        JSON.stringify({
          success: false,
          code: status === 429 ? 'RATE_LIMITED' : 'INVALID_SIGNATURE',
          error: 'Chữ ký HMAC-SHA256 IPN MoMo không hợp lệ hoặc bị từ chối.',
          fail_count_1h: failCount,
        }),
        {
          status,
          headers: status === 429 ? { ...CORS_HEADERS, 'Retry-After': '3600' } : CORS_HEADERS,
        }
      );
    }

    if (Number(cfg.is_active || 0) !== 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_INACTIVE',
          error: 'Cổng MoMo của gian hàng hiện đang tắt.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // Xác thực hợp lệ -> reset bộ đếm lỗi 1h và cập nhật last_webhook_at
    await env.DB.prepare(
      'UPDATE seller_momo_config SET unauth_fail_count_1h = 0, unauth_fail_window_started_at = NULL, last_webhook_at = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(nowIso, nowIso, sellerId)
      .run();

    const result = await processMomoIpnWebhook({
      db: env.DB,
      env,
      cfg,
      payload,
      rawBodyText,
      ctx: context,
    });

    return new Response(
      JSON.stringify({
        success: true,
        resultCode: 0,
        status: result.status,
        message: result.message,
        gateway_trans_id: result.gatewayTransId,
        gateway_fee_vnd: result.gatewayFeeVnd,
        matched_order_ids: result.matchedOrderIds || [],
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi xử lý IPN MoMo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
