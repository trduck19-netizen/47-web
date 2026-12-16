/**
 * SSOT: 10 Canonical Digital Product Categories & Legacy Alias Map
 * Pure TypeScript (0 React / 0 DOM / 0 Node dependencies) — shared across
 * Storefront, Seller Portal, Admin Homepage Sections, Cloudflare Functions & SEO.
 */

export const DIGITAL_CATEGORY_SLUGS = [
  'software-keys',
  'ai-tools',
  'agent-resources',
  'code-templates',
  'work-templates',
  'design-media',
  'ebooks-courses',
  'vouchers-cards',
  'tickets-vip',
  'other-digital',
] as const;

export type DigitalCategorySlug = (typeof DIGITAL_CATEGORY_SLUGS)[number];

export const PHYSICAL_LEGACY_CATEGORY_SLUGS = [
  'fashion',
  'beauty',
  'tech',
  'food',
  'home',
] as const;

export type PhysicalLegacyCategorySlug = (typeof PHYSICAL_LEGACY_CATEGORY_SLUGS)[number];

export interface DigitalCategoryMeta {
  slug: DigitalCategorySlug;
  homepageSectionId: string;
  legacySellerIndustryId: string;
  icon: string;
  i18nKey: string;
  shortI18nKey: string;
  descI18nKey: string;
  defaultLabelEn: string;
  defaultShortLabelEn: string;
  defaultProductType: 'digital';
  defaultFulfillmentMode: 'AUTO_CODE' | 'MANUAL_SERVICE';
  sortOrder: number;
  matchKeywords: readonly string[];
}

export const DIGITAL_CATEGORIES_LIST: readonly DigitalCategoryMeta[] = [
  {
    slug: 'software-keys',
    homepageSectionId: 'cat_software_keys',
    legacySellerIndustryId: 'accounts_keys',
    icon: 'KeyRound',
    i18nKey: 'digitalCategories.software_keys',
    shortI18nKey: 'digitalCategories.software_keys_short',
    descI18nKey: 'digitalCategories.software_keys_desc',
    defaultLabelEn: 'Software & License Keys',
    defaultShortLabelEn: 'Software & Keys',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 1,
    matchKeywords: ['software', 'key', 'license', 'windows', 'office', 'adobe', 'antivirus', 'vpn', 'accounts_keys', 'software-keys'],
  },
  {
    slug: 'ai-tools',
    homepageSectionId: 'cat_ai_tools',
    legacySellerIndustryId: 'software_ai',
    icon: 'Sparkles',
    i18nKey: 'digitalCategories.ai_tools',
    shortI18nKey: 'digitalCategories.ai_tools_short',
    descI18nKey: 'digitalCategories.ai_tools_desc',
    defaultLabelEn: 'AI Accounts & Pro Tools',
    defaultShortLabelEn: 'AI & Pro Tools',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 2,
    matchKeywords: ['ai', 'chatgpt', 'claude', 'gemini', 'cursor', 'midjourney', 'saas', 'pro', 'software_ai', 'ai-tools'],
  },
  {
    slug: 'agent-resources',
    homepageSectionId: 'cat_agent_resources',
    legacySellerIndustryId: 'agent_consumables',
    icon: 'Bot',
    i18nKey: 'digitalCategories.agent_resources',
    shortI18nKey: 'digitalCategories.agent_resources_short',
    descI18nKey: 'digitalCategories.agent_resources_desc',
    defaultLabelEn: 'API, Proxy & Agent Resources',
    defaultShortLabelEn: 'API & Agent',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 3,
    matchKeywords: ['api', 'proxy', 'token', 'agent', 'mcp', 'llm', 'credits', 'vps', 'agent_consumables', 'agent-resources'],
  },
  {
    slug: 'code-templates',
    homepageSectionId: 'cat_code_templates',
    legacySellerIndustryId: 'code-templates',
    icon: 'Code2',
    i18nKey: 'digitalCategories.code_templates',
    shortI18nKey: 'digitalCategories.code_templates_short',
    descI18nKey: 'digitalCategories.code_templates_desc',
    defaultLabelEn: 'Source Code, Bots & Scripts',
    defaultShortLabelEn: 'Code & Bots',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 4,
    matchKeywords: ['code', 'source', 'bot', 'script', 'plugin', 'theme', 'automation', 'workflow', 'code-templates'],
  },
  {
    slug: 'work-templates',
    homepageSectionId: 'cat_work_templates',
    legacySellerIndustryId: 'work-templates',
    icon: 'FileSpreadsheet',
    i18nKey: 'digitalCategories.work_templates',
    shortI18nKey: 'digitalCategories.work_templates_short',
    descI18nKey: 'digitalCategories.work_templates_desc',
    defaultLabelEn: 'Notion, Excel & Work Templates',
    defaultShortLabelEn: 'Work Templates',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 5,
    matchKeywords: ['notion', 'excel', 'sheet', 'template', 'slide', 'doc', 'resume', 'prompt', 'work-templates'],
  },
  {
    slug: 'design-media',
    homepageSectionId: 'cat_design_media',
    legacySellerIndustryId: 'design-media',
    icon: 'Palette',
    i18nKey: 'digitalCategories.design_media',
    shortI18nKey: 'digitalCategories.design_media_short',
    descI18nKey: 'digitalCategories.design_media_desc',
    defaultLabelEn: 'Design, Graphics & Media',
    defaultShortLabelEn: 'Design & Media',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 6,
    matchKeywords: ['design', 'ui', 'figma', 'canva', 'psd', 'font', 'preset', 'audio', 'video', 'media', 'design-media'],
  },
  {
    slug: 'ebooks-courses',
    homepageSectionId: 'cat_ebooks_courses',
    legacySellerIndustryId: 'ebooks-courses',
    icon: 'BookOpen',
    i18nKey: 'digitalCategories.ebooks_courses',
    shortI18nKey: 'digitalCategories.ebooks_courses_short',
    descI18nKey: 'digitalCategories.ebooks_courses_desc',
    defaultLabelEn: 'Courses, Ebooks & Guides',
    defaultShortLabelEn: 'Courses & Ebooks',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 7,
    matchKeywords: ['ebook', 'course', 'guide', 'tutorial', 'book', 'study', 'pdf', 'learning', 'ebooks-courses'],
  },
  {
    slug: 'vouchers-cards',
    homepageSectionId: 'cat_vouchers_cards',
    legacySellerIndustryId: 'evouchers',
    icon: 'TicketPercent',
    i18nKey: 'digitalCategories.vouchers_cards',
    shortI18nKey: 'digitalCategories.vouchers_cards_short',
    descI18nKey: 'digitalCategories.vouchers_cards_desc',
    defaultLabelEn: 'Vouchers, Top-Up & Giftcodes',
    defaultShortLabelEn: 'Vouchers & Cards',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 8,
    matchKeywords: ['voucher', 'giftcode', 'gift', 'card', 'topup', 'game', 'gaming', 'steam', 'evouchers', 'voucher_ticket', 'vouchers-cards'],
  },
  {
    slug: 'tickets-vip',
    homepageSectionId: 'cat_tickets_vip',
    legacySellerIndustryId: 'entertainment',
    icon: 'Crown',
    i18nKey: 'digitalCategories.tickets_vip',
    shortI18nKey: 'digitalCategories.tickets_vip_short',
    descI18nKey: 'digitalCategories.tickets_vip_desc',
    defaultLabelEn: 'Event Tickets, VIP & Entertainment',
    defaultShortLabelEn: 'Tickets & VIP',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'AUTO_CODE',
    sortOrder: 9,
    matchKeywords: ['ticket', 'vip', 'netflix', 'spotify', 'youtube', 'music', 'stream', 'entertainment', 'tickets-vip'],
  },
  {
    slug: 'other-digital',
    homepageSectionId: 'cat_other_digital',
    legacySellerIndustryId: 'services',
    icon: 'Layers',
    i18nKey: 'digitalCategories.other_digital',
    shortI18nKey: 'digitalCategories.other_digital_short',
    descI18nKey: 'digitalCategories.other_digital_desc',
    defaultLabelEn: 'Other Digital Goods',
    defaultShortLabelEn: 'Other Digital',
    defaultProductType: 'digital',
    defaultFulfillmentMode: 'MANUAL_SERVICE',
    sortOrder: 10,
    matchKeywords: ['service', 'services', 'digital', 'digital_service', 'other', 'consulting', 'other-digital'],
  },
] as const;

export const DIGITAL_CATEGORY_BY_SLUG: Readonly<Record<DigitalCategorySlug, DigitalCategoryMeta>> =
  DIGITAL_CATEGORIES_LIST.reduce(
    (acc, item) => {
      acc[item.slug] = item;
      return acc;
    },
    {} as Record<DigitalCategorySlug, DigitalCategoryMeta>
  );

export const LEGACY_CATEGORY_ALIAS_MAP: Readonly<Record<string, DigitalCategorySlug>> = {
  // Canonical 10 slugs (identity + snake_case + homepage section ids)
  'software-keys': 'software-keys',
  software_keys: 'software-keys',
  cat_software_keys: 'software-keys',
  'ai-tools': 'ai-tools',
  ai_tools: 'ai-tools',
  cat_ai_tools: 'ai-tools',
  'agent-resources': 'agent-resources',
  agent_resources: 'agent-resources',
  cat_agent_resources: 'agent-resources',
  'code-templates': 'code-templates',
  code_templates: 'code-templates',
  cat_code_templates: 'code-templates',
  'work-templates': 'work-templates',
  work_templates: 'work-templates',
  cat_work_templates: 'work-templates',
  'design-media': 'design-media',
  design_media: 'design-media',
  cat_design_media: 'design-media',
  'ebooks-courses': 'ebooks-courses',
  ebooks_courses: 'ebooks-courses',
  cat_ebooks_courses: 'ebooks-courses',
  'vouchers-cards': 'vouchers-cards',
  vouchers_cards: 'vouchers-cards',
  cat_vouchers_cards: 'vouchers-cards',
  'tickets-vip': 'tickets-vip',
  tickets_vip: 'tickets-vip',
  cat_tickets_vip: 'tickets-vip',
  'other-digital': 'other-digital',
  other_digital: 'other-digital',
  cat_other_digital: 'other-digital',

  // Legacy D1 industry_id / category / homepage section aliases
  software_ai: 'ai-tools',
  'software-ai': 'ai-tools',
  cat_software_ai: 'ai-tools',
  accounts_keys: 'software-keys',
  'accounts-keys': 'software-keys',
  cat_accounts_keys: 'software-keys',
  agent_consumables: 'agent-resources',
  'agent-consumables': 'agent-resources',
  cat_agent_consumables: 'agent-resources',
  evouchers: 'vouchers-cards',
  cat_evouchers: 'vouchers-cards',
  voucher_ticket: 'vouchers-cards',
  'voucher-ticket': 'vouchers-cards',
  gaming: 'vouchers-cards',
  cat_gaming: 'vouchers-cards',
  game: 'vouchers-cards',
  giftcode: 'vouchers-cards',
  gift: 'vouchers-cards',
  pack: 'vouchers-cards',
  monthly: 'tickets-vip',
  account: 'software-keys',
  entertainment: 'tickets-vip',
  cat_entertainment: 'tickets-vip',
  services: 'other-digital',
  cat_services: 'other-digital',
  digital_service: 'other-digital',
  'digital-service': 'other-digital',
  digital: 'other-digital',
  other: 'other-digital',
};

const PHYSICAL_SLUG_SET = new Set<string>(PHYSICAL_LEGACY_CATEGORY_SLUGS);
const CANONICAL_SLUG_SET = new Set<string>(DIGITAL_CATEGORY_SLUGS);

function normalizeCategoryToken(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

export function isCanonicalDigitalCategory(raw: unknown): raw is DigitalCategorySlug {
  return CANONICAL_SLUG_SET.has(normalizeCategoryToken(raw));
}

export function isPhysicalLegacyCategory(raw: unknown): raw is PhysicalLegacyCategorySlug {
  const token = normalizeCategoryToken(raw).replace(/^cat_/, '');
  return PHYSICAL_SLUG_SET.has(token);
}

export function resolveCanonicalDigitalCategory(
  raw: unknown,
  options?: { fallbackToOther?: boolean }
): DigitalCategorySlug | null {
  const token = normalizeCategoryToken(raw);
  if (!token) {
    return options?.fallbackToOther ? 'other-digital' : null;
  }
  const direct = LEGACY_CATEGORY_ALIAS_MAP[token];
  if (direct) return direct;
  const underscored = token.replace(/-/g, '_');
  if (LEGACY_CATEGORY_ALIAS_MAP[underscored]) {
    return LEGACY_CATEGORY_ALIAS_MAP[underscored];
  }
  if (isPhysicalLegacyCategory(token)) {
    return null;
  }
  return options?.fallbackToOther ? 'other-digital' : null;
}

export function resolveCanonicalProductCategory(
  raw: unknown,
  productType?: string | null
): string {
  const cleanType = String(productType ?? '').trim().toLowerCase();
  const token = normalizeCategoryToken(raw).replace(/^cat_/, '');
  if (cleanType === 'physical' && PHYSICAL_SLUG_SET.has(token)) {
    return token;
  }
  if (PHYSICAL_SLUG_SET.has(token) && cleanType !== 'digital') {
    return token;
  }
  return resolveCanonicalDigitalCategory(raw, { fallbackToOther: true }) || 'other-digital';
}

export function getDigitalCategoryBySlug(raw: unknown): DigitalCategoryMeta | null {
  const canonical = resolveCanonicalDigitalCategory(raw);
  return canonical ? DIGITAL_CATEGORY_BY_SLUG[canonical] : null;
}

export function doesProductMatchDigitalCategory(
  product: {
    category?: unknown;
    industry_id?: unknown;
    industry?: unknown;
    product_type?: unknown;
  },
  selectedSlug: string
): boolean {
  const sel = normalizeCategoryToken(selectedSlug);
  if (!sel || sel === 'all' || sel === 'cat_all') return true;
  if (isPhysicalLegacyCategory(sel)) {
    const cleanSel = sel.replace(/^cat_/, '');
    const prodCat = resolveCanonicalProductCategory(
      product.industry_id || product.industry || product.category,
      typeof product.product_type === 'string' ? product.product_type : null
    );
    return prodCat === cleanSel;
  }
  const targetCanonical = resolveCanonicalDigitalCategory(sel);
  if (!targetCanonical) return false;
  const rawCandidate = product.industry_id || product.industry || product.category;
  const resolved = resolveCanonicalDigitalCategory(rawCandidate, {
    fallbackToOther: String(product.product_type ?? '').trim().toLowerCase() !== 'physical',
  });
  return resolved === targetCanonical;
}
