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

export async function registerPasskeyFlow(
  token: string,
  label?: string
): Promise<{ success: boolean; passkey?: any; error?: string }> {
  if (!isWebAuthnSupported()) {
    return { success: false, error: 'WebAuthn not supported' };
  }
  const optRes = await fetch('/api/auth/passkey/register/options', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({}),
  });
  const optData = await optRes.json().catch(() => ({}));
  if (!optRes.ok || !optData.success || !optData.options?.challenge) {
    return { success: false, error: optData.error || 'Cannot get registration options' };
  }

  const opts = optData.options;
  const cred = (await navigator.credentials.create({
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
        residentKey: 'preferred',
        userVerification: 'preferred',
      },
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    return { success: false, error: 'Registration cancelled' };
  }

  const response = cred.response as AuthenticatorAttestationResponse;
  const spkiBuf = typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const authDataBuf =
    typeof response.getAuthenticatorData === 'function' ? response.getAuthenticatorData() : null;
  const alg =
    typeof response.getPublicKeyAlgorithm === 'function' ? response.getPublicKeyAlgorithm() : -7;
  const transports = typeof response.getTransports === 'function' ? response.getTransports() : [];

  if (!spkiBuf || !authDataBuf) {
    return { success: false, error: 'Browser did not expose SPKI public key or authenticatorData' };
  }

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
    return { success: false, error: verifyData.error || 'Verification failed' };
  }
  return { success: true, passkey: verifyData.passkey };
}

export async function loginWithPasskeyFlow(
  identifier?: string
): Promise<{ success: boolean; token?: string; member?: any; error?: string }> {
  if (!isWebAuthnSupported()) {
    return { success: false, error: 'WebAuthn not supported' };
  }
  const cleanId = String(identifier || '').trim();
  const optRes = await fetch('/api/auth/passkey/login/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cleanId ? { email: cleanId, username: cleanId } : {}),
  });
  const optData = await optRes.json().catch(() => ({}));
  if (!optRes.ok || !optData.success || !optData.options?.challenge) {
    return { success: false, error: optData.error || 'Cannot start Passkey login' };
  }

  const opts = optData.options;
  const allowCredentials = Array.isArray(opts.allowCredentials)
    ? opts.allowCredentials.map((c: any) => ({
        type: 'public-key' as const,
        id: base64UrlToBytes(String(c.id)) as BufferSource,
        transports: Array.isArray(c.transports) ? c.transports : undefined,
      }))
    : undefined;

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToBytes(opts.challenge) as BufferSource,
      rpId: opts.rpId,
      timeout: Number(opts.timeout || 60000),
      userVerification: opts.userVerification || 'preferred',
      allowCredentials: allowCredentials && allowCredentials.length > 0 ? allowCredentials : undefined,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    return { success: false, error: 'Passkey sign-in cancelled' };
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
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
    return { success: false, error: verifyData.error || 'Passkey verification failed' };
  }
  return { success: true, token: verifyData.token, member: verifyData.member };
}
