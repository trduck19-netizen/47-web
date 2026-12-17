/**
 * Standing Sealed-Floor Auto-RFQ Service (Wave 4.3 — <50ms, 0-polling, Vickrey Second-Price)
 *
 * - Sellers pre-configure sealed floor (`rfq_floor_price_core`, `rfq_min_qty`, `rfq_enabled`) on `seller_products`.
 * - Buyer AI submits `submit_buy_intent` in a single HTTP request (no Durable Objects, no polling):
 *   1. Matches approved `digital_offer_links` / `digital_catalog_items` (or text/category fallback).
 *   2. Filters `mcp_eligible = 1`, `sellers.status = 'ACTIVE'`, `fraud_banned = 0`, not quarantined,
 *      `fulfillment_mode != 'EXTERNAL_LINK'`, and real deliverable stock `>= qty`.
 *   3. Deduplicates shared physical inventory sources via `source_inventory_key` / `origin_product_id`
 *      so affiliate mirrors cannot create phantom competition.
 *   4. Computes Vickrey second-price clearing price without ever disclosing any seller's `rfq_floor_price_core`.
 *   5. Issues HMAC-SHA256 signed `quote_token` (120s TTL) without locking stock until `create_direct_order`.
 */

export const AUTO_RFQ_QUOTE_TTL_SEC = 120;

export interface AutoRfqSecretEnv {
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

export interface AutoRfqQuotePayload {
  v: 1;
  buyer_member_id: string;
  seller_id: string;
  product_id: string;
  quantity: number;
  quoted_unit_core: number;
  quoted_total_core: number;
  exp: number;
}

export interface ConfigureSellerRfqInput {
  db: D1Database;
  sellerId: string;
  productId: string;
  rfqEnabled: boolean;
  rfqFloorPriceCore?: number | null;
  rfqMinQty?: number;
  sandbox?: boolean;
}

export interface MatchStandingAutoRfqInput {
  db: D1Database;
  env: AutoRfqSecretEnv;
  buyerMemberId: string;
  catalogItem?: string;
  query?: string;
  category?: string;
  quantity: number;
  maxUnitCore?: number | null;
  minSellerTrustScore?: number;
  scopedSellerId?: string | null;
}

function resolveRfqSigningSecret(env?: AutoRfqSecretEnv | null): string {
  const secret = String(env?.JWT_SECRET || env?.MARKETPLACE_CODE_KEY || '').trim();
  if (secret.length < 16) {
    throw new Error('AUTO_RFQ_SIGNING_SECRET_MISCONFIGURED');
  }
  return `universal-mall:auto-rfq:v1:${secret}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToString(b64url: string): string {
  const norm = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const pad = norm.length % 4 === 0 ? '' : '='.repeat(4 - (norm.length % 4));
  const binary = atob(norm + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function computeHmacHex(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  let hex = '';
  for (let i = 0; i < sig.length; i++) hex += sig[i].toString(16).padStart(2, '0');
  return hex;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signAutoRfqQuoteToken(
  payload: AutoRfqQuotePayload,
  env: AutoRfqSecretEnv
): Promise<string> {
  const secret = resolveRfqSigningSecret(env);
  const payloadB64 = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sigHex = await computeHmacHex(payloadB64, secret);
  return `rfq1.${payloadB64}.${sigHex}`;
}

export async function verifyAutoRfqQuoteToken(
  token: string,
  env: AutoRfqSecretEnv,
  expected?: {
    buyerMemberId?: string;
    productId?: string;
    sellerId?: string;
    quantity?: number;
    nowSec?: number;
  }
): Promise<{ ok: true; payload: AutoRfqQuotePayload } | { ok: false; code: string; message: string }> {
  const raw = String(token || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'rfq1' || !parts[1] || !parts[2]) {
    return { ok: false, code: 'INVALID_RFQ_QUOTE_TOKEN', message: 'Malformed RFQ quote token' };
  }
  let secret: string;
  try {
    secret = resolveRfqSigningSecret(env);
  } catch {
    return { ok: false, code: 'SERVER_MISCONFIGURED', message: 'RFQ signing key not configured' };
  }
  const expectedSig = await computeHmacHex(parts[1], secret);
  if (!timingSafeEqualStr(expectedSig, parts[2].toLowerCase())) {
    return { ok: false, code: 'INVALID_RFQ_QUOTE_SIGNATURE', message: 'RFQ quote token signature verification failed' };
  }
  let payload: AutoRfqQuotePayload;
  try {
    payload = JSON.parse(base64UrlToString(parts[1])) as AutoRfqQuotePayload;
  } catch {
    return { ok: false, code: 'INVALID_RFQ_QUOTE_TOKEN', message: 'Malformed RFQ quote payload' };
  }
  if (payload?.v !== 1 || !payload.product_id || !payload.seller_id || !payload.buyer_member_id) {
    return { ok: false, code: 'INVALID_RFQ_QUOTE_TOKEN', message: 'Incomplete RFQ quote payload' };
  }
  const nowSec = expected?.nowSec ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(payload.exp) || payload.exp < nowSec) {
    return { ok: false, code: 'RFQ_QUOTE_EXPIRED', message: 'RFQ quote token has expired (120s TTL)' };
  }
  if (expected?.buyerMemberId && payload.buyer_member_id !== expected.buyerMemberId) {
    return { ok: false, code: 'RFQ_QUOTE_BUYER_MISMATCH', message: 'RFQ quote token belongs to a different buyer' };
  }
  if (expected?.productId && payload.product_id !== expected.productId) {
    return { ok: false, code: 'RFQ_QUOTE_PRODUCT_MISMATCH', message: 'RFQ quote token does not match product_id' };
  }
  if (expected?.sellerId && payload.seller_id !== expected.sellerId) {
    return { ok: false, code: 'RFQ_QUOTE_SELLER_MISMATCH', message: 'RFQ quote token does not match seller_id' };
  }
  if (expected?.quantity !== undefined && payload.quantity !== expected.quantity) {
    return { ok: false, code: 'RFQ_QUOTE_QUANTITY_MISMATCH', message: 'RFQ quote token quantity does not match order quantity' };
  }
  if (payload.quoted_unit_core < 1000 || payload.quoted_total_core < 1000) {
    return { ok: false, code: 'INVALID_RFQ_QUOTE_PRICE', message: 'Invalid RFQ quote price' };
  }
  return { ok: true, payload };
}

export async function configureSellerProductRfq(input: ConfigureSellerRfqInput): Promise<
  | {
      ok: true;
      sandbox: boolean;
      product_id: string;
      rfq_enabled: boolean;
      rfq_floor_price_core: number | null;
      rfq_min_qty: number;
    }
  | { ok: false; code: string; message: string; httpStatus?: number }
> {
  const { db, sellerId, productId, rfqEnabled, sandbox = false } = input;
  if (!productId) {
    return { ok: false, code: 'MISSING_PRODUCT_ID', message: 'product_id is required', httpStatus: 400 };
  }

  const product = await db
    .prepare(
      `SELECT id, seller_id, price_core, fulfillment_mode, resell_map_price
       FROM seller_products
       WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
       LIMIT 1`
    )
    .bind(productId, sellerId)
    .first<any>();

  if (!product) {
    return { ok: false, code: 'PRODUCT_NOT_FOUND', message: 'Product not found in this store', httpStatus: 404 };
  }

  if (rfqEnabled && String(product.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
    return {
      ok: false,
      code: 'EXTERNAL_LISTING_RFQ_FORBIDDEN',
      message: 'External marketplace listings (EXTERNAL_LINK) cannot enable Standing Auto-RFQ.',
      httpStatus: 409,
    };
  }

  const listPrice = Math.round(Number(product.price_core || 0));
  const mapFloor = Math.max(0, Math.round(Number(product.resell_map_price || 0)));
  const minQty = Math.max(1, Math.min(1000, Math.floor(Number(input.rfqMinQty ?? 1) || 1)));
  let floorCore: number | null =
    input.rfqFloorPriceCore !== undefined && input.rfqFloorPriceCore !== null
      ? Math.round(Number(input.rfqFloorPriceCore))
      : null;

  if (rfqEnabled) {
    if (floorCore === null || !Number.isFinite(floorCore) || floorCore < 1000) {
      return {
        ok: false,
        code: 'INVALID_RFQ_FLOOR_PRICE',
        message: 'rfq_floor_price_core must be an integer >= 1000 VND when rfq_enabled is true.',
        httpStatus: 400,
      };
    }
    if (floorCore > listPrice) {
      return {
        ok: false,
        code: 'RFQ_FLOOR_EXCEEDS_LIST_PRICE',
        message: `rfq_floor_price_core (${floorCore}) cannot exceed listed price_core (${listPrice}).`,
        httpStatus: 400,
      };
    }
    if (mapFloor > 0 && floorCore < mapFloor) {
      return {
        ok: false,
        code: 'RFQ_FLOOR_BELOW_MAP',
        message: `rfq_floor_price_core (${floorCore}) cannot be below MAP floor (${mapFloor}).`,
        httpStatus: 400,
      };
    }
  }

  if (!sandbox) {
    await db
      .prepare(
        `UPDATE seller_products
         SET rfq_enabled = ?,
             rfq_floor_price_core = ?,
             rfq_min_qty = ?,
             updated_at = datetime('now')
         WHERE id = ? AND seller_id = ? AND deleted_at IS NULL`
      )
      .bind(rfqEnabled ? 1 : 0, floorCore, minQty, productId, sellerId)
      .run();
  }

  return {
    ok: true,
    sandbox,
    product_id: productId,
    rfq_enabled: rfqEnabled,
    rfq_floor_price_core: floorCore,
    rfq_min_qty: minQty,
  };
}

interface RawRfqCandidateRow {
  product_id: string;
  product_name: string;
  seller_id: string;
  seller_slug: string;
  seller_name: string;
  reputation_score: number;
  price_core: number;
  rfq_floor_price_core: number;
  rfq_min_qty: number;
  fulfillment_mode: string;
  product_type: string;
  stock_quantity: number;
  in_stock_codes: number;
  origin_product_id: string | null;
  source_inventory_key: string | null;
  is_reseller_mirror: number;
}

export async function matchStandingAutoRfq(input: MatchStandingAutoRfqInput): Promise<
  | {
      matched: false;
      code: string;
      message: string;
      competing_sources_count: number;
    }
  | {
      matched: true;
      pricing_mechanism: 'VICKREY_SECOND_PRICE';
      winner: {
        seller_id: string;
        seller_slug: string;
        seller_name: string;
        product_id: string;
        product_name: string;
        reputation_score: number;
      };
      quantity: number;
      list_unit_core: number;
      quoted_unit_core: number;
      quoted_total_core: number;
      savings_core: number;
      competing_sources_count: number;
      quote_token: string;
      expires_at: string;
      stock_locked: false;
    }
> {
  const { db, env, buyerMemberId } = input;
  const quantity = Math.max(1, Math.min(100, Math.floor(Number(input.quantity) || 1)));
  const minTrust = Math.max(0, Math.min(100, Number(input.minSellerTrustScore || 0)));
  const maxUnitCore =
    input.maxUnitCore !== undefined && input.maxUnitCore !== null && Number.isFinite(Number(input.maxUnitCore))
      ? Math.round(Number(input.maxUnitCore))
      : null;
  const nowIso = new Date().toISOString();

  const catalogRef = String(input.catalogItem || '').trim();
  const queryText = String(input.query || '').trim();
  const category = String(input.category || '').trim();

  if (!catalogRef && !queryText && !category) {
    return {
      matched: false,
      code: 'MISSING_BUY_INTENT_FILTER',
      message: 'Provide catalog_item (slug/id), query, or category.',
      competing_sources_count: 0,
    };
  }

  let resolvedCatalogId: string | null = null;
  if (catalogRef) {
    const cat = await db
      .prepare(
        `SELECT id FROM digital_catalog_items
         WHERE (id = ? OR LOWER(slug) = LOWER(?)) AND status = 'ACTIVE'
         LIMIT 1`
      )
      .bind(catalogRef, catalogRef)
      .first<{ id?: string }>()
      .catch(() => null);
    if (!cat?.id) {
      return {
        matched: false,
        code: 'CATALOG_ITEM_NOT_FOUND',
        message: `Catalog item '${catalogRef}' not found or inactive.`,
        competing_sources_count: 0,
      };
    }
    resolvedCatalogId = String(cat.id);
  }

  const whereParts: string[] = [
    `sp.deleted_at IS NULL`,
    `COALESCE(sp.is_paused, 0) = 0`,
    `sp.status IN ('APPROVED', 'ACTIVE')`,
    `COALESCE(sp.rfq_enabled, 0) = 1`,
    `sp.rfq_floor_price_core IS NOT NULL`,
    `sp.rfq_floor_price_core >= 1000`,
    `COALESCE(sp.rfq_min_qty, 1) <= ?`,
    `UPPER(COALESCE(sp.fulfillment_mode, 'AUTO_VAULT')) != 'EXTERNAL_LINK'`,
    `s.deleted_at IS NULL`,
    `UPPER(s.status) = 'ACTIVE'`,
    `COALESCE(s.mcp_eligible, 0) = 1`,
    `COALESCE(s.is_vacation, 0) = 0`,
    `COALESCE(s.fraud_banned, 0) = 0`,
    `(s.mcp_quarantined_until IS NULL OR s.mcp_quarantined_until <= ?)`,
    `COALESCE(s.reputation_score, 75) >= ?`,
  ];
  const binds: any[] = [quantity, nowIso, minTrust];

  if (input.scopedSellerId) {
    whereParts.push(`sp.seller_id = ?`);
    binds.push(input.scopedSellerId);
  }

  let fromClause = '';
  if (resolvedCatalogId) {
    fromClause = `
      FROM digital_offer_links l
      INNER JOIN seller_products sp ON sp.id = l.product_id AND sp.seller_id = l.seller_id
      INNER JOIN sellers s ON s.id = sp.seller_id
    `;
    whereParts.push(`l.catalog_item_id = ?`, `l.approval_status = 'APPROVED'`);
    binds.push(resolvedCatalogId);
  } else {
    fromClause = `
      FROM seller_products sp
      INNER JOIN sellers s ON s.id = sp.seller_id
      LEFT JOIN digital_offer_links l ON l.product_id = sp.id AND l.seller_id = sp.seller_id AND l.approval_status = 'APPROVED'
    `;
    if (queryText) {
      whereParts.push(`(LOWER(sp.name) LIKE LOWER(?) OR LOWER(COALESCE(sp.description, '')) LIKE LOWER(?))`);
      const like = `%${queryText}%`;
      binds.push(like, like);
    }
    if (category) {
      whereParts.push(`(LOWER(COALESCE(sp.industry_id, '')) = LOWER(?) OR LOWER(COALESCE(sp.category_name, '')) = LOWER(?))`);
      binds.push(category, category);
    }
  }

  const sql = `
    SELECT
      sp.id AS product_id,
      sp.name AS product_name,
      sp.seller_id,
      s.slug AS seller_slug,
      s.name AS seller_name,
      COALESCE(s.reputation_score, 75) AS reputation_score,
      sp.price_core,
      sp.rfq_floor_price_core,
      COALESCE(sp.rfq_min_qty, 1) AS rfq_min_qty,
      COALESCE(sp.fulfillment_mode, 'AUTO_VAULT') AS fulfillment_mode,
      COALESCE(sp.product_type, 'digital') AS product_type,
      COALESCE(sp.stock_quantity, 0) AS stock_quantity,
      (SELECT COUNT(*) FROM seller_codes sc
       WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id)
         AND sc.status = 'IN_STOCK'
         AND sc.deleted_at IS NULL) AS in_stock_codes,
      sp.origin_product_id,
      l.source_inventory_key,
      COALESCE(l.is_reseller_mirror, 0) AS is_reseller_mirror
    ${fromClause}
    WHERE ${whereParts.join(' AND ')}
    LIMIT 100
  `;

  const rowsRes = await db.prepare(sql).bind(...binds).all<RawRfqCandidateRow>();
  const rawRows = rowsRes?.results || [];

  // Filter live deliverable stock >= quantity & buyer max budget
  const eligible = rawRows.filter((r) => {
    const isAutoVaultDigital =
      String(r.product_type || 'digital').toLowerCase() !== 'physical' &&
      String(r.fulfillment_mode || 'AUTO_VAULT').toUpperCase() === 'AUTO_VAULT';
    const deliverableStock = isAutoVaultDigital ? Number(r.in_stock_codes || 0) : Number(r.stock_quantity || 0);
    if (deliverableStock < quantity) return false;
    const floor = Math.round(Number(r.rfq_floor_price_core || 0));
    if (floor < 1000) return false;
    if (maxUnitCore !== null && floor > maxUnitCore) return false;
    return true;
  });

  if (eligible.length === 0) {
    return {
      matched: false,
      code: 'NO_RFQ_MATCH',
      message: 'No eligible MCP-verified store matched the Standing Auto-RFQ criteria and stock requirement.',
      competing_sources_count: 0,
    };
  }

  // Deduplicate by physical inventory source so affiliate mirrors sharing the same inventory cannot distort Vickrey pricing
  const bestBySource = new Map<string, RawRfqCandidateRow>();
  for (const r of eligible) {
    const explicitKey = r.source_inventory_key ? String(r.source_inventory_key).trim() : '';
    const originId = r.origin_product_id ? String(r.origin_product_id).trim() : '';
    const sourceKey = explicitKey || (originId ? `origin:${originId}` : `prod:${r.product_id}`);
    const existing = bestBySource.get(sourceKey);
    if (!existing) {
      bestBySource.set(sourceKey, r);
      continue;
    }
    const rBetter =
      Number(r.rfq_floor_price_core) < Number(existing.rfq_floor_price_core) ||
      (Number(r.rfq_floor_price_core) === Number(existing.rfq_floor_price_core) &&
        (Number(r.is_reseller_mirror || 0) < Number(existing.is_reseller_mirror || 0) ||
          (Number(r.is_reseller_mirror || 0) === Number(existing.is_reseller_mirror || 0) &&
            Number(r.reputation_score || 0) > Number(existing.reputation_score || 0))));
    if (rBetter) {
      bestBySource.set(sourceKey, r);
    }
  }

  const distinctCandidates = Array.from(bestBySource.values()).sort((a, b) => {
    const floorDiff = Number(a.rfq_floor_price_core) - Number(b.rfq_floor_price_core);
    if (floorDiff !== 0) return floorDiff;
    const repDiff = Number(b.reputation_score || 0) - Number(a.reputation_score || 0);
    if (repDiff !== 0) return repDiff;
    return String(a.product_id).localeCompare(String(b.product_id));
  });

  const winner = distinctCandidates[0];
  const winnerList = Math.round(Number(winner.price_core || 0));
  const winnerFloor = Math.round(Number(winner.rfq_floor_price_core || 0));

  let clearingUnit: number;
  if (distinctCandidates.length >= 2) {
    const secondFloor = Math.round(Number(distinctCandidates[1].rfq_floor_price_core || winnerList));
    const upperCap = maxUnitCore !== null ? Math.min(winnerList, maxUnitCore) : winnerList;
    clearingUnit = Math.max(winnerFloor, Math.min(upperCap, secondFloor));
  } else {
    // Single distinct source: clear at buyer maxUnitCore (if within [floor, list]) or listed price, never exposing floor
    clearingUnit =
      maxUnitCore !== null ? Math.max(winnerFloor, Math.min(winnerList, maxUnitCore)) : winnerList;
  }

  const quotedTotal = Math.round(clearingUnit * quantity);
  const expSec = Math.floor(Date.now() / 1000) + AUTO_RFQ_QUOTE_TTL_SEC;
  const expiresAt = new Date(expSec * 1000).toISOString();

  const quoteToken = await signAutoRfqQuoteToken(
    {
      v: 1,
      buyer_member_id: buyerMemberId,
      seller_id: winner.seller_id,
      product_id: winner.product_id,
      quantity,
      quoted_unit_core: clearingUnit,
      quoted_total_core: quotedTotal,
      exp: expSec,
    },
    env
  );

  return {
    matched: true,
    pricing_mechanism: 'VICKREY_SECOND_PRICE',
    winner: {
      seller_id: winner.seller_id,
      seller_slug: winner.seller_slug,
      seller_name: winner.seller_name,
      product_id: winner.product_id,
      product_name: winner.product_name,
      reputation_score: Number(winner.reputation_score || 75),
    },
    quantity,
    list_unit_core: winnerList,
    quoted_unit_core: clearingUnit,
    quoted_total_core: quotedTotal,
    savings_core: Math.max(0, Math.round((winnerList - clearingUnit) * quantity)),
    competing_sources_count: distinctCandidates.length,
    quote_token: quoteToken,
    expires_at: expiresAt,
    stock_locked: false,
  };
}
