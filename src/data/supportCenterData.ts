/**
 * Universal Mall — Global Support Center & FAQ Knowledge Base (5 Categories, 18 Practical Q&As)
 *
 * Strictly reflects live Universal Mall workflows & international commerce/privacy safeguards:
 * - Multi-industry shopping (Physical + Digital AUTO_VAULT + Licensed Digital Products & Utilities)
 * - Trust Score (70/75 initial, 5 tiers), Scam Risk (SAFE/CAUTION/HIGH/BLOCKED), 2-tier Voucher stacking
 * - 48h digital / 168h physical escrow, supported regional/international logistics partners,
 *   Verified Direct Seller Gateways (0% platform commission), Daily Billing (Trust >= 60)
 * - User AI API Keys (wcg_ai_usr_*), global data-subject rights, Notice-and-Action reporting,
 *   On-platform Live Support Chat & Hotline
 */

import { interpolateLegalTokens, type LegalBrandVars, type LegalLang } from './legalTypes';

export interface SupportFaqEntry {
  id: string;
  question: string;
  answer: string;
}

export interface SupportCategoryGroup {
  id: 'buyers' | 'sellers' | 'orders_disputes' | 'wallet_payments' | 'account_security';
  title: string;
  subtitle: string;
  items: SupportFaqEntry[];
}

export interface SupportQuickGuideStep {
  step: string;
  title: string;
  desc: string;
}

export interface SupportCenterBundle {
  categories: SupportCategoryGroup[];
  quickSteps: SupportQuickGuideStep[];
}

interface RawSupportCategorySpec {
  id: SupportCategoryGroup['id'];
  titleVi: string;
  titleEn: string;
  subtitleVi: string;
  subtitleEn: string;
  items: Array<{
    id: string;
    qVi: string;
    qEn: string;
    aVi: string;
    aEn: string;
  }>;
}

function makeBilingualCategory(spec: {
  id: SupportCategoryGroup['id'];
  title: string;
  subtitle: string;
  items: Array<{ id: string; q: string; a: string }>;
}): RawSupportCategorySpec {
  return {
    id: spec.id,
    titleVi: spec.title,
    titleEn: spec.title,
    subtitleVi: spec.subtitle,
    subtitleEn: spec.subtitle,
    items: spec.items.map((item) => ({
      id: item.id,
      qVi: item.q,
      qEn: item.q,
      aVi: item.a,
      aEn: item.a,
    })),
  };
}

const RAW_SUPPORT_CATEGORIES: RawSupportCategorySpec[] = [
  makeBilingualCategory({
    id: 'buyers',
    title: 'For Buyers',
    subtitle: 'Choosing verified shops, instant 0s Vault delivery, and 2-tier voucher stacking.',
    items: [
      {
        id: 'buyer-safe-shop',
        q: 'How do I verify a Seller’s trustworthiness before placing an order?',
        a: 'Every product and store page displays the Seller’s Trust Score (0-100), verified buyer reviews, live real stock count, and Scam Risk status. Prefer TRUSTED/DIAMOND stores and always review upfront pricing and warranty terms before checkout.',
      },
      {
        id: 'buyer-receive-code',
        q: 'Where do I receive purchased digital codes, license keys, or accounts?',
        a: 'For automated digital items (AUTO_VAULT), credentials decrypt via AES-256-GCM and appear instantly (0s) with zero shipping fee inside "My Orders / Order History" right after payment. For manual items, track progress and keep all chat and proof inside the on-platform Messaging Center.',
      },
      {
        id: 'buyer-voucher-stack',
        q: 'How does Voucher stacking work on {brandName}?',
        a: 'We support 2-tier voucher stacking: each order can combine up to one (1) Free-Shipping Voucher plus one (1) eligible Order Discount Voucher (Platform or Store Voucher) simultaneously, calculated independently without dropping below zero.',
      },
      {
        id: 'buyer-direct-vs-escrow',
        q: 'How does {coreUnitName} Wallet checkout differ from a Verified Direct Seller Gateway?',
        a: '{coreUnitName} Wallet checkouts route through platform escrow (48h digital / 168h physical protection). Verified Direct Seller Gateways settle directly to the Seller via supported payment gateways or instant bank/QR rails (0% platform commission), where the Seller handles direct refunds while the platform audits proof and enforces Trust penalties if violated.',
      },
    ],
  }),
  makeBilingualCategory({
    id: 'sellers',
    title: 'Sellers & Store Setup',
    subtitle: 'Opening your store, AUTO_VAULT uploads, 2-Layer AI Moderation, and growth tools.',
    items: [
      {
        id: 'seller-open-store',
        q: 'How do I open a store and publish my first product?',
        a: 'Click "Open a Store" (/seller), complete your verified storefront identity and contact profile, choose Physical or Digital product type, enter an accurate title, total upfront price, real stock, clear images, and warranty terms, then publish.',
      },
      {
        id: 'seller-ai-moderation',
        q: 'Why might a new listing be held for review under 2-Layer AI Moderation?',
        a: 'Every listing passes through our 2-Layer AI Moderation pipeline checking prohibited goods and safety rules (Article 09) as well as off-platform steering (phone numbers or external messaging apps). Keep copy accurate with real stock and no external payment links for fast approval; held listings receive a written Statement of Reasons and human-review appeal option.',
      },
      {
        id: 'seller-autovault-direct',
        q: 'How do I load AUTO_VAULT digital stock and enable a 0% Verified Direct Seller Gateway?',
        a: 'Inside Seller Portal (/seller), open Code Vault to upload digital items (automatically encrypted via AES-256-GCM and synced to real inventory). To accept 0% platform commission direct payments, configure your verified payment gateway or instant bank/QR webhook inside Seller Payment Settings.',
      },
      {
        id: 'seller-affiliate-vouchers',
        q: 'How do Inter-Shop Affiliate reselling and Store Vouchers work?',
        a: 'Inter-Shop Affiliate lets approved stores resell partner products with up to a 500% markup cap and automatic pause-on-loss protection. You can also create Store Vouchers inside Seller Portal to run transparent promotions.',
      },
    ],
  }),
  makeBilingualCategory({
    id: 'orders_disputes',
    title: 'Orders, Shipping & Disputes',
    subtitle: '48h/168h escrow, live shipment tracking with supported logistics partners, and dispute refund workflow.',
    items: [
      {
        id: 'order-escrow-window',
        q: 'When do the 48-hour and 168-hour escrow protection windows start?',
        a: 'For digital products, the 48-hour hold (configurable 24-72h by warranty) begins when credentials deliver to your Vault. For physical goods, the 168-hour (7-day) window starts once the carrier marks the parcel delivered. Seller payout stays locked throughout this window.',
      },
      {
        id: 'order-shipping-tracking',
        q: 'Where can I track physical shipments from supported logistics partners?',
        a: 'Open Orders in your Account dashboard to view tracking numbers and live transit milestones synced automatically via webhooks from our supported regional and international logistics partners.',
      },
      {
        id: 'order-video-proof',
        q: 'What evidence should I prepare if an order is defective or not as described?',
        a: 'Record continuous, unedited video: all 6 parcel sides, shipping label, and unboxing for physical orders; or full screen video from opening your Order History through first login/activation with system clock and error shown for digital items.',
      },
      {
        id: 'order-open-dispute',
        q: 'When should I open a dispute and how long does a refund take?',
        a: 'Open a dispute within the 48h/168h escrow window if undelivered, invalid, or unresolved in order chat. Escrow release freezes immediately for admin audit with a written Statement of Reasons; verified claims refund 100% back to your {coreUnitName} Wallet, with internal appeal and out-of-court dispute settlement available if contested.',
      },
    ],
  }),
  makeBilingualCategory({
    id: 'wallet_payments',
    title: '{coreUnitName} Wallet, Payments & Payouts',
    subtitle: 'Instant top-ups via supported payment rails, automated reconciliation, seller withdrawals, and Daily Billing.',
    items: [
      {
        id: 'wallet-topup',
        q: 'How long does an instant bank/QR or payment gateway {coreUnitName} Wallet top-up take to credit?',
        a: 'Reconciliation runs automatically 24/7 across supported payment gateways and instant bank/QR rails. Transfer the exact amount in supported settlement currencies with the exact payment reference shown on your Wallet deposit screen to credit within seconds (0-30s). If the reference was omitted, message Live Support with your receipt.',
      },
      {
        id: 'wallet-seller-payout',
        q: 'How do Seller withdrawals work and what is the security review threshold?',
        a: 'Once escrowed funds become available, Sellers request withdrawals to their verified payout account. Requests of 500 {coreUnitName} or more pass through administrative security and AML review before settlement.',
      },
      {
        id: 'wallet-daily-billing',
        q: 'What is required to use Recurring / Daily Postpaid Billing?',
        a: 'Postpaid Daily Billing (POSTPAID_DAILY) requires a minimum Buyer Trust Score of 60. Automated pre-expiry reminders fire via In-app alerts, on-platform Messaging Center, configured notification bots, and signed HMAC Webhooks so you can renew before suspension.',
      },
    ],
  }),
  makeBilingualCategory({
    id: 'account_security',
    title: 'Account, Privacy, Safety & AI API Keys',
    subtitle: 'Account hygiene, global data-subject rights, personal AI API keys (wcg_ai_usr_*), illegal content reporting, and appeals.',
    items: [
      {
        id: 'sec-keep-safe',
        q: 'How do I protect my account, exercise privacy rights, and avoid off-platform scams?',
        a: 'Use a unique strong password, secure your email, never share login tokens or OTPs, and reject any invitation to pay privately via external messaging apps for off-platform deals. To exercise global data-subject rights (access, rectification, machine-readable data export, erasure once orders and balances settle, opt-out, or GPC/DNT preferences), submit a verified request via Live Support Chat or our Privacy Contact for a response within 03 business days.',
      },
      {
        id: 'sec-ai-api-keys',
        q: 'What safety limits protect Personal AI API Keys (wcg_ai_usr_*)?',
        a: 'Personal AI keys disable wallet spend by default, store only SHA-256 hashes server-side, and cap access at 3 devices (configurable by the key owner) and 600 req/min. Enabling wallet scope requires an interactive authenticated web session and an explicit daily spend cap, and keys can be revoked in one click.',
      },
      {
        id: 'sec-scam-risk-appeal',
        q: 'How do I report illegal or abusive content or appeal a Scam Risk or moderation decision?',
        a: 'To submit a Notice-and-Action report for illegal goods, unsafe items, IP infringement, or abusive messages/reviews, or to appeal an inaccurate Scam Risk flag or automated moderation decision, open "Live Support Chat" below with the listing/chat ID and supporting proof. Impacted users receive a written Statement of Reasons, impartial human-reviewed appeal (cleared risk flags record EXPIRE and recalculate scores immediately), and access to independent out-of-court dispute settlement.',
      },
    ],
  }),
];

const RAW_QUICK_STEPS_EN: Array<{ step: string; title: string; desc: string }> = [
  {
    step: '01',
    title: 'Verify Shop & Live Inventory',
    desc: 'Check Seller Trust Score, Scam Risk badge, and verified buyer reviews before placing your order.',
  },
  {
    step: '02',
    title: 'Pay Safely via Protected Channels',
    desc: 'Use {coreUnitName} Wallet (48h digital / 168h physical escrow) or a Verified Direct Seller Gateway across supported payment rails (COD expanding for supported zones).',
  },
  {
    step: '03',
    title: 'Receive Instantly & Stay Protected',
    desc: 'Access 0s codes in your Vault or track shipments from supported logistics partners; keep all chat and disputes on-platform.',
  },
];

const RAW_QUICK_STEPS_VI: Array<{ step: string; title: string; desc: string }> = RAW_QUICK_STEPS_EN;

/**
 * Validates and converts an admin-configured YouTube URL into a privacy-enhanced
 * `https://www.youtube-nocookie.com/embed/<id>` URL. Returns empty string if invalid.
 */
export function toSafeYoutubeEmbedUrl(rawUrl?: string): string {
  const input = String(rawUrl || '').trim();
  if (!input) return '';
  try {
    const u = new URL(input);
    const host = u.hostname.toLowerCase();
    let videoId = '';
    if (host === 'youtu.be') {
      videoId = u.pathname.replace(/^\//, '').split('/')[0] || '';
    } else if (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'www.youtube-nocookie.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (u.pathname.startsWith('/embed/')) {
        videoId = u.pathname.slice('/embed/'.length).split('/')[0] || '';
      } else if (u.pathname.startsWith('/shorts/')) {
        videoId = u.pathname.slice('/shorts/'.length).split('/')[0] || '';
      } else {
        videoId = u.searchParams.get('v') || '';
      }
    }
    if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
    }
  } catch {
    return '';
  }
  return '';
}

export interface SupportCenterPackData {
  quickSteps?: Record<string, { title?: string; desc?: string }>;
  categories?: Record<string, { title?: string; subtitle?: string }>;
  faq?: Record<string, { q?: string; a?: string }>;
}

const RUNTIME_SUPPORT_PACKS: Record<string, SupportCenterPackData> = {};

export function registerSupportCenterPack(
  lang: string,
  pack: SupportCenterPackData | undefined | null
): void {
  if (!pack || typeof pack !== 'object') return;
  const clean = String(lang || 'en').trim().toLowerCase().split(/[-_]/)[0];
  if (!clean) return;
  RUNTIME_SUPPORT_PACKS[clean] = pack;
}

function loadSupportPackSyncInNode(lang: string): SupportCenterPackData | undefined {
  const clean = String(lang || 'en').trim().toLowerCase().split(/[-_]/)[0];
  if (RUNTIME_SUPPORT_PACKS[clean]) return RUNTIME_SUPPORT_PACKS[clean];
  const nodeProc = (globalThis as any).process;
  if (!nodeProc || !nodeProc.versions?.node || typeof nodeProc.getBuiltinModule !== 'function') {
    return undefined;
  }
  try {
    const nodeFs = nodeProc.getBuiltinModule('node:fs');
    const nodePath = nodeProc.getBuiltinModule('node:path');
    const nodeUrl = nodeProc.getBuiltinModule('node:url');
    if (!nodeFs || !nodePath || !nodeUrl) return undefined;
    const pPath = nodePath.resolve(
      nodePath.dirname(nodeUrl.fileURLToPath(import.meta.url)),
      '..',
      'locales',
      'packs',
      `storefront-${clean}.json`
    );
    if (nodeFs.existsSync(pPath)) {
      const parsed = JSON.parse(nodeFs.readFileSync(pPath, 'utf8'));
      if (parsed?.supportCenter && typeof parsed.supportCenter === 'object') {
        RUNTIME_SUPPORT_PACKS[clean] = parsed.supportCenter as SupportCenterPackData;
        return RUNTIME_SUPPORT_PACKS[clean];
      }
    }
  } catch {
    // Ignore non-Node / browser runtimes
  }
  return undefined;
}

export function buildSupportCenterBundle(
  lang: LegalLang | string,
  vars: LegalBrandVars
): SupportCenterBundle {
  const cleanLang = String(lang || 'en').trim().toLowerCase().split(/[-_]/)[0];
  const isEn = cleanLang === 'en';
  const pack = RUNTIME_SUPPORT_PACKS[cleanLang] || loadSupportPackSyncInNode(cleanLang);

  const categories: SupportCategoryGroup[] = RAW_SUPPORT_CATEGORIES.map((cat) => {
    const catPack = pack?.categories?.[cat.id];
    const titleRaw = catPack?.title || (isEn ? cat.titleEn : cat.titleVi);
    const subtitleRaw = catPack?.subtitle || (isEn ? cat.subtitleEn : cat.subtitleVi);
    return {
      id: cat.id,
      title: interpolateLegalTokens(titleRaw, vars),
      subtitle: interpolateLegalTokens(subtitleRaw, vars),
      items: cat.items.map((item) => {
        const faqPack = pack?.faq?.[item.id];
        const qRaw = faqPack?.q || (isEn ? item.qEn : item.qVi);
        const aRaw = faqPack?.a || (isEn ? item.aEn : item.aVi);
        return {
          id: item.id,
          question: interpolateLegalTokens(qRaw, vars),
          answer: interpolateLegalTokens(aRaw, vars),
        };
      }),
    };
  });

  const quickSteps = (isEn ? RAW_QUICK_STEPS_EN : RAW_QUICK_STEPS_VI).map((s) => {
    const stepPack = pack?.quickSteps?.[s.step];
    return {
      step: s.step,
      title: interpolateLegalTokens(stepPack?.title || s.title, vars),
      desc: interpolateLegalTokens(stepPack?.desc || s.desc, vars),
    };
  });

  return { categories, quickSteps };
}
