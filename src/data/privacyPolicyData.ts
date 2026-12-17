/**
 * Universal Mall — Global Privacy Policy & Data Security Dataset (9 Sections, VI & EN)
 *
 * Aligned with international privacy-by-design, electronic-privacy, consumer-privacy,
 * and digital-platform transparency principles on live Cloudflare Edge security architecture:
 * - Server-side one-way PBKDF2 password hashing with isolated Pepper (zero server pepper in client bundles)
 * - AES-256-GCM Web Crypto encryption for AUTO_VAULT digital codes & sensitive payloads
 * - SHA-256 + Pepper Salt one-way identifier hashing for Scam Risk screening
 * - SHA-256-only storage for User AI API keys (wcg_ai_usr_*, zero raw keys stored in D1)
 * - Lawful processing bases, automated-decision human review, cross-border safeguards,
 *   72h breach notification, GPC/DNT respect, minor privacy protection & 3-business-day SLA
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

export const DEFAULT_PRIVACY_VERSION = 'v3.0';
export const DEFAULT_PRIVACY_EFFECTIVE_DATE = '2026-12-17';
export const DEFAULT_PRIVACY_UPDATED_VI = 'December 2026';
export const DEFAULT_PRIVACY_UPDATED_EN = 'December 2026';

function makeBilingualSection(spec: {
  index: number;
  id: string;
  highlightTag?: string;
  title: string;
  summary: string;
  clauses: string[];
}): RawLegalArticleSpec {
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

function makeBilingualFaq(id: string, question: string, answer: string): RawLegalFaqSpec {
  return {
    id,
    qVi: question,
    qEn: question,
    aVi: answer,
    aEn: answer,
  };
}

const RAW_IMPORTANT_NOTES_EN: string[] = [
  '{brandName} strictly NEVER sells, rents, trades, or shares your personal data for cross-context behavioral advertising or third-party data brokerage.',
  'Passwords are one-way hashed server-side with PBKDF2 and Pepper; AUTO_VAULT codes use AES-256-GCM encryption; User AI API keys (wcg_ai_usr_*) store SHA-256 hashes only.',
  'Scam Risk screening processes payment and contact identifiers via one-way SHA-256 + Pepper Salt without exposing raw third-party personal data, backed by human-review appeal rights.',
  'You retain comprehensive global data-subject rights—including access, rectification, erasure, restriction, data portability, opt-out, consent withdrawal, human review of automated decisions, non-discrimination, and supervisory complaint—backed by a 3-business-day response commitment.',
];

const RAW_IMPORTANT_NOTES_VI: string[] = RAW_IMPORTANT_NOTES_EN;

const RAW_PRIVACY_SPECS: RawLegalArticleSpec[] = [
  makeBilingualSection({
    index: 1,
    id: 'privacy-section-1',
    title: 'Preamble, Privacy-by-Design & Global Scope',
    summary: 'Privacy-by-design commitments governing marketplace commerce, AUTO_VAULT digital delivery, social/messaging features, and AI APIs.',
    clauses: [
      'Privacy and personal data protection are foundational to {brandName}. Built on privacy-by-design and data-minimization engineering principles, this Privacy Policy explains what personal data we collect, our lawful bases and purposes for processing it, the cryptographic controls protecting it on Cloudflare Edge, and your comprehensive global privacy rights.',
      'All personal data processing on {brandName} adheres to stringent international data protection, electronic-privacy, and digital-platform transparency standards—upholding lawfulness, fairness, transparency, purpose limitation, data minimization, accuracy, storage limitation, integrity, confidentiality, and accountability worldwide.',
      'This Policy applies to all Buyers, Sellers, visitors, Messaging Center and community participants, and API integrators using our storefront, Seller Center, digital code vault, messaging tools, and User AI API Keys across web and mobile surfaces.',
    ],
  }),
  makeBilingualSection({
    index: 2,
    id: 'privacy-section-2',
    title: 'Categories of Data Collected & Lawful Bases for Processing',
    summary: 'Account, fulfillment, payout, communication, and security telemetry processed strictly under documented lawful bases.',
    clauses: [
      'Account, Identity & Seller Verification Data: Display name, username, email address, phone number, and password (immediately one-way hashed server-side; plaintext passwords are never stored), together with commercial Seller identity, contact traceability, and AML verification records where required by law or high-value payout thresholds.',
      'Order, Fulfillment, Payout & Communication Records: Recipient shipping details for physical orders, verified payout account details for withdrawals or Verified Direct Seller Gateways, {coreUnitName} Wallet ledgers, voucher usage, on-platform Messaging Center threads, verified reviews, dispute evidence, and legal acceptance records.',
      'Technical, Device & Security Telemetry: Connecting IP address, browser/OS metadata, access timestamps, API key X-Device-Id bindings, Cloudflare Turnstile privacy-preserving bot tokens, and immutable security_logs audit events used to prevent unauthorized access and DDoS attacks.',
      'Lawful Bases for Processing: Every processing activity relies strictly on at least one valid lawful basis: (a) Contractual Necessity (executing orders, 48h/168h escrow holds, AUTO_VAULT delivery, physical shipping, and payouts); (b) Explicit Consent (optional communications, non-essential preferences, or voluntary integrations, freely withdrawable at any time); (c) Legal Obligation (tax/accounting ledgers, AML/CTF screening, sanctions compliance, and valid legal orders); and (d) Legitimate Interests (platform security, fraud prevention, Trust Score integrity, and dispute auditing, carefully balanced against user privacy rights).',
    ],
  }),
  makeBilingualSection({
    index: 3,
    id: 'privacy-section-3',
    title: 'Purposes of Processing, Automated Decision-Making & AI/Ranking Transparency',
    summary: 'Core commerce operations, automated risk/moderation explanation, right to human review, and zero cross-site ad profiling.',
    clauses: [
      'Core Commerce & Financial Operations: Authenticating accounts, executing 3-phase atomic {coreUnitName} Wallet checkouts, administering multi-tier escrow holds (48h digital / 168h physical), delivering 0s AUTO_VAULT items, dispatching physical parcels via supported regional and international logistics partners, reconciling supported payment gateways, instant bank/QR rails, and Verified Direct Seller Gateways, and settling withdrawals.',
      'Platform Safety, Trust & Support: Computing behavioral Trust Scores (0-100), operating one-way Scam Risk screening, running 2-Layer AI Moderation on listings and reported user-generated content, providing audited Messaging Center records for dispute mediation, and sending essential transactional or Daily Billing alerts.',
      'Automated Decision-Making & Right to Human Review: Where automated systems—such as 2-Layer AI Moderation, Trust Score adjustments, or Scam Risk screening—affect listing visibility, freeze a batch, or restrict account capabilities, {brandName} provides a clear written Statement of Reasons explaining the relevant criteria and guarantees your right to contest the decision and obtain meaningful human review.',
      'Zero Cross-Site Behavioral Ad Profiling: {brandName} does not build covert cross-site behavioral advertising profiles, never uses sensitive personal data for targeted advertising, and clearly labels any sponsored marketplace placements separately from organic relevance ranking.',
    ],
  }),
  makeBilingualSection({
    index: 4,
    id: 'privacy-section-4',
    highlightTag: 'AES-256-GCM & Zero Raw Keys',
    title: 'Cryptographic Standards & Cloudflare Edge Security',
    summary: 'HTTPS/TLS, server-side peppered PBKDF2 password hashing, AES-256-GCM vaults, SHA-256+Pepper scam screening, and hash-only API keys.',
    clauses: [
      'End-to-End Transport Security: 100% of traffic between user devices and {brandName} is encrypted in transit via HTTPS/TLS, protected by Cloudflare Edge WAF and automated anti-DDoS mitigation.',
      'Server-Side Password Hardening: User passwords are one-way hashed exclusively at the server Edge Worker layer using PBKDF2 (100,000 iterations with random salt) combined with an isolated server-side Pepper secret that is never embedded in client bundles; password resets immediately revoke active login sessions.',
      'AUTO_VAULT Cryptographic Storage: Digital codes, license keys, and sensitive fulfillment payloads are encrypted at rest with AES-256-GCM (Web Crypto API) under strict fail-closed key validation so only the legitimate purchasing Buyer can decrypt assigned items.',
      'Privacy-Preserving Scam Risk Screening: Risk identifiers (payment accounts, phone numbers, social media profiles, domains, email addresses) are normalized and one-way hashed using SHA-256 + Pepper Salt prior to lookup—raw third-party personal data is never publicly exposed.',
      'Zero Raw API Keys & Least-Privilege RBAC: User AI API keys (wcg_ai_usr_*, capped at 600 req/min and bounded concurrent devices) and administrative keys are stored strictly as SHA-256 hashes in D1 (raw keys are never persisted). Internal operational access enforces signed role-based JWT tokens, purpose-separated secrets, and immutable security_logs audit trails.',
    ],
  }),
  makeBilingualSection({
    index: 5,
    id: 'privacy-section-5',
    title: 'Controlled Sharing, Sub-Processors & International Cross-Border Data Transfers',
    summary: 'Zero data sale or behavioral ad sharing, minimal sub-processor DPAs, and international cross-border transfer safeguards.',
    clauses: [
      'Strict Ban on Data Sale & Cross-Context Ad Sharing: {brandName} NEVER sells, rents, trades, or shares your personal data with data brokers or third parties for cross-context behavioral advertising.',
      'Minimal Transactional Visibility: Buyers see only a Seller’s public store profile, verified trader/Trust tier, and on-platform support channels; government IDs, private residential addresses, and personal payout credentials remain strictly shielded.',
      'Logistics, Payment & Technical Sub-Processors: For physical deliveries, only mandatory shipping fields (recipient name, contact phone, delivery address) are shared with supported regional and international logistics partners. Supported payment gateways, instant bank/QR rails, Verified Direct Seller Gateways, and cloud edge providers receive only minimal settlement or operational metadata under binding data protection agreements imposing strict confidentiality and purpose limitation.',
      'International Cross-Border Data Transfers & Lawful Disclosure: Because {brandName} operates on global Cloudflare Edge infrastructure serving users worldwide, personal data may be processed across international borders strictly under appropriate transfer safeguards—including standard contractual data-protection safeguards, strong encryption in transit and at rest, and strict access minimization. Disclosure to competent public authorities occurs solely upon valid, legally binding process or where strictly necessary to prevent imminent fraud, cybercrime, or serious unlawful harm.',
    ],
  }),
  makeBilingualSection({
    index: 6,
    id: 'privacy-section-6',
    title: 'Data Retention, Minimization & 72-Hour Security Incident Notification',
    summary: 'Purpose-limited retention, isolated statutory financial/AML archives, and prompt 72-hour breach containment and notification.',
    clauses: [
      'Purpose-Limited Retention & Minimization: Account, order, Code Vault, and Messaging Center records are retained only for as long as necessary to provide active services, preserve buyer warranty and code access, and fulfill contractual obligations. Security and API call audit logs retain operational telemetry for bounded security windows (at least 30 days) and are purged or anonymized once no longer required.',
      'Isolated Statutory Financial & AML Archives: Following an approved account closure or erasure request, non-essential profile data is deleted or irreversibly anonymized, while minimal financial transaction ledgers, tax reconciliation records, and dispute or AML compliance archives remain strictly access-isolated solely for mandatory statutory retention periods before secure destruction.',
      '72-Hour Security Incident Containment & Notification: In the event of a personal data security breach likely to pose a risk to user rights and freedoms, {brandName} immediately executes containment and forensic remediation and notifies competent privacy supervisory authorities and affected users without undue delay—and within 72 hours of becoming aware of the incident—detailing affected data categories, remediation actions taken, and practical user protection steps.',
    ],
  }),
  makeBilingualSection({
    index: 7,
    id: 'privacy-section-7',
    title: 'Comprehensive Global Data Subject Rights',
    summary: 'Access, rectification, erasure, restriction, portability, opt-out, consent withdrawal, human review, non-discrimination, and complaint rights.',
    clauses: [
      'Rights to Access, Rectification & Machine-Readable Data Portability: You may access your profile, order history, wallet ledger, and active AI API keys at any time inside your Account dashboard; rectify inaccurate or incomplete details in Account Settings; and request a portable export of personal data you provided in a structured, commonly used, machine-readable format (such as JSON or CSV).',
      'Rights to Erasure ("Right to Be Forgotten") & Restriction of Processing: You may request account closure and erasure of non-statutory personal data once all active or escrowed orders, open disputes, unpaid balances, and {coreUnitName} Wallet settlements are finalized. You may also request temporary restriction of processing while accuracy, objection, or legal claims are under review.',
      'Rights to Object, Opt Out of Marketing/Sale/Sharing & Withdraw Consent: You may opt out of promotional messages at any time, object to processing based on legitimate interests, exercise opt-out rights regarding any sale or cross-context behavioral sharing of personal data (already prohibited across {brandName}), and withdraw consent at any time without affecting the lawfulness of prior processing.',
      'Human Review of Automated Decisions, Non-Discrimination & Supervisory Complaint: You have the right to request meaningful human review of automated risk, moderation, or eligibility decisions; {brandName} strictly guarantees non-discrimination (never denying core service, altering prices, or degrading service quality because you exercised any privacy right); and you retain the full right to lodge a complaint with a competent data protection supervisory authority in your jurisdiction.',
    ],
  }),
  makeBilingualSection({
    index: 8,
    id: 'privacy-section-8',
    title: 'Cookies, Browser Storage, Consent Signals & Minor Privacy Protection',
    summary: 'Essential vs optional storage, granular controls, GPC/DNT signal respect, Cloudflare Turnstile, and strict minor privacy protection.',
    clauses: [
      'Essential vs. Optional Storage & Granular Controls: {brandName} uses strictly necessary cookies and browser storage (LocalStorage/SessionStorage) to maintain authenticated sessions, preserve language and Light/Dark theme choices, keep shopping cart state, and record legal acknowledgments. Any non-essential or optional storage requires transparent user choice and can be managed or cleared at any time in your browser or preference settings without locking core browsing.',
      'Global Privacy Control (GPC) & Do-Not-Track (DNT) Signals: {brandName} recognizes and honors browser-level opt-out preference signals, including Global Privacy Control (GPC) and Do-Not-Track (DNT), treating them as valid opt-out elections against optional analytics or marketing profiling.',
      'Privacy-Preserving Bot Defense: Sensitive authentication and anti-abuse endpoints integrate Cloudflare Turnstile to prevent automated bot attacks without deploying cross-site advertising cookies or invasive behavioral tracking.',
      'Strict Minor & Child Privacy Protection: {brandName} does not knowingly collect personal data from children below the applicable age of digital consent without verifiable parental or legal guardian consent, strictly prohibits knowingly profiling minors or serving behavioral advertising to them, and will promptly erase a minor’s personal data upon verified parent or guardian request.',
    ],
  }),
  makeBilingualSection({
    index: 9,
    id: 'privacy-section-9',
    title: 'Policy Amendments & Data Protection Contact Point',
    summary: 'Advance notice of material policy changes, dedicated Privacy Contact Point, and guaranteed 3-business-day SLA.',
    clauses: [
      'Advance Notice of Material Changes: {brandName} may revise this Privacy Policy to reflect regulatory developments, new platform capabilities, or security upgrades. Material changes will be published with an updated version and effective date and announced in advance via platform notices or email before taking effect.',
      'Data Protection & Privacy Contact Point: To exercise any data-subject right, request a machine-readable data export, submit an account erasure request, report a privacy concern or security vulnerability, or contact our Data Protection point of contact, reach us via the Support Center (/en/ho-tro), on-platform Live Support Chat, official Hotline {hotline}, or the Privacy/Legal Email listed in the operator block below.',
      '3-Business-Day Verified Response SLA: Our Data Protection and Security team commits to acknowledging and responding substantively to verified privacy requests within 03 business days of confirming account ownership, and completing complex requests within applicable statutory timeframes.',
    ],
  }),
];

const RAW_PRIVACY_FAQS: RawLegalFaqSpec[] = [
  makeBilingualFaq(
    'privacy-faq-1',
    'How are my password and Code Vault items stored securely?',
    'Passwords are one-way hashed server-side using PBKDF2 with an isolated secret Pepper so even administrators cannot read them. Digital codes and license keys inside AUTO_VAULT are encrypted at rest with AES-256-GCM on Cloudflare Edge.'
  ),
  makeBilingualFaq(
    'privacy-faq-2',
    'Does the platform sell or share my phone number or address with third parties?',
    'We never sell, rent, or share your personal data for cross-context behavioral advertising. Only when you order physical goods are essential shipping fields passed to supported regional and international logistics partners under binding data protection agreements solely to deliver your parcel.'
  ),
  makeBilingualFaq(
    'privacy-faq-3',
    'How do I export my data or request account erasure and deletion?',
    'You can request a machine-readable export, rectification, restriction, or account erasure via Live Support Chat or our Privacy Contact. For full account closure and deletion, all active/escrowed orders and open disputes must be resolved and your {coreUnitName} Wallet balance settled; verified requests receive a response within 03 business days.'
  ),
  makeBilingualFaq(
    'privacy-faq-4',
    'Are personal AI API keys (wcg_ai_usr_*) stored in plaintext on the server?',
    'No. At creation, the raw key is displayed once on your screen; our database stores only its SHA-256 hash and masked prefix under our strict Zero Raw Secret architecture.'
  ),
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
    'How {brandName} collects, encrypts, protects, and governs your personal data across global physical e-commerce, AUTO_VAULT digital delivery, Messaging Center, AI APIs, and Cloudflare Edge infrastructure.',
    vars
  );

  const quickSummaryTitle = 'Quick Summary';
  const quickSummaryText = interpolateLegalTokens(
    '{brandName} applies privacy-by-design and rigorous international data protection standards. We never sell or share personal data for cross-site behavioral advertising, encrypt vaults with AES-256-GCM, hash passwords/API keys/Scam Risk one-way with PBKDF2 and SHA-256, honor GPC/DNT signals and global data-subject rights, notify of material breaches within 72 hours, and respond to verified privacy requests within 3 business days.',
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
