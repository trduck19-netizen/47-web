import type { OrdersSyncMeta } from '../types/adminTypes';

export interface FormattedOrdersSyncStatus {
  tone: 'ok' | 'info' | 'warning';
  label: string;
  diagnosticCode: string;
}

/**
 * Translates raw internal D1 sync machine states (`COMPLETE_EMPTY`, `COMPLETE_ALL`,
 * `WINDOW_TRUNCATED`, `PARTIAL_ERROR`, `TOTAL_ERROR`) into clean human-readable VI/EN
 * operational status copy for the Admin Orders screen. Raw state codes remain available
 * only in `diagnosticCode` (for tooltip/title inspection), never rendered raw in primary UI.
 */
export function formatOrdersSyncStatus(
  meta: OrdersSyncMeta,
  language: 'vi' | 'en' | string,
  opts?: {
    serverPageMode?: boolean;
    serverTotal?: number;
    serverPageError?: string | null;
  }
): FormattedOrdersSyncStatus {
  const isEn = language === 'en';
  const state = meta?.state || 'IDLE';
  const limit = Number(meta?.windowLimitPerSource || 500);

  if (opts?.serverPageError || state === 'PARTIAL_ERROR' || state === 'TOTAL_ERROR') {
    const detail = opts?.serverPageError || (Array.isArray(meta?.errors) && meta.errors.length > 0 ? meta.errors.join('; ') : '');
    return {
      tone: 'warning',
      label: isEn
        ? `Order sync interrupted${detail ? ` (${detail})` : ''} — showing last verified snapshot`
        : `Đồng bộ đơn hàng bị gián đoạn${detail ? ` (${detail})` : ''} — đang giữ bản chụp gần nhất`,
      diagnosticCode: state,
    };
  }

  if (opts?.serverPageMode) {
    const total = Number(opts.serverTotal || 0);
    return {
      tone: 'ok',
      label: isEn
        ? `Full archive query (${total.toLocaleString('en-US')} orders)`
        : `Tra cứu toàn bộ kho (${total.toLocaleString('vi-VN')} đơn)`,
      diagnosticCode: 'SERVER_PAGINATED',
    };
  }

  if (state === 'WINDOW_TRUNCATED') {
    return {
      tone: 'info',
      label: isEn
        ? `Showing latest ${limit} orders per source — open Advanced Filters for full archive`
        : `Đang xem ${limit} đơn mới nhất/nguồn — mở Bộ lọc nâng cao để tra cứu toàn bộ`,
      diagnosticCode: state,
    };
  }

  if (state === 'COMPLETE_EMPTY') {
    return {
      tone: 'ok',
      label: isEn ? 'Synced · No orders yet' : 'Đã đồng bộ · Chưa có đơn hàng',
      diagnosticCode: state,
    };
  }

  if (state === 'COMPLETE_ALL') {
    const totalCount = Number(meta?.platformCount || 0) + Number(meta?.sellerCount || 0);
    return {
      tone: 'ok',
      label: isEn
        ? `Synced · ${totalCount.toLocaleString('en-US')} orders`
        : `Đã đồng bộ · ${totalCount.toLocaleString('vi-VN')} đơn hàng`,
      diagnosticCode: state,
    };
  }

  return {
    tone: 'ok',
    label: isEn ? 'Orders ready' : 'Dữ liệu đơn hàng sẵn sàng',
    diagnosticCode: state,
  };
}
