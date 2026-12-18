import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';
import { ensureSchemaUpgrades } from '../../services/d1_service';
import { LEGACY_ARCHIVED_VOUCHER_IDS, getVoucherPolicy } from '../../services/voucher_helper';
import { secureRandomFloat } from '../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/vouchers
 * List Platform Vouchers (Digital-First) — legacy shipping vouchers fully removed.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const isAdminRoute = url.pathname.startsWith('/api/admin/');
    const requestedInactive = url.searchParams.get('active_only') === 'false';
    const requestedArchived = url.searchParams.get('include_archived') === 'true';

    let isAdminAuthorized = false;
    if (isAdminRoute || requestedInactive || requestedArchived) {
      const adminCheck = await verifyAdminAuth(request, env, 'VOUCHERS_MANAGE');
      if (adminCheck.authorized) {
        isAdminAuthorized = true;
      } else {
        const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'VOUCHERS_MANAGE');
        if (aiCheck.authorized) isAdminAuthorized = true;
      }
      if (isAdminRoute && !isAdminAuthorized) {
        const status = adminCheck.statusCode === 403 ? 403 : 401;
        return new Response(
          JSON.stringify({
            success: false,
            error_code: status === 403 ? 'FORBIDDEN_ADMIN_SCOPE' : 'ADMIN_UNAUTHORIZED',
            message: adminCheck.error || 'Administrator permission (VOUCHERS_MANAGE) is required.',
          }),
          {
            status,
            headers: {
              ...CORS_HEADERS,
              'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
            },
          }
        );
      }
    }

    const voucherType = url.searchParams.get('type') || '';
    // Only authenticated admins may view disabled vouchers (active_only=false) or archived vouchers (include_archived=true)
    const activeOnly = isAdminAuthorized ? !requestedInactive : true;
    const includeArchived = isAdminAuthorized ? requestedArchived : false;
    const includeShopVouchers =
      url.searchParams.get('include_shop_vouchers') === '1' ||
      url.searchParams.get('include_shop_vouchers') === 'true';
    const filterSellerId = (url.searchParams.get('seller_id') || '').trim();

    let query = `
      SELECT id, code, voucher_type, discount_type, discount_value,
             min_order_amount, max_discount_amount, usage_limit, usage_count,
             is_active, start_date, end_date, title, description,
             scope_type, target_category, per_user_limit, badge_text,
             created_at, updated_at
      FROM vouchers
    `;
    const conditions: string[] = [
      "LOWER(COALESCE(voucher_type, 'platform')) IN ('platform', 'discount')",
    ];
    const params: any[] = [];

    if (!includeArchived) {
      conditions.push(`id NOT IN (${LEGACY_ARCHIVED_VOUCHER_IDS.map(() => '?').join(',')})`);
      params.push(...LEGACY_ARCHIVED_VOUCHER_IDS);
    }

    if (activeOnly) {
      conditions.push('is_active = 1');
    }

    if (voucherType && voucherType !== 'all' && ['platform', 'discount'].includes(voucherType.toLowerCase())) {
      conditions.push('voucher_type = ?');
      params.push(voucherType);
    }

    query += ` WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC`;

    const { results } = await env.DB.prepare(query).bind(...params).all<any>();
    const platformVouchers = results || [];

    let shopVouchers: any[] = [];
    let policy: any = undefined;
    if (includeShopVouchers) {
      policy = await getVoucherPolicy(env.DB);
      let shopSql = `
        SELECT sv.id, sv.seller_id, sv.code, sv.title, sv.description,
               sv.discount_type, sv.discount_value, sv.max_discount_core,
               sv.min_order_core, sv.usage_limit, sv.used_count,
               sv.per_user_limit, sv.min_qty, sv.first_shop_order_only,
               sv.scope_mode, sv.target_product_ids_json, sv.target_shop_category,
               sv.is_featured_on_mall, sv.starts_at, sv.expires_at,
               sv.created_at, s.name AS seller_name, s.slug AS seller_slug,
               s.avatar_url AS seller_avatar_url
        FROM seller_vouchers sv
        INNER JOIN sellers s ON s.id = sv.seller_id
        WHERE sv.admin_status = 'APPROVED'
          AND sv.is_active = 1
          AND COALESCE(sv.is_public, 1) = 1
          AND sv.used_count < sv.usage_limit
          AND (sv.starts_at IS NULL OR sv.starts_at = '' OR datetime(sv.starts_at) <= datetime('now'))
          AND (sv.expires_at IS NULL OR sv.expires_at = '' OR datetime(sv.expires_at) > datetime('now'))
          AND s.status IN ('ACTIVE', 'TRIAL')
          AND (s.deleted_at IS NULL OR s.deleted_at = '')
      `;
      const shopBinds: any[] = [];
      if (filterSellerId) {
        shopSql += ` AND sv.seller_id = ?`;
        shopBinds.push(filterSellerId);
      }
      shopSql += ` ORDER BY COALESCE(sv.is_featured_on_mall, 0) DESC, sv.created_at DESC LIMIT 80`;
      const shopRes = await env.DB.prepare(shopSql).bind(...shopBinds).all<any>().catch(() => ({ results: [] }));
      shopVouchers = shopRes?.results || [];
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: platformVouchers,
        ...(includeShopVouchers ? { platform_vouchers: platformVouchers, shop_vouchers: shopVouchers, policy } : {}),
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Cache-Control':
            isAdminRoute || isAdminAuthorized
              ? 'no-store, no-cache, must-revalidate, max-age=0'
              : 'public, max-age=30, s-maxage=60, stale-while-revalidate=120',
        },
      }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading platform vouchers.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/vouchers
 * Create a new Platform Voucher (stored directly in Cloudflare D1).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const adminCheck = await verifyAdminAuth(request, env, 'VOUCHERS_MANAGE');
    let isAuthorized = adminCheck.authorized;
    if (!isAuthorized) {
      const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'VOUCHERS_FULL');
      if (aiCheck.authorized) isAuthorized = true;
    }

    if (!isAuthorized) {
      return new Response(
        JSON.stringify({ success: false, message: 'Access denied (VOUCHERS_FULL permission required).' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const rawType = String(body.voucher_type || 'platform').toLowerCase().trim();
    if (!['platform', 'discount'].includes(rawType)) {
      return new Response(
        JSON.stringify({ success: false, message: 'Only Platform Vouchers (platform/discount) are supported.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanCode = String(body.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .trim();
    const discountValue = Math.round(Number(body.discount_value) || 0);
    if (cleanCode.length < 2 || cleanCode.length > 32 || discountValue <= 0) {
      return new Response(
        JSON.stringify({ success: false, message: 'Voucher code (2–32 characters) and discount value (> 0) are required.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const discountType = String(body.discount_type || 'fixed').toLowerCase() === 'percent' ? 'percent' : 'fixed';
    if (discountType === 'percent' && discountValue > 90) {
      return new Response(
        JSON.stringify({ success: false, message: 'Maximum percentage discount is 90%.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const dup = await env.DB
      .prepare('SELECT id FROM vouchers WHERE UPPER(TRIM(code)) = ? LIMIT 1')
      .bind(cleanCode)
      .first<any>();
    if (dup) {
      return new Response(
        JSON.stringify({ success: false, message: `Voucher code "${cleanCode}" already exists.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const id = `vc_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
    const minOrderAmount = Math.max(0, Math.round(Number(body.min_order_amount) || 0));
    const maxDiscountAmount =
      body.max_discount_amount !== undefined && body.max_discount_amount !== null && body.max_discount_amount !== ''
        ? Math.max(1, Math.round(Number(body.max_discount_amount) || 0))
        : null;
    const usageLimit = Math.max(1, Math.min(1000000, Math.round(Number(body.usage_limit) || 1000)));
    const perUserLimit = Math.max(1, Math.min(100, Math.round(Number(body.per_user_limit) || 1)));
    const isActive = body.is_active === false || body.is_active === 0 ? 0 : 1;
    const scopeTypeRaw = String(body.scope_type || 'digital_only').toLowerCase();
    const scopeType = ['all', 'digital_only', 'physical_only', 'category'].includes(scopeTypeRaw) ? scopeTypeRaw : 'digital_only';
    const title = body.title ? String(body.title).trim().slice(0, 120) : null;
    const description = body.description ? String(body.description).trim().slice(0, 300) : null;
    const targetCategory = body.target_category ? String(body.target_category).trim().slice(0, 80) : null;
    const badgeText = body.badge_text ? String(body.badge_text).trim().slice(0, 40) : null;
    const startDate = body.start_date ? String(body.start_date).trim() : null;
    const endDate = body.end_date ? String(body.end_date).trim() : null;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO vouchers (
        id, code, voucher_type, discount_type, discount_value,
        min_order_amount, max_discount_amount, usage_limit, usage_count,
        is_active, start_date, end_date, title, description,
        scope_type, target_category, per_user_limit, badge_text,
        created_at, updated_at
      ) VALUES (?, ?, 'platform', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      cleanCode,
      discountType,
      discountValue,
      minOrderAmount,
      maxDiscountAmount,
      usageLimit,
      isActive,
      startDate,
      endDate,
      title,
      description,
      scopeType,
      targetCategory,
      perUserLimit,
      badgeText,
      nowIso,
      nowIso
    ).run();

    const created = await env.DB.prepare('SELECT * FROM vouchers WHERE id = ? LIMIT 1').bind(id).first<any>();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Platform voucher created successfully!',
        data: created || { id, code: cleanCode },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error creating platform voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
