import React, { useState } from 'react';
import {
  Search,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Database,
  Activity,
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  BookOpen,
  Send,
  Eye,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { getSourceDisplayName } from '../../utils/sourceLabel';

interface HomePageProps {
  onSearch: (query: string, bank?: string) => void;
  onNavigate: (path: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onSearch, onNavigate }) => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const [query, setQuery] = useState('');
  const [bankBin, setBankBin] = useState('');
  const [activeSourceTab, setActiveSourceTab] = useState('ALL');

  const stats = bootstrap?.stats || {
    total_identifiers: 0,
    total_reports: 0,
    total_gdv: 0,
    total_lookups: 0,
  };
  const banks = bootstrap?.banks || [];
  const sources = bootstrap?.sources || [];
  const topScammers = bootstrap?.top_scammers || [];
  const latestReports = bootstrap?.latest_reports || [];
  const featuredGdv = bootstrap?.featured_gdv || [];
  const warnings = bootstrap?.warnings || [];

  const filteredReports =
    activeSourceTab === 'ALL'
      ? latestReports
      : latestReports.filter((r) => r.source_key === activeSourceTab);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    onSearch(trimmed, bankBin || undefined);
  };

  const formatMoney = (v: number) =>
    v > 0 ? `${Number(v).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}` : '—';

  const activeSources = sources.filter((s: any) => !s.is_archived);
  const sourceTabs = [
    'ALL',
    ...(activeSources.length > 0
      ? activeSources.map((s: any) => s.source_key)
      : ['ADMIN_VN', 'ADMINVIETNAM_VN', 'CHECKSCAM_COM_VN', 'CHECKSCAM_VN', 'SCAMER_COMMUNITY']),
  ];

  return (
    <div>
      {/* Hero Section (Modeled after checkscam.vn) */}
      <section className="relative overflow-hidden border-b border-slate-200 bg-gradient-to-b from-blue-700 via-blue-800 to-slate-900 px-4 py-12 text-white dark:border-slate-800">
        <div className="mx-auto max-w-5xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-xs font-semibold text-blue-100 backdrop-blur">
            <ShieldCheck className="h-4 w-4 text-emerald-300" />
            <span>{t('home.heroBadge')}</span>
          </div>

          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-5xl">
            {t('home.heroTitle')}
          </h1>
          <p className="mx-auto mt-3 max-w-3xl text-sm leading-relaxed text-blue-100/90 sm:text-base">
            {t('home.heroSubtitle')}
          </p>

          {/* Semantic <search> Hero Form */}
          <search className="mx-auto mt-7 max-w-3xl">
            <form
              onSubmit={handleSubmit}
              className="rounded-2xl border border-white/20 bg-white p-2.5 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex-1 text-left">
                  <label htmlFor="hero-lookup-input" className="visually-hidden">
                    {t('home.searchLabel')}
                  </label>
                  <input
                    id="hero-lookup-input"
                    name="q"
                    type="search"
                    required
                    minLength={3}
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    enterKeyHint="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('home.searchPlaceholder')}
                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-base text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div className="sm:w-52 text-left">
                  <label htmlFor="hero-bank-select" className="visually-hidden">
                    {t('home.bankFilterLabel')}
                  </label>
                  <select
                    id="hero-bank-select"
                    name="bank"
                    value={bankBin}
                    onChange={(e) => setBankBin(e.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="">{t('home.bankAny')}</option>
                    {banks.map((b) => (
                      <option key={b.bin} value={b.bin}>
                        {b.shortName} ({b.code})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-bold text-white shadow-sm hover:bg-blue-700 transition-colors"
                >
                  <Search className="h-4 w-4" />
                  <span>{t('common.search')}</span>
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400">
                  <span className="font-semibold">{t('home.quickExamples')}</span>
                  {['0900000001', 'MB 190312345678', '@scam_sample', 'fake-shop.example.com'].map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => onSearch(ex)}
                      className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:bg-blue-100 hover:text-blue-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {ex}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/tra-cuu/qr')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1 font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>{t('home.scanQrBtn')}</span>
                </button>
              </div>
            </form>
          </search>

          {/* Live KPI Stats Strip */}
          <div className="mx-auto mt-8 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: t('home.statIdentifiers'), value: stats.total_identifiers, icon: <ShieldAlert className="h-4 w-4 text-red-300" /> },
              { label: t('home.statReports'), value: stats.total_reports, icon: <Database className="h-4 w-4 text-amber-300" /> },
              { label: t('home.statGdv'), value: stats.total_gdv, icon: <ShieldCheck className="h-4 w-4 text-emerald-300" /> },
              { label: t('home.statLookups'), value: stats.total_lookups, icon: <Activity className="h-4 w-4 text-sky-300" /> },
            ].map((s, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-white/15 bg-white/10 p-3.5 text-left backdrop-blur"
              >
                <div className="flex items-center gap-1.5 text-xs text-blue-100/80">
                  {s.icon}
                  <span className="truncate">{s.label}</span>
                </div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums">
                  {Number(s.value || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4 Sources Transparency Bar */}
      <section className="border-b border-slate-200 bg-white px-4 py-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('home.sourcesBarTitle')}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {activeSources.slice(0, 8).map((src) => (
              <span
                key={src.source_key}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    src.last_status === 'OK' || src.last_status === 'IDLE'
                      ? 'bg-emerald-500'
                      : src.last_status === 'WAF_BLOCKED' || src.sync_mode === 'IMPORT_ONLY'
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  }`}
                />
                <span>{getSourceDisplayName(src.source_key, sources, language, t)}</span>
                <span className="text-[11px] text-slate-400">({src.total_imported || 0})</span>
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-12 px-4 py-10">
        {/* Top Scammers & Latest Reports Grid */}
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left: Latest Scam Warnings Feed (7 cols) */}
          <section className="lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  {t('home.latestReportsTitle')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('home.latestReportsDesc')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/to-cao-lua-dao')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                <span>{t('home.viewAllReports')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Source filter pills */}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {sourceTabs.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveSourceTab(key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    activeSourceTab === key
                      ? 'bg-blue-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {key === 'ALL' ? t('common.all') : getSourceDisplayName(key, sources, language, t)}
                </button>
              ))}
            </div>

            <div className="mt-4 space-y-3">
              {filteredReports.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                  {t('common.noData')}
                </div>
              ) : (
                filteredReports.map((rep) => (
                  <article
                    key={rep.id}
                    onClick={() => onNavigate(`/scam/${rep.slug}`)}
                    className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-red-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900 dark:hover:border-red-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-red-50 px-2 py-0.5 font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                          {t(`categories.${rep.category}`)}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {getSourceDisplayName(rep.source_key, sources, language, t)}
                        </span>
                      </div>
                      <span className="flex items-center gap-1 text-slate-400">
                        <Eye className="h-3.5 w-3.5" />
                        {rep.view_count || 0}
                      </span>
                    </div>
                    <h3 className="mt-2 font-bold text-slate-900 line-clamp-2 dark:text-white">
                      {rep.title}
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(rep.identifiers || []).slice(0, 3).map((idf: any, idx: number) => (
                        <span
                          key={idf.id || idx}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200/80 bg-red-50/60 px-2 py-0.5 font-mono text-xs font-semibold text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
                        >
                          <span>{idf.value}</span>
                        </span>
                      ))}
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{rep.accused_name || '—'}</span>
                      <span className="font-semibold text-red-600 dark:text-red-400">
                        {formatMoney(rep.amount_vnd)}
                      </span>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>

          {/* Right: Top Most-Reported Identifiers (5 cols) */}
          <section className="lg:col-span-5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {t('home.topScammersTitle')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('home.topScammersDesc')}
            </p>

            <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {topScammers.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">{t('common.noData')}</div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topScammers.map((item, idx) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                            idx < 3
                              ? 'bg-red-600 text-white'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-mono text-sm font-bold text-slate-900 dark:text-white" title={item.value}>
                            {item.value}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>{t(`idTypes.${item.id_type}`)}</span>
                            <span>•</span>
                            <span>{t('common.sourcesCount', { count: item.source_count })}</span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="inline-flex rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700 dark:bg-red-950 dark:text-red-300">
                          {t('common.reportsCount', { count: item.report_count })}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Submit Scam CTA Card */}
            <div className="mt-6 rounded-2xl border border-red-200 bg-gradient-to-br from-red-50 to-amber-50 p-5 dark:border-red-900/50 dark:from-red-950/40 dark:to-slate-900">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-red-600" />
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white">{t('home.ctaReportTitle')}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {t('home.ctaReportDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('/gui-to-cao')}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{t('home.ctaReportBtn')}</span>
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* 3 Safe Steps Section */}
        <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-center text-xl font-bold">{t('home.stepsTitle')}</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {[
              { title: t('home.step1Title'), desc: t('home.step1Desc'), icon: <Search className="h-5 w-5 text-blue-600" /> },
              { title: t('home.step2Title'), desc: t('home.step2Desc'), icon: <ShieldAlert className="h-5 w-5 text-red-600" /> },
              { title: t('home.step3Title'), desc: t('home.step3Desc'), icon: <CheckCircle2 className="h-5 w-5 text-emerald-600" /> },
            ].map((st, i) => (
              <div key={i} className="rounded-2xl border border-slate-100 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white shadow-sm dark:bg-slate-900">
                  {st.icon}
                </div>
                <h3 className="mt-3 font-bold text-slate-900 dark:text-white">{st.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{st.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Featured GDV / Insurance Fund */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t('home.featuredGdvTitle')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('home.featuredGdvDesc')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/quy-bao-hiem')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
            >
              <span>{t('home.viewAllGdv')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featuredGdv.length === 0 ? (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                {t('common.noData')}
              </div>
            ) : (
              featuredGdv.map((g) => (
                <div
                  key={g.id}
                  onClick={() => onNavigate(`/gdv/${g.slug}`)}
                  className="cursor-pointer rounded-2xl border border-emerald-200/80 bg-white p-4 shadow-sm transition hover:border-emerald-400 hover:shadow-md dark:border-emerald-900/50 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      {g.gdv_code}
                    </span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      {t(`gdvTiers.${g.tier}`)}
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-base font-bold text-slate-900 dark:text-white">{g.display_name}</h3>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {t(`gdvCategories.${g.service_category}`)}
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                    <span className="text-slate-500">{t('gdv.fundLabel')}</span>
                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                      {formatMoney(g.insurance_fund_vnd)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Latest Anti-Scam Warnings & Guides */}
        <section>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t('home.warningsTitle')}</h2>
            <button
              type="button"
              onClick={() => onNavigate('/canh-bao')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              <span>{t('home.viewAllWarnings')}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {warnings.slice(0, 3).map((w) => (
              <article
                key={w.id}
                onClick={() => onNavigate('/canh-bao')}
                className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2 text-xs">
                  <BookOpen className="h-3.5 w-3.5 text-blue-600" />
                  <span className="font-semibold text-blue-700 dark:text-blue-400">
                    {t(`warnings.cat${w.category}`)}
                  </span>
                </div>
                <h3 className="mt-2 font-bold text-slate-900 line-clamp-2 dark:text-white">
                  {language === 'en' ? w.title_en : w.title_vi}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 line-clamp-3 dark:text-slate-400">
                  {language === 'en' ? w.summary_en : w.summary_vi}
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
