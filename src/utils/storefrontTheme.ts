import { broadcastCrossTabEvent, subscribeCrossTabEvents } from './crossTabSync';

export type StorefrontTheme = 'light' | 'dark';

export const STOREFRONT_THEME_STORAGE_KEY = 'wcg_shopee_theme';
export const LEGACY_STOREFRONT_THEME_STORAGE_KEY = 'pine_shopee_theme';
export const STOREFRONT_THEME_EVENT = 'pine_storefront_theme_changed';
export const DEFAULT_STOREFRONT_THEME: StorefrontTheme = 'light';

/**
 * Single Source of Truth for Storefront & Seller Portal theme preference.
 * - Strictly locale-agnostic: '/', '/en/', '/zh/', '/lo/', '/th/', '/ru/' ALL resolve to 'light' by default.
 * - Returns 'dark' ONLY when the user has explicitly stored 'dark'.
 * - Safe in restricted storage contexts (never throws if localStorage is blocked).
 */
export function readStorefrontThemePreference(): StorefrontTheme {
  if (typeof window === 'undefined') return DEFAULT_STOREFRONT_THEME;
  try {
    const primary = window.localStorage?.getItem(STOREFRONT_THEME_STORAGE_KEY);
    if (primary === 'dark') return 'dark';
    if (primary === 'light') return 'light';
    const legacy = window.localStorage?.getItem(LEGACY_STOREFRONT_THEME_STORAGE_KEY);
    if (legacy === 'dark') return 'dark';
    if (legacy === 'light') return 'light';
  } catch {
    // Ignore storage access errors in privacy-hardened browsers
  }
  return DEFAULT_STOREFRONT_THEME;
}

/**
 * Synchronously reflects Storefront theme onto <html> classList, inline color-scheme,
 * and <meta name="color-scheme"> so CSS tokens, Tailwind `dark:` variants, and native UI never diverge.
 */
export function applyStorefrontThemeToDocument(theme: StorefrontTheme): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const html = document.documentElement;
  if (theme === 'dark') {
    html.classList.add('dark');
    html.classList.remove('light');
  } else {
    html.classList.remove('dark');
    html.classList.add('light');
  }
  html.style.colorScheme = theme;
  let meta = document.querySelector('meta[name="color-scheme"]') as HTMLMetaElement | null;
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.appendChild(meta);
  }
  if (meta) {
    meta.setAttribute('content', theme);
  }
}

/**
 * Persists an explicit user theme selection across both keys, applies it immediately to the DOM
 * (even when storage is unavailable), notifies same-tab listeners, and broadcasts cross-tab.
 */
export function persistStorefrontTheme(theme: StorefrontTheme): void {
  applyStorefrontThemeToDocument(theme);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(STOREFRONT_THEME_STORAGE_KEY, theme);
    window.localStorage?.setItem(LEGACY_STOREFRONT_THEME_STORAGE_KEY, theme);
  } catch {
    // Still apply theme even when storage write is blocked
  }
  try {
    window.dispatchEvent(new CustomEvent(STOREFRONT_THEME_EVENT, { detail: { theme } }));
  } catch {}
  broadcastCrossTabEvent('THEME_UPDATED', { theme });
}

/**
 * Keeps every open storefront/seller tab and same-tab surface (App.tsx, UniversalMallView, SellerPortalApp)
 * synchronized whenever the user changes theme on any locale.
 */
export function subscribeStorefrontThemeChanges(onChange: (theme: StorefrontTheme) => void): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleSameTab = (ev: Event) => {
    const next = (ev as CustomEvent<{ theme?: string }>)?.detail?.theme;
    if (next === 'light' || next === 'dark') {
      onChange(next);
    }
  };

  const handleStorage = (ev: StorageEvent) => {
    // Non-null 'light'/'dark' writes on wcg_shopee_theme/pine_shopee_theme are already dispatched
    // by subscribeCrossTabEvents below; handle explicit key removal or cross-tab localStorage.clear() here.
    if (
      ev.newValue === null &&
      (ev.key === null || ev.key === STOREFRONT_THEME_STORAGE_KEY || ev.key === LEGACY_STOREFRONT_THEME_STORAGE_KEY)
    ) {
      onChange(readStorefrontThemePreference());
    }
  };

  const unsubCrossTab = subscribeCrossTabEvents((ev) => {
    if (ev.type === 'THEME_UPDATED' && (ev.theme === 'light' || ev.theme === 'dark')) {
      onChange(ev.theme);
    }
  });

  window.addEventListener(STOREFRONT_THEME_EVENT, handleSameTab);
  window.addEventListener('storage', handleStorage);

  return () => {
    window.removeEventListener(STOREFRONT_THEME_EVENT, handleSameTab);
    window.removeEventListener('storage', handleStorage);
    unsubCrossTab();
  };
}
