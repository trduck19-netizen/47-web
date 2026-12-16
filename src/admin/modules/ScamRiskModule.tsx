import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  History,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Clock,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';

interface ScamRiskModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

type RiskTier = 'SAFE' | 'CAUTION' | 'HIGH' | 'BLOCKED';
type SubTab = 'overview' | 'csv' | 'lookup' | 'config' | 'logs';

interface ScamRiskConfigState {
  enabled: boolean;
  schema_formula_version?: number;
  caution_threshold: number;
  high_threshold: number;
  community_tier_1_2_weight: number;
  community_tier_3_plus_weight: number;
  community_multi_source_bonus: number;
  internal_ban_link_enabled: boolean;
  internal_dispute_weight: number;
  internal_min_dispute_trigger: number;
  decay_half_months: number;
  decay_zero_months: number;
  updated_at?: string | null;
  updated_by?: string | null;
}

const DEFAULT_CONFIG: ScamRiskConfigState = {
  enabled: true,
  schema_formula_version: 2,
  caution_threshold: 30,
  high_threshold: 70,
  community_tier_1_2_weight: 20,
  community_tier_3_plus_weight: 40,
  community_multi_source_bonus: 20,
  internal_ban_link_enabled: true,
  internal_dispute_weight: 15,
  internal_min_dispute_trigger: 2,
  decay_half_months: 12,
  decay_zero_months: 24,
};

const TIER_STYLES: Record<RiskTier, string> = {
  SAFE: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  CAUTION: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  HIGH: 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30',
  BLOCKED: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
};

const QUEUE_STATUS_STYLES: Record<string, string> = {
  PENDING: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  APPEALED: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  CLEARED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  CONFIRMED: 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border-orange-500/30',
  BLOCKED: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
};

const SYNTHETIC_SAMPLE_CSV = [
  'id_type,raw_value,bank_name,source,report_count,last_reported_at',
  `BANK_ACCOUNT,999000001,VCB,COMMUNITY_CSV,2,${new Date().toISOString()}`,
  `BANK_ACCOUNT,999000002,Techcombank,COMMUNITY_SOURCE_A,1,${new Date().toISOString()}`,
  `BANK_ACCOUNT,999000002,Techcombank,COMMUNITY_SOURCE_B,2,${new Date().toISOString()}`,
  `BANK_ACCOUNT,999000003,,COMMUNITY_CSV,1,${new Date().toISOString()}`,
].join('\n');

function getAdminHeaders(): Record<string, string> {
  const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (syncKey) {
    headers['X-Sync-Key'] = syncKey;
    headers['x-admin-sync-key'] = syncKey;
  }
  return headers;
}

function readPepperFingerprint(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{8}$/.test(value) ? value : null;
}

function formatDateCompact(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function safeParseJson<T = any>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const ScamRiskModule: React.FC<ScamRiskModuleProps> = ({ onShowToast }) => {
  const { t } = useLanguage();
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [pepperConfigured, setPepperConfigured] = useState<boolean | null>(null);
  const [pepperDiagnostics, setPepperDiagnostics] = useState<{
    scam: string | null;
    auth: string | null;
  } | null>(null);
  const [bankAliasesCount, setBankAliasesCount] = useState<number>(0);
  const [config, setConfig] = useState<ScamRiskConfigState>(DEFAULT_CONFIG);
  const [stats, setStats] = useState({
    total_active_shops: 0,
    assessed_shops: 0,
    unassessed_shops: 0,
    open_queue_count: 0,
    reports_count: 0,
    tier_breakdown: { SAFE: 0, CAUTION: 0, HIGH: 0, BLOCKED: 0 } as Record<RiskTier, number>,
  });

  const [queueFilter, setQueueFilter] = useState<string>('ALL');
  const [queueItems, setQueueItems] = useState<any[]>([]);
  const [assessments, setAssessments] = useState<any[]>([]);
  const [reviewNote, setReviewNote] = useState<string>('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const [backfillLimit, setBackfillLimit] = useState<number>(50);
  const [backfilling, setBackfilling] = useState<boolean>(false);
  const [backfillSummary, setBackfillSummary] = useState<any>(null);

  const [queueBound, setQueueBound] = useState<boolean>(false);
  const [syncStates, setSyncStates] = useState<any[]>([]);
  const [dispatchingQueue, setDispatchingQueue] = useState<boolean>(false);

  const [csvText, setCsvText] = useState<string>('');
  const [fullSnapshotSync, setFullSnapshotSync] = useState<boolean>(false);
  const [importingCsv, setImportingCsv] = useState<boolean>(false);
  const [csvResult, setCsvResult] = useState<any>(null);

  const [lookupType, setLookupType] = useState<string>('BANK_ACCOUNT');
  const [lookupBank, setLookupBank] = useState<string>('VCB');
  const [lookupValue, setLookupValue] = useState<string>('');
  const [lookingUp, setLookingUp] = useState<boolean>(false);
  const [lookupResult, setLookupResult] = useState<any>(null);
  const [expiringReport, setExpiringReport] = useState<any>(null);
  const [expireReason, setExpireReason] = useState<string>('');
  const [submittingExpire, setSubmittingExpire] = useState<boolean>(false);

  useModalEscape(Boolean(expiringReport), () => {
    if (!submittingExpire) {
      setExpiringReport(null);
      setExpireReason('');
    }
  });

  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [logEventFilter, setLogEventFilter] = useState<string>('ALL');
  const [pendingRecomputeJobs, setPendingRecomputeJobs] = useState<any[]>([]);
  const [resumingJobId, setResumingJobId] = useState<string | null>(null);

  const notify = useCallback(
    (title: string, message?: string, type: 'success' | 'error' | 'info' = 'info') => {
      if (onShowToast) onShowToast(title, message, type);
    },
    [onShowToast]
  );

  const loadAllData = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const headers = getAdminHeaders();
        const [cfgRes, queueRes, logsRes, syncQRes, expJobsRes] = await Promise.all([
          fetch('/api/admin/scam-risk/config', { headers, cache: 'no-store' }),
          fetch(`/api/admin/scam-risk/queue?status=${encodeURIComponent(queueFilter)}&limit=100`, { headers }),
          fetch(`/api/admin/scam-risk/logs?event_type=${encodeURIComponent(logEventFilter)}&limit=100`, { headers }),
          fetch('/api/admin/scam-risk/sync-queue', { headers }),
          fetch('/api/admin/scam-risk/expire-identifier?status=PENDING,RUNNING,PARTIAL_FAILED,FAILED&limit=20', { headers }),
        ]);
        const [cfgJson, queueJson, logsJson, syncQJson, expJobsJson] = await Promise.all([
          cfgRes.json().catch(() => ({})),
          queueRes.json().catch(() => ({})),
          logsRes.json().catch(() => ({})),
          syncQRes.json().catch(() => ({})),
          expJobsRes.json().catch(() => ({})),
        ]);

        if (cfgRes.ok && cfgJson?.success) {
          setPepperConfigured(Boolean(cfgJson.pepper_salt_configured));
          setPepperDiagnostics({
            scam: readPepperFingerprint(cfgJson.pepper_fingerprint),
            auth: readPepperFingerprint(cfgJson.auth_pepper_fingerprint),
          });
          setBankAliasesCount(Number(cfgJson.bank_aliases_count || 0));
          if (cfgJson.config) setConfig({ ...DEFAULT_CONFIG, ...cfgJson.config });
          if (cfgJson.stats) {
            setStats({
              total_active_shops: Number(cfgJson.stats.total_active_shops || 0),
              assessed_shops: Number(cfgJson.stats.assessed_shops || 0),
              unassessed_shops: Number(
                cfgJson.stats.unassessed_shops !== undefined
                  ? cfgJson.stats.unassessed_shops
                  : Math.max(0, Number(cfgJson.stats.total_active_shops || 0) - Number(cfgJson.stats.assessed_shops || 0))
              ),
              open_queue_count: Number(cfgJson.stats.open_queue_count || 0),
              reports_count: Number(cfgJson.stats.reports_count || 0),
              tier_breakdown: cfgJson.stats.tier_breakdown || { SAFE: 0, CAUTION: 0, HIGH: 0, BLOCKED: 0 },
            });
          }
        } else {
          setPepperConfigured(false);
          setPepperDiagnostics(null);
          if (cfgJson?.error) notify('Error', String(cfgJson.error), 'error');
        }

        if (queueJson?.success) {
          setQueueItems(Array.isArray(queueJson.items) ? queueJson.items : []);
          setAssessments(Array.isArray(queueJson.assessments) ? queueJson.assessments : []);
        }
        if (logsJson?.success) {
          setLogs(Array.isArray(logsJson.logs) ? logsJson.logs : []);
        }
        if (syncQJson?.success) {
          setQueueBound(Boolean(syncQJson.queue_bound));
          setSyncStates(Array.isArray(syncQJson.sync_states) ? syncQJson.sync_states : []);
        } else if (Array.isArray(cfgJson?.sync_states)) {
          setSyncStates(cfgJson.sync_states);
        }
        if (expJobsJson?.success && Array.isArray(expJobsJson.jobs)) {
          setPendingRecomputeJobs(expJobsJson.jobs);
        }
      } catch (err: any) {
        setPepperConfigured(false);
        setPepperDiagnostics(null);
        notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [logEventFilter, notify, queueFilter, t]
  );

  useEffect(() => {
    void loadAllData(false);
  }, [loadAllData]);

  const handleDispatchQueueSync = async () => {
    setDispatchingQueue(true);
    try {
      const res = await fetch('/api/admin/scam-risk/sync-queue', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          mode: 'recompute_all',
          limit: backfillLimit,
          run_inline_if_unbound: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      notify(
        'OK',
        t('scamRisk.queueDispatchedToast', { runId: String(json.run_id || 'ok') }),
        'success'
      );
      await loadAllData(true);
      if (json.dispatch_mode === 'cloudflare_queue') {
        setTimeout(() => void loadAllData(true), 4500);
      }
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setDispatchingQueue(false);
    }
  };

  const handleRunBackfill = async (runAll: boolean) => {
    setBackfilling(true);
    try {
      const res = await fetch('/api/admin/scam-risk/backfill', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          limit: backfillLimit,
          cursor: !runAll && backfillSummary?.has_more ? backfillSummary.next_cursor : null,
          run_all: runAll,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      setBackfillSummary(json);
      notify(
        'OK',
        t('scamRisk.backfillDoneToast', {
          assessed: String(json.assessed_total ?? 0),
          total: String(json.total_active_shops ?? 0),
        }),
        'success'
      );
      await loadAllData(true);
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setBackfilling(false);
    }
  };

  const handleResolveQueue = async (
    queueId: string,
    action: 'CLEARED' | 'CONFIRMED' | 'BLOCKED' | 'APPEAL_APPROVE' | 'APPEAL_REJECT'
  ) => {
    setResolvingId(`${queueId}:${action}`);
    try {
      const res = await fetch('/api/admin/scam-risk/queue', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          queue_id: queueId,
          action,
          note: reviewNote.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      setReviewNote('');
      notify(
        'OK',
        t('scamRisk.queueResolvedToast', {
          action,
          score: String(json.assessment?.risk_score ?? 0),
          tier: String(json.assessment?.risk_tier || 'SAFE'),
        }),
        'success'
      );
      await loadAllData(true);
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setResolvingId(null);
    }
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    e.target.value = '';
  };

  const handleImportCsv = async () => {
    if (!csvText.trim()) return;
    setImportingCsv(true);
    try {
      const res = await fetch('/api/admin/scam-risk/import-csv', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ csv_text: csvText, full_snapshot_sync: fullSnapshotSync }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      setCsvResult(json);
      notify(
        'OK',
        t('scamRisk.csvSuccessToast', {
          imported: String(json.imported ?? 0),
          updated: String(json.updated ?? 0),
          skipped: String(json.skipped_missing_bank ?? 0),
        }),
        'success'
      );
      await loadAllData(true);
      if (json.queue_dispatched) {
        setTimeout(() => void loadAllData(true), 4500);
      }
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setImportingCsv(false);
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupValue.trim()) return;
    setLookingUp(true);
    try {
      const res = await fetch('/api/admin/scam-risk/lookup', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          id_type: lookupType,
          raw_value: lookupValue.trim(),
          bank_name: lookupType === 'BANK_ACCOUNT' ? lookupBank.trim() : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      setLookupResult(json.result || null);
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setLookingUp(false);
    }
  };

  const handleConfirmExpireIdentifier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expiringReport?.id) return;
    const trimmedReason = expireReason.trim();
    if (trimmedReason.length < 3) return;
    setSubmittingExpire(true);
    try {
      const res = await fetch('/api/admin/scam-risk/expire-identifier', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          report_id: expiringReport.id,
          reason: trimmedReason,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      const affectedCount = Number(json?.result?.affected_shops_count ?? 0);
      const recomputeStatus = String(json?.result?.recompute_status || 'COMPLETED').toUpperCase();
      const failedCount = Array.isArray(json?.result?.failed_sellers) ? json.result.failed_sellers.length : 0;
      notify(
        recomputeStatus === 'COMPLETED' ? 'OK' : 'Warning',
        recomputeStatus === 'COMPLETED'
          ? t('scamRisk.expireSuccessToast', {
              preview: String(expiringReport.raw_preview || lookupResult?.masked_value || '••••'),
              source: String(expiringReport.source || ''),
              count: String(affectedCount),
            })
          : t('scamRisk.expirePartialToast', {
              preview: String(expiringReport.raw_preview || lookupResult?.masked_value || '••••'),
              status: recomputeStatus,
              failed: String(failedCount),
            }),
        recomputeStatus === 'COMPLETED' ? 'success' : 'info'
      );
      setLookupResult((prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          reports: (prev.reports || []).map((r: any) =>
            r.id === expiringReport.id
              ? {
                  ...r,
                  status: 'EXPIRED',
                  updated_at: json?.result?.updated_at || new Date().toISOString(),
                  recompute_status: recomputeStatus,
                  recompute_job_id: json?.result?.recompute_job_id || null,
                }
              : r
          ),
        };
      });
      setExpiringReport(null);
      setExpireReason('');
      await loadAllData(true);
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setSubmittingExpire(false);
    }
  };

  const handleResumeRecomputeJob = async (jobId: string) => {
    if (!jobId) return;
    setResumingJobId(jobId);
    try {
      const res = await fetch('/api/admin/scam-risk/expire-identifier', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ action: 'resume_recompute', job_id: jobId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      const nextStatus = String(json?.result?.recompute_status || 'COMPLETED').toUpperCase();
      notify(
        nextStatus === 'COMPLETED' ? 'OK' : 'Warning',
        t('scamRisk.expireResumeToast', {
          status: nextStatus,
          completed: String((json?.result?.completed_sellers || []).length),
          pending: String((json?.result?.pending_sellers || []).length),
        }),
        nextStatus === 'COMPLETED' ? 'success' : 'info'
      );
      await loadAllData(true);
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setResumingJobId(null);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch('/api/admin/scam-risk/config', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(config),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        notify('Error', json?.error || t('scamRisk.errorGeneric'), 'error');
        return;
      }
      if (json.config) setConfig({ ...DEFAULT_CONFIG, ...json.config });
      notify('OK', t('scamRisk.configSavedToast'), 'success');
      await loadAllData(true);
    } catch (err: any) {
      notify('Error', err?.message || t('scamRisk.errorGeneric'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header */}
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{t('scamRisk.title')}</h2>
            <p className="text-xs text-slate-600 dark:text-neutral-400 line-clamp-2">{t('scamRisk.subtitle')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
              pepperConfigured === null
                ? 'bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300 border-slate-300 dark:border-neutral-700'
                : pepperConfigured
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/30'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            {pepperConfigured === null
              ? t('scamRisk.loading')
              : pepperConfigured
                ? t('scamRisk.pepperConfigured')
                : t('scamRisk.pepperMissing')}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300 border border-slate-300 dark:border-neutral-700">
            <Database className="w-3.5 h-3.5 text-sky-700 dark:text-sky-400" />
            {t('scamRisk.bankAliasesBadge', { count: String(bankAliasesCount) })}
          </span>
          <button
            type="button"
            onClick={() => void loadAllData(true)}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-900 dark:text-white border border-slate-300 dark:border-neutral-700 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {t('scamRisk.refreshBtn')}
          </button>
        </div>
      </div>

      {pepperDiagnostics && (
        <section className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">{t('scamRisk.pepperDiagnosticsTitle')}</h3>
          <p className="mt-1 text-xs text-slate-600 dark:text-neutral-400">
            {t('scamRisk.pepperDiagnosticsHint', { host: window.location.hostname })}
          </p>
          <dl className="mt-2 grid grid-cols-1 gap-2 text-xs text-slate-700 dark:text-neutral-300 sm:grid-cols-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <dt><code>pepper_fingerprint</code></dt>
              <dd className="font-mono text-slate-900 dark:text-neutral-100">
                {pepperDiagnostics.scam ?? t('scamRisk.pepperFingerprintUnavailable')}
              </dd>
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <dt><code>auth_pepper_fingerprint</code></dt>
              <dd className="font-mono text-slate-900 dark:text-neutral-100">
                {pepperDiagnostics.auth ?? t('scamRisk.pepperFingerprintUnavailable')}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-600 dark:text-neutral-400 font-medium">{t('scamRisk.kpiAssessed')}</div>
          <div className="mt-1 text-xl font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
            <span>{stats.assessed_shops} / {stats.total_active_shops}</span>
            {stats.unassessed_shops > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                {t('scamRisk.kpiUnassessedBadge', { count: String(stats.unassessed_shops) })}
              </span>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
            {t('scamRisk.kpiAssessedSub', {
              assessed: String(stats.assessed_shops),
              total: String(stats.total_active_shops),
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-600 dark:text-neutral-400 font-medium">{t('scamRisk.kpiBreakdown')}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(['SAFE', 'CAUTION', 'HIGH', 'BLOCKED'] as RiskTier[]).map((tier) => (
              <span
                key={tier}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold border ${TIER_STYLES[tier]}`}
              >
                {tier}: {stats.tier_breakdown[tier] ?? 0}
              </span>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-600 dark:text-neutral-400 font-medium">{t('scamRisk.kpiQueue')}</div>
          <div className="mt-1 text-xl font-black text-amber-700 dark:text-amber-400">{stats.open_queue_count}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">
            {t('scamRisk.kpiQueueSub', { count: String(stats.open_queue_count) })}
          </div>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-3.5">
          <div className="text-xs text-slate-600 dark:text-neutral-400 font-medium">{t('scamRisk.kpiReports')}</div>
          <div className="mt-1 text-xl font-black text-sky-700 dark:text-sky-400">{stats.reports_count}</div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">{t('scamRisk.kpiReportsSub')}</div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 bg-white dark:bg-neutral-900/70 border border-slate-200 dark:border-neutral-800 rounded-xl p-2">
        {(
          [
            { id: 'overview', label: t('scamRisk.tabOverview'), icon: ShieldCheck },
            { id: 'csv', label: t('scamRisk.tabCsv'), icon: FileSpreadsheet },
            { id: 'lookup', label: t('scamRisk.tabLookup'), icon: Search },
            { id: 'config', label: t('scamRisk.tabConfig'), icon: Settings2 },
            { id: 'logs', label: t('scamRisk.tabLogs'), icon: History },
          ] as Array<{ id: SubTab; label: string; icon: any }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                active
                  ? 'bg-emerald-500 text-neutral-950 shadow'
                  : 'bg-slate-100 dark:bg-neutral-800/80 text-slate-700 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-10 flex items-center justify-center gap-2 text-slate-600 dark:text-neutral-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400" />
          {t('scamRisk.loading')}
        </div>
      ) : (
        <>
          {/* TAB 1: OVERVIEW (BACKFILL + QUEUE + SHOP ASSESSMENTS) */}
          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* Backfill Bar */}
              <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">{t('scamRisk.backfillTitle')}</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">{t('scamRisk.backfillDesc')}</p>
                  {backfillSummary && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1.5 font-medium">
                      {t('scamRisk.backfillResult', {
                        processed: String(backfillSummary.processed_in_call ?? backfillSummary.processed ?? 0),
                        batches: String(backfillSummary.batches ?? 1),
                        assessed: String(backfillSummary.assessed_total ?? 0),
                        total: String(backfillSummary.total_active_shops ?? 0),
                        cursor: backfillSummary.next_cursor || t('scamRisk.cursorNone'),
                      })}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="text-xs text-slate-600 dark:text-neutral-400 flex items-center gap-1.5">
                    {t('scamRisk.backfillLimitLabel')}
                    <select
                      value={backfillLimit}
                      onChange={(e) => setBackfillLimit(Number(e.target.value))}
                      className="bg-slate-50 dark:bg-neutral-950 border border-slate-300 dark:border-neutral-700 rounded-lg px-2 py-1 text-xs text-slate-900 dark:text-white"
                    >
                      <option value={50}>50</option>
                      <option value={75}>75</option>
                      <option value={100}>100</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleRunBackfill(false)}
                    disabled={backfilling || !pepperConfigured}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-50"
                  >
                    {backfilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                    {backfilling ? t('scamRisk.backfillRunning') : t('scamRisk.backfillRunBatch')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRunBackfill(true)}
                    disabled={backfilling || !pepperConfigured}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-neutral-950 disabled:opacity-50"
                  >
                    {backfilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    {t('scamRisk.backfillRunAll')}
                  </button>
                </div>
              </div>

              {/* Cloudflare Queues & Scheduled Cron Status */}
              <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <RefreshCw className="w-4 h-4 text-indigo-700 dark:text-indigo-400 shrink-0" />
                      <span>{t('scamRisk.queueSyncTitle')}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          queueBound
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
                        }`}
                      >
                        {queueBound ? t('scamRisk.queueBoundOk') : t('scamRisk.queueBoundLocal')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">{t('scamRisk.queueSyncDesc')}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDispatchQueueSync()}
                    disabled={dispatchingQueue || !pepperConfigured}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 shrink-0"
                  >
                    {dispatchingQueue ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    {dispatchingQueue ? t('scamRisk.queueDispatching') : t('scamRisk.queueDispatchBtn')}
                  </button>
                </div>

                {syncStates.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-neutral-400">{t('scamRisk.queueStateEmpty')}</div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {syncStates.map((st: any) => (
                      <div key={st.source_key} className="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/70 p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900 dark:text-white truncate">{st.source_key}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              st.status === 'IDLE'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                : st.status === 'ERROR'
                                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
                                  : 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30'
                            }`}
                          >
                            {st.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-neutral-400 flex items-center justify-between gap-2">
                          <span>{t('scamRisk.queueProcessedStat', { count: String(st.items_processed ?? 0) })}</span>
                          <span>{t('scamRisk.queueLastSuccess', { time: formatDateCompact(st.last_success_at || st.updated_at) })}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Risk Review Queue (Rule 9 table-fixed w-full) */}
              <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                    {t('scamRisk.queueTitle')}
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['ALL', 'PENDING', 'APPEALED', 'CLEARED', 'CONFIRMED', 'BLOCKED'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setQueueFilter(st)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition ${
                          queueFilter === st
                            ? 'bg-amber-500 text-neutral-950 border-amber-400'
                            : 'bg-slate-50 dark:bg-neutral-950 text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-800'
                        }`}
                      >
                        {st === 'ALL' ? t('scamRisk.queueFilterAll') : st}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder={t('scamRisk.queueNotePlaceholder')}
                  className="w-full bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500"
                />

                {queueItems.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-neutral-400 py-4 text-center">{t('scamRisk.queueEmpty')}</div>
                ) : (
                  <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-neutral-800">
                    <table className="table-fixed w-full min-w-[680px] lg:min-w-0 text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-neutral-950 text-[11px] uppercase text-slate-600 dark:text-neutral-400">
                        <tr>
                          <th className="w-[26%] px-3 py-2">{t('scamRisk.colQueueShop')}</th>
                          <th className="w-[22%] px-3 py-2">{t('scamRisk.colQueueRisk')}</th>
                          <th className="w-[22%] px-3 py-2">{t('scamRisk.colQueueStatus')}</th>
                          <th className="w-[30%] px-3 py-2 text-right">{t('scamRisk.colQueueActions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-neutral-800 text-xs">
                        {queueItems.map((q) => {
                          const tier = (q.current_risk_tier || q.risk_tier || 'SAFE') as RiskTier;
                          const qStatus = String(q.status || 'PENDING').toUpperCase();
                          const hardReason = String(q.current_hard_block_reason || q.hard_block_reason || '');
                          const clearDisabled =
                            Boolean(q.clear_disabled) ||
                            Number(q.fraud_banned || 0) === 1 ||
                            Number(q.current_internal_ban_flag || 0) === 1 ||
                            hardReason.includes('INTERNAL_BAN_LINK');
                          return (
                            <tr key={q.id} className="hover:bg-slate-50 dark:hover:bg-neutral-800/40">
                              <td className="px-3 py-2.5 align-top">
                                <div className="font-semibold text-slate-900 dark:text-white truncate" title={q.seller_name || q.seller_id}>
                                  {q.seller_name || q.seller_id}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate" title={q.seller_slug || q.seller_id}>
                                  {q.seller_slug || q.seller_id} · {q.seller_status || '—'}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 align-top">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${TIER_STYLES[tier] || TIER_STYLES.SAFE}`}>
                                    {t(`admOpsBExt.sr_tier${tier}`, { defaultValue: tier })} ({q.current_risk_score ?? q.risk_score ?? 0})
                                  </span>
                                </div>
                                <div className="text-[11px] text-rose-700 dark:text-rose-300 truncate mt-0.5" title={hardReason}>
                                  {hardReason || t('scamRisk.noHardBlock')}
                                </div>
                                {clearDisabled && (
                                  <div className="text-[10px] text-amber-700 dark:text-amber-300 truncate mt-0.5" title={t('scamRisk.clearLockedHint')}>
                                    {t('scamRisk.clearLockedHint')}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 align-top">
                                <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${QUEUE_STATUS_STYLES[qStatus] || QUEUE_STATUS_STYLES.PENDING}`}>
                                  {t(`admOpsBExt.sr_status${qStatus}`, { defaultValue: qStatus })}
                                </span>
                                <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate mt-0.5" title={q.review_note || ''}>
                                  snap:{q.report_count_snapshot ?? 0} · {formatDateCompact(q.created_at)}
                                </div>
                                {q.appeal_reason && (
                                  <div className="text-[11px] text-indigo-700 dark:text-indigo-300 mt-1 space-y-0.5">
                                    <div className="truncate" title={q.appeal_reason}>
                                      {t('scamRisk.appealReasonPrefix')} {q.appeal_reason}
                                    </div>
                                    {q.appeal_sla_deadline_at && (
                                      <div className="text-[10px] text-amber-700 dark:text-amber-300 truncate">
                                        {t('scamRisk.appealSlaDeadline', { time: formatDateCompact(q.appeal_sla_deadline_at) })}
                                      </div>
                                    )}
                                    {q.appeal_evidence_url && (
                                      <a
                                        href={q.appeal_evidence_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-[10px] text-sky-700 dark:text-sky-400 underline inline-block"
                                      >
                                        {t('scamRisk.appealEvidenceLink')}
                                      </a>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 align-top text-right">
                                <div className="inline-flex flex-wrap justify-end gap-1">
                                  {qStatus === 'APPEALED' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={resolvingId !== null || clearDisabled}
                                        onClick={() => void handleResolveQueue(q.id, 'APPEAL_APPROVE')}
                                        className="px-2 py-1 rounded text-[11px] font-semibold bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                                      >
                                        {t('scamRisk.btnApproveAppeal')}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={resolvingId !== null}
                                        onClick={() => void handleResolveQueue(q.id, 'APPEAL_REJECT')}
                                        className="px-2 py-1 rounded text-[11px] font-semibold bg-amber-600/20 hover:bg-amber-600/40 text-amber-700 dark:text-amber-300 border border-amber-500/30 disabled:opacity-50"
                                      >
                                        {t('scamRisk.btnRejectAppeal')}
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    disabled={resolvingId !== null || clearDisabled}
                                    title={clearDisabled ? t('scamRisk.clearLockedHint') : t('scamRisk.btnClear')}
                                    onClick={() => void handleResolveQueue(q.id, 'CLEARED')}
                                    className="px-2 py-1 rounded text-[11px] font-semibold bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    {t('scamRisk.btnClear')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={resolvingId !== null}
                                    onClick={() => void handleResolveQueue(q.id, 'CONFIRMED')}
                                    className="px-2 py-1 rounded text-[11px] font-semibold bg-amber-600/20 hover:bg-amber-600/40 text-amber-700 dark:text-amber-300 border border-amber-500/30 disabled:opacity-50"
                                  >
                                    {t('scamRisk.btnConfirm')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={resolvingId !== null}
                                    onClick={() => void handleResolveQueue(q.id, 'BLOCKED')}
                                    className="px-2 py-1 rounded text-[11px] font-semibold bg-rose-600/20 hover:bg-rose-600/40 text-rose-700 dark:text-rose-300 border border-rose-500/30 disabled:opacity-50"
                                  >
                                    {t('scamRisk.btnBlock')}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Current Shop Assessments (Rule 9 table-fixed w-full) */}
              <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  {t('scamRisk.assessmentsTitle')}
                </h3>
                {assessments.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-neutral-400 py-4 text-center">{t('scamRisk.assessmentsEmpty')}</div>
                ) : (
                  <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-neutral-800">
                    <table className="table-fixed w-full min-w-[680px] lg:min-w-0 text-left border-collapse">
                      <thead className="bg-slate-50 dark:bg-neutral-950 text-[11px] uppercase text-slate-600 dark:text-neutral-400">
                        <tr>
                          <th className="w-[28%] px-3 py-2">{t('scamRisk.colShopName')}</th>
                          <th className="w-[22%] px-3 py-2">{t('scamRisk.colShopScore')}</th>
                          <th className="w-[30%] px-3 py-2">{t('scamRisk.colShopSignals')}</th>
                          <th className="w-[20%] px-3 py-2">{t('scamRisk.colShopUpdated')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-neutral-800 text-xs">
                        {assessments.map((a) => {
                          const tier = (a.risk_tier || 'SAFE') as RiskTier;
                          const signals = safeParseJson<any[]>(a.matched_signals_json, []);
                          const signalSummary =
                            signals.length > 0
                              ? signals.map((s) => `${s.id_type} (${s.masked_value}) x${s.report_count ?? 1}`).join(', ')
                              : t('scamRisk.noSignals');
                          return (
                            <tr key={a.seller_id} className="hover:bg-slate-50 dark:hover:bg-neutral-800/40">
                              <td className="px-3 py-2.5">
                                <div className="font-semibold text-slate-900 dark:text-white truncate" title={a.seller_name}>
                                  {a.seller_name}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">
                                  {a.seller_slug} · {a.seller_status}
                                  {Number(a.fraud_banned) === 1 ? ' · FRAUD_BAN' : ''}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold border ${TIER_STYLES[tier] || TIER_STYLES.SAFE}`}>
                                  {tier === 'BLOCKED' || Number(a.risk_score) >= 100
                                    ? `${t(`admOpsBExt.sr_tier${tier}`, { defaultValue: tier })} · 100`
                                    : `${t(`admOpsBExt.sr_tier${tier}`, { defaultValue: tier })} · ${a.risk_score}/99`}
                                </span>
                                <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate mt-0.5">
                                  C:{a.community_score ?? 0} / I:{a.internal_score ?? 0}
                                </div>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="text-slate-800 dark:text-neutral-200 truncate" title={signalSummary}>
                                  {signalSummary}
                                </div>
                                {a.hard_block_reason && (
                                  <div className="text-[11px] text-rose-700 dark:text-rose-400 font-semibold truncate" title={a.hard_block_reason}>
                                    {a.hard_block_reason}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="text-slate-700 dark:text-neutral-300 truncate">{a.computed_by || '—'}</div>
                                <div className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">{formatDateCompact(a.updated_at)}</div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: CSV IMPORT */}
          {subTab === 'csv' && (
            <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  {t('scamRisk.csvTitle')}
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCsvText(SYNTHETIC_SAMPLE_CSV)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-200 border border-slate-300 dark:border-neutral-700"
                  >
                    {t('scamRisk.csvLoadSample')}
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-900 dark:text-white border border-slate-300 dark:border-neutral-700 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {t('scamRisk.csvUploadFile')}
                    <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={handleCsvFileUpload} />
                  </label>
                </div>
              </div>

              <div className="text-xs text-slate-600 dark:text-neutral-400 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg p-3">
                {t('scamRisk.csvFormatHint')}
              </div>

              <textarea
                rows={8}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={t('scamRisk.csvPlaceholder')}
                className="w-full bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg p-3 text-xs font-mono text-slate-800 dark:text-neutral-200 placeholder:text-neutral-600"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fullSnapshotSync}
                    onChange={(e) => setFullSnapshotSync(e.target.checked)}
                    className="rounded accent-emerald-500"
                  />
                  <span>{t('scamRisk.csvFullSnapshotLabel')}</span>
                </label>
                <button
                  type="button"
                  onClick={() => void handleImportCsv()}
                  disabled={importingCsv || !csvText.trim() || !pepperConfigured}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-neutral-950 disabled:opacity-50"
                >
                  {importingCsv ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  {importingCsv ? t('scamRisk.csvImporting') : t('scamRisk.csvSubmitBtn')}
                </button>
              </div>

              {csvResult && (
                <div className="bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg p-3 space-y-2">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">{t('scamRisk.csvSummaryTitle')}</div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                    <div className="bg-white dark:bg-neutral-900 rounded p-2">
                      <div className="text-slate-600 dark:text-neutral-400">{t('scamRisk.csvStatTotal')}</div>
                      <div className="font-bold text-slate-900 dark:text-white">{csvResult.total_rows_processed ?? 0}</div>
                    </div>
                    <div className="bg-white dark:bg-neutral-900 rounded p-2">
                      <div className="text-emerald-700 dark:text-emerald-400">{t('scamRisk.csvStatImported')}</div>
                      <div className="font-bold text-emerald-700 dark:text-emerald-300">{csvResult.imported ?? 0}</div>
                    </div>
                    <div className="bg-white dark:bg-neutral-900 rounded p-2">
                      <div className="text-sky-700 dark:text-sky-400">{t('scamRisk.csvStatUpdated')}</div>
                      <div className="font-bold text-sky-700 dark:text-sky-300">{csvResult.updated ?? 0}</div>
                    </div>
                    <div className="bg-white dark:bg-neutral-900 rounded p-2">
                      <div className="text-indigo-700 dark:text-indigo-400">{t('scamRisk.csvStatExpired')}</div>
                      <div className="font-bold text-indigo-700 dark:text-indigo-300">{csvResult.expired_count ?? 0}</div>
                    </div>
                    <div className="bg-white dark:bg-neutral-900 rounded p-2">
                      <div className="text-amber-700 dark:text-amber-400">{t('scamRisk.csvStatSkippedBank')}</div>
                      <div className="font-bold text-amber-700 dark:text-amber-300">{csvResult.skipped_missing_bank ?? 0}</div>
                    </div>
                    <div className="bg-white dark:bg-neutral-900 rounded p-2">
                      <div className="text-rose-700 dark:text-rose-400">{t('scamRisk.csvStatInvalid')}</div>
                      <div className="font-bold text-rose-700 dark:text-rose-300">{csvResult.invalid_rows ?? 0}</div>
                    </div>
                  </div>
                  {csvResult.queue_dispatched && (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                      {t('scamRisk.csvQueueDispatchedNote', {
                        batches: String(csvResult.queue_batches_dispatched ?? 1),
                        hashes: String(csvResult.affected_hashes_count ?? 0),
                      })}
                    </div>
                  )}
                  {Array.isArray(csvResult.errors_sample) && csvResult.errors_sample.length > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                      <div className="font-semibold">{t('scamRisk.csvErrorsLabel')}</div>
                      {csvResult.errors_sample.map((msg: string, idx: number) => (
                        <div key={idx} className="truncate font-mono">
                          • {msg}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MANUAL LOOKUP */}
          {subTab === 'lookup' && (
            <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Search className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  {t('scamRisk.lookupTitle')}
                </h3>
                <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">{t('scamRisk.lookupDesc')}</p>
              </div>

              {pendingRecomputeJobs.length > 0 && (
                <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
                    <span>{t('scamRisk.pendingRecomputeTitle', { count: String(pendingRecomputeJobs.length) })}</span>
                  </div>
                  <div className="space-y-1.5">
                    {pendingRecomputeJobs.map((job: any) => (
                      <div
                        key={job.recompute_job_id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 dark:bg-neutral-950/70 border border-slate-200 dark:border-neutral-800 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex-1 break-words">
                          <span className="font-mono font-bold text-amber-700 dark:text-amber-300">{job.recompute_status}</span>
                          <span className="text-slate-600 dark:text-neutral-400"> · {job.source} ({job.id_type}) · </span>
                          <span className="text-slate-700 dark:text-neutral-300">
                            {t('scamRisk.pendingRecomputeProgress', {
                              done: String((job.completed_sellers || []).length),
                              pending: String((job.pending_sellers || []).length),
                              phase: String(job.recompute_phase || 'REASSESS'),
                            })}
                          </span>
                          {job.last_error && <div className="text-[10px] text-rose-700 dark:text-rose-300 break-words">{job.last_error}</div>}
                        </div>
                        <button
                          type="button"
                          disabled={resumingJobId === job.recompute_job_id}
                          onClick={() => void handleResumeRecomputeJob(job.recompute_job_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-neutral-950 disabled:opacity-50 cursor-pointer shrink-0"
                        >
                          {resumingJobId === job.recompute_job_id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>{t('scamRisk.btnResumeRecompute')}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={handleLookup} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                <div className="md:col-span-3">
                  <label className="block text-[11px] text-slate-600 dark:text-neutral-400 mb-1">{t('scamRisk.lookupTypeLabel')}</label>
                  <select
                    value={lookupType}
                    onChange={(e) => setLookupType(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="BANK_ACCOUNT">{t('admOpsBExt.sr_idBankAccount')}</option>
                    <option value="PHONE">{t('admOpsBExt.sr_idPhone')}</option>
                    <option value="FACEBOOK">{t('admOpsBExt.sr_idFacebook')}</option>
                    <option value="TIKTOK">{t('admOpsBExt.sr_idTiktok')}</option>
                    <option value="DOMAIN">{t('admOpsBExt.sr_idDomain')}</option>
                    <option value="EMAIL">{t('admOpsBExt.sr_idEmail')}</option>
                  </select>
                </div>

                {lookupType === 'BANK_ACCOUNT' && (
                  <div className="md:col-span-3">
                    <label className="block text-[11px] text-slate-600 dark:text-neutral-400 mb-1">{t('scamRisk.lookupBankLabel')}</label>
                    <input
                      type="text"
                      value={lookupBank}
                      onChange={(e) => setLookupBank(e.target.value)}
                      placeholder={t('scamRisk.lookupBankPlaceholder')}
                      className="w-full bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                <div className={lookupType === 'BANK_ACCOUNT' ? 'md:col-span-4' : 'md:col-span-7'}>
                  <label className="block text-[11px] text-slate-600 dark:text-neutral-400 mb-1">{t('scamRisk.lookupValueLabel')}</label>
                  <input
                    type="text"
                    value={lookupValue}
                    onChange={(e) => setLookupValue(e.target.value)}
                    placeholder={t('scamRisk.lookupValuePlaceholder')}
                    className="w-full bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={lookingUp || !lookupValue.trim() || !pepperConfigured}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-neutral-950 disabled:opacity-50"
                  >
                    {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    {lookingUp ? t('scamRisk.lookupLoading') : t('scamRisk.lookupBtn')}
                  </button>
                </div>
              </form>

              {lookupResult && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg p-3 text-xs">
                    <div>
                      <span className="text-slate-600 dark:text-neutral-400">{t('scamRisk.lookupMaskedLabel')}: </span>
                      <span className="font-mono text-slate-900 dark:text-white font-semibold">{lookupResult.masked_value}</span>
                    </div>
                    <div>
                      <span className="text-slate-600 dark:text-neutral-400">{t('scamRisk.lookupBinLabel')}: </span>
                      <span className="font-mono text-sky-700 dark:text-sky-400">{lookupResult.bank_bin || '—'}</span>
                    </div>
                    <div className="truncate" title={lookupResult.id_hash}>
                      <span className="text-slate-600 dark:text-neutral-400">
                        {t('scamRisk.lookupHashLabel', { v: String(lookupResult.hash_version ?? 1) })}:{' '}
                      </span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">{String(lookupResult.id_hash || '').slice(0, 20)}...</span>
                    </div>
                  </div>

                  {/* Reports Table */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('scamRisk.lookupReportsTitle', { count: String((lookupResult.reports || []).length) })}
                    </h4>
                    {(lookupResult.reports || []).length === 0 ? (
                      <div className="text-xs text-slate-500 dark:text-neutral-400">{t('scamRisk.lookupReportsEmpty')}</div>
                    ) : (
                      <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-neutral-800">
                        <table className="table-fixed w-full min-w-[680px] lg:min-w-0 text-left border-collapse">
                          <thead className="bg-slate-50 dark:bg-neutral-950 text-[11px] uppercase text-slate-600 dark:text-neutral-400">
                            <tr>
                              <th className="w-[36%] px-3 py-2">{t('scamRisk.colReportSource')}</th>
                              <th className="w-[14%] px-3 py-2">{t('scamRisk.colReportCount')}</th>
                              <th className="w-[24%] px-3 py-2">{t('scamRisk.colReportLast')}</th>
                              <th className="w-[26%] px-3 py-2 text-right">{t('scamRisk.colReportAction')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800 text-xs">
                            {(lookupResult.reports || []).map((r: any) => {
                              const isExpired = String(r.status || 'REPORTED').toUpperCase() === 'EXPIRED';
                              return (
                                <tr key={r.id}>
                                  <td className="px-3 py-2 truncate" title={`${r.source} · ${r.severity}`}>
                                    <span className="font-semibold text-slate-900 dark:text-white">{r.source}</span> ·{' '}
                                    <span className={Number(r.is_official) === 1 ? 'text-rose-700 dark:text-rose-400 font-bold' : 'text-amber-700 dark:text-amber-300'}>
                                      {r.severity}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">{r.report_count}</td>
                                  <td className="px-3 py-2 text-slate-600 dark:text-neutral-400 truncate">{formatDateCompact(r.last_reported_at)}</td>
                                  <td className="px-3 py-2 text-right">
                                    {isExpired ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-400 border border-slate-300 dark:border-neutral-700">
                                        {t('scamRisk.reportStatusExpired')}
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setExpiringReport(r);
                                          setExpireReason('');
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-amber-600/20 hover:bg-amber-600/35 text-amber-700 dark:text-amber-300 border border-amber-500/35 cursor-pointer"
                                      >
                                        <Clock className="w-3 h-3 shrink-0" />
                                        <span className="truncate">{t('scamRisk.btnExpireIdentifier')}</span>
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Linked Shops History Table */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('scamRisk.lookupLinksTitle', { count: String((lookupResult.linked_shops || []).length) })}
                    </h4>
                    {(lookupResult.linked_shops || []).length === 0 ? (
                      <div className="text-xs text-slate-500 dark:text-neutral-400">{t('scamRisk.lookupLinksEmpty')}</div>
                    ) : (
                      <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-neutral-800">
                        <table className="table-fixed w-full min-w-[680px] lg:min-w-0 text-left border-collapse">
                          <thead className="bg-slate-50 dark:bg-neutral-950 text-[11px] uppercase text-slate-600 dark:text-neutral-400">
                            <tr>
                              <th className="w-[30%] px-3 py-2">{t('scamRisk.colLinkShop')}</th>
                              <th className="w-[25%] px-3 py-2">{t('scamRisk.colLinkState')}</th>
                              <th className="w-[25%] px-3 py-2">{t('scamRisk.colLinkRisk')}</th>
                              <th className="w-[20%] px-3 py-2">{t('scamRisk.colLinkTime')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800 text-xs">
                            {(lookupResult.linked_shops || []).map((l: any) => {
                              const active = Number(l.is_active) === 1;
                              const tier = (l.risk_tier || 'SAFE') as RiskTier;
                              return (
                                <tr key={l.id}>
                                  <td className="px-3 py-2 truncate">
                                    <div className="font-semibold text-slate-900 dark:text-white truncate" title={l.seller_name}>
                                      {l.seller_name}
                                    </div>
                                    <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">
                                      {l.seller_status}
                                      {Number(l.fraud_banned) === 1 ? ` · ${t('scamRisk.fraudBannedBadge')}` : ''}
                                    </div>
                                  </td>
                                  <td className="px-3 py-2 truncate">
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                        active
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                          : 'bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-400 border-slate-300 dark:border-neutral-700'
                                      }`}
                                    >
                                      {active ? t('scamRisk.linkActive') : t('scamRisk.linkUnlinked')}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 truncate">
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${TIER_STYLES[tier] || TIER_STYLES.SAFE}`}>
                                      {tier} ({l.risk_score ?? 0})
                                    </span>
                                  </td>
                                  <td className="px-3 py-2 text-slate-600 dark:text-neutral-400 truncate">
                                    {formatDateCompact(l.linked_at)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: CONFIG */}
          {subTab === 'config' && (
            <form onSubmit={handleSaveConfig} className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  {t('scamRisk.configTitle')}
                </h3>
                <label className="inline-flex items-center gap-2 text-xs text-slate-900 dark:text-white font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enabled}
                    onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
                    className="rounded accent-emerald-500"
                  />
                  {t('scamRisk.configEnabledLabel')}
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {(
                  [
                    ['caution_threshold', t('scamRisk.configCautionLabel')],
                    ['high_threshold', t('scamRisk.configHighLabel')],
                    ['community_tier_1_2_weight', t('scamRisk.configTier12Label')],
                    ['community_tier_3_plus_weight', t('scamRisk.configTier3PlusLabel')],
                    ['community_multi_source_bonus', t('scamRisk.configMultiSourceLabel')],
                    ['internal_dispute_weight', t('scamRisk.configDisputeWeightLabel')],
                    ['internal_min_dispute_trigger', t('scamRisk.configMinDisputeLabel')],
                    ['decay_half_months', t('scamRisk.configHalfDecayLabel')],
                    ['decay_zero_months', t('scamRisk.configZeroDecayLabel')],
                  ] as Array<[keyof ScamRiskConfigState, string]>
                ).map(([field, label]) => (
                  <label key={field} className="block bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg p-3">
                    <span className="block text-slate-600 dark:text-neutral-400 mb-1.5">{label}</span>
                    <input
                      type="number"
                      value={Number(config[field] ?? 0)}
                      onChange={(e) => setConfig((prev) => ({ ...prev, [field]: Number(e.target.value) }))}
                      className="w-full bg-white dark:bg-neutral-900 border border-slate-300 dark:border-neutral-700 rounded px-2.5 py-1.5 text-slate-900 dark:text-white font-mono"
                    />
                  </label>
                ))}
                <label className="flex items-center justify-between bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg p-3 cursor-pointer">
                  <span className="text-slate-700 dark:text-neutral-300 font-medium pr-2">{t('scamRisk.configQueueMinLabel')}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(config.internal_ban_link_enabled)}
                    onChange={(e) => setConfig((prev) => ({ ...prev, internal_ban_link_enabled: e.target.checked }))}
                    className="rounded accent-emerald-500"
                  />
                </label>
              </div>

              <div className="bg-sky-500/10 border border-sky-500/25 rounded-lg p-3 text-xs text-sky-200 leading-relaxed">
                {t('scamRisk.configFormulaSummary', {
                  w12: String(config.community_tier_1_2_weight),
                  w3: String(config.community_tier_3_plus_weight),
                  multi: String(config.community_multi_source_bonus),
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-500/10 border border-amber-500/25 rounded-lg p-3">
                <div className="text-xs text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                  <span>{t('scamRisk.configCapNote')}</span>
                </div>
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-neutral-950 disabled:opacity-50 shrink-0"
                >
                  {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {savingConfig ? t('scamRisk.configSaving') : t('scamRisk.configSaveBtn')}
                </button>
              </div>
            </form>
          )}

          {/* TAB 5: LOGS */}
          {subTab === 'logs' && (
            <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                  {t('scamRisk.logsTitle')}
                </h3>
                <select
                  value={logEventFilter}
                  onChange={(e) => setLogEventFilter(e.target.value)}
                  className="bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="ALL">ALL</option>
                  <option value="SCORE_COMPUTED">SCORE_COMPUTED</option>
                  <option value="BACKFILL">BACKFILL</option>
                  <option value="CSV_IMPORT">CSV_IMPORT</option>
                  <option value="LOOKUP">LOOKUP</option>
                  <option value="OVERRIDE_CLEARED">OVERRIDE_CLEARED</option>
                  <option value="OVERRIDE_CONFIRMED">OVERRIDE_CONFIRMED</option>
                  <option value="OVERRIDE_BLOCKED">OVERRIDE_BLOCKED</option>
                  <option value="IDENTIFIER_EXPIRED_MANUAL">IDENTIFIER_EXPIRED_MANUAL</option>
                  <option value="CONFIG_UPDATED">CONFIG_UPDATED</option>
                </select>
              </div>

              {logs.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-neutral-400 py-4 text-center">{t('scamRisk.logsEmpty')}</div>
              ) : (
                <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-neutral-800">
                  <table className="table-fixed w-full min-w-[680px] lg:min-w-0 text-left border-collapse">
                    <thead className="bg-slate-50 dark:bg-neutral-950 text-[11px] uppercase text-slate-600 dark:text-neutral-400">
                      <tr>
                        <th className="w-[24%] px-3 py-2">{t('scamRisk.colLogEvent')}</th>
                        <th className="w-[24%] px-3 py-2">{t('scamRisk.colLogActor')}</th>
                        <th className="w-[22%] px-3 py-2">{t('scamRisk.colLogTransition')}</th>
                        <th className="w-[30%] px-3 py-2">{t('scamRisk.colLogDetails')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-neutral-800 text-xs">
                      {logs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-neutral-800/40">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-900 dark:text-white truncate" title={log.event_type}>
                              {log.event_type}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">{formatDateCompact(log.created_at)}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="text-slate-800 dark:text-neutral-200 truncate" title={log.seller_name || log.seller_id || t('admOpsBExt.sr_actorSystem')}>
                              {log.seller_name || log.seller_id || t('admOpsBExt.sr_actorSystem')}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">{log.actor_name || '—'}</div>
                          </td>
                          <td className="px-3 py-2 truncate">
                            {log.new_tier ? (
                              <span className="font-mono text-emerald-700 dark:text-emerald-300">
                                {log.previous_tier || '—'}({log.previous_score ?? '-'}) → {log.new_tier}({log.new_score ?? '-'})
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-neutral-400">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <div className="text-[11px] font-mono text-slate-600 dark:text-neutral-400 truncate" title={log.details_json || ''}>
                              {log.hard_block_reason ? `[${log.hard_block_reason}] ` : ''}
                              {log.details_json || '{}'}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* P2.2 Audited Single-Identifier EXPIRE Modal (Zero Hard Delete, Reason Required) */}
      {expiringReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={() => {
            if (!submittingExpire) {
              setExpiringReport(null);
              setExpireReason('');
            }
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-white dark:bg-neutral-900 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{t('scamRisk.expireModalTitle')}</h3>
                  <p className="text-[11px] font-mono text-amber-700 dark:text-amber-300 truncate">
                    {expiringReport.id_type} · {expiringReport.raw_preview || lookupResult?.masked_value || '••••'} ({expiringReport.source})
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submittingExpire}
                onClick={() => {
                  setExpiringReport(null);
                  setExpireReason('');
                }}
                className="rounded-lg p-1 text-slate-600 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200 leading-relaxed">
              {t('scamRisk.expireModalAuditHint')}
            </div>

            <form onSubmit={handleConfirmExpireIdentifier} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-neutral-200 mb-1.5">
                  {t('scamRisk.expireModalReasonLabel')} <span className="text-rose-700 dark:text-rose-400">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={500}
                  value={expireReason}
                  onChange={(e) => setExpireReason(e.target.value)}
                  placeholder={t('scamRisk.expireModalReasonPlaceholder')}
                  className="w-full rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 p-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submittingExpire}
                  onClick={() => {
                    setExpiringReport(null);
                    setExpireReason('');
                  }}
                  className="rounded-lg border border-slate-300 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-neutral-200 hover:bg-slate-200 dark:hover:bg-neutral-700 cursor-pointer"
                >
                  {t('scamRisk.expireModalCancel')}
                </button>
                <button
                  type="submit"
                  disabled={submittingExpire || expireReason.trim().length < 3}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-neutral-950 disabled:opacity-40 cursor-pointer"
                >
                  {submittingExpire && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{submittingExpire ? t('scamRisk.expireModalSubmitting') : t('scamRisk.expireModalConfirm')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
