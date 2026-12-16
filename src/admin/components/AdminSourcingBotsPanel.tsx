import React, { useState, useEffect, useCallback } from 'react';
import {
  Radar,
  RefreshCw,
  Power,
  Zap,
  Lock,
  Unlock,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Clock,
} from 'lucide-react';
import { useLanguage, ensureDomainLocalePacks } from '../../context/LanguageContext';

interface AdminSourcingBotsPanelProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

interface AdminSourcingConfigRow {
  id: string;
  seller_id: string;
  seller_name: string;
  seller_slug: string;
  source_api_url: string;
  publish_mode: 'APPROVAL_REQUIRED' | 'AUTO_PUBLISH';
  daily_publish_limit: number;
  is_enabled: boolean;
  admin_locked: boolean;
  admin_lock_reason: string | null;
  last_synced_at: string | null;
  last_sync_status: string | null;
}

interface AutoShopLogRow {
  id: string;
  member_id: string;
  member_username?: string | null;
  member_email?: string | null;
  requested_slug: string;
  risk_score: number;
  risk_reasons_json: string;
  decision: 'AUTO_APPROVED' | 'QUEUED_REVIEW' | 'BLOCKED_SPAM';
  seller_id: string | null;
  created_at: string;
}

export const AdminSourcingBotsPanel: React.FC<AdminSourcingBotsPanelProps> = ({
  onShowToast,
}) => {
  const { t, language } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [busySellerId, setBusySellerId] = useState<string | null>(null);
  const [policy, setPolicy] = useState({ global_enabled: true, allow_auto_publish: true });
  const [stats, setStats] = useState({
    total_configs: 0,
    auto_publish_configs: 0,
    locked_configs: 0,
    pending_candidates: 0,
    published_candidates: 0,
  });
  const [configs, setConfigs] = useState<AdminSourcingConfigRow[]>([]);
  const [logs, setLogs] = useState<AutoShopLogRow[]>([]);

  useEffect(() => {
    ensureDomainLocalePacks(['admin-ops'], language).catch(() => {});
  }, [language]);

  const getAdminHeaders = () => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = `Bearer ${token}`;
    if (syncKey) h['X-Admin-Key'] = syncKey;
    return h;
  };

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/sourcing-bots', {
        headers: getAdminHeaders(),
        credentials: 'include',
      });
      const data = (await res.json().catch(() => null)) as any;
      if (res.ok && data?.success) {
        if (data.global_policy) setPolicy(data.global_policy);
        if (data.stats) setStats(data.stats);
        setConfigs(Array.isArray(data.configs) ? data.configs : []);
        setLogs(Array.isArray(data.onboarding_logs) ? data.onboarding_logs : []);
      } else {
        onShowToast?.(t('adminSourcingBots.toastError'), data?.error || t('adminSourcingBots.toastLoadFailed'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSourcingBots.toastError'), t('adminSourcingBots.toastLoadFailed'), 'error');
    } finally {
      setLoading(false);
    }
  }, [onShowToast, t]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleTogglePolicy = async (field: 'global_enabled' | 'allow_auto_publish') => {
    setSavingPolicy(true);
    try {
      const nextVal = !policy[field];
      const res = await fetch('/api/admin/sourcing-bots', {
        method: 'POST',
        headers: getAdminHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          action: 'update_policy',
          [field]: nextVal,
        }),
      });
      const data = (await res.json().catch(() => null)) as any;
      if (!res.ok || !data?.success) {
        onShowToast?.(t('adminSourcingBots.toastError'), data?.error || t('adminSourcingBots.toastActionFailed'), 'error');
        return;
      }
      setPolicy(data.global_policy);
      onShowToast?.(t('adminSourcingBots.toastSuccess'), t('adminSourcingBots.toastPolicySaved'), 'success');
    } catch {
      onShowToast?.(t('adminSourcingBots.toastError'), t('adminSourcingBots.toastActionFailed'), 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleToggleLock = async (row: AdminSourcingConfigRow) => {
    setBusySellerId(row.seller_id);
    try {
      const nextLocked = !row.admin_locked;
      const res = await fetch('/api/admin/sourcing-bots', {
        method: 'POST',
        headers: getAdminHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          action: 'lock_seller',
          seller_id: row.seller_id,
          admin_locked: nextLocked,
          reason: nextLocked ? 'Locked by Admin Sourcing Governance' : '',
        }),
      });
      const data = (await res.json().catch(() => null)) as any;
      if (!res.ok || !data?.success) {
        onShowToast?.(t('adminSourcingBots.toastError'), data?.error || t('adminSourcingBots.toastActionFailed'), 'error');
        return;
      }
      onShowToast?.(
        t('adminSourcingBots.toastSuccess'),
        nextLocked ? t('adminSourcingBots.toastSellerLocked') : t('adminSourcingBots.toastSellerUnlocked'),
        'success'
      );
      await fetchOverview();
    } catch {
      onShowToast?.(t('adminSourcingBots.toastError'), t('adminSourcingBots.toastActionFailed'), 'error');
    } finally {
      setBusySellerId(null);
    }
  };

  const renderDecisionBadge = (decision: AutoShopLogRow['decision']) => {
    if (decision === 'AUTO_APPROVED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span className="truncate">{t('adminSourcingBots.decisionApproved')}</span>
        </span>
      );
    }
    if (decision === 'BLOCKED_SPAM') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <XCircle className="w-3 h-3 shrink-0" />
          <span className="truncate">{t('adminSourcingBots.decisionBlocked')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
        <Clock className="w-3 h-3 shrink-0" />
        <span className="truncate">{t('adminSourcingBots.decisionQueued')}</span>
      </span>
    );
  };

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>{t('adminSourcingBots.loading')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header + Global Governance Switches */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Radar className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>{t('adminSourcingBots.title')}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('adminSourcingBots.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={fetchOverview}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 w-fit"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('adminSourcingBots.btnRefresh')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Power className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t('adminSourcingBots.switchGlobalTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {t('adminSourcingBots.switchGlobalDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={savingPolicy}
              onClick={() => handleTogglePolicy('global_enabled')}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 ${
                policy.global_enabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-rose-600 text-white'
              }`}
            >
              {policy.global_enabled ? t('adminSourcingBots.stateOn') : t('adminSourcingBots.stateOff')}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{t('adminSourcingBots.switchAutoTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {t('adminSourcingBots.switchAutoDesc')}
              </p>
            </div>
            <button
              type="button"
              disabled={savingPolicy}
              onClick={() => handleTogglePolicy('allow_auto_publish')}
              className={`px-3 py-1.5 rounded-xl text-xs font-extrabold shrink-0 ${
                policy.allow_auto_publish
                  ? 'bg-sky-600 text-white'
                  : 'bg-amber-600 text-white'
              }`}
            >
              {policy.allow_auto_publish ? t('adminSourcingBots.stateOn') : t('adminSourcingBots.stateOff')}
            </button>
          </div>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{t('adminSourcingBots.kpiConfigs')}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{stats.total_configs}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{t('adminSourcingBots.kpiAutoMode')}</div>
            <div className="text-xl font-black text-sky-600 dark:text-sky-400 mt-0.5">{stats.auto_publish_configs}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{t('adminSourcingBots.kpiPending')}</div>
            <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5">{stats.pending_candidates}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{t('adminSourcingBots.kpiPublished')}</div>
            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.published_candidates}</div>
          </div>
        </div>
      </div>

      {/* Table 1: Seller Sourcing Bot Configs (table-fixed w-full = 100%) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>{t('adminSourcingBots.configsTitle')} ({configs.length})</span>
        </h3>
        {configs.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('adminSourcingBots.configsEmpty')}
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="table-fixed w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <th className="w-[22%] py-2 pr-2">{t('adminSourcingBots.colShop')}</th>
                  <th className="w-[26%] py-2 pr-2">{t('adminSourcingBots.colSourceUrl')}</th>
                  <th className="w-[16%] py-2 pr-2">{t('adminSourcingBots.colMode')}</th>
                  <th className="w-[10%] py-2 pr-2">{t('adminSourcingBots.colLimit')}</th>
                  <th className="w-[12%] py-2 pr-2">{t('adminSourcingBots.colStatus')}</th>
                  <th className="w-[14%] py-2 text-right">{t('adminSourcingBots.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {configs.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-2">
                      <div className="font-bold text-slate-900 dark:text-white truncate" title={row.seller_name}>
                        {row.seller_name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {row.seller_slug || row.seller_id}
                      </div>
                    </td>
                    <td className="py-2.5 pr-2 font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate" title={row.source_api_url}>
                      {row.source_api_url}
                    </td>
                    <td className="py-2.5 pr-2">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                          row.publish_mode === 'AUTO_PUBLISH'
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                        }`}
                      >
                        {row.publish_mode}
                      </span>
                    </td>
                    <td className="py-2.5 pr-2 font-mono font-bold text-slate-700 dark:text-slate-300">
                      {row.daily_publish_limit}/d
                    </td>
                    <td className="py-2.5 pr-2">
                      {row.admin_locked ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
                          <Lock className="w-3 h-3" /> {t('adminSourcingBots.badgeLocked')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> {t('adminSourcingBots.badgeActive')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busySellerId === row.seller_id}
                        onClick={() => handleToggleLock(row)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white disabled:opacity-50 ${
                          row.admin_locked ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
                        }`}
                      >
                        {row.admin_locked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                        <span>{row.admin_locked ? t('adminSourcingBots.btnUnlock') : t('adminSourcingBots.btnLock')}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Table 2: Auto-Shop Anti-Spam Onboarding Logs (table-fixed w-full = 100%) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span>{t('adminSourcingBots.logsTitle')} ({logs.length})</span>
        </h3>
        {logs.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('adminSourcingBots.logsEmpty')}
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="table-fixed w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <th className="w-[22%] py-2 pr-2">{t('adminSourcingBots.colMember')}</th>
                  <th className="w-[22%] py-2 pr-2">{t('adminSourcingBots.colRequestedSlug')}</th>
                  <th className="w-[12%] py-2 pr-2">{t('adminSourcingBots.colRiskScore')}</th>
                  <th className="w-[26%] py-2 pr-2">{t('adminSourcingBots.colReasons')}</th>
                  <th className="w-[18%] py-2 text-right">{t('adminSourcingBots.colDecision')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-2">
                      <div className="font-bold text-slate-900 dark:text-white truncate" title={log.member_username || log.member_id}>
                        {log.member_username || log.member_id}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={log.member_email || ''}>
                        {log.member_email || '-'}
                      </div>
                    </td>
                    <td className="py-2.5 pr-2 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate" title={log.requested_slug}>
                      {log.requested_slug}
                    </td>
                    <td className="py-2.5 pr-2 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {log.risk_score}/100
                    </td>
                    <td className="py-2.5 pr-2 text-[11px] text-slate-600 dark:text-slate-300 truncate" title={log.risk_reasons_json}>
                      {log.risk_reasons_json}
                    </td>
                    <td className="py-2.5 text-right">{renderDecisionBadge(log.decision)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminSourcingBotsPanel;
