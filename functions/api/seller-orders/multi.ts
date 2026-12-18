import { verifyMemberAuth } from '../../services/mission_service';
import { getLatestActiveReleaseForProduct } from '../../services/r2_digital_delivery_service';
import { buildOrderContractSnapshot } from '../../services/contract_sla_service';
import { buildUserAiDailySpendBatchStatements } from '../../services/agent_hitl_service';
import { checkAnyProductStockDepleted } from '../../services/cache_service';
import { logAdminAudit, checkAndExpireSellerOrdersD1 } from '../../services/d1_service';
import {
  assertAffiliateOperational,
  getEffectiveDirectSepayFeePct,
  getMarketplaceConfig,
  generateVietQrPayload,
  readPlatformWalletEnabledStrict,
} from '../../services/marketplace_service';
import {
  AffiliateSettlementMode,
  calculate3WaySplit,
  computeDirectAffiliateSplit,
} from '../../services/seller_affiliate_service';
import {
  SellerSepayConfigRow,
  ensureSellerSepaySchema,
  evaluateSellerQrEligibility,
  generateShopQrGroupCode,
} from '../../services/seller_sepay_service';
import {
  SellerMomoConfigRow,
  ensureSellerMomoSchema,
  evaluateSellerMomoEligibility,
} from '../../services/seller_momo_service';
import {
  SellerCryptoConfigRow,
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  getCryptoMinOrderUsd,
  parseAcceptedCurrencies,
} from '../../services/seller_crypto_service';
import {
  SellerAlipayConfigRow,
  ensureSellerAlipaySchema,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
} from '../../services/seller_alipay_service';
import { getFxRates } from '../../services/fx_rate_service';
import { evaluatePostpaidTrustEligibility, POSTPAID_MIN_TRUST_SCORE } from '../../services/trust_service';
import {
  buildOrderRiskAckStatements,
  computeClientIpHash,
  enforceBuyerCheckoutRiskGate,
} from '../../services/scam_risk_service';
import {
  getVoucherPolicy,
  validateSellerVoucherForItems,
  claimSellerVoucherSlot,
  releaseSellerVoucherRedemptionsByOrder,
  validatePlatformVoucher,
} from '../../services/voucher_helper';
import { recordPendingOrderAttribution, logSponsoredRoasSyncError } from '../../services/sponsored_slots_service';
import { resolveServerEnforcedShippingFee } from '../../services/shipping_carrier_service';
import { enforceSellerNotExpired } from '../../services/seller_lifecycle_service';
import {
  validateDigitalBundleQuoteForOrder,
  ValidatedBundleCheckoutQuote,
} from '../../services/digital_bundle_service';
import {
  BountyQuotePayload,
  ensureBountySchema,
  verifyBountyQuoteToken,
} from '../../services/buyer_bounty_service';
import { secureRandomFloat } from '../../services/secure_random';

interface Env {
  DB: D1Database;
  SEPAY_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
  PEPPER_SALT?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key',
};

const _checkedSellerOrdersDbSet = new WeakSet<object>();

async function ensureSellerOrdersShippingColumns(db: D1Database): Promise<void> {
  if (!db || typeof db !== 'object' || _checkedSellerOrdersDbSet.has(db)) return;
  try {
    const info = await db.prepare('PRAGMA table_info(seller_orders)').all<{ name: string }>();
    const cols = new Set((info?.results || []).map((r) => String(r?.name || '')));
    if (cols.size > 0) {
      if (!cols.has('shipping_address')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN shipping_address TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('shipping_carrier')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN shipping_carrier TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('tracking_code')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN tracking_code TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('selected_variant_json')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN selected_variant_json TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('fulfillment_note')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN fulfillment_note TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('buyer_note')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN buyer_note TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('gateway_payee_seller_id')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN gateway_payee_seller_id TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('affiliate_settlement_mode')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN affiliate_settlement_mode TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('affiliate_credit_reserved_vnd')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN affiliate_credit_reserved_vnd INTEGER NOT NULL DEFAULT 0').run().catch(() => {});
      }
      if (!cols.has('affiliate_partnership_id')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN affiliate_partnership_id TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('bounty_id')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT DEFAULT NULL').run().catch(() => {});
      }
      if (!cols.has('bounty_proposal_id')) {
        await db.prepare('ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT DEFAULT NULL').run().catch(() => {});
      }
      _checkedSellerOrdersDbSet.add(db);
    }
  } catch {
    // Ignore on custom mock DBs that do not implement PRAGMA table_info
  }
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database is not ready.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSellerSepaySchema(env.DB);
    await ensureSellerMomoSchema(env.DB);
    await ensureSellerCryptoSchema(env.DB);
    await ensureSellerAlipaySchema(env.DB);
    await ensureSellerOrdersShippingColumns(env.DB);
    await ensureBountySchema(env.DB);

    // 1. Authenticate logged-in buyer
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to place an order.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    const buyer = auth.member;

    // 2. Parse item list (supports per-item quantity OR bundle_quote_id from custom Bundle)
    const body = (await request.json().catch(() => ({}))) as any;
    const rawShopVouchers = body?.shop_vouchers && typeof body.shop_vouchers === 'object' ? body.shop_vouchers : {};
    const reqPlatformVoucherCode = String(body?.platform_voucher_code || '').toUpperCase().trim();
    const paymentPreference = String(body?.payment_preference || '').toUpperCase().trim(); // 'CORE' | 'QR' | 'MOMO' | 'CRYPTO' | 'ALIPAY' | ''
    const singleFallbackShopVoucher = String(body?.voucher_code || '').toUpperCase().trim();

    const walletGate = await readPlatformWalletEnabledStrict(env.DB);
    const walletEnabled = walletGate.enabled;
    if (!walletEnabled) {
      if (paymentPreference === 'CORE') {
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
      if (reqPlatformVoucherCode) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PLATFORM_VOUCHER_REQUIRES_WALLET',
            error: 'Platform vouchers can only be applied while the Platform Wallet is enabled.',
            error_en: 'Platform vouchers require the platform wallet to be enabled.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }
    const bundleQuoteId = String(body?.bundle_quote_id || '').trim();
    const bountyQuoteToken = String(body?.bounty_quote_token || '').trim();
    const rawShipName = String(body?.shipping_name ?? body?.shippingName ?? body?.shipping_info?.name ?? body?.shippingInfo?.name ?? '').trim();
    const rawShipPhone = String(body?.shipping_phone ?? body?.shippingPhone ?? body?.shipping_info?.phone ?? body?.shippingInfo?.phone ?? '')
      .trim()
      .replace(/\s+/g, '');
    const rawShipAddress = String(body?.shipping_address ?? body?.shippingAddress ?? body?.shipping_info?.address ?? body?.shippingInfo?.address ?? '').trim();
    const rawShipNote = String(body?.shipping_note ?? body?.shippingNote ?? body?.shipping_info?.note ?? body?.shippingInfo?.note ?? '').trim();
    const rawShipCarrier = String(body?.shipping_carrier ?? body?.shippingCarrier ?? body?.carrier ?? 'GHTK')
      .trim()
      .toUpperCase();
    const rawClientShipFee = body?.shipping_fee ?? body?.shippingFee;

    let validatedBundle: ValidatedBundleCheckoutQuote | null = null;
    const expandedItems: Array<{
      product_id: string;
      variant_id?: string;
      variant_name?: string;
      bundle_allocated_price_core?: number;
      bundle_allocated_discount_core?: number;
      bundle_campaign_id?: string;
      bundle_quote_id?: string;
    }> = [];

    if (bundleQuoteId) {
      const hasShopVoucherInput =
        Boolean(singleFallbackShopVoucher) ||
        Object.values(rawShopVouchers).some((v) => String(v || '').trim().length > 0);
      const bVal = await validateDigitalBundleQuoteForOrder(env.DB, {
        quoteId: bundleQuoteId,
        buyerId: buyer.id,
        hasShopVoucher: hasShopVoucherInput,
        hasPlatformVoucher: Boolean(reqPlatformVoucherCode),
      });
      if (!bVal.ok || !bVal.units) {
        return new Response(
          JSON.stringify({
            success: false,
            code: bVal.code || 'BUNDLE_QUOTE_INVALID',
            error: bVal.error || 'Bundle quote is no longer valid.',
            error_en: bVal.error_en,
          }),
          { status: bVal.status || 400, headers: CORS_HEADERS }
        );
      }
      validatedBundle = bVal;
      for (const u of bVal.units) {
        expandedItems.push({
          product_id: u.product_id,
          bundle_allocated_price_core: u.allocated_price_core,
          bundle_allocated_discount_core: u.allocated_discount_core,
          bundle_campaign_id: bVal.campaignId,
          bundle_quote_id: bVal.quoteId,
        });
      }
    } else {
      const rawItems = Array.isArray(body?.items)
        ? body.items
        : body?.product_id
          ? [{ product_id: body.product_id, quantity: body.quantity || 1 }]
          : [];

      for (const entry of rawItems) {
        const prodId = String(entry?.product_id || entry?.productId || '').trim();
        if (!prodId) continue;
        const qty = Math.max(1, Math.min(20, Math.floor(Number(entry?.quantity) || 1)));
        const entryVarId = entry?.variant_id ? String(entry.variant_id).trim() : undefined;
        const entryVarName = entry?.variant_name ? String(entry.variant_name).trim() : undefined;
        for (let q = 0; q < qty; q++) {
          expandedItems.push({
            product_id: prodId,
            variant_id: entryVarId,
            variant_name: entryVarName,
          });
        }
      }
    }

    if (expandedItems.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Your cart is empty. Please select products.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (expandedItems.length > 20) {
      return new Response(
        JSON.stringify({ success: false, error: 'Each order may contain at most 20 product units.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Block EXTERNAL_LINK (409 EXTERNAL_LISTING_REDIRECT_ONLY) BEFORE handling bounty_quote_token
    {
      const uniqueProdIds = Array.from(new Set(expandedItems.map((it) => it.product_id)));
      const placeholders = uniqueProdIds.map(() => '?').join(',');
      const extRow = await env.DB.prepare(
        `SELECT id, external_platform, external_domain
         FROM seller_products
         WHERE id IN (${placeholders}) AND deleted_at IS NULL AND UPPER(COALESCE(fulfillment_mode, '')) = 'EXTERNAL_LINK'
         LIMIT 1`
      )
        .bind(...uniqueProdIds)
        .first<any>()
        .catch(() => null);
      if (extRow) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
            error: 'External link products only support redirecting to purchase directly on the destination marketplace.',
            external_platform: extRow.external_platform || null,
            external_domain: extRow.external_domain || null,
            outbound_path: `/api/out/${extRow.id}`,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    let validatedBounty: BountyQuotePayload | null = null;
    if (bountyQuoteToken) {
      const bVal = await verifyBountyQuoteToken(bountyQuoteToken, env, String(buyer.id));
      if (!bVal.ok || !bVal.data) {
        return new Response(
          JSON.stringify({
            success: false,
            code: bVal.code || 'BOUNTY_QUOTE_INVALID',
            error: bVal.error || 'Invalid Bounty quote token.',
            ...(bVal.error_en ? { error_en: bVal.error_en } : {}),
          }),
          { status: bVal.status || 400, headers: CORS_HEADERS }
        );
      }
      if (bundleQuoteId || expandedItems.length !== 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_SINGLE_ITEM_ONLY',
            error: 'Bounty orders only allow purchasing exactly 1 product with quantity 1.',
            error_en: 'Bounty checkout requires a single-item cart with quantity 1.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (expandedItems[0].product_id !== bVal.data.product_id) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_PRODUCT_MISMATCH',
            error: 'Cart product does not match the selected Bounty offer.',
            error_en: 'Cart product does not match the selected bounty proposal.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const nowCheckIso = new Date().toISOString();
      const [bountyRow, proposalRow] = await Promise.all([
        env.DB.prepare('SELECT id, buyer_member_id, status, expires_at FROM buyer_bounty_requests WHERE id = ? LIMIT 1')
          .bind(bVal.data.bounty_id)
          .first<any>(),
        env.DB.prepare('SELECT id, bounty_id, seller_id, product_id, offered_price_core, status FROM buyer_bounty_proposals WHERE id = ? AND bounty_id = ? LIMIT 1')
          .bind(bVal.data.proposal_id, bVal.data.bounty_id)
          .first<any>(),
      ]);
      if (!bountyRow) {
        return new Response(
          JSON.stringify({ success: false, code: 'BOUNTY_NOT_FOUND', error: 'Bounty request not found.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }
      if (bountyRow.status !== 'OPEN') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_ALREADY_MATCHED',
            error: 'This Bounty request has already been matched or closed.',
            error_en: 'This bounty request has already been matched or closed.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (String(bountyRow.expires_at) <= nowCheckIso) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_EXPIRED',
            error: 'This Bounty request has expired.',
            error_en: 'This bounty request has expired.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (!proposalRow || proposalRow.status !== 'PENDING') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_PROPOSAL_NOT_PENDING',
            error: 'This Bounty offer is no longer available.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      validatedBounty = bVal.data;
    }

    // Automatically release pending orders past the 15-minute expiry before checking inventory
    await checkAndExpireSellerOrdersD1(env.DB);

    // Anti-DoS inventory hoarding guard
    const pendingOrdersCount = await env.DB.prepare(`
      SELECT COUNT(*) as count FROM seller_parent_orders
      WHERE buyer_member_id = ? AND status = 'PENDING_PAYMENT' AND datetime(expires_at) > datetime('now')
    `)
      .bind(buyer.id)
      .first<any>();

    if (Number(pendingOrdersCount?.count || 0) >= 3) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'You already have 3 pending unpaid orders. Please pay for them or wait for them to expire before creating a new order.',
        }),
        { status: 429, headers: CORS_HEADERS }
      );
    }

    const [config, fxRates] = await Promise.all([
      getMarketplaceConfig(env.DB),
      getFxRates(env.DB),
    ]);
    const qrOrderExpiryMinutes = paymentPreference === 'CRYPTO' ? 30 : 15;
    const now = Date.now();
    let expiresAtMs = now + qrOrderExpiryMinutes * 60 * 1000;
    let expiresAt = new Date(expiresAtMs).toISOString();
    const nowIso = new Date(now).toISOString();

    const parentOrderId = `spord_${now}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const parentOrderCode = `CGM-P-${now.toString().slice(-6)}-${secureRandomFloat().toString(36).substring(2, 5).toUpperCase()}`;

    let totalAmount = 0;
    const childOrdersToInsert: any[] = [];
    const itemsToReserve: Array<{
      isPhysical: boolean;
      usesStockQuantity: boolean;
      sourceProductId: string;
      codeId: string | null;
      childOrderId: string;
      productName: string;
      affiliateWholesaleCore: number;
      resellerOwnerMemberId: string | null;
    }> = [];

    // Per-request cache keyed by seller_id
    const sellerSepayCache = new Map<string, SellerSepayConfigRow | null>();
    const sellerMomoCache = new Map<string, SellerMomoConfigRow | null>();
    const sellerCryptoCache = new Map<string, SellerCryptoConfigRow | null>();
    const sellerAlipayCache = new Map<string, SellerAlipayConfigRow | null>();
    const sellerUniversalQrCache = new Map<string, any[]>();
    const sellerOwnerBalanceRemaining = new Map<string, number>();
    const sellerGroupCodeMap = new Map<string, string>();
    const pickedCodeIdsInRequest = new Set<string>();

    const loadSellerSepayAndOwner = async (sellerId: string, ownerMemberId: string) => {
      if (!sellerSepayCache.has(sellerId)) {
        const cfg = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
          .bind(sellerId)
          .first<SellerSepayConfigRow>();
        sellerSepayCache.set(sellerId, cfg || null);
      }
      if (!sellerMomoCache.has(sellerId)) {
        const mCfg = await env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
          .bind(sellerId)
          .first<SellerMomoConfigRow>();
        sellerMomoCache.set(sellerId, mCfg || null);
      }
      if (!sellerCryptoCache.has(sellerId)) {
        const cCfg = await env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
          .bind(sellerId)
          .first<SellerCryptoConfigRow>()
          .catch(() => null);
        sellerCryptoCache.set(sellerId, cCfg || null);
      }
      if (!sellerAlipayCache.has(sellerId)) {
        const aCfg = await env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
          .bind(sellerId)
          .first<SellerAlipayConfigRow>()
          .catch(() => null);
        sellerAlipayCache.set(sellerId, aCfg || null);
      }
      if (!sellerUniversalQrCache.has(sellerId)) {
        try {
          const uqrRows = await env.DB.prepare(`
            SELECT id, provider_code, preset_code, engine_type, display_label, settlement_currency, match_mode, priority_order
            FROM seller_qr_gateways
            WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0
            ORDER BY priority_order ASC, created_at ASC
          `)
            .bind(sellerId)
            .all<any>();
          sellerUniversalQrCache.set(
            sellerId,
            (uqrRows?.results || []).map((g: any) => ({
              id: g.id,
              provider_code: g.provider_code,
              preset_code: g.preset_code || '',
              engine_type: g.engine_type,
              display_label: g.display_label,
              settlement_currency: String(g.settlement_currency || 'VND').toUpperCase(),
              match_mode: g.match_mode,
            }))
          );
        } catch {
          sellerUniversalQrCache.set(sellerId, []);
        }
      }
      if (!sellerOwnerBalanceRemaining.has(ownerMemberId)) {
        const ownerRow = await env.DB.prepare('SELECT COALESCE(balance, 0) as balance FROM members WHERE id = ? LIMIT 1')
          .bind(ownerMemberId)
          .first<{ balance: number }>();
        sellerOwnerBalanceRemaining.set(ownerMemberId, Number(ownerRow?.balance || 0));
      }
      if (!sellerGroupCodeMap.has(sellerId)) {
        sellerGroupCodeMap.set(sellerId, generateShopQrGroupCode(now + sellerGroupCodeMap.size));
      }
      return {
        sepayCfg: sellerSepayCache.get(sellerId) || null,
        momoCfg: sellerMomoCache.get(sellerId) || null,
        cryptoCfg: sellerCryptoCache.get(sellerId) || null,
        alipayCfg: sellerAlipayCache.get(sellerId) || null,
        uqrGateways: sellerUniversalQrCache.get(sellerId) || [],
        ownerBal: sellerOwnerBalanceRemaining.get(ownerMemberId) || 0,
        shopGroupCode: sellerGroupCodeMap.get(sellerId)!,
      };
    };

    // 3. Validate each product unit & evaluate per-store direct SePay QR eligibility
    for (const item of expandedItems) {
      const prodId = item.product_id;

      const product = await env.DB.prepare(`
        SELECT sp.*, s.owner_member_id, s.name as seller_name, s.status as seller_status, s.is_vacation, s.deleted_at as seller_deleted_at
        FROM seller_products sp
        JOIN sellers s ON sp.seller_id = s.id
        WHERE sp.id = ? AND sp.deleted_at IS NULL LIMIT 1
      `)
        .bind(prodId)
        .first<any>();

      if (!product) {
        return new Response(
          JSON.stringify({ success: false, error: `Product (${prodId}) does not exist or has been deleted.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (String(product.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
            error: 'External link products only support redirecting to purchase directly on the destination marketplace.',
            external_platform: product.external_platform || null,
            external_domain: product.external_domain || null,
            outbound_path: `/api/out/${prodId}`,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      if (product.owner_member_id === buyer.id) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `You cannot purchase products from your own store ("${product.seller_name}").`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (product.status !== 'APPROVED') {
        return new Response(
          JSON.stringify({ success: false, error: `Product "${product.name}" has not been approved for sale.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (Number(product.is_paused || 0) === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PRODUCT_PAUSED',
            error: `Product "${product.name}" is currently suspended.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (!product.seller_deleted_at) {
        const sellerExpCheck = await enforceSellerNotExpired(
          env.DB,
          {
            id: product.seller_id,
            name: product.seller_name,
            owner_member_id: product.owner_member_id,
            status: product.seller_status,
          },
          env
        );
        if (!sellerExpCheck.allowed) {
          return new Response(
            JSON.stringify({
              success: false,
              code: sellerExpCheck.code || 'SELLER_TRIAL_EXPIRED',
              error: sellerExpCheck.error || `Store "${product.seller_name}" subscription has expired.`,
              error_en: sellerExpCheck.error_en,
            }),
            { status: sellerExpCheck.httpStatus || 403, headers: CORS_HEADERS }
          );
        }
      }

      if (product.seller_deleted_at || (product.seller_status !== 'ACTIVE' && product.seller_status !== 'TRIAL')) {
        return new Response(
          JSON.stringify({ success: false, error: `Store "${product.seller_name}" is not currently open for sales.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (product.is_vacation === 1) {
        return new Response(
          JSON.stringify({ success: false, error: `Store "${product.seller_name}" is currently on vacation.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // Validate inter-shop Affiliate resale product
      const isAffiliate = product.is_affiliate === 1 && Boolean(product.origin_product_id);
      const sourceProductId = isAffiliate ? product.origin_product_id : product.id;
      const supplierSellerId = isAffiliate ? product.origin_seller_id : null;
      let affiliateBreakdownJson: string | null = null;
      let affCalcInput: {
        basePrice: number;
        markupType: 'PERCENT' | 'FIXED';
        markupValue: number;
        discountPct: number;
        commissionPct: number;
        isPhysical: boolean;
        mapPrice: number;
        priceMode: 'FORMULA' | 'LOCKED';
        lockedPrice: number | null;
      } | null = null;
      let origProd: any = null;
      let affiliateWholesaleNeeded = 0;
      let affDirectMode = false;
      let affiliatePartnershipId: string | null = null;
      let affiliateSettlementMode: AffiliateSettlementMode | null = null;
      let gatewayPayeeSellerId: string = product.seller_id;
      let gatewayPayeeSellerName: string = product.seller_name;
      let gatewayPayeeOwnerMemberId: string = product.owner_member_id;
      let affiliateCreditReservedVnd = 0;
      let affWholesalePriceVnd = 0;
      let affCommissionPct = 0;
      let affCreditLimitVnd = 0;
      let affOpenDebtVnd = 0;

      if (isAffiliate) {
        const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
        if (!affOp.allowed) {
          return affOp.response;
        }
        affDirectMode = !affOp.walletEnabled && affOp.directEnabled;
        if (!config.affiliate_enabled) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Product "${product.name}" is an inter-shop affiliate listing currently paused by an Administrator.`,
              code: 'AFFILIATE_DISABLED',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        origProd = await env.DB.prepare(
          'SELECT id, seller_id, price_core, resell_enabled, resell_discount_pct, resell_commission_pct, resell_map_price, product_type, stock_quantity, deleted_at, status, COALESCE(is_paused, 0) as is_paused, COALESCE(is_affiliate, 0) as is_affiliate, origin_product_id FROM seller_products WHERE id = ? LIMIT 1'
        )
          .bind(product.origin_product_id)
          .first<any>();

        const listing = await env.DB.prepare(
          'SELECT id, partnership_id, markup_type, markup_value, price_mode, locked_price, status, price_warning FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1'
        )
          .bind(product.id)
          .first<any>();

        if (
          !origProd ||
          origProd.deleted_at ||
          origProd.resell_enabled !== 1 ||
          (origProd.status && origProd.status !== 'APPROVED') ||
          Number(origProd.is_paused || 0) === 1
        ) {
          return new Response(
            JSON.stringify({ success: false, error: `Product "${product.name}" is no longer offered for resale by the Supplier.`, code: 'SUPPLIER_DISABLED' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        if (Number(origProd.is_affiliate || 0) === 1 || origProd.origin_product_id) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Product "${product.name}" violates the single-tier resale policy.`,
              code: 'MULTI_TIER_RESELL_FORBIDDEN',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        if (origProd.seller_id === product.seller_id) {
          return new Response(
            JSON.stringify({
              success: false,
              error: `Store "${product.seller_name}" cannot resell its own product.`,
              code: 'SELF_PARTNERSHIP_FORBIDDEN',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const supplierSeller = origProd.seller_id
          ? await env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1')
              .bind(origProd.seller_id)
              .first<any>()
          : null;
        if (supplierSeller && !supplierSeller.deleted_at) {
          const supExpCheck = await enforceSellerNotExpired(env.DB, supplierSeller, env);
          if (!supExpCheck.allowed) {
            return new Response(
              JSON.stringify({
                success: false,
                code: supExpCheck.code || 'SELLER_TRIAL_EXPIRED',
                error: `The Supplier store for "${product.name}" has an expired subscription.`,
                error_en: supExpCheck.error_en,
              }),
              { status: supExpCheck.httpStatus || 403, headers: CORS_HEADERS }
            );
          }
        }
        if (
          !supplierSeller ||
          supplierSeller.deleted_at ||
          (supplierSeller.status !== 'ACTIVE' && supplierSeller.status !== 'TRIAL') ||
          Number(supplierSeller.is_vacation || 0) === 1
        ) {
          return new Response(
            JSON.stringify({ success: false, error: `The Supplier store for "${product.name}" is not currently active.`, code: 'SUPPLIER_DISABLED' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        if (!listing || listing.status !== 'ACTIVE' || listing.price_warning === 'ANTI_LOSS_PAUSED') {
          const isAntiLoss = listing?.price_warning === 'ANTI_LOSS_PAUSED';
          const isListingOos = listing?.status === 'OUT_OF_STOCK';
          return new Response(
            JSON.stringify({
              success: false,
              error: isAntiLoss
                ? `Product "${product.name}" is temporarily paused for anti-loss protection due to a wholesale price change.`
                : isListingOos
                  ? `Product "${product.name}" is temporarily out of stock at the Supplier.`
                  : `Resale product "${product.name}" is temporarily unavailable.`,
              code: isAntiLoss ? 'ANTI_LOSS_PAUSED' : isListingOos ? 'OUT_OF_STOCK' : 'AFFILIATE_LISTING_PAUSED',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const partnership = await env.DB.prepare(`
          SELECT id, status,
                 COALESCE(settlement_mode, 'SUPPLIER_DIRECT') AS settlement_mode,
                 COALESCE(reseller_credit_limit_vnd, 0) AS reseller_credit_limit_vnd,
                 COALESCE(open_reseller_debt_vnd, 0) AS open_reseller_debt_vnd,
                 COALESCE(settlement_paused, 0) AS settlement_paused
          FROM seller_affiliate_partnerships
          WHERE id = ? LIMIT 1
        `)
          .bind(listing.partnership_id)
          .first<any>();

        if (!partnership || partnership.status !== 'APPROVED') {
          return new Response(
            JSON.stringify({
              success: false,
              error: `The resale partnership for "${product.name}" is not approved or has been suspended.`,
              code: 'PARTNERSHIP_NOT_APPROVED',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        affiliatePartnershipId = String(partnership.id || listing.partnership_id || '');
        if (affDirectMode && Number(partnership.settlement_paused || 0) === 1) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'AFFILIATE_SETTLEMENT_PAUSED',
              error: `Direct debt settlement for the resale partnership of "${product.name}" is currently paused.`,
              error_en: 'Direct affiliate settlement is currently paused for this partnership.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }

        affCalcInput = {
          basePrice: Number(origProd.price_core) || 0,
          markupType: listing.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT',
          markupValue: Number(listing.markup_value) || 0,
          discountPct: Number(origProd.resell_discount_pct) || 0,
          commissionPct: Number(origProd.resell_commission_pct) || 0,
          isPhysical: String(origProd.product_type || '').toLowerCase() === 'physical',
          mapPrice: Number(origProd.resell_map_price) || 0,
          priceMode: listing.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA',
          lockedPrice: listing.locked_price ?? null,
        };
        const split = calculate3WaySplit({
          ...affCalcInput,
          // Direct settlement mode uses 0% fee; legacy wallet mode uses direct_sepay_fee_pct
          digitalFeePct: affDirectMode ? 0 : config.direct_sepay_fee_pct,
          physicalFeePct: affDirectMode ? 0 : config.direct_sepay_fee_pct,
        });

        if (affDirectMode) {
          const baseOriginPrice = Number(origProd.price_core) || 0;
          const discPct = Math.min(100, Math.max(0, Number(origProd.resell_discount_pct) || 0));
          affCommissionPct = Math.min(100, Math.max(0, Number(origProd.resell_commission_pct) || 0));
          affWholesalePriceVnd = Math.max(0, Math.round(baseOriginPrice * (1 - discPct / 100)));

          const directSplit = computeDirectAffiliateSplit({
            sellingPriceVnd: split.sellingPrice,
            wholesalePriceVnd: affWholesalePriceVnd,
            commissionRatePct: affCommissionPct,
            platformWalletEnabled: false,
            platformFeePct: 0,
          });

          if (
            config.affiliate_auto_pause_on_loss &&
            (directSplit.resellerPayoutVnd < 0 || directSplit.sellingPriceVnd < affWholesalePriceVnd)
          ) {
            return new Response(
              JSON.stringify({
                success: false,
                error: `Product "${product.name}" is paused for anti-loss protection because its sale price is below Supplier wholesale cost.`,
                code: 'ANTI_LOSS_PAUSED',
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }

          affiliateSettlementMode =
            String(partnership.settlement_mode || 'SUPPLIER_DIRECT').toUpperCase() === 'RESELLER_DIRECT'
              ? 'RESELLER_DIRECT'
              : 'SUPPLIER_DIRECT';
          affCreditLimitVnd = Number(partnership.reseller_credit_limit_vnd || 0);
          affOpenDebtVnd = Number(partnership.open_reseller_debt_vnd || 0);

          if (affiliateSettlementMode === 'RESELLER_DIRECT') {
            gatewayPayeeSellerId = product.seller_id;
            gatewayPayeeSellerName = product.seller_name;
            gatewayPayeeOwnerMemberId = product.owner_member_id;
            affiliateCreditReservedVnd = Math.max(0, Math.round(Number(directSplit.supplierPayoutVnd || 0)));
          } else {
            gatewayPayeeSellerId = supplierSeller.id;
            gatewayPayeeSellerName = supplierSeller.name;
            gatewayPayeeOwnerMemberId = supplierSeller.owner_member_id;
            affiliateCreditReservedVnd = 0;
          }

          affiliateWholesaleNeeded = 0;
          affiliateBreakdownJson = JSON.stringify({
            ...directSplit,
            partnership_id: affiliatePartnershipId,
            settlement_mode: affiliateSettlementMode,
          });
          (product as any).__liveAffiliateSellingPrice = directSplit.sellingPriceVnd;
        } else {
          if (config.affiliate_auto_pause_on_loss && (split.resellerPayout < 0 || split.sellingPrice < Number(origProd.price_core))) {
            return new Response(
              JSON.stringify({
                success: false,
                error: `Product "${product.name}" is paused for anti-loss protection because its sale price is below Supplier base cost.`,
                code: 'ANTI_LOSS_PAUSED',
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }

          affiliateWholesaleNeeded = Math.max(0, Math.round(Number(split.supplierPayout || 0)));
          affiliateBreakdownJson = JSON.stringify({
            ...split,
            partnership_id: affiliatePartnershipId,
          });
          (product as any).__liveAffiliateSellingPrice = split.sellingPrice;
        }
      }

      const { sepayCfg, momoCfg, cryptoCfg, alipayCfg, uqrGateways, ownerBal, shopGroupCode } = await loadSellerSepayAndOwner(
        gatewayPayeeSellerId,
        gatewayPayeeOwnerMemberId
      );

      // Check direct SePay QR, MoMo, Crypto & Alipay eligibility for the payee store (payeeSellerId)
      const eligibility = evaluateSellerQrEligibility({
        sepayConfig: sepayCfg,
        marketplaceConfig: config,
        isAffiliate,
        wholesaleNeededCore: isAffiliate && affDirectMode ? 0 : affiliateWholesaleNeeded,
        sellerOwnerCoreBalance: isAffiliate && affDirectMode ? 0 : ownerBal,
        skipCoreWholesaleCheck: isAffiliate && affDirectMode,
        directSettlementMode: affiliateSettlementMode,
      });
      const momoEligibility = evaluateSellerMomoEligibility({
        momoConfig: momoCfg,
        marketplaceConfig: config,
        isAffiliate,
        wholesaleNeededCore: isAffiliate && affDirectMode ? 0 : affiliateWholesaleNeeded,
        sellerOwnerCoreBalance: isAffiliate && affDirectMode ? 0 : ownerBal,
        skipCoreWholesaleCheck: isAffiliate && affDirectMode,
        directSettlementMode: affiliateSettlementMode,
      });
      const cryptoEligibility = evaluateSellerCryptoEligibility({
        cryptoConfig: cryptoCfg,
        marketplaceConfig: config,
        isAffiliate,
        wholesaleNeededCore: isAffiliate && affDirectMode ? 0 : affiliateWholesaleNeeded,
        sellerOwnerCoreBalance: isAffiliate && affDirectMode ? 0 : ownerBal,
        skipCoreWholesaleCheck: isAffiliate && affDirectMode,
        directSettlementMode: affiliateSettlementMode,
      });
      const alipayEligibility = evaluateSellerAlipayEligibility({
        alipayConfig: alipayCfg,
        marketplaceConfig: config,
        isAffiliate,
        wholesaleNeededCore: isAffiliate && affDirectMode ? 0 : affiliateWholesaleNeeded,
        sellerOwnerCoreBalance: isAffiliate && affDirectMode ? 0 : ownerBal,
        skipCoreWholesaleCheck: isAffiliate && affDirectMode,
        directSettlementMode: affiliateSettlementMode,
      });

      const qrAllowedForItem = eligibility.eligible;
      const momoAllowedForItem = momoEligibility.eligible;
      const cryptoAllowedForItem = cryptoEligibility.eligible;
      const alipayAllowedForItem = alipayEligibility.eligible;
      const uqrAllowedForItem =
        uqrGateways.length > 0 && (!isAffiliate || affDirectMode || ownerBal >= affiliateWholesaleNeeded);
      if (
        !walletEnabled &&
        !qrAllowedForItem &&
        !momoAllowedForItem &&
        !cryptoAllowedForItem &&
        !alipayAllowedForItem &&
        !uqrAllowedForItem
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_DIRECT_GATEWAY_REQUIRED',
            error: `Store "${product.seller_name || product.name}" has no direct payment gateway enabled (VietQR, Universal QR, MoMo, Crypto, Alipay) while the Platform Wallet is disabled.`,
            error_en: 'A seller direct payment gateway (VietQR, Universal QR, MoMo, Crypto, or Alipay) is required while platform wallet is disabled.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (String(product.billing_mode || '').toUpperCase() === 'POSTPAID_DAILY') {
        const trustGate = await evaluatePostpaidTrustEligibility(env.DB, String(buyer.id));
        if (!trustGate.allowed) {
          return new Response(
            JSON.stringify({
              success: false,
              error: trustGate.error || `Pay-after-use product "${product.name}" requires Trust Score >= ${POSTPAID_MIN_TRUST_SCORE}.`,
              code: trustGate.code || 'POSTPAID_TRUST_THRESHOLD_REQUIRED',
              trust_score: trustGate.trustScore,
              required_score: POSTPAID_MIN_TRUST_SCORE,
            }),
            { status: 403, headers: CORS_HEADERS }
          );
        }
      }
      if (product.billing_mode && product.billing_mode !== 'ONE_TIME' && !qrAllowedForItem) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Recurring billing product "${product.name}" requires a valid Direct SePay gateway enabled on the store.`,
            code: 'DIRECT_SEPAY_REQUIRED_FOR_DAILY_BILLING',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const willUseCoreExplicitOrPlatform =
        walletEnabled && (paymentPreference === 'CORE' || Boolean(String(body?.platform_voucher_code || '').trim()));
      const preferMomo = paymentPreference === 'MOMO' && momoAllowedForItem;
      const preferCrypto = paymentPreference === 'CRYPTO' && cryptoAllowedForItem;
      const preferAlipay = paymentPreference === 'ALIPAY' && alipayAllowedForItem;
      const explicitNonSepayDirect = preferMomo || preferCrypto || preferAlipay;

      const willUseDirectSepay = !willUseCoreExplicitOrPlatform && !explicitNonSepayDirect && qrAllowedForItem;
      const routeToDirectMomo =
        !willUseCoreExplicitOrPlatform &&
        (preferMomo || (!explicitNonSepayDirect && !willUseDirectSepay && !walletEnabled && momoAllowedForItem));
      const routeToDirectCrypto =
        !willUseCoreExplicitOrPlatform &&
        !willUseDirectSepay &&
        !routeToDirectMomo &&
        (preferCrypto || (!explicitNonSepayDirect && !walletEnabled && cryptoAllowedForItem));
      const routeToDirectAlipay =
        !willUseCoreExplicitOrPlatform &&
        !willUseDirectSepay &&
        !routeToDirectMomo &&
        !routeToDirectCrypto &&
        (preferAlipay || (!explicitNonSepayDirect && !walletEnabled && alipayAllowedForItem));
      const willUseDirectMomo = routeToDirectMomo;
      const affiliateWholesaleToReserve =
        (willUseDirectSepay || willUseDirectMomo || routeToDirectCrypto || routeToDirectAlipay) &&
        isAffiliate &&
        !affDirectMode
          ? willUseDirectSepay
            ? eligibility.wholesaleReserveCore
            : affiliateWholesaleNeeded
          : 0;
      if (affiliateWholesaleToReserve > 0) {
        sellerOwnerBalanceRemaining.set(product.owner_member_id, ownerBal - affiliateWholesaleToReserve);
      }

      const isPhysical =
        String((isAffiliate ? origProd?.product_type : product.product_type) || product.product_type || '').toLowerCase() ===
        'physical';
      const effFulfillMode = String(
        (isAffiliate ? origProd?.fulfillment_mode : product.fulfillment_mode) || product.fulfillment_mode || ''
      ).toUpperCase();
      const isManualService = !isPhysical && effFulfillMode === 'MANUAL_SERVICE';
      let isR2File = !isPhysical && effFulfillMode === 'R2_FILE';
      let isRemoteMcp = !isPhysical && effFulfillMode === 'REMOTE_MCP';
      if (!isPhysical && !isManualService && !isR2File && !isRemoteMcp) {
        const dcRow = await env.DB.prepare(
          'SELECT delivery_mode FROM seller_product_digital_configs WHERE product_id = ? LIMIT 1'
        )
          .bind(sourceProductId)
          .first<{ delivery_mode?: string }>()
          .catch(() => null);
        const digMode = String(dcRow?.delivery_mode || '').toUpperCase();
        if (digMode === 'R2_FILE') {
          isR2File = true;
        } else if (digMode === 'REMOTE_MCP') {
          isRemoteMcp = true;
        }
      }
      const usesStockQuantity = isPhysical || isManualService;

      let availableCode: any = null;
      if (usesStockQuantity) {
        const currentStock = Number((isAffiliate ? origProd?.stock_quantity : product.stock_quantity) || 0);
        if (currentStock < 1) {
          return new Response(
            JSON.stringify({
              success: false,
              error: isPhysical
                ? `Physical product "${product.name}" is temporarily out of stock.`
                : `Service "${product.name}" is temporarily out of available slots/stock.`,
              code: 'OUT_OF_STOCK',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      } else if (isR2File) {
        const latestRel = await getLatestActiveReleaseForProduct(env.DB, sourceProductId);
        if (!latestRel) {
          return new Response(
            JSON.stringify({
              success: false,
              code: validatedBundle ? 'BUNDLE_INSUFFICIENT_STOCK' : 'OUT_OF_STOCK',
              error: `Digital file product "${product.name}" does not have an ACTIVE release yet.`,
            }),
            { status: validatedBundle ? 409 : 400, headers: CORS_HEADERS }
          );
        }
      } else if (isRemoteMcp) {
        // REMOTE_MCP provisions credentials dynamically via seller MCP endpoint after payment settlement
        availableCode = null;
      } else {
        const codesRes = await env.DB.prepare(`
          SELECT id FROM seller_codes
          WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
          ORDER BY created_at ASC LIMIT 25
        `)
          .bind(sourceProductId)
          .all<{ id: string }>();

        availableCode = (codesRes?.results || []).find((c) => !pickedCodeIdsInRequest.has(c.id)) || null;
        if (!availableCode) {
          return new Response(
            JSON.stringify({
              success: false,
              code: validatedBundle ? 'BUNDLE_INSUFFICIENT_STOCK' : 'OUT_OF_STOCK',
              error: validatedBundle
                ? `Bundle item "${product.name}" just ran out of available codes. Please choose another item.`
                : `Product "${product.name}" is temporarily out of stock codes.`,
            }),
            { status: validatedBundle ? 409 : 400, headers: CORS_HEADERS }
          );
        }
        pickedCodeIdsInRequest.add(availableCode.id);
      }

      const childOrderId = `sord_${now}_${childOrdersToInsert.length}_${secureRandomFloat().toString(36).substring(2, 6)}`;
      const childOrderCode = `ORD-QR-S-${now.toString().slice(-6)}-${secureRandomFloat().toString(36).substring(2, 5).toUpperCase()}`;
      let variantResolvedPrice: number | null = null;
      let variantResolvedName: string | undefined = item.variant_name;
      if (!isAffiliate && item.bundle_allocated_price_core === undefined && product.variants_json) {
        let parsedVars: any = null;
        try {
          parsedVars = JSON.parse(String(product.variants_json));
        } catch {}
        if (Array.isArray(parsedVars) && parsedVars.length > 0) {
          const reqVarKey = String(item.variant_id || item.variant_name || '').trim();
          const matchedVar = reqVarKey
            ? parsedVars.find((v: any) => String(v?.id || '') === reqVarKey || String(v?.name || '').trim() === reqVarKey)
            : null;
          if (!matchedVar) {
            return new Response(
              JSON.stringify({
                success: false,
                code: 'INVALID_PRODUCT_VARIANT',
                error: `Please select a valid variant for product "${product.name}".`,
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
          if (
            matchedVar.stock_quantity !== undefined &&
            matchedVar.stock_quantity !== null &&
            Number(matchedVar.stock_quantity) < 1
          ) {
            return new Response(
              JSON.stringify({
                success: false,
                code: 'VARIANT_OUT_OF_STOCK',
                error: `Variant "${matchedVar.name || reqVarKey}" of "${product.name}" is temporarily out of stock.`,
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
          if (Number(matchedVar.price_core) > 0) {
            variantResolvedPrice = Number(matchedVar.price_core);
          }
          if (matchedVar.name) {
            variantResolvedName = String(matchedVar.name);
          }
        }
      }
      const grossPriceCore =
        isAffiliate && Number.isFinite(Number((product as any).__liveAffiliateSellingPrice))
          ? Number((product as any).__liveAffiliateSellingPrice)
          : variantResolvedPrice !== null
            ? variantResolvedPrice
            : Number(product.price_core) || 0;
      const isBundleItem = item.bundle_allocated_price_core !== undefined;
      if (isBundleItem && isAffiliate) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BUNDLE_AFFILIATE_FORBIDDEN',
            error: 'Combo/Bundle discounts are not supported for inter-shop Affiliate products.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (validatedBounty && (product.seller_id !== validatedBounty.seller_id || isAffiliate)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_PRODUCT_MISMATCH',
            error: 'Product does not match the Bounty bidding store.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const priceCore = validatedBounty
        ? Number(validatedBounty.offered_price_core)
        : isBundleItem
          ? Number(item.bundle_allocated_price_core)
          : grossPriceCore;
      const bundleDiscountCore = isBundleItem ? Math.max(0, Number(item.bundle_allocated_discount_core || 0)) : 0;
      totalAmount += priceCore;

      const sellerPrefix = sepayCfg?.payment_prefix || 'SHP';
      const transferContent = qrAllowedForItem ? `${sellerPrefix} ${shopGroupCode}` : null;

      childOrdersToInsert.push({
        id: childOrderId,
        order_code: childOrderCode,
        parent_order_id: parentOrderId,
        seller_id: product.seller_id,
        seller_name: product.seller_name,
        seller_owner_member_id: product.owner_member_id,
        product_id: product.id,
        product_name: product.name,
        product_type: isPhysical ? 'physical' : 'digital',
        game_slug: product.game_slug,
        code_id: availableCode ? availableCode.id : null,
        price_core: priceCore,
        status: 'PENDING_PAYMENT',
        payment_method: willUseDirectSepay
          ? 'QR_SEPAY'
          : routeToDirectMomo
            ? 'MOMO_DIRECT'
            : routeToDirectCrypto
              ? 'CRYPTO_DIRECT'
              : routeToDirectAlipay
                ? 'ALIPAY_DIRECT'
                : 'CORE',
        payment_channel: willUseDirectSepay
          ? 'DIRECT_SEPAY'
          : routeToDirectMomo
            ? 'DIRECT_MOMO'
            : routeToDirectCrypto
              ? 'DIRECT_CRYPTO'
              : routeToDirectAlipay
                ? 'DIRECT_ALIPAY'
                : 'CORE',
        shop_qr_group_code:
          qrAllowedForItem || momoAllowedForItem || cryptoAllowedForItem || alipayAllowedForItem
            ? shopGroupCode
            : null,
        expires_at: expiresAt,
        qr_allowed: qrAllowedForItem,
        qr_ineligible_reason: eligibility.reason || null,
        momo_allowed: momoAllowedForItem,
        momo_ineligible_reason: momoEligibility.reason || null,
        crypto_allowed: cryptoAllowedForItem,
        crypto_ineligible_reason: cryptoEligibility.reason || null,
        alipay_allowed: alipayAllowedForItem,
        alipay_ineligible_reason: alipayEligibility.reason || null,
        qr_content: transferContent,
        bank_name: qrAllowedForItem ? sepayCfg?.bank_name || '' : '',
        account_number: qrAllowedForItem ? sepayCfg?.account_number || '' : '',
        bank_account: qrAllowedForItem ? sepayCfg?.account_holder || '' : '',
        has_api_token: Boolean(sepayCfg?.api_token_encrypted),
        is_affiliate_order: isAffiliate ? 1 : 0,
        affiliate_breakdown: affiliateBreakdownJson,
        _affCalcInput: affCalcInput,
        _affDirectMode: isAffiliate && affDirectMode,
        _affWholesalePriceVnd: affWholesalePriceVnd,
        _affCommissionPct: affCommissionPct,
        _affCreditLimitVnd: affCreditLimitVnd,
        _affOpenDebtVnd: affOpenDebtVnd,
        supplier_seller_id: supplierSellerId,
        affiliate_partnership_id: affiliatePartnershipId,
        gateway_payee_seller_id: isAffiliate && affDirectMode ? gatewayPayeeSellerId : null,
        payee_seller_name: isAffiliate && affDirectMode ? gatewayPayeeSellerName : product.seller_name,
        affiliate_settlement_mode: isAffiliate && affDirectMode ? affiliateSettlementMode : null,
        affiliate_credit_reserved_vnd: isAffiliate && affDirectMode ? affiliateCreditReservedVnd : 0,
        affiliate_wholesale_reserved_core: affiliateWholesaleToReserve,
        shop_category: product.shop_category || product.game_slug || '',
        gross_price_core: grossPriceCore,
        discount_core: bundleDiscountCore,
        voucher_code: null as string | null,
        platform_voucher_code: null as string | null,
        platform_discount_core: 0,
        bundle_campaign_id: item.bundle_campaign_id || null,
        bundle_quote_id: item.bundle_quote_id || null,
        bounty_id: validatedBounty ? validatedBounty.bounty_id : null,
        bounty_proposal_id: validatedBounty ? validatedBounty.proposal_id : null,
        variant_id: item.variant_id || null,
        variant_name: variantResolvedName || null,
        unit_price_before_ship_core: priceCore,
        shipping_fee_allocated: 0,
        shipping_address: null as string | null,
        shipping_carrier: null as string | null,
        fulfillment_note: null as string | null,
        buyer_note: null as string | null,
        selected_variant_json: null as string | null,
        contract_snapshot_json: JSON.stringify(
          buildOrderContractSnapshot({
            product,
            paymentChannel: willUseDirectSepay
              ? 'DIRECT_SEPAY'
              : routeToDirectMomo
                ? 'DIRECT_MOMO'
                : routeToDirectCrypto
                  ? 'DIRECT_CRYPTO'
                  : routeToDirectAlipay
                    ? 'DIRECT_ALIPAY'
                    : 'CORE',
            nowIso,
          })
        ),
      });

      itemsToReserve.push({
        isPhysical,
        usesStockQuantity,
        sourceProductId,
        codeId: availableCode ? availableCode.id : null,
        childOrderId,
        productName: product.name,
        affiliateWholesaleCore: affiliateWholesaleToReserve,
        resellerOwnerMemberId: affiliateWholesaleToReserve > 0 ? product.owner_member_id : null,
      });
    }

    if (childOrdersToInsert.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unable to create an order from the selected items.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const hasAnyPhysical = childOrdersToInsert.some((co) => co.product_type === 'physical');
    if (hasAnyPhysical) {
      if (
        rawShipName.length < 2 ||
        !/^(0|\+84)[35789][0-9]{8}$/.test(rawShipPhone) ||
        rawShipAddress.length < 6
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MISSING_PHYSICAL_SHIPPING_INFO',
            error:
              'Physical orders require full recipient name, a valid VN mobile phone number, and a detailed shipping address (at least 6 characters).',
            error_en:
              'Physical orders require recipient full name, a valid Vietnam mobile phone number, and a detailed delivery address (at least 6 characters).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // 3a. Check store scam-risk warnings (Waves 2-3: BLOCKED returns 403, HIGH requires acknowledgement 400 -> log audit)
    const acknowledgedSellerIds = Array.isArray(body?.risk_acknowledged_seller_ids)
      ? body.risk_acknowledged_seller_ids.map((s: any) => String(s || '').trim()).filter(Boolean)
      : [];
    const acknowledgeHighRisk = Boolean(body?.acknowledge_high_risk || body?.acknowledged_high_risk);
    const riskGate = await enforceBuyerCheckoutRiskGate({
      db: env.DB,
      sellerIds: Array.from(new Set(childOrdersToInsert.map((co) => co.seller_id))),
      acknowledgedSellerIds,
      acknowledgeHighRisk,
    });
    if (!riskGate.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          error: riskGate.error,
          code: riskGate.code,
          blocked_seller_ids: riskGate.blocked_seller_ids || [],
          requires_ack_seller_ids: riskGate.requires_ack_seller_ids || [],
          risks: riskGate.risksBySeller,
        }),
        { status: riskGate.httpStatus || 403, headers: CORS_HEADERS }
      );
    }
    const clientIpHash = await computeClientIpHash(request, env as any);

    // 3b. Apply per-store Shop Vouchers & Platform Voucher (Core Wallet only)
    const shopVouchersInput = new Map<string, string>();
    for (const [k, v] of Object.entries(rawShopVouchers)) {
      const sId = String(k || '').trim();
      const code = String(v || '').toUpperCase().trim();
      if (sId && code) shopVouchersInput.set(sId, code);
    }
    const distinctSellerIds = Array.from(new Set(childOrdersToInsert.map((co) => co.seller_id)));
    if (singleFallbackShopVoucher && distinctSellerIds.length === 1 && !shopVouchersInput.has(distinctSellerIds[0])) {
      shopVouchersInput.set(distinctSellerIds[0], singleFallbackShopVoucher);
    }

    const appliedShopVouchersToClaim: Array<{
      sellerId: string;
      voucher: any;
      discountCore: number;
      anchorOrderId: string;
    }> = [];

    for (const [sellerId, shopCode] of shopVouchersInput.entries()) {
      const shopOrders = childOrdersToInsert.filter((co) => co.seller_id === sellerId);
      if (shopOrders.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: `Shop voucher "${shopCode}" does not match any store in your cart.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const eligibleOrders = shopOrders.filter((co) => !co.is_affiliate_order);
      if (eligibleOrders.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: `Shop voucher "${shopCode}" does not apply to Affiliate products.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const shopVal = await validateSellerVoucherForItems(env.DB, {
        sellerId,
        code: shopCode,
        memberId: buyer.id,
        items: eligibleOrders.map((co) => ({
          product_id: co.product_id,
          price_core: co.price_core,
          quantity: 1,
          shop_category: co.shop_category || co.game_slug || '',
        })),
      });
      if (!shopVal.valid || !shopVal.voucher) {
        return new Response(
          JSON.stringify({ success: false, error: shopVal.error || `Shop voucher "${shopCode}" is invalid.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const matchedSet = new Set(shopVal.matchedProductIds || []);
      const targetOrders = eligibleOrders.filter((co) => matchedSet.size === 0 || matchedSet.has(co.product_id));
      const sumTargetPostBundle = targetOrders.reduce((s, co) => s + Number(co.price_core || 0), 0);
      const maxAllowableDiscount = Math.max(0, sumTargetPostBundle - targetOrders.length);
      const totalShopDiscount = Math.max(0, Math.min(maxAllowableDiscount, shopVal.discountCore));
      const shopDiscountAdded = new Map<string, number>();

      if (totalShopDiscount > 0 && targetOrders.length > 0 && sumTargetPostBundle > 0) {
        let remaining = totalShopDiscount;
        for (let i = 0; i < targetOrders.length; i++) {
          const co = targetOrders[i];
          const basePostBundle = Number(co.price_core || 0);
          const maxForUnit = Math.max(0, basePostBundle - 1);
          let share =
            i === targetOrders.length - 1
              ? remaining
              : Math.min(remaining, Math.floor((totalShopDiscount * basePostBundle) / sumTargetPostBundle));
          share = Math.max(0, Math.min(maxForUnit, share));
          co.discount_core = Math.max(0, Number(co.discount_core || 0)) + share;
          co.price_core = Math.max(1, basePostBundle - share);
          co.voucher_code = shopVal.voucher.code;
          shopDiscountAdded.set(co.id, (shopDiscountAdded.get(co.id) || 0) + share);
          remaining -= share;
        }
        // Reconcile rounding dust if any
        if (remaining > 0) {
          for (const co of targetOrders) {
            if (remaining <= 0) break;
            const headroom = Math.max(0, co.price_core - 1);
            const add = Math.min(remaining, headroom);
            if (add > 0) {
              co.discount_core = Math.max(0, Number(co.discount_core || 0)) + add;
              co.price_core -= add;
              shopDiscountAdded.set(co.id, (shopDiscountAdded.get(co.id) || 0) + add);
              remaining -= add;
            }
          }
        }
      }

      const actualDiscountSum = targetOrders.reduce((s, co) => s + (shopDiscountAdded.get(co.id) || 0), 0);
      appliedShopVouchersToClaim.push({
        sellerId,
        voucher: shopVal.voucher,
        discountCore: actualDiscountSum,
        anchorOrderId: (targetOrders[0] || shopOrders[0]).id,
      });
    }

    const grossTotalBeforeVoucher = childOrdersToInsert.reduce((s, co) => s + Number(co.gross_price_core || 0), 0);
    const totalAfterShopVouchers = childOrdersToInsert.reduce((s, co) => s + Number(co.price_core || 0), 0);
    totalAmount = totalAfterShopVouchers;

    let appliedPlatformVoucher: any = null;
    let platformDiscountCore = 0;
    if (reqPlatformVoucherCode) {
      if (
        paymentPreference === 'QR' ||
        paymentPreference === 'MOMO' ||
        paymentPreference === 'CRYPTO' ||
        paymentPreference === 'ALIPAY'
      ) {
        const errByPref: Record<string, { code: string; error: string }> = {
          MOMO: {
            code: 'MOMO_PLATFORM_VOUCHER_NOT_ALLOWED',
            error: 'Direct MoMo Business checkout supports at most 1 Shop Voucher and does not support Platform Vouchers.',
          },
          CRYPTO: {
            code: 'CRYPTO_PLATFORM_VOUCHER_NOT_ALLOWED',
            error: 'Direct Crypto checkout supports at most 1 Shop Voucher and does not support Platform Vouchers.',
          },
          ALIPAY: {
            code: 'ALIPAY_PLATFORM_VOUCHER_NOT_ALLOWED',
            error: 'Direct Alipay checkout supports at most 1 Shop Voucher and does not support Platform Vouchers.',
          },
          QR: {
            code: 'QR_PLATFORM_VOUCHER_NOT_ALLOWED',
            error: 'Direct SePay QR checkout supports at most 1 Shop Voucher and does not support Platform Vouchers.',
          },
        };
        const pickedErr = errByPref[paymentPreference] || errByPref.QR;
        return new Response(
          JSON.stringify({
            success: false,
            error: pickedErr.error,
            code: pickedErr.code,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const voucherPolicy = await getVoucherPolicy(env.DB);
      if (appliedShopVouchersToClaim.length > 0 && !voucherPolicy.allow_platform_shop_stacking) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Platform policy does not currently allow stacking a Platform Voucher with a Shop Voucher.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const platMeta = await env.DB.prepare(
        'SELECT scope_type, target_category FROM vouchers WHERE UPPER(TRIM(code)) = ? LIMIT 1'
      )
        .bind(reqPlatformVoucherCode)
        .first<{ scope_type?: string; target_category?: string | null }>()
        .catch(() => null);
      const pvScopeType = String(platMeta?.scope_type || 'digital_only').toLowerCase();
      const pvTargetCat = String(platMeta?.target_category || '').trim().toLowerCase();
      const eligiblePlatOrders = childOrdersToInsert.filter((co) => {
        if (pvScopeType === 'digital_only') return co.product_type !== 'physical';
        if (pvScopeType === 'physical_only') return co.product_type === 'physical';
        if (pvScopeType === 'category') {
          const coCat = String(co.game_slug || '').trim().toLowerCase();
          return Boolean(pvTargetCat) && Boolean(coCat) && coCat === pvTargetCat;
        }
        return true;
      });
      if (eligiblePlatOrders.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Platform voucher "${reqPlatformVoucherCode}" does not apply to any item in your cart.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const eligibleGross = eligiblePlatOrders.reduce((s, co) => s + Number(co.gross_price_core || 0), 0);
      const eligibleAfterShop = eligiblePlatOrders.reduce((s, co) => s + Number(co.price_core || 0), 0);
      const allEligiblePhysical = eligiblePlatOrders.every((co) => co.product_type === 'physical');
      const pvVal = await validatePlatformVoucher(env.DB, {
        code: reqPlatformVoucherCode,
        memberId: buyer.id,
        grossAmountCore: eligibleGross,
        isPhysical: allEligiblePhysical,
        productCategory: pvScopeType === 'category' ? String(eligiblePlatOrders[0]?.game_slug || '') : '',
      });
      if (!pvVal.valid || !pvVal.voucher) {
        return new Response(
          JSON.stringify({ success: false, error: pvVal.error || `Platform voucher "${reqPlatformVoucherCode}" is invalid.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const maxPlat = Math.max(0, eligibleAfterShop - eligiblePlatOrders.length);
      platformDiscountCore = Math.max(0, Math.min(maxPlat, pvVal.discountCore));
      appliedPlatformVoucher = pvVal.voucher;

      if (platformDiscountCore > 0 && eligibleAfterShop > 0) {
        let platRemaining = platformDiscountCore;
        for (let i = 0; i < eligiblePlatOrders.length; i++) {
          const co = eligiblePlatOrders[i];
          const share =
            i === eligiblePlatOrders.length - 1
              ? platRemaining
              : Math.min(platRemaining, Math.floor((platformDiscountCore * co.price_core) / eligibleAfterShop));
          co.platform_voucher_code = appliedPlatformVoucher.code;
          co.platform_discount_core = Math.max(0, share);
          platRemaining -= share;
        }
        totalAmount = Math.max(1, totalAfterShopVouchers - platformDiscountCore);
      }
    }

    // 3c. Attach shipping info & server-side shipping fee allocation for physical items (after product discounts)
    if (hasAnyPhysical) {
      const feeResolution = resolveServerEnforcedShippingFee({
        carrier: rawShipCarrier,
        address: rawShipAddress,
        rawClientFee: rawClientShipFee,
      });
      if (!feeResolution.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            code: feeResolution.errorCode,
            error: feeResolution.error,
            error_en: feeResolution.errorEn,
          }),
          { status: feeResolution.httpStatus, headers: CORS_HEADERS }
        );
      }
      const normalizedCarrier = feeResolution.carrier;
      const effectiveShipFeePerShop = feeResolution.fee;
      const allocatedPhysicalSellers = new Set<string>();
      for (const co of childOrdersToInsert) {
        if (co.product_type !== 'physical') continue;
        let allocatedFee = 0;
        if (!allocatedPhysicalSellers.has(co.seller_id)) {
          allocatedPhysicalSellers.add(co.seller_id);
          allocatedFee = effectiveShipFeePerShop;
        }
        co.shipping_fee_allocated = allocatedFee;
        if (allocatedFee > 0) {
          co.price_core += allocatedFee;
          co.gross_price_core += allocatedFee;
          totalAmount += allocatedFee;
        }
        co.shipping_address = rawShipAddress;
        co.shipping_carrier = normalizedCarrier;
        co.fulfillment_note = rawShipNote || null;
        co.buyer_note = rawShipNote || null;
        co.selected_variant_json = JSON.stringify({
          variant_id: co.variant_id || undefined,
          variant_name: co.variant_name || undefined,
          shipping_fee: allocatedFee,
          recipient_name: rawShipName,
          recipient_phone: rawShipPhone,
          shipping_note: rawShipNote || '',
          unit_price_core: co.unit_price_before_ship_core,
        });
      }
    } else {
      for (const co of childOrdersToInsert) {
        if (co.variant_id || co.variant_name) {
          co.selected_variant_json = JSON.stringify({
            variant_id: co.variant_id || undefined,
            variant_name: co.variant_name || undefined,
          });
        }
      }
    }

    const forceCoreChannel = walletEnabled && (paymentPreference === 'CORE' || Boolean(appliedPlatformVoucher));

    // 4. Group QR / MoMo / Crypto / Alipay payloads per payee (COALESCE(gateway_payee_seller_id, seller_id))
    const shopGroupsMap = new Map<string, any>();
    for (const co of childOrdersToInsert) {
      const payeeKey = String(co.gateway_payee_seller_id || co.seller_id);
      if (!shopGroupsMap.has(payeeKey)) {
        const cCfg = sellerCryptoCache.get(payeeKey) || null;
        const aCfg = sellerAlipayCache.get(payeeKey) || null;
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

        shopGroupsMap.set(payeeKey, {
          seller_id: co.seller_id,
          seller_name: co.seller_name,
          display_seller_name: co.seller_name,
          payee_seller_id: payeeKey,
          payee_seller_name: co.payee_seller_name || co.seller_name,
          affiliate_settlement_mode: co.affiliate_settlement_mode || null,
          _displayNames: new Set<string>(co.seller_name ? [String(co.seller_name)] : []),
          shop_qr_group_code: co.shop_qr_group_code,
          gross_amount: 0,
          shop_discount_core: 0,
          applied_shop_voucher: co.voucher_code || null,
          total_amount: 0,
          qr_allowed: !forceCoreChannel,
          qr_ineligible_reason: forceCoreChannel
            ? 'Order selected Core Wallet checkout (supports stacking Platform + Shop vouchers).'
            : (null as string | null),
          momo_allowed: !forceCoreChannel,
          momo_ineligible_reason: forceCoreChannel
            ? 'Order selected Core Wallet checkout (supports stacking Platform + Shop vouchers).'
            : (null as string | null),
          crypto_allowed: !forceCoreChannel,
          crypto_ineligible_reason: forceCoreChannel
            ? 'Order selected Core Wallet checkout (supports stacking Platform + Shop vouchers).'
            : (null as string | null),
          alipay_allowed: !forceCoreChannel,
          alipay_ineligible_reason: forceCoreChannel
            ? 'Order selected Core Wallet checkout (supports stacking Platform + Shop vouchers).'
            : (null as string | null),
          crypto_min_usd: cryptoMinUsd,
          alipay_min_cny: alipayMinCny,
          crypto_min_vnd: cryptoMinVnd,
          alipay_min_vnd: alipayMinVnd,
          crypto_accepted_currencies: cCfg ? parseAcceptedCurrencies(cCfg.accepted_currencies) : [],
          alipay_settlement_currency: alipayCurrency,
          fx_rates: fxRates,
          available_gateways: {
            core: walletEnabled,
            sepay: !forceCoreChannel,
            momo: !forceCoreChannel,
            crypto: !forceCoreChannel,
            alipay: !forceCoreChannel,
          },
          bank_name: co.bank_name,
          account_number: co.account_number,
          bank_account: co.bank_account,
          qr_content: co.qr_content,
          qr_payload: null as string | null,
          has_api_token: co.has_api_token,
          status: 'PENDING_PAYMENT',
          order_ids: [] as string[],
        });
      }
      const grp = shopGroupsMap.get(payeeKey);
      if (co.seller_name) grp._displayNames.add(String(co.seller_name));
      grp.display_seller_name = Array.from(grp._displayNames).join(' + ') || grp.seller_name;
      if (!grp.affiliate_settlement_mode && co.affiliate_settlement_mode) {
        grp.affiliate_settlement_mode = co.affiliate_settlement_mode;
      }
      grp.gross_amount += Number(co.gross_price_core || co.price_core || 0);
      grp.shop_discount_core += Number(co.discount_core || 0);
      if (!grp.applied_shop_voucher && co.voucher_code) grp.applied_shop_voucher = co.voucher_code;
      grp.total_amount += co.price_core;
      grp.order_ids.push(co.id);
      if (forceCoreChannel || !co.qr_allowed) {
        grp.qr_allowed = false;
        grp.qr_ineligible_reason = grp.qr_ineligible_reason || co.qr_ineligible_reason;
      }
      if (forceCoreChannel || !co.momo_allowed) {
        grp.momo_allowed = false;
        grp.momo_ineligible_reason = grp.momo_ineligible_reason || co.momo_ineligible_reason;
      }
      if (forceCoreChannel || !co.crypto_allowed) {
        grp.crypto_allowed = false;
        grp.crypto_ineligible_reason = grp.crypto_ineligible_reason || co.crypto_ineligible_reason;
      }
      if (forceCoreChannel || !co.alipay_allowed) {
        grp.alipay_allowed = false;
        grp.alipay_ineligible_reason = grp.alipay_ineligible_reason || co.alipay_ineligible_reason;
      }
    }

    // If any item in a store group is ineligible for direct QR (e.g. Affiliate missing wholesale deposit), propagate the flag across the group
    for (const grp of shopGroupsMap.values()) {
      delete grp._displayNames;
      if (grp.qr_allowed && grp.bank_name && grp.account_number && grp.qr_content) {
        grp.qr_payload = generateVietQrPayload({
          bankName: grp.bank_name,
          accountNumber: grp.account_number,
          amount: grp.total_amount,
          content: grp.qr_content,
        });
      } else {
        grp.qr_allowed = false;
        grp.qr_payload = null;
        grp.qr_content = null;
      }
      let uqrGateways: any[] = [];
      if (!forceCoreChannel) {
        const payeeKey = String(grp.payee_seller_id || grp.seller_id);
        if (sellerUniversalQrCache.has(payeeKey)) {
          uqrGateways = sellerUniversalQrCache.get(payeeKey) || [];
        } else {
          try {
            const uqrRows = await env.DB.prepare(`
              SELECT id, provider_code, preset_code, engine_type, display_label, settlement_currency, match_mode, priority_order
              FROM seller_qr_gateways
              WHERE seller_id = ? AND is_enabled = 1 AND admin_locked = 0
              ORDER BY priority_order ASC, created_at ASC
            `)
              .bind(payeeKey)
              .all<any>();
            uqrGateways = (uqrRows?.results || []).map((g: any) => ({
              id: g.id,
              provider_code: g.provider_code,
              preset_code: g.preset_code || '',
              engine_type: g.engine_type,
              display_label: g.display_label,
              settlement_currency: String(g.settlement_currency || 'VND').toUpperCase(),
              match_mode: g.match_mode,
            }));
          } catch {}
        }
      }
      grp.universal_qr_gateways = uqrGateways;
      grp.universal_qr_allowed = !forceCoreChannel && uqrGateways.length > 0;
      grp.available_gateways = {
        core: walletEnabled,
        sepay: Boolean(grp.qr_allowed),
        momo: Boolean(grp.momo_allowed),
        crypto: Boolean(grp.crypto_allowed),
        alipay: Boolean(grp.alipay_allowed),
        universal_qr: Boolean(grp.universal_qr_allowed),
      };
    }

    if (!walletEnabled) {
      const missingDirectGroup = Array.from(shopGroupsMap.values()).find(
        (g) => !g.qr_allowed && !g.momo_allowed && !g.crypto_allowed && !g.alipay_allowed && !g.universal_qr_allowed
      );
      if (missingDirectGroup) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_DIRECT_GATEWAY_REQUIRED',
            error: `Store "${missingDirectGroup.payee_seller_name || missingDirectGroup.seller_name || missingDirectGroup.seller_id}" is not eligible for direct checkout via VietQR, Universal QR, MoMo, Crypto, or Alipay (Platform Wallet is currently disabled).`,
            error_en: 'Seller direct VietQR, Universal QR, MoMo, Crypto, or Alipay gateway is required while platform wallet is disabled.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // Assign qr_payload & default payment channel for each child_order
    for (const co of childOrdersToInsert) {
      const grp = shopGroupsMap.get(String(co.gateway_payee_seller_id || co.seller_id));
      const preferMomoGrp = paymentPreference === 'MOMO' && Boolean(grp?.momo_allowed);
      const preferCryptoGrp = paymentPreference === 'CRYPTO' && Boolean(grp?.crypto_allowed);
      const preferAlipayGrp = paymentPreference === 'ALIPAY' && Boolean(grp?.alipay_allowed);
      const preferUqrGrp = paymentPreference === 'UNIVERSAL_QR' && Boolean(grp?.universal_qr_allowed);
      const useSepayForChild =
        Boolean(grp?.qr_allowed) && !preferMomoGrp && !preferCryptoGrp && !preferAlipayGrp && !preferUqrGrp;

      if (!grp?.qr_allowed) {
        co.qr_allowed = false;
        co.qr_payload = null;
        co.qr_content = null;
      } else {
        co.qr_payload = grp.qr_payload;
      }
      if (!grp?.momo_allowed) co.momo_allowed = false;
      if (!grp?.crypto_allowed) co.crypto_allowed = false;
      if (!grp?.alipay_allowed) co.alipay_allowed = false;

      if (useSepayForChild) {
        co.payment_channel = 'DIRECT_SEPAY';
        co.payment_method = 'QR_SEPAY';
      } else if (Boolean(grp?.momo_allowed) && (preferMomoGrp || (!walletEnabled && !grp?.qr_allowed && !preferUqrGrp))) {
        co.payment_channel = 'DIRECT_MOMO';
        co.payment_method = 'MOMO_DIRECT';
      } else if (
        Boolean(grp?.crypto_allowed) &&
        (preferCryptoGrp || (!walletEnabled && !grp?.qr_allowed && !grp?.momo_allowed && !preferUqrGrp))
      ) {
        co.payment_channel = 'DIRECT_CRYPTO';
        co.payment_method = 'CRYPTO_DIRECT';
      } else if (
        Boolean(grp?.alipay_allowed) &&
        (preferAlipayGrp || (!walletEnabled && !grp?.qr_allowed && !grp?.momo_allowed && !grp?.crypto_allowed && !preferUqrGrp))
      ) {
        co.payment_channel = 'DIRECT_ALIPAY';
        co.payment_method = 'ALIPAY_DIRECT';
      } else if (
        Boolean(grp?.universal_qr_allowed) &&
        (preferUqrGrp || (!walletEnabled && !grp?.qr_allowed && !grp?.momo_allowed && !grp?.crypto_allowed && !grp?.alipay_allowed))
      ) {
        co.payment_channel = 'DIRECT_UNIVERSAL_QR';
        co.payment_method = 'UNIVERSAL_QR_DIRECT';
      } else {
        co.shop_qr_group_code =
          grp?.momo_allowed || grp?.crypto_allowed || grp?.alipay_allowed || grp?.universal_qr_allowed
            ? co.shop_qr_group_code
            : null;
        co.payment_channel = 'CORE';
        co.payment_method = 'CORE';
        co.affiliate_wholesale_reserved_core = 0;
        const rItem = itemsToReserve.find((it) => it.childOrderId === co.id);
        if (rItem) {
          rItem.affiliateWholesaleCore = 0;
          rItem.resellerOwnerMemberId = null;
        }
      }
      if (co.is_affiliate_order === 1 && co._affCalcInput) {
        if (co._affDirectMode) {
          const shipFee = Number(co.shipping_fee_allocated || 0);
          const directSplit = computeDirectAffiliateSplit({
            sellingPriceVnd: Number(co.unit_price_before_ship_core ?? co.price_core ?? 0),
            wholesalePriceVnd: Number(co._affWholesalePriceVnd || 0),
            commissionRatePct: Number(co._affCommissionPct || 0),
            platformWalletEnabled: false,
            platformFeePct: 0,
          });
          const supplierTotalWithShip = Math.max(0, Math.round(Number(directSplit.supplierPayoutVnd || 0) + shipFee));
          co.affiliate_breakdown = JSON.stringify({
            ...directSplit,
            supplierPayout: supplierTotalWithShip,
            supplierPayoutVnd: supplierTotalWithShip,
            shippingFee: shipFee,
            partnership_id: co.affiliate_partnership_id,
            settlement_mode: co.affiliate_settlement_mode,
          });
          if (co.affiliate_settlement_mode === 'RESELLER_DIRECT') {
            co.affiliate_credit_reserved_vnd = supplierTotalWithShip;
          }
        } else {
          const finalCh = String(co.payment_channel || 'CORE').toUpperCase();
          const effDigFee =
            finalCh === 'DIRECT_SEPAY'
              ? getEffectiveDirectSepayFeePct(config)
              : finalCh === 'DIRECT_MOMO' ||
                  finalCh === 'DIRECT_CRYPTO' ||
                  finalCh === 'DIRECT_ALIPAY' ||
                  finalCh === 'DIRECT_UNIVERSAL_QR'
                ? Number((config as any).direct_momo_fee_pct ?? 0)
                : config.affiliate_digital_fee_pct;
          const effPhyFee =
            finalCh === 'DIRECT_SEPAY'
              ? config.direct_sepay_fee_pct
              : finalCh === 'DIRECT_MOMO' ||
                  finalCh === 'DIRECT_CRYPTO' ||
                  finalCh === 'DIRECT_ALIPAY' ||
                  finalCh === 'DIRECT_UNIVERSAL_QR'
                ? Number((config as any).direct_momo_fee_pct ?? 0)
                : config.affiliate_physical_fee_pct;
          const updatedSplit = calculate3WaySplit({
            ...co._affCalcInput,
            shippingFee: Number(co.shipping_fee_allocated || 0),
            digitalFeePct: effDigFee,
            physicalFeePct: effPhyFee,
          });
          co.affiliate_breakdown = JSON.stringify({
            ...updatedSplit,
            partnership_id: co.affiliate_partnership_id,
          });
        }
        delete co._affCalcInput;
      }
    }

    // Aggregate credit limit reservations required for RESELLER_DIRECT orders before Phase 1
    const creditReserveByPartnership = new Map<string, { amount: number; limit: number; openDebt: number }>();
    for (const co of childOrdersToInsert) {
      if (
        co._affDirectMode &&
        co.affiliate_settlement_mode === 'RESELLER_DIRECT' &&
        co.affiliate_partnership_id &&
        Number(co.affiliate_credit_reserved_vnd || 0) > 0
      ) {
        const pid = String(co.affiliate_partnership_id);
        const prev = creditReserveByPartnership.get(pid) || {
          amount: 0,
          limit: Number(co._affCreditLimitVnd || 0),
          openDebt: Number(co._affOpenDebtVnd || 0),
        };
        prev.amount += Number(co.affiliate_credit_reserved_vnd || 0);
        creditReserveByPartnership.set(pid, prev);
      }
    }
    for (const [, info] of creditReserveByPartnership.entries()) {
      if (info.openDebt + info.amount > info.limit) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED',
            error: 'The reseller store has exceeded its assigned credit limit for Reseller Direct orders.',
            error_en: 'Reseller credit limit exceeded for RESELLER_DIRECT affiliate settlement.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    // 5. Phase 1 (Reserve-First): Reserve physical stock / digital codes; Affiliate wholesale funds are locked atomically in Phase 2 db.batch()
    const reservedItems: typeof itemsToReserve = [];
    const wholesaleReserveByMember = new Map<string, { amount: number; productNames: string[] }>();

    const rollbackReservedItems = async () => {
      const rbIso = new Date().toISOString();
      for (const item of reservedItems) {
        if (item.usesStockQuantity) {
          await env.DB.prepare('UPDATE seller_products SET stock_quantity = stock_quantity + 1, updated_at = ? WHERE id = ?')
            .bind(rbIso, item.sourceProductId)
            .run()
            .catch(() => {});
        } else if (item.codeId) {
          await env.DB.prepare(`
            UPDATE seller_codes
            SET status = 'IN_STOCK', order_id = NULL, updated_at = ?
            WHERE id = ? AND order_id = ? AND status = 'RESERVED'
          `)
            .bind(rbIso, item.codeId, item.childOrderId)
            .run()
            .catch(() => {});
        }
      }
    };

    try {
      for (const item of itemsToReserve) {
        if (item.usesStockQuantity) {
          const res: any = await env.DB.prepare(`
            UPDATE seller_products
            SET stock_quantity = stock_quantity - 1, updated_at = ?
            WHERE id = ? AND stock_quantity >= 1
          `)
            .bind(nowIso, item.sourceProductId)
            .run();
          const changes = Number(res?.meta?.changes ?? res?.changes ?? 0);
          if (changes !== 1) {
            await rollbackReservedItems();
            return new Response(
              JSON.stringify({
                success: false,
                error: item.isPhysical
                  ? `Physical product "${item.productName}" just went out of stock. Order was not created.`
                  : `Service "${item.productName}" just ran out of available slots/stock. Order was not created.`,
                code: 'STOCK_RACE_CONFLICT',
              }),
              { status: 409, headers: CORS_HEADERS }
            );
          }
          reservedItems.push(item);
        } else if (item.codeId) {
          const res: any = await env.DB.prepare(`
            UPDATE seller_codes
            SET status = 'RESERVED', order_id = ?, updated_at = ?
            WHERE id = ? AND status = 'IN_STOCK'
          `)
            .bind(item.childOrderId, nowIso, item.codeId)
            .run();
          const changes = Number(res?.meta?.changes ?? res?.changes ?? 0);
          if (changes !== 1) {
            await rollbackReservedItems();
            return new Response(
              JSON.stringify({
                success: false,
                error: validatedBundle
                  ? `Inventory code for bundle item "${item.productName}" was just reserved by another buyer. All reservations have been released; please select again.`
                  : `Inventory code for "${item.productName}" was just reserved by another buyer. Please try again.`,
                code: validatedBundle ? 'BUNDLE_INSUFFICIENT_STOCK' : 'STOCK_RACE_CONFLICT',
              }),
              { status: 409, headers: CORS_HEADERS }
            );
          }
          reservedItems.push(item);
        }

        // Aggregate Affiliate wholesale funds per Shop A owner for atomic reservation in Phase 2 db.batch()
        if (item.affiliateWholesaleCore > 0 && item.resellerOwnerMemberId) {
          const cur = wholesaleReserveByMember.get(item.resellerOwnerMemberId) || { amount: 0, productNames: [] };
          cur.amount += item.affiliateWholesaleCore;
          cur.productNames.push(item.productName);
          wholesaleReserveByMember.set(item.resellerOwnerMemberId, cur);
        }
      }

      // 6. Phase 1b: Claim Shop Voucher slots & Phase 2: Insert parent order and child orders
      if (appliedShopVouchersToClaim.length > 0) {
        for (const svClaimInput of appliedShopVouchersToClaim) {
          const svClaim = await claimSellerVoucherSlot(env.DB, {
            voucherId: svClaimInput.voucher.id,
            code: svClaimInput.voucher.code,
            sellerId: svClaimInput.sellerId,
            memberId: buyer.id,
            orderId: svClaimInput.anchorOrderId,
            parentOrderId,
            discountCore: svClaimInput.discountCore,
            perUserLimit: Number(svClaimInput.voucher.per_user_limit || 1),
          });
          if (!svClaim.ok) {
            await releaseSellerVoucherRedemptionsByOrder(env.DB, parentOrderId);
            await rollbackReservedItems();
            return new Response(
              JSON.stringify({ success: false, error: svClaim.error || 'Unable to reserve shop voucher usage.' }),
              { status: 409, headers: CORS_HEADERS }
            );
          }
        }
      }
    } catch (phase1Err) {
      await releaseSellerVoucherRedemptionsByOrder(env.DB, parentOrderId).catch(() => {});
      await rollbackReservedItems();
      throw phase1Err;
    }

    const anyDirectQr = childOrdersToInsert.some((co) => co.payment_channel === 'DIRECT_SEPAY');
    const anyDirectMomo = childOrdersToInsert.some((co) => co.payment_channel === 'DIRECT_MOMO');
    const anyDirectCrypto = childOrdersToInsert.some((co) => co.payment_channel === 'DIRECT_CRYPTO');
    const anyDirectAlipay = childOrdersToInsert.some((co) => co.payment_channel === 'DIRECT_ALIPAY');
    const anyDirectUniversalQr = childOrdersToInsert.some((co) => co.payment_channel === 'DIRECT_UNIVERSAL_QR');
    const parentChannel = anyDirectQr
      ? 'DIRECT_SEPAY'
      : anyDirectMomo
        ? 'DIRECT_MOMO'
        : anyDirectCrypto
          ? 'DIRECT_CRYPTO'
          : anyDirectAlipay
            ? 'DIRECT_ALIPAY'
            : anyDirectUniversalQr
              ? 'DIRECT_UNIVERSAL_QR'
              : 'CORE';
    const parentMethod = anyDirectQr
      ? 'QR_SEPAY'
      : anyDirectMomo
        ? 'MOMO_DIRECT'
        : anyDirectCrypto
          ? 'CRYPTO_DIRECT'
          : anyDirectAlipay
            ? 'ALIPAY_DIRECT'
            : anyDirectUniversalQr
              ? 'UNIVERSAL_QR_DIRECT'
              : 'CORE';
    const finalExpiryMinutes = parentChannel === 'DIRECT_CRYPTO' || paymentPreference === 'CRYPTO' ? 30 : 15;
    expiresAtMs = now + finalExpiryMinutes * 60 * 1000;
    expiresAt = new Date(expiresAtMs).toISOString();
    for (const co of childOrdersToInsert) {
      co.expires_at = expiresAt;
    }

    if (!walletEnabled && (parentChannel === 'CORE' || parentMethod === 'CORE')) {
      await releaseSellerVoucherRedemptionsByOrder(env.DB, parentOrderId).catch(() => {});
      await rollbackReservedItems();
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_DIRECT_GATEWAY_REQUIRED',
          error: 'Store has not configured any direct payment gateway (VietQR, Universal QR, MoMo, Crypto, Alipay) while the Platform Wallet is disabled.',
          error_en: 'Seller direct gateway (VietQR, Universal QR, MoMo, Crypto, or Alipay) is required while platform wallet is disabled.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const batchStatements: any[] = [
      env.DB.prepare(`
        INSERT INTO seller_parent_orders (
          id, parent_order_code, buyer_member_id, buyer_email,
          total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at,
          platform_voucher_code, platform_discount_core
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, ?, ?)
      `).bind(
        parentOrderId,
        parentOrderCode,
        buyer.id,
        buyer.email || buyer.username,
        totalAmount,
        parentMethod,
        parentChannel,
        expiresAt,
        nowIso,
        nowIso,
        appliedPlatformVoucher ? appliedPlatformVoucher.code : null,
        platformDiscountCore
      ),
    ];

    for (const [ownerMemberId, wInfo] of wholesaleReserveByMember.entries()) {
      batchStatements.push(
        env.DB.prepare(`
          UPDATE members
          SET balance = balance - ?, updated_at = ?
          WHERE id = ? AND balance >= ?
        `).bind(wInfo.amount, nowIso, ownerMemberId, wInfo.amount),
        env.DB.prepare(`
          SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_affiliate_wholesale_invariant') END
        `)
      );
    }

    for (const [partnershipId, info] of creditReserveByPartnership.entries()) {
      batchStatements.push(
        env.DB.prepare(`
          UPDATE seller_affiliate_partnerships
          SET open_reseller_debt_vnd = open_reseller_debt_vnd + ?,
              updated_at = datetime('now')
          WHERE id = ?
            AND status = 'APPROVED'
            AND settlement_mode = 'RESELLER_DIRECT'
            AND COALESCE(settlement_paused, 0) = 0
            AND open_reseller_debt_vnd + ? <= reseller_credit_limit_vnd
        `).bind(info.amount, partnershipId, info.amount),
        env.DB.prepare(`
          SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_affiliate_credit_invariant') END
        `)
      );
    }

    const soColInfo = await env.DB
      .prepare('PRAGMA table_info(seller_orders)')
      .all<{ name?: string }>()
      .catch(() => ({ results: [] }));
    const hasContractSnapshotCol = (soColInfo.results || []).some(
      (c) => String(c?.name || '').toLowerCase() === 'contract_snapshot_json'
    );
    const snapColSql = hasContractSnapshotCol ? ', contract_snapshot_json' : '';
    const snapValSql = hasContractSnapshotCol ? ', ?' : '';

    for (const co of childOrdersToInsert) {
      if (validatedBundle) {
        const bindArgs: any[] = [
          co.id,
          co.order_code,
          parentOrderId,
          buyer.id,
          co.product_type === 'physical' && rawShipName ? rawShipName : (buyer.username || buyer.email),
          buyer.email,
          co.seller_id,
          co.product_id,
          co.product_name,
          co.game_slug,
          co.code_id,
          co.price_core,
          co.payment_method,
          co.payment_channel,
          co.shop_qr_group_code,
          co.product_type || 'digital',
          expiresAt,
          nowIso,
          nowIso,
          co.is_affiliate_order || 0,
          co.affiliate_breakdown || null,
          co.supplier_seller_id || null,
          co.affiliate_wholesale_reserved_core || 0,
          co.affiliate_partnership_id || null,
          co.gateway_payee_seller_id || null,
          co.affiliate_settlement_mode || null,
          co.affiliate_credit_reserved_vnd || 0,
          co.discount_core || 0,
          co.voucher_code || null,
          co.platform_voucher_code || null,
          co.platform_discount_core || 0,
          co.bundle_campaign_id || null,
          co.bundle_quote_id || null,
          co.shipping_address || null,
          co.shipping_carrier || null,
          co.fulfillment_note || null,
          co.buyer_note || null,
          co.selected_variant_json || null,
        ];
        if (hasContractSnapshotCol) bindArgs.push(co.contract_snapshot_json || null);
        batchStatements.push(
          env.DB.prepare(`
            INSERT INTO seller_orders (
              id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
              seller_id, product_id, product_name, game_slug, code_id,
              price_core, payment_method, payment_channel, shop_qr_group_code, product_type, status, expires_at, created_at, updated_at,
              is_affiliate_order, affiliate_breakdown, supplier_seller_id, affiliate_wholesale_reserved_core,
              affiliate_partnership_id, gateway_payee_seller_id, affiliate_settlement_mode, affiliate_credit_reserved_vnd,
              discount_core, voucher_code, platform_voucher_code, platform_discount_core,
              bundle_campaign_id, bundle_quote_id,
              shipping_address, shipping_carrier, fulfillment_note, buyer_note, selected_variant_json${snapColSql}
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${snapValSql})
          `).bind(...bindArgs)
        );
      } else if (validatedBounty) {
        const bindArgs: any[] = [
          co.id,
          co.order_code,
          parentOrderId,
          buyer.id,
          co.product_type === 'physical' && rawShipName ? rawShipName : (buyer.username || buyer.email),
          buyer.email,
          co.seller_id,
          co.product_id,
          co.product_name,
          co.game_slug,
          co.code_id,
          co.price_core,
          co.payment_method,
          co.payment_channel,
          co.shop_qr_group_code,
          co.product_type || 'digital',
          expiresAt,
          nowIso,
          nowIso,
          co.is_affiliate_order || 0,
          co.affiliate_breakdown || null,
          co.supplier_seller_id || null,
          co.affiliate_wholesale_reserved_core || 0,
          co.affiliate_partnership_id || null,
          co.gateway_payee_seller_id || null,
          co.affiliate_settlement_mode || null,
          co.affiliate_credit_reserved_vnd || 0,
          co.discount_core || 0,
          co.voucher_code || null,
          co.platform_voucher_code || null,
          co.platform_discount_core || 0,
          co.bounty_id || null,
          co.bounty_proposal_id || null,
          co.shipping_address || null,
          co.shipping_carrier || null,
          co.fulfillment_note || null,
          co.buyer_note || null,
          co.selected_variant_json || null,
        ];
        if (hasContractSnapshotCol) bindArgs.push(co.contract_snapshot_json || null);
        batchStatements.push(
          env.DB.prepare(`
            INSERT INTO seller_orders (
              id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
              seller_id, product_id, product_name, game_slug, code_id,
              price_core, payment_method, payment_channel, shop_qr_group_code, product_type, status, expires_at, created_at, updated_at,
              is_affiliate_order, affiliate_breakdown, supplier_seller_id, affiliate_wholesale_reserved_core,
              affiliate_partnership_id, gateway_payee_seller_id, affiliate_settlement_mode, affiliate_credit_reserved_vnd,
              discount_core, voucher_code, platform_voucher_code, platform_discount_core,
              bounty_id, bounty_proposal_id,
              shipping_address, shipping_carrier, fulfillment_note, buyer_note, selected_variant_json${snapColSql}
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${snapValSql})
          `).bind(...bindArgs)
        );
      } else {
        const bindArgs: any[] = [
          co.id,
          co.order_code,
          parentOrderId,
          buyer.id,
          co.product_type === 'physical' && rawShipName ? rawShipName : (buyer.username || buyer.email),
          buyer.email,
          co.seller_id,
          co.product_id,
          co.product_name,
          co.game_slug,
          co.code_id,
          co.price_core,
          co.payment_method,
          co.payment_channel,
          co.shop_qr_group_code,
          co.product_type || 'digital',
          expiresAt,
          nowIso,
          nowIso,
          co.is_affiliate_order || 0,
          co.affiliate_breakdown || null,
          co.supplier_seller_id || null,
          co.affiliate_wholesale_reserved_core || 0,
          co.affiliate_partnership_id || null,
          co.gateway_payee_seller_id || null,
          co.affiliate_settlement_mode || null,
          co.affiliate_credit_reserved_vnd || 0,
          co.discount_core || 0,
          co.voucher_code || null,
          co.platform_voucher_code || null,
          co.platform_discount_core || 0,
          co.shipping_address || null,
          co.shipping_carrier || null,
          co.fulfillment_note || null,
          co.buyer_note || null,
          co.selected_variant_json || null,
        ];
        if (hasContractSnapshotCol) bindArgs.push(co.contract_snapshot_json || null);
        batchStatements.push(
          env.DB.prepare(`
            INSERT INTO seller_orders (
              id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email,
              seller_id, product_id, product_name, game_slug, code_id,
              price_core, payment_method, payment_channel, shop_qr_group_code, product_type, status, expires_at, created_at, updated_at,
              is_affiliate_order, affiliate_breakdown, supplier_seller_id, affiliate_wholesale_reserved_core,
              affiliate_partnership_id, gateway_payee_seller_id, affiliate_settlement_mode, affiliate_credit_reserved_vnd,
              discount_core, voucher_code, platform_voucher_code, platform_discount_core,
              shipping_address, shipping_carrier, fulfillment_note, buyer_note, selected_variant_json${snapColSql}
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_PAYMENT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${snapValSql})
          `).bind(...bindArgs)
        );
      }
    }

    // Atomic Bundle Quote CAS + live pick_bundle feature flag + per-buyer limit + campaign version/window + total_quota inside ONE db.batch() (Muse M3)!
    if (validatedBundle?.quoteId && validatedBundle?.campaignId) {
      const expectedVersion = Number(validatedBundle.campaignVersion || 1);
      batchStatements.push(
        env.DB.prepare(`
          UPDATE digital_bundle_quotes
          SET status = CASE
                WHEN status = 'OPEN'
                 AND buyer_member_id = ?
                 AND campaign_id = ?
                 AND expires_at > ?
                 AND EXISTS (
                   SELECT 1 FROM system_settings
                   WHERE key = 'digital_feature.pick_bundle'
                     AND json_extract(value, '$.enabled') = 1
                 )
                 AND EXISTS (
                   SELECT 1 FROM digital_bundle_campaigns c
                   WHERE c.id = digital_bundle_quotes.campaign_id
                     AND c.status = 'ACTIVE'
                     AND c.version = digital_bundle_quotes.campaign_version
                     AND (c.starts_at IS NULL OR c.starts_at <= ?)
                     AND (c.ends_at IS NULL OR c.ends_at >= ?)
                     AND (c.total_quota IS NULL OR c.used_count < c.total_quota)
                     AND (
                       SELECT COUNT(1) FROM digital_bundle_quotes q2
                       WHERE q2.campaign_id = c.id
                         AND q2.buyer_member_id = digital_bundle_quotes.buyer_member_id
                         AND q2.status = 'CONVERTED'
                     ) < COALESCE(c.max_uses_per_buyer, 5)
                 )
                THEN 'CONVERTED'
                ELSE NULL
              END,
              parent_order_id = ?,
              updated_at = ?
          WHERE id = ?
        `).bind(String(buyer.id), validatedBundle.campaignId, nowIso, nowIso, nowIso, parentOrderId, nowIso, validatedBundle.quoteId),
        env.DB.prepare(`
          UPDATE digital_bundle_campaigns
          SET used_count = CASE
                WHEN status = 'ACTIVE'
                 AND version = ?
                 AND (starts_at IS NULL OR starts_at <= ?)
                 AND (ends_at IS NULL OR ends_at >= ?)
                 AND (total_quota IS NULL OR used_count < total_quota)
                THEN used_count + 1
                ELSE NULL
              END,
              updated_at = ?
          WHERE id = ?
        `).bind(expectedVersion, nowIso, nowIso, nowIso, validatedBundle.campaignId)
      );
    }

    const riskAckStatements = buildOrderRiskAckStatements({
      db: env.DB,
      buyerMemberId: String(buyer.id),
      orders: childOrdersToInsert.map((co) => ({
        orderId: co.id,
        parentOrderId,
        sellerId: co.seller_id,
      })),
      risksBySeller: riskGate.risksBySeller,
      ipHash: clientIpHash,
      nowIso,
    });
    if (riskAckStatements.length > 0) {
      batchStatements.push(...riskAckStatements);
    }

    if (validatedBounty && childOrdersToInsert.length === 1) {
      batchStatements.push(
        env.DB.prepare(`
          UPDATE buyer_bounty_requests
          SET status = 'MATCHED',
              accepted_proposal_id = ?,
              matched_order_id = ?,
              updated_at = ?
          WHERE id = ?
            AND buyer_member_id = ?
            AND status = 'OPEN'
            AND expires_at > ?
        `).bind(
          validatedBounty.proposal_id,
          childOrdersToInsert[0].id,
          nowIso,
          validatedBounty.bounty_id,
          buyer.id,
          nowIso
        ),
        env.DB.prepare(`
          SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_bounty_invariant') END
        `)
      );
    }

    // Wave 5.4: Accumulate daily_spent_today on user_ai_api_keys even for Non-Custodial direct orders (Platform Wallet OFF)
    const userAiKeyIdForSpend = auth.authSource === 'USER_API_KEY' && auth.apiKey?.id ? String(auth.apiKey.id) : '';
    if (userAiKeyIdForSpend) {
      const totalAiOrderCore = childOrdersToInsert.reduce(
        (sum, co) => sum + Math.max(0, Number(co.price_core || 0)),
        0
      );
      batchStatements.push(
        ...buildUserAiDailySpendBatchStatements(env.DB, userAiKeyIdForSpend, totalAiOrderCore, nowIso.slice(0, 10))
      );
    }

    try {
      await env.DB.batch(batchStatements);
    } catch (batchErr: any) {
      await releaseSellerVoucherRedemptionsByOrder(env.DB, parentOrderId);
      await rollbackReservedItems();
      if (
        validatedBounty &&
        /malformed JSON|bad_bounty_invariant/i.test(String(batchErr?.message || ''))
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_ALREADY_MATCHED',
            error: 'This Bounty request was just matched by another order or expired. All code reservations have been released.',
            error_en: 'Bounty request was already matched or expired. All reservations released.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (
        wholesaleReserveByMember.size > 0 &&
        /malformed JSON|bad_affiliate_wholesale_invariant/i.test(String(batchErr?.message || ''))
      ) {
        const firstProduct = Array.from(wholesaleReserveByMember.values())[0]?.productNames?.[0] || 'Affiliate';
        return new Response(
          JSON.stringify({
            success: false,
            error: `The reseller store owner has insufficient Core Wallet wholesale deposit balance for Affiliate product "${firstProduct}". Please try again using Core Wallet.`,
            code: 'AFFILIATE_WHOLESALE_RACE_CONFLICT',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (
        creditReserveByPartnership.size > 0 &&
        /malformed JSON|bad_affiliate_credit_invariant/i.test(String(batchErr?.message || ''))
      ) {
        const firstPid = Array.from(creditReserveByPartnership.keys())[0];
        const pRow = await env.DB.prepare(
          'SELECT status, settlement_mode, COALESCE(settlement_paused, 0) AS settlement_paused FROM seller_affiliate_partnerships WHERE id = ? LIMIT 1'
        )
          .bind(firstPid)
          .first<any>()
          .catch(() => null);
        const isPaused = Number(pRow?.settlement_paused || 0) === 1;
        return new Response(
          JSON.stringify({
            success: false,
            code: isPaused ? 'AFFILIATE_SETTLEMENT_PAUSED' : 'AFFILIATE_RESELLER_CREDIT_LIMIT_EXCEEDED',
            error: isPaused
              ? 'Direct debt settlement for this resale partnership was just paused. All code reservations have been released.'
              : 'The reseller store has exceeded its assigned credit limit for Reseller Direct orders. All code reservations have been released.',
            error_en: isPaused
              ? 'Direct affiliate settlement was paused; all reservations released.'
              : 'Reseller credit limit exceeded for RESELLER_DIRECT settlement; all reservations released.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (validatedBundle && /not null|constraint|check/i.test(String(batchErr?.message || ''))) {
        const flagRow = await env.DB.prepare("SELECT json_extract(value, '$.enabled') AS en FROM system_settings WHERE key = 'digital_feature.pick_bundle' LIMIT 1")
          .first<{ en?: number | boolean }>()
          .catch(() => null);
        const flagStillOn = flagRow?.en === 1 || flagRow?.en === true;
        if (!flagStillOn) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'FEATURE_DISABLED',
              error: 'Custom Bundles were just disabled by an Administrator. All code reservations have been released.',
              error_en: 'Pick-your-own bundle was just turned off by an administrator. All reserved codes have been released.',
            }),
            { status: 403, headers: CORS_HEADERS }
          );
        }

        // Distinguish per-buyer limit exhaustion vs stale campaign version vs quote/global quota conflict
        const [campState, buyerUsed] = await Promise.all([
          env.DB.prepare('SELECT status, version, max_uses_per_buyer, total_quota, used_count, starts_at, ends_at FROM digital_bundle_campaigns WHERE id = ? LIMIT 1')
            .bind(validatedBundle.campaignId)
            .first<any>()
            .catch(() => null),
          env.DB.prepare("SELECT COUNT(1) AS cnt FROM digital_bundle_quotes WHERE campaign_id = ? AND buyer_member_id = ? AND status = 'CONVERTED'")
            .bind(validatedBundle.campaignId, String(buyer.id))
            .first<{ cnt?: number }>()
            .catch(() => null),
        ]);
        const maxPerBuyer = Math.max(1, Number(campState?.max_uses_per_buyer || validatedBundle.maxUsesPerBuyer || 5));
        if (Number(buyerUsed?.cnt || 0) >= maxPerBuyer) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'BUNDLE_BUYER_LIMIT_REACHED',
              error: `You have reached the maximum purchase limit of ${maxPerBuyer} for this bundle. All code reservations have been released.`,
              error_en: `You have reached the maximum limit of ${maxPerBuyer} purchase(s) for this bundle. All reserved codes have been released.`,
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        if (campState && Number(campState.version || 1) !== Number(validatedBundle.campaignVersion || 1)) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'BUNDLE_QUOTE_STALE',
              error: 'This bundle campaign was just updated by the seller. All code reservations have been released; please request a new quote.',
              error_en: 'This bundle campaign was just updated by the seller. Reserved codes were released; please request a fresh quote.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BUNDLE_QUOTE_CONFLICT',
            error: 'This bundle quote just expired, was already used, or ran out of quota. All code reservations have been released.',
            error_en: 'This bundle quote expired, was already used, or ran out of quota. All reserved codes have been released.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    // P2 #4: Record validated PENDING_PAYMENT ROAS attribution links per child order (credited ONLY upon PAID)
    const rawSponsoredAttrs = Array.isArray(body?.sponsored_attributions)
      ? body.sponsored_attributions
      : typeof body?.sponsored_campaign_id === 'string' && body.sponsored_campaign_id.trim()
        ? [{ campaign_id: body.sponsored_campaign_id.trim() }]
        : [];
    if (rawSponsoredAttrs.length > 0) {
      for (const co of childOrdersToInsert) {
        const matched = rawSponsoredAttrs.find((a: any) => {
          const cid = String(a?.campaign_id || a?.campaignId || '').trim();
          if (!cid) return false;
          const aProd = String(a?.product_id || a?.productId || '').trim();
          const aSeller = String(a?.seller_id || a?.sellerId || '').trim();
          if (aProd && aProd === String(co.product_id || '')) return true;
          if (!aProd && aSeller && aSeller === String(co.seller_id || '')) return true;
          if (!aProd && !aSeller) return true;
          return false;
        });
        const matchedCampId = matched ? String(matched.campaign_id || matched.campaignId || '').trim() : '';
        if (matchedCampId) {
          await recordPendingOrderAttribution({
            db: env.DB,
            orderId: co.id,
            parentOrderId,
            campaignId: matchedCampId,
            sellerId: String(co.seller_id),
            productId: co.product_id ? String(co.product_id) : null,
            orderAmountCore: Number(co.price_core || 0),
          }).catch((err) =>
            logSponsoredRoasSyncError(
              env.DB,
              {
                operation: 'record_pending',
                source: 'seller_orders_multi',
                orderId: String(co.id),
                parentOrderId,
                campaignId: matchedCampId,
              },
              err
            )
          );
        }
      }
    }

    await logAdminAudit(env.DB, {
      actorName: buyer.username || buyer.email,
      actorEmail: buyer.email,
      action: 'SELLER_PARENT_ORDER_CREATED',
      targetId: parentOrderId,
      details: {
        parent_order_code: parentOrderCode,
        total_amount: totalAmount,
        payment_channel: parentChannel,
        child_orders_count: childOrdersToInsert.length,
        shop_groups_count: shopGroupsMap.size,
      },
    }).catch(() => {});

    const stockDepleted = await checkAnyProductStockDepleted(
      env.DB,
      childOrdersToInsert.map((co) => co.product_id)
    );

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Store order created successfully!',
        parent_order: {
          id: parentOrderId,
          parent_order_code: parentOrderCode,
          gross_amount: grossTotalBeforeVoucher,
          shop_discount_total: grossTotalBeforeVoucher - totalAfterShopVouchers,
          platform_voucher_code: appliedPlatformVoucher ? appliedPlatformVoucher.code : null,
          platform_discount_core: platformDiscountCore,
          total_amount: totalAmount,
          payment_method: parentMethod,
          payment_channel: parentChannel,
          status: 'PENDING_PAYMENT',
          expires_at: expiresAt,
          seconds_left: Math.floor((expiresAtMs - now) / 1000),
        },
        shop_groups: Array.from(shopGroupsMap.values()),
        fx_rates: fxRates,
        child_orders: childOrdersToInsert.map((co) => ({
          id: co.id,
          order_code: co.order_code,
          seller_id: co.seller_id,
          seller_name: co.seller_name,
          payee_seller_id: co.gateway_payee_seller_id || co.seller_id,
          payee_seller_name: co.payee_seller_name || co.seller_name,
          gateway_payee_seller_id: co.gateway_payee_seller_id || null,
          affiliate_settlement_mode: co.affiliate_settlement_mode || null,
          affiliate_partnership_id: co.affiliate_partnership_id || null,
          affiliate_credit_reserved_vnd: co.affiliate_credit_reserved_vnd || 0,
          product_id: co.product_id,
          product_name: co.product_name,
          product_type: co.product_type,
          gross_price_core: co.gross_price_core,
          discount_core: co.discount_core || 0,
          voucher_code: co.voucher_code || null,
          platform_voucher_code: co.platform_voucher_code || null,
          platform_discount_core: co.platform_discount_core || 0,
          price_core: co.price_core,
          shipping_fee: co.shipping_fee_allocated || 0,
          shipping_address: co.shipping_address || null,
          shipping_carrier: co.shipping_carrier || null,
          tracking_code: null,
          status: co.status,
          payment_channel: co.payment_channel,
          shop_qr_group_code: co.shop_qr_group_code,
          expires_at: co.expires_at,
          qr_allowed: co.qr_allowed,
          qr_ineligible_reason: co.qr_ineligible_reason,
          momo_allowed: Boolean(co.momo_allowed),
          momo_ineligible_reason: co.momo_ineligible_reason || null,
          crypto_allowed: Boolean(co.crypto_allowed),
          crypto_ineligible_reason: co.crypto_ineligible_reason || null,
          alipay_allowed: Boolean(co.alipay_allowed),
          alipay_ineligible_reason: co.alipay_ineligible_reason || null,
          qr_payload: co.qr_payload,
          qr_content: co.qr_content,
          bank_name: co.bank_name,
          account_number: co.account_number,
          bank_account: co.bank_account,
          has_api_token: co.has_api_token,
        })),
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'X-Stock-Depleted': stockDepleted ? '1' : '0' } }
    );
  } catch (err: any) {
    console.error('[createSellerMultiOrder error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to create store order.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
