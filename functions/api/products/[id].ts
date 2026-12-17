import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';
import { getCatalogEpoch, matchesIfNoneMatch } from '../../services/cache_service';
import { getPublicReadDb } from '../../services/d1_read_replica_service';
import {
  normalizeCompatibilityTags,
  normalizeLicenseType,
  normalizeRefundPolicyCode,
  normalizeWarrantyHours,
} from '../../services/contract_sla_service';

const PRODUCT_GET_CORS_HEADERS = {
  ...CORS_HEADERS,
  'Access-Control-Allow-Headers': `${CORS_HEADERS['Access-Control-Allow-Headers']}, If-None-Match`,
  'Access-Control-Expose-Headers': 'ETag, X-Catalog-Epoch, X-Cache-Status, X-Build-Id',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: PRODUCT_GET_CORS_HEADERS });
};

/**
 * Fallback lookup for seller storefront products (`seller_products`) when not present in `products`.
 * Returns a normalized payload compatible with both StoreProduct / ProductDetailModal and PublicStoreView.
 */
async function findSellerProductForPublic(db: D1Database, idOrSlug: string): Promise<any | null> {
  const baseSelectTail = `
      (
        SELECT COUNT(*) FROM seller_codes sc
        WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id)
          AND sc.status = 'IN_STOCK'
          AND sc.deleted_at IS NULL
      ) AS stock_count,
      (
        SELECT COUNT(*) FROM seller_orders so
        WHERE so.product_id = sp.id AND so.status IN ('PAID', 'DELIVERED', 'COMPLETED')
      ) AS sold_count
    FROM seller_products sp
    INNER JOIN sellers s ON sp.seller_id = s.id
    WHERE (sp.id = ? OR LOWER(sp.id) = LOWER(?))
      AND UPPER(sp.status) IN ('APPROVED', 'ACTIVE')
      AND COALESCE(sp.is_paused, 0) = 0
      AND sp.deleted_at IS NULL
      AND s.deleted_at IS NULL
      AND UPPER(s.status) IN ('ACTIVE', 'TRIAL')
    LIMIT 1
  `;
  let sp: any = null;
  try {
    sp = await db
      .prepare(
        `SELECT sp.*, s.slug AS seller_slug, s.name AS seller_name, s.status AS seller_status,
                s.avatar_url AS seller_avatar_url, COALESCE(s.reputation_score, 100) AS seller_reputation_score,
                COALESCE(s.seller_kyc_tier, 'BASIC') AS seller_kyc_tier, ${baseSelectTail}`
      )
      .bind(idOrSlug, idOrSlug)
      .first<any>();
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/no such table/i.test(msg)) return null;
    if (!/seller_kyc_tier|avatar_url|reputation_score/i.test(msg)) throw err;
    sp = await db
      .prepare(
        `SELECT sp.*, s.slug AS seller_slug, s.name AS seller_name, s.status AS seller_status,
                NULL AS seller_avatar_url, 100 AS seller_reputation_score,
                'BASIC' AS seller_kyc_tier, ${baseSelectTail}`
      )
      .bind(idOrSlug, idOrSlug)
      .first<any>();
  }

  if (!sp) return null;

  let images: string[] = [];
  let specifications: any = {};
  let parsedVariants: any[] = [];

  try {
    const rawImgs = JSON.parse(sp.images_json || '[]');
    if (Array.isArray(rawImgs)) {
      images = rawImgs.filter((u: unknown) => typeof u === 'string' && u.trim()).slice(0, 10);
    }
  } catch {}
  if (images.length === 0 && sp.cover_url) {
    images = [String(sp.cover_url)];
  }
  const coverUrl = images[0] || sp.cover_url || '';

  try {
    if (sp.specs_json) {
      specifications = JSON.parse(sp.specs_json);
    }
  } catch {}

  try {
    const rawVars = JSON.parse(sp.variants_json || '[]');
    if (Array.isArray(rawVars)) {
      parsedVariants = rawVars.map((v: any, idx: number) => {
        const price = Number(v?.price ?? v?.price_core ?? sp.price_core ?? 0);
        const origPrice = Number(v?.original_price ?? v?.original_price_core ?? sp.original_price_core ?? price);
        return {
          ...v,
          id: v?.id || `${sp.id}_var_${idx + 1}`,
          name: String(v?.name || v?.variant_name || sp.name || ''),
          price,
          price_core: price,
          original_price: origPrice,
          stock_quantity: typeof v?.stock_quantity === 'number' ? v.stock_quantity : undefined,
        };
      });
    }
  } catch {}

  const targetProdId = String(sp.origin_product_id || sp.id || '').trim() || String(sp.id);
  const spFulfillmentUpper = String(sp.fulfillment_mode || '').toUpperCase();
  const digitalCfg = await db
    .prepare(
      `SELECT delivery_mode, trial_mode, trial_duration_seconds, trial_max_calls,
              trial_daily_shop_quota, preview_r2_key, preview_file_name, preview_size_bytes
       FROM seller_product_digital_configs
       WHERE product_id = ?
       LIMIT 1`
    )
    .bind(targetProdId)
    .first<any>()
    .catch(() => null);
  const isR2FileMode =
    spFulfillmentUpper === 'R2_FILE' ||
    String(digitalCfg?.delivery_mode || '').toUpperCase() === 'R2_FILE';
  let latestR2Release: any = null;
  if (isR2FileMode) {
    latestR2Release = await db
      .prepare(
        `SELECT id, version, file_name, file_size_bytes, sha256_hex, changelog, created_at
         FROM seller_product_releases
         WHERE product_id = ? AND status = 'ACTIVE'
         ORDER BY created_at DESC, rowid DESC LIMIT 1`
      )
      .bind(targetProdId)
      .first<any>()
      .catch(() => null);
  }
  const rawTrialMode = String(digitalCfg?.trial_mode || 'NONE').trim().toUpperCase();
  const resolvedTrialMode =
    rawTrialMode === 'R2_PREVIEW' || rawTrialMode === 'REMOTE_MCP_TRIAL' ? rawTrialMode : 'NONE';
  const isStockQtyMode =
    String(sp.product_type || '').toLowerCase() === 'physical' ||
    spFulfillmentUpper === 'MANUAL_SERVICE';
  const resolvedStock = isR2FileMode
    ? latestR2Release
      ? Math.max(Number(sp.stock_quantity ?? 0), 999)
      : 0
    : isStockQtyMode
      ? Number(sp.stock_quantity ?? 0)
      : Number(sp.stock_count ?? 0);

  const resolvedSellerStatus = String(sp.seller_status || '').trim().toUpperCase();
  const isOfficialStore = String(sp.seller_id || '').trim() === 'seller_universal_mall' && resolvedSellerStatus === 'ACTIVE';
  const isSellerVerified = !isOfficialStore && resolvedSellerStatus === 'ACTIVE';

  const rawWarrantyTypeClean = String(sp.warranty_type || '').trim();
  const rawWarrantyTypeUpper = rawWarrantyTypeClean.toUpperCase();
  const resolvedWarrantyHours = normalizeWarrantyHours(
    sp.warranty_hours,
    rawWarrantyTypeUpper === 'NONE' || rawWarrantyTypeUpper === '0H' ? 0 : 24
  );
  const resolvedWarrantyType =
    resolvedWarrantyHours === 0
      ? 'NONE'
      : rawWarrantyTypeClean && rawWarrantyTypeUpper !== 'NONE' && rawWarrantyTypeUpper !== '0H'
        ? rawWarrantyTypeClean
        : `${resolvedWarrantyHours}H`;
  const resolvedWarrantyPolicyText =
    resolvedWarrantyHours > 0 && sp.warranty_policy_text
      ? String(sp.warranty_policy_text).trim() || null
      : null;
  const resolvedUsageGuideText = sp.usage_guide_text ? String(sp.usage_guide_text).trim() || null : null;

  const paymentActiveGateways: string[] = [];
  if (spFulfillmentUpper !== 'EXTERNAL_LINK' && sp.seller_id) {
    const gatewayStmts = [
      db
        .prepare(
          'SELECT is_enabled, admin_locked, bank_name, account_number, webhook_key_hash FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1'
        )
        .bind(sp.seller_id),
      db
        .prepare(
          'SELECT is_active, admin_locked, partner_code, access_key_encrypted, secret_key_encrypted FROM seller_momo_config WHERE seller_id = ? LIMIT 1'
        )
        .bind(sp.seller_id),
      db
        .prepare(
          'SELECT is_active, admin_locked, provider, api_key_encrypted, x402_wallet_address FROM seller_crypto_config WHERE seller_id = ? LIMIT 1'
        )
        .bind(sp.seller_id),
      db
        .prepare(
          'SELECT is_active, admin_locked, private_key_encrypted FROM seller_alipay_config WHERE seller_id = ? LIMIT 1'
        )
        .bind(sp.seller_id),
      db
        .prepare(
          'SELECT COUNT(*) as cnt FROM seller_qr_gateways WHERE seller_id = ? AND is_enabled = 1 AND COALESCE(admin_locked, 0) = 0'
        )
        .bind(sp.seller_id),
    ];
    let sepayRow: any = null;
    let momoRow: any = null;
    let cryptoRow: any = null;
    let alipayRow: any = null;
    let uqrRow: any = null;
    if (typeof (db as any).batch === 'function') {
      try {
        const batchRes = await db.batch(gatewayStmts);
        const hasSelectResults =
          Array.isArray(batchRes) &&
          batchRes.length === gatewayStmts.length &&
          batchRes.every((entry: any) => Array.isArray(entry?.results));
        if (hasSelectResults) {
          sepayRow = batchRes[0]?.results?.[0] ?? null;
          momoRow = batchRes[1]?.results?.[0] ?? null;
          cryptoRow = batchRes[2]?.results?.[0] ?? null;
          alipayRow = batchRes[3]?.results?.[0] ?? null;
          uqrRow = batchRes[4]?.results?.[0] ?? null;
        } else {
          [sepayRow, momoRow, cryptoRow, alipayRow, uqrRow] = await Promise.all(
            gatewayStmts.map((stmt) => stmt.first<any>().catch(() => null))
          );
        }
      } catch {
        [sepayRow, momoRow, cryptoRow, alipayRow, uqrRow] = await Promise.all(
          gatewayStmts.map((stmt) => stmt.first<any>().catch(() => null))
        );
      }
    } else {
      [sepayRow, momoRow, cryptoRow, alipayRow, uqrRow] = await Promise.all(
        gatewayStmts.map((stmt) => stmt.first<any>().catch(() => null))
      );
    }
    if (
      sepayRow &&
      Number(sepayRow.is_enabled) === 1 &&
      Number(sepayRow.admin_locked) !== 1 &&
      sepayRow.webhook_key_hash &&
      String(sepayRow.bank_name || '').trim() &&
      String(sepayRow.account_number || '').trim()
    ) {
      paymentActiveGateways.push('SEPAY');
    }
    if (
      momoRow &&
      Number(momoRow.is_active) === 1 &&
      Number(momoRow.admin_locked) !== 1 &&
      String(momoRow.partner_code || '').trim() &&
      momoRow.access_key_encrypted &&
      momoRow.secret_key_encrypted
    ) {
      paymentActiveGateways.push('MOMO');
    }
    if (
      cryptoRow &&
      Number(cryptoRow.is_active) === 1 &&
      Number(cryptoRow.admin_locked) !== 1 &&
      (cryptoRow.api_key_encrypted || cryptoRow.x402_wallet_address)
    ) {
      paymentActiveGateways.push(
        String(cryptoRow.provider || '').toUpperCase() === 'X402_DIRECT' ? 'X402' : 'CRYPTO'
      );
    }
    if (
      alipayRow &&
      Number(alipayRow.is_active) === 1 &&
      Number(alipayRow.admin_locked) !== 1 &&
      alipayRow.private_key_encrypted
    ) {
      paymentActiveGateways.push('ALIPAY');
    }
    if (Number(uqrRow?.cnt || 0) > 0) {
      paymentActiveGateways.push('UNIVERSAL_QR');
    }
  }

  return {
    id: String(sp.id),
    slug: String(sp.id),
    title: String(sp.name || ''),
    name: String(sp.name || ''),
    game_slug: sp.game_slug || '',
    game_name: sp.category_name || sp.game_name || '',
    industry_id: sp.industry_id || 'other',
    category_id: sp.industry_id || 'other',
    category_name: sp.category_name || sp.game_name || '',
    product_type: sp.product_type || 'digital',
    fulfillment_mode: sp.fulfillment_mode || (String(sp.product_type || '').toLowerCase() === 'physical' ? 'SHIPPING' : 'AUTO_VAULT'),
    delivery_mode: isR2FileMode ? 'R2_FILE' : digitalCfg?.delivery_mode || undefined,
    latest_release: latestR2Release || undefined,
    trial_mode: resolvedTrialMode,
    trial_max_calls: Number(digitalCfg?.trial_max_calls || 3),
    trial_duration_seconds: Number(digitalCfg?.trial_duration_seconds || 900),
    trial_daily_shop_quota: Number(digitalCfg?.trial_daily_shop_quota || 20),
    preview_file_name: digitalCfg?.preview_file_name ? String(digitalCfg.preview_file_name) : null,
    preview_size_bytes: Number(digitalCfg?.preview_size_bytes || 0),
    trial_preview_ready: Boolean(digitalCfg?.preview_r2_key),
    external_platform: sp.external_platform || null,
    external_domain: sp.external_domain || null,
    delivery_type: sp.delivery_type || 'AUTO',
    current_price: Number(sp.price_core || 0),
    price_core: Number(sp.price_core || 0),
    original_price: Number(sp.original_price_core || sp.price_core || 0),
    original_price_core: sp.original_price_core != null ? Number(sp.original_price_core) : null,
    discount_percent: 0,
    stock_quantity: resolvedStock,
    sold_count: Number(sp.sold_count || 0),
    thumbnail_url: coverUrl,
    cover_image_url: coverUrl,
    cover_url: coverUrl,
    game_icon_url: coverUrl,
    images,
    product_images: images,
    description: sp.description ? String(sp.description).trim() : '',
    weight_grams: sp.weight_grams ?? null,
    warehouse_address: sp.warehouse_address || '',
    warranty_type: resolvedWarrantyType,
    warranty_hours: resolvedWarrantyHours,
    warranty_policy_text: resolvedWarrantyPolicyText,
    usage_guide_text: resolvedUsageGuideText,
    license_type: normalizeLicenseType(sp.license_type),
    artifact_format: sp.artifact_format || null,
    refund_policy_code: normalizeRefundPolicyCode(sp.refund_policy_code),
    compatibility_tags: normalizeCompatibilityTags(sp.compatibility_tags_json),
    seller_kyc_tier: String(sp.seller_kyc_tier || 'BASIC').toUpperCase(),
    billing_mode: sp.billing_mode || 'ONE_TIME',
    billing_interval_hours: Number(sp.billing_interval_hours || 24),
    billing_unit_price_core: sp.billing_unit_price_core ?? null,
    billing_deposit_core: Number(sp.billing_deposit_core || 0),
    billing_grace_minutes: Number(sp.billing_grace_minutes || 60),
    buyer_note_prompt: sp.buyer_note_prompt || '',
    seller_id: String(sp.seller_id),
    seller_slug: String(sp.seller_slug || ''),
    seller_name: String(sp.seller_name || ''),
    seller_avatar_url: sp.seller_avatar_url ? String(sp.seller_avatar_url) : null,
    seller_reputation_score: Number(sp.seller_reputation_score ?? 100),
    seller_status: resolvedSellerStatus || undefined,
    seller_verified: isSellerVerified,
    is_official: isOfficialStore,
    payment_active_gateways: paymentActiveGateways,
    brand_name: String(sp.seller_name || ''),
    brand: String(sp.seller_name || ''),
    origin: sp.warehouse_address || '',
    specifications,
    variants: parsedVariants,
    is_affiliate: Number(sp.is_affiliate || 0) === 1,
    origin_product_id: sp.origin_product_id || null,
    is_active: 1,
    created_at: sp.created_at,
    updated_at: sp.updated_at,
  };
}

async function findStoreProductForPublic(db: D1Database, idOrSlug: string): Promise<any | null> {
  const row = await db
    .prepare(
      `SELECT sp.*,
         CASE
           WHEN EXISTS (SELECT 1 FROM inventory_codes ic WHERE ic.product_id = sp.id)
           THEN (SELECT COUNT(*) FROM inventory_codes ic WHERE ic.product_id = sp.id AND ic.status = 'AVAILABLE')
           ELSE COALESCE(sp.stock_quantity, 0)
         END AS resolved_stock_quantity,
         CASE
           WHEN EXISTS (SELECT 1 FROM inventory_codes ic WHERE ic.product_id = sp.id)
           THEN (SELECT COUNT(*) FROM inventory_codes ic WHERE ic.product_id = sp.id AND ic.status = 'SOLD')
           ELSE COALESCE(sp.sold_count, 0)
         END AS resolved_sold_count
       FROM store_products sp
       WHERE (sp.id = ? OR LOWER(sp.game_slug) = LOWER(?))
         AND (sp.is_active = 1 OR sp.is_active IS NULL)
       LIMIT 1`
    )
    .bind(idOrSlug, idOrSlug)
    .first<any>()
    .catch(() => null);

  if (!row) return null;
  const coverUrl = row.cover_image_url || row.game_icon_url || '';
  return {
    ...row,
    id: String(row.id),
    title: String(row.title || ''),
    name: String(row.title || ''),
    game_slug: String(row.game_slug || ''),
    game_name: String(row.game_name || ''),
    current_price: Number(row.current_price ?? 0),
    price_core: Number(row.current_price ?? 0),
    original_price: Number(row.original_price ?? row.current_price ?? 0),
    stock_quantity: Math.max(0, Number(row.resolved_stock_quantity ?? row.stock_quantity ?? 0)),
    sold_count: Math.max(0, Number(row.resolved_sold_count ?? row.sold_count ?? 0)),
    cover_image_url: coverUrl,
    game_icon_url: row.game_icon_url || coverUrl,
    images: coverUrl ? [coverUrl] : [],
    product_type: row.product_type || 'digital',
    is_active: 1,
  };
}

/**
 * GET /api/products/:id
 * Product details with all variants, supporting products, seller_products, and store_products tables
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const idOrSlug = String(params.id || '').trim();

  try {
    const readDb = getPublicReadDb(env) || env.DB;
    if (!readDb) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: PRODUCT_GET_CORS_HEADERS }
      );
    }

    const reqHeaders = request?.headers;
    const urlObj = request?.url ? new URL(request.url) : null;
    const hasIfNoneMatch = Boolean(reqHeaders?.get('If-None-Match'));
    const explicitBypass = Boolean(urlObj?.searchParams.has('fresh') || urlObj?.searchParams.has('nocache'));
    const bypassCache =
      explicitBypass ||
      (!hasIfNoneMatch && Boolean(reqHeaders?.get('Cache-Control')?.includes('no-cache')));
    const currentEpoch = await getCatalogEpoch(
      readDb,
      bypassCache ? { bypassMicroCache: true } : undefined
    );
    const etag = `W/"product-${encodeURIComponent(idOrSlug)}-${currentEpoch}"`;
    const publicCacheControl = bypassCache
      ? 'no-cache, no-store, must-revalidate'
      : 'public, max-age=15, stale-while-revalidate=60';

    if (!bypassCache && matchesIfNoneMatch(reqHeaders?.get('If-None-Match') ?? null, etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ...PRODUCT_GET_CORS_HEADERS,
          'Cache-Control': publicCacheControl,
          'ETag': etag,
          'X-Catalog-Epoch': currentEpoch,
          'X-Cache-Status': 'NOT-MODIFIED',
        },
      });
    }

    const responseCacheHeaders = {
      ...PRODUCT_GET_CORS_HEADERS,
      'Cache-Control': publicCacheControl,
      'ETag': etag,
      'X-Catalog-Epoch': currentEpoch,
      'X-Cache-Status': bypassCache ? 'BYPASS' : 'DYNAMIC',
    };

    let product: any = null;
    try {
      product = await readDb
        .prepare(`
          SELECT id, title, slug, industry_id, category_id, product_type,
                 original_price, current_price, discount_percent, stock_quantity,
                 thumbnail_url, images_json, description, specifications_json,
                 brand_name, rating_avg, rating_count, sold_count, is_active,
                 created_at, updated_at, weight_grams, warehouse_address
          FROM products
          WHERE id = ? OR slug = ?
          LIMIT 1
        `)
        .bind(idOrSlug, idOrSlug)
        .first<any>();
    } catch (prodErr: any) {
      const msg = String(prodErr?.message || '');
      if (/no such table/i.test(msg)) {
        product = null;
      } else if (/no such column/i.test(msg)) {
        product = await readDb
          .prepare(`
            SELECT * FROM products
            WHERE id = ? OR slug = ?
            LIMIT 1
          `)
          .bind(idOrSlug, idOrSlug)
          .first<any>();
      } else {
        throw prodErr;
      }
    }

    if (!product) {
      const sellerProduct = await findSellerProductForPublic(readDb, idOrSlug);
      if (sellerProduct) {
        return new Response(
          JSON.stringify({ success: true, data: sellerProduct }),
          { status: 200, headers: responseCacheHeaders }
        );
      }
      const storeProduct = await findStoreProductForPublic(readDb, idOrSlug);
      if (storeProduct) {
        return new Response(
          JSON.stringify({ success: true, data: storeProduct }),
          { status: 200, headers: responseCacheHeaders }
        );
      }
      return new Response(
        JSON.stringify({ success: false, message: 'Product not found.' }),
        { status: 404, headers: PRODUCT_GET_CORS_HEADERS }
      );
    }

    let images = [];
    let specifications = {};
    try { images = JSON.parse(product.images_json || '[]'); } catch {}
    try { specifications = JSON.parse(product.specifications_json || '{}'); } catch {}

    // Fetch product variants
    const { results: variants } = await readDb
      .prepare(`
        SELECT id, sku, variant_name, attributes_json, price, original_price, stock_quantity, image_url, is_active
        FROM product_variants
        WHERE product_id = ? AND is_active = 1
        ORDER BY price ASC
      `)
      .bind(product.id)
      .all<any>()
      .catch(() => ({ results: [] }));

    const parsedVariants = (variants || []).map((v: any) => {
      let attributes = {};
      try { attributes = JSON.parse(v.attributes_json || '{}'); } catch {}
      return { ...v, attributes };
    });

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          ...product,
          images,
          specifications,
          variants: parsedVariants,
        },
      }),
      { status: 200, headers: responseCacheHeaders }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading product details.' }),
      { status: 500, headers: PRODUCT_GET_CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/products/:id
 * Update product details and inventory
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = params.id as string;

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
        JSON.stringify({ success: false, message: 'Access denied (PRODUCTS_FULL permission required).' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      title,
      current_price,
      original_price,
      discount_percent,
      stock_quantity,
      thumbnail_url,
      images,
      description,
      specifications,
      brand_name,
      is_active,
    } = body;

    const existing = await env.DB.prepare('SELECT id FROM products WHERE id = ?').bind(id).first<any>();
    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'Product not found for update.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const updates: string[] = ["updated_at = datetime('now')"];
    const bindParams: any[] = [];

    if (title !== undefined) { updates.push('title = ?'); bindParams.push(title); }
    if (current_price !== undefined) { updates.push('current_price = ?'); bindParams.push(current_price); }
    if (original_price !== undefined) { updates.push('original_price = ?'); bindParams.push(original_price); }
    if (discount_percent !== undefined) { updates.push('discount_percent = ?'); bindParams.push(discount_percent); }
    if (stock_quantity !== undefined) { updates.push('stock_quantity = ?'); bindParams.push(stock_quantity); }
    if (thumbnail_url !== undefined) { updates.push('thumbnail_url = ?'); bindParams.push(thumbnail_url); }
    if (images !== undefined) { updates.push('images_json = ?'); bindParams.push(JSON.stringify(images)); }
    if (description !== undefined) { updates.push('description = ?'); bindParams.push(description); }
    if (specifications !== undefined) { updates.push('specifications_json = ?'); bindParams.push(JSON.stringify(specifications)); }
    if (brand_name !== undefined) { updates.push('brand_name = ?'); bindParams.push(brand_name); }
    if (is_active !== undefined) { updates.push('is_active = ?'); bindParams.push(is_active ? 1 : 0); }

    bindParams.push(id);

    await env.DB.prepare(`
      UPDATE products
      SET ${updates.join(', ')}
      WHERE id = ?
    `).bind(...bindParams).run();

    return new Response(
      JSON.stringify({ success: true, message: 'Product updated successfully!' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error updating product.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/products/:id
 * Soft-delete or permanently delete product
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = params.id as string;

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
        JSON.stringify({ success: false, message: 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();

    return new Response(
      JSON.stringify({ success: true, message: 'Product permanently deleted from the system!' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error deleting product.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
