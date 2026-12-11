/**
 * D1 Billing Guard & Kill Switch Service (Nhóm 2)
 *
 * Monitors Cloudflare account-wide D1 rowsRead usage via GraphQL Analytics API,
 * persists switch state in dedicated KV (`D1_GUARD_KV`), logs state transitions to D1
 * `security_logs`, sends Telegram alerts, and serves fail-safe 503 maintenance responses
 * at the Edge before any D1 query executes.
 */
import { logAdminAudit } from './d1_service';
import { sendTelegramMessageDetailed } from './telegram_service';

export const D1_GUARD_STATE_KEY = 'd1_kill_switch_v1';
export const D1_GUARD_CONFIG_KEY = 'd1_guard_config_v1';
export const D1_GUARD_ALERT_STATE_KEY = 'd1_guard_alert_state_v1';
export const D1_HEALTH_MONITOR_STATE_KEY = 'd1_health_monitor_state_v1';

export const DEFAULT_WARN_ROWS_READ = 5_000_000_000;
export const DEFAULT_TRIP_ROWS_READ = 20_000_000_000;
export const DEFAULT_BILLING_CYCLE_DAY = 1;

export type D1GuardMode = 'AUTO' | 'FORCE_ON' | 'FORCE_OFF';

export interface D1GuardConfig {
  enabled: boolean;
  mode: D1GuardMode;
  warn_rows_read: number;
  trip_rows_read: number;
  billing_cycle_day: number;
  updated_at: string;
  updated_by?: string;
}

export interface D1KillSwitchState {
  active: boolean;
  mode: D1GuardMode;
  reason: string;
  rows_read: number;
  rows_written: number;
  warn_rows_read: number;
  trip_rows_read: number;
  billing_period_start: string;
  checked_at: string;
  tripped_at?: string | null;
  recovered_at?: string | null;
  last_error?: string | null;
}

export interface D1GuardAlertState {
  last_warn_period: string | null;
  last_warn_at: string | null;
}

export interface D1HealthMonitorState {
  consecutive_failures: number;
  alert_sent: boolean;
  last_checked_at: string;
  last_status_summary: string;
}

export interface D1GuardEnv {
  DB?: D1Database;
  D1_GUARD_KV?: KVNamespace;
  CF_ANALYTICS_API_TOKEN?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_GROUP_ID?: string;
  SHOP_ORIGIN?: string;
  ADMIN_ORIGIN?: string;
}

export const DEFAULT_D1_GUARD_CONFIG: D1GuardConfig = {
  enabled: true,
  mode: 'AUTO',
  warn_rows_read: DEFAULT_WARN_ROWS_READ,
  trip_rows_read: DEFAULT_TRIP_ROWS_READ,
  billing_cycle_day: DEFAULT_BILLING_CYCLE_DAY,
  updated_at: '2026-12-11T00:00:00.000Z',
  updated_by: 'system_default',
};

// Isolate-level short TTL cache (avoids repeated KV hops on hot edge paths)
let isolateKillSwitchCache: {
  kvRef: KVNamespace | null;
  state: D1KillSwitchState;
  expiresAt: number;
} | null = null;

export function invalidateKillSwitchIsolateCache(): void {
  isolateKillSwitchCache = null;
}

export function computeBillingPeriodStart(now: Date, cycleDayRaw: number): string {
  const cycleDay = Math.min(28, Math.max(1, Math.floor(Number(cycleDayRaw) || 1)));
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth(); // 0-indexed
  if (now.getUTCDate() < cycleDay) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
  }
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(cycleDay).padStart(2, '0')}`;
}

export function normalizeD1GuardConfig(raw: any): D1GuardConfig {
  const modeRaw = String(raw?.mode || 'AUTO').toUpperCase().trim();
  const mode: D1GuardMode =
    modeRaw === 'FORCE_ON' || modeRaw === 'FORCE_OFF' ? modeRaw : 'AUTO';
  const warnRaw = Number(raw?.warn_rows_read);
  const tripRaw = Number(raw?.trip_rows_read);
  const cycleRaw = Number(raw?.billing_cycle_day);

  const warn_rows_read =
    Number.isFinite(warnRaw) && warnRaw >= 0 ? Math.floor(warnRaw) : DEFAULT_WARN_ROWS_READ;
  const trip_rows_read =
    Number.isFinite(tripRaw) && tripRaw >= 100
      ? Math.max(warn_rows_read, Math.floor(tripRaw))
      : Math.max(warn_rows_read, DEFAULT_TRIP_ROWS_READ);
  const billing_cycle_day =
    Number.isInteger(cycleRaw) && cycleRaw >= 1 && cycleRaw <= 28
      ? cycleRaw
      : DEFAULT_BILLING_CYCLE_DAY;

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : true,
    mode,
    warn_rows_read,
    trip_rows_read,
    billing_cycle_day,
    updated_at:
      typeof raw?.updated_at === 'string' && raw.updated_at.trim()
        ? raw.updated_at.trim()
        : DEFAULT_D1_GUARD_CONFIG.updated_at,
    updated_by:
      typeof raw?.updated_by === 'string' && raw.updated_by.trim()
        ? raw.updated_by.trim()
        : undefined,
  };
}

export function normalizeKillSwitchState(
  raw: any,
  config: D1GuardConfig
): D1KillSwitchState {
  const modeRaw = String(raw?.mode || config.mode).toUpperCase().trim();
  const mode: D1GuardMode =
    modeRaw === 'FORCE_ON' || modeRaw === 'FORCE_OFF' ? modeRaw : 'AUTO';
  return {
    active: Boolean(raw?.active),
    mode,
    reason: typeof raw?.reason === 'string' && raw.reason ? raw.reason : 'STANDBY',
    rows_read: Number.isFinite(Number(raw?.rows_read)) ? Number(raw.rows_read) : 0,
    rows_written: Number.isFinite(Number(raw?.rows_written)) ? Number(raw.rows_written) : 0,
    warn_rows_read: Number.isFinite(Number(raw?.warn_rows_read))
      ? Number(raw.warn_rows_read)
      : config.warn_rows_read,
    trip_rows_read: Number.isFinite(Number(raw?.trip_rows_read))
      ? Number(raw.trip_rows_read)
      : config.trip_rows_read,
    billing_period_start:
      typeof raw?.billing_period_start === 'string' && raw.billing_period_start
        ? raw.billing_period_start
        : computeBillingPeriodStart(new Date(), config.billing_cycle_day),
    checked_at:
      typeof raw?.checked_at === 'string' && raw.checked_at
        ? raw.checked_at
        : new Date().toISOString(),
    tripped_at: raw?.tripped_at || null,
    recovered_at: raw?.recovered_at || null,
    last_error: raw?.last_error || null,
  };
}

export async function getD1GuardConfig(kv?: KVNamespace | null): Promise<D1GuardConfig> {
  if (!kv) return { ...DEFAULT_D1_GUARD_CONFIG };
  try {
    const raw = await kv.get(D1_GUARD_CONFIG_KEY, 'json');
    if (!raw) return { ...DEFAULT_D1_GUARD_CONFIG };
    return normalizeD1GuardConfig(raw);
  } catch {
    return { ...DEFAULT_D1_GUARD_CONFIG };
  }
}

export async function saveD1GuardConfig(
  kv: KVNamespace,
  config: D1GuardConfig
): Promise<void> {
  await kv.put(D1_GUARD_CONFIG_KEY, JSON.stringify(normalizeD1GuardConfig(config)));
}

export async function getD1KillSwitchState(
  kv?: KVNamespace | null,
  config?: D1GuardConfig
): Promise<D1KillSwitchState> {
  const cfg = config || { ...DEFAULT_D1_GUARD_CONFIG };
  if (!kv) {
    return normalizeKillSwitchState({ active: false, reason: 'KV_NOT_BOUND' }, cfg);
  }
  try {
    const raw = await kv.get(D1_GUARD_STATE_KEY, 'json');
    if (!raw) {
      return normalizeKillSwitchState({ active: false, reason: 'STANDBY_UNINITIALIZED' }, cfg);
    }
    return normalizeKillSwitchState(raw, cfg);
  } catch (err: any) {
    return normalizeKillSwitchState(
      { active: false, reason: 'KV_READ_ERROR', last_error: err?.message || 'KV read error' },
      cfg
    );
  }
}

export async function saveD1KillSwitchState(
  kv: KVNamespace,
  state: D1KillSwitchState
): Promise<void> {
  await kv.put(D1_GUARD_STATE_KEY, JSON.stringify(state));
  isolateKillSwitchCache = {
    kvRef: kv,
    state,
    expiresAt: Date.now() + 15_000,
  };
}

export async function readCachedKillSwitchState(
  kv?: KVNamespace | null,
  ttlMs = 15_000
): Promise<D1KillSwitchState> {
  if (!kv) {
    return normalizeKillSwitchState({ active: false, reason: 'KV_NOT_BOUND' }, DEFAULT_D1_GUARD_CONFIG);
  }
  const now = Date.now();
  if (
    isolateKillSwitchCache &&
    isolateKillSwitchCache.kvRef === kv &&
    now < isolateKillSwitchCache.expiresAt
  ) {
    return isolateKillSwitchCache.state;
  }
  try {
    const raw = await kv.get(D1_GUARD_STATE_KEY, 'json');
    const state = normalizeKillSwitchState(raw || { active: false, reason: 'STANDBY' }, DEFAULT_D1_GUARD_CONFIG);
    isolateKillSwitchCache = {
      kvRef: kv,
      state,
      expiresAt: now + ttlMs,
    };
    return state;
  } catch (err: any) {
    // Fail-open ONLY on KV transport error so transient KV hiccup does not take down the store,
    // while keeping zero caching for error states.
    return normalizeKillSwitchState(
      { active: false, reason: 'KV_READ_ERROR', last_error: err?.message || 'KV read failed' },
      DEFAULT_D1_GUARD_CONFIG
    );
  }
}

export async function fetchAccountD1RowsRead(
  accountId: string,
  apiToken: string,
  dateGeq: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ rowsRead: number; rowsWritten: number; groups: number }> {
  if (!accountId || !apiToken) {
    throw new Error('Missing CF_ACCOUNT_ID or CF_ANALYTICS_API_TOKEN');
  }
  const query = `
    query ($accountTag: string!, $dateGeq: string!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $dateGeq }) {
            sum {
              rowsRead
              rowsWritten
            }
          }
        }
      }
    }
  `;
  const res = await fetchImpl('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query,
      variables: { accountTag: accountId, dateGeq },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    throw new Error(`Cloudflare GraphQL HTTP ${res.status}`);
  }
  const json: any = await res.json();
  if (Array.isArray(json?.errors) && json.errors.length > 0) {
    throw new Error(`GraphQL error: ${json.errors.map((e: any) => e?.message || 'unknown').join('; ')}`);
  }
  const groups = json?.data?.viewer?.accounts?.[0]?.d1AnalyticsAdaptiveGroups;
  if (!Array.isArray(groups)) {
    throw new Error('GraphQL response missing d1AnalyticsAdaptiveGroups');
  }
  let rowsRead = 0;
  let rowsWritten = 0;
  for (const g of groups) {
    rowsRead += Number(g?.sum?.rowsRead || 0);
    rowsWritten += Number(g?.sum?.rowsWritten || 0);
  }
  return { rowsRead, rowsWritten, groups: groups.length };
}

export async function sendD1GuardTelegramAlert(
  env: D1GuardEnv,
  htmlMessage: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ sent: boolean; reason?: string }> {
  try {
    const botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = String(env.TELEGRAM_ADMIN_CHAT_ID || env.TELEGRAM_GROUP_ID || '').trim();
    if (botToken && chatId) {
      const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: htmlMessage,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        return { sent: false, reason: `HTTP_${res.status}` };
      }
      return { sent: true };
    }
    if (env.DB && fetchImpl === fetch) {
      const res = await sendTelegramMessageDetailed(env as any, htmlMessage);
      return res.ok ? { sent: true } : { sent: false, reason: res.error || 'TELEGRAM_NOT_CONFIGURED' };
    }
    return { sent: false, reason: 'TELEGRAM_NOT_CONFIGURED' };
  } catch (err: any) {
    return { sent: false, reason: err?.message || 'TELEGRAM_REQUEST_FAILED' };
  }
}

export function formatD1GuardAlertHtml(params: {
  event: 'TRIPPED' | 'RECOVERED' | 'WARN' | 'MANUAL_ON' | 'MANUAL_OFF';
  rowsRead: number;
  warnThreshold: number;
  tripThreshold: number;
  periodStart: string;
  checkedAt: string;
  reason: string;
}): string {
  const titleMap: Record<string, string> = {
    TRIPPED: '🚨 <b>[D1 KILL SWITCH BẬT / TRIPPED — 503]</b>',
    MANUAL_ON: '🛑 <b>[D1 KILL SWITCH BẬT TAY / FORCE_ON — 503]</b>',
    RECOVERED: '✅ <b>[D1 KILL SWITCH TỰ TẮT / RECOVERED]</b>',
    MANUAL_OFF: '🟢 <b>[D1 KILL SWITCH TẮT TAY / FORCE_OFF]</b>',
    WARN: '⚠️ <b>[CẢNH BÁO NGƯỠNG D1 ROWS READ]</b>',
  };
  return `${titleMap[params.event] || titleMap.WARN}
📊 <b>Rows read kỳ này:</b> <code>${params.rowsRead.toLocaleString('en-US')}</code>
🎯 <b>Ngưỡng cảnh báo / ngắt:</b> <code>${params.warnThreshold.toLocaleString('en-US')}</code> / <code>${params.tripThreshold.toLocaleString('en-US')}</code>
📅 <b>Chu kỳ từ (UTC):</b> <code>${params.periodStart}</code>
🧭 <b>Lý do:</b> <code>${params.reason}</code>
⏰ <b>Thời điểm (UTC):</b> <code>${params.checkedAt}</code>`;
}

export async function recordD1GuardAuditLog(
  db: D1Database | undefined,
  params: {
    action: 'D1_KILL_SWITCH_TRIPPED' | 'D1_KILL_SWITCH_RECOVERED' | 'D1_KILL_SWITCH_WARN' | 'ADMIN_UPDATE_D1_GUARD_CONFIG';
    actorName?: string;
    actorEmail?: string;
    ipAddress?: string;
    details: Record<string, any>;
  }
): Promise<void> {
  if (!db) return;
  await logAdminAudit(db, {
    actorName: params.actorName || 'd1-billing-guard',
    actorEmail: params.actorEmail || 'cron@universal-mall',
    action: params.action,
    targetId: D1_GUARD_STATE_KEY,
    severity:
      params.action === 'D1_KILL_SWITCH_TRIPPED'
        ? 'CRITICAL'
        : params.action === 'D1_KILL_SWITCH_WARN'
          ? 'WARN'
          : 'INFO',
    ipAddress: params.ipAddress || 'cloudflare-cron',
    details: params.details,
  });
}

export interface EvaluateD1GuardResult {
  ok: boolean;
  config: D1GuardConfig;
  previousState: D1KillSwitchState;
  state: D1KillSwitchState;
  transitioned: 'TRIPPED' | 'RECOVERED' | 'NONE';
  warnTriggered: boolean;
  telegram: { sent: boolean; reason?: string } | null;
  analyticsError?: string;
}

export async function evaluateAndApplyD1Guard(
  env: D1GuardEnv,
  opts?: {
    trigger?: string;
    now?: Date;
    fetchImpl?: typeof fetch;
    actorName?: string;
    actorEmail?: string;
  }
): Promise<EvaluateD1GuardResult> {
  if (!env.D1_GUARD_KV) {
    throw new Error('D1_GUARD_KV binding is required');
  }
  const fetchImpl = opts?.fetchImpl || fetch;
  const now = opts?.now || new Date();
  const checkedAt = now.toISOString();
  const config = await getD1GuardConfig(env.D1_GUARD_KV);
  const previousState = await getD1KillSwitchState(env.D1_GUARD_KV, config);
  const periodStart = computeBillingPeriodStart(now, config.billing_cycle_day);

  let rowsRead = previousState.rows_read;
  let rowsWritten = previousState.rows_written || 0;
  let analyticsError: string | undefined;

  const accountId = String(env.CF_ACCOUNT_ID || '').trim();
  const apiToken = String(env.CF_ANALYTICS_API_TOKEN || env.CLOUDFLARE_API_TOKEN || '').trim();

  if (accountId && apiToken) {
    try {
      const usage = await fetchAccountD1RowsRead(accountId, apiToken, periodStart, fetchImpl);
      rowsRead = usage.rowsRead;
      rowsWritten = usage.rowsWritten;
    } catch (err: any) {
      analyticsError = err?.message || 'Analytics query failed';
    }
  } else if (config.mode === 'AUTO' && config.enabled) {
    analyticsError = 'Missing CF_ACCOUNT_ID or CF_ANALYTICS_API_TOKEN';
  }

  let nextActive = previousState.active;
  let reason = previousState.reason;

  if (!config.enabled) {
    nextActive = false;
    reason = 'GUARD_DISABLED';
  } else if (config.mode === 'FORCE_OFF') {
    nextActive = false;
    reason = 'MANUAL_FORCE_OFF';
  } else if (config.mode === 'FORCE_ON') {
    nextActive = true;
    reason = 'MANUAL_FORCE_ON';
  } else if (analyticsError) {
    // Preserve previous state cleanly when analytics cannot be fetched
    reason = previousState.active ? 'TRIPPED_ANALYTICS_UNAVAILABLE' : 'STANDBY_ANALYTICS_ERROR';
  } else if (rowsRead >= config.trip_rows_read) {
    nextActive = true;
    reason = 'THRESHOLD_EXCEEDED';
  } else {
    nextActive = false;
    reason = rowsRead >= config.warn_rows_read ? 'WARNING_BELOW_TRIP' : 'OK_BELOW_THRESHOLD';
  }

  const transitioned: 'TRIPPED' | 'RECOVERED' | 'NONE' =
    !previousState.active && nextActive
      ? 'TRIPPED'
      : previousState.active && !nextActive
        ? 'RECOVERED'
        : 'NONE';

  const nextState: D1KillSwitchState = {
    active: nextActive,
    mode: config.mode,
    reason,
    rows_read: rowsRead,
    rows_written: rowsWritten,
    warn_rows_read: config.warn_rows_read,
    trip_rows_read: config.trip_rows_read,
    billing_period_start: periodStart,
    checked_at: checkedAt,
    tripped_at:
      transitioned === 'TRIPPED'
        ? checkedAt
        : nextActive
          ? previousState.tripped_at || checkedAt
          : previousState.tripped_at || null,
    recovered_at:
      transitioned === 'RECOVERED' ? checkedAt : previousState.recovered_at || null,
    last_error: analyticsError || null,
  };

  await saveD1KillSwitchState(env.D1_GUARD_KV, nextState);

  let telegram: { sent: boolean; reason?: string } | null = null;
  let warnTriggered = false;

  if (transitioned === 'TRIPPED' || transitioned === 'RECOVERED') {
    const tgEvent =
      transitioned === 'TRIPPED'
        ? config.mode === 'FORCE_ON'
          ? 'MANUAL_ON'
          : 'TRIPPED'
        : config.mode === 'FORCE_OFF' || !config.enabled
          ? 'MANUAL_OFF'
          : 'RECOVERED';
    telegram = await sendD1GuardTelegramAlert(
      env,
      formatD1GuardAlertHtml({
        event: tgEvent,
        rowsRead,
        warnThreshold: config.warn_rows_read,
        tripThreshold: config.trip_rows_read,
        periodStart,
        checkedAt,
        reason,
      }),
      fetchImpl
    );
    await recordD1GuardAuditLog(env.DB, {
      action: transitioned === 'TRIPPED' ? 'D1_KILL_SWITCH_TRIPPED' : 'D1_KILL_SWITCH_RECOVERED',
      actorName: opts?.actorName || 'd1-billing-guard',
      actorEmail: opts?.actorEmail || 'cron@universal-mall',
      ipAddress: opts?.trigger === 'manual_run_now' ? 'admin-run-now' : 'cloudflare-cron',
      details: {
        trigger: opts?.trigger || 'cron',
        previous_active: previousState.active,
        next_active: nextActive,
        rows_read: rowsRead,
        rows_written: rowsWritten,
        warn_rows_read: config.warn_rows_read,
        trip_rows_read: config.trip_rows_read,
        billing_period_start: periodStart,
        mode: config.mode,
        reason,
        checked_at: checkedAt,
        telegram_result: telegram,
      },
    });
  } else if (
    !analyticsError &&
    config.enabled &&
    config.mode === 'AUTO' &&
    !nextActive &&
    rowsRead >= config.warn_rows_read
  ) {
    let alertState: D1GuardAlertState = { last_warn_period: null, last_warn_at: null };
    try {
      const rawAlert = await env.D1_GUARD_KV.get(D1_GUARD_ALERT_STATE_KEY, 'json');
      if (rawAlert && typeof rawAlert === 'object') {
        alertState = rawAlert as D1GuardAlertState;
      }
    } catch {
      // ignore alert state read error
    }
    if (alertState.last_warn_period !== periodStart) {
      warnTriggered = true;
      await env.D1_GUARD_KV.put(
        D1_GUARD_ALERT_STATE_KEY,
        JSON.stringify({ last_warn_period: periodStart, last_warn_at: checkedAt })
      );
      telegram = await sendD1GuardTelegramAlert(
        env,
        formatD1GuardAlertHtml({
          event: 'WARN',
          rowsRead,
          warnThreshold: config.warn_rows_read,
          tripThreshold: config.trip_rows_read,
          periodStart,
          checkedAt,
          reason,
        }),
        fetchImpl
      );
      await recordD1GuardAuditLog(env.DB, {
        action: 'D1_KILL_SWITCH_WARN',
        actorName: opts?.actorName || 'd1-billing-guard',
        actorEmail: opts?.actorEmail || 'cron@universal-mall',
        details: {
          trigger: opts?.trigger || 'cron',
          rows_read: rowsRead,
          warn_rows_read: config.warn_rows_read,
          trip_rows_read: config.trip_rows_read,
          billing_period_start: periodStart,
          checked_at: checkedAt,
          telegram_result: telegram,
        },
      });
    }
  }

  return {
    ok: !analyticsError,
    config,
    previousState,
    state: nextState,
    transitioned,
    warnTriggered,
    telegram,
    ...(analyticsError ? { analyticsError } : {}),
  };
}

export function isKillSwitchExemptRequest(url: URL, method: string): boolean {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'OPTIONS') return true;
  const host = url.hostname.toLowerCase();
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const lowerPath = pathname.toLowerCase();

  // Never block health endpoint or Admin host / Admin UI / Admin API / Auth routes
  if (lowerPath === '/api/health') return true;
  if (
    host === 'admin-universal-mall.pages.dev' ||
    host.endsWith('.admin-universal-mall.pages.dev') ||
    host.startsWith('admin.') ||
    host.startsWith('admin-')
  ) {
    return true;
  }
  if (
    lowerPath === '/admin' ||
    lowerPath.startsWith('/admin/') ||
    lowerPath === '/vi/admin' ||
    lowerPath.startsWith('/vi/admin/') ||
    lowerPath === '/en/admin' ||
    lowerPath.startsWith('/en/admin/') ||
    lowerPath.startsWith('/api/admin/') ||
    lowerPath.startsWith('/api/auth/')
  ) {
    return true;
  }

  // Never block static assets needed to render Admin SPA or maintenance assets
  if (
    lowerPath.startsWith('/assets/') ||
    lowerPath.startsWith('/icons/') ||
    lowerPath.startsWith('/game_icons/') ||
    lowerPath === '/favicon.ico' ||
    lowerPath === '/favicon.svg' ||
    lowerPath === '/robots.txt' ||
    lowerPath === '/sw.js' ||
    /\.(js|mjs|css|svg|png|jpg|jpeg|webp|gif|ico|woff2?|ttf|eot|map)$/i.test(lowerPath)
  ) {
    return true;
  }

  return false;
}

export function buildKillSwitch503Response(request: Request, state: D1KillSwitchState): Response {
  const url = new URL(request.url);
  const lowerPath = url.pathname.toLowerCase();
  const baseHeaders: Record<string, string> = {
    'Retry-After': '900',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'CDN-Cache-Control': 'no-store',
    'X-D1-Kill-Switch': 'active',
    'X-Content-Type-Options': 'nosniff',
  };

  if (lowerPath.startsWith('/api/')) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'D1_BILLING_KILL_SWITCH_ACTIVE',
        error: 'Hệ thống đang tạm bảo trì để bảo vệ hạn mức cơ sở dữ liệu.',
        message: 'Hệ thống đang tạm bảo trì để bảo vệ hạn mức cơ sở dữ liệu. Vui lòng thử lại sau ít phút.',
        message_en: 'Service is temporarily in maintenance mode to protect database capacity. Please try again shortly.',
        retry_after_seconds: 900,
        kill_switch: {
          active: true,
          mode: state.mode,
          reason: state.reason,
          billing_period_start: state.billing_period_start,
          checked_at: state.checked_at,
        },
      }),
      {
        status: 503,
        headers: {
          ...baseHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Api-Key, X-Admin-Key, X-Sync-Key',
        },
      }
    );
  }

  const isEn = lowerPath === '/en' || lowerPath.startsWith('/en/');
  const title = isEn
    ? 'Scheduled Capacity Protection Maintenance | Universal Mall'
    : 'Bảo Trì Bảo Vệ Hệ Thống | Universal Mall';
  const heading = isEn
    ? 'Temporary Maintenance Mode / Bảo Trì Tạm Thời'
    : 'Hệ Thống Đang Bảo Trì Tạm Thời / Temporary Maintenance';
  const bodyVi =
    'Hệ thống đang tạm ngưng truy cập cơ sở dữ liệu tự động để đảm bảo an toàn vận hành và hạn mức máy chủ. Trang quản trị vẫn hoạt động bình thường.';
  const bodyEn =
    'Database access is temporarily paused under automated capacity protection. The Admin console remains available; please check back in a few minutes.';

  const html = `<!doctype html>
<html lang="${isEn ? 'en' : 'vi'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 560px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 28px; box-shadow: 0 20px 50px rgba(0,0,0,0.4); }
    .badge { display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #fbbf24; background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.35); padding: 4px 10px; border-radius: 999px; margin-bottom: 12px; }
    h1 { font-size: 20px; margin: 0 0 12px; line-height: 1.4; }
    p { font-size: 14px; line-height: 1.6; color: #cbd5e1; margin: 0 0 10px; }
    .meta { margin-top: 16px; padding-top: 12px; border-top: 1px solid #334155; font-size: 12px; color: #94a3b8; font-family: ui-monospace, monospace; }
  </style>
</head>
<body>
  <main class="card">
    <div class="badge">HTTP 503 · D1 Billing Guard</div>
    <h1>${heading}</h1>
    <p>${bodyVi}</p>
    <p>${bodyEn}</p>
    <div class="meta">Mode: ${state.mode} | Period: ${state.billing_period_start} | Checked: ${state.checked_at}</div>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 503,
    headers: {
      ...baseHeaders,
      'Content-Type': 'text/html; charset=utf-8',
    },
  });
}

export interface HealthMonitorTickResult {
  allHealthy: boolean;
  consecutive_failures: number;
  alerted: boolean;
  recovered: boolean;
  targets: Array<{ origin: string; status: number; ok: boolean; reason?: string }>;
  telegram?: { sent: boolean; reason?: string } | null;
}

export async function evaluateHealthMonitorTick(
  env: D1GuardEnv,
  opts?: { fetchImpl?: typeof fetch; now?: Date; failureThreshold?: number }
): Promise<HealthMonitorTickResult> {
  const fetchImpl = opts?.fetchImpl || fetch;
  const nowIso = (opts?.now || new Date()).toISOString();
  const failureThreshold = Math.max(2, Number(opts?.failureThreshold || 2));
  const origins = [
    String(env.SHOP_ORIGIN || 'https://universal-mall-shop.pages.dev').replace(/\/+$/, ''),
    String(env.ADMIN_ORIGIN || 'https://admin-universal-mall.pages.dev').replace(/\/+$/, ''),
  ];

  const targets: Array<{ origin: string; status: number; ok: boolean; reason?: string }> = [];
  for (const origin of origins) {
    try {
      const res = await fetchImpl(`${origin}/api/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(8_000),
      });
      const json: any = await res.json().catch(() => null);
      const isHealthy = res.status === 200 && Boolean(json?.ok);
      targets.push({
        origin,
        status: res.status,
        ok: isHealthy,
        ...(isHealthy ? {} : { reason: json?.status || `HTTP_${res.status}` }),
      });
    } catch (err: any) {
      targets.push({
        origin,
        status: 0,
        ok: false,
        reason: err?.message || 'FETCH_ERROR',
      });
    }
  }

  const allHealthy = targets.every((t) => t.ok);
  let prevState: D1HealthMonitorState = {
    consecutive_failures: 0,
    alert_sent: false,
    last_checked_at: nowIso,
    last_status_summary: 'OK',
  };
  if (env.D1_GUARD_KV) {
    try {
      const raw = await env.D1_GUARD_KV.get(D1_HEALTH_MONITOR_STATE_KEY, 'json');
      if (raw && typeof raw === 'object') {
        prevState = {
          consecutive_failures: Number((raw as any).consecutive_failures || 0),
          alert_sent: Boolean((raw as any).alert_sent),
          last_checked_at: String((raw as any).last_checked_at || nowIso),
          last_status_summary: String((raw as any).last_status_summary || ''),
        };
      }
    } catch {
      // ignore read failure
    }
  }

  const summary = targets.map((t) => `${t.origin}:${t.status}${t.ok ? ' OK' : ' FAIL'}`).join(' | ');
  let consecutive_failures = allHealthy ? 0 : prevState.consecutive_failures + 1;
  let alert_sent = prevState.alert_sent;
  let alerted = false;
  let recovered = false;
  let telegram: { sent: boolean; reason?: string } | null = null;

  if (!allHealthy && consecutive_failures >= failureThreshold && !prevState.alert_sent) {
    alerted = true;
    alert_sent = true;
    const msg = `🚨 <b>[CẢNH BÁO /api/health LỖI LIÊN TIẾP]</b>\n📉 <b>Số lần lỗi liên tiếp:</b> <code>${consecutive_failures}</code>\n🌐 <b>Trạng thái:</b> <code>${summary}</code>\n⏰ <b>Thời điểm (UTC):</b> <code>${nowIso}</code>`;
    telegram = await sendD1GuardTelegramAlert(env, msg, fetchImpl);
    await logAdminAudit(env.DB as any, {
      actorName: 'd1-billing-guard',
      actorEmail: 'cron@universal-mall',
      action: 'HEALTH_CHECK_DEGRADED',
      targetId: '/api/health',
      severity: 'CRITICAL',
      ipAddress: 'cloudflare-cron',
      details: { consecutive_failures, targets, telegram, checked_at: nowIso },
    }).catch(() => {});
  } else if (allHealthy && prevState.alert_sent) {
    recovered = true;
    alert_sent = false;
    consecutive_failures = 0;
    const msg = `✅ <b>[/api/health ĐÃ PHỤC HỒI BÌNH THƯỜNG]</b>\n🌐 <b>Trạng thái:</b> <code>${summary}</code>\n⏰ <b>Thời điểm (UTC):</b> <code>${nowIso}</code>`;
    telegram = await sendD1GuardTelegramAlert(env, msg, fetchImpl);
    await logAdminAudit(env.DB as any, {
      actorName: 'd1-billing-guard',
      actorEmail: 'cron@universal-mall',
      action: 'HEALTH_CHECK_RECOVERED',
      targetId: '/api/health',
      severity: 'INFO',
      ipAddress: 'cloudflare-cron',
      details: { targets, telegram, checked_at: nowIso },
    }).catch(() => {});
  }

  if (env.D1_GUARD_KV) {
    const nextMonitor: D1HealthMonitorState = {
      consecutive_failures,
      alert_sent,
      last_checked_at: nowIso,
      last_status_summary: summary,
    };
    await env.D1_GUARD_KV.put(D1_HEALTH_MONITOR_STATE_KEY, JSON.stringify(nextMonitor)).catch(() => {});
  }

  return {
    allHealthy,
    consecutive_failures,
    alerted,
    recovered,
    targets,
    telegram,
  };
}
