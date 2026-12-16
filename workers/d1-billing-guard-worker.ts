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

const MIN_CRON_SECRET_LENGTH = 16;
const utf8 = new TextEncoder();

async function sha256Digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(value)));
}

/** Fixed-length (32-byte SHA-256) constant-time comparison: leaks neither length nor prefix. */
function constantTimeEqualDigest(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== 32 || b.byteLength !== 32) return false;
  let diff = 0;
  for (let i = 0; i < 32; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function getConfiguredCronSecret(env: D1GuardWorkerEnv): string {
  const configured = String(env.CRON_SECRET || '').trim();
  return configured.length >= MIN_CRON_SECRET_LENGTH ? configured : '';
}

async function isAuthorizedCronRequest(request: Request, env: D1GuardWorkerEnv): Promise<boolean> {
  const configured = getConfiguredCronSecret(env);
  if (!configured) return false;
  const candidates: string[] = [];
  const auth = String(request.headers.get('Authorization') || '').trim();
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(auth);
  if (bearerMatch && bearerMatch[1].trim()) candidates.push(bearerMatch[1].trim());
  const alt = String(request.headers.get('X-Cron-Secret') || '').trim();
  if (alt) candidates.push(alt);
  if (candidates.length === 0) return false;

  const expectedDigest = await sha256Digest(configured);
  let authorized = false;
  for (const candidate of candidates) {
    const candidateDigest = await sha256Digest(candidate);
    if (constantTimeEqualDigest(candidateDigest, expectedDigest)) authorized = true;
  }
  return authorized;
}

export default {
  async scheduled(_controller: ScheduledController, env: D1GuardWorkerEnv, _ctx: ExecutionContext): Promise<void> {
    let result: Awaited<ReturnType<typeof evaluateAndApplyD1Guard>> | null = null;
    let d1GuardError: string | null = null;
    try {
      result = await evaluateAndApplyD1Guard(env, { trigger: 'cron' });
    } catch (err: any) {
      d1GuardError = err?.message || 'd1_guard_tick_error';
    }
    const healthRes = await evaluateHealthMonitorTick(env).catch((err: any) => ({
      allHealthy: false,
      consecutive_failures: -1,
      error: err?.message || 'health_tick_error',
    }));
    console.log(
      '[D1GuardCron]',
      JSON.stringify({
        ok: result ? result.ok : false,
        active: result?.state?.active ?? null,
        transitioned: result?.transitioned ?? false,
        rows_read: result?.state?.rows_read ?? null,
        trip_rows_read: result?.state?.trip_rows_read ?? null,
        analyticsError: result?.analyticsError || d1GuardError,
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
              cron_secret_configured: Boolean(getConfiguredCronSecret(env)),
              timestamp: new Date().toISOString(),
            }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }

    if (pathname === '/run-now' && method === 'POST') {
      if (!getConfiguredCronSecret(env)) {
        // Fail-closed: missing or too-short (< 16 chars) CRON_SECRET is a server misconfiguration.
        return new Response(
          JSON.stringify({ success: false, code: 'SERVER_MISCONFIGURED', error: 'CRON_SECRET must be configured with >= 16 characters.' }),
          { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      if (!(await isAuthorizedCronRequest(request, env))) {
        return new Response(
          JSON.stringify({ success: false, error: 'Unauthorized' }),
          { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      const result = await evaluateAndApplyD1Guard(env, { trigger: 'manual_run_now' });
      const failed = Boolean(result.analyticsError) || !result.ok;
      return new Response(
        JSON.stringify({
          ...result,
          success: !failed,
        }),
        {
          // P2-5 (H3-7): analytics / KV failures surface as HTTP 502 (never a fake green 200).
          status: failed ? 502 : 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        }
      );
    }

    return new Response('Not Found', { status: 404 });
  },
};
