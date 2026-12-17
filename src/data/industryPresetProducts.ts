import type { StoreProduct } from '../types/game';

/**
 * Multi-industry e-commerce preset product catalog.
 * Demo preset records have been cleared per owner policy.
 * The platform renders only real products stored in the D1 database.
 */

export const INDUSTRY_PRESET_PRODUCTS: Record<string, StoreProduct[]> = {
  fashion: [],
  beauty: [],
  tech: [],
  services: [],
  gaming: [],
};

/**
 * Return preset products by industry ID (always returns an empty array so live D1 catalog takes priority).
 */
export function getIndustryPresetProducts(industryId: string): StoreProduct[] {
  if (INDUSTRY_PRESET_PRODUCTS[industryId]) {
    return INDUSTRY_PRESET_PRODUCTS[industryId];
  }
  return INDUSTRY_PRESET_PRODUCTS['gaming'] || [];
}
