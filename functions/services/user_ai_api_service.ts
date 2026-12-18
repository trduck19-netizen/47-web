import { computeSha256 } from './mission_service';
import { sendTransactionalEmail } from './email_service';
import { secureRandomFloat } from './secure_random';

export interface UserAiApiKeyRecord {
  id: string;
  member_id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  scopes: string; // JSON string array
  wallet_permissions: string; // JSON UserAiWalletPermissions
  daily_spend_limit: number;
  daily_spent_today: number;
  daily_spent_date: string;
  daily_withdraw_limit: number;
  daily_withdrawn_today: number;
  max_devices: number;
  min_seller_trust_score?: number;
  is_active: number;
  call_count: number;
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string;
  last_used_endpoint: string;
  last_used_ip: string;
  created_at: string;
  updated_at: string;
}

export interface UserAiWalletPermissions {
  payment_enabled: boolean;        // Master manual switch (default FALSE; API cannot self-enable)
  auto_approve_pay: boolean;       // Manual switch allowing AI to auto-approve & pay orders within daily/per-order cap
  wallet_view: boolean;
  wallet_deposit: boolean;
  wallet_pay: boolean;
  seller_withdraw: boolean;
  per_order_spend_limit?: number;  // Optional per-order Core cap (0 = governed by daily_spend_limit)
  payment_confirmed_at?: string | null;
}

export function parseUserAiWalletPermissions(raw: unknown): UserAiWalletPermissions {
  let obj: any = {};
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw || '{}');
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw;
  }
  const paymentEnabled = Boolean(obj.payment_enabled);
  const perOrderLimit = Math.max(0, Math.floor(Number(obj.per_order_spend_limit || 0) || 0));
  return {
    payment_enabled: paymentEnabled,
    auto_approve_pay: paymentEnabled && Boolean(obj.auto_approve_pay),
    wallet_view: paymentEnabled && Boolean(obj.wallet_view),
    wallet_deposit: paymentEnabled && Boolean(obj.wallet_deposit),
    wallet_pay: paymentEnabled && Boolean(obj.wallet_pay),
    seller_withdraw: paymentEnabled && Boolean(obj.seller_withdraw),
    per_order_spend_limit: perOrderLimit,
    payment_confirmed_at: typeof obj.payment_confirmed_at === 'string' ? obj.payment_confirmed_at : null,
  };
}

export interface UserAiApiDeviceRecord {
  id: string;
  key_id: string;
  member_id: string;
  ip_address: string;
  device_id: string;
  first_seen_at: string;
  last_seen_at: string;
  is_blocked: number;
}

export interface UserAiApiCallLogRecord {
  id: string;
  key_id: string;
  member_id: string;
  key_prefix: string;
  endpoint: string;
  method: string;
  status_code: number;
  ip_address: string;
  device_id: string;
  error_code: string;
  response_summary: string;
  response_time_ms?: number;
  created_at: string;
}

export interface UserAiSecurityAlertRecord {
  id: string;
  key_id: string;
  member_id: string;
  ip_address: string;
  device_id: string;
  status: 'UNACKNOWLEDGED' | 'ACKNOWLEDGED';
  email_sent_count: number;
  first_alert_at: string;
  last_email_sent_at: string;
  acknowledged_at: string | null;
  created_at: string;
}

export interface UserAiAuthResult {
  authorized: boolean;
  status?: number;
  error?: string;
  errorCode?: string;
  member?: any;
  memberId?: string;
  apiKey?: UserAiApiKeyRecord;
  keyId?: string;
  keyName?: string;
  scopes?: string[];
  walletPermissions?: UserAiWalletPermissions;
}

// 12 non-payment member permission scopes (Full Account Management except Payment)
export const ALL_USER_AI_SCOPES = [
  'profile',            // View and update profile, avatar, phone (password/email changes forbidden)
  'addresses_wishlist', // Shipping address book, wishlist, tracked items
  'shopping',           // Cart, order/shipment lookup, create PENDING_PAYMENT orders (0 wallet debit)
  'reviews',            // Product reviews for purchased items, comments, code issue reports
  'disputes',           // Confirm delivery, open order disputes/warranty claims
  'rewards',            // Missions, giveaways, rewards
  'digital',            // Digital price/stock alerts & bundle quotes
  'messages',           // Read & send support / seller messages
  'peer_market',        // Manage 0-fee Peer Direct Trade listings, offers, and trades
  'sponsored_read',     // View sponsored campaigns/auctions & cancel pre-launch (booking/bidding requires Payment)
  'notifications',      // Notification preferences, personal Telegram linking, recurring invoices
  'seller',             // Manage store, products, code vault, orders, Telegram bot, affiliate partnerships (if store owner)
] as const;

export type UserAiScope = typeof ALL_USER_AI_SCOPES[number];

export const USER_AI_FULL_ACCOUNT_SCOPES: readonly UserAiScope[] = [...ALL_USER_AI_SCOPES];

export function extractUserAiKeyFromRequest(request: Request): string {
  const customHeader = (request.headers.get('X-User-AI-Key') || request.headers.get('x-user-ai-key') || '').trim();
  if (customHeader.startsWith('wcg_ai_usr_')) return customHeader;
  const authHeader = request.headers.get('Authorization') || '';
  const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (bearer.startsWith('wcg_ai_usr_')) return bearer;
  const apiKeyHeader = (request.headers.get('X-Api-Key') || request.headers.get('x-api-key') || '').trim();
  if (apiKeyHeader.startsWith('wcg_ai_usr_')) return apiKeyHeader;
  return '';
}

export type UserAiRoutePolicy =
  | { kind: 'FORBIDDEN'; reason: string }
  | { kind: 'SCOPED'; scope: UserAiScope }
  | { kind: 'PUBLIC' };

/**
 * Central policy mapper for every `/api/*` request carrying a User Personal API key (`wcg_ai_usr_*`).
 * Hard-blocks all Admin, API-key self-management, password/email security, and Seller credential routes.
 */
export function resolveUserAiEndpointPolicy(pathname: string, method: string): UserAiRoutePolicy {
  const p = String(pathname || '').toLowerCase();
  const m = String(method || 'GET').toUpperCase();

  // 1. Hard-blocked security-sensitive & admin routes (Session-only forever)
  const forbidden: Array<{ re: RegExp; reason: string }> = [
    { re: /^\/api\/admin(\/|$)/, reason: 'Personal API keys cannot access Admin routes (/api/admin/*).' },
    { re: /^\/api\/api-keys(\/|$)/, reason: 'Personal API keys cannot access Admin API Key management.' },
    { re: /^\/api\/user\/ai-keys(\/|$)/, reason: 'Personal API keys cannot create, edit, enable payments on, or revoke API keys.' },
    { re: /^\/api\/user\/ai-approvals(\/|$)/, reason: 'Personal API keys cannot view or self-approve Human-in-the-Loop approvals (/api/user/ai-approvals/*).' },
    { re: /^\/api\/user\/push-subscriptions(\/|$)/, reason: 'Managing PWA Web Push subscriptions (/api/user/push-subscriptions/*) requires an interactive web session.' },
    { re: /^\/api\/auth\/reset-password(\/|$)/, reason: 'Password reset must be performed directly in an interactive web session.' },
    { re: /^\/api\/auth\/change-password(\/|$)/, reason: 'Password change must be performed directly in an interactive web session.' },
    { re: /^\/api\/auth\/change-email(\/|$)/, reason: 'Email change must be performed directly in an interactive web session.' },
    { re: /^\/api\/auth\/verify-email(\/|$)/, reason: 'Email verification must be performed directly in an interactive web session.' },
    { re: /^\/api\/auth\/passkey(\/|$)/, reason: 'WebAuthn Passkey management and login must be performed directly in an interactive web session.' },
    { re: /^\/api\/seller\/api-keys(\/|$)/, reason: 'Managing store API keys (wcg_sk_*) requires an interactive web session.' },
    { re: /^\/api\/seller\/event-webhook(\/|$)/, reason: 'Managing outbound event webhooks requires an interactive web session.' },
    { re: /^\/api\/seller\/apps(\/|$)/, reason: 'Managing third-party store apps requires an interactive web session.' },
    { re: /^\/api\/seller\/subaccounts(\/|$)/, reason: 'Managing store sub-accounts requires an interactive web session.' },
    { re: /^\/api\/seller\/saas(\/|$)/, reason: 'Managing Seller Pro SaaS subscriptions (/api/seller/saas/*) requires an interactive web session.' },
    { re: /^\/api\/seller\/sourcing-(config|scan|candidates)(\/|$)/, reason: 'Managing Telegram API Sourcing Bot (/api/seller/sourcing-*) requires an interactive web session.' },
    { re: /^\/api\/seller\/(sepay|momo|crypto|alipay)\/(rotate-key|test-connection)(\/|$)/, reason: 'Rotating store payment gateway secrets or testing connections requires an interactive web session.' },
    { re: /^\/api\/bounties\/[^/]+\/proposals(\/|$)/, reason: 'Personal API keys cannot submit bounty offers on behalf of a store.' },
    { re: /^\/api\/(db-status|init-database|migrate|sync|translations)(\/|$)/, reason: 'System administrative endpoints do not allow Personal API keys.' },
    { re: /^\/api\/mcp\/seller(\/|$)/, reason: 'Personal API keys cannot access the Seller MCP endpoint (/api/mcp/seller).' },
    { re: /^\/api\/mcp\/admin(\/|$)/, reason: 'Personal API keys cannot access the Admin MCP endpoint (/api/mcp/admin).' },
  ];
  for (const item of forbidden) {
    if (item.re.test(p)) return { kind: 'FORBIDDEN', reason: item.reason };
  }
  if (m !== 'GET' && /^\/api\/seller\/(sepay|momo|crypto|alipay|webhooks|telegram-bot|discord-bot|qr-gateways)(\/|$)/.test(p)) {
    return {
      kind: 'FORBIDDEN',
      reason: 'Modifying store payment gateways, shipping webhooks, or Telegram Bot settings requires an interactive web session.',
    };
  }

  // 2. Scoped user-account feature routes
  if (
    /^\/api\/orders\/[^/]+\/(dispute|confirm-received)(\/|$)/.test(p) ||
    /^\/api\/seller-orders\/[^/]+\/(dispute|report)(\/|$)/.test(p) ||
    /^\/api\/ip-copyright-reports(\/|$)/.test(p)
  ) {
    return { kind: 'SCOPED', scope: 'disputes' };
  }
  if (
    p.startsWith('/api/reviews') ||
    /^\/api\/products\/[^/]+\/reviews(\/|$)/.test(p) ||
    /^\/api\/games\/[^/]+\/comments(\/|$)/.test(p) ||
    p.startsWith('/api/code-reports') ||
    /\/rate$/.test(p)
  ) {
    return { kind: 'SCOPED', scope: 'reviews' };
  }
  if (p.startsWith('/api/seller/') || p === '/api/seller') {
    return { kind: 'SCOPED', scope: 'seller' };
  }
  if (p.startsWith('/api/user/addresses') || p.startsWith('/api/user/wishlist')) {
    return { kind: 'SCOPED', scope: 'addresses_wishlist' };
  }
  if (p.startsWith('/api/messages')) {
    return { kind: 'SCOPED', scope: 'messages' };
  }
  if (p.startsWith('/api/peer-market')) {
    return { kind: 'SCOPED', scope: 'peer_market' };
  }
  if (p.startsWith('/api/digital/watch') || /^\/api\/digital\/bundles\/[^/]+\/quotes/.test(p)) {
    return { kind: 'SCOPED', scope: 'digital' };
  }
  if (p.startsWith('/api/sponsored')) {
    if (m === 'GET' && (p === '/api/sponsored/active' || p === '/api/sponsored/zones')) {
      return { kind: 'PUBLIC' };
    }
    return { kind: 'SCOPED', scope: 'sponsored_read' };
  }
  if (p === '/api/deal-hunter' || p.startsWith('/api/deal-hunter/')) {
    if (m === 'GET' && p === '/api/deal-hunter/config') {
      return { kind: 'PUBLIC' };
    }
    return { kind: 'SCOPED', scope: 'shopping' };
  }
  if (
    p.startsWith('/api/orders') ||
    p.startsWith('/api/seller-orders') ||
    p.startsWith('/api/shipping') ||
    p.startsWith('/api/cart') ||
    p.startsWith('/api/checkout') ||
    p.startsWith('/api/bounties') ||
    p.startsWith('/api/downloads') ||
    p.startsWith('/api/trials') ||
    p.startsWith('/api/my-seller-orders') ||
    p === '/api/store/my-offer' ||
    p === '/api/vouchers/redeem'
  ) {
    return { kind: 'SCOPED', scope: 'shopping' };
  }
  if (p.startsWith('/api/missions') || p.startsWith('/api/rewards') || p.startsWith('/api/giveaways')) {
    return { kind: 'SCOPED', scope: 'rewards' };
  }
  if (p.startsWith('/api/notifications') || p.startsWith('/api/billing') || p.startsWith('/api/telegram')) {
    return { kind: 'SCOPED', scope: 'notifications' };
  }
  if (
    p === '/api/auth/me' ||
    p === '/api/me' ||
    p.startsWith('/api/user/profile') ||
    p === '/api/legal/terms-acceptance'
  ) {
    return { kind: 'SCOPED', scope: 'profile' };
  }
  if (p.startsWith('/api/mcp/buyer') || p.startsWith('/api/mcp/stores/')) {
    return { kind: 'SCOPED', scope: 'shopping' };
  }

  return { kind: 'PUBLIC' };
}

/**
 * Generate a random Personal AI API key for a member
 * Returns rawKey (displayed ONCE on creation) and masked keyPrefix for storage & UI display
 */
export async function generateUserAiApiKey(memberId: string): Promise<{ rawKey: string; keyPrefix: string; keyHash: string }> {
  const shortId = memberId.replace(/^usr_|^mem_/, '').slice(0, 8);
  const randomBytes = new Uint8Array(20);
  crypto.getRandomValues(randomBytes);
  const randomHex = Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  const rawKey = `wcg_ai_usr_${shortId}_${randomHex}`;
  const keyPrefix = `wcg_ai_usr_${shortId}_${randomHex.slice(0, 4)}••••••••••••••••••••${randomHex.slice(-4)}`;
  const keyHash = await computeSha256(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

/**
 * Authenticate request using a User AI API Key (Groups 2, 3, 4, 5)
 * Enforces:
 * 1. Key validity, expiration, and revocation status
 * 2. Rate limit: 600 requests/min/key (429)
 * 3. Connected device / IP cap (Group 4 - blocks above max_devices)
 * 4. Scope authorization check (403)
 * 5. Wallet permission & daily spend limit checks (Group 3)
 * 6. Detailed API call logging (Group 5)
 */
export async function verifyUserAiApiAccess(
  request: Request,
  env: { DB: D1Database; [key: string]: any },
  options: {
    requiredScope?: string;
    spendAmount?: number;
    isWithdraw?: boolean;
    requiredWalletPerm?: 'wallet_view' | 'wallet_deposit' | 'wallet_pay' | 'seller_withdraw';
  } = {}
): Promise<UserAiAuthResult> {
  const startTime = Date.now();
  if (!env.DB) {
    return { authorized: false, status: 500, error: 'Database is not ready.' };
  }

  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';
  const customDeviceId = (request.headers.get('X-Device-Id') || request.headers.get('x-device-id') || '').trim().slice(0, 120);
  const hasExplicitDeviceId = customDeviceId.length > 0;
  const userAgent = request.headers.get('user-agent') || 'Unknown';
  const deviceId = hasExplicitDeviceId
    ? `hdr:${customDeviceId}`
    : `dev_${(await computeSha256(userAgent)).substring(0, 16)}`;

  // 1. Extract Authorization Bearer, X-User-AI-Key, or X-Api-Key
  const tokenCandidate = extractUserAiKeyFromRequest(request);

  if (!tokenCandidate || !tokenCandidate.startsWith('wcg_ai_usr_')) {
    return {
      authorized: false,
      status: 401,
      error: 'Invalid User AI API key or missing wcg_ai_usr_ prefix.',
      errorCode: 'INVALID_AI_KEY',
    };
  }

  // STRICTLY BLOCK administrative or sensitive actions via API keys
  const routePolicy = resolveUserAiEndpointPolicy(pathname, method);
  if (routePolicy.kind === 'FORBIDDEN') {
    // Zero D1 write for unverified callers hitting forbidden endpoints (prevents D1 write-amplification DoS)
    return {
      authorized: false,
      status: 403,
      error: `STRICTLY FORBIDDEN: ${routePolicy.reason}`,
      errorCode: 'FORBIDDEN_OPERATION',
    };
  }

  // 2. Compute SHA-256 hash to locate key in D1
  const keyHash = await computeSha256(tokenCandidate);
  const apiKey = await env.DB
    .prepare(`
      SELECT * FROM user_ai_api_keys 
      WHERE key_hash = ? AND is_active = 1 AND (revoked_at IS NULL OR revoked_at = '')
      LIMIT 1
    `)
    .bind(keyHash)
    .first<UserAiApiKeyRecord>();

  if (!apiKey) {
    // Zero D1 write for unknown/forged API keys (prevents unauthenticated D1 write-amplification DoS)
    return {
      authorized: false,
      status: 401,
      error: 'User AI API key does not exist, was revoked, or is inactive.',
      errorCode: 'KEY_REVOKED_OR_NOT_FOUND',
    };
  }

  // 3. Check expiration timestamp
  if (apiKey.expires_at) {
    const expDate = new Date(apiKey.expires_at).getTime();
    if (Date.now() > expDate) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 401, clientIp, deviceId, 'KEY_EXPIRED', 'API key has expired.', Date.now() - startTime);
      return {
        authorized: false,
        status: 401,
        error: `User AI API key '${apiKey.name}' expired on ${apiKey.expires_at}. Please renew on the web portal.`,
        errorCode: 'KEY_EXPIRED',
      };
    }
  }

  // 4. Rate limit: 600 requests / min / key
  const recentCallsRes = await env.DB
    .prepare(`
      SELECT COUNT(*) as recent_calls 
      FROM user_ai_api_call_logs 
      WHERE key_id = ? AND created_at >= datetime('now', '-1 minute')
    `)
    .bind(apiKey.id)
    .first<{ recent_calls: number }>();

  if (recentCallsRes && recentCallsRes.recent_calls >= 600) {
    await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 429, clientIp, deviceId, 'RATE_LIMIT_EXCEEDED', 'Exceeded 600 requests/min.', Date.now() - startTime);
    return {
      authorized: false,
      status: 429,
      error: 'Rate limit of 600 requests/min exceeded for this API key. Please retry shortly.',
      errorCode: 'RATE_LIMIT_EXCEEDED',
    };
  }

  // 5. Device / IP Management (Group 4)
  const existingDevices = await env.DB
    .prepare('SELECT * FROM user_ai_api_devices WHERE key_id = ?')
    .bind(apiKey.id)
    .all<UserAiApiDeviceRecord>();

  const deviceList = existingDevices.results || [];
  let isMatched = false;

  const matchesExplicitOrLegacy = (stored: string) =>
    hasExplicitDeviceId
      ? stored === deviceId || (!stored.startsWith('dev_') && stored === customDeviceId)
      : stored === deviceId;

  // Scan all rows first to block any IP/Device flagged is_blocked = 1 BEFORE matching valid slots
  for (const dev of deviceList) {
    if (Number(dev.is_blocked || 0) !== 1) continue;
    const storedDevId = String(dev.device_id || '').trim();
    const ipMatch = dev.ip_address === clientIp;
    const deviceMatch = Boolean(storedDevId && matchesExplicitOrLegacy(storedDevId));
    if (ipMatch || deviceMatch) {
      await logAiCall(
        env.DB,
        apiKey.id,
        apiKey.member_id,
        apiKey.key_prefix,
        pathname,
        method,
        403,
        clientIp,
        deviceId,
        'DEVICE_BLOCKED',
        'This device or IP has been blocked by the account owner.',
        Date.now() - startTime
      );
      return {
        authorized: false,
        status: 403,
        error: `Device or network address (${clientIp}) has been blocked from API key '${apiKey.name}'.`,
        errorCode: 'DEVICE_BLOCKED',
      };
    }
  }

  // Match active slot using strict X-Device-Id precedence (Q1 + Anti-Spoof hdr: prefix):
  for (const dev of deviceList) {
    if (Number(dev.is_blocked || 0) === 1) continue;
    const storedDeviceId = String(dev.device_id || '').trim();
    const isSlotMatch = hasExplicitDeviceId
      ? Boolean(storedDeviceId && matchesExplicitOrLegacy(storedDeviceId))
      : (storedDeviceId === deviceId && dev.ip_address === clientIp) ||
        (!storedDeviceId && dev.ip_address === clientIp);

    if (isSlotMatch) {
      isMatched = true;
      await env.DB
        .prepare("UPDATE user_ai_api_devices SET last_seen_at = datetime('now'), ip_address = ?, device_id = ? WHERE id = ?")
        .bind(clientIp, deviceId || storedDeviceId, dev.id)
        .run()
        .catch(() => {});
      break;
    }
  }

  if (!isMatched) {
    const activeDeviceCount = deviceList.filter((d) => Number(d.is_blocked || 0) !== 1).length;
    const rawMax = Number(apiKey.max_devices);
    const maxDevices = Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(50, Math.floor(rawMax)) : 1;
    const newDevId = `uai_dev_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
    const insRes: any = await env.DB
      .prepare(
        hasExplicitDeviceId
          ? `
            INSERT INTO user_ai_api_devices (id, key_id, member_id, ip_address, device_id, first_seen_at, last_seen_at)
            SELECT ?, ?, ?, ?, ?, datetime('now'), datetime('now')
            WHERE (SELECT COUNT(*) FROM user_ai_api_devices WHERE key_id = ? AND COALESCE(is_blocked, 0) = 0) < ?
              AND NOT EXISTS (
                SELECT 1 FROM user_ai_api_devices
                WHERE key_id = ? AND (device_id = ? OR (COALESCE(is_blocked, 0) = 1 AND ip_address = ?))
              )
          `
          : `
            INSERT INTO user_ai_api_devices (id, key_id, member_id, ip_address, device_id, first_seen_at, last_seen_at)
            SELECT ?, ?, ?, ?, ?, datetime('now'), datetime('now')
            WHERE (SELECT COUNT(*) FROM user_ai_api_devices WHERE key_id = ? AND COALESCE(is_blocked, 0) = 0) < ?
              AND NOT EXISTS (
                SELECT 1 FROM user_ai_api_devices
                WHERE key_id = ? AND ((device_id = ? AND ip_address = ?) OR (COALESCE(is_blocked, 0) = 1 AND (ip_address = ? OR device_id = ?)))
              )
          `
      )
      .bind(
        ...(hasExplicitDeviceId
          ? [newDevId, apiKey.id, apiKey.member_id, clientIp, deviceId, apiKey.id, maxDevices, apiKey.id, deviceId, clientIp]
          : [newDevId, apiKey.id, apiKey.member_id, clientIp, deviceId, apiKey.id, maxDevices, apiKey.id, deviceId, clientIp, clientIp, deviceId])
      )
      .run();

    if (Number(insRes?.meta?.changes || 0) === 0) {
      const raceRow = hasExplicitDeviceId
        ? await env.DB
            .prepare('SELECT id, is_blocked FROM user_ai_api_devices WHERE key_id = ? AND device_id = ? LIMIT 1')
            .bind(apiKey.id, deviceId)
            .first<{ id?: string; is_blocked?: number }>()
            .catch(() => null)
        : await env.DB
            .prepare('SELECT id, is_blocked FROM user_ai_api_devices WHERE key_id = ? AND device_id = ? AND ip_address = ? LIMIT 1')
            .bind(apiKey.id, deviceId, clientIp)
            .first<{ id?: string; is_blocked?: number }>()
            .catch(() => null);
      if (raceRow?.id && Number(raceRow.is_blocked || 0) === 1) {
        return {
          authorized: false,
          status: 403,
          error: `Device or network address (${clientIp}) has been blocked from API key '${apiKey.name}'.`,
          errorCode: 'DEVICE_BLOCKED',
        };
      }
      if (!raceRow?.id) {
        const shownCount = Math.max(activeDeviceCount, maxDevices);
        await handleSecurityAlertForDeviceLimit(env, apiKey, clientIp, deviceId);
        await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'DEVICE_LIMIT_EXCEEDED', `Exceeded device connection limit (${shownCount}/${maxDevices}).`, Date.now() - startTime);
        return {
          authorized: false,
          status: 403,
          error: `Connection rejected: Active devices/IPs (${shownCount}/${maxDevices}) exceeded limit for key '${apiKey.name}'. Increase the limit in Account Settings.`,
          errorCode: 'DEVICE_LIMIT_EXCEEDED',
        };
      }
    }
  }

  // 6. Scope permission check (Group 2)
  let allowedScopes: string[] = [];
  try {
    allowedScopes = JSON.parse(apiKey.scopes || '[]');
  } catch {
    allowedScopes = [];
  }

  const reqScope = options.requiredScope || (routePolicy.kind === 'SCOPED' ? routePolicy.scope : undefined);
  const hasScope =
    !reqScope ||
    allowedScopes.includes('full_account') ||
    allowedScopes.includes('*') ||
    allowedScopes.includes(reqScope) ||
    (reqScope === 'profile' && allowedScopes.includes('read_profile')) ||
    (reqScope === 'addresses_wishlist' && (allowedScopes.includes('profile') || allowedScopes.includes('shopping'))) ||
    (reqScope === 'shopping' && (allowedScopes.includes('orders') || allowedScopes.includes('shop'))) ||
    (reqScope === 'digital' && allowedScopes.includes('shopping')) ||
    (reqScope === 'messages' && allowedScopes.includes('notifications'));

  if (!hasScope) {
    await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'SCOPE_FORBIDDEN', `Required scope: ${reqScope}.`, Date.now() - startTime);
    return {
      authorized: false,
      status: 403,
      error: `API key '${apiKey.name}' lacks scope '${reqScope}'. Please grant it in Account Settings.`,
      errorCode: 'SCOPE_FORBIDDEN',
    };
  }

  // 7. Wallet Permission & Spend Cap Check (Group 3 — fail-closed on payment_enabled)
  const walletPerms = parseUserAiWalletPermissions(apiKey.wallet_permissions);

  if (options.requiredWalletPerm) {
    if (!walletPerms[options.requiredWalletPerm]) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_PERMISSION_DENIED', `Wallet permission ${options.requiredWalletPerm} is disabled.`, Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `API key '${apiKey.name}' does not have wallet permission '${options.requiredWalletPerm}' enabled. Enable it manually in Account Settings.`,
        errorCode: 'WALLET_PERMISSION_DENIED',
      };
    }
  }

  // Check daily spending cap (wallet_pay)
  if (options.spendAmount && options.spendAmount > 0) {
    if (!walletPerms.wallet_pay) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_PAY_DISABLED', 'Wallet payment permission is disabled.', Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `API key '${apiKey.name}' is not granted wallet payment permission (wallet_pay).`,
        errorCode: 'WALLET_PAY_DISABLED',
      };
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const dailyLimit = Number(apiKey.daily_spend_limit || 0);

    if (dailyLimit <= 0) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_SPEND_LIMIT_ZERO', 'Daily spend limit is 0.', Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `Daily spend limit for key '${apiKey.name}' is 0 (spending disabled). Increase it in Account Settings.`,
        errorCode: 'WALLET_SPEND_LIMIT_ZERO',
      };
    }

    let spentToday = apiKey.daily_spent_date === todayStr ? Number(apiKey.daily_spent_today || 0) : 0;
    if (spentToday + options.spendAmount > dailyLimit) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_DAILY_LIMIT_EXCEEDED', `Spend ${options.spendAmount} exceeds daily limit ${dailyLimit} (already spent ${spentToday}).`, Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `Transaction rejected: Payment ${options.spendAmount.toLocaleString('en-US')} Core exceeds remaining daily spend cap (${(dailyLimit - spentToday).toLocaleString('en-US')} / ${dailyLimit.toLocaleString('en-US')} Core). Balance unchanged.`,
        errorCode: 'WALLET_DAILY_LIMIT_EXCEEDED',
      };
    }
  }

  // Load owning member record
  const member = await env.DB
    .prepare('SELECT * FROM members WHERE id = ? LIMIT 1')
    .bind(apiKey.member_id)
    .first<any>();

  if (!member) {
    return {
      authorized: false,
      status: 401,
      error: 'Member account associated with this key not found.',
      errorCode: 'MEMBER_NOT_FOUND',
    };
  }

  if (member.status === 'BANNED') {
    return {
      authorized: false,
      status: 403,
      error: 'This user account is suspended or banned.',
      errorCode: 'MEMBER_BANNED',
    };
  }

  // 8. Update key usage metrics (async non-blocking)
  await env.DB
    .prepare(`
      UPDATE user_ai_api_keys 
      SET call_count = call_count + 1,
          last_used_at = datetime('now'),
          last_used_endpoint = ?,
          last_used_ip = ?
      WHERE id = ?
    `)
    .bind(pathname, clientIp, apiKey.id)
    .run()
    .catch(() => {});

  // Log successful API call
  await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 200, clientIp, deviceId, '', 'OK', Date.now() - startTime);

  return {
    authorized: true,
    member,
    memberId: apiKey.member_id,
    apiKey,
    keyId: apiKey.id,
    keyName: apiKey.name,
    scopes: allowedScopes,
    walletPermissions: walletPerms,
  };
}

/**
 * Record API call history in D1 `user_ai_api_call_logs` (Group 5)
 */
export async function logAiCall(
  db: D1Database,
  keyId: string,
  memberId: string,
  keyPrefix: string,
  endpoint: string,
  method: string,
  statusCode: number,
  ipAddress: string,
  deviceId: string,
  errorCode = '',
  summary = '',
  responseTimeMs = 0
): Promise<void> {
  try {
    const logId = `ucl_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO user_ai_api_call_logs (
          id, key_id, member_id, key_prefix, endpoint, method, status_code, ip_address, device_id, error_code, response_summary, response_time_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .bind(logId, keyId, memberId, keyPrefix, endpoint, method, statusCode, ipAddress, deviceId || '', errorCode, summary, responseTimeMs)
      .run();
  } catch (err) {
    console.warn('[UserAiApiService logAiCall error]', err);
  }
}

/**
 * Central Payment & Auto-Approve Guard for Personal User API Keys (`wcg_ai_usr_*`).
 * Re-reads live D1 key flags (bypassing stale memory), enforces master `payment_enabled` +
 * sub-permission (`wallet_pay` / `auto_approve_pay` / `wallet_deposit` / `seller_withdraw` / `wallet_view`),
 * per-order cap, and ATOMICALLY reserves daily spend/withdraw quota in D1 so concurrent API calls
 * can never bypass `daily_spend_limit` or `daily_withdraw_limit`.
 *
 * Always call `guard.releaseReservation()` if downstream payment fails!
 */
export async function enforceUserApiPaymentGuard(
  db: D1Database,
  auth: { authSource?: string; authType?: string; apiKey?: any; userApiKey?: any } | null | undefined,
  options: {
    action: 'wallet_view' | 'wallet_deposit' | 'wallet_pay' | 'seller_withdraw';
    requireAutoApprove?: boolean;
    amountCore?: number;
    dryRun?: boolean;
    endpoint?: string;
  }
): Promise<{
  allowed: boolean;
  status?: number;
  code?: string;
  error?: string;
  releaseReservation: () => Promise<void>;
}> {
  const noopRelease = async () => {};
  const isUserApiKey =
    auth?.authSource === 'USER_API_KEY' ||
    auth?.authType === 'USER_AI_KEY' ||
    Boolean(auth?.userApiKey);
  if (!isUserApiKey) {
    return { allowed: true, releaseReservation: noopRelease };
  }

  const keyObj = auth?.apiKey || auth?.userApiKey;
  const keyId = String(keyObj?.id || '').trim();
  if (!keyId || !db) {
    return {
      allowed: false,
      status: 403,
      code: 'PAYMENT_PERMISSION_DISABLED',
      error: 'Unable to verify payment toggle for Personal API key.',
      releaseReservation: noopRelease,
    };
  }

  const liveKey = await db
    .prepare(
      `SELECT id, member_id, name, key_prefix, wallet_permissions,
              daily_spend_limit, daily_spent_today, daily_spent_date,
              daily_withdraw_limit, daily_withdrawn_today, is_active, revoked_at, expires_at
       FROM user_ai_api_keys
       WHERE id = ? AND is_active = 1 AND (revoked_at IS NULL OR revoked_at = '')
       LIMIT 1`
    )
    .bind(keyId)
    .first<UserAiApiKeyRecord>();

  if (!liveKey) {
    return {
      allowed: false,
      status: 401,
      code: 'KEY_REVOKED_OR_NOT_FOUND',
      error: 'Personal API key is inactive or revoked.',
      releaseReservation: noopRelease,
    };
  }

  if (liveKey.expires_at && new Date(liveKey.expires_at).getTime() < Date.now()) {
    return {
      allowed: false,
      status: 401,
      code: 'KEY_EXPIRED',
      error: 'Personal API key has expired.',
      releaseReservation: noopRelease,
    };
  }

  const perms = parseUserAiWalletPermissions(liveKey.wallet_permissions);
  if (!perms.payment_enabled) {
    return {
      allowed: false,
      status: 403,
      code: 'PAYMENT_PERMISSION_DISABLED',
      error: `API key '${liveKey.name}' has Payments toggled OFF. The account owner must sign in on the web portal and enable it manually.`,
      releaseReservation: noopRelease,
    };
  }

  if (!perms[options.action]) {
    return {
      allowed: false,
      status: 403,
      code: 'PAYMENT_SUBPERM_DISABLED',
      error: `API key '${liveKey.name}' does not have sub-permission '${options.action}' enabled. Please enable it manually on the web portal.`,
      releaseReservation: noopRelease,
    };
  }

  if (options.requireAutoApprove && !perms.auto_approve_pay) {
    return {
      allowed: false,
      status: 403,
      code: 'AI_AUTO_APPROVE_DISABLED',
      error: `API key '${liveKey.name}' does not have "Allow AI Auto-Approve & Pay" enabled. Please approve on the web portal or enable it in Account API settings.`,
      releaseReservation: noopRelease,
    };
  }

  const amount = Math.max(0, Math.round(Number(options.amountCore || 0) || 0));
  if (amount <= 0) {
    return { allowed: true, releaseReservation: noopRelease };
  }

  const todayStr = new Date().toISOString().slice(0, 10);

  if (options.action === 'wallet_pay') {
    const perOrderCap = Number(perms.per_order_spend_limit || 0);
    if (perOrderCap > 0 && amount > perOrderCap) {
      return {
        allowed: false,
        status: 403,
        code: 'WALLET_PER_ORDER_LIMIT_EXCEEDED',
        error: `Transaction of ${amount.toLocaleString('en-US')} Core exceeds per-order cap (${perOrderCap.toLocaleString('en-US')} Core) for API key '${liveKey.name}'.`,
        releaseReservation: noopRelease,
      };
    }

    if (options.dryRun) {
      const limit = Number(liveKey.daily_spend_limit || 0);
      const spentToday = liveKey.daily_spent_date === todayStr ? Number(liveKey.daily_spent_today || 0) : 0;
      if (limit <= 0 || spentToday + amount > limit) {
        return {
          allowed: false,
          status: 403,
          code: limit <= 0 ? 'WALLET_SPEND_LIMIT_ZERO' : 'WALLET_DAILY_LIMIT_EXCEEDED',
          error:
            limit <= 0
              ? `Daily spend cap for key '${liveKey.name}' is 0 Core. Please configure it manually on the web portal.`
              : `Transaction of ${amount.toLocaleString('en-US')} Core exceeds remaining daily spend cap (${Math.max(0, limit - spentToday).toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} Core). Balance unchanged.`,
          releaseReservation: noopRelease,
        };
      }
      return { allowed: true, releaseReservation: noopRelease };
    }

    const res: any = await db
      .prepare(
        `UPDATE user_ai_api_keys
         SET daily_spent_today = CASE WHEN daily_spent_date = ? THEN daily_spent_today + ? ELSE ? END,
             daily_withdrawn_today = CASE WHEN daily_spent_date = ? THEN daily_withdrawn_today ELSE 0 END,
             daily_spent_date = ?,
             updated_at = datetime('now')
         WHERE id = ?
           AND is_active = 1
           AND (revoked_at IS NULL OR revoked_at = '')
           AND daily_spend_limit > 0
           AND (CASE WHEN daily_spent_date = ? THEN daily_spent_today ELSE 0 END) + ? <= daily_spend_limit`
      )
      .bind(todayStr, amount, amount, todayStr, todayStr, keyId, todayStr, amount)
      .run();

    const changes = Number(res?.meta?.changes ?? res?.changes ?? 0);
    if (changes !== 1) {
      const limit = Number(liveKey.daily_spend_limit || 0);
      const spentToday = liveKey.daily_spent_date === todayStr ? Number(liveKey.daily_spent_today || 0) : 0;
      return {
        allowed: false,
        status: 403,
        code: limit <= 0 ? 'WALLET_SPEND_LIMIT_ZERO' : 'WALLET_DAILY_LIMIT_EXCEEDED',
        error:
          limit <= 0
            ? `Daily spend cap for key '${liveKey.name}' is 0 Core. Please configure it manually on the web portal.`
            : `Transaction of ${amount.toLocaleString('en-US')} Core exceeds remaining daily spend cap (${Math.max(0, limit - spentToday).toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} Core). Balance unchanged.`,
        releaseReservation: noopRelease,
      };
    }

    let released = false;
    return {
      allowed: true,
      releaseReservation: async () => {
        if (released) return;
        released = true;
        await db
          .prepare(
            `UPDATE user_ai_api_keys
             SET daily_spent_today = MAX(0, daily_spent_today - ?), updated_at = datetime('now')
             WHERE id = ? AND daily_spent_date = ?`
          )
          .bind(amount, keyId, todayStr)
          .run()
          .catch(() => {});
      },
    };
  }

  if (options.action === 'seller_withdraw') {
    if (options.dryRun) {
      const limit = Number(liveKey.daily_withdraw_limit || 0);
      const withdrawnToday = liveKey.daily_spent_date === todayStr ? Number(liveKey.daily_withdrawn_today || 0) : 0;
      if (limit <= 0 || withdrawnToday + amount > limit) {
        return {
          allowed: false,
          status: 403,
          code: limit <= 0 ? 'WALLET_WITHDRAW_LIMIT_ZERO' : 'WALLET_DAILY_WITHDRAW_EXCEEDED',
          error:
            limit <= 0
              ? `Daily withdrawal cap for key '${liveKey.name}' is 0 Core.`
              : `Withdrawal of ${amount.toLocaleString('en-US')} Core exceeds remaining daily withdrawal cap (${Math.max(0, limit - withdrawnToday).toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} Core).`,
          releaseReservation: noopRelease,
        };
      }
      return { allowed: true, releaseReservation: noopRelease };
    }

    const res: any = await db
      .prepare(
        `UPDATE user_ai_api_keys
         SET daily_withdrawn_today = CASE WHEN daily_spent_date = ? THEN daily_withdrawn_today + ? ELSE ? END,
             daily_spent_today = CASE WHEN daily_spent_date = ? THEN daily_spent_today ELSE 0 END,
             daily_spent_date = ?,
             updated_at = datetime('now')
         WHERE id = ?
           AND is_active = 1
           AND (revoked_at IS NULL OR revoked_at = '')
           AND daily_withdraw_limit > 0
           AND (CASE WHEN daily_spent_date = ? THEN daily_withdrawn_today ELSE 0 END) + ? <= daily_withdraw_limit`
      )
      .bind(todayStr, amount, amount, todayStr, todayStr, keyId, todayStr, amount)
      .run();

    const changes = Number(res?.meta?.changes ?? res?.changes ?? 0);
    if (changes !== 1) {
      const limit = Number(liveKey.daily_withdraw_limit || 0);
      const withdrawnToday = liveKey.daily_spent_date === todayStr ? Number(liveKey.daily_withdrawn_today || 0) : 0;
      return {
        allowed: false,
        status: 403,
        code: limit <= 0 ? 'WALLET_WITHDRAW_LIMIT_ZERO' : 'WALLET_DAILY_WITHDRAW_EXCEEDED',
        error:
          limit <= 0
            ? `Daily withdrawal cap for key '${liveKey.name}' is 0 Core.`
            : `Withdrawal of ${amount.toLocaleString('en-US')} Core exceeds remaining daily withdrawal cap (${Math.max(0, limit - withdrawnToday).toLocaleString('en-US')} / ${limit.toLocaleString('en-US')} Core).`,
        releaseReservation: noopRelease,
      };
    }

    let released = false;
    return {
      allowed: true,
      releaseReservation: async () => {
        if (released) return;
        released = true;
        await db
          .prepare(
            `UPDATE user_ai_api_keys
             SET daily_withdrawn_today = MAX(0, daily_withdrawn_today - ?), updated_at = datetime('now')
             WHERE id = ? AND daily_spent_date = ?`
          )
          .bind(amount, keyId, todayStr)
          .run()
          .catch(() => {});
      },
    };
  }

  return { allowed: true, releaseReservation: noopRelease };
}

/**
 * Record daily spent total upon successful payment (legacy helper; atomic guard preferred)
 */
export async function recordAiDailySpend(db: D1Database, keyId: string, amount: number): Promise<void> {
  try {
    const todayStr = new Date().toISOString().slice(0, 10);
    await db
      .prepare(
        `UPDATE user_ai_api_keys
         SET daily_spent_today = CASE WHEN daily_spent_date = ? THEN daily_spent_today + ? ELSE ? END,
             daily_spent_date = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(todayStr, amount, amount, todayStr, keyId)
      .run();
  } catch (e) {
    console.warn('[recordAiDailySpend error]', e);
  }
}

/**
 * Handle security alerts when device limit is exceeded (Group 4):
 * Sends alert immediately on first hit, and supports hourly reminders up to 24h
 */
export async function handleSecurityAlertForDeviceLimit(
  env: { DB: D1Database; [key: string]: any },
  apiKey: UserAiApiKeyRecord,
  ipAddress: string,
  deviceId: string
): Promise<void> {
  try {
    // 1. Check whether an UNACKNOWLEDGED alert already exists for this IP / Device
    const existingAlert = await env.DB
      .prepare(`
        SELECT * FROM user_ai_api_security_alerts 
        WHERE key_id = ? AND ip_address = ? AND status = 'UNACKNOWLEDGED'
        LIMIT 1
      `)
      .bind(apiKey.id, ipAddress)
      .first<UserAiSecurityAlertRecord>();

    const nowIso = new Date().toISOString();

    if (!existingAlert) {
      // First block event: create new alert record
      const alertId = `uasa_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
      await env.DB
        .prepare(`
          INSERT INTO user_ai_api_security_alerts (
            id, key_id, member_id, ip_address, device_id, status, email_sent_count, first_alert_at, last_email_sent_at, created_at
          ) VALUES (?, ?, ?, ?, ?, 'UNACKNOWLEDGED', 1, ?, ?, datetime('now'))
        `)
        .bind(alertId, apiKey.id, apiKey.member_id, ipAddress, deviceId || '', nowIso, nowIso)
        .run();

      // Dispatch security alert via email / in-app security log
      await sendDeviceAlertNotification(env, apiKey, ipAddress, deviceId);
    } else {
      // Existing alert: check if >= 1 hour has passed and count < 24
      const lastSentMs = new Date(existingAlert.last_email_sent_at).getTime();
      const oneHourMs = 3600 * 1000;
      if (Date.now() - lastSentMs >= oneHourMs && existingAlert.email_sent_count < 24) {
        await env.DB
          .prepare(`
            UPDATE user_ai_api_security_alerts 
            SET email_sent_count = email_sent_count + 1,
                last_email_sent_at = ?
            WHERE id = ?
          `)
          .bind(nowIso, existingAlert.id)
          .run();

        await sendDeviceAlertNotification(env, apiKey, ipAddress, deviceId);
      }
    }
  } catch (err) {
    console.warn('[handleSecurityAlertForDeviceLimit error]', err);
  }
}

/**
 * Dispatch unrecognized device alert via email and security log
 */
async function sendDeviceAlertNotification(
  env: { DB: D1Database; [key: string]: any },
  apiKey: UserAiApiKeyRecord,
  ipAddress: string,
  deviceId: string
): Promise<void> {
  try {
    const member = await env.DB.prepare('SELECT email, username FROM members WHERE id = ?').bind(apiKey.member_id).first<any>();
    const userEmail = member?.email || 'N/A';
    const alertMessage = `⚠️ AI KEY SECURITY ALERT: Key '${apiKey.name}' for account ${member?.username || apiKey.member_id} was blocked due to device limit overflow!\n- Unrecognized IP: ${ipAddress}\n- Device ID: ${deviceId || 'Not provided'}\n- Max Devices: ${apiKey.max_devices}\n- Account Email: ${userEmail}\nPlease visit Account Settings to review or increase your device limit.`;
    
    // Write to security_logs matching real D1 schema (severity IN ('INFO', 'WARN', 'CRITICAL'))
    const secLogId = `sec_ai_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
    await env.DB
      .prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
        VALUES (?, ?, ?, 'AI_KEY_DEVICE_LIMIT_BLOCKED', ?, ?, 'WARN', ?, datetime('now'))
      `)
      .bind(
        secLogId,
        member?.username || apiKey.member_id,
        userEmail,
        apiKey.id,
        ipAddress,
        JSON.stringify({ key_name: apiKey.name, device_id: deviceId || '', max_devices: apiKey.max_devices, message: alertMessage })
      )
      .run()
      .catch(() => {});

    // Send email via Unified Email Service SSOT (fail-closed if sender/provider is unconfigured)
    if (userEmail && userEmail.includes('@') && !userEmail.endsWith('.local') && !userEmail.includes('example.com')) {
      const fromName = 'Pine Universal Mall Security';
      const timeStr = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

      const escHtml = (v: unknown) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      const safeUsername = escHtml(member?.username || 'Customer');
      const safeKeyName = escHtml(apiKey.name);
      const safeIp = escHtml(ipAddress);
      const safeDeviceId = escHtml(deviceId || 'Unknown');

      const emailSubject = `[Pine Universal Mall] ⚠️ Unrecognized Device Alert for AI Key '${String(apiKey.name || '').replace(/[\r\n]/g, ' ')}'`;
      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #0f172a; color: #f8fafc; padding: 24px; border-radius: 12px; border: 1px solid #334155;">
          <h2 style="color: #ef4444; margin-top: 0;">⚠️ AI Key Security Alert</h2>
          <p>Hello <strong>${safeUsername}</strong>,</p>
          <p>We detected and <strong>blocked</strong> a connection from a new device or network address exceeding your AI API key device limit (${Number(apiKey.max_devices || 1)} device(s)).</p>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #1e293b; border-radius: 8px; overflow: hidden;">
            <tr><td style="padding: 10px; color: #94a3b8; border-bottom: 1px solid #334155;">Key Name:</td><td style="padding: 10px; font-weight: bold; border-bottom: 1px solid #334155;">${safeKeyName}</td></tr>
            <tr><td style="padding: 10px; color: #94a3b8; border-bottom: 1px solid #334155;">Client IP:</td><td style="padding: 10px; font-family: monospace; border-bottom: 1px solid #334155;">${safeIp}</td></tr>
            <tr><td style="padding: 10px; color: #94a3b8; border-bottom: 1px solid #334155;">Device ID:</td><td style="padding: 10px; font-family: monospace; border-bottom: 1px solid #334155;">${safeDeviceId}</td></tr>
            <tr><td style="padding: 10px; color: #94a3b8;">Timestamp:</td><td style="padding: 10px;">${escHtml(timeStr)} (GMT+7)</td></tr>
          </table>
          <p style="color: #cbd5e1; font-size: 14px;">If this was not you or you suspect the key was compromised, sign in and revoke it immediately:</p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="https://universal-mall-shop.pages.dev/user/ai-keys" style="background: #ef4444; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Manage & Revoke AI Key</a>
          </div>
          <hr style="border: 0; border-top: 1px solid #334155; margin: 20px 0;" />
          <p style="font-size: 12px; color: #64748b; margin: 0;">© 2026 Pine Universal Mall. All rights reserved.</p>
        </div>
      `;

      const mailRes = await sendTransactionalEmail(env.DB, env, {
        to: userEmail,
        toName: member?.username || userEmail,
        subject: emailSubject,
        html: htmlBody,
        fromName,
      }).catch((e: any) => ({
        success: false as const,
        code: 'EMAIL_SEND_EXCEPTION',
        error: e?.message || 'Send alert email failed',
      }));
      if (!mailRes.success) {
        console.warn('[ai-key alert email skipped/failed]', mailRes.error || mailRes.code);
      }
    }
  } catch {}
}
