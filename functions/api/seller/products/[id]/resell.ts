import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { assertAffiliateOperational, getMarketplaceConfig } from '../../../../services/marketplace_service';
import { syncAffiliatePriceAndStock } from '../../../../services/seller_affiliate_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * PUT /api/seller/products/:id/resell
 * Supplier toggles resale, sets wholesale discount %, commission %, and MAP floor (Group 1)
 * Strictly blocks tier-2 re-linking (Single-tier guard)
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

    const seller = auth.seller;

    const productId = params.id;
    const existing = await env.DB
      .prepare('SELECT id, seller_id, is_affiliate, origin_product_id, price_core, product_type FROM seller_products WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(productId)
      .first<any>();

    if (!existing) {
      return new Response(JSON.stringify({ success: false, error: 'Product not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (existing.seller_id !== seller.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to edit this product.' }), { status: 403, headers: CORS_HEADERS });
    }

    const extModeRow = await env.DB
      .prepare('SELECT fulfillment_mode FROM seller_products WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(productId)
      .first<{ fulfillment_mode?: string }>()
      .catch(() => null);
    if (String(extModeRow?.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'External-link products cannot be enabled for inter-shop resale.',
          code: 'EXTERNAL_LINK_RESELL_FORBIDDEN',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // BLOCK TIER-2 RESALE (Single-tier guard):
    // A product that is already a resale listing from another store can never be enabled for further resale
    if (existing.is_affiliate === 1 || existing.origin_product_id) {
      return new Response(JSON.stringify({
        success: false,
        error: 'Products linked from another store cannot be enabled for resale (single-tier model only).',
        code: 'MULTI_TIER_RESELL_FORBIDDEN'
      }), { status: 400, headers: CORS_HEADERS });
    }

    const body: any = await request.json().catch(() => ({}));
    const resellEnabled = body.resell_enabled ? 1 : 0;
    const discountPct = Math.max(0, Math.min(100, Number(body.resell_discount_pct) || 0));
    const commissionPct = Math.max(0, Math.min(100, Number(body.resell_commission_pct) || 0));
    const mapPrice = Math.max(0, Math.round(Number(body.resell_map_price) || 0));

    const mConfig = await getMarketplaceConfig(env.DB);
    let walletEnabledForFee = mConfig.platform_wallet_enabled === true;
    if (resellEnabled) {
      const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
      if (!affOp.allowed) return affOp.response;
      walletEnabledForFee = affOp.walletEnabled;
    }

    // Enforce total wholesale discount + commission + dynamic platform fee <= 100% (Group 5)
    const isPhysical = String(existing.product_type || '').toLowerCase() === 'physical';
    const feeRatePct = walletEnabledForFee
      ? (isPhysical ? mConfig.affiliate_physical_fee_pct : mConfig.affiliate_digital_fee_pct)
      : 0;
    if (resellEnabled && (discountPct + commissionPct + feeRatePct > 100)) {
      return new Response(JSON.stringify({
        success: false,
        error: `Total discount (${discountPct}%) + commission (${commissionPct}%) + platform fee (${feeRatePct}%) = ${discountPct + commissionPct + feeRatePct}% exceeds 100% of base price. Please reduce discount or commission.`,
        code: 'EXCEEDS_100_PERCENT'
      }), { status: 400, headers: CORS_HEADERS });
    }

    await env.DB
      .prepare(`
        UPDATE seller_products
        SET resell_enabled = ?,
            resell_discount_pct = ?,
            resell_commission_pct = ?,
            resell_map_price = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .bind(resellEnabled, discountPct, commissionPct, mapPrice, productId)
      .run();

    // Immediately sync updated resale parameters to all active linked listings
    if (resellEnabled) {
      await syncAffiliatePriceAndStock(env.DB, productId, 'RESELL_PARAM_CHANGE', {
        newBasePrice: existing.price_core,
        newMapPrice: mapPrice,
        autoPauseOnLoss: mConfig.affiliate_auto_pause_on_loss,
        digitalFeePct: walletEnabledForFee ? mConfig.affiliate_digital_fee_pct : 0,
        physicalFeePct: walletEnabledForFee ? mConfig.affiliate_physical_fee_pct : 0,
      });
    } else {
      await syncAffiliatePriceAndStock(env.DB, productId, 'STATUS_CHANGE', { isDisabled: true });
    }

    return new Response(JSON.stringify({
      success: true,
      message: resellEnabled ? 'Resale mode enabled for this product.' : 'Resale mode disabled for this product.',
      product: {
        id: productId,
        resell_enabled: resellEnabled,
        resell_discount_pct: discountPct,
        resell_commission_pct: commissionPct,
        resell_map_price: mapPrice,
      }
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to process request.' }), { status: 500, headers: CORS_HEADERS });
  }
}
