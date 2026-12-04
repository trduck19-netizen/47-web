import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Play, Upload, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';

function parseCsvOrJsonRows(raw: string): any[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  }
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const obj: Record<string, any> = {};
    headers.forEach((h, i) => {
      if (cols[i] !== undefined && cols[i] !== '') obj[h] = cols[i];
    });
    if (obj.amountVnd) obj.amountVnd = Number(String(obj.amountVnd).replace(/[^\d]/g, '') || 0);
    return obj;
  });
}

export const SourceSyncImportModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t } = useLanguage();
  const [sources, setSources] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncingKey, setSyncingKey] = useState<string | null>(null);

  const [importSource, setImportSource] = useState('CHECKSCAM_VN');
  const [importText, setImportText] = useState('');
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

  const triggerSync = async (sourceKey: string, dryRun: boolean) => {
    setSyncingKey(sourceKey);
    try {
      const res = await apiFetch(`/api/admin/sources/${encodeURIComponent(sourceKey)}/sync`, {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ dryRun }),
      });
      onToast(
        `${sourceKey} (${res.status})`,
        `fetched=${res.fetched || 0}, +${res.inserted || 0}, dedup=${res.dedupMerged || 0}${res.message ? ` — ${res.message}` : ''}`,
        res.ok ? 'success' : 'info'
      );
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSyncingKey(null);
    }
  };

  const handleImport = async (dryRun: boolean) => {
    let rows: any[];
    try {
      rows = parseCsvOrJsonRows(importText);
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
      return;
    }
    if (rows.length === 0) {
      onToast(t('common.error'), 'No valid rows found', 'error');
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch('/api/admin/import', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({
          sourceKey: importSource,
          format: importText.trim().startsWith('[') ? 'JSON' : 'CSV',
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
        load();
      }
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t('admin.sync.wafNotice')}</span>
      </div>

      {/* 4 Sources Control Table — Rule 9 Fixed Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-bold">{t('admin.sync.title')}</h2>
          <button type="button" onClick={load} className="inline-flex h-8 items-center rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label={t('admin.sync.title')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[24%] px-3 py-2">{t('admin.sync.colSource')}</th>
                <th scope="col" className="w-[16%] px-3 py-2">{t('admin.sync.colMode')}</th>
                <th scope="col" className="w-[22%] px-3 py-2">{t('admin.sync.colStatus')}</th>
                <th scope="col" className="w-[12%] px-3 py-2">{t('admin.sync.colTotal')}</th>
                <th scope="col" className="w-[26%] px-3 py-2">{t('admin.sync.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-400">{t('common.loading')}</td></tr>
              ) : (
                sources.map((s) => (
                  <tr key={s.source_key}>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-bold" title={t(`sources.${s.source_key}`)}>{t(`sources.${s.source_key}`)}</div>
                      <div className="truncate text-[10px] text-slate-400" title={s.base_url}>{s.base_url}</div>
                    </td>
                    <td className="truncate px-3 py-2.5 font-mono text-[11px]">{s.sync_mode}</td>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-bold">{s.last_status}</div>
                      {s.last_error && (
                        <div className="truncate text-[10px] text-amber-600" title={s.last_error}>{s.last_error}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-bold tabular-nums">{s.total_imported || 0}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          disabled={syncingKey === s.source_key || s.sync_mode === 'IMPORT_ONLY'}
                          onClick={() => triggerSync(s.source_key, true)}
                          className="rounded-md border border-slate-300 px-2 py-1 text-[10px] font-bold hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700"
                        >
                          {t('admin.sync.dryRunBtn')}
                        </button>
                        <button
                          type="button"
                          disabled={syncingKey === s.source_key || s.sync_mode === 'IMPORT_ONLY'}
                          onClick={() => triggerSync(s.source_key, false)}
                          className="inline-flex items-center gap-0.5 rounded-md bg-blue-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-blue-700 disabled:opacity-40"
                        >
                          <Play className="h-3 w-3" />
                          <span>{t('admin.sync.syncNowBtn')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Batch CSV / JSON Importer */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-bold">{t('admin.sync.importTitle')}</h3>
        <p className="mt-1 text-xs text-slate-500">{t('admin.sync.importSubtitle')}</p>

        <div className="mt-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="imp-src" className="font-semibold">{t('admin.sync.importSourceLabel')}</label>
            <select
              id="imp-src"
              value={importSource}
              onChange={(e) => setImportSource(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            >
              {['CHECKSCAM_VN', 'CHECKSCAM_COM_VN', 'ADMIN_VN', 'ADMINVIETNAM_VN', 'OFFICIAL_IMPORT', 'SCAMER_COMMUNITY'].map(
                (s) => (
                  <option key={s} value={s}>{t(`sources.${s}`)}</option>
                )
              )}
            </select>
          </div>

          <div>
            <label htmlFor="imp-text" className="mb-1 block font-semibold">{t('admin.sync.importInputLabel')}</label>
            <textarea
              id="imp-text"
              rows={5}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'bankAccount,bankName,phone,website,accusedName,amountVnd,title,description\n190300001111,TCB,0900000001,,Sample Subject,1500000,Sample alert,Details here'}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div className="flex flex-wrap gap-2">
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
                  <td className="truncate px-3 py-2 font-bold">{r.source_key}</td>
                  <td className="truncate px-3 py-2 font-mono text-[10px]">{r.trigger_type}</td>
                  <td className="truncate px-3 py-2">{r.status}</td>
                  <td className="truncate px-3 py-2 font-mono text-[10px]">+{r.inserted_count} / ~{r.dedup_merged_count} / -{r.skipped_count}</td>
                  <td className="truncate px-3 py-2 text-slate-500">{r.started_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
