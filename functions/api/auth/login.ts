import { extractEdgeClientIp } from '../../services/edge_rate_limit_service';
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
import { secureRandomFloat } from '../../services/secure_random';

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
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { identifier, password, rememberMe, turnstileToken, isAdminLogin } = body;

    if (!identifier || !password) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please enter your username/email and password.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanIdentifier = String(identifier).trim().toLowerCase();
    const hasHopHeader = request.headers.get('X-Internal-Auth-Hop') === '1';
    const hopProofHeader = request.headers.get('X-Internal-Auth-Hop-Proof');
    const clientIp = extractEdgeClientIp(request);
    const accountRateKey = `acct:${cleanIdentifier.slice(0, 140)}`;
    const country = request.headers.get('cf-ipcountry') || 'VN';
    const nowMs = Date.now();
    const lockDurationMs = 15 * 60 * 1000;

    // 1. Preliminary Turnstile Anti-bot Verification
    // (admin uses ADMIN_TURNSTILE_ENABLED, storefront login uses GUEST_TURNSTILE_ENABLED)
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

    const buildRateLimitErrorResponse = (err: unknown) => {
      console.error('[Login RateLimit D1 Error]', err);
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMIT_ERROR',
          message: 'Login rate-limiting service is temporarily unavailable. Please try again later.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    };

    // 2. Dual-Axis Rate Limiting via D1 (IP 'LOGIN' + Account 'LOGIN_ACCT', Max 5 failed attempts in 15 minutes, Fail-Closed 503)
    const checkLoginRateLimits = async (): Promise<Response | null> => {
      try {
        // Point-delete expired lockouts for the caller's own keys via PRIMARY KEY (ip_address, action_type)
        // instead of scanning the entire ip_rate_limits table on every login request.
        await env.DB.batch([
          env.DB.prepare(
            "DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN' AND locked_until > 0 AND locked_until <= ?"
          ).bind(clientIp, nowMs),
          env.DB.prepare(
            "DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN_ACCT' AND locked_until > 0 AND locked_until <= ?"
          ).bind(accountRateKey, nowMs),
        ]);
        // Opportunistic indexed sweep (5% traffic) using idx_ip_rate_limits_action_locked
        if (secureRandomFloat() < 0.05) {
          await env.DB.prepare(
            "DELETE FROM ip_rate_limits WHERE action_type IN ('LOGIN', 'LOGIN_ACCT') AND locked_until > 0 AND locked_until <= ?"
          )
            .bind(nowMs)
            .run()
            .catch(() => {});
        }

        const [ipRateRow, acctRateRow] = await Promise.all([
          env.DB.prepare(
            'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
          )
            .bind(clientIp, 'LOGIN')
            .first<any>(),
          env.DB.prepare(
            'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
          )
            .bind(accountRateKey, 'LOGIN_ACCT')
            .first<any>(),
        ]);

        if (ipRateRow && Number(ipRateRow.locked_until) > nowMs) {
          const remainingMin = Math.max(1, Math.ceil((Number(ipRateRow.locked_until) - nowMs) / 60000));
          return new Response(
            JSON.stringify({
              success: false,
              message: `Your IP address is temporarily locked after more than 5 consecutive failed password attempts. Please try again in ${remainingMin} minutes.`,
              isLocked: true,
              remainingMinutes: remainingMin,
            }),
            { status: 429, headers: CORS_HEADERS }
          );
        }

        if (acctRateRow && Number(acctRateRow.locked_until) > nowMs) {
          const remainingMin = Math.max(1, Math.ceil((Number(acctRateRow.locked_until) - nowMs) / 60000));
          return new Response(
            JSON.stringify({
              success: false,
              message: `This account is temporarily locked after more than 5 consecutive failed login attempts. Please try again in ${remainingMin} minutes.`,
              isLocked: true,
              remainingMinutes: remainingMin,
            }),
            { status: 429, headers: CORS_HEADERS }
          );
        }

        return null;
      } catch (rateReadErr) {
        return buildRateLimitErrorResponse(rateReadErr);
      }
    };

    if (!hasHopHeader) {
      const rateLimitBlock = await checkLoginRateLimits();
      if (rateLimitBlock) return rateLimitBlock;
    }

    // Helper to check a secondary resolved member-ID rate-limit bucket (SEC-09: blocks username/email/phone/id alias brute-force multiplier)
    const checkMemberIdRateLimit = async (memberId: string): Promise<Response | null> => {
      const memberIdKey = `acct_id:${String(memberId).slice(0, 140)}`;
      try {
        await env.DB.prepare(
          "DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN_ACCT' AND locked_until > 0 AND locked_until <= ?"
        )
          .bind(memberIdKey, nowMs)
          .run();
        const memberRateRow = await env.DB.prepare(
          'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
        )
          .bind(memberIdKey, 'LOGIN_ACCT')
          .first<any>();
        if (memberRateRow && Number(memberRateRow.locked_until) > nowMs) {
          const remainingMin = Math.max(1, Math.ceil((Number(memberRateRow.locked_until) - nowMs) / 60000));
          return new Response(
            JSON.stringify({
              success: false,
              message: `This account is temporarily locked after more than 5 consecutive failed login attempts. Please try again in ${remainingMin} minutes.`,
              isLocked: true,
              remainingMinutes: remainingMin,
            }),
            { status: 429, headers: CORS_HEADERS }
          );
        }
        return null;
      } catch (rateReadErr) {
        return buildRateLimitErrorResponse(rateReadErr);
      }
    };

    // Helper to record failed attempt atomically across IP, Identifier Account, and Resolved Member-ID axes in D1 (Fail-Closed 503 on D1 write error)
    const recordFailedAttempt = async (actorId?: string, actorName?: string) => {
      const upsertBucketSql = `
        INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
        VALUES (?, ?, 1, 0, ?)
        ON CONFLICT(ip_address, action_type) DO UPDATE SET
          attempts = CASE
            WHEN (ip_rate_limits.locked_until > 0 AND ip_rate_limits.locked_until <= excluded.last_attempt)
              OR (excluded.last_attempt - COALESCE(ip_rate_limits.last_attempt, 0) > ?)
            THEN 1
            ELSE COALESCE(ip_rate_limits.attempts, 0) + 1
          END,
          locked_until = CASE
            WHEN (
              CASE
                WHEN (ip_rate_limits.locked_until > 0 AND ip_rate_limits.locked_until <= excluded.last_attempt)
                  OR (excluded.last_attempt - COALESCE(ip_rate_limits.last_attempt, 0) > ?)
                THEN 1
                ELSE COALESCE(ip_rate_limits.attempts, 0) + 1
              END
            ) >= 5
            THEN excluded.last_attempt + ?
            ELSE 0
          END,
          last_attempt = excluded.last_attempt
        RETURNING attempts, locked_until
      `;

      const memberIdKey = actorId ? `acct_id:${String(actorId).slice(0, 140)}` : null;
      let freshIpRow: { attempts?: number; locked_until?: number } | null = null;
      let freshAcctRow: { attempts?: number; locked_until?: number } | null = null;
      let freshMemberIdRow: { attempts?: number; locked_until?: number } | null = null;
      try {
        [freshIpRow, freshAcctRow, freshMemberIdRow] = await Promise.all([
          env.DB.prepare(upsertBucketSql)
            .bind(clientIp, 'LOGIN', nowMs, lockDurationMs, lockDurationMs, lockDurationMs)
            .first<{ attempts?: number; locked_until?: number }>(),
          env.DB.prepare(upsertBucketSql)
            .bind(accountRateKey, 'LOGIN_ACCT', nowMs, lockDurationMs, lockDurationMs, lockDurationMs)
            .first<{ attempts?: number; locked_until?: number }>(),
          memberIdKey
            ? env.DB.prepare(upsertBucketSql)
                .bind(memberIdKey, 'LOGIN_ACCT', nowMs, lockDurationMs, lockDurationMs, lockDurationMs)
                .first<{ attempts?: number; locked_until?: number }>()
            : Promise.resolve(null),
        ]);
      } catch (rateWriteErr) {
        return buildRateLimitErrorResponse(rateWriteErr);
      }

      if (!freshIpRow || !freshAcctRow || (memberIdKey && !freshMemberIdRow)) {
        return buildRateLimitErrorResponse(new Error('Missing RETURNING row from ip_rate_limits upsert'));
      }

      const ipAttempts = Math.max(1, Number(freshIpRow.attempts) || 1);
      const acctAttempts = Math.max(1, Number(freshAcctRow.attempts) || 1);
      const memberIdAttempts = freshMemberIdRow ? Math.max(1, Number(freshMemberIdRow.attempts) || 1) : 0;
      const maxAttempts = Math.max(ipAttempts, acctAttempts, memberIdAttempts);
      const isIpLocked = Number(freshIpRow.locked_until) > nowMs || ipAttempts >= 5;
      const isAcctLocked = Number(freshAcctRow.locked_until) > nowMs || acctAttempts >= 5;
      const isMemberIdLocked = Boolean(
        freshMemberIdRow && (Number(freshMemberIdRow.locked_until) > nowMs || memberIdAttempts >= 5)
      );
      const isNowLocked = isIpLocked || isAcctLocked || isMemberIdLocked;

      const logId = `sec_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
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
        JSON.stringify({
          reason: 'Incorrect credentials',
          ipAttempts,
          acctAttempts,
          memberIdAttempts,
          attempts: maxAttempts,
          isLocked: isNowLocked,
          country,
        })
      ).run().catch(() => {});

      if (isNowLocked) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'You entered the wrong password 5 times in a row. Sign-in is temporarily locked for 15 minutes to protect your account.',
            isLocked: true,
            remainingMinutes: 15,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      const remainingAttempts = Math.max(0, 5 - maxAttempts);
      return new Response(
        JSON.stringify({
          success: false,
          message: `Incorrect username or password. You have ${remainingAttempts} attempt(s) left before temporary lockout.`,
          remainingAttempts,
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    };

    // 3. Direct SQL query for user (O(1) Indexed Lookup, zero table scan)
    const member = await env.DB.prepare(`
      SELECT * FROM members
      WHERE LOWER(TRIM(email)) = ? OR LOWER(TRIM(username)) = ? OR id = ? OR phone = ?
      LIMIT 1
    `).bind(cleanIdentifier, cleanIdentifier, cleanIdentifier, cleanIdentifier).first<any>();

    const roleUpper = String(member?.role || '').toUpperCase();
    const isAdminRole =
      Boolean(member) &&
      (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN' || roleUpper === 'OWNER_MASTER');
    const storedHash =
      member && typeof (member.password_hash || member.passwordHash) === 'string'
        ? String(member.password_hash || member.passwordHash)
        : '';
    const isVerifiedInternalHop =
      hasHopHeader &&
      isAdminRole &&
      Boolean(storedHash) &&
      (await verifyInternalAuthHopProof(hopProofHeader, String(member.id), storedHash, nowMs));

    // Spoofed X-Internal-Auth-Hop: 1 without valid D1-derived proof: block recursion, enforce Turnstile & rate limits, and count/log failed attempt
    if (hasHopHeader && !isVerifiedInternalHop) {
      const mustCheckTurnstile =
        requireTurnstileForLogin ||
        (isAdminRole && isAdminTurnstileEnabled(env)) ||
        (!isAdminRole && isGuestLoginTurnstileEnabled(env));
      if (mustCheckTurnstile) {
        const turnstileCheck = await verifyTurnstileRequest(env, turnstileToken, clientIp, CORS_HEADERS);
        if (!turnstileCheck.ok) {
          return turnstileCheck.response;
        }
      }
      const hopRateLimitBlock = await checkLoginRateLimits();
      if (hopRateLimitBlock) return hopRateLimitBlock;
      if (member?.id) {
        const hopMemberBlock = await checkMemberIdRateLimit(String(member.id));
        if (hopMemberBlock) return hopMemberBlock;
      }
      return await recordFailedAttempt(
        member?.id,
        member?.display_name || member?.username || cleanIdentifier
      );
    }

    if (!member) {
      return await recordFailedAttempt(undefined, cleanIdentifier);
    }

    // SEC-09: Enforce secondary account-ID rate-limit bucket once member resolves (prevents alias rotation bypass across username/email/phone/id)
    if (!isVerifiedInternalHop) {
      const memberIdRateBlock = await checkMemberIdRateLimit(String(member.id));
      if (memberIdRateBlock) return memberIdRateBlock;
    }

    // Asymmetric Admin Turnstile Enforcement:
    // If account is ADMIN/SUPER_ADMIN and ADMIN_TURNSTILE_ENABLED is on, REQUIRE Turnstile verification
    // even when client sends isAdminLogin: false (before status/password checks return 401/403).
    if (!isVerifiedInternalHop && isAdminRole && isAdminTurnstileEnabled(env) && !requireTurnstileForLogin) {
      const turnstileCheck = await verifyTurnstileRequest(env, turnstileToken, clientIp, CORS_HEADERS);
      if (!turnstileCheck.ok) {
        return turnstileCheck.response;
      }
    }

    // If matched account is not ADMIN/SUPER_ADMIN but sent isAdminLogin: true while GUEST_TURNSTILE_ENABLED is on -> still require guest Turnstile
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

    // 4. Verify Password securely (Slow KDF Only: PBKDF2-SHA256 100k + Bcrypt)
    // Verify password BEFORE revealing BANNED status so wrong password never enumerates banned accounts.
    const pepper = (env.PASSWORD_PEPPER || '').trim();
    if (!pepper || pepper.length < 8) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Security system is not ready (missing password pepper configuration). Please contact an administrator.',
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    let isValid = false;
    const rawPasswordStr = typeof password === 'string' ? password : String(password || '');
    const passwordCandidates = rawPasswordStr !== cleanPassword ? [cleanPassword, rawPasswordStr] : [cleanPassword];

    if (storedHash) {
      for (const candidatePw of passwordCandidates) {
        if (!candidatePw) continue;
        if (storedHash.startsWith('pbkdf2_sha256$')) {
          if (await verifyPasswordPBKDF2(candidatePw, storedHash, pepper)) {
            isValid = true;
            break;
          }
        } else if (isBcryptHash(storedHash)) {
          // Accounts migrated from codegame.store use Bcrypt hashes ($2a$, $2b$, $2y$)
          if (await verifyBcryptPassword(candidatePw, storedHash)) {
            isValid = true;
            break;
          }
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

    // REMOVED: Master ADMIN_RECOVERY_PASSWORD/ADMIN_FALLBACK_PASSWORD removed per security audit. Recover via OTP reset-password.

    if (!isValid) {
      if (isVerifiedInternalHop) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Incorrect username or password.',
          }),
          { status: 401, headers: CORS_HEADERS }
        );
      }
      return await recordFailedAttempt(member.id, member.display_name || member.username);
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Your account is currently suspended. Please contact an administrator.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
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
    try {
      const memberIdRateKey = `acct_id:${String(member.id).slice(0, 140)}`;
      await Promise.all([
        env.DB.prepare("DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN'")
          .bind(clientIp)
          .run(),
        env.DB.prepare("DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN_ACCT'")
          .bind(accountRateKey)
          .run(),
        env.DB.prepare("DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'LOGIN_ACCT'")
          .bind(memberIdRateKey)
          .run(),
      ]);
    } catch (rateClearErr) {
      return buildRateLimitErrorResponse(rateClearErr);
    }

    let signingSecret = '';
    try {
      signingSecret = getSigningSecret(env);
    } catch (confErr: any) {
      console.error('[Server Configuration Error] JWT_SECRET is missing or too short (<16 chars):', confErr);
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          message: 'Server is missing JWT_SECRET configuration; please contact an administrator.',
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
    const logId = `sec_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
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
        message: `Signed in successfully! Welcome back, ${member.display_name || member.username}.`,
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
          message: 'Server is missing JWT_SECRET configuration; please contact an administrator.',
          error: err?.message || String(err),
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    console.error('[Login Edge Error]', err);
    return new Response(
      JSON.stringify({ success: false, message: 'Error processing sign-in on Cloudflare Edge.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
