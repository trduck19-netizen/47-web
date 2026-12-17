/**
 * Cloudflare Pages Function: Admin Temporary Audit Token Management API
 * Route: /api/admin/temporary-token
 * 
 * Allows authenticated Administrators to manage the Temporary Audit Token lifecycle:
 * 1. GET: Check current token status and remaining lifetime.
 * 2. POST (action: generate): Generate a new token with selectable TTL (1h, 2h, 4h, 12h, 24h).
 * 3. POST (action: revoke): Immediately revoke and invalidate the active token.
 */

import { createTemporaryAuditToken, getSigningSecret } from '../../services/auth_service';
import { computeSha256, verifyAdminAuth } from '../../services/mission_service';
import { getSettingD1, setSettingD1 } from '../../services/d1_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

function maskTemporaryAuditToken(rawToken: string): string {
  const clean = String(rawToken || '').trim();
  if (!clean) return '';
  if (clean.length <= 32) return `${clean.slice(0, 15)}••••••••••••••••`;
  return `${clean.slice(0, 22)}••••••••••••••••••••${clean.slice(-10)}`;
}

async function isAuthorizedAdmin(request: Request, env: Env): Promise<boolean> {
  const auth = await verifyAdminAuth(request, env as any, 'SYSTEM_MAINTENANCE_MANAGE');
  return auth.authorized;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET: Read current audit token status (never returns raw plaintext token)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const authorized = await isAuthorizedAdmin(request, env);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: Administrator permission required.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    let activeData: any = null;
    if (env.DB) {
      try {
        activeData = await getSettingD1(env.DB, 'wcg_active_temp_audit_token_v1', null, true);
      } catch {}
    }

    const hasStoredToken = Boolean(activeData && (activeData.token_hash || activeData.token));
    if (!hasStoredToken) {
      return new Response(
        JSON.stringify({
          success: true,
          hasActiveToken: false,
          tokenData: null,
        }),
        { headers: CORS_HEADERS }
      );
    }

    const now = Date.now();
    const isExpired = now > Number(activeData.expiresAtMs || 0);
    const isRevoked = Boolean(activeData.isRevoked);
    const remainingSeconds = Math.max(0, Math.floor((Number(activeData.expiresAtMs || 0) - now) / 1000));
    const maskedToken =
      String(activeData.token_prefix || '').trim() ||
      (activeData.token ? maskTemporaryAuditToken(String(activeData.token)) : 'wcg_audit_temp_••••••••••••••••••••');

    return new Response(
      JSON.stringify({
        success: true,
        hasActiveToken: !isExpired && !isRevoked,
        tokenData: {
          token: maskedToken,
          tokenMasked: true,
          createdAt: activeData.createdAt,
          expiresAtMs: activeData.expiresAtMs,
          expiresAtVn: activeData.expiresAtVn,
          remainingSeconds,
          isExpired,
          isRevoked,
          durationHours: activeData.durationHours || 2,
        },
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Admin Temporary Token GET Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Unable to read temporary audit token status.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST: Generate or revoke an audit token
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const authorized = await isAuthorizedAdmin(request, env);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: Administrator permission required.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const action = String(body.action || 'generate').trim();

    // 1. Revoke token (also scrub any legacy plaintext token field)
    if (action === 'revoke') {
      if (env.DB) {
        let current: any = {};
        try {
          current = (await getSettingD1(env.DB, 'wcg_active_temp_audit_token_v1', null, true)) || {};
        } catch {}
        const sanitizedCurrent: Record<string, any> = { ...(current && typeof current === 'object' ? current : {}) };
        if (sanitizedCurrent.token && !sanitizedCurrent.token_prefix) {
          sanitizedCurrent.token_prefix = maskTemporaryAuditToken(String(sanitizedCurrent.token));
        }
        delete sanitizedCurrent.token;
        await setSettingD1(env.DB, 'wcg_active_temp_audit_token_v1', {
          ...sanitizedCurrent,
          isRevoked: true,
          revokedAt: new Date().toISOString(),
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Revoked and invalidated the temporary audit token successfully.',
        }),
        { headers: CORS_HEADERS }
      );
    }

    // 2. Generate new token (SEC-01: enforce getSigningSecret(env) >= 16 chars directly, store SHA-256 hash only)
    let secret = '';
    try {
      secret = getSigningSecret(env);
    } catch (confErr: any) {
      console.error('[Admin Temporary Token Config Error]', confErr);
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          error: 'Server JWT_SECRET is missing or shorter than 16 characters.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const durationHours = Math.max(0.5, Math.min(72, Number(body.expiresInHours) || 2));
    const expiresInMs = Math.round(durationHours * 3600 * 1000);

    const tokenResult = await createTemporaryAuditToken(secret, expiresInMs);
    const tokenHash = await computeSha256(tokenResult.token);
    const tokenPrefix = maskTemporaryAuditToken(tokenResult.token);

    if (env.DB) {
      await setSettingD1(env.DB, 'wcg_active_temp_audit_token_v1', {
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        createdAt: new Date().toISOString(),
        expiresAtMs: tokenResult.expiresAtMs,
        expiresAtIso: tokenResult.expiresAtIso,
        expiresAtVn: tokenResult.expiresAtVn,
        durationHours,
        isRevoked: false,
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: `Generated a new temporary audit token valid for ${durationHours} hours.`,
        tokenData: {
          token: tokenResult.token,
          tokenMasked: false,
          expiresAtMs: tokenResult.expiresAtMs,
          expiresAtVn: tokenResult.expiresAtVn,
          remainingSeconds: tokenResult.remainingSeconds,
          durationHours,
          isExpired: false,
          isRevoked: false,
        },
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[Admin Temporary Token POST Error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Unable to manage temporary audit token.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
