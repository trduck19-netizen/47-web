/**
 * Scamer Admin Authentication & Security Service (Rule 10 Compliant)
 * - Purpose-separated secrets (PASSWORD_PEPPER, JWT_SECRET, ADMIN_API_KEY, CRON_SECRET, TURNSTILE_SECRET_KEY)
 * - Fail-Closed (HTTP 503 SERVER_MISCONFIGURED if secret missing or < 16 chars)
 * - PBKDF2-SHA256 100,000 iterations + WebCrypto 16-byte random salt + PASSWORD_PEPPER
 * - HMAC-SHA256 JWT verified against scamer_admins.session_version in D1 on every request
 * - Strict Cloudflare Turnstile Siteverify (Fail-Closed when enabled)
 */

import type { ScamerEnv } from '../env';
import { randomHex, ScamerConfigError } from './normalizer_service';
import {
  hasScamerScope,
  MODERATOR_DEFAULT_SCOPES,
  sanitizeScopes,
  verifyScamerApiKey,
  type ScamerApiScope,
} from './api_key_service';

const PBKDF2_ITERATIONS = 100_000;
const JWT_TTL_SEC = 60 * 60 * 12; // 12 hours

function requireSecret(env: Partial<ScamerEnv>, key: keyof ScamerEnv): string {
  const val = String(env?.[key] || '').trim();
  if (val.length < 16) {
    throw new ScamerConfigError(
      `Secret ${String(key)} is missing or shorter than 16 characters in Cloudflare Secrets.`,
      503,
      'SERVER_MISCONFIGURED'
    );
  }
  return val;
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function hashPasswordPbkdf2(
  env: Partial<ScamerEnv>,
  plainPassword: string,
  existingSalt?: string
): Promise<{ hash: string; salt: string }> {
  const pepper = requireSecret(env, 'PASSWORD_PEPPER');
  const salt = existingSalt || randomHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(`${plainPassword}:${pepper}`),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hashHex = Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { hash: `pbkdf2_v1$${PBKDF2_ITERATIONS}$${hashHex}`, salt };
}

export async function verifyPasswordPbkdf2(
  env: Partial<ScamerEnv>,
  plainPassword: string,
  storedHash: string,
  storedSalt: string
): Promise<boolean> {
  if (!storedHash || !storedSalt || !storedHash.startsWith('pbkdf2_v1$')) return false;
  const computed = await hashPasswordPbkdf2(env, plainPassword, storedSalt);
  return timingSafeEqual(computed.hash, storedHash);
}

export interface AdminJwtPayload {
  sub: string;
  username: string;
  role: 'SUPER_ADMIN' | 'MODERATOR';
  sv: number;
  iat: number;
  exp: number;
}

export async function signAdminJwt(env: Partial<ScamerEnv>, payload: Omit<AdminJwtPayload, 'iat' | 'exp'>): Promise<string> {
  const secret = requireSecret(env, 'JWT_SECRET');
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AdminJwtPayload = {
    ...payload,
    iat: now,
    exp: now + JWT_TTL_SEC,
  };
  const headerB64 = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(fullPayload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyAdminJwt(env: Partial<ScamerEnv>, token: string): Promise<AdminJwtPayload | null> {
  const secret = requireSecret(env, 'JWT_SECRET');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedSig = toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signingInput))));
  if (!timingSafeEqual(expectedSig, sigB64)) return null;

  try {
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as AdminJwtPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.sub || !decoded.exp || decoded.exp < now) return null;
    return decoded;
  } catch {
    return null;
  }
}

export async function verifyTurnstileStrict(
  env: Partial<ScamerEnv>,
  tokenInput: string | null | undefined,
  remoteIp: string,
  enabledFlag: boolean
): Promise<{ ok: boolean; error?: string; statusCode?: number }> {
  if (!enabledFlag) return { ok: true };
  if (env.ENVIRONMENT === 'development' && !env.TURNSTILE_SECRET_KEY) {
    return { ok: true };
  }
  const secret = String(env.TURNSTILE_SECRET_KEY || '').trim();
  if (secret.length < 16) {
    return { ok: false, error: 'TURNSTILE_MISCONFIGURED', statusCode: 503 };
  }
  const token = String(tokenInput || '').trim();
  if (!token || token === 'cf_turnstile_verified') {
    return { ok: false, error: 'TURNSTILE_TOKEN_REQUIRED', statusCode: 400 };
  }
  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    if (remoteIp && remoteIp !== 'unknown') form.set('remoteip', remoteIp);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    if (!data?.success) {
      return { ok: false, error: 'TURNSTILE_VERIFICATION_FAILED', statusCode: 403 };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'TURNSTILE_UNAVAILABLE', statusCode: 503 };
  }
}

export interface AdminAuthResult {
  authorized: boolean;
  statusCode: number;
  error?: string;
  actorId?: string;
  actorName?: string;
  actorRole?: 'SUPER_ADMIN' | 'MODERATOR' | 'API_KEY';
  scopes?: ScamerApiScope[];
}

export async function authenticateAdminRequest(
  request: Request,
  env: ScamerEnv,
  requiredScope?: ScamerApiScope
): Promise<AdminAuthResult> {
  // 1. Check X-Admin-Key (purpose-separated ADMIN_API_KEY, Fail-Closed)
  const adminKeyHeader = String(request.headers.get('x-admin-key') || '').trim();
  if (adminKeyHeader) {
    const expectedKey = String(env.ADMIN_API_KEY || '').trim();
    if (expectedKey.length < 16) {
      return { authorized: false, statusCode: 503, error: 'ADMIN_API_KEY_NOT_CONFIGURED' };
    }
    if (!timingSafeEqual(adminKeyHeader, expectedKey)) {
      return { authorized: false, statusCode: 401, error: 'INVALID_ADMIN_KEY' };
    }
    return {
      authorized: true,
      statusCode: 200,
      actorId: 'master_admin_key',
      actorName: 'Master Admin Key',
      actorRole: 'SUPER_ADMIN',
      scopes: ['ADMIN_FULL'],
    };
  }

  // 2. Check Authorization: Bearer <token or scm_live_...>
  const authHeader = String(request.headers.get('authorization') || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return { authorized: false, statusCode: 401, error: 'AUTH_REQUIRED' };
  }

  // 2a. API Key path (`scm_live_...`)
  if (bearer.startsWith('scm_live_')) {
    const keyRes = await verifyScamerApiKey(env.DB, bearer);
    if (!keyRes.valid || !keyRes.scopes) {
      return { authorized: false, statusCode: 401, error: 'INVALID_API_KEY' };
    }
    if (requiredScope && !hasScamerScope(keyRes.scopes, requiredScope)) {
      return { authorized: false, statusCode: 403, error: 'INSUFFICIENT_API_SCOPE' };
    }
    return {
      authorized: true,
      statusCode: 200,
      actorId: keyRes.keyId,
      actorName: `API:${keyRes.name}`,
      actorRole: 'API_KEY',
      scopes: keyRes.scopes,
    };
  }

  // 2b. JWT Admin Session path — verified against D1 scamer_admins.session_version
  let payload: AdminJwtPayload | null = null;
  try {
    payload = await verifyAdminJwt(env, bearer);
  } catch (err: any) {
    if (err instanceof ScamerConfigError) {
      return { authorized: false, statusCode: 503, error: err.code };
    }
    return { authorized: false, statusCode: 401, error: 'INVALID_TOKEN' };
  }
  if (!payload) {
    return { authorized: false, statusCode: 401, error: 'INVALID_OR_EXPIRED_TOKEN' };
  }

  const adminRow = await env.DB.prepare(
    `SELECT id, username, email, display_name, role, scopes_json, session_version, is_active
     FROM scamer_admins WHERE id = ?`
  )
    .bind(payload.sub)
    .first<{
      id: string;
      username: string;
      email: string;
      display_name: string;
      role: string;
      scopes_json: string;
      session_version: number;
      is_active: number;
    }>();

  if (!adminRow || Number(adminRow.is_active) !== 1 || Number(adminRow.session_version) !== Number(payload.sv)) {
    return { authorized: false, statusCode: 401, error: 'SESSION_REVOKED' };
  }

  const role: 'SUPER_ADMIN' | 'MODERATOR' = adminRow.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'MODERATOR';
  let scopes: ScamerApiScope[];
  if (role === 'SUPER_ADMIN') {
    scopes = ['ADMIN_FULL'];
  } else {
    let customScopes: ScamerApiScope[] = [];
    try {
      const parsed = JSON.parse(adminRow.scopes_json || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        customScopes = sanitizeScopes(parsed);
      }
    } catch {
      customScopes = [];
    }
    scopes = Array.from(new Set([...MODERATOR_DEFAULT_SCOPES, ...customScopes]));
  }

  if (requiredScope && !hasScamerScope(scopes, requiredScope)) {
    return { authorized: false, statusCode: 403, error: 'INSUFFICIENT_SCOPE' };
  }

  return {
    authorized: true,
    statusCode: 200,
    actorId: adminRow.id,
    actorName: adminRow.display_name || adminRow.username,
    actorRole: role,
    scopes,
  };
}

export function verifyCronSecret(request: Request, env: Partial<ScamerEnv>): { ok: boolean; statusCode: number; error?: string } {
  const expected = String(env.CRON_SECRET || '').trim();
  if (expected.length < 16) {
    return { ok: false, statusCode: 503, error: 'CRON_SECRET_NOT_CONFIGURED' };
  }
  const provided = String(request.headers.get('x-cron-secret') || '').trim();
  if (!provided || !timingSafeEqual(provided, expected)) {
    return { ok: false, statusCode: 401, error: 'INVALID_CRON_SECRET' };
  }
  return { ok: true, statusCode: 200 };
}
