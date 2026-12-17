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
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { OrdersRequestGuard } from './ordersFetchGuard';
import { formatOrdersSyncStatus } from '../utils/ordersSyncFormat';

interface OrdersModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

const CARRIER_PRESETS: Array<{ value: string; labelKey: string }> = [
  { value: 'GHTK', labelKey: 'admCommExt.ordCarrierGhtk' },
  { value: 'GHN', labelKey: 'admCommExt.ordCarrierGhn' },
  { value: 'Viettel Post', labelKey: 'admCommExt.ordCarrierVtp' },
  { value: 'SPX', labelKey: 'admCommExt.ordCarrierSpx' },
  { value: 'J&T Express', labelKey: 'admCommExt.ordCarrierJt' },
  { value: 'VNPost', labelKey: 'admCommExt.ordCarrierVnpost' },
  { value: 'Grab / Ahamove', labelKey: 'admCommExt.ordCarrierGrab' },
  { value: 'SELF_DELIVERY', labelKey: 'admCommExt.ordCarrierSelf' },
];

export const OrdersModule: React.FC<OrdersModuleProps> = ({ onShowToast }) => {
  const { language, formatCurrency, formatDateTime, t } = useLanguage();
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PHYSICAL' | 'DIGITAL'>('ALL');
  const [viewingOrder, setViewingOrder] = useState<AdminOrderRecord | null>(null);
  const [shippingOrder, setShippingOrder] = useState<AdminOrderRecord | null>(null);
  const [carrierInput, setCarrierInput] = useState('GHTK');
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
          t('admCommExt.ordPageRefreshedTitle'),
          t('admCommExt.ordPageRefreshedDesc'),
          'success'
        );
        return;
      }
      await adminDataService.fetchFromCloudflareKV();
      applyOrderFilters();
      const st = adminDataService.getOrdersSyncStatus().meta;
      if (st.state === 'PARTIAL_ERROR' || st.state === 'TOTAL_ERROR') {
        onShowToast(
          t('admCommExt.ordSyncIncompleteTitle'),
          t('admCommExt.ordSyncIncompleteDesc', { detail: st.errors.join('; ') || st.state }),
          'error'
        );
      } else {
        onShowToast(
          t('admCommExt.ordRefreshedTitle'),
          t('admCommExt.ordRefreshedDesc'),
          'success'
        );
      }
    } catch {
      onShowToast(
        t('admCommExt.ordSyncFailedTitle'),
        t('admCommExt.ordSyncFailedDesc'),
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
      t('admCommExt.commonCopied'),
      t('admCommExt.ordCopiedCodeDesc', { code }),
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
          ? t('admCommExt.ordRefundPendingUnverified')
          : null
      );
      return;
    }
    setRefundReason(t('admCommExt.ordRefundDefaultReason'));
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
      const msg = t('admCommExt.ordRefundReasonInvalid');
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
          t('admCommExt.ordRefundDoneTitle'),
          t('admCommExt.ordRefundDoneDesc', { amount: formatVnd(refundedNum), buyer: targetBuyer }),
          'success'
        );
        await reloadAuthoritativeOrders();
        return;
      }

      if (res.unverified) {
        const msg = t('admCommExt.ordRefundUnverifiedErr');
        setRefundSubmitState('unverified');
        setRefundErrorMsg(msg);
        return;
      }

      pendingRefundOpByOrderRef.current.delete(refundingOrder.id);
      const errMsg = res.error || t('admCommExt.ordRefundRejectedErr');
      setRefundSubmitState('error');
      setRefundErrorMsg(errMsg);
      onShowToast(t('admCommExt.ordRefundFailTitle'), errMsg, 'error');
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
          t('admCommExt.ordRefundVerifiedTitle'),
          t('admCommExt.ordRefundVerifiedDesc', { amount: formatVnd(refundedNum), buyer: targetBuyer }),
          'success'
        );
        await reloadAuthoritativeOrders();
        return;
      }
      if (check.ok && !check.committed) {
        pendingRefundOpByOrderRef.current.delete(refundingOrder.id);
        setRefundSubmitState('error');
        setRefundErrorMsg(t('admCommExt.ordRefundNotCommittedErr'));
        return;
      }
      setRefundSubmitState('unverified');
      setRefundErrorMsg(check.error || t('admCommExt.ordRefundRecheckErr'));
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
          ? t('admCommExt.ordShipPendingUnverified')
          : null
      );
      setShippingConflictOrder(null);
      return;
    }
    setCarrierInput(order.carrier || 'GHTK');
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
      const warnMsg = t('admCommExt.ordShipMissingCodeErr');
      setShippingSubmitState('error');
      setShippingErrorMsg(warnMsg);
      onShowToast(t('admCommExt.ordShipMissingCodeTitle'), warnMsg, 'warning' as any);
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
        const codeLabel = trackingCodeInput.trim() || t('admCommExt.ordShipNoWaybill');
        setShippingOrder(null);
        setShippingSubmitState('idle');
        setShippingErrorMsg(null);
        setShippingConflictOrder(null);
        onShowToast(
          t('admCommExt.ordShipUpdatedTitle'),
          t('admCommExt.ordShipUpdatedDesc', { code: shippingOrder.orderCode, carrier: carrierInput, waybill: codeLabel }),
          'success'
        );
        await reloadAuthoritativeOrders();
        return;
      }

      if (res.conflict) {
        pendingShippingOpByOrderRef.current.delete(shippingOrder.id);
        setShippingSubmitState('conflict');
        setShippingConflictOrder(res.currentOrder || null);
        setShippingErrorMsg(res.error || t('admCommExt.ordShipConflictErr'));
        return;
      }

      if (res.unverified) {
        setShippingSubmitState('unverified');
        setShippingErrorMsg(t('admCommExt.ordShipUnverifiedErr'));
        return;
      }

      pendingShippingOpByOrderRef.current.delete(shippingOrder.id);
      const errMsg = res.error || t('admCommExt.ordShipSaveErr');
      setShippingSubmitState('error');
      setShippingErrorMsg(errMsg);
      onShowToast(t('admCommExt.ordShipUpdateFailTitle'), errMsg, 'error');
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
            t('admCommExt.ordShipVerifiedDraftTitle'),
            t('admCommExt.ordShipVerifiedDraftDesc'),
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
          committedByOp ? t('admCommExt.ordShipVerifiedD1Title') : t('admCommExt.ordShipReloadedD1Title'),
          t('admCommExt.ordShipCurrentStatusDesc', { code: shippingOrder.orderCode, status: rec.order.status }),
          committedByOp ? 'success' : 'info'
        );
        return;
      }
      setShippingSubmitState('unverified');
      setShippingErrorMsg(rec.error || t('admCommExt.ordShipReloadErr'));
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
      t('admCommExt.ordExportOkTitle'),
      t('admCommExt.ordExportOkDesc'),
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
      header: t('admCommExt.ordColCodeType'),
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
                  <Truck className="w-2.5 h-2.5" /> {t('admCommExt.commonPhysical')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[9px] font-bold bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                  <Package className="w-2.5 h-2.5" /> {t('admCommExt.commonDigital')}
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
      header: t('admCommExt.ordColCustomer'),
      width: '24%',
      render: (item) => {
        const isPhys = item.orderType === 'PHYSICAL' || (item as any).order_type === 'physical' || Boolean(item.shippingAddress);
        const displayName = item.shippingName || item.buyerName || item.buyerEmail || t('admCommExt.commonCustomer');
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
      header: t('admCommExt.ordColProduct'),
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
                {t('admCommExt.ordVariantPrefix')}: {item.variantName}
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
                    title={t('admCommExt.ordTrackShipmentTitle')}
                  >
                    <Truck className="w-3 h-3 shrink-0" />
                    <span className="font-bold">{item.carrier || 'GHTK'}:</span>
                    <span className="break-all whitespace-normal">{item.trackingCode}</span>
                  </button>
                </div>
              ) : (
                <p className="text-[10px] text-amber-500 italic">
                  {t('admCommExt.ordNoTrackingCode')}
                </p>
              )
            ) : (
              <p className="text-[10px] text-slate-400 font-mono">
                {t('admCommExt.ordAutoDeliveryCodes', { count: item.deliveredCodes?.length || 1 })}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'amount',
      header: t('admCommExt.ordColAmount'),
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
                  : t('admCommExt.ordMethodMemberWallet');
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
      header: t('admCommExt.ordColStatusActions'),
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
              <StatusBadge status="PENDING" label={t('admCommExt.ordBadgePending')} size="sm" />
            ) : isFailed ? (
              <StatusBadge status="FAILED" size="sm" />
            ) : isUnknown ? (
              <span title={String((item as any).rawStatus || 'UNKNOWN')}>
                <StatusBadge status="UNKNOWN" size="sm" />
              </span>
            ) : isExpiredQr ? (
              <StatusBadge status="CANCELLED" size="sm" />
            ) : isManualProcessing ? (
              <StatusBadge status="PROCESSING" label={t('admCommExt.ordBadgeManualDelivery')} size="sm" />
            ) : (
              <StatusBadge status={item.status} size="sm" />
            )}

            <button
              type="button"
              onClick={() => void handleOpenViewOrder(item)}
              aria-label={t('admCommExt.ordAriaViewOrder', { code: item.orderCode })}
              title={t('admCommExt.ordViewOrderTitle')}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-violet-600 dark:hover:bg-slate-800 dark:hover:text-violet-400 cursor-pointer shrink-0"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
            </button>

            {isPhys && (
              <button
                type="button"
                onClick={() => handleOpenShippingModal(item)}
                aria-label={t('admCommExt.ordAriaUpdateShip', { code: item.orderCode })}
                title={t('admCommExt.ordUpdateShipTitle')}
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
                aria-label={t('admCommExt.ordAriaRefundOrder', { code: item.orderCode })}
                title={t('admCommExt.ordRefundOrderTitle')}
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
                  ? new Date(lastOrdersSyncedAt).toLocaleTimeString(getStorefrontLocaleTag(language))
                  : '—'}
              </strong>
            </span>
          )}
        </div>
        {serverPageMode && (
          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 border border-violet-500/30 px-2 py-0.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
            <Database className="h-3 w-3" aria-hidden="true" />
            <span>{t('admCommExt.ordArchiveBadge')}</span>
          </span>
        )}
      </div>

      {/* Compact KPI Row — keeps Orders table header well above y=320px at 1280×720 */}
      <div className="grid grid-cols-2 items-stretch gap-2.5 sm:grid-cols-3">
        <StatCard
          compact
          title={t('admCommExt.ordKpiRevTitle')}
          value={!hasInitialLoaded && isLoading ? '...' : formatVnd(totalRevenue)}
          icon={DollarSign}
          color="emerald"
          subtext={
            serverPageMode
              ? t('admCommExt.ordKpiRevSubArchive', { total: serverTotal })
              : t('admCommExt.ordKpiRevSubLocal')
          }
        />
        <StatCard
          compact
          title={t('admCommExt.ordKpiPhysicalTitle')}
          value={!hasInitialLoaded && isLoading ? '...' : physicalOrdersCount}
          icon={Truck}
          color="violet"
          subtext={t('admCommExt.ordKpiPhysicalSub')}
        />
        <div className="col-span-2 sm:col-span-1">
          <StatCard
            compact
            title={t('admCommExt.ordKpiTransitTitle')}
            value={!hasInitialLoaded && isLoading ? '...' : shippingOrdersCount}
            icon={ShoppingCart}
            color="amber"
            subtext={t('admCommExt.ordKpiTransitSub')}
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
              placeholder={t('admCommExt.ordArchiveSearchPlaceholder')}
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-violet-500"
            />
            <button
              type="submit"
              className="rounded-lg bg-violet-600 px-3 py-1 text-xs font-bold text-white hover:bg-violet-700 cursor-pointer"
            >
              {t('admCommExt.ordSearchD1Btn')}
            </button>
          </form>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={serverPage <= 1 || isLoading}
              onClick={() => void fetchServerOrdersPage(Math.max(1, serverPage - 1), serverSearchQuery)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 disabled:opacity-40 cursor-pointer"
              aria-label={t('admCommExt.ordPrevPageAria')}
              title={t('admCommExt.ordPrevPageTitle')}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-300">
              {t('admCommExt.ordPageIndicator', { page: serverPage, totalPages: serverTotalPages })}
            </span>
            <button
              type="button"
              disabled={serverPage >= serverTotalPages || isLoading}
              onClick={() => void fetchServerOrdersPage(Math.min(serverTotalPages, serverPage + 1), serverSearchQuery)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 disabled:opacity-40 cursor-pointer"
              aria-label={t('admCommExt.ordNextPageAria')}
              title={t('admCommExt.ordNextPageTitle')}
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
        searchPlaceholder={t('admCommExt.ordSearchPlaceholder')}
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
                {t('admCommExt.ordFilterPaymentLabel')}
              </label>
              <select
                id="orders-payment-method-filter"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white py-1.5 px-2.5 text-xs font-medium text-slate-700 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="ALL">{t('admCommExt.ordFilterAllMethods')}</option>
                <option value="GROUP_WALLET">{t('admCommExt.ordFilterWalletGroup')}</option>
                <option value="GROUP_VIETQR">{t('admCommExt.ordFilterQrGroup')}</option>
                <option value="vietqr">VietQR (vietqr)</option>
                <option value="qr_sepay">QR SePay (qr_sepay)</option>
                <option value="momo_direct">MoMo Direct (momo_direct)</option>
                <option value="core">Core (core)</option>
                <option value="wallet">{t('admCommExt.ordFilterMethodWallet')}</option>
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
                    ? t('admCommExt.ordArchiveModeOn')
                    : t('admCommExt.ordArchiveModeOff')}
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
                  {t('admCommExt.ordResetFiltersBtn')}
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
            title={t('admCommExt.ordCourierApiTitle')}
          >
            <Settings className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{t('admCommExt.ordCourierApiBtn')}</span>
          </button>
        }
        filters={[
          {
            key: 'type',
            label: t('admCommExt.ordFilterTypeLabel'),
            selectedValue: typeFilter,
            options: [
              { label: t('admCommExt.ordFilterAllTypes'), value: 'ALL' },
              { label: t('admCommExt.ordFilterPhysical'), value: 'PHYSICAL' },
              { label: t('admCommExt.ordFilterDigital'), value: 'DIGITAL' },
            ],
            onChange: (val) => setTypeFilter(val as any),
          },
          {
            key: 'status',
            label: t('admCommExt.commonStatus'),
            selectedValue: statusFilter,
            options: [
              { label: t('admCommExt.commonAllStatus'), value: 'ALL' },
              { label: t('admCommExt.ordStatusCompleted'), value: 'COMPLETED' },
              { label: t('admCommExt.ordStatusDelivered'), value: 'DELIVERED' },
              { label: t('admCommExt.ordStatusShipping'), value: 'SHIPPING' },
              { label: t('admCommExt.ordStatusProcessing'), value: 'PROCESSING' },
              { label: t('admCommExt.ordStatusDisputed'), value: 'DISPUTED' },
              { label: t('admCommExt.ordStatusReturned'), value: 'RETURNED' },
              { label: t('admCommExt.ordStatusPending'), value: 'PENDING' },
              { label: t('admCommExt.ordStatusCancelled'), value: 'CANCELLED' },
              { label: t('admCommExt.ordStatusRefunded'), value: 'REFUNDED' },
              { label: t('admCommExt.ordStatusFailed'), value: 'FAILED' },
              { label: t('admCommExt.ordStatusUnknown'), value: 'UNKNOWN' },
            ],
            onChange: setStatusFilter,
          },
        ]}
      />

      {/* Modal: Update Tracking Number & Shipping Status */}
      <FormModal
        isOpen={Boolean(shippingOrder)}
        onClose={handleCloseShippingModal}
        disableDismiss={shippingSubmitState === 'submitting'}
        title={t('admCommExt.ordShipModalTitle', { code: shippingOrder?.orderCode || '' })}
        subtitle={t('admCommExt.ordShipModalSub')}
        maxWidth="md"
      >
        {shippingOrder && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <p className="font-bold text-slate-800 dark:text-slate-200">
                {shippingOrder.shippingName || shippingOrder.buyerName} •{' '}
                {shippingOrder.shippingPhone || shippingOrder.buyerPhone || t('admCommExt.ordNoPhone')}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                📍 {shippingOrder.shippingAddress || t('admCommExt.ordNoAddress')}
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
                        ? t('admCommExt.ordLoadLatestD1Btn')
                        : t('admCommExt.ordRecheckD1Btn')}
                    </span>
                  </button>
                )}
                {shippingConflictOrder?.status && (
                  <p className="text-[11px] font-mono">
                    {t('admCommExt.ordCurrentD1StatusLabel')}{' '}
                    <strong>{shippingConflictOrder.status}</strong>{' '}
                    {shippingConflictOrder.trackingCode ? `(${shippingConflictOrder.trackingCode})` : ''}
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admCommExt.ordFieldCarrierLabel')} <span className="text-rose-500">*</span>
              </label>
              <select
                value={carrierInput}
                onChange={(e) => setCarrierInput(e.target.value)}
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
              >
                {carrierInput && !CARRIER_PRESETS.some((c) => c.value === carrierInput) && (
                  <option value={carrierInput}>{carrierInput}</option>
                )}
                {CARRIER_PRESETS.map((c) => (
                  <option key={c.value} value={c.value}>{t(c.labelKey)}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admCommExt.ordFieldTrackingLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={trackingCodeInput}
                onChange={(e) => setTrackingCodeInput(e.target.value)}
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                placeholder={t('admCommExt.ordFieldTrackingPlaceholder')}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-500 disabled:opacity-60"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admCommExt.ordFieldShipStatusLabel')}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'PROCESSING', label: t('admCommExt.ordShipStProcessing') },
                  { value: 'SHIPPING', label: t('admCommExt.ordShipStShipping') },
                  { value: 'DELIVERED', label: t('admCommExt.ordShipStDelivered') },
                  { value: 'CANCELLED', label: t('admCommExt.ordShipStCancelled') },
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
                {t('admCommExt.ordFieldShipNoteLabel')}
              </label>
              <input
                type="text"
                value={shippingNoteInput}
                disabled={shippingSubmitState === 'submitting' || shippingSubmitState === 'unverified'}
                onChange={(e) => setShippingNoteInput(e.target.value)}
                placeholder={t('admCommExt.ordFieldShipNotePlaceholder')}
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
                {t('admCommExt.commonCancel')}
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
                    ? t('admCommExt.memSavingD1')
                    : t('admCommExt.ordSaveTrackingBtn')}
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
        title={t('admCommExt.ordDetailModalTitle', { code: viewingOrder?.orderCode || '' })}
        subtitle={t('admCommExt.ordDetailModalSub')}
        maxWidth="lg"
      >
        {viewingOrder && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 text-xs dark:bg-slate-800/60">
              <div>
                <p className="text-slate-400">{t('admCommExt.ordColCustomer')}</p>
                <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {viewingOrder.shippingName || viewingOrder.buyerName}
                </p>
                <p className="text-slate-500">{viewingOrder.buyerEmail}</p>
                <p className="text-slate-500 font-mono">{viewingOrder.shippingPhone || viewingOrder.buyerPhone || t('admCommExt.ordNoPhone')}</p>
                {viewingOrder.shippingAddress && (
                  <p className="text-slate-600 dark:text-slate-300 mt-1 font-medium">
                    📍 {viewingOrder.shippingAddress}
                  </p>
                )}
                {viewingOrder.shippingNote && (
                  <p className="text-amber-500 text-[11px] mt-0.5 italic">
                    {t('admCommExt.ordDetailNotePrefix')}: {viewingOrder.shippingNote}
                  </p>
                )}
              </div>

              <div>
                <p className="text-slate-400">{t('admCommExt.ordDetailPayStatus')}</p>
                <p className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                  {formatVnd(viewingOrder.amount)}
                </p>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <StatusBadge status={viewingOrder.status} size="sm" />
                  <span className="text-[11px] text-slate-500">({viewingOrder.paymentMethod})</span>
                </div>
                {viewingOrder.trackingCode && (
                  <div className="mt-2 p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-mono text-[11px]">
                    <span className="font-bold">🚚 {viewingOrder.carrier || t('admCommExt.ordDetailCarrierLabel')}:</span> {viewingOrder.trackingCode}
                  </div>
                )}
              </div>
            </div>

            {/* Delivered Codes (for digital items) */}
            {viewingOrder.orderType !== 'PHYSICAL' && (!viewingOrder.shippingAddress || (viewingOrder.deliveredCodes && viewingOrder.deliveredCodes.length > 0)) && (
              <div>
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
                  {t('admCommExt.ordDetailCodesHeading', { count: viewingOrder.deliveredCodes?.length || 0 })}
                </h4>
                <div className="space-y-2">
                  {loadingDetailCodes ? (
                    <p className="text-xs text-slate-400 italic">{t('admCommExt.ordDetailCodesLoading')}</p>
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
                          <span className="text-[11px]">{t('admCommExt.commonCopy')}</span>
                        </button>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-slate-400 italic">{t('admCommExt.ordDetailNoCodes')}</p>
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
                  <span>{t('admCommExt.ordDetailUpdateShipBtn')}</span>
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
                  {t('admCommExt.ordDetailRefundBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingOrder(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                {t('admCommExt.commonClose')}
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
        title={t('admCommExt.ordRefundModalTitle')}
        subtitle={t('admCommExt.ordRefundModalSub', { code: refundingOrder?.orderCode || '' })}
        maxWidth="md"
      >
        {refundingOrder && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                {t('admCommExt.ordRefundConfirmPrefix')}
                <strong className="text-rose-600 dark:text-rose-400 font-mono text-sm">
                  {formatVnd(refundingOrder.amount || 0)}
                </strong>{' '}
                {t('admCommExt.ordRefundConfirmSuffix', { buyer: refundingOrder.buyerEmail || refundingOrder.buyerName })}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                {t('admCommExt.ordRefundSourceLabel')}{' '}
                <strong>{(refundingOrder as any).orderSource || (String(refundingOrder.id).startsWith('sord_') ? 'MARKETPLACE' : 'PLATFORM')}</strong>
                {' • '}
                {t('admCommExt.ordRefundPayLabel')} <strong>{refundingOrder.paymentMethod}</strong>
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
                    <span>{t('admCommExt.ordRecheckD1Btn')}</span>
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admCommExt.ordRefundReasonLabel')}{' '}
                <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={refundReason}
                disabled={refundSubmitState === 'submitting' || refundSubmitState === 'unverified'}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder={t('admCommExt.ordRefundReasonPlaceholder')}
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
                {t('admCommExt.commonCancel')}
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
                    ? t('admCommExt.ordProcessingD1')
                    : t('admCommExt.ordRefundNowBtn')}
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
        title={t('admCommExt.ordCarrierModalTitle')}
        subtitle={t('admCommExt.ordCarrierModalSub')}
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
                t('admCommExt.ordCarrierSavedTitle'),
                t('admCommExt.ordCarrierSavedDesc'),
                'success'
              );
            } catch (err: any) {
              onShowToast(
                t('admCommExt.ordCarrierSaveFailTitle'),
                err?.message || t('admCommExt.spSyncErrDesc'),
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
              <span>{t('admCommExt.ordCarrierLoadingD1')}</span>
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-slate-900 dark:text-white block">{t('admCommExt.ordCarrierModeTitle')}</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">{t('admCommExt.ordCarrierModeSub')}</span>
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

          {/* Default shipping carrier */}
          <div>
            <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('admCommExt.ordCarrierDefaultLabel')}</label>
            <select
              value={carrierConfig.defaultCarrier}
              onChange={(e) => setCarrierConfig({ ...carrierConfig, defaultCarrier: e.target.value as CarrierCode })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
            >
              <option value="GHTK">{t('admCommExt.ordCarrierGhtkFull')}</option>
              <option value="GHN">{t('admCommExt.ordCarrierGhnFull')}</option>
              <option value="VTP">{t('admCommExt.ordCarrierVtpFull')}</option>
            </select>
          </div>

          {/* GHTK Config */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-emerald-500/25 space-y-2">
            <div className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center justify-between text-xs">
              <span>{t('admCommExt.ordCarrierGhtk')}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.ghtkConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                {carrierConfig.ghtkConfigured ? (carrierConfig.ghtkSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : t('admCommExt.ordCarrierNotSet')}
              </span>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">API Token GHTK</label>
              <input
                type="password"
                autoComplete="off"
                value={carrierConfig.ghtkToken || ''}
                onChange={(e) => setCarrierConfig({ ...carrierConfig, ghtkToken: e.target.value })}
                placeholder={t('admCommExt.ordCarrierGhtkPlaceholder')}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* GHN Config */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-orange-500/25 space-y-2">
            <div className="font-bold text-orange-600 dark:text-orange-400 flex items-center justify-between text-xs">
              <span>{t('admCommExt.ordCarrierGhnFull')}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.ghnConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                {carrierConfig.ghnConfigured ? (carrierConfig.ghnSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : t('admCommExt.ordCarrierNotSet')}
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
                  placeholder={t('admCommExt.ordCarrierShopIdPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-orange-500"
                />
              </div>
            </div>
          </div>

          {/* Viettel Post Config */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-rose-500/25 space-y-2">
            <div className="font-bold text-rose-600 dark:text-rose-400 flex items-center justify-between text-xs">
              <span>{t('admCommExt.ordCarrierVtpFull')}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${carrierConfig.vtpConfigured ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                {carrierConfig.vtpConfigured ? (carrierConfig.vtpSource === 'env' ? 'Cloudflare Env' : 'D1 Ready') : t('admCommExt.ordCarrierNotSet')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordCarrierVtpTokenLabel')}</label>
                <input
                  type="password"
                  autoComplete="off"
                  value={carrierConfig.vtpToken || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, vtpToken: e.target.value })}
                  placeholder={t('admCommExt.ordCarrierVtpTokenPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordCarrierVtpAcctLabel')}</label>
                <input
                  type="text"
                  value={carrierConfig.vtpUsername || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, vtpUsername: e.target.value })}
                  placeholder={t('admCommExt.ordCarrierVtpAcctPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-rose-500"
                />
              </div>
            </div>
          </div>

          {/* Sender Warehouse & Webhook Secret */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-violet-500/25 space-y-2.5">
            <div className="font-bold text-violet-600 dark:text-violet-300 flex items-center gap-1.5 text-xs">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>{t('admCommExt.ordWarehouseHeading')}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordWarehouseNameLabel')}</label>
                <input
                  type="text"
                  value={carrierConfig.senderName || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderName: e.target.value })}
                  placeholder="Pine Universal Mall Warehouse"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordWarehousePhoneLabel')}</label>
                <input
                  type="text"
                  value={carrierConfig.senderPhone || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderPhone: e.target.value })}
                  placeholder="09xxxxxxxx"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordWarehouseProvLabel')}</label>
                <input
                  type="text"
                  value={carrierConfig.senderProvince || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderProvince: e.target.value })}
                  placeholder={t('admCommExt.ordWarehouseProvPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordWarehouseDistLabel')}</label>
                <input
                  type="text"
                  value={carrierConfig.senderDistrict || ''}
                  onChange={(e) => setCarrierConfig({ ...carrierConfig, senderDistrict: e.target.value })}
                  placeholder={t('admCommExt.ordWarehouseDistPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">{t('admCommExt.ordWarehouseAddrLabel')}</label>
              <input
                type="text"
                value={carrierConfig.senderAddress || ''}
                onChange={(e) => setCarrierConfig({ ...carrierConfig, senderAddress: e.target.value })}
                placeholder={t('admCommExt.ordWarehouseAddrPlaceholder')}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-violet-500"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">
                {t('admCommExt.ordWebhookSecretLabel')}
              </label>
              <input
                type="password"
                autoComplete="off"
                value={carrierConfig.webhookSecret || ''}
                onChange={(e) => setCarrierConfig({ ...carrierConfig, webhookSecret: e.target.value })}
                placeholder={t('admCommExt.ordWebhookSecretPlaceholder')}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white outline-none focus:border-violet-500"
              />
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 font-mono break-words whitespace-normal leading-snug">
                Webhook: https://universal-mall-shop.pages.dev/api/webhooks/shipping/{'{ghtk|ghn|vtp}'}?secret=&lt;SHIPPING_WEBHOOK_SECRET&gt;
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {t('admCommExt.ordWebhookSecretUrlHint')}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsCarrierConfigOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs transition-colors cursor-pointer"
            >
              {t('admCommExt.commonClose')}
            </button>
            <button
              type="submit"
              disabled={isSavingCarrierConfig}
              className="px-6 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
            >
              {isSavingCarrierConfig
                ? t('admCommExt.commonSaving')
                : t('admCommExt.ordSaveCarrierBtn')}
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
