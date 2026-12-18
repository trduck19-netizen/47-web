import { ensureMarketplaceSchema } from '../../../../services/d1_service';
import { assertPlatformWalletEnabled, decryptCode, checkAndFreezeBatchIfHighErrorRate } from '../../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { enforceUserApiPaymentGuard } from '../../../../services/user_ai_api_service';
import { reverseOrderSponsoredAttribution, logSponsoredRoasSyncError } from '../../../../services/sponsored_slots_service';
import { secureRandomFloat } from '../../../../services/secure_random';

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

// POST: Seller resolves a faulty-code report (§6.3, §5.2)
// Supports 2 options: Replace with new code (REPLACE_CODE) or Refund Core (REFUND_CORE)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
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
        JSON.stringify({ success: false, error: 'Invalid resolution method (must be REPLACE_CODE or REFUND_CORE).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Verify order and seller permissions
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
        JSON.stringify({ success: false, error: 'Order does not exist or you do not have permission to resolve it.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (order.status !== 'REPORTED') {
      return new Response(
        JSON.stringify({ success: false, error: `Order is in status ${order.status}, not a reported/disputed status.` }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();

    if (resolution_type === 'REPLACE_CODE') {
      // 2a. Replace code: find 1 IN_STOCK inventory code for this product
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
            error: 'Inventory is out of replacement codes. Please choose Refund Core or restock codes first.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (!env.MARKETPLACE_CODE_KEY || !env.MARKETPLACE_CODE_KEY.trim()) {
        return new Response(
          JSON.stringify({ success: false, error: 'Server environment variable MARKETPLACE_CODE_KEY is not configured.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }

      const plainNewCode = await decryptCode(newCodeRow.code_encrypted, env.MARKETPLACE_CODE_KEY);

      // Atomic update with concurrency guards:
      // - Replacement code must still be IN_STOCK & order must be REPORTED
      // - Mark replacement code SOLD and link order_id
      // - Transition order to DELIVERED and set replacement_code_id, replacement_code
      // - Close all open disputes for this order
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
            note?.trim() || 'Seller replaced the code successfully',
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
            note?.trim() || 'Seller replaced the code successfully',
            nowIso,
            order.id
          ),
        ]);
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'REPLACE_CODE_CONFLICT',
            error: 'Replacement code or order status changed concurrently. Please try again.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      // Automatically check the old code batch defect rate and freeze if threshold exceeded
      if (order.original_batch_id) {
        await checkAndFreezeBatchIfHighErrorRate(env.DB, order.original_batch_id);
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Replacement code delivered to buyer successfully.',
          resolution_type: 'REPLACE_CODE',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } else {
      // 2b. Refund Core — ONLY Store Owner (OWNER / FULL key) may issue Core refunds
      if (storeAuth.role !== 'OWNER' && storeAuth.role !== 'FULL') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'OWNER_ROLE_REQUIRED_FOR_REFUND',
            error: 'Only the store owner or a FULL-scope key can issue Core refunds.',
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
              error: 'Cannot refund Core to a Telegram guest account not linked to a platform member.',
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
              error: 'Buyer member wallet not found for Core refund.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }

      // Personal User API Payment Guard: refund Core from store owner Core Wallet or store Escrow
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
          // ANTI-FRAUD (DIRECT_SEPAY / DIRECT_MOMO): Order funds went directly to the store gateway (pending_balance_core = 0).
          // Only allow Core Wallet refund when the store owner actual Core Wallet has enough balance for atomic debit.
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
                  error: `Direct gateway order (${paymentChannelUpper}) has no platform escrow held. Store owner Core Wallet lacks ${directSellerDebit.toLocaleString('vi-VN')} Core to refund buyer — please choose Replace Code (REPLACE_CODE) or top up Core Wallet.`,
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
                  error: `Supplier (${supplierIdAff}) wholesale deposit balance is insufficient (${directSupplierClawback.toLocaleString('vi-VN')} Core required) to refund inter-shop ${paymentChannelUpper} order.`,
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
            const supLedId = `led_sref_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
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
                note?.trim() || `Wholesale clawback for inter-shop ${paymentChannelUpper} dispute refund`,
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
              note?.trim() || `Store owner refunded Core directly from store Core Wallet (${paymentChannelUpper} order)`,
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
              note?.trim() || `Store owner refunded Core directly (${paymentChannelUpper} order)`,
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
                error: `Direct gateway order (${paymentChannelUpper}) has no platform escrow held. Store owner Core Wallet balance is insufficient or order status changed.`,
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
        } else {
          // Traditional Platform Wallet / Escrow order: verify unreleased + atomic debit (NO MAX(0, ...)) + seller_ledger entry + close dispute
          if (order.released_at) {
            await refundGuard.releaseReservation();
            return new Response(
              JSON.stringify({
                success: false,
                code: 'ORDER_ALREADY_RELEASED',
                error: 'This order has already been released from escrow; please contact an Administrator for refund handling.',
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
            const ledId = `led_resref_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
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
                note?.trim() || 'Seller refunded Core balance to buyer',
                nowIso,
                order.seller_id
              )
            );
          }

          if (supplierClawback > 0 && supplierIdAff) {
            const supLedId = `led_supref_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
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
                note?.trim() || 'Wholesale refund for disputed inter-shop order',
                nowIso,
                supplierIdAff
              )
            );
          }

          if (buyerPaidCore > 0) {
            const buyerTxId = `tx_srep_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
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
                `Dispute refund for order ${order.order_code || order.id}`,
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
              note?.trim() || 'Seller refunded Core balance to buyer',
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
              note?.trim() || 'Seller refunded Core balance to buyer',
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
                error: 'Store pending escrow balance is insufficient or the order has already been resolved.',
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
        }
      } catch (refundErr) {
        await refundGuard.releaseReservation();
        throw refundErr;
      }

      // Reverse attributed ROAS revenue if this order was credited to a sponsored campaign
      await reverseOrderSponsoredAttribution(env.DB, String(order.id)).catch((err) =>
        logSponsoredRoasSyncError(env.DB, { operation: 'reverse', source: 'seller_resolve_report', orderId: String(order.id) }, err)
      );

      // Automatically check the old code batch defect rate and freeze if threshold exceeded
      if (order.original_batch_id) {
        await checkAndFreezeBatchIfHighErrorRate(env.DB, order.original_batch_id);
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: `Successfully refunded ${buyerPaidCore} Core to the buyer.`,
          resolution_type: 'REFUND_CORE',
          amount_refunded_core: buyerPaidCore,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
