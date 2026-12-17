/**
 * WebAuthn Passkeys Service (Phase 3 Wave 3.2)
 * - 100% pure Web Crypto API (0 external dependencies)
 * - Supports ES256 (ECDSA P-256, alg -7) and RS256 (RSASSA-PKCS1-v1_5 SHA-256, alg -257)
 * - Single-use CAS challenge replay protection in webauthn_challenges table
 * - Strictly prohibits passwordless Passkey login for ADMIN / SUPER_ADMIN / OWNER_MASTER roles
 */

export const BLOCKED_PASSKEY_ADMIN_ROLES = new Set(['ADMIN', 'SUPER_ADMIN', 'OWNER_MASTER']);

export interface MemberPasskeyRow {
  id: string;
  member_id: string;
  credential_id: string;
  public_key_spki_b64: string;
  alg: number;
  sign_count: number;
  transports_json: string;
  label: string;
  last_used_at: string | null;
  created_at: string;
}

export function isAdminRoleBlockedForPasskey(role: unknown): boolean {
  return BLOCKED_PASSKEY_ADMIN_ROLES.has(String(role || '').trim().toUpperCase());
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(raw: string): Uint8Array {
  const normalized = String(raw || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function randomBase64Url(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

/**
 * Convert ASN.1 DER ECDSA signature (used by WebAuthn authenticators) to IEEE P1363 raw (r||s 64 bytes)
 * required by Web Crypto subtle.verify for P-256. Passes through if already 64 bytes.
 */
export function normalizeEcdsaP256Signature(sigBytes: Uint8Array): Uint8Array | null {
  if (sigBytes.length === 64) return sigBytes;
  if (sigBytes.length < 8 || sigBytes[0] !== 0x30) return null;
  let offset = 2;
  if (sigBytes[1] & 0x80) {
    const lenBytes = sigBytes[1] & 0x7f;
    offset = 2 + lenBytes;
  }
  if (offset >= sigBytes.length || sigBytes[offset] !== 0x02) return null;
  const rLen = sigBytes[offset + 1];
  const rStart = offset + 2;
  const rEnd = rStart + rLen;
  if (rEnd + 2 > sigBytes.length || sigBytes[rEnd] !== 0x02) return null;
  const sLen = sigBytes[rEnd + 1];
  const sStart = rEnd + 2;
  const sEnd = sStart + sLen;
  if (sEnd > sigBytes.length) return null;

  const rSlice = sigBytes.slice(rStart, rEnd);
  const sSlice = sigBytes.slice(sStart, sEnd);
  const out = new Uint8Array(64);
  const rTrim = rSlice.length > 32 ? rSlice.slice(rSlice.length - 32) : rSlice;
  const sTrim = sSlice.length > 32 ? sSlice.slice(sSlice.length - 32) : sSlice;
  if (rTrim.length > 32 || sTrim.length > 32) return null;
  out.set(rTrim, 32 - rTrim.length);
  out.set(sTrim, 64 - sTrim.length);
  return out;
}

export async function importWebAuthnSpkiPublicKey(spkiB64: string, alg: number): Promise<CryptoKey> {
  const der = base64UrlDecode(spkiB64);
  if (alg === -7) {
    return crypto.subtle.importKey(
      'spki',
      der.buffer as ArrayBuffer,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
  }
  if (alg === -257) {
    return crypto.subtle.importKey(
      'spki',
      der.buffer as ArrayBuffer,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
  }
  throw new Error(`UNSUPPORTED_WEBAUTHN_ALG:${alg}`);
}

export async function issueWebAuthnChallenge(params: {
  db: D1Database;
  flow: 'register' | 'login';
  rpId: string;
  memberId?: string | null;
  ttlSeconds?: number;
}): Promise<{ id: string; challenge: string; expiresAt: string }> {
  const id = `wch_${Date.now()}_${randomBase64Url(6)}`;
  const challenge = randomBase64Url(32);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + (params.ttlSeconds ?? 300) * 1000).toISOString();
  await params.db
    .prepare(
      `INSERT INTO webauthn_challenges (id, challenge, member_id, flow, rp_id, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(id, challenge, params.memberId || null, params.flow, params.rpId, expiresAt, nowIso)
    .run();
  return { id, challenge, expiresAt };
}

export async function consumeWebAuthnChallengeAtomic(params: {
  db: D1Database;
  challenge: string;
  flow: 'register' | 'login';
  memberId?: string | null;
}): Promise<{ ok: boolean; rpId?: string; memberId?: string | null }> {
  const nowIso = new Date().toISOString();
  const row = await params.db
    .prepare(
      `SELECT id, member_id, rp_id FROM webauthn_challenges
       WHERE challenge = ? AND flow = ? AND used_at IS NULL AND expires_at > ?
       LIMIT 1`
    )
    .bind(params.challenge, params.flow, nowIso)
    .first<{ id: string; member_id: string | null; rp_id: string }>();
  if (!row) return { ok: false };
  if (params.memberId && row.member_id && String(row.member_id) !== String(params.memberId)) {
    return { ok: false };
  }
  const res: any = await params.db
    .prepare(
      `UPDATE webauthn_challenges SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?`
    )
    .bind(nowIso, row.id, nowIso)
    .run();
  const changes = Number(res?.meta?.changes ?? res?.changes ?? 0);
  if (changes !== 1) return { ok: false };
  return { ok: true, rpId: row.rp_id, memberId: row.member_id };
}

export async function verifyWebAuthnClientData(params: {
  clientDataJsonB64: string;
  expectedType: 'webauthn.create' | 'webauthn.get';
  expectedOrigin: string;
}): Promise<{ ok: boolean; challenge?: string; clientDataBytes?: Uint8Array; error?: string }> {
  try {
    const clientDataBytes = base64UrlDecode(params.clientDataJsonB64);
    const parsed = JSON.parse(new TextDecoder().decode(clientDataBytes));
    if (parsed?.type !== params.expectedType) {
      return { ok: false, error: 'CLIENT_DATA_TYPE_MISMATCH' };
    }
    if (String(parsed?.origin || '').trim() !== params.expectedOrigin) {
      return { ok: false, error: 'CLIENT_DATA_ORIGIN_MISMATCH' };
    }
    const challenge = String(parsed?.challenge || '').trim();
    if (!challenge || challenge.length < 16) {
      return { ok: false, error: 'CLIENT_DATA_CHALLENGE_MISSING' };
    }
    return { ok: true, challenge, clientDataBytes };
  } catch {
    return { ok: false, error: 'INVALID_CLIENT_DATA_JSON' };
  }
}

export async function verifyWebAuthnAssertionSignature(params: {
  authenticatorDataB64: string;
  clientDataBytes: Uint8Array;
  signatureB64: string;
  publicKeySpkiB64: string;
  alg: number;
  expectedRpId: string;
  previousSignCount: number;
}): Promise<{ ok: boolean; newSignCount?: number; error?: string }> {
  try {
    const authData = base64UrlDecode(params.authenticatorDataB64);
    if (authData.length < 37) return { ok: false, error: 'INVALID_AUTH_DATA' };

    const rpIdHashExpected = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(params.expectedRpId))
    );
    let rpDiff = 0;
    for (let i = 0; i < 32; i++) rpDiff |= authData[i] ^ rpIdHashExpected[i];
    if (rpDiff !== 0) return { ok: false, error: 'RP_ID_HASH_MISMATCH' };

    const flags = authData[32];
    if ((flags & 0x01) === 0) return { ok: false, error: 'USER_PRESENCE_REQUIRED' };

    const newSignCount =
      ((authData[33] << 24) | (authData[34] << 16) | (authData[35] << 8) | authData[36]) >>> 0;
    if (params.previousSignCount > 0 && newSignCount <= params.previousSignCount) {
      return { ok: false, error: 'PASSKEY_SIGN_COUNT_CLONE_SUSPECTED' };
    }

    const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', params.clientDataBytes.buffer as ArrayBuffer));
    const signedData = new Uint8Array(authData.length + clientDataHash.length);
    signedData.set(authData, 0);
    signedData.set(clientDataHash, authData.length);

    const cryptoKey = await importWebAuthnSpkiPublicKey(params.publicKeySpkiB64, params.alg);
    const rawSig = base64UrlDecode(params.signatureB64);

    let verified = false;
    if (params.alg === -7) {
      const p1363Sig = normalizeEcdsaP256Signature(rawSig);
      if (!p1363Sig) return { ok: false, error: 'INVALID_ECDSA_SIGNATURE_FORMAT' };
      verified = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        cryptoKey,
        p1363Sig.buffer as ArrayBuffer,
        signedData.buffer as ArrayBuffer
      );
    } else if (params.alg === -257) {
      verified = await crypto.subtle.verify(
        { name: 'RSASSA-PKCS1-v1_5' },
        cryptoKey,
        rawSig.buffer as ArrayBuffer,
        signedData.buffer as ArrayBuffer
      );
    } else {
      return { ok: false, error: 'UNSUPPORTED_ALG' };
    }

    if (!verified) return { ok: false, error: 'INVALID_PASSKEY_SIGNATURE' };
    return { ok: true, newSignCount };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || 'WEBAUTHN_VERIFY_ERROR') };
  }
}

/**
 * Verifies WebAuthn registration `authenticatorData`:
 * requires >= 55 bytes (37 header + 16 AAGUID + 2 credentialIdLength + credentialId),
 * constant-time SHA-256(expectedRpId) match on bytes[0..31], User Present (UP = 0x01),
 * Attested Credential Data (AT = 0x40), and verifies extracted credentialId against expectedCredentialId.
 */
export async function verifyWebAuthnRegistrationAuthenticatorData(params: {
  authenticatorDataB64: string;
  expectedRpId: string;
  expectedCredentialId?: string;
}): Promise<{ ok: boolean; signCount?: number; attestedCredentialId?: string; error?: string }> {
  try {
    const raw = String(params.authenticatorDataB64 || '').trim();
    if (!raw) return { ok: false, error: 'MISSING_AUTHENTICATOR_DATA' };
    const authData = base64UrlDecode(raw);
    if (authData.length < 37) return { ok: false, error: 'INVALID_AUTHENTICATOR_DATA' };

    const rpIdHashExpected = new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(params.expectedRpId))
    );
    let rpDiff = 0;
    for (let i = 0; i < 32; i++) rpDiff |= authData[i] ^ rpIdHashExpected[i];
    if (rpDiff !== 0) return { ok: false, error: 'RP_ID_HASH_MISMATCH' };

    const flags = authData[32];
    if ((flags & 0x01) === 0) return { ok: false, error: 'USER_PRESENCE_REQUIRED' };
    if ((flags & 0x40) === 0) return { ok: false, error: 'ATTESTED_CREDENTIAL_DATA_REQUIRED' };

    const signCount =
      ((authData[33] << 24) | (authData[34] << 16) | (authData[35] << 8) | authData[36]) >>> 0;

    // WebAuthn Level 2 §6.5.1: attestedCredentialData = 16-byte AAGUID (37..52) + 2-byte big-endian length (53..54) + credId
    if (authData.length < 55) {
      return { ok: false, error: 'ATTESTED_CREDENTIAL_DATA_TRUNCATED' };
    }
    const credIdLen = (authData[53] << 8) | authData[54];
    if (credIdLen <= 0 || authData.length < 55 + credIdLen) {
      return { ok: false, error: 'ATTESTED_CREDENTIAL_ID_INVALID' };
    }
    const credIdBytes = authData.slice(55, 55 + credIdLen);
    const attestedCredentialId = base64UrlEncode(credIdBytes);

    if (params.expectedCredentialId) {
      const expectedClean = String(params.expectedCredentialId).trim();
      const rawUtf8Match = (() => {
        try {
          return new TextDecoder().decode(credIdBytes) === expectedClean;
        } catch {
          return false;
        }
      })();
      if (attestedCredentialId !== expectedClean && !rawUtf8Match) {
        return { ok: false, error: 'CREDENTIAL_ID_MISMATCH' };
      }
    }

    return { ok: true, signCount, attestedCredentialId };
  } catch {
    return { ok: false, error: 'INVALID_AUTHENTICATOR_DATA' };
  }
}
