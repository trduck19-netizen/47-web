import React, { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, ClipboardCheck, Database, Scale, ShieldCheck, Activity } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';
import type { ScamerAdminTab } from '../ScamerAdminApp';

export const DashboardModule: React.FC<{ onSelectTab: (tab: ScamerAdminTab) => void }> = ({ onSelectTab }) => {
  const { t, language } = useLanguage();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    apiFetch('/api/admin/dashboard', { adminAuth: true })
      .then((res) => {
        if (res?.ok) setData(res);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 dark:bg-slate-900">{t('common.loading')}</div>;
  }

  const kpi = data?.kpi || {};
  const sources = data?.sources || [];
  const runs = data?.recent_runs || [];
  const fmt = (n: number) => Number(n || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN');

  const cards: Array<{ label: string; value: number; tab: ScamerAdminTab; tone: string; icon: React.ReactNode }> = [
    { label: t('admin.dashboard.pendingReports'), value: kpi.pending_reports, tab: 'moderation', tone: 'text-amber-600', icon: <ClipboardCheck className="h-4 w-4 text-amber-600" /> },
    { label: t('admin.dashboard.approvedReports'), value: kpi.approved_reports, tab: 'reports', tone: 'text-red-600', icon: <ShieldAlert className="h-4 w-4 text-red-600" /> },
    { label: t('admin.dashboard.uniqueIdentifiers'), value: kpi.total_identifiers, tab: 'identifiers', tone: 'text-blue-600', icon: <Database className="h-4 w-4 text-blue-600" /> },
    { label: t('admin.dashboard.openDisputes'), value: kpi.open_disputes, tab: 'disputes', tone: 'text-purple-600', icon: <Scale className="h-4 w-4 text-purple-600" /> },
    { label: t('admin.dashboard.activeGdv'), value: kpi.active_gdv, tab: 'gdv', tone: 'text-emerald-600', icon: <ShieldCheck className="h-4 w-4 text-emerald-600" /> },
    { label: t('admin.dashboard.totalLookups'), value: kpi.total_lookups, tab: 'dashboard', tone: 'text-sky-600', icon: <Activity className="h-4 w-4 text-sky-600" /> },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {cards.map((c, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onSelectTab(c.tab)}
            className="rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-sm hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-500">
              <span className="truncate">{c.label}</span>
              {c.icon}
            </div>
            <div className={`mt-1.5 text-2xl font-black tabular-nums ${c.tone}`}>{fmt(c.value)}</div>
          </button>
        ))}
      </div>

      {/* Sources Health Table — Rule 9 table-fixed w-full (total 100%) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">{t('admin.dashboard.sourceBreakdown')}</h2>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
        <div tabIndex={0} role="region" aria-label={t('admin.dashboard.sourceBreakdown')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[26%] px-3 py-2">{t('admin.dashboard.colSource')}</th>
                <th scope="col" className="w-[18%] px-3 py-2">{t('admin.dashboard.colMode')}</th>
                <th scope="col" className="w-[18%] px-3 py-2">{t('admin.dashboard.colStatus')}</th>
                <th scope="col" className="w-[14%] px-3 py-2">{t('admin.dashboard.colImported')}</th>
                <th scope="col" className="w-[24%] px-3 py-2">{t('admin.dashboard.colLastRun')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sources.map((s: any) => {
                const sLabel = getSourceDisplayName(s.source_key, sources, language, t);
                return (
                <tr key={s.source_key}>
                  <td className="truncate px-3 py-2.5 font-bold" title={sLabel}>
                    {sLabel}
                  </td>
                  <td className="truncate px-3 py-2.5 font-mono text-[11px]">{s.adapter_type || s.sync_mode}</td>
                  <td className="truncate px-3 py-2.5">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        s.last_status === 'OK' || s.last_status === 'IDLE'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : s.last_status === 'WAF_BLOCKED' || s.last_status === 'RATE_LIMITED'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                      }`}
                    >
                      {s.last_status}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-bold tabular-nums">{fmt(s.total_imported)}</td>
                    <td className="truncate px-3 py-2 text-slate-500" title={s.last_run_at || ''}>
                      {s.last_run_at || '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Runs Log */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="mb-3 text-sm font-bold">{t('admin.dashboard.recentRuns')}</h2>
        <div tabIndex={0} role="region" aria-label={t('admin.dashboard.recentRuns')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[22%] px-3 py-2">{t('admin.dashboard.colSource')}</th>
                <th scope="col" className="w-[18%] px-3 py-2">{t('admin.dashboard.colMode')}</th>
                <th scope="col" className="w-[16%] px-3 py-2">{t('admin.dashboard.colStatus')}</th>
                <th scope="col" className="w-[20%] px-3 py-2">+New / Dedup / Skip</th>
                <th scope="col" className="w-[24%] px-3 py-2">{t('admin.dashboard.colLastRun')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                runs.map((r: any) => (
                  <tr key={r.id}>
                    <td className="truncate px-3 py-2 font-semibold">{r.source_key}</td>
                    <td className="truncate px-3 py-2 font-mono text-[11px]">{r.trigger_type}</td>
                    <td className="truncate px-3 py-2 font-bold">{r.status}</td>
                    <td className="truncate px-3 py-2 font-mono text-[11px]">
                      +{r.inserted_count} / ~{r.dedup_merged_count} / -{r.skipped_count}
                    </td>
                    <td className="truncate px-3 py-2 text-slate-500">{r.started_at}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
