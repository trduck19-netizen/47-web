/**
 * Unified Storefront Product Card Presenter (SSOT for Home, Flash Sale, Store Grid/List, and ProductCard).
 * Guarantees identical trust badge rules, fulfillment chip, currency formatting, and honest CTA labels
 * for the same product across all listing surfaces.
 */

import { resolveProductFulfillmentAndEscrow, pickPolicyText } from './fulfillmentAndEscrowPolicy';
import { formatCore } from './textUtils';

export interface ProductCardDataLike {
  id: string;
  title: string;
  current_price?: number;
  original_price?: number;
  discount_percent?: number;
  stock_quantity?: number;
  sold_count?: number;
  virtual_sold_count?: number;
  product_type?: string | null;
  fulfillment_mode?: string | null;
  delivery_type?: string | null;
  warranty_type?: string | null;
  warranty_hours?: number | null;
  billing_mode?: string | null;
  billing_interval_hours?: number | null;
  badge?: string | null;
  seller_id?: string | null;
  seller_name?: string | null;
  is_official?: boolean;
  industry?: string | null;
}

export interface ProductCardPresentation {
  isPhysical: boolean;
  isOutOfStock: boolean;
  trustBadge: {
    label: string;
    tone: 'mall' | 'verified';
  };
  fulfillmentBadge: string;
  escrowShortBadge: string;
  discountPercent: number;
  formattedCurrentPrice: string;
  formattedOriginalPrice: string | null;
  actionLabel: string;
  actionKind: 'out_of_stock' | 'select_package' | 'add_to_cart' | 'buy_now';
}

export interface PresentProductCardOptions {
  language: string;
  currencyMode?: string;
  coreUnitName?: string;
  formatCurrency: (amount: number, lang?: any) => string;
  effectivePrice?: number;
  effectiveOriginalPrice?: number;
  effectiveStock?: number;
  hasMultiplePackages?: boolean;
  /** Whether the button directly adds to cart or initiates direct buy/checkout. */
  buttonBehavior: 'add_to_cart' | 'buy_now';
  isFlashSaleLive?: boolean;
}

const GENERIC_CATEGORY_BADGES = new Set([
  'hàng số',
  'hàng vật lý',
  'digital goods',
  'physical goods',
  'other',
  'pack',
]);

export function formatUnifiedStorefrontPrice(
  amount: number,
  options: {
    currencyMode?: string;
    coreUnitName?: string;
    language: string;
    formatCurrency: (val: number, lang?: any) => string;
  }
): string {
  const safeVal = Number(amount) || 0;
  if (options.currencyMode === 'CORE') {
    const unit = options.coreUnitName || 'Core';
    return `${safeVal.toLocaleString(options.language === 'en' ? 'en-US' : 'vi-VN')} ${unit}`;
  }
  if (options.formatCurrency) {
    return options.formatCurrency(safeVal, options.language);
  }
  return formatCore(safeVal);
}

export function presentStorefrontProductCard(
  product: ProductCardDataLike,
  options: PresentProductCardOptions
): ProductCardPresentation {
  const isEn = options.language === 'en';
  const policy = resolveProductFulfillmentAndEscrow(product, 'CORE_WALLET');
  const isPhysical = policy.isPhysical;

  const stock =
    typeof options.effectiveStock === 'number'
      ? options.effectiveStock
      : Number(product.stock_quantity ?? 0);
  const isOutOfStock = stock <= 0;

  const currentPrice =
    typeof options.effectivePrice === 'number'
      ? options.effectivePrice
      : Number(product.current_price ?? 0);
  const originalPrice =
    typeof options.effectiveOriginalPrice === 'number'
      ? options.effectiveOriginalPrice
      : Number(product.original_price ?? currentPrice);

  const discountPercent =
    originalPrice > currentPrice && originalPrice > 0
      ? Math.round(((originalPrice - currentPrice) / originalPrice) * 100)
      : Math.max(0, Number(product.discount_percent || 0));

  // Unified trust badge rule: NEVER depends on which page renders the card!
  // Platform official / physical mall listings -> "Mall"
  // Approved third-party seller digital packages -> custom non-category badge or "Verified" / "Uy tín"
  const isOfficialMall =
    isPhysical ||
    Boolean(product.is_official) ||
    !product.seller_id ||
    product.seller_id === 'seller_universal_mall';

  const rawBadge = String(product.badge || '').trim();
  const hasCustomBadge =
    rawBadge.length > 0 && !GENERIC_CATEGORY_BADGES.has(rawBadge.toLowerCase());

  const trustBadge: ProductCardPresentation['trustBadge'] = isOfficialMall
    ? { label: 'Mall', tone: 'mall' }
    : {
        label: hasCustomBadge ? rawBadge : isEn ? 'Verified' : 'Uy tín',
        tone: 'verified',
      };

  const formattedCurrentPrice = formatUnifiedStorefrontPrice(currentPrice, options);
  const formattedOriginalPrice =
    originalPrice > currentPrice ? formatUnifiedStorefrontPrice(originalPrice, options) : null;

  let actionKind: ProductCardPresentation['actionKind'];
  let actionLabel: string;
  if (isOutOfStock) {
    actionKind = 'out_of_stock';
    actionLabel = isEn ? 'Out of Stock' : 'Hết hàng';
  } else if (options.hasMultiplePackages) {
    actionKind = 'select_package';
    actionLabel = isEn ? 'Choose Package' : 'Chọn gói';
  } else if (options.buttonBehavior === 'add_to_cart') {
    actionKind = 'add_to_cart';
    actionLabel = isEn ? 'Add to Cart' : 'Thêm vào giỏ';
  } else {
    actionKind = 'buy_now';
    actionLabel = options.isFlashSaleLive
      ? isEn
        ? 'Flash Buy'
        : 'Săn Sale'
      : isEn
        ? 'Buy Now'
        : 'Mua ngay';
  }

  return {
    isPhysical,
    isOutOfStock,
    trustBadge,
    fulfillmentBadge: pickPolicyText(policy.fulfillment.badge, options.language),
    escrowShortBadge: pickPolicyText(policy.escrow.shortBadge, options.language),
    discountPercent,
    formattedCurrentPrice,
    formattedOriginalPrice,
    actionLabel,
    actionKind,
  };
}
