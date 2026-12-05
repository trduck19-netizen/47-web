/**
 * Pay-Core Orphan SOLD Code & Stale Payment Attempt Reaper (Koda §2 / Anti P1 #1)
 *
 * Independent background sweeper invoked by POST /api/cron/billing-sweep:
 * 1. Recovers stale `seller_core_payment_attempts` past `lease_expires_at` (`LOCKED`, `DEBITED`, `COMPENSATING`, `FULFILLED`).
 * 2. Reaps orphaned `seller_codes` stuck in `status = 'SOLD'` past a safe grace window whose linked
 *    `seller_orders` row is missing or in an unpaid/cancelled/expired/failed state with no delivered code:
 *    - Order missing / CANCELLED / EXPIRED / FAILED -> restores code `SOLD -> IN_STOCK` (`order_id = NULL, sold_at = NULL`).
 *    - Order still PENDING_PAYMENT -> restores code `SOLD -> RESERVED` (`sold_at = NULL`).
 * 3. Logs every recovery action to `admin_audit_logs` (`action = 'PAY_CORE_ORPHAN_REAPER'`).
 */

import { recordLedgerTransaction } from './marketplace_service';

export interface PayCoreReaperResult {
  ok: boolean;
  skipped?: boolean;
  recovered_locked: number;
  compensated_debited: number;
  settled_fulfilled: number;
  reaped_sold_to_instock: number;
  reaped_sold_to_reserved: number;
  needs_reconciliation: number;
  total_reaped: number;
  error?: string;
}

function genAuditId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function getWalletTxColumnsSafe(db: D1Database): Promise<Set<string>> {
  try {
    const info = await db.prepare('PRAGMA table_info(wallet_transactions)').all<{ name?: string }>();
    return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

function buildRefundWalletTxStmt(
  db: D1Database,
  cols: Set<string>,
  tx: {
    id: string;
    memberId: string;
    memberEmail: string;
    orderId: string;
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
  push('type', 'ORDER_REFUND');
  push('status', 'COMPLETED');
  push('amount', tx.amount);
  push('balance_before', tx.balanceBefore);
  push('balance_after', tx.balanceAfter);
  push('description', tx.description);
  push('note', tx.description);
  push('created_at', tx.createdAt);
  if (fields.length === 0) return null;
  return db
    .prepare(`INSERT INTO wallet_transactions (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`)
    .bind(...values);
}

async function writeReaperAudit(db: D1Database, targetId: string, details: string): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO admin_audit_logs (id, actor_name, action, target_id, details, created_at)
         VALUES (?, 'PAY_CORE_REAPER', 'PAY_CORE_ORPHAN_REAPER', ?, ?, datetime('now'))`
      )
      .bind(genAuditId('aud_reap'), targetId.slice(0, 120), details.slice(0, 500))
      .run();
  } catch {
    // admin_audit_logs optional in minimal schemas
  }
}

async function ensureHoldLedgersForParent(
  db: D1Database,
  attemptId: string,
  childOrders: any[],
  nowIso: string
): Promise<boolean> {
  try {
    for (const co of childOrders) {
      if (Number(co.seller_receive_core || 0) <= 0) continue;
      const holdTxId = `ledg_hold_${co.id}`;
      const existing = await db
        .prepare('SELECT id FROM seller_ledger WHERE id = ? LIMIT 1')
        .bind(holdTxId)
        .first<{ id?: string }>()
        .catch(() => null);
      if (existing?.id) continue;
      await recordLedgerTransaction(db, {
        idempotencyId: holdTxId,
        sellerId: String(co.seller_id),
        orderId: String(co.id),
        type: 'HOLD',
        amountCore: Number(co.seller_receive_core || 0),
        actor: 'PAY_CORE_REAPER',
        reason: `Reaper đối soát HOLD đơn hàng ${co.order_code || co.id}`,
      });
    }
    await db
      .prepare("UPDATE seller_core_payment_attempts SET status = 'SETTLED', settled_at = ?, updated_at = ? WHERE id = ?")
      .bind(nowIso, nowIso, attemptId)
      .run();
    return true;
  } catch {
    return false;
  }
}

export async function reapOrphanPayCoreAndSoldCodes(
  db: D1Database,
  opts: { limit?: number; graceMinutes?: number; nowMs?: number } = {}
): Promise<PayCoreReaperResult> {
  const limit = Math.max(1, Math.min(100, Math.round(Number(opts.limit ?? 30))));
  const graceMinutes = Math.max(1, Math.min(1440, Math.round(Number(opts.graceMinutes ?? 10))));
  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const cutoffIso = new Date(nowMs - graceMinutes * 60 * 1000).toISOString();
  const cutoffSqlite = cutoffIso.replace('T', ' ').slice(0, 19);

  let recoveredLocked = 0;
  let compensatedDebited = 0;
  let settledFulfilled = 0;
  let reapedSoldToInstock = 0;
  let reapedSoldToReserved = 0;
  let needsReconciliation = 0;

  try {
    const tablesRes = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('seller_codes', 'seller_orders', 'seller_parent_orders', 'seller_core_payment_attempts')"
      )
      .all<{ name?: string }>();
    const tableSet = new Set((tablesRes.results || []).map((r) => String(r.name || '')));
    if (!tableSet.has('seller_codes') || !tableSet.has('seller_orders')) {
      return {
        ok: true,
        skipped: true,
        recovered_locked: 0,
        compensated_debited: 0,
        settled_fulfilled: 0,
        reaped_sold_to_instock: 0,
        reaped_sold_to_reserved: 0,
        needs_reconciliation: 0,
        total_reaped: 0,
      };
    }

    const walletTxCols = await getWalletTxColumnsSafe(db);

    // =========================================================================
    // PHASE 1: Stale `seller_core_payment_attempts` past `lease_expires_at`
    // =========================================================================
    if (tableSet.has('seller_core_payment_attempts') && tableSet.has('seller_parent_orders')) {
      const staleRes = await db
        .prepare(
          `SELECT * FROM seller_core_payment_attempts
           WHERE status IN ('LOCKED', 'DEBITED', 'FULFILLED', 'COMPENSATING')
             AND lease_expires_at < ?
           ORDER BY updated_at ASC
           LIMIT ?`
        )
        .bind(nowIso, limit)
        .all<any>();

      for (const att of staleRes.results || []) {
        const attemptId = String(att.id);
        const parentOrderId = String(att.parent_order_id);
        const buyerId = String(att.buyer_member_id);

        if (att.status === 'LOCKED') {
          await db.batch([
            db
              .prepare("UPDATE seller_parent_orders SET status = 'PENDING_PAYMENT', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'")
              .bind(nowIso, parentOrderId),
            db
              .prepare("UPDATE seller_core_payment_attempts SET status = 'COMPENSATED', compensated_at = ?, last_error = 'REAPER_STALE_LOCK_RELEASED', updated_at = ? WHERE id = ? AND status = 'LOCKED'")
              .bind(nowIso, nowIso, attemptId),
          ]);
          recoveredLocked += 1;
          await writeReaperAudit(db, parentOrderId, `Released stale LOCKED pay-core attempt ${attemptId}`);
          continue;
        }

        const childRes = await db
          .prepare('SELECT id, seller_id, order_code, status, seller_receive_core FROM seller_orders WHERE parent_order_id = ?')
          .bind(parentOrderId)
          .all<any>();
        const childOrders = childRes.results || [];

        if (att.status === 'FULFILLED') {
          const settled = await ensureHoldLedgersForParent(db, attemptId, childOrders, nowIso);
          if (settled) {
            settledFulfilled += 1;
            await writeReaperAudit(db, parentOrderId, `Reaper finalized HOLD ledger -> SETTLED for attempt ${attemptId}`);
          } else {
            needsReconciliation += 1;
          }
          continue;
        }

        // DEBITED or COMPENSATING: verify if child orders actually committed PAID
        const allPaid = childOrders.length > 0 && childOrders.every((co: any) => co.status === 'PAID' || co.status === 'DELIVERED' || co.status === 'COMPLETED');
        if (allPaid) {
          await db
            .prepare("UPDATE seller_parent_orders SET status = 'PAID', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'")
            .bind(nowIso, parentOrderId)
            .run();
          const settled = await ensureHoldLedgersForParent(db, attemptId, childOrders, nowIso);
          if (settled) {
            settledFulfilled += 1;
            await writeReaperAudit(db, parentOrderId, `Reaper reconciled already-PAID attempt ${attemptId} -> SETTLED`);
          } else {
            needsReconciliation += 1;
          }
          continue;
        }

        // Compensate uncommitted DEBITED/COMPENSATING attempt idempotently
        try {
          const claim = await db
            .prepare(
              `UPDATE seller_core_payment_attempts
               SET status = 'COMPENSATING', last_error = 'REAPER_COMPENSATING_STALE_DEBIT', updated_at = ?
               WHERE id = ? AND status IN ('DEBITED', 'COMPENSATING')`
            )
            .bind(nowIso, attemptId)
            .run();
          if (Number(claim.meta?.changes || 0) !== 1) continue;

          const stmts: D1PreparedStatement[] = [];
          for (const co of childOrders) {
            stmts.push(
              db
                .prepare("UPDATE seller_codes SET status = 'RESERVED', sold_at = NULL, updated_at = ? WHERE order_id = ? AND status = 'SOLD'")
                .bind(nowIso, co.id),
              db
                .prepare("UPDATE seller_orders SET status = 'PENDING_PAYMENT', delivered_code = NULL, updated_at = ? WHERE id = ? AND status IN ('PAID', 'PROCESSING')")
                .bind(nowIso, co.id)
            );
          }

          const refundTxId = `wtx_core_refund_${attemptId}`;
          const amountToRefund = Number(att.amount_core || 0);
          let alreadyRefunded = Boolean(att.compensated_at);
          if (!alreadyRefunded && walletTxCols.size > 0) {
            const ex = await db
              .prepare('SELECT id FROM wallet_transactions WHERE id = ? LIMIT 1')
              .bind(refundTxId)
              .first<{ id?: string }>()
              .catch(() => null);
            if (ex?.id) alreadyRefunded = true;
          }

          if (!alreadyRefunded && amountToRefund > 0) {
            const mem = await db
              .prepare('SELECT balance, email FROM members WHERE id = ? LIMIT 1')
              .bind(buyerId)
              .first<{ balance?: number; email?: string }>();
            const balBefore = Number(mem?.balance ?? 0);
            const balAfter = balBefore + amountToRefund;
            stmts.push(
              db.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?').bind(amountToRefund, nowIso, buyerId)
            );
            const txStmt = buildRefundWalletTxStmt(db, walletTxCols, {
              id: refundTxId,
              memberId: buyerId,
              memberEmail: String(mem?.email || ''),
              orderId: parentOrderId,
              amount: amountToRefund,
              balanceBefore: balBefore,
              balanceAfter: balAfter,
              description: `Reaper hoàn tiền tự động do sự cố giao đơn đa gian hàng (${parentOrderId})`,
              createdAt: nowIso,
            });
            if (txStmt) stmts.push(txStmt);
          }

          stmts.push(
            db
              .prepare("UPDATE seller_parent_orders SET status = 'PENDING_PAYMENT', updated_at = ? WHERE id = ? AND status = 'PAYING_CORE'")
              .bind(nowIso, parentOrderId),
            db
              .prepare("UPDATE seller_core_payment_attempts SET status = 'COMPENSATED', compensated_at = ?, last_error = 'REAPER_COMPENSATED', updated_at = ? WHERE id = ? AND status = 'COMPENSATING'")
              .bind(nowIso, nowIso, attemptId)
          );

          await db.batch(stmts);

          // Release platform voucher slot if claimed
          if (att.voucher_code) {
            const delV = await db
              .prepare('DELETE FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
              .bind(parentOrderId, String(att.voucher_code).toUpperCase())
              .run()
              .catch(() => ({ meta: { changes: 0 } }));
            if (Number((delV as any)?.meta?.changes || 0) > 0 && att.voucher_id) {
              await db
                .prepare('UPDATE vouchers SET usage_count = MAX(0, usage_count - 1) WHERE id = ?')
                .bind(att.voucher_id)
                .run()
                .catch(() => {});
            }
          }

          compensatedDebited += 1;
          await writeReaperAudit(db, parentOrderId, `Compensated stale DEBITED attempt ${attemptId} (refunded ${alreadyRefunded ? 0 : amountToRefund} Core)`);
        } catch (compErr: any) {
          needsReconciliation += 1;
          await db
            .prepare("UPDATE seller_core_payment_attempts SET status = 'NEEDS_RECONCILIATION', last_error = ?, updated_at = ? WHERE id = ?")
            .bind(`REAPER_ERROR: ${String(compErr?.message || 'comp failed').slice(0, 300)}`, nowIso, attemptId)
            .run()
            .catch(() => {});
        }
      }
    }

    // =========================================================================
    // PHASE 2: Direct Orphan `seller_codes` stuck in `status = 'SOLD'` past grace window
    // =========================================================================
    const orphanCodesRes = await db
      .prepare(
        `SELECT sc.id AS code_id, sc.order_id, sc.updated_at, sc.sold_at,
                so.id AS linked_order_id, so.status AS order_status, so.delivered_code
         FROM seller_codes sc
         LEFT JOIN seller_orders so ON so.id = sc.order_id
         WHERE sc.status = 'SOLD'
           AND sc.deleted_at IS NULL
           AND (sc.updated_at < ? OR sc.updated_at < ?)
           AND (
             so.id IS NULL
             OR (
               so.status IN ('PENDING_PAYMENT', 'CANCELLED', 'EXPIRED', 'FAILED')
               AND (so.delivered_code IS NULL OR TRIM(so.delivered_code) = '')
             )
           )
         ORDER BY sc.updated_at ASC
         LIMIT ?`
      )
      .bind(cutoffIso, cutoffSqlite, limit)
      .all<any>();

    const recoveredToInstockIds: string[] = [];
    const recoveredToReservedIds: string[] = [];

    for (const row of orphanCodesRes.results || []) {
      const codeId = String(row.code_id);
      if (row.linked_order_id && row.order_status === 'PENDING_PAYMENT') {
        const upd = await db
          .prepare("UPDATE seller_codes SET status = 'RESERVED', sold_at = NULL, updated_at = ? WHERE id = ? AND status = 'SOLD'")
          .bind(nowIso, codeId)
          .run();
        if (Number(upd.meta?.changes || 0) === 1) {
          reapedSoldToReserved += 1;
          recoveredToReservedIds.push(codeId);
        }
      } else {
        // Missing order OR CANCELLED/EXPIRED/FAILED with no delivered code -> release back to IN_STOCK
        const upd = await db
          .prepare("UPDATE seller_codes SET status = 'IN_STOCK', order_id = NULL, sold_at = NULL, updated_at = ? WHERE id = ? AND status = 'SOLD'")
          .bind(nowIso, codeId)
          .run();
        if (Number(upd.meta?.changes || 0) === 1) {
          reapedSoldToInstock += 1;
          recoveredToInstockIds.push(codeId);
        }
      }
    }

    if (recoveredToInstockIds.length > 0 || recoveredToReservedIds.length > 0) {
      await writeReaperAudit(
        db,
        recoveredToInstockIds[0] || recoveredToReservedIds[0],
        `Reaped orphan SOLD codes: to_instock=${recoveredToInstockIds.length} [${recoveredToInstockIds.slice(0, 10).join(',')}], to_reserved=${recoveredToReservedIds.length} [${recoveredToReservedIds.slice(0, 10).join(',')}]`
      );
    }

    const totalReaped =
      recoveredLocked + compensatedDebited + settledFulfilled + reapedSoldToInstock + reapedSoldToReserved;

    return {
      ok: needsReconciliation === 0,
      recovered_locked: recoveredLocked,
      compensated_debited: compensatedDebited,
      settled_fulfilled: settledFulfilled,
      reaped_sold_to_instock: reapedSoldToInstock,
      reaped_sold_to_reserved: reapedSoldToReserved,
      needs_reconciliation: needsReconciliation,
      total_reaped: totalReaped,
    };
  } catch (err: any) {
    return {
      ok: false,
      recovered_locked: recoveredLocked,
      compensated_debited: compensatedDebited,
      settled_fulfilled: settledFulfilled,
      reaped_sold_to_instock: reapedSoldToInstock,
      reaped_sold_to_reserved: reapedSoldToReserved,
      needs_reconciliation: needsReconciliation,
      total_reaped:
        recoveredLocked + compensatedDebited + settledFulfilled + reapedSoldToInstock + reapedSoldToReserved,
      error: String(err?.message || 'Pay-core orphan reaper failed'),
    };
  }
}
