import { getCatalogEpoch, matchesIfNoneMatch } from '../../../services/cache_service';
import { getPublicReadDb } from '../../../services/d1_read_replica_service';

interface Env {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, If-None-Match',
  'Access-Control-Expose-Headers': 'ETag, X-Catalog-Epoch, X-Cache-Status, X-Build-Id',
  'Content-Type': 'application/json; charset=utf-8',
};

const MAX_STORE_PRODUCTS_LIMIT = 200;
const D1_IN_PARAM_CHUNK_SIZE = 80;

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Public store product listing (§6.1: never expose real stock counts)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const readDb = getPublicReadDb(env) || env.DB;
    if (!readDb) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const slug = (params.slug as string || '').toLowerCase().trim();
    const reqHeaders = request?.headers;
    const urlObj = request?.url ? new URL(request.url) : null;
    const rawLimitParam = urlObj?.searchParams.get('limit') ?? null;
    const parsedLimit = rawLimitParam !== null ? Number.parseInt(rawLimitParam, 10) : MAX_STORE_PRODUCTS_LIMIT;
    const effectiveLimit = Number.isFinite(parsedLimit)
      ? Math.max(1, Math.min(MAX_STORE_PRODUCTS_LIMIT, parsedLimit))
      : MAX_STORE_PRODUCTS_LIMIT;

    const hasIfNoneMatch = Boolean(reqHeaders?.get('If-None-Match'));
    const explicitBypass = Boolean(urlObj?.searchParams.has('fresh') || urlObj?.searchParams.has('nocache'));
    const bypassCache =
      explicitBypass ||
      (!hasIfNoneMatch && Boolean(reqHeaders?.get('Cache-Control')?.includes('no-cache')));
    const currentEpoch = await getCatalogEpoch(
      readDb,
      bypassCache ? { bypassMicroCache: true } : undefined
    );
    const etag = `W/"store-prods-${encodeURIComponent(slug)}-${effectiveLimit}-${currentEpoch}"`;
    const publicCacheControl = bypassCache
      ? 'no-cache, no-store, must-revalidate'
      : 'public, max-age=15, stale-while-revalidate=60';

    if (!bypassCache && matchesIfNoneMatch(reqHeaders?.get('If-None-Match') ?? null, etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ...CORS_HEADERS,
          'Cache-Control': publicCacheControl,
          'ETag': etag,
          'X-Catalog-Epoch': currentEpoch,
          'X-Cache-Status': 'NOT-MODIFIED',
        },
      });
    }

    const responseCacheHeaders = {
      ...CORS_HEADERS,
      'Cache-Control': publicCacheControl,
      'ETag': etag,
      'X-Catalog-Epoch': currentEpoch,
      'X-Cache-Status': bypassCache ? 'BYPASS' : 'DYNAMIC',
    };

    let seller: any = null;
    try {
      seller = await readDb
        .prepare(
          "SELECT id, name, slug, avatar_url, COALESCE(reputation_score, 100) AS reputation_score, status, is_vacation FROM sellers WHERE slug = ? AND deleted_at IS NULL LIMIT 1"
        )
        .bind(slug)
        .first<any>();
    } catch (err: any) {
      if (!/avatar_url|reputation_score/i.test(String(err?.message || ''))) throw err;
      seller = await readDb
        .prepare(
          "SELECT id, name, slug, NULL AS avatar_url, 100 AS reputation_score, status, is_vacation FROM sellers WHERE slug = ? AND deleted_at IS NULL LIMIT 1"
        )
        .bind(slug)
        .first<any>();
    }

    if (!seller || (seller.status !== 'TRIAL' && seller.status !== 'ACTIVE')) {
      return new Response(
        JSON.stringify({ success: false, error: 'Store does not exist or is not open yet.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (seller.is_vacation) {
      return new Response(
        JSON.stringify({
          success: true,
          is_vacation: true,
          products: [],
          message: 'Store is currently on vacation.',
        }),
        { status: 200, headers: responseCacheHeaders }
      );
    }

    const products = await readDb
      .prepare(`
        SELECT 
          sp.id, sp.seller_id, sp.game_slug, sp.game_name,
          sp.industry_id, sp.category_name, sp.shop_category, sp.sku,
          sp.images_json, sp.specs_json, sp.variants_json,
          sp.fulfillment_mode, sp.external_platform, sp.external_domain, sp.buyer_note_prompt, COALESCE(sp.is_featured, 0) as is_featured,
          sp.name, sp.cover_url,
          sp.description, sp.price_core, sp.original_price_core, sp.warranty_type,
          sp.warranty_hours, sp.warranty_policy_text, sp.usage_guide_text, sp.delivery_type, COALESCE(sp.product_type, 'digital') as product_type,
          COALESCE(sp.stock_quantity, 0) as stock_quantity,
          sp.weight_grams, sp.warehouse_address, sp.created_at,
          sp.billing_mode, sp.billing_interval_hours, sp.billing_unit_price_core, sp.billing_deposit_core, sp.billing_grace_minutes,
          sp.is_affiliate, sp.origin_seller_id, sp.origin_product_id,
          s_orig.name as supplier_name,
          (
            SELECT sal.show_supplier FROM seller_affiliate_listings sal
            WHERE sal.reseller_product_id = sp.id LIMIT 1
          ) as show_supplier,
          (
            SELECT COUNT(*) FROM seller_codes sc
            WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id) AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
          ) as stock_count,
          (
            SELECT COUNT(*) FROM seller_orders so
            WHERE so.product_id = sp.id AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED')
          ) as sold_count
        FROM seller_products sp
        LEFT JOIN sellers s_orig ON sp.origin_seller_id = s_orig.id
        WHERE sp.seller_id = ? AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
        ORDER BY COALESCE(sp.is_featured, 0) DESC, sp.created_at DESC
        LIMIT ?
      `)
      .bind(seller.id, effectiveLimit)
      .all<any>();

    const rawRows = products.results || [];
    // Batch-resolve R2_FILE digital delivery modes and ACTIVE release counts in <= 50-param chunks (strictly under D1's 100 bind-param cap)
    const r2DeliveryModeByProd = new Map<string, string>();
    const activeReleaseCountByProd = new Map<string, number>();
    if (rawRows.length > 0) {
      const targetProdIds = Array.from(
        new Set(rawRows.map((p: any) => String(p.origin_product_id || p.id || '').trim()).filter(Boolean))
      );
      if (targetProdIds.length > 0) {
        const chunkSize = Math.min(D1_IN_PARAM_CHUNK_SIZE, 50);
        const chunks: string[][] = [];
        for (let i = 0; i < targetProdIds.length; i += chunkSize) {
          chunks.push(targetProdIds.slice(i, i + chunkSize));
        }
        await Promise.all(
          chunks.map(async (chunk) => {
            const ph = chunk.map(() => '?').join(', ');
            const [dcRes, relRes] = await Promise.all([
              readDb.prepare(
                `SELECT product_id, delivery_mode FROM seller_product_digital_configs WHERE product_id IN (${ph})`
              )
                .bind(...chunk)
                .all<{ product_id: string; delivery_mode?: string }>()
                .catch(() => ({ results: [] })),
              readDb.prepare(
                `SELECT product_id, COUNT(*) AS cnt FROM seller_product_releases WHERE product_id IN (${ph}) AND status = 'ACTIVE' GROUP BY product_id`
              )
                .bind(...chunk)
                .all<{ product_id: string; cnt: number }>()
                .catch(() => ({ results: [] })),
            ]);
            for (const row of dcRes?.results || []) {
              if (row?.product_id) r2DeliveryModeByProd.set(String(row.product_id), String(row.delivery_mode || '').toUpperCase());
            }
            for (const row of relRes?.results || []) {
              if (row?.product_id) activeReleaseCountByProd.set(String(row.product_id), Number(row.cnt || 0));
            }
          })
        );
      }
    }

    const safeProducts = rawRows.map((p) => {
      let images: string[] = [];
      let specs: any[] = [];
      let variants: any[] = [];
      try {
        if (p.images_json) {
          const arr = JSON.parse(p.images_json);
          if (Array.isArray(arr)) images = arr.filter((u: any) => typeof u === 'string' && u.trim()).slice(0, 10);
        }
      } catch {}
      if (images.length === 0 && p.cover_url) {
        images = [p.cover_url];
      }
      try {
        if (p.specs_json) {
          const arr = JSON.parse(p.specs_json);
          if (Array.isArray(arr)) specs = arr;
        }
      } catch {}
      try {
        if (p.variants_json) {
          const arr = JSON.parse(p.variants_json);
          if (Array.isArray(arr)) variants = arr;
        }
      } catch {}

      const sourceProdId = String(p.origin_product_id || p.id || '').trim();
      const isR2FileProduct =
        String(p.fulfillment_mode || '').toUpperCase() === 'R2_FILE' ||
        r2DeliveryModeByProd.get(sourceProdId) === 'R2_FILE';
      const activeR2ReleaseCount = activeReleaseCountByProd.get(sourceProdId) || 0;
      const isStockQtyMode =
        String(p.product_type || '').toLowerCase() === 'physical' ||
        String(p.fulfillment_mode || '').toUpperCase() === 'MANUAL_SERVICE';

      const resolvedSellerStatus = String((seller as any).status || '').trim().toUpperCase();
      const isOfficialStore = String(p.seller_id || seller.id || '').trim() === 'seller_universal_mall' && resolvedSellerStatus === 'ACTIVE';
      const isSellerVerified = !isOfficialStore && resolvedSellerStatus === 'ACTIVE';

      return {
        id: p.id,
        seller_id: p.seller_id,
        seller_name: seller.name,
        seller_slug: (seller as any).slug || '',
        seller_avatar_url: (seller as any).avatar_url || null,
        seller_reputation_score: Number((seller as any).reputation_score ?? 100),
        seller_status: resolvedSellerStatus || undefined,
        seller_verified: isSellerVerified,
        is_official: isOfficialStore,
        game_slug: p.game_slug,
        game_name: p.category_name || p.game_name,
        industry_id: p.industry_id || 'other',
        category_name: p.category_name || p.game_name || '',
        shop_category: p.shop_category || '',
        sku: p.sku || '',
        name: p.name,
        cover_url: images[0] || p.cover_url,
        images,
        specs,
        variants,
        fulfillment_mode: p.fulfillment_mode || (String(p.product_type || '').toLowerCase() === 'physical' ? 'SHIPPING' : 'AUTO_VAULT'),
        external_platform: p.external_platform || null,
        external_domain: p.external_domain || null,
        buyer_note_prompt: p.buyer_note_prompt || '',
        is_featured: Number(p.is_featured || 0) === 1,
        description: p.description,
        price_core: p.price_core,
        original_price_core: p.original_price_core,
        warranty_type: p.warranty_type,
        warranty_hours: p.warranty_hours,
        warranty_policy_text: p.warranty_policy_text ?? null,
        usage_guide_text: p.usage_guide_text ?? null,
        delivery_type: p.delivery_type,
        product_type: p.product_type || 'digital',
        stock_quantity: isStockQtyMode ? Number(p.stock_quantity || 0) : undefined,
        weight_grams: p.weight_grams,
        warehouse_address: p.warehouse_address,
        billing_mode: p.billing_mode || 'ONE_TIME',
        billing_interval_hours: Number(p.billing_interval_hours || 24),
        billing_unit_price_core: p.billing_unit_price_core ?? null,
        billing_deposit_core: Number(p.billing_deposit_core || 0),
        billing_grace_minutes: Number(p.billing_grace_minutes || 60),
        sold_count: Number(p.sold_count || 0),
        created_at: p.created_at,
        has_stock: isStockQtyMode
          ? Number(p.stock_quantity || 0) > 0
          : isR2FileProduct
            ? activeR2ReleaseCount > 0
            : (p.stock_count || 0) > 0,
        is_affiliate: p.is_affiliate === 1,
        supplier_name: (p.is_affiliate === 1 && p.show_supplier !== 0) ? p.supplier_name : null,
        show_supplier: p.show_supplier !== 0,
      };
    });

    return new Response(
      JSON.stringify({
        success: true,
        is_vacation: false,
        products: safeProducts,
      }),
      { status: 200, headers: responseCacheHeaders }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
