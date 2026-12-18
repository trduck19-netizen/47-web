import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { readJsonBodyWithLimit } from '../../../services/security_utils';
import {
  CarrierCode,
  normalizeCarrierCode,
  resolveShippingCredentials,
  ShippingCarrierEnv,
  timingSafeEqualShipping,
} from '../../../services/shipping_carrier_service';
import { resolveOrderForShipping, SHIP_CREATE_OP_PREFIX } from '../../../services/order_shipping_service';

interface Env extends ShippingCarrierEnv {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Shipping-Secret, X-Webhook-Secret, Token',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

type NormalizedShippingStatus =
  | 'CREATED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'RETURNED'
  | 'CANCELLED';

const SHIPPING_STATUS_RANK: Record<NormalizedShippingStatus, number> = {
  CREATED: 10,
  PICKED_UP: 20,
  IN_TRANSIT: 30,
  OUT_FOR_DELIVERY: 40,
  RETURNED: 90,
  CANCELLED: 90,
  DELIVERED: 100,
};

const SHIPPING_WH_EVENTS_READY = new WeakSet<object>();

async function ensureShippingWebhookEventsSchema(db: D1Database): Promise<void> {
  if (SHIPPING_WH_EVENTS_READY.has(db as unknown as object)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS shipping_webhook_events (
        id TEXT PRIMARY KEY,
        carrier TEXT NOT NULL,
        tracking_code TEXT NOT NULL,
        event_key TEXT NOT NULL,
        provider_event_id TEXT DEFAULT NULL,
        normalized_status TEXT NOT NULL,
        event_timestamp TEXT DEFAULT NULL,
        sync_status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK (sync_status IN ('PENDING', 'PROCESSED', 'FAILED')),
        last_error TEXT DEFAULT NULL,
        processed_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(carrier, tracking_code, event_key)
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE INDEX IF NOT EXISTS idx_shipping_wh_events_tracking
       ON shipping_webhook_events(tracking_code, created_at DESC)`
    )
    .run();
  SHIPPING_WH_EVENTS_READY.add(db as unknown as object);
}

function generateWebhookEventId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `swh_${Date.now()}_${hex}`;
}

function mapCarrierWebhookPayload(carrier: CarrierCode, body: any): {
  trackingCode: string;
  orderReference: string;
  status: NormalizedShippingStatus | null;
  statusTitle: string;
  description: string;
  providerEventId: string;
  rawStatusCode: string;
  eventTimestamp: string;
} {
  if (carrier === 'GHTK') {
    const trackingCode = String(body?.label_id || body?.tracking_code || body?.partner_id || '').trim();
    const orderReference = String(body?.partner_id || body?.order_id || '').trim();
    const rawStatusStr = String(body?.status_id ?? '').trim();
    const statusId = rawStatusStr !== '' ? Number(rawStatusStr) : Number.NaN;
    let status: NormalizedShippingStatus | null = null;
    if (statusId === -1) status = 'CANCELLED';
    else if (statusId === 1 || statusId === 2) status = 'CREATED';
    else if (statusId === 3) status = 'PICKED_UP';
    else if (statusId === 4) status = 'OUT_FOR_DELIVERY';
    else if (statusId === 5 || statusId === 6) status = 'DELIVERED';
    else if (statusId === 9 || statusId === 11 || statusId === 20 || statusId === 21) status = 'RETURNED';
    else if ([7, 8, 12, 13, 45, 123, 127, 128, 410].includes(statusId)) status = 'IN_TRANSIT';
    return {
      trackingCode,
      orderReference,
      status,
      statusTitle: `GHTK: ${status || 'UNKNOWN'}`,
      description: String(body?.reason || body?.action_time || `GHTK status update (code ${rawStatusStr || 'unknown'})`).trim(),
      providerEventId: String(body?.hash || body?.event_id || body?.webhook_id || body?.log_id || body?.LogID || '').trim(),
      rawStatusCode: rawStatusStr,
      eventTimestamp: String(body?.action_time || body?.timestamp || body?.updated_at || '').trim(),
    };
  }

  if (carrier === 'GHN') {
    const trackingCode = String(body?.OrderCode || body?.order_code || body?.tracking_code || '').trim();
    const orderReference = String(body?.ClientOrderCode || body?.client_order_code || body?.order_id || '').trim();
    const raw = String(body?.Status || body?.status || '').toLowerCase().trim();
    let status: NormalizedShippingStatus | null = null;
    if (raw === 'cancel' || raw === 'cancelled') status = 'CANCELLED';
    else if (raw === 'ready_to_pick' || raw === 'picking') status = 'CREATED';
    else if (raw === 'picked' || raw === 'storing') status = 'PICKED_UP';
    else if (raw === 'delivering' || raw === 'money_collect_delivering') status = 'OUT_FOR_DELIVERY';
    else if (raw === 'delivered') status = 'DELIVERED';
    else if (raw.includes('return') || raw === 'delivery_fail' || raw === 'exception' || raw === 'damage' || raw === 'lost') status = 'RETURNED';
    else if (['transporting', 'sorting', 'in_transit', 'money_collect_picking'].includes(raw)) status = 'IN_TRANSIT';
    return {
      trackingCode,
      orderReference,
      status,
      statusTitle: `GHN: ${status || 'UNKNOWN'}`,
      description: String(body?.Description || body?.Reason || `GHN status update (${raw || 'unknown'})`).trim(),
      providerEventId: String(body?.EventID || body?.event_id || body?.WebhookID || body?.webhook_id || body?.LogID || '').trim(),
      rawStatusCode: raw,
      eventTimestamp: String(body?.Time || body?.time || body?.updated_date || body?.timestamp || '').trim(),
    };
  }

  // Viettel Post (VTP)
  const data = body?.DATA || body?.data || body || {};
  const trackingCode = String(data?.ORDER_NUMBER || body?.tracking_code || '').trim();
  const orderReference = String(data?.ORDER_REFERENCE || body?.order_id || data?.ORDER_NUMBER || '').trim();
  const rawStatusStr = String(data?.ORDER_STATUS ?? '').trim();
  const vtpCode = rawStatusStr !== '' ? Number(rawStatusStr) : Number.NaN;
  let status: NormalizedShippingStatus | null = null;
  if (vtpCode === 107 || vtpCode === 201) status = 'CANCELLED';
  else if (vtpCode === 100 || vtpCode === 102 || vtpCode === 103) status = 'CREATED';
  else if (vtpCode === 105 || vtpCode === 200) status = 'PICKED_UP';
  else if (vtpCode === 500) status = 'OUT_FOR_DELIVERY';
  else if (vtpCode === 501) status = 'DELIVERED';
  else if (vtpCode === 502 || vtpCode === 504 || vtpCode === 505) status = 'RETURNED';
  else if ([104, 202, 300, 301, 302, 303, 320, 400].includes(vtpCode)) status = 'IN_TRANSIT';
  return {
    trackingCode,
    orderReference,
    status,
    statusTitle: `Viettel Post: ${status || 'UNKNOWN'}`,
    description: String(data?.NOTE || data?.STATUS_NAME || `Viettel Post status update (code ${rawStatusStr || 'unknown'})`).trim(),
    providerEventId: String(data?.EVENT_ID || data?.LOG_ID || body?.event_id || body?.webhook_id || body?.hash || '').trim(),
    rawStatusCode: rawStatusStr,
    eventTimestamp: String(data?.ORDER_STATUSDATE || body?.timestamp || '').trim(),
  };
}

function buildShippingEventKey(
  carrier: CarrierCode,
  parsed: ReturnType<typeof mapCarrierWebhookPayload>
): string {
  if (parsed.providerEventId) {
    return `${carrier}:eid:${parsed.providerEventId}`.slice(0, 240);
  }
  return `${carrier}:der:${parsed.status}:${parsed.rawStatusCode}:${parsed.eventTimestamp}:${parsed.description}`.slice(
    0,
    240
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * POST /api/webhooks/shipping/:carrier
 * Webhook receiving automated shipment tracking updates from GHTK / GHN / Viettel Post
 * - Fail-Closed shared secret & 64KB body cap
 * - Atomic durable deduplication via shipping_webhook_events (UNIQUE carrier, tracking_code, event_key)
 * - Monotonic status ranking (never downgrades DELIVERED or higher-rank terminal status)
 * - Single atomic env.DB.batch() syncing shipping_webhook_events + shipping_orders + orders + seller_orders
 * - Returns HTTP 500 on downstream sync error so carrier retries converge cleanly
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database unavailable' }), { status: 500, headers: CORS_HEADERS });
    }

    const creds = await resolveShippingCredentials(env);
    // S1.3: a configured-but-weak secret (< 16 chars) is treated as NOT configured (fail-closed).
    if (!creds.webhookSecret || String(creds.webhookSecret).trim().length < 16) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SHIPPING_WEBHOOK_SECRET_NOT_CONFIGURED',
          error: 'SHIPPING_WEBHOOK_SECRET is not configured. Shipping webhook is locked fail-closed until the secret is set.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const incomingSecret = String(
      request.headers.get('X-Shipping-Secret') ||
        request.headers.get('X-Webhook-Secret') ||
        request.headers.get('Token') ||
        request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ||
        url.searchParams.get('secret') ||
        ''
    ).trim();

    if (!incomingSecret || !timingSafeEqualShipping(incomingSecret, creds.webhookSecret)) {
      return new Response(
        JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Invalid shipping webhook secret.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);
    await ensureShippingWebhookEventsSchema(env.DB);

    const carrier = normalizeCarrierCode(String(params?.carrier || 'GHTK'));
    const contentType = String(request.headers.get('Content-Type') || '').toLowerCase();
    let body: any = null;
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const rawBytes = new Uint8Array(await request.arrayBuffer());
      if (rawBytes.byteLength > 65536) {
        return new Response(
          JSON.stringify({ success: false, code: 'PAYLOAD_TOO_LARGE', error: 'Webhook payload exceeds 64 KB limit.' }),
          { status: 413, headers: CORS_HEADERS }
        );
      }
      const rawText = new TextDecoder().decode(rawBytes);
      const sp = new URLSearchParams(rawText);
      const parsedForm: Record<string, string> = {};
      sp.forEach((v, k) => {
        parsedForm[k] = v;
      });
      body = Object.keys(parsedForm).length > 0 ? parsedForm : null;
    } else {
      const bodyRead = await readJsonBodyWithLimit<any>(request, 65536);
      if (!bodyRead.ok) {
        return new Response(
          JSON.stringify({ success: false, code: bodyRead.code, error: bodyRead.error }),
          { status: bodyRead.status, headers: CORS_HEADERS }
        );
      }
      body = bodyRead.data;
    }
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ success: false, error: 'JSON or form-urlencoded payload required' }), { status: 400, headers: CORS_HEADERS });
    }

    const parsed = mapCarrierWebhookPayload(carrier, body);
    if (!parsed.trackingCode) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing tracking code in carrier webhook payload.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!parsed.status) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'UNKNOWN_CARRIER_STATUS',
          carrier,
          raw_status_code: parsed.rawStatusCode,
          error: `Unrecognized ${carrier} webhook status code "${parsed.rawStatusCode}".`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let initialRow = await env.DB.prepare(
      'SELECT id, order_id, timeline_json, current_status, updated_at FROM shipping_orders WHERE tracking_code = ? LIMIT 1'
    )
      .bind(parsed.trackingCode)
      .first<any>();

    let autoHealedFromTimeout = false;
    // Auto-heal ONLY when createCarrierShipment timed out / is in-flight AND order has no tracking code yet AND carrier matches
    if (!initialRow && parsed.orderReference) {
      const matchedOrder = await resolveOrderForShipping(env.DB, parsed.orderReference).catch(() => null);
      let opStateKind = '';
      let opCarrier = '';
      if (matchedOrder) {
        const opRow = await env.DB.prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
          .bind(`${SHIP_CREATE_OP_PREFIX}${matchedOrder.orderId}`)
          .first<{ value?: string }>()
          .catch(() => null);
        if (opRow?.value) {
          try {
            const parsedOp = JSON.parse(opRow.value);
            opStateKind = String(parsedOp?.state || '').toUpperCase();
            opCarrier = parsedOp?.carrier ? normalizeCarrierCode(parsedOp.carrier) : '';
          } catch {}
        }
      }
      const canAutoHeal =
        Boolean(matchedOrder) &&
        matchedOrder!.isPhysical &&
        matchedOrder!.isPaidEligibleForShipment &&
        !matchedOrder!.trackingCode &&
        (matchedOrder!.carrierCode === carrier || opCarrier === carrier) &&
        (opStateKind === 'TIMEOUT_UNVERIFIED' || opStateKind === 'IN_FLIGHT');
      if (canAutoHeal && matchedOrder) {
        const healIso = new Date().toISOString();
        const healShipId = generateWebhookEventId().replace(/^swh_/, 'ship_wh_');
        const healTimeline = [
          {
            title: 'Tracking code synced from carrier webhook',
            description: `Recovered tracking code ${parsed.trackingCode} (${carrier}) for order #${matchedOrder.orderCode}.`,
            timestamp: healIso,
            completed: true,
            current: false,
            status: 'CREATED',
          },
        ];
        const healStmts: D1PreparedStatement[] = [
          env.DB.prepare(
            `INSERT OR IGNORE INTO shipping_orders (
               id, order_id, carrier, tracking_code, customer_name, customer_phone,
               destination_address, package_weight_grams, shipping_fee, current_status,
               timeline_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CREATED', ?, ?, ?)`
          ).bind(
            healShipId,
            matchedOrder.orderId,
            carrier,
            parsed.trackingCode,
            matchedOrder.recipientName || 'Customer',
            matchedOrder.recipientPhone || '0000000000',
            matchedOrder.recipientAddress || 'Vietnam',
            500 * Math.max(1, matchedOrder.quantity),
            matchedOrder.shippingFee,
            JSON.stringify(healTimeline),
            healIso,
            healIso
          ),
          env.DB.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(
            `${SHIP_CREATE_OP_PREFIX}${matchedOrder.orderId}`,
            JSON.stringify({
              v: 1,
              order_id: matchedOrder.orderId,
              last_op_id: 'webhook_recovery',
              state: 'CONFIRMED',
              carrier,
              tracking_code: parsed.trackingCode,
              error_code: null,
              error_message: null,
              lease_expires_at: null,
              updated_at: healIso,
            }),
            healIso
          ),
          matchedOrder.source === 'PLATFORM'
            ? env.DB.prepare(
                `UPDATE orders
                 SET tracking_code = COALESCE(NULLIF(tracking_code, ''), ?),
                     shipping_carrier = ?,
                     updated_at = ?
                 WHERE id = ?`
              ).bind(parsed.trackingCode, carrier, healIso, matchedOrder.orderId)
            : env.DB.prepare(
                `UPDATE seller_orders
                 SET tracking_code = COALESCE(NULLIF(tracking_code, ''), ?),
                     shipping_carrier = ?,
                     updated_at = ?
                 WHERE id = ?`
              ).bind(parsed.trackingCode, carrier, healIso, matchedOrder.orderId),
        ];
        let healBatchErr: any = null;
        try {
          await env.DB.batch(healStmts);
        } catch (err: any) {
          healBatchErr = err;
        }
        initialRow = await env.DB.prepare(
          'SELECT id, order_id, timeline_json, current_status, updated_at FROM shipping_orders WHERE tracking_code = ? LIMIT 1'
        )
          .bind(parsed.trackingCode)
          .first<any>();
        if (initialRow) {
          autoHealedFromTimeout = true;
        } else if (healBatchErr) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'SHIPPING_WEBHOOK_HEAL_FAILED',
              retryable: true,
              carrier,
              tracking_code: parsed.trackingCode,
              error: String(healBatchErr?.message || healBatchErr || 'Failed to persist auto-healed shipment row.'),
            }),
            { status: 500, headers: CORS_HEADERS }
          );
        }
      }
    }

    if (!initialRow) {
      return new Response(
        JSON.stringify({
          success: true,
          matched: false,
          carrier,
          tracking_code: parsed.trackingCode,
          message: 'Tracking code not found in shipping_orders (acknowledged).',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const eventKey = buildShippingEventKey(carrier, parsed);
    const claimNowIso = new Date().toISOString();

    // 1. Atomic durable event registration / claim
    const insertClaim = await env.DB.prepare(
      `INSERT OR IGNORE INTO shipping_webhook_events
         (id, carrier, tracking_code, event_key, provider_event_id, normalized_status, event_timestamp, sync_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`
    )
      .bind(
        generateWebhookEventId(),
        carrier,
        parsed.trackingCode,
        eventKey,
        parsed.providerEventId || null,
        parsed.status,
        parsed.eventTimestamp || null,
        claimNowIso,
        claimNowIso
      )
      .run();

    if (Number(insertClaim?.meta?.changes ?? 0) === 0) {
      // Event already exists in shipping_webhook_events: inspect state
      let existing = await env.DB.prepare(
        `SELECT id, sync_status, updated_at
         FROM shipping_webhook_events
         WHERE carrier = ? AND tracking_code = ? AND event_key = ?
         LIMIT 1`
      )
        .bind(carrier, parsed.trackingCode, eventKey)
        .first<any>();

      // If another concurrent request just claimed it and is finishing its batch, allow brief settle check
      if (existing && existing.sync_status === 'PENDING') {
        for (let w = 0; w < 2; w++) {
          await sleepMs(25);
          existing = await env.DB.prepare(
            `SELECT id, sync_status, updated_at
             FROM shipping_webhook_events
             WHERE carrier = ? AND tracking_code = ? AND event_key = ?
             LIMIT 1`
          )
            .bind(carrier, parsed.trackingCode, eventKey)
            .first<any>();
          if (!existing || existing.sync_status !== 'PENDING') break;
        }
      }

      if (existing && existing.sync_status === 'PROCESSED') {
        const latestRow = await env.DB.prepare(
          'SELECT order_id, current_status FROM shipping_orders WHERE tracking_code = ? LIMIT 1'
        )
          .bind(parsed.trackingCode)
          .first<any>();
        return new Response(
          JSON.stringify({
            success: true,
            matched: true,
            idempotent: true,
            carrier,
            tracking_code: parsed.trackingCode,
            order_id: latestRow?.order_id ?? initialRow.order_id,
            status: latestRow?.current_status ?? parsed.status,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const staleCutoffIso = new Date(Date.now() - 30_000).toISOString();
      const reclaim = await env.DB.prepare(
        `UPDATE shipping_webhook_events
         SET sync_status = 'PENDING', last_error = NULL, updated_at = ?
         WHERE carrier = ? AND tracking_code = ? AND event_key = ?
           AND (sync_status = 'FAILED' OR (sync_status = 'PENDING' AND updated_at <= ?))`
      )
        .bind(new Date().toISOString(), carrier, parsed.trackingCode, eventKey, staleCutoffIso)
        .run();

      if (Number(reclaim?.meta?.changes ?? 0) === 0) {
        const recheck = await env.DB.prepare(
          `SELECT sync_status FROM shipping_webhook_events
           WHERE carrier = ? AND tracking_code = ? AND event_key = ?
           LIMIT 1`
        )
          .bind(carrier, parsed.trackingCode, eventKey)
          .first<any>();
        if (recheck?.sync_status === 'PROCESSED') {
          return new Response(
            JSON.stringify({
              success: true,
              matched: true,
              idempotent: true,
              carrier,
              tracking_code: parsed.trackingCode,
              order_id: initialRow.order_id,
              status: initialRow.current_status || parsed.status,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SHIPPING_WEBHOOK_IN_FLIGHT',
            retryable: true,
            error: 'Webhook event is currently being processed by another worker.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    // 2. Atomic CAS commit across shipping_webhook_events + shipping_orders + orders + seller_orders
    const maxCasAttempts = 3;
    let finalEffectiveStatus: NormalizedShippingStatus = parsed.status;
    let finalDowngradePrevented = false;
    let finalOrderId = initialRow.order_id;

    for (let attempt = 1; attempt <= maxCasAttempts; attempt++) {
      const currentRow = await env.DB.prepare(
        'SELECT id, order_id, timeline_json, current_status, updated_at FROM shipping_orders WHERE tracking_code = ? LIMIT 1'
      )
        .bind(parsed.trackingCode)
        .first<any>();

      if (!currentRow) {
        await env.DB.prepare(
          `UPDATE shipping_webhook_events
           SET sync_status = 'PROCESSED', processed_at = ?, updated_at = ?
           WHERE carrier = ? AND tracking_code = ? AND event_key = ?`
        )
          .bind(new Date().toISOString(), new Date().toISOString(), carrier, parsed.trackingCode, eventKey)
          .run();
        return new Response(
          JSON.stringify({
            success: true,
            matched: false,
            carrier,
            tracking_code: parsed.trackingCode,
            message: 'Tracking code not found in shipping_orders (acknowledged).',
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      finalOrderId = currentRow.order_id;

      let timeline: any[] = [];
      try {
        const parsedTl = JSON.parse(currentRow.timeline_json || '[]');
        if (Array.isArray(parsedTl)) timeline = parsedTl;
      } catch {}

      // Legacy fallback: if timeline already contains this exact event_key from pre-0076 history
      if (timeline.some((step) => step && step.event_key === eventKey)) {
        const nowIso = new Date().toISOString();
        await env.DB.prepare(
          `UPDATE shipping_webhook_events
           SET sync_status = 'PROCESSED', processed_at = ?, last_error = NULL, updated_at = ?
           WHERE carrier = ? AND tracking_code = ? AND event_key = ?`
        )
          .bind(nowIso, nowIso, carrier, parsed.trackingCode, eventKey)
          .run();
        return new Response(
          JSON.stringify({
            success: true,
            matched: true,
            idempotent: true,
            carrier,
            tracking_code: parsed.trackingCode,
            order_id: currentRow.order_id,
            status: currentRow.current_status || parsed.status,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      const currentStatusUpper = String(currentRow.current_status || '').toUpperCase().trim();
      const currentRank = SHIPPING_STATUS_RANK[currentStatusUpper as NormalizedShippingStatus] ?? 0;
      const incomingRank = SHIPPING_STATUS_RANK[parsed.status] ?? 0;
      // CANCELLED and RETURNED are terminal for an in-place waybill: late DELIVERED/IN_TRANSIT/RETURNED webhooks MUST NOT revive or overwrite!
      const isTerminalWaybillViolation =
        (currentStatusUpper === 'CANCELLED' && parsed.status !== 'CANCELLED') ||
        (currentStatusUpper === 'RETURNED' && parsed.status !== 'RETURNED');
      const isDowngrade = isTerminalWaybillViolation || (currentRank > 0 && incomingRank < currentRank);
      const effectiveStatus: NormalizedShippingStatus = isDowngrade
        ? (currentStatusUpper as NormalizedShippingStatus)
        : parsed.status;
      finalEffectiveStatus = effectiveStatus;
      finalDowngradePrevented = isDowngrade;

      const prevUpdatedAt = String(currentRow.updated_at ?? '');
      let nowMs = Date.now();
      let nowIso = new Date(nowMs).toISOString();
      if (nowIso === prevUpdatedAt) {
        nowIso = new Date(nowMs + 1).toISOString();
      }

      const nextTimeline = isDowngrade
        ? [
            ...timeline,
            {
              event_key: eventKey,
              title: parsed.statusTitle,
              description: parsed.description,
              timestamp: nowIso,
              completed: true,
              current: false,
              status: parsed.status,
              downgrade_prevented: true,
            },
          ]
        : [
            ...timeline.map((step) => ({ ...step, current: false, completed: true })),
            {
              event_key: eventKey,
              title: parsed.statusTitle,
              description: parsed.description,
              timestamp: nowIso,
              completed: true,
              current: true,
              status: parsed.status,
            },
          ];

      const batchStmts: D1PreparedStatement[] = [
        // Statement 0: CAS guard on shipping_orders.updated_at + mark event PROCESSED atomically
        env.DB.prepare(
          `UPDATE shipping_webhook_events
           SET sync_status = CASE
                 WHEN (SELECT COALESCE(updated_at, '') FROM shipping_orders WHERE id = ?) = ? THEN 'PROCESSED'
                 ELSE NULL
               END,
               processed_at = ?, last_error = NULL, updated_at = ?
           WHERE carrier = ? AND tracking_code = ? AND event_key = ?`
        ).bind(currentRow.id, prevUpdatedAt, nowIso, nowIso, carrier, parsed.trackingCode, eventKey),
        // Statement 1: Update shipping_orders timeline & monotonic status
        env.DB.prepare(
          `UPDATE shipping_orders
           SET current_status = ?, timeline_json = ?, updated_at = ?
           WHERE id = ? AND COALESCE(updated_at, '') = ?`
        ).bind(effectiveStatus, JSON.stringify(nextTimeline), nowIso, currentRow.id, prevUpdatedAt),
      ];

      if (!isDowngrade) {
        const mappedOrderShippingStatus =
          effectiveStatus === 'DELIVERED'
            ? 'DELIVERED'
            : effectiveStatus === 'RETURNED'
              ? 'RETURNED'
              : effectiveStatus === 'CANCELLED'
                ? 'CANCELLED'
                : 'SHIPPING';

        const orderMatchKey = String(currentRow.order_id || '').trim();

        // For CANCELLED webhooks: delete the waybill creation lease FIRST (before tracking_code is cleared to NULL),
        // and guard strictly by parsed.trackingCode so a delayed CANCELLED webhook from an old superseded waybill
        // NEVER deletes the active replacement waybill's lease or clobbers the active replacement order!
        if (mappedOrderShippingStatus === 'CANCELLED') {
          batchStmts.push(
            env.DB.prepare(
              `DELETE FROM system_settings
               WHERE (
                 key = ?
                 OR key IN (
                   SELECT ? || id FROM seller_orders
                   WHERE tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?))
                   UNION
                   SELECT ? || id FROM orders
                   WHERE tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?))
                 )
               )
               AND json_extract(value, '$.tracking_code') = ?
               AND COALESCE(UPPER(json_extract(value, '$.state')), '') NOT IN ('IN_FLIGHT', 'TIMEOUT_UNVERIFIED')`
            ).bind(
              `${SHIP_CREATE_OP_PREFIX}${orderMatchKey}`,
              SHIP_CREATE_OP_PREFIX,
              parsed.trackingCode,
              orderMatchKey,
              orderMatchKey,
              orderMatchKey,
              SHIP_CREATE_OP_PREFIX,
              parsed.trackingCode,
              orderMatchKey,
              orderMatchKey,
              orderMatchKey,
              parsed.trackingCode
            )
          );
        }

        if (currentRow.order_id) {
          if (mappedOrderShippingStatus === 'DELIVERED') {
            batchStmts.push(
              env.DB.prepare(
                `UPDATE orders
                 SET shipping_status = 'DELIVERED',
                     status = CASE
                       WHEN COALESCE(UPPER(status), '') IN ('COMPLETED', 'REFUNDED', 'DISPUTED', 'REPORTED') THEN status
                       ELSE 'DELIVERED'
                     END,
                     updated_at = ?
                 WHERE (id = ? OR order_code = ?)
                   AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
                   AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'RETURNED', 'DISPUTED', 'REPORTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'PENDING', 'PENDING_PAYMENT', 'FAILED')
                   AND (COALESCE(UPPER(payment_status), '') = 'PAID' OR COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING', 'SHIPPING', 'HOLDING', 'DELIVERED', 'COMPLETED'))`
              ).bind(
                nowIso,
                currentRow.order_id,
                currentRow.order_id,
                parsed.trackingCode
              )
            );
          } else if (mappedOrderShippingStatus === 'CANCELLED') {
            batchStmts.push(
              env.DB.prepare(
                `UPDATE orders
                 SET shipping_status = 'CANCELLED',
                     tracking_code = CASE WHEN tracking_code = ? THEN NULL ELSE tracking_code END,
                     status = CASE
                       WHEN COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING', 'SHIPPING') THEN 'PROCESSING'
                       ELSE status
                     END,
                     updated_at = ?
                 WHERE (id = ? OR order_code = ?)
                   AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
                   AND COALESCE(UPPER(shipping_status), '') != 'DELIVERED'
                   AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'RETURNED', 'COMPLETED', 'DELIVERED', 'DISPUTED', 'REPORTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'PENDING', 'PENDING_PAYMENT', 'FAILED')`
              ).bind(parsed.trackingCode, nowIso, currentRow.order_id, currentRow.order_id, parsed.trackingCode)
            );
          } else {
            batchStmts.push(
              env.DB.prepare(
                `UPDATE orders
                 SET shipping_status = ?,
                     status = CASE
                       WHEN ? = 'SHIPPING' AND COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING') THEN 'SHIPPING'
                       WHEN ? = 'RETURNED' AND COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING', 'SHIPPING') THEN 'RETURNED'
                       ELSE status
                     END,
                     escrow_status = CASE
                       WHEN ? = 'RETURNED' AND UPPER(COALESCE(escrow_status, '')) IN ('HOLDING', 'HELD') THEN 'DISPUTED'
                       ELSE escrow_status
                     END,
                     hold_until = CASE
                       WHEN ? = 'RETURNED' THEN NULL
                       ELSE hold_until
                     END,
                     updated_at = ?
                 WHERE (id = ? OR order_code = ?)
                   AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
                   AND COALESCE(UPPER(shipping_status), '') != 'DELIVERED'
                   AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'COMPLETED', 'DELIVERED', 'DISPUTED', 'REPORTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'PENDING', 'PENDING_PAYMENT', 'FAILED')`
              ).bind(
                mappedOrderShippingStatus,
                mappedOrderShippingStatus,
                mappedOrderShippingStatus,
                mappedOrderShippingStatus,
                mappedOrderShippingStatus,
                nowIso,
                currentRow.order_id,
                currentRow.order_id,
                parsed.trackingCode
              )
            );
          }
        }

        if (mappedOrderShippingStatus === 'DELIVERED') {
          batchStmts.push(
            env.DB.prepare(
              `UPDATE seller_orders
               SET status = 'DELIVERED', updated_at = ?
               WHERE product_type = 'physical'
                 AND status IN ('PAID', 'PROCESSING', 'SHIPPING')
                 AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
                 AND (tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?)))`
            ).bind(
              nowIso,
              parsed.trackingCode,
              parsed.trackingCode,
              orderMatchKey,
              orderMatchKey,
              orderMatchKey
            )
          );
        } else if (mappedOrderShippingStatus === 'CANCELLED') {
          batchStmts.push(
            env.DB.prepare(
              `UPDATE seller_orders
               SET status = 'PROCESSING',
                   tracking_code = CASE WHEN tracking_code = ? THEN NULL ELSE tracking_code END,
                   updated_at = ?
               WHERE product_type = 'physical'
                 AND status IN ('PAID', 'PROCESSING', 'SHIPPING')
                 AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
                 AND (tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?)))`
            ).bind(
              parsed.trackingCode,
              nowIso,
              parsed.trackingCode,
              parsed.trackingCode,
              orderMatchKey,
              orderMatchKey,
              orderMatchKey
            )
          );
        } else {
          // Never transition a PAID physical seller_order to status='CANCELLED' on courier RETURNED,
          // NEVER overwrite active buyer disputes (REPORTED/DISPUTED) or unpaid/cancelled rows,
          // and NEVER let a delayed webhook from a superseded waybill clobber an active replacement waybill!
          const nextSellerStatus =
            mappedOrderShippingStatus === 'RETURNED' ? 'DISPUTED' : 'SHIPPING';
          batchStmts.push(
            env.DB.prepare(
              `UPDATE seller_orders
               SET status = ?,
                   hold_until = CASE WHEN ? = 'DISPUTED' THEN NULL ELSE hold_until END,
                   updated_at = ?
               WHERE product_type = 'physical'
                 AND status IN ('PAID', 'PROCESSING', 'SHIPPING')
                 AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
                 AND (tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?)))`
            ).bind(
              nextSellerStatus,
              nextSellerStatus,
              nowIso,
              parsed.trackingCode,
              parsed.trackingCode,
              orderMatchKey,
              orderMatchKey,
              orderMatchKey
            )
          );
        }
      }

      try {
        await env.DB.batch(batchStmts);
        break;
      } catch (batchErr: any) {
        const msg = String(batchErr?.message || batchErr || '');
        const isCasConflict =
          msg.includes('NOT NULL constraint failed: shipping_webhook_events.sync_status') ||
          (msg.includes('NOT NULL') && msg.includes('sync_status'));
        if (isCasConflict && attempt < maxCasAttempts) {
          continue;
        }
        try {
          await env.DB.prepare(
            `UPDATE shipping_webhook_events
             SET sync_status = 'FAILED', last_error = ?, updated_at = ?
             WHERE carrier = ? AND tracking_code = ? AND event_key = ?`
          )
            .bind(msg.slice(0, 500), new Date().toISOString(), carrier, parsed.trackingCode, eventKey)
            .run();
        } catch {}
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SHIPPING_WEBHOOK_SYNC_FAILED',
            retryable: true,
            error: msg || 'Failed to sync shipping status atomically.',
          }),
          { status: 500, headers: CORS_HEADERS }
        );
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        matched: true,
        idempotent: false,
        autoHealedFromTimeout,
        downgrade_prevented: finalDowngradePrevented,
        carrier,
        tracking_code: parsed.trackingCode,
        order_id: finalOrderId,
        status: finalEffectiveStatus,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Shipping webhook processing failed.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
