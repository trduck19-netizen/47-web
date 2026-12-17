import { verifyStoreApiAccess } from '../../../services/store_api_service';
import {
  acknowledgeShopCut,
  dispatchBillingAlert,
  ensureBillingSchemaReady,
  getSellerBillingAlertSettings,
  getSellerBillingOverview,
  resumeSellerBillingSubscription,
  updateSellerBillingAlertSettings,
  verifyCycleWithSepayApi,
} from '../../../services/billing_service';
import { SellerSepayConfigError } from '../../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Api-Key',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

function jsonRes(data: any, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: CORS_HEADERS });
}

export async function handleSellerBillingRequest(
  context: { request: Request; env: Env },
  subPathSegments: string[] = []
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

  try {
    if (!env.DB) return jsonRes({ success: false, error: 'Database is not ready.' }, 500);
    await ensureBillingSchemaReady(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return jsonRes({ success: false, error: auth.error || 'Please sign in as the store owner.' }, auth.status || 401);
    }

    const sellerId = auth.seller.id;
    const seg0 = subPathSegments[0] || '';
    const seg1 = subPathSegments[1] || '';
    const seg2 = subPathSegments[2] || '';

    // GET /api/seller/billing/overview
    if (method === 'GET' && (!seg0 || seg0 === 'overview')) {
      const overview = await getSellerBillingOverview(env.DB, env, sellerId);
      return jsonRes({ success: true, ...overview });
    }

    // GET / PUT /api/seller/billing/alert-settings
    if (seg0 === 'alert-settings' && !seg1) {
      if (method === 'GET') {
        const settings = await getSellerBillingAlertSettings(env.DB, sellerId);
        return jsonRes({ success: true, settings });
      }
      if (method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        const settings = await updateSellerBillingAlertSettings(env.DB, env, sellerId, body);
        const hooksRes = await env.DB
          .prepare('SELECT id, name, webhook_url, events_json, is_active FROM supplier_fulfillment_webhooks WHERE seller_id = ? ORDER BY created_at DESC')
          .bind(sellerId)
          .all<any>();
        const webhooks = (hooksRes?.results || []).map((hk: any) => {
          let evs: string[] = ['order.paid'];
          try {
            const parsed = JSON.parse(hk.events_json || '["order.paid"]');
            if (Array.isArray(parsed) && parsed.length > 0) evs = parsed.map(String);
          } catch {}
          return { id: hk.id, name: hk.name, webhook_url: hk.webhook_url, is_active: hk.is_active, events: evs };
        });
        return jsonRes({ success: true, settings, webhooks });
      }
    }

    // POST /api/seller/billing/test-alert
    if (method === 'POST' && seg0 === 'test-alert' && !seg1) {
      const body: any = await request.json().catch(() => ({}));
      const result = await dispatchBillingAlert(env.DB, env, {
        sellerId,
        eventType: 'overdue_cut_required',
        webhookEventName: 'billing.test_alert',
        title: body.title || 'Alert & Service Cutoff Connection Test',
        message:
          body.message ||
          'This is a test signal from the Direct SePay Billing Reconciliation system. If you received this message, your store alert channel is ready.',
        payloadData: { test: true, triggered_by: auth.seller.name || sellerId },
        bypassEventToggle: true,
        bypassCooldown: true,
      });
      return jsonRes({ success: true, ...result });
    }

    // POST /api/seller/billing/alerts/read-all
    if (method === 'POST' && seg0 === 'alerts' && seg1 === 'read-all') {
      await env.DB.prepare('UPDATE seller_billing_alert_logs SET is_read = 1 WHERE seller_id = ? AND is_read = 0')
        .bind(sellerId)
        .run();
      return jsonRes({ success: true });
    }

    // POST /api/seller/billing/subscriptions/:id/ack-cut
    if (method === 'POST' && seg0 === 'subscriptions' && seg1 && seg2 === 'ack-cut') {
      const body: any = await request.json().catch(() => ({}));
      const res = await acknowledgeShopCut(env.DB, sellerId, seg1, body.note);
      if (!res.ok) return jsonRes({ success: false, code: res.code, error: res.error }, res.httpStatus || 404);
      return jsonRes({ success: true });
    }

    // POST /api/seller/billing/subscriptions/:id/resume
    if (method === 'POST' && seg0 === 'subscriptions' && seg1 && seg2 === 'resume') {
      const res = await resumeSellerBillingSubscription(env.DB, sellerId, seg1);
      if (!res.ok) {
        return jsonRes({ success: false, code: res.code, error: res.error }, res.httpStatus);
      }
      return jsonRes({ success: true, status: res.status, next_due_at: res.next_due_at });
    }

    // POST /api/seller/billing/subscriptions/:id/verify-sepay
    if (method === 'POST' && seg0 === 'subscriptions' && seg1 && seg2 === 'verify-sepay') {
      const res = await verifyCycleWithSepayApi(env.DB, env, { subscriptionId: seg1, sellerId });
      return jsonRes({ success: res.ok, matched: res.matched, checked: res.checked, message: res.message }, res.ok ? 200 : 400);
    }

    return jsonRes({ success: false, error: 'Endpoint not found.' }, 404);
  } catch (err: any) {
    if (err instanceof SellerSepayConfigError) {
      return jsonRes({ success: false, code: err.code, error: err.message }, err.httpStatus || 503);
    }
    return jsonRes({ success: false, error: err?.message || 'Failed to process store billing request.' }, 500);
  }
}
