import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { assertAffiliateOperational, getMarketplaceConfig } from '../../../../services/marketplace_service';
import { calculate3WaySplit } from '../../../../services/seller_affiliate_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * PUT /api/seller/affiliate/listings/:id
 * Reseller updates markup, pricing mode (FORMULA/LOCKED), and supplier attribution (Group 2)
 */
export async function onRequestPut(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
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

    const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
    if (!affOp.allowed) return affOp.response;

    const listingId = params.id;
    const listing = await env.DB
      .prepare(`
        SELECT sal.*, 
               sp_orig.price_core as origin_price,
               sp_orig.resell_discount_pct,
               sp_orig.resell_commission_pct,
               sp_orig.resell_map_price,
               sp_orig.product_type
        FROM seller_affiliate_listings sal
        JOIN seller_products sp_orig ON sal.supplier_product_id = sp_orig.id
        WHERE sal.id = ? LIMIT 1
      `)
      .bind(listingId)
      .first<any>();

    if (!listing) {
      return new Response(JSON.stringify({ success: false, error: 'Listing not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (listing.reseller_seller_id !== reseller.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to edit this listing.' }), { status: 403, headers: CORS_HEADERS });
    }

    if (listing.status === 'ADMIN_SUSPENDED' || listing.status === 'SUPPLIER_DISABLED') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'LISTING_LOCKED',
          error: 'This resale listing was locked by the Supplier or an Administrator and cannot be re-enabled.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const mConfig = await getMarketplaceConfig(env.DB);
    if (!mConfig.affiliate_enabled) {
      return new Response(JSON.stringify({ success: false, error: 'Inter-shop affiliate resale is currently disabled by an Administrator.', code: 'AFFILIATE_DISABLED' }), { status: 403, headers: CORS_HEADERS });
    }

    const body: any = await request.json().catch(() => ({}));
    const markupType = body.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT';
    const markupValue = Math.max(0, Number(body.markup_value) || 0);
    const priceMode = body.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA';
    const showSupplier = body.show_supplier === 0 ? 0 : 1;

    if (markupType === 'PERCENT' && markupValue > mConfig.affiliate_max_markup_pct) {
      return new Response(JSON.stringify({
        success: false,
        error: `Percentage markup (${markupValue}%) exceeds the maximum allowed (${mConfig.affiliate_max_markup_pct}%).`,
        code: 'MAX_MARKUP_EXCEEDED'
      }), { status: 400, headers: CORS_HEADERS });
    }

    // Recalculate selling price
    const basePrice = Number(listing.origin_price) || 0;
    const mapPrice = Number(listing.resell_map_price) || 0;
    const isPhysical = String(listing.product_type || '').toLowerCase() === 'physical';
    const customLockedPrice = priceMode === 'LOCKED'
      ? (Number(body.locked_price) > 0
          ? Math.round(Number(body.locked_price))
          : basePrice + Math.round(markupType === 'PERCENT' ? basePrice * (markupValue / 100) : markupValue))
      : null;

    const split = calculate3WaySplit({
      basePrice,
      markupType,
      markupValue,
      discountPct: Number(listing.resell_discount_pct) || 0,
      commissionPct: Number(listing.resell_commission_pct) || 0,
      isPhysical,
      mapPrice,
      priceMode,
      lockedPrice: customLockedPrice,
      digitalFeePct: affOp.walletEnabled ? mConfig.affiliate_digital_fee_pct : 0,
      physicalFeePct: affOp.walletEnabled ? mConfig.affiliate_physical_fee_pct : 0,
    });

    const newSellingPrice = split.sellingPrice;
    if (split.resellerPayout < 0 || newSellingPrice < basePrice) {
      return new Response(
        JSON.stringify({
          success: false,
          code: newSellingPrice < basePrice && priceMode === 'LOCKED' ? 'LOCKED_PRICE_BELOW_BASE' : 'ANTI_LOSS_FORBIDDEN',
          error: `Resale price (${newSellingPrice.toLocaleString('vi-VN')} VND) results in negative margin or is below Supplier base cost (${basePrice.toLocaleString('vi-VN')} VND).`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const maxAllowedSellingPrice =
      basePrice > 0
        ? Math.max(mapPrice, Math.round(basePrice * (1 + mConfig.affiliate_max_markup_pct / 100)))
        : Infinity;
    if (newSellingPrice > maxAllowedSellingPrice) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Resale price (${newSellingPrice.toLocaleString('vi-VN')} VND) exceeds the allowed cap (${maxAllowedSellingPrice.toLocaleString('vi-VN')} VND based on max markup ${mConfig.affiliate_max_markup_pct}%).`,
          code: 'MAX_MARKUP_EXCEEDED',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const lockedPrice = priceMode === 'LOCKED' ? newSellingPrice : null;
    const nowIso = new Date().toISOString();

    // 1. Update listing
    await env.DB
      .prepare(`
        UPDATE seller_affiliate_listings
        SET markup_type = ?,
            markup_value = ?,
            price_mode = ?,
            locked_price = ?,
            show_supplier = ?,
            price_warning = NULL,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(markupType, markupValue, priceMode, lockedPrice, showSupplier, nowIso, listingId)
      .run();

    // 2. Update selling price on Shop B seller_products
    await env.DB
      .prepare(`
        UPDATE seller_products
        SET price_core = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(newSellingPrice, nowIso, listing.reseller_product_id)
      .run();

    return new Response(JSON.stringify({
      success: true,
      message: 'Resale configuration updated successfully.',
      new_selling_price: newSellingPrice,
      is_map_enforced: split.isMapEnforced,
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to update listing.' }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * DELETE /api/seller/affiliate/listings/:id
 * Reseller unlinks a listing at any time (Group 2)
 * Listing is hidden immediately on the reseller store while in-flight orders continue processing
 */
export async function onRequestDelete(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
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

    const listingId = params.id;
    const listing = await env.DB
      .prepare('SELECT id, reseller_seller_id, reseller_product_id FROM seller_affiliate_listings WHERE id = ? LIMIT 1')
      .bind(listingId)
      .first<any>();

    if (!listing) {
      return new Response(JSON.stringify({ success: false, error: 'Listing not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (listing.reseller_seller_id !== reseller.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to delete this listing.' }), { status: 403, headers: CORS_HEADERS });
    }

    const nowIso = new Date().toISOString();

    // 1. Transition listing status to HIDDEN
    await env.DB
      .prepare("UPDATE seller_affiliate_listings SET status = 'HIDDEN', updated_at = ? WHERE id = ?")
      .bind(nowIso, listingId)
      .run();

    // 2. Soft-delete product from Shop B store
    await env.DB
      .prepare('UPDATE seller_products SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, nowIso, listing.reseller_product_id)
      .run();

    return new Response(JSON.stringify({
      success: true,
      message: 'Product unlinked. The listing has been removed from your store.'
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to unlink listing.' }), { status: 500, headers: CORS_HEADERS });
  }
}
