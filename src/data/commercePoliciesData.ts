/**
 * Universal Mall — 5 Independent MOIT-Compliant E-Commerce Policies Dataset (VI & EN)
 *
 * Aligned with Vietnam Decree 52/2013/ND-CP & Decree 85/2021/ND-CP and Universal Mall's live mechanics:
 * 1. pricing              -> /chinh-sach-gia                 (/pricing-policy)
 * 2. payment              -> /chinh-sach-thanh-toan          (/payment-policy)
 * 3. delivery_refund      -> /chinh-sach-cung-cap-hoan-tien  (/delivery-refund-policy)
 * 4. complaint            -> /chinh-sach-khieu-nai           (/complaint-policy)
 * 5. service_restrictions -> /dieu-kien-han-che-cung-cap     (/service-restrictions)
 * (Policy #6 "Online Support" already lives at /ho-tro & alias /ho-tro-truc-tuyen.)
 */

import {
  buildLegalOfflineHtml,
  interpolateLegalTokens,
  type LegalArticle,
  type LegalBrandVars,
  type LegalCmsOverride,
  type LegalDocumentBundle,
  type LegalFaqItem,
  type LegalLang,
  type RawLegalArticleSpec,
  type RawLegalFaqSpec,
} from './legalTypes';

export type CommercePolicyType =
  | 'pricing'
  | 'payment'
  | 'delivery_refund'
  | 'complaint'
  | 'service_restrictions';

export const ALL_COMMERCE_POLICY_TYPES: CommercePolicyType[] = [
  'pricing',
  'payment',
  'delivery_refund',
  'complaint',
  'service_restrictions',
];

export interface CommercePolicyMeta {
  type: CommercePolicyType;
  canonicalPathVi: string;
  aliasPaths: string[];
  downloadPrefix: string;
  storageKey: string;
  titleVi: string;
  titleEn: string;
  introVi: string;
  introEn: string;
  quickSummaryVi: string;
  quickSummaryEn: string;
  notesVi: string[];
  notesEn: string[];
  articles: RawLegalArticleSpec[];
  faqs: RawLegalFaqSpec[];
}

export const DEFAULT_COMMERCE_POLICY_VERSION = 'v2.0';
export const DEFAULT_COMMERCE_POLICY_DATE = '2026-12-05';
export const DEFAULT_COMMERCE_POLICY_UPDATED_VI = 'December 2026';
export const DEFAULT_COMMERCE_POLICY_UPDATED_EN = 'December 2026';

export const COMMERCE_POLICIES_CATALOG: Record<CommercePolicyType, CommercePolicyMeta> = {
  pricing: {
    type: 'pricing',
    canonicalPathVi: '/chinh-sach-gia',
    aliasPaths: ['/pricing-policy'],
    downloadPrefix: 'pricing-policy',
    storageKey: 'wcg_legal_acceptance_pricing_v2',
    titleVi: 'Pricing & Fee Policy',
    titleEn: 'Pricing & Fee Policy',
    introVi: 'Transparent pricing principles, courier shipping fees, platform commissions, 2-tier voucher rules, and tax obligations on {brandName}.',
    introEn: 'Transparent pricing principles, courier shipping fees, platform commissions, 2-tier voucher rules, and tax obligations on {brandName}.',
    quickSummaryVi: 'All items on {brandName} display transparent prices in VND (or {coreUnitName}), itemizing shipping fees and voucher discounts clearly before order confirmation with zero hidden surcharges.',
    quickSummaryEn: 'All items on {brandName} display transparent prices in VND (or {coreUnitName}), itemizing shipping fees and voucher discounts clearly before order confirmation with zero hidden surcharges.',
    notesVi: [
      'The final payable total (Subtotal + Shipping - Vouchers) is always itemized transparently before you confirm checkout.',
      'Physical shipping fees are calculated automatically via GHTK, GHN, and Viettel Post; digital AUTO_VAULT items incur 0 VND shipping.',
      'Each order stacks up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher.',
      'Sellers are strictly prohibited from inflating base prices to fabricate misleading discounts.',
    ],
    notesEn: [
      'The final payable total (Subtotal + Shipping - Vouchers) is always itemized transparently before you confirm checkout.',
      'Physical shipping fees are calculated automatically via GHTK, GHN, and Viettel Post; digital AUTO_VAULT items incur 0 VND shipping.',
      'Each order stacks up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher.',
      'Sellers are strictly prohibited from inflating base prices to fabricate misleading discounts.',
    ],
    articles: [
      {
        index: 1,
        id: 'pricing-section-1',
        titleVi: 'Public & Transparent Pricing Principles',
        titleEn: 'Public & Transparent Pricing Principles',
        summaryVi: 'Clear VND / {coreUnitName} pricing matching across catalog cards, variant pickers, and checkout.',
        summaryEn: 'Clear VND / {coreUnitName} pricing matching across catalog cards, variant pickers, and checkout.',
        clausesVi: [
          'Prices for all physical items, digital goods, packages, and services on {brandName} are published clearly in Vietnamese Dong (VND) or the platform unit ({coreUnitName}).',
          'For multi-variant listings, the exact price of each selected package is displayed clearly prior to adding to cart.',
          'The checkout breakdown itemizes subtotal, courier shipping (for physical goods), and voucher discounts transparently; {brandName} never charges hidden post-checkout surcharges.',
        ],
        clausesEn: [
          'Prices for all physical items, digital goods, packages, and services on {brandName} are published clearly in Vietnamese Dong (VND) or the platform unit ({coreUnitName}).',
          'For multi-variant listings, the exact price of each selected package is displayed clearly prior to adding to cart.',
          'The checkout breakdown itemizes subtotal, courier shipping (for physical goods), and voucher discounts transparently; {brandName} never charges hidden post-checkout surcharges.',
        ],
      },
      {
        index: 2,
        id: 'pricing-section-2',
        titleVi: 'Physical Courier Shipping Fees & 0 VND Digital Delivery',
        titleEn: 'Physical Courier Shipping Fees & 0 VND Digital Delivery',
        summaryVi: 'Real-time GHTK/GHN/Viettel Post rate calculation for parcels; 0 VND delivery for digital items.',
        summaryEn: 'Real-time GHTK/GHN/Viettel Post rate calculation for parcels; 0 VND delivery for digital items.',
        clausesVi: [
          'Digitally fulfilled products (AUTO_VAULT or online service delivery) carry a 0 VND shipping fee.',
          'Physical shipments calculate shipping rates based on parcel weight, dimensions, distance, and live tariffs from integrated carriers (GHTK, GHN, Viettel Post).',
          'Buyers review the exact shipping fee upfront and may apply eligible Freeship Vouchers prior to order confirmation.',
        ],
        clausesEn: [
          'Digitally fulfilled products (AUTO_VAULT or online service delivery) carry a 0 VND shipping fee.',
          'Physical shipments calculate shipping rates based on parcel weight, dimensions, distance, and live tariffs from integrated carriers (GHTK, GHN, Viettel Post).',
          'Buyers review the exact shipping fee upfront and may apply eligible Freeship Vouchers prior to order confirmation.',
        ],
      },
      {
        index: 3,
        id: 'pricing-section-3',
        titleVi: 'Platform Service Fee Schedule for Sellers',
        titleEn: 'Platform Service Fee Schedule for Sellers',
        summaryVi: 'Transparent 5% digital / 2% physical escrow fees; 0% Direct SePay/MoMo commission and 0 VND peer trading.',
        summaryEn: 'Transparent 5% digital / 2% physical escrow fees; 0% Direct SePay/MoMo commission and 0 VND peer trading.',
        clausesVi: [
          'For escrow-settled marketplace orders ({coreUnitName} Wallet), reference platform commissions published in Seller Portal default to 5% on digital orders and 2% on physical orders.',
          'For Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT), default platform commission is 0% (any third-party payment provider fee is borne by the Seller).',
          'For the Zero-Fee Direct Peer Market (when enabled in pilot mode), platform fee is fixed at 0 VND.',
          'Any material adjustment to platform service fees will be announced in advance prior to taking effect.',
        ],
        clausesEn: [
          'For escrow-settled marketplace orders ({coreUnitName} Wallet), reference platform commissions published in Seller Portal default to 5% on digital orders and 2% on physical orders.',
          'For Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT), default platform commission is 0% (any third-party payment provider fee is borne by the Seller).',
          'For the Zero-Fee Direct Peer Market (when enabled in pilot mode), platform fee is fixed at 0 VND.',
          'Any material adjustment to platform service fees will be announced in advance prior to taking effect.',
        ],
      },
      {
        index: 4,
        id: 'pricing-section-4',
        titleVi: 'Promotions, Flash Sales & Two-Tier Voucher Rules',
        titleEn: 'Promotions, Flash Sales & Two-Tier Voucher Rules',
        summaryVi: 'Independent stacking of max 1 Freeship + 1 Order Discount, zero negative totals, no fake price inflation.',
        summaryEn: 'Independent stacking of max 1 Freeship + 1 Order Discount, zero negative totals, no fake price inflation.',
        clausesVi: [
          'Each order may apply at most 01 Freeship Voucher combined with 01 eligible Order Discount Voucher (Platform or Store Voucher) meeting minimum spend and validity rules.',
          'Discounts compute independently and are capped so the net payable amount never drops below zero.',
          'Sellers are prohibited from artificially inflating base list prices prior to Flash Sales or voucher promotions.',
        ],
        clausesEn: [
          'Each order may apply at most 01 Freeship Voucher combined with 01 eligible Order Discount Voucher (Platform or Store Voucher) meeting minimum spend and validity rules.',
          'Discounts compute independently and are capped so the net payable amount never drops below zero.',
          'Sellers are prohibited from artificially inflating base list prices prior to Flash Sales or voucher promotions.',
        ],
      },
      {
        index: 5,
        id: 'pricing-section-5',
        titleVi: 'Price Adjustments, Display Errors & Taxes',
        titleEn: 'Price Adjustments, Display Errors & Taxes',
        summaryVi: 'Order prices lock upon confirmation; tax and invoicing obligations follow Vietnamese law.',
        summaryEn: 'Order prices lock upon confirmation; tax and invoicing obligations follow Vietnamese law.',
        clausesVi: [
          'Sellers may update listing prices over time, but confirmed orders lock strictly at the price agreed at checkout.',
          'For Inter-Shop Affiliate reselling, markup is capped at 500% and listings auto-pause if upstream cost increases would trigger below-cost sales.',
          'Sellers and the platform operator fulfill applicable tax filing and invoicing obligations under Vietnamese tax regulations.',
        ],
        clausesEn: [
          'Sellers may update listing prices over time, but confirmed orders lock strictly at the price agreed at checkout.',
          'For Inter-Shop Affiliate reselling, markup is capped at 500% and listings auto-pause if upstream cost increases would trigger below-cost sales.',
          'Sellers and the platform operator fulfill applicable tax filing and invoicing obligations under Vietnamese tax regulations.',
        ],
      },
    ],
    faqs: [
      {
        id: 'pricing-faq-1',
        qVi: 'Do Buyers pay extra platform commission on top of the listed price?',
        qEn: 'Do Buyers pay extra platform commission on top of the listed price?',
        aVi: 'No. Buyers pay only the published item price plus courier shipping (for physical orders) minus eligible Voucher discounts.',
        aEn: 'No. Buyers pay only the published item price plus courier shipping (for physical orders) minus eligible Voucher discounts.',
      },
      {
        id: 'pricing-faq-2',
        qVi: 'Can I apply two vouchers to a single order?',
        qEn: 'Can I apply two vouchers to a single order?',
        aVi: 'Yes—you can combine up to 01 Freeship Voucher and 01 Order Discount Voucher on the same order.',
        aEn: 'Yes—you can combine up to 01 Freeship Voucher and 01 Order Discount Voucher on the same order.',
      },
      {
        id: 'pricing-faq-3',
        qVi: 'How does {coreUnitName} convert relative to VND?',
        qEn: 'How does {coreUnitName} convert relative to VND?',
        aVi: 'Conversion rates between VND and {coreUnitName} are displayed transparently inside the Wallet Top-up modal before you initiate any transfer.',
        aEn: 'Conversion rates between VND and {coreUnitName} are displayed transparently inside the Wallet Top-up modal before you initiate any transfer.',
      },
    ],
  },

  payment: {
    type: 'payment',
    canonicalPathVi: '/chinh-sach-thanh-toan',
    aliasPaths: ['/payment-policy'],
    downloadPrefix: 'payment-policy',
    storageKey: 'wcg_legal_acceptance_payment_v2',
    titleVi: 'Payment Policy',
    titleEn: 'Payment Policy',
    introVi: 'Supported payment methods, {coreUnitName} Wallet escrow checkout, Direct SePay/MoMo, COD roadmap, and transaction security on {brandName}.',
    introEn: 'Supported payment methods, {coreUnitName} Wallet escrow checkout, Direct SePay/MoMo, COD roadmap, and transaction security on {brandName}.',
    quickSummaryVi: '{brandName} supports {coreUnitName} Wallet (instant 0s VietQR/SePay top-up with 48h/168h escrow) and Seller Direct SePay / MoMo gateways. Cash on Delivery (COD) for physical items is on our upcoming roadmap.',
    quickSummaryEn: '{brandName} supports {coreUnitName} Wallet (instant 0s VietQR/SePay top-up with 48h/168h escrow) and Seller Direct SePay / MoMo gateways. Cash on Delivery (COD) for physical items is on our upcoming roadmap.',
    notesVi: [
      '{coreUnitName} Wallet checkout executes a 3-phase atomic protocol (preventing double charges) backed by 48h digital / 168h physical escrow.',
      'Direct SePay / MoMo settles directly to the Seller (0% platform commission); the Seller bears direct refund duty for defective/canceled orders.',
      'Keep the exact transfer memo shown on your VietQR screen so top-ups credit automatically within 0–30 seconds.',
      'Never send private off-platform transfers via personal Zalo/Telegram requests.',
    ],
    notesEn: [
      '{coreUnitName} Wallet checkout executes a 3-phase atomic protocol (preventing double charges) backed by 48h digital / 168h physical escrow.',
      'Direct SePay / MoMo settles directly to the Seller (0% platform commission); the Seller bears direct refund duty for defective/canceled orders.',
      'Keep the exact transfer memo shown on your VietQR screen so top-ups credit automatically within 0–30 seconds.',
      'Never send private off-platform transfers via personal Zalo/Telegram requests.',
    ],
    articles: [
      {
        index: 1,
        id: 'payment-section-1',
        titleVi: 'Accepted Payment Methods',
        titleEn: 'Accepted Payment Methods',
        summaryVi: '{coreUnitName} Wallet (0s VietQR/SePay) and Seller Direct SePay / MoMo (COD coming soon).',
        summaryEn: '{coreUnitName} Wallet (0s VietQR/SePay) and Seller Direct SePay / MoMo (COD coming soon).',
        clausesVi: [
          'Internal Wallet ({coreUnitName}): Buyers top up 24/7 via automated VietQR/SePay bank transfer and check out seamlessly across single or multi-shop carts.',
          'Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT): Available on stores with verified direct SePay bank or MoMo webhook connections configured in Seller Portal.',
          'Cash on Delivery (COD — Coming soon): Planned for eligible physical goods shipped through GHTK, GHN, or Viettel Post once courier reconciliation is enabled (not available for instant digital goods).',
        ],
        clausesEn: [
          'Internal Wallet ({coreUnitName}): Buyers top up 24/7 via automated VietQR/SePay bank transfer and check out seamlessly across single or multi-shop carts.',
          'Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT): Available on stores with verified direct SePay bank or MoMo webhook connections configured in Seller Portal.',
          'Cash on Delivery (COD — Coming soon): Planned for eligible physical goods shipped through GHTK, GHN, or Viettel Post once courier reconciliation is enabled (not available for instant digital goods).',
        ],
      },
      {
        index: 2,
        id: 'payment-section-2',
        highlightTagVi: '48h / 168h Escrow',
        highlightTagEn: '48h / 168h Escrow',
        titleVi: '3-Phase Atomic Checkout & Multi-Tier Escrow',
        titleEn: '3-Phase Atomic Checkout & Multi-Tier Escrow',
        summaryVi: 'Double-charge protection, automatic rollback on error, and 48h digital / 168h physical escrow hold.',
        summaryEn: 'Double-charge protection, automatic rollback on error, and 48h digital / 168h physical escrow hold.',
        clausesVi: [
          'Every {coreUnitName} Wallet checkout executes a 3-phase atomic protocol (exclusive order lock → conditional balance debit → fulfillment with automatic rollback on failure), preventing double charges or leaked codes.',
          'Escrowed funds remain safely in HOLD status for 48 hours by default on digital deliveries and 168 hours (7 days) on physical deliveries.',
          'Proceeds release to the Seller’s available balance only after buyer confirmation or dispute-free escrow expiry.',
        ],
        clausesEn: [
          'Every {coreUnitName} Wallet checkout executes a 3-phase atomic protocol (exclusive order lock → conditional balance debit → fulfillment with automatic rollback on failure), preventing double charges or leaked codes.',
          'Escrowed funds remain safely in HOLD status for 48 hours by default on digital deliveries and 168 hours (7 days) on physical deliveries.',
          'Proceeds release to the Seller’s available balance only after buyer confirmation or dispute-free escrow expiry.',
        ],
      },
      {
        index: 3,
        id: 'payment-section-3',
        titleVi: 'Direct Seller Gateways & Recurring Billing (Daily Billing)',
        titleEn: 'Direct Seller Gateways & Recurring Billing (Daily Billing)',
        summaryVi: 'Signed webhook reconciliation, direct Seller refund liability, and Trust ≥ 60 postpaid eligibility.',
        summaryEn: 'Signed webhook reconciliation, direct Seller refund liability, and Trust ≥ 60 postpaid eligibility.',
        clausesVi: [
          'When paying via a Seller’s Direct SePay or MoMo Direct gateway, order payment reconciles automatically via signed webhooks and settles directly to the Seller at 0% platform commission.',
          'Because funds settle straight to the Seller, the Seller bears direct refund duty for canceled/defective orders; the platform maintains full audit trails and enforces Trust deductions or gateway locks against non-compliant Sellers.',
          'For Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY), postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated reminders prior to overdue service suspension.',
        ],
        clausesEn: [
          'When paying via a Seller’s Direct SePay or MoMo Direct gateway, order payment reconciles automatically via signed webhooks and settles directly to the Seller at 0% platform commission.',
          'Because funds settle straight to the Seller, the Seller bears direct refund duty for canceled/defective orders; the platform maintains full audit trails and enforces Trust deductions or gateway locks against non-compliant Sellers.',
          'For Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY), postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated reminders prior to overdue service suspension.',
        ],
      },
      {
        index: 4,
        id: 'payment-section-4',
        titleVi: 'Wallet Top-up Reconciliation & Transfer Error Resolution',
        titleEn: 'Wallet Top-up Reconciliation & Transfer Error Resolution',
        summaryVi: 'Automatic 0–30s crediting with exact VietQR memo; manual receipt reconciliation for memo typos.',
        summaryEn: 'Automatic 0–30s crediting with exact VietQR memo; manual receipt reconciliation for memo typos.',
        clausesVi: [
          'When topping up your {coreUnitName} Wallet via VietQR/SePay, transfer the exact amount and preserve the generated transfer memo for automatic 0–30 second crediting.',
          'If a transfer memo is missing/mistyped or bank settlement lags over 15 minutes, submit your transfer receipt via Online Support (/en/ho-tro) or Live Chat for manual reconciliation.',
          'Wallet balances fund marketplace purchases; Seller withdrawals at or above the security threshold (default 500 {coreUnitName}) pass through AML administrative review.',
        ],
        clausesEn: [
          'When topping up your {coreUnitName} Wallet via VietQR/SePay, transfer the exact amount and preserve the generated transfer memo for automatic 0–30 second crediting.',
          'If a transfer memo is missing/mistyped or bank settlement lags over 15 minutes, submit your transfer receipt via Online Support (/en/ho-tro) or Live Chat for manual reconciliation.',
          'Wallet balances fund marketplace purchases; Seller withdrawals at or above the security threshold (default 500 {coreUnitName}) pass through AML administrative review.',
        ],
      },
      {
        index: 5,
        id: 'payment-section-5',
        titleVi: 'Payment Data Security & Anti-Fraud Safeguards',
        titleEn: 'Payment Data Security & Anti-Fraud Safeguards',
        summaryVi: 'TLS/HTTPS transport encryption, zero stored card/CVV numbers, and pre-checkout Scam Risk screening.',
        summaryEn: 'TLS/HTTPS transport encryption, zero stored card/CVV numbers, and pre-checkout Scam Risk screening.',
        clausesVi: [
          '100% of checkout traffic on {brandName} is encrypted via HTTPS/TLS on Cloudflare Edge. We never request or store Buyer credit card numbers, CVV codes, or banking passwords.',
          'Before checkout completion, automated Scam Risk screening evaluates the Seller and blocks payment if the store is in BLOCKED status.',
          'Off-platform payment requests sent to undeclared private accounts fall outside platform escrow protection and should be reported immediately.',
        ],
        clausesEn: [
          '100% of checkout traffic on {brandName} is encrypted via HTTPS/TLS on Cloudflare Edge. We never request or store Buyer credit card numbers, CVV codes, or banking passwords.',
          'Before checkout completion, automated Scam Risk screening evaluates the Seller and blocks payment if the store is in BLOCKED status.',
          'Off-platform payment requests sent to undeclared private accounts fall outside platform escrow protection and should be reported immediately.',
        ],
      },
    ],
    faqs: [
      {
        id: 'payment-faq-1',
        qVi: 'What if I forgot to include the transfer memo during a Wallet top-up?',
        qEn: 'What if I forgot to include the transfer memo during a Wallet top-up?',
        aVi: 'Open Online Support (/en/ho-tro) or Live Support Chat and attach your bank receipt (transaction reference, timestamp, amount) for manual reconciliation and crediting.',
        aEn: 'Open Online Support (/en/ho-tro) or Live Support Chat and attach your bank receipt (transaction reference, timestamp, amount) for manual reconciliation and crediting.',
      },
      {
        id: 'payment-faq-2',
        qVi: 'Is Cash on Delivery (COD) supported for digital items?',
        qEn: 'Is Cash on Delivery (COD) supported for digital items?',
        aVi: 'No. COD applies only to physical parcels via GHTK, GHN, or Viettel Post. Digital goods settle via {coreUnitName} Wallet or Direct SePay/MoMo for instant 0s Vault delivery.',
        aEn: 'No. COD applies only to physical parcels via GHTK, GHN, or Viettel Post. Digital goods settle via {coreUnitName} Wallet or Direct SePay/MoMo for instant 0s Vault delivery.',
      },
      {
        id: 'payment-faq-3',
        qVi: 'Does the platform store my bank card details or OTP codes?',
        qEn: 'Does the platform store my bank card details or OTP codes?',
        aVi: 'Never. Bank transfers occur directly inside your own banking app via VietQR; our platform receives only reconciliation confirmation webhooks.',
        aEn: 'Never. Bank transfers occur directly inside your own banking app via VietQR; our platform receives only reconciliation confirmation webhooks.',
      },
    ],
  },

  delivery_refund: {
    type: 'delivery_refund',
    canonicalPathVi: '/chinh-sach-cung-cap-hoan-tien',
    aliasPaths: ['/delivery-refund-policy'],
    downloadPrefix: 'delivery-refund-policy',
    storageKey: 'wcg_legal_acceptance_delivery_refund_v2',
    titleVi: 'Delivery, Fulfillment & Refund Policy',
    titleEn: 'Delivery, Fulfillment & Refund Policy',
    introVi: '0s digital fulfillment, nationwide physical courier shipping (GHTK/GHN/Viettel Post), replacement terms, and refund procedures on {brandName}.',
    introEn: '0s digital fulfillment, nationwide physical courier shipping (GHTK/GHN/Viettel Post), replacement terms, and refund procedures on {brandName}.',
    quickSummaryVi: 'AUTO_VAULT digital items deliver in 0 seconds to your Code Vault; physical parcels ship nationwide via GHTK/GHN/Viettel Post with live tracking. Defective, misdescribed, or undelivered orders within escrow (48h digital / 168h physical) qualify for replacement or 100% refund.',
    quickSummaryEn: 'AUTO_VAULT digital items deliver in 0 seconds to your Code Vault; physical parcels ship nationwide via GHTK/GHN/Viettel Post with live tracking. Defective, misdescribed, or undelivered orders within escrow (48h digital / 168h physical) qualify for replacement or 100% refund.',
    notesVi: [
      'AES-256-GCM encrypted AUTO_VAULT digital codes decrypt immediately inside "My Code Vault / Orders".',
      'Physical shipments sync live tracking milestones directly from GHTK, GHN, and Viettel Post.',
      'Capture continuous unedited video (all 6 parcel sides for physical unboxing; uninterrupted screen video from Vault to first login for digital items).',
      'Verified refunds credit back to {coreUnitName} Wallet for escrow orders or settle directly from the Seller for Direct SePay/MoMo orders.',
    ],
    notesEn: [
      'AES-256-GCM encrypted AUTO_VAULT digital codes decrypt immediately inside "My Code Vault / Orders".',
      'Physical shipments sync live tracking milestones directly from GHTK, GHN, and Viettel Post.',
      'Capture continuous unedited video (all 6 parcel sides for physical unboxing; uninterrupted screen video from Vault to first login for digital items).',
      'Verified refunds credit back to {coreUnitName} Wallet for escrow orders or settle directly from the Seller for Direct SePay/MoMo orders.',
    ],
    articles: [
      {
        index: 1,
        id: 'delivery-section-1',
        titleVi: 'Digital Product & Online Service Fulfillment',
        titleEn: 'Digital Product & Online Service Fulfillment',
        summaryVi: 'Instant 0s delivery via AES-256-GCM AUTO_VAULT and timely manual service delivery.',
        summaryEn: 'Instant 0s delivery via AES-256-GCM AUTO_VAULT and timely manual service delivery.',
        clausesVi: [
          'Instant 0-Second Fulfillment (AUTO_VAULT): Upon successful payment, license keys, giftcodes, or digital credentials automatically decrypt and appear in "My Code Vault / Orders" exclusively for the purchasing account.',
          'Manual Digital Delivery & Custom Services: Sellers process and deliver within the published timeframe on the product page, keeping all fulfillment records inside the order thread and Messaging Center.',
          'If a Seller exceeds the committed delivery window without Buyer-approved extension, the Buyer may cancel for a 100% refund.',
        ],
        clausesEn: [
          'Instant 0-Second Fulfillment (AUTO_VAULT): Upon successful payment, license keys, giftcodes, or digital credentials automatically decrypt and appear in "My Code Vault / Orders" exclusively for the purchasing account.',
          'Manual Digital Delivery & Custom Services: Sellers process and deliver within the published timeframe on the product page, keeping all fulfillment records inside the order thread and Messaging Center.',
          'If a Seller exceeds the committed delivery window without Buyer-approved extension, the Buyer may cancel for a 100% refund.',
        ],
      },
      {
        index: 2,
        id: 'delivery-section-2',
        titleVi: 'Nationwide Physical Parcel Delivery',
        titleEn: 'Nationwide Physical Parcel Delivery',
        summaryVi: 'Integrated GHTK, GHN, and Viettel Post delivery in 1–5 business days with parcel inspection guidance.',
        summaryEn: 'Integrated GHTK, GHN, and Viettel Post delivery in 1–5 business days with parcel inspection guidance.',
        clausesVi: [
          'Physical items are securely packaged by Sellers and handed to integrated couriers (GHTK, GHN, or Viettel Post) with real-time tracking synced to the Buyer’s account.',
          'Estimated transit times typically range from 1–2 business days (intra-city/major hubs) to 2–5 business days (inter-provincial/remote areas), excluding weather or carrier force majeure.',
          'Upon delivery, inspect exterior seals and record a continuous video showing all 6 sides of the parcel and unboxing to protect your rights in case of transit damage, shortage, or wrong item.',
        ],
        clausesEn: [
          'Physical items are securely packaged by Sellers and handed to integrated couriers (GHTK, GHN, or Viettel Post) with real-time tracking synced to the Buyer’s account.',
          'Estimated transit times typically range from 1–2 business days (intra-city/major hubs) to 2–5 business days (inter-provincial/remote areas), excluding weather or carrier force majeure.',
          'Upon delivery, inspect exterior seals and record a continuous video showing all 6 sides of the parcel and unboxing to protect your rights in case of transit damage, shortage, or wrong item.',
        ],
      },
      {
        index: 3,
        id: 'delivery-section-3',
        highlightTagVi: '100% Fault Refund',
        highlightTagEn: '100% Fault Refund',
        titleVi: 'Eligibility for Replacement, Cancellation & Refunds',
        titleEn: 'Eligibility for Replacement, Cancellation & Refunds',
        summaryVi: 'Applies within 48h digital / 168h physical escrow windows or throughout subscription service terms.',
        summaryEn: 'Applies within 48h digital / 168h physical escrow windows or throughout subscription service terms.',
        clausesVi: [
          'Buyers qualify for free replacement or 100% refund within escrow (48h digital / 168h physical) or stated warranty when: (a) Seller fails to deliver or misses committed deadlines; (b) digital code/key is invalid, previously redeemed, or account is locked upon delivery; or (c) physical goods arrive damaged, incomplete, wrong variant, or materially different from description.',
          'For fixed-term/subscription digital services (VPS, monthly plans), unfixable mid-term failures require replacement or pro-rata refund for the unused period.',
          'Physical orders not yet handed over to the shipping carrier may be requested for cancellation directly on the platform.',
        ],
        clausesEn: [
          'Buyers qualify for free replacement or 100% refund within escrow (48h digital / 168h physical) or stated warranty when: (a) Seller fails to deliver or misses committed deadlines; (b) digital code/key is invalid, previously redeemed, or account is locked upon delivery; or (c) physical goods arrive damaged, incomplete, wrong variant, or materially different from description.',
          'For fixed-term/subscription digital services (VPS, monthly plans), unfixable mid-term failures require replacement or pro-rata refund for the unused period.',
          'Physical orders not yet handed over to the shipping carrier may be requested for cancellation directly on the platform.',
        ],
      },
      {
        index: 4,
        id: 'delivery-section-4',
        titleVi: 'Non-Refundable Exclusions',
        titleEn: 'Non-Refundable Exclusions',
        summaryVi: 'Successfully activated accurate digital items, expired windows, or buyer-caused misuse.',
        summaryEn: 'Successfully activated accurate digital items, expired windows, or buyer-caused misuse.',
        clausesVi: [
          'Digital products, giftcodes, or license keys accurately delivered as described and successfully redeemed/used by the Buyer.',
          'Refund or return claims submitted after both the escrow window (48h digital / 168h physical) and any published Seller warranty have expired.',
          'Defects caused by buyer misuse, unauthorized modifications violating warranty terms, or claims lacking verifiable evidence of seller/carrier fault.',
        ],
        clausesEn: [
          'Digital products, giftcodes, or license keys accurately delivered as described and successfully redeemed/used by the Buyer.',
          'Refund or return claims submitted after both the escrow window (48h digital / 168h physical) and any published Seller warranty have expired.',
          'Defects caused by buyer misuse, unauthorized modifications violating warranty terms, or claims lacking verifiable evidence of seller/carrier fault.',
        ],
      },
      {
        index: 5,
        id: 'delivery-section-5',
        titleVi: 'Refund Methods & Processing Timelines',
        titleEn: 'Refund Methods & Processing Timelines',
        summaryVi: 'Immediate {coreUnitName} Wallet credit on escrow awards; audited direct refund enforcement for Direct gateways.',
        summaryEn: 'Immediate {coreUnitName} Wallet credit on escrow awards; audited direct refund enforcement for Direct gateways.',
        clausesVi: [
          'For {coreUnitName} Wallet escrow orders, approved refunds credit back to the Buyer’s {coreUnitName} Wallet within 0–24 hours of Seller acceptance or Admin arbitration.',
          'For physical returns requiring parcel return, escrowed funds release back to the Buyer once the return tracking confirms receipt in original condition.',
          'For Direct SePay / MoMo Direct orders, the Seller must issue a direct bank/MoMo refund within 01–03 business days of verified fault and upload the refund receipt in Messaging Center for audit verification.',
        ],
        clausesEn: [
          'For {coreUnitName} Wallet escrow orders, approved refunds credit back to the Buyer’s {coreUnitName} Wallet within 0–24 hours of Seller acceptance or Admin arbitration.',
          'For physical returns requiring parcel return, escrowed funds release back to the Buyer once the return tracking confirms receipt in original condition.',
          'For Direct SePay / MoMo Direct orders, the Seller must issue a direct bank/MoMo refund within 01–03 business days of verified fault and upload the refund receipt in Messaging Center for audit verification.',
        ],
      },
    ],
    faqs: [
      {
        id: 'delivery-faq-1',
        qVi: 'How fast are AUTO_VAULT digital items delivered?',
        qEn: 'How fast are AUTO_VAULT digital items delivered?',
        aVi: 'Instantly (0 seconds) upon payment confirmation inside "My Code Vault / Orders".',
        aEn: 'Instantly (0 seconds) upon payment confirmation inside "My Code Vault / Orders".',
      },
      {
        id: 'delivery-faq-2',
        qVi: 'What if a physical parcel arrives damaged or missing items?',
        qEn: 'What if a physical parcel arrives damaged or missing items?',
        aVi: 'Keep your 6-sided unboxing video showing the shipping label and open a dispute within the 168-hour (7-day) escrow window to freeze payout and request replacement or refund.',
        aEn: 'Keep your 6-sided unboxing video showing the shipping label and open a dispute within the 168-hour (7-day) escrow window to freeze payout and request replacement or refund.',
      },
      {
        id: 'delivery-faq-3',
        qVi: 'Where do escrow refunds get credited?',
        qEn: 'Where do escrow refunds get credited?',
        aVi: 'Escrow refunds credit directly back to the purchasing account’s {coreUnitName} Wallet upon dispute resolution.',
        aEn: 'Escrow refunds credit directly back to the purchasing account’s {coreUnitName} Wallet upon dispute resolution.',
      },
    ],
  },

  complaint: {
    type: 'complaint',
    canonicalPathVi: '/chinh-sach-khieu-nai',
    aliasPaths: ['/complaint-policy'],
    downloadPrefix: 'complaint-policy',
    storageKey: 'wcg_legal_acceptance_complaint_v2',
    titleVi: 'Complaint & Dispute Resolution Policy',
    titleEn: 'Complaint & Dispute Resolution Policy',
    introVi: 'Official complaint intake channels, transparent 4-step dispute arbitration, evidentiary standards, and resolution SLAs on {brandName}.',
    introEn: 'Official complaint intake channels, transparent 4-step dispute arbitration, evidentiary standards, and resolution SLAs on {brandName}.',
    quickSummaryVi: 'Disputes opened within escrow (48h digital / 168h physical) freeze payout immediately, prioritize audited chat mediation, and receive impartial Admin arbitration within 03–07 business days.',
    quickSummaryEn: 'Disputes opened within escrow (48h digital / 168h physical) freeze payout immediately, prioritize audited chat mediation, and receive impartial Admin arbitration within 03–07 business days.',
    notesVi: [
      'Filing a dispute inside the escrow window immediately FREEZES Seller payout until final resolution.',
      'Keep all negotiation messages and proofs inside the on-platform Messaging Center for audited review.',
      'Intake acknowledgment occurs within 24 hours; standard resolution completes in 03–07 business days depending on complexity.',
      'Fraudulent claims after redeeming valid digital codes or refund abuse result in rejection and account sanctions.',
    ],
    notesEn: [
      'Filing a dispute inside the escrow window immediately FREEZES Seller payout until final resolution.',
      'Keep all negotiation messages and proofs inside the on-platform Messaging Center for audited review.',
      'Intake acknowledgment occurs within 24 hours; standard resolution completes in 03–07 business days depending on complexity.',
      'Fraudulent claims after redeeming valid digital codes or refund abuse result in rejection and account sanctions.',
    ],
    articles: [
      {
        index: 1,
        id: 'complaint-section-1',
        titleVi: 'Scope & Filing Windows for Complaints',
        titleEn: 'Scope & Filing Windows for Complaints',
        summaryVi: 'Covers product/code defects, delivery delays, warranties, billing discrepancies, and Scam Risk appeals.',
        summaryEn: 'Covers product/code defects, delivery delays, warranties, billing discrepancies, and Scam Risk appeals.',
        clausesVi: [
          'This policy governs all complaints and disputes between Buyers and Sellers or regarding platform services—including item/code defects, delivery shortages, warranty enforcement, payment reconciliation, and Scam Risk appeals.',
          'Standard escrow dispute windows are 48 hours for digital goods and 168 hours (7 days) for physical parcels from fulfillment/delivery (or longer where an explicit warranty applies).',
          'Reports of intellectual property infringement, prohibited goods, or fraud are accepted at any time with verifiable evidence.',
        ],
        clausesEn: [
          'This policy governs all complaints and disputes between Buyers and Sellers or regarding platform services—including item/code defects, delivery shortages, warranty enforcement, payment reconciliation, and Scam Risk appeals.',
          'Standard escrow dispute windows are 48 hours for digital goods and 168 hours (7 days) for physical parcels from fulfillment/delivery (or longer where an explicit warranty applies).',
          'Reports of intellectual property infringement, prohibited goods, or fraud are accepted at any time with verifiable evidence.',
        ],
      },
      {
        index: 2,
        id: 'complaint-section-2',
        titleVi: 'Official Complaint Intake Channels',
        titleEn: 'Official Complaint Intake Channels',
        summaryVi: 'In-order Report Issue button, Messaging Center, Online Support (/en/ho-tro), Hotline, and official Email.',
        summaryEn: 'In-order Report Issue button, Messaging Center, Online Support (/en/ho-tro), Hotline, and official Email.',
        clausesVi: [
          'Fastest order channel: click "Report Issue / Dispute" directly inside your Order detail or Code Vault to link the order ID and freeze escrow payout automatically.',
          '24/7 Online Support: visit Online Support (/en/ho-tro or /en/ho-tro-truc-tuyen) and open Live Support Chat with our administrative team.',
          'Formal legal contact: call Hotline {hotline} or email your order ID and evidence to the official email published identically in the Operator Information block below and in the site footer.',
        ],
        clausesEn: [
          'Fastest order channel: click "Report Issue / Dispute" directly inside your Order detail or Code Vault to link the order ID and freeze escrow payout automatically.',
          '24/7 Online Support: visit Online Support (/en/ho-tro or /en/ho-tro-truc-tuyen) and open Live Support Chat with our administrative team.',
          'Formal legal contact: call Hotline {hotline} or email your order ID and evidence to the official email published identically in the Operator Information block below and in the site footer.',
        ],
      },
      {
        index: 3,
        id: 'complaint-section-3',
        highlightTagVi: 'Transparent 4-Step Flow',
        highlightTagEn: 'Transparent 4-Step Flow',
        titleVi: '4-Step Dispute Arbitration & Resolution SLAs',
        titleEn: '4-Step Dispute Arbitration & Resolution SLAs',
        summaryVi: '24h intake → Audited chat mediation → Evidence audit → Final ruling in 03–07 business days.',
        summaryEn: '24h intake → Audited chat mediation → Evidence audit → Final ruling in 03–07 business days.',
        clausesVi: [
          'Step 1 — Intake & Escrow Freeze (Within 24h): The platform logs the dispute ticket, automatically freezes escrowed payout on the order, and notifies both Buyer and Seller.',
          'Step 2 — Direct Mediation (First 24–48h): Both parties exchange evidence and negotiate replacement, warranty service, or refund inside the audited Messaging Center.',
          'Step 3 — Independent Admin Audit: If unresolved or fraud is suspected, Administrators independently audit AUTO_VAULT logs, courier tracking milestones, video evidence, and message transcripts.',
          'Step 4 — Ruling & Execution (03–07 Business Days): Funds refund to {coreUnitName} Wallet, direct Seller refund is enforced, or payout releases to the Seller; Trust Scores and violation sanctions update accordingly.',
        ],
        clausesEn: [
          'Step 1 — Intake & Escrow Freeze (Within 24h): The platform logs the dispute ticket, automatically freezes escrowed payout on the order, and notifies both Buyer and Seller.',
          'Step 2 — Direct Mediation (First 24–48h): Both parties exchange evidence and negotiate replacement, warranty service, or refund inside the audited Messaging Center.',
          'Step 3 — Independent Admin Audit: If unresolved or fraud is suspected, Administrators independently audit AUTO_VAULT logs, courier tracking milestones, video evidence, and message transcripts.',
          'Step 4 — Ruling & Execution (03–07 Business Days): Funds refund to {coreUnitName} Wallet, direct Seller refund is enforced, or payout releases to the Seller; Trust Scores and violation sanctions update accordingly.',
        ],
      },
      {
        index: 4,
        id: 'complaint-section-4',
        titleVi: 'Evidentiary Standards & Anti-Abuse Safeguards',
        titleEn: 'Evidentiary Standards & Anti-Abuse Safeguards',
        summaryVi: 'Priority weight for unedited video + system logs; strict penalties for fabricated claims.',
        summaryEn: 'Priority weight for unedited video + system logs; strict penalties for fabricated claims.',
        clausesVi: [
          'Evidentiary Priority: (1) On-platform AUTO_VAULT fulfillment logs and verified carrier webhooks; (2) continuous, unedited time-stamped video (6-sided physical unboxing / first-activation digital screen recording); (3) on-platform Messaging Center logs.',
          'Off-platform chat screenshots (personal Zalo/Telegram) cannot override verified platform audit trails.',
          'To protect honest Sellers, accounts exhibiting abusive dispute patterns (e.g., over 3 unsubstantiated claims in 30 days) or fabricating defects after valid redemption face claim rejection, Trust deductions, and account suspension.',
        ],
        clausesEn: [
          'Evidentiary Priority: (1) On-platform AUTO_VAULT fulfillment logs and verified carrier webhooks; (2) continuous, unedited time-stamped video (6-sided physical unboxing / first-activation digital screen recording); (3) on-platform Messaging Center logs.',
          'Off-platform chat screenshots (personal Zalo/Telegram) cannot override verified platform audit trails.',
          'To protect honest Sellers, accounts exhibiting abusive dispute patterns (e.g., over 3 unsubstantiated claims in 30 days) or fabricating defects after valid redemption face claim rejection, Trust deductions, and account suspension.',
        ],
      },
      {
        index: 5,
        id: 'complaint-section-5',
        titleVi: 'Dispute Confidentiality & Legal Recourse',
        titleEn: 'Dispute Confidentiality & Legal Recourse',
        summaryVi: 'Confidential evidence handling; preservation of legal remedies under Vietnamese law.',
        summaryEn: 'Confidential evidence handling; preservation of legal remedies under Vietnamese law.',
        clausesVi: [
          'All evidence, receipts, and personal records submitted in disputes are used strictly for resolution and safeguarded under our Privacy Policy.',
          'Where a dispute exceeds internal mediation or remains unresolved, either party retains full legal rights to pursue consumer protection authorities or competent courts in Vietnam under applicable law.',
        ],
        clausesEn: [
          'All evidence, receipts, and personal records submitted in disputes are used strictly for resolution and safeguarded under our Privacy Policy.',
          'Where a dispute exceeds internal mediation or remains unresolved, either party retains full legal rights to pursue consumer protection authorities or competent courts in Vietnam under applicable law.',
        ],
      },
    ],
    faqs: [
      {
        id: 'complaint-faq-1',
        qVi: 'Can a Seller withdraw funds from an order while my dispute is open?',
        qEn: 'Can a Seller withdraw funds from an order while my dispute is open?',
        aVi: 'No. On {coreUnitName} Wallet escrow orders, opening a timely dispute immediately freezes the escrowed payout until final Admin resolution.',
        aEn: 'No. On {coreUnitName} Wallet escrow orders, opening a timely dispute immediately freezes the escrowed payout until final Admin resolution.',
      },
      {
        id: 'complaint-faq-2',
        qVi: 'How long does Admin dispute review take?',
        qEn: 'How long does Admin dispute review take?',
        aVi: 'Support acknowledges intake within 24 hours and resolves standard disputes within 03–07 business days once both sides supply evidence.',
        aEn: 'Support acknowledges intake within 24 hours and resolves standard disputes within 03–07 business days once both sides supply evidence.',
      },
      {
        id: 'complaint-faq-3',
        qVi: 'Where do I appeal an inaccurate Scam Risk flag?',
        qEn: 'Where do I appeal an inaccurate Scam Risk flag?',
        aVi: 'Submit ownership/resolution proof via Online Support (/en/ho-tro) or the legal email below so Administrators can audit and clear/expire (EXPIRE) the record.',
        aEn: 'Submit ownership/resolution proof via Online Support (/en/ho-tro) or the legal email below so Administrators can audit and clear/expire (EXPIRE) the record.',
      },
    ],
  },

  service_restrictions: {
    type: 'service_restrictions',
    canonicalPathVi: '/dieu-kien-han-che-cung-cap',
    aliasPaths: ['/service-restrictions'],
    downloadPrefix: 'service-restrictions-policy',
    storageKey: 'wcg_legal_acceptance_restrictions_v2',
    titleVi: 'Service & Supply Conditions and Restrictions',
    titleEn: 'Service & Supply Conditions and Restrictions',
    introVi: 'Geographic delivery boundaries, eligibility requirements, real-inventory caps, system rate limits, risk restrictions, and refused categories on {brandName}.',
    introEn: 'Geographic delivery boundaries, eligibility requirements, real-inventory caps, system rate limits, risk restrictions, and refused categories on {brandName}.',
    quickSummaryVi: 'Supply of goods and services on {brandName} is subject to clear geographic scope (Vietnam nationwide for physical shipping), legal capacity, Strict Real Inventory (= 0 halts supply), Trust/Scam Risk safeguards, and statutory prohibitions.',
    quickSummaryEn: 'Supply of goods and services on {brandName} is subject to clear geographic scope (Vietnam nationwide for physical shipping), legal capacity, Strict Real Inventory (= 0 halts supply), Trust/Scam Risk safeguards, and statutory prohibitions.',
    notesVi: [
      'Physical goods ship strictly within Vietnam through GHTK, GHN, and Viettel Post coverage areas.',
      'Digital codes and accounts may carry server, regional, or account-type limits—always verify specs before purchase.',
      'Strict Real Inventory Rule: when real stock reaches 0, supply halts automatically and displays OUT OF STOCK.',
      'High-risk transactions (Scam Risk BLOCKED stores) or items under Article 09 Prohibited Goods are strictly refused.',
    ],
    notesEn: [
      'Physical goods ship strictly within Vietnam through GHTK, GHN, and Viettel Post coverage areas.',
      'Digital codes and accounts may carry server, regional, or account-type limits—always verify specs before purchase.',
      'Strict Real Inventory Rule: when real stock reaches 0, supply halts automatically and displays OUT OF STOCK.',
      'High-risk transactions (Scam Risk BLOCKED stores) or items under Article 09 Prohibited Goods are strictly refused.',
    ],
    articles: [
      {
        index: 1,
        id: 'restrictions-section-1',
        titleVi: 'Geographic & Regional Supply Boundaries',
        titleEn: 'Geographic & Regional Supply Boundaries',
        summaryVi: 'Physical shipping across Vietnam; regional/server restrictions disclosed on digital items.',
        summaryEn: 'Physical shipping across Vietnam; regional/server restrictions disclosed on digital items.',
        clausesVi: [
          'Physical goods on {brandName} are supplied and delivered exclusively within Vietnam inside service zones of GHTK, GHN, and Viettel Post. Offshore islands, remote communes, or disaster-affected areas may face extended transit times or temporary suspension.',
          'Digital codes, license keys, and online services deliver electronically but may carry activation region locks, OS compatibility limits (iOS/Android/PC), or server constraints published on the product page. Buyers must verify compatibility prior to checkout.',
        ],
        clausesEn: [
          'Physical goods on {brandName} are supplied and delivered exclusively within Vietnam inside service zones of GHTK, GHN, and Viettel Post. Offshore islands, remote communes, or disaster-affected areas may face extended transit times or temporary suspension.',
          'Digital codes, license keys, and online services deliver electronically but may carry activation region locks, OS compatibility limits (iOS/Android/PC), or server constraints published on the product page. Buyers must verify compatibility prior to checkout.',
        ],
      },
      {
        index: 2,
        id: 'restrictions-section-2',
        titleVi: 'User Eligibility & Legal Capacity',
        titleEn: 'User Eligibility & Legal Capacity',
        summaryVi: '18+ legal capacity (or lawful guardian consent); verified identity for Sellers and large payouts.',
        summaryEn: '18+ legal capacity (or lawful guardian consent); verified identity for Sellers and large payouts.',
        clausesVi: [
          'Users registering and transacting must be at least 18 years old with full civil capacity under Vietnamese law (or act with lawful parent/guardian consent and supervision).',
          'Accounts opening a store or initiating high-value payouts must maintain valid, accurately owned contact and banking details for settlement and AML compliance.',
          '{brandName} reserves the right to restrict supply to accounts exhibiting impersonation, falsified details, or lawful authority holds.',
        ],
        clausesEn: [
          'Users registering and transacting must be at least 18 years old with full civil capacity under Vietnamese law (or act with lawful parent/guardian consent and supervision).',
          'Accounts opening a store or initiating high-value payouts must maintain valid, accurately owned contact and banking details for settlement and AML compliance.',
          '{brandName} reserves the right to restrict supply to accounts exhibiting impersonation, falsified details, or lawful authority holds.',
        ],
      },
      {
        index: 3,
        id: 'restrictions-section-3',
        titleVi: 'Real Inventory, Purchase Quantity & Technical Rate Limits',
        titleEn: 'Real Inventory, Purchase Quantity & Technical Rate Limits',
        summaryVi: 'Zero real stock halts supply immediately; API capped at 600 req/min and max 3 devices.',
        summaryEn: 'Zero real stock halts supply immediately; API capped at 600 req/min and max 3 devices.',
        clausesVi: [
          'Strict Real Inventory Rule: Purchases are strictly capped at genuinely available physical stock or digital vault inventory. At 0 stock, checkout locks automatically and displays OUT OF STOCK.',
          'During Flash Sales, Giveaways, or limited promotions, the platform may cap quantities per account, IP, or device to deter scalping and ensure fair access.',
          'Automated access via Personal AI API Keys (wcg_ai_usr_*) enforces technical caps of 600 requests/minute/key, max 3 concurrent devices, wallet spend disabled by default, and mandatory daily spend limits when enabled.',
        ],
        clausesEn: [
          'Strict Real Inventory Rule: Purchases are strictly capped at genuinely available physical stock or digital vault inventory. At 0 stock, checkout locks automatically and displays OUT OF STOCK.',
          'During Flash Sales, Giveaways, or limited promotions, the platform may cap quantities per account, IP, or device to deter scalping and ensure fair access.',
          'Automated access via Personal AI API Keys (wcg_ai_usr_*) enforces technical caps of 600 requests/minute/key, max 3 concurrent devices, wallet spend disabled by default, and mandatory daily spend limits when enabled.',
        ],
      },
      {
        index: 4,
        id: 'restrictions-section-4',
        titleVi: 'Trust Score, Scam Risk & Pilot Feature Restrictions',
        titleEn: 'Trust Score, Scam Risk & Pilot Feature Restrictions',
        summaryVi: 'Auto-blocking of BLOCKED Scam Risk shops, Trust ≥ 60 for Daily Billing postpaid, and Pilot-gated P2P access.',
        summaryEn: 'Auto-blocking of BLOCKED Scam Risk shops, Trust ≥ 60 for Daily Billing postpaid, and Pilot-gated P2P access.',
        clausesVi: [
          'Sellers classified as BLOCKED under Scam Risk (via official NCSC/VNEID feeds or verified links to banned fraud accounts) are automatically blocked from accepting checkouts to protect Buyers.',
          'Daily Postpaid Billing (POSTPAID_DAILY) is restricted to Buyers with a Trust Score of 60 or higher; overdue accounts face automatic service pause until settled.',
          'Zero-Fee Direct Peer Trading operates under administrative Pilot feature flags and is accessible only when enabled for eligible accounts.',
        ],
        clausesEn: [
          'Sellers classified as BLOCKED under Scam Risk (via official NCSC/VNEID feeds or verified links to banned fraud accounts) are automatically blocked from accepting checkouts to protect Buyers.',
          'Daily Postpaid Billing (POSTPAID_DAILY) is restricted to Buyers with a Trust Score of 60 or higher; overdue accounts face automatic service pause until settled.',
          'Zero-Fee Direct Peer Trading operates under administrative Pilot feature flags and is accessible only when enabled for eligible accounts.',
        ],
      },
      {
        index: 5,
        id: 'restrictions-section-5',
        titleVi: 'Refused Categories & Force Majeure',
        titleEn: 'Refused Categories & Force Majeure',
        summaryVi: 'Absolute refusal of Article 09 Prohibited Goods; temporary pauses for emergency maintenance or force majeure.',
        summaryEn: 'Absolute refusal of Article 09 Prohibited Goods; temporary pauses for emergency maintenance or force majeure.',
        clausesVi: [
          '{brandName} refuses to list, host, or process any goods, third-party accounts, personal data (PII), financial accounts, malware, counterfeits, or unlicensed services detailed in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban).',
          'Service supply may experience temporary interruptions during scheduled/emergency infrastructure maintenance, upstream banking/telecom/carrier outages, natural disasters, or binding regulatory directives.',
        ],
        clausesEn: [
          '{brandName} refuses to list, host, or process any goods, third-party accounts, personal data (PII), financial accounts, malware, counterfeits, or unlicensed services detailed in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban).',
          'Service supply may experience temporary interruptions during scheduled/emergency infrastructure maintenance, upstream banking/telecom/carrier outages, natural disasters, or binding regulatory directives.',
        ],
      },
    ],
    faqs: [
      {
        id: 'restrictions-faq-1',
        qVi: 'Does the platform ship physical goods internationally?',
        qEn: 'Does the platform ship physical goods internationally?',
        aVi: 'Currently physical shipments are delivered exclusively within Vietnam via GHTK, GHN, and Viettel Post.',
        aEn: 'Currently physical shipments are delivered exclusively within Vietnam via GHTK, GHN, and Viettel Post.',
      },
      {
        id: 'restrictions-faq-2',
        qVi: 'Why is 0 VND Direct Peer Market hidden or Daily Postpaid unavailable?',
        qEn: 'Why is 0 VND Direct Peer Market hidden or Daily Postpaid unavailable?',
        aVi: 'Direct Peer Market appears only when enabled by Admin pilot settings, while Daily Postpaid Billing requires a minimum Buyer Trust Score of 60.',
        aEn: 'Direct Peer Market appears only when enabled by Admin pilot settings, while Daily Postpaid Billing requires a minimum Buyer Trust Score of 60.',
      },
      {
        id: 'restrictions-faq-3',
        qVi: 'Why are some listings unavailable for checkout even if visible?',
        qEn: 'Why are some listings unavailable for checkout even if visible?',
        aVi: 'Under our Strict Real Inventory Rule and Scam Risk controls, out-of-stock items (= 0) or BLOCKED stores automatically disable checkout to protect Buyers.',
        aEn: 'Under our Strict Real Inventory Rule and Scam Risk controls, out-of-stock items (= 0) or BLOCKED stores automatically disable checkout to protect Buyers.',
      },
    ],
  },
};

export function buildCommercePolicyDocument(
  type: CommercePolicyType,
  lang: LegalLang,
  vars: LegalBrandVars,
  cms?: LegalCmsOverride | null
): LegalDocumentBundle {
  const meta = COMMERCE_POLICIES_CATALOG[type];
  const isEn = lang === 'en';

  const version = (cms?.version || DEFAULT_COMMERCE_POLICY_VERSION).trim();
  const effectiveDate = (cms?.effectiveDate || DEFAULT_COMMERCE_POLICY_DATE).trim();
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_COMMERCE_POLICY_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_COMMERCE_POLICY_UPDATED_VI).trim();

  const pageTitle = isEn
    ? meta.titleEn
    : (cms?.title && cms.title.trim()) || meta.titleVi;

  const articles: LegalArticle[] = meta.articles.map((spec) => {
    const code = String(spec.index).padStart(2, '0');
    const rawClauses = isEn ? spec.clausesEn : spec.clausesVi;
    return {
      index: spec.index,
      code,
      id: spec.id,
      title: interpolateLegalTokens(isEn ? spec.titleEn : spec.titleVi, vars),
      summary: interpolateLegalTokens(isEn ? spec.summaryEn : spec.summaryVi, vars),
      highlightTag: isEn ? spec.highlightTagEn : spec.highlightTagVi,
      clauses: rawClauses.map((txt, idx) => ({
        number: `${spec.index}.${idx + 1}`,
        id: `${spec.id}-clause-${idx + 1}`,
        text: interpolateLegalTokens(txt, vars),
      })),
    };
  });

  const faqs: LegalFaqItem[] = meta.faqs.map((item) => ({
    id: item.id,
    question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  return {
    version,
    effectiveDate,
    lastUpdatedLabel,
    pageTitle,
    intro: interpolateLegalTokens(isEn ? meta.introEn : meta.introVi, vars),
    quickSummaryTitle: 'Quick Summary',
    quickSummaryText: interpolateLegalTokens(
      isEn ? meta.quickSummaryEn : meta.quickSummaryVi,
      vars
    ),
    importantNotes: (isEn ? meta.notesEn : meta.notesVi).map((n) =>
      interpolateLegalTokens(n, vars)
    ),
    articles,
    faqs,
    legalEntityName: (vars.legalEntityName || cms?.legalEntityNameVi || vars.brandName).trim(),
    taxCode: (vars.taxCode || '').trim(),
    legalEntityAddress: (vars.legalAddress || cms?.legalEntityAddress || '').trim(),
    legalEmail: (vars.supportEmail || cms?.legalEmail || '').trim(),
    customNotice: isEn ? (cms?.customNoticeEn || '').trim() : (cms?.customNoticeVi || '').trim(),
    customAddendum: isEn
      ? (cms?.customAddendumEn || '').trim()
      : (cms?.customAddendumVi || '').trim(),
  };
}

export function buildCommercePolicyOfflineHtml(
  type: CommercePolicyType,
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars
): string {
  return buildLegalOfflineHtml(lang, doc, vars, COMMERCE_POLICIES_CATALOG[type].canonicalPathVi);
}
