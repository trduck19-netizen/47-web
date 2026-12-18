/**
 * Universal 4-Engine Non-Custodial QR Payment Core Service (Phase 8.2 — v1.2 Final)
 * Zero external npm packages. Reuses MARKETPLACE_CODE_KEY AES-256-GCM from seller_gateway_shared.ts,
 * BigInt 21-currency FX from fx_rate_service.ts, 8 QR builders from emvco_qr_builder.ts,
 * and SSRF protection from ssrf_service.ts.
 */
import {
  type LocalQrStandard,
  buildLocalQrByStandard,
  generateUniversalQrMemoCode,
} from './emvco_qr_builder';
import {
  type SupportedFxCurrency,
  convertCoreToMinorUnits,
  formatMinorUnits,
  getCurrencyExponent,
  getFxRates,
  isSupportedFxCurrency,
  normalizeFxCurrency,
} from './fx_rate_service';
import {
  type DirectGatewaySettlementOutcome,
  SellerGatewayConfigError,
  decryptGatewaySecret,
  encryptGatewaySecret,
  hashSecretSha256,
  settleDirectGatewayOrders,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import { isSafeExternalUrl } from './ssrf_service';
import { secureRandomFloat } from './secure_random';

export type UniversalQrEngineType = 'LOCAL_EMVCO' | 'API_DYNAMIC_QR' | 'BALANCE_WEBHOOK' | 'SLIP_OCR';
export type UniversalQrMatchMode =
  | 'MEMO_AND_AMOUNT'
  | 'EXACT_AMOUNT_ONLY'
  | 'API_ORDER_ID'
  | 'SLIP_OCR_VERIFY'
  | 'MANUAL_CONFIRM';

export interface SellerQrGatewayRow {
  id: string;
  seller_id: string;
  shop_id: string | null;
  provider_code: string;
  preset_code: string;
  engine_type: UniversalQrEngineType;
  display_label: string;
  settlement_currency: SupportedFxCurrency;
  match_mode: UniversalQrMatchMode;
  public_account_json: string;
  credentials_encrypted: string | null;
  webhook_secret_hash: string | null;
  is_enabled: number;
  admin_locked: number;
  admin_lock_reason: string | null;
  priority_order: number;
  last_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SellerQrPaymentIntentRow {
  id: string;
  parent_order_id: string;
  seller_id: string;
  order_ids_json: string;
  gateway_id: string;
  provider_code: string;
  preset_code: string;
  engine_type: UniversalQrEngineType;
  match_mode: UniversalQrMatchMode;
  amount_core: number;
  settlement_currency: SupportedFxCurrency;
  currency_exponent: 0 | 2;
  fx_vnd_per_unit_snapshot: number;
  fx_spread_pct_snapshot: number;
  base_minor_amount: number;
  unique_suffix_minor: number;
  payable_minor_amount: number;
  paid_minor_amount: number;
  payment_memo_code: string;
  external_intent_id: string | null;
  qr_payload: string | null;
  qr_image_url: string | null;
  checkout_url: string | null;
  buyer_proof_ref: string | null;
  status: 'PENDING' | 'PAID' | 'UNDERPAID' | 'EXPIRED' | 'LATE_PAID_REVIEW' | 'CANCELLED' | 'MANUAL_REVIEW';
  expires_at: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProviderSpec {
  provider_code: string;
  engine_type: UniversalQrEngineType;
  default_match_mode: UniversalQrMatchMode;
  allowed_match_modes: UniversalQrMatchMode[];
  default_currency: SupportedFxCurrency;
  allowed_currencies?: SupportedFxCurrency[];
  local_qr_standard?: LocalQrStandard;
  requires_secret?: boolean;
  webhook_capable?: boolean;
}

export const UNIVERSAL_QR_PROVIDERS: Record<string, ProviderSpec> = {
  // Engine 1: Local EMVCo / Local Banking QR (0 fee, optional manual confirm or paired with webhook)
  LOCAL_VIETQR: {
    provider_code: 'LOCAL_VIETQR',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'VND',
    local_qr_standard: 'LOCAL_VIETQR',
  },
  LOCAL_PROMPTPAY: {
    provider_code: 'LOCAL_PROMPTPAY',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'EXACT_AMOUNT_ONLY', 'SLIP_OCR_VERIFY'],
    default_currency: 'THB',
    local_qr_standard: 'LOCAL_PROMPTPAY',
  },
  LOCAL_SGQR: {
    provider_code: 'LOCAL_SGQR',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'SGD',
    local_qr_standard: 'LOCAL_SGQR',
  },
  LOCAL_KHQR: {
    provider_code: 'LOCAL_KHQR',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'KHR',
    allowed_currencies: ['KHR', 'USD'],
    local_qr_standard: 'LOCAL_KHQR',
  },
  LOCAL_PIX: {
    provider_code: 'LOCAL_PIX',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'BRL',
    local_qr_standard: 'LOCAL_PIX',
  },
  LOCAL_UPI: {
    provider_code: 'LOCAL_UPI',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'INR',
    local_qr_standard: 'LOCAL_UPI',
  },
  LOCAL_SEPA: {
    provider_code: 'LOCAL_SEPA',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'EUR',
    local_qr_standard: 'LOCAL_SEPA',
  },
  LOCAL_SWISSQR: {
    provider_code: 'LOCAL_SWISSQR',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'CHF',
    allowed_currencies: ['CHF', 'EUR'],
    local_qr_standard: 'LOCAL_SWISSQR',
  },
  LOCAL_LAOQR: {
    provider_code: 'LOCAL_LAOQR',
    engine_type: 'LOCAL_EMVCO',
    default_match_mode: 'MANUAL_CONFIRM',
    allowed_match_modes: ['MANUAL_CONFIRM', 'MEMO_AND_AMOUNT'],
    default_currency: 'LAK',
    local_qr_standard: 'LOCAL_LAOQR',
  },
  // Engine 2: API Dynamic QR (Provider creates dynamic QR + sends signed webhook)
  PAYOS: {
    provider_code: 'PAYOS',
    engine_type: 'API_DYNAMIC_QR',
    default_match_mode: 'API_ORDER_ID',
    allowed_match_modes: ['API_ORDER_ID'],
    default_currency: 'VND',
    requires_secret: true,
    webhook_capable: true,
  },
  OPENPIX: {
    provider_code: 'OPENPIX',
    engine_type: 'API_DYNAMIC_QR',
    default_match_mode: 'API_ORDER_ID',
    allowed_match_modes: ['API_ORDER_ID'],
    default_currency: 'BRL',
    requires_secret: true,
    webhook_capable: true,
  },
  HITPAY: {
    provider_code: 'HITPAY',
    engine_type: 'API_DYNAMIC_QR',
    default_match_mode: 'API_ORDER_ID',
    allowed_match_modes: ['API_ORDER_ID'],
    default_currency: 'SGD',
    requires_secret: true,
    webhook_capable: true,
  },
  AIRWALLEX: {
    provider_code: 'AIRWALLEX',
    engine_type: 'API_DYNAMIC_QR',
    default_match_mode: 'API_ORDER_ID',
    allowed_match_modes: ['API_ORDER_ID'],
    default_currency: 'USD',
    allowed_currencies: ['USD', 'EUR', 'GBP', 'SGD', 'HKD', 'CNY', 'MYR', 'THB', 'IDR', 'JPY', 'KRW', 'VND', 'PHP', 'TWD', 'CHF', 'PLN', 'TRY', 'INR'],
    requires_secret: true,
    webhook_capable: true,
  },
  ABA_PAYWAY: {
    provider_code: 'ABA_PAYWAY',
    engine_type: 'API_DYNAMIC_QR',
    default_match_mode: 'API_ORDER_ID',
    allowed_match_modes: ['API_ORDER_ID'],
    default_currency: 'KHR',
    allowed_currencies: ['KHR', 'USD'],
    requires_secret: true,
    webhook_capable: true,
  },
  SETU_UPI: {
    provider_code: 'SETU_UPI',
    engine_type: 'API_DYNAMIC_QR',
    default_match_mode: 'API_ORDER_ID',
    allowed_match_modes: ['API_ORDER_ID'],
    default_currency: 'INR',
    allowed_currencies: ['INR'],
    requires_secret: true,
    webhook_capable: true,
  },
  // Engine 3: Balance Webhook (Bank notifier pushes incoming credit -> auto-match memo or exact amount)
  CASSO: {
    provider_code: 'CASSO',
    engine_type: 'BALANCE_WEBHOOK',
    default_match_mode: 'MEMO_AND_AMOUNT',
    allowed_match_modes: ['MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY'],
    default_currency: 'VND',
    local_qr_standard: 'LOCAL_VIETQR',
    requires_secret: true,
    webhook_capable: true,
  },
  CUSTOM_WEBHOOK: {
    provider_code: 'CUSTOM_WEBHOOK',
    engine_type: 'BALANCE_WEBHOOK',
    default_match_mode: 'EXACT_AMOUNT_ONLY',
    allowed_match_modes: ['MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY'],
    default_currency: 'IDR',
    requires_secret: true,
    webhook_capable: true,
  },
  // Engine 4: Thai Slip OCR (Buyer uploads PromptPay slip QR/image -> EasySlip / SlipOK verifies)
  EASYSLIP: {
    provider_code: 'EASYSLIP',
    engine_type: 'SLIP_OCR',
    default_match_mode: 'SLIP_OCR_VERIFY',
    allowed_match_modes: ['SLIP_OCR_VERIFY'],
    default_currency: 'THB',
    local_qr_standard: 'LOCAL_PROMPTPAY',
    requires_secret: true,
  },
  SLIPOK: {
    provider_code: 'SLIPOK',
    engine_type: 'SLIP_OCR',
    default_match_mode: 'SLIP_OCR_VERIFY',
    allowed_match_modes: ['SLIP_OCR_VERIFY'],
    default_currency: 'THB',
    local_qr_standard: 'LOCAL_PROMPTPAY',
    requires_secret: true,
  },
};

export interface CustomWebhookPresetSpec {
  code: string;
  label: string;
  default_currency: SupportedFxCurrency;
  default_match_mode: 'MEMO_AND_AMOUNT' | 'EXACT_AMOUNT_ONLY';
  auth_scheme: 'HMAC_SHA256_HEX' | 'HEADER_TOKEN' | 'MD5_VMQ' | 'HMAC_SHA512_HEX' | 'SHA256_QUERY';
  signature_header: string;
  tx_id_path: string;
  amount_path: string;
  memo_path: string;
  currency_path?: string;
  array_root_path?: string;
  amount_in_major?: boolean;
}

export const CUSTOM_WEBHOOK_PRESETS: Record<string, CustomWebhookPresetSpec> = {
  MOOTA: {
    code: 'MOOTA',
    label: 'Moota.co (Indonesia IDR)',
    default_currency: 'IDR',
    default_match_mode: 'EXACT_AMOUNT_ONLY',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'signature',
    tx_id_path: 'mutation_id',
    amount_path: 'amount',
    memo_path: 'description',
    amount_in_major: true,
  },
  CEKMUTASI: {
    code: 'CEKMUTASI',
    label: 'CekMutasi (Indonesia IDR)',
    default_currency: 'IDR',
    default_match_mode: 'EXACT_AMOUNT_ONLY',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'api-signature',
    array_root_path: 'content.data',
    tx_id_path: 'id',
    amount_path: 'amount',
    memo_path: 'description',
    amount_in_major: true,
  },
  PAYACTION: {
    code: 'PAYACTION',
    label: 'PayAction (Korea KRW)',
    default_currency: 'KRW',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HEADER_TOKEN',
    signature_header: 'x-webhook-key',
    tx_id_path: 'transaction_id',
    amount_path: 'amount',
    memo_path: 'depositor_name',
    amount_in_major: true,
  },
  POPBILL: {
    code: 'POPBILL',
    label: 'Popbill EasyFin (Korea KRW)',
    default_currency: 'KRW',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'x-popbill-signature',
    tx_id_path: 'tid',
    amount_path: 'accIn',
    memo_path: 'remark1',
    amount_in_major: true,
  },
  VOMSIS: {
    code: 'VOMSIS',
    label: 'Vomsis (Turkey TRY)',
    default_currency: 'TRY',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'x-vomsis-signature',
    tx_id_path: 'id',
    amount_path: 'amount',
    memo_path: 'description',
    amount_in_major: true,
  },
  VMQ: {
    code: 'VMQ',
    label: 'VMQ / V免签 (Self-hosted CNY)',
    default_currency: 'CNY',
    default_match_mode: 'EXACT_AMOUNT_ONLY',
    auth_scheme: 'MD5_VMQ',
    signature_header: 'sign',
    tx_id_path: 'payId',
    amount_path: 'reallyPrice',
    memo_path: 'param',
    amount_in_major: true,
  },
  ECPAY_VA: {
    code: 'ECPAY_VA',
    label: 'ECPay ATM/VA (Taiwan TWD)',
    default_currency: 'TWD',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'x-ecpay-signature',
    tx_id_path: 'TradeNo',
    amount_path: 'TradeAmt',
    memo_path: 'MerchantTradeNo',
    amount_in_major: true,
  },
  TPAY: {
    code: 'TPAY',
    label: 'Tpay / Przelewy24 BLIK (Poland PLN)',
    default_currency: 'PLN',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'x-jws-signature',
    tx_id_path: 'tr_id',
    amount_path: 'tr_paid',
    memo_path: 'tr_crc',
    amount_in_major: true,
  },
  SBP_TOCHKA: {
    code: 'SBP_TOCHKA',
    label: 'Tochka SBP QR (Russia RUB)',
    default_currency: 'RUB',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'x-tochka-signature',
    tx_id_path: 'operationId',
    amount_path: 'amount',
    memo_path: 'purpose',
    amount_in_major: true,
  },
  CUSTOM: {
    code: 'CUSTOM',
    label: 'Custom JSON Balance Webhook',
    default_currency: 'USD',
    default_match_mode: 'MEMO_AND_AMOUNT',
    auth_scheme: 'HMAC_SHA256_HEX',
    signature_header: 'x-webhook-signature',
    tx_id_path: 'tx_id',
    amount_path: 'amount',
    memo_path: 'memo',
    amount_in_major: true,
  },
};

export const ALLOWED_UNIVERSAL_QR_HOSTS = new Set<string>([
  'api-merchant.payos.vn',
  'api.openpix.com.br',
  'api.hit-pay.com',
  'api.airwallex.com',
  'checkout.payway.com.kh',
  'prod.setu.co',
  'developer.easyslip.com',
  'api.slipok.com',
]);

export const SANDBOX_UNIVERSAL_QR_HOSTS = new Set<string>([
  'api.sandbox.hit-pay.com',
  'api-demo.airwallex.com',
  'checkout-sandbox.payway.com.kh',
  'uat.setu.co',
]);

/** Safe dot-path lookup immune to prototype pollution (__proto__, constructor, prototype blocked) */
export function safeGetByPath(obj: unknown, dotPath: string): unknown {
  if (!obj || typeof obj !== 'object' || !dotPath) return undefined;
  const parts = String(dotPath).split('.').filter(Boolean);
  let cur: any = obj;
  for (const part of parts) {
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
      return undefined;
    }
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}

/**
 * Pure TypeScript RFC-1321 MD5 hex digest (~45 lines, 0 npm deps, NO crypto.subtle.digest('MD5')).
 * Used exclusively for legacy VMQ webhook signature verification.
 */
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

export function md5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) M[j] = view.getUint32(offset + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F = 0, g = 0;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      const rot = (sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]));
      B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true); outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true); outView.setUint32(12, d0, true);
  return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacHex(algorithm: 'SHA-256' | 'SHA-512', secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: algorithm }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmacBase64(algorithm: 'SHA-256' | 'SHA-512', secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: algorithm }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  const bytes = new Uint8Array(sig);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** Outbound SSRF-locked fetch for Universal QR providers only */
export async function safeUniversalQrFetch(
  urlStr: string,
  init: RequestInit,
  options?: { sandboxMode?: boolean; fetchImpl?: typeof fetch }
): Promise<Response> {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new SellerGatewayConfigError('SSRF_BLOCKED', 'Invalid QR payment gateway endpoint URL.', 400);
  }
  const host = parsed.hostname.toLowerCase();
  const allowed =
    ALLOWED_UNIVERSAL_QR_HOSTS.has(host) ||
    (Boolean(options?.sandboxMode) && SANDBOX_UNIVERSAL_QR_HOSTS.has(host));
  if (parsed.protocol !== 'https:' || !allowed || !isSafeExternalUrl(urlStr)) {
    throw new SellerGatewayConfigError(
      'SSRF_HOST_NOT_ALLOWED',
      `Host "${host}" is not in ALLOWED_UNIVERSAL_QR_HOSTS.`,
      403
    );
  }
  const fn = options?.fetchImpl || fetch;
  return await fn(urlStr, {
    ...init,
    redirect: 'manual',
    signal: init.signal || AbortSignal.timeout(10_000),
  });
}

/** Event replay namespace: isolates CUSTOM_WEBHOOK per gateway, shares THAI_SLIP_OCR globally across EasySlip & SlipOK */
export function resolveUniversalQrEventNamespace(providerCode: string, gatewayId: string): string {
  const up = String(providerCode || '').toUpperCase().trim();
  if (up === 'EASYSLIP' || up === 'SLIPOK') return 'THAI_SLIP_OCR';
  if (up === 'CUSTOM_WEBHOOK') return `CUSTOM:${gatewayId}`;
  return up;
}

/** Single-valued webhook URL slug: lowercase preset_code for CUSTOM_WEBHOOK, else lowercase provider_code */
export function resolveUniversalQrWebhookSlug(providerCode: string, presetCode = ''): string {
  const up = String(providerCode || '').toUpperCase().trim();
  if (up === 'CUSTOM_WEBHOOK') {
    return String(presetCode || 'custom').toLowerCase().replace(/[^a-z0-9_]/g, '');
  }
  return up.toLowerCase().replace(/[^a-z0-9_]/g, '');
}

/** RAM isolate caches (60s positive/negative gateway auth cache + 8-fail/60s -> 5m bad-sig flood shield) */
const BAD_SIG_WINDOW_MS = 60_000;
const BAD_SIG_MAX_FAILS = 8;
const BAD_SIG_LOCK_MS = 300_000;
const GATEWAY_CACHE_TTL_MS = 60_000;

interface BadSigBucket {
  count: number;
  windowStart: number;
  lockedUntil: number;
}

const badSigLimiterMap = new Map<string, BadSigBucket>();
const gatewayLookupCache = new Map<string, { row: SellerQrGatewayRow | null; expiresAt: number }>();
const dynamicProviderTokenCache = new Map<string, { token: string; expiresAt: number }>();

export function resetUniversalQrCachesForTests(): void {
  badSigLimiterMap.clear();
  gatewayLookupCache.clear();
  dynamicProviderTokenCache.clear();
}

export function invalidateSellerUniversalQrCache(sellerId: string): void {
  const prefix = `${sellerId}:`;
  for (const key of Array.from(gatewayLookupCache.keys())) {
    if (key.startsWith(prefix)) gatewayLookupCache.delete(key);
  }
}

export function isUniversalQrBadSigLocked(bucketKey: string, nowMs = Date.now()): { locked: boolean; retryAfterSec: number } {
  const b = badSigLimiterMap.get(bucketKey);
  if (!b) return { locked: false, retryAfterSec: 0 };
  if (b.lockedUntil > nowMs) {
    return { locked: true, retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - nowMs) / 1000)) };
  }
  if (nowMs - b.windowStart > BAD_SIG_WINDOW_MS) {
    badSigLimiterMap.delete(bucketKey);
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordUniversalQrBadSig(bucketKey: string, nowMs = Date.now()): { locked: boolean; retryAfterSec: number } {
  let b = badSigLimiterMap.get(bucketKey);
  if (!b || nowMs - b.windowStart > BAD_SIG_WINDOW_MS) {
    b = { count: 1, windowStart: nowMs, lockedUntil: 0 };
  } else {
    b.count += 1;
  }
  if (b.count > BAD_SIG_MAX_FAILS) {
    b.lockedUntil = nowMs + BAD_SIG_LOCK_MS;
    badSigLimiterMap.set(bucketKey, b);
    return { locked: true, retryAfterSec: Math.ceil(BAD_SIG_LOCK_MS / 1000) };
  }
  badSigLimiterMap.set(bucketKey, b);
  return { locked: false, retryAfterSec: 0 };
}

export async function lookupUniversalQrGatewayBySlugCached(
  db: D1Database,
  sellerId: string,
  slugRaw: string,
  options?: { bypassCache?: boolean }
): Promise<SellerQrGatewayRow | null> {
  const slug = String(slugRaw || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const cacheKey = `${sellerId}:${slug}`;
  const now = Date.now();
  if (!options?.bypassCache) {
    const cached = gatewayLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.row;
    }
  }

  const upperSlug = slug.toUpperCase();
  const row = await db
    .prepare(`
      SELECT * FROM seller_qr_gateways
      WHERE seller_id = ?
        AND (
          (provider_code = 'CUSTOM_WEBHOOK' AND UPPER(preset_code) = ?)
          OR (provider_code <> 'CUSTOM_WEBHOOK' AND UPPER(provider_code) = ?)
        )
      LIMIT 1
    `)
    .bind(sellerId, upperSlug, upperSlug)
    .first<SellerQrGatewayRow>();

  // Cache both positive (active/locked row) and negative (null) for 60s
  gatewayLookupCache.set(cacheKey, { row: row || null, expiresAt: now + GATEWAY_CACHE_TTL_MS });
  return row || null;
}

/** Validate & normalize gateway payload for Seller CRUD */
export async function prepareSellerQrGatewayWrite(params: {
  provider_code: unknown;
  preset_code?: unknown;
  display_label?: unknown;
  settlement_currency?: unknown;
  match_mode?: unknown;
  public_account?: Record<string, any>;
  credentials?: Record<string, any> | null;
  existing_credentials_encrypted?: string | null;
  existing_webhook_secret_hash?: string | null;
  is_enabled?: unknown;
  priority_order?: unknown;
  secretKeyStr?: string;
}): Promise<{
  provider_code: string;
  preset_code: string;
  engine_type: UniversalQrEngineType;
  display_label: string;
  settlement_currency: SupportedFxCurrency;
  match_mode: UniversalQrMatchMode;
  public_account_json: string;
  credentials_encrypted: string | null;
  webhook_secret_hash: string | null;
  is_enabled: number;
  priority_order: number;
}> {
  const providerCode = String(params.provider_code || '').toUpperCase().trim();
  const spec = UNIVERSAL_QR_PROVIDERS[providerCode];
  if (!spec) {
    throw new SellerGatewayConfigError('UNSUPPORTED_QR_PROVIDER', `Unsupported QR provider "${providerCode}".`, 400);
  }

  let presetCode = '';
  if (providerCode === 'CUSTOM_WEBHOOK') {
    const rawPreset = String(params.preset_code || '').toUpperCase().trim();
    if (!rawPreset || !CUSTOM_WEBHOOK_PRESETS[rawPreset]) {
      throw new SellerGatewayConfigError(
        'INVALID_WEBHOOK_PRESET',
        `CUSTOM_WEBHOOK requires a valid preset_code (${Object.keys(CUSTOM_WEBHOOK_PRESETS).join(', ')}).`,
        400
      );
    }
    presetCode = rawPreset;
  }

  const presetSpec = presetCode ? CUSTOM_WEBHOOK_PRESETS[presetCode] : null;
  const isMultiCurrencyGateway =
    providerCode === 'HITPAY' || (providerCode === 'CUSTOM_WEBHOOK' && presetCode === 'CUSTOM');
  const fixedNativeCurrency = presetSpec?.default_currency || spec.default_currency;
  const allowedCurrencies = spec.allowed_currencies || [fixedNativeCurrency];
  const currency = normalizeFxCurrency(
    params.settlement_currency || fixedNativeCurrency
  );
  if (!isMultiCurrencyGateway && !allowedCurrencies.includes(currency)) {
    throw new SellerGatewayConfigError(
      'GATEWAY_CURRENCY_MISMATCH',
      `Local gateway ${presetCode || providerCode} only supports native currency ${allowedCurrencies.join('/')}, cannot configure ${currency}.`,
      400
    );
  }
  const matchModeRaw = String(
    params.match_mode || presetSpec?.default_match_mode || spec.default_match_mode
  )
    .toUpperCase()
    .trim() as UniversalQrMatchMode;

  if (!spec.allowed_match_modes.includes(matchModeRaw)) {
    throw new SellerGatewayConfigError(
      'INVALID_MATCH_MODE',
      `Match mode "${matchModeRaw}" is incompatible with ${providerCode} (allowed: ${spec.allowed_match_modes.join(', ')}).`,
      400
    );
  }

  const displayLabel = String(params.display_label || presetSpec?.label || providerCode).trim().slice(0, 80);
  if (displayLabel.length < 2) {
    throw new SellerGatewayConfigError('INVALID_DISPLAY_LABEL', 'Payment gateway display label must be at least 2 characters.', 400);
  }

  const publicAccount = params.public_account && typeof params.public_account === 'object' ? params.public_account : {};
  const isEnabled = params.is_enabled === false || Number(params.is_enabled) === 0 ? 0 : 1;
  const priorityOrder = Math.max(1, Math.min(999, Math.floor(Number(params.priority_order ?? 100) || 100)));

  let credsEncrypted = params.existing_credentials_encrypted || null;
  let webhookSecretHash = params.existing_webhook_secret_hash || null;

  if (params.credentials && typeof params.credentials === 'object' && Object.keys(params.credentials).length > 0) {
    const cleanCreds: Record<string, string> = {};
    for (const [k, v] of Object.entries(params.credentials)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        cleanCreds[k] = String(v).trim();
      }
    }
    if (Object.keys(cleanCreds).length > 0) {
      const secretForLen = cleanCreds.webhook_secret || cleanCreds.checksum_key || cleanCreds.api_key || cleanCreds.salt || '';
      if ((spec.engine_type === 'BALANCE_WEBHOOK' || providerCode === 'CUSTOM_WEBHOOK') && secretForLen.length < 16) {
        throw new SellerGatewayConfigError(
          'WEAK_WEBHOOK_SECRET',
          'Webhook secret for BALANCE_WEBHOOK / CUSTOM_WEBHOOK must be at least 16 characters.',
          400
        );
      }
      credsEncrypted = await encryptGatewaySecret(JSON.stringify(cleanCreds), params.secretKeyStr);
      if (secretForLen) {
        webhookSecretHash = await hashSecretSha256(secretForLen);
      }
    }
  }

  if (spec.requires_secret && isEnabled === 1 && !credsEncrypted) {
    throw new SellerGatewayConfigError(
      'MISSING_GATEWAY_CREDENTIALS',
      `Gateway ${providerCode} requires credentials/secret before enabling.`,
      400
    );
  }

  return {
    provider_code: providerCode,
    preset_code: presetCode,
    engine_type: spec.engine_type,
    display_label: displayLabel,
    settlement_currency: currency,
    match_mode: matchModeRaw,
    public_account_json: JSON.stringify(publicAccount),
    credentials_encrypted: credsEncrypted,
    webhook_secret_hash: webhookSecretHash,
    is_enabled: isEnabled,
    priority_order: priorityOrder,
  };
}

export async function decryptGatewayCredentialsJson(
  encrypted: string | null,
  secretKeyStr?: string
): Promise<Record<string, string>> {
  if (!encrypted) return {};
  const plain = await decryptGatewaySecret(encrypted, secretKeyStr);
  const parsed = JSON.parse(plain);
  return parsed && typeof parsed === 'object' ? parsed : {};
}

/** Allocate an unused minor-unit suffix for EXACT_AMOUNT_ONLY intents */
export async function allocateUniqueSuffixMinor(
  db: D1Database,
  sellerId: string,
  currency: SupportedFxCurrency,
  baseMinorAmount: number,
  exponent: 0 | 2
): Promise<number> {
  const activeRows = await db
    .prepare(`
      SELECT payable_minor_amount FROM seller_qr_payment_intents
      WHERE seller_id = ? AND settlement_currency = ? AND status = 'PENDING' AND match_mode = 'EXACT_AMOUNT_ONLY'
    `)
    .bind(sellerId, currency)
    .all<{ payable_minor_amount: number }>();

  const used = new Set((activeRows.results || []).map((r) => Number(r.payable_minor_amount)));
  const maxSuffix = exponent === 2 ? 99 : 499;
  const startByte = new Uint8Array(1);
  crypto.getRandomValues(startByte);
  const offset = (startByte[0] % maxSuffix) + 1;

  for (let i = 0; i < maxSuffix; i++) {
    const candidate = ((offset + i - 1) % maxSuffix) + 1;
    if (!used.has(baseMinorAmount + candidate)) {
      return candidate;
    }
  }
  throw new SellerGatewayConfigError(
    'EXACT_AMOUNT_SLOTS_FULL',
    'Too many pending orders with the same amount on this gateway. Please try again shortly.',
    429
  );
}

const THAI_BANK_CANONICAL_MAP: Record<string, string> = {
  '002': 'BBL', BBL: 'BBL', BANGKOK: 'BBL',
  '004': 'KBANK', KBANK: 'KBANK', KASIKORN: 'KBANK',
  '006': 'KTB', KTB: 'KTB', KRUNGTHAI: 'KTB',
  '011': 'TTB', TTB: 'TTB', TMB: 'TTB',
  '014': 'SCB', SCB: 'SCB', SIAMCOMMERCIAL: 'SCB',
  '022': 'CIMB', CIMB: 'CIMB', CIMBT: 'CIMB',
  '024': 'UOB', UOB: 'UOB', UOBT: 'UOB',
  '025': 'BAY', BAY: 'BAY', KRUNGSRI: 'BAY',
  '030': 'GSB', GSB: 'GSB',
  '033': 'GHB', GHB: 'GHB',
  '034': 'BAAC', BAAC: 'BAAC',
  '067': 'TISCO', TISCO: 'TISCO',
  '069': 'KKP', KKP: 'KKP',
  '070': 'ICBC', ICBC: 'ICBC',
  '073': 'LH', LH: 'LH', LHBANK: 'LH',
};

export function normalizeThaiBankCode(raw: unknown): string {
  const clean = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return '';
  if (THAI_BANK_CANONICAL_MAP[clean]) return THAI_BANK_CANONICAL_MAP[clean];
  const padded = /^\d{1,3}$/.test(clean) ? clean.padStart(3, '0') : clean;
  return THAI_BANK_CANONICAL_MAP[padded] || clean;
}

/** Verify Thai Slip OCR receiver against seller's configured PromptPay proxy or bank account */
export function verifyThaiSlipReceiver(
  slipData: Record<string, any>,
  publicAccount: Record<string, any>
): { status: 'VERIFIED' | 'MANUAL_REVIEW' | 'MISMATCH'; reason: string } {
  const configuredProxyDigits = String(publicAccount.proxy_value || publicAccount.proxyValue || '').replace(/\D+/g, '');
  const configuredBankDigits = String(publicAccount.account_number || publicAccount.accountNumber || '').replace(/\D+/g, '');
  const configuredBankCode = normalizeThaiBankCode(publicAccount.receiving_bank_code || publicAccount.bank_code || '');

  const receiver = slipData?.receiver || slipData?.data?.receiver || {};
  const slipProxyRaw = String(receiver?.account?.proxy?.account || receiver?.proxy?.value || '');
  const slipProxy = slipProxyRaw.replace(/\D+/g, '');
  const slipBankRaw = String(receiver?.account?.bank?.account || receiver?.account?.value || '');
  const slipBankDigits = slipBankRaw.replace(/\D+/g, '');
  const slipBankId = normalizeThaiBankCode(receiver?.bank?.id || receiver?.bank?.short || slipData?.receivingBank || '');

  const normalizeThaiProxyDigits = (d: string): string =>
    d.length === 11 && d.startsWith('66') ? `0${d.slice(2)}` : d;

  // 1. Proxy match (PromptPay mobile / national ID — full exact match when unmasked, or full revealed/position-aligned mask match >= 4 digits)
  if (configuredProxyDigits && slipProxy) {
    const normCfgProxy = normalizeThaiProxyDigits(configuredProxyDigits);
    const normSlipProxy = normalizeThaiProxyDigits(slipProxy);
    if (normSlipProxy === normCfgProxy) {
      return { status: 'VERIFIED', reason: 'EXACT_PROXY_MATCH' };
    }
    const compactProxyMask = slipProxyRaw.replace(/[^0-9xX*]/g, '');
    const proxyHasMaskChars = /[xX*]/.test(compactProxyMask);
    if (!proxyHasMaskChars) {
      return { status: 'MISMATCH', reason: 'PROXY_FULL_MISMATCH' };
    }
    if (slipProxy.length >= 4 && normCfgProxy.length >= 4) {
      if (compactProxyMask.length > normCfgProxy.length) {
        return { status: 'MISMATCH', reason: 'PROXY_LENGTH_MISMATCH' };
      }
      const alignedCfg = normCfgProxy.slice(-compactProxyMask.length);
      let allPositionsOk = true;
      let literalMatches = 0;
      for (let i = 0; i < compactProxyMask.length; i++) {
        const ch = compactProxyMask[i];
        if (ch === 'x' || ch === 'X' || ch === '*') continue;
        if (alignedCfg[i] !== ch) {
          allPositionsOk = false;
          break;
        }
        literalMatches++;
      }
      if (allPositionsOk && literalMatches >= 4) {
        return { status: 'VERIFIED', reason: 'MASKED_PROXY_ALIGNED_MATCH' };
      }
      return { status: 'MISMATCH', reason: 'PROXY_MASK_MISMATCH' };
    }
    return { status: 'MANUAL_REVIEW', reason: 'PROXY_TOO_MASKED' };
  }

  // 2. Masked bank account match (e.g. SCB 'xxx-x-xx482-9' or KBank 'xxx-x-x4829-x' -> >= 4 revealed digits + receiving_bank_code)
  if (configuredBankDigits && slipBankDigits) {
    if (configuredBankCode && slipBankId && slipBankId !== configuredBankCode) {
      return { status: 'MISMATCH', reason: `BANK_CODE_MISMATCH:${slipBankId}!=${configuredBankCode}` };
    }
    if (slipBankDigits.length >= 4 && configuredBankDigits.length >= 4) {
      const checkLen = Math.min(slipBankDigits.length, configuredBankDigits.length);
      const slipTail = slipBankDigits.slice(-checkLen);
      const cfgTail = configuredBankDigits.slice(-checkLen);

      // Position-aligned masked pattern match (handles KBank trailing mask like 'xxx-x-x4829-x' against '0123448290')
      const compactMask = slipBankRaw.replace(/[^0-9xX*]/g, '');
      const hasMaskChars = /[xX*]/.test(compactMask);
      let maskedAlignedMatch = false;
      if (hasMaskChars && compactMask.length >= 4 && compactMask.length <= configuredBankDigits.length) {
        const alignedCfg = configuredBankDigits.slice(-compactMask.length);
        let allPositionsOk = true;
        let literalMatches = 0;
        for (let i = 0; i < compactMask.length; i++) {
          const ch = compactMask[i];
          if (ch === 'x' || ch === 'X' || ch === '*') continue;
          if (alignedCfg[i] !== ch) {
            allPositionsOk = false;
            break;
          }
          literalMatches++;
        }
        maskedAlignedMatch = allPositionsOk && literalMatches >= 4;
      }

      if (slipTail === cfgTail || maskedAlignedMatch) {
        if (configuredBankCode && !slipBankId) {
          return { status: 'MANUAL_REVIEW', reason: 'BANK_CODE_MISSING_ON_SLIP' };
        }
        return { status: 'VERIFIED', reason: 'MASKED_BANK_ACCOUNT_MATCH' };
      }
      return { status: 'MISMATCH', reason: 'BANK_ACCOUNT_TAIL_MISMATCH' };
    }
    return { status: 'MANUAL_REVIEW', reason: 'BANK_ACCOUNT_INSUFFICIENT_DIGITS' };
  }

  return { status: 'MANUAL_REVIEW', reason: 'RECEIVER_DATA_INCOMPLETE' };
}

/** Generate dynamic QR via Engine 2 API provider (PAYOS, OPENPIX, HITPAY) */
async function callDynamicQrProviderApi(params: {
  gateway: SellerQrGatewayRow;
  creds: Record<string, string>;
  amountMinor: number;
  exponent: 0 | 2;
  memoCode: string;
  orderCode: string;
  webhookUrl: string;
  returnUrl: string;
  fetchImpl?: typeof fetch;
}): Promise<{ externalIntentId: string; qrPayload: string | null; qrImageUrl: string | null; checkoutUrl: string | null }> {
  const { gateway, creds, amountMinor, exponent, memoCode, orderCode, webhookUrl, returnUrl, fetchImpl } = params;
  const pubAcc = (() => {
    try { return JSON.parse(gateway.public_account_json || '{}'); } catch { return {}; }
  })();
  const sandboxMode = Boolean(pubAcc?.sandbox_mode);

  if (gateway.provider_code === 'PAYOS') {
    const clientId = creds.client_id || '';
    const apiKey = creds.api_key || '';
    const checksumKey = creds.checksum_key || creds.webhook_secret || '';
    if (!clientId || !apiKey || !checksumKey) {
      throw new SellerGatewayConfigError('PAYOS_CREDS_INCOMPLETE', 'PayOS requires client_id, api_key, and checksum_key.', 400);
    }
    const numericOrderCode = Number(String(Date.now()).slice(-9)) * 10 + Math.floor(secureRandomFloat() * 9);
    const description = memoCode.slice(0, 25);
    const signData = `amount=${amountMinor}&cancelUrl=${returnUrl}&description=${description}&orderCode=${numericOrderCode}&returnUrl=${returnUrl}`;
    const signature = await hmacHex('SHA-256', checksumKey, signData);
    const res = await safeUniversalQrFetch(
      'https://api-merchant.payos.vn/v2/payment-requests',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': clientId,
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          orderCode: numericOrderCode,
          amount: amountMinor,
          description,
          cancelUrl: returnUrl,
          returnUrl,
          signature,
        }),
      },
      { fetchImpl }
    );
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.data?.qrCode) {
      throw new SellerGatewayConfigError('PAYOS_API_ERROR', json?.desc || `PayOS returned HTTP ${res.status}`, 502);
    }
    return {
      externalIntentId: String(json.data.paymentLinkId || numericOrderCode),
      qrPayload: String(json.data.qrCode),
      qrImageUrl: null,
      checkoutUrl: json.data.checkoutUrl ? String(json.data.checkoutUrl) : null,
    };
  }

  if (gateway.provider_code === 'OPENPIX') {
    const appId = creds.app_id || creds.api_key || '';
    if (!appId) {
      throw new SellerGatewayConfigError('OPENPIX_CREDS_INCOMPLETE', 'OpenPix requires AppID.', 400);
    }
    const res = await safeUniversalQrFetch(
      'https://api.openpix.com.br/api/v1/charge',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: appId },
        body: JSON.stringify({
          correlationID: memoCode,
          value: amountMinor,
          comment: `Order ${orderCode} ${memoCode}`.slice(0, 140),
        }),
      },
      { fetchImpl }
    );
    const json: any = await res.json().catch(() => ({}));
    const charge = json?.charge || json;
    if (!res.ok || !charge?.brCode) {
      throw new SellerGatewayConfigError('OPENPIX_API_ERROR', json?.error || `OpenPix returned HTTP ${res.status}`, 502);
    }
    return {
      externalIntentId: String(charge.correlationID || charge.transactionID || memoCode),
      qrPayload: String(charge.brCode),
      qrImageUrl: charge.qrCodeImage ? String(charge.qrCodeImage) : null,
      checkoutUrl: charge.paymentLinkUrl ? String(charge.paymentLinkUrl) : null,
    };
  }

  if (gateway.provider_code === 'HITPAY') {
    const apiKey = creds.api_key || '';
    if (!apiKey) {
      throw new SellerGatewayConfigError('HITPAY_CREDS_INCOMPLETE', 'HitPay requires API Key.', 400);
    }
    const baseUrl = sandboxMode ? 'https://api.sandbox.hit-pay.com' : 'https://api.hit-pay.com';
    const res = await safeUniversalQrFetch(
      `${baseUrl}/v1/payment-requests`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-BUSINESS-API-KEY': apiKey,
        },
        body: JSON.stringify({
          amount: formatMinorUnits(amountMinor, exponent),
          currency: gateway.settlement_currency,
          reference_number: memoCode,
          webhook: webhookUrl,
          redirect_url: returnUrl,
          generate_qr: true,
        }),
      },
      { sandboxMode, fetchImpl }
    );
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || (!json?.id && !json?.url)) {
      throw new SellerGatewayConfigError('HITPAY_API_ERROR', json?.message || `HitPay returned HTTP ${res.status}`, 502);
    }
    return {
      externalIntentId: String(json.id || memoCode),
      qrPayload: json?.qr_code_data?.qr_code ? String(json.qr_code_data.qr_code) : null,
      qrImageUrl: json?.qr_code_data?.qr_code_url ? String(json.qr_code_data.qr_code_url) : null,
      checkoutUrl: json?.url ? String(json.url) : null,
    };
  }

  if (gateway.provider_code === 'AIRWALLEX') {
    const clientId = creds.client_id || '';
    const apiKey = creds.api_key || '';
    if (!clientId || !apiKey) {
      throw new SellerGatewayConfigError('AIRWALLEX_CREDS_INCOMPLETE', 'Airwallex requires client_id and api_key.', 400);
    }
    const baseUrl = sandboxMode ? 'https://api-demo.airwallex.com' : 'https://api.airwallex.com';
    const tokenKey = `airwallex:${gateway.id}:${sandboxMode ? 'sbx' : 'prod'}`;
    let bearerToken = '';
    const cachedTok = dynamicProviderTokenCache.get(tokenKey);
    if (cachedTok && cachedTok.expiresAt > Date.now() + 30_000) {
      bearerToken = cachedTok.token;
    } else {
      const authRes = await safeUniversalQrFetch(
        `${baseUrl}/api/v1/authentication/login`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-client-id': clientId,
            'x-api-key': apiKey,
          },
          body: '{}',
        },
        { sandboxMode, fetchImpl }
      );
      const authJson: any = await authRes.json().catch(() => ({}));
      if (!authRes.ok || !authJson?.token) {
        throw new SellerGatewayConfigError('AIRWALLEX_AUTH_ERROR', authJson?.message || `Airwallex OAuth returned HTTP ${authRes.status}`, 502);
      }
      bearerToken = String(authJson.token);
      const expMs = authJson.expires_at ? Date.parse(String(authJson.expires_at)) : NaN;
      dynamicProviderTokenCache.set(tokenKey, {
        token: bearerToken,
        expiresAt: Number.isFinite(expMs) ? expMs : Date.now() + 20 * 60_000,
      });
    }

    const createRes = await safeUniversalQrFetch(
      `${baseUrl}/api/v1/pa/payment_intents/create`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
        },
        body: JSON.stringify({
          request_id: `${memoCode}_${Date.now()}`,
          amount: Number(formatMinorUnits(amountMinor, exponent)),
          currency: gateway.settlement_currency,
          merchant_order_id: memoCode,
          return_url: returnUrl,
        }),
      },
      { sandboxMode, fetchImpl }
    );
    const json: any = await createRes.json().catch(() => ({}));
    if (!createRes.ok || !json?.id) {
      throw new SellerGatewayConfigError('AIRWALLEX_API_ERROR', json?.message || `Airwallex returned HTTP ${createRes.status}`, 502);
    }

    let finalObj = json;
    const inferAirwallexPmType = (preset: string | null | undefined, curr: string): string => {
      const p = String(preset || '').toUpperCase();
      if (p.includes('ALIPAY_HK')) return 'alipayhk';
      if (p.includes('ALIPAY')) return 'alipaycn';
      if (p.includes('WECHAT')) return 'wechatpay';
      if (p.includes('PAYNOW')) return 'paynow';
      if (p.includes('PROMPTPAY')) return 'promptpay';
      if (p.includes('DUITNOW')) return 'duitnow';
      if (p.includes('QRIS')) return 'qris';
      if (p.includes('GCASH')) return 'gcash';
      if (p.includes('DANA')) return 'dana';
      if (p.includes('KAKAO')) return 'kakaopay';
      const c = String(curr || '').toUpperCase();
      if (c === 'SGD') return 'paynow';
      if (c === 'THB') return 'promptpay';
      if (c === 'MYR') return 'duitnow';
      if (c === 'HKD') return 'alipayhk';
      if (c === 'CNY') return 'alipaycn';
      if (c === 'IDR') return 'qris';
      return 'alipaycn';
    };
    const pmType = String(pubAcc?.payment_method_type || '').trim() || inferAirwallexPmType(gateway.preset_code, gateway.settlement_currency);
    if (!json?.next_action?.qrcode && !json?.qr_code && !json?.next_action?.url && !json?.hosted_url) {
      const confirmRes = await safeUniversalQrFetch(
        `${baseUrl}/api/v1/pa/payment_intents/${encodeURIComponent(String(json.id))}/confirm`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${bearerToken}`,
          },
          body: JSON.stringify({
            request_id: `${memoCode}_cfm_${Date.now()}`,
            payment_method: {
              type: pmType,
              [pmType]: { flow: 'qrcode' },
            },
          }),
        },
        { sandboxMode, fetchImpl }
      );
      const cfmJson: any = await confirmRes.json().catch(() => ({}));
      if (!confirmRes.ok || !cfmJson?.id) {
        throw new SellerGatewayConfigError(
          'AIRWALLEX_CONFIRM_ERROR',
          cfmJson?.message || `Airwallex confirm (${pmType}) returned HTTP ${confirmRes.status}`,
          502
        );
      }
      finalObj = cfmJson;
    }

    const awxQrPayload = finalObj?.next_action?.qrcode
      ? String(finalObj.next_action.qrcode)
      : finalObj?.qr_code
        ? String(finalObj.qr_code)
        : null;
    const awxQrImageUrl = finalObj?.next_action?.qr_code_url ? String(finalObj.next_action.qr_code_url) : null;
    const awxCheckoutUrl = finalObj?.next_action?.url
      ? String(finalObj.next_action.url)
      : finalObj?.hosted_url
        ? String(finalObj.hosted_url)
        : null;
    if (!awxQrPayload && !awxQrImageUrl && !awxCheckoutUrl) {
      throw new SellerGatewayConfigError(
        'AIRWALLEX_NO_QR_PAYLOAD',
        'Airwallex did not return a valid QR code or payment URL.',
        502
      );
    }

    return {
      externalIntentId: String(finalObj.id || memoCode),
      qrPayload: awxQrPayload,
      qrImageUrl: awxQrImageUrl,
      checkoutUrl: awxCheckoutUrl,
    };
  }

  if (gateway.provider_code === 'ABA_PAYWAY') {
    const merchantId = String(creds.client_id || pubAcc?.merchant_id || '').trim();
    const apiKey = creds.api_key || '';
    if (!merchantId || !apiKey) {
      throw new SellerGatewayConfigError('ABA_PAYWAY_CREDS_INCOMPLETE', 'ABA PayWay requires merchant_id (client_id) and api_key.', 400);
    }
    const baseUrl = sandboxMode ? 'https://checkout-sandbox.payway.com.kh' : 'https://checkout.payway.com.kh';
    const d = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const reqTime = `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}`;
    const tranId = memoCode.slice(0, 20);
    const amountStr = formatMinorUnits(amountMinor, exponent);
    const paymentOption = 'abapay_khqr';
    const callbackB64 = btoa(webhookUrl);
    const lifetimeMin = 15;
    const qrImageTemplate = 'template3_color';
    // Official ABA PayWay v1 /generate-qr positional HMAC-SHA512 preimage (omitted optional fields = empty string):
    // req_time + merchant_id + tran_id + amount + [items..purchase_type] + payment_option + callback_url + [return_deeplink] + currency + [custom_fields..payout] + lifetime + qr_image_template
    const hashStr = `${reqTime}${merchantId}${tranId}${amountStr}${paymentOption}${callbackB64}${gateway.settlement_currency}${lifetimeMin}${qrImageTemplate}`;
    const hash = await hmacBase64('SHA-512', apiKey, hashStr);

    const res = await safeUniversalQrFetch(
      `${baseUrl}/api/payment-gateway/v1/payments/generate-qr`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          req_time: reqTime,
          merchant_id: merchantId,
          tran_id: tranId,
          amount: Number(amountStr),
          currency: gateway.settlement_currency,
          payment_option: paymentOption,
          callback_url: callbackB64,
          lifetime: lifetimeMin,
          qr_image_template: qrImageTemplate,
          hash,
        }),
      },
      { sandboxMode, fetchImpl }
    );
    const json: any = await res.json().catch(() => ({}));
    const qrString = json?.qrString || json?.data?.qrString || null;
    if (!res.ok || (!qrString && !json?.qrImage && !json?.abapay_deeplink)) {
      throw new SellerGatewayConfigError(
        'ABA_PAYWAY_API_ERROR',
        json?.status?.message || json?.message || `ABA PayWay returned HTTP ${res.status}`,
        502
      );
    }
    return {
      externalIntentId: String(json?.tran_id || tranId),
      qrPayload: qrString ? String(qrString) : null,
      qrImageUrl: json?.qrImage ? String(json.qrImage) : null,
      checkoutUrl: json?.abapay_deeplink ? String(json.abapay_deeplink) : null,
    };
  }

  if (gateway.provider_code === 'SETU_UPI') {
    const schemeId = String(creds.client_id || pubAcc?.scheme_id || '').trim();
    const secret = creds.api_key || creds.webhook_secret || '';
    if (!schemeId || !secret) {
      throw new SellerGatewayConfigError('SETU_UPI_CREDS_INCOMPLETE', 'Setu UPI requires scheme_id (client_id) and secret (api_key).', 400);
    }
    const baseUrl = sandboxMode ? 'https://uat.setu.co' : 'https://prod.setu.co';
    const tokenKey = `setu:${gateway.id}:${sandboxMode ? 'sbx' : 'prod'}`;
    let bearerToken = '';
    const cachedTok = dynamicProviderTokenCache.get(tokenKey);
    if (cachedTok && cachedTok.expiresAt > Date.now() + 30_000) {
      bearerToken = cachedTok.token;
    } else {
      const authRes = await safeUniversalQrFetch(
        `${baseUrl}/api/v2/auth/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientID: schemeId, secret }),
        },
        { sandboxMode, fetchImpl }
      );
      const authJson: any = await authRes.json().catch(() => ({}));
      const tok = authJson?.data?.token || authJson?.token || '';
      if (!authRes.ok || !tok) {
        throw new SellerGatewayConfigError('SETU_UPI_AUTH_ERROR', authJson?.error?.detail || authJson?.message || `Setu Auth returned HTTP ${authRes.status}`, 502);
      }
      bearerToken = String(tok);
      dynamicProviderTokenCache.set(tokenKey, {
        token: bearerToken,
        expiresAt: Date.now() + 10 * 60_000,
      });
    }

    const productInstanceId = String(creds.product_instance_id || schemeId || '').trim();
    const res = await safeUniversalQrFetch(
      `${baseUrl}/api/v2/payment-links`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearerToken}`,
          'X-Setu-Product-Instance-ID': productInstanceId,
        },
        body: JSON.stringify({
          amount: { value: amountMinor, currencyCode: 'INR' },
          amountExactness: 'EXACT',
          billerBillID: memoCode,
          name: `Order ${orderCode}`.slice(0, 60),
        }),
      },
      { sandboxMode, fetchImpl }
    );
    const json: any = await res.json().catch(() => ({}));
    const d = json?.data || json || {};
    const upiLink = d?.paymentLink?.upiLink || d?.upiLink || null;
    const shortUrl = d?.paymentLink?.shortURL || d?.shortURL || null;
    if (!res.ok || (!upiLink && !shortUrl && !d?.platformBillID)) {
      throw new SellerGatewayConfigError('SETU_UPI_API_ERROR', json?.error?.detail || json?.message || `Setu UPI returned HTTP ${res.status}`, 502);
    }
    return {
      externalIntentId: String(d.platformBillID || d.id || memoCode),
      qrPayload: upiLink ? String(upiLink) : null,
      qrImageUrl: d?.paymentLink?.qrImageUrl ? String(d.paymentLink.qrImageUrl) : null,
      checkoutUrl: shortUrl ? String(shortUrl) : null,
    };
  }

  throw new SellerGatewayConfigError('UNSUPPORTED_DYNAMIC_PROVIDER', `Dynamic QR API is not supported for ${gateway.provider_code}.`, 400);
}

/** Create or reuse an active PENDING universal QR intent for a seller's child orders in a parent order */
export function sanitizeUniversalQrExternalUrl(raw: unknown): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  if (url.startsWith('//')) {
    throw new SellerGatewayConfigError('INVALID_GATEWAY_URL', 'Gateway returned an unsafe protocol-relative URL.', 502);
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new SellerGatewayConfigError('INVALID_GATEWAY_URL', `Gateway returned disallowed URL protocol: ${parsed.protocol}`, 502);
    }
    return url;
  } catch (err) {
    if (err instanceof SellerGatewayConfigError) throw err;
    throw new SellerGatewayConfigError('INVALID_GATEWAY_URL', 'Gateway returned a malformed URL.', 502);
  }
}

export function sanitizeUniversalQrImageUrl(raw: unknown): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  if (url.startsWith('data:image/')) {
    if (
      url.length <= 512_000 &&
      /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(url)
    ) {
      return url;
    }
    throw new SellerGatewayConfigError('INVALID_GATEWAY_URL', 'Gateway returned an unsupported or oversized data URI QR image.', 502);
  }
  return sanitizeUniversalQrExternalUrl(url);
}

const ALLOWED_QR_APP_DEEPLINK_SCHEMES = new Set<string>(['abamobilebank:', 'payway:']);

export function sanitizeUniversalQrCheckoutOrDeeplinkUrl(raw: unknown): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  if (/[\x00-\x1f\x7f\s"'<>`\\]/.test(url) || url.length > 2048) {
    throw new SellerGatewayConfigError('INVALID_GATEWAY_URL', 'Gateway returned an unsafe checkout/deeplink URL.', 502);
  }
  try {
    const parsed = new URL(url);
    if (ALLOWED_QR_APP_DEEPLINK_SCHEMES.has(parsed.protocol.toLowerCase())) {
      return url;
    }
  } catch {
    throw new SellerGatewayConfigError('INVALID_GATEWAY_URL', 'Gateway returned a malformed URL.', 502);
  }
  return sanitizeUniversalQrExternalUrl(url);
}

export async function createOrReuseUniversalQrIntent(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  parentOrderId: string;
  payeeSellerId: string;
  orderIds: string[];
  orderCode: string;
  amountCore: number;
  gateway: SellerQrGatewayRow;
  origin: string;
  orderExpiresAtIso?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ intent: SellerQrPaymentIntentRow; reused: boolean }> {
  const { db, env, parentOrderId, payeeSellerId, orderIds, orderCode, amountCore, gateway, origin, fetchImpl } = params;
  if (gateway.admin_locked === 1 || gateway.is_enabled !== 1) {
    throw new SellerGatewayConfigError('GATEWAY_DISABLED_OR_LOCKED', 'This QR payment gateway is currently disabled or locked.', 403);
  }

  const nowIso = new Date().toISOString();
  // 1. Reuse unexpired PENDING intent if matching parent_order_id + payeeSellerId + gateway_id + amount_core
  const existing = await db
    .prepare(`
      SELECT * FROM seller_qr_payment_intents
      WHERE parent_order_id = ? AND seller_id = ? AND gateway_id = ? AND status = 'PENDING' AND expires_at > ?
      ORDER BY created_at DESC LIMIT 1
    `)
    .bind(parentOrderId, payeeSellerId, gateway.id, nowIso)
    .first<SellerQrPaymentIntentRow>();

  if (existing && Number(existing.amount_core) === Math.round(amountCore)) {
    return { intent: existing, reused: true };
  }

  // 2. FX conversion snapshot (BigInt ceiling)
  const fxRates = await getFxRates(db);
  const currency = normalizeFxCurrency(gateway.settlement_currency);
  const fxConv = convertCoreToMinorUnits(amountCore, currency, fxRates);
  const exponent = getCurrencyExponent(currency);
  const defaultExpiryMs = Date.now() + 15 * 60_000;
  const orderCapMs = params.orderExpiresAtIso ? Date.parse(String(params.orderExpiresAtIso)) : NaN;
  const effectiveExpiryMs =
    Number.isFinite(orderCapMs) && orderCapMs > Date.now()
      ? Math.min(defaultExpiryMs, orderCapMs)
      : defaultExpiryMs;
  const expiresAt = new Date(effectiveExpiryMs).toISOString();
  const pubAcc = (() => {
    try { return JSON.parse(gateway.public_account_json || '{}'); } catch { return {}; }
  })();
  const creds = gateway.credentials_encrypted
    ? await decryptGatewayCredentialsJson(gateway.credentials_encrypted, env.MARKETPLACE_CODE_KEY)
    : {};
  const webhookSlug = resolveUniversalQrWebhookSlug(gateway.provider_code, gateway.preset_code);
  const webhookUrl = `${origin}/api/webhooks/qr/${webhookSlug}/seller/${payeeSellerId}`;
  const returnUrl = `${origin}/`;

  // Retry loop (max 5) to handle rare Partial Unique Index collisions on EXACT_AMOUNT_ONLY
  for (let attempt = 0; attempt < 5; attempt++) {
    const uniqueSuffix =
      gateway.match_mode === 'EXACT_AMOUNT_ONLY'
        ? await allocateUniqueSuffixMinor(db, payeeSellerId, currency, fxConv.amountMinor, exponent)
        : 0;
    const payableMinor = fxConv.amountMinor + uniqueSuffix;
    const memoCode = generateUniversalQrMemoCode();
    const intentId = `qri_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;

    let externalIntentId: string | null = null;
    let qrPayload: string | null = null;
    let qrImageUrl: string | null = null;
    let checkoutUrl: string | null = null;

    if (gateway.engine_type === 'API_DYNAMIC_QR') {
      const apiRes = await callDynamicQrProviderApi({
        gateway,
        creds,
        amountMinor: payableMinor,
        exponent,
        memoCode,
        orderCode,
        webhookUrl,
        returnUrl,
        fetchImpl,
      });
      externalIntentId = apiRes.externalIntentId;
      qrPayload = apiRes.qrPayload;
      qrImageUrl = sanitizeUniversalQrImageUrl(apiRes.qrImageUrl);
      checkoutUrl = sanitizeUniversalQrCheckoutOrDeeplinkUrl(apiRes.checkoutUrl);
    } else {
      const spec = UNIVERSAL_QR_PROVIDERS[gateway.provider_code];
      const qrStd = (pubAcc.local_qr_standard || spec?.local_qr_standard) as LocalQrStandard | undefined;
      if (qrStd) {
        qrPayload = buildLocalQrByStandard({
          standard: qrStd,
          publicAccount: pubAcc,
          currency,
          amountMinor: payableMinor,
          memo: memoCode,
          matchMode: gateway.match_mode,
        });
      } else if (pubAcc.static_qr_payload) {
        qrPayload = String(pubAcc.static_qr_payload).trim();
      }
    }

    try {
      await db
        .prepare(`
          INSERT INTO seller_qr_payment_intents (
            id, parent_order_id, seller_id, order_ids_json, gateway_id, provider_code, preset_code,
            engine_type, match_mode, amount_core, settlement_currency, currency_exponent,
            fx_vnd_per_unit_snapshot, fx_spread_pct_snapshot, base_minor_amount, unique_suffix_minor,
            payable_minor_amount, paid_minor_amount, payment_memo_code, external_intent_id,
            qr_payload, qr_image_url, checkout_url, status, expires_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
        `)
        .bind(
          intentId,
          parentOrderId,
          payeeSellerId,
          JSON.stringify(orderIds),
          gateway.id,
          gateway.provider_code,
          gateway.preset_code || '',
          gateway.engine_type,
          gateway.match_mode,
          Math.round(amountCore),
          currency,
          exponent,
          fxConv.baseRate,
          fxConv.spreadPct,
          fxConv.amountMinor,
          uniqueSuffix,
          payableMinor,
          memoCode,
          externalIntentId,
          qrPayload,
          qrImageUrl,
          checkoutUrl,
          expiresAt,
          nowIso,
          nowIso
        )
        .run();

      const inserted = await db
        .prepare('SELECT * FROM seller_qr_payment_intents WHERE id = ? LIMIT 1')
        .bind(intentId)
        .first<SellerQrPaymentIntentRow>();
      if (inserted) return { intent: inserted, reused: false };
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (msg.includes('UNIQUE') && attempt < 4) {
        continue;
      }
      throw err;
    }
  }

  throw new SellerGatewayConfigError('INTENT_ALLOCATION_FAILED', 'Unable to allocate a unique QR payment session. Please retry.', 409);
}

export interface ParsedUniversalQrWebhookEvent {
  externalTxId: string;
  receivedMinorAmount: number;
  currency: string;
  memoText: string;
  externalIntentId: string | null;
  isTestPing: boolean;
  missingCurrency?: boolean;
}

function parseAmountToMinor(raw: unknown, exponent: 0 | 2, amountInMajor = true): number {
  const n = Number(String(raw ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (!amountInMajor || exponent === 0) return Math.round(n);
  return Math.round(n * 100);
}

function resolveWebhookEventCurrencyAndExponent(params: {
  rawCurrency: unknown;
  requireCurrency: boolean;
  fallbackNativeCurrency: SupportedFxCurrency;
}): { currency: string; exponent: 0 | 2; missingCurrency: boolean } {
  const normalized = String(params.rawCurrency ?? '').trim().toUpperCase();
  if (!normalized) {
    if (params.requireCurrency) {
      return { currency: '', exponent: 2, missingCurrency: true };
    }
    const fb = params.fallbackNativeCurrency;
    return { currency: fb, exponent: getCurrencyExponent(fb), missingCurrency: false };
  }
  const exp: 0 | 2 = isSupportedFxCurrency(normalized) ? getCurrencyExponent(normalized) : 2;
  return { currency: normalized, exponent: exp, missingCurrency: false };
}

/**
 * Parse Thai Slip OCR transaction timestamp (EasySlip `data.date` ISO-8601; SlipOK `data.transTimestamp` ISO
 * or `data.transDate` [YYYYMMDD | YYYY-MM-DD] + `data.transTime` [HH:mm:ss | HH:mm | HHmmss] in UTC+7).
 */
export function parseThaiSlipTimestampMs(rawData: Record<string, any> | null | undefined): number | null {
  if (!rawData || typeof rawData !== 'object') return null;

  const isoCandidate = String(rawData.transTimestamp || rawData.date || '').trim();
  if (isoCandidate) {
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(isoCandidate);
    const normalizedIso = hasTz
      ? isoCandidate
      : isoCandidate.replace(' ', 'T') + (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/.test(isoCandidate) ? ':00+07:00' : '+07:00');
    const parsed = Date.parse(normalizedIso);
    if (Number.isFinite(parsed)) return parsed;
  }

  const rawDate = String(rawData.transDate || '').trim();
  const rawTime = String(rawData.transTime || '').trim();
  if (!rawDate || !rawTime) return null;

  let year = '';
  let month = '';
  let day = '';
  const compactDate = rawDate.match(/^(\d{4})(\d{2})(\d{2})$/);
  const dashedDate = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (compactDate) {
    [, year, month, day] = compactDate;
  } else if (dashedDate) {
    [, year, month, day] = dashedDate;
  } else {
    return null;
  }

  let hh = '';
  let mm = '';
  let ss = '00';
  const fullColonTime = rawTime.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  const shortColonTime = rawTime.match(/^(\d{1,2}):(\d{2})$/);
  const compactTime = rawTime.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (fullColonTime) {
    hh = fullColonTime[1].padStart(2, '0');
    mm = fullColonTime[2];
    ss = fullColonTime[3];
  } else if (shortColonTime) {
    hh = shortColonTime[1].padStart(2, '0');
    mm = shortColonTime[2];
    ss = '00';
  } else if (compactTime) {
    [, hh, mm, ss] = compactTime;
  } else {
    return null;
  }

  const mNum = Number(month);
  const dNum = Number(day);
  const hNum = Number(hh);
  const minNum = Number(mm);
  const sNum = Number(ss);
  if (mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31 || hNum > 23 || minNum > 59 || sNum > 59) {
    return null;
  }

  const parsed = Date.parse(`${year}-${month}-${day}T${hh}:${mm}:${ss}+07:00`);
  return Number.isFinite(parsed) ? parsed : null;
}

async function sha256HexUpper(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function canonicalSortJsonDeep(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(canonicalSortJsonDeep);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = canonicalSortJsonDeep((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const norm = String(b64u || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const bin = atob(norm + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function verifyRsaSha256Signature(pemOrSpki: string, message: string, sigB64OrUrl: string): Promise<boolean> {
  try {
    const pemClean = String(pemOrSpki || '')
      .replace(/-----BEGIN [A-Z ]+-----/g, '')
      .replace(/-----END [A-Z ]+-----/g, '')
      .replace(/\s+/g, '');
    if (!pemClean || !sigB64OrUrl) return false;
    const keyBytes = base64UrlToBytes(pemClean);
    const key = await crypto.subtle.importKey(
      'spki',
      keyBytes as BufferSource,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = base64UrlToBytes(sigB64OrUrl);
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      sigBytes as BufferSource,
      new TextEncoder().encode(message) as BufferSource
    );
  } catch {
    return false;
  }
}

/** Verify signature in constant time and parse normalized event(s) for any webhook-capable provider */
export async function verifyAndParseUniversalQrWebhook(params: {
  request: Request;
  rawBody: string;
  gateway: SellerQrGatewayRow;
  creds: Record<string, string>;
}): Promise<{ verified: boolean; reason?: string; events: ParsedUniversalQrWebhookEvent[] }> {
  const { request, rawBody, gateway, creds } = params;
  const headers = request.headers;
  const provider = gateway.provider_code;
  const providerSpec = UNIVERSAL_QR_PROVIDERS[provider];
  const providerNativeCurrency: SupportedFxCurrency = providerSpec?.default_currency || 'USD';

  const tryJson = (): any => {
    try { return JSON.parse(rawBody || '{}'); } catch { return null; }
  };
  const tryForm = (): Record<string, string> | null => {
    const ct = (headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/x-www-form-urlencoded') && !rawBody.includes('=')) return null;
    try {
      const sp = new URLSearchParams(rawBody);
      const out: Record<string, string> = {};
      sp.forEach((v, k) => {
        if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') out[k] = v;
      });
      return Object.keys(out).length > 0 ? out : null;
    } catch {
      return null;
    }
  };

  // 1. PAYOS (HMAC-SHA256 over sorted key=value of data object)
  if (provider === 'PAYOS') {
    const checksumKey = creds.checksum_key || creds.webhook_secret || '';
    const json = tryJson();
    if (!checksumKey || !json || typeof json !== 'object') {
      return { verified: false, reason: 'INVALID_PAYOS_PAYLOAD', events: [] };
    }
    const sig = String(json.signature || headers.get('x-payos-signature') || '').trim().toLowerCase();
    const data = json.data && typeof json.data === 'object' ? json.data : {};
    const sortedKeys = Object.keys(data).sort();
    const canonical = sortedKeys
      .map((k) => {
        const v = data[k];
        return `${k}=${v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)}`;
      })
      .join('&');
    const expected = (await hmacHex('SHA-256', checksumKey, canonical)).toLowerCase();
    if (!sig || !timingSafeEqualStr(sig, expected)) {
      return { verified: false, reason: 'PAYOS_SIGNATURE_MISMATCH', events: [] };
    }
    const isPing = String(data.orderCode || '') === '123' || !data.amount;
    if (isPing) {
      return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: 'VND', memoText: '', externalIntentId: null, isTestPing: true }] };
    }
    const topCode = json.code !== undefined && json.code !== null ? String(json.code).trim() : '';
    const dataCode = data.code !== undefined && data.code !== null ? String(data.code).trim() : '';
    if ((topCode && topCode !== '00') || (dataCode && dataCode !== '00') || json.success === false) {
      return { verified: true, reason: `PAYOS_NON_SUCCESS_CODE_${topCode || dataCode || 'FALSE'}`, events: [] };
    }
    const evCurr = resolveWebhookEventCurrencyAndExponent({
      rawCurrency: data.currency,
      requireCurrency: false,
      fallbackNativeCurrency: 'VND',
    });
    return {
      verified: true,
      events: [{
        externalTxId: String(data.reference || data.paymentLinkId || data.orderCode),
        receivedMinorAmount: parseAmountToMinor(data.amount, evCurr.exponent, false),
        currency: evCurr.currency,
        memoText: String(data.description || ''),
        externalIntentId: String(data.paymentLinkId || data.orderCode || ''),
        isTestPing: false,
      }],
    };
  }

  // 2. OPENPIX (x-openpix-authorization / x-webhook-secret / authorization / x-openpix-signature HMAC / x-webhook-signature RSA-SHA256)
  if (provider === 'OPENPIX') {
    const secret = creds.webhook_secret || creds.app_id || '';
    const pubKeyPem = creds.public_key || '';
    if (!secret && !pubKeyPem) return { verified: false, reason: 'OPENPIX_SECRET_MISSING', events: [] };
    const providedAuth = String(
      headers.get('x-openpix-authorization') || headers.get('x-webhook-secret') || headers.get('authorization') || ''
    ).trim();
    const providedHmac = String(headers.get('x-openpix-signature') || '').trim().toLowerCase();
    const providedRsa = String(headers.get('x-webhook-signature') || '').trim();
    let ok = false;
    if (providedRsa && pubKeyPem) {
      ok = await verifyRsaSha256Signature(pubKeyPem, rawBody, providedRsa);
    }
    if (!ok && providedRsa && secret) {
      const expected = (await hmacHex('SHA-256', secret, rawBody)).toLowerCase();
      ok = timingSafeEqualStr(providedRsa.toLowerCase(), expected);
    }
    if (!ok && providedHmac && secret) {
      const expected = (await hmacHex('SHA-256', secret, rawBody)).toLowerCase();
      ok = timingSafeEqualStr(providedHmac, expected);
    }
    if (!ok && providedAuth && secret) {
      ok = timingSafeEqualStr(providedAuth, secret);
    }
    if (!ok) return { verified: false, reason: 'OPENPIX_AUTH_MISMATCH', events: [] };
    const json = tryJson() || {};
    const rawEventName = String(json.event || json.evento || '').toUpperCase().trim();
    const charge = json.charge || {};
    const pix = json.pix || {};
    const chargeStatus = String(charge.status || '').toUpperCase().trim();
    const isCompletedOpenPix =
      rawEventName === 'OPENPIX:CHARGE_COMPLETED' ||
      rawEventName === 'OPENPIX:TRANSACTION_RECEIVED' ||
      chargeStatus === 'COMPLETED';
    if (
      json.evento === 'teste_webhook' ||
      rawEventName === 'OPENPIX:TEST' ||
      (!json.charge && !json.pix) ||
      !isCompletedOpenPix
    ) {
      return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: 'BRL', memoText: '', externalIntentId: null, isTestPing: true }] };
    }
    const evCurr = resolveWebhookEventCurrencyAndExponent({
      rawCurrency: pix.currency ?? charge.currency,
      requireCurrency: false,
      fallbackNativeCurrency: 'BRL',
    });
    return {
      verified: true,
      events: [{
        externalTxId: String(pix.endToEndId || pix.transactionID || charge.transactionID || charge.correlationID || ''),
        receivedMinorAmount: parseAmountToMinor(pix.value ?? charge.value, evCurr.exponent, false),
        currency: evCurr.currency,
        memoText: String(charge.correlationID || charge.comment || ''),
        externalIntentId: String(charge.correlationID || charge.transactionID || ''),
        isTestPing: false,
      }],
    };
  }

  // 3. HITPAY (HMAC-SHA256 over sorted key+value concatenated without separator or raw body)
  if (provider === 'HITPAY') {
    const salt = creds.salt || creds.webhook_secret || '';
    if (!salt) return { verified: false, reason: 'HITPAY_SALT_MISSING', events: [] };
    const ct = (headers.get('content-type') || '').toLowerCase();
    let fields: Record<string, string> = {};
    if (ct.includes('application/x-www-form-urlencoded')) {
      const sp = new URLSearchParams(rawBody);
      sp.forEach((v, k) => { fields[k] = v; });
    } else {
      const json = tryJson() || {};
      for (const [k, v] of Object.entries(json)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        fields[k] = v === null || v === undefined ? '' : String(v);
      }
    }
    const providedHmac = String(fields.hmac || headers.get('hitpay-signature') || '').trim().toLowerCase();
    const sortedConcat = Object.keys(fields)
      .filter((k) => k !== 'hmac')
      .sort()
      .map((k) => `${k}${fields[k]}`)
      .join('');
    const expectedConcat = (await hmacHex('SHA-256', salt, sortedConcat)).toLowerCase();
    const expectedRaw = (await hmacHex('SHA-256', salt, rawBody)).toLowerCase();
    if (!providedHmac || (!timingSafeEqualStr(providedHmac, expectedConcat) && !timingSafeEqualStr(providedHmac, expectedRaw))) {
      return { verified: false, reason: 'HITPAY_HMAC_MISMATCH', events: [] };
    }
    const status = String(fields.status || '').trim().toLowerCase();
    if (status !== 'completed' && status !== 'succeeded') {
      return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: providerNativeCurrency, memoText: '', externalIntentId: null, isTestPing: true }] };
    }
    if (!fields.amount) {
      return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: providerNativeCurrency, memoText: '', externalIntentId: null, isTestPing: true }] };
    }
    const jsonV2 = ct.includes('application/x-www-form-urlencoded') ? null : tryJson();
    const nestedReq = jsonV2 && typeof jsonV2.payment_request === 'object' ? jsonV2.payment_request : null;
    const evCurr = resolveWebhookEventCurrencyAndExponent({
      rawCurrency: fields.currency || nestedReq?.currency,
      requireCurrency: true,
      fallbackNativeCurrency: 'SGD',
    });
    return {
      verified: true,
      events: [{
        externalTxId: String(fields.payment_id || fields.id || fields.payment_request_id || nestedReq?.id || ''),
        receivedMinorAmount: parseAmountToMinor(fields.amount, evCurr.exponent, true),
        currency: evCurr.currency,
        memoText: String(fields.reference_number || nestedReq?.reference_number || ''),
        externalIntentId: String(fields.payment_request_id || nestedReq?.id || fields.reference_number || fields.id || ''),
        isTestPing: false,
        ...(evCurr.missingCurrency ? { missingCurrency: true } : {}),
      }],
    };
  }

  // 3b. AIRWALLEX (x-signature HMAC-SHA256 over `${x-timestamp}${rawBody}`, ±300s replay guard, terminal `payment_intent.succeeded` only)
  if (provider === 'AIRWALLEX') {
    const secret = creds.webhook_secret || creds.api_key || '';
    if (!secret) return { verified: false, reason: 'AIRWALLEX_SECRET_MISSING', events: [] };
    const providedSig = String(headers.get('x-signature') || '').trim().toLowerCase();
    const rawTs = String(headers.get('x-timestamp') || '').trim();
    const tsNum = Number(rawTs);
    if (!providedSig || !rawTs || !Number.isFinite(tsNum) || tsNum <= 0) {
      return { verified: false, reason: 'AIRWALLEX_HEADERS_MISSING', events: [] };
    }
    const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
    if (Math.abs(Date.now() - tsMs) > 300_000) {
      return { verified: false, reason: 'AIRWALLEX_TIMESTAMP_EXPIRED', events: [] };
    }
    const expected = (await hmacHex('SHA-256', secret, `${rawTs}${rawBody}`)).toLowerCase();
    if (!timingSafeEqualStr(providedSig, expected)) {
      return { verified: false, reason: 'AIRWALLEX_SIGNATURE_MISMATCH', events: [] };
    }
    const json = tryJson() || {};
    const eventName = String(json.name || json.event || '').toLowerCase().trim();
    const obj = json?.data?.object || json?.data || {};
    if (eventName !== 'payment_intent.succeeded') {
      return {
        verified: true,
        events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: providerNativeCurrency, memoText: '', externalIntentId: null, isTestPing: true }],
      };
    }
    const evCurr = resolveWebhookEventCurrencyAndExponent({
      rawCurrency: obj.currency,
      requireCurrency: true,
      fallbackNativeCurrency: 'USD',
    });
    const amtMinor = parseAmountToMinor(obj.captured_amount ?? obj.amount, evCurr.exponent, true);
    if (amtMinor <= 0) {
      return {
        verified: true,
        events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: evCurr.currency || providerNativeCurrency, memoText: '', externalIntentId: null, isTestPing: true }],
      };
    }
    return {
      verified: true,
      events: [{
        externalTxId: String(json.id || obj.latest_payment_attempt?.id || obj.id || ''),
        receivedMinorAmount: amtMinor,
        currency: evCurr.currency,
        memoText: String(obj.merchant_order_id || ''),
        externalIntentId: String(obj.id || obj.merchant_order_id || ''),
        isTestPing: false,
        ...(evCurr.missingCurrency ? { missingCurrency: true } : {}),
      }],
    };
  }

  // 3c. ABA_PAYWAY (HMAC-SHA512 Base64 via x-aba-signature / x-payway-signature / body hash; terminal status=0/'0'/'APPROVED'/'SUCCESS')
  if (provider === 'ABA_PAYWAY') {
    const secret = creds.webhook_secret || creds.api_key || '';
    if (!secret) return { verified: false, reason: 'ABA_PAYWAY_SECRET_MISSING', events: [] };
    const json = tryJson() || tryForm() || null;
    if (!json || typeof json !== 'object') {
      return { verified: false, reason: 'INVALID_ABA_PAYWAY_PAYLOAD', events: [] };
    }
    const providedSig = String(
      headers.get('x-aba-signature') || headers.get('x-payway-signature') || json.hash || ''
    ).trim();
    if (!providedSig) {
      return { verified: false, reason: 'ABA_PAYWAY_SIGNATURE_MISSING', events: [] };
    }
    const tranId = String(json.tran_id || '').trim();
    const apv = String(json.apv || '').trim();
    const rawStatus = json.status === undefined || json.status === null ? '' : String(json.status).trim();
    const returnParams = String(json.return_params || '').trim();
    const expRawB64 = await hmacBase64('SHA-512', secret, rawBody);
    const expFieldsB64 = await hmacBase64('SHA-512', secret, `${tranId}${apv}${rawStatus}${returnParams}`);
    const expRawHex = (await hmacHex('SHA-512', secret, rawBody)).toLowerCase();
    const sigOk =
      timingSafeEqualStr(providedSig, expRawB64) ||
      timingSafeEqualStr(providedSig, expFieldsB64) ||
      timingSafeEqualStr(providedSig.toLowerCase(), expRawHex);
    if (!sigOk) {
      return { verified: false, reason: 'ABA_PAYWAY_SIGNATURE_MISMATCH', events: [] };
    }
    const statusUp = rawStatus.toUpperCase();
    const isSuccess = statusUp === '0' || statusUp === 'APPROVED' || statusUp === 'SUCCESS';
    if (!isSuccess || !tranId || json.amount === undefined || json.amount === null) {
      return {
        verified: true,
        events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: 'KHR', memoText: '', externalIntentId: null, isTestPing: true }],
      };
    }
    const evCurr = resolveWebhookEventCurrencyAndExponent({
      rawCurrency: json.currency,
      requireCurrency: true,
      fallbackNativeCurrency: 'KHR',
    });
    const amtMinor = parseAmountToMinor(json.amount, evCurr.exponent, true);
    if (amtMinor <= 0) {
      return {
        verified: true,
        events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: evCurr.currency || 'KHR', memoText: '', externalIntentId: null, isTestPing: true }],
      };
    }
    return {
      verified: true,
      events: [{
        externalTxId: String(apv || tranId),
        receivedMinorAmount: amtMinor,
        currency: evCurr.currency,
        memoText: tranId,
        externalIntentId: tranId,
        isTestPing: false,
        ...(evCurr.missingCurrency ? { missingCurrency: true } : {}),
      }],
    };
  }

  // 3d. SETU_UPI (x-setu-signature HMAC-SHA256 hex or base64 over rawBody; terminal PAYMENT_SUCCESSFUL only)
  if (provider === 'SETU_UPI') {
    const secret = creds.webhook_secret || creds.api_key || '';
    if (!secret) return { verified: false, reason: 'SETU_UPI_SECRET_MISSING', events: [] };
    const providedSig = String(headers.get('x-setu-signature') || '').trim();
    if (!providedSig) {
      return { verified: false, reason: 'SETU_UPI_SIGNATURE_MISSING', events: [] };
    }
    const expHex = (await hmacHex('SHA-256', secret, rawBody)).toLowerCase();
    const expB64 = await hmacBase64('SHA-256', secret, rawBody);
    const sigOk =
      timingSafeEqualStr(providedSig.toLowerCase(), expHex) ||
      timingSafeEqualStr(providedSig, expB64);
    if (!sigOk) {
      return { verified: false, reason: 'SETU_UPI_SIGNATURE_MISMATCH', events: [] };
    }
    const json = tryJson() || {};
    const evType = String(json.eventType || json.type || json.status || '').toUpperCase().trim();
    const d = json?.data && typeof json.data === 'object' ? json.data : json;
    if (evType !== 'PAYMENT_SUCCESSFUL') {
      return {
        verified: true,
        events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: 'INR', memoText: '', externalIntentId: null, isTestPing: true }],
      };
    }
    const evCurr = resolveWebhookEventCurrencyAndExponent({
      rawCurrency: d?.amountPaid?.currencyCode || d?.currency,
      requireCurrency: false,
      fallbackNativeCurrency: 'INR',
    });
    const amtMinor =
      d?.amountPaid?.value !== undefined && d?.amountPaid?.value !== null
        ? parseAmountToMinor(d.amountPaid.value, evCurr.exponent, false)
        : parseAmountToMinor(d?.amount, evCurr.exponent, true);
    if (amtMinor <= 0) {
      return {
        verified: true,
        events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: 'INR', memoText: '', externalIntentId: null, isTestPing: true }],
      };
    }
    return {
      verified: true,
      events: [{
        externalTxId: String(d.upiReferenceId || d.transactionId || json.eventId || d.platformBillID || ''),
        receivedMinorAmount: amtMinor,
        currency: evCurr.currency,
        memoText: String(d.billerBillID || ''),
        externalIntentId: String(d.platformBillID || d.billerBillID || ''),
        isTestPing: false,
      }],
    };
  }

  // 4. CASSO (secure-token header OR x-casso-signature V2 `t=...,v1=...` OR raw HMAC-SHA256)
  if (provider === 'CASSO') {
    const secret = creds.webhook_secret || creds.secure_token || '';
    if (!secret) return { verified: false, reason: 'CASSO_SECRET_MISSING', events: [] };
    const secureToken = String(headers.get('secure-token') || headers.get('x-casso-token') || '').trim();
    const rawCassoSig = String(headers.get('x-casso-signature') || '').trim();
    const json = tryJson() || {};
    let ok = false;
    if (secureToken) {
      ok = timingSafeEqualStr(secureToken, secret);
    } else if (rawCassoSig) {
      const v2Match = rawCassoSig.match(/t=(\d+)\s*,\s*v1=([a-fA-F0-9]+)/i);
      if (v2Match) {
        const tsPart = v2Match[1];
        const v1Hex = v2Match[2].toLowerCase();
        const sortedJsonStr = JSON.stringify(canonicalSortJsonDeep(json));
        const expSorted = (await hmacHex('SHA-256', secret, `${tsPart}.${sortedJsonStr}`)).toLowerCase();
        const expRaw = (await hmacHex('SHA-256', secret, `${tsPart}.${rawBody}`)).toLowerCase();
        ok = timingSafeEqualStr(v1Hex, expSorted) || timingSafeEqualStr(v1Hex, expRaw);
      } else {
        ok = timingSafeEqualStr(rawCassoSig.toLowerCase(), (await hmacHex('SHA-256', secret, rawBody)).toLowerCase());
      }
    }
    if (!ok) return { verified: false, reason: 'CASSO_AUTH_MISMATCH', events: [] };
    const list = Array.isArray(json.data) ? json.data : json.data ? [json.data] : [];
    if (list.length === 0) {
      return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: 'VND', memoText: '', externalIntentId: null, isTestPing: true }] };
    }
    const events: ParsedUniversalQrWebhookEvent[] = [];
    for (const item of list) {
      const evCurr = resolveWebhookEventCurrencyAndExponent({
        rawCurrency: item?.currency,
        requireCurrency: false,
        fallbackNativeCurrency: 'VND',
      });
      const amt = parseAmountToMinor(item?.amount, evCurr.exponent, false);
      if (amt <= 0) continue;
      events.push({
        externalTxId: String(item.tid || item.id || ''),
        receivedMinorAmount: amt,
        currency: evCurr.currency,
        memoText: String(item.description || ''),
        externalIntentId: null,
        isTestPing: false,
      });
    }
    return { verified: true, events };
  }

  // 5. CUSTOM_WEBHOOK (9 concrete presets + CUSTOM)
  if (provider === 'CUSTOM_WEBHOOK') {
    const preset = CUSTOM_WEBHOOK_PRESETS[gateway.preset_code] || CUSTOM_WEBHOOK_PRESETS.CUSTOM;
    const secret = creds.webhook_secret || '';
    if (!secret || secret.length < 16) {
      return { verified: false, reason: 'CUSTOM_SECRET_INVALID', events: [] };
    }

    const url = new URL(request.url);
    const json = tryJson();
    const formFields = !json ? tryForm() : null;
    const payloadObj: any = json || formFields;

    if (preset.auth_scheme === 'MD5_VMQ') {
      // VMQ sends payId, param, type, price, reallyPrice, sign (GET query, form-urlencoded, or JSON)
      const q = (k: string) => {
        if (json && Object.prototype.hasOwnProperty.call(json, k)) return String(json[k] ?? '');
        if (formFields && Object.prototype.hasOwnProperty.call(formFields, k)) return String(formFields[k] ?? '');
        return url.searchParams.get(k) ?? '';
      };
      const payId = q('payId');
      const param = q('param');
      const type = q('type');
      const price = q('price');
      const reallyPrice = q('reallyPrice');
      const sign = q('sign').trim().toLowerCase();
      const expected = md5Hex(`${payId}${param}${type}${price}${reallyPrice}${secret}`).toLowerCase();
      if (!sign || !timingSafeEqualStr(sign, expected)) {
        return { verified: false, reason: 'VMQ_MD5_MISMATCH', events: [] };
      }
      if (!payId || !reallyPrice) {
        return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: preset.default_currency, memoText: '', externalIntentId: null, isTestPing: true }] };
      }
      const evCurr = resolveWebhookEventCurrencyAndExponent({
        rawCurrency: q('currency'),
        requireCurrency: false,
        fallbackNativeCurrency: preset.default_currency,
      });
      return {
        verified: true,
        events: [{
          externalTxId: payId,
          receivedMinorAmount: parseAmountToMinor(reallyPrice, evCurr.exponent, true),
          currency: evCurr.currency,
          memoText: param || payId,
          externalIntentId: payId,
          isTestPing: false,
        }],
      };
    }

    const pubAcc = (() => {
      try { return JSON.parse(gateway.public_account_json || '{}'); } catch { return {}; }
    })();
    const sigHeaderName = String(pubAcc.signature_header || preset.signature_header || 'x-webhook-signature').toLowerCase();
    const providedSig = String(headers.get(sigHeaderName) || headers.get('x-webhook-signature') || '').trim();

    let customVerified = false;
    // ECPay VA form CheckMacValue SHA-256 support alongside HMAC-SHA256
    if (preset.code === 'ECPAY_VA' && formFields && formFields.CheckMacValue) {
      const hashKey = creds.hash_key || creds.api_key || secret;
      const hashIv = creds.hash_iv || creds.client_id || secret;
      const sortedPairs = Object.keys(formFields)
        .filter((k) => k !== 'CheckMacValue')
        .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
        .map((k) => `${k}=${formFields[k]}`)
        .join('&');
      const encoded = encodeURIComponent(`HashKey=${hashKey}&${sortedPairs}&HashIV=${hashIv}`)
        .toLowerCase()
        .replace(/%20/g, '+')
        .replace(/%2d/g, '-')
        .replace(/%5f/g, '_')
        .replace(/%2e/g, '.')
        .replace(/%21/g, '!')
        .replace(/%2a/g, '*')
        .replace(/%28/g, '(')
        .replace(/%29/g, ')');
      const expMac = await sha256HexUpper(encoded);
      if (timingSafeEqualStr(String(formFields.CheckMacValue).trim().toUpperCase(), expMac)) {
        customVerified = true;
      }
    }
    // Tpay form md5sum support alongside x-jws-signature HMAC/RS256
    let tpayMd5Verified = false;
    if (!customVerified && preset.code === 'TPAY' && formFields && formFields.md5sum) {
      const expMd5 = md5Hex(
        `${formFields.id || ''}${formFields.tr_id || ''}${formFields.tr_amount || ''}${formFields.tr_crc || ''}${secret}`
      ).toLowerCase();
      if (timingSafeEqualStr(String(formFields.md5sum).trim().toLowerCase(), expMd5)) {
        customVerified = true;
        tpayMd5Verified = true;
      }
    }
    // Tochka SBP RS256 JWT (rawBody = header.payload.sig) or x-jws-signature RS256 detached
    let tochkaJwtPayload: any = null;
    if (!customVerified && preset.code === 'SBP_TOCHKA' && creds.public_key && rawBody.split('.').length === 3) {
      const parts = rawBody.trim().split('.');
      const rsaOk = await verifyRsaSha256Signature(creds.public_key, `${parts[0]}.${parts[1]}`, parts[2]);
      if (rsaOk) {
        try {
          tochkaJwtPayload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
          customVerified = true;
        } catch {}
      }
    }
    if (!customVerified && preset.code === 'TPAY' && creds.public_key && providedSig.includes('..')) {
      const [hPart, sPart] = providedSig.split('..');
      const bodyB64u = bytesToBase64Url(new TextEncoder().encode(rawBody));
      if (await verifyRsaSha256Signature(creds.public_key, `${hPart}.${bodyB64u}`, sPart)) {
        customVerified = true;
      }
    }

    if (!customVerified) {
      if (preset.auth_scheme === 'HEADER_TOKEN') {
        if (!providedSig || !timingSafeEqualStr(providedSig, secret)) {
          return { verified: false, reason: 'HEADER_TOKEN_MISMATCH', events: [] };
        }
      } else {
        const algo = preset.auth_scheme === 'HMAC_SHA512_HEX' ? 'SHA-512' : 'SHA-256';
        const expected = (await hmacHex(algo, secret, rawBody)).toLowerCase();
        const cleanProvided = providedSig.replace(/^sha256=|^sha512=/i, '').trim().toLowerCase();
        // CekMutasi sends raw shared API signature token in `api-signature`; accept exact secret or HMAC
        const cekmutasiTokenOk =
          preset.code === 'CEKMUTASI' && Boolean(providedSig) && timingSafeEqualStr(providedSig, secret);
        if (!cekmutasiTokenOk && (!cleanProvided || !timingSafeEqualStr(cleanProvided, expected))) {
          return { verified: false, reason: 'CUSTOM_HMAC_MISMATCH', events: [] };
        }
      }
    }

    const effectiveJson = tochkaJwtPayload || payloadObj;
    const txPath = String(pubAcc.tx_id_path || preset.tx_id_path);
    const amtPath = String(pubAcc.amount_path || preset.amount_path);
    const memoPath = String(pubAcc.memo_path || preset.memo_path);
    const configuredCurrencyPath = String(pubAcc.currency_path || preset.currency_path || '').trim();
    const requireCurrency = gateway.preset_code === 'CUSTOM' || Boolean(configuredCurrencyPath);
    const effectiveCurrencyPath = configuredCurrencyPath || 'currency';
    const rootList = Array.isArray(effectiveJson)
      ? effectiveJson
      : preset.array_root_path
        ? safeGetByPath(effectiveJson, preset.array_root_path)
        : effectiveJson?.data && Array.isArray(effectiveJson.data)
          ? effectiveJson.data
          : effectiveJson
            ? [effectiveJson]
            : [];
    const items = Array.isArray(rootList) ? rootList : [];
    if (items.length === 0) {
      return { verified: true, events: [{ externalTxId: 'ping', receivedMinorAmount: 0, currency: preset.default_currency, memoText: '', externalIntentId: null, isTestPing: true }] };
    }

    const events: ParsedUniversalQrWebhookEvent[] = [];
    for (const item of items) {
      // Credit-only positive allowlist for Indonesian bank mutation feeds (SEC-12a: Moota CR / CekMutasi credit)
      if (preset.code === 'MOOTA' && String(item?.type || '').trim().toUpperCase() !== 'CR') {
        continue;
      }
      if (preset.code === 'CEKMUTASI' && String(item?.type || '').trim().toLowerCase() !== 'credit') {
        continue;
      }
      // Fail-closed terminal success checks for ECPay VA (RtnCode === '1') and Tpay (tr_status === 'TRUE')
      if (preset.code === 'ECPAY_VA' && String(item?.RtnCode ?? '').trim() !== '1') {
        continue;
      }
      if (preset.code === 'TPAY' && String(item?.tr_status ?? '').trim().toUpperCase() !== 'TRUE') {
        continue;
      }
      const txId = String(safeGetByPath(item, txPath) ?? '').trim();
      const rawCurrency = safeGetByPath(item, effectiveCurrencyPath);
      const evCurr = resolveWebhookEventCurrencyAndExponent({
        rawCurrency,
        requireCurrency,
        fallbackNativeCurrency: preset.default_currency,
      });
      const amtMinor = parseAmountToMinor(safeGetByPath(item, amtPath), evCurr.exponent, preset.amount_in_major !== false);
      if (preset.code === 'TPAY' && tpayMd5Verified) {
        const signedTrAmountMinor = parseAmountToMinor(item?.tr_amount, evCurr.exponent, preset.amount_in_major !== false);
        if (signedTrAmountMinor <= 0 || amtMinor !== signedTrAmountMinor) {
          continue;
        }
      }
      const memoText = String(safeGetByPath(item, memoPath) ?? '').trim();
      if (!txId || amtMinor <= 0) {
        if (items.length === 1) {
          events.push({ externalTxId: 'ping', receivedMinorAmount: 0, currency: preset.default_currency, memoText, externalIntentId: null, isTestPing: true });
        }
        continue;
      }
      events.push({
        externalTxId: txId,
        receivedMinorAmount: amtMinor,
        currency: evCurr.currency,
        memoText,
        externalIntentId: null,
        isTestPing: false,
        ...(evCurr.missingCurrency ? { missingCurrency: true } : {}),
      });
    }
    return { verified: true, events };
  }

  return { verified: false, reason: 'PROVIDER_NOT_WEBHOOK_CAPABLE', events: [] };
}

/** Call Thai Slip OCR provider (EasySlip or SlipOK) via SSRF-locked allowlist */
export async function verifyThaiSlipViaOcrProvider(params: {
  gateway: SellerQrGatewayRow;
  creds: Record<string, string>;
  slipPayloadText?: string;
  imageBytes?: ArrayBuffer;
  imageContentType?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  transRef: string;
  amountMinorThb: number;
  transTimestampMs: number | null;
  currency: string | null;
  rawData: Record<string, any>;
}> {
  const { gateway, creds, slipPayloadText, imageBytes, imageContentType, fetchImpl } = params;
  const apiKey = creds.api_key || creds.access_token || '';
  if (!apiKey) {
    throw new SellerGatewayConfigError('SLIP_OCR_KEY_MISSING', 'Missing API Key for Thai slip verification gateway.', 400);
  }

  if (gateway.provider_code === 'EASYSLIP') {
    let res: Response;
    if (slipPayloadText) {
      const url = `https://developer.easyslip.com/api/v1/verify?payload=${encodeURIComponent(slipPayloadText.trim())}`;
      res = await safeUniversalQrFetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
      }, { fetchImpl });
    } else if (imageBytes) {
      const form = new FormData();
      form.append('file', new Blob([imageBytes], { type: imageContentType || 'image/jpeg' }), 'slip.jpg');
      res = await safeUniversalQrFetch('https://developer.easyslip.com/api/v1/verify', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      }, { fetchImpl });
    } else {
      throw new SellerGatewayConfigError('SLIP_INPUT_REQUIRED', 'Please provide a slip QR string or slip image (<= 1 MiB).', 400);
    }
    const json: any = await res.json().catch(() => ({}));
    const d = json?.data || {};
    if (!res.ok || !d?.transRef) {
      throw new SellerGatewayConfigError('EASYSLIP_VERIFY_FAILED', json?.message || `EasySlip rejected slip verification (HTTP ${res.status}).`, 400);
    }
    const rawCurrency = d?.amount?.currency ?? d?.currency ?? null;
    return {
      transRef: String(d.transRef).trim(),
      amountMinorThb: parseAmountToMinor(d?.amount?.amount ?? d?.amount, 2, true),
      transTimestampMs: parseThaiSlipTimestampMs(d),
      currency: rawCurrency !== null && rawCurrency !== undefined && String(rawCurrency).trim() !== '' ? String(rawCurrency).trim().toUpperCase() : null,
      rawData: d,
    };
  }

  if (gateway.provider_code === 'SLIPOK') {
    const branchId = String(creds.branch_id || '').trim();
    if (!branchId || !/^[A-Za-z0-9_-]{1,40}$/.test(branchId)) {
      throw new SellerGatewayConfigError('SLIPOK_BRANCH_MISSING', 'SlipOK requires a valid branch_id.', 400);
    }
    const url = `https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`;
    let res: Response;
    if (slipPayloadText) {
      res = await safeUniversalQrFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-authorization': apiKey },
        body: JSON.stringify({ data: slipPayloadText.trim(), log: true }),
      }, { fetchImpl });
    } else if (imageBytes) {
      const form = new FormData();
      form.append('files', new Blob([imageBytes], { type: imageContentType || 'image/jpeg' }), 'slip.jpg');
      form.append('log', 'true');
      res = await safeUniversalQrFetch(url, {
        method: 'POST',
        headers: { 'x-authorization': apiKey },
        body: form,
      }, { fetchImpl });
    } else {
      throw new SellerGatewayConfigError('SLIP_INPUT_REQUIRED', 'Please provide a slip QR string or slip image (<= 1 MiB).', 400);
    }
    const json: any = await res.json().catch(() => ({}));
    const d = json?.data || {};
    if (!res.ok || !d?.transRef) {
      throw new SellerGatewayConfigError('SLIPOK_VERIFY_FAILED', json?.message || `SlipOK rejected slip verification (HTTP ${res.status}).`, 400);
    }
    const rawCurrency = d?.currency ?? d?.amount?.currency ?? null;
    return {
      transRef: String(d.transRef).trim(),
      amountMinorThb: parseAmountToMinor(d?.amount, 2, true),
      transTimestampMs: parseThaiSlipTimestampMs(d),
      currency: rawCurrency !== null && rawCurrency !== undefined && String(rawCurrency).trim() !== '' ? String(rawCurrency).trim().toUpperCase() : null,
      rawData: d,
    };
  }

  throw new SellerGatewayConfigError('UNSUPPORTED_SLIP_PROVIDER', `Slip OCR is not supported for ${gateway.provider_code}.`, 400);
}

/** Insert idempotent event record in seller_qr_webhook_events; returns { duplicate: true } on UNIQUE replay */
export async function recordUniversalQrEventAtomic(params: {
  db: D1Database;
  eventNamespace: string;
  externalTxId: string;
  sellerId: string;
  intentId: string | null;
  receivedMinorAmount: number;
  currency: string;
  processResult: string;
  rawPayloadForDigest: string;
}): Promise<{ inserted: boolean; duplicate: boolean; retryablePending?: boolean; eventId: string }> {
  const digest = await hashSecretSha256(params.rawPayloadForDigest || `${params.eventNamespace}:${params.externalTxId}`);
  const eventId = `qrev_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;
  try {
    await params.db
      .prepare(`
        INSERT INTO seller_qr_webhook_events (
          id, provider_code, external_tx_id, seller_id, intent_id,
          received_minor_amount, currency, process_result, payload_digest_sha256
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        eventId,
        params.eventNamespace,
        params.externalTxId,
        params.sellerId,
        params.intentId,
        Math.max(0, Math.round(params.receivedMinorAmount)),
        params.currency,
        params.processResult,
        digest
      )
      .run();
    return { inserted: true, duplicate: false, retryablePending: false, eventId };
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (msg.includes('UNIQUE') || msg.includes('SQLITE_CONSTRAINT')) {
      const existingEv = await params.db
        .prepare(`
          SELECT id, process_result FROM seller_qr_webhook_events
          WHERE provider_code = ? AND external_tx_id = ? AND seller_id = ?
          LIMIT 1
        `)
        .bind(params.eventNamespace, params.externalTxId, params.sellerId)
        .first<{ id?: string; process_result?: string }>()
        .catch(() => null);
      if (existingEv?.id && String(existingEv.process_result || '') === 'PENDING_SETTLE') {
        return { inserted: false, duplicate: false, retryablePending: true, eventId: String(existingEv.id) };
      }
      return { inserted: false, duplicate: true, retryablePending: false, eventId: String(existingEv?.id || eventId) };
    }
    throw err;
  }
}

/** Match an incoming payment event against PENDING (or expired late-paid) intents for a seller */
export async function findMatchingUniversalQrIntent(params: {
  db: D1Database;
  sellerId: string;
  gateway: SellerQrGatewayRow;
  event: ParsedUniversalQrWebhookEvent;
}): Promise<{ intent: SellerQrPaymentIntentRow | null; isLate: boolean }> {
  const { db, sellerId, gateway, event } = params;
  const nowIso = new Date().toISOString();

  // 1. API_ORDER_ID match by external_intent_id or memo code
  if (gateway.match_mode === 'API_ORDER_ID' && event.externalIntentId) {
    const byExt = await db
      .prepare(`
        SELECT * FROM seller_qr_payment_intents
        WHERE seller_id = ? AND provider_code = ? AND external_intent_id = ?
        ORDER BY created_at DESC LIMIT 1
      `)
      .bind(sellerId, gateway.provider_code, event.externalIntentId)
      .first<SellerQrPaymentIntentRow>();
    if (byExt) {
      return { intent: byExt, isLate: byExt.status === 'EXPIRED' || byExt.expires_at <= nowIso };
    }
  }

  // 2. Memo code extraction (P47[A-Z0-9]{8})
  const memoMatch = String(event.memoText || '').toUpperCase().match(/P47[A-Z0-9]{8}/);
  if (memoMatch) {
    const byMemo = await db
      .prepare(`
        SELECT * FROM seller_qr_payment_intents
        WHERE seller_id = ? AND payment_memo_code = ?
        LIMIT 1
      `)
      .bind(sellerId, memoMatch[0])
      .first<SellerQrPaymentIntentRow>();
    if (byMemo) {
      return { intent: byMemo, isLate: byMemo.status === 'EXPIRED' || byMemo.expires_at <= nowIso };
    }
  }

  // 3. EXACT_AMOUNT_ONLY match by (seller_id, currency, payable_minor_amount) among active PENDING/UNDERPAID intents
  if (gateway.match_mode === 'EXACT_AMOUNT_ONLY' && event.receivedMinorAmount > 0) {
    const byExact = await db
      .prepare(`
        SELECT * FROM seller_qr_payment_intents
        WHERE seller_id = ? AND settlement_currency = ? AND payable_minor_amount = ?
          AND status IN ('PENDING', 'UNDERPAID') AND match_mode = 'EXACT_AMOUNT_ONLY'
        ORDER BY created_at DESC LIMIT 1
      `)
      .bind(sellerId, event.currency, event.receivedMinorAmount)
      .first<SellerQrPaymentIntentRow>();
    if (byExact) {
      return { intent: byExact, isLate: byExact.expires_at <= nowIso };
    }
  }

  return { intent: null, isLate: false };
}

/** Mask gateway row safely for Seller / Storefront responses (NEVER leaks encrypted secret or hash) */
export function serializeSellerQrGatewayPublic(row: SellerQrGatewayRow, origin: string) {
  let publicAccount: Record<string, any> = {};
  try { publicAccount = JSON.parse(row.public_account_json || '{}'); } catch {}
  const slug = resolveUniversalQrWebhookSlug(row.provider_code, row.preset_code);
  const spec = UNIVERSAL_QR_PROVIDERS[row.provider_code];
  return {
    id: row.id,
    seller_id: row.seller_id,
    provider_code: row.provider_code,
    preset_code: row.preset_code || '',
    engine_type: row.engine_type,
    display_label: row.display_label,
    settlement_currency: row.settlement_currency,
    currency_exponent: getCurrencyExponent(normalizeFxCurrency(row.settlement_currency)),
    match_mode: row.match_mode,
    public_account: publicAccount,
    has_credentials: Boolean(row.credentials_encrypted),
    webhook_slug: slug,
    webhook_url: spec?.webhook_capable ? `${origin}/api/webhooks/qr/${slug}/seller/${row.seller_id}` : null,
    is_enabled: Number(row.is_enabled || 0) === 1,
    admin_locked: Number(row.admin_locked || 0) === 1,
    admin_lock_reason: row.admin_lock_reason || null,
    priority_order: Number(row.priority_order || 100),
    last_verified_at: row.last_verified_at || null,
    updated_at: row.updated_at,
  };
}

/**
 * Atomically mark a PENDING/MANUAL_REVIEW intent as PAID, cancel sibling PENDING intents for the
 * same (parent_order_id, seller_id), and settle all child orders via settleDirectGatewayOrders('DIRECT_UNIVERSAL_QR').
 */
export async function settleUniversalQrIntentAtomic(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  intent: SellerQrPaymentIntentRow;
  paidMinorAmount: number;
  gatewayTransId: string;
  actorTag: string;
  allowExpiredRecovery?: boolean;
  ctx?: { waitUntil?: (p: Promise<any>) => void } | null;
}): Promise<{
  settled: boolean;
  alreadyPaid?: boolean;
  noPendingOrders?: boolean;
  conflictPayingCore?: boolean;
  platformVoucherBlocked?: boolean;
  outcome?: DirectGatewaySettlementOutcome;
}> {
  const { db, env, intent, paidMinorAmount, gatewayTransId, actorTag, allowExpiredRecovery = false, ctx } = params;
  if (intent.status === 'PAID') {
    return { settled: false, alreadyPaid: true };
  }

  // Guard against concurrent PAYING_CORE lock or platform voucher Core-only restriction
  const parentMeta = await db
    .prepare('SELECT status, platform_voucher_code, platform_discount_core FROM seller_parent_orders WHERE id = ? LIMIT 1')
    .bind(intent.parent_order_id)
    .first<{ status?: string; platform_voucher_code?: string | null; platform_discount_core?: number }>();
  if (parentMeta?.status === 'PAYING_CORE') {
    return { settled: false, conflictPayingCore: true };
  }
  if (parentMeta?.platform_voucher_code || Number(parentMeta?.platform_discount_core || 0) > 0) {
    return { settled: false, platformVoucherBlocked: true };
  }

  const nowIso = new Date().toISOString();
  let orderIds: string[] = [];
  try {
    const parsed = JSON.parse(intent.order_ids_json || '[]');
    if (Array.isArray(parsed)) orderIds = parsed.map((x) => String(x)).filter(Boolean);
  } catch {}

  const loadPendingTargets = async () => {
    const pendingOrdersRes = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE parent_order_id = ?
          AND COALESCE(gateway_payee_seller_id, seller_id) = ?
          AND status = 'PENDING_PAYMENT'
          AND deleted_at IS NULL
        ORDER BY created_at ASC
      `)
      .bind(intent.parent_order_id, intent.seller_id)
      .all<any>();
    const allPending = pendingOrdersRes?.results || [];
    return orderIds.length > 0 ? allPending.filter((o: any) => orderIds.includes(String(o.id))) : allPending;
  };

  let targetOrders = await loadPendingTargets();

  // Recovery only runs when Seller manually approves LATE_PAID_REVIEW: atomically restores EXPIRED child orders to PENDING_PAYMENT
  // (refuses to reopen refunded Inter-Shop orders and atomically re-decrements physical/service stock to prevent overselling)
  if (targetOrders.length === 0 && allowExpiredRecovery) {
    const expiredOrdersRes = await db
      .prepare(`
        SELECT so.*, sp.fulfillment_mode AS prod_fulfillment_mode
        FROM seller_orders so
        LEFT JOIN seller_products sp ON sp.id = so.product_id
        WHERE so.parent_order_id = ?
          AND COALESCE(so.gateway_payee_seller_id, so.seller_id) = ?
          AND so.status = 'EXPIRED'
          AND so.deleted_at IS NULL
        ORDER BY so.created_at ASC
      `)
      .bind(intent.parent_order_id, intent.seller_id)
      .all<any>();
    const expiredAll = expiredOrdersRes?.results || [];
    const expiredTargets = (
      orderIds.length > 0 ? expiredAll.filter((o: any) => orderIds.includes(String(o.id))) : expiredAll
    ).filter((eo: any) => Number(eo.is_affiliate_order || 0) !== 1);
    if (expiredTargets.length > 0) {
      const extendedExpiryIso = new Date(Date.now() + 15 * 60_000).toISOString();
      const recoverStmts: D1PreparedStatement[] = [];
      for (const eo of expiredTargets) {
        const isStockBased =
          String(eo.product_type || '').toLowerCase() === 'physical' ||
          String(eo.prod_fulfillment_mode || '').toUpperCase() === 'MANUAL_SERVICE';
        if (isStockBased && eo.product_id) {
          recoverStmts.push(
            db
              .prepare(`
                UPDATE seller_products
                SET stock_quantity = stock_quantity - 1, updated_at = ?
                WHERE id = ? AND stock_quantity >= 1
              `)
              .bind(nowIso, eo.product_id),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_late_stock_invariant') END`)
          );
        }
        recoverStmts.push(
          db
            .prepare(`
              UPDATE seller_orders
              SET status = 'PENDING_PAYMENT', expires_at = ?, updated_at = ?
              WHERE id = ? AND status = 'EXPIRED' AND deleted_at IS NULL
            `)
            .bind(extendedExpiryIso, nowIso, eo.id),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_late_order_invariant') END`)
        );
      }
      recoverStmts.push(
        db
          .prepare(`
            UPDATE seller_parent_orders
            SET status = 'PENDING_PAYMENT', expires_at = ?, updated_at = ?
            WHERE id = ? AND status = 'EXPIRED' AND deleted_at IS NULL
          `)
          .bind(extendedExpiryIso, nowIso, intent.parent_order_id)
      );
      try {
        await db.batch(recoverStmts);
        targetOrders = await loadPendingTargets();
      } catch (recErr: any) {
        if (/malformed JSON|bad_late_/i.test(String(recErr?.message || ''))) {
          return {
            settled: false,
            noPendingOrders: true,
            outcome: { deliveredCodes: [], anyManualCode: false, settledCount: 0 },
          };
        }
        throw recErr;
      }
    }
  }

  // NEVER mark intent = PAID if no valid child orders remain to fulfill (HIGH-02)
  if (targetOrders.length === 0) {
    return {
      settled: false,
      noPendingOrders: true,
      outcome: { deliveredCodes: [], anyManualCode: false, settledCount: 0 },
    };
  }

  // CAS transition: PENDING, UNDERPAID, or MANUAL_REVIEW may transition to PAID
  const casRes: any = await db
    .prepare(`
      UPDATE seller_qr_payment_intents
      SET status = 'PAID',
          paid_minor_amount = ?,
          paid_at = ?,
          updated_at = ?
      WHERE id = ? AND status IN ('PENDING', 'UNDERPAID', 'MANUAL_REVIEW')
    `)
    .bind(Math.max(0, Math.round(paidMinorAmount)), nowIso, nowIso, intent.id)
    .run();

  if (!casRes?.meta?.changes) {
    return { settled: false, alreadyPaid: true };
  }

  // Cancel all sibling PENDING intents for the same (parent_order_id, seller_id)
  await db
    .prepare(`
      UPDATE seller_qr_payment_intents
      SET status = 'CANCELLED', updated_at = ?
      WHERE parent_order_id = ? AND seller_id = ? AND id <> ? AND status = 'PENDING'
    `)
    .bind(nowIso, intent.parent_order_id, intent.seller_id, intent.id)
    .run()
    .catch(() => {});

  let outcome: DirectGatewaySettlementOutcome;
  try {
    outcome = await settleDirectGatewayOrders({
      db,
      env,
      sellerId: intent.seller_id,
      paymentMethod: 'DIRECT_UNIVERSAL_QR',
      paymentChannel: 'DIRECT_UNIVERSAL_QR',
      gatewayTransId,
      pendingOrders: targetOrders,
      parentOrderId: intent.parent_order_id,
      gatewayFeeVnd: 0,
      actorTag,
      ctx: ctx || null,
    });
  } catch (err) {
    await db
      .prepare(`
        UPDATE seller_qr_payment_intents
        SET status = 'MANUAL_REVIEW', paid_at = NULL, updated_at = ?
        WHERE id = ? AND status = 'PAID'
      `)
      .bind(new Date().toISOString(), intent.id)
      .run()
      .catch(() => {});
    throw err;
  }

  if (Number(outcome?.settledCount || 0) === 0) {
    await db
      .prepare(`
        UPDATE seller_qr_payment_intents
        SET status = 'MANUAL_REVIEW', paid_at = NULL, updated_at = ?
        WHERE id = ? AND status = 'PAID'
      `)
      .bind(new Date().toISOString(), intent.id)
      .run()
      .catch(() => {});
    return { settled: false, noPendingOrders: true, outcome };
  }

  // Note: settleDirectGatewayOrders already invokes notifySellerDiscordBotOrderSettled internally.
  // Credit sponsored ROAS attribution for settled Universal QR order
  try {
    const { creditOrderSponsoredAttribution, logSponsoredRoasSyncError } = await import('./sponsored_slots_service');
    await creditOrderSponsoredAttribution({
      db,
      parentOrderId: String(intent.parent_order_id),
    }).catch((err) =>
      logSponsoredRoasSyncError(
        db,
        {
          operation: 'credit',
          source: 'universal_qr',
          parentOrderId: String(intent.parent_order_id),
        },
        err
      )
    );
  } catch {}

  return { settled: true, outcome };
}

/** Sweep expired PENDING Universal QR intents (called by /api/cron/billing-sweep) */
export async function sweepExpiredUniversalQrIntents(
  db: D1Database,
  limit = 100
): Promise<{ ok: boolean; expired_intents: number; error?: string }> {
  try {
    const nowIso = new Date().toISOString();
    const res: any = await db
      .prepare(`
        UPDATE seller_qr_payment_intents
        SET status = 'EXPIRED', updated_at = ?
        WHERE id IN (
          SELECT id FROM seller_qr_payment_intents
          WHERE status = 'PENDING' AND expires_at <= ?
          ORDER BY expires_at ASC LIMIT ?
        )
      `)
      .bind(nowIso, nowIso, Math.max(1, Math.min(500, limit)))
      .run();
    return { ok: true, expired_intents: Number(res?.meta?.changes || 0) };
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (msg.includes('no such table: seller_qr_payment_intents')) {
      return { ok: true, expired_intents: 0 };
    }
    return { ok: false, expired_intents: 0, error: msg };
  }
}
