function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get)
  );
}

export type PasskeyErrorCode =
  | 'UNSUPPORTED'
  | 'CANCELLED_OR_NOT_FOUND'
  | 'INVALID_STATE'
  | 'SECURITY_ERROR'
  | 'NOT_FOUND_ON_SERVER'
  | 'ADMIN_FORBIDDEN'
  | 'VERIFICATION_FAILED'
  | 'NETWORK_ERROR';

function classifyWebAuthnError(err: unknown): PasskeyErrorCode {
  const name = String((err as { name?: string } | null)?.name || '');
  if (name === 'NotAllowedError' || name === 'AbortError') return 'CANCELLED_OR_NOT_FOUND';
  if (name === 'InvalidStateError') return 'INVALID_STATE';
  if (name === 'SecurityError') return 'SECURITY_ERROR';
  if (name === 'NotSupportedError') return 'UNSUPPORTED';
  return 'VERIFICATION_FAILED';
}

function mapServerPasskeyCode(code: unknown, status?: number): PasskeyErrorCode {
  const clean = String(code || '').trim().toUpperCase();
  if (clean === 'PASSKEY_ADMIN_LOGIN_FORBIDDEN') return 'ADMIN_FORBIDDEN';
  if (clean === 'PASSKEY_NOT_FOUND' || status === 404) return 'NOT_FOUND_ON_SERVER';
  if (clean === 'CREDENTIAL_ALREADY_REGISTERED') return 'INVALID_STATE';
  return 'VERIFICATION_FAILED';
}

async function signalUnknownPasskeyIfSupported(
  rpId: string | undefined,
  credentialId: string | undefined
): Promise<void> {
  if (!rpId || !credentialId || typeof window === 'undefined') return;
  const pkc = window.PublicKeyCredential as unknown as {
    signalUnknownCredential?: (opts: { rpId: string; credentialId: string }) => Promise<void>;
  };
  if (typeof pkc?.signalUnknownCredential !== 'function') return;
  try {
    await pkc.signalUnknownCredential({ rpId, credentialId });
  } catch {
    // Progressive WebAuthn Signal API sync — never interrupt fallback error handling
  }
}

export async function registerPasskeyFlow(
  token: string,
  label?: string
): Promise<{ success: boolean; passkey?: any; error?: string; errorCode?: PasskeyErrorCode }> {
  if (!isWebAuthnSupported()) {
    return { success: false, errorCode: 'UNSUPPORTED', error: 'WebAuthn not supported' };
  }
  let optRes: Response;
  try {
    optRes = await fetch('/api/auth/passkey/register/options', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });
  } catch {
    return { success: false, errorCode: 'NETWORK_ERROR', error: 'Cannot reach Passkey service' };
  }
  const optData = await optRes.json().catch(() => ({}));
  if (!optRes.ok || !optData.success || !optData.options?.challenge) {
    return {
      success: false,
      errorCode: mapServerPasskeyCode(optData.code, optRes.status),
      error: optData.error || 'Cannot get registration options',
    };
  }

  const opts = optData.options;
  const serverRpId = typeof opts.rp?.id === 'string' && opts.rp.id ? opts.rp.id : undefined;
  let cred: PublicKeyCredential | null = null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge: base64UrlToBytes(opts.challenge) as BufferSource,
        rp: opts.rp,
        user: {
          id: new TextEncoder().encode(String(opts.user?.id || 'member')),
          name: String(opts.user?.name || 'member'),
          displayName: String(opts.user?.displayName || 'Member'),
        },
        pubKeyCredParams: opts.pubKeyCredParams || [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        timeout: Number(opts.timeout || 60000),
        excludeCredentials: Array.isArray(opts.excludeCredentials)
          ? opts.excludeCredentials.map((c: any) => ({
              type: 'public-key' as const,
              id: base64UrlToBytes(String(c.id)) as BufferSource,
            }))
          : [],
        authenticatorSelection: opts.authenticatorSelection || {
          residentKey: 'required',
          requireResidentKey: true,
          userVerification: 'preferred',
        },
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    return {
      success: false,
      errorCode: classifyWebAuthnError(err),
      error: (err as Error)?.message || 'Passkey registration cancelled',
    };
  }

  if (!cred) {
    return { success: false, errorCode: 'CANCELLED_OR_NOT_FOUND', error: 'Registration cancelled' };
  }

  const response = cred.response as AuthenticatorAttestationResponse;
  const spkiBuf = typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const authDataBuf =
    typeof response.getAuthenticatorData === 'function' ? response.getAuthenticatorData() : null;
  const alg =
    typeof response.getPublicKeyAlgorithm === 'function' ? response.getPublicKeyAlgorithm() : -7;
  const transports = typeof response.getTransports === 'function' ? response.getTransports() : [];

  if (!spkiBuf || !authDataBuf) {
    await signalUnknownPasskeyIfSupported(serverRpId, cred.id);
    return {
      success: false,
      errorCode: 'UNSUPPORTED',
      error: 'Browser did not expose SPKI public key or authenticatorData',
    };
  }

  try {
    const verifyRes = await fetch('/api/auth/passkey/register/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        credential_id: cred.id,
        public_key_spki_b64: bytesToBase64Url(new Uint8Array(spkiBuf)),
        alg,
        clientDataJSON: bytesToBase64Url(new Uint8Array(response.clientDataJSON)),
        authenticatorData: bytesToBase64Url(new Uint8Array(authDataBuf)),
        transports,
        label: (label || 'Passkey').trim().slice(0, 60) || 'Passkey',
      }),
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyData.success) {
      await signalUnknownPasskeyIfSupported(serverRpId, cred.id);
      return {
        success: false,
        errorCode: mapServerPasskeyCode(verifyData.code, verifyRes.status),
        error: verifyData.error || 'Verification failed',
      };
    }
    return { success: true, passkey: verifyData.passkey };
  } catch {
    await signalUnknownPasskeyIfSupported(serverRpId, cred.id);
    return { success: false, errorCode: 'NETWORK_ERROR', error: 'Verification request failed' };
  }
}

export async function loginWithPasskeyFlow(
  identifier?: string
): Promise<{ success: boolean; token?: string; member?: any; error?: string; errorCode?: PasskeyErrorCode }> {
  if (!isWebAuthnSupported()) {
    return { success: false, errorCode: 'UNSUPPORTED', error: 'WebAuthn not supported' };
  }
  const cleanId = String(identifier || '').trim();
  let optRes: Response;
  try {
    optRes = await fetch('/api/auth/passkey/login/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cleanId ? { email: cleanId, username: cleanId } : {}),
    });
  } catch {
    return { success: false, errorCode: 'NETWORK_ERROR', error: 'Cannot reach Passkey service' };
  }
  const optData = await optRes.json().catch(() => ({}));
  if (!optRes.ok || !optData.success || !optData.options?.challenge) {
    return {
      success: false,
      errorCode: mapServerPasskeyCode(optData.code, optRes.status),
      error: optData.error || 'Cannot start Passkey login',
    };
  }

  const opts = optData.options;
  const serverRpId = typeof opts.rpId === 'string' && opts.rpId ? opts.rpId : undefined;
  const allowCredentials = Array.isArray(opts.allowCredentials)
    ? opts.allowCredentials.map((c: any) => ({
        type: 'public-key' as const,
        id: base64UrlToBytes(String(c.id)) as BufferSource,
        transports: Array.isArray(c.transports) ? c.transports : undefined,
      }))
    : undefined;

  let assertion: PublicKeyCredential | null = null;
  try {
    assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBytes(opts.challenge) as BufferSource,
        rpId: opts.rpId,
        timeout: Number(opts.timeout || 60000),
        userVerification: opts.userVerification || 'preferred',
        allowCredentials: allowCredentials && allowCredentials.length > 0 ? allowCredentials : undefined,
      },
    })) as PublicKeyCredential | null;
  } catch (err) {
    return {
      success: false,
      errorCode: classifyWebAuthnError(err),
      error: (err as Error)?.message || 'Passkey sign-in cancelled',
    };
  }

  if (!assertion) {
    return { success: false, errorCode: 'CANCELLED_OR_NOT_FOUND', error: 'Passkey sign-in cancelled' };
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  try {
    const verifyRes = await fetch('/api/auth/passkey/login/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        credential_id: assertion.id,
        clientDataJSON: bytesToBase64Url(new Uint8Array(response.clientDataJSON)),
        authenticatorData: bytesToBase64Url(new Uint8Array(response.authenticatorData)),
        signature: bytesToBase64Url(new Uint8Array(response.signature)),
      }),
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyData.success || !verifyData.token) {
      const errorCode = mapServerPasskeyCode(verifyData.code, verifyRes.status);
      if (verifyRes.status === 404 || errorCode === 'NOT_FOUND_ON_SERVER') {
        await signalUnknownPasskeyIfSupported(serverRpId, assertion.id);
      }
      return {
        success: false,
        errorCode,
        error: verifyData.error || 'Passkey verification failed',
      };
    }
    return { success: true, token: verifyData.token, member: verifyData.member };
  } catch {
    return { success: false, errorCode: 'NETWORK_ERROR', error: 'Passkey verification request failed' };
  }
}
