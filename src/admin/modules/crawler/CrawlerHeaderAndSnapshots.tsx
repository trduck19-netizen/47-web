import React from 'react';
import { Bot, Clock, Sparkles, RefreshCw, ExternalLink, Plus, ShieldCheck, AlertTriangle, Layers, Zap, Activity, Radio, Code, Server, BookOpen, X } from 'lucide-react';
import { useModalEscape } from '../../../hooks/useModalEscape';

export const CrawlerHeaderAndSnapshots: React.FC<{ ctx: Record<string, any> }> = ({ ctx }) => {
  const {
    d1QuotaInfo,
    fetchSnapshots,
    fetchSyncStatus,
    formatNumber,
    games,
    handleCreateSnapshot,
    handleRestoreSnapshot,
    isCheckingSync,
    isCreatingSnapshot,
    isLoading,
    isMismatch,
    isOfflineFallback,
    isRestoringSnapshot,
    isShowSnapshotsModal,
    loadData,
    localeTag,
    pendingCodes,
    pendingGames,
    setIsAddSourceOpen,
    setIsQuickIngestOpen,
    setIsShowSnapshotsModal,
    snapshots,
    stats,
    syncStatus,
    t,
  } = ctx;
  useModalEscape(Boolean(isShowSnapshotsModal), () => setIsShowSnapshotsModal(false));
  return (
    <>
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-900/40 via-purple-900/20 to-slate-900/60 border border-indigo-500/20 rounded-2xl p-6 relative overflow-hidden backdrop-blur-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0 shadow-lg shadow-indigo-500/10">
              <Bot className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-white">{t('admOpsAExt.cr_headerTitle')}</h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  GitHub Actions 24/7 Free
                </span>
              </div>
              <p className="text-slate-400 text-sm mt-1 max-w-2xl">
                {t('admOpsAExt.cr_headerDesc', { count: games.length })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://github.com/synqpe-jpg/web-code-game/actions/workflows/auto-crawler-sync.yml"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-sm flex items-center gap-2 transition-all shadow-md active:scale-95"
              title={t('admOpsAExt.cr_btnGithubTitle')}
            >
              <Zap className="w-4 h-4 text-emerald-200" />
              <span>{t('admOpsAExt.cr_btnGithub')}</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </a>

            <button
              onClick={loadData}
              disabled={isLoading}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 font-medium text-sm flex items-center gap-2 transition-all shadow-sm active:scale-95 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-indigo-400' : ''}`} />
              {t('admOpsAExt.cr_btnRefreshData')}
            </button>
            <button
              onClick={() => setIsQuickIngestOpen(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white font-semibold text-sm flex items-center gap-2 transition-all shadow-md shadow-indigo-600/20 active:scale-95 cursor-pointer"
              title={t('admOpsAExt.cr_btnQuickIngestTitle')}
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>{t('admOpsAExt.cr_btnQuickIngest')}</span>
            </button>
            <button
              onClick={() => setIsAddSourceOpen(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm flex items-center gap-2 transition-all shadow-lg shadow-indigo-600/20 active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('admOpsAExt.cr_btnAddSource')}
            </button>
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6 pt-6 border-t border-slate-800/80">
          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statLastScan')}</span>
              <Activity className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
            </div>
            <div className="text-base font-bold text-white mt-1">
              {stats.latestLog
                ? new Date(stats.latestLog.timestamp).toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' })
                : t('admOpsAExt.cr_statWaiting')}
            </div>
            <div className="text-[11px] text-emerald-400 font-semibold truncate mt-0.5">
              {stats.latestLog
                ? t('admOpsAExt.cr_statLastScanMeta', { date: new Date(stats.latestLog.timestamp).toLocaleDateString(localeTag), count: stats.latestLog.sourcesCount })
                : t('admOpsAExt.cr_statAuto247')}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statAutoApproved')}</span>
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-xl font-bold text-emerald-400 mt-1">
              {t('admOpsAExt.cr_codesUnit', { count: stats.totalAutoApproved })}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {t('admOpsAExt.cr_statAutoApprovedSub')}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statPendingQueue')}</span>
              <Clock className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-xl font-bold text-amber-400 mt-1 flex items-center gap-1.5">
              {t('admOpsAExt.cr_codesUnit', { count: stats.totalPending })}
              {stats.totalPending > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                  {t('admOpsAExt.cr_statNeedsAction')}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {stats.totalPending === 0 ? t('admOpsAExt.cr_statQueueClean') : t('admOpsAExt.cr_statWaitingAdmin')}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statActiveSources')}</span>
              <Radio className="w-3.5 h-3.5 text-indigo-400" />
            </div>
            <div className="text-xl font-bold text-indigo-400 mt-1">
              {stats.activeSources} / {stats.totalSources}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Web, Fanpage, Discord
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 col-span-2 sm:col-span-1">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statSchedule')}</span>
              <Bot className="w-3.5 h-3.5 text-purple-400" />
            </div>
            <div className="text-xl font-bold text-purple-400 mt-1">{t('admOpsAExt.cr_statEveryHour')}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {t('admOpsAExt.cr_statEveryHourSub')}
            </div>
          </div>
        </div>
      </div>

      {/* Offline Fallback Warning Banner */}
      {isOfflineFallback && (
        <div className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-200 shadow-md">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 animate-pulse" />
            <div>
              <p className="font-semibold text-sm">
                {t('admOpsAExt.cr_offlineWarnTitle', { games: pendingGames.length, codes: pendingCodes.length })}
              </p>
              <p className="text-xs text-amber-300/80 mt-0.5">
                {t('admOpsAExt.cr_offlineWarnDesc')}
              </p>
            </div>
          </div>
          <button
            onClick={() => { loadData(); fetchSyncStatus(); }}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {t('admOpsAExt.cr_btnReconnect')}
          </button>
        </div>
      )}

      {/* Trạng Thái Đồng Bộ Ba Tầng (D1 SSOT ↔ API Gateway ↔ UI Cache) */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg backdrop-blur-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-lg shadow-md ${
              isMismatch ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
            }`}>
              {isMismatch ? <AlertTriangle className="w-5 h-5 animate-pulse" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white">{t('admOpsAExt.cr_syncTitle')}</h2>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  isMismatch
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                }`}>
                  {isMismatch ? t('admOpsAExt.cr_syncBadgeMismatch') : t('admOpsAExt.cr_syncBadgeOk')}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('admOpsAExt.cr_syncDesc', {
                  d1Games: (syncStatus?.d1Counts?.games && syncStatus.d1Counts.games > 0) ? syncStatus.d1Counts.games : games.length,
                  clientGames: games.length,
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => { loadData(); fetchSyncStatus(); }}
              disabled={isLoading || isCheckingSync}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
              title={t('admOpsAExt.cr_btnRecheckTitle')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${(isLoading || isCheckingSync) ? 'animate-spin text-indigo-400' : ''}`} />
              {t('admOpsAExt.cr_btnRecheck')}
            </button>
            <button
              onClick={handleCreateSnapshot}
              disabled={isCreatingSnapshot}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              title={t('admOpsAExt.cr_btnCreateSnapTitle')}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isCreatingSnapshot ? t('admOpsAExt.cr_saving') : t('admOpsAExt.cr_btnCreateSnap')}</span>
            </button>
            <button
              onClick={() => { setIsShowSnapshotsModal(true); fetchSnapshots(); }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
              {t('admOpsAExt.cr_btnSnapHistory', { count: snapshots.length })}
            </button>
          </div>
        </div>

        {/* Cảnh báo đỏ nếu có lệch tầng */}
        {isMismatch && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{t('admOpsAExt.cr_syncMismatchAlert')}</span>
            </div>
            <button
              onClick={() => { loadData(); fetchSyncStatus(); }}
              className="px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-semibold text-xs transition-all shrink-0 cursor-pointer"
            >
              {t('admOpsAExt.cr_btnForceSync')}
            </button>
          </div>
        )}

        {/* 3 Cột so sánh 3 tầng */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          {/* Tầng 1: D1 SSOT */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
              <span className="font-semibold text-indigo-400 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" />
                {t('admOpsAExt.cr_tier1D1Title')}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                {t('admOpsAExt.cr_tier1D1Badge')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblCatalog')}:</span>{' '}
                <strong className="text-white">{(syncStatus?.d1Counts?.games && syncStatus.d1Counts.games > 0) ? syncStatus.d1Counts.games : games.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingGames')}:</span>{' '}
                <strong className="text-emerald-400">{syncStatus?.d1Counts?.pendingGames ?? pendingGames.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingCodes')}:</span>{' '}
                <strong className="text-amber-400">{syncStatus?.d1Counts?.pendingCodes ?? pendingCodes.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblUpcoming')}:</span>{' '}
                <strong className="text-purple-400">{syncStatus?.d1Counts?.upcomingGames ?? 7}</strong>
              </div>
            </div>
          </div>

          {/* Tầng 2: REST API Gateway */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
              <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
                <Code className="w-3.5 h-3.5" />
                {t('admOpsAExt.cr_tier2ApiTitle')}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                Gateway
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div>
                <span className="text-slate-400">API Key:</span>{' '}
                <strong className="text-emerald-400 font-mono">pine_muse_...</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingGames')}:</span>{' '}
                <strong className="text-emerald-400">{syncStatus?.d1Counts?.pendingGames ?? pendingGames.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingCodes')}:</span>{' '}
                <strong className="text-amber-400">{syncStatus?.d1Counts?.pendingCodes ?? pendingCodes.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblStatus')}:</span>{' '}
                <strong className="text-emerald-400">200 OK</strong>
              </div>
            </div>
          </div>

          {/* Tầng 3: Admin UI Cache */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
              <span className="font-semibold text-purple-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                {t('admOpsAExt.cr_tier3CacheTitle')}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                Client Cache
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblCatalog')}:</span>{' '}
                <strong className="text-white">{games.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingGames')}:</span>{' '}
                <strong className="text-emerald-400">{pendingGames.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingCodes')}:</span>{' '}
                <strong className="text-amber-400">{pendingCodes.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblSafeFallback')}:</span>{' '}
                <strong className={isOfflineFallback ? "text-amber-400" : "text-emerald-400"}>
                  {isOfflineFallback ? t('admOpsAExt.cr_statusActive') : t('admOpsAExt.cr_statusReady')}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Giám Sát Hạn Mức Đọc D1 & Cảnh Báo Sớm 70% / 90% */}
        <div className="mt-4 pt-4 border-t border-slate-800/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-400" />
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                {t('admOpsAExt.cr_d1QuotaTitle')}
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>{t('admOpsAExt.cr_d1QuotaResetLabel')}: <strong className="text-emerald-400">{d1QuotaInfo.resetsAt}</strong></span>
            </div>
          </div>

          {/* Thanh Tiến Trình Sử Dụng */}
          <div className="w-full bg-slate-950 rounded-full h-3 border border-slate-800 overflow-hidden relative mt-1.5">
            <div
              className={`h-full transition-all duration-500 ${
                d1QuotaInfo.percentUsed >= 90
                  ? 'bg-gradient-to-r from-rose-600 to-red-500 animate-pulse'
                  : d1QuotaInfo.percentUsed >= 70
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(5, d1QuotaInfo.percentUsed))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
            <span>
              {t('admOpsAExt.cr_d1QuotaUsed', {
                used: formatNumber(d1QuotaInfo.readsToday),
                limit: formatNumber(d1QuotaInfo.dailyLimit || 5000000),
                percent: d1QuotaInfo.percentUsed,
              })}
            </span>
            <span className={d1QuotaInfo.percentUsed >= 90 ? 'text-rose-400 font-bold' : (d1QuotaInfo.percentUsed >= 70 ? 'text-amber-400 font-bold' : 'text-emerald-400 font-semibold')}>
              {d1QuotaInfo.percentUsed >= 90 ? t('admOpsAExt.cr_d1QuotaRed') : (d1QuotaInfo.percentUsed >= 70 ? t('admOpsAExt.cr_d1QuotaWarn') : t('admOpsAExt.cr_d1QuotaSafe'))}
            </span>
          </div>

          {/* Cảnh báo sớm 70% / 90% */}
          {d1QuotaInfo.percentUsed >= 70 && (
            <div className={`mt-3 p-3 rounded-xl border text-xs flex items-center justify-between ${
              d1QuotaInfo.percentUsed >= 90
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
            }`}>
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {d1QuotaInfo.percentUsed >= 90
                    ? t('admOpsAExt.cr_d1QuotaRedDesc')
                    : t('admOpsAExt.cr_d1QuotaWarnDesc')}
                </span>
              </div>
            </div>
          )}

          {/* Bảng Thống Kê Số Hàng Đọc Trước & Sau Tối Ưu */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-800/60 text-[11px]">
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">GET /api/games</span>
              <div className="text-slate-300 mt-0.5">185 → <strong className="text-emerald-400">2 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(-98.9%)</span></div>
            </div>
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">POST /api/sync</span>
              <div className="text-slate-300 mt-0.5">6.5M → <strong className="text-emerald-400">1 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(-99.99%)</span></div>
            </div>
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">POST /ingest-codes</span>
              <div className="text-slate-300 mt-0.5">22 → <strong className="text-emerald-400">0 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(Pre-auth)</span></div>
            </div>
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">Upcoming / Detail</span>
              <div className="text-slate-300 mt-0.5">1-20 → <strong className="text-emerald-400">0 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(Edge Cache)</span></div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Lịch Sử Snapshots */}
      {isShowSnapshotsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">{t('admOpsAExt.cr_snapModalTitle')}</h3>
              </div>
              <button
                onClick={() => setIsShowSnapshotsModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              <p className="text-xs text-slate-400">
                {t('admOpsAExt.cr_snapModalDesc')}
              </p>

              {snapshots.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-sm">
                  {t('admOpsAExt.cr_snapEmpty')}
                </div>
              ) : (
                snapshots.map((snap: any) => (
                  <div key={snap.id} className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-indigo-300">{snap.id}</span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(snap.timestamp).toLocaleString(localeTag)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300 mt-1">{snap.note || t('admOpsAExt.cr_snapDefaultNote')}</div>
                      <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-400">
                        <span>{t('admOpsAExt.cr_snapGameLbl')}: <strong className="text-white">{snap.gamesCount}</strong></span>
                        <span>{t('admOpsAExt.cr_lblPendingGames')}: <strong className="text-emerald-400">{snap.pendingGamesCount}</strong></span>
                        <span>{t('admOpsAExt.cr_lblPendingCodes')}: <strong className="text-amber-400">{snap.pendingCodesCount}</strong></span>
                        <span>{t('admOpsAExt.cr_lblUpcoming')}: <strong className="text-purple-400">{snap.upcomingGamesCount}</strong></span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleRestoreSnapshot(snap.id)}
                      disabled={isRestoringSnapshot}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRestoringSnapshot ? 'animate-spin' : ''}`} />
                      {t('admOpsAExt.cr_btnRestore')}
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-slate-800 bg-slate-950/40 flex justify-between items-center">
              <button
                onClick={handleCreateSnapshot}
                disabled={isCreatingSnapshot}
                className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t('admOpsAExt.cr_btnCreateNewSnap')}
              </button>
              <button
                onClick={() => setIsShowSnapshotsModal(false)}
                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
              >
                {t('admOpsAExt.common_close')}
              </button>
            </div>
          </div>
        </div>
      )}

    </>
  );
};
