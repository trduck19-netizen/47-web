import React from 'react';
import { LucideIcon, TrendingUp, TrendingDown, Minus, Activity } from 'lucide-react';
import { useLanguage } from '../../../context/LanguageContext';

export interface StatCardProps {
  title: string;
  value: string | number;
  icon?: LucideIcon | React.ComponentType<{ className?: string }> | React.ReactNode;
  change?: {
    value: string | number;
    trend: 'up' | 'down' | 'neutral';
    label?: string;
  };
  color?: 'indigo' | 'violet' | 'emerald' | 'amber' | 'rose' | 'sky' | 'purple';
  subtext?: string;
  subtitle?: string;
  testId?: string;
  subtextTestId?: string;
  subtextTitle?: string;
  compact?: boolean;
  onClick?: () => void;
}

const colorStyles = {
  indigo: {
    bg: 'bg-indigo-500/10 dark:bg-indigo-500/15',
    text: 'text-indigo-600 dark:text-indigo-400',
    border: 'border-indigo-500/20 hover:border-indigo-500/40',
    accent: 'bg-indigo-500',
  },
  violet: {
    bg: 'bg-violet-500/10 dark:bg-violet-500/15',
    text: 'text-violet-600 dark:text-violet-400',
    border: 'border-violet-500/20 hover:border-violet-500/40',
    accent: 'bg-violet-500',
  },
  emerald: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-600 dark:text-emerald-400',
    border: 'border-emerald-500/20 hover:border-emerald-500/40',
    accent: 'bg-emerald-500',
  },
  amber: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-600 dark:text-amber-400',
    border: 'border-amber-500/20 hover:border-amber-500/40',
    accent: 'bg-amber-500',
  },
  rose: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-600 dark:text-rose-400',
    border: 'border-rose-500/20 hover:border-rose-500/40',
    accent: 'bg-rose-500',
  },
  sky: {
    bg: 'bg-sky-500/10 dark:bg-sky-500/15',
    text: 'text-sky-600 dark:text-sky-400',
    border: 'border-sky-500/20 hover:border-sky-500/40',
    accent: 'bg-sky-500',
  },
  purple: {
    bg: 'bg-purple-500/10 dark:bg-purple-500/15',
    text: 'text-purple-600 dark:text-purple-400',
    border: 'border-purple-500/20 hover:border-purple-500/40',
    accent: 'bg-purple-500',
  },
};

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  icon,
  change,
  color = 'indigo',
  subtext,
  subtitle,
  testId,
  subtextTestId,
  subtextTitle,
  compact = false,
  onClick,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const styles = colorStyles[color] || colorStyles.indigo;
  const displaySubtext = subtext || subtitle;
  const iconSizeClass = compact ? 'h-4 w-4' : 'h-4 w-4 sm:h-5 sm:w-5';

  const renderIcon = () => {
    if (!icon) {
      return <Activity className={iconSizeClass} aria-hidden="true" />;
    }
    if (React.isValidElement(icon)) {
      return icon;
    }
    if (typeof icon === 'function' || typeof icon === 'object') {
      const IconComponent = icon as React.ComponentType<{ className?: string }>;
      return <IconComponent className={iconSizeClass} />;
    }
    return <Activity className={iconSizeClass} aria-hidden="true" />;
  };

  return (
    <div
      data-testid={testId}
      onClick={onClick}
      className={`relative h-full flex flex-col justify-between overflow-hidden rounded-xl sm:rounded-2xl border bg-white transition-all duration-200 dark:bg-slate-900/90 ${
        compact ? 'p-2.5 sm:p-3.5' : 'p-3.5 sm:p-4.5'
      } ${styles.border} ${
        onClick ? 'cursor-pointer hover:shadow-lg hover:-translate-y-0.5 active:scale-[0.98]' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className={compact ? 'space-y-0.5 min-w-0 flex-1' : 'space-y-1 min-w-0 flex-1'}>
          <p className="text-[11px] font-semibold uppercase tracking-wide leading-snug text-slate-500 dark:text-slate-400 break-words">
            {title}
          </p>
          <div
            className={`${
              compact ? 'text-base sm:text-lg' : 'text-lg sm:text-xl xl:text-2xl'
            } font-bold tracking-tight tabular-nums leading-tight text-slate-900 dark:text-white break-words`}
          >
            {value}
          </div>
        </div>
        <div
          aria-hidden="true"
          className={`flex shrink-0 items-center justify-center rounded-lg sm:rounded-xl ${
            compact ? 'h-8 w-8' : 'h-9 w-9 sm:h-10 sm:w-10'
          } ${styles.bg} ${styles.text}`}
        >
          {renderIcon()}
        </div>
      </div>

      {(change || displaySubtext) && (
        <div
          className={`${
            compact ? 'mt-1.5 pt-1.5 text-[10px]' : 'mt-2.5 sm:mt-3.5 pt-2 sm:pt-2.5 text-[10px] sm:text-xs'
          } flex flex-wrap items-center justify-between gap-1 border-t border-slate-100 dark:border-slate-800`}
        >
          {change ? (
            <div className="flex items-center gap-1 sm:gap-1.5">
              <span
                className={`inline-flex items-center gap-0.5 font-medium tabular-nums ${
                  change.trend === 'up'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : change.trend === 'down'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {change.trend === 'up' && <TrendingUp className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />}
                {change.trend === 'down' && <TrendingDown className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />}
                {change.trend === 'neutral' && <Minus className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />}
                {change.value}
              </span>
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
                {change.label || (isEn ? 'vs yesterday' : 'so với hôm qua')}
              </span>
            </div>
          ) : (
            <div />
          )}

          {displaySubtext && (
            <span
              data-testid={subtextTestId}
              className="font-medium text-slate-500 dark:text-slate-400 break-words leading-snug text-right ml-auto"
              title={subtextTitle || (typeof displaySubtext === 'string' ? displaySubtext : undefined)}
            >
              {displaySubtext}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
