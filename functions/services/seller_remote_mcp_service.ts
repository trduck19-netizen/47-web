/**
 * Seller Remote MCP Bridge Service (Wave 4.5 — v2.0.1 Gold Master)
 *
 * Zero external npm dependencies.
 * Security invariants:
 * - Reuses AES-256-GCM fail-closed encryption (MCP_CREDENTIAL_MASTER_KEY || MARKETPLACE_CODE_KEY, >=16 chars).
 * - Strict HTTPS port 443 ONLY (explicitly blocks 8443), blocks platform domains (*.pages.dev, codegame.shop, etc.),
 *   blocks 3xx redirects (`redirect: 'manual'`), timeout 4500ms, response stream cap 64 KB.
 * - Fixed 5-tool allowlist (zero dynamic tool execution / zero prompt-injection pass-through).
 * - 4-part HMAC-SHA256 signature: `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}` -> `X-Mall-Signature: sha256=<hex>`.
 * - Circuit Breaker: opens `CIRCUIT_OPEN` for 5 minutes after 5 consecutive failures; prunes logs > 30 days.
 */

import {
  decryptSupplierSecret,
  encryptSupplierSecret,
  maskSecretPrefix,
  timingSafeEqualHex,
  validateOutboundHttpsUrl,
  validateOutboundHttpsUrlWithDns,
} from './supplier_connector_service';
import { secureRandomFloat } from './secure_random';

export const REMOTE_MCP_TIMEOUT_MS = 4500;
export const REMOTE_MCP_MAX_RESPONSE_BYTES = 65536;
export const REMOTE_MCP_CIRCUIT_THRESHOLD = 5;
export const REMOTE_MCP_CIRCUIT_COOLDOWN_MS = 5 * 60 * 1000;
export const REMOTE_MCP_SKU_REGEX = /^[A-Za-z0-9._-]{1,64}$/;

export const REMOTE_MCP_ALLOWED_TOOLS = new Set([
  'mall_verify_endpoint',
  'mall_pull_inventory',
  'mall_check_liveness',
  'mall_provision_item',
  'mall_revoke_item',
] as const);

export type RemoteMcpToolName =
  | 'mall_verify_endpoint'
  | 'mall_pull_inventory'
  | 'mall_check_liveness'
  | 'mall_provision_item'
  | 'mall_revoke_item';

export type RemoteMcpCapability = 'INVENTORY' | 'LIVENESS' | 'PROVISION' | 'REVOKE';
export const REMOTE_MCP_ALL_CAPABILITIES: RemoteMcpCapability[] = [
  'INVENTORY',
  'LIVENESS',
  'PROVISION',
  'REVOKE',
];

export interface RemoteMcpEnv {
  MCP_CREDENTIAL_MASTER_KEY?: string;
  MARKETPLACE_CODE_KEY?: string;
  [k: string]: any;
}

export interface SellerMcpEndpointRow {
  id: string;
  seller_id: string;
  endpoint_url: string;
  secret_encrypted: string;
  enabled_capabilities: string;
  status: string;
  consecutive_failures: number;
  circuit_open_until: string | null;
  last_verified_at: string | null;
  last_sync_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  created_at: string;
  updated_at: string;
}

const BLOCKED_PLATFORM_EXACT_HOSTS = new Set([
  'universal-mall-shop.pages.dev',
  'admin-universal-mall.pages.dev',
  'codegame.shop',
  'giftcodefree.com',
]);

const BLOCKED_PLATFORM_SUFFIXES = [
  '.pages.dev',
  '.codegame.shop',
  '.giftcodefree.com',
];

function resolveMcpCryptoEnv(env?: RemoteMcpEnv | null): { MARKETPLACE_CODE_KEY?: string } {
  const key = String(env?.MCP_CREDENTIAL_MASTER_KEY || env?.MARKETPLACE_CODE_KEY || '').trim();
  return { MARKETPLACE_CODE_KEY: key };
}

export function isValidRemoteMcpSku(sku: unknown): boolean {
  return typeof sku === 'string' && REMOTE_MCP_SKU_REGEX.test(sku.trim());
}

export function normalizeRemoteMcpCapabilities(raw: unknown): RemoteMcpCapability[] {
  let list: string[] = [];
  if (Array.isArray(raw)) {
    list = raw.map((x) => String(x || '').trim().toUpperCase());
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed.map((x) => String(x || '').trim().toUpperCase());
    } catch {}
  }
  const filtered = Array.from(
    new Set(list.filter((c): c is RemoteMcpCapability => REMOTE_MCP_ALL_CAPABILITIES.includes(c as RemoteMcpCapability)))
  );
  return filtered.length > 0 ? filtered : [...REMOTE_MCP_ALL_CAPABILITIES];
}

export function validateRemoteMcpEndpointUrlSync(urlStr: string): {
  ok: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
} {
  const base = validateOutboundHttpsUrl(urlStr);
  if (!base.ok || !base.normalizedUrl || !base.hostname) {
    return base;
  }
  let parsed: URL;
  try {
    parsed = new URL(base.normalizedUrl);
  } catch {
    return { ok: false, reason: 'INVALID_URL' };
  }
  // Strictly allow port 443 ONLY (explicitly block 8443!)
  if (parsed.port !== '' && parsed.port !== '443') {
    return { ok: false, reason: 'REMOTE_MCP_PORT_443_ONLY' };
  }
  const host = base.hostname.toLowerCase();
  if (BLOCKED_PLATFORM_EXACT_HOSTS.has(host) || BLOCKED_PLATFORM_SUFFIXES.some((s) => host.endsWith(s))) {
    return { ok: false, reason: 'PLATFORM_DOMAIN_FORBIDDEN' };
  }
  return { ok: true, normalizedUrl: parsed.toString(), hostname: host };
}

export async function validateRemoteMcpEndpointUrl(
  urlStr: string,
  skipDnsCheck = false
): Promise<{ ok: boolean; normalizedUrl?: string; hostname?: string; reason?: string }> {
  const syncCheck = validateRemoteMcpEndpointUrlSync(urlStr);
  if (!syncCheck.ok) return syncCheck;
  if (skipDnsCheck) return syncCheck;
  const dnsCheck = await validateOutboundHttpsUrlWithDns(syncCheck.normalizedUrl!);
  if (!dnsCheck.ok) {
    return { ok: false, reason: dnsCheck.reason || 'DNS_REBINDING_BLOCKED' };
  }
  return syncCheck;
}

export async function computeRemoteMcpHmacHex(secret: string, message: string): Promise<string> {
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

export async function signRemoteMcpRequest(params: {
  secret: string;
  sellerId: string;
  idempotencyKey: string;
  rawBody: string;
  timestampSec?: number;
}): Promise<{ timestamp: number; signatureHeader: string }> {
  const timestamp =
    typeof params.timestampSec === 'number' && Number.isFinite(params.timestampSec)
      ? Math.floor(params.timestampSec)
      : Math.floor(Date.now() / 1000);
  const canonical = `${timestamp}.${params.sellerId}.${params.idempotencyKey}.${params.rawBody}`;
  const hex = await computeRemoteMcpHmacHex(params.secret, canonical);
  return { timestamp, signatureHeader: `sha256=${hex}` };
}

export function generateRemoteMcpSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `wcg_rmcp_${hex}`;
}

function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : secureRandomFloat().toString(36).slice(2, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

async function readBoundedTextResponse(
  res: Response,
  maxBytes = REMOTE_MCP_MAX_RESPONSE_BYTES
): Promise<{ ok: true; text: string } | { ok: false; code: 'RESPONSE_TOO_LARGE' | 'READ_ERROR' }> {
  const declared = res.headers.get('content-length');
  if (declared && Number.isFinite(Number(declared)) && Number(declared) > maxBytes) {
    return { ok: false, code: 'RESPONSE_TOO_LARGE' };
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, code: 'RESPONSE_TOO_LARGE' };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, code: 'READ_ERROR' };
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return { ok: true, text: new TextDecoder().decode(merged) };
  }
  try {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      return { ok: false, code: 'RESPONSE_TOO_LARGE' };
    }
    return { ok: true, text };
  } catch {
    return { ok: false, code: 'READ_ERROR' };
  }
}

async function recordRemoteMcpCallLog(
  db: D1Database,
  entry: {
    sellerId: string;
    toolName: string;
    idempotencyKey: string;
    orderId?: string | null;
    httpStatus?: number | null;
    durationMs: number;
    outcome: 'OK' | 'ERROR' | 'CIRCUIT_OPEN' | 'SSRF_BLOCKED';
    errorSummary?: string | null;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  try {
    await db
      .prepare(
        `INSERT INTO seller_mcp_call_logs (
          id, seller_id, tool_name, idempotency_key, order_id, http_status, duration_ms, outcome, error_summary, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId('rmcl'),
        entry.sellerId,
        entry.toolName,
        entry.idempotencyKey,
        entry.orderId || null,
        entry.httpStatus ?? null,
        Math.max(0, Math.round(entry.durationMs)),
        entry.outcome,
        entry.errorSummary ? String(entry.errorSummary).slice(0, 300) : null,
        nowIso
      )
      .run();
    // 30-day log pruning
    await db
      .prepare("DELETE FROM seller_mcp_call_logs WHERE seller_id = ? AND created_at < datetime('now', '-30 days')")
      .bind(entry.sellerId)
      .run()
      .catch(() => {});
  } catch {}
}

export async function getSellerRemoteMcpEndpoint(
  db: D1Database,
  sellerId: string
): Promise<SellerMcpEndpointRow | null> {
  return await db
    .prepare('SELECT * FROM seller_mcp_endpoints WHERE seller_id = ? LIMIT 1')
    .bind(sellerId)
    .first<SellerMcpEndpointRow>()
    .catch(() => null);
}

export async function saveSellerRemoteMcpEndpoint(params: {
  db: D1Database;
  env: RemoteMcpEnv;
  sellerId: string;
  endpointUrl: string;
  capabilities?: unknown;
  rotateSecret?: boolean;
  customSecret?: string;
  skipDnsCheck?: boolean;
}): Promise<
  | {
      ok: true;
      endpoint: Omit<SellerMcpEndpointRow, 'secret_encrypted'> & { secret_prefix: string };
      raw_secret?: string;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  const { db, env, sellerId } = params;
  const urlCheck = await validateRemoteMcpEndpointUrl(params.endpointUrl, Boolean(params.skipDnsCheck));
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    return {
      ok: false,
      status: 400,
      code: urlCheck.reason || 'INVALID_ENDPOINT_URL',
      error: `Invalid Remote MCP URL (${urlCheck.reason || 'INVALID_URL'}). Only HTTPS on port 443 with a dedicated domain is allowed.`,
    };
  }

  const cryptoEnv = resolveMcpCryptoEnv(env);
  if (!cryptoEnv.MARKETPLACE_CODE_KEY || cryptoEnv.MARKETPLACE_CODE_KEY.length < 16) {
    return {
      ok: false,
      status: 503,
      code: 'SERVER_MISCONFIGURED',
      error: 'Missing MCP_CREDENTIAL_MASTER_KEY / MARKETPLACE_CODE_KEY (>= 16 chars).',
    };
  }

  const existing = await getSellerRemoteMcpEndpoint(db, sellerId);
  const caps = normalizeRemoteMcpCapabilities(params.capabilities ?? existing?.enabled_capabilities);
  let secretEncrypted = existing?.secret_encrypted || '';
  let rawSecretToReturn: string | undefined;

  if (!existing || params.rotateSecret || params.customSecret) {
    const rawSecret = params.customSecret ? String(params.customSecret).trim() : generateRemoteMcpSecret();
    if (rawSecret.length < 16) {
      return {
        ok: false,
        status: 400,
        code: 'WEAK_MCP_SECRET',
        error: 'MALL_SIGNING_SECRET must be at least 16 characters long.',
      };
    }
    secretEncrypted = await encryptSupplierSecret(rawSecret, cryptoEnv);
    rawSecretToReturn = rawSecret;
  }

  const nowIso = new Date().toISOString();
  const id = existing?.id || generateId('rmcp');
  await db
    .prepare(
      `INSERT INTO seller_mcp_endpoints (
        id, seller_id, endpoint_url, secret_encrypted, enabled_capabilities, status,
        consecutive_failures, circuit_open_until, last_verified_at, last_sync_at,
        last_error_code, last_error_message, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'PENDING', 0, NULL, NULL, NULL, NULL, NULL, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        endpoint_url = excluded.endpoint_url,
        secret_encrypted = excluded.secret_encrypted,
        enabled_capabilities = excluded.enabled_capabilities,
        status = 'PENDING',
        consecutive_failures = 0,
        circuit_open_until = NULL,
        last_error_code = NULL,
        last_error_message = NULL,
        updated_at = excluded.updated_at`
    )
    .bind(id, sellerId, urlCheck.normalizedUrl, secretEncrypted, JSON.stringify(caps), nowIso, nowIso)
    .run();

  const saved = await getSellerRemoteMcpEndpoint(db, sellerId);
  const { secret_encrypted: _hidden, ...publicFields } = saved!;
  const secretPrefix = rawSecretToReturn
    ? maskSecretPrefix(rawSecretToReturn)
    : 'enc_••••configured';
  return {
    ok: true,
    endpoint: { ...publicFields, secret_prefix: secretPrefix },
    ...(rawSecretToReturn ? { raw_secret: rawSecretToReturn } : {}),
  };
}

export async function invokeSellerRemoteMcpTool(params: {
  db: D1Database;
  env: RemoteMcpEnv;
  sellerId: string;
  toolName: RemoteMcpToolName;
  args: Record<string, unknown>;
  idempotencyKey: string;
  orderId?: string | null;
  allowPending?: boolean;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): Promise<
  | { ok: true; structuredContent: any; httpStatus: number; durationMs: number; secretPlain: string }
  | { ok: false; code: string; message: string; httpStatus?: number; durationMs: number }
> {
  const startedAt = Date.now();
  const { db, env, sellerId, toolName, idempotencyKey, orderId } = params;
  if (!REMOTE_MCP_ALLOWED_TOOLS.has(toolName)) {
    return { ok: false, code: 'TOOL_NOT_ALLOWED', message: `Tool ${toolName} is not in fixed 5-tool allowlist`, durationMs: 0 };
  }

  const endpoint = await getSellerRemoteMcpEndpoint(db, sellerId);
  if (!endpoint) {
    return { ok: false, code: 'REMOTE_MCP_NOT_CONFIGURED', message: 'Seller has no Remote MCP endpoint configured', durationMs: 0 };
  }

  const nowIso = new Date().toISOString();
  if (
    !params.allowPending &&
    endpoint.status === 'CIRCUIT_OPEN' &&
    endpoint.circuit_open_until &&
    endpoint.circuit_open_until > nowIso
  ) {
    await recordRemoteMcpCallLog(db, {
      sellerId,
      toolName,
      idempotencyKey,
      orderId,
      durationMs: 0,
      outcome: 'CIRCUIT_OPEN',
      errorSummary: `Circuit open until ${endpoint.circuit_open_until}`,
    });
    return {
      ok: false,
      code: 'CIRCUIT_OPEN',
      message: `Remote MCP circuit breaker open until ${endpoint.circuit_open_until}`,
      durationMs: 0,
    };
  }

  if (!params.allowPending && endpoint.status !== 'ACTIVE' && endpoint.status !== 'CIRCUIT_OPEN') {
    return {
      ok: false,
      code: 'REMOTE_MCP_NOT_ACTIVE',
      message: `Remote MCP endpoint status is ${endpoint.status} (verify first)`,
      durationMs: 0,
    };
  }

  const skipDns = params.skipDnsCheck ?? Boolean(params.fetchImpl);
  const urlCheck = await validateRemoteMcpEndpointUrl(endpoint.endpoint_url, skipDns);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    const dur = Date.now() - startedAt;
    await recordRemoteMcpCallLog(db, {
      sellerId,
      toolName,
      idempotencyKey,
      orderId,
      durationMs: dur,
      outcome: 'SSRF_BLOCKED',
      errorSummary: urlCheck.reason || 'INVALID_URL',
    });
    return {
      ok: false,
      code: urlCheck.reason || 'SSRF_BLOCKED',
      message: `Endpoint URL blocked: ${urlCheck.reason}`,
      durationMs: dur,
    };
  }

  let secretPlain = '';
  try {
    secretPlain = await decryptSupplierSecret(endpoint.secret_encrypted, resolveMcpCryptoEnv(env));
  } catch (err: any) {
    return {
      ok: false,
      code: 'SECRET_DECRYPT_FAILED',
      message: err?.message || 'Failed to decrypt Remote MCP secret',
      durationMs: Date.now() - startedAt,
    };
  }

  const rawBody = JSON.stringify({
    jsonrpc: '2.0',
    id: idempotencyKey,
    method: 'tools/call',
    params: { name: toolName, arguments: params.args },
  });
  const signed = await signRemoteMcpRequest({
    secret: secretPlain,
    sellerId,
    idempotencyKey,
    rawBody,
  });

  const markFailure = async (code: string, message: string, httpStatus?: number) => {
    const dur = Date.now() - startedAt;
    const allowTrip = params.allowPending ? 0 : 1;
    const candidateOpenUntil = new Date(Date.now() + REMOTE_MCP_CIRCUIT_COOLDOWN_MS).toISOString();
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `UPDATE seller_mcp_endpoints
         SET consecutive_failures = COALESCE(consecutive_failures, 0) + 1,
             status = CASE
               WHEN ? = 1 AND COALESCE(consecutive_failures, 0) + 1 >= ? THEN 'CIRCUIT_OPEN'
               ELSE status
             END,
             circuit_open_until = CASE
               WHEN ? = 1 AND COALESCE(consecutive_failures, 0) + 1 >= ? THEN ?
               ELSE circuit_open_until
             END,
             last_error_code = ?,
             last_error_message = ?,
             updated_at = ?
         WHERE seller_id = ?`
      )
      .bind(
        allowTrip,
        REMOTE_MCP_CIRCUIT_THRESHOLD,
        allowTrip,
        REMOTE_MCP_CIRCUIT_THRESHOLD,
        candidateOpenUntil,
        code,
        message.slice(0, 250),
        nowIso,
        sellerId
      )
      .run()
      .catch(() => {});
    await recordRemoteMcpCallLog(db, {
      sellerId,
      toolName,
      idempotencyKey,
      orderId,
      httpStatus: httpStatus ?? null,
      durationMs: dur,
      outcome: 'ERROR',
      errorSummary: `${code}: ${message}`,
    });
    return { ok: false as const, code, message, httpStatus, durationMs: dur };
  };

  const fetchFn = params.fetchImpl || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_MCP_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchFn(urlCheck.normalizedUrl, {
      method: 'POST',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Mall-Timestamp': String(signed.timestamp),
        'X-Mall-Seller-Id': sellerId,
        'X-Mall-Idempotency-Key': idempotencyKey,
        'X-Mall-Signature': signed.signatureHeader,
      },
      body: rawBody,
    });
  } catch (err: any) {
    clearTimeout(timer);
    const isAbort = err?.name === 'AbortError' || String(err?.message || '').toLowerCase().includes('abort');
    return markFailure(isAbort ? 'REMOTE_MCP_TIMEOUT' : 'REMOTE_MCP_NETWORK_ERROR', String(err?.message || 'Fetch failed'));
  }
  clearTimeout(timer);

  if (res.status >= 300 && res.status < 400) {
    return markFailure('REDIRECT_BLOCKED', `Remote MCP 3xx redirects are forbidden (HTTP ${res.status})`, res.status);
  }

  const readRes = await readBoundedTextResponse(res, REMOTE_MCP_MAX_RESPONSE_BYTES);
  if (!readRes.ok) {
    return markFailure(readRes.code, `Response failed bounded stream cap (${REMOTE_MCP_MAX_RESPONSE_BYTES} bytes)`, res.status);
  }

  if (!res.ok) {
    return markFailure(`REMOTE_MCP_HTTP_${res.status}`, readRes.text.slice(0, 200) || `HTTP ${res.status}`, res.status);
  }

  let parsed: any;
  try {
    parsed = JSON.parse(readRes.text);
  } catch {
    return markFailure('INVALID_JSON_RESPONSE', 'Remote MCP returned non-JSON payload', res.status);
  }
  if (parsed?.error) {
    return markFailure(
      'REMOTE_MCP_RPC_ERROR',
      String(parsed.error?.message || 'JSON-RPC error'),
      res.status
    );
  }

  let structured = parsed?.result?.structuredContent;
  if (!structured && Array.isArray(parsed?.result?.content) && parsed.result.content[0]?.text) {
    try {
      structured = JSON.parse(String(parsed.result.content[0].text));
    } catch {}
  }
  if (!structured || typeof structured !== 'object') {
    return markFailure('MISSING_STRUCTURED_CONTENT', 'Remote MCP response missing structuredContent', res.status);
  }

  const dur = Date.now() - startedAt;
  if (!params.allowPending) {
    await db
      .prepare(
        `UPDATE seller_mcp_endpoints
         SET consecutive_failures = 0,
             status = 'ACTIVE',
             circuit_open_until = NULL,
             last_error_code = NULL,
             last_error_message = NULL,
             updated_at = ?
         WHERE seller_id = ?`
      )
      .bind(new Date().toISOString(), sellerId)
      .run()
      .catch(() => {});
  }
  await recordRemoteMcpCallLog(db, {
    sellerId,
    toolName,
    idempotencyKey,
    orderId,
    httpStatus: res.status,
    durationMs: dur,
    outcome: 'OK',
  });
  return { ok: true, structuredContent: structured, httpStatus: res.status, durationMs: dur, secretPlain };
}

export async function verifySellerRemoteMcpEndpoint(params: {
  db: D1Database;
  env: RemoteMcpEnv;
  sellerId: string;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): Promise<
  | { ok: true; storage_mode: string; server_version: string; last_verified_at: string }
  | { ok: false; code: string; message: string }
> {
  const challengeBytes = crypto.getRandomValues(new Uint8Array(16));
  let challenge = '';
  for (let i = 0; i < challengeBytes.length; i++) challenge += challengeBytes[i].toString(16).padStart(2, '0');
  const idemKey = `verify:${params.sellerId}:${challenge.slice(0, 12)}`;

  const res = await invokeSellerRemoteMcpTool({
    db: params.db,
    env: params.env,
    sellerId: params.sellerId,
    toolName: 'mall_verify_endpoint',
    args: { challenge },
    idempotencyKey: idemKey,
    allowPending: true,
    fetchImpl: params.fetchImpl,
    skipDnsCheck: params.skipDnsCheck,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };

  const expectedEcho = await computeRemoteMcpHmacHex(res.secretPlain, `${params.sellerId}.${challenge}`);
  const gotEcho = String(res.structuredContent?.challenge_echo || '').trim().toLowerCase();
  if (res.structuredContent?.ok !== true || !timingSafeEqualHex(expectedEcho, gotEcho)) {
    return {
      ok: false,
      code: 'CHALLENGE_ECHO_MISMATCH',
      message: 'challenge_echo HMAC verification failed.',
    };
  }

  const nowIso = new Date().toISOString();
  await params.db
    .prepare(
      `UPDATE seller_mcp_endpoints
       SET status = 'ACTIVE',
           consecutive_failures = 0,
           circuit_open_until = NULL,
           last_verified_at = ?,
           last_error_code = NULL,
           last_error_message = NULL,
           updated_at = ?
       WHERE seller_id = ?`
    )
    .bind(nowIso, nowIso, params.sellerId)
    .run();

  return {
    ok: true,
    storage_mode: String(res.structuredContent?.storage_mode || 'UNKNOWN'),
    server_version: String(res.structuredContent?.server_version || '2.0.1'),
    last_verified_at: nowIso,
  };
}

export async function syncSellerRemoteMcpInventory(params: {
  db: D1Database;
  env: RemoteMcpEnv;
  sellerId: string;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): Promise<
  | { ok: true; synced_count: number; items: Array<{ sku: string; stock: number }> }
  | { ok: false; code: string; message: string }
> {
  const prodRows = await params.db
    .prepare(
      `SELECT sp.id, sp.sku
       FROM seller_products sp
       LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
       WHERE sp.seller_id = ? AND sp.deleted_at IS NULL
         AND sp.sku IS NOT NULL AND TRIM(sp.sku) != ''
         AND (UPPER(COALESCE(sp.fulfillment_mode, '')) = 'REMOTE_MCP' OR UPPER(COALESCE(dc.delivery_mode, '')) = 'REMOTE_MCP')`
    )
    .bind(params.sellerId)
    .all<{ id: string; sku: string }>();
  const skus = (prodRows?.results || []).map((r) => String(r.sku).trim()).filter(isValidRemoteMcpSku);
  if (skus.length === 0) {
    return { ok: true, synced_count: 0, items: [] };
  }

  const res = await invokeSellerRemoteMcpTool({
    db: params.db,
    env: params.env,
    sellerId: params.sellerId,
    toolName: 'mall_pull_inventory',
    args: { skus },
    idempotencyKey: `sync:${params.sellerId}:${Date.now()}`,
    fetchImpl: params.fetchImpl,
    skipDnsCheck: params.skipDnsCheck,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };

  const rawItems = Array.isArray(res.structuredContent?.items) ? res.structuredContent.items : [];
  const allowedSkuSet = new Set(skus);
  const nowIso = new Date().toISOString();
  const synced: Array<{ sku: string; stock: number }> = [];

  for (const item of rawItems) {
    const sku = String(item?.sku || '').trim();
    const stock = Number(item?.stock);
    if (!allowedSkuSet.has(sku)) continue;
    if (!Number.isInteger(stock) || stock < 0 || stock > 100000) continue;
    await params.db
      .prepare(
        `UPDATE seller_products
         SET stock_quantity = ?, updated_at = ?
         WHERE seller_id = ? AND sku = ? AND deleted_at IS NULL`
      )
      .bind(stock, nowIso, params.sellerId, sku)
      .run();
    synced.push({ sku, stock });
  }

  await params.db
    .prepare('UPDATE seller_mcp_endpoints SET last_sync_at = ?, updated_at = ? WHERE seller_id = ?')
    .bind(nowIso, nowIso, params.sellerId)
    .run()
    .catch(() => {});

  return { ok: true, synced_count: synced.length, items: synced };
}

export async function provisionSellerRemoteMcpItem(params: {
  db: D1Database;
  env: RemoteMcpEnv;
  sellerId: string;
  orderId: string;
  itemId: string;
  sku: string;
  quantity: number;
  expiresAtUnix?: number | null;
  isTrial?: boolean;
  trialMaxCalls?: number | null;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): Promise<
  | {
      ok: true;
      deliverables: Array<{ unit_index: number; code_or_token: string; instructions: string; expires_at?: number | null }>;
    }
  | { ok: false; code: string; message: string }
> {
  if (!isValidRemoteMcpSku(params.sku)) {
    return { ok: false, code: 'INVALID_SKU', message: 'Product missing valid Remote MCP SKU' };
  }
  const idemKey = `${params.orderId}:${params.itemId}:provision`;
  const res = await invokeSellerRemoteMcpTool({
    db: params.db,
    env: params.env,
    sellerId: params.sellerId,
    toolName: 'mall_provision_item',
    args: {
      order_id: params.orderId,
      sku: params.sku,
      quantity: Math.max(1, Math.min(100, Math.floor(params.quantity || 1))),
      ...(params.expiresAtUnix ? { expires_at: params.expiresAtUnix } : {}),
      ...(params.isTrial ? { is_trial: true, trial_max_calls: Math.max(1, Math.floor(Number(params.trialMaxCalls || 3))) } : {}),
    },
    idempotencyKey: idemKey,
    orderId: params.orderId,
    fetchImpl: params.fetchImpl,
    skipDnsCheck: params.skipDnsCheck,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };

  const rawDeliv = Array.isArray(res.structuredContent?.deliverables) ? res.structuredContent.deliverables : [];
  const deliverables = rawDeliv
    .filter((d: any) => typeof d?.code_or_token === 'string' && d.code_or_token.trim().length > 0)
    .map((d: any, idx: number) => ({
      unit_index: Number.isInteger(d.unit_index) ? d.unit_index : idx,
      code_or_token: String(d.code_or_token).trim().slice(0, 1024),
      instructions: String(d.instructions || '').trim().slice(0, 1024),
      expires_at: d.expires_at ? Number(d.expires_at) : null,
    }));
  if (deliverables.length === 0) {
    return { ok: false, code: 'EMPTY_DELIVERABLES', message: 'Remote MCP returned empty deliverables' };
  }
  return { ok: true, deliverables };
}

export async function revokeSellerRemoteMcpItem(params: {
  db: D1Database;
  env: RemoteMcpEnv;
  sellerId: string;
  orderId: string;
  sku: string;
  reason?: string;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): Promise<{ ok: true; status: string; revoked_count: number } | { ok: false; code: string; message: string }> {
  const idemKey = `${params.orderId}:${params.sku}:revoke`;
  const res = await invokeSellerRemoteMcpTool({
    db: params.db,
    env: params.env,
    sellerId: params.sellerId,
    toolName: 'mall_revoke_item',
    args: {
      order_id: params.orderId,
      sku: params.sku,
      reason: params.reason || 'LEASE_EXPIRED',
    },
    idempotencyKey: idemKey,
    orderId: params.orderId,
    fetchImpl: params.fetchImpl,
    skipDnsCheck: params.skipDnsCheck,
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  return {
    ok: true,
    status: String(res.structuredContent?.status || 'REVOKED'),
    revoked_count: Math.max(0, Number(res.structuredContent?.revoked_count || 0)),
  };
}
