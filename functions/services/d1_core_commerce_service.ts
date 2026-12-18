/**
 * D1 First-Purchase Offers, Core Commerce, Giveaways, Escalating Pricing, QR Orders & Expiration Service
 * Extracted from functions/services/d1_service.ts (Wave 2 — Phase 10A Strangler-Facade).
 * Re-exported 100% through d1_service.ts to preserve all existing caller imports.
 */
import { recordEscrowHold } from './escrow_service';
import { bumpCatalogEpoch } from './cache_service';
import { revertExpiredBountyOrders } from './buyer_bounty_service';
import { releasePlatformVoucherAtomic, releaseSellerVoucherRedemptionsByOrder } from './voucher_helper';
import { ensureMarketplaceSchema, ensureSchemaUpgrades } from './d1_service';
import {
  ensureOrdersSchema,
} from './d1_settings_and_sync_service';
import { secureRandomFloat } from './secure_random';

export interface D1PurchaseParams {
  orderId: string;
  txId: string;
  userId: string;
  productId: string;
  productSku?: string;
  productTitle: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  idempotencyKey?: string;
  nowIso?: string;
  originalPrice?: number;
  pricePaid?: number;
  discountType?: string | null;
  discountAmount?: number;
  priceRule?: 'escalating' | 'first_purchase' | 'normal' | string | null;
  isPhysical?: boolean;
  productType?: 'physical' | 'digital';
  subtotalAmount?: number;
  shippingFee?: number;
  shippingCarrier?: string | null;
  shippingName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingNotes?: string | null;
  variantId?: string | null;
  voucherCode?: string | null;
}

export interface D1PurchaseResult {
  success: boolean;
  order?: any;
  deliveredCodes?: string[];
  soldCodeIds?: string[];
  newBalance?: number;
  error?: string;
  code?: 'INSUFFICIENT_BALANCE' | 'OUT_OF_STOCK' | 'FIRST_PURCHASE_ALREADY_USED' | 'DB_ERROR' | 'IDEMPOTENT_REPLAY';
  isIdempotentReplay?: boolean;
}

export interface FirstPurchaseConfig {
  enabled: boolean;
  offer_price: number;
  max_original_price: number | null;
  excluded_products: string[];
  excluded_product_ids?: string[];
  require_verified_email: boolean;
  updated_at?: string;
  updated_by?: string;
}

export const DEFAULT_FIRST_PURCHASE_CONFIG: FirstPurchaseConfig = {
  enabled: true,
  offer_price: 2000,
  max_original_price: 30000,
  excluded_products: ['sp_1793943215070_fxm', 'BO CODE'],
  excluded_product_ids: ['sp_1793943215070_fxm', 'BO CODE'],
  require_verified_email: false, // Default OFF per platform owner decision
  updated_at: new Date().toISOString(),
  updated_by: 'admin',
};

export async function getFirstPurchaseConfigD1(db: D1Database): Promise<FirstPurchaseConfig> {
  try {
    const row = await db.prepare("SELECT value FROM system_settings WHERE key = 'wcg_first_purchase_config_v1' LIMIT 1").first<any>();
    if (row && row.value) {
      const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
      const excludedList = Array.isArray(parsed.excluded_products)
        ? parsed.excluded_products
        : Array.isArray(parsed.excluded_product_ids)
        ? parsed.excluded_product_ids
        : ['sp_1793943215070_fxm', 'BO CODE'];
      return {
        enabled: Boolean(parsed.enabled),
        offer_price: typeof parsed.offer_price === 'number' && parsed.offer_price > 0 ? parsed.offer_price : 2000,
        max_original_price: typeof parsed.max_original_price === 'number' ? parsed.max_original_price : null,
        excluded_products: excludedList,
        excluded_product_ids: excludedList,
        require_verified_email: Boolean(parsed.require_verified_email), // Standard boolean, defaults to false if unset
        updated_at: parsed.updated_at || new Date().toISOString(),
        updated_by: parsed.updated_by || 'admin',
      };
    }
  } catch (e) {
    console.warn('[getFirstPurchaseConfigD1 error]', e);
  }
  return DEFAULT_FIRST_PURCHASE_CONFIG;
}

export function isProductExcludedFromFirstPurchase(
  product: { id?: string; title?: string; sku?: string; first_purchase_enabled?: any } | null | undefined,
  excludedList: string[]
): boolean {
  if (!product) return false;

  // Package-level source of truth: if product specifies first_purchase_enabled
  if (product.first_purchase_enabled !== undefined && product.first_purchase_enabled !== null) {
    const isExplicitlyDisabled =
      product.first_purchase_enabled === 0 ||
      product.first_purchase_enabled === false ||
      String(product.first_purchase_enabled) === '0' ||
      String(product.first_purchase_enabled) === 'false';
    return isExplicitlyDisabled;
  }

  // Utilities (id starting with ut_ or utility): excluded by default unless explicitly enabled
  if (product.id && product.id.startsWith('ut_')) {
    return true;
  }

  // Defensive guard: if excludedList is not an array or empty -> treat as not excluded (never throw)
  if (!excludedList || !Array.isArray(excludedList) || excludedList.length === 0) return false;
  const foldAscii = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0110/g, 'D').replace(/\u0111/g, 'd').trim().toLowerCase();
  const prodId = (product.id || '').trim().toLowerCase();
  const prodSku = (product.sku || '').trim().toLowerCase();
  const prodTitle = foldAscii(product.title || '');

  return excludedList.some((item) => {
    if (typeof item !== 'string') return false;
    const clean = foldAscii(item);
    if (!clean) return false;
    if (prodId === clean || prodSku === clean) return true;
    if (prodTitle === clean || prodTitle.includes(clean)) return true;
    return false;
  });
}

/**
 * Returns resolved first-purchase promotional details for a specific product (SSOT)
 */
export function getProductFirstPurchaseOffer(
  product: any,
  campaignConfig: FirstPurchaseConfig
): {
  enabled: boolean;
  offer_price: number;
  max_original_price: number | null;
} {
  if (!campaignConfig || !campaignConfig.enabled) {
    return {
      enabled: false,
      offer_price: campaignConfig?.offer_price || 2000,
      max_original_price: campaignConfig?.max_original_price ?? 30000,
    };
  }

  // If Escalating Pricing is enabled: strictly never stack with first-purchase promo
  const saleMode = String(product?.sale_mode || '').toLowerCase();
  if (saleMode === 'escalating') {
    return {
      enabled: false,
      offer_price: campaignConfig.offer_price,
      max_original_price: campaignConfig.max_original_price,
    };
  }

  // Per-package enable/disable override
  const isExcluded = isProductExcludedFromFirstPurchase(product, campaignConfig.excluded_products);
  if (isExcluded) {
    return {
      enabled: false,
      offer_price: campaignConfig.offer_price,
      max_original_price: campaignConfig.max_original_price,
    };
  }

  // Package-specific promo price (null/empty = inherit global)
  const rawPrice = product?.first_purchase_price;
  const parsedPrice = typeof rawPrice === 'number' ? rawPrice : (rawPrice ? Number(rawPrice) : NaN);
  const offerPrice = (!isNaN(parsedPrice) && parsedPrice > 0)
    ? Math.floor(parsedPrice)
    : campaignConfig.offer_price;

  // Package-specific max original price cap (null/empty = inherit global)
  const rawMax = product?.first_purchase_max_price;
  const parsedMax = typeof rawMax === 'number' ? rawMax : (rawMax !== null && rawMax !== undefined && rawMax !== '' ? Number(rawMax) : NaN);
  const maxOriginalPrice = (!isNaN(parsedMax) && parsedMax > 0)
    ? Math.floor(parsedMax)
    : campaignConfig.max_original_price;

  return {
    enabled: true,
    offer_price: offerPrice,
    max_original_price: maxOriginalPrice,
  };
}

export function isMemberEmailVerified(member: any): boolean {
  if (!member) return false;
  if (member.role === 'ADMIN' || member.role === 'SUPER_ADMIN') return true;
  if (member.email_verified === 1 || member.email_verified === true) return true;
  if (member.is_verified === 1 || member.is_verified === true) return true;
  if (member.email_verified_at) return true;
  return false;
}

export interface D1SepayDepositParams {
  transactionId: number | string;
  gateway: string;
  accountNumber: string;
  amount: number;
  content: string;
  memberId: string;
}

export interface D1ClaimGiveawayParams {
  claimId: string;
  giveawayId: string;
  memberId: string;
  clientIp: string;
  maxPerUser?: number;
  maxPerIp?: number;
  cooldownMinutes?: number;
  globalCooldownSeconds?: number;
  claimerDisplayName?: string;
  nowIso?: string;
}


/**
 * Execute atomic purchase batch in Cloudflare D1
 * Simplified using SQLite UPDATE ... RETURNING (Eliminating auxiliary validation tables)
 * Counter Cache: Direct atomic decrement on store_products.stock_quantity
 */
export async function purchaseOrderD1(db: D1Database, params: D1PurchaseParams): Promise<D1PurchaseResult> {
  const {
    orderId,
    txId,
    userId,
    productId,
    productSku,
    productTitle,
    quantity,
    unitPrice,
    totalAmount,
    idempotencyKey,
    originalPrice,
    pricePaid,
    discountType,
    discountAmount,
  } = params;
  const pSku = (productSku || productId).trim();
  const nowIso = params.nowIso || new Date().toISOString();
  const isPhysical = Boolean(params.isPhysical || params.productType === 'physical');
  const resolvedProductType = isPhysical ? 'physical' : 'digital';
  const resolvedSubtotal = params.subtotalAmount ?? originalPrice ?? totalAmount;
  const resolvedShipFee = isPhysical ? Math.max(0, Math.round(Number(params.shippingFee || 0))) : 0;
  const resolvedCustomerName = String(params.shippingName || '').trim();
  const resolvedCustomerPhone = String(params.shippingPhone || '').trim();
  const resolvedAddress = isPhysical ? String(params.shippingAddress || '').trim() : null;
  const resolvedShipNotes = isPhysical ? String(params.shippingNotes || '').trim() || null : null;
  const resolvedCarrier = isPhysical ? String(params.shippingCarrier || 'GHTK').trim() : null;

  try {
    await ensureSchemaUpgrades(db);

    // 1. Guard Statement: Force SQLite to abort the entire batch if balance is insufficient OR stock is insufficient OR first-purchase promo already claimed
    const stmtGuard = isPhysical
      ? db.prepare(`
          INSERT INTO order_purchase_guards (order_id, balance_ok, stock_ok)
          VALUES (
            ?,
            (SELECT CASE 
              WHEN balance < ? THEN NULL
              WHEN ? = 'first_purchase' AND (
                SELECT COUNT(*) FROM orders 
                WHERE (member_id = ? OR buyer_email = (SELECT email FROM members WHERE id = ?)) 
                  AND product_id = ? AND status IN ('COMPLETED', 'PROCESSING', 'SHIPPING', 'DELIVERED')
                  AND created_at > (
                    SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z') 
                    FROM first_purchase_resets 
                    WHERE (member_id = ? OR member_id = (SELECT email FROM members WHERE id = ?)) AND product_id = ?
                  )
              ) > 0 THEN NULL
              ELSE 1 
            END FROM members WHERE id = ?),
            (SELECT CASE WHEN COALESCE(
              (SELECT stock_quantity FROM store_products WHERE id = ?),
              (SELECT stock_quantity FROM products WHERE id = ?),
              0
            ) >= ? THEN 1 ELSE NULL END)
          );
        `).bind(
          orderId,
          totalAmount,
          discountType || '',
          userId,
          userId,
          productId,
          userId,
          userId,
          productId,
          userId,
          productId,
          productId,
          quantity
        )
      : db.prepare(`
          INSERT INTO order_purchase_guards (order_id, balance_ok, stock_ok)
          VALUES (
            ?,
            (SELECT CASE 
              WHEN balance < ? THEN NULL
              WHEN ? = 'first_purchase' AND (
                SELECT COUNT(*) FROM orders 
                WHERE (member_id = ? OR buyer_email = (SELECT email FROM members WHERE id = ?)) 
                  AND product_id = ? AND status = 'COMPLETED' 
                  AND created_at > (
                    SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z') 
                    FROM first_purchase_resets 
                    WHERE (member_id = ? OR member_id = (SELECT email FROM members WHERE id = ?)) AND product_id = ?
                  )
              ) > 0 THEN NULL
              ELSE 1 
            END FROM members WHERE id = ?),
            (SELECT CASE WHEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = ? OR product_id = ?) AND status = 'AVAILABLE') >= ? THEN 1 ELSE NULL END)
          );
        `).bind(
          orderId,
          totalAmount,
          discountType || '',
          userId,
          userId,
          productId,
          userId,
          userId,
          productId,
          userId,
          productId,
          pSku,
          quantity
        );

    // 2. Deduct wallet balance
    const stmtDeduct = db.prepare(`
      UPDATE members
      SET balance = balance - ?,
          total_spent = total_spent + ?
      WHERE id = ?;
    `).bind(totalAmount, totalAmount, userId);

    // 3. Claim available codes from inventory for order_id
    const stmtClaimCodes = db.prepare(`
      UPDATE inventory_codes
      SET status = 'SOLD',
          order_id = ?,
          sold_at = ?
      WHERE id IN (
        SELECT id FROM inventory_codes
        WHERE (product_id = ? OR product_id = ?) AND status = 'AVAILABLE'
        ORDER BY created_at ASC, id ASC
        LIMIT ?
      );
    `).bind(orderId, nowIso, productId, pSku, quantity);

    // 4. Recalculate exact stock_quantity and sold_count directly from COUNT(inventory_codes)
    const stmtUpdateStock = db.prepare(`
      UPDATE store_products
      SET stock_quantity = CASE 
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = store_products.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = store_products.id OR product_id = ?) AND status = 'AVAILABLE')
        ELSE MAX(0, stock_quantity - ?)
      END,
      sold_count = CASE
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = store_products.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = store_products.id OR product_id = ?) AND status = 'SOLD')
        ELSE (sold_count + ?)
      END
      WHERE id = ?;
    `).bind(pSku, pSku, quantity, pSku, pSku, quantity, productId);

    const stmtUpdateUtil = db.prepare(`
      UPDATE utilities
      SET stock_quantity = CASE 
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = utilities.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = utilities.id OR product_id = ?) AND status = 'AVAILABLE')
        ELSE MAX(0, stock_quantity - ?)
      END,
      sold_count = CASE
        WHEN (SELECT COUNT(*) FROM inventory_codes WHERE product_id = utilities.id OR product_id = ?) > 0
        THEN (SELECT COUNT(*) FROM inventory_codes WHERE (product_id = utilities.id OR product_id = ?) AND status = 'SOLD')
        ELSE (sold_count + ?)
      END
      WHERE id = ?;
    `).bind(pSku, pSku, quantity, pSku, pSku, quantity, productId);

    // 5. Insert Order record with promo/discount/pricing rules & 168-hour escrow hold
    const holdUntilIso = new Date(Date.now() + 168 * 3600 * 1000).toISOString();
    const priceRuleValue = params.priceRule || (discountType ? 'first_purchase' : null);
    const initialOrderStatus = isPhysical ? 'PROCESSING' : 'HOLDING';
    const initialShippingStatus = isPhysical ? 'PENDING' : 'DELIVERED';
    const stmtUpdateProducts = db.prepare(`
      UPDATE products
      SET stock_quantity = MAX(0, stock_quantity - ?)
      WHERE id = ?;
    `).bind(quantity, productId);
    const stmtOrder = db.prepare(`
      INSERT INTO orders (
        id, order_code, user_id, member_id, buyer_email, customer_email,
        customer_name, customer_phone, product_id, variant_id, product_title, product_type, quantity,
        unit_price, subtotal_amount, shipping_fee, total_amount,
        payment_method, payment_status, shipping_status, shipping_carrier, tracking_code,
        shipping_address, shipping_notes, voucher_code,
        status, escrow_status, hold_until, seller_id, balance_before, balance_after,
        delivered_codes, delivered_codes_json, idempotency_key, paid_at, created_at, updated_at,
        original_price, price_paid, discount_type, discount_amount, price_rule
      )
      SELECT
        ?,
        ?,
        m.id,
        m.id,
        m.email,
        m.email,
        COALESCE(NULLIF(?, ''), NULLIF(m.display_name, ''), NULLIF(m.username, ''), 'Customer'),
        COALESCE(NULLIF(?, ''), NULLIF(m.phone, ''), '0000000000'),
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        'wallet',
        'PAID',
        ?,
        ?,
        NULL,
        ?,
        ?,
        ?,
        ?,
        'HOLDING',
        ?,
        'seller_universal_mall',
        m.balance + ?,
        m.balance,
        CASE WHEN ? = 1 THEN '[]' ELSE (SELECT COALESCE(json_group_array(code_content), '[]') FROM inventory_codes WHERE order_id = ?) END,
        CASE WHEN ? = 1 THEN '[]' ELSE (SELECT COALESCE(json_group_array(code_content), '[]') FROM inventory_codes WHERE order_id = ?) END,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?
      FROM members m
      WHERE m.id = ?;
    `).bind(
      orderId,
      orderId,
      resolvedCustomerName,
      resolvedCustomerPhone,
      productId,
      params.variantId || null,
      productTitle,
      resolvedProductType,
      quantity,
      unitPrice,
      resolvedSubtotal,
      resolvedShipFee,
      totalAmount,
      initialShippingStatus,
      resolvedCarrier,
      resolvedAddress,
      resolvedShipNotes,
      params.voucherCode || null,
      initialOrderStatus,
      holdUntilIso,
      totalAmount,
      isPhysical ? 1 : 0,
      orderId,
      isPhysical ? 1 : 0,
      orderId,
      idempotencyKey || null,
      nowIso,
      nowIso,
      nowIso,
      originalPrice ?? totalAmount,
      pricePaid ?? totalAmount,
      discountType ?? null,
      discountAmount ?? 0,
      priceRuleValue,
      userId
    );

    // 6. Insert Wallet Transaction (with exact order_id and UTC ISO timestamp for monotonic sorting)
    const stmtWalletTx = db.prepare(`
      INSERT INTO wallet_transactions (
        id, member_id, member_email, type, amount,
        balance_before, balance_after, description, status, order_id, created_at
      )
      SELECT
        ?,
        m.id,
        m.email,
        'ORDER_PAYMENT',
        -?,
        m.balance + ?,
        m.balance,
        'Payment for order ' || ? || ' (' || ? || ')',
        'COMPLETED',
        ?,
        ?
      FROM members m
      WHERE m.id = ?;
    `).bind(txId, totalAmount, totalAmount, orderId, productTitle, orderId, nowIso, userId);

    // EXECUTE 100% ATOMICALLY IN A SINGLE DB.BATCH (code assignment + order insert + wallet deduction):
    if (isPhysical) {
      await db.batch([stmtGuard, stmtDeduct, stmtUpdateStock, stmtUpdateProducts, stmtOrder, stmtWalletTx]);
    } else {
      await db.batch([stmtGuard, stmtDeduct, stmtClaimCodes, stmtUpdateStock, stmtUpdateUtil, stmtOrder, stmtWalletTx]);
    }

    // Platform 168h escrow protection: record HOLD entry in seller_ledger
    await recordEscrowHold(db, {
      orderId,
      sellerId: 'seller_universal_mall',
      amountCore: totalAmount,
      actor: userId,
      reason: `Platform 168h escrow hold for order ${orderId}`,
    }).catch((e) => console.warn('[Escrow hold order error]', e));

    // Reload newly created order (delivered_codes already populated atomically in batch)
    const orderRes: any = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();

    let deliveredCodes: string[] = [];
    try {
      deliveredCodes = JSON.parse(orderRes?.delivered_codes || '[]');
    } catch {}

    // Safe fallback: if delivered_codes is empty, read directly from inventory_codes by order_id
    if (!deliveredCodes || deliveredCodes.length === 0) {
      const deliveredCodesRes = await db.prepare(`
        SELECT code_content FROM inventory_codes
        WHERE order_id = ?
        ORDER BY id ASC
      `).bind(orderId).all<any>();
      deliveredCodes = (deliveredCodesRes.results || []).map((r: any) => r.code_content);
    }

    // Read post-transaction wallet balance directly from atomically updated members table
    const updatedMember = await db.prepare('SELECT balance, total_spent FROM members WHERE id = ?').bind(userId).first<any>();
    const finalNewBalance = updatedMember && typeof updatedMember.balance === 'number'
      ? Number(updatedMember.balance)
      : undefined;

    return {
      success: true,
      order: orderRes,
      deliveredCodes,
      newBalance: finalNewBalance,
      soldCodeIds: [],
    };
  } catch (err: any) {
    const msg = err?.message || String(err);

    if (msg.includes('order_purchase_guards.balance_ok') || msg.includes('balance >= 0') || msg.includes('SQLITE_CONSTRAINT_CHECK')) {
      if (params.discountType === 'first_purchase') {
        const mRow = await db.prepare('SELECT balance FROM members WHERE id = ?').bind(userId).first<any>();
        if (mRow && Number(mRow.balance) >= totalAmount) {
          return {
            success: false,
            code: 'FIRST_PURCHASE_ALREADY_USED',
            error: 'The first-purchase promotion for this package has already been used (limit 1 order). Please purchase at the regular price.',
          };
        }
      }
      return {
        success: false,
        error: 'Insufficient wallet balance to complete this transaction.',
        code: 'INSUFFICIENT_BALANCE',
      };
    }
    if (msg.includes('order_purchase_guards.stock_ok')) {
      return {
        success: false,
        error: 'This product does not have enough available codes in stock.',
        code: 'OUT_OF_STOCK',
      };
    }

    if (
      msg.includes('UNIQUE constraint failed') &&
      (msg.includes('idempotency_key') || msg.includes('idx_orders_member_idempotency'))
    ) {
      if (idempotencyKey) {
        const existingOrder = await db.prepare(
          'SELECT * FROM orders WHERE member_id = ? AND idempotency_key = ? LIMIT 1'
        ).bind(userId, idempotencyKey).first<any>();

        if (existingOrder) {
          let deliveredCodes: string[] = [];
          try {
            deliveredCodes = JSON.parse(existingOrder.delivered_codes || '[]');
          } catch {}

          if (!deliveredCodes || deliveredCodes.length === 0) {
            const codeRows = await db.prepare(
              'SELECT code_content FROM inventory_codes WHERE order_id = ? ORDER BY id ASC'
            ).bind(existingOrder.id).all<any>();
            deliveredCodes = (codeRows.results || []).map((r: any) => r.code_content);
          }

          return {
            success: true,
            order: existingOrder,
            deliveredCodes,
            isIdempotentReplay: true,
            code: 'IDEMPOTENT_REPLAY',
          };
        }
      }
    }

    return {
      success: false,
      error: 'Error executing purchase transaction in D1: ' + msg,
      code: 'DB_ERROR',
    };
  }
}

export interface DriftAuditItem {
  productId: string;
  title: string;
  currentStock: number;
  actualAvailableStock: number;
  stockDelta: number;
  currentSold: number;
  actualSoldCount: number;
  soldDelta: number;
  hasDrift: boolean;
  status: 'IN_SYNC' | 'DRIFT_DETECTED' | 'REBALANCED';
}

export interface DriftAuditResult {
  success: boolean;
  auditedAt: string;
  autoFixed: boolean;
  totalProducts: number;
  driftDetectedCount: number;
  items: DriftAuditItem[];
  summary: string;
}

/**
 * Synchronizes stock_quantity & sold_count counter cache on store_products from inventory_codes
 */
export async function syncProductStockCounter(db: D1Database, productId?: string): Promise<void> {
  try {
    await ensureSchemaUpgrades(db);
    if (productId) {
      await db.prepare(`
        UPDATE store_products
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = store_products.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = store_products.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'SOLD'
        )
        WHERE id = ?;
      `).bind(productId, productId, productId).run().catch(() => {});

      await db.prepare(`
        UPDATE utilities
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = utilities.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE (inventory_codes.product_id = utilities.id OR inventory_codes.product_id = ?) AND inventory_codes.status = 'SOLD'
        )
        WHERE id = ?;
      `).bind(productId, productId, productId).run().catch(() => {});
    } else {
      await db.prepare(`
        UPDATE store_products
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = store_products.id AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = store_products.id AND inventory_codes.status = 'SOLD'
        );
      `).run().catch(() => {});

      await db.prepare(`
        UPDATE utilities
        SET stock_quantity = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = utilities.id AND inventory_codes.status = 'AVAILABLE'
        ),
        sold_count = (
          SELECT COUNT(*) FROM inventory_codes
          WHERE inventory_codes.product_id = utilities.id AND inventory_codes.status = 'SOLD'
        );
      `).run().catch(() => {});
    }
  } catch (err: any) {
    console.warn('[syncProductStockCounter Error]:', err?.message);
  }
}

/**
 * Counter Cache Audit & Drift Recovery Engine
 * Reconciles store_products stock_quantity & sold_count against live counts in inventory_codes
 */
export async function auditAndRebalanceStockCounters(
  db: D1Database,
  autoFix: boolean = false
): Promise<DriftAuditResult> {
  await ensureSchemaUpgrades(db);
  const auditedAt = new Date().toISOString();

  try {
    // 1. Fetch product list and current counters
    const productsRes = await db.prepare(`
      SELECT id, title, stock_quantity, sold_count
      FROM store_products
      ORDER BY id ASC
    `).all<any>();
    const products = productsRes.results || [];

    // 2. Aggregate live statistics from inventory_codes
    const statsRes = await db.prepare(`
      SELECT
        product_id,
        SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as avail_count,
        SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) as sold_count
      FROM inventory_codes
      GROUP BY product_id
    `).all<any>();

    const statsMap = new Map<string, { avail: number; sold: number }>();
    for (const r of (statsRes.results || [])) {
      if (r && r.product_id) {
        statsMap.set(r.product_id, {
          avail: Number(r.avail_count) || 0,
          sold: Number(r.sold_count) || 0,
        });
      }
    }

    const items: DriftAuditItem[] = [];
    let driftDetectedCount = 0;
    const rebalanceStatements: D1PreparedStatement[] = [];

    for (const prod of products) {
      const pId = prod.id;
      const title = prod.title || pId;
      const currentStock = Number(prod.stock_quantity) || 0;
      const currentSold = Number(prod.sold_count) || 0;

      const realStat = statsMap.get(pId) || { avail: 0, sold: 0 };
      const actualAvailableStock = realStat.avail;
      const actualSoldCount = realStat.sold;

      const stockDelta = actualAvailableStock - currentStock;
      const soldDelta = actualSoldCount - currentSold;
      const hasDrift = (stockDelta !== 0) || (soldDelta !== 0);

      let status: 'IN_SYNC' | 'DRIFT_DETECTED' | 'REBALANCED' = 'IN_SYNC';

      if (hasDrift) {
        driftDetectedCount++;
        if (autoFix) {
          status = 'REBALANCED';
          rebalanceStatements.push(
            db.prepare(`
              UPDATE store_products
              SET stock_quantity = ?,
                  sold_count = ?
              WHERE id = ?
            `).bind(actualAvailableStock, actualSoldCount, pId)
          );
          if (pId.startsWith('ut_')) {
            rebalanceStatements.push(
              db.prepare(`
                UPDATE utilities
                SET stock_quantity = ?,
                    sold_count = ?
                WHERE id = ?
              `).bind(actualAvailableStock, actualSoldCount, pId)
            );
          }
        } else {
          status = 'DRIFT_DETECTED';
        }
      }

      items.push({
        productId: pId,
        title,
        currentStock,
        actualAvailableStock,
        stockDelta,
        currentSold,
        actualSoldCount,
        soldDelta,
        hasDrift,
        status,
      });
    }

    // 3. Execute batch update if autoFix = true and drift detected
    if (autoFix && rebalanceStatements.length > 0) {
      await db.batch(rebalanceStatements);
    }

    const summary = driftDetectedCount === 0
      ? `Audited ${products.length} products: 100% Counter Cache accurate (0 drift).`
      : autoFix
        ? `Detected Counter Cache drift on ${driftDetectedCount}/${products.length} products. AUTO-RECOVERED AND REBALANCED 100%.`
        : `Warning: Detected Counter Cache drift on ${driftDetectedCount}/${products.length} products. Run Auto-Recover mode to fix.`;

    return {
      success: true,
      auditedAt,
      autoFixed: autoFix,
      totalProducts: products.length,
      driftDetectedCount,
      items,
      summary,
    };
  } catch (err: any) {
    return {
      success: false,
      auditedAt,
      autoFixed: autoFix,
      totalProducts: 0,
      driftDetectedCount: 0,
      items: [],
      summary: 'Error during Counter Cache audit: ' + (err?.message || String(err)),
    };
  }
}

/**
 * Execute atomic SePay Deposit in Cloudflare D1
 */
export async function depositSepayD1(db: D1Database, params: D1SepayDepositParams): Promise<{ success: boolean; duplicate?: boolean; balanceAfter?: number; error?: string }> {
  const { transactionId, gateway, accountNumber, amount, content, memberId } = params;

  try {
    const stmtGuard = db.prepare(`
      SELECT CASE
        WHEN EXISTS (SELECT 1 FROM members WHERE id = ?)
        THEN 1
        ELSE json('{"bad_sepay_deposit_member_missing')
      END
    `).bind(memberId);

    const stmt1 = db.prepare(`
      INSERT INTO sepay_transactions (transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'SUCCESS')
    `).bind(transactionId, gateway, accountNumber, amount, content, memberId);

    const stmt2 = db.prepare(`
      UPDATE members
      SET balance = balance + ?
      WHERE id = ?
    `).bind(amount, memberId);

    const stmt3 = db.prepare(`
      INSERT INTO wallet_transactions (
        id, member_id, member_email, type, amount,
        balance_before, balance_after, description, status, order_id, created_at
      )
      SELECT
        ?,
        m.id,
        m.email,
        'DEPOSIT',
        ?,
        m.balance - ?,
        m.balance,
        'Automatic SePay deposit #' || ?,
        'COMPLETED',
        NULL,
        strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      FROM members m
      WHERE m.id = ?
    `).bind(`tx_dep_${transactionId}`, amount, amount, transactionId, memberId);

    await db.batch([stmtGuard, stmt1, stmt2, stmt3]);

    const memRes = await db.prepare('SELECT balance FROM members WHERE id = ?').bind(memberId).first();
    const balanceAfter = memRes ? Number((memRes as any).balance) : undefined;

    return { success: true, balanceAfter };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (
      msg.includes('UNIQUE constraint failed: sepay_transactions.transaction_id') ||
      msg.includes('SQLITE_CONSTRAINT_UNIQUE') ||
      (msg.includes('UNIQUE') && msg.includes('sepay_transactions'))
    ) {
      return { success: false, duplicate: true, error: 'This bank transfer has already been processed (Idempotent).' };
    }
    return { success: false, error: msg };
  }
}

/**
 * Execute atomic Giveaway Claim in Cloudflare D1
 */
export async function claimGiveawayD1(
  db: D1Database,
  params: D1ClaimGiveawayParams
): Promise<{ success: boolean; codeContent?: string; error?: string; errorCode?: string }> {
  const {
    claimId,
    giveawayId,
    memberId,
    clientIp,
    maxPerUser = 1,
    maxPerIp = 1,
    cooldownMinutes = 0,
    globalCooldownSeconds = 0,
    claimerDisplayName,
  } = params;
  const nowIso = params.nowIso || new Date().toISOString();
  const userCooldownSec = Math.max(0, Number(cooldownMinutes || 0) * 60);
  const globalCooldownSec = Math.max(0, Number(globalCooldownSeconds || 0));

  try {
    const batchStmts: D1PreparedStatement[] = [];
    if (userCooldownSec > 0) {
      batchStmts.push(
        db
          .prepare(`
            SELECT CASE
              WHEN NOT EXISTS (
                SELECT 1 FROM giveaway_claims
                WHERE giveaway_id = ? AND member_id = ?
                  AND (julianday(?) - julianday(claimed_at)) * 86400.0 < ?
              )
              THEN 1
              ELSE json('{"bad_user_cooldown_invariant')
            END
          `)
          .bind(giveawayId, memberId, nowIso, userCooldownSec)
      );
    }
    if (globalCooldownSec > 0) {
      batchStmts.push(
        db
          .prepare(`
            SELECT CASE
              WHEN EXISTS (
                SELECT 1 FROM giveaways
                WHERE id = ?
                  AND (
                    COALESCE(NULLIF(TRIM(last_global_claim_at), ''), '') = ''
                    OR (julianday(?) - julianday(last_global_claim_at)) * 86400.0 >= ?
                  )
              )
              THEN 1
              ELSE json('{"bad_global_cooldown_invariant')
            END
          `)
          .bind(giveawayId, nowIso, globalCooldownSec)
      );
    }

    const stmt1 = db.prepare(`
      INSERT INTO giveaway_claim_guards (claim_id, user_ok, ip_ok, stock_ok)
      VALUES (
        ?,
        (SELECT CASE WHEN COUNT(*) < ? THEN 1 ELSE NULL END FROM giveaway_claims WHERE giveaway_id = ? AND member_id = ?),
        (SELECT CASE WHEN COUNT(*) < ? THEN 1 ELSE NULL END FROM giveaway_claims WHERE giveaway_id = ? AND client_ip = ?),
        (SELECT CASE WHEN (SELECT COUNT(*) FROM giveaway_codes WHERE giveaway_id = ? AND status = 'AVAILABLE') > 0 THEN 1 ELSE NULL END)
      )
    `).bind(claimId, maxPerUser, giveawayId, memberId, maxPerIp, giveawayId, clientIp, giveawayId);

    const stmt2 = db.prepare(`
      UPDATE giveaway_codes
      SET status = 'CLAIMED',
          claim_id = ?,
          claimed_at = ?
      WHERE id = (
        SELECT id FROM giveaway_codes
        WHERE giveaway_id = ? AND status = 'AVAILABLE'
        ORDER BY rowid ASC
        LIMIT 1
      )
    `).bind(claimId, nowIso, giveawayId);

    const stmt3 = db.prepare(`
      INSERT INTO giveaway_claims (id, giveaway_id, member_id, client_ip, code_id, claimed_at)
      SELECT
        ?,
        ?,
        ?,
        ?,
        gc.id,
        ?
      FROM giveaway_codes gc
      WHERE gc.claim_id = ?
    `).bind(claimId, giveawayId, memberId, clientIp, nowIso, claimId);

    batchStmts.push(stmt1, stmt2, stmt3);

    if (globalCooldownSec > 0 || claimerDisplayName !== undefined) {
      const displayLabel = String(claimerDisplayName || '').trim() || 'Member';
      batchStmts.push(
        db
          .prepare(`
            UPDATE giveaways
            SET last_global_claim_at = ?,
                last_claimer_name = ?,
                last_real_claim_at = ?,
                is_last_claim_simulated = 0
            WHERE id = ?
              AND (
                ? <= 0
                OR COALESCE(NULLIF(TRIM(last_global_claim_at), ''), '') = ''
                OR (julianday(?) - julianday(last_global_claim_at)) * 86400.0 >= ?
              )
          `)
          .bind(nowIso, displayLabel, nowIso, giveawayId, globalCooldownSec, nowIso, globalCooldownSec)
      );
      if (globalCooldownSec > 0) {
        batchStmts.push(
          db
            .prepare(`
              SELECT CASE
                WHEN EXISTS (SELECT 1 FROM giveaways WHERE id = ? AND last_global_claim_at = ?)
                THEN 1
                ELSE json('{"bad_global_cooldown_post_invariant')
              END
            `)
            .bind(giveawayId, nowIso)
        );
      }
    }

    await db.batch(batchStmts);

    const codeRow: any = await db.prepare('SELECT code_content FROM giveaway_codes WHERE claim_id = ?').bind(claimId).first();
    if (!codeRow || !codeRow.code_content) {
      return {
        success: false,
        error: 'Giftcodes for this giveaway are exhausted or currently being claimed.',
      };
    }
    return {
      success: true,
      codeContent: codeRow.code_content,
    };
  } catch (err: any) {
    const msg = err?.message || String(err);
    if (/malformed JSON|bad_user_cooldown_invariant|bad_global_cooldown/i.test(msg)) {
      if (userCooldownSec > 0) {
        const lastClaim = await db
          .prepare('SELECT MAX(claimed_at) AS last_at FROM giveaway_claims WHERE giveaway_id = ? AND member_id = ?')
          .bind(giveawayId, memberId)
          .first<{ last_at?: string | null }>()
          .catch(() => null);
        if (lastClaim?.last_at) {
          const lastMs = Date.parse(String(lastClaim.last_at));
          const nowMs = Date.parse(nowIso);
          if (Number.isFinite(lastMs) && Number.isFinite(nowMs) && (nowMs - lastMs) / 1000 < userCooldownSec) {
            return {
              success: false,
              errorCode: 'COOLDOWN_ACTIVE',
              error: `You are currently in cooldown (${cooldownMinutes} minutes). Please come back later to claim the next code.`,
            };
          }
        }
      }
      return {
        success: false,
        errorCode: 'GLOBAL_COOLDOWN_ACTIVE',
        error: 'This giveaway is in global cooldown between claims. Please try again in a few seconds.',
      };
    }
    if (msg.includes('giveaway_claim_guards.user_ok')) {
      return { success: false, error: `You have reached the claim limit (${maxPerUser} code(s)) for this event.` };
    }
    if (msg.includes('UNIQUE constraint failed: giveaway_claims')) {
      return { success: false, error: 'This code was just claimed by another member or claim limit reached.' };
    }
    if (msg.includes('giveaway_claim_guards.ip_ok')) {
      return { success: false, error: `Your IP address has reached the claim limit (${maxPerIp} code(s)).` };
    }
    if (msg.includes('giveaway_claim_guards.stock_ok')) {
      return { success: false, error: 'Giftcodes for this giveaway are sold out.' };
    }
    return { success: false, error: 'Unable to claim giveaway gift: ' + msg };
  }
}


export interface EscalatingPriceInfo {
  productId: string;
  sale_mode: 'normal' | 'escalating';
  escalating_base_price?: number;
  base_price?: number;
  escalating_step?: number;
  step?: number;
  escalating_max_price?: number | null;
  max_price?: number | null;
  completed_count: number;
  current_calculated_price: number;
  current_price: number;
  next_step_price: number;
  next_price: number;
  is_at_max: boolean;
}

export async function getEscalatingPriceD1(db: D1Database, product: any): Promise<EscalatingPriceInfo> {
  const prodId = String(product?.id || '').trim();
  const saleMode = String(product?.sale_mode || 'normal').toLowerCase();

  if (saleMode !== 'escalating') {
    const regularPrice = Math.max(0, Number(product?.current_price) || 0);
    return {
      productId: prodId,
      sale_mode: 'normal',
      completed_count: 0,
      current_calculated_price: regularPrice,
      current_price: regularPrice,
      next_step_price: regularPrice,
      next_price: regularPrice,
      escalating_base_price: regularPrice,
      base_price: regularPrice,
      escalating_step: 0,
      step: 0,
      escalating_max_price: null,
      max_price: null,
      is_at_max: false,
    };
  }

  const basePrice = Math.max(0, Number(product.escalating_base_price) || Number(product.current_price) || 0);
  const step = Math.max(0, Number(product.escalating_step) || 0);
  const maxPrice = (product.escalating_max_price !== null && product.escalating_max_price !== undefined && product.escalating_max_price !== '')
    ? Math.max(0, Number(product.escalating_max_price))
    : null;

  // Count COMPLETED orders for this product since the last reset (fail-closed on transient D1 error)
  const countRow = await db.prepare(`
    SELECT COUNT(*) as cnt
    FROM orders
    WHERE product_id = ?
      AND UPPER(COALESCE(status, '')) IN ('PENDING', 'PENDING_PAYMENT', 'PAID', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
      AND created_at > (
        SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z')
        FROM escalating_price_resets
        WHERE product_id = ?
      )
  `).bind(prodId, prodId).first<any>();

  if (!countRow || countRow.cnt === undefined || countRow.cnt === null) {
    throw new Error('ESCALATING_PRICE_COUNT_UNAVAILABLE');
  }
  const completedCount = Number(countRow.cnt);
  if (!Number.isFinite(completedCount) || completedCount < 0) {
    throw new Error('ESCALATING_PRICE_COUNT_INVALID');
  }
  const calculatedPrice = basePrice + (completedCount * step);
  const currentPrice = (maxPrice !== null && maxPrice > 0) ? Math.min(calculatedPrice, maxPrice) : calculatedPrice;
  const nextCalcPrice = basePrice + ((completedCount + 1) * step);
  const nextPrice = (maxPrice !== null && maxPrice > 0) ? Math.min(nextCalcPrice, maxPrice) : nextCalcPrice;
  const isAtMax = maxPrice !== null && maxPrice > 0 && calculatedPrice >= maxPrice;

  return {
    productId: prodId,
    sale_mode: 'escalating',
    escalating_base_price: basePrice,
    base_price: basePrice,
    escalating_step: step,
    step: step,
    escalating_max_price: maxPrice,
    max_price: maxPrice,
    completed_count: completedCount,
    current_calculated_price: currentPrice,
    current_price: currentPrice,
    next_step_price: nextPrice,
    next_price: nextPrice,
    is_at_max: isAtMax,
  };
}

export async function resetEscalatingPriceD1(
  db: D1Database,
  params: { productId: string; adminId?: string; adminName?: string; reason?: string }
): Promise<{ success: boolean; message: string; previous_count: number; reset_at: string }> {
  const { productId, adminId, adminName, reason } = params;
  const nowIso = new Date().toISOString();

  // Count current orders prior to reset
  const countRow = await db.prepare(`
    SELECT COUNT(*) as cnt
    FROM orders
    WHERE product_id = ?
      AND status = 'COMPLETED'
      AND created_at > (
        SELECT COALESCE(MAX(reset_at), '1970-01-01T00:00:00.000Z')
        FROM escalating_price_resets
        WHERE product_id = ?
      )
  `).bind(productId, productId).first<any>().catch(() => ({ cnt: 0 }));

  const previousCount = Number(countRow?.cnt) || 0;
  const resetId = `epr_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;

  await db.prepare(`
    INSERT INTO escalating_price_resets (
      id, product_id, admin_id, admin_name, previous_count, reason, reset_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    resetId,
    productId,
    adminId || 'admin',
    adminName || 'Admin',
    previousCount,
    reason || 'Pricing tier reset by Administrator request',
    nowIso
  ).run();

  return {
    success: true,
    message: `Pricing tier reset to baseline (cleared previous milestone of ${previousCount} orders).`,
    previous_count: previousCount,
    reset_at: nowIso,
  };
}

export async function getEscalatingPurchasesHistoryD1(
  db: D1Database,
  productId: string
): Promise<{
  orders: any[];
  resets: any[];
  suspicious_alerts: any[];
  total_completed: number;
}> {
  // Fetch pricing reset history
  const resetsRes = await db.prepare(`
    SELECT * FROM escalating_price_resets
    WHERE product_id = ?
    ORDER BY reset_at DESC
    LIMIT 50
  `).bind(productId).all<any>().catch(() => ({ results: [] }));
  const resets = resetsRes.results || [];

  // Fetch COMPLETED orders for this package
  const ordersRes = await db.prepare(`
    SELECT id, member_id, buyer_email, quantity, unit_price, total_amount, price_paid, price_rule, created_at
    FROM orders
    WHERE product_id = ? AND status = 'COMPLETED'
    ORDER BY created_at DESC
    LIMIT 200
  `).bind(productId).all<any>().catch(() => ({ results: [] }));
  const orders = ordersRes.results || [];

  // Detect abuse alerts: 1 account (member_id or buyer_email) purchasing >= 3 times within 5 minutes (300s)
  const suspiciousMap: Record<string, any[]> = {};
  for (const ord of orders) {
    const key = ord.member_id || ord.buyer_email || 'unknown';
    if (!suspiciousMap[key]) suspiciousMap[key] = [];
    suspiciousMap[key].push(ord);
  }

  const suspiciousAlerts: any[] = [];
  for (const [userKey, userOrders] of Object.entries(suspiciousMap)) {
    if (userOrders.length >= 3) {
      // Sort ascending by timestamp
      const sorted = [...userOrders].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      for (let i = 0; i < sorted.length - 2; i++) {
        const t1 = new Date(sorted[i].created_at).getTime();
        const t3 = new Date(sorted[i + 2].created_at).getTime();
        if (t3 - t1 <= 5 * 60 * 1000) { // Within 5 minutes
          suspiciousAlerts.push({
            user: userKey,
            email: sorted[i].buyer_email,
            count: 3,
            time_window_minutes: 5,
            first_order_at: sorted[i].created_at,
            last_order_at: sorted[i + 2].created_at,
            warning: `Account ${userKey} purchased this package 3 times in under 5 minutes. Escalating Pricing hoarding alert.`,
          });
          break;
        }
      }
    }
  }

  return {
    orders,
    resets,
    suspicious_alerts: suspiciousAlerts,
    total_completed: orders.length,
  };
}

// ============================================================================
// DIRECT QR PAYMENT (VIETQR / SEPAY) ARCHITECTURE - EDGE D1 ENGINE
// ============================================================================

export interface CreateQrOrderParams {
  orderId?: string;
  userId: string;
  buyerEmail: string;
  productId: string;
  productTitle: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  expiryMinutes?: number;
  idempotencyKey?: string;
  originalPrice?: number;
  pricePaid?: number;
  discountType?: string;
  discountAmount?: number;
  priceRule?: string;
  customerName?: string;
  customerPhone?: string;
  voucherCode?: string;
  productType?: 'physical' | 'digital';
  shippingFee?: number;
  shippingCarrier?: string | null;
  shippingAddress?: string | null;
  shippingNotes?: string | null;
  variantId?: string | null;
}

export interface CreateQrOrderResult {
  success: boolean;
  orderId?: string;
  expiresAt?: string;
  totalAmount?: number;
  productTitle?: string;
  error?: string;
  code?: string;
}

/**
 * Creates a direct QR payment order (VietQR / SePay).
 * Automatically reserves inventory codes (status='RESERVED'), decrements temporary stock, and creates a PENDING_PAYMENT order.
 */
export async function createQrOrderD1(db: D1Database, params: CreateQrOrderParams): Promise<CreateQrOrderResult> {
  await ensureSchemaUpgrades(db);
  await ensureOrdersSchema(db);

  const {
    userId,
    buyerEmail,
    productId,
    productTitle,
    quantity = 1,
    unitPrice,
    totalAmount,
    expiryMinutes = 15,
    idempotencyKey,
    originalPrice = unitPrice,
    pricePaid = totalAmount,
    discountType = 'none',
    discountAmount = 0,
    priceRule,
  } = params;

  const qty = Math.max(1, Math.min(999, Math.floor(quantity)));

  // 1. Check Idempotency if client already submitted this request
  if (idempotencyKey) {
    const existing = await db.prepare(`
      SELECT id, status, payment_status, expires_at, total_amount, product_title 
      FROM orders 
      WHERE idempotency_key = ? AND member_id = ?
      LIMIT 1
    `).bind(idempotencyKey, userId).first<any>();

    if (existing) {
      const isExpired = existing.payment_status === 'EXPIRED' ||
        existing.status === 'CANCELLED' ||
        (existing.expires_at && new Date(existing.expires_at).getTime() <= Date.now());

      if (!isExpired) {
        return {
          success: true,
          orderId: String(existing.id),
          expiresAt: String(existing.expires_at),
          totalAmount: Number(existing.total_amount),
          productTitle: String(existing.product_title || productTitle),
        };
      }
    }
  }

  // 2. Inspect product catalog: multi-industry products (Universal Mall) vs store_products / utilities (legacy)
  let multiProduct = await db.prepare('SELECT * FROM products WHERE id = ? LIMIT 1').bind(productId).first<any>();
  let isMultiProduct = !!multiProduct;
  const storeProdForPhys = !isMultiProduct
    ? await db.prepare('SELECT id, stock_quantity FROM store_products WHERE id = ? LIMIT 1').bind(productId).first<any>()
    : null;
  const isPhysicalQr =
    params.productType === 'physical' ||
    String(multiProduct?.product_type || '').toLowerCase() === 'physical';

  let selectedCodeIds: string[] = [];

  if (isMultiProduct) {
    if (Number(multiProduct.stock_quantity || 0) < qty) {
      return {
        success: false,
        error: 'Product temporarily lacks sufficient stock.',
        code: 'OUT_OF_STOCK',
      };
    }
  } else if (isPhysicalQr) {
    if (Number(storeProdForPhys?.stock_quantity || 0) < qty) {
      return {
        success: false,
        error: 'Physical product temporarily lacks sufficient stock.',
        code: 'OUT_OF_STOCK',
      };
    }
  } else {
    // Check available inventory and reserve AVAILABLE codes
    const availableCodes = await db.prepare(`
      SELECT id, code_content 
      FROM inventory_codes 
      WHERE (product_id = ? OR product_id = (SELECT id FROM store_products WHERE id = ?))
        AND status = 'AVAILABLE' 
      LIMIT ?
    `).bind(productId, productId, qty).all<any>();

    if (!availableCodes?.results || availableCodes.results.length < qty) {
      return {
        success: false,
        error: 'Product temporarily lacks enough available codes in stock.',
        code: 'OUT_OF_STOCK',
      };
    }
    selectedCodeIds = availableCodes.results.map((c: any) => String(c.id));
  }

  // 3. Read buyer current balance (Core balance is NOT deducted for QR checkout)
  const user = await db.prepare("SELECT balance FROM members WHERE id = ?").bind(userId).first<any>();
  const currentBalance = Number(user?.balance || 0);

  // 4. Generate order code and expiration window (default 15 minutes)
  const orderId = params.orderId || `ORD-QR-${Date.now().toString(36).toUpperCase()}-${secureRandomFloat().toString(36).substring(2, 6).toUpperCase()}`;
  const expiryMins = Math.max(5, Math.min(60, expiryMinutes || 15));
  const expiresAt = new Date(Date.now() + expiryMins * 60 * 1000).toISOString();

  // 5. Execute Atomic D1 Batch:
  // - Lock inventory codes (if any): status = 'RESERVED', order_id = orderId
  // - Decrement temporary stock in products or store_products
  // - Insert order record with payment_status = 'PENDING_PAYMENT', payment_method = 'vietqr'
  // - Record audit entry in security_logs
  const stmts: any[] = [];

  if (isMultiProduct) {
    stmts.push(
      db.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM products WHERE id = ? AND stock_quantity >= ?)
          THEN 1 ELSE json('{"bad_qr_stock_inv')
        END
      `).bind(productId, qty)
    );
  } else if (isPhysicalQr) {
    stmts.push(
      db.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM store_products WHERE id = ? AND stock_quantity >= ?)
          THEN 1 ELSE json('{"bad_qr_stock_inv')
        END
      `).bind(productId, qty)
    );
  }

  for (const cId of selectedCodeIds) {
    stmts.push(
      db.prepare("UPDATE inventory_codes SET status = 'RESERVED', order_id = ? WHERE id = ? AND status = 'AVAILABLE'").bind(orderId, cId)
    );
  }

  if (isMultiProduct) {
    stmts.push(
      db.prepare("UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?").bind(qty, productId, qty)
    );
  } else if (isPhysicalQr) {
    stmts.push(
      db.prepare("UPDATE store_products SET stock_quantity = stock_quantity - ? WHERE id = ? AND stock_quantity >= ?").bind(qty, productId, qty)
    );
  } else {
    stmts.push(
      db.prepare("UPDATE store_products SET stock_quantity = MAX(0, stock_quantity - ?) WHERE id = ?").bind(qty, productId)
    );
  }

  const customerName = params.customerName || (user?.display_name || user?.username || 'Customer');
  const customerPhone = params.customerPhone || (user?.phone || '0900000000');
  const prodType = isPhysicalQr ? 'physical' : isMultiProduct ? (multiProduct.product_type || 'physical') : 'digital';
  const qrShipFee = isPhysicalQr ? Math.max(0, Math.round(Number(params.shippingFee || 0))) : 0;
  const qrCarrier = isPhysicalQr ? String(params.shippingCarrier || 'GHTK').trim() : null;
  const qrAddress = isPhysicalQr ? String(params.shippingAddress || '').trim() || null : null;
  const qrNotes = isPhysicalQr ? String(params.shippingNotes || '').trim() || null : null;

  stmts.push(
    db.prepare(`
      INSERT INTO orders (
        id, order_code, user_id, member_id, buyer_email, customer_email,
        customer_name, customer_phone, product_id, variant_id, product_title, product_type,
        quantity, unit_price, subtotal_amount, shipping_fee, total_amount, status,
        shipping_carrier, shipping_address, shipping_notes,
        balance_before, balance_after, delivered_codes, delivered_codes_json,
        idempotency_key, payment_method, expires_at,
        payment_status, original_price, price_paid,
        discount_type, discount_amount, price_rule, voucher_code, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, 'PENDING',
        ?, ?, ?,
        ?, ?, '', '[]',
        ?, 'vietqr', ?,
        'PENDING_PAYMENT', ?, ?,
        ?, ?, ?, ?, datetime('now'), datetime('now')
      )
    `).bind(
      orderId,
      orderId,
      userId,
      userId,
      buyerEmail,
      buyerEmail,
      customerName,
      customerPhone,
      productId,
      params.variantId || null,
      productTitle,
      prodType,
      qty,
      unitPrice,
      originalPrice,
      qrShipFee,
      totalAmount,
      qrCarrier,
      qrAddress,
      qrNotes,
      currentBalance,
      currentBalance, // Preserve Core balance
      idempotencyKey || null,
      expiresAt,
      originalPrice,
      pricePaid,
      discountType,
      discountAmount,
      priceRule || null,
      params.voucherCode || null
    )
  );

  if (selectedCodeIds.length > 0) {
    const reserveChecks = selectedCodeIds
      .map(() => "(SELECT COUNT(1) FROM inventory_codes WHERE id = ? AND status = 'RESERVED' AND order_id = ?) = 1")
      .join(' AND ');
    stmts.push(
      db
        .prepare(`SELECT CASE WHEN ${reserveChecks} THEN 1 ELSE json('{"bad_qr_reserve_inv') END`)
        .bind(...selectedCodeIds.flatMap((cId) => [cId, orderId]))
    );
  }

  // 1. Execute atomic batch for inventory & order creation (reserve codes + decrement stock + insert order)
  try {
    await db.batch(stmts);
  } catch (qrErr: any) {
    if (/malformed JSON|constraint|not null|check/i.test(String(qrErr?.message || ''))) {
      return {
        success: false,
        code: 'OUT_OF_STOCK',
        error: 'Product just went out of stock or its codes were reserved by another transaction.',
      };
    }
    throw qrErr;
  }

  // 2. Write security audit log asynchronously (isolated, never blocks or rolls back the order)
  const logId = 'sec_' + Date.now().toString(36) + '_' + secureRandomFloat().toString(36).slice(2, 8);
  const logDetails = JSON.stringify({
    orderId,
    productId,
    productTitle,
    quantity: qty,
    totalAmount,
    expiresAt,
    reservedCodeCount: selectedCodeIds.length,
  });

  db.prepare(`
    INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
    VALUES (?, ?, ?, 'ORDER_QR_CREATED', ?, ?, 'INFO', 'cloudflare-edge', ?, datetime('now'))
  `).bind(logId, userId, buyerEmail || '', orderId, userId, logDetails)
  .run()
  .catch((e) => console.warn('[Log ORDER_QR_CREATED non-blocking error]', e));

  return {
    success: true,
    orderId,
    expiresAt,
    totalAmount,
    productTitle,
  };
}

/**
 * Automatically scans and expires overdue QR orders (> 15 minutes unpaid).
 * Returns reserved codes to AVAILABLE and restores stock_quantity on store_products.
 */
export async function checkAndExpireOrdersD1(
  db: D1Database,
  targetOrderId?: string,
  options?: { skipEpochBump?: boolean }
): Promise<number> {
  await ensureSchemaUpgrades(db);
  const nowIso = new Date().toISOString();
  const scanUpperIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  let expiredRes: { results?: any[] };
  if (targetOrderId) {
    expiredRes = await db
      .prepare(`
        SELECT id, product_id, quantity, expires_at, voucher_code
        FROM orders
        WHERE id = ?
          AND payment_method = 'vietqr'
          AND (payment_status = 'PENDING_PAYMENT' OR status = 'PENDING')
          AND UPPER(COALESCE(payment_status, '')) != 'PAID'
          AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
          AND expires_at IS NOT NULL
          AND expires_at <= ?
          AND (datetime(expires_at) <= datetime('now') OR expires_at <= ?)
      `)
      .bind(targetOrderId, scanUpperIso, nowIso)
      .all<any>();
  } else {
    expiredRes = await db
      .prepare(`
        SELECT id, product_id, quantity, expires_at, voucher_code
        FROM (
          SELECT id, product_id, quantity, expires_at, voucher_code
          FROM orders
          WHERE status = 'PENDING'
            AND payment_method = 'vietqr'
            AND expires_at IS NOT NULL
            AND expires_at <= ?
            AND UPPER(COALESCE(payment_status, '')) != 'PAID'
            AND (datetime(expires_at) <= datetime('now') OR expires_at <= ?)
          UNION
          SELECT id, product_id, quantity, expires_at, voucher_code
          FROM orders
          WHERE payment_status = 'PENDING_PAYMENT'
            AND payment_method = 'vietqr'
            AND expires_at IS NOT NULL
            AND expires_at <= ?
            AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
            AND (datetime(expires_at) <= datetime('now') OR expires_at <= ?)
        )
        ORDER BY expires_at ASC
        LIMIT 50
      `)
      .bind(scanUpperIso, nowIso, scanUpperIso, nowIso)
      .all<any>();
  }
  if (!expiredRes?.results || expiredRes.results.length === 0) {
    return 0;
  }

  let count = 0;
  for (const ord of expiredRes.results) {
    const oId = String(ord.id);
    const pId = String(ord.product_id);
    const qty = Number(ord.quantity) || 1;
    const voucherCode = String(ord.voucher_code || '').trim();

    try {
      const stmtEntryBarrier = db.prepare(`
        SELECT CASE
          WHEN EXISTS (
            SELECT 1 FROM orders
            WHERE id = ?
              AND (payment_status = 'PENDING_PAYMENT' OR status = 'PENDING')
              AND UPPER(COALESCE(payment_status, '')) != 'PAID'
              AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
          )
          THEN 1
          ELSE json('{"bad_expire_order_inv')
        END
      `).bind(oId);

      const stmtOrder = db.prepare(`
        UPDATE orders 
        SET status = 'CANCELLED', payment_status = 'EXPIRED' 
        WHERE id = ?
          AND (payment_status = 'PENDING_PAYMENT' OR status = 'PENDING')
          AND UPPER(COALESCE(payment_status, '')) != 'PAID'
      `).bind(oId);

      const stmtCodes = db.prepare(`
        UPDATE inventory_codes 
        SET status = 'AVAILABLE', order_id = NULL 
        WHERE order_id = ? AND status = 'RESERVED'
      `).bind(oId);

      const stmtStock = db.prepare(`
        UPDATE store_products 
        SET stock_quantity = stock_quantity + ? 
        WHERE id = ?
      `).bind(qty, pId);

      const stmtStockMulti = db.prepare(`
        UPDATE products 
        SET stock_quantity = stock_quantity + ? 
        WHERE id = ?
      `).bind(qty, pId);

      // 1. Execute guarded atomic batch: only release codes & stock when order genuinely transitions PENDING -> EXPIRED
      const expBatch: any[] = await db.batch([stmtEntryBarrier, stmtOrder, stmtCodes, stmtStock, stmtStockMulti]);
      const rawOrderChanges = expBatch?.[1]?.meta?.changes ?? expBatch?.[1]?.changes;
      const didExpire = rawOrderChanges === undefined || Number(rawOrderChanges) > 0;
      if (didExpire) {
        count++;
        if (voucherCode) {
          await releasePlatformVoucherAtomic(db, {
            parentOrderId: oId,
            voucherCode,
          }).catch(() => {});
        }
      }

      // 2. Write asynchronous security audit log (Rule 7 WebCrypto ID)
      const logSuffix = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().slice(0, 8)
        : Date.now().toString(36);
      const logId = `sec_${Date.now().toString(36)}_${logSuffix}`;
      const logDetails = JSON.stringify({
        orderId: oId,
        productId: pId,
        quantity: qty,
        reason: 'Expired after 15 minutes without payment. Inventory codes released.',
      });

      db.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, 'system', 'system@pine-mall.internal', 'ORDER_QR_EXPIRED', ?, ?, 'INFO', 'cloudflare-edge', ?, datetime('now'))
      `).bind(logId, oId, oId, logDetails)
      .run()
      .catch((e) => console.warn('[Log ORDER_QR_EXPIRED non-blocking error]', e));
    } catch (err: any) {
      if (!/malformed JSON/i.test(String(err?.message || err || ''))) {
        console.warn(`[ExpireOrder] Error expiring order ${oId}:`, err);
      }
    }
  }

  if (count > 0 && !options?.skipEpochBump) {
    await bumpCatalogEpoch(db, 'expire_orders');
  }

  return count;
}

async function restoreExpiredBundleQuoteIfAny(db: D1Database, parentOrderId: string): Promise<void> {
  if (!parentOrderId) return;
  try {
    const tblCheck = await db.prepare(
      "SELECT COUNT(*) as cnt FROM sqlite_master WHERE type = 'table' AND name IN ('digital_bundle_quotes', 'digital_bundle_campaigns')"
    ).first<{ cnt?: number }>();
    if (Number(tblCheck?.cnt || 0) < 2) return;
    const qRow = await db.prepare(
      "SELECT id, campaign_id FROM digital_bundle_quotes WHERE parent_order_id = ? AND status = 'CONVERTED' LIMIT 1"
    ).bind(parentOrderId).first<{ id?: string; campaign_id?: string }>();
    if (!qRow?.id || !qRow?.campaign_id) return;
    const nowIso = new Date().toISOString();
    await db.batch([
      db.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM digital_bundle_quotes WHERE id = ? AND status = 'CONVERTED')
           AND EXISTS (SELECT 1 FROM seller_parent_orders WHERE id = ? AND status = 'EXPIRED')
          THEN 1
          ELSE json('{"bad_bundle_expire_inv')
        END
      `).bind(qRow.id, parentOrderId),
      db.prepare(
        "UPDATE digital_bundle_quotes SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'CONVERTED'"
      ).bind(nowIso, qRow.id),
      db.prepare(
        "UPDATE digital_bundle_campaigns SET used_count = MAX(0, used_count - 1), updated_at = ? WHERE id = ?"
      ).bind(nowIso, qRow.campaign_id),
    ]);
  } catch {}
}

/**
 * Automatically scans and expires overdue marketplace orders (> 15 minutes unpaid).
 * Returns reserved codes to IN_STOCK, restores PHYSICAL/MANUAL_SERVICE stock, and refunds bundle quota.
 */
export async function checkAndExpireSellerOrdersD1(
  db: D1Database,
  targetOrderId?: string,
  options?: { skipEpochBump?: boolean }
): Promise<number> {
  await ensureMarketplaceSchema(db);
  const nowIso = new Date().toISOString();

  const getCols = async (tbl: string): Promise<Set<string>> => {
    try {
      const info = await db.prepare(`PRAGMA table_info(${tbl})`).all<{ name?: string }>();
      return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
    } catch {
      return new Set<string>();
    }
  };
  const [soCols, spCols, sapCols] = await Promise.all([
    getCols('seller_orders'),
    getCols('seller_products'),
    getCols('seller_affiliate_partnerships'),
  ]);
  const isMockNoPragma = soCols.size === 0;
  const hasGatewayTransId = !isMockNoPragma && soCols.has('gateway_trans_id');
  const hasSepayTxId = isMockNoPragma || soCols.has('sepay_transaction_id');
  const hasPendingManualCol = isMockNoPragma || soCols.has('pending_manual_code');
  const hasFulfillmentModeCol = !isMockNoPragma && spCols.has('fulfillment_mode');
  const hasAffCreditReservedCol = !isMockNoPragma && soCols.has('affiliate_credit_reserved_vnd');
  const hasAffPartnershipIdCol = !isMockNoPragma && soCols.has('affiliate_partnership_id');
  const hasSupplierSellerIdCol = isMockNoPragma || soCols.has('supplier_seller_id');
  const hasAffBreakdownCol = isMockNoPragma || soCols.has('affiliate_breakdown');
  const hasSapOpenDebtCol = !isMockNoPragma && sapCols.has('open_reseller_debt_vnd');

  const directTxExprSo = hasGatewayTransId
    ? '(so.sepay_transaction_id IS NOT NULL OR so.gateway_trans_id IS NOT NULL)'
    : hasSepayTxId
      ? 'so.sepay_transaction_id IS NOT NULL'
      : '0=1';
  const directPendingSoExpr = hasPendingManualCol
    ? `(COALESCE(so.pending_manual_code, 0) = 1 AND UPPER(COALESCE(so.payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND ${directTxExprSo})`
    : '0=1';
  const directPendingBareExpr = directPendingSoExpr.replace(/\bso\./g, '');
  const fulfillmentColsSql = hasFulfillmentModeCol
    ? ", COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') as listing_fulfillment_mode, (SELECT sp_orig.fulfillment_mode FROM seller_products sp_orig WHERE sp_orig.id = sp.origin_product_id LIMIT 1) as origin_fulfillment_mode"
    : '';

  const affExpireColsSql = `${hasAffCreditReservedCol ? ', COALESCE(so.affiliate_credit_reserved_vnd, 0) as affiliate_credit_reserved_vnd' : ', 0 as affiliate_credit_reserved_vnd'}${hasAffPartnershipIdCol ? ', so.affiliate_partnership_id' : ', NULL as affiliate_partnership_id'}${hasSupplierSellerIdCol ? ', so.supplier_seller_id' : ', NULL as supplier_seller_id'}${hasAffBreakdownCol ? ', so.affiliate_breakdown' : ', NULL as affiliate_breakdown'}`;

  let query = `
    SELECT so.id, so.order_code, so.product_id, so.seller_id, so.parent_order_id, so.code_id, so.expires_at,
           COALESCE(so.product_type, 'digital') as product_type,
           COALESCE(so.affiliate_wholesale_reserved_core, 0) as affiliate_wholesale_reserved_core,
           COALESCE(sp.is_affiliate, 0) as listing_is_affiliate,
           sp.origin_product_id as listing_origin_product_id,
           s.owner_member_id as seller_owner_member_id${fulfillmentColsSql}${affExpireColsSql}
    FROM seller_orders so
    LEFT JOIN seller_products sp ON sp.id = so.product_id
    LEFT JOIN sellers s ON s.id = so.seller_id
    WHERE so.status = 'PENDING_PAYMENT'
      AND NOT ${directPendingSoExpr}
      AND NOT EXISTS (
        SELECT 1 FROM seller_parent_orders spo
        WHERE spo.id = so.parent_order_id AND spo.status = 'PAYING_CORE'
      )
      AND (datetime(so.expires_at) <= datetime('now') OR so.expires_at <= ?)
  `;
  const binds: any[] = [nowIso];

  if (targetOrderId) {
    query += ` AND (so.id = ? OR so.order_code = ? OR so.parent_order_id = ? OR so.parent_order_id IN (SELECT id FROM seller_parent_orders WHERE parent_order_code = ?))`;
    binds.push(targetOrderId, targetOrderId, targetOrderId, targetOrderId);
  } else {
    query += ` ORDER BY so.expires_at ASC LIMIT 50`;
  }

  const expiredRes = await db.prepare(query).bind(...binds).all<any>();
  if (!expiredRes?.results || expiredRes.results.length === 0) {
    // Also inspect overdue parent orders when caller passes id or parent_order_code
    if (targetOrderId) {
      const targetParent = await db.prepare(
        'SELECT id FROM seller_parent_orders WHERE id = ? OR parent_order_code = ? LIMIT 1'
      ).bind(targetOrderId, targetOrderId).first<{ id?: string }>().catch(() => null);
      const resolvedParentId = targetParent?.id || null;
      await db.prepare(`
        UPDATE seller_parent_orders
        SET status = 'EXPIRED', updated_at = datetime('now')
        WHERE (id = ? OR parent_order_code = ?) AND status = 'PENDING_PAYMENT' AND (datetime(expires_at) <= datetime('now') OR expires_at <= ?)
          AND NOT EXISTS (
            SELECT 1 FROM seller_orders so
            WHERE so.parent_order_id = seller_parent_orders.id
              AND (
                UPPER(COALESCE(so.status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
                OR ${directPendingSoExpr}
              )
          )
      `).bind(targetOrderId, targetOrderId, nowIso).run().catch(() => {});
      if (resolvedParentId) {
        await restoreExpiredBundleQuoteIfAny(db, resolvedParentId);
      }
    }
    return 0;
  }

  let count = 0;
  const expiredOrderIds: string[] = [];
  for (const ord of expiredRes.results) {
    const oId = String(ord.id);
    const parentId = ord.parent_order_id ? String(ord.parent_order_id) : null;

    try {
      const reservedAffCredit = Math.max(0, Math.round(Number(ord.affiliate_credit_reserved_vnd || 0)));
      let resolvedAffPartnershipId = String(ord.affiliate_partnership_id || '').trim();
      if (reservedAffCredit > 0 && !resolvedAffPartnershipId && ord.affiliate_breakdown) {
        try {
          const parsedBrk =
            typeof ord.affiliate_breakdown === 'string'
              ? JSON.parse(ord.affiliate_breakdown)
              : ord.affiliate_breakdown;
          resolvedAffPartnershipId = String(parsedBrk?.partnership_id || parsedBrk?.partnershipId || '').trim();
        } catch {}
      }
      if (reservedAffCredit > 0 && !resolvedAffPartnershipId && ord.product_id) {
        const lRow = await db
          .prepare('SELECT partnership_id FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1')
          .bind(ord.product_id)
          .first<{ partnership_id?: string }>()
          .catch(() => null);
        if (lRow?.partnership_id) {
          resolvedAffPartnershipId = String(lRow.partnership_id).trim();
        }
      }
      if (reservedAffCredit > 0 && !resolvedAffPartnershipId && ord.supplier_seller_id && ord.seller_id) {
        const pRow = await db
          .prepare(
            "SELECT id FROM seller_affiliate_partnerships WHERE supplier_seller_id = ? AND reseller_seller_id = ? AND status = 'APPROVED' ORDER BY created_at DESC LIMIT 1"
          )
          .bind(ord.supplier_seller_id, ord.seller_id)
          .first<{ id?: string }>()
          .catch(() => null);
        if (pRow?.id) {
          resolvedAffPartnershipId = String(pRow.id).trim();
        }
      }

      const stmtCodes = db.prepare(`
        UPDATE seller_codes
        SET status = 'IN_STOCK', order_id = NULL, updated_at = datetime('now')
        WHERE order_id = ? AND status = 'RESERVED'
          AND EXISTS (SELECT 1 FROM seller_orders WHERE id = seller_codes.order_id AND status = 'EXPIRED')
      `).bind(oId);

      const isPhysicalOrd = String(ord.product_type || '').toLowerCase() === 'physical';
      const effectiveFulfillment = String(ord.origin_fulfillment_mode || ord.listing_fulfillment_mode || 'AUTO_VAULT').toUpperCase();
      const isManualServiceOrd = !isPhysicalOrd && effectiveFulfillment === 'MANUAL_SERVICE';
      const isAffiliateListing = Number(ord.listing_is_affiliate || 0) === 1 && Boolean(ord.listing_origin_product_id);
      const stockTargetProductId =
        isPhysicalOrd || isManualServiceOrd
          ? (isAffiliateListing ? String(ord.listing_origin_product_id) : String(ord.product_id || ''))
          : '';
      const sellerOwnerMemberId = ord.seller_owner_member_id ? String(ord.seller_owner_member_id).trim() : '';

      let orderExpiredChanges = 0;
      if (reservedAffCredit > 0 && resolvedAffPartnershipId && hasAffCreditReservedCol && hasSapOpenDebtCol) {
        try {
          const creditExpBatch: D1PreparedStatement[] = [
            db.prepare(`
              SELECT CASE
                WHEN EXISTS (
                  SELECT 1 FROM seller_orders
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                    AND NOT ${directPendingBareExpr}
                    AND COALESCE(affiliate_credit_reserved_vnd, 0) = ?
                ) AND EXISTS (
                  SELECT 1 FROM seller_affiliate_partnerships WHERE id = ?
                )
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `).bind(oId, reservedAffCredit, resolvedAffPartnershipId),
          ];
          if (sellerOwnerMemberId) {
            creditExpBatch.push(
              db.prepare(`
                UPDATE members
                SET balance = balance + COALESCE((
                      SELECT affiliate_wholesale_reserved_core
                      FROM seller_orders
                      WHERE id = ? AND status = 'PENDING_PAYMENT' AND NOT ${directPendingBareExpr}
                    ), 0),
                    updated_at = datetime('now')
                WHERE id = ?
                  AND COALESCE((
                      SELECT affiliate_wholesale_reserved_core
                      FROM seller_orders
                      WHERE id = ? AND status = 'PENDING_PAYMENT' AND NOT ${directPendingBareExpr}
                    ), 0) > 0
              `).bind(oId, sellerOwnerMemberId, oId)
            );
          }
          creditExpBatch.push(
            db.prepare(`
              UPDATE seller_orders
              SET status = 'EXPIRED',
                  affiliate_credit_reserved_vnd = 0,
                  affiliate_wholesale_reserved_core = 0,
                  updated_at = datetime('now')
              WHERE id = ? AND status = 'PENDING_PAYMENT'
                AND NOT ${directPendingBareExpr}
                AND COALESCE(affiliate_credit_reserved_vnd, 0) = ?
            `).bind(oId, reservedAffCredit),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
            stmtCodes,
            db.prepare(`
              UPDATE seller_affiliate_partnerships
              SET open_reseller_debt_vnd = MAX(0, open_reseller_debt_vnd - ?),
                  updated_at = datetime('now')
              WHERE id = ?
            `).bind(reservedAffCredit, resolvedAffPartnershipId),
            db.prepare(`
              SELECT CASE
                WHEN changes() = 1
                  AND EXISTS (
                    SELECT 1 FROM seller_orders
                    WHERE id = ? AND status = 'EXPIRED'
                      AND COALESCE(affiliate_credit_reserved_vnd, 0) = 0
                      AND COALESCE(affiliate_wholesale_reserved_core, 0) = 0
                  )
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `).bind(oId)
          );
          if (stockTargetProductId) {
            creditExpBatch.push(
              db.prepare(`
                UPDATE seller_products
                SET stock_quantity = stock_quantity + 1, updated_at = datetime('now')
                WHERE id = ?
              `).bind(stockTargetProductId)
            );
          }
          await db.batch(creditExpBatch);
          orderExpiredChanges = 1;
        } catch (affExpErr: any) {
          const msg = String(affExpErr?.message || affExpErr || '');
          if (!/malformed JSON|bad_invariant/i.test(msg)) {
            throw affExpErr;
          }
          orderExpiredChanges = 0;
        }
      } else {
        // 1. Combine Affiliate wholesale refund (read LIVE from SQL) + mark EXPIRED + release codes + restore stock in ONE atomic db.batch() (P0-07)
        try {
          const atomicExpBatch: D1PreparedStatement[] = [
            db.prepare(`
              SELECT CASE
                WHEN EXISTS (
                  SELECT 1 FROM seller_orders
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                    AND NOT ${directPendingBareExpr}
                )
                THEN 1
                ELSE json('{"bad_expire_entry_invariant')
              END
            `).bind(oId),
          ];
          if (sellerOwnerMemberId) {
            atomicExpBatch.push(
              db.prepare(`
                UPDATE members
                SET balance = balance + COALESCE((
                      SELECT affiliate_wholesale_reserved_core
                      FROM seller_orders
                      WHERE id = ? AND status = 'PENDING_PAYMENT' AND NOT ${directPendingBareExpr}
                    ), 0),
                    updated_at = datetime('now')
                WHERE id = ?
                  AND COALESCE((
                      SELECT affiliate_wholesale_reserved_core
                      FROM seller_orders
                      WHERE id = ? AND status = 'PENDING_PAYMENT' AND NOT ${directPendingBareExpr}
                    ), 0) > 0
              `).bind(oId, sellerOwnerMemberId, oId)
            );
          }
          atomicExpBatch.push(
            db.prepare(`
              UPDATE seller_orders
              SET status = 'EXPIRED',
                  affiliate_wholesale_reserved_core = 0,
                  updated_at = datetime('now')
              WHERE id = ? AND status = 'PENDING_PAYMENT'
                AND NOT ${directPendingBareExpr}
            `).bind(oId),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_expire_order_invariant') END`),
            stmtCodes
          );
          if (stockTargetProductId) {
            atomicExpBatch.push(
              db.prepare(`
                UPDATE seller_products
                SET stock_quantity = stock_quantity + 1, updated_at = datetime('now')
                WHERE id = ?
              `).bind(stockTargetProductId)
            );
          }
          atomicExpBatch.push(
            db.prepare(`
              SELECT CASE
                WHEN EXISTS (
                  SELECT 1 FROM seller_orders
                  WHERE id = ? AND status = 'EXPIRED'
                    AND COALESCE(affiliate_wholesale_reserved_core, 0) = 0
                )
                THEN 1
                ELSE json('{"bad_expire_exit_invariant')
              END
            `).bind(oId)
          );
          await db.batch(atomicExpBatch);
          orderExpiredChanges = 1;
        } catch (expErr: any) {
          const msg = String(expErr?.message || expErr || '');
          if (!/malformed JSON|bad_expire_/i.test(msg)) {
            throw expErr;
          }
          orderExpiredChanges = 0;
        }
      }

      if (orderExpiredChanges === 1) {
        await releaseSellerVoucherRedemptionsByOrder(db, oId).catch(() => {});
        expiredOrderIds.push(oId);
        count++;
      }

      // 3. If part of a parent order, check all sibling orders: if any sibling is paid -> keep PARTIALLY_PAID; if all closed -> EXPIRED + restore bundle quota
      if (parentId) {
        const remainingPending = await db.prepare(`
          SELECT COUNT(*) as pending_count 
          FROM seller_orders 
          WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT'
        `).bind(parentId).first<{ pending_count: number }>();

        if (!remainingPending || remainingPending.pending_count === 0) {
          const paidSiblings = await db.prepare(`
            SELECT COUNT(*) as paid_count
            FROM seller_orders
            WHERE parent_order_id = ?
              AND (
                UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
                OR ${directPendingBareExpr}
              )
          `).bind(parentId).first<{ paid_count?: number }>();

          if (Number(paidSiblings?.paid_count || 0) > 0) {
            await db.prepare(`
              UPDATE seller_parent_orders
              SET status = 'PARTIALLY_PAID', updated_at = datetime('now')
              WHERE id = ? AND status IN ('PENDING_PAYMENT', 'PARTIALLY_PAID')
            `).bind(parentId).run().catch(() => {});
          } else {
            const expRes = await db.prepare(`
              UPDATE seller_parent_orders
              SET status = 'EXPIRED', updated_at = datetime('now')
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `).bind(parentId).run();
            if (Number((expRes as any)?.meta?.changes || 0) === 1) {
              await restoreExpiredBundleQuoteIfAny(db, parentId);
            }
          }
        }
      }
    } catch (err) {
      console.warn(`[ExpireSellerOrder] Error expiring seller order ${oId}:`, err);
    }
  }

  if (expiredOrderIds.length > 0 && soCols.has('bounty_id')) {
    await revertExpiredBountyOrders(db, expiredOrderIds, nowIso).catch(() => {});
  }

  if (count > 0 && !options?.skipEpochBump) {
    await bumpCatalogEpoch(db, 'expire_seller_orders');
  }

  return count;
}

/**
 * Completes a QR payment order once SePay Webhook confirms full on-time payment.
 * Marks codes as SOLD, updates orders to COMPLETED, increments sold_count, and logs SePay transaction.
 */
export async function completeQrOrderD1(db: D1Database, params: {
  orderId: string;
  sepayTxId: string;
  amount: number;
  gateway: string;
  accountNumber: string;
  content: string;
}): Promise<{
  success: boolean;
  order?: any;
  deliveredCodes?: string[];
  reason?: string;
}> {
  await ensureSchemaUpgrades(db);
  const { orderId, sepayTxId, amount, gateway, accountNumber, content } = params;

  // 1. Fetch order details
  const order = await db.prepare("SELECT * FROM orders WHERE id = ? COLLATE NOCASE LIMIT 1").bind(orderId).first<any>();
  if (!order) {
    return { success: false, reason: 'ORDER_NOT_FOUND' };
  }

  // 2. If order was already completed
  if (order.status === 'COMPLETED' || order.payment_status === 'PAID') {
    let codes: string[] = [];
    try {
      codes = typeof order.delivered_codes === 'string' ? JSON.parse(order.delivered_codes) : (Array.isArray(order.delivered_codes) ? order.delivered_codes : []);
    } catch {
      codes = order.delivered_codes ? [String(order.delivered_codes)] : [];
    }
    return { success: false, reason: 'ALREADY_COMPLETED', order, deliveredCodes: codes };
  }

  // 3. If order was cancelled or expired
  const isExpired = order.status === 'CANCELLED' ||
    order.payment_status === 'EXPIRED' ||
    (order.expires_at && new Date(order.expires_at).getTime() <= Date.now());

  const canonicalOrderId = String(order.id);
  if (isExpired) {
    await checkAndExpireOrdersD1(db, canonicalOrderId);
    return { success: false, reason: 'EXPIRED', order };
  }

  // 4. Fetch codes RESERVED for this order
  const reservedCodes = await db.prepare(`
    SELECT id, code_content 
    FROM inventory_codes 
    WHERE order_id = ? AND status = 'RESERVED'
  `).bind(canonicalOrderId).all<any>();

  let codeList = (reservedCodes?.results || []).map((c: any) => String(c.code_content || ''));
  const codeIds = (reservedCodes?.results || []).map((c: any) => String(c.id));
  let fallbackAvailablePicked = 0;

  // Fallback when RESERVED codes are missing
  if (codeList.length < order.quantity) {
    const needed = order.quantity - codeList.length;
    const moreCodes = await db.prepare(`
      SELECT id, code_content 
      FROM inventory_codes 
      WHERE product_id = ? AND status = 'AVAILABLE' 
      LIMIT ?
    `).bind(order.product_id, needed).all<any>();

    if (moreCodes?.results && moreCodes.results.length > 0) {
      for (const mc of moreCodes.results) {
        codeList.push(String(mc.code_content || ''));
        codeIds.push(String(mc.id));
        fallbackAvailablePicked++;
      }
    }
  }

  const deliveredJson = JSON.stringify(codeList);
  const holdUntilIso = new Date(Date.now() + 168 * 3600 * 1000).toISOString();

  // 5. Execute completion batch and set up 168-hour escrow hold
  const stmts: any[] = [
    db.prepare(`
      SELECT CASE
        WHEN EXISTS (
          SELECT 1 FROM orders
          WHERE id = ?
            AND UPPER(COALESCE(payment_status, '')) != 'PAID'
            AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
        )
        THEN 1
        ELSE json('{"bad_qr_complete_state')
      END
    `).bind(canonicalOrderId),
  ];

  for (const cId of codeIds) {
    stmts.push(
      db
        .prepare(
          "UPDATE inventory_codes SET status = 'SOLD', order_id = ?, sold_at = datetime('now') WHERE id = ? AND ((status = 'RESERVED' AND order_id = ?) OR status = 'AVAILABLE')"
        )
        .bind(canonicalOrderId, cId, canonicalOrderId)
    );
  }
  if (fallbackAvailablePicked > 0 && order.product_id) {
    stmts.push(
      db
        .prepare(
          "UPDATE store_products SET stock_quantity = MAX(0, COALESCE(stock_quantity, 0) - ?), updated_at = datetime('now') WHERE id = ?"
        )
        .bind(fallbackAvailablePicked, order.product_id)
    );
  }

  stmts.push(
    db.prepare(`
      UPDATE orders 
      SET status = 'HOLDING',
          escrow_status = 'HOLDING',
          hold_until = ?,
          seller_id = COALESCE(seller_id, 'seller_universal_mall'),
          payment_status = 'PAID',
          paid_at = datetime('now'),
          sepay_transaction_id = ?,
          delivered_codes = ?
      WHERE id = ?
        AND UPPER(COALESCE(payment_status, '')) != 'PAID'
        AND UPPER(COALESCE(status, '')) NOT IN ('COMPLETED', 'HOLDING', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REFUNDED')
    `).bind(holdUntilIso, sepayTxId, deliveredJson, order.id)
  );

  stmts.push(
    db.prepare("UPDATE store_products SET sold_count = sold_count + ? WHERE id = ?").bind(order.quantity, order.product_id)
  );

  stmts.push(
    db.prepare(`
      INSERT INTO sepay_transactions (
        transaction_id, gateway, account_number, amount_in,
        transaction_content, member_id, order_id, status, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', 'QR order paid successfully', datetime('now'))
    `).bind(sepayTxId, gateway, accountNumber, amount, content, order.member_id, order.id)
  );

  if (codeIds.length > 0) {
    const soldChecks = codeIds
      .map(() => "(SELECT COUNT(1) FROM inventory_codes WHERE id = ? AND status = 'SOLD' AND order_id = ?) = 1")
      .join(' AND ');
    stmts.push(
      db
        .prepare(`SELECT CASE WHEN ${soldChecks} THEN 1 ELSE json('{"bad_qr_complete_codes') END`)
        .bind(...codeIds.flatMap((cId) => [cId, order.id]))
    );
  }

  // 1. Execute atomic batch for order completion, code delivery, and SePay ledger
  try {
    await db.batch(stmts);
  } catch (compErr: any) {
    if (/malformed JSON/i.test(String(compErr?.message || ''))) {
      const latest = await db
        .prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
        .bind(order.id)
        .first<any>()
        .catch(() => null);
      const alreadyDone =
        latest?.payment_status === 'PAID' ||
        latest?.status === 'HOLDING' ||
        latest?.status === 'COMPLETED';
      return {
        success: false,
        reason: alreadyDone ? 'ALREADY_COMPLETED' : 'EXPIRED_OR_CONFLICT',
        order: latest || order,
      };
    }
    throw compErr;
  }

  // Platform 168h escrow protection: record HOLD entry in seller_ledger
  await recordEscrowHold(db, {
    orderId,
    sellerId: order.seller_id || 'seller_universal_mall',
    amountCore: amount,
    actor: 'sepay_webhook',
    reason: `Platform 168h escrow hold for SePay order ${orderId}`,
  }).catch((e) => console.warn('[Escrow hold QR order error]', e));

  // 2. Write asynchronous security audit log
  const logId = 'sec_' + Date.now().toString(36) + '_' + secureRandomFloat().toString(36).slice(2, 8);
  const logDetails = JSON.stringify({
    orderId,
    productId: order.product_id,
    quantity: order.quantity,
    amount,
    sepayTxId,
    deliveredCount: codeList.length,
  });

  db.prepare(`
    INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
    VALUES (?, ?, ?, 'ORDER_QR_PAID', ?, ?, 'INFO', 'sepay-webhook', ?, datetime('now'))
  `).bind(logId, order.member_id || 'customer', order.buyer_email || '', orderId, order.member_id || '', logDetails)
  .run()
  .catch((e) => console.warn('[Log ORDER_QR_PAID non-blocking error]', e));

  return {
    success: true,
    order: { ...order, status: 'HOLDING', escrow_status: 'HOLDING', hold_until: holdUntilIso, payment_status: 'PAID', delivered_codes: deliveredJson },
    deliveredCodes: codeList,
  };
}

/**
 * Records SePay payment exceptions (underpayment, post-expiry transfer, duplicate transfer).
 * Strictly never delivers codes or auto-refunds; logs full details for manual Administrator resolution.
 */
export async function recordSepayExceptionD1(db: D1Database, params: {
  transactionId: string;
  gateway: string;
  accountNumber: string;
  amount: number;
  content: string;
  orderId?: string;
  memberId?: string;
  status: 'FAILED' | 'UNMATCHED';
  note: string;
  action: 'SEPAY_UNDERPAID' | 'SEPAY_EXPIRED_PAYMENT' | 'SEPAY_DUPLICATE_PAYMENT' | 'SEPAY_EXCEPTION';
}): Promise<void> {
  const { transactionId, gateway, accountNumber, amount, content, orderId, memberId, status, note, action } = params;

  try {
    const existingTx = await db.prepare("SELECT id FROM sepay_transactions WHERE transaction_id = ? LIMIT 1").bind(transactionId).first<any>();

    if (existingTx) {
      await db.prepare(`
        UPDATE sepay_transactions
        SET status = ?, amount_in = ?, transaction_content = ?, gateway = ?, account_number = ?, order_id = ?, note = ?
        WHERE transaction_id = ?
      `).bind(status, amount, content, gateway, accountNumber, orderId || null, note, transactionId).run().catch(() => {});
    } else {
      await db.prepare(`
        INSERT INTO sepay_transactions (
          transaction_id, gateway, account_number, amount_in, transaction_content, member_id, order_id, status, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).bind(transactionId, gateway, accountNumber, amount, content, memberId || null, orderId || null, status, note).run().catch(() => {});
    }

    const logId = 'sec_' + Date.now().toString(36) + '_' + secureRandomFloat().toString(36).slice(2, 8);
    await db.prepare(`
      INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
      VALUES (?, 'sepay-webhook', 'sepay@pine-mall.internal', ?, ?, ?, 'WARN', 'sepay-webhook', ?, datetime('now'))
    `).bind(logId, action, orderId || memberId || 'SEPAY', orderId || memberId || 'SEPAY', JSON.stringify({ transactionId, amount, content, orderId, note })).run().catch(() => {});
  } catch (e) {
    console.warn('[recordSepayExceptionD1 error]', e);
  }
}
