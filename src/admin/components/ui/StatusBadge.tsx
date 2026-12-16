import React from 'react';
import { useLanguage } from '../../../context/LanguageContext';

export type StatusType =
  | 'ACTIVE'
  | 'INACTIVE'
  | 'HOT'
  | 'MAINTENANCE'
  | 'PENDING'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'AVAILABLE'
  | 'SOLD'
  | 'PROCESSING'
  | 'SHIPPING'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'RETURNED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'REFUND'
  | 'UNKNOWN'
  | 'DRAFT'
  | 'DEPOSIT'
  | 'ORDER_PAYMENT'
  | 'ADMIN_ADJUST'
  | 'REWARD'
  | 'SUCCESS'
  | 'FAILED'
  | 'INFO'
  | 'WARN'
  | 'WARNING'
  | 'CRITICAL'
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'MODERATOR'
  | 'MEMBER'
  | 'VIP';

interface StatusBadgeProps {
  status: StatusType | string;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  dot?: boolean;
}

const statusConfig: Record<
  string,
  { bg: string; text: string; border: string; dotColor: string; labelKey: string }
> = {
  ACTIVE: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    labelKey: 'admShellExt.status_ACTIVE',
  },
  INACTIVE: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-500',
    labelKey: 'admShellExt.status_INACTIVE',
  },
  HOT: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_HOT',
  },
  MAINTENANCE: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    labelKey: 'admShellExt.status_MAINTENANCE',
  },
  PENDING: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_PENDING',
  },
  APPROVED: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    labelKey: 'admShellExt.status_APPROVED',
  },
  REJECTED: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    labelKey: 'admShellExt.status_REJECTED',
  },
  EXPIRED: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-400',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-400',
    labelKey: 'admShellExt.status_EXPIRED',
  },
  AVAILABLE: {
    bg: 'bg-teal-500/10 dark:bg-teal-500/15',
    text: 'text-teal-700 dark:text-teal-300',
    border: 'border-teal-500/30',
    dotColor: 'bg-teal-500',
    labelKey: 'admShellExt.status_AVAILABLE',
  },
  SOLD: {
    bg: 'bg-purple-500/10 dark:bg-purple-500/15',
    text: 'text-purple-700 dark:text-purple-300',
    border: 'border-purple-500/30',
    dotColor: 'bg-purple-500',
    labelKey: 'admShellExt.status_SOLD',
  },
  PROCESSING: {
    bg: 'bg-sky-500/10 dark:bg-sky-500/15',
    text: 'text-sky-700 dark:text-sky-300',
    border: 'border-sky-500/30',
    dotColor: 'bg-sky-500',
    labelKey: 'admShellExt.status_PROCESSING',
  },
  COMPLETED: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    labelKey: 'admShellExt.status_COMPLETED',
  },
  CANCELLED: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-500',
    labelKey: 'admShellExt.status_CANCELLED',
  },
  REFUNDED: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    labelKey: 'admShellExt.status_REFUNDED',
  },
  REFUND: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_REFUND',
  },
  DEPOSIT: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    labelKey: 'admShellExt.status_DEPOSIT',
  },
  ORDER_PAYMENT: {
    bg: 'bg-indigo-500/10 dark:bg-indigo-500/15',
    text: 'text-indigo-700 dark:text-indigo-300',
    border: 'border-indigo-500/30',
    dotColor: 'bg-indigo-500',
    labelKey: 'admShellExt.status_ORDER_PAYMENT',
  },
  ADMIN_ADJUST: {
    bg: 'bg-purple-500/10 dark:bg-purple-500/15',
    text: 'text-purple-700 dark:text-purple-300',
    border: 'border-purple-500/30',
    dotColor: 'bg-purple-500',
    labelKey: 'admShellExt.status_ADMIN_ADJUST',
  },
  REWARD: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_REWARD',
  },
  SUCCESS: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    labelKey: 'admShellExt.status_SUCCESS',
  },
  FAILED: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    labelKey: 'admShellExt.status_FAILED',
  },
  UNMATCHED: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    labelKey: 'admShellExt.status_UNMATCHED',
  },
  DUPLICATE_IDEMPOTENT: {
    bg: 'bg-indigo-500/10 dark:bg-indigo-500/15',
    text: 'text-indigo-700 dark:text-indigo-300',
    border: 'border-indigo-500/30',
    dotColor: 'bg-indigo-500',
    labelKey: 'admShellExt.status_DUPLICATE_IDEMPOTENT',
  },
  IGNORED: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-500',
    labelKey: 'admShellExt.status_IGNORED',
  },
  INFO: {
    bg: 'bg-sky-500/10 dark:bg-sky-500/15',
    text: 'text-sky-700 dark:text-sky-300',
    border: 'border-sky-500/30',
    dotColor: 'bg-sky-500',
    labelKey: 'admShellExt.status_INFO',
  },
  WARN: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_WARN',
  },
  WARNING: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_WARNING',
  },
  CRITICAL: {
    bg: 'bg-rose-500/10 dark:bg-rose-500/15',
    text: 'text-rose-700 dark:text-rose-300',
    border: 'border-rose-500/30',
    dotColor: 'bg-rose-500',
    labelKey: 'admShellExt.status_CRITICAL',
  },
  SUPER_ADMIN: {
    bg: 'bg-purple-500/15 dark:bg-purple-500/20',
    text: 'text-purple-700 dark:text-purple-300',
    border: 'border-purple-500/40',
    dotColor: 'bg-purple-500',
    labelKey: 'admShellExt.status_SUPER_ADMIN',
  },
  ADMIN: {
    bg: 'bg-indigo-500/15 dark:bg-indigo-500/20',
    text: 'text-indigo-700 dark:text-indigo-300',
    border: 'border-indigo-500/40',
    dotColor: 'bg-indigo-500',
    labelKey: 'admShellExt.status_ADMIN',
  },
  MODERATOR: {
    bg: 'bg-sky-500/15 dark:bg-sky-500/20',
    text: 'text-sky-700 dark:text-sky-300',
    border: 'border-sky-500/40',
    dotColor: 'bg-sky-500',
    labelKey: 'admShellExt.status_MODERATOR',
  },
  MEMBER: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-500',
    labelKey: 'admShellExt.status_MEMBER',
  },
  VIP: {
    bg: 'bg-amber-500/15 dark:bg-amber-500/20',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/40',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_VIP',
  },
  SHIPPING: {
    bg: 'bg-sky-500/10 dark:bg-sky-500/15',
    text: 'text-sky-700 dark:text-sky-300',
    border: 'border-sky-500/30',
    dotColor: 'bg-sky-500',
    labelKey: 'admShellExt.status_SHIPPING',
  },
  DELIVERED: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/15',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    dotColor: 'bg-emerald-500',
    labelKey: 'admShellExt.status_DELIVERED',
  },
  DISPUTED: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_DISPUTED',
  },
  RETURNED: {
    bg: 'bg-orange-500/10 dark:bg-orange-500/15',
    text: 'text-orange-700 dark:text-orange-300',
    border: 'border-orange-500/30',
    dotColor: 'bg-orange-500',
    labelKey: 'admShellExt.status_RETURNED',
  },
  PENDING_REVIEW: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/15',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    dotColor: 'bg-amber-500',
    labelKey: 'admShellExt.status_PENDING_REVIEW',
  },
  UNKNOWN: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-400',
    labelKey: 'admShellExt.status_UNKNOWN',
  },
  DRAFT: {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-600 dark:text-slate-400',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-400',
    labelKey: 'admShellExt.status_DRAFT',
  },
};

const PULSE_STATUSES = new Set(['PENDING', 'PENDING_REVIEW', 'PROCESSING', 'SHIPPING', 'CRITICAL', 'UNMATCHED']);

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  label,
  size = 'md',
  dot = true,
}) => {
  const { t } = useLanguage();
  const normKey = (status || '').toUpperCase();
  const matchedConfig = statusConfig[normKey];
  const config = matchedConfig || {
    bg: 'bg-slate-500/10 dark:bg-slate-500/15',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-500/30',
    dotColor: 'bg-slate-500',
    labelKey: '',
  };

  const sizeClasses = {
    sm: 'px-2 py-0.5 text-[11px]',
    md: 'px-2.5 py-1 text-xs',
    lg: 'px-3 py-1.5 text-sm',
  };

  const displayLabel = label || (matchedConfig ? t(matchedConfig.labelKey) : status);
  const shouldPulse = PULSE_STATUSES.has(normKey);

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-semibold rounded-full border whitespace-nowrap ${config.bg} ${config.text} ${config.border} ${sizeClasses[size]}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 rounded-full ${config.dotColor} ${shouldPulse ? 'animate-pulse' : ''}`}
        />
      )}
      {displayLabel}
    </span>
  );
};
