import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../../services/d1_ip_rate_limit';
import {
  DealHunterProviderRow,
  DealProviderId,
  SellerGatewayConfigError,
  createPendingDealHunterConversion,
  decryptCredentialsMap,
  ensureDealHunterSchema,
  refreshPendingDealHunterConversionAmounts,
  settleDealHunterConversionAtomic,
  timingSafeEqualStr,
} from '../../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
}

const ALLOW_METHODS = 'POST, OPTIONS';
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW_METHODS,
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Webhook-Secret, X-Deal-Hunter-Signature, X-Signature-Hmac256',
};

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }),
    { status: 405, headers: { ...HEADERS, Allow: ALLOW_METHODS } }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW_METHODS } });

function normalizeWebhookProviderParam(rawParam: string): DealProviderId | null {
  const clean = String(rawParam || '').trim().toUpperCase().replace(/-/g, '_');
  if (clean === 'ACCESSTRADE') return 'ACCESSTRADE';
  if (clean === 'SHOPEE' || clean === 'SHOPEE_OPENAPI') return 'SHOPEE_OPENAPI';
  if (clean === 'TIKTOK' || clean === 'TIKTOK_PARTNER') return 'TIKTOK_PARTNER';
  if (clean === 'D1_CATALOG') return 'D1_CATALOG';
  return null;
}

async function computeHmacSha256Hex(secret: string, rawBody: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

const MAX_WEBHOOK_BODY_BYTES = 65536;

async function readRequestTextBounded(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; status: number; code: string; error: string }> {
  const rawLen = request.headers.get('Content-Length');
  if (rawLen !== null && rawLen.trim() !== '') {
    const parsedLen = Number(rawLen);
    if (Number.isFinite(parsedLen) && parsedLen > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Postback payload exceeds maximum limit of ${maxBytes} bytes.`,
      };
    }
  }

  if (!request.body) {
    return { ok: true, text: '' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 413,
            code: 'PAYLOAD_TOO_LARGE',
            error: `Postback payload exceeds maximum limit of ${maxBytes} bytes.`,
          };
        }
        chunks.push(value);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore if stream already closed/cancelled
    }
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, text: new TextDecoder('utf-8').decode(merged) };
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  if (request.method.toUpperCase() !== 'POST') {
    return methodNotAllowed();
  }

  try {
    // LOW-1 (H1-3): Validate provider param, signature-header presence, and Content-Length <= 64 KB
    // BEFORE touching D1 (consumeD1RateBucket / ensureDealHunterSchema / SELECT) or reading body,
    // guaranteeing 0 D1 prepares for unsigned or oversized spoofed requests.
    const rawProviderSeg =
      String((params as any)?.provider || '') ||
      new URL(request.url).pathname.split('/').filter(Boolean).pop() ||
      '';
    const providerId = normalizeWebhookProviderParam(rawProviderSeg);
    if (!providerId) {
      return new Response(
        JSON.stringify({ success: false, code: 'UNKNOWN_PROVIDER', error: 'Invalid Postback provider.' }),
        { status: 404, headers: HEADERS }
      );
    }

    const directSecretCandidate = String(
      request.headers.get('X-Webhook-Secret') ||
        request.headers.get('X-Deal-Hunter-Signature') ||
        request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ||
        ''
    ).trim();
    const hmacCandidate = String(request.headers.get('X-Signature-Hmac256') || '')
      .trim()
      .toLowerCase();

    if (!directSecretCandidate && !hmacCandidate) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_WEBHOOK_SIGNATURE',
          error: 'Missing Postback authentication signature header.',
        }),
        { status: 401, headers: HEADERS }
      );
    }

    const rawContentLen = request.headers.get('Content-Length');
    if (rawContentLen !== null && rawContentLen.trim() !== '') {
      const parsedContentLen = Number(rawContentLen);
      if (Number.isFinite(parsedContentLen) && parsedContentLen > MAX_WEBHOOK_BODY_BYTES) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PAYLOAD_TOO_LARGE',
            error: `Postback payload exceeds maximum limit of ${MAX_WEBHOOK_BODY_BYTES} bytes.`,
          }),
          { status: 413, headers: HEADERS }
        );
      }
    }

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    const bucketKey = await resolveRateLimitClientKey(request);
    const rate = await consumeD1RateBucket(env.DB, bucketKey, 'DEAL_HUNTER_WEBHOOK', 60, 60);
    if (!rate.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: rate.code,
          error: 'Webhook request rate limit exceeded.',
        }),
        {
          status: rate.status,
          headers: rate.retryAfter ? { ...HEADERS, 'Retry-After': String(rate.retryAfter) } : HEADERS,
        }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const providerRow = await env.DB.prepare(
      'SELECT * FROM deal_hunter_providers WHERE provider_id = ? LIMIT 1'
    )
      .bind(providerId)
      .first<DealHunterProviderRow>();

    if (!providerRow || !providerRow.encrypted_credentials_json) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'WEBHOOK_UNCONFIGURED',
          error: `Postback provider ${providerId} has no secret key configured (Fail-Closed).`,
        }),
        { status: 503, headers: HEADERS }
      );
    }

    let creds: Record<string, string>;
    try {
      creds = await decryptCredentialsMap(providerRow.encrypted_credentials_json, env.MARKETPLACE_CODE_KEY);
    } catch (err: any) {
      if (err instanceof SellerGatewayConfigError) {
        return new Response(
          JSON.stringify({ success: false, code: 'WEBHOOK_KEY_MISCONFIGURED', error: err.message }),
          { status: 503, headers: HEADERS }
        );
      }
      return new Response(
        JSON.stringify({ success: false, code: 'WEBHOOK_UNCONFIGURED', error: 'Unable to decrypt Postback secret.' }),
        { status: 503, headers: HEADERS }
      );
    }

    const expectedSecret = String(creds.postback_secret || creds.webhook_secret || '').trim();
    if (expectedSecret.length < 12) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'WEBHOOK_UNCONFIGURED',
          error: `Postback provider ${providerId} lacks a valid postback_secret (>= 12 characters).`,
        }),
        { status: 503, headers: HEADERS }
      );
    }

    const directValid = directSecretCandidate
      ? timingSafeEqualStr(directSecretCandidate, expectedSecret)
      : false;
    if (!directValid && !hmacCandidate) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_WEBHOOK_SIGNATURE',
          error: 'Invalid Postback authentication signature.',
        }),
        { status: 401, headers: HEADERS }
      );
    }

    const bodyRead = await readRequestTextBounded(request, MAX_WEBHOOK_BODY_BYTES);
    if (!bodyRead.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: bodyRead.code,
          error: bodyRead.error,
        }),
        { status: bodyRead.status, headers: HEADERS }
      );
    }
    const rawBodyText = bodyRead.text;

    let signatureValid = directValid;
    if (!signatureValid && hmacCandidate) {
      const expectedHmac = (await computeHmacSha256Hex(expectedSecret, rawBodyText)).toLowerCase();
      signatureValid = timingSafeEqualStr(hmacCandidate, expectedHmac);
    }

    if (!signatureValid) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_WEBHOOK_SIGNATURE',
          error: 'Invalid Postback authentication signature.',
        }),
        { status: 401, headers: HEADERS }
      );
    }

    // SEC-05: Enforce provider enabled state strictly AFTER rate-limit + constant-time signature verification
    if (Number(providerRow.enabled) !== 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PROVIDER_DISABLED',
          error: `Postback provider ${providerId} is currently disabled in Platform Admin.`,
        }),
        { status: 503, headers: HEADERS }
      );
    }

    let payload: any = null;
    try {
      payload = JSON.parse(rawBodyText || '{}');
    } catch {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Postback payload is not valid JSON.' }),
        { status: 400, headers: HEADERS }
      );
    }

    const externalOrderId = String(
      payload.external_order_id || payload.order_id || payload.conversion_id || payload.transaction_id || ''
    ).trim();
    const clickCode = String(
      payload.click_code || payload.sub_id || payload.aff_sid || payload.utm_content || ''
    ).trim() || null;
    const orderAmountVnd = Math.max(
      0,
      Math.round(Number(payload.order_amount_vnd ?? payload.sale_amount ?? payload.amount ?? 0))
    );
    const grossCommissionVnd = Math.max(
      0,
      Math.round(Number(payload.gross_commission_vnd ?? payload.pub_commission ?? payload.commission ?? 0))
    );

    const incomingStatus = String(payload.status || payload.order_status || 'PENDING')
      .trim()
      .toUpperCase();
    const isApproveStatus = incomingStatus === 'APPROVED' || incomingStatus === 'COMPLETED';
    const isRejectStatus =
      incomingStatus === 'REJECTED' ||
      incomingStatus === 'CANCELLED' ||
      incomingStatus === 'CANCELED' ||
      incomingStatus === 'REFUNDED';
    const rejectReason = String(
      payload.reject_reason || payload.reason || `Postback status: ${incomingStatus}`
    )
      .trim()
      .slice(0, 500);
    const autoSettleEnabled = Number(providerRow.auto_settle_postback) === 1;
    const webhookActor = `WEBHOOK_AUTO_${providerId}`;

    const created = await createPendingDealHunterConversion({
      db: env.DB,
      provider: providerId,
      externalOrderId,
      clickCode,
      orderAmountVnd,
      grossCommissionVnd,
    });

    // P1-6 (H1-1): 2-phase affiliate postback lifecycle on existing (provider, external_order_id)
    if (!created.ok) {
      if (created.code === 'DUPLICATE_EXTERNAL_ORDER' && (isApproveStatus || isRejectStatus)) {
        const existing = await env.DB.prepare(
          'SELECT * FROM deal_hunter_conversions WHERE provider = ? AND external_order_id = ? LIMIT 1'
        )
          .bind(providerId, externalOrderId)
          .first<any>();

        if (existing) {
          const existingStatus = String(existing.status || '').toUpperCase();
          const targetTerminalStatus = isApproveStatus ? 'APPROVED' : 'REJECTED';

          if (existingStatus === targetTerminalStatus) {
            return new Response(
              JSON.stringify({
                success: true,
                idempotent: true,
                provider: providerId,
                conversion: existing,
              }),
              { status: 200, headers: HEADERS }
            );
          }

          if (existingStatus === 'PENDING') {
            if (isRejectStatus) {
              const rejected = await settleDealHunterConversionAtomic(
                env.DB,
                existing.id,
                'REJECT',
                webhookActor,
                rejectReason
              );
              if (!rejected.ok || !rejected.conversion) {
                return new Response(
                  JSON.stringify({
                    success: false,
                    code: rejected.code || 'AUTO_REJECT_FAILED',
                    error: rejected.error || 'Unable to transition reconciliation record to REJECTED.',
                  }),
                  { status: rejected.statusCode || 500, headers: HEADERS }
                );
              }
              return new Response(
                JSON.stringify({
                  success: true,
                  transitioned: true,
                  provider: providerId,
                  conversion: rejected.conversion,
                }),
                { status: 200, headers: HEADERS }
              );
            }

            let workingConversion = existing;
            if (isApproveStatus && (orderAmountVnd > 0 || grossCommissionVnd > 0)) {
              workingConversion = await refreshPendingDealHunterConversionAmounts(
                env.DB,
                existing,
                orderAmountVnd,
                grossCommissionVnd
              );
            }

            if (isApproveStatus && autoSettleEnabled) {
              const settled = await settleDealHunterConversionAtomic(
                env.DB,
                workingConversion.id,
                'APPROVE',
                webhookActor
              );
              if (!settled.ok || !settled.conversion) {
                return new Response(
                  JSON.stringify({
                    success: false,
                    code: settled.code || 'AUTO_SETTLE_FAILED',
                    error: settled.error || 'Unable to automatically settle reconciliation record.',
                  }),
                  { status: settled.statusCode || 500, headers: HEADERS }
                );
              }
              return new Response(
                JSON.stringify({
                  success: true,
                  transitioned: true,
                  provider: providerId,
                  conversion: settled.conversion,
                }),
                { status: 200, headers: HEADERS }
              );
            }

            // auto_settle_postback === 0: keep PENDING for manual Tier-0 settlement, acknowledge cleanly
            return new Response(
              JSON.stringify({
                success: true,
                pending_manual_settle: true,
                provider: providerId,
                conversion: workingConversion,
              }),
              { status: 200, headers: HEADERS }
            );
          }

          // Conflicting terminal state (e.g., APPROVED -> REJECTED or REJECTED -> APPROVED)
          return new Response(
            JSON.stringify({
              success: false,
              code: 'CONVERSION_STATE_CONFLICT',
              error: `Order (${providerId}: ${externalOrderId}) is already finalized as ${existingStatus} and cannot transition to ${targetTerminalStatus}.`,
            }),
            { status: 409, headers: HEADERS }
          );
        }
      }

      return new Response(
        JSON.stringify({ success: false, code: created.code, error: created.error }),
        { status: created.statusCode, headers: HEADERS }
      );
    }

    let finalConversion = created.conversion;

    if (isRejectStatus && finalConversion?.id) {
      const rejected = await settleDealHunterConversionAtomic(
        env.DB,
        finalConversion.id,
        'REJECT',
        webhookActor,
        rejectReason
      );
      if (!rejected.ok || !rejected.conversion) {
        return new Response(
          JSON.stringify({
            success: false,
            code: rejected.code || 'AUTO_REJECT_FAILED',
            error: rejected.error || 'Unable to reject newly created reconciliation record.',
            conversion_id: finalConversion.id,
          }),
          { status: rejected.statusCode || 500, headers: HEADERS }
        );
      }
      finalConversion = rejected.conversion;
    } else if (autoSettleEnabled && isApproveStatus && finalConversion?.id) {
      const settled = await settleDealHunterConversionAtomic(
        env.DB,
        finalConversion.id,
        'APPROVE',
        webhookActor
      );
      if (!settled.ok || !settled.conversion) {
        return new Response(
          JSON.stringify({
            success: false,
            code: settled.code || 'AUTO_SETTLE_FAILED',
            error: settled.error || 'Unable to automatically settle reconciliation record.',
            conversion_id: finalConversion.id,
          }),
          { status: settled.statusCode || 500, headers: HEADERS }
        );
      }
      finalConversion = settled.conversion;
    }

    return new Response(
      JSON.stringify({
        success: true,
        provider: providerId,
        conversion: finalConversion,
      }),
      { status: 201, headers: HEADERS }
    );
  } catch (err: any) {
    console.error('[Deal Hunter Postback Webhook error]', err);
    return new Response(
      JSON.stringify({ success: false, code: 'WEBHOOK_ERROR', error: 'Internal server error processing Deal Hunter Postback.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'POST') return onRequestPost(context);
  return methodNotAllowed();
};
