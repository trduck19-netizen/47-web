import type { StoreProduct } from '../types/game';

export type SimilarMatchReason = 'same_game' | 'same_category' | 'same_type' | 'related_catalog';

export interface SimilarProductCandidate {
  product: StoreProduct;
  score: number;
  reason: SimilarMatchReason;
}

export interface FindSimilarProductsResult {
  items: SimilarProductCandidate[];
  directMatchCount: number;
  hasFallbackSuggestions: boolean;
}

function normalizeToken(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase();
}

/**
 * Pure ranking helper for "Tìm sản phẩm tương tự" / "Find Similar".
 * Excludes the source product itself, prioritizes same game / same category / same product type,
 * and falls back gracefully to related in-stock catalog items when category inventory is small.
 */
export function findSimilarProducts(
  source: StoreProduct | null | undefined,
  catalog: StoreProduct[],
  limit = 8
): FindSimilarProductsResult {
  if (!source || !Array.isArray(catalog) || catalog.length === 0) {
    return { items: [], directMatchCount: 0, hasFallbackSuggestions: false };
  }

  const sourceId = String(source.id || '').trim();
  const excludedIds = new Set<string>();
  if (sourceId) excludedIds.add(sourceId);
  if (Array.isArray((source as any).packages)) {
    for (const pkg of (source as any).packages) {
      const pid = String(pkg?.id || '').trim();
      if (pid) excludedIds.add(pid);
    }
  }
  const sourceGameSlug = normalizeToken(source.game_slug);
  const sourceCategory = normalizeToken(source.category);
  const sourceType = normalizeToken((source as any).product_type || 'digital');
  const sourceBrand = normalizeToken((source as any).brand || source.game_name);
  const sourceSellerId = normalizeToken((source as any).seller_id);
  const sourcePrice = Math.max(0, Number(source.current_price || 0));

  const seenIds = new Set<string>();
  const directMatches: SimilarProductCandidate[] = [];
  const relatedCandidates: SimilarProductCandidate[] = [];

  for (const candidate of catalog) {
    if (!candidate) continue;
    if (
      (candidate as any).is_active === false ||
      (candidate as any).is_active === 0 ||
      (candidate as any).is_active === '0'
    ) {
      continue;
    }
    const candId = String(candidate.id || '').trim();
    if (!candId || excludedIds.has(candId) || seenIds.has(candId)) continue;
    // Also exclude if candidate is a grouped product whose packages overlap the source ID
    if (
      sourceId &&
      Array.isArray((candidate as any).packages) &&
      (candidate as any).packages.some((pkg: any) => String(pkg?.id || '').trim() === sourceId)
    ) {
      continue;
    }
    seenIds.add(candId);

    const candGameSlug = normalizeToken(candidate.game_slug);
    const candCategory = normalizeToken(candidate.category);
    const candType = normalizeToken((candidate as any).product_type || 'digital');
    const candBrand = normalizeToken((candidate as any).brand || candidate.game_name);
    const candSellerId = normalizeToken((candidate as any).seller_id);
    const candPrice = Math.max(0, Number(candidate.current_price || 0));
    const inStock = Number(candidate.stock_quantity ?? 0) > 0;

    let score = 0;
    let reason: SimilarMatchReason = 'related_catalog';

    const sameGame = Boolean(sourceGameSlug && candGameSlug && sourceGameSlug === candGameSlug);
    const sameCategory = Boolean(sourceCategory && candCategory && sourceCategory === candCategory);
    const sameType = Boolean(sourceType && candType && sourceType === candType);
    const sameBrand = Boolean(sourceBrand && candBrand && sourceBrand === candBrand);
    const sameSeller = Boolean(sourceSellerId && candSellerId && sourceSellerId === candSellerId);

    if (sameGame) {
      score += 50;
      reason = 'same_game';
    }
    if (sameCategory) {
      score += 35;
      if (reason === 'related_catalog') reason = 'same_category';
    }
    if (sameType) {
      score += 15;
      if (reason === 'related_catalog') reason = 'same_type';
    }
    if (sameBrand) score += 10;
    if (sameSeller) score += 8;
    if (sourcePrice > 0 && candPrice > 0) {
      const ratio = Math.max(sourcePrice, candPrice) / Math.max(1, Math.min(sourcePrice, candPrice));
      if (ratio <= 2) score += 5;
    }
    if (inStock) score += 8;

    if (sameGame || sameCategory || sameType) {
      directMatches.push({ product: candidate, score, reason });
    } else {
      relatedCandidates.push({ product: candidate, score, reason: 'related_catalog' });
    }
  }

  const sortByScoreThenPrice = (a: SimilarProductCandidate, b: SimilarProductCandidate) => {
    if (b.score !== a.score) return b.score - a.score;
    const stockDiff = (Number(b.product.stock_quantity ?? 0) > 0 ? 1 : 0) - (Number(a.product.stock_quantity ?? 0) > 0 ? 1 : 0);
    if (stockDiff !== 0) return stockDiff;
    return Number(a.product.current_price || 0) - Number(b.product.current_price || 0);
  };

  directMatches.sort(sortByScoreThenPrice);
  relatedCandidates.sort(sortByScoreThenPrice);

  const safeLimit = Math.max(1, Math.min(20, Number(limit) || 8));
  const items: SimilarProductCandidate[] = directMatches.slice(0, safeLimit);
  let hasFallbackSuggestions = false;

  if (items.length < Math.min(4, safeLimit) && relatedCandidates.length > 0) {
    const remainingSlots = Math.min(4, safeLimit) - items.length;
    const extras = relatedCandidates.slice(0, remainingSlots);
    if (extras.length > 0) {
      items.push(...extras);
      hasFallbackSuggestions = true;
    }
  }

  return {
    items,
    directMatchCount: directMatches.length,
    hasFallbackSuggestions,
  };
}
