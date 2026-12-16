/**
 * Unified Order Status, Payment Status, Shipping Status & Payment Method Normalization
 * Single source of truth shared by:
 * - functions/services/kpi_service.ts
 * - functions/api/sync.ts
 * - functions/api/admin/orders/index.ts (paired with identical SQL CASE expressions)
 * - functions/api/admin/orders/[id].ts
 * - src/admin/modules/OrdersModule.tsx
 *
 * Key invariants:
 * 1. Unknown / unrecognized raw statuses ALWAYS map to 'UNKNOWN' — NEVER promoted to 'COMPLETED'.
 * 2. 'FAILED' stays 'FAILED' (distinct from 'CANCELLED' and NEVER 'COMPLETED').
 * 3. 'DELIVERED' is preserved distinctly (counted in recognized revenue alongside 'COMPLETED').
 * 4. Paid seller orders awaiting manual delivery (`pending_manual_code = 1` or manual fulfillment
 *    without delivered code) map to 'PROCESSING' (paymentStatus='PAID'), NEVER 'COMPLETED'.
 * 5. Specific `paymentMethod` values ('wallet', 'vietqr', 'core', 'qr_sepay', 'momo_direct', ...)
 *    are preserved verbatim (lowercase) for legacy API callers, while `paymentMethodGroup`
 *    provides the 'VIETQR' | 'WALLET' convention for UI grouping.
 */

export type NormalizedOrderStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SHIPPING'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'RETURNED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'FAILED'
  | 'UNKNOWN';

export type NormalizedPaymentStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'FAILED'
  | 'EXPIRED'
  | 'REFUNDED'
  | 'CANCELLED'
  | 'UNKNOWN';

export type NormalizedShippingStatus =
  | 'NONE'
  | 'PENDING'
  | 'PROCESSING'
  | 'SHIPPING'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'UNKNOWN';

export type PaymentMethodGroup = 'VIETQR' | 'WALLET';

export const RECOGNIZED_ORDER_REVENUE_STATUSES = new Set<string>(['COMPLETED', 'DELIVERED']);

const QR_PAYMENT_METHODS = new Set<string>([
  'vietqr',
  'qr_sepay',
  'sepay',
  'momo_direct',
  'crypto_direct',
  'alipay_direct',
  'direct_sepay',
  'direct_momo',
  'direct_crypto',
  'direct_alipay',
  'direct_universal_qr',
  'universal_qr_direct',
  'bank_transfer',
]);

export function resolvePaymentMethodGroup(params: {
  paymentMethod?: string | null;
  paymentChannel?: string | null;
  orderId?: string | null;
}): PaymentMethodGroup {
  const method = String(params.paymentMethod || '').trim().toLowerCase();
  const channel = String(params.paymentChannel || '').trim().toUpperCase();
  const id = String(params.orderId || '').trim().toUpperCase();
  if (
    QR_PAYMENT_METHODS.has(method) ||
    channel === 'DIRECT_SEPAY' ||
    channel === 'DIRECT_MOMO' ||
    channel === 'DIRECT_CRYPTO' ||
    channel === 'DIRECT_ALIPAY' ||
    channel === 'DIRECT_UNIVERSAL_QR' ||
    id.startsWith('ORD-QR')
  ) {
    return 'VIETQR';
  }
  return 'WALLET';
}

export function resolveSpecificPlatformPaymentMethod(row: {
  payment_method?: string | null;
  id?: string | null;
}): string {
  const raw = String(row.payment_method || '').trim().toLowerCase();
  if (raw) return raw;
  if (String(row.id || '').trim().toUpperCase().startsWith('ORD-QR')) return 'vietqr';
  return 'wallet';
}

export function resolveSpecificSellerPaymentMethod(row: {
  payment_method?: string | null;
  payment_channel?: string | null;
}): string {
  const raw = String(row.payment_method || '').trim().toLowerCase();
  if (raw) return raw;
  const ch = String(row.payment_channel || '').trim().toUpperCase();
  if (ch === 'DIRECT_UNIVERSAL_QR') return 'universal_qr_direct';
  if (ch === 'DIRECT_CRYPTO') return 'crypto_direct';
  if (ch === 'DIRECT_ALIPAY') return 'alipay_direct';
  if (ch === 'DIRECT_MOMO') return 'momo_direct';
  if (ch === 'DIRECT_SEPAY') return 'qr_sepay';
  return 'core';
}

export function isSellerOrderPendingManualDelivery(row: {
  pending_manual_code?: number | boolean | null;
  fulfillment_mode?: string | null;
  delivery_type?: string | null;
  delivered_code?: string | null;
  product_type?: string | null;
}): boolean {
  const isPhysical = String(row.product_type || '').trim().toLowerCase() === 'physical';
  if (isPhysical) return false;
  if (Number(row.pending_manual_code || 0) === 1 || row.pending_manual_code === true) {
    return true;
  }
  const mode = String(row.fulfillment_mode || row.delivery_type || '').trim().toUpperCase();
  const hasCode = String(row.delivered_code || '').trim().length > 0;
  if (mode === 'MANUAL' && !hasCode) {
    return true;
  }
  return false;
}

export function normalizePlatformOrderStates(row: {
  status?: string | null;
  payment_status?: string | null;
  shipping_status?: string | null;
  product_type?: string | null;
  order_type?: string | null;
  shipping_address?: string | null;
  tracking_code?: string | null;
}): {
  rawStatus: string;
  status: NormalizedOrderStatus;
  paymentStatus: NormalizedPaymentStatus;
  shippingStatus: NormalizedShippingStatus;
  orderType: 'PHYSICAL' | 'DIGITAL';
} {
  const rawStatus = String(row.status ?? '').trim().toUpperCase();
  const rawPay = String(row.payment_status ?? '').trim().toUpperCase();
  const rawShip = String(row.shipping_status ?? '').trim().toUpperCase();
  const hasTracking = String(row.tracking_code ?? '').trim().length > 0;
  const isPhysical =
    String(row.product_type ?? '').trim().toLowerCase() === 'physical' ||
    String(row.order_type ?? '').trim().toUpperCase() === 'PHYSICAL' ||
    String(row.shipping_address ?? '').trim().length > 0;

  let status: NormalizedOrderStatus;
  if (rawStatus === 'PENDING' || rawStatus === 'PENDING_PAYMENT') {
    status = 'PENDING';
  } else if (rawStatus === 'PROCESSING') {
    status = 'PROCESSING';
  } else if (rawStatus === 'SHIPPING') {
    status = 'SHIPPING';
  } else if (rawStatus === 'DELIVERED') {
    status = 'DELIVERED';
  } else if (rawStatus === 'COMPLETED') {
    status = 'COMPLETED';
  } else if (rawStatus === 'DISPUTED' || rawStatus === 'REPORTED') {
    status = 'DISPUTED';
  } else if (rawStatus === 'RETURNED') {
    status = 'RETURNED';
  } else if (rawStatus === 'PAID') {
    if (isPhysical) {
      if (rawShip === 'DELIVERED') status = 'DELIVERED';
      else if (rawShip === 'SHIPPING' || hasTracking) status = 'SHIPPING';
      else status = 'PROCESSING';
    } else {
      status = 'COMPLETED';
    }
  } else if (rawStatus === 'CANCELLED' || rawStatus === 'CANCELED' || rawStatus === 'EXPIRED') {
    status = 'CANCELLED';
  } else if (rawStatus === 'REFUNDED') {
    status = 'REFUNDED';
  } else if (rawStatus === 'FAILED') {
    status = 'FAILED';
  } else if (!rawStatus && rawPay) {
    if (rawPay === 'PAID') {
      if (isPhysical) {
        if (rawShip === 'DELIVERED') status = 'DELIVERED';
        else if (rawShip === 'SHIPPING' || hasTracking) status = 'SHIPPING';
        else status = 'PROCESSING';
      } else {
        status = 'COMPLETED';
      }
    } else if (rawPay === 'PENDING' || rawPay === 'PENDING_PAYMENT') {
      status = 'PENDING';
    } else if (rawPay === 'EXPIRED' || rawPay === 'CANCELLED' || rawPay === 'CANCELED') {
      status = 'CANCELLED';
    } else if (rawPay === 'REFUNDED') {
      status = 'REFUNDED';
    } else if (rawPay === 'FAILED') {
      status = 'FAILED';
    } else {
      status = 'UNKNOWN';
    }
  } else {
    status = 'UNKNOWN';
  }

  let paymentStatus: NormalizedPaymentStatus;
  if (rawPay === 'PAID') paymentStatus = 'PAID';
  else if (rawPay === 'PENDING' || rawPay === 'PENDING_PAYMENT') paymentStatus = 'PENDING_PAYMENT';
  else if (rawPay === 'FAILED') paymentStatus = 'FAILED';
  else if (rawPay === 'EXPIRED') paymentStatus = 'EXPIRED';
  else if (rawPay === 'REFUNDED') paymentStatus = 'REFUNDED';
  else if (rawPay === 'CANCELLED' || rawPay === 'CANCELED') paymentStatus = 'CANCELLED';
  else if (rawStatus === 'EXPIRED') paymentStatus = 'EXPIRED';
  else if (status === 'PENDING') paymentStatus = 'PENDING_PAYMENT';
  else if (
    status === 'PROCESSING' ||
    status === 'SHIPPING' ||
    status === 'DELIVERED' ||
    status === 'COMPLETED' ||
    status === 'DISPUTED' ||
    status === 'RETURNED'
  ) {
    paymentStatus = 'PAID';
  } else if (status === 'CANCELLED') paymentStatus = 'CANCELLED';
  else if (status === 'REFUNDED') paymentStatus = 'REFUNDED';
  else if (status === 'FAILED') paymentStatus = 'FAILED';
  else paymentStatus = 'UNKNOWN';

  let shippingStatus: NormalizedShippingStatus;
  if (!isPhysical) {
    shippingStatus = 'NONE';
  } else if (rawShip === 'PENDING' || rawShip === 'PROCESSING' || rawShip === 'SHIPPING' || rawShip === 'DELIVERED') {
    shippingStatus = rawShip;
  } else if (rawShip === 'CANCELLED' || rawShip === 'CANCELED') {
    shippingStatus = 'CANCELLED';
  } else if (status === 'DELIVERED' || status === 'COMPLETED') {
    shippingStatus = 'DELIVERED';
  } else if (status === 'SHIPPING') {
    shippingStatus = 'SHIPPING';
  } else if (status === 'PROCESSING') {
    shippingStatus = 'PROCESSING';
  } else if (status === 'PENDING') {
    shippingStatus = 'PENDING';
  } else if (status === 'CANCELLED' || status === 'REFUNDED') {
    shippingStatus = 'CANCELLED';
  } else {
    shippingStatus = 'UNKNOWN';
  }

  return {
    rawStatus: rawStatus || rawPay || 'UNKNOWN',
    status,
    paymentStatus,
    shippingStatus,
    orderType: isPhysical ? 'PHYSICAL' : 'DIGITAL',
  };
}

export function normalizeSellerOrderStates(row: {
  status?: string | null;
  product_type?: string | null;
  tracking_code?: string | null;
  pending_manual_code?: number | boolean | null;
  fulfillment_mode?: string | null;
  delivery_type?: string | null;
  delivered_code?: string | null;
}): {
  rawStatus: string;
  status: NormalizedOrderStatus;
  paymentStatus: NormalizedPaymentStatus;
  shippingStatus: NormalizedShippingStatus;
  orderType: 'PHYSICAL' | 'DIGITAL';
  pendingManualDelivery: boolean;
} {
  const rawStatus = String(row.status ?? '').trim().toUpperCase();
  const isPhysical = String(row.product_type ?? '').trim().toLowerCase() === 'physical';
  const hasTracking = String(row.tracking_code ?? '').trim().length > 0;
  const pendingManualDelivery = isSellerOrderPendingManualDelivery(row);

  let status: NormalizedOrderStatus;
  if (rawStatus === 'PENDING_PAYMENT' || rawStatus === 'PENDING') {
    status = 'PENDING';
  } else if (rawStatus === 'PROCESSING') {
    status = 'PROCESSING';
  } else if (rawStatus === 'SHIPPING') {
    status = 'SHIPPING';
  } else if (rawStatus === 'DELIVERED') {
    status = 'DELIVERED';
  } else if (rawStatus === 'COMPLETED') {
    status = 'COMPLETED';
  } else if (rawStatus === 'DISPUTED' || rawStatus === 'REPORTED') {
    status = 'DISPUTED';
  } else if (rawStatus === 'RETURNED') {
    status = 'RETURNED';
  } else if (rawStatus === 'PAID') {
    if (isPhysical) {
      status = hasTracking ? 'SHIPPING' : 'PROCESSING';
    } else if (pendingManualDelivery) {
      status = 'PROCESSING';
    } else {
      status = 'COMPLETED';
    }
  } else if (rawStatus === 'CANCELLED' || rawStatus === 'CANCELED' || rawStatus === 'EXPIRED') {
    status = 'CANCELLED';
  } else if (rawStatus === 'REFUNDED') {
    status = 'REFUNDED';
  } else if (rawStatus === 'FAILED') {
    status = 'FAILED';
  } else {
    status = 'UNKNOWN';
  }

  let paymentStatus: NormalizedPaymentStatus;
  if (rawStatus === 'PENDING_PAYMENT' || rawStatus === 'PENDING') {
    paymentStatus = 'PENDING_PAYMENT';
  } else if (
    rawStatus === 'PAID' ||
    rawStatus === 'PROCESSING' ||
    rawStatus === 'SHIPPING' ||
    rawStatus === 'DELIVERED' ||
    rawStatus === 'COMPLETED' ||
    rawStatus === 'DISPUTED' ||
    rawStatus === 'REPORTED' ||
    rawStatus === 'RETURNED'
  ) {
    paymentStatus = 'PAID';
  } else if (rawStatus === 'EXPIRED') {
    paymentStatus = 'EXPIRED';
  } else if (rawStatus === 'CANCELLED' || rawStatus === 'CANCELED') {
    paymentStatus = 'CANCELLED';
  } else if (rawStatus === 'REFUNDED') {
    paymentStatus = 'REFUNDED';
  } else if (rawStatus === 'FAILED') {
    paymentStatus = 'FAILED';
  } else {
    paymentStatus = 'UNKNOWN';
  }

  let shippingStatus: NormalizedShippingStatus;
  if (!isPhysical) {
    shippingStatus = 'NONE';
  } else if (status === 'DELIVERED' || status === 'COMPLETED') {
    shippingStatus = 'DELIVERED';
  } else if (status === 'SHIPPING') {
    shippingStatus = 'SHIPPING';
  } else if (status === 'PROCESSING') {
    shippingStatus = 'PROCESSING';
  } else if (status === 'PENDING') {
    shippingStatus = 'PENDING';
  } else if (status === 'CANCELLED' || status === 'REFUNDED') {
    shippingStatus = 'CANCELLED';
  } else {
    shippingStatus = 'UNKNOWN';
  }

  return {
    rawStatus: rawStatus || 'UNKNOWN',
    status,
    paymentStatus,
    shippingStatus,
    orderType: isPhysical ? 'PHYSICAL' : 'DIGITAL',
    pendingManualDelivery,
  };
}
