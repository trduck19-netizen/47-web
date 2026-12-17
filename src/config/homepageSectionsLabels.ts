/**
 * Lightweight VI/EN label bundle for `src/config/homepageSections.ts`.
 * Extracted from `src/locales/en.json` (`homepageSectionsModule`)
 * so server bundles (`functions/_worker.ts`, `/api/homepage-sections`) do not pull ~710 KB
 * of full frontend locale JSON into `dist/_worker.js`.
 */

export const HOMEPAGE_SECTIONS_EN_LOCALE = {
  homepageSectionsModule: {
    newSubsection: 'New Subsection',
    groups: {
      navigation: 'Navigation Bar',
      shortcuts: 'Quick Service Shortcuts',
      shortcutsRegistry: 'Quick Shortcuts',
      categories: 'Mall Category Tabs',
      categoriesRegistry: 'Category Tabs',
      sorting: 'Product Sorting Controls',
      sortingRegistry: 'Sorting Bar',
      custom: 'Custom Group',
      customItems: 'Custom Items',
      shortcutsShort: 'Quick Shortcuts',
    },
    sections: {
      top_announcement: {
        name: 'Top Announcement Bar',
        description: 'Announcement bar pinned at the very top of the storefront, displaying promotional notices, hotline, and mall status.',
      },
      main_hero_banner: {
        name: 'Hero Banner Carousel',
        description: 'Hero banner carousel located directly below the search bar, highlighting headline shopping campaigns and major deals.',
      },
      categories_grid: {
        name: 'Categories Grid',
        description: 'Category grid situated directly below the hero banner, providing quick navigation to fashion, beauty, and digital goods.',
      },
      flash_sale: {
        name: 'Flash Sale',
        description: 'Flash sale section positioned in the center of the homepage, featuring real-time countdown and heavily discounted products.',
      },
      vouchers_section: {
        name: 'Vouchers & Discounts',
        description: 'Voucher promotional banner located after Flash Sale, featuring Digital Platform Vouchers and Store Vouchers across the marketplace.',
      },
      games_and_codes: {
        name: 'Game Zone & Giftcodes',
        description: 'Multi-industry merchandise showcase in the page body, categorizing physical goods, digital accounts, and licensed games.',
      },
      news_section: {
        name: 'News & Articles',
        description: 'Featured news section positioned near the footer, highlighting event updates, gaming articles, and shopping guides.',
      },
      floating_notification: {
        name: 'Floating Giftcode Notification',
        description: 'Floating popup pinned to the corner of the screen, showcasing real-time order alerts and enabling quick code copying.',
      },
      footer: {
        name: 'Footer',
        description: 'Four-column footer anchored at the bottom of the page, presenting platform credentials, escrow policy, and support links.',
      },
    },
    subsections: {
      nav_home: {
        name: 'Mall Home',
        description: 'Navigation link to {brandName} marketplace homepage.',
      },
      nav_store: {
        name: 'Multi-Industry Store',
        description: 'Navigation link to multi-industry official stores and products.',
      },
      nav_seller: {
        name: 'Seller Center',
        description: 'Portal access for seller management and vendor onboarding.',
      },
      nav_account: {
        name: 'Account & Wallet',
        description: 'Access user profile, {coreUnit} wallet balance, and transaction history.',
      },
      nav_game_zone: {
        name: 'Game Zone',
        description: 'Quick link to the licensed 593-game portal and game catalog.',
      },
      nav_missions: {
        name: 'Missions',
        description: 'Daily check-in quests and {coreUnit} reward center.',
      },
      nav_telegram: {
        name: 'Telegram',
        description: 'Connect to Telegram gaming community and instant notification bot.',
      },
      nav_a_z: {
        name: 'A-Z Index',
        description: 'Comprehensive alphabetical directory of all licensed games.',
      },
      nav_submit_code: {
        name: 'Submit Code',
        description: 'Action button to contribute community giftcodes and earn rewards.',
      },
      shortcut_instant_delivery: {
        name: 'Instant Delivery 0s',
        description: 'Quick shortcut to view auto-delivered digital codes and orders.',
      },
      shortcut_courier_shipping: {
        name: 'Courier Shipping',
        description: 'Quick shortcut scrolling down to physical courier-shipped goods.',
      },
      shortcut_protection_168h: {
        name: '48h / 168h Protection',
        description: 'Shortcut to Core Wallet escrow policy: 48h for digital goods and 168h for physical parcels.',
      },
      shortcut_digital_deals: {
        name: 'Digital Deals',
        description: 'Quick shortcut filtering instant 0s digital product deals.',
      },
      shortcut_deal_hunter: {
        name: 'Price Hunter',
        description: 'Quick shortcut to multi-platform deal and link price hunter.',
      },
      shortcut_telegram_bot: {
        name: 'Telegram Bot',
        description: 'Quick shortcut to 24/7 automated shopping via Telegram Bot.',
      },
      shortcut_open_shop: {
        name: 'Open Free Shop',
        description: 'Quick shortcut to Seller Center to launch a free digital storefront.',
      },
      shortcut_vietqr_topup: {
        name: 'VietQR Topup',
        description: 'Quick shortcut to bank transfer topup via standard VietQR.',
      },
      shortcut_lucky_wheel: {
        name: 'Lucky Wheel',
        description: 'Shortcut to lucky spin wheel for winning {coreUnit} coins and prizes.',
      },
      shortcut_vouchers: {
        name: 'Vouchers & Coupons',
        description: 'Shortcut to platform coupon vault and multi-tier discount vouchers.',
      },
      shortcut_game_zone: {
        name: 'Game Zone',
        description: 'Shortcut to licensed game portal and free giftcode giveaways.',
      },
      shortcut_support_247: {
        name: '24/7 Support',
        description: 'Shortcut to 24/7 customer care and dispute resolution hotline.',
      },
      cat_all: {
        name: 'All Categories',
        description: 'Category tab displaying all products across all mall industries.',
      },
      cat_software_keys: {
        name: 'Software & License Keys',
        description: 'Filter tab for licensed software, Windows/Office/VPN keys, and instant activations.',
      },
      cat_ai_tools: {
        name: 'AI Accounts & Pro Tools',
        description: 'Filter tab for AI accounts (ChatGPT, Claude, Gemini, Cursor) and Pro SaaS tools.',
      },
      cat_agent_resources: {
        name: 'API, Proxy & Agent Resources',
        description: 'Filter tab for API credits, proxies, tokens, MCP, and AI Agent consumables.',
      },
      cat_code_templates: {
        name: 'Source Code, Bots & Scripts',
        description: 'Filter tab for source code, automation bots, scripts, plugins, and web themes.',
      },
      cat_work_templates: {
        name: 'Notion, Excel & Work Templates',
        description: 'Filter tab for Notion, Excel/Sheets templates, decks, resumes, and prompt packs.',
      },
      cat_design_media: {
        name: 'Design, Graphics & Media',
        description: 'Filter tab for UI/Figma kits, PSD assets, fonts, presets, audio, and video media.',
      },
      cat_ebooks_courses: {
        name: 'Courses, Ebooks & Guides',
        description: 'Filter tab for online courses, PDF ebooks, handbooks, and learning guides.',
      },
      cat_vouchers_cards: {
        name: 'Vouchers, Top-Up & Giftcodes',
        description: 'Filter tab for e-vouchers, top-up cards, gift cards, and digital giftcodes.',
      },
      cat_tickets_vip: {
        name: 'Event Tickets, VIP & Entertainment',
        description: 'Filter tab for digital event tickets, VIP streaming subscriptions, and entertainment.',
      },
      cat_other_digital: {
        name: 'Other Digital Goods',
        description: 'Filter tab for online services, digital utilities, and other digital goods.',
      },
      cat_fashion: {
        name: 'Fashion & Accessories',
        description: 'Filter tab for apparel, footwear, bags, and fashion accessories.',
      },
      cat_beauty: {
        name: 'Beauty & Cosmetics',
        description: 'Filter tab for skincare, cosmetics, and premium perfumes.',
      },
      cat_tech: {
        name: 'Digital Tech & Gadgets',
        description: 'Filter tab for mobile devices, charging gear, audio, and PC peripherals.',
      },
      sort_bar: {
        name: 'Sorting Bar (Newest / Best Selling)',
        description: 'Toggle controls for sorting products by Newest arrival or Best Selling.',
      },
    },
  },
} as const;

// Export English fallback bundle for VI key compatibility with zero Vietnamese diacritics in TS source.
export const HOMEPAGE_SECTIONS_VI_LOCALE = HOMEPAGE_SECTIONS_EN_LOCALE;
