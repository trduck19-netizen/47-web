/**
 * Cloudflare Edge Authentication & Cryptographic Service
 * Centralizes SHA-256 hashing, HMAC-style signed tokens, and secret management.
 */

import bcrypt from 'bcryptjs';
import { getSettingD1 } from './d1_service';
import { computeSha256 } from './mission_service';

/**
 * Kiểm tra xem chuỗi hash có phải định dạng Bcrypt ($2a$, $2b$, $2y$) hay không.
 */
export function isBcryptHash(hash: string | undefined | null): boolean {
  if (!hash || typeof hash !== 'string') return false;
  const clean = hash.trim();
  return clean.startsWith('$2a$') || clean.startsWith('$2b$') || clean.startsWith('$2y$');
}

/**
 * Xác thực mật khẩu đối với mã băm Bcrypt (dành cho người dùng đồng bộ từ codegame.store)
 */
export async function verifyBcryptPassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) return false;
  try {
    return await bcrypt.compare(password, hash);
  } catch (err) {
    console.error('Bcrypt comparison error:', err);
    return false;
  }
}

// A truncated configuration identifier for authenticated deployment diagnostics.
export async function computeAuthPepperFingerprint(raw?: string): Promise<string | null> {
  const pepper = String(raw || '').trim();
  if (pepper.length < 8) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pw_fp|${pepper}`));
  return Array.from(new Uint8Array(digest, 0, 4))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashPasswordPBKDF2(
  password: string,
  salt: string,
  pepper: string = ''
): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password + (pepper || '')),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = enc.encode(salt);
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hex = Array.from(new Uint8Array(derivedBits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `pbkdf2_sha256$100000$${salt}$${hex}`;
}

export async function verifyPasswordPBKDF2(
  password: string,
  storedHash: string,
  pepper: string = ''
): Promise<boolean> {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length === 4 && parts[0] === 'pbkdf2_sha256') {
    const iterations = parseInt(parts[1], 10) || 100000;
    const salt = parts[2];
    const expectedHex = parts[3];

    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password + (pepper || '')),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const saltBytes = enc.encode(salt);
    const derivedBits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: saltBytes,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      256
    );
    const computedHex = Array.from(new Uint8Array(derivedBits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return computedHex === expectedHex;
  }
  return false;
}

export async function computeHash(
  password: string,
  salt: string,
  pepper: string = ''
): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + (salt || '') + (pepper || ''));
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashOtp(otp: string, salt: string = 'wcg_otp_salt'): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(`otp:${otp.trim()}:${salt}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

export function getSigningSecret(env: any): string {
  const secret = (env?.JWT_SECRET || '').trim();
  if (secret && secret.length >= 16) {
    return secret;
  }
  // Fail closed if JWT_SECRET is not configured or too short (minimum 16 characters required)
  throw new ConfigurationError('JWT_SECRET is not configured or too short (minimum 16 characters required). Failing closed for security.');
}

export async function createSignedToken(userId: string, secret: string): Promise<string> {
  const timestamp = Date.now().toString(36);
  const randBytes = new Uint8Array(6);
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new Error('WebCrypto API (crypto.getRandomValues) is required to generate secure tokens. Failing closed.');
  }
  crypto.getRandomValues(randBytes);
  const random = Array.from(randBytes).map(b => b.toString(16).padStart(2, '0')).join('');
  const payload = `${userId}.${timestamp}.${random}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(`${payload}:${secret}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const sig = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').substring(0, 16);
  return `pine_edge_tok_${userId}_${timestamp}_${random}_${sig}`;
}

export function extractEdgeTokenIssuedAtMs(token: string): number | null {
  if (!token || typeof token !== 'string') return null;
  const clean = token.trim();
  if (!clean.startsWith('pine_edge_tok_') && !clean.startsWith('wcg_edge_tok_')) return null;
  const raw = clean.startsWith('pine_edge_tok_')
    ? clean.slice('pine_edge_tok_'.length)
    : clean.slice('wcg_edge_tok_'.length);
  const parts = raw.split('_');
  if (parts.length < 4) return null;
  parts.pop(); // sig
  parts.pop(); // random
  const timestampStr = parts.pop() || '';
  const issuedMs = parseInt(timestampStr, 36);
  if (!Number.isFinite(issuedMs) || issuedMs <= 0) return null;
  return issuedMs;
}

export function isEdgeTokenRevoked(
  token: string,
  sessionRevokedAt?: unknown,
  activeSessionToken?: unknown
): boolean {
  const issuedMs = extractEdgeTokenIssuedAtMs(token);
  if (issuedMs === null) return false;
  if (typeof activeSessionToken === 'string' && activeSessionToken.length > 0 && token.trim() === activeSessionToken.trim()) {
    return false;
  }
  if (sessionRevokedAt === null || sessionRevokedAt === undefined || sessionRevokedAt === '') {
    return false;
  }
  const revokedMs = Number(sessionRevokedAt);
  if (!Number.isFinite(revokedMs) || revokedMs <= 0) return false;
  return issuedMs <= revokedMs;
}

export async function verifyToken(
  token: string,
  secrets: (string | undefined)[] | string
): Promise<{ valid: boolean; userId: string | null; issuedAtMs?: number | null }> {
  if (!token || typeof token !== 'string') return { valid: false, userId: null, issuedAtMs: null };

  const candidateSecrets = (Array.isArray(secrets) ? secrets : [secrets])
    .filter((s): s is string => typeof s === 'string' && s.length >= 16);

  if (candidateSecrets.length === 0) {
    return { valid: false, userId: null, issuedAtMs: null };
  }

  if (token.startsWith('pine_edge_tok_') || token.startsWith('wcg_edge_tok_')) {
    const raw = token.startsWith('pine_edge_tok_') ? token.replace('pine_edge_tok_', '') : token.replace('wcg_edge_tok_', '');
    const parts = raw.split('_');
    if (parts.length >= 4) {
      const sig = parts.pop()!;
      const random = parts.pop()!;
      const timestamp = parts.pop()!;
      const userId = parts.join('_');

      // Verify token lifetime (max 30 days, clock skew tolerance 1 min)
      const tokenTimeMs = parseInt(timestamp, 36);
      if (isNaN(tokenTimeMs) || tokenTimeMs <= 0 || Date.now() - tokenTimeMs > 30 * 24 * 3600 * 1000 || tokenTimeMs > Date.now() + 60000) {
        return { valid: false, userId: null, issuedAtMs: null };
      }

      const payload = `${userId}.${timestamp}.${random}`;
      const encoder = new TextEncoder();

      for (const secret of candidateSecrets) {
        try {
          const data = encoder.encode(`${payload}:${secret}`);
          const hashBuffer = await crypto.subtle.digest('SHA-256', data);
          const hashArray = Array.from(new Uint8Array(hashBuffer));
          const expectedSig = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').substring(0, 16);

          if (sig === expectedSig) {
            return { valid: true, userId, issuedAtMs: tokenTimeMs };
          }
        } catch {}
      }
    }
  }

  // FAIL CLOSED: Never accept unsigned or forged tokens
  return { valid: false, userId: null, issuedAtMs: null };
}

/**
 * Tạo Khóa Kiểm Toán Tạm Thời (Temporary Read-Only Audit Token)
 * Mặc định có hiệu lực trong 2 giờ (7.200.000 ms).
 * Được ký bằng mã băm HMAC-SHA256, tự động hết hạn và bị vô hiệu hóa sau đúng thời gian đã định.
 */
export async function createTemporaryAuditToken(
  secret: string,
  expiresInMs: number = 2 * 3600 * 1000
): Promise<{ token: string; expiresAtMs: number; expiresAtIso: string; expiresAtVn: string; remainingSeconds: number }> {
  const expiresAtMs = Date.now() + Math.max(60000, expiresInMs);
  if (typeof crypto === 'undefined' || (!crypto.randomUUID && !crypto.getRandomValues)) {
    throw new Error('WebCrypto API is required to generate secure audit tokens. Failing closed.');
  }
  let random: string;
  if (typeof crypto.randomUUID === 'function') {
    random = crypto.randomUUID().replace(/-/g, '').substring(0, 12);
  } else {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    random = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  const payload = `audit_temp.${expiresAtMs}.${random}`;
  const encoder = new TextEncoder();
  const data = encoder.encode(`${payload}:${secret}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const sig = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').substring(0, 20);
  const token = `wcg_audit_temp_${expiresAtMs}_${random}_${sig}`;

  const vnDate = new Date(expiresAtMs + 7 * 3600 * 1000);
  const expiresAtVn = vnDate.toISOString().replace('T', ' ').slice(0, 19) + ' (UTC+7)';

  return {
    token,
    expiresAtMs,
    expiresAtIso: new Date(expiresAtMs).toISOString(),
    expiresAtVn,
    remainingSeconds: Math.floor(expiresInMs / 1000),
  };
}

/**
 * Xác thực Khóa Kiểm Toán Tạm Thời (Temporary Read-Only Audit Token)
 * Kiểm tra hạn thời gian thực (Time-to-Live) và chữ ký số mật mã.
 */
export async function verifyTemporaryAuditToken(
  token: string,
  secrets: (string | undefined)[] | string,
  db?: any
): Promise<{ valid: boolean; expired: boolean; remainingSeconds: number; error?: string }> {
  if (!token || typeof token !== 'string') {
    return { valid: false, expired: false, remainingSeconds: 0 };
  }
  const clean = token.trim();
  if (!clean.startsWith('wcg_audit_temp_')) {
    return { valid: false, expired: false, remainingSeconds: 0 };
  }

  const parts = clean.replace('wcg_audit_temp_', '').split('_');
  if (parts.length < 3) {
    return { valid: false, expired: false, remainingSeconds: 0, error: 'Định dạng token kiểm toán không hợp lệ.' };
  }

  const sig = parts.pop()!;
  const random = parts.pop()!;
  const expiresAtStr = parts.join('_');
  const expiresAtMs = parseInt(expiresAtStr, 10);

  if (isNaN(expiresAtMs) || expiresAtMs <= 0) {
    return { valid: false, expired: false, remainingSeconds: 0, error: 'Mốc thời gian hết hạn của token không hợp lệ.' };
  }

  const now = Date.now();
  if (now > expiresAtMs) {
    return {
      valid: false,
      expired: true,
      remainingSeconds: 0,
      error: 'Khóa kiểm toán tạm thời đã hết thời hạn 2 giờ và đã bị hệ thống tự động vô hiệu hóa.',
    };
  }

  const candidateSecrets = (Array.isArray(secrets) ? secrets : [secrets])
    .filter((s): s is string => typeof s === 'string' && s.length >= 16);

  if (candidateSecrets.length === 0) {
    return {
      valid: false,
      expired: false,
      remainingSeconds: 0,
      error: 'Hệ thống chưa cấu hình secret xác thực kiểm toán hợp lệ (Fail-closed).',
    };
  }

  const payload = `audit_temp.${expiresAtMs}.${random}`;
  const encoder = new TextEncoder();

  for (const secret of candidateSecrets) {
    try {
      const data = encoder.encode(`${payload}:${secret}`);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const expectedSig = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('').substring(0, 20);

      if (sig === expectedSig) {
        // Kiểm tra fail-closed trạng thái active & thu hồi trong D1 khi có kết nối DB
        if (db) {
          try {
            const activeData = await getSettingD1<any>(db, 'wcg_active_temp_audit_token_v1');
            if (!activeData || activeData.token !== clean || activeData.isRevoked) {
              return {
                valid: false,
                expired: false,
                remainingSeconds: 0,
                error: 'Khóa kiểm toán này đã bị Quản trị viên thu hồi hoặc không còn hiệu lực.',
              };
            }
          } catch {
            return {
              valid: false,
              expired: false,
              remainingSeconds: 0,
              error: 'Không thể xác thực trạng thái khóa kiểm toán trên D1.',
            };
          }
        }

        return {
          valid: true,
          expired: false,
          remainingSeconds: Math.floor((expiresAtMs - now) / 1000),
        };
      }
    } catch {}
  }

  return { valid: false, expired: false, remainingSeconds: 0, error: 'Chữ ký mật mã của token kiểm toán không chính xác.' };
}

/**
 * Xác thực danh tính người dùng dựa trên D1 Database session_token hoặc mã ký JWT hợp lệ.
 * Tuyệt đối không chấp nhận token giả mạo, token rỗng hoặc unsigned token.
 */
function matchesUserApiScope(allowedScopes: string[], reqScope: string): boolean {
  if (!reqScope) return true;
  if (allowedScopes.includes('full_account') || allowedScopes.includes('*')) return true;
  if (allowedScopes.includes(reqScope)) return true;
  if (reqScope === 'profile' && allowedScopes.includes('read_profile')) return true;
  if (reqScope === 'addresses_wishlist' && (allowedScopes.includes('profile') || allowedScopes.includes('shopping'))) return true;
  if (reqScope === 'shopping' && (allowedScopes.includes('orders') || allowedScopes.includes('shop'))) return true;
  if (reqScope === 'digital' && allowedScopes.includes('shopping')) return true;
  if (reqScope === 'messages' && allowedScopes.includes('notifications')) return true;
  return false;
}

export async function authenticateCaller(
  db: D1Database,
  token: string,
  envSecret?: string,
  options?: { requiredScope?: string }
): Promise<{
  authenticated: boolean;
  member: any | null;
  authType?: string;
  authSource?: 'SESSION' | 'USER_API_KEY';
  apiKey?: any;
  error?: string;
  required_scope?: string;
}> {
  if (!token || !db) return { authenticated: false, member: null };
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  if (!clean) return { authenticated: false, member: null };

  // 0. Xác thực Khóa API cá nhân của người dùng (Personal User API Key: wcg_ai_usr_...)
  if (clean.startsWith('wcg_ai_usr_')) {
    try {
      const keyHash = await computeSha256(clean);
      const apiKey = await db
        .prepare(`
          SELECT * FROM user_ai_api_keys 
          WHERE key_hash = ? AND is_active = 1 AND (revoked_at IS NULL OR revoked_at = '')
          LIMIT 1
        `)
        .bind(keyHash)
        .first<any>();

      if (apiKey) {
        if (apiKey.expires_at && new Date(apiKey.expires_at).getTime() < Date.now()) {
          return { authenticated: false, member: null, error: 'Khóa API đã hết hạn' };
        }
        const member = await db
          .prepare('SELECT * FROM members WHERE id = ? LIMIT 1')
          .bind(apiKey.member_id)
          .first<any>();

        if (member && member.status !== 'BANNED') {
          if (options?.requiredScope) {
            let allowedScopes: string[] = [];
            try {
              allowedScopes = JSON.parse(apiKey.scopes || '[]');
            } catch {
              allowedScopes = [];
            }
            if (!matchesUserApiScope(allowedScopes, options.requiredScope)) {
              return {
                authenticated: false,
                member: null,
                authType: 'USER_AI_KEY',
                authSource: 'USER_API_KEY',
                apiKey,
                error: `Khóa API không có quyền truy cập phạm vi này`,
                required_scope: options.requiredScope,
              };
            }
          }

          return {
            authenticated: true,
            member,
            authType: 'USER_AI_KEY',
            authSource: 'USER_API_KEY',
            apiKey,
          };
        }
      }
    } catch {}
    return { authenticated: false, member: null };
  }

  // 1. Token có chữ ký HMAC-SHA256 (pine_edge_tok_ / wcg_edge_tok_): xác thực chữ ký trong RAM trước (0 D1 RTT),
  // rồi tra trực tiếp theo id/username. Nếu token có tiền tố ký số nhưng chữ ký sai hoặc quá hạn >30 ngày -> fail-closed ngay,
  // TUYỆT ĐỐI không rơi xuống nhánh fallback WHERE session_token = ? (vô hiệu hóa TTL 30 ngày & xoay JWT_SECRET).
  const isSignedToken = clean.startsWith('pine_edge_tok_') || clean.startsWith('wcg_edge_tok_');
  if (isSignedToken) {
    try {
      const secret = envSecret || getSigningSecret({});
      const { valid, userId } = await verifyToken(clean, [secret]);
      if (valid && userId) {
        const memberById = await db
          .prepare('SELECT * FROM members WHERE id = ? OR username = ? LIMIT 1')
          .bind(userId, userId)
          .first<any>();
        if (memberById) {
          if (memberById.status === 'BANNED') {
            return { authenticated: false, member: null };
          }
          if (isEdgeTokenRevoked(clean, memberById.session_revoked_at, memberById.session_token)) {
            return { authenticated: false, member: null };
          }
          return { authenticated: true, member: memberById };
        }
      }
    } catch {}
    return { authenticated: false, member: null };
  }

  // 2. Fallback: chỉ áp dụng cho session_token truyền thống không mang tiền tố ký số
  try {
    const memberBySession = await db
      .prepare('SELECT * FROM members WHERE session_token = ? LIMIT 1')
      .bind(clean)
      .first<any>();

    if (memberBySession && memberBySession.status !== 'BANNED') {
      return { authenticated: true, member: memberBySession };
    }
  } catch {}

  if (!isSignedToken) {
    try {
      const secret = envSecret || getSigningSecret({});
      const { valid, userId } = await verifyToken(clean, [secret]);
      if (valid && userId) {
        const memberById = await db
          .prepare('SELECT * FROM members WHERE id = ? OR username = ? LIMIT 1')
          .bind(userId, userId)
          .first<any>();
        if (
          memberById &&
          memberById.status !== 'BANNED' &&
          !isEdgeTokenRevoked(clean, memberById.session_revoked_at, memberById.session_token)
        ) {
          return { authenticated: true, member: memberById };
        }
      }
    } catch {}
  }

  return { authenticated: false, member: null };
}

export function hasLocalPassword(passwordHash: unknown): boolean {
  const clean = typeof passwordHash === 'string' ? passwordHash.trim() : '';
  return clean.length > 0 && !clean.startsWith('oauth_google_disabled_');
}

/**
 * Xác thực quyền Quản trị viên (Admin) cho các thao tác nhạy cảm.
 */
export async function authenticateAdmin(
  db: D1Database,
  token: string,
  env: { JWT_SECRET?: string; ADMIN_API_KEY?: string }
): Promise<{ authenticated: boolean; adminId: string | null; isMasterSecret: boolean }> {
  if (!token) return { authenticated: false, adminId: null, isMasterSecret: false };
  const clean = token.replace(/^Bearer\s+/i, '').trim();
  if (!clean) return { authenticated: false, adminId: null, isMasterSecret: false };

  // CẤM TUYỆT ĐỐI: Khóa AI của người dùng không bao giờ được cấp quyền Quản trị viên
  if (clean.startsWith('wcg_ai_usr_')) {
    return { authenticated: false, adminId: null, isMasterSecret: false };
  }

  // 1. Master Admin API Key match (Tách bạch độc lập khỏi sync secret)
  if (env.ADMIN_API_KEY && env.ADMIN_API_KEY.length >= 16 && clean === env.ADMIN_API_KEY.trim()) {
    return { authenticated: true, adminId: 'admin_api_master', isMasterSecret: true };
  }

  // 1.5. Khóa ADMIN_API_KEY / ADMIN_FULL tạo từ Trang Quản Trị (lưu băm SHA-256 trong D1 mission_ai_api_keys)
  if (db) {
    try {
      const encoder = new TextEncoder();
      const hashBuf = await crypto.subtle.digest('SHA-256', encoder.encode(clean));
      const keyHash = Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const keyRow = await db
        .prepare('SELECT id, scope, expires_at, is_active FROM mission_ai_api_keys WHERE api_key_hash = ? AND is_active = 1 LIMIT 1')
        .bind(keyHash)
        .first<any>();
      if (keyRow) {
        const expMs = keyRow.expires_at ? new Date(keyRow.expires_at).getTime() : NaN;
        const notExpired = !keyRow.expires_at || isNaN(expMs) || Date.now() <= expMs;
        if (notExpired) {
          const scopes = String(keyRow.scope || '')
            .toUpperCase()
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean);
          const isMasterOrFull = scopes.some((s) =>
            ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s)
          );
          if (isMasterOrFull) {
            db.prepare("UPDATE mission_ai_api_keys SET last_used_at = datetime('now') WHERE id = ?")
              .bind(keyRow.id)
              .run()
              .catch(() => {});
            return {
              authenticated: true,
              adminId: keyRow.id,
              isMasterSecret: keyRow.id === 'key_system_master',
            };
          }
        }
      }
    } catch {}
  }

  // 2. Kiểm tra tài khoản Quản trị viên trong Database (Rule 10.3: chỉ dựa trên Role từ DB/JWT, cấm hardcode username)
  const auth = await authenticateCaller(db, clean, env.JWT_SECRET);
  if (auth.authenticated && auth.member) {
    const role = String(auth.member.role || '').toUpperCase();
    if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
      return { authenticated: true, adminId: auth.member.id, isMasterSecret: false };
    }
  }

  return { authenticated: false, adminId: null, isMasterSecret: false };
}

/**
 * Kiểm tra scope của Khóa API AI
 */
export function checkAiScope(
  auth: any,
  requiredScope: string
): { allowed: boolean; error?: string; required_scope?: string } {
  if (!auth || auth.authType !== 'USER_AI_KEY' || !auth.apiKey) {
    return { allowed: true };
  }
  let allowedScopes: string[] = [];
  try {
    allowedScopes = JSON.parse(auth.apiKey.scopes || '[]');
  } catch {
    allowedScopes = [];
  }
  const hasScope = matchesUserApiScope(allowedScopes, requiredScope);

  if (!hasScope) {
    return {
      allowed: false,
      error: 'Khóa API không có quyền truy cập phạm vi này',
      required_scope: requiredScope,
    };
  }
  return { allowed: true };
}
