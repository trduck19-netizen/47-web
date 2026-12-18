import { computeSha256, verifyMemberAuth } from './mission_service';
import { getSigningSecret, verifyToken, isEdgeTokenRevoked } from './auth_service';
import { SellerRecord } from './marketplace_service';
import { secureRandomFloat } from './secure_random';

export const SELLER_GRANULAR_SCOPES = [
  'READ_ONLY',
  'PRODUCTS',
  'CODES',
  'ORDERS',
  'VOUCHERS',
  'BUNDLES',
  'DISPUTES',
  'MESSAGES',
  'BOUNTIES',
  'AFFILIATE_MARKETING',
  'FULL',
] as const;

export type SellerGranularScope = (typeof SELLER_GRANULAR_SCOPES)[number];

export const SELLER_OPERATIONAL_SCOPES = [
  'READ_ONLY',
  'PRODUCTS',
  'CODES',
  'ORDERS',
  'VOUCHERS',
  'BUNDLES',
  'DISPUTES',
  'MESSAGES',
  'BOUNTIES',
  'AFFILIATE_MARKETING',
] as const;

export type SellerOperationalScope = (typeof SELLER_OPERATIONAL_SCOPES)[number];

const SELLER_GRANULAR_SCOPE_SET = new Set<string>(SELLER_GRANULAR_SCOPES);
const SELLER_WRITE_SCOPE_SET = new Set<string>(
  SELLER_OPERATIONAL_SCOPES.filter((s) => s !== 'READ_ONLY')
);

function mapSellerScopeAlias(rawToken: string): string {
  const upper = String(rawToken || '').trim().toUpperCase();
  if (upper === 'PRODUCTS_ONLY') return 'PRODUCTS';
  if (upper === 'ORDERS_ONLY') return 'ORDERS';
  return upper;
}

/**
 * Parse a seller_api_keys.scope string (legacy single token OR granular CSV list)
 * into the effective granted scope set with 100% backwards compatibility:
 * - Legacy 'FULL' grants 'FULL' + all 10 operational scopes (still strictly blocked on sensitive paths).
 * - Legacy single-token 'PRODUCTS' (no comma) grants PRODUCTS | VOUCHERS | BUNDLES.
 * - Legacy single-token 'ORDERS' (no comma) grants ORDERS | DISPUTES | MESSAGES.
 * - Single-token 'READ_ONLY' grants READ_ONLY.
 * - Granular CSV lists (e.g. 'READ_ONLY,PRODUCTS,BUNDLES,BOUNTIES') grant ONLY the explicitly toggled scopes.
 */
export function parseSellerKeyScopes(scopeStr: string | null | undefined): Set<SellerGranularScope> {
  const raw = String(scopeStr || '').trim();
  const granted = new Set<SellerGranularScope>();
  if (!raw) return granted;

  const isCsv = raw.includes(',');
  const tokens = raw
    .split(',')
    .map((part) => mapSellerScopeAlias(part))
    .filter(Boolean);

  if (tokens.includes('FULL')) {
    granted.add('FULL');
    for (const op of SELLER_OPERATIONAL_SCOPES) {
      granted.add(op);
    }
    return granted;
  }

  if (!isCsv && tokens.length === 1) {
    const single = tokens[0];
    if (single === 'PRODUCTS') {
      granted.add('PRODUCTS');
      granted.add('VOUCHERS');
      granted.add('BUNDLES');
      return granted;
    }
    if (single === 'ORDERS') {
      granted.add('ORDERS');
      granted.add('DISPUTES');
      granted.add('MESSAGES');
      return granted;
    }
    if (SELLER_GRANULAR_SCOPE_SET.has(single)) {
      granted.add(single as SellerGranularScope);
    }
    return granted;
  }

  for (const token of tokens) {
    if (SELLER_GRANULAR_SCOPE_SET.has(token)) {
      granted.add(token as SellerGranularScope);
    }
  }
  return granted;
}

/**
 * Check whether a seller API key scope string satisfies one required scope (or any of a list).
 */
export function hasSellerKeyScope(
  scopeStr: string | null | undefined,
  required: SellerGranularScope | readonly SellerGranularScope[]
): boolean {
  const granted = parseSellerKeyScopes(scopeStr);
  if (granted.size === 0) return false;
  if (granted.has('FULL')) return true;
  if (Array.isArray(required)) {
    return required.some((req) => granted.has(req));
  }
  return granted.has(required as SellerGranularScope);
}

/**
 * Normalize legacy `scope` string or granular `scopes: string[]` input into a canonical DB string.
 */
export function normalizeSellerKeyScopeInput(
  input: { scope?: unknown; scopes?: unknown },
  defaultScope = 'FULL'
): { ok: true; scope: string; scopes: SellerGranularScope[] } | { ok: false; error: string } {
  const hasScopesArray = Array.isArray(input.scopes);
  const hasScopeString = typeof input.scope === 'string' && input.scope.trim().length > 0;

  if (!hasScopesArray && !hasScopeString) {
    const fallbackNorm = mapSellerScopeAlias(defaultScope);
    const finalScope = SELLER_GRANULAR_SCOPE_SET.has(fallbackNorm) ? fallbackNorm : 'READ_ONLY';
    return {
      ok: true,
      scope: finalScope,
      scopes: Array.from(parseSellerKeyScopes(finalScope)),
    };
  }

  const rawTokens: string[] = hasScopesArray
    ? (input.scopes as unknown[]).map((v) => mapSellerScopeAlias(String(v ?? ''))).filter(Boolean)
    : String(input.scope || '')
        .split(',')
        .map((v) => mapSellerScopeAlias(v))
        .filter(Boolean);

  if (rawTokens.length === 0) {
    if (hasScopesArray) {
      return { ok: true, scope: 'READ_ONLY', scopes: ['READ_ONLY'] };
    }
    return { ok: false, error: 'At least one valid seller API key scope is required.' };
  }

  const invalidTokens = rawTokens.filter((tok) => !SELLER_GRANULAR_SCOPE_SET.has(tok));
  if (invalidTokens.length > 0) {
    return {
      ok: false,
      error: `Invalid seller API key scope(s): ${invalidTokens.slice(0, 5).join(', ')}`,
    };
  }

  if (rawTokens.includes('FULL')) {
    return {
      ok: true,
      scope: 'FULL',
      scopes: Array.from(parseSellerKeyScopes('FULL')),
    };
  }

  const tokenSet = new Set<string>(rawTokens);
  // Prevent silent legacy expansion when granular `scopes[]` toggles leave ONLY single-token PRODUCTS or ORDERS:
  // Legacy single-token 'PRODUCTS' expands to PRODUCTS|VOUCHERS|BUNDLES and 'ORDERS' to ORDERS|DISPUTES|MESSAGES.
  // Adding the safe READ_ONLY baseline converts it to explicit CSV ('READ_ONLY,PRODUCTS' / 'READ_ONLY,ORDERS')
  // so VOUCHERS/BUNDLES or DISPUTES/MESSAGES NEVER silently re-enable.
  if (
    hasScopesArray &&
    tokenSet.size === 1 &&
    (tokenSet.has('PRODUCTS') || tokenSet.has('ORDERS'))
  ) {
    tokenSet.add('READ_ONLY');
  }
  const ordered = SELLER_OPERATIONAL_SCOPES.filter((s) => tokenSet.has(s));
  const canonical = ordered.join(',');
  return {
    ok: true,
    scope: canonical,
    scopes: Array.from(parseSellerKeyScopes(canonical)),
  };
}

/**
 * Cryptographically strong Seller API key row ID (Principle 7 — zero Math.random()).
 */
export function generateSecureSellerApiKeyId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `sak_${Date.now()}_${hex}`;
}

export interface SellerApiKeyRecord {
  id: string;
  seller_id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  scope: string; // Legacy single token ('FULL'|'READ_ONLY'|'PRODUCTS'|'ORDERS'|'CODES') OR granular CSV list
  max_devices?: number;
  is_active: number;
  call_count: number;
  last_used_at: string;
  last_used_endpoint: string;
  last_used_ip: string;
  created_at: string;
  revoked_at?: string | null;
}

export interface SellerApiKeyDeviceRecord {
  id: string;
  key_id: string;
  seller_id: string;
  ip_address: string;
  device_id: string;
  first_seen_at: string;
  last_seen_at: string;
  is_blocked: number;
}

export interface SellerThirdPartyAppRecord {
  id: string;
  app_name: string;
  app_url?: string;
  description?: string;
  developer_email?: string;
  created_at: string;
}

export interface SellerAppAuthRecord {
  id: string;
  seller_id: string;
  app_id: string;
  app_name: string;
  token_hash: string;
  token_prefix: string;
  scope: string; // 'FULL' | 'READ_ONLY' | 'PRODUCTS_ONLY' | 'ORDERS_ONLY'
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REVOKED';
  call_count: number;
  last_used_at: string;
  last_used_endpoint: string;
  approved_at?: string | null;
  revoked_at?: string | null;
  created_at: string;
}

export interface StoreAuthResult {
  authorized: boolean;
  authType?: 'STORE_API_KEY' | 'THIRD_PARTY_TOKEN' | 'MEMBER_SESSION' | 'USER_API_KEY';
  authSource?: 'SESSION' | 'USER_API_KEY' | 'STORE_API_KEY' | 'THIRD_PARTY_TOKEN';
  userApiKey?: any;
  seller?: SellerRecord;
  sellerId?: string;
  memberId?: string;
  member?: {
    id: string;
    username?: string;
    email?: string;
    role?: string;
  };
  keyId?: string;
  keyName?: string;
  scope?: string;
  role?: 'OWNER' | 'MANAGE_STOCK' | 'VIEW_ORDERS' | 'FULL';
  code?: string;
  error?: string;
  errorCode?: string;
  status?: number;
}

export async function insertSecurityAuditLog(
  db: D1Database,
  opts: {
    actorName: string;
    actorEmail?: string | null;
    action: string;
    targetId?: string | null;
    targetUser?: string | null;
    severity?: 'INFO' | 'WARN' | 'CRITICAL';
    ipAddress?: string | null;
    details?: Record<string, any> | string;
  }
): Promise<void> {
  try {
    const id = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;
    const sev = opts.severity === 'CRITICAL' || opts.severity === 'WARN' ? opts.severity : 'INFO';
    const detailsStr =
      typeof opts.details === 'string'
        ? opts.details.slice(0, 2000)
        : JSON.stringify(opts.details || {}).slice(0, 2000);
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .bind(
        id,
        String(opts.actorName || 'system').slice(0, 120),
        opts.actorEmail ? String(opts.actorEmail).slice(0, 160) : null,
        String(opts.action).slice(0, 120),
        opts.targetId ? String(opts.targetId).slice(0, 120) : null,
        opts.targetUser ? String(opts.targetUser).slice(0, 160) : null,
        sev,
        opts.ipAddress ? String(opts.ipAddress).slice(0, 80) : null,
        detailsStr
      )
      .run();
  } catch {}
}

/**
 * Generate a new random Store API Key
 * Returns rawKey (shown only once) and keyPrefix (masked for display)
 */
export function generateStoreApiKey(sellerId: string): { rawKey: string; keyPrefix: string } {
  const shortId = sellerId.replace(/^seller_|^sel_/, '').slice(0, 8);
  const randomBytes = new Uint8Array(20);
  crypto.getRandomValues(randomBytes);
  const randomHex = Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const rawKey = `wcg_sk_${shortId}_${randomHex}`;
  const keyPrefix = `wcg_sk_${shortId}_${randomHex.slice(0, 4)}••••••••••••••••••••${randomHex.slice(-4)}`;
  return { rawKey, keyPrefix };
}

/**
 * Generate a new random Third-party App Token
 * Returns rawToken (shown only once) and tokenPrefix (masked for display)
 */
export function generateAppToken(appId: string): { rawToken: string; tokenPrefix: string } {
  const shortId = appId.replace(/^app_/, '').slice(0, 8);
  const randomBytes = new Uint8Array(20);
  crypto.getRandomValues(randomBytes);
  const randomHex = Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const rawToken = `wcg_app_tok_${shortId}_${randomHex}`;
  const tokenPrefix = `wcg_app_tok_${shortId}_${randomHex.slice(0, 4)}••••••••••••••••••••${randomHex.slice(-4)}`;
  return { rawToken, tokenPrefix };
}

/**
 * Verify Store Access via Store API Key, Third-party Token, or Member Session.
 * Strictly enforces store boundaries (Cross-store access returns 403 Forbidden).
 * Rate limits API Keys & Tokens to 600 calls/minute.
 */
export async function verifyStoreApiAccess(
  request: Request,
  env: { DB: D1Database; JWT_SECRET?: string; ADMIN_SYNC_SECRET?: string },
  options: {
    targetSellerId?: string;
    targetSlug?: string;
    requiredRole?: 'ANY' | 'MANAGE_STOCK' | 'OWNER';
    requiredScope?: string;
    allowReadOnly?: boolean;
  } = {}
): Promise<StoreAuthResult> {
  const { targetSellerId, targetSlug, requiredRole = 'ANY' } = options;

  if (!env.DB) {
    return { authorized: false, status: 500, error: 'Database is not ready.' };
  }

  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';

  // 1. Extract Candidate Tokens
  const storeKeyHeader = request.headers.get('X-Store-Key') || request.headers.get('x-store-key') || '';
  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();

  const tokenCandidate = (storeKeyHeader.trim() || bearerToken).trim();

  // 2. Case A: Dedicated Store API Key (starts with wcg_sk_)
  if (tokenCandidate.startsWith('wcg_sk_')) {
    const keyHash = await computeSha256(tokenCandidate);

    const apiKey = await env.DB
      .prepare(`
        SELECT * FROM seller_api_keys 
        WHERE key_hash = ? AND is_active = 1 AND (revoked_at IS NULL OR revoked_at = '')
        LIMIT 1
      `)
      .bind(keyHash)
      .first<SellerApiKeyRecord>();

    if (!apiKey) {
      return {
        authorized: false,
        status: 401,
        error: 'Store API key is invalid, revoked, or expired.',
      };
    }

    // Rate Limit Check (Max 600 calls/minute per key — ST-01 fail-closed 503 on D1 errors)
    let rateCheck: { recent_calls: number } | null = null;
    try {
      rateCheck = await env.DB
        .prepare(`
          SELECT COUNT(*) as recent_calls 
          FROM seller_api_call_logs 
          WHERE key_id = ? AND created_at >= datetime('now', '-1 minute')
        `)
        .bind(apiKey.id)
        .first<{ recent_calls: number }>();
    } catch (rateErr: any) {
      if (!/no such table:\s*seller_api_call_logs/i.test(String(rateErr?.message || rateErr || ''))) {
        console.error('[Store API Key RateLimit D1 Error]', rateErr);
        return {
          authorized: false,
          status: 503,
          code: 'RATE_LIMIT_UNAVAILABLE',
          errorCode: 'RATE_LIMIT_UNAVAILABLE',
          error: 'Store API rate-limit service is temporarily unavailable.',
        };
      }
      rateCheck = { recent_calls: 0 };
    }

    if (rateCheck && rateCheck.recent_calls >= 600) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 429, clientIp);
      return {
        authorized: false,
        status: 429,
        error: 'API rate limit exceeded (max 600 requests/min). Please retry later.',
      };
    }

    // Fetch Seller
    const seller = await env.DB
      .prepare('SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(apiKey.seller_id)
      .first<SellerRecord>();

    if (!seller) {
      return {
        authorized: false,
        status: 404,
        error: 'Store associated with this API key does not exist or was deleted.',
      };
    }

    // Fail-closed: Block Store API Key if store owner account is BANNED/SUSPENDED or D1 owner check fails (HIGH-05 + ST-01)
    if (seller.owner_member_id) {
      let ownerRow: { status?: string } | null = null;
      try {
        ownerRow = await env.DB
          .prepare('SELECT status FROM members WHERE id = ? LIMIT 1')
          .bind(seller.owner_member_id)
          .first<{ status?: string }>();
      } catch (ownerErr: any) {
        if (!/no such table:\s*members/i.test(String(ownerErr?.message || ownerErr || ''))) {
          console.error('[Store API Key Owner Status D1 Error]', ownerErr);
          return {
            authorized: false,
            status: 503,
            code: 'OWNER_STATUS_CHECK_UNAVAILABLE',
            errorCode: 'OWNER_STATUS_CHECK_UNAVAILABLE',
            error: 'Unable to verify store owner account status. Please retry later.',
          };
        }
        ownerRow = null;
      }
      const ownerStatus = String(ownerRow?.status || '').toUpperCase();
      if (ownerStatus === 'BANNED' || ownerStatus === 'SUSPENDED') {
        await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'OWNER_ACCOUNT_BANNED',
          errorCode: 'OWNER_ACCOUNT_BANNED',
          error: 'Store owner account is banned or suspended — store API key access denied.',
        };
      }
    }

    // Strict Boundary Check (Cannot touch other stores)
    if (targetSellerId && targetSellerId !== apiKey.seller_id) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Access denied: API key cannot operate on another store (Cross-store Access Denied).',
      };
    }

    if (targetSlug && seller.slug !== targetSlug) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Access denied: API key does not match the requested store slug.',
      };
    }

    // Hard block STORE_API_KEY (wcg_sk_*, even scope=FULL) on sensitive payment/webhook/MCP/bot/withdraw/staff/key writes,
    // and also block GET/HEAD on api-keys, rotate-key, event-webhook, sourcing, & withdraw; preserve GET/HEAD masked read-only on sepay|crypto|momo|alipay|webhooks.
    const isSensitiveSellerPath =
      /^\/api\/seller\/(sepay|crypto|momo|alipay|qr-gateways|webhooks|event-webhook|mcp-endpoint|rotate-key|api-keys|apps|subaccounts|staff|discord-bot|telegram-bot|sourcing-config|sourcing-scan|sourcing-candidates|withdraw|payment-country|saas)(\/|$)/i.test(pathname) ||
      /^\/api\/seller\/finance\/withdraw(\/|$)/i.test(pathname) ||
      /\/rotate-key(\/|$)/i.test(pathname);
    const isKeyManagementPath =
      /^\/api\/seller\/(api-keys|rotate-key|event-webhook|sourcing-config|sourcing-scan|sourcing-candidates|withdraw)(\/|$)/i.test(pathname) ||
      /^\/api\/seller\/finance\/withdraw(\/|$)/i.test(pathname) ||
      /\/rotate-key(\/|$)/i.test(pathname);
    const isReadOnlyMethod = method === 'GET' || method === 'HEAD';
    if (isSensitiveSellerPath && (!isReadOnlyMethod || isKeyManagementPath)) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        code: 'INTERACTIVE_SESSION_REQUIRED',
        errorCode: 'INTERACTIVE_SESSION_REQUIRED',
        error: 'INTERACTIVE_SESSION_REQUIRED: Store API keys (wcg_sk_*) cannot modify payment gateways, webhooks, bots, withdrawals, staff, MCP endpoints, or API keys. Please use an interactive web session.',
      };
    }

    // Device Limit Enforcement (Wave P0 — Migration 0107 + P0-C Atomic Insert & Anti-Spoof hdr: prefix):
    // - Explicit X-Device-Id is stored as `hdr:<value>` so it can NEVER spoof fallback `dev_<16hex>` rows.
    // - New device registration uses atomic INSERT ... SELECT ... WHERE COUNT(*) < max_devices.
    try {
      const customDeviceId = (request.headers.get('X-Device-Id') || request.headers.get('x-device-id') || '').trim().slice(0, 120);
      const hasExplicitDeviceId = customDeviceId.length > 0;
      const userAgent = request.headers.get('user-agent') || 'Unknown';
      const effectiveDeviceId = hasExplicitDeviceId
        ? `hdr:${customDeviceId}`
        : `dev_${(await computeSha256(userAgent)).substring(0, 16)}`;

      const existingDevices = await env.DB
        .prepare('SELECT id, key_id, seller_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked FROM seller_api_key_devices WHERE key_id = ?')
        .bind(apiKey.id)
        .all<SellerApiKeyDeviceRecord>();
      const deviceList = existingDevices.results || [];

      const matchesExplicitOrLegacy = (stored: string) =>
        hasExplicitDeviceId
          ? stored === effectiveDeviceId || (!stored.startsWith('dev_') && stored === customDeviceId)
          : stored === effectiveDeviceId;

      for (const dev of deviceList) {
        if (Number(dev.is_blocked || 0) !== 1) continue;
        const storedDevId = String(dev.device_id || '').trim();
        const ipMatch = dev.ip_address === clientIp;
        const deviceMatch = Boolean(storedDevId && matchesExplicitOrLegacy(storedDevId));
        if (ipMatch || deviceMatch) {
          await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
          await insertSecurityAuditLog(env.DB, {
            actorName: seller.slug || apiKey.seller_id,
            action: 'SELLER_API_KEY_DEVICE_BLOCKED',
            targetId: apiKey.id,
            severity: 'WARN',
            ipAddress: clientIp,
            details: { sellerId: apiKey.seller_id, keyPrefix: apiKey.key_prefix, deviceId: effectiveDeviceId, endpoint: pathname },
          });
          return {
            authorized: false,
            status: 403,
            code: 'DEVICE_BLOCKED',
            errorCode: 'DEVICE_BLOCKED',
            error: `Device or network address (${clientIp}) has been blocked by the store owner on API key '${apiKey.name}'.`,
          };
        }
      }

      let matchedDevice: SellerApiKeyDeviceRecord | null = null;
      for (const dev of deviceList) {
        if (Number(dev.is_blocked || 0) === 1) continue;
        const storedDeviceId = String(dev.device_id || '').trim();
        const isSlotMatch = hasExplicitDeviceId
          ? Boolean(storedDeviceId && matchesExplicitOrLegacy(storedDeviceId))
          : (storedDeviceId === effectiveDeviceId && dev.ip_address === clientIp) ||
            (!storedDeviceId && dev.ip_address === clientIp);
        if (isSlotMatch) {
          matchedDevice = dev;
          break;
        }
      }

      if (matchedDevice) {
        await env.DB
          .prepare("UPDATE seller_api_key_devices SET last_seen_at = datetime('now'), ip_address = ?, device_id = ? WHERE id = ?")
          .bind(clientIp, effectiveDeviceId || matchedDevice.device_id, matchedDevice.id)
          .run()
          .catch(() => {});
      } else {
        const rawMax = Number(apiKey.max_devices);
        const maxDevices = Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(50, Math.floor(rawMax)) : 1;
        const activeCount = deviceList.filter((d) => Number(d.is_blocked || 0) !== 1).length;
        const newDevId = `sak_dev_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
        const insRes: any = await env.DB
          .prepare(
            hasExplicitDeviceId
              ? `
                INSERT INTO seller_api_key_devices (id, key_id, seller_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked)
                SELECT ?, ?, ?, ?, ?, datetime('now'), datetime('now'), 0
                WHERE (SELECT COUNT(*) FROM seller_api_key_devices WHERE key_id = ? AND COALESCE(is_blocked, 0) = 0) < ?
                  AND NOT EXISTS (
                    SELECT 1 FROM seller_api_key_devices
                    WHERE key_id = ? AND (device_id = ? OR (COALESCE(is_blocked, 0) = 1 AND ip_address = ?))
                  )
              `
              : `
                INSERT INTO seller_api_key_devices (id, key_id, seller_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked)
                SELECT ?, ?, ?, ?, ?, datetime('now'), datetime('now'), 0
                WHERE (SELECT COUNT(*) FROM seller_api_key_devices WHERE key_id = ? AND COALESCE(is_blocked, 0) = 0) < ?
                  AND NOT EXISTS (
                    SELECT 1 FROM seller_api_key_devices
                    WHERE key_id = ? AND ((device_id = ? AND ip_address = ?) OR (COALESCE(is_blocked, 0) = 1 AND (ip_address = ? OR device_id = ?)))
                  )
              `
          )
          .bind(
            ...(hasExplicitDeviceId
              ? [newDevId, apiKey.id, apiKey.seller_id, clientIp, effectiveDeviceId, apiKey.id, maxDevices, apiKey.id, effectiveDeviceId, clientIp]
              : [newDevId, apiKey.id, apiKey.seller_id, clientIp, effectiveDeviceId, apiKey.id, maxDevices, apiKey.id, effectiveDeviceId, clientIp, clientIp, effectiveDeviceId])
          )
          .run();

        if (Number(insRes?.meta?.changes || 0) === 0) {
          const raceRow = hasExplicitDeviceId
            ? await env.DB
                .prepare('SELECT id, is_blocked FROM seller_api_key_devices WHERE key_id = ? AND device_id = ? LIMIT 1')
                .bind(apiKey.id, effectiveDeviceId)
                .first<{ id?: string; is_blocked?: number }>()
                .catch(() => null)
            : await env.DB
                .prepare('SELECT id, is_blocked FROM seller_api_key_devices WHERE key_id = ? AND device_id = ? AND ip_address = ? LIMIT 1')
                .bind(apiKey.id, effectiveDeviceId, clientIp)
                .first<{ id?: string; is_blocked?: number }>()
                .catch(() => null);
          if (raceRow?.id && Number(raceRow.is_blocked || 0) === 1) {
            await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
            return {
              authorized: false,
              status: 403,
              code: 'DEVICE_BLOCKED',
              errorCode: 'DEVICE_BLOCKED',
              error: `Device or network address (${clientIp}) has been blocked by the store owner on API key '${apiKey.name}'.`,
            };
          }
          if (!raceRow?.id) {
            await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
            await insertSecurityAuditLog(env.DB, {
              actorName: seller.slug || apiKey.seller_id,
              action: 'SELLER_API_KEY_DEVICE_LIMIT',
              targetId: apiKey.id,
              severity: 'WARN',
              ipAddress: clientIp,
              details: {
                sellerId: apiKey.seller_id,
                keyPrefix: apiKey.key_prefix,
                deviceId: effectiveDeviceId,
                currentDevices: Math.max(activeCount, maxDevices),
                maxDevices,
                endpoint: pathname,
              },
            });
            return {
              authorized: false,
              status: 403,
              code: 'DEVICE_LIMIT_EXCEEDED',
              errorCode: 'DEVICE_LIMIT_EXCEEDED',
              error: `Connection rejected: Active devices (${Math.max(activeCount, maxDevices)}/${maxDevices}) reached the limit for API key '${apiKey.name}'. Increase the limit or remove an old device in Store API Keys.`,
            };
          }
        }
      }
    } catch (devErr: any) {
      const msg = String(devErr?.message || devErr || '');
      if (!msg.includes('no such table: seller_api_key_devices')) {
        throw devErr;
      }
    }

    const grantedScopes = parseSellerKeyScopes(apiKey.scope);
    const isFullKey = grantedScopes.has('FULL');
    const hasAnyWriteScope = isFullKey || Array.from(grantedScopes).some((s) => SELLER_WRITE_SCOPE_SET.has(s));
    const isSellerMcpPath = pathname === '/api/mcp/seller';
    const isFinanceReadOnlyRoot = isReadOnlyMethod && pathname === '/api/seller/finance';
    const isAffiliateOrPromoPath =
      pathname.includes('/affiliate') || pathname.includes('/promo-extensions') || pathname.includes('/deal-hunter');

    // Scope check: Scoped keys can never manage API keys, withdrawals, or staff/subaccounts.
    // GET /api/seller/finance is allowed strictly read-only when READ_ONLY (or FULL) is enabled; writes/withdrawals are NEVER allowed.
    if (
      !isFullKey &&
      (pathname.includes('/api/seller/api-keys') ||
        pathname.includes('/api/seller/staff') ||
        pathname.includes('/api/seller/subaccounts') ||
        pathname.includes('/api/seller/finance/withdraw') ||
        pathname.includes('/api/seller/withdraw') ||
        (pathname.includes('/api/seller/finance') && !isFinanceReadOnlyRoot))
    ) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        code: 'MISSING_SCOPE',
        errorCode: 'MISSING_SCOPE',
        error: `Scoped API key (${apiKey.scope}) is not permitted to access withdrawals, staff, or API key management.`,
      };
    }

    // Explicit caller-provided requiredScope check
    if (options.requiredScope && !isFullKey) {
      const reqScopeToken = mapSellerScopeAlias(options.requiredScope);
      if (SELLER_GRANULAR_SCOPE_SET.has(reqScopeToken) && !hasSellerKeyScope(apiKey.scope, reqScopeToken as SellerGranularScope)) {
        await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'MISSING_SCOPE',
          errorCode: 'MISSING_SCOPE',
          error: `Store API key (${apiKey.scope}) lacks required scope ${reqScopeToken}.`,
        };
      }
    }

    // Granular REST scope mapping for non-FULL keys (POST /api/mcp/seller enforces per-tool granular scopes inside mcp_seller_routes)
    if (!isFullKey && !isSellerMcpPath) {
      const isWriteMethod = method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH';

      if (isWriteMethod && !hasAnyWriteScope) {
        await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'MISSING_SCOPE',
          errorCode: 'MISSING_SCOPE',
          error: 'This API key is READ_ONLY and cannot perform write operations.',
        };
      }

      if (options.allowReadOnly === false && !hasAnyWriteScope) {
        await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'MISSING_SCOPE',
          errorCode: 'MISSING_SCOPE',
          error: 'This API key is READ_ONLY and cannot perform write operations.',
        };
      }

      let requiredForPath: SellerGranularScope | readonly SellerGranularScope[];
      let requiredLabel: string;

      if (isFinanceReadOnlyRoot) {
        requiredForPath = 'READ_ONLY';
        requiredLabel = 'READ_ONLY';
      } else if (pathname.includes('/search-demand') || pathname.includes('/digital-watch-summary')) {
        requiredForPath = isReadOnlyMethod ? 'READ_ONLY' : 'FULL';
        requiredLabel = isReadOnlyMethod ? 'READ_ONLY' : 'FULL';
      } else if (pathname.includes('/codes') || pathname.includes('/vault')) {
        requiredForPath = isReadOnlyMethod ? ['CODES', 'READ_ONLY'] : 'CODES';
        requiredLabel = 'CODES';
      } else if (pathname.includes('/digital-bundles')) {
        requiredForPath = isReadOnlyMethod ? ['BUNDLES', 'READ_ONLY'] : 'BUNDLES';
        requiredLabel = 'BUNDLES';
      } else if (pathname.includes('/vouchers')) {
        requiredForPath = isReadOnlyMethod ? ['VOUCHERS', 'READ_ONLY'] : 'VOUCHERS';
        requiredLabel = 'VOUCHERS';
      } else if (
        pathname.includes('/products') ||
        pathname.includes('/media') ||
        pathname.includes('/categories') ||
        pathname.includes('/stats')
      ) {
        requiredForPath = isReadOnlyMethod ? ['PRODUCTS', 'READ_ONLY'] : 'PRODUCTS';
        requiredLabel = 'PRODUCTS';
      } else if (pathname.includes('/orders')) {
        requiredForPath = isReadOnlyMethod ? ['ORDERS', 'READ_ONLY'] : 'ORDERS';
        requiredLabel = 'ORDERS';
      } else if (pathname.includes('/disputes')) {
        requiredForPath = isReadOnlyMethod ? ['DISPUTES', 'READ_ONLY'] : 'DISPUTES';
        requiredLabel = 'DISPUTES';
      } else if (pathname.includes('/messages')) {
        requiredForPath = isReadOnlyMethod ? ['MESSAGES', 'READ_ONLY'] : 'MESSAGES';
        requiredLabel = 'MESSAGES';
      } else if (pathname.includes('/bounties')) {
        requiredForPath = isReadOnlyMethod ? ['BOUNTIES', 'READ_ONLY'] : 'BOUNTIES';
        requiredLabel = 'BOUNTIES';
      } else if (isAffiliateOrPromoPath) {
        requiredForPath = isReadOnlyMethod ? ['AFFILIATE_MARKETING', 'READ_ONLY'] : 'AFFILIATE_MARKETING';
        requiredLabel = 'AFFILIATE_MARKETING';
      } else {
        requiredForPath = isReadOnlyMethod ? 'READ_ONLY' : 'FULL';
        requiredLabel = isReadOnlyMethod ? 'READ_ONLY' : 'FULL';
      }

      if (!hasSellerKeyScope(apiKey.scope, requiredForPath)) {
        await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'MISSING_SCOPE',
          errorCode: 'MISSING_SCOPE',
          error: `Store API key (${apiKey.scope}) lacks required scope ${requiredLabel} for ${method} ${pathname}.`,
        };
      }
    }

    const mappedKeyRole: 'OWNER' | 'MANAGE_STOCK' | 'VIEW_ORDERS' = isFullKey
      ? 'OWNER'
      : hasAnyWriteScope
        ? 'MANAGE_STOCK'
        : 'VIEW_ORDERS';

    const allowGranularOwnerBypass =
      (isFinanceReadOnlyRoot && hasSellerKeyScope(apiKey.scope, 'READ_ONLY')) ||
      ((pathname.includes('/affiliate') || pathname.includes('/promo-extensions')) &&
        hasSellerKeyScope(apiKey.scope, isReadOnlyMethod ? ['READ_ONLY', 'AFFILIATE_MARKETING'] : 'AFFILIATE_MARKETING'));

    if (requiredRole === 'OWNER' && mappedKeyRole !== 'OWNER' && !allowGranularOwnerBypass) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        code: 'MISSING_SCOPE',
        errorCode: 'MISSING_SCOPE',
        error: `Scoped API key (${apiKey.scope}) lacks store OWNER permission for this operation.`,
      };
    }

    if (requiredRole === 'MANAGE_STOCK' && mappedKeyRole === 'VIEW_ORDERS') {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        code: 'MISSING_SCOPE',
        errorCode: 'MISSING_SCOPE',
        error: 'READ_ONLY API key lacks MANAGE_STOCK permission.',
      };
    }

    // Asynchronous usage update
    const nowIso = new Date().toISOString();
    env.DB.prepare(`
      UPDATE seller_api_keys 
      SET call_count = call_count + 1, 
          last_used_at = ?, 
          last_used_endpoint = ?, 
          last_used_ip = ?
      WHERE id = ?
    `).bind(nowIso, pathname, clientIp, apiKey.id).run().catch(() => {});

    await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 200, clientIp);

    return {
      authorized: true,
      authType: 'STORE_API_KEY',
      seller,
      sellerId: seller.id,
      keyId: apiKey.id,
      keyName: apiKey.name,
      scope: apiKey.scope,
      role: mappedKeyRole,
    };
  }

  // 3. Case B: Third-party Application Token (starts with wcg_app_tok_)
  if (tokenCandidate.startsWith('wcg_app_tok_')) {
    const tokenHash = await computeSha256(tokenCandidate);

    const appAuth = await env.DB
      .prepare(`
        SELECT * FROM seller_app_authorizations 
        WHERE token_hash = ? AND status = 'APPROVED' AND (revoked_at IS NULL OR revoked_at = '')
        LIMIT 1
      `)
      .bind(tokenHash)
      .first<SellerAppAuthRecord>();

    if (!appAuth) {
      return {
        authorized: false,
        status: 401,
        error: 'Third-party app token is invalid or has been revoked by the store owner.',
      };
    }

    // Rate Limit Check (Max 600 calls/minute per token — ST-01 fail-closed 503 on D1 errors)
    let rateCheck: { recent_calls: number } | null = null;
    try {
      rateCheck = await env.DB
        .prepare(`
          SELECT COUNT(*) as recent_calls 
          FROM seller_api_call_logs 
          WHERE key_id = ? AND created_at >= datetime('now', '-1 minute')
        `)
        .bind(appAuth.id)
        .first<{ recent_calls: number }>();
    } catch (rateErr: any) {
      if (!/no such table:\s*seller_api_call_logs/i.test(String(rateErr?.message || rateErr || ''))) {
        console.error('[Third-Party Token RateLimit D1 Error]', rateErr);
        return {
          authorized: false,
          status: 503,
          code: 'RATE_LIMIT_UNAVAILABLE',
          errorCode: 'RATE_LIMIT_UNAVAILABLE',
          error: 'Store API rate-limit service is temporarily unavailable.',
        };
      }
      rateCheck = { recent_calls: 0 };
    }

    if (rateCheck && rateCheck.recent_calls >= 600) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 429, clientIp);
      return {
        authorized: false,
        status: 429,
        error: 'App exceeded API rate limit (max 600 requests/min).',
      };
    }

    // Fetch Seller
    const seller = await env.DB
      .prepare('SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(appAuth.seller_id)
      .first<SellerRecord>();

    if (!seller) {
      return {
        authorized: false,
        status: 404,
        error: 'Authorized store does not exist or has been deleted.',
      };
    }

    if (seller.owner_member_id) {
      let ownerRow: { status?: string } | null = null;
      try {
        ownerRow = await env.DB
          .prepare('SELECT status FROM members WHERE id = ? LIMIT 1')
          .bind(seller.owner_member_id)
          .first<{ status?: string }>();
      } catch (ownerErr: any) {
        if (!/no such table:\s*members/i.test(String(ownerErr?.message || ownerErr || ''))) {
          console.error('[Third-Party Token Owner Status D1 Error]', ownerErr);
          return {
            authorized: false,
            status: 503,
            code: 'OWNER_STATUS_CHECK_UNAVAILABLE',
            errorCode: 'OWNER_STATUS_CHECK_UNAVAILABLE',
            error: 'Unable to verify store owner account status. Please retry later.',
          };
        }
        ownerRow = null;
      }
      const ownerStatus = String(ownerRow?.status || '').toUpperCase();
      if (ownerStatus === 'BANNED' || ownerStatus === 'SUSPENDED') {
        await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'OWNER_ACCOUNT_BANNED',
          errorCode: 'OWNER_ACCOUNT_BANNED',
          error: 'Store owner account is banned or suspended.',
        };
      }
    }

    // Strict Boundary Check
    if (targetSellerId && targetSellerId !== appAuth.seller_id) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Access denied: App token cannot access another store.',
      };
    }

    if (targetSlug && seller.slug !== targetSlug) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Access denied: App token does not match requested store slug.',
      };
    }

    // Hard block THIRD_PARTY_TOKEN on sensitive seller payment/webhook/bot/withdraw/staff/key mutations (HIGH-05)
    const isSensitiveAppPath =
      /^\/api\/seller\/(sepay|crypto|momo|alipay|qr-gateways|webhooks|mcp-endpoint|rotate-key|api-keys|apps|subaccounts|staff|discord-bot|telegram-bot|sourcing-config|sourcing-scan|sourcing-candidates|withdraw|payment-country|saas)(\/|$)/i.test(pathname) ||
      /\/rotate-key(\/|$)/i.test(pathname);
    const isAppKeyMgmtPath =
      /^\/api\/seller\/(api-keys|rotate-key|sourcing-config|sourcing-scan|sourcing-candidates)(\/|$)/i.test(pathname) ||
      /\/rotate-key(\/|$)/i.test(pathname);
    const isAppReadOnly = method === 'GET' || method === 'HEAD';
    if (isSensitiveAppPath && (!isAppReadOnly || isAppKeyMgmtPath)) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        code: 'INTERACTIVE_SESSION_REQUIRED',
        errorCode: 'INTERACTIVE_SESSION_REQUIRED',
        error: 'INTERACTIVE_SESSION_REQUIRED: Third-party app tokens cannot modify payment gateways, webhooks, bots, withdrawals, staff, or API keys.',
      };
    }

    // Third-party App Scope Check
    if (appAuth.scope === 'READ_ONLY' && (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH')) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'This app token has READ_ONLY permission.',
      };
    }

    if (appAuth.scope === 'PRODUCTS_ONLY' && !pathname.includes('/products') && !pathname.includes('/media') && !pathname.includes('/vouchers') && !pathname.includes('/codes')) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'This app token is restricted to Products and Code Vault (PRODUCTS_ONLY).',
      };
    }

    if (appAuth.scope === 'ORDERS_ONLY' && !pathname.includes('/orders') && !pathname.includes('/disputes')) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'This app token is restricted to Orders and Disputes (ORDERS_ONLY).',
      };
    }

    if (
      appAuth.scope !== 'FULL' &&
      (pathname.includes('/api/seller/api-keys') ||
        pathname.includes('/api/seller/finance') ||
        pathname.includes('/api/seller/staff') ||
        pathname.includes('/api/seller/subaccounts'))
    ) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: `App token (${appAuth.scope}) cannot perform finance, staff, or API key management operations.`,
      };
    }

    const mappedAppRole: 'OWNER' | 'MANAGE_STOCK' | 'VIEW_ORDERS' =
      appAuth.scope === 'FULL'
        ? 'OWNER'
        : appAuth.scope === 'READ_ONLY'
          ? 'VIEW_ORDERS'
          : 'MANAGE_STOCK';

    if (requiredRole === 'OWNER' && mappedAppRole !== 'OWNER') {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: `App token (${appAuth.scope}) lacks store OWNER permission for this operation.`,
      };
    }

    if (requiredRole === 'MANAGE_STOCK' && mappedAppRole === 'VIEW_ORDERS') {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'READ_ONLY app token lacks MANAGE_STOCK permission.',
      };
    }

    // Asynchronous usage update
    const nowIso = new Date().toISOString();
    env.DB.prepare(`
      UPDATE seller_app_authorizations 
      SET call_count = call_count + 1, 
          last_used_at = ?, 
          last_used_endpoint = ?
      WHERE id = ?
    `).bind(nowIso, pathname, appAuth.id).run().catch(() => {});

    await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 200, clientIp);

    return {
      authorized: true,
      authType: 'THIRD_PARTY_TOKEN',
      seller,
      sellerId: seller.id,
      keyId: appAuth.id,
      keyName: appAuth.app_name,
      scope: appAuth.scope,
      role: mappedAppRole,
    };
  }

  // 4. Case C: Web Member Session Fallback (optimized 1 D1 RTT via db.batch for signed JWT)
  const bearerClean = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  const requestedSellerId = String(
    request.headers.get('X-Seller-Id') || request.headers.get('x-seller-id') || ''
  ).trim();
  let resolvedMember: any = null;
  let seller: any = null;
  let subRole: 'OWNER' | 'MANAGE_STOCK' | 'VIEW_ORDERS' = 'OWNER';

  if (
    (bearerClean.startsWith('pine_edge_tok_') || bearerClean.startsWith('wcg_edge_tok_')) &&
    typeof (env.DB as any).batch === 'function'
  ) {
    try {
      const secret = env.JWT_SECRET || getSigningSecret(env);
      const verified = await verifyToken(bearerClean, [secret]);
      if (verified.valid && verified.userId) {
        const batchRes: any[] = await (env.DB as any).batch([
          env.DB.prepare('SELECT * FROM members WHERE id = ? OR username = ? LIMIT 1').bind(verified.userId, verified.userId),
          env.DB.prepare('SELECT * FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 1').bind(verified.userId),
          env.DB
            .prepare(`
              SELECT s.*, sa.role as sub_role
              FROM seller_subaccounts sa
              JOIN sellers s ON sa.seller_id = s.id
              WHERE sa.member_id = ? AND s.deleted_at IS NULL
              ORDER BY CASE WHEN UPPER(s.status) = 'ACTIVE' THEN 0 WHEN UPPER(s.status) = 'TRIAL' THEN 1 ELSE 2 END, sa.created_at ASC
              LIMIT 1
            `)
            .bind(verified.userId),
        ]);
        const memEntry = batchRes?.[0];
        if (memEntry && Array.isArray(memEntry.results)) {
          const memRow = memEntry.results[0] || null;
          if (memRow) {
            if (memRow.status === 'BANNED') {
              return {
                authorized: false,
                status: 401,
                error: 'Your account has been banned by an administrator.',
              };
            }
            if (isEdgeTokenRevoked(bearerClean, memRow.session_revoked_at, memRow.session_token)) {
              return {
                authorized: false,
                status: 401,
                error: 'Your session has been revoked. Please sign in again.',
              };
            }
            resolvedMember = memRow;
            // Only resolve default seller from fast-path when caller did NOT specify X-Seller-Id
            if (!requestedSellerId && memRow.id === verified.userId) {
              const ownRow = batchRes?.[1]?.results?.[0] || null;
              const subRow = batchRes?.[2]?.results?.[0] || null;
              const isDormantAutoShopFast =
                Boolean(ownRow) &&
                String(ownRow?.status || '').toUpperCase() === 'DORMANT' &&
                (ownRow?.is_auto_provisioned === undefined || Number(ownRow.is_auto_provisioned) === 1);
              if (!ownRow || isDormantAutoShopFast) {
                if (subRow) {
                  seller = subRow;
                  subRole = subRow.sub_role;
                } else if (ownRow) {
                  seller = ownRow;
                  subRole = 'OWNER';
                }
              } else {
                seller = ownRow;
                subRole = 'OWNER';
              }
            }
          }
        }
      }
    } catch {}
  }

  let memberAuthSource: 'SESSION' | 'USER_API_KEY' = 'SESSION';
  let memberUserApiKey: any = undefined;

  if (!resolvedMember) {
    const memberAuth = await verifyMemberAuth(request, env as any);
    if (!memberAuth.authorized || !memberAuth.member) {
      return {
        authorized: false,
        status: 401,
        error: memberAuth.error || 'Please provide a Store API key (X-Store-Key / Authorization: Bearer wcg_sk_...) or sign in.',
      };
    }
    resolvedMember = memberAuth.member;
    memberAuthSource = memberAuth.authSource || 'SESSION';
    memberUserApiKey = memberAuth.apiKey;

    // Personal User API Keys (`wcg_ai_usr_*`) are strictly forbidden from Seller credential/key & gateway config mutation routes
    if (memberAuthSource === 'USER_API_KEY') {
      const pLower = pathname.toLowerCase();
      const methodUpper = request.method.toUpperCase();
      if (
        pLower.startsWith('/api/seller/api-keys') ||
        pLower.startsWith('/api/seller/apps') ||
        pLower.startsWith('/api/seller/subaccounts') ||
        pLower.startsWith('/api/seller/staff') ||
        pLower.startsWith('/api/seller/sourcing-config') ||
        pLower.startsWith('/api/seller/sourcing-scan') ||
        pLower.startsWith('/api/seller/sourcing-candidates') ||
        pLower.includes('/rotate-key') ||
        pLower.includes('/test-connection') ||
        /^\/api\/bounties\/[^/]+\/proposals(\/|$)/.test(pLower) ||
        (methodUpper !== 'GET' &&
          methodUpper !== 'HEAD' &&
          (/^\/api\/seller\/(sepay|momo|crypto|alipay)\/?$/.test(pLower) ||
            /^\/api\/seller\/(qr-gateways|webhooks|mcp-endpoint|discord-bot|telegram-bot|payment-country|saas)(\/|$)/.test(pLower)))
      ) {
        return {
          authorized: false,
          status: 403,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          errorCode: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Personal API keys cannot create/rotate store keys, apps, sub-accounts, or modify SePay/MoMo gateway settings. Please use the interactive web portal.',
        };
      }
    }
  }

  const memberId = resolvedMember.id;

  if (!seller) {
    if (requestedSellerId) {
      const ownedRequested = await env.DB
        .prepare('SELECT * FROM sellers WHERE id = ? AND owner_member_id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(requestedSellerId, memberId)
        .first<SellerRecord>();
      if (ownedRequested) {
        seller = ownedRequested;
        subRole = 'OWNER';
      } else {
        const subRequested = await env.DB
          .prepare(`
            SELECT s.*, sa.role as sub_role
            FROM seller_subaccounts sa
            JOIN sellers s ON sa.seller_id = s.id
            WHERE sa.member_id = ? AND sa.seller_id = ? AND s.deleted_at IS NULL
            LIMIT 1
          `)
          .bind(memberId, requestedSellerId)
          .first<any>();
        if (subRequested) {
          seller = subRequested;
          subRole = subRequested.sub_role;
        } else {
          return {
            authorized: false,
            status: 403,
            code: 'SELLER_SWITCH_FORBIDDEN',
            error: 'Access denied: You do not have access to the store requested via X-Seller-Id.',
          };
        }
      }
    } else {
      const ownSeller = await env.DB
        .prepare('SELECT * FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 1')
        .bind(memberId)
        .first<SellerRecord & { is_auto_provisioned?: number }>();

      const isDormantAutoShop =
        Boolean(ownSeller) &&
        String(ownSeller?.status || '').toUpperCase() === 'DORMANT' &&
        (ownSeller?.is_auto_provisioned === undefined || Number(ownSeller.is_auto_provisioned) === 1);

      // Prefer assigned employer store in seller_subaccounts when member has no store OR only has an unused auto-provisioned DORMANT shell
      if (!ownSeller || isDormantAutoShop) {
        const sub = await env.DB
          .prepare(`
            SELECT s.*, sa.role as sub_role
            FROM seller_subaccounts sa
            JOIN sellers s ON sa.seller_id = s.id
            WHERE sa.member_id = ? AND s.deleted_at IS NULL
            ORDER BY CASE WHEN UPPER(s.status) = 'ACTIVE' THEN 0 WHEN UPPER(s.status) = 'TRIAL' THEN 1 ELSE 2 END, sa.created_at ASC
            LIMIT 1
          `)
          .bind(memberId)
          .first<any>()
          .catch(() => null);

        if (sub) {
          seller = sub;
          subRole = sub.sub_role;
        } else if (ownSeller) {
          seller = ownSeller;
          subRole = 'OWNER';
        }
      } else {
        seller = ownSeller;
        subRole = 'OWNER';
      }
    }
  }

  if (!seller) {
    return {
      authorized: false,
      authType: 'MEMBER_SESSION',
      status: 404,
      error: 'You do not own a store and are not assigned as staff in any store.',
    };
  }

  // Cross-store Boundary Check
  if (targetSellerId && targetSellerId !== seller.id) {
    return {
      authorized: false,
      status: 403,
      error: 'Access denied: You do not have permission to access another store.',
    };
  }

  if (targetSlug && seller.slug !== targetSlug) {
    return {
      authorized: false,
      status: 403,
      error: 'Access denied: Your store does not match this route.',
    };
  }

  // Role Check for Subaccount
  if (requiredRole === 'OWNER' && subRole !== 'OWNER') {
    return {
      authorized: false,
      status: 403,
      error: 'Only the store owner can perform this action.',
    };
  }

  if (requiredRole === 'MANAGE_STOCK' && subRole !== 'OWNER' && subRole !== 'MANAGE_STOCK') {
    return {
      authorized: false,
      status: 403,
      error: 'Sub-account requires MANAGE_STOCK permission for this action.',
    };
  }

  return {
    authorized: true,
    authType: memberAuthSource === 'USER_API_KEY' ? 'USER_API_KEY' : 'MEMBER_SESSION',
    authSource: memberAuthSource,
    userApiKey: memberUserApiKey,
    seller,
    sellerId: seller.id,
    memberId,
    member: {
      id: memberId,
      username: resolvedMember.username,
      email: resolvedMember.email,
      role: resolvedMember.role,
    },
    role: subRole,
  };
}

/**
 * Log Store API calls for audit trail and rate-limiting
 */
export async function logStoreApiCall(
  db: D1Database,
  sellerId: string,
  keyId: string,
  authType: string,
  endpoint: string,
  method: string,
  statusCode: number,
  ipAddress: string
): Promise<void> {
  const logId = `call_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
  await db
    .prepare(`
      INSERT INTO seller_api_call_logs (id, seller_id, key_id, auth_type, endpoint, method, status_code, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `)
    .bind(logId, sellerId, keyId, authType, endpoint, method, statusCode, ipAddress)
    .run()
    .catch(() => {});
}
