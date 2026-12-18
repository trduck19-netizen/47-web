import { ensureSchemaUpgrades, getSettingD1, setSettingD1 } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { getRealEventsHub, saveRealEventsHub } from '../../../services/realEventsHub';
import { secureRandomFloat } from '../../../services/secure_random';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

async function broadcastRealDepositToHub(env: Env, member: any, amount: number): Promise<void> {
  try {
    const hub = await getRealEventsHub(env);
    const rawMemberName = member?.display_name || member?.username || member?.displayName || 'Member';
    const maskedName = rawMemberName.length > 3
      ? `${rawMemberName.slice(0, 2)}***${rawMemberName.slice(-1)}`
      : `${rawMemberName.slice(0, 1)}**`;
    hub.events.unshift({
      id: `dep_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
      type: 'DEPOSIT_WALLET',
      title: 'Core wallet credited successfully',
      message: `${maskedName} just received +${amount.toLocaleString('vi-VN')} Core in their wallet`,
      timeAgo: 'just now',
      userName: maskedName,
      depositAmount: amount,
      isRealUser: true,
      timestamp: Date.now(),
      scheduledFireTime: Date.now(),
    });
    await saveRealEventsHub(env, hub);
  } catch (e) {
    console.warn('[Adjust Balance] Hub broadcast error:', e);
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

    // 1. Verify Administrator (Tier-0: requires SUPER_ADMIN, Master Secret, or API Key with WALLET_ADJUST_MANAGE / ADMIN_FULL)
    const adminCheck = await verifyAdminAuth(request, env as any, 'WALLET_ADJUST_MANAGE');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: adminCheck.error || 'SUPER_ADMIN or API Key with WALLET_ADJUST_MANAGE / ADMIN_FULL permission required.',
        }),
        { status: adminCheck.statusCode || 403, headers: CORS_HEADERS }
      );
    }

    // 2. Parse payload JSON
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid request payload (JSON format required).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const memberId = String(body.memberId || body.member_id || body.userId || body.id || '').trim();
    const rawAmount = body.amount ?? body.coreAmount ?? body.core;
    const typeStr = String(body.type || body.action_type || '').toUpperCase().trim();
    const reason = String(body.reason || body.note || body.description || '').trim();
    const idempotencyKey = String(body.idempotencyKey || body.idempotency_key || '').trim();

    // 3. Strict validation
    if (!memberId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please provide a member ID (memberId).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const numAmount = Number(rawAmount);
    if (rawAmount === undefined || rawAmount === null || rawAmount === '' || isNaN(numAmount) || !Number.isFinite(numAmount)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid adjustment amount (must be an integer > 0).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (numAmount <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Adjustment amount must be greater than 0 (zero or negative values are rejected).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const amount = Math.floor(numAmount);
    if (amount <= 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Minimum adjustment amount is 1 Core.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let adjType: 'ADD' | 'SUBTRACT' = 'ADD';
    if (typeStr === 'SUBTRACT' || typeStr === 'SUB' || typeStr === 'TRU' || typeStr === 'DEDUCT') {
      adjType = 'SUBTRACT';
    } else if (typeStr === 'ADD' || typeStr === 'CONG' || typeStr === 'PLUS' || typeStr === 'CREDIT' || typeStr === '') {
      adjType = 'ADD';
    } else {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid adjustment type (only ADD or SUBTRACT is accepted).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    // 4. Look up member in D1 SQL first to obtain canonical member.id
    const member = await env.DB.prepare(`
      SELECT id, username, display_name, email, phone, role, balance, total_spent, status
      FROM members
      WHERE id = ? OR username = ? OR email = ?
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
        JSON.stringify({ success: false, error: 'This member account is BANNED.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // 5. Duplicate-click protection (60-second Idempotency Guard - Safe & Non-blocking)
    // NEVER use LIKE on the details column to avoid SQLite "LIKE or GLOB pattern too complex"
    let deterministicLogId = '';
    if (idempotencyKey) {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(idempotencyKey));
      const hashHex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      deterministicLogId = `sec_adj_idem_${hashHex.slice(0, 40)}`;
      try {
        const directHit = await env.DB.prepare('SELECT details FROM security_logs WHERE id = ? LIMIT 1')
          .bind(deterministicLogId)
          .first<any>();
        if (directHit?.details) {
          const parsedDetails = JSON.parse(directHit.details);
          return new Response(
            JSON.stringify({
              success: true,
              message: 'Transaction was already processed previously (Idempotent Guard).',
              isDuplicate: true,
              member: parsedDetails.member || {
                id: member.id,
                username: member.username,
                displayName: member.display_name || member.username,
                email: member.email,
                balance: Number(member.balance) || 0,
              },
              transaction: parsedDetails.transaction || null,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      } catch {}

      try {
        const recentLogs = await env.DB.prepare(`
          SELECT details, created_at 
          FROM security_logs 
          WHERE action = 'ADJUST_MEMBER_BALANCE' 
            AND target_id = ? 
            AND created_at >= datetime('now', '-60 seconds') 
          ORDER BY created_at DESC 
          LIMIT 5
        `).bind(member.id).all<any>();

        if (recentLogs?.results && recentLogs.results.length > 0) {
          for (const row of recentLogs.results) {
            if (!row.details) continue;
            try {
              const parsedDetails = JSON.parse(row.details);
              if (parsedDetails && parsedDetails.idempotencyKey === idempotencyKey) {
                return new Response(
                  JSON.stringify({
                    success: true,
                    message: 'Transaction was already processed previously (Idempotent Guard).',
                    isDuplicate: true,
                    member: parsedDetails.member || {
                      id: member.id,
                      username: member.username,
                      displayName: member.display_name || member.username,
                      email: member.email,
                      balance: member.balance,
                    },
                    transaction: parsedDetails.transaction || null,
                  }),
                  { status: 200, headers: CORS_HEADERS }
                );
              }
            } catch {
              // Ignore malformed individual JSON entries
            }
          }
        }
      } catch (idempError) {
        console.warn('[Adjust Balance] Idempotency check error (non-fatal):', idempError);
      }
    }

    // 6. Compute projected balance & execute atomic ACID Transaction Batch (never overwrite absolute balance)
    const snapshotBefore = Math.max(0, Number(member.balance) || 0);
    const delta = adjType === 'ADD' ? amount : -amount;
    let balanceBefore = snapshotBefore;
    let balanceAfter = adjType === 'ADD' ? snapshotBefore + amount : snapshotBefore - amount;

    if (adjType === 'SUBTRACT' && snapshotBefore < amount) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Member current balance (${snapshotBefore.toLocaleString('vi-VN')} Core) is insufficient to deduct ${amount.toLocaleString('vi-VN')} Core.`,
          currentBalance: snapshotBefore,
          requestedDeduction: amount,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 7. Execute ACID Transaction Batch on Cloudflare D1 (relative SQL UPDATE + idempotent security_logs PK)
    const txRandBytes = new Uint8Array(4);
    crypto.getRandomValues(txRandBytes);
    const txRandHex = Array.from(txRandBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const txId = `tx_adj_${Date.now()}_${txRandHex}`;
    const logId = deterministicLogId || `sec_adj_${Date.now()}_${txRandHex}`;
    const nowIso = new Date().toISOString();
    const noteText = reason || (adjType === 'ADD' ? `Admin credited +${amount.toLocaleString('vi-VN')} Core` : `Admin deducted -${amount.toLocaleString('vi-VN')} Core`);

    const actorName = adminCheck.adminName || 'Admin';
    const actorEmail = adminCheck.adminId || 'admin@codegame.shop';
    const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';

    const logDetails = JSON.stringify({
      actionType: adjType,
      amount,
      delta,
      balanceBefore: snapshotBefore,
      balanceAfter,
      memberId: member.id,
      memberUsername: member.username,
      memberEmail: member.email,
      reason: noteText,
      idempotencyKey: idempotencyKey || null,
      transactionId: txId,
      member: {
        id: member.id,
        username: member.username,
        displayName: member.display_name || member.username,
        email: member.email,
        balance: balanceAfter,
        balanceBefore: snapshotBefore,
        balanceAfter,
      },
      transaction: {
        id: txId,
        type: 'ADMIN_ADJUST',
        amount: delta,
        balanceBefore: snapshotBefore,
        balanceAfter,
        description: noteText,
        createdAt: nowIso,
      },
    });

    const guardStmt =
      adjType === 'SUBTRACT'
        ? env.DB.prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM members WHERE id = ? AND COALESCE(balance, 0) >= ?)
               THEN 1
               ELSE json('{"bad_invariant')
             END`
          ).bind(member.id, amount)
        : env.DB.prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM members WHERE id = ?)
               THEN 1
               ELSE json('{"bad_invariant')
             END`
          ).bind(member.id);

    const updateBalanceStmt =
      adjType === 'SUBTRACT'
        ? env.DB.prepare(
            'UPDATE members SET balance = COALESCE(balance, 0) - ?, updated_at = ? WHERE id = ? AND COALESCE(balance, 0) >= ?'
          ).bind(amount, nowIso, member.id, amount)
        : env.DB.prepare('UPDATE members SET balance = COALESCE(balance, 0) + ?, updated_at = ? WHERE id = ?').bind(
            amount,
            nowIso,
            member.id
          );

    try {
      await env.DB.batch([
        guardStmt,
        updateBalanceStmt,
        env.DB.prepare(`
          INSERT INTO wallet_transactions (id, member_id, member_email, type, amount, balance_before, balance_after, description, status, created_at)
          SELECT ?, id, COALESCE(email, ''), 'ADMIN_ADJUST', ?, COALESCE(balance, 0) - ?, COALESCE(balance, 0), ?, 'COMPLETED', ?
          FROM members
          WHERE id = ?
        `).bind(txId, delta, delta, noteText, nowIso, member.id),
        env.DB.prepare(`
          INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
          VALUES (?, ?, ?, 'ADJUST_MEMBER_BALANCE', ?, ?, 'CRITICAL', ?, ?)
        `).bind(logId, actorName, actorEmail, member.id, clientIp, logDetails, nowIso),
      ]);
    } catch (batchErr: any) {
      const msg = String(batchErr?.message || batchErr || '');
      if (deterministicLogId && /UNIQUE constraint failed|PRIMARY KEY/i.test(msg)) {
        const dupRow = await env.DB.prepare('SELECT details FROM security_logs WHERE id = ? LIMIT 1')
          .bind(deterministicLogId)
          .first<any>()
          .catch(() => null);
        let parsedDetails: any = null;
        try {
          if (dupRow?.details) parsedDetails = JSON.parse(dupRow.details);
        } catch {}
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Transaction was already processed previously (Idempotent Guard).',
            isDuplicate: true,
            member: parsedDetails?.member || {
              id: member.id,
              username: member.username,
              displayName: member.display_name || member.username,
              email: member.email,
              balance: Number(member.balance) || 0,
            },
            transaction: parsedDetails?.transaction || null,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
      if (/malformed JSON/i.test(msg)) {
        const freshMember = await env.DB.prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
          .bind(member.id)
          .first<{ balance?: number }>()
          .catch(() => null);
        if (!freshMember) {
          return new Response(
            JSON.stringify({ success: false, error: 'Member not found for balance adjustment.' }),
            { status: 404, headers: CORS_HEADERS }
          );
        }
        const liveBal = Math.max(0, Number(freshMember.balance) || 0);
        return new Response(
          JSON.stringify({
            success: false,
            error: `Member current balance (${liveBal.toLocaleString('vi-VN')} Core) is insufficient to deduct ${amount.toLocaleString('vi-VN')} Core.`,
            currentBalance: liveBal,
            requestedDeduction: amount,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    const committedTx = await env.DB.prepare('SELECT balance_before, balance_after FROM wallet_transactions WHERE id = ? LIMIT 1')
      .bind(txId)
      .first<{ balance_before?: number; balance_after?: number }>()
      .catch(() => null);
    if (committedTx && Number.isFinite(Number(committedTx.balance_after))) {
      balanceBefore = Number(committedTx.balance_before ?? balanceBefore);
      balanceAfter = Number(committedTx.balance_after);
    }

    // 8. Sync into cached wcg_admin_members_v4 in system_settings (if present)
    try {
      const rawMembers = await getSettingD1(env.DB, 'wcg_admin_members_v4', []);
      if (Array.isArray(rawMembers)) {
        let changed = false;
        const updatedRaw = rawMembers.map((m: any) => {
          if (m.id === member.id || m.username === member.username || m.email === member.email) {
            changed = true;
            return { ...m, balance: balanceAfter, wallet_balance: balanceAfter };
          }
          return m;
        });
        if (changed) {
          await setSettingD1(env.DB, 'wcg_admin_members_v4', updatedRaw);
        }
      }
    } catch {}

    // 9. Broadcast realtime event when crediting Core
    if (adjType === 'ADD' && amount >= 1000) {
      await broadcastRealDepositToHub(env, member, amount).catch(() => {});
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: `${adjType === 'ADD' ? 'Credited' : 'Deducted'} ${amount.toLocaleString('vi-VN')} Core ${adjType === 'ADD' ? 'to' : 'from'} account ${member.display_name || member.username}.`,
        member: {
          id: member.id,
          username: member.username,
          displayName: member.display_name || member.username,
          email: member.email,
          balanceBefore,
          balanceAfter,
          balance: balanceAfter,
          wallet_balance: balanceAfter,
        },
        transaction: {
          id: txId,
          type: 'ADMIN_ADJUST',
          amount: delta,
          balanceBefore,
          balanceAfter,
          description: noteText,
          createdAt: nowIso,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: `Server error while adjusting wallet balance: ${error.message || 'Unknown error'}`,
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
