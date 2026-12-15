import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { SellerGatewayConfigError } from '../../../services/seller_gateway_shared';
import {
  SellerCryptoConfigRow,
  ensureSellerCryptoSchema,
  normalizeCryptoProvider,
  testCryptoConnection,
} from '../../../services/seller_crypto_service';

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
 * POST /api/seller/crypto/test-connection
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerCryptoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ chủ gian hàng mới được kiểm tra kết nối Crypto.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }
    if (storeAuth.authSource === 'USER_API_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'USER_API_KEY_FORBIDDEN',
          error: 'Khóa API cá nhân không được phép kiểm tra kết nối cổng Crypto. Vui lòng thao tác trên Web.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const livePing = Boolean(body?.live_ping);

    const cfg = await env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerCryptoConfigRow>();

    const isX402 = cfg && normalizeCryptoProvider(cfg.provider) === 'X402_DIRECT';
    if (!cfg || (!isX402 && !cfg.api_key_encrypted) || (isX402 && (!cfg.x402_wallet_address || !cfg.x402_network))) {
      return new Response(
        JSON.stringify({
          success: false,
          error: isX402
            ? 'Vui lòng lưu ví EVM và mạng X402_DIRECT trước khi kiểm tra kết nối.'
            : 'Vui lòng lưu API Key Crypto trước khi kiểm tra kết nối.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const testRes = await testCryptoConnection({
      cfg,
      secretKeyMaster: env.MARKETPLACE_CODE_KEY,
      livePing,
    });

    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      'UPDATE seller_crypto_config SET connection_verified = 1, last_verified_at = ?, updated_at = ? WHERE seller_id = ?'
    )
      .bind(nowIso, nowIso, sellerId)
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        provider: testRes.provider,
        environment: testRes.environment,
        live_ping: testRes.livePing,
        signature_preview: testRes.signaturePreview,
        message: testRes.message,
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi kiểm tra kết nối cổng Crypto.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
