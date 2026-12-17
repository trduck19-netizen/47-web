/**
 * Backend-Only 6-Language Localization & Formatting Helper for Seller Telegram Bots (PLAN-07)
 *
 * CRITICAL (Audit Fix #5):
 * Dictionaries live strictly under `functions/locales/telegram-bot-*.json` (NEVER inside
 * `src/locales/packs/`) so Vite frontend chunks never bundle backend Telegram bot copy.
 */

import botVi from '../locales/telegram-bot-vi.json';
import botEn from '../locales/telegram-bot-en.json';
import botZh from '../locales/telegram-bot-zh.json';
import botTh from '../locales/telegram-bot-th.json';
import botLo from '../locales/telegram-bot-lo.json';
import botRu from '../locales/telegram-bot-ru.json';

export type SellerBotLang = 'vi' | 'en' | 'zh' | 'th' | 'lo' | 'ru';

export const SUPPORTED_SELLER_BOT_LANGS: readonly SellerBotLang[] = [
  'vi',
  'en',
  'zh',
  'th',
  'lo',
  'ru',
] as const;

export type SellerBotCheckoutMode = 'HYBRID_CHAT_FIRST' | 'CHAT_ONLY' | 'MINI_APP_ONLY';

export type BotProductCategoryMode =
  | 'AUTO_VAULT'
  | 'R2_FILE'
  | 'REMOTE_MCP'
  | 'MANUAL_SERVICE'
  | 'PHYSICAL';

export interface ParsedProductVariant {
  index: number;
  id: string;
  label: string;
  price_core: number;
  stock: number | null;
}

export interface ProductInChatEligibility {
  in_chat_eligible: boolean;
  effective_channel_mode: 'BOT_CHAT_DIRECT' | 'MINI_APP_REDIRECT' | 'HIDDEN';
  reason: string;
  supports_wizard: boolean;
  product_category_mode: BotProductCategoryMode;
}

const BOT_DICTS: Record<SellerBotLang, Record<string, string>> = {
  vi: botVi as Record<string, string>,
  en: botEn as Record<string, string>,
  zh: botZh as Record<string, string>,
  th: botTh as Record<string, string>,
  lo: botLo as Record<string, string>,
  ru: botRu as Record<string, string>,
};

const LANG_PREFIX_MAP: Record<string, SellerBotLang> = {
  vi: 'vi',
  en: 'en',
  zh: 'zh',
  th: 'th',
  lo: 'lo',
  ru: 'ru',
};

const LANG_SHORT_LABELS: Record<SellerBotLang, string> = {
  vi: 'VI',
  en: 'EN',
  zh: '中文',
  th: 'ไทย',
  lo: 'ລາວ',
  ru: 'RU',
};

export function normalizeSellerBotLangOrNull(raw: unknown): SellerBotLang | null {
  if (raw === null || raw === undefined) return null;
  const clean = String(raw).trim().toLowerCase();
  if (!clean) return null;
  const base = clean.split(/[-_]/)[0] || '';
  return LANG_PREFIX_MAP[base] || null;
}

export function normalizeSellerBotLang(raw: unknown, fallback: SellerBotLang = 'vi'): SellerBotLang {
  return normalizeSellerBotLangOrNull(raw) || fallback;
}

/**
 * Legacy D1 columns (`seller_telegram_bots.default_lang`, `seller_telegram_customers.preferred_lang`,
 * `seller_telegram_stock_watches.lang`) keep `CHECK (... IN ('vi', 'en'))`.
 * Always write this legacy projection alongside the 6-language `lang_code` column so D1 never throws SQLITE_CONSTRAINT.
 */
export function toLegacyBotLang(lang: SellerBotLang): 'vi' | 'en' {
  return lang === 'vi' ? 'vi' : 'en';
}

export function normalizeCheckoutMode(raw: unknown): SellerBotCheckoutMode {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'CHAT_ONLY') return 'CHAT_ONLY';
  if (upper === 'MINI_APP_ONLY') return 'MINI_APP_ONLY';
  return 'HYBRID_CHAT_FIRST';
}

/**
 * Resolve effective 6-language code for a Telegram customer:
 * 1. Explicit saved customer `lang_code` (or legacy `preferred_lang`)
 * 2. Auto-detected Telegram `from.language_code` (e.g. `zh-hans`, `th-TH`, `ru`, `lo`, `vi`, `en`)
 * 3. Bot configured default (`bot.lang_code || bot.default_lang`)
 * 4. Fallback `'vi'`
 */
export function resolveTelegramBotLang(
  customerLangCode: unknown,
  telegramFromLangCode: unknown,
  botDefaultLang: unknown
): SellerBotLang {
  return (
    normalizeSellerBotLangOrNull(customerLangCode) ||
    normalizeSellerBotLangOrNull(telegramFromLangCode) ||
    normalizeSellerBotLangOrNull(botDefaultLang) ||
    'vi'
  );
}

export function getBotLangShortLabel(lang: SellerBotLang): string {
  return LANG_SHORT_LABELS[lang] || 'EN';
}

export function tBot(
  lang: SellerBotLang,
  key: string,
  params?: Record<string, string | number>
): string {
  const safeLang = normalizeSellerBotLang(lang, 'en');
  const template =
    BOT_DICTS[safeLang]?.[key] ??
    BOT_DICTS.en?.[key] ??
    BOT_DICTS.vi?.[key] ??
    key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_match, token: string) => {
    const val = params[token];
    return val === undefined || val === null ? '' : String(val);
  });
}

export function buildLanguageMenuMarkup(lang: SellerBotLang): Record<string, any> {
  const mark = (code: SellerBotLang) => {
    const label = tBot(lang, `langName_${code}`);
    return code === lang ? `✓ ${label}` : label;
  };
  return {
    inline_keyboard: [
      [
        { text: mark('vi'), callback_data: 'l:set:vi' },
        { text: mark('en'), callback_data: 'l:set:en' },
        { text: mark('zh'), callback_data: 'l:set:zh' },
      ],
      [
        { text: mark('th'), callback_data: 'l:set:th' },
        { text: mark('lo'), callback_data: 'l:set:lo' },
        { text: mark('ru'), callback_data: 'l:set:ru' },
      ],
      [{ text: tBot(lang, 'btnHome'), callback_data: 'm:home' }],
    ],
  };
}

export function escapeBotHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatBotVnd(amount: number): string {
  return `${Math.round(Number(amount || 0)).toLocaleString('en-US')} VND`;
}

export function formatBotCore(amount: number): string {
  return `${Math.round(Number(amount || 0)).toLocaleString('en-US')} Core`;
}

export function formatMinorCurrencyAmount(minor: number, currency: string, exponent: number): string {
  const safeMinor = Math.max(0, Math.round(Number(minor || 0)));
  const cur = String(currency || 'VND').toUpperCase();
  if (exponent === 0) {
    return `${safeMinor.toLocaleString('en-US')} ${cur}`;
  }
  const major = safeMinor / Math.pow(10, exponent);
  return `${major.toLocaleString('en-US', { minimumFractionDigits: exponent, maximumFractionDigits: exponent })} ${cur}`;
}

export function buildLocalizedMiniAppUrl(
  origin: string,
  sellerSlug: string,
  lang: SellerBotLang = 'vi',
  productId?: string | null
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const safeLang = normalizeSellerBotLang(lang, 'vi');
  const query = new URLSearchParams({ src: 'tg_bot' });
  if (productId) query.set('product', String(productId));
  return `${cleanOrigin}/${safeLang}/gian-hang/${encodeURIComponent(sellerSlug)}?${query.toString()}`;
}

export function utf8ByteLength(input: string): number {
  return new TextEncoder().encode(input).byteLength;
}

export function assertSafeCallbackData(data: string): string {
  if (utf8ByteLength(data) > 64) {
    throw new Error(`Telegram callback_data exceeds 64-byte UTF-8 limit (${utf8ByteLength(data)}B): ${data.slice(0, 40)}`);
  }
  return data;
}

export function parseProductVariants(
  variantsJson: unknown,
  fallbackPriceCore: number
): ParsedProductVariant[] {
  if (!variantsJson) return [];
  let rawList: unknown = variantsJson;
  if (typeof variantsJson === 'string') {
    const trimmed = variantsJson.trim();
    if (!trimmed) return [];
    try {
      rawList = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const basePrice = Math.max(0, Math.round(Number(fallbackPriceCore || 0)));
  const out: ParsedProductVariant[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, any> | null;
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || item.name || item.title || `Option ${i + 1}`).trim().slice(0, 80);
    const id = String(item.id || `var_${i}`).trim().slice(0, 64);
    const rawPrice = item.price_core ?? item.price ?? item.priceCore;
    const parsedPrice = rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim() !== ''
      ? Math.round(Number(rawPrice))
      : basePrice;
    const priceCore = Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : basePrice;
    const rawStock = item.stock ?? item.stock_quantity;
    const stock =
      rawStock !== undefined && rawStock !== null && String(rawStock).trim() !== '' && Number.isFinite(Number(rawStock))
        ? Math.max(0, Math.floor(Number(rawStock)))
        : null;
    out.push({ index: out.length, id, label, price_core: priceCore, stock });
  }
  return out;
}

export function resolveProductCategoryMode(product: {
  product_type?: string | null;
  fulfillment_mode?: string | null;
}): BotProductCategoryMode {
  const pType = String(product.product_type || 'digital').toLowerCase().trim();
  if (pType === 'physical') return 'PHYSICAL';
  const fm = String(product.fulfillment_mode || 'AUTO_VAULT').toUpperCase().trim();
  if (fm === 'R2_FILE') return 'R2_FILE';
  if (fm === 'REMOTE_MCP') return 'REMOTE_MCP';
  if (fm === 'MANUAL' || fm === 'MANUAL_SERVICE') return 'MANUAL_SERVICE';
  return 'AUTO_VAULT';
}

/**
 * PLAN-07 eligibility resolver supporting traditional direct in-chat checkout for
 * AUTO_VAULT, R2_FILE, REMOTE_MCP, MANUAL_SERVICE, PHYSICAL, variants, buyer notes,
 * quantity 1..20, and shop vouchers (excluding HIDDEN, POSTPAID_DAILY, EXTERNAL_LINK, and is_affiliate).
 */
export function resolveBotInChatEligibility(
  product: {
    product_type?: string | null;
    fulfillment_mode?: string | null;
    billing_mode?: string | null;
    variants_json?: string | null;
    buyer_note_prompt?: string | null;
    is_affiliate?: number | boolean | null;
    bot_visible?: boolean | number | null;
    channel_mode?: string | null;
  },
  checkoutMode: SellerBotCheckoutMode = 'HYBRID_CHAT_FIRST'
): ProductInChatEligibility {
  const mode = normalizeCheckoutMode(checkoutMode);
  const categoryMode = resolveProductCategoryMode(product);
  const isHidden =
    product.bot_visible === false ||
    product.bot_visible === 0 ||
    String(product.channel_mode || '').toUpperCase() === 'HIDDEN';

  if (isHidden) {
    return {
      in_chat_eligible: false,
      effective_channel_mode: 'HIDDEN',
      reason: 'HIDDEN_BY_SELLER',
      supports_wizard: false,
      product_category_mode: categoryMode,
    };
  }

  const isAffiliate = Number(product.is_affiliate || 0) === 1;
  if (isAffiliate) {
    return {
      in_chat_eligible: false,
      effective_channel_mode: 'MINI_APP_REDIRECT',
      reason: 'AFFILIATE_PRODUCT',
      supports_wizard: false,
      product_category_mode: categoryMode,
    };
  }

  const fulfillment = String(product.fulfillment_mode || 'AUTO_VAULT').toUpperCase().trim();
  if (fulfillment === 'EXTERNAL_LINK') {
    return {
      in_chat_eligible: false,
      effective_channel_mode: 'MINI_APP_REDIRECT',
      reason: 'EXTERNAL_LINK_PRODUCT',
      supports_wizard: false,
      product_category_mode: categoryMode,
    };
  }

  const billing = String(product.billing_mode || 'ONE_TIME').toUpperCase().trim();
  if (billing !== 'ONE_TIME') {
    return {
      in_chat_eligible: false,
      effective_channel_mode: 'MINI_APP_REDIRECT',
      reason: 'SUBSCRIPTION_BILLING',
      supports_wizard: false,
      product_category_mode: categoryMode,
    };
  }

  if (mode === 'MINI_APP_ONLY') {
    return {
      in_chat_eligible: false,
      effective_channel_mode: 'MINI_APP_REDIRECT',
      reason: 'BOT_MINI_APP_ONLY_MODE',
      supports_wizard: false,
      product_category_mode: categoryMode,
    };
  }

  return {
    in_chat_eligible: true,
    effective_channel_mode: 'BOT_CHAT_DIRECT',
    reason: 'IN_CHAT_WIZARD_READY',
    supports_wizard: true,
    product_category_mode: categoryMode,
  };
}

/**
 * Splits long multi-code Telegram HTML deliveries into numbered `(part/total)` chunks,
 * guaranteeing every chunk stays strictly <= maxChars (default 3,500 chars < Telegram 4,096 limit).
 */
export function splitTelegramHtmlMessage(params: {
  header: string;
  lines: string[];
  footer?: string;
  partHeaderBuilder?: (part: number, total: number) => string;
  maxChars?: number;
}): string[] {
  const maxChars = Math.max(400, Math.min(3900, Math.floor(params.maxChars ?? 3500)));
  const header = String(params.header || '').trim();
  const footer = String(params.footer || '').trim();
  const safeLines = (params.lines || []).map((line) => String(line ?? ''));

  const singleBody = [header, safeLines.join('\n'), footer].filter(Boolean).join('\n\n');
  if (singleBody.length <= maxChars) {
    return [singleBody];
  }

  const reserveForWrapper = 180;
  const maxContentPerChunk = Math.max(200, maxChars - Math.max(header.length, 160) - footer.length - reserveForWrapper);
  const rawChunks: string[][] = [];
  let current: string[] = [];
  let currentLen = 0;

  for (const rawLine of safeLines) {
    // Guard against a single extremely long line exceeding maxContentPerChunk without slicing mid-HTML tag
    const lineParts: string[] = [];
    if (rawLine.length <= maxContentPerChunk) {
      lineParts.push(rawLine);
    } else {
      const codeWrapMatch = rawLine.match(/^([^<]*)<code>([\s\S]*)<\/code>([^<]*)$/);
      if (codeWrapMatch) {
        const prefix = codeWrapMatch[1] || '';
        const inner = codeWrapMatch[2] || '';
        const suffix = codeWrapMatch[3] || '';
        const tagOverhead = '<code></code>'.length + Math.max(prefix.length, suffix.length);
        const innerStep = Math.max(64, maxContentPerChunk - tagOverhead);
        for (let i = 0; i < inner.length; i += innerStep) {
          const piece = inner.slice(i, i + innerStep);
          const p = i === 0 ? prefix : '';
          const s = i + innerStep >= inner.length ? suffix : '';
          lineParts.push(`${p}<code>${piece}</code>${s}`);
        }
      } else {
        for (let i = 0; i < rawLine.length; i += maxContentPerChunk) {
          lineParts.push(rawLine.slice(i, i + maxContentPerChunk));
        }
      }
    }

    for (const part of lineParts) {
      const addLen = current.length === 0 ? part.length : part.length + 1;
      if (current.length > 0 && currentLen + addLen > maxContentPerChunk) {
        rawChunks.push(current);
        current = [part];
        currentLen = part.length;
      } else {
        current.push(part);
        currentLen += addLen;
      }
    }
  }
  if (current.length > 0) {
    rawChunks.push(current);
  }
  if (rawChunks.length === 0) {
    return [singleBody.slice(0, maxChars)];
  }

  const total = rawChunks.length;
  return rawChunks.map((chunkLines, idx) => {
    const partNo = idx + 1;
    const partBadge = `(${partNo}/${total})`;
    const partHeading = params.partHeaderBuilder
      ? params.partHeaderBuilder(partNo, total)
      : partNo === 1
        ? `${header}\n<i>${partBadge}</i>`
        : `<i>${partBadge}</i>`;
    const isLast = partNo === total;
    const pieces = [partHeading, chunkLines.join('\n')];
    if (isLast && footer) pieces.push(footer);
    const assembled = pieces.filter(Boolean).join('\n\n');
    if (assembled.length <= maxChars) return assembled;
    // Strip HTML tags only as last-resort truncation guard so Telegram HTML parser never receives an unclosed tag
    const stripped = assembled.replace(/<\/?[a-z][^>]*>/gi, '');
    return stripped.slice(0, maxChars - 3) + '...';
  });
}
