import { verifyMemberAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { decryptCode, checkAndFreezeBatchIfHighErrorRate } from '../../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { enforceUserApiPaymentGuard } from '../../../../services/user_ai_api_service';
import { reverseOrderSponsoredAttribution, logSponsoredRoasSyncError } from '../../../../services/sponsored_slots_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST: Người bán giải quyết khiếu nại đơn báo lỗi (§6.3, §5.2)
// Hỗ trợ 2 phương án: Đổi mã mới (REPLACE_CODE) hoặc Hoàn lại Core (REFUND_CORE)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API hợp lệ.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const orderId = params.id as string;
    const sellerId = storeAuth.seller.id;
    const memberId = storeAuth.memberId || storeAuth.seller.owner_member_id;
    const body = (await request.json().catch(() => ({}))) as any;
    const { resolution_type, note } = body;

    if (resolution_type !== 'REPLACE_CODE' && resolution_type !== 'REFUND_CORE') {
      return new Response(
        JSON.stringify({ success: false, error: 'Phương án xử lý không hợp lệ (REPLACE_CODE hoặc REFUND_CORE).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Kiểm tra đơn hàng & quyền người bán
    const order = await env.DB
      .prepare(`
        SELECT so.*, s.owner_member_id, sc.batch_id as original_batch_id
        FROM seller_orders so
        JOIN sellers s ON so.seller_id = s.id
        LEFT JOIN seller_codes sc ON so.code_id = sc.id
        WHERE so.id = ? AND so.seller_id = ?
        LIMIT 1
      `)
      .bind(orderId, sellerId)
      .first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng không tồn tại hoặc bạn không có quyền xử lý.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (order.status !== 'REPORTED') {
      return new Response(
        JSON.stringify({ success: false, error: `Đơn hàng đang ở trạng thái ${order.status}, không phải trạng thái khiếu nại báo lỗi.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();

    if (resolution_type === 'REPLACE_CODE') {
      // 2a. Đổi mã mới: Tìm 1 mã IN_STOCK của sản phẩm đó
      const newCodeRow = await env.DB
        .prepare(`
          SELECT id, code_encrypted FROM seller_codes
          WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
          ORDER BY created_at ASC
          LIMIT 1
        `)
        .bind(order.product_id)
        .first<any>();

      if (!newCodeRow) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Kho đã hết mã để đổi mới. Vui lòng chọn phương án Hoàn Core hoặc nạp thêm mã vào kho trước.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (!env.MARKETPLACE_CODE_KEY || !env.MARKETPLACE_CODE_KEY.trim()) {
        return new Response(
          JSON.stringify({ success: false, error: 'Chưa cấu hình biến môi trường MARKETPLACE_CODE_KEY trên máy chủ.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }

      const plainNewCode = await decryptCode(newCodeRow.code_encrypted, env.MARKETPLACE_CODE_KEY);

      // Cập nhật nguyên tử:
      // - Mã mới -> SOLD, gắn order_id
      // - Đơn hàng -> DELIVERED, cập nhật replacement_code_id, replacement_code
      await env.DB.batch([
        env.DB.prepare(`
          UPDATE seller_codes
          SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
          WHERE id = ? AND status = 'IN_STOCK'
        `).bind(order.id, nowIso, nowIso, newCodeRow.id),
        env.DB.prepare(`
          UPDATE seller_orders
          SET status = 'DELIVERED',
              replacement_code_id = ?,
              replacement_code = ?,
              resolution_type = 'REPLACE_CODE',
              resolution_note = ?,
              resolved_at = ?,
              updated_at = ?
          WHERE id = ?
        `).bind(
          newCodeRow.id,
          plainNewCode,
          note?.trim() || 'Người bán đã đổi mã mới thành công',
          nowIso,
          nowIso,
          order.id
        ),
      ]);

      // Tự động kiểm tra tỷ lệ lỗi lô của mã cũ và đóng băng nếu cần
      if (order.original_batch_id) {
        await checkAndFreezeBatchIfHighErrorRate(env.DB, order.original_batch_id);
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Đã đổi mã mới thành công cho khách hàng.',
          resolution_type: 'REPLACE_CODE',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } else {
      // 2b. Hoàn tiền Core
      const priceCore = Number(order.price_core) || 0;
      const paymentChannelUpper = String(order.payment_channel || '').toUpperCase();
      const isDirectGateway = paymentChannelUpper === 'DIRECT_SEPAY' || paymentChannelUpper === 'DIRECT_MOMO';

      // Personal User API Payment Guard: hoàn tiền Core từ Ví Core chủ shop hoặc Escrow của shop
      const refundGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
        action: isDirectGateway ? 'wallet_pay' : 'seller_withdraw',
        requireAutoApprove: isDirectGateway,
        amountCore: priceCore,
        endpoint: '/api/seller/orders/resolve-report',
      });
      if (!refundGuard.allowed) {
        return new Response(
          JSON.stringify({
            success: false,
            code: refundGuard.code || 'PAYMENT_PERMISSION_DISABLED',
            error: refundGuard.error,
          }),
          { status: refundGuard.status || 403, headers: CORS_HEADERS }
        );
      }

      try {
        if (isDirectGateway) {
          // CHỐNG GIAN LẬN (DIRECT_SEPAY / DIRECT_MOMO): Tiền đơn đã vào cổng riêng chủ shop (pending_balance_core = 0).
          // Chỉ cho phép hoàn Ví Core khi Ví Core thật của Chủ Shop đủ số dư để khấu trừ nguyên tử.
          const deductRes: any = await env.DB.prepare(`
            UPDATE members
            SET balance = balance - ?, updated_at = ?
            WHERE id = ? AND balance >= ?
          `)
            .bind(priceCore, nowIso, order.owner_member_id, priceCore)
            .run();

          const deductedChanges = Number(deductRes?.meta?.changes ?? deductRes?.changes ?? 0);
          if (deductedChanges !== 1) {
            await refundGuard.releaseReservation();
            return new Response(
              JSON.stringify({
                success: false,
                code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
                error: `Đơn thu qua cổng riêng (${paymentChannelUpper}) không có tiền giữ trên Sàn. Ví Core của chủ gian hàng không đủ ${priceCore.toLocaleString('vi-VN')} Core để hoàn tiền cho khách — vui lòng chọn Đổi mã mới (REPLACE_CODE) hoặc nạp thêm Ví Core.`,
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }

          await env.DB.batch([
            env.DB.prepare(`
              UPDATE members
              SET balance = balance + ?, updated_at = ?
              WHERE id = ?
            `).bind(priceCore, nowIso, order.buyer_member_id),
            env.DB.prepare(`
              UPDATE seller_orders
              SET status = 'REFUNDED',
                  resolution_type = 'REFUND_CORE',
                  resolution_note = ?,
                  resolved_at = ?,
                  updated_at = ?
              WHERE id = ?
            `).bind(
              note?.trim() || `Chủ gian hàng đã hoàn Core trực tiếp từ Ví Core của shop (đơn ${paymentChannelUpper})`,
              nowIso,
              nowIso,
              order.id
            ),
          ]);
        } else {
          // Đơn qua Ví Sàn / Escrow truyền thống: Trừ pending_balance_core của shop, hoàn ví Core cho khách
          await env.DB.batch([
            env.DB.prepare(`
              UPDATE sellers
              SET pending_balance_core = MAX(0, pending_balance_core - ?), updated_at = ?
              WHERE id = ?
            `).bind(priceCore, nowIso, order.seller_id),

            env.DB.prepare(`
              UPDATE members
              SET balance = balance + ?, updated_at = ?
              WHERE id = ?
            `).bind(priceCore, nowIso, order.buyer_member_id),

            env.DB.prepare(`
              UPDATE seller_orders
              SET status = 'REFUNDED',
                  resolution_type = 'REFUND_CORE',
                  resolution_note = ?,
                  resolved_at = ?,
                  updated_at = ?
              WHERE id = ?
            `).bind(
              note?.trim() || 'Người bán đã hoàn lại số dư Core cho khách',
              nowIso,
              nowIso,
              order.id
            ),
          ]);
        }
      } catch (refundErr) {
        await refundGuard.releaseReservation();
        throw refundErr;
      }

      // Đảo ngược ghi nhận doanh thu ROAS nếu đơn này từng được quy nguồn cho chiến dịch tài trợ
      await reverseOrderSponsoredAttribution(env.DB, String(order.id)).catch((err) =>
        logSponsoredRoasSyncError(env.DB, { operation: 'reverse', source: 'seller_resolve_report', orderId: String(order.id) }, err)
      );

      // Tự động kiểm tra tỷ lệ lỗi lô của mã cũ và đóng băng nếu cần
      if (order.original_batch_id) {
        await checkAndFreezeBatchIfHighErrorRate(env.DB, order.original_batch_id);
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: `Đã hoàn lại ${priceCore} Core thành công cho người mua.`,
          resolution_type: 'REFUND_CORE',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
