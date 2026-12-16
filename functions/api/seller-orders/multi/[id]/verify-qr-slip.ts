/**
 * Buyer Slip OCR & Manual Proof Verification API — POST /api/seller-orders/multi/:id/verify-qr-slip (Chặng 8.3)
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
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập để xác nhận biên lai.' }),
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
          error: payGuard.error || 'Khóa API cá nhân chưa được bật quyền xác nhận thanh toán.',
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
      return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng.' }), { status: 404, headers: CORS_HEADERS });
    }
    if (parentOrder.buyer_member_id !== auth.member.id) {
      return new Response(JSON.stringify({ success: false, error: 'Bạn không có quyền gửi biên lai cho đơn hàng này.' }), { status: 403, headers: CORS_HEADERS });
    }
    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_PAYMENT_IN_PROGRESS',
          error: 'Đơn hàng đang được xử lý thanh toán bằng Ví Core, vui lòng đợi hoàn tất trước khi xác nhận biên lai QR.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    if (parentOrder.platform_voucher_code || Number(parentOrder.platform_discount_core || 0) > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'PLATFORM_VOUCHER_CORE_ONLY',
          error: 'Đơn hàng áp dụng Mã Giảm Giá Sàn chỉ được thanh toán bằng Ví Core.',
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
            JSON.stringify({ success: false, code: 'SLIP_FILE_TOO_LARGE', error: 'Ảnh biên lai vượt quá giới hạn 1 MiB.' }),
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
              error: 'Tệp tải lên không phải ảnh biên lai hợp lệ (chỉ chấp nhận PNG, JPEG hoặc WebP).',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        imageContentType = verifiedMagic.mime;
      }
    } else {
      const body = (await request.json().catch(() => null)) as any;
      if (!body || typeof body !== 'object') {
        return new Response(JSON.stringify({ success: false, error: 'Payload JSON không hợp lệ.' }), { status: 400, headers: CORS_HEADERS });
      }
      intentId = String(body.intent_id || '').trim();
      slipPayloadText = String(body.slip_payload || '').trim();
      proofRef = String(body.proof_ref || '').trim();
    }

    if (!intentId) {
      return new Response(JSON.stringify({ success: false, error: 'Thiếu intent_id.' }), { status: 400, headers: CORS_HEADERS });
    }

    const intent = await env.DB.prepare(
      'SELECT * FROM seller_qr_payment_intents WHERE id = ? AND parent_order_id = ? LIMIT 1'
    )
      .bind(intentId, parentOrder.id)
      .first<SellerQrPaymentIntentRow>();

    if (!intent) {
      return new Response(JSON.stringify({ success: false, error: 'Không tìm thấy phiên thanh toán QR.' }), { status: 404, headers: CORS_HEADERS });
    }
    if (intent.status === 'PAID') {
      return new Response(JSON.stringify({ success: true, status: 'PAID', already_paid: true }), { status: 200, headers: CORS_HEADERS });
    }
    if (intent.status !== 'PENDING') {
      return new Response(
        JSON.stringify({ success: false, code: 'INTENT_NOT_PENDING', error: `Phiên thanh toán đang ở trạng thái ${intent.status}.` }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    if (intent.expires_at && Date.parse(intent.expires_at) <= Date.now()) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTENT_EXPIRED',
          error: 'Phiên thanh toán QR đã hết hạn. Vui lòng tạo mã QR mới hoặc liên hệ chủ gian hàng.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const gateway = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? LIMIT 1')
      .bind(intent.gateway_id)
      .first<SellerQrGatewayRow>();
    if (!gateway || Number(gateway.admin_locked || 0) === 1 || Number(gateway.is_enabled || 0) !== 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'GATEWAY_DISABLED_OR_LOCKED', error: 'Cổng thanh toán QR hiện không khả dụng.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();

    // Path 1: MANUAL_CONFIRM (Local EMVCo) -> submit transfer ref for seller approval
    if (gateway.match_mode === 'MANUAL_CONFIRM') {
      const cleanRef = (proofRef || slipPayloadText).trim().slice(0, 120);
      if (cleanRef.length < 3) {
        return new Response(
          JSON.stringify({ success: false, error: 'Vui lòng nhập mã giao dịch / nội dung tham chiếu chuyển khoản (tối thiểu 3 ký tự).' }),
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
          message: 'Đã gửi mã tham chiếu chuyển khoản tới chủ gian hàng để xác nhận bàn giao.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // Path 2: SLIP_OCR (EasySlip / SlipOK) — cap 5 attempts per intent via ip_rate_limits (HIGH-06)
    if (gateway.engine_type !== 'SLIP_OCR') {
      return new Response(
        JSON.stringify({ success: false, error: 'Cổng này tự động đối soát qua Webhook, không cần tải biên lai thủ công.' }),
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
          error: 'Đơn hàng đã vượt quá 5 lần kiểm tra biên lai OCR tự động. Vui lòng liên hệ gian hàng hoặc tạo phiên mới.',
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
          error: 'Tài khoản người nhận trên biên lai không khớp với gian hàng.',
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
          error: 'Đơn vị tiền tệ trên biên lai không khớp với đơn hàng THB.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (ocrResult.transTimestampMs === null || !Number.isFinite(ocrResult.transTimestampMs)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_TIMESTAMP_MISSING',
          error: 'Biên lai thiếu thông tin thời gian giao dịch hợp lệ để xác minh tự động.',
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
          error: 'Thời gian chuyển khoản trên biên lai xảy ra trước khi tạo đơn hàng.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (ocrResult.transTimestampMs > Date.now() + 300_000) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SLIP_TIMESTAMP_INVALID',
          error: 'Thời gian giao dịch trên biên lai không hợp lệ.',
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
          error: 'Biên lai này đã được sử dụng trước đó trên hệ thống (chống dùng lại biên lai).',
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
          message: 'Biên lai đã được ghi nhận và chuyển chủ gian hàng kiểm tra nhanh vì số tài khoản trên biên lai bị ẩn quá nhiều ký tự.',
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
          error: 'Số tiền trên biên lai thấp hơn số tiền cần thanh toán.',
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
            ? 'Đơn hàng đang được xử lý thanh toán bằng Ví Core, chưa thể tất toán biên lai.'
            : 'Biên lai đã được ghi nhận nhưng đơn hàng không còn mục chờ thanh toán hợp lệ. Vui lòng liên hệ chủ gian hàng.',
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
        message: 'Xác minh biên lai thành công và đã bàn giao đơn hàng!',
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
      JSON.stringify({ success: false, error: 'Lỗi xác minh biên lai QR.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
