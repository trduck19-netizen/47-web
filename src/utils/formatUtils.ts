/**
 * Utilities định dạng Tiền tệ, Ngày giờ và Số lượng chuẩn hóa theo Ngôn ngữ
 * Tuân thủ yêu cầu: Tiền tệ luôn là VND (không đổi USD), giữ múi giờ gốc GMT+7 của Việt Nam
 */

const BCP47_LOCALE_MAP: Record<string, string> = {
  vi: 'vi-VN',
  en: 'en-US',
  zh: 'zh-CN',
  lo: 'lo-LA',
  th: 'th-TH',
  ru: 'ru-RU',
};

function resolveBaseLanguage(language: string = 'vi'): string {
  const base = String(language || 'vi').trim().toLowerCase().split(/[-_]/)[0];
  return base in BCP47_LOCALE_MAP ? base : 'vi';
}

export function resolveBcp47Locale(language: string = 'vi'): string {
  return BCP47_LOCALE_MAP[resolveBaseLanguage(language)] || 'vi-VN';
}

/**
 * Định dạng tiền tệ VND theo ngôn ngữ:
 * - Tiếng Việt: "20.000đ"
 * - Các ngôn ngữ quốc tế (en, zh, lo, th, ru): "VND 20,000" (theo dấu phân cách chuẩn BCP-47)
 */
export function formatCurrency(amount: number | undefined | null, language: string = 'vi'): string {
  const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const baseLang = resolveBaseLanguage(language);
  const bcp47 = BCP47_LOCALE_MAP[baseLang] || 'vi-VN';

  if (baseLang !== 'vi') {
    const formatted = new Intl.NumberFormat(bcp47, {
      maximumFractionDigits: 0,
    }).format(val);
    return `VND ${formatted}`;
  }

  // Mặc định Tiếng Việt
  const formatted = new Intl.NumberFormat('vi-VN', {
    maximumFractionDigits: 0,
  }).format(val);
  return `${formatted}đ`;
}

/**
 * Định dạng ngày giờ:
 * Múi giờ gốc luôn là giờ Việt Nam (Asia/Ho_Chi_Minh - GMT+7) cho hạn dùng mã code và thời gian sự kiện.
 * Khi ở giao diện quốc tế (en, zh, lo, th, ru): ghi rõ "(GMT+7)"
 */
export function formatDateTime(
  dateInput: string | number | Date | null | undefined,
  language: string = 'vi',
  options?: {
    showTimezone?: boolean;
    includeTime?: boolean;
  }
): string {
  if (!dateInput) return '';

  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return String(dateInput);

  const baseLang = resolveBaseLanguage(language);
  const bcp47 = BCP47_LOCALE_MAP[baseLang] || 'vi-VN';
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

    // Mặc định Tiếng Việt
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
 * Định dạng số nguyên có dấu phân cách theo chuẩn BCP-47
 */
export function formatNumber(num: number | undefined | null, language: string = 'vi'): string {
  const val = typeof num === 'number' && !isNaN(num) ? num : 0;
  const bcp47 = resolveBcp47Locale(language);
  return new Intl.NumberFormat(bcp47).format(val);
}
