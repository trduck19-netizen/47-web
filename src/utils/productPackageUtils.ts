import type viLocale from '../locales/vi.json';
import { translateForLanguage } from '../context/LanguageContext';
import { normalizeAsciiLower } from './asciiNormalize';
import type {
  StoreProduct,
  UtilityProduct,
  ProductPackageVariant,
  GiveawayCampaign,
  GiveawayRewardPackage,
} from '../types/game';

type ProductPackageLocaleKey = keyof typeof viLocale.productPackage;

const SUPPORTED_PACKAGE_LANGS = new Set(['vi', 'en', 'zh', 'lo', 'th', 'ru']);

function normalizePackageLang(raw?: string | null): string | null {
  if (!raw) return null;
  const base = String(raw).trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_PACKAGE_LANGS.has(base) ? base : null;
}

function resolveActivePackageLang(langOverride?: string): string {
  const explicit = normalizePackageLang(langOverride);
  if (explicit) return explicit;
  if (typeof window !== 'undefined') {
    try {
      const pathMatch = /^\/(en|vi|zh|lo|th|ru)(?:\/|$)/i.exec(window.location.pathname || '');
      if (pathMatch) {
        const pathLang = normalizePackageLang(pathMatch[1]);
        if (pathLang) return pathLang;
      }
      const params = new URLSearchParams(window.location.search);
      const qLang = normalizePackageLang(params.get('lang'));
      if (qLang) return qLang;
    } catch {}
  }
  if (typeof document !== 'undefined' && document.documentElement?.lang) {
    const docLang = normalizePackageLang(document.documentElement.lang);
    if (docLang) return docLang;
  }
  return 'vi';
}

function pkgText(
  key: ProductPackageLocaleKey,
  params?: Record<string, string | number>,
  langOverride?: string
): string {
  const lang = resolveActivePackageLang(langOverride);
  return translateForLanguage(lang, `productPackage.${key}`, params);
}

const KNOWN_DEFAULT_NOTE_KEYS: Array<{
  key: ProductPackageLocaleKey;
  aliases: string[];
}> = [
  { key: 'standardProcessing', aliases: ['xu ly tieu chuan', 'standard processing'] },
  { key: 'official', aliases: ['chinh hang', 'official'] },
  { key: 'forAllMembers', aliases: ['danh cho tat ca thanh vien', 'for all members'] },
  { key: 'gameTopupPack', aliases: ['goi nap game', 'game top-up pack', 'pack'] },
  { key: 'instantAccountDelivery', aliases: ['giao tai khoan tu dong trong 0 giay', 'instant 0s account delivery'] },
  { key: 'forMembers', aliases: ['danh cho thanh vien', 'for members'] },
];

export function localizePackageNote(note?: string, langOverride?: string): string | undefined {
  if (!note) return note;
  const norm = normalizeAsciiLower(note);
  for (const entry of KNOWN_DEFAULT_NOTE_KEYS) {
    if (entry.aliases.includes(norm)) {
      return pkgText(entry.key, undefined, langOverride);
    }
  }
  return note;
}

/**
 * Returns the sub-package list for a product (StoreProduct or UtilityProduct).
 * If the product has no `packages` array yet, synthesizes a 100% backward-compatible default package.
 */
export function getProductPackages(
  product: StoreProduct | UtilityProduct,
  langOverride?: string
): ProductPackageVariant[] {
  if (!product) return [];

  if (Array.isArray(product.packages) && product.packages.length > 0) {
    return product.packages.map((pkg) => ({
      ...pkg,
      note: localizePackageNote(pkg.note, langOverride),
      first_purchase_enabled: pkg.first_purchase_enabled !== undefined ? pkg.first_purchase_enabled : (product as any).first_purchase_enabled,
      first_purchase_price: pkg.first_purchase_price !== undefined ? pkg.first_purchase_price : (product as any).first_purchase_price,
      first_purchase_max_price: pkg.first_purchase_max_price !== undefined ? pkg.first_purchase_max_price : (product as any).first_purchase_max_price,
    }));
  }

  // Multi-industry compatibility: convert SKU variants (Size, Color, Capacity...) into package options
  if (Array.isArray((product as any).variants) && (product as any).variants.length > 0) {
    return (product as any).variants.map((v: any, idx: number) => {
      const resolvedPrice = Number(v.price ?? v.price_core ?? product.current_price ?? 0);
      return {
        id: v.id || `${product.id}_var_${idx + 1}`,
        name: v.name,
        price: resolvedPrice,
        original_price: Number(v.original_price ?? v.original_price_core ?? resolvedPrice),
        stock_quantity: v.stock_quantity ?? product.stock_quantity ?? 0,
        sold_count: v.sold_count || 0,
        badge: v.attributes ? Object.values(v.attributes).join(' / ') : undefined,
        note: v.sku ? `SKU: ${v.sku}` : pkgText('official', undefined, langOverride),
        description: product.description,
        is_active: v.is_active !== false,
        sale_mode: 'normal',
        first_purchase_enabled: (product as any).first_purchase_enabled,
        first_purchase_price: (product as any).first_purchase_price,
        first_purchase_max_price: (product as any).first_purchase_max_price,
      };
    });
  }

  // 100% fallback for legacy single-package products
  return [
    {
      id: product.id,
      name: product.title,
      price: product.current_price || 0,
      original_price: product.original_price || product.current_price || 0,
      stock_quantity: typeof product.stock_quantity === 'number' ? product.stock_quantity : 0,
      sold_count: product.sold_count || 0,
      badge: (product as any).badge || undefined,
      note: pkgText('standardProcessing', undefined, langOverride),
      description: product.description,
      is_active: product.is_active !== false,
      sale_mode: (product as any).sale_mode || 'normal',
      escalating_base_price: (product as any).escalating_base_price,
      escalating_step: (product as any).escalating_step,
      escalating_max_price: (product as any).escalating_max_price,
      escalating_completed_count: (product as any).escalating_completed_count,
      escalating_current_price: (product as any).escalating_current_price,
      escalating_next_price: (product as any).escalating_next_price,
      first_purchase_enabled: (product as any).first_purchase_enabled,
      first_purchase_price: (product as any).first_purchase_price,
      first_purchase_max_price: (product as any).first_purchase_max_price,
    },
  ];
}

/**
 * Returns the minimum price across all sub-packages of a product
 */
export function getProductMinPrice(product: StoreProduct | UtilityProduct): number {
  if (!product) return 0;
  const packages = getProductPackages(product);
  if (packages.length === 0) return product.current_price || 0;
  return Math.min(
    ...packages.map((p) =>
      p.sale_mode === 'escalating'
        ? (p.escalating_current_price ?? p.escalating_base_price ?? p.price)
        : p.price
    )
  );
}

/**
 * Returns the maximum price across all sub-packages of a product
 */
export function getProductMaxPrice(product: StoreProduct | UtilityProduct): number {
  if (!product) return 0;
  const packages = getProductPackages(product);
  if (packages.length === 0) return product.current_price || 0;
  return Math.max(...packages.map((p) => p.price));
}

/**
 * Returns the real total stock summed across all sub-packages
 */
export function getProductTotalStock(product: StoreProduct | UtilityProduct): number {
  if (!product) return 0;
  const packages = getProductPackages(product);
  if (!product.packages || product.packages.length === 0) {
    return typeof product.stock_quantity === 'number' ? product.stock_quantity : 0;
  }
  return packages.reduce((sum, pkg) => sum + (Number(pkg.stock_quantity) || 0), 0);
}

interface ProductTimestampLike {
  created_at?: string | number | null;
  createdAt?: string | number | null;
  updated_at?: string | number | null;
}

function readRawCreatedValue(product: unknown): string | number | null {
  if (!product || typeof product !== 'object') return null;
  const meta = product as ProductTimestampLike;
  return meta.created_at || meta.createdAt || meta.updated_at || null;
}

/**
 * Product creation timestamp (ms): reads `created_at || createdAt || updated_at`.
 * Returns 0 when missing or unparseable so callers preserve original catalog order.
 */
export function getProductCreatedTimestampMs(product: unknown): number {
  const raw = readRawCreatedValue(product);
  if (raw === null || raw === undefined || raw === '') return 0;
  const parsed = typeof raw === 'number' ? raw : new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Returns total sold count summed across all sub-packages
 */
export function getProductTotalSold(product: StoreProduct | UtilityProduct): number {
  if (!product) return 0;
  if (!product.packages || product.packages.length === 0) {
    return Number(product.sold_count) || 0;
  }
  const packages = getProductPackages(product);
  return packages.reduce((sum, pkg) => sum + (Number(pkg.sold_count) || 0), 0);
}

/**
 * Returns reward packages for a Giveaway campaign.
 * Falls back to a default single package from the campaign if `packages` is absent.
 */
export function getGiveawayPackages(
  campaign: GiveawayCampaign,
  langOverride?: string
): GiveawayRewardPackage[] {
  if (!campaign) return [];

  if (Array.isArray(campaign.packages) && campaign.packages.length > 0) {
    return campaign.packages.map((pkg) => ({
      ...pkg,
      note: localizePackageNote(pkg.note, langOverride),
    }));
  }

  // Default package fallback
  const poolCount =
    Array.isArray(campaign.codes_pool)
      ? campaign.codes_pool.length
      : (typeof campaign.remaining_codes === 'number' ? campaign.remaining_codes : 0);

  return [
    {
      id: campaign.id,
      name: campaign.title || pkgText('defaultGiftcode', undefined, langOverride),
      rewards: campaign.rewards || pkgText('exclusiveGiftcode', undefined, langOverride),
      total_codes: campaign.total_codes || 0,
      claimed_codes: campaign.claimed_codes || 0,
      remaining_codes: poolCount,
      codes_pool: campaign.codes_pool || [],
      is_active: !(campaign.is_active === false || campaign.is_active === 0 || campaign.is_active === '0' || campaign.status === 'PAUSED'),
      note: pkgText('forAllMembers', undefined, langOverride),
    },
  ];
}

/**
 * Groups Store products sharing the same game slug (`game_slug`) into one representative card,
 * opening a package selection modal when clicked.
 */
export function groupStoreProductsByGame(
  products: StoreProduct[],
  langOverride?: string
): StoreProduct[] {
  if (!Array.isArray(products) || products.length === 0) return [];

  const gameMap = new Map<string, StoreProduct[]>();
  const results: StoreProduct[] = [];

  for (const prod of products) {
    // If product already has multiple packages (already a parent product), localize notes and sync parent stock
    if (Array.isArray(prod.packages) && prod.packages.length > 1) {
      const normalizedProd: StoreProduct = {
        ...prod,
        packages: prod.packages.map((pkg) => ({
          ...pkg,
          note: localizePackageNote(pkg.note, langOverride),
        })),
      };
      // P1-11: parent stock must equal sum of sub-package stocks (never trust stale parent stock)
      results.push({
        ...normalizedProd,
        stock_quantity: getProductTotalStock(normalizedProd),
      });
      continue;
    }

    const key = prod.game_slug ? prod.game_slug.toLowerCase().trim() : prod.id;
    if (!gameMap.has(key)) {
      gameMap.set(key, []);
    }
    gameMap.get(key)!.push(prod);
  }

  for (const [, list] of gameMap.entries()) {
    if (list.length === 1) {
      results.push(list[0]);
    } else {
      // Merge multiple products of the same game into one parent product
      const lead = list[0];
      const packages: ProductPackageVariant[] = list.map((item) => ({
        id: item.id,
        name: item.title,
        price: item.current_price,
        original_price: item.original_price,
        stock_quantity: item.stock_quantity,
        sold_count: item.sold_count || 0,
        virtual_sold_count: item.virtual_sold_count || 0,
        badge: item.badge,
        note: localizePackageNote(item.package_type, langOverride) || pkgText('gameTopupPack', undefined, langOverride),
        description: item.description,
        is_active: item.is_active !== false,
        sale_mode: item.sale_mode || 'normal',
        escalating_base_price: item.escalating_base_price,
        escalating_step: item.escalating_step,
        escalating_max_price: item.escalating_max_price,
        escalating_completed_count: item.escalating_completed_count,
        escalating_current_price: item.escalating_current_price,
        escalating_next_price: item.escalating_next_price,
        first_purchase_enabled: item.first_purchase_enabled,
        first_purchase_price: item.first_purchase_price,
        first_purchase_max_price: item.first_purchase_max_price,
      }));

      const totalStock = packages.reduce((sum, p) => sum + (Number(p.stock_quantity) || 0), 0);
      const totalSold = packages.reduce((sum, p) => sum + (Number(p.sold_count) || 0), 0);
      const totalVirtualSold = list.reduce((sum, p) => sum + (Number(p.virtual_sold_count) || 0), 0);
      const minPrice = Math.min(
        ...packages.map((p) =>
          p.sale_mode === 'escalating'
            ? (p.escalating_current_price ?? p.escalating_base_price ?? p.price)
            : p.price
        )
      );

      // P2-12: grouped product inherits the newest created_at among its child packages (for "Newest" sorting)
      let newestCreatedMs = 0;
      let newestCreatedRaw: string | number | null = null;
      for (const item of list) {
        const ms = getProductCreatedTimestampMs(item);
        if (ms > newestCreatedMs) {
          newestCreatedMs = ms;
          newestCreatedRaw = readRawCreatedValue(item);
        }
      }

      const parentProduct: StoreProduct = {
        ...lead,
        id: lead.id,
        title: pkgText('parentStoreTitle', { name: lead.game_name }, langOverride),
        current_price: minPrice,
        stock_quantity: totalStock,
        sold_count: totalSold,
        virtual_sold_count: totalVirtualSold,
        packages,
      };
      if (newestCreatedMs > 0 && newestCreatedRaw !== null) {
        (parentProduct as StoreProduct & ProductTimestampLike).created_at = newestCreatedRaw;
      }

      results.push(parentProduct);
    }
  }

  return results;
}

/**
 * Groups Utility products by shared theme/service family.
 * Example: groups VS Phone Basic (1D, 7D, 30D) and VIP (1D, 7D, 30D) plans
 * into representative products with selectable duration options.
 */
export function groupUtilitiesByTheme(utilities: UtilityProduct[]): UtilityProduct[] {
  if (!Array.isArray(utilities) || utilities.length === 0) return [];

  // Map by package ID prefix
  const vsPrefixMap: Record<string, string> = {
    'ut_vs_01_basic': 'vs_basic',
    'ut_vs_02_basic': 'vs_basic',
    'ut_vs_03_basic': 'vs_basic',
    'ut_vs_04_vip': 'vs_vip',
    'ut_vs_05_vip': 'vs_vip',
    'ut_vs_06_vip': 'vs_vip',
    'ut_vs_07_kvip': 'vs_kvip',
    'ut_vs_08_kvip': 'vs_kvip',
    'ut_vs_09_kvip': 'vs_kvip',
    'ut_vs_10_svip': 'vs_svip',
    'ut_vs_11_svip': 'vs_svip',
    'ut_vs_12_svip': 'vs_svip',
    'ut_vs_13_xvip': 'vs_xvip',
    'ut_vs_14_xvip': 'vs_xvip',
    'ut_vs_15_xvip': 'vs_xvip',
    'ut_vs_16_mvip': 'vs_mvip',
    'ut_vs_17_mvip': 'vs_mvip',
    'ut_vs_18_mvip': 'vs_mvip',
  };

  const groupThemeMeta: Record<
    string,
    { title: string; badge: string; description: string }
  > = {
    vs_basic: {
      title: pkgText('vsBasicTitle'),
      badge: pkgText('vsBasicBadge'),
      description: pkgText('vsBasicDesc'),
    },
    vs_vip: {
      title: pkgText('vsVipTitle'),
      badge: pkgText('vsVipBadge'),
      description: pkgText('vsVipDesc'),
    },
    vs_kvip: {
      title: pkgText('vsKvipTitle'),
      badge: pkgText('vsKvipBadge'),
      description: pkgText('vsKvipDesc'),
    },
    vs_svip: {
      title: pkgText('vsSvipTitle'),
      badge: pkgText('vsSvipBadge'),
      description: pkgText('vsSvipDesc'),
    },
    vs_xvip: {
      title: pkgText('vsXvipTitle'),
      badge: pkgText('vsXvipBadge'),
      description: pkgText('vsXvipDesc'),
    },
    vs_mvip: {
      title: pkgText('vsMvipTitle'),
      badge: pkgText('vsMvipBadge'),
      description: pkgText('vsMvipDesc'),
    },
  };

  const themeGroups = new Map<string, UtilityProduct[]>();
  const independentItems: UtilityProduct[] = [];

  for (const item of utilities) {
    // Keep products that already define their own multi-package array intact
    if (Array.isArray(item.packages) && item.packages.length > 1) {
      independentItems.push(item);
      continue;
    }

    // Check VS Phone prefix
    let matchedGroup: string | null = null;
    for (const [prefix, groupKey] of Object.entries(vsPrefixMap)) {
      if (item.id.startsWith(prefix)) {
        matchedGroup = groupKey;
        break;
      }
    }

    if (matchedGroup) {
      if (!themeGroups.has(matchedGroup)) {
        themeGroups.set(matchedGroup, []);
      }
      themeGroups.get(matchedGroup)!.push(item);
    } else {
      independentItems.push(item);
    }
  }

  const results: UtilityProduct[] = [...independentItems];

  // Create representative parent utility product for each VS Phone tier
  for (const [groupKey, list] of themeGroups.entries()) {
    const lead = list[0];
    const meta = groupThemeMeta[groupKey] || {
      title: lead.title,
      badge: lead.badge || 'HOT',
      description: lead.description,
    };

    const packages: ProductPackageVariant[] = list.map((subItem) => {
      // Extract duration plan label (1 Day, 7 Days, 30 Days)
      let durationName = subItem.title;
      if (subItem.title.includes('1 Day')) durationName = pkgText('plan1Day');
      else if (subItem.title.includes('7 Days')) durationName = pkgText('plan7Days');
      else if (subItem.title.includes('30 Days')) durationName = pkgText('plan30Days');

      return {
        id: subItem.id,
        name: durationName,
        price: subItem.current_price,
        original_price: subItem.original_price,
        stock_quantity: subItem.stock_quantity,
        sold_count: subItem.sold_count || 0,
        virtual_sold_count: subItem.virtual_sold_count || 0,
        badge: subItem.badge,
        note: pkgText('instantAccountDelivery'),
        description: subItem.description,
        is_active: subItem.is_active !== false,
        sale_mode: subItem.sale_mode || 'normal',
        first_purchase_enabled: subItem.first_purchase_enabled,
        first_purchase_price: subItem.first_purchase_price,
        first_purchase_max_price: subItem.first_purchase_max_price,
      };
    });

    const totalStock = packages.reduce((sum, p) => sum + (Number(p.stock_quantity) || 0), 0);
    const totalSold = packages.reduce((sum, p) => sum + (Number(p.sold_count) || 0), 0);
    const totalVirtualSold = list.reduce((sum, p) => sum + (Number(p.virtual_sold_count) || 0), 0);
    const minPrice = Math.min(...packages.map((p) => p.price));

    const parentUtility: UtilityProduct = {
      ...lead,
      id: lead.id,
      title: meta.title,
      badge: meta.badge,
      description: meta.description || lead.description,
      current_price: minPrice,
      stock_quantity: totalStock,
      sold_count: totalSold,
      virtual_sold_count: totalVirtualSold,
      packages,
    };

    results.push(parentUtility);
  }

  return results;
}

/**
 * Groups Giveaway campaigns belonging to the same game into a single representative event card
 * containing distinct reward tiers (Starter, Weekly, Loyalty...).
 */
export function groupGiveawaysByGame(campaigns: GiveawayCampaign[]): GiveawayCampaign[] {
  if (!Array.isArray(campaigns) || campaigns.length === 0) return [];

  const gameMap = new Map<string, GiveawayCampaign[]>();
  const results: GiveawayCampaign[] = [];

  for (const camp of campaigns) {
    if (Array.isArray(camp.packages) && camp.packages.length > 1) {
      results.push(camp);
      continue;
    }

    const key = camp.game_slug ? camp.game_slug.toLowerCase().trim() : camp.id;
    if (!gameMap.has(key)) {
      gameMap.set(key, []);
    }
    gameMap.get(key)!.push(camp);
  }

  for (const [, list] of gameMap.entries()) {
    if (list.length === 1) {
      results.push(list[0]);
    } else {
      const lead = list[0];
      const packages: GiveawayRewardPackage[] = list.map((item, idx) => ({
        id: item.id,
        name: item.title || pkgText('giftPackageIndexed', { index: idx + 1 }),
        rewards: item.rewards,
        total_codes: item.total_codes || 0,
        claimed_codes: item.claimed_codes || 0,
        remaining_codes:
          Array.isArray(item.codes_pool) && item.codes_pool.length > 0
            ? item.codes_pool.length
            : (typeof item.remaining_codes === 'number' ? item.remaining_codes : 0),
        codes_pool: item.codes_pool || [],
        is_active: !(item.is_active === false || item.is_active === 0 || item.is_active === '0' || item.status === 'PAUSED'),
        note: pkgText('forMembers'),
      }));

      const totalPool = packages.reduce((sum, p) => sum + (Number(p.remaining_codes) || 0), 0);
      const totalClaimed = packages.reduce((sum, p) => sum + (Number(p.claimed_codes) || 0), 0);
      const totalVirtualClaimed = list.reduce((sum, p) => sum + (Number(p.virtual_claimed_offset) || 0), 0);
      const isLeadActive = !(lead.is_active === false || lead.is_active === 0 || lead.is_active === '0' || lead.status === 'PAUSED');
      const anyPkgActive = packages.some((p) => p.is_active);
      const isGroupActive = isLeadActive && anyPkgActive;

      const parentCampaign: GiveawayCampaign = {
        ...lead,
        id: lead.id,
        title: pkgText('exclusiveCodeTitle', { name: lead.game_name }),
        is_active: isGroupActive,
        status: isGroupActive ? 'ACTIVE' : 'PAUSED',
        remaining_codes: isGroupActive ? totalPool : 0,
        claimed_codes: totalClaimed,
        virtual_claimed_offset: totalVirtualClaimed,
        total_codes: totalPool + totalClaimed,
        packages,
      };

      results.push(parentCampaign);
    }
  }

  return results;
}
