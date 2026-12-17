import {
  SellerGatewayConfigError,
  evaluateGatewayRateLimit,
  readRawTextBodyWithLimit,
  recordGatewayAuthFailure,
} from '../../../../services/seller_gateway_shared';
import {
  SellerCryptoConfigRow,
  ensureSellerCryptoSchema,
  normalizeCryptoProvider,
  processCryptoIpnWebhook,
  verifyCryptoWebhookSignature,
} from '../../../../services/seller_crypto_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, x-nowpayments-sig, hmac, BinancePay-Signature, BinancePay-Timestamp, BinancePay-Nonce',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/webhooks/crypto/seller/:sellerId
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId in Crypto webhook URL.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }
  try {
    await ensureSellerCryptoSchema(env.DB);
    const cfg = await env.DB.prepare(
      'SELECT seller_id, shop_id, provider, environment, is_active, admin_locked, last_webhook_at FROM seller_crypto_config WHERE seller_id = ? LIMIT 1'
    )
      .bind(sellerId)
      .first<Pick<SellerCryptoConfigRow, 'seller_id' | 'shop_id' | 'provider' | 'environment' | 'is_active' | 'admin_locked' | 'last_webhook_at'>>();

    return new Response(
      JSON.stringify({
        success: true,
        status: 'ready',
        gateway: 'crypto',
        provider: cfg ? normalizeCryptoProvider(cfg.provider) : 'NOWPAYMENTS',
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
    console.error('[Seller Crypto Webhook GET error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error verifying Crypto webhook.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/webhooks/crypto/seller/:sellerId
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId in Crypto webhook URL.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    await ensureSellerCryptoSchema(env.DB);
    const nowIso = new Date().toISOString();

    const cfg = await env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerCryptoConfigRow>();

    if (!cfg) {
      return new Response(
        JSON.stringify({ success: false, error: 'Store has not configured a Crypto payment gateway.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const rateLimit = evaluateGatewayRateLimit(cfg);
    if (rateLimit.blocked) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMITED',
          error: 'Exceeded consecutive invalid Crypto signature verification limit. Please try again later.',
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

    let parsedPayload: Record<string, any> = {};
    try {
      const parsed = JSON.parse(rawBodyText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Not a JSON object');
      }
      parsedPayload = parsed;
    } catch {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Invalid Crypto IPN JSON payload.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let signatureValid = false;
    try {
      signatureValid = await verifyCryptoWebhookSignature({
        cfg,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        headers: request.headers,
        rawBodyText,
        parsedPayload,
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
      const failCount = await recordGatewayAuthFailure(env.DB, 'seller_crypto_config', cfg, nowIso);
      const status = failCount >= 10 ? 429 : 401;
      return new Response(
        JSON.stringify({
          success: false,
          code: status === 429 ? 'RATE_LIMITED' : 'INVALID_SIGNATURE',
          error: 'Crypto IPN signature is invalid or rejected.',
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
          error: 'Store Crypto gateway is temporarily locked by an administrator.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (Number(cfg.is_active || 0) !== 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_INACTIVE',
          error: 'Store Crypto gateway is currently disabled.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare(
      'UPDATE seller_crypto_config SET unauth_fail_count_1h = 0, unauth_fail_window_started_at = NULL, last_webhook_at = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(nowIso, nowIso, sellerId)
      .run();

    const result = await processCryptoIpnWebhook({
      db: env.DB,
      env,
      cfg,
      payload: parsedPayload,
      rawBodyText,
      ctx: context,
    });

    const resolvedProvider = normalizeCryptoProvider(cfg.provider);
    if (resolvedProvider === 'OXAPAY') {
      return new Response('ok', {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Crypto-Status': String(result.status || 'COMPLETED'),
        },
      });
    }
    return new Response(
      JSON.stringify({
        ...(resolvedProvider === 'BINANCE_PAY'
          ? { returnCode: 'SUCCESS', returnMessage: null }
          : {}),
        success: true,
        provider: resolvedProvider,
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
    console.error('[Seller Crypto Webhook POST error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error processing Crypto IPN.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
