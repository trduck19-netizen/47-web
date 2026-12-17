import React, { useState, useEffect, useMemo } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Globe,
  Search,
  Plus,
  Edit,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  FileText,
  ShieldCheck,
  Check,
  Layers,
  Sparkles,
  RefreshCw,
  Info,
} from 'lucide-react';
import { contentTranslationService, type ContentTranslationRecord } from '../../services/contentTranslationService';
import { useModalEscape } from '../../hooks/useModalEscape';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface TranslationsModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const TranslationsModule: React.FC<TranslationsModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [translations, setTranslations] = useState<ContentTranslationRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Edit / Translate Modal state
  const [editingRecord, setEditingRecord] = useState<ContentTranslationRecord | null>(null);
  const [modalContent, setModalContent] = useState('');
  const [modalReviewer, setModalReviewer] = useState('Admin QA');
  const [modalStatus, setModalStatus] = useState<string>('approved');
  const [isSaving, setIsSaving] = useState(false);

  useModalEscape(Boolean(editingRecord), () => {
    if (!isSaving) setEditingRecord(null);
  });

  const loadData = () => {
    setTranslations(contentTranslationService.getAllTranslations());
  };

  useEffect(() => {
    loadData();
    const handleUpdate = () => loadData();
    window.addEventListener('pine_content_translations_updated', handleUpdate);
    return () => window.removeEventListener('pine_content_translations_updated', handleUpdate);
  }, []);

  // Filtered translations
  const filteredList = useMemo(() => {
    return translations.filter((item) => {
      if (typeFilter !== 'all' && item.object_type !== typeFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchId = item.object_id?.toLowerCase().includes(q);
        const matchField = item.field?.toLowerCase().includes(q);
        const matchContent = item.content?.toLowerCase().includes(q);
        return matchId || matchField || matchContent;
      }
      return true;
    });
  }, [translations, searchQuery, typeFilter, statusFilter]);

  // KPIs
  const stats = useMemo(() => {
    const total = translations.length;
    const approved = translations.filter((t) => t.status === 'approved').length;
    const pending = translations.filter((t) => t.status === 'pending' || t.status === 'draft').length;
    const instructionCount = translations.filter((t) => t.object_type === 'instruction').length;
    return { total, approved, pending, instructionCount };
  }, [translations]);

  const handleOpenEdit = (item: ContentTranslationRecord) => {
    setEditingRecord(item);
    setModalContent(item.content || '');
    setModalReviewer(item.reviewer || 'Admin QA');
    setModalStatus(item.status || 'approved');
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    if (!modalContent.trim()) {
      onShowToast?.(t('admGrowthExt.trmEmptyContentWarn'), '', 'warning');
      return;
    }

    setIsSaving(true);
    try {
      await contentTranslationService.saveTranslation({
        object_type: editingRecord.object_type,
        object_id: editingRecord.object_id,
        field: editingRecord.field,
        language: 'en',
        content: modalContent.trim(),
        reviewer: modalReviewer.trim(),
        status: modalStatus,
      });

      onShowToast?.(t('admGrowthExt.trmSavedSuccess', { id: editingRecord.object_id }), '', 'success');
      setEditingRecord(null);
      loadData();
    } catch (err: any) {
      onShowToast?.(t('admGrowthExt.trmSaveErr', { error: err?.message || '' }), '', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (item: ContentTranslationRecord) => {
    if (await appConfirm(t('admGrowthExt.trmConfirmDelete', { id: item.object_id }), { tone: 'danger' })) {
      contentTranslationService.deleteTranslation(item.object_type, item.object_id, item.field, item.language);
      onShowToast?.(t('admGrowthExt.trmDeletedInfo'), '', 'info');
      loadData();
    }
  };

  const getTypeBadge = (type: string) => {
    switch (type) {
      case 'industry':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">{t('admGrowthExt.trmTypeIndustry')}</span>;
      case 'product':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border border-cyan-500/20">{t('admGrowthExt.trmTypeProduct')}</span>;
      case 'instruction':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20">{t('admGrowthExt.trmTypeInstruction')}</span>;
      case 'category':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">{t('admGrowthExt.trmTypeCategory')}</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">{type}</span>;
    }
  };

  return (
    <div className="space-y-4">
      {/* KPI Cards Header */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">{t('admGrowthExt.trmKpiTotal')}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
            <Globe className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{t('admGrowthExt.trmKpiApproved')}</div>
            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.approved}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider">{t('admGrowthExt.trmKpiPending')}</div>
            <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5">{stats.pending}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <AlertCircle className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 uppercase tracking-wider">{t('admGrowthExt.trmKpiInstructions')}</div>
            <div className="text-xl font-black text-purple-600 dark:text-purple-400 mt-0.5">{stats.instructionCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter and Actions Bar */}
      <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admGrowthExt.trmSearchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500"
          >
            <option value="all">{t('admGrowthExt.trmFilterAllTypes')}</option>
            <option value="industry">{t('admGrowthExt.trmFilterIndustry')}</option>
            <option value="product">{t('admGrowthExt.trmFilterProduct')}</option>
            <option value="instruction">{t('admGrowthExt.trmFilterInstruction')}</option>
            <option value="category">{t('admGrowthExt.trmFilterCategory')}</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500"
          >
            <option value="all">{t('admGrowthExt.trmFilterAllStatuses')}</option>
            <option value="approved">{t('admGrowthExt.trmFilterApproved')}</option>
            <option value="pending">{t('admGrowthExt.trmFilterPending')}</option>
            <option value="draft">{t('admGrowthExt.trmFilterDraft')}</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-600 dark:text-slate-400 italic">
            {t('admGrowthExt.trmArchitectureHint')}
          </span>
        </div>
      </div>

      {/* Main Table - 100% SINGLE-SCREEN FIRST (Rule 9 Compliant) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <table className="table-fixed w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-neutral-950/70 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              <th className="w-[22%] px-3 py-3">{t('admGrowthExt.trmColObject')}</th>
              <th className="w-[28%] px-3 py-3">{t('admGrowthExt.trmColTranslation')}</th>
              <th className="w-[28%] px-3 py-3">{t('admGrowthExt.trmColReviewer')}</th>
              <th className="w-[10%] px-3 py-3">{t('admGrowthExt.trmColStatus')}</th>
              <th className="w-[12%] px-3 py-3 text-right">{t('admGrowthExt.trmColActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800/60 text-xs">
            {filteredList.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500">
                  {t('admGrowthExt.trmEmptyTable')}
                </td>
              </tr>
            ) : (
              filteredList.map((item, idx) => (
                <tr key={`${item.object_type}_${item.object_id}_${item.field}_${idx}`} className="hover:bg-neutral-800/30 transition-colors">
                  {/* Column 1: Đối Tượng & Trường (22%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5 mb-1">
                      {getTypeBadge(item.object_type)}
                    </div>
                    <div className="font-bold text-slate-900 dark:text-white truncate font-mono text-[11px]" title={item.object_id}>
                      {item.object_id}
                    </div>
                    <div className="text-[10px] text-amber-600 dark:text-amber-400 font-mono truncate" title={t('admGrowthExt.trmFieldLabel', { field: item.field })}>
                      {t('admGrowthExt.trmFieldLabel', { field: item.field })}
                    </div>
                  </td>

                  {/* Column 2: Bản Dịch Tiếng Anh (28%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="text-slate-900 dark:text-white text-xs truncate max-w-[280px]" title={item.content}>
                      {item.content}
                    </div>
                    <div className="text-[10px] text-neutral-500 font-mono mt-0.5">
                      {t('admGrowthExt.trmLangLabel')} <span className="uppercase text-cyan-700 dark:text-cyan-400 font-bold">{item.language}</span>
                    </div>
                  </td>

                  {/* Column 3: Người Duyệt & Thời Gian (28%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="text-xs text-slate-700 dark:text-slate-300 truncate" title={item.reviewer || t('admGrowthExt.trmNotReviewed')}>
                      👤 {item.reviewer || t('admGrowthExt.trmSystemReviewer')}
                    </div>
                    <div className="text-[10px] text-neutral-500 truncate" title={item.updated_at}>
                      🕒 {new Date(item.updated_at).toLocaleDateString(localeTag)}
                    </div>
                  </td>

                  {/* Column 4: Trạng Thái (10%) */}
                  <td className="px-3 py-2.5 align-middle">
                    {item.status === 'approved' ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                        {t('admGrowthExt.trmStatusApproved')}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                        {t('admGrowthExt.trmStatusPending')}
                      </span>
                    )}
                  </td>

                  {/* Column 5: Thao Tác (12%) */}
                  <td className="px-3 py-2.5 align-middle text-right">
                    <div className="inline-flex items-center gap-1.5 justify-end">
                      <button
                        onClick={() => handleOpenEdit(item)}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 hover:text-white transition-colors"
                        title={t('admGrowthExt.trmEditBtnTitle')}
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(item)}
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 transition-colors"
                        title={t('admGrowthExt.trmDeleteBtnTitle')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit / Review Translation Modal */}
      {editingRecord && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl relative">
            <button
              onClick={() => setEditingRecord(null)}
              className="absolute top-4 right-4 text-slate-600 dark:text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <Globe className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>{t('admGrowthExt.trmModalTitle')}</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 font-mono">
              {t('admGrowthExt.trmModalSubtitle', { type: editingRecord.object_type, id: editingRecord.object_id, field: editingRecord.field })}
            </p>

            {editingRecord.object_type === 'instruction' && (
              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-700 dark:text-purple-300 text-xs mb-3 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
                <span>
                  <strong>{t('admGrowthExt.trmInstructionWarnTitle')}</strong> {t('admGrowthExt.trmInstructionWarnDesc')}
                </span>
              </div>
            )}

            <form onSubmit={handleSaveModal} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('admGrowthExt.trmContentLabel')} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={4}
                  required
                  value={modalContent}
                  onChange={(e) => setModalContent(e.target.value)}
                  placeholder={t('admGrowthExt.trmContentPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.trmReviewerLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={modalReviewer}
                    onChange={(e) => setModalReviewer(e.target.value)}
                    placeholder={t('admGrowthExt.trmReviewerPlaceholder')}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.trmApprovalStatusLabel')}
                  </label>
                  <select
                    value={modalStatus}
                    onChange={(e) => setModalStatus(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  >
                    <option value="approved">{t('admGrowthExt.trmOptApproved')}</option>
                    <option value="pending">{t('admGrowthExt.trmOptPending')}</option>
                    <option value="draft">{t('admGrowthExt.trmOptDraft')}</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-neutral-800/80">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 text-xs font-semibold"
                >
                  {t('admGrowthExt.trmCloseBtn')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSaving ? t('admGrowthExt.trmSavingBtn') : t('admGrowthExt.trmSaveApproveBtn')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
