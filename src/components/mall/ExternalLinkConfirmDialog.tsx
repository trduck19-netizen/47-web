import React, { useEffect, useId, useRef } from 'react';
import { ArrowLeft, ExternalLink, ShieldAlert } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getExternalOutboundPath } from '../../utils/externalLinkClassifier';

export interface ExternalLinkConfirmTarget {
  productId: string;
  title: string;
  domain: string;
  platform?: string | null;
}

interface ExternalLinkConfirmDialogProps {
  target: ExternalLinkConfirmTarget | null;
  onClose: () => void;
}

export const ExternalLinkConfirmDialog: React.FC<ExternalLinkConfirmDialogProps> = ({
  target,
  onClose,
}) => {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (target) {
      if (!dlg.open) {
        try {
          dlg.showModal();
        } catch {
          dlg.setAttribute('open', '');
        }
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [target]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const handleClose = () => {
      dlg.returnValue = '';
      onClose();
    };
    dlg.addEventListener('close', handleClose);
    return () => {
      dlg.removeEventListener('close', handleClose);
    };
  }, [onClose]);

  const outboundHref = target ? getExternalOutboundPath(target.productId) : '#';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      {...({ closedby: 'any' } as any)}
      data-external-link-confirm-dialog="true"
      className="m-auto w-[min(92vw,440px)] rounded-2xl border border-amber-300 dark:border-amber-700/70 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl [overscroll-behavior:contain] backdrop:bg-black/60"
    >
      {target && (
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-700 dark:text-amber-300 mb-1">
                {t('externalLink.otherExternalLabel')}
              </span>
              <h1 id={titleId} className="text-base font-extrabold text-slate-900 dark:text-white leading-snug m-0">
                {t('externalLink.confirmDialogTitle')}
              </h1>
            </div>
          </div>

          <div
            id={descId}
            className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2 text-xs text-slate-700 dark:text-slate-200"
          >
            <p className="m-0">{t('externalLink.confirmDialogBody')}</p>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 font-mono text-[11px] break-all">
              <span className="text-slate-500 dark:text-slate-400">{t('externalLink.targetDomainLabel')}: </span>
              <strong className="text-blue-700 dark:text-blue-400">
                {target.domain ? `https://${target.domain}` : t('externalLink.otherExternalLabel')}
              </strong>
            </div>
          </div>

          <form method="dialog" className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="submit"
              value="cancel"
              autoFocus
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('externalLink.confirmCancelBtn')}</span>
            </button>
            <a
              href={outboundHref}
              target="_blank"
              rel="noopener noreferrer nofollow sponsored"
              onClick={() => {
                setTimeout(() => {
                  if (dialogRef.current?.open) dialogRef.current.close();
                }, 50);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold"
            >
              <span>{t('externalLink.confirmContinueBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </form>
        </div>
      )}
    </dialog>
  );
};
