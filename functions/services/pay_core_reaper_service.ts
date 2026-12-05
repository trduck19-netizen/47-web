/**
 * Pay-Core Orphan SOLD Code & Stale Payment Attempt Reaper (Koda §2 + Muse P1 Lease Ownership)
 *
 * Independent background sweeper invoked by POST /api/cron/billing-sweep:
 * 1. Recovers stale `seller_core_payment_attempts` past `lease_expires_at` (`LOCKED`, `DEBITED`, `COMPENSATING`, `FULFILLED`)
 *    strictly bound by an atomic CAS claim + unique cryptographic `lease_owner_token`:
 *    - Claims ownership via `WHERE id = ? AND status = ? AND lease_expires_at = ? AND lease_expires_at < ?`
 *      and verifies `changes === 1` BEFORE modifying parent order, wallet balance, codes, or vouchers.
 *    - Every db.batch() includes a NOT NULL ownership barrier (`lease_owner_token = ?`) so a lost lease
 *      aborts the entire transaction atomically and never mutates state.
 *    - Durable voucher release: if voucher quota release fails after wallet refund, attempt stays retryable
 *      (`status = 'COMPENSATING', voucher_released_at IS NULL`) and retries voucher release without double refund.
 *    - Error fallback NEVER overwrites terminal `SETTLED` / `COMPENSATED` and strictly requires `lease_owner_token = ?`.
 * 2. Reaps orphaned `seller_codes` stuck in `status = 'SOLD'` past a safe grace window whose linked
 *    `seller_orders` row is missing or in an unpaid/cancelled/expired/failed state with no delivered code.
 * 3. Persists audit trail to `security_logs` (live D1 audit table, with fallback to `admin_audit_logs` in minimal mocks).
 */

import { recordLedgerTransaction } from './marketplace_service';

export const REAPER_LEASE_TTL_MS = 60_000;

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

function genCryptoId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

async function getTableColumnsSafe(db: D1Database, tableName: string): Promise<Set<string>> {
  try {
    const info = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name?: string }>();
    return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

async function ensureAttemptLeaseOwnershipCols(db: D1Database): Promise<Set<string>> {
  const cols = await getTableColumnsSafe(db, 'seller_core_payment_attempts');
  if (cols.size === 0) return cols;
  if (!cols.has('lease_owner_token')) {
    try {
      await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN lease_owner_token TEXT DEFAULT NULL').run();
      cols.add('lease_owner_token');
    } catch {
      // ignore concurrent column add
    }
  }
  if (!cols.has('voucher_released_at')) {
    try {
      await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN voucher_released_at TEXT DEFAULT NULL').run();
      cols.add('voucher_released_at');
    } catch {
      // ignore concurrent column add
    }
  }
  return cols;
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

async function writeReaperAudit(db: D1Database, targetId: string, details: string, severity: 'INFO' | 'WARN' | 'CRITICAL' = 'INFO'): Promise<void> {
  const id = genCryptoId('aud_reap');
  const cleanTarget = targetId.slice(0, 120);
  const cleanDetails = details.slice(0, 500);
  try {
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
         VALUES (?, 'PAY_CORE_REAPER', '', 'PAY_CORE_ORPHAN_REAPER', ?, ?, ?, datetime('now'))`
      )
      .bind(id, cleanTarget, severity, cleanDetails)
      .run();
    return;
  } catch {
    // Fallback for minimal SQLite test schemas that only create admin_audit_logs
  }
  try {
    await db
      .prepare(
        `INSERT INTO admin_audit_logs (id, actor_name, action, target_id, details, created_at)
         VALUES (?, 'PAY_CORE_REAPER', 'PAY_CORE_ORPHAN_REAPER', ?, ?, datetime('now'))`
      )
      .bind(id, cleanTarget, cleanDetails)
      .run();
  } catch (err: any) {
    console.error('[PayCoreReaper] Audit log write failed:', targetId, err?.message || err);
  }
}

async function releaseVoucherOwned(
  db: D1Database,
  parentOrderId: string,
  voucherCode: string | null | undefined,
  voucherId: string | null | undefined
): Promise<{ ok: boolean; released: boolean; error?: string }> {
  const cleanCode = String(voucherCode || '').trim().toUpperCase();
  if (!cleanCode) return { ok: true, released: false };
  try {
    const delV: any = await db
      .prepare('DELETE FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
      .bind(parentOrderId, cleanCode)
      .run();
    const removed = Number(delV?.meta?.changes || 0);
    if (removed > 0 && voucherId) {
      await db
        .prepare('UPDATE vouchers SET usage_count = MAX(0, usage_count - ?) WHERE id = ?')
        .bind(removed, String(voucherId))
        .run();
    }
    return { ok: true, released: removed > 0 };
  } catch (err: any) {
    if (/no such table/i.test(String(err?.message || ''))) {
      return { ok: true, released: false };
    }
    return { ok: false, released: false, error: String(err?.message || 'Voucher release failed') };
  }
}

async function ensureHoldLedgersForParentOwned(
  db: D1Database,
  attemptId: string,
  ownerToken: string,
  childOrders: any[],
  nowIso: string
): Promise<{ ok: boolean; lostLease?: boolean }> {
  try {
    for (const co of childOrders) {
      if (Number(co.seller_receive_core || 0) <= 0) continue;
      // Verify we still hold the lease before writing each HOLD ledger
      const owned = await db
        .prepare("SELECT id FROM seller_core_payment_attempts WHERE id = ? AND lease_owner_token = ? AND status IN ('FULFILLED', 'DEBITED', 'COMPENSATING') LIMIT 1")
        .bind(attemptId, ownerToken)
        .first<{ id?: string }>();
      if (!owned?.id) return { ok: false, lostLease: true };

      const holdTxId = `ledg_hold_${co.id}`;
      const existing = await db
        .prepare('SELECT id FROM seller_ledger WHERE id = ? LIMIT 1')
        .bind(holdTxId)
        .first<{ id?: string }>();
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
    const fin: any = await db
      .prepare(
        `UPDATE seller_core_payment_attempts
         SET status = 'SETTLED', settled_at = ?, updated_at = ?
         WHERE id = ? AND lease_owner_token = ? AND status IN ('FULFILLED', 'DEBITED', 'COMPENSATING')`
      )
      .bind(nowIso, nowIso, attemptId, ownerToken)
      .run();
    if (Number(fin?.meta?.changes || 0) !== 1) {
      return { ok: false, lostLease: true };
    }
    return { ok: true };
  } catch (err: any) {
    console.error('[PayCoreReaper] ensureHoldLedgersForParentOwned error:', attemptId, err?.message || err);
    return { ok: false };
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
  const newLeaseIso = new Date(nowMs + REAPER_LEASE_TTL_MS).toISOString();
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

    const walletTxCols = await getTableColumnsSafe(db, 'wallet_transactions');

    // =========================================================================
    // PHASE 1: Stale `seller_core_payment_attempts` past `lease_expires_at`
    //          Protected by atomic CAS lease claim + unique `lease_owner_token`
    // =========================================================================
    if (tableSet.has('seller_core_payment_attempts') && tableSet.has('seller_parent_orders')) {
      await ensureAttemptLeaseOwnershipCols(db);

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
        const candidateStatus = String(att.status);
        const candidateLease = String(att.lease_expires_at || '');
        const ownerToken = genCryptoId('reap_own');

        // 1. Atomic CAS claim on exact (id, status, lease_expires_at) AND strictly expired (< nowIso)
        const nextClaimStatus = candidateStatus === 'DEBITED' ? 'COMPENSATING' : candidateStatus;
        const claimRes: any = await db
          .prepare(
            `UPDATE seller_core_payment_attempts
             SET status = ?, lease_owner_token = ?, lease_expires_at = ?, updated_at = ?
             WHERE id = ? AND status = ? AND lease_expires_at = ? AND lease_expires_at < ?`
          )
          .bind(nextClaimStatus, ownerToken, newLeaseIso, nowIso, attemptId, candidateStatus, candidateLease, nowIso)
          .run();

        if (Number(claimRes?.meta?.changes || 0) !== 1) {
          // Another Reaper run or live checkout takeover won the lease — stop immediately!
          continue;
        }

        // Branch A: Stale LOCKED (never debited) -> release voucher + reset parent + COMPENSATED atomically
        if (candidateStatus === 'LOCKED') {
          try {
            let voucherReleasedIso: string | null = att.voucher_released_at || null;
            if (att.voucher_code && !voucherReleasedIso) {
              const vr = await releaseVoucherOwned(db, parentOrderId, att.voucher_code, att.voucher_id);
              if (!vr.ok) {
                throw new Error(vr.error || 'Voucher release failed for stale LOCKED attempt');
              }
              voucherReleasedIso = nowIso;
            }
            // Atomic batch with NOT NULL ownership barrier on seller_core_payment_attempts
            await db.batch([
              db
                .prepare(
                  `UPDATE seller_core_payment_attempts
                   SET status = CASE WHEN status = 'LOCKED' AND lease_owner_token = ? THEN 'COMPENSATED' ELSE NULL END,
                       compensated_at = ?, voucher_released_at = COALESCE(voucher_released_at, ?),
                       last_error = 'REAPER_STALE_LOCK_RELEASED', updated_at = ?
                   WHERE id = ?`
                )
                .bind(ownerToken, nowIso, voucherReleasedIso, nowIso, attemptId),
              db
                .prepare(
                  `UPDATE seller_parent_orders
                   SET status = 'PENDING_PAYMENT', updated_at = ?
                   WHERE id = ? AND status = 'PAYING_CORE'
                     AND EXISTS (SELECT 1 FROM seller_core_payment_attempts WHERE id = ? AND lease_owner_token = ? AND status = 'COMPENSATED')`
                )
                .bind(nowIso, parentOrderId, attemptId, ownerToken),
            ]);
            recoveredLocked += 1;
            await writeReaperAudit(db, parentOrderId, `Released stale LOCKED pay-core attempt ${attemptId} (owner=${ownerToken})`);
          } catch (lockErr: any) {
            // Leave lease expired on transient failure unless still owned -> mark error only if still owned & non-terminal
            needsReconciliation += 1;
            await db
              .prepare(
                `UPDATE seller_core_payment_attempts
                 SET last_error = ?, lease_expires_at = ?, updated_at = ?
                 WHERE id = ? AND lease_owner_token = ? AND status = 'LOCKED'`
              )
              .bind(`REAPER_LOCK_RETRY: ${String(lockErr?.message || 'failed').slice(0, 260)}`, nowIso, nowIso, attemptId, ownerToken)
              .run()
              .catch(() => {});
          }
          continue;
        }

        const childRes = await db
          .prepare('SELECT id, seller_id, order_code, status, seller_receive_core FROM seller_orders WHERE parent_order_id = ?')
          .bind(parentOrderId)
          .all<any>();
        const childOrders = childRes.results || [];

        // Branch B: Stale FULFILLED -> finalize HOLD ledgers under our ownerToken
        if (candidateStatus === 'FULFILLED') {
          const settled = await ensureHoldLedgersForParentOwned(db, attemptId, ownerToken, childOrders, nowIso);
          if (settled.ok) {
            settledFulfilled += 1;
            await writeReaperAudit(db, parentOrderId, `Reaper finalized HOLD ledger -> SETTLED for attempt ${attemptId} (owner=${ownerToken})`);
          } else if (!settled.lostLease) {
            needsReconciliation += 1;
          }
          continue;
        }

        // Branch C: DEBITED or COMPENSATING (already claimed as status='COMPENSATING', lease_owner_token=ownerToken)
        // Re-check whether child orders actually committed PAID before compensating!
        const allPaid =
          childOrders.length > 0 &&
          childOrders.every((co: any) => co.status === 'PAID' || co.status === 'DELIVERED' || co.status === 'COMPLETED');
        if (allPaid) {
          await db
            .prepare(
              `UPDATE seller_parent_orders
               SET status = 'PAID', updated_at = ?
               WHERE id = ? AND status = 'PAYING_CORE'
                 AND EXISTS (SELECT 1 FROM seller_core_payment_attempts WHERE id = ? AND lease_owner_token = ?)`
            )
            .bind(nowIso, parentOrderId, attemptId, ownerToken)
            .run();
          const settled = await ensureHoldLedgersForParentOwned(db, attemptId, ownerToken, childOrders, nowIso);
          if (settled.ok) {
            settledFulfilled += 1;
            await writeReaperAudit(db, parentOrderId, `Reaper reconciled already-PAID attempt ${attemptId} -> SETTLED (owner=${ownerToken})`);
          } else if (!settled.lostLease) {
            needsReconciliation += 1;
          }
          continue;
        }

        // Compensate uncommitted DEBITED/COMPENSATING attempt strictly under `ownerToken`
        try {
          const stmts: D1PreparedStatement[] = [];

          // Step C1: Ownership NOT NULL barrier — if another worker took over lease_owner_token, entire batch rolls back!
          stmts.push(
            db
              .prepare(
                `UPDATE seller_core_payment_attempts
                 SET status = CASE WHEN status = 'COMPENSATING' AND lease_owner_token = ? THEN 'COMPENSATING' ELSE NULL END,
                     updated_at = ?
                 WHERE id = ?`
              )
              .bind(ownerToken, nowIso, attemptId)
          );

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
              .first<{ id?: string }>();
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

          // Mark compensated_at checkpoint BEFORE voucher release so retries NEVER double-refund!
          stmts.push(
            db
              .prepare(
                `UPDATE seller_core_payment_attempts
                 SET compensated_at = COALESCE(compensated_at, ?), updated_at = ?
                 WHERE id = ? AND lease_owner_token = ? AND status = 'COMPENSATING'`
              )
              .bind(nowIso, nowIso, attemptId, ownerToken)
          );

          await db.batch(stmts);

          // Step C2: Durable Voucher Release under the same ownership contract
          let voucherReleasedIso: string | null = att.voucher_released_at || null;
          if (att.voucher_code && !voucherReleasedIso) {
            const vr = await releaseVoucherOwned(db, parentOrderId, att.voucher_code, att.voucher_id);
            if (!vr.ok) {
              // Keep attempt retryable in COMPENSATING (already refunded safely via compensated_at + refundTxId)
              await db
                .prepare(
                  `UPDATE seller_core_payment_attempts
                   SET last_error = ?, lease_expires_at = ?, updated_at = ?
                   WHERE id = ? AND lease_owner_token = ? AND status = 'COMPENSATING'`
                )
                .bind(`REAPER_VOUCHER_RETRY: ${String(vr.error || 'failed').slice(0, 260)}`, nowIso, nowIso, attemptId, ownerToken)
                .run();
              needsReconciliation += 1;
              await writeReaperAudit(
                db,
                parentOrderId,
                `Refunded attempt ${attemptId} (owner=${ownerToken}) but voucher release failed (${vr.error}); queued for retry`,
                'WARN'
              );
              continue;
            }
            voucherReleasedIso = nowIso;
          }

          // Step C3: Finalize terminal COMPENSATED + restore parent order atomically under `ownerToken`
          await db.batch([
            db
              .prepare(
                `UPDATE seller_core_payment_attempts
                 SET status = CASE WHEN status = 'COMPENSATING' AND lease_owner_token = ? THEN 'COMPENSATED' ELSE NULL END,
                     compensated_at = COALESCE(compensated_at, ?),
                     voucher_released_at = COALESCE(voucher_released_at, ?),
                     last_error = 'REAPER_COMPENSATED',
                     updated_at = ?
                 WHERE id = ?`
              )
              .bind(ownerToken, nowIso, voucherReleasedIso, nowIso, attemptId),
            db
              .prepare(
                `UPDATE seller_parent_orders
                 SET status = 'PENDING_PAYMENT', updated_at = ?
                 WHERE id = ? AND status = 'PAYING_CORE'
                   AND EXISTS (SELECT 1 FROM seller_core_payment_attempts WHERE id = ? AND lease_owner_token = ? AND status = 'COMPENSATED')`
              )
              .bind(nowIso, parentOrderId, attemptId, ownerToken),
          ]);

          compensatedDebited += 1;
          await writeReaperAudit(
            db,
            parentOrderId,
            `Compensated stale ${candidateStatus} attempt ${attemptId} (owner=${ownerToken}, refunded=${alreadyRefunded ? 0 : amountToRefund} Core)`
          );
        } catch (compErr: any) {
          // Verify whether we lost lease (e.g. another process already finished SETTLED/COMPENSATED)
          const cur = await db
            .prepare('SELECT status, lease_owner_token FROM seller_core_payment_attempts WHERE id = ? LIMIT 1')
            .bind(attemptId)
            .first<{ status?: string; lease_owner_token?: string }>()
            .catch(() => null);
          if (cur && (cur.lease_owner_token !== ownerToken || cur.status === 'SETTLED' || cur.status === 'COMPENSATED')) {
            // Lost lease or terminal state reached by winning owner — DO NOT overwrite!
            continue;
          }
          needsReconciliation += 1;
          await db
            .prepare(
              `UPDATE seller_core_payment_attempts
               SET status = 'NEEDS_RECONCILIATION', last_error = ?, updated_at = ?
               WHERE id = ? AND lease_owner_token = ? AND status NOT IN ('SETTLED', 'COMPENSATED')`
            )
            .bind(`REAPER_ERROR: ${String(compErr?.message || 'comp failed').slice(0, 300)}`, nowIso, attemptId, ownerToken)
            .run()
            .catch((markErr) => {
              console.error('[PayCoreReaper] Failed marking NEEDS_RECONCILIATION:', attemptId, markErr);
            });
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
