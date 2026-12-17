/**
 * ============================================================================
 * HOMEPAGE SECTIONS & SUBSECTIONS REGISTRY
 * ============================================================================
 *
 * EXTENSIBILITY GUIDE — ADDING A NEW SECTION OR SUBSECTION TO THE HOMEPAGE:
 *
 * 1. ADD A MAJOR SECTION:
 *    - Append an object to `HOMEPAGE_SECTIONS_REGISTRY` below:
 *      {
 *        id: 'section_slug',
 *        nameVi: 'Section Name',
 *        nameEn: 'English Name',
 *        descriptionVi: 'One-sentence description of function and position...',
 *        descriptionEn: 'One sentence description of function and position...',
 *        defaultEnabled: true,
 *        defaultOrder: 10,
 *        icon: 'LayoutGrid',
 *      }
 *
 * 2. ADD A SUBSECTION:
 *    - Append an object to `HOMEPAGE_SUBSECTIONS_REGISTRY` below:
 *      {
 *        id: 'shortcut_zalo_support',                      // Unique subsection ID
 *        parentId: 'categories_grid',                      // Parent major section ID
 *        group: 'shortcuts',                               // Group key (navigation | shortcuts | categories | sorting)
 *        groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi, // Group display label (VI fallback)
 *        groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en, // Group display label (EN)
 *        nameVi: 'Zalo Support',                           // Display name (VI fallback)
 *        nameEn: 'Zalo Support',                           // Display name (EN)
 *        descriptionVi: 'Shortcut to Zalo consultation...',// Description (VI fallback)
 *        descriptionEn: 'Shortcut to Zalo consultation...',// Description (EN)
 *        defaultEnabled: true,                             // Default visibility (true = Visible, false = Hidden)
 *        defaultOrder: 9,                                  // Default sort order within its group
 *        icon: 'MessageCircle',                            // Lucide icon name
 *      }
 *
 * 3. AUTOMATIC HANDLING (ZERO BACKEND/ADMIN BOILERPLATE):
 *    - Automatically renders an Enable/Disable toggle in the Admin Portal (under the expanded parent section).
 *    - Automatically renders Move Up/Down ordering controls within its group.
 *    - Automatically persists and syncs via API and D1 (`system_settings`, key `homepage_sections`).
 *    - Enforces cascading visibility: disabling a parent hides all child subsections; enabling shows only enabled children.
 *
 * 4. STOREFRONT USAGE (UniversalMallView / App):
 *    - Guard subsection components with:
 *      {isSubsectionEnabled('categories_grid', 'shortcut_zalo_support') && <ZaloSupportShortcut />}
 * ============================================================================
 */

import {
  HOMEPAGE_SECTIONS_VI_LOCALE as viLocale,
  HOMEPAGE_SECTIONS_EN_LOCALE as enLocale,
} from './homepageSectionsLabels';

export const SUBSECTION_GROUP_NAMES = {
  navigation: {
    vi: viLocale.homepageSectionsModule.groups.navigation, // "Navigation Bar"
    en: enLocale.homepageSectionsModule.groups.navigation, // "Navigation Bar"
  },
  shortcuts: {
    vi: viLocale.homepageSectionsModule.groups.shortcutsRegistry, // "Quick Shortcuts"
    en: enLocale.homepageSectionsModule.groups.shortcutsRegistry, // "Quick Shortcuts"
  },
  categories: {
    vi: viLocale.homepageSectionsModule.groups.categoriesRegistry, // "Category Tabs"
    en: enLocale.homepageSectionsModule.groups.categoriesRegistry, // "Category Tabs"
  },
  sorting: {
    vi: viLocale.homepageSectionsModule.groups.sortingRegistry, // "Sorting Bar"
    en: enLocale.homepageSectionsModule.groups.sortingRegistry, // "Sorting Bar"
  },
  custom: {
    vi: viLocale.homepageSectionsModule.groups.custom, // "Custom Group"
    en: enLocale.homepageSectionsModule.groups.custom, // "Custom Group"
  },
  customItems: {
    vi: viLocale.homepageSectionsModule.groups.customItems, // "Custom Items"
    en: enLocale.homepageSectionsModule.groups.customItems, // "Custom Items"
  },
} as const;

export interface HomepageSectionDefinition {
  id: string;
  nameVi: string;
  nameEn: string;
  descriptionVi: string;
  descriptionEn: string;
  defaultEnabled: boolean;
  defaultOrder: number;
  icon: string;
  // Extended customizable fields (Phase 1/3 & 2/3)
  internal_name?: string;
  title_vi?: string;
  title_en?: string;
  link_url?: string;
  link_type?: 'internal' | 'system' | 'external';
  link_target?: '_self' | '_blank';
  description_vi?: string;
  description_en?: string;
  badge_vi?: string;
  badge_en?: string;
  image_url?: string;
  image_alt_vi?: string;
  image_alt_en?: string;
  image_compression_status?: 'uncompressed' | 'compressing' | 'compressed' | 'original_fallback' | 'failed';
  image_original_size?: number;
  image_compressed_size?: number;
  image_compression_error?: string;
}

export interface HomepageSubsectionDefinition {
  id: string;
  parentId: string;
  group: 'navigation' | 'shortcuts' | 'categories' | 'sorting' | string;
  groupNameVi: string;
  groupNameEn: string;
  nameVi: string;
  nameEn: string;
  descriptionVi: string;
  descriptionEn: string;
  defaultEnabled: boolean;
  defaultOrder: number;
  icon?: string;
  // Extended customizable fields
  internal_name?: string;
  title_vi?: string;
  title_en?: string;
  link_url?: string;
  link_type?: 'internal' | 'system' | 'external';
  link_target?: '_self' | '_blank';
  description_vi?: string;
  description_en?: string;
  badge_vi?: string;
  badge_en?: string;
  is_custom?: boolean;
  // Extended image metadata fields (Phase 2/3 - Group 1)
  image_url?: string;
  image_alt_vi?: string;
  image_alt_en?: string;
  image_compression_status?: 'uncompressed' | 'compressing' | 'compressed' | 'original_fallback' | 'failed';
  image_original_size?: number;
  image_compressed_size?: number;
  image_compression_error?: string;
}

export interface HomepageSubsectionState {
  id: string;
  parentId: string;
  group: string;
  enabled: boolean;
  order: number;
  nameVi?: string;
  nameEn?: string;
  descriptionVi?: string;
  descriptionEn?: string;
  groupNameVi?: string;
  groupNameEn?: string;
  icon?: string;
  // Extended customizable fields (Group 1)
  internal_name?: string;
  title_vi?: string;
  title_en?: string;
  link_url?: string;
  link_type?: 'internal' | 'system' | 'external';
  link_target?: '_self' | '_blank';
  description_vi?: string;
  description_en?: string;
  badge_vi?: string;
  badge_en?: string;
  is_custom?: boolean;
  // Extended image metadata fields (Phase 2/3 - Group 1)
  image_url?: string;
  image_alt_vi?: string;
  image_alt_en?: string;
  image_compression_status?: 'uncompressed' | 'compressing' | 'compressed' | 'original_fallback' | 'failed';
  image_original_size?: number;
  image_compressed_size?: number;
  image_compression_error?: string;
}

export type HomepageSubsectionConfig = HomepageSubsectionState & Partial<HomepageSubsectionDefinition>;

export interface HomepageSectionState {
  id: string;
  enabled: boolean;
  order: number;
  nameVi?: string;
  nameEn?: string;
  descriptionVi?: string;
  descriptionEn?: string;
  icon?: string;
  subsections?: HomepageSubsectionState[];
  // Extended customizable fields (Group 1)
  internal_name?: string;
  title_vi?: string;
  title_en?: string;
  link_url?: string;
  link_type?: 'internal' | 'system' | 'external';
  link_target?: '_self' | '_blank';
  description_vi?: string;
  description_en?: string;
  badge_vi?: string;
  badge_en?: string;
  // Extended image metadata fields (Phase 2/3 - Group 1)
  image_url?: string;
  image_alt_vi?: string;
  image_alt_en?: string;
  image_compression_status?: 'uncompressed' | 'compressing' | 'compressed' | 'original_fallback' | 'failed';
  image_original_size?: number;
  image_compressed_size?: number;
  image_compression_error?: string;
  /** Marked true once an admin explicitly saves post-PLAN-04 deduplication settings. */
  dedup_v1_preserved?: boolean;
}

export type HomepageSectionConfig = HomepageSectionState & Partial<HomepageSectionDefinition> & {
  subsections?: HomepageSubsectionConfig[];
};

/**
 * Core Universal Mall homepage sections registry
 */
export const HOMEPAGE_SECTIONS_REGISTRY: readonly HomepageSectionDefinition[] = [
  {
    id: 'top_announcement',
    nameVi: 'Top Announcement Bar',
    nameEn: 'Top Announcement Bar',
    descriptionVi: 'Announcement bar pinned at the very top of the storefront, displaying promotional notices, hotline, and mall status.',
    descriptionEn: 'Announcement bar pinned at the very top of the storefront, displaying promotional notices, hotline, and mall status.',
    defaultEnabled: true,
    defaultOrder: 1,
    icon: 'Megaphone',
  },
  {
    id: 'main_hero_banner',
    nameVi: 'Hero Banner Carousel',
    nameEn: 'Hero Banner Carousel',
    descriptionVi: 'Hero banner carousel located directly below the search bar, highlighting headline shopping campaigns and major deals.',
    descriptionEn: 'Hero banner carousel located directly below the search bar, highlighting headline shopping campaigns and major deals.',
    defaultEnabled: true,
    defaultOrder: 2,
    icon: 'SlidersHorizontal',
  },
  {
    id: 'categories_grid',
    nameVi: 'Categories Grid',
    nameEn: 'Categories Grid',
    descriptionVi: 'Category grid situated directly below the hero banner, providing quick navigation to fashion, beauty, and digital goods.',
    descriptionEn: 'Category grid situated directly below the hero banner, providing quick navigation to fashion, beauty, and digital goods.',
    defaultEnabled: true,
    defaultOrder: 3,
    icon: 'LayoutGrid',
  },
  {
    id: 'flash_sale',
    nameVi: 'Flash Sale',
    nameEn: 'Flash Sale',
    descriptionVi: 'Flash sale section positioned in the center of the homepage, featuring real-time countdown and heavily discounted products.',
    descriptionEn: 'Flash sale section positioned in the center of the homepage, featuring real-time countdown and heavily discounted products.',
    defaultEnabled: true,
    defaultOrder: 4,
    icon: 'Flame',
  },
  {
    id: 'vouchers_section',
    nameVi: 'Vouchers & Discounts',
    nameEn: 'Vouchers & Discounts',
    descriptionVi: 'Voucher promotional banner located after Flash Sale, featuring Digital Platform Vouchers and Store Vouchers across the marketplace.',
    descriptionEn: 'Voucher promotional banner located after Flash Sale, featuring Digital Platform Vouchers and Store Vouchers across the marketplace.',
    defaultEnabled: false,
    defaultOrder: 5,
    icon: 'Ticket',
  },
  {
    id: 'featured_stores_strip',
    nameVi: 'Featured Stores & Partners (Sponsored)',
    nameEn: 'Featured Stores & Partners (Sponsored)',
    descriptionVi: 'Horizontal strip of up to 6 verified featured stores and sponsored partners right above the main product shelf.',
    descriptionEn: 'Horizontal strip of up to 6 verified featured stores and sponsored partners right above the main product shelf.',
    defaultEnabled: true,
    defaultOrder: 6,
    icon: 'Sparkles',
  },
  {
    id: 'games_and_codes',
    nameVi: 'Game Zone & Giftcodes',
    nameEn: 'Game Zone & Giftcodes',
    descriptionVi: 'Multi-industry merchandise showcase in the page body, categorizing physical goods, digital accounts, and licensed games.',
    descriptionEn: 'Multi-industry merchandise showcase in the page body, categorizing physical goods, digital accounts, and licensed games.',
    defaultEnabled: false,
    defaultOrder: 7,
    icon: 'Gamepad2',
  },
  {
    id: 'news_section',
    nameVi: 'News & Articles',
    nameEn: 'News & Articles',
    descriptionVi: 'Retired legacy news section.',
    descriptionEn: 'Retired legacy news section.',
    defaultEnabled: false,
    defaultOrder: 8,
    icon: 'Newspaper',
  },
  {
    id: 'floating_notification',
    nameVi: 'Floating Giftcode Notification',
    nameEn: 'Floating Giftcode Notification',
    descriptionVi: 'Floating popup pinned to the corner of the screen, showcasing real-time order alerts and enabling quick code copying.',
    descriptionEn: 'Floating popup pinned to the corner of the screen, showcasing real-time order alerts and enabling quick code copying.',
    defaultEnabled: true,
    defaultOrder: 9,
    icon: 'BellRing',
  },
  {
    id: 'footer',
    nameVi: 'Footer',
    nameEn: 'Footer',
    descriptionVi: 'Four-column footer anchored at the bottom of the page, presenting platform credentials, escrow policy, and support links.',
    descriptionEn: 'Four-column footer anchored at the bottom of the page, presenting platform credentials, escrow policy, and support links.',
    defaultEnabled: true,
    defaultOrder: 10,
    icon: 'PanelBottom',
  },
] as const;

/**
 * Core Universal Mall homepage subsections registry
 */
export const HOMEPAGE_SUBSECTIONS_REGISTRY: readonly HomepageSubsectionDefinition[] = [
  // ==========================================================================
  // GROUP 1: TOP NAVIGATION BAR (9 SUBSECTIONS - Parent: top_announcement)
  // ==========================================================================
  {
    id: 'nav_home',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_home.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_home.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_home.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_home.description,
    defaultEnabled: true,
    defaultOrder: 1,
    icon: 'Store',
  },
  {
    id: 'nav_store',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_store.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_store.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_store.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_store.description,
    defaultEnabled: true,
    defaultOrder: 2,
    icon: 'ShoppingBag',
  },
  {
    id: 'nav_seller',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_seller.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_seller.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_seller.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_seller.description,
    defaultEnabled: true,
    defaultOrder: 3,
    icon: 'Store',
  },
  {
    id: 'nav_account',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_account.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_account.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_account.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_account.description,
    defaultEnabled: true,
    defaultOrder: 4,
    icon: 'User',
  },
  {
    id: 'nav_game_zone',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_game_zone.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_game_zone.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_game_zone.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_game_zone.description,
    defaultEnabled: true,
    defaultOrder: 5,
    icon: 'Sparkles',
  },
  {
    id: 'nav_missions',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_missions.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_missions.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_missions.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_missions.description,
    defaultEnabled: true,
    defaultOrder: 6,
    icon: 'Trophy',
  },
  {
    id: 'nav_telegram',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_telegram.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_telegram.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_telegram.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_telegram.description,
    defaultEnabled: true,
    defaultOrder: 7,
    icon: 'Send',
  },
  {
    id: 'nav_a_z',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_a_z.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_a_z.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_a_z.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_a_z.description,
    defaultEnabled: false,
    defaultOrder: 8,
    icon: 'List',
  },
  {
    id: 'nav_submit_code',
    parentId: 'top_announcement',
    group: 'navigation',
    groupNameVi: SUBSECTION_GROUP_NAMES.navigation.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.navigation.en,
    nameVi: viLocale.homepageSectionsModule.subsections.nav_submit_code.name,
    nameEn: enLocale.homepageSectionsModule.subsections.nav_submit_code.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.nav_submit_code.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.nav_submit_code.description,
    defaultEnabled: false,
    defaultOrder: 9,
    icon: 'Plus',
  },

  // ==========================================================================
  // GROUP 2: QUICK SERVICE SHORTCUTS (4 NON-DUPLICATE DIGITAL DEFAULTS + 8 HIDDEN - Parent: categories_grid)
  // ==========================================================================
  {
    id: 'shortcut_protection_168h',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_protection_168h.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_protection_168h.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_protection_168h.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_protection_168h.description,
    defaultEnabled: true,
    defaultOrder: 1,
    icon: 'ShieldCheck',
  },
  {
    id: 'shortcut_digital_deals',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_digital_deals.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_digital_deals.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_digital_deals.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_digital_deals.description,
    defaultEnabled: true,
    defaultOrder: 2,
    icon: 'Sparkles',
  },
  {
    id: 'shortcut_vouchers',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_vouchers.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_vouchers.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_vouchers.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_vouchers.description,
    defaultEnabled: true,
    defaultOrder: 3,
    icon: 'Ticket',
  },
  {
    id: 'shortcut_deal_hunter',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_deal_hunter.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_deal_hunter.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_deal_hunter.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_deal_hunter.description,
    defaultEnabled: true,
    defaultOrder: 4,
    icon: 'Tag',
  },
  {
    id: 'shortcut_instant_delivery',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_instant_delivery.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_instant_delivery.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_instant_delivery.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_instant_delivery.description,
    defaultEnabled: false,
    defaultOrder: 5,
    icon: 'Zap',
  },
  {
    id: 'shortcut_telegram_bot',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_telegram_bot.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_telegram_bot.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_telegram_bot.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_telegram_bot.description,
    defaultEnabled: false,
    defaultOrder: 6,
    icon: 'Send',
  },
  {
    id: 'shortcut_open_shop',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_open_shop.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_open_shop.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_open_shop.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_open_shop.description,
    defaultEnabled: false,
    defaultOrder: 7,
    icon: 'Store',
  },
  {
    id: 'shortcut_support_247',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_support_247.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_support_247.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_support_247.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_support_247.description,
    defaultEnabled: false,
    defaultOrder: 8,
    icon: 'Headphones',
  },
  {
    id: 'shortcut_courier_shipping',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_courier_shipping.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_courier_shipping.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_courier_shipping.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_courier_shipping.description,
    defaultEnabled: false,
    defaultOrder: 9,
    icon: 'Truck',
  },
  {
    id: 'shortcut_lucky_wheel',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_lucky_wheel.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_lucky_wheel.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_lucky_wheel.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_lucky_wheel.description,
    defaultEnabled: false,
    defaultOrder: 10,
    icon: 'CircleDot',
  },
  {
    id: 'shortcut_vietqr_topup',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_vietqr_topup.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_vietqr_topup.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_vietqr_topup.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_vietqr_topup.description,
    defaultEnabled: false,
    defaultOrder: 11,
    icon: 'CreditCard',
  },
  {
    id: 'shortcut_game_zone',
    parentId: 'categories_grid',
    group: 'shortcuts',
    groupNameVi: SUBSECTION_GROUP_NAMES.shortcuts.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.shortcuts.en,
    nameVi: viLocale.homepageSectionsModule.subsections.shortcut_game_zone.name,
    nameEn: enLocale.homepageSectionsModule.subsections.shortcut_game_zone.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.shortcut_game_zone.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.shortcut_game_zone.description,
    defaultEnabled: false,
    defaultOrder: 12,
    icon: 'Gamepad2',
  },

  // ==========================================================================
  // GROUP 3: MALL CATEGORY TABS (ALL + 10 DIGITAL DEFAULTS + 3 HIDDEN PHYSICAL - Parent: categories_grid)
  // ==========================================================================
  {
    id: 'cat_all',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_all.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_all.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_all.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_all.description,
    defaultEnabled: true,
    defaultOrder: 1,
    icon: 'Package',
  },
  {
    id: 'cat_software_keys',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_software_keys.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_software_keys.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_software_keys.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_software_keys.description,
    defaultEnabled: true,
    defaultOrder: 2,
    icon: 'KeyRound',
  },
  {
    id: 'cat_ai_tools',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_ai_tools.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_ai_tools.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_ai_tools.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_ai_tools.description,
    defaultEnabled: true,
    defaultOrder: 3,
    icon: 'Sparkles',
  },
  {
    id: 'cat_agent_resources',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_agent_resources.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_agent_resources.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_agent_resources.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_agent_resources.description,
    defaultEnabled: true,
    defaultOrder: 4,
    icon: 'Bot',
  },
  {
    id: 'cat_code_templates',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_code_templates.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_code_templates.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_code_templates.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_code_templates.description,
    defaultEnabled: true,
    defaultOrder: 5,
    icon: 'Code2',
  },
  {
    id: 'cat_work_templates',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_work_templates.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_work_templates.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_work_templates.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_work_templates.description,
    defaultEnabled: true,
    defaultOrder: 6,
    icon: 'FileSpreadsheet',
  },
  {
    id: 'cat_design_media',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_design_media.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_design_media.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_design_media.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_design_media.description,
    defaultEnabled: true,
    defaultOrder: 7,
    icon: 'Palette',
  },
  {
    id: 'cat_ebooks_courses',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_ebooks_courses.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_ebooks_courses.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_ebooks_courses.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_ebooks_courses.description,
    defaultEnabled: true,
    defaultOrder: 8,
    icon: 'BookOpen',
  },
  {
    id: 'cat_vouchers_cards',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_vouchers_cards.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_vouchers_cards.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_vouchers_cards.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_vouchers_cards.description,
    defaultEnabled: true,
    defaultOrder: 9,
    icon: 'TicketPercent',
  },
  {
    id: 'cat_tickets_vip',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_tickets_vip.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_tickets_vip.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_tickets_vip.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_tickets_vip.description,
    defaultEnabled: true,
    defaultOrder: 10,
    icon: 'Crown',
  },
  {
    id: 'cat_other_digital',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_other_digital.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_other_digital.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_other_digital.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_other_digital.description,
    defaultEnabled: true,
    defaultOrder: 11,
    icon: 'Layers',
  },
  {
    id: 'cat_fashion',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_fashion.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_fashion.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_fashion.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_fashion.description,
    defaultEnabled: false,
    defaultOrder: 12,
    icon: 'Shirt',
  },
  {
    id: 'cat_beauty',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_beauty.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_beauty.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_beauty.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_beauty.description,
    defaultEnabled: false,
    defaultOrder: 13,
    icon: 'Sparkles',
  },
  {
    id: 'cat_tech',
    parentId: 'categories_grid',
    group: 'categories',
    groupNameVi: SUBSECTION_GROUP_NAMES.categories.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.categories.en,
    nameVi: viLocale.homepageSectionsModule.subsections.cat_tech.name,
    nameEn: enLocale.homepageSectionsModule.subsections.cat_tech.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.cat_tech.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.cat_tech.description,
    defaultEnabled: false,
    defaultOrder: 14,
    icon: 'Smartphone',
  },

  // ==========================================================================
  // GROUP 4: PRODUCT SORTING BAR (1 SUBSECTION - Parent: categories_grid)
  // ==========================================================================
  {
    id: 'sort_bar',
    parentId: 'categories_grid',
    group: 'sorting',
    groupNameVi: SUBSECTION_GROUP_NAMES.sorting.vi,
    groupNameEn: SUBSECTION_GROUP_NAMES.sorting.en,
    nameVi: viLocale.homepageSectionsModule.subsections.sort_bar.name,
    nameEn: enLocale.homepageSectionsModule.subsections.sort_bar.name,
    descriptionVi: viLocale.homepageSectionsModule.subsections.sort_bar.description,
    descriptionEn: enLocale.homepageSectionsModule.subsections.sort_bar.description,
    defaultEnabled: true,
    defaultOrder: 1,
    icon: 'ArrowUpDown',
  },
] as const;

/**
 * Valid section IDs for O(1) lookup validation
 */
export const VALID_HOMEPAGE_SECTION_IDS = new Set<string>(
  HOMEPAGE_SECTIONS_REGISTRY.map((sec) => sec.id)
);

export const VALID_HOMEPAGE_SUBSECTION_IDS = new Set<string>(
  HOMEPAGE_SUBSECTIONS_REGISTRY.map((sub) => sub.id)
);

const DEPRECATED_LEGACY_CATEGORY_SUBSECTION_IDS = new Set<string>([
  'cat_software_ai',
  'cat_accounts_keys',
  'cat_evouchers',
  'cat_services',
  'cat_gaming',
  'cat_agent_consumables',
  'cat_entertainment',
]);

/**
 * Return the default subsections for a given parent section ID
 */
export function getDefaultSubsectionsForParent(parentId: string): HomepageSubsectionConfig[] {
  return HOMEPAGE_SUBSECTIONS_REGISTRY
    .filter((sub) => sub.parentId === parentId)
    .map((sub) => ({
      ...sub,
      enabled: sub.defaultEnabled,
      order: sub.defaultOrder,
    }))
    .sort((a, b) => a.order - b.order);
}

/**
 * Return the full default homepage configuration (including major sections and subsections)
 */
export function getDefaultHomepageSectionsState(): HomepageSectionConfig[] {
  return HOMEPAGE_SECTIONS_REGISTRY.map((sec) => ({
    ...sec,
    enabled: sec.defaultEnabled,
    order: sec.defaultOrder,
    subsections: getDefaultSubsectionsForParent(sec.id),
  }));
}

/**
 * Built-in system pages available for quick link selection in the Admin Portal
 */
export interface SystemPageOption {
  value: string;
  labelVi: string;
  labelEn: string;
  category: 'core' | 'catalog' | 'services' | 'account' | 'legal';
}

export const SYSTEM_PAGE_OPTIONS: readonly SystemPageOption[] = [
  { value: '/', labelVi: 'Mall Homepage', labelEn: 'Mall Homepage', category: 'core' },
  { value: '/store', labelVi: 'Multi-Industry Store', labelEn: 'Multi-Industry Store', category: 'core' },
  { value: '/seller', labelVi: 'Seller Portal (/seller)', labelEn: 'Seller Portal (/seller)', category: 'core' },
  { value: '/giveaways', labelVi: 'VIP Giveaways', labelEn: 'VIP Giveaways', category: 'catalog' },
  { value: '/utilities', labelVi: 'Digital Utilities', labelEn: 'Digital Utilities', category: 'services' },
  { value: '/missions', labelVi: 'Mission Center', labelEn: 'Mission Center', category: 'services' },
  { value: '/telegram', labelVi: 'Telegram Community', labelEn: 'Telegram Community', category: 'services' },
  { value: '#/profile', labelVi: 'User Profile & Wallet', labelEn: 'User Profile & Wallet', category: 'account' },
  { value: '#/orders', labelVi: 'My Orders & Vault (0s)', labelEn: 'My Orders & Vault (0s)', category: 'account' },
  { value: '#/vouchers', labelVi: 'Platform & Shop Vouchers', labelEn: 'Platform & Shop Vouchers', category: 'services' },
  { value: '#/spin', labelVi: 'Lucky Wheel Spin', labelEn: 'Lucky Wheel Spin', category: 'services' },
  { value: '#/guarantee', labelVi: '168H Escrow Protection', labelEn: '168H Escrow Protection', category: 'legal' },
  { value: '#/terms', labelVi: 'Terms of Service', labelEn: 'Terms of Service', category: 'legal' },
  { value: '#/privacy', labelVi: 'Privacy Policy', labelEn: 'Privacy Policy', category: 'legal' },
];

const VALID_INTERNAL_PREFIXES = [
  '/',
  '/store',
  '/seller',
  '/seller-center',
  '/game',
  '/news',
  '/giveaways',
  '/utilities',
  '/missions',
  '/telegram',
  '/san-gia',
  '#/profile',
  '#/orders',
  '#/vouchers',
  '#/spin',
  '#/guarantee',
  '#/terms',
  '#/privacy',
  '#/cart',
  '#/security',
  '#/help',
  '/download',
  '/auth',
  '/admin',
];

/**
 * Validate a section or subsection link URL
 */
export function validateLinkUrl(url?: string, type: 'internal' | 'system' | 'external' = 'internal'): {
  valid: boolean;
  warning?: string;
  isUnknownRoute?: boolean;
} {
  if (!url || !url.trim()) return { valid: true };
  const trimmed = url.trim();
  if (type === 'external') {
    if (!/^https?:\/\//i.test(trimmed)) {
      return { valid: false, warning: 'External links must start with http:// or https://' };
    }
    return { valid: true };
  }
  if (type === 'internal' || type === 'system') {
    if (!trimmed.startsWith('/') && !trimmed.startsWith('#')) {
      return { valid: false, warning: 'Internal links must start with "/" or "#"' };
    }
    const isKnownSystemPage = SYSTEM_PAGE_OPTIONS.some((opt) => opt.value === trimmed);
    const matchesPrefix = VALID_INTERNAL_PREFIXES.some((prefix) =>
      prefix === '/' ? trimmed === '/' : trimmed.startsWith(prefix)
    );
    if (!isKnownSystemPage && !matchesPrefix) {
      return {
        valid: true,
        warning: 'This internal route may not exist on the platform yet. Please verify the path.',
        isUnknownRoute: true,
      };
    }
    return { valid: true };
  }
  return { valid: true };
}

const PLAN04_LEGACY_DUPLICATE_SHORTCUT_IDS = new Set([
  'shortcut_instant_delivery',
  'shortcut_telegram_bot',
  'shortcut_open_shop',
  'shortcut_support_247',
]);

function hasCustomHomepageItemOverride(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  return Boolean(
    String(item.link_url || '').trim() ||
      String(item.title_vi || '').trim() ||
      String(item.title_en || '').trim() ||
      String(item.badge_vi || '').trim() ||
      String(item.badge_en || '').trim() ||
      String(item.image_url || '').trim()
  );
}

/**
 * Safely merge persisted D1 subsection configuration with the source registry.
 * Preserves extended customizable fields and admin-created custom subsections (`is_custom: true`).
 */
export function mergeSubsectionsConfig(
  parentId: string,
  savedSubsections: any,
  parentDedupPreserved = false
): HomepageSubsectionConfig[] {
  const registeredDefs = HOMEPAGE_SUBSECTIONS_REGISTRY.filter((s) => s.parentId === parentId);

  if (!Array.isArray(savedSubsections) || savedSubsections.length === 0) {
    return getDefaultSubsectionsForParent(parentId);
  }

  const savedMap = new Map<string, any>();
  const customItems: HomepageSubsectionConfig[] = [];

  savedSubsections.forEach((item, index) => {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') return;
    if (!item.is_custom && DEPRECATED_LEGACY_CATEGORY_SUBSECTION_IDS.has(item.id)) return;
    const isCustom = Boolean(item.is_custom || item.id.startsWith('custom_') || !VALID_HOMEPAGE_SUBSECTION_IDS.has(item.id));

    if (VALID_HOMEPAGE_SUBSECTION_IDS.has(item.id) && !isCustom) {
      savedMap.set(item.id, {
        enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
        order: typeof item.order === 'number' ? item.order : index + 1,
        internal_name: item.internal_name,
        title_vi: item.title_vi,
        title_en: item.title_en,
        link_url: item.link_url,
        link_type: item.link_type,
        link_target: item.link_target,
        description_vi: item.description_vi,
        description_en: item.description_en,
        badge_vi: item.badge_vi,
        badge_en: item.badge_en,
        image_url: item.image_url,
        image_alt_vi: item.image_alt_vi,
        image_alt_en: item.image_alt_en,
      });
    } else if (isCustom && (item.parentId === parentId || !item.parentId)) {
      // Preserve custom subsection added by an administrator
      customItems.push({
        id: item.id,
        parentId,
        group: item.group || 'shortcuts',
        groupNameVi: item.groupNameVi || SUBSECTION_GROUP_NAMES.custom.vi,
        groupNameEn: item.groupNameEn || SUBSECTION_GROUP_NAMES.customItems.en,
        nameVi: item.title_vi || item.internal_name || item.nameVi || viLocale.homepageSectionsModule.newSubsection,
        nameEn: item.title_en || item.internal_name || item.nameEn || enLocale.homepageSectionsModule.newSubsection,
        descriptionVi: item.description_vi || item.descriptionVi || '',
        descriptionEn: item.description_en || item.descriptionEn || '',
        enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
        order: typeof item.order === 'number' ? item.order : 99 + index,
        icon: item.icon || 'Sparkles',
        internal_name: item.internal_name,
        title_vi: item.title_vi,
        title_en: item.title_en,
        link_url: item.link_url,
        link_type: item.link_type || 'internal',
        link_target: item.link_target || '_self',
        description_vi: item.description_vi,
        description_en: item.description_en,
        badge_vi: item.badge_vi,
        badge_en: item.badge_en,
        is_custom: true,
      });
    }
  });

  const allGroups = new Set<string>([
    ...registeredDefs.map((d) => d.group),
    ...customItems.map((c) => c.group),
  ]);

  const result: HomepageSubsectionConfig[] = [];

  allGroups.forEach((groupKey) => {
    const groupDefs = registeredDefs.filter((d) => d.group === groupKey);
    const groupCustoms = customItems.filter((c) => c.group === groupKey);
    let maxOrder = 0;
    const usedOrders = new Set<number>();
    const hasMissingDefs = groupDefs.some((d) => !savedMap.has(d.id));
    groupDefs.forEach((def) => {
      const saved = savedMap.get(def.id);
      if (saved) {
        if (saved.order > maxOrder) maxOrder = saved.order;
        usedOrders.add(saved.order);
      }
    });
    groupCustoms.forEach((c) => {
      if (c.order > maxOrder) maxOrder = c.order;
      usedOrders.add(c.order);
    });
    const groupItems: HomepageSubsectionConfig[] = [];

    const legacyPhys = new Set(['cat_fashion', 'cat_beauty', 'cat_tech']);
    const migrating = groupKey === 'categories' && hasMissingDefs && groupDefs.some((d) => legacyPhys.has(d.id) && savedMap.has(d.id));
    const reconcilingLegacyShortcuts =
      parentId === 'categories_grid' &&
      groupKey === 'shortcuts' &&
      !parentDedupPreserved &&
      Array.from(PLAN04_LEGACY_DUPLICATE_SHORTCUT_IDS).every((dupId) => {
        const s = savedMap.get(dupId);
        return Boolean(s && s.enabled === true && !hasCustomHomepageItemOverride(s));
      });

    groupDefs.forEach((def) => {
      const saved = savedMap.get(def.id);
      if (saved) {
        const enabled =
          reconcilingLegacyShortcuts && PLAN04_LEGACY_DUPLICATE_SHORTCUT_IDS.has(def.id)
            ? false
            : saved.enabled;
        const order =
          migrating && legacyPhys.has(def.id) && !saved.enabled
            ? Math.max(saved.order, def.defaultOrder)
            : reconcilingLegacyShortcuts
              ? def.defaultOrder
              : saved.order;
        groupItems.push({ ...def, enabled, order, ...pickSectionOptFields(saved) });
        if (order > maxOrder) maxOrder = order;
      } else {
        let order = migrating || reconcilingLegacyShortcuts ? def.defaultOrder : maxOrder + 1;
        while (!migrating && !reconcilingLegacyShortcuts && usedOrders.has(order)) order += 1;
        usedOrders.add(order);
        if (order > maxOrder) maxOrder = order;
        groupItems.push({ ...def, enabled: def.defaultEnabled, order });
      }
    });

    groupCustoms.forEach((c) => {
      groupItems.push(c);
    });

    groupItems.sort((a, b) => a.order - b.order);
    result.push(...groupItems);
  });

  return result;
}

const SECTION_OPT_KEYS = ['internal_name','title_vi','title_en','link_url','link_type','link_target','description_vi','description_en','badge_vi','badge_en','image_url','image_alt_vi','image_alt_en','image_compression_status','image_original_size','image_compressed_size','image_compression_error','dedup_v1_preserved'] as const;
function pickSectionOptFields(src: any): Record<string, any> {
  const o: Record<string, any> = {};
  for (const k of SECTION_OPT_KEYS) o[k] = src[k];
  return o;
}

/**
 * Safely merge persisted D1 homepage sections configuration with the source registry.
 * Preserves ordering, enabled states, and all saved extended fields.
 */
export function mergeHomepageSectionsConfig(
  savedConfig: any
): HomepageSectionConfig[] {
  if (!Array.isArray(savedConfig) || savedConfig.length === 0) {
    return getDefaultHomepageSectionsState();
  }

  const savedMap = new Map<string, any>();
  savedConfig.forEach((item, index) => {
    if (item && typeof item.id === 'string' && VALID_HOMEPAGE_SECTION_IDS.has(item.id)) {
      savedMap.set(item.id, {
        enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
        order: typeof item.order === 'number' ? item.order : index + 1,
        subsections: Array.isArray(item.subsections) ? item.subsections : undefined,
        ...pickSectionOptFields(item),
      });
    }
  });

  const result: HomepageSectionConfig[] = [];
  let maxOrder = 0;

  // 1. Load valid registered major sections
  HOMEPAGE_SECTIONS_REGISTRY.forEach((def) => {
    const saved = savedMap.get(def.id);
    const parentDedupPreserved = Boolean(saved?.dedup_v1_preserved);
    const subsections = mergeSubsectionsConfig(def.id, saved?.subsections, parentDedupPreserved);

    if (saved) {
      const reconciledEnabled =
        def.id === 'vouchers_section' &&
        !parentDedupPreserved &&
        saved.enabled === true &&
        !hasCustomHomepageItemOverride(saved)
          ? false
          : saved.enabled;
      result.push({
        ...def,
        enabled: reconciledEnabled,
        order: saved.order,
        subsections,
        ...pickSectionOptFields(saved),
      });
      if (saved.order > maxOrder) maxOrder = saved.order;
    } else {
      // 2. Newly added registry section not yet saved in DB -> append at the end
      maxOrder += 1;
      result.push({
        ...def,
        enabled: def.defaultEnabled,
        order: maxOrder,
        subsections,
      });
    }
  });

  // Sort by ascending order
  return result.sort((a, b) => a.order - b.order);
}

/**
 * Validate and sanitize administrator save payloads for homepage sections and subsections.
 * Safely preserves and truncates extended customizable fields.
 */
export function validateHomepageSectionsPayload(body: any): {
  valid: boolean;
  error?: string;
  sanitized?: HomepageSectionState[];
} {
  const sections = Array.isArray(body) ? body : body?.sections;
  if (!Array.isArray(sections)) {
    return { valid: false, error: 'Payload must contain a list of sections (Array).' };
  }

  const seenIds = new Set<string>();
  const sanitized: HomepageSectionState[] = [];

  for (let i = 0; i < sections.length; i++) {
    const item = sections[i];
    if (!item || typeof item !== 'object') {
      return { valid: false, error: `Section at index ${i + 1} is not a valid object.` };
    }

    const id = String(item.id || '').trim();
    if (!VALID_HOMEPAGE_SECTION_IDS.has(id)) {
      return { valid: false, error: `Section ID "${id}" does not exist in the system registry.` };
    }

    if (seenIds.has(id)) {
      return { valid: false, error: `Duplicate section detected: "${id}".` };
    }
    seenIds.add(id);

    if (typeof item.enabled !== 'boolean') {
      return { valid: false, error: `Visibility state for section "${id}" must be a boolean.` };
    }

    const order = typeof item.order === 'number' && !isNaN(item.order) ? Math.round(item.order) : i + 1;

    // Validate & sanitize subsections list (if provided)
    let sanitizedSubs: HomepageSubsectionState[] | undefined = undefined;
    const registeredSubDefs = HOMEPAGE_SUBSECTIONS_REGISTRY.filter((s) => s.parentId === id);

    if (Array.isArray(item.subsections)) {
      sanitizedSubs = [];
      const seenSubIds = new Set<string>();
      const rawSubs = item.subsections;

      for (let j = 0; j < rawSubs.length; j++) {
        const subItem = rawSubs[j];
        if (!subItem || typeof subItem !== 'object') continue;
        const subId = String(subItem.id || '').trim();
        if (!subId || seenSubIds.has(subId)) continue;
        if (!subItem.is_custom && DEPRECATED_LEGACY_CATEGORY_SUBSECTION_IDS.has(subId)) continue;

        const isCustom = Boolean(subItem.is_custom || subId.startsWith('custom_') || !VALID_HOMEPAGE_SUBSECTION_IDS.has(subId));
        const def = registeredSubDefs.find((d) => d.id === subId);

        // Skip entries that are neither registered nor valid custom subsections
        if (!def && !isCustom) continue;
        seenSubIds.add(subId);

        const subEnabled = typeof subItem.enabled === 'boolean' ? subItem.enabled : true;
        const subOrder = typeof subItem.order === 'number' && !isNaN(subItem.order) ? Math.round(subItem.order) : j + 1;

        const subImageUrl = typeof subItem.image_url === 'string' ? subItem.image_url.trim().slice(0, 1000) : undefined;
        if (subImageUrl) {
          const imgCheck = validateImageUrl(subImageUrl);
          if (!imgCheck.valid) {
            return { valid: false, error: `Subsection "${subId}": ${imgCheck.error}` };
          }
        }

        sanitizedSubs.push({
          id: subId,
          parentId: id,
          group: String(subItem.group || def?.group || 'shortcuts').slice(0, 50),
          enabled: subEnabled,
          order: subOrder,
          internal_name: typeof subItem.internal_name === 'string' ? subItem.internal_name.trim().slice(0, 100) : undefined,
          title_vi: typeof subItem.title_vi === 'string' ? subItem.title_vi.trim().slice(0, 100) : undefined,
          title_en: typeof subItem.title_en === 'string' ? subItem.title_en.trim().slice(0, 100) : undefined,
          link_url: typeof subItem.link_url === 'string' ? subItem.link_url.trim().slice(0, 500) : undefined,
          link_type: ['internal', 'system', 'external'].includes(subItem.link_type) ? subItem.link_type : 'internal',
          link_target: ['_self', '_blank'].includes(subItem.link_target) ? subItem.link_target : '_self',
          description_vi: typeof subItem.description_vi === 'string' ? subItem.description_vi.trim().slice(0, 255) : undefined,
          description_en: typeof subItem.description_en === 'string' ? subItem.description_en.trim().slice(0, 255) : undefined,
          badge_vi: typeof subItem.badge_vi === 'string' ? subItem.badge_vi.trim().slice(0, 30) : undefined,
          badge_en: typeof subItem.badge_en === 'string' ? subItem.badge_en.trim().slice(0, 30) : undefined,
          is_custom: isCustom || undefined,
          icon: typeof subItem.icon === 'string' ? subItem.icon.slice(0, 50) : undefined,
          groupNameVi: typeof subItem.groupNameVi === 'string' ? subItem.groupNameVi.slice(0, 50) : undefined,
          groupNameEn: typeof subItem.groupNameEn === 'string' ? subItem.groupNameEn.slice(0, 50) : undefined,
          image_url: subImageUrl,
          image_alt_vi: typeof subItem.image_alt_vi === 'string' ? subItem.image_alt_vi.trim().slice(0, 200) : undefined,
          image_alt_en: typeof subItem.image_alt_en === 'string' ? subItem.image_alt_en.trim().slice(0, 200) : undefined,
          image_compression_status: ['uncompressed', 'compressing', 'compressed', 'original_fallback', 'failed'].includes(subItem.image_compression_status) ? subItem.image_compression_status : undefined,
          image_original_size: typeof subItem.image_original_size === 'number' ? subItem.image_original_size : undefined,
          image_compressed_size: typeof subItem.image_compressed_size === 'number' ? subItem.image_compressed_size : undefined,
          image_compression_error: typeof subItem.image_compression_error === 'string' ? subItem.image_compression_error.trim().slice(0, 500) : undefined,
        });
      }

      // Ensure no registered subsections belonging to this parent are dropped
      registeredSubDefs.forEach((def, subIdx) => {
        if (!seenSubIds.has(def.id)) {
          sanitizedSubs!.push({
            id: def.id,
            parentId: def.parentId,
            group: def.group,
            enabled: def.defaultEnabled,
            order: sanitizedSubs!.length + subIdx + 1,
          });
        }
      });

      // Normalize sequential subsection ordering within each group
      const allGroups = Array.from(new Set(sanitizedSubs.map((s) => s.group)));
      const sortedSubs: HomepageSubsectionState[] = [];
      allGroups.forEach((g) => {
        const inGroup = sanitizedSubs!.filter((s) => s.group === g);
        inGroup.sort((a, b) => a.order - b.order);
        inGroup.forEach((sub, idx) => {
          sub.order = idx + 1;
        });
        sortedSubs.push(...inGroup);
      });
      sanitizedSubs = sortedSubs;
    } else if (registeredSubDefs.length > 0) {
      sanitizedSubs = getDefaultSubsectionsForParent(id);
    }

    const secImageUrl = typeof item.image_url === 'string' ? item.image_url.trim().slice(0, 1000) : undefined;
    if (secImageUrl) {
      const imgCheck = validateImageUrl(secImageUrl);
      if (!imgCheck.valid) {
        return { valid: false, error: `Section "${id}": ${imgCheck.error}` };
      }
    }

    sanitized.push({
      id,
      enabled: item.enabled,
      order,
      ...(sanitizedSubs ? { subsections: sanitizedSubs } : {}),
      internal_name: typeof item.internal_name === 'string' ? item.internal_name.trim().slice(0, 100) : undefined,
      title_vi: typeof item.title_vi === 'string' ? item.title_vi.trim().slice(0, 100) : undefined,
      title_en: typeof item.title_en === 'string' ? item.title_en.trim().slice(0, 100) : undefined,
      link_url: typeof item.link_url === 'string' ? item.link_url.trim().slice(0, 500) : undefined,
      link_type: ['internal', 'system', 'external'].includes(item.link_type) ? item.link_type : 'internal',
      link_target: ['_self', '_blank'].includes(item.link_target) ? item.link_target : '_self',
      description_vi: typeof item.description_vi === 'string' ? item.description_vi.trim().slice(0, 255) : undefined,
      description_en: typeof item.description_en === 'string' ? item.description_en.trim().slice(0, 255) : undefined,
      badge_vi: typeof item.badge_vi === 'string' ? item.badge_vi.trim().slice(0, 30) : undefined,
      badge_en: typeof item.badge_en === 'string' ? item.badge_en.trim().slice(0, 30) : undefined,
      image_url: secImageUrl,
      image_alt_vi: typeof item.image_alt_vi === 'string' ? item.image_alt_vi.trim().slice(0, 200) : undefined,
      image_alt_en: typeof item.image_alt_en === 'string' ? item.image_alt_en.trim().slice(0, 200) : undefined,
      image_compression_status: ['uncompressed', 'compressing', 'compressed', 'original_fallback', 'failed'].includes(item.image_compression_status) ? item.image_compression_status : undefined,
      image_original_size: typeof item.image_original_size === 'number' ? item.image_original_size : undefined,
      image_compressed_size: typeof item.image_compressed_size === 'number' ? item.image_compressed_size : undefined,
      image_compression_error: typeof item.image_compression_error === 'string' ? item.image_compression_error.trim().slice(0, 500) : undefined,
      ...(id === 'categories_grid' || id === 'vouchers_section' || item.dedup_v1_preserved === true
        ? { dedup_v1_preserved: true }
        : {}),
    });
  }

  // Ensure no registered major sections are dropped
  HOMEPAGE_SECTIONS_REGISTRY.forEach((def, idx) => {
    if (!seenIds.has(def.id)) {
      sanitized.push({
        id: def.id,
        enabled: def.defaultEnabled,
        order: sanitized.length + idx + 1,
        subsections: getDefaultSubsectionsForParent(def.id),
      });
    }
  });

  // Normalize sequential ordering 1..N
  sanitized.sort((a, b) => a.order - b.order);
  sanitized.forEach((item, idx) => {
    item.order = idx + 1;
  });

  return { valid: true, sanitized };
}

/**
 * Validate image URL safety and format.
 * Strictly blocks script-executing protocols (javascript:, data:, vbscript:).
 */
export function validateImageUrl(url?: string): { valid: boolean; error?: string } {
  if (!url || !url.trim()) return { valid: true };
  const trimmed = url.trim();
  if (/^(javascript:|data:|vbscript:)/i.test(trimmed)) {
    return { valid: false, error: 'Unsafe image URL (javascript/data/vbscript URLs are blocked).' };
  }
  if (!/^(\/|https?:\/\/)/i.test(trimmed)) {
    return { valid: false, error: 'Image URL must start with / or https://' };
  }
  return { valid: true };
}

/**
 * Helper to check whether a major section is enabled
 */
export function isSectionEnabled(
  sections: HomepageSectionConfig[] | null | undefined,
  sectionId: string
): boolean {
  if (!sections || !Array.isArray(sections)) return true;
  const found = sections.find((s) => s.id === sectionId);
  return found ? Boolean(found.enabled) : true;
}

/**
 * Helper to check whether a subsection is enabled.
 * Rule: if the parent section is disabled, all child subsections are automatically hidden.
 */
export function isSubsectionEnabled(
  sections: HomepageSectionConfig[] | null | undefined,
  sectionId: string,
  subsectionId: string
): boolean {
  if (!sections || !Array.isArray(sections)) return true;
  const parent = sections.find((s) => s.id === sectionId);
  if (!parent) return true;
  if (!parent.enabled) return false;
  if (!parent.subsections || !Array.isArray(parent.subsections)) return true;
  const sub = parent.subsections.find((s) => s.id === subsectionId);
  return sub ? Boolean(sub.enabled) : true;
}

/**
 * Helper to retrieve ordered subsections for a parent section (optionally filtered by group)
 */
export function getOrderedSubsections(
  sections: HomepageSectionConfig[] | null | undefined,
  sectionId: string,
  group?: string
): HomepageSubsectionConfig[] {
  if (!sections || !Array.isArray(sections)) {
    const defs = getDefaultSubsectionsForParent(sectionId);
    return group ? defs.filter((s) => s.group === group) : defs;
  }
  const parent = sections.find((s) => s.id === sectionId);
  if (!parent || !parent.subsections) {
    const defs = getDefaultSubsectionsForParent(sectionId);
    return group ? defs.filter((s) => s.group === group) : defs;
  }
  const list = group ? parent.subsections.filter((s) => s.group === group) : parent.subsections;
  return [...list].sort((a, b) => a.order - b.order);
}
