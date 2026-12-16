import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { enforceUserApiPaymentGuard } from '../../../services/user_ai_api_service';
import { decryptCode, readPlatformWalletEnabledStrict } from '../../../services/marketplace_service';
import { ensureSellerSepaySchema } from '../../../services/seller_sepay_service';
import {
  buildDirectAffiliateHoldStmts,
  hasOrderGatewayPayeeColumn,
  resolveDirectAffiliateOrderSettlement,
} from '../../../services/seller_gateway_shared';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerSepaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chưa xác thực gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }
    const viewGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'wallet_view',
      amountCore: 0,
      endpoint: '/api/seller/sepay/transactions',
    });
    if (!viewGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: viewGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: viewGuard.error,
        }),
        { status: viewGuard.status || 403, headers: CORS_HEADERS }
      );
    }
    const url = new URL(request.url);
    const filter = (url.searchParams.get('filter') || 'all').toLowerCase();
    const limit = Math.min(100, Math.max(10, Number(url.searchParams.get('limit') || 50)));

    let whereExtra = '';
    if (filter === 'exceptions') {
      whereExtra = "AND status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE')";
    } else if (filter === 'success') {
      whereExtra = "AND status IN ('SUCCESS', 'RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')";
    }

    const [rowsRes, summaryRow] = await Promise.all([
      env.DB.prepare(`
        SELECT * FROM seller_sepay_transactions
        WHERE seller_id = ? ${whereExtra}
        ORDER BY created_at DESC
        LIMIT ?
      `)
        .bind(storeAuth.seller.id, limit)
        .all<any>(),
      env.DB.prepare(`
        SELECT
          COUNT(*) as total_count,
          SUM(CASE WHEN status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE') THEN 1 ELSE 0 END) as open_exceptions,
          SUM(CASE WHEN status IN ('SUCCESS', 'RESOLVED_DELIVERED') THEN amount_in ELSE 0 END) as total_volume_vnd
        FROM seller_sepay_transactions
        WHERE seller_id = ?
      `)
        .bind(storeAuth.seller.id)
        .first<any>(),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        transactions: rowsRes?.results || [],
        summary: {
          total_count: Number(summaryRow?.total_count || 0),
          open_exceptions: Number(summaryRow?.open_exceptions || 0),
          total_volume_vnd: Number(summaryRow?.total_volume_vnd || 0),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải nhật ký giao dịch SePay gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/seller/sepay/transactions/:txId/resolve
 * Chủ gian hàng tự xử lý giao dịch ngoại lệ (vì tiền nằm trực tiếp trong STK chủ shop):
 * - action = 'MARK_BANK_REFUNDED': Đánh dấu đã hoàn tiền qua ngân hàng cho khách
 * - action = 'DELIVER_ORDER': Cấp mã bù cho đơn bị chuyển muộn / chuyển thiếu đã đối soát xong
 */
export const handleResolveSellerSepayTx = async (
  context: { request: Request; env: Env },
  txId: string
): Promise<Response> => {
  const { request, env } = context;
  try {
    await ensureSellerSepaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ chủ gian hàng mới được xử lý ngoại lệ SePay.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body.action || '').toUpperCase().trim();
    const note = String(body.note || '').trim();

    if (action !== 'MARK_BANK_REFUNDED' && action !== 'DELIVER_ORDER') {
      return new Response(
        JSON.stringify({ success: false, error: 'Hành động không hợp lệ (DELIVER_ORDER hoặc MARK_BANK_REFUNDED).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const tx = await env.DB.prepare(
      'SELECT * FROM seller_sepay_transactions WHERE id = ? AND seller_id = ? LIMIT 1'
    )
      .bind(txId, seller.id)
      .first<any>();

    if (!tx) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy giao dịch SePay này của gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (tx.status === 'RESOLVED_DELIVERED' || tx.status === 'RESOLVED_REFUNDED_BANK') {
      return new Response(
        JSON.stringify({ success: false, error: 'Giao dịch ngoại lệ này đã được xử lý trước đó.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const resolveGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'seller_withdraw',
      amountCore: Math.max(0, Math.round(Number(tx.amount_in || 0))),
      endpoint: '/api/seller/sepay/transactions/resolve',
    });
    if (!resolveGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: resolveGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: resolveGuard.error,
        }),
        { status: resolveGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    let resolvedCommitted = false;
    try {
      const nowIso = new Date().toISOString();

      if (action === 'MARK_BANK_REFUNDED') {
        await env.DB.prepare(`
          UPDATE seller_sepay_transactions
          SET status = 'RESOLVED_REFUNDED_BANK',
              seller_resolution_note = ?,
              resolved_at = ?
          WHERE id = ? AND seller_id = ?
        `)
          .bind(note || 'Chủ gian hàng xác nhận đã chuyển khoản hoàn tiền qua ngân hàng cho khách.', nowIso, tx.id, seller.id)
          .run();
        resolvedCommitted = true;

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Đã đánh dấu hoàn tiền ngân hàng cho giao dịch ngoại lệ.',
            status: 'RESOLVED_REFUNDED_BANK',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // action === 'DELIVER_ORDER'
      const targetOrderId = String(body.order_id || tx.matched_order_id || '').trim();
      if (!targetOrderId) {
        await resolveGuard.releaseReservation();
        return new Response(
          JSON.stringify({ success: false, error: 'Thiếu mã đơn hàng cần giao mã bù.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const hasPayeeCol = await hasOrderGatewayPayeeColumn(env.DB);
      const payeeOrderPredicate = hasPayeeCol ? 'COALESCE(gateway_payee_seller_id, seller_id) = ?' : 'seller_id = ?';

      const order = await env.DB.prepare(
        `SELECT * FROM seller_orders WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL LIMIT 1`
      )
        .bind(targetOrderId, seller.id)
        .first<any>();

      if (!order) {
        await resolveGuard.releaseReservation();
        return new Response(
          JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng tương ứng của gian hàng.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const isPendingManualCode = tx.status === 'PENDING_MANUAL_CODE'
        && Number(order.pending_manual_code) === 1
        && order.sepay_transaction_id === tx.sepay_tx_id;
      if ((tx.status === 'PENDING_MANUAL_CODE' && !isPendingManualCode)
        || (!isPendingManualCode && ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(String(order.status || '')))) {
        await resolveGuard.releaseReservation();
        return new Response(
          JSON.stringify({ success: false, error: 'Đơn hàng này đã giao mã trước đó.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const walletGateEx = await readPlatformWalletEnabledStrict(env.DB);
      const affDirectEx =
        order.status === 'PENDING_PAYMENT'
          ? await resolveDirectAffiliateOrderSettlement(env.DB, order, 'DIRECT_SEPAY', walletGateEx.enabled === true)
          : { isDirectAffiliate: false, supplierSellerId: '', partnershipId: '', settlementStatements: [] as D1PreparedStatement[] };
      const isAffWalletEx =
        order.status === 'PENDING_PAYMENT' &&
        Number(order.is_affiliate_order || 0) === 1 &&
        Boolean(order.supplier_seller_id) &&
        !affDirectEx.isDirectAffiliate;
      if (isAffWalletEx && Math.max(0, Number(order.affiliate_wholesale_reserved_core || 0)) <= 0) {
        await resolveGuard.releaseReservation();
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_WHOLESALE_NOT_RESERVED',
            error: 'Đơn liên shop chưa khóa vốn sỉ Ví Core; từ chối giao bù tự động để bảo vệ tiền NCC.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      const affHoldStmtsEx = isAffWalletEx
        ? buildDirectAffiliateHoldStmts(env.DB, order, seller.id, 'QR_SEPAY', 'seller_sepay_resolve', nowIso)
        : [];

      const buildParentSyncStmt = (parentId: string) =>
        env.DB.prepare(`
          UPDATE seller_parent_orders
          SET status = CASE WHEN EXISTS (
            SELECT 1 FROM seller_orders
            WHERE parent_order_id = seller_parent_orders.id AND deleted_at IS NULL
              AND status NOT IN ('PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING')
          ) THEN 'PARTIALLY_PAID' ELSE 'PAID' END,
              updated_at = ?
          WHERE id = ?
        `).bind(nowIso, parentId);

      const runGuardedSepayResolveBatch = async (stmts: D1PreparedStatement[]): Promise<boolean> => {
        try {
          await env.DB.batch(stmts);
          return true;
        } catch (batchErr: any) {
          const msg = String(batchErr?.message || batchErr || '');
          if (/malformed JSON|bad_invariant|NOT NULL constraint failed/i.test(msg)) {
            return false;
          }
          throw batchErr;
        }
      };

      const isPhysical = String(order.product_type || '').toLowerCase() === 'physical';
      if (isPhysical) {
        const physicalStmts: D1PreparedStatement[] = [
          env.DB.prepare(`
            SELECT CASE WHEN (
              EXISTS (
                SELECT 1 FROM seller_sepay_transactions
                WHERE id = ? AND seller_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')
              )
              AND EXISTS (
                SELECT 1 FROM seller_orders
                WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
                  AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID')))
              )
            ) THEN 1 ELSE json('{"bad_invariant') END AS ok
          `).bind(tx.id, seller.id, order.id, seller.id),
          env.DB.prepare(`
            UPDATE seller_orders
            SET status = 'PROCESSING', payment_method = 'QR_SEPAY', payment_channel = 'DIRECT_SEPAY',
                sepay_transaction_id = ?, pending_manual_code = 0, updated_at = ?
            WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
              AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID')))
          `).bind(tx.sepay_tx_id, nowIso, order.id, seller.id),
          env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END AS ok`),
          env.DB.prepare(`
            UPDATE seller_sepay_transactions
            SET status = 'RESOLVED_DELIVERED', matched_order_id = ?, seller_resolution_note = ?, resolved_at = ?
            WHERE id = ? AND seller_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')
          `).bind(order.id, note || 'Chủ shop đã xác nhận giao đơn vật lý bù.', nowIso, tx.id, seller.id),
          ...affDirectEx.settlementStatements,
          ...affHoldStmtsEx,
        ];
        if (order.parent_order_id) {
          physicalStmts.push(buildParentSyncStmt(String(order.parent_order_id)));
        }
        physicalStmts.push(
          env.DB.prepare(`
            SELECT CASE WHEN (
              EXISTS (
                SELECT 1 FROM seller_sepay_transactions
                WHERE id = ? AND seller_id = ? AND status = 'RESOLVED_DELIVERED' AND matched_order_id = ?
              )
              AND EXISTS (
                SELECT 1 FROM seller_orders
                WHERE id = ? AND ${payeeOrderPredicate} AND status = 'PROCESSING' AND COALESCE(pending_manual_code, 0) = 0
              )
            ) THEN 1 ELSE json('{"bad_invariant') END AS ok
          `).bind(tx.id, seller.id, order.id, order.id, seller.id)
        );
        const committed = await runGuardedSepayResolveBatch(physicalStmts);
        if (!committed) {
          await resolveGuard.releaseReservation();
          return new Response(
            JSON.stringify({
              success: false,
              code: 'CONCURRENT_RESOLUTION_CONFLICT',
              error: 'Trạng thái giao dịch hoặc đơn hàng vừa thay đổi đồng thời. Vui lòng tải lại trang.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        resolvedCommitted = true;
        return new Response(
          JSON.stringify({ success: true, message: 'Đã xác nhận giao đơn hàng vật lý cho khách.', status: 'RESOLVED_DELIVERED' }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Digital item: deliver manual_code if provided, or grab RESERVED / IN_STOCK code (supporting origin_product_id for affiliate)
      let plainCode = typeof body.manual_code === 'string' ? body.manual_code.trim() : '';
      const reservedCode = await env.DB.prepare(`
        SELECT id, code_encrypted, seller_id, product_id FROM seller_codes
        WHERE order_id = ? AND status = 'RESERVED' AND deleted_at IS NULL LIMIT 1
      `).bind(order.id).first<{ id: string; code_encrypted: string; seller_id?: string; product_id?: string }>();
      let pickedCodeId = reservedCode?.id ?? null;
      let effectiveCodeSellerId = reservedCode?.seller_id ? String(reservedCode.seller_id) : seller.id;
      let effectiveCodeProductId = reservedCode?.product_id ? String(reservedCode.product_id) : String(order.product_id || '');
      if (!plainCode) {
        const isAffOrd = Number(order.is_affiliate_order || 0) === 1;
        if (!reservedCode && isAffOrd && order.status !== 'PENDING_PAYMENT') {
          await resolveGuard.releaseReservation();
          return new Response(
            JSON.stringify({
              success: false,
              error: 'Đơn Liên Shop quá hạn cần tạo đơn mới hoặc hoàn tiền ngân hàng (không tự bóc mã kho NCC sau khi hết hạn).',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        let lookupProductId = String(order.product_id || '');
        let lookupSellerId = seller.id;
        if (!reservedCode && isAffOrd) {
          const prodOrigin = order.product_id
            ? await env.DB.prepare('SELECT origin_product_id, origin_seller_id FROM seller_products WHERE id = ? LIMIT 1')
                .bind(order.product_id)
                .first<{ origin_product_id?: string; origin_seller_id?: string }>()
                .catch(() => null)
            : null;
          if (prodOrigin?.origin_product_id) {
            lookupProductId = String(prodOrigin.origin_product_id).trim();
          }
          lookupSellerId = String(
            order.supplier_seller_id || affDirectEx.supplierSellerId || prodOrigin?.origin_seller_id || seller.id
          ).trim();
        }
        const stockCode = reservedCode ?? await env.DB.prepare(`
          SELECT id, code_encrypted, seller_id, product_id FROM seller_codes
          WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
          ORDER BY created_at ASC LIMIT 1
        `)
          .bind(lookupProductId, lookupSellerId)
          .first<{ id: string; code_encrypted: string; seller_id?: string; product_id?: string }>();

        if (!stockCode) {
          await resolveGuard.releaseReservation();
          return new Response(
            JSON.stringify({ success: false, error: 'Kho mã sản phẩm đã hết. Vui lòng nhập mã bù thủ công hoặc hoàn tiền ngân hàng.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
          await resolveGuard.releaseReservation();
          return new Response(
            JSON.stringify({ success: false, error: 'Thiếu khóa MARKETPLACE_CODE_KEY để giải mã tự động. Vui lòng nhập mã bù thủ công.' }),
            { status: 503, headers: CORS_HEADERS }
          );
        }
        plainCode = await decryptCode(stockCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
        pickedCodeId = stockCode.id;
        effectiveCodeSellerId = stockCode.seller_id ? String(stockCode.seller_id) : lookupSellerId;
        effectiveCodeProductId = stockCode.product_id ? String(stockCode.product_id) : lookupProductId;
      }

      const holdUntil = new Date(Date.now() + (Number(order.warranty_hours) || 48) * 3600 * 1000).toISOString();
      const stmts: D1PreparedStatement[] = [
        env.DB.prepare(
          pickedCodeId
            ? `
            SELECT CASE WHEN (
              EXISTS (
                SELECT 1 FROM seller_sepay_transactions
                WHERE id = ? AND seller_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')
              )
              AND EXISTS (
                SELECT 1 FROM seller_orders
                WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
                  AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))
              )
              AND EXISTS (
                SELECT 1 FROM seller_codes
                WHERE id = ? AND seller_id = ? AND product_id = ? AND deleted_at IS NULL
                  AND (status = 'IN_STOCK' OR (status = 'RESERVED' AND order_id = ?))
              )
            ) THEN 1 ELSE json('{"bad_invariant') END AS ok
          `
            : `
            SELECT CASE WHEN (
              EXISTS (
                SELECT 1 FROM seller_sepay_transactions
                WHERE id = ? AND seller_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')
              )
              AND EXISTS (
                SELECT 1 FROM seller_orders
                WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
                  AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))
              )
            ) THEN 1 ELSE json('{"bad_invariant') END AS ok
          `
        ).bind(
          ...(pickedCodeId
            ? [tx.id, seller.id, order.id, seller.id, pickedCodeId, effectiveCodeSellerId, effectiveCodeProductId, order.id]
            : [tx.id, seller.id, order.id, seller.id])
        ),
        env.DB.prepare(`
          UPDATE seller_orders
          SET status = ${isPendingManualCode ? "CASE WHEN pending_manual_code = 1 THEN 'PAID' END" : "'PAID'"},
              code_id = COALESCE(?, code_id), delivered_code = ?,
              payment_method = 'QR_SEPAY', payment_channel = 'DIRECT_SEPAY',
              sepay_transaction_id = ?, pending_manual_code = 0, hold_until = COALESCE(?, hold_until), updated_at = ?
          WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
            AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))
        `).bind(pickedCodeId, plainCode, tx.sepay_tx_id, isPendingManualCode ? holdUntil : null, nowIso, order.id, seller.id),
        env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END AS ok`),
      ];
      if (!isPendingManualCode) {
        stmts.push(env.DB.prepare(`
          UPDATE seller_sepay_transactions
          SET status = 'RESOLVED_DELIVERED', matched_order_id = ?, seller_resolution_note = ?, resolved_at = ?
          WHERE id = ? AND seller_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK')
        `).bind(order.id, note || 'Chủ gian hàng đã xác nhận giao mã bù thành công.', nowIso, tx.id, seller.id));
      } else {
        stmts.push(env.DB.prepare(`
          UPDATE seller_sepay_transactions
          SET matched_order_id = COALESCE((
            SELECT id FROM seller_orders
            WHERE ${payeeOrderPredicate} AND sepay_transaction_id = ? AND pending_manual_code = 1 AND deleted_at IS NULL
            ORDER BY id LIMIT 1
          ), ?), seller_resolution_note = ?, resolved_at = ?
          WHERE id = ? AND seller_id = ? AND status = 'PENDING_MANUAL_CODE'
        `).bind(seller.id, tx.sepay_tx_id, order.id, note || null, nowIso, tx.id, seller.id));
        stmts.push(env.DB.prepare(`
          UPDATE seller_sepay_transactions SET status = 'RESOLVED_DELIVERED'
          WHERE id = ? AND seller_id = ? AND status = 'PENDING_MANUAL_CODE' AND matched_order_id = ?
        `).bind(tx.id, seller.id, order.id));
      }
      stmts.push(...affDirectEx.settlementStatements, ...affHoldStmtsEx);
      if (pickedCodeId) {
        stmts.push(
          env.DB.prepare(`
            UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
            WHERE id = ? AND seller_id = ? AND product_id = ? AND deleted_at IS NULL
              AND (status = 'IN_STOCK' OR (status = 'RESERVED' AND order_id = ?))
          `).bind(order.id, nowIso, nowIso, pickedCodeId, effectiveCodeSellerId, effectiveCodeProductId, order.id),
          env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END AS ok`)
        );
      }
      if (order.parent_order_id) {
        stmts.push(buildParentSyncStmt(String(order.parent_order_id)));
      }
      stmts.push(
        env.DB.prepare(
          pickedCodeId
            ? `
            SELECT CASE WHEN (
              EXISTS (
                SELECT 1 FROM seller_orders
                WHERE id = ? AND ${payeeOrderPredicate} AND status = 'PAID' AND COALESCE(pending_manual_code, 0) = 0
              )
              AND EXISTS (
                SELECT 1 FROM seller_codes
                WHERE id = ? AND seller_id = ? AND order_id = ? AND status = 'SOLD'
              )
            ) THEN 1 ELSE json('{"bad_invariant') END AS ok
          `
            : `
            SELECT CASE WHEN (
              EXISTS (
                SELECT 1 FROM seller_orders
                WHERE id = ? AND ${payeeOrderPredicate} AND status = 'PAID' AND COALESCE(pending_manual_code, 0) = 0
              )
            ) THEN 1 ELSE json('{"bad_invariant') END AS ok
          `
        ).bind(...(pickedCodeId ? [order.id, seller.id, pickedCodeId, effectiveCodeSellerId, order.id] : [order.id, seller.id]))
      );
      const committed = await runGuardedSepayResolveBatch(stmts);
      if (!committed) {
        await resolveGuard.releaseReservation();
        return new Response(
          JSON.stringify({
            success: false,
            code: 'CONCURRENT_RESOLUTION_CONFLICT',
            error: 'Trạng thái giao dịch hoặc đơn hàng vừa thay đổi đồng thời. Vui lòng tải lại trang.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      resolvedCommitted = true;
      const status = isPendingManualCode
        ? (await env.DB.prepare('SELECT status FROM seller_sepay_transactions WHERE id = ? AND seller_id = ?')
            .bind(tx.id, seller.id).first<{ status: string }>())?.status
        : 'RESOLVED_DELIVERED';

      return new Response(
        JSON.stringify({
          success: true,
          message: status === 'PENDING_MANUAL_CODE'
            ? 'Đã giao mã bù. Giao dịch còn đơn hàng đang chờ giao.'
            : 'Đã giao mã bù cho khách hàng và đóng giao dịch ngoại lệ.',
          status,
          order_id: order.id,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } finally {
      if (!resolvedCommitted) {
        await resolveGuard.releaseReservation().catch(() => {});
      }
    }
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi xử lý giao dịch ngoại lệ.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
