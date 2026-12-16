import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  DollarSign,
  Gamepad2,
  Gift,
  CheckSquare,
  Users,
  AlertTriangle,
  RefreshCw,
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

interface DashboardModuleProps {
  onNavigate: (tab: AdminModuleTab) => void;
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const DashboardModule: React.FC<DashboardModuleProps> = ({ onNavigate }) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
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
          error: walletTxRes.error || 'D1 wallet ledger unavailable',
        });
      }
    } catch (e: any) {
      if (!isMountedRef.current || controller.signal.aborted || seq !== walletReqSeqRef.current) return;
      setD1WalletState({
        status: 'error',
        summary: null,
        error: e?.message || 'D1 wallet ledger unavailable',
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
      setSyncError(e?.message || (isEn ? 'Failed to refresh KPI data' : 'Không thể làm mới số liệu KPI'));
    } finally {
      if (isMountedRef.current) setIsSyncing(false);
    }
  }, [isEn, loadDashboardData, refreshD1WalletFeed]);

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

  const formatVnd = (val: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val);
  };

  const formatCore = (val: number) => {
    return `${Math.round(Number(val) || 0).toLocaleString(isEn ? 'en-US' : 'vi-VN')} Core`;
  };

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
          label: isEn ? 'vs prior 7d' : 'so với 7 ngày trước',
        }
      : revenuePrev7 === 0 && revenueCurr7 > 0
        ? {
            value: isEn ? 'New' : 'Mới',
            trend: 'up' as const,
            label: isEn ? 'this 7d' : '7 ngày này',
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
        ? isEn
          ? `Wallet Top-ups (all-time): ${formatCore(creditedCore)} · SePay: — (reconcile error)`
          : `Nạp ví (lũy kế): ${formatCore(creditedCore)} · SePay: — (lỗi đối soát)`
        : sepayVnd !== null
          ? isEn
            ? `Wallet Top-ups (all-time): ${formatCore(creditedCore)} · SePay: ${formatVnd(sepayVnd)}`
            : `Nạp ví (lũy kế): ${formatCore(creditedCore)} · SePay: ${formatVnd(sepayVnd)}`
          : isEn
            ? `Wallet Top-ups (all-time): ${formatCore(creditedCore)}`
            : `Nạp ví (lũy kế): ${formatCore(creditedCore)}`
      : d1WalletState.status === 'error'
        ? isEn
          ? 'Wallet Top-ups (D1 sync error): —'
          : 'Nạp ví (lỗi đồng bộ D1): —'
        : isEn
          ? 'Wallet Top-ups (all-time): ...'
          : 'Nạp ví (lũy kế): ...';

  const revenueSubtext = !revenueChangeBadge
    ? isEn
      ? `${metrics.completedOrders} completed orders (VND)`
      : `${metrics.completedOrders} đơn hoàn tất (VNĐ)`
    : undefined;

  const isCatalogLoading = catalogState === 'loading' && isSyncing;
  const isCatalogStale = catalogState === 'server_stale';
  const isCatalogLocalFallback = catalogState === 'error_local_fallback';

  const gamesDisplayValue: string | number = isCatalogLoading ? '...' : metrics.totalGames;
  const giftcodesDisplayValue: string | number = isCatalogLoading ? '...' : metrics.totalGiftcodes;

  const gamesSubtext = isCatalogLoading
    ? isEn
      ? 'Syncing live catalog from server...'
      : 'Đang đồng bộ kho game từ máy chủ...'
    : isCatalogLocalFallback
      ? isEn
        ? `${metrics.activeGames} active · Local estimate (server error)`
        : `${metrics.activeGames} hoạt động · Ước tính cục bộ (lỗi máy chủ)`
      : isCatalogStale
        ? isEn
          ? `${metrics.activeGames} active · Cached snapshot (stale)`
          : `${metrics.activeGames} hoạt động · Ảnh chụp tạm (cũ)`
        : metrics.gamesSource === 'SETTINGS_CATALOG' &&
            typeof metrics.sqlGamesCount === 'number' &&
            metrics.sqlGamesCount !== metrics.totalGames
          ? isEn
            ? `${metrics.activeGames} active · Catalog (${metrics.sqlGamesCount} SQL)`
            : `${metrics.activeGames} hoạt động · Danh mục (${metrics.sqlGamesCount} SQL)`
          : isEn
            ? `${metrics.activeGames} active`
            : `${metrics.activeGames} đang hoạt động`;

  const activeCodesFormatted = (metrics.activeFreeCodes ?? 0).toLocaleString(isEn ? 'en-US' : 'vi-VN');
  const gamesCountFormatted = (metrics.totalGames ?? 0).toLocaleString(isEn ? 'en-US' : 'vi-VN');
  const giftcodeScopeNote =
    metrics.codesSource === 'SETTINGS_GAMES_AGGREGATED'
      ? isEn
        ? `Summed across ${gamesCountFormatted} games (differs from #/codes rows)`
        : `Cộng dồn ${gamesCountFormatted} game (khác bảng #/codes)`
      : metrics.codesSource === 'SETTINGS_FREE_CODES'
        ? isEn
          ? 'Synced with #/codes list'
          : 'Đồng bộ danh sách #/codes'
        : metrics.codesSource === 'SQL_CODES'
          ? isEn
            ? 'SQL codes table'
            : 'Nguồn bảng SQL codes'
          : isEn
            ? 'Aggregated count (see detail rows in #/codes)'
            : 'Tổng hợp danh mục (xem bảng chi tiết tại #/codes)';

  const giftcodeScopeTooltip = isEn
    ? `Dashboard total (${(metrics.totalGiftcodes ?? 0).toLocaleString('en-US')}) is aggregated across ${gamesCountFormatted} game counters (${metrics.codesSource || 'catalog'}). The Free Giftcodes page (#/codes) lists individual editable code rows.`
    : `Tổng trên Dashboard (${(metrics.totalGiftcodes ?? 0).toLocaleString('vi-VN')}) cộng dồn bộ đếm trên ${gamesCountFormatted} game (${metrics.codesSource || 'danh mục'}). Trang Giftcode Công Khai (#/codes) hiển thị các dòng mã chi tiết để chỉnh sửa.`;

  const giftcodeSubtext = isCatalogLoading
    ? isEn
      ? 'Syncing live counts from server...'
      : 'Đang đồng bộ số liệu máy chủ...'
    : isCatalogLocalFallback
      ? isEn
        ? `${activeCodesFormatted} active · Local estimate (server error)`
        : `${activeCodesFormatted} hoạt động · Ước tính cục bộ (lỗi máy chủ)`
      : isCatalogStale
        ? isEn
          ? `${activeCodesFormatted} active · Cached snapshot (stale)`
          : `${activeCodesFormatted} hoạt động · Ảnh chụp tạm (cũ)`
        : metrics.activeFreeCodes !== undefined
          ? isEn
            ? `${activeCodesFormatted} active · ${giftcodeScopeNote}`
            : `${activeCodesFormatted} hoạt động · ${giftcodeScopeNote}`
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
              <span>
                {isEn
                  ? `Server KPI sync issue (${syncError}) — displaying last verified state`
                  : `Lỗi đồng bộ KPI từ máy chủ (${syncError}) — đang hiển thị dữ liệu gần nhất`}
              </span>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1 text-slate-600 dark:text-slate-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>{isEn ? 'KPI synced (UTC+7):' : 'Cập nhật KPI (UTC+7):'}</span>
              <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                {lastSyncedAt ? new Date(lastSyncedAt).toLocaleTimeString(isEn ? 'en-US' : 'vi-VN') : '—'}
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
                ? (isEn
                    ? `D1 wallet ledger error (${d1WalletState.error}) — click to open Wallet module`
                    : `Lỗi tải sổ cái ví D1 (${d1WalletState.error}) — bấm để mở mục Quản lý Ví`)
                : sepayReconcileError
                  ? (isEn
                      ? `SePay reconciliation query failed (${d1WalletSummary?.sepayReconciliationError || 'unknown error'}) — showing "—" instead of 0`
                      : `Lỗi đối soát SePay (${d1WalletSummary?.sepayReconciliationError || 'không rõ'}) — hiển thị "—" thay vì 0đ`)
                  : isEn
                    ? 'Single source of truth: GET /api/admin/wallets/transactions (all-time Core top-ups, separated from VND order revenue)'
                    : 'Nguồn duy nhất: GET /api/admin/wallets/transactions (lũy kế nạp ví Core toàn thời gian, tách riêng doanh thu đơn VNĐ)'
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
          <span>{isSyncing ? (isEn ? 'Syncing...' : 'Đang đồng bộ...') : (isEn ? 'Sync KPI' : 'Đồng bộ KPI')}</span>
        </button>
      </div>

      {/* Equal-Height KPI Stats Grid */}
      <div className="grid grid-cols-2 items-stretch gap-2.5 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
        <StatCard
          title={isEn ? 'Order Revenue (VND)' : 'Doanh Thu Đơn (VNĐ)'}
          value={formatVnd(metrics.totalRevenue)}
          icon={DollarSign}
          color="emerald"
          change={revenueChangeBadge}
          subtext={revenueSubtext}
          onClick={() => onNavigate('orders')}
        />
        <StatCard
          title={isEn ? 'Total Members' : 'Tổng Thành Viên'}
          value={metrics.totalMembers}
          icon={Users}
          color="violet"
          subtext={isEn ? 'Registered members' : 'Tài khoản thành viên'}
          onClick={() => onNavigate('members')}
        />
        <StatCard
          title={isEn ? 'Managed Games' : 'Kho Game Quản Lý'}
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
          title={isEn ? 'Free Giftcodes' : 'Giftcode Công Khai'}
          value={giftcodesDisplayValue}
          icon={Gift}
          color="sky"
          subtext={giftcodeSubtext}
          onClick={() => onNavigate('free-codes')}
        />
        <StatCard
          title={isEn ? 'Pending Submissions' : 'Code Chờ Duyệt'}
          value={metrics.pendingSubmissions}
          icon={CheckSquare}
          color={metrics.pendingSubmissions > 0 ? 'amber' : 'purple'}
          subtext={
            metrics.pendingSubmissions > 0
              ? (isEn ? 'Requires review' : 'Cần xử lý ngay')
              : (isEn ? 'All reviewed' : 'Đã duyệt hết')
          }
          onClick={() => onNavigate('giftcodes')}
        />
      </div>

      {/* 2-Column Analytics & Lists */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Multi-variable interactive line chart */}
        <MultiLineAnalyticsChart onExternalRefresh={refreshFromServer} />

        {/* Managed Games Overview (accurate label for current list order) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isEn ? 'Managed Games Overview' : 'Danh Sách Game Quản Lý'}
            </h3>
            <button
              onClick={() => onNavigate('games')}
              className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {isEn ? 'View all' : 'Xem tất cả'}
            </button>
          </div>

          <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
            {topGames.map((game) => (
              <div key={game.id} className="flex items-center gap-3 py-3">
                <div className="relative h-10 w-10 flex-shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900/10">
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
      </div>

      {/* 2-Column Tables: Pending Submissions & Recent Transactions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Pending Submissions */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <CheckSquare className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isEn ? 'Pending Giftcode Submissions' : 'Giftcode Thành Viên Gửi Chờ Duyệt'}
              </h3>
            </div>
            <button
              onClick={() => onNavigate('giftcodes')}
              className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {isEn ? `Review (${pendingSubmissions.length})` : `Mở duyệt (${pendingSubmissions.length})`}
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {pendingSubmissions.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                {isEn ? 'No submissions currently pending review.' : 'Hiện không có mã code nào chờ duyệt.'}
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
                      {isEn ? 'Submitted by:' : 'Gửi bởi:'} <strong className="text-slate-700 dark:text-slate-300">{sub.submitterName}</strong>
                    </p>
                  </div>
                  <button
                    onClick={() => onNavigate('giftcodes')}
                    className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-indigo-700"
                  >
                    {isEn ? 'Review' : 'Duyệt'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Balance Changes */}
        <RecentBalanceChangesWidget
          transactions={recentTransactions}
          title={isEn ? 'Recent Balance Changes' : 'Biến Động Số Dư Gần Nhất'}
          subtitle={isEn ? 'Real-time ledger updates' : 'Ghi nhận giao dịch thời gian thực'}
          limit={5}
          totalCount={d1WalletTotalCount}
          latestLedgerAt={recentTransactions[0]?.createdAt || null}
          compact={true}
          showFilters={false}
          onViewAll={() => onNavigate('wallet')}
        />
      </div>

      {/* Đợt 5.3 & 5.5: Top Zero-Result Search Demand + AI Marketplace KPIs (React.lazy) */}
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
    </div>
  );
};
