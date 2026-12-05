import React, { useId } from 'react';
import { AlertTriangle, Info, CheckCircle2, X } from 'lucide-react';
import { AccessibleModalShell } from '../../../components/ui/AccessibleModalShell';
import { useLanguage } from '../../../context/LanguageContext';

export interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'primary' | 'success';
  isLoading?: boolean;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText,
  cancelText,
  variant = 'danger',
  isLoading = false,
}) => {
  const titleId = useId();
  const { language } = useLanguage();
  const isEn = language === 'en';

  if (!isOpen) return null;

  const resolvedConfirmText = confirmText || (isEn ? 'Confirm' : 'Xác nhận');
  const resolvedCancelText = cancelText || (isEn ? 'Cancel' : 'Hủy bỏ');

  const variantStyles = {
    danger: {
      icon: <AlertTriangle className="h-6 w-6 text-rose-600 dark:text-rose-400" aria-hidden="true" />,
      iconBg: 'bg-rose-100 dark:bg-rose-950/50',
      btn: 'bg-rose-600 hover:bg-rose-700 text-white',
    },
    warning: {
      icon: <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />,
      iconBg: 'bg-amber-100 dark:bg-amber-950/50',
      btn: 'bg-amber-600 hover:bg-amber-700 text-white',
    },
    primary: {
      icon: <Info className="h-6 w-6 text-violet-600 dark:text-violet-400" aria-hidden="true" />,
      iconBg: 'bg-violet-100 dark:bg-violet-950/50',
      btn: 'bg-violet-600 hover:bg-violet-700 text-white',
    },
    success: {
      icon: <CheckCircle2 className="h-6 w-6 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />,
      iconBg: 'bg-emerald-100 dark:bg-emerald-950/50',
      btn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    },
  }[variant];

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      disableDismiss={isLoading}
      backdropTone="subtle"
      containerClassName="items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
      panelClassName="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in zoom-in-95 duration-150"
    >
      <button
        type="button"
        onClick={onClose}
        disabled={isLoading}
        aria-label={isEn ? 'Close confirmation dialog' : 'Đóng hộp xác nhận'}
        title={isEn ? 'Close' : 'Đóng'}
        className="absolute right-3 top-3 min-w-[36px] min-h-[36px] touch-target-44 flex items-center justify-center rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer transition-colors disabled:opacity-40"
      >
        <X className="h-5 w-5" aria-hidden="true" />
      </button>

      <div className="flex items-start gap-3 sm:gap-4">
        <div className={`flex h-10 w-10 sm:h-12 sm:w-12 flex-shrink-0 items-center justify-center rounded-xl sm:rounded-2xl ${variantStyles.iconBg}`}>
          {variantStyles.icon}
        </div>

        <div className="flex-1 pr-7">
          <h1 id={titleId} className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
            {title}
          </h1>
          <div className="mt-1.5 sm:mt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {message}
          </div>
        </div>
      </div>

      <div className="mt-5 sm:mt-6 flex items-center justify-end gap-2.5 sm:gap-3">
        <button
          type="button"
          autoFocus={variant === 'danger' || variant === 'warning'}
          onClick={onClose}
          disabled={isLoading}
          className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 active:scale-95 cursor-pointer"
        >
          {resolvedCancelText}
        </button>
        <button
          type="button"
          autoFocus={variant === 'primary' || variant === 'success'}
          onClick={onConfirm}
          disabled={isLoading}
          className={`min-h-[40px] inline-flex items-center justify-center rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold shadow-sm transition-all disabled:opacity-50 active:scale-95 cursor-pointer ${variantStyles.btn}`}
        >
          {isLoading ? (
            <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent mr-2" aria-hidden="true" />
          ) : null}
          {resolvedConfirmText}
        </button>
      </div>
    </AccessibleModalShell>
  );
};
