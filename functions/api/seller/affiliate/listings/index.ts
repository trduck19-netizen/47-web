import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { assertAffiliateOperational, getMarketplaceConfig } from '../../../../services/marketplace_service';
import { calculate3WaySplit } from '../../../../services/seller_affiliate_service';
import { secureRandomFloat } from '../../../../services/secure_random';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/seller/affiliate/listings
 * Reseller lists all linked resale products (Group 2)
 */
export async function onRequestGet(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Sign-in required or invalid store permissions.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const reseller = auth.seller;

    const query = `
      SELECT sal.*,
             sp_orig.name as product_name,
             sp_orig.cover_url,
             sp_orig.price_core as origin_price,
             sp_orig.resell_map_price as origin_map_price,
             sp_orig.resell_discount_pct,
             sp_orig.resell_commission_pct,
             sp_res.price_core as my_selling_price,
             sp_res.status as product_status,
             s_sup.name as supplier_name,
             s_sup.slug as supplier_slug
      FROM seller_affiliate_listings sal
      JOIN seller_products sp_orig ON sal.supplier_product_id = sp_orig.id
      JOIN seller_products sp_res ON sal.reseller_product_id = sp_res.id
      JOIN sellers s_sup ON sal.supplier_seller_id = s_sup.id
      WHERE sal.reseller_seller_id = ?
        AND sp_res.deleted_at IS NULL
      ORDER BY sal.created_at DESC
    `;

    const result = await env.DB.prepare(query).bind(reseller.id).all();
    return new Response(JSON.stringify({
      success: true,
      listings: result.results || []
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to fetch listings.' }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * POST /api/seller/affiliate/listings
 * Reseller links a Supplier product to their store (Group 2)
 * Configures markup, pricing mode (FORMULA/LOCKED), supplier attribution, MAP check, and tier-2 block
 */
export async function onRequestPost(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Store does not exist or is not activated.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const reseller = auth.seller;

    const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
    if (!affOp.allowed) return affOp.response;

    const mConfig = await getMarketplaceConfig(env.DB);
    if (!mConfig.affiliate_enabled) {
      return new Response(JSON.stringify({ success: false, error: 'Inter-shop affiliate resale is currently disabled by an Administrator.', code: 'AFFILIATE_DISABLED' }), { status: 403, headers: CORS_HEADERS });
    }

    const body: any = await request.json().catch(() => ({}));
    const partnershipId = (body.partnership_id || '').trim();
    const supplierProductId = (body.supplier_product_id || '').trim();
    const markupType = body.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT';
    const markupValue = Math.max(0, Number(body.markup_value) || 0);
    const priceMode = body.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA';
    const showSupplier = body.show_supplier === 0 ? 0 : 1; // Default 1 (ON)

    if (markupType === 'PERCENT' && markupValue > mConfig.affiliate_max_markup_pct) {
      return new Response(JSON.stringify({
        success: false,
        error: `Percentage markup (${markupValue}%) exceeds the maximum allowed (${mConfig.affiliate_max_markup_pct}%).`,
        code: 'MAX_MARKUP_EXCEEDED'
      }), { status: 400, headers: CORS_HEADERS });
    }

    if (!partnershipId || !supplierProductId) {
      return new Response(JSON.stringify({ success: false, error: 'Missing partnership_id or supplier_product_id.' }), { status: 400, headers: CORS_HEADERS });
    }

    // 1. Verify partnership is APPROVED
    const partnership = await env.DB
      .prepare('SELECT id, supplier_seller_id, reseller_seller_id, status FROM seller_affiliate_partnerships WHERE id = ? AND reseller_seller_id = ? LIMIT 1')
      .bind(partnershipId, reseller.id)
      .first<any>();

    if (!partnership || partnership.status !== 'APPROVED') {
      return new Response(JSON.stringify({ success: false, error: 'Partnership is invalid or not yet approved.' }), { status: 403, headers: CORS_HEADERS });
    }

    // 2. Verify Supplier product:
    // STRICT TIER-2 BLOCK (Single-tier guard): Product must be original (origin_product_id IS NULL)
    const origProduct = await env.DB
      .prepare(`
        SELECT * FROM seller_products 
        WHERE id = ? 
          AND seller_id = ? 
          AND resell_enabled = 1 
          AND deleted_at IS NULL 
        LIMIT 1
      `)
      .bind(supplierProductId, partnership.supplier_seller_id)
      .first<any>();

    if (!origProduct) {
      return new Response(JSON.stringify({ success: false, error: 'This product does not exist or is not enabled for resale by the Supplier.' }), { status: 404, headers: CORS_HEADERS });
    }

    if ((origProduct.status && origProduct.status !== 'APPROVED') || Number(origProduct.is_paused || 0) === 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'SUPPLIER_DISABLED', error: 'The original product is not approved or is currently suspended.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const supSellerRow = await env.DB
      .prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1')
      .bind(partnership.supplier_seller_id)
      .first<any>();
    if (
      !supSellerRow ||
      supSellerRow.deleted_at ||
      (supSellerRow.status !== 'ACTIVE' && supSellerRow.status !== 'TRIAL') ||
      Number(supSellerRow.is_vacation || 0) === 1
    ) {
      return new Response(
        JSON.stringify({ success: false, code: 'SUPPLIER_DISABLED', error: 'The Supplier store is currently inactive or on vacation.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (origProduct.is_affiliate === 1 || origProduct.origin_product_id) {
      return new Response(JSON.stringify({
        success: false,
        error: 'This product is already a resale listing from another store. The platform only permits single-tier resale.',
        code: 'MULTI_TIER_RESELL_FORBIDDEN'
      }), { status: 400, headers: CORS_HEADERS });
    }

    // Prevent loop A -> B -> A
    if (origProduct.seller_id === reseller.id) {
      return new Response(JSON.stringify({ success: false, error: 'You cannot link your own product for resale.' }), { status: 400, headers: CORS_HEADERS });
    }

    // Check if this product was already linked
    const existingListing = await env.DB
      .prepare("SELECT id FROM seller_affiliate_listings WHERE partnership_id = ? AND supplier_product_id = ? AND reseller_seller_id = ? AND status != 'HIDDEN' LIMIT 1")
      .bind(partnershipId, supplierProductId, reseller.id)
      .first<any>();

    if (existingListing) {
      return new Response(JSON.stringify({ success: false, error: 'This product is already linked to your store.' }), { status: 400, headers: CORS_HEADERS });
    }

    // 3. Compute selling price & enforce MAP
    const basePrice = Number(origProduct.price_core) || 0;
    const mapPrice = Number(origProduct.resell_map_price) || 0;
    const isPhysical = String(origProduct.product_type || '').toLowerCase() === 'physical';

    const split = calculate3WaySplit({
      basePrice,
      markupType,
      markupValue,
      discountPct: Number(origProduct.resell_discount_pct) || 0,
      commissionPct: Number(origProduct.resell_commission_pct) || 0,
      isPhysical,
      mapPrice,
      priceMode,
      lockedPrice: priceMode === 'LOCKED' ? basePrice + Math.round(markupType === 'PERCENT' ? basePrice * (markupValue / 100) : markupValue) : null,
      digitalFeePct: affOp.walletEnabled ? mConfig.affiliate_digital_fee_pct : 0,
      physicalFeePct: affOp.walletEnabled ? mConfig.affiliate_physical_fee_pct : 0,
    });

    const finalSellingPrice = split.sellingPrice;
    if (split.resellerPayout < 0 || finalSellingPrice < basePrice) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ANTI_LOSS_FORBIDDEN',
          error: `Resale price (${finalSellingPrice.toLocaleString('vi-VN')} VND) results in negative margin or is below Supplier base cost (${basePrice.toLocaleString('vi-VN')} VND).`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const maxAllowedSellingPrice =
      basePrice > 0
        ? Math.max(mapPrice, Math.round(basePrice * (1 + mConfig.affiliate_max_markup_pct / 100)))
        : Infinity;
    if (finalSellingPrice > maxAllowedSellingPrice) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Resale price (${finalSellingPrice.toLocaleString('vi-VN')} VND) exceeds the allowed cap (${maxAllowedSellingPrice.toLocaleString('vi-VN')} VND based on max markup ${mConfig.affiliate_max_markup_pct}%).`,
          code: 'MAX_MARKUP_EXCEEDED',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const lockedPrice = priceMode === 'LOCKED' ? finalSellingPrice : null;

    // 4. Create product record displayed on Shop B (seller_products)
    // INHERIT 100% OF ORIGINAL METADATA FROM SUPPLIER (Shop B cannot override)
    const resellerProductId = `prd_aff_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    await env.DB
      .prepare(`
        INSERT INTO seller_products (
          id, seller_id, game_slug, game_name, name, cover_url, description,
          price_core, original_price_core, ceiling_price_core, warranty_type, warranty_hours,
          delivery_type, low_stock_threshold, product_type, weight_grams, warehouse_address,
          status, is_affiliate, origin_seller_id, origin_product_id, created_at, updated_at,
          fulfillment_mode, industry_id, category_name, images_json, specs_json, buyer_note_prompt
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          'APPROVED', 1, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?
        )
      `)
      .bind(
        resellerProductId,
        reseller.id,
        origProduct.game_slug,
        origProduct.game_name,
        origProduct.name,
        origProduct.cover_url,
        origProduct.description,
        finalSellingPrice,
        origProduct.original_price_core,
        origProduct.ceiling_price_core,
        origProduct.warranty_type,
        origProduct.warranty_hours,
        origProduct.delivery_type,
        origProduct.low_stock_threshold,
        origProduct.product_type || 'digital',
        origProduct.weight_grams,
        origProduct.warehouse_address,
        partnership.supplier_seller_id,
        origProduct.id,
        nowIso,
        nowIso,
        origProduct.fulfillment_mode || 'AUTO_VAULT',
        origProduct.industry_id || null,
        origProduct.category_name || null,
        origProduct.images_json || null,
        origProduct.specs_json || null,
        origProduct.buyer_note_prompt || null
      )
      .run();

    // 5. Create affiliate listing link record (seller_affiliate_listings)
    const listingId = `sal_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    await env.DB
      .prepare(`
        INSERT INTO seller_affiliate_listings (
          id, partnership_id, supplier_seller_id, reseller_seller_id, supplier_product_id,
          reseller_product_id, markup_type, markup_value, price_mode, locked_price,
          show_supplier, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
      `)
      .bind(
        listingId,
        partnershipId,
        partnership.supplier_seller_id,
        reseller.id,
        origProduct.id,
        resellerProductId,
        markupType,
        markupValue,
        priceMode,
        lockedPrice,
        showSupplier,
        nowIso,
        nowIso
      )
      .run();

    return new Response(JSON.stringify({
      success: true,
      message: `Successfully linked product "${origProduct.name}" to your store.`,
      listing_id: listingId,
      reseller_product_id: resellerProductId,
      selling_price: finalSellingPrice,
      is_map_enforced: split.isMapEnforced,
      warning: split.isMapEnforced ? `Selling price was automatically adjusted to the Supplier MAP floor (${mapPrice.toLocaleString('vi-VN')} VND).` : null,
    }), { status: 201, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to link product.' }), { status: 500, headers: CORS_HEADERS });
  }
}
