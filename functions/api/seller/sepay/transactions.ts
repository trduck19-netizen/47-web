import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { enforceUserApiPaymentGuard } from '../../../services/user_ai_api_service';
import { decryptCode, readPlatformWalletEnabledStrict } from '../../../services/marketplace_service';
import { ensureSellerSepaySchema } from '../../../services/seller_sepay_service';
import {
  buildDirectAffiliateHoldStmts,
  hasOrderGatewayPayeeColumn,
  resolveDirectAffiliateOrderSettlement,
} from '../../../services/seller_gateway_shared';
import { readWarrantyHoursFromOrderSnapshot } from '../../../services/contract_sla_service';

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
        JSON.stringify({ success: false, error: storeAuth.error || 'Store authentication required.' }),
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to load store SePay transaction logs.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/seller/sepay/transactions/:txId/resolve
 * Store owner resolves exception transactions directly (funds settled directly to the store bank account):
 * - action = 'MARK_BANK_REFUNDED': Mark transaction as manually refunded to buyer via bank transfer
 * - action = 'DELIVER_ORDER': Fulfill replacement code for a reconciled late/underpaid transfer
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
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can resolve SePay exceptions.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body.action || '').toUpperCase().trim();
    const note = String(body.note || '').trim();

    if (action !== 'MARK_BANK_REFUNDED' && action !== 'DELIVER_ORDER') {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid action (must be DELIVER_ORDER or MARK_BANK_REFUNDED).' }),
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
        JSON.stringify({ success: false, error: 'SePay transaction not found for your store.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (tx.status === 'RESOLVED_DELIVERED' || tx.status === 'RESOLVED_REFUNDED_BANK') {
      return new Response(
        JSON.stringify({ success: false, error: 'This exception transaction has already been resolved.' }),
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
          .bind(note || 'Store owner confirmed bank transfer refund to the buyer.', nowIso, tx.id, seller.id)
          .run();
        resolvedCommitted = true;

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Exception transaction marked as refunded via bank transfer.',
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
          JSON.stringify({ success: false, error: 'Missing order ID for manual code delivery.' }),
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
          JSON.stringify({ success: false, error: 'Matching store order not found.' }),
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
          JSON.stringify({ success: false, error: 'A code has already been delivered for this order.' }),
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
            error: 'Inter-shop order has not locked Core Wallet wholesale funds; auto-delivery refused to protect Supplier funds.',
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
          `).bind(order.id, note || 'Store owner confirmed manual physical order fulfillment.', nowIso, tx.id, seller.id),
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
              error: 'Transaction or order status changed concurrently. Please reload the page.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        resolvedCommitted = true;
        return new Response(
          JSON.stringify({ success: true, message: 'Confirmed physical order fulfillment for the buyer.', status: 'RESOLVED_DELIVERED' }),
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
              error: 'Expired inter-shop orders require creating a new order or issuing a bank refund (cannot auto-pull Supplier stock after expiry).',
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
            JSON.stringify({ success: false, error: 'Product code inventory is empty. Please enter a manual replacement code or issue a bank refund.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
          await resolveGuard.releaseReservation();
          return new Response(
            JSON.stringify({ success: false, error: 'MARKETPLACE_CODE_KEY is not configured for auto-decryption. Please enter a manual replacement code.' }),
            { status: 503, headers: CORS_HEADERS }
          );
        }
        plainCode = await decryptCode(stockCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
        pickedCodeId = stockCode.id;
        effectiveCodeSellerId = stockCode.seller_id ? String(stockCode.seller_id) : lookupSellerId;
        effectiveCodeProductId = stockCode.product_id ? String(stockCode.product_id) : lookupProductId;
      }

      let prodWarrantyFallback: number | undefined;
      if (order.product_id) {
        const prodWarRow = await env.DB.prepare('SELECT warranty_hours, warranty_type FROM seller_products WHERE id = ? LIMIT 1')
          .bind(order.product_id)
          .first<{ warranty_hours?: number | null; warranty_type?: string | null }>()
          .catch(() => null);
        if (
          prodWarRow?.warranty_hours !== null &&
          prodWarRow?.warranty_hours !== undefined &&
          Number.isFinite(Number(prodWarRow.warranty_hours))
        ) {
          prodWarrantyFallback = Math.max(0, Math.min(8760, Math.floor(Number(prodWarRow.warranty_hours))));
        } else {
          const wtUpper = String(prodWarRow?.warranty_type || '').toUpperCase().trim();
          if (wtUpper === 'NONE' || wtUpper === '0H') prodWarrantyFallback = 0;
        }
      }
      const holdHours = readWarrantyHoursFromOrderSnapshot(
        {
          contract_snapshot_json: order.contract_snapshot_json,
          warranty_hours: order.warranty_hours ?? prodWarrantyFallback,
        },
        48
      );
      const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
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
        `).bind(order.id, note || 'Store owner confirmed replacement code delivery.', nowIso, tx.id, seller.id));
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
            error: 'Transaction or order status changed concurrently. Please reload the page.',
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
            ? 'Replacement code delivered. This transaction still has other pending orders.'
            : 'Replacement code delivered to buyer and exception transaction closed.',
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to process exception transaction.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
