import { verifyMemberAuth } from '../../../../services/mission_service';
import { enforceUserApiPaymentGuard } from '../../../../services/user_ai_api_service';
import { checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import { hasOrderGatewayPayeeColumn } from '../../../../services/seller_gateway_shared';
import {
  SellerSepayConfigError,
  SellerSepayConfigRow,
  decryptSellerSepayToken,
  ensureSellerSepaySchema,
  fetchSepayRecentTransactions,
  settleDirectSepayTransfer,
} from '../../../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/seller-orders/multi/:id/verify-sepay
 * Đối soát dự phòng qua SePay API Token của chủ shop (nếu chủ shop có lưu API Token)
 * khi người mua bấm "Tôi đã chuyển khoản — Kiểm tra ngay" mà Webhook bị trễ mạng.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const orderId = String(params?.id || '').trim();

  try {
    await ensureSellerSepaySchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const depositGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_deposit',
      endpoint: '/api/seller-orders/multi/verify-sepay',
    });
    if (!depositGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: depositGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: depositGuard.error,
        }),
        { status: depositGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const parentOrder = await env.DB.prepare(
      'SELECT * FROM seller_parent_orders WHERE (id = ? OR parent_order_code = ?) AND deleted_at IS NULL LIMIT 1'
    )
      .bind(orderId, orderId)
      .first<any>();

    if (!parentOrder) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.buyer_member_id !== auth.member.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Bạn không có quyền kiểm tra đơn hàng này.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_PAYMENT_IN_PROGRESS',
          error: 'Đơn hàng đang được xử lý thanh toán bằng Ví Core, vui lòng đợi hoàn tất trước khi kiểm tra kênh SePay.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.platform_voucher_code || Number(parentOrder.platform_discount_core || 0) > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PLATFORM_VOUCHER_CORE_ONLY',
          error: 'Đơn hàng có áp dụng Mã Giảm Giá Sàn chỉ được thanh toán bằng Ví Core, không hỗ trợ đối soát SePay trực tiếp.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const hasPayeeCol = await hasOrderGatewayPayeeColumn(env.DB);
    const payeeSelectExpr = hasPayeeCol ? 'COALESCE(gateway_payee_seller_id, seller_id)' : 'seller_id';
    const pendingRes = await env.DB.prepare(`
      SELECT DISTINCT ${payeeSelectExpr} AS payee_seller_id, shop_qr_group_code, order_code
      FROM seller_orders
      WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
    `)
      .bind(parentOrder.id)
      .all<{ payee_seller_id: string; shop_qr_group_code: string | null; order_code: string }>();

    const pendingRows = pendingRes?.results || [];
    if (pendingRows.length === 0) {
      const parentStatus = String(parentOrder.status || '').toUpperCase();
      if (parentStatus === 'EXPIRED' || parentStatus === 'CANCELLED') {
        return new Response(
          JSON.stringify({
            success: false,
            matched: false,
            code: 'ORDER_EXPIRED',
            error: 'Đơn hàng đã hết hạn hoặc bị hủy, không thể xác nhận thanh toán.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (parentStatus === 'PAID' || parentStatus === 'COMPLETED') {
        return new Response(
          JSON.stringify({ success: true, matched: true, message: 'Đơn hàng đã được xác nhận thanh toán.' }),
          { status: 200, headers: { ...CORS_HEADERS, 'X-Epoch-Skip': '1' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          matched: false,
          code: 'NO_PENDING_ORDERS',
          error: `Đơn hàng đang ở trạng thái ${parentStatus || 'UNKNOWN'} và không còn mục chờ thanh toán.`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const bySeller = new Map<string, string[]>();
    for (const r of pendingRows) {
      const payeeSellerId = String(r.payee_seller_id || '').trim();
      if (!payeeSellerId) continue;
      const list = bySeller.get(payeeSellerId) || [];
      if (r.shop_qr_group_code) list.push(r.shop_qr_group_code.toUpperCase());
      if (r.order_code) list.push(r.order_code.toUpperCase());
      bySeller.set(payeeSellerId, list);
    }

    let settledAny = false;
    let newlySettledAny = false;
    let anyStockDepleted = false;
    let waitingForCode = false;
    let checkedSellers = 0;
    const details: any[] = [];

    for (const [payeeSellerId, codes] of bySeller.entries()) {
      const cfg = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(payeeSellerId)
        .first<SellerSepayConfigRow>();
      if (!cfg || Number(cfg.is_enabled) !== 1 || !cfg.api_token_encrypted || Number(cfg.admin_locked) === 1) {
        continue;
      }
      checkedSellers++;
      let plainToken = '';
      try {
        plainToken = await decryptSellerSepayToken(cfg.api_token_encrypted, env.MARKETPLACE_CODE_KEY);
      } catch (e) {
        if (e instanceof SellerSepayConfigError) continue;
        continue;
      }
      const txRes = await fetchSepayRecentTransactions(plainToken, cfg.account_number, 20);
      if (!txRes.success) continue;

      const compactCodes = codes.map((c) => c.replace(/[^A-Z0-9]/g, ''));
      for (const tx of txRes.transactions) {
        if (tx.transferType !== 'in' || tx.transferAmount <= 0 || !tx.id) continue;
        const txContentCompact = tx.content.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const isMatch = compactCodes.some((cc) => cc && txContentCompact.includes(cc));
        if (!isMatch) continue;

        const settle = await settleDirectSepayTransfer(env.DB, env, cfg, {
          sellerId: payeeSellerId,
          sepayTxId: tx.id,
          gateway: tx.gateway,
          accountNumber: tx.accountNumber,
          amount: tx.transferAmount,
          content: tx.content,
          source: 'api_poll',
          skipEpochBump: true,
        });
        details.push(settle);
        const newlySettled = settle.status === 'COMPLETED' || settle.status === 'PENDING_MANUAL_CODE';
        if (newlySettled) {
          newlySettledAny = true;
          if (settle.stockDepleted) anyStockDepleted = true;
        }
        if (settle.status === 'PENDING_MANUAL_CODE') waitingForCode = true;
        if (newlySettled || settle.status === 'DUPLICATE_IDEMPOTENT') {
          settledAny = true;
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        matched: settledAny,
        checked_sellers: checkedSellers,
        message: waitingForCode
          ? 'Đã xác nhận chuyển khoản. Đơn hàng đang chờ giao mã.'
          : settledAny
          ? 'Đã tìm thấy giao dịch chuyển khoản và hoàn tất giao đơn!'
          : checkedSellers === 0
            ? 'Hệ thống đang tự động lắng nghe Webhook từ SePay (chủ shop chưa bật API Token đối soát chủ động).'
            : 'Chưa thấy giao dịch chuyển khoản mới khớp mã đơn trong lịch sử SePay. Vui lòng chờ thêm vài giây rồi thử lại.',
        details,
      }),
      {
        status: 200,
        headers: newlySettledAny
          ? { ...CORS_HEADERS, 'X-Stock-Depleted': anyStockDepleted ? '1' : '0' }
          : { ...CORS_HEADERS, 'X-Epoch-Skip': '1' },
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi kiểm tra thanh toán SePay.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
