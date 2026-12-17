import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { SellerGatewayConfigError, decryptGatewaySecret } from '../../../services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  buildMomoCreateRawSignature,
  buildMomoHttpHeaders,
  ensureSellerMomoSchema,
  hmacSha256Hex,
  parseMomoApiResponse,
} from '../../../services/seller_momo_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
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
 * POST /api/seller/momo/test-connection
 * Verify AES-256-GCM decryption of Access Key / Secret Key and test MoMo API v2 HMAC-SHA256 signing.
 * If payload includes `{ live_ping: true }`, perform a live probe against MoMo Sandbox/Production.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can test the MoMo connection.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const livePing = Boolean(body?.live_ping);

    const cfg = await env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerMomoConfigRow>();

    if (!cfg || !cfg.partner_code || !cfg.access_key_encrypted || !cfg.secret_key_encrypted) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Please save Partner Code, Access Key, and Secret Key before testing the connection.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const accessKey = await decryptGatewaySecret(cfg.access_key_encrypted, env.MARKETPLACE_CODE_KEY);
    const secretKey = await decryptGatewaySecret(cfg.secret_key_encrypted, env.MARKETPLACE_CODE_KEY);
    const requestId = `MOMO_PING_${Date.now()}`;
    const orderId = `PING_${sellerId.slice(-6).toUpperCase()}_${Date.now()}`;
    const origin = new URL(request.url).origin;
    const rawSig = buildMomoCreateRawSignature({
      accessKey,
      amount: 10000,
      extraData: '',
      ipnUrl: `${origin}/api/webhooks/momo/seller/${encodeURIComponent(sellerId)}`,
      orderId,
      orderInfo: 'Test signature Universal Mall',
      partnerCode: cfg.partner_code.trim(),
      redirectUrl: `${origin}/seller`,
      requestId,
      requestType: 'captureWallet',
    });
    const testSignature = await hmacSha256Hex(rawSig, secretKey);

    let liveMessage = 'AES-256-GCM decryption and HMAC-SHA256 test signing succeeded.';
    let liveResultCode: number | null = null;

    if (livePing) {
      const endpoint =
        cfg.environment === 'production'
          ? 'https://payment.momo.vn/v2/gateway/api/create'
          : 'https://test-payment.momo.vn/v2/gateway/api/create';
      const pingPayload = {
        partnerCode: cfg.partner_code.trim(),
        partnerName: 'Universal Mall Test',
        storeId: sellerId,
        requestId,
        amount: 10000,
        orderId,
        orderInfo: 'Test signature Universal Mall',
        redirectUrl: `${origin}/seller`,
        ipnUrl: `${origin}/api/webhooks/momo/seller/${encodeURIComponent(sellerId)}`,
        lang: 'vi',
        extraData: '',
        requestType: 'captureWallet',
        signature: testSignature,
      };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: buildMomoHttpHeaders(),
        body: JSON.stringify(pingPayload),
        signal: AbortSignal.timeout(10000),
      });
      const { data: resData, diagnostics } = await parseMomoApiResponse(res);
      liveResultCode = Number(resData.resultCode ?? res.status);
      if (!res.ok || liveResultCode !== 0) {
        return new Response(
          JSON.stringify({
            success: false,
            resultCode: liveResultCode,
            upstream_diagnostics: diagnostics,
            error:
              resData.message ||
              `MoMo rejected the test connection (HTTP ${res.status}${diagnostics.server ? ` · ${diagnostics.server}` : ''}).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      liveMessage = 'Direct MoMo API v2 connection succeeded and generated a test payment URL!';
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      'UPDATE seller_momo_config SET connection_verified = 1, last_verified_at = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(nowIso, nowIso, sellerId)
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        environment: cfg.environment,
        live_ping: livePing,
        resultCode: liveResultCode ?? 0,
        signature_preview: `${testSignature.slice(0, 8)}...${testSignature.slice(-6)}`,
        message: liveMessage,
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to test MoMo connection.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
