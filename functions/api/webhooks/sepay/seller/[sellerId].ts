import { readJsonBodyWithLimit } from '../../../../services/security_utils';
import {
  SEPAY_WEBHOOK_FAIL_LIMIT_1H,
  SellerSepayConfigRow,
  ensureSellerSepaySchema,
  evaluateSepayWebhookRateLimit,
  hashSecretSha256,
  settleDirectSepayTransfer,
  timingSafeEqualStr,
} from '../../../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Apikey, apikey, x-api-key, X-Api-Key, X-Sepay-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { params, env } = context;
  const sellerId = String(params?.sellerId || '').trim();
  if (!sellerId || !env.DB) {
    return new Response(
      JSON.stringify({ success: false, error: 'Missing sellerId or D1 is not ready.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  }
  await ensureSellerSepaySchema(env.DB);
  const cfg = await env.DB.prepare(
    'SELECT seller_id, is_enabled, admin_locked, webhook_key_hash FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1'
  )
    .bind(sellerId)
    .first<Pick<SellerSepayConfigRow, 'seller_id' | 'is_enabled' | 'admin_locked' | 'webhook_key_hash'>>();

  return new Response(
    JSON.stringify({
      success: true,
      status: 'ONLINE',
      endpoint: 'Seller Direct SePay Webhook Receiver (DIRECT_SEPAY)',
      seller_id: sellerId,
      configured: Boolean(cfg && cfg.webhook_key_hash),
      is_enabled: Boolean(cfg && Number(cfg.is_enabled) === 1),
      admin_locked: Boolean(cfg && Number(cfg.admin_locked) === 1),
      timestamp: new Date().toISOString(),
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const sellerId = String(params?.sellerId || '').trim();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Cloudflare D1 database is not ready.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }
    if (!sellerId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing store identifier (sellerId).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await ensureSellerSepaySchema(env.DB);

    const cfg = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(sellerId)
      .first<SellerSepayConfigRow>();

    if (!cfg || !cfg.webhook_key_hash) {
      return new Response(
        JSON.stringify({ success: false, error: 'Store has not configured a dedicated SePay Webhook.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (Number(cfg.admin_locked) === 1) {
      try {
        const { dispatchBillingAlert } = await import('../../../../services/billing_service');
        await dispatchBillingAlert(env.DB, env as any, {
          sellerId,
          eventType: 'sepay_gateway_issue',
          webhookEventName: 'billing.sepay_gateway_issue',
          title: 'Direct SePay Gateway Locked',
          message: 'SePay Webhook delivered a transaction, but this store\'s SePay gateway is temporarily locked by an administrator.',
          payloadData: { http_status: 403, reason: 'ADMIN_LOCKED' },
        });
      } catch {}
      return new Response(
        JSON.stringify({ success: false, error: 'Store dedicated SePay gateway is temporarily locked by an administrator.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const rateLimit = evaluateSepayWebhookRateLimit(cfg);
    if (rateLimit.blocked) {
      try {
        const { dispatchBillingAlert } = await import('../../../../services/billing_service');
        await dispatchBillingAlert(env.DB, env as any, {
          sellerId,
          eventType: 'sepay_gateway_issue',
          webhookEventName: 'billing.sepay_gateway_issue',
          title: 'Direct SePay Webhook Rate Limited (429)',
          message: `Detected ${SEPAY_WEBHOOK_FAIL_LIMIT_1H} invalid Webhook key attempts within 1 hour. Please rotate to a new Webhook key in Seller Portal.`,
          payloadData: { http_status: 429, retry_after_seconds: rateLimit.retryAfterSeconds },
        });
      } catch {}
      return new Response(
        JSON.stringify({
          success: false,
          code: 'RATE_LIMITED',
          retry_after_seconds: rateLimit.retryAfterSeconds,
          error: `Exceeded ${SEPAY_WEBHOOK_FAIL_LIMIT_1H} failed authentication attempts within 1 hour. Please retry in ${rateLimit.retryAfterSeconds} seconds or rotate your Webhook key.`,
          seller_id: sellerId,
        }),
        {
          status: 429,
          headers: {
            ...CORS_HEADERS,
            'Retry-After': String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    // Reject api_key/key in URL query string to prevent leakage in access & proxy logs
    const url = new URL(request.url);
    if (url.searchParams.has('api_key') || url.searchParams.has('apiKey') || url.searchParams.has('key')) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'QUERY_KEY_FORBIDDEN',
          error: 'Webhook authentication via URL query parameter (?api_key=...) is prohibited to prevent log exposure. Pass the key via Authorization or X-Api-Key header.',
          seller_id: sellerId,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Enforce 64 KB JSON body size limit before parsing (memory DoS protection)
    const bodyRead = await readJsonBodyWithLimit<any>(request, 65536);
    if (!bodyRead.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: bodyRead.code,
          error: bodyRead.error,
          seller_id: sellerId,
        }),
        { status: bodyRead.status, headers: CORS_HEADERS }
      );
    }
    const payload: any = bodyRead.data && typeof bodyRead.data === 'object' ? bodyRead.data : {};

    const transactionId = String(
      payload.id || payload.transactionId || payload.transaction_id || payload.referenceCode || payload.code || ''
    ).trim();
    const amount = Math.round(
      Number(payload.transferAmount || payload.transfer_amount || payload.amount || payload.amount_in || 0)
    );
    const content = String(
      payload.content || payload.transaction_content || payload.description || payload.memo || ''
    ).trim();
    const gateway = String(payload.gateway || payload.bank_brand_name || payload.bank || cfg.bank_name || 'SePay').trim();
    const accountNumber = String(
      payload.accountNumber || payload.account_number || payload.subAccount || payload.sub_account || ''
    ).trim();
    const transferType = String(payload.transferType || payload.transfer_type || 'in').toLowerCase();

    const incomingApiKey = (
      request.headers.get('Authorization') ||
      request.headers.get('apikey') ||
      request.headers.get('Apikey') ||
      request.headers.get('x-api-key') ||
      request.headers.get('X-Api-Key') ||
      request.headers.get('x-sepay-key') ||
      request.headers.get('x-webhook-secret') ||
      ''
    )
      .trim()
      .replace(/^Bearer\s+/i, '')
      .replace(/^Apikey\s+/i, '')
      .trim();

    const incomingHash = incomingApiKey ? await hashSecretSha256(incomingApiKey) : '';
    const isAuthorized = Boolean(incomingHash && timingSafeEqualStr(incomingHash, cfg.webhook_key_hash));

    if (!isAuthorized) {
      // Only increment rate-limit counter; NEVER write unauthenticated spoofed payloads to seller_sepay_transactions (D1 write-amplification DoS protection)
      const nowIso = new Date().toISOString();
      if (!rateLimit.windowActive || Number(cfg.unauth_fail_count_1h || 0) <= 0) {
        await env.DB.prepare(`
          UPDATE seller_sepay_configs
          SET unauth_fail_count_1h = 1,
              unauth_fail_window_started_at = ?,
              updated_at = ?
          WHERE seller_id = ?
        `)
          .bind(nowIso, nowIso, sellerId)
          .run()
          .catch(() => {});
      } else {
        await env.DB.prepare(`
          UPDATE seller_sepay_configs
          SET unauth_fail_count_1h = unauth_fail_count_1h + 1,
              updated_at = ?
          WHERE seller_id = ?
        `)
          .bind(nowIso, sellerId)
          .run()
          .catch(() => {});
      }

      return new Response(
        JSON.stringify({
          success: false,
          error: 'Unauthorized: Invalid store SePay Webhook authentication key.',
          seller_id: sellerId,
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (Number(cfg.unauth_fail_count_1h || 0) > 0 || cfg.unauth_fail_window_started_at) {
      await env.DB.prepare(`
        UPDATE seller_sepay_configs
        SET unauth_fail_count_1h = 0,
            unauth_fail_window_started_at = NULL,
            updated_at = ?
        WHERE seller_id = ?
      `)
        .bind(new Date().toISOString(), sellerId)
        .run()
        .catch(() => {});
    }

    if (Number(cfg.is_enabled) !== 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_INACTIVE',
          error: 'Store Direct SePay gateway is currently disabled.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (transferType !== 'in' || amount <= 0) {
      return new Response(
        JSON.stringify({ success: true, message: 'Ignored outgoing transaction or amount <= 0.' }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (!transactionId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing transaction identifier (transaction_id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const result = await settleDirectSepayTransfer(env.DB, env, cfg, {
      sellerId,
      sepayTxId: transactionId,
      gateway,
      accountNumber,
      amount,
      content,
      source: 'webhook',
      ctx: context,
    });

    return new Response(JSON.stringify(result), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    console.error('[Seller SePay Webhook error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Error processing store SePay Webhook.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
