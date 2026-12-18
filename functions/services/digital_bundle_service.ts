/**
 * Digital Pick-Your-Own Bundle Service (`pick_bundle`)
 *
 * - Sellers create same-shop `INVENTORY` digital code bundles (pick N items, % / fixed Core / fixed bundle price discount).
 * - Server creates authoritative priced quotes (`digital_bundle_quotes`, 15-min TTL) with deterministic integer per-line
 *   price allocation (Hamilton Largest Remainder Method) guaranteeing `SUM(allocated_price_core) === total_payable_core`.
 * - Non-stackable with vouchers by default (`allow_voucher_stacking = false`).
 * - Checkout (`POST /api/seller-orders/multi`) re-validates the feature flag, quote expiry, live SKU prices (`409 BUNDLE_QUOTE_STALE`),
 *   converts quote atomically via CAS, and reserves ALL codes or rolls back ALL on shortage (`409 BUNDLE_INSUFFICIENT_STOCK`).
 * - Orders already created persist `bundle_campaign_id`, `bundle_quote_id`, and exact per-line `price_core` so fulfillment and
 *   per-line refunds continue intact even if Admin turns `pick_bundle` OFF later.
 */

import { requireDigitalFeatureEnabled } from './digital_feature_service';
import { loadShopRiskTierMap } from './digital_offer_service';
import { normalizeWarrantyHours } from './contract_sla_service';

export type BundleDiscountType = 'PERCENT' | 'FIXED_CORE' | 'FIXED_BUNDLE_PRICE';

export interface BundleLineInput {
  product_id: string;
  product_title: string;
  variant_key: string;
  unit_price_core: number;
  quantity: number;
}

export interface AllocatedBundleUnit {
  product_id: string;
  product_title: string;
  variant_key: string;
  unit_price_core: number;
  allocated_discount_core: number;
  allocated_price_core: number;
}

export interface BundleAllocationResult {
  units: AllocatedBundleUnit[];
  subtotal_core: number;
  discount_core: number;
  total_payable_core: number;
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

/**
 * Deterministic integer per-unit allocation (Hamilton Largest Remainder Method).
 * Guarantees:
 *   1. Every unit has integer `allocated_price_core >= 1`
 *   2. `SUM(allocated_discount_core) === discount_core`
 *   3. `SUM(allocated_price_core) === total_payable_core`
 */
export function allocateBundlePrices(
  lines: BundleLineInput[],
  discountType: BundleDiscountType,
  discountValue: number
): BundleAllocationResult {
  const expanded: Array<{ product_id: string; product_title: string; variant_key: string; unit_price_core: number }> = [];
  for (const line of lines) {
    const qty = Math.max(1, Math.round(Number(line.quantity || 1)));
    const price = Math.max(1, Math.round(Number(line.unit_price_core || 1)));
    for (let i = 0; i < qty; i++) {
      expanded.push({
        product_id: line.product_id,
        product_title: line.product_title,
        variant_key: line.variant_key || 'default',
        unit_price_core: price,
      });
    }
  }

  const subtotal = expanded.reduce((s, u) => s + u.unit_price_core, 0);
  const maxAllowedDiscount = Math.max(0, subtotal - expanded.length);

  let rawDiscount = 0;
  if (discountType === 'PERCENT') {
    const pct = Math.max(0, Math.min(95, Math.round(Number(discountValue || 0))));
    rawDiscount = Math.floor((subtotal * pct) / 100);
  } else if (discountType === 'FIXED_CORE') {
    rawDiscount = Math.max(0, Math.round(Number(discountValue || 0)));
  } else if (discountType === 'FIXED_BUNDLE_PRICE') {
    const target = Math.max(expanded.length, Math.round(Number(discountValue || 0)));
    rawDiscount = Math.max(0, subtotal - target);
  }

  const totalDiscount = Math.max(0, Math.min(maxAllowedDiscount, rawDiscount));
  const totalPayable = subtotal - totalDiscount;

  if (subtotal <= 0 || totalDiscount === 0) {
    return {
      units: expanded.map((u) => ({
        ...u,
        allocated_discount_core: 0,
        allocated_price_core: u.unit_price_core,
      })),
      subtotal_core: subtotal,
      discount_core: 0,
      total_payable_core: subtotal,
    };
  }

  const allocations = expanded.map((u, idx) => {
    const numerator = u.unit_price_core * totalDiscount;
    const maxForUnit = Math.max(0, u.unit_price_core - 1);
    const base = Math.min(maxForUnit, Math.floor(numerator / subtotal));
    const remainder = base < maxForUnit ? numerator % subtotal : -1;
    return { idx, u, maxForUnit, disc: base, remainder };
  });

  const distributed = allocations.reduce((s, a) => s + a.disc, 0);
  let leftover = totalDiscount - distributed;

  if (leftover > 0) {
    const order = [...allocations].sort((a, b) => {
      if (b.remainder !== a.remainder) return b.remainder - a.remainder;
      return a.idx - b.idx;
    });
    for (const slot of order) {
      if (leftover <= 0) break;
      if (slot.disc < slot.maxForUnit) {
        slot.disc += 1;
        leftover -= 1;
      }
    }
    for (const slot of order) {
      if (leftover <= 0) break;
      const room = slot.maxForUnit - slot.disc;
      if (room > 0) {
        const add = Math.min(room, leftover);
        slot.disc += add;
        leftover -= add;
      }
    }
  }

  const units: AllocatedBundleUnit[] = allocations.map((a) => ({
    product_id: a.u.product_id,
    product_title: a.u.product_title,
    variant_key: a.u.variant_key,
    unit_price_core: a.u.unit_price_core,
    allocated_discount_core: a.disc,
    allocated_price_core: a.u.unit_price_core - a.disc,
  }));

  return {
    units,
    subtotal_core: subtotal,
    discount_core: totalDiscount,
    total_payable_core: totalPayable,
  };
}

export async function validateBundleItemsOwnership(
  db: D1Database,
  sellerId: string,
  items: any[],
  requiredPickCount: number
): Promise<{
  ok: boolean;
  code?: string;
  error?: string;
  normalized?: Array<{ product_id: string; variant_key: string; max_qty_per_bundle: number; sort_order: number }>;
}> {
  if (!Array.isArray(items) || items.length < 2) {
    return { ok: false, code: 'BUNDLE_TOO_FEW_ITEMS', error: 'A bundle requires at least 2 valid SKUs from the same shop.' };
  }
  if (items.length > 30) {
    return { ok: false, code: 'BUNDLE_TOO_MANY_ITEMS', error: 'A bundle can contain at most 30 SKUs.' };
  }

  const seenKeys = new Set<string>();
  const normalized: Array<{ product_id: string; variant_key: string; max_qty_per_bundle: number; sort_order: number }> = [];
  let maxTotalPickable = 0;

  for (let i = 0; i < items.length; i++) {
    const raw = items[i] || {};
    const productId = cleanText(raw.product_id, 100);
    const variantKey = cleanText(raw.variant_key || 'default', 80) || 'default';
    const maxQty = Math.max(1, Math.min(5, Math.round(Number(raw.max_qty_per_bundle || 1))));
    if (!productId) {
      return { ok: false, code: 'BUNDLE_INVALID_SKU', error: `Item #${i + 1} is missing product_id.` };
    }
    const dedupKey = `${productId}::${variantKey.toLowerCase()}`;
    if (seenKeys.has(dedupKey)) {
      return {
        ok: false,
        code: 'BUNDLE_DUPLICATE_SKU',
        error: `SKU "${productId}" (${variantKey}) is duplicated in the bundle list.`,
      };
    }
    seenKeys.add(dedupKey);

    let prodRow: any = null;
    try {
      prodRow = await db
        .prepare(
          `SELECT sp.id, sp.seller_id, sp.status, COALESCE(sp.is_paused, 0) AS is_paused,
                  sp.deleted_at, sp.product_type, sp.fulfillment_mode,
                  COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id,
                  sp.billing_mode, sp.billing_interval_hours,
                  COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode
           FROM seller_products sp
           LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
           WHERE sp.id = ?
           LIMIT 1`
        )
        .bind(productId)
        .first<any>();
    } catch (err: any) {
      if (!String(err?.message || '').includes('billing_mode')) throw err;
      prodRow = await db
        .prepare(
          `SELECT sp.id, sp.seller_id, sp.status, COALESCE(sp.is_paused, 0) AS is_paused,
                  sp.deleted_at, sp.product_type, sp.fulfillment_mode,
                  COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id,
                  'ONE_TIME' AS billing_mode, 24 AS billing_interval_hours,
                  COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode
           FROM seller_products sp
           LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
           WHERE sp.id = ?
           LIMIT 1`
        )
        .bind(productId)
        .first<any>();
    }

    if (!prodRow || prodRow.deleted_at) {
      return { ok: false, code: 'BUNDLE_SKU_NOT_FOUND', error: `Product "${productId}" not found.` };
    }
    if (String(prodRow.seller_id) !== sellerId) {
      return {
        ok: false,
        code: 'BUNDLE_CROSS_SHOP_NOT_ALLOWED',
        error: `Product "${productId}" does not belong to your shop (only single-shop bundles are supported).`,
      };
    }
    if (Number(prodRow.is_affiliate || 0) === 1 || Boolean(prodRow.origin_product_id)) {
      return {
        ok: false,
        code: 'BUNDLE_AFFILIATE_FORBIDDEN',
        error: `Cross-shop affiliate product "${productId}" cannot be included in a bundle.`,
      };
    }
    if ((String(prodRow.status || '') !== 'APPROVED' && String(prodRow.status || '') !== 'ACTIVE') || Number(prodRow.is_paused || 0) === 1) {
      return { ok: false, code: 'BUNDLE_SKU_INACTIVE', error: `Product "${productId}" is not approved for sale or is currently paused.` };
    }
    if (String(prodRow.product_type || 'digital') === 'physical') {
      return { ok: false, code: 'BUNDLE_SKU_NOT_ELIGIBLE', error: `Physical product "${productId}" is not eligible for digital bundles.` };
    }
    const deliveryMode = String(prodRow.delivery_mode || 'INVENTORY').toUpperCase();
    const fulfillMode = String(prodRow.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
    const billingModeUpper = String(prodRow.billing_mode || 'ONE_TIME').toUpperCase();
    const billingHours = Number(prodRow.billing_interval_hours || 24);
    const allowedBundleDeliveryModes = new Set(['INVENTORY', 'R2_FILE', 'REMOTE_MCP']);
    const allowedBundleFulfillModes = new Set(['AUTO_VAULT', 'R2_FILE', 'REMOTE_MCP']);
    if (
      fulfillMode === 'EXTERNAL_LINK' ||
      deliveryMode === 'EXTERNAL_LINK' ||
      fulfillMode === 'MANUAL_SERVICE' ||
      !allowedBundleDeliveryModes.has(deliveryMode) ||
      !allowedBundleFulfillModes.has(fulfillMode)
    ) {
      return {
        ok: false,
        code: 'BUNDLE_SKU_NOT_ELIGIBLE',
        error: `Product "${productId}" (${deliveryMode}/${fulfillMode}) is not eligible for automated digital bundles (only INVENTORY, R2_FILE, REMOTE_MCP are supported).`,
      };
    }
    if (billingModeUpper !== 'ONE_TIME' && billingHours < 24) {
      return {
        ok: false,
        code: 'BUNDLE_HOURLY_LEASE_FORBIDDEN',
        error: `Auto-renewing sub-24h rental product ("${productId}") cannot be included in a bundle.`,
      };
    }

    maxTotalPickable += maxQty;
    normalized.push({ product_id: productId, variant_key: variantKey, max_qty_per_bundle: maxQty, sort_order: i });
  }

  if (maxTotalPickable < requiredPickCount) {
    return {
      ok: false,
      code: 'BUNDLE_PICK_COUNT_EXCEEDS_ITEMS',
      error: `Required pick count (${requiredPickCount}) exceeds maximum selectable quantity (${maxTotalPickable}).`,
    };
  }

  return { ok: true, normalized };
}

export async function listSellerDigitalBundles(db: D1Database, sellerId: string): Promise<any[]> {
  const campsRes = await db
    .prepare('SELECT * FROM digital_bundle_campaigns WHERE seller_id = ? ORDER BY updated_at DESC LIMIT 50')
    .bind(sellerId)
    .all<any>();
  const camps = campsRes?.results || [];
  if (camps.length === 0) return [];

  const campIds = camps.map((c) => String(c.id));
  const ph = campIds.map(() => '?').join(', ');
  const itemsRes = await db
    .prepare(
      `SELECT bi.*, sp.name AS product_title, sp.price_core, sp.cover_url AS image_url,
              (
                SELECT COUNT(1) FROM seller_codes sc
                WHERE sc.product_id = bi.product_id AND sc.seller_id = bi.seller_id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
              ) AS live_stock
       FROM digital_bundle_items bi
       LEFT JOIN seller_products sp ON sp.id = bi.product_id
       WHERE bi.campaign_id IN (${ph}) AND bi.is_active = 1
       ORDER BY bi.sort_order ASC`
    )
    .bind(...campIds)
    .all<any>();

  const byCamp = new Map<string, any[]>();
  for (const item of itemsRes?.results || []) {
    const cid = String(item.campaign_id);
    if (!byCamp.has(cid)) byCamp.set(cid, []);
    byCamp.get(cid)!.push(item);
  }

  return camps.map((c) => ({
    ...c,
    allow_voucher_stacking: Number(c.allow_voucher_stacking || 0) === 1,
    items: byCamp.get(String(c.id)) || [],
  }));
}

export async function createSellerDigitalBundle(
  db: D1Database,
  sellerId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; code?: string; error?: string; error_en?: string; campaign?: any }> {
  const gate = await requireDigitalFeatureEnabled(db, 'pick_bundle');
  if (!gate.enabled) {
    return { ok: false, status: 403, code: 'FEATURE_DISABLED', error: gate.error_vi, error_en: gate.error_en };
  }

  const titleVi = cleanText(payload.title_vi, 120);
  const titleEn = cleanText(payload.title_en || titleVi, 120);
  if (!titleVi) {
    return { ok: false, status: 400, code: 'MISSING_TITLE', error: 'Please enter a bundle title.' };
  }
  const requiredPickCount = Math.round(Number(payload.required_pick_count || 3));
  if (requiredPickCount < 2 || requiredPickCount > 10) {
    return { ok: false, status: 400, code: 'INVALID_PICK_COUNT', error: 'Required pick count must be between 2 and 10.' };
  }
  const rawDiscType = String(payload.discount_type || 'PERCENT').toUpperCase();
  if (!['PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE'].includes(rawDiscType)) {
    return { ok: false, status: 400, code: 'INVALID_DISCOUNT_TYPE', error: 'Invalid bundle discount type.' };
  }
  const discountType = rawDiscType as BundleDiscountType;
  const discountValue = Math.round(Number(payload.discount_value || 0));
  if (discountType === 'PERCENT' && (discountValue < 1 || discountValue > 90)) {
    return { ok: false, status: 400, code: 'INVALID_DISCOUNT_VALUE', error: 'Bundle discount percentage must be between 1% and 90%.' };
  }
  if (discountType !== 'PERCENT' && discountValue <= 0) {
    return { ok: false, status: 400, code: 'INVALID_DISCOUNT_VALUE', error: 'Bundle discount value / fixed price must be greater than 0 Core.' };
  }

  const itemsCheck = await validateBundleItemsOwnership(db, sellerId, payload.items as any[], requiredPickCount);
  if (!itemsCheck.ok || !itemsCheck.normalized) {
    return { ok: false, status: 400, code: itemsCheck.code, error: itemsCheck.error };
  }

  const rawStatus = String(payload.status || 'ACTIVE').toUpperCase();
  const status = ['DRAFT', 'ACTIVE', 'PAUSED'].includes(rawStatus) ? rawStatus : 'ACTIVE';
  const maxUsesPerBuyer = Math.max(1, Math.min(50, Math.round(Number(payload.max_uses_per_buyer || 5))));
  const totalQuota =
    payload.total_quota !== undefined && payload.total_quota !== null && String(payload.total_quota).trim() !== ''
      ? Math.max(1, Math.round(Number(payload.total_quota)))
      : null;
  const startsAt = cleanText(payload.starts_at || '', 40) || null;
  const endsAt = cleanText(payload.ends_at || '', 40) || null;
  const allowStacking = Boolean(gate.config?.allow_voucher_stacking) && Boolean(payload.allow_voucher_stacking) ? 1 : 0;

  const campaignId = genId('dbnd');
  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO digital_bundle_campaigns (
           id, seller_id, title_vi, title_en, description_vi, description_en,
           required_pick_count, discount_type, discount_value, allow_voucher_stacking,
           max_uses_per_buyer, total_quota, used_count, starts_at, ends_at,
           status, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, ?, ?)`
      )
      .bind(
        campaignId,
        sellerId,
        titleVi,
        titleEn,
        cleanText(payload.description_vi || '', 300),
        cleanText(payload.description_en || payload.description_vi || '', 300),
        requiredPickCount,
        discountType,
        discountValue,
        allowStacking,
        maxUsesPerBuyer,
        totalQuota,
        startsAt,
        endsAt,
        status,
        nowIso,
        nowIso
      ),
  ];

  for (const item of itemsCheck.normalized) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO digital_bundle_items (
             id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, is_active, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .bind(genId('dbi'), campaignId, sellerId, item.product_id, item.variant_key, item.max_qty_per_bundle, item.sort_order, nowIso)
    );
  }

  await db.batch(stmts);
  const all = await listSellerDigitalBundles(db, sellerId);
  return { ok: true, status: 201, campaign: all.find((c) => c.id === campaignId) };
}

export async function updateSellerDigitalBundle(
  db: D1Database,
  sellerId: string,
  campaignId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; code?: string; error?: string; error_en?: string; campaign?: any }> {
  const existing = await db
    .prepare('SELECT * FROM digital_bundle_campaigns WHERE id = ? AND seller_id = ? LIMIT 1')
    .bind(cleanText(campaignId, 100), sellerId)
    .first<any>();
  if (!existing) {
    return { ok: false, status: 404, code: 'BUNDLE_NOT_FOUND', error: 'Bundle not found.' };
  }

  const nextStatus = payload.status !== undefined ? String(payload.status).toUpperCase() : String(existing.status);
  if (!['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED'].includes(nextStatus)) {
    return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Invalid bundle status.' };
  }

  const isOnlyStopping = (nextStatus === 'PAUSED' || nextStatus === 'ENDED') && payload.items === undefined && payload.discount_value === undefined;
  if (!isOnlyStopping) {
    const gate = await requireDigitalFeatureEnabled(db, 'pick_bundle');
    if (!gate.enabled) {
      return { ok: false, status: 403, code: 'FEATURE_DISABLED', error: gate.error_vi, error_en: gate.error_en };
    }
  }

  const requiredPickCount =
    payload.required_pick_count !== undefined ? Math.round(Number(payload.required_pick_count)) : Number(existing.required_pick_count);
  if (requiredPickCount < 2 || requiredPickCount > 10) {
    return { ok: false, status: 400, code: 'INVALID_PICK_COUNT', error: 'Required pick count must be between 2 and 10.' };
  }

  const discountType = (
    payload.discount_type !== undefined ? String(payload.discount_type).toUpperCase() : String(existing.discount_type)
  ) as BundleDiscountType;
  if (!['PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE'].includes(discountType)) {
    return { ok: false, status: 400, code: 'INVALID_DISCOUNT_TYPE', error: 'Invalid discount type.' };
  }

  const discountValue =
    payload.discount_value !== undefined ? Math.round(Number(payload.discount_value)) : Number(existing.discount_value);
  if (discountType === 'PERCENT' && (discountValue < 1 || discountValue > 90)) {
    return { ok: false, status: 400, code: 'INVALID_DISCOUNT_VALUE', error: 'Discount percentage must be between 1% and 90%.' };
  }
  if (discountType !== 'PERCENT' && discountValue <= 0) {
    return { ok: false, status: 400, code: 'INVALID_DISCOUNT_VALUE', error: 'Bundle discount value / fixed price must be > 0.' };
  }

  let normalizedItems: Array<{ product_id: string; variant_key: string; max_qty_per_bundle: number; sort_order: number }> | null = null;
  if (payload.items !== undefined) {
    const itemsCheck = await validateBundleItemsOwnership(db, sellerId, payload.items as any[], requiredPickCount);
    if (!itemsCheck.ok || !itemsCheck.normalized) {
      return { ok: false, status: 400, code: itemsCheck.code, error: itemsCheck.error };
    }
    normalizedItems = itemsCheck.normalized;
  }

  const nowIso = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE digital_bundle_campaigns
         SET title_vi = ?, title_en = ?, description_vi = ?, description_en = ?,
             required_pick_count = ?, discount_type = ?, discount_value = ?,
             max_uses_per_buyer = ?, total_quota = ?, starts_at = ?, ends_at = ?,
             status = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND seller_id = ?`
      )
      .bind(
        payload.title_vi !== undefined ? cleanText(payload.title_vi, 120) : existing.title_vi,
        payload.title_en !== undefined ? cleanText(payload.title_en, 120) : existing.title_en,
        payload.description_vi !== undefined ? cleanText(payload.description_vi, 300) : existing.description_vi,
        payload.description_en !== undefined ? cleanText(payload.description_en, 300) : existing.description_en,
        requiredPickCount,
        discountType,
        discountValue,
        payload.max_uses_per_buyer !== undefined
          ? Math.max(1, Math.min(50, Math.round(Number(payload.max_uses_per_buyer))))
          : Number(existing.max_uses_per_buyer || 5),
        payload.total_quota !== undefined
          ? payload.total_quota === null || String(payload.total_quota).trim() === ''
            ? null
            : Math.max(1, Math.round(Number(payload.total_quota)))
          : existing.total_quota,
        payload.starts_at !== undefined ? cleanText(payload.starts_at, 40) || null : existing.starts_at,
        payload.ends_at !== undefined ? cleanText(payload.ends_at, 40) || null : existing.ends_at,
        nextStatus,
        nowIso,
        existing.id,
        sellerId
      ),
  ];

  if (normalizedItems) {
    stmts.push(db.prepare('DELETE FROM digital_bundle_items WHERE campaign_id = ?').bind(existing.id));
    for (const item of normalizedItems) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO digital_bundle_items (
               id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, is_active, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
          )
          .bind(genId('dbi'), existing.id, sellerId, item.product_id, item.variant_key, item.max_qty_per_bundle, item.sort_order, nowIso)
      );
    }
  }

  await db.batch(stmts);
  const all = await listSellerDigitalBundles(db, sellerId);
  return { ok: true, status: 200, campaign: all.find((c) => c.id === existing.id) };
}

/**
 * Public active bundles listing (strictly gated by `pick_bundle` feature flag ON).
 */
export async function listPublicActiveBundles(
  db: D1Database,
  opts: { sellerId?: string; campaignId?: string; limit?: number } = {}
): Promise<{ ok: boolean; status: number; code?: string; error?: string; error_en?: string; bundles?: any[] }> {
  const gate = await requireDigitalFeatureEnabled(db, 'pick_bundle');
  if (!gate.enabled) {
    return { ok: false, status: 403, code: 'FEATURE_DISABLED', error: gate.error_vi, error_en: gate.error_en };
  }

  const nowIso = new Date().toISOString();
  const safeLimit = Math.max(1, Math.min(50, Math.round(Number(opts.limit || 20))));
  const where: string[] = [
    "c.status = 'ACTIVE'",
    "s.status IN ('ACTIVE', 'TRIAL')",
    'COALESCE(s.is_vacation, 0) = 0',
    's.deleted_at IS NULL',
    '(c.starts_at IS NULL OR c.starts_at <= ?)',
    '(c.ends_at IS NULL OR c.ends_at >= ?)',
    '(c.total_quota IS NULL OR c.used_count < c.total_quota)',
  ];
  const binds: any[] = [nowIso, nowIso];
  if (opts.sellerId) {
    where.push('c.seller_id = ?');
    binds.push(cleanText(opts.sellerId, 100));
  }
  if (opts.campaignId) {
    where.push('c.id = ?');
    binds.push(cleanText(opts.campaignId, 100));
  }

  const campsRes = await db
    .prepare(
      `SELECT c.*, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status
       FROM digital_bundle_campaigns c
       INNER JOIN sellers s ON s.id = c.seller_id
       WHERE ${where.join(' AND ')}
       ORDER BY c.updated_at DESC
       LIMIT ?`
    )
    .bind(...binds, safeLimit)
    .all<any>();

  const candidateCamps = campsRes?.results || [];
  const riskMap = await loadShopRiskTierMap(
    db,
    candidateCamps.map((c) => String(c.seller_id))
  );
  const camps = candidateCamps.filter((c) => (riskMap.get(String(c.seller_id)) || 'SAFE') !== 'BLOCKED');
  if (camps.length === 0) return { ok: true, status: 200, bundles: [] };

  const campIds = camps.map((c) => String(c.id));
  const ph = campIds.map(() => '?').join(', ');
  const itemsRes = await db
    .prepare(
      `SELECT bi.id, bi.campaign_id, bi.product_id, bi.variant_key, bi.max_qty_per_bundle, bi.sort_order,
              sp.name AS product_title, sp.price_core, sp.cover_url AS image_url, sp.status AS product_status,
              COALESCE(dc.warranty_hours, sp.warranty_hours, 24) AS warranty_hours,
              (
                SELECT COUNT(1) FROM seller_codes sc
                WHERE sc.product_id = bi.product_id AND sc.seller_id = bi.seller_id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
              ) AS available_stock
       FROM digital_bundle_items bi
       INNER JOIN seller_products sp ON sp.id = bi.product_id AND sp.seller_id = bi.seller_id
       LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
       WHERE bi.campaign_id IN (${ph})
         AND bi.is_active = 1
         AND sp.status IN ('APPROVED', 'ACTIVE')
         AND COALESCE(sp.is_paused, 0) = 0
         AND sp.deleted_at IS NULL
       ORDER BY bi.sort_order ASC`
    )
    .bind(...campIds)
    .all<any>();

  const byCamp = new Map<string, any[]>();
  for (const item of itemsRes?.results || []) {
    const cid = String(item.campaign_id);
    if (!byCamp.has(cid)) byCamp.set(cid, []);
    byCamp.get(cid)!.push({
      id: item.id,
      product_id: item.product_id,
      product_title: item.product_title,
      variant_key: item.variant_key || 'default',
      price_core: Math.round(Number(item.price_core || 0)),
      image_url: item.image_url || '',
      max_qty_per_bundle: Number(item.max_qty_per_bundle || 1),
      warranty_hours: normalizeWarrantyHours(item.warranty_hours, 24),
      available_stock: Math.max(0, Number(item.available_stock || 0)),
    });
  }

  const bundles = camps.map((c) => ({
    id: c.id,
    seller_id: c.seller_id,
    seller_name: c.seller_name,
    seller_slug: c.seller_slug,
    seller_verified: String(c.seller_status) === 'ACTIVE',
    title_vi: c.title_vi,
    title_en: c.title_en,
    description_vi: c.description_vi,
    description_en: c.description_en,
    required_pick_count: Number(c.required_pick_count),
    discount_type: c.discount_type,
    discount_value: Number(c.discount_value),
    allow_voucher_stacking: Number(c.allow_voucher_stacking || 0) === 1,
    max_uses_per_buyer: Number(c.max_uses_per_buyer || 5),
    total_quota: c.total_quota,
    used_count: Number(c.used_count || 0),
    starts_at: c.starts_at,
    ends_at: c.ends_at,
    version: Number(c.version || 1),
    currency_code: 'CORE',
    items: byCamp.get(String(c.id)) || [],
  }));

  return { ok: true, status: 200, bundles };
}

/**
 * Create a server-authoritative priced quote (`digital_bundle_quotes`, 15-min TTL)
 * with exact integer per-line allocation.
 */
export async function createDigitalBundleQuote(
  db: D1Database,
  params: {
    campaignId: string;
    buyerId: string;
    selections: Array<{ product_id: string; variant_key?: string; quantity?: number }>;
  }
): Promise<{ ok: boolean; status: number; code?: string; error?: string; error_en?: string; quote?: any }> {
  const gate = await requireDigitalFeatureEnabled(db, 'pick_bundle');
  if (!gate.enabled) {
    return { ok: false, status: 403, code: 'FEATURE_DISABLED', error: gate.error_vi, error_en: gate.error_en };
  }

  const campaignId = cleanText(params.campaignId, 100);
  const nowIso = new Date().toISOString();

  const camp = await db
    .prepare(
      `SELECT c.*, s.owner_member_id, s.status AS seller_status, COALESCE(s.is_vacation, 0) AS is_vacation, s.deleted_at AS seller_deleted_at
       FROM digital_bundle_campaigns c
       INNER JOIN sellers s ON s.id = c.seller_id
       WHERE c.id = ?
       LIMIT 1`
    )
    .bind(campaignId)
    .first<any>();

  if (!camp) {
    return { ok: false, status: 404, code: 'BUNDLE_NOT_FOUND', error: 'Bundle not found.' };
  }
  const riskMap = await loadShopRiskTierMap(db, [String(camp.seller_id)]);
  const riskTier = riskMap.get(String(camp.seller_id)) || 'SAFE';
  if (String(camp.status) !== 'ACTIVE') {
    return { ok: false, status: 400, code: 'BUNDLE_INACTIVE', error: 'This bundle is not currently active.' };
  }
  if (
    camp.seller_deleted_at ||
    (String(camp.seller_status) !== 'ACTIVE' && String(camp.seller_status) !== 'TRIAL') ||
    Number(camp.is_vacation || 0) === 1 ||
    riskTier === 'BLOCKED'
  ) {
    return { ok: false, status: 403, code: 'SHOP_UNAVAILABLE', error: 'This shop is currently paused for transactions.' };
  }
  if (String(camp.owner_member_id || '') === params.buyerId) {
    return { ok: false, status: 400, code: 'SELF_PURCHASE_BLOCKED', error: 'You cannot purchase a bundle from your own shop.' };
  }
  if (camp.starts_at && String(camp.starts_at) > nowIso) {
    return { ok: false, status: 400, code: 'BUNDLE_NOT_STARTED', error: 'This bundle campaign has not started yet.' };
  }
  if (camp.ends_at && String(camp.ends_at) < nowIso) {
    return { ok: false, status: 400, code: 'BUNDLE_ENDED', error: 'This bundle campaign has ended.' };
  }
  if (camp.total_quota !== null && Number(camp.used_count || 0) >= Number(camp.total_quota)) {
    return { ok: false, status: 409, code: 'BUNDLE_QUOTA_EXHAUSTED', error: 'This bundle campaign has reached its redemption quota.' };
  }

  const buyerUsage = await db
    .prepare(
      `SELECT COUNT(1) AS cnt FROM digital_bundle_quotes
       WHERE campaign_id = ? AND buyer_member_id = ? AND status = 'CONVERTED'`
    )
    .bind(campaignId, params.buyerId)
    .first<{ cnt: number }>();
  const maxPerBuyer = Math.max(1, Number(camp.max_uses_per_buyer || 5));
  if (Number(buyerUsage?.cnt || 0) >= maxPerBuyer) {
    return {
      ok: false,
      status: 409,
      code: 'BUNDLE_BUYER_LIMIT_REACHED',
      error: `You have reached the maximum limit of ${maxPerBuyer} purchases for this bundle.`,
      error_en: `You have reached the maximum of ${maxPerBuyer} purchase(s) for this bundle.`,
    };
  }

  const selections = Array.isArray(params.selections) ? params.selections : [];
  if (selections.length === 0) {
    return { ok: false, status: 400, code: 'EMPTY_SELECTIONS', error: 'Please select the required items for this bundle.' };
  }

  const mergedMap = new Map<string, { product_id: string; variant_key: string; quantity: number }>();
  for (const s of selections) {
    const pid = cleanText(s?.product_id, 100);
    const vkey = cleanText(s?.variant_key || 'default', 80) || 'default';
    const qty = Math.round(Number(s?.quantity || 1));
    if (!pid || qty <= 0) {
      return { ok: false, status: 400, code: 'INVALID_SELECTION', error: 'Invalid bundle item selection.' };
    }
    const key = `${pid}::${vkey.toLowerCase()}`;
    const prev = mergedMap.get(key);
    if (prev) prev.quantity += qty;
    else mergedMap.set(key, { product_id: pid, variant_key: vkey, quantity: qty });
  }

  const requiredPickCount = Number(camp.required_pick_count);
  let totalPicked = 0;
  for (const v of mergedMap.values()) totalPicked += v.quantity;
  if (totalPicked !== requiredPickCount) {
    return {
      ok: false,
      status: 400,
      code: 'BUNDLE_PICK_COUNT_MISMATCH',
      error: `This bundle requires selecting exactly ${requiredPickCount} items (you selected ${totalPicked}).`,
    };
  }

  let allowedRes: { results?: any[] } | null = null;
  try {
    allowedRes = await db
      .prepare(
        `SELECT bi.*, sp.name AS product_title, sp.price_core, sp.status AS product_status,
                COALESCE(sp.is_paused, 0) AS is_paused, sp.deleted_at,
                COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id,
                sp.fulfillment_mode, sp.stock_quantity AS product_stock_qty,
                COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
                (
                  SELECT COUNT(1) FROM seller_codes sc
                  WHERE sc.product_id = bi.product_id AND sc.seller_id = bi.seller_id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
                ) AS available_stock,
                (
                  SELECT COUNT(1) FROM seller_product_releases spr
                  WHERE spr.product_id = bi.product_id AND spr.status = 'ACTIVE'
                ) AS r2_release_count
         FROM digital_bundle_items bi
         INNER JOIN seller_products sp ON sp.id = bi.product_id AND sp.seller_id = bi.seller_id
         LEFT JOIN seller_product_digital_configs dc ON dc.product_id = bi.product_id
         WHERE bi.campaign_id = ? AND bi.is_active = 1`
      )
      .bind(campaignId)
      .all<any>();
  } catch (err: any) {
    if (!String(err?.message || '').includes('seller_product_releases') && !String(err?.message || '').includes('stock_quantity')) {
      throw err;
    }
    allowedRes = await db
      .prepare(
        `SELECT bi.*, sp.name AS product_title, sp.price_core, sp.status AS product_status,
                COALESCE(sp.is_paused, 0) AS is_paused, sp.deleted_at,
                COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id,
                sp.fulfillment_mode, 0 AS product_stock_qty,
                COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
                (
                  SELECT COUNT(1) FROM seller_codes sc
                  WHERE sc.product_id = bi.product_id AND sc.seller_id = bi.seller_id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
                ) AS available_stock,
                0 AS r2_release_count
         FROM digital_bundle_items bi
         INNER JOIN seller_products sp ON sp.id = bi.product_id AND sp.seller_id = bi.seller_id
         LEFT JOIN seller_product_digital_configs dc ON dc.product_id = bi.product_id
         WHERE bi.campaign_id = ? AND bi.is_active = 1`
      )
      .bind(campaignId)
      .all<any>();
  }

  const allowedMap = new Map<string, any>();
  for (const row of allowedRes?.results || []) {
    allowedMap.set(`${row.product_id}::${String(row.variant_key || 'default').toLowerCase()}`, row);
  }

  const linesForAlloc: BundleLineInput[] = [];
  const totalQtyByProductId = new Map<string, number>();
  for (const sel of mergedMap.values()) {
    totalQtyByProductId.set(sel.product_id, (totalQtyByProductId.get(sel.product_id) || 0) + sel.quantity);
  }

  for (const [k, sel] of mergedMap.entries()) {
    const allowed = allowedMap.get(k);
    if (
      !allowed ||
      (String(allowed.product_status) !== 'APPROVED' && String(allowed.product_status) !== 'ACTIVE') ||
      Number(allowed.is_paused || 0) === 1 ||
      allowed.deleted_at
    ) {
      return { ok: false, status: 400, code: 'BUNDLE_SKU_NOT_ELIGIBLE', error: `SKU "${sel.product_id}" is not part of this bundle or is no longer on sale.` };
    }
    if (Number(allowed.is_affiliate || 0) === 1 || Boolean(allowed.origin_product_id)) {
      return { ok: false, status: 400, code: 'BUNDLE_AFFILIATE_FORBIDDEN', error: `Cross-shop affiliate product "${sel.product_id}" is not eligible for bundle discounts.` };
    }
    if (sel.quantity > Number(allowed.max_qty_per_bundle || 1)) {
      return {
        ok: false,
        status: 400,
        code: 'BUNDLE_MAX_QTY_EXCEEDED',
        error: `Item "${allowed.product_title}" can be selected at most ${allowed.max_qty_per_bundle} time(s) in this bundle.`,
      };
    }
    const itemDMode = String(allowed.delivery_mode || 'INVENTORY').toUpperCase();
    const itemFMode = String(allowed.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
    const availStock =
      itemDMode === 'R2_FILE' || itemFMode === 'R2_FILE'
        ? Number(allowed.r2_release_count || 0) > 0
          ? 999
          : 0
        : itemDMode === 'REMOTE_MCP' || itemFMode === 'REMOTE_MCP'
          ? Math.max(0, Number(allowed.product_stock_qty || 0))
          : Math.max(0, Number(allowed.available_stock || 0));
    const aggProductQty = totalQtyByProductId.get(sel.product_id) || sel.quantity;
    if (availStock < aggProductQty) {
      return {
        ok: false,
        status: 409,
        code: 'BUNDLE_INSUFFICIENT_STOCK',
        error: `Item "${allowed.product_title}" only has ${availStock} code(s) available in stock (${aggProductQty} required). Please pick another item.`,
      };
    }
    linesForAlloc.push({
      product_id: String(allowed.product_id),
      product_title: String(allowed.product_title || ''),
      variant_key: String(allowed.variant_key || 'default'),
      unit_price_core: Math.round(Number(allowed.price_core || 0)),
      quantity: sel.quantity,
    });
  }

  const allocation = allocateBundlePrices(
    linesForAlloc,
    String(camp.discount_type) as BundleDiscountType,
    Number(camp.discount_value || 0)
  );

  const ttlMinutes = Math.max(5, Math.min(60, Number(gate.config?.quote_ttl_minutes || 15)));
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
  const quoteId = genId('dbq');

  await db
    .prepare(
      `INSERT INTO digital_bundle_quotes (
         id, campaign_id, campaign_version, seller_id, buyer_member_id, items_json,
         subtotal_core, discount_core, total_payable_core, currency_code, status,
         expires_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CORE', 'OPEN', ?, ?, ?)`
    )
    .bind(
      quoteId,
      campaignId,
      Number(camp.version || 1),
      String(camp.seller_id),
      params.buyerId,
      JSON.stringify(allocation.units),
      allocation.subtotal_core,
      allocation.discount_core,
      allocation.total_payable_core,
      expiresAt,
      nowIso,
      nowIso
    )
    .run();

  return {
    ok: true,
    status: 201,
    quote: {
      quote_id: quoteId,
      campaign_id: campaignId,
      campaign_version: Number(camp.version || 1),
      seller_id: String(camp.seller_id),
      allow_voucher_stacking: Number(camp.allow_voucher_stacking || 0) === 1,
      currency_code: 'CORE',
      subtotal_core: allocation.subtotal_core,
      discount_core: allocation.discount_core,
      total_payable_core: allocation.total_payable_core,
      expires_at: expiresAt,
      units: allocation.units,
    },
  };
}

export interface ValidatedBundleCheckoutQuote {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  error_en?: string;
  quoteId?: string;
  campaignId?: string;
  campaignVersion?: number;
  maxUsesPerBuyer?: number;
  sellerId?: string;
  units?: AllocatedBundleUnit[];
  subtotalCore?: number;
  discountCore?: number;
  totalPayableCore?: number;
  allowVoucherStacking?: boolean;
}

/**
 * Re-validates a bundle quote right inside `POST /api/seller-orders/multi` before reserving stock:
 * - Re-checks `pick_bundle` feature flag (403 FEATURE_DISABLED if Admin turned OFF while quote open)
 * - Checks quote ownership, OPEN status, expiry (`409 BUNDLE_QUOTE_EXPIRED`)
 * - Rejects voucher stacking if `!allow_voucher_stacking` (`400 BUNDLE_VOUCHER_STACKING_NOT_ALLOWED`)
 * - Checks campaign still ACTIVE, version unchanged, and EVERY SKU live price unchanged (`409 BUNDLE_QUOTE_STALE`)
 */
export async function validateDigitalBundleQuoteForOrder(
  db: D1Database,
  params: {
    quoteId: string;
    buyerId: string;
    hasShopVoucher: boolean;
    hasPlatformVoucher: boolean;
  }
): Promise<ValidatedBundleCheckoutQuote> {
  const gate = await requireDigitalFeatureEnabled(db, 'pick_bundle');
  if (!gate.enabled) {
    return { ok: false, status: 403, code: 'FEATURE_DISABLED', error: gate.error_vi, error_en: gate.error_en };
  }

  const quoteId = cleanText(params.quoteId, 100);
  const nowIso = new Date().toISOString();

  const quote = await db
    .prepare('SELECT * FROM digital_bundle_quotes WHERE id = ? LIMIT 1')
    .bind(quoteId)
    .first<any>();
  if (!quote) {
    return { ok: false, status: 404, code: 'BUNDLE_QUOTE_NOT_FOUND', error: 'Bundle quote not found.' };
  }
  if (String(quote.buyer_member_id) !== params.buyerId) {
    return { ok: false, status: 403, code: 'BUNDLE_QUOTE_FORBIDDEN', error: 'This bundle quote does not belong to your account.' };
  }
  if (String(quote.status) !== 'OPEN') {
    return {
      ok: false,
      status: 409,
      code: 'BUNDLE_QUOTE_ALREADY_USED',
      error: `Bundle quote is already in ${quote.status} status. Please generate a new quote.`,
    };
  }
  if (String(quote.expires_at) <= nowIso) {
    await db
      .prepare("UPDATE digital_bundle_quotes SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'OPEN'")
      .bind(nowIso, quoteId)
      .run()
      .catch(() => {});
    return {
      ok: false,
      status: 409,
      code: 'BUNDLE_QUOTE_EXPIRED',
      error: 'Bundle quote has expired. Please review the total and generate a new quote.',
    };
  }

  const camp = await db
    .prepare(
      `SELECT c.*, s.status AS seller_status, COALESCE(s.is_vacation, 0) AS is_vacation, s.deleted_at AS seller_deleted_at
       FROM digital_bundle_campaigns c
       INNER JOIN sellers s ON s.id = c.seller_id
       WHERE c.id = ?
       LIMIT 1`
    )
    .bind(quote.campaign_id)
    .first<any>();

  const riskMap = camp ? await loadShopRiskTierMap(db, [String(camp.seller_id)]) : new Map<string, string>();
  const riskTier = camp ? riskMap.get(String(camp.seller_id)) || 'SAFE' : 'BLOCKED';

  if (
    !camp ||
    String(camp.status) !== 'ACTIVE' ||
    camp.seller_deleted_at ||
    (String(camp.seller_status) !== 'ACTIVE' && String(camp.seller_status) !== 'TRIAL') ||
    Number(camp.is_vacation || 0) === 1 ||
    riskTier === 'BLOCKED' ||
    (camp.starts_at && String(camp.starts_at) > nowIso) ||
    (camp.ends_at && String(camp.ends_at) < nowIso) ||
    (camp.total_quota !== null && Number(camp.used_count || 0) >= Number(camp.total_quota))
  ) {
    return {
      ok: false,
      status: 409,
      code: 'BUNDLE_CAMPAIGN_UNAVAILABLE',
      error: 'This bundle campaign is paused, expired, or out of quota.',
      error_en: 'This bundle campaign is paused, expired, or out of quota.',
    };
  }

  // Muse M3: Pre-check per-buyer limit at order validation (also enforced atomically inside multi.ts db.batch())
  const maxUsesPerBuyer = Math.max(1, Number(camp.max_uses_per_buyer || 5));
  const buyerUsage = await db
    .prepare(
      `SELECT COUNT(1) AS cnt FROM digital_bundle_quotes
       WHERE campaign_id = ? AND buyer_member_id = ? AND status = 'CONVERTED'`
    )
    .bind(quote.campaign_id, params.buyerId)
    .first<{ cnt: number }>();
  if (Number(buyerUsage?.cnt || 0) >= maxUsesPerBuyer) {
    return {
      ok: false,
      status: 409,
      code: 'BUNDLE_BUYER_LIMIT_REACHED',
      error: `You have reached the maximum limit of ${maxUsesPerBuyer} purchases for this bundle.`,
      error_en: `You have reached the maximum limit of ${maxUsesPerBuyer} purchase(s) for this bundle.`,
    };
  }

  const allowStacking = Number(camp.allow_voucher_stacking || 0) === 1;
  if (!allowStacking && (params.hasShopVoucher || params.hasPlatformVoucher)) {
    return {
      ok: false,
      status: 400,
      code: 'BUNDLE_VOUCHER_STACKING_NOT_ALLOWED',
      error: 'Pick-your-own bundles cannot be stacked with shop or platform vouchers.',
    };
  }

  if (Number(camp.version || 1) !== Number(quote.campaign_version || 1)) {
    await db
      .prepare("UPDATE digital_bundle_quotes SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'OPEN'")
      .bind(nowIso, quoteId)
      .run()
      .catch(() => {});
    return {
      ok: false,
      status: 409,
      code: 'BUNDLE_QUOTE_STALE',
      error: 'This bundle was recently updated by the seller. Please request a fresh quote before placing the order.',
    };
  }

  let units: AllocatedBundleUnit[] = [];
  try {
    const parsed = JSON.parse(String(quote.items_json || '[]'));
    if (Array.isArray(parsed)) units = parsed;
  } catch {
    return { ok: false, status: 400, code: 'BUNDLE_QUOTE_CORRUPT', error: 'Corrupted bundle quote payload.' };
  }
  if (units.length === 0) {
    return { ok: false, status: 400, code: 'BUNDLE_QUOTE_EMPTY', error: 'Bundle quote is empty.' };
  }

  const uniqueProductIds = Array.from(new Set(units.map((u) => u.product_id)));
  const ph = uniqueProductIds.map(() => '?').join(', ');
  const liveProdsRes = await db
    .prepare(
      `SELECT id, price_core, status, COALESCE(is_paused, 0) AS is_paused, deleted_at
       FROM seller_products
       WHERE seller_id = ? AND id IN (${ph})`
    )
    .bind(quote.seller_id, ...uniqueProductIds)
    .all<any>();

  const liveMap = new Map<string, any>();
  for (const p of liveProdsRes?.results || []) liveMap.set(String(p.id), p);

  for (const u of units) {
    const lp = liveMap.get(u.product_id);
    if (
      !lp ||
      (String(lp.status) !== 'APPROVED' && String(lp.status) !== 'ACTIVE') ||
      Number(lp.is_paused || 0) === 1 ||
      lp.deleted_at
    ) {
      await db
        .prepare("UPDATE digital_bundle_quotes SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'OPEN'")
        .bind(nowIso, quoteId)
        .run()
        .catch(() => {});
      return {
        ok: false,
        status: 409,
        code: 'BUNDLE_QUOTE_STALE',
        error: `Product "${u.product_title}" in this bundle is no longer on sale. Please re-select the bundle.`,
      };
    }
    const livePrice = Math.round(Number(lp.price_core || 0));
    if (livePrice !== Math.round(Number(u.unit_price_core || 0))) {
      await db
        .prepare("UPDATE digital_bundle_quotes SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'OPEN'")
        .bind(nowIso, quoteId)
        .run()
        .catch(() => {});
      return {
        ok: false,
        status: 409,
        code: 'BUNDLE_QUOTE_STALE',
        error: `Price of "${u.product_title}" changed (${u.unit_price_core.toLocaleString('en-US')} -> ${livePrice.toLocaleString('en-US')} Core). Please confirm a fresh quote.`,
      };
    }
  }

  const sumPayable = units.reduce((s, u) => s + Number(u.allocated_price_core || 0), 0);
  if (sumPayable !== Number(quote.total_payable_core || 0)) {
    return { ok: false, status: 400, code: 'BUNDLE_ALLOCATION_MISMATCH', error: 'Bundle price allocation reconciliation mismatch.' };
  }

  return {
    ok: true,
    status: 200,
    quoteId,
    campaignId: String(quote.campaign_id),
    campaignVersion: Number(quote.campaign_version || 1),
    maxUsesPerBuyer,
    sellerId: String(quote.seller_id),
    units,
    subtotalCore: Number(quote.subtotal_core || 0),
    discountCore: Number(quote.discount_core || 0),
    totalPayableCore: sumPayable,
    allowVoucherStacking: allowStacking,
  };
}

export const BUNDLE_HITL_MAX_EFFECTIVE_DISCOUNT_PCT = 30;

/**
 * Computes the worst-case effective discount percentage for a digital bundle campaign across
 * all 3 pricing modes (PERCENT, FIXED_CORE on cheapest pick combo, FIXED_BUNDLE_PRICE on most expensive pick combo).
 */
export function computeBundleEffectiveDiscountPct(params: {
  discountType: BundleDiscountType;
  discountValue: number;
  requiredPickCount: number;
  items: Array<{ price_core: number; max_qty_per_bundle: number }>;
}): number {
  const { discountType, discountValue, requiredPickCount, items } = params;
  if (discountType === 'PERCENT') {
    return Number.isFinite(discountValue) ? discountValue : 0;
  }
  const unitPrices: number[] = [];
  for (const it of items) {
    const p = Math.max(0, Number(it.price_core || 0));
    const maxQ = Math.max(1, Math.round(Number(it.max_qty_per_bundle || 1)));
    for (let q = 0; q < maxQ; q++) unitPrices.push(p);
  }
  unitPrices.sort((a, b) => a - b);
  const pickN = Math.max(1, Math.round(Number(requiredPickCount || 1)));
  if (unitPrices.length < pickN) return 100;
  const minPickTotal = unitPrices.slice(0, pickN).reduce((sum, v) => sum + v, 0);
  const maxPickTotal = unitPrices.slice(-pickN).reduce((sum, v) => sum + v, 0);
  if (discountType === 'FIXED_CORE') {
    return minPickTotal > 0 ? (discountValue / minPickTotal) * 100 : 100;
  }
  return maxPickTotal > 0 ? ((maxPickTotal - discountValue) / maxPickTotal) * 100 : 100;
}

/**
 * Recomputes live effective discount % for a persisted bundle campaign using current `seller_products.price_core`.
 */
export async function computeCampaignEffectiveDiscountPct(
  db: D1Database,
  sellerId: string,
  campaignId: string
): Promise<{ ok: boolean; effectiveDiscountPct: number; campaign?: any }> {
  const camp = await db
    .prepare(
      `SELECT id, seller_id, status, required_pick_count, discount_type, discount_value
       FROM digital_bundle_campaigns
       WHERE id = ? AND seller_id = ? LIMIT 1`
    )
    .bind(campaignId, sellerId)
    .first<any>();
  if (!camp) return { ok: false, effectiveDiscountPct: 0 };

  const itemsRes = await db
    .prepare(
      `SELECT bi.product_id, bi.max_qty_per_bundle, sp.price_core
       FROM digital_bundle_items bi
       INNER JOIN seller_products sp ON sp.id = bi.product_id AND sp.seller_id = bi.seller_id
       WHERE bi.campaign_id = ? AND bi.is_active = 1 AND sp.deleted_at IS NULL`
    )
    .bind(campaignId)
    .all<{ product_id: string; max_qty_per_bundle: number; price_core: number }>();

  const pct = computeBundleEffectiveDiscountPct({
    discountType: String(camp.discount_type || 'PERCENT').toUpperCase() as BundleDiscountType,
    discountValue: Number(camp.discount_value || 0),
    requiredPickCount: Number(camp.required_pick_count || 2),
    items: (itemsRes?.results || []).map((r) => ({
      price_core: Number(r.price_core || 0),
      max_qty_per_bundle: Number(r.max_qty_per_bundle || 1),
    })),
  });
  return { ok: true, effectiveDiscountPct: Math.round(pct * 100) / 100, campaign: camp };
}

/**
 * Anti-HITL-bypass guard: whenever a product's `price_core` changes (increase OR decrease),
 * re-evaluates every ACTIVE bundle containing that product. Any campaign whose effective discount
 * now exceeds 30% (e.g. FIXED_BUNDLE_PRICE after price increase or FIXED_CORE after price decrease)
 * is automatically PAUSED with an audit log entry in `security_logs`.
 */
export async function pauseExceedingBundlesOnProductPriceChange(
  db: D1Database,
  sellerId: string,
  productId: string,
  actorLabel = 'seller_price_change'
): Promise<{ pausedCampaignIds: string[] }> {
  let campRows: Array<{ id: string; discount_type: string; discount_value: number; required_pick_count: number }> = [];
  try {
    const res = await db
      .prepare(
        `SELECT DISTINCT c.id, c.discount_type, c.discount_value, c.required_pick_count
         FROM digital_bundle_campaigns c
         INNER JOIN digital_bundle_items bi ON bi.campaign_id = c.id
         WHERE c.seller_id = ? AND c.status = 'ACTIVE'
           AND bi.product_id = ? AND bi.is_active = 1`
      )
      .bind(sellerId, productId)
      .all<{ id: string; discount_type: string; discount_value: number; required_pick_count: number }>();
    campRows = res?.results || [];
  } catch (err: unknown) {
    const msg = String(err instanceof Error ? err.message : err || '');
    if (/no such table/i.test(msg)) {
      return { pausedCampaignIds: [] };
    }
    throw err;
  }

  if (campRows.length === 0) return { pausedCampaignIds: [] };

  const pausedCampaignIds: string[] = [];
  const nowIso = new Date().toISOString();

  for (const camp of campRows) {
    const evalRes = await computeCampaignEffectiveDiscountPct(db, sellerId, String(camp.id));
    if (!evalRes.ok || evalRes.effectiveDiscountPct <= BUNDLE_HITL_MAX_EFFECTIVE_DISCOUNT_PCT) {
      continue;
    }

    const auditId = genId('sec_bnd');
    const details = JSON.stringify({
      seller_id: sellerId,
      product_id: productId,
      campaign_id: camp.id,
      discount_type: camp.discount_type,
      discount_value: camp.discount_value,
      required_pick_count: camp.required_pick_count,
      effective_discount_pct: evalRes.effectiveDiscountPct,
      threshold_pct: BUNDLE_HITL_MAX_EFFECTIVE_DISCOUNT_PCT,
      actor: actorLabel,
    });

    await db
      .prepare(
        `UPDATE digital_bundle_campaigns
         SET status = 'PAUSED', version = version + 1, updated_at = ?
         WHERE id = ? AND seller_id = ? AND status = 'ACTIVE'`
      )
      .bind(nowIso, camp.id, sellerId)
      .run();

    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, ip_address, details, created_at)
         VALUES (?, ?, '', 'BUNDLE_AUTO_PAUSED_HITL_PRICE_DRIFT', ?, 'WARN', 'internal', ?, datetime('now'))`
      )
      .bind(auditId, actorLabel, String(camp.id), details)
      .run()
      .catch(() => {});

    pausedCampaignIds.push(String(camp.id));
  }

  return { pausedCampaignIds };
}
