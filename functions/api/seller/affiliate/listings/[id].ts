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
 * Shop Gán điều chỉnh mức tăng giá, chế độ giá (FORMULA/LOCKED), hiển thị NCC (Nhóm 2)
 */
export async function onRequestPut(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database chưa sẵn sàng.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Yêu cầu đăng nhập hoặc quyền gian hàng không hợp lệ.' }), { status: auth.status || 401, headers: CORS_HEADERS });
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
      return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy listing này.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (listing.reseller_seller_id !== reseller.id) {
      return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền chỉnh sửa listing này.' }), { status: 403, headers: CORS_HEADERS });
    }

    if (listing.status === 'ADMIN_SUSPENDED' || listing.status === 'SUPPLIER_DISABLED') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'LISTING_LOCKED',
          error: 'Listing bán lại này đã bị khóa bởi Nhà Cung Cấp hoặc Quản trị viên và không thể tự mở lại.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const mConfig = await getMarketplaceConfig(env.DB);
    if (!mConfig.affiliate_enabled) {
      return new Response(JSON.stringify({ success: false, error: 'Tính năng bán lại liên gian hàng hiện đang tạm tắt bởi Quản trị viên.', code: 'AFFILIATE_DISABLED' }), { status: 403, headers: CORS_HEADERS });
    }

    const body: any = await request.json().catch(() => ({}));
    const markupType = body.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT';
    const markupValue = Math.max(0, Number(body.markup_value) || 0);
    const priceMode = body.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA';
    const showSupplier = body.show_supplier === 0 ? 0 : 1;

    if (markupType === 'PERCENT' && markupValue > mConfig.affiliate_max_markup_pct) {
      return new Response(JSON.stringify({
        success: false,
        error: `Biên lợi nhuận phần trăm (${markupValue}%) vượt quá trần cho phép (${mConfig.affiliate_max_markup_pct}%).`,
        code: 'MAX_MARKUP_EXCEEDED'
      }), { status: 400, headers: CORS_HEADERS });
    }

    // Tính lại giá bán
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
          error: `Giá bán lại (${newSellingPrice.toLocaleString('vi-VN')}đ) làm âm lợi nhuận hoặc thấp hơn giá vốn NCC (${basePrice.toLocaleString('vi-VN')}đ).`,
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
          error: `Giá bán lại (${newSellingPrice.toLocaleString('vi-VN')}đ) vượt trần cho phép (${maxAllowedSellingPrice.toLocaleString('vi-VN')}đ theo biên lợi nhuận tối đa ${mConfig.affiliate_max_markup_pct}%).`,
          code: 'MAX_MARKUP_EXCEEDED',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const lockedPrice = priceMode === 'LOCKED' ? newSellingPrice : null;
    const nowIso = new Date().toISOString();

    // 1. Cập nhật listing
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

    // 2. Cập nhật giá bán trên seller_products của Shop B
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
      message: 'Đã cập nhật cấu hình bán lại thành công.',
      new_selling_price: newSellingPrice,
      is_map_enforced: split.isMapEnforced,
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi cập nhật listing.' }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * DELETE /api/seller/affiliate/listings/:id
 * Shop Gán hủy gán listing bất cứ lúc nào (Nhóm 2)
 * Listing ẩn ngay trên shop mình, đơn hàng đang chạy vẫn tiếp tục xử lý
 */
export async function onRequestDelete(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database chưa sẵn sàng.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Yêu cầu đăng nhập hoặc quyền gian hàng không hợp lệ.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const reseller = auth.seller;

    const listingId = params.id;
    const listing = await env.DB
      .prepare('SELECT id, reseller_seller_id, reseller_product_id FROM seller_affiliate_listings WHERE id = ? LIMIT 1')
      .bind(listingId)
      .first<any>();

    if (!listing) {
      return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy listing này.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (listing.reseller_seller_id !== reseller.id) {
      return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền xóa listing này.' }), { status: 403, headers: CORS_HEADERS });
    }

    const nowIso = new Date().toISOString();

    // 1. Chuyển trạng thái listing sang HIDDEN
    await env.DB
      .prepare("UPDATE seller_affiliate_listings SET status = 'HIDDEN', updated_at = ? WHERE id = ?")
      .bind(nowIso, listingId)
      .run();

    // 2. Xóa mềm sản phẩm khỏi gian hàng của Shop B
    await env.DB
      .prepare('UPDATE seller_products SET deleted_at = ?, updated_at = ? WHERE id = ?')
      .bind(nowIso, nowIso, listing.reseller_product_id)
      .run();

    return new Response(JSON.stringify({
      success: true,
      message: 'Đã hủy gán sản phẩm. Listing đã được gỡ khỏi gian hàng của bạn.'
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi hủy listing.' }), { status: 500, headers: CORS_HEADERS });
  }
}
