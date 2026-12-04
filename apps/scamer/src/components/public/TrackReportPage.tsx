import React, { useEffect, useState } from 'react';
import { FileSearch, Search } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';

interface TrackReportPageProps {
  initialCode?: string;
  onNavigate: (path: string) => void;
}

export const TrackReportPage: React.FC<TrackReportPageProps> = ({ initialCode = '', onNavigate }) => {
  const { t } = useLanguage();
  const [code, setCode] = useState(initialCode);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const checkCode = async (val: string) => {
    const clean = val.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/api/reports/track/${encodeURIComponent(clean)}`);
      setResult(res.report);
    } catch {
      setResult(null);
      setError(t('track.notFound'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode) checkCode(initialCode);
  }, [initialCode]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-600 text-white">
          <FileSearch className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold">{t('track.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('track.subtitle')}</p>
        </div>
      </div>

      <search className="mt-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            checkCode(code);
          }}
          className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex-1">
            <label htmlFor="track-code-input" className="visually-hidden">
              {t('track.inputLabel')}
            </label>
            <input
              id="track-code-input"
              required
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={t('track.placeholder')}
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 font-mono text-base uppercase dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-bold text-white hover:bg-blue-700"
          >
            <Search className="h-4 w-4" />
            <span>{t('track.checkBtn')}</span>
          </button>
        </form>
      </search>

      {error && (
        <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-lg font-black text-blue-600">{result.tracking_code}</span>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold dark:bg-slate-800">
              {t(`track.status${result.status}`)}
            </span>
          </div>
          <h2 className="mt-3 text-base font-bold">{result.title}</h2>
          {result.moderator_note && (
            <div className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              <strong>{t('track.moderatorNote')}:</strong> {result.moderator_note}
            </div>
          )}
          {result.status === 'APPROVED' && (
            <button
              type="button"
              onClick={() => onNavigate(`/scam/${result.slug}`)}
              className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white"
            >
              {t('common.view')} →
            </button>
          )}
        </div>
      )}
    </div>
  );
};
