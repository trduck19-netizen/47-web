import {
  DIGITAL_CATEGORY_BY_SLUG,
  resolveCanonicalDigitalCategory,
} from './digitalCategories';

export interface SellerIndustryOption {
  id: string;
  labelVi: string;
  labelEn: string;
  icon: string;
  defaultProductType: 'physical' | 'digital';
  suggestedSpecsVi: Array<{ label: string; placeholder: string }>;
  suggestedSpecsEn: Array<{ label: string; placeholder: string }>;
}

export const SELLER_INDUSTRY_OPTIONS: readonly SellerIndustryOption[] = [
  {
    id: 'software-keys',
    labelVi: 'Software & License Keys',
    labelEn: 'Software & License Keys',
    icon: '🔑',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Delivery Format', placeholder: 'e.g. Instant 0s License Key / Account' },
      { label: 'License Scope', placeholder: 'e.g. Single Device / Personal Upgrade' },
      { label: 'Supported Platforms', placeholder: 'e.g. Windows, macOS, iOS, Android' },
      { label: 'Code Warranty', placeholder: 'e.g. 1-for-1 replacement on invalid key' },
    ],
    suggestedSpecsEn: [
      { label: 'Delivery Format', placeholder: 'e.g. Instant 0s License Key / Account' },
      { label: 'License Scope', placeholder: 'e.g. Single Device / Personal Upgrade' },
      { label: 'Supported Platforms', placeholder: 'e.g. Windows, macOS, iOS, Android' },
      { label: 'Code Warranty', placeholder: 'e.g. 1-for-1 replacement on invalid key' },
    ],
  },
  {
    id: 'ai-tools',
    labelVi: 'AI Accounts & Pro Tools',
    labelEn: 'AI Accounts & Pro Tools',
    icon: '✨',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Activation Method', placeholder: 'e.g. Email upgrade / Seat invite / Account' },
      { label: 'Subscription Term', placeholder: 'e.g. 1 Month / 12 Months / Lifetime' },
      { label: 'Supported Platforms', placeholder: 'e.g. Web, Windows, macOS, iOS, Android' },
      { label: 'Warranty', placeholder: 'e.g. Full subscription period warranty' },
    ],
    suggestedSpecsEn: [
      { label: 'Activation Method', placeholder: 'e.g. Email upgrade / Seat invite / Account' },
      { label: 'Subscription Term', placeholder: 'e.g. 1 Month / 12 Months / Lifetime' },
      { label: 'Supported Platforms', placeholder: 'e.g. Web, Windows, macOS, iOS, Android' },
      { label: 'Warranty', placeholder: 'e.g. Full subscription period warranty' },
    ],
  },
  {
    id: 'agent-resources',
    labelVi: 'API, Proxy & Agent Resources',
    labelEn: 'API, Proxy & Agent Resources',
    icon: '🤖',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Resource Type', placeholder: 'e.g. API Credits / Proxy / Compute / Sandbox Token' },
      { label: 'Protocol', placeholder: 'e.g. HTTP API / MCP / Bearer Token' },
      { label: 'Quota / TTL', placeholder: 'e.g. Hourly Lease / Per-call / 1M tokens' },
      { label: 'Provisioning', placeholder: 'e.g. Instant Auto Vault / Webhook / Remote MCP' },
    ],
    suggestedSpecsEn: [
      { label: 'Resource Type', placeholder: 'e.g. API Credits / Proxy / Compute / Sandbox Token' },
      { label: 'Protocol', placeholder: 'e.g. HTTP API / MCP / Bearer Token' },
      { label: 'Quota / TTL', placeholder: 'e.g. Hourly Lease / Per-call / 1M tokens' },
      { label: 'Provisioning', placeholder: 'e.g. Instant Auto Vault / Webhook / Remote MCP' },
    ],
  },
  {
    id: 'code-templates',
    labelVi: 'Source Code, Bots & Scripts',
    labelEn: 'Source Code, Bots & Scripts',
    icon: '💻',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Tech Stack', placeholder: 'e.g. TypeScript, Python, Next.js, Workers' },
      { label: 'Delivery Package', placeholder: 'e.g. ZIP bundle / Repo access / Setup docs' },
      { label: 'License Scope', placeholder: 'e.g. Single Commercial / Unlimited' },
      { label: 'Setup Support', placeholder: 'e.g. Includes README + 7-day support' },
    ],
    suggestedSpecsEn: [
      { label: 'Tech Stack', placeholder: 'e.g. TypeScript, Python, Next.js, Workers' },
      { label: 'Delivery Package', placeholder: 'e.g. ZIP bundle / Repo access / Setup docs' },
      { label: 'License Scope', placeholder: 'e.g. Single Commercial / Unlimited' },
      { label: 'Setup Support', placeholder: 'e.g. Includes README + 7-day support' },
    ],
  },
  {
    id: 'work-templates',
    labelVi: 'Notion, Excel & Work Templates',
    labelEn: 'Notion, Excel & Work Templates',
    icon: '📊',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Compatible Tools', placeholder: 'e.g. Notion, Excel, Google Sheets, PowerPoint' },
      { label: 'File Format', placeholder: 'e.g. Notion Duplicate Link / .xlsx / .pptx' },
      { label: 'Updates', placeholder: 'e.g. Free lifetime updates' },
    ],
    suggestedSpecsEn: [
      { label: 'Compatible Tools', placeholder: 'e.g. Notion, Excel, Google Sheets, PowerPoint' },
      { label: 'File Format', placeholder: 'e.g. Notion Duplicate Link / .xlsx / .pptx' },
      { label: 'Updates', placeholder: 'e.g. Free lifetime updates' },
    ],
  },
  {
    id: 'design-media',
    labelVi: 'Design, Graphics & Media',
    labelEn: 'Design, Graphics & Media',
    icon: '🎨',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Asset Format', placeholder: 'e.g. Figma, PSD, AI, LUT, OTF/TTF, MP3/WAV' },
      { label: 'Quality', placeholder: 'e.g. Vector / 4K / Lossless' },
      { label: 'Commercial Rights', placeholder: 'e.g. Personal & client commercial use' },
    ],
    suggestedSpecsEn: [
      { label: 'Asset Format', placeholder: 'e.g. Figma, PSD, AI, LUT, OTF/TTF, MP3/WAV' },
      { label: 'Quality', placeholder: 'e.g. Vector / 4K / Lossless' },
      { label: 'Commercial Rights', placeholder: 'e.g. Personal & client commercial use' },
    ],
  },
  {
    id: 'ebooks-courses',
    labelVi: 'Courses, Ebooks & Guides',
    labelEn: 'Courses, Ebooks & Guides',
    icon: '📚',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Format', placeholder: 'e.g. HD Video + PDF / EPUB Ebook + Workbook' },
      { label: 'Content Language', placeholder: 'e.g. English / Multilingual' },
      { label: 'Access Duration', placeholder: 'e.g. Lifetime access + updates' },
    ],
    suggestedSpecsEn: [
      { label: 'Format', placeholder: 'e.g. HD Video + PDF / EPUB Ebook + Workbook' },
      { label: 'Content Language', placeholder: 'e.g. English / Multilingual' },
      { label: 'Access Duration', placeholder: 'e.g. Lifetime access + updates' },
    ],
  },
  {
    id: 'vouchers-cards',
    labelVi: 'Vouchers, Top-Up & Giftcodes',
    labelEn: 'Vouchers, Top-Up & Giftcodes',
    icon: '🎟️',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Issuer', placeholder: 'e.g. Steam / Apple / Grab / Garena' },
      { label: 'Redemption Region', placeholder: 'e.g. Global / Regional' },
      { label: 'Validity', placeholder: 'e.g. 6 months from delivery' },
    ],
    suggestedSpecsEn: [
      { label: 'Issuer', placeholder: 'e.g. Steam / Apple / Grab / Garena' },
      { label: 'Redemption Region', placeholder: 'e.g. Global / Regional' },
      { label: 'Validity', placeholder: 'e.g. 6 months from delivery' },
    ],
  },
  {
    id: 'tickets-vip',
    labelVi: 'Event Tickets, VIP & Entertainment',
    labelEn: 'Event Tickets, VIP & Entertainment',
    icon: '👑',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Pass / Tier Type', placeholder: 'e.g. Streaming VIP / Music / QR Event Ticket' },
      { label: 'Region', placeholder: 'e.g. Global / Regional' },
      { label: 'Delivery Speed', placeholder: 'e.g. Instant 0s 24/7' },
    ],
    suggestedSpecsEn: [
      { label: 'Pass / Tier Type', placeholder: 'e.g. Streaming VIP / Music / QR Event Ticket' },
      { label: 'Region', placeholder: 'e.g. Global / Regional' },
      { label: 'Delivery Speed', placeholder: 'e.g. Instant 0s 24/7' },
    ],
  },
  {
    id: 'other-digital',
    labelVi: 'Other Digital Goods',
    labelEn: 'Other Digital Goods',
    icon: '🧩',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Delivery Method', placeholder: 'e.g. Instant Code / Custom Digital Service' },
      { label: 'Turnaround Time', placeholder: 'e.g. Instant 0s / Within 15–60 mins' },
      { label: 'Support Policy', placeholder: 'e.g. Transparent replacement & support' },
    ],
    suggestedSpecsEn: [
      { label: 'Delivery Method', placeholder: 'e.g. Instant Code / Custom Digital Service' },
      { label: 'Turnaround Time', placeholder: 'e.g. Instant 0s / Within 15–60 mins' },
      { label: 'Support Policy', placeholder: 'e.g. Transparent replacement & support' },
    ],
  },
  {
    id: 'fashion',
    labelVi: 'Fashion & Accessories',
    labelEn: 'Fashion & Accessories',
    icon: '👕',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Brand', placeholder: 'e.g. Local Brand / Uniqlo' },
      { label: 'Material', placeholder: 'e.g. 100% Combed Cotton' },
      { label: 'Origin', placeholder: 'e.g. Country / Region of Origin' },
      { label: 'Care Instructions', placeholder: 'e.g. Machine wash cold' },
    ],
    suggestedSpecsEn: [
      { label: 'Brand', placeholder: 'e.g. Local Brand / Uniqlo' },
      { label: 'Material', placeholder: 'e.g. 100% Combed Cotton' },
      { label: 'Origin', placeholder: 'e.g. Country / Region of Origin' },
      { label: 'Care Instructions', placeholder: 'e.g. Machine wash cold' },
    ],
  },
  {
    id: 'beauty',
    labelVi: 'Beauty & Personal Care',
    labelEn: 'Beauty & Personal Care',
    icon: '💄',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Brand', placeholder: 'e.g. La Roche-Posay' },
      { label: 'Volume / Weight', placeholder: 'e.g. 50ml' },
      { label: 'Skin Type', placeholder: 'e.g. All skin types' },
      { label: 'Shelf Life', placeholder: 'e.g. 36 months' },
    ],
    suggestedSpecsEn: [
      { label: 'Brand', placeholder: 'e.g. La Roche-Posay' },
      { label: 'Volume / Weight', placeholder: 'e.g. 50ml' },
      { label: 'Skin Type', placeholder: 'e.g. All skin types' },
      { label: 'Shelf Life', placeholder: 'e.g. 36 months' },
    ],
  },
  {
    id: 'tech',
    labelVi: 'Electronics & Tech Accessories',
    labelEn: 'Electronics & Tech Accessories',
    icon: '🎧',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Brand', placeholder: 'e.g. Anker / Baseus / Sony' },
      { label: 'Model', placeholder: 'e.g. GaN Prime 65W' },
      { label: 'Connectivity', placeholder: 'e.g. USB-C PD 3.0 / Bluetooth 5.3' },
      { label: 'Warranty', placeholder: 'e.g. 12 months official warranty' },
    ],
    suggestedSpecsEn: [
      { label: 'Brand', placeholder: 'e.g. Anker / Baseus / Sony' },
      { label: 'Model', placeholder: 'e.g. GaN Prime 65W' },
      { label: 'Connectivity', placeholder: 'e.g. USB-C PD 3.0 / Bluetooth 5.3' },
      { label: 'Warranty', placeholder: 'e.g. 12 months official warranty' },
    ],
  },
  {
    id: 'home_living',
    labelVi: 'Home, Living & Appliances',
    labelEn: 'Home, Living & Appliances',
    icon: '🏠',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Material', placeholder: 'e.g. 304 Stainless Steel / Oak' },
      { label: 'Dimensions', placeholder: 'e.g. 40 x 30 x 15 cm' },
      { label: 'Power / Voltage', placeholder: 'e.g. 220V - 1200W' },
      { label: 'Origin', placeholder: 'e.g. Country / Region of Origin' },
    ],
    suggestedSpecsEn: [
      { label: 'Material', placeholder: 'e.g. 304 Stainless Steel / Oak' },
      { label: 'Dimensions', placeholder: 'e.g. 40 x 30 x 15 cm' },
      { label: 'Power / Voltage', placeholder: 'e.g. 220V - 1200W' },
      { label: 'Origin', placeholder: 'e.g. Country / Region of Origin' },
    ],
  },
  {
    id: 'food_grocery',
    labelVi: 'Food, Beverage & Specialties',
    labelEn: 'Food, Beverage & Specialties',
    icon: '🍵',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Net Weight', placeholder: 'e.g. 500g' },
      { label: 'Ingredients', placeholder: 'e.g. 100% Wood-roasted Cashews' },
      { label: 'Origin', placeholder: 'e.g. Producer Region / Country' },
      { label: 'Expiry', placeholder: 'e.g. 12 months' },
    ],
    suggestedSpecsEn: [
      { label: 'Net Weight', placeholder: 'e.g. 500g' },
      { label: 'Ingredients', placeholder: 'e.g. 100% Wood-roasted Cashews' },
      { label: 'Origin', placeholder: 'e.g. Producer Region / Country' },
      { label: 'Expiry', placeholder: 'e.g. 12 months' },
    ],
  },
  {
    id: 'other',
    labelVi: 'Other Multi-Category Goods',
    labelEn: 'Other Multi-Category Goods',
    icon: '📦',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Brand / Origin', placeholder: 'e.g. Official' },
      { label: 'Condition', placeholder: 'e.g. 100% Brand New' },
      { label: 'Return Policy', placeholder: 'e.g. 7-day return' },
    ],
    suggestedSpecsEn: [
      { label: 'Brand / Origin', placeholder: 'e.g. Official' },
      { label: 'Condition', placeholder: 'e.g. 100% Brand New' },
      { label: 'Return Policy', placeholder: 'e.g. 7-day return' },
    ],
  },
];

export {
  MAX_PRODUCT_IMAGES,
  isSafeMediaItemUrl,
  parseSafeJsonArray,
  resolveSellerProductStockCount,
  sanitizeProductImagesList,
  sanitizeProductSpecs,
  sanitizeProductVariants,
  type ProductSpecItem,
  type ProductVariantItem,
} from './sellerProductSanitizers';

export function getSellerIndustryById(id?: string | null): SellerIndustryOption {
  const clean = String(id || '').trim().toLowerCase();
  if (!clean) return SELLER_INDUSTRY_OPTIONS[0];
  const direct = SELLER_INDUSTRY_OPTIONS.find((item) => item.id === clean);
  if (direct) return direct;
  const canonical = resolveCanonicalDigitalCategory(clean);
  if (canonical) {
    const mapped = SELLER_INDUSTRY_OPTIONS.find((item) => item.id === canonical);
    if (mapped) return mapped;
  }
  return SELLER_INDUSTRY_OPTIONS[0];
}

function normalizeIndustryText(raw: unknown): string {
  return String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0110/g, 'D')
    .replace(/\u0111/g, 'd')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const LEGACY_STORED_INDUSTRY_LABELS: Readonly<Record<string, string>> = {
  'phan mem & key ban quyen': 'software-keys',
  'tai khoan ai & cong cu pro': 'ai-tools',
  'api, proxy & tai nguyen agent': 'agent-resources',
  'ma nguon, bot & script': 'code-templates',
  'mau notion, excel & cong viec': 'work-templates',
  'thiet ke, do hoa & media': 'design-media',
  'khoa hoc, ebook & tai lieu': 'ebooks-courses',
  'voucher, the nap & giftcode': 'vouchers-cards',
  've su kien, vip & giai tri': 'tickets-vip',
  'san pham so khac': 'other-digital',
  'thoi trang & phu kien': 'fashion',
  'my pham & cham soc ca nhan': 'beauty',
  'thiet bi so, dien tu & phu kien': 'tech',
  'nha cua, doi song & gia dung': 'home_living',
  'thuc pham, do uong & dac san': 'food_grocery',
  'nganh hang da dang khac': 'other',
  'phan mem, ai & cong cu saas': 'ai-tools',
  'software, ai & saas tools': 'ai-tools',
  'tai nguyen & tien ich cho ai agent': 'agent-resources',
  'ai agent consumables & credits': 'agent-resources',
  'tai khoan premium & key ban quyen': 'software-keys',
  'premium accounts & license keys': 'software-keys',
  'e-voucher, ve su kien & the qua tang': 'vouchers-cards',
  'e-vouchers, tickets & gift cards': 'vouchers-cards',
  'phan mem, khoa hoc & dich vu online': 'other-digital',
  'software, courses & online services': 'other-digital',
  'giai tri so & the nap da nang': 'tickets-vip',
  'digital entertainment & top-up cards': 'tickets-vip',
};

/**
 * Resolve a stored industry label (seller products persist `labelVi`/`labelEn` as `category_name`/`game_name`)
 * or an industry id back to its stable `SellerIndustryOption`. Returns `null` for free-text labels.
 */
export function resolveSellerIndustryOption(raw?: string | null): SellerIndustryOption | null {
  const norm = normalizeIndustryText(raw);
  if (!norm) return null;
  const direct = SELLER_INDUSTRY_OPTIONS.find(
    (item) =>
      item.id === norm ||
      normalizeIndustryText(item.labelVi) === norm ||
      normalizeIndustryText(item.labelEn) === norm
  );
  if (direct) return direct;
  const legacyLabelTarget = LEGACY_STORED_INDUSTRY_LABELS[norm];
  if (legacyLabelTarget) {
    return SELLER_INDUSTRY_OPTIONS.find((item) => item.id === legacyLabelTarget) || null;
  }
  const canonical = resolveCanonicalDigitalCategory(norm);
  if (canonical) {
    return SELLER_INDUSTRY_OPTIONS.find((item) => item.id === canonical) || null;
  }
  return null;
}

/**
 * 6-locale industry label (vi, en, zh, lo, th, ru) without importing React/LanguageContext
 * (this module is also bundled into Edge Functions). Pass `t` or `(k) => translateForLanguage(lang, k)`.
 * Free-text labels that are not a known industry are returned unchanged.
 */
export function getLocalizedSellerIndustryLabel(
  raw: string | null | undefined,
  language: string,
  translate: (key: string) => string
): string {
  const original = String(raw ?? '');
  const option = resolveSellerIndustryOption(original);
  if (!option) return original;
  const lang = String(language || 'en').trim().toLowerCase().split(/[-_]/)[0];
  if (lang === 'en') return option.labelEn;
  const canonicalMeta = (DIGITAL_CATEGORY_BY_SLUG as Record<string, { i18nKey: string } | undefined>)[option.id];
  if (canonicalMeta && typeof translate === 'function') {
    const digiKey = canonicalMeta.i18nKey;
    const leaf = digiKey.split('.').pop() || digiKey;
    const digiVal = String(translate(digiKey) ?? '');
    if (digiVal && digiVal !== digiKey && digiVal !== leaf) {
      return digiVal;
    }
  }
  const key = `sellerIndustries.${option.id}`;
  const leaf = key.split('.').pop() || key;
  const translated = typeof translate === 'function' ? String(translate(key) ?? '') : '';
  if (translated && translated !== key && translated !== leaf) {
    return translated;
  }
  return lang === 'vi' ? option.labelVi : option.labelEn;
}
