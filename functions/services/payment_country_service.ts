/**
 * Seller Payment Country Service (v1.2 Final — Migration 0109)
 *
 * Single source of truth for resolving verified payment-country flags on
 * seller stores and products without trusting spoofable manual overrides:
 * - AUTO mode derives country from live enabled & unlocked gateways.
 * - MANUAL mode requires a matching enabled & unlocked domestic/currency gateway
 *   (Anti-Spoof D4 hard block: Crypto/x402 can NEVER verify a domestic country flag).
 * - Admin lock forces effective display back to AUTO and blocks seller edits.
 * - EXTERNAL_LINK products emit null/empty payment-country metadata.
 */

import { getMarketplaceConfig } from './marketplace_service';
import { evaluateSellerQrEligibility, type SellerSepayConfigRow } from './seller_sepay_service';
import { evaluateSellerMomoEligibility, type SellerMomoConfigRow } from './seller_momo_service';
import {
  evaluateSellerCryptoEligibility,
  normalizeCryptoProvider,
  type SellerCryptoConfigRow,
} from './seller_crypto_service';
import { evaluateSellerAlipayEligibility, type SellerAlipayConfigRow } from './seller_alipay_service';

export const EUROZONE_ISO_SET: ReadonlySet<string> = new Set<string>([
  'AT',
  'BE',
  'CY',
  'DE',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PT',
  'SI',
  'SK',
  'BG',
]);

export const SUPPORTED_PAYMENT_COUNTRY_CODES = [
  'VN',
  'US',
  'CN',
  'TH',
  'LA',
  'RU',
  'EU',
  'GB',
  'SG',
  'MY',
  'ID',
  'PH',
  'KH',
  'JP',
  'KR',
  'TW',
  'HK',
  'BR',
  'IN',
  'CH',
  'PL',
  'TR',
] as const;

export type SupportedDomesticPaymentCountry = (typeof SUPPORTED_PAYMENT_COUNTRY_CODES)[number];

export const SUPPORTED_PAYMENT_COUNTRIES = [
  ...SUPPORTED_PAYMENT_COUNTRY_CODES,
  'GLOBAL',
] as const;

export type SupportedPaymentCountry = (typeof SUPPORTED_PAYMENT_COUNTRIES)[number];

const SUPPORTED_DOMESTIC_COUNTRY_SET: ReadonlySet<string> = new Set<string>(
  SUPPORTED_PAYMENT_COUNTRY_CODES
);

/**
 * Synced 1:1 with all 21 currencies in `fx_rate_service.ts` PLUS `LAK -> LA`.
 */
export const CURRENCY_TO_COUNTRY_MAP: Readonly<Record<string, SupportedDomesticPaymentCountry>> = {
  VND: 'VN',
  USD: 'US',
  CNY: 'CN',
  THB: 'TH',
  BRL: 'BR',
  SGD: 'SG',
  MYR: 'MY',
  PHP: 'PH',
  IDR: 'ID',
  KRW: 'KR',
  JPY: 'JP',
  KHR: 'KH',
  TWD: 'TW',
  HKD: 'HK',
  EUR: 'EU',
  GBP: 'GB',
  CHF: 'CH',
  PLN: 'PL',
  TRY: 'TR',
  INR: 'IN',
  RUB: 'RU',
  LAK: 'LA',
};

export type PaymentCountryMode = 'AUTO' | 'MANUAL' | 'GLOBAL';

export interface SellerGatewaySignals {
  qrOk: boolean;
  momoOk: boolean;
  cryptoOk: boolean;
  x402Ok?: boolean;
  alipayOk: boolean;
  uqrCurrencies?: string[];
}

export interface SellerPaymentCountryPrefs {
  payment_country_mode?: string | null;
  payment_country_primary?: string | null;
  payment_country_admin_lock?: number | boolean | null;
  payment_country_lock_reason?: string | null;
}

export interface PaymentCountryResolution {
  payment_display_country: string | null;
  payment_countries: string[];
  payment_country_mode: PaymentCountryMode | null;
  payment_country_verified: boolean;
  payment_active_gateways: string[];
}

export type ValidatePaymentCountryResult =
  | {
      ok: true;
      mode: PaymentCountryMode;
      primaryCountry: string | null;
    }
  | {
      ok: false;
      code:
        | 'INVALID_PAYMENT_COUNTRY_MODE'
        | 'INVALID_PAYMENT_COUNTRY_CODE'
        | 'PAYMENT_COUNTRY_GATEWAY_REQUIRED';
      error: string;
      requiredCountry?: string;
      suggestedGatewayHint?: string;
    };

export function mapEurozoneCountry(iso?: string | null): string | null {
  const clean = String(iso ?? '').trim().toUpperCase();
  if (!clean) return null;
  if (EUROZONE_ISO_SET.has(clean)) return 'EU';
  return clean;
}

export function normalizePaymentCountryMode(raw?: string | null): PaymentCountryMode {
  const clean = String(raw ?? '').trim().toUpperCase();
  if (clean === 'MANUAL') return 'MANUAL';
  if (clean === 'GLOBAL') return 'GLOBAL';
  return 'AUTO';
}

function parseStrictPaymentCountryMode(raw: unknown): PaymentCountryMode | null {
  if (raw === undefined || raw === null || raw === '') return 'AUTO';
  const clean = String(raw).trim().toUpperCase();
  if (clean === 'AUTO' || clean === 'MANUAL' || clean === 'GLOBAL') {
    return clean;
  }
  return null;
}

export function suggestGatewayHintForCountry(iso: string): string {
  switch (iso.toUpperCase()) {
    case 'VN':
      return 'vietqr_or_momo';
    case 'CN':
      return 'alipay_or_uqr_cny';
    case 'TH':
      return 'uqr_promptpay_thb';
    case 'EU':
      return 'uqr_sepa_eur';
    case 'SG':
      return 'uqr_sgqr_sgd';
    case 'KH':
      return 'uqr_khqr_khr';
    case 'BR':
      return 'uqr_pix_brl';
    case 'IN':
      return 'uqr_upi_inr';
    case 'CH':
      return 'uqr_swiss_chf';
    case 'GLOBAL':
      return 'crypto_or_uqr';
    default:
      return `uqr_${iso.toLowerCase()}`;
  }
}

interface ExtractedGatewaySignals {
  domesticCountries: Set<string>;
  hasCrypto: boolean;
  activeGateways: string[];
}

function extractGatewaySignals(signals: SellerGatewaySignals): ExtractedGatewaySignals {
  const domesticCountries = new Set<string>();
  const activeGateways: string[] = [];

  if (signals.qrOk) {
    domesticCountries.add('VN');
    activeGateways.push('vietqr');
  }
  if (signals.momoOk) {
    domesticCountries.add('VN');
    activeGateways.push('momo');
  }
  if (signals.alipayOk) {
    domesticCountries.add('CN');
    activeGateways.push('alipay');
  }
  if (signals.cryptoOk) {
    activeGateways.push('crypto');
  }
  if (signals.x402Ok) {
    activeGateways.push('x402');
  }

  let hasMappedUqr = false;
  if (Array.isArray(signals.uqrCurrencies)) {
    for (const rawCur of signals.uqrCurrencies) {
      const cur = String(rawCur ?? '').trim().toUpperCase();
      if (!cur) continue;
      const mapped = CURRENCY_TO_COUNTRY_MAP[cur];
      if (mapped) {
        const normalized = mapEurozoneCountry(mapped) || mapped;
        domesticCountries.add(normalized);
        hasMappedUqr = true;
      }
    }
  }
  if (hasMappedUqr) {
    activeGateways.push('uqr');
  }

  const hasCrypto = Boolean(signals.cryptoOk || signals.x402Ok);
  return { domesticCountries, hasCrypto, activeGateways };
}

export function extractActiveDomesticCountries(signals: SellerGatewaySignals): string[] {
  return Array.from(extractGatewaySignals(signals).domesticCountries).sort();
}

export function validateManualPaymentCountry(
  modeInput: unknown,
  primaryCountryInput: unknown,
  signals: SellerGatewaySignals
): ValidatePaymentCountryResult {
  const mode = parseStrictPaymentCountryMode(modeInput);
  if (!mode) {
    return {
      ok: false,
      code: 'INVALID_PAYMENT_COUNTRY_MODE',
      error: 'Chế độ quốc gia thanh toán không hợp lệ (chỉ chấp nhận AUTO, MANUAL hoặc GLOBAL).',
    };
  }

  const { domesticCountries, hasCrypto } = extractGatewaySignals(signals);

  if (mode === 'AUTO') {
    return { ok: true, mode: 'AUTO', primaryCountry: null };
  }

  if (mode === 'GLOBAL') {
    if (!hasCrypto && domesticCountries.size === 0) {
      return {
        ok: false,
        code: 'PAYMENT_COUNTRY_GATEWAY_REQUIRED',
        requiredCountry: 'GLOBAL',
        suggestedGatewayHint: 'crypto_or_uqr',
        error: 'Cần bật ít nhất 1 cổng thanh toán trực tiếp (Crypto hoặc Universal QR/nội địa) trước khi chọn chế độ GLOBAL.',
      };
    }
    return { ok: true, mode: 'GLOBAL', primaryCountry: null };
  }

  // mode === 'MANUAL'
  const normalizedCountry = mapEurozoneCountry(
    typeof primaryCountryInput === 'string' ? primaryCountryInput : ''
  );
  if (!normalizedCountry || !SUPPORTED_DOMESTIC_COUNTRY_SET.has(normalizedCountry)) {
    return {
      ok: false,
      code: 'INVALID_PAYMENT_COUNTRY_CODE',
      error: 'Mã quốc gia thanh toán không hợp lệ hoặc chưa nằm trong danh sách 22 quốc gia được hỗ trợ.',
    };
  }

  // ANTI-SPOOF D4 HARD BLOCK:
  // Manual domestic country MUST be verified by a live enabled & unlocked domestic/currency gateway.
  // Crypto/x402 is STRICTLY FORBIDDEN from verifying any domestic country flag.
  if (!domesticCountries.has(normalizedCountry)) {
    return {
      ok: false,
      code: 'PAYMENT_COUNTRY_GATEWAY_REQUIRED',
      requiredCountry: normalizedCountry,
      suggestedGatewayHint: suggestGatewayHintForCountry(normalizedCountry),
      error: `Không thể chọn cờ ${normalizedCountry} khi gian hàng chưa bật cổng thanh toán nội địa/tiền tệ tương ứng.`,
    };
  }

  return {
    ok: true,
    mode: 'MANUAL',
    primaryCountry: normalizedCountry,
  };
}

export function resolveSellerPaymentCountry(
  signals: SellerGatewaySignals,
  prefs?: SellerPaymentCountryPrefs | null,
  options?: { fulfillmentMode?: string | null }
): PaymentCountryResolution {
  if (String(options?.fulfillmentMode ?? '').trim().toUpperCase() === 'EXTERNAL_LINK') {
    return {
      payment_display_country: null,
      payment_countries: [],
      payment_country_mode: null,
      payment_country_verified: false,
      payment_active_gateways: [],
    };
  }

  const { domesticCountries, hasCrypto, activeGateways } = extractGatewaySignals(signals);
  const requestedMode = normalizePaymentCountryMode(prefs?.payment_country_mode);
  const isAdminLocked =
    prefs?.payment_country_admin_lock === true ||
    Number(prefs?.payment_country_admin_lock || 0) === 1;

  if (domesticCountries.size === 0 && !hasCrypto) {
    return {
      payment_display_country: null,
      payment_countries: [],
      payment_country_mode: isAdminLocked ? 'AUTO' : requestedMode,
      payment_country_verified: false,
      payment_active_gateways: [],
    };
  }

  const sortedDomestic = Array.from(domesticCountries).sort();
  const autoCountry: string =
    hasCrypto || sortedDomestic.length >= 2 ? 'GLOBAL' : sortedDomestic[0];

  let displayCountry: string | null = autoCountry;
  let effectiveMode: PaymentCountryMode = 'AUTO';
  let verified = Boolean(autoCountry);

  if (isAdminLocked) {
    displayCountry = autoCountry;
    effectiveMode = 'AUTO';
    verified = Boolean(autoCountry);
  } else if (requestedMode === 'MANUAL') {
    const normalizedPrimary = mapEurozoneCountry(prefs?.payment_country_primary);
    if (normalizedPrimary && domesticCountries.has(normalizedPrimary)) {
      displayCountry = normalizedPrimary;
      effectiveMode = 'MANUAL';
      verified = true;
    } else {
      // Auto-fallback to AUTO if seller later disabled the backing domestic gateway
      displayCountry = autoCountry;
      effectiveMode = 'AUTO';
      verified = Boolean(autoCountry);
    }
  } else if (requestedMode === 'GLOBAL') {
    displayCountry = 'GLOBAL';
    effectiveMode = 'GLOBAL';
    verified = true;
  } else {
    displayCountry = autoCountry;
    effectiveMode = 'AUTO';
    verified = Boolean(autoCountry);
  }

  const countryPool = new Set<string>(sortedDomestic);
  if (hasCrypto) {
    countryPool.add('GLOBAL');
  }
  const sortedRest = Array.from(countryPool)
    .filter((c) => c !== displayCountry)
    .sort();
  const paymentCountries =
    displayCountry && countryPool.has(displayCountry)
      ? [displayCountry, ...sortedRest]
      : Array.from(countryPool).sort();

  return {
    payment_display_country: displayCountry,
    payment_countries: paymentCountries,
    payment_country_mode: effectiveMode,
    payment_country_verified: verified,
    payment_active_gateways: activeGateways,
  };
}

export async function readSellerPaymentCountryPrefs(
  db: D1Database,
  sellerId: string
): Promise<{
  payment_country_mode: PaymentCountryMode;
  payment_country_primary: string | null;
  payment_country_admin_lock: number;
  payment_country_lock_reason: string | null;
}> {
  const row = await db
    .prepare(
      `SELECT payment_country_mode, payment_country_primary, payment_country_admin_lock, payment_country_lock_reason
       FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1`
    )
    .bind(sellerId)
    .first<any>()
    .catch(() => null);

  return {
    payment_country_mode: normalizePaymentCountryMode(row?.payment_country_mode),
    payment_country_primary: row?.payment_country_primary
      ? mapEurozoneCountry(String(row.payment_country_primary))
      : null,
    payment_country_admin_lock: Number(row?.payment_country_admin_lock || 0) === 1 ? 1 : 0,
    payment_country_lock_reason: row?.payment_country_lock_reason
      ? String(row.payment_country_lock_reason)
      : null,
  };
}

export async function loadSellerLiveGatewaySignals(
  db: D1Database,
  sellerId: string
): Promise<SellerGatewaySignals> {
  const [mConfig, sepayCfg, momoCfg, cryptoCfg, alipayCfg, uqrRes] = await Promise.all([
    getMarketplaceConfig(db),
    db
      .prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerSepayConfigRow>()
      .catch(() => null),
    db
      .prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerMomoConfigRow>()
      .catch(() => null),
    db
      .prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerCryptoConfigRow>()
      .catch(() => null),
    db
      .prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerAlipayConfigRow>()
      .catch(() => null),
    db
      .prepare(
        `SELECT settlement_currency FROM seller_qr_gateways
         WHERE seller_id = ? AND is_enabled = 1 AND COALESCE(admin_locked, 0) = 0`
      )
      .bind(sellerId)
      .all<{ settlement_currency?: string }>()
      .catch(() => ({ results: [] })),
  ]);

  const qrOk = evaluateSellerQrEligibility({
    sepayConfig: sepayCfg || null,
    marketplaceConfig: mConfig,
  }).eligible;
  const momoOk = evaluateSellerMomoEligibility({
    momoConfig: momoCfg || null,
    marketplaceConfig: mConfig,
  }).eligible;
  const cryptoEligible = evaluateSellerCryptoEligibility({
    cryptoConfig: cryptoCfg || null,
    marketplaceConfig: mConfig,
  }).eligible;
  const isX402 =
    Boolean(cryptoCfg) && normalizeCryptoProvider(cryptoCfg?.provider) === 'X402_DIRECT';
  const alipayOk = evaluateSellerAlipayEligibility({
    alipayConfig: alipayCfg || null,
    marketplaceConfig: mConfig,
  }).eligible;
  const uqrCurrencies = ((uqrRes as any)?.results || [])
    .map((r: any) => String(r?.settlement_currency || '').trim().toUpperCase())
    .filter(Boolean);

  return {
    qrOk,
    momoOk,
    cryptoOk: cryptoEligible && !isX402,
    x402Ok: cryptoEligible && isX402,
    alipayOk,
    uqrCurrencies,
  };
}
