/**
 * Locale-aware Currency, Date/Time, and Number formatting utilities.
 * Always keeps VND as the base currency (no USD conversion) and preserves Vietnam GMT+7 timezone.
 */

const BCP47_LOCALE_MAP: Record<string, string> = {
  vi: 'vi-VN',
  en: 'en-US',
  zh: 'zh-CN',
  lo: 'lo-LA',
  th: 'th-TH',
  ru: 'ru-RU',
};

function resolveBaseLanguage(language: string = 'en'): string {
  const base = String(language || 'en').trim().toLowerCase().split(/[-_]/)[0];
  return base in BCP47_LOCALE_MAP ? base : 'en';
}

export function resolveBcp47Locale(language: string = 'en'): string {
  return BCP47_LOCALE_MAP[resolveBaseLanguage(language)] || 'en-US';
}

/**
 * Formats VND currency amounts per locale:
 * - Vietnamese (vi): "20.000\u0111"
 * - International locales (en, zh, lo, th, ru): "VND 20,000" (using BCP-47 grouping)
 */
export function formatCurrency(amount: number | undefined | null, language: string = 'en'): string {
  const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const baseLang = resolveBaseLanguage(language);
  const bcp47 = BCP47_LOCALE_MAP[baseLang] || 'en-US';

  if (baseLang !== 'vi') {
    const formatted = new Intl.NumberFormat(bcp47, {
      maximumFractionDigits: 0,
    }).format(val);
    return `VND ${formatted}`;
  }

  // Vietnamese format
  const formatted = new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: 0,
  }).format(val);
  return `${formatted}\u0111`;
}

/**
 * Formats date and time strings:
 * Base timezone is always Vietnam time (Asia/Ho_Chi_Minh - GMT+7) for code expiry and event schedules.
 * International locales (en, zh, lo, th, ru) explicitly append "(GMT+7)".
 */
export function formatDateTime(
  dateInput: string | number | Date | null | undefined,
  language: string = 'en',
  options?: {
    showTimezone?: boolean;
    includeTime?: boolean;
  }
): string {
  if (!dateInput) return '';

  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return String(dateInput);

  const baseLang = resolveBaseLanguage(language);
  const bcp47 = BCP47_LOCALE_MAP[baseLang] || 'en-US';
  const showTz = options?.showTimezone ?? true;
  const includeTime = options?.includeTime ?? true;

  try {
    if (baseLang !== 'vi') {
      const datePart = new Intl.DateTimeFormat(bcp47, {
        timeZone: 'Asia/Ho_Chi_Minh',
        month: 'short',
        day: '2-digit',
        year: 'numeric',
      }).format(date);

      if (!includeTime) {
        return showTz ? `${datePart} (GMT+7)` : datePart;
      }

      const timePart = new Intl.DateTimeFormat(bcp47, {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        hour12: baseLang === 'en',
      }).format(date);

      return showTz ? `${datePart}, ${timePart} (GMT+7)` : `${datePart}, ${timePart}`;
    }

    // Vietnamese format
    const datePart = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(date);

    if (!includeTime) {
      return datePart;
    }

    const timePart = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);

    return `${timePart} ${datePart}`;
  } catch {
    return date.toLocaleDateString();
  }
}

/**
 * Formats integer numbers with locale-specific BCP-47 grouping separators
 */
export function formatNumber(num: number | undefined | null, language: string = 'en'): string {
  const val = typeof num === 'number' && !isNaN(num) ? num : 0;
  const bcp47 = resolveBcp47Locale(language);
  return new Intl.NumberFormat(bcp47).format(val);
}
