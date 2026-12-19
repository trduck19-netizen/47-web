import type { StoreProduct } from '../types/game';
import { isExternalLinkProduct } from './externalLinkClassifier';

export const HERO_ROTATION_WINDOW_MS = 5 * 60 * 1000;
export const HERO_MIN_REPUTATION_SCORE = 85;
export const HERO_TRUSTED_PRODUCT_LIMIT = 2;

export interface HeroShopRiskEntry {
  risk_tier?: string | null;
  hard_blocked?: boolean | null;
}

export type HeroShopRiskMap = Record<string, HeroShopRiskEntry | undefined>;

export interface LegacyHeroSectionFields {
  image_url?: string | null;
  badge_vi?: string | null;
  badge_en?: string | null;
  title_vi?: string | null;
  title_en?: string | null;
}

const SYNTHETIC_DUMMY_TITLE_RE = /^(test|demo|sample)(\s*\d*)?$/i;
const SYNTHETIC_PREFIX_RE = /^(probe_|zzz_|xyz_|__test_verify__|test_verify_)/i;
const DISALLOWED_RISK_TIERS = new Set(['MEDIUM', 'HIGH', 'BLOCKED']);

/**
 * Compute the current 5-minute rotation window bucket from wall-clock epoch ms.
 */
export function getHeroRotationBucket(nowMs: number = Date.now()): number {
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
  return Math.floor(safeNow / HERO_ROTATION_WINDOW_MS);
}

/**
 * Compute milliseconds until the next 5-minute rotation boundary.
 */
export function getMsUntilNextHeroRotation(nowMs: number = Date.now()): number {
  const safeNow = Number.isFinite(nowMs) && nowMs >= 0 ? nowMs : 0;
  const remainder = safeNow % HERO_ROTATION_WINDOW_MS;
  return Math.max(1000, HERO_ROTATION_WINDOW_MS - remainder);
}

/**
 * Detect stale legacy 50%-promo / purple hero overrides that may remain in cached D1 rows.
 */
export function isLegacyHeroPromoOverride(section?: LegacyHeroSectionFields | null): boolean {
  if (!section) return false;
  const imageUrl = String(section.image_url || '');
  const badgeVi = String(section.badge_vi || '');
  const badgeEn = String(section.badge_en || '');
  const titleVi = String(section.title_vi || '');
  const titleEn = String(section.title_en || '');

  if (imageUrl.includes('sec_main_hero_banner_real_e2e_v1')) return true;
  if (/50\s*%/i.test(badgeVi) || /50\s*%/i.test(badgeEn)) return true;
  if (/50\s*%/i.test(titleVi) && /universal mall|mall/i.test(titleVi)) return true;
  if (/50\s*%\s*off/i.test(titleEn)) return true;
  return false;
}

/**
 * Determine whether a store product qualifies as a high-trust product for the main hero banner.
 * Fails closed when seller reputation score is missing (unless official store).
 */
export function isHighTrustHeroProduct(
  product: StoreProduct | null | undefined,
  riskMap?: HeroShopRiskMap,
  isExternalFn: (p: StoreProduct) => boolean = isExternalLinkProduct
): boolean {
  if (!product || !product.id) return false;
  const id = String(product.id).trim();
  const title = String(product.title || '').trim();
  if (!id || !title) return false;

  if (SYNTHETIC_DUMMY_TITLE_RE.test(title) || SYNTHETIC_PREFIX_RE.test(id) || SYNTHETIC_PREFIX_RE.test(title)) {
    return false;
  }

  const rawActive: unknown = product.is_active;
  if (rawActive === false || rawActive === 0 || rawActive === '0') {
    return false;
  }

  if (Number(product.stock_quantity ?? 0) <= 0) {
    return false;
  }

  if (isExternalFn(product)) {
    return false;
  }

  const sellerStatus = String((product as { seller_status?: string | null }).seller_status || '').trim().toUpperCase();
  if (sellerStatus && sellerStatus !== 'ACTIVE') {
    return false;
  }

  const sellerId = String((product as { seller_id?: string | null; sellerId?: string | null }).seller_id || (product as { sellerId?: string | null }).sellerId || '').trim();
  if (sellerId && sellerId !== 'admin_store' && riskMap) {
    const risk = riskMap[sellerId];
    if (risk) {
      if (risk.hard_blocked) return false;
      const tier = String(risk.risk_tier || '').trim().toUpperCase();
      if (DISALLOWED_RISK_TIERS.has(tier)) return false;
    }
  }

  const isOfficial = Boolean((product as { is_official?: boolean | null }).is_official);
  if (isOfficial) {
    return true;
  }

  const isVerified = Boolean((product as { seller_verified?: boolean | null }).seller_verified);
  if (!isVerified) {
    return false;
  }

  const rawRep = product.seller_reputation_score;
  if (typeof rawRep !== 'number' || !Number.isFinite(rawRep)) {
    return false;
  }

  return rawRep >= HERO_MIN_REPUTATION_SCORE;
}

/**
 * Non-cryptographic deterministic PRNG strictly for UI hero showcase ordering.
 */
function createSeededRng(seed: number): () => number {
  let state = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffleIds(ids: string[], bucket: number): string[] {
  const arr = [...ids].sort();
  const rng = createSeededRng(Math.imul(bucket | 0, 2654435761) ^ arr.length);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function pickIdsForBucket(sortedIds: string[], bucket: number, limit: number): string[] {
  if (sortedIds.length <= limit) {
    return deterministicShuffleIds(sortedIds, bucket);
  }
  const shuffled = deterministicShuffleIds(sortedIds, bucket);
  return shuffled.slice(0, limit);
}

/**
 * Select up to `limit` unique high-trust products deterministically for a given 5-minute bucket.
 * When at least 4 eligible products exist, ensures the selected set differs from the previous bucket.
 */
export function selectTrustedHeroProducts(
  products: StoreProduct[] | null | undefined,
  options: {
    bucket: number;
    riskMap?: HeroShopRiskMap;
    limit?: number;
    isExternalFn?: (p: StoreProduct) => boolean;
  }
): StoreProduct[] {
  if (!Array.isArray(products) || products.length === 0) return [];
  const limit = Math.max(0, Math.floor(options.limit ?? HERO_TRUSTED_PRODUCT_LIMIT));
  if (limit === 0) return [];

  const isExternalFn = options.isExternalFn ?? isExternalLinkProduct;
  const byId = new Map<string, StoreProduct>();
  for (const prod of products) {
    if (!isHighTrustHeroProduct(prod, options.riskMap, isExternalFn)) continue;
    const id = String(prod.id).trim();
    if (!byId.has(id)) {
      byId.set(id, prod);
    }
  }

  const eligibleIds = Array.from(byId.keys()).sort();
  if (eligibleIds.length === 0) return [];

  let pickedIds = pickIdsForBucket(eligibleIds, options.bucket, limit);

  if (eligibleIds.length >= limit * 2) {
    const prevIds = new Set(pickIdsForBucket(eligibleIds, options.bucket - 1, limit));
    const isSameSet = pickedIds.every((id) => prevIds.has(id));
    if (isSameSet) {
      const rotated = deterministicShuffleIds(eligibleIds, options.bucket + 7919);
      const freshPick = rotated.filter((id) => !prevIds.has(id)).slice(0, limit);
      if (freshPick.length === limit) {
        pickedIds = freshPick;
      } else {
        pickedIds = rotated.slice(0, limit);
      }
    }
  } else if (eligibleIds.length === 3 && limit === 2) {
    const prevIds = new Set(pickIdsForBucket(eligibleIds, options.bucket - 1, limit));
    if (pickedIds.every((id) => prevIds.has(id))) {
      const outsider = eligibleIds.find((id) => !prevIds.has(id));
      if (outsider) {
        pickedIds = [outsider, pickedIds[0]];
      }
    }
  }

  return pickedIds.map((id) => byId.get(id)).filter((p): p is StoreProduct => Boolean(p));
}
