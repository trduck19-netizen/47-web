/**
 * Seller Direct Alipay Gateway Service (ALIPAY_DIRECT)
 * - Hỗ trợ 3 chế độ chính thức: STRIPE_ALIPAY | ANTOM | ALIPAY_CN
 * - Zero Platform Custody: tiền vào thẳng tài khoản Stripe / Antom / Alipay Merchant của Shop
 * - 100% Web Crypto API thuần (HMAC-SHA256 + anti-replay <= 300s, RSASSA-PKCS1-v1_5 SHA-256 PKCS#8/SPKI)
 * - Hardcoded Official Host Allowlist + redirect: 'manual' + AbortSignal.timeout(15000)
 * - Fail-Closed AES-256-GCM (enc_gw_v1) bằng MARKETPLACE_CODE_KEY
 */
import { ensureMarketplaceSchema } from './d1_service';
import { convertVndToMinorUnits, getFxRates } from './fx_rate_service';
import { getMarketplaceConfig, MarketplaceConfig } from './marketplace_service';
import {
  SellerGatewayConfigError,
  decryptGatewaySecret,
  expireMatchedPendingOrders,
  hashSecretSha256,
  settleDirectGatewayOrders,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import { creditOrderSponsoredAttribution, logSponsoredRoasSyncError } from './sponsored_slots_service';

export type AlipayProviderMode = 'STRIPE_ALIPAY' | 'ANTOM' | 'ALIPAY_CN';

export const ALLOWED_ALIPAY_HOSTS = new Set<string>([
  'api.stripe.com',
  'open-sea-global.alipay.com',
  'open-na-global.alipay.com',
  'openapi.alipay.com',
  'openapi-sandbox.dl.alipaydev.com',
]);

export interface SellerAlipayConfigRow {
  seller_id: string;
  shop_id: string;
  provider_mode: AlipayProviderMode | string;
  app_id: string;
  merchant_id: string;
  private_key_encrypted?: string | null;
  private_key_prefix?: string | null;
  public_key_encrypted?: string | null;
  public_key_prefix?: string | null;
  webhook_secret_encrypted?: string | null;
  webhook_secret_prefix?: string | null;
  settlement_currency: 'CNY' | 'USD' | string;
  environment: 'sandbox' | 'production' | string;
  is_active: number;
  admin_locked: number;
  admin_lock_reason?: string | null;
  connection_verified: number;
  last_verified_at?: string | null;
  last_webhook_at?: string | null;
  unauth_fail_count_1h: number;
  unauth_fail_window_started_at?: string | null;
  fee_debt_core: number;
  total_orders: number;
  total_volume_vnd: number;
  total_fee_vnd: number;
  created_at?: string;
  updated_at?: string;
}

const _alipaySchemaVerifiedDbs = new WeakSet<object>();

export async function ensureSellerAlipaySchema(db: D1Database): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && _alipaySchemaVerifiedDbs.has(db)) return;
  await ensureMarketplaceSchema(db);
  try {
    const exists = await db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_alipay_config' LIMIT 1")
      .first<any>();
    if (exists) {
      if (typeof db === 'object') _alipaySchemaVerifiedDbs.add(db);
      return;
    }
  } catch {}

  const ddlStmts = [
    `CREATE TABLE IF NOT EXISTS seller_alipay_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      app_id TEXT NOT NULL DEFAULT '',
      merchant_id TEXT NOT NULL DEFAULT '',
      private_key_encrypted TEXT DEFAULT NULL,
      private_key_prefix TEXT DEFAULT NULL,
      public_key_encrypted TEXT DEFAULT NULL,
      public_key_prefix TEXT DEFAULT NULL,
      webhook_secret_encrypted TEXT DEFAULT NULL,
      webhook_secret_prefix TEXT DEFAULT NULL,
      settlement_currency TEXT NOT NULL DEFAULT 'CNY',
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_alipay_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      currency_foreign TEXT NOT NULL DEFAULT 'CNY',
      amount_minor_units INTEGER NOT NULL DEFAULT 0,
      fx_rate_vnd REAL NOT NULL DEFAULT 3550,
      fx_spread_pct REAL NOT NULL DEFAULT 0.5,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      provider_session_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    'CREATE INDEX IF NOT EXISTS idx_saps_expires ON seller_alipay_payment_sessions(expires_at);',
    `CREATE TABLE IF NOT EXISTS seller_alipay_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      provider_mode TEXT NOT NULL DEFAULT 'STRIPE_ALIPAY',
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      currency_foreign TEXT NOT NULL DEFAULT 'CNY',
      expected_minor_units INTEGER NOT NULL DEFAULT 0,
      paid_minor_units INTEGER NOT NULL DEFAULT 0,
      gateway_trans_id TEXT NOT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider_mode, gateway_trans_id)
    );`,
    'CREATE INDEX IF NOT EXISTS idx_sat_shop_time ON seller_alipay_transactions(shop_id, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_sat_order ON seller_alipay_transactions(order_id);',
  ];
  for (const sql of ddlStmts) {
    await db.prepare(sql).run().catch(() => {});
  }
  if (typeof db === 'object') _alipaySchemaVerifiedDbs.add(db);
}

export function normalizeAlipayProviderMode(raw: unknown): AlipayProviderMode {
  const upper = String(raw || '').toUpperCase().trim();
  if (upper === 'ANTOM') return 'ANTOM';
  if (upper === 'ALIPAY_CN') return 'ALIPAY_CN';
  return 'STRIPE_ALIPAY';
}

export function normalizeAlipaySettlementCurrency(
  raw: unknown,
  mode: AlipayProviderMode
): 'CNY' | 'USD' {
  if (mode === 'ALIPAY_CN') return 'CNY';
  const upper = String(raw || '').toUpperCase().trim();
  return upper === 'USD' ? 'USD' : 'CNY';
}

export function assertOfficialAlipayUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SellerGatewayConfigError('SSRF_BLOCKED_URL', 'URL cổng Alipay không hợp lệ.', 400);
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_ALIPAY_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new SellerGatewayConfigError(
      'SSRF_HOST_NOT_ALLOWED',
      `Host "${parsed.hostname}" không nằm trong Official Alipay Host Allowlist.`,
      400
    );
  }
  return parsed;
}

export function normalizePkcs8PrivateKeyPem(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new SellerGatewayConfigError('INVALID_KEY_FORMAT_REQUIRE_PKCS8', 'Private Key không được để trống.', 400);
  }
  const rsaPkcs1Marker = ['BEGIN', 'RSA', 'PRIVATE', 'KEY'].join(' ');
  const ecPkcs1Marker = ['BEGIN', 'EC', 'PRIVATE', 'KEY'].join(' ');
  const pkcs8Header = ['-----BEGIN ', 'PRIVATE ', 'KEY-----'].join('');
  const pkcs8Footer = ['-----END ', 'PRIVATE ', 'KEY-----'].join('');
  if (trimmed.toUpperCase().includes(rsaPkcs1Marker) || trimmed.toUpperCase().includes(ecPkcs1Marker)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_PKCS8',
      'Web Crypto Workers yêu cầu Private Key định dạng PKCS#8 (PEM chuẩn PKCS#8), không hỗ trợ PKCS#1.',
      400
    );
  }
  const cleanB64 = trimmed
    .replace(/-----BEGIN [^-]+-----/gi, '')
    .replace(/-----END [^-]+-----/gi, '')
    .replace(/\s+/g, '');
  if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_PKCS8',
      'Private Key không đúng chuẩn PKCS#8 PEM / Base64.',
      400
    );
  }
  const lines = cleanB64.match(/.{1,64}/g) || [cleanB64];
  return `${pkcs8Header}\n${lines.join('\n')}\n${pkcs8Footer}`;
}

export function normalizeSpkiPublicKeyPem(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new SellerGatewayConfigError('INVALID_KEY_FORMAT_REQUIRE_PKCS8', 'Public Key không được để trống.', 400);
  }
  if (/BEGIN RSA PUBLIC KEY/i.test(trimmed)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_PKCS8',
      'Web Crypto Workers yêu cầu Public Key định dạng X.509 SPKI (BEGIN PUBLIC KEY).',
      400
    );
  }
  const cleanB64 = trimmed
    .replace(/-----BEGIN [^-]+-----/gi, '')
    .replace(/-----END [^-]+-----/gi, '')
    .replace(/\s+/g, '');
  if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_PKCS8',
      'Public Key không đúng chuẩn X.509 SPKI PEM / Base64.',
      400
    );
  }
  const lines = cleanB64.match(/.{1,64}/g) || [cleanB64];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----`;
}

function base64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.replace(/\s+/g, '');
  const binStr = atob(clean);
  const bytes = new Uint8Array(new ArrayBuffer(binStr.length));
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function pemToDerBytes(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/gi, '')
    .replace(/-----END [^-]+-----/gi, '')
    .replace(/\s+/g, '');
  return base64ToUint8Array(body);
}

export async function validateAndNormalizePkcs8PrivateKey(raw: string): Promise<string> {
  const normalizedPem = normalizePkcs8PrivateKeyPem(raw);
  try {
    const der = pemToDerBytes(normalizedPem);
    await crypto.subtle.importKey(
      'pkcs8',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
    return normalizedPem;
  } catch {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_PKCS8',
      'Private Key không hợp lệ hoặc không phải khóa RSA PKCS#8 (crypto.subtle.importKey thất bại).',
      400
    );
  }
}

export async function validateAndNormalizeSpkiPublicKey(raw: string): Promise<string> {
  const normalizedPem = normalizeSpkiPublicKeyPem(raw);
  try {
    const der = pemToDerBytes(normalizedPem);
    await crypto.subtle.importKey(
      'spki',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return normalizedPem;
  } catch {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_PKCS8',
      'Public Key không hợp lệ hoặc không phải khóa RSA SPKI (crypto.subtle.importKey thất bại).',
      400
    );
  }
}

export async function signRsaSha256Base64(data: string, privateKeyPem: string): Promise<string> {
  const normalized = normalizePkcs8PrivateKeyPem(privateKeyPem);
  const der = pemToDerBytes(normalized);
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data));
  return uint8ArrayToBase64(new Uint8Array(sig));
}

export async function verifyRsaSha256Base64(
  data: string,
  signatureBase64: string,
  publicKeyPem: string
): Promise<boolean> {
  if (!data || !signatureBase64 || !publicKeyPem) return false;
  try {
    const normalized = normalizeSpkiPublicKeyPem(publicKeyPem);
    const der = pemToDerBytes(normalized);
    const key = await crypto.subtle.importKey(
      'spki',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64ToUint8Array(signatureBase64.trim());
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      sigBytes,
      new TextEncoder().encode(data)
    );
  } catch {
    return false;
  }
}

export async function hmacSha256Hex(rawData: string, secretKey: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawData));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyStripeSignatureHeader(params: {
  rawBody: string;
  sigHeader: string;
  webhookSecret: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): Promise<{ valid: boolean; reason?: string }> {
  const { rawBody, sigHeader, webhookSecret, toleranceSeconds = 300, nowSeconds = Math.floor(Date.now() / 1000) } = params;
  if (!sigHeader || !webhookSecret) {
    return { valid: false, reason: 'MISSING_STRIPE_SIGNATURE_OR_SECRET' };
  }
  let timestamp: number | null = null;
  const v1Sigs: string[] = [];
  for (const part of sigHeader.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k === 't') {
      const parsedT = Number(v);
      if (Number.isFinite(parsedT) && Number.isInteger(parsedT)) {
        timestamp = parsedT;
      }
    } else if (k === 'v1' && v) {
      v1Sigs.push(v.toLowerCase());
    }
  }
  if (timestamp === null || v1Sigs.length === 0) {
    return { valid: false, reason: 'MALFORMED_STRIPE_SIGNATURE' };
  }
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { valid: false, reason: 'STRIPE_SIGNATURE_TIMESTAMP_EXPIRED' };
  }
  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = (await hmacSha256Hex(signedPayload, webhookSecret)).toLowerCase();
  const matched = v1Sigs.some((sig) => timingSafeEqualStr(sig, expected));
  return matched ? { valid: true } : { valid: false, reason: 'STRIPE_SIGNATURE_MISMATCH' };
}

export function buildAlipayCnSignContent(
  params: Record<string, string>,
  options: { excludeSignType?: boolean } = {}
): string {
  const { excludeSignType = false } = options;
  const keys = Object.keys(params)
    .filter((k) => {
      if (k === 'sign') return false;
      if (excludeSignType && k === 'sign_type') return false;
      const val = params[k];
      return val !== undefined && val !== null && String(val) !== '';
    })
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return keys.map((k) => `${k}=${params[k]}`).join('&');
}

function parseAntomSignatureHeader(sigHeader: string): string {
  if (!sigHeader) return '';
  for (const part of sigHeader.split(',')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = part.slice(0, eqIdx).trim().toLowerCase();
    const v = part.slice(eqIdx + 1).trim();
    if (k === 'signature') {
      try {
        return decodeURIComponent(v);
      } catch {
        return v;
      }
    }
  }
  return '';
}

export async function verifyAlipayWebhookSignature(params: {
  cfg: SellerAlipayConfigRow;
  secretKeyMaster?: string;
  headers: Headers;
  requestPath: string;
  rawBodyText: string;
}): Promise<{ valid: boolean; reason?: string; parsedForm?: Record<string, string>; parsedJson?: Record<string, any> }> {
  const { cfg, secretKeyMaster, headers, requestPath, rawBodyText } = params;
  const mode = normalizeAlipayProviderMode(cfg.provider_mode);

  if (mode === 'STRIPE_ALIPAY') {
    const sigHeader = String(headers.get('stripe-signature') || '').trim();
    if (!sigHeader || !cfg.webhook_secret_encrypted) {
      return { valid: false, reason: 'MISSING_STRIPE_SIGNATURE' };
    }
    const whSecret = await decryptGatewaySecret(cfg.webhook_secret_encrypted, secretKeyMaster);
    const sigCheck = await verifyStripeSignatureHeader({
      rawBody: rawBodyText,
      sigHeader,
      webhookSecret: whSecret,
      toleranceSeconds: 300,
    });
    if (!sigCheck.valid) return { valid: false, reason: sigCheck.reason };
    let parsedJson: Record<string, any> = {};
    try {
      parsedJson = JSON.parse(rawBodyText);
    } catch {
      return { valid: false, reason: 'INVALID_STRIPE_JSON' };
    }
    return { valid: true, parsedJson };
  }

  if (mode === 'ANTOM') {
    const sigHeader = String(headers.get('signature') || '').trim();
    const requestTime = String(headers.get('request-time') || '').trim();
    const clientId = String(headers.get('client-id') || cfg.app_id || '').trim();
    if (!sigHeader || !requestTime || !clientId || !cfg.public_key_encrypted) {
      return { valid: false, reason: 'MISSING_ANTOM_SIGNATURE_HEADERS' };
    }
    if (cfg.app_id && clientId !== cfg.app_id.trim()) {
      return { valid: false, reason: 'ANTOM_CLIENT_ID_MISMATCH' };
    }
    const extractedSig = parseAntomSignatureHeader(sigHeader);
    if (!extractedSig) {
      return { valid: false, reason: 'MALFORMED_ANTOM_SIGNATURE' };
    }
    const publicKeyPem = await decryptGatewaySecret(cfg.public_key_encrypted, secretKeyMaster);
    const signBase = `POST ${requestPath}\n${clientId}.${requestTime}.${rawBodyText}`;
    const ok = await verifyRsaSha256Base64(signBase, extractedSig, publicKeyPem);
    if (!ok) return { valid: false, reason: 'ANTOM_RSA2_MISMATCH' };
    let parsedJson: Record<string, any> = {};
    try {
      parsedJson = JSON.parse(rawBodyText);
    } catch {
      return { valid: false, reason: 'INVALID_ANTOM_JSON' };
    }
    return { valid: true, parsedJson };
  }

  // ALIPAY_CN (application/x-www-form-urlencoded + RSA2)
  if (!cfg.public_key_encrypted) {
    return { valid: false, reason: 'MISSING_ALIPAY_PUBLIC_KEY' };
  }
  const urlParams = new URLSearchParams(rawBodyText);
  const formMap: Record<string, string> = {};
  urlParams.forEach((value, key) => {
    formMap[key] = value;
  });
  const incomingSign = String(formMap.sign || '').trim();
  const signType = String(formMap.sign_type || 'RSA2').toUpperCase().trim();
  if (!incomingSign || signType !== 'RSA2') {
    return { valid: false, reason: 'MISSING_OR_UNSUPPORTED_ALIPAY_CN_SIGN' };
  }
  if (cfg.app_id && formMap.app_id && formMap.app_id.trim() !== cfg.app_id.trim()) {
    return { valid: false, reason: 'ALIPAY_CN_APP_ID_MISMATCH' };
  }
  const publicKeyPem = await decryptGatewaySecret(cfg.public_key_encrypted, secretKeyMaster);
  const signContent = buildAlipayCnSignContent(formMap, { excludeSignType: true });
  const ok = await verifyRsaSha256Base64(signContent, incomingSign, publicKeyPem);
  return ok ? { valid: true, parsedForm: formMap } : { valid: false, reason: 'ALIPAY_CN_RSA2_MISMATCH' };
}

export function evaluateSellerAlipayEligibility(params: {
  alipayConfig?: SellerAlipayConfigRow | null;
  marketplaceConfig: MarketplaceConfig;
  isAffiliate?: boolean;
  wholesaleNeededCore?: number;
  sellerOwnerCoreBalance?: number;
}): { eligible: boolean; reason?: string } {
  const {
    alipayConfig,
    marketplaceConfig,
    isAffiliate = false,
    wholesaleNeededCore = 0,
    sellerOwnerCoreBalance = 0,
  } = params;
  if (marketplaceConfig.direct_alipay_global_enabled === false) {
    return { eligible: false, reason: 'GLOBAL_DIRECT_ALIPAY_DISABLED' };
  }
  if (!alipayConfig || Number(alipayConfig.is_active) !== 1) {
    return { eligible: false, reason: 'SELLER_ALIPAY_NOT_ENABLED' };
  }
  if (Number(alipayConfig.admin_locked) === 1) {
    return { eligible: false, reason: 'SELLER_ALIPAY_ADMIN_LOCKED' };
  }
  const mode = normalizeAlipayProviderMode(alipayConfig.provider_mode);
  if (mode === 'STRIPE_ALIPAY') {
    if (!alipayConfig.private_key_encrypted || !alipayConfig.webhook_secret_encrypted) {
      return { eligible: false, reason: 'SELLER_ALIPAY_STRIPE_INCOMPLETE_CREDENTIALS' };
    }
  } else {
    if (!alipayConfig.app_id || !alipayConfig.private_key_encrypted || !alipayConfig.public_key_encrypted) {
      return { eligible: false, reason: 'SELLER_ALIPAY_RSA_INCOMPLETE_CREDENTIALS' };
    }
  }
  if (isAffiliate && wholesaleNeededCore > 0 && sellerOwnerCoreBalance < wholesaleNeededCore) {
    return { eligible: false, reason: 'SELLER_INSUFFICIENT_CORE_WHOLESALE_RESERVE' };
  }
  return { eligible: true };
}

function getAlipayEndpoint(mode: AlipayProviderMode, environment?: string): string {
  const isProd = String(environment || 'sandbox').toLowerCase() === 'production';
  if (mode === 'STRIPE_ALIPAY') {
    return 'https://api.stripe.com/v1/checkout/sessions';
  }
  if (mode === 'ANTOM') {
    return 'https://open-sea-global.alipay.com/ams/api/v1/payments/pay';
  }
  return isProd
    ? 'https://openapi.alipay.com/gateway.do'
    : 'https://openapi-sandbox.dl.alipaydev.com/gateway.do';
}

async function safeAlipayFetch(
  urlStr: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const url = assertOfficialAlipayUrl(urlStr);
  const res = await fetchImpl(url.toString(), {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (res.status >= 300 && res.status < 400) {
    throw new SellerGatewayConfigError(
      'SSRF_REDIRECT_BLOCKED',
      `Từ chối phản hồi chuyển hướng (HTTP ${res.status}) từ cổng Alipay.`,
      502
    );
  }
  const rawText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
  let data: any = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {};
    }
  } else if (typeof res.json === 'function') {
    data = await res.json().catch(() => ({}));
  }
  return { ok: res.ok, status: res.status, data, rawText };
}

function formatAlipayCnTimestamp(d = new Date()): string {
  // Alipay CN expects yyyy-MM-dd HH:mm:ss (UTC+8)
  const bj = new Date(d.getTime() + 8 * 3600 * 1000);
  return bj.toISOString().replace('T', ' ').slice(0, 19);
}

export async function createAlipayPaymentSession(params: {
  cfg: SellerAlipayConfigRow;
  secretKeyMaster?: string;
  orderId: string;
  amountVnd: number;
  amountMinorUnits: number;
  currencyForeign: 'CNY' | 'USD';
  orderDescription: string;
  redirectUrl: string;
  ipnUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  providerMode: AlipayProviderMode;
  payUrl?: string;
  qrCodeUrl?: string;
  deeplink?: string;
  providerSessionId?: string;
  message?: string;
}> {
  const {
    cfg,
    secretKeyMaster,
    orderId,
    amountMinorUnits,
    currencyForeign,
    orderDescription,
    redirectUrl,
    ipnUrl,
    fetchImpl = fetch,
  } = params;
  const mode = normalizeAlipayProviderMode(cfg.provider_mode);

  if (!Number.isFinite(amountMinorUnits) || amountMinorUnits < 100) {
    throw new SellerGatewayConfigError(
      'ALIPAY_MIN_AMOUNT',
      currencyForeign === 'CNY'
        ? 'Cổng Alipay yêu cầu giá trị giao dịch tối thiểu ¥1.00 CNY.'
        : 'Cổng Alipay yêu cầu giá trị giao dịch tối thiểu $1.00 USD.',
      400
    );
  }

  if (!cfg.private_key_encrypted) {
    throw new SellerGatewayConfigError('ALIPAY_NOT_CONFIGURED', 'Gian hàng chưa cấu hình Private/Secret Key Alipay.', 400);
  }

  const secretOrPrivateKey = await decryptGatewaySecret(cfg.private_key_encrypted, secretKeyMaster);
  const endpoint = getAlipayEndpoint(mode, cfg.environment);

  try {
    if (mode === 'STRIPE_ALIPAY') {
      const formBody = new URLSearchParams();
      formBody.set('mode', 'payment');
      formBody.set('payment_method_types[0]', 'alipay');
      formBody.set('currency', currencyForeign.toLowerCase());
      formBody.set('line_items[0][price_data][currency]', currencyForeign.toLowerCase());
      formBody.set('line_items[0][price_data][unit_amount]', String(Math.round(amountMinorUnits)));
      formBody.set('line_items[0][price_data][product_data][name]', orderDescription.slice(0, 120));
      formBody.set('line_items[0][quantity]', '1');
      formBody.set('client_reference_id', orderId);
      formBody.set('metadata[order_ref]', orderId);
      formBody.set('metadata[seller_id]', cfg.seller_id);
      formBody.set('success_url', redirectUrl);
      formBody.set('cancel_url', redirectUrl);

      const res = await safeAlipayFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretOrPrivateKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: formBody.toString(),
        },
        fetchImpl
      );
      const payUrl = String(res.data?.url || '').trim();
      if (!res.ok || !payUrl) {
        return {
          success: false,
          providerMode: mode,
          message: res.data?.error?.message || `Stripe Alipay từ chối khởi tạo phiên (HTTP ${res.status}).`,
        };
      }
      return {
        success: true,
        providerMode: mode,
        payUrl,
        providerSessionId: res.data?.id ? String(res.data.id) : undefined,
      };
    }

    if (mode === 'ANTOM') {
      const requestPath = '/ams/api/v1/payments/pay';
      const requestTime = new Date().toISOString();
      const bodyObj = {
        productCode: 'CASHIER_PAYMENT',
        paymentRequestId: orderId,
        order: {
          referenceOrderId: orderId,
          orderDescription: orderDescription.slice(0, 120),
          orderAmount: {
            currency: currencyForeign,
            value: String(Math.round(amountMinorUnits)),
          },
        },
        paymentAmount: {
          currency: currencyForeign,
          value: String(Math.round(amountMinorUnits)),
        },
        paymentMethod: {
          paymentMethodType: 'ALIPAY_CN',
        },
        paymentNotifyUrl: ipnUrl,
        paymentRedirectUrl: redirectUrl,
        settlementStrategy: {
          settlementCurrency: currencyForeign,
        },
      };
      const bodyJson = JSON.stringify(bodyObj);
      const signPayload = `POST ${requestPath}\n${cfg.app_id.trim()}.${requestTime}.${bodyJson}`;
      const sigB64 = await signRsaSha256Base64(signPayload, secretOrPrivateKey);

      const res = await safeAlipayFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            Accept: 'application/json',
            'Client-Id': cfg.app_id.trim(),
            'Request-Time': requestTime,
            Signature: `algorithm=RSA256,keyVersion=1,signature=${encodeURIComponent(sigB64)}`,
          },
          body: bodyJson,
        },
        fetchImpl
      );
      const payUrl = String(res.data?.normalUrl || res.data?.schemeUrl || res.data?.applinkUrl || '').trim();
      const qrCodeUrl = res.data?.qrCodeUrl ? String(res.data.qrCodeUrl) : undefined;
      if (!res.ok || (res.data?.result?.resultStatus === 'F' && !payUrl) || (!payUrl && !qrCodeUrl)) {
        return {
          success: false,
          providerMode: mode,
          message:
            res.data?.result?.resultMessage ||
            `Antom Alipay+ từ chối khởi tạo giao dịch (HTTP ${res.status}).`,
        };
      }
      return {
        success: true,
        providerMode: mode,
        payUrl: payUrl || qrCodeUrl || '',
        qrCodeUrl,
        deeplink: res.data?.schemeUrl ? String(res.data.schemeUrl) : undefined,
        providerSessionId: res.data?.paymentId ? String(res.data.paymentId) : undefined,
      };
    }

    // ALIPAY_CN (alipay.trade.precreate — returns qr_code for instant scan)
    const bizContent = JSON.stringify({
      out_trade_no: orderId,
      total_amount: (amountMinorUnits / 100).toFixed(2),
      subject: orderDescription.slice(0, 120),
      timeout_express: '15m',
    });
    const reqParams: Record<string, string> = {
      app_id: cfg.app_id.trim(),
      method: 'alipay.trade.precreate',
      format: 'JSON',
      charset: 'utf-8',
      sign_type: 'RSA2',
      timestamp: formatAlipayCnTimestamp(),
      version: '1.0',
      notify_url: ipnUrl,
      biz_content: bizContent,
    };
    const signStr = buildAlipayCnSignContent(reqParams, { excludeSignType: false });
    reqParams.sign = await signRsaSha256Base64(signStr, secretOrPrivateKey);

    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(reqParams)) {
      form.set(k, v);
    }

    const res = await safeAlipayFetch(
      `${endpoint}?charset=utf-8`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
          Accept: 'application/json',
        },
        body: form.toString(),
      },
      fetchImpl
    );
    const precreateResp = res.data?.alipay_trade_precreate_response || {};
    const qrCode = String(precreateResp.qr_code || '').trim();
    if (!res.ok || precreateResp.code !== '10000' || !qrCode) {
      return {
        success: false,
        providerMode: mode,
        message:
          precreateResp.sub_msg ||
          precreateResp.msg ||
          `Alipay CN từ chối khởi tạo QR (${precreateResp.code || res.status}).`,
      };
    }
    return {
      success: true,
      providerMode: mode,
      payUrl: qrCode,
      qrCodeUrl: qrCode,
      providerSessionId: precreateResp.out_trade_no ? String(precreateResp.out_trade_no) : orderId,
    };
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) throw err;
    return {
      success: false,
      providerMode: mode,
      message: `Lỗi kết nối cổng Alipay (${mode}): ${err?.message || 'Timeout'}`,
    };
  }
}

export async function testAlipayConnection(params: {
  cfg: SellerAlipayConfigRow;
  secretKeyMaster?: string;
  livePing?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  providerMode: AlipayProviderMode;
  environment: string;
  livePing: boolean;
  signaturePreview: string;
  message: string;
}> {
  const { cfg, secretKeyMaster, livePing = false, fetchImpl = fetch } = params;
  const mode = normalizeAlipayProviderMode(cfg.provider_mode);

  if (!cfg.private_key_encrypted) {
    throw new SellerGatewayConfigError('ALIPAY_NOT_CONFIGURED', 'Vui lòng lưu khóa cấu hình Alipay trước khi kiểm tra.', 400);
  }
  const privOrSecret = await decryptGatewaySecret(cfg.private_key_encrypted, secretKeyMaster);

  let sigPreview = '';
  if (mode === 'STRIPE_ALIPAY') {
    if (!cfg.webhook_secret_encrypted) {
      throw new SellerGatewayConfigError('ALIPAY_NOT_CONFIGURED', 'Thiếu Stripe Webhook Signing Secret.', 400);
    }
    const whSecret = await decryptGatewaySecret(cfg.webhook_secret_encrypted, secretKeyMaster);
    const sigHex = await hmacSha256Hex(`ping:${cfg.seller_id}:${Date.now()}`, whSecret);
    sigPreview = `${sigHex.slice(0, 8)}...${sigHex.slice(-6)}`;

    if (livePing) {
      const res = await safeAlipayFetch(
        'https://api.stripe.com/v1/balance',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${privOrSecret}`, Accept: 'application/json' },
        },
        fetchImpl
      );
      if (!res.ok) {
        throw new SellerGatewayConfigError(
          'ALIPAY_PING_FAILED',
          res.data?.error?.message || `Stripe trả lỗi HTTP ${res.status}.`,
          400
        );
      }
    }
  } else {
    if (!cfg.app_id || !cfg.public_key_encrypted) {
      throw new SellerGatewayConfigError(
        'ALIPAY_NOT_CONFIGURED',
        'Thiếu App ID / Client ID hoặc Public Key RSA2.',
        400
      );
    }
    const pubPem = await decryptGatewaySecret(cfg.public_key_encrypted, secretKeyMaster);
    await validateAndNormalizePkcs8PrivateKey(privOrSecret);
    await validateAndNormalizeSpkiPublicKey(pubPem);
    const sigB64 = await signRsaSha256Base64(`ping:${cfg.seller_id}:${Date.now()}`, privOrSecret);
    sigPreview = `${sigB64.slice(0, 10)}...${sigB64.slice(-6)}`;

    if (livePing && mode === 'ALIPAY_CN') {
      const endpoint = getAlipayEndpoint('ALIPAY_CN', cfg.environment);
      const bizContent = JSON.stringify({ out_trade_no: `PING_${Date.now()}` });
      const reqParams: Record<string, string> = {
        app_id: cfg.app_id.trim(),
        method: 'alipay.trade.query',
        format: 'JSON',
        charset: 'utf-8',
        sign_type: 'RSA2',
        timestamp: formatAlipayCnTimestamp(),
        version: '1.0',
        biz_content: bizContent,
      };
      reqParams.sign = await signRsaSha256Base64(buildAlipayCnSignContent(reqParams), privOrSecret);
      const form = new URLSearchParams();
      for (const [k, v] of Object.entries(reqParams)) form.set(k, v);
      const res = await safeAlipayFetch(
        `${endpoint}?charset=utf-8`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
          body: form.toString(),
        },
        fetchImpl
      );
      if (!res.ok) {
        throw new SellerGatewayConfigError('ALIPAY_PING_FAILED', `Alipay CN trả HTTP ${res.status}.`, 400);
      }
    }
  }

  return {
    success: true,
    providerMode: mode,
    environment: cfg.environment === 'production' ? 'production' : 'sandbox',
    livePing,
    signaturePreview: sigPreview,
    message: livePing
      ? `Kết nối trực tiếp Alipay (${mode}) thành công!`
      : `Giải mã AES-256-GCM và kiểm tra khóa/chữ ký ${mode} thành công.`,
  };
}

interface ParsedAlipayWebhookEvent {
  providerMode: AlipayProviderMode;
  orderRef: string;
  gatewayTransId: string;
  normalizedState: 'PAID' | 'PENDING' | 'FAILED' | 'IGNORED';
  currencyForeign: 'CNY' | 'USD';
  paidMinorUnits: number;
  rawStatus: string;
}

function parseAlipayWebhookPayload(
  mode: AlipayProviderMode,
  parsedJson?: Record<string, any>,
  parsedForm?: Record<string, string>
): ParsedAlipayWebhookEvent {
  if (mode === 'STRIPE_ALIPAY') {
    const evt = parsedJson || {};
    const eventType = String(evt.type || '').trim();
    const obj = evt.data?.object || {};
    const orderRef = String(obj.client_reference_id || obj.metadata?.order_ref || '').trim().toUpperCase();
    const gatewayTransId = String(obj.payment_intent || obj.id || evt.id || `STAL_${Date.now()}`).trim();
    const currencyForeign = String(obj.currency || 'cny').toUpperCase() === 'USD' ? 'USD' : 'CNY';
    const paidMinorUnits = Math.max(
      0,
      Math.round(Number(obj.amount_total ?? obj.amount_received ?? obj.amount ?? 0))
    );

    let normalizedState: ParsedAlipayWebhookEvent['normalizedState'] = 'IGNORED';
    if (eventType === 'checkout.session.completed' || eventType === 'checkout.session.async_payment_succeeded') {
      normalizedState = String(obj.payment_status || '').toLowerCase() === 'paid' ? 'PAID' : 'PENDING';
    } else if (eventType === 'payment_intent.succeeded') {
      normalizedState = String(obj.status || '').toLowerCase() === 'succeeded' ? 'PAID' : 'PENDING';
    } else if (
      eventType === 'checkout.session.expired' ||
      eventType === 'checkout.session.async_payment_failed' ||
      eventType === 'payment_intent.payment_failed'
    ) {
      normalizedState = 'FAILED';
    }

    return {
      providerMode: mode,
      orderRef,
      gatewayTransId,
      normalizedState,
      currencyForeign,
      paidMinorUnits,
      rawStatus: `${eventType}:${obj.payment_status || obj.status || ''}`,
    };
  }

  if (mode === 'ANTOM') {
    const body = parsedJson || {};
    const resultStatus = String(body.result?.resultStatus || body.paymentStatus || '').toUpperCase().trim();
    const notifyType = String(body.notifyType || '').toUpperCase().trim();
    const orderRef = String(
      body.paymentRequestId || body.order?.referenceOrderId || body.referenceOrderId || ''
    )
      .trim()
      .toUpperCase();
    const gatewayTransId = String(body.paymentId || body.acquirerInfo?.referenceTransactionId || `ANT_${Date.now()}`).trim();
    const amtObj = body.paymentAmount || body.order?.orderAmount || {};
    const currencyForeign = String(amtObj.currency || 'CNY').toUpperCase() === 'USD' ? 'USD' : 'CNY';
    const paidMinorUnits = Math.max(0, Math.round(Number(amtObj.value || 0)));

    let normalizedState: ParsedAlipayWebhookEvent['normalizedState'] = 'PENDING';
    if (resultStatus === 'S' || resultStatus === 'SUCCESS' || notifyType === 'PAYMENT_RESULT' && resultStatus === 'S') {
      normalizedState = 'PAID';
    } else if (resultStatus === 'F' || resultStatus === 'FAIL' || resultStatus === 'CANCELLED') {
      normalizedState = 'FAILED';
    }

    return {
      providerMode: mode,
      orderRef,
      gatewayTransId,
      normalizedState,
      currencyForeign,
      paidMinorUnits,
      rawStatus: `${notifyType}:${resultStatus}`,
    };
  }

  // ALIPAY_CN (form-urlencoded)
  const form = parsedForm || {};
  const tradeStatus = String(form.trade_status || '').toUpperCase().trim();
  const orderRef = String(form.out_trade_no || '').trim().toUpperCase();
  const gatewayTransId = String(form.trade_no || form.notify_id || `ACN_${Date.now()}`).trim();
  const totalAmountYuan = Number(form.total_amount ?? form.receipt_amount ?? 0);
  const paidMinorUnits = Number.isFinite(totalAmountYuan) && totalAmountYuan > 0 ? Math.round(totalAmountYuan * 100) : 0;

  let normalizedState: ParsedAlipayWebhookEvent['normalizedState'] = 'PENDING';
  if (tradeStatus === 'TRADE_SUCCESS' || tradeStatus === 'TRADE_FINISHED') {
    normalizedState = 'PAID';
  } else if (tradeStatus === 'TRADE_CLOSED') {
    normalizedState = 'FAILED';
  }

  return {
    providerMode: mode,
    orderRef,
    gatewayTransId,
    normalizedState,
    currencyForeign: 'CNY',
    paidMinorUnits,
    rawStatus: tradeStatus || 'UNKNOWN',
  };
}

export async function processAlipayIpnWebhook(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  cfg: SellerAlipayConfigRow;
  parsedJson?: Record<string, any>;
  parsedForm?: Record<string, string>;
  rawBodyText: string;
}): Promise<{
  status:
    | 'COMPLETED'
    | 'PENDING_MANUAL_CODE'
    | 'PENDING_CONFIRMATION'
    | 'DUPLICATE_IDEMPOTENT'
    | 'GATEWAY_FAILED'
    | 'UNMATCHED'
    | 'DUPLICATE_PAYMENT'
    | 'EXPIRED_PAYMENT'
    | 'AMOUNT_MISMATCH';
  message: string;
  gatewayTransId: string;
  gatewayFeeVnd: number;
  matchedOrderIds?: string[];
  deliveredCodes?: any[];
}> {
  const { db, env, cfg, parsedJson, parsedForm, rawBodyText } = params;
  const sellerId = cfg.seller_id;
  const nowIso = new Date().toISOString();
  const mode = normalizeAlipayProviderMode(cfg.provider_mode);
  const parsed = parseAlipayWebhookPayload(mode, parsedJson, parsedForm);
  const { orderRef, gatewayTransId, normalizedState, currencyForeign, paidMinorUnits, rawStatus } = parsed;
  const rawPayloadHash = await hashSecretSha256(rawBodyText || JSON.stringify(parsedJson || parsedForm || {}));

  const claimedTxId = `satx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const initialStatus =
    normalizedState === 'FAILED'
      ? 'FAILED'
      : normalizedState === 'PENDING' || normalizedState === 'IGNORED'
        ? 'WAITING'
        : 'PROCESSING';

  const claimRes: any = await db
    .prepare(`
      INSERT OR IGNORE INTO seller_alipay_transactions (
        id, order_id, parent_order_id, shop_id, buyer_member_id,
        provider_mode, amount_vnd, currency_foreign, expected_minor_units, paid_minor_units,
        gateway_trans_id, gateway_fee_vnd, status, exception_code, raw_payload_hash, seller_resolution_note, created_at
      ) VALUES (?, ?, NULL, ?, NULL, ?, 0, ?, 0, ?, ?, 0, ?, ?, ?, ?, ?)
    `)
    .bind(
      claimedTxId,
      orderRef || null,
      sellerId,
      mode,
      currencyForeign,
      paidMinorUnits,
      gatewayTransId,
      initialStatus,
      normalizedState === 'FAILED' ? `ALIPAY_${rawStatus}` : null,
      rawPayloadHash,
      normalizedState === 'FAILED' ? `Alipay trả trạng thái ${rawStatus}` : null,
      nowIso
    )
    .run();

  const claimWon = Number(claimRes?.meta?.changes ?? claimRes?.changes ?? 0) > 0;
  let activeTxId = claimedTxId;

  if (!claimWon) {
    const existingTx = await db
      .prepare('SELECT id, status, gateway_fee_vnd FROM seller_alipay_transactions WHERE provider_mode = ? AND gateway_trans_id = ? LIMIT 1')
      .bind(mode, gatewayTransId)
      .first<{ id: string; status: string; gateway_fee_vnd?: number }>();

    if (
      existingTx &&
      (existingTx.status === 'WAITING' || existingTx.status === 'PENDING') &&
      normalizedState === 'PAID'
    ) {
      const promoteRes: any = await db
        .prepare(`
          UPDATE seller_alipay_transactions
          SET status = 'PROCESSING', paid_minor_units = ?, raw_payload_hash = ?
          WHERE id = ? AND status IN ('WAITING', 'PENDING')
        `)
        .bind(paidMinorUnits, rawPayloadHash, existingTx.id)
        .run();
      if (Number(promoteRes?.meta?.changes ?? promoteRes?.changes ?? 0) === 1) {
        activeTxId = existingTx.id;
      } else {
        return {
          status: 'DUPLICATE_IDEMPOTENT',
          message: `Giao dịch Alipay ${gatewayTransId} đã được xử lý trước đó.`,
          gatewayTransId,
          gatewayFeeVnd: Number(existingTx.gateway_fee_vnd || 0),
        };
      }
    } else {
      if (normalizedState === 'FAILED' && existingTx?.status === 'FAILED') {
        return {
          status: 'GATEWAY_FAILED',
          message: `Giao dịch Alipay chưa thành công (${rawStatus}).`,
          gatewayTransId,
          gatewayFeeVnd: 0,
        };
      }
      return {
        status: 'DUPLICATE_IDEMPOTENT',
        message: `Giao dịch Alipay ${gatewayTransId} đã được xử lý trước đó.`,
        gatewayTransId,
        gatewayFeeVnd: Number(existingTx?.gateway_fee_vnd || 0),
      };
    }
  }

  if (normalizedState === 'PENDING' || normalizedState === 'IGNORED') {
    return {
      status: 'PENDING_CONFIRMATION',
      message: `Sự kiện Alipay đang chờ xác nhận thanh toán (${rawStatus}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  if (normalizedState === 'FAILED') {
    return {
      status: 'GATEWAY_FAILED',
      message: `Thanh toán Alipay chưa thành công (${rawStatus}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  let matchedOrders: any[] = [];
  if (orderRef) {
    const res = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE seller_id = ?
          AND (UPPER(COALESCE(shop_qr_group_code, '')) = ? OR UPPER(order_code) = ? OR UPPER(COALESCE(parent_order_id, '')) = ?)
          AND deleted_at IS NULL
        ORDER BY created_at ASC
      `)
      .bind(sellerId, orderRef, orderRef, orderRef)
      .all<any>();
    matchedOrders = res?.results || [];
  }

  const recordAlipayTx = async (p: {
    status: string;
    exceptionCode?: string | null;
    parentOrderId?: string | null;
    orderId?: string | null;
    buyerMemberId?: string | null;
    amountVnd?: number;
    expectedMinorUnits?: number;
    feeVnd?: number;
    note?: string | null;
  }) => {
    await db
      .prepare(`
        UPDATE seller_alipay_transactions
        SET order_id = ?,
            parent_order_id = ?,
            buyer_member_id = ?,
            amount_vnd = ?,
            currency_foreign = ?,
            expected_minor_units = ?,
            paid_minor_units = ?,
            gateway_fee_vnd = ?,
            status = ?,
            exception_code = ?,
            raw_payload_hash = ?,
            seller_resolution_note = ?
        WHERE id = ? AND shop_id = ?
      `)
      .bind(
        p.orderId || null,
        p.parentOrderId || null,
        p.buyerMemberId || null,
        Math.max(0, Math.round(Number(p.amountVnd || 0))),
        currencyForeign,
        Math.max(0, Math.round(Number(p.expectedMinorUnits || 0))),
        paidMinorUnits,
        Math.max(0, Math.round(Number(p.feeVnd || 0))),
        p.status,
        p.exceptionCode || null,
        rawPayloadHash,
        p.note || null,
        activeTxId,
        sellerId
      )
      .run();
  };

  if (matchedOrders.length === 0) {
    await recordAlipayTx({
      status: 'UNMATCHED',
      exceptionCode: 'UNMATCHED',
      note: `Không tìm thấy đơn hàng khớp mã "${orderRef}" của shop.`,
    });
    return {
      status: 'UNMATCHED',
      message: 'Không tìm thấy đơn hàng khớp mã giao dịch Alipay.',
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  const primaryOrder = matchedOrders[0];
  const parentOrderId = primaryOrder.parent_order_id || null;
  const buyerId = primaryOrder.buyer_member_id || null;

  const sessionRow = await db
    .prepare(
      'SELECT amount_vnd, currency_foreign, amount_minor_units FROM seller_alipay_payment_sessions WHERE seller_id = ? AND (UPPER(order_ref) = ? OR parent_order_id = ?) LIMIT 1'
    )
    .bind(sellerId, orderRef, parentOrderId || '')
    .first<{ amount_vnd?: number; currency_foreign?: string; amount_minor_units?: number }>()
    .catch(() => null);

  const pendingOrders = matchedOrders.filter((o) => o.status === 'PENDING_PAYMENT');
  const requiredAmountVnd =
    pendingOrders.length > 0
      ? pendingOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0)
      : matchedOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0);

  const expectedCurrency = normalizeAlipaySettlementCurrency(
    sessionRow?.currency_foreign || cfg.settlement_currency,
    mode
  );
  let expectedMinorUnits = Number(sessionRow?.amount_minor_units || 0);
  if (expectedMinorUnits <= 0) {
    const fxRates = await getFxRates(db);
    expectedMinorUnits = convertVndToMinorUnits(requiredAmountVnd, expectedCurrency, fxRates).amountMinor;
  }

  const logDuplicateRefundRequired = async (noteText: string) => {
    const logId = `sec_apdup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, 'alipay-ipn', 'system@pine-mall.internal', 'ALIPAY_DUPLICATE_PAYMENT_REFUND_REQUIRED', ?, ?, 'WARN', 'alipay-webhook', ?, datetime('now'))
      `)
      .bind(
        logId,
        activeTxId,
        buyerId || sellerId,
        JSON.stringify({
          tx_id: activeTxId,
          provider_mode: mode,
          gateway_trans_id: gatewayTransId,
          order_ref: orderRef,
          parent_order_id: parentOrderId,
          seller_id: sellerId,
          amount_vnd: requiredAmountVnd,
          currency_foreign: currencyForeign,
          paid_minor_units: paidMinorUnits,
          expected_minor_units: expectedMinorUnits,
          note: noteText,
        })
      )
      .run()
      .catch(() => {});
  };

  if (matchedOrders.every((o) => ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(String(o.status || '')))) {
    const dupNote = `CẦN HOÀN TIỀN — Đơn đã hoàn tất trước khi nhận IPN Alipay ${gatewayTransId} (${(paidMinorUnits / 100).toFixed(2)} ${currencyForeign}).`;
    await recordAlipayTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'REFUND_REQUIRED',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedMinorUnits,
      note: dupNote,
    });
    await logDuplicateRefundRequired(dupNote);
    return {
      status: 'DUPLICATE_PAYMENT',
      message: 'Đơn hàng đã thanh toán trước đó (đã ghi nhận cần hoàn tiền).',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  if (parentOrderId) {
    const parentStatusRow = await db
      .prepare('SELECT status FROM seller_parent_orders WHERE id = ? LIMIT 1')
      .bind(parentOrderId)
      .first<{ status?: string }>()
      .catch(() => null);
    if (parentStatusRow && String(parentStatusRow.status || '').toUpperCase() === 'PAYING_CORE') {
      const payingCoreNote = 'Đơn hàng đang được xử lý qua Ví Core (PAYING_CORE), chặn chốt kép qua Alipay.';
      await recordAlipayTx({
        status: 'DUPLICATE_PAYMENT',
        exceptionCode: 'REFUND_REQUIRED',
        parentOrderId,
        orderId: primaryOrder.id,
        buyerMemberId: buyerId,
        amountVnd: requiredAmountVnd,
        expectedMinorUnits,
        note: payingCoreNote,
      });
      await logDuplicateRefundRequired(payingCoreNote);
      return {
        status: 'DUPLICATE_PAYMENT',
        message: 'Đơn hàng đang xử lý qua Ví Core (PAYING_CORE), không chốt kép qua Alipay.',
        gatewayTransId,
        gatewayFeeVnd: 0,
        matchedOrderIds: matchedOrders.map((o) => o.id),
      };
    }
  }

  const anyExpired =
    pendingOrders.length === 0 ||
    pendingOrders.some((o) => o.expires_at && new Date(o.expires_at).getTime() <= Date.now());
  if (anyExpired) {
    await expireMatchedPendingOrders(db, matchedOrders);
    await recordAlipayTx({
      status: 'EXPIRED_PAYMENT',
      exceptionCode: 'EXPIRED_PAYMENT',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedMinorUnits,
      note: `IPN Alipay ${gatewayTransId} (${(paidMinorUnits / 100).toFixed(2)} ${currencyForeign}) về sau khi đơn hết hạn 15 phút.`,
    });
    return {
      status: 'EXPIRED_PAYMENT',
      message: 'Đơn hàng đã hết hạn 15 phút và hoàn kho, không thể kích hoạt tự động.',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  // Exact minor-unit & currency verification
  if (currencyForeign !== expectedCurrency || paidMinorUnits < expectedMinorUnits) {
    await recordAlipayTx({
      status: 'AMOUNT_MISMATCH',
      exceptionCode: 'AMOUNT_MISMATCH',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedMinorUnits,
      note: `Sai lệch số tiền/tiền tệ Alipay: nhận ${(paidMinorUnits / 100).toFixed(2)} ${currencyForeign}, yêu cầu ${(expectedMinorUnits / 100).toFixed(2)} ${expectedCurrency}.`,
    });
    return {
      status: 'AMOUNT_MISMATCH',
      message: `Số tiền Alipay không khớp: nhận ${(paidMinorUnits / 100).toFixed(2)} ${currencyForeign}, yêu cầu ${(expectedMinorUnits / 100).toFixed(2)} ${expectedCurrency}.`,
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  const mConfig = await getMarketplaceConfig(db);
  const feePct = Math.min(20, Math.max(0, Number(mConfig.alipay_estimated_fee_pct ?? 2.9)));
  const gatewayFeeVnd = Math.round((requiredAmountVnd * feePct) / 100);

  let outcome: Awaited<ReturnType<typeof settleDirectGatewayOrders>>;
  try {
    outcome = await settleDirectGatewayOrders({
      db,
      env,
      sellerId,
      paymentMethod: 'ALIPAY_DIRECT',
      paymentChannel: 'DIRECT_ALIPAY',
      gatewayTransId,
      pendingOrders,
      parentOrderId,
      gatewayFeeVnd,
      actorTag: 'direct_alipay_affiliate',
    });
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (/malformed JSON|UNIQUE constraint failed/i.test(errMsg)) {
      return {
        status: 'DUPLICATE_IDEMPOTENT',
        message: `Giao dịch Alipay ${gatewayTransId} trùng lặp hoặc đang được tất toán.`,
        gatewayTransId,
        gatewayFeeVnd: 0,
      };
    }
    throw err;
  }

  if (outcome.settledCount === 0 && !outcome.anyManualCode) {
    const raceDupNote = `CẦN HOÀN TIỀN — Đơn đã được tất toán bởi luồng khác trước khi IPN Alipay ${gatewayTransId} hoàn tất.`;
    await recordAlipayTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'REFUND_REQUIRED',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedMinorUnits,
      feeVnd: 0,
      note: raceDupNote,
    });
    await logDuplicateRefundRequired(raceDupNote);
    return {
      status: 'DUPLICATE_PAYMENT',
      message: 'Đơn hàng đã được quyết toán trước đó.',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  const countedOrders = outcome.anyManualCode ? pendingOrders.length : outcome.settledCount;
  await db
    .prepare(`
      UPDATE seller_alipay_config
      SET total_orders = total_orders + ?,
          total_volume_vnd = total_volume_vnd + ?,
          total_fee_vnd = total_fee_vnd + ?,
          last_webhook_at = ?,
          updated_at = ?
      WHERE seller_id = ?
    `)
    .bind(countedOrders, requiredAmountVnd, gatewayFeeVnd, nowIso, nowIso, sellerId)
    .run()
    .catch(() => {});

  const note = outcome.anyManualCode
    ? `Alipay (${mode}) nhận đủ ${(paidMinorUnits / 100).toFixed(2)} ${currencyForeign} — chờ cấp mã thủ công.`
    : `Alipay (${mode}) thành công ${(paidMinorUnits / 100).toFixed(2)} ${currencyForeign} (${countedOrders} đơn, ~${requiredAmountVnd.toLocaleString('vi-VN')}đ).`;

  await recordAlipayTx({
    status: outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'SUCCESS',
    exceptionCode: outcome.anyManualCode ? 'PAID_WAITING_MANUAL_CODE' : null,
    parentOrderId,
    orderId: primaryOrder.id,
    buyerMemberId: buyerId,
    amountVnd: requiredAmountVnd,
    expectedMinorUnits,
    feeVnd: gatewayFeeVnd,
    note,
  });

  for (const po of pendingOrders) {
    await creditOrderSponsoredAttribution({ db, orderId: String(po.id) }).catch((err) =>
      logSponsoredRoasSyncError(db, { operation: 'credit', source: 'seller_alipay_service', orderId: String(po.id), parentOrderId }, err)
    );
  }

  return {
    status: outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'COMPLETED',
    message: note,
    gatewayTransId,
    gatewayFeeVnd,
    matchedOrderIds: pendingOrders.map((o) => o.id),
    deliveredCodes: outcome.deliveredCodes,
  };
}

export async function resolveAlipayExceptionTransaction(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  sellerId: string;
  txId: string;
  action: 'DELIVER_ORDER' | 'MARK_REFUNDED';
  orderId?: string;
  manualCode?: string;
  note?: string;
}): Promise<{
  success: boolean;
  status: string;
  orderId?: string;
  message: string;
}> {
  const { db, env, sellerId, txId, action, manualCode, note } = params;
  const tx = await db
    .prepare('SELECT * FROM seller_alipay_transactions WHERE id = ? AND shop_id = ? LIMIT 1')
    .bind(txId, sellerId)
    .first<any>();

  if (!tx) {
    throw new SellerGatewayConfigError('TX_NOT_FOUND', 'Không tìm thấy giao dịch Alipay thuộc gian hàng của bạn.', 404);
  }
  if (tx.status === 'RESOLVED_DELIVERED' || tx.status === 'RESOLVED_REFUNDED') {
    throw new SellerGatewayConfigError('TX_ALREADY_RESOLVED', 'Giao dịch ngoại lệ Alipay này đã được xử lý trước đó.', 400);
  }

  const nowIso = new Date().toISOString();
  if (action === 'MARK_REFUNDED') {
    await db
      .prepare(`
        UPDATE seller_alipay_transactions
        SET status = 'RESOLVED_REFUNDED',
            seller_resolution_note = ?,
            resolved_at = ?
        WHERE id = ? AND shop_id = ?
      `)
      .bind(note?.trim() || 'Chủ gian hàng xác nhận đã hoàn tiền Alipay cho khách.', nowIso, tx.id, sellerId)
      .run();
    return {
      success: true,
      status: 'RESOLVED_REFUNDED',
      message: 'Đã đánh dấu hoàn tiền giao dịch ngoại lệ Alipay.',
    };
  }

  const targetOrderId = String(params.orderId || tx.order_id || '').trim();
  if (!targetOrderId) {
    throw new SellerGatewayConfigError('ORDER_ID_REQUIRED', 'Thiếu mã đơn hàng cần giao mã bù.', 400);
  }
  const order = await db
    .prepare('SELECT * FROM seller_orders WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(targetOrderId, sellerId)
    .first<any>();
  if (!order) {
    throw new SellerGatewayConfigError('ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng tương ứng của gian hàng.', 404);
  }
  const isPendingManualCode =
    tx.status === 'PENDING_MANUAL_CODE' &&
    Number(order.pending_manual_code) === 1 &&
    order.gateway_trans_id === tx.gateway_trans_id;
  if (!isPendingManualCode && ['PAID', 'COMPLETED', 'DELIVERED'].includes(String(order.status || ''))) {
    throw new SellerGatewayConfigError('ORDER_ALREADY_DELIVERED', 'Đơn hàng này đã giao mã trước đó.', 400);
  }

  const isPhysical = String(order.product_type || '').toLowerCase() === 'physical';
  if (isPhysical) {
    await db.batch([
      db
        .prepare(`
          UPDATE seller_orders
          SET status = 'PROCESSING', payment_method = 'ALIPAY_DIRECT', payment_channel = 'DIRECT_ALIPAY',
              gateway_trans_id = ?, updated_at = ?
          WHERE id = ?
        `)
        .bind(tx.gateway_trans_id, nowIso, order.id),
      db
        .prepare(`
          UPDATE seller_alipay_transactions
          SET status = 'RESOLVED_DELIVERED', order_id = ?, seller_resolution_note = ?, resolved_at = ?
          WHERE id = ? AND shop_id = ?
        `)
        .bind(order.id, note?.trim() || 'Chủ shop đã xác nhận giao đơn vật lý bù.', nowIso, tx.id, sellerId),
    ]);
    return {
      success: true,
      status: 'RESOLVED_DELIVERED',
      orderId: order.id,
      message: 'Đã xác nhận giao đơn hàng vật lý cho khách.',
    };
  }

  let plainCode = typeof manualCode === 'string' ? manualCode.trim() : '';
  const reservedCode = isPendingManualCode
    ? await db
        .prepare("SELECT id, code_encrypted FROM seller_codes WHERE order_id = ? AND status = 'RESERVED' AND deleted_at IS NULL LIMIT 1")
        .bind(order.id)
        .first<{ id: string; code_encrypted: string }>()
    : null;
  let pickedCodeId = reservedCode?.id ?? null;

  if (!plainCode) {
    if (!reservedCode && Number(order.is_affiliate_order || 0) === 1) {
      throw new SellerGatewayConfigError(
        'AFFILIATE_EXPIRED_CANNOT_AUTO_PICK',
        'Đơn Liên Shop quá hạn cần tạo đơn mới hoặc hoàn tiền.',
        400
      );
    }
    const stockCode =
      reservedCode ??
      (await db
        .prepare(
          "SELECT id, code_encrypted FROM seller_codes WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1"
        )
        .bind(order.product_id, sellerId)
        .first<{ id: string; code_encrypted: string }>());
    if (!stockCode) {
      throw new SellerGatewayConfigError(
        'OUT_OF_STOCK',
        'Kho mã sản phẩm đã hết. Vui lòng nhập mã bù thủ công hoặc đánh dấu hoàn tiền.',
        400
      );
    }
    const { decryptCode } = await import('./marketplace_service');
    if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
      throw new SellerGatewayConfigError(
        'SERVER_MISCONFIGURED',
        'Thiếu khóa MARKETPLACE_CODE_KEY để giải mã tự động.',
        500
      );
    }
    plainCode = await decryptCode(stockCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
    pickedCodeId = stockCode.id;
  }

  const holdUntil = new Date(Date.now() + (Number(order.warranty_hours) || 48) * 3600 * 1000).toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(`
        UPDATE seller_orders
        SET status = 'PAID',
            code_id = COALESCE(?, code_id),
            delivered_code = ?,
            payment_method = 'ALIPAY_DIRECT',
            payment_channel = 'DIRECT_ALIPAY',
            gateway_trans_id = ?,
            pending_manual_code = 0,
            hold_until = COALESCE(?, hold_until),
            updated_at = ?
        WHERE id = ?
      `)
      .bind(pickedCodeId, plainCode, tx.gateway_trans_id, holdUntil, nowIso, order.id),
    db
      .prepare(`
        UPDATE seller_alipay_transactions
        SET status = 'RESOLVED_DELIVERED',
            order_id = ?,
            seller_resolution_note = ?,
            resolved_at = ?
        WHERE id = ? AND shop_id = ?
      `)
      .bind(order.id, note?.trim() || 'Chủ shop đã giao mã bù thành công cho giao dịch Alipay.', nowIso, tx.id, sellerId),
  ];
  if (pickedCodeId) {
    stmts.push(
      db
        .prepare(`
          UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
          WHERE (status = 'IN_STOCK' OR (status = 'RESERVED' AND order_id = ?)) AND id = ?
        `)
        .bind(order.id, nowIso, nowIso, order.id, pickedCodeId)
    );
  }
  await db.batch(stmts);
  return {
    success: true,
    status: 'RESOLVED_DELIVERED',
    orderId: order.id,
    message: 'Đã giao mã bù cho khách hàng và đóng giao dịch ngoại lệ Alipay.',
  };
}
