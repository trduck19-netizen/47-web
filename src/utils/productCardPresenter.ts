/**
 * Unified Storefront Product Card Presenter (SSOT for Home, Flash Sale, Store Grid/List, ProductCard,
 * ProductDetailModal, and CartDrawerModal).
 *
 * Trust Badge Evidence Contract (Muse #6 / 06-12):
 * - NEVER infer "Mall" from `seller_slug`, `product_type === 'physical'`, or missing `seller_id`.
 * - "Mall" requires explicit server-backed `is_official === true` (from real product -> official seller owner).
 * - "Verified" requires explicit server-backed `seller_verified === true` or `seller_status === 'ACTIVE'`
 *   (strictly excluding `seller_verified === false` and non-ACTIVE statuses such as `TRIAL`, `PENDING`, `SUSPENDED`, `REJECTED`).
 * - Missing or unverified owner metadata hides the certification badge (`null`).
 * - Custom seller promotional labels are separated into `promoBadge` with distinct styling so they never impersonate platform certification.
 */

import { resolveProductFulfillmentAndEscrow, pickPolicyText } from './fulfillmentAndEscrowPolicy';
import { formatCore } from './textUtils';
import { resolveBcp47Locale } from './formatUtils';
import { translateForLanguage } from '../context/LanguageContext';
import { normalizeAsciiLower } from './asciiNormalize';

export interface TrustBadgeEvidenceLike {
  seller_id?: string | null;
  seller_slug?: string | null;
  seller_status?: string | null;
  seller_verified?: boolean | null;
  is_official?: boolean | null;
}

export interface ProductCardDataLike extends TrustBadgeEvidenceLike {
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
  seller_name?: string | null;
  industry?: string | null;
}

export interface StorefrontTrustBadge {
  label: string;
  tone: 'mall' | 'verified';
}

export interface ProductCardPresentation {
  isPhysical: boolean;
  isExternalLink: boolean;
  isOutOfStock: boolean;
  /** Platform-verified trust certification (`Mall` or `Verified`), or `null` when evidence is absent/unverified. */
  trustBadge: StorefrontTrustBadge | null;
  /** Optional custom non-certification promotional badge set by the seller, visually distinct from `trustBadge`. */
  promoBadge: string | null;
  fulfillmentBadge: string;
  escrowShortBadge: string;
  discountPercent: number;
  formattedCurrentPrice: string;
  formattedOriginalPrice: string | null;
  actionLabel: string;
  actionKind: 'out_of_stock' | 'select_package' | 'add_to_cart' | 'buy_now' | 'external_redirect';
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

const GENERIC_OR_CERT_BADGES = new Set([
  'hang so',
  'hang vat ly',
  'digital goods',
  'physical goods',
  'other',
  'pack',
  'mall',
  'verified',
  'da xac minh',
  'da xac thuc',
  'uy tin',
  'official',
  'chinh hang',
]);

const NON_VERIFIED_SELLER_STATUSES = new Set([
  'TRIAL',
  'PENDING',
  'PENDING_REVIEW',
  'SUSPENDED',
  'REJECTED',
  'BANNED',
  'INACTIVE',
]);

export function resolveStorefrontTrustBadge(
  input: TrustBadgeEvidenceLike | null | undefined,
  language: string
): StorefrontTrustBadge | null {
  if (!input) return null;
  const normalizedStatus = String(input.seller_status || '').trim().toUpperCase();

  // 1. Official platform Mall ONLY when explicitly proven by server-derived `is_official === true`
  //    (never inferred from `seller_slug`, `isPhysical`, or bare fallback `seller_id`).
  if (input.is_official === true) {
    if (normalizedStatus && NON_VERIFIED_SELLER_STATUSES.has(normalizedStatus)) {
      return null;
    }
    return { label: 'Mall', tone: 'mall' };
  }

  // 2. Explicit exclusion ALWAYS evaluated BEFORE positive checks so `seller_verified === false`
  //    or non-ACTIVE seller status (e.g. TRIAL / PENDING / SUSPENDED) can never leak a Verified badge.
  if (input.seller_verified === false) {
    return null;
  }
  if (normalizedStatus && NON_VERIFIED_SELLER_STATUSES.has(normalizedStatus)) {
    return null;
  }

  // 3. Verified partner seller ONLY when backed by explicit server evidence (`seller_verified === true` or `ACTIVE`).
  if (input.seller_verified === true || normalizedStatus === 'ACTIVE') {
    return {
      label: translateForLanguage(language, 'productCard.verified'),
      tone: 'verified',
    };
  }

  // 4. Missing or incomplete owner/status evidence -> hide certification badge cleanly.
  return null;
}

export function resolveStorefrontPromoBadge(rawBadgeInput: string | null | undefined): string | null {
  const rawBadge = String(rawBadgeInput || '').trim();
  if (!rawBadge) return null;
  if (GENERIC_OR_CERT_BADGES.has(normalizeAsciiLower(rawBadge))) return null;
  return rawBadge;
}

/**
 * Resolves the certification badge for a Cart store group strictly from real product -> seller owner
 * evidence (never from fallback `sellerId = 'seller_universal_mall'` or `sellerSlug`).
 * Does NOT affect checkout grouping or billing rules.
 */
export function resolveCartStoreTrustBadge(
  items: Array<{
    productId: string;
    trustOwnerSellerId?: string;
    sellerStatus?: string;
    sellerVerified?: boolean;
    isOfficial?: boolean;
  }>,
  catalogProducts: ProductCardDataLike[],
  language: string
): StorefrontTrustBadge | null {
  if (!Array.isArray(items) || items.length === 0) return null;
  const catalogById = new Map<string, ProductCardDataLike>();
  for (const p of catalogProducts || []) {
    if (p && p.id) catalogById.set(String(p.id), p);
  }

  let resolvedBadge: StorefrontTrustBadge | null = null;
  for (const item of items) {
    const pid = String(item.productId || '').trim();
    const catalogProd = pid ? catalogById.get(pid) : undefined;
    const hasServerItemEvidence =
      item.isOfficial !== undefined ||
      item.sellerVerified !== undefined ||
      item.sellerStatus !== undefined;

    const evidence: TrustBadgeEvidenceLike = hasServerItemEvidence
      ? {
          seller_id: item.trustOwnerSellerId,
          seller_status: item.sellerStatus,
          seller_verified: item.sellerVerified,
          is_official: item.isOfficial,
        }
      : catalogProd
        ? {
            seller_id: catalogProd.seller_id,
            seller_status: catalogProd.seller_status,
            seller_verified: catalogProd.seller_verified,
            is_official: catalogProd.is_official,
          }
        : {};

    const itemBadge = resolveStorefrontTrustBadge(evidence, language);
    if (!itemBadge) return null;
    if (!resolvedBadge) {
      resolvedBadge = itemBadge;
    } else if (resolvedBadge.tone !== itemBadge.tone) {
      return null;
    }
  }
  return resolvedBadge;
}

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
    return `${safeVal.toLocaleString(resolveBcp47Locale(options.language))} ${unit}`;
  }
  if (options.formatCurrency) {
    return options.formatCurrency(safeVal, options.language);
  }
  return formatCore(safeVal, options.language);
}

export function presentStorefrontProductCard(
  product: ProductCardDataLike,
  options: PresentProductCardOptions
): ProductCardPresentation {
  const policy = resolveProductFulfillmentAndEscrow(product, 'CORE_WALLET');
  const isPhysical = policy.isPhysical;
  const isExternalLink = policy.fulfillment.code === 'DIGITAL_EXTERNAL_LINK';

  const stock =
    typeof options.effectiveStock === 'number'
      ? options.effectiveStock
      : Number(product.stock_quantity ?? 0);
  const isOutOfStock = isExternalLink ? false : stock <= 0;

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

  const trustBadge = resolveStorefrontTrustBadge(product, options.language);
  const promoBadge = resolveStorefrontPromoBadge(product.badge);

  const formattedCurrentPrice = formatUnifiedStorefrontPrice(currentPrice, options);
  const formattedOriginalPrice =
    originalPrice > currentPrice ? formatUnifiedStorefrontPrice(originalPrice, options) : null;

  let actionKind: ProductCardPresentation['actionKind'];
  let actionLabel: string;
  if (isExternalLink) {
    actionKind = 'external_redirect';
    actionLabel = translateForLanguage(options.language, 'externalLink.viewAtExternal');
  } else if (isOutOfStock) {
    actionKind = 'out_of_stock';
    actionLabel = translateForLanguage(options.language, 'productCard.outOfStock');
  } else if (options.hasMultiplePackages) {
    actionKind = 'select_package';
    actionLabel = translateForLanguage(options.language, 'productCard.choosePackage');
  } else if (options.buttonBehavior === 'add_to_cart') {
    actionKind = 'add_to_cart';
    actionLabel = translateForLanguage(options.language, 'productCard.addToCart');
  } else {
    actionKind = 'buy_now';
    actionLabel = options.isFlashSaleLive
      ? translateForLanguage(options.language, 'productCard.flashBuy')
      : translateForLanguage(options.language, 'productCard.buyNow');
  }

  return {
    isPhysical,
    isExternalLink,
    isOutOfStock,
    trustBadge,
    promoBadge,
    fulfillmentBadge: pickPolicyText(policy.fulfillment.badge, options.language),
    escrowShortBadge: pickPolicyText(policy.escrow.shortBadge, options.language),
    discountPercent,
    formattedCurrentPrice,
    formattedOriginalPrice,
    actionLabel,
    actionKind,
  };
}
