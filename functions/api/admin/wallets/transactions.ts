import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { aggregateDepositKpis } from '../../../services/kpi_service';
import { verifyAdminAuth } from '../../../services/mission_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Forwarded-Sync, X-Tenant-Id, X-Requested-With',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/wallets/transactions
 * List wallet balance changes (wallet transaction history) with pagination and filters
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'WALLET_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized: WALLET_MANAGE or MEMBERS_FULL permission required.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10) || 20));
    const memberId = (url.searchParams.get('memberId') || url.searchParams.get('userId') || url.searchParams.get('member_id') || '').trim();
    const type = (url.searchParams.get('type') || 'ALL').toUpperCase().trim();
    const status = (url.searchParams.get('status') || 'ALL').toUpperCase().trim();
    const search = (url.searchParams.get('search') || url.searchParams.get('q') || '').trim();

    const conditions: string[] = [];
    const params: any[] = [];
    // Summary conditions keep memberId/search filters but intentionally omit `type`
    // so Admin KPI cards remain accurate when filtering rows by transaction type,
    // and enforce completed-only accounting unless caller requests a specific status.
    const summaryConditions: string[] = [];
    const summaryParams: any[] = [];

    if (memberId) {
      conditions.push('(member_id = ? OR member_email = ?)');
      params.push(memberId, memberId);
      summaryConditions.push('(member_id = ? OR member_email = ?)');
      summaryParams.push(memberId, memberId);
    }

    if (type !== 'ALL' && type !== '') {
      if (type === 'ORDER_PAYMENT' || type === 'PURCHASE') {
        conditions.push("type IN ('ORDER_PAYMENT', 'PURCHASE')");
      } else {
        conditions.push('type = ?');
        params.push(type);
      }
    }

    if (status !== 'ALL' && status !== '') {
      conditions.push('status = ?');
      params.push(status);
      summaryConditions.push('status = ?');
      summaryParams.push(status);
    } else {
      summaryConditions.push("COALESCE(status, 'COMPLETED') = 'COMPLETED'");
    }

    if (search) {
      conditions.push('(id LIKE ? OR member_email LIKE ? OR description LIKE ? OR order_id LIKE ?)');
      const wild = `%${search}%`;
      params.push(wild, wild, wild, wild);
      summaryConditions.push('(id LIKE ? OR member_email LIKE ? OR description LIKE ? OR order_id LIKE ?)');
      summaryParams.push(wild, wild, wild, wild);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const summaryWhereClause = summaryConditions.length > 0 ? `WHERE ${summaryConditions.join(' AND ')}` : '';

    const countSql = `SELECT COUNT(*) as total FROM wallet_transactions ${whereClause}`;
    const totalRow = await env.DB.prepare(countSql).bind(...params).first<any>();
    const total = Number(totalRow?.total || 0);
    const totalPages = Math.ceil(total / limit) || 1;
    const offset = (page - 1) * limit;

    const summarySql = `
      SELECT 
        SUM(CASE WHEN type = 'DEPOSIT' THEN amount WHEN type = 'DEPOSIT_REVERSAL' THEN -ABS(amount) ELSE 0 END) as totalDeposit,
        SUM(CASE WHEN type IN ('PURCHASE', 'ORDER_PAYMENT') THEN ABS(amount) ELSE 0 END) as totalPurchase,
        SUM(CASE WHEN type = 'REFUND' THEN ABS(amount) ELSE 0 END) as totalRefund
      FROM wallet_transactions
      ${summaryWhereClause}
    `;
    const summaryRow = await env.DB.prepare(summarySql).bind(...summaryParams).first<any>();

    const memberBalanceRow = memberId
      ? await env.DB
          .prepare('SELECT COALESCE(SUM(balance), 0) as totalMemberBalance, COUNT(*) as memberCount FROM members WHERE id = ? OR email = ?')
          .bind(memberId, memberId)
          .first<any>()
      : await env.DB
          .prepare('SELECT COALESCE(SUM(balance), 0) as totalMemberBalance, COUNT(*) as memberCount FROM members')
          .first<any>();

    // Reconciled SePay cash VND (only structurally linked wallet deposits matching the active filter scope;
    // distinguishes missing table in minimal mocks vs actual SQL/query failure — never silently zeroes an error)
    let sepayReceivedVnd: number | null = 0;
    let sepayReconciliationStatus: 'ok' | 'table_missing' | 'error' = 'ok';
    let sepayReconciliationError: string | null = null;
    try {
      const sepayTable = await env.DB
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sepay_transactions' LIMIT 1")
        .first<any>();
      if (sepayTable?.name) {
        const depositConditions = ["type IN ('DEPOSIT', 'DEPOSIT_REVERSAL')", ...summaryConditions];
        const depositWhereClause = `WHERE ${depositConditions.join(' AND ')}`;
        const [sepayRowsRes, depositWalletRowsRes] = await Promise.all([
          memberId
            ? env.DB
                .prepare(
                  'SELECT id, transaction_id, COALESCE(amount_in, 0) AS amount_in, status, created_at FROM sepay_transactions WHERE member_id = ? OR member_id IN (SELECT id FROM members WHERE email = ?)'
                )
                .bind(memberId, memberId)
                .all<any>()
            : env.DB
                .prepare('SELECT id, transaction_id, COALESCE(amount_in, 0) AS amount_in, status, created_at FROM sepay_transactions')
                .all<any>(),
          env.DB
            .prepare(
              `SELECT id, order_id, type, status, COALESCE(amount, 0) AS amount, created_at FROM wallet_transactions ${depositWhereClause}`
            )
            .bind(...summaryParams)
            .all<any>(),
        ]);
        const depositKpis = aggregateDepositKpis(
          sepayRowsRes?.results || [],
          depositWalletRowsRes?.results || []
        );
        sepayReceivedVnd = Math.max(0, Number(depositKpis.sepayReceivedVnd || 0));
      } else {
        sepayReconciliationStatus = 'table_missing';
        sepayReceivedVnd = 0;
      }
    } catch (sepayErr: any) {
      sepayReceivedVnd = null;
      sepayReconciliationStatus = 'error';
      sepayReconciliationError = String(sepayErr?.message || sepayErr || 'SePay reconciliation query failed').slice(0, 240);
    }

    const dataSql = `
      SELECT id, member_id, member_email, type, amount, balance_before, balance_after, description, status, order_id, created_at
      FROM wallet_transactions
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `;
    const rows = await env.DB.prepare(dataSql).bind(...params, limit, offset).all<any>();

    const transactions = (rows?.results || []).map((t: any) => ({
      id: t.id,
      memberId: t.member_id,
      memberEmail: t.member_email || '',
      type: t.type,
      amount: Number(t.amount || 0),
      balanceBefore: Number(t.balance_before || 0),
      balanceAfter: Number(t.balance_after || 0),
      description: t.description || '',
      status: t.status || 'COMPLETED',
      orderId: t.order_id || null,
      createdAt: t.created_at,
    }));

    return new Response(
      JSON.stringify({
        success: true,
        meta: {
          ledgerSource: 'd1.wallet_transactions',
          membersSource: 'd1.members',
          sepayReconciliationSource: 'd1.sepay_transactions',
          sepayReconciliationStatus,
          sepayReconciliationError,
          totalDepositFormula: 'DEPOSIT - ABS(DEPOSIT_REVERSAL) [COMPLETED]',
        },
        page,
        limit,
        total,
        totalPages,
        summary: {
          totalDeposit: Number(summaryRow?.totalDeposit || 0),
          totalPurchase: Number(summaryRow?.totalPurchase || 0),
          totalRefund: Number(summaryRow?.totalRefund || 0),
          totalMemberBalance: Number(memberBalanceRow?.totalMemberBalance || 0),
          memberCount: Number(memberBalanceRow?.memberCount || 0),
          sepayReceivedVnd,
          sepayReconciliationStatus,
          sepayReconciliationError,
        },
        transactions,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Server error while fetching wallet transaction history: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
