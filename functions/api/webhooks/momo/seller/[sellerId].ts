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
 * Readiness health-check endpoint for a store's dedicated MoMo Webhook.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId in MoMo webhook URL.' }),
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
    console.error('[Seller MoMo Webhook GET error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error verifying MoMo webhook.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/webhooks/momo/seller/:sellerId
 * Receives IPN from MoMo API v2, verifies HMAC-SHA256 signature with the store's dedicated Secret Key,
 * enforces Rate Limit (10 failures / 1h -> 429), and settles MoMo Direct orders.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const sellerId = String(params?.sellerId || '').trim();

  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId in MoMo webhook URL.' }),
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
        JSON.stringify({ success: false, error: 'Store has not configured a MoMo payment gateway.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const rateLimit = evaluateGatewayRateLimit(cfg);
    if (rateLimit.blocked) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMITED',
          error: 'Exceeded consecutive invalid MoMo signature verification limit. Please try again later.',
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
          error: bodyRead.code === 'PAYLOAD_TOO_LARGE' ? bodyRead.error : 'Invalid MoMo IPN JSON payload.',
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
          error: 'PartnerCode in IPN does not match the store MoMo configuration.',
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
          error: 'MoMo IPN HMAC-SHA256 signature is invalid or rejected.',
          fail_count_1h: failCount,
        }),
        {
          status,
          headers: status === 429 ? { ...CORS_HEADERS, 'Retry-After': '3600' } : CORS_HEADERS,
        }
      );
    }

    // SEC-05: Check admin_locked strictly AFTER rate-limit + constant-time signature verification without leaking admin_lock_reason
    if (Number(cfg.admin_locked || 0) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_ADMIN_LOCKED',
          error: 'Store MoMo gateway is temporarily locked by an administrator.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (Number(cfg.is_active || 0) !== 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_INACTIVE',
          error: 'Store MoMo gateway is currently disabled.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // Verification passed -> reset 1h error counter and update last_webhook_at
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
    console.error('[Seller MoMo Webhook POST error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error processing MoMo IPN.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
