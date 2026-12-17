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
  SellerCryptoConfigRow,
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  getCryptoMinOrderUsd,
  isValidEvmWalletAddress,
  normalizeCryptoProvider,
  normalizeX402Network,
  parseAcceptedCurrencies,
  validateCryptoSpkiPublicKey,
} from '../../../services/seller_crypto_service';
import { activateDormantSellerClockIfNeeded, enforceSellerNotExpired } from '../../../services/seller_lifecycle_service';
import { logAdminAudit } from '../../../services/d1_service';
import { invalidateSellerPaymentCountryCache } from '../../../services/payment_country_service';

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
  return `${origin}/api/webhooks/crypto/seller/${encodeURIComponent(sellerId)}`;
}

function serializeCryptoConfig(
  cfg: SellerCryptoConfigRow | null,
  sellerId: string,
  canViewWallet = true
): Record<string, any> {
  return {
    seller_id: sellerId,
    shop_id: cfg?.shop_id || sellerId,
    provider: normalizeCryptoProvider(cfg?.provider),
    merchant_id: cfg?.merchant_id || '',
    api_key_prefix: cfg?.api_key_prefix || null,
    ipn_secret_prefix: cfg?.ipn_secret_prefix || null,
    public_key_prefix: cfg?.public_key_prefix || null,
    has_api_key: Boolean(cfg?.api_key_encrypted),
    has_ipn_secret: Boolean(cfg?.ipn_secret_encrypted),
    has_public_key: Boolean(cfg?.public_key_encrypted),
    x402_wallet_address: cfg?.x402_wallet_address || null,
    x402_network: normalizeX402Network(cfg?.x402_network),
    accepted_currencies: parseAcceptedCurrencies(cfg?.accepted_currencies),
    settlement_currency: cfg?.settlement_currency || 'USD',
    min_order_usd: getCryptoMinOrderUsd(cfg),
    underpaid_tolerance_pct: Math.min(0.5, Math.max(0, Number(cfg?.underpaid_tolerance_pct ?? 0))),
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
 * GET /api/seller/crypto
 * Returns Crypto Gateway configuration (NOWPayments / OxaPay / Binance Pay, secrets masked) for the Store Owner.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerCryptoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Store authentication required.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const [cfg, mConfig, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerCryptoConfigRow>(),
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);

    const eligibility = evaluateSellerCryptoEligibility({
      cryptoConfig: cfg || null,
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
        config: serializeCryptoConfig(cfg || null, sellerId, canViewWallet),
        webhook_url: buildWebhookUrl(request, sellerId),
        eligibility,
        direct_crypto_global_enabled: mConfig.direct_crypto_global_enabled !== false,
        crypto_estimated_fee_pct: Number(mConfig.crypto_estimated_fee_pct ?? 0.5),
        fx_rates: fxRates,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load store Crypto configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/seller/crypto
 * Store Owner updates Provider, API Key, IPN Secret, and Binance Public Key (AES-256-GCM Fail-Closed),
 * accepted coin list, and activates DORMANT -> TRIAL on the first valid save.
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerCryptoSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(storeAuth.code ? { code: storeAuth.code } : {}),
          error: storeAuth.error || 'Only the store owner can configure the Crypto gateway.',
        }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    if (storeAuth.authType === 'STORE_API_KEY' && request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Changing Crypto gateway settings requires an interactive web login session.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (storeAuth.authSource === 'USER_API_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'USER_API_KEY_FORBIDDEN',
          error: 'Personal API keys are not permitted to modify Crypto payment gateway settings. Please use the web portal.',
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
          gateway: 'CRYPTO',
          fraud_banned: isFraudBanned ? 1 : 0,
          risk_tier: riskTier || null,
        },
      });
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_PAYOUT_RISK_BLOCKED',
          error: 'Store is risk-blocked or fraud-banned and cannot modify Crypto gateway settings.',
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
          error: expCheck.error || 'Store subscription has expired. Please renew to configure the Crypto gateway.',
          error_en: expCheck.error_en,
        }),
        { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }
    if (storeAuth.seller.status === 'SUSPENDED' || storeAuth.seller.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Store is suspended or rejected.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const nowIso = new Date().toISOString();
    const existing = await env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerCryptoConfigRow>();

    const prevProvider = existing ? normalizeCryptoProvider(existing.provider) : null;
    const provider =
      body.provider !== undefined
        ? normalizeCryptoProvider(body.provider)
        : prevProvider || 'NOWPAYMENTS';
    const switchedProvider = Boolean(prevProvider && prevProvider !== provider);
    const merchantId =
      body.merchant_id !== undefined
        ? String(body.merchant_id || '').trim().slice(0, 128)
        : String(existing?.merchant_id || '').trim();
    const acceptedList =
      body.accepted_currencies !== undefined
        ? parseAcceptedCurrencies(body.accepted_currencies)
        : parseAcceptedCurrencies(existing?.accepted_currencies);
    const acceptedCurrenciesCsv = acceptedList.join(',');
    const settlementCurrency =
      body.settlement_currency !== undefined
        ? String(body.settlement_currency || 'USD').toUpperCase().trim() === 'USDT'
          ? 'USDT'
          : 'USD'
        : existing?.settlement_currency || 'USD';
    const minOrderUsd =
      body.min_order_usd !== undefined && Number.isFinite(Number(body.min_order_usd))
        ? Math.min(1000, Math.max(1, Math.round(Number(body.min_order_usd) * 100) / 100))
        : getCryptoMinOrderUsd(existing);
    const underpaidTolerancePct =
      body.underpaid_tolerance_pct !== undefined && Number.isFinite(Number(body.underpaid_tolerance_pct))
        ? Math.min(0.5, Math.max(0, Math.round(Number(body.underpaid_tolerance_pct) * 100) / 100))
        : Math.min(0.5, Math.max(0, Number(existing?.underpaid_tolerance_pct ?? 0)));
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

    let apiKeyEncrypted = switchedProvider ? null : existing?.api_key_encrypted || null;
    let apiKeyPrefix = switchedProvider ? null : existing?.api_key_prefix || null;
    let ipnSecretEncrypted = switchedProvider ? null : existing?.ipn_secret_encrypted || null;
    let ipnSecretPrefix = switchedProvider ? null : existing?.ipn_secret_prefix || null;
    let publicKeyEncrypted = switchedProvider ? null : existing?.public_key_encrypted || null;
    let publicKeyPrefix = switchedProvider ? null : existing?.public_key_prefix || null;
    let x402WalletAddress: string | null =
      provider === 'X402_DIRECT'
        ? body.x402_wallet_address !== undefined
          ? String(body.x402_wallet_address || '').trim() || null
          : existing?.x402_wallet_address || null
        : null;
    let x402Network: string | null =
      provider === 'X402_DIRECT'
        ? body.x402_network !== undefined
          ? normalizeX402Network(body.x402_network)
          : normalizeX402Network(existing?.x402_network)
        : null;
    let credentialsChanged = switchedProvider;

    if (provider === 'X402_DIRECT') {
      // Clear previous provider secrets when switching to X402_DIRECT (ISSUE-426)
      apiKeyEncrypted = null;
      apiKeyPrefix = null;
      ipnSecretEncrypted = null;
      ipnSecretPrefix = null;
      publicKeyEncrypted = null;
      publicKeyPrefix = null;
      if (x402WalletAddress && !isValidEvmWalletAddress(x402WalletAddress)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_X402_WALLET',
            error: 'Invalid X402_DIRECT EVM wallet address (expected 0x followed by 40 hex characters).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (body.x402_network !== undefined && body.x402_network !== '' && !x402Network) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_X402_NETWORK',
            error: 'X402_DIRECT network only supports BASE_USDC, ARB_USDC, or BSC_USDT.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (
        x402WalletAddress !== (existing?.x402_wallet_address || null) ||
        x402Network !== normalizeX402Network(existing?.x402_network)
      ) {
        credentialsChanged = true;
      }
    }

    const rawApiKey = provider === 'X402_DIRECT' ? '' : typeof body.api_key === 'string' ? body.api_key.trim() : '';
    const rawIpnSecret = provider === 'X402_DIRECT' ? '' : typeof body.ipn_secret === 'string' ? body.ipn_secret.trim() : '';
    const rawPublicKey = provider === 'X402_DIRECT' ? '' : typeof body.public_key === 'string' ? body.public_key.trim() : '';

    if (rawApiKey) {
      if (rawApiKey.length < 6) {
        return new Response(
          JSON.stringify({ success: false, error: 'Crypto API Key is too short (minimum 6 characters).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      apiKeyEncrypted = await encryptGatewaySecret(rawApiKey, env.MARKETPLACE_CODE_KEY);
      apiKeyPrefix = maskSecretPrefix(rawApiKey);
      credentialsChanged = true;
    }

    if (rawIpnSecret) {
      if (rawIpnSecret.length < 6) {
        return new Response(
          JSON.stringify({ success: false, error: 'IPN Secret / API Secret is too short (minimum 6 characters).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      ipnSecretEncrypted = await encryptGatewaySecret(rawIpnSecret, env.MARKETPLACE_CODE_KEY);
      ipnSecretPrefix = maskSecretPrefix(rawIpnSecret);
      credentialsChanged = true;
    }

    if (rawPublicKey) {
      const normalizedPem = await validateCryptoSpkiPublicKey(rawPublicKey);
      publicKeyEncrypted = await encryptGatewaySecret(normalizedPem, env.MARKETPLACE_CODE_KEY);
      publicKeyPrefix = maskSecretPrefix(normalizedPem.replace(/-----BEGIN PUBLIC KEY-----|\s+/g, ''));
      credentialsChanged = true;
    }

    if (isActive) {
      if (provider === 'X402_DIRECT') {
        if (!x402WalletAddress || !isValidEvmWalletAddress(x402WalletAddress) || !x402Network) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'X402_INCOMPLETE_CONFIG',
              error: 'Please enter an EVM wallet (0x...) and select BASE_USDC / ARB_USDC / BSC_USDT before enabling X402_DIRECT.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      } else {
        if (!apiKeyEncrypted) {
          return new Response(
            JSON.stringify({ success: false, error: 'Please enter an API Key before enabling the Crypto gateway.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        if (provider === 'NOWPAYMENTS' && !ipnSecretEncrypted) {
          return new Response(
            JSON.stringify({ success: false, error: 'NOWPayments requires an IPN Secret Key before activation.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        if (provider === 'BINANCE_PAY' && (!ipnSecretEncrypted || !publicKeyEncrypted)) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Binance Pay requires API Key, API Secret, and Binance Public Key (SPKI PEM).',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }
    }

    const connectionVerified =
      provider === 'X402_DIRECT'
        ? x402WalletAddress && x402Network
          ? 1
          : 0
        : credentialsChanged || (existing && provider !== normalizeCryptoProvider(existing.provider))
          ? 0
          : Number(existing?.connection_verified || 0);

    await env.DB.prepare(`
      INSERT INTO seller_crypto_config (
        seller_id, shop_id, provider, merchant_id,
        api_key_encrypted, api_key_prefix,
        ipn_secret_encrypted, ipn_secret_prefix,
        public_key_encrypted, public_key_prefix,
        accepted_currencies, settlement_currency,
        min_order_usd, underpaid_tolerance_pct,
        environment, is_active, connection_verified,
        x402_wallet_address, x402_network,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        provider = excluded.provider,
        merchant_id = excluded.merchant_id,
        api_key_encrypted = excluded.api_key_encrypted,
        api_key_prefix = excluded.api_key_prefix,
        ipn_secret_encrypted = excluded.ipn_secret_encrypted,
        ipn_secret_prefix = excluded.ipn_secret_prefix,
        public_key_encrypted = excluded.public_key_encrypted,
        public_key_prefix = excluded.public_key_prefix,
        accepted_currencies = excluded.accepted_currencies,
        settlement_currency = excluded.settlement_currency,
        min_order_usd = excluded.min_order_usd,
        underpaid_tolerance_pct = excluded.underpaid_tolerance_pct,
        environment = excluded.environment,
        is_active = excluded.is_active,
        connection_verified = ?,
        x402_wallet_address = excluded.x402_wallet_address,
        x402_network = excluded.x402_network,
        updated_at = excluded.updated_at
    `)
      .bind(
        sellerId,
        sellerId,
        provider,
        merchantId,
        apiKeyEncrypted,
        apiKeyPrefix,
        ipnSecretEncrypted,
        ipnSecretPrefix,
        publicKeyEncrypted,
        publicKeyPrefix,
        acceptedCurrenciesCsv,
        settlementCurrency,
        minOrderUsd,
        underpaidTolerancePct,
        environment,
        isActive ? 1 : 0,
        connectionVerified,
        x402WalletAddress,
        x402Network,
        nowIso,
        nowIso,
        connectionVerified
      )
      .run();

    const hasValidCreds =
      provider === 'X402_DIRECT'
        ? Boolean(x402WalletAddress && x402Network)
        : Boolean(apiKeyEncrypted) &&
          (provider === 'OXAPAY' ||
            (provider === 'NOWPAYMENTS' && Boolean(ipnSecretEncrypted)) ||
            (provider === 'BINANCE_PAY' && Boolean(ipnSecretEncrypted && publicKeyEncrypted)));
    if (isActive || hasValidCreds) {
      await activateDormantSellerClockIfNeeded(env.DB, sellerId, 'payment_setup').catch(() => {});
    }

    await invalidateSellerPaymentCountryCache(context, request, env, storeAuth.seller.slug);

    await logAdminAudit(env.DB, {
      actorName: storeAuth.member?.username || storeAuth.member?.email || storeAuth.seller.name,
      actorEmail: storeAuth.member?.email || '',
      action: 'SELLER_PAYOUT_GATEWAY_UPDATED',
      targetId: sellerId,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'cloudflare-edge',
      details: { gateway: 'CRYPTO', provider, environment, is_active: isActive },
    });

    const [updatedCfg, mConfig, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerCryptoConfigRow>(),
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Crypto gateway configuration saved for the store.',
        config: serializeCryptoConfig(updatedCfg || null, sellerId, true),
        webhook_url: buildWebhookUrl(request, sellerId),
        eligibility: evaluateSellerCryptoEligibility({
          cryptoConfig: updatedCfg || null,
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to save Crypto configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
