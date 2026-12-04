import type { ScamerEnv } from '../functions/env';
import { computePepperFingerprint, isPepperSaltConfigured } from '../functions/services/normalizer_service';
import { runAllEnabledConnectors } from '../functions/services/connectors/registry';

export default {
  async fetch(request: Request, env: ScamerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      const pepperFingerprint = await computePepperFingerprint(env);
      return new Response(
        JSON.stringify({
          ok: true,
          service: env.WORKER_SERVICE || 'scamer-sync-worker',
          pepper_configured: isPepperSaltConfigured(env),
          pepper_fingerprint: pepperFingerprint,
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }
    return new Response(JSON.stringify({ ok: false, error: 'Not Found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  },

  async scheduled(event: ScheduledEvent, env: ScamerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runAllEnabledConnectors(env, {
        triggerType: 'CRON',
        actorName: `CRON:${event?.cron || '0 */4 * * *'}`,
      }).then((res) => {
        console.log('[scamer-sync-worker] scheduled sync:', JSON.stringify(res));
      })
    );
  },
};
