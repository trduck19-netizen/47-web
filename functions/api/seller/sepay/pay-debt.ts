import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { computeSha256 } from '../../../services/mission_service';
import { enforceUserApiPaymentGuard, parseUserAiWalletPermissions } from '../../../services/user_ai_api_service';
import { ensureSellerSepaySchema, SellerSepayConfigRow } from '../../../services/seller_sepay_service';
import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { assertPlatformWalletEnabled } from '../../../services/marketplace_service';
import { secureRandomFloat } from '../../../services/secure_random';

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
            ? 'Idempotency-Key has already been used for a different settlement amount. Please generate a new Idempotency-Key for this transaction.'
            : 'Idempotency-Key has already been used with different payment parameters.',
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
        ? `Successfully settled ${paidCore.toLocaleString('vi-VN')} Core of SePay fee debt!`
        : 'SePay fee debt settled successfully!',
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
 * Store owner settles postpaid SePay fee debt (when Admin configures fee % > 0) using their Core Wallet.
 * Executes 100% atomically inside a single `env.DB.batch([...])` with schema-independent entry/exit invariant guards and `Idempotency-Key` deduplication.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can settle SePay fee debt.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }

    const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
    if (walletGateRes) return walletGateRes;

    await ensureSellerSepaySchema(env.DB);

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;

    // Stage A: Early block for Personal User API when payment toggle is OFF / missing scope / missing auto_approve
    // BEFORE payload validation, idempotency replay, and seller_sepay_configs queries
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

    // LOW-1: If the account owner lowered daily_spend_limit to 0, hard-block BEFORE Stage B idempotency replay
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
            error: 'Personal API key has a daily spend limit of 0. Please increase the limit manually on the Web portal.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    // P2-3: If caller explicitly passes `amount_core`, require a positive integer >= 1 (never fail-open and debit full debt)
    let requestedAmountParam: number | null = null;
    if (body.amount_core !== undefined && body.amount_core !== null && body.amount_core !== '') {
      const parsedNum = Number(body.amount_core);
      if (!Number.isFinite(parsedNum) || !Number.isInteger(parsedNum) || parsedNum < 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_AMOUNT',
            error: 'Settlement amount (`amount_core`) must be a positive integer greater than 0.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      requestedAmountParam = parsedNum;
    }

    // Optional Idempotency-Key (header takes precedence over body; must match safe ASCII format if provided)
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
          error: 'Invalid Idempotency-Key (must be 4-128 ASCII characters matching [a-zA-Z0-9_-:.]).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const cleanIdemKey = rawIdemStr;
    const auditLogId = cleanIdemKey
      ? `sepay_paydebt_idem_${(await computeSha256(`${seller.id}:${cleanIdemKey}`)).slice(0, 32)}`
      : `sepay_paydebt_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 10)}`;

    // Stage B: Durable Idempotency Replay via `security_logs.id` primary key (does not re-consume daily quota)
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

    // Stage C: Early block on exhausted daily limit or exceeded cap BEFORE reading fee_debt_core (prevents debt existence oracle)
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
            : 'Debt settlement amount exceeds the allowed spend limit of this API Key.',
        }),
        { status: preflightQuota.status || 403, headers: CORS_HEADERS }
      );
    }

    const cfg = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerSepayConfigRow>();

    // LOW-4: Use Math.floor to avoid rounding up above the actual REAL value in D1
    const currentDebt = Math.max(0, Math.floor(Number(cfg?.fee_debt_core || 0)));
    if (currentDebt <= 0) {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'Your store currently has no outstanding SePay fee debt.',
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
            : 'Debt settlement amount exceeds the allowed spend limit of this API Key.',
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

    // Stage E: Single atomic transaction `env.DB.batch([...])`
    // (entry guard -> debit wallet -> reduce debt -> write audit/idempotency -> exit guard -> read final debt inside the same batch)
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

        // P2-2: Read `fee_debt_core` inside the same batch — 100% consistent with security_logs and cannot throw 500 post-commit
        env.DB.prepare('SELECT fee_debt_core FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1').bind(seller.id),
      ]);

      const remainingRow = (batchResults?.[5]?.results?.[0] as { fee_debt_core?: number } | undefined) || null;
      if (remainingRow && Number.isFinite(Number(remainingRow.fee_debt_core))) {
        postBatchRemaining = Math.max(0, Math.floor(Number(remainingRow.fee_debt_core)));
      }
    } catch (batchErr: any) {
      await payGuard.releaseReservation();
      const errMsg = String(batchErr?.message || '');

      // P1-1: When `cleanIdemKey` is present, ALWAYS check `security_logs` first (whether the error was `UNIQUE constraint` on Stmt #4
      // or `malformed JSON` on Stmt #1 caused by a concurrent duplicate-key request clearing debt/wallet first).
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

      // Invariant guard violation (insufficient Core Wallet balance or concurrent debt change)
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
                ? `Store owner Core Wallet balance is insufficient to settle ${payAmount.toLocaleString('vi-VN')} Core of SePay fee debt.`
                : 'Store owner Core Wallet balance is insufficient to settle SePay fee debt.',
              code: 'INSUFFICIENT_CORE_BALANCE',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Store SePay fee debt changed concurrently. Please refresh and try again.',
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
          ? `Successfully settled ${payAmount.toLocaleString('vi-VN')} Core of SePay fee debt!`
          : 'SePay fee debt settled successfully!',
        paid_core: canViewWallet ? payAmount : null,
        remaining_debt_core: canViewWallet ? postBatchRemaining : null,
        wallet_hidden: !canViewWallet,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to settle SePay fee debt.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
