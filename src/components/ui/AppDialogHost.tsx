import React, { useEffect, useId, useState } from 'react';
import { AlertTriangle, Info, PencilLine, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  type AppDialogRequest,
  resolveActiveAppDialog,
  subscribeAppDialog,
} from '../../utils/appDialog';
import { AccessibleModalShell } from './AccessibleModalShell';

export const AppDialogHost: React.FC = () => {
  const { t } = useLanguage();
  const [request, setRequest] = useState<AppDialogRequest | null>(null);
  const [inputValue, setInputValue] = useState<string>('');
  const headingId = useId();

  useEffect(() => {
    return subscribeAppDialog((next) => {
      setRequest(next);
      setInputValue(next?.kind === 'prompt' ? next.defaultValue ?? '' : '');
    });
  }, []);

  if (!request) return null;

  const isPrompt = request.kind === 'prompt';
  const isConfirm = request.kind === 'confirm';
  const isAlert = request.kind === 'alert';

  const handleDismiss = () => {
    if (isConfirm) {
      resolveActiveAppDialog(request.id, false);
    } else if (isPrompt) {
      resolveActiveAppDialog(request.id, null);
    } else {
      resolveActiveAppDialog(request.id, undefined);
    }
  };

  const handleAccept = () => {
    if (isConfirm) {
      resolveActiveAppDialog(request.id, true);
    } else if (isPrompt) {
      resolveActiveAppDialog(request.id, inputValue);
    } else {
      resolveActiveAppDialog(request.id, undefined);
    }
  };

  const titleText =
    request.title ||
    (isAlert ? t('common.close') : t('common.confirm'));
  const confirmButtonText =
    request.confirmLabel ||
    (isAlert ? t('common.close') : t('common.confirm'));
  const cancelButtonText = request.cancelLabel || t('common.cancel');

  const isDanger = request.tone === 'danger';
  const iconBoxClass = isAlert
    ? 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400'
    : isPrompt
      ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
      : isDanger
        ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400'
        : 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400';

  const primaryButtonClass = isDanger
    ? 'bg-rose-600 hover:bg-rose-700 text-white focus:ring-rose-500/40'
    : 'bg-indigo-600 hover:bg-indigo-700 text-white focus:ring-indigo-500/40';

  return (
    <AccessibleModalShell
      isOpen={Boolean(request)}
      onClose={handleDismiss}
      labelledBy={headingId}
      backdropTone="dark"
      panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
      initialFocusSelectors={
        isPrompt
          ? ['[data-app-dialog-input="true"]']
          : ['[data-app-dialog-confirm="true"]']
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAccept();
        }}
        className="flex flex-col"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconBoxClass}`}>
              {isAlert ? (
                <Info className="w-5 h-5" />
              ) : isPrompt ? (
                <PencilLine className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <h3
              id={headingId}
              className="text-base font-bold text-slate-900 dark:text-white truncate"
            >
              {titleText}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t('common.close')}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line break-words max-h-[55vh] overflow-y-auto">
            {request.message}
          </p>

          {isPrompt && (
            <input
              type="text"
              data-app-dialog-input="true"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={request.placeholder || ''}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-100 dark:border-slate-800">
          {!isAlert && (
            <button
              type="button"
              onClick={handleDismiss}
              className="px-4 py-2 rounded-xl text-sm font-semibold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              {cancelButtonText}
            </button>
          )}
          <button
            type="submit"
            data-app-dialog-confirm="true"
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors focus:outline-none focus:ring-2 ${primaryButtonClass}`}
          >
            {confirmButtonText}
          </button>
        </div>
      </form>
    </AccessibleModalShell>
  );
};

export default AppDialogHost;
