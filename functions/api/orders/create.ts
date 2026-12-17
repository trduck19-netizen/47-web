import {
  purchaseOrderD1,
  ensureSchemaUpgrades,
  getFirstPurchaseConfigD1,
  getProductFirstPurchaseOffer,
  isMemberEmailVerified,
  getEscalatingPriceD1,
} from '../../services/d1_service';
import { authenticateCaller, verifyToken, isEdgeTokenRevoked } from '../../services/auth_service';
import {
  extractUserAiKeyFromRequest,
  enforceUserApiPaymentGuard,
  parseUserAiWalletPermissions,
} from '../../services/user_ai_api_service';
import { getRealEventsHub, saveRealEventsHub } from '../../services/realEventsHub';
import { sendOutOfStockAlert, sendNewOrderAlert } from '../../services/telegram_service';
import {
  validatePlatformVoucher,
  claimPlatformVoucherSlot,
  releasePlatformVoucherSlot,
  recordPlatformVoucherSubsidy,
} from '../../services/voucher_helper';
import { resolveServerEnforcedShippingFee } from '../../services/shipping_carrier_service';
import { assertPlatformWalletEnabled } from '../../services/marketplace_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Requested-With, X-Forwarded-Sync, Idempotency-Key, idempotency-key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
    if (walletGateRes) return walletGateRes;

    await ensureSchemaUpgrades(env.DB);

    const body: any = await request.json().catch(() => ({}));
    const {
      productId,
      utilityId,
      productTitle,
      quantity = 1,
      buyerName,
      buyerPhone,
      expected_price,
      client_displayed_price,
    } = body || {};

    const targetId = String(productId || utilityId || '').trim();
    if (!targetId && !productTitle) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing product ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const rawKey = request.headers.get('Idempotency-Key') || body?.idempotencyKey || '';
    const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : '';

    if (!idempotencyKey || !/^[a-zA-Z0-9_\-]{8,128}$/.test(idempotencyKey)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'A valid Idempotency-Key (UUID v4 or 8-128 character identifier) is required to protect against duplicate payments.',
          code: 'INVALID_IDEMPOTENCY_KEY',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const qty = Math.max(1, Math.min(999, Math.floor(Number(quantity) || 1)));
    const nowIso = new Date().toISOString();

    // 1. Authenticate Buyer via Session / Bearer Token OR Personal User API Key (payment guarded below)
    const authHeader = request.headers.get('Authorization') || '';
    const userAiKeyHeader = extractUserAiKeyFromRequest(request);
    const token = userAiKeyHeader || authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Please sign in to purchase codes.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const callerAuth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    let member: any = callerAuth.authenticated ? callerAuth.member : null;
    if (!member && !token.startsWith('wcg_ai_usr_')) {
      const { valid, userId: tokenUserId } = await verifyToken(token, [env.JWT_SECRET]);
      if (valid && tokenUserId) {
        member = await env.DB.prepare(
          'SELECT * FROM members WHERE id = ? OR username = ? OR email = ? LIMIT 1'
        ).bind(tokenUserId, tokenUserId, tokenUserId).first<any>();
        if (member && isEdgeTokenRevoked(token, member.session_revoked_at, member.session_token)) {
          member = null;
        }
      }
    }

    if (!member) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Session is invalid or expired. Please sign in again.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    // Anti-IDOR guard: reject immediately if client passes memberId that does not match signed-in account
    if (body?.memberId && String(body.memberId).trim() !== member.id) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Authorization error: impersonating or acting on another account is prohibited.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Your account has been suspended.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const buyerDisplayName = member.display_name || member.username || member.email || buyerName || 'Customer';
    const canExposeBalance =
      callerAuth.authType !== 'USER_AI_KEY' ||
      Boolean(
        parseUserAiWalletPermissions(callerAuth.apiKey?.wallet_permissions).payment_enabled &&
          parseUserAiWalletPermissions(callerAuth.apiKey?.wallet_permissions).wallet_view
      );

    // 1.05 Personal User API Payment Pre-Flight Guard (blocks early BEFORE Idempotency Replay & balance check)
    const preflightPayGuard = await enforceUserApiPaymentGuard(env.DB, callerAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 0,
      endpoint: '/api/orders/create',
    });
    if (!preflightPayGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: preflightPayGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          message: preflightPayGuard.error,
        }),
        { status: preflightPayGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 1.1 Idempotency Pre-check: if an order was already completed with this key, return it immediately
    const existingOrder = await env.DB.prepare(
      'SELECT * FROM orders WHERE member_id = ? AND idempotency_key = ? LIMIT 1'
    ).bind(member.id, idempotencyKey).first<any>();

    if (existingOrder) {
      let deliveredCodes: string[] = [];
      try {
        deliveredCodes = JSON.parse(existingOrder.delivered_codes || '[]');
      } catch {}

      if (!deliveredCodes || deliveredCodes.length === 0) {
        const codeRows = await env.DB.prepare(
          'SELECT code_content FROM inventory_codes WHERE order_id = ? ORDER BY id ASC'
        ).bind(existingOrder.id).all<any>();
        deliveredCodes = (codeRows.results || []).map((r: any) => r.code_content);
      }

      const deliveredContent = deliveredCodes.join('\n');
      const returnedOrder = {
        id: existingOrder.id,
        orderCode: existingOrder.id,
        productId: existingOrder.product_id,
        product_id: existingOrder.product_id,
        productTitle: existingOrder.product_title,
        product_title: existingOrder.product_title,
        game_name: existingOrder.product_id.startsWith('ut_') ? 'Utilities' : 'Game',
        amount: existingOrder.total_amount,
        quantity: existingOrder.quantity,
        unit_price: existingOrder.unit_price,
        code_content: deliveredContent,
        code_items: deliveredCodes,
        deliveredCodes,
        status: 'completed',
        created_at: existingOrder.created_at,
        createdAt: existingOrder.created_at,
        payment_method: 'wallet',
      };

      return new Response(
        JSON.stringify({
          success: true,
          isIdempotentReplay: true,
          message: `Order was already paid previously (Idempotent replay).`,
          order: returnedOrder,
          deliveredCodes,
          newBalance: canExposeBalance ? Number(member.balance) || 0 : null,
          remainingBalance: canExposeBalance ? Number(member.balance) || 0 : null,
          wallet_hidden: !canExposeBalance,
        }),
        { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-cache, no-store, must-revalidate' } }
      );
    }

    // 2. Fetch Product / Utility from D1
    let product: any = null;
    let isUtility = false;

    if (targetId) {
      product = await env.DB.prepare(
        'SELECT * FROM store_products WHERE id = ? LIMIT 1'
      ).bind(targetId).first<any>();

      if (!product) {
        product = await env.DB.prepare(
          'SELECT * FROM products WHERE id = ? LIMIT 1'
        ).bind(targetId).first<any>();
      }

      if (!product) {
        product = await env.DB.prepare(
          'SELECT * FROM utilities WHERE id = ? LIMIT 1'
        ).bind(targetId).first<any>();
        if (product) isUtility = true;
      }
    }

    if (!product && productTitle) {
      const cleanTitle = String(productTitle).trim().toLowerCase();
      product = await env.DB.prepare(
        'SELECT * FROM store_products WHERE LOWER(title) = ? LIMIT 1'
      ).bind(cleanTitle).first<any>();

      if (!product) {
        product = await env.DB.prepare(
          'SELECT * FROM utilities WHERE LOWER(title) = ? LIMIT 1'
        ).bind(cleanTitle).first<any>();
        if (product) isUtility = true;
      }
    }

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, message: 'Product does not exist or has been discontinued.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (product.is_active === 0) {
      return new Response(
        JSON.stringify({ success: false, message: 'Product is currently paused.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const reqVariantId = body?.variantId || body?.variant_id || body?.variantInfo?.id || null;
    const reqVariantName = body?.variantName || body?.variant_name || body?.variantInfo?.name || '';

    // 1.9. Validate product_variants (if product has active variants)
    const variantsRes = await env.DB
      .prepare('SELECT id, variant_name, price, stock_quantity FROM product_variants WHERE product_id = ? AND is_active = 1')
      .bind(product.id)
      .all<any>()
      .catch(() => ({ results: [] }));
    const activeVariants = variantsRes?.results || [];
    if (activeVariants.length > 0) {
      const cleanVarId = String(reqVariantId || '').trim();
      const cleanVarName = String(reqVariantName || '').trim();
      const matchedVariant = activeVariants.find(
        (v: any) =>
          (cleanVarId && String(v.id) === cleanVarId) ||
          (cleanVarName && String(v.variant_name || '').trim() === cleanVarName)
      );
      if (!matchedVariant) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_VARIANT',
            message: 'Please select a valid product variant.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (Number(matchedVariant.stock_quantity || 0) < qty) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'VARIANT_OUT_OF_STOCK',
            message: `Variant "${matchedVariant.variant_name}" does not have enough stock.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      product = { ...product, current_price: Number(matchedVariant.price) };
    }

    // 2. Server-Authoritative Price Calculation
    const isEscalating = String(product.sale_mode || '').toLowerCase() === 'escalating';

    // Anti-abuse: Escalating pricing limits quantity to 1
    if (isEscalating && qty > 1) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Escalating pricing allows at most 1 package per order.',
          code: 'ESCALATING_SINGLE_QTY_ONLY',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let finalTotalAmount = 0;
    let originalPriceTotal = 0;
    let pricePaidTotal = 0;
    let effectiveUnitPrice = 0;
    let discountAmount = 0;
    let discountType: string | null = null;
    let priceRule: 'escalating' | 'first_purchase' | 'normal' | null = null;
    let isFirstPurchaseEligible = false;

    if (isEscalating) {
      // 2.A. Escalating package: compute tiered price from COMPLETED orders in D1, never stack with 2,000 Core first-purchase promo
      const epInfo = await getEscalatingPriceD1(env.DB, product);
      const serverCalculatedPrice = epInfo.current_calculated_price;

      // Anti-Slippage Guard: if server-calculated price exceeds browser-submitted price
      const clientExpectedPrice = expected_price ?? client_displayed_price;
      if (
        typeof clientExpectedPrice === 'number' &&
        clientExpectedPrice > 0 &&
        serverCalculatedPrice > clientExpectedPrice
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PRICE_ESCALATED',
            old_price: clientExpectedPrice,
            new_price: serverCalculatedPrice,
            completed_count: epInfo.completed_count,
            message: `Package price just increased to ${serverCalculatedPrice.toLocaleString('en-US')} Core (another buyer purchased ahead of you). Do you want to proceed at the new price?`,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      finalTotalAmount = serverCalculatedPrice;
      originalPriceTotal = serverCalculatedPrice;
      pricePaidTotal = serverCalculatedPrice;
      effectiveUnitPrice = serverCalculatedPrice;
      priceRule = 'escalating';
    } else {
      // 2.B. Standard package: check per-package First-Purchase Offer
      const baseUnitPrice = Math.max(0, Number(product.current_price) || 0);
      const fpConfig = await getFirstPurchaseConfigD1(env.DB);
      const perProductOffer = getProductFirstPurchaseOffer(product, fpConfig);
      let offerUnitPrice = baseUnitPrice;

      if (
        perProductOffer.enabled &&
        (perProductOffer.max_original_price === null || baseUnitPrice <= perProductOffer.max_original_price) &&
        (!fpConfig.require_verified_email || isMemberEmailVerified(member))
      ) {
        // Count active reserved / paid orders by this member for this exact package (since last reset)
        const pastOrdersRow = await env.DB.prepare(`
          SELECT COUNT(*) as cnt FROM orders 
          WHERE (member_id = ? OR buyer_email = ?) 
            AND product_id = ? 
            AND UPPER(COALESCE(status, '')) IN ('PENDING', 'PENDING_PAYMENT', 'PAID', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
            AND created_at > (
              SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z') 
              FROM first_purchase_resets 
              WHERE (member_id = ? OR member_id = ?) AND product_id = ?
            )
        `).bind(member.id, member.email || '', product.id, member.id, member.email || '', product.id).first<any>();

        const pastCount = Number(pastOrdersRow?.cnt) || 0;
        if (pastCount === 0) {
          isFirstPurchaseEligible = true;
          offerUnitPrice = Math.min(baseUnitPrice, perProductOffer.offer_price);
          discountAmount = Math.max(0, baseUnitPrice - offerUnitPrice);
          if (discountAmount > 0) {
            discountType = 'first_purchase';
            priceRule = 'first_purchase';
          }
        }
      }

      finalTotalAmount = (baseUnitPrice * qty) - discountAmount;
      originalPriceTotal = baseUnitPrice * qty;
      pricePaidTotal = finalTotalAmount;
      effectiveUnitPrice = isFirstPurchaseEligible ? offerUnitPrice : baseUnitPrice;
    }

    // 2.6 Validate Platform Voucher (if voucherCode provided) - minimum threshold evaluated on pre-discount subtotal
    const requestedVoucherCode = String(body?.voucherCode || body?.voucher_code || '').trim().toUpperCase();
    let appliedPlatformVoucher: any = null;
    let platformVoucherDiscount = 0;
    if (requestedVoucherCode) {
      if (isEscalating || discountAmount > 0) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'VOUCHER_STACKING_NOT_ALLOWED',
            message: 'Platform vouchers cannot be combined with Escalating Pricing or First-Purchase offers.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const vCheck = await validatePlatformVoucher(env.DB, {
        code: requestedVoucherCode,
        memberId: member.id,
        grossAmountCore: originalPriceTotal,
        isPhysical: String(product.product_type || '').toLowerCase() === 'physical',
        productCategory: product.category || product.category_label || null,
      });
      if (!vCheck.valid || !vCheck.voucher) {
        return new Response(
          JSON.stringify({
            success: false,
            message: vCheck.error || `Voucher "${requestedVoucherCode}" is invalid.`,
            code: 'INVALID_VOUCHER',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (vCheck.discountCore > 0) {
        platformVoucherDiscount = Math.min(finalTotalAmount, vCheck.discountCore);
        discountAmount += platformVoucherDiscount;
        finalTotalAmount = Math.max(0, finalTotalAmount - platformVoucherDiscount);
        pricePaidTotal = finalTotalAmount;
        discountType = `voucher:${vCheck.voucher.code}`;
        appliedPlatformVoucher = vCheck.voucher;
      }
    }

    const isPhysicalOrder = String(product.product_type || '').toLowerCase() === 'physical';
    const reqShipName = String(body?.shippingName ?? body?.shipping_name ?? body?.shippingInfo?.name ?? '').trim();
    const reqShipPhone = String(body?.shippingPhone ?? body?.shipping_phone ?? body?.shippingInfo?.phone ?? '')
      .trim()
      .replace(/\s+/g, '');
    const reqShipAddress = String(body?.shippingAddress ?? body?.shipping_address ?? body?.shippingInfo?.address ?? '').trim();
    const reqShipNote = String(body?.shippingNote ?? body?.shipping_note ?? body?.shippingInfo?.note ?? '').trim();
    const reqShipCarrier = String(body?.carrier ?? body?.shippingCarrier ?? body?.shipping_carrier ?? 'GHTK')
      .trim()
      .toUpperCase();
    let resolvedShippingFee = 0;
    let resolvedShippingCarrier = 'GHTK';

    if (isPhysicalOrder) {
      if (
        reqShipName.length < 2 ||
        !/^(0|\+84)[35789][0-9]{8}$/.test(reqShipPhone) ||
        reqShipAddress.length < 6
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MISSING_PHYSICAL_SHIPPING_INFO',
            message:
              'Physical orders require full recipient name, a valid mobile phone number, and a detailed shipping address (>= 6 characters).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const rawFee = body?.shippingFee ?? body?.shipping_fee;
      const feeResolution = resolveServerEnforcedShippingFee({
        carrier: reqShipCarrier,
        address: reqShipAddress,
        rawClientFee: rawFee,
      });
      if (!feeResolution.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            code: feeResolution.errorCode,
            message: feeResolution.error,
            message_en: feeResolution.errorEn,
          }),
          { status: feeResolution.httpStatus, headers: CORS_HEADERS }
        );
      }
      resolvedShippingFee = feeResolution.fee;
      resolvedShippingCarrier = feeResolution.carrier;
      finalTotalAmount += resolvedShippingFee;
      pricePaidTotal += resolvedShippingFee;
    }

    // 2.95 Dry-run Quota Check BEFORE wallet balance check (prevents 400 vs 403 balance probing oracle)
    const dryRunPayGuard = await enforceUserApiPaymentGuard(env.DB, callerAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: finalTotalAmount,
      dryRun: true,
      endpoint: '/api/orders/create',
    });
    if (!dryRunPayGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: dryRunPayGuard.code || 'WALLET_DAILY_LIMIT_EXCEEDED',
          message: dryRunPayGuard.error,
        }),
        { status: dryRunPayGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 3. Pre-flight Stock check (runs BEFORE wallet balance check to prevent out-of-stock balance probing oracle)
    const prodSku = String(product.sku || product.id || '').trim();
    let availableStock = 0;

    if (isPhysicalOrder) {
      availableStock = Math.max(0, Number(product.stock_quantity) || 0);
      if (availableStock < qty) {
        return new Response(
          JSON.stringify({
            success: false,
            message:
              availableStock === 0
                ? 'Physical product is temporarily out of stock.'
                : `Insufficient stock available (only ${availableStock} item(s) left).`,
            code: 'OUT_OF_STOCK',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    } else {
      const stockRow = await env.DB.prepare(
        "SELECT COUNT(*) as cnt FROM inventory_codes WHERE (product_id = ? OR product_id = ?) AND status = 'AVAILABLE'"
      ).bind(product.id, prodSku).first<any>();
      availableStock = Number(stockRow?.cnt) || 0;

      // Strict Real Inventory (Wave 1): Never mint synthetic/random codes when real vault stock is empty.
      // Fail closed with OUT_OF_STOCK so buyers never receive fabricated license strings.
      if (availableStock < qty) {
        return new Response(
          JSON.stringify({
            success: false,
            message: availableStock === 0
              ? 'Product is temporarily out of stock. Please contact Admin to restock codes.'
              : `Insufficient code stock. You requested ${qty} code(s) but only ${availableStock} available.`,
            code: 'OUT_OF_STOCK',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // 4. Pre-flight Balance check (hide exact balance if API key lacks wallet_view permission)
    const currentBalance = Number(member.balance) || 0;
    if (currentBalance < finalTotalAmount) {
      return new Response(
        JSON.stringify({
          success: false,
          message: canExposeBalance
            ? `Insufficient wallet balance. Need ${finalTotalAmount.toLocaleString('en-US')} Core but current balance is ${currentBalance.toLocaleString('en-US')} Core. Please top up your wallet.`
            : 'Insufficient wallet balance to pay for this order. Please top up your wallet.',
          code: 'INSUFFICIENT_BALANCE',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4.5. Personal User API Payment Guard (manual switch + auto_approve_pay + atomic daily/per-order quota)
    const payGuard = await enforceUserApiPaymentGuard(env.DB, callerAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: finalTotalAmount,
      endpoint: '/api/orders/create',
    });
    if (!payGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: payGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          message: payGuard.error,
        }),
        { status: payGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 5. Execute 100% Atomic Purchase via purchaseOrderD1 (Single db.batch ACID transaction)
    let randSuffix = '';
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      randSuffix = crypto.randomUUID().slice(0, 8);
    } else if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const b = new Uint8Array(4);
      crypto.getRandomValues(b);
      randSuffix = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    } else {
      await payGuard.releaseReservation();
      throw new Error('WebCrypto API is required for order generation. Failing closed.');
    }
    const newOrderId = (isPhysicalOrder ? 'ORD-PHY-' : isUtility ? 'UTL-' : 'ORD-') + Date.now() + '-' + randSuffix;
    const newTxId = 'tx_' + Date.now() + '_' + randSuffix;
    const effectiveTitleForOrder =
      product.title || product.name || productTitle || 'Product';

    let claimedVoucherPreOrder = false;
    if (appliedPlatformVoucher && platformVoucherDiscount > 0) {
      const claimRes = await claimPlatformVoucherSlot(env.DB, {
        voucherId: appliedPlatformVoucher.id,
        code: appliedPlatformVoucher.code,
        orderId: newOrderId,
        memberId: member.id,
        discountAmount: platformVoucherDiscount,
        perUserLimit: Number(appliedPlatformVoucher.per_user_limit || 1),
      });
      if (!claimRes.ok) {
        await payGuard.releaseReservation();
        return new Response(
          JSON.stringify({
            success: false,
            code: 'VOUCHER_CLAIM_CONFLICT',
            message: claimRes.error || 'Unable to reserve platform voucher redemption slot.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      claimedVoucherPreOrder = true;
    }

    let d1Result: any;
    try {
      d1Result = await purchaseOrderD1(env.DB, {
        orderId: newOrderId,
        txId: newTxId,
        userId: member.id,
        productId: product.id,
        productSku: prodSku,
        productTitle: effectiveTitleForOrder,
        quantity: qty,
        unitPrice: effectiveUnitPrice,
        totalAmount: finalTotalAmount,
        idempotencyKey,
        nowIso,
        originalPrice: originalPriceTotal,
        pricePaid: pricePaidTotal,
        discountType,
        discountAmount,
        priceRule,
        isPhysical: isPhysicalOrder,
        productType: isPhysicalOrder ? 'physical' : 'digital',
        subtotalAmount: originalPriceTotal,
        shippingFee: resolvedShippingFee,
        shippingCarrier: isPhysicalOrder ? resolvedShippingCarrier : null,
        shippingName: isPhysicalOrder ? reqShipName : (buyerName || member.display_name || member.username || ''),
        shippingPhone: isPhysicalOrder ? reqShipPhone : (buyerPhone || member.phone || ''),
        shippingAddress: isPhysicalOrder ? reqShipAddress : null,
        shippingNotes: isPhysicalOrder ? reqShipNote : null,
        variantId: reqVariantId ? String(reqVariantId) : null,
        voucherCode: appliedPlatformVoucher?.code || null,
      });
    } catch (purchaseErr) {
      if (claimedVoucherPreOrder && appliedPlatformVoucher) {
        await releasePlatformVoucherSlot(env.DB, {
          orderId: newOrderId,
          voucherId: appliedPlatformVoucher.id,
          code: appliedPlatformVoucher.code,
        });
      }
      await payGuard.releaseReservation();
      throw purchaseErr;
    }

    if (!d1Result.success) {
      if (claimedVoucherPreOrder && appliedPlatformVoucher) {
        await releasePlatformVoucherSlot(env.DB, {
          orderId: newOrderId,
          voucherId: appliedPlatformVoucher.id,
          code: appliedPlatformVoucher.code,
        });
      }
      await payGuard.releaseReservation();
      return new Response(
        JSON.stringify({
          success: false,
          message: d1Result.error || 'Transaction failed.',
          code: d1Result.code || 'DB_ERROR',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (d1Result.isIdempotentReplay && d1Result.order) {
      if (claimedVoucherPreOrder && appliedPlatformVoucher) {
        await releasePlatformVoucherSlot(env.DB, {
          orderId: newOrderId,
          voucherId: appliedPlatformVoucher.id,
          code: appliedPlatformVoucher.code,
        });
      }
      await payGuard.releaseReservation();
      const existingOrder = d1Result.order;
      const replayCodesList = d1Result.deliveredCodes || [];
      const deliveredContent = replayCodesList.join('\n');
      const returnedOrder = {
        id: existingOrder.id,
        orderCode: existingOrder.id,
        productId: existingOrder.product_id,
        product_id: existingOrder.product_id,
        productTitle: existingOrder.product_title,
        product_title: existingOrder.product_title,
        game_name: isUtility ? `Utilities • ${product.category_label || product.category || 'Services'}` : (product.game_name || 'Game'),
        amount: existingOrder.total_amount,
        quantity: existingOrder.quantity,
        unit_price: existingOrder.unit_price,
        original_price: existingOrder.original_price ?? existingOrder.total_amount,
        price_paid: existingOrder.price_paid ?? existingOrder.total_amount,
        discount_type: existingOrder.discount_type ?? null,
        discount_amount: existingOrder.discount_amount ?? 0,
        code_content: deliveredContent,
        code_items: replayCodesList,
        deliveredCodes: replayCodesList,
        status: 'completed',
        created_at: existingOrder.created_at,
        createdAt: existingOrder.created_at,
        payment_method: 'wallet',
      };

      return new Response(
        JSON.stringify({
          success: true,
          isIdempotentReplay: true,
          message: `Order was already paid previously (Idempotent replay).`,
          order: returnedOrder,
          deliveredCodes: replayCodesList,
          newBalance: canExposeBalance ? currentBalance : null,
          remainingBalance: canExposeBalance ? currentBalance : null,
          wallet_hidden: !canExposeBalance,
          updatedStock: availableStock,
        }),
        { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-cache, no-store, must-revalidate' } }
      );
    }

    const deliveredCodesList = d1Result.deliveredCodes || [];
    const remainingAvailCount = Math.max(0, availableStock - qty);
    const finalBalance = d1Result.newBalance !== undefined
      ? d1Result.newBalance
      : Math.max(0, currentBalance - finalTotalAmount);

    if (appliedPlatformVoucher && platformVoucherDiscount > 0) {
      try {
        await recordPlatformVoucherSubsidy(env.DB, {
          voucherId: appliedPlatformVoucher.id,
          voucherCode: appliedPlatformVoucher.code,
          orderId: newOrderId,
          orderTable: 'orders',
          buyerMemberId: member.id,
          platformDiscountCore: platformVoucherDiscount,
          grossAmountCore: originalPriceTotal,
          netAmountCore: finalTotalAmount,
          note: `Platform voucher subsidy ${appliedPlatformVoucher.code} (Core Wallet) for order ${newOrderId}`,
        });
      } catch (vErr: any) {
        console.warn('[OrdersCreate] Platform voucher ledger warning:', vErr?.message);
      }
    }

    // 6. Update Real Events Hub for Marketing FOMO (Non-blocking background execution via waitUntil)
    const updateHubPromise = (async () => {
      try {
        const hub = await getRealEventsHub(env);
        hub.realProductSoldCounts[product.id] = (hub.realProductSoldCounts[product.id] || 0) + qty;

        hub.peakProductSoldCounts = hub.peakProductSoldCounts || {};
        hub.peakProductSoldCounts[product.id] = Math.max(
          hub.peakProductSoldCounts[product.id] || 0,
          hub.realProductSoldCounts[product.id]
        );

        hub.lowestProductStock = hub.lowestProductStock || {};
        const currentLowest = hub.lowestProductStock[product.id];
        if (typeof currentLowest === 'number') {
          hub.lowestProductStock[product.id] = Math.max(0, currentLowest - qty);
        } else {
          hub.lowestProductStock[product.id] = Math.max(0, (remainingAvailCount + 20) - qty);
        }

        // Create real BUY_PRODUCT notification event for all devices to receive immediately
        const buyEvt = {
          id: `evt_order_${newOrderId}_${Date.now()}`,
          type: 'BUY_PRODUCT',
          title: isUtility ? 'Utility order' : 'Purchase successful',
          productId: product.id,
          productName: product.title,
          productPrice: finalTotalAmount,
          itemType: isUtility ? 'utility' : 'store',
          userName: buyerDisplayName,
          message: `${buyerDisplayName} just purchased ${qty > 1 ? `${qty}x ` : ''}${product.title}`,
          timeAgo: 'just now',
          timestamp: Date.now(),
          scheduledFireTime: Date.now(),
          isRealUser: true,
        };

        hub.events = [buyEvt, ...(hub.events || [])].slice(0, 20);

        await saveRealEventsHub(env, hub);
      } catch (e: any) {
        console.warn('[OrdersCreate] Hub update warning:', e?.message);
      }
    })();

    // 6.1. Smart Admin Telegram Alerts (Non-blocking background execution)
    const backgroundPromises: Promise<any>[] = [updateHubPromise];

    // Notify owner of new paid order
    backgroundPromises.push(
      sendNewOrderAlert(env, {
        orderId: newOrderId,
        productTitle: product.title,
        quantity: qty,
        totalAmount: finalTotalAmount,
        buyerName: buyerDisplayName,
      }).catch((err) => console.warn('[OrdersCreate] Telegram new order alert error:', err?.message))
    );

    // If stock dropped to 0, trigger instant out-of-stock alert
    if (remainingAvailCount <= 0) {
      backgroundPromises.push(
        sendOutOfStockAlert(env, {
          productId: product.id,
          productTitle: product.title,
          remainingStock: 0,
        }).catch((err) => console.warn('[OrdersCreate] Telegram out of stock alert error:', err?.message))
      );
    }

    if (context.waitUntil) {
      context.waitUntil(Promise.all(backgroundPromises));
    } else {
      Promise.all(backgroundPromises).catch(() => {});
    }

    // 7. Format Return Order (100% compatible with frontend contracts)
    const deliveredContent = deliveredCodesList.join('\n');
    const returnedOrder = {
      id: newOrderId,
      orderCode: newOrderId,
      productId: product.id,
      product_id: product.id,
      productTitle: effectiveTitleForOrder,
      product_title: effectiveTitleForOrder,
      game_name: isPhysicalOrder
        ? (product.brand || product.industry || 'Physical Goods')
        : isUtility
          ? `Utilities • ${product.category_label || product.category || 'Services'}`
          : (product.game_name || 'Game'),
      amount: finalTotalAmount,
      quantity: qty,
      unit_price: effectiveUnitPrice,
      original_price: d1Result.order?.original_price ?? originalPriceTotal,
      price_paid: d1Result.order?.price_paid ?? pricePaidTotal,
      discount_type: d1Result.order?.discount_type ?? discountType,
      discount_amount: d1Result.order?.discount_amount ?? discountAmount,
      price_rule: d1Result.order?.price_rule ?? priceRule,
      code_content: isPhysicalOrder ? 'Physical goods - Awaiting shipment creation' : deliveredContent,
      code_items: deliveredCodesList,
      deliveredCodes: deliveredCodesList,
      status: isPhysicalOrder ? 'pending' : 'completed',
      order_type: isPhysicalOrder ? 'physical' : 'digital',
      shipping_name: isPhysicalOrder ? reqShipName : undefined,
      shipping_phone: isPhysicalOrder ? reqShipPhone : undefined,
      shipping_address: isPhysicalOrder ? reqShipAddress : undefined,
      shipping_note: isPhysicalOrder ? reqShipNote : undefined,
      shipping_fee: isPhysicalOrder ? resolvedShippingFee : 0,
      carrier: isPhysicalOrder ? resolvedShippingCarrier : undefined,
      tracking_code: '',
      variant_id: reqVariantId ? String(reqVariantId) : undefined,
      variant_name: reqVariantName ? String(reqVariantName) : undefined,
      created_at: nowIso,
      createdAt: nowIso,
      payment_method: 'wallet',
    };

    return new Response(
      JSON.stringify({
        success: true,
        message: isPhysicalOrder
          ? 'Physical order placed successfully! Awaiting official shipment creation.'
          : `Paid successfully for ${qty} code(s)! Dispatched and delivered immediately.`,
        order: returnedOrder,
        deliveredCodes: deliveredCodesList,
        newBalance: canExposeBalance ? finalBalance : null,
        remainingBalance: canExposeBalance ? finalBalance : null,
        wallet_hidden: !canExposeBalance,
        updatedStock: remainingAvailCount,
      }),
      {
        headers: {
          ...CORS_HEADERS,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'X-Stock-Depleted': remainingAvailCount <= 0 ? '1' : '0',
        },
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        message: err?.message || 'Server error processing order.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
