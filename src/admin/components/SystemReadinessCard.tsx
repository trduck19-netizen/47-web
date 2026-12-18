import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, RefreshCw, CheckCircle2, AlertTriangle, XCircle, ChevronDown } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

type ReadinessItemStatus = 'ok' | 'missing' | 'weak' | 'optional_missing' | 'misconfigured' | 'off';
type ReadinessGroupStatus = 'ok' | 'warn' | 'error';

interface ReadinessItemResult {
  id: string;
  keys: string[];
  kind: 'secret' | 'value' | 'flag' | 'binding';
  required: boolean;
  configured: boolean;
  strong: boolean | null;
  status: ReadinessItemStatus;
}

interface ReadinessGroupResult {
  id: string;
  status: ReadinessGroupStatus;
  items: ReadinessItemResult[];
}

interface SystemReadinessReport {
  overall: ReadinessGroupStatus;
  generated_at: string;
  summary: { ok: number; warn: number; error: number };
  groups: ReadinessGroupResult[];
}

interface SystemReadinessCardProps {
  getHeaders: () => Record<string, string>;
}

const OVERALL_BADGE_CLASS: Record<ReadinessGroupStatus, string> = {
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  warn: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  error: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
};

const ITEM_BADGE_CLASS: Record<ReadinessItemStatus, string> = {
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  missing: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  misconfigured: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  weak: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  optional_missing: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  off: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

const GROUP_LABEL_KEY: Record<string, string> = {
  core_security: 'sysReadiness.grp_core_security',
  turnstile: 'sysReadiness.grp_turnstile',
  payments_webhooks: 'sysReadiness.grp_payments_webhooks',
  ai: 'sysReadiness.grp_ai',
  bots: 'sysReadiness.grp_bots',
  email: 'sysReadiness.grp_email',
  shipping: 'sysReadiness.grp_shipping',
  workers_bindings: 'sysReadiness.grp_workers_bindings',
  push_backup_receipts: 'sysReadiness.grp_push_backup_receipts',
};

const STATUS_LABEL_KEY: Record<ReadinessItemStatus, string> = {
  ok: 'sysReadiness.status_ok',
  missing: 'sysReadiness.status_missing',
  weak: 'sysReadiness.status_weak',
  optional_missing: 'sysReadiness.status_optional',
  misconfigured: 'sysReadiness.status_misconfigured',
  off: 'sysReadiness.status_off',
};

const OVERALL_LABEL_KEY: Record<ReadinessGroupStatus, string> = {
  ok: 'sysReadiness.overall_ok',
  warn: 'sysReadiness.overall_warn',
  error: 'sysReadiness.overall_error',
};

export const SystemReadinessCard: React.FC<SystemReadinessCardProps> = ({ getHeaders }) => {
  const { t } = useLanguage();
  const [report, setReport] = useState<SystemReadinessReport | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [forbidden, setForbidden] = useState<boolean>(false);
  const [loadFailed, setLoadFailed] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const handleRefresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);

    fetch('/api/admin/system/readiness', {
      headers: getHeaders(),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401 || res.status === 403) {
          setForbidden(true);
          return;
        }
        if (!res.ok) {
          setLoadFailed(true);
          return;
        }
        const data: any = await res.json();
        if (!active) return;
        if (data?.success && data.readiness) {
          setReport(data.readiness as SystemReadinessReport);
        } else {
          setLoadFailed(true);
        }
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [getHeaders, refreshTick]);

  if (forbidden) {
    return null;
  }

  return (
    <section
      data-testid="system-readiness-card"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm text-slate-900 dark:text-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold truncate">{t('sysReadiness.title')}</h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{t('sysReadiness.subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {report && (
            <span
              data-testid="system-readiness-overall"
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${OVERALL_BADGE_CLASS[report.overall]}`}
            >
              {report.overall === 'ok' && <CheckCircle2 className="w-3.5 h-3.5" />}
              {report.overall === 'warn' && <AlertTriangle className="w-3.5 h-3.5" />}
              {report.overall === 'error' && <XCircle className="w-3.5 h-3.5" />}
              {t(OVERALL_LABEL_KEY[report.overall])}
            </span>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('sysReadiness.refresh')}</span>
          </button>
        </div>
      </div>

      {loading && !report ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('sysReadiness.loading')}</p>
      ) : loadFailed || !report ? (
        <p className="text-xs text-rose-700 dark:text-rose-300">{t('sysReadiness.unavailable')}</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
              {t('sysReadiness.summaryOk', { count: report.summary.ok })}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
              {t('sysReadiness.summaryWarn', { count: report.summary.warn })}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold">
              {t('sysReadiness.summaryError', { count: report.summary.error })}
            </span>
            <span className="text-slate-500 dark:text-slate-400 ml-auto">{t('sysReadiness.booleansOnlyNote')}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {report.groups.map((grp) => (
              <details
                key={grp.id}
                open={grp.status !== 'ok'}
                className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden"
              >
                <summary className="flex items-center justify-between gap-2 px-3 py-2 cursor-pointer list-none select-none">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        grp.status === 'ok'
                          ? 'bg-emerald-500'
                          : grp.status === 'warn'
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-xs font-bold truncate">{t(GROUP_LABEL_KEY[grp.id] || grp.id)}</span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <div className="px-3 pb-2.5 pt-1 border-t border-slate-200/70 dark:border-slate-800/80 space-y-1.5">
                  {grp.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <code
                        className="font-mono text-slate-700 dark:text-slate-300 truncate"
                        title={item.keys.join(' / ')}
                      >
                        {item.id}
                      </code>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${ITEM_BADGE_CLASS[item.status]}`}
                      >
                        {t(STATUS_LABEL_KEY[item.status])}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default SystemReadinessCard;
