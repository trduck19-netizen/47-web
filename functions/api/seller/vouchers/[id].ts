import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { bumpCatalogEpoch } from '../../../services/cache_service';
import { getVoucherPolicy, validateHiddenVoucherCode } from '../../../services/voucher_helper';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'No permission to update vouchers.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const voucherId = String(params.id || '').trim();
    const sellerId = storeAuth.seller.id;
    const existing = await env.DB
      .prepare('SELECT * FROM seller_vouchers WHERE id = ? AND seller_id = ? LIMIT 1')
      .bind(voucherId, sellerId)
      .first<any>();

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, error: 'Voucher not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const currentAdminStatus = String(existing.admin_status || 'PENDING').toUpperCase();

    // Is this only toggling is_active or modifying voucher terms/conditions?
    const hasCoreEdit =
      body.title !== undefined ||
      body.description !== undefined ||
      body.discount_type !== undefined ||
      body.discount_value !== undefined ||
      body.max_discount_core !== undefined ||
      body.min_order_core !== undefined ||
      body.per_user_limit !== undefined ||
      body.min_qty !== undefined ||
      body.first_shop_order_only !== undefined ||
      body.scope_mode !== undefined ||
      body.target_product_ids !== undefined ||
      body.target_shop_category !== undefined ||
      body.is_public !== undefined ||
      body.starts_at !== undefined ||
      body.expires_at !== undefined ||
      body.usage_limit !== undefined;

    if (!hasCoreEdit && body.is_active !== undefined) {
      // Toggle active state on APPROVED vouchers -> preserve APPROVED; forbid self-enabling if REJECTED/SUSPENDED
      if (currentAdminStatus === 'REJECTED' || currentAdminStatus === 'SUSPENDED') {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'This voucher was rejected or suspended by Admin. Please update its details and resubmit for review.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const nextActive = body.is_active ? 1 : 0;
      await env.DB
        .prepare('UPDATE seller_vouchers SET is_active = ?, updated_at = ? WHERE id = ? AND seller_id = ?')
        .bind(nextActive, new Date().toISOString(), voucherId, sellerId)
        .run();
      await bumpCatalogEpoch(env.DB).catch(() => {});
      return new Response(
        JSON.stringify({
          success: true,
          is_active: nextActive,
          admin_status: currentAdminStatus,
          message: nextActive ? 'Voucher activated.' : 'Voucher paused.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const policy = await getVoucherPolicy(env.DB);
    const nextTitle = body.title !== undefined ? String(body.title).trim().slice(0, 90) || existing.title : existing.title;
    const nextDescription =
      body.description !== undefined ? (body.description ? String(body.description).trim().slice(0, 260) : null) : existing.description;

    const nextDiscountType =
      body.discount_type !== undefined
        ? String(body.discount_type).toUpperCase() === 'PERCENT'
          ? 'PERCENT'
          : 'FIXED'
        : existing.discount_type;
    const nextDiscountValue =
      body.discount_value !== undefined ? Math.max(1, parseInt(body.discount_value, 10) || existing.discount_value) : existing.discount_value;

    if (
      Number(existing.used_count || 0) > 0 &&
      (nextDiscountType !== existing.discount_type || Number(nextDiscountValue) !== Number(existing.discount_value))
    ) {
      return new Response(
        JSON.stringify({ success: false, error: 'Cannot change discount value after the voucher has already been redeemed.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (nextDiscountType === 'PERCENT' && nextDiscountValue > policy.max_percent_discount) {
      return new Response(
        JSON.stringify({ success: false, error: `Maximum percentage discount is ${policy.max_percent_discount}%.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nextIsPublic =
      body.is_public !== undefined ? (body.is_public === false || body.is_public === 0 ? 0 : 1) : Number(existing.is_public ?? 1);
    if (nextIsPublic === 0) {
      const hiddenCheck = validateHiddenVoucherCode(existing.code, storeAuth.seller.slug);
      if (!hiddenCheck.valid) {
        return new Response(
          JSON.stringify({ success: false, error: hiddenCheck.error }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const nextMaxDiscount =
      body.max_discount_core !== undefined
        ? body.max_discount_core !== null && body.max_discount_core !== ''
          ? Math.max(1, parseInt(body.max_discount_core, 10) || 0)
          : null
        : existing.max_discount_core;
    const nextMinOrder =
      body.min_order_core !== undefined ? Math.max(0, parseInt(body.min_order_core, 10) || 0) : existing.min_order_core;
    const nextLimit =
      body.usage_limit !== undefined
        ? Math.max(Number(existing.used_count || 0), parseInt(body.usage_limit, 10) || existing.usage_limit)
        : existing.usage_limit;
    const nextPerUser =
      body.per_user_limit !== undefined
        ? Math.max(1, Math.min(50, parseInt(body.per_user_limit, 10) || 1))
        : existing.per_user_limit || 1;
    const nextMinQty =
      body.min_qty !== undefined ? Math.max(1, Math.min(100, parseInt(body.min_qty, 10) || 1)) : existing.min_qty || 1;
    const nextFirstOrder =
      body.first_shop_order_only !== undefined
        ? body.first_shop_order_only
          ? 1
          : 0
        : existing.first_shop_order_only || 0;
    const nextScope =
      body.scope_mode !== undefined
        ? ['ALL_SHOP', 'SPECIFIC_PRODUCTS', 'SHOP_CATEGORY'].includes(String(body.scope_mode).toUpperCase())
          ? String(body.scope_mode).toUpperCase()
          : 'ALL_SHOP'
        : existing.scope_mode || 'ALL_SHOP';
    const nextProdIds =
      body.target_product_ids !== undefined
        ? Array.isArray(body.target_product_ids) && body.target_product_ids.length > 0
          ? JSON.stringify(body.target_product_ids.map((x: any) => String(x)))
          : null
        : existing.target_product_ids_json;
    const nextShopCat =
      body.target_shop_category !== undefined
        ? body.target_shop_category
          ? String(body.target_shop_category).trim().slice(0, 80)
          : null
        : existing.target_shop_category;
    const nextStarts = body.starts_at !== undefined ? (body.starts_at ? String(body.starts_at).trim() : null) : existing.starts_at;
    const nextExpires = body.expires_at !== undefined ? (body.expires_at ? String(body.expires_at).trim() : null) : existing.expires_at;
    const nowIso = new Date().toISOString();

    // Changing discount or core conditions -> must reset status to PENDING for Admin re-approval
    await env.DB
      .prepare(`
        UPDATE seller_vouchers
        SET is_active = 1,
            admin_status = 'PENDING',
            admin_note = NULL,
            is_featured_on_mall = 0,
            title = ?,
            description = ?,
            discount_type = ?,
            discount_value = ?,
            max_discount_core = ?,
            min_order_core = ?,
            usage_limit = ?,
            per_user_limit = ?,
            min_qty = ?,
            first_shop_order_only = ?,
            scope_mode = ?,
            target_product_ids_json = ?,
            target_shop_category = ?,
            is_public = ?,
            starts_at = ?,
            expires_at = ?,
            updated_at = ?
        WHERE id = ? AND seller_id = ?
      `)
      .bind(
        nextTitle,
        nextDescription,
        nextDiscountType,
        nextDiscountValue,
        nextMaxDiscount,
        nextMinOrder,
        nextLimit,
        nextPerUser,
        nextMinQty,
        nextFirstOrder,
        nextScope,
        nextProdIds,
        nextShopCat,
        nextIsPublic,
        nextStarts,
        nextExpires,
        nowIso,
        voucherId,
        sellerId
      )
      .run();

    await bumpCatalogEpoch(env.DB).catch(() => {});
    const updated = await env.DB.prepare('SELECT * FROM seller_vouchers WHERE id = ? LIMIT 1').bind(voucherId).first<any>();

    return new Response(
      JSON.stringify({
        success: true,
        admin_status: 'PENDING',
        voucher: updated,
        message: 'Voucher updated and resubmitted for Admin approval.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to update voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'No permission to delete vouchers.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const voucherId = String(params.id || '').trim();
    const res = await env.DB
      .prepare('DELETE FROM seller_vouchers WHERE id = ? AND seller_id = ?')
      .bind(voucherId, storeAuth.seller.id)
      .run();

    if (!res?.meta?.changes) {
      return new Response(
        JSON.stringify({ success: false, error: 'Voucher not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});
    return new Response(JSON.stringify({ success: true }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to delete voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
