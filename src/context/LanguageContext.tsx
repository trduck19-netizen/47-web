import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode, useCallback } from 'react';
import enLocale from '../locales/en.json';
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

export type TranslationDict = typeof enLocale;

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

// Từ điển ngôn ngữ nội bộ (en nạp tĩnh 0ms cho '/', các ngôn ngữ và gói phân khu tách lazy chunks <= 650 KB)
export type LocaleDomainPack = 'storefront' | 'seller' | 'admin-core' | 'admin-growth' | 'admin-ops' | 'admin-ops-b';
export const ALL_LOCALE_DOMAIN_PACKS: readonly LocaleDomainPack[] = [
  'storefront',
  'seller',
  'admin-core',
  'admin-growth',
  'admin-ops',
  'admin-ops-b',
] as const;

const dictionaries: Record<string, any> = {
  en: { ...enLocale },
};
const loadedDomainPacks = new Set<string>();
const inflightPackLoads: Record<string, Promise<boolean>> = {};

function deepMergeLocaleInto(target: Record<string, any>, source: Record<string, any>): void {
  if (!target || !source || typeof source !== 'object') return;
  for (const [k, v] of Object.entries(source)) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      if (!target[k] || typeof target[k] !== 'object' || Array.isArray(target[k])) {
        target[k] = {};
      }
      deepMergeLocaleInto(target[k], v);
    } else {
      target[k] = v;
    }
  }
}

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

const packModules: Record<string, () => Promise<any>> = (() => {
  try {
    // @ts-ignore — Vite transforms literal import.meta.glob('../locales/packs/*.json') into separate lazy chunks
    const globMap = import.meta.glob('../locales/packs/*.json');
    if (globMap && typeof globMap === 'object') {
      return globMap as Record<string, () => Promise<any>>;
    }
  } catch {
    // Fallback for Node / tsx unit-test runtime
  }
  return {};
})();

const LOCALE_LOADERS: Record<string, () => Promise<any>> = {};
for (const [globPath, loader] of Object.entries(localeModules)) {
  const m = /\/([a-z]{2,5})\.json$/i.exec(globPath);
  if (m && m[1].toLowerCase() !== 'en' && typeof loader === 'function') {
    LOCALE_LOADERS[m[1].toLowerCase()] = loader;
  }
}

const PACK_LOADERS: Record<string, () => Promise<any>> = {};
for (const [globPath, loader] of Object.entries(packModules)) {
  const m = /\/(storefront|seller|admin-core|admin-growth|admin-ops-b|admin-ops)-([a-z]{2,5})\.json$/i.exec(globPath);
  if (m && typeof loader === 'function') {
    PACK_LOADERS[`${m[1].toLowerCase()}:${m[2].toLowerCase()}`] = loader;
  }
}

export function resolveRequiredDomainPacks(pathname?: string, hostname?: string): LocaleDomainPack[] {
  const p = String(pathname || (typeof window !== 'undefined' ? window.location?.pathname : '/') || '/').toLowerCase();
  const h = String(hostname || (typeof window !== 'undefined' ? window.location?.hostname : '') || '').toLowerCase();
  const packs: LocaleDomainPack[] = ['storefront'];
  if (/^\/(?:(?:vi|en|zh|lo|th|ru)\/)?(?:seller|ban-hang|seller-center)(?:\/|$)/i.test(p)) {
    packs.push('seller');
  }
  if (
    h.includes('admin-universal-mall') ||
    h.includes('admin-code-game-shop') ||
    h.startsWith('admin.') ||
    /^\/(?:(?:vi|en|zh|lo|th|ru)\/)?admin(?:\/|$)/i.test(p)
  ) {
    packs.push('admin-core', 'admin-growth', 'admin-ops', 'admin-ops-b');
  }
  return packs;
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

function loadDomainPacksSyncInNode(cleanCode: string, packs: readonly LocaleDomainPack[] = ALL_LOCALE_DOMAIN_PACKS): boolean {
  const nodeProc = (globalThis as any).process;
  if (!nodeProc || !nodeProc.versions?.node || typeof nodeProc.getBuiltinModule !== 'function') {
    return false;
  }
  try {
    const nodeFs = nodeProc.getBuiltinModule('node:fs');
    const nodePath = nodeProc.getBuiltinModule('node:path');
    const nodeUrl = nodeProc.getBuiltinModule('node:url');
    if (!nodeFs || !nodePath || !nodeUrl) return false;
    const baseDir = nodePath.resolve(nodePath.dirname(nodeUrl.fileURLToPath(import.meta.url)), '..', 'locales', 'packs');
    let anyLoaded = false;
    for (const pack of packs) {
      const packKey = `${pack}:${cleanCode}`;
      if (loadedDomainPacks.has(packKey)) continue;
      const pPath = nodePath.join(baseDir, `${pack}-${cleanCode}.json`);
      if (nodeFs.existsSync(pPath)) {
        const parsed = JSON.parse(nodeFs.readFileSync(pPath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          if (!dictionaries[cleanCode]) dictionaries[cleanCode] = {};
          deepMergeLocaleInto(dictionaries[cleanCode], parsed);
          loadedDomainPacks.add(packKey);
          anyLoaded = true;
        }
      }
    }
    return anyLoaded;
  } catch {
    return false;
  }
}

function loadLocaleSyncInNode(code: string): any | null {
  const cleanCode = String(code || '').trim().toLowerCase();
  if (!/^[a-z]{2,5}$/.test(cleanCode)) return null;
  if (dictionaries[cleanCode]) {
    loadDomainPacksSyncInNode(cleanCode);
    return dictionaries[cleanCode];
  }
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
          loadDomainPacksSyncInNode(cleanCode);
          return dictionaries[cleanCode];
        }
      }
    }
  } catch {
    // Ignore missing or mid-write locale file in concurrent test environments
  }
  return null;
}

async function loadSingleDomainPack(pack: LocaleDomainPack, cleanCode: string): Promise<boolean> {
  const packKey = `${pack}:${cleanCode}`;
  if (loadedDomainPacks.has(packKey)) return true;
  if (loadDomainPacksSyncInNode(cleanCode, [pack])) {
    notifyLocaleLoaded();
    return true;
  }
  if (packKey in inflightPackLoads) {
    return inflightPackLoads[packKey];
  }
  const loader = PACK_LOADERS[packKey];
  if (typeof loader !== 'function') {
    return false;
  }
  const p = loader()
    .then((mod: any) => {
      const dict = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
      if (dict && typeof dict === 'object') {
        if (!dictionaries[cleanCode]) dictionaries[cleanCode] = {};
        deepMergeLocaleInto(dictionaries[cleanCode], dict);
        loadedDomainPacks.add(packKey);
        notifyLocaleLoaded();
        return true;
      }
      return false;
    })
    .catch((err) => {
      console.warn(`[i18n] Failed to load domain pack "${packKey}":`, err);
      return false;
    })
    .finally(() => {
      delete inflightPackLoads[packKey];
    });
  inflightPackLoads[packKey] = p;
  return p;
}

export async function ensureDomainLocalePacks(
  packs: readonly LocaleDomainPack[],
  code?: string
): Promise<void> {
  const cleanCode = String(code || DEFAULT_LANGUAGE).trim().toLowerCase().split(/[-_]/)[0] || DEFAULT_LANGUAGE;
  if (!packs.length) return;
  await Promise.all(packs.map((pack) => loadSingleDomainPack(pack, cleanCode)));
  if (cleanCode !== 'en') {
    void Promise.all(packs.map((pack) => loadSingleDomainPack(pack, 'en')));
  }
}

async function loadLocaleChunk(code: string, packs?: readonly LocaleDomainPack[]): Promise<any | null> {
  const cleanCode = String(code || '').trim().toLowerCase();
  const reqPacks = packs && packs.length > 0 ? packs : resolveRequiredDomainPacks();
  if (!cleanCode || cleanCode === 'en') {
    await ensureDomainLocalePacks(reqPacks, 'en');
    return dictionaries.en;
  }
  if (dictionaries[cleanCode]) {
    await ensureDomainLocalePacks(reqPacks, cleanCode);
    return dictionaries[cleanCode];
  }

  const syncLoaded = loadLocaleSyncInNode(cleanCode);
  if (syncLoaded) {
    notifyLocaleLoaded();
    return syncLoaded;
  }

  if (cleanCode in inflightLocaleLoads) {
    const base = await inflightLocaleLoads[cleanCode];
    await ensureDomainLocalePacks(reqPacks, cleanCode);
    return base;
  }

  const loader = LOCALE_LOADERS[cleanCode];
  if (typeof loader !== 'function') {
    return null;
  }

  const loadPromise = loader()
    .then((mod: any) => {
      const dict = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
      if (dict && typeof dict === 'object') {
        if (!dictionaries[cleanCode]) dictionaries[cleanCode] = {};
        deepMergeLocaleInto(dictionaries[cleanCode], dict);
        notifyLocaleLoaded();
        return dictionaries[cleanCode];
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
  const [baseDict] = await Promise.all([loadPromise, ensureDomainLocalePacks(reqPacks, cleanCode)]);
  return baseDict;
}

export async function preloadLocale(code: string, packs?: readonly LocaleDomainPack[]): Promise<void> {
  await loadLocaleChunk(code, packs);
}

/** Kiểm tra đồng bộ xem từ điển của mã ngôn ngữ đã có sẵn trong bộ nhớ chưa ('en' luôn sẵn sàng 0ms). */
export function isLocaleChunkLoaded(code: string | null | undefined, packs?: readonly LocaleDomainPack[]): boolean {
  const cleanCode = String(code || DEFAULT_LANGUAGE).trim().toLowerCase().split(/[-_]/)[0] || DEFAULT_LANGUAGE;
  const baseOk = cleanCode === DEFAULT_LANGUAGE || Boolean(dictionaries[cleanCode]);
  if (!baseOk) return false;
  if (!packs || packs.length === 0) return true;
  return packs.every((pack) => loadedDomainPacks.has(`${pack}:${cleanCode}`) || !PACK_LOADERS[`${pack}:${cleanCode}`]);
}

let initialLocaleBootSettled = false;

/** Thời gian tối đa chờ nạp chunk ngôn ngữ khi người dùng đổi ngôn ngữ trong app hoặc Back/Forward trên mạng chậm. */
export const IN_APP_LOCALE_SWITCH_TIMEOUT_MS = 8000;

/**
 * Chờ nạp xong chunk ngôn ngữ ban đầu và gói phân khu tương ứng trước khi React mount lần đầu
 * (chặn flash ngôn ngữ mặc định ở /vi, /zh, /th, /lo, /ru và các cổng /seller, /admin).
 */
export async function ensureInitialLocaleReady(
  timeoutMs = 3500,
  overrides?: { pathname?: string; search?: string }
): Promise<boolean> {
  const targetLang = detectInitialLanguage(overrides);
  const reqPacks = resolveRequiredDomainPacks(overrides?.pathname);
  const markSettled = () => {
    if (!overrides) {
      initialLocaleBootSettled = true;
      if (typeof window !== 'undefined') {
        (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
      }
    }
  };
  if (isLocaleChunkLoaded(targetLang, reqPacks) || Boolean(loadLocaleSyncInNode(targetLang))) {
    markSettled();
    return true;
  }
  const safeTimeout = Math.max(50, Math.min(10000, Number(timeoutMs) || 3500));
  let timerId: ReturnType<typeof setTimeout> | null = null;
  try {
    const loaded = await Promise.race<boolean>([
      loadLocaleChunk(targetLang, reqPacks).then((dict) => Boolean(dict)),
      new Promise<boolean>((resolve) => {
        timerId = setTimeout(() => resolve(false), safeTimeout);
      }),
    ]);
    return loaded || isLocaleChunkLoaded(targetLang, reqPacks);
  } catch {
    return isLocaleChunkLoaded(targetLang, reqPacks);
  } finally {
    if (timerId !== null) clearTimeout(timerId);
    markSettled();
  }
}

// Preload en & vi (including all domain packs) synchronously in Node so all synchronous unit tests pass 100%
if (typeof window === 'undefined' || Boolean((globalThis as any).process?.versions?.node)) {
  loadLocaleSyncInNode('en');
  loadLocaleSyncInNode('vi');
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

function safeSetLanguageCookie(lang: string): void {
  try {
    if (typeof document !== 'undefined') {
      document.cookie = `pine_lang_pref=${lang}; Path=/; Max-Age=31536000; SameSite=Lax`;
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
 * 1. Tham số truy vấn URL (?lang=...) hoặc tiền tố URL path (/vi/, /en/, /zh/, /th/, /lo/, /ru/) luôn thắng 100%
 * 2. Mọi đường dẫn không có tiền tố (/, /store, /admin, /seller, /san-gia, /dieu-khoan, /chinh-sach-*...)
 *    LUÔN mặc định Tiếng Anh (DEFAULT_LANGUAGE = 'en') mà KHÔNG đọc/ghi thụ động localStorage hay cookie.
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

  // 1 & 2. Tham số URL query hoặc tiền tố URL path (/vi/, /en/, /zh/, /th/, /lo/, /ru/)
  const urlLang = detectExplicitLanguageFromUrl(pathname, search);
  if (urlLang) {
    if (!overrides) {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = urlLang;
      }
    }
    return urlLang;
  }

  // 3. URL không mang tiền tố hoặc ?lang= -> URL-first 100% Tiếng Anh (0 ghi localStorage / cookie thụ động)
  if (!overrides) {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = DEFAULT_LANGUAGE;
    }
  }
  return DEFAULT_LANGUAGE;
}

/**
 * Tính toán URL đã chuẩn hóa cho ngôn ngữ mục tiêu:
 * - Tiếng Anh (en, mặc định): bỏ tiền tố ngôn ngữ về đường dẫn gốc (/), nhưng giữ nguyên /en/admin nếu đang ở /en/admin
 * - Các ngôn ngữ khác (vi, zh, th, lo, ru): gắn tiền tố /{lang} (/vi/, /vi/store, /vi/seller, /vi/admin, /zh/, ...)
 */
export function resolveSyncedUrlForLanguage(currentHref: string, targetLang: string): string {
  const url = new URL(currentHref);

  // 1. Loại bỏ tham số ?lang=...
  url.searchParams.delete('lang');

  // 2. Chuẩn hóa path sạch không có tiền tố ngôn ngữ cũ
  const rawPath = url.pathname || '/';
  const hasExplicitEnPrefix = /^\/en(\/|$)/i.test(rawPath);
  let cleanPath = rawPath.replace(/^\/(vi|en|zh|lo|th|ru)(\/|$)/i, '/');
  if (!cleanPath.startsWith('/')) cleanPath = '/' + cleanPath;

  // 3. Gán tiền tố chuẩn theo ngôn ngữ mục tiêu
  const normalizedTarget = String(targetLang || '').toLowerCase();
  if (normalizedTarget !== 'en' && ACTIVE_LANGUAGES.some((l) => l.code === normalizedTarget)) {
    url.pathname = cleanPath === '/' ? `/${normalizedTarget}/` : `/${normalizedTarget}${cleanPath}`;
  } else if (hasExplicitEnPrefix) {
    url.pathname = cleanPath === '/' ? '/en/' : `/en${cleanPath}`;
  } else {
    url.pathname = cleanPath; // Tiếng Anh mặc định là / hoặc path gốc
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
  const [pendingLanguage, setPendingLanguage] = useState<string | null>(null);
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
    const reqPacks = resolveRequiredDomainPacks();
    if (isLocaleChunkLoaded(language, reqPacks)) {
      setIsLocaleReady(true);
      if (typeof window !== 'undefined') {
        (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
      }
      return;
    }
    if (initialLocaleBootSettled && isLocaleChunkLoaded(language)) {
      setIsLocaleReady(true);
      void ensureDomainLocalePacks(reqPacks, language);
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
    void loadLocaleChunk(language, reqPacks).finally(() => {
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

    const reqPacks = resolveRequiredDomainPacks();
    if (!isLocaleChunkLoaded(nextLang, reqPacks) && !loadLocaleSyncInNode(nextLang)) {
      const seq = ++langSwitchSeqRef.current;
      setPendingLanguage(nextLang);
      setIsSwitchingLocale(true);
      const busyCapTimer = setTimeout(() => {
        if (pendingSwitchTimerRef.current === busyCapTimer) {
          pendingSwitchTimerRef.current = null;
        }
        if (isMountedRef.current && seq === langSwitchSeqRef.current) {
          setPendingLanguage(null);
          setIsSwitchingLocale(false);
        }
      }, IN_APP_LOCALE_SWITCH_TIMEOUT_MS);
      pendingSwitchTimerRef.current = busyCapTimer;
      void loadLocaleChunk(nextLang, reqPacks)
        .then((loadedDict) => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (!isMountedRef.current || seq !== langSwitchSeqRef.current) return;
          setPendingLanguage(null);
          setIsSwitchingLocale(false);
          if (loadedDict && isLocaleChunkLoaded(nextLang, reqPacks)) {
            commitUrlSync();
          }
        })
        .catch(() => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (isMountedRef.current && seq === langSwitchSeqRef.current) {
            setPendingLanguage(null);
            setIsSwitchingLocale(false);
          }
        });
      return nextLang;
    }

    langSwitchSeqRef.current += 1;
    setPendingLanguage(null);
    setIsSwitchingLocale(false);
    commitUrlSync();
    return nextLang;
  }, []);

  const setLanguage = useCallback((newLang: string) => {
    // Nhận bất kỳ ngôn ngữ nào trong ACTIVE_LANGUAGES, mặc định về DEFAULT_LANGUAGE ('en')
    const normalized = String(newLang || '').toLowerCase();
    const isValid = ACTIVE_LANGUAGES.some((l) => l.code === normalized);
    const targetLang = isValid ? normalized : DEFAULT_LANGUAGE;
    const commitLangSwitch = () => {
      const isSameLang = targetLang === languageRef.current;
      languageRef.current = targetLang;
      setLanguageState(targetLang);
      setIsLocaleReady(true);

      // Ghi cookie pine_lang_pref 1 năm & localStorage chỉ khi người dùng chủ động chọn ngôn ngữ
      safeSetLanguageStorage(targetLang);
      safeSetLanguageCookie(targetLang);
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

    const reqPacks = resolveRequiredDomainPacks();
    if (!isLocaleChunkLoaded(targetLang, reqPacks) && !loadLocaleSyncInNode(targetLang)) {
      const seq = ++langSwitchSeqRef.current;
      setPendingLanguage(targetLang);
      setIsSwitchingLocale(true);
      const busyCapTimer = setTimeout(() => {
        if (pendingSwitchTimerRef.current === busyCapTimer) {
          pendingSwitchTimerRef.current = null;
        }
        if (isMountedRef.current && seq === langSwitchSeqRef.current) {
          setPendingLanguage(null);
          setIsSwitchingLocale(false);
        }
      }, IN_APP_LOCALE_SWITCH_TIMEOUT_MS);
      pendingSwitchTimerRef.current = busyCapTimer;
      void loadLocaleChunk(targetLang, reqPacks)
        .then((loadedDict) => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (!isMountedRef.current || seq !== langSwitchSeqRef.current) return;
          setPendingLanguage(null);
          setIsSwitchingLocale(false);
          if (loadedDict && isLocaleChunkLoaded(targetLang, reqPacks)) {
            commitLangSwitch();
          }
        })
        .catch(() => {
          clearTimeout(busyCapTimer);
          if (pendingSwitchTimerRef.current === busyCapTimer) {
            pendingSwitchTimerRef.current = null;
          }
          if (isMountedRef.current && seq === langSwitchSeqRef.current) {
            setPendingLanguage(null);
            setIsSwitchingLocale(false);
          }
        });
      return;
    }

    langSwitchSeqRef.current += 1;
    setPendingLanguage(null);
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

  // Lấy meta của ngôn ngữ hiện tại (đồng bộ tức thì 0ms theo pendingLanguage / tiền tố URL /vi/, /en/, /zh/, /th/, /lo/, /ru/)
  const currentLanguageMeta = useMemo(() => {
    const urlExplicitLang =
      typeof window !== 'undefined'
        ? detectExplicitLanguageFromUrl(window.location?.pathname || '/', window.location?.search || '')
        : null;
    const effectiveDisplayLang = pendingLanguage || urlExplicitLang || language;
    return AVAILABLE_LANGUAGES.find((l) => l.code === effectiveDisplayLang) || AVAILABLE_LANGUAGES[0];
  }, [language, pendingLanguage, localeRenderNonce]);

  // Tạo hàm dịch đa năng t()
  const translateFn = useCallback(
    (key: string, params?: Record<string, any>): string => {
      const activeDict = dictionaries[language] || dictionaries.en;
      // 1. Thử tìm trong ngôn ngữ hiện tại
      let val = getNestedValue(activeDict, key);

      // 2. Nếu thiếu, fallback về tiếng Anh (ngôn ngữ mặc định toàn hệ thống)
      if (!val && language !== 'en') {
        val = getNestedValue(dictionaries.en, key);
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
    const currentDict = dictionaries[language] || dictionaries.en;
    const fallbackDict = dictionaries.en;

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
      let cur: any = enLocale;
      for (const p of parts) {
        if (cur && typeof cur === 'object') cur = cur[p];
      }
      return typeof cur === 'string' ? cur : key;
    };
    return {
      language: 'en',
      setLanguage: () => {},
      syncLanguageFromUrl: () => 'en',
      localeRenderNonce: 0,
      isLocaleReady: true,
      isSwitchingLocale: false,
      t: fallbackTranslate as any,
      formatCurrency: (amount) => formatCurrency(amount, 'en'),
      formatDateTime: (date, opt) => formatDateTime(date, 'en', opt),
      formatNumber: (num) => formatNumber(num, 'en'),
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

  if (cleanLang !== 'en' && !dictionaries[cleanLang]) {
    if (!loadLocaleSyncInNode(cleanLang)) {
      void loadLocaleChunk(cleanLang);
    }
  }

  let val = getNestedValue(dictionaries[cleanLang], key);

  if (!val && cleanLang !== 'en') {
    val = getNestedValue(dictionaries.en, key);
  }

  if (!val && cleanLang !== 'vi') {
    if (!dictionaries.vi) {
      loadLocaleSyncInNode('vi');
    }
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

