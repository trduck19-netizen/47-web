import { CORS_HEADERS, Env } from '../../services/mission_service';
import { authenticateCaller, authenticateAdmin } from '../../services/auth_service';
import { ensureSchemaUpgrades } from '../../services/d1_service';
import { claimPlatformVoucherSlot } from '../../services/voucher_helper';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/vouchers/redeem
 * Ghi nhận trừ lượt dùng Mã Giảm Giá Sàn trong D1 kèm chống race per_user_limit.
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

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    const callerAuth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    const adminAuth = await authenticateAdmin(env.DB, token, env);
    const isAdmin = adminAuth.authenticated;
    const callerMember = callerAuth.member;

    if (!isAdmin && !callerMember) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu đăng nhập để áp dụng mã giảm giá.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { code, order_id, discount_amount = 0 } = body;

    if (!code || typeof code !== 'string') {
      return new Response(
        JSON.stringify({ success: false, message: 'Thiếu mã giảm giá.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanOrderId = String(order_id || '').trim();
    if (!cleanOrderId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Thiếu mã đơn hàng (order_id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanCode = code.trim().toUpperCase();

    let orderOwnerId: string | null = null;
    let canonicalOrderId = cleanOrderId;
    let isOrderPaid = false;

    const directOrder = await env.DB.prepare(
      'SELECT id, member_id, status, payment_status FROM orders WHERE id = ? LIMIT 1'
    ).bind(cleanOrderId).first<any>();

    if (directOrder) {
      orderOwnerId = directOrder.member_id;
      canonicalOrderId = String(directOrder.id);
      const stUpper = String(directOrder.status || '').toUpperCase();
      const payUpper = String(directOrder.payment_status || '').toUpperCase();
      const blockedDirect = new Set(['CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED']);
      const allowedDirect = new Set(['PAID', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED']);
      isOrderPaid =
        !blockedDirect.has(stUpper) &&
        (payUpper === 'PAID' || payUpper === 'COMPLETED' || allowedDirect.has(stUpper));
    } else {
      const parentOrder = await env.DB.prepare(
        'SELECT id, buyer_member_id, status FROM seller_parent_orders WHERE (id = ? OR parent_order_code = ?) LIMIT 1'
      ).bind(cleanOrderId, cleanOrderId).first<any>();

      if (parentOrder) {
        orderOwnerId = parentOrder.buyer_member_id;
        canonicalOrderId = String(parentOrder.id);
        const stUpper = String(parentOrder.status || '').toUpperCase();
        isOrderPaid = ['PAID', 'PARTIALLY_PAID', 'COMPLETED', 'PROCESSING', 'DELIVERED'].includes(stUpper);
      } else {
        const sellerChild = await env.DB.prepare(
          'SELECT id, parent_order_id, buyer_member_id, status FROM seller_orders WHERE (id = ? OR order_code = ?) LIMIT 1'
        ).bind(cleanOrderId, cleanOrderId).first<any>();
        if (sellerChild) {
          orderOwnerId = sellerChild.buyer_member_id;
          canonicalOrderId = String(sellerChild.parent_order_id || sellerChild.id);
          const stUpper = String(sellerChild.status || '').toUpperCase();
          isOrderPaid = ['PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED'].includes(stUpper);
        }
      }
    }

    if (!orderOwnerId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Không tìm thấy đơn hàng tương ứng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (!isOrderPaid) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_NOT_PAID',
          message: 'Chỉ có thể ghi nhận mã giảm giá cho đơn hàng đã thanh toán hợp lệ.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!isAdmin && callerMember.id !== orderOwnerId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Bạn không có quyền áp dụng mã cho đơn hàng của người khác.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const targetVoucher = await env.DB.prepare(`
      SELECT id, code, is_active, usage_count, usage_limit, start_date, end_date, voucher_type, per_user_limit
      FROM vouchers
      WHERE UPPER(TRIM(code)) = ?
        AND LOWER(COALESCE(voucher_type, 'platform')) IN ('platform', 'discount')
      LIMIT 1
    `).bind(cleanCode).first<any>();

    if (!targetVoucher) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mã giảm giá không tồn tại trên hệ thống.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (!targetVoucher.is_active) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mã giảm giá đang bị tạm khóa hoặc không còn hoạt động.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const now = new Date();
    if (targetVoucher.start_date && new Date(targetVoucher.start_date) > now) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mã giảm giá chưa đến thời gian áp dụng.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (targetVoucher.end_date && new Date(targetVoucher.end_date) < now) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mã giảm giá đã hết hạn sử dụng.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const claimRes = await claimPlatformVoucherSlot(env.DB, {
      voucherId: targetVoucher.id,
      code: cleanCode,
      orderId: canonicalOrderId,
      memberId: callerMember ? callerMember.id : orderOwnerId,
      discountAmount: Number(discount_amount) || 0,
      perUserLimit: Number(targetVoucher.per_user_limit || 1),
    });

    if (!claimRes.ok) {
      return new Response(
        JSON.stringify({ success: false, message: claimRes.error || 'Không thể áp dụng mã giảm giá.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        already_redeemed: Boolean(claimRes.alreadyRedeemed),
        message: claimRes.alreadyRedeemed
          ? 'Mã giảm giá đã được áp dụng cho đơn hàng này.'
          : `Đã ghi nhận áp dụng mã ${cleanCode} thành công.`,
        data: {
          code: cleanCode,
          usage_count: claimRes.usageCount || Number(targetVoucher.usage_count || 0) + 1,
          usage_limit: Number(targetVoucher.usage_limit || 1000),
          order_id: canonicalOrderId,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi ghi nhận sử dụng mã.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
