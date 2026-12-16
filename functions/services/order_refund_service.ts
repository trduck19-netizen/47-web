import {
  normalizePlatformOrderStates,
  normalizeSellerOrderStates,
  resolvePaymentMethodGroup,
  resolveSpecificPlatformPaymentMethod,
  resolveSpecificSellerPaymentMethod,
} from './order_status_service';
import { reverseOrderSponsoredAttribution } from './sponsored_slots_service';

export const ORDER_REFUND_OP_PREFIX = 'wcg_order_refund_op_v1:';
const VALID_OP_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;

export interface OrderRefundReceipt {
  v: 1;
  op_id: string;
  payload_hash: string;
  order_id: string;
  order_code: string;
  order_source: 'PLATFORM' | 'MARKETPLACE';
  buyer_member_id: string;
  buyer_email: string;
  refunded_amount: number;
  wallet_tx_id: string;
  ledger_id: string | null;
  code_disposition: 'RECALLED' | 'RELEASED_AVAILABLE' | 'PHYSICAL_STOCK_RESTORED' | 'NONE';
  recalled_codes_count?: number;
  reason: string;
  actor: string;
  created_at: string;
}

export interface ExecuteOrderRefundParams {
  targetId: string;
  refundOpId: string;
  reason?: string;
  actorName?: string;
  actorEmail?: string;
  ipAddress?: string;
}

export interface OrderRefundHttpResult {
  httpStatus: number;
  body: Record<string, any>;
}

export function isValidOrderRefundOpId(raw: unknown): raw is string {
  return typeof raw === 'string' && VALID_OP_ID_RE.test(raw.trim());
}

function generateCryptoHex(byteLen = 8): string {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('WebCrypto API crypto.getRandomValues is required for financial IDs.');
  }
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function hasNonEmptyDeliveredCodes(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  if (Array.isArray(raw)) return raw.some((item) => String(item || '').trim().length > 0);
  const str = String(raw).trim();
  if (!str || str === '[]' || str === 'null' || str === '""') return false;
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) return parsed.some((item) => String(item || '').trim().length > 0);
    return Boolean(parsed);
  } catch {
    return str.length > 0;
  }
}

async function loadOrderLedgerTotals(
  db: D1Database,
  orderId: string
): Promise<Map<string, { hold: number; release: number; fee: number }>> {
  const map = new Map<string, { hold: number; release: number; fee: number }>();
  const res = await db
    .prepare(
      `SELECT seller_id, UPPER(type) AS ledger_type, COALESCE(SUM(ABS(amount_core)), 0) AS total
       FROM seller_ledger
       WHERE order_id = ? AND UPPER(type) IN ('HOLD', 'RELEASE', 'FEE')
       GROUP BY seller_id, UPPER(type)`
    )
    .bind(orderId)
    .all<{ seller_id: string; ledger_type: string; total: number }>();
  for (const r of res?.results || []) {
    const sid = String(r.seller_id || '').trim();
    if (!sid) continue;
    const cur = map.get(sid) || { hold: 0, release: 0, fee: 0 };
    const val = Math.max(0, Math.round(Number(r.total || 0)));
    if (r.ledger_type === 'HOLD') cur.hold += val;
    else if (r.ledger_type === 'RELEASE') cur.release += val;
    else if (r.ledger_type === 'FEE') cur.fee += val;
    map.set(sid, cur);
  }
  return map;
}

async function readStoredRefundReceipt(
  db: D1Database,
  refundOpId: string
): Promise<OrderRefundReceipt | null> {
  const key = `${ORDER_REFUND_OP_PREFIX}${refundOpId}`;
  const row = await db
    .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
    .bind(key)
    .first<{ value?: string }>();
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value);
    if (parsed && typeof parsed === 'object' && parsed.op_id === refundOpId) {
      return parsed as OrderRefundReceipt;
    }
  } catch {}
  return null;
}

export async function loadOrderSnapshotForAdmin(
  db: D1Database,
  targetId: string
): Promise<
  | { source: 'PLATFORM'; raw: any; normalized: Record<string, any> }
  | { source: 'MARKETPLACE'; raw: any; normalized: Record<string, any> }
  | null
> {
  const cleanId = String(targetId || '').trim();
  if (!cleanId) return null;

  const platformRow = await db
    .prepare('SELECT * FROM orders WHERE id = ? OR order_code = ? LIMIT 1')
    .bind(cleanId, cleanId)
    .first<any>();

  if (platformRow) {
    const norm = normalizePlatformOrderStates(platformRow);
    const specificMethod = resolveSpecificPlatformPaymentMethod(platformRow);
    const methodGroup = resolvePaymentMethodGroup({ paymentMethod: specificMethod, orderId: platformRow.id });
    const amountNum = Math.round(Number(platformRow.price_paid ?? platformRow.total_amount ?? platformRow.amount ?? 0));
    return {
      source: 'PLATFORM',
      raw: platformRow,
      normalized: {
        id: String(platformRow.id),
        orderCode: String(platformRow.order_code || platformRow.id),
        orderSource: 'PLATFORM',
        memberId: String(platformRow.member_id || platformRow.user_id || ''),
        buyerName: String(platformRow.customer_name || platformRow.buyer_email || platformRow.customer_email || 'Khách hàng'),
        buyerEmail: String(platformRow.buyer_email || platformRow.customer_email || ''),
        buyerPhone: String(platformRow.customer_phone || ''),
        productId: String(platformRow.product_id || ''),
        productTitle: String(platformRow.product_title || ''),
        orderType: norm.orderType,
        quantity: Number(platformRow.quantity || 1),
        amount: Number(platformRow.total_amount ?? amountNum),
        pricePaid: amountNum,
        shippingFee: Number(platformRow.shipping_fee || 0),
        paymentMethod: specificMethod,
        paymentMethodGroup: methodGroup,
        paymentStatus: norm.paymentStatus,
        shippingStatus: norm.shippingStatus,
        carrier: platformRow.shipping_carrier || '',
        trackingCode: platformRow.tracking_code || '',
        shippingAddress: platformRow.shipping_address || '',
        status: norm.status,
        rawStatus: norm.rawStatus,
        createdAt: platformRow.created_at,
      },
    };
  }

  const sellerRow = await db
    .prepare(
      `SELECT so.*, spo.parent_order_code, s.owner_member_id AS seller_owner_member_id
       FROM seller_orders so
       LEFT JOIN seller_parent_orders spo ON spo.id = so.parent_order_id
       LEFT JOIN sellers s ON s.id = so.seller_id
       WHERE (so.id = ? OR so.order_code = ?) AND so.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(cleanId, cleanId)
    .first<any>()
    .catch(async () =>
      db
        .prepare('SELECT * FROM seller_orders WHERE (id = ? OR order_code = ?) AND deleted_at IS NULL LIMIT 1')
        .bind(cleanId, cleanId)
        .first<any>()
    );

  if (!sellerRow) return null;

  const norm = normalizeSellerOrderStates(sellerRow);
  const specificMethod = resolveSpecificSellerPaymentMethod(sellerRow);
  const methodGroup = resolvePaymentMethodGroup({
    paymentMethod: specificMethod,
    paymentChannel: sellerRow.payment_channel,
    orderId: sellerRow.id,
  });
  const sellerGross = Math.round(Number(sellerRow.price_core || 0));
  const sellerPlatformDiscount = Math.max(0, Math.round(Number(sellerRow.platform_discount_core || 0)));
  const amountNum = Math.max(0, sellerGross - sellerPlatformDiscount);

  let variantMeta: any = null;
  if (sellerRow.selected_variant_json) {
    try {
      variantMeta = JSON.parse(String(sellerRow.selected_variant_json));
    } catch {}
  }

  return {
    source: 'MARKETPLACE',
    raw: sellerRow,
    normalized: {
      id: String(sellerRow.id),
      orderCode: String(sellerRow.order_code || sellerRow.parent_order_code || sellerRow.id),
      parentOrderCode: sellerRow.parent_order_code || null,
      orderSource: 'MARKETPLACE',
      memberId: String(sellerRow.buyer_member_id || ''),
      buyerName: String(variantMeta?.recipient_name || sellerRow.buyer_name || sellerRow.buyer_email || 'Khách hàng'),
      buyerEmail: String(sellerRow.buyer_email || ''),
      buyerPhone: String(variantMeta?.recipient_phone || ''),
      productId: String(sellerRow.product_id || ''),
      productTitle: String(sellerRow.product_name || ''),
      orderType: norm.orderType,
      quantity: 1,
      amount: amountNum,
      pricePaid: amountNum,
      shippingFee: Number(variantMeta?.shipping_fee || 0),
      paymentMethod: specificMethod,
      paymentMethodGroup: methodGroup,
      paymentStatus: norm.paymentStatus,
      shippingStatus: norm.shippingStatus,
      carrier: sellerRow.shipping_carrier || '',
      trackingCode: sellerRow.tracking_code || '',
      shippingAddress: sellerRow.shipping_address || '',
      shippingNote: variantMeta?.shipping_note || sellerRow.fulfillment_note || '',
      status: norm.status,
      rawStatus: norm.rawStatus,
      createdAt: sellerRow.created_at,
    },
  };
}

async function buildConvergedAlreadyRefundedResponse(
  db: D1Database,
  snapshot: NonNullable<Awaited<ReturnType<typeof loadOrderSnapshotForAdmin>>>,
  receipt?: OrderRefundReceipt | null
): Promise<OrderRefundHttpResult> {
  const orderId = String(snapshot.raw.id);
  const buyerId =
    receipt?.buyer_member_id ||
    String(snapshot.source === 'PLATFORM' ? snapshot.raw.member_id || snapshot.raw.user_id || '' : snapshot.raw.buyer_member_id || '');

  const [existingRefTx, memberRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, amount, balance_before, balance_after, member_email, created_at
         FROM wallet_transactions
         WHERE order_id = ? AND type = 'REFUND'
         ORDER BY created_at DESC, rowid DESC
         LIMIT 1`
      )
      .bind(orderId)
      .first<any>()
      .catch(() => null),
    buyerId
      ? db.prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1').bind(buyerId).first<any>().catch(() => null)
      : Promise.resolve(null),
  ]);

  const refundedAmount = Math.round(
    Number(
      receipt?.refunded_amount ??
        existingRefTx?.amount ??
        (snapshot.source === 'PLATFORM'
          ? snapshot.raw.price_paid ?? snapshot.raw.total_amount ?? 0
          : snapshot.raw.refund_core ?? snapshot.raw.price_core ?? 0)
    ) || 0
  );
  const buyerBalanceAfter =
    memberRow?.balance !== undefined && memberRow?.balance !== null
      ? Number(memberRow.balance)
      : existingRefTx?.balance_after !== undefined
        ? Number(existingRefTx.balance_after)
        : null;
  const buyerEmail = String(
    receipt?.buyer_email || memberRow?.email || existingRefTx?.member_email || snapshot.normalized.buyerEmail || ''
  );

  return {
    httpStatus: 200,
    body: {
      success: true,
      committed: true,
      idempotent_replay: true,
      idempotentReplay: true,
      already_refunded: true,
      order_source: snapshot.source,
      orderId,
      orderCode: snapshot.normalized.orderCode,
      orderStatus: 'REFUNDED',
      refundedAmount,
      memberId: buyerId,
      buyerMemberId: buyerId,
      buyerEmail,
      newBalance: buyerBalanceAfter,
      buyerBalanceAfter,
      walletTxId: receipt?.wallet_tx_id || existingRefTx?.id || null,
      codeDisposition: receipt?.code_disposition || null,
      recalledCodesCount:
        typeof receipt?.recalled_codes_count === 'number'
          ? receipt.recalled_codes_count
          : receipt?.code_disposition === 'RECALLED'
            ? 1
            : 0,
      order: { ...snapshot.normalized, status: 'REFUNDED', paymentStatus: 'REFUNDED' },
      message: `Đơn hàng #${snapshot.normalized.orderCode} đã được xác nhận hoàn ${refundedAmount.toLocaleString('vi-VN')} Core.`,
      message_en: `Order #${snapshot.normalized.orderCode} refund of ${refundedAmount.toLocaleString('en-US')} Core is confirmed.`,
    },
  };
}

/**
 * Read-only reconciliation for lost-response recovery (`GET /api/admin/orders/:id/refund?check_refund_op_id=...`)
 */
export async function reconcileAdminOrderRefund(
  db: D1Database,
  targetId: string,
  checkRefundOpId?: string
): Promise<OrderRefundHttpResult> {
  const cleanTarget = String(targetId || '').trim();
  if (!cleanTarget) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'MISSING_ORDER_ID',
        rollback_confirmed: true,
        error: 'Thiếu mã đơn hàng (:id).',
        error_en: 'Missing order ID (:id).',
      },
    };
  }

  const snapshot = await loadOrderSnapshotForAdmin(db, cleanTarget);
  if (!snapshot) {
    return {
      httpStatus: 404,
      body: {
        success: false,
        error_code: 'ORDER_NOT_FOUND',
        rollback_confirmed: true,
        error: `Không tìm thấy đơn hàng "${cleanTarget}".`,
        error_en: `Order "${cleanTarget}" was not found.`,
      },
    };
  }

  const cleanOpId = String(checkRefundOpId || '').trim();
  let receipt: OrderRefundReceipt | null = null;
  if (cleanOpId) {
    if (!isValidOrderRefundOpId(cleanOpId)) {
      return {
        httpStatus: 400,
        body: {
          success: false,
          error_code: 'INVALID_REFUND_OP_ID',
          rollback_confirmed: true,
          error: 'Định danh thao tác hoàn tiền (check_refund_op_id) không hợp lệ.',
          error_en: 'Invalid refund operation ID (check_refund_op_id).',
        },
      };
    }
    receipt = await readStoredRefundReceipt(db, cleanOpId);
    if (receipt) {
      const expectedHash = await sha256Hex(`v1|refund|${snapshot.raw.id}|${snapshot.source}`);
      if (receipt.payload_hash !== expectedHash) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'REFUND_OP_ID_PAYLOAD_MISMATCH',
            rollback_confirmed: true,
            error: 'Định danh refund_op_id đã được dùng cho một đơn hàng khác.',
            error_en: 'This refund_op_id was already used for a different order.',
          },
        };
      }
    }
  }

  const isRefundedNow =
    String(snapshot.raw.status || '').toUpperCase() === 'REFUNDED' ||
    String(snapshot.raw.payment_status || '').toUpperCase() === 'REFUNDED' ||
    snapshot.normalized.status === 'REFUNDED';

  if (receipt || isRefundedNow) {
    const conv = await buildConvergedAlreadyRefundedResponse(db, snapshot, receipt);
    return {
      httpStatus: 200,
      body: {
        ...conv.body,
        op_status: receipt ? 'applied' : 'refunded_by_other_op',
      },
    };
  }

  const buyerId = String(snapshot.normalized.memberId || '').trim();
  const memberRow = buyerId
    ? await db.prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1').bind(buyerId).first<any>().catch(() => null)
    : null;

  return {
    httpStatus: 200,
    body: {
      success: true,
      committed: false,
      op_status: 'not_applied',
      already_refunded: false,
      order_source: snapshot.source,
      orderId: snapshot.normalized.id,
      orderCode: snapshot.normalized.orderCode,
      orderStatus: snapshot.normalized.status,
      buyerMemberId: buyerId || null,
      buyerBalanceCurrent: memberRow ? Number(memberRow.balance || 0) : null,
      order: snapshot.normalized,
    },
  };
}

/**
 * Atomic, conditional, receipt-guarded Admin Order Refund (`POST /api/admin/orders/:id/refund`)
 */
export async function executeAdminOrderRefundAuthoritative(
  db: D1Database,
  params: ExecuteOrderRefundParams
): Promise<OrderRefundHttpResult> {
  const cleanTarget = String(params.targetId || '').trim();
  if (!cleanTarget) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'MISSING_ORDER_ID',
        rollback_confirmed: true,
        error: 'Thiếu mã đơn hàng (:id).',
        error_en: 'Missing order ID (:id).',
      },
    };
  }

  const cleanOpId = String(params.refundOpId || '').trim();
  if (!isValidOrderRefundOpId(cleanOpId)) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'INVALID_REFUND_OP_ID',
        rollback_confirmed: true,
        error: 'Bắt buộc cung cấp refund_op_id hợp lệ (8–128 ký tự) để chống hoàn tiền trùng lặp.',
        error_en: 'A valid refund_op_id (8–128 chars) is required to prevent duplicate refunds.',
      },
    };
  }

  const snapshot = await loadOrderSnapshotForAdmin(db, cleanTarget);
  if (!snapshot) {
    return {
      httpStatus: 404,
      body: {
        success: false,
        error_code: 'ORDER_NOT_FOUND',
        rollback_confirmed: true,
        error: `Không tìm thấy đơn hàng "${cleanTarget}".`,
        error_en: `Order "${cleanTarget}" was not found.`,
      },
    };
  }

  const orderId = String(snapshot.raw.id);
  const orderCode = String(snapshot.normalized.orderCode || orderId);
  const payloadHash = await sha256Hex(`v1|refund|${orderId}|${snapshot.source}`);

  // 1. Pre-check existing receipt for exact idempotent replay or payload mismatch
  const existingReceipt = await readStoredRefundReceipt(db, cleanOpId);
  if (existingReceipt) {
    if (existingReceipt.payload_hash !== payloadHash) {
      return {
        httpStatus: 409,
        body: {
          success: false,
          error_code: 'REFUND_OP_ID_PAYLOAD_MISMATCH',
          rollback_confirmed: true,
          error: 'Định danh refund_op_id đã được gắn với một đơn hàng khác.',
          error_en: 'This refund_op_id is already bound to a different order.',
        },
      };
    }
    return buildConvergedAlreadyRefundedResponse(db, snapshot, existingReceipt);
  }

  // 2. If already refunded by another concurrent/prior admin session, return converged business state (0 extra credit!)
  const rawUpperStatus = String(snapshot.raw.status || '').toUpperCase().trim();
  const rawUpperPayStatus = String(snapshot.raw.payment_status || '').toUpperCase().trim();
  if (rawUpperStatus === 'REFUNDED' || rawUpperPayStatus === 'REFUNDED' || snapshot.normalized.status === 'REFUNDED') {
    return buildConvergedAlreadyRefundedResponse(db, snapshot, null);
  }

  const reason = String(params.reason || '').trim() || 'Quản trị viên hoàn tiền đơn hàng';
  const actorName = String(params.actorName || 'Admin').trim() || 'Admin';
  const actorEmail = String(params.actorEmail || '').trim();
  const ipAddress = String(params.ipAddress || '').trim();
  const nowIso = new Date().toISOString();
  const opHashShort = (await sha256Hex(`wtx|${cleanOpId}|${orderId}`)).slice(0, 20);
  const walletTxId = `wtx_adm_ref_${opHashShort}`;
  const ledgerId = `led_adm_ref_${opHashShort}`;
  const auditId = `sec_adm_ref_${opHashShort}`;
  const receiptKey = `${ORDER_REFUND_OP_PREFIX}${cleanOpId}`;

  // =========================================================================
  // BRANCH A: PLATFORM ORDER (`orders`)
  // =========================================================================
  if (snapshot.source === 'PLATFORM') {
    const order = snapshot.raw;
    const isPaidOrEligible =
      rawUpperPayStatus === 'PAID' ||
      ['COMPLETED', 'DELIVERED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'PAID', 'RETURNED', 'DISPUTED', 'REPORTED'].includes(rawUpperStatus);
    const isUnpaidCancelled =
      ['CANCELLED', 'CANCELED'].includes(rawUpperStatus) && rawUpperPayStatus !== 'PAID';

    if (!isPaidOrEligible || isUnpaidCancelled || ['PENDING', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'].includes(rawUpperStatus)) {
      return {
        httpStatus: 400,
        body: {
          success: false,
          error_code: 'ORDER_NOT_REFUNDABLE',
          rollback_confirmed: true,
          error: `Đơn hàng #${orderCode} đang ở trạng thái "${rawUpperStatus || rawUpperPayStatus || 'PENDING'}" (chưa thu tiền) nên không đủ điều kiện hoàn tiền.`,
          error_en: `Order #${orderCode} is in status "${rawUpperStatus || rawUpperPayStatus || 'PENDING'}" and is not eligible for refund.`,
        },
      };
    }

    const refundAmount = Math.round(
      Number(
        order.price_paid !== null && order.price_paid !== undefined
          ? order.price_paid
          : order.total_amount ?? order.amount ?? 0
      ) || 0
    );
    if (refundAmount <= 0) {
      return {
        httpStatus: 400,
        body: {
          success: false,
          error_code: 'ORDER_ZERO_REFUND_AMOUNT',
          rollback_confirmed: true,
          error: `Khoản đã thu của đơn #${orderCode} bằng 0 nên không thể hoàn tiền.`,
          error_en: `Collected amount for order #${orderCode} is 0; cannot issue refund.`,
        },
      };
    }

    const buyerId = String(order.member_id || order.user_id || '').trim();
    if (!buyerId) {
      return {
        httpStatus: 400,
        body: {
          success: false,
          error_code: 'ORDER_MISSING_RECIPIENT_WALLET',
          rollback_confirmed: true,
          error: `Đơn hàng #${orderCode} không gắn ID thành viên nhận hoàn tiền.`,
          error_en: `Order #${orderCode} has no recipient member ID for wallet refund.`,
        },
      };
    }

    const memberPre = await db
      .prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1')
      .bind(buyerId)
      .first<{ id: string; email: string; balance: number }>();

    if (!memberPre) {
      return {
        httpStatus: 404,
        body: {
          success: false,
          error_code: 'RECIPIENT_MEMBER_NOT_FOUND',
          rollback_confirmed: true,
          error: `Không tìm thấy ví thành viên (${buyerId}) của đơn #${orderCode}.`,
          error_en: `Recipient member wallet (${buyerId}) for order #${orderCode} was not found.`,
        },
      };
    }

    // Inspect code exposure state before batch: NEVER return exposed/delivered digital codes to AVAILABLE!
    // [§7a Fail-Closed]: Distinguish real D1 read error (500 rollback_confirmed) from genuinely absent HOLD/codes!
    let invCodesRes: { results?: Array<{ id: string; status: string }> } | null = null;
    let holdLedgerRow: { id: string; seller_id: string } | null = null;
    try {
      [invCodesRes, holdLedgerRow] = await Promise.all([
        db
          .prepare('SELECT id, status FROM inventory_codes WHERE order_id = ?')
          .bind(orderId)
          .all<{ id: string; status: string }>(),
        db
          .prepare("SELECT id, seller_id FROM seller_ledger WHERE order_id = ? AND type = 'HOLD' LIMIT 1")
          .bind(orderId)
          .first<{ id: string; seller_id: string }>(),
      ]);
    } catch {
      return {
        httpStatus: 500,
        body: {
          success: false,
          error_code: 'ORDER_REFUND_PRECHECK_READ_FAILED',
          rollback_confirmed: true,
          error: 'Không thể đọc trạng thái bảo chứng HOLD hoặc kho mã của đơn hàng trên D1; giao dịch hoàn tiền đã hủy an toàn.',
          error_en: 'Failed to read authoritative escrow HOLD or code inventory from D1; refund aborted with zero balance mutation.',
        },
      };
    }

    const invCodes = invCodesRes?.results || [];
    const isPhys = snapshot.normalized.orderType === 'PHYSICAL';
    const wasExposed =
      !isPhys &&
      (rawUpperStatus === 'COMPLETED' ||
        rawUpperStatus === 'DELIVERED' ||
        hasNonEmptyDeliveredCodes(order.delivered_codes) ||
        hasNonEmptyDeliveredCodes(order.delivered_codes_json) ||
        invCodes.some((c) => String(c.status || '').toUpperCase() === 'SOLD'));

    const shipStatusUpper = String(order.shipping_status || '').toUpperCase().trim();
    const hasPlatformTracking = Boolean(String(order.tracking_code || '').trim());
    const codeDisposition: OrderRefundReceipt['code_disposition'] = isPhys
      ? ['PAID', 'PROCESSING', 'HOLDING'].includes(rawUpperStatus) &&
        !hasPlatformTracking &&
        !['PICKING', 'PICKED_UP', 'SHIPPING', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(shipStatusUpper)
        ? 'PHYSICAL_STOCK_RESTORED'
        : 'NONE'
      : invCodes.length > 0
        ? wasExposed
          ? 'RECALLED'
          : 'RELEASED_AVAILABLE'
        : 'NONE';

    const targetSellerId = String(holdLedgerRow?.seller_id || order.seller_id || 'seller_universal_mall').trim();
    let sellerRow: { id: string; pending_balance_core?: number; available_balance_core?: number } | null = null;
    let platformLedgerMap = new Map<string, { hold: number; release: number; fee: number }>();
    if (holdLedgerRow) {
      try {
        [sellerRow, platformLedgerMap] = await Promise.all([
          db
            .prepare('SELECT id, pending_balance_core, available_balance_core FROM sellers WHERE id = ? LIMIT 1')
            .bind(targetSellerId)
            .first<{ id: string; pending_balance_core?: number; available_balance_core?: number }>(),
          loadOrderLedgerTotals(db, orderId),
        ]);
      } catch {
        return {
          httpStatus: 500,
          body: {
            success: false,
            error_code: 'SELLER_LEDGER_READ_FAILED',
            rollback_confirmed: true,
            error: 'Không thể đọc sổ cái đối soát của gian hàng trên D1; giao dịch hoàn tiền chưa thực hiện.',
            error_en: 'Failed to read authoritative seller ledger from D1; refund aborted with zero balance mutation.',
          },
        };
      }
    }
    const isEscrowAlreadyReleased =
      String(order.escrow_status || '').toUpperCase() === 'RELEASED' || Boolean(order.released_at);
    const platformSellerLedger = sellerRow ? platformLedgerMap.get(sellerRow.id) : undefined;
    const platformSellerClawback = isEscrowAlreadyReleased
      ? Math.max(
          0,
          (platformSellerLedger && platformSellerLedger.release > 0 ? platformSellerLedger.release : refundAmount) -
            (platformSellerLedger?.fee || 0)
        )
      : refundAmount;

    if (sellerRow) {
      if (isEscrowAlreadyReleased && Number(sellerRow.available_balance_core || 0) < platformSellerClawback) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND',
            rollback_confirmed: true,
            error: `Đơn #${orderCode} đã giải ngân cho gian hàng nhưng số dư khả dụng hiện không đủ ${platformSellerClawback.toLocaleString('vi-VN')} Core để thu hồi đối ứng.`,
            error_en: `Order #${orderCode} was already released to the seller, whose available balance is below ${platformSellerClawback.toLocaleString('en-US')} Core required for clawback.`,
          },
        };
      }
      if (!isEscrowAlreadyReleased && Number(sellerRow.pending_balance_core || 0) < platformSellerClawback) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'SELLER_PENDING_ESCROW_INSUFFICIENT',
            rollback_confirmed: true,
            error: `Số dư bảo chứng chờ giải ngân của gian hàng không đủ ${platformSellerClawback.toLocaleString('vi-VN')} Core để hoàn đơn #${orderCode}.`,
            error_en: `Seller pending escrow balance is below ${platformSellerClawback.toLocaleString('en-US')} Core required to refund order #${orderCode}.`,
          },
        };
      }
    }

    const recalledCodesCount = codeDisposition === 'RECALLED' ? invCodes.length : 0;
    const receiptObj: OrderRefundReceipt = {
      v: 1,
      op_id: cleanOpId,
      payload_hash: payloadHash,
      order_id: orderId,
      order_code: orderCode,
      order_source: 'PLATFORM',
      buyer_member_id: memberPre.id,
      buyer_email: memberPre.email || String(order.buyer_email || order.customer_email || ''),
      refunded_amount: refundAmount,
      wallet_tx_id: walletTxId,
      ledger_id: sellerRow ? ledgerId : null,
      code_disposition: codeDisposition,
      recalled_codes_count: recalledCodesCount,
      reason,
      actor: actorName,
      created_at: nowIso,
    };

    const platformReleasePinSql = isEscrowAlreadyReleased
      ? `AND (COALESCE(UPPER(escrow_status), '') = 'RELEASED' OR released_at IS NOT NULL)`
      : `AND COALESCE(UPPER(escrow_status), '') != 'RELEASED' AND released_at IS NULL`;
    const platformSellerBalanceGuardSql =
      sellerRow && platformSellerClawback > 0
        ? isEscrowAlreadyReleased
          ? 'AND EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?)'
          : 'AND EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)'
        : '';
    const platformEntryBind: any[] = [orderId, memberPre.id];
    if (sellerRow && platformSellerClawback > 0) {
      platformEntryBind.push(sellerRow.id, platformSellerClawback);
    }

    const stmts: D1PreparedStatement[] = [
      // 0. Entry Guard (schema-independent json('{"bad_invariant') rollback on any concurrent status or release flip)
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (
               SELECT 1 FROM orders
               WHERE id = ?
                 AND COALESCE(UPPER(status), '') != 'REFUNDED'
                 AND COALESCE(UPPER(payment_status), '') != 'REFUNDED'
                 ${platformReleasePinSql}
                 AND (
                   COALESCE(UPPER(payment_status), '') = 'PAID'
                   OR COALESCE(UPPER(status), '') IN ('COMPLETED', 'DELIVERED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'PAID', 'RETURNED', 'DISPUTED', 'REPORTED')
                 )
             )
             AND EXISTS (SELECT 1 FROM members WHERE id = ?)
             ${platformSellerBalanceGuardSql}
             THEN 1
             ELSE json('{"bad_invariant')
           END`
        )
        .bind(...platformEntryBind),

      // 1. Durable idempotency receipt (pure INSERT fails on UNIQUE collision)
      db
        .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .bind(receiptKey, JSON.stringify(receiptObj), nowIso),

      // 2. Conditional order transition -> REFUNDED (redact exposed codes on RECALLED)
      db
        .prepare(
          `UPDATE orders
           SET status = 'REFUNDED',
               payment_status = 'REFUNDED',
               escrow_status = 'REFUNDED',
               delivered_codes = CASE WHEN ? = 'RECALLED' THEN '' ELSE delivered_codes END,
               delivered_codes_json = CASE WHEN ? = 'RECALLED' THEN NULL ELSE delivered_codes_json END,
               updated_at = ?
           WHERE id = ?
             AND COALESCE(UPPER(status), '') != 'REFUNDED'
             AND COALESCE(UPPER(payment_status), '') != 'REFUNDED'
             ${platformReleasePinSql}`
        )
        .bind(codeDisposition, codeDisposition, nowIso, orderId),
    ];

    // 3. Inventory / stock handling
    if (codeDisposition === 'RECALLED') {
      stmts.push(
        db
          .prepare("UPDATE inventory_codes SET status = 'RECALLED' WHERE order_id = ? AND status IN ('SOLD', 'RESERVED')")
          .bind(orderId)
      );
      if (order.product_id) {
        stmts.push(
          db
            .prepare(
              `UPDATE store_products
               SET stock_quantity = (
                 SELECT COUNT(*) FROM inventory_codes WHERE product_id = store_products.id AND status = 'AVAILABLE'
               )
               WHERE id = ?
                 AND EXISTS (SELECT 1 FROM inventory_codes WHERE product_id = store_products.id)`
            )
            .bind(String(order.product_id))
        );
      }
    } else if (codeDisposition === 'RELEASED_AVAILABLE') {
      stmts.push(
        db
          .prepare(
            "UPDATE inventory_codes SET status = 'AVAILABLE', order_id = NULL, sold_at = NULL WHERE order_id = ? AND status = 'RESERVED'"
          )
          .bind(orderId)
      );
      if (order.product_id) {
        stmts.push(
          db
            .prepare(
              `UPDATE store_products
               SET stock_quantity = (
                 SELECT COUNT(*) FROM inventory_codes WHERE product_id = store_products.id AND status = 'AVAILABLE'
               )
               WHERE id = ?
                 AND EXISTS (SELECT 1 FROM inventory_codes WHERE product_id = store_products.id)`
            )
            .bind(String(order.product_id)),
          db
            .prepare(
              `UPDATE utilities
               SET stock_quantity = (
                 SELECT COUNT(*) FROM inventory_codes WHERE product_id = utilities.id AND status = 'AVAILABLE'
               )
               WHERE id = ?
                 AND EXISTS (SELECT 1 FROM inventory_codes WHERE product_id = utilities.id)`
            )
            .bind(String(order.product_id))
        );
      }
    } else if (codeDisposition === 'PHYSICAL_STOCK_RESTORED' && order.product_id) {
      const restQty = Math.max(1, Number(order.quantity || 1));
      stmts.push(
        db
          .prepare('UPDATE store_products SET stock_quantity = stock_quantity + ? WHERE id = ?')
          .bind(restQty, String(order.product_id)),
        db
          .prepare('UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?')
          .bind(restQty, String(order.product_id))
      );
    }

    // 4. Credit buyer Core wallet + atomic wallet_transactions insert
    stmts.push(
      db
        .prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
        .bind(refundAmount, nowIso, memberPre.id),
      db
        .prepare(
          `INSERT INTO wallet_transactions (
             id, member_id, member_email, type, amount,
             balance_before, balance_after, description, status, order_id, created_at
           )
           SELECT
             ?,
             m.id,
             COALESCE(NULLIF(m.email, ''), ?),
             'REFUND',
             ?,
             m.balance - ?,
             m.balance,
             ?,
             'COMPLETED',
             ?,
             ?
           FROM members m
           WHERE m.id = ?`
        )
        .bind(
          walletTxId,
          receiptObj.buyer_email || `${memberPre.id}@member.pine-mall.internal`,
          refundAmount,
          refundAmount,
          `Hoàn tiền đơn hàng #${orderCode} - ${order.product_title || 'Sản phẩm'} (${reason})`,
          orderId,
          nowIso,
          memberPre.id
        )
    );

    // 5. Sync seller_ledger + sellers if order had an escrow HOLD (strict balance guard, no unbacked minting)
    if (sellerRow && platformSellerClawback > 0) {
      if (isEscrowAlreadyReleased) {
        stmts.push(
          db
            .prepare(
              `UPDATE sellers
               SET available_balance_core = COALESCE(available_balance_core, 0) - ?,
                   updated_at = ?
               WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?`
            )
            .bind(platformSellerClawback, nowIso, sellerRow.id, platformSellerClawback)
        );
      } else {
        stmts.push(
          db
            .prepare(
              `UPDATE sellers
               SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
                   updated_at = ?
               WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
            )
            .bind(platformSellerClawback, nowIso, sellerRow.id, platformSellerClawback)
        );
      }
      stmts.push(
        db
          .prepare(
            `INSERT INTO seller_ledger (
               id, seller_id, order_id, type, amount_core,
               balance_held_after, balance_available_after, balance_withdrawn_after,
               actor, reason, created_at
             )
             SELECT
               ?,
               s.id,
               ?,
               'REFUND',
               -?,
               COALESCE(s.pending_balance_core, 0),
               COALESCE(s.available_balance_core, 0),
               COALESCE(s.withdrawn_balance_core, 0),
               ?,
               ?,
               ?
             FROM sellers s
             WHERE s.id = ?`
          )
          .bind(
            ledgerId,
            orderId,
            platformSellerClawback,
            actorName,
            `Hoàn tiền đơn sàn #${orderCode}: ${reason}`,
            nowIso,
            sellerRow.id
          )
      );
    }

    // 6. Audit row in security_logs (severity IN ('INFO','WARN','CRITICAL'))
    stmts.push(
      db
        .prepare(
          `INSERT INTO security_logs (
             id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
           ) VALUES (?, ?, ?, 'ADMIN_REFUND_ORDER', ?, ?, ?, 'WARN', ?, ?)`
        )
        .bind(
          auditId,
          actorName,
          actorEmail,
          orderId,
          receiptObj.buyer_email || memberPre.id,
          ipAddress,
          JSON.stringify({
            refund_op_id: cleanOpId,
            order_source: 'PLATFORM',
            order_code: orderCode,
            refunded_amount: refundAmount,
            wallet_tx_id: walletTxId,
            code_disposition: codeDisposition,
            reason,
          }),
          nowIso
        ),

      // 7. Exit Guard: guarantee order is REFUNDED and exact wallet_transactions row exists
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'REFUNDED' AND payment_status = 'REFUNDED')
              AND EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ? AND order_id = ? AND amount = ?)
             THEN 1
             ELSE json('{"bad_invariant')
           END`
        )
        .bind(orderId, walletTxId, orderId, refundAmount)
    );

    try {
      await db.batch(stmts);
    } catch (batchErr: any) {
      // Re-inspect D1 for idempotent replay or concurrent refund convergence before reporting failure
      const postReceipt = await readStoredRefundReceipt(db, cleanOpId).catch(() => null);
      const postSnap = await loadOrderSnapshotForAdmin(db, orderId).catch(() => null);
      if (postReceipt && postSnap) {
        if (postReceipt.payload_hash !== payloadHash) {
          return {
            httpStatus: 409,
            body: {
              success: false,
              error_code: 'REFUND_OP_ID_PAYLOAD_MISMATCH',
              rollback_confirmed: true,
              error: 'Định danh refund_op_id đã được gắn với một đơn hàng khác.',
              error_en: 'This refund_op_id is already bound to a different order.',
            },
          };
        }
        return buildConvergedAlreadyRefundedResponse(db, postSnap, postReceipt);
      }
      if (
        postSnap &&
        (String(postSnap.raw.status || '').toUpperCase() === 'REFUNDED' ||
          String(postSnap.raw.payment_status || '').toUpperCase() === 'REFUNDED')
      ) {
        return buildConvergedAlreadyRefundedResponse(db, postSnap, null);
      }
      const postEscrowReleased = Boolean(
        postSnap &&
          (String(postSnap.raw.escrow_status || '').toUpperCase() === 'RELEASED' ||
            Boolean(postSnap.raw.released_at))
      );
      if (postSnap && postEscrowReleased !== isEscrowAlreadyReleased) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'ORDER_RELEASE_STATE_CHANGED_CONCURRENTLY',
            rollback_confirmed: true,
            order: postSnap.normalized,
            error: `Trạng thái giải ngân của đơn #${orderCode} vừa thay đổi đồng thời; giao dịch hoàn tiền đã tự động hủy an toàn để tránh trừ nhầm quỹ. Vui lòng tải lại và thực hiện lại.`,
            error_en: `Escrow release state of order #${orderCode} changed concurrently; refund was safely rolled back. Please reload and retry.`,
          },
        };
      }

      return {
        httpStatus: 500,
        body: {
          success: false,
          error_code: 'REFUND_BATCH_ABORTED',
          rollback_confirmed: Boolean(postSnap && String(postSnap.raw.status || '').toUpperCase() !== 'REFUNDED'),
          error: 'Không thể hoàn tất giao dịch hoàn tiền trên D1: ' + String(batchErr?.message || batchErr),
          error_en: 'Could not complete atomic D1 refund transaction: ' + String(batchErr?.message || batchErr),
        },
      };
    }

    await reverseOrderSponsoredAttribution(db, orderId).catch(() => {});

    const [freshSnap, freshMember] = await Promise.all([
      loadOrderSnapshotForAdmin(db, orderId),
      db.prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1').bind(memberPre.id).first<any>(),
    ]);
    const balanceAfter = Number(freshMember?.balance ?? Number(memberPre.balance || 0) + refundAmount);

    return {
      httpStatus: 200,
      body: {
        success: true,
        committed: true,
        idempotent_replay: false,
        idempotentReplay: false,
        already_refunded: false,
        order_source: 'PLATFORM',
        orderId,
        orderCode,
        orderStatus: 'REFUNDED',
        refundedAmount: refundAmount,
        memberId: memberPre.id,
        buyerMemberId: memberPre.id,
        buyerEmail: receiptObj.buyer_email,
        newBalance: balanceAfter,
        buyerBalanceAfter: balanceAfter,
        walletTxId,
        codeDisposition,
        recalledCodesCount,
        reason,
        order: freshSnap?.normalized || { ...snapshot.normalized, status: 'REFUNDED', paymentStatus: 'REFUNDED' },
        message: `Đã hoàn tiền đơn hàng #${orderCode} thành công (${refundAmount.toLocaleString('vi-VN')} Core).`,
        message_en: `Successfully refunded order #${orderCode} (${refundAmount.toLocaleString('en-US')} Core).`,
      },
    };
  }

  // =========================================================================
  // BRANCH B: MARKETPLACE SELLER ORDER (`seller_orders`)
  // =========================================================================
  const so = snapshot.raw;
  let holdLedgerRow: { id: string; seller_id: string; amount_core: number } | null = null;
  try {
    holdLedgerRow = await db
      .prepare("SELECT id, seller_id, amount_core FROM seller_ledger WHERE order_id = ? AND type = 'HOLD' LIMIT 1")
      .bind(orderId)
      .first<{ id: string; seller_id: string; amount_core: number }>();
  } catch {
    return {
      httpStatus: 500,
      body: {
        success: false,
        error_code: 'SELLER_LEDGER_READ_FAILED',
        rollback_confirmed: true,
        error: 'Không thể đọc sổ cái bảo chứng HOLD của đơn gian hàng trên D1; giao dịch hoàn tiền chưa thực hiện.',
        error_en: 'Failed to read authoritative HOLD ledger from D1; refund aborted with zero balance mutation.',
      },
    };
  }
  const hasPaidEvidence = Boolean(
    holdLedgerRow ||
      so.sepay_transaction_id ||
      so.gateway_trans_id ||
      so.released_at
  );
  const eligibleSellerStatuses = ['PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED', 'RETURNED'];
  const isPaidCancelledOrReturned = ['CANCELLED', 'CANCELED'].includes(rawUpperStatus) && hasPaidEvidence;
  if (!eligibleSellerStatuses.includes(rawUpperStatus) && !isPaidCancelledOrReturned) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'ORDER_NOT_REFUNDABLE',
        rollback_confirmed: true,
        error: `Đơn gian hàng #${orderCode} đang ở trạng thái "${rawUpperStatus || 'PENDING_PAYMENT'}" nên không đủ điều kiện hoàn tiền.`,
        error_en: `Seller order #${orderCode} is in status "${rawUpperStatus || 'PENDING_PAYMENT'}" and is not eligible for refund.`,
      },
    };
  }

  // [P0-2] Buyer only paid (price_core - platform_discount_core); never mint platform voucher subsidy back into buyer balance!
  const sellerGrossCore = Math.round(Number(so.price_core || 0));
  const platformDiscountCore = Math.max(0, Math.round(Number(so.platform_discount_core || 0)));
  const refundAmount = Math.max(0, sellerGrossCore - platformDiscountCore);
  if (refundAmount <= 0) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'ORDER_ZERO_REFUND_AMOUNT',
        rollback_confirmed: true,
        error: `Giá trị thực thanh toán của đơn #${orderCode} bằng 0 nên không thể hoàn tiền.`,
        error_en: `Buyer paid amount for order #${orderCode} is 0; cannot issue refund.`,
      },
    };
  }

  const buyerId = String(so.buyer_member_id || '').trim();
  if (!buyerId) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'ORDER_MISSING_RECIPIENT_WALLET',
        rollback_confirmed: true,
        error: `Đơn gian hàng #${orderCode} thiếu mã người mua nhận hoàn tiền.`,
        error_en: `Seller order #${orderCode} is missing buyer member ID.`,
      },
    };
  }

  const memberPre = await db
    .prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1')
    .bind(buyerId)
    .first<{ id: string; email: string; balance: number }>();

  if (!memberPre) {
    return {
      httpStatus: 404,
      body: {
        success: false,
        error_code: 'RECIPIENT_MEMBER_NOT_FOUND',
        rollback_confirmed: true,
        error: `Không tìm thấy ví người mua (${buyerId}) của đơn #${orderCode}.`,
        error_en: `Buyer wallet (${buyerId}) for order #${orderCode} was not found.`,
      },
    };
  }

  const paymentChannel = String(so.payment_channel || 'CORE').toUpperCase().trim();
  const isDirectGateway = paymentChannel === 'DIRECT_SEPAY' || paymentChannel === 'DIRECT_MOMO' || paymentChannel === 'DIRECT_CRYPTO' || paymentChannel === 'DIRECT_ALIPAY' || paymentChannel === 'DIRECT_UNIVERSAL_QR';
  const isOrderAlreadyReleased = Boolean(so.released_at || rawUpperStatus === 'COMPLETED');
  const sellerId = String(so.seller_id || '').trim();
  const supplierSellerId = String(so.supplier_seller_id || '').trim();
  const isAffiliateOrder = Number(so.is_affiliate_order || 0) === 1 && Boolean(supplierSellerId) && supplierSellerId !== sellerId;

  let parsedAffiliateBreakdown: any = null;
  if (isAffiliateOrder && so.affiliate_breakdown) {
    try {
      parsedAffiliateBreakdown = JSON.parse(String(so.affiliate_breakdown));
    } catch {}
  }

  let sellerRow: { id: string; owner_member_id: string; pending_balance_core: number; available_balance_core: number } | null = null;
  let supplierSellerRow: { id: string; owner_member_id: string; pending_balance_core: number; available_balance_core: number } | null = null;
  let productOriginRow: { id: string; origin_product_id?: string | null } | null = null;
  let marketplaceLedgerMap = new Map<string, { hold: number; release: number; fee: number }>();
  try {
    [sellerRow, supplierSellerRow, productOriginRow, marketplaceLedgerMap] = await Promise.all([
      sellerId
        ? db
            .prepare('SELECT id, owner_member_id, pending_balance_core, available_balance_core FROM sellers WHERE id = ? LIMIT 1')
            .bind(sellerId)
            .first<{ id: string; owner_member_id: string; pending_balance_core: number; available_balance_core: number }>()
        : Promise.resolve(null),
      isAffiliateOrder
        ? db
            .prepare('SELECT id, owner_member_id, pending_balance_core, available_balance_core FROM sellers WHERE id = ? LIMIT 1')
            .bind(supplierSellerId)
            .first<{ id: string; owner_member_id: string; pending_balance_core: number; available_balance_core: number }>()
        : Promise.resolve(null),
      so.product_id
        ? db
            .prepare('SELECT id, origin_product_id FROM seller_products WHERE id = ? LIMIT 1')
            .bind(String(so.product_id))
            .first<{ id: string; origin_product_id?: string | null }>()
            .catch(() => null)
        : Promise.resolve(null),
      loadOrderLedgerTotals(db, orderId),
    ]);
  } catch {
    return {
      httpStatus: 500,
      body: {
        success: false,
        error_code: 'SELLER_LEDGER_READ_FAILED',
        rollback_confirmed: true,
        error: 'Không thể đọc sổ cái đối soát gian hàng trên D1; giao dịch hoàn tiền chưa thực hiện.',
        error_en: 'Failed to read authoritative marketplace ledger from D1; refund aborted with zero balance mutation.',
      },
    };
  }

  const sellerOwnerId = String(so.seller_owner_member_id || sellerRow?.owner_member_id || '').trim();
  const resellerLedger = sellerRow ? marketplaceLedgerMap.get(sellerRow.id) : undefined;
  const supplierLedger = supplierSellerRow ? marketplaceLedgerMap.get(supplierSellerRow.id) : undefined;
  const feeCore = Math.max(0, Math.round(Number(so.fee_core || 0)));
  const effectiveFeeCore = Math.max(feeCore, resellerLedger?.fee || 0);

  // Compute exact seller & affiliate clawbacks (zero unbacked Core minting, zero double fee deduction!)
  let directSellerOwnerDebit = refundAmount;
  let directSupplierClawback = 0;
  let releasedResellerClawback = Math.max(0, sellerGrossCore - effectiveFeeCore);
  let releasedSupplierClawback = 0;

  if (isDirectGateway) {
    if (isAffiliateOrder) {
      // Strictly honor affiliate_wholesale_reserved_core (0 means supplier was never reserved — do NOT fall back via ||)
      const wholesaleReserved = Math.max(
        0,
        Math.round(Number(so.affiliate_wholesale_reserved_core ?? 0))
      );
      directSupplierClawback = Math.min(refundAmount, wholesaleReserved);
      directSellerOwnerDebit = Math.max(0, refundAmount - directSupplierClawback);
    }

    if (directSellerOwnerDebit > 0) {
      if (!sellerOwnerId) {
        return {
          httpStatus: 400,
          body: {
            success: false,
            code: 'INSUFFICIENT_SELLER_BACKING_FOR_DIRECT_REFUND',
            error_code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
            rollback_confirmed: true,
            error: 'Đơn thu trực tiếp của gian hàng không thể trích từ quỹ Sàn khi không xác định được Ví Core chủ shop.',
            error_en: 'Direct seller-gateway orders cannot draw from platform funds without a valid seller owner Core wallet.',
          },
        };
      }
      const ownerWallet = await db
        .prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1')
        .bind(sellerOwnerId)
        .first<{ id: string; email: string; balance: number }>();
      if (!ownerWallet || Number(ownerWallet.balance || 0) < directSellerOwnerDebit) {
        return {
          httpStatus: 400,
          body: {
            success: false,
            code: 'INSUFFICIENT_SELLER_BACKING_FOR_DIRECT_REFUND',
            error_code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
            rollback_confirmed: true,
            error: `Đơn ${paymentChannel} thu tiền trực tiếp về shop; Ví Core của chủ gian hàng hiện không đủ ${directSellerOwnerDebit.toLocaleString('vi-VN')} Core để đối ứng hoàn tiền.`,
            error_en: `${paymentChannel} orders settle directly to the seller; seller owner Core wallet has less than ${directSellerOwnerDebit.toLocaleString('en-US')} Core required to back this refund.`,
          },
        };
      }
    }

    if (directSupplierClawback > 0) {
      const supAvail = Number(supplierSellerRow?.available_balance_core || 0);
      const supPending = Number(supplierSellerRow?.pending_balance_core || 0);
      const supBacking = isOrderAlreadyReleased ? supAvail : supPending;
      if (!supplierSellerRow || supBacking < directSupplierClawback) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND',
            rollback_confirmed: true,
            error: `Nhà cung cấp gốc của đơn liên shop #${orderCode} hiện không đủ ${directSupplierClawback.toLocaleString('vi-VN')} Core để hoàn đối ứng phần giá sỉ.`,
            error_en: `Original supplier for inter-shop order #${orderCode} has less than ${directSupplierClawback.toLocaleString('en-US')} Core required to claw back wholesale payout.`,
          },
        };
      }
    }
  } else {
    // CORE payment channel — enforce real seller backing (NO MAX(0, ...) unbacked Core minting!)
    if (!sellerRow) {
      return {
        httpStatus: 409,
        body: {
          success: false,
          error_code: 'SELLER_WALLET_NOT_FOUND',
          rollback_confirmed: true,
          error: `Không tìm thấy sổ cái gian hàng (${sellerId}) để đối ứng hoàn tiền đơn #${orderCode}.`,
          error_en: `Seller ledger account (${sellerId}) was not found to back refund for order #${orderCode}.`,
        },
      };
    }

    if (isOrderAlreadyReleased) {
      if (isAffiliateOrder && parsedAffiliateBreakdown) {
        // Affiliate RELEASE rows in escrow_service/marketplace_service are ALREADY net payouts (FEE row is informational only — never subtract .fee again!)
        const breakdownShippingFee = Math.max(0, Math.round(Number(parsedAffiliateBreakdown.shippingFee || 0)));
        releasedSupplierClawback =
          supplierLedger && supplierLedger.release > 0
            ? supplierLedger.release
            : Math.max(
                0,
                Math.round(Number(parsedAffiliateBreakdown.supplierPayout || 0)) + breakdownShippingFee
              );
        releasedResellerClawback =
          resellerLedger && resellerLedger.release > 0
            ? resellerLedger.release
            : Math.max(0, Math.round(Number(parsedAffiliateBreakdown.resellerPayout || 0)));
      } else {
        releasedResellerClawback =
          resellerLedger && resellerLedger.release > 0
            ? Math.max(0, resellerLedger.release - Math.max(feeCore, resellerLedger.fee))
            : Math.max(0, sellerGrossCore - effectiveFeeCore);
        releasedSupplierClawback = 0;
      }

      if (Number(sellerRow.available_balance_core || 0) < releasedResellerClawback) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            code: 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND',
            error_code: 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND',
            rollback_confirmed: true,
            error: `Đơn #${orderCode} đã giải ngân cho gian hàng nhưng số dư khả dụng của shop (${Number(sellerRow.available_balance_core || 0).toLocaleString('vi-VN')} Core) nhỏ hơn ${releasedResellerClawback.toLocaleString('vi-VN')} Core cần thu hồi. Không tự sinh Core khống.`,
            error_en: `Order #${orderCode} was already released, and seller available balance (${Number(sellerRow.available_balance_core || 0).toLocaleString('en-US')} Core) is below the ${releasedResellerClawback.toLocaleString('en-US')} Core clawback required. Refusing unbacked Core minting.`,
          },
        };
      }

      if (releasedSupplierClawback > 0) {
        if (!supplierSellerRow || Number(supplierSellerRow.available_balance_core || 0) < releasedSupplierClawback) {
          return {
            httpStatus: 409,
            body: {
              success: false,
              code: 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND',
              error_code: 'SELLER_AVAILABLE_BALANCE_INSUFFICIENT_FOR_RELEASED_REFUND',
              rollback_confirmed: true,
              error: `Đơn liên shop #${orderCode} đã giải ngân nhưng nhà cung cấp gốc không đủ ${releasedSupplierClawback.toLocaleString('vi-VN')} Core khả dụng để thu hồi đối ứng.`,
              error_en: `Released inter-shop order #${orderCode} cannot be refunded because supplier available balance is below ${releasedSupplierClawback.toLocaleString('en-US')} Core required for clawback.`,
            },
          };
        }
      }
    } else {
      // Unreleased CORE escrow: verify pending_balance_core >= sellerGrossCore
      if (Number(sellerRow.pending_balance_core || 0) < sellerGrossCore) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            code: 'SELLER_PENDING_ESCROW_INSUFFICIENT',
            error_code: 'SELLER_PENDING_ESCROW_INSUFFICIENT',
            rollback_confirmed: true,
            error: `Số dư bảo chứng đang giữ của gian hàng (${Number(sellerRow.pending_balance_core || 0).toLocaleString('vi-VN')} Core) không đủ ${sellerGrossCore.toLocaleString('vi-VN')} Core để hoàn đơn #${orderCode}.`,
            error_en: `Seller held escrow balance (${Number(sellerRow.pending_balance_core || 0).toLocaleString('en-US')} Core) is below ${sellerGrossCore.toLocaleString('en-US')} Core required to refund order #${orderCode}.`,
          },
        };
      }
    }
  }

  // Inspect seller digital code exposure (both original code_id and replacement_code_id)
  const isPhys = String(so.product_type || '').toLowerCase() === 'physical';
  const codeId = String(so.code_id || '').trim();
  const replacementCodeId = String(so.replacement_code_id || '').trim();
  const allCodeIdsToRecall = Array.from(new Set([codeId, replacementCodeId].filter(Boolean)));
  let codeViewRow: { id: string } | null = null;
  if (allCodeIdsToRecall.length > 0) {
    try {
      const placeholders = allCodeIdsToRecall.map(() => '?').join(', ');
      codeViewRow = await db
        .prepare(`SELECT id FROM seller_code_views WHERE code_id IN (${placeholders}) LIMIT 1`)
        .bind(...allCodeIdsToRecall)
        .first<{ id: string }>();
    } catch {
      return {
        httpStatus: 500,
        body: {
          success: false,
          error_code: 'CODE_EXPOSURE_CHECK_FAILED',
          rollback_confirmed: true,
          error: 'Không thể xác minh trạng thái hiển thị mã số trên D1; giao dịch hoàn tiền đã dừng an toàn để tránh hoàn mã đã lộ về kho.',
          error_en: 'Failed to verify digital code exposure state on D1; refund aborted to prevent returning an exposed code to stock.',
        },
      };
    }
  }
  const wasSellerCodeExposed =
    !isPhys &&
    (Boolean(codeViewRow) ||
      hasNonEmptyDeliveredCodes(so.delivered_code) ||
      hasNonEmptyDeliveredCodes(so.replacement_code) ||
      rawUpperStatus === 'DELIVERED' ||
      rawUpperStatus === 'COMPLETED');

  const codeDisposition: OrderRefundReceipt['code_disposition'] = isPhys
    ? ['PAID', 'PROCESSING'].includes(rawUpperStatus) && !so.tracking_code
      ? 'PHYSICAL_STOCK_RESTORED'
      : 'NONE'
    : allCodeIdsToRecall.length > 0
      ? wasSellerCodeExposed
        ? 'RECALLED'
        : 'RELEASED_AVAILABLE'
      : 'NONE';

  const recalledCodesCount = codeDisposition === 'RECALLED' ? allCodeIdsToRecall.length : 0;
  const stockRestoreProductId = String(productOriginRow?.origin_product_id || so.product_id || '').trim();
  const receiptObj: OrderRefundReceipt = {
    v: 1,
    op_id: cleanOpId,
    payload_hash: payloadHash,
    order_id: orderId,
    order_code: orderCode,
    order_source: 'MARKETPLACE',
    buyer_member_id: memberPre.id,
    buyer_email: memberPre.email || String(so.buyer_email || ''),
    refunded_amount: refundAmount,
    wallet_tx_id: walletTxId,
    ledger_id: !isDirectGateway && sellerRow ? ledgerId : null,
    code_disposition: codeDisposition,
    recalled_codes_count: recalledCodesCount,
    reason,
    actor: actorName,
    created_at: nowIso,
  };

  // Build schema-independent Entry Guard SQL pinning order release state + buyer + all required seller/owner balances
  const sellerReleasePinSql = isOrderAlreadyReleased
    ? `AND (released_at IS NOT NULL OR COALESCE(UPPER(status), '') = 'COMPLETED')`
    : `AND released_at IS NULL AND COALESCE(UPPER(status), '') != 'COMPLETED' AND NOT EXISTS (SELECT 1 FROM seller_ledger WHERE order_id = seller_orders.id AND UPPER(type) = 'RELEASE')`;
  const sellerEntryStatusesSql = isOrderAlreadyReleased
    ? `('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED', 'RETURNED', 'CANCELLED', 'CANCELED')`
    : `('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'REPORTED', 'DISPUTED', 'RETURNED', 'CANCELLED', 'CANCELED')`;

  const entryConditions: string[] = [
    `EXISTS (
       SELECT 1 FROM seller_orders
       WHERE id = ?
         AND deleted_at IS NULL
         AND COALESCE(UPPER(status), '') != 'REFUNDED'
         AND COALESCE(UPPER(status), '') IN ${sellerEntryStatusesSql}
         ${sellerReleasePinSql}
     )`,
    'EXISTS (SELECT 1 FROM members WHERE id = ?)',
  ];
  const entryBindings: any[] = [orderId, memberPre.id];

  if (isDirectGateway) {
    if (directSellerOwnerDebit > 0) {
      entryConditions.push('EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= ?)');
      entryBindings.push(sellerOwnerId, directSellerOwnerDebit);
    }
    if (directSupplierClawback > 0 && supplierSellerRow) {
      entryConditions.push(
        isOrderAlreadyReleased
          ? 'EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?)'
          : 'EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)'
      );
      entryBindings.push(supplierSellerRow.id, directSupplierClawback);
    }
  } else if (sellerRow) {
    if (isOrderAlreadyReleased) {
      if (releasedResellerClawback > 0) {
        entryConditions.push('EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?)');
        entryBindings.push(sellerRow.id, releasedResellerClawback);
      }
      if (releasedSupplierClawback > 0 && supplierSellerRow) {
        entryConditions.push('EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?)');
        entryBindings.push(supplierSellerRow.id, releasedSupplierClawback);
      }
    } else {
      entryConditions.push('EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)');
      entryBindings.push(sellerRow.id, sellerGrossCore);
    }
  }

  const hasDigitalFileGrantsTbl = Boolean(
    await db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='digital_file_grants' LIMIT 1")
      .first<{ name?: string }>()
      .catch(() => null)
  );

  const stmts: D1PreparedStatement[] = [
    // 0. Atomic Entry Guard
    db
      .prepare(
        `SELECT CASE
           WHEN ${entryConditions.join(' AND ')}
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(...entryBindings),

    // 1. Durable receipt
    db
      .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(receiptKey, JSON.stringify(receiptObj), nowIso),

    // 2. Conditional seller_orders transition -> REFUNDED (luôn xóa plaintext codes khi hoàn tiền — CRITICAL-08)
    db
      .prepare(
        `UPDATE seller_orders
         SET status = 'REFUNDED',
             refund_core = ?,
             resolution_type = 'REFUND',
             resolution_note = ?,
             resolved_at = ?,
             delivered_code = NULL,
             replacement_code = NULL,
             updated_at = ?
         WHERE id = ?
           AND deleted_at IS NULL
           AND COALESCE(UPPER(status), '') != 'REFUNDED'
           ${sellerReleasePinSql}`
      )
      .bind(refundAmount, reason, nowIso, nowIso, orderId),
  ];

  if (hasDigitalFileGrantsTbl) {
    stmts.push(
      db
        .prepare("UPDATE digital_file_grants SET status = 'REVOKED', updated_at = ? WHERE order_id = ? AND status != 'REVOKED'")
        .bind(nowIso, orderId)
    );
  }

  // 3. Code / physical stock handling (recall BOTH code_id & replacement_code_id; restore origin_product_id for affiliate)
  if (codeDisposition === 'RECALLED' && allCodeIdsToRecall.length > 0) {
    for (const cid of allCodeIdsToRecall) {
      stmts.push(
        db
          .prepare(
            "UPDATE seller_codes SET status = 'RECALLED', recalled_at = ?, updated_at = ? WHERE id = ? AND status IN ('SOLD', 'RESERVED')"
          )
          .bind(nowIso, nowIso, cid)
      );
    }
    if (codeViewRow) {
      const exId = `ex_adm_ref_${opHashShort}`;
      stmts.push(
        db
          .prepare(
            `INSERT INTO reconciliation_exceptions (
               id, run_id, source, reference_id, expected_amount, actual_amount,
               suggested_cause, status, resolved_by, resolved_note, created_at, updated_at
             ) VALUES (?, 'admin_order_refund', 'ADMIN_REFUND_CODE_VIEWED', ?, ?, 0, ?, 'RESOLVED', ?, ?, ?, ?)`
          )
          .bind(
            exId,
            orderCode,
            refundAmount,
            `Hoàn tiền đơn ${orderCode} sau khi mã đã xem; mã chuyển sang RECALLED. Lý do: ${reason}`,
            actorName,
            reason,
            nowIso,
            nowIso
          )
      );
    }
  } else if (codeDisposition === 'RELEASED_AVAILABLE' && codeId) {
    stmts.push(
      db
        .prepare(
          "UPDATE seller_codes SET status = 'IN_STOCK', order_id = NULL, sold_at = NULL, updated_at = ? WHERE id = ? AND status = 'RESERVED'"
        )
        .bind(nowIso, codeId)
    );
  } else if (codeDisposition === 'PHYSICAL_STOCK_RESTORED' && stockRestoreProductId) {
    stmts.push(
      db
        .prepare('UPDATE seller_products SET stock_quantity = COALESCE(stock_quantity, 0) + 1, updated_at = ? WHERE id = ?')
        .bind(nowIso, stockRestoreProductId)
    );
  }

  // 4. Financial settlement: strict clawback (ZERO MAX(0, ...) unbacked minting)
  if (isDirectGateway) {
    if (directSellerOwnerDebit > 0) {
      const sellerDebitTxId = `wtx_dir_deb_${opHashShort}`;
      stmts.push(
        db
          .prepare('UPDATE members SET balance = balance - ?, updated_at = ? WHERE id = ? AND balance >= ?')
          .bind(directSellerOwnerDebit, nowIso, sellerOwnerId, directSellerOwnerDebit),
        db
          .prepare(
            `INSERT INTO wallet_transactions (
               id, member_id, member_email, type, amount,
               balance_before, balance_after, description, status, order_id, created_at
             )
             SELECT
               ?,
               m.id,
               COALESCE(NULLIF(m.email, ''), ?),
               'DIRECT_ORDER_REFUND_DEBIT',
               -?,
               m.balance + ?,
               m.balance,
               ?,
               'COMPLETED',
               ?,
               ?
             FROM members m
             WHERE m.id = ?`
          )
          .bind(
            sellerDebitTxId,
            `${sellerOwnerId}@seller.pine-mall.internal`,
            directSellerOwnerDebit,
            directSellerOwnerDebit,
            `Đối ứng hoàn tiền đơn ${paymentChannel} #${orderCode} (${reason})`,
            orderId,
            nowIso,
            sellerOwnerId
          )
      );
    }
    if (directSupplierClawback > 0 && supplierSellerRow) {
      const supLedgerId = `led_sup_ref_${opHashShort}`;
      stmts.push(
        db
          .prepare(
            isOrderAlreadyReleased
              ? `UPDATE sellers
                 SET available_balance_core = COALESCE(available_balance_core, 0) - ?, updated_at = ?
                 WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?`
              : `UPDATE sellers
                 SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?, updated_at = ?
                 WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
          )
          .bind(directSupplierClawback, nowIso, supplierSellerRow.id, directSupplierClawback),
        db
          .prepare(
            `INSERT INTO seller_ledger (
               id, seller_id, order_id, type, amount_core,
               balance_held_after, balance_available_after, balance_withdrawn_after,
               actor, reason, created_at
             )
             SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
             FROM sellers s WHERE s.id = ?`
          )
          .bind(
            supLedgerId,
            orderId,
            directSupplierClawback,
            actorName,
            `Hoàn đối ứng giá sỉ liên shop #${orderCode}: ${reason}`,
            nowIso,
            supplierSellerRow.id
          )
      );
    }
  } else if (sellerRow) {
    if (isOrderAlreadyReleased) {
      if (releasedResellerClawback > 0) {
        stmts.push(
          db
            .prepare(
              `UPDATE sellers
               SET available_balance_core = COALESCE(available_balance_core, 0) - ?,
                   updated_at = ?
               WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?`
            )
            .bind(releasedResellerClawback, nowIso, sellerRow.id, releasedResellerClawback),
          db
            .prepare(
              `INSERT INTO seller_ledger (
                 id, seller_id, order_id, type, amount_core,
                 balance_held_after, balance_available_after, balance_withdrawn_after,
                 actor, reason, created_at
               )
               SELECT
                 ?,
                 s.id,
                 ?,
                 'REFUND',
                 -?,
                 COALESCE(s.pending_balance_core, 0),
                 COALESCE(s.available_balance_core, 0),
                 COALESCE(s.withdrawn_balance_core, 0),
                 ?,
                 ?,
                 ?
               FROM sellers s
               WHERE s.id = ?`
            )
            .bind(
              ledgerId,
              orderId,
              releasedResellerClawback,
              actorName,
              `Hoàn tiền thu hồi sau giải ngân đơn #${orderCode}: ${reason}`,
              nowIso,
              sellerRow.id
            )
        );
      }
      if (releasedSupplierClawback > 0 && supplierSellerRow) {
        const supLedgerId = `led_sup_ref_${opHashShort}`;
        stmts.push(
          db
            .prepare(
              `UPDATE sellers
               SET available_balance_core = COALESCE(available_balance_core, 0) - ?,
                   updated_at = ?
               WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?`
            )
            .bind(releasedSupplierClawback, nowIso, supplierSellerRow.id, releasedSupplierClawback),
          db
            .prepare(
              `INSERT INTO seller_ledger (
                 id, seller_id, order_id, type, amount_core,
                 balance_held_after, balance_available_after, balance_withdrawn_after,
                 actor, reason, created_at
               )
               SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
               FROM sellers s WHERE s.id = ?`
            )
            .bind(
              supLedgerId,
              orderId,
              releasedSupplierClawback,
              actorName,
              `Thu hồi phần nhà cung cấp đơn liên shop #${orderCode}: ${reason}`,
              nowIso,
              supplierSellerRow.id
            )
        );
      }
    } else {
      stmts.push(
        db
          .prepare(
            `UPDATE sellers
             SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
                 updated_at = ?
             WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
          )
          .bind(sellerGrossCore, nowIso, sellerRow.id, sellerGrossCore),
        db
          .prepare(
            `INSERT INTO seller_ledger (
               id, seller_id, order_id, type, amount_core,
               balance_held_after, balance_available_after, balance_withdrawn_after,
               actor, reason, created_at
             )
             SELECT
               ?,
               s.id,
               ?,
               'REFUND',
               -?,
               COALESCE(s.pending_balance_core, 0),
               COALESCE(s.available_balance_core, 0),
               COALESCE(s.withdrawn_balance_core, 0),
               ?,
               ?,
               ?
             FROM sellers s
             WHERE s.id = ?`
          )
          .bind(
            ledgerId,
            orderId,
            sellerGrossCore,
            actorName,
            `Hoàn tiền bảo chứng đơn gian hàng #${orderCode}: ${reason}`,
            nowIso,
            sellerRow.id
          )
      );
    }
  }

  // 5. Credit buyer wallet + insert buyer REFUND wallet_transactions + close open seller_disputes if any
  stmts.push(
    db
      .prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
      .bind(refundAmount, nowIso, memberPre.id),
    db
      .prepare(
        `INSERT INTO wallet_transactions (
           id, member_id, member_email, type, amount,
           balance_before, balance_after, description, status, order_id, created_at
         )
         SELECT
           ?,
           m.id,
           COALESCE(NULLIF(m.email, ''), ?),
           'REFUND',
           ?,
           m.balance - ?,
           m.balance,
           ?,
           'COMPLETED',
           ?,
           ?
         FROM members m
         WHERE m.id = ?`
      )
      .bind(
        walletTxId,
        receiptObj.buyer_email || `${memberPre.id}@member.pine-mall.internal`,
        refundAmount,
        refundAmount,
        `Hoàn tiền đơn gian hàng #${orderCode} - ${so.product_name || 'Sản phẩm'} (${reason})`,
        orderId,
        nowIso,
        memberPre.id
      ),
    db
      .prepare(
        `UPDATE seller_disputes
         SET status = 'RESOLVED_BUYER_REFUND',
             resolved_by = ?,
             resolution_note = ?,
             updated_at = ?
         WHERE order_id = ?
           AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED')`
      )
      .bind(actorName, reason, nowIso, orderId),
    db
      .prepare(
        `INSERT INTO security_logs (
           id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
         ) VALUES (?, ?, ?, 'ADMIN_REFUND_ORDER', ?, ?, ?, 'WARN', ?, ?)`
      )
      .bind(
        auditId,
        actorName,
        actorEmail,
        orderId,
        receiptObj.buyer_email || memberPre.id,
        ipAddress,
        JSON.stringify({
          refund_op_id: cleanOpId,
          order_source: 'MARKETPLACE',
          payment_channel: paymentChannel,
          order_code: orderCode,
          refunded_amount: refundAmount,
          wallet_tx_id: walletTxId,
          code_disposition: codeDisposition,
          reason,
        }),
        nowIso
      ),
    // 6. Exit Guard
    db
      .prepare(
        `SELECT CASE
           WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'REFUNDED')
            AND EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ? AND order_id = ? AND amount = ?)
            ${isDirectGateway && directSellerOwnerDebit > 0 ? 'AND EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= 0)' : ''}
            ${!isDirectGateway && sellerRow ? 'AND EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= 0 AND COALESCE(available_balance_core, 0) >= 0)' : ''}
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(
        ...[
          orderId,
          walletTxId,
          orderId,
          refundAmount,
          ...(isDirectGateway && directSellerOwnerDebit > 0 ? [sellerOwnerId] : []),
          ...(!isDirectGateway && sellerRow ? [sellerRow.id] : []),
        ]
      )
  );

  try {
    await db.batch(stmts);
  } catch (batchErr: any) {
    const postReceipt = await readStoredRefundReceipt(db, cleanOpId).catch(() => null);
    const postSnap = await loadOrderSnapshotForAdmin(db, orderId).catch(() => null);
    if (postReceipt && postSnap) {
      if (postReceipt.payload_hash !== payloadHash) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'REFUND_OP_ID_PAYLOAD_MISMATCH',
            rollback_confirmed: true,
            error: 'Định danh refund_op_id đã được gắn với một đơn hàng khác.',
            error_en: 'This refund_op_id is already bound to a different order.',
          },
        };
      }
      return buildConvergedAlreadyRefundedResponse(db, postSnap, postReceipt);
    }
    if (postSnap && String(postSnap.raw.status || '').toUpperCase() === 'REFUNDED') {
      return buildConvergedAlreadyRefundedResponse(db, postSnap, null);
    }
    const postReleased = Boolean(
      postSnap && (postSnap.raw.released_at || String(postSnap.raw.status || '').toUpperCase() === 'COMPLETED')
    );
    if (postSnap && postReleased !== isOrderAlreadyReleased) {
      return {
        httpStatus: 409,
        body: {
          success: false,
          error_code: 'ORDER_RELEASE_STATE_CHANGED_CONCURRENTLY',
          rollback_confirmed: true,
          order: postSnap.normalized,
          error: `Trạng thái giải ngân của đơn gian hàng #${orderCode} vừa thay đổi đồng thời; giao dịch hoàn tiền đã tự động hủy an toàn để tránh trừ nhầm quỹ bảo chứng của đơn khác. Vui lòng tải lại và thực hiện lại.`,
          error_en: `Escrow release state of marketplace order #${orderCode} changed concurrently; refund was safely rolled back to prevent draining another order's escrow. Please reload and retry.`,
        },
      };
    }

    return {
      httpStatus: 500,
      body: {
        success: false,
        error_code: 'REFUND_BATCH_ABORTED',
        rollback_confirmed: Boolean(postSnap && String(postSnap.raw.status || '').toUpperCase() !== 'REFUNDED'),
        error: 'Không thể hoàn tất giao dịch hoàn tiền đơn gian hàng trên D1: ' + String(batchErr?.message || batchErr),
        error_en: 'Could not complete atomic D1 seller-order refund transaction: ' + String(batchErr?.message || batchErr),
      },
    };
  }

  await reverseOrderSponsoredAttribution(db, orderId).catch(() => {});

  const [freshSnap, freshMember] = await Promise.all([
    loadOrderSnapshotForAdmin(db, orderId),
    db.prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1').bind(memberPre.id).first<any>(),
  ]);
  const balanceAfter = Number(freshMember?.balance ?? Number(memberPre.balance || 0) + refundAmount);

  return {
    httpStatus: 200,
    body: {
      success: true,
      committed: true,
      idempotent_replay: false,
      idempotentReplay: false,
      already_refunded: false,
      order_source: 'MARKETPLACE',
      payment_channel: paymentChannel,
      orderId,
      orderCode,
      orderStatus: 'REFUNDED',
      refundedAmount: refundAmount,
      memberId: memberPre.id,
      buyerMemberId: memberPre.id,
      buyerEmail: receiptObj.buyer_email,
      newBalance: balanceAfter,
      buyerBalanceAfter: balanceAfter,
      walletTxId,
      codeDisposition,
      recalledCodesCount,
      reason,
      order: freshSnap?.normalized || { ...snapshot.normalized, status: 'REFUNDED', paymentStatus: 'REFUNDED' },
      message: `Đã hoàn tiền đơn hàng #${orderCode} thành công (${refundAmount.toLocaleString('vi-VN')} Core).`,
      message_en: `Successfully refunded order #${orderCode} (${refundAmount.toLocaleString('en-US')} Core).`,
    },
  };
}

export function createDeterministicFallbackOpId(prefix: string): string {
  return `${prefix}_${Date.now()}_${generateCryptoHex(6)}`;
}
