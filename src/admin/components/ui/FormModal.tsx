import React, { useId } from 'react';
import { X } from 'lucide-react';
import { AccessibleModalShell } from '../../../components/ui/AccessibleModalShell';
import { useLanguage } from '../../../context/LanguageContext';

export interface FormModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl';
  disableDismiss?: boolean;
}

export const FormModal: React.FC<FormModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  description,
  children,
  footer,
  maxWidth = 'lg',
  disableDismiss = false,
}) => {
  const titleId = useId();
  const { language } = useLanguage();
  const isEn = language === 'en';
  const resolvedSubtitle = subtitle || description;

  if (!isOpen) return null;

  const widthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
  }[maxWidth];

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      disableDismiss={disableDismiss}
      containerClassName="items-center justify-center p-2.5 sm:p-4 animate-in fade-in duration-150"
      panelClassName={`w-full ${widthClasses} max-h-[92dvh] sm:max-h-[90dvh] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 transition-all`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4 dark:border-slate-800 shrink-0">
        <div className="min-w-0 flex-1">
          <h1 id={titleId} className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug break-words">
            {title}
          </h1>
          {resolvedSubtitle && (
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
              {resolvedSubtitle}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={disableDismiss}
          aria-label={isEn ? 'Close dialog' : 'Đóng hộp thoại'}
          title={isEn ? 'Close dialog' : 'Đóng hộp thoại'}
          className="min-w-[36px] min-h-[36px] touch-target-44 flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 active:scale-95 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Body (Scrollable) */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-6 sm:py-5">
        {children}
      </div>

      {footer && (
        <div className="border-t border-slate-100 px-4 py-3 sm:px-6 sm:py-3.5 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/90 shrink-0">
          {footer}
        </div>
      )}
    </AccessibleModalShell>
  );
};
