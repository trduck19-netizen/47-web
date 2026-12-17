import React from 'react';
import { CheckCircle2, Sparkles, RefreshCw, Zap } from 'lucide-react';
import { FormModal } from '../../components/ui/FormModal';
import { ConfirmModal } from '../../components/ui/ConfirmModal';
import { SearchableGameSelect } from '../../components/ui/SearchableGameSelect';

export const CrawlerModals: React.FC<{ ctx: Record<string, any> }> = ({ ctx }) => {
  const {
    deletingSourceId,
    editCodeValue,
    editExpiresAt,
    editGameSlug,
    editRewards,
    editingCode,
    games,
    handleAddSource,
    handleAnalyzeQuickPost,
    handleApproveAllQuickCodes,
    handleCreatePendingGame,
    handleDeleteSource,
    handleSaveQuickCodesToPending,
    handleSubmitEdit,
    isAddPendingGameOpen,
    isAddSourceOpen,
    isAnalyzingQuick,
    isQuickIngestOpen,
    isSubmittingGame,
    isSubmittingQuick,
    newGameCategory,
    newGameCodes,
    newGameDeveloper,
    newGameIconUrl,
    newGameInstructions,
    newGameName,
    newGamePlatform,
    newSourceDesc,
    newSourceGameSlug,
    newSourceName,
    newSourceType,
    newSourceUrl,
    quickExtractedCodes,
    quickIngestGameSlug,
    quickIngestText,
    setDeletingSourceId,
    setEditCodeValue,
    setEditExpiresAt,
    setEditGameSlug,
    setEditRewards,
    setEditingCode,
    setIsAddPendingGameOpen,
    setIsAddSourceOpen,
    setIsQuickIngestOpen,
    setNewGameCategory,
    setNewGameCodes,
    setNewGameDeveloper,
    setNewGameIconUrl,
    setNewGameInstructions,
    setNewGameName,
    setNewGamePlatform,
    setNewSourceDesc,
    setNewSourceGameSlug,
    setNewSourceName,
    setNewSourceType,
    setNewSourceUrl,
    setQuickExtractedCodes,
    setQuickIngestGameSlug,
    setQuickIngestText,
    t,
  } = ctx;
  return (
    <>
      {/* MODAL: Thêm Nguồn Cào Mới */}
      <FormModal
        isOpen={isAddSourceOpen}
        onClose={() => setIsAddSourceOpen(false)}
        title={t('admOpsAExt.cr_modalAddSrcTitle')}
      >
        <form onSubmit={handleAddSource} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('admOpsAExt.cr_modalSrcNameLbl')} <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={newSourceName}
              onChange={(e) => setNewSourceName(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalSrcNamePlaceholder')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalSrcTypeLbl')}</label>
              <select
                value={newSourceType}
                onChange={(e) => setNewSourceType(e.target.value as any)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="reputable_web">{t('admOpsAExt.cr_modalSrcTypeWeb')}</option>
                <option value="official_fb">{t('admOpsAExt.cr_modalSrcTypeFb')}</option>
                <option value="community_discord">{t('admOpsAExt.cr_modalSrcTypeDiscord')}</option>
                <option value="official_site">{t('admOpsAExt.cr_modalSrcTypeOfficial')}</option>
              </select>
            </div>

            <div>
              <SearchableGameSelect
                games={games}
                selectedGameSlug={newSourceGameSlug}
                onSelectGame={(g: any) => setNewSourceGameSlug(g ? (g.slug || g.id) : '')}
                label={t('admOpsAExt.cr_modalSrcGameLbl')}
                placeholder={t('admOpsAExt.cr_modalSrcGamePlaceholder')}
                allowClear
                clearLabel={t('admOpsAExt.cr_modalSrcGameClear')}
                dropdownAlign="right"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('admOpsAExt.cr_modalSrcUrlLbl')} <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <input
              type="url"
              required
              value={newSourceUrl}
              onChange={(e) => setNewSourceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalSrcDescLbl')}</label>
            <textarea
              rows={2}
              value={newSourceDesc}
              onChange={(e) => setNewSourceDesc(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalSrcDescPlaceholder')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsAddSourceOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium transition-colors"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors shadow-lg shadow-indigo-600/20"
            >
              {t('admOpsAExt.cr_modalSrcSubmitBtn')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* MODAL: Sửa & Duyệt Mã Code */}
      <FormModal
        isOpen={Boolean(editingCode)}
        onClose={() => setEditingCode(null)}
        title={t('admOpsAExt.cr_modalEditCodeTitle')}
      >
        <form onSubmit={handleSubmitEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_thCode')}</label>
            <input
              type="text"
              required
              value={editCodeValue}
              onChange={(e) => setEditCodeValue(e.target.value.toUpperCase())}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-amber-700 dark:text-amber-300 font-mono font-bold focus:outline-none focus:border-indigo-500 uppercase"
            />
          </div>

          <div>
            <SearchableGameSelect
              games={games}
              selectedGameSlug={editGameSlug}
              onSelectGame={(g: any) => setEditGameSlug(g.slug || g.id)}
              label={t('admOpsAExt.cr_modalEditGameLbl')}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestRewardsLabel')}</label>
            <input
              type="text"
              required
              value={editRewards}
              onChange={(e) => setEditRewards(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.cr_modalEditExpLbl')}</label>
              <button
                type="button"
                onClick={() => setEditExpiresAt('')}
                className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                  !editExpiresAt
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 hover:text-slate-200'
                }`}
              >
                {t('admOpsAExt.cr_modalEditNoExpBtn')}
              </button>
            </div>
            <input
              type="date"
              value={editExpiresAt}
              onChange={(e) => setEditExpiresAt(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            />
            {!editExpiresAt && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400 italic mt-1">{t('admOpsAExt.cr_modalEditNoExpHint')}</p>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setEditingCode(null)}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium transition-colors"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors shadow-lg shadow-emerald-600/20"
            >
              {t('admOpsAExt.cr_modalEditSubmitBtn')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* MODAL: Trích Xuất Nhanh Bài Viết Fanpage */}
      <FormModal
        isOpen={isQuickIngestOpen}
        onClose={() => {
          setIsQuickIngestOpen(false);
          setQuickExtractedCodes([]);
          setQuickIngestText('');
        }}
        title={t('admOpsAExt.cr_modalQuickTitle')}
      >
        <div className="space-y-4">
          <div className="bg-blue-950/40 border border-blue-500/30 rounded-xl p-3 text-xs text-slate-700 dark:text-slate-300">
            <div className="flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-slate-900 dark:text-white">{t('admOpsAExt.cr_modalQuickBannerTitle')}</strong>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {t('admOpsAExt.cr_modalQuickBannerDesc')}
                </p>
              </div>
            </div>
          </div>

          <div>
            <SearchableGameSelect
              games={games}
              selectedGameSlug={quickIngestGameSlug}
              onSelectGame={(g: any) => setQuickIngestGameSlug(g ? (g.slug || g.id) : '')}
              label={t('admOpsAExt.cr_modalQuickGameLbl')}
              placeholder={t('admOpsAExt.cr_modalQuickGamePlaceholder')}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('admOpsAExt.cr_modalQuickContentLbl')} <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <textarea
              rows={5}
              value={quickIngestText}
              onChange={(e) => setQuickIngestText(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalQuickContentPlaceholder')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div className="flex justify-between items-center pt-1">
            <span className="text-xs text-slate-500">
              {t('admOpsAExt.cr_charsUnit', { count: quickIngestText.trim().length })}
            </span>
            <button
              type="button"
              onClick={handleAnalyzeQuickPost}
              disabled={isAnalyzingQuick || !quickIngestText.trim()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Zap className={`w-3.5 h-3.5 ${isAnalyzingQuick ? 'animate-spin' : ''}`} />
              <span>{isAnalyzingQuick ? t('admOpsAExt.cr_modalQuickAnalyzingBtn') : t('admOpsAExt.cr_modalQuickAnalyzeBtn')}</span>
            </button>
          </div>

          {/* Extracted Codes Preview */}
          {quickExtractedCodes.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  {t('admOpsAExt.cr_modalQuickFoundHeader', { count: quickExtractedCodes.length })}
                </span>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono font-semibold">
                  {t('admOpsAExt.cr_modalQuickReadyApprove')}
                </span>
              </div>

              <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                {quickExtractedCodes.map((item: any, idx: number) => (
                  <div
                    key={idx}
                    className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-300 text-sm bg-amber-950/40 px-2 py-0.5 rounded border border-amber-500/20">
                        {item.code}
                      </span>
                      <span className="text-slate-600 dark:text-slate-400 truncate max-w-[200px]">
                        {item.rewards}
                      </span>
                    </div>
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded font-medium">
                      {t('admOpsAExt.cr_tierBadgeParen', { tier: item.tier, score: item.score })}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleSaveQuickCodesToPending}
                  disabled={isSubmittingQuick}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-medium transition-colors cursor-pointer"
                >
                  {t('admOpsAExt.cr_modalQuickToPendingBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleApproveAllQuickCodes}
                  disabled={isSubmittingQuick}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition-all shadow-lg shadow-emerald-600/20 active:scale-95 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-200" />
                  <span>{isSubmittingQuick ? t('admOpsAExt.cr_modalQuickActivatingBtn') : t('admOpsAExt.cr_modalQuickPublishBtn')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </FormModal>

      {/* MODAL: Thêm Game Chờ Duyệt Thủ Công */}
      <FormModal
        isOpen={isAddPendingGameOpen}
        onClose={() => setIsAddPendingGameOpen(false)}
        title={t('admOpsAExt.cr_modalAddGameTitle')}
      >
        <form onSubmit={handleCreatePendingGame} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('admOpsAExt.cr_gpThName')} <span className="text-rose-600 dark:text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={newGameName}
              onChange={(e) => setNewGameName(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalAddGameNamePlaceholder')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameDevLbl')}</label>
              <input
                type="text"
                value={newGameDeveloper}
                onChange={(e) => setNewGameDeveloper(e.target.value)}
                placeholder={t('admOpsAExt.cr_modalAddGameUnknownPlaceholder')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_gpThGenre')}</label>
              <input
                type="text"
                value={newGameCategory}
                onChange={(e) => setNewGameCategory(e.target.value)}
                placeholder={t('admOpsAExt.cr_modalAddGameUnknownPlaceholder')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGamePlatformLbl')}</label>
              <input
                type="text"
                value={newGamePlatform}
                onChange={(e) => setNewGamePlatform(e.target.value)}
                placeholder={t('admOpsAExt.cr_modalAddGamePlatformPlaceholder')}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameIconLbl')}</label>
            <input
              type="text"
              value={newGameIconUrl}
              onChange={(e) => setNewGameIconUrl(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalAddGameIconPlaceholder')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameInstrLbl')}</label>
            <textarea
              rows={3}
              value={newGameInstructions}
              onChange={(e) => setNewGameInstructions(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalAddGameInstrPlaceholder')}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameCodesLbl')}</label>
            <textarea
              rows={3}
              value={newGameCodes}
              onChange={(e) => setNewGameCodes(e.target.value)}
              placeholder="CODE1&#10;CODE2&#10;CODE3"
              className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsAddPendingGameOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-sm font-medium transition-colors cursor-pointer"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingGame}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-bold shadow-lg shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
            >
              {isSubmittingGame ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t('admOpsAExt.cr_saving')}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t('admOpsAExt.cr_modalAddGameSubmitBtn')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </FormModal>

      {/* CONFIRM MODAL: Xóa Nguồn */}
      <ConfirmModal
        isOpen={Boolean(deletingSourceId)}
        onClose={() => setDeletingSourceId(null)}
        onConfirm={() => deletingSourceId && handleDeleteSource(deletingSourceId)}
        title={t('admOpsAExt.cr_confirmDelSrcTitle')}
        message={t('admOpsAExt.cr_confirmDelSrcMsg')}
        confirmText={t('admOpsAExt.cr_confirmDelSrcBtn')}
      />
    </>
  );
};
