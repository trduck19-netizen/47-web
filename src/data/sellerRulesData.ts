/**
 * Universal Mall — Bilingual Seller & Platform Rules Dataset (8 Sections, VI & EN)
 *
 * Aligned with International E-Commerce & Digital Marketplace Governance Standards
 * and live Universal Mall operations:
 * - Multi-industry physical (integrated regional/international carriers, 168h escrow, 2% fee)
 *   + digital AUTO_VAULT (AES-256-GCM, 48h escrow, 5% fee)
 * - KYBC Seller Identity Traceability, Sponsored/Ranking Transparency, Ban on Dark Patterns, Product Safety & Recall Duties
 * - Strict Real Inventory Rule (0 stock = OUT OF STOCK), 2-Layer AI Moderation, Inter-Shop Affiliate (max 500% markup, auto-pause-on-loss)
 * - Verified Direct Seller Payment Gateways (0% platform fee, direct seller refund obligation), Daily Billing (Trust >= 60), 2-tier vouchers
 * - 4-Level Sanctions + Written Statement of Reasons + Human-Reviewed Internal Appeal & Independent Out-of-Court Dispute Settlement
 * - Trust Score (75 initial, 5 tiers, anti-buff 3/30d min 10,000), Scam Risk (4 tiers + EXPIRE appeal)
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

export const DEFAULT_SELLER_RULES_VERSION = 'v3.0';
export const DEFAULT_SELLER_RULES_EFFECTIVE_DATE = '2026-12-17';
export const DEFAULT_SELLER_RULES_UPDATED_VI = 'December 2026';
export const DEFAULT_SELLER_RULES_UPDATED_EN = 'December 2026';

const RAW_IMPORTANT_NOTES_EN: string[] = [
  'Never insert personal phone numbers, off-platform messaging app handles, personal payment links, or external group links into product thumbnails or descriptions to steer Buyers off-platform.',
  'Strict Real Inventory & Safety Rule: list only genuinely available stock (0 = OUT OF STOCK), maintain valid AES-256-GCM AUTO_VAULT payloads, avoid dark patterns, and promptly delist recalled or unsafe goods.',
  'Default escrow protection is 48 hours for digital goods and 168 hours (7 days) for physical parcels; Verified Direct Seller Payment Gateways (0% platform commission) carry direct Seller refund liability.',
  'Sellers start at 75 Trust Score points; verified violations or Scam Risk flags follow a 4-level sanction framework backed by a written Statement of Reasons, human-reviewed Internal Appeal, and independent out-of-court dispute options.',
];

const RAW_IMPORTANT_NOTES_VI: string[] = RAW_IMPORTANT_NOTES_EN;

const RAW_SELLER_RULES_SPECS: RawLegalArticleSpec[] = [
  {
    index: 1,
    id: 'rules-section-1',
    titleVi: 'Preamble, Global Scope & Seller Identity Traceability (KYBC)',
    titleEn: 'Preamble, Global Scope & Seller Identity Traceability (KYBC)',
    summaryVi: 'Global multi-industry operating standards, mandatory trader identity traceability, and truthfulness binding all Sellers on {brandName}.',
    summaryEn: 'Global multi-industry operating standards, mandatory trader identity traceability, and truthfulness binding all Sellers on {brandName}.',
    clausesVi: [
      'These Seller Rules establish transparent, international multi-industry marketplace standards protecting both Buyers and Sellers across physical goods, digital products, software and tech utilities, and licensed digital entertainment on {brandName}.',
      'Every individual or business entity registering a store or accessing the Seller Portal (/seller) agrees to comply with all 8 sections herein together with the 22-Article Terms of Service, Privacy Policy, and Independent Commerce Policies.',
      'Seller Identity Traceability (KYBC) & Truthfulness: Prior to offering goods or services to Buyers, every Seller must provide accurate, up-to-date trader identity details—including legal or trade name, verified contact email and phone number, registered address or jurisdiction of operation, verifiable payout account details, and applicable business or tax identifiers—and self-certify that all listed offerings comply with applicable product safety, intellectual property, and consumer-protection rules.',
      'Falsified trader disclosures, impersonation, fraudulent conduct, prohibited listings, or off-platform payment solicitation trigger graduated enforcement under our 4-level sanction matrix, up to balance freezes for buyer restitution and permanent account termination.',
    ],
    clausesEn: [
      'These Seller Rules establish transparent, international multi-industry marketplace standards protecting both Buyers and Sellers across physical goods, digital products, software and tech utilities, and licensed digital entertainment on {brandName}.',
      'Every individual or business entity registering a store or accessing the Seller Portal (/seller) agrees to comply with all 8 sections herein together with the 22-Article Terms of Service, Privacy Policy, and Independent Commerce Policies.',
      'Seller Identity Traceability (KYBC) & Truthfulness: Prior to offering goods or services to Buyers, every Seller must provide accurate, up-to-date trader identity details—including legal or trade name, verified contact email and phone number, registered address or jurisdiction of operation, verifiable payout account details, and applicable business or tax identifiers—and self-certify that all listed offerings comply with applicable product safety, intellectual property, and consumer-protection rules.',
      'Falsified trader disclosures, impersonation, fraudulent conduct, prohibited listings, or off-platform payment solicitation trigger graduated enforcement under our 4-level sanction matrix, up to balance freezes for buyer restitution and permanent account termination.',
    ],
  },
  {
    index: 2,
    id: 'rules-section-2',
    highlightTagVi: 'Real Stock, AI & Safety',
    highlightTagEn: 'Real Stock, AI & Safety',
    titleVi: 'Listing Accuracy, Real Inventory, AI Moderation & Product Safety',
    titleEn: 'Listing Accuracy, Real Inventory, AI Moderation & Product Safety',
    summaryVi: 'Honest categorization, Strict Real Inventory (0 = OUT OF STOCK), 2-Layer AI Moderation, 500% Affiliate cap, ranking transparency, ban on dark patterns, and product recall duties.',
    summaryEn: 'Honest categorization, Strict Real Inventory (0 = OUT OF STOCK), 2-Layer AI Moderation, 500% Affiliate cap, ranking transparency, ban on dark patterns, and product recall duties.',
    clausesVi: [
      'Sellers must place each listing in the accurate industry category (Physical Goods, Digital Products, Tech Utilities, Licensed Digital Entertainment) with truthful titles, images, and descriptions clearly disclosing specifications, origin, delivery method (AUTO_VAULT instant delivery, manual delivery, or carrier shipping), validity period, warranty scope, and any technical or regional compatibility restrictions.',
      'Strict Real Inventory Rule: Sellers may list only quantities genuinely available to fulfill. When real inventory reaches 0, listings must automatically display OUT OF STOCK; phantom stock, placeholder inventory, and duplicate spam listings are strictly prohibited.',
      'Sponsored Placement, Ranking Transparency & Ban on Dark Patterns: Paid promotional visibility must operate solely through official platform tools clearly disclosed as sponsored. Sellers must never use manipulative interface practices ("dark patterns"), including deceptive urgency countdown timers, fabricated low-stock or fake scarcity notices, hidden mandatory charges, or misleading default add-ons.',
      'Product Safety & Recall Duties: Sellers warrant that every listed physical and digital item meets applicable safety and conformity standards. Upon learning that a listed or previously sold item is unsafe, defective, or subject to a safety advisory or recall, the Seller must immediately delist the product, notify {brandName} and affected Buyers without undue delay, and provide prompt free replacement, repair, or full refund remedies.',
      'Inserting personal phone numbers, off-platform messaging app handles, external group links, or personal payment QR codes inside product thumbnails, descriptions, or store bios to bypass escrow and audit trails is strictly prohibited.',
      'All new or edited listings pass through our automated 2-Layer AI Moderation pipeline (Layer 1 deterministic rule and banned-term screening + Layer 2 LLM contextual safety audit). Flagged listings are held pending administrative human review.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain approval where required, observe the default 500% markup cap, accept automatic pause-on-loss safeguards when upstream costs rise, and remain within technical API limits (600 requests/minute/key and up to 3 concurrent devices where applicable).',
    ],
    clausesEn: [
      'Sellers must place each listing in the accurate industry category (Physical Goods, Digital Products, Tech Utilities, Licensed Digital Entertainment) with truthful titles, images, and descriptions clearly disclosing specifications, origin, delivery method (AUTO_VAULT instant delivery, manual delivery, or carrier shipping), validity period, warranty scope, and any technical or regional compatibility restrictions.',
      'Strict Real Inventory Rule: Sellers may list only quantities genuinely available to fulfill. When real inventory reaches 0, listings must automatically display OUT OF STOCK; phantom stock, placeholder inventory, and duplicate spam listings are strictly prohibited.',
      'Sponsored Placement, Ranking Transparency & Ban on Dark Patterns: Paid promotional visibility must operate solely through official platform tools clearly disclosed as sponsored. Sellers must never use manipulative interface practices ("dark patterns"), including deceptive urgency countdown timers, fabricated low-stock or fake scarcity notices, hidden mandatory charges, or misleading default add-ons.',
      'Product Safety & Recall Duties: Sellers warrant that every listed physical and digital item meets applicable safety and conformity standards. Upon learning that a listed or previously sold item is unsafe, defective, or subject to a safety advisory or recall, the Seller must immediately delist the product, notify {brandName} and affected Buyers without undue delay, and provide prompt free replacement, repair, or full refund remedies.',
      'Inserting personal phone numbers, off-platform messaging app handles, external group links, or personal payment QR codes inside product thumbnails, descriptions, or store bios to bypass escrow and audit trails is strictly prohibited.',
      'All new or edited listings pass through our automated 2-Layer AI Moderation pipeline (Layer 1 deterministic rule and banned-term screening + Layer 2 LLM contextual safety audit). Flagged listings are held pending administrative human review.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain approval where required, observe the default 500% markup cap, accept automatic pause-on-loss safeguards when upstream costs rise, and remain within technical API limits (600 requests/minute/key and up to 3 concurrent devices where applicable).',
    ],
  },
  {
    index: 3,
    id: 'rules-section-3',
    highlightTagVi: '48h / 168h Escrow',
    highlightTagEn: '48h / 168h Escrow',
    titleVi: 'Fulfillment, Integrated Carrier Shipping & Warranty Mechanics',
    titleEn: 'Fulfillment, Integrated Carrier Shipping & Warranty Mechanics',
    summaryVi: 'AES-256-GCM AUTO_VAULT standards, timely manual fulfillment, integrated regional/international carrier shipping, 48h digital / 168h physical escrow, and subscription pro-rata warranty.',
    summaryEn: 'AES-256-GCM AUTO_VAULT standards, timely manual fulfillment, integrated regional/international carrier shipping, 48h digital / 168h physical escrow, and subscription pro-rata warranty.',
    clausesVi: [
      'Automated Digital Fulfillment (AUTO_VAULT): Uploaded license keys, giftcodes, and digital credentials are encrypted at rest with AES-256-GCM. Sellers are 100% responsible for uploaded stock integrity—empty lines, invalid keys, reused credentials, or malformed payloads are strictly prohibited.',
      'Manual Digital Delivery & Services: Sellers must fulfill orders within the stated processing window and maintain fulfillment proof inside the on-platform order thread. Unjustified delays entitle Buyers to cancel for a 100% refund.',
      'Physical Packaging & Integrated Shipping: Sellers must package physical goods securely and dispatch orders within handling deadlines via integrated regional or international shipping carriers with accurate labels, real-time tracking sync, and exact advertised specifications and quantities.',
      'Platform default escrow holds apply for 48 hours on digital orders and 168 hours (7 days) on physical deliveries. Where a Seller states no longer commercial warranty, this baseline platform protection applies alongside any non-waivable statutory consumer remedies.',
      'For subscription or fixed-term digital services (monthly plans, hosting, VPS, or recurring software tools), warranty covers the entire purchased duration; unfixable mid-term failures require prompt replacement or a pro-rata refund for the unused period.',
    ],
    clausesEn: [
      'Automated Digital Fulfillment (AUTO_VAULT): Uploaded license keys, giftcodes, and digital credentials are encrypted at rest with AES-256-GCM. Sellers are 100% responsible for uploaded stock integrity—empty lines, invalid keys, reused credentials, or malformed payloads are strictly prohibited.',
      'Manual Digital Delivery & Services: Sellers must fulfill orders within the stated processing window and maintain fulfillment proof inside the on-platform order thread. Unjustified delays entitle Buyers to cancel for a 100% refund.',
      'Physical Packaging & Integrated Shipping: Sellers must package physical goods securely and dispatch orders within handling deadlines via integrated regional or international shipping carriers with accurate labels, real-time tracking sync, and exact advertised specifications and quantities.',
      'Platform default escrow holds apply for 48 hours on digital orders and 168 hours (7 days) on physical deliveries. Where a Seller states no longer commercial warranty, this baseline platform protection applies alongside any non-waivable statutory consumer remedies.',
      'For subscription or fixed-term digital services (monthly plans, hosting, VPS, or recurring software tools), warranty covers the entire purchased duration; unfixable mid-term failures require prompt replacement or a pro-rata refund for the unused period.',
    ],
  },
  {
    index: 4,
    id: 'rules-section-4',
    titleVi: 'Transparent Fees, Verified Direct Gateways (0%), Vouchers & Payouts',
    titleEn: 'Transparent Fees, Verified Direct Gateways (0%), Vouchers & Payouts',
    summaryVi: '5% digital / 2% physical escrow fees, 0% Verified Direct Seller Gateways with direct refund duty, 500 {coreUnitName} AML payout review, Daily Billing (Trust >= 60), 2-tier vouchers, and honest reference pricing.',
    summaryEn: '5% digital / 2% physical escrow fees, 0% Verified Direct Seller Gateways with direct refund duty, 500 {coreUnitName} AML payout review, Daily Billing (Trust >= 60), 2-tier vouchers, and honest reference pricing.',
    clausesVi: [
      'Escrow Platform Commission: For standard escrow-protected orders via {coreUnitName} Wallet, reference platform commission published in Seller Center defaults to 5% for digital items and 2% for physical items. Order proceeds remain in HOLD ledger status until Buyer confirmation or dispute-free escrow expiry.',
      'Seller Payouts & AML Review: Sellers withdraw available balances to verified payout accounts in their own legal or registered business name. Payout requests at or above the security threshold (default 500 {coreUnitName}) undergo administrative anti-money-laundering (AML) and anti-fraud review prior to disbursement.',
      'Verified Direct Seller Payment Gateways (0% Commission): Sellers may connect supported, verified Direct Seller Payment Gateways at 0% default platform commission (any third-party payment processor fee is borne by the Seller). Because funds settle directly to the Seller outside platform escrow, the Seller bears direct, mandatory refund obligation for defective, undelivered, or canceled orders; refusing valid refunds triggers Trust Score penalties, gateway revocation, and store sanctions.',
      'Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY): Sellers must disclose billing cycles, renewal terms, and cancellation steps transparently upfront. Postpaid daily eligibility requires a minimum Buyer Trust Score of 60, with automated pre-expiry reminders before overdue service suspension.',
      'Two-Tier Shop Vouchers: Sellers configure vouchers in Seller Center under the platform 2-tier stacking rules (maximum 1 Freeship Voucher + 1 eligible Order Discount Voucher per order), computed transparently without ever producing negative totals.',
      'Ban on Fake Reference-Price Inflation: Any displayed strike-through "original" or "reference" price during discounts, Flash Sales, or voucher campaigns must reflect a genuine prior selling price actually offered over a reasonable preceding period; artificially inflating base prices to fabricate deceptive savings is strictly prohibited.',
    ],
    clausesEn: [
      'Escrow Platform Commission: For standard escrow-protected orders via {coreUnitName} Wallet, reference platform commission published in Seller Center defaults to 5% for digital items and 2% for physical items. Order proceeds remain in HOLD ledger status until Buyer confirmation or dispute-free escrow expiry.',
      'Seller Payouts & AML Review: Sellers withdraw available balances to verified payout accounts in their own legal or registered business name. Payout requests at or above the security threshold (default 500 {coreUnitName}) undergo administrative anti-money-laundering (AML) and anti-fraud review prior to disbursement.',
      'Verified Direct Seller Payment Gateways (0% Commission): Sellers may connect supported, verified Direct Seller Payment Gateways at 0% default platform commission (any third-party payment processor fee is borne by the Seller). Because funds settle directly to the Seller outside platform escrow, the Seller bears direct, mandatory refund obligation for defective, undelivered, or canceled orders; refusing valid refunds triggers Trust Score penalties, gateway revocation, and store sanctions.',
      'Recurring & Daily Postpaid Billing (PREPAID_CYCLE / POSTPAID_DAILY): Sellers must disclose billing cycles, renewal terms, and cancellation steps transparently upfront. Postpaid daily eligibility requires a minimum Buyer Trust Score of 60, with automated pre-expiry reminders before overdue service suspension.',
      'Two-Tier Shop Vouchers: Sellers configure vouchers in Seller Center under the platform 2-tier stacking rules (maximum 1 Freeship Voucher + 1 eligible Order Discount Voucher per order), computed transparently without ever producing negative totals.',
      'Ban on Fake Reference-Price Inflation: Any displayed strike-through "original" or "reference" price during discounts, Flash Sales, or voucher campaigns must reflect a genuine prior selling price actually offered over a reasonable preceding period; artificially inflating base prices to fabricate deceptive savings is strictly prohibited.',
    ],
  },
  {
    index: 5,
    id: 'rules-section-5',
    highlightTagVi: 'Zero Tolerance',
    highlightTagEn: 'Zero Tolerance',
    titleVi: 'Strictly Prohibited Seller Conduct',
    titleEn: 'Strictly Prohibited Seller Conduct',
    summaryVi: 'Zero tolerance for banned goods, illicit financial accounts, PII, malware, counterfeits, unsafe/recalled goods, duplicate code resale, off-platform steering, review/trust manipulation, and competitor defamation.',
    summaryEn: 'Zero tolerance for banned goods, illicit financial accounts, PII, malware, counterfeits, unsafe/recalled goods, duplicate code resale, off-platform steering, review/trust manipulation, and competitor defamation.',
    clausesVi: [
      'Listing, advertising, or trading any item under Prohibited Goods in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban) is strictly forbidden—including illicit third-party bank, payment, or e-wallet accounts, personal data (PII) or government identity records, malware or cyberattack tools, pirated or cracked software, counterfeit or IP-infringing merchandise, unsafe or recalled goods, and unauthorized or unlawful commercial services.',
      'Selling or reselling the exact same single-use license key, giftcode, or private digital credential to multiple Buyers is strictly prohibited unless lawful and explicitly labeled as a "Shared" plan in both title and description.',
      'Delivering pre-locked, misdescribed, unlawfully obtained, or subsequently reclaimed ("pulled back") accounts or credentials after delivery is strictly prohibited.',
      'Soliciting, pressuring, or steering Buyers to transact or pay outside the platform for marketplace orders to evade escrow protection or audit trails is strictly prohibited.',
      'Creating sockpuppet accounts for self-purchasing, fake sales volume, fabricated 5-star reviews ("review buffing"), or circular wash-trading to inflate Trust Scores or search ranking is strictly prohibited.',
      'Placing sabotage orders, publishing fabricated negative reviews, filing bad-faith takedown notices, or defaming competing stores on {brandName} is strictly prohibited.',
    ],
    clausesEn: [
      'Listing, advertising, or trading any item under Prohibited Goods in Article 09 of the Terms of Service (/en/dieu-khoan#san-pham-cam-ban) is strictly forbidden—including illicit third-party bank, payment, or e-wallet accounts, personal data (PII) or government identity records, malware or cyberattack tools, pirated or cracked software, counterfeit or IP-infringing merchandise, unsafe or recalled goods, and unauthorized or unlawful commercial services.',
      'Selling or reselling the exact same single-use license key, giftcode, or private digital credential to multiple Buyers is strictly prohibited unless lawful and explicitly labeled as a "Shared" plan in both title and description.',
      'Delivering pre-locked, misdescribed, unlawfully obtained, or subsequently reclaimed ("pulled back") accounts or credentials after delivery is strictly prohibited.',
      'Soliciting, pressuring, or steering Buyers to transact or pay outside the platform for marketplace orders to evade escrow protection or audit trails is strictly prohibited.',
      'Creating sockpuppet accounts for self-purchasing, fake sales volume, fabricated 5-star reviews ("review buffing"), or circular wash-trading to inflate Trust Scores or search ranking is strictly prohibited.',
      'Placing sabotage orders, publishing fabricated negative reviews, filing bad-faith takedown notices, or defaming competing stores on {brandName} is strictly prohibited.',
    ],
  },
  {
    index: 6,
    id: 'rules-section-6',
    titleVi: 'Four-Level Sanctions, Statement of Reasons & Right of Appeal',
    titleEn: 'Four-Level Sanctions, Statement of Reasons & Right of Appeal',
    summaryVi: 'Graduated Level 1–4 enforcement backed by a written Statement of Reasons on every action, human-reviewed Internal Appeal, and independent out-of-court dispute settlement.',
    summaryEn: 'Graduated Level 1–4 enforcement backed by a written Statement of Reasons on every action, human-reviewed Internal Appeal, and independent out-of-court dispute settlement.',
    clausesVi: [
      'Level 1 — Warning & Remediation: Misplaced categories, duplicate spam listings, slow customer response, or first-time fulfillment delay. Sanction: listing removal or visibility restriction, formal warning, and 3-day new-listing cooldown.',
      'Level 2 — Selling Restriction & Trust Deduction: First-offense review manipulation, deceptive reference-price inflation, dark patterns, refusing valid warranty despite clear Buyer proof, or abusive conduct toward Buyers or Support Staff. Sanction: 7–14 day selling suspension, Trust Score deduction, and removal of fraudulent reviews.',
      'Level 3 — Temporary Suspension & Balance Freeze: Suspected systematic fraud, mass duplicate or defective fulfillment, failure to act on a product safety recall, off-platform steering, or refusing valid refunds on Verified Direct Seller Payment Gateways. Sanction: 30-day store suspension (or until all open disputes settle), direct gateway revocation, and full wallet balance freeze for loss reconciliation.',
      'Level 4 — Permanent Ban & Restitution: Asset misappropriation or scams, prohibited listings (illicit financial accounts, PII, malware, counterfeits, unsafe/recalled goods), reclaiming sold accounts, or repeated Level 3 offenses. Sanction: permanent ban across linked accounts (IP, device, payout identifiers), hashed identifier logging in Scam Risk, balance withholding toward verified victim restitution where permitted, and lawful cooperation with competent authorities.',
      'Written Statement of Reasons: Whenever {brandName} removes or restricts a listing, pauses a payout or gateway, deducts Trust Score, or suspends or terminates a store, we issue a clear written Statement of Reasons detailing the specific policy or legal basis, the facts relied upon, any automated detection used, and the available appeal channels.',
      'Internal Appeal (Human Review) & Independent Out-of-Court Dispute Settlement: Every Seller affected by a moderation or sanction action has the right to submit a free Internal Appeal via Seller Portal or Online Support (/en/ho-tro) for impartial review by qualified human staff—never solely by automated systems. If unresolved internally, the Seller retains the right to pursue certified independent out-of-court dispute settlement or applicable judicial remedies.',
    ],
    clausesEn: [
      'Level 1 — Warning & Remediation: Misplaced categories, duplicate spam listings, slow customer response, or first-time fulfillment delay. Sanction: listing removal or visibility restriction, formal warning, and 3-day new-listing cooldown.',
      'Level 2 — Selling Restriction & Trust Deduction: First-offense review manipulation, deceptive reference-price inflation, dark patterns, refusing valid warranty despite clear Buyer proof, or abusive conduct toward Buyers or Support Staff. Sanction: 7–14 day selling suspension, Trust Score deduction, and removal of fraudulent reviews.',
      'Level 3 — Temporary Suspension & Balance Freeze: Suspected systematic fraud, mass duplicate or defective fulfillment, failure to act on a product safety recall, off-platform steering, or refusing valid refunds on Verified Direct Seller Payment Gateways. Sanction: 30-day store suspension (or until all open disputes settle), direct gateway revocation, and full wallet balance freeze for loss reconciliation.',
      'Level 4 — Permanent Ban & Restitution: Asset misappropriation or scams, prohibited listings (illicit financial accounts, PII, malware, counterfeits, unsafe/recalled goods), reclaiming sold accounts, or repeated Level 3 offenses. Sanction: permanent ban across linked accounts (IP, device, payout identifiers), hashed identifier logging in Scam Risk, balance withholding toward verified victim restitution where permitted, and lawful cooperation with competent authorities.',
      'Written Statement of Reasons: Whenever {brandName} removes or restricts a listing, pauses a payout or gateway, deducts Trust Score, or suspends or terminates a store, we issue a clear written Statement of Reasons detailing the specific policy or legal basis, the facts relied upon, any automated detection used, and the available appeal channels.',
      'Internal Appeal (Human Review) & Independent Out-of-Court Dispute Settlement: Every Seller affected by a moderation or sanction action has the right to submit a free Internal Appeal via Seller Portal or Online Support (/en/ho-tro) for impartial review by qualified human staff—never solely by automated systems. If unresolved internally, the Seller retains the right to pursue certified independent out-of-court dispute settlement or applicable judicial remedies.',
    ],
  },
  {
    index: 7,
    id: 'rules-section-7',
    titleVi: 'Trust Score (0–100) & Scam Risk Screening',
    titleEn: 'Trust Score (0–100) & Scam Risk Screening',
    summaryVi: '75-point starting score across 5 tiers, 3/30-day anti-buff cap (min 10,000 {coreUnitName}), and 4-tier Scam Risk screening with audited EXPIRE appeals.',
    summaryEn: '75-point starting score across 5 tiers, 3/30-day anti-buff cap (min 10,000 {coreUnitName}), and 4-tier Scam Risk screening with audited EXPIRE appeals.',
    clausesVi: [
      'Trust Score measures verified Seller reliability on a 0–100 scale. Newly activated stores start at 75 points across five transparent tiers: DIAMOND (>= 90 — priority trust badge), TRUSTED (>= 75), STANDARD (>= 60), WARNING (>= 40 — caution banner shown to Buyers), and HIGH_RISK (< 40 — listing restrictions and probation).',
      'Anti-Buff Accrual Safeguards: Positive Trust awards trigger only on genuinely completed orders meeting the minimum qualifying value (default 10,000 {coreUnitName}) and are capped at 3 awards per 30 days for the same Buyer–Seller pair.',
      'Trust Score is automatically deducted with transparent audit logs for seller-at-fault dispute losses, defective or missing deliveries, Verified Direct Seller Payment Gateway refund non-compliance, or verified policy violation reports.',
      'Scam Risk Screening evaluates payment and contact identifiers (payout account, phone, social handles, domain, email) using one-way SHA-256 + Pepper Salt across four levels: SAFE, CAUTION (risk >= 30), HIGH (risk >= 70), and BLOCKED (triggered exclusively by verified official fraud advisories or confirmed links to banned fraud accounts).',
      'Right of Appeal & Clearance (EXPIRE): Sellers mistakenly flagged as CAUTION, HIGH, or BLOCKED may submit verified ownership and remediation evidence for human administrative review. Approved clearances or record expirations (EXPIRE) create atomic audit logs and recalculate shop risk immediately.',
    ],
    clausesEn: [
      'Trust Score measures verified Seller reliability on a 0–100 scale. Newly activated stores start at 75 points across five transparent tiers: DIAMOND (>= 90 — priority trust badge), TRUSTED (>= 75), STANDARD (>= 60), WARNING (>= 40 — caution banner shown to Buyers), and HIGH_RISK (< 40 — listing restrictions and probation).',
      'Anti-Buff Accrual Safeguards: Positive Trust awards trigger only on genuinely completed orders meeting the minimum qualifying value (default 10,000 {coreUnitName}) and are capped at 3 awards per 30 days for the same Buyer–Seller pair.',
      'Trust Score is automatically deducted with transparent audit logs for seller-at-fault dispute losses, defective or missing deliveries, Verified Direct Seller Payment Gateway refund non-compliance, or verified policy violation reports.',
      'Scam Risk Screening evaluates payment and contact identifiers (payout account, phone, social handles, domain, email) using one-way SHA-256 + Pepper Salt across four levels: SAFE, CAUTION (risk >= 30), HIGH (risk >= 70), and BLOCKED (triggered exclusively by verified official fraud advisories or confirmed links to banned fraud accounts).',
      'Right of Appeal & Clearance (EXPIRE): Sellers mistakenly flagged as CAUTION, HIGH, or BLOCKED may submit verified ownership and remediation evidence for human administrative review. Approved clearances or record expirations (EXPIRE) create atomic audit logs and recalculate shop risk immediately.',
    ],
  },
  {
    index: 8,
    id: 'rules-section-8',
    titleVi: 'Video Evidence Standards & On-Platform Dispute Mediation',
    titleEn: 'Video Evidence Standards & On-Platform Dispute Mediation',
    summaryVi: 'Unedited 6-sided physical unboxing and continuous digital activation recordings, with all mediation kept strictly inside on-platform chat.',
    summaryEn: 'Unedited 6-sided physical unboxing and continuous digital activation recordings, with all mediation kept strictly inside on-platform chat.',
    clausesVi: [
      'Physical Orders: Buyers are strongly advised to record continuous, unedited unboxing videos clearly showing all 6 sides of the sealed parcel and the shipping label; Sellers should retain packing videos or time-stamped photos bearing the tracking label to reconcile transit damage or shortages.',
      'Digital Goods & Accounts: Buyers should capture continuous, unedited screen recordings starting from opening the Order / Code Vault on {brandName}, copying credentials or license keys, through the first login or activation attempt, with system clock and any error message clearly visible.',
      'Continuous, unedited, time-stamped video recordings combined with platform fulfillment and carrier logs serve as highest-priority evidence during administrative dispute arbitration. Claims lacking verifiable evidence may be declined and escrowed funds released per standard timelines.',
      'All troubleshooting, replacement deliveries, warranty confirmations, and refund agreements must occur inside on-platform messaging on {brandName}. Unverified chat logs from off-platform messaging apps cannot automatically override official on-platform audit trails.',
    ],
    clausesEn: [
      'Physical Orders: Buyers are strongly advised to record continuous, unedited unboxing videos clearly showing all 6 sides of the sealed parcel and the shipping label; Sellers should retain packing videos or time-stamped photos bearing the tracking label to reconcile transit damage or shortages.',
      'Digital Goods & Accounts: Buyers should capture continuous, unedited screen recordings starting from opening the Order / Code Vault on {brandName}, copying credentials or license keys, through the first login or activation attempt, with system clock and any error message clearly visible.',
      'Continuous, unedited, time-stamped video recordings combined with platform fulfillment and carrier logs serve as highest-priority evidence during administrative dispute arbitration. Claims lacking verifiable evidence may be declined and escrowed funds released per standard timelines.',
      'All troubleshooting, replacement deliveries, warranty confirmations, and refund agreements must occur inside on-platform messaging on {brandName}. Unverified chat logs from off-platform messaging apps cannot automatically override official on-platform audit trails.',
    ],
  },
];

const RAW_SELLER_RULES_FAQS: RawLegalFaqSpec[] = [
  {
    id: 'rules-faq-1',
    qVi: 'Can I put my personal phone number or off-platform messaging app handle on product images for customer support?',
    qEn: 'Can I put my personal phone number or off-platform messaging app handle on product images for customer support?',
    aVi: 'No. Placing phone numbers, off-platform messaging app handles, personal payment links, or external group links in thumbnails or descriptions to steer transactions off-platform is prohibited and risks listing removal or suspension. Use the built-in Messaging Center instead.',
    aEn: 'No. Placing phone numbers, off-platform messaging app handles, personal payment links, or external group links in thumbnails or descriptions to steer transactions off-platform is prohibited and risks listing removal or suspension. Use the built-in Messaging Center instead.',
  },
  {
    id: 'rules-faq-2',
    qVi: 'How do escrow hold periods differ between digital and physical orders?',
    qEn: 'How do escrow hold periods differ between digital and physical orders?',
    aVi: 'Escrow-protected orders hold funds for 48 hours by default for digital items and 168 hours (7 days) for physical items. Funds release immediately upon Buyer confirmation or dispute-free escrow expiry.',
    aEn: 'Escrow-protected orders hold funds for 48 hours by default for digital items and 168 hours (7 days) for physical items. Funds release immediately upon Buyer confirmation or dispute-free escrow expiry.',
  },
  {
    id: 'rules-faq-3',
    qVi: 'With 0% commission Verified Direct Seller Payment Gateways, who handles refunds if an order fails?',
    qEn: 'With 0% commission Verified Direct Seller Payment Gateways, who handles refunds if an order fails?',
    aVi: 'Because funds settle directly to the Seller’s verified payment gateway (0% platform commission), the Seller bears direct refund responsibility. Refusing valid refunds triggers Trust Score penalties, gateway revocation, and store sanctions.',
    aEn: 'Because funds settle directly to the Seller’s verified payment gateway (0% platform commission), the Seller bears direct refund responsibility. Refusing valid refunds triggers Trust Score penalties, gateway revocation, and store sanctions.',
  },
  {
    id: 'rules-faq-4',
    qVi: 'What Trust Score does a new Seller start with and how do I appeal a moderation decision?',
    qEn: 'What Trust Score does a new Seller start with and how do I appeal a moderation decision?',
    aVi: 'Newly activated stores start at 75 points (TRUSTED tier) and reach DIAMOND (>= 90) through qualifying completed orders (min 10,000 {coreUnitName}, max 3 awards per 30 days per Buyer–Seller pair). Every moderation or sanction action includes a written Statement of Reasons and a right to human-reviewed Internal Appeal via Seller Portal or Online Support.',
    aEn: 'Newly activated stores start at 75 points (TRUSTED tier) and reach DIAMOND (>= 90) through qualifying completed orders (min 10,000 {coreUnitName}, max 3 awards per 30 days per Buyer–Seller pair). Every moderation or sanction action includes a written Statement of Reasons and a right to human-reviewed Internal Appeal via Seller Portal or Online Support.',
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
    'International multi-industry Seller operating standards, KYBC identity traceability, real-inventory rules, fulfillment SLAs, fee transparency, Trust Score & Scam Risk governance, and 4-level enforcement with appeal rights on {brandName}.',
    vars
  );

  const quickSummaryTitle = 'Quick Summary';
  const quickSummaryText = interpolateLegalTokens(
    'Every Seller on {brandName} must maintain verified trader identity, list lawful goods with genuine stock (0 = OUT OF STOCK), deliver accurately via AUTO_VAULT or integrated carriers, keep transactions on-platform, and honor 48h digital / 168h physical protection. All moderation actions follow a transparent 4-level framework with written Statements of Reasons and human-reviewed appeals.',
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
