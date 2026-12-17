/**
 * Centralized HTML Security Header Policy for Universal Mall Edge Worker
 *
 * Ensures every HTML response constructed by functions/_worker.ts receives
 * single-valued security headers via Headers.set():
 * - Standard storefront & admin HTML: strict anti-framing (X-Frame-Options: DENY,
 *   frame-ancestors 'none'), CSP compatible with Turnstile + Google OAuth + blob workers (system fonts only, no remote webfont origins),
 *   COOP same-origin-allow-popups, hostname-scoped HSTS (no includeSubDomains/preload).
 * - Approved /sync-bridge iframe route: preserves a single iframe-allowing CSP for the
 *   two official Universal Mall origins and removes X-Frame-Options.
 * - Storefront Telegram Mini App routes (/gian-hang/* & /en/gian-hang/* on non-admin hosts):
 *   allows Telegram Web framing (web.telegram.org, webk.telegram.org, webz.telegram.org)
 *   and removes X-Frame-Options while keeping strict anti-framing on all other routes.
 */

export const STANDARD_HTML_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://accounts.google.com https://apis.google.com; " +
  "worker-src 'self' blob:; " +
  "style-src 'self' 'unsafe-inline' https://accounts.google.com; " +
  "font-src 'self' data:; " +
  "img-src 'self' data: blob: https:; " +
  "media-src 'self' https://d8j0ntlcm91z4.cloudfront.net; " +
  "connect-src 'self' https://universal-mall-shop.pages.dev https://admin-universal-mall.pages.dev https://challenges.cloudflare.com https://accounts.google.com https://apis.google.com https://api.dicebear.com; " +
  "frame-src 'self' https://challenges.cloudflare.com https://accounts.google.com https://www.youtube-nocookie.com https://universal-mall-shop.pages.dev https://admin-universal-mall.pages.dev; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "frame-ancestors 'none';";

export const TELEGRAM_MINIAPP_STORE_HTML_CSP = STANDARD_HTML_CSP.replace(
  "frame-ancestors 'none';",
  "frame-ancestors 'self' https://web.telegram.org https://webk.telegram.org https://webz.telegram.org;"
);

export const SYNC_BRIDGE_HTML_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline'; " +
  "style-src 'self'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "frame-ancestors 'self' https://universal-mall-shop.pages.dev https://admin-universal-mall.pages.dev;";

export const UNSUBSCRIBE_HTML_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none';";

export const HTML_PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=()';
export const HTML_REFERRER_POLICY = 'strict-origin-when-cross-origin';
export const HTML_COOP_POLICY = 'same-origin-allow-popups';
export const HTML_HSTS_HOSTNAME_SCOPED = 'max-age=31536000';

export function isSyncBridgePathname(pathname: string): boolean {
  const clean = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  return clean === '/sync-bridge' || clean === '/sync-bridge.html' || clean.startsWith('/sync-bridge/');
}

export function isUnsubscribeHtmlPathname(pathname: string): boolean {
  const clean = (pathname || '/').toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  return clean === '/api/notifications/unsubscribe';
}

export function isTelegramMiniAppStorePathname(pathname: string): boolean {
  const clean = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  return /^(?:\/(?:en|vi|zh|th|lo|ru))?\/gian-hang\//.test(clean);
}

/**
 * Apply canonical HTML security headers onto a Headers instance using Headers.set().
 * Only operates on responses carrying a text/html content-type (or when force=true).
 */
export function applyHtmlSecurityHeaders(
  headers: Headers,
  pathname: string,
  requestUrl?: URL | string,
  options?: { force?: boolean }
): boolean {
  const contentType = (headers.get('content-type') || '').toLowerCase();
  if (!options?.force && !contentType.includes('text/html')) {
    return false;
  }

  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', HTML_REFERRER_POLICY);
  headers.set('Permissions-Policy', HTML_PERMISSIONS_POLICY);

  let isHttps = false;
  let isAdminHost = false;
  if (requestUrl) {
    try {
      const parsed = typeof requestUrl === 'string' ? new URL(requestUrl) : requestUrl;
      isHttps = parsed.protocol === 'https:';
      const hostLower = parsed.hostname.toLowerCase();
      isAdminHost =
        hostLower.includes('admin-universal-mall') ||
        hostLower.includes('admin-code-game-shop') ||
        hostLower.includes('admin-test-code-game-shop') ||
        hostLower.startsWith('admin.');
    } catch {}
  }
  if (isHttps) {
    headers.set('Strict-Transport-Security', HTML_HSTS_HOSTNAME_SCOPED);
  }

  if (isSyncBridgePathname(pathname)) {
    headers.delete('X-Frame-Options');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Content-Security-Policy', SYNC_BRIDGE_HTML_CSP);
  } else if (isUnsubscribeHtmlPathname(pathname)) {
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Content-Security-Policy', UNSUBSCRIBE_HTML_CSP);
  } else if (!isAdminHost && isTelegramMiniAppStorePathname(pathname)) {
    headers.delete('X-Frame-Options');
    headers.set('Cross-Origin-Opener-Policy', HTML_COOP_POLICY);
    headers.set('Content-Security-Policy', TELEGRAM_MINIAPP_STORE_HTML_CSP);
  } else {
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Cross-Origin-Opener-Policy', HTML_COOP_POLICY);
    headers.set('Content-Security-Policy', STANDARD_HTML_CSP);
  }

  return true;
}
