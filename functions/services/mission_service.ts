import { authenticateCaller } from './auth_service';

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
    return { valid: false, reason: 'Vui lòng cung cấp link bằng chứng bài đăng.' };
  }

  const clean = link.trim();
  let url: URL;
  try {
    url = new URL(clean);
  } catch {
    return { valid: false, reason: 'Link bài đăng không đúng định dạng URL hợp lệ (phải bắt đầu bằng http:// hoặc https://).' };
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { valid: false, reason: 'Giao thức link phải là http:// hoặc https://.' };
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
        reason: `Tên miền bài đăng (${hostname}) không nằm trong danh sách được phép: ${allowedList.join(', ')}`,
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
 * Check if a scope string or record has a required permission
 */
export function hasScope(scopeStr: string | undefined | null, requiredScope: string): boolean {
  if (!scopeStr) return false;
  const scopes = parseScopes(scopeStr);
  if (scopes.some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s))) {
    return true;
  }
  const target = requiredScope.toUpperCase().trim();
  if ((target === 'GAMES_MANAGE' || target === 'GAMES_FULL') && (scopes.includes('GAMES_FULL') || scopes.includes('GAMES_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'GAMES_UPDATE' || target === 'CODES_DELETE' || target === 'CRAWLER_WRITE' || target === 'FREE_CODES_FULL' || target === 'SUBMISSIONS_FULL') && (scopes.includes('GAMES_FULL') || scopes.includes('GAMES_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'EVENTS_FULL' || target === 'EVENTS_MANAGE' || target === 'CONTENT_FULL') && (scopes.includes('NEWS_FULL') || scopes.includes('CONTENT_FULL') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'NEWS_FULL' && (scopes.includes('EVENTS_FULL') || scopes.includes('CONTENT_FULL') || scopes.includes('NEWS_FULL') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'GAME_ICONS_FULL' && (scopes.includes('NEWS_FULL') || scopes.includes('EVENTS_FULL') || scopes.includes('GAMES_FULL') || scopes.includes('GAMES_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'TELEGRAM_NOTIFY' || target === 'TELEGRAM_FULL' || target === 'TELEGRAM_MANAGE') && (scopes.includes('TELEGRAM_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'STORE_FULL' || target === 'STORE_PRODUCTS_FULL' || target === 'INVENTORY_FULL' || target === 'UTILITIES_FULL' || target === 'ORDERS_FULL') && (scopes.includes('STORE_FULL') || scopes.includes('STORE_PRODUCTS_FULL') || scopes.includes('INVENTORY_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'INVENTORY_ITEMS_MANAGE' || target === 'INVENTORY_CODES_MANAGE') && (scopes.includes('INVENTORY_ITEMS_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('INVENTORY_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'MARKETING_FULL' || target === 'MARKETING_MANAGE') && (scopes.includes('MARKETING_FULL') || scopes.includes('MARKETING_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'CRAWLER_MANAGE' || target === 'CRAWLER_FULL') && (scopes.includes('CRAWLER_MANAGE') || scopes.includes('CRAWLER_FULL') || scopes.includes('GAMES_FULL') || scopes.includes('GAMES_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'DASHBOARD_STATS_FULL' || target === 'DASHBOARD_STATS_VIEW') && (scopes.includes('DASHBOARD_STATS_FULL') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'NOTIFICATIONS_FULL' || target === 'NOTIFICATIONS_MANAGE') && (scopes.includes('NOTIFICATIONS_FULL') || scopes.includes('NOTIFICATIONS_MANAGE') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'SECURITY_LOGS_FULL' || target === 'SECURITY_LOGS_VIEW') && (scopes.includes('SECURITY_LOGS_FULL') || scopes.includes('SECURITY_LOGS_VIEW') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'SYSTEM_SETTINGS_FULL' || target === 'SYSTEM_SETTINGS_MANAGE' || target === 'SYSTEM_SETTINGS_READ' || target === 'SYSTEM_SETTINGS_WRITE' || target === 'HOMEPAGE_SECTIONS_MANAGE') && (scopes.includes('SYSTEM_SETTINGS_FULL') || scopes.includes('SYSTEM_SETTINGS_MANAGE') || scopes.includes('HOMEPAGE_SECTIONS_MANAGE') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'BRAND_MANAGE' || target === 'BRAND_FULL') && (scopes.includes('BRAND_MANAGE') || scopes.includes('BRAND_FULL') || scopes.includes('SYSTEM_SETTINGS_FULL') || scopes.includes('SYSTEM_SETTINGS_MANAGE') || scopes.includes('CONTENT_FULL') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'FIRST_PURCHASE_MANAGE' || target === 'STORE_OFFERS') && (scopes.includes('FIRST_PURCHASE_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'MARKETPLACE_MANAGE' || target === 'SELLER_MANAGE' || target === 'SELLERS_FULL' || target === 'MARKETPLACE_FINANCE_MANAGE' || target === 'MARKETPLACE_RATINGS_MANAGE' || target === 'MARKETPLACE_DISPUTES_MANAGE') && (scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('MARKETPLACE_FINANCE_MANAGE') || scopes.includes('MARKETPLACE_RATINGS_MANAGE') || scopes.includes('MARKETPLACE_DISPUTES_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'INTERSHOP_AFFILIATE_MANAGE' && (scopes.includes('INTERSHOP_AFFILIATE_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'SELLER_SEPAY_MANAGE' || target === 'SELLER_GATEWAYS_MANAGE') && (scopes.includes('SELLER_SEPAY_MANAGE') || scopes.includes('SELLER_GATEWAYS_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('MARKETPLACE_FINANCE_MANAGE') || scopes.includes('SEPAY_FULL') || scopes.includes('STORE_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if (target === 'SELLER_TELEGRAM_BOT_MANAGE' && (scopes.includes('SELLER_TELEGRAM_BOT_MANAGE') || scopes.includes('TELEGRAM_FULL') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'AI_AUTOMATION_MANAGE' && (scopes.includes('AI_AUTOMATION_MANAGE') || scopes.includes('SYSTEM_SETTINGS_FULL') || scopes.includes('SYSTEM_SETTINGS_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('NOTIFICATIONS_FULL') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'SCAM_RISK_MANAGE' && (scopes.includes('SCAM_RISK_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'PEER_MARKET_MANAGE' && (scopes.includes('PEER_MARKET_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'PEER_MARKET_DISPUTES_MANAGE' && (scopes.includes('PEER_MARKET_DISPUTES_MANAGE') || scopes.includes('PEER_MARKET_MANAGE') || scopes.includes('MARKETPLACE_DISPUTES_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'SPONSORED_SLOTS_MANAGE' && (scopes.includes('SPONSORED_SLOTS_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'DIGITAL_FEATURES_READ' && (scopes.includes('DIGITAL_FEATURES_READ') || scopes.includes('DIGITAL_FEATURES_MANAGE') || scopes.includes('SYSTEM_SETTINGS_READ') || scopes.includes('SYSTEM_SETTINGS_FULL') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'DIGITAL_FEATURES_MANAGE' && (scopes.includes('DIGITAL_FEATURES_MANAGE') || scopes.includes('SYSTEM_SETTINGS_FULL') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'SELLER_MEDIA_MANAGE' || target === 'SELLER_VOUCHERS_MANAGE') && (scopes.includes('SELLER_MEDIA_MANAGE') || scopes.includes('SELLER_VOUCHERS_MANAGE') || scopes.includes('ADMIN_SELLER_VOUCHERS_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('PRODUCTS_FULL') || scopes.includes('VOUCHERS_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'ADMIN_SELLER_VOUCHERS_MANAGE' || target === 'ADMIN_SELLER_VOUCHERS_VIEW') && (scopes.includes('ADMIN_SELLER_VOUCHERS_MANAGE') || scopes.includes('ADMIN_SELLER_VOUCHERS_VIEW') || scopes.includes('VOUCHERS_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'MESSAGES_MANAGE' || target === 'MESSAGES_FULL') && (scopes.includes('MESSAGES_MANAGE') || scopes.includes('MESSAGES_FULL') || scopes.includes('MESSAGES_OVERSIGHT') || scopes.includes('MARKETPLACE_DISPUTES_MANAGE') || scopes.includes('MARKETPLACE_MANAGE') || scopes.includes('UNIVERSAL_MALL_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'MESSAGES_OVERSIGHT' && (scopes.includes('MESSAGES_OVERSIGHT') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'ESCALATING_MANAGE' || target === 'ESCALATING_FULL') && (scopes.includes('ESCALATING_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  // Cấp MEMBERS_FULL, WALLET_MANAGE, SEPAY_FULL cho khóa có MEMBERS_FULL, STORE_FULL hoặc ADMIN_FULL
  if ((target === 'MEMBERS_FULL' || target === 'MEMBERS_MANAGE' || target === 'WALLET_MANAGE' || target === 'SEPAY_FULL') && (scopes.includes('MEMBERS_FULL') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'GROWTH_FULL' || target === 'GROWTH_MANAGE') && (scopes.includes('GROWTH_FULL') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if ((target === 'SHIPPING_MANAGE' || target === 'SHIPPING_FULL') && (scopes.includes('SHIPPING_MANAGE') || scopes.includes('SHIPPING_FULL') || scopes.includes('CARRIER_API_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if (target === 'CARRIER_API_MANAGE' && (scopes.includes('CARRIER_API_MANAGE') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'VOUCHERS_MANAGE' || target === 'VOUCHERS_FULL' || target === 'DISCOUNT_MANAGE') && (scopes.includes('VOUCHERS_MANAGE') || scopes.includes('VOUCHERS_FULL') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'PRODUCTS_FULL' || target === 'PRODUCTS_MANAGE') && (scopes.includes('PRODUCTS_FULL') || scopes.includes('PRODUCTS_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'CATEGORIES_FULL' || target === 'CATEGORIES_MANAGE') && (scopes.includes('CATEGORIES_FULL') || scopes.includes('CATEGORIES_MANAGE') || scopes.includes('STORE_FULL') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'PLATFORM_LEADS_FULL' || target === 'PLATFORM_LEADS_MANAGE') && (scopes.includes('PLATFORM_LEADS_FULL') || scopes.includes('PLATFORM_LEADS_MANAGE') || scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if (target === 'AUTOMATION_CENTER_FULL' && (scopes.includes('AUTOMATION_CENTER_FULL') || scopes.includes('ADMIN_FULL') || scopes.includes('SYSTEM_SETTINGS_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  if ((target === 'TRUST_MANAGE' || target === 'TRUST_FULL') && (scopes.includes('TRUST_MANAGE') || scopes.includes('TRUST_FULL') || scopes.includes('ADMIN_FULL'))) return true;
  if (target === 'UNIVERSAL_MALL_FULL' && (scopes.includes('ADMIN_FULL') || scopes.includes('UNIVERSAL_MALL_FULL'))) return true;
  return scopes.includes(target);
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
    return { authorized: false, error: 'Thiếu API Key xác thực cho AI (Header Authorization: Bearer <key> hoặc X-Api-Key).' };
  }

  // Check Master Secrets
  const candidateMasterSecrets = [
    env?.ADMIN_API_KEY,
    env?.PINE_API_KEY,
    env?.MUSE_API_KEY,
    ...MASTER_SYSTEM_KEYS,
  ].filter(Boolean) as string[];

  for (const token of allTokens) {
    if (candidateMasterSecrets.includes(token)) {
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

  return { authorized: false, error: 'API Key không hợp lệ hoặc thiếu quyền hạn cần thiết.' };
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
  'MISSIONS_FULL',
  'DASHBOARD_STATS_FULL',
  'GAMES_FULL',
  'NEWS_FULL',
  'CRAWLER_MANAGE',
  'GROWTH_FULL',
  'MARKETING_FULL',
  'MEMBERS_FULL',
  'NOTIFICATIONS_FULL',
  'STORE_FULL',
  'ORDERS_FULL',
  'SHIPPING_FULL',
  'SHIPPING_MANAGE',
  'INVENTORY_ITEMS_MANAGE',
  'FIRST_PURCHASE_MANAGE',
  'ESCALATING_MANAGE',
  'MESSAGES_MANAGE',
  'BRAND_MANAGE',
  'SYSTEM_SETTINGS_READ',
  'MARKETPLACE_MANAGE',
  'INTERSHOP_AFFILIATE_MANAGE',
  'SUPPLIER_CONNECTORS_FULL',
  'SUPPLIER_FULFILLMENT_MANAGE',
  'WALLET_MANAGE',
  'TELEGRAM_FULL',
  'AI_AUTOMATION_MANAGE',
  'SCAM_RISK_MANAGE',
  'PEER_MARKET_MANAGE',
  'PEER_MARKET_DISPUTES_MANAGE',
  'SPONSORED_SLOTS_MANAGE',
  'DIGITAL_FEATURES_READ',
  'DIGITAL_FEATURES_MANAGE',
  'PLATFORM_LEADS_FULL',
]);

/**
 * Authenticate Admin Session / Master Secret / Full Access API Key
 * Cấp toàn quyền quản trị và thực thi API cho toàn bộ module Nhiệm Vụ (Missions)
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
      error: 'Yêu cầu quyền Quản trị viên hoặc API Key hợp lệ (Header X-Api-Key hoặc Authorization: Bearer <token>).',
    };
  }

  // 1. Direct Master Secret Match (Cấp toàn quyền tối cao)
  const candidateMasterSecrets = [
    (env.ADMIN_API_KEY || '').trim(),
    (env.PINE_API_KEY || '').trim(),
    (env.MUSE_API_KEY || '').trim(),
    ...MASTER_SYSTEM_KEYS,
  ].filter((s) => s.length >= 16);

  for (const token of allTokens) {
    if (candidateMasterSecrets.includes(token)) {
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

  // 2. Mission API Key Check từ bảng mission_ai_api_keys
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
          insufficientScopeMessage = `Khóa API không có quyền ${targetScope}.`;
          continue;
        }

        const isSystemMasterRecord = keyRecord.id === 'key_system_master';
        return {
          authorized: true,
          adminId: keyRecord.id,
          adminName: keyRecord.key_name || (isSystemMasterRecord ? 'Master API Key' : 'API Client'),
          adminRole: isSystemMasterRecord ? 'OWNER_MASTER' : 'API_KEY',
          isSuperAdminOwner: isSystemMasterRecord || hasScope(keyRecord.scope, 'MESSAGES_OVERSIGHT'),
          scope: isSystemMasterRecord ? 'FULL' : hasScope(keyRecord.scope, 'ADMIN_FULL') ? 'ADMIN_FULL' : keyRecord.scope,
        };
      }
    }
  }

  // 3. Admin Member Token Session
  if (env.DB) {
    for (const token of allTokens) {
      const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
      if (auth.authenticated && auth.member) {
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
                error: `Tài khoản ADMIN không có quyền ${targetScope}. Yêu cầu SUPER_ADMIN hoặc khóa API được cấp quyền.`,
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
      error: insufficientScopeMessage || `Khóa API không đủ quyền (${targetScope}).`,
    };
  }

  return { authorized: false, statusCode: 401, error: 'Khóa API hoặc phiên đăng nhập không có quyền quản trị.' };
}

/**
 * Authenticate Logged-in Member Session
 */
export async function verifyMemberAuth(
  request: Request,
  env: Env
): Promise<{ authorized: boolean; member?: any; error?: string }> {
  const authHeader = request.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    return { authorized: false, error: 'Vui lòng đăng nhập tài khoản để thực hiện chức năng này.' };
  }

  if (!env.DB) {
    return { authorized: false, error: 'Cơ sở dữ liệu chưa sẵn sàng.' };
  }

  const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
  if (!auth.authenticated || !auth.member) {
    return { authorized: false, error: 'Phiên đăng nhập đã hết hạn hoặc không tồn tại.' };
  }

  if (auth.member.status === 'BANNED') {
    return { authorized: false, error: 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.' };
  }

  return { authorized: true, member: auth.member };
}

/**
 * Atomic Execution of Mission Approval and Reward Delivery
 */
export async function executeApproveReward(
  db: D1Database,
  submissionId: string,
  reviewerActor: string
): Promise<{ success: boolean; rewardDelivered?: string; error?: string }> {
  // 1. Fetch submission with lock check (status must be PENDING)
  const submission = await db
    .prepare('SELECT * FROM mission_submissions WHERE id = ? LIMIT 1')
    .bind(submissionId)
    .first<any>();

  if (!submission) {
    return { success: false, error: 'Không tìm thấy hồ sơ nộp bài.' };
  }

  if (submission.status === 'APPROVED') {
    return { success: true, rewardDelivered: submission.reward_delivered, error: 'Hồ sơ này đã được duyệt trước đó.' };
  }

  // 2. Fetch mission
  const mission = await db
    .prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
    .bind(submission.mission_id)
    .first<any>();

  if (!mission) {
    return { success: false, error: 'Nhiệm vụ không còn tồn tại.' };
  }

  if (mission.completed_count >= mission.quota) {
    return { success: false, error: 'Nhiệm vụ đã đạt giới hạn trả thưởng tối đa (hết quota).' };
  }

  let rewardDelivered = '';

  // 3. Deliver Reward
  if (mission.reward_type === 'CODE') {
    // Claim 1 AVAILABLE code atomically
    const availCode = await db
      .prepare('SELECT * FROM mission_reward_pools WHERE mission_id = ? AND status = \'AVAILABLE\' ORDER BY created_at ASC LIMIT 1')
      .bind(mission.id)
      .first<any>();

    if (!availCode) {
      return { success: false, error: 'Kho mã quà tặng của nhiệm vụ đã hết mã khả dụng. Vui lòng nạp thêm mã vào kho!' };
    }

    rewardDelivered = availCode.code_content;

    // Atomically claim code with status = 'AVAILABLE' guard
    const nowIso = new Date().toISOString();
    const claimRes: any = await db.prepare(
      "UPDATE mission_reward_pools SET status = 'CLAIMED', claimed_by_user_id = ?, claimed_at = ?, submission_id = ? WHERE id = ? AND status = 'AVAILABLE'"
    ).bind(submission.user_id, nowIso, submission.id, availCode.id).run();

    const claimChanges = claimRes?.meta?.changes ?? claimRes?.changes ?? 0;
    if (claimChanges === 0) {
      return { success: false, error: 'Mã phần thưởng này vừa được trao cho thành viên khác. Vui lòng thử lại!' };
    }

    // Atomically update submission status with status = 'PENDING' guard
    const subRes: any = await db.prepare(
      "UPDATE mission_submissions SET status = 'APPROVED', reward_delivered = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
    ).bind(rewardDelivered, reviewerActor, nowIso, nowIso, submission.id).run();

    const subChanges = subRes?.meta?.changes ?? subRes?.changes ?? 0;
    if (subChanges === 0) {
      // Rollback code claim if submission status was no longer PENDING
      await db.prepare(
        "UPDATE mission_reward_pools SET status = 'AVAILABLE', claimed_by_user_id = NULL, claimed_at = NULL, submission_id = NULL WHERE id = ?"
      ).bind(availCode.id).run();
      return { success: false, error: 'Hồ sơ này không còn ở trạng thái chờ duyệt (PENDING).' };
    }

    await db.prepare(
      "UPDATE missions SET completed_count = completed_count + 1, updated_at = ? WHERE id = ?"
    ).bind(nowIso, mission.id).run();

    await db.prepare(
      "INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?, 'APPROVE', ?, ?, ?)"
    ).bind(
      `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      mission.id,
      mission.title || '',
      submission.id,
      submission.user_id,
      reviewerActor,
      `Duyệt bài thành công. Trao mã code: ${rewardDelivered}`,
      nowIso
    ).run().catch(() => {});
  } else if (mission.reward_type === 'WALLET_BALANCE') {
    const rewardAmount = Math.max(0, Math.floor(Number(mission.reward_value) || 0));
    if (rewardAmount <= 0) {
      return { success: false, error: 'Giá trị phần thưởng số dư ví không hợp lệ.' };
    }

    // 1. Atomically update submission status FIRST with status = 'PENDING' guard to prevent double reward
    const nowIso = new Date().toISOString();
    rewardDelivered = `${rewardAmount.toLocaleString('vi-VN')}đ`;

    const subRes: any = await db.prepare(
      "UPDATE mission_submissions SET status = 'APPROVED', reward_delivered = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
    ).bind(rewardDelivered, reviewerActor, nowIso, nowIso, submission.id).run();

    const subChanges = subRes?.meta?.changes ?? subRes?.changes ?? 0;
    if (subChanges === 0) {
      return { success: false, error: 'Hồ sơ này không còn ở trạng thái chờ duyệt (PENDING) hoặc đã được xử lý bởi phiên làm việc khác.' };
    }

    // 2. Fetch member and credit wallet separately after state guard succeeded
    const member = await db
      .prepare('SELECT id, balance, email FROM members WHERE id = ? LIMIT 1')
      .bind(submission.user_id)
      .first<any>();

    if (member) {
      const balanceBefore = Number(member.balance) || 0;
      const balanceAfter = balanceBefore + rewardAmount;
      const txId = `tx_ms_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

      await db.prepare(
        "UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?"
      ).bind(rewardAmount, nowIso, member.id).run();

      await db.prepare(
        `INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
         VALUES (?, ?, ?, 'MISSION_REWARD', ?, ?, ?, ?, 'COMPLETED', ?)`
      ).bind(
        txId,
        member.id,
        member.email || '',
        rewardAmount,
        balanceBefore,
        balanceAfter,
        `Thưởng hoàn thành nhiệm vụ: ${mission.title}`,
        nowIso
      ).run().catch(() => {});

      await db.prepare(
        "INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?, 'APPROVE', ?, ?, ?)"
      ).bind(
        `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        mission.id,
        mission.title || '',
        submission.id,
        submission.user_id,
        reviewerActor,
        `Duyệt bài thành công. Cộng ${rewardDelivered} vào ví (Giao dịch: ${txId})`,
        nowIso
      ).run().catch(() => {});
    }

    await db.prepare(
      "UPDATE missions SET completed_count = completed_count + 1, updated_at = ? WHERE id = ?"
    ).bind(nowIso, mission.id).run();
  } else {
    return { success: false, error: 'Loại phần thưởng không được hỗ trợ.' };
  }

  return { success: true, rewardDelivered };
}

/**
 * Rejection Execution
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
    return { success: false, error: 'Không tìm thấy hồ sơ nộp bài.' };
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
  const nextResubmissionCount = (Number(submission.resubmission_count) || 0) + 1;
  const reasonText = (rejectionReason || '').trim() || 'Link bài đăng không đáp ứng yêu cầu nhiệm vụ.';
  const initialStatus = submission.status;

  // 1. Atomically update submission status with current status guard
  const rejRes: any = await db.prepare(
    "UPDATE mission_submissions SET status = 'REJECTED', reward_delivered = NULL, rejection_reason = ?, resubmission_count = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ? AND status = ?"
  ).bind(reasonText, nextResubmissionCount, reviewerActor, nowIso, nowIso, submission.id, initialStatus).run();

  const rejChanges = rejRes?.meta?.changes ?? rejRes?.changes ?? 0;
  if (rejChanges === 0) {
    return { success: false, error: 'Hồ sơ đã được xử lý hoặc thay đổi trạng thái bởi phiên làm việc khác.' };
  }

  // 2. Nếu hồ sơ trước đó đã được duyệt (APPROVED) và vừa được update thành công sang REJECTED:
  // Thực hiện thu hồi phần thưởng (Clawback) để chống double reward
  if (initialStatus === 'APPROVED') {
    if (mission?.reward_type === 'WALLET_BALANCE') {
      const rewardAmount = Math.max(0, Math.floor(Number(mission.reward_value) || 0));
      if (rewardAmount > 0) {
        const member = await db.prepare('SELECT id, balance, email FROM members WHERE id = ? LIMIT 1')
          .bind(submission.user_id).first<any>();
        if (member) {
          const balBefore = Number(member.balance) || 0;
          const balAfter = Math.max(0, balBefore - rewardAmount);
          const clawbackTxId = `tx_claw_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
          await db.prepare('UPDATE members SET balance = ?, updated_at = ? WHERE id = ?')
            .bind(balAfter, nowIso, member.id).run();
          await db.prepare(
            `INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
             VALUES (?, ?, ?, 'MISSION_CLAWBACK', ?, ?, ?, ?, 'COMPLETED', ?)`
          ).bind(clawbackTxId, member.id, member.email || '', -rewardAmount, balBefore, balAfter, `Thu hồi thưởng do từ chối hồ sơ nhiệm vụ: ${missionTitle}`, nowIso).run().catch(() => {});
        }
      }
    } else if (mission?.reward_type === 'CODE') {
      // Trả lại mã code về trạng thái AVAILABLE trong kho
      await db.prepare(
        "UPDATE mission_reward_pools SET status = 'AVAILABLE', claimed_by_user_id = NULL, claimed_at = NULL, submission_id = NULL WHERE submission_id = ?"
      ).bind(submission.id).run();
    }

    if (mission) {
      await db.prepare(
        "UPDATE missions SET completed_count = MAX(0, completed_count - 1), updated_at = ? WHERE id = ?"
      ).bind(nowIso, mission.id).run();
    }
  }

  await db.prepare(
    "INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at) VALUES (?, ?, ?, ?, ?, 'REJECT', ?, ?, ?)"
  ).bind(
    `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    submission.mission_id,
    missionTitle,
    submission.id,
    submission.user_id,
    reviewerActor,
    `Từ chối hồ sơ (Lần nộp lại thứ ${nextResubmissionCount}${initialStatus === 'APPROVED' ? ' - ĐÃ THU HỒI THƯỞNG CŨ' : ''}): ${reasonText}`,
    nowIso
  ).run().catch(() => {});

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
