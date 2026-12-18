import { getOrRefreshSnapshot } from '../../services/snapshotService';
import { timingSafeEqualStr } from '../../services/security_utils';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  CRON_SECRET?: string;
}

/** S2.1: only operators (ADMIN_API_KEY / CRON_SECRET, >= 16 chars, constant-time) may force a D1 snapshot rebuild. */
function isTrustedForceCaller(request: Request, env: Env): boolean {
  const presented = String(request.headers.get('X-Admin-Key') || request.headers.get('X-Cron-Secret') || '').trim();
  if (!presented) return false;
  return [env.ADMIN_API_KEY, env.CRON_SECRET]
    .map((s) => String(s || '').trim())
    .filter((s) => s.length >= 16)
    .some((secret) => timingSafeEqualStr(secret, presented));
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, waitUntil } = context;

  try {
    const url = new URL(request.url);
    const force = url.searchParams.get('force') === 'true' && isTrustedForceCaller(request, env);
    const snapshot = await getOrRefreshSnapshot(env, waitUntil ? (p) => waitUntil(p) : undefined, force);

    return new Response(JSON.stringify({
      success: true,
      snapshot,
    }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': force ? 'no-cache, no-store, must-revalidate' : 'public, max-age=3, s-maxage=5, stale-while-revalidate=10',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
      },
    });
  } catch (err: any) {
    console.error('[API /api/metrics/synced] Error generating snapshot:', err);
    return new Response(JSON.stringify({
      success: false,
      error: 'Failed to retrieve metrics snapshot',
      message: err?.message,
    }), {
      status: 500,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }
};
