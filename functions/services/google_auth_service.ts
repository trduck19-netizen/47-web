/**
 * Cloudflare Edge Google OAuth2 Authentication Service
 * Xác thực Google ID Token (Fail-Closed theo GOOGLE_CLIENT_ID), khóa đăng nhập Google
 * với tài khoản ADMIN/SUPER_ADMIN, sinh định danh Web Crypto và đồng bộ session_token trên D1.
 */

import { createSignedToken } from './auth_service';
import { provisionDefaultSellerForNewMember } from './seller_lifecycle_service';

export interface GoogleTokenPayload {
  sub: string;
  email: string;
  email_verified: string | boolean;
  name?: string;
  picture?: string;
  given_name?: string;
  family_name?: string;
  aud?: string;
  exp?: string | number;
}

export interface GoogleAuthResult {
  success: boolean;
  message: string;
  token?: string;
  member?: any;
  code?: string;
  statusCode?: number;
}

const BLOCKED_GOOGLE_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'OWNER_MASTER']);
const BLOCKED_MEMBER_STATUSES = new Set(['BANNED', 'SUSPENDED', 'DISABLED']);

const GOOGLE_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';

export function isValidGoogleClientId(clientId?: string | null): boolean {
  const trimmed = String(clientId || '').trim();
  if (!trimmed.endsWith(GOOGLE_CLIENT_ID_SUFFIX) || /\s/.test(trimmed)) return false;
  const prefix = trimmed.slice(0, -GOOGLE_CLIENT_ID_SUFFIX.length);
  return prefix.length >= 4;
}

export function isElevatedAdminRole(role?: string | null): boolean {
  return BLOCKED_GOOGLE_ROLES.has(String(role || '').trim().toUpperCase());
}

function randomHex(byteLength: number): string {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('WebCrypto API không khả dụng để sinh mã định danh an toàn.');
  }
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function generateGoogleUserId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `usr_${randomHex(8)}`;
}

/**
 * Xác thực Google ID Token trực tiếp với Google tokeninfo endpoint (Fail-Closed 100%)
 */
export async function verifyGoogleCredential(
  credential: string,
  expectedClientId?: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ valid: boolean; payload?: GoogleTokenPayload; error?: string; code?: string }> {
  if (!isValidGoogleClientId(expectedClientId)) {
    return {
      valid: false,
      code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
      error: 'Cổng đăng nhập Google chưa được cấu hình GOOGLE_CLIENT_ID hợp lệ.',
    };
  }

  if (!credential || typeof credential !== 'string' || !credential.trim()) {
    return {
      valid: false,
      code: 'GOOGLE_CREDENTIAL_MISSING',
      error: 'Thiếu Google Credential Token.',
    };
  }

  const trimmedClientId = String(expectedClientId).trim();

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    const googleUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential.trim())}`;
    const res = await fetchImpl(googleUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as { error_description?: string };
      return {
        valid: false,
        code: 'GOOGLE_VERIFY_FAILED',
        error: errData?.error_description || 'Xác thực Google ID Token thất bại từ Google.',
      };
    }

    const payload = (await res.json()) as GoogleTokenPayload;

    // 1. Kiểm tra sub và email đã được Google xác minh
    if (!payload?.sub || typeof payload.sub !== 'string' || !payload.sub.trim()) {
      return {
        valid: false,
        code: 'GOOGLE_VERIFY_FAILED',
        error: 'Google ID Token thiếu định danh tài khoản (sub).',
      };
    }

    const isEmailVerified = payload?.email_verified === 'true' || payload?.email_verified === true;
    if (!isEmailVerified || !payload?.email) {
      return {
        valid: false,
        code: 'GOOGLE_EMAIL_UNVERIFIED',
        error: 'Email Google chưa được xác minh hoặc không hợp lệ.',
      };
    }

    // 2. Kiểm tra hạn dùng token nếu Google trả về trường exp
    if (payload.exp !== undefined && payload.exp !== null && String(payload.exp).trim() !== '') {
      const expSec = Number(payload.exp);
      if (Number.isFinite(expSec) && expSec * 1000 <= Date.now()) {
        return {
          valid: false,
          code: 'GOOGLE_TOKEN_EXPIRED',
          error: 'Google ID Token đã hết hạn.',
        };
      }
    }

    // 3. Bắt buộc đối chiếu Client ID (aud) - tuyệt đối không bao giờ bỏ qua
    if (!payload.aud || String(payload.aud).trim() !== trimmedClientId) {
      return {
        valid: false,
        code: 'GOOGLE_CLIENT_ID_MISMATCH',
        error: 'GOOGLE_CLIENT_ID_MISMATCH: Token không thuộc về ứng dụng này.',
      };
    }

    return { valid: true, payload };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        valid: false,
        code: 'GOOGLE_VERIFY_TIMEOUT',
        error: 'Thời gian xác thực với Google quá lâu (hơn 8 giây).',
      };
    }
    return {
      valid: false,
      code: 'GOOGLE_VERIFY_NETWORK_ERROR',
      error: 'Lỗi mạng khi kết nối tới máy chủ Google: ' + (err?.message || String(err)),
    };
  }
}

/**
 * Xử lý đăng nhập / liên kết tài khoản Google với D1
 */
export async function authenticateWithGoogle(
  db: D1Database,
  credential: string,
  envSecret?: string,
  expectedClientId?: string,
  fetchImpl: typeof fetch = fetch,
  clientIp = ''
): Promise<GoogleAuthResult> {
  // 1. Fail-Closed: không chạm D1 hay gọi Google khi chưa bật GOOGLE_CLIENT_ID hợp lệ
  if (!isValidGoogleClientId(expectedClientId)) {
    return {
      success: false,
      statusCode: 503,
      code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
      message: 'Cổng đăng nhập Google chưa được kích hoạt trên máy chủ.',
    };
  }

  // 2. Fail-Closed JWT Secret trước khi truy vấn/ghi dữ liệu
  if (!envSecret || envSecret.length < 16) {
    return {
      success: false,
      statusCode: 503,
      code: 'JWT_SECRET_INVALID',
      message: 'Máy chủ chưa cấu hình JWT_SECRET an toàn (tối thiểu 16 ký tự). Vui lòng liên hệ ban quản trị.',
    };
  }

  const verifyRes = await verifyGoogleCredential(credential, expectedClientId, fetchImpl);
  if (!verifyRes.valid || !verifyRes.payload) {
    const errMsg = verifyRes.error || 'Xác thực Google thất bại.';
    const code =
      verifyRes.code ||
      (errMsg.startsWith('GOOGLE_CLIENT_ID_MISMATCH') ? 'GOOGLE_CLIENT_ID_MISMATCH' : 'GOOGLE_VERIFY_FAILED');
    return {
      success: false,
      statusCode: code === 'GOOGLE_OAUTH_NOT_CONFIGURED' ? 503 : 401,
      message: errMsg,
      code,
    };
  }

  const { sub: googleId, email, name, picture } = verifyRes.payload;
  const cleanEmail = email.toLowerCase().trim();
  const nowIso = new Date().toISOString();

  // 3. Tìm thành viên theo google_id hoặc LOWER(email)
  let matchedByEmail = false;
  let member = await db
    .prepare('SELECT * FROM members WHERE google_id = ? LIMIT 1')
    .bind(googleId)
    .first<any>();

  if (!member) {
    member = await db
      .prepare('SELECT * FROM members WHERE LOWER(email) = ? LIMIT 1')
      .bind(cleanEmail)
      .first<any>();
    if (member) {
      matchedByEmail = true;
    }
  }

  if (member) {
    // Khóa tuyệt đối tài khoản ADMIN / SUPER_ADMIN / OWNER_MASTER trước khi liên kết hay cấp JWT
    if (isElevatedAdminRole(member.role)) {
      return {
        success: false,
        statusCode: 403,
        code: 'GOOGLE_ADMIN_LOGIN_FORBIDDEN',
        message: 'Tài khoản quản trị viên không được phép đăng nhập bằng Google. Vui lòng đăng nhập bằng mật khẩu.',
      };
    }

    const statusUpper = String(member.status || '').trim().toUpperCase();
    if (BLOCKED_MEMBER_STATUSES.has(statusUpper)) {
      return {
        success: false,
        statusCode: 403,
        code: 'ACCOUNT_BANNED',
        message: 'Tài khoản của bạn đã bị khóa hoặc không khả dụng. Vui lòng liên hệ ban quản trị.',
      };
    }

    const token = await createSignedToken(member.id, envSecret);

    if (matchedByEmail) {
      const wasUnverified = Number(member.email_verified) !== 1;
      if (wasUnverified) {
        // HIGH-01 Pre-ATO Defense: Invalidate any attacker-planted password, old sessions, API keys & passkeys
        const oauthDisabledHash = `oauth_google_disabled_${randomHex(16)}`;
        const revokedAtMs = Date.now();
        await db
          .prepare(`
            UPDATE members SET
              google_id = ?,
              auth_provider = 'google',
              avatar_url = COALESCE(avatar_url, ?),
              email_verified = 1,
              password_hash = ?,
              salt = NULL,
              session_token = ?,
              session_revoked_at = ?,
              last_login = ?,
              updated_at = ?
            WHERE id = ?
          `)
          .bind(googleId, picture || null, oauthDisabledHash, token, revokedAtMs, nowIso, nowIso, member.id)
          .run();
        await db
          .prepare(`UPDATE user_ai_api_keys SET is_active = 0, revoked_at = COALESCE(revoked_at, ?), updated_at = ? WHERE member_id = ? AND is_active = 1`)
          .bind(nowIso, nowIso, member.id)
          .run()
          .catch(() => {});
        await db
          .prepare(`DELETE FROM member_passkeys WHERE member_id = ?`)
          .bind(member.id)
          .run()
          .catch(() => {});
      } else {
        await db
          .prepare(`
            UPDATE members SET
              google_id = ?,
              auth_provider = COALESCE(auth_provider, 'google'),
              avatar_url = COALESCE(avatar_url, ?),
              email_verified = 1,
              session_token = ?,
              last_login = ?,
              updated_at = ?
            WHERE id = ?
          `)
          .bind(googleId, picture || null, token, nowIso, nowIso, member.id)
          .run();
      }
    } else {
      await db
        .prepare(`
          UPDATE members SET
            session_token = ?,
            last_login = ?,
            updated_at = ?
          WHERE id = ?
        `)
        .bind(token, nowIso, nowIso, member.id)
        .run();
    }

    member = await db.prepare('SELECT * FROM members WHERE id = ?').bind(member.id).first<any>();
    if (!member) {
      return {
        success: false,
        statusCode: 500,
        code: 'MEMBER_LOAD_FAILED',
        message: 'Không thể tải thông tin tài khoản sau khi đăng nhập.',
      };
    }

    return {
      success: true,
      statusCode: 200,
      message: 'Đăng nhập Google thành công!',
      token,
      member: {
        id: member.id,
        username: member.username,
        display_name: member.display_name,
        email: member.email,
        avatar_url: member.avatar_url,
        role: member.role || 'MEMBER',
        balance: member.balance || 0,
        total_spent: member.total_spent || 0,
        auth_provider: member.auth_provider || 'google',
        created_at: member.created_at,
      },
    };
  }

  // 4. Chưa tồn tại -> Tạo mới thành viên bằng Web Crypto & đáp ứng đủ cột NOT NULL của schema thật
  const userId = generateGoogleUserId();
  const baseUsername = cleanEmail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '') || 'user';
  const randSuffix = randomHex(3);
  const username = `${baseUsername.slice(0, 24)}_${randSuffix}`;
  const displayName = (name ? String(name).trim() : '') || baseUsername || 'Member';
  const oauthDisabledHash = `oauth_google_disabled_${randomHex(16)}`;
  const token = await createSignedToken(userId, envSecret);

  await db
    .prepare(`
      INSERT INTO members (
        id, username, display_name, full_name, email, phone, password_hash,
        role, balance, total_spent, email_verified, status, avatar_url,
        auth_provider, google_id, session_token, last_login, registered_ip,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, '', ?, 'MEMBER', 0, 0, 1, 'ACTIVE', ?, 'google', ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      userId,
      username,
      displayName,
      displayName,
      cleanEmail,
      oauthDisabledHash,
      picture || null,
      googleId,
      token,
      nowIso,
      clientIp || '',
      nowIso,
      nowIso
    )
    .run();

  member = await db.prepare('SELECT * FROM members WHERE id = ?').bind(userId).first<any>();
  if (!member || BLOCKED_MEMBER_STATUSES.has(String(member.status || '').trim().toUpperCase())) {
    return {
      success: false,
      statusCode: 403,
      message: 'Tài khoản của bạn đã bị khóa hoặc không khả dụng. Vui lòng liên hệ ban quản trị.',
      code: 'ACCOUNT_BANNED',
    };
  }

  // Best-effort auto-provision DORMANT default shop for new Google member
  await provisionDefaultSellerForNewMember(db, {
    memberId: userId,
    username,
    displayName,
    email: cleanEmail,
  }).catch(() => {});

  return {
    success: true,
    statusCode: 200,
    message: 'Đăng nhập Google thành công!',
    token,
    member: {
      id: member.id,
      username: member.username,
      display_name: member.display_name,
      email: member.email,
      avatar_url: member.avatar_url,
      role: member.role || 'MEMBER',
      balance: member.balance || 0,
      total_spent: member.total_spent || 0,
      auth_provider: member.auth_provider || 'google',
      created_at: member.created_at,
    },
  };
}
