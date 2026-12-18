import { ensureSchemaUpgrades } from '../../services/d1_service';
import { hashOtp, hashPasswordPBKDF2 } from '../../services/auth_service';
import { getBrandIdentity, DEFAULT_BRAND_IDENTITY } from '../../services/brand_service';
import { sendTransactionalEmail } from '../../services/email_service';
import { extractEdgeClientIp } from '../../services/edge_rate_limit_service';
import { hasSqliteTableStrict } from '../../services/voucher_helper';
import { timingSafeEqualStr } from '../../services/security_utils';

interface Env {
  DB: D1Database;
  RESEND_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  BREVO_API_KEY?: string;
  EMAIL_FROM?: string;
  PASSWORD_PEPPER?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const GENERIC_OTP_SENT_MESSAGE =
  'If an account matches the provided credentials, a verification OTP code has been sent to its registered email address. Please check your inbox (or spam folder).';

interface SendEmailOptions {
  toEmail: string;
  displayName: string;
  otpCode: string;
  env: Env;
  brandName?: string;
  copyrightHolder?: string;
}

async function sendOtpEmail(options: SendEmailOptions): Promise<{ success: boolean; provider?: string; code?: string; status?: number; error?: string }> {
  const { toEmail, displayName, otpCode, env } = options;
  const brandName = options.brandName || DEFAULT_BRAND_IDENTITY.brandName;
  const copyrightHolder = options.copyrightHolder || brandName;
  const fromName = `${brandName} Security`;

  const subject = `[${brandName}] Password recovery OTP code: ${otpCode}`;

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f19; color: #f1f5f9;">
      <div style="max-width: 520px; margin: 0 auto; background: #131b2e; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
        <div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 28px 24px; text-align: center;">
          <h1 style="margin: 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 0.5px;">${brandName}</h1>
          <p style="margin: 6px 0 0 0; color: #e0e7ff; font-size: 13px;">Account Authentication & Recovery System</p>
        </div>
        <div style="padding: 32px 24px;">
          <p style="margin: 0 0 16px 0; font-size: 15px; color: #cbd5e1;">Hello <strong>${displayName || 'there'}</strong>,</p>
          <p style="margin: 0 0 24px 0; font-size: 14px; color: #94a3b8; line-height: 1.6;">
            You (or someone else) requested a password reset for the account linked to this email address on <strong>${brandName}</strong>.
          </p>
          <div style="background: #0f172a; border: 2px dashed #6366f1; border-radius: 12px; padding: 20px; text-align: center; margin: 24px 0;">
            <span style="display: block; font-size: 12px; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px;">Your OTP verification code is:</span>
            <span style="font-family: monospace; font-size: 32px; font-weight: 800; color: #38bdf8; letter-spacing: 6px;">${otpCode}</span>
            <span style="display: block; font-size: 12px; color: #f59e0b; margin-top: 8px;">⏱️ Valid for 10 minutes</span>
          </div>
          <p style="margin: 0 0 16px 0; font-size: 13px; color: #94a3b8; line-height: 1.6;">
            Please enter this code on the website to complete setting your new password.
          </p>
          <div style="border-top: 1px solid #1e293b; padding-top: 16px; margin-top: 24px;">
            <p style="margin: 0; font-size: 12px; color: #ef4444; line-height: 1.5;">
              ⚠️ <strong>Security notice:</strong> Never share this OTP code with anyone, including site administrators. If you did not request this, please ignore this email.
            </p>
          </div>
        </div>
        <div style="background: #090d16; padding: 16px 24px; text-align: center; border-top: 1px solid #1e293b;">
          <p style="margin: 0; font-size: 11px; color: #64748b;">© 2026 ${copyrightHolder}. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  return sendTransactionalEmail(env.DB, env, {
    to: toEmail,
    toName: displayName,
    subject,
    html: htmlContent,
    fromName,
  });
}

async function atomicBumpRateLimit(
  db: D1Database,
  key: string,
  actionType: string,
  nowMs: number,
  windowMs: number,
  lockThreshold: number
): Promise<void> {
  await db
    .prepare(`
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
          ) >= ?
          THEN excluded.last_attempt + ?
          ELSE 0
        END,
        last_attempt = excluded.last_attempt
    `)
    .bind(key, actionType, nowMs, windowMs, windowMs, lockThreshold, windowMs)
    .run();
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

    await ensureSchemaUpgrades(env.DB);

    const body: any = await request.json().catch(() => ({}));
    const { action, identifier, otpCode, newPassword, newPasswordHash, salt } = body;

    const cleanIdentifier = String(identifier || '').trim().toLowerCase();
    if (!cleanIdentifier) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please enter your username or email.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const clientIp = extractEdgeClientIp(request);
    const nowMs = Date.now();

    // Step 1: Request OTP Code
    if (action === 'request_otp') {
      const ipWindowMs = 15 * 60 * 1000;
      const accountWindowMs = 60 * 60 * 1000;

      // SEC-09: Enforce IP rate limit BEFORE member lookup (blocks unthrottled 404 enumeration)
      let otpRateLimit: any = null;
      try {
        otpRateLimit = await env.DB.prepare(
          'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
        ).bind(clientIp, 'REQUEST_OTP').first<any>();
      } catch (rateLimitReadErr) {
        console.error('[RateLimit Read Error]', rateLimitReadErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      if (otpRateLimit && Number(otpRateLimit.locked_until) > nowMs) {
        const remainingMin = Math.max(1, Math.ceil((Number(otpRateLimit.locked_until) - nowMs) / 60000));
        return new Response(
          JSON.stringify({
            success: false,
            message: `Too many OTP requests from this IP address. Please try again in ${remainingMin} minutes.`,
            remainingMinutes: remainingMin,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      // Atomic SQL increment on IP axis before member lookup (fail-closed 503)
      try {
        await atomicBumpRateLimit(env.DB, clientIp, 'REQUEST_OTP', nowMs, ipWindowMs, 3);
      } catch (rateLimitErr) {
        console.error('[RateLimit D1 Error]', rateLimitErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      const member = await env.DB.prepare(`
        SELECT * FROM members
        WHERE LOWER(username) = ? OR LOWER(display_name) = ? OR LOWER(email) = ? OR id = ?
        LIMIT 1
      `).bind(cleanIdentifier, cleanIdentifier, cleanIdentifier, cleanIdentifier).first<any>();

      // SEC-09: Uniform generic 200 response when member does not exist (no 404 / maskedEmail oracle)
      if (!member) {
        return new Response(
          JSON.stringify({
            success: true,
            emailSent: true,
            message: GENERIC_OTP_SENT_MESSAGE,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const accountKey = `acct:${member.id}`;
      let accountOtpRateLimit: any = null;
      try {
        accountOtpRateLimit = await env.DB.prepare(
          'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
        ).bind(accountKey, 'REQUEST_OTP_ACCOUNT').first<any>();
      } catch (rateLimitReadErr) {
        console.error('[RateLimit Account Read Error]', rateLimitReadErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      if (accountOtpRateLimit && Number(accountOtpRateLimit.locked_until) > nowMs) {
        const remainingMin = Math.max(1, Math.ceil((Number(accountOtpRateLimit.locked_until) - nowMs) / 60000));
        return new Response(
          JSON.stringify({
            success: false,
            message: `This account has requested more than 5 OTP codes within 1 hour. Please try again in ${remainingMin} minutes.`,
            remainingMinutes: remainingMin,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      // Atomic SQL increment on Account axis (fail-closed 503)
      try {
        await atomicBumpRateLimit(env.DB, accountKey, 'REQUEST_OTP_ACCOUNT', nowMs, accountWindowMs, 5);
      } catch (rateLimitErr) {
        console.error('[RateLimit Account D1 Error]', rateLimitErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      let generatedOtp: string;
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const otpArray = new Uint32Array(1);
        crypto.getRandomValues(otpArray);
        generatedOtp = String(100000 + (otpArray[0] % 900000));
      } else {
        return new Response(
          JSON.stringify({ success: false, message: 'WebCrypto is unavailable to generate a secure OTP.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }
      const expiresAt = Date.now() + 10 * 60 * 1000; // 10 mins
      const otpHashVal = await hashOtp(generatedOtp, member.salt || 'wcg_otp_salt');

      // Never store plaintext OTP; store only the cryptographic hash
      await env.DB.prepare(`
        UPDATE members
        SET recovery_otp = NULL,
            recovery_otp_hash = ?,
            otp_expires_at = ?,
            otp_attempts = 0
        WHERE id = ?
      `).bind(otpHashVal, expiresAt, member.id).run();

      // Log OTP request into security_logs
      const randBytes = new Uint8Array(4);
      if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
        throw new Error('WebCrypto API (crypto.getRandomValues) is required to generate secure log ID. Failing closed.');
      }
      crypto.getRandomValues(randBytes);
      const randSuffix = Array.from(randBytes).map(b => b.toString(16).padStart(2, '0')).join('');
      const logId = `sec_${Date.now()}_${randSuffix}`;
      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
        VALUES (?, ?, ?, 'REQUEST_PASSWORD_OTP', ?, ?, 'INFO', ?, datetime('now'))
      `).bind(
        logId,
        member.display_name || member.username,
        member.email,
        member.id,
        clientIp,
        JSON.stringify({ email: member.email })
      ).run().catch(() => {});

      // Dispatch Email via unified email service
      const brand = await getBrandIdentity(env.DB);
      const emailResult = await sendOtpEmail({
        toEmail: member.email,
        displayName: member.display_name || member.username,
        otpCode: generatedOtp,
        env,
        brandName: brand.brandName,
        copyrightHolder: brand.copyrightHolder,
      });

      if (emailResult.success) {
        return new Response(
          JSON.stringify({
            success: true,
            emailSent: true,
            provider: emailResult.provider,
            message: GENERIC_OTP_SENT_MESSAGE,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      } else {
        return new Response(
          JSON.stringify({
            success: false,
            code: emailResult.code || 'EMAIL_SEND_FAILED',
            emailSent: false,
            message:
              emailResult.code === 'EMAIL_SENDER_NOT_CONFIGURED'
                ? 'No valid sender email address (EMAIL_FROM / senderEmail) is configured. Please contact an administrator.'
                : 'Automated email delivery is under maintenance or unconfigured. Please contact an administrator for assistance.',
          }),
          { status: emailResult.status || 503, headers: CORS_HEADERS }
        );
      }
    }

    // Step 2: Verify OTP and Set New Password
    if (action === 'reset_password') {
      const inputOtp = String(otpCode || '').trim();
      if (!inputOtp) {
        return new Response(
          JSON.stringify({ success: false, message: 'Please enter the OTP verification code.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const verifyWindowMs = 15 * 60 * 1000;

      // ST-10b & SEC-09: Fail-closed IP rate-limit check & atomic increment BEFORE member lookup
      let verifyIpRow: any = null;
      try {
        verifyIpRow = await env.DB.prepare(
          'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
        ).bind(clientIp, 'RESET_PASSWORD_VERIFY').first<any>();
      } catch (verifyIpReadErr) {
        console.error('[ResetVerify IP RateLimit Read Error]', verifyIpReadErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      if (verifyIpRow && Number(verifyIpRow.locked_until) > nowMs) {
        const remainingMin = Math.max(1, Math.ceil((Number(verifyIpRow.locked_until) - nowMs) / 60000));
        return new Response(
          JSON.stringify({
            success: false,
            message: `Too many failed OTP attempts from this IP address. Please try again in ${remainingMin} minutes.`,
            remainingMinutes: remainingMin,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      try {
        await atomicBumpRateLimit(env.DB, clientIp, 'RESET_PASSWORD_VERIFY', nowMs, verifyWindowMs, 10);
      } catch (verifyIpWriteErr) {
        console.error('[ResetVerify IP RateLimit Write Error]', verifyIpWriteErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      const member = await env.DB.prepare(`
        SELECT * FROM members
        WHERE LOWER(username) = ? OR LOWER(display_name) = ? OR LOWER(email) = ? OR id = ?
        LIMIT 1
      `).bind(cleanIdentifier, cleanIdentifier, cleanIdentifier, cleanIdentifier).first<any>();

      if (!member) {
        return new Response(
          JSON.stringify({ success: false, message: 'Incorrect or expired OTP verification code.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const verifyAcctKey = `acct:${member.id}`;
      let verifyAcctRow: any = null;
      try {
        verifyAcctRow = await env.DB.prepare(
          'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
        ).bind(verifyAcctKey, 'RESET_PASSWORD_VERIFY_ACCOUNT').first<any>();
      } catch (verifyAcctReadErr) {
        console.error('[ResetVerify Account RateLimit Read Error]', verifyAcctReadErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      if (verifyAcctRow && Number(verifyAcctRow.locked_until) > nowMs) {
        const remainingMin = Math.max(1, Math.ceil((Number(verifyAcctRow.locked_until) - nowMs) / 60000));
        return new Response(
          JSON.stringify({
            success: false,
            message: `Too many password reset attempts on this account. Please try again in ${remainingMin} minutes.`,
            remainingMinutes: remainingMin,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      try {
        await atomicBumpRateLimit(env.DB, verifyAcctKey, 'RESET_PASSWORD_VERIFY_ACCOUNT', nowMs, verifyWindowMs, 10);
      } catch (verifyAcctWriteErr) {
        console.error('[ResetVerify Account RateLimit Write Error]', verifyAcctWriteErr);
        return new Response(
          JSON.stringify({ success: false, code: 'RATE_LIMIT_ERROR', message: 'Rate-limiting service error. Please try again later.' }),
          { status: 503, headers: CORS_HEADERS }
        );
      }

      const attemptClaim: any = await env.DB.prepare(`
        UPDATE members
        SET otp_attempts = COALESCE(otp_attempts, 0) + 1
        WHERE id = ?
          AND recovery_otp_hash IS NOT NULL
          AND COALESCE(otp_attempts, 0) < 5
      `).bind(member.id).run();

      if (Number(attemptClaim?.meta?.changes ?? attemptClaim?.changes ?? 0) === 0) {
        await env.DB.prepare(`
          UPDATE members
          SET recovery_otp = NULL, recovery_otp_hash = NULL, otp_expires_at = NULL, otp_attempts = 0
          WHERE id = ?
        `).bind(member.id).run();

        return new Response(
          JSON.stringify({
            success: false,
            message: 'You entered an incorrect OTP more than 5 times. This code has been invalidated for security. Please request a new code.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const freshAttemptRow = await env.DB.prepare('SELECT otp_attempts FROM members WHERE id = ? LIMIT 1')
        .bind(member.id)
        .first<{ otp_attempts?: number }>()
        .catch(() => null);
      const currentAttempts = Math.min(5, Math.max(1, Number(freshAttemptRow?.otp_attempts) || (Number(member.otp_attempts) || 0) + 1));

      const isOtpExpired = !member.otp_expires_at || Date.now() > Number(member.otp_expires_at);
      const computedInputHash = await hashOtp(inputOtp, member.salt || 'wcg_otp_salt');
      const isOtpInvalid =
        !member.recovery_otp_hash || !timingSafeEqualStr(computedInputHash, String(member.recovery_otp_hash));

      if (isOtpExpired || isOtpInvalid) {
        if (currentAttempts >= 5) {
          await env.DB.prepare(`
            UPDATE members
            SET recovery_otp = NULL, recovery_otp_hash = NULL, otp_expires_at = NULL, otp_attempts = 0
            WHERE id = ?
          `).bind(member.id).run().catch(() => {});
        }
        return new Response(
          JSON.stringify({
            success: false,
            message: isOtpExpired
              ? 'OTP verification code has expired (over 10 minutes). Please request a new code.'
              : `Incorrect OTP verification code (Attempt ${currentAttempts}/5).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // Reject client-provided hashes to prevent arbitrary hash injection
      if (newPasswordHash || salt) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Invalid request: client-supplied password hashes are rejected. Plaintext passwords must be sent over HTTPS and hashed securely on the server.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const cleanNewPassword = typeof newPassword === 'string' ? newPassword.trim() : '';
      if (!cleanNewPassword || cleanNewPassword.length < 8) {
        return new Response(
          JSON.stringify({ success: false, message: 'New password must be at least 8 characters long.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const pepper = (env.PASSWORD_PEPPER || '').trim();
      if (!pepper || pepper.length < 8) {
        return new Response(
          JSON.stringify({ success: false, message: 'Security system is not ready (missing pepper configuration). Please contact an administrator.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }

      if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
        return new Response(
          JSON.stringify({ success: false, message: 'WebCrypto is unavailable to generate a secure salt.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }
      const saltBytes = new Uint8Array(16);
      crypto.getRandomValues(saltBytes);
      const finalSalt = 'wcg_salt_' + Array.from(saltBytes).map(b => b.toString(16).padStart(2, '0')).join('');
      const finalPasswordHash = await hashPasswordPBKDF2(cleanNewPassword, finalSalt, pepper);

      const revokedAtMs = Date.now();
      const revokeKeyIso = new Date(revokedAtMs).toISOString();

      // ST-05: Atomically batch UPDATE members + revoke user_ai_api_keys + delete member_passkeys
      const [hasUserAiKeysTable, hasPasskeysTable] = await Promise.all([
        hasSqliteTableStrict(env.DB, 'user_ai_api_keys'),
        hasSqliteTableStrict(env.DB, 'member_passkeys'),
      ]);
      const buildRevocationStatements = () => {
        const stmts: D1PreparedStatement[] = [];
        if (hasUserAiKeysTable) {
          stmts.push(
            env.DB.prepare(`
              UPDATE user_ai_api_keys
              SET is_active = 0,
                  revoked_at = COALESCE(revoked_at, ?)
              WHERE member_id = ? AND is_active = 1
            `).bind(revokeKeyIso, member.id)
          );
        }
        if (hasPasskeysTable) {
          stmts.push(
            env.DB.prepare('DELETE FROM member_passkeys WHERE member_id = ?').bind(member.id)
          );
        }
        return stmts;
      };

      try {
        await env.DB.batch([
          env.DB.prepare(`
            UPDATE members
            SET password_hash = ?,
                salt = ?,
                session_token = NULL,
                session_revoked_at = ?,
                recovery_otp = NULL,
                recovery_otp_hash = NULL,
                otp_expires_at = NULL,
                otp_attempts = 0
            WHERE id = ?
          `).bind(finalPasswordHash, finalSalt, revokedAtMs, member.id),
          ...buildRevocationStatements(),
        ]);
      } catch (revErr: any) {
        if (!String(revErr?.message || revErr || '').toLowerCase().includes('session_revoked_at')) {
          throw revErr;
        }
        await env.DB.batch([
          env.DB.prepare(`
            UPDATE members
            SET password_hash = ?,
                salt = ?,
                session_token = NULL,
                recovery_otp = NULL,
                recovery_otp_hash = NULL,
                otp_expires_at = NULL,
                otp_attempts = 0
            WHERE id = ?
          `).bind(finalPasswordHash, finalSalt, member.id),
          ...buildRevocationStatements(),
        ]);
      }

      await Promise.all([
        env.DB.prepare('DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?')
          .bind(clientIp, 'RESET_PASSWORD_VERIFY').run().catch(() => {}),
        env.DB.prepare('DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?')
          .bind(verifyAcctKey, 'RESET_PASSWORD_VERIFY_ACCOUNT').run().catch(() => {}),
      ]);

      const randBytes2 = new Uint8Array(4);
      if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
        throw new Error('WebCrypto API (crypto.getRandomValues) is required to generate secure log ID. Failing closed.');
      }
      crypto.getRandomValues(randBytes2);
      const randSuffix2 = Array.from(randBytes2).map(b => b.toString(16).padStart(2, '0')).join('');
      const logId = `sec_${Date.now()}_${randSuffix2}`;
      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
        VALUES (?, ?, ?, 'RESET_PASSWORD_SUCCESS', ?, ?, 'WARN', ?, datetime('now'))
      `).bind(
        logId,
        member.display_name || member.username,
        member.email,
        member.id,
        clientIp,
        JSON.stringify({ email: member.email })
      ).run().catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Password reset successful! You can now sign in with your new password.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, message: 'Invalid action.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Reset Password Edge Error]', err);
    return new Response(
      JSON.stringify({ success: false, message: 'Error processing password recovery on Edge.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
