export interface GiftCode {
  code: string;
  rewards: string;
  status: 'active' | 'expired' | 'verified';
  expiry?: string;
  expiresAt?: string;
  expires_at?: string;
  source?: string;
  added_at?: string;
  date?: string;
  description?: string;
  is_hot?: boolean;
  is_expired?: boolean;
  votes_up?: number;
  votes_down?: number;
}

export interface GameItem {
  id: string;
  name: string;
  slug: string;
  publisher?: string;
  category?: string;
  rating?: number;
  icon_url?: string;
  banner_url?: string;
  description?: string;
  instructions?: string;
  platform?: string;
  so_giay_phep?: string;
  ngay_cap_phep?: string;
  license_number?: string;
  license_date?: string;
  license_issued_date?: string;
  license_status?: string;
  license_source_url?: string;
  trang_thai_gp?: string;
  release_date?: string;
  download_android?: string;
  download_ios?: string;
  download_pc?: string;
  google_play_url?: string;
  app_store_url?: string;
  android_package_name?: string;
  redeem_url?: string;
  status?: string;
  is_featured?: boolean | number;
  is_hot?: boolean | number;
  is_new?: boolean | number;
  is_active?: boolean | number;
  codes_count?: number;
  active_codes_count?: number;
  expired_codes_count?: number;
  total_codes_count?: number;
  free_codes_count?: number;
  is_partial_preview?: boolean;
  codes?: GiftCode[];
}

export interface GameAuditLog {
  id: string;
  game_id: string;
  game_slug: string;
  game_name: string;
  action: 'CREATE' | 'UPDATE' | 'UNPUBLISH' | 'PUBLISH' | 'DELETE' | 'RESTORE' | 'PERMANENT_DELETE';
  actor: string;
  changes?: Array<{ field: string; from: any; to: any }>;
  created_at: string;
}

export interface FilterState {
  search: string;
  category: string;
  tag: 'all' | 'hot' | 'new' | 'has_codes' | 'bookmarked';
  sortBy: 'updated' | 'popular' | 'codes_count' | 'release_date' | 'name' | 'rating' | 'license_date';
  sortOrder: 'asc' | 'desc';
}

export interface StatsOverview {
  totalGames: number;
  totalCodes: number;
  totalCategories: number;
  totalPublishers: number;
}

// Giveaway Reward Package / Tier Model
export interface GiveawayRewardPackage {
  id: string;
  name: string;
  rewards: string;
  total_codes?: number;
  claimed_codes?: number;
  remaining_codes?: number;
  codes_pool?: string[];
  badge?: string;
  is_active?: boolean;
  note?: string;
}

// Giveaway Campaign Model
export interface GiveawayCampaign {
  id: string;
  game_id?: string;
  game_slug: string;
  game_name: string;
  game_icon_url?: string;
  title: string;
  description: string;
  rewards: string;
  total_codes: number;
  claimed_codes: number;
  start_time: string;
  end_time: string;
  is_active: boolean;
  isActive?: boolean | number;
  cover_image_url?: string;
  packages?: GiveawayRewardPackage[];
  requires_auth?: boolean;
  min_account_age_days?: number;
  max_per_user?: number;
  max_per_ip?: number;
  cooldown_hours?: number;
  cooldown_minutes?: number;
  global_cooldown_seconds?: number;
  last_global_claim_at?: string;
  last_claimer_name?: string;
  custom_success_msg?: string;
  custom_cooldown_msg?: string;
  custom_out_of_stock_msg?: string;
  enable_waiting_room?: boolean;
  waiting_users_min?: number;
  waiting_users_max?: number;
  custom_banner_enabled?: boolean;
  custom_banner_text?: string;
  custom_banner_link?: string;
  show_claimed_count?: boolean;
  show_remaining_count?: boolean;
  virtual_claimed_offset?: number;
  fomo_anchor_time?: string;
  virtual_claimed_updated_at?: string;
  codes_pool?: string[];
  remaining_codes?: number;
  use_template?: boolean;
  is_custom_title?: boolean;
  is_custom_rewards?: boolean;
  is_custom_description?: boolean;
  enable_auto_simulation?: boolean;
  simulation_idle_threshold_minutes?: number;
  virtual_remaining_addition?: number;
  virtual_remaining_current?: number;
  last_real_claim_at?: string;
  last_simulated_claim_at?: string;
  is_last_claim_simulated?: boolean;
  claim_history?: Array<{
    id: string;
    user?: string;
    userId?: string;
    userName?: string;
    email?: string;
    code: string;
    ip?: string;
    claimedAt: string;
    is_simulated?: boolean;
  }>;
  status?: string;
  clear_pool?: boolean;
  created_at?: string;
  createdAt?: string;
  updated_at?: string;
  updatedAt?: string;
}

export interface GuideLinkItem {
  id?: string;
  text: string;
  url: string;
}

// Product Package / Variant Model
export interface ProductPackageVariant {
  id: string;
  name: string;
  price: number;
  original_price?: number;
  stock_quantity?: number;
  sold_count?: number;
  virtual_sold_count?: number;
  badge?: string;
  note?: string; // e.g. "Standard Processing", "30-day warranty"
  description?: string;
  is_active?: boolean;
  sale_mode?: 'normal' | 'escalating';
  escalating_base_price?: number;
  escalating_step?: number;
  escalating_max_price?: number | null;
  escalating_completed_count?: number;
  escalating_current_price?: number;
  escalating_next_price?: number;
  first_purchase_enabled?: boolean;
  first_purchase_price?: number | null;
  first_purchase_max_price?: number | null;
  isFirstPurchaseOffer?: boolean;
  discountAmount?: number;
}

// Multi-industry product attributes (Color, Size, Capacity, Storage, Duration...)
export interface ProductAttribute {
  id: string; // e.g. 'attr_color', 'attr_size', 'attr_capacity', 'attr_plan'
  name: string; // e.g. 'Color', 'Size', 'Capacity', 'Storage', 'Duration'
  values: string[]; // e.g. ['White', 'Black', 'Beige'] or ['S', 'M', 'L', 'XL']
}

// Multi-industry SKU variant item
export interface ProductVariantItem {
  id: string; // e.g. 'var_1', 'var_2'
  sku?: string;
  name: string; // e.g. 'Black / L', 'White / M', '128GB / Natural Titanium'
  attributes: Record<string, string>; // e.g. { Color: 'Black', Size: 'L' }
  price: number;
  original_price?: number;
  stock_quantity: number;
  sold_count?: number;
  image_url?: string;
  is_active?: boolean;
}

// Store Product / Universal E-Commerce Product Model
export interface StoreProduct {
  id: string;
  sku?: string;
  title: string;
  game_slug: string;
  game_name: string;
  game_icon_url?: string;
  cover_image_url?: string;
  product_images?: string[];
  description: string;
  original_price: number;
  discount_percent: number;
  current_price: number;
  stock_quantity: number;
  sold_count?: number;
  show_sold_count?: boolean;
  show_stock_count?: boolean;
  virtual_sold_count?: number;
  fomo_anchor_time?: string;
  virtual_sold_updated_at?: string;
  is_active: boolean;
  package_type: 'pack' | 'monthly' | 'gift' | 'account' | string;
  category?: string;
  category_label?: string;
  badge?: string;
  guide_url?: string;
  guide_text?: string;
  guide_links?: GuideLinkItem[];
  show_guide_link?: boolean;
  show_warranty?: boolean;
  warranty_text?: string;
  warranty_hours?: number | null;
  warranty_type?: string | null;
  warranty_policy_text?: string | null;
  usage_guide_text?: string | null;
  seller_avatar_url?: string | null;
  seller_reputation_score?: number | null;
  packages?: ProductPackageVariant[];
  use_template?: boolean;
  sale_mode?: 'normal' | 'escalating';
  escalating_base_price?: number;
  escalating_step?: number;
  escalating_max_price?: number | null;
  escalating_completed_count?: number;
  escalating_current_price?: number;
  escalating_next_price?: number;
  first_purchase_enabled?: boolean;
  first_purchase_price?: number | null;
  first_purchase_max_price?: number | null;

  // --- MULTI-INDUSTRY UNIVERSAL E-COMMERCE EXTENSIONS ---
  product_type?: 'physical' | 'digital'; // 'physical': shipped item, 'digital': code/account delivery
  fulfillment_mode?: string;
  delivery_type?: string;
  external_platform?: string | null;
  external_domain?: string | null;
  outbound_click_count?: number;
  industry?: string; // 'gaming' | 'fashion' | 'beauty' | 'tech' | 'services' | 'other'
  brand?: string; // Brand name (Apple, Nike, Innisfree, Maybelline, Steam...)
  warranty_period?: string; // e.g. '12 months official', '7-day replacement'
  shipping_fee?: number; // Shipping fee (0 = free nationwide shipping)
  origin?: string; // Origin country (Vietnam, South Korea, Japan, USA...)
  attributes?: ProductAttribute[]; // Attribute groups (Size, Color...)
  variants?: ProductVariantItem[]; // Concrete SKU variants

  // --- INTER-SHOP AFFILIATE RESELLER EXTENSIONS (PHASE 1) ---
  is_affiliate?: boolean;
  supplier_name?: string | null;
  show_supplier?: boolean;
  origin_seller_id?: string | null;
  origin_product_id?: string | null;
  resell_enabled?: boolean | number;
  resell_discount_pct?: number;
  resell_commission_pct?: number;
  resell_map_price?: number;

  // --- DIGITAL CATEGORIES SSOT & PAYMENT COUNTRY METADATA (v1.2 Final) ---
  canonical_category?: string;
  payment_display_country?: string | null;
  payment_countries?: string[];
  payment_country_mode?: 'AUTO' | 'MANUAL' | 'GLOBAL' | null;
  payment_country_verified?: boolean;
  payment_active_gateways?: string[];
  rating?: number;
  review_count?: number;
  created_at?: string;
  createdAt?: string;
  updated_at?: string;
}

// Store Category Model
export interface StoreCategory {
  id: string;
  label: string;
  icon?: string;
  isSystem?: boolean;
}

// Universal Product Category Model
export interface ProductCategoryItem {
  id: string;
  label: string;
  icon: string;
  description?: string;
  searchTags?: string[];
  matchKeywords?: string[];
  isSystem?: boolean;
}

export interface ProductCategoriesConfig {
  activePresetId: string; // 'gaming' | 'fashion' | 'beauty' | 'tech' | 'services' | 'custom'
  categories: ProductCategoryItem[];
  searchSuggestions: string[];
  footerCategoryTitle?: string;
  headerCategoryTitle?: string;
}

export interface IndustryPreset {
  id: string;
  name: string;
  icon: string;
  badge: string;
  defaultShopName: string;
  defaultSlogan: string;
  defaultHotline: string;
  defaultCurrency: 'VND' | 'CORE';
  defaultAccent: 'orange' | 'blue' | 'red' | 'green' | 'purple';
  footerCategoryTitle: string;
  headerCategoryTitle: string;
  searchSuggestions: string[];
  categories: ProductCategoryItem[];
}

// Order & Received Code
export interface OrderRecord {
  id: string;
  orderCode?: string;
  product_id: string;
  product_title: string;
  game_name: string;
  amount: number;
  quantity?: number;
  unit_price?: number;
  code_content: string;
  code_items?: string[];
  status: 'completed' | 'pending' | 'failed' | 'shipping' | 'delivered' | 'cancelled' | string;
  price_rule?: 'escalating' | 'first_purchase' | 'normal' | string;
  created_at: string;
  payment_method: 'wallet' | 'vietqr';

  // --- MULTI-INDUSTRY SHIPPING & VARIANT METADATA ---
  order_type?: 'physical' | 'digital'; // 'physical': shipped item, 'digital': instant digital delivery
  shipping_name?: string; // Recipient full name
  shipping_phone?: string; // Recipient phone number
  shipping_address?: string; // Full delivery address (street, ward, district, city/province)
  shipping_note?: string; // Buyer delivery note
  tracking_code?: string; // Carrier tracking number (GHTK, GHN, Viettel Post...)
  carrier?: string; // Carrier code ('GHTK' | 'GHN' | 'VTP')
  carrier_name?: string; // Carrier full display name
  estimated_delivery?: string; // Estimated delivery timeframe
  voucher_code?: string; // Applied voucher code
  voucher_discount?: number; // Discount amount from platform/shop voucher
  variant_id?: string; // Selected SKU variant ID
  variant_name?: string; // Variant display name (e.g. "Size L - White")
  variant_attributes?: Record<string, string>; // Selected variant attributes (e.g. { Color: "White", Size: "L" })
  shipping_fee?: number; // Delivery fee
}

// Tenant Lead Record (E-commerce platform rental / buyout leads)
export interface TenantLeadRecord {
  id: string; // 'LEAD-1731...-XXXX'
  full_name: string; // Contact full name
  phone: string; // Phone / Zalo contact
  email?: string; // Contact email
  shop_name: string; // Desired shop / brand name
  industry: 'gaming' | 'fashion' | 'beauty' | 'tech' | 'services' | 'other' | string; // Business industry
  plan_type: 'rental_starter' | 'rental_business' | 'buyout_full' | 'enterprise_custom' | string; // Plan of interest
  expected_domain?: string; // Desired domain
  budget_range?: string; // Estimated budget
  note?: string; // Custom requirements note
  status: 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'CLOSED_WON' | 'CANCELLED' | string; // Consultation status
  admin_notes?: string; // Internal admin notes
  created_at: string;
  ip_address?: string;
}

export interface ClaimedCodeRecord {
  id: string;
  campaign_id: string;
  game_name: string;
  game_slug: string;
  game_icon_url?: string;
  code_value: string;
  rewards: string;
  claimed_at: string;
}

// Utility Product Model
export interface UtilityProduct {
  id: string;
  sku?: string;
  title: string;
  category: 'account' | 'tool' | 'service' | 'key' | 'other' | string;
  category_label?: string;
  icon_url?: string;
  cover_image_url?: string;
  product_images?: string[];
  description: string;
  original_price: number;
  discount_percent: number;
  current_price: number;
  stock_quantity: number;
  sold_count?: number;
  show_sold_count?: boolean;
  show_stock_count?: boolean;
  virtual_sold_count?: number;
  fomo_anchor_time?: string;
  virtual_sold_updated_at?: string;
  is_active: boolean;
  badge?: string;
  instructions?: string;
  guide_url?: string;
  guide_text?: string;
  guide_links?: GuideLinkItem[];
  show_guide_link?: boolean;
  show_warranty?: boolean;
  warranty_text?: string;
  warranty_hours?: number | null;
  warranty_type?: string | null;
  warranty_policy_text?: string | null;
  usage_guide_text?: string | null;
  seller_avatar_url?: string | null;
  seller_reputation_score?: number | null;
  payment_active_gateways?: string[];
  packages?: ProductPackageVariant[];
  use_template?: boolean;
  sale_mode?: 'normal' | 'escalating';
  escalating_base_price?: number;
  escalating_step?: number;
  escalating_max_price?: number | null;
  escalating_completed_count?: number;
  escalating_current_price?: number;
  escalating_next_price?: number;
  first_purchase_enabled?: boolean;
  first_purchase_price?: number | null;
  first_purchase_max_price?: number | null;
  created_at?: string;
  createdAt?: string;
  updated_at?: string;
}

// Utility Category Model
export interface UtilityCategory {
  id: string;
  label: string;
  icon?: string;
  isSystem?: boolean;
}

// User Profile
export interface UserProfile {
  id: string;
  username: string;
  displayName?: string;
  full_name?: string;
  email: string;
  phone?: string;
  role: 'user' | 'admin' | 'VIP' | 'SUPER_ADMIN' | 'MEMBER' | 'guest';
  wallet_balance: number;
  trust_score?: number;
  trust_tier?: string;
  avatar_url?: string;
  session_token?: string;
  registered_ip?: string;
  created_at?: string;
  last_login?: string;
  email_verified?: boolean;
  email_verified_at?: string;
}

// News Article Model (retired legacy interface kept for type compatibility)
export interface NewsArticle {
  id: string;
  slug: string;
  title: string;
  excerpt?: string;
  summary?: string;
  content: string; // Markdown or rich formatted text
  cover_url?: string;
  gallery_urls?: string[]; // Multiple images for article gallery / inline insertion
  game_id?: string | null;
  game_slug?: string | null;
  game_name?: string;
  game_icon?: string;
  tags?: string[];
  codes?: string[]; // Embedded gift codes for this article
  author?: string;
  source_name?: string;
  source_url?: string;
  views?: number;
  views_count?: number;
  virtual_views?: number; // Base initial views
  views_growth_rate?: number; // Growth rate multiplier (1.0x, 1.5x, 2.0x...)
  read_time_minutes?: number;
  reading_time_minutes?: number;
  is_featured?: boolean;
  is_hot?: boolean;
  status: 'PUBLISHED' | 'DRAFT' | 'SCHEDULED';
  published_at: string;
  scheduled_publish_at?: string;
  created_at?: string;
  updated_at?: string;
}

// Google Play Crawler Models
export interface PendingCrawlerGame {
  id: string;
  name: string;
  slug: string;
  packageId?: string;
  developer: string;
  category: string;
  rating: number;
  installs: string;
  iconUrl: string;
  localIconPath?: string;
  playStoreUrl?: string;
  sourceType?: 'google_play' | 'codemoi' | string;
  sourceUrl?: string;
  releaseInfo?: string;
  activeCodesCount?: number;
  description: string;
  releaseDate?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  autoPublishEligible?: boolean;
  crawledAt: string;
}

export interface CrawlerAutoPublishConfig {
  enabled: boolean;
  autoPublishWhenHasCodes?: boolean;
  whitelistPublishers: string[];
  minInstalls: number;
  minRating: number;
  autoDownloadIcons?: boolean;
  autoAddCrawlerSource?: boolean;
}

// Crawler Source Model
export interface CrawlerSource {
  id: string;
  name: string;
  type: 'reputable_web' | 'official_fb' | 'community_discord' | 'official_site' | string;
  url: string;
  targetGameSlug?: string;
  isEnabled: boolean;
  description?: string;
}

// Upcoming Game Model (Launch Countdown)
export interface UpcomingGame {
  id: string;
  name: string;
  slug: string;
  publisher: string;
  releaseDate?: string | null; // ISO 8601 string or date string (e.g. '2026-10-23T10:00:00+07:00') or null if TBA
  category: string;
  platform?: string;
  iconUrl?: string;
  icon_url?: string;
  icon_verified?: boolean;
  icon_source?: string;
  icon_verified_at?: string | null;
  icon_version?: string | number;
  icon_updated_by?: string;
  proxyIconUrl?: string;
  bannerUrl?: string;
  description?: string;
  instructions?: string;
  redeemUrl?: string;
  preRegUrl?: string;
  expectedCodes?: string[];
  subscribersCount?: number;
  source?: string;
  status: 'UPCOMING' | 'APPROVED' | 'PENDING' | 'LAUNCHED' | 'CANCELLED';
  displayOrder?: number; // 1..6: Top 6 shown directly on storefront banner; 7+: shown on Show More
  orderGrowthEnabled?: boolean;
  orderGrowthRate?: number;
  orderMinRange?: number;
  orderMaxRange?: number;
  subscribersGrowthEnabled?: boolean;
  subscribersGrowthRatePerHour?: number;
  subscribersMinRange?: number;
  subscribersMaxRange?: number;
  growthAnchorTime?: string;
  isPinned?: boolean;
  approvedAt?: string;
  approvedBy?: string;
  rolloverStatus?: string;
  isLaunched?: boolean;
  isRolledOver?: boolean;
  hoursRemainingOnBanner?: number;
  minutesRemainingOnBanner?: number;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_UPCOMING_GAMES: UpcomingGame[] = [];

// 24-Hour Post-Launch Grace Period & Rollover Utilities
export const UPCOMING_ROLLOVER_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 Hours

export function isUpcomingGameActiveOnBanner(game: UpcomingGame, now = Date.now()): boolean {
  if (game.status === 'CANCELLED' || game.status === 'PENDING' || game.status === 'LAUNCHED') return false;
  if (!game.releaseDate) return false;
  const target = new Date(game.releaseDate).getTime();
  if (isNaN(target)) return false;
  const elapsed = now - target;
  // If target is in future: elapsed < 0 -> Active
  // If target passed <= 24h: 0 <= elapsed <= 24h -> Active (Released today)
  // If target passed > 24h: elapsed > 24h -> Inactive on banner (moves down to catalog)
  return elapsed <= UPCOMING_ROLLOVER_WINDOW_MS;
}

export function isUpcomingGameRolledOver(game: UpcomingGame, now = Date.now()): boolean {
  if (!game.releaseDate) return false;
  const target = new Date(game.releaseDate).getTime();
  if (isNaN(target)) return false;
  return (now - target) > UPCOMING_ROLLOVER_WINDOW_MS;
}

export function getUpcomingGameHoursRemaining(
  game: UpcomingGame,
  now = Date.now()
): { isReleased: boolean; isRolledOver: boolean; hours: number; minutes: number } {
  if (!game.releaseDate) {
    return { isReleased: false, isRolledOver: false, hours: 0, minutes: 0 };
  }
  const target = new Date(game.releaseDate).getTime();
  if (isNaN(target)) {
    return { isReleased: false, isRolledOver: false, hours: 0, minutes: 0 };
  }
  const diff = target - now;
  if (diff > 0) {
    return { isReleased: false, isRolledOver: false, hours: 0, minutes: 0 };
  }
  const elapsed = now - target;
  if (elapsed > UPCOMING_ROLLOVER_WINDOW_MS) {
    return { isReleased: true, isRolledOver: true, hours: 0, minutes: 0 };
  }
  const remainingMs = UPCOMING_ROLLOVER_WINDOW_MS - elapsed;
  const hours = Math.floor(remainingMs / (1000 * 60 * 60));
  const minutes = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
  return { isReleased: true, isRolledOver: false, hours, minutes };
}



