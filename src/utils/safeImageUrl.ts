const INVALID_TOKENS = new Set(['', 'undefined', 'null', 'nan', 'false']);

export const PHYSICAL_DEFAULT_IMAGE_BASE = '/game_icons/physical-default.webp';
export const PHYSICAL_DEFAULT_IMAGE_URL = '/game_icons/physical-default.webp?v=2';

/**
 * Normalizes the default physical product image URL with ?v=2 to bypass legacy immutable HTTP disk cache
 * from before commit 6b8c654 (when the asset did not exist and fell back to SPA HTML).
 */
export function normalizePhysicalDefaultUrl(url: string): string {
  if (url === PHYSICAL_DEFAULT_IMAGE_BASE) {
    return PHYSICAL_DEFAULT_IMAGE_URL;
  }
  return url;
}

/**
 * Strips empty URLs or malformed URLs built from undefined/null values
 * (e.g. `/game_icons/undefined.webp`).
 */
export function sanitizeImageUrl(url?: string | null): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (INVALID_TOKENS.has(lower)) return '';
  if (
    lower.includes('/game_icons/undefined.webp') ||
    lower.includes('/game_icons/null.webp') ||
    lower.includes('/game_icons/.webp')
  ) {
    return '';
  }
  return normalizePhysicalDefaultUrl(trimmed);
}

const EXEMPT_GAME_ICON_SLUGS = new Set([
  'physical-default',
  'hiep-khach-hanh',
  'shadow-fight-4-arena-vtc-game',
]);

/**
 * Only constructs `/game_icons/${slug}.webp` for the 3 exempt commercial slugs that exist
 * in Cloudflare Pages static assets; otherwise returns `fallback` directly so browsers never
 * issue HTTP 410 Gone requests for retired legacy game icons.
 */
export function safeGameIconUrl(
  slug?: string | null,
  fallback: string = '/package-placeholder.svg'
): string {
  if (typeof slug !== 'string') return fallback;
  const clean = slug.trim();
  const lowerClean = clean.toLowerCase();
  if (!clean || INVALID_TOKENS.has(lowerClean) || !EXEMPT_GAME_ICON_SLUGS.has(lowerClean)) {
    return fallback;
  }
  return normalizePhysicalDefaultUrl(`/game_icons/${lowerClean}.webp`);
}

const EXTERNAL_APPLE_ICON_HOST_RE = /^https?:\/\/is\d+-ssl\.mzstatic\.com\//i;

/**
 * Idempotently attaches a fallback image on <img> elements when source loading fails (404/network error).
 */
export function applyImageFallback(
  img: HTMLImageElement,
  fallback: string = '/package-placeholder.svg'
): void {
  if (!img || img.dataset.fallbackApplied === '1') return;
  img.dataset.fallbackApplied = '1';
  img.removeAttribute('srcset');
  img.src = fallback;
}

/**
 * Normalizes game icon URLs:
 * - If icon_url points to external Apple CDN (mzstatic.com) and slug is one of the 3 exempt slugs -> prefer local `/game_icons/<slug>.webp`.
 * - Otherwise return the sanitized URL or `safeGameIconUrl(slug, fallback)`.
 */
export function resolveGameIconUrl(
  iconUrl?: string | null,
  slug?: string | null,
  fallback: string = '/package-placeholder.svg'
): string {
  const cleanUrl = sanitizeImageUrl(iconUrl);
  const cleanSlug = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (
    cleanUrl &&
    EXTERNAL_APPLE_ICON_HOST_RE.test(cleanUrl) &&
    cleanSlug &&
    EXEMPT_GAME_ICON_SLUGS.has(cleanSlug)
  ) {
    return normalizePhysicalDefaultUrl(`/game_icons/${cleanSlug}.webp`);
  }
  return cleanUrl || safeGameIconUrl(cleanSlug, fallback);
}

/**
 * Resolves the canonical cover image for any product object (from sync-lite, /api/products, or localStorage).
 * Prefers sanitized real image -> `/game_icons/physical-default.webp?v=2` for physical goods -> safeGameIconUrl.
 */
export function resolveProductCoverImage(
  product: any,
  fallback: string = '/package-placeholder.svg'
): string {
  if (!product || typeof product !== 'object') return fallback;

  const isPhysical = product.product_type === 'physical';
  const cleanGameSlug = typeof product.game_slug === 'string' ? product.game_slug.trim().toLowerCase() : '';
  const candidates = [
    product.cover_image_url,
    Array.isArray(product.product_images) ? product.product_images[0] : '',
    product.thumbnail_url,
    Array.isArray(product.images) ? product.images[0] : '',
    product.game_icon_url,
    product.icon_url,
    product.image_url,
  ];

  for (const candidate of candidates) {
    const clean = sanitizeImageUrl(candidate);
    if (clean) {
      const loweredClean = clean.toLowerCase();
      if (loweredClean.includes('/game_icons/universal-digital') || loweredClean.includes('/game_icons/digital_service')) {
        continue;
      }
      if (
        EXTERNAL_APPLE_ICON_HOST_RE.test(clean) &&
        cleanGameSlug &&
        EXEMPT_GAME_ICON_SLUGS.has(cleanGameSlug)
      ) {
        return normalizePhysicalDefaultUrl(`/game_icons/${cleanGameSlug}.webp`);
      }
      return clean;
    }
  }

  if (isPhysical) {
    return PHYSICAL_DEFAULT_IMAGE_URL;
  }

  return safeGameIconUrl(product.game_slug, fallback);
}
