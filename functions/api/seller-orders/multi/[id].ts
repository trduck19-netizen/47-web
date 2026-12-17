import { checkAndExpireSellerOrdersD1 } from '../../../services/d1_service';
import { generateVietQrPayload, getMarketplaceConfig, readPlatformWalletEnabledStrict } from '../../../services/marketplace_service';
import { authenticateCaller, authenticateAdmin } from '../../../services/auth_service';
import { ensureSellerSepaySchema, SellerSepayConfigRow } from '../../../services/seller_sepay_service';
import {
  ensureSellerMomoSchema,
  evaluateSellerMomoEligibility,
  SellerMomoConfigRow,
} from '../../../services/seller_momo_service';
import {
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  getCryptoMinOrderUsd,
  parseAcceptedCurrencies,
  SellerCryptoConfigRow,
} from '../../../services/seller_crypto_service';
import {
  ensureSellerAlipaySchema,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
  SellerAlipayConfigRow,
} from '../../../services/seller_alipay_service';
import { getFxRates } from '../../../services/fx_rate_service';
import { AffiliateSettlementMode } from '../../../services/seller_affiliate_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const orderId = String(params.id || '').trim();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database is not ready.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    if (!orderId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing multi-store order ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await ensureSellerSepaySchema(env.DB);
    await ensureSellerMomoSchema(env.DB);
    await ensureSellerCryptoSchema(env.DB);
    await ensureSellerAlipaySchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

    const parentOrder = await env.DB.prepare(`
      SELECT * FROM seller_parent_orders
      WHERE (id = ? OR parent_order_code = ?) AND deleted_at IS NULL
      LIMIT 1
    `)
      .bind(orderId, orderId)
      .first<any>();

    if (!parentOrder) {
      return new Response(
        JSON.stringify({ success: false, error: 'Multi-store order not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    // Verify order ownership
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const callerAuth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    const adminAuth = await authenticateAdmin(env.DB, token, env);
    const isAdmin = adminAuth.authenticated;
    const currentMemberId = callerAuth.member?.id;

    if (!isAdmin && (!currentMemberId || currentMemberId !== parentOrder.buyer_member_id)) {
      return new Response(
        JSON.stringify({ success: false, error: 'You do not have permission to view this order.' }),
        { status: currentMemberId ? 403 : 401, headers: CORS_HEADERS }
      );
    }

    const childOrdersRes = await env.DB.prepare(`
      SELECT so.*, s.name as seller_name, s.avatar_url as seller_avatar,
             s_payee.name as payee_seller_name
      FROM seller_orders so
      LEFT JOIN sellers s ON so.seller_id = s.id
      LEFT JOIN sellers s_payee ON COALESCE(so.gateway_payee_seller_id, so.seller_id) = s_payee.id
      WHERE so.parent_order_id = ? AND so.deleted_at IS NULL
      ORDER BY so.created_at ASC
    `)
      .bind(parentOrder.id)
      .all<any>();

    const rawChildren = childOrdersRes?.results || [];
    const payeeSellerIds: string[] = Array.from(
      new Set<string>(rawChildren.map((c: any) => String(c.gateway_payee_seller_id || c.seller_id)).filter(Boolean))
    );
    const [mConfig, walletGate, fxRates] = await Promise.all([
      getMarketplaceConfig(env.DB),
      readPlatformWalletEnabledStrict(env.DB),
      getFxRates(env.DB),
    ]);
    const walletEnabled = walletGate.enabled;
    const sepayMap = new Map<string, SellerSepayConfigRow>();
    const momoMap = new Map<string, SellerMomoConfigRow>();
    const cryptoMap = new Map<string, SellerCryptoConfigRow>();
    const alipayMap = new Map<string, SellerAlipayConfigRow>();
    for (const pId of payeeSellerIds) {
      const [cfg, mCfg, cCfg, aCfg] = await Promise.all([
        env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
          .bind(pId)
          .first<SellerSepayConfigRow>(),
        env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
          .bind(pId)
          .first<SellerMomoConfigRow>(),
        env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
          .bind(pId)
          .first<SellerCryptoConfigRow>()
          .catch(() => null),
        env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
          .bind(pId)
          .first<SellerAlipayConfigRow>()
          .catch(() => null),
      ]);
      if (cfg) sepayMap.set(pId, cfg);
      if (mCfg) momoMap.set(pId, mCfg);
      if (cCfg) cryptoMap.set(pId, cCfg);
      if (aCfg) alipayMap.set(pId, aCfg);
    }

    const hasPlatformVoucher = Boolean(parentOrder.platform_voucher_code) || Number(parentOrder.platform_discount_core || 0) > 0;

    // Group by payeeSellerId (COALESCE(gateway_payee_seller_id, seller_id)) to reconstruct VietQR, MoMo, Crypto & Alipay payloads accurately
    const shopGroupsMap = new Map<string, any>();
    for (const co of rawChildren) {
      const payeeSellerId = String(co.gateway_payee_seller_id || co.seller_id);
      const payeeSellerName = String(co.payee_seller_name || co.seller_name || '');
      const isDirectAff =
        Number(co.is_affiliate_order || 0) === 1 &&
        (co.affiliate_settlement_mode === 'SUPPLIER_DIRECT' ||
          co.affiliate_settlement_mode === 'RESELLER_DIRECT' ||
          !walletEnabled);
      const directMode = (co.affiliate_settlement_mode || null) as AffiliateSettlementMode | null;

      const cfg = sepayMap.get(payeeSellerId);
      const mCfg = momoMap.get(payeeSellerId) || null;
      const cCfg = cryptoMap.get(payeeSellerId) || null;
      const aCfg = alipayMap.get(payeeSellerId) || null;
      const isDirectQr =
        co.payment_channel === 'DIRECT_SEPAY' &&
        Boolean(co.shop_qr_group_code) &&
        Boolean(cfg && Number(cfg.is_enabled) === 1 && Number(cfg.admin_locked) !== 1 && cfg.account_number);
      const momoElig = hasPlatformVoucher
        ? { eligible: false, reason: 'Orders with a Platform Voucher can only be paid via Core Wallet.' }
        : evaluateSellerMomoEligibility({
            momoConfig: mCfg,
            marketplaceConfig: mConfig,
            isAffiliate: Number(co.is_affiliate_order || 0) === 1,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: directMode,
          });
      const cryptoElig = hasPlatformVoucher
        ? { eligible: false, reason: 'Orders with a Platform Voucher can only be paid via Core Wallet.' }
        : evaluateSellerCryptoEligibility({
            cryptoConfig: cCfg,
            marketplaceConfig: mConfig,
            isAffiliate: Number(co.is_affiliate_order || 0) === 1,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: directMode,
          });
      const alipayElig = hasPlatformVoucher
        ? { eligible: false, reason: 'Orders with a Platform Voucher can only be paid via Core Wallet.' }
        : evaluateSellerAlipayEligibility({
            alipayConfig: aCfg,
            marketplaceConfig: mConfig,
            isAffiliate: Number(co.is_affiliate_order || 0) === 1,
            skipCoreWholesaleCheck: isDirectAff,
            directSettlementMode: directMode,
          });

      const cryptoMinUsd = getCryptoMinOrderUsd(cCfg);
      const cryptoMinVnd = Math.ceil(cryptoMinUsd * fxRates.vnd_per_usd);
      const alipayMode = aCfg ? normalizeAlipayProviderMode(aCfg.provider_mode) : 'STRIPE_ALIPAY';
      const alipayCurrency = aCfg
        ? normalizeAlipaySettlementCurrency(aCfg.settlement_currency, alipayMode)
        : 'CNY';
      const alipayMinCny = 1;
      const alipayMinVnd =
        alipayCurrency === 'USD'
          ? Math.ceil(1 * fxRates.vnd_per_usd)
          : Math.ceil(alipayMinCny * fxRates.vnd_per_cny);

      if (!shopGroupsMap.has(payeeSellerId)) {
        const prefix = cfg?.payment_prefix || 'SHP';
        shopGroupsMap.set(payeeSellerId, {
          seller_id: co.seller_id,
          seller_name: co.seller_name,
          display_seller_name: co.seller_name,
          payee_seller_id: payeeSellerId,
          payee_seller_name: payeeSellerName,
          affiliate_settlement_mode: co.affiliate_settlement_mode || null,
          _displayNames: new Set<string>(co.seller_name ? [String(co.seller_name)] : []),
          shop_qr_group_code:
            isDirectQr || momoElig.eligible || cryptoElig.eligible || alipayElig.eligible
              ? co.shop_qr_group_code
              : null,
          total_amount: 0,
          qr_allowed: isDirectQr,
          momo_allowed: momoElig.eligible,
          momo_ineligible_reason: momoElig.reason || null,
          crypto_allowed: cryptoElig.eligible,
          crypto_ineligible_reason: cryptoElig.reason || null,
          alipay_allowed: alipayElig.eligible,
          alipay_ineligible_reason: alipayElig.reason || null,
          crypto_min_usd: cryptoMinUsd,
          alipay_min_cny: alipayMinCny,
          crypto_min_vnd: cryptoMinVnd,
          alipay_min_vnd: alipayMinVnd,
          crypto_accepted_currencies: cCfg ? parseAcceptedCurrencies(cCfg.accepted_currencies) : [],
          alipay_settlement_currency: alipayCurrency,
          fx_rates: fxRates,
          available_gateways: {
            core: walletEnabled,
            sepay: isDirectQr,
            momo: momoElig.eligible,
            crypto: cryptoElig.eligible,
            alipay: alipayElig.eligible,
          },
          bank_name: isDirectQr ? cfg?.bank_name || '' : '',
          account_number: isDirectQr ? cfg?.account_number || '' : '',
          bank_account: isDirectQr ? cfg?.account_holder || '' : '',
          qr_content: isDirectQr ? `${prefix} ${co.shop_qr_group_code}` : null,
          qr_payload: null as string | null,
          has_api_token: Boolean(cfg?.api_token_encrypted),
          status: co.status,
          order_ids: [] as string[],
        });
      }
      const grp = shopGroupsMap.get(payeeSellerId);
      if (co.seller_name) grp._displayNames.add(String(co.seller_name));
      grp.display_seller_name = Array.from(grp._displayNames).join(' + ') || grp.seller_name;
      if (!grp.affiliate_settlement_mode && co.affiliate_settlement_mode) {
        grp.affiliate_settlement_mode = co.affiliate_settlement_mode;
      }
      grp.total_amount += Number(co.price_core) || 0;
      grp.order_ids.push(co.id);
      if (co.status === 'PENDING_PAYMENT') {
        grp.status = 'PENDING_PAYMENT';
      }
    }

    for (const grp of shopGroupsMap.values()) {
      delete grp._displayNames;
      if (grp.qr_allowed && grp.bank_name && grp.account_number && grp.qr_content) {
        grp.qr_payload = generateVietQrPayload({
          bankName: grp.bank_name,
          accountNumber: grp.account_number,
          amount: grp.total_amount,
          content: grp.qr_content,
        });
      }
    }

    const childOrders = rawChildren.map((co: any) => {
      const payeeSellerId = String(co.gateway_payee_seller_id || co.seller_id);
      const grp = shopGroupsMap.get(payeeSellerId);
      let variantShippingFee = 0;
      if (co.selected_variant_json && typeof co.selected_variant_json === 'string') {
        try {
          const parsedVar = JSON.parse(co.selected_variant_json);
          variantShippingFee = Math.max(0, Math.round(Number(parsedVar?.shipping_fee || 0)));
        } catch {}
      }
      return {
        id: co.id,
        child_order_id: co.id,
        order_code: co.order_code,
        seller_id: co.seller_id,
        seller_name: co.seller_name,
        seller_avatar: co.seller_avatar,
        payee_seller_id: payeeSellerId,
        payee_seller_name: String(co.payee_seller_name || co.seller_name || ''),
        gateway_payee_seller_id: co.gateway_payee_seller_id || null,
        affiliate_settlement_mode: co.affiliate_settlement_mode || null,
        affiliate_partnership_id: co.affiliate_partnership_id || null,
        affiliate_credit_reserved_vnd: Number(co.affiliate_credit_reserved_vnd || 0),
        product_id: co.product_id,
        product_name: co.product_name,
        product_type: co.product_type || 'digital',
        price_core: co.price_core,
        shipping_fee: (co.product_type || 'digital') === 'physical' ? variantShippingFee : 0,
        shipping_carrier: co.shipping_carrier || null,
        shipping_address: co.shipping_address || null,
        tracking_code: co.tracking_code || null,
        status: co.status,
        payment_method: co.payment_method,
        payment_channel: co.payment_channel || 'CORE',
        shop_qr_group_code: co.shop_qr_group_code || null,
        delivered_code:
          co.status === 'PAID' || co.status === 'COMPLETED' || co.status === 'DELIVERED'
            ? co.delivered_code
            : null,
        pending_manual_code: Boolean(co.pending_manual_code),
        expires_at: co.expires_at,
        qr_allowed: Boolean(grp?.qr_allowed),
        momo_allowed: Boolean(grp?.momo_allowed),
        crypto_allowed: Boolean(grp?.crypto_allowed),
        crypto_ineligible_reason: grp?.crypto_ineligible_reason || null,
        alipay_allowed: Boolean(grp?.alipay_allowed),
        alipay_ineligible_reason: grp?.alipay_ineligible_reason || null,
        qr_payload: grp?.qr_payload || null,
        qr_content: grp?.qr_content || null,
        bank_name: grp?.bank_name || '',
        account_number: grp?.account_number || '',
        bank_account: grp?.bank_account || '',
        has_api_token: Boolean(grp?.has_api_token),
      };
    });

    const expiresMs = parentOrder.expires_at ? new Date(parentOrder.expires_at).getTime() : 0;
    const secondsLeft = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));

    return new Response(
      JSON.stringify({
        success: true,
        parent_order: {
          ...parentOrder,
          seconds_left: secondsLeft,
        },
        shop_groups: Array.from(shopGroupsMap.values()),
        child_orders: childOrders,
        fx_rates: fxRates,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[getSellerMultiOrder error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to look up multi-store order.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
