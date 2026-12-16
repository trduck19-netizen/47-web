import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { parseUserAiWalletPermissions } from '../../../services/user_ai_api_service';
import {
  SellerGatewayConfigError,
  encryptGatewaySecret,
  hashSecretSha256,
  maskSecretPrefix,
} from '../../../services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  ensureSellerMomoSchema,
  evaluateSellerMomoEligibility,
} from '../../../services/seller_momo_service';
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
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

function buildWebhookUrl(request: Request, sellerId: string): string {
  const origin = new URL(request.url).origin;
  return `${origin}/api/webhooks/momo/seller/${encodeURIComponent(sellerId)}`;
}

function serializeMomoConfig(
  cfg: SellerMomoConfigRow | null,
  sellerId: string,
  canViewWallet = true
): Record<string, any> {
  return {
    seller_id: sellerId,
    shop_id: cfg?.shop_id || sellerId,
    partner_code: cfg?.partner_code || '',
    access_key_prefix: cfg?.access_key_prefix || null,
    secret_key_prefix: cfg?.secret_key_prefix || null,
    has_access_key: Boolean(cfg?.access_key_encrypted),
    has_secret_key: Boolean(cfg?.secret_key_encrypted),
    has_webhook_secret: Boolean(cfg?.webhook_secret_hash),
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
 * GET /api/seller/momo
 * Trả về cấu hình MoMo (đã che bí mật) cho Chủ Gian Hàng.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chưa xác thực gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const [cfg, mConfig] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerMomoConfigRow>(),
      getMarketplaceConfig(env.DB),
    ]);

    const eligibility = evaluateSellerMomoEligibility({
      momoConfig: cfg || null,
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
        config: serializeMomoConfig(cfg || null, sellerId, canViewWallet),
        webhook_url: buildWebhookUrl(request, sellerId),
        eligibility,
        direct_momo_global_enabled: mConfig.direct_momo_global_enabled !== false,
        momo_estimated_fee_pct: Number(mConfig.momo_estimated_fee_pct ?? 1.5),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải cấu hình MoMo gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/seller/momo
 * Chủ Gian Hàng cập nhật Partner Code, Access Key, Secret Key (mã hóa Fail-Closed AES-256-GCM),
 * môi trường Sandbox/Production và bật/tắt nhận MoMo Direct.
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerMomoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(storeAuth.code ? { code: storeAuth.code } : {}),
          error: storeAuth.error || 'Chỉ chủ gian hàng mới được cấu hình cổng MoMo.',
        }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    if (storeAuth.authType === 'STORE_API_KEY' && request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Thay đổi cấu hình cổng MoMo bắt buộc dùng phiên đăng nhập Web tương tác.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (storeAuth.authSource === 'USER_API_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'USER_API_KEY_FORBIDDEN',
          error: 'Khóa API cá nhân không được phép thay đổi cấu hình cổng thanh toán MoMo. Vui lòng thao tác trên Web.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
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
          gateway: 'MOMO',
          fraud_banned: isFraudBanned ? 1 : 0,
          risk_tier: riskTier || null,
        },
      });
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_PAYOUT_RISK_BLOCKED',
          error: 'Gian hàng đang bị chặn rủi ro hoặc khóa gian lận, không thể thay đổi cấu hình cổng MoMo.',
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
          error: expCheck.error || 'Gian hàng đã hết hạn sử dụng. Vui lòng gia hạn để cấu hình MoMo.',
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
    const nowIso = new Date().toISOString();

    const existing = await env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerMomoConfigRow>();

    const partnerCode =
      body.partner_code !== undefined
        ? String(body.partner_code || '').trim()
        : String(existing?.partner_code || '').trim();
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

    let accessKeyEncrypted = existing?.access_key_encrypted || null;
    let accessKeyPrefix = existing?.access_key_prefix || null;
    let secretKeyEncrypted = existing?.secret_key_encrypted || null;
    let secretKeyPrefix = existing?.secret_key_prefix || null;
    let webhookSecretHash = existing?.webhook_secret_hash || null;
    let credentialsChanged = false;

    const rawAccessKey = typeof body.access_key === 'string' ? body.access_key.trim() : '';
    const rawSecretKey = typeof body.secret_key === 'string' ? body.secret_key.trim() : '';

    if (rawAccessKey) {
      if (rawAccessKey.length < 6) {
        return new Response(
          JSON.stringify({ success: false, error: 'MoMo Access Key quá ngắn (tối thiểu 6 ký tự).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      accessKeyEncrypted = await encryptGatewaySecret(rawAccessKey, env.MARKETPLACE_CODE_KEY);
      accessKeyPrefix = maskSecretPrefix(rawAccessKey);
      credentialsChanged = true;
    }

    if (rawSecretKey) {
      if (rawSecretKey.length < 8) {
        return new Response(
          JSON.stringify({ success: false, error: 'MoMo Secret Key quá ngắn (tối thiểu 8 ký tự).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      secretKeyEncrypted = await encryptGatewaySecret(rawSecretKey, env.MARKETPLACE_CODE_KEY);
      secretKeyPrefix = maskSecretPrefix(rawSecretKey);
      credentialsChanged = true;
    }

    if (!webhookSecretHash) {
      const seedBytes = new Uint8Array(24);
      crypto.getRandomValues(seedBytes);
      const seedHex = Array.from(seedBytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      webhookSecretHash = await hashSecretSha256(`whsec_momo_${seedHex}`);
    }

    if (isActive && (!partnerCode || !accessKeyEncrypted || !secretKeyEncrypted)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Vui lòng nhập đầy đủ Partner Code, Access Key và Secret Key trước khi bật cổng MoMo.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const connectionVerified =
      credentialsChanged || (existing && partnerCode !== existing.partner_code)
        ? 0
        : Number(existing?.connection_verified || 0);

    await env.DB.prepare(`
      INSERT INTO seller_momo_config (
        seller_id, shop_id, partner_code,
        access_key_encrypted, access_key_prefix,
        secret_key_encrypted, secret_key_prefix,
        webhook_secret_hash, environment, is_active,
        connection_verified, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        partner_code = excluded.partner_code,
        access_key_encrypted = excluded.access_key_encrypted,
        access_key_prefix = excluded.access_key_prefix,
        secret_key_encrypted = excluded.secret_key_encrypted,
        secret_key_prefix = excluded.secret_key_prefix,
        webhook_secret_hash = COALESCE(seller_momo_config.webhook_secret_hash, excluded.webhook_secret_hash),
        environment = excluded.environment,
        is_active = excluded.is_active,
        connection_verified = ?,
        updated_at = excluded.updated_at
    `)
      .bind(
        sellerId,
        sellerId,
        partnerCode,
        accessKeyEncrypted,
        accessKeyPrefix,
        secretKeyEncrypted,
        secretKeyPrefix,
        webhookSecretHash,
        environment,
        isActive ? 1 : 0,
        connectionVerified,
        nowIso,
        nowIso,
        connectionVerified
      )
      .run();

    if (isActive || Boolean(partnerCode && accessKeyEncrypted && secretKeyEncrypted)) {
      await activateDormantSellerClockIfNeeded(env.DB, sellerId, 'MOMO_CONFIGURED').catch(() => {});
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
      details: { gateway: 'MOMO', environment, is_active: isActive },
    });

    const [updatedCfg, mConfig] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerMomoConfigRow>(),
      getMarketplaceConfig(env.DB),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã lưu cấu hình MoMo Business cho gian hàng.',
        config: serializeMomoConfig(updatedCfg || null, sellerId),
        webhook_url: buildWebhookUrl(request, sellerId),
        eligibility: evaluateSellerMomoEligibility({
          momoConfig: updatedCfg || null,
          marketplaceConfig: mConfig,
        }),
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu cấu hình MoMo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
