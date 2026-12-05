import { ensureSchemaUpgrades, getSettingD1 } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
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
 * Hợp đồng KPI thống nhất trên server (B3.1–B3.3):
 * - Doanh thu đơn hàng hợp nhất từ `orders` + `seller_orders` (loại trùng, không cộng kép đơn cha,
 *   tính trạng thái COMPLETED/DELIVERED, múi giờ Asia/Ho_Chi_Minh UTC+7, đơn vị VND).
 * - Tách riêng `deposits` (nạp ví SePay / wallet DEPOSIT), không trộn vào doanh thu đơn hàng.
 * - Không nuốt lỗi truy vấn bắt buộc thành số 0.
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
        JSON.stringify({ success: false, error: auth.error || 'Unauthorized: Yêu cầu quyền DASHBOARD_STATS_FULL hoặc ADMIN_FULL.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const url = new URL(request.url);
    const requestedDays = Math.max(7, Math.min(30, parseInt(url.searchParams.get('days') || '30', 10) || 30));
    const nowMs = Date.now();

    const tablesRes = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all<{ name: string }>();
    const tableSet = new Set((tablesRes?.results || []).map((r) => String(r.name || '')));

    // 1. Thành viên & Ví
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

    // 2. Đơn hàng hợp nhất (orders + seller_orders, KHÔNG cộng kép seller_parent_orders)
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

    // 3. Tiền nạp ví tách riêng khỏi doanh thu đơn hàng (P1.2: tách rõ Core đã cộng từ wallet_transactions vs VND đối soát từ sepay_transactions)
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

    // 4. Game, Giftcode, Kho mã bán, Nhiệm vụ & Tiện ích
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

    const settingsGames = tableSet.has('system_settings')
      ? await getSettingD1<any[]>(env.DB, 'wcg_admin_games_v5', null, false).catch(() => null)
      : null;
    const settingsCodes = tableSet.has('system_settings')
      ? await getSettingD1<any[]>(env.DB, 'wcg_admin_free_codes_v5', null, false).catch(() => null)
      : null;

    const effectiveGames = Array.isArray(settingsGames) && settingsGames.length > 0
      ? settingsGames
      : (sqlGamesRes?.results || []);
    const activeGames = effectiveGames.filter((g: any) => {
      const st = String(g?.status || 'ACTIVE').trim().toUpperCase();
      return st === 'ACTIVE' || st === 'HOT' || st === 'PUBLISHED';
    }).length;

    const effectiveCodes = Array.isArray(settingsCodes) && settingsCodes.length > 0
      ? settingsCodes
      : (sqlCodesRes?.results || []);
    let totalCodesCount = effectiveCodes.length;
    let activeCodes = effectiveCodes.filter(
      (c: any) => String(c?.status || '').trim().toUpperCase() === 'ACTIVE'
    ).length;
    let expiredCodes = effectiveCodes.filter(
      (c: any) => String(c?.status || '').trim().toUpperCase() === 'EXPIRED'
    ).length;
    let catalogCodesSource =
      Array.isArray(settingsCodes) && settingsCodes.length > 0
        ? 'system_settings.wcg_admin_free_codes_v5'
        : 'd1.codes';
    let codesSourceTag: string =
      Array.isArray(settingsCodes) && settingsCodes.length > 0 ? 'SETTINGS_CATALOG' : 'SQL_CODES';

    if (totalCodesCount === 0 && Array.isArray(settingsGames) && settingsGames.length > 0) {
      let sumTotal = 0;
      let sumActive = 0;
      for (const g of settingsGames) {
        const activeCnt = Math.max(0, Number(g?.active_codes_count ?? g?.codes_count ?? g?.free_codes_count ?? 0) || 0);
        const totalCnt = Math.max(activeCnt, Number(g?.total_codes_count ?? g?.codes_count ?? 0) || 0);
        sumActive += activeCnt;
        sumTotal += totalCnt;
      }
      if (sumTotal > 0) {
        totalCodesCount = sumTotal;
        activeCodes = sumActive;
        expiredCodes = Math.max(0, sumTotal - sumActive);
        catalogCodesSource = 'system_settings.wcg_admin_games_v5.aggregated_counts';
        codesSourceTag = 'SETTINGS_GAMES_AGGREGATED';
      }
    }

    // 5. Chuỗi thời gian chuẩn UTC+7 (tách riêng revenue VND, deposits Core & đối soát SePay VND)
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
          // Koda §1(b) architectural decision: system_settings.wcg_admin_games_v5 (593 games) &
          // wcg_admin_free_codes_v5 (3,150 free codes) are the active live storefront catalog;
          // SQL `games` only retains 7 legacy crawler records until a full catalog migration is scheduled.
          catalogGamesSource: Array.isArray(settingsGames) && settingsGames.length > 0 ? 'system_settings.wcg_admin_games_v5' : 'd1.games',
          catalogCodesSource,
          sqlGamesCount: (sqlGamesRes?.results || []).length,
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
            totalGames: effectiveGames.length,
            activeGames,
            sqlGamesCount: (sqlGamesRes?.results || []).length,
            gamesSource: Array.isArray(settingsGames) && settingsGames.length > 0 ? 'SETTINGS_CATALOG' : 'SQL_GAMES',
            totalCodes: totalCodesCount,
            activeCodes,
            availableFreeCodes: activeCodes,
            expiredCodes,
            codesSource: codesSourceTag,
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
        error: error?.message || 'Lỗi máy chủ khi tổng hợp số liệu KPI.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
