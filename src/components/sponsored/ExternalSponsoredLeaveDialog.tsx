import React, { useEffect, useId, useRef } from 'react';
import { ExternalLink, ShieldAlert, ArrowLeft } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';

export interface ExternalSponsoredTarget {
  campaignId: string;
  title: string;
  domain: string;
  url: string;
}

interface ExternalSponsoredLeaveDialogProps {
  target: ExternalSponsoredTarget | null;
  onClose: () => void;
}

/**
 * Native <dialog> External Partner Leave Confirmation Modal.
 * Follows modern-web-guidance `dialog` rules:
 * - Native <dialog> opened via showModal() (relies on native top-layer semantics, Esc & focus)
 * - Level-1 heading <h1> referenced by aria-labelledby
 * - autoFocus on safe action (Return to Mall)
 * - closedby="any" + Safari bounding-rect pointerdown/pointerup fallback
 * - Resets dialog.returnValue = '' in close listener
 * - Outbound link uses rel="noopener noreferrer nofollow sponsored"
 */
export const ExternalSponsoredLeaveDialog: React.FC<ExternalSponsoredLeaveDialogProps> = ({
  target,
  onClose,
}) => {
  const { t } = useLanguage();
  const { brand } = useBrand();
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

    // Safari fallback for closedby="any" light dismiss (modern-web-guidance `dialog`)
    let cleanupLightDismiss: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e) && dlg.open) {
          dlg.close('dismiss');
        }
        pressedOutside = false;
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupLightDismiss = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', handleClose);
      cleanupLightDismiss?.();
    };
  }, [onClose]);

  const safeHref =
    target && /^https:\/\//i.test(target.url) ? target.url : '#';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      {...({ closedby: 'any' } as any)}
      data-sponsored-leave-dialog="true"
      className="m-auto w-[min(92vw,480px)] rounded-2xl border border-amber-300 dark:border-amber-700/70 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl"
    >
      {target && (
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-700 dark:text-amber-300 mb-1">
                {t('sponsored.badges.externalSite')}
              </span>
              <h1
                id={titleId}
                className="text-base font-extrabold text-slate-900 dark:text-white leading-snug m-0"
              >
                {t('sponsored.leaveDialog.title', { brand: brand.brandName })}
              </h1>
            </div>
          </div>

          <div
            id={descId}
            className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2 text-xs text-slate-700 dark:text-slate-200 leading-relaxed"
          >
            <p className="m-0">
              {t('sponsored.leaveDialog.warningBody', { brand: brand.brandName })}
            </p>
            <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 font-mono text-[11px] break-all">
              <span className="text-slate-500 dark:text-slate-400">
                {t('sponsored.leaveDialog.targetDomainLabel')}:{' '}
              </span>
              <strong className="text-blue-700 dark:text-blue-400">
                https://{target.domain}
              </strong>
            </div>
          </div>

          <form
            method="dialog"
            className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1"
          >
            <button
              type="submit"
              value="cancel"
              autoFocus
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('sponsored.leaveDialog.returnBtn')}</span>
            </button>
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer nofollow sponsored"
              onClick={() => {
                dialogRef.current?.close('proceed');
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold shadow-sm transition no-underline"
            >
              <span>{t('sponsored.leaveDialog.proceedBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </form>
        </div>
      )}
    </dialog>
  );
};
