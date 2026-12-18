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
        JSON.stringify({ success: false, error: 'D1 Database is not ready.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureMarketplaceSchema(env.DB);

    // 0. Strictly prohibit withdrawals via Store API Key or third-party token (Store Owner on web only)
    const storeKeyHeader = request.headers.get('X-Store-Key') || request.headers.get('x-store-key') || '';
    const authHeader = request.headers.get('Authorization') || '';
    if (storeKeyHeader || authHeader.includes('wcg_sk_') || authHeader.includes('wcg_app_tok_')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Withdrawals may only be initiated directly by the store owner on the web portal. Withdrawals via API Key / third-party token are prohibited by security policy.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 1. Authenticate via session_token, valid HMAC signature, or Personal API Key (X-User-AI-Key / Bearer wcg_ai_usr_*)
    const token = extractUserAiKeyFromRequest(request) || authHeader.replace(/^Bearer\s+/i, '').trim();
    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'seller' });
    if (!auth.authenticated || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in with a valid account to request a withdrawal.', required_scope: auth.required_scope }),
        { status: auth.required_scope ? 403 : 401, headers: CORS_HEADERS }
      );
    }

    // When called with a user AI API key: enforce wallet withdrawal scope & daily spend limit
    if (auth.authType === 'USER_AI_KEY') {
      const scopeCheck = checkAiScope(auth, 'seller');
      if (!scopeCheck.allowed) {
        return new Response(
          JSON.stringify({
            success: false,
            error: scopeCheck.error || 'API key lacks permission for the seller scope.',
            required_scope: 'seller',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    const memberId = auth.member.id;

    // 2. Verify store owner privileges (sub-accounts cannot withdraw §0.5)
    const seller = await env.DB
      .prepare("SELECT * FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 1")
      .bind(memberId)
      .first<SellerRecord>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Only the store owner can submit withdrawal requests.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const sellerStatusUpper = String(seller.status || '').toUpperCase().trim();
    const isFraudBanned = Number((seller as any).fraud_banned || 0) === 1;
    let riskAssessment: { risk_tier?: string } | null = null;
    try {
      riskAssessment = await env.DB
        .prepare('SELECT risk_tier FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<{ risk_tier?: string }>();
    } catch (riskErr: any) {
      // Fail-closed (catalog S3.7): only a genuinely unprovisioned risk table may default to SAFE.
      if (!/no such table/i.test(String(riskErr?.message || riskErr || ''))) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'RISK_LOOKUP_UNAVAILABLE',
            error: 'Risk verification is temporarily unavailable. Please retry your withdrawal shortly.',
          }),
          { status: 503, headers: CORS_HEADERS }
        );
      }
    }
    const riskTierUpper = String(riskAssessment?.risk_tier || 'SAFE').toUpperCase().trim();

    if (sellerStatusUpper !== 'ACTIVE' || isFraudBanned || riskTierUpper === 'BLOCKED') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_WITHDRAW_BLOCKED',
          error: 'Store is not fully active or is suspended/risk-blocked (BLOCKED) and cannot withdraw funds.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 3. Verify payout bank account details
    if (!seller.bank_name || !seller.bank_account || !seller.bank_account_name) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Store has not configured a payout bank account yet. Please update it in Store Settings before withdrawing.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4. Parse withdrawal amount
    const body = (await request.json().catch(() => ({}))) as any;
    const rawAmount = Number(body?.amount_core ?? body?.amount);
    const amount = Number.isFinite(rawAmount) ? Math.floor(rawAmount) : 0;

    if (!Number.isFinite(rawAmount) || amount < 1) {
      return new Response(
        JSON.stringify({ success: false, error: 'Minimum withdrawal amount is 1 Core and must be a valid number.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4.5. Personal User API Payment Pre-Flight + Dry-run Quota Guard (block early BEFORE balance check — prevents 400 vs 403 oracle)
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

    // Check for existing PENDING or APPROVED undisbursed withdrawal requests (prevents structuring multiple <= 500 Core withdrawals)
    const pendingWithdrawal = await env.DB.prepare(`
      SELECT id FROM seller_withdrawals
      WHERE seller_id = ? AND status IN ('PENDING', 'APPROVED') AND deleted_at IS NULL
      LIMIT 1
    `).bind(seller.id).first<any>();

    if (pendingWithdrawal) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Your store already has a pending withdrawal request. Please wait for it to be processed before creating another.',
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
                error: `Insufficient available balance. You have ${availableBalance.toLocaleString('vi-VN')} Core available, requested ${amount.toLocaleString('vi-VN')} Core.`,
                available_balance: availableBalance,
                requested_amount: amount,
              }
            : {
                success: false,
                error: 'Insufficient available balance for this withdrawal request.',
                requested_amount: amount,
                wallet_hidden: true,
              }
        ),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 5. Check auto-approve vs manual review threshold (§8) — HIGH risk stores always require manual review
    const config = await getMarketplaceConfig(env.DB);
    const threshold = config.withdraw_approval_threshold_core || 500;
    const isAutoApproved = riskTierUpper !== 'HIGH' && amount <= threshold;
    const initialStatus = isAutoApproved ? 'APPROVED' : 'PENDING';
    const initialNote = isAutoApproved
      ? `Auto-approved (amount ${amount} Core <= threshold ${threshold} Core). Pending bank transfer.`
      : riskTierUpper === 'HIGH'
      ? `Pending manual review (store is at HIGH risk warning level).`
      : `Pending review (amount ${amount} Core > threshold ${threshold} Core).`;

    const randHex = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
    const withdrawalId = `wdr_${Date.now()}_${randHex}`;
    const nowIso = new Date().toISOString();

    // 5.5. Personal User API Payment Guard (after parsing & validating amount, prevents TDZ & daily quota race)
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

    // 6. Atomic execution with json('{"bad_invariant') guard (prevents double-withdraw race & negative balance):
    // Reserve funds from available balance (available_balance_core -= amount)
    // Create seller_withdrawals record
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
          JSON.stringify({ success: false, error: 'Insufficient available balance or another concurrent transaction is in progress.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    const updateSellerMeta = (batchRes[1] as any)?.meta;
    if (updateSellerMeta && updateSellerMeta.changes === 0) {
      await withdrawGuard.releaseReservation();
      return new Response(
        JSON.stringify({ success: false, error: 'Insufficient available balance or another concurrent transaction is in progress.' }),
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
          ? `Withdrawal request for ${amount.toLocaleString('vi-VN')} Core was auto-approved. An Administrator will transfer funds to your configured bank account.`
          : `Withdrawal request for ${amount.toLocaleString('vi-VN')} Core submitted successfully and is awaiting Administrator approval.`,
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to submit withdrawal request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
