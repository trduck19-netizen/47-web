/**
 * Client-side Payment Country & Geo helpers for Universal Mall Storefront & Checkout.
 * Zero external packages, SSR/Node safe, private-browsing safe, and uses Intl.DisplayNames
 * so all 22 country names localize automatically with 0 bytes added to locale JSON.
 */

export const BUYER_PAYMENT_COUNTRY_STORAGE_KEY = 'wcg_buyer_payment_country_v1';

export const EUROZONE_ISO_SET: ReadonlySet<string> = new Set([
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

export const CURRENCY_TO_COUNTRY_MAP: Readonly<Record<string, string>> = {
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

export const COUNTRY_TO_CURRENCY_MAP: Readonly<Record<string, string>> = {
  VN: 'VND',
  US: 'USD',
  CN: 'CNY',
  TH: 'THB',
  BR: 'BRL',
  SG: 'SGD',
  MY: 'MYR',
  PH: 'PHP',
  ID: 'IDR',
  KR: 'KRW',
  JP: 'JPY',
  KH: 'KHR',
  TW: 'TWD',
  HK: 'HKD',
  EU: 'EUR',
  GB: 'GBP',
  CH: 'CHF',
  PL: 'PLN',
  TR: 'TRY',
  IN: 'INR',
  RU: 'RUB',
  LA: 'LAK',
};

const INVALID_GEO_CODES = new Set(['XX', 'T1', 'A1', 'A2', 'O1']);

export interface InjectedGeoCountry {
  country: string | null;
  paymentCountry: string | null;
}

export interface PaymentCountryProductLike {
  fulfillment_mode?: string | null;
  payment_display_country?: string | null;
  payment_countries?: string[] | null;
  payment_active_gateways?: string[] | null;
  payment_country_verified?: boolean | null;
}

export interface UniversalQrGatewayLike {
  id?: string;
  settlement_currency?: string | null;
  preset_code?: string | null;
  provider_code?: string | null;
}

export interface CheckoutAvailableGateways {
  vietqr?: boolean;
  sepay?: boolean;
  momo?: boolean;
  alipay?: boolean;
  crypto?: boolean;
  x402?: boolean;
  universalQrGateways?: readonly UniversalQrGatewayLike[];
}

export interface PreferredCheckoutSelection {
  method: 'vietqr' | 'momo' | 'alipay' | 'crypto' | 'universal_qr';
  universalQrGatewayId?: string;
  matchedGatewayToken: string;
}

const displayNamesCache = new Map<string, Intl.DisplayNames | null>();

function getRegionDisplayNames(lang: string): Intl.DisplayNames | null {
  const cleanLang = String(lang || 'en').trim().toLowerCase() || 'en';
  if (displayNamesCache.has(cleanLang)) {
    return displayNamesCache.get(cleanLang) || null;
  }
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const instance = new Intl.DisplayNames([cleanLang], { type: 'region' });
      displayNamesCache.set(cleanLang, instance);
      return instance;
    }
  } catch {
    // Fallback below
  }
  displayNamesCache.set(cleanLang, null);
  return null;
}

/**
 * Safely calls `t(key, params)` and falls back to `fallback` if the domain locale pack
 * is not yet hydrated or returns the raw key/leaf segment.
 */
export function tWithFallback(
  t: ((key: string, params?: Record<string, any>) => string) | undefined | null,
  key: string,
  fallback: string,
  params?: Record<string, any>
): string {
  if (typeof t !== 'function') return fallback;
  try {
    const val = t(key, params);
    const leaf = key.split('.').pop() || key;
    if (!val || val === key || val === leaf) {
      return fallback;
    }
    return val;
  } catch {
    return fallback;
  }
}

export function normalizePaymentCountryCode(raw: unknown): string | null {
  const clean = String(raw ?? '').trim().toUpperCase();
  if (!clean) return null;
  if (clean === 'GLOBAL') return 'GLOBAL';
  if (clean === 'EU') return 'EU';
  if (!/^[A-Z]{2}$/.test(clean) || INVALID_GEO_CODES.has(clean)) {
    return null;
  }
  if (EUROZONE_ISO_SET.has(clean)) {
    return 'EU';
  }
  return clean;
}

export function readInjectedGeoCountry(): InjectedGeoCountry {
  if (typeof window === 'undefined') {
    return { country: null, paymentCountry: null };
  }
  try {
    const geo = (window as any).__WCG_GEO__;
    if (!geo || typeof geo !== 'object') {
      return { country: null, paymentCountry: null };
    }
    const rawCountry = String(geo.country ?? '').trim().toUpperCase();
    const country =
      /^[A-Z]{2}$/.test(rawCountry) && !INVALID_GEO_CODES.has(rawCountry) ? rawCountry : null;
    const explicitPay = normalizePaymentCountryCode(geo.paymentCountry);
    const derivedPay = country ? normalizePaymentCountryCode(country) : null;
    return {
      country,
      paymentCountry: explicitPay || derivedPay,
    };
  } catch {
    return { country: null, paymentCountry: null };
  }
}

export function getSavedBuyerPaymentCountry(): string {
  if (typeof window === 'undefined') return 'ALL';
  try {
    const raw =
      window.localStorage?.getItem(BUYER_PAYMENT_COUNTRY_STORAGE_KEY) ||
      window.localStorage?.getItem('pine_buyer_payment_country_v1');
    if (!raw) return 'ALL';
    const clean = raw.trim().toUpperCase();
    if (clean === 'ALL') return 'ALL';
    return normalizePaymentCountryCode(clean) || 'ALL';
  } catch {
    return 'ALL';
  }
}

export function saveBuyerPaymentCountry(code: string): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = String(code || '').trim().toUpperCase();
    const value = clean === 'ALL' ? 'ALL' : normalizePaymentCountryCode(clean) || 'ALL';
    window.localStorage?.setItem(BUYER_PAYMENT_COUNTRY_STORAGE_KEY, value);
    window.localStorage?.removeItem('pine_buyer_payment_country_v1');
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function resolveActiveBuyerPaymentCountry(): string | null {
  const saved = getSavedBuyerPaymentCountry();
  if (saved && saved !== 'ALL') {
    return saved;
  }
  return readInjectedGeoCountry().paymentCountry;
}

export function formatPaymentCountryName(
  code: string,
  lang: string,
  t: (key: string, params?: Record<string, any>) => string
): string {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean || clean === 'ALL') {
    return tWithFallback(t, 'paymentCountry.allCountries', 'All countries');
  }
  if (clean === 'GLOBAL') {
    return tWithFallback(t, 'paymentCountry.globalLabel', 'Global');
  }
  if (clean === 'EU') {
    return tWithFallback(t, 'paymentCountry.euLabel', 'Eurozone (EU)');
  }
  if (/^[A-Z]{2}$/.test(clean)) {
    try {
      const displayNames = getRegionDisplayNames(lang);
      const resolved = displayNames?.of(clean);
      if (resolved && resolved.trim().length > 0) {
        return resolved;
      }
    } catch {
      // Fall back to ISO code
    }
  }
  return clean;
}

export function formatPaymentGatewayName(
  rawGateway: string,
  t: (key: string, params?: Record<string, any>) => string
): string {
  const raw = String(rawGateway || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'sepay' || lower === 'vietqr' || lower === 'local_vietqr') {
    return tWithFallback(t, 'paymentCountry.gatewayNames.vietqr', 'VietQR');
  }
  if (lower === 'momo') {
    return tWithFallback(t, 'paymentCountry.gatewayNames.momo', 'MoMo');
  }
  if (lower === 'alipay') {
    return tWithFallback(t, 'paymentCountry.gatewayNames.alipay', 'Alipay');
  }
  if (lower === 'crypto') {
    return tWithFallback(t, 'paymentCountry.gatewayNames.crypto', 'Crypto');
  }
  if (lower === 'x402') {
    return tWithFallback(t, 'paymentCountry.gatewayNames.x402', 'x402');
  }
  if (lower === 'uqr' || lower === 'universal_qr') {
    return tWithFallback(t, 'paymentCountry.gatewayNames.uqr', 'Universal QR');
  }
  if (lower.startsWith('uqr:')) {
    const curr = raw.slice(4).trim().toUpperCase();
    const base = tWithFallback(t, 'paymentCountry.gatewayNames.uqr', 'Universal QR');
    return curr ? `${base} (${curr})` : base;
  }
  return raw.toUpperCase();
}

export function doesProductSupportPaymentCountry(
  product: PaymentCountryProductLike | null | undefined,
  selectedCountry: string
): boolean {
  const cleanSelected = String(selectedCountry || 'ALL').trim().toUpperCase();
  if (!cleanSelected || cleanSelected === 'ALL') return true;
  if (!product) return false;
  if (String(product.fulfillment_mode || '').trim().toUpperCase() === 'EXTERNAL_LINK') {
    return false;
  }

  const normalizedSelected =
    cleanSelected === 'GLOBAL' ? 'GLOBAL' : normalizePaymentCountryCode(cleanSelected);
  if (!normalizedSelected) return true;

  const display = normalizePaymentCountryCode(product.payment_display_country);
  const countries = Array.isArray(product.payment_countries)
    ? product.payment_countries
        .map((c) => normalizePaymentCountryCode(c))
        .filter((c): c is string => Boolean(c))
    : [];

  if (normalizedSelected === 'GLOBAL') {
    return display === 'GLOBAL' || countries.includes('GLOBAL');
  }

  return display === normalizedSelected || countries.includes(normalizedSelected);
}

/**
 * Soft-boost score for default 'ALL' view:
 * +2 for exact country match with buyer's Geo-IP payment country,
 * +1 for GLOBAL payment support,
 *  0 otherwise.
 */
export function computePaymentCountryBoost(
  product: PaymentCountryProductLike | null | undefined,
  geoCountry: string | null | undefined
): number {
  if (!product || !geoCountry) return 0;
  if (String(product.fulfillment_mode || '').trim().toUpperCase() === 'EXTERNAL_LINK') {
    return 0;
  }
  const target = normalizePaymentCountryCode(geoCountry);
  if (!target) return 0;

  const display = normalizePaymentCountryCode(product.payment_display_country);
  const countries = Array.isArray(product.payment_countries)
    ? product.payment_countries
        .map((c) => normalizePaymentCountryCode(c))
        .filter((c): c is string => Boolean(c))
    : [];

  if (target !== 'GLOBAL' && (display === target || countries.includes(target))) {
    return 2;
  }
  if (display === 'GLOBAL' || countries.includes('GLOBAL')) {
    return 1;
  }
  return 0;
}

export function getPreferredGatewayOrderForCountry(
  countryCode: string | null | undefined
): string[] {
  const normalized = normalizePaymentCountryCode(countryCode);
  if (!normalized) return [];
  if (normalized === 'VN') {
    return ['sepay', 'vietqr', 'momo', 'uqr:VND'];
  }
  if (normalized === 'CN') {
    return ['alipay', 'uqr:CNY'];
  }
  if (normalized === 'GLOBAL') {
    return ['crypto', 'x402', 'uqr'];
  }
  if (normalized === 'US') {
    return ['uqr:USD', 'crypto', 'x402'];
  }
  const currency = COUNTRY_TO_CURRENCY_MAP[normalized];
  if (currency) {
    return [`uqr:${currency}`];
  }
  return ['crypto', 'x402', 'uqr'];
}

/**
 * Given a buyer payment country code and a list of available gateway identifiers
 * (e.g. `['sepay', 'vietqr', 'momo', 'alipay', 'crypto', 'x402', 'uqr:THB', 'uqr:EUR']`),
 * returns the highest-priority matching gateway token or `null`.
 */
export function pickPreferredGatewayForCountry(
  countryCode: string | null | undefined,
  availableGateways: readonly string[]
): string | null {
  if (!Array.isArray(availableGateways) || availableGateways.length === 0) {
    return null;
  }
  const preferredOrder = getPreferredGatewayOrderForCountry(countryCode);
  if (preferredOrder.length === 0) return null;

  const normalizedAvail = availableGateways
    .map((gw) => ({
      raw: gw,
      lower: String(gw || '').trim().toLowerCase(),
    }))
    .filter((entry) => entry.lower.length > 0);

  for (const candidate of preferredOrder) {
    const targetLower = candidate.toLowerCase();
    const exact = normalizedAvail.find((entry) => entry.lower === targetLower);
    if (exact) return exact.raw;
    if (targetLower === 'uqr') {
      const anyUqr = normalizedAvail.find(
        (entry) => entry.lower === 'uqr' || entry.lower === 'universal_qr' || entry.lower.startsWith('uqr:')
      );
      if (anyUqr) return anyUqr.raw;
    }
  }
  return null;
}

/**
 * Higher-level Checkout auto pre-select helper for `ProductCheckoutModal` & `CartDrawerModal`.
 * Matches buyer payment country against enabled direct checkout methods & Universal QR currencies.
 */
export function pickPreferredCheckoutMethod(
  countryCode: string | null | undefined,
  available: CheckoutAvailableGateways
): PreferredCheckoutSelection | null {
  const tokens: string[] = [];
  if (available.sepay) tokens.push('sepay');
  if (available.vietqr) tokens.push('vietqr');
  if (available.momo) tokens.push('momo');
  if (available.alipay) tokens.push('alipay');
  if (available.crypto) tokens.push('crypto');
  if (available.x402) tokens.push('x402');

  const uqrByCurrency = new Map<string, string>();
  let firstUqrId = '';
  if (Array.isArray(available.universalQrGateways)) {
    for (const gw of available.universalQrGateways) {
      const id = String(gw?.id || '').trim();
      if (id && !firstUqrId) firstUqrId = id;
      const curr = String(gw?.settlement_currency || '').trim().toUpperCase();
      if (curr) {
        tokens.push(`uqr:${curr}`);
        if (id && !uqrByCurrency.has(curr)) {
          uqrByCurrency.set(curr, id);
        }
      }
    }
    if (available.universalQrGateways.length > 0) {
      tokens.push('uqr');
    }
  }

  const picked = pickPreferredGatewayForCountry(countryCode, tokens);
  if (!picked) return null;

  const lower = picked.toLowerCase();
  if (lower === 'sepay' || lower === 'vietqr') {
    return { method: 'vietqr', matchedGatewayToken: picked };
  }
  if (lower === 'momo') {
    return { method: 'momo', matchedGatewayToken: picked };
  }
  if (lower === 'alipay') {
    return { method: 'alipay', matchedGatewayToken: picked };
  }
  if (lower === 'crypto' || lower === 'x402') {
    return { method: 'crypto', matchedGatewayToken: picked };
  }
  if (lower === 'uqr' || lower.startsWith('uqr:')) {
    const curr = lower.startsWith('uqr:') ? picked.slice(4).toUpperCase() : '';
    return {
      method: 'universal_qr',
      universalQrGatewayId: (curr && uqrByCurrency.get(curr)) || firstUqrId || undefined,
      matchedGatewayToken: picked,
    };
  }
  return null;
}
