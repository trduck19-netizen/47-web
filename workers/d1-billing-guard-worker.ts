/**
 * Standalone Cloudflare Worker for 15-minute D1 Rows-Read Billing Guard Cron.
 * Reads Cloudflare GraphQL Analytics, toggles KV `D1_GUARD_KV` (`d1_kill_switch_v1`),
 * records audit entries to D1 `security_logs`, and sends Telegram notifications.
 */
import {
  evaluateAndApplyD1Guard,
  evaluateHealthMonitorTick,
  type D1GuardEnv,
} from '../functions/services/d1_billing_guard_service';

export interface D1GuardWorkerEnv extends D1GuardEnv {
  CRON_SECRET?: string;
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (!a || !b) return false;
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function isAuthorizedCronRequest(request: Request, env: D1GuardWorkerEnv): boolean {
  const configured = String(env.CRON_SECRET || '').trim();
  if (!configured) return false;
  const auth = String(request.headers.get('Authorization') || '').trim();
  const bearer = auth.replace(/^Bearer\s+/i, '').trim();
  const alt = String(request.headers.get('X-Cron-Secret') || '').trim();
  return timingSafeEqualString(bearer, configured) || timingSafeEqualString(alt, configured);
}

export default {
  async scheduled(_controller: ScheduledController, env: D1GuardWorkerEnv, _ctx: ExecutionContext): Promise<void> {
    const result = await evaluateAndApplyD1Guard(env, { trigger: 'cron' });
    const healthRes = await evaluateHealthMonitorTick(env).catch((err: any) => ({
      allHealthy: false,
      consecutive_failures: -1,
      error: err?.message || 'health_tick_error',
    }));
    console.log(
      '[D1GuardCron]',
      JSON.stringify({
        ok: result.ok,
        active: result.state.active,
        transitioned: result.transitioned,
        rows_read: result.state.rows_read,
        trip_rows_read: result.state.trip_rows_read,
        analyticsError: result.analyticsError || null,
        healthMonitor: healthRes,
      })
    );
  },

  async fetch(request: Request, env: D1GuardWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();

    if (pathname === '/health' && (method === 'GET' || method === 'HEAD')) {
      return new Response(
        method === 'HEAD'
          ? null
          : JSON.stringify({
              ok: true,
              worker: 'd1-billing-guard-worker',
              kv_bound: Boolean(env.D1_GUARD_KV),
              d1_bound: Boolean(env.DB),
              analytics_token_configured: Boolean(env.CF_ANALYTICS_API_TOKEN),
              cron_secret_configured: Boolean(env.CRON_SECRET),
              timestamp: new Date().toISOString(),
            }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }

    if (pathname === '/run-now' && method === 'POST') {
      if (!isAuthorizedCronRequest(request, env)) {
        return new Response(
          JSON.stringify({ success: false, error: 'Unauthorized' }),
          { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
        );
      }
      const result = await evaluateAndApplyD1Guard(env, { trigger: 'manual_run_now' });
      return new Response(
        JSON.stringify({
          success: result.ok || !result.analyticsError,
          ...result,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }

    return new Response('Not Found', { status: 404 });
  },
};
