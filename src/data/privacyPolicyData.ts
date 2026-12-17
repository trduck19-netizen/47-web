/**
 * Universal Mall — Bilingual Privacy Policy & Data Security Dataset (9 Sections, VI & EN)
 *
 * Strictly aligned with Vietnamese law (Decree 13/2023/ND-CP, Personal Data Protection Law 2025)
 * and actual live Cloudflare Edge security architecture:
 * - Server-side one-way password hashing with Pepper (zero server pepper in client bundles)
 * - AES-256-GCM Web Crypto encryption for AUTO_VAULT digital codes & sensitive payloads
 * - SHA-256 + Pepper Salt one-way identifier hashing for Scam Risk screening
 * - SHA-256-only storage for User AI API keys (zero raw keys stored in D1)
 * - Cloudflare Turnstile bot protection, RBAC JWT auth, 72h breach notification, 3-business-day SLA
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

export const DEFAULT_PRIVACY_VERSION = 'v2.0';
export const DEFAULT_PRIVACY_EFFECTIVE_DATE = '2026-12-05';
export const DEFAULT_PRIVACY_UPDATED_VI = 'December 2026';
export const DEFAULT_PRIVACY_UPDATED_EN = 'December 2026';

const RAW_IMPORTANT_NOTES_EN: string[] = [
  '{brandName} strictly NEVER sells, rents, or trades your personal data to third parties for commercial gain.',
  'Passwords are one-way hashed server-side with Pepper; AUTO_VAULT codes use AES-256-GCM encryption; AI API keys store SHA-256 hashes only.',
  'Scam Risk screening processes payment/contact identifiers via one-way SHA-256 + Pepper Salt without exposing raw personal data.',
  'You retain full rights to access, correct, or request deletion of your account once all active orders, disputes, and wallet balances are settled.',
];

const RAW_IMPORTANT_NOTES_VI: string[] = RAW_IMPORTANT_NOTES_EN;

const RAW_PRIVACY_SPECS: RawLegalArticleSpec[] = [
  {
    index: 1,
    id: 'privacy-section-1',
    titleVi: 'Preamble & Personal Data Protection Commitment',
    titleEn: 'Preamble & Personal Data Protection Commitment',
    summaryVi: 'Privacy-first principles aligned with Decree 13/2023/ND-CP and Vietnam’s Personal Data Protection Law 2025.',
    summaryEn: 'Privacy-first principles aligned with Decree 13/2023/ND-CP and Vietnam’s Personal Data Protection Law 2025.',
    clausesVi: [
      'Privacy and personal data security are foundational to {brandName}. This Privacy Policy explains what data we collect, why we process it, the cryptographic controls protecting it on Cloudflare Edge, and your legal rights.',
      'All personal data processing on {brandName} complies strictly with Vietnam’s Decree 13/2023/ND-CP on Personal Data Protection, the Personal Data Protection Law 2025, and the 2018 Cybersecurity Law.',
      'By registering an account, opening a store, or transacting on {brandName}, you acknowledge and consent to the transparent processing practices detailed below.',
    ],
    clausesEn: [
      'Privacy and personal data security are foundational to {brandName}. This Privacy Policy explains what data we collect, why we process it, the cryptographic controls protecting it on Cloudflare Edge, and your legal rights.',
      'All personal data processing on {brandName} complies strictly with Vietnam’s Decree 13/2023/ND-CP on Personal Data Protection, the Personal Data Protection Law 2025, and the 2018 Cybersecurity Law.',
      'By registering an account, opening a store, or transacting on {brandName}, you acknowledge and consent to the transparent processing practices detailed below.',
    ],
  },
  {
    index: 2,
    id: 'privacy-section-2',
    titleVi: 'Categories of Information We Collect',
    titleEn: 'Categories of Information We Collect',
    summaryVi: 'Account profile, physical shipping details, payout/gateway info, transaction history, and security telemetry.',
    summaryEn: 'Account profile, physical shipping details, payout/gateway info, transaction history, and security telemetry.',
    clausesVi: [
      'Account Registration Data: Display name, username, email address, phone number, and password (immediately one-way hashed server-side; plaintext passwords are never stored).',
      'Physical Delivery Information: Recipient name, delivery phone number, and shipping address provided by Buyers when purchasing physical goods.',
      'Store, Payout & Gateway Information: Store profile, verified bank account details (account number, holder name, bank name) for withdrawals or Direct SePay/MoMo connections, plus identity verification documents where required for AML or high-value payout checks.',
      'Transaction & Communication Records: Order history, {coreUnitName} Wallet top-up/withdrawal logs, shipping tracking records, voucher usage, on-platform Messaging Center threads, dispute evidence, and legal acceptance logs.',
      'Technical & Security Telemetry: Connecting IP address, browser/OS metadata, access timestamps, Cloudflare Turnstile anti-bot verification tokens, and security audit logs used to prevent unauthorized access and DDoS attacks.',
    ],
    clausesEn: [
      'Account Registration Data: Display name, username, email address, phone number, and password (immediately one-way hashed server-side; plaintext passwords are never stored).',
      'Physical Delivery Information: Recipient name, delivery phone number, and shipping address provided by Buyers when purchasing physical goods.',
      'Store, Payout & Gateway Information: Store profile, verified bank account details (account number, holder name, bank name) for withdrawals or Direct SePay/MoMo connections, plus identity verification documents where required for AML or high-value payout checks.',
      'Transaction & Communication Records: Order history, {coreUnitName} Wallet top-up/withdrawal logs, shipping tracking records, voucher usage, on-platform Messaging Center threads, dispute evidence, and legal acceptance logs.',
      'Technical & Security Telemetry: Connecting IP address, browser/OS metadata, access timestamps, Cloudflare Turnstile anti-bot verification tokens, and security audit logs used to prevent unauthorized access and DDoS attacks.',
    ],
  },
  {
    index: 3,
    id: 'privacy-section-3',
    titleVi: 'Purposes of Data Processing',
    titleEn: 'Purposes of Data Processing',
    summaryVi: 'Order fulfillment, 48h/168h escrow, 0s delivery, courier logistics, Trust/Scam Risk protection, and customer support.',
    summaryEn: 'Order fulfillment, 48h/168h escrow, 0s delivery, courier logistics, Trust/Scam Risk protection, and customer support.',
    clausesVi: [
      'Core Service Delivery: Account authentication, 3-phase atomic {coreUnitName} Wallet checkouts, multi-tier escrow holds (48h digital / 168h physical), 0s automated code delivery, and physical shipment dispatch.',
      'Financial Reconciliation & Payouts: Automated webhook reconciliation for VietQR/SePay top-ups and Direct Seller Gateways; verification and settlement of bank payouts.',
      'Anti-Fraud & Risk Management: Computing Trust Scores, running Scam Risk identifier screening, detecting promo abuse or wash-trading, and preventing account takeovers.',
      'Dispute Arbitration & Support: Providing objective audit trails for warranty claims, buyer/seller disputes, and 24/7 customer support.',
      'Transactional Alerts & Platform Reliability: Sending balance/order notifications, Daily Billing expiry reminders, and diagnosing bugs to maintain edge performance.',
    ],
    clausesEn: [
      'Core Service Delivery: Account authentication, 3-phase atomic {coreUnitName} Wallet checkouts, multi-tier escrow holds (48h digital / 168h physical), 0s automated code delivery, and physical shipment dispatch.',
      'Financial Reconciliation & Payouts: Automated webhook reconciliation for VietQR/SePay top-ups and Direct Seller Gateways; verification and settlement of bank payouts.',
      'Anti-Fraud & Risk Management: Computing Trust Scores, running Scam Risk identifier screening, detecting promo abuse or wash-trading, and preventing account takeovers.',
      'Dispute Arbitration & Support: Providing objective audit trails for warranty claims, buyer/seller disputes, and 24/7 customer support.',
      'Transactional Alerts & Platform Reliability: Sending balance/order notifications, Daily Billing expiry reminders, and diagnosing bugs to maintain edge performance.',
    ],
  },
  {
    index: 4,
    id: 'privacy-section-4',
    highlightTagVi: 'AES-256-GCM & Zero Raw Keys',
    highlightTagEn: 'AES-256-GCM & Zero Raw Keys',
    titleVi: 'Cryptographic Standards & Cloudflare Edge Security',
    titleEn: 'Cryptographic Standards & Cloudflare Edge Security',
    summaryVi: 'Server-side peppered password hashing, AES-256-GCM vaults, SHA-256+Pepper scam screening, and hash-only API keys.',
    summaryEn: 'Server-side peppered password hashing, AES-256-GCM vaults, SHA-256+Pepper scam screening, and hash-only API keys.',
    clausesVi: [
      'End-to-End Transport Security: 100% of traffic between user browsers and {brandName} is protected via HTTPS/TLS with Cloudflare Edge WAF and anti-DDoS mitigation.',
      'Server-Side Password Hardening: User passwords are one-way hashed exclusively at the server Edge Worker layer using an isolated server Pepper secret that is never embedded in frontend bundles.',
      'AUTO_VAULT Cryptographic Storage: Digital codes, license keys, and sensitive fulfillment payloads are encrypted with AES-256-GCM (Web Crypto API) under strict fail-closed key checks; only the legitimate purchasing Buyer can decrypt their assigned items.',
      'Privacy-Preserving Scam Risk Screening: Risk identifiers (bank accounts, phones, social links, domains) are normalized and one-way hashed with SHA-256 + Pepper Salt prior to lookup—raw third-party PII is never publicly exposed.',
      'Zero Raw API Keys & Least-Privilege RBAC: User AI API keys (wcg_ai_usr_*) and administrative keys are stored strictly as SHA-256 hashes in D1 (raw keys are never persisted). Internal access relies on signed role-based JWT tokens with full audit trails in security_logs.',
    ],
    clausesEn: [
      'End-to-End Transport Security: 100% of traffic between user browsers and {brandName} is protected via HTTPS/TLS with Cloudflare Edge WAF and anti-DDoS mitigation.',
      'Server-Side Password Hardening: User passwords are one-way hashed exclusively at the server Edge Worker layer using an isolated server Pepper secret that is never embedded in frontend bundles.',
      'AUTO_VAULT Cryptographic Storage: Digital codes, license keys, and sensitive fulfillment payloads are encrypted with AES-256-GCM (Web Crypto API) under strict fail-closed key checks; only the legitimate purchasing Buyer can decrypt their assigned items.',
      'Privacy-Preserving Scam Risk Screening: Risk identifiers (bank accounts, phones, social links, domains) are normalized and one-way hashed with SHA-256 + Pepper Salt prior to lookup—raw third-party PII is never publicly exposed.',
      'Zero Raw API Keys & Least-Privilege RBAC: User AI API keys (wcg_ai_usr_*) and administrative keys are stored strictly as SHA-256 hashes in D1 (raw keys are never persisted). Internal access relies on signed role-based JWT tokens with full audit trails in security_logs.',
    ],
  },
  {
    index: 5,
    id: 'privacy-section-5',
    titleVi: 'Controlled Sharing & Disclosure of Information',
    titleEn: 'Controlled Sharing & Disclosure of Information',
    summaryVi: 'Never sold; minimal necessary sharing only with physical couriers, payment reconcilers, and lawful authorities.',
    summaryEn: 'Never sold; minimal necessary sharing only with physical couriers, payment reconcilers, and lawful authorities.',
    clausesVi: [
      '{brandName} NEVER sells, rents, trades, or transfers your personal data to data brokers or third-party advertisers.',
      'Minimal Transactional Visibility: Buyers see only a Seller’s store name, Trust tier, and public support channels; national IDs, private addresses, and personal payout accounts remain strictly shielded.',
      'Logistics & Payment Partners: For physical deliveries, only mandatory shipping fields (recipient name, phone, address) are shared with your chosen carrier (GHTK, GHN, Viettel Post). Payment gateways (VietQR/SePay/MoMo) receive only minimal settlement metadata under confidentiality obligations.',
      'Lawful Disclosure: Information is disclosed to competent Vietnamese authorities only upon valid legal order, or where strictly necessary to prevent serious fraud, cybercrime, or unlawful harm.',
    ],
    clausesEn: [
      '{brandName} NEVER sells, rents, trades, or transfers your personal data to data brokers or third-party advertisers.',
      'Minimal Transactional Visibility: Buyers see only a Seller’s store name, Trust tier, and public support channels; national IDs, private addresses, and personal payout accounts remain strictly shielded.',
      'Logistics & Payment Partners: For physical deliveries, only mandatory shipping fields (recipient name, phone, address) are shared with your chosen carrier (GHTK, GHN, Viettel Post). Payment gateways (VietQR/SePay/MoMo) receive only minimal settlement metadata under confidentiality obligations.',
      'Lawful Disclosure: Information is disclosed to competent Vietnamese authorities only upon valid legal order, or where strictly necessary to prevent serious fraud, cybercrime, or unlawful harm.',
    ],
  },
  {
    index: 6,
    id: 'privacy-section-6',
    titleVi: 'Data Retention & Security Breach Notification',
    titleEn: 'Data Retention & Security Breach Notification',
    summaryVi: 'Retained while active plus statutory reconciliation minimums; 72-hour breach notice under Decree 13/2023.',
    summaryEn: 'Retained while active plus statutory reconciliation minimums; 72-hour breach notice under Decree 13/2023.',
    clausesVi: [
      'Account and profile data are retained while your account remains active so you retain uninterrupted access to orders, warranties, and your Code Vault.',
      'Following an approved account closure or deletion request, minimal financial transaction ledgers, tax reconciliation records, and dispute archives may remain isolated for the statutory retention periods required under e-commerce, tax, and AML laws.',
      'Breach Response: In the event of a serious personal data incident, {brandName} will immediately contain and remediate the issue and notify competent regulators and affected users within 72 hours per Decree 13/2023/ND-CP.',
    ],
    clausesEn: [
      'Account and profile data are retained while your account remains active so you retain uninterrupted access to orders, warranties, and your Code Vault.',
      'Following an approved account closure or deletion request, minimal financial transaction ledgers, tax reconciliation records, and dispute archives may remain isolated for the statutory retention periods required under e-commerce, tax, and AML laws.',
      'Breach Response: In the event of a serious personal data incident, {brandName} will immediately contain and remediate the issue and notify competent regulators and affected users within 72 hours per Decree 13/2023/ND-CP.',
    ],
  },
  {
    index: 7,
    id: 'privacy-section-7',
    titleVi: 'Your Rights Regarding Personal Data',
    titleEn: 'Your Rights Regarding Personal Data',
    summaryVi: 'Rights to access, update profile, request deletion after settlement, opt out of marketing, and appeal risk flags.',
    summaryEn: 'Rights to access, update profile, request deletion after settlement, opt out of marketing, and appeal risk flags.',
    clausesVi: [
      'Right to Access & Transparency: You may view your profile, order history, wallet ledger, and active AI API keys at any time inside your Account dashboard.',
      'Right to Rectification: You may update your display name, contact info, shipping addresses, or password directly in Account Settings.',
      'Right to Account Closure & Deletion: You may request account closure and deletion of non-statutory personal data. Requests are approved once there are no active/escrowed orders, open disputes, unpaid debts, or unsettled {coreUnitName} Wallet balances.',
      'Right to Opt Out & Object: You may opt out of promotional emails/alerts at any time and request review or correction of any inaccurate risk record.',
    ],
    clausesEn: [
      'Right to Access & Transparency: You may view your profile, order history, wallet ledger, and active AI API keys at any time inside your Account dashboard.',
      'Right to Rectification: You may update your display name, contact info, shipping addresses, or password directly in Account Settings.',
      'Right to Account Closure & Deletion: You may request account closure and deletion of non-statutory personal data. Requests are approved once there are no active/escrowed orders, open disputes, unpaid debts, or unsettled {coreUnitName} Wallet balances.',
      'Right to Opt Out & Object: You may opt out of promotional emails/alerts at any time and request review or correction of any inaccurate risk record.',
    ],
  },
  {
    index: 8,
    id: 'privacy-section-8',
    titleVi: 'Cookies, LocalStorage & Bot Protection',
    titleEn: 'Cookies, LocalStorage & Bot Protection',
    summaryVi: 'Session persistence, VI/EN language preference, Light/Dark theme, shopping cart state, and Cloudflare Turnstile.',
    summaryEn: 'Session persistence, VI/EN language preference, Light/Dark theme, shopping cart state, and Cloudflare Turnstile.',
    clausesVi: [
      '{brandName} uses essential Cookies and browser storage (LocalStorage/SessionStorage) to keep your login session active, remember your VI/EN language and Light/Dark theme preferences, preserve your cart, and track legal acknowledgments.',
      'Sensitive authentication forms (Login, Registration) integrate Cloudflare Turnstile to stop automated bots without invasive ad-tracking.',
      'You may clear or disable cookies/storage in your browser settings, though disabling essential storage may impair sign-in, cart persistence, or checkout reliability.',
    ],
    clausesEn: [
      '{brandName} uses essential Cookies and browser storage (LocalStorage/SessionStorage) to keep your login session active, remember your VI/EN language and Light/Dark theme preferences, preserve your cart, and track legal acknowledgments.',
      'Sensitive authentication forms (Login, Registration) integrate Cloudflare Turnstile to stop automated bots without invasive ad-tracking.',
      'You may clear or disable cookies/storage in your browser settings, though disabling essential storage may impair sign-in, cart persistence, or checkout reliability.',
    ],
  },
  {
    index: 9,
    id: 'privacy-section-9',
    titleVi: 'Policy Amendments & Data Protection Contact',
    titleEn: 'Policy Amendments & Data Protection Contact',
    summaryVi: 'Advance notice of material updates and guaranteed 3-business-day SLA on privacy inquiries.',
    summaryEn: 'Advance notice of material updates and guaranteed 3-business-day SLA on privacy inquiries.',
    clausesVi: [
      '{brandName} may revise this Privacy Policy to reflect legal updates or security enhancements. Material changes will be published with an updated version and effective date at the top of this page or via platform alerts.',
      'For privacy inquiries, data-subject requests, vulnerability disclosures, or account deletion requests, please contact us via the Support Center (/en/ho-tro), on-platform Live Support Chat, Hotline {hotline}, or the operator email listed below.',
      'Our Data Security team commits to responding to verified requests within 03 business days of receiving account ownership confirmation.',
    ],
    clausesEn: [
      '{brandName} may revise this Privacy Policy to reflect legal updates or security enhancements. Material changes will be published with an updated version and effective date at the top of this page or via platform alerts.',
      'For privacy inquiries, data-subject requests, vulnerability disclosures, or account deletion requests, please contact us via the Support Center (/en/ho-tro), on-platform Live Support Chat, Hotline {hotline}, or the operator email listed below.',
      'Our Data Security team commits to responding to verified requests within 03 business days of receiving account ownership confirmation.',
    ],
  },
];

const RAW_PRIVACY_FAQS: RawLegalFaqSpec[] = [
  {
    id: 'privacy-faq-1',
    qVi: 'How are my password and Code Vault items stored securely?',
    qEn: 'How are my password and Code Vault items stored securely?',
    aVi: 'Passwords are one-way hashed server-side with a secret Pepper so even administrators cannot read them. Digital codes inside AUTO_VAULT are encrypted using AES-256-GCM on Cloudflare Edge.',
    aEn: 'Passwords are one-way hashed server-side with a secret Pepper so even administrators cannot read them. Digital codes inside AUTO_VAULT are encrypted using AES-256-GCM on Cloudflare Edge.',
  },
  {
    id: 'privacy-faq-2',
    qVi: 'Does the platform share my phone number or address with third parties?',
    qEn: 'Does the platform share my phone number or address with third parties?',
    aVi: 'We never sell or share your info with advertisers. Only when you order physical goods are essential delivery details passed to your selected carrier (GHTK, GHN, Viettel Post) to fulfill shipment.',
    aEn: 'We never sell or share your info with advertisers. Only when you order physical goods are essential delivery details passed to your selected carrier (GHTK, GHN, Viettel Post) to fulfill shipment.',
  },
  {
    id: 'privacy-faq-3',
    qVi: 'What are the prerequisites to request account closure and data deletion?',
    qEn: 'What are the prerequisites to request account closure and data deletion?',
    aVi: 'All active or escrowed orders and open disputes must be resolved, and your {coreUnitName} Wallet balance must be settled. Once cleared, contact Live Support Chat for processing within 03 business days.',
    aEn: 'All active or escrowed orders and open disputes must be resolved, and your {coreUnitName} Wallet balance must be settled. Once cleared, contact Live Support Chat for processing within 03 business days.',
  },
  {
    id: 'privacy-faq-4',
    qVi: 'Are personal AI API keys (wcg_ai_usr_*) stored in plaintext on the server?',
    qEn: 'Are personal AI API keys (wcg_ai_usr_*) stored in plaintext on the server?',
    aVi: 'No. At creation, the raw key is displayed once on your screen; our database stores only its SHA-256 hash and masked prefix under our strict Zero Raw Secret architecture.',
    aEn: 'No. At creation, the raw key is displayed once on your screen; our database stores only its SHA-256 hash and masked prefix under our strict Zero Raw Secret architecture.',
  },
];

export function buildPrivacyPolicyDocument(
  lang: LegalLang,
  vars: LegalBrandVars,
  cms?: LegalCmsOverride | null
): LegalDocumentBundle {
  const isEn = lang === 'en';
  const version = (cms?.version || DEFAULT_PRIVACY_VERSION).trim();
  const effectiveDate = (cms?.effectiveDate || DEFAULT_PRIVACY_EFFECTIVE_DATE).trim();
  const lastUpdatedLabel = isEn
    ? (cms?.lastUpdatedLabelEn || DEFAULT_PRIVACY_UPDATED_EN).trim()
    : (cms?.lastUpdatedLabelVi || DEFAULT_PRIVACY_UPDATED_VI).trim();

  const pageTitle = isEn
    ? 'Privacy Policy & Data Security'
    : (cms?.title && cms.title.trim()) || 'Privacy Policy & Data Security';

  const intro = interpolateLegalTokens(
    'How {brandName} collects, encrypts, protects, and governs your personal data across physical e-commerce, AUTO_VAULT digital delivery, and Cloudflare Edge infrastructure.',
    vars
  );

  const quickSummaryTitle = 'Quick Summary';
  const quickSummaryText = interpolateLegalTokens(
    '{brandName} protects your data under Decree 13/2023/ND-CP and the Personal Data Protection Law 2025. We never sell personal data, encrypt vaults with AES-256-GCM, hash passwords/API keys/Scam Risk one-way, and respond to privacy requests within 3 business days.',
    vars
  );

  const importantNotes = (isEn ? RAW_IMPORTANT_NOTES_EN : RAW_IMPORTANT_NOTES_VI).map((n) =>
    interpolateLegalTokens(n, vars)
  );

  const articles: LegalArticle[] = RAW_PRIVACY_SPECS.map((spec) => {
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

  const faqs: LegalFaqItem[] = RAW_PRIVACY_FAQS.map((item) => ({
    id: item.id,
    question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
    answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
  }));

  const fallbackCmsAddendum =
    !cms?.customAddendumVi && !isEn && cms?.content && cms.content.trim().length > 20
      ? cms.content.trim()
      : '';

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
      : (cms?.customAddendumVi || fallbackCmsAddendum).trim(),
  };
}

export function buildPrivacyPolicyOfflineHtml(
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars
): string {
  return buildLegalOfflineHtml(lang, doc, vars, '/bao-mat');
}
