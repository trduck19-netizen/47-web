/**
 * Encrypted D1 Disaster Recovery Backup Service to Cloudflare R2 (Phase 5 — Wave 5.5)
 *
 * Architecture & Rule 15 invariants:
 * - Uses optional binding `env.BACKUP_R2_BUCKET` (no paid binding forced in wrangler.toml).
 * - Encryption key: `env.BACKUP_ENCRYPTION_KEY || env.MARKETPLACE_CODE_KEY` (Fail-Closed >= 16 chars).
 * - Cursor pagination: 500 rows/D1 query (`rowid > cursor`), packed into 5,000 rows/segment `.ndjson.gz.enc`
 *   using native Web `CompressionStream('gzip')` + Web Crypto `AES-256-GCM` (0 npm dependencies).
 * - Supports `?table=<name>` single-table mode to avoid Workers subrequest/CPU limits.
 * - Uses real `seller_disputes` table (never fake `order_disputes`) and 90-day sliding window on `security_logs`.
 */
import type { R2BucketLike } from '../routes/route_types';
import { verifyAdminAuth } from './mission_service';

export const D1_BACKUP_PAGE_SIZE = 500;
export const D1_BACKUP_CHUNK_ROWS = 5000;
export const SECURITY_LOGS_WINDOW_DAYS = 90;

export const CORE_DR_BACKUP_TABLES = [
  'members',
  'sellers',
  'seller_products',
  'seller_orders',
  'seller_parent_orders',
  'seller_codes',
  'seller_disputes',
  'seller_product_releases',
  'digital_file_grants',
  'user_ai_api_keys',
  'agent_action_approvals',
  'buyer_bounty_requests',
  'buyer_bounty_proposals',
  'seller_mcp_endpoints',
  'seller_saas_invoices',
  'product_trial_grants',
  'security_logs',
] as const;

export type CoreDrBackupTable = (typeof CORE_DR_BACKUP_TABLES)[number];

const MAGIC_HEADER = new Uint8Array([0x44, 0x52, 0x42, 0x31]); // 'DRB1'
const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Cron-Secret',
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

async function sha256HexBytes(data: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return bytesToHex(new Uint8Array(buf));
}

async function deriveAesGcmKey(rawSecret: string): Promise<CryptoKey> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawSecret));
  return await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function collectReadableStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

/**
 * Gzips an NDJSON string with `CompressionStream('gzip')` and encrypts with AES-256-GCM.
 * Binary wire format: [4B 'DRB1'][12B IV][AES-GCM ciphertext + 16B tag].
 */
export async function encryptGzipNdjson(ndjsonText: string, rawSecret: string): Promise<Uint8Array> {
  if (!rawSecret || rawSecret.trim().length < 16) {
    throw new Error('BACKUP_ENCRYPTION_KEY_MISSING');
  }
  const rawBytes = new TextEncoder().encode(ndjsonText);
  const compressedStream = new Blob([rawBytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const gzBytes = await collectReadableStream(compressedStream as unknown as ReadableStream<Uint8Array>);

  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const key = await deriveAesGcmKey(rawSecret.trim());
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, gzBytes as BufferSource);
  const cipherBytes = new Uint8Array(cipherBuf);

  const out = new Uint8Array(MAGIC_HEADER.byteLength + iv.byteLength + cipherBytes.byteLength);
  out.set(MAGIC_HEADER, 0);
  out.set(iv, MAGIC_HEADER.byteLength);
  out.set(cipherBytes, MAGIC_HEADER.byteLength + iv.byteLength);
  return out;
}

/**
 * Decrypts and gunzips a `.ndjson.gz.enc` backup segment created by `encryptGzipNdjson`.
 */
export async function decryptGunzipNdjson(encryptedBytes: Uint8Array, rawSecret: string): Promise<string> {
  if (!rawSecret || rawSecret.trim().length < 16) {
    throw new Error('BACKUP_ENCRYPTION_KEY_MISSING');
  }
  if (encryptedBytes.byteLength < MAGIC_HEADER.byteLength + 12 + 16) {
    throw new Error('INVALID_DR_BACKUP_SEGMENT');
  }
  for (let i = 0; i < MAGIC_HEADER.byteLength; i++) {
    if (encryptedBytes[i] !== MAGIC_HEADER[i]) {
      throw new Error('INVALID_DR_BACKUP_MAGIC');
    }
  }
  const iv = encryptedBytes.slice(MAGIC_HEADER.byteLength, MAGIC_HEADER.byteLength + 12);
  const cipher = encryptedBytes.slice(MAGIC_HEADER.byteLength + 12);
  const key = await deriveAesGcmKey(rawSecret.trim());
  const gzBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher as BufferSource);
  const decompressedStream = new Blob([gzBuf]).stream().pipeThrough(new DecompressionStream('gzip'));
  const plainBytes = await collectReadableStream(decompressedStream as unknown as ReadableStream<Uint8Array>);
  return new TextDecoder().decode(plainBytes);
}

export interface BackupSegmentManifestEntry {
  table: string;
  part: number;
  r2_key: string;
  row_count: number;
  byte_length: number;
  sha256_hex: string;
}

export interface DrBackupManifest {
  version: '1.0';
  date_utc: string;
  created_at: string;
  encryption: 'AES-256-GCM+GZIP-NDJSON';
  page_size: number;
  chunk_rows: number;
  security_logs_window_days: number;
  tables_processed: string[];
  total_rows: number;
  segments: BackupSegmentManifestEntry[];
}

export function resolveBackupEncryptionKey(env: any): string | null {
  const key = String(env?.BACKUP_ENCRYPTION_KEY || env?.MARKETPLACE_CODE_KEY || '').trim();
  return key.length >= 16 ? key : null;
}

async function backupSingleTableToR2(params: {
  db: D1Database;
  bucket: R2BucketLike;
  table: CoreDrBackupTable;
  datePrefix: string;
  encryptionKey: string;
  pageSize?: number;
  chunkRows?: number;
}): Promise<{ rowsBackedUp: number; segments: BackupSegmentManifestEntry[] }> {
  const { db, bucket, table, datePrefix, encryptionKey } = params;
  const pageSize = Math.max(10, Math.min(500, params.pageSize ?? D1_BACKUP_PAGE_SIZE));
  const chunkRows = Math.max(pageSize, Math.min(5000, params.chunkRows ?? D1_BACKUP_CHUNK_ROWS));

  const segments: BackupSegmentManifestEntry[] = [];
  let cursorRowId = 0;
  let bufferLines: string[] = [];
  let partNo = 0;
  let totalRows = 0;

  const flushSegment = async () => {
    if (bufferLines.length === 0) return;
    partNo += 1;
    const ndjson = bufferLines.join('\n') + '\n';
    const rowCount = bufferLines.length;
    bufferLines = [];
    const encrypted = await encryptGzipNdjson(ndjson, encryptionKey);
    const sha256Hex = await sha256HexBytes(encrypted);
    const partPad = String(partNo).padStart(4, '0');
    const r2Key = `dr-backups/${datePrefix}/${table}.part-${partPad}.ndjson.gz.enc`;
    await bucket.put(r2Key, encrypted, {
      httpMetadata: { contentType: 'application/octet-stream' },
      customMetadata: {
        table,
        row_count: String(rowCount),
        sha256_hex: sha256Hex,
      },
    });
    segments.push({
      table,
      part: partNo,
      r2_key: r2Key,
      row_count: rowCount,
      byte_length: encrypted.byteLength,
      sha256_hex: sha256Hex,
    });
  };

  while (true) {
    const querySql =
      table === 'security_logs'
        ? `SELECT rowid AS __dr_rowid, * FROM security_logs WHERE rowid > ? AND datetime(created_at) >= datetime('now', '-${SECURITY_LOGS_WINDOW_DAYS} days') ORDER BY rowid ASC LIMIT ?`
        : `SELECT rowid AS __dr_rowid, * FROM ${table} WHERE rowid > ? ORDER BY rowid ASC LIMIT ?`;
    const res = await db
      .prepare(querySql)
      .bind(cursorRowId, pageSize)
      .all<Record<string, unknown>>()
      .catch(() => ({ results: [] as Record<string, unknown>[] }));
    const rows = res?.results || [];
    if (rows.length === 0) break;

    for (const row of rows) {
      const rid = Number(row.__dr_rowid || 0);
      if (rid > cursorRowId) cursorRowId = rid;
      const cleanRow: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (k === '__dr_rowid') continue;
        cleanRow[k] = v;
      }
      bufferLines.push(JSON.stringify(cleanRow));
      totalRows += 1;
      if (bufferLines.length >= chunkRows) {
        await flushSegment();
      }
    }
    if (rows.length < pageSize) break;
  }

  await flushSegment();
  return { rowsBackedUp: totalRows, segments };
}

/**
 * Executes an encrypted D1 backup to optional R2 binding `env.BACKUP_R2_BUCKET`.
 * Supports backing up a single table (`tableFilter`) or all `CORE_DR_BACKUP_TABLES`.
 */
export async function runEncryptedD1BackupToR2(params: {
  db: D1Database;
  env: any;
  tableFilter?: string | null;
  nowMs?: number;
}): Promise<{ ok: true; manifestKey: string; manifest: DrBackupManifest } | { ok: false; status: number; code: string; error: string }> {
  const bucket = params.env?.BACKUP_R2_BUCKET as R2BucketLike | undefined;
  if (!bucket) {
    return {
      ok: false,
      status: 503,
      code: 'BACKUP_R2_NOT_CONFIGURED',
      error: 'Optional Cloudflare R2 binding BACKUP_R2_BUCKET is not configured.',
    };
  }
  const encKey = resolveBackupEncryptionKey(params.env);
  if (!encKey) {
    return {
      ok: false,
      status: 503,
      code: 'BACKUP_ENCRYPTION_KEY_MISSING',
      error: 'BACKUP_ENCRYPTION_KEY or MARKETPLACE_CODE_KEY (>= 16 chars) is required.',
    };
  }

  let tablesToRun: CoreDrBackupTable[] = [...CORE_DR_BACKUP_TABLES];
  if (params.tableFilter) {
    const requested = String(params.tableFilter).trim();
    if (!(CORE_DR_BACKUP_TABLES as readonly string[]).includes(requested)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_BACKUP_TABLE',
        error: `Unsupported backup table "${requested}".`,
      };
    }
    tablesToRun = [requested as CoreDrBackupTable];
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const datePrefix = nowIso.slice(0, 10);
  const allSegments: BackupSegmentManifestEntry[] = [];
  let totalRows = 0;

  for (const tbl of tablesToRun) {
    const tRes = await backupSingleTableToR2({
      db: params.db,
      bucket,
      table: tbl,
      datePrefix,
      encryptionKey: encKey,
    });
    totalRows += tRes.rowsBackedUp;
    allSegments.push(...tRes.segments);
  }

  const manifest: DrBackupManifest = {
    version: '1.0',
    date_utc: datePrefix,
    created_at: nowIso,
    encryption: 'AES-256-GCM+GZIP-NDJSON',
    page_size: D1_BACKUP_PAGE_SIZE,
    chunk_rows: D1_BACKUP_CHUNK_ROWS,
    security_logs_window_days: SECURITY_LOGS_WINDOW_DAYS,
    tables_processed: tablesToRun,
    total_rows: totalRows,
    segments: allSegments,
  };

  const manifestKey = params.tableFilter
    ? `dr-backups/${datePrefix}/manifest.${params.tableFilter}.json`
    : `dr-backups/${datePrefix}/manifest.json`;
  await bucket.put(manifestKey, JSON.stringify(manifest, null, 2), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });

  return { ok: true, manifestKey, manifest };
}

/**
 * Admin route handler: `POST /api/admin/dr-backup[?table=<name>]` (ISSUE-424 Auth FIRST).
 */
export async function handleAdminDrBackupRoute(request: Request, env: any): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'POST') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);

  const auth = await verifyAdminAuth(request, env, 'SYSTEM_MAINTENANCE_MANAGE');
  if (!auth.authorized) {
    return jsonRes({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }, 401);
  }
  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const url = new URL(request.url);
  const tableFilter = url.searchParams.get('table');
  const out = await runEncryptedD1BackupToR2({ db, env, tableFilter });
  if (!out.ok) {
    return jsonRes({ success: false, code: out.code, error: out.error }, out.status);
  }
  return jsonRes({ success: true, manifest_key: out.manifestKey, manifest: out.manifest });
}
