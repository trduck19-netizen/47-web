/**
 * Universal Mall — 5 Independent Commerce Policies Dataset (VI & EN)
 *
 * Aligned with International E-Commerce Transparency & Consumer Protection Standards
 * and Universal Mall's live platform mechanics:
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

export const DEFAULT_COMMERCE_POLICY_VERSION = 'v3.0';
export const DEFAULT_COMMERCE_POLICY_DATE = '2026-12-17';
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
    introVi: 'Transparent multi-currency and {coreUnitName} pricing principles, upfront total-price disclosure, live carrier shipping tariffs, platform commissions, 2-tier voucher rules, and tax compliance on {brandName}.',
    introEn: 'Transparent multi-currency and {coreUnitName} pricing principles, upfront total-price disclosure, live carrier shipping tariffs, platform commissions, 2-tier voucher rules, and tax compliance on {brandName}.',
    quickSummaryVi: 'All items on {brandName} display transparent prices in supported settlement currencies or {coreUnitName}, itemizing shipping fees, any applicable taxes, and voucher discounts upfront before order confirmation—with zero drip pricing or hidden surcharges.',
    quickSummaryEn: 'All items on {brandName} display transparent prices in supported settlement currencies or {coreUnitName}, itemizing shipping fees, any applicable taxes, and voucher discounts upfront before order confirmation—with zero drip pricing or hidden surcharges.',
    notesVi: [
      'The complete payable total (Subtotal + Shipping + any applicable fees/taxes - Vouchers) is always itemized transparently before checkout confirmation—drip pricing and hidden surcharges are strictly prohibited.',
      'Physical shipping fees are calculated dynamically from live integrated regional and international carrier tariffs; digital AUTO_VAULT items incur zero shipping fee.',
      'Each order stacks up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher, never dropping below zero.',
      'Any strike-through or reference price must reflect a genuine prior selling price; inflating base prices to fabricate misleading discounts is strictly prohibited.',
    ],
    notesEn: [
      'The complete payable total (Subtotal + Shipping + any applicable fees/taxes - Vouchers) is always itemized transparently before checkout confirmation—drip pricing and hidden surcharges are strictly prohibited.',
      'Physical shipping fees are calculated dynamically from live integrated regional and international carrier tariffs; digital AUTO_VAULT items incur zero shipping fee.',
      'Each order stacks up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher, never dropping below zero.',
      'Any strike-through or reference price must reflect a genuine prior selling price; inflating base prices to fabricate misleading discounts is strictly prohibited.',
    ],
    articles: [
      {
        index: 1,
        id: 'pricing-section-1',
        titleVi: 'Public, Multi-Currency & Upfront Total-Price Principles',
        titleEn: 'Public, Multi-Currency & Upfront Total-Price Principles',
        summaryVi: 'Clear multi-currency / {coreUnitName} pricing across catalog cards, variant pickers, and checkout with zero drip pricing.',
        summaryEn: 'Clear multi-currency / {coreUnitName} pricing across catalog cards, variant pickers, and checkout with zero drip pricing.',
        clausesVi: [
          'Prices for all physical goods, digital products, packages, and online services on {brandName} are published clearly in supported settlement currencies or the platform unit ({coreUnitName}).',
          'For multi-variant listings, selecting any variant or package displays its exact price and key terms clearly prior to adding to cart.',
          'Upfront Total-Price Disclosure & Ban on Drip Pricing: The checkout breakdown itemizes subtotal, carrier shipping (for physical goods), applicable taxes or mandatory charges, and voucher discounts transparently before order confirmation; {brandName} prohibits drip pricing and undisclosed post-checkout surcharges.',
        ],
        clausesEn: [
          'Prices for all physical goods, digital products, packages, and online services on {brandName} are published clearly in supported settlement currencies or the platform unit ({coreUnitName}).',
          'For multi-variant listings, selecting any variant or package displays its exact price and key terms clearly prior to adding to cart.',
          'Upfront Total-Price Disclosure & Ban on Drip Pricing: The checkout breakdown itemizes subtotal, carrier shipping (for physical goods), applicable taxes or mandatory charges, and voucher discounts transparently before order confirmation; {brandName} prohibits drip pricing and undisclosed post-checkout surcharges.',
        ],
      },
      {
        index: 2,
        id: 'pricing-section-2',
        titleVi: 'Physical Carrier Shipping Tariffs & Zero Shipping Fee for Digital Delivery',
        titleEn: 'Physical Carrier Shipping Tariffs & Zero Shipping Fee for Digital Delivery',
        summaryVi: 'Live integrated carrier tariff calculation for physical parcels; zero shipping fee for digital AUTO_VAULT items.',
        summaryEn: 'Live integrated carrier tariff calculation for physical parcels; zero shipping fee for digital AUTO_VAULT items.',
        clausesVi: [
          'Digitally fulfilled products (AUTO_VAULT instant delivery or online service delivery) carry a zero shipping fee.',
          'Physical shipments calculate shipping rates transparently based on parcel weight, dimensions, origin/destination zone, and live tariffs from integrated regional and international logistics partners.',
          'Buyers review the exact shipping fee upfront and may apply eligible Freeship Vouchers prior to order confirmation.',
        ],
        clausesEn: [
          'Digitally fulfilled products (AUTO_VAULT instant delivery or online service delivery) carry a zero shipping fee.',
          'Physical shipments calculate shipping rates transparently based on parcel weight, dimensions, origin/destination zone, and live tariffs from integrated regional and international logistics partners.',
          'Buyers review the exact shipping fee upfront and may apply eligible Freeship Vouchers prior to order confirmation.',
        ],
      },
      {
        index: 3,
        id: 'pricing-section-3',
        titleVi: 'Platform Service Fee Schedule for Sellers',
        titleEn: 'Platform Service Fee Schedule for Sellers',
        summaryVi: 'Transparent 5% digital / 2% physical escrow fees, 0% Verified Direct Seller Gateway commission, and zero-fee pilot peer trading.',
        summaryEn: 'Transparent 5% digital / 2% physical escrow fees, 0% Verified Direct Seller Gateway commission, and zero-fee pilot peer trading.',
        clausesVi: [
          'For escrow-settled marketplace orders ({coreUnitName} Wallet), reference platform commissions published in Seller Portal default to 5% on digital orders and 2% on physical orders.',
          'For Verified Direct Seller Payment Gateways, default platform commission is 0% (any third-party payment processor fee is borne by the Seller under the Seller’s own processor agreement).',
          'For the Zero-Fee Direct Peer Market (when enabled in pilot mode), the platform transaction fee is fixed at zero.',
          'Any material adjustment to platform service fee schedules is announced in advance prior to taking effect.',
        ],
        clausesEn: [
          'For escrow-settled marketplace orders ({coreUnitName} Wallet), reference platform commissions published in Seller Portal default to 5% on digital orders and 2% on physical orders.',
          'For Verified Direct Seller Payment Gateways, default platform commission is 0% (any third-party payment processor fee is borne by the Seller under the Seller’s own processor agreement).',
          'For the Zero-Fee Direct Peer Market (when enabled in pilot mode), the platform transaction fee is fixed at zero.',
          'Any material adjustment to platform service fee schedules is announced in advance prior to taking effect.',
        ],
      },
      {
        index: 4,
        id: 'pricing-section-4',
        titleVi: 'Promotions, Flash Sales, Reference Pricing & Two-Tier Vouchers',
        titleEn: 'Promotions, Flash Sales, Reference Pricing & Two-Tier Vouchers',
        summaryVi: 'Independent stacking of max 1 Freeship + 1 Order Discount, zero negative totals, and ban on inflated reference prices.',
        summaryEn: 'Independent stacking of max 1 Freeship + 1 Order Discount, zero negative totals, and ban on inflated reference prices.',
        clausesVi: [
          'Each order may apply at most 01 Freeship Voucher combined with 01 eligible Order Discount Voucher (Platform or Store Voucher) meeting minimum spend and validity rules.',
          'Discounts compute independently and are capped so the net payable amount never drops below zero.',
          'Authentic Reference Pricing: Any displayed price reduction, strike-through price, Flash Sale discount, or promotional comparison must reflect a genuine prior selling price applied to the listing over a reasonable preceding period (such as the prior 30 days where applicable). Artificially inflating base list prices ahead of promotions to fabricate fake savings is strictly prohibited.',
        ],
        clausesEn: [
          'Each order may apply at most 01 Freeship Voucher combined with 01 eligible Order Discount Voucher (Platform or Store Voucher) meeting minimum spend and validity rules.',
          'Discounts compute independently and are capped so the net payable amount never drops below zero.',
          'Authentic Reference Pricing: Any displayed price reduction, strike-through price, Flash Sale discount, or promotional comparison must reflect a genuine prior selling price applied to the listing over a reasonable preceding period (such as the prior 30 days where applicable). Artificially inflating base list prices ahead of promotions to fabricate fake savings is strictly prohibited.',
        ],
      },
      {
        index: 5,
        id: 'pricing-section-5',
        titleVi: 'Price Locking, Affiliate Caps & Tax / Invoicing Compliance',
        titleEn: 'Price Locking, Affiliate Caps & Tax / Invoicing Compliance',
        summaryVi: 'Order prices lock upon confirmation; 500% Affiliate cap; applicable tax and invoicing compliance across operating jurisdictions.',
        summaryEn: 'Order prices lock upon confirmation; 500% Affiliate cap; applicable tax and invoicing compliance across operating jurisdictions.',
        clausesVi: [
          'Sellers may update listing prices over time, but confirmed orders lock strictly at the exact total agreed at checkout.',
          'For Inter-Shop Affiliate reselling, markup is capped at 500% and listings auto-pause if upstream cost increases would trigger below-cost sales.',
          'Sellers and the platform operator fulfill all applicable tax calculation, indirect tax/VAT/GST reporting, and commercial invoicing obligations in their relevant operating and delivery jurisdictions.',
        ],
        clausesEn: [
          'Sellers may update listing prices over time, but confirmed orders lock strictly at the exact total agreed at checkout.',
          'For Inter-Shop Affiliate reselling, markup is capped at 500% and listings auto-pause if upstream cost increases would trigger below-cost sales.',
          'Sellers and the platform operator fulfill all applicable tax calculation, indirect tax/VAT/GST reporting, and commercial invoicing obligations in their relevant operating and delivery jurisdictions.',
        ],
      },
    ],
    faqs: [
      {
        id: 'pricing-faq-1',
        qVi: 'Do Buyers pay extra platform commission on top of the listed price?',
        qEn: 'Do Buyers pay extra platform commission on top of the listed price?',
        aVi: 'No. Buyers pay only the published item price plus carrier shipping (for physical orders) and any disclosed applicable taxes, minus eligible Voucher discounts.',
        aEn: 'No. Buyers pay only the published item price plus carrier shipping (for physical orders) and any disclosed applicable taxes, minus eligible Voucher discounts.',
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
        qVi: 'How does {coreUnitName} convert relative to supported settlement currencies?',
        qEn: 'How does {coreUnitName} convert relative to supported settlement currencies?',
        aVi: 'Conversion rates between supported settlement currencies and {coreUnitName} are displayed transparently inside the Wallet Top-up modal before you initiate any transfer.',
        aEn: 'Conversion rates between supported settlement currencies and {coreUnitName} are displayed transparently inside the Wallet Top-up modal before you initiate any transfer.',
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
    introVi: 'Supported payment methods, {coreUnitName} Wallet escrow checkout, Verified Direct Seller Payment Gateways, planned COD roadmap, strong authentication, and transaction security on {brandName}.',
    introEn: 'Supported payment methods, {coreUnitName} Wallet escrow checkout, Verified Direct Seller Payment Gateways, planned COD roadmap, strong authentication, and transaction security on {brandName}.',
    quickSummaryVi: '{brandName} supports {coreUnitName} Wallet (funded via instant bank/QR and supported payment rails with 48h/168h escrow) and Verified Direct Seller Payment Gateways (0% platform commission). Cash on Delivery (COD) for eligible physical delivery zones is on our upcoming roadmap.',
    quickSummaryEn: '{brandName} supports {coreUnitName} Wallet (funded via instant bank/QR and supported payment rails with 48h/168h escrow) and Verified Direct Seller Payment Gateways (0% platform commission). Cash on Delivery (COD) for eligible physical delivery zones is on our upcoming roadmap.',
    notesVi: [
      '{coreUnitName} Wallet checkout executes a 3-phase atomic protocol (preventing double charges) backed by 48h digital / 168h physical escrow.',
      'Verified Direct Seller Payment Gateways settle directly to the Seller (0% platform commission); the Seller bears direct refund duty for defective or canceled orders.',
      'Keep the exact payment reference shown on your checkout or Wallet Top-up screen so instant bank/QR deposits credit automatically within 0–30 seconds.',
      'Never send private off-platform transfers requested via off-platform messaging apps.',
    ],
    notesEn: [
      '{coreUnitName} Wallet checkout executes a 3-phase atomic protocol (preventing double charges) backed by 48h digital / 168h physical escrow.',
      'Verified Direct Seller Payment Gateways settle directly to the Seller (0% platform commission); the Seller bears direct refund duty for defective or canceled orders.',
      'Keep the exact payment reference shown on your checkout or Wallet Top-up screen so instant bank/QR deposits credit automatically within 0–30 seconds.',
      'Never send private off-platform transfers requested via off-platform messaging apps.',
    ],
    articles: [
      {
        index: 1,
        id: 'payment-section-1',
        titleVi: 'Accepted Payment Methods',
        titleEn: 'Accepted Payment Methods',
        summaryVi: '{coreUnitName} Wallet (instant bank/QR & supported rails), Verified Direct Seller Payment Gateways (0% commission), and planned COD (Coming soon).',
        summaryEn: '{coreUnitName} Wallet (instant bank/QR & supported rails), Verified Direct Seller Payment Gateways (0% commission), and planned COD (Coming soon).',
        clausesVi: [
          'Internal Wallet ({coreUnitName}): Buyers top up 24/7 via supported instant bank/QR transfer rails and approved payment providers, then check out seamlessly across single or multi-shop carts.',
          'Verified Direct Seller Payment Gateways: Available on stores with verified direct bank, QR, or digital payment webhook integrations configured in Seller Portal at 0% default platform commission.',
          'Cash on Delivery (COD — Coming soon): Planned on our upcoming roadmap for eligible physical goods shipped to supported delivery zones via integrated logistics partners once carrier reconciliation is enabled (not available for instant digital goods).',
        ],
        clausesEn: [
          'Internal Wallet ({coreUnitName}): Buyers top up 24/7 via supported instant bank/QR transfer rails and approved payment providers, then check out seamlessly across single or multi-shop carts.',
          'Verified Direct Seller Payment Gateways: Available on stores with verified direct bank, QR, or digital payment webhook integrations configured in Seller Portal at 0% default platform commission.',
          'Cash on Delivery (COD — Coming soon): Planned on our upcoming roadmap for eligible physical goods shipped to supported delivery zones via integrated logistics partners once carrier reconciliation is enabled (not available for instant digital goods).',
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
          'Every {coreUnitName} Wallet checkout executes a 3-phase atomic protocol (exclusive order lock -> conditional balance debit -> fulfillment with automatic rollback on failure), preventing double charges or leaked codes.',
          'Escrowed funds remain safely in HOLD status for 48 hours by default on digital deliveries and 168 hours (7 days) on physical deliveries.',
          'Proceeds release to the Seller’s available balance only after Buyer confirmation or dispute-free escrow expiry.',
        ],
        clausesEn: [
          'Every {coreUnitName} Wallet checkout executes a 3-phase atomic protocol (exclusive order lock -> conditional balance debit -> fulfillment with automatic rollback on failure), preventing double charges or leaked codes.',
          'Escrowed funds remain safely in HOLD status for 48 hours by default on digital deliveries and 168 hours (7 days) on physical deliveries.',
          'Proceeds release to the Seller’s available balance only after Buyer confirmation or dispute-free escrow expiry.',
        ],
      },
      {
        index: 3,
        id: 'payment-section-3',
        titleVi: 'Verified Direct Seller Gateways & Daily Billing (Trust >= 60)',
        titleEn: 'Verified Direct Seller Gateways & Daily Billing (Trust >= 60)',
        summaryVi: 'Signed webhook reconciliation, direct Seller refund liability, and Trust >= 60 postpaid eligibility.',
        summaryEn: 'Signed webhook reconciliation, direct Seller refund liability, and Trust >= 60 postpaid eligibility.',
        clausesVi: [
          'When paying via a Verified Direct Seller Payment Gateway, order payment reconciles automatically via cryptographically signed webhooks and settles directly to the Seller at 0% default platform commission.',
          'Because funds settle straight to the Seller outside platform escrow, the Seller bears direct refund duty for canceled, undelivered, or defective orders; {brandName} maintains full audit trails and enforces Trust deductions or gateway revocation against non-compliant Sellers.',
          'For Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY), postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated reminders prior to overdue service suspension.',
        ],
        clausesEn: [
          'When paying via a Verified Direct Seller Payment Gateway, order payment reconciles automatically via cryptographically signed webhooks and settles directly to the Seller at 0% default platform commission.',
          'Because funds settle straight to the Seller outside platform escrow, the Seller bears direct refund duty for canceled, undelivered, or defective orders; {brandName} maintains full audit trails and enforces Trust deductions or gateway revocation against non-compliant Sellers.',
          'For Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY), postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated reminders prior to overdue service suspension.',
        ],
      },
      {
        index: 4,
        id: 'payment-section-4',
        titleVi: 'Wallet Top-up Reconciliation & Settlement Error Resolution',
        titleEn: 'Wallet Top-up Reconciliation & Settlement Error Resolution',
        summaryVi: 'Automatic 0–30s crediting with exact payment references; manual receipt reconciliation and 500 {coreUnitName} AML payout review.',
        summaryEn: 'Automatic 0–30s crediting with exact payment references; manual receipt reconciliation and 500 {coreUnitName} AML payout review.',
        clausesVi: [
          'When topping up your {coreUnitName} Wallet via supported instant bank/QR or payment rails, transfer the exact quoted amount and preserve the generated payment reference for automatic 0–30 second crediting.',
          'If a payment reference is missing/mistyped or bank settlement lags over 15 minutes, submit your payment receipt via Online Support (/en/ho-tro) or Live Chat for manual reconciliation.',
          'Wallet balances fund marketplace purchases; Seller withdrawals at or above the security threshold (default 500 {coreUnitName}) pass through AML and anti-fraud administrative review.',
        ],
        clausesEn: [
          'When topping up your {coreUnitName} Wallet via supported instant bank/QR or payment rails, transfer the exact quoted amount and preserve the generated payment reference for automatic 0–30 second crediting.',
          'If a payment reference is missing/mistyped or bank settlement lags over 15 minutes, submit your payment receipt via Online Support (/en/ho-tro) or Live Chat for manual reconciliation.',
          'Wallet balances fund marketplace purchases; Seller withdrawals at or above the security threshold (default 500 {coreUnitName}) pass through AML and anti-fraud administrative review.',
        ],
      },
      {
        index: 5,
        id: 'payment-section-5',
        titleVi: 'Strong Authentication, Unauthorized-Transaction & Anti-Fraud Safeguards',
        titleEn: 'Strong Authentication, Unauthorized-Transaction & Anti-Fraud Safeguards',
        summaryVi: 'TLS/HTTPS transport encryption, zero card/CVV storage, strong authentication controls, unauthorized-transaction response, and pre-checkout Scam Risk screening.',
        summaryEn: 'TLS/HTTPS transport encryption, zero card/CVV storage, strong authentication controls, unauthorized-transaction response, and pre-checkout Scam Risk screening.',
        clausesVi: [
          '100% of checkout traffic on {brandName} is encrypted via HTTPS/TLS on Cloudflare Edge. We never request or store Buyer credit/debit card numbers, CVV/CVC security codes, or banking passwords.',
          'Strong Authentication & Spend Controls: Account logins, wallet actions, and external payment confirmations rely on strong authentication safeguards (including bank/provider verification, session integrity checks, and opt-in API daily spend caps) to protect against unauthorized transactions.',
          'Unauthorized-Transaction Safeguards & Scam Risk Screening: Before checkout completion, automated Scam Risk screening evaluates the Seller and blocks payment if the store is in BLOCKED status. Users who suspect any unauthorized transaction must report it immediately via Online Support (/en/ho-tro) so {brandName} can freeze affected pending escrows, audit access logs, and support timely remediation.',
          'Off-platform payment requests sent to undeclared private accounts or via off-platform messaging apps fall outside platform escrow protection and should be reported immediately.',
        ],
        clausesEn: [
          '100% of checkout traffic on {brandName} is encrypted via HTTPS/TLS on Cloudflare Edge. We never request or store Buyer credit/debit card numbers, CVV/CVC security codes, or banking passwords.',
          'Strong Authentication & Spend Controls: Account logins, wallet actions, and external payment confirmations rely on strong authentication safeguards (including bank/provider verification, session integrity checks, and opt-in API daily spend caps) to protect against unauthorized transactions.',
          'Unauthorized-Transaction Safeguards & Scam Risk Screening: Before checkout completion, automated Scam Risk screening evaluates the Seller and blocks payment if the store is in BLOCKED status. Users who suspect any unauthorized transaction must report it immediately via Online Support (/en/ho-tro) so {brandName} can freeze affected pending escrows, audit access logs, and support timely remediation.',
          'Off-platform payment requests sent to undeclared private accounts or via off-platform messaging apps fall outside platform escrow protection and should be reported immediately.',
        ],
      },
    ],
    faqs: [
      {
        id: 'payment-faq-1',
        qVi: 'What if I forgot to include the payment reference code during a Wallet top-up?',
        qEn: 'What if I forgot to include the payment reference code during a Wallet top-up?',
        aVi: 'Open Online Support (/en/ho-tro) or Live Support Chat and attach your payment receipt (transaction reference, timestamp, amount) for manual reconciliation and crediting.',
        aEn: 'Open Online Support (/en/ho-tro) or Live Support Chat and attach your payment receipt (transaction reference, timestamp, amount) for manual reconciliation and crediting.',
      },
      {
        id: 'payment-faq-2',
        qVi: 'Is Cash on Delivery (COD) supported for digital items?',
        qEn: 'Is Cash on Delivery (COD) supported for digital items?',
        aVi: 'No. Planned COD applies only to eligible physical parcels in supported delivery zones once enabled. Digital goods settle via {coreUnitName} Wallet or Verified Direct Seller Payment Gateways for instant 0s AUTO_VAULT delivery.',
        aEn: 'No. Planned COD applies only to eligible physical parcels in supported delivery zones once enabled. Digital goods settle via {coreUnitName} Wallet or Verified Direct Seller Payment Gateways for instant 0s AUTO_VAULT delivery.',
      },
      {
        id: 'payment-faq-3',
        qVi: 'Does the platform store my payment card details, CVV, or banking OTP codes?',
        qEn: 'Does the platform store my payment card details, CVV, or banking OTP codes?',
        aVi: 'Never. Payment authorization happens directly within your bank or supported payment provider; our platform receives only signed reconciliation webhooks and never stores raw card numbers or CVV codes.',
        aEn: 'Never. Payment authorization happens directly within your bank or supported payment provider; our platform receives only signed reconciliation webhooks and never stores raw card numbers or CVV codes.',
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
    introVi: '0s AUTO_VAULT digital fulfillment, physical carrier shipping across supported delivery regions via integrated logistics partners, consumer return/withdrawal rights, and 100% fault refunds on {brandName}.',
    introEn: '0s AUTO_VAULT digital fulfillment, physical carrier shipping across supported delivery regions via integrated logistics partners, consumer return/withdrawal rights, and 100% fault refunds on {brandName}.',
    quickSummaryVi: 'AUTO_VAULT digital items deliver in 0 seconds to your Order History; physical parcels ship across supported delivery regions via integrated logistics partners with live tracking. Defective, misdescribed, or undelivered orders within escrow (48h digital / 168h physical) qualify for replacement or 100% refund without limiting non-waivable statutory consumer rights.',
    quickSummaryEn: 'AUTO_VAULT digital items deliver in 0 seconds to your Order History; physical parcels ship across supported delivery regions via integrated logistics partners with live tracking. Defective, misdescribed, or undelivered orders within escrow (48h digital / 168h physical) qualify for replacement or 100% refund without limiting non-waivable statutory consumer rights.',
    notesVi: [
      'AES-256-GCM encrypted AUTO_VAULT digital codes decrypt immediately inside "My Orders / Order History".',
      'Physical shipments sync live tracking milestones across supported delivery regions from integrated regional and international logistics partners.',
      'Capture continuous unedited video (all 6 parcel sides for physical unboxing; uninterrupted screen video from Order History to first activation for digital items).',
      'Platform escrow protection never restricts or waives mandatory statutory consumer return, withdrawal, or conformity rights under applicable law in your jurisdiction.',
    ],
    notesEn: [
      'AES-256-GCM encrypted AUTO_VAULT digital codes decrypt immediately inside "My Orders / Order History".',
      'Physical shipments sync live tracking milestones across supported delivery regions from integrated regional and international logistics partners.',
      'Capture continuous unedited video (all 6 parcel sides for physical unboxing; uninterrupted screen video from Order History to first activation for digital items).',
      'Platform escrow protection never restricts or waives mandatory statutory consumer return, withdrawal, or conformity rights under applicable law in your jurisdiction.',
    ],
    articles: [
      {
        index: 1,
        id: 'delivery-section-1',
        titleVi: 'Digital Product Fulfillment (0s AUTO_VAULT) & Pre-Delivery Acknowledgment',
        titleEn: 'Digital Product Fulfillment (0s AUTO_VAULT) & Pre-Delivery Acknowledgment',
        summaryVi: 'Instant 0s delivery via AES-256-GCM AUTO_VAULT, explicit pre-delivery acknowledgment for instant digital goods, and timely manual delivery.',
        summaryEn: 'Instant 0s delivery via AES-256-GCM AUTO_VAULT, explicit pre-delivery acknowledgment for instant digital goods, and timely manual delivery.',
        clausesVi: [
          'Instant 0-Second Fulfillment (AUTO_VAULT): Upon successful payment, license keys, giftcodes, or digital credentials encrypted with AES-256-GCM automatically decrypt and appear in "My Orders / Order History" exclusively for the purchasing account.',
          'Explicit Pre-Delivery Acknowledgment for Instant Digital Goods: By confirming checkout for digital goods or single-use keys delivered immediately via AUTO_VAULT, the Buyer explicitly requests immediate electronic delivery and acknowledges that change-of-mind withdrawal rights may cease once intact digital content or a valid key is delivered and revealed—while full escrow and statutory remedies for invalid, defective, or misdescribed items remain fully preserved.',
          'Manual Digital Delivery & Custom Services: Sellers process and deliver within the published timeframe on the product page, keeping all fulfillment records inside the order thread and Messaging Center.',
          'If a Seller exceeds the committed delivery window without Buyer-approved extension, the Buyer may cancel immediately for a 100% refund.',
        ],
        clausesEn: [
          'Instant 0-Second Fulfillment (AUTO_VAULT): Upon successful payment, license keys, giftcodes, or digital credentials encrypted with AES-256-GCM automatically decrypt and appear in "My Orders / Order History" exclusively for the purchasing account.',
          'Explicit Pre-Delivery Acknowledgment for Instant Digital Goods: By confirming checkout for digital goods or single-use keys delivered immediately via AUTO_VAULT, the Buyer explicitly requests immediate electronic delivery and acknowledges that change-of-mind withdrawal rights may cease once intact digital content or a valid key is delivered and revealed—while full escrow and statutory remedies for invalid, defective, or misdescribed items remain fully preserved.',
          'Manual Digital Delivery & Custom Services: Sellers process and deliver within the published timeframe on the product page, keeping all fulfillment records inside the order thread and Messaging Center.',
          'If a Seller exceeds the committed delivery window without Buyer-approved extension, the Buyer may cancel immediately for a 100% refund.',
        ],
      },
      {
        index: 2,
        id: 'delivery-section-2',
        titleVi: 'Physical Parcel Delivery Across Supported Regions',
        titleEn: 'Physical Parcel Delivery Across Supported Regions',
        summaryVi: 'Integrated regional and international logistics partners with live tracking and 6-sided parcel inspection guidance.',
        summaryEn: 'Integrated regional and international logistics partners with live tracking and 6-sided parcel inspection guidance.',
        clausesVi: [
          'Physical items are securely packaged by Sellers and handed to integrated regional or international logistics partners servicing the delivery coverage regions published at checkout, with real-time tracking synced to the Buyer’s account.',
          'Estimated transit times vary by route, carrier service tier, and any applicable customs clearance, and are disclosed prior to checkout confirmation—excluding severe weather or carrier force majeure.',
          'Upon delivery, inspect exterior seals and record a continuous unedited video showing all 6 sides of the parcel, the carrier label, and unboxing to protect your rights in case of transit damage, shortage, or wrong item.',
        ],
        clausesEn: [
          'Physical items are securely packaged by Sellers and handed to integrated regional or international logistics partners servicing the delivery coverage regions published at checkout, with real-time tracking synced to the Buyer’s account.',
          'Estimated transit times vary by route, carrier service tier, and any applicable customs clearance, and are disclosed prior to checkout confirmation—excluding severe weather or carrier force majeure.',
          'Upon delivery, inspect exterior seals and record a continuous unedited video showing all 6 sides of the parcel, the carrier label, and unboxing to protect your rights in case of transit damage, shortage, or wrong item.',
        ],
      },
      {
        index: 3,
        id: 'delivery-section-3',
        highlightTagVi: '100% Fault Refund',
        highlightTagEn: '100% Fault Refund',
        titleVi: 'Consumer Return / Withdrawal Rights, Replacement & 100% Fault Refunds',
        titleEn: 'Consumer Return / Withdrawal Rights, Replacement & 100% Fault Refunds',
        summaryVi: '100% fault refunds within 48h digital / 168h physical escrow, consumer return/withdrawal rights, and preservation of non-waivable statutory protections.',
        summaryEn: '100% fault refunds within 48h digital / 168h physical escrow, consumer return/withdrawal rights, and preservation of non-waivable statutory protections.',
        clausesVi: [
          'Buyers qualify for free replacement or 100% refund within escrow (48h digital / 168h physical) or stated warranty when: (a) Seller fails to deliver or misses committed deadlines; (b) digital code/key is invalid, previously redeemed, or account is locked upon delivery; or (c) physical goods arrive damaged, incomplete, wrong variant, unsafe/recalled, or materially different from description.',
          'Consumer Return & Withdrawal Rights: Physical orders not yet handed over to the shipping carrier may be canceled directly on-platform. After delivery, Buyers retain published Seller return options as well as any applicable statutory consumer right of return or withdrawal for eligible unused physical goods returned in original condition within the statutory period.',
          'For fixed-term/subscription digital services (VPS, monthly plans, recurring tools), unfixable mid-term failures require replacement or pro-rata refund for the unused period.',
          'Preservation of Non-Waivable Statutory Consumer Rights: Platform escrow windows (48h/168h) provide expedited automated buyer protection and never limit, displace, or waive mandatory statutory consumer conformity, legal guarantee, or withdrawal rights in the Buyer’s jurisdiction.',
        ],
        clausesEn: [
          'Buyers qualify for free replacement or 100% refund within escrow (48h digital / 168h physical) or stated warranty when: (a) Seller fails to deliver or misses committed deadlines; (b) digital code/key is invalid, previously redeemed, or account is locked upon delivery; or (c) physical goods arrive damaged, incomplete, wrong variant, unsafe/recalled, or materially different from description.',
          'Consumer Return & Withdrawal Rights: Physical orders not yet handed over to the shipping carrier may be canceled directly on-platform. After delivery, Buyers retain published Seller return options as well as any applicable statutory consumer right of return or withdrawal for eligible unused physical goods returned in original condition within the statutory period.',
          'For fixed-term/subscription digital services (VPS, monthly plans, recurring tools), unfixable mid-term failures require replacement or pro-rata refund for the unused period.',
          'Preservation of Non-Waivable Statutory Consumer Rights: Platform escrow windows (48h/168h) provide expedited automated buyer protection and never limit, displace, or waive mandatory statutory consumer conformity, legal guarantee, or withdrawal rights in the Buyer’s jurisdiction.',
        ],
      },
      {
        index: 4,
        id: 'delivery-section-4',
        titleVi: 'Non-Refundable Exclusions',
        titleEn: 'Non-Refundable Exclusions',
        summaryVi: 'Accurately delivered and redeemed digital items, statutory exempt goods, expired windows, or buyer-caused misuse.',
        summaryEn: 'Accurately delivered and redeemed digital items, statutory exempt goods, expired windows, or buyer-caused misuse.',
        clausesVi: [
          'Change-of-mind refunds for digital products, giftcodes, or license keys accurately delivered as described after the Buyer’s explicit pre-delivery acknowledgment and successful reveal/redemption (where no defect or non-conformity exists).',
          'Refund or return claims submitted after escrow (48h digital / 168h physical), published Seller commercial warranty, and any applicable statutory return/conformity periods have expired, or goods lawfully exempt from change-of-mind returns (such as unsealed hygiene/perishable items or custom-made orders).',
          'Defects caused by Buyer misuse, unauthorized modifications violating warranty terms, or claims lacking verifiable evidence of Seller or carrier fault.',
        ],
        clausesEn: [
          'Change-of-mind refunds for digital products, giftcodes, or license keys accurately delivered as described after the Buyer’s explicit pre-delivery acknowledgment and successful reveal/redemption (where no defect or non-conformity exists).',
          'Refund or return claims submitted after escrow (48h digital / 168h physical), published Seller commercial warranty, and any applicable statutory return/conformity periods have expired, or goods lawfully exempt from change-of-mind returns (such as unsealed hygiene/perishable items or custom-made orders).',
          'Defects caused by Buyer misuse, unauthorized modifications violating warranty terms, or claims lacking verifiable evidence of Seller or carrier fault.',
        ],
      },
      {
        index: 5,
        id: 'delivery-section-5',
        titleVi: 'Audited Refund Methods & Processing Timelines',
        titleEn: 'Audited Refund Methods & Processing Timelines',
        summaryVi: 'Fast {coreUnitName} Wallet credits on escrow awards, tracked return verification, and audited direct refund enforcement for Verified Direct Gateways.',
        summaryEn: 'Fast {coreUnitName} Wallet credits on escrow awards, tracked return verification, and audited direct refund enforcement for Verified Direct Gateways.',
        clausesVi: [
          'For {coreUnitName} Wallet escrow orders, approved refunds credit back to the Buyer’s {coreUnitName} Wallet within 0–24 hours of Seller acceptance or Admin arbitration ruling.',
          'For physical returns requiring parcel return, escrowed funds release back to the Buyer once return tracking confirms receipt in agreed condition (with the Seller responsible for return shipping on Seller- or carrier-fault returns).',
          'For Verified Direct Seller Payment Gateway orders, the Seller must issue a direct refund via the original payment rail within 01–03 business days of verified fault or valid withdrawal and upload verifiable refund confirmation in Messaging Center for platform audit.',
        ],
        clausesEn: [
          'For {coreUnitName} Wallet escrow orders, approved refunds credit back to the Buyer’s {coreUnitName} Wallet within 0–24 hours of Seller acceptance or Admin arbitration ruling.',
          'For physical returns requiring parcel return, escrowed funds release back to the Buyer once return tracking confirms receipt in agreed condition (with the Seller responsible for return shipping on Seller- or carrier-fault returns).',
          'For Verified Direct Seller Payment Gateway orders, the Seller must issue a direct refund via the original payment rail within 01–03 business days of verified fault or valid withdrawal and upload verifiable refund confirmation in Messaging Center for platform audit.',
        ],
      },
    ],
    faqs: [
      {
        id: 'delivery-faq-1',
        qVi: 'How fast are AUTO_VAULT digital items delivered?',
        qEn: 'How fast are AUTO_VAULT digital items delivered?',
        aVi: 'Instantly (0 seconds) upon payment confirmation inside "My Orders / Order History".',
        aEn: 'Instantly (0 seconds) upon payment confirmation inside "My Orders / Order History".',
      },
      {
        id: 'delivery-faq-2',
        qVi: 'What if a physical parcel arrives damaged or missing items?',
        qEn: 'What if a physical parcel arrives damaged or missing items?',
        aVi: 'Keep your continuous 6-sided unboxing video showing the shipping label and open a dispute within the 168-hour (7-day) escrow window to freeze payout and request replacement or a 100% refund.',
        aEn: 'Keep your continuous 6-sided unboxing video showing the shipping label and open a dispute within the 168-hour (7-day) escrow window to freeze payout and request replacement or a 100% refund.',
      },
      {
        id: 'delivery-faq-3',
        qVi: 'Do platform escrow windows restrict my statutory consumer return rights?',
        qEn: 'Do platform escrow windows restrict my statutory consumer return rights?',
        aVi: 'No. Escrow holds (48h digital / 168h physical) add fast automated payout-freeze protection and never waive mandatory statutory consumer return or conformity rights in your jurisdiction.',
        aEn: 'No. Escrow holds (48h digital / 168h physical) add fast automated payout-freeze protection and never waive mandatory statutory consumer return or conformity rights in your jurisdiction.',
      },
    ],
  },

  complaint: {
    type: 'complaint',
    canonicalPathVi: '/chinh-sach-khieu-nai',
    aliasPaths: ['/complaint-policy'],
    downloadPrefix: 'complaint-policy',
    storageKey: 'wcg_legal_acceptance_complaint_v2',
    titleVi: 'Complaint, Notice-and-Action & Dispute Resolution Policy',
    titleEn: 'Complaint, Notice-and-Action & Dispute Resolution Policy',
    introVi: 'Official complaint intake channels, illegal-content and IP Notice-and-Action, transparent 4-step dispute arbitration with written Statements of Reasons, internal appeals, and independent out-of-court ADR on {brandName}.',
    introEn: 'Official complaint intake channels, illegal-content and IP Notice-and-Action, transparent 4-step dispute arbitration with written Statements of Reasons, internal appeals, and independent out-of-court ADR on {brandName}.',
    quickSummaryVi: 'Disputes opened within escrow (48h digital / 168h physical) freeze payout immediately, prioritize audited chat mediation, and receive an impartial Admin ruling with a written Statement of Reasons within 03–07 business days—backed by human-reviewed internal appeal and independent out-of-court ADR.',
    quickSummaryEn: 'Disputes opened within escrow (48h digital / 168h physical) freeze payout immediately, prioritize audited chat mediation, and receive an impartial Admin ruling with a written Statement of Reasons within 03–07 business days—backed by human-reviewed internal appeal and independent out-of-court ADR.',
    notesVi: [
      'Filing a dispute inside the escrow window immediately FREEZES Seller payout until final resolution.',
      'Keep all negotiation messages and proofs inside the on-platform Messaging Center for audited review.',
      'Intake acknowledgment occurs within 24 hours; standard rulings issue within 03–07 business days with a written Statement of Reasons.',
      'Users affected by moderation, takedown, or Scam Risk decisions have full rights to human-reviewed Internal Appeal and independent out-of-court ADR.',
    ],
    notesEn: [
      'Filing a dispute inside the escrow window immediately FREEZES Seller payout until final resolution.',
      'Keep all negotiation messages and proofs inside the on-platform Messaging Center for audited review.',
      'Intake acknowledgment occurs within 24 hours; standard rulings issue within 03–07 business days with a written Statement of Reasons.',
      'Users affected by moderation, takedown, or Scam Risk decisions have full rights to human-reviewed Internal Appeal and independent out-of-court ADR.',
    ],
    articles: [
      {
        index: 1,
        id: 'complaint-section-1',
        titleVi: 'Scope, Filing Windows & Illegal-Content / IP Notice-and-Action',
        titleEn: 'Scope, Filing Windows & Illegal-Content / IP Notice-and-Action',
        summaryVi: 'Covers product/code defects, warranties, payment issues, illegal-content/IP Notice-and-Action, moderation appeals, and Scam Risk reviews.',
        summaryEn: 'Covers product/code defects, warranties, payment issues, illegal-content/IP Notice-and-Action, moderation appeals, and Scam Risk reviews.',
        clausesVi: [
          'This policy governs all complaints, notices, and disputes involving Buyers, Sellers, rightsholders, or platform services—including product/code defects, delivery shortages, warranty enforcement, payment reconciliation, illegal-content or intellectual-property (IP) Notice-and-Action reports, content/account moderation appeals, and Scam Risk appeals.',
          'Standard escrow dispute windows are 48 hours for digital goods and 168 hours (7 days) for physical parcels from fulfillment/delivery (or longer where an explicit warranty or statutory consumer remedy applies).',
          'Notice-and-Action for Illegal Content & IP Infringement: Reports of illegal listings, unsafe/recalled goods, counterfeit or IP-infringing content, or abusive UGC are accepted at any time with substantiated evidence. Upon verification, {brandName} acts expeditiously to restrict or remove unlawful items and delivers a written Statement of Reasons to both reporter and affected user.',
        ],
        clausesEn: [
          'This policy governs all complaints, notices, and disputes involving Buyers, Sellers, rightsholders, or platform services—including product/code defects, delivery shortages, warranty enforcement, payment reconciliation, illegal-content or intellectual-property (IP) Notice-and-Action reports, content/account moderation appeals, and Scam Risk appeals.',
          'Standard escrow dispute windows are 48 hours for digital goods and 168 hours (7 days) for physical parcels from fulfillment/delivery (or longer where an explicit warranty or statutory consumer remedy applies).',
          'Notice-and-Action for Illegal Content & IP Infringement: Reports of illegal listings, unsafe/recalled goods, counterfeit or IP-infringing content, or abusive UGC are accepted at any time with substantiated evidence. Upon verification, {brandName} acts expeditiously to restrict or remove unlawful items and delivers a written Statement of Reasons to both reporter and affected user.',
        ],
      },
      {
        index: 2,
        id: 'complaint-section-2',
        titleVi: 'Official Complaint & Notice Intake Channels',
        titleEn: 'Official Complaint & Notice Intake Channels',
        summaryVi: 'In-order Report Issue button, Messaging Center, Online Support (/en/ho-tro), Hotline, and official Email.',
        summaryEn: 'In-order Report Issue button, Messaging Center, Online Support (/en/ho-tro), Hotline, and official Email.',
        clausesVi: [
          'Fastest order channel: click "Report Issue / Dispute" directly inside your Order detail or Order History to link the order ID and freeze escrow payout automatically.',
          '24/7 Online Support & Notice Intake: visit Online Support (/en/ho-tro or /en/ho-tro-truc-tuyen) and open Live Support Chat with our administrative team for disputes, illegal-content/IP notices, or moderation appeals.',
          'Formal legal contact: call Hotline {hotline} or email your order ID, notice reference, and supporting evidence to the official email published identically in the Operator Information block below and in the site footer.',
        ],
        clausesEn: [
          'Fastest order channel: click "Report Issue / Dispute" directly inside your Order detail or Order History to link the order ID and freeze escrow payout automatically.',
          '24/7 Online Support & Notice Intake: visit Online Support (/en/ho-tro or /en/ho-tro-truc-tuyen) and open Live Support Chat with our administrative team for disputes, illegal-content/IP notices, or moderation appeals.',
          'Formal legal contact: call Hotline {hotline} or email your order ID, notice reference, and supporting evidence to the official email published identically in the Operator Information block below and in the site footer.',
        ],
      },
      {
        index: 3,
        id: 'complaint-section-3',
        highlightTagVi: 'Transparent 4-Step Flow',
        highlightTagEn: 'Transparent 4-Step Flow',
        titleVi: '4-Step Dispute Arbitration & Resolution SLAs',
        titleEn: '4-Step Dispute Arbitration & Resolution SLAs',
        summaryVi: '24h intake & freeze -> Audited chat mediation -> Independent audit -> 03–07 business-day ruling with written Statement of Reasons.',
        summaryEn: '24h intake & freeze -> Audited chat mediation -> Independent audit -> 03–07 business-day ruling with written Statement of Reasons.',
        clausesVi: [
          'Step 1 — Intake & Escrow Freeze (Within 24h): The platform logs the dispute ticket, automatically freezes escrowed payout on the order, acknowledges intake within 24 hours, and notifies both Buyer and Seller.',
          'Step 2 — Audited Chat Mediation (First 24–48h): Both parties exchange evidence and negotiate replacement, warranty service, or refund inside the audited on-platform Messaging Center.',
          'Step 3 — Independent Admin Audit: If unresolved or fraud/safety risk is suspected, qualified Administrators independently audit AUTO_VAULT logs, carrier tracking milestones, video evidence, and message transcripts.',
          'Step 4 — Ruling with Written Statement of Reasons (03–07 Business Days): {brandName} issues a written Statement of Reasons detailing the factual and policy grounds for the ruling and executes settlement—refunding {coreUnitName} Wallet, enforcing direct Seller gateway refund, or releasing Seller payout—while updating Trust Scores and sanction records accordingly.',
        ],
        clausesEn: [
          'Step 1 — Intake & Escrow Freeze (Within 24h): The platform logs the dispute ticket, automatically freezes escrowed payout on the order, acknowledges intake within 24 hours, and notifies both Buyer and Seller.',
          'Step 2 — Audited Chat Mediation (First 24–48h): Both parties exchange evidence and negotiate replacement, warranty service, or refund inside the audited on-platform Messaging Center.',
          'Step 3 — Independent Admin Audit: If unresolved or fraud/safety risk is suspected, qualified Administrators independently audit AUTO_VAULT logs, carrier tracking milestones, video evidence, and message transcripts.',
          'Step 4 — Ruling with Written Statement of Reasons (03–07 Business Days): {brandName} issues a written Statement of Reasons detailing the factual and policy grounds for the ruling and executes settlement—refunding {coreUnitName} Wallet, enforcing direct Seller gateway refund, or releasing Seller payout—while updating Trust Scores and sanction records accordingly.',
        ],
      },
      {
        index: 4,
        id: 'complaint-section-4',
        titleVi: 'Evidentiary Standards & Anti-Abuse Safeguards',
        titleEn: 'Evidentiary Standards & Anti-Abuse Safeguards',
        summaryVi: 'Priority weight for unedited video + system logs; strict safeguards against fabricated claims or bad-faith notices.',
        summaryEn: 'Priority weight for unedited video + system logs; strict safeguards against fabricated claims or bad-faith notices.',
        clausesVi: [
          'Evidentiary Priority: (1) On-platform AUTO_VAULT fulfillment logs and verified carrier webhooks; (2) continuous, unedited time-stamped video (6-sided physical unboxing / first-activation digital screen recording); (3) on-platform Messaging Center logs.',
          'Unverified chat screenshots from off-platform messaging apps cannot automatically override verified platform audit trails.',
          'To protect honest users, accounts exhibiting abusive dispute patterns (e.g., over 3 unsubstantiated claims in 30 days), fabricating defects after valid redemption, or repeatedly submitting knowingly false takedown notices face claim rejection, Trust deductions, and account suspension.',
        ],
        clausesEn: [
          'Evidentiary Priority: (1) On-platform AUTO_VAULT fulfillment logs and verified carrier webhooks; (2) continuous, unedited time-stamped video (6-sided physical unboxing / first-activation digital screen recording); (3) on-platform Messaging Center logs.',
          'Unverified chat screenshots from off-platform messaging apps cannot automatically override verified platform audit trails.',
          'To protect honest users, accounts exhibiting abusive dispute patterns (e.g., over 3 unsubstantiated claims in 30 days), fabricating defects after valid redemption, or repeatedly submitting knowingly false takedown notices face claim rejection, Trust deductions, and account suspension.',
        ],
      },
      {
        index: 5,
        id: 'complaint-section-5',
        titleVi: 'Confidentiality, Internal Appeal, Independent ADR & Legal Recourse',
        titleEn: 'Confidentiality, Internal Appeal, Independent ADR & Legal Recourse',
        summaryVi: 'Confidential evidence handling, human-reviewed internal appeal, independent out-of-court ADR, and preserved legal recourse in the user’s jurisdiction.',
        summaryEn: 'Confidential evidence handling, human-reviewed internal appeal, independent out-of-court ADR, and preserved legal recourse in the user’s jurisdiction.',
        clausesVi: [
          'All evidence, receipts, notices, and personal records submitted in disputes or appeals are used strictly for resolution and safeguarded under our Privacy Policy.',
          'Internal Appeal (Human Review): Any Buyer, Seller, or notifier contesting a dispute ruling, moderation action, takedown, or Scam Risk flag may submit a free Internal Appeal via Online Support (/en/ho-tro) for impartial review by qualified human staff rather than solely automated tools.',
          'Independent Out-of-Court ADR & Judicial Recourse: Where a dispute exceeds internal mediation or remains unresolved after appeal, either party retains full rights to pursue certified independent out-of-court Alternative Dispute Resolution (ADR), competent consumer protection authorities, or courts of competent jurisdiction in the user’s jurisdiction of habitual residence or applicable operating jurisdiction.',
        ],
        clausesEn: [
          'All evidence, receipts, notices, and personal records submitted in disputes or appeals are used strictly for resolution and safeguarded under our Privacy Policy.',
          'Internal Appeal (Human Review): Any Buyer, Seller, or notifier contesting a dispute ruling, moderation action, takedown, or Scam Risk flag may submit a free Internal Appeal via Online Support (/en/ho-tro) for impartial review by qualified human staff rather than solely automated tools.',
          'Independent Out-of-Court ADR & Judicial Recourse: Where a dispute exceeds internal mediation or remains unresolved after appeal, either party retains full rights to pursue certified independent out-of-court Alternative Dispute Resolution (ADR), competent consumer protection authorities, or courts of competent jurisdiction in the user’s jurisdiction of habitual residence or applicable operating jurisdiction.',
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
        qVi: 'How long does Admin dispute review take and do I receive a written explanation?',
        qEn: 'How long does Admin dispute review take and do I receive a written explanation?',
        aVi: 'Support acknowledges intake within 24 hours and resolves standard disputes within 03–07 business days once evidence is provided, issuing a written Statement of Reasons explaining the ruling and appeal options.',
        aEn: 'Support acknowledges intake within 24 hours and resolves standard disputes within 03–07 business days once evidence is provided, issuing a written Statement of Reasons explaining the ruling and appeal options.',
      },
      {
        id: 'complaint-faq-3',
        qVi: 'Where do I appeal a moderation decision or an inaccurate Scam Risk flag?',
        qEn: 'Where do I appeal a moderation decision or an inaccurate Scam Risk flag?',
        aVi: 'Submit ownership, counter-notice, or resolution proof via Online Support (/en/ho-tro) or the legal email below for human-reviewed Internal Appeal so Administrators can audit and clear or expire (EXPIRE) the record; independent out-of-court ADR also remains available.',
        aEn: 'Submit ownership, counter-notice, or resolution proof via Online Support (/en/ho-tro) or the legal email below for human-reviewed Internal Appeal so Administrators can audit and clear or expire (EXPIRE) the record; independent out-of-court ADR also remains available.',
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
    introVi: 'Published delivery coverage zones, universal eligibility and legal capacity, real-inventory caps, system rate limits, risk restrictions, refused categories, international sanctions compliance, and force majeure on {brandName}.',
    introEn: 'Published delivery coverage zones, universal eligibility and legal capacity, real-inventory caps, system rate limits, risk restrictions, refused categories, international sanctions compliance, and force majeure on {brandName}.',
    quickSummaryVi: 'Supply of goods and services on {brandName} is subject to supported delivery coverage zones published at checkout, universal age of majority / legal capacity, Strict Real Inventory (= 0 halts supply), Trust/Scam Risk safeguards, prohibited categories, and international sanctions compliance.',
    quickSummaryEn: 'Supply of goods and services on {brandName} is subject to supported delivery coverage zones published at checkout, universal age of majority / legal capacity, Strict Real Inventory (= 0 halts supply), Trust/Scam Risk safeguards, prohibited categories, and international sanctions compliance.',
    notesVi: [
      'Physical goods ship to supported delivery coverage zones published transparently at checkout via integrated regional and international logistics partners.',
      'Digital codes and accounts may carry server, regional activation, or OS compatibility limits—always verify specs before purchase.',
      'Strict Real Inventory Rule: when real stock reaches 0, supply halts automatically and displays OUT OF STOCK.',
      'High-risk transactions (Scam Risk BLOCKED stores), Article 09 Prohibited Goods, and sanctioned or export-restricted orders are strictly refused.',
    ],
    notesEn: [
      'Physical goods ship to supported delivery coverage zones published transparently at checkout via integrated regional and international logistics partners.',
      'Digital codes and accounts may carry server, regional activation, or OS compatibility limits—always verify specs before purchase.',
      'Strict Real Inventory Rule: when real stock reaches 0, supply halts automatically and displays OUT OF STOCK.',
      'High-risk transactions (Scam Risk BLOCKED stores), Article 09 Prohibited Goods, and sanctioned or export-restricted orders are strictly refused.',
    ],
    articles: [
      {
        index: 1,
        id: 'restrictions-section-1',
        titleVi: 'Published Delivery Coverage Zones & Digital Regional Limits',
        titleEn: 'Published Delivery Coverage Zones & Digital Regional Limits',
        summaryVi: 'Physical shipping across supported delivery zones published at checkout; regional/server restrictions disclosed on digital items.',
        summaryEn: 'Physical shipping across supported delivery zones published at checkout; regional/server restrictions disclosed on digital items.',
        clausesVi: [
          'Physical goods on {brandName} are supplied and delivered to the supported regional and international delivery coverage zones published dynamically at checkout through our integrated logistics partners. Offshore islands, remote zones, customs-restricted territories, or disaster-affected areas may face extended transit times or temporary carrier suspension.',
          'Digital codes, license keys, and online services deliver electronically but may carry activation region locks, OS compatibility limits (iOS/Android/Windows/macOS/Linux), or server constraints published on the product page. Buyers must verify compatibility prior to checkout.',
        ],
        clausesEn: [
          'Physical goods on {brandName} are supplied and delivered to the supported regional and international delivery coverage zones published dynamically at checkout through our integrated logistics partners. Offshore islands, remote zones, customs-restricted territories, or disaster-affected areas may face extended transit times or temporary carrier suspension.',
          'Digital codes, license keys, and online services deliver electronically but may carry activation region locks, OS compatibility limits (iOS/Android/Windows/macOS/Linux), or server constraints published on the product page. Buyers must verify compatibility prior to checkout.',
        ],
      },
      {
        index: 2,
        id: 'restrictions-section-2',
        titleVi: 'Universal Eligibility & Legal Capacity',
        titleEn: 'Universal Eligibility & Legal Capacity',
        summaryVi: 'Universal age of majority / 18+ legal capacity (or verifiable guardian consent); verified identity for Sellers and high-value payouts.',
        summaryEn: 'Universal age of majority / 18+ legal capacity (or verifiable guardian consent); verified identity for Sellers and high-value payouts.',
        clausesVi: [
          'Users registering and transacting must meet the universal age of majority with full legal capacity to enter binding agreements in their jurisdiction (at least 18 years old, or acting with verifiable parent/legal guardian consent and supervision where permitted by applicable law).',
          'Accounts opening a store or initiating high-value payouts must maintain truthful, accurately owned contact, KYBC identity, and payout account details for settlement and AML compliance.',
          '{brandName} reserves the right to restrict supply to accounts exhibiting impersonation, falsified details, minor-safety risks, or valid legal holds.',
        ],
        clausesEn: [
          'Users registering and transacting must meet the universal age of majority with full legal capacity to enter binding agreements in their jurisdiction (at least 18 years old, or acting with verifiable parent/legal guardian consent and supervision where permitted by applicable law).',
          'Accounts opening a store or initiating high-value payouts must maintain truthful, accurately owned contact, KYBC identity, and payout account details for settlement and AML compliance.',
          '{brandName} reserves the right to restrict supply to accounts exhibiting impersonation, falsified details, minor-safety risks, or valid legal holds.',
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
          'Strict Real Inventory Rule: Purchases are strictly capped at genuinely available physical stock or digital AUTO_VAULT inventory. At 0 stock, checkout locks automatically and displays OUT OF STOCK.',
          'During Flash Sales, Giveaways, or limited promotions, the platform may cap quantities per account, IP, or device to deter scalping and ensure fair access.',
          'Automated access via Personal AI API Keys (wcg_ai_usr_*) enforces technical caps of 600 requests/minute/key, max 3 concurrent devices, wallet spend disabled by default, and mandatory daily spend limits when enabled.',
        ],
        clausesEn: [
          'Strict Real Inventory Rule: Purchases are strictly capped at genuinely available physical stock or digital AUTO_VAULT inventory. At 0 stock, checkout locks automatically and displays OUT OF STOCK.',
          'During Flash Sales, Giveaways, or limited promotions, the platform may cap quantities per account, IP, or device to deter scalping and ensure fair access.',
          'Automated access via Personal AI API Keys (wcg_ai_usr_*) enforces technical caps of 600 requests/minute/key, max 3 concurrent devices, wallet spend disabled by default, and mandatory daily spend limits when enabled.',
        ],
      },
      {
        index: 4,
        id: 'restrictions-section-4',
        titleVi: 'Trust Score, Scam Risk & Pilot Feature Restrictions',
        titleEn: 'Trust Score, Scam Risk & Pilot Feature Restrictions',
        summaryVi: 'Auto-blocking of BLOCKED Scam Risk shops, Trust >= 60 for Daily Billing postpaid, and Pilot-gated Peer Market access.',
        summaryEn: 'Auto-blocking of BLOCKED Scam Risk shops, Trust >= 60 for Daily Billing postpaid, and Pilot-gated Peer Market access.',
        clausesVi: [
          'Sellers classified as BLOCKED under Scam Risk (based exclusively on verified official fraud advisories or confirmed links to banned fraud accounts) are automatically blocked from accepting checkouts to protect Buyers.',
          'Daily Postpaid Billing (POSTPAID_DAILY) is restricted to Buyers with a Trust Score of 60 or higher; overdue accounts face automated pre-expiry reminders and service pause until settled.',
          'Zero-Fee Direct Peer Market operates under administrative Pilot feature flags and is accessible only when enabled for eligible accounts.',
        ],
        clausesEn: [
          'Sellers classified as BLOCKED under Scam Risk (based exclusively on verified official fraud advisories or confirmed links to banned fraud accounts) are automatically blocked from accepting checkouts to protect Buyers.',
          'Daily Postpaid Billing (POSTPAID_DAILY) is restricted to Buyers with a Trust Score of 60 or higher; overdue accounts face automated pre-expiry reminders and service pause until settled.',
          'Zero-Fee Direct Peer Market operates under administrative Pilot feature flags and is accessible only when enabled for eligible accounts.',
        ],
      },
      {
        index: 5,
        id: 'restrictions-section-5',
        titleVi: 'Refused Categories, Sanctions / Export Controls & Force Majeure',
        titleEn: 'Refused Categories, Sanctions / Export Controls & Force Majeure',
        summaryVi: 'Absolute refusal of Article 09 Prohibited Goods, international sanctions & export-control compliance, and force majeure pauses.',
        summaryEn: 'Absolute refusal of Article 09 Prohibited Goods, international sanctions & export-control compliance, and force majeure pauses.',
        clausesVi: [
          '{brandName} refuses to list, host, or process any prohibited goods, third-party credentials, personal data (PII), illicit financial accounts, malware, counterfeits, unsafe/recalled goods, or unauthorized services detailed in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban).',
          'International Sanctions & Export-Control Compliance: {brandName} may restrict access, refuse supply, or block settlement for transactions involving comprehensively sanctioned territories, designated restricted persons or entities, or controlled/export-restricted items under applicable international trade and sanctions frameworks.',
          'Force Majeure: Service supply or delivery may experience temporary interruptions during scheduled/emergency infrastructure maintenance, upstream payment/telecom/carrier outages, natural disasters, or binding directives from competent authorities.',
        ],
        clausesEn: [
          '{brandName} refuses to list, host, or process any prohibited goods, third-party credentials, personal data (PII), illicit financial accounts, malware, counterfeits, unsafe/recalled goods, or unauthorized services detailed in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban).',
          'International Sanctions & Export-Control Compliance: {brandName} may restrict access, refuse supply, or block settlement for transactions involving comprehensively sanctioned territories, designated restricted persons or entities, or controlled/export-restricted items under applicable international trade and sanctions frameworks.',
          'Force Majeure: Service supply or delivery may experience temporary interruptions during scheduled/emergency infrastructure maintenance, upstream payment/telecom/carrier outages, natural disasters, or binding directives from competent authorities.',
        ],
      },
    ],
    faqs: [
      {
        id: 'restrictions-faq-1',
        qVi: 'Which delivery zones are supported for physical goods?',
        qEn: 'Which delivery zones are supported for physical goods?',
        aVi: 'Supported regional and international delivery coverage zones—along with live carrier tariffs and estimated transit times—are published dynamically at checkout based on your delivery address and Seller logistics coverage.',
        aEn: 'Supported regional and international delivery coverage zones—along with live carrier tariffs and estimated transit times—are published dynamically at checkout based on your delivery address and Seller logistics coverage.',
      },
      {
        id: 'restrictions-faq-2',
        qVi: 'Why is the Zero-Fee Direct Peer Market hidden or Daily Postpaid unavailable?',
        qEn: 'Why is the Zero-Fee Direct Peer Market hidden or Daily Postpaid unavailable?',
        aVi: 'The Zero-Fee Direct Peer Market appears only when enabled by Admin pilot settings, while Daily Postpaid Billing requires a minimum Buyer Trust Score of 60.',
        aEn: 'The Zero-Fee Direct Peer Market appears only when enabled by Admin pilot settings, while Daily Postpaid Billing requires a minimum Buyer Trust Score of 60.',
      },
      {
        id: 'restrictions-faq-3',
        qVi: 'Why are some listings unavailable for checkout even if visible?',
        qEn: 'Why are some listings unavailable for checkout even if visible?',
        aVi: 'Under our Strict Real Inventory Rule, Scam Risk controls, and sanctions/compliance safeguards, out-of-stock items (= 0), BLOCKED stores, or restricted destinations automatically disable checkout to protect Buyers.',
        aEn: 'Under our Strict Real Inventory Rule, Scam Risk controls, and sanctions/compliance safeguards, out-of-stock items (= 0), BLOCKED stores, or restricted destinations automatically disable checkout to protect Buyers.',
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
