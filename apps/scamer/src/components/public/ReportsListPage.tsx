import React, { useEffect, useState } from 'react';
import { Eye, Filter, ExternalLink } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';

interface ReportsListPageProps {
  onNavigate: (path: string) => void;
}

export const ReportsListPage: React.FC<ReportsListPageProps> = ({ onNavigate }) => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const sources = bootstrap?.sources || [];
  const [source, setSource] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<'latest' | 'views' | 'amount'>('latest');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: any[]; total: number; pii_mode: string }>({
    items: [],
    total: 0,
    pii_mode: 'MASKED_LIST_EXACT_MATCH',
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = new URLSearchParams({ page: String(page), limit: '15', sort });
    if (source) qs.set('source', source);
    if (category) qs.set('category', category);
    apiFetch(`/api/reports?${qs.toString()}`)
      .then((res) => {
        if (active && res?.ok) {
          setData({ items: res.items || [], total: res.total || 0, pii_mode: res.pii_mode });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [source, category, sort, page]);

  const totalPages = Math.max(1, Math.ceil(data.total / 15));
  const formatMoney = (v: number) =>
    v > 0 ? `${Number(v).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}` : '—';

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold">{t('reports.title')}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{t('reports.subtitle')}</p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
          {data.pii_mode === 'FULL_PUBLIC' ? t('common.fullPiiBadge') : t('common.maskedBadge')}
        </span>
      </div>

      {/* Filters */}
      <div className="mt-5 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label htmlFor="rep-filter-source" className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Filter className="h-3.5 w-3.5" />
            <span>{t('reports.filterSource')}</span>
          </label>
          <select
            id="rep-filter-source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setPage(1);
            }}
            className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{t('common.all')}</option>
            {(sources.length > 0
              ? sources.filter((s: any) => !s.is_archived).map((s: any) => s.source_key)
              : ['ADMIN_VN', 'ADMINVIETNAM_VN', 'CHECKSCAM_COM_VN', 'CHECKSCAM_VN', 'SCAMER_COMMUNITY', 'OFFICIAL_IMPORT']
            ).map((s: string) => (
              <option key={s} value={s}>
                {getSourceDisplayName(s, sources, language, t)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-filter-cat" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t('reports.filterCategory')}
          </label>
          <select
            id="rep-filter-cat"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{t('common.all')}</option>
            {['BANK_SCAM', 'FAKE_WEBSITE', 'ACCOUNT_BACK', 'INVESTMENT_JOB', 'FAKE_ADMIN', 'OTHER'].map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rep-filter-sort" className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            {t('reports.sortBy')}
          </label>
          <select
            id="rep-filter-sort"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as any);
              setPage(1);
            }}
            className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="latest">{t('reports.sortLatest')}</option>
            <option value="views">{t('reports.sortViews')}</option>
            <option value="amount">{t('reports.sortAmount')}</option>
          </select>
        </div>
      </div>

      {/* Results List */}
      <div className="mt-5 space-y-3">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            {t('common.loading')}
          </div>
        ) : data.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            {t('common.noData')}
          </div>
        ) : (
          data.items.map((rep) => (
            <article
              key={rep.id}
              onClick={() => onNavigate(`/scam/${rep.slug}`)}
              className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-red-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-red-100 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-950 dark:text-red-300">
                    {t(`categories.${rep.category}`)}
                  </span>
                  <span className="rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                    {t('home.sourceCitationPrefix')} {getSourceDisplayName(rep.source_key, sources, language, t)}
                  </span>
                  {rep.source_url && (
                    <a
                      href={rep.source_url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5 font-semibold text-blue-600 hover:bg-blue-50 dark:border-blue-800 dark:bg-slate-950 dark:text-blue-400"
                    >
                      <span>{t('home.openSourceLink')}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <span className="font-mono text-slate-400">{rep.tracking_code}</span>
                </div>
                <div className="flex items-center gap-3 text-slate-400">
                  <span className="flex items-center gap-1">
                    <Eye className="h-3.5 w-3.5" /> {rep.view_count}
                  </span>
                  <span>{rep.reported_at}</span>
                </div>
              </div>

              <h2 className="mt-2.5 text-base font-bold text-slate-900 dark:text-white">{rep.title}</h2>
              <p className="mt-1 text-sm text-slate-600 line-clamp-2 dark:text-slate-400">{rep.summary}</p>

              <div className="mt-3 flex flex-wrap gap-2">
                {(rep.identifiers || []).map((idf: any, idx: number) => (
                  <span
                    key={idf.id || idx}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/70 px-2.5 py-1 text-xs dark:border-red-900/60 dark:bg-red-950/40"
                  >
                    <span className="font-semibold text-slate-500 dark:text-slate-400">
                      {t(`idTypes.${idf.id_type}`)}:
                    </span>
                    <span className="font-mono font-bold text-red-800 dark:text-red-200">{idf.value}</span>
                  </span>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div>
                  <span className="text-slate-500">{t('reports.accusedLabel')}: </span>
                  <span className="font-semibold">{rep.accused_name || '—'}</span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-bold text-red-600 dark:text-red-400">
                    {t('reports.lossLabel')}: {formatMoney(rep.amount_vnd)}
                  </span>
                  {rep.source_url && (
                    <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </span>
                  )}
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
          >
            {t('common.prev')}
          </button>
          <span className="text-xs font-semibold">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
          >
            {t('common.next')}
          </button>
        </div>
      )}
    </div>
  );
};
