import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import {
  normalizePlatformOrderStates,
  normalizeSellerOrderStates,
  resolvePaymentMethodGroup,
  resolveSpecificPlatformPaymentMethod,
  resolveSpecificSellerPaymentMethod,
} from '../../../services/order_status_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

interface OrderSchemaCaps {
  tables: Set<string>;
  ordersCols: Set<string>;
  sellerOrdersCols: Set<string>;
  sellerProductsCols: Set<string>;
}

const schemaCapsCache = new WeakMap<object, OrderSchemaCaps>();

export function resetAdminOrdersSchemaCacheForTests(): void {
  // WeakMap entries clear naturally per new DB object; kept as explicit test hook if needed.
}

async function inspectOrderSchemaCaps(db: D1Database): Promise<OrderSchemaCaps> {
  const cached = schemaCapsCache.get(db as any);
  if (cached) return cached;

  const tablesRes = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('orders', 'seller_orders', 'seller_parent_orders', 'seller_products', 'members')"
    )
    .all<{ name: string }>();
  const tables = new Set((tablesRes?.results || []).map((r) => String(r.name || '')));

  const [oColsRes, soColsRes, spColsRes] = await Promise.all([
    tables.has('orders')
      ? db.prepare('PRAGMA table_info(orders)').all<{ name: string }>()
      : Promise.resolve({ results: [] as Array<{ name: string }> }),
    tables.has('seller_orders')
      ? db.prepare('PRAGMA table_info(seller_orders)').all<{ name: string }>()
      : Promise.resolve({ results: [] as Array<{ name: string }> }),
    tables.has('seller_products')
      ? db.prepare('PRAGMA table_info(seller_products)').all<{ name: string }>()
      : Promise.resolve({ results: [] as Array<{ name: string }> }),
  ]);

  const caps: OrderSchemaCaps = {
    tables,
    ordersCols: new Set((oColsRes?.results || []).map((c) => String(c.name || ''))),
    sellerOrdersCols: new Set((soColsRes?.results || []).map((c) => String(c.name || ''))),
    sellerProductsCols: new Set((spColsRes?.results || []).map((c) => String(c.name || ''))),
  };
  schemaCapsCache.set(db as any, caps);
  return caps;
}

function colOr(cols: Set<string>, expr: string, colName: string, fallbackSql: string): string {
  return cols.has(colName) ? expr : fallbackSql;
}

function buildPlatformProjectionSql(caps: OrderSchemaCaps): string {
  const oc = caps.ordersCols;
  const hasMembers = caps.tables.has('members');

  const orderCode = colOr(oc, "COALESCE(NULLIF(o.order_code, ''), o.id)", 'order_code', 'o.id');
  const memberId = oc.has('member_id') && oc.has('user_id')
    ? "COALESCE(NULLIF(o.member_id, ''), o.user_id, '')"
    : oc.has('member_id')
      ? "COALESCE(o.member_id, '')"
      : oc.has('user_id')
        ? "COALESCE(o.user_id, '')"
        : "''";

  const customerNameExpr = oc.has('customer_name') ? "NULLIF(o.customer_name, '')" : 'NULL';
  const buyerEmailExpr = oc.has('buyer_email') && oc.has('customer_email')
    ? "COALESCE(NULLIF(o.buyer_email, ''), NULLIF(o.customer_email, ''), '')"
    : oc.has('buyer_email')
      ? "COALESCE(o.buyer_email, '')"
      : oc.has('customer_email')
        ? "COALESCE(o.customer_email, '')"
        : "''";

  const memberJoin = hasMembers && (oc.has('member_id') || oc.has('user_id'))
    ? `LEFT JOIN members m ON m.id = ${memberId}`
    : '';
  const buyerName = memberJoin
    ? `COALESCE(NULLIF(m.display_name, ''), NULLIF(m.username, ''), ${customerNameExpr}, NULLIF(${buyerEmailExpr}, ''), 'Khách hàng')`
    : `COALESCE(${customerNameExpr}, NULLIF(${buyerEmailExpr}, ''), 'Khách hàng')`;

  const buyerPhone = oc.has('shipping_phone') && oc.has('customer_phone')
    ? "COALESCE(NULLIF(o.shipping_phone, ''), o.customer_phone, '')"
    : oc.has('customer_phone')
      ? "COALESCE(o.customer_phone, '')"
      : oc.has('shipping_phone')
        ? "COALESCE(o.shipping_phone, '')"
        : "''";

  const productId = colOr(oc, "COALESCE(o.product_id, '')", 'product_id', "''");
  const productTitle = colOr(oc, "COALESCE(o.product_title, '')", 'product_title', "''");
  const productType = colOr(oc, "LOWER(TRIM(COALESCE(o.product_type, '')))", 'product_type', "''");
  const orderTypeCol = colOr(oc, "UPPER(TRIM(COALESCE(o.order_type, '')))", 'order_type', "''");
  const quantity = colOr(oc, 'COALESCE(o.quantity, 1)', 'quantity', '1');
  const unitPrice = colOr(oc, 'COALESCE(o.unit_price, 0)', 'unit_price', '0');
  const amountExpr = oc.has('total_amount') && oc.has('amount')
    ? 'COALESCE(o.total_amount, o.amount, 0)'
    : oc.has('total_amount')
      ? 'COALESCE(o.total_amount, 0)'
      : oc.has('amount')
        ? 'COALESCE(o.amount, 0)'
        : '0';
  const subtotalAmount = colOr(oc, `COALESCE(o.subtotal_amount, ${amountExpr})`, 'subtotal_amount', amountExpr);
  const shippingFee = colOr(oc, 'COALESCE(o.shipping_fee, 0)', 'shipping_fee', '0');
  const discountAmount = oc.has('discount_amount') && oc.has('voucher_discount')
    ? 'COALESCE(o.discount_amount, o.voucher_discount, 0)'
    : oc.has('discount_amount')
      ? 'COALESCE(o.discount_amount, 0)'
      : oc.has('voucher_discount')
        ? 'COALESCE(o.voucher_discount, 0)'
        : '0';
  const voucherCode = colOr(oc, "COALESCE(o.voucher_code, '')", 'voucher_code', "''");
  const shippingName = oc.has('shipping_name') && oc.has('customer_name')
    ? "COALESCE(NULLIF(o.shipping_name, ''), o.customer_name, '')"
    : oc.has('customer_name')
      ? "COALESCE(o.customer_name, '')"
      : "''";
  const shippingAddress = colOr(oc, "COALESCE(o.shipping_address, '')", 'shipping_address', "''");
  const shippingNote = oc.has('shipping_notes')
    ? "COALESCE(o.shipping_notes, '')"
    : oc.has('shipping_note')
      ? "COALESCE(o.shipping_note, '')"
      : "''";
  const shippingCarrier = oc.has('shipping_carrier') && oc.has('carrier')
    ? "COALESCE(NULLIF(o.shipping_carrier, ''), o.carrier, '')"
    : oc.has('shipping_carrier')
      ? "COALESCE(o.shipping_carrier, '')"
      : oc.has('carrier')
        ? "COALESCE(o.carrier, '')"
        : "''";
  const trackingCode = colOr(oc, "COALESCE(o.tracking_code, '')", 'tracking_code', "''");
  const rawStatusExpr = colOr(oc, "UPPER(TRIM(COALESCE(o.status, '')))", 'status', "''");
  const rawPayExpr = colOr(oc, "UPPER(TRIM(COALESCE(o.payment_status, '')))", 'payment_status', "''");
  const rawShipExpr = colOr(oc, "UPPER(TRIM(COALESCE(o.shipping_status, '')))", 'shipping_status', "''");
  const rawMethodExpr = colOr(oc, "LOWER(TRIM(COALESCE(o.payment_method, '')))", 'payment_method', "''");
  const expiresAt = colOr(oc, 'o.expires_at', 'expires_at', 'NULL');
  const paidAt = colOr(oc, 'o.paid_at', 'paid_at', 'NULL');
  const sepayTxId = colOr(oc, 'o.sepay_transaction_id', 'sepay_transaction_id', 'NULL');
  const variantName = colOr(oc, "COALESCE(o.variant_name, '')", 'variant_name', "''");
  const createdAt = colOr(oc, "COALESCE(o.created_at, '')", 'created_at', "''");

  const hasDeliveredExpr =
    oc.has('delivered_codes') && oc.has('delivered_codes_json')
      ? "CASE WHEN (o.delivered_codes IS NOT NULL AND TRIM(o.delivered_codes) NOT IN ('', '[]')) OR (o.delivered_codes_json IS NOT NULL AND TRIM(o.delivered_codes_json) NOT IN ('', '[]')) THEN 1 ELSE 0 END"
      : oc.has('delivered_codes')
        ? "CASE WHEN o.delivered_codes IS NOT NULL AND TRIM(o.delivered_codes) NOT IN ('', '[]') THEN 1 ELSE 0 END"
        : oc.has('delivered_codes_json')
          ? "CASE WHEN o.delivered_codes_json IS NOT NULL AND TRIM(o.delivered_codes_json) NOT IN ('', '[]') THEN 1 ELSE 0 END"
          : '0';

  const isPhysCond = `(${productType} = 'physical' OR ${orderTypeCol} = 'PHYSICAL' OR TRIM(${shippingAddress}) != '')`;
  const hasTrackingCond = `(TRIM(${trackingCode}) != '')`;

  const normStatusExpr = `
    CASE
      WHEN ${rawStatusExpr} IN ('PENDING', 'PENDING_PAYMENT') THEN 'PENDING'
      WHEN ${rawStatusExpr} = 'PROCESSING' THEN 'PROCESSING'
      WHEN ${rawStatusExpr} = 'SHIPPING' THEN 'SHIPPING'
      WHEN ${rawStatusExpr} = 'DELIVERED' THEN 'DELIVERED'
      WHEN ${rawStatusExpr} = 'COMPLETED' THEN 'COMPLETED'
      WHEN ${rawStatusExpr} IN ('DISPUTED', 'REPORTED') THEN 'DISPUTED'
      WHEN ${rawStatusExpr} = 'RETURNED' THEN 'RETURNED'
      WHEN ${rawStatusExpr} = 'PAID' THEN
        CASE
          WHEN ${isPhysCond} THEN
            CASE
              WHEN ${rawShipExpr} = 'DELIVERED' THEN 'DELIVERED'
              WHEN ${rawShipExpr} = 'SHIPPING' OR ${hasTrackingCond} THEN 'SHIPPING'
              ELSE 'PROCESSING'
            END
          ELSE 'COMPLETED'
        END
      WHEN ${rawStatusExpr} IN ('CANCELLED', 'CANCELED', 'EXPIRED') THEN 'CANCELLED'
      WHEN ${rawStatusExpr} = 'REFUNDED' THEN 'REFUNDED'
      WHEN ${rawStatusExpr} = 'FAILED' THEN 'FAILED'
      WHEN ${rawStatusExpr} = '' AND ${rawPayExpr} != '' THEN
        CASE
          WHEN ${rawPayExpr} = 'PAID' THEN
            CASE
              WHEN ${isPhysCond} THEN
                CASE
                  WHEN ${rawShipExpr} = 'DELIVERED' THEN 'DELIVERED'
                  WHEN ${rawShipExpr} = 'SHIPPING' OR ${hasTrackingCond} THEN 'SHIPPING'
                  ELSE 'PROCESSING'
                END
              ELSE 'COMPLETED'
            END
          WHEN ${rawPayExpr} IN ('PENDING', 'PENDING_PAYMENT') THEN 'PENDING'
          WHEN ${rawPayExpr} IN ('EXPIRED', 'CANCELLED', 'CANCELED') THEN 'CANCELLED'
          WHEN ${rawPayExpr} = 'REFUNDED' THEN 'REFUNDED'
          WHEN ${rawPayExpr} = 'FAILED' THEN 'FAILED'
          ELSE 'UNKNOWN'
        END
      ELSE 'UNKNOWN'
    END
  `;

  const specificMethodExpr = `
    CASE
      WHEN ${rawMethodExpr} != '' THEN ${rawMethodExpr}
      WHEN UPPER(o.id) LIKE 'ORD-QR%' THEN 'vietqr'
      ELSE 'wallet'
    END
  `;

  const methodGroupExpr = `
    CASE
      WHEN (${specificMethodExpr}) IN ('vietqr', 'qr_sepay', 'sepay', 'momo_direct', 'direct_sepay', 'direct_momo', 'bank_transfer')
        OR UPPER(o.id) LIKE 'ORD-QR%' THEN 'VIETQR'
      ELSE 'WALLET'
    END
  `;

  return `
    SELECT
      o.id AS id,
      ${orderCode} AS order_code,
      NULL AS parent_order_code,
      'PLATFORM' AS order_source,
      ${memberId} AS member_id,
      ${buyerName} AS buyer_name,
      ${buyerEmailExpr} AS buyer_email,
      ${buyerPhone} AS buyer_phone,
      ${productId} AS product_id,
      ${productTitle} AS product_title,
      CASE WHEN ${isPhysCond} THEN 'physical' ELSE 'digital' END AS product_type,
      CASE WHEN ${isPhysCond} THEN 'PHYSICAL' ELSE 'DIGITAL' END AS order_type_norm,
      ${quantity} AS quantity,
      ${unitPrice} AS unit_price,
      ${subtotalAmount} AS subtotal_amount,
      ${shippingFee} AS shipping_fee,
      ${discountAmount} AS discount_amount,
      ${amountExpr} AS amount,
      ${voucherCode} AS voucher_code,
      ${specificMethodExpr} AS payment_method_norm,
      ${methodGroupExpr} AS payment_group_norm,
      '' AS payment_channel,
      ${rawStatusExpr} AS raw_status,
      ${rawPayExpr} AS raw_payment_status,
      ${rawShipExpr} AS raw_shipping_status,
      ${normStatusExpr} AS norm_status,
      0 AS pending_manual_code,
      ${hasDeliveredExpr} AS has_delivered_codes,
      ${expiresAt} AS expires_at,
      ${paidAt} AS paid_at,
      ${sepayTxId} AS sepay_transaction_id,
      ${shippingName} AS shipping_name,
      ${buyerPhone} AS shipping_phone,
      ${shippingAddress} AS shipping_address,
      ${shippingNote} AS shipping_note,
      ${shippingCarrier} AS shipping_carrier,
      ${trackingCode} AS tracking_code,
      ${variantName} AS variant_name,
      '' AS selected_variant_json,
      ${createdAt} AS created_at,
      REPLACE(${createdAt}, ' ', 'T') AS sort_ts
    FROM orders o
    ${memberJoin}
  `;
}

function buildSellerProjectionSql(caps: OrderSchemaCaps, excludePlatformDuplicates: boolean): string {
  const sc = caps.sellerOrdersCols;
  const spc = caps.sellerProductsCols;
  const hasParent = caps.tables.has('seller_parent_orders') && sc.has('parent_order_id');
  const hasMembers = caps.tables.has('members') && sc.has('buyer_member_id');
  const hasSellerProducts = caps.tables.has('seller_products') && sc.has('product_id');

  const parentJoin = hasParent ? 'LEFT JOIN seller_parent_orders spo ON spo.id = so.parent_order_id' : '';
  const memberJoin = hasMembers ? 'LEFT JOIN members m ON m.id = so.buyer_member_id' : '';
  const prodJoin = hasSellerProducts ? 'LEFT JOIN seller_products sp ON sp.id = so.product_id' : '';

  const parentOrderCode = hasParent ? 'spo.parent_order_code' : 'NULL';
  const orderCode = sc.has('order_code')
    ? hasParent
      ? "COALESCE(NULLIF(so.order_code, ''), NULLIF(spo.parent_order_code, ''), so.id)"
      : "COALESCE(NULLIF(so.order_code, ''), so.id)"
    : 'so.id';
  const buyerMemberId = colOr(sc, "COALESCE(so.buyer_member_id, '')", 'buyer_member_id', "''");
  const buyerEmail = colOr(sc, "COALESCE(so.buyer_email, '')", 'buyer_email', "''");
  const rawBuyerName = sc.has('buyer_name') ? "NULLIF(so.buyer_name, '')" : 'NULL';
  const buyerName = hasMembers
    ? `COALESCE(NULLIF(m.display_name, ''), NULLIF(m.username, ''), ${rawBuyerName}, NULLIF(${buyerEmail}, ''), 'Khách hàng')`
    : `COALESCE(${rawBuyerName}, NULLIF(${buyerEmail}, ''), 'Khách hàng')`;

  const productId = colOr(sc, "COALESCE(so.product_id, '')", 'product_id', "''");
  const productName = colOr(sc, "COALESCE(so.product_name, '')", 'product_name', "''");
  const productType = colOr(sc, "LOWER(TRIM(COALESCE(so.product_type, '')))", 'product_type', "'digital'");
  const priceCore = colOr(sc, 'COALESCE(so.price_core, 0)', 'price_core', '0');
  const discountCore = colOr(sc, 'COALESCE(so.discount_core, 0)', 'discount_core', '0');
  const platDiscountCore = colOr(sc, 'COALESCE(so.platform_discount_core, 0)', 'platform_discount_core', '0');
  const totalDiscountExpr = `(${discountCore} + ${platDiscountCore})`;
  const voucherCode =
    sc.has('platform_voucher_code') && sc.has('voucher_code')
      ? "TRIM(COALESCE(so.platform_voucher_code, '') || CASE WHEN COALESCE(so.platform_voucher_code, '') != '' AND COALESCE(so.voucher_code, '') != '' THEN ', ' ELSE '' END || COALESCE(so.voucher_code, ''))"
      : sc.has('voucher_code')
        ? "COALESCE(so.voucher_code, '')"
        : "''";

  const rawStatusExpr = colOr(sc, "UPPER(TRIM(COALESCE(so.status, '')))", 'status', "''");
  const rawMethodExpr = colOr(sc, "LOWER(TRIM(COALESCE(so.payment_method, '')))", 'payment_method', "''");
  const rawChannelExpr = colOr(sc, "UPPER(TRIM(COALESCE(so.payment_channel, '')))", 'payment_channel', "''");
  const trackingCode = colOr(sc, "COALESCE(so.tracking_code, '')", 'tracking_code', "''");
  const shippingCarrier = colOr(sc, "COALESCE(so.shipping_carrier, '')", 'shipping_carrier', "''");
  const shippingAddress = colOr(sc, "COALESCE(so.shipping_address, '')", 'shipping_address', "''");
  const fulfillmentNote = colOr(sc, "COALESCE(so.fulfillment_note, '')", 'fulfillment_note', "''");
  const selectedVariantJson = colOr(sc, "COALESCE(so.selected_variant_json, '')", 'selected_variant_json', "''");
  const expiresAt = colOr(sc, 'so.expires_at', 'expires_at', 'NULL');
  const updatedAt = colOr(sc, 'so.updated_at', 'updated_at', 'NULL');
  const sepayTxId = colOr(sc, 'so.sepay_transaction_id', 'sepay_transaction_id', 'NULL');
  const createdAt = colOr(sc, "COALESCE(so.created_at, '')", 'created_at', "''");

  const hasDeliveredExpr = sc.has('delivered_code')
    ? "CASE WHEN so.delivered_code IS NOT NULL AND TRIM(so.delivered_code) != '' THEN 1 ELSE 0 END"
    : '0';

  const isPhysCond = `(${productType} = 'physical')`;
  const hasTrackingCond = `(TRIM(${trackingCode}) != '')`;

  const pendingManualCol = sc.has('pending_manual_code') ? 'COALESCE(so.pending_manual_code, 0) = 1' : '0 = 1';
  const spModeExpr = hasSellerProducts
    ? spc.has('fulfillment_mode') && spc.has('delivery_type')
      ? "UPPER(TRIM(COALESCE(NULLIF(sp.fulfillment_mode, ''), sp.delivery_type, '')))"
      : spc.has('fulfillment_mode')
        ? "UPPER(TRIM(COALESCE(sp.fulfillment_mode, '')))"
        : spc.has('delivery_type')
          ? "UPPER(TRIM(COALESCE(sp.delivery_type, '')))"
          : "''"
    : "''";
  const pendingManualExpr = `
    CASE
      WHEN NOT ${isPhysCond} AND (
        ${pendingManualCol}
        OR (${spModeExpr} = 'MANUAL' AND (${hasDeliveredExpr}) = 0)
      ) THEN 1
      ELSE 0
    END
  `;

  const normStatusExpr = `
    CASE
      WHEN ${rawStatusExpr} IN ('PENDING_PAYMENT', 'PENDING') THEN 'PENDING'
      WHEN ${rawStatusExpr} = 'PROCESSING' THEN 'PROCESSING'
      WHEN ${rawStatusExpr} = 'SHIPPING' THEN 'SHIPPING'
      WHEN ${rawStatusExpr} = 'DELIVERED' THEN 'DELIVERED'
      WHEN ${rawStatusExpr} = 'COMPLETED' THEN 'COMPLETED'
      WHEN ${rawStatusExpr} IN ('DISPUTED', 'REPORTED') THEN 'DISPUTED'
      WHEN ${rawStatusExpr} = 'RETURNED' THEN 'RETURNED'
      WHEN ${rawStatusExpr} = 'PAID' THEN
        CASE
          WHEN ${isPhysCond} THEN
            CASE WHEN ${hasTrackingCond} THEN 'SHIPPING' ELSE 'PROCESSING' END
          WHEN (${pendingManualExpr}) = 1 THEN 'PROCESSING'
          ELSE 'COMPLETED'
        END
      WHEN ${rawStatusExpr} IN ('CANCELLED', 'CANCELED', 'EXPIRED') THEN 'CANCELLED'
      WHEN ${rawStatusExpr} = 'REFUNDED' THEN 'REFUNDED'
      WHEN ${rawStatusExpr} = 'FAILED' THEN 'FAILED'
      ELSE 'UNKNOWN'
    END
  `;

  const specificMethodExpr = `
    CASE
      WHEN ${rawMethodExpr} != '' THEN ${rawMethodExpr}
      WHEN ${rawChannelExpr} = 'DIRECT_UNIVERSAL_QR' THEN 'universal_qr_direct'
      WHEN ${rawChannelExpr} = 'DIRECT_CRYPTO' THEN 'crypto_direct'
      WHEN ${rawChannelExpr} = 'DIRECT_ALIPAY' THEN 'alipay_direct'
      WHEN ${rawChannelExpr} = 'DIRECT_MOMO' THEN 'momo_direct'
      WHEN ${rawChannelExpr} = 'DIRECT_SEPAY' THEN 'qr_sepay'
      ELSE 'core'
    END
  `;

  const methodGroupExpr = `
    CASE
      WHEN (${specificMethodExpr}) IN ('vietqr', 'qr_sepay', 'sepay', 'momo_direct', 'crypto_direct', 'alipay_direct', 'universal_qr_direct', 'direct_sepay', 'direct_momo', 'direct_crypto', 'direct_alipay', 'direct_universal_qr', 'bank_transfer')
        OR ${rawChannelExpr} IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') THEN 'VIETQR'
      ELSE 'WALLET'
    END
  `;

  const whereParts: string[] = [];
  if (sc.has('deleted_at')) {
    whereParts.push('so.deleted_at IS NULL');
  }
  if (excludePlatformDuplicates) {
    whereParts.push('NOT EXISTS (SELECT 1 FROM orders po WHERE po.id = so.id)');
  }
  const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

  return `
    SELECT
      so.id AS id,
      ${orderCode} AS order_code,
      ${parentOrderCode} AS parent_order_code,
      'MARKETPLACE' AS order_source,
      ${buyerMemberId} AS member_id,
      ${buyerName} AS buyer_name,
      ${buyerEmail} AS buyer_email,
      '' AS buyer_phone,
      ${productId} AS product_id,
      ${productName} AS product_title,
      CASE WHEN ${isPhysCond} THEN 'physical' ELSE 'digital' END AS product_type,
      CASE WHEN ${isPhysCond} THEN 'PHYSICAL' ELSE 'DIGITAL' END AS order_type_norm,
      1 AS quantity,
      ${priceCore} AS unit_price,
      (${priceCore} + ${discountCore}) AS subtotal_amount,
      0 AS shipping_fee,
      ${totalDiscountExpr} AS discount_amount,
      MAX(0, ${priceCore} - ${platDiscountCore}) AS amount,
      ${voucherCode} AS voucher_code,
      ${specificMethodExpr} AS payment_method_norm,
      ${methodGroupExpr} AS payment_group_norm,
      ${rawChannelExpr} AS payment_channel,
      ${rawStatusExpr} AS raw_status,
      '' AS raw_payment_status,
      '' AS raw_shipping_status,
      ${normStatusExpr} AS norm_status,
      ${pendingManualExpr} AS pending_manual_code,
      ${hasDeliveredExpr} AS has_delivered_codes,
      ${expiresAt} AS expires_at,
      CASE WHEN ${rawStatusExpr} IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'DISPUTED', 'REPORTED', 'RETURNED') THEN COALESCE(${updatedAt}, ${createdAt}) ELSE NULL END AS paid_at,
      ${sepayTxId} AS sepay_transaction_id,
      '' AS shipping_name,
      '' AS shipping_phone,
      ${shippingAddress} AS shipping_address,
      ${fulfillmentNote} AS shipping_note,
      ${shippingCarrier} AS shipping_carrier,
      ${trackingCode} AS tracking_code,
      '' AS variant_name,
      ${selectedVariantJson} AS selected_variant_json,
      ${createdAt} AS created_at,
      REPLACE(${createdAt}, ' ', 'T') AS sort_ts
    FROM seller_orders so
    ${parentJoin}
    ${prodJoin}
    ${memberJoin}
    ${whereClause}
  `;
}

function formatProjectedOrderRow(r: any) {
  const isSeller = String(r.order_source || '') === 'MARKETPLACE';
  const norm = isSeller
    ? normalizeSellerOrderStates({
        status: r.raw_status,
        product_type: r.product_type,
        tracking_code: r.tracking_code,
        pending_manual_code: Number(r.pending_manual_code || 0) === 1,
      })
    : normalizePlatformOrderStates({
        status: r.raw_status,
        payment_status: r.raw_payment_status,
        shipping_status: r.raw_shipping_status,
        product_type: r.product_type,
        order_type: r.order_type_norm,
        shipping_address: r.shipping_address,
        tracking_code: r.tracking_code,
      });

  const specificMethod = isSeller
    ? resolveSpecificSellerPaymentMethod({
        payment_method: r.payment_method_norm,
        payment_channel: r.payment_channel,
      })
    : resolveSpecificPlatformPaymentMethod({
        payment_method: r.payment_method_norm,
        id: r.id,
      });
  const methodGroup = resolvePaymentMethodGroup({
    paymentMethod: specificMethod,
    paymentChannel: r.payment_channel,
    orderId: r.id,
  });

  const amountNum = Number(r.amount || 0);
  let sellerVarMeta: any = {};
  if (isSeller && r.selected_variant_json) {
    try {
      const parsed = JSON.parse(String(r.selected_variant_json));
      if (parsed && typeof parsed === 'object') sellerVarMeta = parsed;
    } catch {}
  }
  const sellerShipFee = isSeller ? Math.max(0, Number(sellerVarMeta.shipping_fee || 0)) : 0;
  const resolvedShipFee = isSeller ? sellerShipFee : Number(r.shipping_fee || 0);
  const resolvedShipName = String(r.shipping_name || sellerVarMeta.recipient_name || (isSeller && norm.orderType === 'PHYSICAL' ? r.buyer_name : '') || '');
  const resolvedShipPhone = String(r.shipping_phone || r.buyer_phone || sellerVarMeta.recipient_phone || '');
  const resolvedShipNote = String(r.shipping_note || sellerVarMeta.shipping_note || '');
  const resolvedVariantName = String(r.variant_name || sellerVarMeta.variant_name || '');
  const subtotalNum = isSeller
    ? Math.max(0, Number(r.subtotal_amount || 0) - sellerShipFee)
    : Number(r.subtotal_amount ?? amountNum) || 0;
  const discountNum = Number(r.discount_amount || 0);
  const shippingCarrierVal = r.shipping_carrier ? String(r.shipping_carrier) : null;
  const trackingCodeVal = r.tracking_code ? String(r.tracking_code) : null;

  return {
    // Legacy public contract fields (preserved 100%)
    id: String(r.id),
    orderCode: String(r.order_code || r.id),
    memberId: String(r.member_id || ''),
    buyerName: String(r.buyer_name || r.buyer_email || 'Khách hàng'),
    buyerEmail: String(r.buyer_email || ''),
    buyerPhone: resolvedShipPhone,
    productId: String(r.product_id || ''),
    productTitle: String(r.product_title || ''),
    productType: norm.orderType === 'PHYSICAL' ? 'physical' : 'digital',
    quantity: Number(r.quantity || 1),
    unitPrice: isSeller
      ? Math.max(0, Math.round(Number(r.unit_price || 0)) - sellerShipFee)
      : Number(r.unit_price || 0),
    subtotalAmount: subtotalNum,
    shippingFee: resolvedShipFee,
    discountAmount: discountNum,
    amount: amountNum,
    totalAmount: amountNum,
    voucherCode: r.voucher_code ? String(r.voucher_code) : null,
    paymentMethod: specificMethod,
    paymentStatus: norm.paymentStatus,
    shippingStatus: norm.shippingStatus,
    shippingCarrier: shippingCarrierVal,
    trackingCode: trackingCodeVal,
    status: norm.status,
    createdAt: String(r.created_at || ''),

    // Extended unified Admin UI & diagnostics fields
    rawStatus: norm.rawStatus,
    orderSource: isSeller ? ('MARKETPLACE' as const) : ('PLATFORM' as const),
    parentOrderCode: r.parent_order_code ? String(r.parent_order_code) : undefined,
    paymentMethodGroup: methodGroup,
    payment_method: specificMethod,
    payment_status: norm.paymentStatus,
    orderType: norm.orderType,
    pendingManualCode: Number(r.pending_manual_code || 0) === 1,
    hasDeliveredCodes: Number(r.has_delivered_codes || 0) === 1,
    deliveredCodes: [] as string[],
    expires_at: r.expires_at || null,
    paid_at: r.paid_at || null,
    sepay_transaction_id: r.sepay_transaction_id || null,
    shippingName: resolvedShipName,
    shippingPhone: resolvedShipPhone,
    shippingAddress: String(r.shipping_address || ''),
    shippingNote: resolvedShipNote,
    carrier: shippingCarrierVal || '',
    carrierName: shippingCarrierVal || '',
    voucherDiscount: discountNum,
    variantName: resolvedVariantName,
  };
}

/**
 * GET /api/admin/orders (P1 + P2 Unified D1-Paginated Admin Orders API)
 * - Filtering, deduplication, deterministic sorting (`ORDER BY sort_ts DESC, id DESC`),
 *   minimal projection (omits heavy `delivered_codes` blobs), pagination (`LIMIT/OFFSET`),
 *   and full-filter KPI aggregation ALL execute directly in D1 SQL.
 * - Preserves full backward-compatible public fields (`paymentStatus`, `shippingStatus`,
 *   `shippingCarrier`, `totalAmount`, exact `paymentMethod`) and exact `?paymentMethod=` filtering,
 *   plus explicit `?paymentGroup=VIETQR|WALLET` for grouped Admin UI filtering.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Unauthorized: Yêu cầu quyền ORDERS_FULL, STORE_FULL hoặc ADMIN_FULL.',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '25', 10) || 25));
    const sourceFilter = (url.searchParams.get('source') || 'ALL').toUpperCase().trim();
    const statusFilter = (url.searchParams.get('status') || 'ALL').toUpperCase().trim();
    const specificMethodFilter = (url.searchParams.get('paymentMethod') || url.searchParams.get('method') || 'ALL')
      .trim()
      .toLowerCase();
    const paymentGroupFilter = (url.searchParams.get('paymentGroup') || 'ALL').toUpperCase().trim();
    const typeFilter = (url.searchParams.get('orderType') || url.searchParams.get('type') || 'ALL').toUpperCase().trim();
    const search = (url.searchParams.get('q') || url.searchParams.get('search') || '').trim().toLowerCase();

    const includePlatform = sourceFilter === 'ALL' || sourceFilter === 'PLATFORM';
    const includeSeller = sourceFilter === 'ALL' || sourceFilter === 'MARKETPLACE' || sourceFilter === 'SELLER';

    const caps = await inspectOrderSchemaCaps(env.DB);
    if (includePlatform && !caps.tables.has('orders')) {
      throw new Error('Table orders is missing in target database.');
    }
    if (includeSeller && !caps.tables.has('seller_orders')) {
      throw new Error('Table seller_orders is missing in target database.');
    }

    const unionBranches: string[] = [];
    if (includePlatform) {
      unionBranches.push(buildPlatformProjectionSql(caps));
    }
    if (includeSeller) {
      unionBranches.push(buildSellerProjectionSql(caps, includePlatform));
    }
    if (unionBranches.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          timestamp: new Date().toISOString(),
          page: 1,
          limit,
          total: 0,
          totalPages: 1,
          sources: { platformTotal: 0, sellerTotal: 0 },
          summary: {
            scope: 'ALL_MATCHING_FILTER',
            total: 0,
            totalRevenue: 0,
            physicalCount: 0,
            shippingCount: 0,
            pendingCount: 0,
            completedCount: 0,
            deliveredCount: 0,
            refundedCount: 0,
            failedCount: 0,
            unknownCount: 0,
          },
          orders: [],
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const whereClauses: string[] = [];
    const filterBinds: any[] = [];

    if (statusFilter !== 'ALL' && statusFilter !== '') {
      if (statusFilter === 'PENDING') {
        whereClauses.push("(norm_status = 'PENDING' OR raw_payment_status = 'PENDING_PAYMENT')");
      } else {
        whereClauses.push('norm_status = ?');
        filterBinds.push(statusFilter);
      }
    }

    // Specific paymentMethod filter preserves legacy exact-match contract (e.g. momo_direct, qr_sepay, core, wallet, vietqr)
    if (specificMethodFilter !== 'all' && specificMethodFilter !== '') {
      whereClauses.push('LOWER(payment_method_norm) = ?');
      filterBinds.push(specificMethodFilter);
    }

    // Explicit paymentGroup filter for grouped UI views (VIETQR vs WALLET)
    if (paymentGroupFilter === 'VIETQR' || paymentGroupFilter === 'WALLET') {
      whereClauses.push('payment_group_norm = ?');
      filterBinds.push(paymentGroupFilter);
    }

    if (typeFilter === 'PHYSICAL' || typeFilter === 'DIGITAL') {
      whereClauses.push('order_type_norm = ?');
      filterBinds.push(typeFilter);
    }

    if (search) {
      const wild = `%${search}%`;
      whereClauses.push(
        `(LOWER(id) LIKE ? OR LOWER(order_code) LIKE ? OR LOWER(COALESCE(parent_order_code, '')) LIKE ? OR LOWER(buyer_name) LIKE ? OR LOWER(buyer_email) LIKE ? OR LOWER(buyer_phone) LIKE ? OR LOWER(shipping_name) LIKE ? OR LOWER(shipping_address) LIKE ? OR LOWER(product_title) LIKE ? OR LOWER(tracking_code) LIKE ?)`
      );
      filterBinds.push(wild, wild, wild, wild, wild, wild, wild, wild, wild, wild);
    }

    const filterWhereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const cteSql = `
      WITH unified_orders AS (
        ${unionBranches.join('\nUNION ALL\n')}
      ),
      filtered_orders AS (
        SELECT * FROM unified_orders
        ${filterWhereSql}
      )
    `;

    // Query 1: Full-filter count + KPI summary (runs in D1 SQL, invariant across pages)
    const aggSql = `
      ${cteSql}
      SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN order_source = 'PLATFORM' THEN 1 ELSE 0 END), 0) AS platform_total,
        COALESCE(SUM(CASE WHEN order_source = 'MARKETPLACE' THEN 1 ELSE 0 END), 0) AS seller_total,
        COALESCE(SUM(CASE WHEN norm_status IN ('COMPLETED', 'DELIVERED') THEN amount ELSE 0 END), 0) AS total_revenue,
        COALESCE(SUM(CASE WHEN order_type_norm = 'PHYSICAL' THEN 1 ELSE 0 END), 0) AS physical_count,
        COALESCE(SUM(CASE WHEN norm_status = 'SHIPPING' THEN 1 ELSE 0 END), 0) AS shipping_count,
        COALESCE(SUM(CASE WHEN norm_status IN ('PENDING', 'PROCESSING', 'SHIPPING') THEN 1 ELSE 0 END), 0) AS pending_count,
        COALESCE(SUM(CASE WHEN norm_status IN ('COMPLETED', 'DELIVERED') THEN 1 ELSE 0 END), 0) AS completed_count,
        COALESCE(SUM(CASE WHEN norm_status = 'DELIVERED' THEN 1 ELSE 0 END), 0) AS delivered_count,
        COALESCE(SUM(CASE WHEN norm_status = 'REFUNDED' THEN 1 ELSE 0 END), 0) AS refunded_count,
        COALESCE(SUM(CASE WHEN norm_status = 'FAILED' THEN 1 ELSE 0 END), 0) AS failed_count,
        COALESCE(SUM(CASE WHEN norm_status = 'UNKNOWN' THEN 1 ELSE 0 END), 0) AS unknown_count
      FROM filtered_orders
    `;

    const aggRow = await env.DB.prepare(aggSql).bind(...filterBinds).first<any>();
    const total = Number(aggRow?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;

    // Query 2: Deterministic paginated data slice (Worker receives ONLY <= limit rows)
    const pageSql = `
      ${cteSql}
      SELECT *
      FROM filtered_orders
      ORDER BY sort_ts DESC, id DESC
      LIMIT ? OFFSET ?
    `;
    const pageRes =
      total > 0
        ? await env.DB.prepare(pageSql).bind(...filterBinds, limit, offset).all<any>()
        : { results: [] as any[], meta: { rows_read: 0 } };

    const pagedOrders = (pageRes?.results || []).map(formatProjectedOrderRow);

    return new Response(
      JSON.stringify({
        success: true,
        timestamp: new Date().toISOString(),
        page: safePage,
        limit,
        total,
        totalPages,
        sources: {
          platformTotal: Number(aggRow?.platform_total || 0),
          sellerTotal: Number(aggRow?.seller_total || 0),
        },
        summary: {
          scope: 'ALL_MATCHING_FILTER' as const,
          total,
          totalRevenue: Number(aggRow?.total_revenue || 0),
          physicalCount: Number(aggRow?.physical_count || 0),
          shippingCount: Number(aggRow?.shipping_count || 0),
          pendingCount: Number(aggRow?.pending_count || 0),
          completedCount: Number(aggRow?.completed_count || 0),
          deliveredCount: Number(aggRow?.delivered_count || 0),
          refundedCount: Number(aggRow?.refunded_count || 0),
          failedCount: Number(aggRow?.failed_count || 0),
          unknownCount: Number(aggRow?.unknown_count || 0),
        },
        paginationMeta: {
          engine: 'D1_SQL_CTE',
          sortOrder: 'created_at DESC, id DESC',
          rowsReturnedToWorker: pagedOrders.length,
          pageQueryRowsRead: typeof (pageRes as any)?.meta?.rows_read === 'number' ? (pageRes as any).meta.rows_read : null,
        },
        orders: pagedOrders,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[GET /api/admin/orders Error]', err);
    return new Response(
      JSON.stringify({
        success: false,
        code: 'ORDERS_QUERY_FAILED',
        error: 'Lỗi máy chủ khi lấy danh sách đơn hàng: ' + (err?.message || String(err)),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
