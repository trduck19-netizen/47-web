import { ensureSchemaUpgrades } from '../../services/d1_service';
import {
  verifyTurnstileRequest,
  isAdminTurnstileEnabled,
  isGuestLoginTurnstileEnabled,
} from '../../services/turnstile_service';
import {
  verifyPasswordPBKDF2,
  createSignedToken,
  getSigningSecret,
  isBcryptHash,
  verifyBcryptPassword,
} from '../../services/auth_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  PASSWORD_PEPPER?: string;
  TURNSTILE_SECRET_KEY?: string;
  CF_TURNSTILE_SECRET?: string;
  TURNSTILE_ENABLED?: string;
  ADMIN_TURNSTILE_ENABLED?: string;
  GUEST_TURNSTILE_ENABLED?: string;
  ENVIRONMENT?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function createInternalAuthHopProof(
  memberId: string,
  storedHash: string,
  hopTs: number = Date.now()
): Promise<string> {
  const payload = `wcg_internal_auth_hop_v1:${memberId}:${storedHash}:${hopTs}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  const sigHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${hopTs}.${sigHex}`;
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyInternalAuthHopProof(
  proofHeader: string | null,
  memberId: string,
  storedHash: string,
  nowMs: number
): Promise<boolean> {
  if (!proofHeader || !memberId || !storedHash) return false;
  const dotIdx = proofHeader.indexOf('.');
  if (dotIdx <= 0) return false;
  const tsRaw = proofHeader.slice(0, dotIdx);
  const providedHex = proofHeader.slice(dotIdx + 1).toLowerCase();
  if (!/^\d+$/.test(tsRaw) || !/^[0-9a-f]{64}$/.test(providedHex)) return false;
  const hopTs = Number(tsRaw);
  if (!Number.isFinite(hopTs) || Math.abs(nowMs - hopTs) > 30_000) return false;
  const expectedProof = await createInternalAuthHopProof(memberId, storedHash, hopTs);
  const expectedHex = expectedProof.slice(expectedProof.indexOf('.') + 1);
  return timingSafeHexEqual(providedHex, expectedHex);
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const body: any = await request.json().catch(() => ({}));
    const { identifier, password, rememberMe, turnstileToken, isAdminLogin } = body;

    if (!identifier || !password) {
      return new Response(
        JSON.stringify({ success: false, message: 'Vui lòng nhập tên đăng nhập/email và mật khẩu.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanIdentifier = String(identifier).trim().toLowerCase();
    const hasHopHeader = request.headers.get('X-Internal-Auth-Hop') === '1';
    const hopProofHeader = request.headers.get('X-Internal-Auth-Hop-Proof');
    const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';
    const country = request.headers.get('cf-ipcountry') || 'VN';
    const nowMs = Date.now();

    // 1. Turnstile Anti-bot Verification (admin dùng ADMIN_TURNSTILE_ENABLED, đăng nhập khách dùng GUEST_TURNSTILE_ENABLED)
    // Khi có X-Internal-Auth-Hop: 1, xác minh chữ ký chứng thực hop nội bộ trước; nếu giả mạo sẽ bắt buộc chạy Turnstile bên dưới.
    const requireTurnstileForLogin = Boolean(isAdminLogin)
      ? isAdminTurnstileEnabled(env)
      : isGuestLoginTurnstileEnabled(env);
    if (!hasHopHeader && requireTurnstileForLogin) {
      const turnstileCheck = await verifyTurnstileRequest(env, turnstileToken, clientIp, CORS_HEADERS);
      if (!turnstileCheck.ok) {
        return turnstileCheck.response;
      }
    }

    const cleanPassword = String(password || '').trim();
    const isAdminLookup =
      cleanIdentifier === 'admin290200' ||
      cleanIdentifier === 'admin2902' ||
      cleanIdentifier === 'usr_admin';

    // 2. IP Rate Limiting via D1 (Max 5 failed attempts in 15 minutes)
    // Lazy prune expired LOGIN rate limits only (never wipe other action_types sharing ip_rate_limits)
    await env.DB.prepare("DELETE FROM ip_rate_limits WHERE action_type = 'LOGIN' AND locked_until > 0 AND locked_until < ?")
      .bind(nowMs)
      .run()
      .catch(() => {});

    const rateLimitRow = await env.DB.prepare(
      'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
    ).bind(clientIp, 'LOGIN').first<any>().catch(() => null);

    const isLockedOut = Boolean(rateLimitRow && Number(rateLimitRow.locked_until) > nowMs);
    if (isLockedOut) {
      const remainingMin = Math.max(1, Math.ceil((Number(rateLimitRow.locked_until) - nowMs) / 60000));
      return new Response(
        JSON.stringify({
          success: false,
          message: `Địa chỉ IP của bạn đã bị tạm khóa do nhập sai mật khẩu quá 5 lần liên tiếp. Vui lòng thử lại sau ${remainingMin} phút.`,
          isLocked: true,
          remainingMinutes: remainingMin,
        }),
        { status: 429, headers: CORS_HEADERS }
      );
    }

    // Helper to record failed attempt atomically in D1 (no read-modify-write lost increments!)
    const recordFailedAttempt = async (actorId?: string, actorName?: string) => {
      const lockDurationMs = 15 * 60 * 1000;
      await env.DB.prepare(`
        INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
        VALUES (?, 'LOGIN', 1, 0, ?)
        ON CONFLICT(ip_address, action_type) DO UPDATE SET
          attempts = CASE
            WHEN ip_rate_limits.locked_until > 0 AND ip_rate_limits.locked_until <= excluded.last_attempt
            THEN 1
            ELSE COALESCE(ip_rate_limits.attempts, 0) + 1
          END,
          locked_until = CASE
            WHEN (
              CASE
                WHEN ip_rate_limits.locked_until > 0 AND ip_rate_limits.locked_until <= excluded.last_attempt
                THEN 1
                ELSE COALESCE(ip_rate_limits.attempts, 0) + 1
              END
            ) >= 5
            THEN excluded.last_attempt + ?
            ELSE 0
          END,
          last_attempt = excluded.last_attempt
      `).bind(clientIp, nowMs, lockDurationMs).run().catch(() => {});

      const freshRateRow = await env.DB.prepare(
        'SELECT attempts, locked_until FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
      ).bind(clientIp, 'LOGIN').first<{ attempts?: number; locked_until?: number }>().catch(() => null);

      const newAttempts = freshRateRow
        ? Math.max(1, Number(freshRateRow.attempts) || 1)
        : (Number(rateLimitRow?.attempts) || 0) + 1;
      const isNowLocked = Boolean(freshRateRow ? Number(freshRateRow.locked_until) > nowMs || newAttempts >= 5 : newAttempts >= 5);

      const logId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).bind(
        logId,
        actorName || cleanIdentifier,
        cleanIdentifier,
        isNowLocked ? 'IP_LOCKED_FAILED_LOGINS' : 'LOGIN_FAILED',
        actorId || 'UNKNOWN',
        clientIp,
        isNowLocked ? 'CRITICAL' : 'WARN',
        JSON.stringify({ reason: 'Incorrect credentials', attempts: newAttempts, isLocked: isNowLocked, country })
      ).run().catch(() => {});

      if (isNowLocked) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Bạn đã nhập sai mật khẩu 5 lần liên tiếp. Địa chỉ IP của bạn đã bị tạm khóa trong 15 phút để bảo vệ tài khoản.',
            isLocked: true,
            remainingMinutes: 15,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      const remainingAttempts = 5 - newAttempts;
      return new Response(
        JSON.stringify({
          success: false,
          message: `Tên đăng nhập hoặc mật khẩu không chính xác. Bạn còn ${remainingAttempts} lần thử trước khi IP bị khóa tạm thời.`,
          remainingAttempts,
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    };

    // 3. Direct SQL query for user (O(1) Indexed Lookup, zero table scan)
    let member: any = null;
    try {
      member = await env.DB.prepare(`
        SELECT * FROM members
        WHERE LOWER(TRIM(email)) = ? OR LOWER(TRIM(username)) = ? OR id = ? OR phone = ?
        LIMIT 1
      `).bind(cleanIdentifier, cleanIdentifier, cleanIdentifier, cleanIdentifier).first<any>();
    } catch {}

    // Fallback: Tìm theo admin role nếu tài khoản là admin identifier
    if (!member && isAdminLookup) {
      try {
        member = await env.DB.prepare(`
          SELECT * FROM members
          WHERE (LOWER(TRIM(email)) = ? OR LOWER(TRIM(username)) = ? OR id = ?) AND role IN ('admin', 'SUPER_ADMIN', 'ADMIN')
          LIMIT 1
        `).bind(cleanIdentifier, cleanIdentifier, cleanIdentifier).first<any>();
      } catch {}
    }

    const roleUpper = String(member?.role || '').toUpperCase();
    const isAdminRole = Boolean(member) && (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN');
    const storedHash =
      member && typeof (member.password_hash || member.passwordHash) === 'string'
        ? String(member.password_hash || member.passwordHash)
        : '';
    const isVerifiedInternalHop =
      hasHopHeader &&
      isAdminRole &&
      Boolean(storedHash) &&
      (await verifyInternalAuthHopProof(hopProofHeader, String(member.id), storedHash, nowMs));

    // Spoofed X-Internal-Auth-Hop: 1 without valid D1-derived proof: block recursion, enforce Turnstile, and count/log failed attempt
    if (hasHopHeader && !isVerifiedInternalHop) {
      const mustCheckTurnstile =
        requireTurnstileForLogin || (!isAdminRole && isGuestLoginTurnstileEnabled(env));
      if (mustCheckTurnstile) {
        const turnstileCheck = await verifyTurnstileRequest(env, turnstileToken, clientIp, CORS_HEADERS);
        if (!turnstileCheck.ok) {
          return turnstileCheck.response;
        }
      }
      return await recordFailedAttempt(
        member?.id,
        member?.display_name || member?.username || cleanIdentifier
      );
    }

    if (!member) {
      return await recordFailedAttempt(undefined, cleanIdentifier);
    }

    // Nếu tài khoản tìm thấy không phải ADMIN/SUPER_ADMIN mà gửi isAdminLogin: true trong khi GUEST_TURNSTILE_ENABLED đang bật -> vẫn bắt buộc Turnstile trang khách
    if (
      !isVerifiedInternalHop &&
      Boolean(isAdminLogin) &&
      !isAdminTurnstileEnabled(env) &&
      !isAdminRole &&
      isGuestLoginTurnstileEnabled(env)
    ) {
      const turnstileCheck = await verifyTurnstileRequest(env, turnstileToken, clientIp, CORS_HEADERS);
      if (!turnstileCheck.ok) {
        return turnstileCheck.response;
      }
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Tài khoản của bạn đang bị tạm khóa. Vui lòng liên hệ quản trị viên.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 4. Verify Password securely (Slow KDF Only: PBKDF2-SHA256 100k + Bcrypt)
    const pepper = (env.PASSWORD_PEPPER || '').trim();
    if (!pepper || pepper.length < 8) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Hệ thống bảo mật chưa sẵn sàng (Thiếu cấu hình pepper bảo mật). Vui lòng liên hệ quản trị viên.',
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    let isValid = false;

    if (storedHash) {
      if (storedHash.startsWith('pbkdf2_sha256$')) {
        isValid = await verifyPasswordPBKDF2(cleanPassword, storedHash, pepper);
      } else if (isBcryptHash(storedHash)) {
        // Tài khoản đồng bộ từ codegame.store dùng mã băm Bcrypt ($2a$, $2b$, $2y$)
        if (await verifyBcryptPassword(cleanPassword, storedHash)) {
          isValid = true;
        }
      }
    }

    // Cross-domain Admin/Super-Admin verification hop when Pages projects hold distinct PASSWORD_PEPPER secrets
    if (!isValid && isAdminRole && !hasHopHeader && storedHash) {
      let peerOrigin = '';
      try {
        const reqHostname = new URL(request.url).hostname.toLowerCase();
        if (reqHostname.includes('universal-mall-shop')) {
          peerOrigin = 'https://admin-universal-mall.pages.dev';
        } else if (reqHostname.includes('admin-universal-mall')) {
          peerOrigin = 'https://universal-mall-shop.pages.dev';
        }
      } catch {}

      if (peerOrigin) {
        try {
          const hopProof = await createInternalAuthHopProof(String(member.id), storedHash, Date.now());
          const peerRes = await fetch(`${peerOrigin}/api/auth/login`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Internal-Auth-Hop': '1',
              'X-Internal-Auth-Hop-Proof': hopProof,
            },
            body: JSON.stringify({
              identifier: cleanIdentifier,
              password,
              isAdminLogin: true,
            }),
            signal: AbortSignal.timeout(5000),
          });
          if (peerRes.ok) {
            const peerJson: any = await peerRes.json().catch(() => null);
            if (
              peerJson?.success === true &&
              String(peerJson?.user?.id || '') === String(member.id)
            ) {
              isValid = true;
            }
          }
        } catch (hopErr) {
          console.warn('[Auth Peer Hop] Peer verification error:', hopErr);
        }
      }
    }

    // REMOVED: Mật khẩu master ADMIN_RECOVERY_PASSWORD/ADMIN_FALLBACK_PASSWORD đã được gỡ bỏ per security audit. Khôi phục qua OTP reset-password.

    if (!isValid) {
      if (isVerifiedInternalHop) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Tên đăng nhập hoặc mật khẩu không chính xác.',
          }),
          { status: 401, headers: CORS_HEADERS }
        );
      }
      return await recordFailedAttempt(member.id, member.display_name || member.username);
    }

    if (isVerifiedInternalHop) {
      return new Response(
        JSON.stringify({
          success: true,
          user: {
            id: member.id,
            username: member.username || member.display_name,
            displayName: member.display_name || member.username,
            email: member.email,
            role: isAdminRole ? 'admin' : member.role === 'VIP' ? 'VIP' : 'user',
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 5. Successful login: Clear rate limits & generate signed session token
    await env.DB.prepare("DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN'")
      .bind(clientIp)
      .run()
      .catch(() => {});

    let signingSecret = '';
    try {
      signingSecret = getSigningSecret(env);
    } catch (confErr: any) {
      console.error('[Server Configuration Error] JWT_SECRET is missing or too short (<16 chars):', confErr);
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          message: 'Máy chủ chưa cấu hình JWT_SECRET, vui lòng liên hệ quản trị viên.',
          error: confErr?.message,
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const sessionToken = await createSignedToken(member.id, signingSecret);
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      UPDATE members
      SET session_token = ?, last_login = ?
      WHERE id = ?
    `).bind(sessionToken, nowIso, member.id).run();

    // Log login success in D1 security_logs
    const logId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await env.DB.prepare(`
      INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
      VALUES (?, ?, ?, 'MEMBER_LOGIN_SUCCESS', ?, ?, 'INFO', ?, datetime('now'))
    `).bind(
      logId,
      member.display_name || member.username,
      member.email,
      member.id,
      clientIp,
      JSON.stringify({ country, rememberMe: Boolean(rememberMe) })
    ).run().catch(() => {});

    const isAdmin = roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đăng nhập thành công! Chào mừng ${member.display_name || member.username} quay trở lại.`,
        token: sessionToken,
        client_ip: clientIp,
        user: {
          id: member.id,
          username: member.username || member.display_name,
          displayName: member.display_name || member.username,
          email: member.email,
          phone: member.phone || '',
          role: isAdmin ? 'admin' : member.role === 'VIP' ? 'VIP' : 'user',
          wallet_balance: Number(member.balance) || 0,
          avatar_url: member.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(member.display_name || member.username)}&backgroundColor=0b0d19,16192e,241a45`,
          session_token: sessionToken,
          registered_ip: member.registered_ip || clientIp,
          created_at: member.created_at,
          last_login: nowIso,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err?.name === 'ConfigurationError' || String(err).includes('JWT_SECRET')) {
      console.error('[Server Configuration Error] JWT_SECRET error:', err);
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          message: 'Máy chủ chưa cấu hình JWT_SECRET, vui lòng liên hệ quản trị viên.',
          error: err?.message || String(err),
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, message: 'Lỗi xử lý đăng nhập trên Cloudflare Edge.', error: String(err) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
