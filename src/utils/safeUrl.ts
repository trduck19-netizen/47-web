/**
 * Strict navigation / href protocol sanitizer (Wave P2 MEDIUM #16).
 * Allows only `https:`, `http:`, single-slash relative paths (`/foo`, `/`), and hash anchors (`#section`).
 * Rejects `javascript:`, `vbscript:`, `data:`, and protocol-relative `//evil.com`.
 */
export function sanitizeSafeNavUrl(raw: unknown): string | null {
  const url = String(raw || '').trim();
  if (!url) return null;
  if (url.startsWith('//')) return null;
  if (url.startsWith('#')) return url;
  if (url === '/' || /^\/[^/]/.test(url)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return url;
    }
    return null;
  } catch {
    return null;
  }
}
