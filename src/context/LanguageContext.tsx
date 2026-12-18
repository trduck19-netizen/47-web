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
import { isGuideHost, isGuidePathname } from '../guide/guideRouting';
import { registerStorefrontPackTexts } from '../i18n/storefrontMultilangText';
import { registerSupportCenterPack } from '../data/supportCenterData';

export type TranslationDict = typeof enLocale;

interface LanguageContextType {
  language: string;
  setLanguage: (lang: string) => void;
  /** Synchronizes language from the current URL without overwriting history (used for popstate Back/Forward). */
  syncLanguageFromUrl: () => string;
  /** Nonce incremented when the user re-selects the active language (prevents stale DOM from browser auto-translate). */
  localeRenderNonce: number;
  /** True when the current language dictionary chunk is ready (prevents pre-paint fallback flash). */
  isLocaleReady: boolean;
  /** True while waiting for a new locale chunk to load during an in-app switch on slow networks. */
  isSwitchingLocale: boolean;
  /**
   * Translation helper supporting both call patterns:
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
  /** Internal mode for detecting layout overflow and hardcoded untranslated strings */
  isPseudo: boolean;
  setIsPseudo: (enabled: boolean) => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);
const LANGUAGE_STORAGE_KEY = 'pine_language';

// Internal locale dictionaries ('en' is statically bundled at 0ms for '/'; other languages and domain packs load as lazy chunks <= 650 KB)
export type LocaleDomainPack = 'storefront' | 'seller' | 'guide' | 'admin-core' | 'admin-growth' | 'admin-ops' | 'admin-ops-b';
export const ALL_LOCALE_DOMAIN_PACKS: readonly LocaleDomainPack[] = [
  'storefront',
  'seller',
  'guide',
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
  const m = /\/(storefront|seller|guide|admin-core|admin-growth|admin-ops-b|admin-ops)-([a-z]{2,5})\.json$/i.exec(globPath);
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
  if (isGuideHost(h) || isGuidePathname(p)) {
    packs.push('guide');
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
          if (pack === 'storefront') {
            if (parsed.storefrontText) registerStorefrontPackTexts(cleanCode, parsed.storefrontText);
            if (parsed.supportCenter) registerSupportCenterPack(cleanCode, parsed.supportCenter);
          }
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
        if (pack === 'storefront') {
          if (dict.storefrontText) registerStorefrontPackTexts(cleanCode, dict.storefrontText);
          if (dict.supportCenter) registerSupportCenterPack(cleanCode, dict.supportCenter);
        }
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

/** Synchronously checks whether the dictionary for a locale code is loaded in memory ('en' is always ready at 0ms). */
export function isLocaleChunkLoaded(code: string | null | undefined, packs?: readonly LocaleDomainPack[]): boolean {
  const cleanCode = String(code || DEFAULT_LANGUAGE).trim().toLowerCase().split(/[-_]/)[0] || DEFAULT_LANGUAGE;
  const baseOk = cleanCode === DEFAULT_LANGUAGE || Boolean(dictionaries[cleanCode]);
  if (!baseOk) return false;
  if (!packs || packs.length === 0) return true;
  return packs.every((pack) => loadedDomainPacks.has(`${pack}:${cleanCode}`) || !PACK_LOADERS[`${pack}:${cleanCode}`]);
}

let initialLocaleBootSettled = false;

/** Max wait time for loading a locale chunk during an in-app switch or Back/Forward on slow networks. */
export const IN_APP_LOCALE_SWITCH_TIMEOUT_MS = 8000;

/**
 * Waits for the initial locale chunk and required domain packs before the first React mount
 * (prevents default-language flash on /vi, /zh, /th, /lo, /ru and /seller, /admin portals).
 */
export async function ensureInitialLocaleReady(
  timeoutMs = 3500,
  overrides?: { pathname?: string; search?: string; hostname?: string }
): Promise<boolean> {
  const targetLang = detectInitialLanguage(overrides);
  const reqPacks = resolveRequiredDomainPacks(overrides?.pathname, overrides?.hostname);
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
 * Resolves a nested translation value via dot notation: "checkout.shippingSectionTitle"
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
 * Pseudolocalization character transform map:
 * Expands text ~30% and adds international diacritics to test horizontal overflow and detect hardcoded strings.
 * Unicode escapes keep source ASCII-clean while producing identical accented pseudolocalization output.
 */
const PSEUDO_ACCENTS: Record<string, string> = {
  a: '\u00e1', b: 'ḅ', c: 'ç', d: '\u0111', e: '\u00e9', f: 'ƒ', g: 'ğ', h: 'ĥ',
  i: '\u00ed', j: 'ĵ', k: 'ķ', l: 'ł', m: 'ḿ', n: 'ñ', o: '\u00f3', p: 'ƥ',
  q: 'ʠ', r: 'ř', s: 'š', t: 'ţ', u: '\u00fa', v: 'ṽ', w: 'ŵ', x: 'ẋ',
  y: '\u00fd', z: 'ž',
  A: '\u00c1', B: 'Ḅ', C: 'Ç', D: '\u0110', E: '\u00c9', F: 'Ƒ', G: 'Ğ', H: 'Ĥ',
  I: '\u00cd', J: 'Ĵ', K: 'Ķ', L: 'Ł', M: 'Ḿ', N: 'Ñ', O: '\u00d3', P: 'Ƥ',
  Q: 'Ǫ', R: 'Ř', S: 'Š', T: 'Ţ', U: '\u00da', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ',
  Y: '\u00dd', Z: 'Ž',
};

export function pseudolocalize(text: string): string {
  if (!text || typeof text !== 'string') return text;
  if (/^\s*$/.test(text) || /^https?:\/\//i.test(text) || text.startsWith('/')) return text;

  // Protect interpolation tokens and syntax tags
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
    // Double vowels to lengthen strings by ~30%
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
 * Interpolates variables ({name}, {count}) and auto-injects platform brand tokens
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
 * Detects an explicit language from the URL (?lang= or /en, /zh, /lo, /th, /ru, /vi prefix).
 * Returns null if the URL carries no explicit language directive.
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

// On browser startup, immediately trigger lazy chunk download if initial URL targets a non-default locale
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
 * Detects canonical Vietnamese-slug paths (without an /en/ prefix).
 * These paths historically identified Vietnamese-only slugs prior to URL-first EN default.
 */
export function isCanonicalVietnameseOnlyPath(pathname: string): boolean {
  const clean = String(pathname || '')
    .toLowerCase()
    .replace(/\/+$/, '') || '/';
  if (clean.startsWith('/chinh-sach-')) return true;
  return CANONICAL_VI_ONLY_PATHS.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

/**
 * Detects initial language using strict 100% URL-first resolution:
 * 1. Explicit URL query (?lang=...) or path prefix (/vi/, /en/, /zh/, /th/, /lo/, /ru/) always wins.
 * 2. All unprefixed paths (/, /store, /admin, /seller, /san-gia, /dieu-khoan, /chinh-sach-*...)
 *    ALWAYS default to English (DEFAULT_LANGUAGE = 'en') without passively reading/writing localStorage or cookies.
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

  // 1 & 2. Explicit URL query parameter or path prefix (/vi/, /en/, /zh/, /th/, /lo/, /ru/)
  const urlLang = detectExplicitLanguageFromUrl(pathname, search);
  if (urlLang) {
    if (!overrides) {
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.lang = urlLang;
      }
    }
    return urlLang;
  }

  // 3. Unprefixed URL without ?lang= -> strict URL-first English (zero passive localStorage/cookie writes)
  if (!overrides) {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = DEFAULT_LANGUAGE;
    }
  }
  return DEFAULT_LANGUAGE;
}

/**
 * Computes the canonical URL for the target language:
 * - English (en, default): strips locale prefix back to root path (/), preserving /en/admin if currently on /en/admin
 * - Other languages (vi, zh, th, lo, ru): applies /{lang} prefix (/vi/, /vi/store, /vi/seller, /vi/admin, /zh/, ...)
 */
export function resolveSyncedUrlForLanguage(currentHref: string, targetLang: string): string {
  const url = new URL(currentHref);

  // 1. Remove ?lang=... query parameter
  url.searchParams.delete('lang');

  // 2. Normalize clean path without legacy locale prefix
  const rawPath = url.pathname || '/';
  const hasExplicitEnPrefix = /^\/en(\/|$)/i.test(rawPath);
  let cleanPath = rawPath.replace(/^\/(vi|en|zh|lo|th|ru)(\/|$)/i, '/');
  if (!cleanPath.startsWith('/')) cleanPath = '/' + cleanPath;

  // 3. Apply canonical prefix for target language
  const normalizedTarget = String(targetLang || '').toLowerCase();
  if (normalizedTarget !== 'en' && ACTIVE_LANGUAGES.some((l) => l.code === normalizedTarget)) {
    url.pathname = cleanPath === '/' ? `/${normalizedTarget}/` : `/${normalizedTarget}${cleanPath}`;
  } else if (hasExplicitEnPrefix) {
    url.pathname = cleanPath === '/' ? '/en/' : `/en${cleanPath}`;
  } else {
    url.pathname = cleanPath; // Default English uses / or root path
  }

  return url.pathname + (url.search ? url.search : '') + (url.hash ? url.hash : '');
}

/**
 * Normalizes and syncs the browser URL with the active display language without reloading.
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

  // Subscribe to async dictionary chunk completion to re-render t() & Proxy immediately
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

  // Automatically refresh all translation strings & Proxy t.x.y whenever Admin updates Brand Name / AI Label / Core Unit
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
    // Accept any language in ACTIVE_LANGUAGES, falling back to DEFAULT_LANGUAGE ('en')
    const normalized = String(newLang || '').toLowerCase();
    const isValid = ACTIVE_LANGUAGES.some((l) => l.code === normalized);
    const targetLang = isValid ? normalized : DEFAULT_LANGUAGE;
    const commitLangSwitch = () => {
      const isSameLang = targetLang === languageRef.current;
      languageRef.current = targetLang;
      setLanguageState(targetLang);
      setIsLocaleReady(true);

      // Persist 1-year pine_lang_pref cookie & localStorage only when the user explicitly selects a language
      safeSetLanguageStorage(targetLang);
      safeSetLanguageCookie(targetLang);
      applyDocumentLocaleGuard(targetLang);

      // Normalize and synchronize the URL immediately without reloading the page
      syncUrlWithLanguage(targetLang);

      // If the user explicitly re-clicks the already active language (e.g. clicking "English" on /en/ after browser auto-translate mutated the DOM),
      // bump localeRenderNonce to force React to re-render a clean DOM tree in the active locale immediately.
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

  // Sync <html lang> and normalize the initial URL (?lang=en -> /en/, /vi/* -> /*) once on mount.
  // Strictly ignore cross-tab StorageEvent('pine_language'): background tabs (/en/admin, /en/*) must never
  // unilaterally switch languages or call syncUrlWithLanguage() to hijack another open tab's URL.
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

  // Resolve current language metadata (0ms instant sync from pendingLanguage / URL prefix /vi/, /en/, /zh/, /th/, /lo/, /ru/)
  const currentLanguageMeta = useMemo(() => {
    const urlExplicitLang =
      typeof window !== 'undefined'
        ? detectExplicitLanguageFromUrl(window.location?.pathname || '/', window.location?.search || '')
        : null;
    const effectiveDisplayLang = pendingLanguage || urlExplicitLang || language;
    return AVAILABLE_LANGUAGES.find((l) => l.code === effectiveDisplayLang) || AVAILABLE_LANGUAGES[0];
  }, [language, pendingLanguage, localeRenderNonce]);

  // Build universal translation function t()
  const translateFn = useCallback(
    (key: string, params?: Record<string, any>): string => {
      const activeDict = dictionaries[language] || dictionaries.en;
      // 1. Look up in the active language dictionary
      let val = getNestedValue(activeDict, key);

      // 2. If missing, fall back to English (system-wide default language)
      if (!val && language !== 'en') {
        val = getNestedValue(dictionaries.en, key);
      }

      // 3. If still missing, format a clean key fallback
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

  // Build recursive Proxy supporting both t('path') and t.section.key (with automatic brand token interpolation)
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
          // Handle property access such as t.nav, t.header, t.mall...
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

  // Locale-bound currency, date/time, and number formatting helpers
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
    // Safe fallback if rendered outside LanguageProvider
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
 * Static translation helper looking up dictionaries directly for non-hook contexts (such as React Class Component ErrorBoundary)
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

