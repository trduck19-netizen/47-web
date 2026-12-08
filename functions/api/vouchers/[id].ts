import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';
import { ensureSchemaUpgrades } from '../../services/d1_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/vouchers/:id
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const isAdminRoute = url.pathname.startsWith('/api/admin/');
    let isAdminAuthorized = false;
    const hasCreds = Boolean(
      (request.headers.get('Authorization') || '').trim() ||
        (request.headers.get('X-Api-Key') || '').trim() ||
        (request.headers.get('X-Admin-Key') || '').trim() ||
        (request.headers.get('X-Sync-Key') || '').trim()
    );
    if (isAdminRoute || hasCreds) {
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
            message: adminCheck.error || 'Yêu cầu quyền Quản trị viên (VOUCHERS_MANAGE).',
          }),
          { status, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
        );
      }
    }

    const row = await env.DB.prepare(
      `SELECT id, code, voucher_type, discount_type, discount_value,
              min_order_amount, max_discount_amount, usage_limit, usage_count,
              is_active, start_date, end_date, title, description,
              scope_type, target_category, per_user_limit, badge_text,
              created_at, updated_at
       FROM vouchers WHERE id = ? OR UPPER(code) = UPPER(?) LIMIT 1`
    ).bind(id, id).first<any>();

    if (!row || (!isAdminAuthorized && Number(row.is_active) !== 1)) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không tìm thấy mã giảm giá' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    return new Response(JSON.stringify({ success: true, voucher: row }), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': isAdminAuthorized ? 'no-store' : 'public, max-age=30, s-maxage=60',
      },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Lỗi truy vấn mã giảm giá' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/vouchers/:id
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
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
        JSON.stringify({ success: false, message: 'Quyền truy cập bị từ chối.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const existing = await env.DB.prepare('SELECT * FROM vouchers WHERE id = ? LIMIT 1').bind(id).first<any>();
    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không tìm thấy mã giảm giá để cập nhật.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const updates: string[] = [];
    const bindParams: any[] = [];

    if (body.code !== undefined) {
      const nextCode = String(body.code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
      if (nextCode.length >= 2 && nextCode !== existing.code) {
        const dup = await env.DB.prepare('SELECT id FROM vouchers WHERE UPPER(TRIM(code)) = ? AND id != ? LIMIT 1')
          .bind(nextCode, id)
          .first<any>();
        if (dup) {
          return new Response(
            JSON.stringify({ success: false, message: `Mã "${nextCode}" đã tồn tại.` }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        updates.push('code = ?');
        bindParams.push(nextCode);
      }
    }
    if (body.discount_type !== undefined) {
      const dt = String(body.discount_type).toLowerCase() === 'percent' ? 'percent' : 'fixed';
      updates.push('discount_type = ?');
      bindParams.push(dt);
    }
    if (body.discount_value !== undefined) {
      updates.push('discount_value = ?');
      bindParams.push(Math.max(1, Math.round(Number(body.discount_value) || 0)));
    }
    if (body.min_order_amount !== undefined) {
      updates.push('min_order_amount = ?');
      bindParams.push(Math.max(0, Math.round(Number(body.min_order_amount) || 0)));
    }
    if (body.max_discount_amount !== undefined) {
      updates.push('max_discount_amount = ?');
      bindParams.push(
        body.max_discount_amount === null || body.max_discount_amount === ''
          ? null
          : Math.max(1, Math.round(Number(body.max_discount_amount) || 0))
      );
    }
    if (body.usage_limit !== undefined) {
      updates.push('usage_limit = ?');
      bindParams.push(Math.max(Number(existing.usage_count || 0), Math.round(Number(body.usage_limit) || 1)));
    }
    if (body.per_user_limit !== undefined) {
      updates.push('per_user_limit = ?');
      bindParams.push(Math.max(1, Math.min(100, Math.round(Number(body.per_user_limit) || 1))));
    }
    if (body.is_active !== undefined) {
      updates.push('is_active = ?');
      bindParams.push(body.is_active ? 1 : 0);
    }
    if (body.start_date !== undefined) {
      updates.push('start_date = ?');
      bindParams.push(body.start_date ? String(body.start_date).trim() : null);
    }
    if (body.end_date !== undefined) {
      updates.push('end_date = ?');
      bindParams.push(body.end_date ? String(body.end_date).trim() : null);
    }
    if (body.title !== undefined) {
      updates.push('title = ?');
      bindParams.push(body.title ? String(body.title).trim().slice(0, 120) : null);
    }
    if (body.description !== undefined) {
      updates.push('description = ?');
      bindParams.push(body.description ? String(body.description).trim().slice(0, 300) : null);
    }
    if (body.scope_type !== undefined) {
      const st = String(body.scope_type).toLowerCase();
      updates.push('scope_type = ?');
      bindParams.push(['all', 'digital_only', 'physical_only', 'category'].includes(st) ? st : 'digital_only');
    }
    if (body.target_category !== undefined) {
      updates.push('target_category = ?');
      bindParams.push(body.target_category ? String(body.target_category).trim().slice(0, 80) : null);
    }
    if (body.badge_text !== undefined) {
      updates.push('badge_text = ?');
      bindParams.push(body.badge_text ? String(body.badge_text).trim().slice(0, 40) : null);
    }

    if (updates.length === 0) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không có dữ liệu thay đổi.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    updates.push('updated_at = ?');
    bindParams.push(new Date().toISOString());
    bindParams.push(id);

    await env.DB.prepare(`UPDATE vouchers SET ${updates.join(', ')} WHERE id = ?`).bind(...bindParams).run();
    const updated = await env.DB.prepare('SELECT * FROM vouchers WHERE id = ? LIMIT 1').bind(id).first<any>();

    return new Response(
      JSON.stringify({ success: true, message: 'Cập nhật mã giảm giá sàn thành công!', data: updated }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi cập nhật mã giảm giá.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/vouchers/:id
 * Point #2: Chỉ xóa cứng nếu không còn tham chiếu lịch sử; nếu đã có đơn tham chiếu thì khóa mềm (is_active = 0).
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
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
        JSON.stringify({ success: false, message: 'Quyền truy cập bị từ chối.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const row = await env.DB.prepare('SELECT id, code FROM vouchers WHERE id = ? LIMIT 1').bind(id).first<any>();
    if (!row) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không tìm thấy mã giảm giá.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const [ordRef, redRef, ledRef] = await Promise.all([
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM orders WHERE UPPER(COALESCE(voucher_code, \'\')) = UPPER(?)').bind(row.code).first<any>().catch(() => ({ cnt: 0 })),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM voucher_redemptions WHERE voucher_id = ? OR UPPER(code) = UPPER(?)').bind(id, row.code).first<any>().catch(() => ({ cnt: 0 })),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM platform_voucher_ledger WHERE voucher_id = ? OR UPPER(voucher_code) = UPPER(?)').bind(id, row.code).first<any>().catch(() => ({ cnt: 0 })),
    ]);

    const refTotal = Number(ordRef?.cnt || 0) + Number(redRef?.cnt || 0) + Number(ledRef?.cnt || 0);
    if (refTotal > 0) {
      await env.DB.prepare('UPDATE vouchers SET is_active = 0, updated_at = ? WHERE id = ?')
        .bind(new Date().toISOString(), id)
        .run();
      return new Response(
        JSON.stringify({
          success: true,
          softDeleted: true,
          message: 'Đã khóa vĩnh viễn mã giảm giá (giữ lại lịch sử đơn hàng đối soát).',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM vouchers WHERE id = ?').bind(id).run();
    return new Response(
      JSON.stringify({ success: true, softDeleted: false, message: 'Đã xóa mã giảm giá sàn.' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi xóa mã giảm giá.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
