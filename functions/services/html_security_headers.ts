/**
 * Centralized HTML Security Header Policy for Universal Mall Edge Worker
 *
 * Ensures every HTML response constructed by functions/_worker.ts receives
 * single-valued security headers via Headers.set():
 * - Standard storefront & admin HTML: strict anti-framing (X-Frame-Options: DENY,
 *   frame-ancestors 'none'), CSP compatible with Turnstile + Google OAuth + fonts + blob workers,
 *   COOP same-origin-allow-popups, hostname-scoped HSTS (no includeSubDomains/preload).
 * - Approved /sync-bridge iframe route: preserves a single iframe-allowing CSP for the
 *   two official Universal Mall origins and removes X-Frame-Options.
 */

export const STANDARD_HTML_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://challenges.cloudflare.com https://accounts.google.com https://apis.google.com; " +
  "worker-src 'self' blob:; " +
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src 'self' https://fonts.gstatic.com data:; " +
  "img-src 'self' data: blob: https:; " +
  "connect-src 'self' https://universal-mall-shop.pages.dev https://admin-universal-mall.pages.dev https://challenges.cloudflare.com https://accounts.google.com https://apis.google.com https://api.dicebear.com https://my.sepay.vn; " +
  "frame-src 'self' https://challenges.cloudflare.com https://accounts.google.com https://universal-mall-shop.pages.dev https://admin-universal-mall.pages.dev; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "frame-ancestors 'none';";

export const SYNC_BRIDGE_HTML_CSP =
  "default-src 'self'; " +
  "script-src 'self' 'unsafe-inline'; " +
  "style-src 'self'; " +
  "object-src 'none'; " +
  "base-uri 'self'; " +
  "frame-ancestors 'self' https://universal-mall-shop.pages.dev https://admin-universal-mall.pages.dev http://localhost:* http://127.0.0.1:*;";

export const HTML_PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=()';
export const HTML_REFERRER_POLICY = 'strict-origin-when-cross-origin';
export const HTML_COOP_POLICY = 'same-origin-allow-popups';
export const HTML_HSTS_HOSTNAME_SCOPED = 'max-age=31536000';

export function isSyncBridgePathname(pathname: string): boolean {
  const clean = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/';
  return clean === '/sync-bridge' || clean === '/sync-bridge.html' || clean.startsWith('/sync-bridge/');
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
  if (requestUrl) {
    try {
      const parsed = typeof requestUrl === 'string' ? new URL(requestUrl) : requestUrl;
      isHttps = parsed.protocol === 'https:';
    } catch {}
  }
  if (isHttps) {
    headers.set('Strict-Transport-Security', HTML_HSTS_HOSTNAME_SCOPED);
  }

  if (isSyncBridgePathname(pathname)) {
    headers.delete('X-Frame-Options');
    headers.delete('Cross-Origin-Opener-Policy');
    headers.set('Content-Security-Policy', SYNC_BRIDGE_HTML_CSP);
  } else {
    headers.set('X-Frame-Options', 'DENY');
    headers.set('Cross-Origin-Opener-Policy', HTML_COOP_POLICY);
    headers.set('Content-Security-Policy', STANDARD_HTML_CSP);
  }

  return true;
}
