/**
 * Seller Outbound Event Webhooks Service (PLAN-06 — Migration 0113)
 *
 * Security & Reliability Invariants:
 * - Zero external packages; native Web Crypto HMAC-SHA256 + AES-256-GCM (fail-closed `MARKETPLACE_CODE_KEY >= 16`).
 * - Strict URL Guard: `https:` protocol, port `443` ONLY, `isSafeExternalUrl` + `resolveAndValidateHostDns` (`ssrf_service.ts`),
 *   blocks platform domains (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, request host), and `redirect: 'manual'`.
 * - Non-blocking dispatch via `ctx.waitUntil(...)` with `AbortSignal.timeout(4000)`.
 * - Headers: `X-Mall-Event`, `X-Mall-Event-Id`, `X-Mall-Timestamp`, `X-Mall-Signature: sha256=<HMAC>`.
 * - Circuit Breaker: opens for 15 minutes after `>= 5` consecutive failures; auto-resets on HTTP `2xx` delivery.
 * - Log rotation: retains at most 20 most recent rows per seller in `seller_event_webhook_logs`.
 */
import { decryptCode, encryptCode } from './marketplace_service';
import { isSafeExternalUrl, resolveAndValidateHostDns } from './ssrf_service';
import type { WaitUntilContextLike } from './cache_service';

export const SELLER_EVENT_WEBHOOK_TYPES = [
  'order.paid',
  'order.disputed',
  'stock.low',
  'message.received',
] as const;

export type SellerEventWebhookType = (typeof SELLER_EVENT_WEBHOOK_TYPES)[number];
export type SellerEventDispatchType = SellerEventWebhookType | 'webhook.test';

export const SELLER_WEBHOOK_TIMEOUT_MS = 4000;
export const SELLER_WEBHOOK_CIRCUIT_THRESHOLD = 5;
export const SELLER_WEBHOOK_CIRCUIT_OPEN_MS = 15 * 60 * 1000; // 15 minutes
export const SELLER_WEBHOOK_MAX_LOGS_PER_SHOP = 20;
export const SELLER_WEBHOOK_LOW_STOCK_THRESHOLD = 3;

const BLOCKED_PLATFORM_DOMAINS = [
  'universal-mall-shop.pages.dev',
  'admin-universal-mall.pages.dev',
];

export interface SellerEventWebhookRow {
  id: string;
  seller_id: string;
  target_url: string;
  events_json: string;
  signing_secret_enc: string;
  signing_secret_prefix: string;
  is_active: number;
  consecutive_failures: number;
  circuit_open_until: string | null;
  last_status_code: number | null;
  last_error: string | null;
  last_delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SellerEventWebhookLogRow {
  id: string;
  seller_id: string;
  event_type: string;
  event_id: string;
  http_status: number | null;
  duration_ms: number | null;
  outcome: string;
  error_summary: string | null;
  created_at: string;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function generateSecureId(prefix: string, byteLen = 10): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return `${prefix}_${bytesToHex(bytes)}`;
}

export function generateWebhookSigningSecret(): { rawSecret: string; prefix: string } {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  const hex = bytesToHex(bytes);
  const rawSecret = `whsec_${hex}`;
  const prefix = `whsec_${hex.slice(0, 6)}••••${hex.slice(-4)}`;
  return { rawSecret, prefix };
}

export function normalizeSellerWebhookEvents(raw: unknown): SellerEventWebhookType[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(SELLER_EVENT_WEBHOOK_TYPES);
  const out: SellerEventWebhookType[] = [];
  for (const item of raw) {
    const clean = String(item || '').trim().toLowerCase();
    if (allowed.has(clean) && !out.includes(clean as SellerEventWebhookType)) {
      out.push(clean as SellerEventWebhookType);
    }
  }
  return out;
}

export function parseStoredEventsJson(raw: string | null | undefined): SellerEventWebhookType[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return normalizeSellerWebhookEvents(parsed);
  } catch {
    return [];
  }
}

export function isBlockedPlatformHostname(hostname: string, requestHost?: string | null): boolean {
  const cleanHost = String(hostname || '').trim().toLowerCase().replace(/\.$/, '');
  if (!cleanHost) return true;
  const checkList = [...BLOCKED_PLATFORM_DOMAINS];
  const reqHostClean = String(requestHost || '')
    .trim()
    .toLowerCase()
    .split(':')[0]
    .replace(/\.$/, '');
  if (reqHostClean && !checkList.includes(reqHostClean)) {
    checkList.push(reqHostClean);
  }
  for (const blocked of checkList) {
    if (cleanHost === blocked || cleanHost.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

/**
 * Strict URL validation for Seller Outbound Event Webhooks:
 * - `https:` protocol ONLY
 * - Port `443` ONLY (implicit empty port or explicit `:443`)
 * - No credentials in URL
 * - Blocks platform domains (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, request host)
 * - Passes `isSafeExternalUrl` + `resolveAndValidateHostDns` (`ssrf_service.ts`)
 */
export async function validateSellerEventWebhookUrl(
  rawUrl: string,
  opts?: {
    requestHost?: string | null;
    skipDnsCheck?: boolean;
    dnsFetchImpl?: typeof fetch;
  }
): Promise<{ ok: true; normalizedUrl: string; hostname: string } | { ok: false; code: string; error: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, code: 'INVALID_WEBHOOK_URL', error: 'Webhook URL must be a valid HTTPS URL (max 512 chars).' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: 'INVALID_WEBHOOK_URL', error: 'Webhook URL is malformed.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, code: 'HTTPS_REQUIRED', error: 'Webhook target URL must use https://.' };
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    return { ok: false, code: 'INVALID_WEBHOOK_PORT', error: 'Webhook target URL must use standard HTTPS port 443 only.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, code: 'INVALID_WEBHOOK_URL', error: 'Webhook URL must not include embedded credentials.' };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return { ok: false, code: 'INVALID_WEBHOOK_URL', error: 'Webhook URL hostname is missing.' };
  }

  if (isBlockedPlatformHostname(hostname, opts?.requestHost)) {
    return {
      ok: false,
      code: 'PLATFORM_DOMAIN_BLOCKED',
      error: 'Platform domains cannot be configured as outbound webhook destinations.',
    };
  }

  if (!isSafeExternalUrl(parsed.toString())) {
    return {
      ok: false,
      code: 'SSRF_URL_BLOCKED',
      error: 'Webhook URL targets a private, loopback, metadata, or disallowed address.',
    };
  }

  if (!opts?.skipDnsCheck) {
    const dnsRes = await resolveAndValidateHostDns(hostname, 0, opts?.dnsFetchImpl);
    if (!dnsRes.ok) {
      return {
        ok: false,
        code: 'SSRF_DNS_BLOCKED',
        error: dnsRes.error || 'Webhook hostname resolved to a blocked internal IP.',
      };
    }
  }

  return { ok: true, normalizedUrl: parsed.toString(), hostname };
}

export async function computeSellerWebhookSignature(
  rawSecret: string,
  timestampSec: string,
  bodyStr: string
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(rawSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(`${timestampSec}.${bodyStr}`));
  return `sha256=${bytesToHex(new Uint8Array(sigBuf))}`;
}

export async function getSellerEventWebhookWithLogs(
  db: D1Database,
  sellerId: string,
  logLimit = 20
): Promise<{
  webhook: {
    id: string;
    seller_id: string;
    target_url: string;
    events: SellerEventWebhookType[];
    signing_secret_prefix: string;
    is_active: boolean;
    consecutive_failures: number;
    circuit_open_until: string | null;
    circuit_open: boolean;
    last_status_code: number | null;
    last_error: string | null;
    last_delivered_at: string | null;
    created_at: string;
    updated_at: string;
  } | null;
  logs: SellerEventWebhookLogRow[];
}> {
  const row = await db
    .prepare(
      `SELECT id, seller_id, target_url, events_json, signing_secret_prefix, is_active,
              consecutive_failures, circuit_open_until, last_status_code, last_error,
              last_delivered_at, created_at, updated_at
       FROM seller_event_webhooks
       WHERE seller_id = ? LIMIT 1`
    )
    .bind(sellerId)
    .first<Omit<SellerEventWebhookRow, 'signing_secret_enc'>>()
    .catch(() => null);

  const safeLimit = Math.min(SELLER_WEBHOOK_MAX_LOGS_PER_SHOP, Math.max(1, Math.floor(logLimit)));
  const logsRes = await db
    .prepare(
      `SELECT id, seller_id, event_type, event_id, http_status, duration_ms, outcome, error_summary, created_at
       FROM seller_event_webhook_logs
       WHERE seller_id = ?
       ORDER BY created_at DESC, rowid DESC
       LIMIT ?`
    )
    .bind(sellerId, safeLimit)
    .all<SellerEventWebhookLogRow>()
    .catch(() => ({ results: [] as SellerEventWebhookLogRow[] }));

  if (!row) {
    return { webhook: null, logs: logsRes.results || [] };
  }

  const circuitMs = row.circuit_open_until ? Date.parse(String(row.circuit_open_until)) : NaN;
  return {
    webhook: {
      id: row.id,
      seller_id: row.seller_id,
      target_url: row.target_url,
      events: parseStoredEventsJson(row.events_json),
      signing_secret_prefix: row.signing_secret_prefix,
      is_active: Number(row.is_active || 0) === 1,
      consecutive_failures: Number(row.consecutive_failures || 0),
      circuit_open_until: row.circuit_open_until || null,
      circuit_open: Number.isFinite(circuitMs) && circuitMs > Date.now(),
      last_status_code: row.last_status_code ?? null,
      last_error: row.last_error || null,
      last_delivered_at: row.last_delivered_at || null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    },
    logs: logsRes.results || [],
  };
}

export async function upsertSellerEventWebhook(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  sellerId: string;
  targetUrl: string;
  events: unknown;
  isActive?: boolean;
  rotateSecret?: boolean;
  requestHost?: string | null;
  skipDnsCheck?: boolean;
  dnsFetchImpl?: typeof fetch;
}): Promise<
  | {
      ok: true;
      created: boolean;
      rotated: boolean;
      signing_secret?: string;
      webhook: NonNullable<Awaited<ReturnType<typeof getSellerEventWebhookWithLogs>>['webhook']>;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  const urlCheck = await validateSellerEventWebhookUrl(params.targetUrl, {
    requestHost: params.requestHost,
    skipDnsCheck: params.skipDnsCheck,
    dnsFetchImpl: params.dnsFetchImpl,
  });
  if (!urlCheck.ok) {
    return { ok: false, status: 400, code: urlCheck.code, error: urlCheck.error };
  }

  const cleanEvents = normalizeSellerWebhookEvents(params.events);
  if (cleanEvents.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_WEBHOOK_EVENTS',
      error: `Select at least one valid event (${SELLER_EVENT_WEBHOOK_TYPES.join(', ')}).`,
    };
  }

  const existing = await dbQueryExisting(params.db, params.sellerId);
  const nowIso = new Date().toISOString();
  const nextActive = params.isActive === false ? 0 : 1;
  const shouldGenerateSecret = !existing || Boolean(params.rotateSecret);

  let rawSecretOnce: string | undefined;
  let secretEnc = existing?.signing_secret_enc || '';
  let secretPrefix = existing?.signing_secret_prefix || '';

  if (shouldGenerateSecret) {
    const generated = generateWebhookSigningSecret();
    try {
      secretEnc = await encryptCode(generated.rawSecret, params.env?.MARKETPLACE_CODE_KEY);
    } catch (encErr: any) {
      return {
        ok: false,
        status: 503,
        code: 'SERVER_MISCONFIGURED',
        error: encErr?.message || 'Missing valid MARKETPLACE_CODE_KEY (>= 16 chars) for webhook secret encryption.',
      };
    }
    secretPrefix = generated.prefix;
    rawSecretOnce = generated.rawSecret;
  }

  const id = existing?.id || generateSecureId('sewh');
  const replaceSecretFlag = shouldGenerateSecret ? 1 : 0;
  await params.db
    .prepare(
      `INSERT INTO seller_event_webhooks (
         id, seller_id, target_url, events_json, signing_secret_enc, signing_secret_prefix,
         is_active, consecutive_failures, circuit_open_until, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)
       ON CONFLICT(seller_id) DO UPDATE SET
         target_url = excluded.target_url,
         events_json = excluded.events_json,
         signing_secret_enc = CASE WHEN ? = 1 THEN excluded.signing_secret_enc ELSE seller_event_webhooks.signing_secret_enc END,
         signing_secret_prefix = CASE WHEN ? = 1 THEN excluded.signing_secret_prefix ELSE seller_event_webhooks.signing_secret_prefix END,
         is_active = excluded.is_active,
         consecutive_failures = CASE
           WHEN seller_event_webhooks.target_url != excluded.target_url
             OR (seller_event_webhooks.is_active = 0 AND excluded.is_active = 1)
           THEN 0
           ELSE seller_event_webhooks.consecutive_failures
         END,
         circuit_open_until = CASE
           WHEN seller_event_webhooks.target_url != excluded.target_url
             OR (seller_event_webhooks.is_active = 0 AND excluded.is_active = 1)
           THEN NULL
           ELSE seller_event_webhooks.circuit_open_until
         END,
         updated_at = excluded.updated_at`
    )
    .bind(
      id,
      params.sellerId,
      urlCheck.normalizedUrl,
      JSON.stringify(cleanEvents),
      secretEnc,
      secretPrefix,
      nextActive,
      nowIso,
      nowIso,
      replaceSecretFlag,
      replaceSecretFlag
    )
    .run();

  const fresh = await getSellerEventWebhookWithLogs(params.db, params.sellerId, 1);
  return {
    ok: true,
    created: !existing,
    rotated: Boolean(existing && params.rotateSecret),
    ...(rawSecretOnce ? { signing_secret: rawSecretOnce } : {}),
    webhook: fresh.webhook!,
  };
}

export async function deleteSellerEventWebhook(db: D1Database, sellerId: string): Promise<{ deleted: boolean }> {
  const res = await db
    .prepare('DELETE FROM seller_event_webhooks WHERE seller_id = ?')
    .bind(sellerId)
    .run();
  return { deleted: Number(res?.meta?.changes || 0) > 0 };
}

async function dbQueryExisting(db: D1Database, sellerId: string): Promise<SellerEventWebhookRow | null> {
  return await db
    .prepare('SELECT * FROM seller_event_webhooks WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<SellerEventWebhookRow>()
    .catch(() => null);
}

async function recordWebhookDeliveryLogAndRotate(
  db: D1Database,
  entry: {
    sellerId: string;
    eventType: string;
    eventId: string;
    httpStatus: number | null;
    durationMs: number;
    outcome: 'DELIVERED' | 'FAILED' | 'TIMEOUT' | 'CIRCUIT_OPEN' | 'CIRCUIT_OPENED' | 'BLOCKED';
    errorSummary: string | null;
    createdAt: string;
  }
): Promise<void> {
  const logId = generateSecureId('sewl');
  await db.batch([
    db
      .prepare(
        `INSERT INTO seller_event_webhook_logs (
           id, seller_id, event_type, event_id, http_status, duration_ms, outcome, error_summary, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        logId,
        entry.sellerId,
        entry.eventType,
        entry.eventId,
        entry.httpStatus,
        Math.max(0, Math.round(entry.durationMs)),
        entry.outcome,
        entry.errorSummary ? entry.errorSummary.slice(0, 240) : null,
        entry.createdAt
      ),
    db
      .prepare(
        `DELETE FROM seller_event_webhook_logs
         WHERE seller_id = ?
           AND id NOT IN (
             SELECT id FROM seller_event_webhook_logs
             WHERE seller_id = ?
             ORDER BY created_at DESC, rowid DESC
             LIMIT ?
           )`
      )
      .bind(entry.sellerId, entry.sellerId, SELLER_WEBHOOK_MAX_LOGS_PER_SHOP),
  ]);
}

export interface DispatchSellerWebhookResult {
  dispatched: boolean;
  delivered: boolean;
  skippedReason?: string;
  eventId?: string;
  httpStatus?: number | null;
  durationMs?: number;
  outcome?: string;
  circuitOpened?: boolean;
  error?: string | null;
}

/**
 * Executes a single signed webhook delivery with SSRF guard, 4s timeout, HMAC-SHA256 signature,
 * 5-failure 15m Circuit Breaker, and 20-row log rotation.
 */
export async function dispatchSellerEventWebhook(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  sellerId: string;
  eventType: SellerEventDispatchType;
  data: Record<string, unknown>;
  isManualTest?: boolean;
  requestHost?: string | null;
  fetchImpl?: typeof fetch;
  dnsFetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
  nowMs?: number;
}): Promise<DispatchSellerWebhookResult> {
  const row = await dbQueryExisting(params.db, params.sellerId);
  if (!row) {
    return { dispatched: false, delivered: false, skippedReason: 'NOT_CONFIGURED' };
  }
  if (!params.isManualTest && Number(row.is_active || 0) !== 1) {
    return { dispatched: false, delivered: false, skippedReason: 'INACTIVE' };
  }

  if (!params.isManualTest) {
    const subscribed = parseStoredEventsJson(row.events_json);
    if (!subscribed.includes(params.eventType as SellerEventWebhookType)) {
      return { dispatched: false, delivered: false, skippedReason: 'EVENT_NOT_SUBSCRIBED' };
    }
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const eventId = generateSecureId('evt', 8);

  // Circuit breaker check (automated events skip while circuit is open; manual test attempts recovery)
  const circuitUntilMs = row.circuit_open_until ? Date.parse(String(row.circuit_open_until)) : NaN;
  if (!params.isManualTest && Number.isFinite(circuitUntilMs) && circuitUntilMs > nowMs) {
    await recordWebhookDeliveryLogAndRotate(params.db, {
      sellerId: params.sellerId,
      eventType: params.eventType,
      eventId,
      httpStatus: null,
      durationMs: 0,
      outcome: 'CIRCUIT_OPEN',
      errorSummary: `Circuit open until ${row.circuit_open_until}`,
      createdAt: nowIso,
    }).catch(() => {});
    return {
      dispatched: false,
      delivered: false,
      eventId,
      outcome: 'CIRCUIT_OPEN',
      skippedReason: 'CIRCUIT_OPEN',
    };
  }

  // Re-validate destination URL right before outbound fetch (defense against DNS rebinding)
  const urlCheck = await validateSellerEventWebhookUrl(row.target_url, {
    requestHost: params.requestHost,
    skipDnsCheck: params.skipDnsCheck,
    dnsFetchImpl: params.dnsFetchImpl || params.fetchImpl,
  });
  if (!urlCheck.ok) {
    await recordWebhookDeliveryLogAndRotate(params.db, {
      sellerId: params.sellerId,
      eventType: params.eventType,
      eventId,
      httpStatus: null,
      durationMs: 0,
      outcome: 'BLOCKED',
      errorSummary: `${urlCheck.code}: ${urlCheck.error}`,
      createdAt: nowIso,
    }).catch(() => {});
    return {
      dispatched: false,
      delivered: false,
      eventId,
      outcome: 'BLOCKED',
      error: urlCheck.error,
    };
  }

  let rawSecret: string;
  try {
    rawSecret = await decryptCode(row.signing_secret_enc, params.env?.MARKETPLACE_CODE_KEY);
  } catch (err: any) {
    const errMsg = err?.message || 'Failed to decrypt webhook signing secret.';
    await recordWebhookDeliveryLogAndRotate(params.db, {
      sellerId: params.sellerId,
      eventType: params.eventType,
      eventId,
      httpStatus: null,
      durationMs: 0,
      outcome: 'FAILED',
      errorSummary: errMsg,
      createdAt: nowIso,
    }).catch(() => {});
    return { dispatched: false, delivered: false, eventId, outcome: 'FAILED', error: errMsg };
  }

  const timestampSec = String(Math.floor(nowMs / 1000));
  const payloadObj = {
    id: eventId,
    event: params.eventType,
    created_at: nowIso,
    seller_id: params.sellerId,
    data: params.data,
  };
  const bodyStr = JSON.stringify(payloadObj);
  const signature = await computeSellerWebhookSignature(rawSecret, timestampSec, bodyStr);

  const fetchFn = params.fetchImpl ?? fetch;
  const startedMs = Date.now();
  let httpStatus: number | null = null;
  let errorSummary: string | null = null;
  let delivered = false;
  let timedOut = false;

  try {
    const res = await fetchFn(urlCheck.normalizedUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'UniversalMall-Webhook/1.0',
        'X-Mall-Event': params.eventType,
        'X-Mall-Event-Id': eventId,
        'X-Mall-Timestamp': timestampSec,
        'X-Mall-Signature': signature,
      },
      body: bodyStr,
      redirect: 'manual',
      signal: AbortSignal.timeout(SELLER_WEBHOOK_TIMEOUT_MS),
    });
    httpStatus = res.status;
    if (res.status >= 200 && res.status < 300) {
      delivered = true;
    } else if ([301, 302, 303, 307, 308].includes(res.status)) {
      errorSummary = `Blocked redirect HTTP ${res.status}`;
    } else {
      errorSummary = `HTTP ${res.status}`;
    }
    try {
      await res.body?.cancel();
    } catch {}
  } catch (err: any) {
    const msg = String(err?.message || err || 'Network error');
    timedOut = err?.name === 'TimeoutError' || /timeout|aborted/i.test(msg);
    errorSummary = timedOut ? `Timeout after ${SELLER_WEBHOOK_TIMEOUT_MS}ms` : msg.slice(0, 200);
  }

  const durationMs = Math.max(0, Date.now() - startedMs);

  if (delivered) {
    await params.db
      .prepare(
        `UPDATE seller_event_webhooks
         SET consecutive_failures = 0,
             circuit_open_until = NULL,
             last_status_code = ?,
             last_error = NULL,
             last_delivered_at = ?,
             updated_at = ?
         WHERE seller_id = ?`
      )
      .bind(httpStatus, nowIso, nowIso, params.sellerId)
      .run()
      .catch(() => {});

    await recordWebhookDeliveryLogAndRotate(params.db, {
      sellerId: params.sellerId,
      eventType: params.eventType,
      eventId,
      httpStatus,
      durationMs,
      outcome: 'DELIVERED',
      errorSummary: null,
      createdAt: nowIso,
    }).catch(() => {});

    return {
      dispatched: true,
      delivered: true,
      eventId,
      httpStatus,
      durationMs,
      outcome: 'DELIVERED',
      circuitOpened: false,
      error: null,
    };
  }

  const candidateCircuitUntil = new Date(nowMs + SELLER_WEBHOOK_CIRCUIT_OPEN_MS).toISOString();
  const failRow = await params.db
    .prepare(
      `UPDATE seller_event_webhooks
       SET consecutive_failures = COALESCE(consecutive_failures, 0) + 1,
           circuit_open_until = CASE
             WHEN COALESCE(consecutive_failures, 0) + 1 >= ? THEN ?
             ELSE circuit_open_until
           END,
           last_status_code = ?,
           last_error = ?,
           updated_at = ?
       WHERE seller_id = ?
       RETURNING consecutive_failures, circuit_open_until`
    )
    .bind(
      SELLER_WEBHOOK_CIRCUIT_THRESHOLD,
      candidateCircuitUntil,
      httpStatus,
      errorSummary,
      nowIso,
      params.sellerId
    )
    .first<{ consecutive_failures?: number; circuit_open_until?: string | null }>()
    .catch(() => null);

  const actualFailures = Number(failRow?.consecutive_failures ?? Number(row.consecutive_failures || 0) + 1);
  const openCircuit = actualFailures >= SELLER_WEBHOOK_CIRCUIT_THRESHOLD;
  const outcome = openCircuit ? 'CIRCUIT_OPENED' : timedOut ? 'TIMEOUT' : 'FAILED';

  await recordWebhookDeliveryLogAndRotate(params.db, {
    sellerId: params.sellerId,
    eventType: params.eventType,
    eventId,
    httpStatus,
    durationMs,
    outcome,
    errorSummary,
    createdAt: nowIso,
  }).catch(() => {});

  return {
    dispatched: true,
    delivered: false,
    eventId,
    httpStatus,
    durationMs,
    outcome,
    circuitOpened: openCircuit,
    error: errorSummary,
  };
}

/**
 * Non-blocking fire-and-forget enqueue helper using `ctx.waitUntil(...)`.
 */
export function enqueueSellerEventWebhook(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  ctx?: WaitUntilContextLike | { waitUntil?: (p: Promise<any>) => void } | null;
  sellerId: string;
  eventType: SellerEventWebhookType;
  data: Record<string, unknown>;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): void {
  if (!params.db || !params.sellerId) return;
  const task = dispatchSellerEventWebhook({
    db: params.db,
    env: params.env,
    sellerId: params.sellerId,
    eventType: params.eventType,
    data: params.data,
    fetchImpl: params.fetchImpl,
    skipDnsCheck: params.skipDnsCheck,
  }).catch(() => {});

  if (params.ctx && typeof params.ctx.waitUntil === 'function') {
    try {
      params.ctx.waitUntil(task);
      return;
    } catch {}
  }
  void task;
}

/**
 * Single non-blocking post-settlement fan-out helper:
 * 1. Emits `order.paid` for the settled orders of `sellerId`.
 * 2. Checks post-delivery live stock for each unique product; emits `stock.low` whenever remaining stock `<= 3`.
 */
export function enqueueSellerOrderPaidAndLowStockWebhooks(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  ctx?: WaitUntilContextLike | { waitUntil?: (p: Promise<any>) => void } | null;
  sellerId: string;
  orders: any[];
  paymentChannel: string;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): void {
  if (!params.db || !params.sellerId || !Array.isArray(params.orders) || params.orders.length === 0) {
    return;
  }

  const task = (async () => {
    // Quick bail-out when shop has no active webhook configured (0 extra stock queries)
    const hookRow = await dbQueryExisting(params.db, params.sellerId);
    if (!hookRow || Number(hookRow.is_active || 0) !== 1) return;
    const subscribed = parseStoredEventsJson(hookRow.events_json);
    if (!subscribed.includes('order.paid') && !subscribed.includes('stock.low')) return;

    if (subscribed.includes('order.paid')) {
      const totalAmountCore = params.orders.reduce((acc, o) => acc + Math.max(0, Number(o?.price_core || 0)), 0);
      await dispatchSellerEventWebhook({
        db: params.db,
        env: params.env,
        sellerId: params.sellerId,
        eventType: 'order.paid',
        data: {
          payment_channel: params.paymentChannel,
          order_ids: params.orders.map((o) => String(o?.id || '')).filter(Boolean),
          order_codes: params.orders.map((o) => String(o?.order_code || '')).filter(Boolean),
          item_count: params.orders.length,
          total_amount_core: totalAmountCore,
        },
        fetchImpl: params.fetchImpl,
        skipDnsCheck: params.skipDnsCheck,
      }).catch(() => {});
    }

    if (subscribed.includes('stock.low')) {
      const productIds = Array.from(
        new Set(params.orders.map((o) => String(o?.product_id || '').trim()).filter(Boolean))
      );
      for (const productId of productIds) {
        const prod = await params.db
          .prepare(
            `SELECT id, name, product_type, fulfillment_mode, stock_quantity, is_affiliate, origin_product_id
             FROM seller_products
             WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1`
          )
          .bind(productId, params.sellerId)
          .first<any>()
          .catch(() => null);
        if (!prod) continue;
        const mode = String(prod.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
        if (mode === 'EXTERNAL_LINK') continue;

        let remainingStock = Number(prod.stock_quantity || 0);
        if (String(prod.product_type || 'digital').toLowerCase() !== 'physical' && mode === 'AUTO_VAULT') {
          const vaultProdId =
            Number(prod.is_affiliate || 0) === 1 && prod.origin_product_id
              ? String(prod.origin_product_id)
              : String(prod.id);
          const cntRow = await params.db
            .prepare("SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL")
            .bind(vaultProdId)
            .first<{ cnt?: number }>()
            .catch(() => null);
          remainingStock = Number(cntRow?.cnt ?? remainingStock);
        }

        if (remainingStock <= SELLER_WEBHOOK_LOW_STOCK_THRESHOLD) {
          await dispatchSellerEventWebhook({
            db: params.db,
            env: params.env,
            sellerId: params.sellerId,
            eventType: 'stock.low',
            data: {
              product_id: prod.id,
              product_name: prod.name,
              remaining_stock: remainingStock,
              threshold: SELLER_WEBHOOK_LOW_STOCK_THRESHOLD,
            },
            fetchImpl: params.fetchImpl,
            skipDnsCheck: params.skipDnsCheck,
          }).catch(() => {});
        }
      }
    }
  })().catch(() => {});

  if (params.ctx && typeof params.ctx.waitUntil === 'function') {
    try {
      params.ctx.waitUntil(task);
      return;
    } catch {}
  }
  void task;
}
