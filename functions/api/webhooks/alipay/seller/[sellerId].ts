import {
  SellerGatewayConfigError,
  evaluateGatewayRateLimit,
  readRawTextBodyWithLimit,
  recordGatewayAuthFailure,
} from '../../../../services/seller_gateway_shared';
import {
  SellerAlipayConfigRow,
  ensureSellerAlipaySchema,
  normalizeAlipayProviderMode,
  processAlipayIpnWebhook,
  signAntomWebhookResponseHeaders,
  verifyAlipayWebhookSignature,
} from '../../../../services/seller_alipay_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Stripe-Signature, Signature, Request-Time, Client-Id',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/webhooks/alipay/seller/:sellerId
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId in Alipay webhook URL.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }
  try {
    await ensureSellerAlipaySchema(env.DB);
    const cfg = await env.DB.prepare(
      'SELECT seller_id, shop_id, provider_mode, environment, is_active, admin_locked, last_webhook_at FROM seller_alipay_config WHERE seller_id = ? LIMIT 1'
    )
      .bind(sellerId)
      .first<Pick<SellerAlipayConfigRow, 'seller_id' | 'shop_id' | 'provider_mode' | 'environment' | 'is_active' | 'admin_locked' | 'last_webhook_at'>>();

    return new Response(
      JSON.stringify({
        success: true,
        status: 'ready',
        gateway: 'alipay',
        provider_mode: cfg ? normalizeAlipayProviderMode(cfg.provider_mode) : 'STRIPE_ALIPAY',
        seller_id: sellerId,
        configured: Boolean(cfg),
        active: Number(cfg?.is_active || 0) === 1,
        admin_locked: Number(cfg?.admin_locked || 0) === 1,
        environment: cfg?.environment || 'sandbox',
        last_webhook_at: cfg?.last_webhook_at || null,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Seller Alipay Webhook GET error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error verifying Alipay webhook.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/webhooks/alipay/seller/:sellerId
 * Trap R1.2: Read raw text <= 65536 bytes BEFORE parsing JSON to support ALIPAY_CN application/x-www-form-urlencoded!
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId in Alipay webhook URL.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    await ensureSellerAlipaySchema(env.DB);
    const nowIso = new Date().toISOString();

    const cfg = await env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerAlipayConfigRow>();

    if (!cfg) {
      return new Response(
        JSON.stringify({ success: false, error: 'Store has not configured an Alipay payment gateway.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const rateLimit = evaluateGatewayRateLimit(cfg);
    if (rateLimit.blocked) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMITED',
          error: 'Exceeded consecutive invalid Alipay signature verification limit. Please try again later.',
          retry_after_seconds: rateLimit.retryAfterSeconds,
        }),
        {
          status: 429,
          headers: { ...CORS_HEADERS, 'Retry-After': String(rateLimit.retryAfterSeconds) },
        }
      );
    }

    const rawBodyRes = await readRawTextBodyWithLimit(request, 65536);
    if (!rawBodyRes.ok) {
      return new Response(
        JSON.stringify({ success: false, code: rawBodyRes.code, error: rawBodyRes.error }),
        { status: rawBodyRes.status, headers: CORS_HEADERS }
      );
    }
    const rawBodyText = rawBodyRes.rawText;
    const mode = normalizeAlipayProviderMode(cfg.provider_mode);

    let verifyRes: Awaited<ReturnType<typeof verifyAlipayWebhookSignature>>;
    try {
      verifyRes = await verifyAlipayWebhookSignature({
        cfg,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        headers: request.headers,
        requestPath: new URL(request.url).pathname,
        rawBodyText,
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

    if (!verifyRes.valid) {
      const failCount = await recordGatewayAuthFailure(env.DB, 'seller_alipay_config', cfg, nowIso);
      const status = failCount >= 10 ? 429 : 401;
      return new Response(
        JSON.stringify({
          success: false,
          code: status === 429 ? 'RATE_LIMITED' : verifyRes.reason || 'INVALID_SIGNATURE',
          error: 'Alipay IPN signature is invalid or expired.',
          fail_count_1h: failCount,
        }),
        {
          status,
          headers: status === 429 ? { ...CORS_HEADERS, 'Retry-After': '3600' } : CORS_HEADERS,
        }
      );
    }

    // SEC-05: Enforce admin_locked strictly AFTER rate-limit + signature verification without leaking admin_lock_reason
    if (Number(cfg.admin_locked || 0) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_ADMIN_LOCKED',
          error: 'Store Alipay gateway is temporarily locked by an administrator.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (Number(cfg.is_active || 0) !== 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_INACTIVE',
          error: 'Store Alipay gateway is currently disabled.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare(
      'UPDATE seller_alipay_config SET unauth_fail_count_1h = 0, unauth_fail_window_started_at = NULL, last_webhook_at = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(nowIso, nowIso, sellerId)
      .run();

    const result = await processAlipayIpnWebhook({
      db: env.DB,
      env,
      cfg,
      parsedJson: verifyRes.parsedJson,
      parsedForm: verifyRes.parsedForm,
      rawBodyText,
      ctx: context,
    });

    if (mode === 'ALIPAY_CN') {
      const isCnSuccess =
        result.status === 'COMPLETED' ||
        result.status === 'PENDING_MANUAL_CODE' ||
        result.status === 'DUPLICATE_IDEMPOTENT' ||
        result.status === 'PENDING_CONFIRMATION' ||
        result.status === 'GATEWAY_FAILED';
      return new Response(isCnSuccess ? 'success' : 'failure', {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
        },
      });
    }

    if (mode === 'ANTOM') {
      const antomBody = JSON.stringify({
        result: {
          resultCode: 'SUCCESS',
          resultStatus: 'S',
          resultMessage: 'success',
        },
        status: result.status,
        gateway_trans_id: result.gatewayTransId,
        gateway_fee_vnd: result.gatewayFeeVnd,
        matched_order_ids: result.matchedOrderIds || [],
      });
      const antomSignHeaders = await signAntomWebhookResponseHeaders({
        cfg,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        requestPath: new URL(request.url).pathname,
        responseBodyText: antomBody,
      });
      return new Response(antomBody, {
        status: 200,
        headers: { ...CORS_HEADERS, ...antomSignHeaders },
      });
    }

    return new Response(
      JSON.stringify({
        received: true,
        success: true,
        provider_mode: mode,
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
    console.error('[Seller Alipay Webhook POST error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error processing Alipay IPN.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
