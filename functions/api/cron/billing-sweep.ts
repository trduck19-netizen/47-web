import { evaluateAndSweepBillingState } from '../../services/billing_service';
import { timingSafeEqualStr } from '../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  CRON_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Cron-Secret',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/cron/billing-sweep
 * Fail-Closed Cron endpoint authenticated strictly via CRON_SECRET (>= 16 chars).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const configuredSecret = String(env.CRON_SECRET || '').trim();
  if (configuredSecret.length < 16) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'SERVER_MISCONFIGURED',
        error: 'Thiếu biến môi trường CRON_SECRET (>= 16 ký tự) cho tác vụ quét chu kỳ thanh toán (Fail-Closed).',
      }),
      { status: 503, headers: CORS_HEADERS }
    );
  }

  const bearer = String(request.headers.get('Authorization') || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const headerSecret = String(request.headers.get('X-Cron-Secret') || '').trim();
  const supplied = bearer || headerSecret;

  if (!supplied || !timingSafeEqualStr(supplied, configuredSecret)) {
    return new Response(
      JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Sai hoặc thiếu CRON_SECRET.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database chưa sẵn sàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  const result = await evaluateAndSweepBillingState(env.DB, env);
  return new Response(
    JSON.stringify({ success: true, ...result, timestamp: new Date().toISOString() }),
    { status: 200, headers: CORS_HEADERS }
  );
};
