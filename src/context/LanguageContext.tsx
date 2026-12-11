import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode, useCallback } from 'react';
import viLocale from '../locales/vi.json';
import {
  AVAILABLE_LANGUAGES,
  ACTIVE_LANGUAGES,
  DEFAULT_LANGUAGE,
  NON_DEFAULT_ACTIVE_CODES,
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
  /** True khi chunk từ điển của ngôn ngữ hiện tại đã sẵn sàng (chặn pre-paint flash tiếng Việt). */
  isLocaleReady: boolean;
  /** True khi đang chờ nạp chunk ngôn ngữ mới trong lúc chuyển ngôn ngữ trong app trên mạng chậm. */
  isSwitchingLocale: boolean;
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

// Từ điển ngôn ngữ nội bộ (vi nạp tĩnh 0ms cho '/', các ngôn ngữ khác tách lazy chunks <= 400 KB)
const dictionaries: Record<string, any> = {
  vi: viLocale,
};

const localeModules: Record<string, () => Promise<any>> = (() => {
  try {
    // @ts-ignore — Vite transforms literal import.meta.glob('../locales/*.json') into separate lazy chunks
    const globMap = import.meta.glob('../locales/*.json');
    if (globMap && typeof globMap === 'object') {
      return globMap as Record<string, () => Promise<any>>;
    }
  } catch {
    // Fallback for Node / tsx unit-test runtime where import.meta.glob is unavailable
  }
  return {};
})();

const LOCALE_LOADERS: Record<string, () => Promise<any>> = {};
for (const [globPath, loader] of Object.entries(localeModules)) {
  const m = /\/([a-z]{2,5})\.json$/i.exec(globPath);
  if (m && m[1].toLowerCase() !== 'vi' && typeof loader === 'function') {
    LOCALE_LOADERS[m[1].toLowerCase()] = loader;
  }
}

const inflightLocaleLoads: Record<string, Promise<any>> = {};
const localeLoadListeners = new Set<() => void>();

function notifyLocaleLoaded(): void {
  localeLoadListeners.forEach((listener) => {
    try {
      listener();
    } catch {}
  });
}

function loadLocaleSyncInNode(code: string): any | null {
  const cleanCode = String(code || '').trim().toLowerCase();
  if (!/^[a-z]{2,5}$/.test(cleanCode)) return null;
  if (dictionaries[cleanCode]) return dictionaries[cleanCode];
  const nodeProc = (globalThis as any).process;
  if (!nodeProc || !nodeProc.versions?.node || typeof nodeProc.getBuiltinModule !== 'function') {
    return null;
  }
  try {
    const nodeFs = nodeProc.getBuiltinModule('node:fs');
    const nodePath = nodeProc.getBuiltinModule('node:path');
    const nodeUrl = nodeProc.getBuiltinModule('node:url');
    if (nodeFs && nodePath && nodeUrl) {
      const currentFilePath = nodeUrl.fileURLToPath(import.meta.url);
      const jsonPath = nodePath.resolve(nodePath.dirname(currentFilePath), '..', 'locales', `${cleanCode}.json`);
      if (nodeFs.existsSync(jsonPath)) {
        const raw = nodeFs.readFileSync(jsonPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          dictionaries[cleanCode] = parsed;
          return parsed;
        }
      }
    }
  } catch {
    // Ignore missing or mid-write locale file in concurrent test environments
  }
  return null;
}

async function loadLocaleChunk(code: string): Promise<any | null> {
  const cleanCode = String(code || '').trim().toLowerCase();
  if (!cleanCode || cleanCode === 'vi') return dictionaries.vi;
  if (dictionaries[cleanCode]) return dictionaries[cleanCode];

  const syncLoaded = loadLocaleSyncInNode(cleanCode);
  if (syncLoaded) {
    notifyLocaleLoaded();
    return syncLoaded;
  }

  if (cleanCode in inflightLocaleLoads) {
    return inflightLocaleLoads[cleanCode];
  }

  const loader = LOCALE_LOADERS[cleanCode];
  if (typeof loader !== 'function') {
    return null;
  }

  const loadPromise = loader()
    .then((mod: any) => {
      const dict = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
      if (dict && typeof dict === 'object') {
        dictionaries[cleanCode] = dict;
        notifyLocaleLoaded();
        return dict;
      }
      return null;
    })
    .catch((err) => {
      console.warn(`[i18n] Failed to load locale chunk "${cleanCode}":`, err);
      return null;
    })
    .finally(() => {
      delete inflightLocaleLoads[cleanCode];
    });

  inflightLocaleLoads[cleanCode] = loadPromise;
  return loadPromise;
}

export async function preloadLocale(code: string): Promise<void> {
  await loadLocaleChunk(code);
}

/** Kiểm tra đồng bộ xem từ điển của mã ngôn ngữ đã có sẵn trong bộ nhớ chưa ('vi' luôn sẵn sàng 0ms). */
export function isLocaleChunkLoaded(code: string | null | undefined): boolean {
  const cleanCode = String(code || DEFAULT_LANGUAGE).trim().toLowerCase().split(/[-_]/)[0] || DEFAULT_LANGUAGE;
  return cleanCode === DEFAULT_LANGUAGE || Boolean(dictionaries[cleanCode]);
}

let initialLocaleBootSettled = false;

/** Thời gian tối đa chờ nạp chunk ngôn ngữ khi người dùng đổi ngôn ngữ trong app hoặc Back/Forward trên mạng chậm. */
export const IN_APP_LOCALE_SWITCH_TIMEOUT_MS = 8000;

/**
 * Chờ nạp xong chunk ngôn ngữ ban đầu trước khi React mount lần đầu (chặn flash tiếng Việt ở /zh, /lo, /th, /ru, /en).
 * - '/' (vi) trả về ngay tức thì (0ms overhead).
 * - Có timeout an toàn (mặc định 3500ms) để không bao giờ treo màn hình preloader khi mạng chập chờn.
 */
export async function ensureInitialLocaleReady(
  timeoutMs = 3500,
  overrides?: { pathname?: string; search?: string }
): Promise<boolean> {
  const targetLang = detectInitialLanguage(overrides);
  const markSettled = () => {
    if (!overrides) {
      initialLocaleBootSettled = true;
      if (typeof window !== 'undefined') {
        (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
      }
    }
  };
  if (isLocaleChunkLoaded(targetLang) || Boolean(loadLocaleSyncInNode(targetLang))) {
    markSettled();
    return true;
  }
  const safeTimeout = Math.max(50, Math.min(10000, Number(timeoutMs) || 3500));
  let timerId: ReturnType<typeof setTimeout> | null = null;
  try {
    const loaded = await Promise.race<boolean>([
      loadLocaleChunk(targetLang).then((dict) => Boolean(dict)),
      new Promise<boolean>((resolve) => {
        timerId = setTimeout(() => resolve(false), safeTimeout);
      }),
    ]);
    return loaded || isLocaleChunkLoaded(targetLang);
  } catch {
    return isLocaleChunkLoaded(targetLang);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
    markSettled();
  }
}

// Preload en.json synchronously in Node so all existing synchronous EN unit tests pass 100%
if (typeof window === 'undefined' || Boolean((globalThis as any).process?.versions?.node)) {
  loadLocaleSyncInNode('en');
}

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
    if (typeof localStorage !== 'undefined') {
      const stored = (localStorage.getItem(LANGUAGE_STORAGE_KEY) || '').toLowerCase();
      if (stored && (stored !== DEFAULT_LANGUAGE || (NON_DEFAULT_ACTIVE_CODES as readonly string[]).includes(stored))) {
        localStorage.removeItem(LANGUAGE_STORAGE_KEY);
      }
    }
  } catch {}
}

/**
 * Xác định ngôn ngữ tường minh từ URL (?lang= hoặc tiền tố /en, /zh, /lo, /th, /ru, /vi).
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

// On browser startup, immediately trigger lazy chunk download if initial URL targets a non-vi locale
if (typeof window !== 'undefined' && !Boolean((globalThis as any).process?.versions?.node)) {
  const initialBootLang = detectExplicitLanguageFromUrl(
    window.location?.pathname || '/',
    window.location?.search || ''
  );
  if (initialBootLang && initialBootLang !== DEFAULT_LANGUAGE) {
    void loadLocaleChunk(initialBootLang);
  }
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
  '/san-gia',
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
 * - Các ngôn ngữ quốc tế (en, zh, lo, th, ru): luôn có tiền tố /{lang}/ (hoặc /{lang}/subpath), loại bỏ sạch ?lang=...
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
  let cleanPath = rawPath.replace(/^\/(vi|en|zh|lo|th|ru)(\/|$)/i, '/');
  if (!cleanPath.startsWith('/')) cleanPath = '/' + cleanPath;

  // 3. Gán tiền tố chuẩn theo ngôn ngữ mục tiêu
  const normalizedTarget = String(targetLang || '').toLowerCase();
  if (normalizedTarget !== 'vi' && ACTIVE_LANGUAGES.some((l) => l.code === normalizedTarget)) {
    url.pathname = cleanPath === '/' ? `/${normalizedTarget}/` : `/${normalizedTarget}${cleanPath}`;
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
  if (nextLang !== 'vi') {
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
    const ssrNotranslateMeta = document.querySelector('meta[name="google"][content="notranslate"]');
    if (ssrNotranslateMeta) ssrNotranslateMeta.remove();
  }
}

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<string>(detectInitialLanguage);
  const languageRef = useRef<string>(language);
  languageRef.current = language;
  const [dictVersion, setDictVersion] = useState<number>(0);
  const hadInitialDictRef = useRef<boolean>(Boolean(dictionaries[language]));
  const [isLocaleReady, setIsLocaleReady] = useState<boolean>(
    () => isLocaleChunkLoaded(language) || initialLocaleBootSettled
  );
  const [isSwitchingLocale, setIsSwitchingLocale] = useState<boolean>(false);
  const langSwitchSeqRef = useRef<number>(0);
  const pendingSwitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (pendingSwitchTimerRef.current !== null) {
        clearTimeout(pendingSwitchTimerRef.current);
        pendingSwitchTimerRef.current = null;
      }
    };
  }, []);
  const [localeRenderNonce, setLocaleRenderNonce] = useState<number>(0);
  const [isPseudo, setIsPseudoState] = useState<boolean>(detectInitialPseudoMode);
  const [brandVersion, setBrandVersion] = useState<number>(0);

  // Đăng ký nhận sự kiện hoàn tất nạp chunk từ điển bất đồng bộ để re-render t() & Proxy tức thì
  useEffect(() => {
    const onLoaded = () => {
      setDictVersion((v) => v + 1);
      if (isLocaleChunkLoaded(languageRef.current)) {
        setIsLocaleReady(true);
      }
    };
    localeLoadListeners.add(onLoaded);
    if (!hadInitialDictRef.current && dictionaries[languageRef.current]) {
      hadInitialDictRef.current = true;
      setDictVersion((v) => v + 1);
      setIsLocaleReady(true);
    }
    return () => {
      localeLoadListeners.delete(onLoaded);
    };
  }, []);

  useEffect(() => {
    if (isLocaleChunkLoaded(language) || initialLocaleBootSettled) {
      setIsLocaleReady(true);
      if (typeof window !== 'undefined') {
        (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
      }
      return;
    }
    setIsLocaleReady(false);
    let cancelled = false;
    const fallbackTimer = setTimeout(() => {
      if (!cancelled) {
        setIsLocaleReady(true);
        if (typeof window !== 'undefined') (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
      }
    }, 3500);
    void loadLocaleChunk(language).finally(() => {
      clearTimeout(fallbackTimer);
      if (!cancelled) {
        setIsLocaleReady(true);
        if (typeof window !== 'undefined') (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
      }
    });
    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
    };
  }, [language]);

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
    const commitUrlSync = () => {
      if (nextLang === DEFAULT_LANGUAGE) {
        safeClearStaleEnglishStorage();
      }
      if (nextLang !== languageRef.current) {
        languageRef.current = nextLang;
        applyDocumentLocaleGuard(nextLang);
        setLanguageState(nextLang);
        setIsLocaleReady(true);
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
    };

    if (pendingSwitchTimerRef.current !== null) {
      clearTimeout(pendingSwitchTimerRef.current);
      pendingSwitchTimerRef.current = null;
    }

    if (nextLang !== DEFAULT_LANGUAGE && !isLocaleChunkLoaded(nextLang) && !loadLocaleSyncInNode(nextLang)) {
      const seq = ++langSwitchSeqRef.current;
      setIsSwitchingLocale(true);
      // Hoãn commit Back/Forward popstate cho tới khi chunk mục tiêu thực sự tải xong (0 flash tiếng Việt trên mạng chậm).
      // Timer chặn trên chỉ gỡ cờ isSwitchingLocale; App.tsx đã giữ nguyên URL popped qua guard urlDerivedLang !== language.
      const busyCapTimer = setTimeout(() => {
        if (pendingSwitchTimerRef.current === busyCapTimer) {
          pendingSwitchTimerRef.current = null;
        }
        if (isMountedRef.current && seq === langSwitchSeqRef.current) {
          setIsSwitchingLocale(false);
        }
      }, IN_APP_LOCALE_SWITCH_TIMEOUT_MS);
      pendingSwitchTimerRef.current = busyCapTimer;
      void loadLocaleChunk(nextLang)
        .then((loadedDict) => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (!isMountedRef.current || seq !== langSwitchSeqRef.current) return;
          setIsSwitchingLocale(false);
          if (loadedDict && isLocaleChunkLoaded(nextLang)) {
            commitUrlSync();
          }
        })
        .catch(() => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (isMountedRef.current && seq === langSwitchSeqRef.current) {
            setIsSwitchingLocale(false);
          }
        });
      return nextLang;
    }

    langSwitchSeqRef.current += 1;
    setIsSwitchingLocale(false);
    commitUrlSync();
    return nextLang;
  }, []);

  const setLanguage = useCallback((newLang: string) => {
    // Nhận bất kỳ ngôn ngữ nào trong ACTIVE_LANGUAGES, mặc định về DEFAULT_LANGUAGE ('vi')
    const normalized = String(newLang || '').toLowerCase();
    const isValid = ACTIVE_LANGUAGES.some((l) => l.code === normalized);
    const targetLang = isValid ? normalized : DEFAULT_LANGUAGE;
    const commitLangSwitch = () => {
      const isSameLang = targetLang === languageRef.current;
      languageRef.current = targetLang;
      setLanguageState(targetLang);
      setIsLocaleReady(true);

      // URL-first 100%: ngôn ngữ quốc tế bám theo tiền tố /{lang}/ (không ghi vào localStorage để tránh rò rỉ sang tab VI)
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
    };

    if (pendingSwitchTimerRef.current !== null) {
      clearTimeout(pendingSwitchTimerRef.current);
      pendingSwitchTimerRef.current = null;
    }

    if (targetLang !== DEFAULT_LANGUAGE && !isLocaleChunkLoaded(targetLang) && !loadLocaleSyncInNode(targetLang)) {
      const seq = ++langSwitchSeqRef.current;
      setIsSwitchingLocale(true);
      // Hoãn commit cho tới khi chunk mục tiêu thực sự tải xong (0 flash tiếng Việt trên mạng chậm).
      // Timer chặn trên chỉ gỡ cờ isSwitchingLocale để giao diện không treo trạng thái bận nếu mạng đứt hẳn.
      const busyCapTimer = setTimeout(() => {
        if (pendingSwitchTimerRef.current === busyCapTimer) {
          pendingSwitchTimerRef.current = null;
        }
        if (isMountedRef.current && seq === langSwitchSeqRef.current) {
          setIsSwitchingLocale(false);
        }
      }, IN_APP_LOCALE_SWITCH_TIMEOUT_MS);
      pendingSwitchTimerRef.current = busyCapTimer;
      void loadLocaleChunk(targetLang)
        .then((loadedDict) => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (!isMountedRef.current || seq !== langSwitchSeqRef.current) return;
          setIsSwitchingLocale(false);
          if (loadedDict && isLocaleChunkLoaded(targetLang)) {
            commitLangSwitch();
          }
        })
        .catch(() => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (isMountedRef.current && seq === langSwitchSeqRef.current) {
            setIsSwitchingLocale(false);
          }
        });
      return;
    }

    langSwitchSeqRef.current += 1;
    setIsSwitchingLocale(false);
    commitLangSwitch();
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
    [language, isPseudo, brandVersion, dictVersion]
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
  }, [language, isPseudo, translateFn, brandVersion, dictVersion]);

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
      isLocaleReady,
      isSwitchingLocale,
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
      isLocaleReady,
      isSwitchingLocale,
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
      isLocaleReady: true,
      isSwitchingLocale: false,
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
 * Pure translation helper for non-React utilities (product policy, card presenter, category tabs, popup templates).
 * Reads from loaded `dictionaries`, synchronously loads locale JSON in Node/tsx test runtimes,
 * triggers background chunk load in browsers if not yet loaded, and falls back cleanly: target -> en -> vi -> key.
 */
export function translateForLanguage(
  lang: string | undefined | null,
  key: string,
  params?: Record<string, any>
): string {
  const cleanLang = String(lang || DEFAULT_LANGUAGE)
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0] || DEFAULT_LANGUAGE;

  if (cleanLang !== 'vi' && !dictionaries[cleanLang]) {
    if (!loadLocaleSyncInNode(cleanLang)) {
      void loadLocaleChunk(cleanLang);
    }
  }

  let val = getNestedValue(dictionaries[cleanLang], key);

  if (!val && cleanLang !== 'en' && cleanLang !== 'vi') {
    if (!dictionaries.en) {
      loadLocaleSyncInNode('en');
    }
    val = getNestedValue(dictionaries.en, key);
  }

  if (!val && cleanLang !== 'vi') {
    val = getNestedValue(dictionaries.vi, key);
  }

  if (!val) {
    val = key.split('.').pop() || key;
  }

  return interpolate(val, params);
}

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
  return translateForLanguage(currentLang, key, params);
}

