/**
 * Single-Valued Universal QR Webhook Endpoint — GET / POST / OPTIONS /api/webhooks/qr/:slug/seller/:sellerId (Phase 8.3)
 * - GET / OPTIONS: 200 { ok: true, status: "ready" } with 0 D1 reads/writes.
 * - POST:
 *   1. RAM bad-sig flood shield (> 8 fails/60s -> 429 for 5m, 0 D1 reads/writes).
 *   2. 60s RAM positive/negative gateway auth cache.
 *   3. Constant-time signature verification (0 D1 writes on invalid signatures).
 *   4. Valid signature + ping/unmatched returns 200 { ok: true, matched: false }.
 *   5. Event anti-replay UNIQUE(provider_code, external_tx_id) with 'CUSTOM:<gateway_id>' isolation.
 *   6. Settles matched child orders atomically via settleUniversalQrIntentAtomic('DIRECT_UNIVERSAL_QR').
 */
import {
  decryptGatewayCredentialsJson,
  findMatchingUniversalQrIntent,
  isUniversalQrBadSigLocked,
  lookupUniversalQrGatewayBySlugCached,
  recordUniversalQrBadSig,
  recordUniversalQrEventAtomic,
  resolveUniversalQrEventNamespace,
  settleUniversalQrIntentAtomic,
  verifyAndParseUniversalQrWebhook,
} from '../../../../../services/seller_universal_qr_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
  [k: string]: any;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Cache-Control': 'no-store',
};

const MAX_WEBHOOK_BYTES = 65_536;

export const onRequestOptions: PagesFunction = async () =>
  new Response(JSON.stringify({ ok: true, status: 'ready' }), { status: 200, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const slug = String(context.params?.slug || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const sellerId = String(context.params?.sellerId || '').trim();
  const url = new URL(context.request.url);
  // VMQ self-hosted callbacks arrive as signed GET query callbacks (?payId=...&reallyPrice=...&sign=...)
  if (slug === 'vmq' && url.searchParams.get('sign') && url.searchParams.get('payId')) {
    return onRequestPost(context);
  }
  return new Response(
    JSON.stringify({ ok: true, status: 'ready', slug, seller_id: sellerId }),
    { status: 200, headers: CORS_HEADERS }
  );
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const slug = String(params?.slug || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const sellerId = String(params?.sellerId || '').trim();
  const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';
  const bucketKey = `${clientIp}:${sellerId}:${slug}`;

  // 1. RAM bad-sig flood shield (0 D1 reads/writes when locked)
  const preLock = isUniversalQrBadSigLocked(bucketKey);
  if (preLock.locked) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Too many invalid webhook signatures', retry_after: preLock.retryAfterSec }),
      {
        status: 429,
        headers: { ...CORS_HEADERS, 'Retry-After': String(preLock.retryAfterSec) },
      }
    );
  }

  try {
    const isGetMethod = request.method.toUpperCase() === 'GET';
    let rawBody = '';
    if (!isGetMethod) {
      const contentLen = Number(request.headers.get('content-length') || 0);
      if (contentLen > MAX_WEBHOOK_BYTES) {
        return new Response(JSON.stringify({ ok: false, error: 'Payload too large (max 64 KB)' }), { status: 413, headers: CORS_HEADERS });
      }
      const rawBytes = new Uint8Array(await request.arrayBuffer());
      if (rawBytes.byteLength > MAX_WEBHOOK_BYTES) {
        return new Response(JSON.stringify({ ok: false, error: 'Payload too large (max 64 KB)' }), { status: 413, headers: CORS_HEADERS });
      }
      rawBody = new TextDecoder().decode(rawBytes);
    }

    // 2. RAM 60s positive/negative gateway lookup cache
    const gateway = await lookupUniversalQrGatewayBySlugCached(env.DB, sellerId, slug);
    if (!gateway) {
      const trip = recordUniversalQrBadSig(bucketKey);
      return new Response(
        JSON.stringify({ ok: false, error: 'Gateway not configured' }),
        {
          status: trip.locked ? 429 : 404,
          headers: trip.locked ? { ...CORS_HEADERS, 'Retry-After': String(trip.retryAfterSec) } : CORS_HEADERS,
        }
      );
    }

    // 3. Decrypt secrets & verify signature in constant time BEFORE checking enabled/lock state (0 D1 writes on failure)
    const creds = await decryptGatewayCredentialsJson(gateway.credentials_encrypted, env.MARKETPLACE_CODE_KEY);
    const verified = await verifyAndParseUniversalQrWebhook({
      request,
      rawBody,
      gateway,
      creds,
    });

    if (!verified.verified) {
      const trip = recordUniversalQrBadSig(bucketKey);
      return new Response(
        JSON.stringify({ ok: false, error: verified.reason || 'Invalid webhook signature' }),
        {
          status: trip.locked ? 429 : 401,
          headers: trip.locked ? { ...CORS_HEADERS, 'Retry-After': String(trip.retryAfterSec) } : CORS_HEADERS,
        }
      );
    }

    // SEC-05: Enforce admin_locked / is_enabled strictly AFTER rate-limit + constant-time signature verification
    if (Number(gateway.admin_locked || 0) === 1 || Number(gateway.is_enabled || 0) !== 1) {
      return new Response(
        JSON.stringify({ ok: false, code: 'GATEWAY_DISABLED_OR_LOCKED', error: 'Gateway is disabled or admin-locked' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 4. Process each verified event (test ping or real payment)
    if (verified.events.length === 0 || verified.events.every((e) => e.isTestPing)) {
      return new Response(
        JSON.stringify({ ok: true, matched: false, ping: true }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const eventNamespace = resolveUniversalQrEventNamespace(gateway.provider_code, gateway.id);
    const results: Array<{ tx_id: string; matched: boolean; status: string; intent_id?: string }> = [];

    for (const ev of verified.events) {
      if (ev.isTestPing || !ev.externalTxId) {
        results.push({ tx_id: ev.externalTxId || 'ping', matched: false, status: 'PING' });
        continue;
      }

      if (ev.missingCurrency || !String(ev.currency || '').trim()) {
        results.push({ tx_id: ev.externalTxId, matched: false, status: 'MISSING_WEBHOOK_CURRENCY' });
        continue;
      }

      const { intent, isLate } = await findMatchingUniversalQrIntent({
        db: env.DB,
        sellerId,
        gateway,
        event: ev,
      });

      const evCurrencyUpper = String(ev.currency || '').trim().toUpperCase();
      const intentCurrencyUpper = intent ? String(intent.settlement_currency || '').trim().toUpperCase() : '';
      const isAlreadyClosed = Boolean(intent && (intent.status === 'PAID' || intent.status === 'CANCELLED'));
      const isCurrencyMismatch = Boolean(intent && !isAlreadyClosed && evCurrencyUpper !== intentCurrencyUpper);
      const isGatewayMismatch = Boolean(
        intent && !isAlreadyClosed && !isCurrencyMismatch && String(intent.gateway_id) !== String(gateway.id)
      );

      const processResult = !intent
        ? 'UNMATCHED'
        : isAlreadyClosed
          ? 'ALREADY_PAID'
          : isCurrencyMismatch
            ? 'CURRENCY_MISMATCH'
            : isGatewayMismatch
              ? 'GATEWAY_MISMATCH'
              : isLate
                ? 'LATE_PAID_REVIEW'
                : ev.receivedMinorAmount < intent.payable_minor_amount
                  ? 'UNDERPAID'
                  : 'SETTLED';

      const initialRecordStatus = processResult === 'SETTLED' ? 'PENDING_SETTLE' : processResult;
      const evRecord = await recordUniversalQrEventAtomic({
        db: env.DB,
        eventNamespace,
        externalTxId: ev.externalTxId,
        sellerId,
        intentId: intent ? intent.id : null,
        receivedMinorAmount: ev.receivedMinorAmount,
        currency: evCurrencyUpper,
        processResult: initialRecordStatus,
        rawPayloadForDigest: rawBody || `${eventNamespace}:${ev.externalTxId}`,
      });

      if (evRecord.duplicate) {
        results.push({ tx_id: ev.externalTxId, matched: Boolean(intent), status: 'DUPLICATE_REPLAY', ...(intent ? { intent_id: intent.id } : {}) });
        continue;
      }

      if (!intent) {
        results.push({ tx_id: ev.externalTxId, matched: false, status: 'UNMATCHED' });
        continue;
      }

      if (isAlreadyClosed) {
        results.push({ tx_id: ev.externalTxId, matched: true, status: 'ALREADY_PAID', intent_id: intent.id });
        continue;
      }

      const nowIso = new Date().toISOString();
      if (isCurrencyMismatch) {
        // Keep CHECK constraint ('MANUAL_REVIEW') and NEVER overwrite paid_minor_amount with foreign minor units
        await env.DB.prepare(
          "UPDATE seller_qr_payment_intents SET status = 'MANUAL_REVIEW', updated_at = ? WHERE id = ? AND status IN ('PENDING', 'EXPIRED')"
        )
          .bind(nowIso, intent.id)
          .run();
        results.push({ tx_id: ev.externalTxId, matched: true, status: 'CURRENCY_MISMATCH', intent_id: intent.id });
        continue;
      }

      if (isGatewayMismatch) {
        await env.DB.prepare(
          "UPDATE seller_qr_payment_intents SET status = 'MANUAL_REVIEW', updated_at = ? WHERE id = ? AND status IN ('PENDING', 'EXPIRED')"
        )
          .bind(nowIso, intent.id)
          .run();
        results.push({ tx_id: ev.externalTxId, matched: true, status: 'GATEWAY_MISMATCH', intent_id: intent.id });
        continue;
      }

      if (isLate) {
        await env.DB.prepare(
          "UPDATE seller_qr_payment_intents SET status = 'LATE_PAID_REVIEW', paid_minor_amount = ?, updated_at = ? WHERE id = ? AND status IN ('PENDING', 'EXPIRED')"
        )
          .bind(ev.receivedMinorAmount, nowIso, intent.id)
          .run();
        results.push({ tx_id: ev.externalTxId, matched: true, status: 'LATE_PAID_REVIEW', intent_id: intent.id });
        continue;
      }

      if (ev.receivedMinorAmount < intent.payable_minor_amount) {
        await env.DB.prepare(
          "UPDATE seller_qr_payment_intents SET status = 'UNDERPAID', paid_minor_amount = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
        )
          .bind(ev.receivedMinorAmount, nowIso, intent.id)
          .run();
        results.push({ tx_id: ev.externalTxId, matched: true, status: 'UNDERPAID', intent_id: intent.id });
        continue;
      }

      const settleRes = await settleUniversalQrIntentAtomic({
        db: env.DB,
        env,
        intent,
        paidMinorAmount: ev.receivedMinorAmount,
        gatewayTransId: `${eventNamespace}:${ev.externalTxId}`,
        actorTag: `qr_webhook:${slug}`,
        ctx: context as any,
      });

      if (settleRes.noPendingOrders) {
        await env.DB.prepare(
          "UPDATE seller_qr_payment_intents SET status = 'LATE_PAID_REVIEW', paid_minor_amount = ?, updated_at = ? WHERE id = ? AND status IN ('PENDING', 'UNDERPAID', 'MANUAL_REVIEW', 'EXPIRED')"
        )
          .bind(ev.receivedMinorAmount, new Date().toISOString(), intent.id)
          .run()
          .catch(() => {});
        await env.DB.prepare(
          "UPDATE seller_qr_webhook_events SET process_result = 'LATE_PAID_REVIEW' WHERE id = ?"
        )
          .bind(evRecord.eventId)
          .run()
          .catch(() => {});
        results.push({ tx_id: ev.externalTxId, matched: true, status: 'LATE_PAID_REVIEW', intent_id: intent.id });
        continue;
      }

      await env.DB.prepare(
        "UPDATE seller_qr_webhook_events SET process_result = 'SETTLED' WHERE id = ?"
      )
        .bind(evRecord.eventId)
        .run()
        .catch(() => {});

      results.push({ tx_id: ev.externalTxId, matched: true, status: 'PAID', intent_id: intent.id });
    }

    const anyMatched = results.some((r) => r.matched);
    const plainAckBySlug: Record<string, string> = {
      vmq: 'success',
      ecpay: '1|OK',
      tpay: 'TRUE',
    };
    const plainAck = plainAckBySlug[slug];
    if (plainAck) {
      return new Response(plainAck, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Qr-Matched': anyMatched ? '1' : '0',
          'X-Qr-Result-Status': String(results[0]?.status || 'OK'),
        },
      });
    }
    return new Response(
      JSON.stringify({ ok: true, matched: anyMatched, results }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch {
    return new Response(
      JSON.stringify({ ok: false, error: 'Webhook processing error' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
