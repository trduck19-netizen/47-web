/**
 * Universal Mall — Structured International Terms of Service Dataset (22 Articles, VI & EN)
 *
 * Strictly aligned with live platform architecture & international e-commerce, privacy,
 * and social/messaging governance standards:
 * - Global multi-industry marketplace (Physical goods, AES-256-GCM AUTO_VAULT digital products,
 *   tech utilities, licensed digital entertainment, and built-in social/messaging tools)
 * - Multi-tier Escrow (48h default digital / 168h physical), 3-phase atomic wallet checkout,
 *   Verified Direct Seller Gateways (0% platform commission), 2-tier Voucher stacking
 * - Zero-Fee Direct Peer Trading (Peer Direct Market — controlled pilot, zero platform fee, non-custodial)
 * - Trust Score (0-100, 70 member / 75 seller start, 5 tiers, 3/30d anti-buff) &
 *   Scam Risk Screening (SHA-256 + Pepper, SAFE/CAUTION/HIGH/BLOCKED)
 * - 2-Layer AI Moderation, algorithmic ranking/sponsored disclosure, Notice-and-Action,
 *   written Statements of Reasons, human-reviewed appeals & independent out-of-court ADR
 * - User AI API Keys (wcg_ai_usr_*, SHA-256-only, 600 req/min, bounded devices, wallet off by default)
 */

import { interpolateLegalTokens, type LegalBrandVars } from './legalTypes';

export type TermsLang = 'vi' | 'en';

export type TermsBrandVars = LegalBrandVars;

export interface TermsCmsOverride {
  title?: string;
  content?: string;
  version?: string;
  effectiveDate?: string;
  lastUpdatedLabelVi?: string;
  lastUpdatedLabelEn?: string;
  legalEntityNameVi?: string;
  legalEntityNameEn?: string;
  legalEntityAddress?: string;
  legalEmail?: string;
  customNoticeVi?: string;
  customNoticeEn?: string;
  customAddendumVi?: string;
  customAddendumEn?: string;
}

export interface TermsClause {
  number: string;
  id: string;
  text: string;
}

export interface TermsArticle {
  index: number;
  code: string;
  id: string;
  title: string;
  summary: string;
  clauses: TermsClause[];
  highlightTag?: string;
}

export interface TermsFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface TermsDocumentBundle {
  version: string;
  effectiveDate: string;
  lastUpdatedLabel: string;
  pageTitle: string;
  intro: string;
  quickSummaryTitle: string;
  quickSummaryText: string;
  importantNotes: string[];
  articles: TermsArticle[];
  faqs: TermsFaqItem[];
  legalEntityName: string;
  legalEntityAddress: string;
  legalEmail: string;
  customNotice: string;
  customAddendum: string;
}

interface RawArticleSpec {
  index: number;
  id: string;
  highlightTagVi?: string;
  highlightTagEn?: string;
  titleVi: string;
  titleEn: string;
  summaryVi: string;
  summaryEn: string;
  clausesVi: string[];
  clausesEn: string[];
}

interface RawFaqSpec {
  id: string;
  qVi: string;
  qEn: string;
  aVi: string;
  aEn: string;
}

export const DEFAULT_TERMS_VERSION = 'v3.0';
export const DEFAULT_TERMS_EFFECTIVE_DATE = '2026-12-17';
export const DEFAULT_TERMS_LAST_UPDATED_VI = 'December 2026';
export const DEFAULT_TERMS_LAST_UPDATED_EN = 'December 2026';

function interpolateTokens(template: string, vars: TermsBrandVars): string {
  return interpolateLegalTokens(template, vars);
}

function makeBilingualArticle(spec: {
  index: number;
  id: string;
  highlightTag?: string;
  title: string;
  summary: string;
  clauses: string[];
}): RawArticleSpec {
  return {
    index: spec.index,
    id: spec.id,
    highlightTagVi: spec.highlightTag,
    highlightTagEn: spec.highlightTag,
    titleVi: spec.title,
    titleEn: spec.title,
    summaryVi: spec.summary,
    summaryEn: spec.summary,
    clausesVi: spec.clauses,
    clausesEn: spec.clauses,
  };
}

function makeBilingualFaq(id: string, question: string, answer: string): RawFaqSpec {
  return {
    id,
    qVi: question,
    qEn: question,
    aVi: answer,
    aEn: answer,
  };
}

const RAW_IMPORTANT_NOTES_EN: string[] = [
  'Read these Terms carefully before registering an account, opening a store, messaging users, or placing any order on {brandName}.',
  'Distinguish clearly: Escrow-protected orders (48h digital / 168h physical) are held safely by the platform; Verified Direct Seller Gateways (0% platform commission) and Zero-Fee Direct Peer Trading (controlled pilot) carry separate settlement responsibilities.',
  'Only list lawful goods, digital licenses, accounts, and services that you legitimately own or are authorized to distribute, maintaining accurate real inventory and complying with product safety and recall obligations.',
  'Never use items, accounts, Messaging Center channels, community profiles, or tools on {brandName} for fraud, money laundering, cyberattacks, intellectual property infringement, illegal content, or harm to others.',
  'Safeguard your password, OTP codes, active sessions, and User AI API Keys (wcg_ai_usr_* — wallet permissions disabled by default; mandatory daily spend limits when enabled).',
  '{brandName} may update these Terms for legal, safety, or operational reasons with advance notice of material changes; your non-waivable statutory consumer protection rights remain preserved.',
];

const RAW_IMPORTANT_NOTES_VI: string[] = RAW_IMPORTANT_NOTES_EN;

const RAW_FAQ_SPECS: RawFaqSpec[] = [
  makeBilingualFaq(
    'faq-escrow',
    'How does the multi-tier escrow protection (48h / 168h) work?',
    'On escrow-protected orders at {brandName}, payment funds are safely held for 48 hours by default (24-72h configurable based on product warranty) for digital goods and 168 hours (7 days) for physical goods. Funds release to the Seller only after you confirm receipt or the protection window expires without a dispute.'
  ),
  makeBilingualFaq(
    'faq-peer-market',
    'Does Zero-Fee Direct Peer Trading hold escrow funds?',
    'No. Zero-Fee Direct Peer Trading (controlled pilot) charges zero platform fees and is strictly non-custodial. Buyers and Sellers negotiate via in-chat offer cards, lock an atomic item hold (24h default), settle payment directly off-platform, and independently confirm completion.'
  ),
  makeBilingualFaq(
    'faq-fees-direct',
    'How are platform fees and Verified Direct Seller Gateways calculated?',
    'For escrow-settled orders, default reference commissions are 5% for digital items and 2% for physical items (published transparently in Seller Center). For Verified Direct Seller Gateways using supported payment gateways or instant bank/QR rails, funds settle directly to the Seller with 0% platform commission (any third-party processor fee is borne by the Seller, who also bears direct refund duty).'
  ),
  makeBilingualFaq(
    'faq-dispute-evidence',
    'What evidence should I prepare when opening an order dispute?',
    'Open a dispute within the escrow hold window and provide unedited objective evidence: a continuous 6-sided unboxing video clearly showing the shipping label for physical orders, or a continuous screen recording from vault decryption through first login or activation for digital items, alongside on-platform Messaging Center logs.'
  ),
  makeBilingualFaq(
    'faq-trust-scam',
    'How do Trust Score, Scam Risk screening, and AI moderation appeals work?',
    'Members start at 70 points and Sellers at 75 points across 5 tiers (DIAMOND to HIGH_RISK), with anti-buff caps of 3 awards per 30 days. Daily Postpaid Billing requires at least 60 Trust Score. Identifiers matching one-way SHA-256 + Pepper intelligence are classified as SAFE / CAUTION / HIGH / BLOCKED; impacted users receive a written Statement of Reasons and may request human-reviewed appeals.'
  ),
  makeBilingualFaq(
    'faq-wallet-ban',
    'What happens to legitimate {coreUnitName} wallet balances if an account is suspended?',
    'Legitimate wallet funds unrelated to disputes, fraud, restitution, or valid legal holds remain your property. Funds linked to open disputes, refunds, or indemnification claims may be temporarily held pending reconciliation and final resolution.'
  ),
];

const RAW_ARTICLE_SPECS: RawArticleSpec[] = [
  makeBilingualArticle({
    index: 1,
    id: 'legal-section-1',
    title: 'Preamble & Global Scope of Application',
    summary: 'Introduction to {brandName}, its global multi-industry and social scope, and the binding effect of these Terms.',
    clauses: [
      'Welcome to {brandName} ({siteUrl}) — a global multi-industry e-commerce marketplace integrating physical goods, automated digital products (AUTO_VAULT), technology utilities, licensed digital entertainment, and built-in social and messaging features including the on-platform Messaging Center, verified buyer reviews, member and store profiles, and task/bounty boards.',
      'These Terms of Service govern the rights, obligations, trader transparency standards, content moderation safeguards, and operational rules between {brandName} and any individual or legal entity accessing the platform, registering an account, operating a store via Seller Center (/seller), participating in messaging or community interactions, or integrating via API Keys.',
      'By accessing the platform, creating an account, clicking acceptance, or completing any transaction, you confirm that you have read, understood, and agreed to be legally bound by these Terms together with our Privacy Policy, Seller Rules, and published operational policies. Nothing in these Terms waives mandatory statutory consumer protection rights granted in your country of habitual residence. If you disagree with any part, please discontinue use immediately.',
    ],
  }),
  makeBilingualArticle({
    index: 2,
    id: 'legal-section-2',
    title: 'Definitions & Interpretation',
    summary: 'Clear international definitions of core concepts used across the {brandName} commerce, social, and API ecosystem.',
    clauses: [
      '"{brandName}", "Platform", or "We": The operator of the global marketplace website, Cloudflare Edge infrastructure, Customer Storefront, Seller Center, Messaging Center, and associated technical services.',
      '"Member" or "User": Any individual or legal entity holding a valid registered account on the platform, whether acting as a Buyer, Seller, community contributor, or API integrator.',
      '"Store" or "Seller": A Member who has completed seller onboarding and identity/contact traceability disclosures to list physical goods, digital products, subscriptions, or inter-shop resale products on the platform.',
      '"Digital Products & Automated Vault (AUTO_VAULT)": Non-physical goods including software licenses, giftcodes, lawful digital accounts, downloadable digital assets, and tech utilities encrypted at rest with AES-256-GCM for instant (0s) automated or manual (MANUAL) fulfillment.',
      '"Physical Goods": Tangible merchandise packed and shipped through supported regional and international logistics partners or lawful agreed delivery methods.',
      '"{coreUnitName} Wallet": The internal balance ledger denominated in {coreUnitName} (and displayed transparently alongside supported settlement currencies) used for deposits, escrow-protected checkouts, seller payouts, refunds, and verified withdrawals.',
      '"Multi-Tier Escrow Protection": The custody safeguard holding order payment funds safely during the inspection window (48 hours default for digital goods; 168 hours for physical goods) prior to releasing net payout to the Seller.',
      '"Verified Direct Seller Gateways": Direct-settlement payment channels enabling Buyers to pay directly via a Seller’s verified payment gateway or instant bank/QR rail with signed webhook reconciliation and 0% platform commission.',
      '"Zero-Fee Direct Peer Trading (Peer Direct Market)": A controlled-pilot, non-custodial peer-to-peer section charging zero platform fees where participants negotiate via chat offer cards, reserve an item, and settle directly off-platform.',
      '"Social, Messaging & User-Generated Content (UGC)": All messages, offer cards, attachments, product reviews, store bios, member profiles, and task/bounty posts created or transmitted through the Messaging Center or community interfaces.',
      '"Trust Score", "Scam Risk Screening" & "2-Layer AI Moderation": Our 0-100 behavioral reputation system, one-way SHA-256 + Pepper identifier screening engine, and two-layer automated and human-reviewed safety pipeline.',
    ],
  }),
  makeBilingualArticle({
    index: 3,
    id: 'legal-section-3',
    title: 'Eligibility, Age of Majority, Minor Safety & Account Security',
    summary: 'Universal legal capacity, minor protection safeguards, anti-abuse registration limits, and account security duties.',
    clauses: [
      'Age of Majority & Legal Capacity: To register an account or enter binding transactions on {brandName}, you must be at least 18 years old or have reached the legal age of majority and full legal capacity in your jurisdiction of residence. Minors below the applicable threshold may access permitted sections only with the verifiable consent and active supervision of a parent or legal guardian, and are strictly ineligible to operate commercial stores or high-risk financial features.',
      'Minor Safety Protections: {brandName} enforces age-appropriate safety controls across commerce and social/messaging features, prohibits knowingly profiling or targeting minors with behavioral advertising, restricts age-gated digital entertainment or regulated goods, and applies zero tolerance to exploitation, grooming, or harmful solicitation involving minors.',
      'Anti-Abuse Registration Controls: The platform enforces anti-spam registration limits (capped by default at 2 new accounts per IP address per day) and privacy-preserving Cloudflare Turnstile bot verification. Creating multiple accounts to abuse promotions or vouchers, manipulate Trust Scores, self-deal with your own store, or evade enforcement actions is strictly prohibited.',
      'Accuracy & Seller Traceability: Users warrant that all registration, contact, shipping, and payout details provided are truthful and kept current. Commercial Sellers must provide verifiable trader identity and contact information prior to publishing listings.',
      'Password & Credential Security: Passwords are hashed exclusively on the server using PBKDF2 (100,000 iterations with cryptographic random salt and isolated server-side pepper). Users are responsible for safeguarding credentials and OTP codes and must not lend, sell, or transfer accounts without prior written consent from {brandName}.',
      'Session Revocation & Access Refusal: Changing a password or reporting unauthorized access immediately revokes all active login sessions. {brandName} may refuse registration, restrict, or terminate accounts exhibiting fraud or severe violations, issuing a written Statement of Reasons where applicable.',
    ],
  }),
  makeBilingualArticle({
    index: 4,
    id: 'legal-section-4',
    title: 'Order Workflow, Logistics & Multi-Tier Escrow Protection',
    summary: 'End-to-end fulfillment for AES-256-GCM digital vaults and physical shipping, 48h/168h escrow holds, and payout release.',
    clauses: [
      'Sellers must publish truthful, transparent listings specifying product type (physical or digital), total upfront price, accurate real inventory, warranty duration, regional shipping eligibility, and fulfillment conditions without hidden fees or deceptive dark patterns.',
      'For orders settled through {coreUnitName} Wallet or platform escrow, payment funds are recorded as HOLD on the seller ledger pending verification and release.',
      'For automated digital vault products (AUTO_VAULT), codes and keys are decrypted via AES-256-GCM and delivered instantly (0s) only after 3-phase atomic balance deduction succeeds, carrying zero shipping fee. For manual fulfillment (MANUAL), Sellers must deliver within their published service timeframe.',
      'For physical merchandise, the platform calculates transparent live tariffs and generates shipments via supported regional and international logistics partners with idempotent webhook tracking synchronization. Actual transit times depend on carrier operations and destination customs where applicable.',
      'Escrow inspection windows apply by product tier: 48 hours by default (configurable 24-72 hours based on product warranty) for digital products, and 168 hours (7 days) for physical products starting from confirmed carrier delivery.',
      'During the escrow window, Buyers may click "Confirm Received" for immediate payout release or open a dispute if deliverables are defective, undelivered, or not as described. Upon Buyer confirmation or expiry of the hold window without a dispute, net proceeds (after applicable fees) release automatically to the Seller’s available balance.',
      'Once escrow funds are released to the Seller, {brandName} no longer holds custody of those funds; any post-release warranty or statutory consumer conformity claims are addressed directly with the Seller in accordance with published warranty terms and applicable consumer law.',
    ],
  }),
  makeBilingualArticle({
    index: 5,
    id: 'legal-section-5',
    highlightTag: 'Zero-Fee Pilot',
    title: 'Zero-Fee Direct Peer Trading (Peer Direct Market)',
    summary: 'Zero platform fee, non-custodial direct settlement, atomic item hold, and mutual completion confirmation.',
    clauses: [
      'Zero-Fee Direct Peer Trading (Peer Direct Market) is a controlled-pilot section dedicated to direct single-item physical trades, governed by server-side rollout configuration.',
      'The platform applies strictly zero platform fees (0% commission) to trades in this section and isolates them completely from standard escrow marketplace orders, {coreUnitName} Wallet, Vouchers, digital code vaults, and integrated payment gateways.',
      'NON-CUSTODIAL DISCLAIMER: Within Zero-Fee Direct Peer Trading, {brandName} does NOT collect payments, does NOT hold escrow funds, and does NOT verify direct bank, cash, or payment-rail transfers between parties. Buyers and Sellers assume full responsibility for inspecting items, agreeing on delivery logistics, and settling payments directly off-platform.',
      'Once both parties accept an offer via the in-chat PEER_OFFER_CARD, the system enforces an atomic single-active hold (1 to 168 hours, defaulting to 24 hours) to prevent double-selling the same item.',
      'A trade completes only upon independent confirmation by both parties. Once either party confirms completion, unilateral cancellation is locked; disagreements must be escalated via Incident Report to preserve the reserved lock and enable administrative review of account conduct.',
    ],
  }),
  makeBilingualArticle({
    index: 6,
    id: 'legal-section-6',
    title: 'Seller, Product Safety, Inter-Shop Affiliate & External Supplier Obligations',
    summary: 'Strict real inventory, product safety and recall duties, inter-shop resale caps, and anti-off-platform solicitation.',
    clauses: [
      'Sellers warrant that all listed physical goods, digital products, accounts, and services are lawful, validly owned or authorized for distribution, non-infringing, safe for intended use, and 100% consistent with published descriptions, media, and warranty terms.',
      'Strict Real Inventory Rule: Sellers must publish only genuinely available inventory. When real stock reaches 0, listings must display OUT OF STOCK; artificial stock inflation, phantom listings, or deceptive scarcity timers (dark patterns) are strictly prohibited.',
      'Product Safety & Recall Duties: Sellers must comply with applicable product safety and labeling requirements and must immediately delist any unsafe, defective, or recalled item, notifying {brandName} and affected Buyers promptly with remedy instructions.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain administrative approval where required, observe markup caps (default 500% maximum), accept automated pause-on-loss safeguards, and stay within API rate limits (600 requests/minute/key).',
      'PROHIBITION ON OFF-PLATFORM SOLICITATION: For standard escrow-protected marketplace orders, Sellers are strictly prohibited from steering Buyers to pay outside the platform (via external messaging apps or undeclared off-platform payment accounts) to bypass escrow protection or risk screening. Violations risk permanent store termination and related balance freezes.',
      'Sellers must respond promptly via the on-platform Messaging Center, provide objective fulfillment evidence during disputes, and pay all applicable platform commissions, billing cycles, or legitimate balances due.',
    ],
  }),
  makeBilingualArticle({
    index: 7,
    id: 'legal-section-7',
    title: 'Buyer Rights, Inspection & Lawful Usage',
    summary: 'Pre-purchase transparency, timely inspection within escrow windows, evidentiary best practices, and lawful usage.',
    clauses: [
      'Buyers have the right to review clear upfront pricing, shipping costs, Seller trader identity and Trust Score, Scam Risk indicators, verified buyer reviews, sponsored-slot labels, and eligible Vouchers before confirming checkout.',
      'Buyers should inspect physical parcels promptly upon delivery and test digital codes, keys, or accounts within the applicable escrow protection window (48h digital / 168h physical), without prejudice to non-waivable statutory consumer conformity or withdrawal rights.',
      'To safeguard dispute rights, Buyers are strongly advised to capture continuous, unedited video evidence: recording all six sides of the parcel and shipping label during unboxing for physical orders, or continuous screen recording from vault decryption through first login/activation for digital items.',
      'Buyers must use purchased goods, accounts, software, and services lawfully in compliance with applicable laws and authorized publisher terms. Filing fraudulent disputes, fabricating defects after receiving working items, or abusing refunds is strictly prohibited.',
    ],
  }),
  makeBilingualArticle({
    index: 8,
    id: 'legal-section-8',
    title: 'Payments, Wallet, Direct Seller Gateways, Vouchers & Fees',
    summary: '3-phase atomic wallet checkout, Verified Direct Seller Gateways, recurring billing, 2-tier vouchers, and transparent fees.',
    clauses: [
      'Transactions are denominated transparently in supported settlement currencies or {coreUnitName}. Multi-shop {coreUnitName} Wallet checkouts execute via a 3-phase atomic protocol (parent lock -> conditional debit -> fulfillment with automatic rollback on failure), preventing double charges or unpaid code leaks.',
      'Reference platform commissions on escrow-settled orders are published transparently in Seller Center (default reference: 5% for digital items and 2% for physical items). Material fee changes will be announced reasonably in advance.',
      'Seller Withdrawals: Payout requests from available balances to verified payout accounts settle according to banking and payment-partner schedules. Withdrawals at or above the review threshold (default 500 {coreUnitName}) undergo administrative security and AML review; any third-party transfer charges are disclosed upfront.',
      'Verified Direct Seller Gateways: When Buyers choose a Seller’s verified direct payment gateway or instant bank/QR rail, funds settle directly to the Seller with 0% platform commission (any third-party gateway processing fee is borne by the Seller) and reconcile via cryptographically signed webhooks. Because funds settle directly to the Seller, the Seller bears direct refund responsibility; the platform preserves audit trails and enforces Trust penalties or gateway locks against non-compliant Sellers.',
      'Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY): Postpaid subscription access requires a minimum Buyer Trust Score of 60. Automated pre-expiry alerts dispatch via In-app notifications, Messaging Center, configured notification bots, and signed HMAC Webhooks; overdue subscriptions past the grace period may be paused per published terms.',
      'Two-Tier Voucher Stacking: Each order accepts at most one (1) Free-Shipping Voucher and one (1) Order Discount Voucher computed independently, capped so the payable total never falls below zero.',
    ],
  }),
  makeBilingualArticle({
    index: 9,
    id: 'san-pham-cam-ban',
    highlightTag: 'Strict Compliance',
    title: 'Prohibited Goods, Services, Content & Conduct',
    summary: 'Zero-tolerance international prohibitions on illegal goods, counterfeits, stolen data, financial crimes, cyber threats, fraud, and unsafe UGC.',
    clauses: [
      'Illegal, Dangerous, Unsafe, Recalled, or Sanctioned Goods: Listing, offering, promoting, or trading illegal, hazardous, unsafe, recalled, or non-compliant goods—including weapons, explosives, illicit narcotics, unlicensed controlled or prescription pharmaceuticals, or items restricted under applicable international trade sanctions, export controls, or embargoes—is strictly prohibited.',
      'Intellectual Property Infringement, Counterfeits & Piracy: Counterfeit physical merchandise, unauthorized branded replicas, pirated software, unauthorized license cracks or key generators, unlawfully copied media, and any listing infringing third-party copyrights, trademarks, patents, or trade secrets are strictly banned.',
      'Stolen Credentials, Government IDs, PII & Unauthorized Accounts: Trading, harvesting, or distributing stolen login credentials, government-issued identification documents (passports, national IDs, driver’s licenses), KYC portraits, personal contact lists, financial/medical records, leaked databases, doxxing kits, SIM cards registered to others, or hacked/unauthorized third-party accounts is strictly forbidden. *(Lawful digital accounts originally created and legitimately owned by the Seller may be permitted only where compliant with moderation rules, applicable law, and original platform policies.)*',
      'Third-Party Financial Accounts & AML/CTF Violations: Buying, selling, renting, brokering, or transferring third-party bank accounts, payment cards, e-wallets, payment processor credentials, or money-mule instruments—or engaging in money laundering (AML), counter-terrorist financing (CTF) violations, fake KYC services, or illicit financial intermediation—is strictly prohibited.',
      'Malware, Cyberattack Tools & Exploitation Kits: Offering or distributing malware, spyware, ransomware, trojans, botnets, DDoS/stresser tools, unauthorized exploits, credential-stuffing tools, phishing kits, or instructions designed to facilitate unauthorized system intrusion or cybercrime is strictly prohibited.',
      'Fraud, Deceptive Conduct, Engagement Manipulation & Dark Patterns: Fraudulent or worthless listings, bait-and-switch schemes, deceptive misappropriation, fabricated reviews, coordinated rating or Trust Score manipulation, wash-trading, fake countdown or scarcity pressure, hidden drip fees, and deceptive interface dark patterns are strictly prohibited.',
      'Unlicensed Commercial Digital/Gaming Services & Illegal Gambling: Offering unlicensed or unauthorized commercial digital, software, or gaming services, illegal gambling or betting services, or unauthorized commercial redistribution of restricted digital subscriptions or virtual items violating publisher terms is strictly prohibited.',
      'Social, Messaging & User-Generated Content (UGC) Safety: Across the Messaging Center, product reviews, store bios, member profiles, and task/bounty boards, {brandName} enforces zero tolerance for child sexual abuse material or exploitation (CSAM/CSAE), terrorism or violent extremism, hate speech, targeted harassment, stalking, threats of violence, non-consensual intimate imagery, promotion of self-harm or suicide, impersonation of authorities, coordinated spam or disinformation, and malicious phishing links.',
      'Zero-Tolerance Enforcement, Statement of Reasons & Lawful Cooperation: Confirmed breaches of Article 09 trigger immediate removal of listings or UGC with a clear written Statement of Reasons, account suspension or permanent termination, temporary freeze of linked funds strictly for buyer restitution or dispute settlement, and lawful evidence preservation or cooperation with competent authorities strictly upon receipt of valid legal process.',
    ],
  }),
  makeBilingualArticle({
    index: 10,
    id: 'legal-section-10',
    title: 'Trust Score, Scam Risk Screening, Algorithmic Ranking & AI Moderation Transparency',
    summary: '0-100 behavioral reputation, SHA-256 + Pepper scam screening, ranking/sponsored disclosure, 2-Layer AI moderation, and human review rights.',
    clauses: [
      'Trust Score is computed on a 0-100 scale reflecting verified transaction performance: Members start at 70 and Sellers start at 75 across five tiers — DIAMOND (>= 90), TRUSTED (>= 75), STANDARD (>= 60), WARNING (>= 40), and HIGH_RISK (< 40).',
      'Anti-Buff Integrity: Positive Trust points accrue only on qualifying completed orders meeting configured value thresholds (default 10,000 {coreUnitName}) and are capped at 3 positive awards per 30 days per Buyer-Seller pair. Trust Score is automatically deducted with immutable audit trails for overdue postpaid billing cuts, payment gateway locks for non-compliance, lost fault disputes, or confirmed abuse.',
      'Privacy-Preserving Scam Risk Screening: Payment and contact identifiers (payment accounts, phone numbers, social media profiles, domains, and email addresses) are normalized and hashed one-way via SHA-256 with a server-side Pepper Salt without exposing raw third-party PII. Risk tiers span SAFE, CAUTION (risk score >= 30), HIGH (>= 70), and BLOCKED (triggered exclusively by verified official fraud advisories or confirmed abuse networks / internally banned fraud accounts).',
      'Algorithmic Ranking & Sponsored Placement Transparency: Organic search and category feeds rank products using transparent core signals—relevance to query, live real inventory, verified Trust Score, buyer review quality, fulfillment reliability, and competitive upfront pricing. Paid promotional or sponsored slots are always clearly labeled as sponsored and never bypass safety or compliance filters.',
      '2-Layer AI Moderation & Right to Human Review: Listings, product media, and reported UGC are evaluated via 2-Layer AI Moderation (Layer 1 deterministic rule/safety checks and Layer 2 AI semantic policy screening) backed by human moderators. Any user or Seller affected by an automated hold, visibility restriction, or Scam Risk flag receives a clear written Statement of Reasons and has the right to request meaningful human review and internal appeal; approved clearances or manual expirations (EXPIRE) are logged and immediately recalculate risk scores.',
    ],
  }),
  makeBilingualArticle({
    index: 11,
    id: 'legal-section-11',
    title: 'Dispute Resolution, Claims, Refunds & Out-of-Court Redress',
    summary: 'Escrow freeze workflow, audited chat mediation, evidentiary weights, refund criteria, anti-abuse controls, and independent redress.',
    clauses: [
      'Buyers may file a dispute within the active escrow window (48h digital / 168h physical) if an item is misdescribed, short-delivered, defective or already redeemed, undelivered on time, or suspected of fraud.',
      'Upon opening a valid dispute, the order’s escrow status transitions immediately to DISPUTED, freezing seller payout until final resolution.',
      'Parties are encouraged to resolve issues in good faith via the on-platform Messaging Center. Administrators hold read-only audit access (DISPUTE_AUDIT) to disputed order threads to inspect agreements and fulfillment records.',
      'Highest evidentiary weight is accorded to continuous, unedited 6-sided unboxing videos or vault-to-activation screen recordings, AES-256-GCM vault decryption logs, carrier and payment webhook logs, and on-platform chat histories. Failure to respond within the published deadline authorizes administration to decide based on available objective evidence.',
      'Refund & Replacement Criteria: Buyers receive a 100% refund to their {coreUnitName} Wallet (or a mutually agreed replacement item/code) when the Seller fails to deliver on time, objective evidence confirms a seller-side defect, the system confirms failed fulfillment, or both parties record mutual agreement. Non-waivable statutory consumer refund rights remain unaffected.',
      'Anti-Abuse, Batch Quality Controls & Redress: Buyers accumulating 3 or more rejected disputes within 30 days are flagged for dispute abuse; digital product batches exceeding a 25% error rate (across at least 5 deliveries) are automatically frozen for inspection. Every administrative dispute ruling is accompanied by a written Statement of Reasons, and parties retain access to internal appeal, independent out-of-court dispute settlement, or judicial remedies under Article 20.',
    ],
  }),
  makeBilingualArticle({
    index: 12,
    id: 'legal-section-12',
    title: 'Notice-and-Action, Graduated Enforcement, Statements of Reasons & Appeals',
    summary: 'Illegal-content and IP Notice-and-Action reporting, graduated penalties, written Statements of Reasons, internal appeals, and out-of-court ADR.',
    clauses: [
      'Notice-and-Action Mechanism for Illegal Content & IP Infringement: Any user, rights holder, or trusted notifier may submit an electronic notice identifying allegedly illegal goods, unsafe items, abusive UGC, or intellectual property infringement via our Support Center or Single Point of Contact (Article 22), specifying the exact listing or content identifier, concise factual/legal basis or proof of ownership, and a good-faith accuracy statement. {brandName} acknowledges receipt, assesses notices diligently and objectively, and informs both the notifier and affected user of the decision.',
      'Graduated Enforcement Ladder: Standard policy breaches follow an evidence-based progression: (a) 1st offense: formal logged warning; (b) 2nd offense: escalated warning, Trust Score deduction, and heightened monitoring; (c) 3rd offense: listing caps, batch freezes, or direct gateway suspension; (d) 4th offense: temporary store suspension or enhanced compliance controls; (e) 5th offense: permanent account termination and store closure.',
      'Immediate Zero-Tolerance Termination: Severe first-time violations—including Article 09 prohibited items or unsafe UGC, CSAM/CSAE, stolen payment accounts or PII, malware, organized fraud, AML/CTF breaches, or damaging off-platform solicitation—result in immediate removal and permanent suspension without prior warnings. Buyers committing fraud, refund abuse, or harassment face proportionate graduated or immediate sanctions.',
      'Written Statement of Reasons & Counter-Notice / Internal Appeal: Whenever {brandName} removes content, restricts listing visibility, suspends payouts, or terminates an account, we deliver a clear, specific written Statement of Reasons explaining the factual grounds, applicable policy clause, and whether automated tools were used. Affected users and notifiers may submit a free counter-notice or evidence-backed internal appeal within six (6) months for impartial human review; upheld appeals restore content, permissions, and Trust Score.',
      'Independent Out-of-Court Dispute Settlement: If a content-moderation, Notice-and-Action takedown, or account-restriction dispute remains unresolved after internal appeal, affected users and notifiers may refer the dispute to a certified independent out-of-court dispute settlement body (ADR) in good faith, without limiting access to competent courts.',
      'Post-Ban Balance Reconciliation: Legitimate {coreUnitName} Wallet balances unconnected to fraud, open disputes, buyer restitution, or valid legal holds remain the User’s property and may be reconciled for withdrawal once all pending obligations clear.',
    ],
  }),
  makeBilingualArticle({
    index: 13,
    id: 'legal-section-13',
    title: 'User AI API Keys & Automated Integrations',
    summary: 'SHA-256-only User AI API Keys (wcg_ai_usr_*), 600 req/min rate cap, device caps, wallet-off-by-default safety, and appealable controls.',
    clauses: [
      '{brandName} provides User AI API Keys (prefixed wcg_ai_usr_) enabling Members to connect personal AI assistants or lawful automation workflows strictly within their own authorized scopes (profile, shopping, verified-purchase reviews, own-store management, notifications).',
      'Zero Raw Secret Storage: Raw API keys are displayed only once upon creation; the server stores strictly SHA-256 hashes and masked prefixes. Users bear full responsibility for key confidentiality and all actions authenticated under their keys.',
      'Wallet Safety by Default: All {coreUnitName} Wallet scopes (view, deposit, spend, withdraw) are DISABLED by default. Enabling spending scopes requires an interactive authenticated web session and a mandatory daily spend limit (daily_spend_limit); requests exceeding the cap fail atomically without debiting funds.',
      'Rate, Device & Audit Controls: Each key is capped at 600 requests/minute and enforces a concurrent device limit (3 devices by default or owner-configured between 1 and 50 devices, tracked via X-Device-Id and IP; exceeding the cap triggers HTTP 403 protection and security alerts). All API calls are retained in audit logs for at least 30 days.',
      'Prohibited Automated Abuse & Appeals: Using API keys, bots, or scripts to probe admin endpoints, alter credentials, perform abusive scraping, generate synthetic orders, or overload Cloudflare Edge infrastructure is strictly prohibited. Keys suspended for automated abuse receive a written Statement of Reasons and internal appeal review under Article 12.',
    ],
  }),
  makeBilingualArticle({
    index: 14,
    id: 'legal-section-14',
    title: 'Licensed Digital Products, Software, Subscriptions & Entertainment',
    summary: 'Authorized digital software, subscriptions, licensed entertainment keys, promotional drops, and verified-buyer review integrity.',
    clauses: [
      'All digital products, software licenses, cloud utilities, recurring subscriptions, and digital entertainment keys listed on {brandName} must be lawfully sourced, officially licensed, or expressly authorized by their respective publishers or rights holders.',
      'Commercial giveaways, promotional reward campaigns, and publisher gift drops may carry redemption limits, regional compatibility notices, expiration windows, or eligibility criteria set by the issuing publisher or Seller, which must be disclosed clearly prior to checkout or redemption.',
      'Verified Community & Review Integrity: Only accounts with verified completed purchases may publish product reviews and Seller ratings. Coordinated fake reviews, undisclosed paid endorsements, spam, harassment, or defamatory campaigns are prohibited and subject to removal with a Statement of Reasons under Article 12.',
    ],
  }),
  makeBilingualArticle({
    index: 15,
    id: 'legal-section-15',
    title: 'Intellectual Property Rights & Notice-and-Action Takedowns',
    summary: 'Ownership of platform assets, Seller copyright warranties, and structured Notice-and-Action IP takedown and counter-notice procedures.',
    clauses: [
      'All interfaces, source code, graphic designs, logos, trademarks, database structures, guides, and operational materials on {brandName} are owned by or lawfully licensed to us. Unauthorized copying, modification, redistribution, or commercial exploitation is prohibited without prior written consent.',
      'Sellers retain ownership of—and bear sole legal responsibility for—the images, descriptions, trademarks, and listings they upload, and grant {brandName} a non-exclusive, worldwide, royalty-free license to host, optimize (such as WebP compression), display, and promote such listings for marketplace operations.',
      'Rights holders identifying allegedly infringing content may file a Notice-and-Action takedown request with proof of ownership via our Single Point of Contact (Article 22). Upon verified takedown, affected uploaders receive a written Statement of Reasons and may submit a good-faith counter-notice under Article 12.',
    ],
  }),
  makeBilingualArticle({
    index: 16,
    id: 'legal-section-16',
    title: 'Disclaimers & Limitation of Liability',
    summary: 'Technology intermediary role, liability exclusions, 3-month fee cap, mandatory consumer carve-outs, and core platform commitments.',
    clauses: [
      '{brandName} services are provided on an "as is" and "as available" basis. While we maintain high-availability architecture on Cloudflare Edge infrastructure, we do not warrant uninterrupted or completely error-free operation.',
      'Except for products explicitly published by our official store, {brandName} operates strictly as an online marketplace intermediary connecting independent Sellers and Buyers, and is not the manufacturer, publisher, or agent of third-party Sellers.',
      '{brandName} is not liable for: (a) losses resulting from off-platform arrangements or non-custodial Zero-Fee Direct Peer Trading; (b) inaccurate payment references, payout details, or shipping addresses entered by Users; (c) user-shared passwords, tokens, or API keys; or (d) unlawful use of purchased items.',
      'Liability Cap & Mandatory Consumer Carve-Out: To the maximum extent permitted by applicable law, {brandName}’s aggregate liability for any claim arising out of or relating to the platform shall not exceed the total service fees actually paid by the User to {brandName} during the most recent three (3) months directly linked to the event giving rise to liability. Nothing in these Terms excludes or limits liability for willful misconduct, gross negligence, fraud, death or personal injury caused by negligence, or any liability that cannot lawfully be excluded under mandatory consumer protection laws.',
      'Our Core Commitments: {brandName} commits to administering multi-tier escrow protection (48h/168h) fairly and transparently, adjudicating disputes on objective evidence with written Statements of Reasons, announcing material fee or policy updates in advance, upholding our Privacy Policy, and honoring legitimate withdrawal rights.',
    ],
  }),
  makeBilingualArticle({
    index: 17,
    id: 'legal-section-17',
    title: 'Indemnification',
    summary: 'Proportionate User and Seller obligations to indemnify the platform against third-party claims arising from unlawful conduct or breaches.',
    clauses: [
      'To the extent permitted by applicable law, Users agree to indemnify, defend, and hold harmless {brandName}, its operators, personnel, and technical partners from third-party claims, damages, losses, regulatory penalties, and reasonable legal fees arising directly from the User’s breach of these Terms, unlawful conduct, or infringement of third-party rights.',
      'Commercial Sellers bear sole legal and financial responsibility for third-party claims concerning the provenance, product safety, recall compliance, legality, accounts, personal data compliance, copyright, or distribution authorization of products they list on the platform.',
    ],
  }),
  makeBilingualArticle({
    index: 18,
    id: 'legal-section-18',
    title: 'Force Majeure',
    summary: 'Excused performance delays caused by natural disasters, cloud outages, or external banking and logistics disruptions.',
    clauses: [
      '{brandName} shall not be deemed in breach or held liable for service delays or interruptions caused by events beyond reasonable control, including natural disasters, fires, pandemics, armed conflict, civil unrest, power failures, subsea cable outages, third-party cloud or network outages, large-scale cyberattacks, disruptions at banking networks, payment processors, or regional/international logistics partners, or binding government orders.',
      'Upon a Force Majeure event, {brandName} will notify users promptly where feasible and take commercially reasonable measures to restore services and safeguard financial ledger integrity.',
    ],
  }),
  makeBilingualArticle({
    index: 19,
    id: 'legal-section-19',
    title: 'Suspension & Termination of Service',
    summary: 'Voluntary account closure, platform termination safeguards with appeal rights, and survival of accrued obligations.',
    clauses: [
      'Users may discontinue using the platform and request account closure at any time. Prior to closure, Users should complete all open orders, settle outstanding billing cycles, and withdraw all eligible available funds from their {coreUnitName} Wallet.',
      '{brandName} may restrict features, suspend, or permanently terminate accounts for material Terms violations, payment fraud, AML/sanctions risks, prohibited listings or unsafe UGC, platform security threats, or valid legal orders, providing a written Statement of Reasons and access to internal appeal under Article 12 unless legally prohibited.',
      'Termination does not extinguish obligations accrued prior to termination, including in-flight orders, open disputes, buyer restitution, indemnification duties, confidentiality, and legal compliance.',
    ],
  }),
  makeBilingualArticle({
    index: 20,
    id: 'legal-section-20',
    title: 'Global Legal Compliance, AML/CTF & Dispute Resolution',
    summary: 'Tax duties, AML/CTF and sanctions adherence, tiered dispute resolution (internal -> ADR -> arbitration/court), and preserved consumer rights.',
    clauses: [
      'Tax & Regulatory Compliance: Users and commercial Sellers are solely responsible for reporting, invoicing, and remitting all applicable income taxes, VAT/GST, sales taxes, customs duties, and licensing obligations arising from transactions in their respective operating jurisdictions.',
      'AML/CTF, Sanctions & Export Controls: Users must comply with applicable anti-money laundering (AML), counter-terrorist financing (CTF), international trade sanctions, export-control, data protection, and cybersecurity requirements. Sanctioned individuals or entities and illicit fund laundering are strictly barred; {brandName} may decline, hold, or report suspicious activity or comply with valid legal orders from competent authorities.',
      'Tiered International Dispute Resolution: Any dispute arising out of or relating to these Terms or platform services shall first be submitted for good-faith internal resolution via our Support Center within thirty (30) days. If unresolved, either party may refer the matter to mediation or a certified independent out-of-court dispute settlement (ADR) body. Failing amicable or ADR settlement, commercial disputes may be resolved through binding international commercial arbitration or before a court of competent jurisdiction.',
      'Preservation of Non-Waivable Consumer Rights: Nothing in these Terms deprives individual consumers of mandatory, non-waivable statutory consumer protection rights, statutory remedies, or the right to bring proceedings before competent local courts in their country of habitual residence.',
    ],
  }),
  makeBilingualArticle({
    index: 21,
    id: 'legal-section-21',
    title: 'Global Data Protection, Privacy Alignment & Breach Notification',
    summary: 'Alignment with international privacy principles, Edge cryptographic safeguards, and 72-hour security incident notification.',
    clauses: [
      'Global Privacy Alignment: Collection, lawful processing, sub-processor governance, international cross-border transfer safeguards, and comprehensive data-subject rights (access, rectification, erasure, portability, restriction, objection, opt-out, and human review of automated decisions) are governed transparently by our Privacy Policy (/en/bao-mat) in alignment with rigorous international data protection standards.',
      'Layered Technical Safeguards: We deploy privacy-by-design security controls across Cloudflare Edge, including HTTPS/TLS encryption, server-side PBKDF2 password hashing with isolated server Pepper, fail-closed AES-256-GCM AUTO_VAULT encryption, SHA-256 + Pepper Scam Risk hashing, SHA-256-only API key storage, Cloudflare Turnstile bot defense, and least-privilege RBAC.',
      '72-Hour Security Incident Notification: If a personal data breach occurs that poses risk to user rights and freedoms, {brandName} commits to immediate containment and notifying competent privacy supervisory authorities and affected users without undue delay and within 72 hours where required, detailing incident scope, affected data categories, remediation actions, and practical self-protection steps.',
    ],
  }),
  makeBilingualArticle({
    index: 22,
    id: 'legal-section-22',
    title: 'Amendments, General Provisions & Dedicated Single Point of Contact',
    summary: 'Advance material amendment notice, severability, entire agreement, non-waiver, and official Single Point of Contact.',
    clauses: [
      'Amendments: {brandName} may update these Terms to reflect new features, safety improvements, operational risk controls, or legal compliance. Material updates will be announced via website notice, account alerts, or email reasonably in advance of their effective date; if you do not agree with material updates, you may cease using the platform and request account closure prior to the effective date.',
      'Severability: If any provision or clause is held invalid or unenforceable by a competent court or authority, all remaining provisions continue in full force and effect.',
      'Entire Agreement & Non-Waiver: These Terms, together with our Privacy Policy, Seller Rules, and published commerce policies, constitute the entire agreement between the parties. Any delay or failure by {brandName} to enforce a right does not constitute a waiver of that right.',
      'Dedicated Single Point of Contact: For inquiries regarding these Terms, Notice-and-Action illegal-content or IP reports, order disputes, moderation appeals, privacy/data-subject requests, or official legal notices, contact our Single Point of Contact via the on-platform Support Center (/en/ho-tro), Live Support Chat on {brandName}, official Hotline {hotline}, or the Legal & Privacy Email published in the operator notice below.',
    ],
  }),
];

export function buildTermsDocument(
  lang: TermsLang,
  vars: TermsBrandVars,
  cms?: TermsCmsOverride | null
): TermsDocumentBundle {
  const isEn = lang === 'en';
  const version = (cms?.version || DEFAULT_TERMS_VERSION).trim() || DEFAULT_TERMS_VERSION;
  const effectiveDate = (cms?.effectiveDate || DEFAULT_TERMS_EFFECTIVE_DATE).trim() || DEFAULT_TERMS_EFFECTIVE_DATE;
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_TERMS_LAST_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_TERMS_LAST_UPDATED_VI).trim();

  const defaultTitle = 'Terms of Service';
  const pageTitle = !isEn && cms?.title?.trim() ? cms.title.trim() : defaultTitle;

  const intro = interpolateTokens(
    'International legal framework governing marketplace access, account security, multi-tier escrow trading, verified direct seller gateways, zero-fee peer trading, social/messaging safety, and AI API usage on {brandName}.',
    vars
  );

  const quickSummaryTitle = 'Quick Summary';
  const quickSummaryText = interpolateTokens(
    'By accessing, registering, messaging, or transacting on {brandName}, you agree to be bound by all 22 Articles below, our Privacy Policy, and published platform rules, while retaining your non-waivable statutory consumer protection rights. Multi-tier escrow protects standard marketplace orders (48h digital / 168h physical), whereas Zero-Fee Direct Peer Trading is non-custodial. If you disagree, please stop using the service immediately.',
    vars
  );

  const importantNotes = (isEn ? RAW_IMPORTANT_NOTES_EN : RAW_IMPORTANT_NOTES_VI).map((n) =>
    interpolateTokens(n, vars)
  );

  const articles: TermsArticle[] = RAW_ARTICLE_SPECS.map((spec) => {
    const code = String(spec.index).padStart(2, '0');
    const rawClauses = isEn ? spec.clausesEn : spec.clausesVi;
    return {
      index: spec.index,
      code,
      id: spec.id,
      title: interpolateTokens(isEn ? spec.titleEn : spec.titleVi, vars),
      summary: interpolateTokens(isEn ? spec.summaryEn : spec.summaryVi, vars),
      highlightTag: isEn ? spec.highlightTagEn : spec.highlightTagVi,
      clauses: rawClauses.map((txt, idx) => ({
        number: `${spec.index}.${idx + 1}`,
        id: `${spec.id}-clause-${idx + 1}`,
        text: interpolateTokens(txt, vars),
      })),
    };
  });

  const faqs: TermsFaqItem[] = RAW_FAQ_SPECS.map((item) => ({
    id: item.id,
    question: interpolateTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  const legalEntityName = isEn
    ? (cms?.legalEntityNameEn || cms?.legalEntityNameVi || vars.brandName).trim()
    : (cms?.legalEntityNameVi || vars.brandName).trim();

  const legalEntityAddress = (cms?.legalEntityAddress || '').trim();
  const legalEmail = (cms?.legalEmail || vars.supportEmail || '').trim();
  const customNotice = isEn ? (cms?.customNoticeEn || '').trim() : (cms?.customNoticeVi || '').trim();
  const customAddendum = isEn
    ? (cms?.customAddendumEn || '').trim()
    : (cms?.customAddendumVi || '').trim();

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
    legalEntityName,
    legalEntityAddress,
    legalEmail,
    customNotice,
    customAddendum,
  };
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a clean, self-contained printable offline HTML copy of the Terms of Service
 * (zero server/Edge Worker bloat; opens in any browser and prints cleanly to A4 PDF).
 */
export function buildTermsOfflineHtml(
  lang: TermsLang,
  doc: TermsDocumentBundle,
  vars: TermsBrandVars
): string {
  const isEn = lang === 'en';
  const canonicalUrl = `${vars.siteUrl.replace(/\/$/, '')}${isEn ? '/en/dieu-khoan' : '/dieu-khoan'}`;
  const articlesHtml = doc.articles
    .map(
      (art) => `
      <section id="${escapeHtml(art.id)}" style="margin-bottom:22px;page-break-inside:avoid;">
        <h2 style="font-size:16px;margin:0 0 6px;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">
          ${escapeHtml(art.code)}. ${escapeHtml(art.title)}
        </h2>
        <p style="font-size:13px;color:#475569;margin:0 0 8px;font-style:italic;">${escapeHtml(art.summary)}</p>
        <ol style="list-style:none;padding:0;margin:0;">
          ${art.clauses
            .map(
              (c) =>
                `<li style="margin-bottom:6px;font-size:13.5px;line-height:1.6;color:#1e293b;"><strong>${escapeHtml(c.number)}</strong> ${escapeHtml(c.text)}</li>`
            )
            .join('\n')}
        </ol>
      </section>`
    )
    .join('\n');

  const addendumHtml = doc.customAddendum
    ? `<section style="margin-top:24px;padding:14px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;">
        <h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">Supplementary Notice &amp; Addendum</h2>
        <p style="white-space:pre-line;font-size:13.5px;line-height:1.6;margin:0;color:#1e293b;">${escapeHtml(doc.customAddendum)}</p>
      </section>`
    : '';

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'vi'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.pageTitle)} (${escapeHtml(doc.version)}) — ${escapeHtml(vars.brandName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 820px; margin: 28px auto; padding: 0 20px; color: #0f172a; background: #fff; }
    header { border-bottom: 2px solid #ee4d2d; padding-bottom: 14px; margin-bottom: 20px; }
    .meta { font-size: 12.5px; color: #475569; margin-top: 6px; }
    .summary { background: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 12px 14px; margin-bottom: 22px; font-size: 13.5px; line-height: 1.55; }
    @media print { body { margin: 0; padding: 10mm; } }
  </style>
</head>
<body>
  <header>
    <h1 style="margin:0;font-size:22px;color:#0f172a;">${escapeHtml(doc.pageTitle)} — ${escapeHtml(vars.brandName)}</h1>
    <div class="meta">
      Version: <strong>${escapeHtml(doc.version)}</strong> |
      Effective Date: <strong>${escapeHtml(doc.effectiveDate)}</strong> |
      Last Updated: ${escapeHtml(doc.lastUpdatedLabel)}<br/>
      Operator: ${escapeHtml(doc.legalEntityName)}${doc.legalEntityAddress ? ` — ${escapeHtml(doc.legalEntityAddress)}` : ''}<br/>
      URL: <a href="${escapeHtml(canonicalUrl)}">${escapeHtml(canonicalUrl)}</a>
    </div>
  </header>
  <div class="summary">
    <strong>${escapeHtml(doc.quickSummaryTitle)}:</strong> ${escapeHtml(doc.quickSummaryText)}
  </div>
  <main>
    ${articlesHtml}
    ${addendumHtml}
  </main>
  <footer style="margin-top:28px;border-top:1px solid #e2e8f0;padding-top:12px;font-size:12px;color:#64748b;">
    © ${new Date().getFullYear()} ${escapeHtml(vars.brandName)} — Hotline: ${escapeHtml(vars.hotline)}${doc.legalEmail ? ` | Email: ${escapeHtml(doc.legalEmail)}` : ''}
  </footer>
</body>
</html>`;
}
