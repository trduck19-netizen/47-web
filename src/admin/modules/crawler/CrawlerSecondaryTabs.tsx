import React from 'react';
import { Bot, RefreshCw, Search, Check, ExternalLink, Plus, Trash2, Globe, ChevronRight, ChevronLeft, Zap, X } from 'lucide-react';

export const CrawlerSecondaryTabs: React.FC<{ ctx: Record<string, any> }> = ({ ctx }) => {
  const {
    activeTab,
    filteredSources,
    games,
    getSourceIcon,
    handleDeleteAllFilteredSources,
    handleQuickTestScrape,
    handleToggleAllFilteredSources,
    handleToggleSource,
    loadData,
    localeTag,
    logs,
    paginatedSources,
    setDeletingSourceId,
    setIsAddSourceOpen,
    setSourcePage,
    setSourceSearch,
    setSourceStatusFilter,
    setSourceTypeFilter,
    sourcePage,
    sourceSearch,
    sourceStatusFilter,
    sourceTypeFilter,
    sources,
    sourcesPerPage,
    t,
    totalSourcePages,
  } = ctx;
  return (
    <>
      {/* TAB 2: CRAWLER SOURCES MANAGER */}
      {activeTab === 'sources' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">{t('admOpsAExt.cr_srcHeaderTitle')}</h2>
              <p className="text-slate-400 text-xs mt-0.5">
                {t('admOpsAExt.cr_srcHeaderDesc', { count: sources.length })}
              </p>
            </div>
            <button
              onClick={() => setIsAddSourceOpen(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm flex items-center gap-2 transition-all self-start md:self-auto shadow-lg shadow-indigo-600/20"
            >
              <Plus className="w-4 h-4" />
              {t('admOpsAExt.cr_srcBtnAddNew')}
            </button>
          </div>

          {/* Facebook & Automation Intelligence Notice */}
          <div className="bg-blue-950/30 border border-blue-500/30 rounded-2xl p-4 flex items-start gap-3 text-slate-300 text-xs backdrop-blur-sm">
            <div className="p-2 rounded-xl bg-blue-500/20 border border-blue-500/30 text-blue-400 shrink-0 mt-0.5">
              <Bot className="w-5 h-5 animate-pulse" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-white text-sm">{t('admOpsAExt.cr_fbNoticeTitle')}</strong>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  Cross-Source Game Intelligence 2.0
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed text-xs">
                {t('admOpsAExt.cr_fbNoticeDesc')}
              </p>
            </div>
          </div>

          {/* Search, Filter & Bulk Actions Bar */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('admOpsAExt.cr_srcSearchPlaceholder')}
                  value={sourceSearch}
                  onChange={(e) => setSourceSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                />
                {sourceSearch && (
                  <button
                    onClick={() => setSourceSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={sourceTypeFilter}
                  onChange={(e) => setSourceTypeFilter(e.target.value as any)}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="ALL">{t('admOpsAExt.cr_srcTypeAll')}</option>
                  <option value="reputable_web">{t('admOpsAExt.cr_srcTypeWeb')}</option>
                  <option value="official_site">{t('admOpsAExt.cr_srcTypeOfficial')}</option>
                  <option value="official_fb">{t('admOpsAExt.cr_srcTypeFb')}</option>
                  <option value="community_discord">{t('admOpsAExt.cr_srcTypeDiscord')}</option>
                </select>

                <select
                  value={sourceStatusFilter}
                  onChange={(e) => setSourceStatusFilter(e.target.value as any)}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="ALL">{t('admOpsAExt.cr_srcStatusAll')}</option>
                  <option value="ENABLED">{t('admOpsAExt.cr_srcStatusEnabled', { count: sources.filter((s: any) => s.isEnabled).length })}</option>
                  <option value="DISABLED">{t('admOpsAExt.cr_srcStatusDisabled', { count: sources.filter((s: any) => !s.isEnabled).length })}</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-800">
              <span className="text-xs text-slate-400 font-medium">
                {t('admOpsAExt.cr_srcMatchedCount', { filtered: filteredSources.length, total: sources.length })}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handleToggleAllFilteredSources(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 text-xs font-medium border border-emerald-500/20 transition-colors cursor-pointer"
                  title={t('admOpsAExt.cr_srcEnableAllTitle')}
                >
                  {t('admOpsAExt.cr_srcEnableAllBtn')}
                </button>
                <button
                  onClick={() => handleToggleAllFilteredSources(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white text-xs font-medium border border-slate-700 transition-colors cursor-pointer"
                  title={t('admOpsAExt.cr_srcDisableAllTitle')}
                >
                  {t('admOpsAExt.cr_srcDisableAllBtn')}
                </button>
                {filteredSources.length > 0 && (sourceSearch || sourceTypeFilter !== 'ALL' || sourceStatusFilter !== 'ALL') && (
                  <button
                    onClick={handleDeleteAllFilteredSources}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 text-xs font-medium border border-rose-500/30 transition-colors flex items-center gap-1 cursor-pointer"
                    title={t('admOpsAExt.cr_srcDeleteFilteredTitle')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_srcDeleteFilteredBtn', { count: filteredSources.length })}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Sources Grid or Empty State */}
          {paginatedSources.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <Globe className="w-12 h-12 text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-white">{t('admOpsAExt.cr_srcEmptyTitle')}</h3>
              <p className="text-slate-400 text-sm mt-1 max-w-md mx-auto">
                {t('admOpsAExt.cr_srcEmptyDesc')}
              </p>
              {(sourceSearch || sourceTypeFilter !== 'ALL' || sourceStatusFilter !== 'ALL') && (
                <button
                  onClick={() => {
                    setSourceSearch('');
                    setSourceTypeFilter('ALL');
                    setSourceStatusFilter('ALL');
                  }}
                  className="mt-4 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                >
                  {t('admOpsAExt.cr_srcResetFilterBtn')}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {paginatedSources.map((src: any) => {
                const matchedGame = games.find((g: any) => g.slug === src.targetGameSlug);
                return (
                  <div
                    key={src.id}
                    className={`bg-slate-900 border rounded-2xl p-5 flex flex-col justify-between transition-all ${
                      src.isEnabled ? 'border-slate-800 hover:border-slate-700' : 'border-slate-800/40 opacity-60'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 shrink-0">
                            {getSourceIcon(src.type)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-semibold text-white text-sm truncate" title={src.name}>
                              {src.name}
                            </h3>
                            <span className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">
                              {src.type}
                            </span>
                            {src.type === 'official_fb' && (
                              <span className="inline-block mt-0.5 text-[10px] font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.2 rounded">
                                🛡️ Meta Guard: Cross-Source
                              </span>
                            )}
                          </div>
                        </div>

                        {/* On/Off Switch */}
                        <button
                          onClick={() => handleToggleSource(src.id)}
                          className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors shrink-0 ${
                            src.isEnabled ? 'bg-emerald-600 justify-end' : 'bg-slate-700 justify-start'
                          }`}
                          title={src.isEnabled ? t('admOpsAExt.cr_srcToggleOnTitle') : t('admOpsAExt.cr_srcToggleOffTitle')}
                        >
                          <div className="bg-white w-4 h-4 rounded-full shadow-md" />
                        </button>
                      </div>

                      <div className="mt-4 space-y-2">
                        <div className="text-xs text-slate-300">
                          <span className="text-slate-500">{t('admOpsAExt.cr_srcTargetLbl')}: </span>
                          {matchedGame ? (
                            <span className="font-semibold text-indigo-400">{matchedGame.name}</span>
                          ) : (
                            <span className="text-slate-400 italic">{t('admOpsAExt.cr_srcAutoDetectGame')}</span>
                          )}
                        </div>

                        {src.description && (
                          <p className="text-xs text-slate-400 line-clamp-1 italic" title={src.description}>
                            {src.description}
                          </p>
                        )}

                        <div className="text-xs text-slate-400 bg-slate-950 p-2 rounded-lg border border-slate-800 font-mono truncate">
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:text-indigo-400 flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">{src.url}</span>
                          </a>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-500">
                      <span>{t('admOpsAExt.cr_lblStatus')}: {src.isEnabled ? t('admOpsAExt.cr_srcStatusScanning') : t('admOpsAExt.cr_srcStatusPaused')}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleQuickTestScrape(src)}
                          className="px-2 py-1 rounded bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 text-xs font-medium border border-indigo-500/20 flex items-center gap-1 transition-colors cursor-pointer"
                          title={t('admOpsAExt.cr_srcTestScrapeTitle')}
                        >
                          <Zap className="w-3 h-3 text-indigo-400" />
                          <span>{t('admOpsAExt.cr_srcTestScrapeBtn')}</span>
                        </button>
                        <button
                          onClick={() => setDeletingSourceId(src.id)}
                          className="text-rose-400 hover:text-rose-300 p-1 rounded hover:bg-rose-500/10 transition-colors cursor-pointer"
                          title={t('admOpsAExt.cr_srcDeleteOneTitle')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          {totalSourcePages > 1 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-slate-400">
                {t('admOpsAExt.cr_srcPageSummary', {
                  page: sourcePage,
                  totalPages: totalSourcePages,
                  from: (sourcePage - 1) * sourcesPerPage + 1,
                  to: Math.min(sourcePage * sourcesPerPage, filteredSources.length),
                  total: filteredSources.length,
                })}
              </span>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => setSourcePage(1)}
                  disabled={sourcePage === 1}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  {t('admOpsAExt.cr_pageFirst')}
                </button>
                <button
                  onClick={() => setSourcePage((p: number) => Math.max(1, p - 1))}
                  disabled={sourcePage === 1}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  title={t('admOpsAExt.cr_pagePrev')}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {Array.from({ length: totalSourcePages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalSourcePages || Math.abs(p - sourcePage) <= 2)
                  .map((p, idx, arr) => {
                    const prev = arr[idx - 1];
                    const showEllipsis = prev && p - prev > 1;
                    return (
                      <React.Fragment key={p}>
                        {showEllipsis && <span className="text-slate-600 px-1 text-xs">...</span>}
                        <button
                          onClick={() => setSourcePage(p)}
                          className={`w-7 h-7 rounded-lg text-xs font-medium transition-colors ${
                            sourcePage === p
                              ? 'bg-indigo-600 text-white font-bold'
                              : 'bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700'
                          }`}
                        >
                          {p}
                        </button>
                      </React.Fragment>
                    );
                  })}

                <button
                  onClick={() => setSourcePage((p: number) => Math.min(totalSourcePages, p + 1))}
                  disabled={sourcePage === totalSourcePages}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  title={t('admOpsAExt.cr_pageNext')}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setSourcePage(totalSourcePages)}
                  disabled={sourcePage === totalSourcePages}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  {t('admOpsAExt.cr_pageLast')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: LOGS & HISTORY */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">{t('admOpsAExt.cr_logsTitle')}</h2>
              <p className="text-slate-400 text-xs mt-0.5">
                {t('admOpsAExt.cr_logsDesc')}
              </p>
            </div>
            <button
              onClick={loadData}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('admOpsAExt.cr_logsReloadBtn')}
            </button>
          </div>

          {logs.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 text-sm">
              {t('admOpsAExt.cr_logsEmpty')}
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map((log: any) => (
                <div key={log.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                      <span className="font-semibold text-white text-sm">
                        {t('admOpsAExt.cr_logsSessionPrefix', { time: new Date(log.timestamp).toLocaleString(localeTag) })}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">
                      {t('admOpsAExt.cr_logsSourcesScanned', { count: log.sourcesCount })}
                    </span>
                  </div>

                  <p className="text-sm text-slate-300">{log.summary}</p>

                  <div className="flex flex-wrap gap-2 text-xs pt-1">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                      {t('admOpsAExt.cr_logsBadgeAutoApproved', { count: log.autoApprovedCount })}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
                      {t('admOpsAExt.cr_logsBadgePendingAdded', { count: log.pendingAddedCount })}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-medium">
                      {t('admOpsAExt.cr_logsBadgeDuplicates', { count: log.duplicatesCount })}
                    </span>
                  </div>

                  {Array.isArray(log.autoCodes) && log.autoCodes.length > 0 && (
                    <div className="mt-2 text-xs text-slate-400 bg-slate-950 p-2.5 rounded-lg border border-slate-800 font-mono space-y-1">
                      <div className="text-slate-500 font-sans font-medium text-[11px]">{t('admOpsAExt.cr_logsAutoCodesList')}</div>
                      {log.autoCodes.map((c: string, i: number) => (
                        <div key={i} className="text-emerald-400 truncate flex items-center gap-1"><Check className="w-3 h-3 shrink-0" aria-hidden="true" /><span>{c}</span></div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SCORING EXPLANATION */}
      {activeTab === 'scoring' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Tier 1 */}
            <div className="bg-gradient-to-br from-emerald-950/40 to-slate-900 border border-emerald-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
                  1
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier1Title')}</h3>
                  <span className="text-xs text-emerald-400 font-semibold">{t('admOpsAExt.cr_scoreTier1Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier1Desc', { count: games.length })}
              </p>
            </div>

            {/* Tier 2 */}
            <div className="bg-gradient-to-br from-sky-950/40 to-slate-900 border border-sky-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold">
                  2
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier2Title')}</h3>
                  <span className="text-xs text-sky-400 font-semibold">{t('admOpsAExt.cr_scoreTier2Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier2Desc')}
              </p>
            </div>

            {/* Tier 3 */}
            <div className="bg-gradient-to-br from-amber-950/40 to-slate-900 border border-amber-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  3
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier3Title')}</h3>
                  <span className="text-xs text-amber-400 font-semibold">{t('admOpsAExt.cr_scoreTier3Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier3Desc')}
              </p>
            </div>

            {/* Tier 4 */}
            <div className="bg-gradient-to-br from-rose-950/40 to-slate-900 border border-rose-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center font-bold">
                  4
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier4Title')}</h3>
                  <span className="text-xs text-rose-400 font-semibold">{t('admOpsAExt.cr_scoreTier4Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier4Desc')}
              </p>
            </div>
          </div>
        </div>
      )}

    </>
  );
};
