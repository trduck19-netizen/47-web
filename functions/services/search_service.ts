/**
 * Cloudflare Edge Search Service
 * Tìm kiếm và lọc sản phẩm & game trực tiếp trên CSDL D1 theo chuẩn Universal Mall.
 */

export interface SearchQueryParams {
  q?: string;
  type?: 'all' | 'products' | 'games';
  category?: string;
  sellerId?: string;
  productType?: 'digital' | 'physical';
  externalPlatform?: string;
  minPrice?: number;
  maxPrice?: number;
  rating?: number;
  sort?: 'popular' | 'price_asc' | 'price_desc' | 'rating' | 'newest';
  page?: number;
  limit?: number;
}

export interface SearchResultItem {
  id: string;
  title: string;
  slug?: string;
  gameSlug?: string;
  gameName?: string;
  game_slug?: string;
  game_name?: string;
  priceCore: number;
  current_price?: number;
  originalPrice?: number;
  original_price?: number;
  discountPercent?: number;
  discount_percent?: number;
  stockQuantity?: number;
  stock_quantity?: number;
  productType?: string;
  product_type?: string;
  fulfillment_mode?: string;
  external_platform?: string | null;
  external_domain?: string | null;
  coverUrl?: string;
  cover_image_url?: string;
  game_icon_url?: string;
  sellerId?: string;
  seller_id?: string;
  sellerName?: string;
  seller_name?: string;
  seller_slug?: string;
  seller_status?: string;
  seller_verified?: boolean;
  is_official?: boolean;
  soldCount?: number;
  sold_count?: number;
  rating?: number;
  itemType: 'product' | 'game';
}

export interface SearchResponseData {
  success: boolean;
  query: string;
  results: {
    products: SearchResultItem[];
    games: SearchResultItem[];
  };
  pagination: {
    page: number;
    limit: number;
    totalProducts: number;
    totalGames: number;
    totalPages: number;
  };
}

/**
 * Loại bỏ dấu tiếng Việt để tìm kiếm không dấu
 */
export function removeVietnameseTones(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

/**
 * Thực hiện tìm kiếm và lọc đa tầng trên D1
 */
export async function searchUnified(db: D1Database, params: SearchQueryParams): Promise<SearchResponseData> {
  const rawQ = (params.q || '').trim();
  const searchType = params.type || 'all';
  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(50, Math.max(1, Number(params.limit) || 20));
  const offset = (page - 1) * limit;

  const results: { products: SearchResultItem[]; games: SearchResultItem[] } = {
    products: [],
    games: [],
  };

  let totalProducts = 0;
  let totalGames = 0;

  // 1. TÌM KIẾM SẢN PHẨM (STORE_PRODUCTS) & 2. TÌM KIẾM GAME (GAMES) — chạy song song qua Promise.all
  const runProductsSearch = async () => {
    if (!(searchType === 'all' || searchType === 'products')) return;
    const baseConditions: string[] = ["(is_active = 1 OR is_active IS NULL)"];
    const baseBinds: any[] = [];

    if (params.category) {
      baseConditions.push('(category = ? OR category_label LIKE ?)');
      baseBinds.push(params.category, `%${params.category}%`);
    }

    if (params.minPrice !== undefined && params.minPrice > 0) {
      baseConditions.push('current_price >= ?');
      baseBinds.push(params.minPrice);
    }

    if (params.maxPrice !== undefined && params.maxPrice > 0) {
      baseConditions.push('current_price <= ?');
      baseBinds.push(params.maxPrice);
    }

    const whereConditions = [...baseConditions];
    const queryBinds = [...baseBinds];
    const normQ = removeVietnameseTones(rawQ).toLowerCase();
    const slugQ = normQ.replace(/\s+/g, '-');

    if (rawQ) {
      whereConditions.push('(title LIKE ? OR game_name LIKE ? OR game_slug LIKE ? OR description LIKE ? OR game_slug LIKE ?)');
      const likeParam = `%${rawQ}%`;
      const slugParam = `%${slugQ}%`;
      queryBinds.push(likeParam, likeParam, likeParam, likeParam, slugParam);
    }

    const whereClause = whereConditions.join(' AND ');

    // Sắp xếp
    let orderClause = 'ORDER BY created_at DESC';
    if (params.sort === 'price_asc') {
      orderClause = 'ORDER BY current_price ASC';
    } else if (params.sort === 'price_desc') {
      orderClause = 'ORDER BY current_price DESC';
    } else if (params.sort === 'popular') {
      orderClause = 'ORDER BY sold_count DESC, created_at DESC';
    }

    try {
      // Nếu lọc rating > 5 (ví dụ rating=6), mọi sản phẩm tối đa 5 sao đều bị loại ngay lập tức
      if (params.rating !== undefined && params.rating > 5) {
        totalProducts = 0;
        results.products = [];
      } else {
        const ratingVal = params.rating && params.rating > 0 ? params.rating : 0;
        const ratingWhere = ratingVal > 0
          ? ` AND COALESCE((SELECT AVG(pr.rating) FROM product_reviews pr WHERE pr.product_id = store_products.id AND pr.status = 'approved'), 5) >= ?`
          : '';
        const ratingBinds = ratingVal > 0 ? [ratingVal] : [];

        const mapStoreProductRow = (r: any): SearchResultItem => {
          const price = Number(r.price_core ?? r.current_price ?? 0);
          const origPrice = Number(r.original_price ?? price);
          const stockQty = Math.max(0, Number(r.stock_quantity ?? 0));
          const soldCnt = Math.max(0, Number(r.sold_count ?? 0));
          const cover = r.cover_url || r.cover_image_url || r.game_icon_url || undefined;
          const pType = String(r.product_type || 'digital');
          return {
            id: String(r.id),
            title: String(r.title || ''),
            gameSlug: r.game_slug || undefined,
            gameName: r.game_name || undefined,
            game_slug: r.game_slug || '',
            game_name: r.game_name || '',
            priceCore: price,
            current_price: price,
            originalPrice: origPrice,
            original_price: origPrice,
            discountPercent: Number(r.discount_percent || 0),
            discount_percent: Number(r.discount_percent || 0),
            stockQuantity: stockQty,
            stock_quantity: stockQty,
            productType: pType,
            product_type: pType,
            ...(r.fulfillment_mode ? { fulfillment_mode: String(r.fulfillment_mode) } : {}),
            ...(r.external_platform !== undefined ? { external_platform: r.external_platform || null } : {}),
            ...(r.external_domain !== undefined ? { external_domain: r.external_domain || null } : {}),
            coverUrl: cover,
            cover_image_url: cover || '',
            game_icon_url: r.game_icon_url || cover || '',
            sellerId: r.seller_id || undefined,
            seller_id: r.seller_id || undefined,
            sellerName: r.seller_name || undefined,
            seller_name: r.seller_name || undefined,
            seller_status: r.seller_status ? String(r.seller_status).trim().toUpperCase() : undefined,
            seller_verified:
              r.seller_status
                ? String(r.seller_id || '').trim() !== 'seller_universal_mall' &&
                  String(r.seller_status).trim().toUpperCase() === 'ACTIVE'
                : undefined,
            is_official:
              r.seller_status
                ? String(r.seller_id || '').trim() === 'seller_universal_mall' &&
                  String(r.seller_status).trim().toUpperCase() === 'ACTIVE'
                : undefined,
            soldCount: soldCnt,
            sold_count: soldCnt,
            rating: Number(Number(r.avg_rating ?? 5).toFixed(1)),
            itemType: 'product' as const,
          };
        };

        const stockExpr = `CASE WHEN EXISTS (SELECT 1 FROM inventory_codes ic WHERE ic.product_id = store_products.id) THEN (SELECT COUNT(*) FROM inventory_codes ic WHERE ic.product_id = store_products.id AND ic.status = 'AVAILABLE') ELSE COALESCE(stock_quantity, 0) END`;

        const extPlatformFilter = String(params.externalPlatform || '').trim().toUpperCase();
        const skipStoreProductsMirror = Boolean(extPlatformFilter);
        const countRes = skipStoreProductsMirror
          ? { total: 0 }
          : await db
              .prepare(`SELECT COUNT(*) as total FROM store_products WHERE ${whereClause}${ratingWhere}`)
              .bind(...queryBinds, ...ratingBinds)
              .first<{ total: number }>();
        totalProducts = countRes?.total || 0;

        if (!skipStoreProductsMirror && (totalProducts > 0 || !rawQ)) {
          const listRes = await db
            .prepare(`
              SELECT id, title, game_slug, game_name, original_price,
                     current_price as price_core,
                     discount_percent,
                     ${stockExpr} as stock_quantity,
                     COALESCE(cover_image_url, game_icon_url, '') as cover_url,
                     COALESCE(game_icon_url, '') as game_icon_url,
                     sold_count,
                     seller_id,
                     COALESCE((SELECT AVG(pr.rating) FROM product_reviews pr WHERE pr.product_id = store_products.id AND pr.status = 'approved'), 5) as avg_rating
              FROM store_products
              WHERE ${whereClause}${ratingWhere}
              ${orderClause}
              LIMIT ? OFFSET ?
            `)
            .bind(...queryBinds, ...ratingBinds, limit, offset)
            .all<any>()
            .catch(async () =>
              db
                .prepare(`
                  SELECT id, title, game_slug, game_name, original_price,
                         current_price as price_core,
                         discount_percent,
                         COALESCE(stock_quantity, 0) as stock_quantity,
                         COALESCE(cover_image_url, game_icon_url, '') as cover_url,
                         COALESCE(game_icon_url, '') as game_icon_url,
                         sold_count,
                         seller_id,
                         5 as avg_rating
                  FROM store_products
                  WHERE ${whereClause}
                  ${orderClause}
                  LIMIT ? OFFSET ?
                `)
                .bind(...queryBinds, limit, offset)
                .all<any>()
            );

          const rows = listRes?.results || [];
          results.products = rows.map(mapStoreProductRow);
        } else if (!skipStoreProductsMirror) {
          // Fallback tìm kiếm tiếng Việt không dấu (vd: "lien quan" khớp "Liên Quân Mobile")
          const baseWhere = baseConditions.join(' AND ');
          const candRes = await db
            .prepare(`
              SELECT id, title, game_slug, game_name, description, original_price,
                     current_price as price_core,
                     discount_percent,
                     ${stockExpr} as stock_quantity,
                     COALESCE(cover_image_url, game_icon_url, '') as cover_url,
                     COALESCE(game_icon_url, '') as game_icon_url,
                     sold_count,
                     seller_id,
                     COALESCE((SELECT AVG(pr.rating) FROM product_reviews pr WHERE pr.product_id = store_products.id AND pr.status = 'approved'), 5) as avg_rating
              FROM store_products
              WHERE ${baseWhere}${ratingWhere}
              ${orderClause}
              LIMIT 400
            `)
            .bind(...baseBinds, ...ratingBinds)
            .all<any>()
            .catch(async () =>
              db
                .prepare(`
                  SELECT id, title, game_slug, game_name, description, original_price,
                         current_price as price_core,
                         discount_percent,
                         COALESCE(stock_quantity, 0) as stock_quantity,
                         COALESCE(cover_image_url, game_icon_url, '') as cover_url,
                         COALESCE(game_icon_url, '') as game_icon_url,
                         sold_count,
                         seller_id,
                         5 as avg_rating
                  FROM store_products
                  WHERE ${baseWhere}
                  ${orderClause}
                  LIMIT 400
                `)
                .bind(...baseBinds)
                .all<any>()
            );

          const matched = (candRes?.results || []).filter((r: any) => {
            const hay = removeVietnameseTones(
              `${r.title || ''} ${r.game_name || ''} ${r.game_slug || ''} ${r.description || ''}`
            ).toLowerCase();
            return hay.includes(normQ) || hay.includes(slugQ);
          });

          totalProducts = matched.length;
          results.products = matched.slice(offset, offset + limit).map(mapStoreProductRow);
        }

        // Also search approved active marketplace seller_products when room remains or direct query matches
        try {
          const spConds: string[] = [
            "UPPER(sp.status) = 'APPROVED'",
            'COALESCE(sp.is_paused, 0) = 0',
            'sp.deleted_at IS NULL',
            's.deleted_at IS NULL',
            "UPPER(s.status) IN ('ACTIVE', 'TRIAL')",
          ];
          const spBinds: any[] = [];
          if (params.minPrice !== undefined && params.minPrice > 0) {
            spConds.push('sp.price_core >= ?');
            spBinds.push(params.minPrice);
          }
          if (params.maxPrice !== undefined && params.maxPrice > 0) {
            spConds.push('sp.price_core <= ?');
            spBinds.push(params.maxPrice);
          }
          if (params.productType) {
            spConds.push('LOWER(COALESCE(sp.product_type, \'digital\')) = ?');
            spBinds.push(params.productType);
          }
          if (params.sellerId) {
            spConds.push('sp.seller_id = ?');
            spBinds.push(params.sellerId);
          }
          if (extPlatformFilter) {
            if (extPlatformFilter === 'INTERNAL') {
              spConds.push("UPPER(COALESCE(sp.fulfillment_mode, '')) != 'EXTERNAL_LINK'");
            } else if (extPlatformFilter === 'EXTERNAL_LINK') {
              spConds.push("UPPER(COALESCE(sp.fulfillment_mode, '')) = 'EXTERNAL_LINK'");
            } else {
              spConds.push("UPPER(COALESCE(sp.fulfillment_mode, '')) = 'EXTERNAL_LINK'");
              spConds.push("UPPER(COALESCE(sp.external_platform, '')) = ?");
              spBinds.push(extPlatformFilter);
            }
          }
          const spSqlWithExt = `
              SELECT sp.id, sp.name AS title, sp.game_slug, COALESCE(sp.game_name, sp.category_name, '') AS game_name,
                     sp.description, sp.price_core, COALESCE(sp.original_price_core, sp.price_core) AS original_price,
                     sp.product_type, sp.fulfillment_mode, sp.external_platform, sp.external_domain, sp.cover_url, sp.images_json,
                     sp.seller_id, s.name AS seller_name, s.status AS seller_status,
                     CASE
                       WHEN LOWER(COALESCE(sp.product_type, 'digital')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
                       THEN COALESCE(sp.stock_quantity, 0)
                       ELSE (SELECT COUNT(*) FROM seller_codes sc WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id) AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL)
                     END AS stock_quantity,
                     (SELECT COUNT(*) FROM seller_orders so WHERE so.product_id = sp.id AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED')) AS sold_count
              FROM seller_products sp
              INNER JOIN sellers s ON sp.seller_id = s.id
              WHERE ${spConds.join(' AND ')}
              ORDER BY sp.created_at DESC
              LIMIT 200
            `;
          const spRes = await db
            .prepare(spSqlWithExt)
            .bind(...spBinds)
            .all<any>()
            .catch(async () => {
              if (extPlatformFilter) return { results: [] as any[] };
              return await db
                .prepare(spSqlWithExt.replace('sp.external_platform, sp.external_domain, ', ''))
                .bind(...spBinds)
                .all<any>();
            });

          const existingIndexById = new Map<string, number>();
          results.products.forEach((p, idx) => existingIndexById.set(p.id, idx));
          const spToAppend: SearchResultItem[] = [];
          for (const r of spRes?.results || []) {
            const idStr = String(r.id);
            const existingIdx = existingIndexById.get(idStr);
            if (existingIdx === undefined && rawQ) {
              const hay = removeVietnameseTones(
                `${r.title || ''} ${r.game_name || ''} ${r.game_slug || ''} ${r.description || ''} ${r.seller_name || ''}`
              ).toLowerCase();
              if (!hay.includes(normQ) && !hay.includes(slugQ)) continue;
            }
            let firstImg = r.cover_url || '';
            if (!firstImg && r.images_json) {
              try {
                const arr = JSON.parse(r.images_json);
                if (Array.isArray(arr) && arr[0]) firstImg = String(arr[0]);
              } catch {}
            }
            const mapped = mapStoreProductRow({
              ...r,
              cover_url: firstImg,
              game_icon_url: firstImg,
              avg_rating: 5,
            });
            if (existingIdx !== undefined) {
              // Authoritative seller_products overrides stale store_products mirror (live seller_codes IN_STOCK & seller_id)
              const prev = results.products[existingIdx];
              results.products[existingIdx] = {
                ...prev,
                ...mapped,
                coverUrl: mapped.coverUrl || prev.coverUrl,
                cover_image_url: mapped.cover_image_url || prev.cover_image_url,
                game_icon_url: mapped.game_icon_url || prev.game_icon_url,
                rating: prev.rating,
              };
            } else {
              spToAppend.push(mapped);
            }
          }

          if (spToAppend.length > 0) {
            totalProducts += spToAppend.length;
            if (skipStoreProductsMirror) {
              results.products = spToAppend.slice(offset, offset + limit);
            } else {
              const remaining = Math.max(0, limit - results.products.length);
              if (remaining > 0) {
                results.products.push(...spToAppend.slice(0, remaining));
              }
            }
          }
        } catch {
          // Graceful fallback if seller_products/sellers tables absent in minimal unit tests
        }
      }
    } catch (err) {
      console.warn('[searchUnified products error]', err);
    }
  };

  // 2. TÌM KIẾM GAME (GAMES)
  const runGamesSearch = async () => {
    if (!(searchType === 'all' || searchType === 'games')) return;
    if (rawQ) {
      try {
        const normQ = removeVietnameseTones(rawQ).toLowerCase();
        const slugQ = normQ.replace(/\s+/g, '-');
        const likeParam = `%${rawQ}%`;
        const slugParam = `%${slugQ}%`;
        const ratingCond = params.rating && params.rating > 0 ? ' AND COALESCE(rating, 5) >= ?' : '';
        const ratingBind = params.rating && params.rating > 0 ? [params.rating] : [];

        const countRes = await db
          .prepare(`SELECT COUNT(*) as total FROM games WHERE (name LIKE ? OR slug LIKE ? OR publisher LIKE ? OR slug LIKE ?)${ratingCond}`)
          .bind(likeParam, likeParam, likeParam, slugParam, ...ratingBind)
          .first<{ total: number }>();
        totalGames = countRes?.total || 0;

        if (totalGames > 0) {
          const gamesRes = await db
            .prepare(`
              SELECT id, slug, name, publisher, icon_url, banner_url, rating
              FROM games
              WHERE (name LIKE ? OR slug LIKE ? OR publisher LIKE ? OR slug LIKE ?)${ratingCond}
              ORDER BY rating DESC
              LIMIT ? OFFSET ?
            `)
            .bind(likeParam, likeParam, likeParam, slugParam, ...ratingBind, limit, offset)
            .all<any>();

          const gRows = gamesRes?.results || [];
          results.games = gRows.map((g: any) => ({
            id: g.id || g.slug,
            title: g.name,
            slug: g.slug,
            gameSlug: g.slug,
            gameName: g.name,
            priceCore: 0,
            coverUrl: g.icon_url || g.banner_url || undefined,
            rating: g.rating || 5,
            itemType: 'game',
          }));
        } else {
          // Fallback tìm kiếm tiếng Việt không dấu cho bảng games
          const candGames = await db
            .prepare(`SELECT id, slug, name, publisher, icon_url, banner_url, rating FROM games WHERE 1=1${ratingCond} ORDER BY rating DESC LIMIT 800`)
            .bind(...ratingBind)
            .all<any>();

          const matchedGames = (candGames?.results || []).filter((g: any) => {
            const hay = removeVietnameseTones(`${g.name || ''} ${g.slug || ''} ${g.publisher || ''}`).toLowerCase();
            return hay.includes(normQ) || hay.includes(slugQ);
          });

          totalGames = matchedGames.length;
          results.games = matchedGames.slice(offset, offset + limit).map((g: any) => ({
            id: g.id || g.slug,
            title: g.name,
            slug: g.slug,
            gameSlug: g.slug,
            gameName: g.name,
            priceCore: 0,
            coverUrl: g.icon_url || g.banner_url || undefined,
            rating: g.rating || 5,
            itemType: 'game',
          }));
        }
      } catch (err) {
        console.warn('[searchUnified games error]', err);
      }
    }
  };

  await Promise.all([runProductsSearch(), runGamesSearch()]);

  const maxTotal = Math.max(totalProducts, totalGames);
  const totalPages = Math.ceil(maxTotal / limit) || 1;

  return {
    success: true,
    query: rawQ,
    results,
    pagination: {
      page,
      limit,
      totalProducts,
      totalGames,
      totalPages,
    },
  };
}
