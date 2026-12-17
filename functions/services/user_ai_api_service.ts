import { computeSha256 } from './mission_service';
import { sendTransactionalEmail } from './email_service';

export interface UserAiApiKeyRecord {
  id: string;
  member_id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  scopes: string; // JSON mảng string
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

// Danh mục 12 quyền thành viên đầy đủ phi-thanh-toán (Full Account Management except Payment)
export const ALL_USER_AI_SCOPES = [
  'profile',            // Xem và cập nhật hồ sơ, avatar, SĐT (cấm đổi mật khẩu/email)
  'addresses_wishlist', // Sổ địa chỉ giao hàng, danh sách yêu thích, tủ game theo dõi
  'shopping',           // Giỏ hàng, tra cứu đơn/vận đơn, tạo đơn chờ thanh toán (PENDING_PAYMENT, 0đ trừ ví)
  'reviews',            // Đánh giá sản phẩm đã mua, bình luận game, báo lỗi mã
  'disputes',           // Xác nhận nhận hàng, gửi khiếu nại/báo lỗi đơn hàng
  'rewards',            // Nhiệm vụ, giveaway, phần thưởng
  'digital',            // Săn mã giảm giá/có hàng (digital/watch) & tạo báo giá combo
  'messages',           // Đọc & nhắn tin CSKH / người bán
  'peer_market',        // Quản lý tin đăng, đề nghị & giao dịch Mua bán trực tiếp 0đ
  'sponsored_read',     // Xem chiến dịch/đấu giá quảng cáo & tự hủy trước khi lên sóng (mua/đấu giá thuộc Thanh toán)
  'notifications',      // Cài đặt thông báo, liên kết Telegram cá nhân, xem hóa đơn định kỳ
  'seller',             // Quản lý gian hàng, sản phẩm, kho mã, đơn bán, bot Telegram, liên kết đối tác (nếu có shop)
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
    { re: /^\/api\/admin(\/|$)/, reason: 'Khóa API cá nhân không được truy cập khu vực Quản trị (/api/admin/*).' },
    { re: /^\/api\/api-keys(\/|$)/, reason: 'Khóa API cá nhân không được truy cập API Quản trị Khóa.' },
    { re: /^\/api\/user\/ai-keys(\/|$)/, reason: 'Khóa API cá nhân không được tự tạo, sửa, bật thanh toán hoặc thu hồi khóa API.' },
    { re: /^\/api\/user\/ai-approvals(\/|$)/, reason: 'Khóa API cá nhân không được tự xem hoặc tự bấm duyệt yêu cầu Human-in-the-Loop (/api/user/ai-approvals/*).' },
    { re: /^\/api\/user\/push-subscriptions(\/|$)/, reason: 'Quản lý đăng ký thông báo đẩy trình duyệt PWA (/api/user/push-subscriptions/*) bắt buộc dùng phiên Web.' },
    { re: /^\/api\/auth\/reset-password(\/|$)/, reason: 'Đặt lại mật khẩu bắt buộc thực hiện trực tiếp trên phiên Web.' },
    { re: /^\/api\/auth\/change-password(\/|$)/, reason: 'Đổi mật khẩu bắt buộc thực hiện trực tiếp trên phiên Web.' },
    { re: /^\/api\/auth\/change-email(\/|$)/, reason: 'Đổi email bắt buộc thực hiện trực tiếp trên phiên Web.' },
    { re: /^\/api\/auth\/verify-email(\/|$)/, reason: 'Xác minh email bắt buộc thực hiện trực tiếp trên phiên Web.' },
    { re: /^\/api\/auth\/passkey(\/|$)/, reason: 'Quản lý và đăng nhập Passkey WebAuthn bắt buộc thực hiện trực tiếp trên phiên Web.' },
    { re: /^\/api\/seller\/api-keys(\/|$)/, reason: 'Quản lý khóa API gian hàng (wcg_sk_*) bắt buộc dùng phiên Web.' },
    { re: /^\/api\/seller\/apps(\/|$)/, reason: 'Quản lý ứng dụng bên thứ 3 gian hàng bắt buộc dùng phiên Web.' },
    { re: /^\/api\/seller\/subaccounts(\/|$)/, reason: 'Quản lý tài khoản phụ gian hàng bắt buộc dùng phiên Web.' },
    { re: /^\/api\/seller\/saas(\/|$)/, reason: 'Quản lý gói Seller Pro SaaS (/api/seller/saas/*) bắt buộc dùng phiên Web.' },
    { re: /^\/api\/seller\/sourcing-(config|scan|candidates)(\/|$)/, reason: 'Quản lý Bot Telegram săn nguồn hàng (/api/seller/sourcing-*) bắt buộc dùng phiên Web.' },
    { re: /^\/api\/seller\/(sepay|momo|crypto|alipay)\/(rotate-key|test-connection)(\/|$)/, reason: 'Xoay khóa bí mật hoặc kiểm tra kết nối cổng thanh toán gian hàng bắt buộc dùng phiên Web.' },
    { re: /^\/api\/bounties\/[^/]+\/proposals(\/|$)/, reason: 'Khóa API cá nhân không được phép gửi chào hàng thay mặt Gian hàng.' },
    { re: /^\/api\/(db-status|init-database|migrate|sync|translations)(\/|$)/, reason: 'Endpoint hệ thống quản trị không cho phép Khóa API cá nhân.' },
    { re: /^\/api\/mcp\/seller(\/|$)/, reason: 'Khóa API cá nhân không được truy cập cổng MCP người bán (/api/mcp/seller).' },
  ];
  for (const item of forbidden) {
    if (item.re.test(p)) return { kind: 'FORBIDDEN', reason: item.reason };
  }
  if (m !== 'GET' && /^\/api\/seller\/(sepay|momo|crypto|alipay|webhooks|telegram-bot|discord-bot|qr-gateways)(\/|$)/.test(p)) {
    return {
      kind: 'FORBIDDEN',
      reason: 'Thay đổi cấu hình cổng thanh toán, webhook giao hàng hoặc Telegram Bot gian hàng bắt buộc thực hiện trực tiếp trên phiên Web.',
    };
  }

  // 2. Scoped user-account feature routes
  if (
    /^\/api\/orders\/[^/]+\/(dispute|confirm-received)(\/|$)/.test(p) ||
    /^\/api\/seller-orders\/[^/]+\/(dispute|report)(\/|$)/.test(p)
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
 * Sinh khóa API AI ngẫu nhiên cho người dùng
 * Trả về rawKey (chỉ hiển thị duy nhất 1 lần khi tạo) và keyPrefix (đã che để lưu & hiển thị sau này)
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
 * Xác thực truy cập bằng Khóa AI cấp người dùng (Nhóm 2, 3, 4, 5)
 * Kiểm tra:
 * 1. Khóa hợp lệ, còn hạn, chưa bị thu hồi
 * 2. Giới hạn tốc độ: 600 yêu cầu/phút/khóa (429)
 * 3. Giới hạn thiết bị / IP kết nối (Nhóm 4 - Chặn nếu vượt max_devices)
 * 4. Kiểm tra Scope phạm vi quyền (403)
 * 5. Kiểm tra quyền và hạn mức ví nếu thao tác chi tiêu/rút tiền (Nhóm 3)
 * 6. Ghi log lịch sử gọi chi tiết (Nhóm 5)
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
    return { authorized: false, status: 500, error: 'Cơ sở dữ liệu chưa sẵn sàng.' };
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

  // 1. Trích xuất Authorization Bearer, X-User-AI-Key hoặc X-Api-Key
  const tokenCandidate = extractUserAiKeyFromRequest(request);

  if (!tokenCandidate || !tokenCandidate.startsWith('wcg_ai_usr_')) {
    return {
      authorized: false,
      status: 401,
      error: 'Khóa API AI không hợp lệ hoặc thiếu tiền tố wcg_ai_usr_.',
      errorCode: 'INVALID_AI_KEY',
    };
  }

  // CẤM TUYỆT ĐỐI các hành vi quản trị hoặc nhạy cảm qua khóa API
  const routePolicy = resolveUserAiEndpointPolicy(pathname, method);
  if (routePolicy.kind === 'FORBIDDEN') {
    // Zero D1 write for unverified callers hitting forbidden endpoints (prevents D1 write-amplification DoS)
    return {
      authorized: false,
      status: 403,
      error: `CẤM TUYỆT ĐỐI: ${routePolicy.reason}`,
      errorCode: 'FORBIDDEN_OPERATION',
    };
  }

  // 2. Tính mã băm SHA-256 để tìm khóa trong D1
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
      error: 'Khóa API AI không tồn tại, đã bị thu hồi hoặc không còn hoạt động.',
      errorCode: 'KEY_REVOKED_OR_NOT_FOUND',
    };
  }

  // 3. Kiểm tra ngày hết hạn
  if (apiKey.expires_at) {
    const expDate = new Date(apiKey.expires_at).getTime();
    if (Date.now() > expDate) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 401, clientIp, deviceId, 'KEY_EXPIRED', 'Khóa đã hết hạn sử dụng.', Date.now() - startTime);
      return {
        authorized: false,
        status: 401,
        error: `Khóa API AI '${apiKey.name}' đã hết hạn vào ${apiKey.expires_at}. Vui lòng gia hạn trên web.`,
        errorCode: 'KEY_EXPIRED',
      };
    }
  }

  // 4. Giới hạn tốc độ: 600 yêu cầu / phút / khóa
  const recentCallsRes = await env.DB
    .prepare(`
      SELECT COUNT(*) as recent_calls 
      FROM user_ai_api_call_logs 
      WHERE key_id = ? AND created_at >= datetime('now', '-1 minute')
    `)
    .bind(apiKey.id)
    .first<{ recent_calls: number }>();

  if (recentCallsRes && recentCallsRes.recent_calls >= 600) {
    await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 429, clientIp, deviceId, 'RATE_LIMIT_EXCEEDED', 'Vượt quá 600 yêu cầu/phút.', Date.now() - startTime);
    return {
      authorized: false,
      status: 429,
      error: 'Vượt quá giới hạn tốc độ 600 yêu cầu/phút cho Khóa API này. Vui lòng thử lại sau giây lát.',
      errorCode: 'RATE_LIMIT_EXCEEDED',
    };
  }

  // 5. Quản lý Thiết Bị / Địa Chỉ Mạng (Nhóm 4)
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

  // Ưu tiên quét toàn bộ danh sách để chặn mọi IP/Device bị đánh dấu is_blocked = 1 TRƯỚC khi khớp dòng hợp lệ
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
        'Thiết bị hoặc IP này đã bị chủ tài khoản chặn truy cập.',
        Date.now() - startTime
      );
      return {
        authorized: false,
        status: 403,
        error: `Thiết bị hoặc địa chỉ mạng (${clientIp}) đã bị chặn khỏi Khóa API '${apiKey.name}'.`,
        errorCode: 'DEVICE_BLOCKED',
      };
    }
  }

  // Khớp slot đang hoạt động theo chính sách ưu tiên X-Device-Id nghiêm ngặt (Q1 + Anti-Spoof hdr: prefix):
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
    const newDevId = `uai_dev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
          error: `Thiết bị hoặc địa chỉ mạng (${clientIp}) đã bị chặn khỏi Khóa API '${apiKey.name}'.`,
          errorCode: 'DEVICE_BLOCKED',
        };
      }
      if (!raceRow?.id) {
        const shownCount = Math.max(activeDeviceCount, maxDevices);
        await handleSecurityAlertForDeviceLimit(env, apiKey, clientIp, deviceId);
        await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'DEVICE_LIMIT_EXCEEDED', `Vượt giới hạn kết nối (${shownCount}/${maxDevices}).`, Date.now() - startTime);
        return {
          authorized: false,
          status: 403,
          error: `Kết nối bị từ chối: Số lượng thiết bị / mạng kết nối (${shownCount}/${maxDevices}) đã vượt quá giới hạn cho phép của khóa '${apiKey.name}'. Vui lòng nâng giới hạn trong Cài đặt tài khoản.`,
          errorCode: 'DEVICE_LIMIT_EXCEEDED',
        };
      }
    }
  }

  // 6. Kiểm tra Scope phạm vi quyền (Nhóm 2)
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
    await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'SCOPE_FORBIDDEN', `Yêu cầu quyền ${reqScope}.`, Date.now() - startTime);
    return {
      authorized: false,
      status: 403,
      error: `Khóa API '${apiKey.name}' không có quyền truy cập phạm vi '${reqScope}'. Vui lòng cấp quyền trong Cài đặt tài khoản.`,
      errorCode: 'SCOPE_FORBIDDEN',
    };
  }

  // 7. Kiểm tra Quyền Ví & Hạn Mức Chi (Nhóm 3 — fail-closed theo payment_enabled)
  const walletPerms = parseUserAiWalletPermissions(apiKey.wallet_permissions);

  if (options.requiredWalletPerm) {
    if (!walletPerms[options.requiredWalletPerm]) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_PERMISSION_DENIED', `Chưa bật quyền ví ${options.requiredWalletPerm}.`, Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `Khóa API '${apiKey.name}' chưa được bật quyền ví '${options.requiredWalletPerm}'. Bạn phải tự bật quyền này trong Cài đặt tài khoản.`,
        errorCode: 'WALLET_PERMISSION_DENIED',
      };
    }
  }

  // Kiểm tra hạn mức chi theo ngày (wallet_pay)
  if (options.spendAmount && options.spendAmount > 0) {
    if (!walletPerms.wallet_pay) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_PAY_DISABLED', 'Chưa bật quyền thanh toán bằng ví.', Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `Khóa API '${apiKey.name}' chưa được cấp quyền thanh toán bằng ví (wallet_pay).`,
        errorCode: 'WALLET_PAY_DISABLED',
      };
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const dailyLimit = Number(apiKey.daily_spend_limit || 0);

    if (dailyLimit <= 0) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_SPEND_LIMIT_ZERO', 'Hạn mức chi ngày = 0đ.', Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `Hạn mức chi tiêu theo ngày của khóa '${apiKey.name}' bằng 0đ (không được phép chi). Vui lòng nâng hạn mức trong Cài đặt tài khoản.`,
        errorCode: 'WALLET_SPEND_LIMIT_ZERO',
      };
    }

    let spentToday = apiKey.daily_spent_date === todayStr ? Number(apiKey.daily_spent_today || 0) : 0;
    if (spentToday + options.spendAmount > dailyLimit) {
      await logAiCall(env.DB, apiKey.id, apiKey.member_id, apiKey.key_prefix, pathname, method, 403, clientIp, deviceId, 'WALLET_DAILY_LIMIT_EXCEEDED', `Chi ${options.spendAmount}đ vượt hạn mức ngày ${dailyLimit}đ (đã chi ${spentToday}đ).`, Date.now() - startTime);
      return {
        authorized: false,
        status: 403,
        error: `Giao dịch bị từ chối: Số tiền thanh toán ${options.spendAmount.toLocaleString('vi-VN')}đ vượt quá hạn mức chi tiêu theo ngày còn lại (${(dailyLimit - spentToday).toLocaleString('vi-VN')}đ / ${dailyLimit.toLocaleString('vi-VN')}đ). Tiền không bị trừ.`,
        errorCode: 'WALLET_DAILY_LIMIT_EXCEEDED',
      };
    }
  }

  // Lấy thông tin thành viên sở hữu khóa
  const member = await env.DB
    .prepare('SELECT * FROM members WHERE id = ? LIMIT 1')
    .bind(apiKey.member_id)
    .first<any>();

  if (!member) {
    return {
      authorized: false,
      status: 401,
      error: 'Không tìm thấy tài khoản người dùng gắn với khóa này.',
      errorCode: 'MEMBER_NOT_FOUND',
    };
  }

  if (member.status === 'BANNED') {
    return {
      authorized: false,
      status: 403,
      error: 'Tài khoản người dùng này đang bị tạm khóa.',
      errorCode: 'MEMBER_BANNED',
    };
  }

  // 8. Cập nhật thống kê sử dụng khóa (Async không chặn response)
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

  // Ghi log lần gọi thành công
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
 * Ghi nhận lịch sử gọi API vào bảng D1 `user_ai_api_call_logs` (Nhóm 5)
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
    const logId = `ucl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
      error: 'Không thể xác minh công tắc thanh toán của Khóa API cá nhân.',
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
      error: 'Khóa API cá nhân không còn hoạt động hoặc đã bị thu hồi.',
      releaseReservation: noopRelease,
    };
  }

  if (liveKey.expires_at && new Date(liveKey.expires_at).getTime() < Date.now()) {
    return {
      allowed: false,
      status: 401,
      code: 'KEY_EXPIRED',
      error: 'Khóa API cá nhân đã hết hạn.',
      releaseReservation: noopRelease,
    };
  }

  const perms = parseUserAiWalletPermissions(liveKey.wallet_permissions);
  if (!perms.payment_enabled) {
    return {
      allowed: false,
      status: 403,
      code: 'PAYMENT_PERMISSION_DISABLED',
      error: `Khóa API '${liveKey.name}' đang TẮT công tắc Thanh toán. Chủ tài khoản phải đăng nhập Web và bật thủ công trong mục API Tài Khoản (khóa API không thể tự bật).`,
      releaseReservation: noopRelease,
    };
  }

  if (!perms[options.action]) {
    return {
      allowed: false,
      status: 403,
      code: 'PAYMENT_SUBPERM_DISABLED',
      error: `Khóa API '${liveKey.name}' chưa được bật quyền con '${options.action}'. Vui lòng bật thủ công trên Web.`,
      releaseReservation: noopRelease,
    };
  }

  if (options.requireAutoApprove && !perms.auto_approve_pay) {
    return {
      allowed: false,
      status: 403,
      code: 'AI_AUTO_APPROVE_DISABLED',
      error: `Khóa API '${liveKey.name}' chưa bật công tắc "Cho phép AI tự động duyệt & thanh toán". Vui lòng tự duyệt trên Web hoặc bật thủ công trong mục API Tài Khoản.`,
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
        error: `Giao dịch ${amount.toLocaleString('vi-VN')} Core vượt quá hạn mức tối đa mỗi đơn (${perOrderCap.toLocaleString('vi-VN')} Core) của khóa API '${liveKey.name}'.`,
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
              ? `Hạn mức chi tiêu ngày của khóa '${liveKey.name}' đang bằng 0 Core. Vui lòng thiết lập thủ công trên Web.`
              : `Giao dịch ${amount.toLocaleString('vi-VN')} Core vượt quá hạn mức chi ngày còn lại (${Math.max(0, limit - spentToday).toLocaleString('vi-VN')} / ${limit.toLocaleString('vi-VN')} Core). Tiền không bị trừ.`,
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
            ? `Hạn mức chi tiêu ngày của khóa '${liveKey.name}' đang bằng 0 Core. Vui lòng thiết lập thủ công trên Web.`
            : `Giao dịch ${amount.toLocaleString('vi-VN')} Core vượt quá hạn mức chi ngày còn lại (${Math.max(0, limit - spentToday).toLocaleString('vi-VN')} / ${limit.toLocaleString('vi-VN')} Core). Tiền không bị trừ.`,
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
              ? `Hạn mức rút tiền ngày của khóa '${liveKey.name}' đang bằng 0 Core.`
              : `Số tiền rút ${amount.toLocaleString('vi-VN')} Core vượt quá hạn mức rút ngày còn lại (${Math.max(0, limit - withdrawnToday).toLocaleString('vi-VN')} / ${limit.toLocaleString('vi-VN')} Core).`,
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
            ? `Hạn mức rút tiền ngày của khóa '${liveKey.name}' đang bằng 0 Core.`
            : `Số tiền rút ${amount.toLocaleString('vi-VN')} Core vượt quá hạn mức rút ngày còn lại (${Math.max(0, limit - withdrawnToday).toLocaleString('vi-VN')} / ${limit.toLocaleString('vi-VN')} Core).`,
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
 * Ghi nhận số tiền đã chi hôm nay khi hoàn tất thanh toán thành công (legacy helper; atomic guard preferred)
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
 * Xử lý cảnh báo an ninh khi vượt giới hạn thiết bị (Nhóm 4):
 * Gửi cảnh báo ngay lần đầu, và hỗ trợ quét gửi lặp lại 1 giờ/lần tối đa 24h
 */
export async function handleSecurityAlertForDeviceLimit(
  env: { DB: D1Database; [key: string]: any },
  apiKey: UserAiApiKeyRecord,
  ipAddress: string,
  deviceId: string
): Promise<void> {
  try {
    // 1. Kiểm tra xem đã có cảnh báo UNACKNOWLEDGED cho IP / Device này chưa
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
      // Lần chặn đầu tiên: Tạo bản ghi cảnh báo mới
      const alertId = `uasa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await env.DB
        .prepare(`
          INSERT INTO user_ai_api_security_alerts (
            id, key_id, member_id, ip_address, device_id, status, email_sent_count, first_alert_at, last_email_sent_at, created_at
          ) VALUES (?, ?, ?, ?, ?, 'UNACKNOWLEDGED', 1, ?, ?, datetime('now'))
        `)
        .bind(alertId, apiKey.id, apiKey.member_id, ipAddress, deviceId || '', nowIso, nowIso)
        .run();

      // Gửi thông báo cảnh báo qua Telegram / In-app log
      await sendDeviceAlertNotification(env, apiKey, ipAddress, deviceId);
    } else {
      // Đã có cảnh báo: Kiểm tra xem đã quá 1 giờ chưa và chưa quá 24 lần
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
 * Gửi thông báo cảnh báo thiết bị lạ qua email và kênh an ninh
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
    const alertMessage = `⚠️ CẢNH BÁO BẢO MẬT KHÓA AI: Khóa '${apiKey.name}' của tài khoản ${member?.username || apiKey.member_id} vừa bị chặn do vượt giới hạn kết nối!\n- Địa chỉ IP lạ: ${ipAddress}\n- Mã thiết bị: ${deviceId || 'Không cung cấp'}\n- Giới hạn tối đa: ${apiKey.max_devices} thiết bị\n- Email tài khoản: ${userEmail}\nVui lòng truy cập Cài đặt tài khoản để xác nhận hoặc nâng giới hạn kết nối.`;
    
    // Ghi log vào security_logs đúng schema D1 thật (severity IN ('INFO', 'WARN', 'CRITICAL'))
    const secLogId = `sec_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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

    // Gửi email thật qua Unified Email Service SSOT (fail-closed nếu chưa cấu hình sender/provider)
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
      const safeUsername = escHtml(member?.username || 'Quý khách');
      const safeKeyName = escHtml(apiKey.name);
      const safeIp = escHtml(ipAddress);
      const safeDeviceId = escHtml(deviceId || 'Unknown');

      const emailSubject = `[Pine Universal Mall] ⚠️ Cảnh báo thiết bị lạ kết nối Khóa AI '${String(apiKey.name || '').replace(/[\r\n]/g, ' ')}'`;
      const htmlBody = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; background: #0f172a; color: #f8fafc; padding: 24px; border-radius: 12px; border: 1px solid #334155;">
          <h2 style="color: #ef4444; margin-top: 0;">⚠️ Cảnh Báo An Ninh Khóa AI / Security Alert</h2>
          <p>Xin chào <strong>${safeUsername}</strong>,</p>
          <p>Hệ thống vừa phát hiện và <strong>ngăn chặn</strong> một kết nối từ thiết bị hoặc địa chỉ mạng mới vượt quá giới hạn thiết bị cho phép (${Number(apiKey.max_devices || 1)} thiết bị) của Khóa API AI của bạn.</p>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #1e293b; border-radius: 8px; overflow: hidden;">
            <tr><td style="padding: 10px; color: #94a3b8; border-bottom: 1px solid #334155;">Tên Khóa AI / Key Name:</td><td style="padding: 10px; font-weight: bold; border-bottom: 1px solid #334155;">${safeKeyName}</td></tr>
            <tr><td style="padding: 10px; color: #94a3b8; border-bottom: 1px solid #334155;">Địa chỉ IP / Client IP:</td><td style="padding: 10px; font-family: monospace; border-bottom: 1px solid #334155;">${safeIp}</td></tr>
            <tr><td style="padding: 10px; color: #94a3b8; border-bottom: 1px solid #334155;">Mã thiết bị / Device ID:</td><td style="padding: 10px; font-family: monospace; border-bottom: 1px solid #334155;">${safeDeviceId}</td></tr>
            <tr><td style="padding: 10px; color: #94a3b8;">Thời gian / Timestamp:</td><td style="padding: 10px;">${escHtml(timeStr)} (GMT+7)</td></tr>
          </table>
          <p style="color: #cbd5e1; font-size: 14px;">Nếu đây không phải là bạn hoặc bạn nghi ngờ khóa bị lộ, hãy đăng nhập và thu hồi khóa ngay lập tức:</p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="https://universal-mall-shop.pages.dev/user/ai-keys" style="background: #ef4444; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Quản Lý & Thu Hồi Khóa AI</a>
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
