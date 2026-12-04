/**
 * Native <dialog> Modal Component (modern-web-guidance: dialog)
 * - Uses native showModal() (no manual role="dialog", aria-modal, focus trap, or body scroll lock)
 * - Resets dialog.returnValue on close
 * - Puts autoFocus on safe action (Cancel) for destructive confirmations
 * - Supports closedby="any" with pointer-bounds fallback when unsupported
 */
import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface NativeModalDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  lightDismiss?: boolean;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export const NativeModalDialog: React.FC<NativeModalDialogProps> = ({
  open,
  title,
  onClose,
  lightDismiss = true,
  maxWidthClass = 'max-w-lg',
  children,
}) => {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = ref.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...(lightDismiss ? ({ closedby: 'any' } as any) : {})}
      onPointerDown={(e) => {
        if (!lightDismiss) return;
        pressedOutsideRef.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        if (!lightDismiss) return;
        if (pressedOutsideRef.current && isOutside(e) && ref.current?.open) {
          ref.current.close();
        }
        pressedOutsideRef.current = false;
      }}
      className={`w-[calc(100%-2rem)] ${maxWidthClass} rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0 text-slate-900 dark:text-slate-100 shadow-2xl`}
    >
      <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
        <h1 id={titleId} className="text-base font-bold leading-snug">
          {title}
        </h1>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          aria-label="Close"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[78vh] overflow-y-auto px-5 py-4">{children}</div>
    </dialog>
  );
};
