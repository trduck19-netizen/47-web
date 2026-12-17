/**
 * Universal Mall — Bilingual Support Center & FAQ Knowledge Base (5 Categories, 18 Practical Q&As)
 *
 * Strictly reflects live Universal Mall workflows:
 * - Multi-industry shopping (Physical + Digital AUTO_VAULT + Licensed Games/Utilities)
 * - Trust Score (70/75 initial), Scam Risk (SAFE/CAUTION/HIGH/BLOCKED), 2-tier Shopee Vouchers
 * - 48h digital / 168h physical escrow, GHTK/GHN/Viettel Post, Direct SePay/MoMo 0%, Daily Billing
 * - User AI API Keys (wcg_ai_usr_*), On-platform Live Support Chat & Hotline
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

const RAW_SUPPORT_CATEGORIES: RawSupportCategorySpec[] = [
  {
    id: 'buyers',
    titleVi: 'For Buyers',
    titleEn: 'For Buyers',
    subtitleVi: 'Choosing verified shops, instant 0s Vault delivery, and 2-tier voucher stacking.',
    subtitleEn: 'Choosing verified shops, instant 0s Vault delivery, and 2-tier voucher stacking.',
    items: [
      {
        id: 'buyer-safe-shop',
        qVi: 'How do I verify a Seller’s trustworthiness before placing an order?',
        qEn: 'How do I verify a Seller’s trustworthiness before placing an order?',
        aVi: 'Every product and store page displays the Seller’s Trust Score (0–100), verified buyer reviews, live stock count, and Scam Risk status. Prefer TRUSTED/DIAMOND stores and always review warranty terms before checkout.',
        aEn: 'Every product and store page displays the Seller’s Trust Score (0–100), verified buyer reviews, live stock count, and Scam Risk status. Prefer TRUSTED/DIAMOND stores and always review warranty terms before checkout.',
      },
      {
        id: 'buyer-receive-code',
        qVi: 'Where do I receive purchased digital codes, license keys, or accounts?',
        qEn: 'Where do I receive purchased digital codes, license keys, or accounts?',
        aVi: 'For automated digital items (AUTO_VAULT), credentials decrypt and appear instantly (0s) inside "My Code Vault / Orders" right after payment. For manual items, track progress and keep all chat/proof inside the on-platform Messaging Center.',
        aEn: 'For automated digital items (AUTO_VAULT), credentials decrypt and appear instantly (0s) inside "My Code Vault / Orders" right after payment. For manual items, track progress and keep all chat/proof inside the on-platform Messaging Center.',
      },
      {
        id: 'buyer-voucher-stack',
        qVi: 'How does Voucher stacking work on {brandName}?',
        qEn: 'How does Voucher stacking work on {brandName}?',
        aVi: 'We follow Shopee-style 2-tier stacking: each order can combine up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher (Platform or Store Voucher) simultaneously.',
        aEn: 'We follow Shopee-style 2-tier stacking: each order can combine up to 01 Freeship Voucher plus 01 eligible Order Discount Voucher (Platform or Store Voucher) simultaneously.',
      },
      {
        id: 'buyer-direct-vs-escrow',
        qVi: 'How does {coreUnitName} Wallet checkout differ from a Seller’s Direct SePay / MoMo?',
        qEn: 'How does {coreUnitName} Wallet checkout differ from a Seller’s Direct SePay / MoMo?',
        aVi: '{coreUnitName} Wallet checkouts route through platform escrow (48h digital / 168h physical protection). Direct SePay/MoMo settles directly to the Seller (0% platform commission), where the Seller handles direct refunds while the platform audits proof and enforces Trust penalties if violated.',
        aEn: '{coreUnitName} Wallet checkouts route through platform escrow (48h digital / 168h physical protection). Direct SePay/MoMo settles directly to the Seller (0% platform commission), where the Seller handles direct refunds while the platform audits proof and enforces Trust penalties if violated.',
      },
    ],
  },
  {
    id: 'sellers',
    titleVi: 'Sellers & Store Setup',
    titleEn: 'Sellers & Store Setup',
    subtitleVi: 'Opening your store, AUTO_VAULT uploads, 2-layer AI moderation, and growth tools.',
    subtitleEn: 'Opening your store, AUTO_VAULT uploads, 2-layer AI moderation, and growth tools.',
    items: [
      {
        id: 'seller-open-store',
        qVi: 'How do I open a store and publish my first product?',
        qEn: 'How do I open a store and publish my first product?',
        aVi: 'Click "Open a Store" (/en/seller), complete your storefront profile, choose Physical or Digital product type, fill in an honest title, price, real stock, clear images, and warranty terms, then publish.',
        aEn: 'Click "Open a Store" (/en/seller), complete your storefront profile, choose Physical or Digital product type, fill in an honest title, price, real stock, clear images, and warranty terms, then publish.',
      },
      {
        id: 'seller-ai-moderation',
        qVi: 'Why might a new listing be held for review under 2-Layer AI Moderation?',
        qEn: 'Why might a new listing be held for review under 2-Layer AI Moderation?',
        aVi: 'Every listing passes through our 2-layer AI filter checking banned goods (Article 09) and off-platform contact steering (phone/Zalo/Telegram). Keep copy accurate with real stock and no external payment links for fast approval.',
        aEn: 'Every listing passes through our 2-layer AI filter checking banned goods (Article 09) and off-platform contact steering (phone/Zalo/Telegram). Keep copy accurate with real stock and no external payment links for fast approval.',
      },
      {
        id: 'seller-autovault-direct',
        qVi: 'How do I load AUTO_VAULT digital stock and enable 0% Direct SePay / MoMo?',
        qEn: 'How do I load AUTO_VAULT digital stock and enable 0% Direct SePay / MoMo?',
        aVi: 'Inside Seller Portal (/en/seller), open Code Vault to upload digital lines (automatically encrypted via AES-256-GCM and synced to real inventory). To accept 0% commission direct payments, configure your verified SePay or MoMo webhook inside Seller Payment Settings.',
        aEn: 'Inside Seller Portal (/en/seller), open Code Vault to upload digital lines (automatically encrypted via AES-256-GCM and synced to real inventory). To accept 0% commission direct payments, configure your verified SePay or MoMo webhook inside Seller Payment Settings.',
      },
      {
        id: 'seller-affiliate-vouchers',
        qVi: 'How do Inter-Shop Affiliate reselling and Store Vouchers work?',
        qEn: 'How do Inter-Shop Affiliate reselling and Store Vouchers work?',
        aVi: 'Inter-Shop Affiliate lets approved stores resell partner products with up to a 500% markup cap and automatic pause-on-loss protection. You can also create Store Vouchers inside Seller Portal to boost conversions.',
        aEn: 'Inter-Shop Affiliate lets approved stores resell partner products with up to a 500% markup cap and automatic pause-on-loss protection. You can also create Store Vouchers inside Seller Portal to boost conversions.',
      },
    ],
  },
  {
    id: 'orders_disputes',
    titleVi: 'Orders, Shipping & Disputes',
    titleEn: 'Orders, Shipping & Disputes',
    subtitleVi: '48h/168h escrow, GHTK/GHN/Viettel Post tracking, and dispute refund workflow.',
    subtitleEn: '48h/168h escrow, GHTK/GHN/Viettel Post tracking, and dispute refund workflow.',
    items: [
      {
        id: 'order-escrow-window',
        qVi: 'When do the 48-hour and 168-hour escrow protection windows start?',
        qEn: 'When do the 48-hour and 168-hour escrow protection windows start?',
        aVi: 'For digital products, the 48-hour hold begins when credentials deliver to your Vault. For physical goods, the 168-hour (7-day) window starts once the courier marks the parcel delivered. Seller payout stays locked throughout this window.',
        aEn: 'For digital products, the 48-hour hold begins when credentials deliver to your Vault. For physical goods, the 168-hour (7-day) window starts once the courier marks the parcel delivered. Seller payout stays locked throughout this window.',
      },
      {
        id: 'order-shipping-tracking',
        qVi: 'Where can I track GHTK, GHN, or Viettel Post shipments for physical orders?',
        qEn: 'Where can I track GHTK, GHN, or Viettel Post shipments for physical orders?',
        aVi: 'Open Orders in your Account dashboard to view tracking numbers and live carrier milestones synced automatically from GHTK, GHN, and Viettel Post webhooks.',
        aEn: 'Open Orders in your Account dashboard to view tracking numbers and live carrier milestones synced automatically from GHTK, GHN, and Viettel Post webhooks.',
      },
      {
        id: 'order-video-proof',
        qVi: 'What evidence should I prepare if an order is defective or not as described?',
        qEn: 'What evidence should I prepare if an order is defective or not as described?',
        aVi: 'Record continuous, unedited video: all 6 parcel sides, shipping label, and unboxing for physical orders; or full screen video from opening your Code Vault through first login/activation with system clock and error shown for digital items.',
        aEn: 'Record continuous, unedited video: all 6 parcel sides, shipping label, and unboxing for physical orders; or full screen video from opening your Code Vault through first login/activation with system clock and error shown for digital items.',
      },
      {
        id: 'order-open-dispute',
        qVi: 'When should I open a dispute and how long does a refund take?',
        qEn: 'When should I open a dispute and how long does a refund take?',
        aVi: 'Open a dispute within the 48h/168h escrow window if undelivered, invalid, or unresolved in order chat. Escrow release freezes immediately for admin audit; verified claims refund 100% back to your {coreUnitName} Wallet.',
        aEn: 'Open a dispute within the 48h/168h escrow window if undelivered, invalid, or unresolved in order chat. Escrow release freezes immediately for admin audit; verified claims refund 100% back to your {coreUnitName} Wallet.',
      },
    ],
  },
  {
    id: 'wallet_payments',
    titleVi: '{coreUnitName} Wallet, Payments & Payouts',
    titleEn: '{coreUnitName} Wallet, Payments & Payouts',
    subtitleVi: 'Instant 0s VietQR top-ups, automated reconciliation, seller withdrawals, and Daily Billing.',
    subtitleEn: 'Instant 0s VietQR top-ups, automated reconciliation, seller withdrawals, and Daily Billing.',
    items: [
      {
        id: 'wallet-topup',
        qVi: 'How long does a VietQR / SePay {coreUnitName} Wallet top-up take to credit?',
        qEn: 'How long does a VietQR / SePay {coreUnitName} Wallet top-up take to credit?',
        aVi: 'Reconciliation runs automatically 24/7. Transfer the exact amount with the exact memo shown on your Wallet QR code to credit within seconds (0–30s). If the transfer memo was omitted, message Live Support with your receipt.',
        aEn: 'Reconciliation runs automatically 24/7. Transfer the exact amount with the exact memo shown on your Wallet QR code to credit within seconds (0–30s). If the transfer memo was omitted, message Live Support with your receipt.',
      },
      {
        id: 'wallet-seller-payout',
        qVi: 'How do Seller bank withdrawals work and what is the security review threshold?',
        qEn: 'How do Seller bank withdrawals work and what is the security review threshold?',
        aVi: 'Once escrowed funds become available, Sellers request withdrawals to their verified bank account. Requests of 500 {coreUnitName} or more pass through administrative security review before bank settlement.',
        aEn: 'Once escrowed funds become available, Sellers request withdrawals to their verified bank account. Requests of 500 {coreUnitName} or more pass through administrative security review before bank settlement.',
      },
      {
        id: 'wallet-daily-billing',
        qVi: 'What is required to use Recurring / Daily Postpaid Billing?',
        qEn: 'What is required to use Recurring / Daily Postpaid Billing?',
        aVi: 'Postpaid Daily Billing (POSTPAID_DAILY) requires a minimum Buyer Trust Score of 60. Automated pre-expiry reminders fire via In-app alerts, Chat, and Telegram so you can renew before suspension.',
        aEn: 'Postpaid Daily Billing (POSTPAID_DAILY) requires a minimum Buyer Trust Score of 60. Automated pre-expiry reminders fire via In-app alerts, Chat, and Telegram so you can renew before suspension.',
      },
    ],
  },
  {
    id: 'account_security',
    titleVi: 'Account, Security & AI API Keys',
    titleEn: 'Account, Security & AI API Keys',
    subtitleVi: 'Account hygiene, personal AI API keys (wcg_ai_usr_*), and Scam Risk appeals.',
    subtitleEn: 'Account hygiene, personal AI API keys (wcg_ai_usr_*), and Scam Risk appeals.',
    items: [
      {
        id: 'sec-keep-safe',
        qVi: 'How do I protect my account and avoid off-platform scams?',
        qEn: 'How do I protect my account and avoid off-platform scams?',
        aVi: 'Use a unique strong password, secure your email, never share login tokens or OTPs, and reject any invitation to pay privately via Zalo/Telegram for discounted off-platform deals.',
        aEn: 'Use a unique strong password, secure your email, never share login tokens or OTPs, and reject any invitation to pay privately via Zalo/Telegram for discounted off-platform deals.',
      },
      {
        id: 'sec-ai-api-keys',
        qVi: 'What safety limits protect Personal AI API Keys (wcg_ai_usr_*)?',
        qEn: 'What safety limits protect Personal AI API Keys (wcg_ai_usr_*)?',
        aVi: 'Personal AI keys disable wallet spend by default, store only SHA-256 hashes server-side, and cap access at 3 devices and 600 req/min. Enabling wallet scope requires an explicit daily spend cap and can be revoked in one click.',
        aEn: 'Personal AI keys disable wallet spend by default, store only SHA-256 hashes server-side, and cap access at 3 devices and 600 req/min. Enabling wallet scope requires an explicit daily spend cap and can be revoked in one click.',
      },
      {
        id: 'sec-scam-risk-appeal',
        qVi: 'What should I do if my store or account receives an inaccurate Scam Risk flag?',
        qEn: 'What should I do if my store or account receives an inaccurate Scam Risk flag?',
        aVi: 'Open "Live Support Chat" below and submit proof of legitimate ownership/resolution. Administrators will audit and clear/expire the report (EXPIRE) with a full audit log, immediately recalculating your shop risk score.',
        aEn: 'Open "Live Support Chat" below and submit proof of legitimate ownership/resolution. Administrators will audit and clear/expire the report (EXPIRE) with a full audit log, immediately recalculating your shop risk score.',
      },
    ],
  },
];

const RAW_QUICK_STEPS_EN: Array<{ step: string; title: string; desc: string }> = [
  {
    step: '01',
    title: 'Verify Shop & Live Inventory',
    desc: 'Check Seller Trust Score, Scam Risk badge, and real buyer reviews before placing your order.',
  },
  {
    step: '02',
    title: 'Pay Safely via Protected Channels',
    desc: 'Use {coreUnitName} Wallet (48h digital / 168h physical escrow) or Direct SePay / MoMo (COD coming soon).',
  },
  {
    step: '03',
    title: 'Receive Instantly & Stay Protected',
    desc: 'Access 0s codes in your Vault or track courier parcels; keep all chat and disputes on-platform.',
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

export function buildSupportCenterBundle(
  lang: LegalLang,
  vars: LegalBrandVars
): SupportCenterBundle {
  const isEn = lang === 'en';
  const categories: SupportCategoryGroup[] = RAW_SUPPORT_CATEGORIES.map((cat) => ({
    id: cat.id,
    title: interpolateLegalTokens(isEn ? cat.titleEn : cat.titleVi, vars),
    subtitle: interpolateLegalTokens(isEn ? cat.subtitleEn : cat.subtitleVi, vars),
    items: cat.items.map((item) => ({
      id: item.id,
      question: interpolateLegalTokens(isEn ? item.qEn : item.qVi, vars),
      answer: interpolateLegalTokens(isEn ? item.aEn : item.aVi, vars),
    })),
  }));

  const quickSteps = (isEn ? RAW_QUICK_STEPS_EN : RAW_QUICK_STEPS_VI).map((s) => ({
    step: s.step,
    title: interpolateLegalTokens(s.title, vars),
    desc: interpolateLegalTokens(s.desc, vars),
  }));

  return { categories, quickSteps };
}
