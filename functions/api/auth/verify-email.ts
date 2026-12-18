import { ensureSchemaUpgrades } from '../../services/d1_service';
import { verifyToken, hashOtp, isEdgeTokenRevoked } from '../../services/auth_service';
import { extractUserAiKeyFromRequest } from '../../services/user_ai_api_service';
import { getBrandIdentity, DEFAULT_BRAND_IDENTITY } from '../../services/brand_service';
import { sendTransactionalEmail } from '../../services/email_service';
import { timingSafeEqualStr } from '../../services/security_utils';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  SENDGRID_API_KEY?: string;
  EMAIL_FROM?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

async function sendVerificationEmail(options: {
  toEmail: string;
  displayName: string;
  code: string;
  env: Env;
  brandName?: string;
}): Promise<{ success: boolean; provider?: string; code?: string; status?: number; error?: string }> {
  const { toEmail, displayName, code, env } = options;
  const brandName = options.brandName || DEFAULT_BRAND_IDENTITY.brandName;
  const fromName = `${brandName} Security`;

  const subject = `[${brandName}] Your email verification code: ${code}`;
  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"></head>
    <body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #0b0f19; color: #f1f5f9;">
      <div style="max-width: 520px; margin: 0 auto; background: #131b2e; border: 1px solid #1e293b; border-radius: 16px; overflow: hidden;">
        <div style="background: linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%); padding: 24px; text-align: center;">
          <h1 style="margin: 0; color: #ffffff; font-size: 20px;">${brandName}</h1>
          <p style="margin: 6px 0 0 0; color: #e0e7ff; font-size: 13px;">Email Address Verification</p>
        </div>
        <div style="padding: 28px 24px;">
          <p style="margin: 0 0 16px 0; font-size: 14px; color: #cbd5e1;">Hello <strong>${displayName || 'there'}</strong>,</p>
          <p style="margin: 0 0 20px 0; font-size: 14px; color: #94a3b8; line-height: 1.6;">
            You requested email verification on <strong>${brandName}</strong>. Please enter the OTP code below to confirm ownership of this email address:
          </p>
          <div style="background: #0f172a; border: 2px dashed #38bdf8; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
            <span style="display: block; font-size: 12px; color: #94a3b8; text-transform: uppercase; margin-bottom: 6px;">OTP Verification Code:</span>
            <span style="font-family: monospace; font-size: 32px; font-weight: 800; color: #38bdf8; letter-spacing: 6px;">${code}</span>
            <span style="display: block; font-size: 12px; color: #f59e0b; margin-top: 6px;">⏱️ Valid for 10 minutes</span>
          </div>
          <p style="margin: 0; font-size: 12px; color: #ef4444;">
            ⚠️ Never share this code with anyone. If you did not make this request, please ignore this email.
          </p>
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

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (token.startsWith('wcg_ai_usr_') || Boolean(extractUserAiKeyFromRequest(request))) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_OPERATION',
          message: 'Personal API keys are permanently blocked from verifying or changing account email.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Sign-in required to verify email.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    // Strict authentication: signed edge tokens MUST pass cryptographic verifyToken() (TTL + JWT_SECRET + revocation);
    // legacy non-signed tokens may match exact session_token in D1.
    const isSignedToken = token.startsWith('pine_edge_tok_') || token.startsWith('wcg_edge_tok_');
    const { valid, userId: tokenUserId } = await verifyToken(token, [env.JWT_SECRET]);

    let member: any = null;
    if (isSignedToken) {
      if (valid && tokenUserId) {
        member = await env.DB.prepare(
          'SELECT * FROM members WHERE id = ? OR username = ? OR email = ? LIMIT 1'
        ).bind(tokenUserId, tokenUserId, tokenUserId).first<any>();
        if (member && isEdgeTokenRevoked(token, member.session_revoked_at, member.session_token)) {
          member = null;
        }
      }
    } else {
      member = await env.DB.prepare(
        'SELECT * FROM members WHERE session_token = ? LIMIT 1'
      ).bind(token).first<any>();

      if (!member && valid && tokenUserId) {
        member = await env.DB.prepare(
          'SELECT * FROM members WHERE id = ? OR username = ? OR email = ? LIMIT 1'
        ).bind(tokenUserId, tokenUserId, tokenUserId).first<any>();
        if (member && isEdgeTokenRevoked(token, member.session_revoked_at, member.session_token)) {
          member = null;
        }
      }
    }

    if (!member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Session does not exist or has expired.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({ success: false, message: 'Your account has been suspended.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const email = String(member.email || '').trim();
    if (!email || !email.includes('@')) {
      return new Response(
        JSON.stringify({ success: false, message: 'Account does not have a valid email address to verify.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const action = String(body.action || '').trim().toLowerCase();
    const inputCode = String(body.code || '').trim();

    // Action 1: Send OTP verification code
    if (action === 'send_code' || action === 'send_otp' || action === 'request_code') {
      // Cooldown check (60s)
      if (member.email_verify_expires_at) {
        const remainingMs = Number(member.email_verify_expires_at) - Date.now();
        // If issued less than 60s ago (10m - 60s = 9m = 540000ms remaining)
        if (remainingMs > 9 * 60 * 1000) {
          return new Response(
            JSON.stringify({
              success: false,
              message: 'Please wait 60 seconds before requesting a new verification code.',
            }),
            { status: 429, headers: CORS_HEADERS }
          );
        }
      }

      if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'WebCrypto is unavailable to generate a secure verification OTP.',
          }),
          { status: 500, headers: CORS_HEADERS }
        );
      }
      const otpArray = new Uint32Array(1);
      crypto.getRandomValues(otpArray);
      const otpCode = String(100000 + (otpArray[0] % 900000));
      const codeHash = await hashOtp(otpCode, 'email_verify_' + (member.salt || 'wcg_email_salt'));
      const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

      await env.DB.prepare(`
        UPDATE members
        SET email_verify_code_hash = ?,
            email_verify_expires_at = ?,
            email_verify_attempts = 0
        WHERE id = ?
      `).bind(codeHash, expiresAt, member.id).run();

      const brand = await getBrandIdentity(env.DB);
      const emailRes = await sendVerificationEmail({
        toEmail: email,
        displayName: member.display_name || member.username,
        code: otpCode,
        env,
        brandName: brand.brandName,
      });

      const maskedEmail = email.replace(/^(.{2})(.*)(@.*)$/, (_, start, mid, end) => `${start}${'*'.repeat(Math.max(1, mid.length))}${end}`);

      if (emailRes.success) {
        return new Response(
          JSON.stringify({
            success: true,
            message: `Verification code sent to ${maskedEmail}. Please check your inbox (or spam folder).`,
            emailSent: true,
            provider: emailRes.provider,
            maskedEmail,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      } else {
        return new Response(
          JSON.stringify({
            success: false,
            code: emailRes.code || 'EMAIL_SEND_FAILED',
            message:
              emailRes.code === 'EMAIL_SENDER_NOT_CONFIGURED'
                ? 'No valid sender email address (EMAIL_FROM / senderEmail) is configured. Please contact support.'
                : 'Automated email service is busy or unconfigured. Please contact support.',
            emailSent: false,
            maskedEmail,
          }),
          { status: emailRes.status || 503, headers: CORS_HEADERS }
        );
      }
    }

    // Action 2: Verify code
    if (inputCode) {
      const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';
      const verifyNowMs = Date.now();
      const verifyWindowMs = 15 * 60 * 1000;
      const ipRateRow = await env.DB.prepare(
        'SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?'
      ).bind(clientIp, 'VERIFY_EMAIL_ATTEMPT').first<any>().catch(() => null);

      if (ipRateRow && Number(ipRateRow.locked_until) > verifyNowMs) {
        const remainingMin = Math.max(1, Math.ceil((Number(ipRateRow.locked_until) - verifyNowMs) / 60000));
        return new Response(
          JSON.stringify({
            success: false,
            message: `Too many failed email verification attempts. Please try again in ${remainingMin} minutes.`,
            remainingMinutes: remainingMin,
          }),
          { status: 429, headers: CORS_HEADERS }
        );
      }

      await env.DB.prepare(`
        INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
        VALUES (?, 'VERIFY_EMAIL_ATTEMPT', 1, 0, ?)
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
            ) >= 15
            THEN excluded.last_attempt + ?
            ELSE 0
          END,
          last_attempt = excluded.last_attempt
      `).bind(clientIp, verifyNowMs, verifyWindowMs, verifyWindowMs, verifyWindowMs).run().catch(() => {});

      const attemptClaim: any = await env.DB.prepare(`
        UPDATE members
        SET email_verify_attempts = COALESCE(email_verify_attempts, 0) + 1
        WHERE id = ?
          AND email_verify_code_hash IS NOT NULL
          AND COALESCE(email_verify_attempts, 0) < 5
      `).bind(member.id).run();

      if (Number(attemptClaim?.meta?.changes ?? attemptClaim?.changes ?? 0) === 0) {
        await env.DB.prepare(`
          UPDATE members
          SET email_verify_code_hash = NULL, email_verify_expires_at = NULL, email_verify_attempts = 0
          WHERE id = ?
        `).bind(member.id).run();

        return new Response(
          JSON.stringify({
            success: false,
            message: 'You entered an incorrect verification code more than 5 times. The code has been cancelled. Please request a new code.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const freshVerifyRow = await env.DB.prepare('SELECT email_verify_attempts FROM members WHERE id = ? LIMIT 1')
        .bind(member.id)
        .first<{ email_verify_attempts?: number }>()
        .catch(() => null);
      const currentAttempts = Math.min(
        5,
        Math.max(1, Number(freshVerifyRow?.email_verify_attempts) || (Number(member.email_verify_attempts) || 0) + 1)
      );

      const isExpired = !member.email_verify_expires_at || Date.now() > Number(member.email_verify_expires_at);
      const computedHash = await hashOtp(inputCode, 'email_verify_' + (member.salt || 'wcg_email_salt'));
      const isInvalid =
        !member.email_verify_code_hash || !timingSafeEqualStr(computedHash, String(member.email_verify_code_hash));

      if (isExpired || isInvalid) {
        if (currentAttempts >= 5) {
          await env.DB.prepare(`
            UPDATE members
            SET email_verify_code_hash = NULL, email_verify_expires_at = NULL, email_verify_attempts = 0
            WHERE id = ?
          `).bind(member.id).run().catch(() => {});
        }
        return new Response(
          JSON.stringify({
            success: false,
            message: isExpired
              ? 'Verification code has expired. Please request a new code.'
              : `Incorrect verification code (Attempt ${currentAttempts}/5).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const nowIso = new Date().toISOString();

      await env.DB.prepare(`
        UPDATE members
        SET email_verified = 1,
            email_verify_code_hash = NULL,
            email_verify_expires_at = NULL,
            email_verify_attempts = 0,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).bind(member.id).run();

      await env.DB.prepare('DELETE FROM ip_rate_limits WHERE ip_address = ? AND action_type = ?')
        .bind(clientIp, 'VERIFY_EMAIL_ATTEMPT').run().catch(() => {});

      const brandVerified = await getBrandIdentity(env.DB);
      return new Response(
        JSON.stringify({
          success: true,
          message: `Email verified successfully! Your account has unlocked the 2,000 ${brandVerified.coreUnitName} First-Purchase Offer.`,
          email_verified: true,
          email_verified_at: nowIso,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // If neither action: reject
    return new Response(
      JSON.stringify({
        success: false,
        message: 'Invalid request. Please provide a verification code (code) or request a new one (action: "send_code").',
      }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: 'Email verification error: ' + (err?.message || 'Unknown error') }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
