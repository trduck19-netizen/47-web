import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode, useCallback } from 'react';
import viLocale from '../locales/vi.json';
import enLocale from '../locales/en.json';
import thLocale from '../locales/th.json';
import {
  AVAILABLE_LANGUAGES,
  ACTIVE_LANGUAGES,
  DEFAULT_LANGUAGE,
  type LanguageMeta,
} from '../i18n/config';
import { formatCurrency, formatDateTime, formatNumber } from '../utils/formatUtils';
import {
  BRAND_UPDATED_EVENT,
  getBrandInterpolationParams,
} from '../utils/brandRuntime';

export type TranslationDict = typeof viLocale;

interface LanguageContextType {
  language: string;
  setLanguage: (lang: string) => void;
  /** Đồng bộ ngôn ngữ từ URL hiện tại mà không ghi đè history (dùng cho popstate Back/Forward). */
  syncLanguageFromUrl: () => string;
  /** Nonce tăng khi người dùng bấm chọn lại đúng ngôn ngữ đang bật (chống DOM stale do trình duyệt tự dịch). */
  localeRenderNonce: number;
  /**
   * Hàm dịch hỗ trợ cả 2 cách gọi:
   * 1. t('nav.catalog')
   * 2. t.nav.catalog
   */
  t: ((key: string, params?: Record<string, any>) => string) & TranslationDict;
  formatCurrency: (amount: number | null | undefined) => string;
  formatDateTime: (date: string | number | Date | null | undefined, options?: { showTimezone?: boolean; includeTime?: boolean }) => string;
  formatNumber: (num: number | null | undefined) => string;
  availableLanguages: LanguageMeta[];
  activeLanguages: LanguageMeta[];
  currentLanguageMeta: LanguageMeta;
  /** Chế độ kiểm tra tràn khung và phát hiện chữ ghi cứng nội bộ */
  isPseudo: boolean;
  setIsPseudo: (enabled: boolean) => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);
const LANGUAGE_STORAGE_KEY = 'pine_language';

// Từ điển ngôn ngữ nội bộ
const dictionaries: Record<string, any> = {
  vi: viLocale,
  en: enLocale,
  th: thLocale,
};

/**
 * Hàm tra cứu giá trị theo dot notation: "checkout.shippingSectionTitle"
 */
function getNestedValue(obj: any, path: string): string | undefined {
  if (!obj || !path) return undefined;
  const parts = path.split('.');
  let current = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = current[part];
    } else {
      return undefined;
    }
  }
  return typeof current === 'string' ? current : undefined;
}

/**
 * Bảng biến đổi ký tự Pseudolocalization:
 * Kéo dài văn bản ~30%, thêm dấu phụ quốc tế để kiểm thử tràn khung ngang và lộ chữ ghi cứng
 */
const PSEUDO_ACCENTS: Record<string, string> = {
  a: 'á', b: 'ḅ', c: 'ç', d: 'đ', e: 'é', f: 'ƒ', g: 'ğ', h: 'ĥ',
  i: 'í', j: 'ĵ', k: 'ķ', l: 'ł', m: 'ḿ', n: 'ñ', o: 'ó', p: 'ƥ',
  q: 'ʠ', r: 'ř', s: 'š', t: 'ţ', u: 'ú', v: 'ṽ', w: 'ŵ', x: 'ẋ',
  y: 'ý', z: 'ž',
  A: 'Á', B: 'Ḅ', C: 'Ç', D: 'Đ', E: 'É', F: 'Ƒ', G: 'Ğ', H: 'Ĥ',
  I: 'Í', J: 'Ĵ', K: 'Ķ', L: 'Ł', M: 'Ḿ', N: 'Ñ', O: 'Ó', P: 'Ƥ',
  Q: 'Ǫ', R: 'Ř', S: 'Š', T: 'Ţ', U: 'Ú', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ',
  Y: 'Ý', Z: 'Ž',
};

export function pseudolocalize(text: string): string {
  if (!text || typeof text !== 'string') return text;
  if (/^\s*$/.test(text) || /^https?:\/\//i.test(text) || text.startsWith('/')) return text;

  // Bảo vệ tokens và tags cú pháp
  const tokens: string[] = [];
  const placeholder = text.replace(/(\{[^}]+\}|<[^>]+>)/g, (match) => {
    tokens.push(match);
    return `___TOKEN_${tokens.length - 1}___`;
  });

  let pseudo = '';
  for (let i = 0; i < placeholder.length; i++) {
    const ch = placeholder[i];
    const transformed = PSEUDO_ACCENTS[ch] || ch;
    pseudo += transformed;
    // Kéo dài nguyên âm thêm 1 ký tự (~30% dài hơn)
    if (/[aeiouyAEIOUY]/.test(ch)) {
      pseudo += transformed;
    }
  }

  tokens.forEach((tok, idx) => {
    pseudo = pseudo.replace(`___TOKEN_${idx}___`, tok);
  });

  return `[!!! ${pseudo} !!!]`;
}

function detectInitialPseudoMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const testMode = params.get('i18n-test')?.toLowerCase();
    const pseudoParam = params.get('pseudo')?.toLowerCase();
    if (testMode === 'pseudo' || pseudoParam === 'true' || pseudoParam === '1') {
      return true;
    }
    const sessionFlag = sessionStorage.getItem('pine_pseudo_i18n');
    if (sessionFlag === 'true') {
      return true;
    }
  } catch {}
  return false;
}

/**
 * Thay thế biến: {name}, {count} + tự động nội suy các biến thương hiệu toàn sàn
 * ({brandName}, {brandNameUpper}, {shortName}, {sellerPortalName}, {adminPortalName}, {aiBrandName}, {coreUnit})
 */
function interpolate(template: string, params?: Record<string, any>): string {
  if (!template) return template;
  const brandParams = getBrandInterpolationParams();
  const merged = params ? { ...brandParams, ...params } : brandParams;
  if (!template.includes('{')) return template;
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    return merged[key] !== undefined ? String(merged[key]) : match;
  });
}

function safeSetLanguageStorage(lang: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    }
  } catch {}
}

function safeClearStaleEnglishStorage(): void {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(LANGUAGE_STORAGE_KEY) === 'en') {
      localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    }
  } catch {}
}

/**
 * Xác định ngôn ngữ tường minh từ URL (?lang= hoặc tiền tố /en, /vi).
 * Trả null nếu URL không chứa chỉ thị ngôn ngữ tường minh.
 */
export function detectExplicitLanguageFromUrl(pathname: string, search = ''): string | null {
  try {
    const params = new URLSearchParams(search || '');
    const qLang = params.get('lang')?.toLowerCase();
    if (qLang && ACTIVE_LANGUAGES.some((l) => l.code === qLang)) {
      return qLang;
    }
  } catch {}

  const path = String(pathname || '').toLowerCase();
  for (const l of ACTIVE_LANGUAGES) {
    if (path === `/${l.code}` || path.startsWith(`/${l.code}/`)) {
      return l.code;
    }
  }
  return null;
}

const CANONICAL_VI_ONLY_PATHS = [
  '/quang-cao',
  '/dieu-khoan',
  '/bao-mat',
  '/ho-tro',
  '/ho-tro-truc-tuyen',
  '/quy-dinh-nguoi-ban',
  '/san-pham-cam-ban',
  '/dieu-kien-han-che-cung-cap',
  '/ban-hang',
  '/gian-hang',
  '/gio-hang',
  '/ma-hom-nay',
  '/su-kien',
  '/nhiem-vu',
  '/giai-phap-san',
  '/tai-khoan',
  '/muc-luc-a-z',
  '/sap-ra-mat',
  '/trung-tam-ho-tro',
];

/**
 * Nhận diện đường dẫn slug tiếng Việt chuẩn (không mang tiền tố /en/).
 * Các URL này luôn ưu tiên khởi tạo ngôn ngữ 'vi' để không bao giờ bị ghi đè sang EN
 * bởi localStorage từ tab /en/* hay navigator.language='en-US'.
 */
export function isCanonicalVietnameseOnlyPath(pathname: string): boolean {
  const clean = String(pathname || '')
    .toLowerCase()
    .replace(/\/+$/, '') || '/';
  if (clean.startsWith('/chinh-sach-')) return true;
  return CANONICAL_VI_ONLY_PATHS.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

/**
 * Phát hiện ngôn ngữ ban đầu theo chuẩn URL-first 100%:
 * 1. Tham số truy vấn URL (?lang=en hoặc ?lang=vi)
 * 2. Tiền tố URL path (/en/, /en, /vi/, /vi) — KHÔNG ghi ngầm vào localStorage (chỉ setLanguage chủ động mới ghi)
 * 3. Mọi đường dẫn không có tiền tố /en/ và không có ?lang=en (bao gồm /, /store, /admin, /quang-cao, /dieu-khoan...)
 *    LUÔN khởi tạo Tiếng Việt (DEFAULT_LANGUAGE = 'vi') và tự dọn tàn dư `pine_language='en'` cũ trong localStorage.
 *    Người dùng chuyển sang EN chủ động sẽ điều hướng URL sang /en/* nên reload vẫn giữ EN.
 */
export function detectInitialLanguage(overrides?: {
  pathname?: string;
  search?: string;
  savedLang?: string | null;
  browserLang?: string;
}): string {
  const hasWindow = typeof window !== 'undefined';
  if (!hasWindow && !overrides) return DEFAULT_LANGUAGE;

  const pathname = overrides?.pathname ?? (hasWindow ? window.location?.pathname || '/' : '/');
  const search = overrides?.search ?? (hasWindow ? window.location?.search || '' : '');

  // 1 & 2. Tham số URL query hoặc tiền tố URL path (/en/, /vi/)
  const urlLang = detectExplicitLanguageFromUrl(pathname, search);
  if (urlLang) {
    if (!overrides) {
      if (urlLang === DEFAULT_LANGUAGE) {
        safeClearStaleEnglishStorage();
      }
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = urlLang;
      }
    }
    return urlLang;
  }

  // 3. URL không mang /en/ hoặc ?lang=en -> URL-first 100% Tiếng Việt & tự dọn tàn dư pine_language='en'
  if (!overrides) {
    safeClearStaleEnglishStorage();
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = DEFAULT_LANGUAGE;
    }
  }
  return DEFAULT_LANGUAGE;
}

/**
 * Tính toán URL đã chuẩn hóa cho ngôn ngữ mục tiêu:
 * - Tiếng Anh: luôn có tiền tố /en/ (hoặc /en/subpath), loại bỏ sạch tham số ?lang=...
 * - Tiếng Việt: bảo toàn nguyên tiền tố tường minh /vi/admin (đối xứng /en/admin),
 *   các tuyến storefront chuẩn hóa về / (hoặc subpath không tiền tố), loại bỏ sạch ?lang=...
 */
export function resolveSyncedUrlForLanguage(currentHref: string, targetLang: string): string {
  const url = new URL(currentHref);

  // 1. Loại bỏ tham số ?lang=...
  url.searchParams.delete('lang');

  // 2. Chuẩn hóa path sạch không có tiền tố ngôn ngữ cũ
  const rawPath = url.pathname || '/';
  const hasExplicitViAdminPrefix = /^\/vi\/admin(\/|$)/i.test(rawPath);
  let cleanPath = rawPath.replace(/^\/(en|vi)(\/|$)/i, '/');
  if (!cleanPath.startsWith('/')) cleanPath = '/' + cleanPath;

  // 3. Gán tiền tố chuẩn theo ngôn ngữ mục tiêu
  if (targetLang === 'en') {
    url.pathname = cleanPath === '/' ? '/en/' : `/en${cleanPath}`;
  } else if (hasExplicitViAdminPrefix) {
    url.pathname = `/vi${cleanPath}`;
  } else {
    url.pathname = cleanPath; // Tiếng Việt mặc định là / hoặc path gốc
  }

  return url.pathname + (url.search ? url.search : '') + (url.hash ? url.hash : '');
}

/**
 * Chuẩn hóa URL đồng bộ với ngôn ngữ hiển thị mà không reload trang.
 */
function syncUrlWithLanguage(targetLang: string) {
  if (typeof window === 'undefined') return;
  try {
    const newUrl = resolveSyncedUrlForLanguage(window.location.href, targetLang);
    const currentUrl = window.location.pathname + window.location.search + window.location.hash;

    if (newUrl !== currentUrl) {
      window.history.replaceState(null, '', newUrl);
    }
  } catch (e) {
    console.warn('[syncUrlWithLanguage error]', e);
  }
}

function applyDocumentLocaleGuard(nextLang: string) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.lang = nextLang;
  if (nextLang === 'en') {
    document.documentElement.setAttribute('translate', 'no');
    document.documentElement.classList.add('notranslate');
    if (document.head && !document.querySelector('meta[name="google"][content="notranslate"]')) {
      const m = document.createElement('meta');
      m.setAttribute('name', 'google');
      m.setAttribute('content', 'notranslate');
      m.setAttribute('data-en-notranslate', '1');
      document.head.appendChild(m);
    }
  } else {
    document.documentElement.removeAttribute('translate');
    document.documentElement.classList.remove('notranslate');
    const dynMeta = document.querySelector('meta[name="google"][data-en-notranslate="1"]');
    if (dynMeta) dynMeta.remove();
  }
}

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<string>(detectInitialLanguage);
  const languageRef = useRef<string>(language);
  languageRef.current = language;
  const [localeRenderNonce, setLocaleRenderNonce] = useState<number>(0);
  const [isPseudo, setIsPseudoState] = useState<boolean>(detectInitialPseudoMode);
  const [brandVersion, setBrandVersion] = useState<number>(0);

  // Tự động làm mới mọi chuỗi dịch & Proxy t.x.y ngay khi Admin cập nhật Tên sàn / Nhãn AI / Đơn vị Core
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setBrandVersion((v) => v + 1);
    window.addEventListener(BRAND_UPDATED_EVENT, bump);
    return () => window.removeEventListener(BRAND_UPDATED_EVENT, bump);
  }, []);

  const setIsPseudo = useCallback((enabled: boolean) => {
    setIsPseudoState(enabled);
    try {
      sessionStorage.setItem('pine_pseudo_i18n', enabled ? 'true' : 'false');
      window.dispatchEvent(new CustomEvent('pine_pseudo_changed', { detail: enabled }));
    } catch {}
  }, []);

  const syncLanguageFromUrl = useCallback((): string => {
    if (typeof window === 'undefined') return languageRef.current;
    const explicitLang = detectExplicitLanguageFromUrl(window.location.pathname, window.location.search);
    const nextLang = explicitLang || DEFAULT_LANGUAGE;
    if (nextLang === DEFAULT_LANGUAGE) {
      safeClearStaleEnglishStorage();
    }
    if (nextLang !== languageRef.current) {
      languageRef.current = nextLang;
      applyDocumentLocaleGuard(nextLang);
      setLanguageState(nextLang);
      try {
        window.dispatchEvent(new CustomEvent('pine_language_changed', { detail: nextLang }));
      } catch {}
    } else if (typeof document !== 'undefined' && document.documentElement) {
      applyDocumentLocaleGuard(nextLang);
      if (
        document.documentElement.classList.contains('translated-ltr') ||
        document.documentElement.classList.contains('translated-rtl')
      ) {
        setLocaleRenderNonce((n) => n + 1);
      }
    }
    return nextLang;
  }, []);

  const setLanguage = useCallback((newLang: string) => {
    // Nhận bất kỳ ngôn ngữ nào trong ACTIVE_LANGUAGES, mặc định về DEFAULT_LANGUAGE ('vi')
    const isValid = ACTIVE_LANGUAGES.some((l) => l.code === newLang);
    const targetLang = isValid ? newLang : DEFAULT_LANGUAGE;
    const isSameLang = targetLang === languageRef.current;
    languageRef.current = targetLang;
    setLanguageState(targetLang);

    // URL-first 100%: ngôn ngữ EN bám theo tiền tố /en/ (không ghi 'en' vào localStorage để tránh rò rỉ sang tab/utility VI)
    if (targetLang === DEFAULT_LANGUAGE) {
      safeClearStaleEnglishStorage();
      safeSetLanguageStorage(DEFAULT_LANGUAGE);
    } else {
      safeClearStaleEnglishStorage();
    }
    applyDocumentLocaleGuard(targetLang);

    // Chuẩn hóa và đồng bộ URL tức thì mà không reload trang (Việc 2)
    syncUrlWithLanguage(targetLang);

    // Nếu người dùng chủ động bấm chọn lại đúng ngôn ngữ đang bật (ví dụ bấm lại "English" trên /en/ sau khi trình duyệt tự dịch đè DOM),
    // tăng localeRenderNonce để ép React vẽ lại cây DOM sạch theo đúng locale hiện tại ngay lập tức.
    if (isSameLang) {
      setLocaleRenderNonce((n) => n + 1);
    }

    try {
      window.dispatchEvent(new CustomEvent('pine_language_changed', { detail: targetLang }));
    } catch {}
  }, []);

  // Đồng bộ thẻ <html lang> và chuẩn hóa URL ban đầu (?lang=en -> /en/, /vi/* -> /*) đúng 1 lần khi mount.
  // Khóa tuyệt đối sự kiện cross-tab StorageEvent('pine_language'): tab nền (/en/admin, /en/*) không bao giờ
  // được tự ý đổi ngôn ngữ hay gọi syncUrlWithLanguage() làm nhảy URL của tab đang mở tại /, /quang-cao hay /en/*.
  useEffect(() => {
    applyDocumentLocaleGuard(languageRef.current);
    syncUrlWithLanguage(languageRef.current);

    const handlePopState = () => {
      syncLanguageFromUrl();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [syncLanguageFromUrl]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  // Lấy meta của ngôn ngữ hiện tại
  const currentLanguageMeta = useMemo(() => {
    return AVAILABLE_LANGUAGES.find((l) => l.code === language) || AVAILABLE_LANGUAGES[0];
  }, [language]);

  // Tạo hàm dịch đa năng t()
  const translateFn = useCallback(
    (key: string, params?: Record<string, any>): string => {
      const activeDict = dictionaries[language] || dictionaries.vi;
      // 1. Thử tìm trong ngôn ngữ hiện tại
      let val = getNestedValue(activeDict, key);

      // 2. Nếu thiếu, fallback về tiếng Việt
      if (!val && language !== 'vi') {
        val = getNestedValue(dictionaries.vi, key);
      }

      // 3. Nếu vẫn thiếu, format lại key sạch
      if (!val) {
        val = key.split('.').pop() || key;
      }

      const translated = interpolate(val, params);
      if (isPseudo) {
        return pseudolocalize(translated);
      }
      return translated;
    },
    [language, isPseudo, brandVersion]
  );

  // Tạo Proxy để hỗ trợ cả t('path') và t.section.key đa tầng đệ quy (tự động nội suy brand tokens!)
  const t = useMemo(() => {
    const currentDict = dictionaries[language] || dictionaries.vi;
    const fallbackDict = dictionaries.vi;

    const createRecursiveProxy = (currentObj: any, fallbackObj: any): any => {
      return new Proxy(currentObj || {}, {
        get(target, prop) {
          if (typeof prop === 'string') {
            const curVal = target[prop];
            const fbVal = fallbackObj && typeof fallbackObj === 'object' ? fallbackObj[prop] : undefined;
            const val = curVal !== undefined ? curVal : fbVal;
            if (val !== null && typeof val === 'object') {
              return createRecursiveProxy(val, fbVal);
            }
            const rawVal = val !== undefined ? val : prop;
            const finalVal = typeof rawVal === 'string' ? interpolate(rawVal) : rawVal;
            if (isPseudo && typeof finalVal === 'string') {
              return pseudolocalize(finalVal);
            }
            return finalVal;
          }
          return Reflect.get(target, prop);
        },
      });
    };

    const handler: ProxyHandler<any> = {
      get(target, prop, receiver) {
        if (typeof prop === 'string') {
          // Nếu truy cập thuộc tính như t.nav, t.header, t.mall...
          const currentVal = currentDict[prop];
          const fallbackVal = fallbackDict[prop];
          const val = currentVal !== undefined ? currentVal : fallbackVal;
          if (val !== undefined) {
            if (typeof val === 'object' && val !== null) {
              return createRecursiveProxy(val, fallbackVal);
            }
            const resolvedVal = typeof val === 'string' ? interpolate(val) : val;
            if (isPseudo && typeof resolvedVal === 'string') {
              return pseudolocalize(resolvedVal);
            }
            return resolvedVal;
          }
        }
        return Reflect.get(target, prop, receiver);
      },
      apply(_target, _thisArg, argArray) {
        const [key, params] = argArray;
        return translateFn(key, params);
      },
    };

    return new Proxy(translateFn, handler) as any;
  }, [language, isPseudo, translateFn, brandVersion]);

  // Helpers định dạng tiền tệ và ngày giờ gắn liền ngôn ngữ
  const handleFormatCurrency = useCallback(
    (amount: number | null | undefined) => formatCurrency(amount, language),
    [language]
  );

  const handleFormatDateTime = useCallback(
    (date: string | number | Date | null | undefined, options?: { showTimezone?: boolean; includeTime?: boolean }) =>
      formatDateTime(date, language, options),
    [language]
  );

  const handleFormatNumber = useCallback(
    (num: number | null | undefined) => formatNumber(num, language),
    [language]
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      syncLanguageFromUrl,
      localeRenderNonce,
      t,
      formatCurrency: handleFormatCurrency,
      formatDateTime: handleFormatDateTime,
      formatNumber: handleFormatNumber,
      availableLanguages: AVAILABLE_LANGUAGES,
      activeLanguages: ACTIVE_LANGUAGES,
      currentLanguageMeta,
      isPseudo,
      setIsPseudo,
    }),
    [
      language,
      setLanguage,
      syncLanguageFromUrl,
      localeRenderNonce,
      t,
      handleFormatCurrency,
      handleFormatDateTime,
      handleFormatNumber,
      currentLanguageMeta,
      isPseudo,
      setIsPseudo,
    ]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    // Fallback an toàn nếu render ngoài provider
    const fallbackTranslate = (key: string) => {
      const parts = key.split('.');
      let cur: any = viLocale;
      for (const p of parts) {
        if (cur && typeof cur === 'object') cur = cur[p];
      }
      return typeof cur === 'string' ? cur : key;
    };
    return {
      language: 'vi',
      setLanguage: () => {},
      syncLanguageFromUrl: () => 'vi',
      localeRenderNonce: 0,
      t: fallbackTranslate as any,
      formatCurrency: (amount) => formatCurrency(amount, 'vi'),
      formatDateTime: (date, opt) => formatDateTime(date, 'vi', opt),
      formatNumber: (num) => formatNumber(num, 'vi'),
      availableLanguages: AVAILABLE_LANGUAGES,
      activeLanguages: ACTIVE_LANGUAGES,
      currentLanguageMeta: AVAILABLE_LANGUAGES[0],
      isPseudo: false,
      setIsPseudo: () => {},
    };
  }
  return context;
};

/**
 * Hàm dịch tĩnh tra cứu từ điển trực tiếp cho non-hook contexts (như React Class Component ErrorBoundary)
 */
export function tStatic(key: string, lang?: string, params?: Record<string, any>): string {
  const urlLang =
    typeof window !== 'undefined'
      ? detectExplicitLanguageFromUrl(window.location?.pathname || '/', window.location?.search || '')
      : null;
  const docLang =
    typeof document !== 'undefined' && document.documentElement
      ? String(document.documentElement.lang || '').trim().toLowerCase().split('-')[0]
      : '';
  const explicitLang = typeof lang === 'string' && lang.trim() ? lang.trim().toLowerCase().split('-')[0] : '';
  const currentLang = explicitLang || urlLang || docLang || DEFAULT_LANGUAGE;
  const activeDict = dictionaries[currentLang] || dictionaries.vi;
  let val = getNestedValue(activeDict, key);
  if (!val && currentLang !== 'vi') {
    val = getNestedValue(dictionaries.vi, key);
  }
  if (!val) {
    val = key.split('.').pop() || key;
  }
  return interpolate(val, params);
}

