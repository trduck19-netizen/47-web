import { checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import { convertVndToMinorUnits, getFxRates } from '../../../../services/fx_rate_service';
import { getMarketplaceConfig, readPlatformWalletEnabledStrict } from '../../../../services/marketplace_service';
import { verifyMemberAuth } from '../../../../services/mission_service';
import { SellerGatewayConfigError } from '../../../../services/seller_gateway_shared';
import {
  SellerCryptoConfigRow,
  X402_NETWORK_SPECS,
  buildX402PaymentChallenge,
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  normalizeCryptoProvider,
  normalizeX402Network,
  verifyAndSettleX402DirectPayment,
} from '../../../../services/seller_crypto_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-PAYMENT, X-Payment-Protocol, X-User-AI-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/seller-orders/multi/:id/x402-verify
 * - ISSUE-424: Enforce 401/403 authentication before any config or business logic checks.
 * - If tx_hash / X-PAYMENT is missing: return HTTP 402 with an x402 challenge pointing directly to gateway_payee_seller_id's wallet.
 * - If on-chain confirmations are insufficient: return HTTP 202 CONFIRMING_ONCHAIN + Retry-After: 3.
 * - On finality + matching wallet + amount: atomically lock unique tx_hash and deliver codes via settleDirectGatewayOrders.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const orderId = String(params?.id || '').trim();
  try {
    // 1. Auth FIRST (ISSUE-424)
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to verify x402 payment.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    if (!orderId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing order ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await ensureSellerCryptoSchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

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
    if (String(parentOrder.buyer_member_id || '') !== String(auth.member.id)) {
      return new Response(
        JSON.stringify({ success: false, error: 'You do not have permission to verify this order.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_PAYMENT_IN_PROGRESS',
          error: 'This order is currently being paid via Core Wallet; please wait for completion before verifying X402.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.platform_voucher_code || Number(parentOrder.platform_discount_core || 0) > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PLATFORM_VOUCHER_CORE_ONLY',
          error: 'Orders using a Platform Voucher can only be paid via Core Wallet and do not support X402_DIRECT.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const targetSellerId = String(body.seller_id || '').trim();

    const pendingRes = await env.DB.prepare(`
      SELECT so.*
      FROM seller_orders so
      WHERE so.parent_order_id = ?
        AND so.status = 'PENDING_PAYMENT'
        AND so.deleted_at IS NULL
        ${targetSellerId ? 'AND COALESCE(so.gateway_payee_seller_id, so.seller_id) = ?' : ''}
      ORDER BY so.created_at ASC
    `)
      .bind(...(targetSellerId ? [parentOrder.id, targetSellerId] : [parentOrder.id]))
      .all<any>();

    const pendingOrders = pendingRes.results || [];
    if (pendingOrders.length === 0) {
      return new Response(
        JSON.stringify({ success: false, code: 'NO_PENDING_SHOP_ITEMS', error: 'This order has no remaining pending items.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const distinctPayees = Array.from(
      new Set<string>(pendingOrders.map((c: any) => String(c.gateway_payee_seller_id || c.seller_id)))
    );
    if (distinctPayees.length > 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'SELLER_ID_REQUIRED', error: 'Please specify seller_id for the x402 payment group.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const sellerId = distinctPayees[0];

    const walletGate = await readPlatformWalletEnabledStrict(env.DB);
    if (walletGate.enabled === true) {
      const missingAffReserve = pendingOrders.find((co: any) => {
        const isAff = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
        const mode = String(co.affiliate_settlement_mode || '').toUpperCase();
        const isDirectMode = mode === 'SUPPLIER_DIRECT' || mode === 'RESELLER_DIRECT';
        return isAff && !isDirectMode && Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0)) <= 0;
      });
      if (missingAffReserve) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_WHOLESALE_NOT_RESERVED',
            error: 'Inter-shop order has not locked sufficient Core Wallet wholesale funds; please re-initialize the X402 session via gateway-init.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const [cryptoCfg, mConfig, fxRates] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerCryptoConfigRow>()
        .catch(() => null),
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);

    const elig = evaluateSellerCryptoEligibility({ cryptoConfig: cryptoCfg, marketplaceConfig: mConfig });
    if (!elig.eligible || !cryptoCfg || normalizeCryptoProvider(cryptoCfg.provider) !== 'X402_DIRECT') {
      return new Response(
        JSON.stringify({
          success: false,
          code: elig.reason || 'X402_DIRECT_NOT_ENABLED',
          error: 'This store has not enabled the Non-Custodial X402_DIRECT payment gateway.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const headerPayment = (request.headers.get('X-PAYMENT') || request.headers.get('x-payment') || '').trim();
    let txHash = String(body.tx_hash || '').trim();
    let declaredNetworkRaw: unknown = body.network;
    let declaredChainIdRaw: unknown = body.chain_id;
    if (headerPayment) {
      if (!txHash && headerPayment.startsWith('0x')) {
        txHash = headerPayment;
      } else if (!headerPayment.startsWith('0x')) {
        try {
          const parsedHeader = JSON.parse(atob(headerPayment));
          if (!txHash && typeof parsedHeader?.tx_hash === 'string') txHash = parsedHeader.tx_hash.trim();
          if (declaredNetworkRaw === undefined && parsedHeader?.network !== undefined) {
            declaredNetworkRaw = parsedHeader.network;
          }
          if (declaredChainIdRaw === undefined && parsedHeader?.chain_id !== undefined) {
            declaredChainIdRaw = parsedHeader.chain_id;
          }
        } catch {}
      }
    }

    const totalVnd = pendingOrders.reduce((s: number, o: any) => s + (Number(o.price_core) || 0), 0);
    const fxConv = convertVndToMinorUnits(totalVnd, 'USD', fxRates);
    const network = normalizeX402Network(cryptoCfg.x402_network)!;
    const expectedSpec = X402_NETWORK_SPECS[network];

    if (declaredNetworkRaw !== undefined && String(declaredNetworkRaw || '').trim() !== '') {
      const normalizedDeclared = normalizeX402Network(declaredNetworkRaw);
      if (normalizedDeclared !== network) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'X402_NETWORK_MISMATCH',
            error: `Payment network (${String(declaredNetworkRaw)}) does not match the store's configured ${network}.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }
    if (declaredChainIdRaw !== undefined && String(declaredChainIdRaw || '').trim() !== '') {
      const parsedChainId = Number(declaredChainIdRaw);
      if (!Number.isInteger(parsedChainId) || parsedChainId !== expectedSpec.chainId) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'X402_CHAIN_MISMATCH',
            error: `Chain ID (${String(declaredChainIdRaw)}) does not match network ${network} (chainId ${expectedSpec.chainId}).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    if (!txHash) {
      const challenge = buildX402PaymentChallenge({
        sellerId,
        walletAddress: String(cryptoCfg.x402_wallet_address || ''),
        network,
        orderRef: String(pendingOrders[0]?.shop_qr_group_code || parentOrder.parent_order_code || parentOrder.id),
        amountVnd: totalVnd,
        amountUsdCents: fxConv.amountMinor,
        resource: request.url,
      });
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PAYMENT_REQUIRED',
          error: 'Direct payment via X402_DIRECT to the seller wallet is required.',
          x402: challenge,
        }),
        {
          status: 402,
          headers: {
            ...CORS_HEADERS,
            'X-Payment-Required': 'x402',
            'X-Payment-Network': network,
          },
        }
      );
    }

    const result = await verifyAndSettleX402DirectPayment({
      db: env.DB,
      env: env as any,
      cfg: cryptoCfg,
      parentOrderId: String(parentOrder.id),
      pendingOrders,
      txHash,
      ctx: context,
    });

    const headers: Record<string, string> = { ...CORS_HEADERS };
    if (result.retryAfter) {
      headers['Retry-After'] = String(result.retryAfter);
    }
    return new Response(
      JSON.stringify({
        success: result.httpStatus === 200,
        status: result.status,
        code: result.code,
        message: result.message,
        tx_hash: result.txHash,
        network: result.network,
        confirmations: result.confirmations,
        required_confirmations: result.requiredConfirmations,
        paid_usd_cents: result.paidUsdCents,
        expected_usd_cents: result.expectedUsdCents,
        matched_order_ids: result.matchedOrderIds,
        delivered_codes: result.deliveredCodes,
      }),
      { status: result.httpStatus, headers }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 500, headers: CORS_HEADERS }
      );
    }
    console.error('[X402 Verify error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Failed to verify X402_DIRECT payment.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
