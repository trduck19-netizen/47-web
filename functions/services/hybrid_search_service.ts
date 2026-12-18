/**
 * Hybrid Semantic Search Engine & Zero-Result Demand Tracker (Phase 5 — Wave 5.3)
 *
 * Architecture & Rule 15 invariants:
 * - Optional bindings `env.AI` (`@cf/baai/bge-m3`, 1024 dims) and `env.PRODUCT_VECTOR_INDEX` (Vectorize `topK: 24`).
 * - Gracefully falls back to `LEXICAL_ONLY` when either binding is unconfigured ($0 mode & local unit tests).
 * - Combines lexical D1 results and semantic Vectorize matches via Reciprocal Rank Fusion (k = 60).
 * - Zero AI hallucination: EVERY semantic candidate is hydrated & hard-filtered against D1 (`APPROVED`, `is_paused=0`,
 *   active non-banned shop) for real live prices & stock.
 * - Cleans vectors (`deleteByIds`) when products are deleted/paused/rejected or sellers are suspended/fraud_banned.
 * - Scrubs PII (emails, phones, bank accounts, crypto wallets, tokens) before persisting `zero_result_search_stats`.
 */
import { getPublicReadDb } from './d1_read_replica_service';
import { verifyAdminAuth } from './mission_service';
import { verifyStoreApiAccess } from './store_api_service';

export const BGE_M3_MODEL = '@cf/baai/bge-m3';
export const VECTORIZE_TOP_K = 24;
export const RRF_K = 60;

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Admin-Key, X-Api-Key',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const arr = new Uint8Array(buf);
  let hex = '';
  for (let i = 0; i < arr.length; i++) hex += arr[i].toString(16).padStart(2, '0');
  return hex;
}

/**
 * Scrubs PII (emails, phones, bank accounts, wallets, API keys/tokens) from search queries
 * before storing aggregated zero-result demand stats.
 */
export function scrubSearchQueryForDemandStats(rawQuery: string): string | null {
  let q = String(rawQuery || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (q.length < 2) return null;

  // Strip emails
  q = q.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ');
  // Strip URLs
  q = q.replace(/https?:\/\/\S+/gi, ' ');
  // Strip API keys / tokens (wcg_*, sk_*, pk_*, Bearer ...)
  q = q.replace(/\b(?:wcg|sk|pk|tok|api|key)[_-][A-Za-z0-9_-]{8,}\b/gi, ' ');
  // Strip EVM & Tron wallet addresses
  q = q.replace(/\b0x[a-fA-F0-9]{16,}\b/g, ' ');
  q = q.replace(/\bT[1-9A-HJ-NP-Za-km-z]{25,35}\b/g, ' ');
  // Strip phone numbers & bank account numbers (8+ digits with optional spaces/dots/dashes)
  q = q.replace(/(?:\+?\d[\d\s.-]{7,}\d)/g, ' ');

  q = q.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (q.length < 2) return null;
  return q;
}

export function isHybridSemanticConfigured(env: any): boolean {
  return Boolean(
    env?.AI &&
      typeof env.AI.run === 'function' &&
      env?.PRODUCT_VECTOR_INDEX &&
      typeof env.PRODUCT_VECTOR_INDEX.query === 'function'
  );
}

/**
 * Computes Reciprocal Rank Fusion (k = 60) over lexical and semantic ID rankings.
 */
export function computeRrfRanking(
  lexicalIds: string[],
  semanticIds: string[],
  k = RRF_K
): Array<{ id: string; rrfScore: number; lexicalRank: number | null; semanticRank: number | null }> {
  const scores = new Map<string, { score: number; lexicalRank: number | null; semanticRank: number | null }>();
  for (let i = 0; i < lexicalIds.length; i++) {
    const id = lexicalIds[i];
    const rank = i + 1;
    const prev = scores.get(id) || { score: 0, lexicalRank: null, semanticRank: null };
    prev.score += 1 / (k + rank);
    if (prev.lexicalRank === null) prev.lexicalRank = rank;
    scores.set(id, prev);
  }
  for (let i = 0; i < semanticIds.length; i++) {
    const id = semanticIds[i];
    const rank = i + 1;
    const prev = scores.get(id) || { score: 0, lexicalRank: null, semanticRank: null };
    prev.score += 1 / (k + rank);
    if (prev.semanticRank === null) prev.semanticRank = rank;
    scores.set(id, prev);
  }
  return Array.from(scores.entries())
    .map(([id, meta]) => ({
      id,
      rrfScore: Number(meta.score.toFixed(6)),
      lexicalRank: meta.lexicalRank,
      semanticRank: meta.semanticRank,
    }))
    .sort((a, b) => b.rrfScore - a.rrfScore);
}

async function generateBgeM3Embedding(aiBinding: any, text: string): Promise<number[] | null> {
  const clean = String(text || '').trim().slice(0, 1500);
  if (!clean) return null;
  try {
    const res = await aiBinding.run(BGE_M3_MODEL, { text: [clean] });
    const vec = Array.isArray(res?.data?.[0])
      ? res.data[0]
      : Array.isArray(res?.[0])
        ? res[0]
        : null;
    if (!vec || vec.length === 0) return null;
    return vec;
  } catch {
    return null;
  }
}

export async function upsertProductVectorAsync(
  env: any,
  product: {
    id: string;
    seller_id: string;
    name: string;
    category_name?: string | null;
    description?: string | null;
    industry_id?: string | null;
    product_type?: string | null;
    status?: string | null;
    is_paused?: number | boolean | null;
  }
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  if (!isHybridSemanticConfigured(env)) {
    return { ok: true, skipped: true, reason: 'OPTIONAL_BINDING_NOT_CONFIGURED' };
  }
  const statusUpper = String(product.status || '').toUpperCase();
  if (statusUpper !== 'APPROVED' || Number(product.is_paused || 0) === 1) {
    return await deleteProductVectorsAsync(env, [product.id]);
  }
  const embedText = [
    product.name,
    product.category_name || '',
    product.industry_id || '',
    String(product.description || '').slice(0, 400),
  ]
    .filter(Boolean)
    .join(' | ');
  const values = await generateBgeM3Embedding(env.AI, embedText);
  if (!values) return { ok: false, reason: 'EMBEDDING_FAILED' };
  try {
    await env.PRODUCT_VECTOR_INDEX.upsert([
      {
        id: String(product.id),
        values,
        metadata: {
          seller_id: String(product.seller_id || ''),
          industry_id: String(product.industry_id || 'other'),
          product_type: String(product.product_type || 'digital'),
        },
      },
    ]);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'VECTORIZE_UPSERT_FAILED' };
  }
}

export async function deleteProductVectorsAsync(
  env: any,
  productIds: string[]
): Promise<{ ok: boolean; deleted: number; skipped?: boolean }> {
  const cleanIds = productIds.map((id) => String(id || '').trim()).filter(Boolean);
  if (cleanIds.length === 0) return { ok: true, deleted: 0 };
  if (!env?.PRODUCT_VECTOR_INDEX || typeof env.PRODUCT_VECTOR_INDEX.deleteByIds !== 'function') {
    return { ok: true, deleted: 0, skipped: true };
  }
  try {
    await env.PRODUCT_VECTOR_INDEX.deleteByIds(cleanIds);
    return { ok: true, deleted: cleanIds.length };
  } catch {
    return { ok: false, deleted: 0 };
  }
}

export async function deleteAllSellerProductVectorsAsync(
  db: D1Database,
  env: any,
  sellerId: string
): Promise<{ ok: boolean; deleted: number; skipped?: boolean }> {
  if (!env?.PRODUCT_VECTOR_INDEX || typeof env.PRODUCT_VECTOR_INDEX.deleteByIds !== 'function') {
    return { ok: true, deleted: 0, skipped: true };
  }
  const rows = await db
    .prepare('SELECT id FROM seller_products WHERE seller_id = ? LIMIT 500')
    .bind(sellerId)
    .all<{ id: string }>()
    .catch(() => ({ results: [] }));
  const ids = (rows?.results || []).map((r) => String(r.id));
  return await deleteProductVectorsAsync(env, ids);
}

/**
 * Queries semantic product IDs from Vectorize (`topK: 24`) using `@cf/baai/bge-m3`.
 * Returns `mode: 'LEXICAL_ONLY'` cleanly if optional bindings are absent.
 */
export async function querySemanticProductIds(
  env: any,
  query: string
): Promise<{ mode: 'HYBRID_RRF' | 'LEXICAL_ONLY'; ids: string[] }> {
  const cleanQ = String(query || '').trim();
  if (cleanQ.length < 2 || !isHybridSemanticConfigured(env)) {
    return { mode: 'LEXICAL_ONLY', ids: [] };
  }
  const vec = await generateBgeM3Embedding(env.AI, cleanQ);
  if (!vec) return { mode: 'LEXICAL_ONLY', ids: [] };
  try {
    const qRes = await env.PRODUCT_VECTOR_INDEX.query(vec, { topK: VECTORIZE_TOP_K, returnMetadata: 'none' });
    const matches = Array.isArray(qRes?.matches) ? qRes.matches : [];
    const ids = matches
      .map((m: any) => String(m?.id || '').trim())
      .filter(Boolean)
      .slice(0, VECTORIZE_TOP_K);
    return { mode: 'HYBRID_RRF', ids };
  } catch {
    return { mode: 'LEXICAL_ONLY', ids: [] };
  }
}

/**
 * Enhances `/api/search` lexical results with Vectorize (`topK: 24`) + RRF (`k = 60`),
 * always hydrating & hard-filtering semantic candidates from D1 Read Replica (0 AI hallucination).
 */
export async function enhanceSearchResultsWithHybridRrf(params: {
  db: D1Database;
  env: any;
  query: string;
  searchData: any;
  limit?: number;
  category?: string;
  sellerId?: string;
  productType?: string;
  minPrice?: number;
  maxPrice?: number;
}): Promise<any> {
  const { db, env, query, searchData } = params;
  const semantic = await querySemanticProductIds(env, query);
  if (semantic.mode !== 'HYBRID_RRF' || semantic.ids.length === 0) {
    return { ...searchData, search_mode: 'LEXICAL_ONLY' };
  }

  const existingProducts: any[] = Array.isArray(searchData?.products) ? searchData.products : [];
  const productMap = new Map<string, any>();
  const lexicalIds: string[] = [];
  for (const p of existingProducts) {
    const pid = String(p?.id || '');
    if (!pid) continue;
    lexicalIds.push(pid);
    productMap.set(pid, p);
  }

  const missingSemanticIds = semantic.ids.filter((id) => !productMap.has(id)).slice(0, VECTORIZE_TOP_K);
  if (missingSemanticIds.length > 0) {
    const readDb = getPublicReadDb({ DB: db }) || db;
    const placeholders = missingSemanticIds.map(() => '?').join(',');
    const conds: string[] = [
      `sp.id IN (${placeholders})`,
      `UPPER(sp.status) = 'APPROVED'`,
      `COALESCE(sp.is_paused, 0) = 0`,
      `sp.deleted_at IS NULL`,
      `s.deleted_at IS NULL`,
      `UPPER(s.status) IN ('ACTIVE', 'TRIAL')`,
      `COALESCE(s.fraud_banned, 0) = 0`,
      `COALESCE(s.is_vacation, 0) = 0`,
    ];
    const binds: any[] = [...missingSemanticIds];
    if (params.sellerId) {
      conds.push(`sp.seller_id = ?`);
      binds.push(params.sellerId);
    }
    if (params.productType && (params.productType === 'digital' || params.productType === 'physical')) {
      conds.push(`LOWER(COALESCE(sp.product_type, 'digital')) = ?`);
      binds.push(params.productType);
    }
    if (typeof params.minPrice === 'number' && Number.isFinite(params.minPrice)) {
      conds.push(`sp.price_core >= ?`);
      binds.push(params.minPrice);
    }
    if (typeof params.maxPrice === 'number' && Number.isFinite(params.maxPrice)) {
      conds.push(`sp.price_core <= ?`);
      binds.push(params.maxPrice);
    }
    const hydrated = await readDb
      .prepare(
        `SELECT sp.id, sp.seller_id, sp.name, sp.game_slug, sp.category_name, sp.industry_id,
                sp.cover_url, sp.price_core, sp.original_price_core, sp.product_type,
                sp.fulfillment_mode, sp.stock_quantity, sp.external_platform, sp.external_domain,
                s.slug AS seller_slug, s.name AS seller_name, s.status AS seller_status,
                (
                  SELECT COUNT(*) FROM seller_codes sc
                  WHERE sc.product_id = COALESCE(sp.origin_product_id, sp.id)
                    AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
                ) AS vault_stock_count
         FROM seller_products sp
         INNER JOIN sellers s ON s.id = sp.seller_id
         WHERE ${conds.join(' AND ')}`
      )
      .bind(...binds)
      .all<any>()
      .catch(() => ({ results: [] }));

    for (const row of hydrated?.results || []) {
      const fMode = String(row.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
      const stockQty =
        String(row.product_type || '').toLowerCase() === 'physical' || fMode === 'MANUAL_SERVICE'
          ? Number(row.stock_quantity || 0)
          : fMode === 'EXTERNAL_LINK'
            ? 0
            : Number(row.vault_stock_count || row.stock_quantity || 0);
      productMap.set(String(row.id), {
        id: String(row.id),
        title: String(row.name || ''),
        name: String(row.name || ''),
        slug: String(row.id),
        seller_id: String(row.seller_id),
        seller_slug: String(row.seller_slug || ''),
        seller_name: String(row.seller_name || ''),
        seller_status: String(row.seller_status || 'ACTIVE'),
        seller_verified: String(row.seller_status || '').toUpperCase() === 'ACTIVE',
        is_official: String(row.seller_id) === 'seller_universal_mall',
        industry_id: row.industry_id || 'other',
        category_name: row.category_name || '',
        product_type: row.product_type || 'digital',
        fulfillment_mode: fMode,
        external_platform: row.external_platform || null,
        external_domain: row.external_domain || null,
        current_price: Number(row.price_core || 0),
        price_core: Number(row.price_core || 0),
        original_price: Number(row.original_price_core || row.price_core || 0),
        thumbnail_url: row.cover_url || '',
        cover_url: row.cover_url || '',
        stock_quantity: stockQty,
      });
    }
  }

  // Keep only semantic IDs that passed live D1 validation
  const verifiedSemanticIds = semantic.ids.filter((id) => productMap.has(id));
  const ranked = computeRrfRanking(lexicalIds, verifiedSemanticIds, RRF_K);
  const maxItems = Math.max(1, Math.min(50, Number(params.limit || 20)));
  const mergedProducts = ranked
    .slice(0, maxItems)
    .map((entry) => ({
      ...productMap.get(entry.id),
      rrf_score: entry.rrfScore,
    }));

  return {
    ...searchData,
    search_mode: 'HYBRID_RRF',
    products: mergedProducts,
    totalProducts: Math.max(Number(searchData?.totalProducts || 0), mergedProducts.length),
  };
}

const SYNTHETIC_PROBE_QUERY_RE =
  /^(?:probe_|zzz_|xyz_|__test_verify__|test_verify_|audit_probe_)/i;

/**
 * Detects synthetic automated audit / smoke-probe queries so they never pollute
 * zero-result search demand analytics for Admins or Sellers.
 */
export function isSyntheticProbeQuery(rawQuery: string): boolean {
  const normalized = String(rawQuery || '').trim().toLowerCase();
  if (!normalized) return true;
  return SYNTHETIC_PROBE_QUERY_RE.test(normalized);
}

/**
 * Records a PII-scrubbed zero-result search query into `zero_result_search_stats`.
 */
export async function recordZeroResultSearch(
  db: D1Database,
  rawQuery: string,
  categoryHint?: string | null
): Promise<{ recorded: boolean; queryClean?: string }> {
  const clean = scrubSearchQueryForDemandStats(rawQuery);
  if (!clean || isSyntheticProbeQuery(clean)) return { recorded: false };
  const normalizedKey = clean.toLowerCase();
  const queryHash = await sha256Hex(normalizedKey);
  const nowIso = new Date().toISOString();
  const cat = String(categoryHint || '').trim().slice(0, 60) || null;
  await db
    .prepare(
      `INSERT INTO zero_result_search_stats (
         query_hash, query_clean, category_hint, hit_count, last_searched_at, created_at
       ) VALUES (?, ?, ?, 1, ?, ?)
       ON CONFLICT(query_hash) DO UPDATE SET
         hit_count = hit_count + 1,
         category_hint = COALESCE(excluded.category_hint, zero_result_search_stats.category_hint),
         last_searched_at = excluded.last_searched_at`
    )
    .bind(queryHash, clean, cat, nowIso, nowIso)
    .run();
  return { recorded: true, queryClean: clean };
}

export async function listTopZeroResultDemand(
  db: D1Database,
  limit = 15
): Promise<Array<{ query_hash: string; query_clean: string; category_hint: string | null; hit_count: number; last_searched_at: string }>> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const res = await db
    .prepare(
      `SELECT query_hash, query_clean, category_hint, hit_count, last_searched_at
       FROM zero_result_search_stats
       WHERE LOWER(TRIM(query_clean)) NOT LIKE 'probe\\_%' ESCAPE '\\'
         AND LOWER(TRIM(query_clean)) NOT LIKE 'zzz\\_%' ESCAPE '\\'
         AND LOWER(TRIM(query_clean)) NOT LIKE 'xyz\\_%' ESCAPE '\\'
         AND LOWER(TRIM(query_clean)) NOT LIKE '\\_\\_test\\_verify\\_\\_%' ESCAPE '\\'
         AND LOWER(TRIM(query_clean)) NOT LIKE 'test\\_verify\\_%' ESCAPE '\\'
         AND LOWER(TRIM(query_clean)) NOT LIKE 'audit\\_probe\\_%' ESCAPE '\\'
       ORDER BY hit_count DESC, last_searched_at DESC
       LIMIT ?`
    )
    .bind(safeLimit)
    .all<any>()
    .catch(() => ({ results: [] }));
  return (res?.results || []).filter((row) => !isSyntheticProbeQuery(String(row?.query_clean || '')));
}

/**
 * Handles `GET /api/seller/search-demand` and `GET /api/admin/search-demand` (ISSUE-424 Auth FIRST).
 */
export async function handleZeroResultDemandRoute(
  request: Request,
  env: any,
  audience: 'seller' | 'admin'
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'GET') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);

  if (audience === 'admin') {
    const auth = await verifyAdminAuth(request, env, 'DASHBOARD_STATS_FULL');
    if (!auth.authorized) {
      return jsonRes({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }, 401);
    }
  } else {
    const auth = await verifyStoreApiAccess(request, env);
    if (!auth.authorized || !auth.seller) {
      return jsonRes(
        { success: false, code: auth.errorCode || auth.code || 'UNAUTHORIZED', error: auth.error || 'Unauthorized' },
        auth.status || 401
      );
    }
  }

  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const url = new URL(request.url);
  const limit = Number(url.searchParams.get('limit') || (audience === 'admin' ? 25 : 15));
  const items = await listTopZeroResultDemand(db, limit);
  return jsonRes({
    success: true,
    search_mode: isHybridSemanticConfigured(env) ? 'HYBRID_RRF' : 'LEXICAL_ONLY',
    items,
  });
}
