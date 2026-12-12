import React, { useEffect, useState } from 'react';
import { Package, Check, AlertCircle, X, Plus, Minus } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { mapPlatformWalletErrorCode } from '../../utils/brandRuntime';
import { getStorefrontLocaleTag, pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { useModalEscape } from '../../hooks/useModalEscape';
import {
  createOrderFromBundleQuote,
  fetchPublicDigitalBundles,
  requestDigitalBundleQuote,
} from '../../services/digitalFeaturesService';

export interface PickBundleModalProps {
  isOpen: boolean;
  onClose: () => void;
  sellerId?: string;
  onOrderCreated?: (orderPayload: any) => void;
}

export const PickBundleModal: React.FC<PickBundleModalProps> = ({
  isOpen,
  onClose,
  sellerId,
  onOrderCreated,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const isNonVi = language !== 'vi';
  const localeTag = getStorefrontLocaleTag(language);

  const [loading, setLoading] = useState(true);
  const [bundles, setBundles] = useState<any[]>([]);
  const [selectedBundleId, setSelectedBundleId] = useState<string>('');
  const [picks, setPicks] = useState<Record<string, number>>({});
  const [quote, setQuote] = useState<any>(null);
  const [quoting, setQuoting] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useModalEscape(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');
    setQuote(null);
    fetchPublicDigitalBundles(sellerId).then((res) => {
      if (!active) return;
      if (res.ok) {
        setBundles(res.bundles);
        if (res.bundles.length > 0) {
          setSelectedBundleId(res.bundles[0].id);
        }
      } else if (res.code === 'FEATURE_DISABLED') {
        setErrorMsg(t('digitalFeatures.bundle.featureDisabledError'));
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [isOpen, sellerId, t]);

  if (!isOpen) return null;

  const activeBundle = bundles.find((b) => b.id === selectedBundleId) || bundles[0] || null;
  const totalPicked = Object.values(picks).reduce((s, n) => s + n, 0);

  const adjustPick = (productId: string, delta: number, maxQty: number, availStock: number) => {
    setQuote(null);
    setErrorMsg('');
    setPicks((prev) => {
      const curr = prev[productId] || 0;
      const next = Math.max(0, Math.min(maxQty, availStock, curr + delta));
      const copy = { ...prev };
      if (next <= 0) delete copy[productId];
      else copy[productId] = next;
      return copy;
    });
  };

  const handleGetQuote = async () => {
    if (!activeBundle) return;
    setQuoting(true);
    setErrorMsg('');
    const selections = Object.entries(picks).map(([product_id, quantity]) => ({
      product_id,
      variant_key: 'default',
      quantity,
    }));
    const res = await requestDigitalBundleQuote(activeBundle.id, selections);
    if (res.ok && res.quote) {
      setQuote(res.quote);
    } else if (res.code === 'FEATURE_DISABLED') {
      setErrorMsg(t('digitalFeatures.bundle.featureDisabledError'));
    } else {
      setErrorMsg(
        mapPlatformWalletErrorCode(
          res.code || res.error,
          t,
          (isNonVi && res.error_en) || res.error || t('digitalFeatures.bundle.stalePriceError')
        )
      );
    }
    setQuoting(false);
  };

  const handleCheckout = async () => {
    if (!quote?.quote_id) return;
    setCheckingOut(true);
    setErrorMsg('');
    const preferredPayment = platformWalletEnabled
      ? 'CORE'
      : activeBundle?.momo_allowed && !activeBundle?.qr_allowed
        ? 'MOMO'
        : 'QR';
    const res = await createOrderFromBundleQuote(quote.quote_id, preferredPayment as any);
    if (res.ok) {
      setSuccessMsg(t('digitalFeatures.bundle.orderCreatedSuccess'));
      onOrderCreated?.(res.data);
      setTimeout(() => onClose(), 900);
    } else if (res.code === 'FEATURE_DISABLED') {
      setErrorMsg(t('digitalFeatures.bundle.featureDisabledError'));
      setQuote(null);
    } else if (
      res.code === 'BUNDLE_QUOTE_STALE' ||
      res.code === 'BUNDLE_QUOTE_EXPIRED' ||
      res.code === 'BUNDLE_INSUFFICIENT_STOCK' ||
      res.code === 'BUNDLE_BUYER_LIMIT_REACHED'
    ) {
      setErrorMsg((isNonVi && res.error_en) || res.error || t('digitalFeatures.bundle.stalePriceError'));
      setQuote(null);
    } else {
      setErrorMsg(
        mapPlatformWalletErrorCode(
          res.code || res.error,
          t,
          (isNonVi && res.error_en) || res.error || t('digitalFeatures.bundle.stalePriceError')
        )
      );
    }
    setCheckingOut(false);
  };

  const formatNum = (n: number) => Number(n || 0).toLocaleString(localeTag);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl bg-card border border-border shadow-2xl p-5 space-y-4 text-xs"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <Package className="w-4 h-4 text-violet-500 shrink-0" />
              <span>{t('digitalFeatures.bundle.modalTitle')}</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">{t('digitalFeatures.bundle.modalSubtitle')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-muted-foreground hover:text-foreground shrink-0"
            aria-label={t('digitalFeatures.admin.closeBtn')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{t('digitalFeatures.bundle.noStackingNotice')}</span>
        </div>

        {loading ? (
          <div className="py-8 text-center text-muted-foreground">{t('digitalFeatures.bundle.quotingBtn')}</div>
        ) : !activeBundle ? (
          <div className="py-8 text-center text-muted-foreground">
            {errorMsg || t('digitalFeatures.bundle.emptyBundles')}
          </div>
        ) : (
          <div className="space-y-3">
            {bundles.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {bundles.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setSelectedBundleId(b.id);
                      setPicks({});
                      setQuote(null);
                      setErrorMsg('');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border min-w-0 break-words ${
                      b.id === activeBundle.id
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-background text-foreground border-border hover:bg-muted'
                    }`}
                  >
                    {pickBilingualRecordField(language, b.title_vi, b.title_en)}
                  </button>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-border bg-muted/30 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-foreground break-words">
                  {pickBilingualRecordField(language, activeBundle.title_vi, activeBundle.title_en)}
                </div>
                <div className="text-[11px] text-muted-foreground">{activeBundle.seller_name}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400 font-bold text-[11px]">
                  {activeBundle.discount_type === 'PERCENT'
                    ? t('digitalFeatures.bundle.discountPercent', { value: String(activeBundle.discount_value) })
                    : activeBundle.discount_type === 'FIXED_CORE'
                      ? t('digitalFeatures.bundle.discountFixed', { value: formatNum(activeBundle.discount_value) })
                      : t('digitalFeatures.bundle.discountFixedPrice', { value: formatNum(activeBundle.discount_value) })}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-background border border-border font-semibold text-[11px]">
                  {t('digitalFeatures.bundle.pickProgress', {
                    picked: String(totalPicked),
                    required: String(activeBundle.required_pick_count),
                  })}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(activeBundle.items || []).map((item: any) => {
                const qty = picks[item.product_id] || 0;
                const avail = Number(item.available_stock || 0);
                const maxQty = Number(item.max_qty_per_bundle || 1);
                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                      qty > 0 ? 'border-violet-500 bg-violet-500/5' : 'border-border bg-background'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate" title={item.product_title}>
                        {item.product_title}
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {formatNum(item.price_core)} Core •{' '}
                        {avail > 0 ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {t('digitalFeatures.bundle.stockAvail', { count: String(avail) })}
                          </span>
                        ) : (
                          <span className="text-rose-500">{t('digitalFeatures.bundle.outOfStock')}</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={qty <= 0}
                        onClick={() => adjustPick(item.product_id, -1, maxQty, avail)}
                        className="w-6 h-6 rounded-md border border-border flex items-center justify-center disabled:opacity-30"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-5 text-center font-bold text-foreground">{qty}</span>
                      <button
                        type="button"
                        disabled={
                          avail <= qty || qty >= maxQty || totalPicked >= Number(activeBundle.required_pick_count)
                        }
                        onClick={() => adjustPick(item.product_id, 1, maxQty, avail)}
                        className="w-6 h-6 rounded-md border border-border flex items-center justify-center disabled:opacity-30"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {quote && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                <div className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>
                    {t('digitalFeatures.bundle.quoteSummaryTitle', {
                      time: new Date(quote.expires_at).toLocaleTimeString(localeTag, {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                      }),
                    })}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-background p-2 border border-border/60">
                    <div className="text-[10px] text-muted-foreground">{t('digitalFeatures.bundle.subtotalLabel')}</div>
                    <div className="font-bold text-foreground">{formatNum(quote.subtotal_core)} Core</div>
                  </div>
                  <div className="rounded-lg bg-background p-2 border border-border/60">
                    <div className="text-[10px] text-muted-foreground">{t('digitalFeatures.bundle.discountLabel')}</div>
                    <div className="font-bold text-emerald-600">-{formatNum(quote.discount_core)} Core</div>
                  </div>
                  <div className="rounded-lg bg-background p-2 border border-border/60">
                    <div className="text-[10px] text-muted-foreground">{t('digitalFeatures.bundle.totalPayableLabel')}</div>
                    <div className="font-bold text-violet-600">{formatNum(quote.total_payable_core)} Core</div>
                  </div>
                </div>
                <div className="text-[11px] space-y-1 pt-1 border-t border-border/50">
                  <div className="font-semibold text-muted-foreground">{t('digitalFeatures.bundle.perLineAllocation')}</div>
                  {(quote.units || []).map((u: any, i: number) => (
                    <div key={`${u.product_id}_${i}`} className="flex items-center justify-between gap-2">
                      <span className="truncate text-foreground">{u.product_title}</span>
                      <span className="font-mono font-semibold text-foreground shrink-0">
                        {formatNum(u.allocated_price_core)} Core
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2.5 text-rose-600 dark:text-rose-400">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-emerald-600 dark:text-emerald-400">
            {successMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border border-border text-foreground">
            {t('digitalFeatures.admin.closeBtn')}
          </button>
          {activeBundle && !quote && (
            <button
              type="button"
              disabled={quoting || totalPicked !== Number(activeBundle.required_pick_count)}
              onClick={handleGetQuote}
              className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold disabled:opacity-40"
            >
              {quoting ? t('digitalFeatures.bundle.quotingBtn') : t('digitalFeatures.bundle.getQuoteBtn')}
            </button>
          )}
          {quote && (
            <button
              type="button"
              disabled={checkingOut}
              onClick={handleCheckout}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-40"
            >
              {checkingOut ? t('digitalFeatures.bundle.checkingOutBtn') : t('digitalFeatures.bundle.checkoutBtn')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
