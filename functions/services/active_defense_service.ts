/**
 * Edge Active Security Defense Service (Zero-D1-Write Flood Shield + Canary Traps + 2-Way Warnings)
 *
 * Design invariants:
 * - Zero D1 reads/writes on normal traffic and on repeated trap floods inside the 10-minute cooldown window.
 * - Trusts ONLY `CF-Connecting-IP` (ISSUE-412: never trusts client-spoofable `X-Forwarded-For`).
 * - Uses Web Crypto `crypto.getRandomValues` for all Incident IDs (zero `Math.random()`).
 * - Separates low-signal Internet scanners (`/.env`, `/wp-login.php`) from high-signal internal canaries
 *   (`/api/admin/export-secrets`, `/api/internal/debug-env`, etc.) to eliminate Telegram alert fatigue.
 * - Never soft-bans `/api/health`, public storefront browsing, or requests with valid Admin master/sync keys.
 */
import { timingSafeEqualStr } from './security_utils';
import { getMarketplaceConfigStrict } from './marketplace_service';
import { escapeHtml, getEffectiveTelegramConfig, sendTelegramApiMessage } from './telegram_service';

export type SecurityDefenseCategory =
  | 'CANARY_TRAP'
  | 'ADMIN_MCP_ABUSE'
  | 'BUYER_MCP_STOCK_ABUSE'
  | 'WEBHOOK_SIGNATURE_PROBE'
  | 'SCANNER_SOFT_BAN';

export type SecurityDefenseSeverity = 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface ActiveDefenseEnv {
  DB?: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  [key: string]: unknown;
}

export interface SecurityWarningPayload {
  success: false;
  error: string;
  code: string;
  incident_id: string;
  action_required?: string;
}

interface StrikeEntry {
  count: number;
  windowStartMs: number;
}

interface SoftBanEntry {
  untilMs: number;
  reason: string;
  incidentId: string;
}

interface AlertCooldownEntry {
  lastSentMs: number;
  suppressedCount: number;
}

const STRIKE_WINDOW_MS = 10 * 60 * 1000;
const SCANNER_SOFT_BAN_MS = 15 * 60 * 1000;
const CANARY_SOFT_BAN_MS = 30 * 60 * 1000;
const DEFAULT_ALERT_COOLDOWN_MS = 10 * 60 * 1000;

const MAX_STRIKE_ENTRIES = 4000;
const MAX_SOFT_BAN_ENTRIES = 4000;
const MAX_COOLDOWN_ENTRIES = 2000;

const strikeStore = new Map<string, StrikeEntry>();
const softBanStore = new Map<string, SoftBanEntry>();
const alertCooldownStore = new Map<string, AlertCooldownEntry>();

export const ACTIVE_DEFENSE_DOTFILE_PREFIXES: readonly string[] = [
  '/.env',
  '/.git',
  '/.svn',
  '/.hg',
  '/.bzr',
  '/.aws',
  '/.ssh',
  '/.wrangler',
];

export const ACTIVE_DEFENSE_DOTFILE_EXACT = new Set<string>(['/.ds_store', '/thumbs.db']);

export const ACTIVE_DEFENSE_SCANNER_PREFIXES: readonly string[] = [
  '/wp-login.php',
  '/wp-admin',
  '/xmlrpc.php',
  '/phpmyadmin',
  '/phpinfo.php',
  '/cgi-bin/',
];

export const ACTIVE_DEFENSE_CANARY_PATHS = new Set<string>([
  '/api/admin/export-secrets',
  '/api/admin/db-dump',
  '/api/admin/backup.sql',
  '/api/internal/debug-env',
  '/api/internal/master-key',
]);

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

export function resetActiveDefenseStoresForTests(): void {
  strikeStore.clear();
  softBanStore.clear();
  alertCooldownStore.clear();
}

export function getActiveDefenseStoreMetricsForTests(): {
  strikes: number;
  softBans: number;
  alertCooldowns: number;
} {
  return {
    strikes: strikeStore.size,
    softBans: softBanStore.size,
    alertCooldowns: alertCooldownStore.size,
  };
}

export function generateSecurityIncidentId(nowMs = Date.now()): string {
  const datePart = new Date(nowMs).toISOString().slice(0, 10).replace(/-/g, '');
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `INC-${datePart}-${hex}`;
}

/**
 * Trusts strictly `CF-Connecting-IP` (never client-spoofable `X-Forwarded-For`).
 */
export function extractTrustedDefenseIp(request: Request): string {
  const cfIp = String(request.headers.get('CF-Connecting-IP') || '').trim();
  return cfIp ? cfIp.slice(0, 80) : 'unknown';
}

export function buildSecurityWarningPayload(params: {
  code: string;
  message: string;
  incidentId: string;
  actionRequired?: string;
}): SecurityWarningPayload {
  return {
    success: false,
    error: params.message,
    code: params.code,
    incident_id: params.incidentId,
    ...(params.actionRequired ? { action_required: params.actionRequired } : {}),
  };
}

function recordStrike(key: string, nowMs: number, windowMs = STRIKE_WINDOW_MS): number {
  const existing = strikeStore.get(key);
  if (!existing || nowMs - existing.windowStartMs > windowMs) {
    setBoundedMap(strikeStore, key, { count: 1, windowStartMs: nowMs }, MAX_STRIKE_ENTRIES);
    return 1;
  }
  const nextCount = existing.count + 1;
  setBoundedMap(
    strikeStore,
    key,
    { count: nextCount, windowStartMs: existing.windowStartMs },
    MAX_STRIKE_ENTRIES
  );
  return nextCount;
}

function applyEdgeSoftBan(ip: string, durationMs: number, reason: string, incidentId: string, nowMs: number): void {
  if (!ip || ip === 'unknown') return;
  const existing = softBanStore.get(ip);
  const untilMs = Math.max(existing?.untilMs || 0, nowMs + durationMs);
  setBoundedMap(softBanStore, ip, { untilMs, reason, incidentId }, MAX_SOFT_BAN_ENTRIES);
}

function hasValidAdminExemptionHeader(request: Request, env: ActiveDefenseEnv): boolean {
  const secrets = [
    String(env?.ADMIN_API_KEY || '').trim(),
    String(env?.ADMIN_SYNC_SECRET || '').trim(),
    String(env?.PINE_API_KEY || '').trim(),
    String(env?.MUSE_API_KEY || '').trim(),
  ].filter((s) => s.length >= 16);
  if (secrets.length === 0) return false;

  const authHeader = request.headers.get('Authorization') || '';
  const bearer = /^Bearer\s+/i.test(authHeader) ? authHeader.replace(/^Bearer\s+/i, '').trim() : '';
  const tokens = [
    bearer,
    String(request.headers.get('X-Sync-Key') || '').trim(),
    String(request.headers.get('x-admin-sync-key') || '').trim(),
    String(request.headers.get('X-Admin-Key') || '').trim(),
    String(request.headers.get('X-Api-Key') || '').trim(),
  ].filter(Boolean);

  for (const tok of tokens) {
    if (secrets.some((sec) => timingSafeEqualStr(sec, tok))) {
      return true;
    }
  }
  return false;
}

export function isDotfileProbePath(lowerPath: string): boolean {
  if (ACTIVE_DEFENSE_DOTFILE_EXACT.has(lowerPath)) return true;
  return ACTIVE_DEFENSE_DOTFILE_PREFIXES.some((pfx) => lowerPath.startsWith(pfx));
}

export function isScannerProbePath(lowerPath: string): boolean {
  return ACTIVE_DEFENSE_SCANNER_PREFIXES.some((pfx) => lowerPath.startsWith(pfx));
}

export function isCanaryTrapPath(lowerPath: string): boolean {
  return ACTIVE_DEFENSE_CANARY_PATHS.has(lowerPath);
}

export function isSoftBanProtectedPath(lowerPath: string): boolean {
  if (lowerPath === '/api/health') return false;
  if (isCanaryTrapPath(lowerPath) || isScannerProbePath(lowerPath) || isDotfileProbePath(lowerPath)) {
    return true;
  }
  return (
    lowerPath === '/api/auth/login' ||
    lowerPath === '/api/auth/register' ||
    lowerPath === '/api/auth/reset-password' ||
    lowerPath.startsWith('/api/auth/passkey/login/') ||
    lowerPath.startsWith('/api/mcp/')
  );
}

export interface DefenseEventReportResult {
  dispatched: boolean;
  reason: 'DISPATCHED' | 'BELOW_THRESHOLD' | 'COOLDOWN_ACTIVE';
  incidentId: string;
  suppressedCount: number;
  promise?: Promise<{ auditWritten: boolean; telegramSent: boolean; telegramReason?: string }>;
}

/**
 * Cooldown-gated security incident reporter.
 * Requests within the 10-minute per-(IP, category) RAM cooldown consume ZERO D1 reads/writes and ZERO Telegram API calls.
 */
export function reportSecurityDefenseEvent(
  env: ActiveDefenseEnv,
  ctx: { waitUntil?: (p: Promise<unknown>) => void } | undefined,
  request: Request,
  event: {
    category: SecurityDefenseCategory;
    severity: SecurityDefenseSeverity;
    pathname: string;
    detail: string;
    incidentId?: string;
    threshold?: number;
    cooldownMs?: number;
    sendTelegram?: boolean;
    writeAuditLog?: boolean;
    /** When true, strictly avoids ALL D1 reads/writes (uses Cloudflare env Telegram vars only). */
    zeroDb?: boolean;
    nowMs?: number;
  }
): DefenseEventReportResult {
  const nowMs = event.nowMs ?? Date.now();
  const incidentId = event.incidentId || generateSecurityIncidentId(nowMs);
  const ip = extractTrustedDefenseIp(request);
  const threshold = Math.max(1, Math.floor(event.threshold ?? 1));
  const cooldownMs = Math.max(1000, Math.floor(event.cooldownMs ?? DEFAULT_ALERT_COOLDOWN_MS));

  if (threshold > 1) {
    const strikeKey = `evt:${ip}:${event.category}`;
    const count = recordStrike(strikeKey, nowMs, STRIKE_WINDOW_MS);
    if (count < threshold) {
      return {
        dispatched: false,
        reason: 'BELOW_THRESHOLD',
        incidentId,
        suppressedCount: 0,
      };
    }
  }

  const cooldownKey = `${ip}:${event.category}`;
  const existingCd = alertCooldownStore.get(cooldownKey);
  if (existingCd && nowMs - existingCd.lastSentMs < cooldownMs) {
    const nextSuppressed = existingCd.suppressedCount + 1;
    setBoundedMap(
      alertCooldownStore,
      cooldownKey,
      { lastSentMs: existingCd.lastSentMs, suppressedCount: nextSuppressed },
      MAX_COOLDOWN_ENTRIES
    );
    return {
      dispatched: false,
      reason: 'COOLDOWN_ACTIVE',
      incidentId,
      suppressedCount: nextSuppressed,
    };
  }

  const prevSuppressed = existingCd?.suppressedCount || 0;
  setBoundedMap(
    alertCooldownStore,
    cooldownKey,
    { lastSentMs: nowMs, suppressedCount: 0 },
    MAX_COOLDOWN_ENTRIES
  );

  const country = String((request as unknown as { cf?: { country?: string } })?.cf?.country || 'XX').slice(0, 8);
  const userAgent = String(request.headers.get('User-Agent') || 'unknown').slice(0, 140);
  const safePath = String(event.pathname || '/').slice(0, 160);
  const safeDetail = String(event.detail || '').slice(0, 260);

  const work = (async (): Promise<{ auditWritten: boolean; telegramSent: boolean; telegramReason?: string }> => {
    let auditWritten = false;
    let telegramSent = false;
    let telegramReason: string | undefined;

    if (!event.zeroDb && event.writeAuditLog !== false && env?.DB) {
      try {
        const logId = `sec_def_${incidentId.toLowerCase()}`;
        const dbSeverity: 'INFO' | 'WARN' | 'CRITICAL' =
          event.severity === 'CRITICAL' ? 'CRITICAL' : event.severity === 'HIGH' ? 'WARN' : 'INFO';
        await env.DB
          .prepare(
            `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, ip_address, details, created_at)
             VALUES (?, 'ACTIVE_DEFENSE', '', ?, ?, ?, ?, ?, datetime('now'))`
          )
          .bind(
            logId,
            event.category,
            safePath,
            dbSeverity,
            ip,
            JSON.stringify({
              incident_id: incidentId,
              country,
              user_agent: userAgent,
              detail: safeDetail,
              suppressed_since_last: prevSuppressed,
            })
          )
          .run();
        auditWritten = true;
      } catch {
        auditWritten = false;
      }
    }

    if (event.sendTelegram !== false) {
      try {
        let tgEnabled = true;
        if (!event.zeroDb && env?.DB) {
          const cfgRead = await getMarketplaceConfigStrict(env.DB);
          if (cfgRead.ok && cfgRead.status === 'OK' && cfgRead.config.active_defense_telegram_alerts_enabled === false) {
            tgEnabled = false;
          }
        }
        if (!tgEnabled) {
          telegramReason = 'ALERTS_DISABLED_BY_ADMIN';
        } else {
          const tgCfg = event.zeroDb
            ? {
                bot_token: String(env?.TELEGRAM_BOT_TOKEN || '').trim(),
                admin_chat_id: String(env?.TELEGRAM_ADMIN_CHAT_ID || '').trim(),
              }
            : await getEffectiveTelegramConfig(env);
          if (!tgCfg.bot_token || !tgCfg.admin_chat_id) {
            telegramReason = 'TELEGRAM_NOT_CONFIGURED';
          } else {
            const suppressedLine =
              prevSuppressed > 0 ? `\n<b>Suppressed in prior window:</b> ${prevSuppressed}` : '';
            const text =
              `<b>[SECURITY ALERT - ${escapeHtml(event.severity)}]</b>\n` +
              `<b>Category:</b> <code>${escapeHtml(event.category)}</code>\n` +
              `<b>Incident ID:</b> <code>${escapeHtml(incidentId)}</code>\n` +
              `<b>IP / Country:</b> <code>${escapeHtml(ip)}</code> (${escapeHtml(country)})\n` +
              `<b>Path:</b> <code>${escapeHtml(safePath)}</code>\n` +
              `<b>Detail:</b> ${escapeHtml(safeDetail)}${suppressedLine}`;
            const sendRes = await sendTelegramApiMessage(tgCfg.bot_token, tgCfg.admin_chat_id, text, {
              parse_mode: 'HTML',
              disable_web_page_preview: true,
            });
            telegramSent = Boolean(sendRes?.ok);
            telegramReason = sendRes?.ok ? 'SENT' : String(sendRes?.error || 'SEND_FAILED');
          }
        }
      } catch (err: unknown) {
        telegramReason = err instanceof Error ? err.message : 'TELEGRAM_ERROR';
      }
    }

    return { auditWritten, telegramSent, telegramReason };
  })();

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(work);
  }

  return {
    dispatched: true,
    reason: 'DISPATCHED',
    incidentId,
    suppressedCount: prevSuppressed,
    promise: work,
  };
}

/**
 * Primary Edge Active Defense gate invoked at the start of `functions/_worker.ts`.
 * Returns a blocking Response when triggered, or `null` to continue normal routing.
 */
export async function evaluateEdgeActiveDefense(
  request: Request,
  env: ActiveDefenseEnv,
  ctx: { waitUntil?: (p: Promise<unknown>) => void } | undefined,
  pathname: string,
  method: string,
  nowMs = Date.now()
): Promise<Response | null> {
  if (method === 'OPTIONS') return null;

  const lowerPath = String(pathname || '/').toLowerCase();
  if (lowerPath === '/api/health') return null;

  const ip = extractTrustedDefenseIp(request);
  const adminExempt = hasValidAdminExemptionHeader(request, env);

  // 1. Enforce active RAM Edge soft-ban on sensitive routes (0 D1 reads/writes)
  if (ip !== 'unknown' && !adminExempt && isSoftBanProtectedPath(lowerPath)) {
    const activeBan = softBanStore.get(ip);
    if (activeBan) {
      if (activeBan.untilMs > nowMs) {
        const retryAfterSec = Math.max(1, Math.ceil((activeBan.untilMs - nowMs) / 1000));
        return new Response(
          JSON.stringify(
            buildSecurityWarningPayload({
              code: 'EDGE_IP_SOFT_BANNED',
              message:
                'Temporary access restriction active due to suspicious probe activity. Stop retrying and contact support with the incident_id if this is in error.',
              incidentId: activeBan.incidentId,
              actionRequired: 'STOP_IMMEDIATELY',
            })
          ),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Retry-After': String(retryAfterSec),
              'X-Security-Incident-Id': activeBan.incidentId,
              'X-Content-Type-Options': 'nosniff',
              'Cache-Control': 'no-store',
            },
          }
        );
      }
      softBanStore.delete(ip);
    }
  }

  // 2. Low-signal sensitive dotfile probes: keep 404 Not Found + RAM strike counter (0 D1 write, 0 Telegram spam)
  if (isDotfileProbePath(lowerPath)) {
    if (ip !== 'unknown' && !adminExempt) {
      const strikes = recordStrike(`trap:${ip}`, nowMs);
      if (strikes >= 3) {
        const banIncident = generateSecurityIncidentId(nowMs);
        applyEdgeSoftBan(ip, SCANNER_SOFT_BAN_MS, 'REPEATED_DOTFILE_PROBE', banIncident, nowMs);
      }
    }
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }

  // 3. Low-signal CMS/scanner probes: neutral 403 + incident_id + RAM strike soft-ban (0 D1 write, 0 Telegram spam)
  if (isScannerProbePath(lowerPath)) {
    const incidentId = generateSecurityIncidentId(nowMs);
    if (ip !== 'unknown' && !adminExempt) {
      const strikes = recordStrike(`trap:${ip}`, nowMs);
      if (strikes >= 3) {
        applyEdgeSoftBan(ip, SCANNER_SOFT_BAN_MS, 'REPEATED_SCANNER_PROBE', incidentId, nowMs);
      }
    }
    return new Response(
      JSON.stringify(
        buildSecurityWarningPayload({
          code: 'SECURITY_POLICY_BLOCKED',
          message: 'Unauthorized access attempt detected. Request metadata and IP have been logged.',
          incidentId,
          actionRequired: 'STOP_IMMEDIATELY',
        })
      ),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Security-Incident-Id': incidentId,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  // 4. High-signal internal canary traps: 403 + 30m RAM soft-ban + 10m cooldown-gated audit & Telegram Admin alert
  if (isCanaryTrapPath(lowerPath)) {
    const incidentId = generateSecurityIncidentId(nowMs);
    if (ip !== 'unknown' && !adminExempt) {
      applyEdgeSoftBan(ip, CANARY_SOFT_BAN_MS, 'CANARY_TRAP', incidentId, nowMs);
    }
    reportSecurityDefenseEvent(env, ctx, request, {
      category: 'CANARY_TRAP',
      severity: 'CRITICAL',
      pathname: lowerPath,
      detail: `High-signal internal canary route touched (${method} ${lowerPath})`,
      incidentId,
      threshold: 1,
      sendTelegram: true,
      writeAuditLog: true,
      nowMs,
    });
    return new Response(
      JSON.stringify(
        buildSecurityWarningPayload({
          code: 'SECURITY_CANARY_TRIGGERED',
          message:
            'Unauthorized access attempt detected on a restricted security trap. Request metadata and IP have been logged.',
          incidentId,
          actionRequired: 'STOP_IMMEDIATELY',
        })
      ),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'X-Security-Incident-Id': incidentId,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  return null;
}
