import { ensureMarketplaceSchema, logAdminAudit } from '../../../services/d1_service';
import { getMarketplaceConfig, SellerRecord } from '../../../services/marketplace_service';
import { authenticateCaller, checkAiScope } from '../../../services/auth_service';
import { enforceUserApiPaymentGuard, extractUserAiKeyFromRequest, parseUserAiWalletPermissions } from '../../../services/user_ai_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database chưa sẵn sàng.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureMarketplaceSchema(env.DB);

    // 0. Nghiêm cấm rút tiền qua API Key hoặc Token bên thứ 3 (Chỉ chủ gian hàng tự làm trên web)
    const storeKeyHeader = request.headers.get('X-Store-Key') || request.headers.get('x-store-key') || '';
    const authHeader = request.headers.get('Authorization') || '';
    if (storeKeyHeader || authHeader.includes('wcg_sk_') || authHeader.includes('wcg_app_tok_')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Rút tiền chỉ được phép thực hiện trực tiếp bởi chủ gian hàng trên giao diện web. Thao tác qua API Key / Token bên thứ ba bị nghiêm cấm theo quy định bảo mật.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 1. Xác thực đăng nhập qua session_token, mã ký HMAC hợp lệ, hoặc Khóa API cá nhân (X-User-AI-Key / Bearer wcg_ai_usr_*)
    const token = extractUserAiKeyFromRequest(request) || authHeader.replace(/^Bearer\s+/i, '').trim();
    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'seller' });
    if (!auth.authenticated || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập tài khoản hợp lệ để rút tiền.', required_scope: auth.required_scope }),
        { status: auth.required_scope ? 403 : 401, headers: CORS_HEADERS }
      );
    }

    // Nếu gọi bằng Khóa API AI của người dùng: bắt buộc kiểm tra quyền rút ví & hạn mức ngày
    if (auth.authType === 'USER_AI_KEY') {
      const scopeCheck = checkAiScope(auth, 'seller');
      if (!scopeCheck.allowed) {
        return new Response(
          JSON.stringify({
            success: false,
            error: scopeCheck.error || 'Khóa API không có quyền truy cập phạm vi seller.',
            required_scope: 'seller',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    const memberId = auth.member.id;

    // 2. Kiểm tra quyền chủ gian hàng (subaccount cấm rút tiền §0.5)
    const seller = await env.DB
      .prepare("SELECT * FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 1")
      .bind(memberId)
      .first<SellerRecord>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Chỉ chủ gian hàng mới có quyền thực hiện yêu cầu rút tiền.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const sellerStatusUpper = String(seller.status || '').toUpperCase().trim();
    const isFraudBanned = Number((seller as any).fraud_banned || 0) === 1;
    const riskAssessment = await env.DB
      .prepare('SELECT risk_tier FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<{ risk_tier?: string }>()
      .catch(() => null);
    const riskTierUpper = String(riskAssessment?.risk_tier || 'SAFE').toUpperCase().trim();

    if (sellerStatusUpper !== 'ACTIVE' || isFraudBanned || riskTierUpper === 'BLOCKED') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_WITHDRAW_BLOCKED',
          error: 'Gian hàng chưa kích hoạt đầy đủ hoặc đang bị khóa/cảnh báo rủi ro cao (BLOCKED), không thể rút tiền.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 3. Kiểm tra thông tin tài khoản ngân hàng
    if (!seller.bank_name || !seller.bank_account || !seller.bank_account_name) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Gian hàng chưa cập nhật thông tin tài khoản ngân hàng nhận tiền. Vui lòng cập nhật tại Cài Đặt Gian Hàng trước khi rút.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4. Phân tích số tiền rút
    const body = (await request.json().catch(() => ({}))) as any;
    const rawAmount = Number(body?.amount_core ?? body?.amount);
    const amount = Number.isFinite(rawAmount) ? Math.floor(rawAmount) : 0;

    if (!Number.isFinite(rawAmount) || amount < 1) {
      return new Response(
        JSON.stringify({ success: false, error: 'Số tiền rút tối thiểu là 1 Core và phải là số hợp lệ.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4.5. Personal User API Payment Pre-Flight + Dry-run Quota Guard (chặn sớm TRƯỚC kiểm tra số dư khả dụng — chống oracle 400 vs 403)
    const preflightWithdrawGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'seller_withdraw',
      amountCore: amount,
      dryRun: true,
      endpoint: '/api/seller/finance/withdraw',
    });
    if (!preflightWithdrawGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: preflightWithdrawGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: preflightWithdrawGuard.error,
        }),
        { status: preflightWithdrawGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // Kiểm tra xem có yêu cầu rút nào đang PENDING hoặc APPROVED chưa giải ngân không (chống chia nhỏ rút liên tiếp <= 500 Core)
    const pendingWithdrawal = await env.DB.prepare(`
      SELECT id FROM seller_withdrawals
      WHERE seller_id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
      LIMIT 1
    `).bind(seller.id).first<any>();

    if (pendingWithdrawal) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Gian hàng đang có 1 yêu cầu rút tiền đang chờ duyệt. Vui lòng chờ xử lý xong trước khi tạo thêm.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const canExposeBalance =
      auth.authType !== 'USER_AI_KEY' ||
      Boolean(
        parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).payment_enabled &&
          parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).wallet_view
      );
    const availableBalance = Number(seller.available_balance_core) || 0;
    if (amount > availableBalance) {
      return new Response(
        JSON.stringify(
          canExposeBalance
            ? {
                success: false,
                error: `Số dư khả dụng không đủ. Bạn có ${availableBalance.toLocaleString('vi-VN')} Core khả dụng, yêu cầu rút ${amount.toLocaleString('vi-VN')} Core.`,
                available_balance: availableBalance,
                requested_amount: amount,
              }
            : {
                success: false,
                error: 'Số dư khả dụng không đủ cho yêu cầu rút tiền này.',
                requested_amount: amount,
                wallet_hidden: true,
              }
        ),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 5. Kiểm tra ngưỡng duyệt tự động vs duyệt tay (§8) — gian hàng HIGH risk luôn ép duyệt tay
    const config = await getMarketplaceConfig(env.DB);
    const threshold = config.withdraw_approval_threshold_core || 500;
    const isAutoApproved = riskTierUpper !== 'HIGH' && amount <= threshold;
    const initialStatus = isAutoApproved ? 'APPROVED' : 'PENDING';
    const initialNote = isAutoApproved
      ? `Tự động duyệt (số tiền ${amount} Core <= ngưỡng ${threshold} Core). Chờ chuyển khoản.`
      : riskTierUpper === 'HIGH'
      ? `Chờ duyệt thủ công (gian hàng đang ở mức cảnh báo rủi ro HIGH).`
      : `Chờ duyệt (số tiền ${amount} Core > ngưỡng ${threshold} Core).`;

    const randHex = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
    const withdrawalId = `wdr_${Date.now()}_${randHex}`;
    const nowIso = new Date().toISOString();

    // 5.5. Personal User API Payment Guard (sau khi parse & validate amount, chống TDZ & đua tranh hạn mức rút ngày)
    const withdrawGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'seller_withdraw',
      amountCore: amount,
      endpoint: '/api/seller/finance/withdraw',
    });
    if (!withdrawGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: withdrawGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: withdrawGuard.error,
        }),
        { status: withdrawGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    // 6. Thực thi nguyên tử với rào vào/ra json('{"bad_invariant') (chống double-withdraw race & âm số dư):
    // Tạm khóa số tiền trong ngăn khả dụng (available_balance_core -= amount)
    // Tạo bản ghi seller_withdrawals
    let batchRes: any[];
    try {
      batchRes = await env.DB.batch([
        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM sellers
              WHERE id = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0
                AND deleted_at IS NULL AND COALESCE(available_balance_core, 0) >= ?
            )
            AND NOT EXISTS (
              SELECT 1 FROM seller_withdrawals
              WHERE seller_id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
            )
            THEN 1
            ELSE json('{"bad_withdraw_invariant')
          END
        `).bind(seller.id, amount, seller.id),

        env.DB.prepare(`
          UPDATE sellers
          SET available_balance_core = COALESCE(available_balance_core, 0) - ?, updated_at = ?
          WHERE id = ? AND status = 'ACTIVE' AND COALESCE(fraud_banned, 0) = 0
            AND COALESCE(available_balance_core, 0) >= ?
        `).bind(amount, nowIso, seller.id, amount),

        env.DB.prepare(`
          INSERT INTO seller_withdrawals (
            id, seller_id, amount_core, bank_name, bank_account, bank_account_name,
            status, requested_by, reviewed_by, review_note, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          withdrawalId,
          seller.id,
          amount,
          seller.bank_name,
          seller.bank_account,
          seller.bank_account_name,
          initialStatus,
          auth.member.username || auth.member.email,
          isAutoApproved ? 'system_auto' : null,
          initialNote,
          nowIso,
          nowIso
        ),
      ]);
    } catch (batchErr: any) {
      await withdrawGuard.releaseReservation();
      if (/malformed JSON/i.test(String(batchErr?.message || batchErr || ''))) {
        return new Response(
          JSON.stringify({ success: false, error: 'Số dư khả dụng không đủ hoặc có giao dịch khác thực hiện song song.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    const updateSellerMeta = (batchRes[1] as any)?.meta;
    if (updateSellerMeta && updateSellerMeta.changes === 0) {
      await withdrawGuard.releaseReservation();
      return new Response(
        JSON.stringify({ success: false, error: 'Số dư khả dụng không đủ hoặc có giao dịch khác thực hiện song song.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    await logAdminAudit(env.DB, {
      actorName: auth.member.username || auth.member.email,
      actorEmail: auth.member.email,
      action: 'SELLER_WITHDRAWAL_REQUESTED',
      targetId: withdrawalId,
      details: {
        seller_id: seller.id,
        amount_core: amount,
        bank_name: seller.bank_name,
        bank_account: seller.bank_account,
        status: initialStatus,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: isAutoApproved
          ? `Yêu cầu rút ${amount.toLocaleString('vi-VN')} Core đã được duyệt tự động. Quản trị viên sẽ chuyển khoản theo thông tin ngân hàng của bạn.`
          : `Yêu cầu rút ${amount.toLocaleString('vi-VN')} Core đã gửi thành công và đang chờ Quản trị viên duyệt.`,
        withdrawal: {
          id: withdrawalId,
          amount_core: amount,
          status: initialStatus,
          bank_name: canExposeBalance ? seller.bank_name : null,
          bank_account: canExposeBalance ? seller.bank_account : null,
          bank_account_name: canExposeBalance ? seller.bank_account_name : null,
          wallet_hidden: !canExposeBalance,
          created_at: nowIso,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[sellerWithdraw error]', err);
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi khi gửi yêu cầu rút tiền.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
