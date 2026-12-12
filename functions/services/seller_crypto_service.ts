/**
 * Seller Direct Crypto Gateway Service (CRYPTO_DIRECT)
 * - Hỗ trợ 3 nhà cung cấp chính thức: NOWPAYMENTS | OXAPAY | BINANCE_PAY
 * - Zero Platform Custody: tiền vào thẳng tài khoản merchant / ví nhận của Shop
 * - 100% Web Crypto API thuần (HMAC-SHA512 canonical sort / raw body, RSASSA-PKCS1-v1_5 SHA-512)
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

export type CryptoGatewayProvider = 'NOWPAYMENTS' | 'OXAPAY' | 'BINANCE_PAY';

export const ALLOWED_CRYPTO_HOSTS = new Set<string>([
  'api.nowpayments.io',
  'api-sandbox.nowpayments.io',
  'api.oxapay.com',
  'bpay.binanceapi.com',
]);

export const DEFAULT_CRYPTO_ACCEPTED_CURRENCIES = ['USDTTRC20', 'USDTBEP20', 'USDTSOL', 'USDC', 'BTC'];

export interface SellerCryptoConfigRow {
  seller_id: string;
  shop_id: string;
  provider: CryptoGatewayProvider | string;
  merchant_id: string;
  api_key_encrypted?: string | null;
  api_key_prefix?: string | null;
  ipn_secret_encrypted?: string | null;
  ipn_secret_prefix?: string | null;
  public_key_encrypted?: string | null;
  public_key_prefix?: string | null;
  accepted_currencies: string;
  settlement_currency: string;
  min_order_usd: number;
  underpaid_tolerance_pct: number;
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

const _cryptoSchemaVerifiedDbs = new WeakSet<object>();

export async function ensureSellerCryptoSchema(db: D1Database): Promise<void> {
  if (!db) return;
  if (typeof db === 'object' && _cryptoSchemaVerifiedDbs.has(db)) return;
  await ensureMarketplaceSchema(db);
  try {
    const exists = await db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'seller_crypto_config' LIMIT 1")
      .first<any>();
    if (exists) {
      if (typeof db === 'object') _cryptoSchemaVerifiedDbs.add(db);
      return;
    }
  } catch {}

  const ddlStmts = [
    `CREATE TABLE IF NOT EXISTS seller_crypto_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      merchant_id TEXT NOT NULL DEFAULT '',
      api_key_encrypted TEXT DEFAULT NULL,
      api_key_prefix TEXT DEFAULT NULL,
      ipn_secret_encrypted TEXT DEFAULT NULL,
      ipn_secret_prefix TEXT DEFAULT NULL,
      public_key_encrypted TEXT DEFAULT NULL,
      public_key_prefix TEXT DEFAULT NULL,
      accepted_currencies TEXT NOT NULL DEFAULT 'USDTTRC20,USDTBEP20,USDTSOL,USDC,BTC',
      settlement_currency TEXT NOT NULL DEFAULT 'USD',
      min_order_usd REAL NOT NULL DEFAULT 2.0,
      underpaid_tolerance_pct REAL NOT NULL DEFAULT 0.0,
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
    `CREATE TABLE IF NOT EXISTS seller_crypto_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      amount_usd_cents INTEGER NOT NULL DEFAULT 0,
      fx_rate_vnd_per_usd REAL NOT NULL DEFAULT 25500,
      fx_spread_pct REAL NOT NULL DEFAULT 0.5,
      pay_currency TEXT NOT NULL DEFAULT 'USDTTRC20',
      pay_amount_crypto TEXT DEFAULT NULL,
      pay_address TEXT DEFAULT NULL,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      provider_payment_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    'CREATE INDEX IF NOT EXISTS idx_scps_expires ON seller_crypto_payment_sessions(expires_at);',
    `CREATE TABLE IF NOT EXISTS seller_crypto_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      provider TEXT NOT NULL DEFAULT 'NOWPAYMENTS',
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      expected_usd_cents INTEGER NOT NULL DEFAULT 0,
      paid_usd_cents INTEGER NOT NULL DEFAULT 0,
      pay_currency TEXT DEFAULT NULL,
      pay_amount_crypto TEXT DEFAULT NULL,
      tx_hash TEXT DEFAULT NULL,
      gateway_trans_id TEXT NOT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      resolved_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(provider, gateway_trans_id)
    );`,
    'CREATE INDEX IF NOT EXISTS idx_sct_shop_time ON seller_crypto_transactions(shop_id, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_sct_order ON seller_crypto_transactions(order_id);',
  ];
  for (const sql of ddlStmts) {
    await db.prepare(sql).run().catch(() => {});
  }
  if (typeof db === 'object') _cryptoSchemaVerifiedDbs.add(db);
}

export function normalizeCryptoProvider(raw: unknown): CryptoGatewayProvider {
  const upper = String(raw || '').toUpperCase().trim();
  if (upper === 'OXAPAY') return 'OXAPAY';
  if (upper === 'BINANCE_PAY') return 'BINANCE_PAY';
  return 'NOWPAYMENTS';
}

export function parseAcceptedCurrencies(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw
      .map((item) => String(item || '').toUpperCase().trim().replace(/[^A-Z0-9_-]/g, ''))
      .filter(Boolean);
    return cleaned.length > 0 ? Array.from(new Set(cleaned)).slice(0, 12) : [...DEFAULT_CRYPTO_ACCEPTED_CURRENCIES];
  }
  const str = String(raw || '').trim();
  if (!str) return [...DEFAULT_CRYPTO_ACCEPTED_CURRENCIES];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return parseAcceptedCurrencies(parsed);
    } catch {}
  }
  const list = str
    .split(/[\s,;]+/)
    .map((s) => s.toUpperCase().trim().replace(/[^A-Z0-9_-]/g, ''))
    .filter(Boolean);
  return list.length > 0 ? Array.from(new Set(list)).slice(0, 12) : [...DEFAULT_CRYPTO_ACCEPTED_CURRENCIES];
}

export function assertOfficialCryptoUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SellerGatewayConfigError('SSRF_BLOCKED_URL', 'URL cổng Crypto không hợp lệ.', 400);
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_CRYPTO_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new SellerGatewayConfigError(
      'SSRF_HOST_NOT_ALLOWED',
      `Host "${parsed.hostname}" không nằm trong Official Crypto Host Allowlist.`,
      400
    );
  }
  return parsed;
}

export function canonicalSortJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalSortJson(item));
  }
  if (value !== null && typeof value === 'object') {
    const src = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(src).sort()) {
      const v = src[key];
      if (v !== undefined) {
        sorted[key] = canonicalSortJson(v);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalSortJsonString(value: unknown): string {
  return JSON.stringify(canonicalSortJson(value));
}

export async function hmacSha512Hex(rawData: string, secretKey: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawData));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function normalizeCryptoSpkiPublicKeyPem(rawKey: string): string {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) {
    throw new SellerGatewayConfigError('INVALID_PUBLIC_KEY', 'Public Key không được để trống.', 400);
  }
  if (/BEGIN RSA PUBLIC KEY/i.test(trimmed)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_SPKI',
      'Web Crypto yêu cầu Public Key định dạng X.509 SPKI (BEGIN PUBLIC KEY).',
      400
    );
  }
  const cleanB64 = trimmed
    .replace(/-----BEGIN [^-]+-----/gi, '')
    .replace(/-----END [^-]+-----/gi, '')
    .replace(/\s+/g, '');
  if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_SPKI',
      'Định dạng Public Key Base64 / PEM không hợp lệ.',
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

function pemToDerBytes(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/gi, '')
    .replace(/-----END [^-]+-----/gi, '')
    .replace(/\s+/g, '');
  return base64ToUint8Array(body);
}

export async function validateCryptoSpkiPublicKey(rawKey: string): Promise<string> {
  const normalizedPem = normalizeCryptoSpkiPublicKeyPem(rawKey);
  try {
    const der = pemToDerBytes(normalizedPem);
    await crypto.subtle.importKey(
      'spki',
      der,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
      false,
      ['verify']
    );
    return normalizedPem;
  } catch {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_SPKI',
      'Public Key RSA-SHA512 không đúng chuẩn X.509 SPKI PEM.',
      400
    );
  }
}

export async function verifyBinancePayRsaSha512(params: {
  timestamp: string;
  nonce: string;
  rawBody: string;
  signatureBase64: string;
  publicKeyPem: string;
}): Promise<boolean> {
  const { timestamp, nonce, rawBody, signatureBase64, publicKeyPem } = params;
  if (!timestamp || !nonce || !signatureBase64 || !publicKeyPem) return false;
  try {
    const normalizedPem = normalizeCryptoSpkiPublicKeyPem(publicKeyPem);
    const spkiDer = pemToDerBytes(normalizedPem);
    const key = await crypto.subtle.importKey(
      'spki',
      spkiDer,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-512' },
      false,
      ['verify']
    );
    const payloadStr = `${timestamp}\n${nonce}\n${rawBody}\n`;
    const sigBytes = base64ToUint8Array(signatureBase64.trim());
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      sigBytes,
      new TextEncoder().encode(payloadStr)
    );
  } catch {
    return false;
  }
}

export async function verifyCryptoWebhookSignature(params: {
  cfg: SellerCryptoConfigRow;
  secretKeyMaster?: string;
  headers: Headers;
  rawBodyText: string;
  parsedPayload: Record<string, any>;
}): Promise<boolean> {
  const { cfg, secretKeyMaster, headers, rawBodyText, parsedPayload } = params;
  const provider = normalizeCryptoProvider(cfg.provider);

  if (provider === 'NOWPAYMENTS') {
    const incomingSig = String(headers.get('x-nowpayments-sig') || '').trim().toLowerCase();
    if (!incomingSig || !cfg.ipn_secret_encrypted) return false;
    const ipnSecret = await decryptGatewaySecret(cfg.ipn_secret_encrypted, secretKeyMaster);
    const canonical = canonicalSortJsonString(parsedPayload);
    const expectedSig = (await hmacSha512Hex(canonical, ipnSecret)).toLowerCase();
    return timingSafeEqualStr(incomingSig, expectedSig);
  }

  if (provider === 'OXAPAY') {
    const incomingHmac = String(headers.get('hmac') || '').trim().toLowerCase();
    const encryptedSecret = cfg.ipn_secret_encrypted || cfg.api_key_encrypted;
    if (!incomingHmac || !encryptedSecret) return false;
    const secret = await decryptGatewaySecret(encryptedSecret, secretKeyMaster);
    const expectedHmac = (await hmacSha512Hex(rawBodyText, secret)).toLowerCase();
    return timingSafeEqualStr(incomingHmac, expectedHmac);
  }

  // BINANCE_PAY
  const sigB64 = String(headers.get('BinancePay-Signature') || headers.get('binancepay-signature') || '').trim();
  const timestamp = String(headers.get('BinancePay-Timestamp') || headers.get('binancepay-timestamp') || '').trim();
  const nonce = String(headers.get('BinancePay-Nonce') || headers.get('binancepay-nonce') || '').trim();
  if (!sigB64 || !timestamp || !nonce || !cfg.public_key_encrypted) return false;
  const publicKeyPem = await decryptGatewaySecret(cfg.public_key_encrypted, secretKeyMaster);
  return verifyBinancePayRsaSha512({
    timestamp,
    nonce,
    rawBody: rawBodyText,
    signatureBase64: sigB64,
    publicKeyPem,
  });
}

export function getCryptoMinOrderUsd(cfg?: SellerCryptoConfigRow | null): number {
  const raw = Number(cfg?.min_order_usd ?? 2.0);
  if (!Number.isFinite(raw) || raw < 1) return 2.0;
  return Math.round(raw * 100) / 100;
}

export function evaluateSellerCryptoEligibility(params: {
  cryptoConfig?: SellerCryptoConfigRow | null;
  marketplaceConfig: MarketplaceConfig;
  isAffiliate?: boolean;
  wholesaleNeededCore?: number;
  sellerOwnerCoreBalance?: number;
}): { eligible: boolean; reason?: string } {
  const {
    cryptoConfig,
    marketplaceConfig,
    isAffiliate = false,
    wholesaleNeededCore = 0,
    sellerOwnerCoreBalance = 0,
  } = params;
  if (marketplaceConfig.direct_crypto_global_enabled === false) {
    return { eligible: false, reason: 'GLOBAL_DIRECT_CRYPTO_DISABLED' };
  }
  if (!cryptoConfig || Number(cryptoConfig.is_active) !== 1) {
    return { eligible: false, reason: 'SELLER_CRYPTO_NOT_ENABLED' };
  }
  if (Number(cryptoConfig.admin_locked) === 1) {
    return { eligible: false, reason: 'SELLER_CRYPTO_ADMIN_LOCKED' };
  }
  const provider = normalizeCryptoProvider(cryptoConfig.provider);
  if (!cryptoConfig.api_key_encrypted) {
    return { eligible: false, reason: 'SELLER_CRYPTO_INCOMPLETE_CREDENTIALS' };
  }
  if (provider === 'NOWPAYMENTS' && !cryptoConfig.ipn_secret_encrypted) {
    return { eligible: false, reason: 'SELLER_CRYPTO_MISSING_IPN_SECRET' };
  }
  if (provider === 'BINANCE_PAY' && (!cryptoConfig.ipn_secret_encrypted || !cryptoConfig.public_key_encrypted)) {
    return { eligible: false, reason: 'SELLER_CRYPTO_MISSING_BINANCE_KEYS' };
  }
  if (isAffiliate && wholesaleNeededCore > 0 && sellerOwnerCoreBalance < wholesaleNeededCore) {
    return { eligible: false, reason: 'SELLER_INSUFFICIENT_CORE_WHOLESALE_RESERVE' };
  }
  return { eligible: true };
}

export function getCryptoProviderCreateEndpoint(provider: CryptoGatewayProvider, environment?: string): string {
  const isProd = String(environment || 'sandbox').toLowerCase() === 'production';
  if (provider === 'OXAPAY') {
    return 'https://api.oxapay.com/merchants/request';
  }
  if (provider === 'BINANCE_PAY') {
    return 'https://bpay.binanceapi.com/binancepay/openapi/v3/order';
  }
  return isProd
    ? 'https://api.nowpayments.io/v1/invoice'
    : 'https://api-sandbox.nowpayments.io/v1/invoice';
}

async function safeCryptoFetch(
  urlStr: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const url = assertOfficialCryptoUrl(urlStr);
  const res = await fetchImpl(url.toString(), {
    ...init,
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (res.status >= 300 && res.status < 400) {
    throw new SellerGatewayConfigError(
      'SSRF_REDIRECT_BLOCKED',
      `Từ chối phản hồi chuyển hướng (HTTP ${res.status}) từ cổng Crypto.`,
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

function generateNonce(len = 32): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

export async function createCryptoPaymentSession(params: {
  cfg: SellerCryptoConfigRow;
  secretKeyMaster?: string;
  orderId: string;
  amountVnd: number;
  amountUsdCents: number;
  payCurrency?: string;
  orderDescription: string;
  redirectUrl: string;
  ipnUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  provider: CryptoGatewayProvider;
  payUrl?: string;
  qrCodeUrl?: string;
  deeplink?: string;
  payAddress?: string;
  payAmountCrypto?: string;
  payCurrency?: string;
  providerPaymentId?: string;
  message?: string;
}> {
  const {
    cfg,
    secretKeyMaster,
    orderId,
    amountUsdCents,
    payCurrency,
    orderDescription,
    redirectUrl,
    ipnUrl,
    fetchImpl = fetch,
  } = params;
  const provider = normalizeCryptoProvider(cfg.provider);
  const minUsd = getCryptoMinOrderUsd(cfg);
  const minCents = Math.round(minUsd * 100);
  if (!Number.isFinite(amountUsdCents) || amountUsdCents < minCents) {
    throw new SellerGatewayConfigError(
      'CRYPTO_MIN_AMOUNT',
      `Cổng Crypto yêu cầu giá trị đơn hàng tối thiểu $${minUsd.toFixed(2)} USD.`,
      400
    );
  }
  if (!cfg.api_key_encrypted) {
    throw new SellerGatewayConfigError('CRYPTO_NOT_CONFIGURED', 'Gian hàng chưa cấu hình API Key Crypto.', 400);
  }

  const apiKey = await decryptGatewaySecret(cfg.api_key_encrypted, secretKeyMaster);
  const acceptedList = parseAcceptedCurrencies(cfg.accepted_currencies);
  const chosenCurrency = String(payCurrency || acceptedList[0] || 'USDTTRC20')
    .toUpperCase()
    .trim();
  const amountUsdMajor = Number((amountUsdCents / 100).toFixed(2));
  const endpoint = getCryptoProviderCreateEndpoint(provider, cfg.environment);

  try {
    if (provider === 'NOWPAYMENTS') {
      const payload: Record<string, any> = {
        price_amount: amountUsdMajor,
        price_currency: 'usd',
        order_id: orderId,
        order_description: orderDescription.slice(0, 120),
        ipn_callback_url: ipnUrl,
        success_url: redirectUrl,
        cancel_url: redirectUrl,
      };
      if (chosenCurrency) {
        payload.pay_currency = chosenCurrency.toLowerCase();
      }
      const res = await safeCryptoFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-api-key': apiKey,
          },
          body: JSON.stringify(payload),
        },
        fetchImpl
      );
      const payUrl = String(res.data?.invoice_url || res.data?.payment_url || res.data?.pay_url || '').trim();
      if (!res.ok || !payUrl) {
        return {
          success: false,
          provider,
          message: res.data?.message || `NOWPayments từ chối khởi tạo hóa đơn (HTTP ${res.status}).`,
        };
      }
      return {
        success: true,
        provider,
        payUrl,
        qrCodeUrl: res.data?.qr_code_url ? String(res.data.qr_code_url) : undefined,
        payAddress: res.data?.pay_address ? String(res.data.pay_address) : undefined,
        payAmountCrypto: res.data?.pay_amount !== undefined ? String(res.data.pay_amount) : undefined,
        payCurrency: res.data?.pay_currency ? String(res.data.pay_currency).toUpperCase() : chosenCurrency,
        providerPaymentId: res.data?.id || res.data?.payment_id ? String(res.data.id || res.data.payment_id) : undefined,
      };
    }

    if (provider === 'OXAPAY') {
      const payload: Record<string, any> = {
        merchant: apiKey,
        amount: amountUsdMajor,
        currency: 'USD',
        lifeTime: 30,
        feePaidByPayer: 0,
        underPaidCover: Math.min(0.5, Math.max(0, Number(cfg.underpaid_tolerance_pct || 0))),
        callbackUrl: ipnUrl,
        returnUrl: redirectUrl,
        description: orderDescription.slice(0, 120),
        orderId,
      };
      if (chosenCurrency) {
        payload.payCurrency = chosenCurrency;
      }
      const res = await safeCryptoFetch(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(payload),
        },
        fetchImpl
      );
      const payUrl = String(res.data?.payLink || '').trim();
      if (!res.ok || Number(res.data?.result) !== 100 || !payUrl) {
        return {
          success: false,
          provider,
          message: res.data?.message || `OxaPay từ chối khởi tạo hóa đơn (HTTP ${res.status}, result=${res.data?.result}).`,
        };
      }
      return {
        success: true,
        provider,
        payUrl,
        qrCodeUrl: res.data?.qrCode ? String(res.data.qrCode) : undefined,
        payAddress: res.data?.address ? String(res.data.address) : undefined,
        payAmountCrypto: res.data?.payAmount !== undefined ? String(res.data.payAmount) : undefined,
        payCurrency: res.data?.payCurrency ? String(res.data.payCurrency).toUpperCase() : chosenCurrency,
        providerPaymentId: res.data?.trackId ? String(res.data.trackId) : undefined,
      };
    }

    // BINANCE_PAY
    if (!cfg.ipn_secret_encrypted) {
      throw new SellerGatewayConfigError('CRYPTO_NOT_CONFIGURED', 'Binance Pay yêu cầu API Secret Key.', 400);
    }
    const apiSecret = await decryptGatewaySecret(cfg.ipn_secret_encrypted, secretKeyMaster);
    const timestamp = String(Date.now());
    const nonce = generateNonce(32);
    const merchantTradeNo = orderId.replace(/[^A-Za-z0-9]/g, '').slice(0, 32);
    const bpBody = JSON.stringify({
      env: { terminalType: 'WEB' },
      merchantTradeNo,
      orderAmount: amountUsdMajor,
      currency: 'USDT',
      description: orderDescription.slice(0, 120),
      returnUrl: redirectUrl,
      cancelUrl: redirectUrl,
      webhookUrl: ipnUrl,
    });
    const signPayload = `${timestamp}\n${nonce}\n${bpBody}\n`;
    const signature = (await hmacSha512Hex(signPayload, apiSecret)).toUpperCase();

    const res = await safeCryptoFetch(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'BinancePay-Timestamp': timestamp,
          'BinancePay-Nonce': nonce,
          'BinancePay-Certificate-SN': apiKey,
          'BinancePay-Signature': signature,
        },
        body: bpBody,
      },
      fetchImpl
    );
    const bpData = res.data?.data || {};
    const payUrl = String(bpData.checkoutUrl || bpData.universalUrl || '').trim();
    if (!res.ok || res.data?.status !== 'SUCCESS' || !payUrl) {
      return {
        success: false,
        provider,
        message: res.data?.errorMessage || res.data?.message || `Binance Pay từ chối tạo đơn (HTTP ${res.status}).`,
      };
    }
    return {
      success: true,
      provider,
      payUrl,
      qrCodeUrl: bpData.qrcodeLink ? String(bpData.qrcodeLink) : undefined,
      deeplink: bpData.universalUrl ? String(bpData.universalUrl) : undefined,
      payCurrency: 'USDT',
      payAmountCrypto: amountUsdMajor.toFixed(2),
      providerPaymentId: bpData.prepayId ? String(bpData.prepayId) : undefined,
    };
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) throw err;
    return {
      success: false,
      provider,
      message: `Lỗi kết nối cổng Crypto (${provider}): ${err?.message || 'Timeout'}`,
    };
  }
}

export async function testCryptoConnection(params: {
  cfg: SellerCryptoConfigRow;
  secretKeyMaster?: string;
  livePing?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  provider: CryptoGatewayProvider;
  environment: string;
  livePing: boolean;
  signaturePreview: string;
  message: string;
}> {
  const { cfg, secretKeyMaster, livePing = false, fetchImpl = fetch } = params;
  const provider = normalizeCryptoProvider(cfg.provider);
  if (!cfg.api_key_encrypted) {
    throw new SellerGatewayConfigError('CRYPTO_NOT_CONFIGURED', 'Vui lòng lưu API Key trước khi kiểm tra kết nối.', 400);
  }
  const apiKey = await decryptGatewaySecret(cfg.api_key_encrypted, secretKeyMaster);
  const ipnSecret = cfg.ipn_secret_encrypted
    ? await decryptGatewaySecret(cfg.ipn_secret_encrypted, secretKeyMaster)
    : apiKey;
  if (provider === 'BINANCE_PAY') {
    if (!cfg.ipn_secret_encrypted || !cfg.public_key_encrypted) {
      throw new SellerGatewayConfigError(
        'CRYPTO_NOT_CONFIGURED',
        'Binance Pay yêu cầu đủ API Key, API Secret và Binance Public Key.',
        400
      );
    }
    const pubPem = await decryptGatewaySecret(cfg.public_key_encrypted, secretKeyMaster);
    await validateCryptoSpkiPublicKey(pubPem);
  }

  const testSig = await hmacSha512Hex(`universal_mall_ping:${cfg.seller_id}:${Date.now()}`, ipnSecret);
  const signaturePreview = `${testSig.slice(0, 8)}...${testSig.slice(-6)}`;

  if (livePing) {
    if (provider === 'NOWPAYMENTS') {
      const base =
        String(cfg.environment || 'sandbox').toLowerCase() === 'production'
          ? 'https://api.nowpayments.io'
          : 'https://api-sandbox.nowpayments.io';
      const res = await safeCryptoFetch(
        `${base}/v1/currencies`,
        {
          method: 'GET',
          headers: { 'x-api-key': apiKey, Accept: 'application/json' },
        },
        fetchImpl
      );
      if (!res.ok) {
        throw new SellerGatewayConfigError(
          'CRYPTO_PING_FAILED',
          res.data?.message || `NOWPayments trả lỗi HTTP ${res.status} khi kiểm tra API Key.`,
          400
        );
      }
    } else if (provider === 'OXAPAY') {
      const res = await safeCryptoFetch(
        'https://api.oxapay.com/merchants/allowedCoins',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ merchant: apiKey }),
        },
        fetchImpl
      );
      if (!res.ok || (res.data?.result !== undefined && Number(res.data.result) !== 100)) {
        throw new SellerGatewayConfigError(
          'CRYPTO_PING_FAILED',
          res.data?.message || `OxaPay trả lỗi HTTP ${res.status} khi kiểm tra Merchant API.`,
          400
        );
      }
    } else {
      const timestamp = String(Date.now());
      const nonce = generateNonce(32);
      const bodyStr = JSON.stringify({ wallet: 'FUNDING_WALLET' });
      const sig = (await hmacSha512Hex(`${timestamp}\n${nonce}\n${bodyStr}\n`, ipnSecret)).toUpperCase();
      const res = await safeCryptoFetch(
        'https://bpay.binanceapi.com/binancepay/openapi/v2/balance',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'BinancePay-Timestamp': timestamp,
            'BinancePay-Nonce': nonce,
            'BinancePay-Certificate-SN': apiKey,
            'BinancePay-Signature': sig,
          },
          body: bodyStr,
        },
        fetchImpl
      );
      if (!res.ok || res.data?.status !== 'SUCCESS') {
        throw new SellerGatewayConfigError(
          'CRYPTO_PING_FAILED',
          res.data?.errorMessage || res.data?.message || `Binance Pay từ chối kết nối (HTTP ${res.status}).`,
          400
        );
      }
    }
  }

  return {
    success: true,
    provider,
    environment: cfg.environment === 'production' ? 'production' : 'sandbox',
    livePing,
    signaturePreview,
    message: livePing
      ? `Kết nối trực tiếp ${provider} thành công!`
      : `Giải mã AES-256-GCM và kiểm tra chữ ký ${provider} thành công.`,
  };
}

interface ParsedCryptoWebhookEvent {
  provider: CryptoGatewayProvider;
  orderRef: string;
  gatewayTransId: string;
  normalizedState: 'PAID' | 'UNDERPAID' | 'PENDING' | 'EXPIRED' | 'FAILED';
  paidUsdCents: number;
  payCurrency: string;
  payAmountCrypto: string | null;
  txHash: string | null;
  rawStatus: string;
}

function parseCryptoWebhookPayload(
  provider: CryptoGatewayProvider,
  payload: Record<string, any>
): ParsedCryptoWebhookEvent {
  if (provider === 'NOWPAYMENTS') {
    const rawStatus = String(payload.payment_status || '').toLowerCase().trim();
    const orderRef = String(payload.order_id || '').trim().toUpperCase();
    const gatewayTransId = String(payload.payment_id || payload.invoice_id || payload.id || `NPTX_${Date.now()}`).trim();
    const payCurrency = String(payload.pay_currency || '').toUpperCase().trim();
    const payAmountCrypto =
      payload.actually_paid !== undefined
        ? String(payload.actually_paid)
        : payload.pay_amount !== undefined
          ? String(payload.pay_amount)
          : null;
    const txHash = payload.payin_hash || payload.txid || payload.tx_hash || null;

    let paidUsdCents = 0;
    if (payload.paid_usd_cents !== undefined && Number.isFinite(Number(payload.paid_usd_cents))) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.paid_usd_cents)));
    } else if (
      payload.outcome_amount !== undefined &&
      String(payload.outcome_currency || '').toLowerCase() === 'usd' &&
      Number.isFinite(Number(payload.outcome_amount))
    ) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.outcome_amount) * 100));
    } else if (payload.actually_paid_at_fiat !== undefined && Number.isFinite(Number(payload.actually_paid_at_fiat))) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.actually_paid_at_fiat) * 100));
    } else if (
      Number(payload.actually_paid) > 0 &&
      Number(payload.pay_amount) > 0 &&
      Number(payload.price_amount) > 0
    ) {
      const actuallyPaid = Number(payload.actually_paid);
      const payAmt = Number(payload.pay_amount);
      const priceUsd = Number(payload.price_amount);
      paidUsdCents =
        actuallyPaid >= payAmt
          ? Math.round(priceUsd * 100)
          : Math.floor((actuallyPaid / payAmt) * priceUsd * 100);
    } else if ((rawStatus === 'finished' || rawStatus === 'confirmed') && Number(payload.price_amount) > 0) {
      paidUsdCents = Math.round(Number(payload.price_amount) * 100);
    }

    let normalizedState: ParsedCryptoWebhookEvent['normalizedState'] = 'PENDING';
    if (rawStatus === 'finished' || rawStatus === 'confirmed') {
      normalizedState = 'PAID';
    } else if (rawStatus === 'partially_paid') {
      normalizedState = 'UNDERPAID';
    } else if (rawStatus === 'expired') {
      normalizedState = 'EXPIRED';
    } else if (rawStatus === 'failed' || rawStatus === 'refunded') {
      normalizedState = 'FAILED';
    }

    return {
      provider,
      orderRef,
      gatewayTransId,
      normalizedState,
      paidUsdCents,
      payCurrency,
      payAmountCrypto,
      txHash: txHash ? String(txHash) : null,
      rawStatus,
    };
  }

  if (provider === 'OXAPAY') {
    const rawStatus = String(payload.status || '').toLowerCase().trim();
    const orderRef = String(payload.orderId || payload.order_id || '').trim().toUpperCase();
    const gatewayTransId = String(payload.trackId || payload.txID || payload.id || `OXATX_${Date.now()}`).trim();
    const payCurrency = String(payload.payCurrency || payload.currency || '').toUpperCase().trim();
    const payAmountCrypto =
      payload.receivedAmount !== undefined
        ? String(payload.receivedAmount)
        : payload.payAmount !== undefined
          ? String(payload.payAmount)
          : null;
    const txHash = payload.txID || payload.txHash || payload.tx_hash || null;

    let paidUsdCents = 0;
    if (payload.paid_usd_cents !== undefined && Number.isFinite(Number(payload.paid_usd_cents))) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.paid_usd_cents)));
    } else if (Number(payload.amount) > 0 && String(payload.currency || 'USD').toUpperCase() === 'USD') {
      const baseAmt = Number(payload.amount);
      if (Number(payload.payAmount) > 0 && payload.receivedAmount !== undefined) {
        const rec = Number(payload.receivedAmount);
        const exp = Number(payload.payAmount);
        paidUsdCents = rec >= exp ? Math.round(baseAmt * 100) : Math.floor((rec / exp) * baseAmt * 100);
      } else {
        paidUsdCents = Math.round(baseAmt * 100);
      }
    } else if (Number(payload.price) > 0) {
      paidUsdCents = Math.round(Number(payload.price) * 100);
    }

    let normalizedState: ParsedCryptoWebhookEvent['normalizedState'] = 'PENDING';
    if (rawStatus === 'paid') {
      normalizedState = 'PAID';
    } else if (rawStatus === 'underpaid' || rawStatus === 'partially_paid') {
      normalizedState = 'UNDERPAID';
    } else if (rawStatus === 'expired') {
      normalizedState = 'EXPIRED';
    } else if (rawStatus === 'failed' || rawStatus === 'canceled' || rawStatus === 'cancelled') {
      normalizedState = 'FAILED';
    }

    return {
      provider,
      orderRef,
      gatewayTransId,
      normalizedState,
      paidUsdCents,
      payCurrency,
      payAmountCrypto,
      txHash: txHash ? String(txHash) : null,
      rawStatus,
    };
  }

  // BINANCE_PAY
  let bpData: Record<string, any> = {};
  if (typeof payload.data === 'string') {
    try {
      bpData = JSON.parse(payload.data);
    } catch {
      bpData = {};
    }
  } else if (payload.data && typeof payload.data === 'object') {
    bpData = payload.data;
  }
  const rawStatus = String(payload.bizStatus || bpData.status || '').toUpperCase().trim();
  const orderRef = String(bpData.merchantTradeNo || bpData.orderId || payload.order_id || '').trim().toUpperCase();
  const gatewayTransId = String(
    payload.bizIdStr || payload.bizId || bpData.prepayId || bpData.transactionId || `BPTX_${Date.now()}`
  ).trim();
  const payCurrency = String(bpData.currency || 'USDT').toUpperCase().trim();
  const orderAmt = Number(bpData.orderAmount ?? bpData.totalFee ?? payload.orderAmount ?? 0);
  const paidUsdCents =
    payload.paid_usd_cents !== undefined && Number.isFinite(Number(payload.paid_usd_cents))
      ? Math.max(0, Math.round(Number(payload.paid_usd_cents)))
      : Number.isFinite(orderAmt) && orderAmt > 0
        ? Math.round(orderAmt * 100)
        : 0;

  let normalizedState: ParsedCryptoWebhookEvent['normalizedState'] = 'PENDING';
  if (rawStatus === 'PAY_SUCCESS' || rawStatus === 'PAID') {
    normalizedState = 'PAID';
  } else if (rawStatus === 'PAY_EXPIRED' || rawStatus === 'EXPIRED') {
    normalizedState = 'EXPIRED';
  } else if (rawStatus === 'PAY_CLOSED' || rawStatus === 'FAILED') {
    normalizedState = 'FAILED';
  }

  return {
    provider,
    orderRef,
    gatewayTransId,
    normalizedState,
    paidUsdCents,
    payCurrency,
    payAmountCrypto: Number.isFinite(orderAmt) && orderAmt > 0 ? String(orderAmt) : null,
    txHash: bpData.transactionId ? String(bpData.transactionId) : payload.bizIdStr ? String(payload.bizIdStr) : null,
    rawStatus,
  };
}

export async function processCryptoIpnWebhook(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  cfg: SellerCryptoConfigRow;
  payload: Record<string, any>;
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
    | 'UNDERPAID';
  message: string;
  gatewayTransId: string;
  gatewayFeeVnd: number;
  matchedOrderIds?: string[];
  deliveredCodes?: any[];
}> {
  const { db, env, cfg, payload, rawBodyText } = params;
  const sellerId = cfg.seller_id;
  const nowIso = new Date().toISOString();
  const provider = normalizeCryptoProvider(cfg.provider);
  const parsed = parseCryptoWebhookPayload(provider, payload);
  const { orderRef, gatewayTransId, normalizedState, paidUsdCents, payCurrency, payAmountCrypto, txHash, rawStatus } = parsed;
  const rawPayloadHash = await hashSecretSha256(rawBodyText || JSON.stringify(payload));

  const claimedTxId = `sctx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const initialTxStatus =
    normalizedState === 'FAILED'
      ? 'FAILED'
      : normalizedState === 'PENDING'
        ? 'WAITING'
        : 'PROCESSING';

  const claimRes: any = await db
    .prepare(`
      INSERT OR IGNORE INTO seller_crypto_transactions (
        id, order_id, parent_order_id, shop_id, buyer_member_id,
        provider, amount_vnd, expected_usd_cents, paid_usd_cents,
        pay_currency, pay_amount_crypto, tx_hash, gateway_trans_id,
        gateway_fee_vnd, status, exception_code, raw_payload_hash, seller_resolution_note, created_at
      ) VALUES (?, ?, NULL, ?, NULL, ?, 0, 0, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `)
    .bind(
      claimedTxId,
      orderRef || null,
      sellerId,
      provider,
      paidUsdCents,
      payCurrency || null,
      payAmountCrypto,
      txHash,
      gatewayTransId,
      initialTxStatus,
      normalizedState === 'FAILED' ? `CRYPTO_${rawStatus || 'FAILED'}` : null,
      rawPayloadHash,
      normalizedState === 'FAILED' ? `Crypto trả trạng thái ${rawStatus}` : null,
      nowIso
    )
    .run();

  const claimWon = Number(claimRes?.meta?.changes ?? claimRes?.changes ?? 0) > 0;
  let activeTxId = claimedTxId;

  if (!claimWon) {
    const existingTx = await db
      .prepare('SELECT id, status, gateway_fee_vnd FROM seller_crypto_transactions WHERE provider = ? AND gateway_trans_id = ? LIMIT 1')
      .bind(provider, gatewayTransId)
      .first<{ id: string; status: string; gateway_fee_vnd?: number }>();

    if (
      existingTx &&
      (existingTx.status === 'WAITING' || existingTx.status === 'CONFIRMING' || existingTx.status === 'PENDING') &&
      normalizedState !== 'PENDING'
    ) {
      const promoteRes: any = await db
        .prepare(`
          UPDATE seller_crypto_transactions
          SET status = ?, paid_usd_cents = ?, tx_hash = COALESCE(?, tx_hash), raw_payload_hash = ?
          WHERE id = ? AND status IN ('WAITING', 'CONFIRMING', 'PENDING')
        `)
        .bind(initialTxStatus, paidUsdCents, txHash, rawPayloadHash, existingTx.id)
        .run();
      if (Number(promoteRes?.meta?.changes ?? promoteRes?.changes ?? 0) === 1) {
        activeTxId = existingTx.id;
      } else {
        return {
          status: 'DUPLICATE_IDEMPOTENT',
          message: `Giao dịch Crypto ${gatewayTransId} đã được xử lý trước đó.`,
          gatewayTransId,
          gatewayFeeVnd: Number(existingTx.gateway_fee_vnd || 0),
        };
      }
    } else {
      if (normalizedState === 'FAILED' && existingTx?.status === 'FAILED') {
        return {
          status: 'GATEWAY_FAILED',
          message: `Giao dịch Crypto chưa thành công (${rawStatus}).`,
          gatewayTransId,
          gatewayFeeVnd: 0,
        };
      }
      return {
        status: 'DUPLICATE_IDEMPOTENT',
        message: `Giao dịch Crypto ${gatewayTransId} đã được xử lý trước đó.`,
        gatewayTransId,
        gatewayFeeVnd: Number(existingTx?.gateway_fee_vnd || 0),
      };
    }
  }

  if (normalizedState === 'PENDING') {
    return {
      status: 'PENDING_CONFIRMATION',
      message: `Giao dịch Crypto đang chờ xác nhận mạng lưới (${rawStatus || 'waiting'}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  if (normalizedState === 'FAILED') {
    return {
      status: 'GATEWAY_FAILED',
      message: `Giao dịch Crypto thất bại hoặc đã hủy (${rawStatus}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  // Match seller_orders for this shop
  let matchedOrders: any[] = [];
  if (orderRef) {
    const res = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE seller_id = ?
          AND (
            UPPER(COALESCE(shop_qr_group_code, '')) = ?
            OR UPPER(order_code) = ?
            OR UPPER(COALESCE(parent_order_id, '')) = ?
            OR UPPER(REPLACE(COALESCE(shop_qr_group_code, ''), '-', '')) = ?
          )
          AND deleted_at IS NULL
        ORDER BY created_at ASC
      `)
      .bind(sellerId, orderRef, orderRef, orderRef, orderRef.replace(/[^A-Z0-9]/g, ''))
      .all<any>();
    matchedOrders = res?.results || [];
  }

  const recordCryptoTx = async (p: {
    status: string;
    exceptionCode?: string | null;
    parentOrderId?: string | null;
    orderId?: string | null;
    buyerMemberId?: string | null;
    amountVnd?: number;
    expectedUsdCents?: number;
    feeVnd?: number;
    note?: string | null;
  }) => {
    await db
      .prepare(`
        UPDATE seller_crypto_transactions
        SET order_id = ?,
            parent_order_id = ?,
            buyer_member_id = ?,
            amount_vnd = ?,
            expected_usd_cents = ?,
            paid_usd_cents = ?,
            pay_currency = COALESCE(?, pay_currency),
            pay_amount_crypto = COALESCE(?, pay_amount_crypto),
            tx_hash = COALESCE(?, tx_hash),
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
        Math.max(0, Math.round(Number(p.expectedUsdCents || 0))),
        paidUsdCents,
        payCurrency || null,
        payAmountCrypto,
        txHash,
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
    await recordCryptoTx({
      status: 'UNMATCHED',
      exceptionCode: 'UNMATCHED',
      note: `Không tìm thấy đơn hàng khớp mã "${orderRef}" của shop.`,
    });
    return {
      status: 'UNMATCHED',
      message: 'Không tìm thấy đơn hàng khớp mã giao dịch Crypto.',
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  const primaryOrder = matchedOrders[0];
  const parentOrderId = primaryOrder.parent_order_id || null;
  const buyerId = primaryOrder.buyer_member_id || null;

  // Resolve locked USD cents from payment session if present, else calculate via FX rate
  const sessionRow = await db
    .prepare(
      'SELECT amount_vnd, amount_usd_cents FROM seller_crypto_payment_sessions WHERE seller_id = ? AND (UPPER(order_ref) = ? OR parent_order_id = ?) LIMIT 1'
    )
    .bind(sellerId, orderRef, parentOrderId || '')
    .first<{ amount_vnd?: number; amount_usd_cents?: number }>()
    .catch(() => null);

  const pendingOrders = matchedOrders.filter((o) => o.status === 'PENDING_PAYMENT');
  const requiredAmountVnd =
    pendingOrders.length > 0
      ? pendingOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0)
      : matchedOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0);

  let expectedUsdCents = Number(sessionRow?.amount_usd_cents || 0);
  if (expectedUsdCents <= 0) {
    const fxRates = await getFxRates(db);
    expectedUsdCents = convertVndToMinorUnits(requiredAmountVnd, 'USD', fxRates).amountMinor;
  }

  const logDuplicateRefundRequired = async (noteText: string) => {
    const logId = `sec_crdup_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, 'crypto-ipn', 'system@pine-mall.internal', 'CRYPTO_DUPLICATE_PAYMENT_REFUND_REQUIRED', ?, ?, 'WARN', 'crypto-webhook', ?, datetime('now'))
      `)
      .bind(
        logId,
        activeTxId,
        buyerId || sellerId,
        JSON.stringify({
          tx_id: activeTxId,
          provider,
          gateway_trans_id: gatewayTransId,
          order_ref: orderRef,
          parent_order_id: parentOrderId,
          seller_id: sellerId,
          amount_vnd: requiredAmountVnd,
          paid_usd_cents: paidUsdCents,
          expected_usd_cents: expectedUsdCents,
          note: noteText,
        })
      )
      .run()
      .catch(() => {});
  };

  if (matchedOrders.every((o) => ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(String(o.status || '')))) {
    const dupNote = `CẦN HOÀN TIỀN — Đơn đã hoàn tất trước khi nhận IPN Crypto ${gatewayTransId} ($${(paidUsdCents / 100).toFixed(2)}).`;
    await recordCryptoTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'REFUND_REQUIRED',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedUsdCents,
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
      const payingCoreNote = 'Đơn hàng đang được xử lý qua Ví Core (PAYING_CORE), chặn chốt kép qua Crypto.';
      await recordCryptoTx({
        status: 'DUPLICATE_PAYMENT',
        exceptionCode: 'REFUND_REQUIRED',
        parentOrderId,
        orderId: primaryOrder.id,
        buyerMemberId: buyerId,
        amountVnd: requiredAmountVnd,
        expectedUsdCents,
        note: payingCoreNote,
      });
      await logDuplicateRefundRequired(payingCoreNote);
      return {
        status: 'DUPLICATE_PAYMENT',
        message: 'Đơn hàng đang xử lý qua Ví Core (PAYING_CORE), không chốt kép qua Crypto.',
        gatewayTransId,
        gatewayFeeVnd: 0,
        matchedOrderIds: matchedOrders.map((o) => o.id),
      };
    }
  }

  // Check EXPIRED status from gateway OR expired order TTL
  const anyExpired =
    normalizedState === 'EXPIRED' ||
    pendingOrders.length === 0 ||
    pendingOrders.some((o) => o.expires_at && new Date(o.expires_at).getTime() <= Date.now());
  if (anyExpired) {
    await expireMatchedPendingOrders(db, matchedOrders);
    await recordCryptoTx({
      status: 'EXPIRED_PAYMENT',
      exceptionCode: 'EXPIRED_PAYMENT',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedUsdCents,
      note: `IPN Crypto ${gatewayTransId} ($${(paidUsdCents / 100).toFixed(2)}) về sau khi đơn hết hạn giữ chỗ 30 phút.`,
    });
    return {
      status: 'EXPIRED_PAYMENT',
      message: 'Đơn hàng đã hết hạn giữ chỗ và hoàn kho, đã ghi nhận giao dịch chờ shop xử lý thủ công.',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  // R2.1 Underpaid & integer minor-unit guard (NO code delivery when underpaid!)
  const tolPct = Math.min(0.5, Math.max(0, Number(cfg.underpaid_tolerance_pct || 0)));
  const minAcceptedUsdCents = Math.floor((expectedUsdCents * (100 - tolPct)) / 100);
  if (normalizedState === 'UNDERPAID' || paidUsdCents < minAcceptedUsdCents) {
    await recordCryptoTx({
      status: 'UNDERPAID',
      exceptionCode: 'UNDERPAID',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedUsdCents,
      note: `Thanh toán thiếu (${rawStatus}): nhận $${(paidUsdCents / 100).toFixed(2)} USD, yêu cầu tối thiểu $${(minAcceptedUsdCents / 100).toFixed(2)} USD.`,
    });
    return {
      status: 'UNDERPAID',
      message: `Số tiền Crypto nhận được ($${(paidUsdCents / 100).toFixed(2)}) nhỏ hơn giá trị đơn hàng ($${(expectedUsdCents / 100).toFixed(2)}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  const mConfig = await getMarketplaceConfig(db);
  const feePct = Math.min(20, Math.max(0, Number(mConfig.crypto_estimated_fee_pct ?? 0.5)));
  const gatewayFeeVnd = Math.round((requiredAmountVnd * feePct) / 100);

  let outcome: Awaited<ReturnType<typeof settleDirectGatewayOrders>>;
  try {
    outcome = await settleDirectGatewayOrders({
      db,
      env,
      sellerId,
      paymentMethod: 'CRYPTO_DIRECT',
      paymentChannel: 'DIRECT_CRYPTO',
      gatewayTransId,
      pendingOrders,
      parentOrderId,
      gatewayFeeVnd,
      actorTag: 'direct_crypto_affiliate',
    });
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (/malformed JSON|UNIQUE constraint failed/i.test(errMsg)) {
      return {
        status: 'DUPLICATE_IDEMPOTENT',
        message: `Giao dịch Crypto ${gatewayTransId} trùng lặp hoặc đang được tất toán.`,
        gatewayTransId,
        gatewayFeeVnd: 0,
      };
    }
    throw err;
  }

  if (outcome.settledCount === 0 && !outcome.anyManualCode) {
    const raceDupNote = `CẦN HOÀN TIỀN — Đơn đã được tất toán bởi luồng khác trước khi IPN Crypto ${gatewayTransId} hoàn tất.`;
    await recordCryptoTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'REFUND_REQUIRED',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      amountVnd: requiredAmountVnd,
      expectedUsdCents,
      feeVnd: 0,
      note: raceDupNote,
    });
    await logDuplicateRefundRequired(raceDupNote);
    return {
      status: 'DUPLICATE_PAYMENT',
      message: 'Đơn hàng đã được quyết toán trước đó, không giao mã lặp.',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  const countedOrders = outcome.anyManualCode ? pendingOrders.length : outcome.settledCount;
  await db
    .prepare(`
      UPDATE seller_crypto_config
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
    ? `Crypto (${provider}) nhận đủ $${(paidUsdCents / 100).toFixed(2)} (~${requiredAmountVnd.toLocaleString('vi-VN')}đ) — chờ cấp mã thủ công.`
    : `Crypto (${provider}) thành công $${(paidUsdCents / 100).toFixed(2)} (${countedOrders} đơn, ~${requiredAmountVnd.toLocaleString('vi-VN')}đ).`;

  await recordCryptoTx({
    status: outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'SUCCESS',
    exceptionCode: outcome.anyManualCode ? 'PAID_WAITING_MANUAL_CODE' : null,
    parentOrderId,
    orderId: primaryOrder.id,
    buyerMemberId: buyerId,
    amountVnd: requiredAmountVnd,
    expectedUsdCents,
    feeVnd: gatewayFeeVnd,
    note,
  });

  for (const po of pendingOrders) {
    await creditOrderSponsoredAttribution({ db, orderId: String(po.id) }).catch((err) =>
      logSponsoredRoasSyncError(db, { operation: 'credit', source: 'seller_crypto_service', orderId: String(po.id), parentOrderId }, err)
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

export async function resolveCryptoExceptionTransaction(params: {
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
    .prepare('SELECT * FROM seller_crypto_transactions WHERE id = ? AND shop_id = ? LIMIT 1')
    .bind(txId, sellerId)
    .first<any>();

  if (!tx) {
    throw new SellerGatewayConfigError('TX_NOT_FOUND', 'Không tìm thấy giao dịch Crypto thuộc gian hàng của bạn.', 404);
  }
  if (tx.status === 'RESOLVED_DELIVERED' || tx.status === 'RESOLVED_REFUNDED') {
    throw new SellerGatewayConfigError('TX_ALREADY_RESOLVED', 'Giao dịch ngoại lệ Crypto này đã được xử lý trước đó.', 400);
  }

  const nowIso = new Date().toISOString();
  if (action === 'MARK_REFUNDED') {
    await db
      .prepare(`
        UPDATE seller_crypto_transactions
        SET status = 'RESOLVED_REFUNDED',
            seller_resolution_note = ?,
            resolved_at = ?
        WHERE id = ? AND shop_id = ?
      `)
      .bind(note?.trim() || 'Chủ gian hàng xác nhận đã hoàn tiền Crypto thủ công cho khách.', nowIso, tx.id, sellerId)
      .run();
    return {
      success: true,
      status: 'RESOLVED_REFUNDED',
      message: 'Đã đánh dấu hoàn tiền giao dịch ngoại lệ Crypto.',
    };
  }

  // DELIVER_ORDER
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
          SET status = 'PROCESSING', payment_method = 'CRYPTO_DIRECT', payment_channel = 'DIRECT_CRYPTO',
              gateway_trans_id = ?, updated_at = ?
          WHERE id = ?
        `)
        .bind(tx.gateway_trans_id, nowIso, order.id),
      db
        .prepare(`
          UPDATE seller_crypto_transactions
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
            payment_method = 'CRYPTO_DIRECT',
            payment_channel = 'DIRECT_CRYPTO',
            gateway_trans_id = ?,
            pending_manual_code = 0,
            hold_until = COALESCE(?, hold_until),
            updated_at = ?
        WHERE id = ?
      `)
      .bind(pickedCodeId, plainCode, tx.gateway_trans_id, holdUntil, nowIso, order.id),
    db
      .prepare(`
        UPDATE seller_crypto_transactions
        SET status = 'RESOLVED_DELIVERED',
            order_id = ?,
            seller_resolution_note = ?,
            resolved_at = ?
        WHERE id = ? AND shop_id = ?
      `)
      .bind(order.id, note?.trim() || 'Chủ shop đã giao mã bù thành công cho giao dịch Crypto.', nowIso, tx.id, sellerId),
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
    message: 'Đã giao mã bù cho khách hàng và đóng giao dịch ngoại lệ Crypto.',
  };
}
