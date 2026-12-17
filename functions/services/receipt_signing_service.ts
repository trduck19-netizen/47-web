/**
 * Order Delivery Receipt Signing Service (Wave 4.2 — ECDSA P-256 / SHA-256)
 *
 * Uses pure Web Crypto API (0 external dependencies, compatible with Cloudflare Workers & Node 24).
 * Uses a dedicated RECEIPT_SIGNING_PRIVATE_KEY secret isolated from JWT_SECRET and MARKETPLACE_CODE_KEY.
 * Public verification keys are exposed via GET /.well-known/mall-receipt-pubkey.json.
 */

export type ReceiptLivenessStatus =
  | 'NOT_CONFIGURED'
  | 'VERIFIED_ALIVE'
  | 'UNVERIFIED_TIMEOUT'
  | 'EXHAUSTED_QUARANTINED';

export interface ReceiptSigningEnv {
  RECEIPT_SIGNING_PRIVATE_KEY?: string;
  RECEIPT_SIGNING_KEY_ID?: string;
  SITE_URL?: string;
}

export interface OrderReceiptPayload {
  version: '1';
  kid: string;
  order_id: string;
  order_code: string;
  seller_id: string;
  product_id: string | null;
  code_id: string | null;
  code_sha256: string | null;
  payment_method: string;
  payment_channel: string;
  gateway_trans_id: string;
  liveness_status: ReceiptLivenessStatus;
  issued_at: string;
}

export interface SignedOrderReceipt {
  alg: 'ES256';
  kid: string;
  payload: OrderReceiptPayload;
  signature: string; // base64url IEEE P1363 (r||s, 64 bytes)
}

export interface PublicReceiptJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  alg: 'ES256';
  use: 'sig';
  kid: string;
}

export interface ReceiptPubKeyDocument {
  issuer: string;
  algorithm: 'ES256';
  configured: boolean;
  keys: PublicReceiptJwk[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pemOrBase64ToBytes(raw: string): Uint8Array<ArrayBuffer> {
  const cleaned = raw
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, '')
    .replace(/-----END [A-Z0-9 ]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function canonicalizeReceiptPayload(payload: OrderReceiptPayload): string {
  const ordered: Record<string, unknown> = {
    code_id: payload.code_id,
    code_sha256: payload.code_sha256,
    gateway_trans_id: payload.gateway_trans_id,
    issued_at: payload.issued_at,
    kid: payload.kid,
    liveness_status: payload.liveness_status,
    order_code: payload.order_code,
    order_id: payload.order_id,
    payment_channel: payload.payment_channel,
    payment_method: payload.payment_method,
    product_id: payload.product_id,
    seller_id: payload.seller_id,
    version: payload.version,
  };
  return JSON.stringify(ordered);
}

export async function sha256HexString(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

async function importReceiptPrivateKey(rawPrivateKey: string): Promise<{
  privateKey: CryptoKey;
  publicJwkBase: { x: string; y: string } | null;
}> {
  const trimmed = rawPrivateKey.trim();
  if (!trimmed) {
    throw new Error('RECEIPT_SIGNING_PRIVATE_KEY is empty');
  }

  if (trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed) as JsonWebKey;
    if (parsed.kty !== 'EC' || parsed.crv !== 'P-256' || !parsed.d || !parsed.x || !parsed.y) {
      throw new Error('Invalid ECDSA P-256 private JWK');
    }
    const privateKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: parsed.x,
        y: parsed.y,
        d: parsed.d,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );
    return {
      privateKey,
      publicJwkBase: { x: String(parsed.x), y: String(parsed.y) },
    };
  }

  const pkcs8Bytes = pemOrBase64ToBytes(trimmed);
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8Bytes,
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign']
  );
  let publicJwkBase: { x: string; y: string } | null = null;
  try {
    const exported = (await crypto.subtle.exportKey('jwk', privateKey)) as JsonWebKey;
    if (exported.x && exported.y) {
      publicJwkBase = { x: String(exported.x), y: String(exported.y) };
    }
  } catch {
    publicJwkBase = null;
  }
  return { privateKey, publicJwkBase };
}

export async function generateEcdsaP256KeyPairJwk(kid = 'mall-receipt-v1'): Promise<{
  privateJwk: JsonWebKey;
  publicJwk: PublicReceiptJwk;
}> {
  const keyPair = (await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;
  const privateJwk = (await crypto.subtle.exportKey('jwk', keyPair.privateKey)) as JsonWebKey;
  const exportedPub = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey;
  return {
    privateJwk: {
      kty: 'EC',
      crv: 'P-256',
      x: privateJwk.x,
      y: privateJwk.y,
      d: privateJwk.d,
    },
    publicJwk: {
      kty: 'EC',
      crv: 'P-256',
      x: String(exportedPub.x || ''),
      y: String(exportedPub.y || ''),
      alg: 'ES256',
      use: 'sig',
      kid,
    },
  };
}

export async function signOrderReceiptEcdsaP256(
  input: Omit<OrderReceiptPayload, 'version' | 'kid' | 'issued_at'> & { issued_at?: string },
  env?: ReceiptSigningEnv | null
): Promise<SignedOrderReceipt | null> {
  const rawKey = String(env?.RECEIPT_SIGNING_PRIVATE_KEY || '').trim();
  if (!rawKey) return null;

  const kid = String(env?.RECEIPT_SIGNING_KEY_ID || 'mall-receipt-v1').trim() || 'mall-receipt-v1';
  const payload: OrderReceiptPayload = {
    version: '1',
    kid,
    order_id: input.order_id,
    order_code: input.order_code,
    seller_id: input.seller_id,
    product_id: input.product_id,
    code_id: input.code_id,
    code_sha256: input.code_sha256,
    payment_method: input.payment_method,
    payment_channel: input.payment_channel,
    gateway_trans_id: input.gateway_trans_id,
    liveness_status: input.liveness_status,
    issued_at: input.issued_at || new Date().toISOString(),
  };

  const { privateKey } = await importReceiptPrivateKey(rawKey);
  const canonical = canonicalizeReceiptPayload(payload);
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(canonical)
  );
  return {
    alg: 'ES256',
    kid,
    payload,
    signature: bytesToBase64Url(new Uint8Array(sigBuf)),
  };
}

export async function verifyOrderReceiptEcdsaP256(
  receipt: SignedOrderReceipt,
  publicJwk: PublicReceiptJwk
): Promise<boolean> {
  if (!receipt || receipt.alg !== 'ES256' || !receipt.payload || !receipt.signature) {
    return false;
  }
  if (!publicJwk || publicJwk.kty !== 'EC' || publicJwk.crv !== 'P-256' || !publicJwk.x || !publicJwk.y) {
    return false;
  }
  try {
    const pubKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: publicJwk.x,
        y: publicJwk.y,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const canonical = canonicalizeReceiptPayload(receipt.payload);
    const sigBytes = base64UrlToBytes(receipt.signature);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      sigBytes,
      new TextEncoder().encode(canonical)
    );
  } catch {
    return false;
  }
}

export async function getReceiptPublicKeyJwkDocument(
  origin: string,
  env?: ReceiptSigningEnv | null
): Promise<ReceiptPubKeyDocument> {
  const issuer = String(env?.SITE_URL || origin || 'https://universal-mall-shop.pages.dev').replace(/\/+$/, '');
  const rawKey = String(env?.RECEIPT_SIGNING_PRIVATE_KEY || '').trim();
  if (!rawKey) {
    return {
      issuer,
      algorithm: 'ES256',
      configured: false,
      keys: [],
    };
  }
  const kid = String(env?.RECEIPT_SIGNING_KEY_ID || 'mall-receipt-v1').trim() || 'mall-receipt-v1';
  try {
    const { publicJwkBase } = await importReceiptPrivateKey(rawKey);
    if (!publicJwkBase) {
      return { issuer, algorithm: 'ES256', configured: false, keys: [] };
    }
    return {
      issuer,
      algorithm: 'ES256',
      configured: true,
      keys: [
        {
          kty: 'EC',
          crv: 'P-256',
          x: publicJwkBase.x,
          y: publicJwkBase.y,
          alg: 'ES256',
          use: 'sig',
          kid,
        },
      ],
    };
  } catch {
    return {
      issuer,
      algorithm: 'ES256',
      configured: false,
      keys: [],
    };
  }
}
