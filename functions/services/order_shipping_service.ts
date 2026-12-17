import {
  CarrierCode,
  createCarrierShipment,
  getTrackingLookupUrl,
  normalizeCarrierCode,
  ShippingCarrierEnv,
} from './shipping_carrier_service';
import {
  normalizePlatformOrderStates,
  normalizeSellerOrderStates,
  resolvePaymentMethodGroup,
  resolveSpecificPlatformPaymentMethod,
  resolveSpecificSellerPaymentMethod,
} from './order_status_service';

export const SHIP_CREATE_OP_PREFIX = 'wcg_ship_create_op_v1:';
export const ADMIN_SHIP_UPDATE_OP_PREFIX = 'wcg_admin_ship_op_v1:';
const VALID_OP_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const SHIP_CREATE_LEASE_MS = 15_000;

export type ShipmentStateKind =
  | 'CONFIRMED'
  | 'PENDING_WAYBILL'
  | 'CARRIER_NOT_CONFIGURED'
  | 'CARRIER_ERROR'
  | 'TIMEOUT_UNVERIFIED';

export const MONOTONIC_SHIPPING_RANK: Record<string, number> = {
  PENDING: 0,
  PROCESSING: 5,
  CREATED: 10,
  PICKING: 15,
  PICKED_UP: 20,
  SHIPPING: 30,
  IN_TRANSIT: 30,
  OUT_FOR_DELIVERY: 40,
  RETURNED: 90,
  CANCELLED: 90,
  DELIVERED: 100,
  COMPLETED: 100,
};

const CARRIER_DISPLAY_NAMES: Record<CarrierCode, string> = {
  GHTK: 'Giao Hang Tiet Kiem (GHTK)',
  GHN: 'Giao Hang Nhanh (GHN)',
  VTP: 'Viettel Post (VTP)',
};

export interface ShipCreateOpState {
  v: 1;
  order_id: string;
  last_op_id: string;
  state: 'IN_FLIGHT' | 'CONFIRMED' | 'CARRIER_NOT_CONFIGURED' | 'CARRIER_ERROR' | 'TIMEOUT_UNVERIFIED';
  carrier: CarrierCode;
  tracking_code: string | null;
  error_code: string | null;
  error_message: string | null;
  lease_expires_at: string | null;
  updated_at: string;
}

export interface ShipmentCallerIdentity {
  isAdmin: boolean;
  adminName?: string;
  adminEmail?: string;
  memberId?: string;
  sellerId?: string;
  ipAddress?: string;
}

export interface OrderShippingHttpResult {
  httpStatus: number;
  body: Record<string, any>;
}

export function isValidShippingOpId(raw: unknown): raw is string {
  return typeof raw === 'string' && VALID_OP_ID_RE.test(raw.trim());
}

function generateCryptoHex(byteLen = 8): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface ResolvedPhysicalOrderContext {
  source: 'PLATFORM' | 'MARKETPLACE';
  orderId: string;
  orderCode: string;
  parentOrderId: string | null;
  parentOrderCode: string | null;
  buyerMemberId: string;
  buyerEmail: string;
  sellerId: string | null;
  supplierSellerId?: string | null;
  isPhysical: boolean;
  isPaidEligibleForShipment: boolean;
  rawStatus: string;
  normalizedStatus: string;
  shippingStatus: string;
  carrierCode: CarrierCode;
  carrierLabel: string;
  trackingCode: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  shippingNote: string;
  shippingFee: number;
  productTitle: string;
  quantity: number;
  amount: number;
  ambiguousPhysicalChildCount?: number;
  normalizedAdminOrder: Record<string, any>;
}

export function parseSellerVariantShippingMeta(rawJson: unknown): {
  variant_id?: string;
  variant_name?: string;
  shipping_fee?: number;
  recipient_name?: string;
  recipient_phone?: string;
  shipping_note?: string;
  unit_price_core?: number;
} {
  if (!rawJson) return {};
  try {
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {}
  return {};
}

export async function resolveOrderForShipping(
  db: D1Database,
  targetId: string,
  allowTrackingFallback = true
): Promise<ResolvedPhysicalOrderContext | null> {
  const cleanId = String(targetId || '').trim();
  if (!cleanId) return null;

  const pRow = await db
    .prepare('SELECT * FROM orders WHERE id = ? OR order_code = ? LIMIT 1')
    .bind(cleanId, cleanId)
    .first<any>();

  if (pRow) {
    const norm = normalizePlatformOrderStates(pRow);
    const specificMethod = resolveSpecificPlatformPaymentMethod(pRow);
    const methodGroup = resolvePaymentMethodGroup({ paymentMethod: specificMethod, orderId: pRow.id });
    const rawStatusUpper = String(pRow.status || '').toUpperCase().trim();
    const rawPayUpper = String(pRow.payment_status || '').toUpperCase().trim();
    const isPhys =
      norm.orderType === 'PHYSICAL' ||
      String(pRow.product_type || '').toLowerCase() === 'physical' ||
      Boolean(String(pRow.shipping_address || '').trim());
    const isPaid =
      rawUpperNotRefunded(rawStatusUpper, rawPayUpper) &&
      !['REPORTED', 'DISPUTED', 'RETURNED'].includes(rawStatusUpper) &&
      String(pRow.escrow_status || '').toUpperCase().trim() !== 'DISPUTED' &&
      (rawPayUpper === 'PAID' ||
        ['PROCESSING', 'HOLDING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'PAID'].includes(rawStatusUpper));
    const carrierRaw = String(pRow.shipping_carrier || 'GHTK').trim();
    const carrierCode = normalizeCarrierCode(carrierRaw);
    const amountNum = Number(pRow.total_amount ?? pRow.price_paid ?? 0);
    const shippingFee = Number(pRow.shipping_fee || 0);
    const trackingCode = String(pRow.tracking_code || '').trim();

    return {
      source: 'PLATFORM',
      orderId: String(pRow.id),
      orderCode: String(pRow.order_code || pRow.id),
      parentOrderId: null,
      parentOrderCode: null,
      buyerMemberId: String(pRow.member_id || pRow.user_id || '').trim(),
      buyerEmail: String(pRow.buyer_email || pRow.customer_email || '').trim(),
      sellerId: pRow.seller_id ? String(pRow.seller_id) : 'seller_universal_mall',
      isPhysical: isPhys,
      isPaidEligibleForShipment: isPhys && isPaid,
      rawStatus: rawStatusUpper,
      normalizedStatus: norm.status,
      shippingStatus: String(pRow.shipping_status || norm.shippingStatus || 'PENDING').toUpperCase(),
      carrierCode,
      carrierLabel: carrierRaw || CARRIER_DISPLAY_NAMES[carrierCode],
      trackingCode,
      recipientName: String(pRow.customer_name || pRow.buyer_email || 'Customer').trim(),
      recipientPhone: String(pRow.customer_phone || '').trim(),
      recipientAddress: String(pRow.shipping_address || '').trim(),
      shippingNote: String(pRow.shipping_notes || '').trim(),
      shippingFee,
      productTitle: String(pRow.product_title || 'Product'),
      quantity: Math.max(1, Number(pRow.quantity || 1)),
      amount: amountNum,
      normalizedAdminOrder: {
        id: String(pRow.id),
        orderCode: String(pRow.order_code || pRow.id),
        orderSource: 'PLATFORM',
        memberId: String(pRow.member_id || pRow.user_id || ''),
        buyerName: String(pRow.customer_name || pRow.buyer_email || 'Customer'),
        buyerEmail: String(pRow.buyer_email || pRow.customer_email || ''),
        buyerPhone: String(pRow.customer_phone || ''),
        shippingName: String(pRow.customer_name || ''),
        shippingPhone: String(pRow.customer_phone || ''),
        shippingAddress: String(pRow.shipping_address || ''),
        shippingNote: String(pRow.shipping_notes || ''),
        productId: String(pRow.product_id || ''),
        productTitle: String(pRow.product_title || ''),
        orderType: isPhys ? 'PHYSICAL' : 'DIGITAL',
        quantity: Math.max(1, Number(pRow.quantity || 1)),
        amount: amountNum,
        totalAmount: amountNum,
        shippingFee,
        paymentMethod: specificMethod,
        paymentMethodGroup: methodGroup,
        paymentStatus: norm.paymentStatus,
        shippingStatus: norm.shippingStatus,
        carrier: carrierRaw || CARRIER_DISPLAY_NAMES[carrierCode],
        shippingCarrier: carrierRaw || carrierCode,
        trackingCode,
        status: norm.status,
        rawStatus: norm.rawStatus,
        createdAt: pRow.created_at,
      },
    };
  }

  const sMatches = await db
    .prepare(
      `SELECT so.*, spo.parent_order_code
       FROM seller_orders so
       LEFT JOIN seller_parent_orders spo ON spo.id = so.parent_order_id
       WHERE (so.id = ? OR so.order_code = ? OR so.parent_order_id = ? OR spo.parent_order_code = ?)
         AND so.deleted_at IS NULL
       ORDER BY
         CASE WHEN so.id = ? OR so.order_code = ? THEN 0 ELSE 1 END ASC,
         CASE WHEN LOWER(COALESCE(so.product_type, '')) = 'physical' THEN 0 ELSE 1 END ASC,
         so.created_at ASC
       LIMIT 10`
    )
    .bind(cleanId, cleanId, cleanId, cleanId, cleanId, cleanId)
    .all<any>()
    .then((r) => r?.results || [])
    .catch(async () => {
      const r = await db
        .prepare(
          `SELECT * FROM seller_orders
           WHERE (id = ? OR order_code = ? OR parent_order_id = ?) AND deleted_at IS NULL
           ORDER BY CASE WHEN id = ? OR order_code = ? THEN 0 ELSE 1 END ASC,
                    CASE WHEN LOWER(COALESCE(product_type, '')) = 'physical' THEN 0 ELSE 1 END ASC,
                    created_at ASC
           LIMIT 10`
        )
        .bind(cleanId, cleanId, cleanId, cleanId, cleanId)
        .all<any>();
      return r?.results || [];
    });

  const sRow = sMatches[0] || null;
  let ambiguousPhysicalChildCount = 0;
  if (sRow && String(sRow.id) !== cleanId && String(sRow.order_code || '') !== cleanId) {
    const physicalChildren = sMatches.filter(
      (r) => String(r?.product_type || '').toLowerCase() === 'physical' || Boolean(String(r?.shipping_address || '').trim())
    );
    if (physicalChildren.length > 1) {
      ambiguousPhysicalChildCount = physicalChildren.length;
    }
  }

  if (!sRow) {
    if (allowTrackingFallback) {
      const pByTrack = await db
        .prepare('SELECT id FROM orders WHERE tracking_code = ? LIMIT 1')
        .bind(cleanId)
        .first<{ id?: string }>();
      if (pByTrack?.id && String(pByTrack.id) !== cleanId) {
        return resolveOrderForShipping(db, String(pByTrack.id), false);
      }
      const sByTrack = await db
        .prepare('SELECT id FROM seller_orders WHERE tracking_code = ? AND deleted_at IS NULL LIMIT 1')
        .bind(cleanId)
        .first<{ id?: string }>();
      if (sByTrack?.id && String(sByTrack.id) !== cleanId) {
        return resolveOrderForShipping(db, String(sByTrack.id), false);
      }
      const shipByTrack = await db
        .prepare('SELECT order_id FROM shipping_orders WHERE tracking_code = ? OR id = ? LIMIT 1')
        .bind(cleanId, cleanId)
        .first<{ order_id?: string }>();
      if (shipByTrack?.order_id && String(shipByTrack.order_id) !== cleanId) {
        return resolveOrderForShipping(db, String(shipByTrack.order_id), false);
      }
    }
    return null;
  }

  const norm = normalizeSellerOrderStates(sRow);
  const specificMethod = resolveSpecificSellerPaymentMethod(sRow);
  const methodGroup = resolvePaymentMethodGroup({
    paymentMethod: specificMethod,
    paymentChannel: sRow.payment_channel,
    orderId: sRow.id,
  });
  const meta = parseSellerVariantShippingMeta(sRow.selected_variant_json);
  const rawStatusUpper = String(sRow.status || '').toUpperCase().trim();
  const isPhys =
    norm.orderType === 'PHYSICAL' ||
    String(sRow.product_type || '').toLowerCase() === 'physical' ||
    Boolean(String(sRow.shipping_address || '').trim());
  const isPaid =
    !['PENDING_PAYMENT', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED', 'REPORTED', 'DISPUTED', 'RETURNED'].includes(rawStatusUpper) &&
    ['PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED'].includes(rawStatusUpper);

  const carrierRaw = String(sRow.shipping_carrier || 'GHTK').trim();
  const carrierCode = normalizeCarrierCode(carrierRaw);
  const trackingCode = String(sRow.tracking_code || '').trim();
  const recipientName = String(meta.recipient_name || sRow.buyer_name || sRow.buyer_email || 'Customer').trim();
  const recipientPhone = String(meta.recipient_phone || '').trim();
  const recipientAddress = String(sRow.shipping_address || '').trim();
  const shippingNote = String(meta.shipping_note || sRow.fulfillment_note || sRow.buyer_note || '').trim();
  const shippingFee = Math.max(0, Number(meta.shipping_fee || 0));
  const amountNum = Number(sRow.price_core || 0);

  return {
    source: 'MARKETPLACE',
    orderId: String(sRow.id),
    orderCode: String(sRow.order_code || sRow.parent_order_code || sRow.id),
    parentOrderId: sRow.parent_order_id ? String(sRow.parent_order_id) : null,
    parentOrderCode: sRow.parent_order_code ? String(sRow.parent_order_code) : null,
    buyerMemberId: String(sRow.buyer_member_id || '').trim(),
    buyerEmail: String(sRow.buyer_email || '').trim(),
    sellerId: sRow.seller_id ? String(sRow.seller_id) : null,
    supplierSellerId: sRow.supplier_seller_id ? String(sRow.supplier_seller_id) : null,
    isPhysical: isPhys,
    isPaidEligibleForShipment: isPhys && isPaid,
    rawStatus: rawStatusUpper,
    normalizedStatus: norm.status,
    shippingStatus: norm.shippingStatus,
    carrierCode,
    carrierLabel: carrierRaw || CARRIER_DISPLAY_NAMES[carrierCode],
    trackingCode,
    recipientName,
    recipientPhone,
    recipientAddress,
    shippingNote,
    shippingFee,
    productTitle: String(sRow.product_name || 'Product'),
    quantity: 1,
    amount: amountNum,
    ambiguousPhysicalChildCount,
    normalizedAdminOrder: {
      id: String(sRow.id),
      orderCode: String(sRow.order_code || sRow.parent_order_code || sRow.id),
      parentOrderCode: sRow.parent_order_code || null,
      orderSource: 'MARKETPLACE',
      memberId: String(sRow.buyer_member_id || ''),
      buyerName: recipientName,
      buyerEmail: String(sRow.buyer_email || ''),
      buyerPhone: recipientPhone,
      shippingName: recipientName,
      shippingPhone: recipientPhone,
      shippingAddress: recipientAddress,
      shippingNote,
      productId: String(sRow.product_id || ''),
      productTitle: String(sRow.product_name || ''),
      orderType: isPhys ? 'PHYSICAL' : 'DIGITAL',
      quantity: 1,
      amount: amountNum,
      totalAmount: amountNum,
      shippingFee,
      variantName: meta.variant_name || '',
      paymentMethod: specificMethod,
      paymentMethodGroup: methodGroup,
      paymentStatus: norm.paymentStatus,
      shippingStatus: norm.shippingStatus,
      carrier: carrierRaw || CARRIER_DISPLAY_NAMES[carrierCode],
      shippingCarrier: carrierRaw || carrierCode,
      trackingCode,
      status: norm.status,
      rawStatus: norm.rawStatus,
      createdAt: sRow.created_at,
    },
  };
}

function rawUpperNotRefunded(rawStatus: string, rawPayStatus: string): boolean {
  return (
    !['REFUNDED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'PENDING', 'PENDING_PAYMENT'].includes(rawStatus) &&
    !['REFUNDED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED'].includes(rawPayStatus)
  );
}

export function checkOrderAccess(ctx: ResolvedPhysicalOrderContext, caller: ShipmentCallerIdentity): OrderShippingHttpResult | null {
  if (caller.isAdmin) return null;
  if (caller.memberId && ctx.buyerMemberId && caller.memberId === ctx.buyerMemberId) return null;
  if (caller.sellerId && ctx.sellerId && caller.sellerId === ctx.sellerId) return null;
  if (caller.sellerId && ctx.supplierSellerId && caller.sellerId === ctx.supplierSellerId) return null;
  if (!caller.memberId && !caller.sellerId) {
    return {
      httpStatus: 401,
      body: {
        success: false,
        error_code: 'SHIPMENT_UNAUTHORIZED',
        error: 'Please sign in to view or create a shipment for this order.',
        error_en: 'Please sign in to inspect or create shipment for this order.',
      },
    };
  }
  return {
    httpStatus: 403,
    body: {
      success: false,
      error_code: 'SHIPMENT_FORBIDDEN',
      error: 'You do not have permission to access this order shipment.',
      error_en: 'You do not have permission to access this order shipment.',
    },
  };
}

async function loadShippingOrderRowForContext(db: D1Database, ctx: ResolvedPhysicalOrderContext): Promise<any | null> {
  if (ctx.trackingCode) {
    const byTrack = await db
      .prepare('SELECT * FROM shipping_orders WHERE tracking_code = ? LIMIT 1')
      .bind(ctx.trackingCode)
      .first<any>();
    if (byTrack) return byTrack;
  }
  return db
    .prepare(
      `SELECT * FROM shipping_orders
       WHERE order_id IN (?, ?)
       ORDER BY
         CASE WHEN UPPER(COALESCE(current_status, '')) = 'CANCELLED' THEN 1 ELSE 0 END ASC,
         updated_at DESC,
         rowid DESC
       LIMIT 1`
    )
    .bind(ctx.orderId, ctx.orderCode)
    .first<any>();
}

export async function readShipCreateOpState(db: D1Database, orderId: string): Promise<ShipCreateOpState | null> {
  const row = await db
    .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
    .bind(`${SHIP_CREATE_OP_PREFIX}${orderId}`)
    .first<{ value?: string }>();
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value);
    if (parsed && typeof parsed === 'object' && parsed.order_id === orderId) {
      return parsed as ShipCreateOpState;
    }
  } catch {}
  return null;
}

function buildShipmentPayload(
  ctx: ResolvedPhysicalOrderContext,
  shipRow: any | null,
  opState: ShipCreateOpState | null
): Record<string, any> {
  const shipRowStatusUpper = String(shipRow?.current_status || '').toUpperCase().trim();
  const isDetachedCancelledRow = Boolean(shipRow && shipRowStatusUpper === 'CANCELLED' && !ctx.trackingCode);
  const confirmedTracking = isDetachedCancelledRow ? '' : String(shipRow?.tracking_code || ctx.trackingCode || '').trim();
  const hasConfirmedWaybill = confirmedTracking.length > 0;
  const carrierCode = normalizeCarrierCode((!isDetachedCancelledRow ? shipRow?.carrier : null) || ctx.carrierCode);
  const carrierName = CARRIER_DISPLAY_NAMES[carrierCode];

  let timeline: any[] = [];
  if (shipRow?.timeline_json) {
    try {
      const parsed = JSON.parse(shipRow.timeline_json);
      if (Array.isArray(parsed)) timeline = parsed;
    } catch {}
  }

  let shipmentState: ShipmentStateKind = 'PENDING_WAYBILL';
  if (hasConfirmedWaybill) {
    shipmentState = 'CONFIRMED';
    if (timeline.length === 0) {
      timeline = [
        {
          title: 'Tracking Code Attached',
          title_en: 'Waybill Assigned',
          description: `Tracking code ${confirmedTracking} (${carrierCode}).`,
          description_en: `Waybill ${confirmedTracking} (${carrierCode}).`,
          timestamp: shipRow?.updated_at || ctx.normalizedAdminOrder.createdAt,
          completed: true,
          current: true,
        },
      ];
    }
  } else {
    if (opState?.state === 'CARRIER_NOT_CONFIGURED') shipmentState = 'CARRIER_NOT_CONFIGURED';
    else if (opState?.state === 'CARRIER_ERROR') shipmentState = 'CARRIER_ERROR';
    else if (opState?.state === 'TIMEOUT_UNVERIFIED') shipmentState = 'TIMEOUT_UNVERIFIED';
    else shipmentState = 'PENDING_WAYBILL';

    if (!isDetachedCancelledRow || timeline.length === 0) {
      timeline = [
        {
          title: 'Order Confirmed — Pending Shipment Creation',
          title_en: 'Order Confirmed — Awaiting Waybill Creation',
          description:
            shipmentState === 'TIMEOUT_UNVERIFIED'
              ? 'Carrier shipment creation timed out. Awaiting reconciliation or fulfillment update.'
              : shipmentState === 'CARRIER_NOT_CONFIGURED'
                ? 'Order paid and shipping address saved. Fulfillment will create the waybill once carrier integration is configured.'
                : shipmentState === 'CARRIER_ERROR'
                  ? 'Automatic carrier waybill creation failed temporarily. Order is retained for fulfillment retry or manual tracking.'
                  : isDetachedCancelledRow
                    ? 'Previous shipment was cancelled. Order is awaiting a replacement waybill.'
                    : 'Order confirmed. Waiting for fulfillment to create an official carrier waybill.',
          description_en:
            isDetachedCancelledRow
              ? 'The previous waybill was cancelled. Awaiting a replacement waybill.'
              : undefined,
          timestamp: opState?.updated_at || shipRow?.updated_at || ctx.normalizedAdminOrder.createdAt,
          completed: true,
          current: true,
        },
      ];
    }
  }

  const currentStatus = hasConfirmedWaybill
    ? String(shipRow?.current_status || (ctx.normalizedStatus === 'DELIVERED' ? 'DELIVERED' : 'SHIPPING')).toUpperCase()
    : isDetachedCancelledRow
      ? 'CANCELLED'
      : 'PENDING_WAYBILL';

  return {
    orderId: ctx.orderId,
    orderCode: ctx.orderCode,
    orderSource: ctx.source,
    orderStatus: ctx.normalizedStatus,
    hasConfirmedWaybill,
    shipmentState,
    carrier: carrierCode,
    carrierName,
    trackingCode: hasConfirmedWaybill ? confirmedTracking : null,
    cancelledTrackingCode: isDetachedCancelledRow ? String(shipRow?.tracking_code || '').trim() || null : null,
    trackingLookupUrl: hasConfirmedWaybill ? getTrackingLookupUrl(carrierCode, confirmedTracking) : null,
    currentStatus,
    shippingFee: Number(shipRow?.shipping_fee ?? ctx.shippingFee ?? 0),
    recipientName: String(shipRow?.customer_name || ctx.recipientName || ''),
    recipientPhone: String(shipRow?.customer_phone || ctx.recipientPhone || ''),
    recipientAddress: String(shipRow?.destination_address || ctx.recipientAddress || ''),
    shippingNote: ctx.shippingNote,
    timeline,
    lastErrorCode: !hasConfirmedWaybill ? opState?.error_code || null : null,
    lastErrorMessage: !hasConfirmedWaybill ? opState?.error_message || null : null,
    updatedAt: shipRow?.updated_at || opState?.updated_at || ctx.normalizedAdminOrder.createdAt,
  };
}

/**
 * GET /api/shipping/order/:id
 * Authoritative read-only shipment & address lookup by order ID / order code.
 */
export async function getOrderShipmentStateAuthoritative(
  db: D1Database,
  targetId: string,
  caller: ShipmentCallerIdentity,
  options?: { checkShippingOpId?: string }
): Promise<OrderShippingHttpResult> {
  if (!caller.isAdmin && !caller.memberId && !caller.sellerId) {
    return {
      httpStatus: 401,
      body: {
        success: false,
        error_code: 'SHIPMENT_UNAUTHORIZED',
        error: 'Please sign in to track this order shipment.',
        error_en: 'Please sign in to inspect shipment details for this order.',
      },
    };
  }

  const ctx = await resolveOrderForShipping(db, targetId);
  if (!ctx) {
    return {
      httpStatus: 404,
      body: {
        success: false,
        error_code: 'ORDER_NOT_FOUND',
        error: `Order "${targetId}" not found.`,
        error_en: `Order "${targetId}" was not found.`,
      },
    };
  }

  const accessErr = checkOrderAccess(ctx, caller);
  if (accessErr) return accessErr;

  const [shipRow, opState] = await Promise.all([
    loadShippingOrderRowForContext(db, ctx),
    readShipCreateOpState(db, ctx.orderId),
  ]);

  let opReconciliation: Record<string, any> | undefined;
  const checkOpId = String(options?.checkShippingOpId || '').trim();
  if (caller.isAdmin && checkOpId && isValidShippingOpId(checkOpId)) {
    const recRow = await db
      .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
      .bind(`${ADMIN_SHIP_UPDATE_OP_PREFIX}${checkOpId}`)
      .first<{ value?: string }>()
      .catch(() => null);
    if (recRow?.value) {
      try {
        const parsed = JSON.parse(recRow.value);
        opReconciliation = {
          shipping_op_id: checkOpId,
          committed: true,
          status: parsed?.status || ctx.normalizedStatus,
          tracking_code: parsed?.tracking_code || ctx.trackingCode,
          updated_at: parsed?.updated_at || null,
        };
      } catch {
        opReconciliation = { shipping_op_id: checkOpId, committed: true };
      }
    } else {
      opReconciliation = { shipping_op_id: checkOpId, committed: false };
    }
  }

  const shipment = buildShipmentPayload(ctx, shipRow, opState);
  return {
    httpStatus: 200,
    body: {
      success: true,
      shipment,
      order: ctx.normalizedAdminOrder,
      ...(opReconciliation ? { shipping_op_reconciliation: opReconciliation } : {}),
    },
  };
}

/**
 * POST /api/shipping/order/:id
 * Server-side carrier waybill creation bound to `shipment_op_id`, preventing duplicate parcels.
 */
export async function createOrderCarrierShipmentAuthoritative(
  env: ShippingCarrierEnv & { DB: D1Database },
  params: {
    targetId: string;
    shipmentOpId: string;
    carrierOverride?: string;
    allowRetryAfterRecheck?: boolean;
    caller: ShipmentCallerIdentity;
  },
  fetchImpl: typeof fetch = fetch
): Promise<OrderShippingHttpResult> {
  const db = env.DB;
  const cleanOpId = String(params.shipmentOpId || '').trim();
  if (!isValidShippingOpId(cleanOpId)) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'INVALID_SHIPMENT_OP_ID',
        error: 'A valid shipment_op_id (8–128 characters) is required to prevent duplicate waybills.',
        error_en: 'A valid shipment_op_id (8–128 chars) is required to prevent duplicate shipments.',
      },
    };
  }

  if (!params.caller.isAdmin && !params.caller.memberId && !params.caller.sellerId) {
    return {
      httpStatus: 401,
      body: {
        success: false,
        error_code: 'SHIPMENT_UNAUTHORIZED',
        error: 'Please sign in to create a shipment for this order.',
        error_en: 'Please sign in to create a shipment for this order.',
      },
    };
  }

  const ctx = await resolveOrderForShipping(db, params.targetId);
  if (!ctx) {
    return {
      httpStatus: 404,
      body: {
        success: false,
        error_code: 'ORDER_NOT_FOUND',
        error: `Order "${params.targetId}" not found.`,
        error_en: `Order "${params.targetId}" was not found.`,
      },
    };
  }

  const accessErr = checkOrderAccess(ctx, params.caller);
  if (accessErr) return accessErr;

  if ((ctx.ambiguousPhysicalChildCount || 0) > 1) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'AMBIGUOUS_PARENT_SHIPMENT_TARGET',
        error: `Parent order has ${ctx.ambiguousPhysicalChildCount} physical child parcels. Please specify the child order ID instead of the parent order ID.`,
        error_en: `Parent order has ${ctx.ambiguousPhysicalChildCount} physical child shipments. Specify a child order ID instead.`,
      },
    };
  }

  if (!ctx.isPhysical) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'NOT_PHYSICAL_ORDER',
        error: 'Digital orders do not support physical postal shipments.',
        error_en: 'Digital orders do not create physical carrier waybills.',
      },
    };
  }

  if (!ctx.isPaidEligibleForShipment) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'ORDER_NOT_ELIGIBLE_FOR_SHIPMENT',
        error: `Order #${ctx.orderCode} is in status "${ctx.rawStatus}" and cannot be dispatched to a carrier yet.`,
        error_en: `Order #${ctx.orderCode} is in status "${ctx.rawStatus}" and cannot be dispatched yet.`,
      },
    };
  }

  if (!ctx.recipientName || !ctx.recipientPhone || !ctx.recipientAddress) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'MISSING_RECIPIENT_SHIPPING_INFO',
        error: 'Order is missing recipient name, phone number, or shipping address.',
        error_en: 'Order is missing recipient name, phone, or delivery address.',
      },
    };
  }

  // 1. Pre-check existing active confirmed shipment in D1 (allow replacement if old waybill was CANCELLED/RETURNED and order tracking cleared)
  const existingShipRow = await loadShippingOrderRowForContext(db, ctx);
  const existingOpState = await readShipCreateOpState(db, ctx.orderId);
  const existingShipStatusUpper = String(existingShipRow?.current_status || '').toUpperCase();
  const hasActiveExistingWaybill =
    Boolean(ctx.trackingCode) ||
    (Boolean(existingShipRow?.tracking_code) && !['CANCELLED', 'RETURNED'].includes(existingShipStatusUpper));
  if (hasActiveExistingWaybill) {
    const shipment = buildShipmentPayload(ctx, existingShipRow, existingOpState);
    return {
      httpStatus: 200,
      body: {
        success: true,
        waybillCreated: true,
        already_exists: true,
        idempotent_replay: true,
        shipment,
        order: ctx.normalizedAdminOrder,
      },
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const opKey = `${SHIP_CREATE_OP_PREFIX}${ctx.orderId}`;
  const isOperatorOrSellerOwner =
    Boolean(params.caller.isAdmin) ||
    Boolean(params.caller.sellerId && ctx.sellerId && params.caller.sellerId === ctx.sellerId) ||
    Boolean(params.caller.sellerId && ctx.supplierSellerId && params.caller.sellerId === ctx.supplierSellerId);
  const chosenCarrier =
    isOperatorOrSellerOwner && params.carrierOverride
      ? normalizeCarrierCode(params.carrierOverride)
      : ctx.carrierCode;
  const effectiveAllowRetryAfterRecheck = isOperatorOrSellerOwner && Boolean(params.allowRetryAfterRecheck);

  // 2. Check in-flight lease or unverified timeout state before calling external courier
  if (existingOpState) {
    if (
      existingOpState.state === 'IN_FLIGHT' &&
      existingOpState.lease_expires_at &&
      existingOpState.lease_expires_at > nowIso
    ) {
      return {
        httpStatus: 409,
        body: {
          success: false,
          waybillCreated: false,
          error_code: 'SHIPMENT_CREATE_IN_PROGRESS',
          shipment: buildShipmentPayload(ctx, null, existingOpState),
          order: ctx.normalizedAdminOrder,
          error: 'A shipment creation request is already in progress for this order. Please reconcile status before retrying.',
          error_en: 'A shipment creation request is already in flight for this order. Reconcile status before retrying.',
        },
      };
    }

    if (
      existingOpState.state === 'TIMEOUT_UNVERIFIED' &&
      !effectiveAllowRetryAfterRecheck
    ) {
      return {
        httpStatus: 409,
        body: {
          success: false,
          waybillCreated: false,
          recheck_required: true,
          requiresRecheckBeforeRetry: true,
          code: 'SHIPMENT_RECHECK_REQUIRED',
          error_code: 'SHIPMENT_RECHECK_REQUIRED',
          shipment: buildShipmentPayload(ctx, null, existingOpState),
          order: ctx.normalizedAdminOrder,
          error: 'Previous carrier call timed out. Please check carrier status before recreating to avoid duplicate parcels.',
          error_en: 'Previous carrier call timed out. Please reconcile order shipment status first before retrying to avoid duplicate parcels.',
        },
      };
    }
  }

  // 3. Acquire atomic D1 lease before external HTTP call
  const inFlightState: ShipCreateOpState = {
    v: 1,
    order_id: ctx.orderId,
    last_op_id: cleanOpId,
    state: 'IN_FLIGHT',
    carrier: chosenCarrier,
    tracking_code: null,
    error_code: null,
    error_message: null,
    lease_expires_at: new Date(nowMs + SHIP_CREATE_LEASE_MS).toISOString(),
    updated_at: nowIso,
  };

  const allowReplacingCancelledConfirmed =
    existingOpState?.state === 'CONFIRMED' && !hasActiveExistingWaybill;

  let leaseAcquired = false;
  if (!existingOpState) {
    try {
      const ins = await db
        .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .bind(opKey, JSON.stringify(inFlightState), nowIso)
        .run();
      leaseAcquired = Number(ins?.meta?.changes || 0) === 1;
    } catch {
      leaseAcquired = false;
    }
  } else {
    const upd = await db
      .prepare(
        `UPDATE system_settings
         SET value = ?, updated_at = ?
         WHERE key = ?
           AND (? = 1 OR COALESCE(json_extract(value, '$.state'), '') != 'CONFIRMED')
           AND COALESCE(json_extract(value, '$.updated_at'), '') = ?
           AND COALESCE(json_extract(value, '$.last_op_id'), '') = ?
           AND (
             COALESCE(json_extract(value, '$.state'), '') != 'IN_FLIGHT'
             OR COALESCE(json_extract(value, '$.lease_expires_at'), '') <= ?
           )`
      )
      .bind(
        JSON.stringify(inFlightState),
        nowIso,
        opKey,
        allowReplacingCancelledConfirmed ? 1 : 0,
        String(existingOpState.updated_at || ''),
        String(existingOpState.last_op_id || ''),
        nowIso
      )
      .run();
    leaseAcquired = Number(upd?.meta?.changes || 0) === 1;
  }

  if (!leaseAcquired) {
    const [latestShip, latestOp] = await Promise.all([
      loadShippingOrderRowForContext(db, ctx),
      readShipCreateOpState(db, ctx.orderId),
    ]);
    const latestShipStatus = String(latestShip?.current_status || '').toUpperCase();
    if (latestShip?.tracking_code && !['CANCELLED', 'RETURNED'].includes(latestShipStatus)) {
      return {
        httpStatus: 200,
        body: {
          success: true,
          waybillCreated: true,
          already_exists: true,
          idempotent_replay: true,
          shipment: buildShipmentPayload(ctx, latestShip, latestOp),
          order: ctx.normalizedAdminOrder,
        },
      };
    }
    return {
      httpStatus: 409,
      body: {
        success: false,
        waybillCreated: false,
        error_code: 'SHIPMENT_CREATE_IN_PROGRESS',
        shipment: buildShipmentPayload(ctx, null, latestOp),
        order: ctx.normalizedAdminOrder,
        error: 'Shipment creation is currently being processed by another session.',
        error_en: 'Shipment creation is currently being processed by another request.',
      },
    };
  }

  // 4. Call authoritative courier waybill API
  const liveRes = await createCarrierShipment(
    env,
    {
      orderId: ctx.orderId,
      carrier: chosenCarrier,
      customerName: ctx.recipientName,
      customerPhone: ctx.recipientPhone,
      destinationAddress: ctx.recipientAddress,
      packageWeightGrams: 500 * Math.max(1, ctx.quantity),
      codAmountVnd: 0,
      orderValueVnd: Math.max(0, ctx.amount - ctx.shippingFee),
      note: ctx.shippingNote,
      items: [{ name: ctx.productTitle, quantity: ctx.quantity, weightGrams: 500 }],
    },
    fetchImpl
  );

  const settleIso = new Date().toISOString();

  if (!liveRes.success || !liveRes.trackingCode) {
    // Before marking failed/timeout, check whether a fast carrier webhook ALREADY materialized an active shipping_orders row!
    const fastWebhookShip = await loadShippingOrderRowForContext(db, ctx);
    const fastShipStatus = String(fastWebhookShip?.current_status || '').toUpperCase();
    if (fastWebhookShip?.tracking_code && !['CANCELLED', 'RETURNED'].includes(fastShipStatus)) {
      const freshCtx = (await resolveOrderForShipping(db, ctx.orderId)) || ctx;
      const latestOp = await readShipCreateOpState(db, ctx.orderId);
      return {
        httpStatus: 200,
        body: {
          success: true,
          waybillCreated: true,
          recovered_from_webhook: true,
          shipment: buildShipmentPayload(freshCtx, fastWebhookShip, latestOp),
          order: freshCtx.normalizedAdminOrder,
        },
      };
    }

    const nextFailureState: ShipCreateOpState['state'] =
      liveRes.configured === false
        ? 'CARRIER_NOT_CONFIGURED'
        : liveRes.code === 'CARRIER_TIMEOUT'
          ? 'TIMEOUT_UNVERIFIED'
          : 'CARRIER_ERROR';

    const failedOp: ShipCreateOpState = {
      v: 1,
      order_id: ctx.orderId,
      last_op_id: cleanOpId,
      state: nextFailureState,
      carrier: chosenCarrier,
      tracking_code: null,
      error_code: liveRes.code || 'CARRIER_WAYBILL_FAILED',
      error_message: liveRes.error || 'Failed to create automatic carrier shipment.',
      lease_expires_at: null,
      updated_at: settleIso,
    };

    let leasePersistFailed = false;
    try {
      await db
        .prepare(
          `UPDATE system_settings
           SET value = ?, updated_at = ?
           WHERE key = ?
             AND COALESCE(json_extract(value, '$.state'), '') != 'CONFIRMED'
             AND COALESCE(json_extract(value, '$.last_op_id'), '') = ?`
        )
        .bind(JSON.stringify(failedOp), settleIso, opKey, cleanOpId)
        .run();
    } catch (leaseErr: any) {
      leasePersistFailed = true;
      console.error('[order_shipping_service] Failed to settle failure state for shipment op lease:', opKey, leaseErr?.message || leaseErr);
    }

    const httpStatus =
      nextFailureState === 'CARRIER_NOT_CONFIGURED'
        ? 202
        : nextFailureState === 'TIMEOUT_UNVERIFIED'
          ? 504
          : 502;

    return {
      httpStatus,
      body: {
        success: false,
        waybillCreated: false,
        configured: liveRes.configured,
        lease_persist_failed: leasePersistFailed,
        requiresRecheckBeforeRetry: nextFailureState === 'TIMEOUT_UNVERIFIED' || leasePersistFailed,
        code: failedOp.error_code,
        error_code: failedOp.error_code,
        shipment: buildShipmentPayload(ctx, null, failedOp),
        order: ctx.normalizedAdminOrder,
        error: failedOp.error_message,
        error_en:
          nextFailureState === 'CARRIER_NOT_CONFIGURED'
            ? 'Carrier API credentials are not configured yet; order remains saved and awaiting fulfillment.'
            : nextFailureState === 'TIMEOUT_UNVERIFIED'
              ? 'Carrier API timed out before waybill confirmation; order remains saved and awaiting reconciliation.'
              : 'Carrier rejected or failed waybill creation; order remains saved and awaiting fulfillment.',
      },
    };
  }

  // 5. Carrier confirmed a real tracking code -> commit shipping_orders + order tracking atomically!
  const confirmedTracking = String(liveRes.trackingCode).trim();
  const effectiveFee = liveRes.shippingFee && liveRes.shippingFee > 0 ? liveRes.shippingFee : ctx.shippingFee;
  const shipId = `ship_${Date.now()}_${generateCryptoHex(4)}`;
  const confirmedOp: ShipCreateOpState = {
    v: 1,
    order_id: ctx.orderId,
    last_op_id: cleanOpId,
    state: 'CONFIRMED',
    carrier: chosenCarrier,
    tracking_code: confirmedTracking,
    error_code: null,
    error_message: null,
    lease_expires_at: null,
    updated_at: settleIso,
  };
  const initialTimeline = [
    {
      title: 'Carrier Waybill Created',
      title_en: 'Carrier Waybill Created',
      description: `Tracking code ${confirmedTracking} (${chosenCarrier} — ${liveRes.source || `LIVE_${chosenCarrier}_API`}). Awaiting courier pickup.`,
      description_en: `Waybill ${confirmedTracking} (${chosenCarrier}). Awaiting courier pickup.`,
      timestamp: settleIso,
      completed: true,
      current: true,
      status: 'CREATED',
    },
  ];

  const batchStmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE
           WHEN EXISTS (
             SELECT 1 FROM system_settings
             WHERE key = ?
               AND COALESCE(json_extract(value, '$.state'), '') = 'IN_FLIGHT'
               AND COALESCE(json_extract(value, '$.last_op_id'), '') = ?
           )
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(opKey, cleanOpId),
    db
      .prepare(
        `INSERT OR IGNORE INTO shipping_orders (
           id, order_id, carrier, tracking_code, customer_name, customer_phone,
           destination_address, package_weight_grams, shipping_fee, current_status,
           timeline_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CREATED', ?, ?, ?)`
      )
      .bind(
        shipId,
        ctx.orderId,
        chosenCarrier,
        confirmedTracking,
        ctx.recipientName,
        ctx.recipientPhone,
        ctx.recipientAddress,
        500 * Math.max(1, ctx.quantity),
        effectiveFee,
        JSON.stringify(initialTimeline),
        settleIso,
        settleIso
      ),
    db
      .prepare(
        `UPDATE system_settings
         SET value = ?, updated_at = ?
         WHERE key = ?
           AND COALESCE(json_extract(value, '$.last_op_id'), '') = ?`
      )
      .bind(JSON.stringify(confirmedOp), settleIso, opKey, cleanOpId),
  ];

  if (ctx.source === 'PLATFORM') {
    batchStmts.push(
      db
        .prepare(
          `UPDATE orders
           SET tracking_code = COALESCE(NULLIF(tracking_code, ''), ?),
               shipping_carrier = ?,
               shipping_status = CASE
                 WHEN COALESCE(UPPER(shipping_status), '') IN ('DELIVERED', 'RETURNED') THEN shipping_status
                 ELSE 'SHIPPING'
               END,
               status = CASE
                 WHEN COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING') THEN 'SHIPPING'
                 ELSE status
               END,
               updated_at = ?
           WHERE id = ?`
        )
        .bind(confirmedTracking, chosenCarrier, settleIso, ctx.orderId)
    );
  } else {
    batchStmts.push(
      db
        .prepare(
          `UPDATE seller_orders
           SET tracking_code = COALESCE(NULLIF(tracking_code, ''), ?),
               shipping_carrier = ?,
               status = CASE
                 WHEN COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING') THEN 'SHIPPING'
                 ELSE status
               END,
               updated_at = ?
           WHERE id = ?`
        )
        .bind(confirmedTracking, chosenCarrier, settleIso, ctx.orderId)
    );
  }

  try {
    await db.batch(batchStmts);
  } catch {
    const [latestCtx, latestShip, latestOp] = await Promise.all([
      resolveOrderForShipping(db, ctx.orderId).catch(() => ctx),
      loadShippingOrderRowForContext(db, ctx).catch(() => null),
      readShipCreateOpState(db, ctx.orderId).catch(() => null),
    ]);
    const latestShipStatus = String(latestShip?.current_status || '').toUpperCase();
    if (latestShip?.tracking_code && !['CANCELLED', 'RETURNED'].includes(latestShipStatus)) {
      const convergedCtx = latestCtx || ctx;
      return {
        httpStatus: 200,
        body: {
          success: true,
          already_exists: true,
          waybillCreated: true,
          shipment: buildShipmentPayload(convergedCtx, latestShip, latestOp),
          order: convergedCtx.normalizedAdminOrder,
          message: `Order #${convergedCtx.orderCode} already has a valid tracking code ${latestShip.tracking_code}.`,
          message_en: `Order #${convergedCtx.orderCode} already has confirmed waybill ${latestShip.tracking_code}.`,
        },
      };
    }
    return {
      httpStatus: 409,
      body: {
        success: false,
        waybillCreated: false,
        code: 'SHIPMENT_CREATE_LEASE_LOST',
        error_code: 'SHIPMENT_CREATE_LEASE_LOST',
        shipment: buildShipmentPayload(latestCtx || ctx, latestShip, latestOp),
        error: 'Shipment creation session lost its lease due to a concurrent request. Please verify shipment status.',
        error_en: 'Waybill creation lease was superseded by a concurrent request. Please re-check shipment status.',
      },
    };
  }

  const [freshCtx, freshShip] = await Promise.all([
    resolveOrderForShipping(db, ctx.orderId),
    loadShippingOrderRowForContext(db, { ...ctx, trackingCode: confirmedTracking }),
  ]);
  const finalCtx = freshCtx || ctx;

  if (finalCtx.source === 'MARKETPLACE' && finalCtx.sellerId && confirmedTracking) {
    try {
      const { notifySellerTelegramBotOrderShipped } = await import('./seller_telegram_bot_service');
      await notifySellerTelegramBotOrderShipped(db, env as any, {
        orderId: finalCtx.orderId,
        sellerId: finalCtx.sellerId,
        orderCode: finalCtx.orderCode,
        productName: finalCtx.productTitle,
        carrier: chosenCarrier,
        trackingCode: confirmedTracking,
      });
    } catch {
      // Non-blocking notification
    }
  }

  return {
    httpStatus: 201,
    body: {
      success: true,
      waybillCreated: true,
      configured: true,
      source: liveRes.source || `LIVE_${chosenCarrier}_API`,
      shipment: buildShipmentPayload(finalCtx, freshShip, confirmedOp),
      order: finalCtx.normalizedAdminOrder,
      message: `Created tracking code ${confirmedTracking} (${chosenCarrier}) successfully.`,
      message_en: `Created carrier waybill ${confirmedTracking} (${chosenCarrier}) successfully.`,
    },
  };
}

/**
 * PATCH /api/admin/orders/:id/shipping
 * Authoritative Admin manual tracking/status update with monotonic webhook conflict guard.
 */
export async function updateAdminOrderShippingAuthoritative(
  db: D1Database,
  params: {
    targetId: string;
    shippingOpId: string;
    carrier: string;
    trackingCode: string;
    status: string;
    shippingNote?: string;
    expectedStatus?: string;
    actorName?: string;
    actorEmail?: string;
    ipAddress?: string;
    env?: any;
  }
): Promise<OrderShippingHttpResult> {
  const cleanTarget = String(params.targetId || '').trim();
  if (!cleanTarget) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'MISSING_ORDER_ID',
        rollback_confirmed: true,
        error: 'Missing order ID (:id).',
        error_en: 'Missing order ID (:id).',
      },
    };
  }

  const cleanOpId = String(params.shippingOpId || '').trim();
  if (!isValidShippingOpId(cleanOpId)) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'INVALID_SHIPPING_OP_ID',
        rollback_confirmed: true,
        error: 'A valid shipping_op_id (8–128 characters) is required.',
        error_en: 'A valid shipping_op_id (8–128 chars) is required.',
      },
    };
  }

  const ctx = await resolveOrderForShipping(db, cleanTarget);
  if (!ctx) {
    return {
      httpStatus: 404,
      body: {
        success: false,
        error_code: 'ORDER_NOT_FOUND',
        rollback_confirmed: true,
        error: `Order "${cleanTarget}" not found.`,
        error_en: `Order "${cleanTarget}" was not found.`,
      },
    };
  }

  if ((ctx.ambiguousPhysicalChildCount || 0) > 1) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'AMBIGUOUS_PARENT_SHIPMENT_TARGET',
        rollback_confirmed: true,
        error: `Parent order has ${ctx.ambiguousPhysicalChildCount} physical child orders. Please update shipping on each child order individually.`,
        error_en: `Parent order contains ${ctx.ambiguousPhysicalChildCount} physical child orders. Update shipping on each child order individually.`,
      },
    };
  }

  if (!ctx.isPhysical) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'NOT_PHYSICAL_ORDER',
        rollback_confirmed: true,
        error: `Order #${ctx.orderCode} is a digital product and does not accept physical shipment updates.`,
        error_en: `Order #${ctx.orderCode} is a digital order and does not use physical shipping.`,
      },
    };
  }

  if (
    ['PENDING', 'PENDING_PAYMENT', 'REFUNDED', 'FAILED', 'EXPIRED'].includes(ctx.rawStatus) ||
    (['CANCELLED', 'CANCELED'].includes(ctx.rawStatus) && !ctx.isPaidEligibleForShipment)
  ) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'ORDER_STATUS_NOT_SHIPPABLE',
        rollback_confirmed: true,
        error: `Order #${ctx.orderCode} is in status "${ctx.rawStatus}" and cannot update shipment status.`,
        error_en: `Order #${ctx.orderCode} is in status "${ctx.rawStatus}" and cannot update shipping.`,
      },
    };
  }

  const targetStatus = String(params.status || 'SHIPPING').toUpperCase().trim();
  if (!['PROCESSING', 'SHIPPING', 'DELIVERED', 'CANCELLED'].includes(targetStatus)) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'INVALID_SHIPPING_STATUS',
        rollback_confirmed: true,
        error: `Invalid shipping status "${targetStatus}".`,
        error_en: `Shipping status "${targetStatus}" is invalid.`,
      },
    };
  }

  const cleanTracking = String(params.trackingCode || '').trim();
  if ((targetStatus === 'SHIPPING' || targetStatus === 'DELIVERED') && cleanTracking.length < 3) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'TRACKING_CODE_REQUIRED',
        rollback_confirmed: true,
        error: 'Please enter a valid tracking code (at least 3 characters) when marking In Transit or Delivered.',
        error_en: 'Please enter a valid tracking code (at least 3 characters) when setting status to Shipping or Delivered.',
      },
    };
  }

  if (cleanTracking && !/^[A-Za-z0-9._-]{3,64}$/.test(cleanTracking)) {
    return {
      httpStatus: 400,
      body: {
        success: false,
        error_code: 'INVALID_TRACKING_CODE_FORMAT',
        rollback_confirmed: true,
        error: 'Tracking code may only contain letters, digits, and . _ - (3–64 characters).',
        error_en: 'Tracking code may only contain letters, digits, and . _ - (3–64 characters).',
      },
    };
  }

  const cleanCarrierLabel = String(params.carrier || ctx.carrierLabel || 'GHTK').trim();
  const normalizedCarrier = normalizeCarrierCode(cleanCarrierLabel);
  const cleanNote = String(params.shippingNote ?? ctx.shippingNote ?? '').trim();
  const payloadHash = await sha256Hex(
    `v1|adm_ship|${ctx.orderId}|${normalizedCarrier}|${cleanTracking}|${targetStatus}|${cleanNote}`
  );

  // 1. Check existing op receipt for idempotent replay
  const receiptKey = `${ADMIN_SHIP_UPDATE_OP_PREFIX}${cleanOpId}`;
  const existingReceiptRow = await db
    .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
    .bind(receiptKey)
    .first<{ value?: string }>();
  if (existingReceiptRow?.value) {
    try {
      const parsed = JSON.parse(existingReceiptRow.value);
      if (parsed?.payload_hash && parsed.payload_hash !== payloadHash) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            error_code: 'SHIPPING_OP_ID_PAYLOAD_MISMATCH',
            rollback_confirmed: true,
            error: 'shipping_op_id is already associated with a different update payload.',
            error_en: 'This shipping_op_id was already used with a different payload.',
          },
        };
      }
      const [shipRow, opState] = await Promise.all([
        loadShippingOrderRowForContext(db, ctx),
        readShipCreateOpState(db, ctx.orderId),
      ]);
      return {
        httpStatus: 200,
        body: {
          success: true,
          idempotent_replay: true,
          order: ctx.normalizedAdminOrder,
          shipment: buildShipmentPayload(ctx, shipRow, opState),
          message: `Shipment update confirmed for #${ctx.orderCode}.`,
          message_en: `Shipping tracking update for #${ctx.orderCode} is confirmed.`,
        },
      };
    } catch {}
  }

  // 2. Monotonic conflict guard against carrier webhooks / concurrent progression!
  const existingShipRow = await loadShippingOrderRowForContext(db, ctx);
  const currentShipRank = Math.max(
    MONOTONIC_SHIPPING_RANK[String(existingShipRow?.current_status || '').toUpperCase()] ?? 0,
    MONOTONIC_SHIPPING_RANK[ctx.normalizedStatus] ?? 0,
    MONOTONIC_SHIPPING_RANK[ctx.shippingStatus] ?? 0
  );
  const incomingRank = MONOTONIC_SHIPPING_RANK[targetStatus] ?? 0;

  const expectedUpper = String(params.expectedStatus || '').toUpperCase().trim();
  const expectedRank = expectedUpper ? MONOTONIC_SHIPPING_RANK[expectedUpper] ?? -1 : -1;

  const existingShipStatus = String(existingShipRow?.current_status || '').toUpperCase();
  const isCancelledExisting = existingShipRow ? existingShipStatus === 'CANCELLED' : ctx.shippingStatus === 'CANCELLED';
  const isReturnedExisting = existingShipRow ? existingShipStatus === 'RETURNED' : ctx.shippingStatus === 'RETURNED';
  const isReshippingCancelledWaybill =
    ctx.isPaidEligibleForShipment &&
    isCancelledExisting &&
    (targetStatus === 'SHIPPING' || targetStatus === 'DELIVERED') &&
    Boolean(cleanTracking) &&
    cleanTracking !== String(existingShipRow?.tracking_code || ctx.trackingCode || '').trim() &&
    !['DELIVERED', 'COMPLETED', 'REFUNDED', 'CANCELLED', 'RETURNED'].includes(ctx.normalizedStatus);
  // Terminal CANCELLED / RETURNED waybills MUST NOT be revived or overwritten in-place!
  const isRevivingCancelledWaybill =
    (isCancelledExisting && targetStatus !== 'CANCELLED' && !isReshippingCancelledWaybill) ||
    (isReturnedExisting && targetStatus !== 'RETURNED');

  // Block downgrading a webhook-advanced order (e.g. webhook already marked DELIVERED/RETURNED while Admin modal had PROCESSING -> SHIPPING)
  // Exempt explicit replacement reshipping of a CANCELLED waybill with a brand-new tracking code!
  const isTryingToDowngrade =
    !isReshippingCancelledWaybill &&
    currentShipRank > incomingRank &&
    currentShipRank >= MONOTONIC_SHIPPING_RANK.SHIPPING;
  const isOverwritingDeliveredTracking =
    currentShipRank >= MONOTONIC_SHIPPING_RANK.DELIVERED &&
    Boolean(ctx.trackingCode) &&
    cleanTracking !== ctx.trackingCode;
  const isStaleExpectedStatus =
    !isReshippingCancelledWaybill &&
    expectedRank >= 0 &&
    currentShipRank > expectedRank &&
    currentShipRank > incomingRank;

  if (isTryingToDowngrade || isRevivingCancelledWaybill || isOverwritingDeliveredTracking || isStaleExpectedStatus) {
    const opState = await readShipCreateOpState(db, ctx.orderId);
    return {
      httpStatus: 409,
      body: {
        success: false,
        code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
        error_code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
        rollback_confirmed: true,
        currentOrder: ctx.normalizedAdminOrder,
        current_order: ctx.normalizedAdminOrder,
        current_shipment: buildShipmentPayload(ctx, existingShipRow, opState),
        error: `Order #${ctx.orderCode} status already advanced to "${existingShipRow?.current_status || ctx.normalizedStatus}" (via carrier webhook or another session). Refusing to regress to "${targetStatus}".`,
        error_en: `Order #${ctx.orderCode} has already advanced to "${existingShipRow?.current_status || ctx.normalizedStatus}" on the server (via carrier webhook or another session). Refusing stale update to "${targetStatus}".`,
      },
    };
  }

  const nowIso = new Date().toISOString();
  const actorName = String(params.actorName || 'Admin').trim() || 'Admin';
  const actorEmail = String(params.actorEmail || '').trim();
  const ipAddress = String(params.ipAddress || '').trim();
  const opShort = (await sha256Hex(`adm_ship|${cleanOpId}|${ctx.orderId}`)).slice(0, 18);
  const auditId = `sec_ship_${opShort}`;

  const mappedShipRowStatus =
    targetStatus === 'DELIVERED'
      ? 'DELIVERED'
      : targetStatus === 'CANCELLED'
        ? 'CANCELLED'
        : targetStatus === 'SHIPPING'
          ? !isReshippingCancelledWaybill &&
            existingShipRow?.current_status &&
            (MONOTONIC_SHIPPING_RANK[String(existingShipRow.current_status).toUpperCase()] ?? 0) > MONOTONIC_SHIPPING_RANK.IN_TRANSIT
            ? String(existingShipRow.current_status).toUpperCase()
            : 'IN_TRANSIT'
          : 'CREATED';

  let nextTimeline: any[] = [];
  if (existingShipRow?.timeline_json && !isReshippingCancelledWaybill) {
    try {
      const parsed = JSON.parse(existingShipRow.timeline_json);
      if (Array.isArray(parsed)) nextTimeline = parsed.map((s) => ({ ...s, current: false, completed: true }));
    } catch {}
  }
  nextTimeline.push({
    event_key: `admin_manual:${cleanOpId}`,
    title:
      targetStatus === 'DELIVERED'
        ? 'Administrator confirmed Delivered'
        : targetStatus === 'CANCELLED'
          ? 'Administrator cancelled shipment'
          : targetStatus === 'SHIPPING'
            ? `Tracking code updated: ${cleanTracking}`
            : 'Order preparation updated',
    description: `${cleanCarrierLabel}${cleanTracking ? ` • Tracking: ${cleanTracking}` : ''}${cleanNote ? ` • Note: ${cleanNote}` : ''}`,
    timestamp: nowIso,
    completed: true,
    current: true,
    status: mappedShipRowStatus,
    source: 'ADMIN_MANUAL',
  });

  const prevOrderTracking = String(ctx.trackingCode || '').trim();
  const prevShipUpdatedAt = existingShipRow ? String(existingShipRow.updated_at ?? '') : null;
  const isInsertingNewActiveShipRow = (!existingShipRow || isReshippingCancelledWaybill) && Boolean(cleanTracking);
  const orderTableForPin = ctx.source === 'PLATFORM' ? 'orders' : 'seller_orders';
  const entryConditions: string[] = [
    `EXISTS (SELECT 1 FROM ${orderTableForPin} WHERE id = ? AND COALESCE(tracking_code, '') = ?)`,
  ];
  const entryBinds: any[] = [ctx.orderId, prevOrderTracking];
  if (existingShipRow) {
    entryConditions.push(`EXISTS (SELECT 1 FROM shipping_orders WHERE id = ? AND COALESCE(updated_at, '') = ?)`);
    entryBinds.push(existingShipRow.id, prevShipUpdatedAt);
  }
  if (isInsertingNewActiveShipRow) {
    entryConditions.push(
      `NOT EXISTS (SELECT 1 FROM shipping_orders WHERE order_id IN (?, ?) AND UPPER(COALESCE(current_status, '')) != 'CANCELLED')`
    );
    entryBinds.push(ctx.orderId, ctx.orderCode);
  }

  const stmts: D1PreparedStatement[] = [
    // 0. Entry Guard: pin order tracking_code + shipping_orders CAS + zero duplicate active waybills!
    db
      .prepare(
        `SELECT CASE
           WHEN ${entryConditions.join('\n             AND ')}
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(...entryBinds),

    // 1. Receipt
    db
      .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind(
        receiptKey,
        JSON.stringify({
          v: 1,
          op_id: cleanOpId,
          payload_hash: payloadHash,
          order_id: ctx.orderId,
          carrier: normalizedCarrier,
          tracking_code: cleanTracking,
          status: targetStatus,
          updated_at: nowIso,
        }),
        nowIso
      ),
  ];

  // 2. Upsert/update shipping_orders (INSERT a fresh replacement row when reshipping a CANCELLED waybill to preserve audit trail)
  if (existingShipRow && !isReshippingCancelledWaybill) {
    stmts.push(
      db
        .prepare(
          `UPDATE shipping_orders
           SET carrier = ?,
               tracking_code = ?,
               current_status = ?,
               timeline_json = ?,
               updated_at = ?
           WHERE id = ? AND COALESCE(updated_at, '') = ?`
        )
        .bind(
          normalizedCarrier,
          cleanTracking || existingShipRow.tracking_code,
          mappedShipRowStatus,
          JSON.stringify(nextTimeline),
          nowIso,
          existingShipRow.id,
          prevShipUpdatedAt
        )
    );
  } else if (cleanTracking) {
    const newShipId = `ship_adm_${opShort}`;
    stmts.push(
      db
        .prepare(
          `INSERT INTO shipping_orders (
             id, order_id, carrier, tracking_code, customer_name, customer_phone,
             destination_address, package_weight_grams, shipping_fee, current_status,
             timeline_json, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          newShipId,
          ctx.orderId,
          normalizedCarrier,
          cleanTracking,
          ctx.recipientName || 'Customer',
          ctx.recipientPhone || '0000000000',
          ctx.recipientAddress || 'Not provided',
          500 * Math.max(1, ctx.quantity),
          ctx.shippingFee,
          mappedShipRowStatus,
          JSON.stringify(nextTimeline),
          nowIso,
          nowIso
        )
    );
  }

  // Also sync wcg_ship_create_op_v1: clear on CANCELLED so replacement waybill can be issued; otherwise record CONFIRMED
  if (targetStatus === 'CANCELLED') {
    stmts.push(
      db.prepare('DELETE FROM system_settings WHERE key = ?').bind(`${SHIP_CREATE_OP_PREFIX}${ctx.orderId}`)
    );
  } else if (cleanTracking) {
    const confirmedOp: ShipCreateOpState = {
      v: 1,
      order_id: ctx.orderId,
      last_op_id: cleanOpId,
      state: 'CONFIRMED',
      carrier: normalizedCarrier,
      tracking_code: cleanTracking,
      error_code: null,
      error_message: null,
      lease_expires_at: null,
      updated_at: nowIso,
    };
    stmts.push(
      db
        .prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .bind(`${SHIP_CREATE_OP_PREFIX}${ctx.orderId}`, JSON.stringify(confirmedOp), nowIso)
    );
  }

  // 3. Update authoritative order row (PLATFORM or MARKETPLACE) without downgrading terminal webhook states
  //    or locking paid orders into non-refundable status='CANCELLED' when only the waybill is cancelled!
  if (ctx.source === 'PLATFORM') {
    const nextPlatformShipStatus =
      targetStatus === 'DELIVERED'
        ? 'DELIVERED'
        : targetStatus === 'SHIPPING'
          ? 'SHIPPING'
          : targetStatus === 'CANCELLED'
            ? 'CANCELLED'
            : 'PENDING';
    const nextPlatformOrderStatus =
      targetStatus === 'CANCELLED' && ctx.isPaidEligibleForShipment ? 'PROCESSING' : targetStatus;
    const nextPlatformTracking =
      targetStatus === 'CANCELLED' ? null : (cleanTracking || null);
    stmts.push(
      db
        .prepare(
          `UPDATE orders
           SET tracking_code = ?,
               shipping_carrier = ?,
               shipping_status = ?,
               shipping_notes = ?,
               status = ?,
               updated_at = ?
           WHERE id = ?
             AND COALESCE(tracking_code, '') = ?
             AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'COMPLETED', 'REPORTED', 'DISPUTED')
             AND COALESCE(UPPER(escrow_status), '') NOT IN ('DISPUTED', 'REFUNDED')
             AND NOT (? != 'DELIVERED' AND COALESCE(UPPER(shipping_status), '') = 'DELIVERED')`
        )
        .bind(
          nextPlatformTracking,
          cleanCarrierLabel,
          nextPlatformShipStatus,
          cleanNote,
          nextPlatformOrderStatus,
          nowIso,
          ctx.orderId,
          prevOrderTracking,
          targetStatus
        ),
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = ? AND shipping_status = ?)
             THEN 1
             ELSE json('{"bad_invariant')
           END`
        )
        .bind(ctx.orderId, nextPlatformOrderStatus, nextPlatformShipStatus)
    );
  } else {
    const nextSellerOrderStatus =
      targetStatus === 'CANCELLED' && ctx.isPaidEligibleForShipment ? 'PROCESSING' : targetStatus;
    const nextSellerTracking =
      targetStatus === 'CANCELLED' ? null : (cleanTracking || null);
    stmts.push(
      db
        .prepare(
          `UPDATE seller_orders
           SET tracking_code = ?,
               shipping_carrier = ?,
               fulfillment_note = ?,
               status = ?,
               updated_at = ?
           WHERE id = ?
             AND deleted_at IS NULL
             AND COALESCE(tracking_code, '') = ?
             AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'COMPLETED', 'REPORTED', 'DISPUTED')
             AND NOT (? != 'DELIVERED' AND COALESCE(UPPER(status), '') = 'DELIVERED')`
        )
        .bind(
          nextSellerTracking,
          cleanCarrierLabel,
          cleanNote || null,
          nextSellerOrderStatus,
          nowIso,
          ctx.orderId,
          prevOrderTracking,
          targetStatus
        ),
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = ?)
             THEN 1
             ELSE json('{"bad_invariant')
           END`
        )
        .bind(ctx.orderId, nextSellerOrderStatus)
    );
  }

  // 4. Security audit log
  stmts.push(
    db
      .prepare(
        `INSERT INTO security_logs (
           id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
         ) VALUES (?, ?, ?, 'ADMIN_UPDATE_ORDER_SHIPPING', ?, ?, ?, 'INFO', ?, ?)`
      )
      .bind(
        auditId,
        actorName,
        actorEmail,
        ctx.orderId,
        ctx.buyerEmail || ctx.buyerMemberId,
        ipAddress,
        JSON.stringify({
          shipping_op_id: cleanOpId,
          order_source: ctx.source,
          order_code: ctx.orderCode,
          carrier: cleanCarrierLabel,
          tracking_code: cleanTracking,
          status: targetStatus,
          shipping_note: cleanNote,
        }),
        nowIso
      )
  );

  try {
    await db.batch(stmts);
  } catch (batchErr: any) {
    const freshCtx = await resolveOrderForShipping(db, ctx.orderId).catch(() => null);
    const freshShip = freshCtx ? await loadShippingOrderRowForContext(db, freshCtx).catch(() => null) : null;
    const msg = String(batchErr?.message || batchErr);
    if (/UNIQUE constraint failed: shipping_orders\.tracking_code/i.test(msg)) {
      return {
        httpStatus: 409,
        body: {
          success: false,
          error_code: 'TRACKING_CODE_ALREADY_USED',
          rollback_confirmed: true,
          error: `Tracking code "${cleanTracking}" is already attached to another order.`,
          error_en: `Tracking code "${cleanTracking}" is already assigned to another order.`,
        },
      };
    }
    const shipConcurrentlyChanged = Boolean(
      existingShipRow &&
        freshShip &&
        (String(freshShip.updated_at ?? '') !== String(prevShipUpdatedAt ?? '') ||
          String(freshShip.current_status || '').toUpperCase() !== String(existingShipRow.current_status || '').toUpperCase())
    );
    if (
      freshCtx &&
      (freshCtx.normalizedStatus === 'DELIVERED' ||
        freshShip?.current_status === 'DELIVERED' ||
        shipConcurrentlyChanged ||
        /malformed JSON/i.test(msg))
    ) {
      const opState = await readShipCreateOpState(db, freshCtx.orderId).catch(() => null);
      return {
        httpStatus: 409,
        body: {
          success: false,
          code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
          error_code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
          rollback_confirmed: true,
          currentOrder: freshCtx.normalizedAdminOrder,
          current_order: freshCtx.normalizedAdminOrder,
          current_shipment: buildShipmentPayload(freshCtx, freshShip, opState),
          error: `Order #${freshCtx.orderCode} was updated concurrently by a carrier webhook or another admin session. Transaction safely rolled back; please refresh.`,
          error_en: `Order #${freshCtx.orderCode} was concurrently updated by a carrier webhook or another admin session. The update was safely rolled back; please review the latest state.`,
        },
      };
    }
    return {
      httpStatus: 500,
      body: {
        success: false,
        error_code: 'SHIPPING_UPDATE_FAILED',
        error: 'Failed to save shipment update on D1: ' + msg,
        error_en: 'Could not persist shipping tracking update to D1: ' + msg,
      },
    };
  }

  const freshCtx = (await resolveOrderForShipping(db, ctx.orderId)) || ctx;
  const [freshShip, freshOp] = await Promise.all([
    loadShippingOrderRowForContext(db, freshCtx),
    readShipCreateOpState(db, freshCtx.orderId),
  ]);

  if (ctx.source === 'MARKETPLACE' && ctx.sellerId && cleanTracking && params.env) {
    try {
      const { notifySellerTelegramBotOrderShipped } = await import('./seller_telegram_bot_service');
      await notifySellerTelegramBotOrderShipped(db, params.env, {
        orderId: ctx.orderId,
        sellerId: ctx.sellerId,
        orderCode: ctx.orderCode,
        productName: ctx.productTitle,
        carrier: cleanCarrierLabel,
        trackingCode: cleanTracking,
        shippingNote: cleanNote || null,
      });
    } catch {
      // Non-blocking notification
    }
  }

  return {
    httpStatus: 200,
    body: {
      success: true,
      idempotent_replay: false,
      order: freshCtx.normalizedAdminOrder,
      shipment: buildShipmentPayload(freshCtx, freshShip, freshOp),
      message: `Saved shipment update for #${freshCtx.orderCode} (${cleanCarrierLabel}${cleanTracking ? ` • ${cleanTracking}` : ''}).`,
      message_en: `Saved tracking update for #${freshCtx.orderCode} (${cleanCarrierLabel}${cleanTracking ? ` • ${cleanTracking}` : ''}).`,
    },
  };
}
