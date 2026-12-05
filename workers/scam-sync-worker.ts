import {
  computePepperFingerprint,
  isPepperSaltConfigured,
  processScamRiskQueueBatch,
  runScheduledScamSync,
  ScamRiskEnv,
  ScamSyncQueueMessage,
} from '../functions/services/scam_risk_service';

export interface ScamSyncWorkerEnv extends ScamRiskEnv {
  WORKER_SERVICE?: string;
}

export default {
  async fetch(request: Request, env: ScamSyncWorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      const pepperFingerprint = await computePepperFingerprint(env);
      return new Response(
        JSON.stringify({
          ok: true,
          service: env.WORKER_SERVICE || 'scam-risk-queue-consumer',
          worker_revision: '2026-12-05-lease-single-retry',
          supports_resume_expire_recompute: true,
          supports_atomic_lease: true,
          pepper_configured: isPepperSaltConfigured(env),
          pepper_fingerprint: pepperFingerprint,
          queue_producer_bound: Boolean(env.SCAM_SYNC_QUEUE),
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
    return new Response(
      JSON.stringify({ ok: false, error: 'Not Found' }),
      { status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
    );
  },

  async queue(batch: MessageBatch<ScamSyncQueueMessage>, env: ScamSyncWorkerEnv): Promise<void> {
    await processScamRiskQueueBatch(batch, env);
  },

  async scheduled(event: ScheduledEvent, env: ScamSyncWorkerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runScheduledScamSync(env, { cronExpr: event?.cron || '0 */6 * * *' }).then((res) => {
        console.log('[scam-sync-worker] scheduled result:', JSON.stringify(res));
      })
    );
  },
};
