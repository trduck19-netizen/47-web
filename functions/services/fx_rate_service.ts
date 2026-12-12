/**
 * FX Rate Service (wcg_fx_rates_v1)
 * - Quản lý tỷ giá tham chiếu quy đổi VND <-> USD / CNY trong system_settings
 * - Kẹp biên độ an toàn cứng (R2.3):
 *   - vnd_per_usd in [15000, 40000], default 25500
 *   - vnd_per_cny in [2000, 6000], default 3550
 *   - fx_spread_pct in [0, 10], default 0.5
 * - Quy đổi minor units (USD cents / CNY fen) dùng số học nguyên Math.ceil chống lệch float & hụt tiền.
 */
import { SellerGatewayConfigError } from './seller_gateway_shared';

export const FX_RATE_SETTING_KEY = 'wcg_fx_rates_v1';

export const FX_RATE_BOUNDS = {
  vnd_per_usd: { min: 15000, max: 40000, default: 25500 },
  vnd_per_cny: { min: 2000, max: 6000, default: 3550 },
  fx_spread_pct: { min: 0, max: 10, default: 0.5 },
} as const;

export interface FxRatesConfig {
  vnd_per_usd: number;
  vnd_per_cny: number;
  fx_spread_pct: number;
  updated_at?: string;
}

export const DEFAULT_FX_RATES: FxRatesConfig = {
  vnd_per_usd: FX_RATE_BOUNDS.vnd_per_usd.default,
  vnd_per_cny: FX_RATE_BOUNDS.vnd_per_cny.default,
  fx_spread_pct: FX_RATE_BOUNDS.fx_spread_pct.default,
};

function sanitizeStoredRate(raw: unknown, min: number, max: number, fallback: number, roundInt: boolean): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return roundInt ? Math.round(n) : Math.round(n * 100) / 100;
}

export function validateFxRatesPatch(
  patch: Partial<{ vnd_per_usd: unknown; vnd_per_cny: unknown; fx_spread_pct: unknown }>,
  current: FxRatesConfig = DEFAULT_FX_RATES
): FxRatesConfig {
  let nextUsd = current.vnd_per_usd;
  let nextCny = current.vnd_per_cny;
  let nextSpread = current.fx_spread_pct;

  if (patch.vnd_per_usd !== undefined) {
    const val = Number(patch.vnd_per_usd);
    if (
      !Number.isFinite(val) ||
      val < FX_RATE_BOUNDS.vnd_per_usd.min ||
      val > FX_RATE_BOUNDS.vnd_per_usd.max
    ) {
      throw new SellerGatewayConfigError(
        'FX_RATE_OUT_OF_BOUNDS',
        `Tỷ giá VND/USD phải nằm trong khoảng [${FX_RATE_BOUNDS.vnd_per_usd.min.toLocaleString('en-US')}, ${FX_RATE_BOUNDS.vnd_per_usd.max.toLocaleString('en-US')}].`,
        400
      );
    }
    nextUsd = Math.round(val);
  }

  if (patch.vnd_per_cny !== undefined) {
    const val = Number(patch.vnd_per_cny);
    if (
      !Number.isFinite(val) ||
      val < FX_RATE_BOUNDS.vnd_per_cny.min ||
      val > FX_RATE_BOUNDS.vnd_per_cny.max
    ) {
      throw new SellerGatewayConfigError(
        'FX_RATE_OUT_OF_BOUNDS',
        `Tỷ giá VND/CNY phải nằm trong khoảng [${FX_RATE_BOUNDS.vnd_per_cny.min.toLocaleString('en-US')}, ${FX_RATE_BOUNDS.vnd_per_cny.max.toLocaleString('en-US')}].`,
        400
      );
    }
    nextCny = Math.round(val);
  }

  if (patch.fx_spread_pct !== undefined) {
    const val = Number(patch.fx_spread_pct);
    if (
      !Number.isFinite(val) ||
      val < FX_RATE_BOUNDS.fx_spread_pct.min ||
      val > FX_RATE_BOUNDS.fx_spread_pct.max
    ) {
      throw new SellerGatewayConfigError(
        'FX_RATE_OUT_OF_BOUNDS',
        `Biên độ chênh lệch tỷ giá FX phải nằm trong khoảng [${FX_RATE_BOUNDS.fx_spread_pct.min}%, ${FX_RATE_BOUNDS.fx_spread_pct.max}%].`,
        400
      );
    }
    nextSpread = Math.round(val * 100) / 100;
  }

  return {
    vnd_per_usd: nextUsd,
    vnd_per_cny: nextCny,
    fx_spread_pct: nextSpread,
  };
}

export async function getFxRates(db: D1Database): Promise<FxRatesConfig> {
  if (!db) return { ...DEFAULT_FX_RATES };
  try {
    const row = await db
      .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
      .bind(FX_RATE_SETTING_KEY)
      .first<{ value?: string; updated_at?: string }>();
    if (!row?.value) {
      return { ...DEFAULT_FX_RATES };
    }
    const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_FX_RATES };
    }
    return {
      vnd_per_usd: sanitizeStoredRate(
        parsed.vnd_per_usd,
        FX_RATE_BOUNDS.vnd_per_usd.min,
        FX_RATE_BOUNDS.vnd_per_usd.max,
        FX_RATE_BOUNDS.vnd_per_usd.default,
        true
      ),
      vnd_per_cny: sanitizeStoredRate(
        parsed.vnd_per_cny,
        FX_RATE_BOUNDS.vnd_per_cny.min,
        FX_RATE_BOUNDS.vnd_per_cny.max,
        FX_RATE_BOUNDS.vnd_per_cny.default,
        true
      ),
      fx_spread_pct: sanitizeStoredRate(
        parsed.fx_spread_pct,
        FX_RATE_BOUNDS.fx_spread_pct.min,
        FX_RATE_BOUNDS.fx_spread_pct.max,
        FX_RATE_BOUNDS.fx_spread_pct.default,
        false
      ),
      updated_at: row.updated_at || parsed.updated_at || undefined,
    };
  } catch {
    return { ...DEFAULT_FX_RATES };
  }
}

export async function saveFxRates(
  db: D1Database,
  patch: Partial<{ vnd_per_usd: unknown; vnd_per_cny: unknown; fx_spread_pct: unknown }>
): Promise<FxRatesConfig> {
  const current = await getFxRates(db);
  const next = validateFxRatesPatch(patch, current);
  const nowIso = new Date().toISOString();
  const payload = {
    vnd_per_usd: next.vnd_per_usd,
    vnd_per_cny: next.vnd_per_cny,
    fx_spread_pct: next.fx_spread_pct,
  };
  await db
    .prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    .bind(FX_RATE_SETTING_KEY, JSON.stringify(payload), nowIso)
    .run();
  return { ...payload, updated_at: nowIso };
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
 * Quy đổi VND sang minor units nguyên (USD cents / CNY fen) dùng phép chia làm tròn lên Math.ceil nguyên.
 */
export function convertVndToMinorUnits(
  amountVnd: number,
  currency: 'USD' | 'CNY',
  rates: FxRatesConfig
): FxMinorConversionResult {
  const cleanVnd = Math.max(0, Math.round(Number(amountVnd) || 0));
  const baseRate =
    currency === 'CNY'
      ? sanitizeStoredRate(
          rates?.vnd_per_cny,
          FX_RATE_BOUNDS.vnd_per_cny.min,
          FX_RATE_BOUNDS.vnd_per_cny.max,
          FX_RATE_BOUNDS.vnd_per_cny.default,
          true
        )
      : sanitizeStoredRate(
          rates?.vnd_per_usd,
          FX_RATE_BOUNDS.vnd_per_usd.min,
          FX_RATE_BOUNDS.vnd_per_usd.max,
          FX_RATE_BOUNDS.vnd_per_usd.default,
          true
        );
  const spreadPct = sanitizeStoredRate(
    rates?.fx_spread_pct,
    FX_RATE_BOUNDS.fx_spread_pct.min,
    FX_RATE_BOUNDS.fx_spread_pct.max,
    FX_RATE_BOUNDS.fx_spread_pct.default,
    false
  );

  if (cleanVnd <= 0) {
    return {
      currency,
      amountVnd: 0,
      amountMinor: 0,
      amountMajor: 0,
      amountFormatted: '0.00',
      baseRate,
      spreadPct,
      effectiveRate: baseRate,
    };
  }

  // Exact integer ceiling math (immune to float rounding dust):
  // minor = ceil(cleanVnd * 100 * (10000 + spreadBps) / (baseRate * 10000))
  const spreadBps = Math.round(spreadPct * 100);
  const numerator = BigInt(cleanVnd) * 100n * BigInt(10000 + spreadBps);
  const denominator = BigInt(baseRate) * 10000n;
  const minorCeil = Number((numerator + denominator - 1n) / denominator);
  const amountMinor = Math.max(1, Math.ceil(minorCeil));
  const amountMajor = Number((amountMinor / 100).toFixed(2));
  const effectiveRate = Number((baseRate / (1 + spreadBps / 10000)).toFixed(2));

  return {
    currency,
    amountVnd: cleanVnd,
    amountMinor,
    amountMajor,
    amountFormatted: (amountMinor / 100).toFixed(2),
    baseRate,
    spreadPct,
    effectiveRate,
  };
}
