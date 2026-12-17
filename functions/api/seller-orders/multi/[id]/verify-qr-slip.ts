/**
 * Buyer Slip OCR & Manual Proof Verification API — POST /api/seller-orders/multi/:id/verify-qr-slip (Phase 8.3)
 * - Supports:
 *   1. SLIP_OCR (EasySlip / SlipOK): JSON { intent_id, slip_payload } (~150B QR text) OR multipart/form-data image <= 1 MiB.
 *      Shared global anti-replay namespace 'THAI_SLIP_OCR' blocks cross-shop reuse (EasySlip <-> SlipOK).
 *      Receiver validated via verifyThaiSlipReceiver() -> VERIFIED (auto settle) / MANUAL_REVIEW / MISMATCH.
 *   2. MANUAL_CONFIRM (Local EMVCo): JSON { intent_id, proof_ref } -> transitions PENDING -> MANUAL_REVIEW for seller approval.
 */
import { verifyMemberAuth } from '../../../../services/mission_service';
import { enforceUserApiPaymentGuard } from '../../../../services/user_ai_api_service';
import { validateImageMagicBytes } from '../../../../services/ssrf_service';
import { SellerGatewayConfigError } from '../../../../services/seller_gateway_shared';
import {
  type SellerQrGatewayRow,
  type SellerQrPaymentIntentRow,
  decryptGatewayCredentialsJson,
  recordUniversalQrEventAtomic,
  resolveUniversalQrEventNamespace,
  settleUniversalQrIntentAtomic,
  verifyThaiSlipReceiver,
  verifyThaiSlipViaOcrProvider,
} from '../../../../services/seller_universal_qr_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  [k: string]: any;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store',
};

const MAX_SLIP_IMAGE_BYTES = 1_048_576; // 1 MiB hard cap

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  const parentOrderRef = String(params?.id || '').trim();
  const fetchImpl = (context as any).fetchImpl as typeof fetch | undefined;

  try {
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in to verify your payment slip.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const payGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_deposit',
      endpoint: '/api/seller-orders/multi/verify-qr-slip',
    });
    if (!payGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: payGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: payGuard.error || 'Personal API key does not have payment verification permission enabled.',
        }),
        { status: payGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const parentOrder = await env.DB.prepare(
      'SELECT * FROM seller_parent_orders WHERE (id = ? OR parent_order_code = ?) AND deleted_at IS NULL LIMIT 1'
    )
      .bind(parentOrderRef, parentOrderRef)
      .first<any>();

    if (!parentOrder) {
      return new Response(JSON.stringify({ success: false, error: 'Order not found.' }), { status: 404, headers: CORS_HEADERS });
    }
    if (parentOrder.buyer_member_id !== auth.member.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to submit a slip for this order.' }), { status: 403, headers: CORS_HEADERS });
    }
    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_PAYMENT_IN_PROGRESS',
          error: 'This order is currently being paid via Core Wallet; please wait for completion before verifying a QR slip.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    if (parentOrder.platform_voucher_code || Number(parentOrder.platform_discount_core || 0) > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PLATFORM_VOUCHER_CORE_ONLY',
          error: 'Orders using a Platform Voucher can only be paid via Core Wallet.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const ct = (request.headers.get('content-type') || '').toLowerCase();
    let intentId = '';
    let slipPayloadText = '';
    let proofRef = '';
    let imageBytes: ArrayBuffer | undefined;
    let imageContentType: string | undefined;

    if (ct.includes('multipart/form-data')) {
      const form = await request.formData();
      intentId = String(form.get('intent_id') || '').trim();
      slipPayloadText = String(form.get('slip_payload') || '').trim();
      proofRef = String(form.get('proof_ref') || '').trim();
      const file = form.get('file');
      if (file && typeof file !== 'string') {
        const f = file as File;
        if (f.size > MAX_SLIP_IMAGE_BYTES) {
          return new Response(
            JSON.stringify({ success: false, code: 'SLIP_FILE_TOO_LARGE', error: 'Receipt image exceeds the 1 MiB file size limit.' }),
            { status: 413, headers: CORS_HEADERS }
          );
        }
        imageBytes = await f.arrayBuffer();
        const verifiedMagic = validateImageMagicBytes(new Uint8Array(imageBytes));
        if (!verifiedMagic || !['image/png', 'image/jpeg', 'image/webp'].includes(verifiedMagic.mime)) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_SLIP_IMAGE_MAGIC',
              error: 'Uploaded file is not a valid receipt image (only PNG, JPEG, or WebP are accepted).',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        imageContentType = verifiedMagic.mime;
      }
    } else {
      const body = (await request.json().catch(() => null)) as any;
      if (!body || typeof body !== 'object') {
        return new Response(JSON.stringify({ success: false, error: 'Invalid JSON payload.' }), { status: 400, headers: CORS_HEADERS });
      }
      intentId = String(body.intent_id || '').trim();
      slipPayloadText = String(body.slip_payload || '').trim();
      proofRef = String(body.proof_ref || '').trim();
    }

    if (!intentId) {
      return new Response(JSON.stringify({ success: false, error: 'Missing intent_id.' }), { status: 400, headers: CORS_HEADERS });
    }

    const intent = await env.DB.prepare(
      'SELECT * FROM seller_qr_payment_intents WHERE id = ? AND parent_order_id = ? LIMIT 1'
    )
      .bind(intentId, parentOrder.id)
      .first<SellerQrPaymentIntentRow>();

    if (!intent) {
      return new Response(JSON.stringify({ success: false, error: 'QR payment intent not found.' }), { status: 404, headers: CORS_HEADERS });
    }
    if (intent.status === 'PAID') {
      return new Response(JSON.stringify({ success: true, status: 'PAID', already_paid: true }), { status: 200, headers: CORS_HEADERS });
    }
    if (intent.status !== 'PENDING') {
      return new Response(
        JSON.stringify({ success: false, code: 'INTENT_NOT_PENDING', error: `Payment intent is currently in status ${intent.status}.` }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    if (intent.expires_at && Date.parse(intent.expires_at) <= Date.now()) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTENT_EXPIRED',
          error: 'The QR payment session has expired. Please generate a new QR code or contact the store owner.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const gateway = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? LIMIT 1')
      .bind(intent.gateway_id)
      .first<SellerQrGatewayRow>();
    if (!gateway || Number(gateway.admin_locked || 0) === 1 || Number(gateway.is_enabled || 0) !== 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'GATEWAY_DISABLED_OR_LOCKED', error: 'QR payment gateway is currently unavailable.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();

    // Path 1: MANUAL_CONFIRM (Local EMVCo) -> submit transfer ref for seller approval
    if (gateway.match_mode === 'MANUAL_CONFIRM') {
      const cleanRef = (proofRef || slipPayloadText).trim().slice(0, 120);
      if (cleanRef.length < 3) {
        return new Response(
          JSON.stringify({ success: false, error: 'Please enter the transaction reference / transfer memo (at least 3 characters).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      await env.DB.prepare(
        "UPDATE seller_qr_payment_intents SET status = 'MANUAL_REVIEW', buyer_proof_ref = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
      )
        .bind(cleanRef, nowIso, intent.id)
        .run();

      return new Response(
        JSON.stringify({
          success: true,
          status: 'MANUAL_REVIEW',
          proof_ref: cleanRef,
          message: 'Transfer reference has been submitted to the store owner for fulfillment confirmation.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // Path 2: SLIP_OCR (EasySlip / SlipOK) — cap 5 attempts per intent via ip_rate_limits (HIGH-06)
    if (gateway.engine_type !== 'SLIP_OCR') {
      return new Response(
        JSON.stringify({ success: false, error: 'This gateway reconciles automatically via webhook; manual slip upload is not required.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const MAX_SLIP_OCR_ATTEMPTS_PER_INTENT = 5;
    const ocrKey = `qr_ocr:${intent.id}`;
    const nowSec = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      `INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
       VALUES (?, 'SLIP_OCR_INTENT', 1, 0, ?)
       ON CONFLICT(ip_address, action_type) DO UPDATE SET
         attempts = ip_rate_limits.attempts + 1,
         last_attempt = excluded.last_attempt`
    )
      .bind(ocrKey, nowSec)
      .run();
    const attemptRow = await env.DB.prepare(
      "SELECT attempts FROM ip_rate_limits WHERE ip_address = ? AND action_type = 'SLIP_OCR_INTENT' LIMIT 1"
    )
      .bind(ocrKey)
      .first<{ attempts?: number }>();
    if (Number(attemptRow?.attempts || 0) > MAX_SLIP_OCR_ATTEMPTS_PER_INTENT) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_OCR_ATTEMPT_LIMIT',
          error: 'This order has exceeded the limit of 5 automatic OCR slip checks. Please contact the store or start a new session.',
        }),
        { status: 429, headers: { ...CORS_HEADERS, 'Retry-After': '900' } }
      );
    }

    const creds = await decryptGatewayCredentialsJson(gateway.credentials_encrypted, env.MARKETPLACE_CODE_KEY);
    const ocrResult = await verifyThaiSlipViaOcrProvider({
      gateway,
      creds,
      slipPayloadText: slipPayloadText || undefined,
      imageBytes,
      imageContentType,
      fetchImpl,
    });

    const pubAcc = (() => {
      try { return JSON.parse(gateway.public_account_json || '{}'); } catch { return {}; }
    })();
    const receiverCheck = verifyThaiSlipReceiver(ocrResult.rawData, pubAcc);

    if (receiverCheck.status === 'MISMATCH') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_RECEIVER_MISMATCH',
          reason: receiverCheck.reason,
          error: 'The recipient account on the slip does not match the store.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Validate currency & transaction timestamp window BEFORE claiming transRef in THAI_SLIP_OCR
    // so a buyer submitting a wrong/older slip never permanently burns a valid transRef.
    const intentCurrency = String(intent.settlement_currency || '').trim().toUpperCase();
    const ocrCurrency = ocrResult.currency ? String(ocrResult.currency).trim().toUpperCase() : null;
    if (intentCurrency !== 'THB' || (ocrCurrency && ocrCurrency !== 'THB' && ocrCurrency !== '764')) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_CURRENCY_MISMATCH',
          error: 'The currency on the slip does not match the THB order.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (ocrResult.transTimestampMs === null || !Number.isFinite(ocrResult.transTimestampMs)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_TIMESTAMP_MISSING',
          error: 'The slip is missing a valid transaction timestamp for automatic verification.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const intentCreatedMs = Date.parse(intent.created_at);
    if (Number.isFinite(intentCreatedMs) && ocrResult.transTimestampMs < intentCreatedMs - 120_000) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_TIMESTAMP_BEFORE_ORDER',
          error: 'The transfer timestamp on the slip is earlier than the order creation time.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (ocrResult.transTimestampMs > Date.now() + 300_000) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_TIMESTAMP_INVALID',
          error: 'The transaction timestamp on the slip is invalid.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Claim transRef globally under 'THAI_SLIP_OCR' (blocks reuse across Shop A EasySlip <-> Shop B SlipOK)
    const namespace = resolveUniversalQrEventNamespace(gateway.provider_code, gateway.id);
    const evRec = await recordUniversalQrEventAtomic({
      db: env.DB,
      eventNamespace: namespace,
      externalTxId: ocrResult.transRef,
      sellerId: intent.seller_id,
      intentId: intent.id,
      receivedMinorAmount: ocrResult.amountMinorThb,
      currency: intent.settlement_currency,
      processResult: receiverCheck.status === 'MANUAL_REVIEW' ? 'MANUAL_REVIEW' : 'SLIP_OCR_VERIFIED',
      rawPayloadForDigest: JSON.stringify(ocrResult.rawData),
    });

    if (evRec.duplicate) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_ALREADY_USED',
          error: 'This payment slip has already been used on the platform (duplicate slip prevention).',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (receiverCheck.status === 'MANUAL_REVIEW') {
      await env.DB.prepare(
        "UPDATE seller_qr_payment_intents SET status = 'MANUAL_REVIEW', paid_minor_amount = ?, buyer_proof_ref = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
      )
        .bind(ocrResult.amountMinorThb, ocrResult.transRef, nowIso, intent.id)
        .run();
      return new Response(
        JSON.stringify({
          success: true,
          status: 'MANUAL_REVIEW',
          reason: receiverCheck.reason,
          trans_ref: ocrResult.transRef,
          message: 'The slip has been recorded and routed to the store owner for quick review because too many recipient account digits were masked.',
        }),
        { status: 202, headers: CORS_HEADERS }
      );
    }

    if (ocrResult.amountMinorThb < intent.payable_minor_amount) {
      await env.DB.prepare(
        "UPDATE seller_qr_payment_intents SET status = 'UNDERPAID', paid_minor_amount = ?, buyer_proof_ref = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'"
      )
        .bind(ocrResult.amountMinorThb, ocrResult.transRef, nowIso, intent.id)
        .run();
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_UNDERPAID',
          expected_minor: intent.payable_minor_amount,
          paid_minor: ocrResult.amountMinorThb,
          error: 'The amount on the slip is lower than the required payment amount.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const settleRes = await settleUniversalQrIntentAtomic({
      db: env.DB,
      env,
      intent,
      paidMinorAmount: ocrResult.amountMinorThb,
      gatewayTransId: `${namespace}:${ocrResult.transRef}`,
      actorTag: `slip_ocr:${gateway.provider_code.toLowerCase()}`,
      ctx: context as any,
    });

    if (!settleRes.settled && !settleRes.alreadyPaid) {
      const errCode = settleRes.conflictPayingCore
        ? 'ORDER_PAYMENT_IN_PROGRESS'
        : settleRes.platformVoucherBlocked
          ? 'PLATFORM_VOUCHER_CORE_ONLY'
          : 'SLIP_SETTLEMENT_FAILED';
      const errStatus = settleRes.platformVoucherBlocked ? 400 : 409;
      return new Response(
        JSON.stringify({
          success: false,
          code: errCode,
          settled: false,
          trans_ref: ocrResult.transRef,
          error: settleRes.conflictPayingCore
            ? 'This order is currently being paid via Core Wallet and cannot be settled by slip yet.'
            : 'The slip was recorded, but the order has no valid pending items left. Please contact the store owner.',
        }),
        { status: errStatus, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        status: 'PAID',
        settled: settleRes.settled,
        trans_ref: ocrResult.transRef,
        delivered_codes: settleRes.outcome?.deliveredCodes || [],
        message: 'Slip verified successfully and order fulfilled!',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 400, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: 'Failed to verify QR payment slip.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
