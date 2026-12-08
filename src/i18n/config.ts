export type SupportedLanguage =
  | 'vi'
  | 'en'
  | 'zh'
  | 'lo'
  | 'th'
  | 'ru'
  | 'ja'
  | 'ko'
  | 'id'
  | 'ms'
  | 'ph'
  | 'fr'
  | string;

export interface LanguageMeta {
  code: string;
  name: string;
  nativeName: string;
  flag: string;
  isRtl?: boolean;
  status: 'active' | 'beta' | 'coming_soon';
}

export const DEFAULT_LANGUAGE: string = 'vi';

export const NON_DEFAULT_ACTIVE_CODES = ['en', 'zh', 'lo', 'th', 'ru'] as const;

export const LANG_PREFIX_REGEX = /^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i;

/**
 * Danh sách ngôn ngữ hệ thống.
 * Sàn Mua Sắm (Storefront) kích hoạt 6 ngôn ngữ: vi, en, zh, lo, th, ru.
 * Admin Portal và Seller Center giữ nguyên song ngữ vi / en.
 */
export const AVAILABLE_LANGUAGES: LanguageMeta[] = [
  {
    code: 'vi',
    name: 'Vietnamese',
    nativeName: 'Tiếng Việt',
    flag: '🇻🇳',
    status: 'active',
  },
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    flag: '🇺🇸',
    status: 'active',
  },
  {
    code: 'zh',
    name: 'Chinese',
    nativeName: '中文',
    flag: '🇨🇳',
    status: 'active',
  },
  {
    code: 'lo',
    name: 'Lao',
    nativeName: 'ລາວ',
    flag: '🇱🇦',
    status: 'active',
  },
  {
    code: 'th',
    name: 'Thai',
    nativeName: 'ไทย',
    flag: '🇹🇭',
    status: 'active',
  },
  {
    code: 'ru',
    name: 'Russian',
    nativeName: 'Русский',
    flag: '🇷🇺',
    status: 'active',
  },
  // Các ngôn ngữ mở rộng đợt sau
  {
    code: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    flag: '🇯🇵',
    status: 'coming_soon',
  },
  {
    code: 'ko',
    name: 'Korean',
    nativeName: '한국어',
    flag: '🇰🇷',
    status: 'coming_soon',
  },
  {
    code: 'id',
    name: 'Indonesian',
    nativeName: 'Bahasa Indonesia',
    flag: '🇮🇩',
    status: 'coming_soon',
  },
  {
    code: 'ms',
    name: 'Malay',
    nativeName: 'Bahasa Melayu',
    flag: '🇲🇾',
    status: 'coming_soon',
  },
  {
    code: 'ph',
    name: 'Filipino',
    nativeName: 'Filipino',
    flag: '🇵🇭',
    status: 'coming_soon',
  },
  {
    code: 'fr',
    name: 'French',
    nativeName: 'Français',
    flag: '🇫🇷',
    status: 'coming_soon',
  },
];

export const ACTIVE_LANGUAGES = AVAILABLE_LANGUAGES.filter((l) => l.status === 'active');
