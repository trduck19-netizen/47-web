import { verifyMemberAuth } from '../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../services/d1_service';
import { assertPlatformWalletEnabled, decryptCode, getMarketplaceConfig } from '../../services/marketplace_service';
import { calculate3WaySplit, syncAffiliatePriceAndStock } from '../../services/seller_affiliate_service';
import { dispatchSupplierFulfillmentWebhook } from '../../services/supplier_connector_service';
import {
  enrollPaidOrderIntoDailyBillingIfApplicable,
  normalizeProductBillingMode,
  requireSellerDirectSepayActive,
} from '../../services/billing_service';
import { evaluatePostpaidTrustEligibility, POSTPAID_MIN_TRUST_SCORE } from '../../services/trust_service';
import {
  buildOrderRiskAckStatements,
  computeClientIpHash,
  enforceBuyerCheckoutRiskGate,
} from '../../services/scam_risk_service';
import { attributeOrderToSponsored } from '../../services/sponsored_slots_service';
import {
  getVoucherPolicy,
  validateSellerVoucherForItems,
  claimSellerVoucherSlot,
  releaseSellerVoucherRedemptionsByOrder,
  validatePlatformVoucher,
  claimPlatformVoucherSlot,
  releasePlatformVoucherAtomic,
  recordPlatformVoucherSubsidy,
} from '../../services/voucher_helper';
import { resolveServerEnforcedShippingFee } from '../../services/shipping_carrier_service';
import { enforceSellerNotExpired } from '../../services/seller_lifecycle_service';
import { enforceUserApiPaymentGuard, parseUserAiWalletPermissions } from '../../services/user_ai_api_service';
import {
  BountyQuotePayload,
  completeBountyForPaidOrders,
  ensureBountySchema,
  verifyBountyQuoteToken,
} from '../../services/buyer_bounty_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  PEPPER_SALT?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST: Mua hàng bằng ví Core & giao mã tự động tức thì (§6.2)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database chưa sẵn sàng.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // ISSUE-424: Auth (401) BEFORE feature gate (503) & schema writes
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập để thanh toán mua mã.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
    if (walletGateRes) return walletGateRes;

    await ensureMarketplaceSchema(env.DB);

    const buyer = auth.member;
    const body = (await request.json().catch(() => ({}))) as any;
    const { product_id } = body;
    const bountyQuoteToken = String(body?.bounty_quote_token || '').trim();
    const reqQty = body?.quantity !== undefined ? Math.floor(Number(body.quantity)) : 1;

    if (!product_id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã sản phẩm (product_id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Kiểm tra sản phẩm và thông tin gian hàng (chặn EXTERNAL_LINK trước xử lý bounty_quote_token)
    const product = await env.DB
      .prepare(`
        SELECT sp.*, s.name as seller_name, s.status as seller_status, s.is_vacation, s.owner_member_id,
               s.pending_balance_core, s.available_balance_core, s.withdrawn_balance_core
        FROM seller_products sp
        JOIN sellers s ON sp.seller_id = s.id
        WHERE sp.id = ? AND sp.deleted_at IS NULL AND s.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(product_id)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Sản phẩm không tồn tại hoặc đã bị xóa.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (String(product.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'EXTERNAL_LISTING_REDIRECT_ONLY',
          error: 'Sản phẩm liên kết sàn ngoài chỉ hỗ trợ chuyển hướng mua trực tiếp trên sàn đích.',
          external_platform: product.external_platform || null,
          external_domain: product.external_domain || null,
          outbound_path: `/api/out/${product.id}`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    let validatedBounty: BountyQuotePayload | null = null;
    if (bountyQuoteToken) {
      await ensureBountySchema(env.DB);
      const bVal = await verifyBountyQuoteToken(bountyQuoteToken, env, String(buyer.id));
      if (!bVal.ok || !bVal.data) {
        return new Response(
          JSON.stringify({
            success: false,
            code: bVal.code || 'BOUNTY_QUOTE_INVALID',
            error: bVal.error || 'Mã báo giá Bounty không hợp lệ.',
            ...(bVal.error_en ? { error_en: bVal.error_en } : {}),
          }),
          { status: bVal.status || 400, headers: CORS_HEADERS }
        );
      }
      if (reqQty !== 1 || (Array.isArray(body?.items) && body.items.length !== 1)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_SINGLE_ITEM_ONLY',
            error: 'Đơn hàng Bounty chỉ cho phép thanh toán đúng 1 sản phẩm với số lượng 1.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (String(product_id || '').trim() !== bVal.data.product_id) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'BOUNTY_PRODUCT_MISMATCH',
            error: 'Sản phẩm không khớp với lời chào hàng Bounty đã chọn.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      validatedBounty = bVal.data;
    }

    if (product.status !== 'APPROVED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Sản phẩm hiện chưa được mở bán.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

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
          error: sellerExpCheck.error || 'Gian hàng này đã hết hạn sử dụng.',
          error_en: sellerExpCheck.error_en,
        }),
        { status: sellerExpCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }

    if (product.seller_status !== 'TRIAL' && product.seller_status !== 'ACTIVE') {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng này hiện đang tạm ngừng hoạt động.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (product.is_vacation) {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng hiện đang nghỉ bán, tạm thời không nhận đơn mới.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (product.owner_member_id === buyer.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Bạn không thể tự mua sản phẩm của chính gian hàng mình.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Kiểm tra cảnh báo rủi ro lừa đảo gian hàng (Đợt 2–3: BLOCKED 403, HIGH yêu cầu xác nhận 400)
    const acknowledgedSellerIds = Array.isArray(body?.risk_acknowledged_seller_ids)
      ? body.risk_acknowledged_seller_ids.map((s: any) => String(s || '').trim()).filter(Boolean)
      : [];
    const acknowledgeHighRisk = Boolean(body?.acknowledge_high_risk || body?.acknowledged_high_risk);
    const riskGate = await enforceBuyerCheckoutRiskGate({
      db: env.DB,
      sellerIds: [product.seller_id],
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

    if (normalizeProductBillingMode(product.billing_mode) !== 'ONE_TIME') {
      if (normalizeProductBillingMode(product.billing_mode) === 'POSTPAID_DAILY') {
        const trustGate = await evaluatePostpaidTrustEligibility(env.DB, String(buyer.id));
        if (!trustGate.allowed) {
          return new Response(
            JSON.stringify({
              success: false,
              error: trustGate.error || `Sản phẩm dùng trước trả sau yêu cầu Điểm Uy Tín >= ${POSTPAID_MIN_TRUST_SCORE}.`,
              code: trustGate.code || 'POSTPAID_TRUST_THRESHOLD_REQUIRED',
              trust_score: trustGate.trustScore,
              required_score: POSTPAID_MIN_TRUST_SCORE,
            }),
            { status: 403, headers: CORS_HEADERS }
          );
        }
      }
      const sepayGate = await requireSellerDirectSepayActive(env.DB, product.seller_id);
      if (!sepayGate.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Sản phẩm thu tiền định kỳ "${product.name}" yêu cầu gian hàng đang bật cổng Direct SePay hợp lệ.`,
            code: 'DIRECT_SEPAY_REQUIRED_FOR_DAILY_BILLING',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // 2. Đọc cấu hình sàn động + kiểm tra trạng thái liên shop (chặn ANTI_LOSS_PAUSED / HIDDEN / tắt liên shop)
    const mConfig = await getMarketplaceConfig(env.DB);
    const isAffiliate = product.is_affiliate === 1 && Boolean(product.origin_product_id);
    const sourceProductId = isAffiliate ? product.origin_product_id : product.id;
    const supplierSellerId = isAffiliate ? product.origin_seller_id : null;
    let affiliateBreakdownJson: string | null = null;
    let origProd: any = null;

    if (isAffiliate) {
      if (!mConfig.affiliate_enabled) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Tính năng mua sản phẩm bán lại liên gian hàng đang tạm dừng bởi Quản trị viên.',
            code: 'AFFILIATE_DISABLED',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      origProd = await env.DB
        .prepare('SELECT id, seller_id, price_core, resell_enabled, resell_discount_pct, resell_commission_pct, resell_map_price, product_type, stock_quantity, status, deleted_at, COALESCE(is_paused, 0) as is_paused FROM seller_products WHERE id = ? LIMIT 1')
        .bind(product.origin_product_id)
        .first<any>();

      const listing = await env.DB
        .prepare('SELECT id, partnership_id, markup_type, markup_value, price_mode, locked_price, status, price_warning FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1')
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
          JSON.stringify({
            success: false,
            error: 'Sản phẩm gốc từ Nhà Cung Cấp đã ngừng bán lại.',
            code: 'SUPPLIER_DISABLED',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const supSellerRow = origProd.seller_id
        ? await env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1').bind(origProd.seller_id).first<any>()
        : null;
      if (supSellerRow && !supSellerRow.deleted_at) {
        const supExpCheck = await enforceSellerNotExpired(env.DB, supSellerRow, env);
        if (!supExpCheck.allowed) {
          return new Response(
            JSON.stringify({
              success: false,
              code: supExpCheck.code || 'SELLER_TRIAL_EXPIRED',
              error: 'Gian hàng Nhà Cung Cấp đã hết hạn sử dụng.',
              error_en: supExpCheck.error_en,
            }),
            { status: supExpCheck.httpStatus || 403, headers: CORS_HEADERS }
          );
        }
      }
      if (
        !supSellerRow ||
        supSellerRow.deleted_at ||
        (supSellerRow.status !== 'ACTIVE' && supSellerRow.status !== 'TRIAL') ||
        Number(supSellerRow.is_vacation || 0) === 1
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Gian hàng Nhà Cung Cấp hiện không mở bán hoặc đang tạm nghỉ.',
            code: 'SUPPLIER_DISABLED',
          }),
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
              ? 'Sản phẩm bán lại đang bị tạm khóa chống lỗ do giá gốc thay đổi. Vui lòng quay lại sau.'
              : isListingOos
                ? 'Sản phẩm tạm thời hết hàng trong kho Nhà Cung Cấp. Vui lòng quay lại sau.'
                : 'Sản phẩm bán lại hiện đang tạm ngừng kinh doanh.',
            code: isAntiLoss ? 'ANTI_LOSS_PAUSED' : (isListingOos ? 'OUT_OF_STOCK' : 'AFFILIATE_LISTING_PAUSED'),
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const partnership = await env.DB
        .prepare('SELECT status FROM seller_affiliate_partnerships WHERE id = ? LIMIT 1')
        .bind(listing.partnership_id)
        .first<{ status: string }>();

      if (!partnership || partnership.status !== 'APPROVED') {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Liên kết giữa hai gian hàng chưa được phê duyệt hoặc đã bị tạm khóa.',
            code: 'PARTNERSHIP_NOT_APPROVED',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const affSplitParams = {
        basePrice: Number(origProd.price_core) || 0,
        markupType: (listing.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT') as 'PERCENT' | 'FIXED',
        markupValue: Number(listing.markup_value) || 0,
        discountPct: Number(origProd.resell_discount_pct) || 0,
        commissionPct: Number(origProd.resell_commission_pct) || 0,
        isPhysical: String(origProd.product_type || '').toLowerCase() === 'physical',
        mapPrice: Number(origProd.resell_map_price) || 0,
        priceMode: (listing.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA') as 'FORMULA' | 'LOCKED',
        lockedPrice: listing.locked_price ?? null,
        digitalFeePct: mConfig.affiliate_digital_fee_pct,
        physicalFeePct: mConfig.affiliate_physical_fee_pct,
      };
      const split = calculate3WaySplit(affSplitParams);

      if (mConfig.affiliate_auto_pause_on_loss && (split.resellerPayout < 0 || split.sellingPrice < Number(origProd.price_core))) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Sản phẩm bán lại bị tạm khóa chống lỗ vì giá bán thấp hơn giá gốc Nhà Cung Cấp.',
            code: 'ANTI_LOSS_PAUSED',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      affiliateBreakdownJson = JSON.stringify(split);
      (product as any).__liveAffiliateSellingPrice = split.sellingPrice;
      (product as any).__affSplitParams = affSplitParams;
    }

    const effectiveProductType = String((isAffiliate ? origProd?.product_type : product.product_type) || product.product_type || 'digital').toLowerCase();
    const effectiveFulfillmentMode = String(product.fulfillment_mode || '').toUpperCase();
    const isPhysical = effectiveProductType === 'physical';
    const isManualService = !isPhysical && effectiveFulfillmentMode === 'MANUAL_SERVICE';
    const usesStockQuantity = isPhysical || isManualService;

    // Xác thực phân loại biến thể (nếu sản phẩm có variants_json)
    let selectedVariantObj: any = null;
    let unitPriceCore = validatedBounty
      ? Number(validatedBounty.offered_price_core)
      : isAffiliate && Number.isFinite(Number((product as any).__liveAffiliateSellingPrice))
        ? Number((product as any).__liveAffiliateSellingPrice)
        : Number(product.price_core) || 0;
    if (!isAffiliate && product.variants_json) {
      try {
        const parsedVars = JSON.parse(product.variants_json);
        if (Array.isArray(parsedVars) && parsedVars.length > 0) {
          const reqVarId = String(body.variant_id || '').trim();
          const matched = reqVarId
            ? parsedVars.find((v: any) => String(v.id) === reqVarId || String(v.name) === reqVarId)
            : parsedVars[0];
          if (matched) {
            selectedVariantObj = matched;
            if (Number(matched.price_core) > 0) {
              unitPriceCore = Number(matched.price_core);
            }
          }
        }
      } catch {}
    }

    const buyerNoteClean = body.buyer_note ? String(body.buyer_note).trim().slice(0, 400) : null;

    // Kiểm tra và tính giảm giá Mã Gian Hàng (Shop) & Mã Sàn (Core only stacking)
    let appliedVoucher: any = null;
    let discountCore = 0;
    const reqVoucherCode = String(body.voucher_code || '').toUpperCase().trim();
    if (reqVoucherCode) {
      if (isAffiliate) {
        return new Response(
          JSON.stringify({ success: false, error: 'Mã giảm giá riêng của gian hàng không áp dụng cho sản phẩm liên kết (Affiliate).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const shopVal = await validateSellerVoucherForItems(env.DB, {
        sellerId: product.seller_id,
        code: reqVoucherCode,
        memberId: buyer.id,
        items: [
          {
            product_id: product.id,
            price_core: unitPriceCore,
            quantity: 1,
            shop_category: product.shop_category || product.game_slug || '',
          },
        ],
      });
      if (!shopVal.valid || !shopVal.voucher) {
        return new Response(
          JSON.stringify({ success: false, error: shopVal.error || `Mã giảm giá "${reqVoucherCode}" không hợp lệ.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      appliedVoucher = shopVal.voucher;
      discountCore = Math.max(0, Math.min(unitPriceCore - 1, shopVal.discountCore));
    }

    let appliedPlatformVoucher: any = null;
    let platformDiscountCore = 0;
    const reqPlatformVoucherCode = String(body.platform_voucher_code || '').toUpperCase().trim();
    if (reqPlatformVoucherCode) {
      const voucherPolicy = await getVoucherPolicy(env.DB);
      if (appliedVoucher && !voucherPolicy.allow_platform_shop_stacking) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Chính sách sàn hiện không cho phép dùng đồng thời Mã Sàn và Mã Gian Hàng.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const pvVal = await validatePlatformVoucher(env.DB, {
        code: reqPlatformVoucherCode,
        memberId: buyer.id,
        grossAmountCore: unitPriceCore,
        isPhysical,
        productCategory: product.category || product.game_slug || '',
      });
      if (!pvVal.valid || !pvVal.voucher) {
        return new Response(
          JSON.stringify({ success: false, error: pvVal.error || `Mã giảm giá sàn "${reqPlatformVoucherCode}" không hợp lệ.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const afterShopCore = Math.max(1, unitPriceCore - discountCore);
      appliedPlatformVoucher = pvVal.voucher;
      platformDiscountCore = Math.max(0, Math.min(afterShopCore - 1, pvVal.discountCore));
    }

    let availableCode: any = null;
    let plainDeliveredCode: string | null = null;
    let currentPhysicalStock = 0;

    if (usesStockQuantity) {
      const stockRow = isAffiliate
        ? origProd
        : product;
      currentPhysicalStock = Number(stockRow?.stock_quantity || 0);
      if (currentPhysicalStock < 1) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sản phẩm tạm thời hết hàng trong kho. Vui lòng quay lại sau.', code: 'OUT_OF_STOCK' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    } else {
      availableCode = await env.DB
        .prepare(`
          SELECT id, code_encrypted FROM seller_codes
          WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
          ORDER BY created_at ASC
          LIMIT 1
        `)
        .bind(sourceProductId)
        .first<any>();

      if (!availableCode) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sản phẩm tạm thời hết mã trong kho. Vui lòng quay lại sau.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const reqShipName = String(body?.shipping_name ?? body?.shippingName ?? body?.shipping_info?.name ?? body?.shippingInfo?.name ?? '').trim();
    const reqShipPhone = String(body?.shipping_phone ?? body?.shippingPhone ?? body?.shipping_info?.phone ?? body?.shippingInfo?.phone ?? '')
      .trim()
      .replace(/\s+/g, '');
    const reqShipAddress = String(body?.shipping_address ?? body?.shippingAddress ?? body?.shipping_info?.address ?? body?.shippingInfo?.address ?? '').trim();
    const reqShipNote = String(body?.shipping_note ?? body?.shippingNote ?? body?.shipping_info?.note ?? body?.shippingInfo?.note ?? buyerNoteClean ?? '').trim();
    const reqShipCarrier = String(body?.shipping_carrier ?? body?.shippingCarrier ?? body?.carrier ?? 'GHTK').trim().toUpperCase();
    let resolvedShippingFee = 0;
    let normalizedShippingCarrier: string | null = null;

    if (isPhysical) {
      if (
        reqShipName.length < 2 ||
        !/^(0|\+84)[35789][0-9]{8}$/.test(reqShipPhone) ||
        reqShipAddress.length < 6
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MISSING_PHYSICAL_SHIPPING_INFO',
            error:
              'Đơn hàng vật lý yêu cầu đầy đủ họ tên người nhận, số điện thoại di động VN hợp lệ và địa chỉ nhận hàng chi tiết (tối thiểu 6 ký tự).',
            error_en:
              'Physical orders require recipient full name, a valid Vietnam mobile phone number, and a detailed delivery address (at least 6 characters).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const feeResolution = resolveServerEnforcedShippingFee({
        carrier: reqShipCarrier,
        address: reqShipAddress,
        rawClientFee: body?.shipping_fee ?? body?.shippingFee,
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
      resolvedShippingFee = feeResolution.fee;
      normalizedShippingCarrier = feeResolution.carrier;
      if (isAffiliate && (product as any).__affSplitParams && resolvedShippingFee > 0) {
        affiliateBreakdownJson = JSON.stringify(
          calculate3WaySplit({
            ...(product as any).__affSplitParams,
            shippingFee: resolvedShippingFee,
          })
        );
      }
    }

    // 2.9. Personal User API Payment Pre-Flight Guard (chặn sớm trước khi đọc/lộ current_balance_core)
    const preflightPayGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 0,
      endpoint: '/api/seller-orders',
    });
    if (!preflightPayGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: preflightPayGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: preflightPayGuard.error,
        }),
        { status: preflightPayGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 3. Kiểm tra số dư Core của người mua
    const memberRow = await env.DB
      .prepare("SELECT id, balance, email, username FROM members WHERE id = ? LIMIT 1")
      .bind(buyer.id)
      .first<any>();

    const userCore = Number(memberRow?.balance ?? buyer.balance) || 0;
    const priceCore = Math.max(1, unitPriceCore - discountCore) + resolvedShippingFee;
    const buyerPayCore = Math.max(1, priceCore - platformDiscountCore);

    // Dry-run Quota Check TRƯỚC kiểm tra số dư ví (chống oracle 400 vs 403 dò số dư)
    const dryRunPayGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: buyerPayCore,
      dryRun: true,
      endpoint: '/api/seller-orders',
    });
    if (!dryRunPayGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: dryRunPayGuard.code || 'WALLET_DAILY_LIMIT_EXCEEDED',
          error: dryRunPayGuard.error,
        }),
        { status: dryRunPayGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const canExposeBalance =
      auth.authSource !== 'USER_API_KEY' ||
      Boolean(
        parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).payment_enabled &&
          parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).wallet_view
      );
    if (userCore < buyerPayCore) {
      return new Response(
        JSON.stringify(
          canExposeBalance
            ? {
                success: false,
                error: `Số dư ví không đủ để thanh toán. Bạn có ${userCore} Core, đơn hàng cần ${buyerPayCore} Core.`,
                required_core: buyerPayCore,
                current_balance_core: userCore,
              }
            : {
                success: false,
                error: 'Số dư ví không đủ để thanh toán đơn hàng này.',
                required_core: buyerPayCore,
                wallet_hidden: true,
              }
        ),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!usesStockQuantity) {
      if (!env.MARKETPLACE_CODE_KEY || !env.MARKETPLACE_CODE_KEY.trim()) {
        return new Response(
          JSON.stringify({ success: false, error: 'Chưa cấu hình biến môi trường MARKETPLACE_CODE_KEY trên máy chủ.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }
      // 4. Giải mã code trước để giao ngay
      plainDeliveredCode = await decryptCode(availableCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
    }

    const holdHours = mConfig.hold_hours || 168;
    const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();

    const orderId = `sord_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const orderCode = `CGM-${Date.now().toString().slice(-6)}-${Math.random().toString(36).substring(2, 5).toUpperCase()}`;
    const ledgerId = `ledg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    const currentHeld = Number(product.pending_balance_core) || 0;
    const currentAvailable = Number(product.available_balance_core) || 0;
    const currentWithdrawn = Number(product.withdrawn_balance_core) || 0;
    const newHeld = currentHeld + priceCore;

    // 4.5. Personal User API Payment Guard (manual switch + auto_approve_pay + atomic daily/per-order cap)
    const payGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: buyerPayCore,
      endpoint: '/api/seller-orders',
    });
    if (!payGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: payGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: payGuard.error,
        }),
        { status: payGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 5. Giao dịch 3 pha Reserve-First có hoàn tác rõ ràng (chống đua tranh tồn kho & số dư):
    // - Pha 1: Khóa kho vật lý (stock_quantity - 1) hoặc giữ mã số (IN_STOCK -> RESERVED) TRƯỚC khi chạm tiền/đơn
    // - Pha 2: Trừ ví Core người mua (balance >= priceCore); nếu thất bại -> hoàn tác Pha 1 ngay lập tức
    // - Pha 3: Batch chốt đơn (SOLD nếu hàng số + cộng pending + ghi HOLD ledger + INSERT seller_orders PAID); nếu lỗi -> hoàn tác cả Pha 2 & Pha 1
    const rollbackStockOrCode = async () => {
      await payGuard.releaseReservation();
      if (usesStockQuantity) {
        await env.DB.prepare(`
          UPDATE seller_products
          SET stock_quantity = stock_quantity + 1, updated_at = ?
          WHERE id = ?
        `).bind(new Date().toISOString(), sourceProductId).run().catch(() => {});
      } else if (availableCode?.id) {
        await env.DB.prepare(`
          UPDATE seller_codes
          SET status = 'IN_STOCK', order_id = NULL, updated_at = ?
          WHERE id = ? AND order_id = ? AND status = 'RESERVED'
        `).bind(new Date().toISOString(), availableCode.id, orderId).run().catch(() => {});
      }
    };

    // Pha 1: Giữ kho / mã trước
    let reserveRes: any;
    try {
      reserveRes = usesStockQuantity
        ? await env.DB.prepare(`
            UPDATE seller_products
            SET stock_quantity = stock_quantity - 1, updated_at = ?
            WHERE id = ? AND stock_quantity >= 1
          `).bind(nowIso, sourceProductId).run()
        : await env.DB.prepare(`
            UPDATE seller_codes
            SET status = 'RESERVED', order_id = ?, updated_at = ?
            WHERE id = ? AND status = 'IN_STOCK'
          `).bind(orderId, nowIso, availableCode.id).run();
    } catch (reserveErr) {
      await payGuard.releaseReservation();
      throw reserveErr;
    }

    const reserveChanges = Number(reserveRes?.meta?.changes ?? reserveRes?.changes ?? 0);
    if (reserveChanges !== 1) {
      await payGuard.releaseReservation();
      return new Response(
        JSON.stringify({
          success: false,
          error: isPhysical
            ? 'Sản phẩm vật lý vừa hết tồn kho. Vui lòng thử lại sau.'
            : 'Mã kho vừa được khách hàng khác mua. Vui lòng thử lại.',
          code: 'STOCK_RACE_CONFLICT',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // Pha 2: Giữ lượt dùng Voucher (chưa trừ ví Core ở bước này — ví Core chỉ trừ nguyên tử cùng lúc chốt đơn trong Pha 3 db.batch())
    let platformVoucherClaimedThisTx = false;
    const rollbackAllOnVoucherRace = async () => {
      await releaseSellerVoucherRedemptionsByOrder(env.DB, orderId);
      if (platformVoucherClaimedThisTx && appliedPlatformVoucher?.id) {
        await releasePlatformVoucherAtomic(env.DB, {
          parentOrderId: orderId,
          voucherCode: appliedPlatformVoucher.code,
          voucherId: appliedPlatformVoucher.id,
          nowIso: new Date().toISOString(),
        }).catch(() => {});
      }
      await rollbackStockOrCode();
    };

    try {
      if (appliedVoucher?.id) {
        const svClaim = await claimSellerVoucherSlot(env.DB, {
          voucherId: appliedVoucher.id,
          code: appliedVoucher.code,
          sellerId: product.seller_id,
          memberId: buyer.id,
          orderId,
          discountCore,
          perUserLimit: Number(appliedVoucher.per_user_limit || 1),
        });
        if (!svClaim.ok) {
          await rollbackAllOnVoucherRace();
          return new Response(
            JSON.stringify({ success: false, error: svClaim.error || 'Không thể áp dụng mã giảm giá shop.' }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
      }

      if (appliedPlatformVoucher?.id && platformDiscountCore > 0) {
        const pvClaim = await claimPlatformVoucherSlot(env.DB, {
          voucherId: appliedPlatformVoucher.id,
          code: appliedPlatformVoucher.code,
          orderId,
          memberId: buyer.id,
          discountAmount: platformDiscountCore,
          perUserLimit: Number(appliedPlatformVoucher.per_user_limit || 1),
        });
        if (!pvClaim.ok) {
          await rollbackAllOnVoucherRace();
          return new Response(
            JSON.stringify({ success: false, error: pvClaim.error || 'Không thể áp dụng mã giảm giá sàn.' }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        platformVoucherClaimedThisTx = !pvClaim.alreadyRedeemed;
      }
    } catch (voucherClaimErr) {
      await rollbackAllOnVoucherRace();
      throw voucherClaimErr;
    }

    // Pha 3: Batch chốt đơn nguyên tử (trừ ví Core + kiểm changes()=1 + ghi wallet_transactions + SOLD + cộng pending + HOLD ledger + INSERT seller_orders trong 1 db.batch())
    const walletTxId = `wtx_core_${orderId}`;
    const finalizeStatements: any[] = [];
    if (buyerPayCore > 0) {
      finalizeStatements.push(
        env.DB.prepare(`
          UPDATE members
          SET balance = balance - ?, updated_at = ?
          WHERE id = ? AND balance >= ?
        `).bind(buyerPayCore, nowIso, buyer.id, buyerPayCore),
        env.DB.prepare(`
          SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_buyer_balance_invariant') END
        `),
        env.DB.prepare(`
          INSERT INTO wallet_transactions (
            id, member_id, member_email, type, amount, balance_before, balance_after,
            description, status, created_at, order_id
          )
          SELECT ?, id, COALESCE(email, ''), 'ORDER_PAYMENT', ?, balance + ?, balance, ?, 'COMPLETED', ?, ?
          FROM members WHERE id = ?
        `).bind(
          walletTxId,
          -buyerPayCore,
          buyerPayCore,
          `Mua lẻ bằng ví Core (Đơn hàng ${orderCode} - ${product.name})`,
          nowIso,
          orderId,
          buyer.id
        )
      );
    }
    if (!usesStockQuantity && availableCode?.id) {
      finalizeStatements.push(
        env.DB.prepare(`
          UPDATE seller_codes
          SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
          WHERE id = ? AND status = 'RESERVED' AND order_id = ?
        `).bind(orderId, nowIso, nowIso, availableCode.id, orderId),
        env.DB.prepare(`
          SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_code_sold_invariant') END
        `)
      );
    }

    finalizeStatements.push(
      // Cộng Core chờ rút cho gian hàng (shop nhận gross - shop_discount; sàn trợ giá phần Mã Sàn)
      env.DB.prepare(`
        UPDATE sellers
        SET pending_balance_core = pending_balance_core + ?, updated_at = ?
        WHERE id = ?
      `).bind(priceCore, nowIso, product.seller_id),

      // Ghi dòng HOLD vào sổ cái seller_ledger
      env.DB.prepare(`
        INSERT INTO seller_ledger (
          id, seller_id, order_id, type, amount_core,
          balance_held_after, balance_available_after, balance_withdrawn_after,
          actor, reason, created_at
        ) VALUES (?, ?, ?, 'HOLD', ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        ledgerId,
        product.seller_id,
        orderId,
        priceCore,
        newHeld,
        currentAvailable,
        currentWithdrawn,
        buyer.username || buyer.email || 'buyer_core_wallet',
        `Mua lẻ bằng ví Core (Đơn hàng ${orderCode})`,
        nowIso
      ),

      // Thêm đơn hàng trạng thái PROCESSING (vật lý) hoặc PAID (hàng số) trong 168h giữ tiền
      validatedBounty
        ? env.DB.prepare(`
            INSERT INTO seller_orders (
              id, order_code, buyer_member_id, buyer_name, buyer_email,
              seller_id, product_id, product_name, game_slug, code_id,
              delivered_code, price_core, discount_core, voucher_code,
              payment_method, product_type, hold_until,
              selected_variant_json, buyer_note,
              status, supplier_seller_id, is_affiliate_order, affiliate_breakdown,
              created_at, updated_at,
              platform_voucher_code, platform_discount_core,
              bounty_id, bounty_proposal_id,
              shipping_address, shipping_carrier, fulfillment_note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CORE', ?, ?, ?, ?, '${isPhysical ? 'PROCESSING' : 'PAID'}', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            orderId,
            orderCode,
            buyer.id,
            isPhysical ? reqShipName : (buyer.username || buyer.email),
            buyer.email,
            product.seller_id,
            product.id,
            selectedVariantObj ? `${product.name} (${selectedVariantObj.name})` : product.name,
            product.game_slug,
            availableCode ? availableCode.id : null,
            plainDeliveredCode,
            priceCore,
            discountCore,
            appliedVoucher ? appliedVoucher.code : null,
            isPhysical ? 'physical' : 'digital',
            holdUntil,
            isPhysical
              ? JSON.stringify({
                  ...(selectedVariantObj && typeof selectedVariantObj === 'object' ? selectedVariantObj : {}),
                  variant_id: selectedVariantObj?.id,
                  variant_name: selectedVariantObj?.name,
                  shipping_fee: resolvedShippingFee,
                  recipient_name: reqShipName,
                  recipient_phone: reqShipPhone,
                  shipping_note: reqShipNote || undefined,
                })
              : (selectedVariantObj ? JSON.stringify(selectedVariantObj) : null),
            buyerNoteClean,
            supplierSellerId,
            isAffiliate ? 1 : 0,
            affiliateBreakdownJson,
            nowIso,
            nowIso,
            appliedPlatformVoucher ? appliedPlatformVoucher.code : null,
            platformDiscountCore,
            validatedBounty.bounty_id,
            validatedBounty.proposal_id,
            isPhysical ? reqShipAddress : null,
            isPhysical ? normalizedShippingCarrier : null,
            isPhysical ? (reqShipNote || null) : null
          )
        : env.DB.prepare(`
            INSERT INTO seller_orders (
              id, order_code, buyer_member_id, buyer_name, buyer_email,
              seller_id, product_id, product_name, game_slug, code_id,
              delivered_code, price_core, discount_core, voucher_code,
              payment_method, product_type, hold_until,
              selected_variant_json, buyer_note,
              status, supplier_seller_id, is_affiliate_order, affiliate_breakdown,
              created_at, updated_at,
              platform_voucher_code, platform_discount_core,
              shipping_address, shipping_carrier, fulfillment_note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CORE', ?, ?, ?, ?, '${isPhysical ? 'PROCESSING' : 'PAID'}', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).bind(
            orderId,
            orderCode,
            buyer.id,
            isPhysical ? reqShipName : (buyer.username || buyer.email),
            buyer.email,
            product.seller_id,
            product.id,
            selectedVariantObj ? `${product.name} (${selectedVariantObj.name})` : product.name,
            product.game_slug,
            availableCode ? availableCode.id : null,
            plainDeliveredCode,
            priceCore,
            discountCore,
            appliedVoucher ? appliedVoucher.code : null,
            isPhysical ? 'physical' : 'digital',
            holdUntil,
            isPhysical
              ? JSON.stringify({
                  ...(selectedVariantObj && typeof selectedVariantObj === 'object' ? selectedVariantObj : {}),
                  variant_id: selectedVariantObj?.id,
                  variant_name: selectedVariantObj?.name,
                  shipping_fee: resolvedShippingFee,
                  recipient_name: reqShipName,
                  recipient_phone: reqShipPhone,
                  shipping_note: reqShipNote || undefined,
                })
              : (selectedVariantObj ? JSON.stringify(selectedVariantObj) : null),
            buyerNoteClean,
            supplierSellerId,
            isAffiliate ? 1 : 0,
            affiliateBreakdownJson,
            nowIso,
            nowIso,
            appliedPlatformVoucher ? appliedPlatformVoucher.code : null,
            platformDiscountCore,
            isPhysical ? reqShipAddress : null,
            isPhysical ? normalizedShippingCarrier : null,
            isPhysical ? (reqShipNote || null) : null
          )
    );

    const riskAckStatements = buildOrderRiskAckStatements({
      db: env.DB,
      buyerMemberId: String(buyer.id),
      orders: [{ orderId, parentOrderId: null, sellerId: product.seller_id }],
      risksBySeller: riskGate.risksBySeller,
      ipHash: clientIpHash,
      nowIso,
    });
    if (riskAckStatements.length > 0) {
      finalizeStatements.push(...riskAckStatements);
    }

    if (validatedBounty) {
      finalizeStatements.push(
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
          orderId,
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

    try {
      await env.DB.batch(finalizeStatements);
    } catch (finalizeErr: any) {
      await rollbackAllOnVoucherRace();
      const errMsg = String(finalizeErr?.message || '');
      if (/malformed JSON|bad_buyer_balance_invariant|bad_code_sold_invariant|bad_bounty_invariant/i.test(errMsg)) {
        if (/bad_bounty_invariant/i.test(errMsg)) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'BOUNTY_ALREADY_MATCHED',
              error: 'Yêu cầu săn hàng Bounty vừa được khớp đơn khác hoặc đã hết hạn.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        if (/bad_code_sold_invariant/i.test(errMsg)) {
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Mã kho vừa thay đổi trạng thái trong lúc chốt đơn. Vui lòng thử lại.',
              code: 'STOCK_RACE_CONFLICT',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        if (buyerPayCore > 0) {
          const freshBuyer = await env.DB.prepare('SELECT id, balance, email, username FROM members WHERE id = ? LIMIT 1')
            .bind(buyer.id)
            .first<any>()
            .catch(() => null);
          if (!freshBuyer || Number(freshBuyer.balance || 0) < buyerPayCore || /bad_buyer_balance_invariant/i.test(errMsg)) {
            return new Response(
              JSON.stringify({
                success: false,
                error: 'Số dư không đủ hoặc có giao dịch khác đang thực hiện cùng lúc.',
                code: 'BALANCE_RACE_CONFLICT',
              }),
              { status: 409, headers: CORS_HEADERS }
            );
          }
        }
        if (validatedBounty) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'BOUNTY_ALREADY_MATCHED',
              error: 'Yêu cầu săn hàng Bounty vừa được khớp đơn khác hoặc đã hết hạn.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Mã kho vừa thay đổi trạng thái trong lúc chốt đơn. Vui lòng thử lại.',
            code: 'STOCK_RACE_CONFLICT',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw finalizeErr;
    }

    if (validatedBounty) {
      await completeBountyForPaidOrders(env.DB, [orderId], nowIso).catch(() => {});
    }

    if (appliedPlatformVoucher?.id && platformDiscountCore > 0) {
      await recordPlatformVoucherSubsidy(env.DB, {
        voucherId: appliedPlatformVoucher.id,
        voucherCode: appliedPlatformVoucher.code,
        orderId,
        parentOrderId: null,
        orderTable: 'seller_orders',
        buyerMemberId: buyer.id,
        sellerId: product.seller_id,
        platformDiscountCore,
        grossAmountCore: unitPriceCore,
        netAmountCore: buyerPayCore,
        note: `Trợ giá Mã Sàn ${appliedPlatformVoucher.code} (Mua lẻ Core đơn ${orderCode})`,
      }).catch((e) => console.warn('[SellerOrders] Platform subsidy log warning:', e?.message));
    }

    await enrollPaidOrderIntoDailyBillingIfApplicable(
      env.DB,
      {
        id: orderId,
        order_code: orderCode,
        seller_id: product.seller_id,
        buyer_member_id: buyer.id,
        product_id: product.id,
        price_core: priceCore,
      },
      null
    ).catch((err) => console.warn('[SellerOrders] Daily billing enrollment warning:', err?.message));

    // Ghi audit log & gửi PA2 Supplier Fulfillment Webhook (Non-blocking theo mẫu orders/create.ts)
    const backgroundPromises: Promise<any>[] = [
      logAdminAudit(env.DB, {
        actorName: buyer.username || buyer.email,
        actorEmail: buyer.email,
        action: 'SELLER_ORDER_PURCHASE',
        targetId: orderId,
        details: {
          order_code: orderCode,
          product_name: product.name,
          product_type: isPhysical ? 'physical' : 'digital',
          price_core: priceCore,
          seller_id: product.seller_id,
          supplier_seller_id: supplierSellerId,
          is_affiliate_order: isAffiliate,
          hold_until: holdUntil,
        },
      }).catch(() => {}),
      dispatchSupplierFulfillmentWebhook(env.DB, env, {
        sellerIds: [product.seller_id, ...(supplierSellerId ? [supplierSellerId] : [])],
        orderId,
        orderCode,
        eventType: 'order.paid',
        payloadData: {
          product_id: product.id,
          product_name: product.name,
          product_type: isPhysical ? 'physical' : 'digital',
          game_slug: product.game_slug,
          price_core: priceCore,
          seller_id: product.seller_id,
          supplier_seller_id: supplierSellerId,
          is_affiliate_order: isAffiliate,
          hold_until: holdUntil,
        },
      }).catch((err) => console.warn('[SellerOrders] PA2 webhook dispatch warning:', err?.message)),
    ];

    let stockDepleted = usesStockQuantity ? currentPhysicalStock - 1 <= 0 : false;
    if (!usesStockQuantity) {
      const nextAvailableCode = await env.DB
        .prepare(`
          SELECT 1 as ok FROM seller_codes
          WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
          LIMIT 1
        `)
        .bind(sourceProductId)
        .first<any>()
        .catch(() => null);
      stockDepleted = !nextAvailableCode;
    }

    if (isPhysical && currentPhysicalStock - 1 <= 0) {
      backgroundPromises.push(
        syncAffiliatePriceAndStock(env.DB, sourceProductId, 'STOCK_CHANGE', { newStock: 0 }).catch(() => {})
      );
    }

    if (typeof body?.sponsored_campaign_id === 'string' && body.sponsored_campaign_id.trim()) {
      backgroundPromises.push(
        attributeOrderToSponsored({
          db: env.DB,
          campaignId: body.sponsored_campaign_id.trim(),
          orderAmountCore: buyerPayCore,
          orderId,
          sellerId: String(product.seller_id),
          productId: String(product.id),
        })
      );
    }

    if (context.waitUntil) {
      context.waitUntil(Promise.all(backgroundPromises));
    } else {
      Promise.all(backgroundPromises).catch(() => {});
    }

    const newBalance = Math.max(0, userCore - buyerPayCore);

    return new Response(
      JSON.stringify({
        success: true,
        message: isPhysical
          ? 'Thanh toán thành công! Đơn hàng vật lý đã được chuyển tới gian hàng để đóng gói và vận chuyển.'
          : 'Thanh toán thành công! Mã của bạn đã được giao ngay lập tức.',
        new_balance: canExposeBalance ? newBalance : null,
        wallet_hidden: !canExposeBalance,
        order: {
          id: orderId,
          order_code: orderCode,
          product_name: product.name,
          product_type: isPhysical ? 'physical' : 'digital',
          game_slug: product.game_slug,
          gross_price_core: unitPriceCore,
          price_core: priceCore,
          buyer_paid_core: buyerPayCore,
          discount_core: discountCore,
          voucher_discount_core: discountCore,
          voucher_code: appliedVoucher ? appliedVoucher.code : null,
          platform_voucher_code: appliedPlatformVoucher ? appliedPlatformVoucher.code : null,
          platform_discount_core: platformDiscountCore,
          selected_variant: selectedVariantObj ? selectedVariantObj.name : null,
          buyer_note: buyerNoteClean,
          delivered_code: plainDeliveredCode,
          shipping_fee: resolvedShippingFee,
          shipping_carrier: normalizedShippingCarrier,
          shipping_address: isPhysical ? reqShipAddress : null,
          tracking_code: null,
          status: isPhysical ? 'PROCESSING' : 'PAID',
          hold_until: holdUntil,
          created_at: nowIso,
        },
      }),
      { status: 201, headers: { ...CORS_HEADERS, 'X-Stock-Depleted': stockDepleted ? '1' : '0' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
