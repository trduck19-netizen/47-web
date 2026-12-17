import { computeSha256, verifyMemberAuth } from './mission_service';
import { getSigningSecret, verifyToken, isEdgeTokenRevoked } from './auth_service';
import { SellerRecord } from './marketplace_service';

export interface SellerApiKeyRecord {
  id: string;
  seller_id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  scope: string; // 'FULL' | 'READ_ONLY' | 'PRODUCTS' | 'ORDERS' | 'CODES'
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
    const id = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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
    return { authorized: false, status: 500, error: 'Cơ sở dữ liệu chưa sẵn sàng.' };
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
        error: 'Khóa API gian hàng không hợp lệ, đã bị thu hồi hoặc đã hết hiệu lực.',
      };
    }

    // Rate Limit Check (Max 600 calls/minute per key)
    const rateCheck = await env.DB
      .prepare(`
        SELECT COUNT(*) as recent_calls 
        FROM seller_api_call_logs 
        WHERE key_id = ? AND created_at >= datetime('now', '-1 minute')
      `)
      .bind(apiKey.id)
      .first<{ recent_calls: number }>()
      .catch(() => ({ recent_calls: 0 }));

    if (rateCheck && rateCheck.recent_calls >= 600) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 429, clientIp);
      return {
        authorized: false,
        status: 429,
        error: 'Tần suất gọi API vượt quá giới hạn cho phép (Tối đa 600 lượt gọi/phút). Vui lòng thử lại sau.',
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
        error: 'Gian hàng gắn với khóa API này không tồn tại hoặc đã bị xóa.',
      };
    }

    // Fail-closed: Chặn Store API Key nếu tài khoản chủ gian hàng đang bị khóa (BANNED/SUSPENDED — HIGH-05)
    if (seller.owner_member_id) {
      const ownerRow = await env.DB
        .prepare('SELECT status FROM members WHERE id = ? LIMIT 1')
        .bind(seller.owner_member_id)
        .first<{ status?: string }>()
        .catch(() => null);
      const ownerStatus = String(ownerRow?.status || '').toUpperCase();
      if (ownerStatus === 'BANNED' || ownerStatus === 'SUSPENDED') {
        await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'OWNER_ACCOUNT_BANNED',
          errorCode: 'OWNER_ACCOUNT_BANNED',
          error: 'Tài khoản chủ gian hàng đang bị khóa hoặc tạm đình chỉ — từ chối truy cập khóa API gian hàng.',
        };
      }
    }

    // Strict Boundary Check (Cannot touch other stores)
    if (targetSellerId && targetSellerId !== apiKey.seller_id) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Từ chối truy cập: Khóa API không có quyền thực hiện trên gian hàng khác (Cross-store Access Denied).',
      };
    }

    if (targetSlug && seller.slug !== targetSlug) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Từ chối truy cập: Khóa API không khớp với slug của gian hàng được yêu cầu.',
      };
    }

    // Hard block STORE_API_KEY (wcg_sk_*, even scope=FULL) on sensitive payment/webhook/MCP/bot/withdraw/staff/key writes,
    // and also block GET/HEAD on api-keys & rotate-key; preserve GET/HEAD masked read-only on sepay|crypto|momo|alipay|webhooks.
    const isSensitiveSellerPath =
      /^\/api\/seller\/(sepay|crypto|momo|alipay|qr-gateways|webhooks|mcp-endpoint|rotate-key|api-keys|apps|subaccounts|staff|discord-bot|telegram-bot|sourcing-config|sourcing-scan|sourcing-candidates|withdraw|payment-country|saas)(\/|$)/i.test(pathname) ||
      /\/rotate-key(\/|$)/i.test(pathname);
    const isKeyManagementPath =
      /^\/api\/seller\/(api-keys|rotate-key|sourcing-config|sourcing-scan|sourcing-candidates)(\/|$)/i.test(pathname) ||
      /\/rotate-key(\/|$)/i.test(pathname);
    const isReadOnlyMethod = method === 'GET' || method === 'HEAD';
    if (isSensitiveSellerPath && (!isReadOnlyMethod || isKeyManagementPath)) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        code: 'INTERACTIVE_SESSION_REQUIRED',
        errorCode: 'INTERACTIVE_SESSION_REQUIRED',
        error: 'INTERACTIVE_SESSION_REQUIRED: Khóa API gian hàng (wcg_sk_*) không được phép thực hiện thao tác thay đổi cổng thanh toán, webhook, bot, rút tiền, nhân sự, MCP endpoint hoặc khóa API. Vui lòng đăng nhập phiên Web tương tác.',
      };
    }

    // Device Limit Enforcement (Đợt P0 — Migration 0107 + P0-C Atomic Insert & Anti-Spoof hdr: prefix):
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
            error: `Thiết bị hoặc địa chỉ mạng (${clientIp}) đã bị chủ gian hàng chặn khỏi khóa API '${apiKey.name}'.`,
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
        const newDevId = `sak_dev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
              error: `Thiết bị hoặc địa chỉ mạng (${clientIp}) đã bị chủ gian hàng chặn khỏi khóa API '${apiKey.name}'.`,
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
              error: `Kết nối bị từ chối: Số thiết bị kết nối (${Math.max(activeCount, maxDevices)}/${maxDevices}) đã đạt giới hạn của khóa API '${apiKey.name}'. Vui lòng tăng giới hạn hoặc xóa thiết bị cũ trong mục Khóa API Gian Hàng.`,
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

    // Scope check: Scoped keys can never manage API keys, finance/withdraw, or staff/subaccounts
    if (
      apiKey.scope !== 'FULL' &&
      (pathname.includes('/api/seller/api-keys') ||
        pathname.includes('/api/seller/finance') ||
        pathname.includes('/api/seller/staff') ||
        pathname.includes('/api/seller/subaccounts'))
    ) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: `Khóa API phân quyền (${apiKey.scope}) không được phép thao tác trên tài chính, nhân sự hoặc quản lý khóa API.`,
      };
    }

    const isSellerMcpPath = pathname === '/api/mcp/seller';

    // Scope check: READ_ONLY forbids write operations (POST /api/mcp/seller enforces per-tool read-only inside mcp_seller_routes)
    if (
      apiKey.scope === 'READ_ONLY' &&
      !isSellerMcpPath &&
      (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH')
    ) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Khóa API này chỉ được cấp quyền đọc (READ_ONLY), không thể thực hiện thao tác sửa đổi dữ liệu.',
      };
    }

    // Scope check: PRODUCTS only allows products, media, vouchers, categories, stats & per-tool guarded Seller MCP
    if (
      apiKey.scope === 'PRODUCTS' &&
      !isSellerMcpPath &&
      !pathname.includes('/products') &&
      !pathname.includes('/media') &&
      !pathname.includes('/vouchers') &&
      !pathname.includes('/categories') &&
      !pathname.includes('/stats')
    ) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Khóa API này chỉ có quyền thao tác trên Sản Phẩm (PRODUCTS).',
      };
    }

    // Scope check: ORDERS only allows orders, disputes & per-tool guarded Seller MCP
    if (apiKey.scope === 'ORDERS' && !isSellerMcpPath && !pathname.includes('/orders') && !pathname.includes('/disputes')) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Khóa API này chỉ có quyền thao tác trên Đơn Hàng (ORDERS).',
      };
    }

    // Scope check: CODES only allows codes, vault & per-tool guarded Seller MCP
    if (apiKey.scope === 'CODES' && !isSellerMcpPath && !pathname.includes('/codes') && !pathname.includes('/vault')) {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Khóa API này chỉ có quyền thao tác trên Kho Mã (CODES).',
      };
    }

    const mappedKeyRole: 'OWNER' | 'MANAGE_STOCK' | 'VIEW_ORDERS' =
      apiKey.scope === 'FULL'
        ? 'OWNER'
        : apiKey.scope === 'READ_ONLY'
          ? 'VIEW_ORDERS'
          : 'MANAGE_STOCK';

    if (requiredRole === 'OWNER' && mappedKeyRole !== 'OWNER') {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: `Khóa API phân quyền (${apiKey.scope}) không đủ quyền Chủ gian hàng (OWNER) cho thao tác này.`,
      };
    }

    if (requiredRole === 'MANAGE_STOCK' && mappedKeyRole === 'VIEW_ORDERS') {
      await logStoreApiCall(env.DB, apiKey.seller_id, apiKey.id, 'STORE_API_KEY', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Khóa API chỉ đọc (READ_ONLY) không đủ quyền Quản lý kho (MANAGE_STOCK).',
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
        error: 'Token ứng dụng bên thứ ba không hợp lệ hoặc đã bị chủ gian hàng thu hồi quyền.',
      };
    }

    // Rate Limit Check (Max 600 calls/minute per token)
    const rateCheck = await env.DB
      .prepare(`
        SELECT COUNT(*) as recent_calls 
        FROM seller_api_call_logs 
        WHERE key_id = ? AND created_at >= datetime('now', '-1 minute')
      `)
      .bind(appAuth.id)
      .first<{ recent_calls: number }>()
      .catch(() => ({ recent_calls: 0 }));

    if (rateCheck && rateCheck.recent_calls >= 600) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 429, clientIp);
      return {
        authorized: false,
        status: 429,
        error: 'Ứng dụng đã vượt quá giới hạn tần suất gọi API (Tối đa 600 lượt gọi/phút).',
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
        error: 'Gian hàng được ủy quyền không tồn tại hoặc đã bị xóa.',
      };
    }

    if (seller.owner_member_id) {
      const ownerRow = await env.DB
        .prepare('SELECT status FROM members WHERE id = ? LIMIT 1')
        .bind(seller.owner_member_id)
        .first<{ status?: string }>()
        .catch(() => null);
      const ownerStatus = String(ownerRow?.status || '').toUpperCase();
      if (ownerStatus === 'BANNED' || ownerStatus === 'SUSPENDED') {
        await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
        return {
          authorized: false,
          status: 403,
          code: 'OWNER_ACCOUNT_BANNED',
          errorCode: 'OWNER_ACCOUNT_BANNED',
          error: 'Tài khoản chủ gian hàng đang bị khóa hoặc tạm đình chỉ.',
        };
      }
    }

    // Strict Boundary Check
    if (targetSellerId && targetSellerId !== appAuth.seller_id) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Từ chối truy cập: Token ứng dụng không có quyền trên gian hàng khác.',
      };
    }

    if (targetSlug && seller.slug !== targetSlug) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Từ chối truy cập: Token ứng dụng không khớp với slug của gian hàng được yêu cầu.',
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
        error: 'INTERACTIVE_SESSION_REQUIRED: Token ứng dụng bên thứ ba không được phép thay đổi cổng thanh toán, webhook, bot, rút tiền, nhân sự hoặc khóa API.',
      };
    }

    // Third-party App Scope Check
    if (appAuth.scope === 'READ_ONLY' && (method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH')) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Token ứng dụng này chỉ có quyền đọc (READ_ONLY).',
      };
    }

    if (appAuth.scope === 'PRODUCTS_ONLY' && !pathname.includes('/products') && !pathname.includes('/media') && !pathname.includes('/vouchers') && !pathname.includes('/codes')) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Token ứng dụng này chỉ được phân quyền quản lý Sản Phẩm và Kho Mã (PRODUCTS_ONLY).',
      };
    }

    if (appAuth.scope === 'ORDERS_ONLY' && !pathname.includes('/orders') && !pathname.includes('/disputes')) {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Token ứng dụng này chỉ được phân quyền xử lý Đơn Hàng và Khiếu Nại (ORDERS_ONLY).',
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
        error: `Token ứng dụng (${appAuth.scope}) không được phép thao tác trên tài chính, nhân sự hoặc quản lý khóa API.`,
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
        error: `Token ứng dụng (${appAuth.scope}) không đủ quyền Chủ gian hàng (OWNER) cho thao tác này.`,
      };
    }

    if (requiredRole === 'MANAGE_STOCK' && mappedAppRole === 'VIEW_ORDERS') {
      await logStoreApiCall(env.DB, appAuth.seller_id, appAuth.id, 'THIRD_PARTY_TOKEN', pathname, method, 403, clientIp);
      return {
        authorized: false,
        status: 403,
        error: 'Token ứng dụng chỉ đọc (READ_ONLY) không đủ quyền Quản lý kho (MANAGE_STOCK).',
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

  // 4. Case C: Web Member Session Fallback (tối ưu 1 D1 RTT qua db.batch khi token là signed JWT)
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
                error: 'Tài khoản của bạn đã bị khóa bởi Quản trị viên.',
              };
            }
            if (isEdgeTokenRevoked(bearerClean, memRow.session_revoked_at, memRow.session_token)) {
              return {
                authorized: false,
                status: 401,
                error: 'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.',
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
        error: memberAuth.error || 'Vui lòng cung cấp khóa API gian hàng (X-Store-Key / Authorization: Bearer wcg_sk_...) hoặc đăng nhập tài khoản.',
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
          error: 'Khóa API cá nhân không được phép tạo/xoay khóa gian hàng, ứng dụng, tài khoản phụ hoặc sửa cấu hình cổng thanh toán SePay/MoMo. Vui lòng thao tác trực tiếp trên Web.',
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
            error: 'Từ chối truy cập: Bạn không có quyền truy cập gian hàng được yêu cầu qua X-Seller-Id.',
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
      error: 'Bạn chưa có gian hàng hoặc chưa được gán quyền thành viên trong bất kỳ gian hàng nào.',
    };
  }

  // Cross-store Boundary Check
  if (targetSellerId && targetSellerId !== seller.id) {
    return {
      authorized: false,
      status: 403,
      error: 'Từ chối truy cập: Bạn không có quyền truy cập gian hàng khác.',
    };
  }

  if (targetSlug && seller.slug !== targetSlug) {
    return {
      authorized: false,
      status: 403,
      error: 'Từ chối truy cập: Gian hàng của bạn không khớp với đường dẫn này.',
    };
  }

  // Role Check for Subaccount
  if (requiredRole === 'OWNER' && subRole !== 'OWNER') {
    return {
      authorized: false,
      status: 403,
      error: 'Chỉ chủ gian hàng mới có quyền thực hiện thao tác này.',
    };
  }

  if (requiredRole === 'MANAGE_STOCK' && subRole !== 'OWNER' && subRole !== 'MANAGE_STOCK') {
    return {
      authorized: false,
      status: 403,
      error: 'Tài khoản phụ cần quyền Quản lý kho (MANAGE_STOCK) để thực hiện thao tác này.',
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
  const logId = `call_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  await db
    .prepare(`
      INSERT INTO seller_api_call_logs (id, seller_id, key_id, auth_type, endpoint, method, status_code, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `)
    .bind(logId, sellerId, keyId, authType, endpoint, method, statusCode, ipAddress)
    .run()
    .catch(() => {});
}
