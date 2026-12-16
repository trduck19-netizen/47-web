import type { OrdersSyncMeta } from '../types/adminTypes';
import { translateForLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

export interface FormattedOrdersSyncStatus {
  tone: 'ok' | 'info' | 'warning';
  label: string;
  diagnosticCode: string;
}

/**
 * Translates raw internal D1 sync machine states (`COMPLETE_EMPTY`, `COMPLETE_ALL`,
 * `WINDOW_TRUNCATED`, `PARTIAL_ERROR`, `TOTAL_ERROR`) into clean human-readable 6-language
 * operational status copy for the Admin Orders screen. Raw state codes remain available
 * only in `diagnosticCode` (for tooltip/title inspection), never rendered raw in primary UI.
 */
export function formatOrdersSyncStatus(
  meta: OrdersSyncMeta,
  language: 'vi' | 'en' | string,
  opts?: {
    serverPageMode?: boolean;
    serverTotal?: number;
    serverPageError?: string | null;
  }
): FormattedOrdersSyncStatus {
  const localeTag = getStorefrontLocaleTag(language);
  const state = meta?.state || 'IDLE';
  const limit = Number(meta?.windowLimitPerSource || 500);

  if (opts?.serverPageError || state === 'PARTIAL_ERROR' || state === 'TOTAL_ERROR') {
    const detail = opts?.serverPageError || (Array.isArray(meta?.errors) && meta.errors.length > 0 ? meta.errors.join('; ') : '');
    return {
      tone: 'warning',
      label: detail
        ? translateForLanguage(language, 'admCommExt.syncInterruptedDetail', { detail })
        : translateForLanguage(language, 'admCommExt.syncInterrupted'),
      diagnosticCode: state,
    };
  }

  if (opts?.serverPageMode) {
    const total = Number(opts.serverTotal || 0);
    return {
      tone: 'ok',
      label: translateForLanguage(language, 'admCommExt.syncArchiveQuery', {
        total: total.toLocaleString(localeTag),
      }),
      diagnosticCode: 'SERVER_PAGINATED',
    };
  }

  if (state === 'WINDOW_TRUNCATED') {
    return {
      tone: 'info',
      label: translateForLanguage(language, 'admCommExt.syncWindowLimit', { limit }),
      diagnosticCode: state,
    };
  }

  if (state === 'COMPLETE_EMPTY') {
    return {
      tone: 'ok',
      label: translateForLanguage(language, 'admCommExt.syncCompleteEmpty'),
      diagnosticCode: state,
    };
  }

  if (state === 'COMPLETE_ALL') {
    const totalCount = Number(meta?.platformCount || 0) + Number(meta?.sellerCount || 0);
    return {
      tone: 'ok',
      label: translateForLanguage(language, 'admCommExt.syncCompleteAll', {
        count: totalCount.toLocaleString(localeTag),
      }),
      diagnosticCode: state,
    };
  }

  return {
    tone: 'ok',
    label: translateForLanguage(language, 'admCommExt.syncOrdersReady'),
    diagnosticCode: state,
  };
}
