import React from 'react';
import { XCircle, Clock, Sparkles, RefreshCw, Search, Check, ExternalLink, ShieldCheck, Copy, Code, Key, Terminal, Send, Eye, EyeOff, Lock, BookOpen } from 'lucide-react';
import { TemporaryAuditTokenManager } from '../../components/TemporaryAuditTokenManager';

export const CrawlerApiConsoleSection: React.FC<{ ctx: Record<string, any> }> = ({ ctx }) => {
  const {
    apiSnippetLang,
    apiTestError,
    apiTestResponse,
    copiedKey,
    copiedSnippet,
    copiedUrl,
    crawlerApiConfig,
    getApiSnippet,
    handleCopyText,
    handleExecuteApiTest,
    handleRegenerateApiKey,
    handleSaveApiConfig,
    isExecutingApiTest,
    onShowToast,
    setApiSnippetLang,
    setCrawlerApiConfig,
    setShowApiKey,
    setTestBotNameInput,
    setTestCodesInput,
    setTestGameInput,
    setTestInstructionsInput,
    setTestRedeemUrlInput,
    setTestRewardsInput,
    showApiKey,
    t,
    testBotNameInput,
    testCodesInput,
    testGameInput,
    testInstructionsInput,
    testRedeemUrlInput,
    testRewardsInput,
  } = ctx;
  return (
    <>
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-purple-950/50 via-slate-900 to-indigo-950/50 border border-purple-500/30 rounded-2xl p-5 shadow-xl shadow-purple-950/20">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-white flex items-center gap-2">
                    <Code className="w-5 h-5 text-purple-400" />
                    {t('admOpsAExt.cr_apiHeaderTitle')}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    REST API ONLINE
                  </span>
                </div>
                <p className="text-slate-300 text-xs sm:text-sm mt-1.5 max-w-3xl leading-relaxed">
                  {t('admOpsAExt.cr_apiHeaderDesc')}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href="/api/crawler/ingest-codes"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-all border border-slate-700 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-purple-400" />
                  <span>{t('admOpsAExt.cr_apiBtnViewDocs')}</span>
                </a>
              </div>
            </div>
          </div>

          {/* MỤC QUẢN LÝ KHÓA KIỂM TOÁN TẠM THỜI (2FA BẢO MẬT) */}
          <TemporaryAuditTokenManager onShowToast={(title, msg, type) => onShowToast(title, msg, type === 'warning' ? 'info' : type)} />

          {/* 3 Core Architecture Pillars */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 relative overflow-hidden">
              <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 mb-3">
                <Search className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiPillar1Title')}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t('admOpsAExt.cr_apiPillar1Desc')}
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 relative overflow-hidden">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-3">
                <Sparkles className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiPillar2Title')}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t('admOpsAExt.cr_apiPillar2Desc')}
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 relative overflow-hidden">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-3">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiPillar3Title')}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t('admOpsAExt.cr_apiPillar3Desc')}
              </p>
            </div>
          </div>

          {/* Credentials & Configuration Panel */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiCredTitle')}</h3>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                Method: <strong className="text-emerald-400 font-bold">POST</strong> & <strong className="text-sky-400 font-bold">GET</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Endpoint URL Box */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t('admOpsAExt.cr_apiEndpointLabel')}
                </label>
                <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 font-mono">
                    POST
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={typeof window !== 'undefined' ? `${window.location.origin}/api/crawler/ingest-codes` : 'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes'}
                    className="bg-transparent text-xs text-slate-200 font-mono flex-1 outline-none select-all"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(typeof window !== 'undefined' ? `${window.location.origin}/api/crawler/ingest-codes` : 'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes', 'url')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? t('admOpsAExt.common_copied') : t('admOpsAExt.common_copy')}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {t('admOpsAExt.cr_apiAuthHeaderHint')}
                </p>
              </div>

              {/* API Key Box */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    {t('admOpsAExt.cr_apiKeyLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={handleRegenerateApiKey}
                    className="text-[11px] text-purple-400 hover:text-purple-300 flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t('admOpsAExt.cr_apiRegenKeyBtn')}</span>
                  </button>
                </div>
                <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                  <Lock className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    readOnly
                    value={crawlerApiConfig.apiKey || ''}
                    placeholder={t('admOpsAExt.cr_apiNoKeyPlaceholder')}
                    className="bg-transparent text-xs text-amber-300 font-mono flex-1 outline-none select-all font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
                    title={showApiKey ? t('admOpsAExt.cr_apiHideKey') : t('admOpsAExt.cr_apiShowKey')}
                  >
                    {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyText(crawlerApiConfig.apiKey || '', 'key')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey ? t('admOpsAExt.common_copied') : t('admOpsAExt.common_copy')}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {t('admOpsAExt.cr_apiKeySecurityHint')}
                </p>
              </div>
            </div>

            {/* Quick Toggle Controls */}
            <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={crawlerApiConfig.enabled}
                    onChange={(e) => handleSaveApiConfig({ enabled: e.target.checked })}
                    className="w-4 h-4 rounded text-purple-600 bg-slate-950 border-slate-700 focus:ring-purple-500 focus:ring-offset-slate-900"
                  />
                  <span className="text-slate-300 font-medium">{t('admOpsAExt.cr_apiEnableGatewayOpt')}</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={crawlerApiConfig.autoPublish}
                    onChange={(e) => handleSaveApiConfig({ autoPublish: e.target.checked })}
                    className="w-4 h-4 rounded text-emerald-600 bg-slate-950 border-slate-700 focus:ring-emerald-500 focus:ring-offset-slate-900"
                  />
                  <span className="text-slate-300 font-medium">{t('admOpsAExt.cr_apiAutoPubOpt')}</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-400 text-xs">{t('admOpsAExt.cr_apiBotNameLabel')}:</span>
                <input
                  type="text"
                  value={crawlerApiConfig.botName || 'Muse Master Bot'}
                  onChange={(e) => setCrawlerApiConfig({ ...crawlerApiConfig, botName: e.target.value })}
                  onBlur={() => handleSaveApiConfig({ botName: crawlerApiConfig.botName })}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-purple-500 font-medium"
                />
              </div>
            </div>
          </div>

          {/* Live Interactive Test Console */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiConsoleTitle')}</h3>
              </div>
              <span className="text-[11px] text-slate-400">
                {t('admOpsAExt.cr_apiConsoleSub')}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left Column: Input Form */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {t('admOpsAExt.cr_apiTestGameLabel')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={testGameInput}
                    onChange={(e) => setTestGameInput(e.target.value)}
                    placeholder={t('admOpsAExt.cr_apiTestGamePlaceholder')}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-medium"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    {t('admOpsAExt.cr_apiTestGameHint')}
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-300">
                      {t('admOpsAExt.cr_apiTestCodesLabel')}
                    </label>
                    <span className="text-[10px] text-slate-400">{t('admOpsAExt.cr_apiTestCodesOptional')}</span>
                  </div>
                  <textarea
                    rows={3}
                    value={testCodesInput}
                    onChange={(e) => setTestCodesInput(e.target.value)}
                    placeholder="MONGTHIENKIEM&#10;VIP666&#10;VIP888&#10;VIP999"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-300">
                      {t('admOpsAExt.cr_apiTestInstrLabel')} <span className="text-purple-400 font-normal">{t('admOpsAExt.cr_apiTestInstrPerm')}</span>
                    </label>
                    <span className="text-[10px] text-purple-400 font-medium">{t('admOpsAExt.cr_apiTestMultiline')}</span>
                  </div>
                  <textarea
                    rows={3}
                    value={testInstructionsInput}
                    onChange={(e) => setTestInstructionsInput(e.target.value)}
                    placeholder={t('admOpsAExt.cr_apiTestInstrPlaceholder')}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-sans"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    {t('admOpsAExt.cr_apiTestInstrHint')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestRedeemUrlLabel')}</label>
                    <input
                      type="url"
                      value={testRedeemUrlInput}
                      onChange={(e) => setTestRedeemUrlInput(e.target.value)}
                      placeholder="https://nap.vplay.vn..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestRewardsLabel')}</label>
                    <input
                      type="text"
                      value={testRewardsInput}
                      onChange={(e) => setTestRewardsInput(e.target.value)}
                      placeholder={t('admOpsAExt.cr_apiTestRewardsPlaceholder')}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestSourceLabel')}</label>
                    <input
                      type="text"
                      value={testBotNameInput}
                      onChange={(e) => setTestBotNameInput(e.target.value)}
                      placeholder="Muse Crawler Bot"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-medium"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleExecuteApiTest}
                    disabled={isExecutingApiTest || !testGameInput.trim() || (!testCodesInput.trim() && !testInstructionsInput.trim() && !testRedeemUrlInput.trim())}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-purple-600/20 active:scale-98 cursor-pointer disabled:opacity-50"
                  >
                    <Send className={`w-3.5 h-3.5 ${isExecutingApiTest ? 'animate-spin' : ''}`} />
                    <span>{isExecutingApiTest ? t('admOpsAExt.cr_apiTestSendingBtn') : t('admOpsAExt.cr_apiTestSendBtn')}</span>
                  </button>
                </div>
              </div>

              {/* Right Column: Live API Response Viewer */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    {t('admOpsAExt.cr_apiRespLabel')}
                  </label>
                  {apiTestResponse && (
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                      apiTestResponse.success
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    }`}>
                      {apiTestResponse.success ? t('admOpsAExt.cr_apiRespSuccessBadge') : t('admOpsAExt.cr_apiRespErrBadge')}
                    </span>
                  )}
                </div>

                <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-3 min-h-[220px] max-h-[320px] overflow-y-auto font-mono text-[11px] text-slate-300">
                  {apiTestResponse ? (
                    <pre className="whitespace-pre-wrap leading-relaxed">
                      {JSON.stringify(apiTestResponse, null, 2)}
                    </pre>
                  ) : apiTestError ? (
                    <div className="text-rose-400 flex items-start gap-2">
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong>{t('admOpsAExt.cr_apiRespErrPrefix')}:</strong>
                        <p className="mt-1">{apiTestError}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-1 text-center py-8">
                      <Terminal className="w-8 h-8 text-slate-700" />
                      <p>{t('admOpsAExt.cr_apiRespEmptyTitle')}</p>
                      <p className="text-[10px]">{t('admOpsAExt.cr_apiRespEmptyHint')}</p>
                    </div>
                  )}
                </div>

                {apiTestResponse && apiTestResponse.results && apiTestResponse.results[0] && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      {apiTestResponse.results[0].matchedGame?.icon_url && (
                        <img
                          src={apiTestResponse.results[0].matchedGame.icon_url}
                          alt="Icon"
                          className="w-6 h-6 rounded-md object-cover border border-slate-700"
                        />
                      )}
                      <div>
                        <span className="text-slate-400 text-[10px]">{t('admOpsAExt.cr_apiMatchedGameLbl')}:</span>{' '}
                        <strong className="text-white">{apiTestResponse.results[0].matchedGame?.name}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      {apiTestResponse.results[0].instructionsUpdated && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold text-[10px] border border-purple-500/30">
                          {t('admOpsAExt.cr_apiBadgeInstrUpdated')}
                        </span>
                      )}
                      {apiTestResponse.results[0].redeemUrlUpdated && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold text-[10px] border border-sky-500/30">
                          {t('admOpsAExt.cr_apiBadgeRedeemUrl')}
                        </span>
                      )}
                      {(apiTestResponse.results[0].addedCount !== undefined && apiTestResponse.results[0].addedCount > 0) && (
                        <span className="text-emerald-400 font-semibold">
                          {t('admOpsAExt.cr_apiAddedNewCodes', { count: apiTestResponse.results[0].addedCount })}
                        </span>
                      )}
                      {apiTestResponse.results[0].duplicateCount > 0 && (
                        <span className="text-amber-400">
                          {t('admOpsAExt.cr_apiDupCount', { count: apiTestResponse.results[0].duplicateCount })}
                        </span>
                      )}
                      {apiTestResponse.results[0].autoPublished && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                          {t('admOpsAExt.cr_apiBadgeAutoPublished')}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Ready-to-use Code Snippets (Python, cURL, Node.js) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Code className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiSnippetsTitle')}</h3>
              </div>

              {/* Language Selector */}
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setApiSnippetLang('python')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    apiSnippetLang === 'python'
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Python (Muse Bot)
                </button>
                <button
                  type="button"
                  onClick={() => setApiSnippetLang('curl')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    apiSnippetLang === 'curl'
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  cURL (Terminal)
                </button>
                <button
                  type="button"
                  onClick={() => setApiSnippetLang('nodejs')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    apiSnippetLang === 'nodejs'
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Node.js (Fetch)
                </button>
              </div>
            </div>

            {/* Snippet Code Viewer */}
            <div className="relative bg-slate-950 border border-slate-800 rounded-xl p-4 font-mono text-xs text-slate-300">
              <button
                type="button"
                onClick={() => handleCopyText(getApiSnippet(apiSnippetLang), apiSnippetLang)}
                className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700 shadow"
              >
                {copiedSnippet === apiSnippetLang ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSnippet === apiSnippetLang ? t('admOpsAExt.common_copied') : t('admOpsAExt.cr_apiCopyCodeBtn')}</span>
              </button>

              <pre className="overflow-x-auto leading-relaxed pt-2">
                {getApiSnippet(apiSnippetLang)}
              </pre>
            </div>
          </div>

          {/* Note on Expiration Date format for Muse / Bot */}
          <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-500/30 text-xs text-slate-300 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-purple-300">
              <Clock className="w-4 h-4 text-purple-400" />
              <span>{t('admOpsAExt.cr_apiExpDocTitle')}</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1 text-[11px]">
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiExpBullet1Head')}</strong> {t('admOpsAExt.cr_apiExpBullet1Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiExpBullet2Head')}</strong> {t('admOpsAExt.cr_apiExpBullet2Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiExpBullet3Head')}</strong> {t('admOpsAExt.cr_apiExpBullet3Body')}</li>
            </ul>
          </div>

          {/* Note on Instructions Editing Permission for Muse / Bot */}
          <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30 text-xs text-slate-300 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-indigo-300">
              <BookOpen className="w-4 h-4 text-indigo-400" />
              <span>{t('admOpsAExt.cr_apiInstrDocTitle')}</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1 text-[11px]">
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet1Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet1Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet2Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet2Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet3Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet3Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet4Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet4Body')}</li>
            </ul>
          </div>

    </>
  );
};
