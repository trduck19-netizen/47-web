import { ensureMarketplaceSchema } from '../../../../services/d1_service';
import { assertPlatformWalletEnabled, decryptCode, checkAndFreezeBatchIfHighErrorRate } from '../../../../services/marketplace_service';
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

      // Cập nhật nguyên tử có guard chống race:
      // - Mã mới phải còn IN_STOCK & đơn phải đang REPORTED
      // - Mã mới -> SOLD, gắn order_id
      // - Đơn hàng -> DELIVERED, cập nhật replacement_code_id, replacement_code
      // - Đóng toàn bộ khiếu nại đang mở của đơn
      try {
        await env.DB.batch([
          env.DB.prepare(`
            SELECT CASE
              WHEN EXISTS (SELECT 1 FROM seller_codes WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL)
               AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'REPORTED')
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `).bind(newCodeRow.id, order.id),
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
            WHERE id = ? AND status = 'REPORTED'
          `).bind(
            newCodeRow.id,
            plainNewCode,
            note?.trim() || 'Người bán đã đổi mã mới thành công',
            nowIso,
            nowIso,
            order.id
          ),
          env.DB.prepare(`
            UPDATE seller_disputes
            SET status = 'RESOLVED_REPLACED',
                seller_replacement_code = ?,
                resolved_by = ?,
                resolution_note = ?,
                updated_at = ?
            WHERE order_id = ?
              AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
          `).bind(
            plainNewCode,
            memberId || storeAuth.seller.owner_member_id || 'seller',
            note?.trim() || 'Người bán đã đổi mã mới thành công',
            nowIso,
            order.id
          ),
        ]);
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'REPLACE_CODE_CONFLICT',
            error: 'Mã đổi mới hoặc trạng thái đơn hàng đã thay đổi đồng thời. Vui lòng thử lại.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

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
      // 2b. Hoàn tiền Core — CHỈ Chủ gian hàng (OWNER / FULL key) mới được phép hoàn Core
      if (storeAuth.role !== 'OWNER' && storeAuth.role !== 'FULL') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'OWNER_ROLE_REQUIRED_FOR_REFUND',
            error: 'Chỉ chủ gian hàng hoặc khóa toàn quyền (FULL) mới được phép hoàn tiền Core.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      const grossPriceCore = Math.max(0, Number(order.price_core) || 0);
      const platformDiscountCore = Math.max(0, Number(order.platform_discount_core || 0));
      const buyerPaidCore = Math.max(0, grossPriceCore - platformDiscountCore);
      const paymentChannelUpper = String(order.payment_channel || '').toUpperCase();
      const isDirectGateway = paymentChannelUpper === 'DIRECT_SEPAY' || paymentChannelUpper === 'DIRECT_MOMO' || paymentChannelUpper === 'DIRECT_CRYPTO' || paymentChannelUpper === 'DIRECT_ALIPAY' || paymentChannelUpper === 'DIRECT_UNIVERSAL_QR';
      if (isDirectGateway) {
        const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
        if (walletGateRes) return walletGateRes;
      }
      const buyerMemberId = String(order.buyer_member_id || '').trim();

      if (buyerPaidCore > 0) {
        if (!buyerMemberId || buyerMemberId.startsWith('tg:')) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'TELEGRAM_BUYER_CANNOT_RECEIVE_CORE_REFUND',
              error: 'Không thể hoàn Core vào tài khoản khách Telegram chưa liên kết thành viên Sàn.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        const buyerExistsRow = await env.DB
          .prepare('SELECT id FROM members WHERE id = ? LIMIT 1')
          .bind(buyerMemberId)
          .first<{ id?: string }>();
        if (!buyerExistsRow?.id) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'BUYER_MEMBER_NOT_FOUND',
              error: 'Không tìm thấy ví thành viên của người mua để hoàn Core.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }

      // Personal User API Payment Guard: hoàn tiền Core từ Ví Core chủ shop hoặc Escrow của shop
      const refundGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
        action: isDirectGateway ? 'wallet_pay' : 'seller_withdraw',
        requireAutoApprove: isDirectGateway,
        amountCore: buyerPaidCore,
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
        const isAffOrder = Number(order.is_affiliate_order || 0) === 1 && Boolean(order.supplier_seller_id) && String(order.supplier_seller_id) !== String(order.seller_id);
        const supplierIdAff = isAffOrder ? String(order.supplier_seller_id || '').trim() : '';

        if (isDirectGateway) {
          // CHỐNG GIAN LẬN (DIRECT_SEPAY / DIRECT_MOMO): Tiền đơn đã vào cổng riêng chủ shop (pending_balance_core = 0).
          // Chỉ cho phép hoàn Ví Core khi Ví Core thật của Chủ Shop đủ số dư để khấu trừ nguyên tử.
          const directSupplierClawback = isAffOrder
            ? Math.max(0, Math.min(buyerPaidCore, Number(order.affiliate_wholesale_reserved_core ?? 0)))
            : 0;
          const directSellerDebit = Math.max(0, buyerPaidCore - directSupplierClawback);

          if (directSellerDebit > 0) {
            const ownerWalletPre = await env.DB
              .prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
              .bind(order.owner_member_id || '')
              .first<{ balance?: number }>();
            if (!ownerWalletPre || Number(ownerWalletPre.balance || 0) < directSellerDebit) {
              await refundGuard.releaseReservation();
              return new Response(
                JSON.stringify({
                  success: false,
                  code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
                  error: `Đơn thu qua cổng riêng (${paymentChannelUpper}) không có tiền giữ trên Sàn. Ví Core của chủ gian hàng không đủ ${directSellerDebit.toLocaleString('vi-VN')} Core để hoàn tiền cho khách — vui lòng chọn Đổi mã mới (REPLACE_CODE) hoặc nạp thêm Ví Core.`,
                }),
                { status: 400, headers: CORS_HEADERS }
              );
            }
          }

          if (directSupplierClawback > 0 && supplierIdAff) {
            const supRowPre = await env.DB
              .prepare('SELECT pending_balance_core FROM sellers WHERE id = ? LIMIT 1')
              .bind(supplierIdAff)
              .first<{ pending_balance_core?: number }>();
            if (!supRowPre || Number(supRowPre.pending_balance_core || 0) < directSupplierClawback) {
              await refundGuard.releaseReservation();
              return new Response(
                JSON.stringify({
                  success: false,
                  code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
                  error: `Số dư bảo chứng giá sỉ của gian hàng nguồn (${supplierIdAff}) không đủ ${directSupplierClawback.toLocaleString('vi-VN')} Core để hoàn đơn liên shop ${paymentChannelUpper}.`,
                }),
                { status: 400, headers: CORS_HEADERS }
              );
            }
          }

          const directGuardConds = [`EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'REPORTED')`];
          const directGuardBinds: any[] = [order.id];
          if (directSellerDebit > 0) {
            directGuardConds.push(`EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= ?)`);
            directGuardBinds.push(order.owner_member_id, directSellerDebit);
          }
          if (directSupplierClawback > 0 && supplierIdAff) {
            directGuardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
            directGuardBinds.push(supplierIdAff, directSupplierClawback);
          }

          const directStmts: D1PreparedStatement[] = [
            env.DB.prepare(`
              SELECT CASE
                WHEN ${directGuardConds.join('\n                 AND ')}
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `).bind(...directGuardBinds),
          ];

          if (directSellerDebit > 0) {
            directStmts.push(
              env.DB.prepare(`
                UPDATE members
                SET balance = balance - ?, updated_at = ?
                WHERE id = ? AND balance >= ?
              `).bind(directSellerDebit, nowIso, order.owner_member_id, directSellerDebit)
            );
          }

          if (directSupplierClawback > 0 && supplierIdAff) {
            const supLedId = `led_sref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            directStmts.push(
              env.DB.prepare(`
                UPDATE sellers
                SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?, updated_at = ?
                WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?
              `).bind(directSupplierClawback, nowIso, supplierIdAff, directSupplierClawback),
              env.DB.prepare(`
                INSERT INTO seller_ledger (
                  id, seller_id, order_id, type, amount_core,
                  balance_held_after, balance_available_after, balance_withdrawn_after,
                  actor, reason, created_at
                )
                SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
                FROM sellers s WHERE s.id = ?
              `).bind(
                supLedId,
                order.id,
                directSupplierClawback,
                memberId || order.owner_member_id || 'seller',
                note?.trim() || `Hoàn đối ứng giá sỉ khiếu nại liên shop ${paymentChannelUpper}`,
                nowIso,
                supplierIdAff
              )
            );
          }

          if (buyerPaidCore > 0) {
            directStmts.push(
              env.DB.prepare(`
                UPDATE members
                SET balance = balance + ?, updated_at = ?
                WHERE id = ?
              `).bind(buyerPaidCore, nowIso, buyerMemberId)
            );
          }

          const hasGrantsTbl = Boolean(
            await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='digital_file_grants' LIMIT 1")
              .first<{ name?: string }>()
              .catch(() => null)
          );

          directStmts.push(
            env.DB.prepare(`
              UPDATE seller_orders
              SET status = 'REFUNDED',
                  resolution_type = 'REFUND_CORE',
                  resolution_note = ?,
                  resolved_at = ?,
                  delivered_code = NULL,
                  replacement_code = NULL,
                  updated_at = ?
              WHERE id = ? AND status = 'REPORTED'
            `).bind(
              note?.trim() || `Chủ gian hàng đã hoàn Core trực tiếp từ Ví Core của shop (đơn ${paymentChannelUpper})`,
              nowIso,
              nowIso,
              order.id
            ),
            env.DB.prepare(`
              UPDATE seller_disputes
              SET status = 'RESOLVED_REFUNDED',
                  resolved_by = ?,
                  resolution_note = ?,
                  updated_at = ?
              WHERE order_id = ?
                AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
            `).bind(
              memberId || order.owner_member_id || 'seller',
              note?.trim() || `Chủ gian hàng đã hoàn Core trực tiếp (đơn ${paymentChannelUpper})`,
              nowIso,
              order.id
            )
          );
          if (hasGrantsTbl) {
            directStmts.push(
              env.DB.prepare(
                "UPDATE digital_file_grants SET status = 'REVOKED', updated_at = ? WHERE order_id = ? AND status != 'REVOKED'"
              ).bind(nowIso, order.id)
            );
          }

          try {
            await env.DB.batch(directStmts);
          } catch {
            await refundGuard.releaseReservation();
            return new Response(
              JSON.stringify({
                success: false,
                code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
                error: `Đơn thu qua cổng riêng (${paymentChannelUpper}) không có tiền giữ trên Sàn. Ví Core của chủ gian hàng không đủ hoặc đơn đã đổi trạng thái.`,
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
        } else {
          // Đơn qua Ví Sàn / Escrow truyền thống: Kiểm tra chưa giải ngân + khấu trừ nguyên tử (KHÔNG MAX(0, ...)) + ghi seller_ledger + đóng dispute
          if (order.released_at) {
            await refundGuard.releaseReservation();
            return new Response(
              JSON.stringify({
                success: false,
                code: 'ORDER_ALREADY_RELEASED',
                error: 'Đơn hàng này đã giải ngân khỏi quỹ tạm giữ, vui lòng liên hệ Quản trị viên xử lý hoàn tiền.',
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }

          const supplierClawback = isAffOrder
            ? Math.max(0, Math.min(grossPriceCore, Number(order.affiliate_wholesale_reserved_core ?? 0)))
            : 0;
          const resellerClawback = Math.max(0, grossPriceCore - supplierClawback);

          const escrowGuardConds = [`EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'REPORTED' AND released_at IS NULL)`];
          const escrowGuardBinds: any[] = [order.id];
          if (resellerClawback > 0) {
            escrowGuardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
            escrowGuardBinds.push(order.seller_id, resellerClawback);
          }
          if (supplierClawback > 0 && supplierIdAff) {
            escrowGuardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
            escrowGuardBinds.push(supplierIdAff, supplierClawback);
          }

          const escrowStmts: D1PreparedStatement[] = [
            env.DB.prepare(`
              SELECT CASE
                WHEN ${escrowGuardConds.join('\n                 AND ')}
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `).bind(...escrowGuardBinds),
          ];

          if (resellerClawback > 0) {
            const ledId = `led_resref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            escrowStmts.push(
              env.DB.prepare(`
                UPDATE sellers
                SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?, updated_at = ?
                WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?
              `).bind(resellerClawback, nowIso, order.seller_id, resellerClawback),
              env.DB.prepare(`
                INSERT INTO seller_ledger (
                  id, seller_id, order_id, type, amount_core,
                  balance_held_after, balance_available_after, balance_withdrawn_after,
                  actor, reason, created_at
                )
                SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
                FROM sellers s WHERE s.id = ?
              `).bind(
                ledId,
                order.id,
                resellerClawback,
                memberId || order.owner_member_id || 'seller',
                note?.trim() || 'Người bán đã hoàn lại số dư Core cho khách',
                nowIso,
                order.seller_id
              )
            );
          }

          if (supplierClawback > 0 && supplierIdAff) {
            const supLedId = `led_supref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            escrowStmts.push(
              env.DB.prepare(`
                UPDATE sellers
                SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?, updated_at = ?
                WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?
              `).bind(supplierClawback, nowIso, supplierIdAff, supplierClawback),
              env.DB.prepare(`
                INSERT INTO seller_ledger (
                  id, seller_id, order_id, type, amount_core,
                  balance_held_after, balance_available_after, balance_withdrawn_after,
                  actor, reason, created_at
                )
                SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
                FROM sellers s WHERE s.id = ?
              `).bind(
                supLedId,
                order.id,
                supplierClawback,
                memberId || order.owner_member_id || 'seller',
                note?.trim() || 'Hoàn tiền giá sỉ đơn liên shop theo khiếu nại',
                nowIso,
                supplierIdAff
              )
            );
          }

          if (buyerPaidCore > 0) {
            const buyerTxId = `tx_srep_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            escrowStmts.push(
              env.DB.prepare(`
                UPDATE members
                SET balance = balance + ?, updated_at = ?
                WHERE id = ?
              `).bind(buyerPaidCore, nowIso, buyerMemberId),
              env.DB.prepare(`
                INSERT INTO wallet_transactions (
                  id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at
                )
                SELECT ?, id, email, 'REFUND', ?, balance - ?, balance, ?, 'COMPLETED', ?, ?
                FROM members WHERE id = ?
              `).bind(
                buyerTxId,
                buyerPaidCore,
                buyerPaidCore,
                `Hoàn tiền khiếu nại đơn ${order.order_code || order.id}`,
                order.id,
                nowIso,
                buyerMemberId
              )
            );
          }

          const hasGrantsTblEscrow = Boolean(
            await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='digital_file_grants' LIMIT 1")
              .first<{ name?: string }>()
              .catch(() => null)
          );

          escrowStmts.push(
            env.DB.prepare(`
              UPDATE seller_orders
              SET status = 'REFUNDED',
                  resolution_type = 'REFUND_CORE',
                  resolution_note = ?,
                  resolved_at = ?,
                  delivered_code = NULL,
                  replacement_code = NULL,
                  updated_at = ?
              WHERE id = ? AND status = 'REPORTED'
            `).bind(
              note?.trim() || 'Người bán đã hoàn lại số dư Core cho khách',
              nowIso,
              nowIso,
              order.id
            ),
            env.DB.prepare(`
              UPDATE seller_disputes
              SET status = 'RESOLVED_REFUNDED',
                  resolved_by = ?,
                  resolution_note = ?,
                  updated_at = ?
              WHERE order_id = ?
                AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
            `).bind(
              memberId || order.owner_member_id || 'seller',
              note?.trim() || 'Người bán đã hoàn lại số dư Core cho khách',
              nowIso,
              order.id
            )
          );
          if (hasGrantsTblEscrow) {
            escrowStmts.push(
              env.DB.prepare(
                "UPDATE digital_file_grants SET status = 'REVOKED', updated_at = ? WHERE order_id = ? AND status != 'REVOKED'"
              ).bind(nowIso, order.id)
            );
          }

          try {
            await env.DB.batch(escrowStmts);
          } catch {
            await refundGuard.releaseReservation();
            return new Response(
              JSON.stringify({
                success: false,
                code: 'SELLER_PENDING_ESCROW_INSUFFICIENT',
                error: 'Số dư tạm giữ của gian hàng không đủ hoặc đơn hàng đã được xử lý trước đó.',
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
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
          message: `Đã hoàn lại ${buyerPaidCore} Core thành công cho người mua.`,
          resolution_type: 'REFUND_CORE',
          amount_refunded_core: buyerPaidCore,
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
