import { isLegacyGamePortalEnabled } from '../../../services/legacy_gate_service';
import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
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
import {
  normalizeProductLicenseMetadata,
  normalizeWarrantyHours,
} from '../../../services/contract_sla_service';
import { normalizeTrialMode } from '../../../services/product_trial_service';
import fallbackGamesData from '../../../data/compact_games_fallback.json';
import {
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
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function enrichSellerProductRow(p: any) {
  const images = parseSafeJsonArray<string>(p.images_json).filter((u) => typeof u === 'string' && u.trim());
  const finalImages = images.length > 0 ? images.slice(0, 10) : p.cover_url ? [p.cover_url] : [];
  return {
    ...p,
    canonical_category: resolveCanonicalProductCategory(p.industry_id, p.product_type),
    cover_url: finalImages[0] || p.cover_url,
    images: finalImages,
    specs: parseSafeJsonArray(p.specs_json),
    variants: parseSafeJsonArray(p.variants_json),
    is_paused: Number(p.is_paused || 0) === 1 ? 1 : 0,
    is_featured: Number(p.is_featured || 0) === 1 ? 1 : 0,
    external_url: p.external_url ?? null,
    external_platform: p.external_platform ?? null,
    external_domain: p.external_domain ?? null,
    outbound_click_count: Number(p.outbound_click_count || 0),
  };
}

// GET: Danh sách sản phẩm của gian hàng
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          error: storeAuth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API gian hàng hợp lệ.',
        }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;

    const products = await env.DB
      .prepare(`
        SELECT 
          sp.*,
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
          (SELECT COUNT(*) FROM seller_orders so WHERE so.product_id = sp.id AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED')) as sold_count,
          (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = sp.id AND sc.status = 'REPORTED' AND sc.deleted_at IS NULL) as reported_count
        FROM seller_products sp
        LEFT JOIN seller_product_digital_configs dc ON sp.id = dc.product_id
        LEFT JOIN seller_product_physical_configs pc ON sp.id = pc.product_id
        WHERE sp.seller_id = ? AND sp.deleted_at IS NULL
        ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC
      `)
      .bind(seller.id)
      .all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        products: (products.results || []).map(enrichSellerProductRow),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// POST: Tạo sản phẩm mới đa ngành (tối đa 10 ảnh, không phụ thuộc game_slug)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          error: storeAuth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API gian hàng hợp lệ.',
        }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerRow = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;

    if (sellerRow.status === 'SUSPENDED' || sellerRow.status === 'REJECTED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng đang bị khóa hoặc bị từ chối, không thể tạo sản phẩm.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const expCheck = await enforceSellerNotExpired(env.DB, sellerRow, env);
    if (!expCheck.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: expCheck.code || 'SELLER_TRIAL_EXPIRED',
          error: expCheck.error || 'Gian hàng đã hết hạn sử dụng. Vui lòng gia hạn để tiếp tục đăng sản phẩm.',
          error_en: expCheck.error_en,
        }),
        { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }

    const marketplaceConfig = await getMarketplaceConfig(env.DB);
    const activeProdCount = await env.DB
      .prepare('SELECT COUNT(*) as count FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL')
      .bind(sellerRow.id)
      .first<{ count: number }>();
    const currentProductCount = Number(activeProdCount?.count || 0);
    const effectiveQuotas = resolveSellerEffectiveQuotas(sellerRow, currentProductCount, marketplaceConfig);

    if (effectiveQuotas.max_products > 0 && currentProductCount >= effectiveQuotas.max_products) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PRODUCT_LIMIT_REACHED',
          error: `Gian hàng đã đạt giới hạn tối đa ${effectiveQuotas.max_products} sản phẩm theo bậc hiện tại (${currentProductCount}/${effectiveQuotas.max_products}).`,
          effective_quotas: effectiveQuotas,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const prodName = String(body.name || body.title || '').trim();
    if (!prodName || prodName.length < 3 || prodName.length > 160) {
      return new Response(
        JSON.stringify({ success: false, error: 'Tên sản phẩm phải từ 3–160 ký tự.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const priceCore = parseInt(body.price_core, 10);
    if (isNaN(priceCore) || priceCore <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Giá bán phải lớn hơn 0.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const maxOrderPrice = effectiveQuotas.max_order_price_core;
    if (
      (sellerRow.status === 'TRIAL' || sellerRow.status === 'DORMANT') &&
      maxOrderPrice > 0 &&
      priceCore > maxOrderPrice
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Gian hàng thử việc chỉ được đặt giá tối đa ${maxOrderPrice} cho mỗi sản phẩm.`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Xác thực danh sách ảnh sản phẩm theo hạn mức động của gian hàng (4 / 9 / 10 ảnh)
    const imgCheck = sanitizeProductImagesList(
      body.images !== undefined ? body.images : body.images_json,
      body.cover_url,
      effectiveQuotas.max_images_per_product
    );
    if (!imgCheck.ok) {
      return new Response(
        JSON.stringify({ success: false, error: imgCheck.error, code: imgCheck.code }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Xác định loại sản phẩm & chế độ giao hàng
    const rawFulfillment = String(body.fulfillment_mode || '').toUpperCase().trim();
    const rawDeliveryType = String(body.delivery_type || '').toUpperCase().trim();
    const rawDeliveryMode = String(body.delivery_mode || '').toUpperCase().trim();
    const isExternalLink =
      rawFulfillment === 'EXTERNAL_LINK' ||
      rawDeliveryType === 'EXTERNAL' ||
      rawDeliveryMode === 'EXTERNAL_LINK';

    const rawProductType = String(body.product_type || '').toLowerCase().trim();
    const rawIndustryInput = body.industry_id ?? body.category;
    const digitalSlug = resolveCanonicalDigitalCategory(rawIndustryInput);
    const industryOpt = resolveBackendIndustryMeta(digitalSlug || rawIndustryInput);
    const productType: 'physical' | 'digital' = isExternalLink
      ? 'digital'
      : rawProductType === 'physical' || rawFulfillment === 'SHIPPING'
        ? 'physical'
        : rawProductType === 'digital'
          ? 'digital'
          : digitalSlug
            ? 'digital'
            : industryOpt.defaultProductType;

    const fulfillmentMode: 'SHIPPING' | 'AUTO_VAULT' | 'WEBHOOK' | 'REMOTE_MCP' | 'R2_FILE' | 'MANUAL_SERVICE' | 'EXTERNAL_LINK' = isExternalLink
      ? 'EXTERNAL_LINK'
      : productType === 'physical'
        ? 'SHIPPING'
        : rawFulfillment === 'MANUAL_SERVICE' || rawDeliveryType === 'MANUAL'
          ? 'MANUAL_SERVICE'
          : rawFulfillment === 'R2_FILE' || rawDeliveryMode === 'R2_FILE'
            ? 'R2_FILE'
            : rawFulfillment === 'REMOTE_MCP' || rawDeliveryMode === 'REMOTE_MCP'
              ? 'REMOTE_MCP'
              : rawFulfillment === 'WEBHOOK' || rawDeliveryMode === 'WEBHOOK'
                ? 'WEBHOOK'
                : 'AUTO_VAULT';

    let externalUrlClean: string | null = null;
    let externalPlatformClean: string | null = null;
    let externalDomainClean: string | null = null;
    if (fulfillmentMode === 'EXTERNAL_LINK') {
      const sellerStatusUpper = String(sellerRow.status || '').toUpperCase().trim();
      if (sellerStatusUpper === 'TRIAL' || sellerStatusUpper === 'DORMANT') {
        const extCountRow = await env.DB
          .prepare("SELECT COUNT(*) as c FROM seller_products WHERE seller_id = ? AND UPPER(COALESCE(fulfillment_mode, '')) = 'EXTERNAL_LINK' AND deleted_at IS NULL")
          .bind(sellerRow.id)
          .first<{ c: number }>();
        if (Number(extCountRow?.c || 0) >= 5) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'EXTERNAL_LINK_TRIAL_LIMIT_REACHED',
              error: 'Gian hàng dùng thử chỉ được đăng tối đa 5 sản phẩm liên kết sàn ngoài.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }
      const extValidation = await validateAndClassifyExternalUrl({
        rawUrl: String(body.external_url || ''),
        db: env.DB,
        env,
        sellerId: sellerRow.id,
        actorName: sellerRow.name,
      });
      if (!extValidation.ok) {
        return new Response(
          JSON.stringify({ success: false, code: extValidation.code, error: extValidation.error }),
          { status: extValidation.status, headers: CORS_HEADERS }
        );
      }
      externalUrlClean = extValidation.externalUrl;
      externalPlatformClean = extValidation.externalPlatform;
      externalDomainClean = extValidation.externalDomain;
    }

    let stockQuantityParsed = 0;
    if (fulfillmentMode === 'EXTERNAL_LINK') {
      stockQuantityParsed = 0;
    } else if (body.stock_quantity !== undefined && body.stock_quantity !== null && body.stock_quantity !== '') {
      const numStock = Number(body.stock_quantity);
      if (!Number.isFinite(numStock) || !Number.isInteger(numStock) || numStock < 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Số lượng tồn kho (stock_quantity) phải là số nguyên >= 0.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      stockQuantityParsed = numStock;
    } else if (fulfillmentMode === 'MANUAL_SERVICE') {
      stockQuantityParsed = 50;
    }

    let weightGramsParsed: number | null = null;
    let warehouseAddressClean: string | null = null;
    let deliveryModeClean = 'INVENTORY';
    let webhookUrlClean: string | null = null;
    const warrantyHoursParsed = normalizeWarrantyHours(body.warranty_hours, 24);
    const contractMeta = normalizeProductLicenseMetadata(body);

    if (productType === 'physical') {
      weightGramsParsed = parseInt(body.weight_grams ?? '500', 10);
      if (isNaN(weightGramsParsed) || weightGramsParsed <= 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sản phẩm vật lý cần nhập cân nặng (gram) lớn hơn 0.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      warehouseAddressClean = String(body.warehouse_address || '').trim();
      if (!warehouseAddressClean) {
        return new Response(
          JSON.stringify({ success: false, error: 'Sản phẩm vật lý cần có địa chỉ kho lấy hàng.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    } else {
      deliveryModeClean =
        fulfillmentMode === 'EXTERNAL_LINK'
          ? 'EXTERNAL_LINK'
          : fulfillmentMode === 'R2_FILE'
            ? 'R2_FILE'
            : fulfillmentMode === 'REMOTE_MCP'
              ? 'REMOTE_MCP'
              : fulfillmentMode === 'WEBHOOK'
                ? 'WEBHOOK'
                : fulfillmentMode === 'MANUAL_SERVICE'
                  ? 'MANUAL'
                  : 'INVENTORY';
      if (deliveryModeClean === 'WEBHOOK') {
        webhookUrlClean = String(body.webhook_url || '').trim();
        if (!webhookUrlClean) {
          return new Response(
            JSON.stringify({ success: false, error: 'Hình thức giao qua Webhook API yêu cầu nhập webhook_url.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }
    }

    // Tương thích ngược nếu client cũ vẫn truyền game_slug (chỉ kích hoạt khi legacy portal bật)
    let legacyGame: any = null;
    if (body.game_slug && isLegacyGamePortalEnabled(env as any)) {
      legacyGame = await env.DB
        .prepare('SELECT slug, name, icon_url FROM games WHERE slug = ? LIMIT 1')
        .bind(String(body.game_slug).trim())
        .first<any>()
        .catch(() => null);
      if (!legacyGame && Array.isArray(fallbackGamesData)) {
        const found = (fallbackGamesData as any[]).find(
          (g) => (g.slug || g.id) === body.game_slug || (g.slug || g.id) === String(body.game_slug).toLowerCase()
        );
        if (found) {
          legacyGame = {
            slug: found.slug || found.id,
            name: found.name,
            icon_url: found.icon_url || found.iconUrl || `/game_icons/${found.slug || found.id}.webp`,
          };
        }
      }
    }

    const rawIndustrySlug = String(
      rawIndustryInput || (legacyGame ? 'tickets-vip' : industryOpt.id)
    )
      .trim()
      .toLowerCase();
    const industryId =
      productType === 'physical'
        ? rawIndustrySlug || industryOpt.id
        : resolveCanonicalProductCategory(rawIndustrySlug, productType);
    const resolvedDigitalSlug = resolveCanonicalDigitalCategory(industryId);
    const categoryName =
      String(body.category_name || '').trim().slice(0, 80) ||
      (legacyGame
        ? legacyGame.name
        : productType === 'digital' && resolvedDigitalSlug
          ? DIGITAL_CATEGORY_LABELS_EN[resolvedDigitalSlug]
          : industryOpt.labelVi);
    const shopCategory = String(body.shop_category || '').trim().slice(0, 60) || null;
    const skuClean = String(body.sku || '').trim().slice(0, 64) || null;
    if (deliveryModeClean === 'REMOTE_MCP' || fulfillmentMode === 'REMOTE_MCP') {
      if (!skuClean || !isValidRemoteMcpSku(skuClean)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'REMOTE_MCP_SKU_REQUIRED',
            error: 'Sản phẩm giao qua REMOTE_MCP bắt buộc có mã SKU hợp lệ (^[A-Za-z0-9._-]{1,64}$).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const dupSku = await env.DB
        .prepare('SELECT id FROM seller_products WHERE seller_id = ? AND sku = ? AND deleted_at IS NULL LIMIT 1')
        .bind(sellerRow.id, skuClean)
        .first<{ id?: string }>()
        .catch(() => null);
      if (dupSku?.id) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'DUPLICATE_REMOTE_MCP_SKU',
            error: `Mã SKU "${skuClean}" đã tồn tại trên một sản phẩm khác của gian hàng.`,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }
    const buyerNotePrompt = String(body.buyer_note_prompt || '').trim().slice(0, 180) || null;
    const isPaused = body.is_paused ? 1 : 0;
    const isFeatured = body.is_featured ? 1 : 0;

    const finalImages =
      imgCheck.images.length > 0
        ? imgCheck.images
        : legacyGame?.icon_url
          ? [legacyGame.icon_url]
          : productType === 'physical'
            ? ['/game_icons/physical-default.webp?v=2']
            : ['/package-placeholder.svg'];
    const officialCoverUrl = finalImages[0];
    const officialGameSlug = legacyGame
      ? legacyGame.slug
      : productType === 'physical'
        ? (industryId || 'physical_goods')
        : (body.game_slug ? String(body.game_slug).trim().toLowerCase() : 'universal-digital');
    const officialGameName = categoryName;

    const cleanSpecs = sanitizeProductSpecs(body.specs ?? body.specs_json);
    const cleanVariants = sanitizeProductVariants(body.variants ?? body.variants_json, priceCore);
    if (cleanVariants.length > 0 && (body.stock_quantity === undefined || body.stock_quantity === null || body.stock_quantity === '')) {
      const sumVarStock = cleanVariants.reduce((acc, v) => acc + Number(v.stock_quantity || 0), 0);
      if (sumVarStock > 0) stockQuantityParsed = sumVarStock;
    }

    const specsJsonStr = cleanSpecs.length > 0 ? JSON.stringify(cleanSpecs) : null;
    const variantsJsonStr = cleanVariants.length > 0 ? JSON.stringify(cleanVariants) : null;
    const imagesJsonStr = JSON.stringify(finalImages);

    const prodId = `sprod_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();
    const cleanDesc = body.description ? String(body.description).trim() : null;

    const preRuleOutcome = runDeterministicProductRules({
      name: prodName,
      description: cleanDesc,
      priceCore,
      productType,
      fulfillmentMode,
      externalPlatform: externalPlatformClean,
    });
    const scamTextMatch = !preRuleOutcome.hardReject
      ? await checkProductTextAgainstScamReports({
          db: env.DB,
          env,
          productId: prodId,
          sellerId: sellerRow.id,
          name: prodName,
          description: cleanDesc,
          buyerNotePrompt,
        })
      : null;
    if (scamTextMatch?.unavailable) {
      console.warn('[SellerProducts risk screening unavailable]', scamTextMatch.unavailable);
      return new Response(
        JSON.stringify({ success: false, code: 'SCAM_SCREENING_UNAVAILABLE' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const layer1Rejected = preRuleOutcome.hardReject || scamTextMatch?.matched;
    const initialRejectReason = preRuleOutcome.hardReject
      ? `${preRuleOutcome.reasonVi || 'Vi phạm chính sách kiểm duyệt nội dung sàn.'} (${preRuleOutcome.reasonEn || 'Violated marketplace listing policy.'})`
      : scamTextMatch?.matched
        ? (scamTextMatch.rejectReasonCombined || 'Nội dung sản phẩm trùng tín hiệu cảnh báo lừa đảo.')
        : null;
    const forcePendingExternal =
      fulfillmentMode === 'EXTERNAL_LINK' &&
      (externalPlatformClean === 'OTHER_EXTERNAL' || String(sellerRow.status || '').toUpperCase() !== 'ACTIVE');
    const initialStatus = layer1Rejected
      ? 'REJECTED'
      : forcePendingExternal
        ? 'PENDING_REVIEW'
        : sellerRow.status === 'ACTIVE'
          ? 'APPROVED'
          : 'PENDING_REVIEW';

    const billingCfg = await validateProductBillingConfig(
      env.DB,
      sellerRow.id,
      { ...body, delivery_mode: deliveryModeClean || fulfillmentMode },
      priceCore
    );
    if (!billingCfg.ok || !billingCfg.values) {
      return new Response(
        JSON.stringify({ success: false, error: billingCfg.error, code: billingCfg.code }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await env.DB
      .prepare(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, game_name, industry_id, category_name, shop_category, sku,
          name, cover_url, images_json, specs_json, variants_json,
          fulfillment_mode, buyer_note_prompt, is_paused, is_featured,
          description, price_core, original_price_core, warranty_type, warranty_hours,
          delivery_type, low_stock_threshold, product_type, stock_quantity,
          weight_grams, warehouse_address,
          billing_mode, billing_interval_hours, billing_unit_price_core, billing_deposit_core, billing_grace_minutes,
          resell_enabled, external_url, external_platform, external_domain, outbound_click_count,
          license_type, artifact_format, refund_policy_code, compatibility_tags_json,
          status, reject_reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        prodId,
        sellerRow.id,
        officialGameSlug,
        officialGameName,
        industryId,
        categoryName,
        shopCategory,
        skuClean,
        prodName,
        officialCoverUrl,
        imagesJsonStr,
        specsJsonStr,
        variantsJsonStr,
        fulfillmentMode,
        buyerNotePrompt,
        isPaused,
        isFeatured,
        body.description ? String(body.description).trim() : null,
        priceCore,
        body.original_price_core ? parseInt(body.original_price_core, 10) : null,
        body.warranty_type || `${warrantyHoursParsed}H`,
        warrantyHoursParsed,
        fulfillmentMode === 'EXTERNAL_LINK' ? 'EXTERNAL' : fulfillmentMode === 'MANUAL_SERVICE' ? 'MANUAL' : 'AUTO',
        body.low_stock_threshold ? parseInt(body.low_stock_threshold, 10) : 2,
        productType,
        stockQuantityParsed,
        weightGramsParsed,
        warehouseAddressClean,
        billingCfg.values.billing_mode,
        billingCfg.values.billing_interval_hours,
        billingCfg.values.billing_unit_price_core,
        billingCfg.values.billing_deposit_core,
        billingCfg.values.billing_grace_minutes,
        0,
        externalUrlClean,
        externalPlatformClean,
        externalDomainClean,
        0,
        contractMeta.license_type,
        contractMeta.artifact_format,
        contractMeta.refund_policy_code,
        contractMeta.compatibility_tags_json,
        initialStatus,
        initialRejectReason,
        nowIso,
        nowIso
      )
      .run();

    // Khởi động đồng hồ 7 ngày dùng thử nếu gian hàng đang ở trạng thái DORMANT
    if (String(sellerRow.status || '').toUpperCase().trim() === 'DORMANT') {
      await activateDormantSellerClockIfNeeded(env.DB, sellerRow.id, 'FIRST_PRODUCT').catch(() => {});
    }

    // Lưu tự động bộ sưu tập shop mới vào sellers.shop_categories_json nếu chưa có
    if (shopCategory) {
      const sRow = await env.DB
        .prepare('SELECT shop_categories_json FROM sellers WHERE id = ? LIMIT 1')
        .bind(sellerRow.id)
        .first<any>()
        .catch(() => null);
      const curList = parseSafeJsonArray<string>(sRow?.shop_categories_json).filter(
        (c) => typeof c === 'string' && c.trim()
      );
      if (!curList.includes(shopCategory) && curList.length < 15) {
        curList.push(shopCategory);
        await env.DB
          .prepare('UPDATE sellers SET shop_categories_json = ?, updated_at = ? WHERE id = ?')
          .bind(JSON.stringify(curList), nowIso, sellerRow.id)
          .run()
          .catch(() => {});
      }
    }

    if (productType === 'digital') {
      const trialModeClean =
        deliveryModeClean === 'EXTERNAL_LINK' || deliveryModeClean === 'INVENTORY'
          ? 'NONE'
          : normalizeTrialMode(body.trial_mode);
      const trialDurationSec = Math.max(60, Math.min(86400, Number(body.trial_duration_seconds || 900) || 900));
      const trialMaxCalls = Math.max(1, Math.min(50, Number(body.trial_max_calls || 3) || 3));
      const trialDailyQuota = Math.max(1, Math.min(1000, Number(body.trial_daily_shop_quota || 20) || 20));
      await env.DB
        .prepare(`
          INSERT INTO seller_product_digital_configs (
            product_id, seller_id, delivery_mode, webhook_url, warranty_hours,
            trial_mode, trial_duration_seconds, trial_max_calls, trial_daily_shop_quota,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(product_id) DO UPDATE SET
            delivery_mode = excluded.delivery_mode,
            webhook_url = excluded.webhook_url,
            warranty_hours = excluded.warranty_hours,
            trial_mode = excluded.trial_mode,
            trial_duration_seconds = excluded.trial_duration_seconds,
            trial_max_calls = excluded.trial_max_calls,
            trial_daily_shop_quota = excluded.trial_daily_shop_quota,
            updated_at = excluded.updated_at
        `)
        .bind(
          prodId,
          sellerRow.id,
          deliveryModeClean,
          webhookUrlClean,
          warrantyHoursParsed,
          trialModeClean,
          trialDurationSec,
          trialMaxCalls,
          trialDailyQuota,
          nowIso,
          nowIso
        )
        .run()
        .catch(() => {});
    } else {
      const lengthCm = parseInt(body.length_cm, 10) || 10;
      const widthCm = parseInt(body.width_cm, 10) || 10;
      const heightCm = parseInt(body.height_cm, 10) || 10;
      const codAllowedVal = body.cod_allowed ? 1 : 0;

      await env.DB
        .prepare(`
          INSERT INTO seller_product_physical_configs (
            product_id, seller_id, weight_grams, length_cm, width_cm, height_cm, warehouse_address, variants_json, cod_allowed, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(product_id) DO UPDATE SET
            weight_grams = excluded.weight_grams,
            length_cm = excluded.length_cm,
            width_cm = excluded.width_cm,
            height_cm = excluded.height_cm,
            warehouse_address = excluded.warehouse_address,
            variants_json = excluded.variants_json,
            cod_allowed = excluded.cod_allowed,
            updated_at = excluded.updated_at
        `)
        .bind(
          prodId,
          sellerRow.id,
          weightGramsParsed,
          lengthCm,
          widthCm,
          heightCm,
          warehouseAddressClean,
          variantsJsonStr,
          codAllowedVal,
          nowIso,
          nowIso
        )
        .run()
        .catch(() => {});
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});

    if (preRuleOutcome.hardReject) {
      await recordDeterministicRejectIfNeeded({
        db: env.DB,
        productId: prodId,
        sellerId: sellerRow.id,
        name: prodName,
        description: body.description ? String(body.description).trim() : null,
        priceCore,
        productType,
        fulfillmentMode,
        externalPlatform: externalPlatformClean,
      }).catch((e) => console.warn('[SellerProducts Rule Engine Log warning]', e?.message));
    } else if (scamTextMatch?.matched) {
      // Đã ghi ai_automation_logs trong checkProductTextAgainstScamReports
    } else if (initialStatus === 'APPROVED') {
      await recordLayer1ProductPassForActiveShop({
        db: env.DB,
        productId: prodId,
        sellerId: sellerRow.id,
        name: prodName,
        isEdit: false,
      }).catch((e) => console.warn('[SellerProducts Rule Engine Pass Log warning]', e?.message));
    } else if (initialStatus === 'PENDING_REVIEW') {
      const waitUntilFn = typeof (context as any)?.waitUntil === 'function' ? (context as any).waitUntil.bind(context) : undefined;
      const aiTask = evaluateSellerProductWithAi({
        env: env as any,
        productId: prodId,
        applyDecision: true,
        waitUntil: waitUntilFn,
      }).catch((e) => console.warn('[SellerProducts AI Auto-Mod warning]', e?.message));
      if (waitUntilFn) {
        waitUntilFn(aiTask);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message:
          initialStatus === 'REJECTED'
            ? `Sản phẩm bị hệ thống AI Rule Engine tự động từ chối: ${preRuleOutcome.reasonVi || scamTextMatch?.reasonVi || 'Vi phạm chính sách kiểm duyệt.'}`
            : initialStatus === 'APPROVED'
              ? 'Đã đăng sản phẩm thành công lên gian hàng!'
              : 'Sản phẩm đã tạo và đang chờ Quản trị viên duyệt trước khi công khai.',
        product_id: prodId,
        product: {
          id: prodId,
          seller_id: sellerRow.id,
          game_slug: officialGameSlug,
          name: prodName,
          industry_id: industryId,
          canonical_category: industryId,
          category_name: categoryName,
          shop_category: shopCategory,
          sku: skuClean,
          cover_url: officialCoverUrl,
          images: finalImages,
          specs: cleanSpecs,
          variants: cleanVariants,
          fulfillment_mode: fulfillmentMode,
          delivery_type: fulfillmentMode === 'EXTERNAL_LINK' ? 'EXTERNAL' : fulfillmentMode === 'MANUAL_SERVICE' ? 'MANUAL' : 'AUTO',
          delivery_mode: productType === 'digital' ? deliveryModeClean : undefined,
          external_url: externalUrlClean,
          external_platform: externalPlatformClean,
          external_domain: externalDomainClean,
          outbound_click_count: 0,
          product_type: productType,
          price_core: priceCore,
          stock_quantity: stockQuantityParsed,
          status: initialStatus,
          reject_reason: initialRejectReason,
        },
        status: initialStatus,
        reject_reason: initialRejectReason,
        ai_rule_flags: [...preRuleOutcome.flags, ...(scamTextMatch?.flags || [])],
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
