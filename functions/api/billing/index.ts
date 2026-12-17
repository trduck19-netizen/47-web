import { verifyMemberAuth } from '../../services/mission_service';
import {
  createManualNextCycleForSubscription,
  ensureBillingSchemaReady,
  getBuyerBillingSubscriptions,
  verifyCycleWithSepayApi,
} from '../../services/billing_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

function jsonRes(data: any, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

export async function handleBuyerBillingRequest(
  context: { request: Request; env: Env },
  subPathSegments: string[] = []
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

  try {
    if (!env.DB) return jsonRes({ success: false, error: 'Database is not ready.' }, 500);
    await ensureBillingSchemaReady(env.DB);

    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return jsonRes({ success: false, error: auth.error || 'Please sign in.' }, 401);
    }

    const buyerId = auth.member.id;
    const seg0 = subPathSegments[0] || '';
    const seg1 = subPathSegments[1] || '';
    const seg2 = subPathSegments[2] || '';

    // GET /api/billing/my-subscriptions
    if (method === 'GET' && (!seg0 || seg0 === 'my-subscriptions')) {
      const subscriptions = await getBuyerBillingSubscriptions(env.DB, env, buyerId);
      return jsonRes({ success: true, subscriptions });
    }

    // POST /api/billing/cycles/:id/verify-sepay
    if (method === 'POST' && seg0 === 'cycles' && seg1 && seg2 === 'verify-sepay') {
      const res = await verifyCycleWithSepayApi(env.DB, env, { cycleId: seg1, buyerMemberId: buyerId });
      return jsonRes(
        { success: res.ok, matched: res.matched, checked: res.checked, message: res.message },
        res.ok ? 200 : 404
      );
    }

    // POST /api/billing/subscriptions/:id/next-cycle
    if (method === 'POST' && seg0 === 'subscriptions' && seg1 && seg2 === 'next-cycle') {
      const res = await createManualNextCycleForSubscription(env.DB, seg1, buyerId);
      if (!res.ok) {
        return jsonRes({ success: false, error: res.error || 'Unable to create a new billing cycle.' }, 400);
      }
      return jsonRes({ success: true, created: res.created, cycle: res.cycle });
    }

    return jsonRes({ success: false, error: 'Endpoint not found.' }, 404);
  } catch (err: any) {
    return jsonRes({ success: false, error: err?.message || 'Error processing recurring billing.' }, 500);
  }
}
