import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';
import { ensureSchemaUpgrades } from '../../services/d1_service';
import { LEGACY_ARCHIVED_VOUCHER_IDS } from '../../services/voucher_helper';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/vouchers
 * Lấy danh sách Mã Giảm Giá Sàn (Digital-First) — loại bỏ hoàn toàn mã vận chuyển cũ.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const voucherType = url.searchParams.get('type') || '';
    const activeOnly = url.searchParams.get('active_only') !== 'false';
    const includeArchived = url.searchParams.get('include_archived') === 'true';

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

    return new Response(
      JSON.stringify({ success: true, data: results || [] }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tải danh sách mã giảm giá sàn.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/vouchers
 * Thêm mới Mã Giảm Giá Sàn (lưu thẳng Cloudflare D1).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const adminCheck = await verifyAdminAuth(request, env);
    let isAuthorized = adminCheck.authorized;
    if (!isAuthorized) {
      const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'VOUCHERS_FULL');
      if (aiCheck.authorized) isAuthorized = true;
    }

    if (!isAuthorized) {
      return new Response(
        JSON.stringify({ success: false, message: 'Quyền truy cập bị từ chối (yêu cầu quyền VOUCHERS_FULL).' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const rawType = String(body.voucher_type || 'platform').toLowerCase().trim();
    if (!['platform', 'discount'].includes(rawType)) {
      return new Response(
        JSON.stringify({ success: false, message: 'Hệ thống chỉ hỗ trợ Mã Giảm Giá Sàn (platform/discount).' }),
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
        JSON.stringify({ success: false, message: 'Mã giảm giá (2–32 ký tự) và giá trị giảm (> 0) là bắt buộc.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const discountType = String(body.discount_type || 'fixed').toLowerCase() === 'percent' ? 'percent' : 'fixed';
    if (discountType === 'percent' && discountValue > 90) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mức giảm theo % tối đa là 90%.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const dup = await env.DB
      .prepare('SELECT id FROM vouchers WHERE UPPER(TRIM(code)) = ? LIMIT 1')
      .bind(cleanCode)
      .first<any>();
    if (dup) {
      return new Response(
        JSON.stringify({ success: false, message: `Mã "${cleanCode}" đã tồn tại trên hệ thống.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const id = `vc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
        message: 'Tạo mã giảm giá sàn thành công!',
        data: created || { id, code: cleanCode },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tạo mã giảm giá sàn.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
