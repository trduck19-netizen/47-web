import { getFxRates } from '../../../services/fx_rate_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { parseUserAiWalletPermissions } from '../../../services/user_ai_api_service';
import {
  SellerGatewayConfigError,
  encryptGatewaySecret,
  maskSecretPrefix,
} from '../../../services/seller_gateway_shared';
import {
  SellerAlipayConfigRow,
  ensureSellerAlipaySchema,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
  validateAndNormalizePkcs8PrivateKey,
  validateAndNormalizeSpkiPublicKey,
} from '../../../services/seller_alipay_service';
import { activateDormantSellerClockIfNeeded, enforceSellerNotExpired } from '../../../services/seller_lifecycle_service';
import { logAdminAudit } from '../../../services/d1_service';
import { invalidateCatalogEdgeCache } from '../../../services/cache_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

function buildWebhookUrl(request: Request, sellerId: string): string {
  const origin = new URL(request.url).origin;
  return `${origin}/api/webhooks/alipay/seller/${encodeURIComponent(sellerId)}`;
}

function serializeAlipayConfig(
  cfg: SellerAlipayConfigRow | null,
  sellerId: string,
  canViewWallet = true
): Record<string, any> {
  const mode = normalizeAlipayProviderMode(cfg?.provider_mode);
  return {
    seller_id: sellerId,
    shop_id: cfg?.shop_id || sellerId,
    provider_mode: mode,
    app_id: cfg?.app_id || '',
    merchant_id: cfg?.merchant_id || '',
    private_key_prefix: cfg?.private_key_prefix || null,
    public_key_prefix: cfg?.public_key_prefix || null,
    webhook_secret_prefix: cfg?.webhook_secret_prefix || null,
    has_private_key: Boolean(cfg?.private_key_encrypted),
    has_public_key: Boolean(cfg?.public_key_encrypted),
    has_webhook_secret: Boolean(cfg?.webhook_secret_encrypted),
    settlement_currency: normalizeAlipaySettlementCurrency(cfg?.settlement_currency, mode),
    environment: cfg?.environment === 'production' ? 'production' : 'sandbox',
    is_active: Number(cfg?.is_active || 0) === 1,
    admin_locked: Number(cfg?.admin_locked || 0) === 1,
    admin_lock_reason: cfg?.admin_lock_reason || null,
    connection_verified: Number(cfg?.connection_verified || 0) === 1,
    last_verified_at: cfg?.last_verified_at || null,
    last_webhook_at: cfg?.last_webhook_at || null,
    fee_debt_core: canViewWallet ? Number(cfg?.fee_debt_core || 0) : null,
    total_orders: Number(cfg?.total_orders || 0),
    total_volume_vnd: canViewWallet ? Number(cfg?.total_volume_vnd || 0) : null,
    total_fee_vnd: canViewWallet ? Number(cfg?.total_fee_vnd || 0) : null,
    wallet_hidden: !canViewWallet,
  };
}

/**
 * GET /api/seller/alipay
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerAlipaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chưa xác thực gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const [cfg, mConfig, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerAlipayConfigRow>(),
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);

    const eligibility = evaluateSellerAlipayEligibility({
      alipayConfig: cfg || null,
      marketplaceConfig: mConfig,
    });

    const apiWalletPerms =
      storeAuth.authSource === 'USER_API_KEY'
        ? parseUserAiWalletPermissions(storeAuth.userApiKey?.wallet_permissions)
        : null;
    const canViewWallet =
      storeAuth.authSource !== 'USER_API_KEY' ||
      Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view);

    return new Response(
      JSON.stringify({
        success: true,
        config: serializeAlipayConfig(cfg || null, sellerId, canViewWallet),
        webhook_url: buildWebhookUrl(request, sellerId),
        eligibility,
        direct_alipay_global_enabled: mConfig.direct_alipay_global_enabled !== false,
        alipay_estimated_fee_pct: Number(mConfig.alipay_estimated_fee_pct ?? 2.9),
        fx_rates: fxRates,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải cấu hình Alipay gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/seller/alipay
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerAlipaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(storeAuth.code ? { code: storeAuth.code } : {}),
          error: storeAuth.error || 'Chỉ chủ gian hàng mới được cấu hình cổng Alipay.',
        }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    if (storeAuth.authType === 'STORE_API_KEY' && request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Thay đổi cấu hình cổng Alipay bắt buộc dùng phiên đăng nhập Web tương tác.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (storeAuth.authSource === 'USER_API_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'USER_API_KEY_FORBIDDEN',
          error: 'Khóa API cá nhân không được phép thay đổi cấu hình cổng Alipay. Vui lòng thao tác trên Web.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;

    const [sellerRiskState, riskRow] = await Promise.all([
      env.DB.prepare('SELECT fraud_banned FROM sellers WHERE id = ? LIMIT 1')
        .bind(sellerId)
        .first<{ fraud_banned?: number }>()
        .catch(() => null),
      env.DB.prepare('SELECT risk_tier FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<{ risk_tier?: string }>()
        .catch(() => null),
    ]);
    const isFraudBanned = Number(sellerRiskState?.fraud_banned ?? (storeAuth.seller as any).fraud_banned ?? 0) === 1;
    const riskTier = String(riskRow?.risk_tier || '').toUpperCase();
    if (isFraudBanned || riskTier === 'BLOCKED') {
      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'cloudflare-edge';
      await logAdminAudit(env.DB, {
        actorName: storeAuth.member?.username || storeAuth.member?.email || storeAuth.seller.name,
        actorEmail: storeAuth.member?.email || '',
        action: 'SELLER_PAYOUT_RISK_BLOCKED',
        targetId: sellerId,
        severity: 'WARN',
        ipAddress: clientIp,
        details: {
          gateway: 'ALIPAY',
          fraud_banned: isFraudBanned ? 1 : 0,
          risk_tier: riskTier || null,
        },
      });
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_PAYOUT_RISK_BLOCKED',
          error: 'Gian hàng đang bị chặn rủi ro hoặc khóa gian lận, không thể thay đổi cấu hình cổng Alipay.',
          error_en: 'Seller payout gateway changes are blocked due to fraud ban or BLOCKED risk tier.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    const expCheck = await enforceSellerNotExpired(env.DB, storeAuth.seller, env);
    if (!expCheck.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: expCheck.code || 'SELLER_TRIAL_EXPIRED',
          error: expCheck.error || 'Gian hàng đã hết hạn sử dụng. Vui lòng gia hạn để cấu hình Alipay.',
          error_en: expCheck.error_en,
        }),
        { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }
    if (storeAuth.seller.status === 'SUSPENDED' || storeAuth.seller.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng đang bị khóa hoặc bị từ chối.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const nowIso = new Date().toISOString();
    const existing = await env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerAlipayConfigRow>();

    const prevMode = existing ? normalizeAlipayProviderMode(existing.provider_mode) : null;
    const providerMode =
      body.provider_mode !== undefined
        ? normalizeAlipayProviderMode(body.provider_mode)
        : prevMode || 'STRIPE_ALIPAY';

    const switchedBetweenStripeAndRsa =
      Boolean(prevMode) &&
      ((prevMode === 'STRIPE_ALIPAY') !== (providerMode === 'STRIPE_ALIPAY'));

    const appId =
      body.app_id !== undefined
        ? String(body.app_id || '').trim().slice(0, 128)
        : String(existing?.app_id || '').trim();
    const merchantId =
      body.merchant_id !== undefined
        ? String(body.merchant_id || '').trim().slice(0, 128)
        : String(existing?.merchant_id || '').trim();
    const settlementCurrency = normalizeAlipaySettlementCurrency(
      body.settlement_currency !== undefined ? body.settlement_currency : existing?.settlement_currency,
      providerMode
    );
    const environment =
      body.environment === 'production'
        ? 'production'
        : body.environment === 'sandbox'
          ? 'sandbox'
          : existing?.environment === 'production'
            ? 'production'
            : 'sandbox';
    const isActive =
      body.is_active !== undefined ? Boolean(body.is_active) : Number(existing?.is_active || 0) === 1;

    let privateKeyEncrypted = switchedBetweenStripeAndRsa ? null : existing?.private_key_encrypted || null;
    let privateKeyPrefix = switchedBetweenStripeAndRsa ? null : existing?.private_key_prefix || null;
    let publicKeyEncrypted = switchedBetweenStripeAndRsa ? null : existing?.public_key_encrypted || null;
    let publicKeyPrefix = switchedBetweenStripeAndRsa ? null : existing?.public_key_prefix || null;
    let webhookSecretEncrypted = switchedBetweenStripeAndRsa ? null : existing?.webhook_secret_encrypted || null;
    let webhookSecretPrefix = switchedBetweenStripeAndRsa ? null : existing?.webhook_secret_prefix || null;
    let credentialsChanged = switchedBetweenStripeAndRsa;

    const rawPrivateKey = typeof body.private_key === 'string' ? body.private_key.trim() : '';
    const rawPublicKey = typeof body.public_key === 'string' ? body.public_key.trim() : '';
    const rawWebhookSecret = typeof body.webhook_secret === 'string' ? body.webhook_secret.trim() : '';

    if (rawPrivateKey) {
      if (providerMode === 'STRIPE_ALIPAY') {
        if (rawPrivateKey.length < 8) {
          return new Response(
            JSON.stringify({ success: false, error: 'Stripe Secret Key quá ngắn (tối thiểu 8 ký tự).' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        privateKeyEncrypted = await encryptGatewaySecret(rawPrivateKey, env.MARKETPLACE_CODE_KEY);
        privateKeyPrefix = maskSecretPrefix(rawPrivateKey);
      } else {
        const normalizedPrivPem = await validateAndNormalizePkcs8PrivateKey(rawPrivateKey);
        privateKeyEncrypted = await encryptGatewaySecret(normalizedPrivPem, env.MARKETPLACE_CODE_KEY);
        privateKeyPrefix = maskSecretPrefix(
          normalizedPrivPem
            .replace(/-----BEGIN [^-]+-----/gi, '')
            .replace(/-----END [^-]+-----/gi, '')
            .replace(/\s+/g, '')
        );
      }
      credentialsChanged = true;
    }

    if (rawPublicKey) {
      const normalizedPubPem = await validateAndNormalizeSpkiPublicKey(rawPublicKey);
      publicKeyEncrypted = await encryptGatewaySecret(normalizedPubPem, env.MARKETPLACE_CODE_KEY);
      publicKeyPrefix = maskSecretPrefix(normalizedPubPem.replace(/-----BEGIN PUBLIC KEY-----|\s+/g, ''));
      credentialsChanged = true;
    }

    if (rawWebhookSecret) {
      if (rawWebhookSecret.length < 8) {
        return new Response(
          JSON.stringify({ success: false, error: 'Webhook Signing Secret quá ngắn (tối thiểu 8 ký tự).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      webhookSecretEncrypted = await encryptGatewaySecret(rawWebhookSecret, env.MARKETPLACE_CODE_KEY);
      webhookSecretPrefix = maskSecretPrefix(rawWebhookSecret);
      credentialsChanged = true;
    }

    if (isActive) {
      if (providerMode === 'STRIPE_ALIPAY') {
        if (!privateKeyEncrypted || !webhookSecretEncrypted) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Stripe Alipay yêu cầu đầy đủ Stripe Secret Key và Webhook Signing Secret trước khi bật.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      } else if (!appId || !privateKeyEncrypted || !publicKeyEncrypted) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Chế độ ${providerMode} yêu cầu đầy đủ App ID / Client ID, Merchant Private Key (PKCS#8) và Alipay Public Key (SPKI).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const connectionVerified =
      credentialsChanged || (existing && providerMode !== prevMode)
        ? 0
        : Number(existing?.connection_verified || 0);

    await env.DB.prepare(`
      INSERT INTO seller_alipay_config (
        seller_id, shop_id, provider_mode, app_id, merchant_id,
        private_key_encrypted, private_key_prefix,
        public_key_encrypted, public_key_prefix,
        webhook_secret_encrypted, webhook_secret_prefix,
        settlement_currency, environment, is_active, connection_verified,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        provider_mode = excluded.provider_mode,
        app_id = excluded.app_id,
        merchant_id = excluded.merchant_id,
        private_key_encrypted = excluded.private_key_encrypted,
        private_key_prefix = excluded.private_key_prefix,
        public_key_encrypted = excluded.public_key_encrypted,
        public_key_prefix = excluded.public_key_prefix,
        webhook_secret_encrypted = excluded.webhook_secret_encrypted,
        webhook_secret_prefix = excluded.webhook_secret_prefix,
        settlement_currency = excluded.settlement_currency,
        environment = excluded.environment,
        is_active = excluded.is_active,
        connection_verified = ?,
        updated_at = excluded.updated_at
    `)
      .bind(
        sellerId,
        sellerId,
        providerMode,
        appId,
        merchantId,
        privateKeyEncrypted,
        privateKeyPrefix,
        publicKeyEncrypted,
        publicKeyPrefix,
        webhookSecretEncrypted,
        webhookSecretPrefix,
        settlementCurrency,
        environment,
        isActive ? 1 : 0,
        connectionVerified,
        nowIso,
        nowIso,
        connectionVerified
      )
      .run();

    const hasValidCreds =
      providerMode === 'STRIPE_ALIPAY'
        ? Boolean(privateKeyEncrypted && webhookSecretEncrypted)
        : Boolean(appId && privateKeyEncrypted && publicKeyEncrypted);
    if (isActive || hasValidCreds) {
      await activateDormantSellerClockIfNeeded(env.DB, sellerId, 'payment_setup').catch(() => {});
    }

    const reqOrigin = new URL(request.url).origin;
    await invalidateCatalogEdgeCache(
      context as any,
      request,
      env as any,
      [`${reqOrigin}/api/sync-lite`, `${reqOrigin}/api/stores/${storeAuth.seller.slug}`],
      { forceImmediate: true }
    ).catch(() => {});

    await logAdminAudit(env.DB, {
      actorName: storeAuth.member?.username || storeAuth.member?.email || storeAuth.seller.name,
      actorEmail: storeAuth.member?.email || '',
      action: 'SELLER_PAYOUT_GATEWAY_UPDATED',
      targetId: sellerId,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'cloudflare-edge',
      details: { gateway: 'ALIPAY', provider_mode: providerMode, environment, is_active: isActive },
    });

    const [updatedCfg, mConfig, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerAlipayConfigRow>(),
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã lưu cấu hình Cổng Alipay cho gian hàng.',
        config: serializeAlipayConfig(updatedCfg || null, sellerId, true),
        webhook_url: buildWebhookUrl(request, sellerId),
        eligibility: evaluateSellerAlipayEligibility({
          alipayConfig: updatedCfg || null,
          marketplaceConfig: mConfig,
        }),
        fx_rates: fxRates,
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu cấu hình Alipay.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
