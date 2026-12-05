/**
 * Digital Offer Comparison Service (`offer_compare`)
 *
 * - Normalizes digital goods into `digital_catalog_items` (strictly distinguishing edition, region, platform, duration_days vs warranty_hours).
 * - Admin approves links in `digital_offer_links` mapping `(seller_id, product_id, variant_key) -> catalog_item_id`.
 * - Excludes inactive/suspended/vacation/fraud_banned/BLOCKED shops (`shop_risk_assessments`) and unapproved/paused products (`seller_products`).
 * - Counts real deliverable `seller_codes` (`status = 'IN_STOCK' AND deleted_at IS NULL`) and deduplicates shared `source_inventory_key` / `is_reseller_mirror` stock.
 * - Never leaks raw activation codes or `code_encrypted`.
 */

import { requireDigitalFeatureEnabled } from './digital_feature_service';

export interface NormalizedCatalogItem {
  id: string;
  slug: string;
  industry_id: string;
  code_type: string;
  publisher: string;
  platform: string;
  region: string;
  region_exceptions: string[];
  edition: string;
  denomination_label: string;
  currency_code: string;
  duration_days: number | null;
  device_scope: string;
  activation_method: string;
  title_vi: string;
  title_en: string;
  status: 'ACTIVE' | 'ARCHIVED';
  approved_offer_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ComparedOfferRow {
  offer_id: string;
  catalog_item_id: string;
  seller_id: string;
  seller_name: string;
  seller_slug: string;
  seller_verified: boolean;
  seller_trust_score: number;
  seller_risk_level: string;
  product_id: string;
  product_title: string;
  product_image: string;
  variant_key: string;
  price_core: number;
  currency_code: 'CORE';
  price_basis: 'LISTED_SHOP_PRICE';
  available_stock: number;
  stock_status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  delivery_mode: string;
  warranty_hours: number;
  duration_days: number | null;
  region: string;
  platform: string;
  edition: string;
  is_reseller_mirror: boolean;
  source_inventory_key: string | null;
}

function genId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function cleanText(v: unknown, maxLen: number): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function parseJsonArray(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map((x) => cleanText(x, 40)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function extractVariantPrice(variantsJson: string | null | undefined, variantKey: string, basePrice: number): number {
  if (!variantKey || variantKey === 'default' || !variantsJson) return basePrice;
  try {
    const parsed = JSON.parse(variantsJson);
    if (Array.isArray(parsed)) {
      const match = parsed.find(
        (v: any) =>
          String(v?.key || v?.id || v?.sku || v?.name || '').trim().toLowerCase() === variantKey.trim().toLowerCase()
      );
      if (match && Number(match.price_core ?? match.price) > 0) {
        return Math.round(Number(match.price_core ?? match.price));
      }
    }
  } catch {
    // fallback basePrice
  }
  return basePrice;
}

export async function loadShopRiskTierMap(db: D1Database, sellerIds: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniq = Array.from(new Set(sellerIds.filter(Boolean)));
  if (uniq.length === 0) return map;
  try {
    const ph = uniq.map(() => '?').join(', ');
    const res = await db
      .prepare(`SELECT seller_id, risk_tier FROM shop_risk_assessments WHERE seller_id IN (${ph})`)
      .bind(...uniq)
      .all<{ seller_id: string; risk_tier: string }>();
    for (const r of res?.results || []) {
      map.set(String(r.seller_id), String(r.risk_tier || 'SAFE').toUpperCase());
    }
  } catch {
    // shop_risk_assessments optional in minimal test harnesses
  }
  return map;
}

async function writeOfferAudit(
  db: D1Database,
  actorName: string,
  actorEmail: string,
  action: string,
  targetId: string,
  details: Record<string, unknown>
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
         VALUES (?, ?, ?, ?, ?, 'INFO', ?, datetime('now'))`
      )
      .bind(genId('aud_of'), cleanText(actorName, 80), cleanText(actorEmail, 120), action, cleanText(targetId, 120), JSON.stringify(details))
      .run();
  } catch (err: any) {
    console.warn('[DigitalOffer] Audit write warning:', err?.message || err);
  }
}

/**
 * Public comparison lookup by catalog_item_id, catalog slug, OR product_id.
 * Enforces `offer_compare` feature flag (fail-closed 403 FEATURE_DISABLED).
 */
export async function getCatalogOffers(
  db: D1Database,
  idOrProductId: string,
  opts: { variantKey?: string; region?: string; platform?: string } = {}
): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  error_en?: string;
  catalog_item?: NormalizedCatalogItem | null;
  offers?: ComparedOfferRow[];
  total_unique_stock?: number;
  min_offers_to_display?: number;
  comparison_ready?: boolean;
}> {
  const gate = await requireDigitalFeatureEnabled(db, 'offer_compare');
  if (!gate.enabled) {
    return {
      ok: false,
      status: 403,
      code: 'FEATURE_DISABLED',
      error: gate.error_vi,
      error_en: gate.error_en,
    };
  }

  const lookup = cleanText(idOrProductId, 120);
  if (!lookup) {
    return { ok: false, status: 400, code: 'INVALID_CATALOG_ID', error: 'Thiếu mã danh mục hoặc mã sản phẩm.' };
  }

  // 1. Try direct match on digital_catalog_items (id or slug)
  let catalogRow = await db
    .prepare(
      `SELECT * FROM digital_catalog_items
       WHERE (id = ? OR slug = ?) AND status = 'ACTIVE'
       LIMIT 1`
    )
    .bind(lookup, lookup)
    .first<any>();

  // 2. Fallback: resolve via APPROVED link for a product_id (+ optional variant_key)
  if (!catalogRow) {
    const reqVariant = cleanText(opts.variantKey || '', 80);
    const linkRow = reqVariant
      ? await db
          .prepare(
            `SELECT catalog_item_id FROM digital_offer_links
             WHERE product_id = ? AND variant_key = ? AND approval_status = 'APPROVED'
             LIMIT 1`
          )
          .bind(lookup, reqVariant)
          .first<{ catalog_item_id: string }>()
      : await db
          .prepare(
            `SELECT catalog_item_id FROM digital_offer_links
             WHERE product_id = ? AND approval_status = 'APPROVED'
             ORDER BY CASE WHEN variant_key = 'default' THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`
          )
          .bind(lookup)
          .first<{ catalog_item_id: string }>();

    if (linkRow?.catalog_item_id) {
      catalogRow = await db
        .prepare(`SELECT * FROM digital_catalog_items WHERE id = ? AND status = 'ACTIVE' LIMIT 1`)
        .bind(linkRow.catalog_item_id)
        .first<any>();
    }
  }

  const minOffers = Math.max(1, Number(gate.config?.min_offers_to_display || 2));

  if (!catalogRow) {
    return {
      ok: true,
      status: 200,
      catalog_item: null,
      offers: [],
      total_unique_stock: 0,
      min_offers_to_display: minOffers,
      comparison_ready: false,
    };
  }

  const filterRegion = cleanText(opts.region || '', 30).toUpperCase();
  const filterPlatform = cleanText(opts.platform || '', 30).toUpperCase();
  if (filterRegion && String(catalogRow.region || '').toUpperCase() !== filterRegion) {
    return {
      ok: true,
      status: 200,
      catalog_item: null,
      offers: [],
      total_unique_stock: 0,
      min_offers_to_display: minOffers,
      comparison_ready: false,
    };
  }
  if (filterPlatform && String(catalogRow.platform || '').toUpperCase() !== filterPlatform) {
    return {
      ok: true,
      status: 200,
      catalog_item: null,
      offers: [],
      total_unique_stock: 0,
      min_offers_to_display: minOffers,
      comparison_ready: false,
    };
  }

  // 3. Load APPROVED offer links joined with ACTIVE/TRIAL non-vacation shops, APPROVED non-paused digital products & real IN_STOCK seller_codes
  const rowsRes = await db
    .prepare(
      `SELECT
         l.id AS offer_id,
         l.catalog_item_id,
         l.seller_id,
         l.product_id,
         l.variant_key,
         l.source_inventory_key,
         l.is_reseller_mirror,
         sp.name AS product_title,
         sp.cover_url AS product_image,
         sp.price_core AS base_price_core,
         COALESCE(sp.stock_quantity, 0) AS fallback_stock_quantity,
         sp.variants_json,
         sp.product_type,
         sp.warranty_hours AS product_warranty_hours,
         COALESCE(sp.is_affiliate, 0) AS is_affiliate,
         sp.origin_product_id,
         s.name AS seller_name,
         s.slug AS seller_slug,
         s.status AS seller_status,
         COALESCE(s.reputation_score, 100) AS seller_trust_score,
         COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
         COALESCE(dc.warranty_hours, sp.warranty_hours, 24) AS warranty_hours,
         (
           SELECT COUNT(1)
           FROM seller_codes sc
           WHERE sc.product_id = COALESCE(CASE WHEN COALESCE(sp.is_affiliate, 0) = 1 THEN sp.origin_product_id END, sp.id)
             AND sc.status = 'IN_STOCK'
             AND sc.deleted_at IS NULL
         ) AS live_code_stock
       FROM digital_offer_links l
       INNER JOIN seller_products sp ON sp.id = l.product_id AND sp.seller_id = l.seller_id
       INNER JOIN sellers s ON s.id = l.seller_id
       LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
       WHERE l.catalog_item_id = ?
         AND l.approval_status = 'APPROVED'
         AND sp.status IN ('APPROVED', 'ACTIVE')
         AND COALESCE(sp.is_paused, 0) = 0
         AND sp.deleted_at IS NULL
         AND COALESCE(sp.product_type, 'digital') != 'physical'
         AND s.status IN ('ACTIVE', 'TRIAL')
         AND COALESCE(s.is_vacation, 0) = 0
         AND s.deleted_at IS NULL
       ORDER BY sp.price_core ASC, s.reputation_score DESC`
    )
    .bind(catalogRow.id)
    .all<any>();

  const candidateRows = rowsRes?.results || [];
  const riskMap = await loadShopRiskTierMap(
    db,
    candidateRows.map((r) => String(r.seller_id))
  );

  // Filter out BLOCKED risk shops strictly
  const rawRows = candidateRows.filter((r) => (riskMap.get(String(r.seller_id)) || 'SAFE') !== 'BLOCKED');

  // 4. Deduplicate reseller mirror / affiliate shared stock so supplier inventory is NEVER double-counted!
  const seenSourceKeys = new Set<string>();
  let totalUniqueStock = 0;

  const offers: ComparedOfferRow[] = rawRows.map((r) => {
    const deliveryMode = String(r.delivery_mode || 'INVENTORY').toUpperCase();
    const realStock =
      deliveryMode === 'INVENTORY'
        ? Math.max(0, Number(r.live_code_stock || 0))
        : Math.max(0, Number(r.fallback_stock_quantity || 0));
    const isAff = Number(r.is_affiliate || 0) === 1;
    const isMirror = Number(r.is_reseller_mirror || 0) === 1 || isAff;
    const explicitKey = r.source_inventory_key ? String(r.source_inventory_key).trim() : null;
    const effectiveSourceKey = explicitKey || (isAff && r.origin_product_id ? `origin:${r.origin_product_id}` : `self:${r.product_id}`);

    if (!seenSourceKeys.has(effectiveSourceKey)) {
      seenSourceKeys.add(effectiveSourceKey);
      totalUniqueStock += realStock;
    }

    const priceCore = extractVariantPrice(r.variants_json, String(r.variant_key || 'default'), Math.round(Number(r.base_price_core || 0)));
    const stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' =
      realStock <= 0 ? 'OUT_OF_STOCK' : realStock <= 3 ? 'LOW_STOCK' : 'IN_STOCK';
    const riskTier = riskMap.get(String(r.seller_id)) || 'SAFE';

    return {
      offer_id: String(r.offer_id),
      catalog_item_id: String(r.catalog_item_id),
      seller_id: String(r.seller_id),
      seller_name: String(r.seller_name || 'Shop'),
      seller_slug: String(r.seller_slug || ''),
      seller_verified: String(r.seller_status) === 'ACTIVE',
      seller_trust_score: Number(r.seller_trust_score ?? 100),
      seller_risk_level: riskTier,
      product_id: String(r.product_id),
      product_title: String(r.product_title || ''),
      product_image: String(r.product_image || ''),
      variant_key: String(r.variant_key || 'default'),
      price_core: priceCore,
      currency_code: 'CORE',
      price_basis: 'LISTED_SHOP_PRICE',
      available_stock: realStock,
      stock_status: stockStatus,
      delivery_mode: deliveryMode,
      warranty_hours: Math.max(0, Number(r.warranty_hours ?? 24)),
      duration_days: catalogRow.duration_days !== null && catalogRow.duration_days !== undefined ? Number(catalogRow.duration_days) : null,
      region: String(catalogRow.region || 'VN'),
      platform: String(catalogRow.platform || 'ALL'),
      edition: String(catalogRow.edition || 'STANDARD'),
      is_reseller_mirror: isMirror,
      source_inventory_key: explicitKey || (isAff && r.origin_product_id ? `origin:${r.origin_product_id}` : null),
    };
  });

  offers.sort((a, b) => {
    const aAvail = a.available_stock > 0 ? 0 : 1;
    const bAvail = b.available_stock > 0 ? 0 : 1;
    if (aAvail !== bAvail) return aAvail - bAvail;
    if (a.price_core !== b.price_core) return a.price_core - b.price_core;
    return b.seller_trust_score - a.seller_trust_score;
  });

  const catalogItem: NormalizedCatalogItem = {
    id: String(catalogRow.id),
    slug: String(catalogRow.slug),
    industry_id: String(catalogRow.industry_id || 'digital_accounts'),
    code_type: String(catalogRow.code_type || 'GIFTCODE'),
    publisher: String(catalogRow.publisher || ''),
    platform: String(catalogRow.platform || 'ALL'),
    region: String(catalogRow.region || 'VN'),
    region_exceptions: parseJsonArray(catalogRow.region_exceptions_json),
    edition: String(catalogRow.edition || 'STANDARD'),
    denomination_label: String(catalogRow.denomination_label || ''),
    currency_code: String(catalogRow.currency_code || 'CORE'),
    duration_days: catalogRow.duration_days !== null && catalogRow.duration_days !== undefined ? Number(catalogRow.duration_days) : null,
    device_scope: String(catalogRow.device_scope || ''),
    activation_method: String(catalogRow.activation_method || 'CODE_REDEEM'),
    title_vi: String(catalogRow.title_vi || ''),
    title_en: String(catalogRow.title_en || ''),
    status: catalogRow.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
    approved_offer_count: offers.length,
    created_at: String(catalogRow.created_at || ''),
    updated_at: String(catalogRow.updated_at || ''),
  };

  return {
    ok: true,
    status: 200,
    catalog_item: catalogItem,
    offers,
    total_unique_stock: totalUniqueStock,
    min_offers_to_display: minOffers,
    comparison_ready: offers.length >= minOffers,
  };
}

export async function listCatalogItemsAdmin(db: D1Database, limit = 100): Promise<NormalizedCatalogItem[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.round(Number(limit) || 100)));
  const res = await db
    .prepare(
      `SELECT c.*,
         (SELECT COUNT(1) FROM digital_offer_links l WHERE l.catalog_item_id = c.id AND l.approval_status = 'APPROVED') AS approved_offer_count
       FROM digital_catalog_items c
       ORDER BY c.updated_at DESC
       LIMIT ?`
    )
    .bind(safeLimit)
    .all<any>();

  return (res?.results || []).map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    industry_id: String(r.industry_id || 'digital_accounts'),
    code_type: String(r.code_type || 'GIFTCODE'),
    publisher: String(r.publisher || ''),
    platform: String(r.platform || 'ALL'),
    region: String(r.region || 'VN'),
    region_exceptions: parseJsonArray(r.region_exceptions_json),
    edition: String(r.edition || 'STANDARD'),
    denomination_label: String(r.denomination_label || ''),
    currency_code: String(r.currency_code || 'CORE'),
    duration_days: r.duration_days !== null && r.duration_days !== undefined ? Number(r.duration_days) : null,
    device_scope: String(r.device_scope || ''),
    activation_method: String(r.activation_method || 'CODE_REDEEM'),
    title_vi: String(r.title_vi || ''),
    title_en: String(r.title_en || ''),
    status: r.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
    approved_offer_count: Number(r.approved_offer_count || 0),
    created_at: String(r.created_at || ''),
    updated_at: String(r.updated_at || ''),
  }));
}

export async function upsertCatalogItemAdmin(
  db: D1Database,
  payload: Record<string, unknown>,
  actor: { name: string; email?: string }
): Promise<{ ok: boolean; status: number; item?: NormalizedCatalogItem; error?: string }> {
  const titleVi = cleanText(payload.title_vi, 160);
  const titleEn = cleanText(payload.title_en || titleVi, 160);
  if (!titleVi) {
    return { ok: false, status: 400, error: 'Thiếu tiêu đề tiếng Việt (title_vi).' };
  }
  const id = cleanText(payload.id, 80) || genId('dcat');
  const edition = cleanText(payload.edition || 'STANDARD', 40).toUpperCase();
  const region = cleanText(payload.region || 'VN', 24).toUpperCase();
  const platform = cleanText(payload.platform || 'ALL', 24).toUpperCase();
  const codeType = cleanText(payload.code_type || 'GIFTCODE', 32).toUpperCase();
  const industryId = cleanText(payload.industry_id || 'digital_accounts', 60);
  const publisher = cleanText(payload.publisher || '', 80);
  const denominationLabel = cleanText(payload.denomination_label || '', 60);
  const currencyCode = cleanText(payload.currency_code || 'CORE', 16).toUpperCase();
  const durationDays =
    payload.duration_days !== undefined && payload.duration_days !== null && String(payload.duration_days) !== ''
      ? Math.max(1, Math.round(Number(payload.duration_days)))
      : null;
  const deviceScope = cleanText(payload.device_scope || '', 80);
  const activationMethod = cleanText(payload.activation_method || 'CODE_REDEEM', 40).toUpperCase();
  const status = String(payload.status || 'ACTIVE').toUpperCase() === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE';
  const regionExceptions = Array.isArray(payload.region_exceptions)
    ? payload.region_exceptions.map((x) => cleanText(x, 32)).filter(Boolean)
    : [];
  const rawSlug = cleanText(payload.slug, 100);
  const slug =
    rawSlug ||
    slugify(`${titleEn || titleVi}-${edition}-${region}-${platform}-${durationDays ? `${durationDays}d` : ''}`) ||
    id;

  const nowIso = new Date().toISOString();
  const existing = await db.prepare('SELECT id FROM digital_catalog_items WHERE id = ? LIMIT 1').bind(id).first<{ id?: string }>();

  if (existing?.id) {
    await db
      .prepare(
        `UPDATE digital_catalog_items
         SET slug = ?, industry_id = ?, code_type = ?, publisher = ?, platform = ?, region = ?,
             region_exceptions_json = ?, edition = ?, denomination_label = ?, currency_code = ?,
             duration_days = ?, device_scope = ?, activation_method = ?, title_vi = ?, title_en = ?,
             status = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(
        slug,
        industryId,
        codeType,
        publisher,
        platform,
        region,
        JSON.stringify(regionExceptions),
        edition,
        denominationLabel,
        currencyCode,
        durationDays,
        deviceScope,
        activationMethod,
        titleVi,
        titleEn,
        status,
        nowIso,
        id
      )
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO digital_catalog_items (
           id, slug, industry_id, code_type, publisher, platform, region, region_exceptions_json,
           edition, denomination_label, currency_code, duration_days, device_scope, activation_method,
           title_vi, title_en, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        slug,
        industryId,
        codeType,
        publisher,
        platform,
        region,
        JSON.stringify(regionExceptions),
        edition,
        denominationLabel,
        currencyCode,
        durationDays,
        deviceScope,
        activationMethod,
        titleVi,
        titleEn,
        status,
        nowIso,
        nowIso
      )
      .run();
  }

  await writeOfferAudit(db, actor.name, actor.email || '', 'DIGITAL_CATALOG_UPSERTED', id, {
    slug,
    edition,
    region,
    platform,
    duration_days: durationDays,
    status,
  });

  return {
    ok: true,
    status: existing?.id ? 200 : 201,
    item: {
      id,
      slug,
      industry_id: industryId,
      code_type: codeType,
      publisher,
      platform,
      region,
      region_exceptions: regionExceptions,
      edition,
      denomination_label: denominationLabel,
      currency_code: currencyCode,
      duration_days: durationDays,
      device_scope: deviceScope,
      activation_method: activationMethod,
      title_vi: titleVi,
      title_en: titleEn,
      status,
      created_at: nowIso,
      updated_at: nowIso,
    },
  };
}

export async function listOfferLinksAdmin(
  db: D1Database,
  opts: { catalogItemId?: string; status?: string; limit?: number } = {}
): Promise<any[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.round(Number(opts.limit) || 100)));
  const where: string[] = [];
  const binds: any[] = [];
  if (opts.catalogItemId) {
    where.push('l.catalog_item_id = ?');
    binds.push(cleanText(opts.catalogItemId, 100));
  }
  if (opts.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(opts.status.toUpperCase())) {
    where.push('l.approval_status = ?');
    binds.push(opts.status.toUpperCase());
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const res = await db
    .prepare(
      `SELECT l.*,
         c.title_vi AS catalog_title_vi, c.title_en AS catalog_title_en,
         c.region AS catalog_region, c.platform AS catalog_platform, c.edition AS catalog_edition,
         c.duration_days AS catalog_duration_days,
         sp.name AS product_title, sp.price_core AS product_price_core,
         s.name AS seller_name
       FROM digital_offer_links l
       LEFT JOIN digital_catalog_items c ON c.id = l.catalog_item_id
       LEFT JOIN seller_products sp ON sp.id = l.product_id
       LEFT JOIN sellers s ON s.id = l.seller_id
       ${whereSql}
       ORDER BY l.updated_at DESC
       LIMIT ?`
    )
    .bind(...binds, safeLimit)
    .all<any>();
  const rows = res?.results || [];
  const riskMap = await loadShopRiskTierMap(
    db,
    rows.map((r) => String(r.seller_id))
  );
  return rows.map((r) => ({
    ...r,
    seller_risk_level: riskMap.get(String(r.seller_id)) || 'SAFE',
  }));
}

export async function upsertOfferLinkAdmin(
  db: D1Database,
  payload: Record<string, unknown>,
  actor: { name: string; email?: string }
): Promise<{ ok: boolean; status: number; link?: any; error?: string }> {
  const catalogItemId = cleanText(payload.catalog_item_id, 100);
  const sellerId = cleanText(payload.seller_id, 100);
  const productId = cleanText(payload.product_id, 100);
  const variantKey = cleanText(payload.variant_key || 'default', 80) || 'default';
  const sourceInventoryKey = cleanText(payload.source_inventory_key || '', 120) || null;
  const isResellerMirror = Boolean(payload.is_reseller_mirror) ? 1 : 0;
  const rawApproval = String(payload.approval_status || 'APPROVED').toUpperCase();
  const approvalStatus = ['PENDING', 'APPROVED', 'REJECTED'].includes(rawApproval) ? rawApproval : 'PENDING';
  const notes = cleanText(payload.notes || '', 300);

  if (!catalogItemId || !sellerId || !productId) {
    return { ok: false, status: 400, error: 'Thiếu catalog_item_id, seller_id hoặc product_id.' };
  }

  const catExists = await db.prepare('SELECT id FROM digital_catalog_items WHERE id = ? LIMIT 1').bind(catalogItemId).first();
  if (!catExists) {
    return { ok: false, status: 404, error: 'Không tìm thấy mục danh mục chuẩn (digital_catalog_items).' };
  }

  const prodRow = await db
    .prepare('SELECT id, seller_id, product_type FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(productId, sellerId)
    .first<any>();
  if (!prodRow) {
    return { ok: false, status: 404, error: 'Sản phẩm không tồn tại hoặc không thuộc gian hàng chỉ định.' };
  }
  if (String(prodRow.product_type || 'digital') === 'physical') {
    return { ok: false, status: 400, error: 'Không thể ghép sản phẩm vật lý vào danh mục so sánh hàng số.' };
  }

  const nowIso = new Date().toISOString();
  const approvedBy = approvalStatus === 'APPROVED' ? cleanText(actor.email || actor.name, 120) : null;
  const approvedAt = approvalStatus === 'APPROVED' ? nowIso : null;

  const existing = await db
    .prepare('SELECT id FROM digital_offer_links WHERE seller_id = ? AND product_id = ? AND variant_key = ? LIMIT 1')
    .bind(sellerId, productId, variantKey)
    .first<{ id: string }>();

  const linkId = existing?.id || genId('dlnk');

  if (existing?.id) {
    await db
      .prepare(
        `UPDATE digital_offer_links
         SET catalog_item_id = ?, source_inventory_key = ?, is_reseller_mirror = ?,
             approval_status = ?, approved_by = ?, approved_at = ?, notes = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(catalogItemId, sourceInventoryKey, isResellerMirror, approvalStatus, approvedBy, approvedAt, notes, nowIso, linkId)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO digital_offer_links (
           id, catalog_item_id, seller_id, product_id, variant_key, source_inventory_key,
           is_reseller_mirror, approval_status, approved_by, approved_at, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        linkId,
        catalogItemId,
        sellerId,
        productId,
        variantKey,
        sourceInventoryKey,
        isResellerMirror,
        approvalStatus,
        approvedBy,
        approvedAt,
        notes,
        nowIso,
        nowIso
      )
      .run();
  }

  await writeOfferAudit(db, actor.name, actor.email || '', 'DIGITAL_OFFER_LINK_UPSERTED', linkId, {
    catalog_item_id: catalogItemId,
    seller_id: sellerId,
    product_id: productId,
    variant_key: variantKey,
    approval_status: approvalStatus,
    is_reseller_mirror: isResellerMirror === 1,
  });

  return {
    ok: true,
    status: existing?.id ? 200 : 201,
    link: {
      id: linkId,
      catalog_item_id: catalogItemId,
      seller_id: sellerId,
      product_id: productId,
      variant_key: variantKey,
      source_inventory_key: sourceInventoryKey,
      is_reseller_mirror: isResellerMirror,
      approval_status: approvalStatus,
      approved_by: approvedBy,
      approved_at: approvedAt,
      notes,
    },
  };
}

export async function moderateOfferLinkAdmin(
  db: D1Database,
  linkId: string,
  approvalStatus: string,
  notes: string,
  actor: { name: string; email?: string }
): Promise<{ ok: boolean; status: number; error?: string }> {
  const cleanStatus = String(approvalStatus || '').toUpperCase();
  if (!['PENDING', 'APPROVED', 'REJECTED'].includes(cleanStatus)) {
    return { ok: false, status: 400, error: 'Trạng thái duyệt không hợp lệ (PENDING | APPROVED | REJECTED).' };
  }
  const nowIso = new Date().toISOString();
  const approvedBy = cleanStatus === 'APPROVED' ? cleanText(actor.email || actor.name, 120) : null;
  const approvedAt = cleanStatus === 'APPROVED' ? nowIso : null;
  const res: any = await db
    .prepare(
      `UPDATE digital_offer_links
       SET approval_status = ?, approved_by = ?, approved_at = ?, notes = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(cleanStatus, approvedBy, approvedAt, cleanText(notes, 300), nowIso, cleanText(linkId, 100))
    .run();
  if (Number(res?.meta?.changes || 0) !== 1) {
    return { ok: false, status: 404, error: 'Không tìm thấy liên kết chào giá.' };
  }
  await writeOfferAudit(db, actor.name, actor.email || '', 'DIGITAL_OFFER_LINK_MODERATED', linkId, {
    approval_status: cleanStatus,
    notes: cleanText(notes, 300),
  });
  return { ok: true, status: 200 };
}
