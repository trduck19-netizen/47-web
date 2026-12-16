import React, { useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { useModalEscape } from '../../hooks/useModalEscape';
import { createDigitalWatchRule } from '../../services/digitalFeaturesService';

export interface DigitalWatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  productId: string;
  sellerId?: string;
  variantKey?: string;
  productTitle: string;
  currentPriceCore: number;
  currentStock: number;
  onSuccess?: () => void;
}

export const DigitalWatchModal: React.FC<DigitalWatchModalProps> = ({
  isOpen,
  onClose,
  productId,
  sellerId,
  variantKey = 'default',
  productTitle,
  currentPriceCore,
  currentStock,
  onSuccess,
}) => {
  const { t, language } = useLanguage();
  const [condition, setCondition] = useState<'RESTOCK' | 'PRICE_DROP' | 'BOTH'>(
    currentStock <= 0 ? 'RESTOCK' : 'PRICE_DROP'
  );
  const [targetPrice, setTargetPrice] = useState<string>(
    currentPriceCore > 1 ? String(Math.max(1, Math.floor(currentPriceCore * 0.9))) : ''
  );
  const [consent, setConsent] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useModalEscape(isOpen, onClose);

  if (!isOpen) return null;

  const needsPrice = condition === 'PRICE_DROP' || condition === 'BOTH';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consent) return;
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    const res = await createDigitalWatchRule({
      product_id: productId,
      seller_id: sellerId,
      variant_key: variantKey,
      condition_type: condition,
      target_price_core: needsPrice ? Number(targetPrice) : null,
      notify_in_app: true,
    });
    if (res.ok) {
      setSuccessMsg(t('digitalFeatures.watch.createdSuccess'));
      onSuccess?.();
      setTimeout(() => onClose(), 800);
    } else if (res.status === 401) {
      setErrorMsg(t('digitalFeatures.watch.loginRequired'));
    } else if (res.code === 'FEATURE_DISABLED') {
      setErrorMsg(t('digitalFeatures.watch.featureDisabledError'));
    } else if (res.code === 'WATCH_RULE_ALREADY_EXISTS') {
      setErrorMsg(t('digitalFeatures.watch.duplicateError'));
    } else {
      setErrorMsg(res.error || t('digitalFeatures.watch.featureDisabledError'));
    }
    setSubmitting(false);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-card border border-border shadow-2xl p-5 space-y-4 text-xs"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <BellRing className="w-4 h-4 text-violet-500 shrink-0" />
              <span>{t('digitalFeatures.watch.modalTitle')}</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">{t('digitalFeatures.watch.modalSubtitle')}</p>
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

        <div className="rounded-xl bg-muted/40 border border-border/60 p-3">
          <div className="font-semibold text-foreground truncate" title={productTitle}>
            {productTitle}
          </div>
          <div className="text-[11px] text-muted-foreground mt-1">
            {t('digitalFeatures.watch.currentInfo', {
              price: currentPriceCore.toLocaleString(getStorefrontLocaleTag(language)),
              stock: String(currentStock),
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="font-semibold text-foreground">{t('digitalFeatures.watch.conditionLabel')}</div>
          <div className="grid grid-cols-1 gap-1.5">
            {(['RESTOCK', 'PRICE_DROP', 'BOTH'] as const).map((c) => (
              <label
                key={c}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 cursor-pointer ${
                  condition === c ? 'border-violet-500 bg-violet-500/10' : 'border-border bg-background'
                }`}
              >
                <input
                  type="radio"
                  name="watch_cond"
                  checked={condition === c}
                  onChange={() => setCondition(c)}
                />
                <span className="font-medium text-foreground">
                  {c === 'RESTOCK'
                    ? t('digitalFeatures.watch.condRestock')
                    : c === 'PRICE_DROP'
                      ? t('digitalFeatures.watch.condPriceDrop')
                      : t('digitalFeatures.watch.condBoth')}
                </span>
              </label>
            ))}
          </div>
        </div>

        {needsPrice && (
          <label className="block">
            <span className="font-semibold text-foreground">{t('digitalFeatures.watch.targetPriceLabel')}</span>
            <input
              type="number"
              required
              min={1}
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              placeholder={t('digitalFeatures.watch.targetPricePlaceholder')}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground"
            />
          </label>
        )}

        <label className="flex items-start gap-2 cursor-pointer text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            required
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5"
          />
          <span>{t('digitalFeatures.watch.consentLabel')}</span>
        </label>

        <p className="text-[11px] text-muted-foreground bg-muted/30 rounded-lg p-2.5">
          {t('digitalFeatures.watch.snapshotDisclaimer')}
        </p>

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

        <div className="flex justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-border text-foreground"
          >
            {t('digitalFeatures.admin.closeBtn')}
          </button>
          <button
            type="submit"
            disabled={submitting || !consent}
            className="px-4 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold disabled:opacity-50"
          >
            {submitting ? t('digitalFeatures.watch.submittingBtn') : t('digitalFeatures.watch.submitBtn')}
          </button>
        </div>
      </form>
    </div>
  );
};
