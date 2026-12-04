import React, { useEffect, useState } from 'react';
import {
  Search,
  QrCode,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Network,
  ExternalLink,
  Send,
  Scale,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';

interface LookupPageProps {
  initialQuery?: string;
  initialBank?: string;
  onNavigate: (path: string) => void;
}

export const LookupPage: React.FC<LookupPageProps> = ({
  initialQuery = '',
  initialBank = '',
  onNavigate,
}) => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const [query, setQuery] = useState(initialQuery);
  const [idType, setIdType] = useState('');
  const [bankBin, setBankBin] = useState(initialBank);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');

  const banks = bootstrap?.banks || [];
  const sources = bootstrap?.sources || [];

  const runLookup = async (qVal: string, bVal?: string, tVal?: string) => {
    const clean = qVal.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ q: clean });
      if (bVal) qs.set('bank', bVal);
      if (tVal) qs.set('type', tVal);
      const data = await apiFetch(`/api/lookup?${qs.toString()}`);
      setResult(data);
    } catch (e: any) {
      setError(e?.message || t('common.error'));
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      setQuery(initialQuery);
      setBankBin(initialBank);
      runLookup(initialQuery, initialBank);
    }
  }, [initialQuery, initialBank]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runLookup(query, bankBin, idType);
  };

  const formatMoney = (v: number) =>
    `${Number(v || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}`;

  const renderVerdictCard = () => {
    if (!result) return null;
    const v = result.verdict as string;
    const styles: Record<string, { bg: string; icon: React.ReactNode; title: string; desc: string }> = {
      TRUSTED_GDV: {
        bg: 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-100',
        icon: <ShieldCheck className="h-8 w-8 text-emerald-600" />,
        title: t('lookup.verdictTrustedGdv'),
        desc: t('lookup.verdictTrustedGdvDesc'),
      },
      CONFIRMED_SCAM: {
        bg: 'border-red-400 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/70 dark:text-red-100',
        icon: <ShieldAlert className="h-8 w-8 text-red-600" />,
        title: t('lookup.verdictConfirmedScam'),
        desc: t('lookup.verdictConfirmedScamDesc'),
      },
      HIGH_RISK: {
        bg: 'border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100',
        icon: <AlertTriangle className="h-8 w-8 text-red-600" />,
        title: t('lookup.verdictHighRisk'),
        desc: t('lookup.verdictHighRiskDesc'),
      },
      CAUTION: {
        bg: 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100',
        icon: <AlertTriangle className="h-8 w-8 text-amber-600" />,
        title: t('lookup.verdictCaution'),
        desc: t('lookup.verdictCautionDesc'),
      },
      CLEARED: {
        bg: 'border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-100',
        icon: <CheckCircle2 className="h-8 w-8 text-sky-600" />,
        title: t('lookup.verdictCleared'),
        desc: t('lookup.verdictClearedDesc'),
      },
      NO_RECORD: {
        bg: 'border-slate-300 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100',
        icon: <CheckCircle2 className="h-8 w-8 text-slate-500" />,
        title: t('lookup.verdictNoRecord'),
        desc: t('lookup.verdictNoRecordDesc'),
      },
    };
    const cfg = styles[v] || styles.NO_RECORD;

    return (
      <div className="space-y-6">
        <div className={`rounded-2xl border-2 p-6 shadow-sm ${cfg.bg}`}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="shrink-0 pt-0.5">{cfg.icon}</div>
              <div>
                <h2 className="text-lg font-extrabold">{cfg.title}</h2>
                <p className="mt-1 text-sm leading-relaxed opacity-90">{cfg.desc}</p>
              </div>
            </div>
            <div className="shrink-0 rounded-xl bg-white/80 px-4 py-2.5 text-center dark:bg-slate-950/60">
              <div className="text-[11px] font-semibold uppercase opacity-70">
                {t('lookup.riskScoreLabel')}
              </div>
              <div className="text-2xl font-black tabular-nums">{result.risk_score ?? 0}/100</div>
            </div>
          </div>

          <div className="mt-5 grid gap-3 border-t border-black/10 pt-4 text-xs sm:grid-cols-4 dark:border-white/10">
            <div>
              <span className="opacity-70">{t('lookup.detectedType')}</span>
              <div className="mt-0.5 font-bold">
                {t(`idTypes.${result.query?.detected_type || 'BANK_ACCOUNT'}`)}
              </div>
            </div>
            <div>
              <span className="opacity-70">{t('lookup.matchedValue')}</span>
              <div className="mt-0.5 break-all font-mono font-bold">{result.query?.matched_value}</div>
            </div>
            <div>
              <span className="opacity-70">{t('lookup.totalLoss')}</span>
              <div className="mt-0.5 font-bold">{formatMoney(result.summary?.total_loss_vnd || 0)}</div>
            </div>
            <div>
              <span className="opacity-70">{t('lookup.crossSources')}</span>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {(result.summary?.sources || []).length === 0 ? (
                  <span className="font-semibold">0</span>
                ) : (
                  (result.summary?.sources || []).map((sk: string) => (
                    <span key={sk} className="rounded bg-black/10 px-1.5 py-0.5 font-semibold dark:bg-white/15">
                      {getSourceDisplayName(sk, sources, language, t)}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Trusted GDV Verified Box */}
        {result.trusted_gdv && (
          <div className="rounded-2xl border border-emerald-300 bg-white p-6 shadow-sm dark:border-emerald-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    {result.trusted_gdv.gdv_code} • {t(`gdvTiers.${result.trusted_gdv.tier}`)}
                  </span>
                  <span
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                      result.trusted_gdv.origin_type === 'EXTERNAL_SOURCE'
                        ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                    }`}
                  >
                    {result.trusted_gdv.origin_type === 'EXTERNAL_SOURCE'
                      ? `${t('lookup.gdvExternalBadge')}: ${getSourceDisplayName(result.trusted_gdv.source_key, sources, language, t)}`
                      : t('lookup.gdvInternalBadge')}
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-extrabold">{result.trusted_gdv.display_name}</h3>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">{t('lookup.insuranceFund')}</div>
                <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                  {formatMoney(result.trusted_gdv.insurance_fund_vnd)}
                </div>
              </div>
            </div>
            <h4 className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">
              {t('lookup.gdvOfficialList')}
            </h4>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {(result.trusted_gdv.official_identifiers || []).map((oi: any, idx: number) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <span className="font-semibold text-slate-500">{t(`idTypes.${oi.id_type}`)}</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{oi.display_value}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              {t('lookup.gdvAntiFake')}
            </p>
          </div>
        )}

        {/* Linked Identifiers Graph */}
        {(result.linked_identifiers || []).length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <Network className="h-5 w-5 text-blue-600" />
              <h3 className="text-base font-bold">{t('lookup.linkedGraphTitle')}</h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('lookup.linkedGraphDesc')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {result.linked_identifiers.map((li: any) => (
                <div
                  key={li.id}
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    li.is_exact_match
                      ? 'border-red-400 bg-red-50 text-red-900 dark:border-red-700 dark:bg-red-950/50 dark:text-red-200'
                      : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <div className="text-[10px] font-semibold uppercase opacity-70">
                    {t(`idTypes.${li.id_type}`)}
                  </div>
                  <div className="font-mono font-bold">{li.value}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Related Approved Reports */}
        {(result.reports || []).length > 0 && (
          <div className="space-y-3">
            <h3 className="text-base font-bold">{t('lookup.relatedReportsTitle')}</h3>
            {result.reports.map((rep: any) => (
              <article
                key={rep.id}
                onClick={() => onNavigate(`/scam/${rep.slug}`)}
                className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-red-100 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
                      {t(`categories.${rep.category}`)}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {t('home.sourceCitationPrefix')} {getSourceDisplayName(rep.source_key, sources, language, t)}
                    </span>
                  </div>
                  <span className="text-slate-400">{rep.reported_at}</span>
                </div>
                <h4 className="mt-2 font-bold text-slate-900 dark:text-white">{rep.title}</h4>
                <p className="mt-1 text-xs text-slate-600 line-clamp-2 dark:text-slate-400">{rep.summary}</p>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-red-600 dark:text-red-400">
                    {formatMoney(rep.amount_vnd)}
                  </span>
                  {rep.source_url && (
                    <a
                      href={rep.source_url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      <span>{t('reports.viewOriginalSource')}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Prefix–Suffix Masked Hints from Verified Partner Sources (e.g. checkscam.com.vn) */}
        {(result.masked_hints || []).length > 0 && (
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-5 shadow-sm dark:border-amber-800 dark:bg-amber-950/30">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
              <h3 className="text-base font-extrabold">{t('lookup.maskedHintsTitle')}</h3>
            </div>
            <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{t('lookup.maskedHintsDesc')}</p>
            <div className="mt-3 space-y-2.5">
              {result.masked_hints.map((mh: any) => (
                <div
                  key={mh.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white p-3.5 text-xs dark:border-amber-800/60 dark:bg-slate-900"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-amber-100 px-2 py-0.5 font-mono font-bold text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                        {mh.masked_display}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {getSourceDisplayName(mh.source_key, sources, language, t)}
                      </span>
                      {mh.amount_vnd > 0 && (
                        <span className="font-bold text-red-600 dark:text-red-400">
                          {formatMoney(mh.amount_vnd)}
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-slate-900 dark:text-white">{mh.report_title}</div>
                  </div>
                  {mh.source_url && (
                    <a
                      href={mh.source_url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 font-bold text-white hover:bg-amber-700"
                    >
                      <span>{t('reports.viewOriginalSource')}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Next Actions */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/gui-to-cao')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-red-700"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{t('lookup.reportThisBtn')}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/chinh-sach')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Scale className="h-3.5 w-3.5" />
            <span>{t('lookup.disputeBtn')}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">{t('lookup.title')}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('lookup.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/tra-cuu/qr')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
        >
          <QrCode className="h-4 w-4" />
          <span>{t('home.scanQrBtn')}</span>
        </button>
      </div>

      <search className="mt-5">
        <form
          onSubmit={handleSubmit}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="sm:col-span-6">
            <label htmlFor="lookup-query" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t('home.searchLabel')}
            </label>
            <input
              id="lookup-query"
              name="q"
              type="search"
              required
              minLength={2}
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('home.searchPlaceholder')}
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-base dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="lookup-type" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t('submit.idTypeLabel')}
            </label>
            <select
              id="lookup-type"
              name="type"
              value={idType}
              onChange={(e) => setIdType(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">{t('idTypes.AUTO')}</option>
              {['BANK_ACCOUNT', 'PHONE', 'WEBSITE', 'FACEBOOK', 'ZALO', 'TELEGRAM', 'TIKTOK', 'CRYPTO', 'EMAIL', 'NAME_ALIAS'].map(
                (tp) => (
                  <option key={tp} value={tp}>
                    {t(`idTypes.${tp}`)}
                  </option>
                )
              )}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="lookup-bank" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t('home.bankFilterLabel')}
            </label>
            <select
              id="lookup-bank"
              name="bank"
              value={bankBin}
              onChange={(e) => setBankBin(e.target.value)}
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="">{t('home.bankAny')}</option>
              {banks.map((b) => (
                <option key={b.bin} value={b.bin}>
                  {b.shortName}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Search className="h-4 w-4" />
              <span>{t('common.search')}</span>
            </button>
          </div>
        </form>
      </search>

      {error && (
        <div role="alert" className="mt-5 rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="mt-6">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            {t('common.loading')}
          </div>
        ) : (
          renderVerdictCard()
        )}
      </div>
    </div>
  );
};
