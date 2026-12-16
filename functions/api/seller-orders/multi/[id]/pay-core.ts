import { verifyMemberAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit, checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import {
  assertPlatformWalletEnabled,
  decryptCode,
  getMarketplaceConfig,
  recordLedgerTransaction,
} from '../../../../services/marketplace_service';
import { calculate3WaySplit } from '../../../../services/seller_affiliate_service';
import { enforceBuyerCheckoutRiskGate } from '../../../../services/scam_risk_service';
import {
  validatePlatformVoucher,
  claimPlatformVoucherSlot,
  recordPlatformVoucherSubsidy,
  releasePlatformVoucherAtomic,
} from '../../../../services/voucher_helper';
import { creditOrderSponsoredAttribution, logSponsoredRoasSyncError } from '../../../../services/sponsored_slots_service';
import { enforceSellerNotExpired } from '../../../../services/seller_lifecycle_service';
import { enforceUserApiPaymentGuard, parseUserAiWalletPermissions } from '../../../../services/user_ai_api_service';
import { checkAnyProductStockDepleted } from '../../../../services/cache_service';
import { completeBountyForPaidOrders } from '../../../../services/buyer_bounty_service';
import {
  getLatestActiveReleaseForProduct,
  prepareIssueDigitalFileGrantStatement,
} from '../../../../services/r2_digital_delivery_service';
import { provisionSellerRemoteMcpItem } from '../../../../services/seller_remote_mcp_service';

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
        lease_owner_token TEXT DEFAULT NULL,
        voucher_released_at TEXT DEFAULT NULL,
        hold_recorded_order_ids_json TEXT NOT NULL DEFAULT '[]',
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    .run();
  try {
    const info = await db.prepare('PRAGMA table_info(seller_core_payment_attempts)').all<{ name?: string }>();
    const existingCols = new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()));
    if (!existingCols.has('lease_owner_token')) {
      await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN lease_owner_token TEXT DEFAULT NULL').run().catch(() => {});
    }
    if (!existingCols.has('voucher_released_at')) {
      await db.prepare('ALTER TABLE seller_core_payment_attempts ADD COLUMN voucher_released_at TEXT DEFAULT NULL').run().catch(() => {});
    }
  } catch {
    // ignore PRAGMA fallback
  }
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

/**
 * Full durable compensation for a DEBITED (or partially COMPENSATING) attempt when Phase 3 fulfillment
 * did NOT commit. Strictly bound to `ownerToken` (`lease_owner_token`) so a lost lease aborts atomically:
 * 1) Releases any SOLD seller_codes belonging to child orders back to RESERVED (Koda §2)
 * 2) Reverts partially updated child seller_orders back to PENDING_PAYMENT
 * 3) Refunds buyer Core balance ONCE (guarded by unique wallet_transactions refund ID + compensated_at)
 * 4) Durably releases claimed platform voucher slot (tracks voucher_released_at; if release fails, stays COMPENSATING for Reaper retry without double refund)
 * 5) Restores seller_parent_orders to PENDING_PAYMENT & marks attempt COMPENSATED (error fallback NEVER overwrites SETTLED/COMPENSATED)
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
  ownerToken?: string | null;
  skipClaimTransition?: boolean;
}): Promise<{ ok: boolean; lostLease?: boolean; error?: string }> {
  const { db, attempt, parentOrderId, buyerId, buyerEmail = '', childOrders, reason, walletTxCols, skipClaimTransition } = params;
  const ownerToken = String(params.ownerToken || attempt?.lease_owner_token || '').trim() || null;
  const hasWalletTx = walletTxCols.size > 0;
  const nowIso = new Date().toISOString();
  const attemptId = String(attempt.id);
  const amountToRefund = Number(attempt.amount_core || 0);

  try {
    if (!skipClaimTransition) {
      const claimComp: any = ownerToken
        ? await db
            .prepare(`
              UPDATE seller_core_payment_attempts
              SET status = 'COMPENSATING', last_error = ?, updated_at = ?
              WHERE id = ? AND status = 'DEBITED' AND (lease_owner_token IS NULL OR lease_owner_token = ?)
            `)
            .bind(reason.slice(0, 500), nowIso, attemptId, ownerToken)
            .run()
        : await db
            .prepare(`
              UPDATE seller_core_payment_attempts
              SET status = 'COMPENSATING', last_error = ?, updated_at = ?
              WHERE id = ? AND status = 'DEBITED'
            `)
            .bind(reason.slice(0, 500), nowIso, attemptId)
            .run();
      if (Number(claimComp?.meta?.changes || 0) !== 1) {
        return { ok: false, lostLease: true, error: 'Attempt already claimed for compensation or lease lost.' };
      }
    }

    const compStmts: any[] = [];

    // 0. Rào NOT NULL chủ sở hữu lease: nếu Reaper/request khác đã chiếm lease_owner_token thì rollback toàn batch!
    if (ownerToken) {
      compStmts.push(
        db
          .prepare(`
            UPDATE seller_core_payment_attempts
            SET status = CASE WHEN status = 'COMPENSATING' AND (lease_owner_token IS NULL OR lease_owner_token = ?) THEN 'COMPENSATING' ELSE NULL END,
                updated_at = ?
            WHERE id = ?
          `)
          .bind(ownerToken, nowIso, attemptId)
      );
    }

    // 1. Nhả toàn bộ mã đã chuyển SOLD về lại RESERVED cho các đơn con kênh CORE (tuyệt đối KHÔNG chạm đơn anh em DIRECT_* đã PAID)
    const coreSiblingOrders = childOrders.filter((co: any) => {
      const ch = String(co?.payment_channel || 'CORE').toUpperCase();
      return (
        ch !== 'DIRECT_SEPAY' &&
        ch !== 'DIRECT_MOMO' &&
        ch !== 'DIRECT_CRYPTO' &&
        ch !== 'DIRECT_ALIPAY' &&
        ch !== 'DIRECT_UNIVERSAL_QR'
      );
    });
    for (const co of coreSiblingOrders) {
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
              AND UPPER(COALESCE(payment_channel, 'CORE')) NOT IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR')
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

    // Đánh dấu mốc compensated_at trước bước nhả voucher để retry không bao giờ hoàn tiền 2 lần
    compStmts.push(
      ownerToken
        ? db
            .prepare(`
              UPDATE seller_core_payment_attempts
              SET compensated_at = COALESCE(compensated_at, ?), updated_at = ?
              WHERE id = ? AND status = 'COMPENSATING' AND (lease_owner_token IS NULL OR lease_owner_token = ?)
            `)
            .bind(nowIso, nowIso, attemptId, ownerToken)
        : db
            .prepare(`
              UPDATE seller_core_payment_attempts
              SET compensated_at = COALESCE(compensated_at, ?), updated_at = ?
              WHERE id = ? AND status = 'COMPENSATING'
            `)
            .bind(nowIso, nowIso, attemptId)
    );

    await db.batch(compStmts);

    // 3+4. Nhả mã voucher + chốt COMPENSATED + khôi phục đơn cha nguyên tử trong 1 db.batch() duy nhất (Muse M1).
    // Nếu lỗi tạm thời: giữ nguyên status = COMPENSATING + compensated_at (không hoàn tiền lần 2) để Reaper thử lại!
    const vr = await releasePlatformVoucherAtomic(db, {
      parentOrderId,
      voucherCode: attempt.voucher_code,
      voucherId: attempt.voucher_id,
      alreadyReleasedAt: attempt.voucher_released_at || null,
      attemptId,
      ownerToken,
      allowedStatuses: ['COMPENSATING'],
      finalizeCompensated: true,
      lastError: reason.slice(0, 500),
      nowIso,
    });
    if (vr.lostLease) {
      return { ok: false, lostLease: true, error: vr.error || 'Lease lost or attempt already finalized.' };
    }
    if (!vr.ok) {
      await db
        .prepare(`
          UPDATE seller_core_payment_attempts
          SET last_error = ?, lease_expires_at = ?, updated_at = ?
          WHERE id = ? AND status = 'COMPENSATING' AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
        `)
        .bind(`VOUCHER_RELEASE_RETRY: ${String(vr.error || 'failed').slice(0, 260)}`, nowIso, nowIso, attemptId, ownerToken, ownerToken)
        .run()
        .catch(() => {});
      return { ok: false, error: vr.error || 'Voucher release failed; queued for reaper retry.' };
    }
    return { ok: true };
  } catch (compErr: any) {
    const compMsg = String(compErr?.message || 'Compensation failed').slice(0, 500);
    // Tuyệt đối không ghi đè trạng thái kết thúc (SETTLED / COMPENSATED) và bắt buộc khớp lease_owner_token!
    const currentAtt = await db
      .prepare('SELECT status, lease_owner_token FROM seller_core_payment_attempts WHERE id = ? LIMIT 1')
      .bind(attemptId)
      .first<{ status?: string; lease_owner_token?: string | null }>()
      .catch(() => null);
    if (
      currentAtt &&
      (currentAtt.status === 'SETTLED' ||
        currentAtt.status === 'COMPENSATED' ||
        (ownerToken && currentAtt.lease_owner_token && currentAtt.lease_owner_token !== ownerToken))
    ) {
      return { ok: false, lostLease: true, error: 'Lease lost or attempt already finalized.' };
    }
    await db
      .prepare(`
        UPDATE seller_core_payment_attempts
        SET status = 'NEEDS_RECONCILIATION', last_error = ?, updated_at = ?
        WHERE id = ? AND status IN ('DEBITED', 'COMPENSATING')
          AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
      `)
      .bind(`COMPENSATION_ERROR: ${compMsg}`, new Date().toISOString(), attemptId, ownerToken, ownerToken)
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

    // 1. ISSUE-424: Xác thực người mua (401) TRƯỚC công tắc Ví Sàn (503) & schema/expiry
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập để thanh toán đơn hàng bằng ví Core.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }
    const buyer = auth.member;

    const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
    if (walletGateRes) return walletGateRes;

    await ensureMarketplaceSchema(env.DB);
    await ensureCorePayAttemptsSchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

    // 1.5. Personal User API Pre-flight Payment Switch Check (block early if payment/auto_approve OFF)
    const prePayGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 0,
      endpoint: '/api/seller-orders/multi/pay-core',
    });
    if (!prePayGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: prePayGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: prePayGuard.error,
        }),
        { status: prePayGuard.status || 403, headers: CORS_HEADERS }
      );
    }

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

    const payReqBody: any = await request.json().catch(() => ({}));

    const [spColsInfo, sellerColsInfo, soColsInfo, extraTblRes] = await Promise.all([
      env.DB.prepare('PRAGMA table_info(seller_products)').all<{ name?: string }>().catch(() => ({ results: [] as any[] })),
      env.DB.prepare('PRAGMA table_info(sellers)').all<{ name?: string }>().catch(() => ({ results: [] as any[] })),
      env.DB.prepare('PRAGMA table_info(seller_orders)').all<{ name?: string }>().catch(() => ({ results: [] as any[] })),
      env.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('seller_product_digital_configs', 'seller_affiliate_listings', 'seller_affiliate_partnerships', 'order_risk_acknowledgements')"
      )
        .all<{ name?: string }>()
        .catch(() => ({ results: [] as any[] })),
    ]);
    const spCols = new Set((spColsInfo?.results || []).map((c: any) => String(c?.name || '').toLowerCase()).filter(Boolean));
    const sellerCols = new Set((sellerColsInfo?.results || []).map((c: any) => String(c?.name || '').toLowerCase()).filter(Boolean));
    const soCols = new Set((soColsInfo?.results || []).map((c: any) => String(c?.name || '').toLowerCase()).filter(Boolean));
    const extraTblSet = new Set((extraTblRes?.results || []).map((r: any) => String(r?.name || '')));
    const hasSpdcTable = extraTblSet.has('seller_product_digital_configs');
    const hasAffBreakdownCol = soCols.has('affiliate_breakdown');
    const warrantyExpr = hasSpdcTable && spCols.has('warranty_hours')
      ? 'COALESCE(spdc.warranty_hours, sp.warranty_hours, 48)'
      : hasSpdcTable
        ? 'COALESCE(spdc.warranty_hours, 48)'
        : spCols.has('warranty_hours')
          ? 'COALESCE(sp.warranty_hours, 48)'
          : '48';
    const childSellerColsSql = [
      sellerCols.has('status') ? 's.status AS seller_status' : "'ACTIVE' AS seller_status",
      sellerCols.has('deleted_at') ? 's.deleted_at AS seller_deleted_at' : 'NULL AS seller_deleted_at',
      sellerCols.has('is_vacation') ? 'COALESCE(s.is_vacation, 0) AS seller_is_vacation' : '0 AS seller_is_vacation',
      sellerCols.has('expires_at') ? 's.expires_at AS seller_expires_at' : 'NULL AS seller_expires_at',
    ].join(', ');
    const childProductColsSql = [
      `${warrantyExpr} AS warranty_hours`,
      spCols.has('is_paused') ? 'sp.is_paused AS product_is_paused' : '0 AS product_is_paused',
      spCols.has('status') ? 'sp.status AS product_status' : "'APPROVED' AS product_status",
      spCols.has('deleted_at') ? 'sp.deleted_at AS product_deleted_at' : 'NULL AS product_deleted_at',
      spCols.has('is_affiliate') ? 'COALESCE(sp.is_affiliate, 0) AS product_is_affiliate' : '0 AS product_is_affiliate',
      spCols.has('origin_product_id') ? 'sp.origin_product_id AS product_origin_product_id' : 'NULL AS product_origin_product_id',
    ].join(', ');
    const childProductJoinsSql = hasSpdcTable
      ? 'LEFT JOIN seller_products sp ON sp.id = so.product_id LEFT JOIN seller_product_digital_configs spdc ON spdc.product_id = so.product_id'
      : 'LEFT JOIN seller_products sp ON sp.id = so.product_id';

    const loadAllChildOrders = async () => {
      const res = await env.DB.prepare(`
        SELECT so.*, s.owner_member_id, s.name as seller_name, ${childSellerColsSql}, ${childProductColsSql}
        FROM seller_orders so
        JOIN sellers s ON so.seller_id = s.id
        ${childProductJoinsSql}
        WHERE so.parent_order_id = ? AND so.deleted_at IS NULL
      `).bind(parentOrder.id).all<any>();
      return res?.results || [];
    };

    const parseVariantShippingFee = (rawVariantJson: unknown): number => {
      if (!rawVariantJson || typeof rawVariantJson !== 'string') return 0;
      try {
        const parsed = JSON.parse(rawVariantJson);
        return Math.max(0, Math.round(Number(parsed?.shipping_fee || 0)));
      } catch {
        return 0;
      }
    };

    const buildDeliveredResultsFromChildren = (rows: any[]) =>
      rows.map((co: any) => {
        const isPhysical = co.product_type === 'physical';
        return {
          id: co.id,
          child_order_id: co.id,
          order_code: co.order_code,
          seller_id: co.seller_id,
          seller_name: co.seller_name || '',
          product_name: co.product_name,
          product_type: isPhysical ? 'physical' : 'digital',
          price_core: co.price_core,
          shipping_fee: isPhysical ? parseVariantShippingFee(co.selected_variant_json) : 0,
          shipping_carrier: isPhysical ? (co.shipping_carrier || null) : null,
          shipping_address: isPhysical ? (co.shipping_address || null) : null,
          tracking_code: isPhysical ? (co.tracking_code || null) : null,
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
        const coCh = String(co?.payment_channel || 'CORE').toUpperCase();
        if (
          coCh === 'DIRECT_SEPAY' ||
          coCh === 'DIRECT_MOMO' ||
          coCh === 'DIRECT_CRYPTO' ||
          coCh === 'DIRECT_ALIPAY' ||
          coCh === 'DIRECT_UNIVERSAL_QR'
        ) {
          continue;
        }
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
      const attemptOwner = String(attemptRow.lease_owner_token || '').trim() || null;
      await env.DB.prepare(`
        UPDATE seller_core_payment_attempts
        SET status = 'SETTLED',
            settled_at = ?,
            hold_recorded_order_ids_json = ?,
            last_error = NULL,
            updated_at = ?
        WHERE id = ? AND status IN ('FULFILLED', 'DEBITED')
          AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
      `)
        .bind(settledIso, JSON.stringify(Array.from(recordedIds)), settledIso, attemptRow.id, attemptOwner, attemptOwner)
        .run();

      await completeBountyForPaidOrders(
        env.DB,
        settledChildren.map((ch: any) => String(ch?.id || '')).filter(Boolean),
        settledIso
      ).catch(() => {});

      // P2 #4: Idempotently credit verified ROAS attribution for paid child orders (1x per order_id)
      await creditOrderSponsoredAttribution({
        db: env.DB,
        parentOrderId: parentOrder.id,
      }).catch((err) =>
        logSponsoredRoasSyncError(env.DB, { operation: 'credit', source: 'pay_core', parentOrderId: parentOrder.id }, err)
      );

      // Post-settlement Seller Telegram Bot owner/low-stock notification hook (non-blocking, skip duplicate on recovery)
      if (!recoveredFlag) {
        try {
          const bySeller = new Map<string, any[]>();
          for (const ch of settledChildren) {
            const sid = String(ch.seller_id || '');
            if (!sid) continue;
            const arr = bySeller.get(sid) || [];
            arr.push(ch);
            bySeller.set(sid, arr);
          }
          if (bySeller.size > 0) {
            const { notifySellerTelegramBotOrderSettled } = await import('../../../../services/seller_telegram_bot_service');
            const { notifySellerDiscordBotOrderSettled } = await import('../../../../services/seller_discord_bot_service');
            for (const [sid, sOrders] of bySeller.entries()) {
              await notifySellerTelegramBotOrderSettled(env.DB, env as any, {
                sellerId: sid,
                orders: sOrders,
                paymentChannel: 'CORE',
              }).catch(() => {});
              await notifySellerDiscordBotOrderSettled(env.DB, env as any, {
                sellerId: sid,
                orders: sOrders,
                paymentChannel: 'CORE',
              }).catch(() => {});
            }
          }
          const { isWebPushConfigured, sendWebPushToMember } = await import('../../../../services/web_push_vapid_service');
          if (isWebPushConfigured(env) && buyer?.id) {
            const pushTask = sendWebPushToMember(env.DB, env, String(buyer.id), {
              title: 'Thanh toán Ví Core thành công',
              body: `Đơn ${parentOrder.parent_order_code || parentOrder.id} đã hoàn tất (${settledChildren.length} mục).`,
              url: '/orders',
              tag: `order-core-${parentOrder.id}`,
            }).catch(() => {});
            if (typeof (context as any)?.waitUntil === 'function') {
              (context as any).waitUntil(pushTask);
            } else {
              void pushTask;
            }
          }
        } catch {}
      }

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

      const canExposePayBalance =
        auth.authSource !== 'USER_API_KEY' ||
        Boolean(
          parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).payment_enabled &&
            parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).wallet_view
        );
      const latestMember = canExposePayBalance
        ? await env.DB.prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
            .bind(buyer.id)
            .first<{ balance: number }>()
        : null;

      const latestBalance = canExposePayBalance ? Number(latestMember?.balance ?? 0) : null;
      const deliveredResults = buildDeliveredResultsFromChildren(settledChildren);

      const anyStockDepleted = await checkAnyProductStockDepleted(
        env.DB,
        settledChildren.map((ch: any) => ch?.product_id)
      );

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
          wallet_hidden: !canExposePayBalance,
          platform_voucher_code: platVoucherCode || null,
          platform_discount_core: platDiscountCore,
          child_orders: deliveredResults,
          orders: deliveredResults,
        }),
        { status: 200, headers: { ...CORS_HEADERS, 'X-Stock-Depleted': anyStockDepleted ? '1' : '0' } }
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
      const remoteMcpPendingProvision: Array<{
        orderId: string;
        sellerId: string;
        productId: string;
        bundleCampaignId: string | null;
        sku: string;
        leaseHours: number;
      }> = [];
      const needsAffRecompute =
        hasAffBreakdownCol &&
        pendingChildren.some((co: any) => Number(co.is_affiliate_order || 0) === 1);
      const phase3MConfig = needsAffRecompute ? await getMarketplaceConfig(env.DB) : null;

      try {
        if (pendingChildren.length === 0) {
          throw new Error('PHASE3_NO_PENDING_CHILDREN');
        }
        const pendingChildIds = pendingChildren.map((co: any) => String(co.id));
        const pendingPlaceholders = pendingChildIds.map(() => '?').join(', ');
        const affReserveGuards: string[] = [];
        const affReserveBinds: any[] = [];
        for (const co of pendingChildren) {
          const preReserved = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
          if (preReserved > 0 && co.owner_member_id) {
            affReserveGuards.push(
              `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL AND ABS(COALESCE(affiliate_wholesale_reserved_core, 0) - ?) < 0.0001)`
            );
            affReserveBinds.push(String(co.id), preReserved);
          }
        }
        const affGuardClause = affReserveGuards.length > 0 ? ` AND ${affReserveGuards.join(' AND ')}` : '';
        batchStatements.push(
          env.DB.prepare(`
            SELECT CASE
              WHEN (SELECT COUNT(*) FROM seller_orders WHERE id IN (${pendingPlaceholders}) AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL) = ?${affGuardClause}
              THEN 1
              ELSE json('{"bad_phase3_entry_invariant')
            END
          `).bind(...pendingChildIds, pendingChildIds.length, ...affReserveBinds)
        );

        for (const co of pendingChildren) {
          const isPhysical = co.product_type === 'physical';
          let recomputedAffBreakdown: string | null = null;
          if (hasAffBreakdownCol && Number(co.is_affiliate_order || 0) === 1 && phase3MConfig) {
            try {
              const origProdId = String(co.product_origin_product_id || '').trim();
              const origProd = origProdId
                ? await env.DB
                    .prepare(
                      'SELECT price_core, resell_discount_pct, resell_commission_pct, resell_map_price, product_type FROM seller_products WHERE id = ? LIMIT 1'
                    )
                    .bind(origProdId)
                    .first<any>()
                    .catch(() => null)
                : null;
              const listing = extraTblSet.has('seller_affiliate_listings')
                ? await env.DB
                    .prepare(
                      'SELECT markup_type, markup_value, price_mode, locked_price FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1'
                    )
                    .bind(co.product_id)
                    .first<any>()
                    .catch(() => null)
                : null;
              if (origProd && listing) {
                const split = calculate3WaySplit({
                  basePrice: Number(origProd.price_core) || 0,
                  markupType: listing.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT',
                  markupValue: Number(listing.markup_value) || 0,
                  discountPct: Number(origProd.resell_discount_pct) || 0,
                  commissionPct: Number(origProd.resell_commission_pct) || 0,
                  isPhysical: isPhysical || String(origProd.product_type || '').toLowerCase() === 'physical',
                  shippingFee: isPhysical ? parseVariantShippingFee(co.selected_variant_json) : 0,
                  mapPrice: Number(origProd.resell_map_price) || 0,
                  priceMode: listing.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA',
                  lockedPrice: listing.locked_price,
                  digitalFeePct: phase3MConfig.affiliate_digital_fee_pct,
                  physicalFeePct: phase3MConfig.affiliate_physical_fee_pct,
                });
                recomputedAffBreakdown = JSON.stringify(split);
              }
            } catch {}
          }
          const affUpdateSql = hasAffBreakdownCol && recomputedAffBreakdown !== null ? ', affiliate_breakdown = ?' : '';
          const affBindVal = hasAffBreakdownCol && recomputedAffBreakdown !== null ? [recomputedAffBreakdown] : [];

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
                    updated_at = ?${affUpdateSql}
                WHERE id = ? AND status = 'PENDING_PAYMENT'
              `).bind(physicalHoldUntil, nowIso, ...affBindVal, co.id),
              env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`)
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
            let isR2File = false;
            let isRemoteMcp = false;
            let remoteMcpSku = '';
            let remoteMcpLeaseHours = 0;
            let r2OriginProductId = '';

            if (!reservedCode && co.product_id) {
              const prodModeRow = await env.DB.prepare(`
                SELECT sp.fulfillment_mode, sp.origin_product_id, sp.sku, sp.billing_mode, sp.billing_interval_hours,
                       sp_orig.fulfillment_mode AS orig_fulfillment_mode,
                       dc.delivery_mode AS digital_delivery_mode
                FROM seller_products sp
                LEFT JOIN seller_products sp_orig ON sp_orig.id = sp.origin_product_id
                LEFT JOIN seller_product_digital_configs dc ON dc.product_id = COALESCE(sp.origin_product_id, sp.id)
                WHERE sp.id = ? LIMIT 1
              `)
                .bind(co.product_id)
                .first<{
                  fulfillment_mode?: string;
                  origin_product_id?: string;
                  sku?: string;
                  billing_mode?: string;
                  billing_interval_hours?: number;
                  orig_fulfillment_mode?: string;
                  digital_delivery_mode?: string;
                }>()
                .catch(async () =>
                  await env.DB.prepare('SELECT fulfillment_mode, origin_product_id FROM seller_products WHERE id = ? LIMIT 1')
                    .bind(co.product_id)
                    .first<{ fulfillment_mode?: string; origin_product_id?: string }>()
                    .catch(() => null)
                );
              const effMode = String((prodModeRow as any)?.orig_fulfillment_mode || prodModeRow?.fulfillment_mode || '').toUpperCase();
              const digMode = String((prodModeRow as any)?.digital_delivery_mode || '').toUpperCase();
              isManualService = effMode === 'MANUAL_SERVICE';
              isR2File = effMode === 'R2_FILE' || digMode === 'R2_FILE';
              isRemoteMcp = effMode === 'REMOTE_MCP' || digMode === 'REMOTE_MCP';
              remoteMcpSku = String((prodModeRow as any)?.sku || '').trim();
              if (String((prodModeRow as any)?.billing_mode || '').toUpperCase() === 'PREPAID_CYCLE') {
                remoteMcpLeaseHours = Math.max(0, Number((prodModeRow as any)?.billing_interval_hours || 0));
              }
              r2OriginProductId = String(prodModeRow?.origin_product_id || '').trim();
            }

            if (isR2File) {
              const targetR2ProductId = r2OriginProductId || String(co.product_id || '');
              const latestRelease = targetR2ProductId
                ? await getLatestActiveReleaseForProduct(env.DB, targetR2ProductId)
                : null;
              if (latestRelease) {
                const grantPrepared = prepareIssueDigitalFileGrantStatement({
                  db: env.DB,
                  orderId: String(co.id),
                  productId: targetR2ProductId,
                  sellerId: String(latestRelease.seller_id || co.seller_id || ''),
                  buyerMemberId: String(co.buyer_member_id || ''),
                  releaseId: latestRelease.id,
                  nowIso,
                });
                const deliveredMarker = `R2_GRANT:${grantPrepared.grantId}`;
                batchStatements.push(
                  env.DB.prepare(`
                    UPDATE seller_orders
                    SET status = 'PAID',
                        delivered_code = ?,
                        payment_method = 'CORE',
                        payment_channel = 'CORE',
                        affiliate_wholesale_reserved_core = 0,
                        pending_manual_code = 0,
                        hold_until = ?,
                        updated_at = ?${affUpdateSql}
                    WHERE id = ? AND status = 'PENDING_PAYMENT'
                  `).bind(deliveredMarker, digitalHoldUntil, nowIso, ...affBindVal, co.id),
                  env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`),
                  grantPrepared.statement
                );
              } else {
                batchStatements.push(
                  env.DB.prepare(`
                    UPDATE seller_orders
                    SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', affiliate_wholesale_reserved_core = 0, pending_manual_code = 1, hold_until = ?, updated_at = ?${affUpdateSql}
                    WHERE id = ? AND status = 'PENDING_PAYMENT'
                  `).bind(digitalHoldUntil, nowIso, ...affBindVal, co.id),
                  env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`)
                );
              }
            } else if (isRemoteMcp) {
              remoteMcpPendingProvision.push({
                orderId: String(co.id),
                sellerId: String(co.seller_id || ''),
                productId: String(co.product_id || '0'),
                bundleCampaignId: co.bundle_campaign_id ? String(co.bundle_campaign_id) : null,
                sku: remoteMcpSku,
                leaseHours: remoteMcpLeaseHours,
              });
              batchStatements.push(
                env.DB.prepare(`
                  UPDATE seller_orders
                  SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', affiliate_wholesale_reserved_core = 0, pending_manual_code = 1, hold_until = ?, updated_at = ?${affUpdateSql}
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                `).bind(digitalHoldUntil, nowIso, ...affBindVal, co.id),
                env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`)
              );
            } else if (isManualService) {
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
                      updated_at = ?${affUpdateSql}
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                `).bind(digitalHoldUntil, nowIso, ...affBindVal, co.id),
                env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`)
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
                    SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', affiliate_wholesale_reserved_core = 0, pending_manual_code = 1, hold_until = ?, updated_at = ?${affUpdateSql}
                    WHERE id = ? AND status = 'PENDING_PAYMENT'
                  `).bind(digitalHoldUntil, nowIso, ...affBindVal, co.id),
                  env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`)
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
                        updated_at = ?${affUpdateSql}
                    WHERE id = ? AND status = 'PENDING_PAYMENT'
                  `).bind(reservedCode?.id || co.code_id, plainCode, digitalHoldUntil, nowIso, ...affBindVal, co.id),
                  env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_child_invariant') END`)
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

        // Only runs atomically inside the same batch whose entry guard verified exact pending status & reserved wholesale core
        for (const co of pendingChildren) {
          const preReserved = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
          if (preReserved > 0 && co.owner_member_id) {
            batchStatements.push(
              env.DB.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
                .bind(preReserved, nowIso, co.owner_member_id),
              env.DB.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_phase3_aff_refund_invariant') END`)
            );
          }
        }

        // Chốt đơn cha từ PAYING_CORE -> PAID & đánh dấu attempt -> FULFILLED trong cùng batch
        // Nếu bất kỳ mã kho nào mất trạng thái RESERVED HOẶC bất kỳ đơn con nào không chuyển sang CORE PAID/PROCESSING HOẶC mất quyền sở hữu lease_owner_token, ràng buộc tự hủy toàn bộ batch!
        const phase3Owner = String(attemptRow.lease_owner_token || '').trim() || null;
        batchStatements.push(
          env.DB.prepare(`
            UPDATE seller_parent_orders
            SET status = 'PAID', payment_method = 'CORE', payment_channel = 'CORE', updated_at = ?
            WHERE id = ? AND status = 'PAYING_CORE'
          `).bind(nowIso, parentOrder.id),
          env.DB.prepare(`
            SELECT CASE
              WHEN (SELECT COUNT(*) FROM seller_orders WHERE id IN (${pendingPlaceholders}) AND payment_channel = 'CORE' AND status IN ('PAID', 'PROCESSING')) = ?
              THEN 1
              ELSE json('{"bad_phase3_exit_children_invariant')
            END
          `).bind(...pendingChildIds, pendingChildIds.length)
        );
        if (claimedReservedCodeChecks.length > 0) {
          const existsClauses = claimedReservedCodeChecks
            .map(() => "EXISTS (SELECT 1 FROM seller_codes WHERE id = ? AND status = 'SOLD' AND order_id = ?)")
            .join(' AND ');
          const checkBinds = claimedReservedCodeChecks.flatMap((c) => [c.codeId, c.childOrderId]);
          batchStatements.push(
            env.DB.prepare(`
              UPDATE seller_core_payment_attempts
              SET status = CASE
                    WHEN status = 'DEBITED'
                     AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
                     AND ${existsClauses}
                    THEN 'FULFILLED'
                    ELSE NULL
                  END,
                  fulfilled_at = ?,
                  updated_at = ?
              WHERE id = ?
            `).bind(phase3Owner, phase3Owner, ...checkBinds, nowIso, nowIso, attemptRow.id)
          );
        } else {
          batchStatements.push(
            env.DB.prepare(`
              UPDATE seller_core_payment_attempts
              SET status = CASE
                    WHEN status = 'DEBITED'
                     AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
                    THEN 'FULFILLED'
                    ELSE NULL
                  END,
                  fulfilled_at = ?,
                  updated_at = ?
              WHERE id = ?
            `).bind(phase3Owner, phase3Owner, nowIso, nowIso, attemptRow.id)
          );
        }

        await env.DB.batch(batchStatements);
      } catch (fulfillErr: any) {
        // Anti P1 #1 + Muse P1: Trước khi hoàn tiền, LUÔN đọc lại trạng thái & lease_owner_token thực tế trong D1!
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

        const expectedOwner = String(attemptRow.lease_owner_token || '').trim() || null;
        if (
          expectedOwner &&
          recheckAttempt?.lease_owner_token &&
          String(recheckAttempt.lease_owner_token) !== expectedOwner
        ) {
          // Đã mất lease cho Reaper hoặc luồng phục hồi mới hơn -> tuyệt đối KHÔNG hoàn tiền đè!
          return new Response(
            JSON.stringify({
              success: false,
              code: 'ORDER_PAYMENT_IN_PROGRESS',
              error: 'Phiên thanh toán đã được chuyển giao cho tiến trình phục hồi an toàn. Vui lòng kiểm tra lại đơn hàng.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }

        // Chưa commit & vẫn giữ quyền lease -> thực thi bù nguyên tử đầy đủ (nhả mã SOLD -> RESERVED + hoàn đơn + hoàn Core 1 lần + nhả voucher)
        await compensateDebitedAttempt({
          db: env.DB,
          attempt: recheckAttempt || attemptRow,
          parentOrderId: parentOrder.id,
          buyerId: buyer.id,
          buyerEmail: String(buyer.email || ''),
          childOrders: pendingChildren,
          reason: String(fulfillErr?.message || 'Phase 3 fulfillment batch error'),
          walletTxCols,
          ownerToken: expectedOwner,
        });
        throw fulfillErr;
      }

      for (const target of remoteMcpPendingProvision) {
        try {
          const expiresAtUnix =
            target.leaseHours > 0 ? Math.floor(Date.now() / 1000) + target.leaseHours * 3600 : null;
          const remoteItemId = target.bundleCampaignId ? `bundle:${target.productId}` : target.productId;
          const provRes = await provisionSellerRemoteMcpItem({
            db: env.DB,
            env,
            sellerId: target.sellerId,
            orderId: target.orderId,
            itemId: remoteItemId,
            sku: target.sku,
            quantity: 1,
            expiresAtUnix,
          });
          if (provRes.ok) {
            const deliveredText = provRes.deliverables.map((d) => d.code_or_token).join('\n');
            await env.DB
              .prepare(
                `UPDATE seller_orders
                 SET delivered_code = ?, pending_manual_code = 0, updated_at = ?
                 WHERE id = ? AND status = 'PAID' AND pending_manual_code = 1`
              )
              .bind(deliveredText, new Date().toISOString(), target.orderId)
              .run()
              .catch(() => {});
          }
        } catch {}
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

    const resolveRestoredParentStatus = (children: any[]): 'PARTIALLY_PAID' | 'PENDING_PAYMENT' =>
      children.some((c: any) =>
        ['PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED'].includes(
          String(c?.status || '').toUpperCase()
        )
      )
        ? 'PARTIALLY_PAID'
        : 'PENDING_PAYMENT';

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
        await env.DB.prepare(`
          UPDATE seller_parent_orders
          SET status = CASE
                WHEN EXISTS (
                  SELECT 1 FROM seller_orders
                  WHERE parent_order_id = seller_parent_orders.id
                    AND UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
                )
                THEN 'PARTIALLY_PAID'
                ELSE 'PENDING_PAYMENT'
              END,
              updated_at = ?
          WHERE id = ? AND status = 'PAYING_CORE'
        `)
          .bind(checkNowIso, parentOrder.id)
          .run();
        const refreshedParent = await env.DB.prepare('SELECT status FROM seller_parent_orders WHERE id = ? LIMIT 1')
          .bind(parentOrder.id)
          .first<{ status?: string }>()
          .catch(() => null);
        parentOrder = { ...parentOrder, status: refreshedParent?.status || 'PENDING_PAYMENT' };
      } else if (activeAttempt.lease_expires_at && activeAttempt.lease_expires_at > checkNowIso) {
        return new Response(
          JSON.stringify({ success: false, code: 'ORDER_PAYMENT_IN_PROGRESS', error: 'Đơn hàng đang được xử lý thanh toán ở một yêu cầu khác.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      } else {
        // Lease đã hết hạn -> giành quyền phục hồi nguyên tử + cấp lease_owner_token mới (chống 2 retry / Reaper giành cùng lúc)
        const renewedLeaseIso = new Date(Date.now() + CORE_PAY_LEASE_MS).toISOString();
        const takeoverOwnerToken = genCryptoId('cpay_own');
        const takeoverRes: any = await env.DB.prepare(`
          UPDATE seller_core_payment_attempts
          SET lease_expires_at = ?, lease_owner_token = ?, updated_at = ?
          WHERE id = ? AND status = ? AND lease_expires_at = ? AND lease_expires_at <= ?
        `)
          .bind(renewedLeaseIso, takeoverOwnerToken, checkNowIso, activeAttempt.id, activeAttempt.status, activeAttempt.lease_expires_at, checkNowIso)
          .run();

        if (Number(takeoverRes?.meta?.changes || 0) !== 1) {
          return new Response(
            JSON.stringify({ success: false, code: 'ORDER_PAYMENT_IN_PROGRESS', error: 'Đơn hàng đang được phục hồi bởi một yêu cầu khác.' }),
            { status: 409, headers: CORS_HEADERS }
          );
        }

        const recoveredAttempt = {
          ...activeAttempt,
          lease_expires_at: renewedLeaseIso,
          lease_owner_token: takeoverOwnerToken,
        };
        const allChildren = await loadAllChildOrders();

        if (recoveredAttempt.status === 'LOCKED') {
          // Dừng ngay sau lock (chưa trừ ví) -> nhả voucher + đóng attempt COMPENSATED + mở lại đơn NGUYÊN TỬ trong 1 db.batch()
          const vr = await releasePlatformVoucherAtomic(env.DB, {
            parentOrderId: parentOrder.id,
            voucherCode: recoveredAttempt.voucher_code,
            voucherId: recoveredAttempt.voucher_id,
            alreadyReleasedAt: recoveredAttempt.voucher_released_at || null,
            attemptId: recoveredAttempt.id,
            ownerToken: takeoverOwnerToken,
            allowedStatuses: ['LOCKED'],
            finalizeCompensated: true,
            lastError: 'STALE_LOCK_RECOVERED',
            nowIso: checkNowIso,
          });
          if (vr.lostLease) {
            return new Response(
              JSON.stringify({ success: false, code: 'ORDER_PAYMENT_IN_PROGRESS', error: 'Đơn hàng đang được phục hồi bởi một yêu cầu khác.' }),
              { status: 409, headers: CORS_HEADERS }
            );
          }
          if (!vr.ok) {
            // Giữ LOCKED với hạn lease mở cho Reaper thử lại — TUYỆT ĐỐI KHÔNG đóng COMPENSATED khi nhả voucher lỗi!
            await env.DB.prepare(
              `UPDATE seller_core_payment_attempts
               SET last_error = ?, lease_expires_at = ?, updated_at = ?
               WHERE id = ? AND status = 'LOCKED' AND lease_owner_token = ?`
            )
              .bind(`VOUCHER_RELEASE_RETRY: ${String(vr.error || 'failed').slice(0, 260)}`, checkNowIso, checkNowIso, recoveredAttempt.id, takeoverOwnerToken)
              .run()
              .catch(() => {});
            return new Response(
              JSON.stringify({
                success: false,
                code: 'VOUCHER_RELEASE_PENDING',
                error: 'Chưa thể giải phóng lượt mã giảm giá từ lần thanh toán cũ. Hệ thống sẽ tự thử lại trong giây lát.',
              }),
              { status: 503, headers: CORS_HEADERS }
            );
          }
          parentOrder = { ...parentOrder, status: resolveRestoredParentStatus(allChildren) };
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
              env.DB.prepare(
                "UPDATE seller_core_payment_attempts SET status = CASE WHEN status = 'DEBITED' AND lease_owner_token = ? THEN 'FULFILLED' ELSE NULL END, fulfilled_at = ?, updated_at = ? WHERE id = ?"
              ).bind(takeoverOwnerToken, checkNowIso, checkNowIso, recoveredAttempt.id),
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
          const compRes = await compensateDebitedAttempt({
            db: env.DB,
            attempt: recoveredAttempt,
            parentOrderId: parentOrder.id,
            buyerId: buyer.id,
            buyerEmail: String(buyer.email || ''),
            childOrders: allChildren,
            reason: 'STALE_COMPENSATION_RESUMED',
            walletTxCols,
            ownerToken: takeoverOwnerToken,
            skipClaimTransition: true,
          });
          if (!compRes.ok) {
            return new Response(
              JSON.stringify({
                success: false,
                code: compRes.lostLease ? 'ORDER_PAYMENT_IN_PROGRESS' : 'COMPENSATION_PENDING',
                error: compRes.lostLease
                  ? 'Đơn hàng đang được phục hồi bởi một yêu cầu khác.'
                  : 'Đơn hàng đang hoàn tất hoàn tiền/giải phóng mã giảm giá từ lần thanh toán trước. Vui lòng thử lại sau giây lát.',
              }),
              { status: compRes.lostLease ? 409 : 503, headers: CORS_HEADERS }
            );
          }
          parentOrder = { ...parentOrder, status: resolveRestoredParentStatus(allChildren) };
        }
      }
    }

    if (parentOrder.status === 'EXPIRED' || parentOrder.status === 'CANCELLED') {
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng đã hết hạn hoặc bị hủy.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3. Tìm các đơn con còn chờ thanh toán (JOIN seller_products + seller_product_digital_configs lấy warranty_hours thật)
    const childOrdersRes = await env.DB.prepare(`
      SELECT so.*, s.owner_member_id, s.name as seller_name, ${childSellerColsSql}, ${childProductColsSql}
      FROM seller_orders so
      JOIN sellers s ON so.seller_id = s.id
      ${childProductJoinsSql}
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

    // 3.1 Hậu kiểm trạng thái sản phẩm, gian hàng, nguồn Affiliate và cổng rủi ro trước khi trừ Ví Core (BL-19 + BL-20)
    const BLOCKED_PROD_STATUSES = new Set([
      'PENDING_REVIEW',
      'REJECTED',
      'SUSPENDED',
      'ADMIN_SUSPENDED',
      'SUPPLIER_DISABLED',
      'HIDDEN',
      'DRAFT',
      'PAUSED',
    ]);
    for (const co of childOrders) {
      const prodStatus = String(co.product_status || 'APPROVED').toUpperCase();
      if (Number(co.product_is_paused || 0) === 1 || co.product_deleted_at || BLOCKED_PROD_STATUSES.has(prodStatus)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PRODUCT_PAUSED_OR_UNAVAILABLE',
            error: `Sản phẩm "${co.product_name || co.product_id}" hiện đã tạm ngưng hoặc không còn mở bán.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const sellerStatus = String(co.seller_status || 'ACTIVE').toUpperCase();
      if (!co.seller_deleted_at) {
        const expCheck = await enforceSellerNotExpired(
          env.DB,
          {
            id: co.seller_id,
            name: co.seller_name,
            owner_member_id: co.owner_member_id,
            status: sellerStatus,
            expires_at: co.seller_expires_at,
          },
          env
        );
        if (!expCheck.allowed) {
          return new Response(
            JSON.stringify({
              success: false,
              code: expCheck.code || 'SELLER_TRIAL_EXPIRED',
              error: expCheck.error || `Gian hàng "${co.seller_name || co.seller_id}" đã hết hạn sử dụng.`,
              error_en: expCheck.error_en,
            }),
            { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
          );
        }
      }
      if (co.seller_deleted_at || (sellerStatus !== 'ACTIVE' && sellerStatus !== 'TRIAL') || Number(co.seller_is_vacation || 0) === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_UNAVAILABLE',
            error: `Gian hàng "${co.seller_name || co.seller_id}" hiện đang tạm nghỉ hoặc ngừng hoạt động.`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const isAffChild = Number(co.is_affiliate_order || 0) === 1 || (Number(co.product_is_affiliate || 0) === 1 && Boolean(co.product_origin_product_id));
      if (isAffChild) {
        let origId = String(co.product_origin_product_id || '').trim();
        if (!origId && co.product_id) {
          const spRow = await env.DB.prepare('SELECT origin_product_id FROM seller_products WHERE id = ? LIMIT 1')
            .bind(co.product_id)
            .first<{ origin_product_id?: string }>()
            .catch(() => null);
          origId = String(spRow?.origin_product_id || '').trim();
        }
        const origProd = origId
          ? await env.DB.prepare(
              `SELECT id, seller_id, status, ${spCols.has('is_paused') ? 'COALESCE(is_paused, 0) AS is_paused' : '0 AS is_paused'}, deleted_at, resell_enabled FROM seller_products WHERE id = ? LIMIT 1`
            )
              .bind(origId)
              .first<any>()
              .catch(() => null)
          : null;
        if (
          origId &&
          (!origProd ||
            origProd.deleted_at ||
            Number(origProd.resell_enabled || 0) !== 1 ||
            Number(origProd.is_paused || 0) === 1 ||
            BLOCKED_PROD_STATUSES.has(String(origProd.status || 'APPROVED').toUpperCase()))
        ) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'SUPPLIER_DISABLED',
              error: `Sản phẩm gốc từ Nhà Cung Cấp của "${co.product_name || co.product_id}" đã tạm ngừng bán lại.`,
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        if (origProd?.seller_id) {
          const supSeller = await env.DB.prepare(
            `SELECT ${sellerCols.has('status') ? 'status' : "'ACTIVE' AS status"}, ${sellerCols.has('deleted_at') ? 'deleted_at' : 'NULL AS deleted_at'}, ${sellerCols.has('is_vacation') ? 'COALESCE(is_vacation, 0) AS is_vacation' : '0 AS is_vacation'} FROM sellers WHERE id = ? LIMIT 1`
          )
            .bind(origProd.seller_id)
            .first<any>()
            .catch(() => null);
          const supStatus = String(supSeller?.status || 'ACTIVE').toUpperCase();
          if (
            !supSeller ||
            supSeller.deleted_at ||
            (supStatus !== 'ACTIVE' && supStatus !== 'TRIAL') ||
            Number(supSeller.is_vacation || 0) === 1
          ) {
            return new Response(
              JSON.stringify({
                success: false,
                code: 'SUPPLIER_DISABLED',
                error: `Gian hàng Nhà Cung Cấp của "${co.product_name || co.product_id}" hiện không mở bán.`,
              }),
              { status: 400, headers: CORS_HEADERS }
            );
          }
        }
        if (extraTblSet.has('seller_affiliate_listings')) {
          const affListing = await env.DB.prepare(
            'SELECT id, partnership_id, status, price_warning FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1'
          )
            .bind(co.product_id)
            .first<any>()
            .catch(() => null);
          if (affListing) {
            if (affListing.status !== 'ACTIVE' || affListing.price_warning === 'ANTI_LOSS_PAUSED') {
              return new Response(
                JSON.stringify({
                  success: false,
                  code: affListing.price_warning === 'ANTI_LOSS_PAUSED' ? 'ANTI_LOSS_PAUSED' : 'AFFILIATE_LISTING_PAUSED',
                  error: `Sản phẩm bán lại "${co.product_name || co.product_id}" hiện đang tạm khóa hoặc ngừng kinh doanh.`,
                }),
                { status: 400, headers: CORS_HEADERS }
              );
            }
            if (affListing.partnership_id && extraTblSet.has('seller_affiliate_partnerships')) {
              const affPart = await env.DB.prepare('SELECT status FROM seller_affiliate_partnerships WHERE id = ? LIMIT 1')
                .bind(affListing.partnership_id)
                .first<{ status?: string }>()
                .catch(() => null);
              if (affPart && affPart.status !== 'APPROVED') {
                return new Response(
                  JSON.stringify({
                    success: false,
                    code: 'PARTNERSHIP_NOT_APPROVED',
                    error: `Liên kết bán lại của "${co.product_name || co.product_id}" không còn hiệu lực.`,
                  }),
                  { status: 400, headers: CORS_HEADERS }
                );
              }
            }
          }
        }
      }
    }

    if (sellerCols.has('deleted_at')) {
      const pendingSellerIds = Array.from(new Set(childOrders.map((co: any) => String(co.seller_id || '').trim()).filter(Boolean)));
      const ackSet = new Set<string>(
        Array.isArray(payReqBody?.risk_acknowledged_seller_ids)
          ? payReqBody.risk_acknowledged_seller_ids.map((s: any) => String(s || '').trim()).filter(Boolean)
          : []
      );
      if (extraTblSet.has('order_risk_acknowledgements')) {
        const ackRows = await env.DB.prepare(
          'SELECT DISTINCT seller_id FROM order_risk_acknowledgements WHERE parent_order_id = ? AND buyer_member_id = ?'
        )
          .bind(parentOrder.id, buyer.id)
          .all<{ seller_id?: string }>()
          .catch(() => ({ results: [] as any[] }));
        for (const r of ackRows?.results || []) {
          if (r?.seller_id) ackSet.add(String(r.seller_id).trim());
        }
      }
      const riskGate = await enforceBuyerCheckoutRiskGate({
        db: env.DB,
        sellerIds: pendingSellerIds,
        acknowledgedSellerIds: Array.from(ackSet),
        acknowledgeHighRisk: Boolean(payReqBody?.acknowledge_high_risk || payReqBody?.acknowledged_high_risk),
      });
      if (!riskGate.allowed) {
        return new Response(
          JSON.stringify({
            success: false,
            error: riskGate.error,
            code: riskGate.code,
            blocked_seller_ids: riskGate.blocked_seller_ids || [],
            requires_ack_seller_ids: riskGate.requires_ack_seller_ids || [],
          }),
          { status: riskGate.httpStatus || 403, headers: CORS_HEADERS }
        );
      }
    }

    const totalBeforePlat = childOrders.reduce((sum: number, co: any) => sum + (Number(co.price_core) || 0), 0);
    const parentPlatDiscount = Math.max(0, Number(parentOrder.platform_discount_core || 0));
    const childPlatDiscountSum = childOrders.reduce(
      (sum: number, co: any) => sum + Math.max(0, Number(co.platform_discount_core || 0)),
      0
    );
    const nonPendingSiblingRow = await env.DB.prepare(`
      SELECT COUNT(*) AS cnt
      FROM seller_orders
      WHERE parent_order_id = ? AND deleted_at IS NULL AND status != 'PENDING_PAYMENT'
    `)
      .bind(parentOrder.id)
      .first<{ cnt?: number }>()
      .catch(() => ({ cnt: 0 }));
    const hasNonPendingSibling = Number(nonPendingSiblingRow?.cnt || 0) > 0;
    const rawEffectivePlatDiscount =
      childPlatDiscountSum > 0
        ? Math.min(parentPlatDiscount > 0 ? parentPlatDiscount : childPlatDiscountSum, childPlatDiscountSum)
        : hasNonPendingSibling
          ? 0
          : parentPlatDiscount;
    const effectivePlatDiscount = Math.min(rawEffectivePlatDiscount, totalBeforePlat);
    const totalToPay = Math.max(1, totalBeforePlat - effectivePlatDiscount);

    // 3.95 Dry-run Quota Check TRƯỚC kiểm tra số dư ví (chống oracle 400 vs 403 dò số dư)
    const dryRunPayGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: totalToPay,
      dryRun: true,
      endpoint: '/api/seller-orders/multi/pay-core',
    });
    if (!dryRunPayGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: dryRunPayGuard.code || 'WALLET_DAILY_LIMIT_EXCEEDED',
          error: dryRunPayGuard.error,
        }),
        { status: dryRunPayGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 4. Kiểm tra số dư Core của khách trên bảng members (giữ nguyên SQL cho test race barrier)
    const memberRow = await env.DB.prepare(`
      SELECT id, balance, email, username FROM members WHERE id = ? LIMIT 1
    `).bind(buyer.id).first<any>();

    const canExposeBalance =
      auth.authSource !== 'USER_API_KEY' ||
      Boolean(
        parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).payment_enabled &&
          parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).wallet_view
      );
    const currentBalance = Number(memberRow?.balance ?? buyer.balance) || 0;
    if (currentBalance < totalToPay) {
      const missing = totalToPay - currentBalance;
      return new Response(
        JSON.stringify(
          canExposeBalance
            ? {
                success: false,
                error: `Số dư ví không đủ. Bạn có ${currentBalance.toLocaleString('vi-VN')} Core, cần ${totalToPay.toLocaleString('vi-VN')} Core (còn thiếu ${missing.toLocaleString('vi-VN')} Core).`,
                current_balance: currentBalance,
                required_balance: totalToPay,
                missing_balance: missing,
              }
            : {
                success: false,
                error: 'Số dư ví không đủ để thanh toán đơn hàng này.',
                required_balance: totalToPay,
                wallet_hidden: true,
              }
        ),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4.5. Personal User API Atomic Quota Reservation (daily_spend_limit & per_order_spend_limit)
    const payGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: totalToPay,
      endpoint: '/api/seller-orders/multi/pay-core',
    });
    if (!payGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: payGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: payGuard.error,
        }),
        { status: payGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    let claimedPlatformVoucherObj: any = null;
    const parentPlatCode = String(parentOrder.platform_voucher_code || '').trim().toUpperCase();
    try {
      if (parentPlatCode && effectivePlatDiscount > 0) {
        const platMetaRow = await env.DB.prepare(
          'SELECT scope_type, target_category FROM vouchers WHERE UPPER(TRIM(code)) = ? LIMIT 1'
        )
          .bind(parentPlatCode)
          .first<{ scope_type?: string; target_category?: string | null }>()
          .catch(() => null);
        const pvScopeType = String(platMetaRow?.scope_type || 'digital_only').toLowerCase();
        const pvTargetCat = String(platMetaRow?.target_category || '').trim().toLowerCase();
        const eligiblePlatChildren = childOrders.filter((co: any) => {
          if (pvScopeType === 'digital_only') return co.product_type !== 'physical';
          if (pvScopeType === 'physical_only') return co.product_type === 'physical';
          if (pvScopeType === 'category') {
            const coCat = String(co.game_slug || '').trim().toLowerCase();
            return Boolean(pvTargetCat) && Boolean(coCat) && coCat === pvTargetCat;
          }
          return true;
        });
        if (eligiblePlatChildren.length === 0) {
          await payGuard.releaseReservation();
          return new Response(
            JSON.stringify({
              success: false,
              error: `Mã sàn "${parentPlatCode}" không áp dụng cho sản phẩm nào trong phần thanh toán hiện tại.`,
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        const totalGrossBeforeVoucher = eligiblePlatChildren.reduce(
          (sum: number, co: any) => sum + Math.max(0, Number(co.price_core || 0)) + Math.max(0, Number(co.discount_core || 0)),
          0
        );
        const pvCheck = await validatePlatformVoucher(env.DB, {
          code: parentPlatCode,
          memberId: buyer.id,
          grossAmountCore: totalGrossBeforeVoucher,
          isPhysical: eligiblePlatChildren.every((co: any) => co.product_type === 'physical'),
          productCategory: pvScopeType === 'category' ? String(eligiblePlatChildren[0]?.game_slug || '') : '',
        });
        if (!pvCheck.valid || !pvCheck.voucher) {
          await payGuard.releaseReservation();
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
          await payGuard.releaseReservation();
          return new Response(
            JSON.stringify({ success: false, error: pvClaim.error || `Không thể áp dụng mã sàn "${parentPlatCode}".` }),
            { status: 409, headers: CORS_HEADERS }
          );
        }
        claimedPlatformVoucherObj = { voucher: pvCheck.voucher, alreadyRedeemed: Boolean(pvClaim.alreadyRedeemed) };
      }
    } catch (voucherPrepErr) {
      await payGuard.releaseReservation();
      throw voucherPrepErr;
    }

    const nowIso = new Date().toISOString();
    const leaseExpiresIso = new Date(Date.now() + CORE_PAY_LEASE_MS).toISOString();
    const attemptId = genCryptoId('cpay');
    const attemptOwnerToken = genCryptoId('cpay_own');
    const voucherCodeVal = claimedPlatformVoucherObj?.voucher?.code || null;
    const voucherIdVal = claimedPlatformVoucherObj?.voucher?.id || null;

    const releasePreLockVoucher = async () => {
      if (claimedPlatformVoucherObj?.voucher && !claimedPlatformVoucherObj.alreadyRedeemed) {
        return await releasePlatformVoucherAtomic(env.DB, {
          parentOrderId: parentOrder.id,
          voucherCode: voucherCodeVal,
          voucherId: voucherIdVal,
          nowIso: new Date().toISOString(),
        });
      }
      return { ok: true, released: false };
    };

    // 5A. PHA 1 — Tạo bản ghi lần thanh toán bền vững (LOCKED + lease_owner_token) + Khóa đơn cha nguyên tử
    const phase1ChildIds = childOrders.map((co: any) => String(co.id));
    const phase1Placeholders = phase1ChildIds.map(() => '?').join(', ');
    let lockChanges = 0;
    try {
      const lockBatch: any[] = await env.DB.batch([
        env.DB.prepare(`
          SELECT CASE
            WHEN (SELECT COUNT(*) FROM seller_orders WHERE id IN (${phase1Placeholders}) AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL) = ?
             AND (SELECT COUNT(*) FROM seller_orders WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL) = ?
            THEN 1
            ELSE json('{"bad_phase1_children_invariant')
          END
        `).bind(...phase1ChildIds, phase1ChildIds.length, parentOrder.id, phase1ChildIds.length),
        env.DB.prepare(`
          INSERT INTO seller_core_payment_attempts (
            id, parent_order_id, buyer_member_id, amount_core, status,
            voucher_code, voucher_id, voucher_discount_core,
            lease_expires_at, lease_owner_token, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'LOCKED', ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          attemptId,
          parentOrder.id,
          buyer.id,
          totalToPay,
          voucherCodeVal,
          voucherIdVal,
          effectivePlatDiscount,
          leaseExpiresIso,
          attemptOwnerToken,
          nowIso,
          nowIso
        ),
        env.DB.prepare(`
          UPDATE seller_parent_orders
          SET status = CASE WHEN status IN ('PENDING_PAYMENT', 'PARTIALLY_PAID') THEN 'PAYING_CORE' ELSE NULL END,
              updated_at = ?
          WHERE id = ?
        `).bind(nowIso, parentOrder.id),
      ]);
      lockChanges = Number(lockBatch?.[2]?.meta?.changes || 0);
    } catch {
      lockChanges = 0;
    }

    if (lockChanges !== 1) {
      await payGuard.releaseReservation();
      await releasePreLockVoucher();
      return new Response(
        JSON.stringify({ success: false, error: 'Đơn hàng đang được thanh toán hoặc đã thay đổi trạng thái ở yêu cầu song song.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // 5B. PHA 2 — Trừ ví Core + Đánh dấu attempt DEBITED (yêu cầu khớp lease_owner_token) + Ghi wallet_transactions trong 1 db.batch()
    // Rào NOT NULL trên seller_core_payment_attempts.status hủy sạch cả transaction nếu balance < totalToPay hoặc mất lease.
    const debitBatchStmts: any[] = [
      env.DB.prepare(`
        UPDATE seller_core_payment_attempts
        SET status = CASE
              WHEN status = 'LOCKED'
               AND lease_owner_token = ?
               AND (SELECT balance FROM members WHERE id = ?) >= ?
              THEN 'DEBITED'
              ELSE NULL
            END,
            debited_at = ?,
            updated_at = ?
        WHERE id = ?
      `).bind(attemptOwnerToken, buyer.id, totalToPay, nowIso, nowIso, attemptId),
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
      await payGuard.releaseReservation();
      const failIso = new Date().toISOString();
      const baseErr = (debitErrMessage || 'INSUFFICIENT_BALANCE_OR_RACE').slice(0, 500);
      // Nhả voucher + đóng COMPENSATED + mở lại PENDING_PAYMENT nguyên tử trong 1 db.batch() duy nhất (Muse M1)
      const vr = await releasePlatformVoucherAtomic(env.DB, {
        parentOrderId: parentOrder.id,
        voucherCode: voucherCodeVal,
        voucherId: voucherIdVal,
        skipVoucherDecrement: Boolean(claimedPlatformVoucherObj?.alreadyRedeemed),
        attemptId,
        ownerToken: attemptOwnerToken,
        allowedStatuses: ['LOCKED'],
        finalizeCompensated: true,
        lastError: baseErr,
        nowIso: failIso,
      });
      if (!vr.ok && !vr.lostLease) {
        // TUYỆT ĐỐI KHÔNG đóng COMPENSATED khi nhả voucher thất bại: giữ LOCKED + hạn lease hết hạn để Reaper thử lại!
        await env.DB.prepare(`
          UPDATE seller_core_payment_attempts
          SET last_error = ?, lease_expires_at = ?, updated_at = ?
          WHERE id = ? AND status = 'LOCKED' AND lease_owner_token = ?
        `)
          .bind(`VOUCHER_RELEASE_RETRY: ${String(vr.error || baseErr).slice(0, 260)}`, failIso, failIso, attemptId, attemptOwnerToken)
          .run()
          .catch(() => {});
      }

      const isConstraintAbort = /not null|constraint|check/i.test(debitErrMessage) || !debitErrMessage;
      return new Response(
        JSON.stringify({
          success: false,
          code: !vr.ok && !vr.lostLease ? 'VOUCHER_RELEASE_PENDING' : isConstraintAbort ? 'INSUFFICIENT_BALANCE_RACE' : 'DEBIT_FAILED',
          voucher_release_pending: !vr.ok && !vr.lostLease,
          error: isConstraintAbort
            ? 'Số dư không đủ hoặc có giao dịch khác thực hiện song song.'
            : `Lỗi trừ số dư ví Core: ${debitErrMessage}`,
        }),
        { status: !vr.ok && !vr.lostLease ? 500 : isConstraintAbort ? 409 : 500, headers: CORS_HEADERS }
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
      lease_owner_token: attemptOwnerToken,
      debited_at: nowIso,
      hold_recorded_order_ids_json: '[]',
    };

    try {
      return await runPhase3Fulfill(
        attemptObj,
        childOrders,
        totalToPay,
        voucherCodeVal,
        voucherIdVal,
        effectivePlatDiscount,
        false
      );
    } catch (phase3Err) {
      await payGuard.releaseReservation();
      throw phase3Err;
    }
  } catch (err: any) {
    console.error('[Multi Seller Order Pay Core Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi máy chủ khi thanh toán bằng Ví Core.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
