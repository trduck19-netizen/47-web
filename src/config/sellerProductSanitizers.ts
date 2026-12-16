import {
  DIGITAL_CATEGORY_LABELS_EN,
  resolveCanonicalDigitalCategory,
  type DigitalCategorySlug,
} from './digitalCategories';

export const MAX_PRODUCT_IMAGES = 10;

export interface BackendIndustryMeta {
  id: string;
  labelVi: string;
  defaultProductType: 'physical' | 'digital';
}

const PHYSICAL_LABELS_VI: Readonly<Record<string, string>> = {
  fashion: 'Thời Trang & Phụ Kiện',
  beauty: 'Mỹ Phẩm & Chăm Sóc Cá Nhân',
  tech: 'Thiết Bị Số, Điện Tử & Phụ Kiện',
  home_living: 'Nhà Cửa, Đời Sống & Gia Dụng',
  food_grocery: 'Thực Phẩm, Đồ Uống & Đặc Sản',
  other: 'Ngành Hàng Đa Dạng Khác',
};

export function resolveBackendIndustryMeta(raw?: string | null): BackendIndustryMeta {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean && PHYSICAL_LABELS_VI[clean]) {
    return { id: clean, labelVi: PHYSICAL_LABELS_VI[clean], defaultProductType: 'physical' };
  }
  const canonical: DigitalCategorySlug = resolveCanonicalDigitalCategory(clean) || 'software-keys';
  return { id: canonical, labelVi: DIGITAL_CATEGORY_LABELS_EN[canonical], defaultProductType: 'digital' };
}

export function isSafeMediaItemUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text')) {
    return null;
  }
  if (
    trimmed.startsWith('/api/product-media/') ||
    trimmed.startsWith('/api/homepage-images/') ||
    trimmed.startsWith('/images/') ||
    trimmed.startsWith('/game_icons/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    lower.startsWith('data:image/')
  ) {
    return trimmed;
  }
  return null;
}

export function sanitizeProductImagesList(
  rawImages: unknown,
  fallbackCoverUrl?: string | null,
  maxImages: number = MAX_PRODUCT_IMAGES
): { ok: boolean; images: string[]; error?: string; code?: string } {
  const effectiveMax = Math.max(
    1,
    Math.min(MAX_PRODUCT_IMAGES, Math.round(Number(maxImages) || MAX_PRODUCT_IMAGES))
  );
  let arr: unknown[] = [];
  if (Array.isArray(rawImages)) {
    arr = rawImages;
  } else if (typeof rawImages === 'string' && rawImages.trim()) {
    try {
      const parsed = JSON.parse(rawImages);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      arr = [rawImages];
    }
  }

  if (arr.length > effectiveMax) {
    if (effectiveMax >= MAX_PRODUCT_IMAGES) {
      return {
        ok: false,
        images: [],
        error: `Mỗi sản phẩm chỉ được đăng tối đa ${MAX_PRODUCT_IMAGES} ảnh (hiện gửi ${arr.length} ảnh).`,
        code: 'MAX_10_IMAGES_EXCEEDED',
      };
    }
    return {
      ok: false,
      images: [],
      error: `Mỗi sản phẩm hiện chỉ được đăng tối đa ${effectiveMax} ảnh theo hạn mức gian hàng (hiện gửi ${arr.length} ảnh).`,
      code: 'MAX_IMAGES_EXCEEDED',
    };
  }

  const dedup: string[] = [];
  for (const item of arr) {
    const clean = isSafeMediaItemUrl(item);
    if (clean && !dedup.includes(clean)) {
      dedup.push(clean);
    }
  }

  if (dedup.length === 0 && fallbackCoverUrl) {
    const fb = isSafeMediaItemUrl(fallbackCoverUrl);
    if (fb) dedup.push(fb);
  }

  return { ok: true, images: dedup.slice(0, effectiveMax) };
}

export interface ProductSpecItem {
  label: string;
  value: string;
}

export interface ProductVariantItem {
  id: string;
  name: string;
  price_core: number;
  original_price_core?: number | null;
  stock_quantity?: number;
  sku?: string;
}

export function parseSafeJsonArray<T = any>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch {}
  }
  return [];
}

export function sanitizeProductSpecs(raw: unknown): ProductSpecItem[] {
  const arr = parseSafeJsonArray<any>(raw);
  const out: ProductSpecItem[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || item.key || '').trim().slice(0, 60);
    const value = String(item.value || '').trim().slice(0, 200);
    if (label && value) {
      out.push({ label, value });
    }
    if (out.length >= 15) break;
  }
  return out;
}

export function sanitizeProductVariants(raw: unknown, defaultPriceCore: number): ProductVariantItem[] {
  if (typeof raw === 'string' && raw.trim() && !raw.trim().startsWith('[')) {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((name, idx) => ({
        id: `var_${idx + 1}`,
        name: name.slice(0, 60),
        price_core: Math.max(1, Math.round(defaultPriceCore)),
        stock_quantity: 10,
      }));
  }

  const arr = parseSafeJsonArray<any>(raw);
  const out: ProductVariantItem[] = [];
  for (let i = 0; i < arr.length && out.length < 20; i++) {
    const item = arr[i];
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || item.title || '').trim().slice(0, 60);
    if (!name) continue;
    const price = parseInt(item.price_core ?? item.price ?? defaultPriceCore, 10);
    const origPrice = item.original_price_core ? parseInt(item.original_price_core, 10) : null;
    const stock = item.stock_quantity !== undefined ? Math.max(0, parseInt(item.stock_quantity, 10) || 0) : undefined;
    const sku = item.sku ? String(item.sku).trim().slice(0, 40) : undefined;
    out.push({
      id: String(item.id || `var_${i + 1}`).slice(0, 40),
      name,
      price_core: Number.isFinite(price) && price > 0 ? price : Math.max(1, Math.round(defaultPriceCore)),
      ...(origPrice && origPrice > 0 ? { original_price_core: origPrice } : {}),
      ...(stock !== undefined ? { stock_quantity: stock } : {}),
      ...(sku ? { sku } : {}),
    });
  }
  return out;
}

export function resolveSellerProductStockCount(product: {
  fulfillment_mode?: string | null;
  product_type?: string | null;
  stock_quantity?: number | null;
  in_stock_count?: number | null;
}): number {
  const fMode = String(
    product?.fulfillment_mode || (String(product?.product_type || '').toLowerCase() === 'physical' ? 'SHIPPING' : 'AUTO_VAULT')
  ).toUpperCase();
  const usesDirectQty = fMode === 'SHIPPING' || fMode === 'MANUAL_SERVICE';
  return usesDirectQty
    ? Math.max(0, Number(product?.stock_quantity ?? 0))
    : Math.max(0, Number(product?.in_stock_count ?? 0));
}
