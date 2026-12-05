import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  CheckCircle2,
  RefreshCw,
  Eye,
  Copy,
  Check,
  DollarSign,
  Truck,
  Package,
  MapPin,
  Phone,
  User,
  FileText,
  Clock,
  Layers,
  Settings,
  ShieldCheck,
  X,
  AlertTriangle,
  Database,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { StatCard } from '../components/ui/StatCard';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { adminDataService } from '../services/adminDataService';
import { AdminOrderRecord, OrdersSyncMeta } from '../types/adminTypes';
import { formatFullDateTime } from '../../utils/textUtils';
import {
  shippingService,
  CarrierApiConfig,
  CARRIERS,
  CarrierCode,
  ShippingOrderRecord,
} from '../../services/shippingService';
import { ShippingTrackingModal } from '../../components/shipping/ShippingTrackingModal';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { OrdersRequestGuard } from './ordersFetchGuard';

interface OrdersModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

const CARRIER_PRESETS = [
  'Giao Hàng Tiết Kiệm (GHTK)',
  'Giao Hàng Nhanh (GHN)',
  'Viettel Post',
  'Shopee Xpress (SPX)',
  'J&T Express',
  'VNPost / Bưu Điện VN',
  'Hỏa Tốc Grab / Ahamove',
  'Tự Giao Hàng',
];

export const OrdersModule: React.FC<OrdersModuleProps> = ({ onShowToast }) => {
  const { language, formatCurrency, formatDateTime, t } = useLanguage();
  const isEn = language === 'en';
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PHYSICAL' | 'DIGITAL'>('ALL');
  const [viewingOrder, setViewingOrder] = useState<AdminOrderRecord | null>(null);
  const [shippingOrder, setShippingOrder] = useState<AdminOrderRecord | null>(null);
  const [carrierInput, setCarrierInput] = useState('Giao Hàng Tiết Kiệm (GHTK)');
  const [trackingCodeInput, setTrackingCodeInput] = useState('');
  const [shippingStatusInput, setShippingStatusInput] = useState('SHIPPING');
  const [shippingNoteInput, setShippingNoteInput] = useState('');
  const [refundingOrder, setRefundingOrder] = useState<AdminOrderRecord | null>(null);
  const [refundReason] = useState('Mã thẻ không nạp được / Lỗi từ phía nhà phát hành');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasInitialLoaded, setHasInitialLoaded] = useState(false);

  // P1.3: Explicit Order Sync Status & Server Paginated Mode (GET /api/admin/orders)
  const [syncMeta, setSyncMeta] = useState<OrdersSyncMeta>(() => adminDataService.getOrdersSyncStatus().meta);
  const [lastOrdersSyncedAt, setLastOrdersSyncedAt] = useState<string | null>(
    () => adminDataService.getOrdersSyncStatus().lastSyncedAt
  );
  const [serverPageMode, setServerPageMode] = useState(false);
  const [serverPage, setServerPage] = useState(1);
  const [serverTotal, setServerTotal] = useState(0);
  const [serverTotalPages, setServerTotalPages] = useState(1);
  const [serverSearchQuery, setServerSearchQuery] = useState('');
  const [serverPageError, setServerPageError] = useState<string | null>(null);
  const [serverSummary, setServerSummary] = useState<{
    total: number;
    totalRevenue: number;
    physicalCount: number;
    shippingCount: number;
  } | null>(null);
  const [loadingDetailCodes, setLoadingDetailCodes] = useState(false);
  const requestGuardRef = React.useRef<OrdersRequestGuard>(new OrdersRequestGuard());

  // Carrier API & Tracking States
  const [isCarrierConfigOpen, setIsCarrierConfigOpen] = useState(false);
  const [carrierConfig, setCarrierConfig] = useState<CarrierApiConfig>(() => shippingService.getConfig());
  const [isLoadingCarrierConfig, setIsLoadingCarrierConfig] = useState(false);
  const [isSavingCarrierConfig, setIsSavingCarrierConfig] = useState(false);
  const [isTrackingModalOpen, setIsTrackingModalOpen] = useState(false);
  const [trackingModalOrder, setTrackingModalOrder] = useState<ShippingOrderRecord | null>(null);
  const [selectedTrackingCode, setSelectedTrackingCode] = useState<string>('');

  useModalEscape(isCarrierConfigOpen, () => setIsCarrierConfigOpen(false));

  const applyOrderFilters = React.useCallback(() => {
    const filterObj: any = {};
    if (statusFilter !== 'ALL') filterObj.status = statusFilter;

    let data = adminDataService.getOrders(filterObj);
    if (statusFilter === 'PENDING') {
      data = data.filter((o) => o.status === 'PENDING' || (o as any).payment_status === 'PENDING_PAYMENT');
    }
    if (methodFilter !== 'ALL') {
      data = data.filter((o) => {
        const rawMethod = String((o as any).payment_method || o.paymentMethod || '').toLowerCase();
        const group = String((o as any).paymentMethodGroup || '').toUpperCase();
        const isQr =
          group === 'VIETQR' ||
          o.paymentMethod === 'VIETQR' ||
          ['vietqr', 'qr_sepay', 'momo_direct', 'direct_sepay', 'direct_momo', 'bank_transfer'].includes(rawMethod) ||
          o.id?.startsWith('ORD-QR');
        if (methodFilter === 'GROUP_VIETQR') return isQr;
        if (methodFilter === 'GROUP_WALLET') return !isQr;
        return rawMethod === methodFilter.toLowerCase();
      });
    }
    if (typeFilter !== 'ALL') {
      data = data.filter((o) => {
        const isPhys = o.orderType === 'PHYSICAL' || (o as any).order_type === 'physical' || Boolean(o.shippingAddress);
        return typeFilter === 'PHYSICAL' ? isPhys : !isPhys;
      });
    }
    setOrders(data);
    const statusInfo = adminDataService.getOrdersSyncStatus();
    setSyncMeta(statusInfo.meta);
    setLastOrdersSyncedAt(statusInfo.lastSyncedAt);
  }, [statusFilter, methodFilter, typeFilter]);

  const fetchServerOrdersPage = React.useCallback(
    async (pageNum: number = serverPage, queryStr: string = serverSearchQuery) => {
      const guard = requestGuardRef.current;
      guard.setMode(true);
      const ticket = guard.beginRequest();
      setIsLoading(true);
      setServerPageError(null);

      const queryParams: Parameters<typeof adminDataService.fetchPaginatedOrdersFromServer>[0] = {
        page: pageNum,
        limit: 25,
        status: statusFilter,
        orderType: typeFilter,
        q: queryStr,
        signal: ticket.signal,
      };
      if (methodFilter === 'GROUP_VIETQR') {
        queryParams.paymentGroup = 'VIETQR';
      } else if (methodFilter === 'GROUP_WALLET') {
        queryParams.paymentGroup = 'WALLET';
      } else if (methodFilter !== 'ALL') {
        queryParams.paymentMethod = methodFilter;
      }

      const res = await adminDataService.fetchPaginatedOrdersFromServer(queryParams);
      // Discard out-of-order, aborted, or post-mode-exit responses & errors
      if (!guard.isLatestActive(ticket)) {
        return;
      }
      if (res.ok) {
        setOrders(res.orders);
        setServerPage(res.page);
        setServerTotal(res.total);
        setServerTotalPages(res.totalPages);
        setServerSummary({
          total: res.summary.total,
          totalRevenue: res.summary.totalRevenue,
          physicalCount: res.summary.physicalCount,
          shippingCount: res.summary.shippingCount,
        });
        setLastOrdersSyncedAt(res.timestamp);
        setServerPageError(null);
      } else if (!res.aborted) {
        // Never wipe cached orders on server query failure; attach error strictly to latest request
        setServerPageError(res.error);
      }
      setHasInitialLoaded(true);
      setIsLoading(false);
    },
    [serverPage, serverSearchQuery, statusFilter, methodFilter, typeFilter]
  );

  const handleOpenViewOrder = React.useCallback(async (item: AdminOrderRecord) => {
    setViewingOrder(item);
    const hasCodes = Boolean((item as any).hasDeliveredCodes);
    const alreadyLoaded = Array.isArray(item.deliveredCodes) && item.deliveredCodes.length > 0;
    if (hasCodes && !alreadyLoaded) {
      setLoadingDetailCodes(true);
      const detail = await adminDataService.fetchOrderDetailFromServer(item.id);
      setLoadingDetailCodes(false);
      if (detail.ok) {
        setViewingOrder((cur) => (cur && cur.id === item.id ? { ...cur, deliveredCodes: detail.deliveredCodes } : cur));
      }
    }
  }, []);

  const loadOrders = () => {
    if (serverPageMode) {
      void fetchServerOrdersPage(serverPage, serverSearchQuery);
      return;
    }
    applyOrderFilters();
    setIsLoading(false);
  };

  // Initial sync from Cloudflare D1 runs ONCE on mount (prevents 0 flash & unnecessary KV refetch on filter change)
  useEffect(() => {
    let isMounted = true;
    const initialCached = adminDataService.getOrders({});
    if (initialCached.length > 0) {
      applyOrderFilters();
      setHasInitialLoaded(true);
    }

    const syncOnce = async () => {
      if (initialCached.length === 0) setIsLoading(true);
      try {
        await adminDataService.fetchFromCloudflareKV();
      } catch {}
      if (isMounted) {
        applyOrderFilters();
        setHasInitialLoaded(true);
        setIsLoading(false);
      }
    };

    syncOnce();

    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      channel = new BroadcastChannel('pine_data_sync');
      channel.onmessage = (e) => {
        if (!isMounted) return;
        if (
          e.data?.type === 'ORDERS_UPDATED' ||
          e.data?.type === 'KV_DATA_PULLED' ||
          e.data?.type === 'TRANSACTIONS_UPDATED'
        ) {
          applyOrderFilters();
        }
      };
    }

    const onDataUpdated = () => {
      if (!isMounted) return;
      applyOrderFilters();
    };

    window.addEventListener('pine_admin_data_updated', onDataUpdated);

    return () => {
      isMounted = false;
      requestGuardRef.current.invalidateAll();
      channel?.close();
      window.removeEventListener('pine_admin_data_updated', onDataUpdated);
    };
  }, []);

  // Re-apply local filters or fetch server page when filters/mode change
  useEffect(() => {
    requestGuardRef.current.setMode(serverPageMode);
    if (!hasInitialLoaded) return;
    if (serverPageMode) {
      void fetchServerOrdersPage(1, serverSearchQuery);
    } else {
      setServerPageError(null);
      setServerSummary(null);
      setIsLoading(false);
      applyOrderFilters();
    }
  }, [applyOrderFilters, hasInitialLoaded, serverPageMode, statusFilter, methodFilter, typeFilter]);

  // Fetch encrypted carrier configuration from D1 whenever modal opens
  const handleOpenCarrierConfig = async () => {
    setIsCarrierConfigOpen(true);
    setIsLoadingCarrierConfig(true);
    try {
      const serverCfg = await shippingService.fetchServerConfig();
      setCarrierConfig(serverCfg);
    } finally {
      setIsLoadingCarrierConfig(false);
    }
  };

  const handleManualRefresh = async () => {
    setIsLoading(true);
    try {
      if (serverPageMode) {
        await fetchServerOrdersPage(serverPage, serverSearchQuery);
        onShowToast(
          isEn ? 'Server page refreshed' : 'Đã làm mới dữ liệu',
          isEn ? 'Paginated orders reloaded from Cloudflare D1.' : 'Danh sách đơn hàng phân trang đã được đồng bộ từ Cloudflare D1.',
          'success'
        );
        return;
      }
      await adminDataService.fetchFromCloudflareKV();
      applyOrderFilters();
      const st = adminDataService.getOrdersSyncStatus().meta;
      if (st.state === 'PARTIAL_ERROR' || st.state === 'TOTAL_ERROR') {
        onShowToast(
          isEn ? 'Order sync incomplete' : 'Đồng bộ đơn hàng gặp lỗi',
          isEn
            ? `Retained last verified snapshot (${st.errors.join('; ') || st.state}).`
            : `Đang giữ nguyên bản chụp gần nhất (${st.errors.join('; ') || st.state}).`,
          'error'
        );
      } else {
        onShowToast(
          isEn ? 'Orders refreshed' : 'Đã làm mới dữ liệu',
          isEn ? 'Orders synchronized cleanly from Cloudflare D1.' : 'Danh sách đơn hàng đã được đồng bộ mới nhất từ Cloudflare D1.',
          'success'
        );
      }
    } catch {
      onShowToast(
        isEn ? 'Sync failed' : 'Lỗi đồng bộ',
        isEn ? 'Could not reach server; retained cached orders.' : 'Không thể kết nối máy chủ; giữ nguyên dữ liệu gần nhất.',
        'error'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const formatVnd = (val: number) => {
    return formatCurrency(val);
  };

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedKey(code);
    setTimeout(() => setCopiedKey(null), 1500);
    onShowToast('Đã copy', `Mã ${code} đã được copy.`, 'info');
  };

  const handleRefundConfirm = () => {
    if (!refundingOrder) return;
    const ok = adminDataService.refundOrder(refundingOrder.id, refundReason);
    if (ok) {
      onShowToast(
        'Hoàn tiền thành công',
        `Đã hoàn ${formatVnd(refundingOrder.amount)} vào ví cho ${refundingOrder.buyerEmail}.`,
        'success'
      );
      setRefundingOrder(null);
      loadOrders();
    }
  };

  const handleOpenShippingModal = (order: AdminOrderRecord) => {
    setShippingOrder(order);
    setCarrierInput(order.carrier || 'Giao Hàng Tiết Kiệm (GHTK)');
    setTrackingCodeInput(order.trackingCode || '');
    setShippingStatusInput(order.status === 'PROCESSING' ? 'SHIPPING' : (order.status || 'SHIPPING'));
    setShippingNoteInput(order.shippingNote || '');
  };

  const handleSaveShipping = () => {
    if (!shippingOrder) return;
    if (!trackingCodeInput.trim() && shippingStatusInput === 'SHIPPING') {
      onShowToast('Thiếu mã vận đơn', 'Vui lòng nhập Mã Vận Đơn từ hãng vận chuyển khi chuyển trạng thái Đang Giao Hàng.', 'warning');
      return;
    }

    const ok = adminDataService.updateOrderShipping(shippingOrder.id, {
      carrier: carrierInput,
      trackingCode: trackingCodeInput.trim(),
      status: shippingStatusInput,
      shippingNote: shippingNoteInput.trim(),
    });

    if (ok) {
      onShowToast(
        'Cập nhật vận đơn thành công',
        `Đơn hàng #${shippingOrder.orderCode} đã được cập nhật: ${carrierInput} • ${trackingCodeInput.trim() || 'Chưa có mã'}`,
        'success'
      );
      setShippingOrder(null);
      loadOrders();
    } else {
      onShowToast('Lỗi cập nhật', 'Không tìm thấy đơn hàng cần cập nhật.', 'error');
    }
  };

  const handleExportCsv = () => {
    const header = 'ID,OrderCode,OrderType,BuyerName,BuyerEmail,BuyerPhone,ShippingAddress,ProductTitle,Amount,PaymentMethod,Status,TrackingCode,Carrier,CreatedAt\n';
    const rows = orders
      .map(
        (o) =>
          `"${o.id}","${o.orderCode}","${o.orderType || 'DIGITAL'}","${o.shippingName || o.buyerName}","${o.buyerEmail}","${o.shippingPhone || o.buyerPhone || ''}","${(o.shippingAddress || '').replace(/"/g, '""')}","${o.productTitle}",${o.amount},"${o.paymentMethod}","${o.status}","${o.trackingCode || ''}","${o.carrier || ''}","${o.createdAt}"`
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `danh_sach_don_hang_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onShowToast('Xuất file thành công', 'Danh sách đơn hàng đã tải về.', 'success');
  };

  // KPIs — In Server Pagination mode, always aggregate over the FULL matching filter set (invariant across page flips)
  const localTotalRevenue = orders
    .filter((o) => o.status === 'COMPLETED' || o.status === 'DELIVERED')
    .reduce((sum, o) => sum + o.amount, 0);
  const localPhysicalCount = orders.filter(
    (o) => o.orderType === 'PHYSICAL' || (o as any).order_type === 'physical' || Boolean(o.shippingAddress)
  ).length;
  const localShippingCount = orders.filter((o) => o.status === 'SHIPPING').length;

  const totalRevenue = serverPageMode && serverSummary ? serverSummary.totalRevenue : localTotalRevenue;
  const physicalOrdersCount = serverPageMode && serverSummary ? serverSummary.physicalCount : localPhysicalCount;
  const shippingOrdersCount = serverPageMode && serverSummary ? serverSummary.shippingCount : localShippingCount;

  const columns: Column<AdminOrderRecord>[] = [
    {
      key: 'orderCode',
      header: isEn ? 'Order Code & Type' : 'Mã Đơn & Loại',
      width: '18%',
      sortable: true,
      render: (item) => {
        const isPhys = item.orderType === 'PHYSICAL' || (item as any).order_type === 'physical' || Boolean(item.shippingAddress);
        return (
          <div className="font-mono text-xs space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-indigo-600 dark:text-indigo-400 break-words whitespace-normal leading-snug">{item.orderCode}</span>
              {isPhys ? (
                <span className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[9px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                  <Truck className="w-2.5 h-2.5" /> {isEn ? 'Physical' : 'Vật Lý'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[9px] font-bold bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                  <Package className="w-2.5 h-2.5" /> {isEn ? 'Digital' : 'Kỹ Thuật Số'}
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-400 break-words whitespace-normal leading-snug" title={item.id}>
              {(item as any).parentOrderCode ? `${(item as any).parentOrderCode} · ` : ''}{formatDateTime(item.createdAt)}
            </p>
          </div>
        );
      },
    },
    {
      key: 'buyerName',
      header: isEn ? 'Customer & Destination' : 'Khách Hàng & Nơi Nhận',
      width: '24%',
      render: (item) => {
        const isPhys = item.orderType === 'PHYSICAL' || (item as any).order_type === 'physical' || Boolean(item.shippingAddress);
        const displayName = item.shippingName || item.buyerName || item.buyerEmail || (isEn ? 'Customer' : 'Khách hàng');
        const displayPhone = item.shippingPhone || item.buyerPhone;
        return (
          <div className="text-xs space-y-0.5">
            <p className="font-bold text-slate-800 dark:text-slate-200 break-words whitespace-normal leading-snug" title={displayName}>
              {displayName} {displayPhone && <span className="font-normal font-mono text-[11px] text-slate-500">({displayPhone})</span>}
            </p>
            {isPhys && item.shippingAddress ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words whitespace-normal leading-snug flex items-start gap-1" title={item.shippingAddress}>
                <MapPin className="w-3 h-3 mt-0.5 text-rose-500 shrink-0" />
                <span className="break-words whitespace-normal leading-snug">{item.shippingAddress}</span>
              </p>
            ) : (
              <p className="text-[11px] text-slate-400 break-words whitespace-normal leading-snug">{item.buyerEmail || '—'}</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'productTitle',
      header: isEn ? 'Product & Variant' : 'Sản Phẩm & Biến Thể',
      width: '25%',
      render: (item) => {
        const isPhys = item.orderType === 'PHYSICAL' || (item as any).order_type === 'physical' || Boolean(item.shippingAddress);
        return (
          <div className="text-xs space-y-0.5">
            <p className="font-semibold text-slate-800 dark:text-slate-200 break-words whitespace-normal leading-snug" title={item.productTitle}>
              {item.productTitle}
            </p>
            {item.variantName && (
              <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium break-words whitespace-normal leading-snug" title={item.variantName}>
                {isEn ? 'Variant' : 'Phân loại'}: {item.variantName}
              </p>
            )}
            {isPhys ? (
              item.trackingCode ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedTrackingCode(item.trackingCode || '');
                      setTrackingModalOrder(null);
                      setIsTrackingModalOpen(true);
                    }}
                    className="text-[10px] text-emerald-400 font-mono font-bold hover:underline flex items-center gap-1 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20"
                    title={isEn ? 'Click to track courier shipment in real-time' : 'Bấm để xem hành trình bưu chính thời gian thực'}
                  >
                    <Truck className="w-3 h-3 shrink-0" />
                    <span className="font-bold">{item.carrier || 'GHTK'}:</span>
                    <span className="break-all whitespace-normal">{item.trackingCode}</span>
                  </button>
                </div>
              ) : (
                <p className="text-[10px] text-amber-500 italic">
                  {isEn ? 'No tracking code issued' : 'Chưa xuất mã vận đơn'}
                </p>
              )
            ) : (
              <p className="text-[10px] text-slate-400 font-mono">
                {item.deliveredCodes?.length || 1} {isEn ? 'auto delivery codes' : 'mã giao tự động'}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'amount',
      header: isEn ? 'Total Amount' : 'Tổng Tiền',
      width: '14%',
      sortable: true,
      align: 'right',
      render: (item) => {
        const rawMethod = String((item as any).payment_method || item.paymentMethod || '').toLowerCase();
        const methodGroup = String((item as any).paymentMethodGroup || '').toUpperCase();
        const isQr =
          methodGroup === 'VIETQR' ||
          item.paymentMethod === 'VIETQR' ||
          ['vietqr', 'qr_sepay', 'momo_direct', 'direct_sepay', 'direct_momo', 'bank_transfer'].includes(rawMethod) ||
          item.id?.startsWith('ORD-QR');
        const methodLabel =
          rawMethod === 'momo_direct'
            ? 'MoMo Direct'
            : rawMethod === 'qr_sepay'
              ? '⚡ QR SePay'
              : rawMethod === 'vietqr' || isQr
                ? '⚡ VietQR'
                : rawMethod === 'core'
                  ? 'Core'
                  : isEn
                    ? 'Member Wallet'
                    : 'Ví Thành Viên';
        return (
          <div className="text-right space-y-0.5">
            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white block">
              {formatVnd(item.amount)}
            </span>
            <span className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-semibold ${
              isQr 
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}>
              {methodLabel}
            </span>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: isEn ? 'Status & Actions' : 'Trạng Thái & Thao Tác',
      width: '19%',
      align: 'right',
      render: (item) => {
        const pStatus = (item as any).paymentStatus || (item as any).payment_status;
        const isPendingQr = item.status === 'PENDING' || (pStatus === 'PENDING_PAYMENT' && item.status !== 'CANCELLED' && item.status !== 'FAILED');
        const isExpiredQr = item.status === 'CANCELLED';
        const isFailed = item.status === 'FAILED';
        const isUnknown = item.status === 'UNKNOWN';
        const isManualProcessing = item.status === 'PROCESSING' && Boolean((item as any).pendingManualCode);
        const isPhys = item.orderType === 'PHYSICAL' || (item as any).order_type === 'physical' || Boolean(item.shippingAddress);

        return (
          <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
            {isPendingQr ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-800 animate-pulse">
                {isEn ? 'Pending' : 'Chờ TT'}
              </span>
            ) : isFailed ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-700">
                {isEn ? 'Failed' : 'Thất bại'}
              </span>
            ) : isUnknown ? (
              <span
                title={String((item as any).rawStatus || 'UNKNOWN')}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
              >
                {isEn ? 'Unknown' : 'Chưa rõ'}
              </span>
            ) : isExpiredQr ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800">
                {isEn ? 'Cancelled' : 'Đã hủy'}
              </span>
            ) : isManualProcessing ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                {isEn ? 'Manual Delivery' : 'Chờ giao tay'}
              </span>
            ) : item.status === 'SHIPPING' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-600 dark:bg-blue-950/40 dark:text-blue-400 border border-blue-200 dark:border-blue-800 animate-pulse">
                <Truck className="w-2.5 h-2.5" /> {isEn ? 'Shipping' : 'Đang giao'}
              </span>
            ) : item.status === 'DELIVERED' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                <CheckCircle2 className="w-2.5 h-2.5" /> {isEn ? 'Delivered' : 'Đã giao'}
              </span>
            ) : (
              <StatusBadge status={item.status} size="sm" />
            )}

            <button
              onClick={() => void handleOpenViewOrder(item)}
              title={isEn ? 'View order details' : 'Xem chi tiết đơn'}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400"
            >
              <Eye className="h-4 w-4" />
            </button>

            {isPhys && (
              <button
                onClick={() => handleOpenShippingModal(item)}
                title={isEn ? 'Update shipping & delivery' : 'Cập nhật vận đơn & giao hàng'}
                className="rounded-lg p-1 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400"
              >
                <Truck className="h-4 w-4" />
              </button>
            )}

            {(item.status === 'COMPLETED' || item.status === 'DELIVERED') && !String(item.id).startsWith('sord_') && (
              <button
                onClick={() => setRefundingOrder(item)}
                title={isEn ? 'Refund order' : 'Hoàn tiền đơn hàng'}
                className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const isSyncErr = syncMeta.state === 'PARTIAL_ERROR' || syncMeta.state === 'TOTAL_ERROR' || Boolean(serverPageError);
  const isTruncatedWindow = !serverPageMode && syncMeta.state === 'WINDOW_TRUNCATED';

  return (
    <div className="space-y-4 sm:space-y-6 animate-in fade-in duration-200">
      {/* P1.3 Honest Order Sync Status Strip & Error/Truncation Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {isSyncErr ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="break-words whitespace-normal leading-snug">
                {isEn
                  ? `Order sync issue (${serverPageError || syncMeta.errors.join('; ') || syncMeta.state}) — keeping last verified snapshot`
                  : `Lỗi đồng bộ đơn hàng (${serverPageError || syncMeta.errors.join('; ') || syncMeta.state}) — giữ nguyên dữ liệu gần nhất`}
              </span>
            </div>
          ) : isTruncatedWindow ? (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-1.5 text-indigo-700 dark:text-indigo-300">
              <Database className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isEn
                  ? `Showing newest ${syncMeta.windowLimitPerSource}/source window — switch to Server Pagination for full archive`
                  : `Đang hiển thị tối đa ${syncMeta.windowLimitPerSource} đơn/nguồn — bật Phân Trang Máy Chủ để xem toàn bộ`}
              </span>
            </div>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">
              {serverPageMode
                ? isEn
                  ? `Server paginated query (${serverTotal} total) · Synced: `
                  : `Tra cứu phân trang máy chủ (tổng ${serverTotal} đơn) · Cập nhật: `
                : isEn
                  ? `Orders synced (${syncMeta.state}): `
                  : `Đồng bộ đơn hàng (${syncMeta.state}): `}
              <strong className="font-mono">
                {lastOrdersSyncedAt
                  ? new Date(lastOrdersSyncedAt).toLocaleTimeString(isEn ? 'en-US' : 'vi-VN')
                  : '—'}
              </strong>
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !serverPageMode;
              requestGuardRef.current.setMode(next);
              setServerPageMode(next);
              if (next) {
                setServerPage(1);
              } else {
                setServerPageError(null);
                setServerSummary(null);
                setIsLoading(false);
                applyOrderFilters();
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              serverPageMode
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <Database className="h-3 w-3" />
            <span>
              {serverPageMode
                ? isEn ? 'Server Mode (ON)' : 'Phân Trang Máy Chủ (BẬT)'
                : isEn ? 'Server Pagination' : 'Phân Trang Máy Chủ'}
            </span>
          </button>
        </div>
      </div>

      {/* Server Pagination Search & Pager Controls (when enabled) */}
      {serverPageMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/20 px-3 py-2 text-xs">
          <form
            className="flex items-center gap-2 flex-1 min-w-[200px]"
            onSubmit={(e) => {
              e.preventDefault();
              void fetchServerOrdersPage(1, serverSearchQuery);
            }}
          >
            <input
              type="text"
              value={serverSearchQuery}
              onChange={(e) => setServerSearchQuery(e.target.value)}
              placeholder={isEn ? 'Search full D1 archive (order code, email, product)...' : 'Tìm toàn bộ kho D1 (mã đơn, email, sản phẩm)...'}
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
            >
              {isEn ? 'Search D1' : 'Tìm D1'}
            </button>
          </form>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={serverPage <= 1 || isLoading}
              onClick={() => void fetchServerOrdersPage(Math.max(1, serverPage - 1), serverSearchQuery)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 disabled:opacity-40 cursor-pointer"
              title={isEn ? 'Previous page' : 'Trang trước'}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
              {isEn ? `Page ${serverPage}/${serverTotalPages}` : `Trang ${serverPage}/${serverTotalPages}`}
            </span>
            <button
              type="button"
              disabled={serverPage >= serverTotalPages || isLoading}
              onClick={() => void fetchServerOrdersPage(Math.min(serverTotalPages, serverPage + 1), serverSearchQuery)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 disabled:opacity-40 cursor-pointer"
              title={isEn ? 'Next page' : 'Trang sau'}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:grid-cols-3">
        <StatCard
          title={isEn ? 'Total Sales Revenue' : 'Tổng Doanh Thu Bán Hàng'}
          value={!hasInitialLoaded && isLoading ? '...' : formatVnd(totalRevenue)}
          icon={DollarSign}
          color="emerald"
          subtext={
            serverPageMode
              ? isEn
                ? `Completed & delivered · All ${serverTotal} matching filter`
                : `Hoàn thành & đã giao · Toàn bộ ${serverTotal} đơn khớp bộ lọc`
              : isEn
                ? 'Completed & delivered orders'
                : 'Các đơn hoàn thành & đã giao'
          }
        />
        <StatCard
          title={isEn ? 'Physical Orders' : 'Đơn Hàng Vật Lý'}
          value={!hasInitialLoaded && isLoading ? '...' : physicalOrdersCount}
          icon={Truck}
          color="indigo"
          subtext={
            serverPageMode
              ? isEn
                ? 'Across all matching filter results'
                : 'Trên toàn bộ kết quả khớp bộ lọc'
              : isEn
                ? 'Nationwide courier delivery'
                : 'Giao vận toàn quốc'
          }
        />
        <div className="col-span-2 sm:col-span-1">
          <StatCard
            title={isEn ? 'In-Transit Orders' : 'Đơn Đang Vận Chuyển'}
            value={!hasInitialLoaded && isLoading ? '...' : shippingOrdersCount}
            icon={ShoppingCart}
            color="amber"
            subtext={
              serverPageMode
                ? isEn
                  ? 'Across all matching filter results'
                  : 'Trên toàn bộ kết quả khớp bộ lọc'
                : isEn
                  ? 'Out for delivery'
                  : 'Đang trên đường giao'
            }
          />
        </div>
      </div>

      {/* DataTable */}
      <DataTable
        data={orders}
        columns={columns}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        searchPlaceholder={isEn ? 'Search order code, customer name, phone, address, product...' : 'Tìm mã đơn, tên, SĐT, địa chỉ giao hàng, sản phẩm...'}
        searchKeys={['orderCode', 'parentOrderCode', 'buyerName', 'buyerEmail', 'shippingName', 'shippingPhone', 'shippingAddress', 'productTitle', 'trackingCode']}
        onRefresh={handleManualRefresh}
        onExportCsv={handleExportCsv}
        actions={
          <button
            type="button"
            onClick={() => void handleOpenCarrierConfig()}
            className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-200 border border-neutral-700 transition-colors flex items-center gap-1.5 shrink-0"
            title={isEn ? 'Configure GHTK, GHN, Viettel Post API Tokens' : 'Cấu hình Token API GHTK, GHN, Viettel Post'}
          >
            <Settings className="w-3.5 h-3.5 text-emerald-400" />
            <span>{isEn ? 'Courier API Setup' : 'Cấu Hình API Vận Chuyển'}</span>
          </button>
        }
        filters={[
          {
            key: 'type',
            label: isEn ? 'Product Type' : 'Phân loại hàng',
            selectedValue: typeFilter,
            options: [
              { label: isEn ? 'All Types' : 'Tất cả loại hàng', value: 'ALL' },
              { label: isEn ? '📦 Physical Goods (Courier)' : '📦 Hàng Vật Lý (Giao vận)', value: 'PHYSICAL' },
              { label: isEn ? '⚡ Digital Goods (Codes)' : '⚡ Hàng Kỹ Thuật Số (Mã code)', value: 'DIGITAL' },
            ],
            onChange: (val) => setTypeFilter(val as any),
          },
          {
            key: 'status',
            label: isEn ? 'Status' : 'Trạng thái',
            selectedValue: statusFilter,
            options: [
              { label: isEn ? 'All Status' : 'Tất cả trạng thái', value: 'ALL' },
              { label: isEn ? 'Completed (COMPLETED)' : 'Hoàn thành (COMPLETED)', value: 'COMPLETED' },
              { label: isEn ? 'Delivered (DELIVERED)' : 'Đã giao (DELIVERED)', value: 'DELIVERED' },
              { label: isEn ? 'Shipping (SHIPPING)' : 'Đang giao hàng (SHIPPING)', value: 'SHIPPING' },
              { label: isEn ? 'Processing (PROCESSING)' : 'Đang xử lý / Chờ giao tay (PROCESSING)', value: 'PROCESSING' },
              { label: isEn ? 'Pending Payment (PENDING)' : 'Chờ thanh toán (PENDING)', value: 'PENDING' },
              { label: isEn ? 'Cancelled / Expired' : 'Hết hạn / Đã hủy (CANCELLED)', value: 'CANCELLED' },
              { label: isEn ? 'Refunded (REFUNDED)' : 'Đã hoàn tiền (REFUNDED)', value: 'REFUNDED' },
              { label: isEn ? 'Failed (FAILED)' : 'Thất bại (FAILED)', value: 'FAILED' },
              { label: isEn ? 'Unknown (UNKNOWN)' : 'Chưa xác định (UNKNOWN)', value: 'UNKNOWN' },
            ],
            onChange: setStatusFilter,
          },
          {
            key: 'paymentMethod',
            label: isEn ? 'Payment Method' : 'Phương thức',
            selectedValue: methodFilter,
            options: [
              { label: isEn ? 'All Methods' : 'Tất cả phương thức', value: 'ALL' },
              { label: isEn ? 'Wallet / Core Group' : 'Nhóm Ví / Core', value: 'GROUP_WALLET' },
              { label: isEn ? 'QR / Bank Transfer Group' : 'Nhóm VietQR / Chuyển khoản', value: 'GROUP_VIETQR' },
              { label: 'VietQR (vietqr)', value: 'vietqr' },
              { label: 'QR SePay (qr_sepay)', value: 'qr_sepay' },
              { label: 'MoMo Direct (momo_direct)', value: 'momo_direct' },
              { label: 'Core (core)', value: 'core' },
              { label: 'Wallet (wallet)', value: 'wallet' },
            ],
            onChange: setMethodFilter,
          },
        ]}
      />

      {/* Modal Cập Nhật Vận Đơn & Trạng Thái Giao Hàng */}
      <FormModal
        isOpen={Boolean(shippingOrder)}
        onClose={() => setShippingOrder(null)}
        title={isEn ? `Update Shipping Tracking #${shippingOrder?.orderCode}` : `Cập Nhật Vận Đơn #${shippingOrder?.orderCode}`}
        subtitle={isEn ? 'Set shipping carrier, tracking number and update order status.' : 'Thiết lập đơn vị vận chuyển, mã vận đơn và cập nhật trạng thái đơn hàng.'}
        maxWidth="md"
      >
        {shippingOrder && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <p className="font-bold text-slate-800 dark:text-slate-200">
                {shippingOrder.shippingName || shippingOrder.buyerName} • {shippingOrder.shippingPhone || shippingOrder.buyerPhone || 'Không có SĐT'}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                📍 {shippingOrder.shippingAddress || 'Chưa cung cấp địa chỉ'}
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Đơn Vị Vận Chuyển <span className="text-rose-500">*</span>
              </label>
              <select
                value={carrierInput}
                onChange={(e) => setCarrierInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                {CARRIER_PRESETS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Mã Vận Đơn (Tracking Code) <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={trackingCodeInput}
                onChange={(e) => setTrackingCodeInput(e.target.value)}
                placeholder="Ví dụ: GHTK-89234120, GHN-293810, VP123456VN..."
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Trạng Thái Đơn Hàng
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'PROCESSING', label: 'Đang Chuẩn Bị Hàng' },
                  { value: 'SHIPPING', label: '🚚 Đang Giao Hàng' },
                  { value: 'DELIVERED', label: '✅ Đã Giao Thành Công' },
                  { value: 'CANCELLED', label: '❌ Đã Hủy Đơn' },
                ].map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => setShippingStatusInput(st.value)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold transition-all text-left border ${
                      shippingStatusInput === st.value
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-700'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {isEn ? 'Shipping Notes (Optional)' : 'Ghi Chú Vận Đơn (Tùy chọn)'}
              </label>
              <input
                type="text"
                value={shippingNoteInput}
                onChange={(e) => setShippingNoteInput(e.target.value)}
                placeholder={isEn ? 'e.g. Fragile parcel, deliver after 6pm...' : 'Ví dụ: Khách hẹn giao sau 18h, kiện hàng dễ vỡ...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShippingOrder(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {t?.glossary?.cancel || (isEn ? 'Cancel' : 'Hủy')}
              </button>
              <button
                type="button"
                onClick={handleSaveShipping}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 flex items-center gap-1.5"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{isEn ? 'Save Tracking Update' : 'Lưu Cập Nhật Vận Đơn'}</span>
              </button>
            </div>
          </div>
        )}
      </FormModal>

      {/* Order Detail Modal */}
      <FormModal
        isOpen={Boolean(viewingOrder)}
        onClose={() => setViewingOrder(null)}
        title={isEn ? `Order Details #${viewingOrder?.orderCode}` : `Chi Tiết Đơn Hàng #${viewingOrder?.orderCode}`}
        subtitle={isEn ? 'Buyer info, delivery address and serial keys/credentials.' : 'Thông tin khách hàng, địa chỉ giao vận và mã sản phẩm.'}
        maxWidth="lg"
      >
        {viewingOrder && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 text-xs dark:bg-slate-800/60">
              <div>
                <p className="text-slate-400">{isEn ? 'Customer & Delivery Info' : 'Khách Hàng & Nơi Nhận'}</p>
                <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {viewingOrder.shippingName || viewingOrder.buyerName}
                </p>
                <p className="text-slate-500">{viewingOrder.buyerEmail}</p>
                <p className="text-slate-500 font-mono">{viewingOrder.shippingPhone || viewingOrder.buyerPhone || (isEn ? 'No phone' : 'Không có SĐT')}</p>
                {viewingOrder.shippingAddress && (
                  <p className="text-slate-600 dark:text-slate-300 mt-1 font-medium">
                    📍 {viewingOrder.shippingAddress}
                  </p>
                )}
                {viewingOrder.shippingNote && (
                  <p className="text-amber-500 text-[11px] mt-0.5 italic">
                    {isEn ? 'Note' : 'Ghi chú'}: {viewingOrder.shippingNote}
                  </p>
                )}
              </div>

              <div>
                <p className="text-slate-400">{isEn ? 'Payment & Order Status' : 'Thanh Toán & Trạng Thái'}</p>
                <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatVnd(viewingOrder.amount)}
                </p>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <StatusBadge status={viewingOrder.status} size="sm" />
                  <span className="text-[11px] text-slate-500">({viewingOrder.paymentMethod})</span>
                </div>
                {viewingOrder.trackingCode && (
                  <div className="mt-2 p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
                    <span className="font-bold">🚚 {viewingOrder.carrier || (isEn ? 'Carrier' : 'Vận chuyển')}:</span> {viewingOrder.trackingCode}
                  </div>
                )}
              </div>
            </div>

            {/* Delivered Codes (Nếu là hàng số) */}
            {viewingOrder.orderType !== 'PHYSICAL' && (!viewingOrder.shippingAddress || (viewingOrder.deliveredCodes && viewingOrder.deliveredCodes.length > 0)) && (
              <div>
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
                  {isEn ? `Delivered Credentials / Serial Keys (${viewingOrder.deliveredCodes?.length || 0})` : `Mã Sản Phẩm Đã Bàn Giao (${viewingOrder.deliveredCodes?.length || 0})`}
                </h4>
                <div className="space-y-2">
                  {loadingDetailCodes ? (
                    <p className="text-xs text-slate-400 italic">{isEn ? 'Loading delivered credentials from D1...' : 'Đang tải mã bàn giao từ D1...'}</p>
                  ) : viewingOrder.deliveredCodes && viewingOrder.deliveredCodes.length > 0 ? (
                    viewingOrder.deliveredCodes.map((code, idx) => (
                      <div
                        key={idx}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <span className="font-bold text-indigo-600 dark:text-indigo-400 break-words whitespace-normal leading-snug min-w-0">{code}</span>
                        <button
                          onClick={() => handleCopy(code)}
                          className="inline-flex items-center gap-1 shrink-0 text-slate-500 hover:text-indigo-600"
                        >
                          {copiedKey === code ? (
                            <Check className="h-4 w-4 text-emerald-500" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                          <span className="text-[11px]">{isEn ? 'Copy' : 'Sao chép'}</span>
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400 italic">{isEn ? 'No delivered credentials.' : 'Không có mã bàn giao.'}</p>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              {(viewingOrder.orderType === 'PHYSICAL' || viewingOrder.shippingAddress) && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    handleOpenShippingModal(o);
                  }}
                  className="rounded-xl bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 flex items-center gap-1"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Update Shipping' : 'Cập Nhật Vận Đơn'}</span>
                </button>
              )}
              {(viewingOrder.status === 'COMPLETED' || viewingOrder.status === 'DELIVERED') && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    setRefundingOrder(o);
                  }}
                  className="rounded-xl bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  {isEn ? 'Refund to Buyer' : 'Hoàn Tiền Cho Khách'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingOrder(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {t?.glossary?.close || (isEn ? 'Close' : 'Đóng')}
              </button>
            </div>
          </div>
        )}
      </FormModal>

      {/* Refund Confirm Modal */}
      <ConfirmModal
        isOpen={Boolean(refundingOrder)}
        onClose={() => setRefundingOrder(null)}
        onConfirm={handleRefundConfirm}
        title={isEn ? 'Confirm Order Refund' : 'Xác Nhận Hoàn Tiền Đơn Hàng'}
        message={
          <span>
            {isEn ? 'Are you sure you want to refund ' : 'Bạn có chắc chắn muốn hoàn lại '}
            <strong className="text-rose-600 font-mono">
              {formatVnd(refundingOrder?.amount || 0)}
            </strong>{' '}
            {isEn ? `to buyer wallet of ${refundingOrder?.buyerEmail}? Status will change to REFUNDED.` : `vào ví của khách hàng ${refundingOrder?.buyerEmail}? Đơn hàng sẽ đổi trạng thái sang REFUNDED.`}
          </span>
        }
        confirmText={isEn ? 'Refund Now' : 'Hoàn tiền ngay'}
        variant="warning"
      />

      {/* Carrier API Configuration Modal */}
      {isCarrierConfigOpen && (
        <div
          onClick={() => setIsCarrierConfigOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
        >
          <div
            className="w-full max-w-lg bg-neutral-900 border border-neutral-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between bg-neutral-950">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-white flex items-center gap-2">
                    {isEn ? 'Automated Shipping Carrier API' : 'Cấu Hình API Vận Chuyển Tự Động'}
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      GHTK • GHN • Viettel Post
                    </span>
                  </h3>
                  <p className="text-xs text-neutral-400">{isEn ? 'Auto sync, rate calculation, and waybill generation on checkout.' : 'Tự động kết nối, tính cước và sinh mã vận đơn khi khách đặt hàng'}</p>
                </div>
              </div>
              <button
                onClick={() => setIsCarrierConfigOpen(false)}
                className="p-1.5 rounded-lg bg-neutral-800 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setIsSavingCarrierConfig(true);
                try {
                  const res = await shippingService.saveServerConfig(carrierConfig);
                  setCarrierConfig(res.config);
                  setIsCarrierConfigOpen(false);
                  onShowToast(
                    isEn ? 'Carrier Settings Encrypted & Saved' : 'Đã Mã Hóa & Lưu Cấu Hình Vận Chuyển',
                    isEn
                      ? 'GHTK / GHN / Viettel Post credentials synced to Cloudflare D1 and ready for live shipments.'
                      : 'Thông tin API 3 đơn vị vận chuyển đã mã hóa AES-256-GCM vào Cloudflare D1 và sẵn sàng vận hành ngay.',
                    'success'
                  );
                } catch (err: any) {
                  onShowToast(
                    isEn ? 'Failed to Save Carrier Config' : 'Lưu cấu hình vận chuyển thất bại',
                    err?.message || (isEn ? 'Could not sync to server.' : 'Không thể đồng bộ lên Cloudflare D1.'),
                    'error'
                  );
                } finally {
                  setIsSavingCarrierConfig(false);
                }
              }}
              className="p-5 space-y-4 overflow-y-auto flex-1 text-xs"
            >
              {isLoadingCarrierConfig && (
                <div className="p-2.5 rounded-xl bg-indigo-950/40 border border-indigo-800/60 text-indigo-300 flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>{isEn ? 'Loading encrypted carrier config from Cloudflare D1...' : 'Đang tải cấu hình mã hóa từ Cloudflare D1...'}</span>
                </div>
              )}

              <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 flex items-center justify-between">
                <div>
                  <span className="font-bold text-white block">{isEn ? 'Operational Mode (API Mode)' : 'Môi Trường Vận Hành (API Mode)'}</span>
                  <span className="text-[11px] text-neutral-400">{isEn ? 'Choose postal gateway environment (tokens stored AES-256-GCM in D1)' : 'Chọn chế độ kết nối bưu chính (token mã hóa AES-256-GCM trên D1)'}</span>
                </div>
                <div className="flex items-center gap-1 bg-neutral-900 p-1 rounded-lg border border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setCarrierConfig({ ...carrierConfig, mode: 'sandbox' })}
                    className={`px-3 py-1 rounded-md font-semibold text-[11px] transition-colors ${
                      carrierConfig.mode === 'sandbox'
                        ? 'bg-amber-500 text-neutral-950'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Sandbox
                  </button>
                  <button
                    type="button"
                    onClick={() => setCarrierConfig({ ...carrierConfig, mode: 'production' })}
                    className={`px-3 py-1 rounded-md font-semibold text-[11px] transition-colors ${
                      carrierConfig.mode === 'production'
                        ? 'bg-emerald-500 text-neutral-950'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Production
                  </button>
                </div>
              </div>

              {/* Hãng mặc định */}
              <div>
                <label className="font-semibold text-neutral-300 block mb-1">{isEn ? 'Default Carrier' : 'Đơn Vị Vận Chuyển Mặc Định'}</label>
                <select
                  value={carrierConfig.defaultCarrier}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, defaultCarrier: e.target.value as CarrierCode })}
                  className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-emerald-500"
                >
                  <option value="GHTK">⚡ Giao Hàng Tiết Kiệm (GHTK Express)</option>
                  <option value="GHN">🚚 Giao Hàng Nhanh (GHN Express)</option>
                  <option value="VTP">🛡️ Viettel Post (Bưu Chính Viettel)</option>
                </select>
              </div>

              {/* GHTK Config */}
              <div className="p-3.5 rounded-xl bg-neutral-950 border border-emerald-900/40 space-y-2">
                <div className="font-bold text-emerald-400 flex items-center justify-between text-xs">
                  <span>⚡ Giao Hàng Tiết Kiệm (GHTK)</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.ghtkConfigured ? 'bg-emerald-500/15 text-emerald-300' : 'bg-neutral-800 text-neutral-400'}`}>
                    {carrierConfig.ghtkConfigured ? (carrierConfig.ghtkSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : (isEn ? 'Not Set' : 'Chưa cấu hình')}
                  </span>
                </div>
                <div>
                  <label className="text-[11px] text-neutral-400 block mb-1">API Token GHTK</label>
                  <input
                    type="password"
                    value={carrierConfig.ghtkToken || ''}
                    onChange={(e) => setCarrierConfig({ ...carrierConfig, ghtkToken: e.target.value })}
                    placeholder={isEn ? 'Enter API Token provided by GHTK...' : 'Nhập mã API Token cấp bởi GHTK...'}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 font-mono text-white outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* GHN Config */}
              <div className="p-3.5 rounded-xl bg-neutral-950 border border-orange-900/40 space-y-2">
                <div className="font-bold text-orange-400 flex items-center justify-between text-xs">
                  <span>🚚 Giao Hàng Nhanh (GHN Express)</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.ghnConfigured ? 'bg-emerald-500/15 text-emerald-300' : 'bg-neutral-800 text-neutral-400'}`}>
                    {carrierConfig.ghnConfigured ? (carrierConfig.ghnSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : (isEn ? 'Not Set' : 'Chưa cấu hình')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">API Token GHN</label>
                    <input
                      type="password"
                      value={carrierConfig.ghnToken || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, ghnToken: e.target.value })}
                      placeholder="API Token GHN..."
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 font-mono text-white outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">Shop ID</label>
                    <input
                      type="text"
                      value={carrierConfig.ghnShopId || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, ghnShopId: e.target.value })}
                      placeholder={isEn ? 'Shop ID...' : 'Mã cửa hàng (Shop ID)...'}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 font-mono text-white outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
              </div>

              {/* Viettel Post Config */}
              <div className="p-3.5 rounded-xl bg-neutral-950 border border-red-900/40 space-y-2">
                <div className="font-bold text-red-400 flex items-center justify-between text-xs">
                  <span>🛡️ Viettel Post (Bưu Chính Viettel)</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.vtpConfigured ? 'bg-emerald-500/15 text-emerald-300' : 'bg-neutral-800 text-neutral-400'}`}>
                    {carrierConfig.vtpConfigured ? (carrierConfig.vtpSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : (isEn ? 'Not Set' : 'Chưa cấu hình')}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'VTP Partner Token' : 'API Token Viettel Post'}</label>
                    <input
                      type="password"
                      value={carrierConfig.vtpToken || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, vtpToken: e.target.value })}
                      placeholder={isEn ? 'Enter Viettel Post Token...' : 'Nhập Partner Token Viettel Post...'}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 font-mono text-white outline-none focus:border-red-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'VTP Account (Optional)' : 'Tài Khoản VTP (Tùy chọn)'}</label>
                    <input
                      type="text"
                      value={carrierConfig.vtpUsername || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, vtpUsername: e.target.value })}
                      placeholder={isEn ? 'Viettel Post username...' : 'Tên đăng nhập Viettel Post...'}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-white outline-none focus:border-red-500"
                    />
                  </div>
                </div>
              </div>

              {/* Sender Warehouse & Webhook Secret */}
              <div className="p-3.5 rounded-xl bg-neutral-950 border border-indigo-900/40 space-y-2.5">
                <div className="font-bold text-indigo-300 flex items-center gap-1.5 text-xs">
                  <ShieldCheck className="w-4 h-4" />
                  <span>{isEn ? 'Sender Warehouse & Webhook Security' : 'Kho Lấy Hàng & Bảo Mật Webhook Hành Trình'}</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'Warehouse Contact Name' : 'Tên Kho / Người Gửi'}</label>
                    <input
                      type="text"
                      value={carrierConfig.senderName || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, senderName: e.target.value })}
                      placeholder="Pine Universal Mall Warehouse"
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-white outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'Warehouse Phone' : 'SĐT Kho Lấy Hàng'}</label>
                    <input
                      type="text"
                      value={carrierConfig.senderPhone || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, senderPhone: e.target.value })}
                      placeholder="09xxxxxxxx"
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 font-mono text-white outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'Pick Province' : 'Tỉnh / Thành Kho'}</label>
                    <input
                      type="text"
                      value={carrierConfig.senderProvince || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, senderProvince: e.target.value })}
                      placeholder={isEn ? 'Hanoi' : 'Hà Nội'}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-white outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'Pick District' : 'Quận / Huyện Kho'}</label>
                    <input
                      type="text"
                      value={carrierConfig.senderDistrict || ''}
                      onChange={(e) => setCarrierConfig({ ...carrierConfig, senderDistrict: e.target.value })}
                      placeholder={isEn ? 'Cau Giay' : 'Cầu Giấy'}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-white outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] text-neutral-400 block mb-1">{isEn ? 'Pickup Street Address' : 'Địa Chỉ Chi Tiết Kho Lấy Hàng'}</label>
                  <input
                    type="text"
                    value={carrierConfig.senderAddress || ''}
                    onChange={(e) => setCarrierConfig({ ...carrierConfig, senderAddress: e.target.value })}
                    placeholder={isEn ? 'Street address for courier pickup...' : 'Số nhà, đường để bưu tá đến lấy hàng...'}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 text-white outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-neutral-400 block mb-1">
                    {isEn ? 'Shipping Webhook Secret (Header: X-Shipping-Secret)' : 'Mã Bí Mật Webhook Vận Chuyển (Header: X-Shipping-Secret)'}
                  </label>
                  <input
                    type="password"
                    value={carrierConfig.webhookSecret || ''}
                    onChange={(e) => setCarrierConfig({ ...carrierConfig, webhookSecret: e.target.value })}
                    placeholder={isEn ? 'Shared secret for /api/webhooks/shipping/{carrier}...' : 'Chuỗi bí mật bảo vệ /api/webhooks/shipping/{carrier}...'}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-900 border border-neutral-800 font-mono text-white outline-none focus:border-indigo-500"
                  />
                  <p className="text-[10px] text-neutral-400 mt-1 font-mono break-words whitespace-normal leading-snug">
                    Webhook: https://universal-mall-shop.pages.dev/api/webhooks/shipping/{'{ghtk|ghn|vtp}'}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-neutral-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCarrierConfigOpen(false)}
                  className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-semibold text-xs transition-colors"
                >
                  {t?.glossary?.close || (isEn ? 'Close' : 'Đóng')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingCarrierConfig}
                  className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-emerald-600/20 transition-all"
                >
                  {isSavingCarrierConfig
                    ? (isEn ? 'Saving...' : 'Đang lưu...')
                    : (isEn ? 'Save Carrier Settings' : 'Lưu Cấu Hình Vận Chuyển')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shipping Live Tracking Modal */}
      {isTrackingModalOpen && (
        <ShippingTrackingModal
          isOpen={isTrackingModalOpen}
          onClose={() => setIsTrackingModalOpen(false)}
          initialShippingOrder={trackingModalOrder}
          trackingCode={selectedTrackingCode || viewingOrder?.trackingCode}
          orderId={viewingOrder?.id}
        />
      )}
    </div>
  );
};
