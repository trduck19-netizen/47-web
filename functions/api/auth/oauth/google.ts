import { getSigningSecret } from '../../../services/auth_service';
import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../../services/d1_ip_rate_limit';
import { authenticateWithGoogle, isValidGoogleClientId } from '../../../services/google_auth_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  VITE_GOOGLE_CLIENT_ID?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/auth/oauth/google: Sign in or link account with Google Credential (ID Token)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    // 1. Fail-Closed 503 before any D1/network calls if GOOGLE_CLIENT_ID / VITE_GOOGLE_CLIENT_ID is unconfigured
    const effectiveGoogleClientId = String(env.GOOGLE_CLIENT_ID || env.VITE_GOOGLE_CLIENT_ID || '').trim();
    if (!isValidGoogleClientId(effectiveGoogleClientId)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GOOGLE_OAUTH_NOT_CONFIGURED',
          message: 'Google sign-in is not enabled on the server.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', message: 'D1 Database is not configured.' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    // 2. D1 IP Rate Limit (only runs when Google OAuth is configured)
    const bucketKey = await resolveRateLimitClientKey(request);
    const rate = await consumeD1RateBucket(env.DB, bucketKey, 'GOOGLE_OAUTH', 15, 60);
    if (!rate.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: rate.code,
          message: 'Too many Google sign-in attempts. Please try again in a few minutes.',
          retry_after: rate.retryAfter,
        }),
        {
          status: rate.status,
          headers: rate.retryAfter ? { ...CORS_HEADERS, 'Retry-After': String(rate.retryAfter) } : CORS_HEADERS,
        }
      );
    }

    let body: { credential?: string } = {};
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', message: 'Request body is not valid JSON.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!body?.credential || typeof body.credential !== 'string' || !body.credential.trim()) {
      return new Response(
        JSON.stringify({ success: false, code: 'GOOGLE_CREDENTIAL_MISSING', message: 'Missing Google Credential Token for verification.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let signingSecret = '';
    try {
      signingSecret = getSigningSecret(env);
    } catch (confErr: any) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          message: confErr?.message || 'Server is missing JWT_SECRET configuration; please contact an administrator.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const clientIp = (
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for') ||
      ''
    )
      .split(',')[0]
      .trim();

    const result = await authenticateWithGoogle(
      env.DB,
      body.credential,
      signingSecret,
      effectiveGoogleClientId,
      fetch,
      clientIp
    );

    const { statusCode, ...publicPayload } = result;
    return new Response(JSON.stringify(publicPayload), {
      status: statusCode ?? (result.success ? 200 : 401),
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: err?.message || 'Error processing Google sign-in.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
