import { verifyStoreApiAccess } from '../../../services/store_api_service';
import {
  DealHunterError,
  DealPlatform,
  SellerDealHunterConfigRow,
  ensureDealHunterSchema,
  normalizeDealKeywords,
  validateSafeDealImageUrl,
  validateSafeOutboundDealUrl,
} from '../../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const ALLOW_METHODS = 'GET, HEAD, POST, PUT, DELETE, OPTIONS';
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW_METHODS,
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }),
    { status: 405, headers: { ...HEADERS, Allow: ALLOW_METHODS } }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW_METHODS } });

async function requireUnlockedSeller(request: Request, env: Env, writeMode: boolean) {
  await ensureDealHunterSchema(env.DB);
  const storeAuth = await verifyStoreApiAccess(request, env as any, {
    requiredRole: 'ANY',
    allowReadOnly: !writeMode,
  });
  if (!storeAuth.authorized || !storeAuth.seller) {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_UNAUTHORIZED',
          error: storeAuth.error || 'Please sign in to the Seller Portal.',
        }),
        { status: storeAuth.status || 401, headers: HEADERS }
      ),
    };
  }
  const roleStr = String(storeAuth.role || '').toUpperCase();
  if (!['OWNER', 'MARKETING'].includes(roleStr)) {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          code: 'INSUFFICIENT_SELLER_ROLE',
          error: 'Only the Store Owner (OWNER) or Marketing Manager (MARKETING) can manage Deal Hunter inventory.',
        }),
        { status: 403, headers: HEADERS }
      ),
    };
  }
  if (writeMode) {
    const cfg = await env.DB.prepare('SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
      .bind(storeAuth.seller.id)
      .first<SellerDealHunterConfigRow>();
    if (cfg && Number(cfg.admin_locked) === 1) {
      return {
        ok: false as const,
        response: new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_DEAL_HUNTER_LOCKED',
            error: cfg.lock_reason
              ? `Deal Hunter catalog for this store is locked by Platform Admin: ${cfg.lock_reason}`
              : 'Deal Hunter catalog for this store is locked by Platform Admin.',
          }),
          { status: 403, headers: HEADERS }
        ),
      };
    }
  }
  return { ok: true as const, seller: storeAuth.seller };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed();

  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
      { status: 503, headers: HEADERS }
    );
  }
  try {
    const guard = await requireUnlockedSeller(request, env, false);
    if (!guard.ok) return guard.response;

    const [offersRes, vouchersRes] = await Promise.all([
      env.DB.prepare(
        `SELECT id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
                title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
                rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
                video_live_discount_vnd, linked_internal_product_id, is_active, created_at, updated_at
         FROM deal_hunter_curated_offers
         WHERE scope_seller_id = ?
         ORDER BY updated_at DESC
         LIMIT 100`
      )
        .bind(guard.seller.id)
        .all(),
      env.DB.prepare(
        `SELECT id, scope_seller_id, platform, code, title, category_keyword, external_shop_id,
                discount_type, discount_value, max_discount_vnd, min_order_vnd, valid_until, is_active, created_at
         FROM deal_hunter_vouchers
         WHERE scope_seller_id = ?
         ORDER BY created_at DESC
         LIMIT 100`
      )
        .bind(guard.seller.id)
        .all(),
    ]);

    const payload = {
      success: true,
      offers: offersRes.results || [],
      vouchers: vouchersRes.results || [],
    };
    return new Response(method === 'HEAD' ? null : JSON.stringify(payload), { status: 200, headers: HEADERS });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Failed to load store Deal Hunter catalog.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

function parseFiniteIntField(raw: unknown, fallback: number | null, min: number, max = 1_000_000_000): number | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

function parseFiniteFloatField(raw: unknown, fallback: number | null, min: number, max: number): number | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

async function upsertSellerEntity(env: Env, sellerId: string, body: any, isUpdate: boolean): Promise<Response> {
  const entityType = String(body?.entity_type || (body?.code && !body?.target_url ? 'voucher' : 'offer'))
    .trim()
    .toLowerCase();
  const nowIso = new Date().toISOString();

  if (entityType === 'voucher') {
    const id = isUpdate ? String(body?.id || '').trim() : `dhv_${crypto.randomUUID()}`;
    if (isUpdate && !id) {
      return new Response(
        JSON.stringify({ success: false, code: 'MISSING_ID', error: 'Missing voucher ID (id).' }),
        { status: 400, headers: HEADERS }
      );
    }
    const platformRaw = String(body?.platform || 'SHOPEE').trim().toUpperCase();
    if (!['SHOPEE', 'TIKTOK', 'ALL'].includes(platformRaw)) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_PLATFORM', error: 'Invalid voucher platform.' }),
        { status: 400, headers: HEADERS }
      );
    }
    const code = String(body?.code || '').trim().toUpperCase().slice(0, 40);
    const title = String(body?.title || '').trim().slice(0, 160);
    const discountType = String(body?.discount_type || 'PERCENT').trim().toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENT';
    const discountValue = parseFiniteIntField(body?.discount_value, null, 1);
    const maxDiscountVnd = parseFiniteIntField(body?.max_discount_vnd, 50000, 0);
    const minOrderVnd = parseFiniteIntField(body?.min_order_vnd, 0, 0);
    if (!code || !title || discountValue === null || maxDiscountVnd === null || minOrderVnd === null) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_VOUCHER_FIELDS',
          error: 'Please enter a valid code, title, and numeric discount / minimum order fields.',
        }),
        { status: 400, headers: HEADERS }
      );
    }
    const categoryKeyword = String(body?.category_keyword || '').trim().slice(0, 80);
    const externalShopId = String(body?.external_shop_id || '').trim().slice(0, 40);
    const validUntil = body?.valid_until ? String(body.valid_until).trim().slice(0, 40) : null;
    const isActive = body?.is_active === false || body?.is_active === 0 ? 0 : 1;

    if (isUpdate) {
      const res = await env.DB.prepare(
        `UPDATE deal_hunter_vouchers
         SET platform = ?, code = ?, title = ?, category_keyword = ?, external_shop_id = ?,
             discount_type = ?, discount_value = ?, max_discount_vnd = ?, min_order_vnd = ?,
             valid_until = ?, is_active = ?
         WHERE id = ? AND scope_seller_id = ?`
      )
        .bind(
          platformRaw,
          code,
          title,
          categoryKeyword,
          externalShopId,
          discountType,
          discountValue,
          maxDiscountVnd,
          minOrderVnd,
          validUntil,
          isActive,
          id,
          sellerId
        )
        .run();
      if (Number(res.meta?.changes || 0) === 0) {
        return new Response(
          JSON.stringify({ success: false, code: 'VOUCHER_NOT_FOUND', error: 'Voucher not found in your store.' }),
          { status: 404, headers: HEADERS }
        );
      }
    } else {
      await env.DB.prepare(
        `INSERT INTO deal_hunter_vouchers (
          id, scope_seller_id, platform, code, title, category_keyword, external_shop_id,
          discount_type, discount_value, max_discount_vnd, min_order_vnd, valid_until, is_active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          id,
          sellerId,
          platformRaw,
          code,
          title,
          categoryKeyword,
          externalShopId,
          discountType,
          discountValue,
          maxDiscountVnd,
          minOrderVnd,
          validUntil,
          isActive,
          nowIso
        )
        .run();
    }

    const saved = await env.DB.prepare('SELECT * FROM deal_hunter_vouchers WHERE id = ? AND scope_seller_id = ? LIMIT 1')
      .bind(id, sellerId)
      .first();
    return new Response(JSON.stringify({ success: true, entity_type: 'voucher', voucher: saved }), {
      status: isUpdate ? 200 : 201,
      headers: HEADERS,
    });
  }

  // Offer CRUD
  const id = isUpdate ? String(body?.id || '').trim() : `dho_${crypto.randomUUID()}`;
  if (isUpdate && !id) {
    return new Response(
      JSON.stringify({ success: false, code: 'MISSING_ID', error: 'Missing deal ID (id).' }),
      { status: 400, headers: HEADERS }
    );
  }
  const platformRaw = String(body?.platform || '').trim().toUpperCase() as DealPlatform;
  if (platformRaw !== 'SHOPEE' && platformRaw !== 'TIKTOK') {
    return new Response(
      JSON.stringify({ success: false, code: 'INVALID_PLATFORM', error: 'Platform must be SHOPEE or TIKTOK.' }),
      { status: 400, headers: HEADERS }
    );
  }
  const title = String(body?.title || '').trim().slice(0, 200);
  const listedPriceVnd = parseFiniteIntField(body?.listed_price_vnd, null, 1);
  if (!title || listedPriceVnd === null) {
    return new Response(
      JSON.stringify({ success: false, code: 'INVALID_OFFER_FIELDS', error: 'Please enter a valid product title and price (> 0).' }),
      { status: 400, headers: HEADERS }
    );
  }

  const sellerCfg = await env.DB.prepare('SELECT credential_mode FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<{ credential_mode?: string }>();
  const requireCanonicalProductHost = String(sellerCfg?.credential_mode || 'PLATFORM_POOL').toUpperCase() !== 'SELLER_CUSTOM';

  const targetUrl = validateSafeOutboundDealUrl(String(body?.target_url || ''), {
    requireCanonicalProductHost,
  });
  if (!targetUrl) {
    return new Response(
      JSON.stringify({ success: false, code: 'MISSING_TARGET_URL', error: 'Please enter a valid target Shopee/TikTok URL.' }),
      { status: 400, headers: HEADERS }
    );
  }
  const rawVideoUrl = String(body?.video_live_deal_url || '').trim();
  const videoLiveDealUrl = rawVideoUrl
    ? validateSafeOutboundDealUrl(rawVideoUrl, {
        requireCanonicalProductHost,
        allowShopeeVideo: true,
      })
    : '';
  const videoLiveDiscountVnd = parseFiniteIntField(body?.video_live_discount_vnd, 0, 0);
  const parsedOrigPrice = parseFiniteIntField(body?.original_price_vnd, listedPriceVnd, 0);
  const ratingStar = parseFiniteFloatField(body?.rating_star, 4.9, 1, 5);
  const soldCount = parseFiniteIntField(body?.sold_count, 0, 0);
  const commissionPct = parseFiniteFloatField(body?.commission_pct, 8.0, 0, 80);
  if (
    videoLiveDiscountVnd === null ||
    parsedOrigPrice === null ||
    ratingStar === null ||
    soldCount === null ||
    commissionPct === null
  ) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'INVALID_NUMERIC_FIELD',
        error: 'One or more numeric fields (original price, video/live discount, rating, sales count, commission %) are invalid.',
      }),
      { status: 400, headers: HEADERS }
    );
  }
  const originalPriceVnd = Math.max(listedPriceVnd, parsedOrigPrice);
  const externalShopId = String(body?.external_shop_id || '').trim().slice(0, 40);
  const externalItemId = String(body?.external_item_id || '').trim().slice(0, 40);
  const shopName = String(body?.shop_name || '').trim().slice(0, 120);
  const imageUrl = validateSafeDealImageUrl(body?.image_url);
  const isMall = body?.is_mall ? 1 : 0;
  const isActive = body?.is_active === false || body?.is_active === 0 ? 0 : 1;

  // Enforce ownership check on linked_internal_product_id if provided
  let linkedInternalProductId: string | null = null;
  if (body?.linked_internal_product_id) {
    const candidatePid = String(body.linked_internal_product_id).trim();
    const ownProd = await env.DB.prepare(
      'SELECT id, fulfillment_mode FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1'
    )
      .bind(candidatePid, sellerId)
      .first<{ id: string; fulfillment_mode?: string }>();
    if (!ownProd) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_LINKED_PRODUCT',
          error: 'Linked internal marketplace product must belong to your own store.',
        }),
        { status: 403, headers: HEADERS }
      );
    }
    if (String(ownProd.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'EXTERNAL_LINK_DEAL_FORBIDDEN',
          error: 'External link products (EXTERNAL_LINK) cannot be attached to Deal Hunter.',
        }),
        { status: 400, headers: HEADERS }
      );
    }
    linkedInternalProductId = ownProd.id;
  }

  const normalizedKeywords =
    normalizeDealKeywords(String(body?.normalized_keywords || '') || title).join(' ') || title.toLowerCase();

  if (isUpdate) {
    const res = await env.DB.prepare(
      `UPDATE deal_hunter_curated_offers
       SET platform = ?, external_shop_id = ?, external_item_id = ?, normalized_keywords = ?,
           title = ?, image_url = ?, listed_price_vnd = ?, original_price_vnd = ?,
           shop_name = ?, is_mall = ?, rating_star = ?, sold_count = ?, commission_pct = ?,
           target_url = ?, video_live_deal_url = ?, video_live_discount_vnd = ?,
           linked_internal_product_id = ?, is_active = ?, updated_at = ?
       WHERE id = ? AND scope_seller_id = ?`
    )
      .bind(
        platformRaw,
        externalShopId,
        externalItemId,
        normalizedKeywords,
        title,
        imageUrl,
        listedPriceVnd,
        originalPriceVnd,
        shopName,
        isMall,
        ratingStar,
        soldCount,
        commissionPct,
        targetUrl,
        videoLiveDealUrl,
        videoLiveDiscountVnd,
        linkedInternalProductId,
        isActive,
        nowIso,
        id,
        sellerId
      )
      .run();
    if (Number(res.meta?.changes || 0) === 0) {
      return new Response(
        JSON.stringify({ success: false, code: 'OFFER_NOT_FOUND', error: 'Deal not found in your store.' }),
        { status: 404, headers: HEADERS }
      );
    }
  } else {
    await env.DB.prepare(
      `INSERT INTO deal_hunter_curated_offers (
        id, scope_seller_id, platform, external_shop_id, external_item_id, normalized_keywords,
        title, image_url, listed_price_vnd, original_price_vnd, shop_name, is_mall,
        rating_star, sold_count, commission_pct, target_url, video_live_deal_url,
        video_live_discount_vnd, linked_internal_product_id, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        sellerId,
        platformRaw,
        externalShopId,
        externalItemId,
        normalizedKeywords,
        title,
        imageUrl,
        listedPriceVnd,
        originalPriceVnd,
        shopName,
        isMall,
        ratingStar,
        soldCount,
        commissionPct,
        targetUrl,
        videoLiveDealUrl,
        videoLiveDiscountVnd,
        linkedInternalProductId,
        isActive,
        nowIso,
        nowIso
      )
      .run();
  }

  const saved = await env.DB.prepare('SELECT * FROM deal_hunter_curated_offers WHERE id = ? AND scope_seller_id = ? LIMIT 1')
    .bind(id, sellerId)
    .first();
  return new Response(JSON.stringify({ success: true, entity_type: 'offer', offer: saved }), {
    status: isUpdate ? 200 : 201,
    headers: HEADERS,
  });
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'POST') return methodNotAllowed();
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }
    const guard = await requireUnlockedSeller(request, env, true);
    if (!guard.ok) return guard.response;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }),
        { status: 400, headers: HEADERS }
      );
    }
    return await upsertSellerEntity(env, guard.seller.id, body, false);
  } catch (err: any) {
    if (err instanceof DealHunterError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'CREATE_FAILED', error: err?.message || 'Failed to create Deal Hunter record.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'PUT') return methodNotAllowed();
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }
    const guard = await requireUnlockedSeller(request, env, true);
    if (!guard.ok) return guard.response;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }),
        { status: 400, headers: HEADERS }
      );
    }
    return await upsertSellerEntity(env, guard.seller.id, body, true);
  } catch (err: any) {
    if (err instanceof DealHunterError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'UPDATE_FAILED', error: err?.message || 'Failed to update Deal Hunter record.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'DELETE') return methodNotAllowed();
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }
    const guard = await requireUnlockedSeller(request, env, true);
    if (!guard.ok) return guard.response;

    const url = new URL(request.url);
    let body: any = {};
    if (request.headers.get('Content-Type')?.includes('application/json')) {
      body = await request.json().catch(() => ({}));
    }
    const id = String(url.searchParams.get('id') || body?.id || '').trim();
    const entityType = String(url.searchParams.get('entity_type') || body?.entity_type || 'offer')
      .trim()
      .toLowerCase();

    if (!id) {
      return new Response(
        JSON.stringify({ success: false, code: 'MISSING_ID', error: 'Missing record ID to delete (id).' }),
        { status: 400, headers: HEADERS }
      );
    }

    const table = entityType === 'voucher' ? 'deal_hunter_vouchers' : 'deal_hunter_curated_offers';
    const res = await env.DB.prepare(`DELETE FROM ${table} WHERE id = ? AND scope_seller_id = ?`)
      .bind(id, guard.seller.id)
      .run();

    if (Number(res.meta?.changes || 0) === 0) {
      return new Response(
        JSON.stringify({ success: false, code: 'NOT_FOUND', error: 'Record not found in your store.' }),
        { status: 404, headers: HEADERS }
      );
    }

    return new Response(JSON.stringify({ success: true, deleted_id: id, entity_type: entityType }), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, code: 'DELETE_FAILED', error: err?.message || 'Failed to delete Deal Hunter record.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'GET' || method === 'HEAD') return onRequestGet(context);
  if (method === 'POST') return onRequestPost(context);
  if (method === 'PUT') return onRequestPut(context);
  if (method === 'DELETE') return onRequestDelete(context);
  return methodNotAllowed();
};
