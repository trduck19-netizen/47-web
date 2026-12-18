import {
  createQrOrderD1,
  ensureSchemaUpgrades,
  getFirstPurchaseConfigD1,
  isProductExcludedFromFirstPurchase,
  getProductFirstPurchaseOffer,
  isMemberEmailVerified,
  getEscalatingPriceD1,
} from '../../services/d1_service';
import { authenticateCaller, verifyToken, isEdgeTokenRevoked } from '../../services/auth_service';
import {
  extractUserAiKeyFromRequest,
  enforceUserApiPaymentGuard,
} from '../../services/user_ai_api_service';
import { getBrandIdentity } from '../../services/brand_service';
import {
  validatePlatformVoucher,
  claimPlatformVoucherSlot,
  releasePlatformVoucherSlot,
  recordPlatformVoucherSubsidy,
} from '../../services/voucher_helper';
import { resolveServerEnforcedShippingFee } from '../../services/shipping_carrier_service';
import { assertPlatformWalletEnabled, generateVietQrPayload } from '../../services/marketplace_service';
import { secureRandomFloat } from '../../services/secure_random';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  SEPAY_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Requested-With, Idempotency-Key, idempotency-key',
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

    const qty = Math.max(1, Math.min(999, Math.floor(Number(quantity) || 1)));

    // 1. Required customer authentication (Session Token, Bearer Token, or Personal User API Key with wallet_deposit enabled)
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

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Your account has been suspended.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // Personal User API Payment Guard: creating QR deposit/transfer requires manual payment_enabled + wallet_deposit
    const depositGuard = await enforceUserApiPaymentGuard(env.DB, callerAuth, {
      action: 'wallet_deposit',
      endpoint: '/api/orders/create-qr',
    });
    if (!depositGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: depositGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          message: depositGuard.error,
        }),
        { status: depositGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 2. Look up product in D1 (store_products, multi-industry products, utilities)
    let product: any = null;
    if (targetId) {
      product = await env.DB.prepare('SELECT * FROM store_products WHERE id = ? LIMIT 1').bind(targetId).first<any>();
      if (!product) {
        product = await env.DB.prepare('SELECT * FROM products WHERE id = ? LIMIT 1').bind(targetId).first<any>();
      }
      if (!product) {
        product = await env.DB.prepare('SELECT * FROM utilities WHERE id = ? LIMIT 1').bind(targetId).first<any>();
      }
    }

    if (!product && productTitle) {
      const cleanTitle = String(productTitle).trim().toLowerCase();
      product = await env.DB.prepare('SELECT * FROM store_products WHERE LOWER(title) = ? LIMIT 1').bind(cleanTitle).first<any>();
      if (!product) {
        product = await env.DB.prepare('SELECT * FROM products WHERE LOWER(title) = ? LIMIT 1').bind(cleanTitle).first<any>();
      }
      if (!product) {
        product = await env.DB.prepare('SELECT * FROM utilities WHERE LOWER(title) = ? LIMIT 1').bind(cleanTitle).first<any>();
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

    const reqQrVariantId = body?.variantId || body?.variant_id || body?.variantInfo?.id || null;
    const reqQrVariantName = body?.variantName || body?.variant_name || body?.variantInfo?.name || '';
    const qrVariantsRes = await env.DB
      .prepare('SELECT id, variant_name, price, stock_quantity FROM product_variants WHERE product_id = ? AND is_active = 1')
      .bind(product.id)
      .all<any>()
      .catch(() => ({ results: [] }));
    const qrActiveVariants = qrVariantsRes?.results || [];
    if (qrActiveVariants.length > 0) {
      const cleanVarId = String(reqQrVariantId || '').trim();
      const cleanVarName = String(reqQrVariantName || '').trim();
      const matchedVariant = qrActiveVariants.find(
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

    // 3. Compute authoritative product price on server (Server-Authoritative Price Engine)
    const isEscalating = String(product.sale_mode || '').toLowerCase() === 'escalating';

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
    let discountType: string = 'none';
    let priceRule: string = 'normal';

    if (isEscalating) {
      const epInfo = await getEscalatingPriceD1(env.DB, product);
      const serverCalculatedPrice = epInfo.current_calculated_price;

      // Slippage Protection: if server-computed price exceeds client expected price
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
      const regularUnitPrice = Number(product.current_price) || 0;
      effectiveUnitPrice = regularUnitPrice;
      originalPriceTotal = regularUnitPrice * qty;
      finalTotalAmount = regularUnitPrice * qty;
      pricePaidTotal = finalTotalAmount;

      // Check First-Purchase Offer
      const campaignConfig = await getFirstPurchaseConfigD1(env.DB);
      const pkgOffer = getProductFirstPurchaseOffer(product, campaignConfig);

      if (
        pkgOffer.enabled &&
        (pkgOffer.max_original_price === null || regularUnitPrice <= pkgOffer.max_original_price)
      ) {
        const isExcluded = isProductExcludedFromFirstPurchase(product, campaignConfig.excluded_products);
        let emailVerifiedOk = true;
        if (campaignConfig.require_verified_email) {
          emailVerifiedOk = isMemberEmailVerified(member);
        }

        if (!isExcluded && emailVerifiedOk) {
          // Check whether the member has already purchased/reserved this package
          const priorCount = await env.DB.prepare(`
            SELECT COUNT(*) as count FROM orders 
            WHERE (member_id = ? OR buyer_email = ?) 
              AND product_id = ?
              AND UPPER(COALESCE(status, '')) IN ('PENDING', 'PENDING_PAYMENT', 'PAID', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
              AND created_at > (
                SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z') 
                FROM first_purchase_resets 
                WHERE (member_id = ? OR member_id = ?) AND product_id = ?
              )
          `).bind(member.id, member.email, product.id, member.id, member.email, product.id).first<any>();

          const isEligible = Number(priorCount?.count || 0) === 0;
          if (isEligible) {
            const offerPrice = pkgOffer.offer_price;
            if (offerPrice < regularUnitPrice) {
              const firstPackPrice = offerPrice;
              const remainingPacksPrice = (qty - 1) * regularUnitPrice;
              finalTotalAmount = firstPackPrice + remainingPacksPrice;
              pricePaidTotal = finalTotalAmount;
              discountAmount = regularUnitPrice - offerPrice;
              discountType = 'first_purchase';
              priceRule = 'first_purchase';
            }
          }
        }
      }
    }

    // 3.1 Apply Platform Voucher (if provided - min threshold checked against pre-discount subtotal)
    const effectiveVoucherCode = String(body?.voucherCode || body?.voucher_code || '').trim().toUpperCase();
    let appliedPlatformVoucher: any = null;
    let appliedVoucherCode: string | null = null;
    let appliedVoucherDiscount = 0;
    if (effectiveVoucherCode) {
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
        code: effectiveVoucherCode,
        memberId: member.id,
        grossAmountCore: originalPriceTotal,
        isPhysical: String(product.product_type || '').toLowerCase() === 'physical',
        productCategory: product.category || product.category_label || null,
      });

      if (!vCheck.valid || !vCheck.voucher) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_VOUCHER',
            message: vCheck.error || `Voucher "${effectiveVoucherCode}" is invalid.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (vCheck.discountCore > 0) {
        const cappedDiscount = Math.min(vCheck.discountCore, Math.max(0, finalTotalAmount - 2000));
        if (cappedDiscount > 0) {
          discountAmount += cappedDiscount;
          finalTotalAmount = Math.max(2000, finalTotalAmount - cappedDiscount);
          pricePaidTotal = finalTotalAmount;
          discountType = `voucher:${vCheck.voucher.code}`;
          appliedPlatformVoucher = vCheck.voucher;
          appliedVoucherCode = vCheck.voucher.code;
          appliedVoucherDiscount = cappedDiscount;
        }
      }
    }

    const isPhysicalQrOrder =
      String(body?.orderType || '').toLowerCase() === 'physical' ||
      String(product.product_type || '').toLowerCase() === 'physical';
    const qrShipName = String(body?.shippingName ?? body?.shipping_name ?? body?.shippingInfo?.name ?? '').trim();
    const qrShipPhone = String(body?.shippingPhone ?? body?.shipping_phone ?? body?.shippingInfo?.phone ?? '')
      .trim()
      .replace(/\s+/g, '');
    const qrShipAddress = String(body?.shippingAddress ?? body?.shipping_address ?? body?.shippingInfo?.address ?? '').trim();
    const qrShipNote = String(body?.shippingNote ?? body?.shipping_note ?? body?.shippingInfo?.note ?? '').trim();
    const qrShipCarrier = String(body?.carrier ?? body?.shippingCarrier ?? body?.shipping_carrier ?? 'GHTK')
      .trim()
      .toUpperCase();
    let qrShippingFee = 0;
    let resolvedQrShippingCarrier = 'GHTK';

    if (isPhysicalQrOrder) {
      if (
        qrShipName.length < 2 ||
        !/^(0|\+84)[35789][0-9]{8}$/.test(qrShipPhone) ||
        qrShipAddress.length < 6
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
        carrier: qrShipCarrier,
        address: qrShipAddress,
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
      qrShippingFee = feeResolution.fee;
      resolvedQrShippingCarrier = feeResolution.carrier;
      finalTotalAmount += qrShippingFee;
      pricePaidTotal += qrShippingFee;
    }

    // 4. Load SSOT SePay configuration from D1 system_settings (Fail-Closed: never use hardcoded bank accounts)
    const brandIdentity = await getBrandIdentity(env.DB);
    let bankName = '';
    let accountNumber = '';
    let bankAccount = brandIdentity.brandName.toUpperCase().slice(0, 36);
    let paymentPrefix = 'UM';
    let minQrAmount = 2000;
    let qrOrderExpiryMinutes = 15;

    try {
      const sepaySetting = await env.DB.prepare(
        "SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4' LIMIT 1"
      ).first<any>();
      const fallbackSetting = !sepaySetting?.value
        ? await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_sepay_config_v1' LIMIT 1").first<any>()
        : null;
      const rawVal = sepaySetting?.value || fallbackSetting?.value;
      if (rawVal) {
        const parsed = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal;
        if (parsed?.bankName) bankName = String(parsed.bankName).trim();
        if (parsed?.accountNumber) accountNumber = String(parsed.accountNumber).trim();
        if (parsed?.bankAccount || parsed?.accountHolder) {
          bankAccount = String(parsed.bankAccount || parsed.accountHolder).trim();
        }
        if (parsed?.paymentPrefix) paymentPrefix = String(parsed.paymentPrefix).trim().toUpperCase() || 'UM';
        if (parsed?.minQrAmount && Number(parsed.minQrAmount) > 0) minQrAmount = Number(parsed.minQrAmount);
        if (parsed?.qrOrderExpiryMinutes && Number(parsed.qrOrderExpiryMinutes) > 0) qrOrderExpiryMinutes = Number(parsed.qrOrderExpiryMinutes);
      }
    } catch {}

    // 4b. Validate SePay key & receiving bank account (§5 Case 6: Fail-Closed when bank is unconfigured)
    let configuredApiKey = (env.SEPAY_API_KEY || '').trim();
    if (!configuredApiKey) {
      try {
        const privSetting = await env.DB.prepare(
          "SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1' LIMIT 1"
        ).first<any>();
        if (privSetting?.value) {
          const parsedPriv = typeof privSetting.value === 'string' ? JSON.parse(privSetting.value) : privSetting.value;
          if (parsedPriv?.apiKey) configuredApiKey = String(parsedPriv.apiKey).trim();
        }
      } catch {}
    }

    if (!bankName || !accountNumber) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SEPAY_NOT_CONFIGURED',
          message: 'The platform VietQR / SePay gateway has no receiving bank account configured. Please update it in Admin > SePay Payment Gateway.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    // 5. Enforce minimum direct QR payment threshold (default 2,000 Core/VND)
    // Fixed exchange rate: 1 VND = 1 Core
    if (finalTotalAmount < minQrAmount) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'BELOW_MIN_QR_AMOUNT',
          message: `Direct QR payment is only available for orders of ${minQrAmount.toLocaleString('en-US')} Core (${minQrAmount.toLocaleString('en-US')} VND) or more. Please pay using your Core wallet balance.`,
          minQrAmount,
          finalTotalAmount,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 6. Generate unique order ID, reserve voucher slot before creating order, and create pending QR order in D1
    const orderId = `ORD-QR-${Date.now().toString(36).toUpperCase()}-${secureRandomFloat().toString(36).substring(2, 6).toUpperCase()}`;

    let claimedQrVoucher = false;
    if (appliedPlatformVoucher && appliedVoucherCode && appliedVoucherDiscount > 0) {
      const claimRes = await claimPlatformVoucherSlot(env.DB, {
        voucherId: appliedPlatformVoucher.id,
        code: appliedVoucherCode,
        orderId,
        memberId: member.id,
        discountAmount: appliedVoucherDiscount,
        perUserLimit: Number(appliedPlatformVoucher.per_user_limit || 1),
      });
      if (!claimRes.ok) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'VOUCHER_CLAIM_CONFLICT',
            message: claimRes.error || 'Unable to reserve platform voucher redemption slot.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      claimedQrVoucher = true;
    }

    let qrResult: any;
    try {
      qrResult = await createQrOrderD1(env.DB, {
        orderId,
        userId: member.id,
        buyerEmail: member.email,
        productId: product.id,
        productTitle: product.title,
        quantity: qty,
        unitPrice: effectiveUnitPrice,
        totalAmount: finalTotalAmount,
        expiryMinutes: qrOrderExpiryMinutes,
        idempotencyKey: idempotencyKey || undefined,
        originalPrice: originalPriceTotal,
        pricePaid: pricePaidTotal,
        discountType,
        discountAmount,
        priceRule,
        customerName: isPhysicalQrOrder ? qrShipName : (member.display_name || member.username || 'Customer'),
        customerPhone: isPhysicalQrOrder ? qrShipPhone : (member.phone || ''),
        voucherCode: effectiveVoucherCode || undefined,
        productType: isPhysicalQrOrder ? 'physical' : 'digital',
        shippingFee: qrShippingFee,
        shippingCarrier: isPhysicalQrOrder ? resolvedQrShippingCarrier : null,
        shippingAddress: isPhysicalQrOrder ? qrShipAddress : null,
        shippingNotes: isPhysicalQrOrder ? qrShipNote : null,
        variantId: reqQrVariantId ? String(reqQrVariantId) : null,
      });
    } catch (qrErr) {
      if (claimedQrVoucher && appliedPlatformVoucher && appliedVoucherCode) {
        await releasePlatformVoucherSlot(env.DB, {
          orderId,
          voucherId: appliedPlatformVoucher.id,
          code: appliedVoucherCode,
        });
      }
      throw qrErr;
    }

    if (!qrResult.success) {
      if (claimedQrVoucher && appliedPlatformVoucher && appliedVoucherCode) {
        await releasePlatformVoucherSlot(env.DB, {
          orderId,
          voucherId: appliedPlatformVoucher.id,
          code: appliedVoucherCode,
        });
      }
      return new Response(
        JSON.stringify({
          success: false,
          code: qrResult.code || 'CREATE_QR_FAILED',
          message: qrResult.error || 'Unable to create QR payment order.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Record platform voucher subsidy ledger in D1 if applied (slot already claimed before order creation)
    if (appliedPlatformVoucher && appliedVoucherCode && appliedVoucherDiscount > 0) {
      if ((qrResult as any).isIdempotentReplay) {
        await releasePlatformVoucherSlot(env.DB, {
          orderId,
          voucherId: appliedPlatformVoucher.id,
          code: appliedVoucherCode,
        });
      } else {
        try {
          await recordPlatformVoucherSubsidy(env.DB, {
            voucherId: appliedPlatformVoucher.id,
            voucherCode: appliedVoucherCode,
            orderId,
            orderTable: 'orders',
            buyerMemberId: member.id,
            platformDiscountCore: appliedVoucherDiscount,
            grossAmountCore: originalPriceTotal,
            netAmountCore: finalTotalAmount,
            note: `Platform voucher subsidy ${appliedVoucherCode} (Platform QR) for order ${orderId}`,
          });
        } catch (e) {
          console.warn('[Voucher redemption error]', e);
        }
      }
    }

    // 7. Generate VietQR payload (1 VND = 1 Core) & standard EMVCo payload string (§4.1)
    const transferAmount = finalTotalAmount;
    const memoContent = `${paymentPrefix} ${orderId}`;
    const cleanAcc = accountNumber.replace(/\s+/g, '');
    const cleanBank = bankName.replace(/\s+/g, '');

    const primaryQrUrl = `https://qr.sepay.vn/img?acc=${encodeURIComponent(cleanAcc)}&bank=${encodeURIComponent(cleanBank)}&amount=${transferAmount}&des=${encodeURIComponent(memoContent)}&template=qr_only`;
    const fallbackQrUrl = `https://img.vietqr.io/image/${encodeURIComponent(cleanBank)}-${encodeURIComponent(cleanAcc)}-qr_only.svg?amount=${transferAmount}&addInfo=${encodeURIComponent(memoContent)}&accountName=${encodeURIComponent(bankAccount)}`;
    let qrPayload = '';
    try {
      qrPayload = generateVietQrPayload({
        bankName: cleanBank,
        accountNumber: cleanAcc,
        amount: transferAmount,
        content: memoContent,
      });
    } catch (qrBankErr: any) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_VIETQR_BANK',
          message: qrBankErr?.message || 'Invalid VietQR bank configuration.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        qrPayload,
        qrUrls: {
          primary: primaryQrUrl,
          fallback: fallbackQrUrl,
        },
        order: {
          id: orderId,
          orderId,
          productId: product.id,
          productTitle: product.title,
          quantity: qty,
          unitPrice: effectiveUnitPrice,
          totalAmount: finalTotalAmount,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'PENDING_PAYMENT',
          paymentMethod: 'VIETQR',
          expiresAt: qrResult.expiresAt,
          currencyRatio: '1 VND = 1 Core',
          bankInfo: {
            bankName,
            accountNumber: cleanAcc,
            bankAccount,
            amount: transferAmount,
            content: memoContent,
            formattedAmount: `${transferAmount.toLocaleString('en-US')} VND`,
          },
          qrPayload,
          qrUrls: {
            primary: primaryQrUrl,
            fallback: fallbackQrUrl,
          },
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Create QR Order Error]:', err);
    return new Response(
      JSON.stringify({
        success: false,
        message: 'Server error creating QR payment order: ' + (err?.message || String(err)),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
