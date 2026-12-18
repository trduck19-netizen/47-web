import { authenticateCaller } from './auth_service';
import { TIER0_RESTRICTED_SCOPES, TIER0_RESTRICTED_SCOPE_LIST } from '../../src/shared/tier0Scopes';
import { readPlatformWalletEnabledStrict } from './marketplace_service';
import { timingSafeEqualStr } from './security_utils';

export { TIER0_RESTRICTED_SCOPES, TIER0_RESTRICTED_SCOPE_LIST };

export interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  SEPAY_API_KEY?: string;
  GHTK_API_TOKEN?: string;
  GHN_API_TOKEN?: string;
  GHN_SHOP_ID?: string;
  VIETTEL_POST_TOKEN?: string;
  MARKETPLACE_CODE_KEY?: string;
}

export const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, Idempotency-Key',
};

/**
 * SHA-256 Hash helper using Web Crypto API
 */
export async function computeSha256(text: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Validates proof link against URL standard and allowed domains.
 * Supported domain matching handles root & subdomains (e.g. m.facebook.com, fb.com).
 */
export function validateProofLink(
  link: string,
  allowedDomainsStr: string = 'facebook.com,fb.com,fb.watch'
): { valid: boolean; reason?: string; normalizedUrl?: string } {
  if (!link || typeof link !== 'string') {
    return { valid: false, reason: 'Please provide the post proof URL.' };
  }

  const clean = link.trim();
  let url: URL;
  try {
    url = new URL(clean);
  } catch {
    return { valid: false, reason: 'Post proof link is not a valid URL format (must start with http:// or https://).' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { valid: false, reason: 'Link protocol must be http:// or https://.' };
  }

  const hostname = url.hostname.toLowerCase();
  const allowedList = allowedDomainsStr
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter((d) => d.length > 0);

  if (allowedList.length > 0) {
    const isDomainAllowed = allowedList.some((allowed) => {
      // Matches exact host or subdomain (e.g. "facebook.com" matches "facebook.com" and "m.facebook.com")
      return hostname === allowed || hostname.endsWith('.' + allowed);
    });

    if (!isDomainAllowed) {
      return {
        valid: false,
        reason: `Post domain (${hostname}) is not in the allowed list: ${allowedList.join(', ')}`,
      };
    }
  }

  return { valid: true, normalizedUrl: clean };
}

/**
 * Master Fallback Secrets & Keys (Loaded strictly from runtime Cloudflare environment secrets)
 */
const MASTER_SYSTEM_KEYS: string[] = [];

/**
 * Parse scopes string (comma-separated, whitespace, or JSON) into array of normalized strings
 */
export function parseScopes(scopeStr: string | undefined | null): string[] {
  if (!scopeStr) return [];
  const clean = String(scopeStr).trim();
  if (!clean) return [];
  if (clean.startsWith('[') || clean.startsWith('{')) {
    try {
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed)) {
        return parsed.map((s) => String(s).toUpperCase().trim()).filter(Boolean);
      }
      return [];
    } catch {
      return [];
    }
  }
  return clean
    .toUpperCase()
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Strictly parse per-member `admin_scopes` JSON array (or safe bare scope token).
 * Any malformed JSON/bracket/quote payload fails closed by returning [].
 */
export function parseMemberAdminScopes(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((s) => String(s).toUpperCase().trim()).filter(Boolean);
  }
  if (!raw) return [];
  const clean = String(raw).trim();
  if (!clean) return [];
  if (clean.startsWith('[') || clean.startsWith('{') || clean.includes('[') || clean.includes(']') || clean.includes('"')) {
    try {
      const parsed = JSON.parse(clean);
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
        return parsed.map((s) => s.toUpperCase().trim()).filter(Boolean);
      }
    } catch {
      return [];
    }
    return [];
  }
  return clean
    .toUpperCase()
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^[A-Z0-9_*]+$/.test(s));
}

/**
 * Format scopes array into clean comma-separated string
 */
export function formatScopes(scopes: string[] | string): string {
  if (typeof scopes === 'string') {
    return parseScopes(scopes).join(',');
  }
  if (Array.isArray(scopes)) {
    return scopes.map((s) => String(s).toUpperCase().trim()).filter(Boolean).join(',');
  }
  return '';
}

/**
 * Tier-0 / Super-Admin-Only Restricted Scopes (SSOT imported from src/shared/tier0Scopes.ts).
 * Only SUPER_ADMIN, OWNER_MASTER, or an ADMIN_FULL / Master key may create, modify, rotate,
 * or delete API keys holding or requesting any of these 24 scopes.
 */
export function containsTier0RestrictedScope(scopeInput: string | string[] | undefined | null): boolean {
  const tokens = Array.isArray(scopeInput)
    ? scopeInput.map((s) => String(s).toUpperCase().trim()).filter(Boolean)
    : parseScopes(scopeInput);
  return tokens.some((s) => TIER0_RESTRICTED_SCOPES.has(s));
}

/**
 * Canonical 3-tier Admin API multi-purpose role bundles (Tier 2).
 * Expanding a bundle grants its atomic operational scopes without inverted escalation.
 */
export const ADMIN_SCOPE_BUNDLES: Record<string, readonly string[]> = {
  BUNDLE_CONTENT_SEO: [
    'GAMES_FULL',
    'GAMES_MANAGE',
    'GAME_ICONS_FULL',
    'UPCOMING_GAMES_FULL',
    'FREE_CODES_FULL',
    'SUBMISSIONS_FULL',
    'NEWS_FULL',
    'EVENTS_FULL',
    'CONTENT_FULL',
    'TRANSLATIONS_MANAGE',
    'HOMEPAGE_SECTIONS_READ',
    'HOMEPAGE_SECTIONS_MANAGE',
    'FLOATING_NOTIFICATIONS_MANAGE',
    'CRAWLER_MANAGE',
    'CRAWLER_WRITE',
    'EVENT_SCHEDULER_FULL',
    'GIVEAWAYS_FULL',
  ],
  BUNDLE_COMMERCE_OPS: [
    'STORE_FULL',
    'PRODUCTS_FULL',
    'CATEGORIES_FULL',
    'INVENTORY_ITEMS_MANAGE',
    'UTILITIES_FULL',
    'ORDERS_FULL',
    'ORDERS_DISPUTES_MANAGE',
    'SHIPPING_FULL',
    'SHIPPING_MANAGE',
    'VOUCHERS_MANAGE',
    'ADMIN_SELLER_VOUCHERS_MANAGE',
    'FIRST_PURCHASE_MANAGE',
    'ESCALATING_MANAGE',
    'REVIEWS_MANAGE',
    'DEAL_HUNTER_MANAGE',
  ],
  BUNDLE_MARKETPLACE_MOD: [
    'MARKETPLACE_MANAGE',
    'MARKETPLACE_DISPUTES_MANAGE',
    'MARKETPLACE_RATINGS_MANAGE',
    'SCAM_RISK_MANAGE',
    'INTERSHOP_AFFILIATE_MANAGE',
    'PEER_MARKET_MANAGE',
    'PEER_MARKET_DISPUTES_MANAGE',
    'SPONSORED_SLOTS_MANAGE',
    'DIGITAL_FEATURES_READ',
    'DIGITAL_FEATURES_MANAGE',
    'DEAL_HUNTER_MANAGE',
    'MESSAGES_MANAGE',
  ],
  BUNDLE_FINANCE_WALLET: [
    'WALLET_MANAGE',
    'WALLET_ADJUST_MANAGE',
    'SEPAY_FULL',
    'MARKETPLACE_FINANCE_MANAGE',
    'ESCROW_MANAGE',
    'SELLER_SEPAY_MANAGE',
    'SELLER_GATEWAYS_MANAGE',
    'DASHBOARD_STATS_FULL',
  ],
  BUNDLE_GROWTH_CRM: [
    'MEMBERS_FULL',
    'MISSIONS_FULL',
    'MISSIONS_REVIEW',
    'GROWTH_FULL',
    'MARKETING_FULL',
    'MARKETING_AUDIT_READ',
    'NOTIFICATIONS_FULL',
    'TELEGRAM_FULL',
    'TELEGRAM_NOTIFY',
    'PLATFORM_LEADS_FULL',
    'AI_AUTOMATION_MANAGE',
    'SUPPLIER_CONNECTORS_FULL',
    'SUPPLIER_FULFILLMENT_MANAGE',
  ],
  BUNDLE_FULL_OPERATIONS: [
    'GAMES_FULL',
    'GAMES_MANAGE',
    'GAME_ICONS_FULL',
    'UPCOMING_GAMES_FULL',
    'FREE_CODES_FULL',
    'SUBMISSIONS_FULL',
    'NEWS_FULL',
    'EVENTS_FULL',
    'CONTENT_FULL',
    'TRANSLATIONS_MANAGE',
    'HOMEPAGE_SECTIONS_READ',
    'HOMEPAGE_SECTIONS_MANAGE',
    'FLOATING_NOTIFICATIONS_MANAGE',
    'CRAWLER_MANAGE',
    'CRAWLER_WRITE',
    'EVENT_SCHEDULER_FULL',
    'GIVEAWAYS_FULL',
    'STORE_FULL',
    'PRODUCTS_FULL',
    'CATEGORIES_FULL',
    'INVENTORY_ITEMS_MANAGE',
    'UTILITIES_FULL',
    'ORDERS_FULL',
    'ORDERS_DISPUTES_MANAGE',
    'SHIPPING_FULL',
    'SHIPPING_MANAGE',
    'VOUCHERS_MANAGE',
    'ADMIN_SELLER_VOUCHERS_MANAGE',
    'FIRST_PURCHASE_MANAGE',
    'ESCALATING_MANAGE',
    'REVIEWS_MANAGE',
    'MARKETPLACE_MANAGE',
    'MARKETPLACE_FINANCE_MANAGE',
    'MARKETPLACE_DISPUTES_MANAGE',
    'MARKETPLACE_RATINGS_MANAGE',
    'SCAM_RISK_MANAGE',
    'INTERSHOP_AFFILIATE_MANAGE',
    'PEER_MARKET_MANAGE',
    'PEER_MARKET_DISPUTES_MANAGE',
    'SPONSORED_SLOTS_MANAGE',
    'DIGITAL_FEATURES_READ',
    'DIGITAL_FEATURES_MANAGE',
    'DEAL_HUNTER_MANAGE',
    'MESSAGES_MANAGE',
    'WALLET_MANAGE',
    'ESCROW_MANAGE',
    'DASHBOARD_STATS_FULL',
    'MEMBERS_FULL',
    'MISSIONS_FULL',
    'MISSIONS_REVIEW',
    'GROWTH_FULL',
    'MARKETING_FULL',
    'MARKETING_AUDIT_READ',
    'NOTIFICATIONS_FULL',
    'TELEGRAM_FULL',
    'TELEGRAM_NOTIFY',
    'PLATFORM_LEADS_FULL',
    'AI_AUTOMATION_MANAGE',
    'SUPPLIER_CONNECTORS_FULL',
    'SUPPLIER_FULFILLMENT_MANAGE',
    'BRAND_MANAGE',
    'SYSTEM_SETTINGS_READ',
    'SYSTEM_DIAGNOSTICS_READ',
    'HISTORY_FULL',
    'SYNC_FULL',
  ],
};

function expandScopeSet(rawScopes: string[]): Set<string> {
  const expanded = new Set<string>();
  for (const s of rawScopes) {
    expanded.add(s);
    const bundle = ADMIN_SCOPE_BUNDLES[s];
    if (bundle) {
      for (const b of bundle) expanded.add(b);
    }
  }
  return expanded;
}

/**
 * Check if a scope string or record has a required permission.
 * 3-Tier Clean Model:
 * - Tier 3 (ADMIN_FULL / FULL / * / SUPER_ADMIN / ALL): 100% platform coverage.
 * - Tier 2 (Role Bundles & UNIVERSAL_MALL_FULL): expands explicitly to member scopes.
 * - Tier 1 (Atomic feature scopes): exact match + safe same-level/downward aliases ONLY (zero inverted escalation).
 */
export function hasScope(scopeStr: string | undefined | null, requiredScope: string): boolean {
  if (!scopeStr) return false;
  const rawScopes = parseScopes(scopeStr);
  if (rawScopes.some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s))) {
    return true;
  }
  const scopes = expandScopeSet(rawScopes);
  const has = (s: string) => scopes.has(s);
  const target = requiredScope.toUpperCase().trim();
  if (has(target)) return true;

  // Games, Free Codes, Submissions & Crawler
  if (target === 'GAMES_MANAGE' || target === 'GAMES_FULL') {
    return has('GAMES_FULL') || has('GAMES_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'GAMES_UPDATE' || target === 'CODES_DELETE' || target === 'CRAWLER_WRITE') {
    return has('CRAWLER_WRITE') || has('CRAWLER_MANAGE') || has('GAMES_FULL') || has('GAMES_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'UPCOMING_GAMES_FULL') {
    return has('GAMES_FULL') || has('GAMES_MANAGE') || has('CRAWLER_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'FREE_CODES_FULL') {
    return has('GAMES_FULL') || has('GAMES_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SUBMISSIONS_FULL') {
    return has('GAMES_FULL') || has('GAMES_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'CRAWLER_MANAGE' || target === 'CRAWLER_FULL') {
    return has('CRAWLER_MANAGE') || has('CRAWLER_FULL') || has('GAMES_FULL') || has('GAMES_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }

  // News, Events, Content, Icons, Translations & Floating Notifications
  if (target === 'NEWS_FULL') return has('UNIVERSAL_MALL_FULL');
  if (target === 'EVENTS_FULL' || target === 'EVENTS_MANAGE') {
    return has('EVENTS_FULL') || has('EVENTS_MANAGE') || has('NEWS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'CONTENT_FULL') {
    return has('NEWS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'TRANSLATIONS_MANAGE') {
    return has('CONTENT_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'FLOATING_NOTIFICATIONS_MANAGE') {
    return has('MARKETING_FULL') || has('CONTENT_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'GAME_ICONS_FULL') {
    return has('NEWS_FULL') || has('EVENTS_FULL') || has('GAMES_FULL') || has('GAMES_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'GIVEAWAYS_FULL' || target === 'EVENT_SCHEDULER_FULL') {
    return has('UNIVERSAL_MALL_FULL');
  }

  // Telegram & Notifications
  if (target === 'TELEGRAM_NOTIFY' || target === 'TELEGRAM_FULL' || target === 'TELEGRAM_MANAGE') {
    return has('TELEGRAM_FULL') || (target === 'TELEGRAM_NOTIFY' && has('TELEGRAM_NOTIFY')) || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'NOTIFICATIONS_FULL' || target === 'NOTIFICATIONS_MANAGE') {
    return has('NOTIFICATIONS_FULL') || has('NOTIFICATIONS_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }

  // Missions
  if (target === 'MISSIONS_REVIEW' || target === 'REVIEW_ONLY') {
    return has('MISSIONS_REVIEW') || has('REVIEW_ONLY') || has('MISSIONS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'MISSIONS_FULL') {
    return has('UNIVERSAL_MALL_FULL');
  }

  // Store, Products, Categories, Utilities, Inventory, Orders, Reviews, Vouchers & Shipping
  if (target === 'STORE_FULL' || target === 'STORE_PRODUCTS_FULL' || target === 'INVENTORY_FULL') {
    return has('STORE_FULL') || has('STORE_PRODUCTS_FULL') || has('INVENTORY_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'UTILITIES_FULL') {
    return has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'INVENTORY_ITEMS_MANAGE' || target === 'INVENTORY_CODES_MANAGE') {
    return has('INVENTORY_ITEMS_MANAGE') || has('STORE_FULL') || has('INVENTORY_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'ORDERS_FULL') {
    return has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'ORDERS_DISPUTES_MANAGE') {
    return has('ORDERS_FULL') || has('MARKETPLACE_DISPUTES_MANAGE') || has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'REVIEWS_MANAGE') {
    return has('MARKETPLACE_RATINGS_MANAGE') || has('MARKETPLACE_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'FIRST_PURCHASE_MANAGE' || target === 'STORE_OFFERS') {
    return has('FIRST_PURCHASE_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'ESCALATING_MANAGE' || target === 'ESCALATING_FULL') {
    return has('ESCALATING_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'PRODUCTS_FULL' || target === 'PRODUCTS_MANAGE') {
    return has('PRODUCTS_FULL') || has('PRODUCTS_MANAGE') || has('STORE_FULL') || has('STORE_PRODUCTS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'CATEGORIES_FULL' || target === 'CATEGORIES_MANAGE') {
    return has('CATEGORIES_FULL') || has('CATEGORIES_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'VOUCHERS_MANAGE' || target === 'VOUCHERS_FULL' || target === 'DISCOUNT_MANAGE') {
    return has('VOUCHERS_MANAGE') || has('VOUCHERS_FULL') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'ADMIN_SELLER_VOUCHERS_MANAGE' || target === 'ADMIN_SELLER_VOUCHERS_VIEW') {
    return has('ADMIN_SELLER_VOUCHERS_MANAGE') || has('ADMIN_SELLER_VOUCHERS_VIEW') || has('VOUCHERS_MANAGE') || has('VOUCHERS_FULL') || has('MARKETPLACE_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SHIPPING_MANAGE' || target === 'SHIPPING_FULL') {
    return has('SHIPPING_MANAGE') || has('SHIPPING_FULL') || has('CARRIER_API_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'CARRIER_API_MANAGE') {
    return false; // Tier-0 strict: explicit CARRIER_API_MANAGE or ADMIN_FULL only
  }

  // Marketplace & Seller Moderation (downward ONLY: MARKETPLACE_MANAGE -> sub-scopes; NEVER inverted!)
  if (target === 'MARKETPLACE_MANAGE' || target === 'SELLER_MANAGE' || target === 'SELLERS_FULL') {
    return has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'MARKETPLACE_FINANCE_MANAGE' || target === 'MARKETPLACE_RATINGS_MANAGE' || target === 'MARKETPLACE_DISPUTES_MANAGE') {
    return has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'ESCROW_MANAGE') {
    return has('MARKETPLACE_FINANCE_MANAGE') || has('ORDERS_FULL') || has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'INTERSHOP_AFFILIATE_MANAGE') {
    return has('MARKETPLACE_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SELLER_SEPAY_MANAGE') {
    return has('SEPAY_FULL'); // Tier-0: explicit SELLER_SEPAY_MANAGE, SEPAY_FULL, BUNDLE_FINANCE_WALLET, or ADMIN_FULL only
  }
  if (target === 'SELLER_GATEWAYS_MANAGE') {
    return has('SELLER_SEPAY_MANAGE') || has('SEPAY_FULL'); // Tier-0: explicit SELLER_GATEWAYS_MANAGE, SELLER_SEPAY_MANAGE, SEPAY_FULL, or ADMIN_FULL
  }
  if (target === 'SELLER_TELEGRAM_BOT_MANAGE') {
    return false; // Tier-0 strict: explicit SELLER_TELEGRAM_BOT_MANAGE or ADMIN_FULL only
  }
  if (target === 'SELLER_DISCORD_BOT_MANAGE') {
    return false; // Tier-0 strict: explicit SELLER_DISCORD_BOT_MANAGE or ADMIN_FULL only
  }
  if (target === 'SELLER_SOURCING_BOT_MANAGE') {
    return (
      has('SELLER_TELEGRAM_BOT_MANAGE') ||
      has('SUPPLIER_CONNECTORS_FULL') ||
      has('MARKETPLACE_MANAGE') ||
      has('UNIVERSAL_MALL_FULL')
    );
  }
  if (target === 'DEAL_HUNTER_MANAGE') {
    return has('DEAL_HUNTER_MANAGE') || has('DEAL_HUNTER_SETTLE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'DEAL_HUNTER_SETTLE') {
    return false; // Tier-0 strict: explicit DEAL_HUNTER_SETTLE or ADMIN_FULL only
  }
  if (target === 'SCAM_RISK_MANAGE' || target === 'PEER_MARKET_MANAGE' || target === 'SPONSORED_SLOTS_MANAGE') {
    return has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'PEER_MARKET_DISPUTES_MANAGE') {
    return has('PEER_MARKET_MANAGE') || has('MARKETPLACE_DISPUTES_MANAGE') || has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'DIGITAL_FEATURES_READ') {
    return has('DIGITAL_FEATURES_MANAGE') || has('SYSTEM_SETTINGS_READ') || has('SYSTEM_SETTINGS_FULL') || has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'DIGITAL_FEATURES_MANAGE') {
    return has('SYSTEM_SETTINGS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SELLER_MEDIA_MANAGE' || target === 'SELLER_VOUCHERS_MANAGE') {
    return has('ADMIN_SELLER_VOUCHERS_MANAGE') || has('MARKETPLACE_MANAGE') || has('PRODUCTS_FULL') || has('VOUCHERS_MANAGE') || has('STORE_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'MESSAGES_MANAGE' || target === 'MESSAGES_FULL') {
    return has('MESSAGES_MANAGE') || has('MESSAGES_FULL') || has('MESSAGES_OVERSIGHT') || has('MARKETPLACE_DISPUTES_MANAGE') || has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'MESSAGES_OVERSIGHT') {
    return false; // Tier-0 strict: only MESSAGES_OVERSIGHT or ADMIN_FULL
  }

  // Members, Wallet & SePay (no STORE_FULL -> WALLET_MANAGE/MEMBERS_FULL escalation!)
  if (target === 'MEMBERS_FULL' || target === 'MEMBERS_MANAGE') {
    return has('MEMBERS_FULL') || has('MEMBERS_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'WALLET_MANAGE') {
    return has('SEPAY_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SEPAY_FULL') {
    return false; // Tier-0 strict: explicit SEPAY_FULL, BUNDLE_FINANCE_WALLET, or ADMIN_FULL only
  }
  if (target === 'WALLET_ADJUST_MANAGE') {
    return false; // Tier-0 strict: explicit WALLET_ADJUST_MANAGE, BUNDLE_FINANCE_WALLET, or ADMIN_FULL only
  }

  // Growth, Marketing, Leads, AI Automation, Suppliers
  if (target === 'GROWTH_FULL' || target === 'GROWTH_MANAGE') {
    return has('GROWTH_FULL') || has('GROWTH_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'MARKETING_FULL' || target === 'MARKETING_MANAGE') {
    return has('MARKETING_FULL') || has('MARKETING_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'MARKETING_AUDIT_READ') {
    return has('MARKETING_FULL') || has('MARKETING_MANAGE') || has('DASHBOARD_STATS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'DASHBOARD_STATS_FULL' || target === 'DASHBOARD_STATS_VIEW') {
    return has('DASHBOARD_STATS_FULL') || has('DASHBOARD_STATS_VIEW') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'PLATFORM_LEADS_FULL' || target === 'PLATFORM_LEADS_MANAGE') {
    return has('PLATFORM_LEADS_FULL') || has('PLATFORM_LEADS_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'AI_AUTOMATION_MANAGE') {
    return has('SYSTEM_SETTINGS_FULL') || has('MARKETPLACE_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SUPPLIER_CONNECTORS_FULL' || target === 'SUPPLIER_FULFILLMENT_MANAGE') {
    return has('UNIVERSAL_MALL_FULL');
  }

  // Homepage Sections, Brand, System Settings, Security, Diagnostics & Automation
  if (target === 'HOMEPAGE_SECTIONS_READ') {
    return has('HOMEPAGE_SECTIONS_MANAGE') || has('SYSTEM_SETTINGS_READ') || has('SYSTEM_SETTINGS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'HOMEPAGE_SECTIONS_MANAGE') {
    return has('HOMEPAGE_SECTIONS_MANAGE') || has('SYSTEM_SETTINGS_FULL') || has('SYSTEM_SETTINGS_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SYSTEM_SETTINGS_UPDATE' || target === 'SYSTEM_SETTINGS_WRITE') {
    return has('SYSTEM_SETTINGS_FULL') || has('SYSTEM_SETTINGS_MANAGE');
  }
  if (target === 'SYSTEM_SETTINGS_READ') {
    return has('SYSTEM_SETTINGS_FULL') || has('SYSTEM_SETTINGS_MANAGE') || has('HOMEPAGE_SECTIONS_MANAGE') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SYSTEM_SETTINGS_FULL' || target === 'SYSTEM_SETTINGS_MANAGE') {
    return has('SYSTEM_SETTINGS_FULL') || has('SYSTEM_SETTINGS_MANAGE'); // Never inherited from HOMEPAGE_SECTIONS_MANAGE!
  }
  if (target === 'BRAND_MANAGE' || target === 'BRAND_FULL') {
    return has('BRAND_MANAGE') || has('BRAND_FULL') || has('SYSTEM_SETTINGS_FULL') || has('SYSTEM_SETTINGS_MANAGE') || has('CONTENT_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SECURITY_LOGS_FULL' || target === 'SECURITY_LOGS_VIEW') {
    return has('SECURITY_LOGS_FULL') || has('SECURITY_LOGS_VIEW');
  }
  if (target === 'SYSTEM_DIAGNOSTICS_READ') {
    return has('DASHBOARD_STATS_FULL') || has('SECURITY_LOGS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'SYSTEM_READINESS_READ') {
    return has('SYSTEM_SETTINGS_FULL') || has('SYSTEM_SETTINGS_MANAGE');
  }
  if (target === 'SYSTEM_MAINTENANCE_MANAGE') {
    return false; // Tier-0 strict: SYSTEM_MAINTENANCE_MANAGE or ADMIN_FULL
  }
  if (target === 'D1_GUARD_MANAGE') {
    return false; // Tier-0 strict: explicit D1_GUARD_MANAGE or ADMIN_FULL only
  }
  if (target === 'AUTOMATION_CENTER_FULL') {
    return has('SYSTEM_SETTINGS_FULL') || has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'TRUST_MANAGE' || target === 'TRUST_FULL') {
    return has('TRUST_MANAGE') || has('TRUST_FULL');
  }
  if (target === 'HISTORY_FULL' || target === 'SYNC_FULL') {
    return has('UNIVERSAL_MALL_FULL');
  }
  if (target === 'API_KEYS_FULL') {
    return false; // Tier-0 strict: API_KEYS_FULL or ADMIN_FULL
  }
  // Admin MCP Read-Only Triage Scope (non-Tier-0: explicit ADMIN_MCP_READ or top-level ADMIN_FULL/FULL/*/SUPER_ADMIN/ALL handled above)
  if (target === 'ADMIN_MCP_READ') {
    return has('ADMIN_MCP_READ');
  }
  return false;
}

/**
 * Authenticate AI Agent via Scoped Bearer API Key or Master Secret
 */
export async function verifyAiKeyAuth(
  request: Request,
  db: D1Database,
  env?: Env,
  requiredScope?: string
): Promise<{ authorized: boolean; keyRecord?: any; error?: string }> {
  const authHeader = request.headers.get('Authorization') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';
  const adminKeyHeader = request.headers.get('X-Admin-Key') || '';
  const syncKeyHeader = request.headers.get('X-Sync-Key') || '';
  const adminSyncKeyHeader = request.headers.get('x-admin-sync-key') || '';

  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const allTokens = [
    apiKeyHeader.trim(),
    bearerToken,
    adminKeyHeader.trim(),
    syncKeyHeader.trim(),
    adminSyncKeyHeader.trim(),
  ].filter(Boolean);

  if (allTokens.length === 0) {
    return { authorized: false, error: 'Missing AI authentication API Key (Authorization: Bearer <key> or X-Api-Key header).' };
  }

  // Check Master Secrets
  const candidateMasterSecrets = [
    (env?.ADMIN_API_KEY || '').trim(),
    (env?.PINE_API_KEY || '').trim(),
    (env?.MUSE_API_KEY || '').trim(),
    ...MASTER_SYSTEM_KEYS,
  ].filter((s) => typeof s === 'string' && s.length >= 16) as string[]; // S1.3: fail-closed on weak master keys

  for (const token of allTokens) {
    if (candidateMasterSecrets.some((secret) => timingSafeEqualStr(secret, token))) {
      return {
        authorized: true,
        keyRecord: { id: 'api_master', key_name: 'Master System API Key', scope: 'FULL' },
      };
    }
  }

  for (const token of allTokens) {
    const keyHash = await computeSha256(token);
    const keyRecord = await db
      .prepare('SELECT * FROM mission_ai_api_keys WHERE api_key_hash = ? AND is_active = 1 LIMIT 1')
      .bind(keyHash)
      .first<any>();

    if (!keyRecord) {
      continue;
    }

    // Check expiration if time-based restriction is active
    if (keyRecord.expires_at) {
      const expTime = new Date(keyRecord.expires_at).getTime();
      if (!isNaN(expTime) && Date.now() > expTime) {
        continue;
      }
    }

    if (requiredScope) {
      if (
        !hasScope(keyRecord.scope, requiredScope) &&
        !hasScope(keyRecord.scope, 'ADMIN_FULL') &&
        !hasScope(keyRecord.scope, 'FULL') &&
        keyRecord.scope !== '*'
      ) {
        continue;
      }
    } else {
      if (
        !hasScope(keyRecord.scope, 'MISSIONS_REVIEW') &&
        !hasScope(keyRecord.scope, 'REVIEW_ONLY') &&
        !hasScope(keyRecord.scope, 'MISSIONS_FULL') &&
        !hasScope(keyRecord.scope, 'ADMIN_FULL') &&
        !hasScope(keyRecord.scope, 'FULL') &&
        keyRecord.scope !== '*'
      ) {
        continue;
      }
    }

    // Update last used timestamp asynchronously
    db.prepare("UPDATE mission_ai_api_keys SET last_used_at = datetime('now') WHERE id = ?")
      .bind(keyRecord.id)
      .run()
      .catch(() => {});

    return { authorized: true, keyRecord };
  }

  return { authorized: false, error: 'Invalid API Key or insufficient permissions.' };
}

/**
 * Operational scopes allowed by default for JWT sessions with role = 'ADMIN'.
 * High-privilege financial, API key, security-log, automation, and system-config
 * scopes (e.g. SELLER_SEPAY_MANAGE, API_KEYS_FULL, SYSTEM_SETTINGS_FULL,
 * SYSTEM_SETTINGS_UPDATE, AUTOMATION_CENTER_FULL, SECURITY_LOGS_FULL,
 * ADMIN_FULL, MESSAGES_OVERSIGHT) require SUPER_ADMIN, Master Secret, or
 * a scoped API Key (or explicit per-member grant).
 */
const ADMIN_DEFAULT_OPERATIONAL_SCOPES = new Set<string>([
  'ADMIN_MCP_READ',
  'MISSIONS_FULL',
  'MISSIONS_REVIEW',
  'DASHBOARD_STATS_FULL',
  'GAMES_FULL',
  'GAMES_MANAGE',
  'GAME_ICONS_FULL',
  'UPCOMING_GAMES_FULL',
  'FREE_CODES_FULL',
  'SUBMISSIONS_FULL',
  'NEWS_FULL',
  'EVENTS_FULL',
  'CONTENT_FULL',
  'TRANSLATIONS_MANAGE',
  'FLOATING_NOTIFICATIONS_MANAGE',
  'HOMEPAGE_SECTIONS_READ',
  'CRAWLER_MANAGE',
  'CRAWLER_WRITE',
  'GIVEAWAYS_FULL',
  'EVENT_SCHEDULER_FULL',
  'GROWTH_FULL',
  'MARKETING_FULL',
  'MARKETING_AUDIT_READ',
  'MEMBERS_FULL',
  'NOTIFICATIONS_FULL',
  'STORE_FULL',
  'PRODUCTS_FULL',
  'CATEGORIES_FULL',
  'UTILITIES_FULL',
  'ORDERS_FULL',
  'ORDERS_DISPUTES_MANAGE',
  'REVIEWS_MANAGE',
  'ESCROW_MANAGE',
  'SHIPPING_FULL',
  'SHIPPING_MANAGE',
  'VOUCHERS_MANAGE',
  'ADMIN_SELLER_VOUCHERS_MANAGE',
  'INVENTORY_ITEMS_MANAGE',
  'FIRST_PURCHASE_MANAGE',
  'ESCALATING_MANAGE',
  'MESSAGES_MANAGE',
  'BRAND_MANAGE',
  'SYSTEM_SETTINGS_READ',
  'SYSTEM_DIAGNOSTICS_READ',
  'MARKETPLACE_MANAGE',
  'MARKETPLACE_FINANCE_MANAGE',
  'MARKETPLACE_RATINGS_MANAGE',
  'MARKETPLACE_DISPUTES_MANAGE',
  'INTERSHOP_AFFILIATE_MANAGE',
  'SUPPLIER_CONNECTORS_FULL',
  'SUPPLIER_FULFILLMENT_MANAGE',
  'WALLET_MANAGE',
  'TELEGRAM_FULL',
  'TELEGRAM_NOTIFY',
  'AI_AUTOMATION_MANAGE',
  'SCAM_RISK_MANAGE',
  'PEER_MARKET_MANAGE',
  'PEER_MARKET_DISPUTES_MANAGE',
  'SPONSORED_SLOTS_MANAGE',
  'DIGITAL_FEATURES_READ',
  'DIGITAL_FEATURES_MANAGE',
  'DEAL_HUNTER_MANAGE',
  'PLATFORM_LEADS_FULL',
  'HISTORY_FULL',
  'SYNC_FULL',
]);

/**
 * Authenticate Admin Session / Master Secret / Full Access API Key
 * Grants administrative and API execution authorization across the Missions module
 */
export async function verifyAdminAuth(
  request: Request,
  env: Env,
  requiredScope: string = 'MISSIONS_FULL'
): Promise<{
  authorized: boolean;
  statusCode?: 401 | 403;
  adminId?: string;
  adminName?: string;
  adminRole?: 'OWNER_MASTER' | 'SUPER_ADMIN' | 'ADMIN' | 'API_KEY';
  isSuperAdminOwner?: boolean;
  error?: string;
  scope?: string;
}> {
  const authHeader = request.headers.get('Authorization') || '';
  const syncKeyHeader = request.headers.get('X-Sync-Key') || '';
  const adminKeyHeader = request.headers.get('X-Admin-Key') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';
  const adminSyncKeyHeader = request.headers.get('x-admin-sync-key') || '';

  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const allTokens = [
    bearerToken,
    apiKeyHeader.trim(),
    adminKeyHeader.trim(),
    syncKeyHeader.trim(),
    adminSyncKeyHeader.trim(),
  ].filter(Boolean);

  if (allTokens.length === 0) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Administrator privileges or a valid API Key required (X-Api-Key or Authorization: Bearer <token> header).',
    };
  }

  // 1. Direct Master Secret Match (Full super-admin authority)
  const candidateMasterSecrets = [
    (env.ADMIN_API_KEY || '').trim(),
    (env.PINE_API_KEY || '').trim(),
    (env.MUSE_API_KEY || '').trim(),
    ...MASTER_SYSTEM_KEYS,
  ].filter((s) => s.length >= 16);

  for (const token of allTokens) {
    if (candidateMasterSecrets.some((secret) => timingSafeEqualStr(secret, token))) {
      return {
        authorized: true,
        adminId: 'api_master',
        adminName: 'Master API Key',
        adminRole: 'OWNER_MASTER',
        isSuperAdminOwner: true,
        scope: 'FULL',
      };
    }
  }

  let sawInsufficientScopeKey = false;
  let insufficientScopeMessage = '';
  const targetScope = String(requiredScope || 'MISSIONS_FULL').toUpperCase().trim() || 'MISSIONS_FULL';

  // 2. Mission API Key Check from mission_ai_api_keys table
  if (env.DB) {
    for (const token of allTokens) {
      const keyHash = await computeSha256(token);
      const keyRecord = await env.DB
        .prepare('SELECT * FROM mission_ai_api_keys WHERE api_key_hash = ? AND is_active = 1 LIMIT 1')
        .bind(keyHash)
        .first<any>();

      if (keyRecord) {
        // Check expiration if time-based restriction is active
        if (keyRecord.expires_at) {
          const expTime = new Date(keyRecord.expires_at).getTime();
          if (!isNaN(expTime) && Date.now() > expTime) {
            continue;
          }
        }

        // Update last used timestamp asynchronously
        env.DB.prepare("UPDATE mission_ai_api_keys SET last_used_at = datetime('now') WHERE id = ?")
          .bind(keyRecord.id)
          .run()
          .catch(() => {});

        if (!hasScope(keyRecord.scope, targetScope) && !hasScope(keyRecord.scope, 'ADMIN_FULL')) {
          sawInsufficientScopeKey = true;
          insufficientScopeMessage = `API key lacks scope ${targetScope}.`;
          continue;
        }

        const hasAdminFullScope = hasScope(keyRecord.scope, 'ADMIN_FULL');
        // P1-9 (H2-2): Never auto-elevate `key_system_master` by hardcoded ID alone when its actual scope
        // does not grant ADMIN_FULL/FULL (Rule 10.3: Role/Scope-Based Auth).
        const isVerifiedMasterKey = hasAdminFullScope && keyRecord.id === 'key_system_master';
        return {
          authorized: true,
          adminId: keyRecord.id,
          adminName: keyRecord.key_name || (isVerifiedMasterKey ? 'Master API Key' : 'API Client'),
          adminRole: isVerifiedMasterKey ? 'OWNER_MASTER' : 'API_KEY',
          isSuperAdminOwner: hasAdminFullScope,
          scope: isVerifiedMasterKey ? 'FULL' : hasAdminFullScope ? 'ADMIN_FULL' : keyRecord.scope,
        };
      }
    }
  }

  // 3. Admin Member Token Session (STRICTLY FORBID Personal User API Key wcg_ai_usr_* from escalating to Admin)
  if (env.DB) {
    for (const token of allTokens) {
      if (token.startsWith('wcg_ai_usr_')) continue;
      const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
      if (auth.authenticated && auth.member && auth.authType !== 'USER_AI_KEY') {
        const member = auth.member;
        const roleUpper = String(member.role || '').toUpperCase();
        if ((roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN') && member.status !== 'BANNED') {
          const isSuperAdmin = roleUpper === 'SUPER_ADMIN';
          if (!isSuperAdmin) {
            const memberScopesRaw = member.admin_scopes || member.permissions_json || member.permissions || '';
            const explicitMemberScopes = parseMemberAdminScopes(memberScopesRaw);
            const hasExplicitGrant = explicitMemberScopes.some((s) => hasScope(s, targetScope));
            const isOperationalAllowed = ADMIN_DEFAULT_OPERATIONAL_SCOPES.has(targetScope);
            if (!hasExplicitGrant && !isOperationalAllowed) {
              return {
                authorized: false,
                statusCode: 403,
                adminId: member.id,
                adminName: member.display_name || member.username || 'Admin',
                adminRole: 'ADMIN',
                isSuperAdminOwner: false,
                error: `ADMIN account lacks scope ${targetScope}. Requires SUPER_ADMIN or an authorized API key.`,
              };
            }
          }
          return {
            authorized: true,
            adminId: member.id,
            adminName: member.display_name || member.username || 'Admin',
            adminRole: isSuperAdmin ? 'SUPER_ADMIN' : 'ADMIN',
            isSuperAdminOwner: isSuperAdmin,
            scope: isSuperAdmin ? 'FULL' : targetScope,
          };
        }
      }
    }
  }

  if (sawInsufficientScopeKey) {
    return {
      authorized: false,
      statusCode: 403,
      error: insufficientScopeMessage || `API key lacks required scope (${targetScope}).`,
    };
  }

  return { authorized: false, statusCode: 401, error: 'API key or session does not have administrative permissions.' };
}

/**
 * Single-pass Admin authentication accepting any scope in `acceptedScopes`.
 * Performs at most 1 D1 query per supplied token (and 0 UPDATEs on rejected keys),
 * returning the caller's full effective scope string so downstream tool checks stay in-memory.
 */
export async function verifyAdminAuthAnyScope(
  request: Request,
  env: Env,
  acceptedScopes: readonly string[]
): Promise<{
  authorized: boolean;
  statusCode?: 401 | 403;
  adminId?: string;
  adminName?: string;
  adminRole?: 'OWNER_MASTER' | 'SUPER_ADMIN' | 'ADMIN' | 'API_KEY';
  isSuperAdminOwner?: boolean;
  error?: string;
  scope?: string;
}> {
  const normalizedTargets = Array.from(
    new Set(
      (acceptedScopes || [])
        .map((s) => String(s || '').toUpperCase().trim())
        .filter(Boolean)
    )
  );
  if (normalizedTargets.length === 0) {
    return verifyAdminAuth(request, env, 'ADMIN_FULL');
  }

  const authHeader = request.headers.get('Authorization') || '';
  const syncKeyHeader = request.headers.get('X-Sync-Key') || '';
  const adminKeyHeader = request.headers.get('X-Admin-Key') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';
  const adminSyncKeyHeader = request.headers.get('x-admin-sync-key') || '';

  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const allTokens = Array.from(
    new Set(
      [
        bearerToken,
        apiKeyHeader.trim(),
        adminKeyHeader.trim(),
        syncKeyHeader.trim(),
        adminSyncKeyHeader.trim(),
      ].filter(Boolean)
    )
  );

  if (allTokens.length === 0) {
    return {
      authorized: false,
      statusCode: 401,
      error: 'Administrator privileges or a valid API Key required (X-Api-Key or Authorization: Bearer <token> header).',
    };
  }

  // 1. Direct Master Secret Match
  const candidateMasterSecrets = [
    (env.ADMIN_API_KEY || '').trim(),
    (env.PINE_API_KEY || '').trim(),
    (env.MUSE_API_KEY || '').trim(),
    ...MASTER_SYSTEM_KEYS,
  ].filter((s) => s.length >= 16);

  for (const token of allTokens) {
    if (candidateMasterSecrets.some((secret) => timingSafeEqualStr(secret, token))) {
      return {
        authorized: true,
        adminId: 'api_master',
        adminName: 'Master API Key',
        adminRole: 'OWNER_MASTER',
        isSuperAdminOwner: true,
        scope: 'FULL',
      };
    }
  }

  let sawInsufficientScopeKey = false;
  let insufficientScopeMessage = '';

  // 2. Single-pass Mission API Key Check (zero last_used_at write on rejected keys)
  if (env.DB) {
    for (const token of allTokens) {
      const keyHash = await computeSha256(token);
      const keyRecord = await env.DB
        .prepare('SELECT * FROM mission_ai_api_keys WHERE api_key_hash = ? AND is_active = 1 LIMIT 1')
        .bind(keyHash)
        .first<any>();

      if (!keyRecord) continue;

      if (keyRecord.expires_at) {
        const expTime = new Date(keyRecord.expires_at).getTime();
        if (!isNaN(expTime) && Date.now() > expTime) {
          continue;
        }
      }

      const hasAdminFullScope = hasScope(keyRecord.scope, 'ADMIN_FULL');
      const matchesAny =
        hasAdminFullScope || normalizedTargets.some((t) => hasScope(keyRecord.scope, t));

      if (!matchesAny) {
        sawInsufficientScopeKey = true;
        insufficientScopeMessage = `API key lacks required scope (${normalizedTargets[0]}).`;
        continue;
      }

      env.DB.prepare("UPDATE mission_ai_api_keys SET last_used_at = datetime('now') WHERE id = ?")
        .bind(keyRecord.id)
        .run()
        .catch(() => {});

      const isVerifiedMasterKey = hasAdminFullScope && keyRecord.id === 'key_system_master';
      return {
        authorized: true,
        adminId: keyRecord.id,
        adminName: keyRecord.key_name || (isVerifiedMasterKey ? 'Master API Key' : 'API Client'),
        adminRole: isVerifiedMasterKey ? 'OWNER_MASTER' : 'API_KEY',
        isSuperAdminOwner: hasAdminFullScope,
        scope: isVerifiedMasterKey ? 'FULL' : hasAdminFullScope ? 'ADMIN_FULL' : keyRecord.scope,
      };
    }
  }

  // 3. Single-pass Admin Member Token Session
  if (env.DB) {
    for (const token of allTokens) {
      if (token.startsWith('wcg_ai_usr_')) continue;
      const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
      if (auth.authenticated && auth.member && auth.authType !== 'USER_AI_KEY') {
        const member = auth.member;
        const roleUpper = String(member.role || '').toUpperCase();
        if ((roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN') && member.status !== 'BANNED') {
          const isSuperAdmin = roleUpper === 'SUPER_ADMIN';
          if (!isSuperAdmin) {
            const memberScopesRaw = member.admin_scopes || member.permissions_json || member.permissions || '';
            const explicitMemberScopes = parseMemberAdminScopes(memberScopesRaw);
            const allowedAny = normalizedTargets.some(
              (t) =>
                ADMIN_DEFAULT_OPERATIONAL_SCOPES.has(t) ||
                explicitMemberScopes.some((s) => hasScope(s, t))
            );
            if (!allowedAny) {
              return {
                authorized: false,
                statusCode: 403,
                adminId: member.id,
                adminName: member.display_name || member.username || 'Admin',
                adminRole: 'ADMIN',
                isSuperAdminOwner: false,
                error: `ADMIN account lacks required scope (${normalizedTargets[0]}). Requires SUPER_ADMIN or an authorized API key.`,
              };
            }
            const effectiveScopes = Array.from(
              new Set([...Array.from(ADMIN_DEFAULT_OPERATIONAL_SCOPES), ...explicitMemberScopes])
            );
            return {
              authorized: true,
              adminId: member.id,
              adminName: member.display_name || member.username || 'Admin',
              adminRole: 'ADMIN',
              isSuperAdminOwner: false,
              scope: effectiveScopes.join(','),
            };
          }
          return {
            authorized: true,
            adminId: member.id,
            adminName: member.display_name || member.username || 'Admin',
            adminRole: 'SUPER_ADMIN',
            isSuperAdminOwner: true,
            scope: 'FULL',
          };
        }
      }
    }
  }

  if (sawInsufficientScopeKey) {
    return {
      authorized: false,
      statusCode: 403,
      error: insufficientScopeMessage || `API key lacks required scope (${normalizedTargets[0]}).`,
    };
  }

  return { authorized: false, statusCode: 401, error: 'API key or session does not have administrative permissions.' };
}

/**
 * Authenticate Logged-in Member Session OR Personal User API Key (`wcg_ai_usr_*`).
 * Always propagates `authSource` (`'SESSION' | 'USER_API_KEY'`) and `apiKey` so downstream
 * payment/security handlers enforce manual payment toggles and session-only restrictions.
 */
export async function verifyMemberAuth(
  request: Request,
  env: Env
): Promise<{
  authorized: boolean;
  member?: any;
  authSource?: 'SESSION' | 'USER_API_KEY';
  authType?: string;
  apiKey?: any;
  error?: string;
}> {
  const userAiHeader = (request.headers.get('X-User-AI-Key') || request.headers.get('x-user-ai-key') || '').trim();
  const apiKeyHeader = (request.headers.get('X-Api-Key') || request.headers.get('x-api-key') || '').trim();
  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const token =
    (userAiHeader.startsWith('wcg_ai_usr_') ? userAiHeader : '') ||
    bearerToken ||
    (apiKeyHeader.startsWith('wcg_ai_usr_') ? apiKeyHeader : '');

  if (!token) {
    return { authorized: false, error: 'Please sign in to perform this action.' };
  }

  if (!env.DB) {
    return { authorized: false, error: 'Database is not ready.' };
  }

  const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
  if (!auth.authenticated || !auth.member) {
    return { authorized: false, error: auth.error || 'Session has expired or does not exist.' };
  }

  if (auth.member.status === 'BANNED') {
    return { authorized: false, error: 'Your account has been suspended by an Administrator.' };
  }

  const isUserApiKey = auth.authType === 'USER_AI_KEY' || token.startsWith('wcg_ai_usr_');
  return {
    authorized: true,
    member: auth.member,
    authSource: isUserApiKey ? 'USER_API_KEY' : 'SESSION',
    authType: auth.authType || (isUserApiKey ? 'USER_AI_KEY' : 'SESSION'),
    apiKey: auth.apiKey,
  };
}

/**
 * Atomic Execution of Mission Approval and Reward Delivery
 */
export async function executeApproveReward(
  db: D1Database,
  submissionId: string,
  reviewerActor: string
): Promise<{ success: boolean; code?: string; rewardDelivered?: string; error?: string }> {
  // 1. Fetch submission with lock check (status must be PENDING)
  const submission = await db
    .prepare('SELECT * FROM mission_submissions WHERE id = ? LIMIT 1')
    .bind(submissionId)
    .first<any>();

  if (!submission) {
    return { success: false, error: 'Mission submission not found.' };
  }

  if (submission.status === 'APPROVED') {
    return { success: true, rewardDelivered: submission.reward_delivered, error: 'This submission has already been approved.' };
  }

  // 2. Fetch mission
  const mission = await db
    .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
    .bind(submission.mission_id)
    .first<any>();

  if (!mission) {
    return { success: false, error: 'Mission no longer exists.' };
  }

  if (mission.completed_count >= mission.quota) {
    return { success: false, error: 'Mission has reached its maximum reward quota.' };
  }

  let rewardDelivered = '';
  const nowIso = new Date().toISOString();

  // 3. Deliver Reward atomically in a single db.batch() with quota + PENDING guards
  if (mission.reward_type === 'CODE') {
    const availCode = await db
      .prepare("SELECT * FROM mission_reward_pools WHERE mission_id = ? AND status = 'AVAILABLE' ORDER BY created_at ASC LIMIT 1")
      .bind(mission.id)
      .first<any>();

    if (!availCode) {
      return { success: false, error: 'The mission giftcode pool is out of available codes. Please restock the pool!' };
    }

    rewardDelivered = availCode.code_content;
    const auditId = `log_${crypto.randomUUID()}`;

    try {
      await db.batch([
        db
          .prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM mission_submissions WHERE id = ? AND status = 'PENDING')
                 AND EXISTS (SELECT 1 FROM missions WHERE id = ? AND completed_count < quota)
                 AND EXISTS (SELECT 1 FROM mission_reward_pools WHERE id = ? AND mission_id = ? AND status = 'AVAILABLE')
               THEN 1
               ELSE json('{"bad_mission_code_approve_invariant')
             END`
          )
          .bind(submission.id, mission.id, availCode.id, mission.id),
        db
          .prepare(
            "UPDATE mission_reward_pools SET status = 'CLAIMED', claimed_by_user_id = ?, claimed_at = ?, submission_id = ? WHERE id = ? AND status = 'AVAILABLE'"
          )
          .bind(submission.user_id, nowIso, submission.id, availCode.id),
        db
          .prepare(
            "UPDATE mission_submissions SET status = 'APPROVED', reward_delivered = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
          )
          .bind(rewardDelivered, reviewerActor, nowIso, nowIso, submission.id),
        db
          .prepare('UPDATE missions SET completed_count = completed_count + 1, updated_at = ? WHERE id = ? AND completed_count < quota')
          .bind(nowIso, mission.id),
        db
          .prepare(
            "INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?, 'APPROVE', ?, ?, ?)"
          )
          .bind(
            auditId,
            mission.id,
            mission.title || '',
            submission.id,
            submission.user_id,
            reviewerActor,
            `Submission approved. Delivered code: ${rewardDelivered}`,
            nowIso
          ),
        db
          .prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM mission_submissions WHERE id = ? AND status = 'APPROVED')
                 AND EXISTS (SELECT 1 FROM mission_reward_pools WHERE id = ? AND status = 'CLAIMED' AND submission_id = ?)
               THEN 1
               ELSE json('{"bad_mission_code_approve_post')
             END`
          )
          .bind(submission.id, availCode.id, submission.id),
      ]);
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (/malformed JSON|bad_mission_code_approve/i.test(msg)) {
        const freshMission = await db.prepare('SELECT completed_count, quota FROM missions WHERE id = ? LIMIT 1').bind(mission.id).first<any>();
        if (freshMission && Number(freshMission.completed_count || 0) >= Number(freshMission.quota || 0)) {
          return { success: false, error: 'Mission has reached its maximum reward quota.' };
        }
        return { success: false, error: 'Submission or reward code was already processed concurrently by another session.' };
      }
      throw err;
    }
  } else if (mission.reward_type === 'WALLET_BALANCE') {
    const walletGate = await readPlatformWalletEnabledStrict(db);
    if (!walletGate.enabled) {
      return {
        success: false,
        code: 'PLATFORM_WALLET_DISABLED',
        error: 'Platform wallet is currently paused; wallet balance rewards cannot be approved.',
      };
    }

    const rewardAmount = Math.max(0, Math.floor(Number(mission.reward_value) || 0));
    if (rewardAmount <= 0) {
      return { success: false, error: 'Invalid wallet balance reward amount.' };
    }

    const member = await db
      .prepare('SELECT id FROM members WHERE id = ? LIMIT 1')
      .bind(submission.user_id)
      .first<any>();
    if (!member) {
      return { success: false, error: 'Member account not found for wallet reward credit.' };
    }

    rewardDelivered = `${rewardAmount.toLocaleString('en-US')} Core`;
    const txId = `tx_ms_${crypto.randomUUID()}`;
    const auditId = `log_${crypto.randomUUID()}`;

    try {
      await db.batch([
        db
          .prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM mission_submissions WHERE id = ? AND status = 'PENDING')
                 AND EXISTS (SELECT 1 FROM missions WHERE id = ? AND completed_count < quota)
                 AND EXISTS (SELECT 1 FROM members WHERE id = ?)
               THEN 1
               ELSE json('{"bad_mission_wallet_approve_invariant')
             END`
          )
          .bind(submission.id, mission.id, member.id),
        db
          .prepare(
            "UPDATE mission_submissions SET status = 'APPROVED', reward_delivered = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
          )
          .bind(rewardDelivered, reviewerActor, nowIso, nowIso, submission.id),
        db
          .prepare('UPDATE members SET balance = COALESCE(balance, 0) + ?, updated_at = ? WHERE id = ?')
          .bind(rewardAmount, nowIso, member.id),
        db
          .prepare(
            `INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
             SELECT ?, m.id, COALESCE(m.email, ''), 'MISSION_REWARD', ?, COALESCE(m.balance, 0) - ?, COALESCE(m.balance, 0), ?, 'COMPLETED', ?
             FROM members m WHERE m.id = ?`
          )
          .bind(
            txId,
            rewardAmount,
            rewardAmount,
            `Mission completion reward: ${mission.title}`,
            nowIso,
            member.id
          ),
        db
          .prepare('UPDATE missions SET completed_count = completed_count + 1, updated_at = ? WHERE id = ? AND completed_count < quota')
          .bind(nowIso, mission.id),
        db
          .prepare(
            "INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?, 'APPROVE', ?, ?, ?)"
          )
          .bind(
            auditId,
            mission.id,
            mission.title || '',
            submission.id,
            submission.user_id,
            reviewerActor,
            `Submission approved. Credited ${rewardDelivered} to wallet (Tx: ${txId})`,
            nowIso
          ),
        db
          .prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM mission_submissions WHERE id = ? AND status = 'APPROVED')
                 AND EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ?)
               THEN 1
               ELSE json('{"bad_mission_wallet_approve_post')
             END`
          )
          .bind(submission.id, txId),
      ]);
    } catch (err: any) {
      const msg = String(err?.message || err);
      if (/malformed JSON|bad_mission_wallet_approve/i.test(msg)) {
        const freshMission = await db.prepare('SELECT completed_count, quota FROM missions WHERE id = ? LIMIT 1').bind(mission.id).first<any>();
        if (freshMission && Number(freshMission.completed_count || 0) >= Number(freshMission.quota || 0)) {
          return { success: false, error: 'Mission has reached its maximum reward quota.' };
        }
        return { success: false, error: 'This submission is no longer PENDING or was processed concurrently.' };
      }
      throw err;
    }
  } else {
    return { success: false, error: 'Unsupported reward type.' };
  }

  return { success: true, rewardDelivered };
}

/**
 * Rejection Execution (atomic db.batch, relative clawback, REVOKED exposed codes, no double resubmission_count)
 */
export async function executeRejectSubmission(
  db: D1Database,
  submissionId: string,
  reviewerActor: string,
  rejectionReason: string
): Promise<{ success: boolean; error?: string }> {
  const submission = await db
    .prepare('SELECT * FROM mission_submissions WHERE id = ? LIMIT 1')
    .bind(submissionId)
    .first<any>();

  if (!submission) {
    return { success: false, error: 'Mission submission not found.' };
  }

  if (submission.status === 'REJECTED') {
    return { success: true };
  }

  const mission = await db
    .prepare('SELECT id, title, reward_type, reward_value FROM missions WHERE id = ? LIMIT 1')
    .bind(submission.mission_id)
    .first<any>();
  const missionTitle = mission?.title || '';

  const nowIso = new Date().toISOString();
  const currentResubmissionCount = Number(submission.resubmission_count) || 0;
  const reasonText = (rejectionReason || '').trim() || 'Post link does not meet mission requirements.';
  const initialStatus = String(submission.status || '');
  const auditId = `log_${crypto.randomUUID()}`;

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE
           WHEN EXISTS (SELECT 1 FROM mission_submissions WHERE id = ? AND status = ?)
           THEN 1
           ELSE json('{"bad_mission_reject_invariant')
         END`
      )
      .bind(submission.id, initialStatus),
    db
      .prepare(
        "UPDATE mission_submissions SET status = 'REJECTED', reward_delivered = NULL, rejection_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = ?"
      )
      .bind(reasonText, reviewerActor, nowIso, nowIso, submission.id, initialStatus),
  ];

  // If submission was previously APPROVED and is now rejected: claw back the reward atomically within the same db.batch()
  if (initialStatus === 'APPROVED') {
    if (mission?.reward_type === 'WALLET_BALANCE') {
      const rewardAmount = Math.max(0, Math.floor(Number(mission.reward_value) || 0));
      if (rewardAmount > 0) {
        const clawbackTxId = `tx_claw_${crypto.randomUUID()}`;
        stmts.push(
          db
            .prepare(
              `INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
               SELECT ?, m.id, COALESCE(m.email, ''), 'MISSION_CLAWBACK', -MIN(COALESCE(m.balance, 0), ?), COALESCE(m.balance, 0), MAX(0, COALESCE(m.balance, 0) - ?), ?, 'COMPLETED', ?
               FROM members m WHERE m.id = ?`
            )
            .bind(
              clawbackTxId,
              rewardAmount,
              rewardAmount,
              `Reward clawback due to rejected mission submission: ${missionTitle}`,
              nowIso,
              submission.user_id
            ),
          db
            .prepare('UPDATE members SET balance = MAX(0, COALESCE(balance, 0) - ?), updated_at = ? WHERE id = ?')
            .bind(rewardAmount, nowIso, submission.user_id)
        );
      }
    } else if (mission?.reward_type === 'CODE') {
      // Never recycle exposed codes back to AVAILABLE — transition them to REVOKED
      stmts.push(
        db
          .prepare("UPDATE mission_reward_pools SET status = 'REVOKED' WHERE submission_id = ? AND status = 'CLAIMED'")
          .bind(submission.id)
      );
    }

    if (mission) {
      stmts.push(
        db
          .prepare('UPDATE missions SET completed_count = MAX(0, completed_count - 1), updated_at = ? WHERE id = ?')
          .bind(nowIso, mission.id)
      );
    }
  }

  stmts.push(
    db
      .prepare(
        "INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?, 'REJECT', ?, ?, ?)"
      )
      .bind(
        auditId,
        submission.mission_id,
        missionTitle,
        submission.id,
        submission.user_id,
        reviewerActor,
        `Submission rejected (Resubmissions: ${currentResubmissionCount}${initialStatus === 'APPROVED' ? ' - PREVIOUS REWARD REVOKED' : ''}): ${reasonText}`,
        nowIso
      )
  );

  try {
    await db.batch(stmts);
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/malformed JSON|bad_mission_reject/i.test(msg)) {
      return { success: false, error: 'Submission was already processed or modified concurrently by another session.' };
    }
    throw err;
  }

  return { success: true };
}

/**
 * Invalidate Cloudflare Edge Cache for Missions API
 */
export async function invalidateMissionEdgeCache(requestOrUrl?: Request | string): Promise<void> {
  if (typeof caches === 'undefined' || !(caches as any).default) return;
  try {
    const cache = (caches as any).default;
    const baseUrls = [
      'https://universal-mall-shop.pages.dev/api/missions',
      'https://universal-mall-shop.pages.dev/api/missions',
      'https://universal-mall-shop.pages.dev/api/missions',
      'https://admin-universal-mall.pages.dev/api/missions',
    ];
    if (requestOrUrl) {
      if (typeof requestOrUrl === 'string') {
        baseUrls.push(requestOrUrl);
      } else if ((requestOrUrl as any).url) {
        baseUrls.push(new URL('/api/missions', (requestOrUrl as any).url).toString());
      }
    }
    const uniqueUrls = Array.from(new Set(baseUrls));
    await Promise.all(
      uniqueUrls.map((u) => cache.delete(new Request(u)).catch(() => {}))
    );
  } catch {}
}
