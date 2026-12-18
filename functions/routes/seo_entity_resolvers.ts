import fallbackGiveawaysData from '../../src/data/giveaways.json';
import type { Env } from './route_types';
import { getSellerPortalSsrMeta, getStorefrontSsrMeta } from '../services/ssr_i18n_service';

export interface PinnedLegalSeoTitles {
  termsVi: string;
  termsEn: string;
  sellerRulesVi: string;
  sellerRulesEn: string;
  supportVi: string;
  supportEn: string;
  privacyVi: string;
  privacyEn: string;
}

export interface StorefrontPathOverride {
  canonicalStorePath: string;
  isViStore: boolean;
  rawStoreSlug: string;
}

export interface SeoPageMetaResult {
  title: string;
  description: string;
  canonicalPath: string;
  ogImage: string;
  extraLdJson?: any;
  robots?: string;
}

export interface SeoResolveParams {
  request: Request;
  env: Env;
  pathname: string;
  origin: string;
  brand: {
    brandName: string;
    shortName: string;
    coreUnitName: string;
    sellerPortalName: string;
    taglineVi: string;
    taglineEn: string;
    logoUrl?: string;
    telegramUrl?: string;
    zaloUrl?: string;
    supportHotline?: string;
  };
  targetHtmlLang: string;
  targetBcp47: string;
  isViPath: boolean;
  isEnglishPath: boolean;
  isNonViPath: boolean;
  pinnedTitles: PinnedLegalSeoTitles;
  storefrontPathOverride?: StorefrontPathOverride;
}

interface SeoResolvedProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  originalPrice: number;
  stockQuantity: number;
  categoryName: string;
  coverImage: string;
  sellerName: string | null;
  sellerSlug: string | null;
  source: 'seller_products' | 'products' | 'store_products';
}

function safeNonNegativeNumber(val: unknown, fallback = 0): number {
  const n = Number(val);
  if (Number.isFinite(n)) return Math.max(0, n);
  const fb = Number(fallback);
  return Number.isFinite(fb) ? Math.max(0, fb) : 0;
}

function buildCanonicalProductPath(
  productId: string,
  langSeg: string
): { canonicalPath: string; langPrefix: string } {
  const normLang = String(langSeg || '').toLowerCase();
  const encodedId = encodeURIComponent(productId);
  if (normLang && normLang !== 'en' && /^(vi|zh|lo|th|ru)$/.test(normLang)) {
    return { canonicalPath: `/${normLang}/san-pham/${encodedId}`, langPrefix: `/${normLang}` };
  }
  return { canonicalPath: `/product/${encodedId}`, langPrefix: '' };
}

async function resolveProductEntityForSeo(
  db: D1Database,
  rawId: string
): Promise<SeoResolvedProduct | null> {
  const cleanId = String(rawId || '').trim();
  if (!cleanId) return null;

  let sp: any = null;
  try {
    sp = await db
      .prepare(
        `SELECT sp.id, sp.name, sp.description, sp.price_core, sp.original_price_core,
                sp.cover_url, sp.images_json, sp.category_name, sp.game_name,
                sp.product_type, sp.fulfillment_mode, sp.stock_quantity,
                s.name AS seller_name, s.slug AS seller_slug,
                (SELECT COUNT(*) FROM seller_codes sc
                 WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id)
                   AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) AS code_stock_count,
                CASE WHEN EXISTS (
                  SELECT 1 FROM seller_product_releases spr
                  WHERE spr.product_id = COALESCE(sp.origin_product_id, sp.id)
                    AND spr.status = 'ACTIVE'
                ) THEN 1 ELSE 0 END AS has_active_r2_release,
                (SELECT delivery_mode FROM seller_product_digital_configs spdc
                 WHERE spdc.product_id = COALESCE(sp.origin_product_id, sp.id)
                 LIMIT 1) AS digital_delivery_mode
         FROM seller_products sp
         LEFT JOIN sellers s ON sp.seller_id = s.id
         WHERE (sp.id = ? OR LOWER(sp.id) = LOWER(?))
           AND UPPER(sp.status) IN ('APPROVED', 'ACTIVE')
           AND COALESCE(sp.is_paused, 0) = 0
           AND sp.deleted_at IS NULL
           AND (s.id IS NULL OR (s.deleted_at IS NULL AND UPPER(s.status) IN ('ACTIVE', 'TRIAL')))
         LIMIT 1`
      )
      .bind(cleanId, cleanId)
      .first<any>();
  } catch {
    sp = await db
      .prepare(
        `SELECT sp.id, sp.name, sp.description, sp.price_core, sp.original_price_core,
                sp.cover_url, sp.images_json, sp.category_name, sp.game_name,
                sp.product_type, sp.fulfillment_mode, sp.stock_quantity,
                s.name AS seller_name, s.slug AS seller_slug,
                (SELECT COUNT(*) FROM seller_codes sc
                 WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id)
                   AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL) AS code_stock_count
         FROM seller_products sp
         LEFT JOIN sellers s ON sp.seller_id = s.id
         WHERE (sp.id = ? OR LOWER(sp.id) = LOWER(?))
           AND UPPER(sp.status) IN ('APPROVED', 'ACTIVE')
           AND COALESCE(sp.is_paused, 0) = 0
           AND sp.deleted_at IS NULL
           AND (s.id IS NULL OR (s.deleted_at IS NULL AND UPPER(s.status) IN ('ACTIVE', 'TRIAL')))
         LIMIT 1`
      )
      .bind(cleanId, cleanId)
      .first<any>()
      .catch(() => null);
  }

  if (sp) {
    let coverImage = '';
    try {
      const parsedImgs = JSON.parse(sp.images_json || '[]');
      if (Array.isArray(parsedImgs)) {
        const firstImg = parsedImgs.find((u: unknown) => typeof u === 'string' && u.trim());
        if (firstImg) coverImage = String(firstImg).trim();
      }
    } catch {}
    if (!coverImage && sp.cover_url) {
      coverImage = String(sp.cover_url).trim();
    }
    const fMode = String(sp.fulfillment_mode || '').toUpperCase();
    const isR2File =
      fMode === 'R2_FILE' || String(sp.digital_delivery_mode || '').toUpperCase() === 'R2_FILE';
    const isManualOrPhysical =
      String(sp.product_type || '').toLowerCase() === 'physical' || fMode === 'MANUAL_SERVICE';
    const stockQuantity = isR2File
      ? Number(sp.has_active_r2_release || 0) > 0
        ? 1
        : 0
      : fMode === 'EXTERNAL_LINK'
        ? 1
        : isManualOrPhysical
          ? safeNonNegativeNumber(sp.stock_quantity, 0)
          : safeNonNegativeNumber(sp.code_stock_count ?? sp.stock_quantity, 0);

    const price = safeNonNegativeNumber(sp.price_core, 0);
    return {
      id: String(sp.id),
      name: String(sp.name || ''),
      description: sp.description ? String(sp.description).trim() : '',
      price,
      originalPrice: safeNonNegativeNumber(sp.original_price_core, price),
      stockQuantity,
      categoryName: String(sp.category_name || sp.game_name || '').trim(),
      coverImage: coverImage || '/og-image.jpg',
      sellerName: sp.seller_name ? String(sp.seller_name).trim() : null,
      sellerSlug: sp.seller_slug ? String(sp.seller_slug).trim() : null,
      source: 'seller_products',
    };
  }

  // Fallback lookup on `products` table (matching /api/products/[id].ts)
  const catalogProd = await db
    .prepare(
      `SELECT id, title, slug, industry_id, description, current_price, original_price,
              stock_quantity, thumbnail_url, images_json, brand_name
       FROM products
       WHERE (id = ? OR slug = ?)
         AND COALESCE(is_active, 1) = 1
       LIMIT 1`
    )
    .bind(cleanId, cleanId)
    .first<any>()
    .catch(() => null);

  if (catalogProd) {
    let coverImage = '';
    try {
      const parsedImgs = JSON.parse(catalogProd.images_json || '[]');
      if (Array.isArray(parsedImgs)) {
        const firstImg = parsedImgs.find((u: unknown) => typeof u === 'string' && u.trim());
        if (firstImg) coverImage = String(firstImg).trim();
      }
    } catch {}
    if (!coverImage && catalogProd.thumbnail_url) {
      coverImage = String(catalogProd.thumbnail_url).trim();
    }
    const price = safeNonNegativeNumber(catalogProd.current_price, 0);
    return {
      id: String(catalogProd.id),
      name: String(catalogProd.title || ''),
      description: catalogProd.description ? String(catalogProd.description).trim() : '',
      price,
      originalPrice: safeNonNegativeNumber(catalogProd.original_price, price),
      stockQuantity: safeNonNegativeNumber(catalogProd.stock_quantity, 0),
      categoryName: String(catalogProd.industry_id || '').trim(),
      coverImage: coverImage || '/og-image.jpg',
      sellerName: catalogProd.brand_name ? String(catalogProd.brand_name).trim() : null,
      sellerSlug: null,
      source: 'products',
    };
  }

  const legacy = await db
    .prepare(
      `SELECT id, title, game_slug, game_name, description, current_price, original_price,
              discount_percent, stock_quantity, cover_image_url, game_icon_url
       FROM store_products
       WHERE id = ?
       LIMIT 1`
    )
    .bind(cleanId)
    .first<any>()
    .catch(() => null);

  if (!legacy) return null;

  const legacyPrice = safeNonNegativeNumber(legacy.current_price, 0);
  return {
    id: String(legacy.id),
    name: String(legacy.title || ''),
    description: legacy.description ? String(legacy.description).trim() : '',
    price: legacyPrice,
    originalPrice: safeNonNegativeNumber(legacy.original_price, legacyPrice),
    stockQuantity: safeNonNegativeNumber(legacy.stock_quantity, 0),
    categoryName: String(legacy.game_name || '').trim(),
    coverImage: String(legacy.cover_image_url || legacy.game_icon_url || '/og-image.jpg').trim(),
    sellerName: null,
    sellerSlug: null,
    source: 'store_products',
  };
}

function buildProductSeoResult(params: {
  prod: SeoResolvedProduct;
  canonicalPath: string;
  origin: string;
  brandName: string;
  coreUnit: string;
  langPrefix: string;
  isVi: boolean;
}): SeoPageMetaResult {
  const { prod, canonicalPath, origin, brandName, coreUnit, langPrefix, isVi } = params;
  const safePrice = safeNonNegativeNumber(prod.price, 0);
  const priceStr =
    safePrice > 0 ? `${safePrice.toLocaleString(isVi ? 'vi-VN' : 'en-US')} ${coreUnit}` : '';
  const title = priceStr ? `${prod.name} — ${priceStr} | ${brandName}` : `${prod.name} | ${brandName}`;
  const rawDesc = prod.description
    ? prod.description.replace(/\s+/g, ' ').slice(0, 160)
    : priceStr
      ? `${prod.name} — ${priceStr}${prod.sellerName ? ` (${prod.sellerName})` : ''} | ${brandName}`
      : `${prod.name}${prod.sellerName ? ` (${prod.sellerName})` : ''} | ${brandName}`;
  const ogImage = prod.coverImage || '/og-image.jpg';
  const absoluteImg = ogImage.startsWith('http')
    ? ogImage
    : `${origin}${ogImage.startsWith('/') ? ogImage : `/${ogImage}`}`;
  const homeUrl = `${origin}${langPrefix ? `${langPrefix}/` : '/'}`;
  const storeUrl = `${origin}${langPrefix}/store`;
  const productUrl = `${origin}${canonicalPath}`;

  const offerSchema: Record<string, any> = {
    '@type': 'Offer',
    url: productUrl,
    priceCurrency: 'VND',
    price: String(safePrice),
    availability:
      prod.stockQuantity > 0
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
  };
  if (prod.sellerName) {
    offerSchema.seller = {
      '@type': 'Organization',
      name: prod.sellerName,
      ...(prod.sellerSlug ? { url: `${origin}${langPrefix}/gian-hang/${encodeURIComponent(prod.sellerSlug)}` } : {}),
    };
  }

  const productSchema: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: prod.name,
    image: [absoluteImg],
    sku: prod.id,
    offers: offerSchema,
  };
  if (prod.description) {
    productSchema.description = prod.description.slice(0, 500);
  }
  if (prod.categoryName) {
    productSchema.category = prod.categoryName;
  }
  if (prod.sellerName) {
    productSchema.brand = { '@type': 'Brand', name: prod.sellerName };
  }

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: homeUrl },
      { '@type': 'ListItem', position: 2, name: 'Store', item: storeUrl },
      { '@type': 'ListItem', position: 3, name: prod.name, item: productUrl },
    ],
  };

  return {
    title,
    description: rawDesc,
    canonicalPath,
    ogImage,
    extraLdJson: [productSchema, breadcrumbSchema],
  };
}

/**
 * Resolves dynamic D1 entity metadata and Schema.org JSON-LD payloads for SSR HTML routes.
 */
export async function resolveSeoEntityMetadata(params: SeoResolveParams): Promise<SeoPageMetaResult | null> {
  const {
    request,
    env,
    pathname,
    origin,
    brand,
    targetHtmlLang,
    targetBcp47,
    isViPath,
    isEnglishPath,
    isNonViPath,
    pinnedTitles,
    storefrontPathOverride,
  } = params;

  const url = new URL(request.url);
  const brandName = brand.brandName;
  const shortName = brand.shortName;
  const coreUnit = brand.coreUnitName;

  if (pathname === '/telegram' || pathname.startsWith('/telegram/')) {
    const title = `Telegram Community & Customer Support | ${brandName}`;
    const description = `Join the official ${brandName} Telegram channel for instant order notifications, digital deals, and 24/7 support.`;
    const telegramSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Telegram Community", "item": `${origin}/telegram` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/telegram', ogImage: '/og-image.jpg', extraLdJson: telegramSchema };
  }

  if (
    pathname === '/giveaways' ||
    pathname.startsWith('/giveaways/') ||
    pathname === '/giveaway' ||
    pathname.startsWith('/giveaway/')
  ) {
    const urlObj = new URL(request.url);
    const rawGwId =
      pathname.replace(/^\/(?:giveaways|giveaway)\/?/i, '').split('/')[0].trim() ||
      urlObj.searchParams.get('gw') ||
      urlObj.searchParams.get('giveaway') ||
      urlObj.searchParams.get('event') ||
      urlObj.searchParams.get('id') ||
      urlObj.searchParams.get('game');

    let campaign: any = null;
    if (rawGwId) {
      const cleanGwId = decodeURIComponent(rawGwId).trim().toLowerCase();
      // 1. Try loading from Cloudflare D1
      if (env.DB) {
        try {
          const stmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_giveaways_v4' LIMIT 1");
          const row: any = await stmt.first();
          if (row?.value) {
            const list = JSON.parse(row.value);
            if (Array.isArray(list)) {
              campaign = list.find((g: any) => g && (g.id?.toLowerCase() === cleanGwId || g.game_slug?.toLowerCase() === cleanGwId));
            }
          }
        } catch {}
      }

      // 2. Fallback to static fallbackGiveawaysData list
      if (!campaign && Array.isArray(fallbackGiveawaysData)) {
        campaign = (fallbackGiveawaysData as any[]).find(
          (g) => g && (g.id?.toLowerCase() === cleanGwId || g.game_slug?.toLowerCase() === cleanGwId)
        );
      }
    }

    if (campaign) {
      const gameName = campaign.game_name || brandName;
      const title = `🎁 Claim Code: ${campaign.title} - ${gameName} | ${brandName}`;
      const description = campaign.description
        ? `${campaign.description} Claim exclusive free ${gameName} giveaway codes on ${brandName}.`
        : `Claim ${campaign.title} for ${gameName}. Limited quantity available — verify eligibility and claim instantly!`;

      let rawImage = campaign.cover_image_url || campaign.game_icon_url || '';
      if (!rawImage || rawImage.startsWith('/game_icons/')) {
        rawImage = '/og-image.jpg';
      }
      const iconUrl = rawImage.startsWith('http') ? rawImage : `${origin}${rawImage.startsWith('/') ? rawImage : `/${rawImage}`}`;

      const giveawaySchema = [
        {
          "@context": "https://schema.org",
          "@type": "Event",
          "name": `Claim Code: ${campaign.title} - ${gameName}`,
          "description": description,
          "image": iconUrl,
          "startDate": campaign.start_time || "2026-01-01",
          "endDate": campaign.end_time || "2026-12-31",
          "eventStatus": "https://schema.org/EventScheduled",
          "eventAttendanceMode": "https://schema.org/OnlineEventAttendanceMode",
          "location": { "@type": "VirtualLocation", "url": `${origin}/giveaways/${campaign.id}` },
          "organizer": { "@type": "Organization", "name": brandName, "url": origin },
          "offers": { "@type": "Offer", "price": "0", "priceCurrency": "VND", "availability": "https://schema.org/InStock" }
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
            { "@type": "ListItem", "position": 2, "name": "Giveaways", "item": `${origin}/giveaways` },
            { "@type": "ListItem", "position": 3, "name": gameName, "item": `${origin}/giveaways/${campaign.id}` }
          ]
        }
      ];

      return { title, description, canonicalPath: `/giveaways/${campaign.id}`, ogImage: iconUrl, extraLdJson: giveawaySchema };
    }
    const title = `Lucky Wheel & Promotional Giveaways | ${brandName}`;
    const description = `Join the Lucky Wheel and Giveaway events to win daily vouchers and exclusive digital rewards on ${brandName}.`;
    const giveawayListSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Giveaways", "item": `${origin}/giveaways` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/giveaways', ogImage: '/og-image.jpg', extraLdJson: giveawayListSchema };
  }

  // Dedicated Product Sales Page SSR: /{lang}/san-pham/:id, /san-pham/:id, /{lang}/product/:id, /product/:id
  // Strictly excludes /san-pham-cam-ban (prohibited items policy route).
  const isProhibitedRoute = /\/san-pham-cam-ban(?:\/|$)/i.test(pathname);
  const productRouteMatch = !isProhibitedRoute
    ? /^\/(?:(vi|en|zh|lo|th|ru)\/)?(san-pham|product)\/([^/?#]+)\/?$/i.exec(pathname)
    : null;
  if (productRouteMatch) {
    const langSeg = productRouteMatch[1] ? productRouteMatch[1].toLowerCase() : '';
    let rawProductId = String(productRouteMatch[3] || '').trim();
    try {
      rawProductId = decodeURIComponent(rawProductId).trim();
    } catch {
      // Keep raw token safely without throwing URIError on malformed percent-encoding
    }
    const { canonicalPath: fallbackCanonical, langPrefix } = buildCanonicalProductPath(rawProductId, langSeg);

    if (env.DB && rawProductId) {
      try {
        const matchedProd = await resolveProductEntityForSeo(env.DB, rawProductId);
        if (matchedProd) {
          const { canonicalPath, langPrefix: resolvedLangPrefix } = buildCanonicalProductPath(matchedProd.id, langSeg);
          return buildProductSeoResult({
            prod: matchedProd,
            canonicalPath,
            origin,
            brandName,
            coreUnit,
            langPrefix: resolvedLangPrefix,
            isVi: langSeg === 'vi',
          });
        }
      } catch (e) {
        console.warn('[Edge Worker] Error resolving product page OG meta:', e);
      }
    }

    const fallbackTitle = `${rawProductId || 'Product'} | ${brandName}`;
    const fallbackDesc = `${brandName} — ${brand.taglineEn}`;
    return {
      title: fallbackTitle,
      description: fallbackDesc,
      canonicalPath: fallbackCanonical,
      ogImage: '/og-image.jpg',
      robots: 'noindex, follow',
      extraLdJson: [
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}${langPrefix ? `${langPrefix}/` : '/'}` },
            { '@type': 'ListItem', position: 2, name: 'Store', item: `${origin}${langPrefix}/store` },
          ],
        },
      ],
    };
  }

  // Root / lang-root ?pkg=:id SSR (when users share /?pkg=:id or /{lang}/?pkg=:id product links)
  const rootLangMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/?)?$/i.exec(pathname);
  const rootPkgParam = rootLangMatch
    ? (url.searchParams.get('pkg') || url.searchParams.get('package') || url.searchParams.get('product') || url.searchParams.get('prod') || '').trim()
    : '';
  if (rootLangMatch && rootPkgParam && env.DB) {
    const rootLangSeg = rootLangMatch[1] ? rootLangMatch[1].toLowerCase() : '';
    try {
      const matchedProd = await resolveProductEntityForSeo(env.DB, rootPkgParam);
      if (matchedProd) {
        const { canonicalPath, langPrefix } = buildCanonicalProductPath(matchedProd.id, rootLangSeg);
        return buildProductSeoResult({
          prod: matchedProd,
          canonicalPath,
          origin,
          brandName,
          coreUnit,
          langPrefix,
          isVi: rootLangSeg === 'vi',
        });
      }
    } catch (e) {
      console.warn('[Edge Worker] Error resolving root ?pkg OG meta:', e);
    }
  }

  const storeRouteMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?store(?:\/|$)/i.exec(pathname);
  const storePkgParamEarly = storeRouteMatch
    ? (url.searchParams.get('pkg') || url.searchParams.get('package') || url.searchParams.get('product') || url.searchParams.get('prod') || '').trim()
    : '';
  const isBaseOrViEnStoreRoute =
    Boolean(storeRouteMatch) &&
    (!storeRouteMatch?.[1] ||
      storeRouteMatch[1].toLowerCase() === 'vi' ||
      storeRouteMatch[1].toLowerCase() === 'en' ||
      Boolean(storePkgParamEarly));
  if (storeRouteMatch && isBaseOrViEnStoreRoute) {
    const storeLangSeg = storeRouteMatch[1] ? storeRouteMatch[1].toLowerCase() : '';
    const isViStoreRoute = storeLangSeg === 'vi';
    const storePrefix = storeLangSeg ? `/${storeLangSeg}` : '';
    const pkgIdParam = storePkgParamEarly;

    let title = isViStoreRoute
      ? `Digital Store & 24/7 Automated Commerce | ${brandName}`
      : `Digital Marketplace & Instant 0s Delivery 24/7 | ${brandName}`;
    let description = isViStoreRoute
      ? 'Buy and sell authentic software, digital accounts, gift codes, and digital utilities with 24/7 automated instant payment checkout.'
      : 'Shop verified software, AI tools, license keys, gift cards, and digital services with 0s automated delivery on ' + brandName + '.';
    let canonical = `${storePrefix}/store`;
    let ogImage = '/og-image.jpg';

    if (env.DB && pkgIdParam) {
      try {
        const matchedProd = await resolveProductEntityForSeo(env.DB, pkgIdParam);
        if (matchedProd) {
          const { canonicalPath, langPrefix } = buildCanonicalProductPath(matchedProd.id, storeLangSeg);
          return buildProductSeoResult({
            prod: matchedProd,
            canonicalPath,
            origin,
            brandName,
            coreUnit,
            langPrefix,
            isVi: isViStoreRoute,
          });
        }
      } catch (e) {
        console.warn('[Edge Worker] Error resolving store package OG meta:', e);
      }
    }

    const storeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "Store",
        "name": `Store - ${brandName}`,
        "description": isViStoreRoute
          ? "24/7 automated digital goods and utilities storefront."
          : "Automated 24/7 digital goods and services marketplace.",
        "url": `${origin}${storePrefix}/store`,
        "paymentAccepted": "Instant Bank/QR Transfer, Digital Wallet, Crypto, Verified Direct Seller Gateways"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${storePrefix || ''}/` },
          { "@type": "ListItem", "position": 2, "name": "Store", "item": `${origin}${storePrefix}/store` }
        ]
      }
    ];
    return { title, description, canonicalPath: canonical, ogImage, extraLdJson: storeSchema };
  }

  if (pathname === '/utilities' || pathname.startsWith('/utilities/')) {
    const title = `Digital Utilities & Licensed Services | ${brandName}`;
    const description = `Verified digital utilities, licensed accounts, and 24/7 automated services on ${brandName}.`;
    const utilSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Utilities", "item": `${origin}/utilities` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/utilities', ogImage: '/og-image.jpg', extraLdJson: utilSchema };
  }

  if (storefrontPathOverride) {
    const { canonicalStorePath, rawStoreSlug } = storefrontPathOverride;
    let storeRow: any = null;
    if (env.DB && rawStoreSlug) {
      try {
        storeRow = await env.DB.prepare(
          "SELECT name, description, avatar_url, cover_url FROM sellers WHERE slug = ? AND status IN ('TRIAL', 'ACTIVE') AND deleted_at IS NULL LIMIT 1"
        )
          .bind(rawStoreSlug)
          .first<any>();
      } catch {}
    }
    const storeMeta = getStorefrontSsrMeta(targetHtmlLang, storeRow?.name || rawStoreSlug, brandName, storeRow?.description);
    const title = storeMeta.title;
    const description = storeMeta.description;
    const ogImg =
      (storeRow?.cover_url && /^https?:\/\/|^\//.test(String(storeRow.cover_url)))
        ? String(storeRow.cover_url)
        : (storeRow?.avatar_url && /^https?:\/\/|^\//.test(String(storeRow.avatar_url)))
        ? String(storeRow.avatar_url)
        : '/og-image.jpg';
    return { title, description, canonicalPath: canonicalStorePath, ogImage: ogImg };
  }

  if (pathname === '/vi/messages' || pathname === '/vi/messages/') {
    return {
      title: `Messages & Live Support | ${brandName}`,
      description: `Chat directly with stores and customer support on ${brandName}.`,
      canonicalPath: '/vi/messages',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en/messages' || pathname === '/en/messages/' || pathname === '/messages' || pathname === '/messages/') {
    const canonMsgPath = pathname.startsWith('/en/') ? '/en/messages' : '/messages';
    return {
      title: `Messages & Live Support | ${brandName}`,
      description: `Real-time buyer, store, and customer support messaging directly on ${brandName}.`,
      canonicalPath: canonMsgPath,
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi/dieu-khoan' || pathname === '/vi/dieu-khoan/' || pathname === '/vi/terms' || pathname === '/vi/terms/') {
    const title = `${pinnedTitles.termsVi} | ${brandName}`;
    const description = `Official Terms of Service for ${brandName}: 48h/168h escrow protection, ${coreUnit} Wallet, verified direct seller gateways, Zero-Fee Peer Trade, Trust Score, Scam Risk alerts, prohibited items, and dispute resolution.`;
    const termsViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/dieu-khoan`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Terms of Service", "item": `${origin}/vi/dieu-khoan` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "How does the 48h / 168h escrow protection work?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Escrow-protected orders on ${brandName} hold funds safely for 48 hours by default for digital goods and 168 hours (7 days) for physical goods until the buyer confirms receipt or the window expires without a dispute.`
            }
          },
          {
            "@type": "Question",
            "name": "Does the Zero-Fee Peer-to-Peer Direct Trade zone hold escrow funds?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "No. The Zero-Fee Direct Trade zone charges zero platform fees and does not hold funds in escrow; both parties settle directly with atomic item reservation and mutual confirmation."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/dieu-khoan', ogImage: '/og-image.jpg', extraLdJson: termsViSchema };
  }

  if (
    pathname === '/en/dieu-khoan' || pathname === '/en/dieu-khoan/' || pathname === '/en/terms' || pathname === '/en/terms/' ||
    pathname === '/dieu-khoan' || pathname === '/dieu-khoan/' || pathname === '/terms' || pathname === '/terms/'
  ) {
    const isEnPrefixedTerms = pathname.startsWith('/en/');
    const canonTermsPath = isEnPrefixedTerms ? '/en/dieu-khoan' : '/dieu-khoan';
    const homeTermsHref = isEnPrefixedTerms ? `${origin}/en/` : `${origin}/`;
    const title = `${pinnedTitles.termsEn} | ${brandName}`;
    const description = `Official Terms of Service of ${brandName}: 48h/168h multi-tier escrow, ${coreUnit} Wallet, verified direct seller gateways, Zero-Fee Direct Peer Trading, Trust Score, Scam Risk, prohibited items & dispute resolution.`;
    const termsEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonTermsPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": homeTermsHref },
          { "@type": "ListItem", "position": 2, "name": "Terms of Service", "item": `${origin}${canonTermsPath}` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "How does multi-tier escrow protection (48h / 168h) work?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Standard marketplace orders on ${brandName} hold funds for 48 hours by default for digital products and 168 hours (7 days) for physical goods until buyer confirmation or hold expiry without dispute.`
            }
          },
          {
            "@type": "Question",
            "name": "Does Zero-Fee Direct Peer Trading hold escrow funds?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "No. Zero-Fee Direct Peer Trading charges zero platform fees and is strictly non-custodial; buyers and sellers settle directly off-platform with atomic item hold and two-way confirmation."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: canonTermsPath, ogImage: '/og-image.jpg', extraLdJson: termsEnSchema };
  }

  if (pathname === '/vi/san-pham-cam-ban' || pathname === '/vi/san-pham-cam-ban/' || pathname === '/vi/prohibited-items' || pathname === '/vi/prohibited-items/') {
    return {
      title: `Prohibited Products & Restricted Activities (Article 09) | ${brandName}`,
      description: `List of prohibited goods, accounts, personal data, bank accounts, malware, counterfeits, and unlicensed services banned on ${brandName}.`,
      canonicalPath: '/vi/dieu-khoan',
      ogImage: '/og-image.jpg',
    };
  }

  if (
    pathname === '/en/san-pham-cam-ban' || pathname === '/en/san-pham-cam-ban/' || pathname === '/en/prohibited-items' || pathname === '/en/prohibited-items/' ||
    pathname === '/san-pham-cam-ban' || pathname === '/san-pham-cam-ban/' || pathname === '/prohibited-items' || pathname === '/prohibited-items/'
  ) {
    const canonProhPath = pathname.startsWith('/en/') ? '/en/dieu-khoan' : '/dieu-khoan';
    return {
      title: `Prohibited Goods & Restricted Items (Article 09) | ${brandName}`,
      description: `List of strictly prohibited goods, third-party accounts, personal data (PII), financial accounts, malware, counterfeits, and unlicensed services on ${brandName}.`,
      canonicalPath: canonProhPath,
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi/quy-dinh-nguoi-ban' || pathname === '/vi/quy-dinh-nguoi-ban/' || pathname === '/vi/rules' || pathname === '/vi/rules/') {
    const title = `${pinnedTitles.sellerRulesVi} | ${brandName}`;
    const description = `Official Seller Rules on ${brandName}: real inventory, AES-256-GCM AUTO_VAULT code delivery, integrated shipping carriers, 48h/168h escrow, 0% verified direct seller gateways, Trust Score 75, and 4-tier enforcement.`;
    const rulesViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/quy-dinh-nguoi-ban`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Seller Rules", "item": `${origin}/vi/quy-dinh-nguoi-ban` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/quy-dinh-nguoi-ban', ogImage: '/og-image.jpg', extraLdJson: rulesViSchema };
  }

  if (
    pathname === '/en/quy-dinh-nguoi-ban' || pathname === '/en/quy-dinh-nguoi-ban/' || pathname === '/en/rules' || pathname === '/en/rules/' ||
    pathname === '/quy-dinh-nguoi-ban' || pathname === '/quy-dinh-nguoi-ban/' || pathname === '/rules' || pathname === '/rules/'
  ) {
    const isEnPrefixedRules = pathname.startsWith('/en/');
    const canonRulesPath = isEnPrefixedRules ? '/en/quy-dinh-nguoi-ban' : '/quy-dinh-nguoi-ban';
    const title = `${pinnedTitles.sellerRulesEn} | ${brandName}`;
    const description = `Official Seller Rules on ${brandName}: real inventory standards, AES-256-GCM AUTO_VAULT, integrated shipping carrier fulfillment, 48h/168h escrow, 0% verified direct seller gateways, Trust Score 75 & 4-level sanctions.`;
    const rulesEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonRulesPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedRules ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Seller Rules", "item": `${origin}${canonRulesPath}` }
        ]
      }
    ];
    return { title, description, canonicalPath: canonRulesPath, ogImage: '/og-image.jpg', extraLdJson: rulesEnSchema };
  }

  if (
    pathname === '/vi/ho-tro' || pathname === '/vi/ho-tro/' ||
    pathname === '/vi/ho-tro-truc-tuyen' || pathname === '/vi/ho-tro-truc-tuyen/' ||
    pathname === '/vi/support' || pathname === '/vi/support/' ||
    pathname === '/vi/online-support' || pathname === '/vi/online-support/' ||
    pathname === '/vi/trung-tam-ho-tro' || pathname === '/vi/trung-tam-ho-tro/'
  ) {
    const title = `${pinnedTitles.supportVi} | ${brandName}`;
    const description = `24/7 Support Center and FAQ for ${brandName}: 0s automated delivery, 48h/168h escrow, integrated shipping carriers, ${coreUnit} Wallet, verified direct seller gateways, and live support chat.`;
    const supportViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/ho-tro`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Support Center", "item": `${origin}/vi/ho-tro` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Where do I receive purchased digital codes or accounts?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital products (AUTO_VAULT) are decrypted and delivered instantly (0s) into your Order History immediately after payment."
            }
          },
          {
            "@type": "Question",
            "name": "When does the 48-hour or 168-hour escrow protection window start?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "The 48-hour window starts upon code delivery into Order History for digital goods, and the 168-hour (7-day) window starts upon carrier delivery confirmation for physical goods."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/ho-tro', ogImage: '/og-image.jpg', extraLdJson: supportViSchema };
  }

  if (
    pathname === '/en/ho-tro' || pathname === '/en/ho-tro/' ||
    pathname === '/en/ho-tro-truc-tuyen' || pathname === '/en/ho-tro-truc-tuyen/' ||
    pathname === '/en/support' || pathname === '/en/support/' ||
    pathname === '/en/online-support' || pathname === '/en/online-support/' ||
    pathname === '/en/trung-tam-ho-tro' || pathname === '/en/trung-tam-ho-tro/' ||
    pathname === '/ho-tro' || pathname === '/ho-tro/' ||
    pathname === '/ho-tro-truc-tuyen' || pathname === '/ho-tro-truc-tuyen/' ||
    pathname === '/support' || pathname === '/support/' ||
    pathname === '/online-support' || pathname === '/online-support/' ||
    pathname === '/trung-tam-ho-tro' || pathname === '/trung-tam-ho-tro/'
  ) {
    const isEnPrefixedSupport = pathname.startsWith('/en/');
    const canonSupportPath = isEnPrefixedSupport ? '/en/ho-tro' : '/ho-tro';
    const title = `${pinnedTitles.supportEn} | ${brandName}`;
    const description = `24/7 Support Center and searchable FAQ for buyers and sellers on ${brandName}: 0s automated delivery, 48h/168h escrow, integrated shipping carriers, ${coreUnit} Wallet, supported instant payment gateways, and live support chat.`;
    const supportEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonSupportPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedSupport ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Support Center", "item": `${origin}${canonSupportPath}` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Where do I receive purchased digital codes or accounts?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital items (AUTO_VAULT) decrypt and appear instantly inside My Orders / Order History right after payment."
            }
          },
          {
            "@type": "Question",
            "name": "When do the 48-hour digital and 168-hour physical escrow holds start?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "The 48-hour hold starts on digital Vault delivery and the 168-hour hold starts once the courier marks the physical parcel delivered."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: canonSupportPath, ogImage: '/og-image.jpg', extraLdJson: supportEnSchema };
  }

  if (pathname === '/vi/bao-mat' || pathname === '/vi/bao-mat/' || pathname === '/vi/privacy' || pathname === '/vi/privacy/') {
    const title = `${pinnedTitles.privacyVi} | ${brandName}`;
    const description = `Global Privacy & Data Protection Policy for ${brandName}: data subject rights, AES-256-GCM AUTO_VAULT, server-side peppered passwords, SHA-256+Pepper Scam Risk, hash-only API keys, and 72h incident notice on Cloudflare Edge.`;
    const privacyViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/bao-mat`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Privacy Policy", "item": `${origin}/vi/bao-mat` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/bao-mat', ogImage: '/og-image.jpg', extraLdJson: privacyViSchema };
  }

  if (
    pathname === '/en/bao-mat' || pathname === '/en/bao-mat/' || pathname === '/en/privacy' || pathname === '/en/privacy/' ||
    pathname === '/bao-mat' || pathname === '/bao-mat/' || pathname === '/privacy' || pathname === '/privacy/'
  ) {
    const isEnPrefixedPrivacy = pathname.startsWith('/en/');
    const canonPrivacyPath = isEnPrefixedPrivacy ? '/en/bao-mat' : '/bao-mat';
    const title = `${pinnedTitles.privacyEn} | ${brandName}`;
    const description = `Global Privacy & Data Protection Policy of ${brandName}: data subject rights, AES-256-GCM AUTO_VAULT, server-side peppered passwords, SHA-256+Pepper Scam Risk, hash-only API keys, and 72h incident notice on Cloudflare Edge.`;
    const privacyEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonPrivacyPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedPrivacy ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Privacy Policy", "item": `${origin}${canonPrivacyPath}` }
        ]
      }
    ];
    return { title, description, canonicalPath: canonPrivacyPath, ogImage: '/og-image.jpg', extraLdJson: privacyEnSchema };
  }

  if (
    pathname === '/vi/chinh-sach-gia' || pathname === '/vi/chinh-sach-gia/' ||
    pathname === '/vi/pricing-policy' || pathname === '/vi/pricing-policy/'
  ) {
    const title = `Transparent Pricing & Fee Policy | ${brandName}`;
    const description = `Transparent multi-currency and ${coreUnit} Wallet pricing policy, 2-tier vouchers, integrated shipping carrier fees, and seller fee schedule on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-gia`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Pricing Policy", "item": `${origin}/vi/chinh-sach-gia` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-gia', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-gia' || pathname === '/en/chinh-sach-gia/' ||
    pathname === '/en/pricing-policy' || pathname === '/en/pricing-policy/' ||
    pathname === '/chinh-sach-gia' || pathname === '/chinh-sach-gia/' ||
    pathname === '/pricing-policy' || pathname === '/pricing-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-gia' : '/chinh-sach-gia';
    const title = `Pricing & Fee Schedule Policy | ${brandName}`;
    const description = `Transparent multi-currency & ${coreUnit} Wallet pricing, two-tier Shopee-style vouchers, integrated shipping carrier fees, and seller fee structure on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Pricing Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/chinh-sach-thanh-toan' || pathname === '/vi/chinh-sach-thanh-toan/' ||
    pathname === '/vi/payment-policy' || pathname === '/vi/payment-policy/'
  ) {
    const title = `Payment & Transaction Security Policy | ${brandName}`;
    const description = `Guide to payment methods on ${brandName}: ${coreUnit} Wallet, supported instant payment gateways, verified direct seller gateways, and 48h/168h escrow protection.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-thanh-toan`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Payment Policy", "item": `${origin}/vi/chinh-sach-thanh-toan` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-thanh-toan', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-thanh-toan' || pathname === '/en/chinh-sach-thanh-toan/' ||
    pathname === '/en/payment-policy' || pathname === '/en/payment-policy/' ||
    pathname === '/chinh-sach-thanh-toan' || pathname === '/chinh-sach-thanh-toan/' ||
    pathname === '/payment-policy' || pathname === '/payment-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-thanh-toan' : '/chinh-sach-thanh-toan';
    const title = `Payment & Transaction Security Policy | ${brandName}`;
    const description = `Official payment methods on ${brandName}: ${coreUnit} Wallet, supported instant payment gateways, verified direct seller gateways, and 48h/168h escrow safety (COD coming soon).`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Payment Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/chinh-sach-cung-cap-hoan-tien' || pathname === '/vi/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/vi/delivery-refund-policy' || pathname === '/vi/delivery-refund-policy/'
  ) {
    const title = `Delivery, Fulfillment & Refund Policy | ${brandName}`;
    const description = `0-second automated digital code delivery (AUTO_VAULT), integrated shipping carrier physical fulfillment, 48h/168h escrow protection, and refund eligibility on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-cung-cap-hoan-tien`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Delivery & Refunds", "item": `${origin}/vi/chinh-sach-cung-cap-hoan-tien` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-cung-cap-hoan-tien', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-cung-cap-hoan-tien' || pathname === '/en/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/en/delivery-refund-policy' || pathname === '/en/delivery-refund-policy/' ||
    pathname === '/chinh-sach-cung-cap-hoan-tien' || pathname === '/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/delivery-refund-policy' || pathname === '/delivery-refund-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-cung-cap-hoan-tien' : '/chinh-sach-cung-cap-hoan-tien';
    const title = `Fulfillment, Delivery & Refund Policy | ${brandName}`;
    const description = `Instant 0s AUTO_VAULT digital delivery, integrated shipping carrier physical fulfillment, 48h/168h escrow windows, and transparent refund conditions on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Delivery & Refund Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/chinh-sach-khieu-nai' || pathname === '/vi/chinh-sach-khieu-nai/' ||
    pathname === '/vi/complaint-policy' || pathname === '/vi/complaint-policy/'
  ) {
    const title = `Dispute & Complaint Resolution Policy | ${brandName}`;
    const description = `4-step intake, escrow freeze, evidence review, and fair dispute resolution between buyers and sellers on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-khieu-nai`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Dispute Resolution", "item": `${origin}/vi/chinh-sach-khieu-nai` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-khieu-nai', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-khieu-nai' || pathname === '/en/chinh-sach-khieu-nai/' ||
    pathname === '/en/complaint-policy' || pathname === '/en/complaint-policy/' ||
    pathname === '/chinh-sach-khieu-nai' || pathname === '/chinh-sach-khieu-nai/' ||
    pathname === '/complaint-policy' || pathname === '/complaint-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-khieu-nai' : '/chinh-sach-khieu-nai';
    const title = `Complaint & Dispute Resolution Policy | ${brandName}`;
    const description = `Step-by-step complaint reception, 24h SLA response, evidence review, escrow freeze, and impartial dispute mediation process on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Complaint Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/dieu-kien-han-che-cung-cap' || pathname === '/vi/dieu-kien-han-che-cung-cap/' ||
    pathname === '/vi/service-restrictions' || pathname === '/vi/service-restrictions/'
  ) {
    const title = `Service & Goods Supply Limitations | ${brandName}`;
    const description = `Delivery coverage, quota limits, age requirements, restricted and prohibited product categories, and force majeure terms on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/dieu-kien-han-che-cung-cap`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Supply Limitations", "item": `${origin}/vi/dieu-kien-han-che-cung-cap` }] }
    ];
    return { title, description, canonicalPath: '/vi/dieu-kien-han-che-cung-cap', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/dieu-kien-han-che-cung-cap' || pathname === '/en/dieu-kien-han-che-cung-cap/' ||
    pathname === '/en/service-restrictions' || pathname === '/en/service-restrictions/' ||
    pathname === '/dieu-kien-han-che-cung-cap' || pathname === '/dieu-kien-han-che-cung-cap/' ||
    pathname === '/service-restrictions' || pathname === '/service-restrictions/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/dieu-kien-han-che-cung-cap' : '/dieu-kien-han-che-cung-cap';
    const title = `Conditions & Limitations on Supply of Goods & Services | ${brandName}`;
    const description = `Geographic coverage, service hours, purchase limits, prohibited categories, age requirements, and force majeure conditions on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Supply Conditions & Limitations", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/quang-cao' || pathname === '/vi/quang-cao/' ||
    pathname === '/vi/ads' || pathname === '/vi/ads/'
  ) {
    const title = `Sponsored Slots & Featured Placement Auction Portal | ${brandName}`;
    const description = `Book daily packages or daily auctions for Top Flash Sale, Category/Search shelves, and Featured Store strips on ${brandName} — 24/7 self-service with ${coreUnit} Wallet.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/quang-cao`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Sponsored Slots", "item": `${origin}/vi/quang-cao` }] }
    ];
    return { title, description, canonicalPath: '/vi/quang-cao', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/ads' || pathname === '/en/ads/' ||
    pathname === '/en/quang-cao' || pathname === '/en/quang-cao/' ||
    pathname === '/quang-cao' || pathname === '/quang-cao/' ||
    pathname === '/ads' || pathname === '/ads/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/ads' : (pathname.startsWith('/quang-cao') ? '/quang-cao' : '/ads');
    const title = `Sponsored Slots & Daily Auction Portal | ${brandName}`;
    const description = `Self-serve Sponsored Slots & Daily Auction for verified external partners and stores on ${brandName}: Flash Sale Top, Category & Search Top, and Featured Stores Strip.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Sponsored Ads Portal", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (/^\/(?:(vi|en|zh|lo|th|ru)\/)?(?:san-gia|deals|deal-hunter)\/?$/i.test(pathname)) {
    const dhMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?(san-gia|deals|deal-hunter)\/?$/i.exec(pathname);
    const dhLang = (dhMatch?.[1] || 'en').toLowerCase();
    const dhSeg = (dhMatch?.[2] || (dhLang === 'vi' ? 'san-gia' : 'deals')).toLowerCase();
    const canonicalDhPath = dhMatch?.[1] ? `/${dhLang}/${dhSeg}` : `/${dhSeg}`;
    const homeHref = dhMatch?.[1] ? `${origin}/${dhLang}/` : `${origin}/`;
    const DEAL_HUNTER_SSR_COPY: Record<
      string,
      { title: string; description: string; homeName: string; crumbName: string }
    > = {
      vi: {
        title: `Shopee & TikTok Shop Deal Hunter — ${coreUnit} Cashback & Price Compare | ${brandName}`,
        description: `Paste a Shopee or TikTok Shop product link to compare the lowest net checkout price, auto-match hidden vouchers and Video/Live links, and earn transparent ${coreUnit} cashback on ${brandName}.`,
        homeName: 'Home',
        crumbName: 'Shopee & TikTok Deal Hunter',
      },
      en: {
        title: `Shopee & TikTok Shop Deal Hunter — ${coreUnit} Cashback & Price Compare | ${brandName}`,
        description: `Paste any Shopee or TikTok Shop product link to find the lowest net effective price, unlock hidden vouchers, Video/Live deals, and earn ${coreUnit} cashback on ${brandName}.`,
        homeName: 'Home',
        crumbName: 'Shopee & TikTok Deal Hunter',
      },
      zh: {
        title: `Shopee 与 TikTok Shop 智能比价猎手 — 返还 ${coreUnit} 与跨平台比价 | ${brandName}`,
        description: `粘贴任意 Shopee 或 TikTok Shop 商品链接，在 ${brandName} 对比最低实付价、自动匹配隐藏优惠券、短视频/直播专享价并获得透明 ${coreUnit} 返利。`,
        homeName: '首页',
        crumbName: 'Shopee 与 TikTok 比价猎手',
      },
      lo: {
        title: `ລ່າລາຄາຖືກ Shopee & TikTok Shop — ຮັບເງິນຄືນ ${coreUnit} ແລະ ທຽບລາຄາ | ${brandName}`,
        description: `ວາງລິ້ງສິນຄ້າ Shopee ຫຼື TikTok Shop ເພື່ອປຽບທຽບລາຄາຈ່າຍຈິງທີ່ຖືກທີ່ສຸດ, ຈັບຄູ່ລະຫັດສ່ວນຫຼຸດລັບ, ລິ້ງວິດີໂອ/ໄລຟ໌ສົດ ແລະ ຮັບເງິນຄືນ ${coreUnit} ເທິງ ${brandName}.`,
        homeName: 'ໜ້າຫຼັກ',
        crumbName: 'ລ່າລາຄາຖືກ Shopee & TikTok',
      },
      th: {
        title: `ล่าดีลราคาถูก Shopee & TikTok Shop — รับเงินคืน ${coreUnit} และเทียบราคา | ${brandName}`,
        description: `วางลิงก์สินค้า Shopee หรือ TikTok Shop เพื่อเปรียบเทียบราคาจ่ายจริงที่ถูกที่สุด จับคู่โค้ดส่วนลดลับ ดีลวิดีโอ/ไลฟ์สด และรับเงินคืน ${coreUnit} บน ${brandName}`,
        homeName: 'หน้าแรก',
        crumbName: 'ล่าดีลราคาถูก Shopee & TikTok',
      },
      ru: {
        title: `Охотник за скидками Shopee и TikTok Shop — кешбэк в ${coreUnit} и сравнение цен | ${brandName}`,
        description: `Вставьте ссылку на товар из Shopee или TikTok Shop на ${brandName}, чтобы найти минимальную итоговую цену, подобрать скрытые промокоды, скидки из видео/эфиров и получить кешбэк в ${coreUnit}.`,
        homeName: 'Главная',
        crumbName: 'Сравнение цен Shopee и TikTok',
      },
    };
    const dhMeta = DEAL_HUNTER_SSR_COPY[dhLang] || DEAL_HUNTER_SSR_COPY.en;
    const dhSchema = [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: dhMeta.title,
        description: dhMeta.description,
        url: `${origin}${canonicalDhPath}`,
        inLanguage: targetBcp47,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: dhMeta.homeName, item: homeHref },
          { '@type': 'ListItem', position: 2, name: dhMeta.crumbName, item: `${origin}${canonicalDhPath}` },
        ],
      },
    ];
    return { title: dhMeta.title, description: dhMeta.description, canonicalPath: canonicalDhPath, ogImage: '/og-image.jpg', extraLdJson: dhSchema };
  }

  const sellerRouteMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?seller(?:\/|$)/i.exec(pathname);
  if (sellerRouteMatch) {
    const sellerPrefix = sellerRouteMatch[1] ? `/${sellerRouteMatch[1].toLowerCase()}` : '';
    const sellerMeta = getSellerPortalSsrMeta(targetHtmlLang, brand.sellerPortalName, brandName);
    return {
      title: sellerMeta.title,
      description: sellerMeta.description,
      canonicalPath: `${sellerPrefix}/seller`,
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en/store' || pathname.startsWith('/en/store/')) {
    return {
      title: `Digital Marketplace & Instant 0s Delivery | ${brandName}`,
      description: `Shop software, AI tools, license keys, and gift cards with instant 0s automated delivery on ${brandName}.`,
      canonicalPath: '/en/store',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname.startsWith('/en/') && pathname !== '/en/' && pathname !== '/en/seller' && !pathname.startsWith('/en/seller/')) {
    return {
      title: `${brandName} - ${brand.taglineEn}`,
      description: `${brandName} — ${brand.taglineEn}. Official digital goods marketplace, instant 0s delivery & verified instant payment gateways.`,
      canonicalPath: pathname.replace(/\/$/, '') || '/en/',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en' || pathname === '/en/') {
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Verified digital marketplace, software, keys, e-vouchers & instant 0s automated delivery.`;
    const enHomeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/en/#website`,
        "url": `${origin}/en/`,
        "name": brandName,
        "description": brand.taglineEn,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/en/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        }
      }
    ];
    return { title, description, canonicalPath: '/en/', ogImage: '/og-image.jpg', extraLdJson: enHomeSchema };
  }

  // Dedicated Platform Features & AI MCP Onboarding pages (/features, /en/features, /vi/tinh-nang-san, /vi/features, /tinh-nang-san, /{zh,th,lo,ru}/features)
  const lowerFeaturesPath = pathname.toLowerCase().replace(/\/+$/, '') || '/';
  const localizedFeaturesMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?(?:features|tinh-nang-san)$/i.exec(lowerFeaturesPath);
  if (localizedFeaturesMatch) {
    const langSeg = (localizedFeaturesMatch[1] || '').toLowerCase();
    const isViFeatures = langSeg === 'vi' || lowerFeaturesPath === '/tinh-nang-san';
    const canonicalPath = isViFeatures
      ? '/vi/tinh-nang-san'
      : langSeg === 'en'
        ? '/en/features'
        : langSeg
          ? `/${langSeg}/features`
          : '/features';
    const FEATURES_TITLE_BY_LANG: Record<string, string> = {
      zh: `平台核心功能与 AI 代理接入 (MCP) | ${brandName}`,
      th: `ฟีเจอร์แพลตฟอร์มและการเชื่อมต่อ AI Agent (MCP) | ${brandName}`,
      lo: `ຄຸນສົມບັດແພລດຟອມ ແລະ AI Agent (MCP) | ${brandName}`,
      ru: `Возможности платформы и подключение ИИ-агентов (MCP) | ${brandName}`,
    };
    const title = FEATURES_TITLE_BY_LANG[langSeg] || `Platform Features & AI Agent Onboarding (MCP) | ${brandName}`;
    return {
      title,
      description: `Explore ${brandName} capabilities: 0s automated delivery, Universal QR Payment Core (9 standards / 22 currencies), Telegram & Discord sales bots, and Buyer/Seller MCP servers.`,
      canonicalPath,
      ogImage: '/og-image.jpg',
      extraLdJson: [
        {
          "@context": "https://schema.org",
          "@type": "WebPage",
          "name": title,
          "url": `${origin}${canonicalPath}`,
          "inLanguage": targetBcp47,
        },
      ],
    };
  }

  if (isViPath && pathname !== '/vi' && pathname !== '/vi/') {
    return {
      title: `${brandName} - ${brand.taglineVi}`,
      description: `${brandName} — ${brand.taglineVi}. Shop verified digital products, AI software, and official license keys with 0-second instant delivery.`,
      canonicalPath: pathname.replace(/\/$/, '') || '/vi/',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi' || pathname === '/vi/') {
    const title = `${brandName} - ${brand.taglineVi}`;
    const description = `${brandName} — ${brand.taglineVi}. Official digital marketplace for AI software, accounts, and license keys with 0-second automatic delivery.`;
    const viHomeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/vi/#website`,
        "url": `${origin}/vi/`,
        "name": brandName,
        "description": brand.taglineVi,
        "potentialAction": {
          "@type": "SearchAction",
          "target": {
            "@type": "EntryPoint",
            "urlTemplate": `${origin}/vi/?search={search_term_string}`
          },
          "query-input": "required name=search_term_string"
        },
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/vi/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        },
        "sameAs": [
          ...(brand.telegramUrl ? [brand.telegramUrl] : []),
          "https://zalo.me/g/qdtlmj2tebfa0baraedg",
          ...(brand.zaloUrl ? [brand.zaloUrl] : [])
        ],
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": brand.supportHotline || "+84-386-767-888",
          "contactType": "customer service",
          "availableLanguage": ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": shortName, "item": `${origin}/vi/` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/', ogImage: '/og-image.jpg', extraLdJson: viHomeSchema };
  }

  if (isNonViPath && !isEnglishPath) {
    const isLangRoot = pathname.toLowerCase() === `/${targetHtmlLang}` || pathname.toLowerCase() === `/${targetHtmlLang}/`;
    const canonicalForLang = isLangRoot
      ? `/${targetHtmlLang}/`
      : (pathname.replace(/\/$/, '') || `/${targetHtmlLang}/`);
    const EXTRA_LANG_SEO_COPY: Record<string, { tagline: string; description: string }> = {
      zh: {
        tagline: '官方多行业电子商务平台',
        description: `${brandName} — 官方多行业电子商务平台。正品多品类购物、数字服务，支持多种即时支付方式及 ${coreUnit} 钱包结算。`,
      },
      lo: {
        tagline: 'ຕະຫຼາດອີຄອມເມີຊຫຼາຍອຸດສາຫະກຳຢ່າງເປັນທາງການ',
        description: `${brandName} — ຕະຫຼາດອີຄອມເມີຊຫຼາຍອຸດສາຫະກຳຢ່າງເປັນທາງການ. ຊື້ສິນຄ້າຫຼາຍໝວດໝູ່, ບໍລິການດິຈິຕອນ, ຊຳລະເງິນທັນທີ 0 ວິນາທີຜ່ານຊ່ອງທາງທີ່ຮອງຮັບ ແລະ ກະເປົາເງິນ ${coreUnit}.`,
      },
      th: {
        tagline: 'ตลาดอีคอมเมิร์ซหลากหลายอุตสาหกรรมอย่างเป็นทางการ',
        description: `${brandName} — ตลาดอีคอมเมิร์ซหลากหลายอุตสาหกรรมอย่างเป็นทางการ ช้อปสินค้าหลากหลายหมวดหมู่ บริการดิจิทัล ชำระเงินทันที 0 วินาทีผ่านช่องทางชำระเงินที่รองรับและกระเป๋าเงิน ${coreUnit}`,
      },
      ru: {
        tagline: 'Официальный многоотраслевой маркетплейс',
        description: `${brandName} — официальный многоотраслевой маркетплейс. Покупки в разных категориях, цифровые услуги, мгновенная оплата за 0 с через поддерживаемые платёжные шлюзы и кошелёк ${coreUnit}.`,
      },
    };
    const extraLangSeo = EXTRA_LANG_SEO_COPY[targetHtmlLang] || {
      tagline: brand.taglineEn,
      description: `${brandName} — ${brand.taglineEn}. Official multi-industry shopping, digital services, instant 0s payment gateways & ${coreUnit} wallet checkout.`,
    };
    const subSlug = pathname.toLowerCase().replace(new RegExp(`^/${targetHtmlLang}/?`), '').replace(/\/+$/, '');
    const EXTRA_SUBPAGE_LABELS: Record<string, Record<string, string>> = {
      zh: {
        store: '官方数字商城',
        'san-gia': '比价寻宝中心',
        'peer-market': 'C2C 自由交易市场',
        messages: '站内消息中心',
        terms: '服务条款',
        'dieu-khoan': '服务条款',
        privacy: '隐私政策',
        'bao-mat': '隐私政策',
        support: '客户支持中心',
        'ho-tro': '客户支持中心',
        rules: '卖家运营规范',
        'quy-dinh-nguoi-ban': '卖家运营规范',
        features: '平台核心功能',
        'tinh-nang-san': '平台核心功能',
        'san-pham-cam-ban': '禁售商品清单',
        'prohibited-items': '禁售商品清单',
        'chinh-sach-gia': '定价政策',
        'pricing-policy': '定价政策',
        'chinh-sach-thanh-toan': '支付政策',
        'payment-policy': '支付政策',
        'chinh-sach-cung-cap-hoan-tien': '交付与退款政策',
        'delivery-refund-policy': '交付与退款政策',
        'chinh-sach-khieu-nai': '投诉与争议政策',
        'complaint-policy': '投诉与争议政策',
        'dieu-kien-han-che-cung-cap': '服务限制条件',
        'service-restrictions': '服务限制条件',
      },
      th: {
        store: 'ตลาดสินค้าดิจิทัลทางการ',
        'san-gia': 'ศูนย์ล่าดีลและส่วนลด',
        'peer-market': 'ตลาดแลกเปลี่ยน C2C',
        messages: 'ศูนย์ข้อความ',
        terms: 'ข้อกำหนดการใช้งาน',
        'dieu-khoan': 'ข้อกำหนดการใช้งาน',
        privacy: 'นโยบายความเป็นส่วนตัว',
        'bao-mat': 'นโยบายความเป็นส่วนตัว',
        support: 'ศูนย์ช่วยเหลือลูกค้า',
        'ho-tro': 'ศูนย์ช่วยเหลือลูกค้า',
        rules: 'กฎเกณฑ์ผู้ขาย',
        'quy-dinh-nguoi-ban': 'กฎเกณฑ์ผู้ขาย',
        features: 'ฟีเจอร์แพลตฟอร์ม',
        'tinh-nang-san': 'ฟีเจอร์แพลตฟอร์ม',
        'san-pham-cam-ban': 'รายการสินค้าต้องห้าม',
        'prohibited-items': 'รายการสินค้าต้องห้าม',
        'chinh-sach-gia': 'นโยบายราคา',
        'pricing-policy': 'นโยบายราคา',
        'chinh-sach-thanh-toan': 'นโยบายการชำระเงิน',
        'payment-policy': 'นโยบายการชำระเงิน',
        'chinh-sach-cung-cap-hoan-tien': 'นโยบายการส่งมอบและคืนเงิน',
        'delivery-refund-policy': 'นโยบายการส่งมอบและคืนเงิน',
        'chinh-sach-khieu-nai': 'นโยบายการร้องเรียน',
        'complaint-policy': 'นโยบายการร้องเรียน',
        'dieu-kien-han-che-cung-cap': 'ข้อจำกัดการให้บริการ',
        'service-restrictions': 'ข้อจำกัดการให้บริการ',
      },
      lo: {
        store: 'ຮ້ານຄ້າດິຈິຕອນທາງການ',
        'san-gia': 'ສູນລ່າດີລສ່ວນຫຼຸດ',
        'peer-market': 'ຕະຫຼາດຊື້ຂາຍ C2C',
        messages: 'ສູນຂໍ້ຄວາມ',
        terms: 'ເງື່ອນໄຂການໃຫ້ບໍລິການ',
        'dieu-khoan': 'ເງື່ອນໄຂການໃຫ້ບໍລິການ',
        privacy: 'ນະໂຍບາຍຄວາມເປັນສ່ວນຕົວ',
        'bao-mat': 'ນະໂຍບາຍຄວາມເປັນສ່ວນຕົວ',
        support: 'ສູນຊ່ວຍເຫຼືອລູກຄ້າ',
        'ho-tro': 'ສູນຊ່ວຍເຫຼືອລູກຄ້າ',
        rules: 'ກົດລະບຽບຜູ້ຂາຍ',
        'quy-dinh-nguoi-ban': 'ກົດລະບຽບຜູ້ຂາຍ',
        features: 'ຄຸນສົມບັດແພລດຟອມ',
        'tinh-nang-san': 'ຄຸນສົມບັດແພລດຟອມ',
        'san-pham-cam-ban': 'ລາຍການສິນຄ້າຕ້ອງຫ້າມ',
        'prohibited-items': 'ລາຍການສິນຄ້າຕ້ອງຫ້າມ',
        'chinh-sach-gia': 'ນະໂຍບາຍລາຄາ',
        'pricing-policy': 'ນະໂຍບາຍລາຄາ',
        'chinh-sach-thanh-toan': 'ນະໂຍບາຍການຊຳລະເງິນ',
        'payment-policy': 'ນະໂຍບາຍການຊຳລະເງິນ',
        'chinh-sach-cung-cap-hoan-tien': 'ນະໂຍບາຍການຈັດສົ່ງ ແລະ ຄືນເງິນ',
        'delivery-refund-policy': 'ນະໂຍບາຍການຈັດສົ່ງ ແລະ ຄືນເງິນ',
        'chinh-sach-khieu-nai': 'ນະໂຍບາຍການຮ້ອງທຸກ',
        'complaint-policy': 'ນະໂຍບາຍການຮ້ອງທຸກ',
        'dieu-kien-han-che-cung-cap': 'ຂໍ້ຈຳກັດການໃຫ້ບໍລິການ',
        'service-restrictions': 'ຂໍ້ຈຳກັດການໃຫ້ບໍລິການ',
      },
      ru: {
        store: 'Официальный цифровой маркет',
        'san-gia': 'Поиск скидок и купонов',
        'peer-market': 'P2P-маркетплейс',
        messages: 'Центр сообщений',
        terms: 'Условия использования',
        'dieu-khoan': 'Условия использования',
        privacy: 'Политика конфиденциальности',
        'bao-mat': 'Политика конфиденциальности',
        support: 'Центр поддержки',
        'ho-tro': 'Центр поддержки',
        rules: 'Правила для продавцов',
        'quy-dinh-nguoi-ban': 'Правила для продавцов',
        features: 'Возможности платформы',
        'tinh-nang-san': 'Возможности платформы',
        'san-pham-cam-ban': 'Запрещённые товары',
        'prohibited-items': 'Запрещённые товары',
        'chinh-sach-gia': 'Ценовая политика',
        'pricing-policy': 'Ценовая политика',
        'chinh-sach-thanh-toan': 'Платёжная политика',
        'payment-policy': 'Платёжная политика',
        'chinh-sach-cung-cap-hoan-tien': 'Политика доставки и возврата',
        'delivery-refund-policy': 'Политика доставки и возврата',
        'chinh-sach-khieu-nai': 'Политика рассмотрения споров',
        'complaint-policy': 'Политика рассмотрения споров',
        'dieu-kien-han-che-cung-cap': 'Ограничения предоставления услуг',
        'service-restrictions': 'Ограничения предоставления услуг',
      },
    };
    const subKey = subSlug.split('/')[0] || '';
    const subLabel = !isLangRoot ? EXTRA_SUBPAGE_LABELS[targetHtmlLang]?.[subKey] : undefined;
    const title = subLabel ? `${subLabel} | ${brandName}` : `${brandName} - ${extraLangSeo.tagline}`;
    const description = subLabel ? `${subLabel} — ${extraLangSeo.description}` : extraLangSeo.description;
    const extraLangHomeSchema = isLangRoot
      ? [
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": `${origin}/${targetHtmlLang}/#website`,
            "url": `${origin}/${targetHtmlLang}/`,
            "name": brandName,
            "description": extraLangSeo.tagline,
            "inLanguage": targetBcp47
          },
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            "@id": `${origin}/#organization`,
            "name": brandName,
            "url": `${origin}/${targetHtmlLang}/`,
            "logo": {
              "@type": "ImageObject",
              "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
              "width": 512,
              "height": 512
            }
          }
        ]
      : undefined;
    return { title, description, canonicalPath: canonicalForLang, ogImage: '/og-image.jpg', extraLdJson: extraLangHomeSchema };
  }

  if (pathname === '/' || pathname === '' || pathname === '/index.html') {
    const pageParam = url.searchParams.get('page');
    const pageNum = pageParam ? parseInt(pageParam, 10) : 1;
    const canonicalPath = pageNum > 1 ? `/?page=${pageNum}` : '/';
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Verified digital products marketplace: AI tools, software licenses, accounts, gift cards & instant 0s delivery.`;
    const homeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        "url": `${origin}/`,
        "name": brandName,
        "description": brand.taglineEn,
        "potentialAction": {
          "@type": "SearchAction",
          "target": {
            "@type": "EntryPoint",
            "urlTemplate": `${origin}/?search={search_term_string}`
          },
          "query-input": "required name=search_term_string"
        },
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        },
        "sameAs": [
          ...(brand.telegramUrl ? [brand.telegramUrl] : []),
          "https://zalo.me/g/qdtlmj2tebfa0baraedg",
          ...(brand.zaloUrl ? [brand.zaloUrl] : [])
        ],
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": brand.supportHotline || "+84-386-767-888",
          "contactType": "customer service",
          "availableLanguage": ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": `How does instant 0s delivery work on ${brandName}?`,
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital products (AUTO_VAULT) decrypt and deliver directly into your Order History immediately after payment."
            }
          },
          {
            "@type": "Question",
            "name": "Are giftcodes and digital deals verified?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `All digital items, software keys, and free giftcodes on ${brandName} are verified for instant redemption and digital code warranty.`
            }
          },
          {
            "@type": "Question",
            "name": `What payment methods does ${brandName} support?`,
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Orders support ${coreUnit} Wallet, supported instant payment gateways, and verified direct seller gateways with full store transparency on ${brandName}.`
            }
          }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": shortName, "item": `${origin}/` }
        ]
      }
    ];
    return { title, description, canonicalPath, ogImage: '/og-image.jpg', extraLdJson: homeSchema };
  }

  return null;
}
