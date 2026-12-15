const INVALID_TOKENS = new Set(['', 'undefined', 'null', 'nan', 'false']);

export const PHYSICAL_DEFAULT_IMAGE_BASE = '/game_icons/physical-default.webp';
export const PHYSICAL_DEFAULT_IMAGE_URL = '/game_icons/physical-default.webp?v=2';

/**
 * Chuẩn hóa URL ảnh mặc định hàng vật lý kèm ?v=2 để vượt qua HTTP immutable disk cache cũ
 * từ trước commit 6b8c654 (khi file chưa tồn tại và trả SPA HTML).
 */
export function normalizePhysicalDefaultUrl(url: string): string {
  if (url === PHYSICAL_DEFAULT_IMAGE_BASE) {
    return PHYSICAL_DEFAULT_IMAGE_URL;
  }
  return url;
}

/**
 * Loại bỏ các URL rỗng hoặc bị dựng sai từ giá trị undefined/null
 * (ví dụ `/game_icons/undefined.webp`).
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

/**
 * Chỉ dựng `/game_icons/${slug}.webp` khi slug là chuỗi hợp lệ;
 * ngược lại trả trực tiếp fallback để không bao giờ phát sinh URL chứa "undefined".
 */
export function safeGameIconUrl(
  slug?: string | null,
  fallback: string = '/package-placeholder.svg'
): string {
  if (typeof slug !== 'string') return fallback;
  const clean = slug.trim();
  const lowerClean = clean.toLowerCase();
  if (!clean || INVALID_TOKENS.has(lowerClean) || lowerClean === 'universal-digital' || lowerClean === 'digital_service') {
    return fallback;
  }
  return `/game_icons/${clean}.webp`;
}

const EXTERNAL_APPLE_ICON_HOST_RE = /^https?:\/\/is\d+-ssl\.mzstatic\.com\//i;

/**
 * Gắn ảnh dự phòng chống lặp vô hạn (idempotent) cho thẻ <img> khi ảnh nguồn lỗi mạng/404.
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
 * Chuẩn hóa icon game:
 * - Nếu icon_url trỏ CDN ngoài Apple (mzstatic.com) mà có slug hợp lệ -> ưu tiên `/game_icons/<slug>.webp` nội bộ.
 * - Ngược lại dùng URL đã làm sạch hoặc `safeGameIconUrl(slug, fallback)`.
 */
export function resolveGameIconUrl(
  iconUrl?: string | null,
  slug?: string | null,
  fallback: string = '/package-placeholder.svg'
): string {
  const cleanUrl = sanitizeImageUrl(iconUrl);
  const cleanSlug = typeof slug === 'string' ? slug.trim() : '';
  if (
    cleanUrl &&
    EXTERNAL_APPLE_ICON_HOST_RE.test(cleanUrl) &&
    cleanSlug &&
    !INVALID_TOKENS.has(cleanSlug.toLowerCase())
  ) {
    return `/game_icons/${cleanSlug}.webp`;
  }
  return cleanUrl || safeGameIconUrl(cleanSlug, fallback);
}

/**
 * Phân giải ảnh bìa chuẩn cho mọi object sản phẩm (từ sync-lite, /api/products, hoặc localStorage).
 * Ưu tiên ảnh thật đã làm sạch -> fallback `/game_icons/physical-default.webp?v=2` cho hàng vật lý -> safeGameIconUrl.
 */
export function resolveProductCoverImage(
  product: any,
  fallback: string = '/package-placeholder.svg'
): string {
  if (!product || typeof product !== 'object') return fallback;

  const isPhysical = product.product_type === 'physical';
  const cleanGameSlug = typeof product.game_slug === 'string' ? product.game_slug.trim() : '';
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
        !INVALID_TOKENS.has(cleanGameSlug.toLowerCase())
      ) {
        return `/game_icons/${cleanGameSlug}.webp`;
      }
      return clean;
    }
  }

  if (isPhysical) {
    return PHYSICAL_DEFAULT_IMAGE_URL;
  }

  return safeGameIconUrl(product.game_slug, fallback);
}
