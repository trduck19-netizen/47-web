import type { IndustryPreset, ProductCategoriesConfig, ProductCategoryItem } from '../types/game';
import { DIGITAL_CATEGORIES_LIST, type DigitalCategorySlug } from '../config/digitalCategories';

const DIGITAL_PRESET_UI_META: Record<
  DigitalCategorySlug,
  { labelVi: string; icon: string; descVi: string }
> = {
  'software-keys': {
    labelVi: 'Software & License Keys',
    icon: '🔑',
    descVi: 'Windows keys, Office 365, Adobe, VPN & licensed software activation',
  },
  'ai-tools': {
    labelVi: 'AI Accounts & Pro Tools',
    icon: '✨',
    descVi: 'ChatGPT Plus, Claude, Gemini, Cursor & Pro SaaS subscriptions',
  },
  'agent-resources': {
    labelVi: 'API, Proxy & Agent Resources',
    icon: '🤖',
    descVi: 'API credits, proxies, hourly tokens, MCP & AI Agent consumables',
  },
  'code-templates': {
    labelVi: 'Source Code, Bots & Scripts',
    icon: '💻',
    descVi: 'Source code, automation bots, scripts, plugins & web themes',
  },
  'work-templates': {
    labelVi: 'Notion, Excel & Work Templates',
    icon: '📊',
    descVi: 'Notion templates, Excel/Sheets, pitch decks, resumes & prompt packs',
  },
  'design-media': {
    labelVi: 'Design, Graphics & Media',
    icon: '🎨',
    descVi: 'UI/Figma kits, PSD assets, fonts, color presets, audio & video media',
  },
  'ebooks-courses': {
    labelVi: 'Courses, Ebooks & Guides',
    icon: '📚',
    descVi: 'Online courses, PDF ebooks, handbooks & structured learning guides',
  },
  'vouchers-cards': {
    labelVi: 'Vouchers, Top-Up & Giftcodes',
    icon: '🎟️',
    descVi: 'E-vouchers, game top-up cards, Steam/Apple gift cards & digital deals',
  },
  'tickets-vip': {
    labelVi: 'Event Tickets, VIP & Entertainment',
    icon: '👑',
    descVi: 'Digital event tickets, VIP streaming passes & licensed music',
  },
  'other-digital': {
    labelVi: 'Other Digital Goods',
    icon: '🧩',
    descVi: 'Digital services, online utilities & other digital goods',
  },
};

const CANONICAL_DIGITAL_PRESET_CATEGORIES: ProductCategoryItem[] = [
  {
    id: 'all',
    label: 'All Products',
    icon: '🛍️',
    description: 'All digital products on Universal Mall',
    isSystem: true,
  },
  ...DIGITAL_CATEGORIES_LIST.map((cat) => {
    const meta = DIGITAL_PRESET_UI_META[cat.slug];
    return {
      id: cat.slug,
      label: meta?.labelVi || cat.defaultLabelEn,
      icon: meta?.icon || '📦',
      description: meta?.descVi || cat.defaultLabelEn,
      matchKeywords: [...cat.matchKeywords],
    };
  }),
];

export const INDUSTRY_PRESETS: Record<string, IndustryPreset> = {
  universal: {
    id: 'universal',
    name: 'Multi-Industry E-Commerce Marketplace',
    icon: '🛍️',
    badge: 'Default',
    defaultShopName: 'Universal Mall',
    defaultSlogan: 'Multi-Industry E-Commerce Marketplace & Digital Utilities',
    defaultHotline: '0987.654.321',
    defaultCurrency: 'VND',
    defaultAccent: 'orange',
    footerCategoryTitle: 'Top Selling Categories',
    headerCategoryTitle: 'All Marketplace Categories',
    searchSuggestions: [
      'ChatGPT Plus',
      'Canva Pro',
      'Office 365 Key',
      'Steam / Garena Gift Card',
      'VPN / Cloud AI',
    ],
    categories: CANONICAL_DIGITAL_PRESET_CATEGORIES,
  },

  gaming: {
    id: 'gaming',
    name: 'Games & Digital Utilities',
    icon: '🎮',
    badge: 'Default',
    defaultShopName: 'Pine Universal Mall',
    defaultSlogan: 'Premier Giftcode & Digital Game Utility Hub',
    defaultHotline: '0987.654.321',
    defaultCurrency: 'VND',
    defaultAccent: 'orange',
    footerCategoryTitle: 'Hot Game Categories',
    headerCategoryTitle: 'All Game Categories',
    searchSuggestions: [
      'Garena Card',
      'Martial Arts RPG',
      'Arena of Valor Promo',
      'Roblox Blox Fruits',
      'Free Fire Diamonds',
    ],
    categories: [
      { id: 'all', label: 'All Games', icon: '🎮', description: 'All game titles & giftcodes', isSystem: true },
      { id: 'kiem-hiep-tien-hiep', label: 'Wuxia & Xianxia', icon: '⚔️', description: 'Martial arts, swordplay & cultivation RPGs', matchKeywords: ['kiem hiep', 'tien hiep', 'vo hiep', 'tu tien', 'wuxia', 'xianxia'] },
      { id: 'nhap-vai-gacha-anime', label: 'Anime & Gacha RPG', icon: '✨', description: 'Anime, gacha, waifu, jRPG', matchKeywords: ['anime', 'gacha', 'waifu', 'genshin', 'honkai'] },
      { id: 'ban-sung-sinh-ton', label: 'Shooters & Survival', icon: '🎯', description: 'FPS, Battle Royale & survival games', matchKeywords: ['ban sung', 'sinh ton', 'battle royale', 'fps', 'free fire', 'pubg', 'shooter'] },
      { id: 'tam-quoc-chien-thuat', label: 'Three Kingdoms & Strategy', icon: '🏰', description: 'SLG, hero card & grand strategy', matchKeywords: ['tam quoc', 'chien thuat', 'chien luoc', 'slg', 'de che', 'the tuong', 'strategy'] },
      { id: 'roblox-mini-game', label: 'Roblox & Mini Games', icon: '🕹️', description: 'Blox Fruits & casual mini games', matchKeywords: ['roblox', 'mini game', 'blox fruit'] },
      { id: 'nhap-vai-morpg', label: 'RPG & MMORPG', icon: '🛡️', description: 'Open-world RPG & MMORPG', matchKeywords: ['mmorpg', 'nhap vai', 'arpg', 'the gioi mo', 'open world'] },
    ],
  },

  fashion: {
    id: 'fashion',
    name: 'Fashion & Accessories',
    icon: '👕',
    badge: 'Hot Trend',
    defaultShopName: 'Shopee Fashion Mall',
    defaultSlogan: 'Trend-Forward Fashion • 7-Day Returns • Fast Shipping',
    defaultHotline: '0988.888.999',
    defaultCurrency: 'VND',
    defaultAccent: 'red',
    footerCategoryTitle: 'Trending Fashion Categories',
    headerCategoryTitle: 'Fashion & Accessories Directory',
    searchSuggestions: [
      'Men Polo Shirt',
      'Wide-Leg Trousers',
      'Vintage Floral Dress',
      'Low-Top Sneakers',
      'Leather Crossbody Bag',
    ],
    categories: [
      { id: 'all', label: 'All Fashion', icon: '🛍️', description: 'All trending fashion items', isSystem: true },
      { id: 'ao-nam-nu', label: 'Men & Women Tops', icon: '👕', description: 'T-shirts, polos, dress shirts & jackets', matchKeywords: ['ao', 'thun', 'polo', 'so mi', 'khoac', 'jacket', 'tee', 'shirt'] },
      { id: 'quan-jeans-kaki', label: 'Jeans & Chinos', icon: '👖', description: 'Denim jeans, joggers & tailored trousers', matchKeywords: ['quan', 'jean', 'jeans', 'kaki', 'jogger', 'tay', 'short', 'trousers'] },
      { id: 'vay-dam-set-do', label: 'Dresses & Co-ord Sets', icon: '👗', description: 'Evening dresses & streetwear sets', matchKeywords: ['vay', 'dam', 'set', 'yem', 'maxi', 'dress'] },
      { id: 'giay-dep-sneaker', label: 'Footwear & Sneakers', icon: '👟', description: 'Athletic shoes, sandals & dress shoes', matchKeywords: ['giay', 'sneaker', 'dep', 'sandal', 'guoc', 'boot', 'shoes'] },
      { id: 'tui-xach-balo', label: 'Bags & Backpacks', icon: '🎒', description: 'Crossbody bags, laptop backpacks & clutches', matchKeywords: ['tui', 'balo', 'vi', 'cap', 'clutch', 'bag', 'backpack'] },
      { id: 'dong-ho-phu-kien', label: 'Watches & Accessories', icon: '⌚', description: 'Eyewear, belts, headwear & jewelry', matchKeywords: ['dong ho', 'kinh', 'non', 'mu', 'that lung', 'nhan', 'vong', 'watch'] },
    ],
  },

  beauty: {
    id: 'beauty',
    name: 'Beauty & Cosmetics',
    icon: '💄',
    badge: 'Authentic',
    defaultShopName: 'Beauty Care Official',
    defaultSlogan: '100% Authentic Cosmetics • Daily Radiance • Expert Consultation',
    defaultHotline: '0977.123.456',
    defaultCurrency: 'VND',
    defaultAccent: 'green',
    footerCategoryTitle: 'Hot Beauty Categories',
    headerCategoryTitle: 'Beauty & Skincare Directory',
    searchSuggestions: [
      'Tone-Up Sunscreen',
      'B5 Recovery Serum',
      'Velvet Matte Lip Tint',
      'Mini Perfume 10ml',
      'Gentle Micellar Cleanser',
    ],
    categories: [
      { id: 'all', label: 'All Beauty', icon: '✨', description: 'Complete skincare & beauty catalog', isSystem: true },
      { id: 'cham-soc-da-mat', label: 'Facial Skincare', icon: '🧴', description: 'Serums, toners, moisturizers & acne care', matchKeywords: ['da mat', 'serum', 'toner', 'kem duong', 'tri mun', 'chong nang', 'skincare'] },
      { id: 'son-moi-trang-diem', label: 'Lipstick & Makeup', icon: '💄', description: 'Lipsticks, foundations, mascara & eyeliners', matchKeywords: ['son', 'phan', 'mascara', 'trang diem', 'makeup', 'chi ke'] },
      { id: 'nuoc-hoa-cao-cap', label: 'Fine Fragrances', icon: '🌸', description: 'Men & women perfumes & essential oils', matchKeywords: ['nuoc hoa', 'perfume', 'tinh dau', 'fragrance'] },
      { id: 'cham-soc-toc-body', label: 'Hair & Body Care', icon: '🛁', description: 'Herbal shampoo, body wash & body lotion', matchKeywords: ['toc', 'dau goi', 'sua tam', 'body', 'duong the', 'hair'] },
      { id: 'thuc-pham-chuc-nang', label: 'Wellness Supplements', icon: '💊', description: 'Collagen, vitamins E/C & skin nutrition', matchKeywords: ['thuc pham', 'collagen', 'vitamin', 'vien uong', 'supplement'] },
      { id: 'dung-cu-lam-dep', label: 'Beauty Tools', icon: '🪞', description: 'Facial brushes, makeup brushes & cotton pads', matchKeywords: ['may rua mat', 'co', 'bong', 'dung cu', 'beauty tool'] },
    ],
  },

  tech: {
    id: 'tech',
    name: 'Electronics & Tech Accessories',
    icon: '📱',
    badge: '1-for-1 Warranty',
    defaultShopName: 'TechMart Digital Mall',
    defaultSlogan: 'Genuine Tech Gear • 1-for-1 Warranty • 2H Express Dispatch',
    defaultHotline: '0966.999.888',
    defaultCurrency: 'VND',
    defaultAccent: 'blue',
    footerCategoryTitle: 'Tech Device Categories',
    headerCategoryTitle: 'Electronics & Tech Directory',
    searchSuggestions: [
      '65W GaN Fast Charger',
      'ANC Noise-Cancelling Earbuds',
      'Wireless Mechanical Keyboard',
      'Ergonomic Mouse',
      'Wi-Fi Security Camera',
    ],
    categories: [
      { id: 'all', label: 'All Tech Devices', icon: '⚡', description: 'Premium tech devices & accessories', isSystem: true },
      { id: 'dien-thoai-tablet', label: 'Phones & Tablets', icon: '📱', description: 'Smartphones, tablets & e-readers', matchKeywords: ['dien thoai', 'iphone', 'samsung', 'tablet', 'ipad', 'may doc sach', 'phone'] },
      { id: 'phu-kien-cap-sac', label: 'Chargers & Power Banks', icon: '🔋', description: 'GaN fast chargers, USB-C cables & MagSafe', matchKeywords: ['sac', 'cap', 'pin', 'du phong', 'gan', 'type-c', 'magsafe', 'charger'] },
      { id: 'tai-nghe-loa-bluetooth', label: 'Headphones & Bluetooth Speakers', icon: '🎧', description: 'TWS earbuds, ANC headphones & portable speakers', matchKeywords: ['tai nghe', 'loa', 'bluetooth', 'tws', 'headphone', 'soundbar', 'speaker'] },
      { id: 'ban-phim-chuot', label: 'Keyboards & Gaming Mice', icon: '⌨️', description: 'Custom mechanical keyboards & silent mice', matchKeywords: ['ban phim', 'chuot', 'keyboard', 'mouse', 'gaming'] },
      { id: 'thiet-bi-smarthome', label: 'SmartHome Devices', icon: '🏠', description: 'Wi-Fi cameras, smart LED lighting & plugs', matchKeywords: ['smarthome', 'camera', 'wifi', 'den', 'o cam', 'thong minh'] },
      { id: 'phu-kien-laptop-pc', label: 'Laptop & PC Accessories', icon: '💻', description: 'USB-C hubs, aluminum stands & protective sleeves', matchKeywords: ['laptop', 'hub', 'gia do', 'balo', 'tan nhiet', 'pc'] },
    ],
  },

  services: {
    id: 'services',
    name: 'Courses & Digital Services',
    icon: '📚',
    badge: 'Instant Activation',
    defaultShopName: 'EduCode Academy & Tools',
    defaultSlogan: 'Level Up Your Skills • Official Software Licenses • 24/7 Support',
    defaultHotline: '0981.234.567',
    defaultCurrency: 'VND',
    defaultAccent: 'purple',
    footerCategoryTitle: 'Digital Services & Courses',
    headerCategoryTitle: 'Courses & Digital Services Directory',
    searchSuggestions: [
      'AI Automation Course',
      'Canva Pro Official Plan',
      'Accounting Software',
      'Brand Logo Design Package',
      'Office 365 License',
    ],
    categories: [
      { id: 'all', label: 'All Services', icon: '💡', description: 'Courses, licensed accounts & digital tools', isSystem: true },
      { id: 'khoa-hoc-online', label: 'Online Courses', icon: '🎓', description: 'Coding, marketing, languages & digital skills', matchKeywords: ['khoa hoc', 'course', 'video', 'hoc', 'dao tao', 'online'] },
      { id: 'tai-khoan-ban-quyen', label: 'VIP Accounts & Software', icon: '🔑', description: 'Canva Pro, Office 365, AI assistants & VPNs', matchKeywords: ['tai khoan', 'canva', 'office', 'chatgpt', 'netflix', 'vip', 'key', 'ban quyen'] },
      { id: 'dich-vu-thiet-ke', label: 'Design & Media Services', icon: '🎨', description: 'Logo design, banners & video editing', matchKeywords: ['thiet ke', 'design', 'logo', 'banner', 'video'] },
      { id: 'cong-cu-marketing-seo', label: 'Marketing & SEO Tools', icon: '📈', description: 'Email outreach, analytics tools & hosting', matchKeywords: ['tool', 'marketing', 'seo', 'email', 'quet', 'traffic'] },
      { id: 'tai-lieu-ebook', label: 'Ebooks & Templates', icon: '📖', description: 'Business templates, slide decks & study guides', matchKeywords: ['ebook', 'tai lieu', 'bieu mau', 'template', 'slide'] },
      { id: 'lap-trinh-source-code', label: 'Source Code & Web Templates', icon: '💻', description: 'Web source code, landing page templates & themes', matchKeywords: ['source code', 'ma nguon', 'web', 'landing page', 'theme'] },
    ],
  },
};

export const INDUSTRY_PRESETS_LIST: IndustryPreset[] = Object.values(INDUSTRY_PRESETS);

export function getIndustryPreset(presetId: string): IndustryPreset {
  return INDUSTRY_PRESETS[presetId] || INDUSTRY_PRESETS.universal;
}

export function getDefaultCategoriesConfig(presetId: string = 'universal'): ProductCategoriesConfig {
  const p = getIndustryPreset(presetId);
  return {
    activePresetId: p.id,
    categories: [...p.categories],
    searchSuggestions: [...p.searchSuggestions],
    footerCategoryTitle: p.footerCategoryTitle,
    headerCategoryTitle: p.headerCategoryTitle,
  };
}
