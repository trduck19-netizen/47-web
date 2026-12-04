import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, Search, ArrowLeft, Copy, ExternalLink } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';

interface TrustedAdminsPageProps {
  detailSlug?: string;
  onNavigate: (path: string) => void;
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}

export const TrustedAdminsPage: React.FC<TrustedAdminsPageProps> = ({
  detailSlug,
  onNavigate,
  onToast,
}) => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const sources = bootstrap?.sources || [];
  const [category, setCategory] = useState('');
  const [originFilter, setOriginFilter] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    if (detailSlug) {
      apiFetch(`/api/gdv/${encodeURIComponent(detailSlug)}`)
        .then((res) => {
          if (active && res?.ok) setDetail(res.gdv);
        })
        .catch(() => {
          if (active) setDetail(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      const qs = new URLSearchParams();
      if (category) qs.set('category', category);
      if (originFilter) qs.set('origin', originFilter);
      if (search.trim()) qs.set('q', search.trim());
      apiFetch(`/api/gdv?${qs.toString()}`)
        .then((res) => {
          if (active && res?.ok) setItems(res.items || []);
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [detailSlug, category, originFilter, search]);

  const formatMoney = (v: number) =>
    `${Number(v || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}`;

  if (detailSlug) {
    if (loading) {
      return <div className="mx-auto max-w-4xl px-4 py-12 text-center text-sm text-slate-500">{t('common.loading')}</div>;
    }
    if (!detail) {
      return (
        <div className="mx-auto max-w-4xl px-4 py-12 text-center">
          <p className="text-sm text-slate-500">{t('common.noData')}</p>
          <button
            type="button"
            onClick={() => onNavigate('/quy-bao-hiem')}
            className="mt-4 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
          >
            {t('common.back')}
          </button>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <button
          type="button"
          onClick={() => onNavigate('/quy-bao-hiem')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-emerald-600 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{t('common.back')}</span>
        </button>

        <div className="mt-4 rounded-3xl border-2 border-emerald-300 bg-white p-6 shadow-sm sm:p-8 dark:border-emerald-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  <ShieldCheck className="h-4 w-4" />
                  {detail.gdv_code}
                </span>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  {t(`gdvTiers.${detail.tier}`)}
                </span>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {t(`gdvCategories.${detail.service_category}`)}
                </span>
              </div>
              <h1 className="mt-3 text-2xl font-extrabold">{detail.display_name}</h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                {language === 'en' ? detail.bio_en || detail.bio_vi : detail.bio_vi || detail.bio_en}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-right dark:border-emerald-800 dark:bg-emerald-950/60">
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">{t('gdv.fundLabel')}</div>
              <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">
                {formatMoney(detail.insurance_fund_vnd)}
              </div>
            </div>
          </div>

          <h2 className="mt-6 text-sm font-bold uppercase tracking-wider text-slate-500">
            {t('gdv.officialContacts')}
          </h2>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {(detail.official_identifiers || []).map((oi: any, i: number) => (
              <div
                key={i}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-500">{t(`idTypes.${oi.id_type}`)}</div>
                  <div className="truncate font-mono text-sm font-bold">{oi.display_value}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(oi.display_value);
                    onToast(t('common.copied'), oi.display_value, 'info');
                  }}
                  aria-label={t('common.copy')}
                  className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{t('gdv.warningBanner')}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-extrabold">{t('gdv.title')}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('gdv.subtitle')}</p>

      <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>{t('gdv.warningBanner')}</span>
      </div>

      {/* Origin Separation Tabs (Internal Fund vs External Source GDVs) */}
      <div className="mt-5 flex flex-wrap gap-2">
        {[
          { key: '', label: t('gdv.originAll') },
          { key: 'INTERNAL_FUND', label: t('gdv.originInternal') },
          { key: 'EXTERNAL_SOURCE', label: t('gdv.originExternal') },
        ].map((og) => (
          <button
            key={og.key || 'ALL'}
            type="button"
            onClick={() => setOriginFilter(og.key)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-bold ${
              originFilter === og.key
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            {og.label}
          </button>
        ))}
      </div>

      {/* Category Pills + Search */}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {['', 'GAME_ACCOUNT', 'SOCIAL_MEDIA', 'CRYPTO_MMO', 'DIGITAL_SERVICES', 'MULTI_SERVICE'].map((cat) => (
            <button
              key={cat || 'ALL'}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                category === cat
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {cat ? t(`gdvCategories.${cat}`) : t('common.all')}
            </button>
          ))}
        </div>

        <search className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <label htmlFor="gdv-search" className="visually-hidden">
            {t('gdv.searchPlaceholder')}
          </label>
          <input
            id="gdv-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('gdv.searchPlaceholder')}
            className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900"
          />
        </search>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            {t('common.loading')}
          </div>
        ) : items.length === 0 ? (
          <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            {t('common.noData')}
          </div>
        ) : (
          items.map((g) => (
            <article
              key={g.id}
              onClick={() => onNavigate(`/gdv/${g.slug}`)}
              className="cursor-pointer rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm transition hover:border-emerald-400 hover:shadow-md dark:border-emerald-900/60 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                  {g.gdv_code}
                </span>
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                  {t(`gdvTiers.${g.tier}`)}
                </span>
              </div>
              {g.origin_type === 'EXTERNAL_SOURCE' && (
                <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                  <span>{t('gdv.externalSourceBadge')}: {getSourceDisplayName(g.source_key, sources, language, t)}</span>
                  {g.source_url && <ExternalLink className="h-3 w-3" />}
                </div>
              )}
              <h2 className="mt-2.5 text-base font-extrabold">{g.display_name}</h2>
              <div className="mt-0.5 text-xs text-slate-500">{t(`gdvCategories.${g.service_category}`)}</div>
              <div className="mt-3 space-y-1">
                {(g.official_identifiers || []).slice(0, 2).map((oi: any, idx: number) => (
                  <div key={idx} className="truncate font-mono text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-sans font-semibold text-slate-400">{t(`idTypes.${oi.id_type}`)}: </span>
                    {oi.display_value}
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                  {formatMoney(g.insurance_fund_vnd)}
                </span>
                <span className="font-semibold text-blue-600 dark:text-blue-400">{t('gdv.viewProfile')} →</span>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
};
