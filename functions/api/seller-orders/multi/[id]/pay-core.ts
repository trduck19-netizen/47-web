import { verifyMemberAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit, checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import {
  decryptCode,
  recordLedgerTransaction,
} from '../../../../services/marketplace_service';
import {
  validatePlatformVoucher,
  claimPlatformVoucherSlot,
  recordPlatformVoucherSubsidy,
} from '../../../../services/voucher_helper';
import { creditOrderSponsoredAttribution } from '../../../../services/sponsored_slots_service';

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

const CORE_PAY_LEASE_MS = 60 * 1000;
const ensuredAttemptsDbs = new WeakSet<object>();

function genCryptoId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now()}_${hex}`;
}

async function ensureCorePayAttemptsSchema(db: D1Database): Promise<void> {
  if (ensuredAttemptsDbs.has(db as any)) return;
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS seller_core_payment_attempts (
        id TEXT PRIMARY KEY,
        parent_order_id TEXT NOT NULL,
        buyer_member_id TEXT NOT NULL,
        amount_core REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'LOCKED'
          CHECK (status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'SETTLED', 'COMPENSATING', 'COMPENSATED', 'NEEDS_RECONCILIATION')),
        voucher_code TEXT DEFAULT NULL,
        voucher_id TEXT DEFAULT NULL,
        voucher_discount_core REAL NOT NULL DEFAULT 0,
        debited_at TEXT DEFAULT NULL,
        fulfilled_at TEXT DEFAULT NULL,
        settled_at TEXT DEFAULT NULL,
        compensated_at TEXT DEFAULT NULL,
        lease_expires_at TEXT NOT NULL,
        hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    .run();
  await db
    .prepare(
      "CREATE UNIQUE INDEX IF NOT EXISTS uq_core_pay_active_parent ON seller_core_payment_attempts(parent_order_id) WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING')"
    )
    .run()
    .catch(() => {});
  ensuredAttemptsDbs.add(db as any);
}

async function getWalletTransactionColumns(db: D1Database): Promise<Set<string>> {
  try {
    const info = await db.prepare('PRAGMA table_info(wallet_transactions)').all<{ name: string }>();
    return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

function buildWalletTxInsert(
  db: D1Database,
  cols: Set<string>,
  tx: {
    id: string;
    memberId: string;
    memberEmail: string;
    orderId: string;
    type: string;
    status: string;
    amount: number;
    balanceBefore: number;
    balanceAfter: number;
    description: string;
    createdAt: string;
  }
): D1PreparedStatement | null {
  if (cols.size === 0) return null;
  const fields: string[] = [];
  const values: any[] = [];
  const push = (col: string, val: any) => {
    if (cols.has(col)) {
      fields.push(col);
      values.push(val);
    }
  };
  push('id', tx.id);
  push('member_id', tx.memberId);
  push('member_email', tx.memberEmail || '');
  push('order_id', tx.orderId);
  push('type', tx.type);
  push('status', tx.status);
  push('amount', tx.amount);
  push('balance_before', tx.balanceBefore);
  push('balance_after', tx.balanceAfter);
  push('description', tx.description);
  push('note', tx.description);
  push('created_at', tx.createdAt);
  if (fields.length === 0) return null;
  const placeholders = fields.map(() => '?').join(', ');
  return db.prepare(`INSERT INTO wallet_transactions (${fields.join(', ')}) VALUES (${placeholders})`).bind(...values);
}

function parseJsonStringArray(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

async function releaseVoucherByMeta(
  db: D1Database,
  parentOrderId: string,
  voucherCode?: string | null,
  voucherId?: string | null
): Promise<void> {
  const cleanCode = String(voucherCode || '').trim().toUpperCase();
  if (!cleanCode) return;
  const delRes: any = await db
    .prepare('DELETE FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
    .bind(parentOrderId, cleanCode)
    .run()
    .catch(() => null);
  const deleted = Number(delRes?.meta?.changes || 0);
  if (deleted > 0 && voucherId) {
    await db
      .prepare('UPDATE vouchers SET usage_count = MAX(0, usage_count - 1) WHERE id = ?')
      .bind(voucherId)
      .run()
      .catch(() => {});
  }
}

/**
 * Full durable compensation for a DEBITED (or partially COMPENSATING) attempt when Phase 3 fulfillment
 * did NOT commit. Idempotently:
 * 1) Releases any SOLD seller_codes belonging to child orders back to RESERVED (Koda §2)
 * 2) Reverts partially updated child seller_orders back to PENDING_PAYMENT
 * 3) Refunds buyer Core balance ONCE (guarded by unique wallet_transactions refund ID + status='COMPENSATING')
 * 4) Releases claimed platform voucher slot
 * 5) Restores seller_parent_orders to PENDING_PAYMENT & marks attempt COMPENSATED (or NEEDS_RECONCILIATION on error)
 */
async function compensateDebitedAttempt(params: {
  db: D1Database;
  attempt: any;
  parentOrderId: string;
  buyerId: string;
  buyerEmail?: string;
  childOrders: any[];
  reason: string;
  walletTxCols: Set<string>;
  skipClaimTransition?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const { db, attempt, parentOrderId, buyerId, buyerEmail = '', childOrders, reason, walletTxCols, skipClaimTransition } = params;
  const hasWalletTx = walletTxCols.size > 0;
  const nowIso = new Date().toISOString();
  const attemptId = String(attempt.id);
  const amountToRefund = Number(attempt.amount_core || 0);

  try {
    if (!skipClaimTransition) {
      const claimComp: any = await db
        .prepare(`
          UPDATE seller_core_payment_attempts
          SET status = 'COMPENSATING', last_error = ?, updated_at = ?
          WHERE id = ? AND status = 'DEBITED'
        `)
        .bind(reason.slice(0, 500), nowIso, attemptId)
        .run();
      if (Number(claimComp?.meta?.changes || 0) !== 1) {
        return { ok: false, error: 'Attempt already claimed for compensation or state changed.' };
      }
    }

    const compStmts: any[] = [];

    // 1. Nhả toàn bộ mã đã chuyển SOLD về lại RESERVED cho các đơn con của đơn cha này
    for (const co of childOrders) {
      compStmts.push(
        db
          .prepare(`
            UPDATE seller_codes
            SET status = 'RESERVED', sold_at = NULL, updated_at = ?
            WHERE order_id = ? AND status = 'SOLD'
          `)
          .bind(nowIso, co.id)
      );
      compStmts.push(
        db
          .prepare(`
            UPDATE seller_orders
            SET status = 'PENDING_PAYMENT', delivered_code = NULL, updated_at = ?
            WHERE id = ? AND status IN ('PAID', 'PROCESSING')
          `)
          .bind(nowIso, co.id)
      );
    }

    // 2. Hoàn tiền Core đúng 1 lần duy nhất (chống double-refund bằng kiểm tra compensated_at IS NULL + refund tx ID)
    const refundTxId = `wtx_core_refund_${attemptId}`;
    let alreadyRefunded = Boolean(attempt.compensated_at);
    if (!alreadyRefunded && hasWalletTx) {
      const existingRef = await db
        .prepare('SELECT id FROM wallet_transactions WHERE id = ? LIMIT 1')
        .bind(refundTxId)
        .first<any>()
        .catch(() => null);
      if (existingRef?.id) alreadyRefunded = true;
    }

    if (!alreadyRefunded && amountToRefund > 0) {
      const preRefundMember = await db
        .prepare('SELECT balance, email FROM members WHERE id = ? LIMIT 1')
        .bind(buyerId)
        .first<{ balance?: number; email?: string }>()
        .catch(() => null);
      const balBefore = Number(preRefundMember?.balance ?? 0);
      const balAfter = balBefore + amountToRefund;
      compStmts.push(
        db
          .prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
          .bind(amountToRefund, nowIso, buyerId)
      );
      if (hasWalletTx) {
        const refStmt = buildWalletTxInsert(db, walletTxCols, {
          id: refundTxId,
          memberId: buyerId,
          memberEmail: buyerEmail || String(preRefundMember?.email || ''),
          orderId: parentOrderId,
          type: 'ORDER_REFUND',
          status: 'COMPLETED',
          amount: amountToRefund,
          balanceBefore: balBefore,
          balanceAfter: balAfter,
          description: `Hoàn tiền tự động do lỗi giao đơn đa gian hàng (${parentOrderId})`,
          createdAt: nowIso,
        });
        if (refStmt) compStmts.push(refStmt);
      }
    }

    // 3. Khôi phục đơn cha về PENDING_PAYMENT và chốt COMPENSATED
    compStmts.push(
      db
        .prepare(`
          UPDATE seller_parent_orders
          SET status = 'PENDING_PAYMENT', updated_at = ?
          WHERE id = ? AND status = 'PAYING_CORE'
        `)
        .bind(nowIso, parentOrderId)
    );
    compStmts.push(
      db
        .prepare(`
          UPDATE seller_core_payment_attempts
          SET status = 'COMPENSATED', compensated_at = ?, last_error = ?, updated_at = ?
          WHERE id = ? AND status = 'COMPENSATING'
        `)
        .bind(nowIso, reason.slice(0, 500), nowIso, attemptId)
    );

    await db.batch(compStmts);
    await releaseVoucherByMeta(db, parentOrderId, attempt.voucher_code, attempt.voucher_id);
    return { ok: true };
  } catch (compErr: any) {
    const compMsg = String(compErr?.message || 'Compensation failed').slice(0, 500);
    await db
      .prepare(`
        UPDATE seller_core_payment_attempts
        SET status = 'NEEDS_RECONCILIATION', last_error = ?, updated_at = ?
        WHERE id = ? AND status IN ('DEBITED', 'COMPENSATING')
      `)
      .bind(`COMPENSATION_ERROR: ${compMsg}`, new Date().toISOString(), attemptId)
      .run()
      .catch(() => {});
    return { ok: false, error: compMsg };
  }
}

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
    await ensureCorePayAttemptsSchema(env.DB);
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
    const walletTxCols = await getWalletTransactionColumns(env.DB);
    const hasWalletTx = walletTxCols.size > 0;

    // 2. Tìm đơn cha
    let parentOrder = await env.DB.prepare(`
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

    const loadAllChildOrders = async () => {
      const res = await env.DB.prepare(`
        SELECT so.*, s.owner_member_id, s.name as seller_name
        FROM seller_orders so
        JOIN sellers s ON so.seller_id = s.id
        WHERE so.parent_order_id = ? AND so.deleted_at IS NULL
      `).bind(parentOrder.id).all<any>();
      return res?.results || [];
    };

    const buildDeliveredResultsFromChildren = (rows: any[]) =>
      rows.map((co: any) => {
        const isPhysical = co.product_type === 'physical';
        return {
          child_order_id: co.id,
          order_code: co.order_code,
          seller_id: co.seller_id,
          product_name: co.product_name,
          product_type: isPhysical ? 'physical' : 'digital',
          price_core: co.price_core,
          status: co.status,
          delivered_code: isPhysical ? null : (co.delivered_code ?? ''),
          pending_manual_code: Boolean(Number(co.pending_manual_code || 0) === 1),
        };
      });

    // Helper Pha 4: Ghi sổ cái HOLD + Trợ giá Mã Sàn + Daily Billing IDEMPOTENT -> SETTLED
    const finalizeHoldAndSettle = async (
      attemptRow: any,
      settledChildren: any[],
      paidTotalCore: number,
      platVoucherCode: string | null,
      platVoucherId: string | null,
      platDiscountCore: number,
      recoveredFlag: boolean
    ): Promise<Response> => {
      const recordedIds = new Set<string>(parseJsonStringArray(attemptRow.hold_recorded_order_ids_json));

      if (platVoucherCode && platVoucherId && platDiscountCore > 0) {
        const grossSum = settledChildren.reduce(
          (sum: number, co: any) =>
            sum + Math.max(0, Number(co.price_core || 0)) + Math.max(0, Number(co.discount_core || 0)),
          0
        );
        await recordPlatformVoucherSubsidy(env.DB, {
          voucherId: platVoucherId,
          voucherCode: platVoucherCode,
          orderId: parentOrder.id,
          parentOrderId: parentOrder.id,
          orderTable: 'seller_parent_orders',
          buyerMemberId: buyer.id,
          sellerId: settledChildren.length === 1 ? settledChildren[0].seller_id : null,
          platformDiscountCore: platDiscountCore,
          grossAmountCore: grossSum,
          netAmountCore: paidTotalCore,
          note: `Trợ giá Mã Sàn ${platVoucherCode} (Giỏ Core ${parentOrder.parent_order_code || parentOrder.id})`,
        }).catch((e) => console.warn('[payCore] Platform subsidy ledger warning:', e?.message));
      }

      for (const co of settledChildren) {
        if (recordedIds.has(String(co.id))) continue;
        const isPhys = co.product_type === 'physical';
        const holdNote = isPhys
          ? `Thanh toán giỏ đa gian hàng bằng ví Core: Hàng vật lý đơn con ${co.order_code} (Bảo chứng 168h, phí sàn 2%)`
          : `Thanh toán giỏ đa gian hàng bằng ví Core: Hàng số đơn con ${co.order_code} (Bảo chứng ${Number(co.warranty_hours) || 48}h, phí sàn 5%)`;

        const ledgerRes = await recordLedgerTransaction(env.DB, {
          sellerId: co.seller_id,
          orderId: co.id,
          type: 'HOLD',
          amountCore: co.price_core,
          actor: buyer.username || buyer.email || 'buyer_core_wallet',
          reason: holdNote,
          idempotencyId: `ledg_hold_${co.id}`,
        });

        if (!ledgerRes.success) {
          const errMsg = String(ledgerRes.error || 'HOLD ledger recording failed').slice(0, 500);
          await env.DB.prepare(`
            UPDATE seller_core_payment_attempts
            SET hold_recorded_order_ids_json = ?, last_error = ?, lease_expires_at = ?, updated_at = ?
            WHERE id = ?
          `)
            .bind(JSON.stringify(Array.from(recordedIds)), errMsg, new Date(Date.now() - 1000).toISOString(), new Date().toISOString(), attemptRow.id)
            .run()
            .catch(() => {});

          return new Response(
            JSON.stringify({
              success: false,
              code: 'HOLD_LEDGER_RETRY_REQUIRED',
              recoverable: true,
              error: `Đơn hàng đã chốt PAID nhưng ghi sổ cái HOLD gặp lỗi tạm thời (${errMsg}). Vui lòng thử lại để hoàn tất đồng bộ sổ cái mà không trừ tiền thêm.`,
            }),
            { status: 500, headers: CORS_HEADERS }
          );
        }

        recordedIds.add(String(co.id));
        await env.DB.prepare(`
          UPDATE seller_core_payment_attempts
          SET hold_recorded_order_ids_json = ?, updated_at = ?
          WHERE id = ?
        `)
          .bind(JSON.stringify(Array.from(recordedIds)), new Date().toISOString(), attemptRow.id)
          .run()
          .catch(() => {});

        try {
          const { enrollPaidOrderIntoDailyBillingIfApplicable } = await import('../../../../services/billing_service');
          await enrollPaidOrderIntoDailyBillingIfApplicable(env.DB, co, null);
        } catch {}
      }

      const settledIso = new Date().toISOString();
      await env.DB.prepare(`
        UPDATE seller_core_payment_attempts
        SET status = 'SETTLED',
            settled_at = ?,
            hold_recorded_order_ids_json = ?,
            last_error = NULL,
            updated_at = ?
        WHERE id = ? AND status IN ('FULFILLED', 'DEBITED')
      `)
        .bind(settledIso, JSON.stringify(Array.from(recordedIds)), settledIso, attemptRow.id)
        .run();

      // P2 #4: Idempotently credit verified ROAS attribution for paid child orders (1x per order_id)
      await creditOrderSponsoredAttribution({
        db: env.DB,
        parentOrderId: parentOrder.id,
      }).catch(() => {});

      await logAdminAudit(env.DB, {
        actorName: buyer.username || buyer.email,
        actorEmail: buyer.email,
        action: recoveredFlag ? 'SELLER_PARENT_ORDER_CORE_RECOVERED' : 'SELLER_PARENT_ORDER_CORE_PAID',
        targetId: parentOrder.id,
        severity: 'INFO',
        details: {
          attempt_id: attemptRow.id,
          total_amount: paidTotalCore,
          child_orders_count: settledChildren.length,
          recovered: recoveredFlag,
        },
      }).catch(() => {});

      const latestMember = await env.DB.prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
        .bind(buyer.id)
        .first<{ balance: number }>();

      const latestBalance = Number(latestMember?.balance ?? 0);
      const deliveredResults = buildDeliveredResultsFromChildren(settledChildren);

      return new Response(
        JSON.stringify({
          success: true,
          message: `Thanh toán thành công ${settledChildren.length} đơn hàng qua Ví Core!`,
          parent_order_id: parentOrder.id,
          parent_order_code: parentOrder.parent_order_code,
          attempt_id: attemptRow.id,
          recovered: recoveredFlag,
          total_paid: paidTotalCore,
          total_paid_core: paidTotalCore,
          new_balance: latestBalance,
          remaining_balance: latestBalance,
          platform_voucher_code: platVoucherCode || null,
          platform_discount_core: platDiscountCore,
          child_orders: deliveredResults,
          orders: deliveredResults,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    };

    // Helper Pha 3: Giải mã kho + Chốt PAID / SOLD (AND status = 'RESERVED') + FULFILLED
    const runPhase3Fulfill = async (
      attemptRow: any,
      pendingChildren: any[],
      paidTotalCore: number,
      platVoucherCode: string | null,
      platVoucherId: string | null,
      platDiscountCore: number,
      isRecovery: boolean
    ): Promise<Response> => {
      const nowIso = new Date().toISOString();
      const batchStatements: any[] = [];
      const claimedReservedCodeChecks: Array<{ codeId: string; childOrderId: string }> = [];

      try {
        for (const co of pendingChildren) {
          const isPhysical = co.product_type === 'physical';
          if (isPhysical) {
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
          } else {
            const digitalHoldHours = Number(co.warranty_hours) || 48;
            const digitalHoldUntil = new Date(Date.now() + digitalHoldHours * 3600 * 1000).toISOString();

            let reservedCode = null;
            if (co.code_id) {
              reservedCode = await env.DB.prepare("SELECT * FROM seller_codes WHERE id = ? AND status = 'RESERVED' LIMIT 1")
                .bind(co.code_id)
                .first<any>();
              if (!reservedCode) {
                throw new Error(`RESERVED_CODE_STATE_CONFLICT: code ${co.code_id} is no longer RESERVED`);
              }
            }
            if (!reservedCode) {
              reservedCode = await env.DB.prepare("SELECT * FROM seller_codes WHERE order_id = ? AND status = 'RESERVED' LIMIT 1")
                .bind(co.id)
                .first<any>();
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
                  `).bind(reservedCode?.id || co.code_id, plainCode, digitalHoldUntil, nowIso, co.id)
                );

                if (reservedCode?.id) {
                  // Koda §2: Bắt buộc guard AND status = 'RESERVED' chống chiếm mã sai trạng thái
                  batchStatements.push(
                    env.DB.prepare(`
                      UPDATE seller_codes
                      SET status = 'SOLD',
                          order_id = ?,
                          sold_at = ?,
                          updated_at = ?
                      WHERE id = ? AND status = 'RESERVED'
                    `).bind(co.id, nowIso, nowIso, reservedCode.id)
                  );
                  claimedReservedCodeChecks.push({ codeId: String(reservedCode.id), childOrderId: String(co.id) });
                }
              }
            }
          }
        }

        for (const co of pendingChildren) {
          const preReserved = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
          if (preReserved > 0 && co.owner_member_id) {
            batchStatements.push(
              env.DB.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
                .bind(preReserved, nowIso, co.owner_member_id)
            );
          }
        }

        // Chốt đơn cha từ PAYING_CORE -> PAID & đánh dấu attempt -> FULFILLED trong cùng batch
        // Nếu bất kỳ mã kho nào mất trạng thái RESERVED trước khi batch chạy, ràng buộc NOT NULL tự hủy toàn bộ batch!
        batchStatements.push(
          env.DB.prepare(`
            UPDATE seller_parent_orders
            SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', updated_at = ?
            WHERE id = ? AND status = 'PAYING_CORE'
          `).bind(nowIso, parentOrder.id)
        );
        if (claimedReservedCodeChecks.length > 0) {
          const existsClauses = claimedReservedCodeChecks
            .map(() => "EXISTS (SELECT 1 FROM seller_codes WHERE id = ? AND status = 'SOLD' AND order_id = ?)")
            .join(' AND ');
          const checkBinds = claimedReservedCodeChecks.flatMap((c) => [c.codeId, c.childOrderId]);
          batchStatements.push(
            env.DB.prepare(`
              UPDATE seller_core_payment_attempts
              SET status = CASE WHEN ${existsClauses} THEN 'FULFILLED' ELSE NULL END,
                  fulfilled_at = ?,
                  updated_at = ?
              WHERE id = ? AND status = 'DEBITED'
            `).bind(...checkBinds, nowIso, nowIso, attemptRow.id)
          );
        } else {
          batchStatements.push(
            env.DB.prepare(`
              UPDATE seller_core_payment_attempts
              SET status = 'FULFILLED', fulfilled_at = ?, updated_at = ?
              WHERE id = ? AND status = 'DEBITED'
            `).bind(nowIso, nowIso, attemptRow.id)
          );
        }

        await env.DB.batch(batchStatements);
      } catch (fulfillErr: any) {
        // Anti P1 #1: Trước khi hoàn tiền, LUÔN đọc lại trạng thái thực tế trong D1 phòng trường hợp commit đã thành công nhưng kết nối rớt!
        const recheckParent = await env.DB.prepare('SELECT status FROM seller_parent_orders WHERE id = ? LIMIT 1')
          .bind(parentOrder.id)
          .first<{ status?: string }>()
          .catch(() => null);
        const recheckAttempt = await env.DB.prepare('SELECT * FROM seller_core_payment_attempts WHERE id = ? LIMIT 1')
          .bind(attemptRow.id)
          .first<any>()
          .catch(() => null);

        if (
          recheckParent?.status === 'PAID' ||
          recheckAttempt?.status === 'FULFILLED' ||
          recheckAttempt?.status === 'SETTLED'
        ) {
          // Commit đã thực sự thành công -> KHÔNG hoàn tiền! Tiến thẳng sang Pha 4 ghi HOLD idempotent!
          if (recheckAttempt?.status === 'DEBITED') {
            await env.DB.prepare(
              "UPDATE seller_core_payment_attempts SET status = 'FULFILLED', fulfilled_at = ?, updated_at = ? WHERE id = ? AND status = 'DEBITED'"
            )
              .bind(new Date().toISOString(), new Date().toISOString(), attemptRow.id)
              .run()
              .catch(() => {});
          }
          const latestChildren = await loadAllChildOrders();
          return await finalizeHoldAndSettle(
            recheckAttempt || attemptRow,
            latestChildren,
            paidTotalCore,
            platVoucherCode,
            platVoucherId,
            platDiscountCore,
            true
          );
        }

        // Chưa commit -> thực thi bù nguyên tử đầy đủ (nhả mã SOLD -> RESERVED + hoàn đơn + hoàn Core 1 lần + nhả voucher)
        await compensateDebitedAttempt({
          db: env.DB,
          attempt: recheckAttempt || attemptRow,
          parentOrderId: parentOrder.id,
          buyerId: buyer.id,
          buyerEmail: String(buyer.email || ''),
          childOrders: pendingChildren,
          reason: String(fulfillErr?.message || 'Phase 3 fulfillment batch error'),
          walletTxCols,
        });
        throw fulfillErr;
      }

      const settledChildren = await loadAllChildOrders();
      return await finalizeHoldAndSettle(
        { ...attemptRow, status: 'FULFILLED' },
        settledChildren,
        paidTotalCore,
        platVoucherCode,
        platVoucherId,
        platDiscountCore,
        isRecovery
      );
    };

    // 2B. Kiểm tra xem có phiên thanh toán dở dang cần tiếp tục / phục hồi không (Anti P1 #1)
    const activeAttempt = await env.DB.prepare(`
      SELECT * FROM seller_core_payment_attempts
      WHERE parent_order_id = ? AND status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING')
      ORDER BY created_at DESC
      LIMIT 1
    `).bind(parentOrder.id).first<any>();

    const checkNowIso = new Date().toISOString();

    if (parentOrder.status === 'PAID' || parentOrder.status === 'COMPLETED') {
      // Nếu đơn đã PAID nhưng còn attempt đang ở FULFILLED/DEBITED (lỗi lúc ghi HOLD lần trước) -> hoàn tất Pha 4 idempotent!
      if (activeAttempt && (activeAttempt.status === 'FULFILLED' || activeAttempt.status === 'DEBITED')) {
        const allChildren = await loadAllChildOrders();
        return await finalizeHoldAndSettle(
          activeAttempt,
          allChildren,
          Number(activeAttempt.amount_core || parentOrder.total_amount || parentOrder.total_amount_core || 0),
          activeAttempt.voucher_code || parentOrder.platform_voucher_code || null,
          activeAttempt.voucher_id || null,
          Number(activeAttempt.voucher_discount_core || parentOrder.platform_discount_core || 0),
          true
        );
      }
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng này đã được thanh toán trước đó.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'PAYING_CORE') {
      if (!activeAttempt) {
        // Trường hợp hiếm: PAYING_CORE không có attempt (legacy stuck) -> chỉ mở lại nếu quá 60s
        const updatedMs = parentOrder.updated_at ? new Date(parentOrder.updated_at).getTime() : 0;
        if (updatedMs > 0 && Date.now() - updatedMs < CORE_PAY_LEASE_MS) {
          return new Response(
            JSON.stringify({ success: false, code: 'ORDER_PAYMENT_IN_PROGRESS', error: 'Đơn hàng đang được xử lý thanh toán ở một yêu cầu khác.' }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        await env.DB.prepare(
          "UPDATE seller_parent_orders SET status = 'PENDING_PAYMENT', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'"
        )
          .bind(checkNowIso, parentOrder.id)
          .run();
        parentOrder = { ...parentOrder, status: 'PENDING_PAYMENT' };
      } else if (activeAttempt.lease_expires_at && activeAttempt.lease_expires_at > checkNowIso) {
        return new Response(
          JSON.stringify({ success: false, code: 'ORDER_PAYMENT_IN_PROGRESS', error: 'Đơn hàng đang được xử lý thanh toán ở một yêu cầu khác.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      } else {
        // Lease đã hết hạn -> giành quyền phục hồi nguyên tử (chống 2 retry giành phục hồi cùng lúc)
        const renewedLeaseIso = new Date(Date.now() + CORE_PAY_LEASE_MS).toISOString();
        const takeoverRes: any = await env.DB.prepare(`
          UPDATE seller_core_payment_attempts
          SET lease_expires_at = ?, updated_at = ?
          WHERE id = ? AND status = ? AND lease_expires_at = ?
        `)
          .bind(renewedLeaseIso, checkNowIso, activeAttempt.id, activeAttempt.status, activeAttempt.lease_expires_at)
          .run();

        if (Number(takeoverRes?.meta?.changes || 0) !== 1) {
          return new Response(
            JSON.stringify({ success: false, code: 'ORDER_PAYMENT_IN_PROGRESS', error: 'Đơn hàng đang được phục hồi bởi một yêu cầu khác.' }),
            { status: 409, headers: CORS_HEADERS }
          );
        }

        const recoveredAttempt = { ...activeAttempt, lease_expires_at: renewedLeaseIso };
        const allChildren = await loadAllChildOrders();

        if (recoveredAttempt.status === 'LOCKED') {
          // Dừng ngay sau lock (chưa trừ ví) -> đóng attempt về COMPENSATED và mở lại đơn để thanh toán tiếp ngay
          await env.DB.batch([
            env.DB.prepare(
              "UPDATE seller_core_payment_attempts SET status = 'COMPENSATED', compensated_at = ?, last_error = 'STALE_LOCK_RECOVERED', updated_at = ? WHERE id = ? AND status = 'LOCKED'"
            ).bind(checkNowIso, checkNowIso, recoveredAttempt.id),
            env.DB.prepare(
              "UPDATE seller_parent_orders SET status = 'PENDING_PAYMENT', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'"
            ).bind(checkNowIso, parentOrder.id),
          ]);
          await releaseVoucherByMeta(env.DB, parentOrder.id, recoveredAttempt.voucher_code, recoveredAttempt.voucher_id);
          parentOrder = { ...parentOrder, status: 'PENDING_PAYMENT' };
        } else if (recoveredAttempt.status === 'FULFILLED') {
          // Đã chốt giao mã xong nhưng treo trước khi chốt SETTLED -> hoàn tất Pha 4
          await env.DB.prepare(
            "UPDATE seller_parent_orders SET status = 'PAID', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'"
          )
            .bind(checkNowIso, parentOrder.id)
            .run()
            .catch(() => {});
          return await finalizeHoldAndSettle(
            recoveredAttempt,
            allChildren,
            Number(recoveredAttempt.amount_core || 0),
            recoveredAttempt.voucher_code || null,
            recoveredAttempt.voucher_id || null,
            Number(recoveredAttempt.voucher_discount_core || 0),
            true
          );
        } else if (recoveredAttempt.status === 'DEBITED') {
          // Đã trừ ví -> kiểm tra xem các đơn con đã giao hay chưa trước khi quyết định tiếp tục Pha 3
          const stillPending = allChildren.filter((c: any) => c.status === 'PENDING_PAYMENT');
          if (stillPending.length === 0 && allChildren.length > 0) {
            await env.DB.batch([
              env.DB.prepare("UPDATE seller_parent_orders SET status = 'PAID', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'")
                .bind(checkNowIso, parentOrder.id),
              env.DB.prepare("UPDATE seller_core_payment_attempts SET status = 'FULFILLED', fulfilled_at = ?, updated_at = ? WHERE id = ? AND status = 'DEBITED'")
                .bind(checkNowIso, checkNowIso, recoveredAttempt.id),
            ]);
            return await finalizeHoldAndSettle(
              { ...recoveredAttempt, status: 'FULFILLED' },
              allChildren,
              Number(recoveredAttempt.amount_core || 0),
              recoveredAttempt.voucher_code || null,
              recoveredAttempt.voucher_id || null,
              Number(recoveredAttempt.voucher_discount_core || 0),
              true
            );
          }
          // Tiếp tục Pha 3 bằng chính attempt ĐÃ TRỪ TIỀN (không trừ ví lần 2!)
          return await runPhase3Fulfill(
            recoveredAttempt,
            stillPending,
            Number(recoveredAttempt.amount_core || 0),
            recoveredAttempt.voucher_code || null,
            recoveredAttempt.voucher_id || null,
            Number(recoveredAttempt.voucher_discount_core || 0),
            true
          );
        } else if (recoveredAttempt.status === 'COMPENSATING') {
          await compensateDebitedAttempt({
            db: env.DB,
            attempt: recoveredAttempt,
            parentOrderId: parentOrder.id,
            buyerId: buyer.id,
            buyerEmail: String(buyer.email || ''),
            childOrders: allChildren,
            reason: 'STALE_COMPENSATION_RESUMED',
            walletTxCols,
            skipClaimTransition: true,
          });
          parentOrder = { ...parentOrder, status: 'PENDING_PAYMENT' };
        }
      }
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

    // 4. Kiểm tra số dư Core của khách trên bảng members (giữ nguyên SQL cho test race barrier)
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

    const nowIso = new Date().toISOString();
    const leaseExpiresIso = new Date(Date.now() + CORE_PAY_LEASE_MS).toISOString();
    const attemptId = genCryptoId('cpay');
    const voucherCodeVal = claimedPlatformVoucherObj?.voucher?.code || null;
    const voucherIdVal = claimedPlatformVoucherObj?.voucher?.id || null;

    const releaseClaimedVoucher = async () => {
      if (claimedPlatformVoucherObj?.voucher && !claimedPlatformVoucherObj.alreadyRedeemed) {
        await releaseVoucherByMeta(env.DB, parentOrder.id, voucherCodeVal, voucherIdVal);
      }
    };

    // 5A. PHA 1 — Tạo bản ghi lần thanh toán bền vững (LOCKED) + Khóa đơn cha (PENDING_PAYMENT -> PAYING_CORE) nguyên tử
    let lockChanges = 0;
    try {
      const lockBatch: any[] = await env.DB.batch([
        env.DB.prepare(`
          INSERT INTO seller_core_payment_attempts (
            id, parent_order_id, buyer_member_id, amount_core, status,
            voucher_code, voucher_id, voucher_discount_core,
            lease_expires_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'LOCKED', ?, ?, ?, ?, ?, ?)
        `).bind(
          attemptId,
          parentOrder.id,
          buyer.id,
          totalToPay,
          voucherCodeVal,
          voucherIdVal,
          effectivePlatDiscount,
          leaseExpiresIso,
          nowIso,
          nowIso
        ),
        env.DB.prepare(`
          UPDATE seller_parent_orders
          SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAYING_CORE' ELSE NULL END,
              updated_at = ?
          WHERE id = ?
        `).bind(nowIso, parentOrder.id),
      ]);
      lockChanges = Number(lockBatch?.[1]?.meta?.changes || 0);
    } catch {
      lockChanges = 0;
    }

    if (lockChanges !== 1) {
      await releaseClaimedVoucher();
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng đang được thanh toán hoặc đã thay đổi trạng thái ở yêu cầu song song.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // 5B. PHA 2 — Trừ ví Core + Đánh dấu attempt DEBITED + Ghi wallet_transactions trong ĐÚNG 1 db.batch() nguyên tử!
    // Rào NOT NULL trên seller_core_payment_attempts.status hủy sạch cả transaction nếu balance < totalToPay.
    const debitBatchStmts: any[] = [
      env.DB.prepare(`
        UPDATE seller_core_payment_attempts
        SET status = CASE WHEN (SELECT balance FROM members WHERE id = ?) >= ? THEN 'DEBITED' ELSE NULL END,
            debited_at = ?,
            updated_at = ?
        WHERE id = ? AND status = 'LOCKED'
      `).bind(buyer.id, totalToPay, nowIso, nowIso, attemptId),
      env.DB.prepare(`
        UPDATE members
        SET balance = balance - ?, updated_at = ?
        WHERE id = ? AND balance >= ?
      `).bind(totalToPay, nowIso, buyer.id, totalToPay),
    ];

    if (hasWalletTx) {
      const debitTxStmt = buildWalletTxInsert(env.DB, walletTxCols, {
        id: `wtx_core_debit_${attemptId}`,
        memberId: buyer.id,
        memberEmail: String(buyer.email || ''),
        orderId: parentOrder.id,
        type: 'ORDER_PAYMENT',
        status: 'COMPLETED',
        amount: -totalToPay,
        balanceBefore: currentBalance,
        balanceAfter: Math.max(0, currentBalance - totalToPay),
        description: `Thanh toán đơn đa gian hàng ${parentOrder.parent_order_code || parentOrder.id}`,
        createdAt: nowIso,
      });
      if (debitTxStmt) debitBatchStmts.push(debitTxStmt);
    }

    let debitSucceeded = false;
    let debitErrMessage = '';
    try {
      const debitResults: any[] = await env.DB.batch(debitBatchStmts);
      const attemptUpdated = Number(debitResults?.[0]?.meta?.changes || 0) === 1;
      const memberUpdated = Number(debitResults?.[1]?.meta?.changes || 0) === 1;
      debitSucceeded = attemptUpdated && memberUpdated;
    } catch (debitErr: any) {
      debitErrMessage = String(debitErr?.message || '');
      // Phòng trường hợp lỗi mạng mơ hồ sau khi DB đã commit DEBITED -> đọc lại attempt trước khi kết luận!
      const recheck = await env.DB.prepare('SELECT status FROM seller_core_payment_attempts WHERE id = ? LIMIT 1')
        .bind(attemptId)
        .first<{ status?: string }>()
        .catch(() => null);
      if (recheck?.status === 'DEBITED') {
        debitSucceeded = true;
      }
    }

    if (!debitSucceeded) {
      const failIso = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(`
          UPDATE seller_core_payment_attempts
          SET status = 'COMPENSATED', compensated_at = ?, last_error = ?, updated_at = ?
          WHERE id = ? AND status = 'LOCKED'
        `).bind(failIso, (debitErrMessage || 'INSUFFICIENT_BALANCE_OR_RACE').slice(0, 500), failIso, attemptId),
        env.DB.prepare(`
          UPDATE seller_parent_orders
          SET status = 'PENDING_PAYMENT', updated_at = ?
          WHERE id = ? AND status = 'PAYING_CORE'
        `).bind(failIso, parentOrder.id),
      ]).catch(() => {});
      await releaseClaimedVoucher();

      const isConstraintAbort = /not null|constraint|check/i.test(debitErrMessage) || !debitErrMessage;
      return new Response(
        JSON.stringify({
          success: false,
          code: isConstraintAbort ? 'INSUFFICIENT_BALANCE_RACE' : 'DEBIT_FAILED',
          error: isConstraintAbort
            ? 'Số dư không đủ hoặc có giao dịch khác thực hiện song song.'
            : `Lỗi trừ số dư ví Core: ${debitErrMessage}`,
        }),
        { status: isConstraintAbort ? 409 : 500, headers: CORS_HEADERS }
      );
    }

    // 5C. PHA 3 + PHA 4 — Giải mã kho, chốt PAID/SOLD (AND status='RESERVED') + Ghi HOLD idempotent -> SETTLED
    const attemptObj = {
      id: attemptId,
      parent_order_id: parentOrder.id,
      buyer_member_id: buyer.id,
      amount_core: totalToPay,
      status: 'DEBITED',
      voucher_code: voucherCodeVal,
      voucher_id: voucherIdVal,
      voucher_discount_core: effectivePlatDiscount,
      debited_at: nowIso,
      hold_recorded_order_ids_json: '[]',
    };

    return await runPhase3Fulfill(
      attemptObj,
      childOrders,
      totalToPay,
      voucherCodeVal,
      voucherIdVal,
      effectivePlatDiscount,
      false
    );
  } catch (err: any) {
    console.error('[Multi Seller Order Pay Core Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi máy chủ khi thanh toán bằng Ví Core.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
