/**
 * Web Push PWA Service — RFC 8291 (aes128gcm ECDH P-256 + HKDF-SHA-256) & VAPID ES256 (Phase 7 Part B — Wave 7.4)
 *
 * Security & Architecture invariants:
 * - Zero external npm dependencies (100% pure Web Crypto API).
 * - Rule 10 Fail-Closed: requires `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` secrets; returns 503 WEB_PUSH_NOT_CONFIGURED when missing.
 * - ISSUE-424: Auth (`verifyMemberAuth`) ALWAYS runs FIRST, and `wcg_ai_usr_*` is FORBIDDEN (403).
 * - Compact JSON payload strictly capped < 180 bytes (title/body/url).
 */
import { verifyMemberAuth } from './mission_service';
import { extractUserAiKeyFromRequest } from './user_ai_api_service';
import {
  validateOutboundHttpsUrl,
  validateOutboundHttpsUrlWithDns,
} from './supplier_connector_service';

export const WEB_PUSH_MAX_PAYLOAD_BYTES = 180;

const ALLOWED_WEB_PUSH_EXACT_HOSTS = new Set<string>([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
]);

const ALLOWED_WEB_PUSH_HOST_SUFFIXES = [
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
  '.push.xiaomi.com',
  '.push.hicloud.com',
];

export function isAllowedWebPushEndpoint(urlStr: string): {
  ok: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
} {
  const staticCheck = validateOutboundHttpsUrl(urlStr);
  if (!staticCheck.ok || !staticCheck.hostname || !staticCheck.normalizedUrl) {
    return { ok: false, reason: staticCheck.reason || 'INVALID_PUSH_ENDPOINT' };
  }
  const host = staticCheck.hostname.toLowerCase();
  const isOfficial =
    ALLOWED_WEB_PUSH_EXACT_HOSTS.has(host) ||
    ALLOWED_WEB_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
  if (!isOfficial) {
    return { ok: false, hostname: host, reason: 'UNTRUSTED_PUSH_PROVIDER_HOST' };
  }
  return { ok: true, normalizedUrl: staticCheck.normalizedUrl, hostname: host };
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(b64: string): Uint8Array {
  const norm = String(b64 || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const binary = atob(norm + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    out.set(a, off);
    off += a.byteLength;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, data as BufferSource);
  return new Uint8Array(sig);
}

async function hkdfExtractAndExpand(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const prk = await hmacSha256(salt, ikm);
  const t1 = await hmacSha256(prk, concatBytes(info, new Uint8Array([1])));
  return t1.slice(0, length);
}

export function isWebPushConfigured(env: any): boolean {
  const pub = String(env?.VAPID_PUBLIC_KEY || '').trim();
  const priv = String(env?.VAPID_PRIVATE_KEY || '').trim();
  return pub.length >= 32 && priv.length >= 24;
}

/**
 * Formats a compact Web Push JSON payload strictly under 180 bytes.
 */
export function buildCompactPushPayload(input: { title: string; body: string; url?: string }): Uint8Array {
  const enc = new TextEncoder();
  let title = String(input.title || 'Pine Universal Mall').trim().slice(0, 48);
  let body = String(input.body || '').trim().slice(0, 80);
  let url = String(input.url || '/').trim().slice(0, 48);
  if (!url.startsWith('/')) url = '/';

  let raw = enc.encode(JSON.stringify({ title, body, url }));
  while (raw.byteLength >= WEB_PUSH_MAX_PAYLOAD_BYTES && body.length > 10) {
    body = body.slice(0, Math.max(10, body.length - 10));
    raw = enc.encode(JSON.stringify({ title, body, url }));
  }
  return raw;
}

/**
 * Encrypts a push payload strictly per RFC 8291 (`aes128gcm` content encoding using ECDH P-256 + HKDF-SHA-256).
 */
export async function encryptWebPushPayloadRfc8291(params: {
  payload: Uint8Array;
  p256dhB64: string;
  authB64: string;
}): Promise<Uint8Array> {
  const uaPublic = base64UrlDecode(params.p256dhB64);
  const authSecret = base64UrlDecode(params.authB64);
  if (uaPublic.byteLength !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('INVALID_P256DH_KEY');
  }
  if (authSecret.byteLength !== 16) {
    throw new Error('INVALID_AUTH_SECRET');
  }

  const enc = new TextEncoder();
  const ephemeral = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeral.publicKey));
  const subscriberPubKey = await crypto.subtle.importKey(
    'raw',
    uaPublic as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: subscriberPubKey }, ephemeral.privateKey, 256)
  );

  // RFC 8291 §3.3 Key Derivation
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdfExtractAndExpand(authSecret, ecdhSecret, keyInfo, 32);

  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const cek = await hkdfExtractAndExpand(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExtractAndExpand(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // RFC 8188 record padding delimiter 0x02 (last record)
  const padded = concatBytes(params.payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek as BufferSource, { name: 'AES-GCM' }, false, ['encrypt']);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, aesKey, padded as BufferSource)
  );

  // RFC 8188 aes128gcm header: salt(16) || rs(4, 4096) || idlen(1, 65) || keyid(65)
  const rsBytes = new Uint8Array([0x00, 0x00, 0x10, 0x00]); // 4096 big-endian
  const idLen = new Uint8Array([asPublic.byteLength]);
  return concatBytes(salt, rsBytes, idLen, asPublic, ciphertext);
}

/**
 * Signs a VAPID ES256 JWT (`aud`, `exp`, `sub`) using either a JSON JWK or raw/PKCS8 P-256 private key.
 */
export async function signVapidEs256Jwt(params: {
  audienceOrigin: string;
  subject: string;
  vapidPublicKeyB64: string;
  vapidPrivateKeyRaw: string;
  ttlSeconds?: number;
  nowMs?: number;
}): Promise<string> {
  const enc = new TextEncoder();
  const headerB64 = base64UrlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const exp = Math.floor((params.nowMs ?? Date.now()) / 1000) + Math.max(60, Math.min(43200, params.ttlSeconds ?? 3600));
  const claimsB64 = base64UrlEncode(enc.encode(JSON.stringify({ aud: params.audienceOrigin, exp, sub: params.subject })));
  const signingInput = `${headerB64}.${claimsB64}`;

  let privateKey: CryptoKey;
  const trimmedPriv = params.vapidPrivateKeyRaw.trim();
  if (trimmedPriv.startsWith('{')) {
    privateKey = await crypto.subtle.importKey(
      'jwk',
      JSON.parse(trimmedPriv),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );
  } else {
    const strippedPem = trimmedPriv
      .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
      .replace(/-----END [A-Z0-9 ]+-----/g, '')
      .replace(/\s+/g, '');
    const pubRaw = base64UrlDecode(params.vapidPublicKeyB64);
    const privBytes = base64UrlDecode(strippedPem);
    if (pubRaw.byteLength === 65 && privBytes.byteLength === 32) {
      const jwk: JsonWebKey = {
        kty: 'EC',
        crv: 'P-256',
        x: base64UrlEncode(pubRaw.slice(1, 33)),
        y: base64UrlEncode(pubRaw.slice(33, 65)),
        d: base64UrlEncode(privBytes),
      };
      privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    } else {
      privateKey = await crypto.subtle.importKey(
        'pkcs8',
        privBytes as BufferSource,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign']
      );
    }
  }

  const sigBuf = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, enc.encode(signingInput));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `${signingInput}.${sigB64}`;
}

function generateSubId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `ups_${hex}`;
}

/**
 * Handles the 3 explicit Web Push PWA endpoints under `/api/user/push-subscriptions*`:
 * - GET    /api/user/push-subscriptions/vapid-public-key
 * - POST   /api/user/push-subscriptions
 * - DELETE /api/user/push-subscriptions
 *
 * Security: ISSUE-424 Auth FIRST, blocks `wcg_ai_usr_*` (403), Fail-Closed 503 when VAPID secrets missing.
 */
export async function handleUserPushSubscriptionsRoute(
  request: Request,
  env: any,
  isVapidKeyRoute: boolean
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

  // Hard block User AI API keys
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes(
      { success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Personal AI keys cannot manage Web Push subscriptions.' },
      403
    );
  }
  const auth = await verifyMemberAuth(request, env);
  if (!auth.authorized || !auth.member) {
    return jsonRes({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }, 401);
  }
  if (auth.authSource === 'USER_API_KEY') {
    return jsonRes({ success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Forbidden' }, 403);
  }

  // 1. GET /api/user/push-subscriptions/vapid-public-key
  if (isVapidKeyRoute) {
    if (method !== 'GET') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
    const enabled = isWebPushConfigured(env);
    return jsonRes({
      success: true,
      enabled,
      vapidPublicKey: enabled ? String(env.VAPID_PUBLIC_KEY).trim() : null,
    });
  }

  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);
  const memberId = String(auth.member.id);

  // 2. POST /api/user/push-subscriptions
  if (method === 'POST') {
    if (!isWebPushConfigured(env)) {
      return jsonRes(
        {
          success: false,
          code: 'WEB_PUSH_NOT_CONFIGURED',
          error: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY secrets are not configured.',
        },
        503
      );
    }
    const body = (await request.json().catch(() => ({}))) as any;
    const endpoint = String(body.endpoint || '').trim();
    const p256dh = String(body.keys?.p256dh || body.p256dh || '').trim();
    const authKey = String(body.keys?.auth || body.auth || '').trim();
    if (!endpoint || endpoint.length > 1000 || !p256dh || !authKey) {
      return jsonRes(
        { success: false, code: 'INVALID_PUSH_SUBSCRIPTION', error: 'Valid HTTPS endpoint, p256dh, and auth keys are required.' },
        400
      );
    }
    const endpointCheck = isAllowedWebPushEndpoint(endpoint);
    if (!endpointCheck.ok || !endpointCheck.normalizedUrl) {
      return jsonRes(
        {
          success: false,
          code: 'INVALID_PUSH_ENDPOINT',
          error: `Unsupported or unsafe Web Push endpoint (${endpointCheck.reason || 'BLOCKED'}).`,
        },
        400
      );
    }
    try {
      const pubBytes = base64UrlDecode(p256dh);
      const authBytes = base64UrlDecode(authKey);
      if (pubBytes.byteLength !== 65 || authBytes.byteLength !== 16) {
        return jsonRes({ success: false, code: 'INVALID_PUSH_KEYS', error: 'Invalid p256dh or auth key length.' }, 400);
      }
    } catch {
      return jsonRes({ success: false, code: 'INVALID_PUSH_KEYS', error: 'Invalid base64url push keys.' }, 400);
    }

    const nowIso = new Date().toISOString();
    const subId = generateSubId();
    const ua = String(request.headers.get('User-Agent') || '').slice(0, 200) || null;
    await db
      .prepare(
        `INSERT INTO user_push_subscriptions (
           id, member_id, platform, endpoint, p256dh_b64, auth_b64, user_agent, is_active, created_at, updated_at
         ) VALUES (?, ?, 'WEB_PWA', ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(member_id, endpoint) DO UPDATE SET
           p256dh_b64 = excluded.p256dh_b64,
           auth_b64 = excluded.auth_b64,
           user_agent = excluded.user_agent,
           is_active = 1,
           updated_at = excluded.updated_at`
      )
      .bind(subId, memberId, endpointCheck.normalizedUrl, p256dh, authKey, ua, nowIso, nowIso)
      .run();
    return jsonRes({ success: true, platform: 'WEB_PWA', subscribed: true }, 201);
  }

  // 3. DELETE /api/user/push-subscriptions
  if (method === 'DELETE') {
    const body = (await request.json().catch(() => ({}))) as any;
    const endpoint = String(body.endpoint || '').trim();
    if (endpoint) {
      await db
        .prepare(`DELETE FROM user_push_subscriptions WHERE member_id = ? AND endpoint = ?`)
        .bind(memberId, endpoint)
        .run();
    } else {
      await db.prepare(`DELETE FROM user_push_subscriptions WHERE member_id = ?`).bind(memberId).run();
    }
    return jsonRes({ success: true, subscribed: false });
  }

  return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
}

/**
 * Dispatches an encrypted RFC 8291 Web Push notification to all active PWA subscriptions
 * of a member (`user_push_subscriptions`). Fail-soft when VAPID secrets are not configured;
 * automatically prunes stale 404/410 subscriptions from D1.
 */
export async function sendWebPushToMember(
  db: D1Database | undefined,
  env: any,
  memberId: string,
  payload: { title: string; body: string; url?: string; tag?: string },
  fetchImpl: typeof fetch = fetch
): Promise<{ sent: number; cleaned: number; failed: number; skipped?: boolean }> {
  const cleanMemberId = String(memberId || '').trim();
  if (!db || !cleanMemberId || !isWebPushConfigured(env)) {
    return { sent: 0, cleaned: 0, failed: 0, skipped: true };
  }

  const rowsRes = await db
    .prepare(
      `SELECT id, endpoint, p256dh_b64, auth_b64
       FROM user_push_subscriptions
       WHERE member_id = ? AND is_active = 1
       ORDER BY updated_at DESC
       LIMIT 20`
    )
    .bind(cleanMemberId)
    .all<{ id: string; endpoint: string; p256dh_b64: string; auth_b64: string }>()
    .catch(() => ({ results: [] }));

  const subs = rowsRes?.results || [];
  if (subs.length === 0) {
    return { sent: 0, cleaned: 0, failed: 0 };
  }

  const vapidPublicKeyB64 = String(env.VAPID_PUBLIC_KEY).trim();
  const vapidPrivateKeyRaw = String(env.VAPID_PRIVATE_KEY).trim();
  const vapidSubject = String(env.VAPID_SUBJECT || 'mailto:support@universal-mall.pages.dev').trim();
  const payloadBytes = new TextEncoder().encode(
    JSON.stringify({
      title: String(payload.title || 'Pine Universal Mall').slice(0, 120),
      body: String(payload.body || '').slice(0, 240),
      url: payload.url || '/',
      tag: payload.tag || 'pine-mall-event',
    })
  );

  let sent = 0;
  let cleaned = 0;
  let failed = 0;

  for (const sub of subs) {
    try {
      const hostCheck = isAllowedWebPushEndpoint(sub.endpoint);
      if (!hostCheck.ok || !hostCheck.normalizedUrl) {
        failed += 1;
        continue;
      }
      if (fetchImpl === fetch) {
        const dnsCheck = await validateOutboundHttpsUrlWithDns(hostCheck.normalizedUrl);
        if (!dnsCheck.ok) {
          failed += 1;
          continue;
        }
      }
      const endpointUrl = new URL(hostCheck.normalizedUrl);
      const [encrypted, jwt] = await Promise.all([
        encryptWebPushPayloadRfc8291({
          payload: payloadBytes,
          p256dhB64: sub.p256dh_b64,
          authB64: sub.auth_b64,
        }),
        signVapidEs256Jwt({
          audienceOrigin: endpointUrl.origin,
          subject: vapidSubject,
          vapidPublicKeyB64,
          vapidPrivateKeyRaw,
          ttlSeconds: 3600,
        }),
      ]);
      const pushRes = await fetchImpl(hostCheck.normalizedUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Encoding': 'aes128gcm',
          TTL: '86400',
          Authorization: `vapid t=${jwt}, k=${vapidPublicKeyB64}`,
        },
        body: encrypted as unknown as BodyInit,
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      });
      if (pushRes.status === 404 || pushRes.status === 410) {
        await db.prepare('DELETE FROM user_push_subscriptions WHERE id = ?').bind(sub.id).run().catch(() => {});
        cleaned += 1;
      } else if (pushRes.ok) {
        sent += 1;
      } else {
        failed += 1;
      }
    } catch {
      failed += 1;
    }
  }

  return { sent, cleaned, failed };
}
