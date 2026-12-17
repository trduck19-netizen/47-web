import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { resolveUnifiedCatalogStats } from '../../../services/catalog_stats_service';
import {
  KPI_CURRENCY,
  KPI_DEPOSIT_UNIT,
  KPI_SEPAY_UNIT,
  KPI_TIMEZONE,
  aggregateOrderKpis,
  aggregateDepositKpis,
  buildVnDateWindow,
  toVnDateKey,
} from '../../../services/kpi_service';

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
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key, X-Requested-With',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/dashboard/stats
 * Unified server-side KPI contract (B3.1–B3.3):
 * - Unified order revenue from `orders` + `seller_orders` (deduplicated, excluding parent-order double counting,
 *   counting COMPLETED/DELIVERED statuses, Asia/Ho_Chi_Minh UTC+7 timezone, currency VND).
 * - Separate `deposits` (SePay wallet top-ups / wallet DEPOSIT) from order revenue.
 * - Never swallow required query errors as zero.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'DASHBOARD_STATS_FULL');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized: DASHBOARD_STATS_FULL or ADMIN_FULL permission required.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const requestedDays = Math.max(7, Math.min(30, parseInt(url.searchParams.get('days') || '30', 10) || 30));
    const nowMs = Date.now();

    const tablesRes = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
    const tableSet = new Set((tablesRes?.results || []).map((r) => String(r.name || '')));

    // 1. Members & Wallets
    const memberRowsRes = await env.DB.prepare(
      'SELECT id, role, status, COALESCE(balance, 0) AS balance, created_at FROM members'
    ).all<any>();
    const memberRows = memberRowsRes?.results || [];
    const todayKey = buildVnDateWindow(1, nowMs)[0];

    let totalAdmins = 0;
    let bannedMembers = 0;
    let totalWalletBalance = 0;
    let newMembersToday = 0;
    const dailyMembersMap: Record<string, number> = {};
    for (const m of memberRows) {
      const roleUp = String(m.role || '').toUpperCase();
      if (roleUp === 'ADMIN' || roleUp === 'SUPER_ADMIN') totalAdmins++;
      if (String(m.status || '').toUpperCase() === 'BANNED') bannedMembers++;
      totalWalletBalance += Number(m.balance || 0);
      const dk = toVnDateKey(m.created_at);
      if (dk) {
        dailyMembersMap[dk] = (dailyMembersMap[dk] || 0) + 1;
        if (dk === todayKey) newMembersToday++;
      }
    }

    // 2. Unified orders (orders + seller_orders, WITHOUT double-counting seller_parent_orders)
    const platformOrdersRes = tableSet.has('orders')
      ? await env.DB.prepare(
          'SELECT id, status, payment_status, shipping_status, product_type, shipping_address, tracking_code, COALESCE(total_amount, 0) AS total_amount, created_at FROM orders'
        )
          .all<any>()
          .catch(() =>
            env.DB.prepare('SELECT id, status, COALESCE(total_amount, 0) AS total_amount, created_at FROM orders').all<any>()
          )
      : { results: [] as any[] };
    const sellerOrdersRes = tableSet.has('seller_orders')
      ? await env.DB.prepare(
          `SELECT so.id, so.status, so.product_type, so.tracking_code, so.pending_manual_code, so.delivered_code,
                  sp.fulfillment_mode, sp.delivery_type, COALESCE(so.price_core, 0) AS price_core, so.created_at
           FROM seller_orders so
           LEFT JOIN seller_products sp ON sp.id = so.product_id
           WHERE so.deleted_at IS NULL`
        )
          .all<any>()
          .catch(() =>
            env.DB.prepare(
              'SELECT id, status, product_type, tracking_code, COALESCE(price_core, 0) AS price_core, created_at FROM seller_orders WHERE deleted_at IS NULL'
            ).all<any>()
          )
      : { results: [] as any[] };

    const orderKpis = aggregateOrderKpis(
      platformOrdersRes?.results || [],
      sellerOrdersRes?.results || [],
      nowMs
    );

    // 3. Wallet deposits separated from order revenue (P1.2: distinguish credited Core from wallet_transactions vs reconciled VND from sepay_transactions)
    const sepayRes = tableSet.has('sepay_transactions')
      ? await env.DB.prepare(
          'SELECT id, transaction_id, COALESCE(amount_in, 0) AS amount_in, status, created_at FROM sepay_transactions'
        ).all<any>()
      : { results: [] as any[] };
    const walletDepositRes = tableSet.has('wallet_transactions')
      ? await env.DB.prepare(
          "SELECT id, order_id, type, status, COALESCE(amount, 0) AS amount, created_at FROM wallet_transactions WHERE type IN ('DEPOSIT', 'DEPOSIT_REVERSAL') AND status = 'COMPLETED'"
        ).all<any>()
      : { results: [] as any[] };

    const depositKpis = aggregateDepositKpis(
      sepayRes?.results || [],
      walletDepositRes?.results || [],
      nowMs
    );

    // 4. Games, Giftcodes, Code Inventory, Missions & Utilities
    const [sqlGamesRes, sqlCodesRes, invRes, missionRes, utilRes] = await Promise.all([
      tableSet.has('games')
        ? env.DB.prepare('SELECT id, status FROM games').all<any>()
        : Promise.resolve({ results: [] as any[] }),
      tableSet.has('codes')
        ? env.DB.prepare('SELECT status FROM codes').all<any>()
        : Promise.resolve({ results: [] as any[] }),
      tableSet.has('inventory_codes')
        ? env.DB.prepare(`
            SELECT
              COUNT(*) as total_codes,
              SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as available_codes,
              SUM(CASE WHEN status = 'SOLD' THEN 1 ELSE 0 END) as sold_codes
            FROM inventory_codes
          `).first<any>()
        : Promise.resolve(null),
      tableSet.has('mission_submissions')
        ? env.DB.prepare(`
            SELECT
              COUNT(*) as total_submissions,
              SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending_submissions,
              SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) as approved_submissions
            FROM mission_submissions
          `).first<any>()
        : Promise.resolve(null),
      tableSet.has('utilities')
        ? env.DB.prepare('SELECT COUNT(*) as total FROM utilities').first<any>()
        : Promise.resolve(null),
    ]);

    const catalogStats = await resolveUnifiedCatalogStats(env.DB, {
      timeoutMs: 2500,
      waitUntil: typeof context.waitUntil === 'function' ? (p) => context.waitUntil(p) : undefined,
      tableSet,
      sqlGamesRows: sqlGamesRes?.results || [],
      sqlCodesRows: sqlCodesRes?.results || [],
    });

    // 5. UTC+7 time series (separating revenue VND, deposits Core & reconciled SePay VND)
    const dateWindow = buildVnDateWindow(requestedDays, nowMs);
    const timeline = dateWindow.map((dateKey) => ({
      dateKey,
      revenue: orderKpis.dailyRevenueMap[dateKey] || 0,
      orders: orderKpis.dailyCompletedOrdersMap[dateKey] || 0,
      deposits: depositKpis.dailyCreditedCoreMap[dateKey] || 0,
      sepayReceivedVnd: depositKpis.dailySepayVndMap[dateKey] || 0,
      newMembers: dailyMembersMap[dateKey] || 0,
    }));

    return new Response(
      JSON.stringify({
        success: true,
        timestamp: new Date(nowMs).toISOString(),
        meta: {
          currency: KPI_CURRENCY,
          depositsUnit: KPI_DEPOSIT_UNIT,
          sepayReconciliationUnit: KPI_SEPAY_UNIT,
          depositsSource: 'wallet_transactions(DEPOSIT+DEPOSIT_REVERSAL/COMPLETED)',
          timezone: KPI_TIMEZONE,
          revenueStatuses: ['COMPLETED', 'DELIVERED'],
          revenueSources: ['orders', 'seller_orders'],
          depositsExcludedFromRevenue: true,
          catalogGamesSource: catalogStats.catalogGamesSource,
          catalogCodesSource: catalogStats.catalogCodesSource,
          catalogStale: catalogStats.stale,
          catalogDegraded: catalogStats.degraded,
          sqlGamesCount: catalogStats.sqlGamesCount,
          days: requestedDays,
        },
        stats: {
          members: {
            total: memberRows.length,
            admins: totalAdmins,
            banned: bannedMembers,
            newToday: newMembersToday,
            totalWalletBalance,
          },
          orders: {
            total: orderKpis.total,
            completed: orderKpis.completed,
            pending: orderKpis.pending,
            refunded: orderKpis.refunded,
            failed: orderKpis.failed,
            unknown: orderKpis.unknown,
            totalRevenue: orderKpis.totalRevenue,
            revenueToday: orderKpis.revenueToday,
            revenueLast7Days: orderKpis.revenueLast7Days,
            revenuePrevious7Days: orderKpis.revenuePrevious7Days,
            revenueChangePercent: orderKpis.revenueChangePercent,
            revenueLast30Days: orderKpis.revenueLast30Days,
          },
          deposits: {
            unit: depositKpis.unit,
            totalCount: depositKpis.totalDepositCount,
            totalCreditedCore: depositKpis.totalCreditedCore,
            creditedCoreToday: depositKpis.creditedCoreToday,
            totalAmount: depositKpis.totalCreditedCore,
            amountToday: depositKpis.creditedCoreToday,
            sepayReconciliation: {
              unit: depositKpis.sepayUnit,
              matchedCount: depositKpis.sepayMatchedDepositCount,
              receivedVnd: depositKpis.sepayReceivedVnd,
              receivedTodayVnd: depositKpis.sepayReceivedTodayVnd,
              unmatchedCount: depositKpis.sepayUnmatchedCount,
            },
          },
          catalog: {
            totalGames: catalogStats.totalGames,
            activeGames: catalogStats.activeGames,
            sqlGamesCount: catalogStats.sqlGamesCount,
            gamesSource: catalogStats.gamesSourceTag,
            totalCodes: catalogStats.totalCodes,
            activeCodes: catalogStats.activeFreeCodes,
            availableFreeCodes: catalogStats.activeFreeCodes,
            expiredCodes: catalogStats.expiredCodes,
            codesSource: catalogStats.codesSourceTag,
            stale: catalogStats.stale,
            degraded: catalogStats.degraded,
            totalUtilities: Number(utilRes?.total || 0),
          },
          inventory: {
            totalPaidCodes: Number(invRes?.total_codes || 0),
            availablePaidCodes: Number(invRes?.available_codes || 0),
            soldPaidCodes: Number(invRes?.sold_codes || 0),
          },
          missions: {
            totalSubmissions: Number(missionRes?.total_submissions || 0),
            pendingSubmissions: Number(missionRes?.pending_submissions || 0),
            approvedSubmissions: Number(missionRes?.approved_submissions || 0),
          },
        },
        timeline,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    console.error('[Dashboard Stats API Error]', error);
    return new Response(
      JSON.stringify({
        success: false,
        code: 'KPI_QUERY_FAILED',
        error: error?.message || 'Server error while aggregating KPI metrics.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
