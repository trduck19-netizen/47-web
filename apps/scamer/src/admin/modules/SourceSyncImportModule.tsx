import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  Play,
  Upload,
  AlertTriangle,
  Plus,
  Sparkles,
  Settings2,
  Trash2,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
  ShieldCheck,
  FileText,
  Radio,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';

function parseCsvOrTsvOrJsonRows(raw: string): any[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  }
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const headers = lines[0].split(sep).map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const obj: Record<string, any> = {};
    headers.forEach((h, i) => {
      if (cols[i] !== undefined && cols[i] !== '') obj[h] = cols[i];
    });
    if (obj.amountVnd) obj.amountVnd = Number(String(obj.amountVnd).replace(/[^\d]/g, '') || 0);
    return obj;
  });
}

const ADAPTER_OPTIONS = [
  'WP_REST_API',
  'RSS_ATOM',
  'SITEMAP_HTML',
  'HTML_LIST_DETAIL',
  'JSON_API',
  'IMPORT_ONLY',
  'BUILTIN_ADMIN_VN',
  'BUILTIN_ADMINVIETNAM',
  'BUILTIN_CHECKSCAM_COM_VN',
];

export const SourceSyncImportModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t, language } = useLanguage();
  const [sources, setSources] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingKey, setSyncingKey] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [loopState, setLoopState] = useState<{ sourceKey: string; step: number; max: number; inserted: number } | null>(null);
  const stopLoopRef = useRef(false);

  // Create / Edit Modal state
  const modalRef = useRef<HTMLDialogElement>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isBuiltinEdit, setIsBuiltinEdit] = useState(false);
  const [formBaseUrl, setFormBaseUrl] = useState('');
  const [formKey, setFormKey] = useState('');
  const [formNameVi, setFormNameVi] = useState('');
  const [formNameEn, setFormNameEn] = useState('');
  const [formAdapter, setFormAdapter] = useState('HTML_LIST_DETAIL');
  const [formListUrl, setFormListUrl] = useState('');
  const [formDetailPattern, setFormDetailPattern] = useState('');
  const [formItemsPath, setFormItemsPath] = useState('');
  const [formDefaultStatus, setFormDefaultStatus] = useState<'PENDING' | 'APPROVED'>('PENDING');
  const [formRateLimit, setFormRateLimit] = useState(2000);
  const [formMaxItems, setFormMaxItems] = useState(15);
  const [formEnabled, setFormEnabled] = useState(true);
  const [formResetCursor, setFormResetCursor] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detectNote, setDetectNote] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [savingSource, setSavingSource] = useState(false);

  // Delete Custom Source Modal state (2 modes)
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const [purgeReportsOnDelete, setPurgeReportsOnDelete] = useState(false);
  const [deletingSource, setDeletingSource] = useState(false);

  // 3-Tab Smart Paste / CSV-TSV / JSON Import state
  const [importTab, setImportTab] = useState<'SMART_PASTE' | 'CSV' | 'JSON'>('SMART_PASTE');
  const [importSource, setImportSource] = useState('CHECKSCAM_VN');
  const [importStatus, setImportStatus] = useState<'APPROVED' | 'PENDING'>('APPROVED');
  const [importText, setImportText] = useState('');
  const [smartRows, setSmartRows] = useState<any[]>([]);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [importing, setImporting] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    apiFetch('/api/admin/sources', { adminAuth: true })
      .then((res) => {
        if (res?.ok) {
          setSources(res.sources || []);
          setRuns(res.runs || []);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const el = modalRef.current;
    if (!el) return;
    if (modalOpen && !el.open) {
      el.returnValue = '';
      el.showModal();
    } else if (!modalOpen && el.open) {
      el.close();
    }
  }, [modalOpen]);

  useEffect(() => {
    const el = deleteDialogRef.current;
    if (!el) return;
    if (deleteTarget && !el.open) {
      el.returnValue = '';
      el.showModal();
    } else if (!deleteTarget && el.open) {
      el.close();
    }
  }, [deleteTarget]);

  const openCreateModal = () => {
    setIsEditing(false);
    setIsBuiltinEdit(false);
    setFormBaseUrl('');
    setFormKey('');
    setFormNameVi('');
    setFormNameEn('');
    setFormAdapter('HTML_LIST_DETAIL');
    setFormListUrl('');
    setFormDetailPattern('(scam|to-cao|canh-bao|ho-so)');
    setFormItemsPath('');
    setFormDefaultStatus('PENDING');
    setFormRateLimit(2000);
    setFormMaxItems(15);
    setFormEnabled(true);
    setFormResetCursor(false);
    setShowAdvanced(false);
    setDetectNote('');
    setPreviewResult(null);
    setModalOpen(true);
  };

  const openEditModal = (s: any) => {
    let cfg: any = {};
    try {
      cfg = JSON.parse(s.connector_config_json || '{}');
    } catch {
      cfg = {};
    }
    setIsEditing(true);
    setIsBuiltinEdit(Number(s.is_builtin) === 1);
    setFormBaseUrl(s.base_url || '');
    setFormKey(s.source_key || '');
    setFormNameVi(s.display_name || '');
    setFormNameEn(s.display_name_en || s.display_name || '');
    setFormAdapter(s.adapter_type || 'HTML_LIST_DETAIL');
    setFormListUrl(s.list_url || s.base_url || '');
    setFormDetailPattern(cfg.detailUrlPattern || '');
    setFormItemsPath(cfg.itemsPath || '');
    setFormDefaultStatus(cfg.defaultStatus === 'APPROVED' ? 'APPROVED' : 'PENDING');
    setFormRateLimit(Number(s.rate_limit_ms || 2000));
    setFormMaxItems(Number(s.max_items_per_run || 15));
    setFormEnabled(Number(s.enabled) === 1);
    setFormResetCursor(false);
    setShowAdvanced(false);
    setDetectNote('');
    setPreviewResult(null);
    setModalOpen(true);
  };

  const handleAutoDetect = async () => {
    if (!formBaseUrl.trim()) return;
    setDetecting(true);
    setDetectNote('');
    try {
      const res = await apiFetch('/api/admin/sources/detect', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ baseUrl: formBaseUrl.trim() }),
      });
      if (res.ok) {
        if (res.baseUrl) setFormBaseUrl(res.baseUrl);
        if (!isEditing && res.suggestedKey) setFormKey(res.suggestedKey);
        if (!formNameVi && res.suggestedNameVi) setFormNameVi(res.suggestedNameVi);
        if (!formNameEn && res.suggestedNameEn) setFormNameEn(res.suggestedNameEn);
        if (res.adapterType) setFormAdapter(res.adapterType);
        if (res.listUrl) setFormListUrl(res.listUrl);
        if (res.detailUrlPattern) setFormDetailPattern(res.detailUrlPattern);
        setDetectNote(res.message || 'Detected OK');
      } else {
        onToast(t('common.error'), res.message, 'error');
      }
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setDetecting(false);
    }
  };

  const handlePreviewTest = async () => {
    if (!formBaseUrl.trim()) return;
    setPreviewing(true);
    setPreviewResult(null);
    try {
      const res = await apiFetch('/api/admin/sources/preview', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({
          sourceKey: formKey || 'DRAFT_PREVIEW',
          baseUrl: formBaseUrl.trim(),
          listUrl: formListUrl.trim() || formBaseUrl.trim(),
          adapterType: formAdapter,
          config: {
            defaultStatus: formDefaultStatus,
            detailUrlPattern: formDetailPattern,
            itemsPath: formItemsPath,
          },
        }),
      });
      setPreviewResult(res);
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSource(true);
    try {
      const payload = {
        sourceKey: formKey.trim().toUpperCase(),
        displayName: formNameVi.trim() || formKey.trim(),
        displayNameEn: formNameEn.trim() || formNameVi.trim() || formKey.trim(),
        baseUrl: formBaseUrl.trim(),
        listUrl: formListUrl.trim() || formBaseUrl.trim(),
        adapterType: formAdapter,
        enabled: formEnabled,
        rateLimitMs: formRateLimit,
        maxItemsPerRun: formMaxItems,
        resetCursor: formResetCursor,
        config: {
          defaultStatus: formDefaultStatus,
          detailUrlPattern: formDetailPattern,
          itemsPath: formItemsPath,
        },
      };
      const res = await apiFetch(
        isEditing ? `/api/admin/sources/${encodeURIComponent(payload.sourceKey)}` : '/api/admin/sources',
        {
          method: isEditing ? 'PUT' : 'POST',
          adminAuth: true,
          body: JSON.stringify(payload),
        }
      );
      if (res?.ok) {
        onToast(t('common.save'), payload.sourceKey, 'success');
        setModalOpen(false);
        load();
      }
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSavingSource(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingSource(true);
    try {
      const qs = purgeReportsOnDelete ? '?purgeReports=1' : '?purgeReports=0';
      const res = await apiFetch(
        `/api/admin/sources/${encodeURIComponent(deleteTarget.source_key)}${qs}`,
        {
          method: 'DELETE',
          adminAuth: true,
        }
      );
      onToast(
        deleteTarget.source_key,
        `${res.mode} (purged=${res.purged_reports || 0})`,
        'success'
      );
      setDeleteTarget(null);
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setDeletingSource(false);
    }
  };

  const triggerSyncAction = async (
    sourceKey: string,
    mode: 'NORMAL' | 'BACKFILL' | 'GDV' | 'WARNINGS',
    dryRun = false
  ) => {
    setSyncingKey(sourceKey);
    try {
      const res = await apiFetch(`/api/admin/sources/${encodeURIComponent(sourceKey)}/sync`, {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ mode, dryRun }),
      });
      if (mode === 'GDV') {
        onToast(`${sourceKey} GDV`, `synced=${res.synced || 0}`, res.ok ? 'success' : 'info');
      } else if (mode === 'WARNINGS') {
        onToast(`${sourceKey} Drafts`, `drafted=${res.drafted || 0}`, res.ok ? 'success' : 'info');
      } else {
        onToast(
          `${sourceKey} (${res.status})`,
          `fetched=${res.fetched || 0}, +${res.inserted || 0}, dedup=${res.dedupMerged || 0}${res.unverifiedQueueCount ? `, queue=${res.unverifiedQueueCount}` : ''}`,
          res.ok ? 'success' : 'info'
        );
      }
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSyncingKey(null);
    }
  };

  const triggerAutoLoopBackfill = async (sourceKey: string) => {
    if (loopState) {
      stopLoopRef.current = true;
      return;
    }
    stopLoopRef.current = false;
    const maxBatches = 15;
    let totalInserted = 0;
    setSyncingKey(sourceKey);
    try {
      for (let step = 1; step <= maxBatches; step++) {
        if (stopLoopRef.current) break;
        setLoopState({ sourceKey, step, max: maxBatches, inserted: totalInserted });
        const res = await apiFetch(`/api/admin/sources/${encodeURIComponent(sourceKey)}/sync`, {
          method: 'POST',
          adminAuth: true,
          body: JSON.stringify({ mode: 'BACKFILL', dryRun: false, maxItems: 24 }),
        });
        totalInserted += Number(res?.inserted || 0);
        setLoopState({ sourceKey, step, max: maxBatches, inserted: totalInserted });
        if (!res?.ok || res?.status === 'WAF_BLOCKED' || res?.status === 'RATE_LIMITED') break;
        if (Number(res?.fetched || 0) === 0) break;
      }
      onToast(`${sourceKey} Auto-Loop`, `+${totalInserted}`, 'success');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setLoopState(null);
      setSyncingKey(null);
      stopLoopRef.current = false;
    }
  };

  const triggerProbe = async (sourceKey: string) => {
    setSyncingKey(sourceKey);
    try {
      const res = await apiFetch(`/api/admin/sources/${encodeURIComponent(sourceKey)}/probe`, {
        method: 'POST',
        adminAuth: true,
      });
      onToast(`${sourceKey} Probe`, `${res.probe_status} (HTTP ${res.http_status})`, res.open_public ? 'success' : 'info');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSyncingKey(null);
    }
  };

  const triggerSyncAll = async () => {
    setSyncingAll(true);
    try {
      const res = await apiFetch('/api/admin/sources/sync-all', {
        method: 'POST',
        adminAuth: true,
      });
      const totalInserted = (res.summary || []).reduce((acc: number, x: any) => acc + Number(x.inserted || 0), 0);
      onToast(t('admin.sync.syncAllBtn'), `+${totalInserted} (${(res.summary || []).length} sources)`, 'success');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSmartParse = async () => {
    if (!importText.trim()) return;
    setImporting(true);
    try {
      const res = await apiFetch('/api/admin/import/smart-parse', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ rawText: importText, sourceKey: importSource }),
      });
      setSmartRows(res.rows || []);
      onToast(t('admin.sync.smartParseBtn'), `${res.count || 0} rows`, (res.count || 0) > 0 ? 'success' : 'info');
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleImport = async (dryRun: boolean) => {
    let rows: any[] = [];
    try {
      if (importTab === 'SMART_PASTE') {
        if (smartRows.length > 0) {
          rows = smartRows;
        } else {
          const parsedRes = await apiFetch('/api/admin/import/smart-parse', {
            method: 'POST',
            adminAuth: true,
            body: JSON.stringify({ rawText: importText, sourceKey: importSource }),
          });
          rows = parsedRes.rows || [];
          setSmartRows(rows);
        }
      } else {
        rows = parseCsvOrTsvOrJsonRows(importText);
      }
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
      return;
    }
    if (rows.length === 0) {
      onToast(t('common.error'), '0 valid rows extracted', 'error');
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch('/api/admin/import', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({
          sourceKey: importSource,
          format: importTab,
          defaultStatus: importStatus,
          dryRun,
          rows,
        }),
      });
      setImportPreview(res);
      onToast(
        dryRun ? 'Dry Run OK' : 'Import OK',
        `+${res.inserted} / dedup=${res.dedupMerged} / skip=${res.skipped}`,
        'success'
      );
      if (!dryRun) {
        setImportText('');
        setSmartRows([]);
        load();
      }
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const fmtMoney = (v: number) =>
    v > 0 ? `${Number(v).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}` : '—';

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t('admin.sync.wafNotice')}</span>
      </div>

      {loopState && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-indigo-300 bg-indigo-50 px-4 py-3 text-xs font-bold text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200">
          <span>
            {t('admin.sync.loopProgress', {
              source: loopState.sourceKey,
              step: loopState.step,
              max: loopState.max,
              inserted: loopState.inserted,
            })}
          </span>
          <button
            type="button"
            onClick={() => {
              stopLoopRef.current = true;
            }}
            className="rounded-lg bg-red-600 px-3 py-1 text-white hover:bg-red-700"
          >
            {t('admin.sync.loopStopBtn')}
          </button>
        </div>
      )}

      {/* Dynamic Sources Control Table — Rule 9 Fixed Table (24 + 17 + 20 + 9 + 30 = 100%) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">{t('admin.sync.title')}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={load}
              aria-label={t('common.search')}
              className="inline-flex h-8 items-center rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={syncingAll}
              onClick={triggerSyncAll}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{t('admin.sync.syncAllBtn')}</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('admin.sync.addSourceBtn')}</span>
            </button>
          </div>
        </div>

        <div tabIndex={0} role="region" aria-label={t('admin.sync.title')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[24%] px-2.5 py-2">{t('admin.sync.colSource')}</th>
                <th scope="col" className="w-[17%] px-2.5 py-2">{t('admin.sync.colMode')}</th>
                <th scope="col" className="w-[20%] px-2.5 py-2">{t('admin.sync.colStatus')}</th>
                <th scope="col" className="w-[9%] px-2.5 py-2">{t('admin.sync.colTotal')}</th>
                <th scope="col" className="w-[30%] px-2.5 py-2">{t('admin.sync.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                    {t('common.loading')}
                  </td>
                </tr>
              ) : (
                sources.map((s) => {
                  let cfg: any = {};
                  try {
                    cfg = JSON.parse(s.connector_config_json || '{}');
                  } catch {
                    cfg = {};
                  }
                  const isImportOnly = s.adapter_type === 'IMPORT_ONLY' || s.sync_mode === 'IMPORT_ONLY';
                  const isBuiltin = Number(s.is_builtin) === 1;
                  const canBackfill = s.source_key === 'ADMIN_VN' || String(s.list_url || '').includes('{page}');
                  const canSyncGdv = s.source_key === 'ADMIN_VN' || s.source_key === 'ADMINVIETNAM_VN';
                  const canSyncWarn =
                    s.source_key === 'ADMIN_VN' ||
                    s.source_key === 'CHECKSCAM_COM_VN' ||
                    s.source_key === 'ADMINVIETNAM_VN';
                  const srcLabel = getSourceDisplayName(s.source_key, sources, language, t);

                  return (
                    <tr key={s.source_key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-2.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-bold" title={srcLabel}>{srcLabel}</span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                              isBuiltin
                                ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                : 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                            }`}
                          >
                            {isBuiltin ? t('admin.sync.builtinBadge') : t('admin.sync.customBadge')}
                          </span>
                        </div>
                        <div className="truncate text-[10px] text-slate-400" title={s.list_url || s.base_url}>
                          {s.base_url}
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <div className="truncate font-mono text-[10px] font-bold" title={s.adapter_type || s.sync_mode}>
                          {s.adapter_type || s.sync_mode}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]">
                          <span
                            className={`rounded px-1 py-0.5 font-semibold ${
                              cfg.defaultStatus === 'APPROVED'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {cfg.defaultStatus === 'APPROVED'
                              ? t('admin.sync.autoApproveBadge')
                              : t('admin.sync.queueApproveBadge')}
                          </span>
                          {s.last_cursor && (
                            <span className="font-mono text-slate-400">
                              {t('admin.sync.cursorPage')} {s.last_cursor}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-2.5 py-2.5">
                        <div className="truncate font-bold">{s.last_status}</div>
                        {s.last_error && (
                          <div className="truncate text-[10px] text-amber-600 dark:text-amber-400" title={s.last_error}>
                            {s.last_error}
                          </div>
                        )}
                      </td>

                      <td className="px-2.5 py-2.5 font-bold tabular-nums">{s.total_imported || 0}</td>

                      <td className="px-2.5 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {!isImportOnly && (
                            <>
                              <button
                                type="button"
                                disabled={syncingKey === s.source_key}
                                onClick={() => triggerSyncAction(s.source_key, 'NORMAL', true)}
                                title={t('admin.sync.dryRunBtn')}
                                className="rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-bold hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700"
                              >
                                {t('admin.sync.dryRunBtn')}
                              </button>
                              <button
                                type="button"
                                disabled={syncingKey === s.source_key}
                                onClick={() => triggerSyncAction(s.source_key, 'NORMAL', false)}
                                title={t('admin.sync.syncNowBtn')}
                                className="inline-flex items-center gap-0.5 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-blue-700 disabled:opacity-40"
                              >
                                <Play className="h-2.5 w-2.5" />
                                <span>{t('admin.sync.syncNowBtn')}</span>
                              </button>
                            </>
                          )}
                          {canBackfill && !isImportOnly && (
                            <>
                              <button
                                type="button"
                                disabled={syncingKey === s.source_key && !loopState}
                                onClick={() => triggerSyncAction(s.source_key, 'BACKFILL', false)}
                                title={t('admin.sync.backfillBtn')}
                                className="inline-flex items-center gap-0.5 rounded border border-indigo-300 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                              >
                                <Layers className="h-2.5 w-2.5" />
                                <span>{t('admin.sync.backfillBtn')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => triggerAutoLoopBackfill(s.source_key)}
                                title={t('admin.sync.loopBackfillBtn')}
                                className="inline-flex items-center gap-0.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-indigo-700"
                              >
                                <span>
                                  {loopState?.sourceKey === s.source_key
                                    ? t('admin.sync.loopStopBtn')
                                    : t('admin.sync.loopBackfillBtn')}
                                </span>
                              </button>
                            </>
                          )}
                          {canSyncGdv && (
                            <button
                              type="button"
                              disabled={syncingKey === s.source_key}
                              onClick={() => triggerSyncAction(s.source_key, 'GDV', false)}
                              title={t('admin.sync.syncGdvBtn')}
                              className="inline-flex items-center gap-0.5 rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                            >
                              <ShieldCheck className="h-2.5 w-2.5" />
                              <span>{t('admin.sync.syncGdvBtn')}</span>
                            </button>
                          )}
                          {canSyncWarn && (
                            <button
                              type="button"
                              disabled={syncingKey === s.source_key}
                              onClick={() => triggerSyncAction(s.source_key, 'WARNINGS', false)}
                              title={t('admin.sync.syncWarnBtn')}
                              className="inline-flex items-center gap-0.5 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            >
                              <FileText className="h-2.5 w-2.5" />
                              <span>{t('admin.sync.syncWarnBtn')}</span>
                            </button>
                          )}
                          {s.source_key === 'CHECKSCAM_VN' && (
                            <button
                              type="button"
                              disabled={syncingKey === s.source_key}
                              onClick={() => triggerProbe(s.source_key)}
                              title={t('admin.sync.probeBtn')}
                              className="inline-flex items-center gap-0.5 rounded border border-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 hover:bg-amber-50 dark:text-amber-300"
                            >
                              <Radio className="h-2.5 w-2.5" />
                              <span>{t('admin.sync.probeBtn')}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(s)}
                            title={t('admin.sync.editBtn')}
                            className="inline-flex items-center gap-0.5 rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-semibold hover:bg-slate-100 dark:border-slate-700"
                          >
                            <Settings2 className="h-2.5 w-2.5" />
                            <span>{t('admin.sync.editBtn')}</span>
                          </button>
                          {!isBuiltin && (
                            <button
                              type="button"
                              onClick={() => {
                                setPurgeReportsOnDelete(false);
                                setDeleteTarget(s);
                              }}
                              title={t('admin.sync.deleteBtn')}
                              className="inline-flex items-center gap-0.5 rounded border border-red-300 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3-Tab Smart Ingestion Hub (Smart Paste / CSV & Excel TSV / JSON) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold">{t('admin.sync.importTitle')}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{t('admin.sync.importSubtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-1">
            {(['SMART_PASTE', 'CSV', 'JSON'] as const).map((tabKey) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => {
                  setImportTab(tabKey);
                  setSmartRows([]);
                  setImportPreview(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  importTab === tabKey
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {tabKey === 'SMART_PASTE'
                  ? t('admin.sync.tabSmartPaste')
                  : tabKey === 'CSV'
                    ? t('admin.sync.tabCsvTsv')
                    : t('admin.sync.tabJson')}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="imp-src" className="font-semibold">{t('admin.sync.importSourceLabel')}</label>
              <select
                id="imp-src"
                value={importSource}
                onChange={(e) => setImportSource(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                {sources.map((s) => (
                  <option key={s.source_key} value={s.source_key}>
                    {getSourceDisplayName(s.source_key, sources, language, t)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="imp-st" className="font-semibold">{t('admin.sync.importStatusLabel')}</label>
              <select
                id="imp-st"
                value={importStatus}
                onChange={(e) => setImportStatus(e.target.value as 'APPROVED' | 'PENDING')}
                className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="APPROVED">APPROVED</option>
                <option value="PENDING">PENDING</option>
              </select>
            </div>
          </div>

          {importTab === 'SMART_PASTE' && (
            <p className="rounded-xl bg-blue-50/80 p-2.5 text-[11px] text-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
              {t('admin.sync.smartPasteHint')}
            </p>
          )}

          <div>
            <label htmlFor="imp-text" className="mb-1 block font-semibold">{t('admin.sync.importInputLabel')}</label>
            <textarea
              id="imp-text"
              rows={5}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={
                importTab === 'SMART_PASTE'
                  ? 'Warning scam deposit\nSTK: 190300001111 Techcombank\nPhone: 0900000001\nLoss: 1.500.000 VND\n---\nFake shop example-scam.net'
                  : importTab === 'JSON'
                    ? '[{"bankAccount":"190300001111","bankName":"TCB","phone":"0900000001","amountVnd":1500000,"title":"Sample alert"}]'
                    : 'bankAccount,bankName,phone,website,accusedName,amountVnd,title,description\n190300001111,TCB,0900000001,,Sample Subject,1500000,Sample alert,Details here'
              }
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {importTab === 'SMART_PASTE' && (
              <button
                type="button"
                disabled={importing}
                onClick={handleSmartParse}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-4 py-2 font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('admin.sync.smartParseBtn')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={importing}
              onClick={() => handleImport(true)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-bold hover:bg-slate-50 dark:border-slate-700"
            >
              {t('admin.sync.importPreviewBtn')}
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => handleImport(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{t('admin.sync.importExecuteBtn')}</span>
            </button>
          </div>

          {smartRows.length > 0 && (
            <div className="rounded-xl border border-blue-200 bg-slate-50 p-3 dark:border-blue-900 dark:bg-slate-800/70">
              <div className="mb-2 font-bold text-blue-800 dark:text-blue-300">
                {t('admin.sync.smartParsedRows')}: {smartRows.length}
              </div>
              <div className="space-y-1.5">
                {smartRows.slice(0, 6).map((r, idx) => (
                  <div key={idx} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] dark:border-slate-700 dark:bg-slate-900">
                    <div className="font-bold">{r.title}</div>
                    <div className="font-mono text-slate-600 dark:text-slate-300">
                      {[
                        r.bankAccount ? `STK:${r.bankName || ''} ${r.bankAccount}` : '',
                        r.phone ? `TEL:${r.phone}` : '',
                        r.website ? `WEB:${r.website}` : '',
                        r.zalo ? `ZALO:${r.zalo}` : '',
                        r.telegram ? `TG:${r.telegram}` : '',
                        r.amountVnd ? fmtMoney(r.amountVnd) : '',
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {importPreview && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800">
              fetched={importPreview.fetched} | +inserted={importPreview.inserted} | dedup={importPreview.dedupMerged} | skipped={importPreview.skipped}
            </div>
          )}
        </div>
      </div>

      {/* Sync Runs History */}
      {runs.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h3 className="mb-2 text-sm font-bold">{t('admin.dashboard.recentRuns')}</h3>
          <div tabIndex={0} role="region" aria-label={t('admin.dashboard.recentRuns')}>
            <table className="table-fixed w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
                <tr>
                  <th scope="col" className="w-[22%] px-3 py-2">{t('admin.dashboard.colSource')}</th>
                  <th scope="col" className="w-[16%] px-3 py-2">{t('admin.dashboard.colMode')}</th>
                  <th scope="col" className="w-[14%] px-3 py-2">{t('admin.dashboard.colStatus')}</th>
                  <th scope="col" className="w-[24%] px-3 py-2">+New / Dedup / Skip</th>
                  <th scope="col" className="w-[24%] px-3 py-2">{t('admin.dashboard.colLastRun')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {runs.slice(0, 10).map((r) => (
                  <tr key={r.id}>
                    <td className="truncate px-3 py-2 font-bold">
                      {getSourceDisplayName(r.source_key, sources, language, t)}
                    </td>
                    <td className="truncate px-3 py-2 font-mono text-[10px]">{r.trigger_type}</td>
                    <td className="truncate px-3 py-2">{r.status}</td>
                    <td className="truncate px-3 py-2 font-mono text-[10px]">
                      +{r.inserted_count} / ~{r.dedup_merged_count} / -{r.skipped_count}
                    </td>
                    <td className="truncate px-3 py-2 text-slate-500">{r.started_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2-Tier Create / Configure Crawl Source Native Dialog */}
      <dialog
        ref={modalRef}
        onClose={() => setModalOpen(false)}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
            setModalOpen(false);
          }
        }}
        className="w-[min(94vw,42rem)] rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        <form onSubmit={handleSaveSource} className="max-h-[88vh] overflow-y-auto p-5 text-xs">
          <h3 className="text-base font-extrabold">
            {isEditing ? t('admin.sync.modalEditTitle') : t('admin.sync.modalCreateTitle')}
          </h3>

          <div className="mt-4 space-y-3">
            {/* Step 1: Base URL + Auto-Detect */}
            <div>
              <label htmlFor="src-baseurl" className="mb-1 block font-semibold">
                {t('admin.sync.baseUrlLabel')}
              </label>
              <div className="flex gap-2">
                <input
                  id="src-baseurl"
                  type="url"
                  required
                  disabled={isBuiltinEdit}
                  value={formBaseUrl}
                  onChange={(e) => setFormBaseUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="h-9 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 font-mono disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800"
                />
                {!isBuiltinEdit && (
                  <button
                    type="button"
                    disabled={detecting || !formBaseUrl.trim()}
                    onClick={handleAutoDetect}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{detecting ? t('admin.sync.detecting') : t('admin.sync.detectBtn')}</span>
                  </button>
                )}
              </div>
              {detectNote && (
                <div className="mt-1.5 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] font-medium text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200">
                  {detectNote}
                </div>
              )}
            </div>

            {/* Source Key & Bilingual Names */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="src-key" className="mb-1 block font-semibold">
                  {t('admin.sync.sourceKeyLabel')}
                </label>
                <input
                  id="src-key"
                  type="text"
                  required
                  disabled={isEditing}
                  value={formKey}
                  onChange={(e) => setFormKey(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                  placeholder="TEN_NGUON_MOI"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono uppercase disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="src-name-vi" className="mb-1 block font-semibold">
                  {t('admin.sync.nameViLabel')}
                </label>
                <input
                  id="src-name-vi"
                  type="text"
                  required
                  value={formNameVi}
                  onChange={(e) => setFormNameVi(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="src-name-en" className="mb-1 block font-semibold">
                  {t('admin.sync.nameEnLabel')}
                </label>
                <input
                  id="src-name-en"
                  type="text"
                  required
                  value={formNameEn}
                  onChange={(e) => setFormNameEn(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {/* Adapter & Moderation Policy */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="src-adapter" className="mb-1 block font-semibold">
                  {t('admin.sync.adapterLabel')}
                </label>
                <select
                  id="src-adapter"
                  disabled={formKey === 'CHECKSCAM_VN'}
                  value={formAdapter}
                  onChange={(e) => setFormAdapter(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800"
                >
                  {ADAPTER_OPTIONS.filter((a) => isBuiltinEdit || !a.startsWith('BUILTIN_')).map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="src-approval" className="mb-1 block font-semibold">
                  {t('admin.sync.approvalModeLabel')}
                </label>
                <select
                  id="src-approval"
                  value={formDefaultStatus}
                  onChange={(e) => setFormDefaultStatus(e.target.value as 'PENDING' | 'APPROVED')}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="PENDING">{t('admin.sync.approvalPending')}</option>
                  <option value="APPROVED">{t('admin.sync.approvalApproved')}</option>
                </select>
              </div>
            </div>

            {/* Rate limit, Max items & Cron enabled */}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="src-rate" className="mb-1 block font-semibold">
                  {t('admin.sync.rateLimitLabel')}
                </label>
                <input
                  id="src-rate"
                  type="text"
                  inputMode="numeric"
                  value={formRateLimit}
                  onChange={(e) => setFormRateLimit(Number(e.target.value.replace(/[^\d]/g, '') || 2000))}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="src-max" className="mb-1 block font-semibold">
                  {t('admin.sync.maxItemsLabel')}
                </label>
                <input
                  id="src-max"
                  type="text"
                  inputMode="numeric"
                  value={formMaxItems}
                  onChange={(e) => setFormMaxItems(Number(e.target.value.replace(/[^\d]/g, '') || 15))}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex cursor-pointer items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={formEnabled}
                    onChange={(e) => setFormEnabled(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <span>{t('admin.sync.enabledLabel')}</span>
                </label>
              </div>
            </div>

            {/* Tier 2: Collapsible Advanced Section */}
            <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="flex w-full items-center justify-between font-bold text-slate-700 dark:text-slate-200"
              >
                <span>{t('admin.sync.advancedToggle')}</span>
                {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {showAdvanced && (
                <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div>
                    <label htmlFor="src-listurl" className="mb-1 block font-semibold">
                      {t('admin.sync.listUrlLabel')}
                    </label>
                    <input
                      id="src-listurl"
                      type="text"
                      value={formListUrl}
                      onChange={(e) => setFormListUrl(e.target.value)}
                      placeholder="https://example.com/scams?page={page}"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="src-pattern" className="mb-1 block font-semibold">
                        {t('admin.sync.detailPatternLabel')}
                      </label>
                      <input
                        id="src-pattern"
                        type="text"
                        value={formDetailPattern}
                        onChange={(e) => setFormDetailPattern(e.target.value)}
                        placeholder="(scam|to-cao|ho-so)"
                        className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label htmlFor="src-itemspath" className="mb-1 block font-semibold">
                        {t('admin.sync.itemsPathLabel')}
                      </label>
                      <input
                        id="src-itemspath"
                        type="text"
                        value={formItemsPath}
                        onChange={(e) => setFormItemsPath(e.target.value)}
                        placeholder="data.items"
                        className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                  {isEditing && (
                    <label className="flex cursor-pointer items-center gap-2 font-semibold">
                      <input
                        type="checkbox"
                        checked={formResetCursor}
                        onChange={(e) => setFormResetCursor(e.target.checked)}
                        className="h-4 w-4 rounded"
                      />
                      <span>{t('admin.sync.resetCursorLabel')}</span>
                    </label>
                  )}
                </div>
              )}
            </div>

            {/* Live 3-Item Test Preview inside Modal */}
            {formAdapter !== 'IMPORT_ONLY' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={previewing || !formBaseUrl.trim()}
                    onClick={handlePreviewTest}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>{previewing ? t('admin.sync.previewTesting') : t('admin.sync.previewTestBtn')}</span>
                  </button>
                  {previewResult && (
                    <span className="font-mono text-[11px] font-bold">
                      status={previewResult.status} ({previewResult.count || 0})
                    </span>
                  )}
                </div>

                {previewResult && (
                  <div className="mt-2.5 space-y-1.5">
                    {previewResult.message && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300">{previewResult.message}</div>
                    )}
                    {(previewResult.samples || []).length === 0 ? (
                      <div className="text-[11px] text-slate-500">{t('admin.sync.previewEmpty')}</div>
                    ) : (
                      (previewResult.samples || []).map((smp: any, idx: number) => (
                        <div key={idx} className="rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                          <div className="font-bold">{smp.title}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-red-600 dark:text-red-300">
                            {[
                              ...(smp.identifiers || []).map((i: any) => `${i.idType}:${i.value}`),
                              ...(smp.maskedHints || []).map((h: any) => `MASKED:${h.maskedDisplay}`),
                            ].join(' • ')}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-5 flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={savingSource}
              className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {t('common.save')}
            </button>
          </div>
        </form>
      </dialog>

      {/* 2-Mode Delete Custom Source Dialog */}
      <dialog
        ref={deleteDialogRef}
        onClose={() => setDeleteTarget(null)}
        className="w-[min(92vw,30rem)] rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-900 shadow-2xl backdrop:bg-slate-950/60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      >
        {deleteTarget && (
          <div>
            <h3 className="text-base font-extrabold text-red-600">
              {t('admin.sync.deleteTitle')}: {deleteTarget.source_key}
            </h3>
            <fieldset className="mt-4 space-y-2.5">
              <legend className="visually-hidden">{t('admin.sync.deleteTitle')}</legend>
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <input
                  type="radio"
                  name="del-mode"
                  checked={!purgeReportsOnDelete}
                  onChange={() => setPurgeReportsOnDelete(false)}
                  className="mt-0.5"
                />
                <span className="font-semibold">{t('admin.sync.deleteKeepOption')}</span>
              </label>
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-red-200 bg-red-50/50 p-3 dark:border-red-900/60 dark:bg-red-950/30">
                <input
                  type="radio"
                  name="del-mode"
                  checked={purgeReportsOnDelete}
                  onChange={() => setPurgeReportsOnDelete(true)}
                  className="mt-0.5"
                />
                <span className="font-semibold text-red-800 dark:text-red-200">
                  {t('admin.sync.deletePurgeOption')}
                </span>
              </label>
            </fieldset>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={deletingSource}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-red-600 px-4 py-2 font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {t('common.confirm')}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
};
