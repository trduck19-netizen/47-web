/**
 * Seller Direct Crypto Gateway Service (CRYPTO_DIRECT)
 * - Supports 3 official providers: NOWPAYMENTS | OXAPAY | BINANCE_PAY
 * - Zero Platform Custody: funds settle directly to Seller merchant account / receiving wallet
 * - 100% pure Web Crypto API (HMAC-SHA512 canonical sort / raw body, RSASSA-PKCS1-v1_5 SHA-512)
 * - Hardcoded Official Host Allowlist + redirect: 'manual' + AbortSignal.timeout(15000)
 * - Fail-Closed AES-256-GCM (enc_gw_v1) via MARKETPLACE_CODE_KEY
 */
import { ensureMarketplaceSchema } from './d1_service';
import { convertVndToMinorUnits, getFxRates } from './fx_rate_service';
import { getMarketplaceConfig, MarketplaceConfig } from './marketplace_service';
import { isSafeExternalUrl } from './ssrf_service';
import {
  SellerGatewayConfigError,
  decryptGatewaySecret,
  expireMatchedPendingOrders,
  hashSecretSha256,
  hasOrderGatewayPayeeColumn,
  resolveDirectGatewayExceptionTransaction,
  settleDirectGatewayOrders,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import { creditOrderSponsoredAttribution, logSponsoredRoasSyncError } from './sponsored_slots_service';

export type CryptoGatewayProvider = 'NOWPAYMENTS' | 'OXAPAY' | 'BINANCE_PAY' | 'X402_DIRECT';

export type X402Network = 'BASE_USDC' | 'ARB_USDC' | 'BSC_USDT';

export const ALLOWED_CRYPTO_HOSTS = new Set<string>([
  'api.nowpayments.io',
  'api-sandbox.nowpayments.io',
  'api.oxapay.com',
  'bpay.binanceapi.com',
]);

export const ALLOWED_X402_RPC_HOSTS = new Set<string>([
  'mainnet.base.org',
  'base-rpc.publicnode.com',
  'arb1.arbitrum.io',
  'arbitrum-one-rpc.publicnode.com',
  'bsc-dataseed.binance.org',
  'bsc-rpc.publicnode.com',
]);

export interface X402NetworkSpec {
  network: X402Network;
  chainId: number;
  chainName: string;
  tokenSymbol: 'USDC' | 'USDT';
  decimals: number;
  tokenContract: string;
  minConfirmations: number;
  defaultRpcUrl: string;
}

export const X402_NETWORK_SPECS: Record<X402Network, X402NetworkSpec> = {
  BASE_USDC: {
    network: 'BASE_USDC',
    chainId: 8453,
    chainName: 'base',
    tokenSymbol: 'USDC',
    decimals: 6,
    tokenContract: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913',
    minConfirmations: 2,
    defaultRpcUrl: 'https://mainnet.base.org',
  },
  ARB_USDC: {
    network: 'ARB_USDC',
    chainId: 42161,
    chainName: 'arbitrum',
    tokenSymbol: 'USDC',
    decimals: 6,
    tokenContract: '0xaf88d065e77c8cc2239327c5edb3a432268e5831',
    minConfirmations: 2,
    defaultRpcUrl: 'https://arb1.arbitrum.io/rpc',
  },
  BSC_USDT: {
    network: 'BSC_USDT',
    chainId: 56,
    chainName: 'bsc',
    tokenSymbol: 'USDT',
    decimals: 18,
    tokenContract: '0x55d398326f99059ff775485246999027b3197955',
    minConfirmations: 3,
    defaultRpcUrl: 'https://bsc-dataseed.binance.org',
  },
};

const ERC20_TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

export function normalizeX402Network(raw: unknown): X402Network | null {
  const upper = String(raw || '').trim().toUpperCase();
  if (upper === 'BASE_USDC' || upper === 'ARB_USDC' || upper === 'BSC_USDT') {
    return upper;
  }
  return null;
}

export function isValidEvmWalletAddress(raw: unknown): boolean {
  const s = String(raw || '').trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(s)) return false;
  return s.toLowerCase() !== '0x0000000000000000000000000000000000000000';
}

export function isValidEvmTxHash(raw: unknown): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(String(raw || '').trim());
}

export function assertOfficialX402RpcUrl(urlStr: string): URL {
  if (!isSafeExternalUrl(urlStr)) {
    throw new SellerGatewayConfigError(
      'X402_RPC_SSRF_BLOCKED',
      'x402 RPC URL failed SSRF safety validation.',
      400
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new SellerGatewayConfigError('X402_RPC_INVALID_URL', 'Invalid x402 RPC URL.', 400);
  }
  if (parsed.protocol !== 'https:') {
    throw new SellerGatewayConfigError('X402_RPC_HTTPS_REQUIRED', 'x402 RPC endpoint requires HTTPS.', 400);
  }
  if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) {
    throw new SellerGatewayConfigError('X402_RPC_URL_REJECTED', 'Invalid x402 RPC URL.', 400);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_X402_RPC_HOSTS.has(host)) {
    throw new SellerGatewayConfigError(
      'X402_RPC_HOST_NOT_ALLOWED',
      `RPC host "${host}" is not in ALLOWED_X402_RPC_HOSTS.`,
      400
    );
  }
  return parsed;
}

export function usdCentsToTokenRawUnits(amountUsdCents: number, decimals: number): bigint {
  const safeCents = BigInt(Math.max(1, Math.ceil(Number(amountUsdCents || 0))));
  const scale = decimals >= 2 ? 10n ** BigInt(decimals - 2) : 1n;
  return safeCents * scale;
}

export function tokenRawUnitsToUsdCents(rawUnits: bigint, decimals: number): number {
  const scale = decimals >= 2 ? 10n ** BigInt(decimals - 2) : 1n;
  return Number(rawUnits / scale);
}

export function formatTokenAmountFromUsdCents(amountUsdCents: number): string {
  return (Math.max(1, Math.ceil(amountUsdCents)) / 100).toFixed(2);
}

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
  x402_wallet_address?: string | null;
  x402_network?: X402Network | string | null;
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
      x402_wallet_address TEXT DEFAULT NULL,
      x402_network TEXT DEFAULT NULL,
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
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_sct_currency_tx_hash_unique ON seller_crypto_transactions(pay_currency, tx_hash) WHERE tx_hash IS NOT NULL;',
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
  if (upper === 'X402_DIRECT') return 'X402_DIRECT';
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
    throw new SellerGatewayConfigError('SSRF_BLOCKED_URL', 'Invalid Crypto gateway URL.', 400);
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_CRYPTO_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new SellerGatewayConfigError(
      'SSRF_HOST_NOT_ALLOWED',
      `Host "${parsed.hostname}" is not in the Official Crypto Host Allowlist.`,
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
    throw new SellerGatewayConfigError('INVALID_PUBLIC_KEY', 'Public Key cannot be empty.', 400);
  }
  if (/BEGIN RSA PUBLIC KEY/i.test(trimmed)) {
    throw new SellerGatewayConfigError(
      'INVALID_KEY_FORMAT_REQUIRE_SPKI',
      'Web Crypto requires X.509 SPKI Public Key format (BEGIN PUBLIC KEY).',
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
      'Invalid Base64 / PEM Public Key format.',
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
      'RSA-SHA512 Public Key does not conform to X.509 SPKI PEM.',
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
    if (!incomingHmac) return false;
    // OxaPay signs webhook HMAC-SHA512 with Merchant API Key (`api_key`); keep fallback to `ipn_secret` for compatibility
    const candidates: string[] = [];
    if (cfg.api_key_encrypted) candidates.push(cfg.api_key_encrypted);
    if (cfg.ipn_secret_encrypted && cfg.ipn_secret_encrypted !== cfg.api_key_encrypted) {
      candidates.push(cfg.ipn_secret_encrypted);
    }
    if (candidates.length === 0) return false;
    for (const encKey of candidates) {
      const secret = await decryptGatewaySecret(encKey, secretKeyMaster);
      const expectedHmac = (await hmacSha512Hex(rawBodyText, secret)).toLowerCase();
      if (timingSafeEqualStr(incomingHmac, expectedHmac)) return true;
    }
    return false;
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
  skipCoreWholesaleCheck?: boolean;
  directSettlementMode?: 'SUPPLIER_DIRECT' | 'RESELLER_DIRECT' | null;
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
  if (provider === 'X402_DIRECT') {
    if (!isValidEvmWalletAddress(cryptoConfig.x402_wallet_address) || !normalizeX402Network(cryptoConfig.x402_network)) {
      return { eligible: false, reason: 'SELLER_X402_INCOMPLETE_CONFIG' };
    }
  } else {
    if (!cryptoConfig.api_key_encrypted) {
      return { eligible: false, reason: 'SELLER_CRYPTO_INCOMPLETE_CREDENTIALS' };
    }
    if (provider === 'NOWPAYMENTS' && !cryptoConfig.ipn_secret_encrypted) {
      return { eligible: false, reason: 'SELLER_CRYPTO_MISSING_IPN_SECRET' };
    }
    if (provider === 'BINANCE_PAY' && (!cryptoConfig.ipn_secret_encrypted || !cryptoConfig.public_key_encrypted)) {
      return { eligible: false, reason: 'SELLER_CRYPTO_MISSING_BINANCE_KEYS' };
    }
  }
  const bypassCoreWholesaleCheck = Boolean(
    params.skipCoreWholesaleCheck ||
      (params.directSettlementMode &&
        marketplaceConfig.platform_wallet_enabled !== true &&
        marketplaceConfig.affiliate_direct_settlement_enabled !== false)
  );
  if (isAffiliate && !bypassCoreWholesaleCheck && wholesaleNeededCore > 0 && sellerOwnerCoreBalance < wholesaleNeededCore) {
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
      `Rejected redirect response (HTTP ${res.status}) from Crypto gateway.`,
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
  x402Challenge?: X402PaymentChallenge;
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
      `Crypto gateway requires a minimum order total of $${minUsd.toFixed(2)} USD.`,
      400
    );
  }
  if (provider === 'X402_DIRECT') {
    const wallet = String(cfg.x402_wallet_address || '').trim();
    const network = normalizeX402Network(cfg.x402_network);
    if (!isValidEvmWalletAddress(wallet) || !network) {
      throw new SellerGatewayConfigError(
        'X402_NOT_CONFIGURED',
        'Store has not configured an EVM wallet address and X402_DIRECT network.',
        400
      );
    }
    const spec = X402_NETWORK_SPECS[network];
    const challenge = buildX402PaymentChallenge({
      sellerId: cfg.seller_id,
      walletAddress: wallet,
      network,
      orderRef: orderId,
      amountVnd: params.amountVnd,
      amountUsdCents,
      resource: redirectUrl,
    });
    const payUrl = `ethereum:${spec.tokenContract}@${spec.chainId}/transfer?address=${wallet}&uint256=${challenge.max_amount_required}`;
    return {
      success: true,
      provider: 'X402_DIRECT',
      payUrl,
      payAddress: wallet,
      payAmountCrypto: challenge.amount_token_display,
      payCurrency: network,
      providerPaymentId: `x402_${orderId}`,
      x402Challenge: challenge,
    };
  }
  if (!cfg.api_key_encrypted) {
    throw new SellerGatewayConfigError('CRYPTO_NOT_CONFIGURED', 'Store has not configured a Crypto API Key.', 400);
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
        const nowPayMap: Record<string, string> = { USDTBEP20: 'usdtbsc' };
        payload.pay_currency = nowPayMap[chosenCurrency] || chosenCurrency.toLowerCase();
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
          message: res.data?.message || `NOWPayments rejected invoice creation (HTTP ${res.status}).`,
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
          message: res.data?.message || `OxaPay rejected invoice creation (HTTP ${res.status}, result=${res.data?.result}).`,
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
      throw new SellerGatewayConfigError('CRYPTO_NOT_CONFIGURED', 'Binance Pay requires an API Secret Key.', 400);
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
      goodsDetails: [
        {
          goodsType: '02',
          goodsCategory: 'Z000',
          referenceGoodsId: merchantTradeNo,
          goodsName: orderDescription.slice(0, 256) || 'Digital Order',
        },
      ],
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
        message: res.data?.errorMessage || res.data?.message || `Binance Pay rejected order creation (HTTP ${res.status}).`,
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
      message: `Crypto gateway (${provider}) connection error: ${err?.message || 'Timeout'}`,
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
  if (provider === 'X402_DIRECT') {
    const wallet = String(cfg.x402_wallet_address || '').trim();
    const network = normalizeX402Network(cfg.x402_network);
    if (!isValidEvmWalletAddress(wallet) || !network) {
      throw new SellerGatewayConfigError(
        'X402_NOT_CONFIGURED',
        'Please save your EVM wallet address (0x...) and X402_DIRECT network (BASE_USDC | ARB_USDC | BSC_USDT) before testing.',
        400
      );
    }
    const spec = X402_NETWORK_SPECS[network];
    if (livePing) {
      const blockHex = await safeX402RpcCall(spec.defaultRpcUrl, 'eth_blockNumber', [], fetchImpl);
      if (typeof blockHex !== 'string' || !blockHex.startsWith('0x')) {
        throw new SellerGatewayConfigError('X402_RPC_PING_FAILED', `RPC ${spec.network} returned an invalid response.`, 502);
      }
    }
    return {
      success: true,
      provider: 'X402_DIRECT',
      environment: cfg.environment === 'production' ? 'production' : 'sandbox',
      livePing,
      signaturePreview: `${wallet.slice(0, 6)}...${wallet.slice(-4)} (${network})`,
      message: livePing
        ? `Official ${network} RPC connection succeeded for wallet ${wallet.slice(0, 6)}...${wallet.slice(-4)}!`
        : `Validated EVM wallet format & ${network} network (Non-Custodial P2P).`,
    };
  }
  if (!cfg.api_key_encrypted) {
    throw new SellerGatewayConfigError('CRYPTO_NOT_CONFIGURED', 'Please save your API Key before testing the connection.', 400);
  }
  const apiKey = await decryptGatewaySecret(cfg.api_key_encrypted, secretKeyMaster);
  const ipnSecret = cfg.ipn_secret_encrypted
    ? await decryptGatewaySecret(cfg.ipn_secret_encrypted, secretKeyMaster)
    : apiKey;
  if (provider === 'BINANCE_PAY') {
    if (!cfg.ipn_secret_encrypted || !cfg.public_key_encrypted) {
      throw new SellerGatewayConfigError(
        'CRYPTO_NOT_CONFIGURED',
        'Binance Pay requires API Key, API Secret, and Binance Public Key.',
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
          res.data?.message || `NOWPayments returned HTTP ${res.status} while checking API Key.`,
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
          res.data?.message || `OxaPay returned HTTP ${res.status} while checking Merchant API.`,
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
          res.data?.errorMessage || res.data?.message || `Binance Pay rejected connection (HTTP ${res.status}).`,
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
      ? `Live connection to ${provider} succeeded!`
      : `AES-256-GCM decryption and ${provider} signature check succeeded.`,
  };
}

export interface ParsedCryptoWebhookEvent {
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

export function parseCryptoWebhookPayload(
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

    const hasPosNum = (v: unknown): boolean =>
      v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0;

    let paidUsdCents = 0;
    if (hasPosNum(payload.paid_usd_cents)) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.paid_usd_cents)));
    } else if (
      hasPosNum(payload.actually_paid) &&
      hasPosNum(payload.pay_amount) &&
      hasPosNum(payload.price_amount)
    ) {
      const actuallyPaid = Number(payload.actually_paid);
      const payAmt = Number(payload.pay_amount);
      const priceUsd = Number(payload.price_amount);
      paidUsdCents =
        actuallyPaid >= payAmt
          ? Math.round(priceUsd * 100)
          : Math.floor((actuallyPaid / payAmt) * priceUsd * 100);
    } else if (hasPosNum(payload.actually_paid_at_fiat)) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.actually_paid_at_fiat) * 100));
    } else if (
      hasPosNum(payload.outcome_amount) &&
      String(payload.outcome_currency || '').toLowerCase() === 'usd'
    ) {
      paidUsdCents = Math.max(0, Math.round(Number(payload.outcome_amount) * 100));
    } else if ((rawStatus === 'finished' || rawStatus === 'confirmed') && hasPosNum(payload.price_amount)) {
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
      txHash: txHash ? String(txHash).trim().toLowerCase() : null,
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
      txHash: txHash ? String(txHash).trim().toLowerCase() : null,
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
  ctx?: { waitUntil?: (promise: Promise<any>) => void } | null;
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
      normalizedState === 'FAILED' ? `Crypto returned status ${rawStatus}` : null,
      nowIso
    )
    .run();

  const claimWon = Number(claimRes?.meta?.changes ?? claimRes?.changes ?? 0) > 0;
  let activeTxId = claimedTxId;

  if (!claimWon) {
    const existingTx = await db
      .prepare('SELECT id, status, paid_usd_cents, gateway_fee_vnd FROM seller_crypto_transactions WHERE provider = ? AND gateway_trans_id = ? LIMIT 1')
      .bind(provider, gatewayTransId)
      .first<{ id: string; status: string; paid_usd_cents?: number; gateway_fee_vnd?: number }>();

    const canPromotePending =
      Boolean(existingTx) &&
      (existingTx!.status === 'WAITING' || existingTx!.status === 'CONFIRMING' || existingTx!.status === 'PENDING') &&
      normalizedState !== 'PENDING';
    const canPromoteUnderpaid =
      Boolean(existingTx) &&
      existingTx!.status === 'UNDERPAID' &&
      normalizedState === 'PAID' &&
      paidUsdCents > Math.max(0, Number(existingTx!.paid_usd_cents || 0));

    if (canPromotePending || canPromoteUnderpaid) {
      const promoteRes: any = await db
        .prepare(`
          UPDATE seller_crypto_transactions
          SET status = ?,
              paid_usd_cents = ?,
              exception_code = NULL,
              tx_hash = COALESCE(?, tx_hash),
              raw_payload_hash = ?
          WHERE id = ? AND status IN ('WAITING', 'CONFIRMING', 'PENDING', 'UNDERPAID')
        `)
        .bind(initialTxStatus, paidUsdCents, txHash, rawPayloadHash, existingTx!.id)
        .run();
      if (Number(promoteRes?.meta?.changes ?? promoteRes?.changes ?? 0) === 1) {
        activeTxId = existingTx!.id;
      } else {
        return {
          status: 'DUPLICATE_IDEMPOTENT',
          message: `Crypto transaction ${gatewayTransId} was already processed.`,
          gatewayTransId,
          gatewayFeeVnd: Number(existingTx!.gateway_fee_vnd || 0),
        };
      }
    } else {
      if (normalizedState === 'FAILED' && existingTx?.status === 'FAILED') {
        return {
          status: 'GATEWAY_FAILED',
          message: `Crypto transaction did not succeed (${rawStatus}).`,
          gatewayTransId,
          gatewayFeeVnd: 0,
        };
      }
      return {
        status: 'DUPLICATE_IDEMPOTENT',
        message: `Crypto transaction ${gatewayTransId} was already processed.`,
        gatewayTransId,
        gatewayFeeVnd: Number(existingTx?.gateway_fee_vnd || 0),
      };
    }
  }

  if (normalizedState === 'PENDING') {
    return {
      status: 'PENDING_CONFIRMATION',
      message: `Crypto transaction is awaiting network confirmation (${rawStatus || 'waiting'}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  if (normalizedState === 'FAILED') {
    return {
      status: 'GATEWAY_FAILED',
      message: `Crypto transaction failed or was cancelled (${rawStatus}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  // Match seller_orders for this payee shop
  const hasPayeeCol = await hasOrderGatewayPayeeColumn(db);
  const payeeFilterSql = hasPayeeCol ? 'COALESCE(gateway_payee_seller_id, seller_id) = ?' : 'seller_id = ?';
  let matchedOrders: any[] = [];
  if (orderRef) {
    const res = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE ${payeeFilterSql}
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
      note: `No matching order found for store reference "${orderRef}".`,
    });
    return {
      status: 'UNMATCHED',
      message: 'No order matching Crypto transaction reference was found.',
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
    const dupNote = `REFUND REQUIRED — Order already completed before Crypto IPN ${gatewayTransId} ($${(paidUsdCents / 100).toFixed(2)}).`;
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
      message: 'Order was already paid (recorded as duplicate requiring refund).',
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
      const payingCoreNote = 'Order is currently paying via Core Wallet (PAYING_CORE); blocked duplicate Crypto settlement.';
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
        message: 'Order is being settled via Core Wallet (PAYING_CORE); duplicate Crypto settlement blocked.',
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
      note: `Crypto IPN ${gatewayTransId} ($${(paidUsdCents / 100).toFixed(2)}) arrived after the 30-minute reservation expired.`,
    });
    return {
      status: 'EXPIRED_PAYMENT',
      message: 'Order reservation expired and stock was released; transaction logged for manual seller review.',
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
      note: `Underpayment (${rawStatus}): received $${(paidUsdCents / 100).toFixed(2)} USD, minimum required $${(minAcceptedUsdCents / 100).toFixed(2)} USD.`,
    });
    return {
      status: 'UNDERPAID',
      message: `Crypto amount received ($${(paidUsdCents / 100).toFixed(2)}) is below order total ($${(expectedUsdCents / 100).toFixed(2)}).`,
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
      ctx: params.ctx,
    });
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (/malformed JSON|UNIQUE constraint failed/i.test(errMsg)) {
      return {
        status: 'DUPLICATE_IDEMPOTENT',
        message: `Crypto transaction ${gatewayTransId} is duplicate or currently settling.`,
        gatewayTransId,
        gatewayFeeVnd: 0,
      };
    }
    throw err;
  }

  if (outcome.settledCount === 0 && !outcome.anyManualCode) {
    const raceDupNote = `REFUND REQUIRED — Order was settled concurrently by another channel before Crypto IPN ${gatewayTransId} completed.`;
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
      message: 'Order was already settled; duplicate delivery prevented.',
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
    ? `Crypto (${provider}) received $${(paidUsdCents / 100).toFixed(2)} (~${requiredAmountVnd.toLocaleString('en-US')} VND) — pending manual delivery.`
    : `Crypto (${provider}) succeeded $${(paidUsdCents / 100).toFixed(2)} (${countedOrders} order(s), ~${requiredAmountVnd.toLocaleString('en-US')} VND).`;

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
  return resolveDirectGatewayExceptionTransaction({
    ...params,
    txTable: 'seller_crypto_transactions',
    paymentMethod: 'CRYPTO_DIRECT',
    paymentChannel: 'DIRECT_CRYPTO',
    gatewayLabel: 'Crypto',
  });
}

export interface X402PaymentChallenge {
  x402_version: 1;
  scheme: 'exact';
  protocol: 'X402_DIRECT';
  network: X402Network;
  chain_id: number;
  chain_name: string;
  asset_symbol: 'USDC' | 'USDT';
  asset_contract: string;
  asset_decimals: number;
  pay_to: string;
  gateway_payee_seller_id: string;
  max_amount_required: string;
  amount_token_display: string;
  amount_usd_cents: number;
  amount_vnd: number;
  min_confirmations: number;
  order_ref: string;
  resource: string;
}

export function buildX402PaymentChallenge(params: {
  sellerId: string;
  walletAddress: string;
  network: X402Network;
  orderRef: string;
  amountVnd: number;
  amountUsdCents: number;
  resource: string;
}): X402PaymentChallenge {
  const spec = X402_NETWORK_SPECS[params.network];
  const rawUnits = usdCentsToTokenRawUnits(params.amountUsdCents, spec.decimals);
  return {
    x402_version: 1,
    scheme: 'exact',
    protocol: 'X402_DIRECT',
    network: spec.network,
    chain_id: spec.chainId,
    chain_name: spec.chainName,
    asset_symbol: spec.tokenSymbol,
    asset_contract: spec.tokenContract,
    asset_decimals: spec.decimals,
    pay_to: params.walletAddress.trim(),
    gateway_payee_seller_id: params.sellerId,
    max_amount_required: rawUnits.toString(),
    amount_token_display: formatTokenAmountFromUsdCents(params.amountUsdCents),
    amount_usd_cents: Math.max(1, Math.ceil(params.amountUsdCents)),
    amount_vnd: Math.max(0, Math.round(params.amountVnd)),
    min_confirmations: spec.minConfirmations,
    order_ref: params.orderRef,
    resource: params.resource,
  };
}

export async function safeX402RpcCall(
  rpcUrl: string,
  method: string,
  params: unknown[],
  fetchImpl: typeof fetch = fetch
): Promise<any> {
  const url = assertOfficialX402RpcUrl(rpcUrl);
  const res = await fetchImpl(url.toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  if (res.status >= 300 && res.status < 400) {
    throw new SellerGatewayConfigError(
      'X402_RPC_REDIRECT_BLOCKED',
      `Rejected HTTP ${res.status} redirect from x402 RPC.`,
      502
    );
  }
  if (!res.ok) {
    throw new SellerGatewayConfigError(
      'X402_RPC_HTTP_ERROR',
      `x402 RPC returned HTTP ${res.status}.`,
      502
    );
  }
  const json: any = await res.json().catch(() => null);
  if (!json || json.error) {
    throw new SellerGatewayConfigError(
      'X402_RPC_CALL_FAILED',
      String(json?.error?.message || 'x402 on-chain JSON-RPC query failed.'),
      502
    );
  }
  return json.result;
}

function parseHexBigInt(hex: unknown): bigint | null {
  const s = String(hex || '').trim();
  if (!/^0x[0-9a-fA-F]+$/.test(s)) return null;
  try {
    return BigInt(s);
  } catch {
    return null;
  }
}

export function extractErc20TransferAmountToWallet(
  receipt: { status?: string; logs?: Array<{ address?: string; topics?: string[]; data?: string }> },
  tokenContract: string,
  targetWallet: string
): bigint {
  const expectedToken = tokenContract.toLowerCase();
  const expectedTo = targetWallet.toLowerCase().replace(/^0x/, '');
  let total = 0n;
  for (const log of receipt.logs || []) {
    if (String(log.address || '').toLowerCase() !== expectedToken) continue;
    const topics = Array.isArray(log.topics) ? log.topics : [];
    if (topics.length < 3) continue;
    if (String(topics[0] || '').toLowerCase() !== ERC20_TRANSFER_TOPIC) continue;
    const toTopic = String(topics[2] || '').toLowerCase().replace(/^0x/, '');
    if (toTopic.length < 40 || toTopic.slice(-40) !== expectedTo) continue;
    const val = parseHexBigInt(log.data);
    if (val !== null && val > 0n) {
      total += val;
    }
  }
  return total;
}

function parseUtcTimestampSec(raw: unknown): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const normalized =
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)
      ? `${s.replace(' ', 'T')}Z`
      : s;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export async function verifyX402OnChainPaymentRpc(params: {
  network: X402Network;
  sellerWallet: string;
  txHash: string;
  expectedUsdCents: number;
  minBlockTimestampSec?: number | null;
  rpcUrlOverride?: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | {
      ok: true;
      confirmations: number;
      requiredConfirmations: number;
      paidUsdCents: number;
      expectedUsdCents: number;
      receivedRawUnits: bigint;
      blockTimestampSec: number | null;
    }
  | {
      ok: false;
      result: VerifyAndSettleX402Result;
    }
> {
  const { network, sellerWallet, expectedUsdCents, minBlockTimestampSec, fetchImpl = fetch } = params;
  const txHash = String(params.txHash || '').trim().toLowerCase();
  const spec = X402_NETWORK_SPECS[network];
  const rpcUrl = params.rpcUrlOverride || spec.defaultRpcUrl;

  const [chainIdHex, receipt, latestBlockHex] = await Promise.all([
    safeX402RpcCall(rpcUrl, 'eth_chainId', [], fetchImpl),
    safeX402RpcCall(rpcUrl, 'eth_getTransactionReceipt', [txHash], fetchImpl),
    safeX402RpcCall(rpcUrl, 'eth_blockNumber', [], fetchImpl),
  ]);

  const rpcChainId = parseHexBigInt(chainIdHex);
  if (rpcChainId === null || rpcChainId !== BigInt(spec.chainId)) {
    return {
      ok: false,
      result: {
        httpStatus: 400,
        status: 'INVALID_TX',
        code: 'X402_CHAIN_MISMATCH',
        txHash,
        network,
        message: `RPC chainId mismatch for ${spec.network} (expected chainId ${spec.chainId}).`,
      },
    };
  }

  if (!receipt || !receipt.blockNumber) {
    return {
      ok: false,
      result: {
        httpStatus: 202,
        status: 'CONFIRMING_ONCHAIN',
        code: 'CONFIRMING_ONCHAIN',
        retryAfter: 3,
        confirmations: 0,
        requiredConfirmations: spec.minConfirmations,
        txHash,
        network,
        message: 'Transaction not yet mined in a block — please recheck in 3 seconds.',
      },
    };
  }

  if (receipt.transactionHash && String(receipt.transactionHash).trim().toLowerCase() !== txHash) {
    return {
      ok: false,
      result: {
        httpStatus: 400,
        status: 'INVALID_TX',
        code: 'X402_TX_HASH_MISMATCH',
        txHash,
        network,
        message: 'On-chain receipt does not match requested tx_hash.',
      },
    };
  }

  if (String(receipt.status || '').toLowerCase() !== '0x1') {
    return {
      ok: false,
      result: {
        httpStatus: 400,
        status: 'INVALID_TX',
        code: 'X402_TX_REVERTED',
        txHash,
        network,
        message: 'On-chain transaction reverted (status != 0x1).',
      },
    };
  }

  const txBlock = parseHexBigInt(receipt.blockNumber);
  const latestBlock = parseHexBigInt(latestBlockHex);
  const confirmations =
    txBlock !== null && latestBlock !== null && latestBlock >= txBlock
      ? Number(latestBlock - txBlock + 1n)
      : 0;
  if (confirmations < spec.minConfirmations) {
    return {
      ok: false,
      result: {
        httpStatus: 202,
        status: 'CONFIRMING_ONCHAIN',
        code: 'CONFIRMING_ONCHAIN',
        retryAfter: 3,
        confirmations,
        requiredConfirmations: spec.minConfirmations,
        txHash,
        network,
        message: `Awaiting finality confirmations (${confirmations}/${spec.minConfirmations} blocks).`,
      },
    };
  }

  const receivedRawUnits = extractErc20TransferAmountToWallet(receipt, spec.tokenContract, sellerWallet);
  const expectedRawUnits = usdCentsToTokenRawUnits(expectedUsdCents, spec.decimals);
  const paidUsdCents = tokenRawUnitsToUsdCents(receivedRawUnits, spec.decimals);
  if (receivedRawUnits < expectedRawUnits) {
    return {
      ok: false,
      result: {
        httpStatus: 400,
        status: 'UNDERPAID',
        code: receivedRawUnits === 0n ? 'X402_WALLET_OR_TOKEN_MISMATCH' : 'X402_AMOUNT_INSUFFICIENT',
        paidUsdCents,
        expectedUsdCents,
        txHash,
        network,
        message:
          receivedRawUnits === 0n
            ? `No ${spec.tokenSymbol} transfer to seller wallet ${sellerWallet} found in transaction.`
            : `On-chain amount ($${(paidUsdCents / 100).toFixed(2)}) is below required total ($${(expectedUsdCents / 100).toFixed(2)}).`,
      },
    };
  }

  let blockTimestampSec: number | null = null;
  if (typeof minBlockTimestampSec === 'number' && Number.isFinite(minBlockTimestampSec) && minBlockTimestampSec > 0) {
    const blockObj = await safeX402RpcCall(rpcUrl, 'eth_getBlockByNumber', [receipt.blockNumber, false], fetchImpl);
    const tsBig = parseHexBigInt(blockObj?.timestamp);
    if (tsBig === null) {
      return {
        ok: false,
        result: {
          httpStatus: 400,
          status: 'INVALID_TX',
          code: 'X402_BLOCK_TIMESTAMP_UNAVAILABLE',
          txHash,
          network,
          message: 'Unable to verify on-chain block timestamp to guard against transaction replay.',
        },
      };
    }
    blockTimestampSec = Number(tsBig);
    if (blockTimestampSec < minBlockTimestampSec - 30) {
      return {
        ok: false,
        result: {
          httpStatus: 400,
          status: 'INVALID_TX',
          code: 'X402_TX_TOO_OLD',
          txHash,
          network,
          message: 'On-chain transaction predates order/billing cycle creation — rejected to prevent replay.',
        },
      };
    }
  }

  return {
    ok: true,
    confirmations,
    requiredConfirmations: spec.minConfirmations,
    paidUsdCents,
    expectedUsdCents,
    receivedRawUnits,
    blockTimestampSec,
  };
}

export interface VerifyAndSettleX402Result {
  httpStatus: number;
  status:
    | 'COMPLETED'
    | 'PENDING_MANUAL_CODE'
    | 'CONFIRMING_ONCHAIN'
    | 'DUPLICATE_IDEMPOTENT'
    | 'REPLAY_BLOCKED'
    | 'INVALID_TX'
    | 'UNDERPAID'
    | 'ORDER_NOT_PENDING';
  code?: string;
  retryAfter?: number;
  confirmations?: number;
  requiredConfirmations?: number;
  paidUsdCents?: number;
  expectedUsdCents?: number;
  txHash: string;
  network: X402Network;
  message: string;
  matchedOrderIds?: string[];
  deliveredCodes?: any[];
}

export async function verifyAndSettleX402DirectPayment(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  cfg: SellerCryptoConfigRow;
  parentOrderId: string;
  pendingOrders: any[];
  txHash: string;
  rpcUrlOverride?: string;
  fetchImpl?: typeof fetch;
  ctx?: { waitUntil?: (promise: Promise<any>) => void } | null;
}): Promise<VerifyAndSettleX402Result> {
  const { db, env, cfg, parentOrderId, pendingOrders, fetchImpl = fetch } = params;
  const sellerId = cfg.seller_id;
  const txHash = String(params.txHash || '').trim().toLowerCase();
  const network = normalizeX402Network(cfg.x402_network);
  const sellerWallet = String(cfg.x402_wallet_address || '').trim();

  if (!network || !isValidEvmWalletAddress(sellerWallet)) {
    throw new SellerGatewayConfigError('X402_NOT_CONFIGURED', 'Store X402_DIRECT configuration is incomplete.', 400);
  }
  if (!isValidEvmTxHash(txHash)) {
    return {
      httpStatus: 400,
      status: 'INVALID_TX',
      code: 'X402_INVALID_TX_HASH',
      txHash,
      network,
      message: 'Invalid tx_hash format (expected 0x + 64 hex chars).',
    };
  }
  if (pendingOrders.length === 0) {
    return {
      httpStatus: 409,
      status: 'ORDER_NOT_PENDING',
      code: 'X402_ORDER_NOT_PENDING',
      txHash,
      network,
      message: 'No PENDING_PAYMENT orders remain for x402 settlement.',
    };
  }
  if (pendingOrders.some((o) => String(o.gateway_payee_seller_id || o.seller_id || '') !== sellerId)) {
    return {
      httpStatus: 403,
      status: 'INVALID_TX',
      code: 'X402_SELLER_PAYEE_MISMATCH',
      txHash,
      network,
      message: 'Order does not match the seller owning this X402_DIRECT wallet.',
    };
  }

  const spec = X402_NETWORK_SPECS[network];
  const rpcUrl = params.rpcUrlOverride || spec.defaultRpcUrl;
  const primaryOrder = pendingOrders[0];
  const buyerId = primaryOrder.buyer_member_id || null;
  const requiredAmountVnd = pendingOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0);

  // Resolve FX spread-protected USD cents (prefer locked payment session)
  const sessionRow = await db
    .prepare(
      'SELECT amount_usd_cents FROM seller_crypto_payment_sessions WHERE parent_order_id = ? AND seller_id = ? AND provider = ? ORDER BY created_at DESC LIMIT 1'
    )
    .bind(parentOrderId, sellerId, 'X402_DIRECT')
    .first<{ amount_usd_cents?: number }>()
    .catch(() => null);
  let expectedUsdCents = Number(sessionRow?.amount_usd_cents || 0);
  if (expectedUsdCents <= 0) {
    const fxRates = await getFxRates(db);
    expectedUsdCents = convertVndToMinorUnits(requiredAmountVnd, 'USD', fxRates).amountMinor;
  }

  // Fast replay check before external RPC call (both order transactions & subscription billing cycles)
  const billingCycleTxTagLower = `x402:${network}:${txHash}`.toLowerCase();
  const hasBillingCyclesTableRow = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_billing_cycles' LIMIT 1")
    .first<{ name?: string }>()
    .catch(() => null);
  const hasBillingCyclesTable = Boolean(hasBillingCyclesTableRow?.name);

  const [existingTx, existingCycleTx] = await Promise.all([
    db
      .prepare(
        'SELECT id, parent_order_id, status, created_at FROM seller_crypto_transactions WHERE pay_currency = ? AND tx_hash = ? LIMIT 1'
      )
      .bind(network, txHash)
      .first<{ id: string; parent_order_id?: string | null; status?: string; created_at?: string }>()
      .catch(() => null),
    hasBillingCyclesTable
      ? db
          .prepare('SELECT id FROM seller_billing_cycles WHERE matched_sepay_tx_id = ? LIMIT 1')
          .bind(billingCycleTxTagLower)
          .first<{ id?: string }>()
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  if (existingCycleTx?.id) {
    return {
      httpStatus: 409,
      status: 'REPLAY_BLOCKED',
      code: 'X402_TX_REPLAY_DETECTED',
      txHash,
      network,
      message: 'On-chain tx_hash was already claimed for another subscription cycle — replay rejected.',
    };
  }
  if (existingTx) {
    if (
      String(existingTx.parent_order_id || '') === parentOrderId &&
      (existingTx.status === 'SUCCESS' || existingTx.status === 'PENDING_MANUAL_CODE')
    ) {
      return {
        httpStatus: 200,
        status: 'DUPLICATE_IDEMPOTENT',
        code: 'X402_ALREADY_SETTLED',
        txHash,
        network,
        message: 'This x402 transaction has already been settled for this order.',
        matchedOrderIds: pendingOrders.map((o) => String(o.id)),
      };
    }
    const createdMs = existingTx.created_at ? Date.parse(existingTx.created_at) : NaN;
    const isStaleProcessingSameOrder =
      String(existingTx.parent_order_id || '') === parentOrderId &&
      existingTx.status === 'PROCESSING' &&
      Number.isFinite(createdMs) &&
      Date.now() - createdMs > 120_000;
    if (isStaleProcessingSameOrder) {
      await db
        .prepare("DELETE FROM seller_crypto_transactions WHERE id = ? AND status = 'PROCESSING'")
        .bind(existingTx.id)
        .run()
        .catch(() => {});
    } else {
      return {
        httpStatus: 409,
        status: 'REPLAY_BLOCKED',
        code: 'X402_TX_REPLAY_DETECTED',
        txHash,
        network,
        message: 'On-chain tx_hash was already used for another order — replay rejected.',
      };
    }
  }

  const orderCreatedSecs = pendingOrders
    .map((o) => parseUtcTimestampSec(o.created_at))
    .filter((s): s is number => s !== null && s > 0);
  const minOrderCreatedSec = orderCreatedSecs.length > 0 ? Math.min(...orderCreatedSecs) : null;

  const rpcVerify = await verifyX402OnChainPaymentRpc({
    network,
    sellerWallet,
    txHash,
    expectedUsdCents,
    minBlockTimestampSec: minOrderCreatedSec,
    rpcUrlOverride: rpcUrl,
    fetchImpl,
  });
  if (!rpcVerify.ok) {
    return rpcVerify.result;
  }
  const { confirmations, paidUsdCents, receivedRawUnits } = rpcVerify;

  // Atomic replay lock inside db.batch() with entry/exit json('{"bad_invariant') guards (ISSUE-419 + P0-05)
  const txId = `sx402_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();
  const gatewayTransId = `${network}:${txHash}`;
  const rawPayloadHash = await hashSecretSha256(`${network}:${txHash}:${parentOrderId}:${receivedRawUnits.toString()}`);

  try {
    await db.batch([
      db
        .prepare(
          hasBillingCyclesTable
            ? `
          SELECT CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM seller_crypto_transactions
              WHERE pay_currency = ? AND tx_hash = ?
            )
            AND NOT EXISTS (
              SELECT 1 FROM seller_billing_cycles
              WHERE matched_sepay_tx_id = ?
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
            )
            AND NOT EXISTS (
              SELECT 1 FROM seller_parent_orders
              WHERE id = ? AND status = 'PAYING_CORE'
            )
            THEN 1
            ELSE json('{"bad_x402_claim_invariant')
          END
        `
            : `
          SELECT CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM seller_crypto_transactions
              WHERE pay_currency = ? AND tx_hash = ?
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE parent_order_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
            )
            AND NOT EXISTS (
              SELECT 1 FROM seller_parent_orders
              WHERE id = ? AND status = 'PAYING_CORE'
            )
            THEN 1
            ELSE json('{"bad_x402_claim_invariant')
          END
        `
        )
        .bind(
          ...(hasBillingCyclesTable
            ? [network, txHash, billingCycleTxTagLower, parentOrderId, parentOrderId]
            : [network, txHash, parentOrderId, parentOrderId])
        ),
      db
        .prepare(`
          INSERT INTO seller_crypto_transactions (
            id, order_id, parent_order_id, shop_id, buyer_member_id,
            provider, amount_vnd, expected_usd_cents, paid_usd_cents,
            pay_currency, pay_amount_crypto, tx_hash, gateway_trans_id,
            gateway_fee_vnd, status, exception_code, raw_payload_hash, seller_resolution_note, created_at
          ) VALUES (?, ?, ?, ?, ?, 'X402_DIRECT', ?, ?, ?, ?, ?, ?, ?, 0, 'PROCESSING', NULL, ?, ?, ?)
        `)
        .bind(
          txId,
          String(primaryOrder.id),
          parentOrderId,
          sellerId,
          buyerId,
          requiredAmountVnd,
          expectedUsdCents,
          paidUsdCents,
          network,
          formatTokenAmountFromUsdCents(paidUsdCents),
          txHash,
          gatewayTransId,
          rawPayloadHash,
          `X402_DIRECT ${network} finality (${confirmations} blocks)`,
          nowIso
        ),
      db
        .prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_crypto_transactions
              WHERE id = ? AND pay_currency = ? AND tx_hash = ?
            )
            THEN 1
            ELSE json('{"bad_x402_claim_post_invariant')
          END
        `)
        .bind(txId, network, txHash),
    ]);
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (/(?:bad_.*invariant|malformed JSON|UNIQUE constraint failed)/i.test(errMsg)) {
      return {
        httpStatus: 409,
        status: 'REPLAY_BLOCKED',
        code: 'X402_TX_REPLAY_DETECTED',
        txHash,
        network,
        message: 'On-chain transaction is already locked or settling (replay blocked).',
      };
    }
    throw err;
  }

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
      gatewayFeeVnd: 0,
      actorTag: 'direct_x402_affiliate',
      ctx: params.ctx,
    });
  } catch (err: any) {
    // Release PROCESSING claim row so transient D1 error never traps tx_hash forever
    await db
      .prepare("DELETE FROM seller_crypto_transactions WHERE id = ? AND status = 'PROCESSING'")
      .bind(txId)
      .run()
      .catch(() => {});
    const errMsg = String(err?.message || err || '');
    if (/(?:bad_.*invariant|malformed JSON|UNIQUE constraint failed)/i.test(errMsg)) {
      return {
        httpStatus: 409,
        status: 'REPLAY_BLOCKED',
        code: 'X402_CONCURRENT_SETTLEMENT',
        txHash,
        network,
        message: 'Order is currently being settled by another process.',
      };
    }
    throw err;
  }

  if (Number(outcome.settledCount || 0) === 0 && !outcome.anyManualCode) {
    await db
      .prepare("DELETE FROM seller_crypto_transactions WHERE id = ? AND status = 'PROCESSING'")
      .bind(txId)
      .run()
      .catch(() => {});
    return {
      httpStatus: 409,
      status: 'ORDER_NOT_PENDING',
      code: 'X402_NO_PENDING_ORDERS',
      txHash,
      network,
      message: 'No PENDING_PAYMENT orders remain for x402 settlement (may have settled via another channel).',
    };
  }

  const countedOrders = outcome.anyManualCode ? pendingOrders.length : outcome.settledCount;
  const finalStatus = outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'SUCCESS';
  const note = outcome.anyManualCode
    ? `X402_DIRECT (${network}) received $${(paidUsdCents / 100).toFixed(2)} — pending manual delivery.`
    : `X402_DIRECT (${network}) succeeded $${(paidUsdCents / 100).toFixed(2)} (${countedOrders} order(s), 0% intermediary fee).`;

  await db
    .batch([
      db
        .prepare(
          'UPDATE seller_crypto_transactions SET status = ?, exception_code = ?, seller_resolution_note = ? WHERE id = ?'
        )
        .bind(finalStatus, outcome.anyManualCode ? 'PAID_WAITING_MANUAL_CODE' : null, note, txId),
      db
        .prepare(`
          UPDATE seller_crypto_config
          SET total_orders = total_orders + ?,
              total_volume_vnd = total_volume_vnd + ?,
              last_webhook_at = ?,
              updated_at = ?
          WHERE seller_id = ?
        `)
        .bind(countedOrders, requiredAmountVnd, nowIso, nowIso, sellerId),
    ])
    .catch(() => {});

  for (const po of pendingOrders) {
    await creditOrderSponsoredAttribution({ db, orderId: String(po.id) }).catch((err) =>
      logSponsoredRoasSyncError(db, { operation: 'credit', source: 'x402_direct', orderId: String(po.id), parentOrderId }, err)
    );
  }

  return {
    httpStatus: 200,
    status: outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'COMPLETED',
    confirmations,
    requiredConfirmations: spec.minConfirmations,
    paidUsdCents,
    expectedUsdCents,
    txHash,
    network,
    message: note,
    matchedOrderIds: pendingOrders.map((o) => String(o.id)),
    deliveredCodes: outcome.deliveredCodes,
  };
}
