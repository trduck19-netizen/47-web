import { verifyMemberAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit, checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import {
  decryptCode,
  recordLedgerTransaction,
  getMarketplaceConfig,
} from '../../../../services/marketplace_service';
import {
  validatePlatformVoucher,
  claimPlatformVoucherSlot,
  recordPlatformVoucherSubsidy,
} from '../../../../services/voucher_helper';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const orderId = String(params.id || '').trim();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database chưa sẵn sàng.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureMarketplaceSchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

    // 1. Xác thực người mua
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập để thanh toán đơn hàng bằng ví Core.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    const buyer = auth.member;

    // 2. Tìm đơn cha
    const parentOrder = await env.DB.prepare(`
      SELECT * FROM seller_parent_orders
      WHERE (id = ? OR parent_order_code = ?) AND deleted_at IS NULL
      LIMIT 1
    `).bind(orderId, orderId).first<any>();

    if (!parentOrder) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng đa gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.buyer_member_id !== buyer.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Bạn không có quyền thanh toán đơn hàng này.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'PAID' || parentOrder.status === 'COMPLETED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng này đã được thanh toán trước đó.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng đang được xử lý thanh toán ở một yêu cầu khác.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'EXPIRED' || parentOrder.status === 'CANCELLED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng đã hết hạn hoặc bị hủy.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3. Tìm các đơn con còn chờ thanh toán
    const childOrdersRes = await env.DB.prepare(`
      SELECT so.*, s.owner_member_id, s.name as seller_name
      FROM seller_orders so
      JOIN sellers s ON so.seller_id = s.id
      WHERE so.parent_order_id = ? AND so.status = 'PENDING_PAYMENT' AND so.deleted_at IS NULL
    `).bind(parentOrder.id).all<any>();

    const childOrders = childOrdersRes?.results || [];
    if (childOrders.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không có đơn con nào cần thanh toán.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const selfPurchaseOrder = childOrders.find((co: any) => co.owner_member_id === buyer.id);
    if (selfPurchaseOrder) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Bạn không thể tự mua sản phẩm của chính gian hàng mình ("${selfPurchaseOrder.seller_name || selfPurchaseOrder.seller_id}").`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const totalBeforePlat = childOrders.reduce((sum: number, co: any) => sum + (Number(co.price_core) || 0), 0);
    const parentPlatDiscount = Math.max(0, Number(parentOrder.platform_discount_core || 0));
    const childPlatDiscountSum = childOrders.reduce(
      (sum: number, co: any) => sum + Math.max(0, Number(co.platform_discount_core || 0)),
      0
    );
    const effectivePlatDiscount = parentPlatDiscount > 0 ? parentPlatDiscount : childPlatDiscountSum;
    const totalToPay = Math.max(1, totalBeforePlat - effectivePlatDiscount);

    // 4. Kiểm tra số dư Core của khách trên bảng members
    const memberRow = await env.DB.prepare(`
      SELECT id, balance, email, username FROM members WHERE id = ? LIMIT 1
    `).bind(buyer.id).first<any>();

    const currentBalance = Number(memberRow?.balance ?? buyer.balance) || 0;
    if (currentBalance < totalToPay) {
      const missing = totalToPay - currentBalance;
      return new Response(
        JSON.stringify({
          success: false,
          error: `Số dư ví không đủ. Bạn có ${currentBalance.toLocaleString('vi-VN')} Core, cần ${totalToPay.toLocaleString('vi-VN')} Core (còn thiếu ${missing.toLocaleString('vi-VN')} Core).`,
          current_balance: currentBalance,
          required_balance: totalToPay,
          missing_balance: missing,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let claimedPlatformVoucherObj: any = null;
    const parentPlatCode = String(parentOrder.platform_voucher_code || '').trim().toUpperCase();
    if (parentPlatCode && effectivePlatDiscount > 0) {
      const totalGrossBeforeVoucher = childOrders.reduce(
        (sum: number, co: any) => sum + Math.max(0, Number(co.price_core || 0)) + Math.max(0, Number(co.discount_core || 0)),
        0
      );
      const pvCheck = await validatePlatformVoucher(env.DB, {
        code: parentPlatCode,
        memberId: buyer.id,
        grossAmountCore: totalGrossBeforeVoucher,
        isPhysical: childOrders.every((co: any) => co.product_type === 'physical'),
        productCategory: childOrders[0]?.game_slug || '',
      });
      if (!pvCheck.valid || !pvCheck.voucher) {
        return new Response(
          JSON.stringify({ success: false, error: pvCheck.error || `Mã sàn "${parentPlatCode}" không còn hợp lệ.` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const pvClaim = await claimPlatformVoucherSlot(env.DB, {
        voucherId: pvCheck.voucher.id,
        code: pvCheck.voucher.code,
        orderId: parentOrder.id,
        memberId: buyer.id,
        discountAmount: effectivePlatDiscount,
        perUserLimit: Number(pvCheck.voucher.per_user_limit || 1),
      });
      if (!pvClaim.ok) {
        return new Response(
          JSON.stringify({ success: false, error: pvClaim.error || `Không thể áp dụng mã sàn "${parentPlatCode}".` }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      claimedPlatformVoucherObj = { voucher: pvCheck.voucher, alreadyRedeemed: Boolean(pvClaim.alreadyRedeemed) };
    }

    const mConfig = await getMarketplaceConfig(env.DB);
    const nowIso = new Date().toISOString();

    const releaseClaimedVoucher = async () => {
      if (claimedPlatformVoucherObj?.voucher && !claimedPlatformVoucherObj.alreadyRedeemed) {
        await env.DB.prepare('DELETE FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
          .bind(parentOrder.id, claimedPlatformVoucherObj.voucher.code)
          .run()
          .catch(() => {});
        await env.DB.prepare('UPDATE vouchers SET usage_count = MAX(0, usage_count - 1) WHERE id = ?')
          .bind(claimedPlatformVoucherObj.voucher.id)
          .run()
          .catch(() => {});
      }
    };

    // 5A. PHA 1 — Khóa nguyên tử đơn cha (PENDING_PAYMENT -> PAYING_CORE) chống double-click song song
    const lockOrderRes = await env.DB.prepare(`
      UPDATE seller_parent_orders
      SET status = 'PAYING_CORE', updated_at = ?
      WHERE id = ? AND status = 'PENDING_PAYMENT'
    `).bind(nowIso, parentOrder.id).run();

    if (Number((lockOrderRes as any)?.meta?.changes || 0) !== 1) {
      await releaseClaimedVoucher();
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng đang được thanh toán hoặc đã thay đổi trạng thái ở yêu cầu song song.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // 5B. PHA 2 — Trừ ví Core ĐỘC LẬP & NGUYÊN TỬ TRƯỚC khi giải mã/đánh dấu PAID/SOLD
    // Tuyệt đối KHÔNG gộp UPDATE members cùng batch với UPDATE seller_orders/seller_codes (SQLite không hủy các câu sau khi changes=0!)
    const debitRes = await env.DB.prepare(`
      UPDATE members
      SET balance = balance - ?, updated_at = ?
      WHERE id = ? AND balance >= ?
    `).bind(totalToPay, nowIso, buyer.id, totalToPay).run();

    if (Number((debitRes as any)?.meta?.changes || 0) !== 1) {
      await env.DB.prepare(`
        UPDATE seller_parent_orders
        SET status = 'PENDING_PAYMENT', updated_at = ?
        WHERE id = ? AND status = 'PAYING_CORE'
      `).bind(nowIso, parentOrder.id).run().catch(() => {});
      await releaseClaimedVoucher();
      return new Response(
        JSON.stringify({ success: false, error: 'Số dư không đủ hoặc có giao dịch khác thực hiện song song.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // 5C. PHA 3 — Chỉ sau khi trừ tiền thành công mới giải mã kho & chốt PAID / SOLD / PROCESSING trong 1 db.batch()
    const batchStatements: any[] = [];
    const deliveredResults: any[] = [];

    try {
      for (const co of childOrders) {
        const isPhysical = co.product_type === 'physical';

        if (isPhysical) {
          // HÀNG VẬT LÝ: Không bóc mã kho, chuyển trạng thái "Chờ lấy hàng" (PROCESSING), giữ tiền 168 giờ, phí sàn 2%
          const physicalHoldUntil = new Date(Date.now() + 168 * 3600 * 1000).toISOString();

          batchStatements.push(
            env.DB.prepare(`
              UPDATE seller_orders
              SET status = 'PROCESSING',
                  payment_method = 'CORE',
                  payment_channel = 'CORE',
                  affiliate_wholesale_reserved_core = 0,
                  hold_until = ?,
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `).bind(physicalHoldUntil, nowIso, co.id)
          );

          deliveredResults.push({
            child_order_id: co.id,
            order_code: co.order_code,
            seller_id: co.seller_id,
            product_name: co.product_name,
            product_type: 'physical',
            price_core: co.price_core,
            status: 'PROCESSING',
            delivered_code: null,
            delivery_note: 'Đơn hàng vật lý đã xác nhận, chuyển trạng thái Chờ lấy hàng (Awaiting Pickup) qua bưu cục.',
          });
        } else {
          // HÀNG SỐ: Bóc tách mã giải mã từ kho, giao mã 0s, giữ tiền 24-72h (theo warranty_hours hoặc 48h), phí sàn 5%
          const digitalHoldHours = Number(co.warranty_hours) || 48;
          const digitalHoldUntil = new Date(Date.now() + digitalHoldHours * 3600 * 1000).toISOString();

          let reservedCode = null;
          if (co.code_id) {
            reservedCode = await env.DB.prepare("SELECT * FROM seller_codes WHERE id = ? LIMIT 1")
              .bind(co.code_id).first<any>();
          }
          if (!reservedCode) {
            reservedCode = await env.DB.prepare("SELECT * FROM seller_codes WHERE order_id = ? AND status = 'RESERVED' LIMIT 1")
              .bind(co.id).first<any>();
          }

          let plainCode = '';
          let keyMissing = false;
          let isManualService = false;

          if (!reservedCode && co.product_id) {
            const prodModeRow = await env.DB.prepare('SELECT fulfillment_mode FROM seller_products WHERE id = ? LIMIT 1')
              .bind(co.product_id)
              .first<{ fulfillment_mode?: string }>()
              .catch(() => null);
            isManualService = String(prodModeRow?.fulfillment_mode || '').toUpperCase() === 'MANUAL_SERVICE';
          }

          if (isManualService) {
            batchStatements.push(
              env.DB.prepare(`
                UPDATE seller_orders
                SET status = 'PAID',
                    delivered_code = NULL,
                    payment_method = 'CORE',
                    payment_channel = 'CORE',
                    affiliate_wholesale_reserved_core = 0,
                    pending_manual_code = 0,
                    hold_until = ?,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING_PAYMENT'
              `).bind(digitalHoldUntil, nowIso, co.id)
            );
          } else {
            if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
              keyMissing = true;
            } else if (reservedCode?.code_encrypted) {
              try {
                plainCode = await decryptCode(reservedCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
              } catch {
                keyMissing = true;
              }
            } else {
              keyMissing = true;
            }

            if (keyMissing) {
              batchStatements.push(
                env.DB.prepare(`
                  UPDATE seller_orders
                  SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', affiliate_wholesale_reserved_core = 0, pending_manual_code = 1, hold_until = ?, updated_at = ?
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                `).bind(digitalHoldUntil, nowIso, co.id)
              );
            } else {
              batchStatements.push(
                env.DB.prepare(`
                  UPDATE seller_orders
                  SET status = 'PAID',
                      code_id = ?,
                      delivered_code = ?,
                      payment_method = 'CORE',
                      payment_channel = 'CORE',
                      affiliate_wholesale_reserved_core = 0,
                      hold_until = ?,
                      updated_at = ?
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                `).bind(
                  reservedCode?.id || co.code_id,
                  plainCode,
                  digitalHoldUntil,
                  nowIso,
                  co.id
                )
              );

              if (reservedCode?.id) {
                batchStatements.push(
                  env.DB.prepare(`
                    UPDATE seller_codes
                    SET status = 'SOLD',
                        order_id = ?,
                        sold_at = ?,
                        updated_at = ?
                    WHERE id = ?
                  `).bind(co.id, nowIso, nowIso, reservedCode.id)
                );
              }
            }
          }

          deliveredResults.push({
            child_order_id: co.id,
            order_code: co.order_code,
            seller_id: co.seller_id,
            product_name: co.product_name,
            product_type: 'digital',
            price_core: co.price_core,
            status: 'PAID',
            delivered_code: plainCode,
            pending_manual_code: keyMissing,
          });
        }
      }

      // Hoàn trả tạm ứng vốn sỉ (nếu trước đó đơn Liên Shop đã khóa vốn từ Ví Core chủ Shop A cho QR)
      for (const co of childOrders) {
        const preReserved = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
        if (preReserved > 0 && co.owner_member_id) {
          batchStatements.push(
            env.DB.prepare(`
              UPDATE members
              SET balance = balance + ?, updated_at = ?
              WHERE id = ?
            `).bind(preReserved, nowIso, co.owner_member_id)
          );
        }
      }

      // Chốt đơn cha từ PAYING_CORE -> PAID
      batchStatements.push(
        env.DB.prepare(`
          UPDATE seller_parent_orders
          SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', updated_at = ?
          WHERE id = ? AND status = 'PAYING_CORE'
        `).bind(nowIso, parentOrder.id)
      );

      await env.DB.batch(batchStatements);
    } catch (fulfillErr: any) {
      // Hoàn tác toàn bộ tiền ví + trạng thái đơn cha + slot voucher nếu batch chốt đơn thất bại
      await env.DB.batch([
        env.DB.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
          .bind(totalToPay, new Date().toISOString(), buyer.id),
        env.DB.prepare("UPDATE seller_parent_orders SET status = 'PENDING_PAYMENT', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'")
          .bind(new Date().toISOString(), parentOrder.id),
      ]).catch(() => {});
      await releaseClaimedVoucher();
      throw fulfillErr;
    }

    if (claimedPlatformVoucherObj?.voucher && effectivePlatDiscount > 0) {
      const grossSum = childOrders.reduce(
        (sum: number, co: any) => sum + Math.max(0, Number(co.price_core || 0)) + Math.max(0, Number(co.discount_core || 0)),
        0
      );
      await recordPlatformVoucherSubsidy(env.DB, {
        voucherId: claimedPlatformVoucherObj.voucher.id,
        voucherCode: claimedPlatformVoucherObj.voucher.code,
        orderId: parentOrder.id,
        parentOrderId: parentOrder.id,
        orderTable: 'seller_parent_orders',
        buyerMemberId: buyer.id,
        sellerId: childOrders.length === 1 ? childOrders[0].seller_id : null,
        platformDiscountCore: effectivePlatDiscount,
        grossAmountCore: grossSum,
        netAmountCore: totalToPay,
        note: `Trợ giá Mã Sàn ${claimedPlatformVoucherObj.voucher.code} (Giỏ Core ${parentOrder.parent_order_code || parentOrder.id})`,
      }).catch((e) => console.warn('[payCore] Platform subsidy ledger warning:', e?.message));
    }

    // 6. Ghi dòng HOLD vào sổ cái cho từng gian hàng (§4.3)
    for (const co of childOrders) {
      const isPhys = co.product_type === 'physical';
      const holdNote = isPhys
        ? `Thanh toán giỏ đa gian hàng bằng ví Core: Hàng vật lý đơn con ${co.order_code} (Bảo chứng 168h, phí sàn 2%)`
        : `Thanh toán giỏ đa gian hàng bằng ví Core: Hàng số đơn con ${co.order_code} (Bảo chứng ${Number(co.warranty_hours) || 48}h, phí sàn 5%)`;

      await recordLedgerTransaction(env.DB, {
        sellerId: co.seller_id,
        orderId: co.id,
        type: 'HOLD',
        amountCore: co.price_core,
        actor: buyer.username || buyer.email || 'buyer_core_wallet',
        reason: holdNote,
      });

      try {
        const { enrollPaidOrderIntoDailyBillingIfApplicable } = await import('../../../../services/billing_service');
        await enrollPaidOrderIntoDailyBillingIfApplicable(env.DB, co, null);
      } catch {}
    }

    // Ghi audit log
    await logAdminAudit(env.DB, {
      actorName: buyer.username || buyer.email,
      actorEmail: buyer.email,
      action: 'SELLER_PARENT_ORDER_CORE_PAID',
      targetId: parentOrder.id,
      details: {
        total_amount: totalToPay,
        child_orders_count: childOrders.length,
      },
    });

    const newBalance = currentBalance - totalToPay;

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Thanh toán giỏ hàng bằng ví Core thành công!',
        parent_order_id: parentOrder.id,
        total_paid: totalToPay,
        new_balance: newBalance,
        child_orders: deliveredResults,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[paySellerMultiOrderWithCore error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi khi thanh toán bằng ví Core.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
