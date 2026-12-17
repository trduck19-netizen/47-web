/**
 * Admin API for D1 Billing Guard & Kill Switch (/api/admin/d1-guard)
 * Protected strictly by Tier-0 scope `D1_GUARD_MANAGE` / `SUPER_ADMIN` / `OWNER_MASTER`.
 */
import { verifyAdminAuth, hasScope } from '../../services/mission_service';
import {
  evaluateAndApplyD1Guard,
  formatD1GuardAlertHtml,
  getD1GuardConfig,
  getD1KillSwitchStateResult,
  invalidateKillSwitchIsolateCache,
  recordD1GuardAuditLog,
  saveD1GuardConfig,
  saveD1KillSwitchState,
  sendD1GuardTelegramAlert,
  computeBillingPeriodStart,
  type D1GuardConfig,
  type D1GuardMode,
  type D1KillSwitchState,
} from '../../services/d1_billing_guard_service';

interface Env {
  DB?: D1Database;
  D1_GUARD_KV?: KVNamespace;
  D1_GUARD_WORKER_URL?: string;
  D1_GUARD_CRON_SECRET?: string;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_API_TOKEN?: string;
  CLOUDFLARE_API_TOKEN?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_ADMIN_CHAT_ID?: string;
  TELEGRAM_GROUP_ID?: string;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Api-Key, X-Admin-Key, X-Sync-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function isWorkerRunNowConfigured(env: Env): boolean {
  const workerUrl = String(env.D1_GUARD_WORKER_URL || '').trim();
  const workerSecret = String(env.D1_GUARD_CRON_SECRET || '').trim();
  return Boolean(workerUrl && workerSecret.length >= 16);
}

function canManageD1Guard(auth: any): boolean {
  if (!auth?.authorized) return false;
  if (auth.isSuperAdminOwner === true) return true;
  if (auth.adminRole === 'OWNER_MASTER' || auth.adminRole === 'SUPER_ADMIN') return true;
  const scopeStr = String(auth.scope || '');
  return hasScope(scopeStr, 'D1_GUARD_MANAGE') || hasScope(scopeStr, 'ADMIN_FULL');
}

async function authorizeD1GuardRequest(request: Request, env: Env) {
  const auth = await verifyAdminAuth(request, env as any, 'D1_GUARD_MANAGE');
  if (!auth.authorized) {
    const status = (auth as any).statusCode === 403 ? 403 : 401;
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          code: status === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
          error: auth.error || 'Tier-0 D1_GUARD_MANAGE or SUPER_ADMIN permission required.',
        }),
        { status, headers: CORS_HEADERS }
      ),
    };
  }
  if (!canManageD1Guard(auth)) {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          code: 'TIER0_D1_GUARD_REQUIRED',
          error: 'Only SUPER_ADMIN or a key with Tier-0 D1_GUARD_MANAGE scope may manage the D1 Kill Switch.',
        }),
        { status: 403, headers: CORS_HEADERS }
      ),
    };
  }
  return { ok: true as const, auth };
}

async function loadRecentD1GuardLogs(db?: D1Database) {
  if (!db) return [];
  try {
    const res = await db
      .prepare(`
        SELECT id, actor_name, action, severity, ip_address, details, created_at
        FROM security_logs
        WHERE action IN (
          'D1_KILL_SWITCH_TRIPPED',
          'D1_KILL_SWITCH_RECOVERED',
          'D1_KILL_SWITCH_WARN',
          'ADMIN_UPDATE_D1_GUARD_CONFIG'
        )
        ORDER BY created_at DESC
        LIMIT 20
      `)
      .all<any>();
    return (res.results || []).map((row) => {
      let parsedDetails: any = null;
      try {
        parsedDetails = typeof row.details === 'string' ? JSON.parse(row.details) : row.details;
      } catch {
        parsedDetails = row.details;
      }
      return {
        id: row.id,
        actor_name: row.actor_name,
        action: row.action,
        severity: row.severity,
        ip_address: row.ip_address,
        created_at: row.created_at,
        details: parsedDetails,
      };
    });
  } catch {
    return [];
  }
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const gate = await authorizeD1GuardRequest(request, env);
    if (!gate.ok) return gate.response;

    const configRead = await getD1GuardConfig(env.D1_GUARD_KV);
    const stateRead = await getD1KillSwitchStateResult(env.D1_GUARD_KV, configRead.config);
    const recent_logs = await loadRecentD1GuardLogs(env.DB);

    // Fail visibly on KV transport errors so the Admin card never shows a fake green STANDBY.
    if (configRead.status === 'READ_ERROR' || stateRead.status === 'READ_ERROR') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'D1_GUARD_KV_READ_ERROR',
          error: 'Unable to read D1 Circuit Breaker state from KV (transient error). Please try again.',
          config_status: configRead.status,
          state_status: stateRead.status,
          kv_bound: Boolean(env.D1_GUARD_KV),
          recent_logs,
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        config: configRead.config,
        state: stateRead.state,
        config_status: configRead.status,
        state_status: stateRead.status,
        kv_bound: Boolean(env.D1_GUARD_KV),
        worker_configured: isWorkerRunNowConfigured(env),
        recent_logs,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load D1 Guard configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const gate = await authorizeD1GuardRequest(request, env);
    if (!gate.ok) return gate.response;

    if (!env.D1_GUARD_KV) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'D1_GUARD_KV_NOT_BOUND',
          error: 'KV binding D1_GUARD_KV is not attached to the Pages project.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const prevConfigRead = await getD1GuardConfig(env.D1_GUARD_KV);
    const prevStateRead = await getD1KillSwitchStateResult(env.D1_GUARD_KV, prevConfigRead.config);
    // P1-4: never overwrite config/state derived from a transient KV READ_ERROR default
    // (would silently disarm FORCE_ON / reset thresholds). CORRUPT_DATA config is repairable via PUT.
    if (prevConfigRead.status === 'READ_ERROR' || prevStateRead.status === 'READ_ERROR') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'D1_GUARD_KV_READ_ERROR',
          error: 'Unable to read current config/state from KV; save aborted to prevent incorrect overwrite. Please try again.',
          config_status: prevConfigRead.status,
          state_status: prevStateRead.status,
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    const prevConfig = prevConfigRead.config;
    const prevState = prevStateRead.state;

    let nextEnabled = prevConfig.enabled;
    if (Object.prototype.hasOwnProperty.call(body, 'enabled')) {
      if (typeof body.enabled !== 'boolean') {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_ENABLED', error: 'Field enabled must be a boolean.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextEnabled = body.enabled;
    }

    let nextMode: D1GuardMode = prevConfig.mode;
    if (Object.prototype.hasOwnProperty.call(body, 'mode')) {
      const m = String(body.mode || '').toUpperCase().trim();
      if (m !== 'AUTO' && m !== 'FORCE_ON' && m !== 'FORCE_OFF') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_MODE',
            error: 'Mode only accepts AUTO, FORCE_ON, or FORCE_OFF.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextMode = m as D1GuardMode;
    }

    let nextWarn = prevConfig.warn_rows_read;
    if (Object.prototype.hasOwnProperty.call(body, 'warn_rows_read')) {
      const w = Number(body.warn_rows_read);
      if (!Number.isFinite(w) || w < 0) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_WARN_THRESHOLD',
            error: 'Invalid warning threshold warn_rows_read (must be >= 0).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextWarn = Math.floor(w);
    }

    let nextTrip = prevConfig.trip_rows_read;
    if (Object.prototype.hasOwnProperty.call(body, 'trip_rows_read')) {
      const t = Number(body.trip_rows_read);
      if (!Number.isFinite(t) || t < 100) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_TRIP_THRESHOLD',
            error: 'Invalid trip threshold trip_rows_read (must be >= 100).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextTrip = Math.floor(t);
    }

    if (nextTrip < nextWarn) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'TRIP_BELOW_WARN',
          error: 'Trip threshold trip_rows_read must be greater than or equal to warning threshold warn_rows_read.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let nextCycleDay = prevConfig.billing_cycle_day;
    if (Object.prototype.hasOwnProperty.call(body, 'billing_cycle_day')) {
      const d = Number(body.billing_cycle_day);
      if (!Number.isInteger(d) || d < 1 || d > 31) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_BILLING_CYCLE_DAY',
            error: 'Billing cycle start day (billing_cycle_day) must be an integer from 1 to 31 (clamped to actual days in month).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextCycleDay = d;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const actorName = gate.auth.adminName || 'SUPER_ADMIN';

    const nextConfig: D1GuardConfig = {
      enabled: nextEnabled,
      mode: nextMode,
      warn_rows_read: nextWarn,
      trip_rows_read: nextTrip,
      billing_cycle_day: nextCycleDay,
      updated_at: nowIso,
      updated_by: actorName,
    };

    await saveD1GuardConfig(env.D1_GUARD_KV, nextConfig);

    const nextPeriodStart = computeBillingPeriodStart(now, nextConfig.billing_cycle_day);
    // P1-5: a different billing period restarts the usage baseline at 0 (never carry prior-period rows).
    const samePeriod = prevState.billing_period_start === nextPeriodStart;
    const baselineRowsRead = samePeriod ? prevState.rows_read : 0;
    const baselineRowsWritten = samePeriod ? prevState.rows_written || 0 : 0;

    // Sync kill switch state immediately for explicit overrides (FORCE_ON / FORCE_OFF / disabled).
    // P2-4 (H3-5): in AUTO mode recompute instantly against the new trip threshold using the
    // last measured rows_read of the SAME billing period (no 15-minute AUTO_PENDING_CRON_RECHECK 503).
    let nextActive = prevState.active;
    let reason = prevState.reason;
    if (!nextConfig.enabled) {
      nextActive = false;
      reason = 'GUARD_DISABLED';
    } else if (nextConfig.mode === 'FORCE_OFF') {
      nextActive = false;
      reason = 'MANUAL_FORCE_OFF';
    } else if (nextConfig.mode === 'FORCE_ON') {
      nextActive = true;
      reason = 'MANUAL_FORCE_ON';
    } else if (samePeriod) {
      nextActive = baselineRowsRead >= nextConfig.trip_rows_read;
      reason = nextActive
        ? 'THRESHOLD_EXCEEDED'
        : baselineRowsRead >= nextConfig.warn_rows_read
          ? 'WARNING_BELOW_TRIP'
          : 'AUTO_CONFIGURED';
    } else {
      nextActive = false;
      reason = 'AUTO_CONFIGURED_NEW_PERIOD';
    }

    const transitioned =
      !prevState.active && nextActive
        ? 'TRIPPED'
        : prevState.active && !nextActive
          ? 'RECOVERED'
          : 'NONE';

    const nextState: D1KillSwitchState = {
      ...prevState,
      active: nextActive,
      mode: nextConfig.mode,
      reason,
      rows_read: baselineRowsRead,
      rows_written: baselineRowsWritten,
      warn_rows_read: nextConfig.warn_rows_read,
      trip_rows_read: nextConfig.trip_rows_read,
      billing_period_start: nextPeriodStart,
      checked_at: prevState.checked_at || nowIso,
      tripped_at:
        transitioned === 'TRIPPED'
          ? nowIso
          : nextActive
            ? prevState.tripped_at || nowIso
            : prevState.tripped_at || null,
      recovered_at:
        transitioned === 'RECOVERED' ? nowIso : prevState.recovered_at || null,
    };

    // saveD1KillSwitchState() already primes the isolate cache with nextState (no redundant invalidation).
    await saveD1KillSwitchState(env.D1_GUARD_KV, nextState);

    await recordD1GuardAuditLog(env.DB, {
      action: 'ADMIN_UPDATE_D1_GUARD_CONFIG',
      actorName,
      ipAddress: request.headers.get('CF-Connecting-IP') || 'admin-portal',
      details: {
        previous_config: prevConfig,
        next_config: nextConfig,
        previous_active: prevState.active,
        next_active: nextState.active,
      },
    });

    if (transitioned === 'TRIPPED' || transitioned === 'RECOVERED') {
      const tgEvent =
        transitioned === 'TRIPPED'
          ? nextConfig.mode === 'FORCE_ON'
            ? 'MANUAL_ON'
            : 'TRIPPED'
          : nextConfig.mode === 'FORCE_OFF' || !nextConfig.enabled
            ? 'MANUAL_OFF'
            : 'RECOVERED';
      const telegram = await sendD1GuardTelegramAlert(
        env,
        formatD1GuardAlertHtml({
          event: tgEvent,
          rowsRead: nextState.rows_read,
          warnThreshold: nextConfig.warn_rows_read,
          tripThreshold: nextConfig.trip_rows_read,
          periodStart: nextState.billing_period_start,
          checkedAt: nowIso,
          reason,
        })
      );
      await recordD1GuardAuditLog(env.DB, {
        action: transitioned === 'TRIPPED' ? 'D1_KILL_SWITCH_TRIPPED' : 'D1_KILL_SWITCH_RECOVERED',
        actorName,
        ipAddress: request.headers.get('CF-Connecting-IP') || 'admin-portal',
        details: {
          trigger: 'admin_config_put',
          previous_active: prevState.active,
          next_active: nextState.active,
          rows_read: nextState.rows_read,
          warn_rows_read: nextConfig.warn_rows_read,
          trip_rows_read: nextConfig.trip_rows_read,
          billing_period_start: nextState.billing_period_start,
          mode: nextConfig.mode,
          reason,
          checked_at: nowIso,
          telegram_result: telegram,
        },
      });
    }

    const recent_logs = await loadRecentD1GuardLogs(env.DB);
    return new Response(
      JSON.stringify({
        success: true,
        config: nextConfig,
        state: nextState,
        transitioned,
        recent_logs,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to save D1 Guard configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const gate = await authorizeD1GuardRequest(request, env);
    if (!gate.ok) return gate.response;

    if (!env.D1_GUARD_KV) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'D1_GUARD_KV_NOT_BOUND',
          error: 'KV binding D1_GUARD_KV is not attached.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body?.action || 'run_now').toLowerCase().trim();
    if (action !== 'run_now') {
      return new Response(
        JSON.stringify({ success: false, code: 'UNSUPPORTED_ACTION', error: 'Only the run_now action is supported.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let runResult: any = null;
    const workerUrl = String(env.D1_GUARD_WORKER_URL || '').trim();
    const workerSecret = String(env.D1_GUARD_CRON_SECRET || '').trim();
    if (workerUrl && workerSecret && workerSecret.length < 16) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          error: 'D1_GUARD_CRON_SECRET must be at least 16 characters.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    if (isWorkerRunNowConfigured(env)) {
      const targetUrl = `${workerUrl.replace(/\/+$/, '')}/run-now`;
      const workerRes = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${workerSecret}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15_000),
      });
      runResult = await workerRes.json().catch(() => ({ ok: false, httpStatus: workerRes.status }));
      if (!workerRes.ok || runResult?.success === false) {
        invalidateKillSwitchIsolateCache();
        const failedConfigRead = await getD1GuardConfig(env.D1_GUARD_KV);
        const failedStateRead = await getD1KillSwitchStateResult(env.D1_GUARD_KV, failedConfigRead.config);
        return new Response(
          JSON.stringify({
            success: false,
            code: runResult?.analyticsError ? 'D1_GUARD_ANALYTICS_ERROR' : 'D1_GUARD_WORKER_CALL_FAILED',
            error: runResult?.analyticsError
              ? `D1 check failed: ${String(runResult.analyticsError).slice(0, 300)}`
              : `Worker /run-now returned HTTP ${workerRes.status}.`,
            run_result: runResult,
            config: failedConfigRead.config,
            state: failedStateRead.state,
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }
    } else if (env.CF_ACCOUNT_ID && (env.CF_ANALYTICS_API_TOKEN || env.CLOUDFLARE_API_TOKEN)) {
      runResult = await evaluateAndApplyD1Guard(env, {
        trigger: 'manual_run_now',
        actorName: gate.auth.adminName || 'SUPER_ADMIN',
      });
      if (runResult?.analyticsError) {
        // P2-5 (H3-7): surface analytics / KV failures visibly instead of a green success toast.
        return new Response(
          JSON.stringify({
            success: false,
            code: 'D1_GUARD_ANALYTICS_ERROR',
            error: `D1 check failed: ${String(runResult.analyticsError).slice(0, 300)}`,
            run_result: runResult,
            config: runResult.config,
            state: runResult.state,
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }
    } else {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'D1_GUARD_WORKER_UNCONFIGURED',
          error: 'D1_GUARD_WORKER_URL or D1_GUARD_CRON_SECRET is not configured.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    invalidateKillSwitchIsolateCache();
    const configRead = await getD1GuardConfig(env.D1_GUARD_KV);
    const stateRead = await getD1KillSwitchStateResult(env.D1_GUARD_KV, configRead.config);
    const recent_logs = await loadRecentD1GuardLogs(env.DB);

    return new Response(
      JSON.stringify({
        success: true,
        config: configRead.config,
        state: stateRead.state,
        config_status: configRead.status,
        state_status: stateRead.status,
        run_result: runResult,
        recent_logs,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to trigger D1 Guard check.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
