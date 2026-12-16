import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { useBrand } from '../../context/BrandContext';
import { formatDateTime } from '../../utils/formatUtils';

export interface SellerEffectiveQuotas {
  tier?: string;
  max_products: number;
  max_images_per_product: number;
  max_order_price_core: number;
  current_products?: number;
  remaining_product_slots?: number | null;
  extended_unlocked?: boolean;
  extended_threshold_days?: number;
  extended_product_limit?: number;
  extended_max_images?: number;
}

export interface SellerLifecycleSnapshot {
  status?: string;
  is_dormant?: boolean;
  is_expired?: boolean;
  is_unlimited?: boolean;
  clock_started_at?: string | null;
  expires_at?: string | null;
  remaining_days?: number;
  remaining_hours?: number;
  max_cap_days?: number;
  promo_abuse_strikes?: number;
  promo_extension_banned?: boolean;
  promo_auto_approve_enabled?: boolean;
  initial_trial_days?: number;
}

export interface SellerPromoExtensionPanelProps {
  getHeaders: () => Record<string, string>;
  sellerData: any;
  effectiveQuotas?: SellerEffectiveQuotas | null;
  lifecycle?: SellerLifecycleSnapshot | null;
  onRefreshSeller?: () => void;
}

interface PromoTemplateItem {
  id: string;
  label: string;
  platform?: string;
  text: string;
}

export const SellerPromoExtensionPanel: React.FC<SellerPromoExtensionPanelProps> = ({
  getHeaders,
  sellerData,
  effectiveQuotas,
  lifecycle,
  onRefreshSeller,
}) => {
  const { t, language } = useLanguage();
  const { brand } = useBrand();

  const [loading, setLoading] = useState<boolean>(true);
  const [generatingCode, setGeneratingCode] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [activeCode, setActiveCode] = useState<string>('');
  const [codeExpiresAt, setCodeExpiresAt] = useState<string>('');
  const [rawTemplates, setRawTemplates] = useState<PromoTemplateItem[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [localQuotas, setLocalQuotas] = useState<SellerEffectiveQuotas | null>(null);
  const [localLifecycle, setLocalLifecycle] = useState<SellerLifecycleSnapshot | null>(null);
  const [maxStrikes, setMaxStrikes] = useState<number>(3);

  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedTemplateId, setCopiedTemplateId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState<string>('');
  const [loadError, setLoadError] = useState<string>('');
  const [submitFeedback, setSubmitFeedback] = useState<{
    ok: boolean;
    message: string;
    score?: number;
    ruleScore?: number;
    aiScore?: number;
    days?: number;
    reasoning?: string;
  } | null>(null);

  const mergedQuotas: SellerEffectiveQuotas = useMemo(() => {
    const q = localQuotas || effectiveQuotas;
    if (q) return q;
    const isUnlimited = sellerData?.status === 'ACTIVE';
    return {
      tier: sellerData?.status || 'TRIAL',
      max_products: isUnlimited ? 0 : Number(sellerData?.max_products_override ?? sellerData?.trial_product_limit ?? 5),
      max_images_per_product: isUnlimited ? 10 : Number(sellerData?.max_images_per_product_override ?? 4),
      max_order_price_core: isUnlimited ? 0 : Number(sellerData?.trial_order_max ?? 0),
      extended_unlocked: false,
      extended_threshold_days: 30,
      extended_product_limit: 20,
      extended_max_images: 9,
    };
  }, [localQuotas, effectiveQuotas, sellerData]);

  const mergedLifecycle: SellerLifecycleSnapshot = useMemo(() => {
    const lc = localLifecycle || lifecycle;
    if (lc) return lc;
    return {
      status: sellerData?.status || 'TRIAL',
      is_dormant: sellerData?.status === 'DORMANT',
      is_expired: sellerData?.status === 'EXPIRED',
      is_unlimited: sellerData?.status === 'ACTIVE',
      expires_at: sellerData?.expires_at || null,
      remaining_days: 0,
      remaining_hours: 0,
      max_cap_days: 60,
      promo_abuse_strikes: Number(sellerData?.promo_abuse_strikes || 0),
      promo_extension_banned: Boolean(sellerData?.promo_extension_banned),
    };
  }, [localLifecycle, lifecycle, sellerData]);

  const normalizeTemplates = useCallback(
    (rawList: any, codeValue: string): PromoTemplateItem[] => {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://universal-mall-shop.pages.dev';
      const slug = sellerData?.slug ? encodeURIComponent(String(sellerData.slug)) : '';
      const langPrefix = getStorefrontLangPrefix(language);
      const shopUrl = slug ? `${origin}${langPrefix}/gian-hang/${slug}` : origin;
      const storeLabel = String(sellerData?.name || brand.brandName || 'Universal Mall');

      if (Array.isArray(rawList) && rawList.length > 0) {
        return rawList
          .map((item: any, idx: number): PromoTemplateItem | null => {
            if (typeof item === 'string') {
              return {
                id: `tpl_${idx}`,
                label: `#${idx + 1}`,
                text: item,
              };
            }
            if (item && typeof item === 'object') {
              const text = String(item.text || item.content || item.body || '').trim();
              if (!text) return null;
              return {
                id: String(item.id || `tpl_${idx}`),
                label: String(item.label || item.title || item.platform || `#${idx + 1}`),
                platform: item.platform ? String(item.platform) : undefined,
                text,
              };
            }
            return null;
          })
          .filter((item): item is PromoTemplateItem => Boolean(item));
      }

      if (!codeValue) return [];
      return [
        {
          id: 'fallback_social',
          label: 'TikTok / YouTube',
          platform: 'VIDEO',
          text: `${storeLabel} · ${brand.brandName} — ${shopUrl} [${codeValue}]`,
        },
      ];
    },
    [sellerData?.slug, sellerData?.name, brand.brandName, language]
  );

  const activeCodeRef = React.useRef<string>('');
  activeCodeRef.current = activeCode;

  const applyPayload = useCallback(
    (data: any) => {
      const codeObj =
        data?.active_code && typeof data.active_code === 'object'
          ? data.active_code
          : data?.verification_code && typeof data.verification_code === 'object'
            ? data.verification_code
            : null;
      const nextCode = String(
        codeObj?.code ||
          (typeof data?.active_code === 'string' ? data.active_code : '') ||
          data?.code ||
          ''
      ).trim();
      const nextExp = String(codeObj?.expires_at || data?.code_expires_at || '').trim();

      if (nextCode) {
        activeCodeRef.current = nextCode;
        setActiveCode(nextCode);
      }
      if (nextExp) setCodeExpiresAt(nextExp);

      const tpls = normalizeTemplates(data?.templates, nextCode || activeCodeRef.current);
      setRawTemplates(tpls);

      if (Array.isArray(data?.submissions)) {
        setSubmissions(data.submissions);
      } else if (Array.isArray(data?.logs)) {
        setSubmissions(data.logs);
      }

      if (data?.effective_quotas) {
        setLocalQuotas(data.effective_quotas);
      }
      if (data?.lifecycle) {
        setLocalLifecycle(data.lifecycle);
      }
      const strikeCap = Number(data?.policy?.promo_max_strikes ?? data?.config?.promo_max_strikes);
      if (Number.isFinite(strikeCap) && strikeCap > 0) {
        setMaxStrikes(strikeCap);
      }
    },
    [normalizeTemplates]
  );

  const fetchPromoData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/seller/promo-extensions', {
        method: 'GET',
        headers: getHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        applyPayload(data);
      } else {
        setLoadError(data?.error || t('common.error'));
      }
    } catch {
      setLoadError(t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [getHeaders, applyPayload, t]);

  useEffect(() => {
    void fetchPromoData();
  }, [fetchPromoData]);

  const handleGenerateCode = async () => {
    if (generatingCode) return;
    setGeneratingCode(true);
    setLoadError('');
    try {
      const res = await fetch('/api/seller/promo-extensions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'generate_code' }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        applyPayload(data);
        setCopiedCode(false);
      } else {
        setLoadError(data?.error || t('common.error'));
      }
    } catch {
      setLoadError(t('common.error'));
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleCopyText = async (text: string, kind: 'code' | string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (kind === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedTemplateId(kind);
        setTimeout(() => setCopiedTemplateId(null), 2000);
      }
    } catch {
      // Clipboard API fallback ignored silently
    }
  };

  const isBanned = Boolean(mergedLifecycle.promo_extension_banned);

  const handleSubmitUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUrl = urlInput.trim();
    if (submitting || isBanned || !trimmedUrl) return;

    setSubmitting(true);
    setSubmitFeedback(null);
    setLoadError('');

    try {
      const res = await fetch('/api/seller/promo-extensions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          action: 'submit',
          url: trimmedUrl,
          ...(activeCode ? { code: activeCode } : {}),
        }),
      });
      const data: any = await res.json().catch(() => ({}));

      if (data?.effective_quotas) setLocalQuotas(data.effective_quotas);
      if (data?.lifecycle) setLocalLifecycle(data.lifecycle);

      const sub = data?.submission;
      const finalScore = data?.final_score ?? sub?.final_score;
      const ruleScore = data?.rule_score ?? sub?.rule_score;
      const aiScore = data?.ai_score ?? sub?.ai_score;
      const daysAdded = data?.effective_days_added ?? data?.awarded_days ?? sub?.effective_days_added ?? sub?.awarded_days ?? 0;
      const reasoning = String(data?.ai_reasoning || sub?.ai_reasoning || '').trim();

      const isApproved =
        res.ok &&
        data?.success &&
        data?.approved !== false &&
        sub?.status !== 'REJECTED';

      if (isApproved) {
        setSubmitFeedback({
          ok: true,
          message: t('sellerPromo.submitSuccess', {
            score: String(finalScore ?? 0),
            days: String(daysAdded ?? 0),
          }),
          score: typeof finalScore === 'number' ? finalScore : undefined,
          ruleScore: typeof ruleScore === 'number' ? ruleScore : undefined,
          aiScore: typeof aiScore === 'number' ? aiScore : undefined,
          days: Number(daysAdded ?? 0),
          reasoning,
        });
        setUrlInput('');
        await fetchPromoData();
        onRefreshSeller?.();
      } else {
        const rejectReason = String(
          data?.reject_reason || sub?.reject_reason || data?.error || t('common.error')
        ).trim();
        setSubmitFeedback({
          ok: false,
          message: rejectReason,
          score: typeof finalScore === 'number' ? finalScore : undefined,
          ruleScore: typeof ruleScore === 'number' ? ruleScore : undefined,
          aiScore: typeof aiScore === 'number' ? aiScore : undefined,
          reasoning,
        });
        if (sub) {
          await fetchPromoData();
        }
      }
    } catch {
      setSubmitFeedback({
        ok: false,
        message: t('common.error'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const remainingDays = Math.max(0, Number(mergedLifecycle.remaining_days ?? 0));
  const remainingHours = Math.max(0, Number(mergedLifecycle.remaining_hours ?? 0));
  const maxCapDays = Math.max(1, Number(mergedLifecycle.max_cap_days ?? 60));
  const capProgressPct = Math.min(100, Math.max(0, Math.round((remainingDays / maxCapDays) * 100)));
  const isNearCap = !mergedLifecycle.is_unlimited && !mergedLifecycle.is_dormant && remainingDays >= Math.max(1, maxCapDays - 5);

  const extThreshold = Number(mergedQuotas.extended_threshold_days ?? 30);
  const extProducts = Number(mergedQuotas.extended_product_limit ?? 20);
  const extImages = Number(mergedQuotas.extended_max_images ?? 9);

  const statusBadge = mergedLifecycle.is_unlimited
    ? {
        label: t('sellerPromo.badgeUnlimited'),
        cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      }
    : mergedLifecycle.is_expired
      ? {
          label: t('sellerPromo.badgeExpired'),
          cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
        }
      : mergedLifecycle.is_dormant
        ? {
            label: t('sellerPromo.badgeDormant'),
            cls: 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700',
          }
        : mergedQuotas.extended_unlocked
          ? {
              label: t('sellerPromo.badgeExtended'),
              cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
            }
          : {
              label: t('sellerPromo.badgeTrial'),
              cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
            };

  const renderStatusBadge = (status: string) => {
    const norm = String(status || '').toUpperCase();
    if (norm === 'APPROVED') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          {t('sellerPromo.statusApproved')}
        </span>
      );
    }
    if (norm === 'CLAWED_BACK') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
          {t('sellerPromo.statusClawedBack')}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
        {t('sellerPromo.statusRejected')}
      </span>
    );
  };

  const renderAuditBadge = (auditStatus: string) => {
    const norm = String(auditStatus || 'SKIPPED').toUpperCase();
    if (norm === 'ALIVE') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
          {t('sellerPromo.auditAlive')}
        </span>
      );
    }
    if (norm === 'PENDING') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/25">
          {t('sellerPromo.auditPending')}
        </span>
      );
    }
    if (norm === 'CLAWED_BACK') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25">
          {t('sellerPromo.auditClawedBack')}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
        {t('sellerPromo.auditSkipped')}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {loadError && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* CARD 1: LIFECYCLE & QUOTA OVERVIEW */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="w-5 h-5 text-amber-500 shrink-0" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                {t('sellerPromo.title')}
              </h2>
              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
              {t('sellerPromo.subtitle')}
            </p>
          </div>

          {!mergedLifecycle.is_unlimited && (
            <div className="px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-right shrink-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 justify-end">
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>
                  {mergedLifecycle.is_dormant
                    ? t('sellerPromo.clockNotStarted')
                    : remainingDays >= 1
                      ? t('sellerPromo.daysRemaining', { days: String(remainingDays) })
                      : t('sellerPromo.hoursRemaining', { hours: String(remainingHours) })}
                </span>
              </div>
              {mergedLifecycle.expires_at && !mergedLifecycle.is_dormant && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {formatDateTime(mergedLifecycle.expires_at, language)}
                </div>
              )}
            </div>
          )}
        </div>

        {mergedLifecycle.is_dormant && (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-500/30 text-sky-800 dark:text-sky-200 text-xs flex items-start gap-2">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('sellerPromo.dormantBanner', { days: String(mergedLifecycle.initial_trial_days || remainingDays || 7) })}</span>
          </div>
        )}

        {mergedLifecycle.is_expired && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('sellerPromo.expiredBanner')}</span>
          </div>
        )}

        {isBanned && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {t('sellerPromo.bannedBanner', {
                strikes: String(mergedLifecycle.promo_abuse_strikes ?? 0),
                max: String(maxStrikes),
              })}
            </span>
          </div>
        )}

        {!mergedLifecycle.is_unlimited && !mergedLifecycle.is_dormant && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {t('sellerPromo.capProgress', {
                  days: String(remainingDays),
                  cap: String(maxCapDays),
                })}
              </span>
              <span className="font-bold tabular-nums text-slate-600 dark:text-slate-300">
                {capProgressPct}%
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  isNearCap
                    ? 'bg-amber-500'
                    : mergedQuotas.extended_unlocked
                      ? 'bg-indigo-600'
                      : 'bg-emerald-500'
                }`}
                style={{ width: `${capProgressPct}%` }}
              />
            </div>
            {isNearCap && (
              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 pt-0.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{t('sellerPromo.nearCapWarning', { cap: String(maxCapDays) })}</span>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200">
            {mergedQuotas.max_products <= 0
              ? t('sellerPromo.quotaUnlimited', {
                  images: String(mergedQuotas.max_images_per_product),
                })
              : t('sellerPromo.quotaSummary', {
                  products: String(mergedQuotas.max_products),
                  images: String(mergedQuotas.max_images_per_product),
                })}
          </div>

          {mergedQuotas.extended_unlocked ? (
            <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-500/30 text-xs font-bold text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
              <Zap className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>
                {t('sellerPromo.extendedUnlockedBanner', {
                  threshold: String(extThreshold),
                  products: String(extProducts),
                  images: String(extImages),
                })}
              </span>
            </div>
          ) : !mergedLifecycle.is_unlimited ? (
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-500/30 text-xs font-medium text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                {t('sellerPromo.extendedProgressHint', {
                  threshold: String(extThreshold),
                  products: String(extProducts),
                  images: String(extImages),
                })}
              </span>
            </div>
          ) : null}
        </div>
      </section>

      {/* CARD 2 (STEP 1): VERIFICATION CODE & PROMO TEMPLATES */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {t('sellerPromo.step1Title')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('sellerPromo.step1Desc')}
            </p>
          </div>
          <button
            type="button"
            disabled={generatingCode || loading}
            onClick={() => void handleGenerateCode()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${generatingCode ? 'animate-spin' : ''}`} />
            <span>{t('sellerPromo.generateCodeBtn')}</span>
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-lg sm:text-xl font-black tracking-widest text-slate-900 dark:text-white select-all">
              {loading && !activeCode ? '...' : activeCode || '—'}
            </div>
            {codeExpiresAt && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('sellerPromo.codeExpiresAt', {
                  time: formatDateTime(codeExpiresAt, language),
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={!activeCode}
            onClick={() => void handleCopyText(activeCode, 'code')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCode ? t('sellerPromo.codeCopied') : t('sellerPromo.copyCodeBtn')}</span>
          </button>
        </div>

        {rawTemplates.length > 0 && (
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {t('sellerPromo.templatesTitle')}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {rawTemplates.map((tpl) => {
                const isCopied = copiedTemplateId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">
                          {tpl.label}
                        </span>
                        {tpl.platform && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 shrink-0">
                            {tpl.platform}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words leading-relaxed">
                        {tpl.text}
                      </p>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => void handleCopyText(tpl.text, tpl.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isCopied ? t('sellerPromo.templateCopied') : t('sellerPromo.copyTemplateBtn')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* CARD 3 (STEP 2): URL SUBMISSION FORM */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {t('sellerPromo.step2Title')}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {t('sellerPromo.step2Desc')}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <span>{t('sellerPromo.supportedNote')}</span>
          </div>
          <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{t('sellerPromo.unsupportedNote')}</span>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmitUrl(e)} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              required
              disabled={submitting || isBanned}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={t('sellerPromo.urlPlaceholder')}
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 disabled:opacity-50"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || isBanned || !urlInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm disabled:opacity-50 cursor-pointer shrink-0"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>{submitting ? t('sellerPromo.submittingBtn') : t('sellerPromo.submitBtn')}</span>
          </button>
        </form>

        {submitFeedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
              submitFeedback.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
            }`}
          >
            <div className="font-bold flex items-center gap-2">
              {submitFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              )}
              <span>
                {submitFeedback.ok
                  ? submitFeedback.message
                  : `${t('sellerPromo.submitRejected')}: ${submitFeedback.message}`}
              </span>
            </div>
            {(typeof submitFeedback.score === 'number' || submitFeedback.reasoning) && (
              <div className="text-[11px] opacity-90 pl-6 space-y-0.5">
                {typeof submitFeedback.score === 'number' && (
                  <div className="font-semibold tabular-nums">
                    {submitFeedback.score}/100
                    {typeof submitFeedback.ruleScore === 'number' && typeof submitFeedback.aiScore === 'number'
                      ? ` ${t('sellerPanelsExt.promoScoreBreakdown', {
                          rule: String(submitFeedback.ruleScore),
                          ai: String(submitFeedback.aiScore),
                        })}`
                      : ''}
                  </div>
                )}
                {submitFeedback.reasoning && <p>{submitFeedback.reasoning}</p>}
              </div>
            )}
          </div>
        )}
      </section>

      {/* CARD 4 (STEP 3): SUBMISSION HISTORY */}
      <section className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
            {t('sellerPromo.step3Title')}
          </h3>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchPromoData()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('sellerModerationTable.refresh')}</span>
          </button>
        </div>

        {loading && submissions.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{t('common.loading')}</span>
          </div>
        ) : submissions.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
            {t('sellerPromo.emptySubmissions')}
          </div>
        ) : (
          <>
            {/* Desktop Table (Rule 9: table-fixed w-full, 100% column sum, 0px horizontal overflow) */}
            <div className="hidden md:block overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="table-fixed w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
                  <tr>
                    <th style={{ width: '13%' }} className="p-3">{t('sellerPromo.colPlatform')}</th>
                    <th style={{ width: '33%' }} className="p-3">{t('sellerPromo.colLink')}</th>
                    <th style={{ width: '12%' }} className="p-3">{t('sellerPromo.colScore')}</th>
                    <th style={{ width: '12%' }} className="p-3">{t('sellerPromo.colDays')}</th>
                    <th style={{ width: '15%' }} className="p-3">{t('sellerPromo.colAudit')}</th>
                    <th style={{ width: '15%' }} className="p-3">{t('sellerPromo.colStatus')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {submissions.map((sub) => {
                    const linkUrl = String(sub.canonical_url || sub.raw_url || '');
                    const daysVal = Number(sub.effective_days_added ?? sub.awarded_days ?? 0);
                    return (
                      <tr key={sub.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-3 font-bold text-slate-900 dark:text-white truncate" title={String(sub.platform || '')}>
                          {sub.platform || 'WEB'}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center gap-1 min-w-0">
                            <a
                              href={linkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-indigo-600 dark:text-indigo-400 hover:underline truncate font-medium"
                              title={linkUrl}
                            >
                              {sub.fetched_title || linkUrl}
                            </a>
                            <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                          </div>
                          {sub.reject_reason && (
                            <div className="text-[11px] text-rose-600 dark:text-rose-400 truncate mt-0.5" title={sub.reject_reason}>
                              {sub.reject_reason}
                            </div>
                          )}
                        </td>
                        <td className="p-3 font-bold tabular-nums text-slate-900 dark:text-white">
                          {Number(sub.final_score ?? 0)}/100
                        </td>
                        <td className="p-3 font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                          {daysVal > 0 ? `+${daysVal}` : '0'}
                        </td>
                        <td className="p-3">
                          {renderAuditBadge(sub.audit_status)}
                        </td>
                        <td className="p-3">
                          {renderStatusBadge(sub.status)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards (390x844 Zero Overflow) */}
            <div className="md:hidden space-y-2.5">
              {submissions.map((sub) => {
                const linkUrl = String(sub.canonical_url || sub.raw_url || '');
                const daysVal = Number(sub.effective_days_added ?? sub.awarded_days ?? 0);
                return (
                  <div
                    key={sub.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{sub.platform || 'WEB'}</span>
                      <div className="flex items-center gap-1.5">
                        {renderAuditBadge(sub.audit_status)}
                        {renderStatusBadge(sub.status)}
                      </div>
                    </div>
                    <a
                      href={linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block text-indigo-600 dark:text-indigo-400 hover:underline break-all font-medium"
                    >
                      {sub.fetched_title || linkUrl}
                    </a>
                    {sub.reject_reason && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 break-words">
                        {sub.reject_reason}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <span className="font-semibold tabular-nums">
                        {t('sellerPromo.colScore')}: {Number(sub.final_score ?? 0)}/100
                      </span>
                      <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {t('sellerPromo.colDays')}: {daysVal > 0 ? `+${daysVal}` : '0'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
};

export default SellerPromoExtensionPanel;
