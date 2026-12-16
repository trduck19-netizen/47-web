import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Globe,
  ShieldCheck,
  Lock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Check,
  Save,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CountryFlagSvg, SUPPORTED_FLAG_CODES } from '../common/CountryFlagSvg';

export type SellerPaymentCountryMode = 'AUTO' | 'MANUAL' | 'GLOBAL';
export type SellerGatewaySubTab = 'sepay' | 'momo' | 'crypto' | 'alipay' | 'universal_qr';

export interface SellerPaymentCountryResolution {
  payment_display_country: string | null;
  payment_countries: string[];
  payment_country_mode: SellerPaymentCountryMode | null;
  payment_country_verified: boolean;
  payment_active_gateways: string[];
}

export interface SellerPaymentCountryCardProps {
  getHeaders: () => Record<string, string>;
  onSaved?: () => void;
  refreshNonce?: number;
  onSelectGatewayTab?: (tab: SellerGatewaySubTab) => void;
}

const DEFAULT_COUNTRY_CODES: readonly string[] = SUPPORTED_FLAG_CODES.filter((code) => code !== 'GLOBAL');

function normalizeMode(raw: unknown): SellerPaymentCountryMode {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'MANUAL' || up === 'GLOBAL') return up;
  return 'AUTO';
}

function formatRegionDisplayName(
  code: string,
  language: string,
  t: (key: string, params?: Record<string, any>) => string
): string {
  const upper = String(code || '').trim().toUpperCase();
  if (!upper) return '';
  if (upper === 'GLOBAL') return t('paymentCountry.globalLabel');
  if (upper === 'EU') return t('paymentCountry.euLabel');
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const locale = language === 'zh' ? 'zh-Hans' : language || 'en';
      const dn = new Intl.DisplayNames([locale], { type: 'region' });
      const resolved = dn.of(upper);
      if (resolved && resolved.toUpperCase() !== upper) {
        return resolved;
      }
    }
  } catch {
    // Safe fallback to ISO code when Intl.DisplayNames does not support locale/code
  }
  return upper;
}

function resolveSuggestedGatewayInfo(
  requiredCountry: string | null | undefined,
  hintCode: string | null | undefined,
  t: (key: string, params?: Record<string, any>) => string
): { label: string; tab: SellerGatewaySubTab } {
  const country = String(requiredCountry || '').trim().toUpperCase();
  const hint = String(hintCode || '').trim().toLowerCase();
  if (country === 'VN' || hint.includes('sepay') || hint.includes('vietqr') || hint.includes('momo')) {
    return {
      label: `${t('paymentCountry.gatewayNames.vietqr')} / ${t('paymentCountry.gatewayNames.momo')}`,
      tab: 'sepay',
    };
  }
  if (country === 'CN' || hint.includes('alipay')) {
    return {
      label: `${t('paymentCountry.gatewayNames.alipay')} / ${t('paymentCountry.gatewayNames.uqr')}`,
      tab: 'alipay',
    };
  }
  if (country === 'GLOBAL' || hint.includes('crypto')) {
    return {
      label: `${t('paymentCountry.gatewayNames.crypto')} / ${t('paymentCountry.gatewayNames.uqr')}`,
      tab: 'crypto',
    };
  }
  return {
    label: t('paymentCountry.gatewayNames.uqr'),
    tab: 'universal_qr',
  };
}

export const SellerPaymentCountryCard: React.FC<SellerPaymentCountryCardProps> = ({
  getHeaders,
  onSaved,
  refreshNonce = 0,
  onSelectGatewayTab,
}) => {
  const { t, language } = useLanguage();
  const getHeadersRef = useRef(getHeaders);
  getHeadersRef.current = getHeaders;

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedMode, setSavedMode] = useState<SellerPaymentCountryMode>('AUTO');
  const [savedPrimary, setSavedPrimary] = useState<string>('');
  const [selectedMode, setSelectedMode] = useState<SellerPaymentCountryMode>('AUTO');
  const [selectedCountry, setSelectedCountry] = useState<string>('');
  const [adminLock, setAdminLock] = useState<boolean>(false);
  const [lockReason, setLockReason] = useState<string>('');
  const [supportedCountries, setSupportedCountries] = useState<string[]>([...DEFAULT_COUNTRY_CODES]);
  const [activeDomesticCountries, setActiveDomesticCountries] = useState<string[]>([]);
  const [resolved, setResolved] = useState<SellerPaymentCountryResolution>({
    payment_display_country: null,
    payment_countries: [],
    payment_country_mode: 'AUTO',
    payment_country_verified: false,
    payment_active_gateways: [],
  });

  const [successMsg, setSuccessMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [gatewayRequiredInfo, setGatewayRequiredInfo] = useState<{
    requiredCountry: string;
    gatewayLabel: string;
    suggestedTab: SellerGatewaySubTab;
  } | null>(null);

  const applyServerPayload = useCallback((data: any) => {
    if (!data || typeof data !== 'object') return;
    const prefs = data.prefs && typeof data.prefs === 'object' ? data.prefs : data;
    const nextMode = normalizeMode(prefs.mode ?? prefs.payment_country_mode ?? data.mode ?? data.payment_country_mode);
    const rawPrimary = String(
      prefs.primary ?? prefs.primaryCountry ?? prefs.payment_country_primary ?? data.primary ?? data.payment_country_primary ?? ''
    )
      .trim()
      .toUpperCase();
    const nextAdminLock = Boolean(
      Number(prefs.admin_lock ?? prefs.payment_country_admin_lock ?? data.admin_lock ?? data.payment_country_admin_lock ?? 0) === 1 ||
        prefs.admin_lock === true ||
        data.admin_lock === true
    );
    const nextLockReason = String(
      prefs.lock_reason ?? prefs.payment_country_lock_reason ?? data.lock_reason ?? data.payment_country_lock_reason ?? ''
    ).trim();

    const rawResolved = data.resolved && typeof data.resolved === 'object' ? data.resolved : data;
    const nextResolved: SellerPaymentCountryResolution = {
      payment_display_country: rawResolved.payment_display_country ? String(rawResolved.payment_display_country).toUpperCase() : null,
      payment_countries: Array.isArray(rawResolved.payment_countries)
        ? rawResolved.payment_countries.map((c: unknown) => String(c || '').toUpperCase()).filter(Boolean)
        : [],
      payment_country_mode: rawResolved.payment_country_mode ? normalizeMode(rawResolved.payment_country_mode) : nextMode,
      payment_country_verified: Boolean(rawResolved.payment_country_verified),
      payment_active_gateways: Array.isArray(rawResolved.payment_active_gateways)
        ? rawResolved.payment_active_gateways.map((g: unknown) => String(g || '').toLowerCase()).filter(Boolean)
        : [],
    };

    const rawSupported: string[] = Array.isArray(data.supported_countries)
      ? data.supported_countries
          .map((c: unknown) => String(c || '').trim().toUpperCase())
          .filter((c: string) => Boolean(c) && c !== 'GLOBAL')
      : [...DEFAULT_COUNTRY_CODES];

    const rawDomestic: string[] = Array.isArray(data.active_domestic_countries)
      ? data.active_domestic_countries
          .map((c: unknown) => String(c || '').trim().toUpperCase())
          .filter((c: string) => Boolean(c) && c !== 'GLOBAL')
      : nextResolved.payment_countries.filter((c) => c !== 'GLOBAL');

    setSavedMode(nextMode);
    setSavedPrimary(rawPrimary);
    setSelectedMode(nextMode);
    setSelectedCountry(rawPrimary || rawDomestic[0] || '');
    setAdminLock(nextAdminLock);
    setLockReason(nextLockReason);
    setResolved(nextResolved);
    setSupportedCountries(rawSupported.length > 0 ? rawSupported : [...DEFAULT_COUNTRY_CODES]);
    setActiveDomesticCountries(rawDomestic);
  }, []);

  const fetchPaymentCountry = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const res = await fetch('/api/seller/payment-country', {
        headers: getHeadersRef.current(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data && data.success !== false) {
        applyServerPayload(data);
      }
    } catch {
      // Keep card resilient if API is unavailable during transient network hiccup
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [applyServerPayload]);

  useEffect(() => {
    void fetchPaymentCountry({ silent: refreshNonce > 0 });
  }, [fetchPaymentCountry, refreshNonce]);

  const activeDomesticSet = useMemo(() => new Set(activeDomesticCountries), [activeDomesticCountries]);

  const sortedPickerCountries = useMemo(() => {
    const uniq = Array.from(new Set(supportedCountries));
    return uniq.sort((a, b) => {
      const aActive = activeDomesticSet.has(a) ? 0 : 1;
      const bActive = activeDomesticSet.has(b) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return a.localeCompare(b);
    });
  }, [supportedCountries, activeDomesticSet]);

  const isManualFallbackToAuto =
    !adminLock && savedMode === 'MANUAL' && Boolean(savedPrimary) && !activeDomesticSet.has(savedPrimary);

  const hasChanges =
    selectedMode !== savedMode ||
    (selectedMode === 'MANUAL' && selectedCountry !== savedPrimary);

  const handleSave = async () => {
    if (adminLock || saving) return;
    setErrorMsg('');
    setSuccessMsg('');
    setGatewayRequiredInfo(null);

    const payload = {
      mode: selectedMode,
      primaryCountry: selectedMode === 'MANUAL' ? (selectedCountry || null) : null,
    };

    setSaving(true);
    try {
      const res = await fetch('/api/seller/payment-country', {
        method: 'PUT',
        headers: getHeadersRef.current(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success !== false) {
        applyServerPayload(data);
        setSuccessMsg(t('sellerPaymentCountry.savedSuccess'));
        onSaved?.();
        return;
      }

      const errCode = String(data?.code || data?.error || '').toUpperCase();
      if (res.status === 400 && errCode === 'PAYMENT_COUNTRY_GATEWAY_REQUIRED') {
        const reqCountry = String(data?.requiredCountry || payload.primaryCountry || selectedMode || '').toUpperCase();
        const hint = resolveSuggestedGatewayInfo(reqCountry, data?.suggestedGatewayHint, t);
        setGatewayRequiredInfo({
          requiredCountry: reqCountry,
          gatewayLabel: hint.label,
          suggestedTab: hint.tab,
        });
        setErrorMsg(t('sellerPaymentCountry.errorGatewayRequired'));
        return;
      }

      if (res.status === 403 && errCode === 'PAYMENT_COUNTRY_LOCKED_BY_ADMIN') {
        setAdminLock(true);
        setErrorMsg(t('sellerPaymentCountry.errorLocked'));
        void fetchPaymentCountry({ silent: true });
        return;
      }

      setErrorMsg(t('sellerPaymentCountry.errorGeneric'));
    } catch {
      setErrorMsg(t('sellerPaymentCountry.errorGeneric'));
    } finally {
      setSaving(false);
    }
  };

  const displayCode = resolved.payment_display_country;
  const displayName = displayCode ? formatRegionDisplayName(displayCode, language, t) : '';

  const modeCards: Array<{
    mode: SellerPaymentCountryMode;
    title: string;
    desc: string;
  }> = [
    {
      mode: 'AUTO',
      title: t('sellerPaymentCountry.modeAuto'),
      desc: t('sellerPaymentCountry.modeAutoDesc'),
    },
    {
      mode: 'MANUAL',
      title: t('sellerPaymentCountry.modeManual'),
      desc: t('sellerPaymentCountry.modeManualDesc'),
    },
    {
      mode: 'GLOBAL',
      title: t('sellerPaymentCountry.modeGlobal'),
      desc: t('sellerPaymentCountry.modeGlobalDesc'),
    },
  ];

  return (
    <section
      data-testid="seller-payment-country-card"
      className="rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 p-4 sm:p-5 shadow-xs space-y-4"
    >
      {/* Header + Live Resolved Badge */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              {t('sellerPaymentCountry.title')}
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {t('sellerPaymentCountry.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t('sellerPaymentCountry.currentDisplay')}:
            </span>
            {loading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-400" aria-hidden="true" />
            ) : displayCode ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
                <CountryFlagSvg code={displayCode} size="sm" decorative />
                <span>{displayName}</span>
                {resolved.payment_country_verified && (
                  <span
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                    title={t('sellerPaymentCountry.verifiedBadge')}
                  >
                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                    <span className="hidden md:inline">{t('sellerPaymentCountry.verifiedBadge')}</span>
                  </span>
                )}
              </span>
            ) : (
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">—</span>
            )}
          </div>
        </div>
      </div>

      {/* Active Gateways Summary */}
      <div className="flex flex-wrap items-center gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
        <span className="font-bold text-slate-700 dark:text-slate-200 shrink-0">
          {t('sellerPaymentCountry.activeGatewaysSummary')}:
        </span>
        {resolved.payment_active_gateways.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {resolved.payment_active_gateways.map((gw) => (
              <span
                key={gw}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>{t(`paymentCountry.gatewayNames.${gw}`)}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-slate-500 dark:text-slate-400">
            {t('sellerPaymentCountry.noActiveGateways')}
          </span>
        )}
      </div>

      {/* Admin Lock Notice */}
      {adminLock && (
        <div
          role="alert"
          data-testid="seller-payment-country-locked"
          className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2.5"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-extrabold">{t('sellerPaymentCountry.lockedByAdminTitle')}</div>
            <p className="text-rose-700 dark:text-rose-300 leading-relaxed">
              {t('sellerPaymentCountry.lockedByAdminDesc')}
            </p>
            {lockReason && (
              <p className="text-[11px] font-mono text-rose-700/90 dark:text-rose-300/90 pt-0.5">
                {lockReason}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Fallback Note when Manual Gateway Turned Off */}
      {isManualFallbackToAuto && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
          <Sparkles className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{t('sellerPaymentCountry.fallbackAutoNote')}</span>
        </div>
      )}

      {/* 3 Mode Cards */}
      <div role="radiogroup" aria-label={t('sellerPaymentCountry.title')} className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {modeCards.map((card) => {
          const isSelected = selectedMode === card.mode;
          return (
            <button
              key={card.mode}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={adminLock || loading}
              onClick={() => {
                setSelectedMode(card.mode);
                setErrorMsg('');
                setSuccessMsg('');
                setGatewayRequiredInfo(null);
              }}
              className={`p-3 rounded-xl border text-left transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                isSelected
                  ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/40 ring-1 ring-indigo-500/30'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">{card.title}</span>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                >
                  {isSelected && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {card.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* 22-Country Picker when MANUAL */}
      {selectedMode === 'MANUAL' && (
        <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label
              htmlFor="seller-payment-country-select"
              className="text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              {t('sellerPaymentCountry.selectCountryLabel')}
            </label>
            <select
              id="seller-payment-country-select"
              disabled={adminLock || loading}
              value={selectedCountry}
              onChange={(e) => {
                setSelectedCountry(e.target.value);
                setErrorMsg('');
                setSuccessMsg('');
                setGatewayRequiredInfo(null);
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
            >
              <option value="">{t('sellerPaymentCountry.selectCountryPlaceholder')}</option>
              {sortedPickerCountries.map((iso) => (
                <option key={iso} value={iso}>
                  {formatRegionDisplayName(iso, language, t)} ({iso})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
            {sortedPickerCountries.map((iso) => {
              const isPicked = selectedCountry === iso;
              const isVerifiedReady = activeDomesticSet.has(iso);
              const label = formatRegionDisplayName(iso, language, t);
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={adminLock || loading}
                  onClick={() => {
                    setSelectedCountry(iso);
                    setErrorMsg('');
                    setSuccessMsg('');
                    setGatewayRequiredInfo(null);
                  }}
                  title={`${label} (${iso})`}
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border text-left text-xs transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    isPicked
                      ? 'border-indigo-600 dark:border-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-900 dark:text-indigo-100 font-bold'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <CountryFlagSvg code={iso} size="xs" decorative />
                    <span className="truncate">{label}</span>
                  </span>
                  {isVerifiedReady && (
                    <ShieldCheck
                      className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Actionable Warning Banner for 400 PAYMENT_COUNTRY_GATEWAY_REQUIRED */}
      {gatewayRequiredInfo && (
        <div
          role="alert"
          data-testid="seller-payment-country-gateway-warning"
          className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-100 text-xs space-y-2"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-extrabold">{t('sellerPaymentCountry.errorGatewayRequired')}</div>
              <p className="text-amber-800 dark:text-amber-200">
                {t('sellerPaymentCountry.enableGatewayHint', { gateway: gatewayRequiredInfo.gatewayLabel })}
              </p>
            </div>
          </div>
          {onSelectGatewayTab && (
            <div className="pl-6">
              <button
                type="button"
                onClick={() => onSelectGatewayTab(gatewayRequiredInfo.suggestedTab)}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition cursor-pointer"
              >
                {gatewayRequiredInfo.gatewayLabel}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Generic Error / Success Feedback */}
      {errorMsg && !gatewayRequiredInfo && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Footer Save Button */}
      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={adminLock || loading || saving || (selectedMode === 'MANUAL' && !selectedCountry) || !hasChanges}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
        >
          {saving ? (
            <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{saving ? t('sellerPaymentCountry.savingButton') : t('sellerPaymentCountry.saveButton')}</span>
        </button>
      </div>
    </section>
  );
};

export default SellerPaymentCountryCard;
