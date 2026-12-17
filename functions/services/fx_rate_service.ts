/**
 * FX Rate Service (wcg_fx_rates_v1) — Phase 8.1 / 10A Universal 22-Currency BigInt + 60s RAM Cache
 * - Maintains 100% backward compatibility with vnd_per_usd, vnd_per_cny, fx_spread_pct in system_settings('wcg_fx_rates_v1').
 * - Supports 22 global currencies (6 zero-decimal currencies: VND, IDR, KRW, JPY, KHR, LAK; 16 two-decimal currencies)
 *   with FX_SANITY_BOUNDS guardrails and isolate RAM cache TTL 60_000 ms (invalidated immediately on saveFxRates).
 * - Converts Core (1 Core = 1 VND) -> minor_units using 100% BigInt ceiling arithmetic to prevent floating-point drift.
 */
import { SellerGatewayConfigError } from './seller_gateway_shared';

export const FX_RATE_SETTING_KEY = 'wcg_fx_rates_v1';
export const FX_CACHE_TTL_MS = 60_000;

export const SUPPORTED_FX_CURRENCIES = [
  'VND',
  'USD',
  'CNY',
  'THB',
  'BRL',
  'SGD',
  'MYR',
  'PHP',
  'IDR',
  'KRW',
  'JPY',
  'KHR',
  'LAK',
  'TWD',
  'HKD',
  'EUR',
  'GBP',
  'CHF',
  'PLN',
  'TRY',
  'INR',
  'RUB',
] as const;

export type SupportedFxCurrency = (typeof SUPPORTED_FX_CURRENCIES)[number];

export interface FxSanityBound {
  min: number;
  max: number;
  default: number;
  exponent: 0 | 2;
}

export const FX_SANITY_BOUNDS: Record<SupportedFxCurrency, FxSanityBound> = {
  VND: { min: 1, max: 1, default: 1, exponent: 0 },
  USD: { min: 15000, max: 40000, default: 25500, exponent: 2 },
  CNY: { min: 2000, max: 6000, default: 3550, exponent: 2 },
  THB: { min: 400, max: 1500, default: 740, exponent: 2 },
  BRL: { min: 2000, max: 9000, default: 4600, exponent: 2 },
  SGD: { min: 11000, max: 30000, default: 19200, exponent: 2 },
  MYR: { min: 3000, max: 10000, default: 5800, exponent: 2 },
  PHP: { min: 250, max: 900, default: 450, exponent: 2 },
  IDR: { min: 0.5, max: 5, default: 1.6, exponent: 0 },
  KRW: { min: 8, max: 40, default: 18.5, exponent: 0 },
  JPY: { min: 80, max: 350, default: 170, exponent: 0 },
  KHR: { min: 2, max: 15, default: 6.3, exponent: 0 },
  LAK: { min: 0.4, max: 3, default: 1.15, exponent: 0 },
  TWD: { min: 450, max: 1500, default: 800, exponent: 2 },
  HKD: { min: 1800, max: 5500, default: 3280, exponent: 2 },
  EUR: { min: 16000, max: 45000, default: 27800, exponent: 2 },
  GBP: { min: 18000, max: 55000, default: 32500, exponent: 2 },
  CHF: { min: 16000, max: 50000, default: 29200, exponent: 2 },
  PLN: { min: 3500, max: 12000, default: 6500, exponent: 2 },
  TRY: { min: 200, max: 2000, default: 740, exponent: 2 },
  INR: { min: 150, max: 600, default: 305, exponent: 2 },
  RUB: { min: 100, max: 800, default: 270, exponent: 2 },
};

export const CURRENCY_EXPONENTS: Record<SupportedFxCurrency, 0 | 2> = SUPPORTED_FX_CURRENCIES.reduce(
  (acc, code) => {
    acc[code] = FX_SANITY_BOUNDS[code].exponent;
    return acc;
  },
  {} as Record<SupportedFxCurrency, 0 | 2>
);

export const FX_RATE_BOUNDS = {
  vnd_per_usd: { min: FX_SANITY_BOUNDS.USD.min, max: FX_SANITY_BOUNDS.USD.max, default: FX_SANITY_BOUNDS.USD.default },
  vnd_per_cny: { min: FX_SANITY_BOUNDS.CNY.min, max: FX_SANITY_BOUNDS.CNY.max, default: FX_SANITY_BOUNDS.CNY.default },
  fx_spread_pct: { min: 0, max: 10, default: 0.5 },
} as const;

export interface FxRatesConfig {
  vnd_per_usd: number;
  vnd_per_cny: number;
  fx_spread_pct: number;
  rates_vnd_per_unit?: Record<SupportedFxCurrency, number>;
  updated_at?: string;
}

export function buildDefaultRatesMap(): Record<SupportedFxCurrency, number> {
  const out = {} as Record<SupportedFxCurrency, number>;
  for (const code of SUPPORTED_FX_CURRENCIES) {
    out[code] = FX_SANITY_BOUNDS[code].default;
  }
  return out;
}

export const DEFAULT_FX_RATES: FxRatesConfig = {
  vnd_per_usd: FX_RATE_BOUNDS.vnd_per_usd.default,
  vnd_per_cny: FX_RATE_BOUNDS.vnd_per_cny.default,
  fx_spread_pct: FX_RATE_BOUNDS.fx_spread_pct.default,
  rates_vnd_per_unit: buildDefaultRatesMap(),
};

let fxRatesMemoryCache: { value: FxRatesConfig; expiresAt: number } | null = null;

export function resetFxRatesCacheForTests(): void {
  fxRatesMemoryCache = null;
}

export function isSupportedFxCurrency(raw: unknown): raw is SupportedFxCurrency {
  const up = String(raw || '').trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(FX_SANITY_BOUNDS, up);
}

export function normalizeFxCurrency(raw: unknown): SupportedFxCurrency {
  const up = String(raw || '').trim().toUpperCase();
  if (isSupportedFxCurrency(up)) return up;
  throw new SellerGatewayConfigError(
    'UNSUPPORTED_FX_CURRENCY',
    `Payment currency "${up || '(empty)'}" is not in the list of 21 supported currencies.`,
    400
  );
}

export function getCurrencyExponent(currency: SupportedFxCurrency): 0 | 2 {
  return FX_SANITY_BOUNDS[currency].exponent;
}

function roundFxValue(val: number, precision = 4): number {
  const factor = Math.pow(10, precision);
  return Math.round(val * factor) / factor;
}

function sanitizeStoredRate(raw: unknown, min: number, max: number, fallback: number, roundInt: boolean): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return roundInt ? Math.round(n) : roundFxValue(n, 4);
}

function buildSanitizedRatesMap(
  rawMap: unknown,
  vndPerUsd: number,
  vndPerCny: number
): Record<SupportedFxCurrency, number> {
  const src = rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap) ? (rawMap as Record<string, unknown>) : {};
  const out = buildDefaultRatesMap();
  for (const code of SUPPORTED_FX_CURRENCIES) {
    if (code === 'VND') {
      out.VND = 1;
      continue;
    }
    const b = FX_SANITY_BOUNDS[code];
    const isSmall = b.max <= 100;
    const candidate = src[code] !== undefined ? src[code] : code === 'USD' ? vndPerUsd : code === 'CNY' ? vndPerCny : undefined;
    out[code] = sanitizeStoredRate(candidate, b.min, b.max, b.default, !isSmall && (code === 'USD' || code === 'CNY'));
  }
  out.USD = vndPerUsd;
  out.CNY = vndPerCny;
  return out;
}

function cloneFxRatesConfig(cfg: FxRatesConfig): FxRatesConfig {
  return {
    vnd_per_usd: cfg.vnd_per_usd,
    vnd_per_cny: cfg.vnd_per_cny,
    fx_spread_pct: cfg.fx_spread_pct,
    rates_vnd_per_unit: {
      ...buildDefaultRatesMap(),
      ...(cfg.rates_vnd_per_unit || {}),
      VND: 1,
      USD: cfg.vnd_per_usd,
      CNY: cfg.vnd_per_cny,
    },
    ...(cfg.updated_at ? { updated_at: cfg.updated_at } : {}),
  };
}

export function validateFxRatesPatch(
  patch: Partial<{
    vnd_per_usd: unknown;
    vnd_per_cny: unknown;
    fx_spread_pct: unknown;
    rates_vnd_per_unit: Record<string, unknown>;
  }>,
  current: FxRatesConfig = DEFAULT_FX_RATES
): FxRatesConfig {
  const baseMap = buildSanitizedRatesMap(current.rates_vnd_per_unit, current.vnd_per_usd, current.vnd_per_cny);
  let nextUsd = current.vnd_per_usd;
  let nextCny = current.vnd_per_cny;
  let nextSpread = current.fx_spread_pct;

  if (patch.rates_vnd_per_unit !== undefined) {
    if (!patch.rates_vnd_per_unit || typeof patch.rates_vnd_per_unit !== 'object' || Array.isArray(patch.rates_vnd_per_unit)) {
      throw new SellerGatewayConfigError('INVALID_FX_RATES_MAP', 'rates_vnd_per_unit must be a valid JSON object.', 400);
    }
    for (const [rawCode, rawVal] of Object.entries(patch.rates_vnd_per_unit)) {
      if (rawCode === '__proto__' || rawCode === 'constructor' || rawCode === 'prototype') continue;
      const code = normalizeFxCurrency(rawCode);
      if (code === 'VND') {
        baseMap.VND = 1;
        continue;
      }
      const b = FX_SANITY_BOUNDS[code];
      const val = Number(rawVal);
      if (!Number.isFinite(val) || val < b.min || val > b.max) {
        throw new SellerGatewayConfigError(
          'FX_RATE_OUT_OF_BOUNDS',
          `VND/${code} exchange rate must be within [${b.min}, ${b.max}].`,
          400
        );
      }
      baseMap[code] = code === 'USD' || code === 'CNY' ? Math.round(val) : roundFxValue(val, 4);
      if (code === 'USD') nextUsd = baseMap.USD;
      if (code === 'CNY') nextCny = baseMap.CNY;
    }
  }

  if (patch.vnd_per_usd !== undefined) {
    const val = Number(patch.vnd_per_usd);
    if (!Number.isFinite(val) || val < FX_RATE_BOUNDS.vnd_per_usd.min || val > FX_RATE_BOUNDS.vnd_per_usd.max) {
      throw new SellerGatewayConfigError(
        'FX_RATE_OUT_OF_BOUNDS',
        `VND/USD exchange rate must be within [${FX_RATE_BOUNDS.vnd_per_usd.min.toLocaleString('en-US')}, ${FX_RATE_BOUNDS.vnd_per_usd.max.toLocaleString('en-US')}].`,
        400
      );
    }
    nextUsd = Math.round(val);
    baseMap.USD = nextUsd;
  }

  if (patch.vnd_per_cny !== undefined) {
    const val = Number(patch.vnd_per_cny);
    if (!Number.isFinite(val) || val < FX_RATE_BOUNDS.vnd_per_cny.min || val > FX_RATE_BOUNDS.vnd_per_cny.max) {
      throw new SellerGatewayConfigError(
        'FX_RATE_OUT_OF_BOUNDS',
        `VND/CNY exchange rate must be within [${FX_RATE_BOUNDS.vnd_per_cny.min.toLocaleString('en-US')}, ${FX_RATE_BOUNDS.vnd_per_cny.max.toLocaleString('en-US')}].`,
        400
      );
    }
    nextCny = Math.round(val);
    baseMap.CNY = nextCny;
  }

  if (patch.fx_spread_pct !== undefined) {
    const val = Number(patch.fx_spread_pct);
    if (!Number.isFinite(val) || val < FX_RATE_BOUNDS.fx_spread_pct.min || val > FX_RATE_BOUNDS.fx_spread_pct.max) {
      throw new SellerGatewayConfigError(
        'FX_RATE_OUT_OF_BOUNDS',
        `FX spread percentage must be within [${FX_RATE_BOUNDS.fx_spread_pct.min}%, ${FX_RATE_BOUNDS.fx_spread_pct.max}%].`,
        400
      );
    }
    nextSpread = Math.round(val * 100) / 100;
  }

  return {
    vnd_per_usd: nextUsd,
    vnd_per_cny: nextCny,
    fx_spread_pct: nextSpread,
    rates_vnd_per_unit: baseMap,
  };
}

export async function getFxRates(
  db: D1Database,
  options?: { bypassCache?: boolean }
): Promise<FxRatesConfig> {
  if (!db) return cloneFxRatesConfig(DEFAULT_FX_RATES);
  const now = Date.now();
  if (!options?.bypassCache && fxRatesMemoryCache && fxRatesMemoryCache.expiresAt > now) {
    return cloneFxRatesConfig(fxRatesMemoryCache.value);
  }

  try {
    const row = await db
      .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
      .bind(FX_RATE_SETTING_KEY)
      .first<{ value?: string; updated_at?: string }>();
    if (!row?.value) {
      const fallback = cloneFxRatesConfig(DEFAULT_FX_RATES);
      fxRatesMemoryCache = { value: fallback, expiresAt: now + FX_CACHE_TTL_MS };
      return cloneFxRatesConfig(fallback);
    }
    const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return cloneFxRatesConfig(DEFAULT_FX_RATES);
    }
    const vndPerUsd = sanitizeStoredRate(
      parsed.vnd_per_usd ?? parsed.rates_vnd_per_unit?.USD,
      FX_RATE_BOUNDS.vnd_per_usd.min,
      FX_RATE_BOUNDS.vnd_per_usd.max,
      FX_RATE_BOUNDS.vnd_per_usd.default,
      true
    );
    const vndPerCny = sanitizeStoredRate(
      parsed.vnd_per_cny ?? parsed.rates_vnd_per_unit?.CNY,
      FX_RATE_BOUNDS.vnd_per_cny.min,
      FX_RATE_BOUNDS.vnd_per_cny.max,
      FX_RATE_BOUNDS.vnd_per_cny.default,
      true
    );
    const fxSpreadPct = sanitizeStoredRate(
      parsed.fx_spread_pct,
      FX_RATE_BOUNDS.fx_spread_pct.min,
      FX_RATE_BOUNDS.fx_spread_pct.max,
      FX_RATE_BOUNDS.fx_spread_pct.default,
      false
    );
    const result: FxRatesConfig = {
      vnd_per_usd: vndPerUsd,
      vnd_per_cny: vndPerCny,
      fx_spread_pct: fxSpreadPct,
      rates_vnd_per_unit: buildSanitizedRatesMap(parsed.rates_vnd_per_unit, vndPerUsd, vndPerCny),
      updated_at: row.updated_at || parsed.updated_at || undefined,
    };
    fxRatesMemoryCache = { value: result, expiresAt: now + FX_CACHE_TTL_MS };
    return cloneFxRatesConfig(result);
  } catch {
    return cloneFxRatesConfig(DEFAULT_FX_RATES);
  }
}

export async function saveFxRates(
  db: D1Database,
  patch: Partial<{
    vnd_per_usd: unknown;
    vnd_per_cny: unknown;
    fx_spread_pct: unknown;
    rates_vnd_per_unit: Record<string, unknown>;
  }>
): Promise<FxRatesConfig> {
  const current = await getFxRates(db, { bypassCache: true });
  const next = validateFxRatesPatch(patch, current);
  const nowIso = new Date().toISOString();
  const payload = {
    vnd_per_usd: next.vnd_per_usd,
    vnd_per_cny: next.vnd_per_cny,
    fx_spread_pct: next.fx_spread_pct,
    rates_vnd_per_unit: next.rates_vnd_per_unit,
  };
  await db
    .prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    .bind(FX_RATE_SETTING_KEY, JSON.stringify(payload), nowIso)
    .run();
  // Immediately invalidate isolate RAM cache on write
  fxRatesMemoryCache = null;
  return { ...payload, updated_at: nowIso };
}

export interface FxCoreConversionResult {
  currency: SupportedFxCurrency;
  exponent: 0 | 2;
  amountCore: number;
  amountVnd: number;
  amountMinor: number;
  amountMajor: number;
  amountFormatted: string;
  baseRate: number;
  spreadPct: number;
  effectiveRate: number;
}

export function formatMinorUnits(amountMinor: number, exponent: 0 | 2): string {
  const clean = Math.max(0, Math.round(Number(amountMinor) || 0));
  if (exponent === 0) return String(clean);
  const whole = Math.floor(clean / 100);
  const frac = String(clean % 100).padStart(2, '0');
  return `${whole}.${frac}`;
}

/**
 * Converts Core (1 Core = 1 VND) -> minor units for any of the 21 supported currencies.
 * Uses 100% BigInt ceiling arithmetic to prevent floating-point drift (even for fractional rates like IDR=1.6, KRW=18.5).
 * Standard formula:
 *   numerator   = BigInt(amountCore) * (10_000n + spreadBps) * expFactor * 1_000_000n
 *   denominator = BigInt(Math.round(vndPerUnit * 1_000_000)) * 10_000n
 *   minor       = Number((numerator + denominator - 1n) / denominator)
 */
export function convertCoreToMinorUnits(
  amountCore: number,
  currencyInput: SupportedFxCurrency | string,
  rates: FxRatesConfig
): FxCoreConversionResult {
  const currency = normalizeFxCurrency(currencyInput);
  const bound = FX_SANITY_BOUNDS[currency];
  const exponent = bound.exponent;
  const cleanCore = Math.max(0, Math.round(Number(amountCore) || 0));

  const ratesMap = buildSanitizedRatesMap(rates?.rates_vnd_per_unit, rates?.vnd_per_usd ?? FX_SANITY_BOUNDS.USD.default, rates?.vnd_per_cny ?? FX_SANITY_BOUNDS.CNY.default);
  const vndPerUnit = currency === 'VND' ? 1 : ratesMap[currency];
  const spreadPct =
    currency === 'VND'
      ? 0
      : sanitizeStoredRate(
          rates?.fx_spread_pct,
          FX_RATE_BOUNDS.fx_spread_pct.min,
          FX_RATE_BOUNDS.fx_spread_pct.max,
          FX_RATE_BOUNDS.fx_spread_pct.default,
          false
        );

  if (cleanCore <= 0) {
    return {
      currency,
      exponent,
      amountCore: 0,
      amountVnd: 0,
      amountMinor: 0,
      amountMajor: 0,
      amountFormatted: formatMinorUnits(0, exponent),
      baseRate: vndPerUnit,
      spreadPct,
      effectiveRate: vndPerUnit,
    };
  }

  if (currency === 'VND') {
    return {
      currency: 'VND',
      exponent: 0,
      amountCore: cleanCore,
      amountVnd: cleanCore,
      amountMinor: cleanCore,
      amountMajor: cleanCore,
      amountFormatted: String(cleanCore),
      baseRate: 1,
      spreadPct: 0,
      effectiveRate: 1,
    };
  }

  const spreadBps = BigInt(Math.round(spreadPct * 100));
  const expFactor = exponent === 2 ? 100n : 1n;
  const rateMicro = BigInt(Math.max(1, Math.round(vndPerUnit * 1_000_000)));
  const numerator = BigInt(cleanCore) * (10_000n + spreadBps) * expFactor * 1_000_000n;
  const denominator = rateMicro * 10_000n;
  const minorBig = (numerator + denominator - 1n) / denominator;
  const amountMinor = Math.max(1, Number(minorBig));
  const amountMajor = exponent === 2 ? Number((amountMinor / 100).toFixed(2)) : amountMinor;
  const effectiveRate = Number((vndPerUnit / (1 + Number(spreadBps) / 10_000)).toFixed(4));

  return {
    currency,
    exponent,
    amountCore: cleanCore,
    amountVnd: cleanCore,
    amountMinor,
    amountMajor,
    amountFormatted: formatMinorUnits(amountMinor, exponent),
    baseRate: vndPerUnit,
    spreadPct,
    effectiveRate,
  };
}

export interface FxMinorConversionResult {
  currency: 'USD' | 'CNY';
  amountVnd: number;
  amountMinor: number;
  amountMajor: number;
  amountFormatted: string;
  baseRate: number;
  spreadPct: number;
  effectiveRate: number;
}

/**
 * Fully backward-compatible with Crypto (USD) & Alipay (CNY/USD) flows.
 */
export function convertVndToMinorUnits(
  amountVnd: number,
  currency: 'USD' | 'CNY',
  rates: FxRatesConfig
): FxMinorConversionResult {
  const conv = convertCoreToMinorUnits(amountVnd, currency, rates);
  return {
    currency,
    amountVnd: conv.amountVnd,
    amountMinor: conv.amountMinor,
    amountMajor: conv.amountMajor,
    amountFormatted: conv.amountFormatted,
    baseRate: conv.baseRate,
    spreadPct: conv.spreadPct,
    effectiveRate: Number(conv.effectiveRate.toFixed(2)),
  };
}
