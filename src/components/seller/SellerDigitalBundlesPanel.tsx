import React, { useCallback, useEffect, useState } from 'react';
import { Package, BellRing, Plus, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag, pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import {
  createSellerDigitalBundleApi,
  fetchSellerDigitalBundles,
  fetchSellerDigitalWatchSummary,
  updateSellerDigitalBundleApi,
} from '../../services/digitalFeaturesService';

export interface SellerDigitalBundlesPanelProps {
  products: Array<{ id: string; name: string; price_core: number; product_type?: string; status?: string }>;
}

export const SellerDigitalBundlesPanel: React.FC<SellerDigitalBundlesPanelProps> = ({ products }) => {
  const { t, language } = useLanguage();

  const [bundles, setBundles] = useState<any[]>([]);
  const [watchSummary, setWatchSummary] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [msg, setMsg] = useState<{ text: string; isError: boolean } | null>(null);

  const [titleVi, setTitleVi] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [pickCount, setPickCount] = useState(2);
  const [discType, setDiscType] = useState<'PERCENT' | 'FIXED_CORE' | 'FIXED_BUNDLE_PRICE'>('PERCENT');
  const [discValue, setDiscValue] = useState(10);
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);

  const eligibleProducts = products.filter(
    (p) => (p.product_type || 'digital') !== 'physical' && (p.status === 'APPROVED' || p.status === 'ACTIVE')
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    const [bRes, wRes] = await Promise.all([fetchSellerDigitalBundles(), fetchSellerDigitalWatchSummary()]);
    if (bRes.ok) setBundles(bRes.bundles);
    if (wRes.ok) setWatchSummary(wRes.summary);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleSku = (id: string) => {
    setSelectedProductIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await createSellerDigitalBundleApi({
      title_vi: titleVi,
      title_en: titleEn || titleVi,
      required_pick_count: pickCount,
      discount_type: discType,
      discount_value: discValue,
      items: selectedProductIds.map((pid) => ({ product_id: pid, variant_key: 'default', max_qty_per_bundle: 1 })),
    });
    if (res.ok) {
      setShowCreate(false);
      setTitleVi('');
      setTitleEn('');
      setSelectedProductIds([]);
      setMsg({ text: t('digitalFeatures.admin.createSuccess'), isError: false });
      loadData();
    } else if (res.code === 'FEATURE_DISABLED') {
      setMsg({ text: t('digitalFeatures.bundle.featureDisabledError'), isError: true });
    } else {
      setMsg({ text: res.error || t('digitalFeatures.bundle.featureDisabledError'), isError: true });
    }
  };

  const handleToggleStatus = async (camp: any) => {
    setMsg(null);
    const nextStatus = camp.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    const res = await updateSellerDigitalBundleApi(camp.id, { status: nextStatus });
    if (res.ok) {
      loadData();
    } else {
      setMsg({
        text: res.code === 'FEATURE_DISABLED' ? t('digitalFeatures.bundle.featureDisabledError') : res.error || '',
        isError: true,
      });
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-2xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
              <Package className="w-4 h-4 text-violet-500" />
              <span>{t('digitalFeatures.bundle.sellerPanelTitle')}</span>
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {t('digitalFeatures.bundle.sellerPanelSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('digitalFeatures.admin.refreshBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('digitalFeatures.bundle.createBundleBtn')}</span>
            </button>
          </div>
        </div>

        {msg && (
          <div
            className={`rounded-lg p-2.5 border ${
              msg.isError
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {msg.text}
          </div>
        )}

        {showCreate && (
          <form onSubmit={handleCreate} className="rounded-xl border border-border bg-muted/30 p-3 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block">
                <span className="text-muted-foreground">{t('digitalFeatures.bundle.bundleTitleVi')}</span>
                <input
                  required
                  value={titleVi}
                  onChange={(e) => setTitleVi(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              </label>
              <label className="block">
                <span className="text-muted-foreground">{t('digitalFeatures.bundle.bundleTitleEn')}</span>
                <input
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-muted-foreground">{t('digitalFeatures.bundle.bundlePickCount')}</span>
                <input
                  type="number"
                  min={2}
                  max={10}
                  value={pickCount}
                  onChange={(e) => setPickCount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              </label>
              <label className="block">
                <span className="text-muted-foreground">{t('digitalFeatures.bundle.bundleDiscountType')}</span>
                <select
                  value={discType}
                  onChange={(e) => setDiscType(e.target.value as any)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
                >
                  <option value="PERCENT">%</option>
                  <option value="FIXED_CORE">Core</option>
                  <option value="FIXED_BUNDLE_PRICE">{t('sellerPanelsExt.bundleDiscountFixed')}</option>
                </select>
              </label>
              <label className="block">
                <span className="text-muted-foreground">{t('digitalFeatures.bundle.bundleDiscountValue')}</span>
                <input
                  type="number"
                  min={1}
                  value={discValue}
                  onChange={(e) => setDiscValue(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
              </label>
            </div>
            <div>
              <div className="font-semibold text-foreground mb-1">{t('digitalFeatures.bundle.bundleSelectSkus')}</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                {eligibleProducts.map((p) => (
                  <label
                    key={p.id}
                    className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedProductIds.includes(p.id)}
                      onChange={() => toggleSku(p.id)}
                    />
                    <span className="truncate text-foreground">{p.name}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1.5 rounded-lg border border-border text-foreground"
              >
                {t('digitalFeatures.admin.closeBtn')}
              </button>
              <button
                type="submit"
                disabled={selectedProductIds.length < 2}
                className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-semibold disabled:opacity-40"
              >
                {t('digitalFeatures.bundle.bundleSaveBtn')}
              </button>
            </div>
          </form>
        )}

        {bundles.length === 0 ? (
          <div className="py-4 text-center text-muted-foreground">{t('digitalFeatures.bundle.bundleEmpty')}</div>
        ) : (
          <div className="space-y-2">
            {bundles.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-border bg-background p-3 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-bold text-foreground truncate">
                    {pickBilingualRecordField(language, c.title_vi, c.title_en)}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {c.required_pick_count} SKU • {c.discount_type} {c.discount_value} • {c.status}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleStatus(c)}
                  className="px-3 py-1 rounded-lg border border-border bg-muted hover:bg-muted/80 font-semibold text-foreground"
                >
                  {c.status === 'ACTIVE'
                    ? t('digitalFeatures.bundle.bundlePauseBtn')
                    : t('digitalFeatures.bundle.bundleActivateBtn')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Anonymous Watch Summary */}
      <div className="rounded-2xl border border-border bg-card p-4 space-y-2">
        <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
          <BellRing className="w-3.5 h-3.5 text-violet-500" />
          <span>{t('digitalFeatures.bundle.sellerWatchTitle')}</span>
        </h4>
        {watchSummary.length === 0 ? (
          <div className="py-3 text-center text-muted-foreground">{t('digitalFeatures.bundle.sellerWatchEmpty')}</div>
        ) : (
          <div className="space-y-1.5">
            {watchSummary.map((row: any) => (
              <div
                key={`${row.product_id}_${row.variant_key}`}
                className="rounded-lg border border-border/70 bg-background px-3 py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-foreground truncate">{row.product_title || row.product_id}</div>
                  {row.avg_target_price_core && (
                    <div className="text-[11px] text-muted-foreground">
                      {t('digitalFeatures.bundle.avgTargetPrice', {
                        price: Number(row.avg_target_price_core).toLocaleString(getStorefrontLocaleTag(language)),
                      })}
                    </div>
                  )}
                </div>
                <span className="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-600 dark:text-violet-400 font-bold shrink-0">
                  {t('digitalFeatures.bundle.watchersCount', { count: String(row.active_watchers || 0) })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
