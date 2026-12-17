export type SupportedLanguage =
  | 'en'
  | 'zh'
  | 'th'
  | 'vi'
  | 'lo'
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

export const DEFAULT_LANGUAGE: string = 'en';

export const NON_DEFAULT_ACTIVE_CODES = ['zh', 'th', 'vi', 'lo', 'ru'] as const;

export const LANG_PREFIX_REGEX = /^\/(en|zh|th|vi|lo|ru)(?=\/|$)/i;

/**
 * Platform language registry.
 * All surfaces (Storefront, Public Storefront, Seller Center, Admin Portal) support 6 unified languages: en, zh, th, vi, lo, ru.
 */
export const AVAILABLE_LANGUAGES: LanguageMeta[] = [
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
    code: 'th',
    name: 'Thai',
    nativeName: 'ไทย',
    flag: '🇹🇭',
    status: 'active',
  },
  {
    code: 'vi',
    name: 'Vietnamese',
    nativeName: 'Ti\u1ebfng Vi\u1ec7t',
    flag: '🇻🇳',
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
    code: 'ru',
    name: 'Russian',
    nativeName: 'Русский',
    flag: '🇷🇺',
    status: 'active',
  },
  // Upcoming expansion languages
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
