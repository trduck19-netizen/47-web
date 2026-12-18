import { getRealEventsHub, saveRealEventsHub } from '../../services/realEventsHub';
import { ensureSchemaUpgrades } from '../../services/d1_service';
import { verifyAdminAuth } from '../../services/mission_service';
import { secureRandomFloat } from '../../services/secure_random';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

async function broadcastRealDepositToHub(env: Env, member: any, amount: number, creditedCore: number): Promise<void> {
  try {
    const hub = await getRealEventsHub(env);
    const rawMemberName = member?.display_name || member?.username || member?.displayName || 'Member';
    const maskedName = rawMemberName.length > 3
      ? `${rawMemberName.slice(0, 2)}***${rawMemberName.slice(-1)}`
      : `${rawMemberName.slice(0, 1)}**`;
    hub.events.unshift({
      id: `dep_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
      type: 'DEPOSIT_WALLET',
      title: 'Wallet deposit successful',
      message: `${maskedName} just deposited ${amount.toLocaleString('vi-VN')} VND (+${creditedCore} Core)`,
      timeAgo: 'just now',
      userName: maskedName,
      depositAmount: amount,
      isRealUser: true,
      timestamp: Date.now(),
      scheduledFireTime: Date.now(),
    });
    await saveRealEventsHub(env, hub);
  } catch (e) {
    console.warn('[SePay Credit] Hub broadcast error:', e);
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Cloudflare D1 database is not enabled.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // 1. Verify Admin permission (Tier-0 SEPAY_FULL — requires SUPER_ADMIN, Master Key, or key with SEPAY_FULL/BUNDLE_FINANCE_WALLET)
    const adminCheck = await verifyAdminAuth(request, env as any, 'SEPAY_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: adminCheck.error || 'Unauthorized: Tier-0 SEPAY_FULL / SUPER_ADMIN permission required for manual SePay Core credit.' }),
        { status: adminCheck.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    // 2. Parse payload
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid payload (JSON format required).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const memberId = String(body.memberId || body.member_id || body.userId || '').trim();
    const amount = Math.round(Number(body.amount || body.coreAmount || 0));
    const transactionId =
      String(body.transactionId ?? '').trim() ||
      String(body.txId ?? '').trim() ||
      `MANUAL_DEP_${Date.now()}`;
    const note =
      String(body.note ?? '').trim() ||
      String(body.description ?? '').trim() ||
      'Manual SePay deposit / Core adjustment';
    const gateway = String(body.gateway ?? '').trim() || 'SePay-Manual';

    if (!memberId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please provide a member ID or username (memberId).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (isNaN(amount) || amount <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Deposit amount must be greater than 0.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    // 3. Look up member in D1
    const member = await env.DB.prepare(`
      SELECT id, username, display_name, email, role, balance, status
      FROM members
      WHERE id = ? COLLATE NOCASE OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE
      LIMIT 1
    `).bind(memberId, memberId, memberId).first<any>();

    if (!member) {
      return new Response(
        JSON.stringify({ success: false, error: `No member found matching "${memberId}".` }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({ success: false, error: 'This member account is banned.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 4. Execute ACID Transaction Batch on Cloudflare D1
    const txId = `TX-MANUAL-${transactionId}`;
    const webhookTxId = `TX-DEP-${transactionId}`;

    const existingTx = await env.DB.prepare(
      "SELECT id, status, member_id, amount_in FROM sepay_transactions WHERE transaction_id = ? LIMIT 1"
    ).bind(transactionId).first<any>();

    // Strictly prevent double-credit if transaction already has status SUCCESS
    if (existingTx && existingTx.status === 'SUCCESS') {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Transaction #${transactionId} was already credited previously (to account ${existingTx.member_id || 'member'}). Cannot re-approve to prevent double crediting!`,
          isDuplicate: true,
          transactionId,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // Atomic precondition guard in batch: prevents duplicates even if webhook and manual credit race in the same millisecond
    // or when sepay_transactions was pruned while wallet_transactions still retains TX-MANUAL-* / TX-DEP-*
    const stmtGuard = env.DB.prepare(`
      SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM sepay_transactions WHERE transaction_id = ? AND status = 'SUCCESS')
         AND NOT EXISTS (SELECT 1 FROM wallet_transactions WHERE id IN (?, ?))
        THEN 1
        ELSE json('{"bad_sepay_dup_invariant')
      END
    `).bind(transactionId, txId, webhookTxId);

    // Atomic upsert: safe even if an UNMATCHED row is deleted concurrently between SELECT and batch()
    const stmt1 = env.DB.prepare(`
      INSERT INTO sepay_transactions (
        transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, note, created_at
      ) VALUES (?, ?, 'MANUAL_OVERRIDE', ?, ?, ?, 'SUCCESS', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ON CONFLICT(transaction_id) DO UPDATE SET
        status = 'SUCCESS',
        member_id = excluded.member_id,
        amount_in = excluded.amount_in,
        transaction_content = excluded.transaction_content,
        gateway = excluded.gateway,
        note = NULL
      WHERE sepay_transactions.status != 'SUCCESS'
    `).bind(transactionId, gateway, amount, note, member.id);

    const stmt2 = env.DB.prepare(`
      UPDATE members
      SET balance = COALESCE(balance, 0) + ?
      WHERE id = ?
    `).bind(amount, member.id);

    // §4(r): balance_before / balance_after are derived INSIDE the batch transaction from the row that
    // stmt2 just updated (members.balance already includes +amount), so 2 concurrent credits can never
    // write a stale balance_before. 0 rows inserted (member vanished) is caught by stmtPostGuard.
    const stmt3 = env.DB.prepare(`
      INSERT INTO wallet_transactions (
        id, member_id, member_email, type, amount,
        balance_before, balance_after, description, status, order_id, created_at
      )
      SELECT ?, m.id, ?, 'DEPOSIT', ?, COALESCE(m.balance, 0) - ?, COALESCE(m.balance, 0), ?, 'COMPLETED', NULL, datetime('now')
      FROM members m
      WHERE m.id = ?
    `).bind(
      txId,
      member.email || `${member.id}@member.pine-mall.internal`,
      amount,
      amount,
      note,
      member.id
    );

    // Schema-independent postcondition guard: both sepay_transactions (SUCCESS) and wallet_transactions (TX-MANUAL-*) must exist
    const stmtPostGuard = env.DB.prepare(`
      SELECT CASE
        WHEN EXISTS (SELECT 1 FROM sepay_transactions WHERE transaction_id = ? AND status = 'SUCCESS')
         AND EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ?)
        THEN 1
        ELSE json('{"bad_sepay_dup_invariant')
      END
    `).bind(transactionId, txId);

    await env.DB.batch([stmtGuard, stmt1, stmt2, stmt3, stmtPostGuard]);

    // 5. Read atomically recorded before/after balances from ledger (ensures balanceBefore + creditedCore === balanceAfter under concurrency)
    const ledgerRow = await env.DB.prepare('SELECT balance_before, balance_after FROM wallet_transactions WHERE id = ?')
      .bind(txId)
      .first<{ balance_before: number; balance_after: number }>();
    const updatedMem = ledgerRow
      ? null
      : await env.DB.prepare('SELECT balance FROM members WHERE id = ?').bind(member.id).first<any>();
    const balanceAfter = ledgerRow
      ? Number(ledgerRow.balance_after)
      : updatedMem
        ? Number(updatedMem.balance)
        : Number(member.balance || 0) + amount;
    const balanceBefore = ledgerRow ? Number(ledgerRow.balance_before) : balanceAfter - amount;

    // 6. Broadcast real user deposit event
    await broadcastRealDepositToHub(env, member, amount, amount);

    return new Response(
      JSON.stringify({
        success: true,
        message: `Credited +${amount.toLocaleString('vi-VN')} Core to account ${member.display_name || member.username} successfully!`,
        member: {
          id: member.id,
          username: member.username,
          displayName: member.display_name,
          email: member.email,
          balanceBefore,
          balanceAfter,
        },
        transactionId,
        walletTransactionId: txId,
        creditedCore: amount,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    const errMsg = String(err?.message || err || '');
    if (/UNIQUE constraint failed|PRIMARY KEY|bad_sepay_dup_invariant|malformed JSON/i.test(errMsg)) {
      return new Response(
        JSON.stringify({
          success: false,
          isDuplicate: true,
          error: 'This SePay transaction was already credited previously. Cannot re-approve to prevent double crediting!',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    console.error('[Admin SePay Credit Error]:', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Server error while crediting deposit: ' + errMsg }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
