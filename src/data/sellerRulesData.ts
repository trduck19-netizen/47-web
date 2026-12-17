/**
 * Universal Mall — Bilingual Seller & Platform Rules Dataset (8 Sections, VI & EN)
 *
 * Strictly aligned with live Universal Mall operations:
 * - Multi-industry physical (GHTK/GHN/Viettel Post, 168h escrow, 2% fee) + digital AUTO_VAULT (AES-256-GCM, 48h escrow, 5% fee)
 * - Strict Real Inventory Rule (0 stock = OUT OF STOCK), 2-Layer AI Moderation, Inter-Shop Affiliate (max 500% markup)
 * - Direct SePay / MoMo Direct (0% platform fee, direct seller refund obligation), Daily Billing (Trust >= 60)
 * - 4-Level Sanctions, Trust Score (75 initial, 5 tiers, anti-buff 3/30d min 10,000), Scam Risk (4 tiers + EXPIRE appeal)
 * - Continuous 2-Way Video Evidence (6-sided physical unboxing / uninterrupted digital activation recording)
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

export const DEFAULT_SELLER_RULES_VERSION = 'v2.0';
export const DEFAULT_SELLER_RULES_EFFECTIVE_DATE = '2026-12-05';
export const DEFAULT_SELLER_RULES_UPDATED_VI = 'December 2026';
export const DEFAULT_SELLER_RULES_UPDATED_EN = 'December 2026';

const RAW_IMPORTANT_NOTES_EN: string[] = [
  'Never insert personal phone numbers, Zalo, Telegram handles, or external group links into product thumbnails/descriptions to steer buyers off-platform.',
  'Strict Real Inventory Rule: list only genuinely available stock; AUTO_VAULT digital stock must be valid and properly formatted—empty or duplicate entries are forbidden.',
  'Default escrow protection is 48 hours for digital goods and 168 hours (7 days) for physical parcels; Direct SePay/MoMo sellers (0% platform fee) bear direct refund liability.',
  'Sellers start at 75 Trust Score points; severe violations or verified Scam Risk flags can trigger balance freezes, tier downgrades, or permanent termination.',
];

const RAW_IMPORTANT_NOTES_VI: string[] = RAW_IMPORTANT_NOTES_EN;

const RAW_SELLER_RULES_SPECS: RawLegalArticleSpec[] = [
  {
    index: 1,
    id: 'rules-section-1',
    titleVi: 'Preamble & Scope of Application',
    titleEn: 'Preamble & Scope of Application',
    summaryVi: 'Transparent, fair, and safe operating standards binding all Sellers on {brandName}.',
    summaryEn: 'Transparent, fair, and safe operating standards binding all Sellers on {brandName}.',
    clausesVi: [
      'These Seller Rules establish a transparent multi-industry marketplace protecting both Buyers and Sellers across physical goods, digital products, tech utilities, and licensed gaming services on {brandName}.',
      'Every individual or business registering a store or accessing the Seller Portal (/seller) agrees to comply with all 8 sections herein together with the 22-Article Terms of Service and Privacy Policy.',
      'Fraud, prohibited listings, off-platform payment solicitation, or intentional user harm triggers strict enforcement under our 4-level sanction matrix, up to balance freezes for restitution and permanent bans.',
    ],
    clausesEn: [
      'These Seller Rules establish a transparent multi-industry marketplace protecting both Buyers and Sellers across physical goods, digital products, tech utilities, and licensed gaming services on {brandName}.',
      'Every individual or business registering a store or accessing the Seller Portal (/seller) agrees to comply with all 8 sections herein together with the 22-Article Terms of Service and Privacy Policy.',
      'Fraud, prohibited listings, off-platform payment solicitation, or intentional user harm triggers strict enforcement under our 4-level sanction matrix, up to balance freezes for restitution and permanent bans.',
    ],
  },
  {
    index: 2,
    id: 'rules-section-2',
    highlightTagVi: 'Real Stock & 2-Layer AI',
    highlightTagEn: 'Real Stock & 2-Layer AI',
    titleVi: 'Product Listing Standards, Real Inventory & AI Moderation',
    titleEn: 'Product Listing Standards, Real Inventory & AI Moderation',
    summaryVi: 'Accurate categorization, zero phantom stock, no off-platform contacts, 2-layer AI moderation, and 500% Affiliate cap.',
    summaryEn: 'Accurate categorization, zero phantom stock, no off-platform contacts, 2-layer AI moderation, and 500% Affiliate cap.',
    clausesVi: [
      'Sellers must place each listing in the accurate industry category (Physical Goods, Digital Products, Tech Utilities, Licensed Games) with honest titles free of clickbait, excessive symbols, or keyword spam.',
      'Product descriptions must clearly state specifications, origin, delivery method (AUTO_VAULT instant delivery, manual delivery, or courier shipping), validity period, warranty scope, and any platform/regional restrictions.',
      'Strict Real Inventory Rule: Sellers may only list quantities genuinely available to fulfill. When real stock reaches 0, listings must display OUT OF STOCK; phantom stock and duplicate spam listings are strictly prohibited.',
      'Inserting personal phone numbers, Zalo, Telegram handles, external group links, or personal payment QR codes inside product thumbnails or descriptions to bypass escrow is strictly prohibited.',
      'All new or edited listings pass through our automated 2-Layer AI Moderation pipeline (Layer 1 rule & banned-term engine + Layer 2 LLM contextual audit). Flagged listings are held pending administrative review.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain approval where required, observe the default 500% markup cap, accept automatic pause-on-loss safeguards, and stay within API limits (600 req/min/key).',
    ],
    clausesEn: [
      'Sellers must place each listing in the accurate industry category (Physical Goods, Digital Products, Tech Utilities, Licensed Games) with honest titles free of clickbait, excessive symbols, or keyword spam.',
      'Product descriptions must clearly state specifications, origin, delivery method (AUTO_VAULT instant delivery, manual delivery, or courier shipping), validity period, warranty scope, and any platform/regional restrictions.',
      'Strict Real Inventory Rule: Sellers may only list quantities genuinely available to fulfill. When real stock reaches 0, listings must display OUT OF STOCK; phantom stock and duplicate spam listings are strictly prohibited.',
      'Inserting personal phone numbers, Zalo, Telegram handles, external group links, or personal payment QR codes inside product thumbnails or descriptions to bypass escrow is strictly prohibited.',
      'All new or edited listings pass through our automated 2-Layer AI Moderation pipeline (Layer 1 rule & banned-term engine + Layer 2 LLM contextual audit). Flagged listings are held pending administrative review.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain approval where required, observe the default 500% markup cap, accept automatic pause-on-loss safeguards, and stay within API limits (600 req/min/key).',
    ],
  },
  {
    index: 3,
    id: 'rules-section-3',
    highlightTagVi: '48h / 168h Escrow',
    highlightTagEn: '48h / 168h Escrow',
    titleVi: 'Fulfillment, Courier Shipping & Warranty Mechanics',
    titleEn: 'Fulfillment, Courier Shipping & Warranty Mechanics',
    summaryVi: 'AES-256-GCM AUTO_VAULT standards, GHTK/GHN/Viettel Post dispatch, and 48h digital / 168h physical escrow terms.',
    summaryEn: 'AES-256-GCM AUTO_VAULT standards, GHTK/GHN/Viettel Post dispatch, and 48h digital / 168h physical escrow terms.',
    clausesVi: [
      'Automated Digital Fulfillment (AUTO_VAULT): Uploaded license keys, giftcodes, and digital credentials are encrypted with AES-256-GCM. Sellers are 100% responsible for uploaded stock integrity—empty lines, fake codes, reused items, or malformed payloads are strictly prohibited.',
      'Manual Digital Delivery & Services: Sellers must fulfill within the stated processing window. Unjustified delays entitle Buyers to cancel and receive a full refund.',
      'Physical Packaging & Shipping: Sellers must package items securely and generate accurate shipping labels through integrated carriers (GHTK, GHN, Viettel Post) within handling deadlines, matching the exact advertised specs and quantities.',
      'Platform default escrow holds apply for 48 hours on digital orders and 168 hours (7 days) on physical deliveries. Where a Seller states no longer warranty, the platform baseline protection applies.',
      'For subscription/fixed-term digital services (monthly plans, VPS, recurring tools), warranty covers the entire purchased duration; unfixable mid-term failures require replacement or pro-rata refund for unused time.',
    ],
    clausesEn: [
      'Automated Digital Fulfillment (AUTO_VAULT): Uploaded license keys, giftcodes, and digital credentials are encrypted with AES-256-GCM. Sellers are 100% responsible for uploaded stock integrity—empty lines, fake codes, reused items, or malformed payloads are strictly prohibited.',
      'Manual Digital Delivery & Services: Sellers must fulfill within the stated processing window. Unjustified delays entitle Buyers to cancel and receive a full refund.',
      'Physical Packaging & Shipping: Sellers must package items securely and generate accurate shipping labels through integrated carriers (GHTK, GHN, Viettel Post) within handling deadlines, matching the exact advertised specs and quantities.',
      'Platform default escrow holds apply for 48 hours on digital orders and 168 hours (7 days) on physical deliveries. Where a Seller states no longer warranty, the platform baseline protection applies.',
      'For subscription/fixed-term digital services (monthly plans, VPS, recurring tools), warranty covers the entire purchased duration; unfixable mid-term failures require replacement or pro-rata refund for unused time.',
    ],
  },
  {
    index: 4,
    id: 'rules-section-4',
    titleVi: 'Fees, Direct Payment Gateways (SePay/MoMo 0%), Vouchers & Payouts',
    titleEn: 'Fees, Direct Payment Gateways (SePay/MoMo 0%), Vouchers & Payouts',
    summaryVi: 'Transparent 5% digital / 2% physical escrow fees, 0% Direct SePay/MoMo commission, Daily Billing, and 500 {coreUnitName} payout review.',
    summaryEn: 'Transparent 5% digital / 2% physical escrow fees, 0% Direct SePay/MoMo commission, Daily Billing, and 500 {coreUnitName} payout review.',
    clausesVi: [
      'For standard escrow-protected orders via {coreUnitName} Wallet, reference platform commission published in Seller Center defaults to 5% for digital items and 2% for physical items. Order proceeds remain in HOLD ledger status until buyer confirmation or dispute-free escrow expiry.',
      'Seller Payouts: Sellers withdraw available balances to verified bank accounts in their own name. Payout requests at or above the security threshold (default 500 {coreUnitName}) undergo administrative review for AML and anti-fraud safety.',
      'Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT): Sellers may connect their own SePay bank or MoMo gateway at 0% default platform commission (any gateway provider fee is borne by the Seller). Because funds settle directly to the Seller, the Seller bears direct refund duty for defective/canceled orders; refusing valid refunds triggers Trust Score penalties and gateway revocation.',
      'Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY): Sellers must disclose billing cycles clearly via Direct SePay. Postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated pre-expiry reminders before suspension.',
      'Shop Vouchers: Sellers configure vouchers in Seller Center under Shopee-style 2-tier stacking rules (max 1 Freeship + 1 Order Discount) and must not artificially inflate base prices to fabricate fake discounts.',
    ],
    clausesEn: [
      'For standard escrow-protected orders via {coreUnitName} Wallet, reference platform commission published in Seller Center defaults to 5% for digital items and 2% for physical items. Order proceeds remain in HOLD ledger status until buyer confirmation or dispute-free escrow expiry.',
      'Seller Payouts: Sellers withdraw available balances to verified bank accounts in their own name. Payout requests at or above the security threshold (default 500 {coreUnitName}) undergo administrative review for AML and anti-fraud safety.',
      'Direct Seller Gateways (DIRECT_SEPAY & MOMO_DIRECT): Sellers may connect their own SePay bank or MoMo gateway at 0% default platform commission (any gateway provider fee is borne by the Seller). Because funds settle directly to the Seller, the Seller bears direct refund duty for defective/canceled orders; refusing valid refunds triggers Trust Score penalties and gateway revocation.',
      'Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY): Sellers must disclose billing cycles clearly via Direct SePay. Postpaid eligibility requires a minimum Buyer Trust Score of 60, with automated pre-expiry reminders before suspension.',
      'Shop Vouchers: Sellers configure vouchers in Seller Center under Shopee-style 2-tier stacking rules (max 1 Freeship + 1 Order Discount) and must not artificially inflate base prices to fabricate fake discounts.',
    ],
  },
  {
    index: 5,
    id: 'rules-section-5',
    highlightTagVi: 'Zero Tolerance',
    highlightTagEn: 'Zero Tolerance',
    titleVi: 'Strictly Prohibited Seller Conduct',
    titleEn: 'Strictly Prohibited Seller Conduct',
    summaryVi: 'Zero tolerance for banned items, duplicate code sales, off-platform steering, review/trust buffing, and competitor defamation.',
    summaryEn: 'Zero tolerance for banned items, duplicate code sales, off-platform steering, review/trust buffing, and competitor defamation.',
    clausesVi: [
      'Listing, advertising, or trading any item under Prohibited Goods in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban) is strictly forbidden—including personal data/PII/national IDs, third-party bank/e-wallet accounts (Penal Code Art. 291), malware/cyberattack tools, cracked software, counterfeits, and unlicensed gaming services.',
      'Selling the exact same license key, giftcode, or private account to multiple Buyers is strictly prohibited unless explicitly labeled as a "Shared" plan in both title and description where lawful.',
      'Selling pre-locked, misdescribed, or subsequently reclaimed ("pulled back") accounts after delivery is strictly prohibited.',
      'Soliciting or pressuring Buyers to pay outside the platform for standard marketplace orders to bypass escrow and audit trails is strictly prohibited.',
      'Creating sockpuppet accounts for self-purchasing, fake sales inflation, fake 5-star reviews ("review buffing"), or circular wash-trading to inflate Trust Scores is strictly prohibited.',
      'Placing sabotage orders, posting fabricated negative reviews, or defaming competing stores on the platform is strictly prohibited.',
    ],
    clausesEn: [
      'Listing, advertising, or trading any item under Prohibited Goods in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban) is strictly forbidden—including personal data/PII/national IDs, third-party bank/e-wallet accounts (Penal Code Art. 291), malware/cyberattack tools, cracked software, counterfeits, and unlicensed gaming services.',
      'Selling the exact same license key, giftcode, or private account to multiple Buyers is strictly prohibited unless explicitly labeled as a "Shared" plan in both title and description where lawful.',
      'Selling pre-locked, misdescribed, or subsequently reclaimed ("pulled back") accounts after delivery is strictly prohibited.',
      'Soliciting or pressuring Buyers to pay outside the platform for standard marketplace orders to bypass escrow and audit trails is strictly prohibited.',
      'Creating sockpuppet accounts for self-purchasing, fake sales inflation, fake 5-star reviews ("review buffing"), or circular wash-trading to inflate Trust Scores is strictly prohibited.',
      'Placing sabotage orders, posting fabricated negative reviews, or defaming competing stores on the platform is strictly prohibited.',
    ],
  },
  {
    index: 6,
    id: 'rules-section-6',
    titleVi: 'Four-Level Violation & Sanction Framework',
    titleEn: 'Four-Level Violation & Sanction Framework',
    summaryVi: 'Graduated enforcement from Level 1 Warning to Level 4 Permanent Ban, victim restitution, and Scam Risk listing.',
    summaryEn: 'Graduated enforcement from Level 1 Warning to Level 4 Permanent Ban, victim restitution, and Scam Risk listing.',
    clausesVi: [
      'Level 1 — Warning: Misplaced categories, duplicate spam listings, slow customer response, or first-time delivery delay. Penalty: listing removal, formal warning, and 3-day new-listing cooldown.',
      'Level 2 — Selling Restriction & Trust Deduction: First-offense review manipulation, refusing valid warranty despite clear buyer proof, fake discount inflation, or abusive conduct toward Buyers/Staff. Penalty: 7–14 day selling suspension, Trust Score deduction, and removal of fraudulent reviews.',
      'Level 3 — Temporary Suspension & Balance Freeze: Suspected systematic fraud, mass duplicate/defective fulfillment, off-platform steering, or refusing valid Direct SePay/MoMo refunds. Penalty: 30-day store lock (or until all disputes settle), direct gateway revocation, and full wallet balance freeze for loss reconciliation.',
      'Level 4 — Permanent Ban & Restitution: Asset misappropriation/scams, prohibited listings (malware, PII, bank accounts, illegal items), reclaiming sold accounts, or repeated Level 3 offenses. Penalty: permanent ban across linked accounts (IP, device, bank info), hashed identifier logging in Scam Risk, balance forfeiture toward victim restitution, and full cooperation with law enforcement.',
    ],
    clausesEn: [
      'Level 1 — Warning: Misplaced categories, duplicate spam listings, slow customer response, or first-time delivery delay. Penalty: listing removal, formal warning, and 3-day new-listing cooldown.',
      'Level 2 — Selling Restriction & Trust Deduction: First-offense review manipulation, refusing valid warranty despite clear buyer proof, fake discount inflation, or abusive conduct toward Buyers/Staff. Penalty: 7–14 day selling suspension, Trust Score deduction, and removal of fraudulent reviews.',
      'Level 3 — Temporary Suspension & Balance Freeze: Suspected systematic fraud, mass duplicate/defective fulfillment, off-platform steering, or refusing valid Direct SePay/MoMo refunds. Penalty: 30-day store lock (or until all disputes settle), direct gateway revocation, and full wallet balance freeze for loss reconciliation.',
      'Level 4 — Permanent Ban & Restitution: Asset misappropriation/scams, prohibited listings (malware, PII, bank accounts, illegal items), reclaiming sold accounts, or repeated Level 3 offenses. Penalty: permanent ban across linked accounts (IP, device, bank info), hashed identifier logging in Scam Risk, balance forfeiture toward victim restitution, and full cooperation with law enforcement.',
    ],
  },
  {
    index: 7,
    id: 'rules-section-7',
    titleVi: 'Trust Score (0–100) & Scam Risk Screening',
    titleEn: 'Trust Score (0–100) & Scam Risk Screening',
    summaryVi: '75-point starting score across 5 tiers, 3/30-day anti-buff cap, and 4-tier Scam Risk screening with audited appeals.',
    summaryEn: '75-point starting score across 5 tiers, 3/30-day anti-buff cap, and 4-tier Scam Risk screening with audited appeals.',
    clausesVi: [
      'Trust Score measures verified Seller reliability on a 0–100 scale. Newly activated stores start at 75 points across five tiers: DIAMOND (≥ 90 — priority trust badge), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40 — caution banner shown to buyers), and HIGH_RISK (< 40 — listing restrictions/probation).',
      'Anti-Buff Accrual Safeguards: Positive Trust awards trigger only on completed orders meeting the minimum qualifying value (default 10,000 {coreUnitName}) and are capped at 3 awards per 30 days for the same Buyer–Seller pair.',
      'Trust Score is automatically deducted with transparent audit logs for seller-at-fault dispute losses, defective/missing deliveries, Direct SePay/MoMo refund non-compliance, or verified abuse reports.',
      'Scam Risk Screening checks payment/contact identifiers (bank account, phone, Facebook, TikTok, domain, email) using one-way SHA-256 + Pepper Salt across four levels: SAFE, CAUTION (risk ≥ 30), HIGH (risk ≥ 70), and BLOCKED (exclusively from NCSC/VNEID feeds or verified links to internally banned accounts).',
      'Right of Appeal & Clearance: Sellers mistakenly flagged as CAUTION/HIGH/BLOCKED may submit verified evidence for administrative review. Approved clearances or report expirations (EXPIRE) create atomic audit logs and recalculate shop risk immediately.',
    ],
    clausesEn: [
      'Trust Score measures verified Seller reliability on a 0–100 scale. Newly activated stores start at 75 points across five tiers: DIAMOND (≥ 90 — priority trust badge), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40 — caution banner shown to buyers), and HIGH_RISK (< 40 — listing restrictions/probation).',
      'Anti-Buff Accrual Safeguards: Positive Trust awards trigger only on completed orders meeting the minimum qualifying value (default 10,000 {coreUnitName}) and are capped at 3 awards per 30 days for the same Buyer–Seller pair.',
      'Trust Score is automatically deducted with transparent audit logs for seller-at-fault dispute losses, defective/missing deliveries, Direct SePay/MoMo refund non-compliance, or verified abuse reports.',
      'Scam Risk Screening checks payment/contact identifiers (bank account, phone, Facebook, TikTok, domain, email) using one-way SHA-256 + Pepper Salt across four levels: SAFE, CAUTION (risk ≥ 30), HIGH (risk ≥ 70), and BLOCKED (exclusively from NCSC/VNEID feeds or verified links to internally banned accounts).',
      'Right of Appeal & Clearance: Sellers mistakenly flagged as CAUTION/HIGH/BLOCKED may submit verified evidence for administrative review. Approved clearances or report expirations (EXPIRE) create atomic audit logs and recalculate shop risk immediately.',
    ],
  },
  {
    index: 8,
    id: 'rules-section-8',
    titleVi: 'Video Evidence Standards & Two-Way Dispute Reconciliation',
    titleEn: 'Video Evidence Standards & Two-Way Dispute Reconciliation',
    summaryVi: 'Unedited video standards for physical unboxing (all 6 sides) and digital activation, with all mediation kept in on-platform chat.',
    summaryEn: 'Unedited video standards for physical unboxing (all 6 sides) and digital activation, with all mediation kept in on-platform chat.',
    clausesVi: [
      'Physical Orders: Buyers are strongly advised to record continuous, unedited unboxing videos clearly showing all 6 sides of the parcel and the shipping label; Sellers should retain packing videos/photos bearing the tracking label to reconcile transit damage or shortages.',
      'Digital Goods & Accounts: Buyers should capture continuous, unedited screen recordings starting from opening the Order/Code Vault on {brandName}, copying credentials/keys, through the first login/activation attempt, with system clock and any error message clearly visible.',
      'Continuous, unedited, time-stamped video recordings serve as highest-priority evidence during administrative dispute arbitration. Claims lacking verifiable evidence may be declined and escrowed funds released per standard timelines.',
      'All troubleshooting, replacement deliveries, and refund agreements must occur inside on-platform messaging on {brandName}. Off-platform chat logs (personal Zalo/Telegram) cannot automatically override on-platform audit trails.',
    ],
    clausesEn: [
      'Physical Orders: Buyers are strongly advised to record continuous, unedited unboxing videos clearly showing all 6 sides of the parcel and the shipping label; Sellers should retain packing videos/photos bearing the tracking label to reconcile transit damage or shortages.',
      'Digital Goods & Accounts: Buyers should capture continuous, unedited screen recordings starting from opening the Order/Code Vault on {brandName}, copying credentials/keys, through the first login/activation attempt, with system clock and any error message clearly visible.',
      'Continuous, unedited, time-stamped video recordings serve as highest-priority evidence during administrative dispute arbitration. Claims lacking verifiable evidence may be declined and escrowed funds released per standard timelines.',
      'All troubleshooting, replacement deliveries, and refund agreements must occur inside on-platform messaging on {brandName}. Off-platform chat logs (personal Zalo/Telegram) cannot automatically override on-platform audit trails.',
    ],
  },
];

const RAW_SELLER_RULES_FAQS: RawLegalFaqSpec[] = [
  {
    id: 'rules-faq-1',
    qVi: 'Can I put my personal Telegram or Zalo handle on product images for customer support?',
    qEn: 'Can I put my personal Telegram or Zalo handle on product images for customer support?',
    aVi: 'No. Placing phone numbers, Zalo, Telegram handles, or external group links in thumbnails/descriptions to steer deals off-platform is prohibited and risks listing removal or suspension. Use the built-in Messaging Center instead.',
    aEn: 'No. Placing phone numbers, Zalo, Telegram handles, or external group links in thumbnails/descriptions to steer deals off-platform is prohibited and risks listing removal or suspension. Use the built-in Messaging Center instead.',
  },
  {
    id: 'rules-faq-2',
    qVi: 'How do escrow hold periods differ between digital and physical orders?',
    qEn: 'How do escrow hold periods differ between digital and physical orders?',
    aVi: 'Escrow-protected orders hold funds for 48 hours by default for digital items and 168 hours (7 days) for physical items. Funds release immediately upon buyer confirmation or dispute-free expiry.',
    aEn: 'Escrow-protected orders hold funds for 48 hours by default for digital items and 168 hours (7 days) for physical items. Funds release immediately upon buyer confirmation or dispute-free expiry.',
  },
  {
    id: 'rules-faq-3',
    qVi: 'With 0% commission Direct SePay / MoMo gateways, who handles refunds if an order fails?',
    qEn: 'With 0% commission Direct SePay / MoMo gateways, who handles refunds if an order fails?',
    aVi: 'Because funds transfer directly to the Seller’s bank/MoMo account (0% platform commission), the Seller bears direct refund responsibility. Refusing valid refunds triggers Trust Score penalties and gateway revocation.',
    aEn: 'Because funds transfer directly to the Seller’s bank/MoMo account (0% platform commission), the Seller bears direct refund responsibility. Refusing valid refunds triggers Trust Score penalties and gateway revocation.',
  },
  {
    id: 'rules-faq-4',
    qVi: 'What Trust Score does a new Seller start with and how do I reach DIAMOND tier?',
    qEn: 'What Trust Score does a new Seller start with and how do I reach DIAMOND tier?',
    aVi: 'Newly activated stores start at 75 points (TRUSTED tier). Consistently completing real qualifying orders (min 10,000 {coreUnitName}) on time without disputes moves your store to ≥ 90 points (DIAMOND tier).',
    aEn: 'Newly activated stores start at 75 points (TRUSTED tier). Consistently completing real qualifying orders (min 10,000 {coreUnitName}) on time without disputes moves your store to ≥ 90 points (DIAMOND tier).',
  },
];

export function buildSellerRulesDocument(
  lang: LegalLang,
  vars: LegalBrandVars,
  cms?: LegalCmsOverride | null
): LegalDocumentBundle {
  const isEn = lang === 'en';
  const version = (cms?.version || DEFAULT_SELLER_RULES_VERSION).trim();
  const effectiveDate = (cms?.effectiveDate || DEFAULT_SELLER_RULES_EFFECTIVE_DATE).trim();
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_SELLER_RULES_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_SELLER_RULES_UPDATED_VI).trim();

  const pageTitle = isEn
    ? 'Seller & Platform Rules'
    : (cms?.title && cms.title.trim()) || 'Seller & Platform Rules';

  const intro = interpolateLegalTokens(
    'Operational standards, real-inventory requirements, fulfillment SLAs, fee transparency, Trust Score & Scam Risk rules, and 4-level enforcement governing Sellers on {brandName}.',
    vars
  );

  const quickSummaryTitle = 'Quick Summary';
  const quickSummaryText = interpolateLegalTokens(
    'Every Seller on {brandName} must list lawful goods with genuine stock, deliver accurately via AUTO_VAULT or courier, keep transactions on-platform, and honor 48h digital / 168h physical protection. Violations follow a transparent 4-level sanction matrix.',
    vars
  );

  const importantNotes = (isEn ? RAW_IMPORTANT_NOTES_EN : RAW_IMPORTANT_NOTES_VI).map((n) =>
    interpolateLegalTokens(n, vars)
  );

  const articles: LegalArticle[] = RAW_SELLER_RULES_SPECS.map((spec) => {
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

  const faqs: LegalFaqItem[] = RAW_SELLER_RULES_FAQS.map((item) => ({
    id: item.id,
    question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  return {
    version,
    effectiveDate,
    lastUpdatedLabel,
    pageTitle,
    intro,
    quickSummaryTitle,
    quickSummaryText,
    importantNotes,
    articles,
    faqs,
    legalEntityName: isEn
      ? (cms?.legalEntityNameEn || cms?.legalEntityNameVi || vars.brandName).trim()
      : (cms?.legalEntityNameVi || vars.brandName).trim(),
    legalEntityAddress: (cms?.legalEntityAddress || '').trim(),
    legalEmail: (cms?.legalEmail || vars.supportEmail || '').trim(),
    customNotice: isEn ? (cms?.customNoticeEn || '').trim() : (cms?.customNoticeVi || '').trim(),
    customAddendum: isEn
      ? (cms?.customAddendumEn || '').trim()
      : (cms?.customAddendumVi || '').trim(),
  };
}

export function buildSellerRulesOfflineHtml(
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars
): string {
  return buildLegalOfflineHtml(lang, doc, vars, '/quy-dinh-nguoi-ban');
}
