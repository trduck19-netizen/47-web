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
    labelVi: 'Phần Mềm & Key Bản Quyền',
    labelEn: 'Software & License Keys',
    icon: '🔑',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Hình thức giao', placeholder: 'VD: Mã key / Tài khoản giao tự động 0s' },
      { label: 'Phạm vi sử dụng', placeholder: 'VD: Chính chủ 1 thiết bị / Toàn cầu' },
      { label: 'Nền tảng hỗ trợ', placeholder: 'VD: Windows, macOS, iOS, Android' },
      { label: 'Bảo hành mã số', placeholder: 'VD: Đổi mới 1-1 nếu lỗi kích hoạt' },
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
    labelVi: 'Tài Khoản AI & Công Cụ Pro',
    labelEn: 'AI Accounts & Pro Tools',
    icon: '✨',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Hình thức kích hoạt', placeholder: 'VD: Nâng cấp qua Email / Tài khoản / Seat' },
      { label: 'Thời hạn gói', placeholder: 'VD: 1 tháng / 12 tháng / Vĩnh viễn' },
      { label: 'Nền tảng hỗ trợ', placeholder: 'VD: Web, Windows, macOS, iOS, Android' },
      { label: 'Chế độ bảo hành', placeholder: 'VD: Bảo hành trọn thời gian sử dụng' },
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
    labelVi: 'API, Proxy & Tài Nguyên Agent',
    labelEn: 'API, Proxy & Agent Resources',
    icon: '🤖',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Loại tài nguyên', placeholder: 'VD: API Credit / Proxy / Compute / Sandbox Token' },
      { label: 'Chuẩn kết nối', placeholder: 'VD: HTTP API / MCP / Bearer Token' },
      { label: 'Thời hạn / Hạn mức', placeholder: 'VD: Theo giờ / Theo lượt gọi / 1M tokens' },
      { label: 'Chế độ cấp phát', placeholder: 'VD: Tự động 0s qua Kho mã / Webhook / Remote MCP' },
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
    labelVi: 'Mã Nguồn, Bot & Script',
    labelEn: 'Source Code, Bots & Scripts',
    icon: '💻',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Ngôn ngữ / Stack', placeholder: 'VD: TypeScript, Python, Next.js, Cloudflare Workers' },
      { label: 'Định dạng bàn giao', placeholder: 'VD: File ZIP / Repo quyền truy cập / Tài liệu setup' },
      { label: 'Giấy phép sử dụng', placeholder: 'VD: Thương mại 1 dự án / Không giới hạn' },
      { label: 'Hỗ trợ cài đặt', placeholder: 'VD: Kèm README + hỗ trợ kỹ thuật 7 ngày' },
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
    labelVi: 'Mẫu Notion, Excel & Công Việc',
    labelEn: 'Notion, Excel & Work Templates',
    icon: '📊',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Nền tảng tương thích', placeholder: 'VD: Notion, Excel, Google Sheets, PowerPoint' },
      { label: 'Định dạng tệp', placeholder: 'VD: Link Duplicate Notion / .xlsx / .pptx' },
      { label: 'Cập nhật phiên bản', placeholder: 'VD: Miễn phí cập nhật trọn đời' },
    ],
    suggestedSpecsEn: [
      { label: 'Compatible Tools', placeholder: 'e.g. Notion, Excel, Google Sheets, PowerPoint' },
      { label: 'File Format', placeholder: 'e.g. Notion Duplicate Link / .xlsx / .pptx' },
      { label: 'Updates', placeholder: 'e.g. Free lifetime updates' },
    ],
  },
  {
    id: 'design-media',
    labelVi: 'Thiết Kế, Đồ Họa & Media',
    labelEn: 'Design, Graphics & Media',
    icon: '🎨',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Định dạng tài nguyên', placeholder: 'VD: Figma, PSD, AI, LUT, Font OTF/TTF, MP3/WAV' },
      { label: 'Độ phân giải / Chất lượng', placeholder: 'VD: Vector / 4K / Lossless' },
      { label: 'Quyền sử dụng thương mại', placeholder: 'VD: Thương mại cá nhân & khách hàng' },
    ],
    suggestedSpecsEn: [
      { label: 'Asset Format', placeholder: 'e.g. Figma, PSD, AI, LUT, OTF/TTF, MP3/WAV' },
      { label: 'Quality', placeholder: 'e.g. Vector / 4K / Lossless' },
      { label: 'Commercial Rights', placeholder: 'e.g. Personal & client commercial use' },
    ],
  },
  {
    id: 'ebooks-courses',
    labelVi: 'Khóa Học, Ebook & Tài Liệu',
    labelEn: 'Courses, Ebooks & Guides',
    icon: '📚',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Hình thức học / đọc', placeholder: 'VD: Video HD + PDF / Ebook EPUB + Bài tập' },
      { label: 'Ngôn ngữ nội dung', placeholder: 'VD: Tiếng Việt / Tiếng Anh / Song ngữ' },
      { label: 'Quyền truy cập', placeholder: 'VD: Truy cập vĩnh viễn + cập nhật mới' },
    ],
    suggestedSpecsEn: [
      { label: 'Format', placeholder: 'e.g. HD Video + PDF / EPUB Ebook + Workbook' },
      { label: 'Content Language', placeholder: 'e.g. English / Vietnamese / Bilingual' },
      { label: 'Access Duration', placeholder: 'e.g. Lifetime access + updates' },
    ],
  },
  {
    id: 'vouchers-cards',
    labelVi: 'Voucher, Thẻ Nạp & Giftcode',
    labelEn: 'Vouchers, Top-Up & Giftcodes',
    icon: '🎟️',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Đơn vị phát hành', placeholder: 'VD: Steam / Apple / Grab / Garena / ShopeePay' },
      { label: 'Khu vực áp dụng', placeholder: 'VD: Toàn cầu / Việt Nam / Quốc tế' },
      { label: 'Hạn sử dụng mã', placeholder: 'VD: 6 tháng kể từ ngày nhận' },
    ],
    suggestedSpecsEn: [
      { label: 'Issuer', placeholder: 'e.g. Steam / Apple / Grab / Garena' },
      { label: 'Redemption Region', placeholder: 'e.g. Global / Vietnam / Regional' },
      { label: 'Validity', placeholder: 'e.g. 6 months from delivery' },
    ],
  },
  {
    id: 'tickets-vip',
    labelVi: 'Vé Sự Kiện, VIP & Giải Trí',
    labelEn: 'Event Tickets, VIP & Entertainment',
    icon: '👑',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Loại gói / Vé', placeholder: 'VD: Streaming VIP / Nhạc / Vé sự kiện QR' },
      { label: 'Khu vực hỗ trợ', placeholder: 'VD: Toàn cầu / Việt Nam' },
      { label: 'Tốc độ giao', placeholder: 'VD: Tự động 0 giây 24/7' },
    ],
    suggestedSpecsEn: [
      { label: 'Pass / Tier Type', placeholder: 'e.g. Streaming VIP / Music / QR Event Ticket' },
      { label: 'Region', placeholder: 'e.g. Global / Vietnam' },
      { label: 'Delivery Speed', placeholder: 'e.g. Instant 0s 24/7' },
    ],
  },
  {
    id: 'other-digital',
    labelVi: 'Sản Phẩm Số Khác',
    labelEn: 'Other Digital Goods',
    icon: '🧩',
    defaultProductType: 'digital',
    suggestedSpecsVi: [
      { label: 'Hình thức bàn giao', placeholder: 'VD: Mã số tự động / Xử lý theo yêu cầu' },
      { label: 'Thời gian hoàn thành', placeholder: 'VD: Tức thì 0s / Trong 15–60 phút' },
      { label: 'Chính sách bảo hành', placeholder: 'VD: Hỗ trợ & bảo hành minh bạch' },
    ],
    suggestedSpecsEn: [
      { label: 'Delivery Method', placeholder: 'e.g. Instant Code / Custom Digital Service' },
      { label: 'Turnaround Time', placeholder: 'e.g. Instant 0s / Within 15–60 mins' },
      { label: 'Support Policy', placeholder: 'e.g. Transparent replacement & support' },
    ],
  },
  {
    id: 'fashion',
    labelVi: 'Thời Trang & Phụ Kiện',
    labelEn: 'Fashion & Accessories',
    icon: '👕',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Thương hiệu', placeholder: 'VD: Local Brand / Uniqlo' },
      { label: 'Chất liệu', placeholder: 'VD: Cotton 100% co giãn 4 chiều' },
      { label: 'Xuất xứ', placeholder: 'VD: Việt Nam' },
      { label: 'Hướng dẫn bảo quản', placeholder: 'VD: Giặt lạnh, lộn trái khi phơi' },
    ],
    suggestedSpecsEn: [
      { label: 'Brand', placeholder: 'e.g. Local Brand / Uniqlo' },
      { label: 'Material', placeholder: 'e.g. 100% Combed Cotton' },
      { label: 'Origin', placeholder: 'e.g. Vietnam' },
      { label: 'Care Instructions', placeholder: 'e.g. Machine wash cold' },
    ],
  },
  {
    id: 'beauty',
    labelVi: 'Mỹ Phẩm & Chăm Sóc Cá Nhân',
    labelEn: 'Beauty & Personal Care',
    icon: '💄',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Thương hiệu', placeholder: 'VD: La Roche-Posay' },
      { label: 'Dung tích / Trọng lượng', placeholder: 'VD: 50ml' },
      { label: 'Loại da phù hợp', placeholder: 'VD: Mọi loại da, da nhạy cảm' },
      { label: 'Hạn sử dụng', placeholder: 'VD: 36 tháng từ NSX' },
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
    labelVi: 'Thiết Bị Số, Điện Tử & Phụ Kiện',
    labelEn: 'Electronics & Tech Accessories',
    icon: '🎧',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Thương hiệu', placeholder: 'VD: Anker / Baseus / Sony' },
      { label: 'Model', placeholder: 'VD: GaN Prime 65W' },
      { label: 'Kết nối / Chuẩn cắm', placeholder: 'VD: USB-C PD 3.0 / Bluetooth 5.3' },
      { label: 'Bảo hành', placeholder: 'VD: 12 tháng chính hãng 1 đổi 1' },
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
    labelVi: 'Nhà Cửa, Đời Sống & Gia Dụng',
    labelEn: 'Home, Living & Appliances',
    icon: '🏠',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Chất liệu', placeholder: 'VD: Inox 304 / Gỗ sồi tự nhiên' },
      { label: 'Kích thước', placeholder: 'VD: 40 x 30 x 15 cm' },
      { label: 'Công suất / Điện áp', placeholder: 'VD: 220V - 1200W' },
      { label: 'Xuất xứ', placeholder: 'VD: Nhật Bản / Việt Nam' },
    ],
    suggestedSpecsEn: [
      { label: 'Material', placeholder: 'e.g. 304 Stainless Steel / Oak' },
      { label: 'Dimensions', placeholder: 'e.g. 40 x 30 x 15 cm' },
      { label: 'Power / Voltage', placeholder: 'e.g. 220V - 1200W' },
      { label: 'Origin', placeholder: 'e.g. Japan / Vietnam' },
    ],
  },
  {
    id: 'food_grocery',
    labelVi: 'Thực Phẩm, Đồ Uống & Đặc Sản',
    labelEn: 'Food, Beverage & Specialties',
    icon: '🍵',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Khối lượng tịnh', placeholder: 'VD: 500g' },
      { label: 'Thành phần chính', placeholder: 'VD: 100% hạt điều rang củi' },
      { label: 'Xuất xứ / Vùng nguyên liệu', placeholder: 'VD: Bình Phước / Đà Lạt' },
      { label: 'Hạn sử dụng', placeholder: 'VD: 12 tháng' },
    ],
    suggestedSpecsEn: [
      { label: 'Net Weight', placeholder: 'e.g. 500g' },
      { label: 'Ingredients', placeholder: 'e.g. 100% Wood-roasted Cashews' },
      { label: 'Origin', placeholder: 'e.g. Da Lat, Vietnam' },
      { label: 'Expiry', placeholder: 'e.g. 12 months' },
    ],
  },
  {
    id: 'other',
    labelVi: 'Ngành Hàng Đa Dạng Khác',
    labelEn: 'Other Multi-Category Goods',
    icon: '📦',
    defaultProductType: 'physical',
    suggestedSpecsVi: [
      { label: 'Thương hiệu / Nguồn gốc', placeholder: 'VD: Chính hãng' },
      { label: 'Tình trạng', placeholder: 'VD: Mới 100%' },
      { label: 'Bảo hành / Đổi trả', placeholder: 'VD: Đổi trả trong 7 ngày' },
    ],
    suggestedSpecsEn: [
      { label: 'Brand / Origin', placeholder: 'e.g. Official' },
      { label: 'Condition', placeholder: 'e.g. 100% Brand New' },
      { label: 'Return Policy', placeholder: 'e.g. 7-day return' },
    ],
  },
];

export const MAX_PRODUCT_IMAGES = 10;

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
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const LEGACY_STORED_INDUSTRY_LABELS: Readonly<Record<string, string>> = {
  'phần mềm, ai & công cụ saas': 'ai-tools',
  'software, ai & saas tools': 'ai-tools',
  'tài nguyên & tiện ích cho ai agent': 'agent-resources',
  'ai agent consumables & credits': 'agent-resources',
  'tài khoản premium & key bản quyền': 'software-keys',
  'premium accounts & license keys': 'software-keys',
  'e-voucher, vé sự kiện & thẻ quà tặng': 'vouchers-cards',
  'e-vouchers, tickets & gift cards': 'vouchers-cards',
  'phần mềm, khóa học & dịch vụ online': 'other-digital',
  'software, courses & online services': 'other-digital',
  'giải trí số & thẻ nạp đa năng': 'tickets-vip',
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
  if (lang === 'vi') return option.labelVi;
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
  return translated && translated !== key && translated !== leaf ? translated : option.labelEn;
}

export function isSafeMediaItemUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text')) {
    return null;
  }
  if (
    trimmed.startsWith('/api/product-media/') ||
    trimmed.startsWith('/api/homepage-images/') ||
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/game_icons/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    lower.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return null;
}

export function sanitizeProductImagesList(
  rawImages: unknown,
  fallbackCoverUrl?: string | null,
  maxImages: number = MAX_PRODUCT_IMAGES
): { ok: boolean; images: string[]; error?: string; code?: string } {
  const effectiveMax = Math.max(
    1,
    Math.min(MAX_PRODUCT_IMAGES, Math.round(Number(maxImages) || MAX_PRODUCT_IMAGES))
  );
  let arr: unknown[] = [];
  if (Array.isArray(rawImages)) {
    arr = rawImages;
  } else if (typeof rawImages === 'string' && rawImages.trim()) {
    try {
      const parsed = JSON.parse(rawImages);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [rawImages];
    }
  }

  if (arr.length > effectiveMax) {
    if (effectiveMax >= MAX_PRODUCT_IMAGES) {
      return {
        ok: false,
        images: [],
        error: `Mỗi sản phẩm chỉ được đăng tối đa ${MAX_PRODUCT_IMAGES} ảnh (hiện gửi ${arr.length} ảnh).`,
        code: 'MAX_10_IMAGES_EXCEEDED',
      };
    }
    return {
      ok: false,
      images: [],
      error: `Mỗi sản phẩm hiện chỉ được đăng tối đa ${effectiveMax} ảnh theo hạn mức gian hàng (hiện gửi ${arr.length} ảnh).`,
      code: 'MAX_IMAGES_EXCEEDED',
    };
  }

  const dedup: string[] = [];
  for (const item of arr) {
    const clean = isSafeMediaItemUrl(item);
    if (clean && !dedup.includes(clean)) {
      dedup.push(clean);
    }
  }

  if (dedup.length === 0 && fallbackCoverUrl) {
    const fb = isSafeMediaItemUrl(fallbackCoverUrl);
    if (fb) dedup.push(fb);
  }

  return { ok: true, images: dedup.slice(0, effectiveMax) };
}

export interface ProductSpecItem {
  label: string;
  value: string;
}

export interface ProductVariantItem {
  id: string;
  name: string;
  price_core: number;
  original_price_core?: number | null;
  stock_quantity?: number;
  sku?: string;
}

export function parseSafeJsonArray<T = any>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch {}
  }
  return [];
}

export function sanitizeProductSpecs(raw: unknown): ProductSpecItem[] {
  const arr = parseSafeJsonArray<any>(raw);
  const out: ProductSpecItem[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || item.key || '').trim().slice(0, 60);
    const value = String(item.value || '').trim().slice(0, 200);
    if (label && value) {
      out.push({ label, value });
    }
    if (out.length >= 15) break;
  }
  return out;
}

export function sanitizeProductVariants(raw: unknown, defaultPriceCore: number): ProductVariantItem[] {
  if (typeof raw === 'string' && raw.trim() && !raw.trim().startsWith('[')) {
    // Tương thích chuỗi cách nhau dấu phẩy cũ (VD: "Đen, Trắng")
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((name, idx) => ({
        id: `var_${idx + 1}`,
        name: name.slice(0, 60),
        price_core: Math.max(1, Math.round(defaultPriceCore)),
        stock_quantity: 10,
      }));
  }

  const arr = parseSafeJsonArray<any>(raw);
  const out: ProductVariantItem[] = [];
  for (let i = 0; i < arr.length && out.length < 20; i++) {
    const item = arr[i];
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || item.title || '').trim().slice(0, 60);
    if (!name) continue;
    const price = parseInt(item.price_core ?? item.price ?? defaultPriceCore, 10);
    const origPrice = item.original_price_core ? parseInt(item.original_price_core, 10) : null;
    const stock = item.stock_quantity !== undefined ? Math.max(0, parseInt(item.stock_quantity, 10) || 0) : undefined;
    const sku = item.sku ? String(item.sku).trim().slice(0, 40) : undefined;
    out.push({
      id: String(item.id || `var_${i + 1}`).slice(0, 40),
      name,
      price_core: Number.isFinite(price) && price > 0 ? price : Math.max(1, Math.round(defaultPriceCore)),
      ...(origPrice && origPrice > 0 ? { original_price_core: origPrice } : {}),
      ...(stock !== undefined ? { stock_quantity: stock } : {}),
      ...(sku ? { sku } : {}),
    });
  }
  return out;
}

/**
 * Resolve displayed stock count consistently between Seller Center and Admin Moderation:
 * - Physical SHIPPING & Digital MANUAL_SERVICE products read `stock_quantity`.
 * - Digital AUTO_VAULT / WEBHOOK products read vault inventory `in_stock_count`.
 */
export function resolveSellerProductStockCount(product: {
  fulfillment_mode?: string | null;
  product_type?: string | null;
  stock_quantity?: number | null;
  in_stock_count?: number | null;
}): number {
  const fMode = String(
    product?.fulfillment_mode || (String(product?.product_type || '').toLowerCase() === 'physical' ? 'SHIPPING' : 'AUTO_VAULT')
  ).toUpperCase();
  const usesDirectQty = fMode === 'SHIPPING' || fMode === 'MANUAL_SERVICE';
  return usesDirectQty
    ? Math.max(0, Number(product?.stock_quantity ?? 0))
    : Math.max(0, Number(product?.in_stock_count ?? 0));
}
