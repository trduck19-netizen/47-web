import { getMarketplaceConfig, readPlatformWalletEnabledStrict, recordLedgerTransaction, releaseDirectGatewayOrderAtomic, releaseEscrowOrderAtomic } from './marketplace_service';
import { getBrandIdentity } from './brand_service';
import { applyPairCappedPositiveTrust, logTrustHookFailure, SELLER_INITIAL_REPUTATION } from './trust_service';
import { reverseOrderSponsoredAttribution } from './sponsored_slots_service';
import { hasSqliteTableStrict } from './voucher_helper';

async function getEscrowTableColsSafe(db: D1Database, tableName: string): Promise<Set<string>> {
  try {
    const info = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name?: string }>();
    return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

async function awardOrderCompletionTrust(
  db: D1Database,
  orderId: string,
  sellerId: string | undefined,
  buyerMemberId: string | undefined,
  amountCore: number
): Promise<void> {
  if (!sellerId || !buyerMemberId || sellerId === buyerMemberId) return;
  await applyPairCappedPositiveTrust(db, {
    entityType: 'SELLER',
    entityId: sellerId,
    counterpartyId: buyerMemberId,
    delta: 1,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: `Completed transaction and released escrow for order #${orderId}`,
    amountCore,
    refType: 'ORDER',
    refId: orderId,
    idempotencyKey: `order_completed_seller:${orderId}`,
  }).catch((err) => logTrustHookFailure('awardOrderCompletionTrustSeller', err, { orderId, sellerId }));

  await applyPairCappedPositiveTrust(db, {
    entityType: 'MEMBER',
    entityId: buyerMemberId,
    counterpartyId: sellerId,
    delta: 1,
    reasonCode: 'ORDER_COMPLETED',
    reasonText: `Completed confirmation for order #${orderId}`,
    amountCore,
    refType: 'ORDER',
    refId: orderId,
    idempotencyKey: `order_completed_buyer:${orderId}`,
  }).catch((err) => logTrustHookFailure('awardOrderCompletionTrustBuyer', err, { orderId, buyerMemberId }));
}

function generateSecureIdSuffix(length = 4): string {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('WebCrypto API (crypto.getRandomValues) is required to generate secure ID suffix. Failing closed.');
  }
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export interface EscrowHoldParams {
  orderId: string;
  sellerId?: string;
  amountCore: number;
  actor: string;
  reason?: string;
  productType?: 'digital' | 'physical';
  warrantyHours?: number;
}

/**
 * Ensures the official Universal Mall shop exists to record escrow ledger flows
 */
export async function ensureOfficialSeller(db: D1Database): Promise<string> {
  const defaultSellerId = 'seller_universal_mall';
  const existing = await db
    .prepare("SELECT id FROM sellers WHERE id = ? LIMIT 1")
    .bind(defaultSellerId)
    .first<any>();

  if (!existing) {
    const nowIso = new Date().toISOString();
    const brand = await getBrandIdentity(db).catch(() => ({ brandName: 'Pine Universal Mall' } as any));
    const bName = brand?.brandName || 'Pine Universal Mall';
    await db
      .prepare(`
        INSERT INTO sellers (
          id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
          description, status, reputation_score, pending_balance_core, available_balance_core, withdrawn_balance_core, created_at, updated_at
        ) VALUES (?, 'admin', ?, 'universal-mall-official',
          '0987654321', 'TPBANK', '00000000000', ?,
          ?, 'ACTIVE', ?, 0, 0, 0, ?, ?
        )
      `)
      .bind(
        defaultSellerId,
        `${bName} Official Store`,
        bName.toUpperCase().slice(0, 32),
        `Official flagship store of ${bName} - Multi-tier escrow protection (24h - 168h)`,
        SELLER_INITIAL_REPUTATION,
        nowIso,
        nowIso
      )
      .run()
      .catch(() => {});
  }
  return defaultSellerId;
}

/**
 * 1. Records multi-tier escrow hold after successful buyer payment
 * - Digital goods: hold 24-72h (per warranty_hours or 48h), 5% commission
 * - Physical goods: hold 168h (7 days), 2% commission
 */
export async function recordEscrowHold(
  db: D1Database,
  params: EscrowHoldParams
): Promise<{ success: boolean; holdUntil: string; ledgerId?: string; error?: string }> {
  try {
    const sellerId = params.sellerId || (await ensureOfficialSeller(db));
    const isPhys = String(params.productType || '').toLowerCase() === 'physical';
    const mConfig = await getMarketplaceConfig(db);
    const holdFeePct = isPhys ? mConfig.affiliate_physical_fee_pct : mConfig.affiliate_digital_fee_pct;
    const rawWarranty =
      params.warrantyHours !== undefined && params.warrantyHours !== null && Number.isFinite(Number(params.warrantyHours))
        ? Math.max(0, Math.min(8760, Math.floor(Number(params.warrantyHours))))
        : 48;
    const holdHours = isPhys ? 168 : rawWarranty;
    const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
    const feeRateDesc = `${holdFeePct}% commission fee`;

    const ledgerRes = await recordLedgerTransaction(db, {
      sellerId,
      orderId: params.orderId,
      type: 'HOLD',
      amountCore: params.amountCore,
      actor: params.actor,
      reason: params.reason || `Platform escrow hold (${holdHours}h) for order ${params.orderId} (${feeRateDesc})`,
    });

    if (!ledgerRes.success) {
      return { success: false, holdUntil, error: ledgerRes.error };
    }

    return {
      success: true,
      holdUntil,
      ledgerId: ledgerRes.ledgerId,
    };
  } catch (err: any) {
    return { success: false, holdUntil: '', error: err?.message };
  }
}

/**
 * 2. Buyer confirms receipt -> Immediately release escrow funds to the seller
 */
export async function confirmReceivedAndRelease(
  db: D1Database,
  orderId: string,
  userId?: string,
  actor = 'customer_confirm',
  isAdmin = false,
  options?: {
    allowDisputedAdminOverride?: boolean;
    resolveDisputeAdminId?: string;
    resolveDisputeNote?: string;
  }
): Promise<{ success: boolean; message: string; releasedAmount?: number }> {
  try {
    let order = await db
      .prepare("SELECT * FROM orders WHERE id = ? COLLATE NOCASE LIMIT 1")
      .bind(orderId)
      .first<any>();

    let isSellerOrderTable = false;
    if (!order) {
      order = await db
        .prepare("SELECT * FROM seller_orders WHERE (id = ? OR order_code = ?) AND deleted_at IS NULL LIMIT 1")
        .bind(orderId, orderId)
        .first<any>();
      if (order) {
        isSellerOrderTable = true;
      }
    }

    if (!order) {
      return { success: false, message: `Order ${orderId} not found.` };
    }

    // Verify ownership when userId is provided and caller is not an administrator (fail-closed if orderBuyerId missing)
    const orderBuyerId = isSellerOrderTable ? (order.buyer_member_id || order.member_id) : order.member_id;
    if (userId && !isAdmin && (!orderBuyerId || String(orderBuyerId) !== String(userId))) {
      return { success: false, message: 'You do not have permission to act on this order.' };
    }

    if (order.escrow_status === 'RELEASED' || order.status === 'COMPLETED' || order.released_at) {
      return { success: false, message: 'This order has already been released and completed.' };
    }

    const upperStatus = String(order.status || '').toUpperCase().trim();
    const upperEscrowStatus = String(order.escrow_status || '').toUpperCase().trim();
    const allowDisputed = Boolean(options?.allowDisputedAdminOverride && isAdmin);

    if (!isSellerOrderTable) {
      const allowedOrderEscrow = allowDisputed ? ['HOLDING', 'HELD', 'DISPUTED'] : ['HOLDING', 'HELD'];
      const blockedOrderStatuses = allowDisputed
        ? ['PENDING', 'PENDING_PAYMENT', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'RETURNED', 'COMPLETED']
        : ['PENDING', 'PENDING_PAYMENT', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'RETURNED', 'COMPLETED', 'REPORTED', 'DISPUTED'];
      if (
        !allowedOrderEscrow.includes(upperEscrowStatus) ||
        String(order.shipping_status || '').toUpperCase().trim() === 'RETURNED' ||
        blockedOrderStatuses.includes(upperStatus)
      ) {
        return { success: false, message: `Order status (${order.status || 'UNKNOWN'} / ${order.escrow_status || 'NONE'}) is not eligible for escrow release.` };
      }
    } else {
      const blockedSellerStatuses = allowDisputed
        ? ['COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED']
        : ['COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'REPORTED', 'DISPUTED', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'];
      if (blockedSellerStatuses.includes(upperStatus)) {
        return { success: false, message: `Order status ${order.status || 'UNKNOWN'} is not eligible for escrow release.` };
      }
    }

    const paymentChannelUpper = String(order.payment_channel || '').toUpperCase();
    const isDirectGateway =
      paymentChannelUpper === 'DIRECT_SEPAY' ||
      paymentChannelUpper === 'DIRECT_MOMO' ||
      paymentChannelUpper === 'DIRECT_CRYPTO' ||
      paymentChannelUpper === 'DIRECT_ALIPAY' ||
      paymentChannelUpper === 'DIRECT_UNIVERSAL_QR';

    if (isSellerOrderTable && isDirectGateway && Number(order.pending_manual_code) === 1) {
      return { success: false, message: 'Order is paid and awaiting code delivery.' };
    }

    if (
      !allowDisputed &&
      (order.escrow_status === 'DISPUTED' || order.status === 'REPORTED' || order.status === 'DISPUTED' || (isSellerOrderTable && String(order.report_reason || '').trim() !== ''))
    ) {
      return { success: false, message: 'This order has an unresolved dispute. Please wait for Administrator review.' };
    }

    const sellerId = order.seller_id || (await ensureOfficialSeller(db));
    const amount = Number(order.total_amount || order.price_core || 0);
    const isPhysical = String(order.product_type || '').toLowerCase() === 'physical' || Boolean(order.shipping_address);
    const mConfig = await getMarketplaceConfig(db);
    const feeRatePct = isPhysical ? mConfig.affiliate_physical_fee_pct : mConfig.affiliate_digital_fee_pct;
    const nowIso = new Date().toISOString();

    // Strict Platform Wallet isolation for direct seller-gateway orders (DIRECT_SEPAY / DIRECT_MOMO):
    // Must execute atomically in one db.batch() (never separate UPDATE seller_orders or swallow ledger errors)
    // so if supplier RELEASE fails, seller_orders cleanly rolls back to its previous state.
    if (isSellerOrderTable && isDirectGateway) {
      const atomicRes = await releaseDirectGatewayOrderAtomic(db, order, {
        actor,
        nowIso,
        paymentChannelUpper,
        requirePaidStatusOnly: false,
        reasonPrefix: 'Release wholesale funds for Affiliate order',
        allowDisputedAdminOverride: allowDisputed,
        resolveDisputeAdminId: options?.resolveDisputeAdminId,
        resolveDisputeNote: options?.resolveDisputeNote,
      });
      if (!atomicRes.success) {
        return {
          success: false,
          message:
            atomicRes.error ||
            `Failed to complete escrow release for ${paymentChannelUpper} order ${order.order_code || order.id}.`,
        };
      }
      // INVARIANT (Point #4): The 10,000 Core trust threshold is always computed on GROSS AMOUNT BEFORE VOUCHER DISCOUNTS
      const grossOrderAmountCore =
        Math.max(0, Number(amount || 0)) +
        Math.max(0, Number(order.discount_core ?? order.discount_amount ?? 0));
      await awardOrderCompletionTrust(
        db,
        String(order.id),
        sellerId,
        orderBuyerId ? String(orderBuyerId) : undefined,
        grossOrderAmountCore
      );
      return {
        success: true,
        message: `Confirmed delivery for ${paymentChannelUpper} order ${order.order_code || order.id} (0 Core added to Platform Wallet).`,
        releasedAmount: atomicRes.releasedAmount,
      };
    }

    // Execute 100% atomically in 1 db.batch() for both standard and Affiliate orders (release + fee + COMPLETED status)
    const atomicRelease = await releaseEscrowOrderAtomic(db, order, {
      isSellerOrderTable,
      sellerId,
      actor,
      nowIso,
      isPhysical,
      feeRatePct,
      requirePaidOrDeliveredOnly: false,
      allowDisputedAdminOverride: allowDisputed,
      resolveDisputeAdminId: options?.resolveDisputeAdminId,
      resolveDisputeNote: options?.resolveDisputeNote,
    });

    if (!atomicRelease.success) {
      return {
        success: false,
        message: atomicRelease.message,
      };
    }

    const feeCore = atomicRelease.feeCore;
    const logId1 = 'sec_' + Date.now().toString(36) + '_' + generateSecureIdSuffix(4);
    await db.prepare(`
      INSERT INTO security_logs (id, actor_name, action, target_id, severity, details, created_at)
      VALUES (?, ?, 'ESCROW_ORDER_CONFIRMED_RELEASE', ?, 'INFO', ?, ?)
    `).bind(logId1, actor, order.id, JSON.stringify({ amount, feeCore, sellerId }), nowIso)
      .run()
      .catch(() => {});

    // INVARIANT (Point #4): The 10,000 Core trust threshold is always computed on GROSS AMOUNT BEFORE VOUCHER DISCOUNTS
    const grossOrderAmountCore =
      Math.max(0, Number(amount || 0)) +
      Math.max(0, Number(order.discount_core ?? order.discount_amount ?? 0));
    await awardOrderCompletionTrust(
      db,
      String(order.id),
      sellerId,
      orderBuyerId ? String(orderBuyerId) : undefined,
      grossOrderAmountCore
    );

    return {
      success: true,
      message: atomicRelease.message,
      releasedAmount: atomicRelease.releasedAmount,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'System error while releasing order escrow.' };
  }
}

/**
 * 3. Automatically releases orders past the 168-hour window without disputes
 */
export async function autoReleaseDueEscrow(
  db: D1Database,
  actor = 'system_cron_168h'
): Promise<{ processed: number; successCount: number; errors: string[] }> {
  try {
    const [orderCols, sellerOrderCols] = await Promise.all([
      getEscrowTableColsSafe(db, 'orders'),
      getEscrowTableColsSafe(db, 'seller_orders'),
    ]);
    const ordersSupported =
      orderCols.size === 0 ||
      (orderCols.has('escrow_status') && orderCols.has('hold_until') && orderCols.has('shipping_status'));
    const sellerOrdersSupported =
      sellerOrderCols.size === 0 ||
      (sellerOrderCols.has('hold_until') &&
        sellerOrderCols.has('released_at') &&
        sellerOrderCols.has('deleted_at') &&
        sellerOrderCols.has('payment_channel') &&
        sellerOrderCols.has('pending_manual_code'));
    const soReportGuard =
      sellerOrderCols.size === 0 || sellerOrderCols.has('report_reason')
        ? "AND TRIM(COALESCE(report_reason, '')) = ''"
        : '';

    // Range bound +24h guarantees both ISO ('T') and SQLite space-separated (' ') timestamps <= now
    // are captured via idx_orders_escrow / idx_seller_orders_escrow_due before exact datetime() check.
    const holdScanUpperIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const dueOrdersRes = ordersSupported
      ? await db
          .prepare(`
            SELECT * FROM orders
            WHERE escrow_status IN ('HOLDING', 'HELD')
              AND hold_until IS NOT NULL
              AND hold_until <= ?
              AND datetime(hold_until) <= datetime('now')
              AND UPPER(COALESCE(status, '')) NOT IN ('PENDING', 'PENDING_PAYMENT', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'RETURNED', 'REPORTED', 'DISPUTED', 'COMPLETED')
              AND UPPER(COALESCE(shipping_status, '')) NOT IN ('RETURNED', 'CANCELLED', 'CANCELED')
              AND NOT EXISTS (
                SELECT 1 FROM seller_disputes sd
                WHERE sd.order_id = orders.id
                  AND UPPER(COALESCE(sd.status, '')) IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
              )
            LIMIT 50
          `)
          .bind(holdScanUpperIso)
          .all<any>()
      : { results: [] as any[] };

    const dueOrders = dueOrdersRes?.results || [];
    let successCount = 0;
    const errors: string[] = [];

    for (const ord of dueOrders) {
      const res = await confirmReceivedAndRelease(db, ord.id, undefined, actor);
      if (res.success) {
        successCount++;
      } else {
        errors.push(`Order ${ord.id}: ${res.message}`);
      }
    }

    // Also scan seller_orders (marketplace / affiliate orders, including SHIPPING orders past 168h without disputes)
    const dueSellerOrdersRes = sellerOrdersSupported
      ? await db
          .prepare(`
            SELECT id FROM seller_orders
            WHERE status IN ('PAID', 'DELIVERED', 'SHIPPING')
              ${soReportGuard}
              AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1)
              AND hold_until IS NOT NULL
              AND hold_until <= ?
              AND datetime(hold_until) <= datetime('now')
              AND released_at IS NULL
              AND deleted_at IS NULL
              AND NOT EXISTS (
                SELECT 1 FROM seller_disputes sd
                WHERE sd.order_id = seller_orders.id
                  AND UPPER(COALESCE(sd.status, '')) IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
              )
            LIMIT 50
          `)
          .bind(holdScanUpperIso)
          .all<any>()
      : { results: [] as any[] };

    const dueSellerOrders = dueSellerOrdersRes?.results || [];
    for (const sord of dueSellerOrders) {
      const res = await confirmReceivedAndRelease(db, sord.id, undefined, actor);
      if (res.success) {
        successCount++;
      } else {
        errors.push(`Order ${sord.id}: ${res.message}`);
      }
    }

    return {
      processed: dueOrders.length + dueSellerOrders.length,
      successCount,
      errors,
    };
  } catch (err: any) {
    return { processed: 0, successCount: 0, errors: [err?.message] };
  }
}

/**
 * 4. Buyer submits a dispute within the 168-hour escrow window
 */
export async function fileOrderDispute(
  db: D1Database,
  params: {
    orderId: string;
    userId: string;
    reason: string;
    detail?: string;
  }
): Promise<{ success: boolean; message: string; disputeId?: string }> {
  try {
    const { orderId, userId, reason, detail } = params;
    let order = await db
      .prepare("SELECT * FROM orders WHERE id = ? COLLATE NOCASE LIMIT 1")
      .bind(orderId)
      .first<any>();

    let isSellerOrderTable = false;
    if (!order) {
      order = await db
        .prepare("SELECT * FROM seller_orders WHERE (id = ? OR order_code = ?) AND deleted_at IS NULL LIMIT 1")
        .bind(orderId, orderId)
        .first<any>();
      if (order) isSellerOrderTable = true;
    }

    if (!order) {
      return { success: false, message: `Order ${orderId} not found.` };
    }

    const orderBuyerId = isSellerOrderTable ? (order.buyer_member_id || order.member_id) : order.member_id;
    if (!orderBuyerId || !userId || String(orderBuyerId) !== String(userId)) {
      return { success: false, message: 'You do not have permission to dispute another user order.' };
    }

    if (order.escrow_status === 'RELEASED' || order.status === 'COMPLETED' || order.released_at) {
      return { success: false, message: 'This order has already been released and can no longer be disputed under escrow.' };
    }

    if (order.escrow_status === 'DISPUTED' || order.status === 'REPORTED' || order.status === 'DISPUTED') {
      return { success: false, message: 'This order already has an active dispute under review.' };
    }

    const upperDisputeOrderStatus = String(order.status || '').toUpperCase().trim();
    const upperDisputeEscrow = String(order.escrow_status || '').toUpperCase().trim();
    if (
      ['REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'PENDING', 'PENDING_PAYMENT'].includes(upperDisputeOrderStatus) ||
      upperDisputeEscrow === 'REFUNDED'
    ) {
      return { success: false, message: `Order is currently in status "${order.status || upperDisputeEscrow}" and cannot open an escrow dispute.` };
    }

    const nowIso = new Date().toISOString();
    const disputeId = `dsp_${Date.now().toString(36)}_${generateSecureIdSuffix(4)}`;
    const sellerId = order.seller_id || (await ensureOfficialSeller(db));

    // For Affiliate orders, append supplier details to dispute context for 3-way resolution
    const finalDetail = order.is_affiliate_order === 1 && order.supplier_seller_id
      ? `[Affiliate 3-Way Dispute: Supplier ${order.supplier_seller_id} & Reseller ${order.seller_id}] ${detail || ''}`
      : (detail || '');

    // Execute atomically in 1 db.batch(): validate status + prevent duplicate open dispute + update order + insert dispute
    try {
      if (isSellerOrderTable) {
        await db.batch([
          db
            .prepare(`
              SELECT CASE
                WHEN EXISTS (
                  SELECT 1 FROM seller_orders
                  WHERE id = ?
                    AND released_at IS NULL
                    AND UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'RETURNED')
                )
                AND NOT EXISTS (
                  SELECT 1 FROM seller_disputes sd
                  WHERE sd.order_id = ?
                    AND UPPER(COALESCE(sd.status, '')) IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
                )
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `)
            .bind(order.id, order.id),
          db
            .prepare(`
              UPDATE seller_orders
              SET status = 'REPORTED',
                  report_reason = ?,
                  report_note = ?,
                  reported_at = ?,
                  updated_at = ?
              WHERE id = ?
                AND released_at IS NULL
                AND UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'RETURNED')
            `)
            .bind(reason, detail || '', nowIso, nowIso, order.id),
          db
            .prepare(`
              INSERT INTO seller_disputes (
                id, order_id, buyer_member_id, seller_id, reason, detail, status, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
            `)
            .bind(disputeId, order.id, userId, sellerId, reason, finalDetail, nowIso, nowIso),
        ]);
      } else {
        await db.batch([
          db
            .prepare(`
              SELECT CASE
                WHEN EXISTS (
                  SELECT 1 FROM orders
                  WHERE id = ?
                    AND UPPER(COALESCE(escrow_status, '')) IN ('HOLDING', 'HELD')
                    AND UPPER(COALESCE(status, '')) NOT IN ('REFUNDED', 'RESOLVED_REFUNDED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'PENDING', 'PENDING_PAYMENT', 'COMPLETED')
                )
                AND NOT EXISTS (
                  SELECT 1 FROM seller_disputes sd
                  WHERE sd.order_id = ?
                    AND UPPER(COALESCE(sd.status, '')) IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
                )
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `)
            .bind(order.id, order.id),
          db
            .prepare(`
              UPDATE orders
              SET escrow_status = 'DISPUTED',
                  dispute_reason = ?,
                  dispute_detail = ?,
                  updated_at = ?
              WHERE id = ?
                AND UPPER(COALESCE(escrow_status, '')) IN ('HOLDING', 'HELD')
            `)
            .bind(reason, detail || '', nowIso, order.id),
          db
            .prepare(`
              INSERT INTO seller_disputes (
                id, order_id, buyer_member_id, seller_id, reason, detail, status, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
            `)
            .bind(disputeId, order.id, userId, sellerId, reason, finalDetail, nowIso, nowIso),
        ]);
      }
    } catch {
      return {
        success: false,
        message: 'Unable to transition order to disputed status, or an open dispute already exists.',
      };
    }

    // For Affiliate orders, create a mirrored dispute record for the supplier so both parties have visibility
    if (order.is_affiliate_order === 1 && order.supplier_seller_id && order.supplier_seller_id !== sellerId) {
      const supDisputeId = `dsp_sup_${Date.now().toString(36)}_${generateSecureIdSuffix(4)}`;
      try {
        const supDisputeRes = await db.prepare(`
          INSERT INTO seller_disputes (
            id, order_id, buyer_member_id, seller_id, reason, detail, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)
        `).bind(supDisputeId, order.id, userId, order.supplier_seller_id, reason, finalDetail, nowIso, nowIso).run();

        if (!supDisputeRes.success) {
          throw new Error('Database error creating supplier dispute record.');
        }
      } catch (supErr: any) {
        console.error('[Escrow] Failed to create supplier dispute:', supErr);
        // Full 2-way rollback: remove reseller dispute #1 and restore order state
        await db.prepare("DELETE FROM seller_disputes WHERE id = ?").bind(disputeId).run().catch(() => {});
        if (isSellerOrderTable) {
          await db.prepare(`
            UPDATE seller_orders
            SET status = 'PAID', report_reason = NULL, report_note = NULL, reported_at = NULL, updated_at = ?
            WHERE id = ? AND status = 'REPORTED'
          `).bind(nowIso, order.id).run().catch(() => {});
        } else {
          await db.prepare(`
            UPDATE orders
            SET escrow_status = 'HELD', dispute_reason = NULL, dispute_detail = NULL, updated_at = ?
            WHERE id = ? AND escrow_status = 'DISPUTED'
          `).bind(nowIso, order.id).run().catch(() => {});
        }
        return {
          success: false,
          message: 'Error recording supplier dispute. Order status has been restored.',
        };
      }
    }

    const logId2 = 'sec_' + Date.now().toString(36) + '_' + generateSecureIdSuffix(4);
    await db.prepare(`
      INSERT INTO security_logs (id, actor_name, action, target_id, severity, details, created_at)
      VALUES (?, ?, 'ESCROW_ORDER_DISPUTED', ?, 'INFO', ?, ?)
    `).bind(logId2, userId, order.id, JSON.stringify({ disputeId, reason, detail }), nowIso)
      .run()
      .catch(() => {});

    return {
      success: true,
      message: 'Dispute submitted successfully! Order funds remain securely frozen in escrow until resolved by an Administrator.',
      disputeId,
    };
  } catch (err: any) {
    return { success: false, message: err?.message || 'Error submitting dispute.' };
  }
}

/**
 * 5. Administrator resolves dispute (Release to seller or Refund to buyer)
 */
export async function resolveAdminDispute(
  db: D1Database,
  params: {
    orderId: string;
    resolution: 'RELEASE' | 'REFUND';
    adminId: string;
    note?: string;
    disputeFinalStatus?: 'RESOLVED_BUYER_REFUND' | 'RESOLVED_REFUNDED';
  }
): Promise<{ success: boolean; code?: string; message: string; amountRefundedCore?: number }> {
  try {
    const { orderId, resolution, adminId, note } = params;
    let isSellerOrder = false;
    let order = await db
      .prepare("SELECT * FROM orders WHERE id = ? COLLATE NOCASE LIMIT 1")
      .bind(orderId)
      .first<any>();

    if (!order) {
      order = await db
        .prepare("SELECT * FROM seller_orders WHERE id = ? COLLATE NOCASE LIMIT 1")
        .bind(orderId)
        .first<any>();
      if (order) isSellerOrder = true;
    }

    if (!order) {
      return { success: false, message: `Order ${orderId} not found.` };
    }

    const sellerId = order.seller_id || (await ensureOfficialSeller(db));
    const amount = Number(order.total_amount || order.price_core || 0);
    const platformDiscountCore = Math.max(0, Number(order.platform_discount_core || 0));
    const buyerPaidCore = Math.max(0, amount - platformDiscountCore);
    const disputeStatusOnRefund = params.disputeFinalStatus || 'RESOLVED_BUYER_REFUND';
    const buyerMemberId = order.buyer_member_id || order.member_id;
    const nowIso = new Date().toISOString();

    if (resolution === 'RELEASE') {
      // Admin rules in favor of seller release (internal allowDisputedAdminOverride flag + atomic seller_disputes closure)
      const resolveNote = note || 'Administrator resolved dispute in favor of seller release';
      const relRes = await confirmReceivedAndRelease(
        db,
        order.id,
        undefined,
        `admin_resolve_${adminId}`,
        true,
        {
          allowDisputedAdminOverride: true,
          resolveDisputeAdminId: adminId,
          resolveDisputeNote: resolveNote,
        }
      );
      if (!relRes.success) return relRes;

      return {
        success: true,
        message: `Dispute resolved: Released ${amount.toLocaleString('en-US')} Core to seller.`,
      };
    } else {
      // Admin rules in favor of buyer refund (buyer wins dispute)
      if (order.escrow_status === 'REFUNDED' || order.status === 'REFUNDED') {
        return { success: false, message: 'This order has already been refunded.' };
      }
      if (order.escrow_status === 'RELEASED' || order.status === 'COMPLETED') {
        return { success: false, message: 'This order has already been released and cannot be refunded.' };
      }

      if (buyerPaidCore > 0) {
        const cleanBuyerId = String(buyerMemberId || '').trim();
        if (!cleanBuyerId || cleanBuyerId.startsWith('tg:')) {
          return {
            success: false,
            code: 'TELEGRAM_BUYER_CANNOT_RECEIVE_CORE_REFUND',
            message: 'Cannot refund Core to a Telegram guest account without a linked Platform Wallet.',
          };
        }
        const buyerRow = await db
          .prepare('SELECT id FROM members WHERE id = ? LIMIT 1')
          .bind(cleanBuyerId)
          .first<{ id?: string }>();
        if (!buyerRow?.id) {
          return {
            success: false,
            code: 'BUYER_MEMBER_NOT_FOUND',
            message: `Buyer member wallet (${cleanBuyerId}) not found for Core refund.`,
          };
        }
      }

      // Strict isolation for DIRECT_SEPAY / DIRECT_MOMO orders: 0 Core held on Platform -> MUST debit atomically from shop owner Core Wallet!
      const disputePayChannel = String(order.payment_channel || '').toUpperCase();
      const isDirectGatewayDispute =
        isSellerOrder &&
        (disputePayChannel === 'DIRECT_SEPAY' ||
          disputePayChannel === 'DIRECT_MOMO' ||
          disputePayChannel === 'DIRECT_CRYPTO' ||
          disputePayChannel === 'DIRECT_ALIPAY' ||
          disputePayChannel === 'DIRECT_UNIVERSAL_QR');

      if (isDirectGatewayDispute) {
        const walletGate = await readPlatformWalletEnabledStrict(db);
        if (!walletGate.enabled) {
          return {
            success: false,
            code: 'PLATFORM_WALLET_DISABLED',
            message: 'Platform wallet is currently paused; cannot process Core Wallet refund for direct-gateway orders.',
          };
        }
        const isAffDirect = Number(order.is_affiliate_order || 0) === 1 && Boolean(order.supplier_seller_id);
        const supplierIdDirect = isAffDirect ? String(order.supplier_seller_id || '').trim() : '';
        const directSupplierClawback = isAffDirect
          ? Math.max(0, Math.min(buyerPaidCore, Number(order.affiliate_wholesale_reserved_core ?? 0)))
          : 0;
        const directSellerDebit = Math.max(0, buyerPaidCore - directSupplierClawback);

        const sellerOwnerRow = await db
          .prepare('SELECT owner_member_id FROM sellers WHERE id = ? LIMIT 1')
          .bind(sellerId)
          .first<{ owner_member_id?: string }>();
        const sellerOwnerId = String(sellerOwnerRow?.owner_member_id || '').trim();
        if (directSellerDebit > 0) {
          if (!sellerOwnerId) {
            return {
              success: false,
              code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
              message: `Direct-gateway order (${disputePayChannel}) holds no platform escrow and shop owner Core Wallet could not be identified.`,
            };
          }
          const ownerWallet = await db
            .prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
            .bind(sellerOwnerId)
            .first<{ balance?: number }>();
          if (Number(ownerWallet?.balance || 0) < directSellerDebit) {
            return {
              success: false,
              code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
              message: `Order ${disputePayChannel} holds no platform escrow and shop owner Core Wallet lacks ${directSellerDebit.toLocaleString('en-US')} Core to refund buyer.`,
            };
          }
        }
        if (directSupplierClawback > 0 && supplierIdDirect) {
          const supRow = await db
            .prepare('SELECT pending_balance_core FROM sellers WHERE id = ? LIMIT 1')
            .bind(supplierIdDirect)
            .first<{ pending_balance_core?: number }>();
          if (Number(supRow?.pending_balance_core || 0) < directSupplierClawback) {
            return {
              success: false,
              code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
              message: `Source supplier (${supplierIdDirect}) wholesale escrow balance lacks ${directSupplierClawback.toLocaleString('en-US')} Core to refund Affiliate ${disputePayChannel} order.`,
            };
          }
        }

        const hasDigitalFileGrantsTbl = await hasSqliteTableStrict(db, 'digital_file_grants');

        const guardConds: string[] = [
          `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status NOT IN ('REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'COMPLETED'))`,
        ];
        const guardBinds: any[] = [order.id];
        if (directSellerDebit > 0) {
          guardConds.push(`EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= ?)`);
          guardBinds.push(sellerOwnerId, directSellerDebit);
        }
        if (directSupplierClawback > 0 && supplierIdDirect) {
          guardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
          guardBinds.push(supplierIdDirect, directSupplierClawback);
        }

        const directBatch: D1PreparedStatement[] = [
          db
            .prepare(
              `SELECT CASE
                 WHEN ${guardConds.join('\n                  AND ')}
                 THEN 1
                 ELSE json('{"bad_invariant')
               END`
            )
            .bind(...guardBinds),
          db
            .prepare(`UPDATE seller_orders SET status = 'REFUNDED', delivered_code = NULL, replacement_code = NULL, resolution_type = 'REFUND', resolution_note = ?, resolved_at = ?, updated_at = ? WHERE id = ? AND status NOT IN ('REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'COMPLETED')`)
            .bind(note || `Buyer refund per dispute resolution (${disputePayChannel} order)`, nowIso, nowIso, order.id),
        ];
        if (hasDigitalFileGrantsTbl) {
          directBatch.push(
            db
              .prepare(`UPDATE digital_file_grants SET status = 'REVOKED', updated_at = ? WHERE order_id = ? AND status != 'REVOKED'`)
              .bind(nowIso, order.id)
          );
        }

        if (directSellerDebit > 0 && sellerOwnerId) {
          const sellerDebitTxId = `tx_sref_${Date.now()}_${generateSecureIdSuffix(4)}`;
          directBatch.push(
            db
              .prepare(`UPDATE members SET balance = balance - ?, updated_at = ? WHERE id = ? AND balance >= ?`)
              .bind(directSellerDebit, nowIso, sellerOwnerId, directSellerDebit),
            db
              .prepare(
                `INSERT INTO wallet_transactions (
                  id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at
                )
                SELECT ?, m.id, COALESCE(NULLIF(m.email, ''), ?), 'DIRECT_ORDER_REFUND_DEBIT', -?, m.balance + ?, m.balance, ?, 'COMPLETED', ?, ?
                FROM members m WHERE m.id = ?`
              )
              .bind(
                sellerDebitTxId,
                `${sellerOwnerId}@seller.pine-mall.internal`,
                directSellerDebit,
                directSellerDebit,
                `Seller counter-debit for dispute refund on ${disputePayChannel} order ${order.order_code || order.id}`,
                order.id,
                nowIso,
                sellerOwnerId
              )
          );
        }

        if (directSupplierClawback > 0 && supplierIdDirect) {
          const supLedgerId = `led_sup_disp_${Date.now()}_${generateSecureIdSuffix(4)}`;
          directBatch.push(
            db
              .prepare(
                `UPDATE sellers
                 SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?, updated_at = ?
                 WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
              )
              .bind(directSupplierClawback, nowIso, supplierIdDirect, directSupplierClawback),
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
                order.id,
                directSupplierClawback,
                `admin_resolve_${adminId}`,
                `Wholesale clawback for Affiliate dispute refund on ${disputePayChannel} order ${order.order_code || order.id}`,
                nowIso,
                supplierIdDirect
              )
          );
        }

        if (buyerMemberId && buyerPaidCore > 0) {
          directBatch.push(
            db
              .prepare(`UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?`)
              .bind(buyerPaidCore, nowIso, buyerMemberId)
          );
          const txId = `tx_refund_${Date.now()}_${generateSecureIdSuffix(4)}`;
          directBatch.push(
            db
              .prepare(
                `INSERT INTO wallet_transactions (
                  id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at
                )
                SELECT ?, id, email, 'REFUND', ?, balance - ?, balance, ?, 'COMPLETED', ?, ?
                FROM members WHERE id = ?`
              )
              .bind(
                txId,
                buyerPaidCore,
                buyerPaidCore,
                `Dispute refund for ${disputePayChannel} order ${order.id} (funded by shop owner)`,
                order.id,
                nowIso,
                buyerMemberId
              )
          );
        }
        directBatch.push(
          db
            .prepare(`
              UPDATE seller_disputes
              SET status = ?,
                  seller_replacement_code = NULL,
                  resolved_by = ?,
                  resolution_note = ?,
                  updated_at = ?
              WHERE order_id = ?
                AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
            `)
            .bind(
              disputeStatusOnRefund,
              adminId,
              note || `Buyer refund per dispute resolution (${disputePayChannel} order)`,
              nowIso,
              order.id
            )
        );
        try {
          await db.batch(directBatch);
        } catch {
          return {
            success: false,
            code: 'SELLER_CORE_INSUFFICIENT_FOR_DIRECT_REFUND',
            message: `Unable to process counter-funded refund of ${buyerPaidCore.toLocaleString('en-US')} Core for ${disputePayChannel} order (insufficient counter-balance or concurrent update). Transaction safely rolled back.`,
          };
        }

        // Reverse sponsored ROAS attribution after atomic refund + R2 grant revocation commit
        await reverseOrderSponsoredAttribution(db, String(order.id)).catch(() => {});

        return {
          success: true,
          message: `Resolved ${disputePayChannel} dispute: Debited counter-balance and refunded ${buyerPaidCore.toLocaleString('en-US')} Core to buyer.`,
          amountRefundedCore: buyerPaidCore,
        };
      }

      // Standard Platform Wallet / Escrow order: execute 100% atomically in 1 db.batch()
      const hasDigitalFileGrantsTbl = await hasSqliteTableStrict(db, 'digital_file_grants');
      const isOrderAlreadyReleased = Boolean(order.released_at);
      const escrowCol = isOrderAlreadyReleased ? 'available_balance_core' : 'pending_balance_core';
      const isAffEscrow =
        isSellerOrder &&
        Number(order.is_affiliate_order || 0) === 1 &&
        Boolean(order.supplier_seller_id) &&
        String(order.supplier_seller_id) !== String(sellerId);
      const supplierIdEscrow = isAffEscrow ? String(order.supplier_seller_id || '').trim() : '';
      const feeDeducted = isOrderAlreadyReleased ? Math.max(0, Number(order.fee_core || 0)) : 0;
      const supplierClawback = isAffEscrow
        ? Math.max(0, Math.min(amount, Number(order.affiliate_wholesale_reserved_core ?? 0)))
        : 0;
      const resellerClawback = Math.max(0, amount - supplierClawback - feeDeducted);
      const refundReasonText = `Buyer refund per dispute ruling for order ${order.id}. Note: ${note || 'Defective or undelivered item'}`;

      const escrowGuards: string[] = [
        isSellerOrder
          ? `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status NOT IN ('REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'COMPLETED'))`
          : `EXISTS (SELECT 1 FROM orders WHERE id = ? AND COALESCE(escrow_status, '') NOT IN ('REFUNDED', 'RELEASED') AND status NOT IN ('COMPLETED', 'REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR'))`,
      ];
      const escrowGuardBinds: any[] = [order.id];
      if (resellerClawback > 0) {
        escrowGuards.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(${escrowCol}, 0) >= ?)`);
        escrowGuardBinds.push(sellerId, resellerClawback);
      }
      if (supplierClawback > 0 && supplierIdEscrow) {
        escrowGuards.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(${escrowCol}, 0) >= ?)`);
        escrowGuardBinds.push(supplierIdEscrow, supplierClawback);
      }

      const escrowBatch: D1PreparedStatement[] = [
        db
          .prepare(`
            SELECT CASE
              WHEN ${escrowGuards.join('\n             AND ')}
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `)
          .bind(...escrowGuardBinds),
        isSellerOrder
          ? db
              .prepare(`
                UPDATE seller_orders
                SET status = 'REFUNDED',
                    delivered_code = NULL,
                    replacement_code = NULL,
                    resolution_type = 'REFUND',
                    resolution_note = ?,
                    resolved_at = ?,
                    updated_at = ?
                WHERE id = ?
                  AND status NOT IN ('REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'COMPLETED')
              `)
              .bind(note || 'Buyer refund per dispute resolution', nowIso, nowIso, order.id)
          : db
              .prepare(`
                UPDATE orders
                SET status = 'REFUNDED',
                    escrow_status = 'REFUNDED',
                    delivered_codes = '[]',
                    updated_at = ?
                WHERE id = ?
                  AND COALESCE(escrow_status, '') NOT IN ('REFUNDED', 'RELEASED')
                  AND status NOT IN ('COMPLETED', 'REFUNDED', 'RESOLVED_REFUNDED', 'REFUNDED_SUPPLIER_ERROR')
              `)
              .bind(nowIso, order.id),
      ];
      if (hasDigitalFileGrantsTbl) {
        escrowBatch.push(
          db
            .prepare(`UPDATE digital_file_grants SET status = 'REVOKED', updated_at = ? WHERE order_id = ? AND status != 'REVOKED'`)
            .bind(nowIso, order.id)
        );
      }

      if (resellerClawback > 0) {
        const ledId = `led_admdisp_${Date.now()}_${generateSecureIdSuffix(4)}`;
        escrowBatch.push(
          db
            .prepare(`
              UPDATE sellers
              SET ${escrowCol} = COALESCE(${escrowCol}, 0) - ?, updated_at = ?
              WHERE id = ? AND COALESCE(${escrowCol}, 0) >= ?
            `)
            .bind(resellerClawback, nowIso, sellerId, resellerClawback),
          db
            .prepare(`
              INSERT INTO seller_ledger (
                id, seller_id, order_id, type, amount_core,
                balance_held_after, balance_available_after, balance_withdrawn_after,
                actor, reason, created_at
              )
              SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
              FROM sellers s WHERE s.id = ?
            `)
            .bind(ledId, order.id, resellerClawback, `admin_resolve_${adminId}`, refundReasonText, nowIso, sellerId)
        );
      }

      if (supplierClawback > 0 && supplierIdEscrow) {
        const supLedId = `led_admsup_${Date.now()}_${generateSecureIdSuffix(4)}`;
        escrowBatch.push(
          db
            .prepare(`
              UPDATE sellers
              SET ${escrowCol} = COALESCE(${escrowCol}, 0) - ?, updated_at = ?
              WHERE id = ? AND COALESCE(${escrowCol}, 0) >= ?
            `)
            .bind(supplierClawback, nowIso, supplierIdEscrow, supplierClawback),
          db
            .prepare(`
              INSERT INTO seller_ledger (
                id, seller_id, order_id, type, amount_core,
                balance_held_after, balance_available_after, balance_withdrawn_after,
                actor, reason, created_at
              )
              SELECT ?, s.id, ?, 'REFUND', -?, COALESCE(s.pending_balance_core, 0), COALESCE(s.available_balance_core, 0), COALESCE(s.withdrawn_balance_core, 0), ?, ?, ?
              FROM sellers s WHERE s.id = ?
            `)
            .bind(supLedId, order.id, supplierClawback, `admin_resolve_${adminId}`, refundReasonText, nowIso, supplierIdEscrow)
        );
      }

      if (buyerMemberId && buyerPaidCore > 0) {
        const txId = `tx_refund_${Date.now()}_${generateSecureIdSuffix(4)}`;
        escrowBatch.push(
          db
            .prepare(`
              UPDATE members
              SET balance = balance + ?, updated_at = ?
              WHERE id = ?
            `)
            .bind(buyerPaidCore, nowIso, buyerMemberId),
          db
            .prepare(`
              INSERT INTO wallet_transactions (
                id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at
              )
              SELECT ?, id, email, 'REFUND', ?, balance - ?, balance, ?, 'COMPLETED', ?, ?
              FROM members WHERE id = ?
            `)
            .bind(txId, buyerPaidCore, buyerPaidCore, `Escrow dispute refund for order ${order.id}`, order.id, nowIso, buyerMemberId)
        );
      }

      escrowBatch.push(
        db
          .prepare(`
            UPDATE seller_disputes
            SET status = ?,
                seller_replacement_code = NULL,
                resolved_by = ?,
                resolution_note = ?,
                updated_at = ?
            WHERE order_id = ?
              AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')
          `)
          .bind(disputeStatusOnRefund, adminId, note || 'Buyer refund per dispute resolution', nowIso, order.id)
      );

      try {
        await db.batch(escrowBatch);
      } catch {
        return {
          success: false,
          code: 'DISPUTE_REFUND_CONFLICT_OR_INSUFFICIENT_ESCROW',
          message: 'Unable to refund dispute: order was already processed or seller escrow balance is insufficient.',
        };
      }

      // Reverse sponsored ROAS attribution after atomic refund + R2 grant revocation commit
      await reverseOrderSponsoredAttribution(db, String(order.id)).catch(() => {});

      return {
        success: true,
        message: `Dispute resolved: Successfully refunded ${buyerPaidCore.toLocaleString('en-US')} Core to buyer wallet.`,
        amountRefundedCore: buyerPaidCore,
      };
    }
  } catch (err: any) {
    return { success: false, message: err?.message || 'System error while resolving dispute.' };
  }
}
