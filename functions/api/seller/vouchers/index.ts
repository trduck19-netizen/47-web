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
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const [res, productsRes, policy] = await Promise.all([
      env.DB
        .prepare(`
          SELECT id, seller_id, code, title, description, discount_type, discount_value,
                 max_discount_core, min_order_core, usage_limit, used_count,
                 per_user_limit, min_qty, first_shop_order_only,
                 scope_mode, target_product_ids_json, target_shop_category, is_public,
                 starts_at, expires_at, is_active, admin_status, admin_note,
                 reviewed_at, is_featured_on_mall, created_at, updated_at
          FROM seller_vouchers
          WHERE seller_id = ?
          ORDER BY created_at DESC
        `)
        .bind(sellerId)
        .all<any>(),
      env.DB
        .prepare(`
          SELECT id, name, price_core, shop_category, status
          FROM seller_products
          WHERE seller_id = ? AND deleted_at IS NULL
          ORDER BY created_at DESC
          LIMIT 200
        `)
        .bind(sellerId)
        .all<any>()
        .catch(() => ({ results: [] })),
      getVoucherPolicy(env.DB),
    ]);

    const vouchers = res.results || [];
    return new Response(
      JSON.stringify({
        success: true,
        vouchers,
        products: productsRes?.results || [],
        policy,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải danh sách mã giảm giá gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Không có quyền quản lý mã giảm giá gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = storeAuth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const policy = await getVoucherPolicy(env.DB);

    const activeCountRow = await env.DB
      .prepare(`
        SELECT COUNT(*) AS cnt FROM seller_vouchers
        WHERE seller_id = ? AND UPPER(COALESCE(admin_status, 'PENDING')) IN ('PENDING', 'APPROVED') AND is_active = 1
      `)
      .bind(sellerId)
      .first<{ cnt?: number }>();

    if (Number(activeCountRow?.cnt || 0) >= policy.max_active_per_shop) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Gian hàng đã đạt giới hạn tối đa ${policy.max_active_per_shop} mã đang hoạt động/chờ duyệt.`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanCode = String(body.code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .trim();
    if (cleanCode.length < 3 || cleanCode.length > 24) {
      return new Response(
        JSON.stringify({ success: false, error: 'Mã giảm giá phải từ 3–24 ký tự (A–Z, 0–9, _, -).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const isPublic = body.is_public === false || body.is_public === 0 ? 0 : 1;
    if (isPublic === 0) {
      // Point #7: Kiểm tra quy tắc đặt Mã Ẩn
      const hiddenCheck = validateHiddenVoucherCode(cleanCode, storeAuth.seller.slug);
      if (!hiddenCheck.valid) {
        return new Response(
          JSON.stringify({ success: false, error: hiddenCheck.error }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const cleanTitle = String(body.title || '').trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 90) {
      return new Response(
        JSON.stringify({ success: false, error: 'Tên chương trình giảm giá phải từ 2–90 ký tự.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const discountType = String(body.discount_type || 'FIXED').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FIXED';
    const discountValue = parseInt(body.discount_value, 10);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Mức giảm giá phải lớn hơn 0.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (discountType === 'PERCENT' && discountValue > policy.max_percent_discount) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Mức giảm theo phần trăm tối đa theo chính sách sàn là ${policy.max_percent_discount}%.`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const maxDiscountCore =
      body.max_discount_core !== undefined && body.max_discount_core !== null && body.max_discount_core !== ''
        ? Math.max(1, parseInt(body.max_discount_core, 10) || 0)
        : null;
    const minOrderCore = Math.max(0, parseInt(body.min_order_core, 10) || 0);
    const usageLimit = Math.max(1, Math.min(100000, parseInt(body.usage_limit, 10) || 100));
    const perUserLimit = Math.max(1, Math.min(50, parseInt(body.per_user_limit, 10) || 1));
    const minQty = Math.max(1, Math.min(100, parseInt(body.min_qty, 10) || 1));
    const firstShopOrderOnly = body.first_shop_order_only ? 1 : 0;
    const description = body.description ? String(body.description).trim().slice(0, 260) : null;
    const startsAt = body.starts_at ? String(body.starts_at).trim() : null;
    const expiresAt = body.expires_at ? String(body.expires_at).trim() : null;

    if (startsAt && expiresAt && new Date(expiresAt) <= new Date(startsAt)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thời điểm kết thúc phải sau thời điểm bắt đầu.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const scopeRaw = String(body.scope_mode || 'ALL_SHOP').toUpperCase();
    const scopeMode = ['ALL_SHOP', 'SPECIFIC_PRODUCTS', 'SHOP_CATEGORY'].includes(scopeRaw) ? scopeRaw : 'ALL_SHOP';
    let targetProductIdsJson: string | null = null;
    if (scopeMode === 'SPECIFIC_PRODUCTS' && Array.isArray(body.target_product_ids)) {
      const cleanIds = body.target_product_ids.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 50);
      if (cleanIds.length === 0) {
        return new Response(
          JSON.stringify({ success: false, error: 'Vui lòng chọn ít nhất 1 sản phẩm khi đặt phạm vi theo sản phẩm.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      targetProductIdsJson = JSON.stringify(cleanIds);
    }
    const targetShopCategory =
      scopeMode === 'SHOP_CATEGORY' && body.target_shop_category
        ? String(body.target_shop_category).trim().slice(0, 80)
        : null;
    if (scopeMode === 'SHOP_CATEGORY' && !targetShopCategory) {
      return new Response(
        JSON.stringify({ success: false, error: 'Vui lòng chọn danh mục shop áp dụng.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const dup = await env.DB
      .prepare('SELECT id FROM seller_vouchers WHERE seller_id = ? AND code = ? LIMIT 1')
      .bind(sellerId, cleanCode)
      .first<any>();
    if (dup) {
      return new Response(
        JSON.stringify({ success: false, error: `Mã "${cleanCode}" đã tồn tại trong gian hàng của bạn.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const voucherId = `svch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    // BẮT BUỘC: Mọi mã Shop mới tạo luôn khởi tạo ở trạng thái PENDING chờ Admin phê duyệt
    await env.DB
      .prepare(`
        INSERT INTO seller_vouchers (
          id, seller_id, code, title, description, discount_type, discount_value,
          max_discount_core, min_order_core, usage_limit, used_count,
          per_user_limit, min_qty, first_shop_order_only,
          scope_mode, target_product_ids_json, target_shop_category, is_public,
          starts_at, expires_at, is_active, admin_status, is_featured_on_mall,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'PENDING', 0, ?, ?)
      `)
      .bind(
        voucherId,
        sellerId,
        cleanCode,
        cleanTitle,
        description,
        discountType,
        discountValue,
        maxDiscountCore,
        minOrderCore,
        usageLimit,
        perUserLimit,
        minQty,
        firstShopOrderOnly,
        scopeMode,
        targetProductIdsJson,
        targetShopCategory,
        isPublic,
        startsAt,
        expiresAt,
        nowIso,
        nowIso
      )
      .run();

    await bumpCatalogEpoch(env.DB).catch(() => {});
    const created = await env.DB.prepare('SELECT * FROM seller_vouchers WHERE id = ? LIMIT 1').bind(voucherId).first<any>();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã tạo mã giảm giá — đang chờ Admin phê duyệt trước khi hiển thị cho khách.',
        voucher: created || {
          id: voucherId,
          seller_id: sellerId,
          code: cleanCode,
          title: cleanTitle,
          admin_status: 'PENDING',
          is_active: 1,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tạo mã giảm giá gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
