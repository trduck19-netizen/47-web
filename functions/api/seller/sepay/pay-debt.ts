import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { computeSha256 } from '../../../services/mission_service';
import { enforceUserApiPaymentGuard, parseUserAiWalletPermissions } from '../../../services/user_ai_api_service';
import { ensureSellerSepaySchema, SellerSepayConfigRow } from '../../../services/seller_sepay_service';
import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { assertPlatformWalletEnabled } from '../../../services/marketplace_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key, Idempotency-Key, idempotency-key',
};

const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9_\-:.]{4,128}$/;

interface PayDebtReplayPayload {
  paid_core?: number;
  remaining_debt_core?: number;
  requested_amount_core?: number | null;
}

function resolveReplayResponseOrMismatch(
  saved: PayDebtReplayPayload,
  incomingRequestedAmount: number | null,
  canViewWallet: boolean,
  cleanIdemKey: string
): Response {
  // P2-1: Reject Idempotency-Key reuse when caller passes a different requested amount_core
  if (saved && Object.prototype.hasOwnProperty.call(saved, 'requested_amount_core')) {
    const storedReq = saved.requested_amount_core === null || saved.requested_amount_core === undefined
      ? null
      : Number(saved.requested_amount_core);
    if (storedReq !== incomingRequestedAmount) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH',
          error: canViewWallet
            ? 'Idempotency-Key đã được sử dụng cho một số tiền tất toán khác. Vui lòng tạo Idempotency-Key mới cho giao dịch này.'
            : 'Idempotency-Key đã được sử dụng cho tham số thanh toán khác.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
  }

  const paidCore = Number.isFinite(Number(saved?.paid_core)) ? Math.max(0, Math.floor(Number(saved.paid_core))) : 0;
  const remainingCore = Number.isFinite(Number(saved?.remaining_debt_core))
    ? Math.max(0, Math.floor(Number(saved.remaining_debt_core)))
    : 0;
  return new Response(
    JSON.stringify({
      success: true,
      idempotent_replay: true,
      idempotency_key: cleanIdemKey,
      message: canViewWallet
        ? `Đã tất toán ${paidCore.toLocaleString('vi-VN')} Core công nợ phí SePay thành công!`
        : 'Đã tất toán công nợ phí SePay thành công!',
      paid_core: canViewWallet ? paidCore : null,
      remaining_debt_core: canViewWallet ? remainingCore : null,
      wallet_hidden: !canViewWallet,
    }),
    { status: 200, headers: CORS_HEADERS }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/seller/sepay/pay-debt
 * Chủ gian hàng tất toán công nợ phí SePay trả sau (khi Admin cấu hình % phí > 0) bằng Ví Core thật của chủ shop.
 * Chạy nguyên tử 100% trong 1 `env.DB.batch([...])` kèm rào bất biến vào/ra độc lập schema + chống trùng `Idempotency-Key`.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ chủ gian hàng mới được tất toán công nợ phí SePay.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
    if (walletGateRes) return walletGateRes;

    await ensureSellerSepaySchema(env.DB);

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;

    // Stage A: Chặn sớm Personal User API khi công tắc thanh toán TẮT / thiếu quyền con / thiếu auto_approve
    // TRƯỚC cả kiểm tra payload, idempotency replay & truy vấn seller_sepay_configs
    const preflightPerm = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: 0,
      dryRun: true,
      endpoint: '/api/seller/sepay/pay-debt',
    });
    if (!preflightPerm.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: preflightPerm.code || 'PAYMENT_PERMISSION_DISABLED',
          error: preflightPerm.error,
        }),
        { status: preflightPerm.status || 403, headers: CORS_HEADERS }
      );
    }

    const canViewWallet =
      storeAuth.authSource !== 'USER_API_KEY' ||
      Boolean(
        parseUserAiWalletPermissions(storeAuth.userApiKey?.wallet_permissions).payment_enabled &&
          parseUserAiWalletPermissions(storeAuth.userApiKey?.wallet_permissions).wallet_view
      );

    // LOW-1: Nếu chủ tài khoản hạ daily_spend_limit về 0, chặn cứng TRƯỚC cả Stage B idempotency replay
    if (storeAuth.authSource === 'USER_API_KEY' && storeAuth.userApiKey?.id) {
      const limitRow = await env.DB.prepare(
        'SELECT daily_spend_limit FROM user_ai_api_keys WHERE id = ? AND is_active = 1 LIMIT 1'
      )
        .bind(storeAuth.userApiKey.id)
        .first<{ daily_spend_limit?: number }>();
      if (Number(limitRow?.daily_spend_limit || 0) <= 0) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'WALLET_SPEND_LIMIT_ZERO',
            error: 'Khóa API cá nhân có hạn mức chi tiêu ngày bằng 0. Vui lòng tăng hạn mức thủ công trên Web.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    // P2-3: Nếu caller truyền tường minh `amount_core`, bắt buộc là số nguyên dương >= 1 (không fail-open trừ sạch nợ)
    let requestedAmountParam: number | null = null;
    if (body.amount_core !== undefined && body.amount_core !== null && body.amount_core !== '') {
      const parsedNum = Number(body.amount_core);
      if (!Number.isFinite(parsedNum) || !Number.isInteger(parsedNum) || parsedNum < 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_AMOUNT',
            error: 'Số Core cần tất toán (`amount_core`) phải là số nguyên dương lớn hơn 0.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      requestedAmountParam = parsedNum;
    }

    // Optional Idempotency-Key (header ưu tiên hơn body; nếu truyền phải đúng định dạng an toàn)
    const rawIdemHeader =
      request.headers.get('Idempotency-Key') ??
      request.headers.get('idempotency-key') ??
      body.idempotency_key ??
      body.idempotencyKey;
    const rawIdemStr = rawIdemHeader !== undefined && rawIdemHeader !== null ? String(rawIdemHeader).trim() : '';
    if (rawIdemStr && !IDEMPOTENCY_KEY_REGEX.test(rawIdemStr)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_IDEMPOTENCY_KEY',
          error: 'Idempotency-Key không hợp lệ (chỉ chấp nhận 4–128 ký tự ASCII [a-zA-Z0-9_-:.]).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const cleanIdemKey = rawIdemStr;
    const auditLogId = cleanIdemKey
      ? `sepay_paydebt_idem_${(await computeSha256(`${seller.id}:${cleanIdemKey}`)).slice(0, 32)}`
      : `sepay_paydebt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    // Stage B: Durable Idempotency Replay qua khóa chính `security_logs.id` (không tiêu tốn lại hạn mức ngày)
    if (cleanIdemKey) {
      const existingAudit = await env.DB.prepare(
        `SELECT details FROM security_logs WHERE id = ? AND action = 'SELLER_SEPAY_PAY_DEBT' AND target_id = ? LIMIT 1`
      )
        .bind(auditLogId, seller.id)
        .first<{ details?: string }>();
      if (existingAudit) {
        let parsedDetails: PayDebtReplayPayload = {};
        try {
          parsedDetails = JSON.parse(existingAudit.details || '{}');
        } catch {}
        return resolveReplayResponseOrMismatch(parsedDetails, requestedAmountParam, canViewWallet, cleanIdemKey);
      }
    }

    // Stage C: Chặn sớm hết hạn mức ngày hoặc vượt trần TRƯỚC khi đọc fee_debt_core (chống oracle tồn tại công nợ)
    const preflightQuota = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: Math.max(1, requestedAmountParam || 1),
      dryRun: true,
      endpoint: '/api/seller/sepay/pay-debt',
    });
    if (!preflightQuota.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: preflightQuota.code || 'PAYMENT_PERMISSION_DISABLED',
          error: canViewWallet
            ? preflightQuota.error
            : 'Giao dịch tất toán công nợ vượt quá hạn mức chi tiêu cho phép của Khóa API.',
        }),
        { status: preflightQuota.status || 403, headers: CORS_HEADERS }
      );
    }

    const cfg = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerSepayConfigRow>();

    // LOW-4: Dùng Math.floor tránh làm tròn lên vượt giá trị REAL thực trong D1
    const currentDebt = Math.max(0, Math.floor(Number(cfg?.fee_debt_core || 0)));
    if (currentDebt <= 0) {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Gian hàng hiện không có công nợ phí SePay nào cần thanh toán.',
          remaining_debt_core: canViewWallet ? 0 : null,
          wallet_hidden: !canViewWallet,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const payAmount = requestedAmountParam !== null ? Math.min(currentDebt, requestedAmountParam) : currentDebt;
    const nowIso = new Date().toISOString();

    const payGuard = await enforceUserApiPaymentGuard(env.DB, storeAuth, {
      action: 'wallet_pay',
      requireAutoApprove: true,
      amountCore: payAmount,
      endpoint: '/api/seller/sepay/pay-debt',
    });
    if (!payGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: payGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: canViewWallet
            ? payGuard.error
            : 'Giao dịch tất toán công nợ vượt quá hạn mức chi tiêu cho phép của Khóa API.',
        }),
        { status: payGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const actorName =
      String(storeAuth.keyName || storeAuth.userApiKey?.name || storeAuth.member?.username || seller.name || 'Seller Owner').slice(
        0,
        120
      );
    const actorEmail = String(storeAuth.member?.email || 'seller-sepay@universal-mall.internal').slice(0, 160);
    const clientIp =
      String(request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown')
        .split(',')[0]
        .trim()
        .slice(0, 64) || 'unknown';
    const authSourceTag = String(storeAuth.authSource || storeAuth.authType || 'SESSION');

    // Stage E: 1 Giao dịch nguyên tử duy nhất `env.DB.batch([...])`
    // (rào vào -> trừ ví -> giảm công nợ -> ghi audit/idempotency -> rào ra -> đọc số dư nợ cuối cùng ngay trong batch)
    let postBatchRemaining = Math.max(0, currentDebt - payAmount);
    try {
      const batchResults = await env.DB.batch([
        env.DB.prepare(
          `SELECT CASE
             WHEN COALESCE((SELECT balance FROM members WHERE id = ?), -1) >= ?
              AND COALESCE((SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = ?), -1) >= ?
             THEN 1
             ELSE json('{"bad_pay_debt_invariant')
           END`
        ).bind(seller.owner_member_id, payAmount, seller.id, payAmount),

        env.DB.prepare(
          `UPDATE members
           SET balance = balance - ?, updated_at = ?
           WHERE id = ? AND balance >= ?`
        ).bind(payAmount, nowIso, seller.owner_member_id, payAmount),

        env.DB.prepare(
          `UPDATE seller_sepay_configs
           SET fee_debt_core = fee_debt_core - ?, updated_at = ?
           WHERE seller_id = ? AND fee_debt_core >= ?`
        ).bind(payAmount, nowIso, seller.id, payAmount),

        env.DB.prepare(
          `INSERT INTO security_logs (
             id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at
           ) VALUES (
             ?, ?, ?, 'SELLER_SEPAY_PAY_DEBT', ?, ?, ?, 'INFO',
             json_object(
               'seller_id', ?,
               'requested_amount_core', ?,
               'paid_core', ?,
               'remaining_debt_core', COALESCE((SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = ?), 0),
               'idempotency_key', ?,
               'auth_source', ?
             ),
             ?
           )`
        ).bind(
          auditLogId,
          actorName,
          actorEmail,
          seller.id,
          seller.owner_member_id,
          clientIp,
          seller.id,
          requestedAmountParam,
          payAmount,
          seller.id,
          cleanIdemKey || null,
          authSourceTag,
          nowIso
        ),

        env.DB.prepare(
          `SELECT CASE
             WHEN COALESCE((SELECT balance FROM members WHERE id = ?), -1) >= 0
              AND COALESCE((SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = ?), -1) >= 0
              AND EXISTS (SELECT 1 FROM security_logs WHERE id = ? AND action = 'SELLER_SEPAY_PAY_DEBT' AND target_id = ?)
             THEN 1
             ELSE json('{"bad_pay_debt_post_invariant')
           END`
        ).bind(seller.owner_member_id, seller.id, auditLogId, seller.id),

        // P2-2: Đọc `fee_debt_core` ngay trong cùng giao dịch batch — đồng bộ 100% với security_logs & không thể throw 500 hậu commit
        env.DB.prepare('SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1').bind(seller.id),
      ]);

      const remainingRow = (batchResults?.[5]?.results?.[0] as { fee_debt_core?: number } | undefined) || null;
      if (remainingRow && Number.isFinite(Number(remainingRow.fee_debt_core))) {
        postBatchRemaining = Math.max(0, Math.floor(Number(remainingRow.fee_debt_core)));
      }
    } catch (batchErr: any) {
      await payGuard.releaseReservation();
      const errMsg = String(batchErr?.message || '');

      // P1-1: Khi có `cleanIdemKey`, LUÔN kiểm tra `security_logs` trước (bất kể lỗi là `UNIQUE constraint` ở Stmt #4
      // hay `malformed JSON` ở Stmt #1 do yêu cầu song song trùng key đã trừ sạch nợ/ví trước đó).
      if (cleanIdemKey) {
        const racedAudit = await env.DB.prepare(
          `SELECT details FROM security_logs WHERE id = ? AND action = 'SELLER_SEPAY_PAY_DEBT' AND target_id = ? LIMIT 1`
        )
          .bind(auditLogId, seller.id)
          .first<{ details?: string }>();
        if (racedAudit) {
          let parsedDetails: PayDebtReplayPayload = {};
          try {
            parsedDetails = JSON.parse(racedAudit.details || '{}');
          } catch {}
          return resolveReplayResponseOrMismatch(parsedDetails, requestedAmountParam, canViewWallet, cleanIdemKey);
        }
      }

      // Vi phạm rào bất biến (thiếu số dư Ví Core hoặc công nợ thay đổi đồng thời)
      if (/bad_pay_debt_invariant|bad_pay_debt_post_invariant|malformed JSON/i.test(errMsg)) {
        const ownerRow = await env.DB.prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
          .bind(seller.owner_member_id)
          .first<{ balance?: number }>();
        const liveBalance = Number(ownerRow?.balance ?? -1);
        if (liveBalance < payAmount) {
          return new Response(
            JSON.stringify({
              success: false,
              error: canViewWallet
                ? `Số dư Ví Core của chủ gian hàng không đủ để thanh toán ${payAmount.toLocaleString('vi-VN')} Core công nợ phí SePay.`
                : 'Số dư Ví Core của chủ gian hàng không đủ để tất toán công nợ phí SePay.',
              code: 'INSUFFICIENT_CORE_BALANCE',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Công nợ phí SePay của gian hàng vừa thay đổi đồng thời. Vui lòng tải lại và thử lại.',
            code: 'DEBT_CHANGED_CONCURRENTLY',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }

      throw batchErr;
    }

    await invalidateCatalogEdgeCache(context as any, request, env as any).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        ...(cleanIdemKey ? { idempotency_key: cleanIdemKey, idempotent_replay: false } : {}),
        message: canViewWallet
          ? `Đã tất toán ${payAmount.toLocaleString('vi-VN')} Core công nợ phí SePay thành công!`
          : 'Đã tất toán công nợ phí SePay thành công!',
        paid_core: canViewWallet ? payAmount : null,
        remaining_debt_core: canViewWallet ? postBatchRemaining : null,
        wallet_hidden: !canViewWallet,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi thanh toán công nợ phí SePay.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
