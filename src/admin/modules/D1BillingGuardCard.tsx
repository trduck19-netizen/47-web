import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, RefreshCw, Save, Zap, Clock, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface D1BillingGuardCardProps {
  onShowToast?: (msg: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

type D1GuardMode = 'AUTO' | 'FORCE_ON' | 'FORCE_OFF';

interface D1GuardConfig {
  enabled: boolean;
  mode: D1GuardMode;
  warn_rows_read: number;
  trip_rows_read: number;
  billing_cycle_day: number;
  updated_at?: string;
  updated_by?: string;
}

interface D1KillSwitchState {
  active: boolean;
  mode: D1GuardMode;
  reason: string;
  rows_read: number;
  rows_written: number;
  warn_rows_read: number;
  trip_rows_read: number;
  billing_period_start: string;
  checked_at: string;
  last_error?: string | null;
}

interface D1GuardLogEntry {
  id: string;
  actor_name: string;
  action: string;
  severity: string;
  ip_address: string;
  created_at: string;
  details?: any;
}

function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function formatNum(val: number | undefined | null): string {
  const num = Number(val ?? 0);
  return Number.isFinite(num) ? num.toLocaleString('en-US') : '0';
}

export const D1BillingGuardCard: React.FC<D1BillingGuardCardProps> = ({ onShowToast }) => {
  const { t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [kvBound, setKvBound] = useState(false);
  const [workerConfigured, setWorkerConfigured] = useState(false);

  const [enabled, setEnabled] = useState(true);
  const [mode, setMode] = useState<D1GuardMode>('AUTO');
  const [warnRowsRead, setWarnRowsRead] = useState('5000000000');
  const [tripRowsRead, setTripRowsRead] = useState('20000000000');
  const [billingCycleDay, setBillingCycleDay] = useState('1');

  const [state, setState] = useState<D1KillSwitchState | null>(null);
  const [logs, setLogs] = useState<D1GuardLogEntry[]>([]);
  // P2-5 (H3-7): a failed GET must never render a green STANDBY badge or allow saving stale defaults.
  const [loadError, setLoadError] = useState<string | null>(null);

  const applyPayload = useCallback((data: any) => {
    setKvBound(Boolean(data?.kv_bound));
    setWorkerConfigured(Boolean(data?.worker_configured));
    if (data?.config) {
      const cfg = data.config as D1GuardConfig;
      setEnabled(Boolean(cfg.enabled));
      setMode(cfg.mode || 'AUTO');
      setWarnRowsRead(String(cfg.warn_rows_read ?? 5000000000));
      setTripRowsRead(String(cfg.trip_rows_read ?? 20000000000));
      setBillingCycleDay(String(cfg.billing_cycle_day ?? 1));
    }
    if (data?.state) {
      setState(data.state as D1KillSwitchState);
    }
    if (Array.isArray(data?.recent_logs)) {
      setLogs(data.recent_logs);
    }
  }, []);

  const loadGuardState = useCallback(async () => {
    setLoading(true);
    setForbidden(false);
    try {
      const res = await fetch('/api/admin/d1-guard', {
        method: 'GET',
        headers: getAuthHeaders(),
        signal: AbortSignal.timeout(10000),
      });
      if (res.status === 401 || res.status === 403) {
        setForbidden(true);
        setLoadError(null);
        return;
      }
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        applyPayload(data);
        setLoadError(null);
      } else {
        setLoadError(String(data?.error || data?.code || `HTTP ${res.status}`));
      }
    } catch (err: any) {
      setLoadError(String(err?.message || 'NETWORK_ERROR'));
    } finally {
      setLoading(false);
    }
  }, [applyPayload]);

  useEffect(() => {
    loadGuardState();
  }, [loadGuardState]);

  const handleSave = async () => {
    if (loadError) {
      onShowToast?.(t('d1Guard.saveDisabledOnLoadError'), 'error');
      return;
    }
    const warnNum = Number(warnRowsRead);
    const tripNum = Number(tripRowsRead);
    const cycleNum = Number(billingCycleDay);
    if (!Number.isFinite(warnNum) || warnNum < 0 || !Number.isFinite(tripNum) || tripNum < 100 || tripNum < warnNum) {
      onShowToast?.(t('d1Guard.validationThresholdError'), 'error');
      return;
    }
    if (!Number.isInteger(cycleNum) || cycleNum < 1 || cycleNum > 31) {
      onShowToast?.(t('d1Guard.validationCycleError'), 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/d1-guard', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          enabled,
          mode,
          warn_rows_read: Math.floor(warnNum),
          trip_rows_read: Math.floor(tripNum),
          billing_cycle_day: cycleNum,
        }),
        signal: AbortSignal.timeout(12000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        onShowToast?.(data?.error || t('d1Guard.saveError'), 'error');
        return;
      }
      applyPayload(data);
      onShowToast?.(t('d1Guard.saveSuccess'), 'success');
    } catch (err: any) {
      onShowToast?.(err?.message || t('d1Guard.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    setRunningNow(true);
    try {
      const res = await fetch('/api/admin/d1-guard', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'run_now' }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        // HTTP 502 still carries the latest config/state so the card shows last_error instead of a stale green badge.
        if (data?.state || data?.config) {
          applyPayload(data);
        }
        onShowToast?.(data?.error || t('d1Guard.runNowError'), 'error');
        return;
      }
      applyPayload(data);
      onShowToast?.(t('d1Guard.runNowSuccess'), 'success');
    } catch (err: any) {
      onShowToast?.(err?.message || t('d1Guard.runNowError'), 'error');
    } finally {
      setRunningNow(false);
    }
  };

  const getActionLabel = (action: string) => {
    switch (action) {
      case 'D1_KILL_SWITCH_TRIPPED':
        return t('d1Guard.actionTripped');
      case 'D1_KILL_SWITCH_RECOVERED':
        return t('d1Guard.actionRecovered');
      case 'D1_KILL_SWITCH_WARN':
        return t('d1Guard.actionWarn');
      default:
        return t('d1Guard.actionConfigUpdated');
    }
  };

  return (
    <section
      data-testid="d1-billing-guard-card"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm text-slate-900 dark:text-white space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`p-2.5 rounded-lg border shrink-0 ${
              state?.active || loadError
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
            }`}
          >
            {state?.active || loadError ? <ShieldAlert className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {t('d1Guard.title')}
              </h3>
              {!loading && !forbidden && !loadError && (
                <span
                  data-testid="d1-guard-status-badge"
                  className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                    state?.active
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                  }`}
                >
                  {state?.active ? t('d1Guard.badgeTripped') : t('d1Guard.badgeStandby')}
                </span>
              )}
              {!loading && !forbidden && (
                <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {kvBound && workerConfigured ? t('d1Guard.infraReady') : t('d1Guard.infraPartial')}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('d1Guard.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadGuardState}
            disabled={loading}
            className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('d1Guard.refreshBtn')}</span>
          </button>
          {!forbidden && (
            <button
              type="button"
              data-testid="d1-guard-run-now-btn"
              onClick={handleRunNow}
              disabled={runningNow || loading}
              className="bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <Zap className={`w-3.5 h-3.5 ${runningNow ? 'animate-pulse' : ''}`} />
              <span>{runningNow ? t('d1Guard.checkingNow') : t('d1Guard.runNowBtn')}</span>
            </button>
          )}
        </div>
      </div>

      {!forbidden && loadError && (
        <div
          data-testid="d1-guard-load-error-banner"
          role="alert"
          className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="font-semibold">{t('d1Guard.loadErrorBanner')}</div>
            <div className="font-mono text-[11px] truncate" title={loadError}>
              {loadError}
            </div>
          </div>
        </div>
      )}

      {!forbidden && !loadError && state?.last_error && (
        <div
          data-testid="d1-guard-last-error"
          className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="font-semibold">{t('d1Guard.lastCheckErrorLabel')}: </span>
            <span className="font-mono text-[11px] break-words" title={state.last_error}>
              {state.last_error}
            </span>
          </div>
        </div>
      )}

      {forbidden ? (
        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t('d1Guard.superAdminOnlyNote')}</span>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('d1Guard.metricRowsRead')}
              </div>
              <div className="text-sm sm:text-base font-extrabold font-mono text-slate-900 dark:text-white mt-0.5 truncate" title={formatNum(state?.rows_read)}>
                {formatNum(state?.rows_read)}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('d1Guard.metricThresholds')}
              </div>
              <div className="text-xs font-bold font-mono text-amber-600 dark:text-amber-400 mt-1 truncate">
                {formatNum(state?.warn_rows_read)} / {formatNum(state?.trip_rows_read)}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('d1Guard.metricPeriodStart')}
              </div>
              <div className="text-xs font-bold font-mono text-cyan-700 dark:text-cyan-400 mt-1">
                {state?.billing_period_start || '--'}
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>{t('d1Guard.metricLastChecked')}</span>
              </div>
              <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 mt-1 truncate" title={state?.checked_at || ''}>
                {state?.checked_at ? new Date(state.checked_at).toLocaleString() : '--'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end pt-1">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('d1Guard.fieldEnabled')}
              </label>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                data-testid="d1-guard-enabled-toggle"
                onClick={() => setEnabled((prev) => !prev)}
                className={`w-full px-3 py-2 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  enabled
                    ? 'bg-emerald-600 text-white border-emerald-500'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                }`}
              >
                {enabled ? t('d1Guard.enabledOn') : t('d1Guard.enabledOff')}
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('d1Guard.fieldMode')}
              </label>
              <select
                data-testid="d1-guard-mode-select"
                value={mode}
                onChange={(e) => setMode(e.target.value as D1GuardMode)}
                className="w-full px-2.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                <option value="AUTO">{t('d1Guard.modeAuto')}</option>
                <option value="FORCE_ON">{t('d1Guard.modeForceOn')}</option>
                <option value="FORCE_OFF">{t('d1Guard.modeForceOff')}</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('d1Guard.fieldWarnThreshold')}
              </label>
              <input
                data-testid="d1-guard-warn-input"
                type="number"
                min={0}
                value={warnRowsRead}
                onChange={(e) => setWarnRowsRead(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                {t('d1Guard.fieldTripThreshold')}
              </label>
              <input
                data-testid="d1-guard-trip-input"
                type="number"
                min={100}
                value={tripRowsRead}
                onChange={(e) => setTripRowsRead(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-end gap-2">
              <div className="w-20 shrink-0">
                <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1 truncate" title={t('d1Guard.fieldCycleDay')}>
                  {t('d1Guard.fieldCycleDay')}
                </label>
                <input
                  data-testid="d1-guard-cycle-input"
                  type="number"
                  min={1}
                  max={31}
                  value={billingCycleDay}
                  onChange={(e) => setBillingCycleDay(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="button"
                data-testid="d1-guard-save-btn"
                onClick={handleSave}
                disabled={saving || loading || Boolean(loadError)}
                title={loadError ? t('d1Guard.saveDisabledOnLoadError') : undefined}
                className="flex-1 bg-purple-600 hover:bg-purple-500 text-white px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? t('d1Guard.savingBtn') : t('d1Guard.saveBtn')}</span>
              </button>
            </div>
          </div>

          <div className="pt-2">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              {t('d1Guard.auditTableTitle')}
            </div>
            {logs.length === 0 ? (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/40 border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                {t('d1Guard.auditEmpty')}
              </div>
            ) : (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <table data-testid="d1-guard-history-table" className="table-fixed w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="w-[18%] px-2.5 py-2 font-bold truncate">{t('d1Guard.colTime')}</th>
                      <th className="w-[22%] px-2.5 py-2 font-bold truncate">{t('d1Guard.colAction')}</th>
                      <th className="w-[18%] px-2.5 py-2 font-bold truncate">{t('d1Guard.colRowsRead')}</th>
                      <th className="w-[18%] px-2.5 py-2 font-bold truncate">{t('d1Guard.colThreshold')}</th>
                      <th className="w-[24%] px-2.5 py-2 font-bold truncate">{t('d1Guard.colReason')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {logs.slice(0, 8).map((row) => {
                      const d = row.details || {};
                      const rowsVal = d.rows_read ?? d.next_config?.trip_rows_read ?? null;
                      const threshVal = d.trip_rows_read ?? d.next_config?.trip_rows_read ?? null;
                      const reasonText = d.reason || (d.next_config ? `${d.next_config.mode}` : row.actor_name);
                      return (
                        <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-2.5 py-2 font-mono text-[11px] truncate text-slate-600 dark:text-slate-400" title={row.created_at}>
                            {row.created_at}
                          </td>
                          <td className="px-2.5 py-2 font-semibold truncate" title={row.action}>
                            {getActionLabel(row.action)}
                          </td>
                          <td className="px-2.5 py-2 font-mono truncate" title={rowsVal !== null ? formatNum(rowsVal) : '--'}>
                            {rowsVal !== null ? formatNum(rowsVal) : '--'}
                          </td>
                          <td className="px-2.5 py-2 font-mono truncate" title={threshVal !== null ? formatNum(threshVal) : '--'}>
                            {threshVal !== null ? formatNum(threshVal) : '--'}
                          </td>
                          <td className="px-2.5 py-2 truncate text-slate-600 dark:text-slate-400" title={String(reasonText || '')}>
                            {String(reasonText || '--')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};
