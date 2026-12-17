/**
 * Single Source of Truth (SSOT) for Product Fulfillment Speed, Package Warranty/Validity,
 * and Escrow Protection Policy across Home, Store, Cards, ProductDetailModal,
 * MallGuaranteeModal, and Checkout (VI & EN).
 *
 * Strictly separates three concepts so surfaces never contradict each other:
 * 1. Fulfillment speed (AUTO_VAULT vs MANUAL_ON_DEMAND vs SUPPLIER_API vs PHYSICAL_COURIER)
 * 2. Package validity / warranty (warranty_hours / warranty_type / billing_interval_hours)
 * 3. Payment escrow window (48h digital / 168h physical for Core Wallet Escrow vs non-escrow direct methods)
 */

import { translateForLanguage } from '../context/LanguageContext';

export type FulfillmentPolicyCode =
  | 'DIGITAL_AUTO_INSTANT'
  | 'DIGITAL_MANUAL'
  | 'DIGITAL_SUPPLIER_API'
  | 'DIGITAL_EXTERNAL_LINK'
  | 'PHYSICAL_COURIER';

export type PaymentEscrowMethod =
  | 'CORE_WALLET'
  | 'DIRECT_SEPAY'
  | 'DIRECT_MOMO'
  | 'DIRECT_CRYPTO'
  | 'DIRECT_ALIPAY'
  | 'PEER_DIRECT';

export interface ProductPolicyInput {
  product_type?: string | null;
  fulfillment_mode?: string | null;
  delivery_type?: string | null;
  warranty_type?: string | null;
  warranty_hours?: number | null;
  warranty_text?: string | null;
  billing_mode?: string | null;
  billing_interval_hours?: number | null;
}

export interface LocalizedText {
  vi: string;
  en: string;
  i18nKey?: string;
  i18nParams?: Record<string, string | number>;
}

export interface ResolvedProductPolicy {
  isPhysical: boolean;
  fulfillment: {
    code: FulfillmentPolicyCode;
    badge: LocalizedText;
    headline: LocalizedText;
    detail: LocalizedText;
    etaLabel: LocalizedText;
  };
  escrow: {
    eligible: boolean;
    hours: number;
    shortBadge: LocalizedText;
    headline: LocalizedText;
    detail: LocalizedText;
    policyPathVi: string;
    policyPathEn: string;
  };
  warranty: {
    hasExplicitWarranty: boolean;
    label: LocalizedText;
  };
}

export function resolveFulfillmentPolicyCode(product?: ProductPolicyInput | null): FulfillmentPolicyCode {
  if (!product) return 'DIGITAL_AUTO_INSTANT';
  const fMode = String(product.fulfillment_mode || '').toUpperCase().trim();
  const dType = String(product.delivery_type || '').toUpperCase().trim();
  if (fMode === 'EXTERNAL_LINK' || dType === 'EXTERNAL') {
    return 'DIGITAL_EXTERNAL_LINK';
  }
  if (String(product.product_type || '').toLowerCase() === 'physical') {
    return 'PHYSICAL_COURIER';
  }

  if (fMode === 'SUPPLIER_API' || fMode === 'API_SUPPLIER' || dType === 'API') {
    return 'DIGITAL_SUPPLIER_API';
  }
  if (
    fMode === 'MANUAL_ON_DEMAND' ||
    fMode === 'MANUAL_SERVICE' ||
    fMode === 'MANUAL' ||
    dType === 'MANUAL' ||
    dType === 'ON_DEMAND'
  ) {
    return 'DIGITAL_MANUAL';
  }
  return 'DIGITAL_AUTO_INSTANT';
}

export function resolveProductFulfillmentAndEscrow(
  product?: ProductPolicyInput | null,
  paymentMethod: PaymentEscrowMethod = 'CORE_WALLET'
): ResolvedProductPolicy {
  const code = resolveFulfillmentPolicyCode(product);
  const isPhysical = code === 'PHYSICAL_COURIER';

  const fulfillmentMap: Record<FulfillmentPolicyCode, ResolvedProductPolicy['fulfillment']> = {
    DIGITAL_AUTO_INSTANT: {
      code: 'DIGITAL_AUTO_INSTANT',
      badge: { vi: 'Instant Auto', en: 'Instant Auto', i18nKey: 'productPolicy.fulfillment.autoInstant.badge' },
      headline: { vi: 'INSTANT AUTO DELIVERY', en: 'INSTANT AUTO DELIVERY', i18nKey: 'productPolicy.fulfillment.autoInstant.headline' },
      detail: {
        vi: 'Automatic code delivery to your account right after payment',
        en: 'Automatic code delivery to your account right after payment',
        i18nKey: 'productPolicy.fulfillment.autoInstant.detail',
      },
      etaLabel: { vi: 'Instant (automated)', en: 'Instant (automated)', i18nKey: 'productPolicy.fulfillment.autoInstant.eta' },
    },
    DIGITAL_MANUAL: {
      code: 'DIGITAL_MANUAL',
      badge: { vi: 'Manual Fulfillment', en: 'Manual Fulfillment', i18nKey: 'productPolicy.fulfillment.manual.badge' },
      headline: { vi: 'ON-DEMAND PROCESSING', en: 'ON-DEMAND PROCESSING', i18nKey: 'productPolicy.fulfillment.manual.headline' },
      detail: {
        vi: 'Seller verifies and delivers manually within ~5–15 minutes',
        en: 'Seller verifies and delivers manually within ~5–15 minutes',
        i18nKey: 'productPolicy.fulfillment.manual.detail',
      },
      etaLabel: { vi: '5–15 min (seller processed)', en: '5–15 min (seller processed)', i18nKey: 'productPolicy.fulfillment.manual.eta' },
    },
    DIGITAL_SUPPLIER_API: {
      code: 'DIGITAL_SUPPLIER_API',
      badge: { vi: 'Supplier Auto', en: 'Supplier Auto', i18nKey: 'productPolicy.fulfillment.supplierApi.badge' },
      headline: { vi: 'SUPPLIER AUTO DELIVERY', en: 'SUPPLIER AUTO DELIVERY', i18nKey: 'productPolicy.fulfillment.supplierApi.headline' },
      detail: {
        vi: 'Fulfilled automatically via verified supplier API in 0–2 minutes',
        en: 'Fulfilled automatically via verified supplier API in 0–2 minutes',
        i18nKey: 'productPolicy.fulfillment.supplierApi.detail',
      },
      etaLabel: { vi: '0–2 min (supplier API)', en: '0–2 min (supplier API)', i18nKey: 'productPolicy.fulfillment.supplierApi.eta' },
    },
    DIGITAL_EXTERNAL_LINK: {
      code: 'DIGITAL_EXTERNAL_LINK',
      badge: { vi: 'External Link', en: 'External Link', i18nKey: 'externalLink.badgeLabel' },
      headline: { vi: 'PARTNER CHECKOUT', en: 'PARTNER CHECKOUT', i18nKey: 'externalLink.headline' },
      detail: {
        vi: 'Redirects directly to the partner marketplace listing',
        en: 'Redirects directly to the partner marketplace listing',
        i18nKey: 'externalLink.detail',
      },
      etaLabel: { vi: 'Opens partner site ↗', en: 'Opens partner site ↗', i18nKey: 'externalLink.eta' },
    },
    PHYSICAL_COURIER: {
      code: 'PHYSICAL_COURIER',
      badge: { vi: 'Nationwide Ship', en: 'Nationwide Ship', i18nKey: 'productPolicy.fulfillment.physicalCourier.badge' },
      headline: { vi: 'NATIONWIDE SHIPPING', en: 'NATIONWIDE SHIPPING', i18nKey: 'productPolicy.fulfillment.physicalCourier.headline' },
      detail: {
        vi: 'Packed and delivered via nationwide courier in 1–3 business days',
        en: 'Packed and delivered via nationwide courier in 1–3 business days',
        i18nKey: 'productPolicy.fulfillment.physicalCourier.detail',
      },
      etaLabel: { vi: '1–3 business days', en: '1–3 business days', i18nKey: 'productPolicy.fulfillment.physicalCourier.eta' },
    },
  };

  let escrow: ResolvedProductPolicy['escrow'];
  if (code === 'DIGITAL_EXTERNAL_LINK') {
    escrow = {
      eligible: false,
      hours: 0,
      shortBadge: { vi: 'Partner site', en: 'Partner site', i18nKey: 'externalLink.escrowShortBadge' },
      headline: { vi: 'Checkout on partner marketplace', en: 'Checkout on partner marketplace', i18nKey: 'externalLink.escrowHeadline' },
      detail: {
        vi: 'Payment and fulfillment are completed directly on the partner site.',
        en: 'Payment and fulfillment are completed directly on the partner site.',
        i18nKey: 'externalLink.escrowDetail',
      },
      policyPathVi: '/chinh-sach-cung-cap-va-hoan-tien',
      policyPathEn: '/en/delivery-and-refund-policy',
    };
  } else if (
    paymentMethod === 'DIRECT_SEPAY' ||
    paymentMethod === 'DIRECT_MOMO' ||
    paymentMethod === 'DIRECT_CRYPTO' ||
    paymentMethod === 'DIRECT_ALIPAY'
  ) {
    escrow = {
      eligible: false,
      hours: 0,
      shortBadge: { vi: 'Direct to Shop', en: 'Direct to Shop', i18nKey: 'productPolicy.escrow.directShop.shortBadge' },
      headline: { vi: 'Direct-to-shop settlement', en: 'Direct-to-shop settlement', i18nKey: 'productPolicy.escrow.directShop.headline' },
      detail: {
        vi: 'Payments made directly to a shop gateway are outside Core Wallet escrow. Review eligibility in our Delivery & Refund Policy.',
        en: 'Payments made directly to a shop gateway are outside Core Wallet escrow. Review eligibility in our Delivery & Refund Policy.',
        i18nKey: 'productPolicy.escrow.directShop.detail',
      },
      policyPathVi: '/chinh-sach-cung-cap-va-hoan-tien',
      policyPathEn: '/en/delivery-and-refund-policy',
    };
  } else if (paymentMethod === 'PEER_DIRECT') {
    escrow = {
      eligible: false,
      hours: 0,
      shortBadge: { vi: 'Direct Peer 0₫', en: 'Direct Peer 0₫', i18nKey: 'productPolicy.escrow.peerDirect.shortBadge' },
      headline: { vi: 'Non-custodial 0₫ direct trade', en: 'Non-custodial 0₫ direct trade', i18nKey: 'productPolicy.escrow.peerDirect.headline' },
      detail: {
        vi: 'The platform does not collect or hold escrow funds for 0₫ direct peer trades.',
        en: 'The platform does not collect or hold escrow funds for 0₫ direct peer trades.',
        i18nKey: 'productPolicy.escrow.peerDirect.detail',
      },
      policyPathVi: '/chinh-sach-cung-cap-va-hoan-tien',
      policyPathEn: '/en/delivery-and-refund-policy',
    };
  } else if (isPhysical) {
    escrow = {
      eligible: true,
      hours: 168,
      shortBadge: { vi: '168h Core Escrow', en: '168h Core Escrow', i18nKey: 'productPolicy.escrow.physical168h.shortBadge' },
      headline: { vi: '168H ESCROW (CORE WALLET)', en: '168H ESCROW (CORE WALLET)', i18nKey: 'productPolicy.escrow.physical168h.headline' },
      detail: {
        vi: '168-hour (7-day) buyer protection hold for physical orders paid via Core Wallet',
        en: '168-hour (7-day) buyer protection hold for physical orders paid via Core Wallet',
        i18nKey: 'productPolicy.escrow.physical168h.detail',
      },
      policyPathVi: '/chinh-sach-cung-cap-va-hoan-tien',
      policyPathEn: '/en/delivery-and-refund-policy',
    };
  } else {
    escrow = {
      eligible: true,
      hours: 48,
      shortBadge: { vi: '48h Core Escrow', en: '48h Core Escrow', i18nKey: 'productPolicy.escrow.digital48h.shortBadge' },
      headline: { vi: '48H ESCROW (CORE WALLET)', en: '48H ESCROW (CORE WALLET)', i18nKey: 'productPolicy.escrow.digital48h.headline' },
      detail: {
        vi: '48-hour buyer protection hold on digital orders paid via Core Wallet',
        en: '48-hour buyer protection hold on digital orders paid via Core Wallet',
        i18nKey: 'productPolicy.escrow.digital48h.detail',
      },
      policyPathVi: '/chinh-sach-cung-cap-va-hoan-tien',
      policyPathEn: '/en/delivery-and-refund-policy',
    };
  }

  const wHoursRaw = product?.warranty_hours;
  const wHours = Number(wHoursRaw || 0);
  const wType = String(product?.warranty_type || '').trim();
  const wTypeUpper = wType.toUpperCase();
  const isExplicitNoWarranty =
    (wHoursRaw !== undefined && wHoursRaw !== null && Number(wHoursRaw) === 0) ||
    wTypeUpper === 'NONE' ||
    wTypeUpper === '0H';
  const bMode = String(product?.billing_mode || '').toUpperCase();
  const bHours = Number(product?.billing_interval_hours || 0);

  let warrantyLabel: LocalizedText;
  let hasExplicitWarranty = false;
  if (bMode === 'PREPAID_CYCLE' || bMode === 'POSTPAID_DAILY') {
    hasExplicitWarranty = true;
    const cycleHrs = bHours > 0 ? bHours : 24;
    warrantyLabel = {
      vi: `Billing cycle every ${cycleHrs}h`,
      en: `Billing cycle every ${cycleHrs}h`,
      i18nKey: 'productPolicy.warranty.billingCycle',
      i18nParams: { hours: cycleHrs },
    };
  } else if (isExplicitNoWarranty) {
    hasExplicitWarranty = false;
    warrantyLabel = {
      vi: 'No Warranty',
      en: 'No Warranty',
      i18nKey: 'sfModulesExt.psNoWarranty',
    };
  } else if (wHours > 0) {
    hasExplicitWarranty = true;
    warrantyLabel = {
      vi: `${wHours}h package warranty`,
      en: `${wHours}h package warranty`,
      i18nKey: 'productPolicy.warranty.packageHours',
      i18nParams: { hours: wHours },
    };
  } else if (wType) {
    hasExplicitWarranty = true;
    warrantyLabel = {
      vi: `${wType} warranty`,
      en: `${wType} warranty`,
      i18nKey: 'productPolicy.warranty.typed',
      i18nParams: { type: wType },
    };
  } else if (product?.warranty_text && String(product.warranty_text).trim()) {
    hasExplicitWarranty = true;
    const txt = String(product.warranty_text).trim();
    warrantyLabel = { vi: txt, en: txt };
  } else {
    warrantyLabel = {
      vi: isPhysical ? 'Platform return & dispute policy' : 'Verify code within 48h escrow window',
      en: isPhysical ? 'Platform return & dispute policy' : 'Verify code within 48h escrow window',
      i18nKey: isPhysical ? 'productPolicy.warranty.physicalDefault' : 'productPolicy.warranty.digitalDefault',
    };
  }

  return {
    isPhysical,
    fulfillment: fulfillmentMap[code],
    escrow,
    warranty: {
      hasExplicitWarranty,
      label: warrantyLabel,
    },
  };
}

export function pickPolicyText(text: LocalizedText, language: string): string {
  const norm = String(language || 'vi').trim().toLowerCase().split(/[-_]/)[0];
  if (norm === 'en') return text.en;
  if (text.i18nKey) {
    const translated = translateForLanguage(norm, text.i18nKey, text.i18nParams);
    if (translated && translated !== text.i18nKey) {
      return translated;
    }
  }
  if (norm === 'vi') return text.vi || text.en;
  return text.en || text.vi;
}
