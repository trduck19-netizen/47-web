import { ensureSchemaUpgrades, lastSchemaTiming } from '../../services/d1_service';
import { searchUnified, SearchQueryParams } from '../../services/search_service';
import {
  enhanceSearchResultsWithHybridRrf,
  recordZeroResultSearch,
} from '../../services/hybrid_search_service';

interface Env {
  DB: D1Database;
  AI?: any;
  PRODUCT_VECTOR_INDEX?: any;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/search: Multi-tier search and filtering on D1 database (Products & Games)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const reqStart = Date.now();
  const { request, env } = context;
  const colo = String((request as any).cf?.colo || 'unknown');

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database is not configured.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    const schemaStart = Date.now();
    await ensureSchemaUpgrades(env.DB);
    const schemaMs = Date.now() - schemaStart;

    const url = new URL(request.url);
    const q = url.searchParams.get('q') || '';
    const type = (url.searchParams.get('type') as any) || 'all';
    const category = url.searchParams.get('category') || undefined;
    const sellerId = url.searchParams.get('seller_id') || undefined;
    const productType = (url.searchParams.get('product_type') as any) || undefined;
    const externalPlatform = url.searchParams.get('external_platform') || undefined;
    const minPrice = url.searchParams.get('min_price') ? Number(url.searchParams.get('min_price')) : undefined;
    const maxPrice = url.searchParams.get('max_price') ? Number(url.searchParams.get('max_price')) : undefined;
    const ratingParam = url.searchParams.get('rating') || url.searchParams.get('min_rating');
    const rating = ratingParam ? Number(ratingParam) : undefined;
    const sort = (url.searchParams.get('sort') as any) || 'popular';
    const page = url.searchParams.get('page') ? Number(url.searchParams.get('page')) : 1;
    const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 20;

    const params: SearchQueryParams = {
      q,
      type,
      category,
      sellerId,
      productType,
      externalPlatform,
      minPrice,
      maxPrice,
      rating,
      sort,
      page,
      limit,
    };

    const searchStart = Date.now();
    const lexicalData = await searchUnified(env.DB, params);
    const searchData =
      q.trim().length >= 2 && (type === 'all' || type === 'products')
        ? await enhanceSearchResultsWithHybridRrf({
            db: env.DB,
            env,
            query: q,
            searchData: lexicalData,
            limit,
            category,
            sellerId,
            productType,
            minPrice,
            maxPrice,
          })
        : { ...lexicalData, search_mode: 'LEXICAL_ONLY' };

    const totalHits =
      (Array.isArray(searchData?.products) ? searchData.products.length : 0) +
      (Array.isArray(searchData?.games) ? searchData.games.length : 0);
    if (totalHits === 0 && q.trim().length >= 2) {
      const recPromise = recordZeroResultSearch(env.DB, q, category).catch(() => {});
      if (typeof context.waitUntil === 'function') {
        context.waitUntil(recPromise);
      } else {
        await recPromise;
      }
    }
    const searchMs = Date.now() - searchStart;
    const d1TotalMs = schemaMs + searchMs;
    const totalMs = Date.now() - reqStart;

    return new Response(JSON.stringify(searchData), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'X-Timing-D1-Ms': String(d1TotalMs),
        'X-Timing-Total-Ms': String(totalMs),
        'Server-Timing': `schema;dur=${schemaMs},schema_mig_select;dur=${lastSchemaTiming.migSelectMs},schema_ddl;dur=${lastSchemaTiming.ddlMs},search_queries;dur=${searchMs},d1_total;dur=${d1TotalMs},total;dur=${totalMs};desc="colo=${colo}"`,
      },
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Error processing search request.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
