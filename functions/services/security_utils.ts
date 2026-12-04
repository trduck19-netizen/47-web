/**
 * Shared Edge Security Utilities for Universal Mall
 * - Constant-time secret string comparison (no length/prefix short-circuit on mismatch)
 * - Bounded JSON body reader (enforces Content-Length + streaming byte ceiling)
 * - Rate-limited aggregate auth failure counter (zero secrets/PII stored)
 */

const utf8Encoder = new TextEncoder();

/**
 * Constant-time string comparison for webhook secrets and API keys.
 * Rejects empty/non-string values. Uses fixed-work byte comparison to avoid
 * timing side channels.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length === 0 || b.length === 0) return false;

  const aBuf = utf8Encoder.encode(a);
  const bBuf = utf8Encoder.encode(b);
  const maxLen = Math.max(aBuf.byteLength, bBuf.byteLength);

  let diff = aBuf.byteLength ^ bBuf.byteLength;
  for (let i = 0; i < maxLen; i++) {
    const aByte = i < aBuf.byteLength ? aBuf[i] : 0;
    const bByte = i < bBuf.byteLength ? bBuf[i] : 0;
    diff |= aByte ^ bByte;
  }
  return diff === 0;
}

export type BoundedJsonResult<T = any> =
  | { ok: true; data: T; bytes: number }
  | {
      ok: false;
      status: 400 | 413;
      code: 'PAYLOAD_TOO_LARGE' | 'INVALID_JSON';
      error: string;
    };

/**
 * Read and parse a JSON request body with an enforced maximum byte size.
 * Checks both declared Content-Length header and actual streamed bytes.
 */
export async function readJsonBodyWithLimit<T = any>(
  request: Request,
  maxBytes: number = 65536
): Promise<BoundedJsonResult<T>> {
  const declaredLenHeader = request.headers.get('content-length');
  if (declaredLenHeader !== null && declaredLenHeader.trim() !== '') {
    const declaredLen = Number(declaredLenHeader);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  let totalBytes = 0;
  let rawText = '';

  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 413,
            code: 'PAYLOAD_TOO_LARGE',
            error: `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
          };
        }
        chunks.push(value);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder().decode(merged);
  } else {
    rawText = await request.text();
    totalBytes = utf8Encoder.encode(rawText).byteLength;
    if (totalBytes > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Empty JSON body.',
    };
  }

  try {
    const parsed = JSON.parse(rawText) as T;
    return { ok: true, data: parsed, bytes: totalBytes };
  } catch {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_JSON',
      error: 'Invalid JSON payload.',
    };
  }
}

interface FailureBucket {
  windowStartMs: number;
  count: number;
  lastLogMs: number;
}

const authFailureBuckets = new Map<string, FailureBucket>();

/**
 * In-memory isolate rate-limited aggregate auth failure tracker.
 * Never persists raw keys, headers, or request bodies.
 */
export function recordRateLimitedAuthFailure(
  bucketKey: string,
  options?: { windowMs?: number; minLogIntervalMs?: number; nowMs?: number }
): { count: number; shouldLog: boolean } {
  const nowMs = options?.nowMs ?? Date.now();
  const windowMs = options?.windowMs ?? 60_000;
  const minLogIntervalMs = options?.minLogIntervalMs ?? 30_000;

  let entry = authFailureBuckets.get(bucketKey);
  if (!entry || nowMs - entry.windowStartMs >= windowMs) {
    entry = { windowStartMs: nowMs, count: 0, lastLogMs: 0 };
    authFailureBuckets.set(bucketKey, entry);
  }

  entry.count += 1;
  const shouldLog =
    entry.count === 1 ||
    entry.count === 5 ||
    entry.count % 25 === 0 ||
    nowMs - entry.lastLogMs >= minLogIntervalMs;

  if (shouldLog) {
    entry.lastLogMs = nowMs;
  }

  return { count: entry.count, shouldLog };
}

export function resetAuthFailureBucketsForTest(): void {
  authFailureBuckets.clear();
}
