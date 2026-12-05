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
  in_stock_count?: number | null;
  sold_count?: number | null;
  is_active?: boolean | number | null;
  is_paused?: boolean | number | null;
  deleted_at?: string | null;
  status?: string | null;
}

export interface InventoryScopeBreakdown {
  totalPackages: number;
  platformPackageCount: number;
  platformAvailableCodes: number;
  platformReservedCodes: number;
  platformSoldCodes: number;
  sellerAutoVaultPackageCount: number;
  sellerAutoVaultAvailableCodes: number;
  sellerAutoVaultSoldCodes: number;
  manualOrPhysicalPackageCount: number;
  manualOrPhysicalUnits: number;
}

export function isPhysicalOrManualProduct(prod: StoreProductStockLike | null | undefined): boolean {
  if (!prod) return false;
  const productTypeLower = String(prod.product_type || '').trim().toLowerCase();
  const deliveryTypeLower = String(prod.delivery_type || prod.fulfillment_mode || '').trim().toLowerCase();
  return (
    productTypeLower === 'physical' ||
    deliveryTypeLower === 'manual' ||
    deliveryTypeLower === 'manual_service' ||
    deliveryTypeLower === 'physical'
  );
}

/**
 * Returns true strictly for seller-owned digital AUTO_VAULT products whose sellable stock
 * is backed by `seller_codes` (IN_STOCK) rather than platform `inventory_codes`.
 */
export function isSellerAutoVaultProduct(prod: StoreProductStockLike | null | undefined): boolean {
  if (!prod) return false;
  const prodId = String(prod.id || '').trim();
  const isSellerOwned = Boolean(prod.seller_id || prodId.startsWith('sprod_'));
  if (!isSellerOwned) return false;
  return !isPhysicalOrManualProduct(prod);
}

/**
 * Returns true for seller-owned or physical/manual-delivery products whose stock
 * is managed on the product record itself rather than the platform auto-code pool.
 */
export function isSellerOrManualProduct(prod: StoreProductStockLike | null | undefined): boolean {
  if (!prod) return false;
  const prodId = String(prod.id || '').trim();
  const isSellerOwned = Boolean(prod.seller_id || prodId.startsWith('sprod_'));
  return isSellerOwned || isPhysicalOrManualProduct(prod);
}

/**
 * P2.1: Computes explicit, non-overlapping stock metrics across 3 distinct scopes:
 * 1) Platform Code Vault (`inventory_codes`, status='AVAILABLE' | 'RESERVED'/'HOLD' | 'SOLD')
 * 2) Seller AUTO_VAULT Digital Codes (`seller_codes` IN_STOCK/SOLD on active seller AUTO_VAULT listings)
 * 3) Manual / Physical Product Units (tracked separately as units, NEVER summed into code counts)
 * Does NOT mutate any product's raw `stock_quantity`.
 */
export function computeInventoryScopeBreakdown(
  products: StoreProductStockLike[],
  inventory: InventorySkuLike[]
): InventoryScopeBreakdown {
  let platformAvailableCodes = 0;
  let platformReservedCodes = 0;
  let platformSoldCodes = 0;

  for (const item of inventory || []) {
    if (!item) continue;
    const st = String(item.status || '').trim().toUpperCase();
    if (st === 'AVAILABLE') platformAvailableCodes += 1;
    else if (st === 'SOLD') platformSoldCodes += 1;
    else if (st === 'RESERVED' || st === 'HOLD') platformReservedCodes += 1;
  }

  let platformPackageCount = 0;
  let sellerAutoVaultPackageCount = 0;
  let sellerAutoVaultAvailableCodes = 0;
  let sellerAutoVaultSoldCodes = 0;
  let manualOrPhysicalPackageCount = 0;
  let manualOrPhysicalUnits = 0;

  const validProducts = (products || []).filter((p) => Boolean(p && p.id && !String(p.id).startsWith('ut_')));
  for (const p of validProducts) {
    if (p.deleted_at) continue;
    const isInactive = p.is_active === false || p.is_active === 0 || p.is_paused === true || p.is_paused === 1;
    const statusUp = String(p.status || '').trim().toUpperCase();
    const isRejectedOrDeleted = statusUp === 'REJECTED' || statusUp === 'DELETED' || statusUp === 'SUSPENDED';

    if (isPhysicalOrManualProduct(p)) {
      manualOrPhysicalPackageCount += 1;
      if (!isInactive && !isRejectedOrDeleted) {
        manualOrPhysicalUnits += Math.max(0, Number(p.stock_quantity ?? 0) || 0);
      }
    } else if (isSellerAutoVaultProduct(p)) {
      sellerAutoVaultPackageCount += 1;
      if (!isInactive && !isRejectedOrDeleted) {
        const avail = p.in_stock_count !== undefined && p.in_stock_count !== null
          ? Number(p.in_stock_count)
          : Number(p.stock_quantity ?? 0);
        sellerAutoVaultAvailableCodes += Math.max(0, avail || 0);
        sellerAutoVaultSoldCodes += Math.max(0, Number(p.sold_count ?? 0) || 0);
      }
    } else {
      platformPackageCount += 1;
    }
  }

  return {
    totalPackages: validProducts.length,
    platformPackageCount,
    platformAvailableCodes,
    platformReservedCodes,
    platformSoldCodes,
    sellerAutoVaultPackageCount,
    sellerAutoVaultAvailableCodes,
    sellerAutoVaultSoldCodes,
    manualOrPhysicalPackageCount,
    manualOrPhysicalUnits,
  };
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
