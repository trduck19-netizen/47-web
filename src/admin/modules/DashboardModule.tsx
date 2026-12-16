import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  DollarSign,
  Gamepad2,
  Gift,
  CheckSquare,
  Users,
  AlertTriangle,
  RefreshCw,
  ShoppingBag,
  Wallet,
  Archive,
  ChevronDown,
} from 'lucide-react';
import { StatCard } from '../components/ui/StatCard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { MultiLineAnalyticsChart } from '../components/MultiLineAnalyticsChart';
import { RecentBalanceChangesWidget } from '../components/RecentBalanceChangesWidget';

const LazyZeroResultDemandCard = React.lazy(() => import('../../components/shared/ZeroResultDemandCard'));
const LazyAiMarketplaceKpiCard = React.lazy(() => import('../components/AiMarketplaceKpiCard'));
import { adminDataService } from '../services/adminDataService';
import { DashboardMetrics, GameAdminRecord, WalletTransaction, GiftcodeSubmission } from '../types/adminTypes';
import { AdminModuleTab } from '../components/AdminSidebar';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { formatCore as formatCoreUtil } from '../../utils/textUtils';

interface DashboardModuleProps {
  onNavigate: (tab: AdminModuleTab) => void;
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const DashboardModule: React.FC<DashboardModuleProps> = ({ onNavigate }) => {
  const { language, t, formatCurrency, formatNumber } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [topGames, setTopGames] = useState<GameAdminRecord[]>([]);
  const [recentTransactions, setRecentTransactions] = useState<WalletTransaction[]>([]);
  // §4(d)(q) post-55979bb: real D1 ledger row count (API `total`) instead of the fetched page length.
  const [d1WalletTotalCount, setD1WalletTotalCount] = useState<number | null>(null);
  const [pendingSubmissions, setPendingSubmissions] = useState<GiftcodeSubmission[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [catalogState, setCatalogState] = useState<'loading' | 'server_fresh' | 'server_stale' | 'error_local_fallback'>(() => {
    const cached = adminDataService.getCachedServerDashboardStats();
    if (!cached?.stats?.catalog) return 'loading';
    return cached.stats.catalog.stale || cached.stats.catalog.degraded ? 'server_stale' : 'server_fresh';
  });
  const lastServerStatsRef = useRef<any>(adminDataService.getCachedServerDashboardStats());
  const [d1WalletState, setD1WalletState] = useState<{
    status: 'loading' | 'ready' | 'error';
    summary: {
      totalDeposit: number;
      totalPurchase: number;
      totalRefund: number;
      totalMemberBalance: number;
      memberCount: number;
      sepayReceivedVnd: number | null;
      sepayReconciliationStatus: 'ok' | 'table_missing' | 'error';
      sepayReconciliationError: string | null;
    } | null;
    error: string | null;
  }>({ status: 'loading', summary: null, error: null });
  const walletReqSeqRef = useRef(0);
  const walletAbortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      walletAbortRef.current?.abort();
    };
  }, []);

  const refreshD1WalletFeed = useCallback(async () => {
    const seq = ++walletReqSeqRef.current;
    walletAbortRef.current?.abort();
    const controller = new AbortController();
    walletAbortRef.current = controller;
    setD1WalletState((prev) =>
      prev.summary === null ? { ...prev, status: 'loading', error: null } : prev
    );
    try {
      const walletTxRes = await adminDataService.fetchAdminWalletTransactions({
        page: 1,
        limit: 10,
        signal: controller.signal,
      });
      if (!isMountedRef.current || controller.signal.aborted || seq !== walletReqSeqRef.current) return;
      if (walletTxRes.ok) {
        setD1WalletState({
          status: 'ready',
          summary: walletTxRes.data.summary,
          error: null,
        });
        setRecentTransactions(walletTxRes.data.transactions.slice(0, 10));
        setD1WalletTotalCount(
          Number.isFinite(Number(walletTxRes.data.total)) ? Math.max(0, Number(walletTxRes.data.total)) : null
        );
      } else if (!walletTxRes.aborted) {
        setD1WalletState({
          status: 'error',
          summary: null,
          error: walletTxRes.error || tRef.current('admShellExt.dashD1WalletUnavailable'),
        });
      }
    } catch (e: any) {
      if (!isMountedRef.current || controller.signal.aborted || seq !== walletReqSeqRef.current) return;
      setD1WalletState({
        status: 'error',
        summary: null,
        error: e?.message || tRef.current('admShellExt.dashD1WalletUnavailable'),
      });
    }
  }, []);

  const loadDashboardData = useCallback((serverStatsOverride?: any, hadSyncError: boolean = false) => {
    if (serverStatsOverride?.stats) {
      lastServerStatsRef.current = serverStatsOverride;
    } else if (!lastServerStatsRef.current?.stats) {
      const cached = adminDataService.getCachedServerDashboardStats();
      if (cached?.stats) lastServerStatsRef.current = cached;
    }
    const effectiveServerStats = serverStatsOverride?.stats ? serverStatsOverride : lastServerStatsRef.current;
    const baseMetrics = adminDataService.getDashboardMetrics();
    const serverCatalog = effectiveServerStats?.stats?.catalog;
    const hasAuthoritativeCatalog = Boolean(
      serverCatalog &&
        (Number.isFinite(Number(serverCatalog.totalCodes)) || Number.isFinite(Number(serverCatalog.totalGames)))
    );

    if (hasAuthoritativeCatalog) {
      setCatalogState(serverCatalog.stale || serverCatalog.degraded ? 'server_stale' : 'server_fresh');
    } else if (hadSyncError) {
      setCatalogState('error_local_fallback');
    } else {
      setCatalogState('loading');
    }

    const merged: DashboardMetrics = effectiveServerStats?.stats
      ? {
          ...baseMetrics,
          totalRevenue: Number(effectiveServerStats.stats.orders?.totalRevenue ?? baseMetrics.totalRevenue),
          revenueCurrent7Days: Number(effectiveServerStats.stats.orders?.revenueLast7Days ?? baseMetrics.revenueCurrent7Days ?? 0),
          revenuePrevious7Days: Number(effectiveServerStats.stats.orders?.revenuePrevious7Days ?? baseMetrics.revenuePrevious7Days ?? 0),
          revenueChangePercent:
            effectiveServerStats.stats.orders?.revenueChangePercent !== undefined
              ? effectiveServerStats.stats.orders.revenueChangePercent
              : baseMetrics.revenueChangePercent,
          totalMembers: Number(effectiveServerStats.stats.members?.total ?? baseMetrics.totalMembers),
          totalOrders: Number(effectiveServerStats.stats.orders?.total ?? baseMetrics.totalOrders),
          completedOrders: Number(effectiveServerStats.stats.orders?.completed ?? baseMetrics.completedOrders),
          // M7: Always preserve authoritative server counts INCLUDING genuine 0 (never overwrite 0 with stale local baseMetrics!)
          totalGames:
            serverCatalog?.totalGames !== undefined && Number.isFinite(Number(serverCatalog.totalGames))
              ? Number(serverCatalog.totalGames)
              : baseMetrics.totalGames,
          activeGames:
            serverCatalog?.activeGames !== undefined && Number.isFinite(Number(serverCatalog.activeGames))
              ? Number(serverCatalog.activeGames)
              : baseMetrics.activeGames,
          gamesSource: serverCatalog?.gamesSource || baseMetrics.gamesSource,
          sqlGamesCount:
            serverCatalog?.sqlGamesCount !== undefined
              ? Number(serverCatalog.sqlGamesCount)
              : baseMetrics.sqlGamesCount,
          totalGiftcodes:
            serverCatalog?.totalCodes !== undefined && Number.isFinite(Number(serverCatalog.totalCodes))
              ? Number(serverCatalog.totalCodes)
              : baseMetrics.totalGiftcodes,
          activeFreeCodes:
            serverCatalog?.availableFreeCodes !== undefined && Number.isFinite(Number(serverCatalog.availableFreeCodes))
              ? Number(serverCatalog.availableFreeCodes)
              : serverCatalog?.activeCodes !== undefined && Number.isFinite(Number(serverCatalog.activeCodes))
                ? Number(serverCatalog.activeCodes)
                : baseMetrics.activeFreeCodes,
          codesSource: serverCatalog?.codesSource || baseMetrics.codesSource,
          lastSyncedAt: effectiveServerStats.timestamp || baseMetrics.lastSyncedAt,
        }
      : baseMetrics;

    setMetrics(merged);
    if (merged.lastSyncedAt) setLastSyncedAt(merged.lastSyncedAt);

    const games = adminDataService.getGames();
    setTopGames(games.slice(0, 5));

    // Recent balance changes come strictly from GET /api/admin/wallets/transactions (zero local cache fallback)
    const subs = adminDataService.getSubmissions({ status: 'PENDING' });
    setPendingSubmissions(subs.slice(0, 5));
  }, []);

  const refreshFromServer = useCallback(async () => {
    setIsSyncing(true);
    setSyncError(null);
    try {
      const [, statsRes] = await Promise.all([
        adminDataService.fetchFromCloudflareKV(),
        adminDataService.fetchDashboardStatsFromServer(30),
        refreshD1WalletFeed(),
      ]);
      if (!isMountedRef.current) return;
      if (statsRes.ok) {
        loadDashboardData(statsRes.data, false);
        setLastSyncedAt(statsRes.data?.timestamp || new Date().toISOString());
      } else {
        loadDashboardData(undefined, true);
        setSyncError(statsRes.error);
      }
    } catch (e: any) {
      if (!isMountedRef.current) return;
      loadDashboardData(undefined, true);
      setSyncError(e?.message || tRef.current('admShellExt.dashRefreshKpiFailed'));
    } finally {
      if (isMountedRef.current) setIsSyncing(false);
    }
  }, [loadDashboardData, refreshD1WalletFeed]);

  useEffect(() => {
    loadDashboardData();
    refreshFromServer();

    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      channel = new BroadcastChannel('pine_data_sync');
      channel.onmessage = (e) => {
        const evType = e.data?.type;
        if (
          evType === 'TRANSACTIONS_UPDATED' ||
          evType === 'ORDERS_UPDATED' ||
          evType === 'MEMBERS_UPDATED'
        ) {
          loadDashboardData();
          refreshD1WalletFeed();
        } else if (evType === 'KV_DATA_PULLED') {
          loadDashboardData();
        }
      };
    }

    const onDataUpdated = (ev: Event) => {
      const evType = (ev as CustomEvent)?.detail?.type;
      loadDashboardData();
      if (
        evType === 'TRANSACTIONS_UPDATED' ||
        evType === 'ORDERS_UPDATED' ||
        evType === 'MEMBERS_UPDATED'
      ) {
        refreshD1WalletFeed();
      }
    };
    window.addEventListener('pine_admin_data_updated', onDataUpdated);

    return () => {
      channel?.close();
      window.removeEventListener('pine_admin_data_updated', onDataUpdated);
    };
  }, [loadDashboardData, refreshFromServer, refreshD1WalletFeed]);

  const formatVnd = (val: number) => formatCurrency(val);

  const formatCore = (val: number) => formatCoreUtil(Math.round(Number(val) || 0), language);

  if (!metrics) {
    return (
      <div className="flex h-96 items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-indigo-600 border-t-transparent" />
      </div>
    );
  }

  // B3.2: Bind revenue delta strictly to real period-over-period data (zero hardcoded constants or Infinity%)
  const revenueCurr7 = Number(metrics.revenueCurrent7Days ?? 0);
  const revenuePrev7 = Number(metrics.revenuePrevious7Days ?? 0);
  const revenuePct = metrics.revenueChangePercent;
  const revenueChangeBadge =
    revenuePrev7 > 0 && revenuePct !== null && revenuePct !== undefined
      ? {
          value: `${revenuePct > 0 ? '+' : ''}${revenuePct}%`,
          trend: (revenuePct > 0 ? 'up' : revenuePct < 0 ? 'down' : 'neutral') as 'up' | 'down' | 'neutral',
          label: t('admShellExt.dashVsPrior7d'),
        }
      : revenuePrev7 === 0 && revenueCurr7 > 0
        ? {
            value: t('admShellExt.newLabel'),
            trend: 'up' as const,
            label: t('admShellExt.dashThis7d'),
          }
        : undefined;

  // Strict D1 SSOT: wallet chip reads ONLY from GET /api/admin/wallets/transactions (zero /stats or local cache fallback).
  // On refresh error, clears stale figures to "—" (§7(b)); on SePay reconciliation error, shows "SePay: —" instead of silent 0 (§6(b)).
  const d1WalletSummary = d1WalletState.status === 'ready' ? d1WalletState.summary : null;
  const creditedCore = d1WalletSummary !== null ? d1WalletSummary.totalDeposit : null;
  const sepayReconcileError =
    d1WalletSummary !== null &&
    (d1WalletSummary.sepayReconciliationStatus === 'error' || d1WalletSummary.sepayReceivedVnd === null);
  const sepayVnd =
    d1WalletSummary !== null && !sepayReconcileError ? Number(d1WalletSummary.sepayReceivedVnd || 0) : null;
  const depositSummaryLabel =
    creditedCore !== null
      ? sepayReconcileError
        ? t('admShellExt.dashWalletTopupsReconcileErr', { core: formatCore(creditedCore) })
        : sepayVnd !== null
          ? t('admShellExt.dashWalletTopupsWithSepay', {
              core: formatCore(creditedCore),
              sepay: formatVnd(sepayVnd),
            })
          : t('admShellExt.dashWalletTopupsOnly', { core: formatCore(creditedCore) })
      : d1WalletState.status === 'error'
        ? t('admShellExt.dashWalletTopupsD1Err')
        : t('admShellExt.dashWalletTopupsLoading');

  const revenueSubtext = !revenueChangeBadge
    ? t('admShellExt.dashCompletedOrdersVnd', { count: formatNumber(metrics.completedOrders) })
    : undefined;

  const isCatalogLoading = catalogState === 'loading' && isSyncing;
  const isCatalogStale = catalogState === 'server_stale';
  const isCatalogLocalFallback = catalogState === 'error_local_fallback';

  const gamesDisplayValue: string | number = isCatalogLoading ? '...' : metrics.totalGames;
  const giftcodesDisplayValue: string | number = isCatalogLoading ? '...' : metrics.totalGiftcodes;

  const gamesSubtext = isCatalogLoading
    ? t('admShellExt.dashCatalogSyncing')
    : isCatalogLocalFallback
      ? t('admShellExt.dashGamesLocalFallback', { count: formatNumber(metrics.activeGames) })
      : isCatalogStale
        ? t('admShellExt.dashGamesStale', { count: formatNumber(metrics.activeGames) })
        : metrics.gamesSource === 'SETTINGS_CATALOG' &&
            typeof metrics.sqlGamesCount === 'number' &&
            metrics.sqlGamesCount !== metrics.totalGames
          ? t('admShellExt.dashGamesCatalogSql', {
              active: formatNumber(metrics.activeGames),
              sqlCount: formatNumber(metrics.sqlGamesCount),
            })
          : t('admShellExt.dashGamesActive', { count: formatNumber(metrics.activeGames) });

  const activeCodesFormatted = formatNumber(metrics.activeFreeCodes ?? 0);
  const gamesCountFormatted = formatNumber(metrics.totalGames ?? 0);
  const giftcodeScopeNote =
    metrics.codesSource === 'SETTINGS_GAMES_AGGREGATED'
      ? t('admShellExt.dashCodeScopeAggregated', { games: gamesCountFormatted })
      : metrics.codesSource === 'SETTINGS_FREE_CODES'
        ? t('admShellExt.dashCodeScopeSynced')
        : metrics.codesSource === 'SQL_CODES'
          ? t('admShellExt.dashCodeScopeSql')
          : t('admShellExt.dashCodeScopeDefault');

  const giftcodeScopeTooltip = t('admShellExt.dashCodeScopeTooltip', {
    total: formatNumber(metrics.totalGiftcodes ?? 0),
    games: gamesCountFormatted,
    source: metrics.codesSource || t('admShellExt.dashCodeSourceCatalog'),
  });

  const giftcodeSubtext = isCatalogLoading
    ? t('admShellExt.dashCountsSyncing')
    : isCatalogLocalFallback
      ? t('admShellExt.dashGamesLocalFallback', { count: activeCodesFormatted })
      : isCatalogStale
        ? t('admShellExt.dashGamesStale', { count: activeCodesFormatted })
        : metrics.activeFreeCodes !== undefined
          ? t('admShellExt.dashCodesActiveScope', {
              count: activeCodesFormatted,
              scope: giftcodeScopeNote,
            })
          : giftcodeScopeNote;

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* B3.1: Honest Sync Status, Clean VND vs Core Unit Separation & Error Notice */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {syncError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-amber-600 dark:text-amber-300"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t('admShellExt.dashServerSyncIssue', { error: syncError })}</span>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-slate-600 dark:text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>{t('admShellExt.dashKpiSyncedLabel')}</span>
              <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString(getStorefrontLocaleTag(language)) : '—'}
              </strong>
            </span>
          )}
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            data-testid="dashboard-deposits-alltime-chip"
            data-wallet-source="d1.wallets.transactions"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
              d1WalletState.status === 'error' || sepayReconcileError
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/15'
                : 'border-violet-500/20 bg-violet-500/5 text-violet-700 dark:text-violet-300 hover:bg-violet-500/10'
            }`}
            title={
              d1WalletState.status === 'error' && d1WalletState.error
                ? t('admShellExt.dashWalletChipD1ErrTitle', { error: d1WalletState.error })
                : sepayReconcileError
                  ? t('admShellExt.dashWalletChipSepayErrTitle', {
                      error: d1WalletSummary?.sepayReconciliationError || t('admShellExt.unknownError'),
                    })
                  : t('admShellExt.dashWalletChipNormalTitle')
            }
          >
            {depositSummaryLabel}
          </button>
        </div>
        <button
          type="button"
          onClick={refreshFromServer}
          disabled={isSyncing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{isSyncing ? t('admShellExt.dashSyncing') : t('admShellExt.dashSyncKpi')}</span>
        </button>
      </div>

      {/* Equal-Height Marketplace KPI Stats Grid (4 Real Commerce Pillars) */}
      <div
        data-testid="dashboard-primary-kpi-grid"
        className="grid grid-cols-2 items-stretch gap-2.5 sm:gap-4 md:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          title={t('admShellExt.dashStatRevenueTitle')}
          value={formatVnd(metrics.totalRevenue)}
          icon={DollarSign}
          color="emerald"
          change={revenueChangeBadge}
          subtext={revenueSubtext}
          onClick={() => onNavigate('orders')}
        />
        <StatCard
          testId="dashboard-orders-stat-card"
          title={t('admShellExt.dashStatCompletedOrdersTitle')}
          value={formatNumber(metrics.completedOrders)}
          icon={ShoppingBag}
          color="sky"
          subtext={t('admShellExt.dashStatCompletedOrdersSub', {
            total: formatNumber(metrics.totalOrders),
          })}
          onClick={() => onNavigate('orders')}
        />
        <StatCard
          title={t('admShellExt.dashStatMembersTitle')}
          value={metrics.totalMembers}
          icon={Users}
          color="violet"
          subtext={t('admShellExt.dashStatMembersSub')}
          onClick={() => onNavigate('members')}
        />
        <StatCard
          testId="dashboard-wallet-balance-stat-card"
          title={t('admShellExt.dashStatWalletLedgerTitle')}
          value={
            d1WalletSummary !== null
              ? formatCore(d1WalletSummary.totalMemberBalance)
              : d1WalletState.status === 'error'
                ? '—'
                : '...'
          }
          icon={Wallet}
          color="indigo"
          subtext={
            d1WalletTotalCount !== null
              ? t('admShellExt.dashStatWalletLedgerSub', { count: formatNumber(d1WalletTotalCount) })
              : d1WalletState.status === 'error'
                ? t('admShellExt.dashD1WalletUnavailable')
                : t('admShellExt.dashCountsSyncing')
          }
          onClick={() => onNavigate('wallet')}
        />
      </div>

      {/* Full-Width Multi-Metric Growth Analytics */}
      <MultiLineAnalyticsChart onExternalRefresh={refreshFromServer} />

      {/* Đợt 5.5: Marketplace & AI Ecosystem KPIs + Disputes SLA (React.lazy) */}
      <React.Suspense fallback={null}>
        <LazyAiMarketplaceKpiCard
          getHeaders={() => {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            const tok =
              typeof window !== 'undefined'
                ? localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || ''
                : '';
            if (tok) headers.Authorization = `Bearer ${tok}`;
            return headers;
          }}
        />
      </React.Suspense>

      {/* Balanced 2-Column Marketplace Operations: Top Unmet Search Demand & Recent Balance Changes */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 items-start">
        <React.Suspense fallback={null}>
          <LazyZeroResultDemandCard
            audience="admin"
            getHeaders={() => {
              const headers: Record<string, string> = { 'Content-Type': 'application/json' };
              const tok =
                typeof window !== 'undefined'
                  ? localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || ''
                  : '';
              if (tok) headers.Authorization = `Bearer ${tok}`;
              return headers;
            }}
          />
        </React.Suspense>

        {/* Recent Balance Changes */}
        <RecentBalanceChangesWidget
          transactions={recentTransactions}
          title={t('admShellExt.recentBalanceTitle')}
          subtitle={t('admShellExt.dashRealtimeLedgerSub')}
          limit={5}
          totalCount={d1WalletTotalCount}
          latestLedgerAt={recentTransactions[0]?.createdAt || null}
          compact={true}
          showFilters={false}
          onViewAll={() => onNavigate('wallet')}
        />
      </div>

      {/* Retired Stage 1 Legacy Blocks (Games & Free Giftcodes) collapsed by default */}
      <details
        data-testid="dashboard-legacy-archive-drawer"
        className="group rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white select-none">
          <div className="flex items-center gap-2 min-w-0">
            <Archive className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('admShellExt.dashLegacyArchiveSummary')}</span>
          </div>
          <ChevronDown
            className="h-4 w-4 text-slate-400 transition-transform duration-200 group-open:rotate-180 shrink-0"
            aria-hidden="true"
          />
        </summary>

        <div className="space-y-4 border-t border-slate-200/80 p-4 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('admShellExt.dashLegacyArchiveHint')}
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard
              title={t('admShellExt.dashStatGamesTitle')}
              value={gamesDisplayValue}
              icon={Gamepad2}
              color="indigo"
              subtext={gamesSubtext}
              onClick={() => onNavigate('games')}
            />
            <StatCard
              testId="dashboard-giftcodes-stat-card"
              subtextTestId="dashboard-giftcodes-scope-note"
              subtextTitle={giftcodeScopeTooltip}
              title={t('admShellExt.dashStatGiftcodesTitle')}
              value={giftcodesDisplayValue}
              icon={Gift}
              color="sky"
              subtext={giftcodeSubtext}
              onClick={() => onNavigate('free-codes')}
            />
            <StatCard
              title={t('admShellExt.dashStatPendingTitle')}
              value={metrics.pendingSubmissions}
              icon={CheckSquare}
              color={metrics.pendingSubmissions > 0 ? 'amber' : 'purple'}
              subtext={
                metrics.pendingSubmissions > 0
                  ? t('admShellExt.dashStatPendingNeedReview')
                  : t('admShellExt.dashStatPendingAllReviewed')
              }
              onClick={() => onNavigate('giftcodes')}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Legacy Managed Games Overview */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('admShellExt.dashManagedGamesTitle')}
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigate('games')}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  {t('admShellExt.viewAll')}
                </button>
              </div>

              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {topGames.map((game) => (
                  <div key={game.id} className="flex items-center gap-3 py-2.5">
                    <div className="relative h-9 w-9 flex-shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900/10">
                      <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-indigo-500 via-purple-600 to-pink-600 flex items-center justify-center text-white text-xs font-bold select-none">
                        {(game.name || 'G').replace(/[^\p{L}\p{N}\s]/gu, '').trim().slice(0, 2).toUpperCase() || 'GM'}
                      </div>
                      <img
                        src={game.icon_url || `/game_icons/${game.slug}.webp`}
                        alt={game.name}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 w-full h-full object-cover transition-opacity duration-200"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          const slug = game.slug || game.id;
                          if (!target.dataset.triedLocal) {
                            target.dataset.triedLocal = '1';
                            target.src = `/game_icons/${slug}.webp`;
                          } else if (!target.dataset.triedProxy) {
                            target.dataset.triedProxy = '1';
                            const raw = game.icon_url && game.icon_url.startsWith('http') ? game.icon_url : '';
                            target.src = `/api/game-icon?slug=${encodeURIComponent(slug)}${raw ? `&url=${encodeURIComponent(raw)}` : ''}`;
                          } else {
                            target.style.opacity = '0';
                          }
                        }}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {game.name}
                      </p>
                      <p className="text-[11px] text-slate-400">{game.publisher}</p>
                    </div>
                    <StatusBadge status={game.status} size="sm" />
                  </div>
                ))}
              </div>
            </div>

            {/* Legacy Pending Giftcode Submissions */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <CheckSquare className="h-4 w-4 text-amber-500" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('admShellExt.dashPendingSubsTitle')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('giftcodes')}
                  className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  {t('admShellExt.dashReviewCount', { count: pendingSubmissions.length })}
                </button>
              </div>

              <div className="mt-3 space-y-2.5">
                {pendingSubmissions.length === 0 ? (
                  <p className="py-5 text-center text-xs text-slate-400">
                    {t('admShellExt.dashNoPendingSubs')}
                  </p>
                ) : (
                  pendingSubmissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                            {sub.codeValue}
                          </span>
                          <span className="text-[11px] text-slate-400">({sub.gameSlug})</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {t('admShellExt.dashSubmittedBy')} <strong className="text-slate-700 dark:text-slate-300">{sub.submitterName}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('giftcodes')}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        {t('admShellExt.dashReviewBtn')}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
};
