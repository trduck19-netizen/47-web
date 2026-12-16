import React, { useState, useEffect, useCallback, Suspense } from 'react';
import {
  Bot,
  MessageSquare,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Lock,
  Unlock,
  Activity,
  Power,
  ShieldAlert,
  Search,
  SlidersHorizontal,
  ExternalLink,
  Radar,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const LazyAdminSellerDiscordBotsPanel = lazyWithRetry(() => import('../components/AdminSellerDiscordBotsPanel'));
const LazyAdminSourcingBotsPanel = lazyWithRetry(() => import('../components/AdminSourcingBotsPanel'));

type AdminBotChannelTab = 'telegram' | 'discord' | 'sourcing';

function readInitialAdminBotChannel(): AdminBotChannelTab {
  if (typeof window === 'undefined') return 'telegram';
  const h = String(window.location.hash || '').toLowerCase();
  const s = String(window.location.search || '').toLowerCase();
  if (h.includes('sourcing') || s.includes('channel=sourcing')) return 'sourcing';
  if (h.includes('discord') || s.includes('channel=discord')) return 'discord';
  return 'telegram';
}

interface AdminSellerTelegramBotsModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

type StatusFilter = 'all' | 'pending' | 'active' | 'paused' | 'locked' | 'rejected';

export const AdminSellerTelegramBotsModule: React.FC<AdminSellerTelegramBotsModuleProps> = ({
  onShowToast,
}) => {
  const { t, formatCurrency } = useLanguage();
  const [botChannel, setBotChannel] = useState<AdminBotChannelTab>(readInitialAdminBotChannel);

  const [loading, setLoading] = useState<boolean>(true);
  const [savingPolicy, setSavingPolicy] = useState<boolean>(false);
  const [busySellerId, setBusySellerId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [policy, setPolicy] = useState<{ global_enabled: boolean; require_approval: boolean }>({
    global_enabled: true,
    require_approval: true,
  });
  const [kpi, setKpi] = useState({
    total_bots: 0,
    pending_approval: 0,
    active_bots: 0,
    locked_bots: 0,
    total_bot_orders: 0,
    total_bot_revenue_vnd: 0,
  });
  const [bots, setBots] = useState<any[]>([]);

  // Modal state for Reject / Lock / Webhook Inspection (0 window.confirm / window.prompt)
  const [reasonModal, setReasonModal] = useState<{
    mode: 'reject' | 'lock';
    row: any;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState<string>('');
  const [inspectModal, setInspectModal] = useState<{
    row: any;
    info: any;
    error?: string;
  } | null>(null);

  const getAdminHeaders = () => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = `Bearer ${token}`;
    if (syncKey) h['X-Admin-Key'] = syncKey;
    return h;
  };

  const fetchOverview = useCallback(
    async (filter: StatusFilter = statusFilter, q: string = searchQuery) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ status: filter });
        if (q.trim()) params.set('q', q.trim());
        const res = await fetch(`/api/admin/seller-telegram-bots?${params.toString()}`, {
          headers: getAdminHeaders(),
          cache: 'no-store',
          signal: AbortSignal.timeout(15000),
        });
        const data = await res.json();
        if (data.success) {
          if (data.policy) setPolicy(data.policy);
          if (data.kpi) setKpi(data.kpi);
          setBots(Array.isArray(data.bots) ? data.bots : []);
        } else {
          onShowToast?.(t('adminSellerTelegramBots.loadErrorTitle'), data.error || t('adminSellerTelegramBots.loadErrorDesc'), 'error');
        }
      } catch {
        onShowToast?.(t('adminSellerTelegramBots.loadErrorTitle'), t('adminSellerTelegramBots.connectionError'), 'error');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, searchQuery, onShowToast, t]
  );

  useEffect(() => {
    fetchOverview(statusFilter, searchQuery);
  }, [statusFilter]);

  const handlePolicyToggle = async (patch: { global_enabled?: boolean; require_approval?: boolean }) => {
    setSavingPolicy(true);
    try {
      const res = await fetch('/api/admin/seller-telegram-bots/policy', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(patch),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success && data.policy) {
        setPolicy(data.policy);
        onShowToast?.(t('adminSellerTelegramBots.policySavedTitle'), t('adminSellerTelegramBots.policySavedDesc'), 'success');
      } else {
        onShowToast?.(t('adminSellerTelegramBots.actionErrorTitle'), data.error || t('adminSellerTelegramBots.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerTelegramBots.actionErrorTitle'), t('adminSellerTelegramBots.connectionError'), 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const runBotAction = async (
    sellerId: string,
    action: 'approve' | 'reject' | 'toggle' | 'lock' | 'inspect',
    body: Record<string, any> = {}
  ) => {
    setBusySellerId(sellerId);
    try {
      const res = await fetch(`/api/admin/seller-telegram-bots/${encodeURIComponent(sellerId)}/${action}`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!data.success) {
        onShowToast?.(t('adminSellerTelegramBots.actionErrorTitle'), data.error || t('adminSellerTelegramBots.connectionError'), 'error');
        return null;
      }
      if (action !== 'inspect') {
        onShowToast?.(t('adminSellerTelegramBots.actionSuccessTitle'), t('adminSellerTelegramBots.actionSuccessDesc'), 'success');
        await fetchOverview(statusFilter, searchQuery);
      }
      return data;
    } catch {
      onShowToast?.(t('adminSellerTelegramBots.actionErrorTitle'), t('adminSellerTelegramBots.connectionError'), 'error');
      return null;
    } finally {
      setBusySellerId(null);
    }
  };

  const handleConfirmReasonAction = async () => {
    if (!reasonModal) return;
    const cleanReason = reasonInput.trim();
    if (!cleanReason) return;
    const { mode, row } = reasonModal;
    const res =
      mode === 'reject'
        ? await runBotAction(row.seller_id, 'reject', { reason: cleanReason })
        : await runBotAction(row.seller_id, 'lock', { admin_locked: true, reason: cleanReason });
    if (res) {
      setReasonModal(null);
      setReasonInput('');
    }
  };

  const handleInspect = async (row: any) => {
    const data = await runBotAction(row.seller_id, 'inspect');
    if (data) {
      setInspectModal({ row, info: data.webhook_info, error: data.error });
    }
  };

  const renderStatusPill = (row: any) => {
    if (row.admin_locked) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <Lock className="w-3 h-3" /> {t('adminSellerTelegramBots.badgeLocked')}
        </span>
      );
    }
    if (row.approval_status === 'PENDING_APPROVAL') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
          <ShieldAlert className="w-3 h-3" /> {t('adminSellerTelegramBots.badgePending')}
        </span>
      );
    }
    if (row.approval_status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <XCircle className="w-3 h-3" /> {t('adminSellerTelegramBots.badgeRejected')}
        </span>
      );
    }
    if (!row.is_enabled) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <Power className="w-3 h-3" /> {t('adminSellerTelegramBots.badgePaused')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
        <CheckCircle2 className="w-3 h-3" /> {t('adminSellerTelegramBots.badgeActive')}
      </span>
    );
  };

  const renderAdminChannelSwitcher = () => {
    const channelOrder: AdminBotChannelTab[] = ['telegram', 'discord', 'sourcing'];
    return (
      <div
        role="tablist"
        {...({ focusgroup: 'tablist nomemory' } as any)}
        aria-label={t('adminSellerDiscordBots.channelSwitcherLabel')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            setBotChannel((prev) => {
              const idx = channelOrder.indexOf(prev);
              const nextIdx =
                e.key === 'ArrowRight'
                  ? (idx + 1) % channelOrder.length
                  : (idx - 1 + channelOrder.length) % channelOrder.length;
              return channelOrder[nextIdx];
            });
          }
        }}
        className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit max-w-full overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          id="admin-bot-tab-telegram"
          aria-selected={botChannel === 'telegram'}
          {...(botChannel === 'telegram' ? ({ focusgroupstart: '' } as any) : {})}
          onClick={() => setBotChannel('telegram')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
            botChannel === 'telegram'
              ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 border-sky-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Bot className="w-3.5 h-3.5 shrink-0" />
          <span>{t('adminSellerDiscordBots.tabTelegram')}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="admin-bot-tab-discord"
          aria-selected={botChannel === 'discord'}
          {...(botChannel === 'discord' ? ({ focusgroupstart: '' } as any) : {})}
          onClick={() => setBotChannel('discord')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
            botChannel === 'discord'
              ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
          <span>{t('adminSellerDiscordBots.tabDiscord')}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="admin-bot-tab-sourcing"
          aria-selected={botChannel === 'sourcing'}
          {...(botChannel === 'sourcing' ? ({ focusgroupstart: '' } as any) : {})}
          onClick={() => setBotChannel('sourcing')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
            botChannel === 'sourcing'
              ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 border-emerald-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Radar className="w-3.5 h-3.5 shrink-0" />
          <span>{t('adminSourcingBots.tabSourcing')}</span>
        </button>
      </div>
    );
  };

  if (botChannel === 'sourcing') {
    return (
      <div className="space-y-4 w-full min-w-0">
        {renderAdminChannelSwitcher()}
        <div role="tabpanel" aria-labelledby="admin-bot-tab-sourcing">
          <Suspense
            fallback={
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{t('adminSourcingBots.loading')}</span>
              </div>
            }
          >
            <LazyAdminSourcingBotsPanel onShowToast={onShowToast} />
          </Suspense>
        </div>
      </div>
    );
  }

  if (botChannel === 'discord') {
    return (
      <div className="space-y-4 w-full min-w-0">
        {renderAdminChannelSwitcher()}
        <div role="tabpanel" aria-labelledby="admin-bot-tab-discord">
          <Suspense
            fallback={
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{t('adminSellerDiscordBots.loading')}</span>
              </div>
            }
          >
            <LazyAdminSellerDiscordBotsPanel onShowToast={onShowToast} />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full min-w-0">
      {renderAdminChannelSwitcher()}
      <div role="tabpanel" aria-labelledby="admin-bot-tab-telegram" className="space-y-4 w-full min-w-0">
      {/* Header + 2 Master Governance Switches */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Bot className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <span>{t('adminSellerTelegramBots.title')}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('adminSellerTelegramBots.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => fetchOverview(statusFilter, searchQuery)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('adminSellerTelegramBots.refreshBtn')}</span>
          </button>
        </div>

        {/* 2 Full-Governance Master Switches */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Power className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t('adminSellerTelegramBots.globalSwitchTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {policy.global_enabled
                  ? t('adminSellerTelegramBots.globalSwitchOnDesc')
                  : t('adminSellerTelegramBots.globalSwitchOffDesc')}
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
                <span>{t('adminSellerTelegramBots.approvalSwitchTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {policy.require_approval
                  ? t('adminSellerTelegramBots.approvalSwitchOnDesc')
                  : t('adminSellerTelegramBots.approvalSwitchOffDesc')}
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
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t('adminSellerTelegramBots.kpiTotalBots')}</div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{kpi.total_bots}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t('adminSellerTelegramBots.kpiPending')}</div>
          <div className="text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-1">{kpi.pending_approval}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t('adminSellerTelegramBots.kpiActive')}</div>
          <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">{kpi.active_bots}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">{t('adminSellerTelegramBots.kpiLockedAndOrders')}</div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
            {kpi.locked_bots} / {kpi.total_bot_orders}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {formatCurrency(Math.round(kpi.total_bot_revenue_vnd))}
          </div>
        </div>
      </div>

      {/* Filter + Search + Bots Table (Rule 9: table-fixed w-full = 100%) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: t('adminSellerTelegramBots.filterAll') },
                { id: 'pending', label: t('adminSellerTelegramBots.filterPending') },
                { id: 'active', label: t('adminSellerTelegramBots.filterActive') },
                { id: 'paused', label: t('adminSellerTelegramBots.filterPaused') },
                { id: 'locked', label: t('adminSellerTelegramBots.filterLocked') },
                { id: 'rejected', label: t('adminSellerTelegramBots.filterRejected') },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchOverview(statusFilter, searchQuery);
            }}
            className="flex gap-2 w-full lg:w-72"
          >
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('adminSellerTelegramBots.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 shrink-0"
            >
              {t('adminSellerTelegramBots.searchBtn')}
            </button>
          </form>
        </div>

        <h3 id="admin-seller-tg-table-heading" className="sr-only">
          {t('adminSellerTelegramBots.title')}
        </h3>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="admin-seller-tg-table-heading"
          className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto"
        >
          {bots.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {loading ? t('adminSellerTelegramBots.loading') : t('adminSellerTelegramBots.emptyList')}
            </div>
          ) : (
            <table className="table-fixed w-full min-w-[780px] lg:min-w-0 text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="w-[22%] px-3 py-2.5">{t('adminSellerTelegramBots.colSeller')}</th>
                  <th className="w-[18%] px-3 py-2.5">{t('adminSellerTelegramBots.colBot')}</th>
                  <th className="w-[14%] px-3 py-2.5">{t('adminSellerTelegramBots.colStatus')}</th>
                  <th className="w-[14%] px-3 py-2.5">{t('adminSellerTelegramBots.colMetrics')}</th>
                  <th className="w-[12%] px-3 py-2.5">{t('adminSellerTelegramBots.colWebhook')}</th>
                  <th className="w-[20%] px-3 py-2.5 text-right">{t('adminSellerTelegramBots.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {bots.map((row) => {
                  const busy = busySellerId === row.seller_id;
                  return (
                    <tr key={row.seller_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900 dark:text-white truncate" title={row.seller_name || row.seller_id}>
                          {row.seller_name || row.seller_id}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={row.seller_slug}>
                          /{row.seller_slug || '-'} · {row.seller_status || '-'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <a
                          href={`https://t.me/${encodeURIComponent(row.bot_username)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-sky-600 dark:text-sky-400 hover:underline max-w-full truncate"
                          title={`@${row.bot_username}`}
                        >
                          <span className="truncate">@{row.bot_username}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate" title={row.bot_token_prefix}>
                          {row.bot_token_prefix}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div>{renderStatusPill(row)}</div>
                        {(row.admin_lock_reason || row.approval_note) && (
                          <div
                            className="text-[10px] text-rose-600 dark:text-rose-400 truncate mt-0.5"
                            title={row.admin_lock_reason || row.approval_note}
                          >
                            {row.admin_lock_reason || row.approval_note}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {row.total_bot_orders} {t('adminSellerTelegramBots.ordersUnit')} · {row.customer_count} {t('adminSellerTelegramBots.usersUnit')}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {formatCurrency(Math.round(row.total_bot_revenue_vnd))}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div
                          className={`text-[11px] font-semibold truncate ${
                            row.last_webhook_error
                              ? 'text-rose-600 dark:text-rose-400'
                              : row.webhook_synced_at
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                          title={row.last_webhook_error || row.webhook_synced_at || '-'}
                        >
                          {row.last_webhook_error
                            ? t('adminSellerTelegramBots.webhookError')
                            : row.webhook_synced_at
                              ? t('adminSellerTelegramBots.webhookSynced')
                              : t('adminSellerTelegramBots.webhookNotSynced')}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center justify-end gap-1">
                          {row.approval_status !== 'APPROVED' && !row.admin_locked && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => runBotAction(row.seller_id, 'approve')}
                              className="px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                              title={t('adminSellerTelegramBots.btnApprove')}
                            >
                              {t('adminSellerTelegramBots.btnApprove')}
                            </button>
                          )}
                          {row.approval_status === 'PENDING_APPROVAL' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setReasonInput('');
                                setReasonModal({ mode: 'reject', row });
                              }}
                              className="px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-100 hover:bg-rose-200 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300 disabled:opacity-50"
                              title={t('adminSellerTelegramBots.btnReject')}
                            >
                              {t('adminSellerTelegramBots.btnReject')}
                            </button>
                          )}
                          {row.approval_status === 'APPROVED' && !row.admin_locked && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => runBotAction(row.seller_id, 'toggle', { is_enabled: !row.is_enabled })}
                              className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 disabled:opacity-50"
                              title={row.is_enabled ? t('adminSellerTelegramBots.btnDisable') : t('adminSellerTelegramBots.btnEnable')}
                            >
                              {row.is_enabled ? t('adminSellerTelegramBots.btnDisable') : t('adminSellerTelegramBots.btnEnable')}
                            </button>
                          )}
                          {row.admin_locked ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => runBotAction(row.seller_id, 'lock', { admin_locked: false })}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-100 hover:bg-emerald-200 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 disabled:opacity-50"
                              title={t('adminSellerTelegramBots.btnUnlock')}
                            >
                              <Unlock className="w-3 h-3" /> {t('adminSellerTelegramBots.btnUnlock')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setReasonInput('');
                                setReasonModal({ mode: 'lock', row });
                              }}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                              title={t('adminSellerTelegramBots.btnLock')}
                            >
                              <Lock className="w-3 h-3" /> {t('adminSellerTelegramBots.btnLock')}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleInspect(row)}
                            className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                            title={t('adminSellerTelegramBots.btnInspect')}
                            aria-label={t('adminSellerTelegramBots.btnInspect')}
                          >
                            <Activity className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Reject / Lock Reason Modal (Native <dialog> via AccessibleModalShell) */}
      <AccessibleModalShell
        isOpen={Boolean(reasonModal)}
        onClose={() => setReasonModal(null)}
        disableDismiss={Boolean(busySellerId)}
        labelledBy="admin-seller-tg-reason-title"
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
      >
        <h2 id="admin-seller-tg-reason-title" className="text-base font-extrabold text-slate-900 dark:text-white">
          {reasonModal?.mode === 'reject'
            ? t('adminSellerTelegramBots.rejectModalTitle')
            : t('adminSellerTelegramBots.lockModalTitle')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {reasonModal?.mode === 'reject'
            ? t('adminSellerTelegramBots.rejectModalDesc', { username: reasonModal?.row?.bot_username || '' })
            : t('adminSellerTelegramBots.lockModalDesc', { username: reasonModal?.row?.bot_username || '' })}
        </p>
        <textarea
          rows={3}
          value={reasonInput}
          onChange={(e) => setReasonInput(e.target.value)}
          placeholder={t('adminSellerTelegramBots.reasonPlaceholder')}
          className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
        />
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            autoFocus
            disabled={Boolean(busySellerId)}
            onClick={() => setReasonModal(null)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
          >
            {t('adminSellerTelegramBots.cancelBtn')}
          </button>
          <button
            type="button"
            disabled={Boolean(busySellerId) || !reasonInput.trim()}
            onClick={handleConfirmReasonAction}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
          >
            {reasonModal?.mode === 'reject'
              ? t('adminSellerTelegramBots.confirmRejectBtn')
              : t('adminSellerTelegramBots.confirmLockBtn')}
          </button>
        </div>
      </AccessibleModalShell>

      {/* Webhook Inspection Modal */}
      <AccessibleModalShell
        isOpen={Boolean(inspectModal)}
        onClose={() => setInspectModal(null)}
        labelledBy="admin-seller-tg-inspect-title"
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3"
      >
        <h2 id="admin-seller-tg-inspect-title" className="text-base font-extrabold text-slate-900 dark:text-white">
          {t('adminSellerTelegramBots.inspectModalTitle', { username: inspectModal?.row?.bot_username || '' })}
        </h2>
        {inspectModal?.info ? (
          <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
            <div>
              <strong>{t('adminSellerTelegramBots.inspectUrlMatch')}:</strong>{' '}
              {inspectModal.info.expected_url_matches
                ? t('adminSellerTelegramBots.inspectMatchOk')
                : t('adminSellerTelegramBots.inspectMatchMismatch')}
            </div>
            <div>
              <strong>{t('adminSellerTelegramBots.inspectPendingUpdates')}:</strong>{' '}
              {inspectModal.info.pending_update_count}
            </div>
            <div>
              <strong>{t('adminSellerTelegramBots.inspectLastError')}:</strong>{' '}
              {inspectModal.info.last_error_message || '-'}
            </div>
          </div>
        ) : (
          <p className="text-xs text-rose-600 dark:text-rose-400">{inspectModal?.error || '-'}</p>
        )}
        <div className="flex justify-end pt-1">
          <button
            type="button"
            autoFocus
            onClick={() => setInspectModal(null)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
          >
            {t('adminSellerTelegramBots.closeBtn')}
          </button>
        </div>
      </AccessibleModalShell>
      </div>
    </div>
  );
};

export default AdminSellerTelegramBotsModule;
