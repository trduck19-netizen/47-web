import React, { useEffect, useState } from 'react';
import { getActiveBrandIdentity } from '../../utils/brandRuntime';
import {
  X,
  Truck,
  Package,
  Copy,
  Check,
  PhoneCall,
  Clock,
  MapPin,
  CheckCircle2,
  Printer,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import {
  shippingService,
  ShippingOrderRecord,
  CARRIERS,
} from '../../services/shippingService';
import { useLanguage } from '../../context/LanguageContext';
import { pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';

interface ShippingTrackingModalProps {
  isOpen: boolean;
  onClose: () => void;
  orderId?: string;
  trackingCode?: string;
  initialShippingOrder?: ShippingOrderRecord | null;
}

export const ShippingTrackingModal: React.FC<ShippingTrackingModalProps> = ({
  isOpen,
  onClose,
  orderId,
  trackingCode,
  initialShippingOrder,
}) => {
  const { t, language } = useLanguage();
  const [shippingOrder, setShippingOrder] = useState<ShippingOrderRecord | null>(null);
  const [waybillState, setWaybillState] = useState<string>('AWAITING_WAYBILL');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadAuthoritativeShipment = React.useCallback(async () => {
    const lookupKey = String(orderId || trackingCode || initialShippingOrder?.orderId || initialShippingOrder?.trackingCode || '').trim();
    if (!lookupKey) {
      setShippingOrder(initialShippingOrder || null);
      setWaybillState(initialShippingOrder?.trackingCode ? 'CONFIRMED' : 'AWAITING_WAYBILL');
      return;
    }

    setLoading(true);
    try {
      const stateRes = await shippingService.fetchOrderShipmentState(lookupKey);
      if (stateRes.ok && stateRes.record) {
        setShippingOrder(stateRes.record);
        setWaybillState(stateRes.waybillState);
      } else if (initialShippingOrder) {
        // Fallback to real order summary passed from checkout (NEVER invent a fake trackingCode!)
        setShippingOrder({
          ...initialShippingOrder,
          trackingCode: stateRes.hasConfirmedWaybill ? initialShippingOrder.trackingCode : '',
        });
        setWaybillState(stateRes.waybillState || 'AWAITING_WAYBILL');
      } else {
        setShippingOrder(null);
        setWaybillState(stateRes.waybillState || 'AWAITING_WAYBILL');
      }
    } finally {
      setLoading(false);
    }
  }, [orderId, trackingCode, initialShippingOrder]);

  useEffect(() => {
    if (!isOpen) return;
    void loadAuthoritativeShipment();
  }, [isOpen, loadAuthoritativeShipment]);

  if (!isOpen) return null;

  const carrierInfo = shippingOrder ? CARRIERS[shippingOrder.carrier] || CARRIERS.GHTK : CARRIERS.GHTK;
  const hasConfirmedWaybill = Boolean(shippingOrder?.trackingCode && shippingOrder.trackingCode.trim().length > 0);

  const localizedStatusText = !shippingOrder
    ? ''
    : !hasConfirmedWaybill
      ? t('shopeePhysical.trackingModal.statusAwaitingWaybill')
      : shippingOrder.status === 'DELIVERED'
        ? t('shopeePhysical.trackingModal.statusDelivered')
        : shippingOrder.status === 'CANCELLED'
          ? t('shopeePhysical.trackingModal.statusCancelled')
          : t('shopeePhysical.trackingModal.statusInTransit');

  const displayTimeline =
    shippingOrder && shippingOrder.timeline && shippingOrder.timeline.length > 0
      ? shippingOrder.timeline
      : [
          {
            title: t('shopeePhysical.trackingModal.stepOrderRecordedTitle'),
            description: t('shopeePhysical.trackingModal.stepOrderRecordedDesc'),
            timestamp: t('shopeePhysical.trackingModal.timeRecorded'),
            completed: true,
            current: false,
          },
          {
            title: t('shopeePhysical.trackingModal.stepAwaitingWaybillTitle'),
            description: t('shopeePhysical.trackingModal.stepAwaitingWaybillDesc'),
            timestamp: t('shopeePhysical.trackingModal.timePending'),
            completed: hasConfirmedWaybill,
            current: !hasConfirmedWaybill,
          },
          {
            title: t('shopeePhysical.trackingModal.stepInTransitTitle'),
            description: t('shopeePhysical.trackingModal.stepInTransitDesc'),
            timestamp: shippingOrder?.estimatedDelivery || carrierInfo.estimatedDelivery,
            completed: shippingOrder?.status === 'DELIVERED',
            current: hasConfirmedWaybill && shippingOrder?.status !== 'DELIVERED',
          },
        ];

  const handleCopyCode = () => {
    if (!hasConfirmedWaybill || !shippingOrder?.trackingCode) return;
    navigator.clipboard.writeText(shippingOrder.trackingCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrintLabel = () => {
    window.print();
  };

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="shipping-tracking-modal-title"
      backdropTone="dark"
      containerClassName="items-center justify-center p-3 sm:p-4 animate-fade-in"
      panelClassName="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
    >
        {/* Header Bar */}
        <div
          className="relative px-5 py-4 flex items-center justify-between text-white overflow-hidden"
          style={{ backgroundColor: carrierInfo.color }}
        >
          <div className="absolute -right-6 -bottom-6 opacity-15 pointer-events-none text-7xl select-none">
            {carrierInfo.logoIcon}
          </div>

          <div className="flex items-center gap-3 relative z-10">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-xl shadow-inner">
              {carrierInfo.logoIcon}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/25">
                  {carrierInfo.shortName}
                </span>
                <span className="text-xs text-white/90 flex items-center gap-1">
                  {hasConfirmedWaybill ? (
                    <>
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                      <span>{t('shopeePhysical.trackingModal.apiStatusConfirmed')}</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5 text-amber-200" />
                      <span>{t('shopeePhysical.trackingModal.apiStatusAwaiting')}</span>
                    </>
                  )}
                </span>
              </div>
              <h3 id="shipping-tracking-modal-title" className="font-bold text-base sm:text-lg leading-tight mt-0.5">
                {t('shopeePhysical.trackingModal.headerTitle')}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors relative z-10 cursor-pointer"
            title={t('shopeePhysical.trackingModal.closeTitle')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="overflow-y-auto p-5 space-y-4 text-slate-700 dark:text-slate-200 flex-1">
          {loading ? (
            <div className="py-12 text-center text-slate-500">
              <div className="animate-spin w-8 h-8 border-4 border-[#ee4d2d] border-t-transparent rounded-full mx-auto mb-3" />
              <p className="text-sm">{t('shopeePhysical.trackingModal.loadingText')}</p>
            </div>
          ) : !shippingOrder ? (
            <div className="py-12 text-center text-slate-500">
              <AlertCircle className="w-10 h-10 text-amber-500 mx-auto mb-2" />
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                {t('shopeePhysical.trackingModal.notFoundTitle')}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {t('shopeePhysical.trackingModal.notFoundDesc')}
              </p>
            </div>
          ) : (
            <>
              {/* Waybill Status Card: Confirmed Waybill OR Honest Awaiting Waybill */}
              {hasConfirmedWaybill ? (
                <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="space-y-1 w-full sm:w-auto text-center sm:text-left">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {t('shopeePhysical.trackingModal.confirmedCodeLabel')}
                    </div>
                    <div className="flex items-center justify-center sm:justify-start gap-2">
                      <span className="font-mono font-bold text-lg text-slate-900 dark:text-white tracking-wide">
                        {shippingOrder.trackingCode}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 transition-colors cursor-pointer"
                        title={t('shopeePhysical.copyBtn')}
                      >
                        {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center sm:justify-start gap-1">
                      <span>
                        {t('shopeePhysical.trackingModal.orderCodePrefix')}{' '}
                        <strong className="text-slate-700 dark:text-slate-300 font-mono">{shippingOrder.orderId}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col items-center">
                    <div className="h-8 flex items-center gap-[2px] px-2">
                      {[3, 1, 4, 1, 2, 5, 2, 1, 3, 2, 4, 1, 3, 2, 1, 4, 2, 3, 1, 2, 3, 4, 1, 2].map((w, i) => (
                        <div
                          key={i}
                          className="h-full bg-slate-900 dark:bg-slate-100"
                          style={{ width: `${w}px` }}
                        />
                      ))}
                    </div>
                    <span className="text-[10px] font-mono tracking-widest text-slate-500 mt-1">
                      *{shippingOrder.trackingCode}*
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      {t('shopeePhysical.trackingModal.awaitingCodeTitle')}
                    </span>
                    <span className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                      {t('shopeePhysical.trackingModal.orderCodePrefix')} <strong>{shippingOrder.orderId}</strong>
                    </span>
                  </div>
                  <p className="text-xs text-amber-800 dark:text-amber-300/90 leading-relaxed">
                    {waybillState === 'TIMEOUT_UNVERIFIED'
                      ? t('shopeePhysical.trackingModal.timeoutWarnDesc')
                      : t('shopeePhysical.trackingModal.awaitingCodeDesc')}
                  </p>
                </div>
              )}

              {/* Status Banner */}
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-blue-500 text-white flex items-center justify-center shrink-0">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      {t('shopeePhysical.trackingModal.currentStatusLabel')}
                    </div>
                    <div className="font-bold text-sm sm:text-base">
                      {localizedStatusText}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t('shopeePhysical.trackingModal.etaLabel')}
                  </div>
                  <div className="text-sm font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 justify-end">
                    <Clock className="w-3.5 h-3.5" />
                    {shippingOrder.estimatedDelivery || carrierInfo.estimatedDelivery}
                  </div>
                </div>
              </div>

              {/* Interactive Timeline */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-white dark:bg-slate-900/50">
                <h4 className="font-bold text-sm text-slate-900 dark:text-white mb-4 flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#ee4d2d]" /> {t('shopeePhysical.trackingModal.timelineHeading')}
                </h4>

                <div className="relative pl-6 space-y-5 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                  {displayTimeline.map((step, idx) => (
                    <div key={idx} className="relative group">
                      <div
                        className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full border-2 transition-all flex items-center justify-center ${
                          step.completed
                            ? 'bg-emerald-500 border-emerald-500 text-white shadow-md shadow-emerald-500/20'
                            : step.current
                              ? 'bg-blue-500 border-blue-500 ring-4 ring-blue-500/20'
                              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {step.completed && <Check className="w-2.5 h-2.5" />}
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1">
                        <div>
                          <div
                            className={`text-sm font-semibold ${
                              step.completed || step.current
                                ? 'text-slate-900 dark:text-white'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                          >
                            {pickBilingualRecordField(language, step.title, step.titleEn)}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {pickBilingualRecordField(language, step.description, step.descriptionEn)}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {step.timestamp}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Delivery Details: Sender & Recipient */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 text-xs">
                    <MapPin className="w-3.5 h-3.5 text-blue-500" /> {t('shopeePhysical.trackingModal.senderHeading')}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 font-medium">{shippingOrder.senderName}</div>
                  <div className="text-slate-500 dark:text-slate-400 line-clamp-2">
                    {shippingOrder.senderAddress || t('shopeePhysical.warehouseDefault')}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 text-xs">
                    <MapPin className="w-3.5 h-3.5 text-emerald-500" /> {t('shopeePhysical.trackingModal.recipientHeading')}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 font-medium">
                    {shippingOrder.recipientName} {shippingOrder.recipientPhone ? `(${shippingOrder.recipientPhone})` : ''}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 line-clamp-2">{shippingOrder.recipientAddress}</div>
                  {shippingOrder.shippingNote && (
                    <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                      {t('shopeePhysical.trackingModal.notePrefix')} {shippingOrder.shippingNote}
                    </div>
                  )}
                </div>
              </div>

              {/* Hotline support */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                  <PhoneCall className="w-4 h-4 text-emerald-500" />
                  <span>
                    {t('shopeePhysical.trackingModal.hotlineText', {
                      carrier: carrierInfo.shortName,
                      hotline: carrierInfo.hotline,
                    })}
                  </span>
                </div>
                <a
                  href={`tel:${carrierInfo.hotline.replace(/\s+/g, '')}`}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors"
                >
                  {t('shopeePhysical.trackingModal.callNowBtn')}
                </a>
              </div>
            </>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="shipping-tracking-refresh-btn"
              onClick={() => void loadAuthoritativeShipment()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('shopeePhysical.trackingModal.refreshBtn')}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintLabel}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('shopeePhysical.trackingModal.printBtn')}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            {t('shopeePhysical.trackingModal.closeBtn')}
          </button>
        </div>
    </AccessibleModalShell>
  );
};
