import React, { useState, useEffect, useCallback } from 'react';
import {
  MessageSquare,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Lock,
  Unlock,
  Power,
  SlidersHorizontal,
  Crown,
  Server,
  Copy,
  Check,
  Trash2,
} from 'lucide-react';
import { useLanguage, ensureDomainLocalePacks } from '../../context/LanguageContext';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';

interface AdminSellerDiscordBotsPanelProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminSellerDiscordBotsPanel: React.FC<AdminSellerDiscordBotsPanelProps> = ({
  onShowToast,
}) => {
  const { t, language, formatCurrency } = useLanguage();

  const [loading, setLoading] = useState<boolean>(true);
  const [savingPolicy, setSavingPolicy] = useState<boolean>(false);
  const [syncingPlatform, setSyncingPlatform] = useState<boolean>(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [platformBot, setPlatformBot] = useState<{
    configured: boolean;
    app_id: string | null;
    has_public_key: boolean;
    has_bot_token: boolean;
    interactions_endpoint_url: string;
  }>({
    configured: false,
    app_id: null,
    has_public_key: false,
    has_bot_token: false,
    interactions_endpoint_url: '',
  });
  const [policy, setPolicy] = useState<{
    global_enabled: boolean;
    require_approval: boolean;
    byo_require_pro: boolean;
  }>({ global_enabled: true, require_approval: true, byo_require_pro: false });
  const [bots, setBots] = useState<any[]>([]);
  const [guildLinks, setGuildLinks] = useState<any[]>([]);

  const [reasonModal, setReasonModal] = useState<{ mode: 'reject' | 'lock'; row: any } | null>(null);
  const [reasonInput, setReasonInput] = useState<string>('');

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

  const copyText = (key: string, val: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/seller-discord-bots', {
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        if (data.platform_bot) setPlatformBot(data.platform_bot);
        if (data.policy) setPolicy(data.policy);
        setBots(Array.isArray(data.bots) ? data.bots : []);
        setGuildLinks(Array.isArray(data.guild_links) ? data.guild_links : []);
      } else {
        onShowToast?.(t('adminSellerDiscordBots.loadErrorTitle'), data.error || t('adminSellerDiscordBots.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerDiscordBots.loadErrorTitle'), t('adminSellerDiscordBots.connectionError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [onShowToast, t]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handlePolicyToggle = async (
    patch: Partial<{ global_enabled: boolean; require_approval: boolean; byo_require_pro: boolean }>
  ) => {
    setSavingPolicy(true);
    try {
      const res = await fetch('/api/admin/seller-discord-bots/policy', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(patch),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success && data.policy) {
        setPolicy(data.policy);
        onShowToast?.(t('adminSellerDiscordBots.policySavedTitle'), t('adminSellerDiscordBots.policySavedDesc'), 'success');
      } else {
        onShowToast?.(t('adminSellerDiscordBots.actionErrTitle'), data.error || t('adminSellerDiscordBots.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerDiscordBots.actionErrTitle'), t('adminSellerDiscordBots.connectionError'), 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSyncPlatform = async () => {
    setSyncingPlatform(true);
    try {
      const res = await fetch('/api/admin/seller-discord-bots/sync-platform-commands', {
        method: 'POST',
        headers: getAdminHeaders(),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast?.(t('adminSellerDiscordBots.syncOkTitle'), t('adminSellerDiscordBots.syncOkDesc'), 'success');
      } else {
        onShowToast?.(t('adminSellerDiscordBots.actionErrTitle'), data.error || t('adminSellerDiscordBots.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerDiscordBots.actionErrTitle'), t('adminSellerDiscordBots.connectionError'), 'error');
    } finally {
      setSyncingPlatform(false);
    }
  };

  const runSellerAction = async (
    sellerId: string,
    action: 'approve' | 'reject' | 'lock' | 'unlock' | 'unlink_guild',
    body: Record<string, unknown> = {}
  ) => {
    const k = `${sellerId}:${action}:${String(body.guild_id || '')}`;
    setBusyKey(k);
    try {
      const res = await fetch(`/api/admin/seller-discord-bots/${encodeURIComponent(sellerId)}/${action}`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        setReasonModal(null);
        setReasonInput('');
        onShowToast?.(t('adminSellerDiscordBots.actionOkTitle'), `${action.toUpperCase()} — ${sellerId}`, 'success');
        await fetchOverview();
      } else {
        onShowToast?.(t('adminSellerDiscordBots.actionErrTitle'), data.error || t('adminSellerDiscordBots.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerDiscordBots.actionErrTitle'), t('adminSellerDiscordBots.connectionError'), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const pendingCount = bots.filter((b) => b.approval_status === 'PENDING_APPROVAL').length;
  const lockedCount = bots.filter((b) => b.admin_locked).length;

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header + 3 Master Policy Switches */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              <span>{t('adminSellerDiscordBots.title')}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('adminSellerDiscordBots.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={fetchOverview}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('adminSellerDiscordBots.refreshBtn')}</span>
          </button>
        </div>

        {/* Platform Bot Mode 1 Status Card */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Server className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                {t('adminSellerDiscordBots.platformCardTitle')}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  platformBot.configured
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                }`}
              >
                {platformBot.configured
                  ? t('adminSellerDiscordBots.platformConfigured')
                  : t('adminSellerDiscordBots.platformMissing')}
              </span>
            </div>
            <button
              type="button"
              disabled={!platformBot.configured || syncingPlatform}
              onClick={handleSyncPlatform}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingPlatform ? 'animate-spin' : ''}`} />
              <span>
                {syncingPlatform
                  ? t('adminSellerDiscordBots.syncingPlatform')
                  : t('adminSellerDiscordBots.syncPlatformBtn')}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
            <span>
              <strong>{t('adminSellerDiscordBots.platformAppId')}</strong>{' '}
              <code>{platformBot.app_id || t('adminSellerDiscordBots.missingLabel')}</code>
            </span>
            <span>
              <strong>{t('adminSellerDiscordBots.platformPublicKey')}</strong>{' '}
              {platformBot.has_public_key
                ? t('adminSellerDiscordBots.presentLabel')
                : t('adminSellerDiscordBots.missingLabel')}
            </span>
            <span>
              <strong>{t('adminSellerDiscordBots.platformBotToken')}</strong>{' '}
              {platformBot.has_bot_token
                ? t('adminSellerDiscordBots.presentLabel')
                : t('adminSellerDiscordBots.missingLabel')}
            </span>
          </div>

          {platformBot.interactions_endpoint_url && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-semibold text-slate-600 dark:text-slate-400">
                {t('adminSellerDiscordBots.platformEndpoint')}
              </span>
              <code className="font-mono text-indigo-700 dark:text-indigo-300 break-all">
                {platformBot.interactions_endpoint_url}
              </code>
              <button
                type="button"
                onClick={() => copyText('plat_ep', platformBot.interactions_endpoint_url)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:text-slate-200 font-bold"
              >
                {copiedKey === 'plat_ep' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>
                  {copiedKey === 'plat_ep'
                    ? t('adminSellerDiscordBots.copiedBtn')
                    : t('adminSellerDiscordBots.copyBtn')}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* 3 Governance Switches */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Power className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t('adminSellerDiscordBots.policyGlobalTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {policy.global_enabled
                  ? t('adminSellerDiscordBots.policyGlobalOn')
                  : t('adminSellerDiscordBots.policyGlobalOff')}
              </p>
            </div>
            <input
              type="checkbox"
              role="switch"
              {...({ switch: '' } as any)}
              disabled={savingPolicy}
              checked={policy.global_enabled}
              onChange={(e) => handlePolicyToggle({ global_enabled: e.target.checked })}
              className="w-5 h-5 accent-emerald-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{t('adminSellerDiscordBots.policyApprovalTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {policy.require_approval
                  ? t('adminSellerDiscordBots.policyApprovalOn')
                  : t('adminSellerDiscordBots.policyApprovalOff')}
              </p>
            </div>
            <input
              type="checkbox"
              role="switch"
              {...({ switch: '' } as any)}
              disabled={savingPolicy}
              checked={policy.require_approval}
              onChange={(e) => handlePolicyToggle({ require_approval: e.target.checked })}
              className="w-5 h-5 accent-amber-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Crown className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{t('adminSellerDiscordBots.policyProTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {policy.byo_require_pro
                  ? t('adminSellerDiscordBots.policyProOn')
                  : t('adminSellerDiscordBots.policyProOff')}
              </p>
            </div>
            <input
              type="checkbox"
              role="switch"
              {...({ switch: '' } as any)}
              disabled={savingPolicy}
              checked={policy.byo_require_pro}
              onChange={(e) => handlePolicyToggle({ byo_require_pro: e.target.checked })}
              className="w-5 h-5 accent-indigo-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 shrink-0"
            />
          </label>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('adminSellerDiscordBots.kpiTotalBots')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{bots.length}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('adminSellerDiscordBots.kpiPending')}
          </div>
          <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">{pendingCount}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('adminSellerDiscordBots.kpiLocked')}
          </div>
          <div className="text-xl font-extrabold text-rose-600 dark:text-rose-400 mt-1">{lockedCount}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('adminSellerDiscordBots.kpiLinkedGuilds')}
          </div>
          <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1">{guildLinks.length}</div>
        </div>
      </div>

      {/* Seller BYO Bots Table (Rule 9: table-fixed w-full, 100% column sum, zero overflow at 1366x768) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
          {t('adminSellerDiscordBots.byoTableTitle')}
        </h3>
        {bots.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            {t('adminSellerDiscordBots.byoTableEmpty')}
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={t('adminSellerDiscordBots.byoTableTitle')}
            className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"
          >
            <table className="table-fixed w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th scope="col" className="w-[22%] px-3 py-2 text-left font-bold">
                    {t('adminSellerDiscordBots.colShop')}
                  </th>
                  <th scope="col" className="w-[22%] px-3 py-2 text-left font-bold">
                    {t('adminSellerDiscordBots.colMode')}
                  </th>
                  <th scope="col" className="w-[18%] px-3 py-2 text-left font-bold">
                    {t('adminSellerDiscordBots.colStatus')}
                  </th>
                  <th scope="col" className="w-[16%] px-3 py-2 text-right font-bold">
                    {t('adminSellerDiscordBots.colMetrics')}
                  </th>
                  <th scope="col" className="w-[22%] px-3 py-2 text-right font-bold">
                    {t('adminSellerDiscordBots.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {bots.map((row) => (
                  <tr key={row.seller_id}>
                    <td className="px-3 py-2.5 truncate" title={`${row.seller_name} (${row.seller_slug})`}>
                      <div className="font-bold text-slate-900 dark:text-white truncate">{row.seller_name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{row.seller_slug}</div>
                    </td>
                    <td className="px-3 py-2.5 truncate" title={row.application_id || row.mode}>
                      <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{row.mode}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {row.application_id || '-'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          row.admin_locked
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                            : row.approval_status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : row.approval_status === 'PENDING_APPROVAL'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                        }`}
                      >
                        {row.admin_locked ? 'LOCKED' : row.approval_status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-300 truncate">
                      <div>{row.total_bot_orders}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {formatCurrency(row.total_bot_revenue_vnd || 0)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        {row.approval_status !== 'APPROVED' && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => runSellerAction(row.seller_id, 'approve')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>{t('adminSellerDiscordBots.approveBtn')}</span>
                          </button>
                        )}
                        {row.approval_status === 'PENDING_APPROVAL' && (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => {
                              setReasonInput('');
                              setReasonModal({ mode: 'reject', row });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-white disabled:opacity-50"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>{t('adminSellerDiscordBots.rejectBtn')}</span>
                          </button>
                        )}
                        {row.admin_locked ? (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => runSellerAction(row.seller_id, 'unlock')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>{t('adminSellerDiscordBots.unlockBtn')}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => {
                              setReasonInput('');
                              setReasonModal({ mode: 'lock', row });
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                          >
                            <Lock className="w-3 h-3" />
                            <span>{t('adminSellerDiscordBots.lockBtn')}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active Mode 1 Guild Links Table */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
          {t('adminSellerDiscordBots.guildTableTitle')}
        </h3>
        {guildLinks.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            {t('adminSellerDiscordBots.guildTableEmpty')}
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={t('adminSellerDiscordBots.guildTableTitle')}
            className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"
          >
            <table className="table-fixed w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th scope="col" className="w-[34%] px-3 py-2 text-left font-bold">
                    {t('adminSellerDiscordBots.colGuild')}
                  </th>
                  <th scope="col" className="w-[28%] px-3 py-2 text-left font-bold">
                    {t('adminSellerDiscordBots.colLinkedShop')}
                  </th>
                  <th scope="col" className="w-[22%] px-3 py-2 text-left font-bold">
                    {t('adminSellerDiscordBots.colLinkedAt')}
                  </th>
                  <th scope="col" className="w-[16%] px-3 py-2 text-right font-bold">
                    {t('adminSellerDiscordBots.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {guildLinks.map((g) => (
                  <tr key={`${g.seller_id}:${g.guild_id}`}>
                    <td className="px-3 py-2.5 truncate" title={`${g.guild_name || g.guild_id} (${g.guild_id})`}>
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {g.guild_name || g.guild_id}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {g.guild_id}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 truncate" title={g.seller_name || g.seller_id}>
                      <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {g.seller_name || g.seller_id}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{g.seller_slug}</div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400 truncate">
                      {g.linked_at ? new Date(g.linked_at).toLocaleDateString() : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => runSellerAction(g.seller_id, 'unlink_guild', { guild_id: g.guild_id })}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-300 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t('adminSellerDiscordBots.unlinkBtn')}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Native <dialog> Moderation Reason Modal */}
      <AccessibleModalShell
        isOpen={Boolean(reasonModal)}
        onClose={() => busyKey === null && setReasonModal(null)}
        disableDismiss={busyKey !== null}
        labelledBy="admin-discord-reason-title"
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-slate-900 dark:text-white"
      >
        <h2 id="admin-discord-reason-title" className="text-base font-extrabold">
          {reasonModal?.mode === 'lock'
            ? t('adminSellerDiscordBots.reasonModalLockTitle')
            : t('adminSellerDiscordBots.reasonModalRejectTitle')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">{t('adminSellerDiscordBots.reasonModalDesc')}</p>
        <input
          type="text"
          value={reasonInput}
          onChange={(e) => setReasonInput(e.target.value)}
          placeholder={t('adminSellerDiscordBots.reasonPlaceholder')}
          className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
        />
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={() => setReasonModal(null)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
          >
            {t('adminSellerDiscordBots.cancelBtn')}
          </button>
          <button
            type="button"
            disabled={busyKey !== null || !reasonModal}
            onClick={() => {
              if (!reasonModal) return;
              runSellerAction(
                reasonModal.row.seller_id,
                reasonModal.mode,
                reasonModal.mode === 'lock' ? { reason: reasonInput } : { note: reasonInput }
              );
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white"
          >
            {t('adminSellerDiscordBots.confirmBtn')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};

export default AdminSellerDiscordBotsPanel;
