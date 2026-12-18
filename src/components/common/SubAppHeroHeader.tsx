import React from 'react';

export type SubAppHeroAccent = 'emerald' | 'amber' | 'teal' | 'indigo';

export interface SubAppHeroHeaderProps {
  accent?: SubAppHeroAccent;
  badgeIcon?: React.ReactNode;
  badgeText: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  footnote?: React.ReactNode;
  testId?: string;
}

const ACCENT_STYLES: Record<
  SubAppHeroAccent,
  { orb: string; badge: string; footnote: string }
> = {
  emerald: {
    orb: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    badge:
      'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
    footnote:
      'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-200',
  },
  teal: {
    orb: 'bg-teal-500/10 dark:bg-teal-500/15',
    badge:
      'bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/30',
    footnote:
      'bg-teal-50/80 dark:bg-teal-950/35 border-teal-200/80 dark:border-teal-800/50 text-teal-900 dark:text-teal-200',
  },
  amber: {
    orb: 'bg-amber-500/10 dark:bg-amber-500/15',
    badge:
      'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    footnote:
      'bg-amber-50/80 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/50 text-amber-900 dark:text-amber-200',
  },
  indigo: {
    orb: 'bg-indigo-500/10 dark:bg-indigo-500/15',
    badge:
      'bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30',
    footnote:
      'bg-indigo-50/80 dark:bg-indigo-950/35 border-indigo-200/80 dark:border-indigo-800/50 text-indigo-900 dark:text-indigo-200',
  },
};

export const SubAppHeroHeader: React.FC<SubAppHeroHeaderProps> = ({
  accent = 'emerald',
  badgeIcon,
  badgeText,
  title,
  subtitle,
  actions,
  footnote,
  testId,
}) => {
  const styles = ACCENT_STYLES[accent];
  return (
    <section
      data-testid={testId}
      className="relative overflow-hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-sm"
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -top-12 -right-12 w-56 h-56 rounded-full blur-3xl ${styles.orb}`}
      />
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div className="space-y-1.5 max-w-3xl min-w-0">
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold tracking-wide uppercase ${styles.badge}`}
          >
            {badgeIcon}
            <span>{badgeText}</span>
          </div>
          <h1 className="m-0 text-lg sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight break-words">
            {title}
          </h1>
          {subtitle && (
            <p className="m-0 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
              {subtitle}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
        )}
      </div>
      {footnote && (
        <div
          className={`relative z-10 mt-3 px-3 py-2 rounded-xl border text-[11px] sm:text-xs flex items-start gap-2 ${styles.footnote}`}
        >
          {footnote}
        </div>
      )}
    </section>
  );
};
