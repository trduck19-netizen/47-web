import { CORS_HEADERS, Env, verifyAdminAuth } from '../../services/mission_service';
import {
  readShipCreateOpState,
  resolveOrderForShipping,
  SHIP_CREATE_OP_PREFIX,
  ShipCreateOpState,
} from '../../services/order_shipping_service';
import {
  createCarrierShipment,
  getTrackingLookupUrl,
  normalizeCarrierCode,
} from '../../services/shipping_carrier_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/shipping
 * List carrier shipments (GHTK, GHN, Viettel Post) — requires SHIPPING_FULL permission
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Shipping management permission (SHIPPING_FULL) is required.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const carrier = url.searchParams.get('carrier') || '';
    const status = url.searchParams.get('status') || '';
    const search = url.searchParams.get('search') || '';
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10)));
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: any[] = [];

    if (carrier) {
      conditions.push('carrier = ?');
      params.push(normalizeCarrierCode(carrier));
    }

    if (status) {
      conditions.push('current_status = ?');
      params.push(status.toUpperCase());
    }

    if (search.trim()) {
      conditions.push('(tracking_code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ? OR order_id LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countQuery = `SELECT COUNT(*) as total FROM shipping_orders ${whereClause}`;
    const totalRow = await env.DB.prepare(countQuery).bind(...params).first<any>();
    const total = Number(totalRow?.total || 0);

    const query = `
      SELECT id, order_id, carrier, tracking_code, customer_name, customer_phone,
             destination_address, package_weight_grams, shipping_fee, current_status,
             timeline_json, created_at, updated_at
      FROM shipping_orders
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `;

    const { results } = await env.DB.prepare(query).bind(...params, limit, offset).all<any>();

    const items = (results || []).map((s: any) => {
      let timeline = [];
      try { timeline = JSON.parse(s.timeline_json || '[]'); } catch {}
      return { ...s, timeline };
    });

    return new Response(
      JSON.stringify({
        success: true,
        data: items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading shipments list.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/shipping
 * Create a live carrier shipment via carrier API (GHTK / GHN / Viettel Post) or record a manual tracking code (`manual_tracking_code`)
 * Fail-Closed: never generate fake tracking codes when carrier tokens are not configured!
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: auth.error || 'Shipping management permission (SHIPPING_FULL) is required.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      order_id,
      carrier = 'GHTK',
      customer_name,
      customer_phone,
      destination_address,
      province,
      district,
      ward,
      to_district_id,
      to_ward_code,
      package_weight_grams = 500,
      shipping_fee = 30000,
      cod_amount_vnd = 0,
      order_value_vnd = 0,
      note = '',
      manual_tracking_code = '',
      items,
    } = body;

    if (!order_id || !customer_name || !customer_phone || !destination_address) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Please provide all required fields: order_id, customer_name, customer_phone, destination_address.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanCarrier = normalizeCarrierCode(carrier);
    const cleanManualCode = String(manual_tracking_code || '').trim();
    const resolvedCtx = await resolveOrderForShipping(env.DB, String(order_id)).catch(() => null);
    const orderKey = resolvedCtx?.orderId || String(order_id).trim();
    const opKey = `${SHIP_CREATE_OP_PREFIX}${orderKey}`;
    const opNowMs = Date.now();
    const opNowIso = new Date(opNowMs).toISOString();

    // Enforce unique active waybill & D1 concurrency lease (matching /api/shipping/order/:id)
    const existingActiveShip = await env.DB.prepare(`
      SELECT id, tracking_code, current_status
      FROM shipping_orders
      WHERE order_id IN (?, ?)
        AND UPPER(COALESCE(current_status, '')) NOT IN ('CANCELLED', 'RETURNED')
      LIMIT 1
    `)
      .bind(orderKey, String(order_id).trim())
      .first<{ id?: string; tracking_code?: string; current_status?: string }>()
      .catch(() => null);

    if (existingActiveShip?.tracking_code) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPMENT_ALREADY_EXISTS',
          code: 'SHIPMENT_ALREADY_EXISTS',
          tracking_code: existingActiveShip.tracking_code,
          message: `This order already has an active shipment (${existingActiveShip.tracking_code}).`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const existingOpState = await readShipCreateOpState(env.DB, orderKey).catch(() => null);
    if (existingOpState) {
      if (
        existingOpState.state === 'IN_FLIGHT' &&
        existingOpState.lease_expires_at &&
        existingOpState.lease_expires_at > opNowIso
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            error_code: 'SHIPMENT_CREATE_IN_PROGRESS',
            code: 'SHIPMENT_CREATE_IN_PROGRESS',
            message: 'A shipment creation request is already in progress for this order. Please try again in a few seconds.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (existingOpState.state === 'TIMEOUT_UNVERIFIED' && !body.allow_retry_after_recheck) {
        return new Response(
          JSON.stringify({
            success: false,
            recheck_required: true,
            code: 'SHIPMENT_RECHECK_REQUIRED',
            error_code: 'SHIPMENT_RECHECK_REQUIRED',
            message: 'Previous shipment creation timed out without confirmation. Please reconcile or pass allow_retry_after_recheck: true.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    const randBytes = new Uint8Array(6);
    crypto.getRandomValues(randBytes);
    const randSuffix = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const opId = `adm_ship_post_${Date.now()}_${randSuffix}`;
    const inFlightState: ShipCreateOpState = {
      v: 1,
      order_id: orderKey,
      last_op_id: opId,
      state: 'IN_FLIGHT',
      carrier: cleanCarrier,
      tracking_code: null,
      error_code: null,
      error_message: null,
      lease_expires_at: new Date(opNowMs + 15_000).toISOString(),
      updated_at: opNowIso,
    };

    let leaseAcquired = false;
    if (!existingOpState) {
      try {
        const ins = await env.DB.prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
          .bind(opKey, JSON.stringify(inFlightState), opNowIso)
          .run();
        leaseAcquired = Number(ins?.meta?.changes ?? 0) === 1;
      } catch {
        leaseAcquired = false;
      }
    } else {
      const allowReplacingCancelled = existingOpState.state === 'CONFIRMED';
      const upd = await env.DB.prepare(`
        UPDATE system_settings
        SET value = ?, updated_at = ?
        WHERE key = ?
          AND (? = 1 OR COALESCE(json_extract(value, '$.state'), '') != 'CONFIRMED')
          AND COALESCE(json_extract(value, '$.updated_at'), '') = ?
          AND COALESCE(json_extract(value, '$.last_op_id'), '') = ?
          AND (
            COALESCE(json_extract(value, '$.state'), '') != 'IN_FLIGHT'
            OR COALESCE(json_extract(value, '$.lease_expires_at'), '') <= ?
          )
      `)
        .bind(
          JSON.stringify(inFlightState),
          opNowIso,
          opKey,
          allowReplacingCancelled ? 1 : 0,
          String(existingOpState.updated_at || ''),
          String(existingOpState.last_op_id || ''),
          opNowIso
        )
        .run();
      leaseAcquired = Number(upd?.meta?.changes ?? 0) === 1;
    }

    if (!leaseAcquired) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPMENT_CREATE_IN_PROGRESS',
          code: 'SHIPMENT_CREATE_IN_PROGRESS',
          message: 'Shipment creation is being processed concurrently by another session.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const persistOpFailure = async (errState: 'CARRIER_ERROR' | 'CARRIER_NOT_CONFIGURED' | 'TIMEOUT_UNVERIFIED', errCode: string, errMessage: string) => {
      const failIso = new Date().toISOString();
      const failedState: ShipCreateOpState = {
        v: 1,
        order_id: orderKey,
        last_op_id: opId,
        state: errState,
        carrier: cleanCarrier,
        tracking_code: null,
        error_code: errCode,
        error_message: errMessage.slice(0, 300),
        lease_expires_at: null,
        updated_at: failIso,
      };
      await env.DB.prepare('UPDATE system_settings SET value = ?, updated_at = ? WHERE key = ?')
        .bind(JSON.stringify(failedState), failIso, opKey)
        .run()
        .catch(() => {});
    };

    let trackingCode = cleanManualCode;
    let effectiveFee = Number(shipping_fee) || 0;
    let source = 'MANUAL_WAYBILL';

    if (!cleanManualCode) {
      let liveRes: any;
      try {
        liveRes = await createCarrierShipment(env as any, {
          orderId: orderKey,
          carrier: cleanCarrier,
          customerName: String(customer_name),
          customerPhone: String(customer_phone),
          destinationAddress: String(destination_address),
          province,
          district,
          ward,
          toDistrictId: to_district_id ? Number(to_district_id) : undefined,
          toWardCode: to_ward_code ? String(to_ward_code) : undefined,
          packageWeightGrams: Number(package_weight_grams) || 500,
          codAmountVnd: Number(cod_amount_vnd) || 0,
          orderValueVnd: Number(order_value_vnd) || 0,
          note: String(note || ''),
          items: Array.isArray(items) ? items : undefined,
        });
      } catch (carrierErr: any) {
        const msg = String(carrierErr?.message || 'CARRIER_CALL_ERROR');
        const isTimeout = /timeout|timed out|abort/i.test(msg);
        await persistOpFailure(isTimeout ? 'TIMEOUT_UNVERIFIED' : 'CARRIER_ERROR', isTimeout ? 'CARRIER_TIMEOUT' : 'CARRIER_EXCEPTION', msg);
        return new Response(
          JSON.stringify({
            success: false,
            code: isTimeout ? 'SHIPMENT_RECHECK_REQUIRED' : 'CARRIER_WAYBILL_FAILED',
            message: msg,
          }),
          { status: 502, headers: CORS_HEADERS }
        );
      }

      if (!liveRes.success || !liveRes.trackingCode) {
        const errMsg = String(liveRes.error || 'Unable to create shipment via carrier API.');
        const isTimeout = /timeout|timed out|abort/i.test(errMsg) || liveRes.code === 'CARRIER_TIMEOUT' || liveRes.code === 'TIMEOUT';
        await persistOpFailure(
          liveRes.configured === false ? 'CARRIER_NOT_CONFIGURED' : isTimeout ? 'TIMEOUT_UNVERIFIED' : 'CARRIER_ERROR',
          liveRes.code || 'CARRIER_WAYBILL_FAILED',
          errMsg
        );
        const status = liveRes.configured === false ? 400 : 502;
        return new Response(
          JSON.stringify({
            success: false,
            configured: liveRes.configured,
            code: liveRes.code || 'CARRIER_WAYBILL_FAILED',
            carrier: cleanCarrier,
            message: errMsg,
          }),
          { status, headers: CORS_HEADERS }
        );
      }

      trackingCode = liveRes.trackingCode;
      if (liveRes.shippingFee && liveRes.shippingFee > 0) {
        effectiveFee = liveRes.shippingFee;
      }
      source = liveRes.source || `LIVE_${cleanCarrier}_API`;
    }

    const id = `ship_${Date.now()}_${randSuffix.slice(0, 6)}`;
    const nowIso = new Date().toISOString();
    const initialTimeline = [
      {
        title: cleanManualCode ? 'Manual tracking code recorded' : 'Order dispatched to shipping carrier',
        description: `Tracking code ${trackingCode} (${cleanCarrier} — ${source}). Awaiting courier pickup.`,
        timestamp: nowIso,
        completed: true,
        current: true,
      },
    ];
    const confirmedState: ShipCreateOpState = {
      v: 1,
      order_id: orderKey,
      last_op_id: opId,
      state: 'CONFIRMED',
      carrier: cleanCarrier,
      tracking_code: trackingCode,
      error_code: null,
      error_message: null,
      lease_expires_at: null,
      updated_at: nowIso,
    };

    const commitStmts: D1PreparedStatement[] = [
      env.DB.prepare(`
        INSERT INTO shipping_orders (
          id, order_id, carrier, tracking_code, customer_name, customer_phone,
          destination_address, package_weight_grams, shipping_fee, current_status,
          timeline_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CREATED', ?, ?, ?)
      `).bind(
        id,
        orderKey,
        cleanCarrier,
        trackingCode,
        customer_name,
        customer_phone,
        destination_address,
        Number(package_weight_grams) || 500,
        effectiveFee,
        JSON.stringify(initialTimeline),
        nowIso,
        nowIso
      ),
      env.DB.prepare(`
        INSERT OR REPLACE INTO system_settings (key, value, updated_at)
        VALUES (?, ?, ?)
      `).bind(opKey, JSON.stringify(confirmedState), nowIso),
    ];

    if (resolvedCtx?.source === 'MARKETPLACE') {
      commitStmts.push(
        env.DB.prepare(`
          UPDATE seller_orders
          SET tracking_code = ?, shipping_carrier = ?, updated_at = ?
          WHERE (id = ? OR order_code = ?) AND deleted_at IS NULL
        `).bind(trackingCode, cleanCarrier, nowIso, orderKey, String(order_id).trim())
      );
    } else {
      commitStmts.push(
        env.DB.prepare(`
          UPDATE orders
          SET tracking_code = ?, shipping_carrier = ?, shipping_status = 'PICKING', updated_at = ?
          WHERE id = ? OR order_code = ?
        `).bind(trackingCode, cleanCarrier, nowIso, orderKey, String(order_id).trim())
      );
    }

    await env.DB.batch(commitStmts);

    const trackingLookupUrl = getTrackingLookupUrl(cleanCarrier, trackingCode);

    return new Response(
      JSON.stringify({
        success: true,
        configured: true,
        source,
        message: 'Carrier shipment created successfully!',
        data: {
          id,
          order_id: orderKey,
          carrier: cleanCarrier,
          tracking_code: trackingCode,
          tracking_lookup_url: trackingLookupUrl,
          shipping_fee: effectiveFee,
          status: 'CREATED',
          source,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error creating shipment.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
