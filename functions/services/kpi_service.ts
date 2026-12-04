/**
 * Unified Server KPI & Timeline Service (B3.1 – B3.3)
 *
 * Single authoritative KPI contract shared across:
 * - GET /api/admin/dashboard/stats
 * - DashboardModule, MultiLineAnalyticsChart, OrdersModule
 *
 * Contract:
 * - Currency unit: VND (1 Core = 1 VND)
 * - Timezone for daily bucketing & 7d/30d windows: Asia/Ho_Chi_Minh (UTC+7, fixed +420m)
 * - Recognized Order Revenue: union of platform `orders` + `seller_orders` (excluding
 *   deleted_at IS NOT NULL, deduplicated by id, NEVER double-counting `seller_parent_orders`),
 *   counting ONLY recognized completed/delivered statuses (`COMPLETED`, `DELIVERED`, or
 *   digital `PAID` orders) and excluding `PENDING`, `CANCELLED`, `EXPIRED`, `REFUNDED`.
 * - Deposits: tracked strictly separately (`sepay_transactions` with status='SUCCESS' +
 *   `wallet_transactions` with type='DEPOSIT' and status='COMPLETED', deduplicated by ref).
 *   Deposits are NEVER summed into Order Revenue.
 */

export const KPI_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const KPI_CURRENCY = 'VND';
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
}): string {
  const raw = String(row.status || 'PENDING_PAYMENT').trim().toUpperCase();
  const isPhysical = String(row.product_type || '').trim().toLowerCase() === 'physical';
  if (raw === 'PENDING_PAYMENT' || raw === 'PENDING') return 'PENDING';
  if (raw === 'EXPIRED' || raw === 'CANCELLED' || raw === 'FAILED') return 'CANCELLED';
  if (raw === 'REFUNDED') return 'REFUNDED';
  if (raw === 'DELIVERED' || raw === 'COMPLETED') return raw;
  if (raw === 'PAID') {
    if (isPhysical) {
      return row.tracking_code ? 'SHIPPING' : 'PROCESSING';
    }
    return 'COMPLETED';
  }
  return raw;
}

export function isOrderRevenueRecognized(status: string): boolean {
  return RECOGNIZED_REVENUE_STATUSES.has(String(status || '').trim().toUpperCase());
}

export interface OrderKpiSummary {
  total: number;
  completed: number;
  pending: number;
  refunded: number;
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
  platformOrders: Array<{ id?: string; status?: string; total_amount?: number; amount?: number; created_at?: string; createdAt?: string }>,
  sellerOrders: Array<{
    id?: string;
    status?: string;
    product_type?: string;
    tracking_code?: string | null;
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
      status: String(o.status || 'PENDING').trim().toUpperCase(),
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
  totalCount: number;
  totalAmount: number;
  amountToday: number;
  dailyDepositsMap: Record<string, number>;
}

/**
 * Aggregate verified wallet deposits strictly separately from order revenue.
 * Deduplicates across sepay_transactions (SUCCESS) and wallet_transactions (DEPOSIT/COMPLETED)
 * using transaction/reference key so a SePay deposit recorded in both tables is counted once.
 */
export function aggregateDepositKpis(
  sepayRows: Array<{ id?: string | number; transaction_id?: string | number; amount_in?: number; status?: string; created_at?: string }>,
  walletDepositRows: Array<{ id?: string; order_id?: string | null; type?: string; status?: string; amount?: number; created_at?: string }>,
  nowMs: number = Date.now()
): DepositKpiSummary {
  const dedup = new Map<string, NormalizedKpiDeposit>();

  for (const s of sepayRows || []) {
    if (String(s?.status || '').toUpperCase() !== 'SUCCESS') continue;
    const amt = Math.max(0, Number(s?.amount_in ?? 0) || 0);
    if (amt <= 0) continue;
    const refKey = s?.transaction_id ? `sepay:${String(s.transaction_id)}` : `sepay_row:${String(s?.id ?? dedup.size)}`;
    dedup.set(refKey, {
      id: String(s?.id ?? refKey),
      referenceKey: refKey,
      amount: amt,
      createdAt: String(s?.created_at || ''),
    });
  }

  for (const w of walletDepositRows || []) {
    if (String(w?.type || '').toUpperCase() !== 'DEPOSIT') continue;
    if (String(w?.status || '').toUpperCase() !== 'COMPLETED') continue;
    const amt = Math.max(0, Number(w?.amount ?? 0) || 0);
    if (amt <= 0) continue;
    const sepayRef = w?.order_id ? `sepay:${String(w.order_id)}` : '';
    if (sepayRef && dedup.has(sepayRef)) continue;
    const refKey = `wallet:${String(w?.id || dedup.size)}`;
    if (!dedup.has(refKey)) {
      dedup.set(refKey, {
        id: String(w?.id || refKey),
        referenceKey: refKey,
        amount: amt,
        createdAt: String(w?.created_at || ''),
      });
    }
  }

  const todayKey = buildVnDateWindow(1, nowMs)[0];
  let totalCount = 0;
  let totalAmount = 0;
  let amountToday = 0;
  const dailyDepositsMap: Record<string, number> = {};

  for (const dep of dedup.values()) {
    totalCount += 1;
    totalAmount += dep.amount;
    const dKey = toVnDateKey(dep.createdAt);
    if (dKey) {
      dailyDepositsMap[dKey] = (dailyDepositsMap[dKey] || 0) + dep.amount;
      if (dKey === todayKey) amountToday += dep.amount;
    }
  }

  return { totalCount, totalAmount, amountToday, dailyDepositsMap };
}
