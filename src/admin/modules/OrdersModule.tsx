import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  RefreshCw,
  Eye,
  Copy,
  Check,
  DollarSign,
  Truck,
  Package,
  MapPin,
  Settings,
  ShieldCheck,
  AlertTriangle,
  Database,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { StatCard } from '../components/ui/StatCard';
import { FormModal } from '../components/ui/FormModal';
import { adminDataService } from '../services/adminDataService';
import { AdminOrderRecord, OrdersSyncMeta } from '../types/adminTypes';
import {
  shippingService,
  CarrierApiConfig,
  CarrierCode,
  ShippingOrderRecord,
} from '../../services/shippingService';
import { ShippingTrackingModal } from '../../components/shipping/ShippingTrackingModal';
import { useLanguage } from '../../context/LanguageContext';
import { OrdersRequestGuard } from './ordersFetchGuard';
import { formatOrdersSyncStatus } from '../utils/ordersSyncFormat';

interface OrdersModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

const CARRIER_PRESETS: Array<{ value: string; labelVi: string; labelEn: string }> = [
  { value: 'Giao Hàng Tiết Kiệm (GHTK)', labelVi: 'Giao Hàng Tiết Kiệm (GHTK)', labelEn: 'GHTK Express' },
  { value: 'Giao Hàng Nhanh (GHN)', labelVi: 'Giao Hàng Nhanh (GHN)', labelEn: 'GHN Express' },
  { value: 'Viettel Post', labelVi: 'Viettel Post', labelEn: 'Viettel Post' },
  { value: 'Shopee Xpress (SPX)', labelVi: 'Shopee Xpress (SPX)', labelEn: 'SPX Express' },
  { value: 'J&T Express', labelVi: 'J&T Express', labelEn: 'J&T Express' },
  { value: 'VNPost / Bưu Điện VN', labelVi: 'VNPost / Bưu Điện VN', labelEn: 'VNPost' },
  { value: 'Hỏa Tốc Grab / Ahamove', labelVi: 'Hỏa Tốc Grab / Ahamove', labelEn: 'Express Grab / Ahamove' },
  { value: 'Tự Giao Hàng', labelVi: 'Tự Giao Hàng', labelEn: 'Self Delivery' },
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
  const [shippingOpId, setShippingOpId] = useState('');
  const [expectedShippingStatus, setExpectedShippingStatus] = useState<string>('');
  const [shippingSubmitState, setShippingSubmitState] = useState<'idle' | 'submitting' | 'error' | 'unverified' | 'conflict'>('idle');
  const [shippingErrorMsg, setShippingErrorMsg] = useState<string | null>(null);
  const [shippingConflictOrder, setShippingConflictOrder] = useState<any | null>(null);
  const shippingInFlightRef = React.useRef(false);
  const pendingShippingOpByOrderRef = React.useRef<
    Map<
      string,
      {
        opId: string;
        unverified: boolean;
        carrier: string;
        trackingCode: string;
        status: string;
        note: string;
        expectedStatus: string;
      }
    >
  >(new Map());

  const [refundingOrder, setRefundingOrder] = useState<AdminOrderRecord | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundOpId, setRefundOpId] = useState('');
  const [refundSubmitState, setRefundSubmitState] = useState<'idle' | 'submitting' | 'error' | 'unverified'>('idle');
  const [refundErrorMsg, setRefundErrorMsg] = useState<string | null>(null);
  const refundInFlightRef = React.useRef(false);
  const pendingRefundOpByOrderRef = React.useRef<
    Map<string, { opId: string; unverified: boolean; reason: string }>
  >(new Map());
  const [selectedTrackingOrderId, setSelectedTrackingOrderId] = useState<string | null>(null);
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
    onShowToast(
      isEn ? 'Copied' : 'Đã sao chép',
      isEn ? `Code ${code} copied to clipboard.` : `Mã ${code} đã được sao chép.`,
      'info'
    );
  };

  const generateAdminOpId = (prefix: string) => {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  };

  const reloadAuthoritativeOrders = async () => {
    if (serverPageMode) {
      await fetchServerOrdersPage(serverPage, serverSearchQuery);
      return;
    }
    try {
      await adminDataService.fetchFromCloudflareKV();
    } catch {}
    applyOrderFilters();
  };

  const handleOpenRefundModal = (order: AdminOrderRecord) => {
    setRefundingOrder(order);
    const pending = pendingRefundOpByOrderRef.current.get(order.id);
    if (pending) {
      setRefundReason(pending.reason);
      setRefundOpId(pending.opId);
      setRefundSubmitState(pending.unverified ? 'unverified' : 'idle');
      setRefundErrorMsg(
        pending.unverified
          ? isEn
            ? 'Previous refund request is still awaiting D1 reconciliation. Please click Re-check from D1 before retrying.'
            : 'Lệnh hoàn tiền trước chưa nhận xác nhận từ D1. Vui lòng bấm Đối soát lại từ D1 trước khi gửi lại.'
          : null
      );
      return;
    }
    setRefundReason(
      isEn
        ? 'Verified buyer refund / Invalid or undeliverable item'
        : 'Mã thẻ không nạp được / Hoàn tiền theo xác minh quản trị'
    );
    setRefundOpId(generateAdminOpId('refop'));
    setRefundSubmitState('idle');
    setRefundErrorMsg(null);
  };

  const handleCloseRefundModal = () => {
    if (refundInFlightRef.current) return;
    setRefundingOrder(null);
    setRefundSubmitState('idle');
    setRefundErrorMsg(null);
  };

  const handleRefundConfirm = async () => {
    if (!refundingOrder || refundInFlightRef.current) return;
    const cleanReason = refundReason.trim();
    if (cleanReason.length < 3) {
      const msg = isEn ? 'Please enter a valid refund reason.' : 'Vui lòng nhập lý do hoàn tiền hợp lệ.';
      setRefundSubmitState('error');
      setRefundErrorMsg(msg);
      return;
    }

    const activeOpId = refundOpId || generateAdminOpId('refop');
    if (!refundOpId) setRefundOpId(activeOpId);
    pendingRefundOpByOrderRef.current.set(refundingOrder.id, {
      opId: activeOpId,
      unverified: true,
      reason: cleanReason,
    });

    refundInFlightRef.current = true;
    setRefundSubmitState('submitting');
    setRefundErrorMsg(null);
    try {
      const res = await adminDataService.refundOrderAuthoritative(refundingOrder.id, {
        reason: cleanReason,
        refundOpId: activeOpId,
      });

      if (res.ok) {
        pendingRefundOpByOrderRef.current.delete(refundingOrder.id);
        const refundedNum = Number(res.refundedAmount ?? refundingOrder.amount ?? 0);
        const targetBuyer = refundingOrder.buyerEmail || refundingOrder.buyerName;
        setRefundingOrder(null);
        setRefundSubmitState('idle');
        setRefundErrorMsg(null);
        onShowToast(
          isEn ? 'Refund Completed on D1' : 'Hoàn tiền thành công',
          isEn
            ? `Credited ${formatVnd(refundedNum)} to buyer wallet (${targetBuyer}).`
            : `Đã hoàn ${formatVnd(refundedNum)} vào ví cho ${targetBuyer}.`,
          'success'
        );
        await reloadAuthoritativeOrders();
        return;
      }

      if (res.unverified) {
        const msg = isEn
          ? 'Server/network returned an unconfirmed status. Order status was NOT changed locally — please click Re-check from D1 before retrying.'
          : 'Kết nối hoặc máy chủ chưa trả xác nhận hoàn tất. Trạng thái đơn CHƯA đổi tạm thời — vui lòng bấm Đối soát lại từ D1 trước khi thử lại.';
        setRefundSubmitState('unverified');
        setRefundErrorMsg(msg);
        return;
      }

      pendingRefundOpByOrderRef.current.delete(refundingOrder.id);
      const errMsg =
        res.error ||
        (isEn ? 'Server rejected refund; order remains unchanged.' : 'Máy chủ từ chối hoàn tiền; đơn hàng được giữ nguyên.');
      setRefundSubmitState('error');
      setRefundErrorMsg(errMsg);
      onShowToast(isEn ? 'Refund Failed' : 'Hoàn tiền thất bại', errMsg, 'error');
    } finally {
      refundInFlightRef.current = false;
    }
  };

  const handleRecheckRefund = async () => {
    if (!refundingOrder || !refundOpId || refundInFlightRef.current) return;
    refundInFlightRef.current = true;
    setRefundSubmitState('submitting');
    try {
      const check = await adminDataService.reconcileOrderRefund(refundingOrder.id, refundOpId);
      if (check.ok && check.committed) {
        pendingRefundOpByOrderRef.current.delete(refundingOrder.id);
        const refundedNum = Number(check.refundedAmount ?? refundingOrder.amount ?? 0);
        const targetBuyer = refundingOrder.buyerEmail || refundingOrder.buyerName;
        setRefundingOrder(null);
        setRefundSubmitState('idle');
        setRefundErrorMsg(null);
        onShowToast(
          isEn ? 'Refund Verified on D1' : 'Đối soát hoàn tiền thành công',
          isEn
            ? `Verified on D1: ${formatVnd(refundedNum)} credited once to ${targetBuyer}.`
            : `Đã xác nhận trên D1: hoàn ${formatVnd(refundedNum)} đúng 1 lần vào ví ${targetBuyer}.`,
          'success'
        );
        await reloadAuthoritativeOrders();
        return;
      }
      if (check.ok && !check.committed) {
        pendingRefundOpByOrderRef.current.delete(refundingOrder.id);
        setRefundSubmitState('error');
        setRefundErrorMsg(
          isEn
            ? 'Verified on D1: previous request did NOT commit. You may safely click Refund Now to retry.'
            : 'Đã đối soát D1: yêu cầu trước CHƯA ghi nhận. Bạn có thể bấm Hoàn tiền ngay để thực hiện lại an toàn.'
        );
        return;
      }
      setRefundSubmitState('unverified');
      setRefundErrorMsg(
        check.error ||
          (isEn ? 'Still unable to reach D1. Please try Re-check again.' : 'Chưa thể kết nối D1 để đối soát. Vui lòng thử lại.')
      );
    } finally {
      refundInFlightRef.current = false;
    }
  };

  const handleOpenShippingModal = (order: AdminOrderRecord) => {
    setShippingOrder(order);
    const pending = pendingShippingOpByOrderRef.current.get(order.id);
    if (pending) {
      setCarrierInput(pending.carrier);
      setTrackingCodeInput(pending.trackingCode);
      setShippingStatusInput(pending.status);
      setShippingNoteInput(pending.note);
      setShippingOpId(pending.opId);
      setExpectedShippingStatus(pending.expectedStatus);
      setShippingSubmitState(pending.unverified ? 'unverified' : 'idle');
      setShippingErrorMsg(
        pending.unverified
          ? isEn
            ? 'Previous tracking save is awaiting D1 confirmation. Your draft is preserved — click Re-check from D1.'
            : 'Lệnh lưu vận đơn trước chưa được D1 xác nhận. Dữ liệu nhập vẫn được giữ — vui lòng bấm Đối soát lại từ D1.'
          : null
      );
      setShippingConflictOrder(null);
      return;
    }
    setCarrierInput(order.carrier || 'Giao Hàng Tiết Kiệm (GHTK)');
    setTrackingCodeInput(order.trackingCode || '');
    setShippingStatusInput(order.status === 'PROCESSING' ? 'SHIPPING' : (order.status || 'SHIPPING'));
    setShippingNoteInput(order.shippingNote || '');
    setShippingOpId(generateAdminOpId('adship'));
    setExpectedShippingStatus(order.status || 'PROCESSING');
    setShippingSubmitState('idle');
    setShippingErrorMsg(null);
    setShippingConflictOrder(null);
  };

  const handleCloseShippingModal = () => {
    if (shippingInFlightRef.current) return;
    setShippingOrder(null);
    setShippingSubmitState('idle');
    setShippingErrorMsg(null);
    setShippingConflictOrder(null);
  };

  const handleSaveShipping = async () => {
    if (!shippingOrder || shippingInFlightRef.current) return;
    if (!trackingCodeInput.trim() && (shippingStatusInput === 'SHIPPING' || shippingStatusInput === 'DELIVERED')) {
      const warnMsg = isEn
        ? 'Tracking code is required when setting status to Shipping or Delivered.'
        : 'Vui lòng nhập Mã Vận Đơn từ hãng vận chuyển khi chuyển trạng thái Đang Giao Hàng hoặc Đã Giao.';
      setShippingSubmitState('error');
      setShippingErrorMsg(warnMsg);
      onShowToast(isEn ? 'Missing Tracking Code' : 'Thiếu mã vận đơn', warnMsg, 'warning' as any);
      return;
    }

    const activeShipOp = shippingOpId || generateAdminOpId('adship');
    if (!shippingOpId) setShippingOpId(activeShipOp);
    pendingShippingOpByOrderRef.current.set(shippingOrder.id, {
      opId: activeShipOp,
      unverified: true,
      carrier: carrierInput,
      trackingCode: trackingCodeInput.trim(),
      status: shippingStatusInput,
      note: shippingNoteInput.trim(),
      expectedStatus: expectedShippingStatus || shippingOrder.status,
    });

    shippingInFlightRef.current = true;
    setShippingSubmitState('submitting');
    setShippingErrorMsg(null);
    try {
      const res = await adminDataService.updateOrderShippingAuthoritative(shippingOrder.id, {
        carrier: carrierInput,
        trackingCode: trackingCodeInput.trim(),
        status: shippingStatusInput,
        shippingNote: shippingNoteInput.trim(),
        expectedStatus: expectedShippingStatus || shippingOrder.status,
        shippingOpId: activeShipOp,
      });

      if (res.ok) {
        pendingShippingOpByOrderRef.current.delete(shippingOrder.id);
        const codeLabel = trackingCodeInput.trim() || (isEn ? 'No waybill' : 'Chưa có mã');
        setShippingOrder(null);
        setShippingSubmitState('idle');
        setShippingErrorMsg(null);
        setShippingConflictOrder(null);
        onShowToast(
          isEn ? 'Tracking Updated on D1' : 'Cập nhật vận đơn thành công',
          isEn
            ? `Order #${shippingOrder.orderCode} updated: ${carrierInput} • ${codeLabel}`
            : `Đơn hàng #${shippingOrder.orderCode} đã được cập nhật: ${carrierInput} • ${codeLabel}`,
          'success'
        );
        await reloadAuthoritativeOrders();
        return;
      }

      if (res.conflict) {
        pendingShippingOpByOrderRef.current.delete(shippingOrder.id);
        setShippingSubmitState('conflict');
        setShippingConflictOrder(res.currentOrder || null);
        setShippingErrorMsg(
          res.error ||
            (isEn
              ? 'Carrier webhook already advanced this shipment to a newer status. Load latest state before editing.'
              : 'Webhook hãng vận chuyển đã cập nhật đơn sang trạng thái mới hơn. Vui lòng tải trạng thái mới nhất.')
        );
        return;
      }

      if (res.unverified) {
        setShippingSubmitState('unverified');
        setShippingErrorMsg(
          isEn
            ? 'Server/network did not confirm tracking save. Draft is preserved — click Re-check from D1.'
            : 'Máy chủ hoặc kết nối chưa xác nhận lưu vận đơn. Dữ liệu nhập vẫn được giữ nguyên — vui lòng bấm Đối soát lại từ D1.'
        );
        return;
      }

      pendingShippingOpByOrderRef.current.delete(shippingOrder.id);
      const errMsg =
        res.error ||
        (isEn
          ? 'Could not save tracking update on server; order status was NOT modified.'
          : 'Không thể lưu vận đơn lên máy chủ; trạng thái đơn được giữ nguyên.');
      setShippingSubmitState('error');
      setShippingErrorMsg(errMsg);
      onShowToast(isEn ? 'Update Failed' : 'Lỗi cập nhật vận đơn', errMsg, 'error');
    } finally {
      shippingInFlightRef.current = false;
    }
  };

  const handleReloadShippingState = async () => {
    if (!shippingOrder || shippingInFlightRef.current) return;
    const wasUnverified = shippingSubmitState === 'unverified';
    shippingInFlightRef.current = true;
    setShippingSubmitState('submitting');
    try {
      const rec = await adminDataService.reconcileOrderShipping(
        shippingOrder.id,
        shippingOpId || undefined
      );
      if (rec.ok && rec.order) {
        pendingShippingOpByOrderRef.current.delete(shippingOrder.id);
        const committedByOp = Boolean(rec.shippingOpReconciliation?.committed);
        const serverAdvanced =
          !wasUnverified ||
          Boolean(expectedShippingStatus && rec.order.status && rec.order.status !== expectedShippingStatus) ||
          Boolean(
            rec.order.trackingCode &&
              rec.order.trackingCode === trackingCodeInput.trim() &&
              rec.order.status === shippingStatusInput
          );

        if (wasUnverified && !committedByOp && !serverAdvanced) {
          // Preserve Admin's draft when D1 confirms the unverified request did NOT commit
          setExpectedShippingStatus(rec.order.status || expectedShippingStatus);
          setShippingSubmitState('idle');
          setShippingErrorMsg(null);
          setShippingConflictOrder(null);
          onShowToast(
            isEn ? 'Verified on D1 — Draft Preserved' : 'Đã đối soát D1 — Giữ nguyên dữ liệu nhập',
            isEn
              ? 'Previous tracking save did not commit on D1. Your entered tracking draft is preserved — click Save Tracking Update to retry safely.'
              : 'Lệnh lưu vận đơn trước chưa ghi vào D1. Dữ liệu bạn nhập vẫn được giữ nguyên — có thể bấm Lưu lại an toàn.',
            'info'
          );
          return;
        }

        setCarrierInput(rec.order.carrier || rec.order.shippingCarrier || carrierInput);
        setTrackingCodeInput(rec.order.trackingCode || '');
        setShippingStatusInput(rec.order.status || shippingStatusInput);
        setExpectedShippingStatus(rec.order.status || expectedShippingStatus);
        setShippingOpId(generateAdminOpId('adship'));
        setShippingSubmitState('idle');
        setShippingErrorMsg(null);
        setShippingConflictOrder(null);
        await reloadAuthoritativeOrders();
        onShowToast(
          committedByOp
            ? isEn
              ? 'Tracking Update Verified on D1'
              : 'Đã xác nhận vận đơn trên D1'
            : isEn
              ? 'Reloaded Latest D1 State'
              : 'Đã đồng bộ trạng thái D1',
          isEn
            ? `Order #${shippingOrder.orderCode} is currently ${rec.order.status}.`
            : `Đơn #${shippingOrder.orderCode} hiện có trạng thái ${rec.order.status}.`,
          committedByOp ? 'success' : 'info'
        );
        return;
      }
      setShippingSubmitState('unverified');
      setShippingErrorMsg(
        rec.error || (isEn ? 'Could not reload shipping state from D1.' : 'Chưa thể đọc lại trạng thái vận đơn từ D1.')
      );
    } finally {
      shippingInFlightRef.current = false;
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
    onShowToast(
      isEn ? 'Export Successful' : 'Xuất file thành công',
      isEn ? 'Order list CSV has been downloaded.' : 'Danh sách đơn hàng đã tải về.',
      'success'
    );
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
                      setSelectedTrackingOrderId(item.id);
                      setTrackingModalOrder(null);
                      setIsTrackingModalOpen(true);
                    }}
                    className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono font-bold hover:underline flex items-center gap-1 bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20"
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
          <div className="text-right space-y-0.5 tabular-nums">
            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white block tabular-nums">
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
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            {isPendingQr ? (
              <StatusBadge status="PENDING" label={isEn ? 'Pending' : 'Chờ TT'} size="sm" />
            ) : isFailed ? (
              <StatusBadge status="FAILED" size="sm" />
            ) : isUnknown ? (
              <span title={String((item as any).rawStatus || 'UNKNOWN')}>
                <StatusBadge status="UNKNOWN" size="sm" />
              </span>
            ) : isExpiredQr ? (
              <StatusBadge status="CANCELLED" size="sm" />
            ) : isManualProcessing ? (
              <StatusBadge status="PROCESSING" label={isEn ? 'Manual Delivery' : 'Chờ giao tay'} size="sm" />
            ) : (
              <StatusBadge status={item.status} size="sm" />
            )}

            <button
              type="button"
              onClick={() => void handleOpenViewOrder(item)}
              aria-label={isEn ? `View details for order ${item.orderCode}` : `Xem chi tiết đơn ${item.orderCode}`}
              title={isEn ? 'View order details' : 'Xem chi tiết đơn'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-800 dark:hover:text-violet-400 cursor-pointer shrink-0"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
            </button>

            {isPhys && (
              <button
                type="button"
                onClick={() => handleOpenShippingModal(item)}
                aria-label={isEn ? `Update shipping for order ${item.orderCode}` : `Cập nhật vận đơn cho đơn ${item.orderCode}`}
                title={isEn ? 'Update shipping & delivery' : 'Cập nhật vận đơn & giao hàng'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400 cursor-pointer shrink-0"
              >
                <Truck className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {!isPendingQr &&
              !['PENDING_PAYMENT', 'EXPIRED', 'FAILED', 'CANCELLED'].includes(String(pStatus || '').toUpperCase()) &&
              (item.status === 'COMPLETED' ||
              item.status === 'DELIVERED' ||
              item.status === 'PROCESSING' ||
              item.status === 'SHIPPING' ||
              item.status === 'DISPUTED' ||
              item.status === 'RETURNED' ||
              ((item as any).paymentStatus === 'PAID' &&
                item.status !== 'REFUNDED' &&
                item.status !== 'CANCELLED' &&
                item.status !== 'FAILED' &&
                item.status !== 'PENDING')) && (
              <button
                type="button"
                onClick={() => handleOpenRefundModal(item)}
                aria-label={isEn ? `Refund order ${item.orderCode}` : `Hoàn tiền đơn ${item.orderCode}`}
                title={isEn ? 'Refund order' : 'Hoàn tiền đơn hàng'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 cursor-pointer shrink-0"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const formattedSync = formatOrdersSyncStatus(syncMeta, language, {
    serverPageMode,
    serverTotal,
    serverPageError,
  });
  const advancedFilterCount = (methodFilter !== 'ALL' ? 1 : 0) + (serverPageMode ? 1 : 0);
  const hasAnyActiveFilter = typeFilter !== 'ALL' || statusFilter !== 'ALL' || methodFilter !== 'ALL';

  const handleToggleServerPageMode = () => {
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
  };

  return (
    <div className="space-y-3 animate-in fade-in duration-200">
      {/* Compact Business-Readable Sync Status Strip (Zero raw COMPLETE_EMPTY strings) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {formattedSync.tone === 'warning' ? (
            <div
              role="alert"
              title={formattedSync.diagnosticCode}
              className="flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-amber-700 dark:text-amber-300"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words whitespace-normal leading-snug">{formattedSync.label}</span>
            </div>
          ) : formattedSync.tone === 'info' ? (
            <div
              title={formattedSync.diagnosticCode}
              className="flex items-center gap-1.5 rounded-xl border border-indigo-500/35 bg-indigo-500/10 px-2.5 py-1 text-indigo-700 dark:text-indigo-300"
            >
              <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="break-words whitespace-normal leading-snug">{formattedSync.label}</span>
            </div>
          ) : (
            <span
              title={formattedSync.diagnosticCode}
              className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>{formattedSync.label}</span>
              <span aria-hidden="true">·</span>
              <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {lastOrdersSyncedAt
                  ? new Date(lastOrdersSyncedAt).toLocaleTimeString(isEn ? 'en-US' : 'vi-VN')
                  : '—'}
              </strong>
            </span>
          )}
        </div>
        {serverPageMode && (
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 border border-violet-500/30 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
            <Database className="h-3 w-3" aria-hidden="true" />
            <span>{isEn ? 'Full D1 Archive Mode' : 'Chế độ Kho D1 đầy đủ'}</span>
          </span>
        )}
      </div>

      {/* Compact KPI Row — keeps Orders table header well above y=320px at 1280×720 */}
      <div className="grid grid-cols-2 items-stretch gap-2.5 sm:grid-cols-3">
        <StatCard
          compact
          title={isEn ? 'Total Sales Revenue' : 'Tổng Doanh Thu Bán Hàng'}
          value={!hasInitialLoaded && isLoading ? '...' : formatVnd(totalRevenue)}
          icon={DollarSign}
          color="emerald"
          subtext={
            serverPageMode
              ? isEn
                ? `Completed & delivered · ${serverTotal} matching`
                : `Hoàn thành & đã giao · ${serverTotal} đơn`
              : isEn
                ? 'Completed & delivered'
                : 'Đơn hoàn thành & đã giao'
          }
        />
        <StatCard
          compact
          title={isEn ? 'Physical Orders' : 'Đơn Hàng Vật Lý'}
          value={!hasInitialLoaded && isLoading ? '...' : physicalOrdersCount}
          icon={Truck}
          color="violet"
          subtext={isEn ? 'Nationwide courier' : 'Giao vận toàn quốc'}
        />
        <div className="col-span-2 sm:col-span-1">
          <StatCard
            compact
            title={isEn ? 'In-Transit Orders' : 'Đơn Đang Vận Chuyển'}
            value={!hasInitialLoaded && isLoading ? '...' : shippingOrdersCount}
            icon={ShoppingCart}
            color="amber"
            subtext={isEn ? 'Out for delivery' : 'Đang trên đường giao'}
          />
        </div>
      </div>

      {/* Server Pagination Search & Pager Controls (when enabled) */}
      {serverPageMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 dark:border-violet-900/50 bg-violet-50/50 dark:bg-violet-950/20 px-3 py-2 text-xs">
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
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-violet-500"
            />
            <button
              type="submit"
              className="rounded-lg bg-violet-600 px-3 py-1 text-xs font-bold text-white hover:bg-violet-700 cursor-pointer"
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
              aria-label={isEn ? 'Previous archive page' : 'Trang kho trước'}
              title={isEn ? 'Previous page' : 'Trang trước'}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              {isEn ? `Page ${serverPage}/${serverTotalPages}` : `Trang ${serverPage}/${serverTotalPages}`}
            </span>
            <button
              type="button"
              disabled={serverPage >= serverTotalPages || isLoading}
              onClick={() => void fetchServerOrdersPage(Math.min(serverTotalPages, serverPage + 1), serverSearchQuery)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 disabled:opacity-40 cursor-pointer"
              aria-label={isEn ? 'Next archive page' : 'Trang kho sau'}
              title={isEn ? 'Next page' : 'Trang sau'}
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* DataTable — Primary Search + Type + Status + Collapsible Advanced Filters */}
      <DataTable
        data={orders}
        columns={columns}
        keyExtractor={(item) => item.id}
        isLoading={isLoading}
        searchPlaceholder={isEn ? 'Search order code, customer, phone, product...' : 'Tìm mã đơn, khách hàng, SĐT, sản phẩm...'}
        searchKeys={['orderCode', 'parentOrderCode', 'buyerName', 'buyerEmail', 'shippingName', 'shippingPhone', 'shippingAddress', 'productTitle', 'trackingCode']}
        onRefresh={handleManualRefresh}
        onExportCsv={handleExportCsv}
        errorMessage={serverPageError}
        onRetry={handleManualRefresh}
        hasActiveFilters={hasAnyActiveFilter}
        onClearFilters={() => {
          setTypeFilter('ALL');
          setStatusFilter('ALL');
          setMethodFilter('ALL');
        }}
        advancedFilterCount={advancedFilterCount}
        advancedFilters={
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="orders-payment-method-filter" className="font-semibold text-slate-600 dark:text-slate-300">
                {isEn ? 'Payment Method:' : 'Phương thức thanh toán:'}
              </label>
              <select
                id="orders-payment-method-filter"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white py-1.5 px-2.5 text-xs font-medium text-slate-700 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="ALL">{isEn ? 'All Methods' : 'Tất cả phương thức'}</option>
                <option value="GROUP_WALLET">{isEn ? 'Wallet / Core Group' : 'Nhóm Ví / Core'}</option>
                <option value="GROUP_VIETQR">{isEn ? 'QR / Bank Transfer Group' : 'Nhóm VietQR / Chuyển khoản'}</option>
                <option value="vietqr">VietQR (vietqr)</option>
                <option value="qr_sepay">QR SePay (qr_sepay)</option>
                <option value="momo_direct">MoMo Direct (momo_direct)</option>
                <option value="core">Core (core)</option>
                <option value="wallet">Wallet (wallet)</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleServerPageMode}
                aria-pressed={serverPageMode}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  serverPageMode
                    ? 'border-violet-500 bg-violet-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {serverPageMode
                    ? isEn ? 'Server Archive Mode (ON)' : 'Phân Trang Máy Chủ (ĐANG BẬT)'
                    : isEn ? 'Query Full D1 Archive' : 'Tra Cứu Kho D1 Đầy Đủ'}
                </span>
              </button>
              {hasAnyActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('ALL');
                    setStatusFilter('ALL');
                    setMethodFilter('ALL');
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isEn ? 'Reset filters' : 'Đặt lại bộ lọc'}
                </button>
              )}
            </div>
          </div>
        }
        actions={
          <button
            type="button"
            onClick={() => void handleOpenCarrierConfig()}
            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-semibold text-white border border-slate-700 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
            title={isEn ? 'Configure GHTK, GHN, Viettel Post API Tokens' : 'Cấu hình Token API GHTK, GHN, Viettel Post'}
          >
            <Settings className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{isEn ? 'Courier API' : 'API Vận Chuyển'}</span>
          </button>
        }
        filters={[
          {
            key: 'type',
            label: isEn ? 'Product Type' : 'Phân loại hàng',
            selectedValue: typeFilter,
            options: [
              { label: isEn ? 'All Types' : 'Tất cả loại hàng', value: 'ALL' },
              { label: isEn ? 'Physical Goods' : 'Hàng Vật Lý', value: 'PHYSICAL' },
              { label: isEn ? 'Digital Goods' : 'Hàng Kỹ Thuật Số', value: 'DIGITAL' },
            ],
            onChange: (val) => setTypeFilter(val as any),
          },
          {
            key: 'status',
            label: isEn ? 'Status' : 'Trạng thái',
            selectedValue: statusFilter,
            options: [
              { label: isEn ? 'All Status' : 'Tất cả trạng thái', value: 'ALL' },
              { label: isEn ? 'Completed' : 'Hoàn thành', value: 'COMPLETED' },
              { label: isEn ? 'Delivered' : 'Đã giao', value: 'DELIVERED' },
              { label: isEn ? 'Shipping' : 'Đang giao hàng', value: 'SHIPPING' },
              { label: isEn ? 'Processing' : 'Đang xử lý', value: 'PROCESSING' },
              { label: isEn ? 'Disputed' : 'Tranh chấp / Hoàn hàng', value: 'DISPUTED' },
              { label: isEn ? 'Returned' : 'Hoàn trả bưu kiện', value: 'RETURNED' },
              { label: isEn ? 'Pending Payment' : 'Chờ thanh toán', value: 'PENDING' },
              { label: isEn ? 'Cancelled / Expired' : 'Đã hủy / Hết hạn', value: 'CANCELLED' },
              { label: isEn ? 'Refunded' : 'Đã hoàn tiền', value: 'REFUNDED' },
              { label: isEn ? 'Failed' : 'Thất bại', value: 'FAILED' },
              { label: isEn ? 'Unknown' : 'Chưa xác định', value: 'UNKNOWN' },
            ],
            onChange: setStatusFilter,
          },
        ]}
      />

      {/* Modal Cập Nhật Vận Đơn & Trạng Thái Giao Hàng */}
      <FormModal
        isOpen={Boolean(shippingOrder)}
        onClose={handleCloseShippingModal}
        disableDismiss={shippingSubmitState === 'submitting'}
        title={isEn ? `Update Shipping Tracking #${shippingOrder?.orderCode}` : `Cập Nhật Vận Đơn #${shippingOrder?.orderCode}`}
        subtitle={isEn ? 'Set shipping carrier, tracking number and update order status on D1.' : 'Thiết lập đơn vị vận chuyển, mã vận đơn và cập nhật trạng thái đơn hàng trên D1.'}
        maxWidth="md"
      >
        {shippingOrder && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <p className="font-bold text-slate-800 dark:text-slate-200">
                {shippingOrder.shippingName || shippingOrder.buyerName} •{' '}
                {shippingOrder.shippingPhone || shippingOrder.buyerPhone || (isEn ? 'No phone' : 'Không có SĐT')}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                📍 {shippingOrder.shippingAddress || (isEn ? 'No shipping address provided' : 'Chưa cung cấp địa chỉ')}
              </p>
            </div>

            {shippingErrorMsg && (
              <div
                role="alert"
                className={`p-3 rounded-xl border text-xs space-y-2 ${
                  shippingSubmitState === 'conflict' || shippingSubmitState === 'unverified'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{shippingErrorMsg}</span>
                </div>
                {(shippingSubmitState === 'conflict' || shippingSubmitState === 'unverified') && (
                  <button
                    type="button"
                    onClick={() => void handleReloadShippingState()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>
                      {shippingSubmitState === 'conflict'
                        ? isEn ? 'Load Latest State from D1' : 'Tải Trạng Thái Mới Nhất Từ D1'
                        : isEn ? 'Re-check from D1' : 'Đối Soát Lại Từ D1'}
                    </span>
                  </button>
                )}
                {shippingConflictOrder?.status && (
                  <p className="text-[11px] font-mono">
                    {isEn ? 'Current D1 status:' : 'Trạng thái hiện tại trên D1:'}{' '}
                    <strong>{shippingConflictOrder.status}</strong>{' '}
                    {shippingConflictOrder.trackingCode ? `(${shippingConflictOrder.trackingCode})` : ''}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {isEn ? 'Shipping Carrier' : 'Đơn Vị Vận Chuyển'} <span className="text-rose-500">*</span>
              </label>
              <select
                value={carrierInput}
                onChange={(e) => setCarrierInput(e.target.value)}
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
              >
                {CARRIER_PRESETS.map((c) => (
                  <option key={c.value} value={c.value}>{isEn ? c.labelEn : c.labelVi}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {isEn ? 'Tracking Code (Waybill Number)' : 'Mã Vận Đơn (Tracking Code)'} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={trackingCodeInput}
                onChange={(e) => setTrackingCodeInput(e.target.value)}
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                placeholder={isEn ? 'e.g. GHTK-89234120, GHN-293810, VP123456VN...' : 'Ví dụ: GHTK-89234120, GHN-293810, VP123456VN...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {isEn ? 'Fulfillment Status' : 'Trạng Thái Đơn Hàng'}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'PROCESSING', label: isEn ? 'Preparing Order' : 'Đang Chuẩn Bị Hàng' },
                  { value: 'SHIPPING', label: isEn ? '🚚 In Transit (Shipping)' : '🚚 Đang Giao Hàng' },
                  { value: 'DELIVERED', label: isEn ? '✅ Delivered' : '✅ Đã Giao Thành Công' },
                  { value: 'CANCELLED', label: isEn ? '❌ Cancelled' : '❌ Đã Hủy Đơn' },
                ].map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                    onClick={() => setShippingStatusInput(st.value)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold transition-all text-left border cursor-pointer disabled:opacity-60 ${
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
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                onChange={(e) => setShippingNoteInput(e.target.value)}
                placeholder={isEn ? 'e.g. Fragile parcel, deliver after 6pm...' : 'Ví dụ: Khách hẹn giao sau 18h, kiện hàng dễ vỡ...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={shippingSubmitState === 'submitting'}
                onClick={handleCloseShippingModal}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer disabled:opacity-50"
              >
                {t?.glossary?.cancel || (isEn ? 'Cancel' : 'Hủy')}
              </button>
              <button
                type="button"
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                onClick={() => void handleSaveShipping()}
                className="rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>
                  {shippingSubmitState === 'submitting'
                    ? isEn ? 'Saving to D1...' : 'Đang lưu D1...'
                    : isEn ? 'Save Tracking Update' : 'Lưu Cập Nhật Vận Đơn'}
                </span>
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
              {!['PENDING_PAYMENT', 'EXPIRED', 'FAILED', 'CANCELLED'].includes(
                String((viewingOrder as any).paymentStatus || (viewingOrder as any).payment_status || '').toUpperCase()
              ) &&
                (viewingOrder.status === 'COMPLETED' ||
                viewingOrder.status === 'DELIVERED' ||
                viewingOrder.status === 'PROCESSING' ||
                viewingOrder.status === 'SHIPPING' ||
                viewingOrder.status === 'DISPUTED' ||
                viewingOrder.status === 'RETURNED' ||
                ((viewingOrder as any).paymentStatus === 'PAID' &&
                  viewingOrder.status !== 'REFUNDED' &&
                  viewingOrder.status !== 'CANCELLED' &&
                  viewingOrder.status !== 'FAILED' &&
                  viewingOrder.status !== 'PENDING')) && (
                <button
                  type="button"
                  onClick={() => {
                    const o = viewingOrder;
                    setViewingOrder(null);
                    handleOpenRefundModal(o);
                  }}
                  className="rounded-xl bg-rose-50 px-4 py-2 text-xs font-bold text-rose-600 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer"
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

      {/* Authoritative Server Refund Modal (Single Atomic D1 Batch + Lost-Response Reconciliation) */}
      <FormModal
        isOpen={Boolean(refundingOrder)}
        onClose={handleCloseRefundModal}
        disableDismiss={refundSubmitState === 'submitting'}
        title={isEn ? 'Confirm Order Refund' : 'Xác Nhận Hoàn Tiền Đơn Hàng'}
        subtitle={
          isEn
            ? `Atomic Cloudflare D1 wallet refund for order #${refundingOrder?.orderCode || ''}`
            : `Hoàn tiền nguyên tử trên Cloudflare D1 cho đơn #${refundingOrder?.orderCode || ''}`
        }
        maxWidth="md"
      >
        {refundingOrder && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                {isEn ? 'Refund ' : 'Hoàn lại '}
                <strong className="text-rose-600 dark:text-rose-400 font-mono text-sm">
                  {formatVnd(refundingOrder.amount || 0)}
                </strong>{' '}
                {isEn
                  ? `to buyer wallet of ${refundingOrder.buyerEmail || refundingOrder.buyerName}. Order status will change to REFUNDED only after D1 commits.`
                  : `vào ví của khách hàng ${refundingOrder.buyerEmail || refundingOrder.buyerName}. Đơn hàng chỉ chuyển sang REFUNDED sau khi D1 xác nhận thành công.`}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {isEn ? 'Source:' : 'Nguồn đơn:'}{' '}
                <strong>{(refundingOrder as any).orderSource || (String(refundingOrder.id).startsWith('sord_') ? 'MARKETPLACE' : 'PLATFORM')}</strong>
                {' • '}
                {isEn ? 'Payment:' : 'Kênh thanh toán:'} <strong>{refundingOrder.paymentMethod}</strong>
              </p>
            </div>

            {refundErrorMsg && (
              <div
                role="alert"
                className={`p-3 rounded-xl border space-y-2 ${
                  refundSubmitState === 'unverified'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{refundErrorMsg}</span>
                </div>
                {refundSubmitState === 'unverified' && (
                  <button
                    type="button"
                    onClick={() => void handleRecheckRefund()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Re-check from D1' : 'Đối Soát Lại Từ D1'}</span>
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {isEn ? 'Refund Reason (Audit Log)' : 'Lý Do Hoàn Tiền (Lưu Nhật Ký Kiểm Toán)'}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={refundReason}
                disabled={refundSubmitState === 'submitting' || refundSubmitState === 'unverified'}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder={isEn ? 'Enter reason for refund...' : 'Nhập lý do hoàn tiền...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-rose-500 disabled:opacity-60"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={refundSubmitState === 'submitting'}
                onClick={handleCloseRefundModal}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer disabled:opacity-50"
              >
                {t?.glossary?.cancel || (isEn ? 'Cancel' : 'Hủy')}
              </button>
              <button
                type="button"
                disabled={refundSubmitState === 'submitting' || refundSubmitState === 'unverified'}
                onClick={() => void handleRefundConfirm()}
                className="rounded-xl bg-rose-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-rose-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refundSubmitState === 'submitting' ? 'animate-spin' : ''}`} />
                <span>
                  {refundSubmitState === 'submitting'
                    ? isEn ? 'Processing on D1...' : 'Đang xử lý trên D1...'
                    : isEn ? 'Refund Now' : 'Hoàn tiền ngay'}
                </span>
              </button>
            </div>
          </div>
        )}
      </FormModal>

      {/* Carrier API Configuration Modal — Native <dialog> Top Layer via FormModal */}
      <FormModal
        isOpen={isCarrierConfigOpen}
        onClose={() => setIsCarrierConfigOpen(false)}
        title={isEn ? 'Automated Shipping Carrier API (GHTK · GHN · VTP)' : 'Cấu Hình API Vận Chuyển (GHTK · GHN · Viettel Post)'}
        subtitle={isEn ? 'Auto sync, rate calculation, and waybill generation on checkout.' : 'Tự động kết nối, tính cước và sinh mã vận đơn khi khách đặt hàng'}
        maxWidth="lg"
      >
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
          className="space-y-4 text-xs"
        >
          {isLoadingCarrierConfig && (
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-600 dark:text-indigo-300 flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              <span>{isEn ? 'Loading encrypted carrier config from Cloudflare D1...' : 'Đang tải cấu hình mã hóa từ Cloudflare D1...'}</span>
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-slate-900 dark:text-white block">{isEn ? 'Operational Mode (API Mode)' : 'Môi Trường Vận Hành (API Mode)'}</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">{isEn ? 'Choose postal gateway environment (tokens stored AES-256-GCM in D1)' : 'Chọn chế độ kết nối bưu chính (token mã hóa AES-256-GCM trên D1)'}</span>
            </div>
            <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-slate-900 p-1 rounded-lg border border-slate-300 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setCarrierConfig({ ...carrierConfig, mode: 'sandbox' })}
                className={`px-3 py-1 rounded-md font-semibold text-[11px] transition-colors cursor-pointer ${
                  carrierConfig.mode === 'sandbox'
                    ? 'bg-amber-500 text-neutral-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Sandbox
              </button>
              <button
                type="button"
                onClick={() => setCarrierConfig({ ...carrierConfig, mode: 'production' })}
                className={`px-3 py-1 rounded-md font-semibold text-[11px] transition-colors cursor-pointer ${
                  carrierConfig.mode === 'production'
                    ? 'bg-emerald-500 text-neutral-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Production
              </button>
            </div>
          </div>

          {/* Hãng mặc định */}
          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{isEn ? 'Default Carrier' : 'Đơn Vị Vận Chuyển Mặc Định'}</label>
            <select
              value={carrierConfig.defaultCarrier}
              onChange={(e) => setCarrierConfig({ ...carrierConfig, defaultCarrier: e.target.value as CarrierCode })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
            >
              <option value="GHTK">Giao Hàng Tiết Kiệm (GHTK Express)</option>
              <option value="GHN">Giao Hàng Nhanh (GHN Express)</option>
              <option value="VTP">Viettel Post (Bưu Chính Viettel)</option>
            </select>
          </div>

          {/* GHTK Config */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-emerald-500/25 space-y-2">
            <div className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center justify-between text-xs">
              <span>Giao Hàng Tiết Kiệm (GHTK)</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.ghtkConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                {carrierConfig.ghtkConfigured ? (carrierConfig.ghtkSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : (isEn ? 'Not Set' : 'Chưa cấu hình')}
              </span>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">API Token GHTK</label>
              <input
                type="password"
                autoComplete="off"
                value={carrierConfig.ghtkToken || ''}
                onChange={(e) => setCarrierConfig({ ...carrierConfig, ghtkToken: e.target.value })}
                placeholder={isEn ? 'Enter API Token provided by GHTK...' : 'Nhập mã API Token cấp bởi GHTK...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* GHN Config */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-orange-500/25 space-y-2">
            <div className="font-bold text-orange-600 dark:text-orange-400 flex items-center justify-between text-xs">
              <span>Giao Hàng Nhanh (GHN Express)</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.ghnConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                {carrierConfig.ghnConfigured ? (carrierConfig.ghnSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : (isEn ? 'Not Set' : 'Chưa cấu hình')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">API Token GHN</label>
                <input
                  type="password"
                  autoComplete="off"
                  value={carrierConfig.ghnToken || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, ghnToken: e.target.value })}
                  placeholder="API Token GHN..."
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Shop ID</label>
                <input
                  type="text"
                  value={carrierConfig.ghnShopId || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, ghnShopId: e.target.value })}
                  placeholder={isEn ? 'Shop ID...' : 'Mã cửa hàng (Shop ID)...'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Viettel Post Config */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-rose-500/25 space-y-2">
            <div className="font-bold text-rose-600 dark:text-rose-400 flex items-center justify-between text-xs">
              <span>Viettel Post (Bưu Chính Viettel)</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.vtpConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                {carrierConfig.vtpConfigured ? (carrierConfig.vtpSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : (isEn ? 'Not Set' : 'Chưa cấu hình')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'VTP Partner Token' : 'API Token Viettel Post'}</label>
                <input
                  type="password"
                  autoComplete="off"
                  value={carrierConfig.vtpToken || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, vtpToken: e.target.value })}
                  placeholder={isEn ? 'Enter Viettel Post Token...' : 'Nhập Partner Token Viettel Post...'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'VTP Account (Optional)' : 'Tài Khoản VTP (Tùy chọn)'}</label>
                <input
                  type="text"
                  value={carrierConfig.vtpUsername || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, vtpUsername: e.target.value })}
                  placeholder={isEn ? 'Viettel Post username...' : 'Tên đăng nhập Viettel Post...'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-rose-500"
                />
              </div>
            </div>
          </div>

          {/* Sender Warehouse & Webhook Secret */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-violet-500/25 space-y-2.5">
            <div className="font-bold text-violet-600 dark:text-violet-300 flex items-center gap-1.5 text-xs">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>{isEn ? 'Sender Warehouse & Webhook Security' : 'Kho Lấy Hàng & Bảo Mật Webhook Hành Trình'}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'Warehouse Contact Name' : 'Tên Kho / Người Gửi'}</label>
                <input
                  type="text"
                  value={carrierConfig.senderName || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderName: e.target.value })}
                  placeholder="Pine Universal Mall Warehouse"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'Warehouse Phone' : 'SĐT Kho Lấy Hàng'}</label>
                <input
                  type="text"
                  value={carrierConfig.senderPhone || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderPhone: e.target.value })}
                  placeholder="09xxxxxxxx"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'Pick Province' : 'Tỉnh / Thành Kho'}</label>
                <input
                  type="text"
                  value={carrierConfig.senderProvince || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderProvince: e.target.value })}
                  placeholder={isEn ? 'Hanoi' : 'Hà Nội'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'Pick District' : 'Quận / Huyện Kho'}</label>
                <input
                  type="text"
                  value={carrierConfig.senderDistrict || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderDistrict: e.target.value })}
                  placeholder={isEn ? 'Cau Giay' : 'Cầu Giấy'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{isEn ? 'Pickup Street Address' : 'Địa Chỉ Chi Tiết Kho Lấy Hàng'}</label>
              <input
                type="text"
                value={carrierConfig.senderAddress || ''}
                onChange={(e) => setCarrierConfig({ ...carrierConfig, senderAddress: e.target.value })}
                placeholder={isEn ? 'Street address for courier pickup...' : 'Số nhà, đường để bưu tá đến lấy hàng...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                {isEn ? 'Shipping Webhook Secret (Header: X-Shipping-Secret)' : 'Mã Bí Mật Webhook Vận Chuyển (Header: X-Shipping-Secret)'}
              </label>
              <input
                type="password"
                autoComplete="off"
                value={carrierConfig.webhookSecret || ''}
                onChange={(e) => setCarrierConfig({ ...carrierConfig, webhookSecret: e.target.value })}
                placeholder={isEn ? 'Shared secret for /api/webhooks/shipping/{carrier}...' : 'Chuỗi bí mật bảo vệ /api/webhooks/shipping/{carrier}...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-violet-500"
              />
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-mono break-words whitespace-normal leading-snug">
                Webhook: https://universal-mall-shop.pages.dev/api/webhooks/shipping/{'{ghtk|ghn|vtp}'}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsCarrierConfigOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
            >
              {t?.glossary?.close || (isEn ? 'Close' : 'Đóng')}
            </button>
            <button
              type="submit"
              disabled={isSavingCarrierConfig}
              className="px-6 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
            >
              {isSavingCarrierConfig
                ? (isEn ? 'Saving...' : 'Đang lưu...')
                : (isEn ? 'Save Carrier Settings' : 'Lưu Cấu Hình Vận Chuyển')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Shipping Live Tracking Modal */}
      {isTrackingModalOpen && (
        <ShippingTrackingModal
          isOpen={isTrackingModalOpen}
          onClose={() => {
            setIsTrackingModalOpen(false);
            setSelectedTrackingOrderId(null);
          }}
          initialShippingOrder={trackingModalOrder}
          trackingCode={selectedTrackingCode || viewingOrder?.trackingCode}
          orderId={selectedTrackingOrderId || viewingOrder?.id}
        />
      )}
    </div>
  );
};
