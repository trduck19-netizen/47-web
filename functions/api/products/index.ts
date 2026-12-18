import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';
import {
  evaluateAdminHolidayGate,
  getMarketplaceConfig,
  resolveEffectiveStorefrontPresetId,
} from '../../services/marketplace_service';
import { isHolidayPresetId } from '../../../src/components/seller/storefrontThemes';
import { secureRandomFloat } from '../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/products
 * Multi-industry product listing (pagination, filter by industry, category, physical/digital type, search)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const industryId = url.searchParams.get('industry_id') || url.searchParams.get('industry') || '';
    const categoryId = url.searchParams.get('category_id') || url.searchParams.get('category') || '';
    const productType = url.searchParams.get('product_type') || url.searchParams.get('type') || '';
    const search = url.searchParams.get('search') || url.searchParams.get('q') || '';
    const sort = url.searchParams.get('sort') || 'newest';
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['is_active = 1'];
    const params: any[] = [];

    if (industryId && industryId !== 'all') {
      conditions.push('industry_id = ?');
      params.push(industryId);
    }

    if (categoryId && categoryId !== 'all') {
      conditions.push('category_id = ?');
      params.push(categoryId);
    }

    if (productType) {
      conditions.push('product_type = ?');
      params.push(productType);
    }

    if (search.trim()) {
      conditions.push('(title LIKE ? OR description LIKE ? OR brand_name LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    let orderBy = 'ORDER BY created_at DESC';
    if (sort === 'price_asc') orderBy = 'ORDER BY current_price ASC';
    else if (sort === 'price_desc') orderBy = 'ORDER BY current_price DESC';
    else if (sort === 'rating') orderBy = 'ORDER BY rating_avg DESC';
    else if (sort === 'sold') orderBy = 'ORDER BY sold_count DESC';

    const countQuery = `SELECT COUNT(*) as total FROM products ${whereClause}`;
    const totalRow = await env.DB.prepare(countQuery).bind(...params).first<any>();
    const total = Number(totalRow?.total || 0);

    const rawTotalRow = await env.DB.prepare('SELECT COUNT(*) as total FROM products').first<any>().catch(() => ({ total: 0 }));
    const rawTotal = Number(rawTotalRow?.total || 0);

    const query = `
      SELECT id, title, slug, industry_id, category_id, product_type,
             original_price, current_price, discount_percent, stock_quantity,
             thumbnail_url, images_json, description, specifications_json,
             brand_name, weight_grams, warehouse_address,
             rating_avg, rating_count, sold_count, is_active,
             created_at, updated_at
      FROM products
      ${whereClause}
      ${orderBy}
      LIMIT ? OFFSET ?
    `;

    const { results } = await env.DB.prepare(query).bind(...params, limit, offset).all<any>();

    let items = (results || []).map((p: any) => {
      let images: string[] = [];
      let specs: Record<string, any> = {};
      try {
        const parsedImages = JSON.parse(p.images_json || '[]');
        if (Array.isArray(parsedImages)) images = parsedImages.filter(Boolean);
      } catch {}
      try {
        const parsedSpecs = JSON.parse(p.specifications_json || '{}');
        if (parsedSpecs && typeof parsedSpecs === 'object') specs = parsedSpecs;
      } catch {}
      const normalizePhysicalCover = (u: string): string =>
        u === '/game_icons/physical-default.webp' ? '/game_icons/physical-default.webp?v=2' : u;
      images = images.map(normalizePhysicalCover);
      const rawCover =
        p.thumbnail_url ||
        images[0] ||
        (String(p.product_type || '').toLowerCase() === 'physical' ? '/game_icons/physical-default.webp?v=2' : '');
      const resolvedCover = normalizePhysicalCover(rawCover);
      const resolvedImages = images.length > 0 ? images : [resolvedCover].filter(Boolean);
      const resolvedWeight =
        p.weight_grams !== undefined && p.weight_grams !== null
          ? Number(p.weight_grams)
          : (specs.weight_grams !== undefined && specs.weight_grams !== null ? Number(specs.weight_grams) : null);
      const resolvedWarehouse = p.warehouse_address || specs.warehouse_address || specs.origin || '';
      const resolvedWarrantyHours =
        specs.warranty_hours !== undefined && specs.warranty_hours !== null
          ? Number(specs.warranty_hours)
          : null;
      const resolvedBrand = p.brand_name || specs.brand || specs.seller_name || '';

      return {
        ...p,
        game_slug: p.slug || p.category_id || p.industry_id || '',
        cover_image_url: resolvedCover,
        game_icon_url: resolvedCover,
        images: resolvedImages,
        product_images: resolvedImages,
        weight_grams: resolvedWeight,
        warehouse_address: resolvedWarehouse,
        warranty_hours: resolvedWarrantyHours,
        seller_name: resolvedBrand,
        brand: resolvedBrand,
        origin: resolvedWarehouse || specs.origin || '',
        specifications: specs,
      };
    });

    let effectiveTotal = total;
    let effectiveRawTotal = rawTotal;

    // Fallback/Unified: if the products table is empty, automatically load approved products from active stores (seller_products)
    if (total === 0 && (!industryId || industryId === 'all') && (!categoryId || categoryId === 'all')) {
      try {
        const sCountRow = await env.DB.prepare(`
          SELECT COUNT(*) as total 
          FROM seller_products sp
          INNER JOIN sellers s ON sp.seller_id = s.id
          WHERE sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status IN ('ACTIVE', 'TRIAL')
        `).first<any>().catch(() => ({ total: 0 }));
        const sTotal = Number(sCountRow?.total || 0);

        if (sTotal > 0) {
          const mConfig = await getMarketplaceConfig(env.DB);
          const adminHolidayGate = evaluateAdminHolidayGate(mConfig);
          const { results: sResults } = await env.DB.prepare(`
            SELECT 
              sp.id, sp.name AS title, sp.id AS slug, sp.game_slug, 'all' AS industry_id, 'all' AS category_id,
              COALESCE(sp.product_type, 'digital') AS product_type,
              sp.original_price_core AS original_price, sp.price_core AS current_price,
              0 AS discount_percent,
              CASE
                WHEN LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE'
                  THEN COALESCE(sp.stock_quantity, 0)
                ELSE COALESCE(sc_agg.available_codes, 0)
              END AS stock_quantity,
              sp.cover_url AS thumbnail_url,
              sp.cover_url AS cover_image_url,
              sp.cover_url AS game_icon_url,
              sp.description,
              sp.weight_grams,
              sp.warehouse_address,
              sp.warranty_hours,
              sp.seller_id,
              sp.fulfillment_mode,
              sp.external_platform,
              sp.external_domain,
              s.slug AS seller_slug,
              s.name AS seller_name,
              s.status AS seller_status,
              s.name AS brand_name,
              s.name AS brand,
              COALESCE(s.banner_preset, 'aurora_indigo') AS _s_banner_preset,
              COALESCE(s.holiday_opt_in, 0) AS _s_holiday_opt_in,
              COALESCE(s.holiday_fx_enabled, 1) AS _s_holiday_fx_enabled,
              COALESCE(s.holiday_preset, '') AS _s_holiday_preset,
              sp.warehouse_address AS origin,
              5.0 AS rating_avg, 10 AS rating_count, COALESCE(sc_agg.sold_codes, 0) AS sold_count,
              1 AS is_active,
              sp.created_at, sp.updated_at
            FROM seller_products sp
            INNER JOIN sellers s ON sp.seller_id = s.id
            LEFT JOIN (
              SELECT product_id,
                SUM(CASE WHEN status = 'IN_STOCK' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS available_codes,
                SUM(CASE WHEN status = 'SOLD' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS sold_codes
              FROM seller_codes
              GROUP BY product_id
            ) sc_agg ON COALESCE(NULLIF(sp.origin_product_id, ''), sp.id) = sc_agg.product_id
            WHERE sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL AND s.deleted_at IS NULL AND s.status IN ('ACTIVE', 'TRIAL')
            ORDER BY sp.created_at DESC
            LIMIT ? OFFSET ?
          `).bind(limit, offset).all<any>();

          items = (sResults || []).map((sp: any) => {
            const rawSpCover =
              sp.thumbnail_url ||
              (String(sp.product_type || '').toLowerCase() === 'physical' ? '/game_icons/physical-default.webp?v=2' : '');
            const spCover =
              rawSpCover === '/game_icons/physical-default.webp'
                ? '/game_icons/physical-default.webp?v=2'
                : rawSpCover;
            const {
              _s_banner_preset,
              _s_holiday_opt_in,
              _s_holiday_fx_enabled,
              _s_holiday_preset,
              ...cleanSp
            } = sp;
            const optIn = Number(_s_holiday_opt_in || 0) === 1;
            const effPreset = resolveEffectiveStorefrontPresetId({
              bannerPreset: optIn ? _s_holiday_preset || _s_banner_preset : _s_banner_preset,
              holidayOptIn: optIn,
              fallbackBrandPreset: _s_banner_preset,
              adminGate: adminHolidayGate,
            });
            const resolvedSellerStatus = String(sp.seller_status || '').trim().toUpperCase();
            const isOfficialStore = String(sp.seller_id || '').trim() === 'seller_universal_mall' && resolvedSellerStatus === 'ACTIVE';
            const isSellerVerified = !isOfficialStore && resolvedSellerStatus === 'ACTIVE';
            return {
              ...cleanSp,
              seller_status: resolvedSellerStatus || undefined,
              seller_verified: isSellerVerified,
              is_official: isOfficialStore,
              thumbnail_url: spCover,
              cover_image_url: spCover,
              game_icon_url: spCover,
              seller_banner_preset: isHolidayPresetId(effPreset) ? effPreset : '',
              seller_holiday_fx_enabled: _s_holiday_fx_enabled === undefined ? true : Number(_s_holiday_fx_enabled) !== 0,
              images: [spCover].filter(Boolean),
              product_images: [spCover].filter(Boolean),
              specifications: {},
            };
          });
          effectiveTotal = sTotal;
          effectiveRawTotal = sTotal;
        }
      } catch (e) {
        console.warn('[/api/products seller_products fallback error]', e);
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        data: items,
        pagination: {
          page,
          limit,
          total: effectiveTotal,
          raw_total_rows: effectiveRawTotal,
          totalPages: Math.ceil(effectiveTotal / limit),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading product list.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/products
 * Create a new multi-industry product (with SKU variant management)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'PRODUCTS_FULL');
    let isAuthorized = adminCheck.authorized;
    if (!isAuthorized) {
      const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'PRODUCTS_FULL');
      if (aiCheck.authorized) isAuthorized = true;
    }

    if (!isAuthorized) {
      return new Response(
        JSON.stringify({ success: false, message: 'You do not have permission to create products (PRODUCTS_FULL or Admin required).' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      title,
      slug,
      industry_id,
      category_id,
      product_type = 'physical',
      original_price = 0,
      current_price = 0,
      discount_percent = 0,
      stock_quantity = 0,
      thumbnail_url,
      images = [],
      description = '',
      specifications = {},
      brand_name = '',
      variants = [],
    } = body;

    if (!title || !industry_id) {
      return new Response(
        JSON.stringify({ success: false, message: 'Product name and industry (industry_id) are required.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const id = `prd_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
    const effectiveSlug = slug || `${title.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${secureRandomFloat().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    const imagesJson = typeof images === 'string' ? images : JSON.stringify(images);
    const specsJson = typeof specifications === 'string' ? specifications : JSON.stringify(specifications);

    await env.DB.prepare(`
      INSERT INTO products (
        id, title, slug, industry_id, category_id, product_type,
        original_price, current_price, discount_percent, stock_quantity,
        thumbnail_url, images_json, description, specifications_json,
        brand_name, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).bind(
      id,
      title,
      effectiveSlug,
      industry_id,
      category_id || null,
      product_type,
      original_price,
      current_price,
      discount_percent,
      stock_quantity,
      thumbnail_url || null,
      imagesJson,
      description,
      specsJson,
      brand_name,
      nowIso,
      nowIso
    ).run();

    // Insert variants if provided
    if (Array.isArray(variants) && variants.length > 0) {
      for (const v of variants) {
        const vId = `var_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
        const sku = v.sku || `SKU_${id}_${secureRandomFloat().toString(36).slice(2, 6).toUpperCase()}`;
        const attrJson = JSON.stringify(v.attributes || {});
        await env.DB.prepare(`
          INSERT INTO product_variants (
            id, product_id, sku, variant_name, attributes_json,
            price, original_price, stock_quantity, image_url, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
        `).bind(
          vId,
          id,
          sku,
          v.variant_name || 'Default',
          attrJson,
          v.price || current_price,
          v.original_price || original_price,
          v.stock_quantity || 0,
          v.image_url || thumbnail_url || null
        ).run().catch(() => {});
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Product created successfully!',
        data: { id, title, slug: effectiveSlug },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error creating product.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
