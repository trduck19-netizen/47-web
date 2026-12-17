/**
 * Universal Mall — Structured Bilingual Terms of Service Dataset (22 Articles, VI & EN)
 *
 * Strictly aligned with actual live platform architecture & policies:
 * - Multi-industry e-commerce (Physical goods + Digital products/AUTO_VAULT + Licensed G1/G234 games/giftcodes)
 * - Multi-tier Escrow (48h default digital / 168h physical), Wallet Core (3-phase atomic pay-core), Direct SePay/MoMo (0% platform fee)
 * - Shopee-style 2-tier Vouchers (max 1 Freeship + 1 Order Discount), Daily/Cycle Billing (PREPAID_CYCLE / POSTPAID_DAILY)
 * - Zero-Fee Direct Peer Trading (Peer Direct Market — pilot-gated, 0 VND platform fee, non-custodial)
 * - Trust Score (70/75 initial, 5 tiers) & Scam Risk Screening (SHA-256 + Pepper, SAFE/CAUTION/HIGH/BLOCKED)
 * - User AI API Keys (wcg_ai_usr_*, 600 req/min, default 1 device adjustable 1..50, wallet off by default, mandatory daily spend limit)
 * - Vietnamese legal references (Civil Code 2015, Penal Code 2015 Art. 174/175/291, Cybersecurity Law 2018, Decree 13/2023/ND-CP, Personal Data Protection Law 2025)
 */

export type TermsLang = 'vi' | 'en';

export interface TermsBrandVars {
  brandName: string;
  coreUnitName: string;
  hotline: string;
  supportEmail?: string;
  zaloUrl?: string;
  telegramUrl?: string;
  siteUrl: string;
}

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

export const DEFAULT_TERMS_VERSION = 'v2.0';
export const DEFAULT_TERMS_EFFECTIVE_DATE = '2026-12-05';
export const DEFAULT_TERMS_LAST_UPDATED_VI = 'December 2026';
export const DEFAULT_TERMS_LAST_UPDATED_EN = 'December 2026';

function interpolateTokens(template: string, vars: TermsBrandVars): string {
  return template
    .replace(/\{brandName\}/g, vars.brandName || 'Pine Universal Mall')
    .replace(/\{coreUnitName\}/g, vars.coreUnitName || 'Core')
    .replace(/\{hotline\}/g, vars.hotline || '0386.767.888')
    .replace(/\{siteUrl\}/g, vars.siteUrl || 'https://universal-mall-shop.pages.dev');
}

const RAW_IMPORTANT_NOTES_EN: string[] = [
  'Read these Terms carefully before registering an account, opening a store, or placing any order on {brandName}.',
  'Distinguish clearly: Escrow-protected orders (48h digital / 168h physical) are held safely by the platform; Zero-Fee Direct Peer Trading (pilot) and direct seller payment gateways carry separate settlement responsibilities.',
  'Only list legal goods, digital codes, accounts, and services that you lawfully own or are authorized to distribute, with accurate real inventory.',
  'Never use items, accounts, data, or tools purchased on the platform for fraud, money laundering, cyberattacks, or any unlawful purpose.',
  'Safeguard your password, OTP codes, login sessions, and User AI API Keys (wallet permissions disabled by default; daily spend limits mandatory when enabled).',
  '{brandName} may update these Terms for legal or operational reasons; continued use after the effective date constitutes acceptance of the updated Terms.',
];

const RAW_IMPORTANT_NOTES_VI: string[] = RAW_IMPORTANT_NOTES_EN;

const RAW_FAQ_SPECS: RawFaqSpec[] = [
  {
    id: 'faq-escrow',
    qVi: 'How does the multi-tier escrow protection (48h / 168h) work?',
    qEn: 'How does the multi-tier escrow protection (48h / 168h) work?',
    aVi: 'On escrow-protected orders at {brandName}, payment funds are safely held for 48 hours by default (24–72h based on product warranty) for digital goods and 168 hours (7 days) for physical goods. Funds release to the Seller only after you confirm receipt or the hold window expires without a dispute.',
    aEn: 'On escrow-protected orders at {brandName}, payment funds are safely held for 48 hours by default (24–72h based on product warranty) for digital goods and 168 hours (7 days) for physical goods. Funds release to the Seller only after you confirm receipt or the hold window expires without a dispute.',
  },
  {
    id: 'faq-peer-market',
    qVi: 'Does Zero-Fee Direct Peer Trading hold escrow funds?',
    qEn: 'Does Zero-Fee Direct Peer Trading hold escrow funds?',
    aVi: 'No. Zero-Fee Direct Peer Trading (controlled pilot) charges 0 VND platform fees and is strictly non-custodial. Buyers and sellers negotiate via chat offer cards, reserve an item (24h default hold), settle payment directly off-platform, and independently confirm completion.',
    aEn: 'No. Zero-Fee Direct Peer Trading (controlled pilot) charges 0 VND platform fees and is strictly non-custodial. Buyers and sellers negotiate via chat offer cards, reserve an item (24h default hold), settle payment directly off-platform, and independently confirm completion.',
  },
  {
    id: 'faq-fees-direct',
    qVi: 'How are platform fees and Direct SePay / Direct MoMo gateways calculated?',
    qEn: 'How are platform fees and Direct SePay / Direct MoMo gateways calculated?',
    aVi: 'For escrow-settled orders, default reference commissions are 5% for digital items and 2% for physical items (published in Seller Center). For Direct SePay and Direct MoMo, funds transfer directly to the Seller with 0% platform fee (any third-party gateway processing fee is borne by the Seller).',
    aEn: 'For escrow-settled orders, default reference commissions are 5% for digital items and 2% for physical items (published in Seller Center). For Direct SePay and Direct MoMo, funds transfer directly to the Seller with 0% platform fee (any third-party gateway processing fee is borne by the Seller).',
  },
  {
    id: 'faq-dispute-evidence',
    qVi: 'What evidence should I prepare when opening an order dispute?',
    qEn: 'What evidence should I prepare when opening an order dispute?',
    aVi: 'Open a dispute within the escrow hold window and provide unedited objective evidence: a continuous unboxing video clearly showing the shipping label for physical orders, or a continuous screen recording from code/account delivery through first login for digital items, alongside on-platform chat logs.',
    aEn: 'Open a dispute within the escrow hold window and provide unedited objective evidence: a continuous unboxing video clearly showing the shipping label for physical orders, or a continuous screen recording from code/account delivery through first login for digital items, alongside on-platform chat logs.',
  },
  {
    id: 'faq-trust-scam',
    qVi: 'How do Trust Score and Scam Risk screening affect my account?',
    qEn: 'How do Trust Score and Scam Risk screening affect my account?',
    aVi: 'Members start at 70 points and Sellers at 75 points across 5 tiers (DIAMOND to HIGH_RISK). Postpaid billing requires at least 60 Trust Score. Identifiers matching scam intelligence are classified as SAFE / CAUTION / HIGH / BLOCKED; Sellers may submit evidence-backed appeals for administrative review.',
    aEn: 'Members start at 70 points and Sellers at 75 points across 5 tiers (DIAMOND to HIGH_RISK). Postpaid billing requires at least 60 Trust Score. Identifiers matching scam intelligence are classified as SAFE / CAUTION / HIGH / BLOCKED; Sellers may submit evidence-backed appeals for administrative review.',
  },
  {
    id: 'faq-wallet-ban',
    qVi: 'What happens to legitimate {coreUnitName} wallet balances if an account is suspended?',
    qEn: 'What happens to legitimate {coreUnitName} wallet balances if an account is suspended?',
    aVi: 'Legitimate wallet funds unrelated to disputes, fraud, or legal investigations remain your property. Funds linked to open disputes, refunds, or indemnification claims may be temporarily held pending reconciliation and resolution.',
    aEn: 'Legitimate wallet funds unrelated to disputes, fraud, or legal investigations remain your property. Funds linked to open disputes, refunds, or indemnification claims may be temporarily held pending reconciliation and resolution.',
  },
];

const RAW_ARTICLE_SPECS: RawArticleSpec[] = [
  {
    index: 1,
    id: 'legal-section-1',
    titleVi: 'Preamble & Scope of Application',
    titleEn: 'Preamble & Scope of Application',
    summaryVi: 'Introduction to {brandName} and the legally binding effect of these Terms.',
    summaryEn: 'Introduction to {brandName} and the legally binding effect of these Terms.',
    clausesVi: [
      'Welcome to {brandName} ({siteUrl}) — a multi-industry e-commerce marketplace integrating physical goods, digital products, licensed game giftcodes, digital utilities, and online trading tools.',
      'These Terms of Service govern the rights, obligations, and operational rules between {brandName} and any individual or organization accessing the platform, registering an account, operating a store via Seller Center (/seller), messaging users, or integrating via API Keys.',
      'By accessing the platform, creating an account, clicking acceptance, or completing any transaction, you confirm that you have read, understood, and agreed to be legally bound by these Terms along with our Privacy Policy and published operational policies. If you disagree with any part, please discontinue use immediately.',
    ],
    clausesEn: [
      'Welcome to {brandName} ({siteUrl}) — a multi-industry e-commerce marketplace integrating physical goods, digital products, licensed game giftcodes, digital utilities, and online trading tools.',
      'These Terms of Service govern the rights, obligations, and operational rules between {brandName} and any individual or organization accessing the platform, registering an account, operating a store via Seller Center (/seller), messaging users, or integrating via API Keys.',
      'By accessing the platform, creating an account, clicking acceptance, or completing any transaction, you confirm that you have read, understood, and agreed to be legally bound by these Terms along with our Privacy Policy and published operational policies. If you disagree with any part, please discontinue use immediately.',
    ],
  },
  {
    index: 2,
    id: 'legal-section-2',
    titleVi: 'Definitions & Interpretation',
    titleEn: 'Definitions & Interpretation',
    summaryVi: 'Clear definitions of core concepts used across the {brandName} ecosystem.',
    summaryEn: 'Clear definitions of core concepts used across the {brandName} ecosystem.',
    clausesVi: [
      '"{brandName}", "Platform", or "We": The operator of the website, Cloudflare Edge infrastructure, Customer Storefront, Seller Center, and related technical services.',
      '"Member" or "User": Any individual or organization holding a valid registered account on the platform, including both Buyers and Sellers.',
      '"Store" or "Seller": A Member registered to list physical goods, digital products, subscription services, or inter-shop resale products on the platform.',
      '"Digital Products & Automated Vault (AUTO_VAULT)": Non-physical goods including software keys, giftcodes, lawful digital accounts, and utilities stored with AES-GCM encryption for automated or manual (MANUAL) fulfillment.',
      '"Physical Goods": Tangible merchandise packed and shipped through integrated logistics carriers (GHTK, GHN, Viettel Post) or lawful agreed delivery methods.',
      '"{coreUnitName} Wallet": The internal balance ledger on the platform used for deposits, order payments, seller payouts, refunds, and approved withdrawals.',
      '"Multi-Tier Escrow Protection": The mechanism holding order payment funds safely during a protection window (48 hours default for digital goods; 168 hours for physical goods) before releasing payout to the Seller.',
      '"Direct Payment Gateways (DIRECT_SEPAY / MOMO_DIRECT)": Mechanisms allowing Buyers to pay directly into a Seller’s bank account or MoMo wallet with automated webhook reconciliation.',
      '"Zero-Fee Direct Peer Trading (Peer Direct Market)": A pilot-gated non-custodial marketplace charging 0 VND platform fees where participants settle payments directly off-platform.',
      '"Trust Score" & "Scam Risk Screening": Our 0–100 behavioral reputation system and one-way hashed identifier risk-screening engine protecting buyers and sellers.',
    ],
    clausesEn: [
      '"{brandName}", "Platform", or "We": The operator of the website, Cloudflare Edge infrastructure, Customer Storefront, Seller Center, and related technical services.',
      '"Member" or "User": Any individual or organization holding a valid registered account on the platform, including both Buyers and Sellers.',
      '"Store" or "Seller": A Member registered to list physical goods, digital products, subscription services, or inter-shop resale products on the platform.',
      '"Digital Products & Automated Vault (AUTO_VAULT)": Non-physical goods including software keys, giftcodes, lawful digital accounts, and utilities stored with AES-GCM encryption for automated or manual (MANUAL) fulfillment.',
      '"Physical Goods": Tangible merchandise packed and shipped through integrated logistics carriers (GHTK, GHN, Viettel Post) or lawful agreed delivery methods.',
      '"{coreUnitName} Wallet": The internal balance ledger on the platform used for deposits, order payments, seller payouts, refunds, and approved withdrawals.',
      '"Multi-Tier Escrow Protection": The mechanism holding order payment funds safely during a protection window (48 hours default for digital goods; 168 hours for physical goods) before releasing payout to the Seller.',
      '"Direct Payment Gateways (DIRECT_SEPAY / MOMO_DIRECT)": Mechanisms allowing Buyers to pay directly into a Seller’s bank account or MoMo wallet with automated webhook reconciliation.',
      '"Zero-Fee Direct Peer Trading (Peer Direct Market)": A pilot-gated non-custodial marketplace charging 0 VND platform fees where participants settle payments directly off-platform.',
      '"Trust Score" & "Scam Risk Screening": Our 0–100 behavioral reputation system and one-way hashed identifier risk-screening engine protecting buyers and sellers.',
    ],
  },
  {
    index: 3,
    id: 'legal-section-3',
    titleVi: 'Eligibility, Registration & Account Security',
    titleEn: 'Eligibility, Registration & Account Security',
    summaryVi: 'Age requirements, IP registration limits, anti-self-dealing rules, and account security duties.',
    summaryEn: 'Age requirements, IP registration limits, anti-self-dealing rules, and account security duties.',
    clausesVi: [
      'Users must be at least 18 years old with full civil legal capacity under Vietnamese law (or act with verifiable consent and supervision of a legal guardian if under 18).',
      'The platform enforces anti-spam registration controls (capped by default at 2 new accounts per IP address per day) and Cloudflare Turnstile bot verification. Creating multiple accounts to abuse promotions/vouchers, manipulate Trust Scores, self-deal with your own store, or evade penalties is strictly prohibited.',
      'Users warrant that all registration, email, phone, shipping, and payout details provided are truthful, accurate, and kept up to date.',
      'Passwords are hashed exclusively on the server using PBKDF2 (100,000 iterations with random salt and server pepper). Users are responsible for safeguarding credentials and OTP codes and must not lend, sell, or transfer accounts without prior written consent from {brandName}.',
      'Changing a password or reporting unauthorized access immediately revokes all existing login sessions. {brandName} may refuse registration, suspend, or terminate accounts exhibiting fraud or severe violations without prior notice.',
    ],
    clausesEn: [
      'Users must be at least 18 years old with full civil legal capacity under Vietnamese law (or act with verifiable consent and supervision of a legal guardian if under 18).',
      'The platform enforces anti-spam registration controls (capped by default at 2 new accounts per IP address per day) and Cloudflare Turnstile bot verification. Creating multiple accounts to abuse promotions/vouchers, manipulate Trust Scores, self-deal with your own store, or evade penalties is strictly prohibited.',
      'Users warrant that all registration, email, phone, shipping, and payout details provided are truthful, accurate, and kept up to date.',
      'Passwords are hashed exclusively on the server using PBKDF2 (100,000 iterations with random salt and server pepper). Users are responsible for safeguarding credentials and OTP codes and must not lend, sell, or transfer accounts without prior written consent from {brandName}.',
      'Changing a password or reporting unauthorized access immediately revokes all existing login sessions. {brandName} may refuse registration, suspend, or terminate accounts exhibiting fraud or severe violations without prior notice.',
    ],
  },
  {
    index: 4,
    id: 'legal-section-4',
    titleVi: 'Order Workflow & Multi-Tier Escrow Protection',
    titleEn: 'Order Workflow & Multi-Tier Escrow Protection',
    summaryVi: 'End-to-end fulfillment for AES-GCM digital vaults and physical shipping, 48h/168h escrow holds, and payouts.',
    summaryEn: 'End-to-end fulfillment for AES-GCM digital vaults and physical shipping, 48h/168h escrow holds, and payouts.',
    clausesVi: [
      'Sellers must publish truthful listings specifying product type (physical or digital), price, real stock quantity, warranty duration, and fulfillment conditions.',
      'For orders settled through {coreUnitName} Wallet or platform escrow, payment funds are recorded as HOLD on the seller ledger pending verification and release.',
      'For automated digital vault products (AUTO_VAULT), codes are decrypted via AES-GCM and delivered only after atomic balance deduction succeeds. For manual fulfillment (MANUAL), Sellers must deliver within their published timeframe.',
      'For physical merchandise, the platform calculates shipping fees and generates waybills with integrated carriers (GHTK, GHN, Viettel Post) with idempotent status synchronization. Actual transit times depend on carrier operations.',
      'Escrow inspection windows apply by product tier: 48 hours by default (24–72 hours based on product warranty configuration) for digital products, and 168 hours (7 days) for physical products.',
      'During the escrow window, Buyers may click "Confirm Received" for immediate release or open a dispute if deliverables are defective or misdescribed. Upon Buyer confirmation or expiry of the hold window without a dispute, net proceeds (after applicable fees) release automatically to the Seller’s available balance.',
      'Once funds are released to the Seller, {brandName} no longer holds those funds and cannot provide escrow refunds; any post-release warranty claims are handled directly between Buyer and Seller according to the Seller’s stated warranty.',
    ],
    clausesEn: [
      'Sellers must publish truthful listings specifying product type (physical or digital), price, real stock quantity, warranty duration, and fulfillment conditions.',
      'For orders settled through {coreUnitName} Wallet or platform escrow, payment funds are recorded as HOLD on the seller ledger pending verification and release.',
      'For automated digital vault products (AUTO_VAULT), codes are decrypted via AES-GCM and delivered only after atomic balance deduction succeeds. For manual fulfillment (MANUAL), Sellers must deliver within their published timeframe.',
      'For physical merchandise, the platform calculates shipping fees and generates waybills with integrated carriers (GHTK, GHN, Viettel Post) with idempotent status synchronization. Actual transit times depend on carrier operations.',
      'Escrow inspection windows apply by product tier: 48 hours by default (24–72 hours based on product warranty configuration) for digital products, and 168 hours (7 days) for physical products.',
      'During the escrow window, Buyers may click "Confirm Received" for immediate release or open a dispute if deliverables are defective or misdescribed. Upon Buyer confirmation or expiry of the hold window without a dispute, net proceeds (after applicable fees) release automatically to the Seller’s available balance.',
      'Once funds are released to the Seller, {brandName} no longer holds those funds and cannot provide escrow refunds; any post-release warranty claims are handled directly between Buyer and Seller according to the Seller’s stated warranty.',
    ],
  },
  {
    index: 5,
    id: 'legal-section-5',
    highlightTagVi: '0 VND Fee Pilot',
    highlightTagEn: '0 VND Fee Pilot',
    titleVi: 'Zero-Fee Direct Peer Trading (Peer Direct Market)',
    titleEn: 'Zero-Fee Direct Peer Trading (Peer Direct Market)',
    summaryVi: '0 VND platform fee, non-custodial direct settlement, atomic item hold, and mutual confirmation.',
    summaryEn: '0 VND platform fee, non-custodial direct settlement, atomic item hold, and mutual confirmation.',
    clausesVi: [
      'Zero-Fee Direct Peer Trading (Peer Direct Market) is a controlled-pilot section dedicated to direct single-item physical trades, toggled by server-side rollout configuration.',
      'The platform strictly applies a 0 VND platform fee to trades in this section and isolates them completely from standard marketplace orders, {coreUnitName} Wallet, Vouchers, digital code vaults, and SePay/MoMo gateways.',
      'NON-CUSTODIAL DISCLAIMER: Within Zero-Fee Direct Peer Trading, {brandName} does NOT collect payments, does NOT hold escrow funds, and does NOT verify cash or bank transfers between parties. Buyers and Sellers assume full responsibility for inspecting items, agreeing on delivery fees, and settling payments directly off-platform.',
      'Once both parties accept an offer via the in-chat PEER_OFFER_CARD, the system enforces an atomic single-active hold (1 to 168 hours, defaulting to 24 hours) to prevent double-selling the same item.',
      'A trade completes only upon independent confirmation by both parties. Once either party has confirmed completion, unilateral cancellation is blocked; disagreements must be raised via Incident Report to preserve the reserved lock and allow administrative review of account conduct.',
    ],
    clausesEn: [
      'Zero-Fee Direct Peer Trading (Peer Direct Market) is a controlled-pilot section dedicated to direct single-item physical trades, toggled by server-side rollout configuration.',
      'The platform strictly applies a 0 VND platform fee to trades in this section and isolates them completely from standard marketplace orders, {coreUnitName} Wallet, Vouchers, digital code vaults, and SePay/MoMo gateways.',
      'NON-CUSTODIAL DISCLAIMER: Within Zero-Fee Direct Peer Trading, {brandName} does NOT collect payments, does NOT hold escrow funds, and does NOT verify cash or bank transfers between parties. Buyers and Sellers assume full responsibility for inspecting items, agreeing on delivery fees, and settling payments directly off-platform.',
      'Once both parties accept an offer via the in-chat PEER_OFFER_CARD, the system enforces an atomic single-active hold (1 to 168 hours, defaulting to 24 hours) to prevent double-selling the same item.',
      'A trade completes only upon independent confirmation by both parties. Once either party has confirmed completion, unilateral cancellation is blocked; disagreements must be raised via Incident Report to preserve the reserved lock and allow administrative review of account conduct.',
    ],
  },
  {
    index: 6,
    id: 'legal-section-6',
    titleVi: 'Seller, Inter-Shop Affiliate & External Supplier Obligations',
    titleEn: 'Seller, Inter-Shop Affiliate & External Supplier Obligations',
    summaryVi: 'Strict real inventory, truthful listings, inter-shop resale rules, and anti-off-platform solicitation.',
    summaryEn: 'Strict real inventory, truthful listings, inter-shop resale rules, and anti-off-platform solicitation.',
    clausesVi: [
      'Sellers warrant that all listed goods, digital codes, accounts, and services are lawful, validly owned or authorized for resale, non-infringing, and 100% consistent with published descriptions, media, and warranty terms.',
      'Strict Real Inventory Rule: Sellers must list only genuinely available inventory. When real stock reaches 0, products must display OUT OF STOCK; artificial stock inflation or phantom listings are strictly prohibited.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain administrative approval where required, observe markup caps (default 500% maximum), accept automated pause-on-loss safeguards, and stay within API rate limits (600 requests/minute/key).',
      'PROHIBITION ON OFF-PLATFORM SOLICITATION: For standard escrow-protected marketplace orders, Sellers are strictly prohibited from soliciting buyers to pay outside the platform (via Telegram, Zalo, or undeclared bank accounts) to bypass escrow or risk controls. Violations risk permanent store termination and related balance freezes.',
      'Sellers must respond promptly via on-platform messaging, supply fulfillment evidence during disputes, and pay all applicable platform fees, billing cycles, or legitimate balances due.',
    ],
    clausesEn: [
      'Sellers warrant that all listed goods, digital codes, accounts, and services are lawful, validly owned or authorized for resale, non-infringing, and 100% consistent with published descriptions, media, and warranty terms.',
      'Strict Real Inventory Rule: Sellers must list only genuinely available inventory. When real stock reaches 0, products must display OUT OF STOCK; artificial stock inflation or phantom listings are strictly prohibited.',
      'For Inter-Shop Affiliate reselling and External Supplier API Connectors, Sellers must obtain administrative approval where required, observe markup caps (default 500% maximum), accept automated pause-on-loss safeguards, and stay within API rate limits (600 requests/minute/key).',
      'PROHIBITION ON OFF-PLATFORM SOLICITATION: For standard escrow-protected marketplace orders, Sellers are strictly prohibited from soliciting buyers to pay outside the platform (via Telegram, Zalo, or undeclared bank accounts) to bypass escrow or risk controls. Violations risk permanent store termination and related balance freezes.',
      'Sellers must respond promptly via on-platform messaging, supply fulfillment evidence during disputes, and pay all applicable platform fees, billing cycles, or legitimate balances due.',
    ],
  },
  {
    index: 7,
    id: 'legal-section-7',
    titleVi: 'Buyer Rights & Obligations',
    titleEn: 'Buyer Rights & Obligations',
    summaryVi: 'Timely inspection duties, evidentiary recording recommendations, and lawful usage.',
    summaryEn: 'Timely inspection duties, evidentiary recording recommendations, and lawful usage.',
    clausesVi: [
      'Buyers have the right to review full product details, Seller Trust Scores, Scam Risk warnings, and eligible Vouchers before confirming checkout.',
      'Buyers must inspect physical parcels upon delivery or test digital codes/accounts promptly upon receipt within the applicable escrow protection window (48h digital / 168h physical).',
      'To protect dispute rights, Buyers are strongly advised to capture continuous, unedited video evidence: recording all sides of the package and shipping label while unboxing physical orders, or continuous screen video from digital delivery through first login/activation.',
      'Buyers must use purchased items and services lawfully in compliance with Vietnamese law and applicable third-party policies. Filing fraudulent disputes, fabricating defects after receiving working items, or abusing refunds is strictly prohibited.',
    ],
    clausesEn: [
      'Buyers have the right to review full product details, Seller Trust Scores, Scam Risk warnings, and eligible Vouchers before confirming checkout.',
      'Buyers must inspect physical parcels upon delivery or test digital codes/accounts promptly upon receipt within the applicable escrow protection window (48h digital / 168h physical).',
      'To protect dispute rights, Buyers are strongly advised to capture continuous, unedited video evidence: recording all sides of the package and shipping label while unboxing physical orders, or continuous screen video from digital delivery through first login/activation.',
      'Buyers must use purchased items and services lawfully in compliance with Vietnamese law and applicable third-party policies. Filing fraudulent disputes, fabricating defects after receiving working items, or abusing refunds is strictly prohibited.',
    ],
  },
  {
    index: 8,
    id: 'legal-section-8',
    titleVi: 'Payments, Wallet, Direct Gateways (SePay/MoMo), Vouchers & Fees',
    titleEn: 'Payments, Wallet, Direct Gateways (SePay/MoMo), Vouchers & Fees',
    summaryVi: '3-phase atomic wallet checkout, Direct SePay/MoMo settlement, recurring billing, 2-tier vouchers, and fees.',
    summaryEn: '3-phase atomic wallet checkout, Direct SePay/MoMo settlement, recurring billing, 2-tier vouchers, and fees.',
    clausesVi: [
      'Transactions are denominated in Vietnamese Dong (VND) or the internal settlement unit ({coreUnitName}). Multi-shop wallet checkouts execute via a 3-phase atomic protocol (parent lock → conditional debit → fulfillment with automatic rollback on failure) preventing double charges or leaked codes.',
      'Reference platform commissions on escrow-settled orders are published transparently in Seller Center (default reference: 5% for digital items and 2% for physical items). Material fee adjustments will be announced in advance.',
      'Seller Withdrawals: Payout requests from available balances to verified bank accounts settle according to banking partner schedules. Withdrawals at or above the review threshold (default 500 {coreUnitName}) undergo administrative security approval; any bank transfer fees are borne by the requester.',
      'Direct Seller Payment Gateways (DIRECT_SEPAY & MOMO_DIRECT): When Buyers choose a Seller’s direct gateway, funds go straight to the Seller’s bank or MoMo account with 0% default platform commission (third-party gateway fees, if any, are borne by the Seller) and are reconciled via signed webhooks. Because funds go directly to the Seller, the Seller bears direct refund responsibility; the platform assists with audit trails and enforces Trust penalties or gateway locks against non-compliant Sellers.',
      'Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY): Postpaid subscription access requires a minimum Buyer Trust Score of 60. Automated alerts dispatch across In-app, Chat, Telegram, and HMAC Webhooks prior to expiry; if payment remains overdue past the grace period, Sellers may suspend service per published terms.',
      'Two-Tier Voucher Stacking: Each order accepts at most one (1) Freeship Voucher and one (1) Order Discount Voucher computed independently, capped so the payable total never falls below zero.',
    ],
    clausesEn: [
      'Transactions are denominated in Vietnamese Dong (VND) or the internal settlement unit ({coreUnitName}). Multi-shop wallet checkouts execute via a 3-phase atomic protocol (parent lock → conditional debit → fulfillment with automatic rollback on failure) preventing double charges or leaked codes.',
      'Reference platform commissions on escrow-settled orders are published transparently in Seller Center (default reference: 5% for digital items and 2% for physical items). Material fee adjustments will be announced in advance.',
      'Seller Withdrawals: Payout requests from available balances to verified bank accounts settle according to banking partner schedules. Withdrawals at or above the review threshold (default 500 {coreUnitName}) undergo administrative security approval; any bank transfer fees are borne by the requester.',
      'Direct Seller Payment Gateways (DIRECT_SEPAY & MOMO_DIRECT): When Buyers choose a Seller’s direct gateway, funds go straight to the Seller’s bank or MoMo account with 0% default platform commission (third-party gateway fees, if any, are borne by the Seller) and are reconciled via signed webhooks. Because funds go directly to the Seller, the Seller bears direct refund responsibility; the platform assists with audit trails and enforces Trust penalties or gateway locks against non-compliant Sellers.',
      'Recurring & Postpaid Daily Billing (PREPAID_CYCLE / POSTPAID_DAILY): Postpaid subscription access requires a minimum Buyer Trust Score of 60. Automated alerts dispatch across In-app, Chat, Telegram, and HMAC Webhooks prior to expiry; if payment remains overdue past the grace period, Sellers may suspend service per published terms.',
      'Two-Tier Voucher Stacking: Each order accepts at most one (1) Freeship Voucher and one (1) Order Discount Voucher computed independently, capped so the payable total never falls below zero.',
    ],
  },
  {
    index: 9,
    id: 'san-pham-cam-ban',
    highlightTagVi: 'Strict Compliance',
    highlightTagEn: 'Strict Compliance',
    titleVi: 'Prohibited Goods, Services & Conduct',
    titleEn: 'Prohibited Goods, Services & Conduct',
    summaryVi: 'Strictly prohibited items & acts under Vietnamese law (Penal Code 2015, Cybersecurity Law, Decree 13/2023 & PDPL 2025).',
    summaryEn: 'Strictly prohibited items & acts under Vietnamese law (Penal Code 2015, Cybersecurity Law, Decree 13/2023 & PDPL 2025).',
    clausesVi: [
      '{brandName} strictly prohibits listing, buying, selling, or promoting any goods, digital items, or services violating Vietnamese law. Violations result in immediate removal, permanent account termination, related balance freezes, and full cooperation with law enforcement.',
      'Buying or selling third-party personal accounts, KYC-verified accounts registered with another person’s ID, SIM cards registered to others, or hacked/stolen accounts is strictly banned. *(Note: lawful digital accounts created, grown, and legitimately owned by the Seller may be permitted subject to moderation, applicable law, and platform rules.)*',
      'Trading, harvesting, or distributing unauthorized personal data (PII)—including national IDs/CCCD/passports, KYC portraits, phone lists, home addresses, medical/financial records, or leaked databases—is strictly banned.',
      'Buying, selling, renting, or brokering bank accounts, e-wallets, credit/debit cards, or payment accounts registered to others is strictly prohibited (citing Article 291 of Vietnam’s 2015 Penal Code).',
      'Cyberattack tools, malware, spyware, ransomware, DDoS tools, phishing/spam kits, pirated software/cracks, crime manuals, child sexual abuse material (CSAM), weapons, explosives, narcotics, and unlicensed prescription drugs are strictly banned.',
      'Fraudulent listings, worthless/deceptive goods, fake KYC services, money laundering, illicit fund transfers, or using purchased items to commit fraud or misappropriation are strictly banned (citing Articles 174 & 175 of the 2015 Penal Code).',
      'Counterfeit items, illicit or unverified physical goods, pirated digital content, unauthorized software resales, unlicensed G1/G234 online game services, and listings infringing third-party intellectual property rights are strictly prohibited.',
      'Hate speech, violence, pornography, illegal gambling, impersonating government authorities, or content undermining national security and social order are strictly prohibited.',
      'These prohibitions are enforced under Vietnam’s Personal Data Protection Law 2025, Decree 13/2023/ND-CP, the 2015 Penal Code (as amended), and the 2018 Cybersecurity Law.',
    ],
    clausesEn: [
      '{brandName} strictly prohibits listing, buying, selling, or promoting any goods, digital items, or services violating Vietnamese law. Violations result in immediate removal, permanent account termination, related balance freezes, and full cooperation with law enforcement.',
      'Buying or selling third-party personal accounts, KYC-verified accounts registered with another person’s ID, SIM cards registered to others, or hacked/stolen accounts is strictly banned. *(Note: lawful digital accounts created, grown, and legitimately owned by the Seller may be permitted subject to moderation, applicable law, and platform rules.)*',
      'Trading, harvesting, or distributing unauthorized personal data (PII)—including national IDs/CCCD/passports, KYC portraits, phone lists, home addresses, medical/financial records, or leaked databases—is strictly banned.',
      'Buying, selling, renting, or brokering bank accounts, e-wallets, credit/debit cards, or payment accounts registered to others is strictly prohibited (citing Article 291 of Vietnam’s 2015 Penal Code).',
      'Cyberattack tools, malware, spyware, ransomware, DDoS tools, phishing/spam kits, pirated software/cracks, crime manuals, child sexual abuse material (CSAM), weapons, explosives, narcotics, and unlicensed prescription drugs are strictly banned.',
      'Fraudulent listings, worthless/deceptive goods, fake KYC services, money laundering, illicit fund transfers, or using purchased items to commit fraud or misappropriation are strictly banned (citing Articles 174 & 175 of the 2015 Penal Code).',
      'Counterfeit items, illicit or unverified physical goods, pirated digital content, unauthorized software resales, unlicensed G1/G234 online game services, and listings infringing third-party intellectual property rights are strictly prohibited.',
      'Hate speech, violence, pornography, illegal gambling, impersonating government authorities, or content undermining national security and social order are strictly prohibited.',
      'These prohibitions are enforced under Vietnam’s Personal Data Protection Law 2025, Decree 13/2023/ND-CP, the 2015 Penal Code (as amended), and the 2018 Cybersecurity Law.',
    ],
  },
  {
    index: 10,
    id: 'legal-section-10',
    titleVi: 'Trust Score & Scam Risk Screening System',
    titleEn: 'Trust Score & Scam Risk Screening System',
    summaryVi: '0–100 behavioral reputation scoring, one-way hashed scam screening, and appeal rights.',
    summaryEn: '0–100 behavioral reputation scoring, one-way hashed scam screening, and appeal rights.',
    clausesVi: [
      'Trust Score is calculated automatically on a 0–100 scale reflecting verified transaction history: Members start at 70 and Sellers start at 75 across five tiers — DIAMOND (≥ 90), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40), and HIGH_RISK (< 40).',
      'To prevent reputation manipulation, positive Trust points accrue only on qualifying transactions meeting configured value thresholds (default 10,000 {coreUnitName}) and are capped at 3 positive awards per 30 days per Buyer–Seller pair.',
      'Trust Score is automatically deducted with logged audit trails for adverse events such as overdue postpaid billing cuts, payment gateway locks for non-compliance, lost disputes due to fault, or verified abuse blocks.',
      'Scam Risk Screening evaluates payment and contact identifiers (bank account, phone, Facebook, TikTok, domain, email) using one-way SHA-256 hashing with a server-side Pepper Salt, without exposing raw third-party PII.',
      'Risk tiers span four levels: SAFE, CAUTION (risk score ≥ 30), HIGH (≥ 70), and BLOCKED (triggered exclusively by official NCSC/VNEID alerts or verified links to internally banned accounts). Flagged Sellers may submit evidence-backed appeals; approved clearances or manual expirations (EXPIRE) are logged with full audit trails and trigger immediate score recalculation.',
    ],
    clausesEn: [
      'Trust Score is calculated automatically on a 0–100 scale reflecting verified transaction history: Members start at 70 and Sellers start at 75 across five tiers — DIAMOND (≥ 90), TRUSTED (≥ 75), STANDARD (≥ 60), WARNING (≥ 40), and HIGH_RISK (< 40).',
      'To prevent reputation manipulation, positive Trust points accrue only on qualifying transactions meeting configured value thresholds (default 10,000 {coreUnitName}) and are capped at 3 positive awards per 30 days per Buyer–Seller pair.',
      'Trust Score is automatically deducted with logged audit trails for adverse events such as overdue postpaid billing cuts, payment gateway locks for non-compliance, lost disputes due to fault, or verified abuse blocks.',
      'Scam Risk Screening evaluates payment and contact identifiers (bank account, phone, Facebook, TikTok, domain, email) using one-way SHA-256 hashing with a server-side Pepper Salt, without exposing raw third-party PII.',
      'Risk tiers span four levels: SAFE, CAUTION (risk score ≥ 30), HIGH (≥ 70), and BLOCKED (triggered exclusively by official NCSC/VNEID alerts or verified links to internally banned accounts). Flagged Sellers may submit evidence-backed appeals; approved clearances or manual expirations (EXPIRE) are logged with full audit trails and trigger immediate score recalculation.',
    ],
  },
  {
    index: 11,
    id: 'legal-section-11',
    titleVi: 'Dispute Resolution, Claims & Refund Policy',
    titleEn: 'Dispute Resolution, Claims & Refund Policy',
    summaryVi: 'Escrow freeze workflow, audited chat mediation, evidentiary weights, refund criteria, and anti-abuse thresholds.',
    summaryEn: 'Escrow freeze workflow, audited chat mediation, evidentiary weights, refund criteria, and anti-abuse thresholds.',
    clausesVi: [
      'Buyers may file a dispute within the active escrow window (48h digital / 168h physical) if an item is misdescribed, short-delivered, defective/already redeemed, undelivered on time, or suspected of fraud.',
      'Upon opening a valid dispute, the order’s escrow status transitions to DISPUTED, freezing seller payout until final resolution.',
      'Parties are encouraged to negotiate in good faith via on-platform messaging. Administrators hold read-only audit access (DISPUTE_AUDIT) to disputed order threads to inspect agreements and fulfillment logs.',
      'Highest evidentiary weight is accorded to continuous, unedited unboxing or first-login screen recordings, platform vault decryption logs, carrier/payment webhook records, and on-platform chat histories. Failure to respond within the prescribed deadline authorizes administration to rule based on available evidence.',
      'Refund & Exchange Criteria: Buyers receive a 100% refund to their {coreUnitName} Wallet (or a 1-tap replacement code if mutually agreed) when the Seller fails to deliver on time, evidence confirms seller-side defect, the system confirms a failed fulfillment, or both parties record mutual refund agreement.',
      'Anti-Abuse & Batch Quality Controls: Buyers accumulating 3 or more rejected disputes within 30 days are flagged for dispute abuse. Conversely, digital product batches exceeding a 25% error rate (across at least 5 deliveries) are automatically frozen for inspection. Administrative dispute rulings are final within platform operations.',
    ],
    clausesEn: [
      'Buyers may file a dispute within the active escrow window (48h digital / 168h physical) if an item is misdescribed, short-delivered, defective/already redeemed, undelivered on time, or suspected of fraud.',
      'Upon opening a valid dispute, the order’s escrow status transitions to DISPUTED, freezing seller payout until final resolution.',
      'Parties are encouraged to negotiate in good faith via on-platform messaging. Administrators hold read-only audit access (DISPUTE_AUDIT) to disputed order threads to inspect agreements and fulfillment logs.',
      'Highest evidentiary weight is accorded to continuous, unedited unboxing or first-login screen recordings, platform vault decryption logs, carrier/payment webhook records, and on-platform chat histories. Failure to respond within the prescribed deadline authorizes administration to rule based on available evidence.',
      'Refund & Exchange Criteria: Buyers receive a 100% refund to their {coreUnitName} Wallet (or a 1-tap replacement code if mutually agreed) when the Seller fails to deliver on time, evidence confirms seller-side defect, the system confirms a failed fulfillment, or both parties record mutual refund agreement.',
      'Anti-Abuse & Batch Quality Controls: Buyers accumulating 3 or more rejected disputes within 30 days are flagged for dispute abuse. Conversely, digital product batches exceeding a 25% error rate (across at least 5 deliveries) are automatically frozen for inspection. Administrative dispute rulings are final within platform operations.',
    ],
  },
  {
    index: 12,
    id: 'legal-section-12',
    titleVi: 'Graduated Penalties, Balance Holds & Appeals',
    titleEn: 'Graduated Penalties, Balance Holds & Appeals',
    summaryVi: 'Evidence-based graduated enforcement, immediate bans for severe breaches, and appeal procedures.',
    summaryEn: 'Evidence-based graduated enforcement, immediate bans for severe breaches, and appeal procedures.',
    clausesVi: [
      'All enforcement actions on {brandName} are grounded in objective evidence, system audit logs, verified reports, or administrative moderation findings.',
      'Graduated enforcement ladder for standard breaches: (a) 1st offense: formal logged warning; (b) 2nd offense: escalated warning, Trust Score deduction, and heightened monitoring; (c) 3rd offense: listing caps, batch freezes, or direct gateway lock; (d) 4th offense: temporary store suspension or enhanced compliance restrictions; (e) 5th offense: permanent account termination and store closure.',
      'Immediate Zero-Tolerance Termination: First-time severe violations—including prohibited items under Article 09, payment accounts/PII trading, malware, organized fraud, money laundering, cyberattacks, or damaging off-platform solicitation—result in immediate permanent banning without prior warnings.',
      'Buyers committing violations (fraudulent disputes, refund abuse, system spam, payment fraud, or defrauding sellers) face parallel penalties ranging from warnings, Trust deductions, and feature restrictions up to permanent account termination.',
      'Appeals: Penalized users may submit evidence-backed appeals via official support channels. Successful appeals result in penalty reversal/adjustment and Trust Score restoration.',
      'Post-Ban Balance Handling: Legitimate balances unconnected to fraud, open disputes, refunds, indemnification, or law enforcement holds remain the user’s property and may be reconciled for withdrawal once all pending obligations clear.',
    ],
    clausesEn: [
      'All enforcement actions on {brandName} are grounded in objective evidence, system audit logs, verified reports, or administrative moderation findings.',
      'Graduated enforcement ladder for standard breaches: (a) 1st offense: formal logged warning; (b) 2nd offense: escalated warning, Trust Score deduction, and heightened monitoring; (c) 3rd offense: listing caps, batch freezes, or direct gateway lock; (d) 4th offense: temporary store suspension or enhanced compliance restrictions; (e) 5th offense: permanent account termination and store closure.',
      'Immediate Zero-Tolerance Termination: First-time severe violations—including prohibited items under Article 09, payment accounts/PII trading, malware, organized fraud, money laundering, cyberattacks, or damaging off-platform solicitation—result in immediate permanent banning without prior warnings.',
      'Buyers committing violations (fraudulent disputes, refund abuse, system spam, payment fraud, or defrauding sellers) face parallel penalties ranging from warnings, Trust deductions, and feature restrictions up to permanent account termination.',
      'Appeals: Penalized users may submit evidence-backed appeals via official support channels. Successful appeals result in penalty reversal/adjustment and Trust Score restoration.',
      'Post-Ban Balance Handling: Legitimate balances unconnected to fraud, open disputes, refunds, indemnification, or law enforcement holds remain the user’s property and may be reconciled for withdrawal once all pending obligations clear.',
    ],
  },
  {
    index: 13,
    id: 'legal-section-13',
    titleVi: 'User AI API Keys & Automated Integrations',
    titleEn: 'User AI API Keys & Automated Integrations',
    summaryVi: '600 req/min rate cap, default 1-device limit (adjustable 1–50), wallet permissions off by default, and mandatory daily spend limits.',
    summaryEn: '600 req/min rate cap, default 1-device limit (adjustable 1–50), wallet permissions off by default, and mandatory daily spend limits.',
    clausesVi: [
      '{brandName} provides User AI API Keys (prefixed wcg_ai_usr_) enabling Members to connect personal AI assistants or lawful automation tools strictly within their own member scopes (profile, shopping, verified-purchase reviews, own-store management, notifications).',
      'Raw API keys are displayed only once upon creation; the server stores only SHA-256 hashes. Users bear full responsibility for key confidentiality and all actions authenticated with their keys.',
      'Wallet Safety by Default: All {coreUnitName} Wallet scopes (view, deposit, spend, withdraw) are DISABLED by default. Enabling spending scopes requires an authenticated web session and a mandatory daily spend limit (daily_spend_limit); requests exceeding the cap fail atomically without debiting funds.',
      'Device, Rate & Audit Controls: Each key is limited to 600 requests/minute and defaults to 1 concurrent device (adjustable by the key owner from 1 to 50 devices; tracked via X-Device-Id and IP; exceeding the cap triggers HTTP 403 blocking and security alerts). All API calls are retained in audit logs for at least 30 days.',
      'Using API keys, bots, or scripts to probe admin endpoints, alter credentials, perform abusive scraping, generate fake orders, or overload Cloudflare Edge infrastructure is strictly prohibited.',
    ],
    clausesEn: [
      '{brandName} provides User AI API Keys (prefixed wcg_ai_usr_) enabling Members to connect personal AI assistants or lawful automation tools strictly within their own member scopes (profile, shopping, verified-purchase reviews, own-store management, notifications).',
      'Raw API keys are displayed only once upon creation; the server stores only SHA-256 hashes. Users bear full responsibility for key confidentiality and all actions authenticated with their keys.',
      'Wallet Safety by Default: All {coreUnitName} Wallet scopes (view, deposit, spend, withdraw) are DISABLED by default. Enabling spending scopes requires an authenticated web session and a mandatory daily spend limit (daily_spend_limit); requests exceeding the cap fail atomically without debiting funds.',
      'Device, Rate & Audit Controls: Each key is limited to 600 requests/minute and defaults to 1 concurrent device (adjustable by the key owner from 1 to 50 devices; tracked via X-Device-Id and IP; exceeding the cap triggers HTTP 403 blocking and security alerts). All API calls are retained in audit logs for at least 30 days.',
      'Using API keys, bots, or scripts to probe admin endpoints, alter credentials, perform abusive scraping, generate fake orders, or overload Cloudflare Edge infrastructure is strictly prohibited.',
    ],
  },
  {
    index: 14,
    id: 'legal-section-14',
    titleVi: 'Licensed Games, Free Giftcodes & Community Content',
    titleEn: 'Licensed Games, Free Giftcodes & Community Content',
    summaryVi: 'G1/G234 licensed game giftcode distribution and verified-buyer review integrity.',
    summaryEn: 'G1/G234 licensed game giftcode distribution and verified-buyer review integrity.',
    clausesVi: [
      'The game catalog and free giftcode archive on {brandName} prioritizes officially licensed titles (G1/G234 licenses) and public promotional events from official publishers.',
      'Free giftcodes and Giveaway campaigns may carry redemption limits, expiration dates, or server/account eligibility conditions set by game publishers; the platform does not warrant indefinite validity for community-shared codes.',
      'Only accounts with verified completed purchases may submit product reviews and Seller ratings. Spam, unauthorized advertising, personal harassment, or fabricated reviews aimed at boosting or defaming stores are strictly prohibited.',
    ],
    clausesEn: [
      'The game catalog and free giftcode archive on {brandName} prioritizes officially licensed titles (G1/G234 licenses) and public promotional events from official publishers.',
      'Free giftcodes and Giveaway campaigns may carry redemption limits, expiration dates, or server/account eligibility conditions set by game publishers; the platform does not warrant indefinite validity for community-shared codes.',
      'Only accounts with verified completed purchases may submit product reviews and Seller ratings. Spam, unauthorized advertising, personal harassment, or fabricated reviews aimed at boosting or defaming stores are strictly prohibited.',
    ],
  },
  {
    index: 15,
    id: 'legal-section-15',
    titleVi: 'Intellectual Property Rights',
    titleEn: 'Intellectual Property Rights',
    summaryVi: 'Ownership of platform assets, Seller copyright warranties, and takedown procedures.',
    summaryEn: 'Ownership of platform assets, Seller copyright warranties, and takedown procedures.',
    clausesVi: [
      'All interfaces, source code, graphic designs, logos, trademarks, database structures, guides, and operational content on {brandName} are owned by or lawfully licensed to us. Unauthorized copying, modification, redistribution, or commercial exploitation is prohibited without written consent.',
      'Sellers retain ownership of—and bear sole legal responsibility for—the images, descriptions, trademarks, and listings they upload, and grant {brandName} a license to display, optimize (such as WebP compression), and promote such listings for marketplace operations.',
      'Intellectual property owners who identify infringing content may submit a notice with proof of ownership via our official contact channels in Article 22 for prompt review and takedown.',
    ],
    clausesEn: [
      'All interfaces, source code, graphic designs, logos, trademarks, database structures, guides, and operational content on {brandName} are owned by or lawfully licensed to us. Unauthorized copying, modification, redistribution, or commercial exploitation is prohibited without written consent.',
      'Sellers retain ownership of—and bear sole legal responsibility for—the images, descriptions, trademarks, and listings they upload, and grant {brandName} a license to display, optimize (such as WebP compression), and promote such listings for marketplace operations.',
      'Intellectual property owners who identify infringing content may submit a notice with proof of ownership via our official contact channels in Article 22 for prompt review and takedown.',
    ],
  },
  {
    index: 16,
    id: 'legal-section-16',
    titleVi: 'Disclaimers & Limitation of Liability',
    titleEn: 'Disclaimers & Limitation of Liability',
    summaryVi: 'Technology intermediary role, liability exclusions, 3-month fee cap, and platform commitments.',
    summaryEn: 'Technology intermediary role, liability exclusions, 3-month fee cap, and platform commitments.',
    clausesVi: [
      '{brandName} services are provided on an "as is" and "as available" basis. While we strive for high availability on Cloudflare Edge infrastructure, we do not guarantee uninterrupted or completely error-free operation.',
      'Except for products explicitly published by our official store, {brandName} operates strictly as a technology intermediary connecting independent Sellers and Buyers, and is not a manufacturer, distributor, or agent of third-party Sellers.',
      '{brandName} is not liable for: (a) losses from off-platform arrangements or non-custodial Zero-Fee Direct Peer Trading; (b) inaccurate payment references, bank details, or shipping addresses entered by Users; (c) user-shared passwords or API keys; or (d) unlawful use of purchased items.',
      'Liability Cap: To the maximum extent permitted by law, {brandName}’s aggregate liability for any claim arising out of or relating to the platform shall not exceed the total service fees actually paid by the User to {brandName} during the most recent three (3) months directly related to the event giving rise to liability.',
      'Our Core Commitments: {brandName} commits to administering escrow protection (48h/168h) fairly and transparently, adjudicating disputes based on objective evidence, announcing material fee or policy changes in advance, upholding our Privacy Policy, and honoring legitimate withdrawal rights.',
    ],
    clausesEn: [
      '{brandName} services are provided on an "as is" and "as available" basis. While we strive for high availability on Cloudflare Edge infrastructure, we do not guarantee uninterrupted or completely error-free operation.',
      'Except for products explicitly published by our official store, {brandName} operates strictly as a technology intermediary connecting independent Sellers and Buyers, and is not a manufacturer, distributor, or agent of third-party Sellers.',
      '{brandName} is not liable for: (a) losses from off-platform arrangements or non-custodial Zero-Fee Direct Peer Trading; (b) inaccurate payment references, bank details, or shipping addresses entered by Users; (c) user-shared passwords or API keys; or (d) unlawful use of purchased items.',
      'Liability Cap: To the maximum extent permitted by law, {brandName}’s aggregate liability for any claim arising out of or relating to the platform shall not exceed the total service fees actually paid by the User to {brandName} during the most recent three (3) months directly related to the event giving rise to liability.',
      'Our Core Commitments: {brandName} commits to administering escrow protection (48h/168h) fairly and transparently, adjudicating disputes based on objective evidence, announcing material fee or policy changes in advance, upholding our Privacy Policy, and honoring legitimate withdrawal rights.',
    ],
  },
  {
    index: 17,
    id: 'legal-section-17',
    titleVi: 'Indemnification',
    titleEn: 'Indemnification',
    summaryVi: 'User and Seller obligations to indemnify the platform against third-party claims arising from breaches.',
    summaryEn: 'User and Seller obligations to indemnify the platform against third-party claims arising from breaches.',
    clausesVi: [
      'Users agree to indemnify, defend, and hold harmless {brandName}, its operators, personnel, and technical partners from any claims, damages, losses, regulatory fines, and reasonable legal fees arising out of User breach of these Terms, violation of law, or infringement of third-party rights.',
      'Sellers bear sole legal and financial responsibility for third-party claims concerning the provenance, quality, legality, accounts, data, copyright, or distribution authorization of products they list on the platform.',
    ],
    clausesEn: [
      'Users agree to indemnify, defend, and hold harmless {brandName}, its operators, personnel, and technical partners from any claims, damages, losses, regulatory fines, and reasonable legal fees arising out of User breach of these Terms, violation of law, or infringement of third-party rights.',
      'Sellers bear sole legal and financial responsibility for third-party claims concerning the provenance, quality, legality, accounts, data, copyright, or distribution authorization of products they list on the platform.',
    ],
  },
  {
    index: 18,
    id: 'legal-section-18',
    titleVi: 'Force Majeure',
    titleEn: 'Force Majeure',
    summaryVi: 'Excused performance delays caused by natural disasters, infrastructure/cloud outages, or banking/carrier disruptions.',
    summaryEn: 'Excused performance delays caused by natural disasters, infrastructure/cloud outages, or banking/carrier disruptions.',
    clausesVi: [
      '{brandName} shall not be deemed in breach or held liable for service delays or interruptions resulting from events beyond reasonable control, including natural disasters, fires, pandemics, war, civil unrest, power outages, undersea cable cuts, third-party cloud/infrastructure outages, large-scale cyberattacks, disruptions at banking/SePay/MoMo/logistics partners, or mandatory government orders.',
      'Upon a Force Majeure event, {brandName} will notify users promptly where feasible and take commercially reasonable measures to restore services and safeguard financial ledger integrity.',
    ],
    clausesEn: [
      '{brandName} shall not be deemed in breach or held liable for service delays or interruptions resulting from events beyond reasonable control, including natural disasters, fires, pandemics, war, civil unrest, power outages, undersea cable cuts, third-party cloud/infrastructure outages, large-scale cyberattacks, disruptions at banking/SePay/MoMo/logistics partners, or mandatory government orders.',
      'Upon a Force Majeure event, {brandName} will notify users promptly where feasible and take commercially reasonable measures to restore services and safeguard financial ledger integrity.',
    ],
  },
  {
    index: 19,
    id: 'legal-section-19',
    titleVi: 'Suspension & Termination of Service',
    titleEn: 'Suspension & Termination of Service',
    summaryVi: 'User voluntary closure, platform termination rights, and post-termination balance reconciliation.',
    summaryEn: 'User voluntary closure, platform termination rights, and post-termination balance reconciliation.',
    clausesVi: [
      'Users may discontinue using the platform at any time. Before requesting account closure, Users should finalize all open orders, settle outstanding billing cycles, and withdraw all eligible available funds from their {coreUnitName} Wallet.',
      '{brandName} may restrict features, suspend, or permanently terminate accounts for Terms violations, payment fraud, AML risks, prohibited listings, platform security threats, or lawful authority orders.',
      'Termination does not extinguish obligations accrued prior to termination, including in-flight orders, open disputes, indemnification duties, confidentiality, and legal compliance.',
    ],
    clausesEn: [
      'Users may discontinue using the platform at any time. Before requesting account closure, Users should finalize all open orders, settle outstanding billing cycles, and withdraw all eligible available funds from their {coreUnitName} Wallet.',
      '{brandName} may restrict features, suspend, or permanently terminate accounts for Terms violations, payment fraud, AML risks, prohibited listings, platform security threats, or lawful authority orders.',
      'Termination does not extinguish obligations accrued prior to termination, including in-flight orders, open disputes, indemnification duties, confidentiality, and legal compliance.',
    ],
  },
  {
    index: 20,
    id: 'legal-section-20',
    titleVi: 'Legal Compliance, AML/CTF & Governing Law',
    titleEn: 'Legal Compliance, AML/CTF & Governing Law',
    summaryVi: 'Tax duties, AML/CTF compliance, authority cooperation, Vietnamese governing law, and dispute forums.',
    summaryEn: 'Tax duties, AML/CTF compliance, authority cooperation, Vietnamese governing law, and dispute forums.',
    clausesVi: [
      'Users and Sellers are solely responsible for reporting and paying all applicable taxes and duties arising from income or sales generated on the platform.',
      'Users must comply with anti-money laundering (AML), counter-terrorist financing (CTF), personal data protection, and cybersecurity laws. Sanctioned individuals/entities and illicit fund laundering are strictly barred.',
      '{brandName} may decline, hold, or report suspicious transactions exhibiting financial fraud or respond to valid written directives from competent authorities.',
      'These Terms are governed by and construed in accordance with the laws of the Socialist Republic of Vietnam. Any dispute unresolved through good-faith negotiation within 30 days shall be submitted to competent commercial arbitration or a competent People’s Court in Vietnam.',
    ],
    clausesEn: [
      'Users and Sellers are solely responsible for reporting and paying all applicable taxes and duties arising from income or sales generated on the platform.',
      'Users must comply with anti-money laundering (AML), counter-terrorist financing (CTF), personal data protection, and cybersecurity laws. Sanctioned individuals/entities and illicit fund laundering are strictly barred.',
      '{brandName} may decline, hold, or report suspicious transactions exhibiting financial fraud or respond to valid written directives from competent authorities.',
      'These Terms are governed by and construed in accordance with the laws of the Socialist Republic of Vietnam. Any dispute unresolved through good-faith negotiation within 30 days shall be submitted to competent commercial arbitration or a competent People’s Court in Vietnam.',
    ],
  },
  {
    index: 21,
    id: 'legal-section-21',
    titleVi: 'Data Protection & Security Breach Notification',
    titleEn: 'Data Protection & Security Breach Notification',
    summaryVi: 'Technical safeguards (PBKDF2, AES-GCM, PII masking) and statutory breach notification commitments.',
    summaryEn: 'Technical safeguards (PBKDF2, AES-GCM, PII masking) and statutory breach notification commitments.',
    clausesVi: [
      'Collection, processing, and storage of personal data on {brandName} adhere to our Privacy Policy (/en/bao-mat), Decree 13/2023/ND-CP, and Vietnam’s Personal Data Protection Law 2025.',
      'We implement layered technical safeguards including server-side PBKDF2 password hashing, fail-closed AES-GCM code vault encryption, PII masking, Cloudflare Turnstile bot protection, and purpose-separated secrets on Cloudflare Edge.',
      'In the event of a security incident affecting Users’ personal data, {brandName} commits to notifying affected users and competent authorities within statutory timeframes, detailing the nature of the incident, affected data categories, remediation actions taken, and practical self-protection steps.',
    ],
    clausesEn: [
      'Collection, processing, and storage of personal data on {brandName} adhere to our Privacy Policy (/en/bao-mat), Decree 13/2023/ND-CP, and Vietnam’s Personal Data Protection Law 2025.',
      'We implement layered technical safeguards including server-side PBKDF2 password hashing, fail-closed AES-GCM code vault encryption, PII masking, Cloudflare Turnstile bot protection, and purpose-separated secrets on Cloudflare Edge.',
      'In the event of a security incident affecting Users’ personal data, {brandName} commits to notifying affected users and competent authorities within statutory timeframes, detailing the nature of the incident, affected data categories, remediation actions taken, and practical self-protection steps.',
    ],
  },
  {
    index: 22,
    id: 'legal-section-22',
    titleVi: 'Amendments, General Provisions & Official Contact',
    titleEn: 'Amendments, General Provisions & Official Contact',
    summaryVi: 'Amendment notice rules, severability, entire agreement, non-waiver, and official contact details.',
    summaryEn: 'Amendment notice rules, severability, entire agreement, non-waiver, and official contact details.',
    clausesVi: [
      'Amendments: {brandName} may update these Terms to reflect new features, operational risk controls, or legal changes. Material updates will be announced via website notice, account alerts, or email before taking effect; continued use after the effective date constitutes acceptance.',
      'Severability: If any provision or clause is deemed invalid or unenforceable by a competent authority, all remaining provisions continue in full force and effect.',
      'Entire Agreement & Non-Waiver: These Terms, together with our Privacy Policy and published operational rules, constitute the entire agreement between the parties. Any delay or failure by {brandName} to enforce a right does not constitute a waiver of that right.',
      'Official Contact Channels: For inquiries regarding these Terms, prohibited-item reports, order disputes, account appeals, or legal notices, please contact us via the on-platform Support Center on {brandName} or our official Hotline {hotline} (as well as the Email/Zalo/Telegram channels published in our footer and support desk).',
    ],
    clausesEn: [
      'Amendments: {brandName} may update these Terms to reflect new features, operational risk controls, or legal changes. Material updates will be announced via website notice, account alerts, or email before taking effect; continued use after the effective date constitutes acceptance.',
      'Severability: If any provision or clause is deemed invalid or unenforceable by a competent authority, all remaining provisions continue in full force and effect.',
      'Entire Agreement & Non-Waiver: These Terms, together with our Privacy Policy and published operational rules, constitute the entire agreement between the parties. Any delay or failure by {brandName} to enforce a right does not constitute a waiver of that right.',
      'Official Contact Channels: For inquiries regarding these Terms, prohibited-item reports, order disputes, account appeals, or legal notices, please contact us via the on-platform Support Center on {brandName} or our official Hotline {hotline} (as well as the Email/Zalo/Telegram channels published in our footer and support desk).',
    ],
  },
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
    'Legal framework governing access, account security, multi-tier escrow trading, direct payment gateways, zero-fee peer trading, and API usage on {brandName}.',
    vars
  );

  const quickSummaryTitle = 'Quick Summary';
  const quickSummaryText = interpolateTokens(
    'By accessing, registering, or transacting on {brandName}, you agree to be bound by all 22 Articles below, our Privacy Policy, and published platform rules. Escrow protects standard marketplace orders (48h digital / 168h physical), whereas Zero-Fee Direct Peer Trading is non-custodial. If you disagree, please stop using the service immediately.',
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
