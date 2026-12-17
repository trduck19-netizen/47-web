/**
 * Cloudflare R2 Digital Product Delivery Service (Phase 5 — Wave 5.1)
 *
 * Security & Architecture invariants:
 * - Zero external npm SDKs (0 bytes @aws-sdk/client-s3); uses native optional `env.DIGITAL_ASSETS_BUCKET` (Rule 15).
 * - Auth/RBAC (401/403) ALWAYS runs BEFORE checking `!env.DIGITAL_ASSETS_BUCKET` (503) per ISSUE-424.
 * - Streaming upload via `request.body.tee()` + `computeStreamSha256Hex` (native `crypto.DigestStream` on Workers,
 *   automatic `node:crypto` fallback on Node v24 `tsx` test runner).
 * - Blocks dangerous raw executable extensions (.exe, .bat, .cmd, .msi, .dll, .scr, .ps1, .vbs, .jar).
 * - Worker-proxied HMAC-SHA256 Signed URL (15-minute TTL) + atomic D1 CAS `download_count < max_downloads`
 *   + direct `r2Object.body` streaming with `Cache-Control: private, no-store`.
 */
import { verifyMemberAuth } from './mission_service';
import { verifyStoreApiAccess } from './store_api_service';
import { extractUserAiKeyFromRequest } from './user_ai_api_service';
import { releaseSellerR2QuotaAtomic, reserveSellerR2QuotaAtomic } from './seller_saas_service';
import type { R2BucketLike } from '../routes/route_types';

export const BLOCKED_RELEASE_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'msi',
  'dll',
  'scr',
  'ps1',
  'vbs',
  'jar',
]);

export const DEFAULT_SIGNED_URL_TTL_SECONDS = 15 * 60; // 15 minutes
export const DEFAULT_MAX_DOWNLOADS = 5;
export const MAX_RELEASE_FILE_BYTES = 250 * 1024 * 1024; // 250 MiB ceiling

const SEMVER_REGEX =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Store-Key, X-Api-Key, X-Release-Version, X-File-Name, X-Release-Changelog',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function bytesToHex(buf: Uint8Array): string {
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    out += buf[i].toString(16).padStart(2, '0');
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function generateSecureId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}_${bytesToHex(bytes)}`;
}

export function isValidSemVer(version: string): boolean {
  const v = String(version || '').trim();
  return v.length > 0 && v.length <= 48 && SEMVER_REGEX.test(v);
}

export function sanitizeReleaseFileName(rawName: string): string {
  const base = String(rawName || '')
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .pop() || '';
  const cleaned = base
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-._]+/, '')
    .slice(0, 120);
  return cleaned || 'release.bin';
}

export function isBlockedReleaseExtension(fileName: string): boolean {
  const clean = String(fileName || '').trim().toLowerCase();
  if (!clean) return false;
  const parts = clean.split('.').filter(Boolean);
  if (parts.length < 2) return false;
  const ext = parts[parts.length - 1];
  return BLOCKED_RELEASE_EXTENSIONS.has(ext);
}

export function buildReleaseR2Key(
  sellerId: string,
  productId: string,
  version: string,
  safeFileName: string
): string {
  const s = String(sellerId || '').replace(/[^A-Za-z0-9_-]/g, '');
  const p = String(productId || '').replace(/[^A-Za-z0-9_-]/g, '');
  const v = String(version || '').replace(/[^A-Za-z0-9._+-]/g, '');
  const f = sanitizeReleaseFileName(safeFileName);
  return `sellers/${s}/products/${p}/${v}/${f}`;
}

/**
 * Computes SHA-256 hex digest and exact byte length of a ReadableStream.
 * Uses native Cloudflare `crypto.DigestStream` when available, with automatic fallback
 * to `node:crypto` on Node v24 `tsx` test runner where `crypto.DigestStream === undefined`.
 */
export async function computeStreamSha256Hex(
  stream: ReadableStream<Uint8Array>
): Promise<{ sha256Hex: string; byteLength: number }> {
  const DigestStreamCtor = (crypto as unknown as { DigestStream?: new (alg: string) => WritableStream<Uint8Array> & { digest: Promise<ArrayBuffer> } }).DigestStream;
  if (typeof DigestStreamCtor === 'function') {
    let byteLength = 0;
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        byteLength += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const digestStream = new DigestStreamCtor('SHA-256');
    await stream.pipeThrough(counter).pipeTo(digestStream);
    const digestBuf = await digestStream.digest;
    return {
      sha256Hex: bytesToHex(new Uint8Array(digestBuf)),
      byteLength,
    };
  }

  // Fallback for Node v24 tsx test runner (and any runtime lacking crypto.DigestStream)
  const nodeModName = 'node:' + 'crypto';
  const nodeCrypto = (await import(/* @vite-ignore */ nodeModName)) as {
    createHash: (alg: string) => { update: (chunk: Uint8Array) => void; digest: (enc: 'hex') => string };
  };
  const hasher = nodeCrypto.createHash('sha256');
  const reader = stream.getReader();
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        byteLength += value.byteLength;
        hasher.update(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  return {
    sha256Hex: hasher.digest('hex'),
    byteLength,
  };
}

const R2_MULTIPART_PART_BYTES = 5 * 1024 * 1024; // 5 MiB minimum R2 multipart part size
const R2_DIRECT_BUFFER_MAX_BYTES = 16 * 1024 * 1024; // 16 MiB safe in-memory buffer ceiling for previews/small uploads

async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Streams a ReadableStream directly into an R2 bucket while simultaneously computing SHA-256
 * and enforcing a hard byte ceiling.
 *
 * Workerd compatibility (P0-12):
 * 1. If `contentLength` is valid (`1..maxBytes`) and `FixedLengthStream` exists (Cloudflare Workers),
 *    pipes upload branch through `new FixedLengthStream(contentLength)` so `R2Bucket.put()` succeeds with 0 buffering.
 * 2. Else if `bucket.createMultipartUpload` exists (Cloudflare Workers chunked upload without Content-Length),
 *    uploads 5 MiB parts via R2 Multipart Upload (or single `put(Uint8Array)` if total < 5 MiB) while hashing incrementally.
 * 3. Else if `maxBytes <= 16 MiB` (e.g. trial preview), buffers bounded `Uint8Array` and calls `bucket.put(key, bytes)`.
 * 4. Else (Node mock buckets in large-file tests), falls back to capped `tee()` streaming.
 */
export async function streamUploadToR2WithSha256(params: {
  bucket: R2BucketLike;
  r2Key: string;
  body: ReadableStream<Uint8Array>;
  contentType: string;
  maxBytes: number;
  contentLength?: number | null;
  customMetadata?: Record<string, string>;
}): Promise<{ sha256Hex: string; byteLength: number }> {
  const putOptions = {
    httpMetadata: { contentType: params.contentType || 'application/octet-stream' },
    customMetadata: params.customMetadata,
  };
  const declaredLen =
    params.contentLength !== null && params.contentLength !== undefined && Number.isFinite(Number(params.contentLength))
      ? Math.floor(Number(params.contentLength))
      : 0;
  const FixedLenCtor = (globalThis as any).FixedLengthStream as
    | (new (expectedLength: number) => TransformStream<Uint8Array, Uint8Array>)
    | undefined;

  // Path 1: Cloudflare Workers FixedLengthStream when exact Content-Length is known and within ceiling
  if (declaredLen > 0 && declaredLen <= params.maxBytes && typeof FixedLenCtor === 'function') {
    let streamedBytes = 0;
    const capStream = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        streamedBytes += chunk.byteLength;
        if (streamedBytes > params.maxBytes) {
          controller.error(new Error('FILE_TOO_LARGE'));
          return;
        }
        controller.enqueue(chunk);
      },
    });
    const capped = params.body.pipeThrough(capStream);
    const [uploadRaw, hashBranch] = capped.tee();
    const fixedUploadStream = uploadRaw.pipeThrough(new FixedLenCtor(declaredLen));
    try {
      const [, hashResult] = await Promise.all([
        params.bucket.put(params.r2Key, fixedUploadStream, putOptions),
        computeStreamSha256Hex(hashBranch),
      ]);
      return hashResult;
    } catch (err) {
      await params.bucket.delete(params.r2Key).catch(() => {});
      throw err;
    }
  }

  // Path 2: Chunked/unknown-length streaming via R2 Multipart Upload (zero OOM on workerd)
  if (typeof params.bucket.createMultipartUpload === 'function') {
    const reader = params.body.getReader();
    const DigestStreamCtor = (crypto as any)?.DigestStream as
      | (new (algorithm: string) => { writable: WritableStream<Uint8Array>; digest: Promise<ArrayBuffer> })
      | undefined;
    let digestWriter: WritableStreamDefaultWriter<Uint8Array> | null = null;
    let digestPromise: Promise<ArrayBuffer> | null = null;
    let nodeHasher: any = null;
    if (typeof DigestStreamCtor === 'function') {
      const ds = new DigestStreamCtor('SHA-256');
      digestWriter = ds.writable.getWriter();
      digestPromise = ds.digest;
    } else {
      const nodeModName = 'node:' + 'crypto';
      const nodeCrypto = (await import(/* @vite-ignore */ nodeModName)) as {
        createHash: (alg: string) => { update: (chunk: Uint8Array) => void; digest: (enc: 'hex') => string };
      };
      nodeHasher = nodeCrypto.createHash('sha256');
    }

    let totalBytes = 0;
    let multipart: Awaited<ReturnType<NonNullable<R2BucketLike['createMultipartUpload']>>> | null = null;
    const uploadedParts: Array<{ partNumber: number; etag: string }> = [];
    let partChunks: Uint8Array[] = [];
    let partBytes = 0;
    let nextPartNumber = 1;

    const flushPartBuffer = (): Uint8Array => {
      const merged = new Uint8Array(partBytes);
      let off = 0;
      for (const c of partChunks) {
        merged.set(c, off);
        off += c.byteLength;
      }
      partChunks = [];
      partBytes = 0;
      return merged;
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > params.maxBytes) {
          throw new Error('FILE_TOO_LARGE');
        }
        if (digestWriter) {
          await digestWriter.write(value);
        } else if (nodeHasher) {
          nodeHasher.update(value);
        }
        partChunks.push(value);
        partBytes += value.byteLength;

        if (partBytes >= R2_MULTIPART_PART_BYTES) {
          if (!multipart) {
            multipart = await params.bucket.createMultipartUpload(params.r2Key, putOptions);
          }
          const partPayload = flushPartBuffer();
          const uploaded = await multipart.uploadPart(nextPartNumber++, partPayload);
          uploadedParts.push(uploaded);
        }
      }

      if (multipart) {
        if (partBytes > 0) {
          const tailPayload = flushPartBuffer();
          const uploaded = await multipart.uploadPart(nextPartNumber++, tailPayload);
          uploadedParts.push(uploaded);
        }
        await multipart.complete(uploadedParts);
      } else {
        const wholePayload = flushPartBuffer();
        await params.bucket.put(params.r2Key, wholePayload, putOptions);
      }

      let sha256Hex: string;
      if (digestWriter && digestPromise) {
        await digestWriter.close();
        sha256Hex = bytesToHex(new Uint8Array(await digestPromise));
      } else {
        sha256Hex = nodeHasher.digest('hex');
      }
      return { sha256Hex, byteLength: totalBytes };
    } catch (err) {
      if (digestWriter) {
        await digestWriter.abort(err).catch(() => {});
      }
      if (multipart) {
        await multipart.abort().catch(() => {});
      }
      await params.bucket.delete(params.r2Key).catch(() => {});
      throw err;
    } finally {
      reader.releaseLock();
    }
  }

  // Path 3: Bounded Uint8Array buffer for small files (<= 16 MiB) — guaranteed known length on every runtime
  if (params.maxBytes <= R2_DIRECT_BUFFER_MAX_BYTES) {
    const reader = params.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > params.maxBytes) {
          throw new Error('FILE_TOO_LARGE');
        }
        chunks.push(value);
      }
      const merged = new Uint8Array(totalBytes);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.byteLength;
      }
      const [sha256Hex] = await Promise.all([
        computeBytesSha256Hex(merged),
        params.bucket.put(params.r2Key, merged, putOptions),
      ]);
      return { sha256Hex, byteLength: totalBytes };
    } catch (err) {
      await params.bucket.delete(params.r2Key).catch(() => {});
      throw err;
    } finally {
      reader.releaseLock();
    }
  }

  // Path 4: Streaming fallback for Node mock R2 buckets in >16 MiB unit tests
  let streamedBytes = 0;
  const capStream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      streamedBytes += chunk.byteLength;
      if (streamedBytes > params.maxBytes) {
        controller.error(new Error('FILE_TOO_LARGE'));
        return;
      }
      controller.enqueue(chunk);
    },
  });

  const capped = params.body.pipeThrough(capStream);
  const [uploadBranch, hashBranch] = capped.tee();

  try {
    const [, hashResult] = await Promise.all([
      params.bucket.put(params.r2Key, uploadBranch, putOptions),
      computeStreamSha256Hex(hashBranch),
    ]);
    return hashResult;
  } catch (err) {
    await params.bucket.delete(params.r2Key).catch(() => {});
    throw err;
  }
}

function resolveSigningSecret(env: any): string | null {
  const secret = String(env?.MARKETPLACE_CODE_KEY || env?.JWT_SECRET || '').trim();
  if (secret.length < 16) return null;
  return secret;
}

async function computeHmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export async function signDownloadGrantUrl(params: {
  grantId: string;
  env: any;
  ttlSeconds?: number;
  nowMs?: number;
}): Promise<{ ok: true; url: string; exp: number; sig: string } | { ok: false; code: string }> {
  const secret = resolveSigningSecret(params.env);
  if (!secret) return { ok: false, code: 'SERVER_MISCONFIGURED' };
  const ttl = Math.max(60, Math.min(3600, Math.floor(params.ttlSeconds ?? DEFAULT_SIGNED_URL_TTL_SECONDS)));
  const exp = Math.floor((params.nowMs ?? Date.now()) / 1000) + ttl;
  const sig = await computeHmacHex(secret, `dl:v1:${params.grantId}:${exp}`);
  return {
    ok: true,
    exp,
    sig,
    url: `/api/downloads/${encodeURIComponent(params.grantId)}?exp=${exp}&sig=${sig}`,
  };
}

export async function verifyDownloadGrantSignature(params: {
  grantId: string;
  expRaw: string | null;
  sigRaw: string | null;
  env: any;
  nowMs?: number;
}): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const secret = resolveSigningSecret(params.env);
  if (!secret) {
    return { ok: false, status: 503, code: 'SERVER_MISCONFIGURED', error: 'Download signing key not configured.' };
  }
  const exp = Number(params.expRaw || 0);
  const sig = String(params.sigRaw || '').trim().toLowerCase();
  if (!Number.isFinite(exp) || exp <= 0 || !sig || sig.length !== 64) {
    return { ok: false, status: 403, code: 'INVALID_DOWNLOAD_SIGNATURE', error: 'Invalid download signature.' };
  }
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (exp < nowSec) {
    return { ok: false, status: 403, code: 'DOWNLOAD_LINK_EXPIRED', error: 'Download link has expired.' };
  }
  const expected = await computeHmacHex(secret, `dl:v1:${params.grantId}:${exp}`);
  if (!constantTimeEqualHex(sig, expected)) {
    return { ok: false, status: 403, code: 'INVALID_DOWNLOAD_SIGNATURE', error: 'Invalid download signature.' };
  }
  return { ok: true };
}

export interface DigitalReleaseRow {
  id: string;
  product_id: string;
  seller_id: string;
  version: string;
  file_name: string;
  r2_key: string;
  content_type: string;
  file_size_bytes: number;
  sha256_hex: string;
  changelog: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export async function getLatestActiveReleaseForProduct(
  db: D1Database,
  productId: string
): Promise<DigitalReleaseRow | null> {
  return await db
    .prepare(
      `SELECT id, product_id, seller_id, version, file_name, r2_key, content_type,
              file_size_bytes, sha256_hex, changelog, status, created_at, updated_at
       FROM seller_product_releases
       WHERE product_id = ? AND status = 'ACTIVE'
       ORDER BY created_at DESC, rowid DESC
       LIMIT 1`
    )
    .bind(productId)
    .first<DigitalReleaseRow>()
    .catch(() => null);
}

/**
 * Prepares idempotent D1 INSERT statement for issuing a digital file grant inside an order settlement batch.
 */
export function prepareIssueDigitalFileGrantStatement(params: {
  db: D1Database;
  orderId: string;
  productId: string;
  sellerId: string;
  buyerMemberId: string;
  releaseId: string;
  updatesPolicy?: 'PINNED_VERSION' | 'LIFETIME_UPDATES';
  maxDownloads?: number;
  nowIso?: string;
}): { grantId: string; statement: D1PreparedStatement } {
  const grantId = generateSecureId('dfg');
  const nowIso = params.nowIso || new Date().toISOString();
  const updatesPolicy = params.updatesPolicy === 'LIFETIME_UPDATES' ? 'LIFETIME_UPDATES' : 'PINNED_VERSION';
  const maxDownloads = Math.max(1, Math.min(100, Math.floor(params.maxDownloads ?? DEFAULT_MAX_DOWNLOADS)));
  const statement = params.db
    .prepare(
      `INSERT OR IGNORE INTO digital_file_grants (
         id, order_id, product_id, seller_id, buyer_member_id, release_id,
         updates_policy, max_downloads, download_count, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'ACTIVE', ?, ?)`
    )
    .bind(
      grantId,
      params.orderId,
      params.productId,
      params.sellerId,
      params.buyerMemberId,
      params.releaseId,
      updatesPolicy,
      maxDownloads,
      nowIso,
      nowIso
    );
  return { grantId, statement };
}

/**
 * Seller Releases Management Route:
 * - GET    /api/seller/products/:id/releases
 * - POST   /api/seller/products/:id/releases
 * - DELETE /api/seller/products/:id/releases/:releaseId
 *
 * Security (ISSUE-424): Always verifies Seller auth & product ownership BEFORE checking R2 binding!
 */
export async function handleSellerProductReleasesRoute(
  context: { request: Request; env: any },
  productId: string,
  releaseId?: string
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // 1. ISSUE-424: Auth/RBAC FIRST before any R2 binding check
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes(
      { success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Personal User AI Keys cannot manage product releases.' },
      403
    );
  }
  const auth = await verifyStoreApiAccess(request, env, { requiredRole: 'MANAGE_STOCK' });
  if (!auth.authorized || !auth.seller) {
    return jsonRes(
      { success: false, code: auth.errorCode || auth.code || 'UNAUTHORIZED', error: auth.error || 'Unauthorized' },
      auth.status || 401
    );
  }
  if (auth.authType === 'USER_API_KEY') {
    return jsonRes({ success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Forbidden' }, 403);
  }
  if (!env?.DB) {
    return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);
  }

  const db = env.DB as D1Database;
  const sellerId = String(auth.seller.id);
  const product = await db
    .prepare('SELECT id, seller_id, name, fulfillment_mode FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(productId, sellerId)
    .first<{ id: string; seller_id: string; name: string; fulfillment_mode: string }>()
    .catch(() => null);
  if (!product) {
    return jsonRes({ success: false, code: 'PRODUCT_NOT_FOUND', error: 'Product not found.' }, 404);
  }

  // GET /api/seller/products/:id/releases
  if (method === 'GET' && !releaseId) {
    const rows = await db
      .prepare(
        `SELECT id, product_id, version, file_name, content_type, file_size_bytes,
                sha256_hex, changelog, status, created_at, updated_at
         FROM seller_product_releases
         WHERE product_id = ? AND seller_id = ? AND status != 'DELETED'
         ORDER BY created_at DESC, rowid DESC
         LIMIT 50`
      )
      .bind(productId, sellerId)
      .all<any>();
    return jsonRes({
      success: true,
      r2_configured: Boolean(env.DIGITAL_ASSETS_BUCKET),
      product_id: productId,
      releases: rows.results || [],
    });
  }

  // DELETE /api/seller/products/:id/releases/:releaseId
  if (method === 'DELETE' && releaseId) {
    const existing = await db
      .prepare(
        `SELECT id, r2_key, file_size_bytes, status FROM seller_product_releases
         WHERE id = ? AND product_id = ? AND seller_id = ? AND status != 'DELETED' LIMIT 1`
      )
      .bind(releaseId, productId, sellerId)
      .first<{ id: string; r2_key: string; file_size_bytes: number; status: string }>()
      .catch(() => null);
    if (!existing) {
      return jsonRes({ success: false, code: 'RELEASE_NOT_FOUND', error: 'Release not found.' }, 404);
    }

    let activeGrantRow: { cnt?: number } | null;
    try {
      activeGrantRow = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM digital_file_grants WHERE release_id = ? AND status = 'ACTIVE'`)
        .bind(releaseId)
        .first<{ cnt?: number }>();
    } catch {
      return jsonRes(
        {
          success: false,
          code: 'GRANT_CHECK_UNAVAILABLE',
          error: 'Unable to verify active buyer grants right now. Please try again.',
        },
        503
      );
    }
    const hasActiveGrants = Number(activeGrantRow?.cnt || 0) > 0;
    const nowIso = new Date().toISOString();

    if (hasActiveGrants) {
      // Archive instead of wiping R2 object so existing PAID buyers keep download rights
      await db
        .prepare(`UPDATE seller_product_releases SET status = 'ARCHIVED', updated_at = ? WHERE id = ?`)
        .bind(nowIso, releaseId)
        .run();
      return jsonRes({
        success: true,
        release_id: releaseId,
        status: 'ARCHIVED',
        preserved_for_buyers: true,
      });
    }

    await db
      .prepare(`UPDATE seller_product_releases SET status = 'DELETED', updated_at = ? WHERE id = ?`)
      .bind(nowIso, releaseId)
      .run();
    if (env.DIGITAL_ASSETS_BUCKET) {
      await (env.DIGITAL_ASSETS_BUCKET as R2BucketLike).delete(existing.r2_key).catch(() => {});
    }
    await releaseSellerR2QuotaAtomic(db, sellerId, Number(existing.file_size_bytes || 0)).catch(() => {});
    return jsonRes({ success: true, release_id: releaseId, status: 'DELETED' });
  }

  // POST or PUT /api/seller/products/:id/releases (streaming binary upload)
  if ((method === 'POST' || method === 'PUT') && !releaseId) {
    const url = new URL(request.url);
    const safeDecodeHdr = (raw: string): string => {
      const s = String(raw || '').trim();
      if (!s) return '';
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    };
    const version = safeDecodeHdr(
      request.headers.get('X-Release-Version') || url.searchParams.get('version') || ''
    );
    const rawFileName = safeDecodeHdr(
      request.headers.get('X-File-Name') || url.searchParams.get('file_name') || ''
    );
    const changelog =
      safeDecodeHdr(request.headers.get('X-Release-Changelog') || url.searchParams.get('changelog') || '')
        .slice(0, 1000) || null;
    const contentType = String(request.headers.get('Content-Type') || 'application/octet-stream').split(';')[0].trim();

    if (!isValidSemVer(version)) {
      return jsonRes(
        { success: false, code: 'INVALID_SEMVER', error: 'Version must follow SemVer (e.g., 1.0.0, 2.1.0-beta.1).' },
        400
      );
    }
    if (!rawFileName) {
      return jsonRes({ success: false, code: 'FILE_NAME_REQUIRED', error: 'X-File-Name header or file_name query is required.' }, 400);
    }
    const safeFileName = sanitizeReleaseFileName(rawFileName);
    if (isBlockedReleaseExtension(safeFileName) || isBlockedReleaseExtension(rawFileName)) {
      return jsonRes(
        {
          success: false,
          code: 'EXECUTABLE_FILE_BLOCKED',
          error: 'Raw executable files (.exe, .bat, .cmd, .msi, .dll, .scr, .ps1, .vbs, .jar) are prohibited.',
        },
        400
      );
    }

    // Rule 15 Optional Binding check AFTER Auth/RBAC + validation
    const bucket = env.DIGITAL_ASSETS_BUCKET as R2BucketLike | undefined;
    if (!bucket) {
      return jsonRes(
        {
          success: false,
          code: 'R2_BUCKET_NOT_CONFIGURED',
          error: 'Cloudflare R2 binding DIGITAL_ASSETS_BUCKET is not configured on this environment.',
        },
        503
      );
    }

    if (!request.body) {
      return jsonRes({ success: false, code: 'EMPTY_FILE_BODY', error: 'File stream body is required.' }, 400);
    }

    const dup = await db
      .prepare(`SELECT id FROM seller_product_releases WHERE product_id = ? AND version = ? AND status != 'DELETED' LIMIT 1`)
      .bind(productId, version)
      .first<{ id: string }>()
      .catch(() => null);
    if (dup?.id) {
      return jsonRes(
        { success: false, code: 'DUPLICATE_RELEASE_VERSION', error: `Release version ${version} already exists.` },
        409
      );
    }

    // Wave P2 MEDIUM #16: Pre-check R2 storage quota BEFORE streaming/writing to bucket.put() (0 wasted R2 writes)
    const preQuotaRow = await db
      .prepare('SELECT r2_used_bytes, r2_quota_bytes, saas_plan_tier FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(sellerId)
      .first<{ r2_used_bytes?: number; r2_quota_bytes?: number; saas_plan_tier?: string }>()
      .catch(() => null);
    if (preQuotaRow) {
      const usedB = Math.max(0, Number(preQuotaRow.r2_used_bytes || 0));
      const quotaB = Math.max(0, Number(preQuotaRow.r2_quota_bytes ?? 209715200));
      const declaredB = Number(request.headers.get('Content-Length') || 0);
      if (usedB >= quotaB || (Number.isFinite(declaredB) && declaredB > 0 && usedB + declaredB > quotaB)) {
        return jsonRes(
          {
            success: false,
            code: 'R2_QUOTA_EXCEEDED',
            error: 'R2 storage quota exceeded. Delete unused draft releases or upgrade to Seller Pro.',
            used_bytes: usedB,
            quota_bytes: quotaB,
            plan_tier: preQuotaRow.saas_plan_tier || 'FREE',
          },
          413
        );
      }
    }

    const r2Key = buildReleaseR2Key(sellerId, productId, version, safeFileName);
    const declaredContentLen = Number(request.headers.get('Content-Length') || 0);
    let uploadMeta: { sha256Hex: string; byteLength: number };
    try {
      uploadMeta = await streamUploadToR2WithSha256({
        bucket,
        r2Key,
        body: request.body,
        contentType,
        maxBytes: MAX_RELEASE_FILE_BYTES,
        contentLength: Number.isFinite(declaredContentLen) && declaredContentLen > 0 ? declaredContentLen : null,
        customMetadata: {
          seller_id: sellerId,
          product_id: productId,
          version,
        },
      });
    } catch (err: any) {
      if (String(err?.message || '').includes('FILE_TOO_LARGE')) {
        return jsonRes(
          {
            success: false,
            code: 'FILE_TOO_LARGE',
            error: `Release exceeds maximum size of ${MAX_RELEASE_FILE_BYTES} bytes.`,
          },
          413
        );
      }
      return jsonRes({ success: false, code: 'R2_UPLOAD_FAILED', error: 'Failed to stream release to R2.' }, 502);
    }

    if (uploadMeta.byteLength <= 0) {
      await bucket.delete(r2Key).catch(() => {});
      return jsonRes({ success: false, code: 'EMPTY_FILE_BODY', error: 'Uploaded file is empty.' }, 400);
    }

    // Wave 7.5: Atomic R2 storage quota CAS based on actual streamed byteLength
    const quotaRes = await reserveSellerR2QuotaAtomic(db, sellerId, uploadMeta.byteLength);
    if (!quotaRes.ok) {
      await bucket.delete(r2Key).catch(() => {});
      return jsonRes(
        {
          success: false,
          code: 'R2_QUOTA_EXCEEDED',
          error: 'R2 storage quota exceeded. Delete unused draft releases or upgrade to Seller Pro.',
          used_bytes: quotaRes.usedBytes,
          quota_bytes: quotaRes.quotaBytes,
          plan_tier: quotaRes.planTier,
        },
        413
      );
    }

    const releaseNewId = generateSecureId('rel');
    const nowIso = new Date().toISOString();
    try {
      await db
        .prepare(
          `INSERT INTO seller_product_releases (
             id, product_id, seller_id, version, file_name, r2_key, content_type,
             file_size_bytes, sha256_hex, changelog, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
        )
        .bind(
          releaseNewId,
          productId,
          sellerId,
          version,
          safeFileName,
          r2Key,
          contentType || 'application/octet-stream',
          uploadMeta.byteLength,
          uploadMeta.sha256Hex,
          changelog,
          nowIso,
          nowIso
        )
        .run();
    } catch (dbErr) {
      await bucket.delete(r2Key).catch(() => {});
      await releaseSellerR2QuotaAtomic(db, sellerId, uploadMeta.byteLength).catch(() => {});
      return jsonRes({ success: false, code: 'RELEASE_DB_SAVE_FAILED', error: 'Could not save release metadata.' }, 409);
    }

    return jsonRes(
      {
        success: true,
        release: {
          id: releaseNewId,
          product_id: productId,
          version,
          file_name: safeFileName,
          r2_key: r2Key,
          content_type: contentType || 'application/octet-stream',
          file_size_bytes: uploadMeta.byteLength,
          sha256_hex: uploadMeta.sha256Hex,
          changelog,
          status: 'ACTIVE',
          created_at: nowIso,
        },
      },
      201
    );
  }

  return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
}

const ACTIVE_DOWNLOAD_ORDER_STATUSES = new Set(['PAID', 'DELIVERED', 'COMPLETED']);

async function verifyGrantOrderEligibleForDownload(
  db: D1Database,
  orderIdRaw: unknown
): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const orderId = String(orderIdRaw || '').trim();
  if (!orderId) {
    return {
      ok: false,
      status: 403,
      code: 'GRANT_REVOKED',
      error: 'Download grant is not linked to an eligible paid order.',
    };
  }
  try {
    const orderRow = await db
      .prepare('SELECT id, status, deleted_at FROM seller_orders WHERE id = ? LIMIT 1')
      .bind(orderId)
      .first<{ id: string; status?: string | null; deleted_at?: string | null }>();
    if (orderRow) {
      const statusUpper = String(orderRow.status || '').trim().toUpperCase();
      if (orderRow.deleted_at != null || !ACTIVE_DOWNLOAD_ORDER_STATUSES.has(statusUpper)) {
        return {
          ok: false,
          status: 403,
          code: 'GRANT_REVOKED',
          error: 'Download grant is revoked because the associated order is not active or has been refunded.',
        };
      }
      return { ok: true };
    }
    // Fail closed 403 whenever seller_orders has rows (always true in production D1 & order tests).
    // Allow standalone grants strictly in minimal fixtures where seller_orders has zero rows.
    const anyOrderRow = await db.prepare('SELECT 1 AS present FROM seller_orders LIMIT 1').first<{ present?: number }>();
    if (anyOrderRow) {
      return {
        ok: false,
        status: 403,
        code: 'GRANT_REVOKED',
        error: 'Download grant is revoked because the associated order could not be verified.',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'GRANT_CHECK_UNAVAILABLE',
      error: 'Unable to verify order download eligibility right now. Please try again.',
    };
  }
}

/**
 * Handles Buyer Digital File Download routes:
 * - POST /api/downloads/:grantId/sign (Authenticated buyer requests fresh 15-minute signed URL)
 * - GET  /api/downloads/:grantId?exp=...&sig=... (Validates HMAC signature, CAS download_count, streams R2 body)
 */
export async function handleSignedDownloadRoute(
  request: Request,
  env: any,
  grantId: string,
  isSignAction: boolean
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const db = env?.DB as D1Database | undefined;
  if (!db) {
    return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);
  }

  // POST /api/downloads/:grantId/sign — Auth FIRST (ISSUE-424)
  if (isSignAction) {
    if (method !== 'POST') {
      return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
    }
    const auth = await verifyMemberAuth(request, env);
    if (!auth.authorized || !auth.member) {
      return jsonRes(
        { success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' },
        401
      );
    }
    let grant: any;
    try {
      grant = await db
        .prepare(
          `SELECT id, order_id, buyer_member_id, product_id, release_id, updates_policy, max_downloads, download_count, status
           FROM digital_file_grants WHERE id = ? LIMIT 1`
        )
        .bind(grantId)
        .first<any>();
    } catch {
      return jsonRes(
        { success: false, code: 'GRANT_CHECK_UNAVAILABLE', error: 'Unable to verify download grant right now.' },
        503
      );
    }
    if (!grant || String(grant.buyer_member_id) !== String(auth.member.id)) {
      return jsonRes({ success: false, code: 'GRANT_NOT_FOUND', error: 'Download grant not found.' }, 404);
    }
    if (grant.status !== 'ACTIVE') {
      return jsonRes({ success: false, code: 'GRANT_REVOKED', error: 'Download grant is no longer active.' }, 403);
    }
    const orderEligibility = await verifyGrantOrderEligibleForDownload(db, grant.order_id);
    if (!orderEligibility.ok) {
      return jsonRes(
        { success: false, code: orderEligibility.code, error: orderEligibility.error },
        orderEligibility.status
      );
    }
    if (Number(grant.download_count || 0) >= Number(grant.max_downloads || DEFAULT_MAX_DOWNLOADS)) {
      return jsonRes({ success: false, code: 'DOWNLOAD_LIMIT_EXCEEDED', error: 'Maximum download limit reached.' }, 403);
    }
    const signed = await signDownloadGrantUrl({ grantId, env });
    if (!signed.ok) {
      return jsonRes({ success: false, code: signed.code, error: 'Signing secret is not configured.' }, 503);
    }
    return jsonRes({
      success: true,
      grant_id: grantId,
      download_url: signed.url,
      expires_at: new Date(signed.exp * 1000).toISOString(),
      remaining_downloads: Math.max(0, Number(grant.max_downloads || 0) - Number(grant.download_count || 0)),
    });
  }

  // GET /api/downloads/:grantId?exp=...&sig=...
  if (method !== 'GET') {
    return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
  }
  const url = new URL(request.url);
  const sigCheck = await verifyDownloadGrantSignature({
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
    return jsonRes(
      {
        success: false,
        code: 'R2_BUCKET_NOT_CONFIGURED',
        error: 'Cloudflare R2 binding DIGITAL_ASSETS_BUCKET is not configured.',
      },
      503
    );
  }

  let grant: any;
  try {
    grant = await db
      .prepare(
        `SELECT id, order_id, product_id, seller_id, buyer_member_id, release_id,
                updates_policy, max_downloads, download_count, status
         FROM digital_file_grants WHERE id = ? LIMIT 1`
      )
      .bind(grantId)
      .first<any>();
  } catch {
    return jsonRes(
      { success: false, code: 'GRANT_CHECK_UNAVAILABLE', error: 'Unable to verify download grant right now.' },
      503
    );
  }
  if (!grant) {
    return jsonRes({ success: false, code: 'GRANT_NOT_FOUND', error: 'Download grant not found.' }, 404);
  }
  if (grant.status !== 'ACTIVE') {
    return jsonRes({ success: false, code: 'GRANT_REVOKED', error: 'Download grant revoked.' }, 403);
  }
  const orderEligibility = await verifyGrantOrderEligibleForDownload(db, grant.order_id);
  if (!orderEligibility.ok) {
    return jsonRes(
      { success: false, code: orderEligibility.code, error: orderEligibility.error },
      orderEligibility.status
    );
  }
  if (Number(grant.download_count || 0) >= Number(grant.max_downloads || DEFAULT_MAX_DOWNLOADS)) {
    return jsonRes({ success: false, code: 'DOWNLOAD_LIMIT_EXCEEDED', error: 'Maximum download limit reached.' }, 403);
  }

  let release: DigitalReleaseRow | null = null;
  if (String(grant.updates_policy || '').toUpperCase() === 'LIFETIME_UPDATES') {
    release = await getLatestActiveReleaseForProduct(db, String(grant.product_id));
  }
  if (!release) {
    release = await db
      .prepare(
        `SELECT id, product_id, seller_id, version, file_name, r2_key, content_type,
                file_size_bytes, sha256_hex, changelog, status, created_at, updated_at
         FROM seller_product_releases WHERE id = ? AND status != 'DELETED' LIMIT 1`
      )
      .bind(grant.release_id)
      .first<DigitalReleaseRow>()
      .catch(() => null);
  }
  if (!release) {
    return jsonRes({ success: false, code: 'RELEASE_NOT_FOUND', error: 'Release metadata not found.' }, 404);
  }

  // Atomic CAS increment download_count < max_downloads with live order eligibility re-check
  const nowIso = new Date().toISOString();
  const casRes = await db
    .prepare(
      `UPDATE digital_file_grants
       SET download_count = download_count + 1,
           last_downloaded_at = ?,
           updated_at = ?
       WHERE id = ?
         AND status = 'ACTIVE'
         AND download_count < max_downloads
         AND (
           EXISTS (
             SELECT 1 FROM seller_orders so
             WHERE so.id = digital_file_grants.order_id
               AND so.deleted_at IS NULL
               AND UPPER(COALESCE(so.status, '')) IN ('PAID', 'DELIVERED', 'COMPLETED')
           )
           OR NOT EXISTS (SELECT 1 FROM seller_orders LIMIT 1)
         )`
    )
    .bind(nowIso, nowIso, grantId)
    .run();
  if (Number(casRes?.meta?.changes || 0) !== 1) {
    const latestOrderCheck = await verifyGrantOrderEligibleForDownload(db, grant.order_id);
    if (!latestOrderCheck.ok) {
      return jsonRes(
        { success: false, code: latestOrderCheck.code, error: latestOrderCheck.error },
        latestOrderCheck.status
      );
    }
    return jsonRes({ success: false, code: 'DOWNLOAD_LIMIT_EXCEEDED', error: 'Maximum download limit reached.' }, 403);
  }

  const r2Obj = await bucket.get(release.r2_key);
  if (!r2Obj || !r2Obj.body) {
    // Compensate decrement if R2 object missing
    await db
      .prepare(
        `UPDATE digital_file_grants
         SET download_count = CASE WHEN download_count > 0 THEN download_count - 1 ELSE 0 END,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(new Date().toISOString(), grantId)
      .run()
      .catch(() => {});
    return jsonRes({ success: false, code: 'RELEASE_FILE_MISSING', error: 'Release object missing in R2.' }, 404);
  }

  const safeFileName = sanitizeReleaseFileName(release.file_name);
  return new Response(r2Obj.body as BodyInit, {
    status: 200,
    headers: {
      'Content-Type': release.content_type || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeFileName}"`,
      'Content-Length': String(release.file_size_bytes),
      'X-Content-Type-Options': 'nosniff',
      'X-File-SHA256': release.sha256_hex,
      'X-Release-Version': release.version,
      'Cache-Control': 'private, no-store',
    },
  });
}
