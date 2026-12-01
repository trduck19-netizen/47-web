import { CORS_HEADERS, Env } from '../../services/mission_service';
import { ensureSchemaUpgrades } from '../../services/d1_service';
import { validatePlatformVoucher } from '../../services/voucher_helper';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/vouchers/verify
 * Kiểm tra tính hợp lệ của Mã Giảm Giá Sàn (tối ưu sản phẩm số) trên GIÁ GỐC TRƯỚC GIẢM.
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

    const body: any = await request.json().catch(() => ({}));
    const { code, order_amount = 0, is_physical = false, product_category, member_id } = body;

    if (!code || typeof code !== 'string') {
      return new Response(
        JSON.stringify({ success: false, message: 'Vui lòng cung cấp mã giảm giá cần kiểm tra.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const result = await validatePlatformVoucher(env.DB, {
      code,
      memberId: member_id ? String(member_id) : null,
      grossAmountCore: Number(order_amount) || 0,
      isPhysical: Boolean(is_physical),
      productCategory: product_category ? String(product_category) : null,
    });

    if (!result.valid || !result.voucher) {
      return new Response(
        JSON.stringify({
          success: false,
          valid: false,
          message: result.error || 'Mã giảm giá không hợp lệ.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const voucher = result.voucher;
    return new Response(
      JSON.stringify({
        success: true,
        valid: true,
        message: 'Áp dụng mã giảm giá sàn thành công!',
        data: {
          id: voucher.id,
          code: voucher.code,
          title: voucher.title || null,
          voucher_type: voucher.voucher_type || 'platform',
          discount_type: voucher.discount_type,
          discount_value: Number(voucher.discount_value) || 0,
          discount_amount: result.discountCore,
          min_order_amount: Number(voucher.min_order_amount) || 0,
          max_discount_amount: voucher.max_discount_amount,
          scope_type: voucher.scope_type || 'digital_only',
          per_user_limit: Number(voucher.per_user_limit || 1),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi kiểm tra mã giảm giá.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
