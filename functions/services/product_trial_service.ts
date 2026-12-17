/**
 * One-Tap Product Trial Service (Phase 7 Part B — Wave 7.1)
 *
 * Security & Architecture invariants:
 * - Supports `R2_PREVIEW` (15 MB hard TransformStream cap, 10-minute HMAC signed URL, atomic CAS `trial_calls_used < trial_max_calls`)
 *   and `REMOTE_MCP_TRIAL` (trust_score >= 60 + verified/active member, calls `mall_provision_item` with `is_trial: true, trial_max_calls`).
 * - Prohibits trials on `INVENTORY` & `EXTERNAL_LINK` products.
 * - Enforces `UNIQUE(product_id, buyer_member_id)`, `trial_daily_shop_quota`, and edge rate limiting.
 * - ISSUE-424: Auth/RBAC (401/403) ALWAYS runs BEFORE R2 binding check (503).
 * - Does NOT reference `sellers.r2_used_bytes` prematurely (Wave 7.5 wires atomic quota CAS later).
 */
import type { R2BucketLike } from '../routes/route_types';
import { enforceEdgeRateLimit } from './edge_rate_limit_service';
import { verifyMemberAuth } from './mission_service';
import {
  isBlockedReleaseExtension,
  sanitizeReleaseFileName,
  streamUploadToR2WithSha256,
} from './r2_digital_delivery_service';
import { provisionSellerRemoteMcpItem } from './seller_remote_mcp_service';
import { releaseSellerR2QuotaAtomic, reserveSellerR2QuotaAtomic } from './seller_saas_service';
import { verifyStoreApiAccess } from './store_api_service';
import { extractUserAiKeyFromRequest } from './user_ai_api_service';

export const TRIAL_PREVIEW_MAX_BYTES = 15 * 1024 * 1024; // 15 MiB hard ceiling
export const TRIAL_PREVIEW_URL_TTL_SECONDS = 10 * 60; // 10 minutes
export const REMOTE_MCP_TRIAL_MIN_TRUST_SCORE = 60;

export const VALID_TRIAL_MODES = ['NONE', 'R2_PREVIEW', 'REMOTE_MCP_TRIAL'] as const;
export type ProductTrialMode = (typeof VALID_TRIAL_MODES)[number];

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key, X-File-Name',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function bytesToHex(arr: Uint8Array): string {
  let out = '';
  for (let i = 0; i < arr.length; i++) out += arr[i].toString(16).padStart(2, '0');
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function generateTrialGrantId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return `trg_${bytesToHex(bytes)}`;
}

export function normalizeTrialMode(raw: unknown): ProductTrialMode {
  const up = String(raw || '').trim().toUpperCase();
  if ((VALID_TRIAL_MODES as readonly string[]).includes(up)) return up as ProductTrialMode;
  return 'NONE';
}

export function buildTrialPreviewR2Key(sellerId: string, productId: string, safeFileName: string): string {
  const s = String(sellerId || '').replace(/[^A-Za-z0-9_-]/g, '');
  const p = String(productId || '').replace(/[^A-Za-z0-9_-]/g, '');
  const f = sanitizeReleaseFileName(safeFileName);
  return `sellers/${s}/products/${p}/preview/${f}`;
}

function resolveTrialSigningSecret(env: any): string | null {
  const secret = String(env?.MARKETPLACE_CODE_KEY || env?.JWT_SECRET || '').trim();
  return secret.length >= 16 ? secret : null;
}

async function computeTrialHmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function signTrialPreviewUrl(params: {
  grantId: string;
  env: any;
  ttlSeconds?: number;
  nowMs?: number;
}): Promise<{ ok: true; url: string; exp: number; sig: string } | { ok: false; code: string }> {
  const secret = resolveTrialSigningSecret(params.env);
  if (!secret) return { ok: false, code: 'SERVER_MISCONFIGURED' };
  const ttl = Math.max(60, Math.min(600, Math.floor(params.ttlSeconds ?? TRIAL_PREVIEW_URL_TTL_SECONDS)));
  const exp = Math.floor((params.nowMs ?? Date.now()) / 1000) + ttl;
  const sig = await computeTrialHmacHex(secret, `tr:v1:${params.grantId}:${exp}`);
  return {
    ok: true,
    exp,
    sig,
    url: `/api/trials/preview/${encodeURIComponent(params.grantId)}?exp=${exp}&sig=${sig}`,
  };
}

export async function verifyTrialPreviewSignature(params: {
  grantId: string;
  expRaw: string | null;
  sigRaw: string | null;
  env: any;
  nowMs?: number;
}): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const secret = resolveTrialSigningSecret(params.env);
  if (!secret) return { ok: false, status: 503, code: 'SERVER_MISCONFIGURED', error: 'Signing secret missing.' };
  const exp = Number(params.expRaw || 0);
  const sig = String(params.sigRaw || '').trim().toLowerCase();
  if (!Number.isFinite(exp) || exp <= 0 || sig.length !== 64) {
    return { ok: false, status: 403, code: 'INVALID_TRIAL_SIGNATURE', error: 'Invalid trial preview signature.' };
  }
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (exp < nowSec) {
    return { ok: false, status: 403, code: 'TRIAL_LINK_EXPIRED', error: 'Trial preview link has expired.' };
  }
  const expected = await computeTrialHmacHex(secret, `tr:v1:${params.grantId}:${exp}`);
  if (!constantTimeEqualHex(sig, expected)) {
    return { ok: false, status: 403, code: 'INVALID_TRIAL_SIGNATURE', error: 'Invalid trial preview signature.' };
  }
  return { ok: true };
}

/**
 * Seller uploads 15 MB capped trial preview file (`PUT /api/seller/products/:id/trial-preview`).
 * Registered BEFORE `/api/seller/products/:id` in `seller_portal_routes.ts`.
 */
export async function handleSellerTrialPreviewUploadRoute(
  context: { request: Request; env: any },
  productId: string
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'PUT' && method !== 'POST') {
    return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
  }

  // ISSUE-424: Auth/RBAC FIRST before R2 binding check
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes({ success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Forbidden for User AI Keys.' }, 403);
  }
  const auth = await verifyStoreApiAccess(request, env, { requiredRole: 'MANAGE_STOCK' });
  if (!auth.authorized || !auth.seller) {
    return jsonRes(
      { success: false, code: auth.errorCode || auth.code || 'UNAUTHORIZED', error: auth.error || 'Unauthorized' },
      auth.status || 401
    );
  }
  if (!env?.DB) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const db = env.DB as D1Database;
  const sellerId = String(auth.seller.id);
  const product = await db
    .prepare(
      `SELECT id, seller_id, fulfillment_mode, product_type
       FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1`
    )
    .bind(productId, sellerId)
    .first<{ id: string; seller_id: string; fulfillment_mode: string; product_type: string }>()
    .catch(() => null);
  if (!product) {
    return jsonRes({ success: false, code: 'PRODUCT_NOT_FOUND', error: 'Product not found.' }, 404);
  }
  const fMode = String(product.fulfillment_mode || '').toUpperCase();
  if (fMode === 'EXTERNAL_LINK' || fMode === 'AUTO_VAULT' || String(product.product_type || '').toLowerCase() === 'physical') {
    return jsonRes(
      {
        success: false,
        code: 'TRIAL_UNSUPPORTED_MODE',
        error: 'Trial preview uploads are prohibited on INVENTORY/AUTO_VAULT, EXTERNAL_LINK, and physical products.',
      },
      400
    );
  }

  const url = new URL(request.url);
  const rawFileNameHeader = String(request.headers.get('X-File-Name') || url.searchParams.get('file_name') || '').trim();
  const rawFileName = (() => {
    try {
      return decodeURIComponent(rawFileNameHeader);
    } catch {
      return rawFileNameHeader;
    }
  })();
  if (!rawFileName) {
    return jsonRes({ success: false, code: 'FILE_NAME_REQUIRED', error: 'X-File-Name header or file_name query is required.' }, 400);
  }
  const safeFileName = sanitizeReleaseFileName(rawFileName);
  if (isBlockedReleaseExtension(safeFileName) || isBlockedReleaseExtension(rawFileName)) {
    return jsonRes({ success: false, code: 'EXECUTABLE_FILE_BLOCKED', error: 'Executable files are prohibited.' }, 400);
  }

  const bucket = env.DIGITAL_ASSETS_BUCKET as R2BucketLike | undefined;
  if (!bucket) {
    return jsonRes(
      { success: false, code: 'R2_BUCKET_NOT_CONFIGURED', error: 'Optional R2 binding DIGITAL_ASSETS_BUCKET is not configured.' },
      503
    );
  }
  if (!request.body) {
    return jsonRes({ success: false, code: 'EMPTY_FILE_BODY', error: 'Preview stream body is required.' }, 400);
  }

  const prevCfg = await db
    .prepare('SELECT preview_r2_key, preview_size_bytes FROM seller_product_digital_configs WHERE product_id = ? LIMIT 1')
    .bind(productId)
    .first<{ preview_r2_key?: string | null; preview_size_bytes?: number }>()
    .catch(() => null);
  const oldPreviewKey = prevCfg?.preview_r2_key ? String(prevCfg.preview_r2_key) : null;
  const oldPreviewSize = Math.max(0, Number(prevCfg?.preview_size_bytes || 0));

  // Wave P2 MEDIUM #16: Pre-check R2 storage quota BEFORE calling bucket.put() (0 wasted R2 writes)
  const preQuotaRow = await db
    .prepare('SELECT r2_used_bytes, r2_quota_bytes, saas_plan_tier FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(sellerId)
    .first<{ r2_used_bytes?: number; r2_quota_bytes?: number; saas_plan_tier?: string }>()
    .catch(() => null);
  if (preQuotaRow) {
    const usedB = Math.max(0, Number(preQuotaRow.r2_used_bytes || 0));
    const quotaB = Math.max(0, Number(preQuotaRow.r2_quota_bytes ?? 209715200));
    const declaredB = Number(request.headers.get('Content-Length') || 0);
    const projectedDelta = Number.isFinite(declaredB) && declaredB > 0 ? Math.max(0, declaredB - oldPreviewSize) : (oldPreviewSize === 0 ? 1 : 0);
    if (projectedDelta > 0 && usedB + projectedDelta > quotaB) {
      return jsonRes(
        {
          success: false,
          code: 'R2_QUOTA_EXCEEDED',
          error: 'R2 storage quota exceeded. Free up space or upgrade to Seller Pro.',
          used_bytes: usedB,
          quota_bytes: quotaB,
          plan_tier: preQuotaRow.saas_plan_tier || 'FREE',
        },
        413
      );
    }
  }

  const contentType = String(request.headers.get('Content-Type') || 'application/octet-stream').split(';')[0].trim();
  const r2Key = buildTrialPreviewR2Key(sellerId, productId, safeFileName);
  let meta: { sha256Hex: string; byteLength: number };
  const declaredContentLen = Number(request.headers.get('Content-Length') || 0);
  try {
    meta = await streamUploadToR2WithSha256({
      bucket,
      r2Key,
      body: request.body,
      contentType,
      maxBytes: TRIAL_PREVIEW_MAX_BYTES,
      contentLength: Number.isFinite(declaredContentLen) && declaredContentLen > 0 ? declaredContentLen : null,
      customMetadata: { seller_id: sellerId, product_id: productId, kind: 'trial_preview' },
    });
  } catch (err: any) {
    if (String(err?.message || '').includes('FILE_TOO_LARGE')) {
      return jsonRes(
        {
          success: false,
          code: 'TRIAL_PREVIEW_TOO_LARGE',
          error: `Trial preview exceeds hard limit of 15 MB (${TRIAL_PREVIEW_MAX_BYTES} bytes).`,
        },
        413
      );
    }
    return jsonRes({ success: false, code: 'R2_UPLOAD_FAILED', error: 'Failed to upload trial preview.' }, 502);
  }

  if (meta.byteLength <= 0) {
    await bucket.delete(r2Key).catch(() => {});
    return jsonRes({ success: false, code: 'EMPTY_FILE_BODY', error: 'Preview file is empty.' }, 400);
  }

  // Wave 7.5: Atomic R2 storage quota CAS for trial preview upload as well
  const deltaBytes = meta.byteLength - oldPreviewSize;
  if (deltaBytes > 0) {
    const quotaRes = await reserveSellerR2QuotaAtomic(db, sellerId, deltaBytes);
    if (!quotaRes.ok) {
      await bucket.delete(r2Key).catch(() => {});
      return jsonRes(
        {
          success: false,
          code: 'R2_QUOTA_EXCEEDED',
          error: 'R2 storage quota exceeded. Free up space or upgrade to Seller Pro.',
          used_bytes: quotaRes.usedBytes,
          quota_bytes: quotaRes.quotaBytes,
          plan_tier: quotaRes.planTier,
        },
        413
      );
    }
  }

  const nowIso = new Date().toISOString();
  try {
    await db
      .prepare(
        `INSERT INTO seller_product_digital_configs (
           product_id, seller_id, delivery_mode, trial_mode, preview_r2_key, preview_file_name, preview_size_bytes,
           created_at, updated_at
         ) VALUES (?, ?, 'R2_FILE', 'R2_PREVIEW', ?, ?, ?, ?, ?)
         ON CONFLICT(product_id) DO UPDATE SET
           trial_mode = 'R2_PREVIEW',
           preview_r2_key = excluded.preview_r2_key,
           preview_file_name = excluded.preview_file_name,
           preview_size_bytes = excluded.preview_size_bytes,
           updated_at = excluded.updated_at`
      )
      .bind(productId, sellerId, r2Key, safeFileName, meta.byteLength, nowIso, nowIso)
      .run();
  } catch (dbErr) {
    await bucket.delete(r2Key).catch(() => {});
    if (deltaBytes > 0) {
      await releaseSellerR2QuotaAtomic(db, sellerId, deltaBytes).catch(() => {});
    }
    return jsonRes({ success: false, code: 'PREVIEW_DB_SAVE_FAILED', error: 'Could not save trial preview metadata.' }, 500);
  }

  if (deltaBytes < 0) {
    await releaseSellerR2QuotaAtomic(db, sellerId, -deltaBytes).catch(() => {});
  }
  if (oldPreviewKey && oldPreviewKey !== r2Key) {
    await bucket.delete(oldPreviewKey).catch(() => {});
  }

  return jsonRes(
    {
      success: true,
      product_id: productId,
      trial_mode: 'R2_PREVIEW',
      preview_r2_key: r2Key,
      preview_file_name: safeFileName,
      preview_size_bytes: meta.byteLength,
      sha256_hex: meta.sha256Hex,
    },
    200
  );
}

/**
 * Shared trial issuer used by `POST /api/trials/products/:productId` and Buyer MCP `request_product_trial`.
 */
export async function issueProductTrialGrant(params: {
  db: D1Database;
  env: any;
  member: any;
  productId: string;
  request?: Request;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
  nowMs?: number;
}): Promise<
  | {
      ok: true;
      grant_id: string;
      trial_mode: 'R2_PREVIEW' | 'REMOTE_MCP_TRIAL';
      preview_url?: string;
      trial_token?: string;
      instructions?: string;
      expires_at: string;
      trial_max_calls: number;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  const { db, env, member, productId } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (params.request) {
    const rateBlocked = await enforceEdgeRateLimit(params.request, '/api/trials/products', 'POST', nowMs).catch(() => null);
    if (rateBlocked) {
      return { ok: false, status: 429, code: 'TRIAL_RATE_LIMITED', error: 'Too many trial requests. Please try again later.' };
    }
  }

  const row = await db
    .prepare(
      `SELECT sp.id, sp.seller_id, sp.name, sp.sku, sp.status, sp.is_paused, sp.product_type, sp.fulfillment_mode,
              s.status AS seller_status, COALESCE(s.fraud_banned, 0) AS fraud_banned,
              dc.delivery_mode, dc.trial_mode, dc.trial_duration_seconds, dc.trial_max_calls,
              dc.trial_daily_shop_quota, dc.preview_r2_key, dc.preview_file_name
       FROM seller_products sp
       INNER JOIN sellers s ON s.id = sp.seller_id
       LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
       WHERE sp.id = ? AND sp.deleted_at IS NULL AND s.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(productId)
    .first<any>()
    .catch(() => null);

  if (!row) return { ok: false, status: 404, code: 'PRODUCT_NOT_FOUND', error: 'Product not found.' };
  if (String(row.status || '').toUpperCase() !== 'APPROVED' || Number(row.is_paused || 0) === 1) {
    return { ok: false, status: 400, code: 'PRODUCT_UNAVAILABLE', error: 'Product is not available.' };
  }
  if (!['ACTIVE', 'TRIAL'].includes(String(row.seller_status || '').toUpperCase()) || Number(row.fraud_banned || 0) === 1) {
    return { ok: false, status: 403, code: 'SELLER_UNAVAILABLE', error: 'Seller is not available.' };
  }

  const fMode = String(row.fulfillment_mode || '').toUpperCase();
  const dMode = String(row.delivery_mode || '').toUpperCase();
  if (fMode === 'EXTERNAL_LINK' || dMode === 'EXTERNAL_LINK' || fMode === 'AUTO_VAULT' || dMode === 'INVENTORY') {
    return {
      ok: false,
      status: 400,
      code: 'TRIAL_UNSUPPORTED_MODE',
      error: 'Trials are prohibited for INVENTORY and EXTERNAL_LINK products.',
    };
  }

  const trialMode = normalizeTrialMode(row.trial_mode);
  if (trialMode === 'NONE') {
    return { ok: false, status: 400, code: 'TRIAL_NOT_ENABLED', error: 'Trial is not enabled for this product.' };
  }

  // Trust score & account status gate for REMOTE_MCP_TRIAL
  if (trialMode === 'REMOTE_MCP_TRIAL') {
    const memberTrust = Number(member.trust_score ?? 0);
    const memberStatus = String(member.status || '').toUpperCase();
    if (memberStatus !== 'ACTIVE' || memberTrust < REMOTE_MCP_TRIAL_MIN_TRUST_SCORE) {
      return {
        ok: false,
        status: 403,
        code: 'TRIAL_TRUST_SCORE_INSUFFICIENT',
        error: `REMOTE_MCP_TRIAL requires an ACTIVE verified account with trust_score >= ${REMOTE_MCP_TRIAL_MIN_TRUST_SCORE}.`,
      };
    }
  }

  // Enforce 1 trial per (product, buyer)
  const existingGrant = await db
    .prepare(`SELECT id FROM product_trial_grants WHERE product_id = ? AND buyer_member_id = ? LIMIT 1`)
    .bind(productId, member.id)
    .first<{ id: string }>()
    .catch(() => null);
  if (existingGrant?.id) {
    return { ok: false, status: 409, code: 'TRIAL_ALREADY_CLAIMED', error: 'You have already claimed a trial for this product.' };
  }

  // Enforce daily shop quota
  const dailyQuota = Math.max(1, Math.min(1000, Number(row.trial_daily_shop_quota ?? 20)));
  const todayStartIso = new Date(Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate())).toISOString();
  const todayCount = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM product_trial_grants WHERE seller_id = ? AND created_at >= ?`)
    .bind(row.seller_id, todayStartIso)
    .first<{ cnt: number }>()
    .catch(() => ({ cnt: 0 }));
  if (Number(todayCount?.cnt || 0) >= dailyQuota) {
    return { ok: false, status: 429, code: 'TRIAL_DAILY_SHOP_QUOTA_EXCEEDED', error: 'Shop daily trial quota reached.' };
  }

  const durationSec = Math.max(60, Math.min(86400, Number(row.trial_duration_seconds ?? 900)));
  const maxCalls = Math.max(1, Math.min(50, Number(row.trial_max_calls ?? 3)));
  const expiresAtIso = new Date(nowMs + durationSec * 1000).toISOString();
  const grantId = generateTrialGrantId();

  if (trialMode === 'R2_PREVIEW') {
    if (!row.preview_r2_key) {
      return { ok: false, status: 400, code: 'TRIAL_PREVIEW_NOT_UPLOADED', error: 'Seller has not uploaded a preview file yet.' };
    }
    const signed = await signTrialPreviewUrl({ grantId, env, nowMs });
    if (!signed.ok) {
      return { ok: false, status: 503, code: signed.code, error: 'Signing secret missing.' };
    }
    try {
      await db
        .prepare(
          `INSERT INTO product_trial_grants (
             id, product_id, seller_id, buyer_member_id, trial_mode, trial_token,
             trial_max_calls, trial_calls_used, expires_at, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'R2_PREVIEW', NULL, ?, 0, ?, 'ACTIVE', ?, ?)`
        )
        .bind(grantId, productId, row.seller_id, member.id, maxCalls, expiresAtIso, nowIso, nowIso)
        .run();
    } catch {
      return { ok: false, status: 409, code: 'TRIAL_ALREADY_CLAIMED', error: 'Trial already claimed.' };
    }
    return {
      ok: true,
      grant_id: grantId,
      trial_mode: 'R2_PREVIEW',
      preview_url: signed.url,
      expires_at: expiresAtIso,
      trial_max_calls: maxCalls,
    };
  }

  // REMOTE_MCP_TRIAL: insert grant row first (enforcing UNIQUE), then call mall_provision_item with is_trial: true
  try {
    await db
      .prepare(
        `INSERT INTO product_trial_grants (
           id, product_id, seller_id, buyer_member_id, trial_mode, trial_token,
           trial_max_calls, trial_calls_used, expires_at, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'REMOTE_MCP_TRIAL', NULL, ?, 0, ?, 'ACTIVE', ?, ?)`
      )
      .bind(grantId, productId, row.seller_id, member.id, maxCalls, expiresAtIso, nowIso, nowIso)
      .run();
  } catch {
    return { ok: false, status: 409, code: 'TRIAL_ALREADY_CLAIMED', error: 'Trial already claimed.' };
  }

  const provRes = await provisionSellerRemoteMcpItem({
    db,
    env,
    sellerId: String(row.seller_id),
    orderId: `TRIAL-${grantId}`,
    itemId: productId,
    sku: String(row.sku || ''),
    quantity: 1,
    expiresAtUnix: Math.floor((nowMs + durationSec * 1000) / 1000),
    isTrial: true,
    trialMaxCalls: maxCalls,
    fetchImpl: params.fetchImpl,
    skipDnsCheck: params.skipDnsCheck,
  });

  if (!provRes.ok) {
    // Compensate remove grant so buyer isn't burned by upstream failure
    await db.prepare(`DELETE FROM product_trial_grants WHERE id = ?`).bind(grantId).run().catch(() => {});
    return { ok: false, status: 502, code: provRes.code, error: provRes.message };
  }

  const firstDeliv = provRes.deliverables[0];
  await db
    .prepare(`UPDATE product_trial_grants SET trial_token = ?, updated_at = ? WHERE id = ?`)
    .bind(firstDeliv.code_or_token, new Date().toISOString(), grantId)
    .run()
    .catch(() => {});

  return {
    ok: true,
    grant_id: grantId,
    trial_mode: 'REMOTE_MCP_TRIAL',
    trial_token: firstDeliv.code_or_token,
    instructions: firstDeliv.instructions || '',
    expires_at: expiresAtIso,
    trial_max_calls: maxCalls,
  };
}

/**
 * Route handler: `POST /api/trials/products/:productId` (ISSUE-424 Auth FIRST).
 */
export async function handleProductTrialRequestRoute(
  request: Request,
  env: any,
  productId: string
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'POST') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);

  const auth = await verifyMemberAuth(request, env);
  if (!auth.authorized || !auth.member) {
    return jsonRes({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }, 401);
  }
  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const out = await issueProductTrialGrant({ db, env, member: auth.member, productId, request });
  if (!out.ok) {
    return jsonRes({ success: false, code: out.code, error: out.error }, out.status);
  }
  return jsonRes({ success: true, ...out }, 201);
}

/**
 * Route handler: `GET /api/trials/preview/:grantId?exp=...&sig=...`
 * Verifies 10m HMAC, runs atomic CAS `trial_calls_used < trial_max_calls`, streams from R2 (`private, no-store`).
 */
export async function handleTrialPreviewDownloadRoute(
  request: Request,
  env: any,
  grantId: string
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'GET') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);

  const url = new URL(request.url);
  const sigCheck = await verifyTrialPreviewSignature({
    grantId,
    expRaw: url.searchParams.get('exp'),
    sigRaw: url.searchParams.get('sig'),
    env,
  });
  if (!sigCheck.ok) {
    return jsonRes({ success: false, code: sigCheck.code, error: sigCheck.error }, sigCheck.status);
  }

  const bucket = env?.DIGITAL_ASSETS_BUCKET as R2BucketLike | undefined;
  if (!bucket) {
    return jsonRes({ success: false, code: 'R2_BUCKET_NOT_CONFIGURED', error: 'R2 binding not configured.' }, 503);
  }
  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const nowIso = new Date().toISOString();
  const grant = await db
    .prepare(
      `SELECT g.id, g.product_id, g.trial_mode, g.trial_max_calls, g.trial_calls_used, g.expires_at, g.status,
              dc.preview_r2_key, dc.preview_file_name, dc.preview_size_bytes
       FROM product_trial_grants g
       INNER JOIN seller_product_digital_configs dc ON dc.product_id = g.product_id
       WHERE g.id = ? LIMIT 1`
    )
    .bind(grantId)
    .first<any>()
    .catch(() => null);
  if (!grant || grant.trial_mode !== 'R2_PREVIEW' || !grant.preview_r2_key) {
    return jsonRes({ success: false, code: 'TRIAL_GRANT_NOT_FOUND', error: 'Trial preview grant not found.' }, 404);
  }

  // Atomic CAS increment `trial_calls_used < trial_max_calls AND expires_at > nowIso`
  const casRes = await db
    .prepare(
      `UPDATE product_trial_grants
       SET trial_calls_used = trial_calls_used + 1,
           updated_at = ?
       WHERE id = ? AND status = 'ACTIVE' AND trial_calls_used < trial_max_calls AND expires_at > ?`
    )
    .bind(nowIso, grantId, nowIso)
    .run();
  if (Number(casRes?.meta?.changes || 0) !== 1) {
    return jsonRes({ success: false, code: 'TRIAL_LIMIT_OR_EXPIRED', error: 'Trial call limit reached or expired.' }, 403);
  }

  const r2Obj = await bucket.get(String(grant.preview_r2_key));
  if (!r2Obj || !r2Obj.body) {
    await db
      .prepare(`UPDATE product_trial_grants SET trial_calls_used = CASE WHEN trial_calls_used > 0 THEN trial_calls_used - 1 ELSE 0 END WHERE id = ?`)
      .bind(grantId)
      .run()
      .catch(() => {});
    return jsonRes({ success: false, code: 'TRIAL_FILE_MISSING', error: 'Preview object missing in R2.' }, 404);
  }

  const safeName = sanitizeReleaseFileName(grant.preview_file_name || 'preview.bin');
  return new Response(r2Obj.body as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': r2Obj.httpMetadata?.contentType || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
}
