/**
 * D1 Billing Guard & Kill Switch Service (Group 2)
 *
 * Monitors Cloudflare account-wide D1 rowsRead usage via GraphQL Analytics API,
 * persists switch state in dedicated KV (`D1_GUARD_KV`), logs state transitions to D1
 * `security_logs`, sends Telegram alerts, and serves fail-safe 503 maintenance responses
 * at the Edge before any D1 query executes.
 */
import { logAdminAudit } from './d1_service';
import { timingSafeEqualStr } from './security_utils';
import { sendTelegramMessageDetailed } from './telegram_service';
import {
  buildKillSwitch503LocalizedCopy,
  extractRequestLang,
  isAdminRoutePath,
} from './ssr_i18n_service';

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
  SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET?: string;
  DISCORD_PLATFORM_APP_ID?: string;
  DISCORD_PLATFORM_PUBLIC_KEY?: string;
  DISCORD_PLATFORM_BOT_TOKEN?: string;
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

function daysInUtcMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

/**
 * Billing period start (UTC) for a cycle day in `1..31`.
 * The cycle day is clamped to the actual number of days of each target UTC month
 * (e.g. cycle day 31 → `2026-02-28`, `2026-04-30`), so accounts whose Cloudflare
 * billing anchor is the 29th/30th/31st are fully supported.
 */
export function computeBillingPeriodStart(now: Date, cycleDayRaw: number): string {
  const cycleDay = Math.min(31, Math.max(1, Math.floor(Number(cycleDayRaw) || 1)));
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth(); // 0-indexed
  let effectiveDay = Math.min(cycleDay, daysInUtcMonth(year, month));
  if (now.getUTCDate() < effectiveDay) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
    effectiveDay = Math.min(cycleDay, daysInUtcMonth(year, month));
  }
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(effectiveDay).padStart(2, '0')}`;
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
    Number.isInteger(cycleRaw) && cycleRaw >= 1 && cycleRaw <= 31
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

/**
 * 3-state discriminated KV read status (KNOWN_ISSUES.md §1.A.5):
 * - `OK`: valid persisted object
 * - `UNINITIALIZED`: key absent (`null`) or KV not bound → safe defaults
 * - `READ_ERROR`: KV transport error → callers MUST NOT transition/overwrite state
 * - `CORRUPT_DATA`: unparsable JSON / non-object payload → callers MUST NOT disarm
 */
export type D1GuardKvReadStatus = 'OK' | 'UNINITIALIZED' | 'READ_ERROR' | 'CORRUPT_DATA';

export interface D1GuardConfigReadResult {
  status: D1GuardKvReadStatus;
  config: D1GuardConfig;
  error?: string;
}

export interface D1KillSwitchStateReadResult {
  status: D1GuardKvReadStatus;
  state: D1KillSwitchState;
  error?: string;
}

type RawKvObjectRead =
  | { status: 'OK'; value: Record<string, any> }
  | { status: 'UNINITIALIZED' }
  | { status: 'READ_ERROR'; error: string }
  | { status: 'CORRUPT_DATA'; error: string };

async function readRawKvObject(kv: KVNamespace, key: string): Promise<RawKvObjectRead> {
  let rawText: string | null;
  try {
    rawText = await kv.get(key);
  } catch (err: any) {
    return { status: 'READ_ERROR', error: String(err?.message || 'KV read error').slice(0, 300) };
  }
  if (rawText === null || rawText === undefined) return { status: 'UNINITIALIZED' };
  let parsed: any;
  try {
    parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
  } catch {
    return { status: 'CORRUPT_DATA', error: `Unparsable JSON in KV key ${key}` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { status: 'CORRUPT_DATA', error: `Non-object payload in KV key ${key}` };
  }
  return { status: 'OK', value: parsed };
}

export async function getD1GuardConfig(kv?: KVNamespace | null): Promise<D1GuardConfigReadResult> {
  if (!kv) return { status: 'UNINITIALIZED', config: { ...DEFAULT_D1_GUARD_CONFIG } };
  const read = await readRawKvObject(kv, D1_GUARD_CONFIG_KEY);
  if (read.status === 'OK') {
    return { status: 'OK', config: normalizeD1GuardConfig(read.value) };
  }
  if (read.status === 'UNINITIALIZED') {
    return { status: 'UNINITIALIZED', config: { ...DEFAULT_D1_GUARD_CONFIG } };
  }
  return { status: read.status, config: { ...DEFAULT_D1_GUARD_CONFIG }, error: read.error };
}

export async function saveD1GuardConfig(
  kv: KVNamespace,
  config: D1GuardConfig
): Promise<void> {
  await kv.put(D1_GUARD_CONFIG_KEY, JSON.stringify(normalizeD1GuardConfig(config)));
}

export async function getD1KillSwitchStateResult(
  kv?: KVNamespace | null,
  config?: D1GuardConfig
): Promise<D1KillSwitchStateReadResult> {
  const cfg = config || { ...DEFAULT_D1_GUARD_CONFIG };
  if (!kv) {
    return {
      status: 'UNINITIALIZED',
      state: normalizeKillSwitchState({ active: false, reason: 'KV_NOT_BOUND' }, cfg),
    };
  }
  const read = await readRawKvObject(kv, D1_GUARD_STATE_KEY);
  if (read.status === 'OK') {
    return { status: 'OK', state: normalizeKillSwitchState(read.value, cfg) };
  }
  if (read.status === 'UNINITIALIZED') {
    return {
      status: 'UNINITIALIZED',
      state: normalizeKillSwitchState({ active: false, reason: 'STANDBY_UNINITIALIZED' }, cfg),
    };
  }
  return {
    status: read.status,
    state: normalizeKillSwitchState(
      {
        active: false,
        reason: read.status === 'READ_ERROR' ? 'KV_READ_ERROR' : 'KV_CORRUPT_DATA',
        last_error: read.error,
      },
      cfg
    ),
    error: read.error,
  };
}

export async function getD1KillSwitchState(
  kv?: KVNamespace | null,
  config?: D1GuardConfig
): Promise<D1KillSwitchState> {
  return (await getD1KillSwitchStateResult(kv, config)).state;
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
    TRIPPED: '🚨 <b>[D1 KILL SWITCH ACTIVATED / TRIPPED — 503]</b>',
    MANUAL_ON: '🛑 <b>[D1 KILL SWITCH MANUAL ON / FORCE_ON — 503]</b>',
    RECOVERED: '✅ <b>[D1 KILL SWITCH AUTO-RECOVERED]</b>',
    MANUAL_OFF: '🟢 <b>[D1 KILL SWITCH MANUAL OFF / FORCE_OFF]</b>',
    WARN: '⚠️ <b>[D1 ROWS READ THRESHOLD WARNING]</b>',
  };
  return `${titleMap[params.event] || titleMap.WARN}
📊 <b>Rows read this period:</b> <code>${params.rowsRead.toLocaleString('en-US')}</code>
🎯 <b>Warn / Trip threshold:</b> <code>${params.warnThreshold.toLocaleString('en-US')}</code> / <code>${params.tripThreshold.toLocaleString('en-US')}</code>
📅 <b>Period start (UTC):</b> <code>${params.periodStart}</code>
🧭 <b>Reason:</b> <code>${params.reason}</code>
⏰ <b>Timestamp (UTC):</b> <code>${params.checkedAt}</code>`;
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
  configStatus?: D1GuardKvReadStatus;
  stateStatus?: D1GuardKvReadStatus;
  aborted?: boolean;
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
  const configRead = await getD1GuardConfig(env.D1_GUARD_KV);
  const config = configRead.config;
  const stateRead = await getD1KillSwitchStateResult(env.D1_GUARD_KV, config);
  const previousState = stateRead.state;

  // P1-4 (H3-4): transient KV READ_ERROR / CORRUPT_DATA on the config (or READ_ERROR on the
  // state itself) must NEVER disarm an active FORCE_ON / tripped switch. Abort all transitions,
  // keep previous `active` + `mode`, and surface the error (no Telegram / no audit spam).
  const configUnreadable = configRead.status === 'READ_ERROR' || configRead.status === 'CORRUPT_DATA';
  if (configUnreadable || stateRead.status === 'READ_ERROR') {
    const abortError = configUnreadable
      ? `D1_GUARD_CONFIG_${configRead.status}: ${configRead.error || 'unreadable config'}`
      : `D1_GUARD_STATE_READ_ERROR: ${stateRead.error || 'unreadable state'}`;
    const preservedState: D1KillSwitchState = {
      ...previousState,
      checked_at: checkedAt,
      last_error: abortError,
    };
    // Only annotate state when the state itself was readable (never overwrite a real state we could not read).
    if (stateRead.status === 'OK') {
      try {
        await saveD1KillSwitchState(env.D1_GUARD_KV, preservedState);
      } catch {
        // ignore: KV is unhealthy, preserving previous state is the safe default
      }
    }
    return {
      ok: false,
      config,
      previousState,
      state: preservedState,
      transitioned: 'NONE',
      warnTriggered: false,
      telegram: null,
      analyticsError: abortError,
      configStatus: configRead.status,
      stateStatus: stateRead.status,
      aborted: true,
    };
  }

  const periodStart = computeBillingPeriodStart(now, config.billing_cycle_day);
  // P1-5 (H3-6): on billing period rollover the usage baseline restarts at 0 — never stamp the
  // new `billing_period_start` onto the prior period's (possibly tripped) rows_read.
  const periodRolledOver = previousState.billing_period_start !== periodStart;

  let rowsRead = periodRolledOver ? 0 : previousState.rows_read;
  let rowsWritten = periodRolledOver ? 0 : previousState.rows_written || 0;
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
  } else if (analyticsError && periodRolledOver) {
    // New billing period: prior-period AUTO trip no longer applies (usage baseline reset to 0).
    nextActive = false;
    reason = 'NEW_PERIOD_BASELINE_RESET_ANALYTICS_PENDING';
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
    configStatus: configRead.status,
    stateStatus: stateRead.status,
    ...(analyticsError ? { analyticsError } : {}),
  };
}

/**
 * Canonicalizes a URL pathname by collapsing repeated slashes (`//api/sync` -> `/api/sync`)
 * BEFORE stripping trailing slashes. Prevents double-slash bypasses against Edge Kill Switch
 * and Admin/API prefix guards (P0-1 / H3-1).
 */
export function normalizeGuardPathname(rawPathname: string): string {
  return String(rawPathname || '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '') || '/';
}

const MAX_EXEMPT_WEBHOOK_BODY_BYTES = 65536;

function hasValidOptionalContentLength(headers: Headers): boolean {
  const raw = headers.get('content-length');
  if (raw === null || raw.trim() === '') return true;
  const len = Number(raw);
  return Number.isFinite(len) && len >= 0 && len <= MAX_EXEMPT_WEBHOOK_BODY_BYTES;
}

function hasDeclaredBoundedContentLength(headers: Headers): boolean {
  const raw = headers.get('content-length');
  if (raw === null || raw.trim() === '') return false;
  const len = Number(raw);
  return Number.isFinite(len) && len > 0 && len <= MAX_EXEMPT_WEBHOOK_BODY_BYTES;
}

function hasNonEmptyRawHeader(headers: Headers, names: string[]): boolean {
  for (const name of names) {
    if (String(headers.get(name) || '').trim().length > 0) return true;
  }
  return false;
}

function hasNonEmptyAuthTokenHeader(headers: Headers, names: string[]): boolean {
  for (const name of names) {
    const raw = String(headers.get(name) || '').trim();
    if (!raw) continue;
    const cleaned = raw.replace(/^(?:Bearer|Apikey)(?:\s+|$)/i, '').trim();
    if (cleaned.length > 0) return true;
  }
  return false;
}

/**
 * Extracts the presented secret for `POST /api/webhooks/sepay/platform-saas`
 * using the exact header precedence accepted by `seller_saas_service.ts`.
 */
export function extractPlatformSaasWebhookSecret(headers: Headers): string {
  const authHeader = String(headers.get('authorization') || '').trim();
  if (/^(?:Apikey|Bearer)\s+/i.test(authHeader)) {
    return authHeader.replace(/^(?:Apikey|Bearer)\s+/i, '').trim();
  }
  return String(
    headers.get('x-sepay-key') ||
      headers.get('x-api-key') ||
      headers.get('apikey') ||
      ''
  ).trim();
}

export type PlatformSaasEdgeAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; code: string; error: string };

/**
 * Constant-time RAM/Edge verification for `POST /api/webhooks/sepay/platform-saas`.
 * Runs BEFORE D1 Kill Switch KV or any D1 query (0 D1 read/write on missing/invalid secret).
 */
export function evaluatePlatformSaasWebhookEdgeAuth(
  headers: Headers,
  env?: Partial<D1GuardEnv> | null
): PlatformSaasEdgeAuthResult {
  const expectedSecret = String(env?.SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET || '').trim();
  if (expectedSecret.length < 16) {
    return {
      ok: false,
      status: 503,
      code: 'SAAS_WEBHOOK_NOT_CONFIGURED',
      error: 'SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET is not configured.',
    };
  }
  const presented = extractPlatformSaasWebhookSecret(headers);
  if (!presented || !timingSafeEqualStr(presented, expectedSecret)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_WEBHOOK_SECRET',
      error: 'Invalid webhook secret.',
    };
  }
  return { ok: true };
}

export function buildPlatformSaasEdgeAuthErrorResponse(
  auth: Extract<PlatformSaasEdgeAuthResult, { ok: false }>
): Response {
  return new Response(
    JSON.stringify({
      success: false,
      code: auth.code,
      error: auth.error,
    }),
    {
      status: auth.status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'CDN-Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Edge-Auth-Rejected': '1',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-sepay-key, x-api-key, apikey',
      },
    }
  );
}

/**
 * Verified inbound webhook routes (POST only). Each handler authenticates the caller with a
 * shared secret / HMAC signature before touching business tables, so letting them through an
 * active kill switch never drops real-money deposits (SePay/MoMo), COD carrier updates,
 * affiliate / Deal Hunter postbacks or Telegram bot updates (P0-2 / H3-2).
 *
 * When `headers` is supplied (as in `_worker.ts`), require the route's auth/signature header
 * (or `?secret=` for `shipping/*`, or JSON `Content-Type` + `Content-Length <= 65536` for
 * `momo/seller/*`) so unsigned spoofed POST floods are rejected at Edge with HTTP 503 and
 * ZERO D1 prepares. Calling with 2 args (`lowerPath, method`) keeps pure route-pattern matching
 * for unit tests.
 */
const RE_WEBHOOK_SEPAY_PLATFORM = /^\/api\/webhooks(?:\/sepay)?$/;
const RE_WEBHOOK_SEPAY_PLATFORM_SAAS = /^\/api\/webhooks\/sepay\/platform-saas$/;
const RE_WEBHOOK_SEPAY_SELLER = /^\/api\/webhooks\/sepay\/seller\/[^/]+$/;
const RE_WEBHOOK_MOMO_SELLER = /^\/api\/webhooks\/momo\/seller\/[^/]+$/;
const RE_WEBHOOK_CRYPTO_SELLER = /^\/api\/webhooks\/crypto\/seller\/[^/]+$/;
const RE_WEBHOOK_ALIPAY_SELLER = /^\/api\/webhooks\/alipay\/seller\/[^/]+$/;
const RE_WEBHOOK_QR_SELLER = /^\/api\/webhooks\/qr\/[^/]+\/seller\/[^/]+$/;
const RE_WEBHOOK_SHIPPING = /^\/api\/webhooks\/shipping\/[^/]+$/;
const RE_WEBHOOK_AFFILIATE_POSTBACK = /^\/api\/webhooks\/affiliate-postback$/;
const RE_WEBHOOK_DEAL_HUNTER = /^\/api\/webhooks\/deal-hunter\/[^/]+$/;
const RE_WEBHOOK_TELEGRAM_SELLER = /^\/api\/webhooks\/telegram\/seller\/[^/]+$/;
const RE_WEBHOOK_TELEGRAM_PLATFORM = /^\/api\/telegram\/webhook$/;

const KILL_SWITCH_EXEMPT_WEBHOOK_POST_ROUTES: RegExp[] = [
  RE_WEBHOOK_SEPAY_PLATFORM,
  RE_WEBHOOK_SEPAY_PLATFORM_SAAS,
  RE_WEBHOOK_SEPAY_SELLER,
  RE_WEBHOOK_MOMO_SELLER,
  RE_WEBHOOK_CRYPTO_SELLER,
  RE_WEBHOOK_ALIPAY_SELLER,
  RE_WEBHOOK_QR_SELLER,
  RE_WEBHOOK_SHIPPING,
  RE_WEBHOOK_AFFILIATE_POSTBACK,
  RE_WEBHOOK_DEAL_HUNTER,
  RE_WEBHOOK_TELEGRAM_SELLER,
  RE_WEBHOOK_TELEGRAM_PLATFORM,
];

export function isKillSwitchExemptWebhookRoute(
  lowerPath: string,
  method: string,
  headers?: Headers | null,
  url?: URL | null,
  env?: Partial<D1GuardEnv> | null
): boolean {
  const upperMethod = String(method || '').toUpperCase();
  const normalizedPath = normalizeGuardPathname(lowerPath).toLowerCase();
  if (upperMethod === 'GET') {
    return Boolean(
      url &&
        RE_WEBHOOK_QR_SELLER.test(normalizedPath) &&
        /^\/api\/webhooks\/qr\/vmq\/seller\//i.test(normalizedPath) &&
        String(url.searchParams.get('sign') || '').trim().length > 0 &&
        String(url.searchParams.get('payId') || '').trim().length > 0
    );
  }
  if (upperMethod !== 'POST') return false;
  const matched = KILL_SWITCH_EXEMPT_WEBHOOK_POST_ROUTES.some((re) => re.test(normalizedPath));
  if (!matched) return false;
  if (!headers) return true;

  if (!hasValidOptionalContentLength(headers)) return false;

  if (RE_WEBHOOK_SEPAY_PLATFORM_SAAS.test(normalizedPath)) {
    return evaluatePlatformSaasWebhookEdgeAuth(headers, env).ok;
  }
  if (RE_WEBHOOK_SEPAY_PLATFORM.test(normalizedPath)) {
    return hasNonEmptyAuthTokenHeader(headers, [
      'authorization',
      'apikey',
      'x-api-key',
      'x-sepay-key',
      'x-sepay-api-key',
      'x-webhook-secret',
    ]);
  }
  if (RE_WEBHOOK_SEPAY_SELLER.test(normalizedPath)) {
    return hasNonEmptyAuthTokenHeader(headers, [
      'authorization',
      'apikey',
      'x-api-key',
      'x-sepay-key',
      'x-webhook-secret',
    ]);
  }
  if (RE_WEBHOOK_MOMO_SELLER.test(normalizedPath)) {
    if (hasNonEmptyRawHeader(headers, ['x-momo-signature']) || hasNonEmptyAuthTokenHeader(headers, ['authorization'])) {
      return true;
    }
    const ct = String(headers.get('content-type') || '').trim().toLowerCase();
    const isJson = ct === 'application/json' || ct.startsWith('application/json;');
    return isJson && hasDeclaredBoundedContentLength(headers);
  }
  if (RE_WEBHOOK_CRYPTO_SELLER.test(normalizedPath)) {
    return hasNonEmptyRawHeader(headers, ['x-nowpayments-sig', 'hmac', 'binancepay-signature']);
  }
  if (RE_WEBHOOK_ALIPAY_SELLER.test(normalizedPath)) {
    if (hasNonEmptyRawHeader(headers, ['stripe-signature', 'signature'])) {
      return true;
    }
    const ct = String(headers.get('content-type') || '').trim().toLowerCase();
    return ct.includes('application/x-www-form-urlencoded');
  }
  // Q2: Conditional Edge exemption for Universal QR webhooks (POST /api/webhooks/qr/:slug/seller/:sellerId)
  // Requires known auth/signature header OR bounded JSON/form (<= 64 KB) for body-signed gateways (PayOS/VMQ/HitPay);
  // unsigned/oversized junk is rejected at Edge with 503 and 0 D1 reads/writes.
  if (RE_WEBHOOK_QR_SELLER.test(normalizedPath)) {
    if (
      hasNonEmptyRawHeader(headers, [
        'signature',
        'api-signature',
        'x-webhook-signature',
        'x-webhook-secret',
        'x-webhook-key',
        'x-payos-signature',
        'x-openpix-signature',
        'x-openpix-authorization',
        'hitpay-signature',
        'secure-token',
        'x-casso-token',
        'x-casso-signature',
        'x-popbill-signature',
        'x-vomsis-signature',
        'x-ecpay-signature',
        'x-jws-signature',
        'x-tochka-signature',
        'x-cekmutasi-signature',
        'x-moota-signature',
        'x-signature',
        'x-setu-signature',
        'x-aba-signature',
        'x-payway-signature',
      ]) ||
      hasNonEmptyAuthTokenHeader(headers, ['authorization'])
    ) {
      return true;
    }
    // VMQ signed GET callback (?payId=...&sign=...)
    if (url && /\/api\/webhooks\/qr\/vmq\/seller\//i.test(normalizedPath) && url.searchParams.get('sign') && url.searchParams.get('payId')) {
      return true;
    }
    const ct = String(headers.get('content-type') || '').trim().toLowerCase();
    const isStructuredBody =
      ct === 'application/json' ||
      ct.startsWith('application/json;') ||
      ct.includes('application/x-www-form-urlencoded') ||
      ct.includes('text/plain');
    return isStructuredBody && hasDeclaredBoundedContentLength(headers);
  }
  if (RE_WEBHOOK_SHIPPING.test(normalizedPath)) {
    if (
      hasNonEmptyRawHeader(headers, ['x-shipping-secret', 'x-webhook-secret', 'token']) ||
      hasNonEmptyAuthTokenHeader(headers, ['authorization'])
    ) {
      return true;
    }
    return Boolean(url && String(url.searchParams.get('secret') || '').trim().length > 0);
  }
  if (RE_WEBHOOK_AFFILIATE_POSTBACK.test(normalizedPath)) {
    return hasNonEmptyRawHeader(headers, ['x-wcg-signature', 'x-signature']);
  }
  if (RE_WEBHOOK_DEAL_HUNTER.test(normalizedPath)) {
    return (
      hasNonEmptyRawHeader(headers, ['x-webhook-secret', 'x-deal-hunter-signature', 'x-signature-hmac256']) ||
      hasNonEmptyAuthTokenHeader(headers, ['authorization'])
    );
  }
  if (RE_WEBHOOK_TELEGRAM_SELLER.test(normalizedPath) || RE_WEBHOOK_TELEGRAM_PLATFORM.test(normalizedPath)) {
    return hasNonEmptyRawHeader(headers, ['x-telegram-bot-api-secret-token']);
  }
  return false;
}

function isAdminPortalHost(host: string): boolean {
  return (
    host === 'admin-universal-mall.pages.dev' ||
    host.endsWith('.admin-universal-mall.pages.dev') ||
    host.startsWith('admin.') ||
    host.startsWith('admin-')
  );
}

export function isKillSwitchExemptRequest(
  url: URL,
  method: string,
  headers?: Headers | null,
  env?: Partial<D1GuardEnv> | null
): boolean {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'OPTIONS') return true;
  const host = url.hostname.toLowerCase();
  const pathname = normalizeGuardPathname(url.pathname);
  const lowerPath = pathname.toLowerCase();

  const isReadMethod = m === 'GET' || m === 'HEAD';

  // Never block health endpoint
  if (lowerPath === '/api/health') return true;

  // P0-1 (H3-1): the Admin host shares the same `_worker.js` + D1 binding, so it is NOT a blanket
  // bypass. Only the Admin SPA shell (GET/HEAD, non-API, non-manifest) is exempt on that host;
  // `/api/admin/*` and `/api/auth/*` stay exempt by explicit path below, while public data APIs
  // such as `/api/sync` (including double-slash `//api/sync`) are blocked like on the storefront host.
  if (
    isAdminPortalHost(host) &&
    isReadMethod &&
    !lowerPath.startsWith('/api/') &&
    lowerPath !== '/api' &&
    lowerPath !== '/manifest.json'
  ) {
    return true;
  }

  // P0-2 (H3-2): signed inbound webhooks (real-money deposits, COD, postbacks, bot updates)
  if (isKillSwitchExemptWebhookRoute(lowerPath, m, headers, url, env)) return true;

  if (
    isAdminRoutePath(lowerPath) ||
    lowerPath.startsWith('/api/admin/') ||
    lowerPath.startsWith('/api/auth/')
  ) {
    return true;
  }

  // Never block static assets needed to render Admin SPA or maintenance assets.
  // P0-1 (H3-1): static-extension matching is restricted to GET/HEAD outside `/api/`, so
  // `/api/products/probe.png` can no longer slip through to D1 while the switch is active.
  if (
    isReadMethod &&
    !lowerPath.startsWith('/api/') &&
    (lowerPath.startsWith('/assets/') ||
      lowerPath.startsWith('/icons/') ||
      lowerPath.startsWith('/game_icons/') ||
      lowerPath === '/favicon.ico' ||
      lowerPath === '/favicon.svg' ||
      lowerPath === '/robots.txt' ||
      lowerPath === '/sw.js' ||
      /\.(js|mjs|css|svg|png|jpg|jpeg|webp|gif|ico|woff2?|ttf|eot|map)$/i.test(lowerPath))
  ) {
    return true;
  }

  return false;
}

export function buildKillSwitch503Response(request: Request, state: D1KillSwitchState): Response {
  const url = new URL(request.url);
  const lowerPath = normalizeGuardPathname(url.pathname).toLowerCase();
  const baseHeaders: Record<string, string> = {
    'Retry-After': '900',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'CDN-Cache-Control': 'no-store',
    'X-D1-Kill-Switch': 'active',
    'X-Content-Type-Options': 'nosniff',
  };

  const reqLang = extractRequestLang(
    lowerPath,
    request.headers.get('Accept-Language'),
    request.headers.get('X-Lang')
  );
  const copy = buildKillSwitch503LocalizedCopy(reqLang);

  if (lowerPath.startsWith('/api/')) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'D1_BILLING_KILL_SWITCH_ACTIVE',
        lang: copy.htmlLang,
        error: copy.apiError,
        message: copy.apiMessage,
        message_en: copy.apiMessageEn,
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

  const html = `<!doctype html>
<html lang="${copy.htmlLang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${copy.title}</title>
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
    <h1>${copy.heading}</h1>
    <p>${copy.bodyPrimary}</p>
    <p>${copy.bodySecondary}</p>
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
    const msg = `🚨 <b>[ALERT: /api/health CONSECUTIVE FAILURES]</b>\n📉 <b>Consecutive failures:</b> <code>${consecutive_failures}</code>\n🌐 <b>Status:</b> <code>${summary}</code>\n⏰ <b>Timestamp (UTC):</b> <code>${nowIso}</code>`;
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
    const msg = `✅ <b>[/api/health RECOVERED TO HEALTHY]</b>\n🌐 <b>Status:</b> <code>${summary}</code>\n⏰ <b>Timestamp (UTC):</b> <code>${nowIso}</code>`;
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
