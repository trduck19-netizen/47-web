/**
 * Unified Server KPI & Timeline Service (B3.1 – B3.3)
 *
 * Single authoritative KPI contract shared across:
 * - GET /api/admin/dashboard/stats
 * - DashboardModule, MultiLineAnalyticsChart, OrdersModule
 *
 * Contract:
 * - Order Revenue currency unit: VND (1 Core = 1 VND nominal catalog pricing)
 * - Timezone for daily bucketing & 7d/30d windows: Asia/Ho_Chi_Minh (UTC+7, fixed +420m)
 * - Recognized Order Revenue: union of platform `orders` + `seller_orders` (excluding
 *   deleted_at IS NOT NULL, deduplicated by id, NEVER double-counting `seller_parent_orders`),
 *   counting ONLY recognized completed/delivered statuses (`COMPLETED`, `DELIVERED`, or
 *   digital `PAID` orders) and excluding `PENDING`, `CANCELLED`, `EXPIRED`, `REFUNDED`.
 * - Deposits (P1.2 Canonical Split):
 *   - Canonical credited wallet deposits (`totalCreditedCore`, unit `CORE`) come strictly
 *     from `wallet_transactions` (`type='DEPOSIT'`, `status='COMPLETED'`, `amount > 0`,
 *     minus any completed `DEPOSIT_REVERSAL` / negative deposit adjustment), deduplicated by `id`.
 *   - Separate SePay cash reconciliation (`sepayReceivedVnd`, unit `VND`) comes ONLY from
 *     `sepay_transactions` (`status='SUCCESS'`, `amount_in > 0`) structurally linked to a
 *     completed deposit row (`TX-DEP-<txId>`, `TX-MANUAL-<txId>`, or `order_id == <txId>`),
 *     ensuring seller-order SePay payments are NEVER mixed into deposits and VND is NEVER
 *     summed directly into Core when `autoCreditRatio !== 1`.
 *   - Deposits are NEVER summed into Order Revenue.
 */
import {
  normalizePlatformOrderStates,
  normalizeSellerOrderStates,
  RECOGNIZED_ORDER_REVENUE_STATUSES,
} from './order_status_service';

export const KPI_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const KPI_CURRENCY = 'VND';
export const KPI_DEPOSIT_UNIT = 'CORE';
export const KPI_SEPAY_UNIT = 'VND';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export const RECOGNIZED_REVENUE_STATUSES = new Set(['COMPLETED', 'DELIVERED']);

export interface NormalizedKpiOrder {
  id: string;
  source: 'PLATFORM' | 'MARKETPLACE';
  status: string;
  amount: number;
  createdAt: string;
}

export interface NormalizedKpiDeposit {
  id: string;
  referenceKey: string;
  amount: number;
  createdAt: string;
}

/**
 * Parse ISO or SQLite UTC datetime ('YYYY-MM-DD HH:MM:SS') into epoch ms.
 */
export function parseUtcTimestampMs(raw: string | number | Date | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isFinite(t) ? t : null;
  }
  const s = String(raw).trim();
  if (!s) return null;
  // SQLite datetime('now') produces 'YYYY-MM-DD HH:MM:SS' in UTC without trailing Z
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    const ms = Date.parse(s.replace(' ', 'T') + 'Z');
    return Number.isFinite(ms) ? ms : null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const ms = Date.parse(s + 'T00:00:00+07:00');
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Convert any timestamp into an Asia/Ho_Chi_Minh (UTC+7) YYYY-MM-DD date key.
 */
export function toVnDateKey(raw: string | number | Date | null | undefined): string | null {
  const ms = parseUtcTimestampMs(raw);
  if (ms === null) return null;
  const vnDate = new Date(ms + VN_OFFSET_MS);
  const yyyy = vnDate.getUTCFullYear();
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Build an ordered array of `days` consecutive VN date keys ending at `nowMs`.
 */
export function buildVnDateWindow(days: number, nowMs: number = Date.now()): string[] {
  const safeDays = Math.max(1, Math.min(90, Math.floor(days)));
  const todayVnMs = nowMs + VN_OFFSET_MS;
  const baseUtcMidnight = Date.UTC(
    new Date(todayVnMs).getUTCFullYear(),
    new Date(todayVnMs).getUTCMonth(),
    new Date(todayVnMs).getUTCDate()
  );
  const keys: string[] = [];
  for (let i = safeDays - 1; i >= 0; i--) {
    const d = new Date(baseUtcMidnight - i * 86_400_000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    keys.push(`${yyyy}-${mm}-${dd}`);
  }
  return keys;
}

export function normalizeSellerOrderStatusForKpi(row: {
  status?: string;
  product_type?: string;
  tracking_code?: string | null;
  pending_manual_code?: number | boolean | null;
  fulfillment_mode?: string | null;
  delivery_type?: string | null;
  delivered_code?: string | null;
}): string {
  return normalizeSellerOrderStates(row).status;
}

export function normalizePlatformOrderStatusForKpi(row: {
  status?: string;
  payment_status?: string | null;
  shipping_status?: string | null;
  product_type?: string | null;
  order_type?: string | null;
  shipping_address?: string | null;
  tracking_code?: string | null;
}): string {
  return normalizePlatformOrderStates(row).status;
}

export function isOrderRevenueRecognized(status: string): boolean {
  const up = String(status || '').trim().toUpperCase();
  return RECOGNIZED_ORDER_REVENUE_STATUSES.has(up) && RECOGNIZED_REVENUE_STATUSES.has(up);
}

export interface OrderKpiSummary {
  total: number;
  completed: number;
  pending: number;
  refunded: number;
  failed: number;
  unknown: number;
  totalRevenue: number;
  revenueToday: number;
  revenueLast7Days: number;
  revenuePrevious7Days: number;
  revenueChangePercent: number | null;
  revenueLast30Days: number;
  dailyRevenueMap: Record<string, number>;
  dailyCompletedOrdersMap: Record<string, number>;
}

export function aggregateOrderKpis(
  platformOrders: Array<{
    id?: string;
    status?: string;
    payment_status?: string | null;
    shipping_status?: string | null;
    product_type?: string | null;
    order_type?: string | null;
    shipping_address?: string | null;
    tracking_code?: string | null;
    total_amount?: number;
    amount?: number;
    created_at?: string;
    createdAt?: string;
  }>,
  sellerOrders: Array<{
    id?: string;
    status?: string;
    product_type?: string;
    tracking_code?: string | null;
    pending_manual_code?: number | boolean | null;
    fulfillment_mode?: string | null;
    delivery_type?: string | null;
    delivered_code?: string | null;
    price_core?: number;
    amount?: number;
    created_at?: string;
    createdAt?: string;
  }>,
  nowMs: number = Date.now()
): OrderKpiSummary {
  // Deduplicate strictly by order id; never add seller_parent_orders rows.
  const dedup = new Map<string, NormalizedKpiOrder>();

  for (const o of platformOrders || []) {
    if (!o?.id) continue;
    const id = String(o.id);
    dedup.set(id, {
      id,
      source: 'PLATFORM',
      status: normalizePlatformOrderStatusForKpi(o),
      amount: Math.max(0, Number(o.total_amount ?? o.amount ?? 0) || 0),
      createdAt: String(o.created_at || o.createdAt || ''),
    });
  }

  for (const so of sellerOrders || []) {
    if (!so?.id) continue;
    const id = String(so.id);
    if (dedup.has(id)) continue;
    dedup.set(id, {
      id,
      source: 'MARKETPLACE',
      status: normalizeSellerOrderStatusForKpi(so),
      amount: Math.max(0, Number(so.price_core ?? so.amount ?? 0) || 0),
      createdAt: String(so.created_at || so.createdAt || ''),
    });
  }

  const todayKey = buildVnDateWindow(1, nowMs)[0];
  const last7Keys = new Set(buildVnDateWindow(7, nowMs));
  const last14Keys = buildVnDateWindow(14, nowMs);
  const prev7Keys = new Set(last14Keys.slice(0, 7));
  const last30Keys = new Set(buildVnDateWindow(30, nowMs));

  let total = 0;
  let completed = 0;
  let pending = 0;
  let refunded = 0;
  let failed = 0;
  let unknown = 0;
  let totalRevenue = 0;
  let revenueToday = 0;
  let revenueLast7Days = 0;
  let revenuePrevious7Days = 0;
  let revenueLast30Days = 0;
  const dailyRevenueMap: Record<string, number> = {};
  const dailyCompletedOrdersMap: Record<string, number> = {};

  for (const order of dedup.values()) {
    total += 1;
    if (order.status === 'PENDING' || order.status === 'PROCESSING' || order.status === 'SHIPPING') {
      pending += 1;
    } else if (order.status === 'REFUNDED') {
      refunded += 1;
    } else if (order.status === 'FAILED') {
      failed += 1;
    } else if (order.status === 'UNKNOWN') {
      unknown += 1;
    }

    if (isOrderRevenueRecognized(order.status)) {
      completed += 1;
      totalRevenue += order.amount;
      const dKey = toVnDateKey(order.createdAt);
      if (dKey) {
        dailyRevenueMap[dKey] = (dailyRevenueMap[dKey] || 0) + order.amount;
        dailyCompletedOrdersMap[dKey] = (dailyCompletedOrdersMap[dKey] || 0) + 1;
        if (dKey === todayKey) revenueToday += order.amount;
        if (last7Keys.has(dKey)) revenueLast7Days += order.amount;
        if (prev7Keys.has(dKey)) revenuePrevious7Days += order.amount;
        if (last30Keys.has(dKey)) revenueLast30Days += order.amount;
      }
    }
  }

  const revenueChangePercent =
    revenuePrevious7Days > 0
      ? Math.round(((revenueLast7Days - revenuePrevious7Days) / revenuePrevious7Days) * 1000) / 10
      : revenueLast7Days === 0
        ? 0
        : null;

  return {
    total,
    completed,
    pending,
    refunded,
    failed,
    unknown,
    totalRevenue,
    revenueToday,
    revenueLast7Days,
    revenuePrevious7Days,
    revenueChangePercent,
    revenueLast30Days,
    dailyRevenueMap,
    dailyCompletedOrdersMap,
  };
}

export interface DepositKpiSummary {
  // Canonical wallet ledger credited deposits (unit: CORE)
  unit: 'CORE';
  totalDepositCount: number;
  totalCreditedCore: number;
  creditedCoreToday: number;
  dailyCreditedCoreMap: Record<string, number>;
  // Separate bank-cash reconciliation from structurally linked SePay deposits (unit: VND)
  sepayUnit: 'VND';
  sepayMatchedDepositCount: number;
  sepayReceivedVnd: number;
  sepayReceivedTodayVnd: number;
  sepayUnmatchedCount: number;
  dailySepayVndMap: Record<string, number>;
  // Backward-compatible aliases (strictly bound to canonical credited Core, never VND+Core sum)
  totalCount: number;
  totalAmount: number;
  amountToday: number;
  dailyDepositsMap: Record<string, number>;
}

function extractLinkedSepayRefFromWalletRow(w: { id?: string; order_id?: string | null }): string[] {
  const refs: string[] = [];
  const rawId = String(w?.id || '').trim();
  if (rawId.startsWith('TX-DEP-')) {
    const ref = rawId.slice('TX-DEP-'.length).trim();
    if (ref) refs.push(ref);
  } else if (rawId.startsWith('TX-MANUAL-')) {
    const ref = rawId.slice('TX-MANUAL-'.length).trim();
    if (ref) refs.push(ref);
  }
  const rawOrderId = w?.order_id !== null && w?.order_id !== undefined ? String(w.order_id).trim() : '';
  if (rawOrderId) {
    refs.push(rawOrderId);
    if (rawOrderId.startsWith('TX-DEP-')) refs.push(rawOrderId.slice('TX-DEP-'.length).trim());
    if (rawOrderId.startsWith('TX-MANUAL-')) refs.push(rawOrderId.slice('TX-MANUAL-'.length).trim());
  }
  return refs.filter(Boolean);
}

/**
 * Aggregate wallet deposits using a single canonical ledger + separate SePay VND reconciliation:
 * - `totalCreditedCore` (CORE): strictly from `wallet_transactions` (`DEPOSIT` + `COMPLETED`,
 *   deduplicated by `id`, net of any completed `DEPOSIT_REVERSAL` / negative deposit rows).
 * - `sepayReceivedVnd` (VND): strictly from `sepay_transactions` (`SUCCESS`, `amount_in > 0`,
 *   deduplicated by `transaction_id`) that structurally link to an active completed deposit row
 *   (`TX-DEP-<txId>`, `TX-MANUAL-<txId>`, or `order_id === <txId>`). Unlinked SePay rows (such as
 *   direct seller-order SePay payments in `sepay.ts`) are never counted as wallet deposits.
 */
export function aggregateDepositKpis(
  sepayRows: Array<{ id?: string | number; transaction_id?: string | number; amount_in?: number; status?: string; created_at?: string }>,
  walletDepositRows: Array<{ id?: string; order_id?: string | null; type?: string; status?: string; amount?: number; created_at?: string }>,
  nowMs: number = Date.now()
): DepositKpiSummary {
  const walletDepositsDedup = new Map<string, NormalizedKpiDeposit>();
  const walletReversalsDedup = new Map<string, { id: string; amount: number; createdAt: string; refs: string[] }>();
  const linkedSepayRefs = new Set<string>();
  const reversedSepayRefs = new Set<string>();

  for (let i = 0; i < (walletDepositRows || []).length; i++) {
    const w = walletDepositRows[i];
    if (!w) continue;
    const txType = String(w.type || '').trim().toUpperCase();
    const txStatus = String(w.status || '').trim().toUpperCase();
    if (txStatus !== 'COMPLETED') continue;

    const rawAmt = Number(w.amount ?? 0) || 0;
    const rowId = String(w.id || `wallet_row_${i}`).trim();

    if (txType === 'DEPOSIT' && rawAmt > 0) {
      if (!walletDepositsDedup.has(rowId)) {
        walletDepositsDedup.set(rowId, {
          id: rowId,
          referenceKey: `wallet:${rowId}`,
          amount: rawAmt,
          createdAt: String(w.created_at || ''),
        });
        for (const ref of extractLinkedSepayRefFromWalletRow(w)) {
          linkedSepayRefs.add(ref);
        }
      }
    } else if (txType === 'DEPOSIT_REVERSAL' || (txType === 'DEPOSIT' && rawAmt < 0)) {
      const absAmt = Math.abs(rawAmt);
      if (absAmt > 0 && !walletReversalsDedup.has(rowId)) {
        const refs = extractLinkedSepayRefFromWalletRow(w);
        walletReversalsDedup.set(rowId, {
          id: rowId,
          amount: absAmt,
          createdAt: String(w.created_at || ''),
          refs,
        });
        for (const ref of refs) {
          reversedSepayRefs.add(ref);
        }
      }
    }
  }

  for (const revRef of reversedSepayRefs) {
    linkedSepayRefs.delete(revRef);
  }

  const todayKey = buildVnDateWindow(1, nowMs)[0];
  let totalDepositCount = 0;
  let totalCreditedCore = 0;
  let creditedCoreToday = 0;
  const dailyCreditedCoreMap: Record<string, number> = {};

  for (const dep of walletDepositsDedup.values()) {
    totalDepositCount += 1;
    totalCreditedCore += dep.amount;
    const dKey = toVnDateKey(dep.createdAt);
    if (dKey) {
      dailyCreditedCoreMap[dKey] = (dailyCreditedCoreMap[dKey] || 0) + dep.amount;
      if (dKey === todayKey) creditedCoreToday += dep.amount;
    }
  }

  for (const rev of walletReversalsDedup.values()) {
    totalCreditedCore = Math.max(0, totalCreditedCore - rev.amount);
    const dKey = toVnDateKey(rev.createdAt);
    if (dKey) {
      dailyCreditedCoreMap[dKey] = Math.max(0, (dailyCreditedCoreMap[dKey] || 0) - rev.amount);
      if (dKey === todayKey) creditedCoreToday = Math.max(0, creditedCoreToday - rev.amount);
    }
  }

  // Separate SePay VND cash reconciliation (structurally linked deposit rows only)
  const sepayDedup = new Map<string, { txId: string; amountIn: number; createdAt: string }>();
  for (let i = 0; i < (sepayRows || []).length; i++) {
    const s = sepayRows[i];
    if (!s) continue;
    if (String(s.status || '').trim().toUpperCase() !== 'SUCCESS') continue;
    const amtIn = Math.max(0, Number(s.amount_in ?? 0) || 0);
    if (amtIn <= 0) continue;
    const txId =
      s.transaction_id !== undefined && s.transaction_id !== null && String(s.transaction_id).trim() !== ''
        ? String(s.transaction_id).trim()
        : `sepay_row_${String(s.id ?? i)}`;
    if (!sepayDedup.has(txId)) {
      sepayDedup.set(txId, {
        txId,
        amountIn: amtIn,
        createdAt: String(s.created_at || ''),
      });
    }
  }

  let sepayMatchedDepositCount = 0;
  let sepayReceivedVnd = 0;
  let sepayReceivedTodayVnd = 0;
  let sepayUnmatchedCount = 0;
  const dailySepayVndMap: Record<string, number> = {};

  for (const sp of sepayDedup.values()) {
    if (!linkedSepayRefs.has(sp.txId)) {
      sepayUnmatchedCount += 1;
      continue;
    }
    sepayMatchedDepositCount += 1;
    sepayReceivedVnd += sp.amountIn;
    const dKey = toVnDateKey(sp.createdAt);
    if (dKey) {
      dailySepayVndMap[dKey] = (dailySepayVndMap[dKey] || 0) + sp.amountIn;
      if (dKey === todayKey) sepayReceivedTodayVnd += sp.amountIn;
    }
  }

  return {
    unit: KPI_DEPOSIT_UNIT,
    totalDepositCount,
    totalCreditedCore,
    creditedCoreToday,
    dailyCreditedCoreMap,
    sepayUnit: KPI_SEPAY_UNIT,
    sepayMatchedDepositCount,
    sepayReceivedVnd,
    sepayReceivedTodayVnd,
    sepayUnmatchedCount,
    dailySepayVndMap,
    totalCount: totalDepositCount,
    totalAmount: totalCreditedCore,
    amountToday: creditedCoreToday,
    dailyDepositsMap: dailyCreditedCoreMap,
  };
}
