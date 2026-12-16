import { invalidateCatalogEdgeCache } from './cache_service';
import { getMarketplaceConfig } from './marketplace_service';
import { evaluateSellerQrEligibility, type SellerSepayConfigRow } from './seller_sepay_service';
import { evaluateSellerMomoEligibility, type SellerMomoConfigRow } from './seller_momo_service';
import { evaluateSellerCryptoEligibility, normalizeCryptoProvider, type SellerCryptoConfigRow } from './seller_crypto_service';
import { evaluateSellerAlipayEligibility, type SellerAlipayConfigRow } from './seller_alipay_service';

export const EUROZONE_ISO_SET: ReadonlySet<string> = new Set('AT,BE,CY,DE,EE,ES,FI,FR,GR,HR,IE,IT,LT,LU,LV,MT,NL,PT,SI,SK,BG'.split(','));
export const SUPPORTED_PAYMENT_COUNTRY_CODES = ['VN','US','CN','TH','LA','RU','EU','GB','SG','MY','ID','PH','KH','JP','KR','TW','HK','BR','IN','CH','PL','TR'] as const;
export type SupportedDomesticPaymentCountry = (typeof SUPPORTED_PAYMENT_COUNTRY_CODES)[number];
export const SUPPORTED_PAYMENT_COUNTRIES = [...SUPPORTED_PAYMENT_COUNTRY_CODES, 'GLOBAL'] as const;
export type SupportedPaymentCountry = (typeof SUPPORTED_PAYMENT_COUNTRIES)[number];
const DOMESTIC_SET: ReadonlySet<string> = new Set(SUPPORTED_PAYMENT_COUNTRY_CODES);

export const CURRENCY_TO_COUNTRY_MAP: Readonly<Record<string, SupportedDomesticPaymentCountry>> = {
  VND:'VN', USD:'US', CNY:'CN', THB:'TH', BRL:'BR', SGD:'SG', MYR:'MY', PHP:'PH', IDR:'ID', KRW:'KR',
  JPY:'JP', KHR:'KH', TWD:'TW', HKD:'HK', EUR:'EU', GBP:'GB', CHF:'CH', PLN:'PL', TRY:'TR', INR:'IN', RUB:'RU', LAK:'LA',
};

const GATEWAY_HINTS: Readonly<Record<string, string>> = {
  VN:'vietqr_or_momo', CN:'alipay_or_uqr_cny', TH:'uqr_promptpay_thb', LA:'uqr_laoqr_lak', EU:'uqr_sepa_eur',
  SG:'uqr_sgqr_sgd', KH:'uqr_khqr_khr', BR:'uqr_pix_brl', IN:'uqr_upi_inr', CH:'uqr_swiss_chf', GLOBAL:'crypto_or_uqr',
};

export type PaymentCountryMode = 'AUTO' | 'MANUAL' | 'GLOBAL';
export interface SellerGatewaySignals { qrOk: boolean; momoOk: boolean; cryptoOk: boolean; x402Ok?: boolean; alipayOk: boolean; uqrCurrencies?: string[]; }
export interface SellerPaymentCountryPrefs { payment_country_mode?: string | null; payment_country_primary?: string | null; payment_country_admin_lock?: number | boolean | null; payment_country_lock_reason?: string | null; }
export interface PaymentCountryResolution { payment_display_country: string | null; payment_countries: string[]; payment_country_mode: PaymentCountryMode | null; payment_country_verified: boolean; payment_active_gateways: string[]; }
export type ValidatePaymentCountryResult =
  | { ok: true; mode: PaymentCountryMode; primaryCountry: string | null }
  | { ok: false; code: 'INVALID_PAYMENT_COUNTRY_MODE' | 'INVALID_PAYMENT_COUNTRY_CODE' | 'PAYMENT_COUNTRY_GATEWAY_REQUIRED'; error: string; requiredCountry?: string; suggestedGatewayHint?: string };

export const mapEurozoneCountry = (iso?: string | null): string | null => {
  const c = String(iso ?? '').trim().toUpperCase();
  return !c ? null : EUROZONE_ISO_SET.has(c) ? 'EU' : c;
};
export const normalizePaymentCountryMode = (raw?: string | null): PaymentCountryMode => {
  const c = String(raw ?? '').trim().toUpperCase();
  return c === 'MANUAL' || c === 'GLOBAL' ? c : 'AUTO';
};
export const suggestGatewayHintForCountry = (iso: string): string =>
  GATEWAY_HINTS[iso.toUpperCase()] || `uqr_${iso.toLowerCase()}`;

function extractGatewaySignals(s: SellerGatewaySignals) {
  const domesticCountries = new Set<string>();
  const activeGateways: string[] = [];
  if (s.qrOk) { domesticCountries.add('VN'); activeGateways.push('vietqr'); }
  if (s.momoOk) { domesticCountries.add('VN'); activeGateways.push('momo'); }
  if (s.alipayOk) { domesticCountries.add('CN'); activeGateways.push('alipay'); }
  if (s.cryptoOk) activeGateways.push('crypto');
  if (s.x402Ok) activeGateways.push('x402');
  let uqr = false;
  if (Array.isArray(s.uqrCurrencies)) {
    for (const cur of s.uqrCurrencies) {
      const m = CURRENCY_TO_COUNTRY_MAP[String(cur ?? '').trim().toUpperCase()];
      if (m) { domesticCountries.add(mapEurozoneCountry(m) || m); uqr = true; }
    }
  }
  if (uqr) activeGateways.push('uqr');
  return { domesticCountries, hasCrypto: Boolean(s.cryptoOk || s.x402Ok), activeGateways };
}

export const extractActiveDomesticCountries = (s: SellerGatewaySignals): string[] =>
  Array.from(extractGatewaySignals(s).domesticCountries).sort();

export function validateManualPaymentCountry(modeInput: unknown, primaryInput: unknown, signals: SellerGatewaySignals): ValidatePaymentCountryResult {
  const cleanMode = modeInput === undefined || modeInput === null || modeInput === '' ? 'AUTO' : String(modeInput).trim().toUpperCase();
  if (cleanMode !== 'AUTO' && cleanMode !== 'MANUAL' && cleanMode !== 'GLOBAL') {
    return { ok: false, code: 'INVALID_PAYMENT_COUNTRY_MODE', error: 'Invalid mode (AUTO|MANUAL|GLOBAL).' };
  }
  if (cleanMode === 'AUTO') return { ok: true, mode: 'AUTO', primaryCountry: null };
  const { domesticCountries, hasCrypto } = extractGatewaySignals(signals);
  if (cleanMode === 'GLOBAL') {
    return hasCrypto || domesticCountries.size > 0
      ? { ok: true, mode: 'GLOBAL', primaryCountry: null }
      : { ok: false, code: 'PAYMENT_COUNTRY_GATEWAY_REQUIRED', requiredCountry: 'GLOBAL', suggestedGatewayHint: 'crypto_or_uqr', error: 'Enable at least 1 direct gateway first.' };
  }
  const iso = mapEurozoneCountry(typeof primaryInput === 'string' ? primaryInput : '');
  if (!iso || !DOMESTIC_SET.has(iso)) {
    return { ok: false, code: 'INVALID_PAYMENT_COUNTRY_CODE', error: 'Unsupported payment country code.' };
  }
  // Anti-Spoof D4: domestic MANUAL requires matching enabled domestic/currency gateway; Crypto cannot verify domestic flags.
  if (!domesticCountries.has(iso)) {
    return { ok: false, code: 'PAYMENT_COUNTRY_GATEWAY_REQUIRED', requiredCountry: iso, suggestedGatewayHint: suggestGatewayHintForCountry(iso), error: `Active domestic gateway required for ${iso}.` };
  }
  return { ok: true, mode: 'MANUAL', primaryCountry: iso };
}

export function resolveSellerPaymentCountry(
  signals: SellerGatewaySignals,
  prefs?: SellerPaymentCountryPrefs | null,
  options?: { fulfillmentMode?: string | null }
): PaymentCountryResolution {
  if (String(options?.fulfillmentMode ?? '').trim().toUpperCase() === 'EXTERNAL_LINK') {
    return { payment_display_country: null, payment_countries: [], payment_country_mode: null, payment_country_verified: false, payment_active_gateways: [] };
  }
  const { domesticCountries, hasCrypto, activeGateways } = extractGatewaySignals(signals);
  const reqMode = normalizePaymentCountryMode(prefs?.payment_country_mode);
  const locked = prefs?.payment_country_admin_lock === true || Number(prefs?.payment_country_admin_lock || 0) === 1;
  if (domesticCountries.size === 0 && !hasCrypto) {
    return { payment_display_country: null, payment_countries: [], payment_country_mode: locked ? 'AUTO' : reqMode, payment_country_verified: false, payment_active_gateways: [] };
  }
  const sorted = Array.from(domesticCountries).sort();
  const autoCountry = hasCrypto || sorted.length >= 2 ? 'GLOBAL' : sorted[0];
  let display = autoCountry;
  let mode: PaymentCountryMode = 'AUTO';
  if (!locked && reqMode === 'MANUAL') {
    const p = mapEurozoneCountry(prefs?.payment_country_primary);
    if (p && domesticCountries.has(p)) { display = p; mode = 'MANUAL'; }
  } else if (!locked && reqMode === 'GLOBAL') {
    display = 'GLOBAL'; mode = 'GLOBAL';
  }
  const pool = new Set<string>(sorted);
  if (hasCrypto) pool.add('GLOBAL');
  const rest = Array.from(pool).filter((c) => c !== display).sort();
  return {
    payment_display_country: display,
    payment_countries: pool.has(display) ? [display, ...rest] : Array.from(pool).sort(),
    payment_country_mode: mode,
    payment_country_verified: Boolean(display),
    payment_active_gateways: activeGateways,
  };
}

export async function readSellerPaymentCountryPrefs(db: D1Database, sellerId: string) {
  const r = await db.prepare('SELECT payment_country_mode, payment_country_primary, payment_country_admin_lock, payment_country_lock_reason FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1').bind(sellerId).first<any>().catch(() => null);
  return {
    payment_country_mode: normalizePaymentCountryMode(r?.payment_country_mode),
    payment_country_primary: r?.payment_country_primary ? mapEurozoneCountry(String(r.payment_country_primary)) : null,
    payment_country_admin_lock: Number(r?.payment_country_admin_lock || 0) === 1 ? 1 : 0,
    payment_country_lock_reason: r?.payment_country_lock_reason ? String(r.payment_country_lock_reason) : null,
  };
}

export async function loadSellerLiveGatewaySignals(db: D1Database, sellerId: string): Promise<SellerGatewaySignals> {
  const [mConfig, sepayCfg, momoCfg, cryptoCfg, alipayCfg, uqrRes] = await Promise.all([
    getMarketplaceConfig(db),
    db.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerSepayConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerMomoConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerCryptoConfigRow>().catch(() => null),
    db.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1').bind(sellerId).first<SellerAlipayConfigRow>().catch(() => null),
    db.prepare('SELECT settlement_currency FROM seller_qr_gateways WHERE seller_id = ? AND is_enabled = 1 AND COALESCE(admin_locked, 0) = 0').bind(sellerId).all<{ settlement_currency?: string }>().catch(() => ({ results: [] })),
  ]);
  const cryptoOk = evaluateSellerCryptoEligibility({ cryptoConfig: cryptoCfg || null, marketplaceConfig: mConfig }).eligible;
  const isX402 = Boolean(cryptoCfg) && normalizeCryptoProvider(cryptoCfg?.provider) === 'X402_DIRECT';
  return {
    qrOk: evaluateSellerQrEligibility({ sepayConfig: sepayCfg || null, marketplaceConfig: mConfig }).eligible,
    momoOk: evaluateSellerMomoEligibility({ momoConfig: momoCfg || null, marketplaceConfig: mConfig }).eligible,
    cryptoOk: cryptoOk && !isX402,
    x402Ok: cryptoOk && isX402,
    alipayOk: evaluateSellerAlipayEligibility({ alipayConfig: alipayCfg || null, marketplaceConfig: mConfig }).eligible,
    uqrCurrencies: ((uqrRes as any)?.results || []).map((r: any) => String(r?.settlement_currency || '').trim().toUpperCase()).filter(Boolean),
  };
}

export async function invalidateSellerPaymentCountryCache(ctx: any, request: Request, env: any, sellerSlug?: string | null): Promise<void> {
  const o = new URL(request.url).origin;
  await invalidateCatalogEdgeCache(ctx, request, env, sellerSlug ? [`${o}/api/sync-lite`, `${o}/api/stores/${sellerSlug}`] : [`${o}/api/sync-lite`], { forceImmediate: true }).catch(() => {});
}
