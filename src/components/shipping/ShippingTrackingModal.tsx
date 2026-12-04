import React, { useEffect, useState } from 'react';
import { X, Printer } from 'lucide-react';
import { CARRIERS, type ShippingOrderRecord, type CarrierCode } from '../../services/shippingService';
import { useLanguage } from '../../context/LanguageContext';

interface Shipment {
  carrier?: CarrierCode;
  current_status?: string;
  tracking_code?: string;
  order_id?: string;
  customer_name?: string;
  customer_phone?: string;
  destination_address?: string;
  updated_at?: string;
  timeline?: Array<{title: string; timestamp: string; description?: string}>;
}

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
  const { t } = useLanguage();
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [loading, setLoading] = useState(true);
  const reference = trackingCode || initialShippingOrder?.trackingCode || orderId || initialShippingOrder?.orderId;
  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    setShipment(null);
    setLoading(Boolean(reference));
    async function lookup() {
      try {
        if (!reference) return;
        const token = localStorage.getItem('pine_admin_token') || sessionStorage.getItem('pine_admin_token')
          || localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token');
        const response = await fetch('/api/shipping/' + encodeURIComponent(reference), {
          headers: token ? { Authorization: 'Bearer ' + token } : {},
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]), cache: 'no-store',
        });
        if (!response.ok) return;
        const result = await response.json();
        if (!controller.signal.aborted && result.success) setShipment(result.data);
      } catch {
        // The empty state also covers an unavailable or inaccessible shipment.
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void lookup();
    return () => controller.abort();
  }, [isOpen, reference]);

  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="shipping-title"
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-card text-foreground p-5 space-y-4">
        <header className="flex justify-between gap-3 items-center">
          <h2 id="shipping-title" className="text-lg font-semibold">{t('commerceAudit.trackingTitle')}</h2>
          <button onClick={onClose} aria-label={t('commerceAudit.close')}><X /></button>
        </header>
        {loading ? <p role="status">{t('commerceAudit.trackingLoading')}</p> : !shipment ?
          <p role="status">{t('commerceAudit.trackingMissing')}</p> : (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt>{t('commerceAudit.carrier')}</dt><dd>{shipment.carrier && (CARRIERS[shipment.carrier]?.shortName || shipment.carrier)}</dd>
              <dt>{t('commerceAudit.trackingCode')}</dt><dd className="break-all select-all">{shipment.tracking_code || trackingCode}</dd>
              <dt>{t('commerceAudit.status')}</dt><dd>{shipment.current_status && (t('commerceAudit.shipmentStates.' + shipment.current_status) === 'commerceAudit.shipmentStates.' + shipment.current_status ? shipment.current_status : t('commerceAudit.shipmentStates.' + shipment.current_status))}</dd>
              {shipment.customer_name && <><dt>{t('commerceAudit.recipient')}</dt><dd>{[shipment.customer_name, shipment.customer_phone, shipment.destination_address].filter(Boolean).join(' · ')}</dd></>}
            </dl>
            {Boolean(shipment.timeline?.length) && <ol className="space-y-2">{shipment.timeline?.map((event, i) =>
              <li key={i}><time>{event.timestamp}</time> {event.title} {event.description}</li>)}</ol>}
            <button onClick={() => window.print()} className="flex items-center gap-2"><Printer size={16} />{t('commerceAudit.print')}</button>
          </>
        )}
      </section>
    </div>
  );
};
