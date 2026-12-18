import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { syncAffiliatePriceAndStock } from '../../../services/seller_affiliate_service';
import { pauseExceedingBundlesOnProductPriceChange } from '../../../services/digital_bundle_service';
import { evaluateDigitalWatchRules } from '../../../services/digital_watch_service';
import { bumpCatalogEpoch } from '../../../services/cache_service';
import { validateProductBillingConfig } from '../../../services/billing_service';
import {
  activateDormantSellerClockIfNeeded,
  enforceSellerNotExpired,
  resolveSellerEffectiveQuotas,
} from '../../../services/seller_lifecycle_service';
import {
  checkProductTextAgainstScamReports,
  evaluateSellerProductWithAi,
  recordDeterministicRejectIfNeeded,
  recordLayer1ProductPassForActiveShop,
  runDeterministicProductRules,
} from '../../../services/gemini_ai_service';
import { validateAndClassifyExternalUrl } from '../../../services/external_link_service';
import { isValidRemoteMcpSku } from '../../../services/seller_remote_mcp_service';
import { deleteProductVectorsAsync, upsertProductVectorAsync } from '../../../services/hybrid_search_service';
import {
  normalizeCompatibilityTags,
  normalizeLicenseType,
  normalizeRefundPolicyCode,
} from '../../../services/contract_sla_service';
import {
  INITIAL_CODES_BATCH_SIZE,
  parseInitialCodesInput,
  prepareEncryptedSellerCodeStatements,
  resolveWarrantyConfigForUpdate,
  sanitizeOptionalGuideText,
  syncSellerProductCodeStock,
} from './_product_controls';
import { normalizeTrialMode } from '../../../services/product_trial_service';
import {
  MAX_PRODUCT_IMAGES,
  resolveBackendIndustryMeta,
  parseSafeJsonArray,
  sanitizeProductImagesList,
  sanitizeProductSpecs,
  sanitizeProductVariants,
} from '../../../../src/config/sellerProductSanitizers';
import {
  DIGITAL_CATEGORY_LABELS_EN,
  resolveCanonicalDigitalCategory,
  resolveCanonicalProductCategory,
} from '../../../../src/config/digitalCategories';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  PEPPER_SALT?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Single product details
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const productId = params.id as string;
    const sellerId = storeAuth.seller.id;

    const product = await env.DB
      .prepare(`
        SELECT sp.*,
               COALESCE(sp.product_type, 'digital') as product_type,
               dc.delivery_mode,
               dc.webhook_url,
               COALESCE(dc.warranty_hours, sp.warranty_hours, 24) as digital_warranty_hours,
               COALESCE(pc.weight_grams, sp.weight_grams) as weight_grams,
               pc.length_cm,
               pc.width_cm,
               pc.height_cm,
               COALESCE(pc.warehouse_address, sp.warehouse_address) as warehouse_address,
               COALESCE(sp.variants_json, pc.variants_json) as variants_json,
               pc.cod_allowed,
               (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) as in_stock_count,
               (SELECT COUNT(*) FROM seller_orders so WHERE so.product_id = sp.id AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED')) as sold_count
        FROM seller_products sp
        LEFT JOIN seller_product_digital_configs dc ON sp.id = dc.product_id
        LEFT JOIN seller_product_physical_configs pc ON sp.id = pc.product_id
        WHERE sp.id = ? AND sp.seller_id = ? AND sp.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(productId, sellerId)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Product does not exist or you do not have access.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const images = parseSafeJsonArray<string>(product.images_json).filter((u) => typeof u === 'string' && u.trim());
    return new Response(
      JSON.stringify({
        success: true,
        product: {
          ...product,
          external_url: product.external_url ?? null,
          external_platform: product.external_platform ?? null,
          external_domain: product.external_domain ?? null,
          outbound_click_count: Number(product.outbound_click_count || 0),
          images: images.length > 0 ? images.slice(0, 10) : product.cover_url ? [product.cover_url] : [],
          specs: parseSafeJsonArray(product.specs_json),
          variants: parseSafeJsonArray(product.variants_json),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// PUT: Full multi-category product update (up to 10 images, variants, specs, industry)
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const productId = params.id as string;
    const sellerId = storeAuth.seller.id;

    const expCheck = await enforceSellerNotExpired(env.DB, storeAuth.seller, env);
    if (!expCheck.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: expCheck.code || 'SELLER_TRIAL_EXPIRED',
          error: expCheck.error || 'Store subscription has expired. Please renew before editing products.',
          error_en: expCheck.error_en,
        }),
        { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;

    const product = await env.DB
      .prepare(`
        SELECT sp.*, s.status as seller_status, s.trial_order_max
        FROM seller_products sp
        JOIN sellers s ON sp.seller_id = s.id
        WHERE sp.id = ? AND sp.seller_id = ? AND sp.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(productId, sellerId)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Product does not exist or you do not have permission to edit it.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (body.moderation_status !== undefined || body.is_approved !== undefined) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MODERATION_ADMIN_ONLY',
          error: 'Self-approving or changing product moderation status is not permitted.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const isAffiliateListing = Number(product.is_affiliate || 0) === 1 || Boolean(product.origin_product_id);
    if (isAffiliateListing) {
      const priceChanged = body.price_core !== undefined && Number(body.price_core) !== Number(product.price_core);
      const stockEdited = body.stock_quantity !== undefined && body.stock_quantity !== null && body.stock_quantity !== '';
      const typeChanged =
        body.product_type !== undefined &&
        String(body.product_type).toLowerCase() !== String(product.product_type || 'digital').toLowerCase();
      const modeChanged =
        body.fulfillment_mode !== undefined &&
        String(body.fulfillment_mode).toUpperCase() !== String(product.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
      const variantsEdited = body.variants !== undefined || body.variants_json !== undefined;
      if (priceChanged || stockEdited || typeChanged || modeChanged || variantsEdited) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_LISTING_LOCKED_FIELDS',
            error: 'Cannot directly edit price, stock, variants, or delivery type of an Affiliate product. Please update it via Affiliate settings.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    let newStatus = product.status;
    let newPrice = product.price_core;
    const marketplaceConfig = await getMarketplaceConfig(env.DB);
    const effectiveQuotas = resolveSellerEffectiveQuotas(storeAuth.seller, 0, marketplaceConfig);

    if (body.price_core !== undefined) {
      const parsedPrice = parseInt(body.price_core, 10);
      if (isNaN(parsedPrice) || parsedPrice <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid selling price.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const maxOrderPrice = effectiveQuotas.max_order_price_core;

      if (
        (product.seller_status === 'TRIAL' || product.seller_status === 'DORMANT') &&
        maxOrderPrice > 0 &&
        parsedPrice > maxOrderPrice
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Trial stores may set a maximum price of ${maxOrderPrice}.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      newPrice = parsedPrice;
      if (product.seller_status === 'TRIAL' && newPrice !== product.price_core) {
        newStatus = 'PENDING_REVIEW';
      }
    }

    let nextImagesJson: string | null = product.images_json || null;
    let nextCoverUrl: string = product.cover_url;
    if (body.images !== undefined || body.images_json !== undefined || body.cover_url !== undefined) {
      const oldImgs = parseSafeJsonArray<string>(product.images_json).filter((u) => typeof u === 'string' && u.trim());
      const oldImgCount = oldImgs.length > 0 ? oldImgs.length : product.cover_url ? 1 : 0;
      const allowedMaxImagesOnEdit = Math.min(
        MAX_PRODUCT_IMAGES,
        Math.max(effectiveQuotas.max_images_per_product, oldImgCount)
      );
      const check = sanitizeProductImagesList(
        body.images !== undefined ? body.images : body.images_json,
        body.cover_url || product.cover_url,
        allowedMaxImagesOnEdit
      );
      if (!check.ok) {
        return new Response(
          JSON.stringify({ success: false, error: check.error, code: check.code }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (check.images.length > 0) {
        nextImagesJson = JSON.stringify(check.images);
        nextCoverUrl = check.images[0];
      }
    }

    const nowIso = new Date().toISOString();
    const rawFulfillment = body.fulfillment_mode !== undefined ? String(body.fulfillment_mode).toUpperCase().trim() : '';
    const rawDeliveryType = body.delivery_type !== undefined ? String(body.delivery_type).toUpperCase().trim() : '';
    const rawDeliveryMode = body.delivery_mode !== undefined ? String(body.delivery_mode).toUpperCase().trim() : '';
    const requestedExternal =
      rawFulfillment === 'EXTERNAL_LINK' ||
      rawDeliveryType === 'EXTERNAL' ||
      rawDeliveryMode === 'EXTERNAL_LINK';
    const explicitNonExternalMode =
      (rawFulfillment !== '' && rawFulfillment !== 'EXTERNAL_LINK') ||
      (body.product_type !== undefined && String(body.product_type).toLowerCase() === 'physical');
    const keepExistingExternal =
      !explicitNonExternalMode &&
      rawFulfillment === '' &&
      String(product.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK';
    const isExternalLink = requestedExternal || keepExistingExternal;

    const resolvedProductType = isExternalLink
      ? 'digital'
      : body.product_type
        ? String(body.product_type).toLowerCase() === 'physical'
          ? 'physical'
          : 'digital'
        : product.product_type || 'digital';
    const resolvedFulfillmentMode = isExternalLink
      ? 'EXTERNAL_LINK'
      : resolvedProductType === 'physical'
        ? 'SHIPPING'
        : rawFulfillment
          ? rawFulfillment
          : String(product.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK'
            ? 'AUTO_VAULT'
            : product.fulfillment_mode || 'AUTO_VAULT';

    let nextExternalUrl: string | null = null;
    let nextExternalPlatform: string | null = null;
    let nextExternalDomain: string | null = null;
    let nextResellEnabled: number = Number(product.resell_enabled || 0);

    if (resolvedFulfillmentMode === 'EXTERNAL_LINK') {
      const sellerStatusUpper = String(product.seller_status || '').toUpperCase().trim();
      const wasExternal = String(product.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK';
      if (!wasExternal && (sellerStatusUpper === 'TRIAL' || sellerStatusUpper === 'DORMANT')) {
        const extCountRow = await env.DB
          .prepare("SELECT COUNT(*) as c FROM seller_products WHERE seller_id = ? AND UPPER(COALESCE(fulfillment_mode, '')) = 'EXTERNAL_LINK' AND id != ? AND deleted_at IS NULL")
          .bind(sellerId, productId)
          .first<{ c: number }>();
        if (Number(extCountRow?.c || 0) >= 5) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'EXTERNAL_LINK_TRIAL_LIMIT_REACHED',
              error: 'Trial stores may list at most 5 external-link products.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }
      const extValidation = await validateAndClassifyExternalUrl({
        rawUrl: String(body.external_url !== undefined ? body.external_url : product.external_url || ''),
        db: env.DB,
        env,
        sellerId,
        actorName: storeAuth.seller?.name || null,
      });
      if (!extValidation.ok) {
        return new Response(
          JSON.stringify({ success: false, code: extValidation.code, error: extValidation.error }),
          { status: extValidation.status, headers: CORS_HEADERS }
        );
      }
      nextExternalUrl = extValidation.externalUrl;
      nextExternalPlatform = extValidation.externalPlatform;
      nextExternalDomain = extValidation.externalDomain;
      nextResellEnabled = 0;
      if (nextExternalPlatform === 'OTHER_EXTERNAL' || sellerStatusUpper !== 'ACTIVE') {
        newStatus = 'PENDING_REVIEW';
      }
    }

    const parsedWeight = body.weight_grams !== undefined ? parseInt(body.weight_grams, 10) : undefined;
    const cleanWarehouse = body.warehouse_address !== undefined ? String(body.warehouse_address).trim() : undefined;

    let parsedStockQty: number | undefined = resolvedFulfillmentMode === 'EXTERNAL_LINK' ? 0 : undefined;
    if (
      resolvedFulfillmentMode !== 'EXTERNAL_LINK' &&
      resolvedFulfillmentMode !== 'AUTO_VAULT' &&
      body.stock_quantity !== undefined &&
      body.stock_quantity !== null &&
      body.stock_quantity !== ''
    ) {
      const numStock = Number(body.stock_quantity);
      if (!Number.isFinite(numStock) || !Number.isInteger(numStock) || numStock < 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Stock quantity (stock_quantity) must be an integer >= 0.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      parsedStockQty = numStock;
    }

    const rawNextIndustryInput =
      body.industry_id !== undefined
        ? body.industry_id
        : body.category !== undefined
          ? body.category
          : product.industry_id || 'other-digital';
    const rawNextIndustryClean = String(rawNextIndustryInput).trim().toLowerCase();
    const nextIndustryId =
      resolvedProductType === 'physical'
        ? rawNextIndustryClean || product.industry_id || 'other'
        : resolveCanonicalProductCategory(rawNextIndustryClean, resolvedProductType);
    const nextDigitalSlug = resolveCanonicalDigitalCategory(nextIndustryId);
    const indOpt = resolveBackendIndustryMeta(nextDigitalSlug || nextIndustryId);
    const nextCategoryName =
      body.category_name !== undefined
        ? String(body.category_name).trim().slice(0, 80) ||
          (resolvedProductType === 'digital' && nextDigitalSlug
            ? DIGITAL_CATEGORY_LABELS_EN[nextDigitalSlug]
            : indOpt.labelVi)
        : product.category_name ||
          product.game_name ||
          (resolvedProductType === 'digital' && nextDigitalSlug
            ? DIGITAL_CATEGORY_LABELS_EN[nextDigitalSlug]
            : indOpt.labelVi);
    const nextShopCategory =
      body.shop_category !== undefined ? String(body.shop_category).trim().slice(0, 60) || null : product.shop_category;
    const nextSku = body.sku !== undefined ? String(body.sku).trim().slice(0, 64) || null : product.sku;
    if (resolvedFulfillmentMode === 'REMOTE_MCP' || rawDeliveryMode === 'REMOTE_MCP') {
      if (!nextSku || !isValidRemoteMcpSku(nextSku)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'REMOTE_MCP_SKU_REQUIRED',
            error: 'Products delivered via REMOTE_MCP require a valid SKU (^[A-Za-z0-9._-]{1,64}$).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const dupSku = await env.DB
        .prepare('SELECT id FROM seller_products WHERE seller_id = ? AND sku = ? AND id != ? AND deleted_at IS NULL LIMIT 1')
        .bind(sellerId, nextSku, productId)
        .first<{ id?: string }>()
        .catch(() => null);
      if (dupSku?.id) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'DUPLICATE_REMOTE_MCP_SKU',
            error: `SKU "${nextSku}" already exists on another product in this store.`,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }
    const nextBuyerPrompt =
      body.buyer_note_prompt !== undefined
        ? String(body.buyer_note_prompt).trim().slice(0, 180) || null
        : product.buyer_note_prompt;
    const nextPaused = body.is_paused !== undefined ? (body.is_paused ? 1 : 0) : Number(product.is_paused || 0);
    const nextFeatured = body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : Number(product.is_featured || 0);

    const nextSpecsJson =
      body.specs !== undefined || body.specs_json !== undefined
        ? (() => {
            const s = sanitizeProductSpecs(body.specs ?? body.specs_json);
            return s.length > 0 ? JSON.stringify(s) : null;
          })()
        : product.specs_json;

    const nextVariantsJson =
      body.variants !== undefined || body.variants_json !== undefined
        ? (() => {
            const v = sanitizeProductVariants(body.variants ?? body.variants_json, newPrice);
            return v.length > 0 ? JSON.stringify(v) : null;
          })()
        : product.variants_json;

    const effectiveDeliveryForBilling =
      resolvedFulfillmentMode === 'REMOTE_MCP' || rawDeliveryMode === 'REMOTE_MCP'
        ? 'REMOTE_MCP'
        : resolvedFulfillmentMode === 'WEBHOOK' || rawDeliveryMode === 'WEBHOOK'
          ? 'WEBHOOK'
          : rawDeliveryMode || product.delivery_mode || resolvedFulfillmentMode;
    const billingCfg = await validateProductBillingConfig(
      env.DB,
      sellerId,
      { ...body, delivery_mode: effectiveDeliveryForBilling },
      newPrice,
      product
    );
    if (!billingCfg.ok || !billingCfg.values) {
      return new Response(
        JSON.stringify({ success: false, error: billingCfg.error, code: billingCfg.code }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const effectiveName = body.name?.trim() || product.name;
    const effectiveDescription =
      body.description !== undefined ? (String(body.description || '').trim() || null) : (product.description ?? null);
    const warrantyCfg = resolveWarrantyConfigForUpdate(body, product);
    const nextUsageGuideText =
      body.usage_guide_text !== undefined
        ? sanitizeOptionalGuideText(body.usage_guide_text)
        : (product.usage_guide_text ?? null);

    const parsedInitialCodes = parseInitialCodesInput(body.initial_codes);
    if (!parsedInitialCodes.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          errorCode: parsedInitialCodes.errorCode,
          code: parsedInitialCodes.errorCode,
          error: parsedInitialCodes.error,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const prevFulfillmentUpper = String(product.fulfillment_mode || '').toUpperCase().trim();
    const isAutoVaultCodesRequired =
      resolvedFulfillmentMode === 'AUTO_VAULT' &&
      !isAffiliateListing &&
      nextPaused === 0 &&
      body.require_initial_codes === true;
    let existingInStockForAutoVault = 0;
    if (isAutoVaultCodesRequired) {
      const existingStockRow = await env.DB
        .prepare("SELECT COUNT(*) as cnt FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL")
        .bind(productId)
        .first<{ cnt: number }>();
      existingInStockForAutoVault = Number(existingStockRow?.cnt || 0);
      if (existingInStockForAutoVault === 0 && parsedInitialCodes.codes.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTO_VAULT_CODES_REQUIRED',
            code: 'AUTO_VAULT_CODES_REQUIRED',
            error: 'Publishing or switching to AUTO_VAULT requires at least 1 in-stock code or initial_codes.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    let preparedInitialCodes: {
      batchId: string;
      statements: D1PreparedStatement[];
      skippedDuplicateCount: number;
    } = { batchId: '', statements: [], skippedDuplicateCount: 0 };

    if (
      resolvedFulfillmentMode === 'AUTO_VAULT' &&
      !isAffiliateListing &&
      parsedInitialCodes.codes.length > 0
    ) {
      const codeSecretKey = String(env.MARKETPLACE_CODE_KEY || '').trim();
      if (codeSecretKey.length < 16) {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'SERVER_MISCONFIGURED',
            code: 'SERVER_MISCONFIGURED',
            error: 'MARKETPLACE_CODE_KEY (>= 16 characters) is not configured on the server.',
          }),
          { status: 503, headers: CORS_HEADERS }
        );
      }
      preparedInitialCodes = await prepareEncryptedSellerCodeStatements({
        db: env.DB,
        sellerId,
        productId,
        codes: parsedInitialCodes.codes,
        secretKey: codeSecretKey,
        nowIso,
      });
      if (
        isAutoVaultCodesRequired &&
        existingInStockForAutoVault === 0 &&
        preparedInitialCodes.statements.length === 0
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTO_VAULT_CODES_REQUIRED',
            code: 'AUTO_VAULT_CODES_REQUIRED',
            error: 'All submitted initial codes already exist in your store vault. Please provide at least 1 new code.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }
    const editRuleOutcome = runDeterministicProductRules({
      name: effectiveName,
      description: effectiveDescription,
      priceCore: newPrice,
      productType: resolvedProductType,
      fulfillmentMode: resolvedFulfillmentMode,
      externalPlatform: nextExternalPlatform,
    });
    const editScamMatch = !editRuleOutcome.hardReject
      ? await checkProductTextAgainstScamReports({
          db: env.DB,
          env,
          productId,
          sellerId,
          name: effectiveName,
          description: effectiveDescription,
          buyerNotePrompt: nextBuyerPrompt,
        })
      : null;
    if (editScamMatch?.unavailable) {
      console.warn('[SellerProducts risk screening unavailable]', editScamMatch.unavailable);
      return new Response(
        JSON.stringify({ success: false, code: 'SCAM_SCREENING_UNAVAILABLE' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    let nextRejectReason: string | null = product.reject_reason ?? null;
    if (editRuleOutcome.hardReject) {
      newStatus = 'REJECTED';
      nextRejectReason = `${editRuleOutcome.reasonVi || 'Violated marketplace listing content policy.'} (${editRuleOutcome.reasonEn || 'Violated marketplace listing policy.'})`;
    } else if (editScamMatch?.matched) {
      newStatus = 'REJECTED';
      nextRejectReason = editScamMatch.rejectReasonCombined || 'Product content matched scam risk warning signals.';
    } else if (product.status === 'REJECTED') {
      newStatus = 'PENDING_REVIEW';
      nextRejectReason = null;
    } else if (newStatus !== 'REJECTED') {
      nextRejectReason = null;
    }

    const nextDeliveryType =
      resolvedFulfillmentMode === 'EXTERNAL_LINK'
        ? 'EXTERNAL'
        : resolvedFulfillmentMode === 'MANUAL_SERVICE'
          ? 'MANUAL'
          : body.delivery_type && String(body.delivery_type).toUpperCase() !== 'EXTERNAL'
            ? String(body.delivery_type).toUpperCase()
            : String(product.delivery_type || '').toUpperCase() === 'EXTERNAL'
              ? 'AUTO'
              : null;

    const updateProductStmt = env.DB
      .prepare(`
        UPDATE seller_products
        SET name = COALESCE(?, name),
            industry_id = ?,
            category_name = ?,
            game_name = ?,
            shop_category = ?,
            sku = ?,
            cover_url = ?,
            images_json = ?,
            specs_json = ?,
            variants_json = ?,
            fulfillment_mode = ?,
            buyer_note_prompt = ?,
            is_paused = ?,
            is_featured = ?,
            description = ?,
            price_core = ?,
            original_price_core = ?,
            warranty_type = ?,
            warranty_hours = ?,
            warranty_policy_text = ?,
            usage_guide_text = ?,
            delivery_type = COALESCE(?, delivery_type),
            low_stock_threshold = COALESCE(?, low_stock_threshold),
            product_type = COALESCE(?, product_type),
            stock_quantity = COALESCE(?, stock_quantity),
            weight_grams = COALESCE(?, weight_grams),
            warehouse_address = COALESCE(?, warehouse_address),
            billing_mode = ?,
            billing_interval_hours = ?,
            billing_unit_price_core = ?,
            billing_deposit_core = ?,
            billing_grace_minutes = ?,
            resell_enabled = ?,
            external_url = ?,
            external_platform = ?,
            external_domain = ?,
            license_type = COALESCE(?, license_type),
            artifact_format = CASE WHEN ? = 1 THEN ? ELSE artifact_format END,
            refund_policy_code = COALESCE(?, refund_policy_code),
            compatibility_tags_json = COALESCE(?, compatibility_tags_json),
            status = ?,
            reject_reason = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(
        body.name?.trim() || null,
        nextIndustryId,
        nextCategoryName,
        nextCategoryName,
        nextShopCategory,
        nextSku,
        nextCoverUrl,
        nextImagesJson,
        nextSpecsJson,
        nextVariantsJson,
        resolvedFulfillmentMode,
        nextBuyerPrompt,
        nextPaused,
        nextFeatured,
        effectiveDescription,
        newPrice,
        body.original_price_core !== undefined
          ? (() => {
              if (body.original_price_core === null || body.original_price_core === '') return null;
              const parsedOrig = parseInt(String(body.original_price_core), 10);
              return Number.isFinite(parsedOrig) && parsedOrig > 0 ? parsedOrig : null;
            })()
          : product.original_price_core,
        warrantyCfg.warrantyType,
        warrantyCfg.warrantyHours,
        warrantyCfg.warrantyPolicyText,
        nextUsageGuideText,
        nextDeliveryType,
        body.low_stock_threshold !== undefined ? parseInt(body.low_stock_threshold, 10) : null,
        resolvedProductType,
        parsedStockQty !== undefined ? parsedStockQty : null,
        parsedWeight !== undefined ? parsedWeight : null,
        cleanWarehouse !== undefined ? cleanWarehouse : null,
        billingCfg.values.billing_mode,
        billingCfg.values.billing_interval_hours,
        billingCfg.values.billing_unit_price_core,
        billingCfg.values.billing_deposit_core,
        billingCfg.values.billing_grace_minutes,
        nextResellEnabled,
        nextExternalUrl,
        nextExternalPlatform,
        nextExternalDomain,
        body.license_type !== undefined ? normalizeLicenseType(body.license_type) : null,
        body.artifact_format !== undefined ? 1 : 0,
        body.artifact_format !== undefined ? String(body.artifact_format || '').trim().slice(0, 48) || null : null,
        body.refund_policy_code !== undefined ? normalizeRefundPolicyCode(body.refund_policy_code) : null,
        body.compatibility_tags !== undefined || body.compatibility_tags_json !== undefined
          ? JSON.stringify(
              normalizeCompatibilityTags(
                body.compatibility_tags !== undefined ? body.compatibility_tags : body.compatibility_tags_json
              )
            )
          : null,
        newStatus,
        nextRejectReason,
        nowIso,
        productId
      );

    let initialCodesAdded = 0;
    if (preparedInitialCodes.statements.length > 0) {
      // Atomic Batch 1: 1 seller_products UPDATE + up to 100 seller_codes INSERTs (<= 128 D1 batch cap)
      const firstBatch = [
        updateProductStmt,
        ...preparedInitialCodes.statements.slice(0, INITIAL_CODES_BATCH_SIZE),
      ];
      await env.DB.batch(firstBatch);
      for (let i = INITIAL_CODES_BATCH_SIZE; i < preparedInitialCodes.statements.length; i += INITIAL_CODES_BATCH_SIZE) {
        const chunk = preparedInitialCodes.statements.slice(i, i + INITIAL_CODES_BATCH_SIZE);
        await env.DB.batch(chunk);
      }
      initialCodesAdded = preparedInitialCodes.statements.length;
      parsedStockQty = await syncSellerProductCodeStock(env.DB, productId, nowIso);
      await syncAffiliatePriceAndStock(env.DB, productId, 'STOCK_CHANGE', { newStock: parsedStockQty });
    } else {
      await updateProductStmt.run();
      if (
        resolvedFulfillmentMode === 'AUTO_VAULT' &&
        !isAffiliateListing &&
        (prevFulfillmentUpper !== 'AUTO_VAULT' || body.stock_quantity !== undefined)
      ) {
        parsedStockQty = await syncSellerProductCodeStock(env.DB, productId, nowIso);
        if (parsedStockQty !== Number(product.stock_quantity || 0)) {
          await syncAffiliatePriceAndStock(env.DB, productId, 'STOCK_CHANGE', { newStock: parsedStockQty });
        }
      }
    }

    if (String(product.seller_status || '').toUpperCase().trim() === 'DORMANT') {
      await activateDormantSellerClockIfNeeded(env.DB, sellerId, 'PRODUCT_EDIT').catch(() => {});
    }

    if (nextShopCategory) {
      const sRow = await env.DB
        .prepare('SELECT shop_categories_json FROM sellers WHERE id = ? LIMIT 1')
        .bind(sellerId)
        .first<any>()
        .catch(() => null);
      const curList = parseSafeJsonArray<string>(sRow?.shop_categories_json).filter(
        (c) => typeof c === 'string' && c.trim()
      );
      if (!curList.includes(nextShopCategory) && curList.length < 15) {
        curList.push(nextShopCategory);
        await env.DB
          .prepare('UPDATE sellers SET shop_categories_json = ?, updated_at = ? WHERE id = ?')
          .bind(JSON.stringify(curList), nowIso, sellerId)
          .run()
          .catch(() => {});
      }
    }

    if (resolvedProductType === 'digital') {
      const delMode =
        resolvedFulfillmentMode === 'EXTERNAL_LINK'
          ? 'EXTERNAL_LINK'
          : resolvedFulfillmentMode === 'R2_FILE' || rawDeliveryMode === 'R2_FILE'
            ? 'R2_FILE'
            : resolvedFulfillmentMode === 'REMOTE_MCP' || rawDeliveryMode === 'REMOTE_MCP'
              ? 'REMOTE_MCP'
              : resolvedFulfillmentMode === 'WEBHOOK'
                ? 'WEBHOOK'
                : resolvedFulfillmentMode === 'MANUAL_SERVICE'
                  ? 'MANUAL'
                  : body.delivery_mode && String(body.delivery_mode).toUpperCase() !== 'EXTERNAL_LINK'
                    ? String(body.delivery_mode).toUpperCase()
                    : 'INVENTORY';
      const webUrl = body.webhook_url !== undefined ? String(body.webhook_url).trim() : null;
      const wHours = warrantyCfg.warrantyHours;
      const trialModeNext =
        delMode === 'EXTERNAL_LINK' || delMode === 'INVENTORY'
          ? 'NONE'
          : body.trial_mode !== undefined
            ? normalizeTrialMode(body.trial_mode)
            : null;
      const trialDurNext =
        body.trial_duration_seconds !== undefined
          ? Math.max(60, Math.min(86400, Number(body.trial_duration_seconds) || 900))
          : null;
      const trialMaxNext =
        body.trial_max_calls !== undefined ? Math.max(1, Math.min(50, Number(body.trial_max_calls) || 3)) : null;
      const trialQuotaNext =
        body.trial_daily_shop_quota !== undefined
          ? Math.max(1, Math.min(1000, Number(body.trial_daily_shop_quota) || 20))
          : null;
      await env.DB
        .prepare(`
          INSERT INTO seller_product_digital_configs (
            product_id, seller_id, delivery_mode, webhook_url, warranty_hours,
            trial_mode, trial_duration_seconds, trial_max_calls, trial_daily_shop_quota,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, COALESCE(?, 'NONE'), COALESCE(?, 900), COALESCE(?, 3), COALESCE(?, 20), ?, ?)
          ON CONFLICT(product_id) DO UPDATE SET
            delivery_mode = COALESCE(excluded.delivery_mode, delivery_mode),
            webhook_url = COALESCE(excluded.webhook_url, webhook_url),
            warranty_hours = COALESCE(excluded.warranty_hours, warranty_hours),
            trial_mode = COALESCE(?, trial_mode),
            trial_duration_seconds = COALESCE(?, trial_duration_seconds),
            trial_max_calls = COALESCE(?, trial_max_calls),
            trial_daily_shop_quota = COALESCE(?, trial_daily_shop_quota),
            updated_at = excluded.updated_at
        `)
        .bind(
          productId,
          sellerId,
          delMode,
          webUrl,
          wHours,
          trialModeNext,
          trialDurNext,
          trialMaxNext,
          trialQuotaNext,
          nowIso,
          nowIso,
          trialModeNext,
          trialDurNext,
          trialMaxNext,
          trialQuotaNext
        )
        .run()
        .catch(() => {});
    } else {
      const lenCm = body.length_cm !== undefined ? parseInt(body.length_cm, 10) : 10;
      const wWidthCm = body.width_cm !== undefined ? parseInt(body.width_cm, 10) : 10;
      const hHeightCm = body.height_cm !== undefined ? parseInt(body.height_cm, 10) : 10;
      const codVal = body.cod_allowed !== undefined ? (body.cod_allowed ? 1 : 0) : 0;
      const wGrams = parsedWeight || product.weight_grams || 500;
      const wAddr = cleanWarehouse || product.warehouse_address || 'Universal Mall Central Warehouse';

      await env.DB
        .prepare(`
          INSERT INTO seller_product_physical_configs (
            product_id, seller_id, weight_grams, length_cm, width_cm, height_cm, warehouse_address, variants_json, cod_allowed, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(product_id) DO UPDATE SET
            weight_grams = COALESCE(excluded.weight_grams, weight_grams),
            length_cm = COALESCE(excluded.length_cm, length_cm),
            width_cm = COALESCE(excluded.width_cm, width_cm),
            height_cm = COALESCE(excluded.height_cm, height_cm),
            warehouse_address = COALESCE(excluded.warehouse_address, warehouse_address),
            variants_json = COALESCE(excluded.variants_json, variants_json),
            cod_allowed = COALESCE(excluded.cod_allowed, cod_allowed),
            updated_at = excluded.updated_at
        `)
        .bind(productId, sellerId, wGrams, lenCm, wWidthCm, hHeightCm, wAddr, nextVariantsJson, codVal, nowIso, nowIso)
        .run()
        .catch(() => {});
    }

    if (newPrice !== product.price_core) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'PRICE_CHANGE', { newBasePrice: newPrice });
      await pauseExceedingBundlesOnProductPriceChange(env.DB, sellerId, productId, 'rest_product_put');
    }
    if (
      resolvedProductType === 'physical' &&
      parsedStockQty !== undefined &&
      parsedStockQty !== Number(product.stock_quantity || 0)
    ) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'STOCK_CHANGE', { newStock: parsedStockQty });
    }
    if (newStatus === 'REJECTED' || nextPaused !== Number(product.is_paused || 0)) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'STATUS_CHANGE', {
        isDisabled: newStatus === 'REJECTED' || nextPaused === 1,
      });
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});
    const vecSyncTask = upsertProductVectorAsync(env, {
      id: productId,
      seller_id: sellerId,
      name: effectiveName,
      category_name: nextCategoryName,
      description: effectiveDescription,
      industry_id: nextIndustryId,
      product_type: resolvedProductType,
      status: newStatus,
      is_paused: nextPaused,
    }).catch(() => {});
    if (typeof context.waitUntil === 'function') context.waitUntil(vecSyncTask);
    if (newStatus === 'APPROVED') {
      await evaluateDigitalWatchRules(env.DB, { productId, sellerId, limit: 50 }).catch((err) =>
        console.warn('[DigitalWatch] Product PUT evaluate warning:', err?.message || err)
      );
    }

    if (editRuleOutcome.hardReject) {
      await recordDeterministicRejectIfNeeded({
        db: env.DB,
        productId,
        sellerId,
        name: effectiveName,
        description: effectiveDescription,
        priceCore: newPrice,
        productType: resolvedProductType,
        fulfillmentMode: resolvedFulfillmentMode,
        externalPlatform: nextExternalPlatform,
      }).catch((e) => console.warn('[SellerProducts Edit Rule Engine Log warning]', e?.message));
    } else if (editScamMatch?.matched) {
      // Already logged to ai_automation_logs inside checkProductTextAgainstScamReports
    } else if (newStatus === 'APPROVED') {
      await recordLayer1ProductPassForActiveShop({
        db: env.DB,
        productId,
        sellerId,
        name: effectiveName,
        isEdit: true,
      }).catch((e) => console.warn('[SellerProducts Edit Rule Engine Pass Log warning]', e?.message));
    } else if (newStatus === 'PENDING_REVIEW') {
      const waitUntilFn = typeof (context as any)?.waitUntil === 'function' ? (context as any).waitUntil.bind(context) : undefined;
      const aiTask = evaluateSellerProductWithAi({
        env: env as any,
        productId,
        applyDecision: true,
        waitUntil: waitUntilFn,
      }).catch((e) => console.warn('[SellerProducts Edit AI Auto-Mod warning]', e?.message));
      if (waitUntilFn) {
        waitUntilFn(aiTask);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message:
          newStatus === 'REJECTED'
            ? `Update was rejected by the AI Rule Engine: ${editRuleOutcome.reasonEn || editRuleOutcome.reasonVi || editScamMatch?.reasonVi || 'Violated moderation policy.'}`
            : 'Product updated successfully!',
        status: newStatus,
        industry_id: nextIndustryId,
        canonical_category: nextIndustryId,
        reject_reason: nextRejectReason,
        fulfillment_mode: resolvedFulfillmentMode,
        delivery_type: nextDeliveryType || (resolvedFulfillmentMode === 'EXTERNAL_LINK' ? 'EXTERNAL' : product.delivery_type),
        external_url: nextExternalUrl,
        external_platform: nextExternalPlatform,
        external_domain: nextExternalDomain,
        warranty_hours: warrantyCfg.warrantyHours,
        warranty_type: warrantyCfg.warrantyType,
        warranty_policy_text: warrantyCfg.warrantyPolicyText,
        usage_guide_text: nextUsageGuideText,
        initial_codes_added: initialCodesAdded,
        ai_rule_flags: [...editRuleOutcome.flags, ...(editScamMatch?.flags || [])],
        ...(parsedStockQty !== undefined ? { stock_quantity: parsedStockQty } : {}),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// PATCH: Toggle pause (is_paused), featured pin (is_featured), or quick-edit Price/Stock
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const productId = params.id as string;
    const sellerId = storeAuth.seller.id;

    const expCheck = await enforceSellerNotExpired(env.DB, storeAuth.seller, env);
    if (!expCheck.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: expCheck.code || 'SELLER_TRIAL_EXPIRED',
          error: expCheck.error || 'Store subscription has expired. Please renew to continue.',
          error_en: expCheck.error_en,
        }),
        { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;

    const product = await env.DB
      .prepare(`
        SELECT sp.*, s.status as seller_status, s.trial_order_max
        FROM seller_products sp
        LEFT JOIN sellers s ON sp.seller_id = s.id
        WHERE sp.id = ? AND sp.seller_id = ? AND sp.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(productId, sellerId)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Product does not exist or you do not have permission to update it.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (body.moderation_status !== undefined || body.is_approved !== undefined) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MODERATION_ADMIN_ONLY',
          error: 'Self-approving or changing product moderation status is not permitted.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const isAffiliateListing = Number(product.is_affiliate || 0) === 1 || Boolean(product.origin_product_id);
    if (
      isAffiliateListing &&
      (body.price_core !== undefined ||
        body.original_price_core !== undefined ||
        body.stock_quantity !== undefined ||
        body.product_type !== undefined ||
        body.fulfillment_mode !== undefined)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'AFFILIATE_LISTING_LOCKED_FIELDS',
          error: 'Cannot directly edit price, stock, or delivery type of an Affiliate product. Please update it via Affiliate settings.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const fulfillmentModeUpper = String(product.fulfillment_mode || 'AUTO_VAULT').toUpperCase().trim();
    const isStockManagedBySystem = fulfillmentModeUpper === 'AUTO_VAULT' || fulfillmentModeUpper === 'EXTERNAL_LINK';
    if (
      isStockManagedBySystem &&
      body.stock_quantity !== undefined &&
      body.stock_quantity !== null &&
      body.stock_quantity !== ''
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: fulfillmentModeUpper === 'AUTO_VAULT' ? 'AUTO_VAULT_STOCK_READ_ONLY' : 'EXTERNAL_LINK_STOCK_READ_ONLY',
          error:
            fulfillmentModeUpper === 'AUTO_VAULT'
              ? 'Stock quantity for AUTO_VAULT products is derived strictly from the code vault and cannot be overwritten directly.'
              : 'Stock quantity cannot be edited on EXTERNAL_LINK products.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let targetStatus = product.status;
    let nextPaused = Number(product.is_paused || 0);
    let nextFeatured = Number(product.is_featured || 0);
    let nextPrice = Number(product.price_core);
    let nextOriginalPrice: number | null =
      product.original_price_core !== undefined && product.original_price_core !== null && Number(product.original_price_core) > 0
        ? Number(product.original_price_core)
        : null;
    let nextStock = fulfillmentModeUpper === 'EXTERNAL_LINK' ? 0 : Number(product.stock_quantity || 0);

    if (body.is_paused !== undefined) {
      nextPaused = body.is_paused ? 1 : 0;
    } else if (body.is_featured !== undefined) {
      nextFeatured = body.is_featured ? 1 : 0;
    } else if (body.status !== undefined) {
      const s = String(body.status).toUpperCase().trim();
      const curStatusUpper = String(product.status || '').toUpperCase().trim();
      if (s === 'APPROVED' && curStatusUpper !== 'APPROVED') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'CANNOT_SELF_APPROVE_PRODUCT',
            error: 'Pending, draft, or rejected products cannot self-transition to APPROVED.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      if (['DRAFT', 'APPROVED', 'PENDING_REVIEW'].includes(s)) {
        targetStatus = s;
      }
    } else if (body.is_active !== undefined) {
      const curStatusUpper = String(product.status || '').toUpperCase().trim();
      if (body.is_active && curStatusUpper !== 'APPROVED') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'CANNOT_SELF_APPROVE_PRODUCT',
            error: 'Pending, draft, or rejected products cannot self-activate for sale.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      targetStatus = body.is_active ? 'APPROVED' : 'DRAFT';
    } else if (
      body.price_core === undefined &&
      body.original_price_core === undefined &&
      body.stock_quantity === undefined
    ) {
      nextPaused = nextPaused === 1 ? 0 : 1;
    }

    if (body.is_featured !== undefined) {
      nextFeatured = body.is_featured ? 1 : 0;
    }
    if (body.price_core !== undefined) {
      const pVal = parseInt(String(body.price_core), 10);
      if (!Number.isFinite(pVal) || pVal <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid selling price.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const marketplaceConfig = await getMarketplaceConfig(env.DB);
      const effectiveQuotas = resolveSellerEffectiveQuotas(storeAuth.seller, 0, marketplaceConfig);
      const maxOrderPrice = effectiveQuotas.max_order_price_core;
      const sellerStatusUpper = String(product.seller_status || storeAuth.seller.status || '').toUpperCase().trim();
      if (
        (sellerStatusUpper === 'TRIAL' || sellerStatusUpper === 'DORMANT') &&
        maxOrderPrice > 0 &&
        pVal > maxOrderPrice
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TRIAL_PRICE_CAP_EXCEEDED',
            error: `Trial stores may set a maximum price of ${maxOrderPrice}.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextPrice = pVal;
      if ((sellerStatusUpper === 'TRIAL' || sellerStatusUpper === 'DORMANT') && nextPrice !== Number(product.price_core)) {
        targetStatus = 'PENDING_REVIEW';
      }
    }
    if (body.original_price_core !== undefined) {
      if (body.original_price_core === null || body.original_price_core === '') {
        nextOriginalPrice = null;
      } else {
        const parsedOrig = parseInt(String(body.original_price_core), 10);
        nextOriginalPrice = Number.isFinite(parsedOrig) && parsedOrig > 0 ? parsedOrig : null;
      }
    }
    if (
      !isStockManagedBySystem &&
      body.stock_quantity !== undefined &&
      body.stock_quantity !== null &&
      body.stock_quantity !== ''
    ) {
      const numStock = Number(body.stock_quantity);
      if (!Number.isFinite(numStock) || !Number.isInteger(numStock) || numStock < 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Stock quantity (stock_quantity) must be an integer >= 0.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextStock = numStock;
    }

    const nowIso = new Date().toISOString();
    await env.DB
      .prepare(`
        UPDATE seller_products
        SET status = ?, is_paused = ?, is_featured = ?, price_core = ?, original_price_core = ?, stock_quantity = ?, updated_at = ?
        WHERE id = ?
      `)
      .bind(targetStatus, nextPaused, nextFeatured, nextPrice, nextOriginalPrice, nextStock, nowIso, productId)
      .run();

    if (targetStatus !== 'APPROVED' || nextPaused === 1) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'STATUS_CHANGE', { isDisabled: true });
    } else if (nextPaused === 0 && Number(product.is_paused || 0) === 1) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'STATUS_CHANGE', { isDisabled: false });
    }
    if (nextPrice !== Number(product.price_core)) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'PRICE_CHANGE', { newBasePrice: nextPrice });
      await pauseExceedingBundlesOnProductPriceChange(env.DB, sellerId, productId, 'rest_product_patch');
    }
    if (!isStockManagedBySystem && nextStock !== Number(product.stock_quantity || 0)) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'STOCK_CHANGE', { newStock: nextStock });
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});
    if (targetStatus === 'APPROVED' && nextPaused === 0) {
      await evaluateDigitalWatchRules(env.DB, { productId, sellerId, limit: 50 }).catch((err) =>
        console.warn('[DigitalWatch] Product PATCH evaluate warning:', err?.message || err)
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        status: targetStatus,
        is_paused: nextPaused,
        is_featured: nextFeatured,
        price_core: nextPrice,
        original_price_core: nextOriginalPrice,
        stock_quantity: nextStock,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// DELETE: Soft-delete product (§0: hard delete forbidden)
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const productId = params.id as string;
    const sellerId = storeAuth.seller.id;

    const product = await env.DB
      .prepare(
        'SELECT sp.id, sp.seller_id FROM seller_products sp WHERE sp.id = ? AND sp.seller_id = ? AND deleted_at IS NULL LIMIT 1'
      )
      .bind(productId, sellerId)
      .first<any>();

    if (!product) {
      return new Response(
        JSON.stringify({ success: false, error: 'Product does not exist or you do not have permission to delete it.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const pendingDispute = await env.DB
      .prepare("SELECT COUNT(*) as count FROM seller_orders WHERE product_id = ? AND status = 'REPORTED'")
      .bind(productId)
      .first<{ count: number }>();

    if (pendingDispute && pendingDispute.count > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Cannot delete a product while it has unresolved reported/disputed orders.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    await env.DB
      .prepare('UPDATE seller_products SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, nowIso, productId)
      .run();

    await syncAffiliatePriceAndStock(env.DB, productId, 'STATUS_CHANGE', { isDeleted: true });
    await bumpCatalogEpoch(env.DB).catch(() => {});
    const vecDel = deleteProductVectorsAsync(env, [productId]).catch(() => {});
    if (typeof context.waitUntil === 'function') context.waitUntil(vecDel);

    return new Response(
      JSON.stringify({ success: true, message: 'Product deleted successfully.' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
