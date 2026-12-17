import { checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import { convertVndToMinorUnits, formatMinorUnits, getFxRates } from '../../../../services/fx_rate_service';
import {
  type SellerQrGatewayRow,
  createOrReuseUniversalQrIntent,
} from '../../../../services/seller_universal_qr_service';
import {
  assertAffiliateOperational,
  generateVietQrPayload,
  getMarketplaceConfig,
  readPlatformWalletEnabledStrict,
} from '../../../../services/marketplace_service';
import { AffiliateSettlementMode } from '../../../../services/seller_affiliate_service';
import { verifyMemberAuth } from '../../../../services/mission_service';
import { enforceUserApiPaymentGuard } from '../../../../services/user_ai_api_service';
import { SellerGatewayConfigError } from '../../../../services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  createMomoPaymentSession,
  ensureSellerMomoSchema,
  evaluateSellerMomoEligibility,
} from '../../../../services/seller_momo_service';
import {
  SellerCryptoConfigRow,
  createCryptoPaymentSession,
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  getCryptoMinOrderUsd,
  normalizeCryptoProvider,
  parseAcceptedCurrencies,
} from '../../../../services/seller_crypto_service';
import {
  SellerAlipayConfigRow,
  createAlipayPaymentSession,
  ensureSellerAlipaySchema,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
} from '../../../../services/seller_alipay_service';
import {
  SellerSepayConfigRow,
  ensureSellerSepaySchema,
  evaluateSellerQrEligibility,
  generateShopQrGroupCode,
} from '../../../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/seller-orders/multi/:id/gateway-init
 * Initialize a direct payment gateway session per Store (Wave 1: MOMO).
 * - Strictly blocked if the order uses a Platform Voucher (only up to 1 Shop Voucher is supported).
 * - When MoMo is unreachable or locked, return `fallback_methods` (`CORE`, `QR_SEPAY`) so the buyer is never stuck.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const orderId = String(params?.id || '').trim();

  let walletEnabled = false;
  try {
    if (!orderId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing order ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    walletEnabled = (await readPlatformWalletEnabledStrict(env.DB)).enabled;
    await ensureSellerSepaySchema(env.DB);
    await ensureSellerMomoSchema(env.DB);
    await ensureSellerCryptoSchema(env.DB);
    await ensureSellerAlipaySchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to continue checkout.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const depositGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_deposit',
      endpoint: '/api/seller-orders/multi/gateway-init',
    });
    if (!depositGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: depositGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: depositGuard.error,
        }),
        { status: depositGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const parentOrder = await env.DB.prepare(
      'SELECT * FROM seller_parent_orders WHERE (id = ? OR parent_order_code = ?) AND deleted_at IS NULL LIMIT 1'
    )
      .bind(orderId, orderId)
      .first<any>();

    if (!parentOrder) {
      return new Response(
        JSON.stringify({ success: false, error: 'Order not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.buyer_member_id !== auth.member.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'You do not have permission to initialize payment for this order.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_PAYMENT_IN_PROGRESS',
          error: 'This order is currently being paid via Core Wallet; another payment gateway cannot be opened simultaneously.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'EXPIRED' || (parentOrder.expires_at && new Date(parentOrder.expires_at).getTime() <= Date.now())) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_EXPIRED',
          error: 'The 15-minute reservation window has expired. Please create a new order.',
        }),
        { status: 410, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.platform_voucher_code || Number(parentOrder.platform_discount_core || 0) > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'DIRECT_GATEWAY_PLATFORM_VOUCHER_NOT_ALLOWED',
          error: 'Direct store payment gateways only support Shop Vouchers and cannot be combined with a Platform Voucher. Please use Core Wallet.',
          fallback_methods: walletEnabled ? ['CORE'] : [],
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const rawGateway = String(body.gateway || 'MOMO').toUpperCase().trim();
    const isX402Requested =
      rawGateway === 'X402_DIRECT' ||
      rawGateway === 'X402' ||
      String(request.headers.get('X-Payment-Protocol') || '').toLowerCase() === 'x402';
    const gateway = rawGateway === 'QR_SEPAY' ? 'SEPAY_QR' : isX402Requested ? 'CRYPTO' : rawGateway;
    const targetSellerId = String(body.seller_id || '').trim();
    const requestedPayCurrency = typeof body.pay_currency === 'string' ? body.pay_currency.toUpperCase().trim() : '';

    if ((gateway === 'WALLET' || gateway === 'CORE') && !walletEnabled) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PLATFORM_WALLET_DISABLED',
          error: 'The platform wallet is currently disabled.',
          error_en: 'Platform wallet is currently disabled.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    if (
      gateway !== 'SEPAY_QR' &&
      gateway !== 'MOMO' &&
      gateway !== 'CRYPTO' &&
      gateway !== 'ALIPAY' &&
      gateway !== 'UNIVERSAL_QR'
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'UNSUPPORTED_GATEWAY',
          error: `Payment gateway "${rawGateway}" is not supported (supported: SEPAY_QR, MOMO, CRYPTO, ALIPAY, UNIVERSAL_QR).`,
          fallback_methods: walletEnabled ? ['CORE', 'QR_SEPAY'] : ['QR_SEPAY'],
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const pendingRes = await env.DB.prepare(`
      SELECT so.*,
             s.name AS seller_name,
             s.owner_member_id,
             s_payee.name AS payee_seller_name,
             s_payee.owner_member_id AS payee_owner_member_id
      FROM seller_orders so
      LEFT JOIN sellers s ON s.id = so.seller_id
      LEFT JOIN sellers s_payee ON COALESCE(so.gateway_payee_seller_id, so.seller_id) = s_payee.id
      WHERE so.parent_order_id = ?
        AND so.status = 'PENDING_PAYMENT'
        AND so.deleted_at IS NULL
        ${targetSellerId ? 'AND COALESCE(so.gateway_payee_seller_id, so.seller_id) = ?' : ''}
      ORDER BY so.created_at ASC
    `)
      .bind(...(targetSellerId ? [parentOrder.id, targetSellerId] : [parentOrder.id]))
      .all<any>();

    const pendingChildren = pendingRes?.results || [];
    if (pendingChildren.length === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'NO_PENDING_SHOP_ITEMS',
          error: 'This order group has already been paid or has no remaining pending items.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const distinctPayees: string[] = Array.from(
      new Set<string>(pendingChildren.map((c: any) => String(c.gateway_payee_seller_id || c.seller_id)))
    );
    if (distinctPayees.length > 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_ID_REQUIRED',
          error: 'This order has multiple payees; please specify seller_id for the group you want to pay.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const sellerId = distinctPayees[0];
    const [momoCfg, cryptoCfg, alipayCfg, sepayCfg, mConfig, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerMomoConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerCryptoConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerAlipayConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerSepayConfigRow>()
        .catch(() => null),
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);

    const affiliateReservesToAdd: Array<{ childId: string; addReserve: number; totalReserve: number }> = [];
    let missingWholesaleTotal = 0;
    let hasAffiliateChildren = false;
    let directSettlementMode: AffiliateSettlementMode | null = null;
    for (const c of pendingChildren) {
      if (Number(c.is_affiliate_order || 0) === 1) {
        hasAffiliateChildren = true;
        if (c.affiliate_settlement_mode === 'SUPPLIER_DIRECT' || c.affiliate_settlement_mode === 'RESELLER_DIRECT') {
          directSettlementMode = c.affiliate_settlement_mode;
        }
      }
    }

    if (hasAffiliateChildren) {
      const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
      if (!affOp.allowed) {
        return affOp.response;
      }
    }

    const isDirectAffiliateMode = hasAffiliateChildren && (!walletEnabled || Boolean(directSettlementMode));
    if (hasAffiliateChildren && !isDirectAffiliateMode) {
      for (const c of pendingChildren) {
        if (Number(c.is_affiliate_order || 0) === 1) {
          let needed = 0;
          if (c.affiliate_breakdown) {
            try {
              const parsedSplit = JSON.parse(String(c.affiliate_breakdown));
              needed = Math.max(0, Math.round(Number(parsedSplit?.supplierPayout ?? parsedSplit?.supplierPayoutVnd ?? 0)));
            } catch {}
          }
          const alreadyReserved = Math.max(0, Math.round(Number(c.affiliate_wholesale_reserved_core || 0)));
          const delta = Math.max(0, needed - alreadyReserved);
          if (delta > 0) {
            missingWholesaleTotal += delta;
            affiliateReservesToAdd.push({
              childId: String(c.id),
              addReserve: delta,
              totalReserve: alreadyReserved + delta,
            });
          }
        }
      }
    }

    const sellerOwnerMemberId = String(
      pendingChildren[0]?.payee_owner_member_id || pendingChildren[0]?.owner_member_id || ''
    ).trim();
    const ownerRow =
      hasAffiliateChildren && !isDirectAffiliateMode && missingWholesaleTotal > 0 && sellerOwnerMemberId
        ? await env.DB.prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
            .bind(sellerOwnerMemberId)
            .first<{ balance?: number }>()
        : null;
    const resellerOwnerBalance = Number(ownerRow?.balance || 0);

    const fallbackMethods: Array<'CORE' | 'QR_SEPAY' | 'MOMO' | 'CRYPTO' | 'ALIPAY'> = walletEnabled ? ['CORE'] : [];
    const qrElig = evaluateSellerQrEligibility({
      sepayConfig: sepayCfg || null,
      marketplaceConfig: mConfig,
      isAffiliate: hasAffiliateChildren,
      wholesaleNeededCore: isDirectAffiliateMode ? 0 : missingWholesaleTotal,
      sellerOwnerCoreBalance: isDirectAffiliateMode ? 0 : resellerOwnerBalance,
      skipCoreWholesaleCheck: isDirectAffiliateMode,
      directSettlementMode,
    });
    if (gateway !== 'SEPAY_QR' && qrElig.eligible) {
      fallbackMethods.push('QR_SEPAY');
    }

    const momoElig = evaluateSellerMomoEligibility({
      momoConfig: momoCfg || null,
      marketplaceConfig: mConfig,
      isAffiliate: hasAffiliateChildren,
      wholesaleNeededCore: isDirectAffiliateMode ? 0 : missingWholesaleTotal,
      sellerOwnerCoreBalance: isDirectAffiliateMode ? 0 : resellerOwnerBalance,
      skipCoreWholesaleCheck: isDirectAffiliateMode,
      directSettlementMode,
    });
    const cryptoElig = evaluateSellerCryptoEligibility({
      cryptoConfig: cryptoCfg || null,
      marketplaceConfig: mConfig,
      isAffiliate: hasAffiliateChildren,
      wholesaleNeededCore: isDirectAffiliateMode ? 0 : missingWholesaleTotal,
      sellerOwnerCoreBalance: isDirectAffiliateMode ? 0 : resellerOwnerBalance,
      skipCoreWholesaleCheck: isDirectAffiliateMode,
      directSettlementMode,
    });
    const alipayElig = evaluateSellerAlipayEligibility({
      alipayConfig: alipayCfg || null,
      marketplaceConfig: mConfig,
      isAffiliate: hasAffiliateChildren,
      wholesaleNeededCore: isDirectAffiliateMode ? 0 : missingWholesaleTotal,
      sellerOwnerCoreBalance: isDirectAffiliateMode ? 0 : resellerOwnerBalance,
      skipCoreWholesaleCheck: isDirectAffiliateMode,
      directSettlementMode,
    });
    if (gateway !== 'MOMO' && momoElig.eligible) fallbackMethods.push('MOMO');
    if (gateway !== 'CRYPTO' && cryptoElig.eligible) fallbackMethods.push('CRYPTO');
    if (gateway !== 'ALIPAY' && alipayElig.eligible) fallbackMethods.push('ALIPAY');

    const totalAmountVnd = pendingChildren.reduce(
      (sum: number, c: any) => sum + Math.max(0, Math.round(Number(c.price_core || 0))),
      0
    );

    const nowIso = new Date().toISOString();
    const sessionKey = `${parentOrder.id}:${sellerId}`;

    let chosenPayCurrency = 'USDTTRC20';
    let cryptoProvider = cryptoCfg ? normalizeCryptoProvider(cryptoCfg.provider) : 'NOWPAYMENTS';
    let cryptoFxConv: ReturnType<typeof convertVndToMinorUnits> | null = null;
    let alipayMode = alipayCfg ? normalizeAlipayProviderMode(alipayCfg.provider_mode) : 'STRIPE_ALIPAY';
    let alipayCurrency: 'CNY' | 'USD' = alipayCfg
      ? normalizeAlipaySettlementCurrency(alipayCfg.settlement_currency, alipayMode)
      : 'CNY';
    let alipayFxConv: ReturnType<typeof convertVndToMinorUnits> | null = null;

    if (gateway === 'UNIVERSAL_QR') {
      const requestedGwId = String(body.gateway_id || '').trim();
      const requestedProvider = String(body.provider_code || '').toUpperCase().trim();
      const sellerRow = await env.DB.prepare('SELECT id, status, fraud_banned FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(sellerId)
        .first<{ id: string; status: string; fraud_banned?: number }>();
      const sellerStatus = String(sellerRow?.status || '').toUpperCase();
      if (!sellerRow || Number(sellerRow.fraud_banned || 0) === 1 || (sellerStatus !== 'ACTIVE' && sellerStatus !== 'TRIAL')) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_NOT_ELIGIBLE',
            error: 'This store is not currently eligible to accept Universal QR payments.',
            fallback_methods: fallbackMethods,
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      if (hasAffiliateChildren && !isDirectAffiliateMode && missingWholesaleTotal > resellerOwnerBalance) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_WHOLESALE_INSUFFICIENT',
            error: 'The reseller store has insufficient Core Wallet wholesale deposit balance for this inter-shop order.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      let qrGw: SellerQrGatewayRow | null = null;
      if (requestedGwId) {
        qrGw = await env.DB.prepare(
          'SELECT * FROM seller_qr_gateways WHERE id = ? AND seller_id = ? AND is_enabled = 1 AND admin_locked = 0 LIMIT 1'
        )
          .bind(requestedGwId, sellerId)
          .first<SellerQrGatewayRow>();
      } else if (requestedProvider) {
        qrGw = await env.DB.prepare(
          'SELECT * FROM seller_qr_gateways WHERE seller_id = ? AND provider_code = ? AND is_enabled = 1 AND admin_locked = 0 ORDER BY priority_order ASC LIMIT 1'
        )
          .bind(sellerId, requestedProvider)
          .first<SellerQrGatewayRow>();
      } else {
        qrGw = await env.DB.prepare(
          'SELECT * FROM seller_qr_gateways WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0 ORDER BY priority_order ASC LIMIT 1'
        )
          .bind(sellerId)
          .first<SellerQrGatewayRow>();
      }

      if (!qrGw) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'UNIVERSAL_QR_GATEWAY_NOT_FOUND',
            error: 'No active Universal QR gateway was found for this store.',
            fallback_methods: fallbackMethods,
          }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const uqrExpiryCaps = pendingChildren
        .map((c: any) => (c.expires_at ? Date.parse(String(c.expires_at)) : NaN))
        .filter((ms: number) => Number.isFinite(ms) && ms > Date.now());
      if (parentOrder.expires_at) {
        const pMs = Date.parse(String(parentOrder.expires_at));
        if (Number.isFinite(pMs) && pMs > Date.now()) uqrExpiryCaps.push(pMs);
      }
      const uqrOrderExpiresAtIso =
        uqrExpiryCaps.length > 0
          ? new Date(uqrExpiryCaps.reduce((min: number, cur: number) => Math.min(min, cur), Date.now() + 15 * 60 * 1000)).toISOString()
          : null;

      if (missingWholesaleTotal > 0) {
        if (!sellerOwnerMemberId) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'UNIVERSAL_QR_INELIGIBLE',
              error: 'Could not resolve the store owner Core Wallet to hold wholesale funds for this affiliate order.',
              fallback_methods: fallbackMethods,
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        const uqrReserveBatch: D1PreparedStatement[] = [
          env.DB.prepare(`
            SELECT CASE
              WHEN EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= ?)
               AND NOT EXISTS (
                 SELECT 1 FROM seller_orders
                 WHERE parent_order_id = ? AND COALESCE(gateway_payee_seller_id, seller_id) = ? AND status != 'PENDING_PAYMENT' AND deleted_at IS NULL
               )
              THEN 1
              ELSE json('{"bad_gateway_reserve_invariant')
            END
          `).bind(sellerOwnerMemberId, missingWholesaleTotal, parentOrder.id, sellerId),
          env.DB.prepare(`
            UPDATE members
            SET balance = balance - ?, updated_at = ?
            WHERE id = ? AND balance >= ?
          `).bind(missingWholesaleTotal, nowIso, sellerOwnerMemberId, missingWholesaleTotal),
          env.DB.prepare(`
            UPDATE seller_orders
            SET payment_method = 'DIRECT_UNIVERSAL_QR',
                payment_channel = 'DIRECT_UNIVERSAL_QR',
                updated_at = ?
            WHERE parent_order_id = ? AND COALESCE(gateway_payee_seller_id, seller_id) = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
          `).bind(nowIso, parentOrder.id, sellerId),
        ];
        for (const itemRes of affiliateReservesToAdd) {
          uqrReserveBatch.push(
            env.DB.prepare(`
              UPDATE seller_orders
              SET affiliate_wholesale_reserved_core = ?, updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
            `).bind(itemRes.totalReserve, nowIso, itemRes.childId)
          );
        }
        try {
          await env.DB.batch(uqrReserveBatch);
        } catch {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'AFFILIATE_WHOLESALE_RACE_CONFLICT',
              error: 'The store owner Core Wallet has insufficient wholesale escrow funds when switching to UNIVERSAL_QR.',
              fallback_methods: fallbackMethods,
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
      }

      let intentRes: { intent: any; reused: boolean };
      try {
        intentRes = await createOrReuseUniversalQrIntent({
          db: env.DB,
          env,
          parentOrderId: parentOrder.id,
          payeeSellerId: sellerId,
          orderIds: pendingChildren.map((c: any) => String(c.id)),
          orderCode: String(parentOrder.parent_order_code || pendingChildren[0]?.order_code || parentOrder.id),
          amountCore: totalAmountVnd,
          gateway: qrGw,
          origin: new URL(request.url).origin,
          orderExpiresAtIso: uqrOrderExpiresAtIso,
          fetchImpl: (context as any).fetchImpl,
        });
      } catch (uqrErr) {
        if (missingWholesaleTotal > 0 && sellerOwnerMemberId && affiliateReservesToAdd.length > 0) {
          const guardConds = affiliateReservesToAdd
            .map(
              () =>
                "EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL AND COALESCE(affiliate_wholesale_reserved_core, 0) >= ?)"
            )
            .join(' AND ');
          const guardBinds = affiliateReservesToAdd.flatMap((itemRes) => [itemRes.childId, itemRes.addReserve]);
          const rbBatch: D1PreparedStatement[] = [
            env.DB.prepare(`
              SELECT CASE
                WHEN ${guardConds}
                THEN 1
                ELSE json('{"bad_uqr_rollback_invariant')
              END
            `).bind(...guardBinds),
          ];
          for (const itemRes of affiliateReservesToAdd) {
            rbBatch.push(
              env.DB.prepare(`
                UPDATE seller_orders
                SET affiliate_wholesale_reserved_core = MAX(0, COALESCE(affiliate_wholesale_reserved_core, 0) - ?),
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL AND COALESCE(affiliate_wholesale_reserved_core, 0) >= ?
              `).bind(itemRes.addReserve, nowIso, itemRes.childId, itemRes.addReserve),
              env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_uqr_rollback_order_invariant') END`)
            );
          }
          rbBatch.push(
            env.DB.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
              .bind(missingWholesaleTotal, nowIso, sellerOwnerMemberId),
            env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_uqr_rollback_member_invariant') END`)
          );
          await env.DB.batch(rbBatch).catch(() => {});
        }
        throw uqrErr;
      }
      const { intent, reused } = intentRes;

      let pubAcc: Record<string, any> = {};
      try { pubAcc = JSON.parse(qrGw.public_account_json || '{}'); } catch {}

      return new Response(
        JSON.stringify({
          success: true,
          reused,
          gateway: 'UNIVERSAL_QR',
          seller_id: sellerId,
          parent_order_id: parentOrder.id,
          intent_id: intent.id,
          gateway_id: qrGw.id,
          provider_code: intent.provider_code,
          preset_code: intent.preset_code || '',
          display_label: qrGw.display_label,
          engine_type: intent.engine_type,
          match_mode: intent.match_mode,
          amount_core: intent.amount_core,
          amount_vnd: intent.amount_core,
          settlement_currency: intent.settlement_currency,
          currency_exponent: intent.currency_exponent,
          base_minor_amount: intent.base_minor_amount,
          unique_suffix_minor: intent.unique_suffix_minor,
          payable_minor_amount: intent.payable_minor_amount,
          amount_formatted: formatMinorUnits(intent.payable_minor_amount, intent.currency_exponent),
          fx_rate: intent.fx_vnd_per_unit_snapshot,
          fx_spread_pct: intent.fx_spread_pct_snapshot,
          payment_memo_code: intent.payment_memo_code,
          qr_payload: intent.qr_payload,
          qr_image_url: intent.qr_image_url,
          checkout_url: intent.checkout_url,
          public_account: pubAcc,
          expires_at: intent.expires_at,
          fallback_methods: fallbackMethods,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (gateway === 'SEPAY_QR') {
      if (!qrElig.eligible || !sepayCfg) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SEPAY_INELIGIBLE',
            error: qrElig.reason || 'This store has not enabled the direct SePay VietQR gateway.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    } else if (gateway === 'MOMO') {
      if (!momoElig.eligible || !momoCfg) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MOMO_INELIGIBLE',
            error: momoElig.reason || 'This store has not enabled the direct MoMo gateway.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (totalAmountVnd < 1000) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MOMO_MIN_AMOUNT',
            error: walletEnabled
              ? 'MoMo requires a minimum transaction amount of 1,000 VND. Please choose Core Wallet for smaller orders.'
              : 'MoMo requires a minimum transaction amount of 1,000 VND. Please choose SePay QR or an order of at least 1,000 VND.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const existingSession = await env.DB.prepare(`
        SELECT order_ref, amount_vnd, pay_url, qr_code_url, deeplink, request_id, expires_at
        FROM seller_momo_payment_sessions
        WHERE session_key = ? AND amount_vnd = ? AND expires_at > ?
        LIMIT 1
      `)
        .bind(sessionKey, totalAmountVnd, nowIso)
        .first<any>()
        .catch(() => null);

      if (existingSession?.pay_url) {
        return new Response(
          JSON.stringify({
            success: true,
            reused: true,
            gateway: 'MOMO',
            seller_id: sellerId,
            order_ref: existingSession.order_ref,
            parent_order_id: parentOrder.id,
            amount_vnd: totalAmountVnd,
            pay_url: existingSession.pay_url,
            qr_code_url: existingSession.qr_code_url || null,
            deeplink: existingSession.deeplink || null,
            request_id: existingSession.request_id || null,
            expires_at: existingSession.expires_at,
            fallback_methods: fallbackMethods,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    } else if (gateway === 'CRYPTO') {
      if (!cryptoElig.eligible || !cryptoCfg) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'CRYPTO_INELIGIBLE',
            error: cryptoElig.reason || 'This store has not enabled the direct Crypto gateway.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      cryptoProvider = normalizeCryptoProvider(cryptoCfg.provider);
      const acceptedList = parseAcceptedCurrencies(cryptoCfg.accepted_currencies);
      chosenPayCurrency =
        cryptoProvider === 'X402_DIRECT' && cryptoCfg.x402_network
          ? String(cryptoCfg.x402_network).toUpperCase()
          : requestedPayCurrency && /^[A-Z0-9_-]{2,20}$/.test(requestedPayCurrency)
            ? requestedPayCurrency
            : acceptedList[0] || 'USDTTRC20';
      cryptoFxConv = convertVndToMinorUnits(totalAmountVnd, 'USD', fxRates);
      const minUsd = getCryptoMinOrderUsd(cryptoCfg);
      const minUsdCents = Math.round(minUsd * 100);
      if (cryptoFxConv.amountMinor < minUsdCents) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'CRYPTO_MIN_AMOUNT',
            error: `Crypto gateway requires a minimum transaction amount of $${minUsd.toFixed(2)} USD (~${Math.ceil(minUsd * fxRates.vnd_per_usd).toLocaleString('en-US')} VND).`,
            crypto_min_usd: minUsd,
            crypto_min_vnd: Math.ceil(minUsd * fxRates.vnd_per_usd),
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const existingCrypto = await env.DB.prepare(`
        SELECT order_ref, provider, amount_vnd, amount_usd_cents, fx_rate_vnd_per_usd, fx_spread_pct,
               pay_currency, pay_amount_crypto, pay_address, pay_url, qr_code_url, deeplink,
               provider_payment_id, expires_at
        FROM seller_crypto_payment_sessions
        WHERE session_key = ? AND amount_vnd = ? AND provider = ? AND pay_currency = ? AND expires_at > ?
        LIMIT 1
      `)
        .bind(sessionKey, totalAmountVnd, cryptoProvider, chosenPayCurrency, nowIso)
        .first<any>()
        .catch(() => null);

      if (existingCrypto?.pay_url) {
        const expCents = Number(existingCrypto.amount_usd_cents || cryptoFxConv.amountMinor);
        const reuseProvider = String(existingCrypto.provider || cryptoProvider);
        const reuseIsX402 = isX402Requested && reuseProvider === 'X402_DIRECT';
        const reusePayCurrency = String(existingCrypto.pay_currency || chosenPayCurrency);
        return new Response(
          JSON.stringify({
            success: true,
            reused: true,
            gateway: reuseIsX402 ? 'X402_DIRECT' : 'CRYPTO',
            provider: reuseProvider,
            seller_id: sellerId,
            gateway_payee_seller_id: sellerId,
            order_ref: existingCrypto.order_ref,
            parent_order_id: parentOrder.id,
            pay_url: existingCrypto.pay_url,
            qr_code_url: existingCrypto.qr_code_url || null,
            deeplink: existingCrypto.deeplink || null,
            pay_address: existingCrypto.pay_address || null,
            pay_amount_crypto: existingCrypto.pay_amount_crypto || null,
            pay_currency: reusePayCurrency,
            amount_vnd: totalAmountVnd,
            amount_foreign: Number((expCents / 100).toFixed(2)),
            amount_minor: expCents,
            currency_foreign: 'USD',
            fx_rate: Number(existingCrypto.fx_rate_vnd_per_usd || fxRates.vnd_per_usd),
            fx_spread_pct: Number(existingCrypto.fx_spread_pct ?? fxRates.fx_spread_pct),
            expires_at: existingCrypto.expires_at,
            fallback_methods: fallbackMethods,
          }),
          {
            status: reuseIsX402 ? 402 : 200,
            headers: reuseIsX402
              ? {
                  ...CORS_HEADERS,
                  'X-Payment-Required': 'x402',
                  'X-Payment-Network': reusePayCurrency,
                }
              : CORS_HEADERS,
          }
        );
      }
    } else {
      // ALIPAY
      if (!alipayElig.eligible || !alipayCfg) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'ALIPAY_INELIGIBLE',
            error: alipayElig.reason || 'This store has not enabled the direct Alipay gateway.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      alipayMode = normalizeAlipayProviderMode(alipayCfg.provider_mode);
      alipayCurrency = normalizeAlipaySettlementCurrency(alipayCfg.settlement_currency, alipayMode);
      alipayFxConv = convertVndToMinorUnits(totalAmountVnd, alipayCurrency, fxRates);
      if (alipayFxConv.amountMinor < 100) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'ALIPAY_MIN_AMOUNT',
            error:
              alipayCurrency === 'CNY'
                ? 'Alipay gateway requires a minimum transaction amount of ¥1.00 CNY.'
                : 'Alipay gateway requires a minimum transaction amount of $1.00 USD.',
            alipay_min_cny: 1,
            alipay_min_vnd: Math.ceil(1 * alipayFxConv.baseRate),
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const existingAlipay = await env.DB.prepare(`
        SELECT order_ref, provider_mode, amount_vnd, currency_foreign, amount_minor_units,
               fx_rate_vnd, fx_spread_pct, pay_url, qr_code_url, deeplink, provider_session_id, expires_at
        FROM seller_alipay_payment_sessions
        WHERE session_key = ? AND amount_vnd = ? AND provider_mode = ? AND currency_foreign = ? AND expires_at > ?
        LIMIT 1
      `)
        .bind(sessionKey, totalAmountVnd, alipayMode, alipayCurrency, nowIso)
        .first<any>()
        .catch(() => null);

      if (existingAlipay?.pay_url) {
        const expMinor = Number(existingAlipay.amount_minor_units || alipayFxConv.amountMinor);
        return new Response(
          JSON.stringify({
            success: true,
            reused: true,
            gateway: 'ALIPAY',
            provider: existingAlipay.provider_mode || alipayMode,
            provider_mode: existingAlipay.provider_mode || alipayMode,
            seller_id: sellerId,
            order_ref: existingAlipay.order_ref,
            parent_order_id: parentOrder.id,
            pay_url: existingAlipay.pay_url,
            qr_code_url: existingAlipay.qr_code_url || null,
            deeplink: existingAlipay.deeplink || null,
            amount_vnd: totalAmountVnd,
            amount_foreign: Number((expMinor / 100).toFixed(2)),
            amount_minor: expMinor,
            currency_foreign: existingAlipay.currency_foreign || alipayCurrency,
            fx_rate: Number(existingAlipay.fx_rate_vnd || alipayFxConv.baseRate),
            fx_spread_pct: Number(existingAlipay.fx_spread_pct ?? fxRates.fx_spread_pct),
            expires_at: existingAlipay.expires_at,
            fallback_methods: fallbackMethods,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    const targetPaymentMethod =
      gateway === 'SEPAY_QR'
        ? 'QR_SEPAY'
        : gateway === 'CRYPTO'
          ? 'CRYPTO_DIRECT'
          : gateway === 'ALIPAY'
            ? 'ALIPAY_DIRECT'
            : 'MOMO_DIRECT';
    const targetPaymentChannel =
      gateway === 'SEPAY_QR'
        ? 'DIRECT_SEPAY'
        : gateway === 'CRYPTO'
          ? 'DIRECT_CRYPTO'
          : gateway === 'ALIPAY'
            ? 'DIRECT_ALIPAY'
            : 'DIRECT_MOMO';
    const orderExpiryCapMs = pendingChildren
      .map((c: any) => (c.expires_at ? Date.parse(String(c.expires_at)) : NaN))
      .filter((ms: number) => Number.isFinite(ms) && ms > Date.now());
    const sessionExpiresIso =
      gateway === 'CRYPTO'
        ? new Date(
            Math.max(
              Date.now() + 30 * 60 * 1000,
              orderExpiryCapMs.reduce((mx: number, cur: number) => Math.max(mx, cur), 0)
            )
          ).toISOString()
        : new Date(
            orderExpiryCapMs.reduce((min: number, cur: number) => Math.min(min, cur), Date.now() + 15 * 60 * 1000)
          ).toISOString();

    const groupRef = String(
      pendingChildren.find((c: any) => c.shop_qr_group_code)?.shop_qr_group_code ||
        generateShopQrGroupCode(Date.now())
    )
      .trim()
      .toUpperCase();

    if (missingWholesaleTotal > 0) {
      if (!sellerOwnerMemberId) {
        return new Response(
          JSON.stringify({
            success: false,
            code: `${gateway}_INELIGIBLE`,
            error: 'Could not resolve the store owner Core Wallet to hold wholesale funds for this affiliate order.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const reserveBatch: D1PreparedStatement[] = [
        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= ?)
             AND NOT EXISTS (
               SELECT 1 FROM seller_orders
               WHERE parent_order_id = ? AND COALESCE(gateway_payee_seller_id, seller_id) = ? AND status != 'PENDING_PAYMENT' AND deleted_at IS NULL
             )
            THEN 1
            ELSE json('{"bad_gateway_reserve_invariant')
          END
        `).bind(sellerOwnerMemberId, missingWholesaleTotal, parentOrder.id, sellerId),
        env.DB.prepare(`
          UPDATE members
          SET balance = balance - ?, updated_at = ?
          WHERE id = ? AND balance >= ?
        `).bind(missingWholesaleTotal, nowIso, sellerOwnerMemberId, missingWholesaleTotal),
        env.DB.prepare(`
          UPDATE seller_orders
          SET shop_qr_group_code = ?,
              payment_method = ?,
              payment_channel = ?,
              expires_at = CASE WHEN ? = 'DIRECT_CRYPTO' THEN ? ELSE expires_at END,
              updated_at = ?
          WHERE parent_order_id = ? AND COALESCE(gateway_payee_seller_id, seller_id) = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
        `).bind(groupRef, targetPaymentMethod, targetPaymentChannel, targetPaymentChannel, sessionExpiresIso, nowIso, parentOrder.id, sellerId),
      ];
      if (gateway === 'CRYPTO') {
        reserveBatch.push(
          env.DB.prepare(`
            UPDATE seller_parent_orders
            SET expires_at = CASE WHEN expires_at < ? THEN ? ELSE expires_at END,
                updated_at = ?
            WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
          `).bind(sessionExpiresIso, sessionExpiresIso, nowIso, parentOrder.id)
        );
      }
      for (const itemRes of affiliateReservesToAdd) {
        reserveBatch.push(
          env.DB.prepare(`
            UPDATE seller_orders
            SET affiliate_wholesale_reserved_core = ?, updated_at = ?
            WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
          `).bind(itemRes.totalReserve, nowIso, itemRes.childId)
        );
      }
      try {
        await env.DB.batch(reserveBatch);
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_WHOLESALE_RACE_CONFLICT',
            error: `The store owner Core Wallet has insufficient wholesale escrow funds when switching to ${gateway}.`,
            fallback_methods: fallbackMethods,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    } else {
      await env.DB.prepare(`
        UPDATE seller_orders
        SET shop_qr_group_code = ?,
            payment_method = ?,
            payment_channel = ?,
            expires_at = CASE WHEN ? = 'DIRECT_CRYPTO' THEN ? ELSE expires_at END,
            updated_at = ?
        WHERE parent_order_id = ? AND COALESCE(gateway_payee_seller_id, seller_id) = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
      `)
        .bind(groupRef, targetPaymentMethod, targetPaymentChannel, targetPaymentChannel, sessionExpiresIso, nowIso, parentOrder.id, sellerId)
        .run();
      if (gateway === 'CRYPTO') {
        await env.DB.prepare(`
          UPDATE seller_parent_orders
          SET expires_at = CASE WHEN expires_at < ? THEN ? ELSE expires_at END,
              updated_at = ?
          WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
        `)
          .bind(sessionExpiresIso, sessionExpiresIso, nowIso, parentOrder.id)
          .run()
          .catch(() => {});
      }
    }

    const rollbackAffiliateReserve = async () => {
      if (missingWholesaleTotal > 0 && sellerOwnerMemberId && affiliateReservesToAdd.length > 0) {
        const guardConds = affiliateReservesToAdd
          .map(
            () =>
              "EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL AND COALESCE(affiliate_wholesale_reserved_core, 0) >= ?)"
          )
          .join(' AND ');
        const guardBinds = affiliateReservesToAdd.flatMap((itemRes) => [itemRes.childId, itemRes.addReserve]);
        const rbBatch: D1PreparedStatement[] = [
          env.DB.prepare(`
            SELECT CASE
              WHEN ${guardConds}
              THEN 1
              ELSE json('{"bad_gw_rollback_invariant')
            END
          `).bind(...guardBinds),
        ];
        for (const itemRes of affiliateReservesToAdd) {
          rbBatch.push(
            env.DB.prepare(
              walletEnabled
                ? `
              UPDATE seller_orders
              SET affiliate_wholesale_reserved_core = MAX(0, COALESCE(affiliate_wholesale_reserved_core, 0) - ?),
                  payment_method = 'CORE',
                  payment_channel = 'CORE',
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL AND COALESCE(affiliate_wholesale_reserved_core, 0) >= ?
            `
                : `
              UPDATE seller_orders
              SET affiliate_wholesale_reserved_core = MAX(0, COALESCE(affiliate_wholesale_reserved_core, 0) - ?),
                  payment_method = ?,
                  payment_channel = ?,
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL AND COALESCE(affiliate_wholesale_reserved_core, 0) >= ?
            `
            ).bind(
              ...(walletEnabled
                ? [itemRes.addReserve, nowIso, itemRes.childId, itemRes.addReserve]
                : [itemRes.addReserve, targetPaymentMethod, targetPaymentChannel, nowIso, itemRes.childId, itemRes.addReserve])
            ),
            env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_gw_rollback_order_invariant') END`)
          );
        }
        rbBatch.push(
          env.DB.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
            .bind(missingWholesaleTotal, nowIso, sellerOwnerMemberId),
          env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_gw_rollback_member_invariant') END`)
        );
        await env.DB.batch(rbBatch).catch(() => {});
      }
    };

    const origin = new URL(request.url).origin;
    let isSafeRedirect = false;
    if (typeof body.redirect_url === 'string' && body.redirect_url.trim()) {
      try {
        isSafeRedirect = new URL(body.redirect_url).origin === origin;
      } catch {
        isSafeRedirect = false;
      }
    }
    const rawRedirect = isSafeRedirect
      ? String(body.redirect_url).trim()
      : `${origin}/?gateway_return=${gateway.toLowerCase()}&order_id=${encodeURIComponent(parentOrder.id)}&seller_id=${encodeURIComponent(sellerId)}`;
    const sellerName = String(
      pendingChildren[0]?.payee_seller_name || pendingChildren[0]?.seller_name || 'Gian hang Universal Mall'
    ).slice(0, 48);

    if (gateway === 'SEPAY_QR') {
      if (!qrElig.eligible || !sepayCfg) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SEPAY_INELIGIBLE',
            error: qrElig.reason || 'This store has not enabled the direct SePay VietQR gateway.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const prefix = sepayCfg.payment_prefix || 'SHP';
      const qrContent = `${prefix} ${groupRef}`;
      const qrPayload = generateVietQrPayload({
        bankName: sepayCfg.bank_name || '',
        accountNumber: sepayCfg.account_number || '',
        amount: totalAmountVnd,
        content: qrContent,
      });
      return new Response(
        JSON.stringify({
          success: true,
          gateway: 'SEPAY_QR',
          seller_id: sellerId,
          payee_seller_id: sellerId,
          payee_seller_name: sellerName,
          order_ref: groupRef,
          shop_qr_group_code: groupRef,
          parent_order_id: parentOrder.id,
          amount_vnd: totalAmountVnd,
          bank_name: sepayCfg.bank_name || '',
          account_number: sepayCfg.account_number || '',
          bank_account: sepayCfg.account_holder || '',
          qr_content: qrContent,
          qr_payload: qrPayload,
          expires_at: sessionExpiresIso,
          fallback_methods: fallbackMethods,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } else if (gateway === 'MOMO') {
      const ipnUrl = `${origin}/api/webhooks/momo/seller/${encodeURIComponent(sellerId)}`;
      let session: Awaited<ReturnType<typeof createMomoPaymentSession>>;
      try {
        session = await createMomoPaymentSession({
          cfg: momoCfg!,
          secretKeyMaster: env.MARKETPLACE_CODE_KEY,
          orderId: groupRef,
          amountVnd: totalAmountVnd,
          orderInfo: `Thanh toan don ${groupRef} - ${sellerName}`,
          redirectUrl: rawRedirect,
          ipnUrl,
          extraData: btoa(JSON.stringify({ parent_order_id: parentOrder.id, seller_id: sellerId })),
        });
      } catch (err) {
        await rollbackAffiliateReserve();
        throw err;
      }

      if (!session.success || !session.payUrl) {
        await rollbackAffiliateReserve();
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MOMO_GATEWAY_UNAVAILABLE',
            error:
              session.message ||
              (walletEnabled
                ? 'MoMo gateway is currently unresponsive. You can switch to Core Wallet or SePay QR.'
                : 'MoMo gateway is currently unresponsive. You can retry or switch to SePay QR if supported by the store.'),
            result_code: session.resultCode,
            gateway_diagnostics: session.upstreamDiagnostics || undefined,
            fallback_methods: fallbackMethods,
            order_ref: groupRef,
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }

      await env.DB.prepare(`
        INSERT INTO seller_momo_payment_sessions (
          session_key, parent_order_id, seller_id, order_ref, amount_vnd,
          pay_url, qr_code_url, deeplink, request_id, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_key) DO UPDATE SET
          order_ref = excluded.order_ref,
          amount_vnd = excluded.amount_vnd,
          pay_url = excluded.pay_url,
          qr_code_url = excluded.qr_code_url,
          deeplink = excluded.deeplink,
          request_id = excluded.request_id,
          expires_at = excluded.expires_at,
          created_at = excluded.created_at
      `)
        .bind(
          sessionKey,
          parentOrder.id,
          sellerId,
          groupRef,
          totalAmountVnd,
          session.payUrl,
          session.qrCodeUrl || null,
          session.deeplink || null,
          session.requestId || null,
          sessionExpiresIso,
          nowIso
        )
        .run()
        .catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          reused: false,
          gateway: 'MOMO',
          seller_id: sellerId,
          order_ref: groupRef,
          parent_order_id: parentOrder.id,
          amount_vnd: totalAmountVnd,
          pay_url: session.payUrl,
          qr_code_url: session.qrCodeUrl || null,
          deeplink: session.deeplink || null,
          request_id: session.requestId || null,
          expires_at: sessionExpiresIso,
          fallback_methods: fallbackMethods,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (gateway === 'CRYPTO') {
      const ipnUrl = `${origin}/api/webhooks/crypto/seller/${encodeURIComponent(sellerId)}`;
      let session: Awaited<ReturnType<typeof createCryptoPaymentSession>>;
      try {
        session = await createCryptoPaymentSession({
          cfg: cryptoCfg!,
          secretKeyMaster: env.MARKETPLACE_CODE_KEY,
          orderId: groupRef,
          amountVnd: totalAmountVnd,
          amountUsdCents: cryptoFxConv!.amountMinor,
          payCurrency: chosenPayCurrency,
          orderDescription: `Thanh toan don ${groupRef} - ${sellerName}`,
          redirectUrl: rawRedirect,
          ipnUrl,
        });
      } catch (err) {
        await rollbackAffiliateReserve();
        throw err;
      }

      if (!session.success || !session.payUrl) {
        await rollbackAffiliateReserve();
        return new Response(
          JSON.stringify({
            success: false,
            code: 'CRYPTO_GATEWAY_UNAVAILABLE',
            error: session.message || 'Crypto gateway is currently unresponsive. Please retry or choose another payment method.',
            fallback_methods: fallbackMethods,
            order_ref: groupRef,
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }

      await env.DB.prepare(`
        INSERT INTO seller_crypto_payment_sessions (
          session_key, parent_order_id, seller_id, provider, order_ref,
          amount_vnd, amount_usd_cents, fx_rate_vnd_per_usd, fx_spread_pct,
          pay_currency, pay_amount_crypto, pay_address, pay_url, qr_code_url, deeplink,
          provider_payment_id, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_key) DO UPDATE SET
          provider = excluded.provider,
          order_ref = excluded.order_ref,
          amount_vnd = excluded.amount_vnd,
          amount_usd_cents = excluded.amount_usd_cents,
          fx_rate_vnd_per_usd = excluded.fx_rate_vnd_per_usd,
          fx_spread_pct = excluded.fx_spread_pct,
          pay_currency = excluded.pay_currency,
          pay_amount_crypto = excluded.pay_amount_crypto,
          pay_address = excluded.pay_address,
          pay_url = excluded.pay_url,
          qr_code_url = excluded.qr_code_url,
          deeplink = excluded.deeplink,
          provider_payment_id = excluded.provider_payment_id,
          expires_at = excluded.expires_at,
          created_at = excluded.created_at
      `)
        .bind(
          sessionKey,
          parentOrder.id,
          sellerId,
          cryptoProvider,
          groupRef,
          totalAmountVnd,
          cryptoFxConv!.amountMinor,
          fxRates.vnd_per_usd,
          fxRates.fx_spread_pct,
          session.payCurrency || chosenPayCurrency,
          session.payAmountCrypto || null,
          session.payAddress || null,
          session.payUrl,
          session.qrCodeUrl || null,
          session.deeplink || null,
          session.providerPaymentId || null,
          sessionExpiresIso,
          nowIso
        )
        .run()
        .catch(() => {});

      const use402Response = isX402Requested && cryptoProvider === 'X402_DIRECT';
      return new Response(
        JSON.stringify({
          success: true,
          reused: false,
          gateway: use402Response ? 'X402_DIRECT' : 'CRYPTO',
          provider: cryptoProvider,
          seller_id: sellerId,
          gateway_payee_seller_id: sellerId,
          order_ref: groupRef,
          parent_order_id: parentOrder.id,
          pay_url: session.payUrl,
          qr_code_url: session.qrCodeUrl || null,
          deeplink: session.deeplink || null,
          pay_address: session.payAddress || null,
          pay_amount_crypto: session.payAmountCrypto || null,
          pay_currency: session.payCurrency || chosenPayCurrency,
          x402: session.x402Challenge || null,
          amount_vnd: totalAmountVnd,
          amount_foreign: cryptoFxConv!.amountMajor,
          amount_minor: cryptoFxConv!.amountMinor,
          currency_foreign: 'USD',
          fx_rate: fxRates.vnd_per_usd,
          fx_spread_pct: fxRates.fx_spread_pct,
          expires_at: sessionExpiresIso,
          fallback_methods: fallbackMethods,
        }),
        {
          status: use402Response ? 402 : 200,
          headers: use402Response
            ? {
                ...CORS_HEADERS,
                'X-Payment-Required': 'x402',
                'X-Payment-Network': String(session.payCurrency || chosenPayCurrency),
              }
            : CORS_HEADERS,
        }
      );
    }

    // ALIPAY
    const alipayIpnUrl = `${origin}/api/webhooks/alipay/seller/${encodeURIComponent(sellerId)}`;
    let alipaySession: Awaited<ReturnType<typeof createAlipayPaymentSession>>;
    try {
      alipaySession = await createAlipayPaymentSession({
        cfg: alipayCfg!,
        secretKeyMaster: env.MARKETPLACE_CODE_KEY,
        orderId: groupRef,
        amountVnd: totalAmountVnd,
        amountMinorUnits: alipayFxConv!.amountMinor,
        currencyForeign: alipayCurrency,
        orderDescription: `Thanh toan don ${groupRef} - ${sellerName}`,
        redirectUrl: rawRedirect,
        ipnUrl: alipayIpnUrl,
      });
    } catch (err) {
      await rollbackAffiliateReserve();
      throw err;
    }

    if (!alipaySession.success || !alipaySession.payUrl) {
      await rollbackAffiliateReserve();
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ALIPAY_GATEWAY_UNAVAILABLE',
          error: alipaySession.message || 'Alipay gateway is currently unresponsive. Please retry or choose another payment method.',
          fallback_methods: fallbackMethods,
          order_ref: groupRef,
        }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare(`
      INSERT INTO seller_alipay_payment_sessions (
        session_key, parent_order_id, seller_id, provider_mode, order_ref,
        amount_vnd, currency_foreign, amount_minor_units, fx_rate_vnd, fx_spread_pct,
        pay_url, qr_code_url, deeplink, provider_session_id, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_key) DO UPDATE SET
        provider_mode = excluded.provider_mode,
        order_ref = excluded.order_ref,
        amount_vnd = excluded.amount_vnd,
        currency_foreign = excluded.currency_foreign,
        amount_minor_units = excluded.amount_minor_units,
        fx_rate_vnd = excluded.fx_rate_vnd,
        fx_spread_pct = excluded.fx_spread_pct,
        pay_url = excluded.pay_url,
        qr_code_url = excluded.qr_code_url,
        deeplink = excluded.deeplink,
        provider_session_id = excluded.provider_session_id,
        expires_at = excluded.expires_at,
        created_at = excluded.created_at
    `)
      .bind(
        sessionKey,
        parentOrder.id,
        sellerId,
        alipayMode,
        groupRef,
        totalAmountVnd,
        alipayCurrency,
        alipayFxConv!.amountMinor,
        alipayFxConv!.baseRate,
        fxRates.fx_spread_pct,
        alipaySession.payUrl,
        alipaySession.qrCodeUrl || null,
        alipaySession.deeplink || null,
        alipaySession.providerSessionId || null,
        sessionExpiresIso,
        nowIso
      )
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        reused: false,
        gateway: 'ALIPAY',
        provider: alipayMode,
        provider_mode: alipayMode,
        seller_id: sellerId,
        order_ref: groupRef,
        parent_order_id: parentOrder.id,
        pay_url: alipaySession.payUrl,
        qr_code_url: alipaySession.qrCodeUrl || null,
        deeplink: alipaySession.deeplink || null,
        amount_vnd: totalAmountVnd,
        amount_foreign: alipayFxConv!.amountMajor,
        amount_minor: alipayFxConv!.amountMinor,
        currency_foreign: alipayCurrency,
        fx_rate: alipayFxConv!.baseRate,
        fx_spread_pct: fxRates.fx_spread_pct,
        expires_at: sessionExpiresIso,
        fallback_methods: fallbackMethods,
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
      JSON.stringify({
        success: false,
        error: err?.message || 'Failed to initialize payment gateway session.',
        fallback_methods: walletEnabled ? ['CORE', 'QR_SEPAY'] : ['QR_SEPAY'],
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
