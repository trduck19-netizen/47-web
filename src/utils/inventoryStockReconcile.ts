import type { StoreProduct } from '../types/game';

export interface InventorySkuLike {
  sku?: string | null;
  status?: string | null;
}

export interface StoreProductStockLike {
  id?: string | null;
  sku?: string | null;
  seller_id?: string | null;
  product_type?: string | null;
  delivery_type?: string | null;
  fulfillment_mode?: string | null;
  stock_quantity?: number | null;
}

/**
 * Returns true for seller-owned or physical/manual-delivery products whose stock
 * is managed on the product record itself rather than the platform auto-code pool.
 */
export function isSellerOrManualProduct(prod: StoreProductStockLike | null | undefined): boolean {
  if (!prod) return false;
  const prodId = String(prod.id || '').trim();
  const isSellerOwned = Boolean(prod.seller_id || prodId.startsWith('sprod_'));
  const productTypeLower = String(prod.product_type || '').trim().toLowerCase();
  const deliveryTypeLower = String(prod.delivery_type || prod.fulfillment_mode || '').trim().toLowerCase();
  const isPhysicalOrManual =
    productTypeLower === 'physical' ||
    deliveryTypeLower === 'manual' ||
    deliveryTypeLower === 'physical';
  return isSellerOwned || isPhysicalOrManual;
}

/**
 * Strict ID/SKU matcher for platform auto-deliver code inventory items.
 * Never falls back to product title/productName so two packages sharing a title never collide.
 */
export function matchesInventoryItemToProduct(
  item: InventorySkuLike | null | undefined,
  prod: Pick<StoreProductStockLike, 'id' | 'sku'> | null | undefined
): boolean {
  if (!item || !prod) return false;
  const itemSku = String(item.sku || '').trim();
  if (!itemSku) return false;
  const prodId = String(prod.id || '').trim();
  const prodSku = String(prod.sku || '').trim();
  return (Boolean(prodId) && itemSku === prodId) || (Boolean(prodSku) && itemSku === prodSku);
}

/**
 * Counts platform inventory codes for a single product strictly by ID/SKU and status.
 * Only 'AVAILABLE' codes represent sellable stock (excluding 'HOLD', 'RESERVED', 'SOLD').
 */
export function countProductInventoryByStatus(
  inventory: InventorySkuLike[],
  prod: Pick<StoreProductStockLike, 'id' | 'sku'> | null | undefined,
  status: 'AVAILABLE' | 'SOLD' | 'HOLD' = 'AVAILABLE'
): number {
  if (!prod || !Array.isArray(inventory) || inventory.length === 0) return 0;
  const targetStatus = status.toUpperCase();
  let count = 0;
  for (const item of inventory) {
    if (matchesInventoryItemToProduct(item, prod) && String(item.status || '').toUpperCase() === targetStatus) {
      count += 1;
    }
  }
  return count;
}

/**
 * Computes canonical sellable stock for a store product:
 * - Seller-owned or physical/manual products: own product stock_quantity (>= 0).
 * - Platform auto-deliver digital products: strict AVAILABLE code count by ID/SKU (0 codes => 0).
 */
export function resolveProductDisplayStock(
  prod: StoreProductStockLike | null | undefined,
  inventory: InventorySkuLike[]
): number {
  if (!prod) return 0;
  if (isSellerOrManualProduct(prod)) {
    return Math.max(0, Number(prod.stock_quantity ?? 0) || 0);
  }
  return countProductInventoryByStatus(inventory, prod, 'AVAILABLE');
}

/**
 * Computes total available stock for a grouped list of store products without double-counting shared SKUs
 * and without ever falling back to product names.
 */
export function computeGroupAvailableStock(
  products: StoreProductStockLike[],
  inventory: InventorySkuLike[]
): number {
  const autoDeliverSkuSet = new Set<string>();
  let manualOrSellerStock = 0;
  for (const prod of products) {
    if (!prod) continue;
    if (isSellerOrManualProduct(prod)) {
      manualOrSellerStock += Math.max(0, Number(prod.stock_quantity ?? 0) || 0);
    } else {
      const id = String(prod.id || '').trim();
      const sku = String(prod.sku || '').trim();
      if (id) autoDeliverSkuSet.add(id);
      if (sku) autoDeliverSkuSet.add(sku);
    }
  }
  let autoStock = 0;
  if (autoDeliverSkuSet.size > 0 && Array.isArray(inventory)) {
    for (const item of inventory) {
      const itemSku = String(item?.sku || '').trim();
      if (itemSku && autoDeliverSkuSet.has(itemSku) && String(item?.status || '').toUpperCase() === 'AVAILABLE') {
        autoStock += 1;
      }
    }
  }
  return autoStock + manualOrSellerStock;
}

/**
 * Counts sold codes for a grouped list of products strictly by ID/SKU.
 */
export function computeGroupSoldCodeCount(
  products: Array<Pick<StoreProductStockLike, 'id' | 'sku'>>,
  inventory: InventorySkuLike[]
): number {
  const skuSet = new Set<string>();
  for (const prod of products) {
    if (!prod) continue;
    const id = String(prod.id || '').trim();
    const sku = String(prod.sku || '').trim();
    if (id) skuSet.add(id);
    if (sku) skuSet.add(sku);
  }
  if (skuSet.size === 0 || !Array.isArray(inventory)) return 0;
  let sold = 0;
  for (const item of inventory) {
    const itemSku = String(item?.sku || '').trim();
    if (itemSku && skuSet.has(itemSku) && String(item?.status || '').toUpperCase() === 'SOLD') {
      sold += 1;
    }
  }
  return sold;
}

/**
 * Reconciles a StoreProduct array with platform code inventory (used by adminDataService & storefront).
 */
export function reconcileStoreProductsStock<T extends StoreProduct>(
  products: T[],
  inventory: InventorySkuLike[]
): T[] {
  return products
    .filter((p) => p && p.id && !p.id.startsWith('ut_'))
    .map((p) => ({
      ...p,
      stock_quantity: resolveProductDisplayStock(p as StoreProductStockLike, inventory),
    }));
}
