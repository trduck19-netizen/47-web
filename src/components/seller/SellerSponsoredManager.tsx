import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Gavel,
  Zap,
  RefreshCw,
  Ticket,
  Coins,
  TrendingUp,
  RotateCw,
  AlertTriangle,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { useBrand } from '../../context/BrandContext';
import { mapPlatformWalletErrorCode } from '../../utils/brandRuntime';
import {
  getMemberAuthHeaders,
  type SponsoredZoneId,
} from '../../services/sponsoredService';

interface SellerSponsoredManagerProps {
  onNotify?: (msg: string) => void;
}

export const SellerSponsoredManager: React.FC<SellerSponsoredManagerProps> = ({ onNotify }) => {
  const { t, language, formatNumber } = useLanguage();
  const { brand, platformWalletEnabled } = useBrand();
  const unit = brand.coreUnitName || 'Core';

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [snapshot, setSnapshot] = useState<any>(null);

  // 3-Step Builder State
  const [zoneId, setZoneId] = useState<SponsoredZoneId>('FLASH_SALE_TOP');
  const [targetIndustryId, setTargetIndustryId] = useState('');
  const [productId, setProductId] = useState('');
  const [mode, setMode] = useState<'FIXED' | 'AUCTION'>('FIXED');
  const [durationDays, setDurationDays] = useState<number>(3);
  const [bidAmount, setBidAmount] = useState<number>(50000);
  const [walletSource, setWalletSource] = useState<'MEMBER_CORE' | 'SELLER_REVENUE'>('MEMBER_CORE');
  const [autoRenew, setAutoRenew] = useState(false);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherPreview, setVoucherPreview] = useState<{ discountCore: number; finalCore: number } | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/sponsored/my?_t=${Date.now()}`, {
        headers: getMemberAuthHeaders(),
        cache: 'no-store',
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setErrorMsg(mapPlatformWalletErrorCode(json?.code || json?.error, t, json?.error || `HTTP ${res.status}`));
        return;
      }
      setSnapshot(json);
      const products = json.seller?.products || [];
      if (products.length > 0) {
        setProductId((prev) => {
          if (prev) return prev;
          setTargetIndustryId(products[0].industry_id || '');
          return products[0].id;
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('sellerPanelsExt.networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const zones: any[] = snapshot?.zones || [];
  const selectedZone = useMemo(
    () => zones.find((z) => z.zone_id === zoneId) || zones[0],
    [zones, zoneId]
  );

  useEffect(() => {
    if (selectedZone?.auction_floor_core && bidAmount < selectedZone.auction_floor_core) {
      setBidAmount(Number(selectedZone.auction_floor_core));
    }
  }, [selectedZone, bidAmount]);

  const grossFixedCore = useMemo(() => {
    if (!selectedZone) return 0;
    const discPct = Number(selectedZone.package_discounts?.[String(durationDays)] || 0);
    return Math.round(Number(selectedZone.base_daily_core || 50000) * durationDays * (1 - discPct / 100));
  }, [selectedZone, durationDays]);

  const handlePreviewVoucher = async () => {
    if (!voucherCode.trim()) return;
    setErrorMsg('');
    const res = await fetch('/api/sponsored/vouchers/preview', {
      method: 'POST',
      headers: getMemberAuthHeaders(),
      body: JSON.stringify({
        code: voucherCode.trim(),
        subtotal_core: grossFixedCore,
        advertiser_type: 'INTERNAL_SHOP',
      }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      setVoucherPreview(null);
      setErrorMsg(json?.error || t('sponsored.seller.voucherInvalid'));
    } else {
      setVoucherPreview({ discountCore: json.discountCore, finalCore: json.finalCore });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    try {
      const endpoint = mode === 'FIXED' ? '/api/sponsored/purchase' : '/api/sponsored/bids';
      const payload =
        mode === 'FIXED'
          ? {
              advertiser_type: 'INTERNAL_SHOP',
              zone_id: zoneId,
              target_industry_id: zoneId === 'CATEGORY_SEARCH_TOP' ? targetIndustryId : '',
              product_id: zoneId === 'FEATURED_STORES_STRIP' ? null : productId,
              duration_days: durationDays,
              wallet_source: walletSource,
              auto_renew: autoRenew,
              voucher_code: voucherCode.trim() || undefined,
            }
          : {
              advertiser_type: 'INTERNAL_SHOP',
              zone_id: zoneId,
              target_industry_id: zoneId === 'CATEGORY_SEARCH_TOP' ? targetIndustryId : '',
              product_id: zoneId === 'FEATURED_STORES_STRIP' ? null : productId,
              bid_amount_core: bidAmount,
              wallet_source: walletSource,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getMemberAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setErrorMsg(mapPlatformWalletErrorCode(json?.code || json?.error, t, json?.error || `HTTP ${res.status}`));
        return;
      }
      setVoucherPreview(null);
      setVoucherCode('');
      onNotify?.(
        mode === 'FIXED'
          ? t('sponsored.seller.purchaseSuccess')
          : t('sponsored.seller.bidSuccess', { rank: json.projected_rank || 1, max: json.max_slots || 4 })
      );
      await loadSnapshot();
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleRenew = async (campId: string) => {
    await fetch(`/api/sponsored/campaigns/${encodeURIComponent(campId)}/toggle-renew`, {
      method: 'POST',
      headers: getMemberAuthHeaders(),
    });
    await loadSnapshot();
  };

  const handleRaiseBid = async (bid: any) => {
    if (!platformWalletEnabled) {
      setErrorMsg(t('pw.errPlatformWalletDisabled'));
      return;
    }
    const step = Number(selectedZone?.min_bid_step_core || 5000);
    const nextBid = Number(bid.bid_amount_core || 0) + step;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/sponsored/bids', {
        method: 'POST',
        headers: getMemberAuthHeaders(),
        body: JSON.stringify({
          advertiser_type: 'INTERNAL_SHOP',
          zone_id: bid.zone_id,
          existing_bid_id: bid.id,
          bid_amount_core: nextBid,
          wallet_source: bid.wallet_source,
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        setErrorMsg(mapPlatformWalletErrorCode(json?.code || json?.error, t, json?.error || `HTTP ${res.status}`));
      } else {
        onNotify?.(t('sponsored.seller.bidRaised', { amount: formatNumber(nextBid), unit }));
        await loadSnapshot();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const seller = snapshot?.seller;
  const member = snapshot?.member;
  const config = snapshot?.config;
  const campaigns: any[] = snapshot?.campaigns || [];
  const bids: any[] = snapshot?.bids || [];
  const products: any[] = seller?.products || [];
  const finalPayableCore = voucherPreview ? voucherPreview.finalCore : grossFixedCore;

  return (
    <div className="space-y-4 max-w-full overflow-x-clip">
      {/* Header & Wallet Balances */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#ee4d2d] to-amber-500 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {t('sponsored.seller.title')}
            </h2>
            <p className="m-0 text-xs text-slate-500 dark:text-slate-400 truncate">
              {t('sponsored.seller.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {platformWalletEnabled && (
            <>
              <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                <Coins className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                {t('sponsored.seller.memberWalletLabel')}: {formatNumber(Number(member?.balance_core || 0))} {unit}
              </div>
              {config?.allow_seller_revenue_wallet && (
                <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                  {t('sponsored.seller.revenueWalletLabel')}: {formatNumber(Number(seller?.available_balance_core || 0))} {unit}
                </div>
              )}
            </>
          )}
          <button
            type="button"
            onClick={loadSnapshot}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('sponsored.admin.refreshBtn')}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!platformWalletEnabled && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-extrabold">{t('pw.pausedTitle')}</div>
            <p className="m-0 text-[11px] opacity-90">{t('pw.sellerPausedTab')}</p>
          </div>
        </div>
      )}

      {/* 3-Step Single-Screen Booking Builder */}
      {platformWalletEnabled && (
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4"
      >
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          {/* Step 1: Zone & Targeting */}
          <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="font-extrabold text-slate-900 dark:text-white">
              {t('sponsored.seller.step1Title')}
            </div>
            <div className="space-y-1.5">
              {zones.map((z) => (
                <button
                  key={z.zone_id}
                  type="button"
                  onClick={() => setZoneId(z.zone_id)}
                  className={`w-full text-left p-2 rounded-lg border transition cursor-pointer ${
                    zoneId === z.zone_id
                      ? 'border-[#ee4d2d] bg-orange-50 dark:bg-orange-950/30'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {pickBilingualRecordField(language, z.name_vi, z.name_en)}
                  </div>
                  <div className="text-[10.5px] text-slate-500 tabular-nums">
                    {formatNumber(Number(z.base_daily_core || 0))} {unit}/{t('sellerPanelsExt.dayShort')} •{' '}
                    {t('sellerPanelsExt.maxSlotsShort', { count: z.max_slots })}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Step 2: Product + Fixed Package OR Daily Auction */}
          <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="font-extrabold text-slate-900 dark:text-white">
              {t('sponsored.seller.step2Title')}
            </div>

            {zoneId !== 'FEATURED_STORES_STRIP' && (
              <div>
                <label className="block font-bold mb-1">{t('sponsored.seller.selectProductLabel')}</label>
                <select
                  value={productId}
                  onChange={(e) => {
                    setProductId(e.target.value);
                    const found = products.find((p) => p.id === e.target.value);
                    if (found?.industry_id) setTargetIndustryId(found.industry_id);
                  }}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({formatNumber(Number(p.price_core || 0))} • {t('sponsored.seller.stockLabel')}: {p.stock_quantity})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setMode('FIXED')}
                className={`py-1.5 px-2 rounded-lg font-bold border inline-flex items-center justify-center gap-1 cursor-pointer ${
                  mode === 'FIXED'
                    ? 'bg-[#ee4d2d] text-white border-[#ee4d2d]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sponsored.seller.modeFixed')}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('AUCTION')}
                className={`py-1.5 px-2 rounded-lg font-bold border inline-flex items-center justify-center gap-1 cursor-pointer ${
                  mode === 'AUCTION'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Gavel className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sponsored.seller.modeAuction')}</span>
              </button>
            </div>

            {mode === 'FIXED' ? (
              <div className="space-y-2">
                <div className="grid grid-cols-4 gap-1.5">
                  {[1, 3, 7, 30].map((d) => {
                    const disc = Number(selectedZone?.package_discounts?.[String(d)] || 0);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setDurationDays(d);
                          setVoucherPreview(null);
                        }}
                        className={`p-1.5 rounded-lg border text-center cursor-pointer ${
                          durationDays === d
                            ? 'border-[#ee4d2d] bg-orange-50 dark:bg-orange-950/40 font-black text-[#ee4d2d]'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                        }`}
                      >
                        <div>{t('sellerPanelsExt.daysShortCount', { count: d })}</div>
                        {disc > 0 && <div className="text-[9.5px] text-emerald-600">-{disc}%</div>}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                    placeholder={t('sponsored.seller.voucherPlaceholder')}
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono uppercase"
                  />
                  <button
                    type="button"
                    onClick={handlePreviewVoucher}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Ticket className="w-3 h-3" aria-hidden="true" />
                    <span>{t('sponsored.seller.applyVoucherBtn')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="block font-bold">
                  {t('sponsored.seller.bidAmountLabel', {
                    date: snapshot?.tomorrow_auction_date || '',
                    unit,
                  })}
                </label>
                <input
                  type="number"
                  min={selectedZone?.auction_floor_core || 1000}
                  step={selectedZone?.min_bid_step_core || 5000}
                  value={bidAmount}
                  onChange={(e) => setBidAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono font-bold"
                />
                <p className="m-0 text-[10.5px] text-slate-500">
                  {t('sponsored.seller.auctionRefundGuarantee')}
                </p>
              </div>
            )}
          </div>

          {/* Step 3: Wallet & Activate */}
          <div className="space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="font-extrabold text-slate-900 dark:text-white">
                {t('sponsored.seller.step3Title')}
              </div>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
                  <input
                    type="radio"
                    name="spWallet"
                    checked={walletSource === 'MEMBER_CORE'}
                    onChange={() => setWalletSource('MEMBER_CORE')}
                  />
                  <span className="font-bold">{t('sponsored.seller.memberWalletLabel')}</span>
                </label>
                {config?.allow_seller_revenue_wallet && (
                  <label className="flex items-center gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer">
                    <input
                      type="radio"
                      name="spWallet"
                      checked={walletSource === 'SELLER_REVENUE'}
                      onChange={() => setWalletSource('SELLER_REVENUE')}
                    />
                    <span className="font-bold">{t('sponsored.seller.revenueWalletLabel')}</span>
                  </label>
                )}
              </div>
              {mode === 'FIXED' && (
                <label className="flex items-center gap-2 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={autoRenew}
                    onChange={(e) => setAutoRenew(e.target.checked)}
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {t('sponsored.seller.autoRenewLabel')}
                  </span>
                </label>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-between font-extrabold">
                <span>{t('sponsored.seller.totalLabel')}</span>
                <span className="text-sm text-[#ee4d2d] tabular-nums">
                  {formatNumber(mode === 'FIXED' ? finalPayableCore : bidAmount)} {unit}
                </span>
              </div>
              <button
                type="submit"
                disabled={submitting || (zoneId !== 'FEATURED_STORES_STRIP' && !productId)}
                className="w-full py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-extrabold cursor-pointer disabled:opacity-50"
              >
                {mode === 'FIXED' ? t('sponsored.seller.activateNowBtn') : t('sponsored.seller.placeBidBtn')}
              </button>
            </div>
          </div>
        </div>
      </form>
      )}

      {/* Active Campaigns & ROAS Analytics Table (Rule 9: table-fixed w-full) */}
      <div
        tabIndex={0}
        role="region"
        aria-label={t('sponsored.seller.campaignsTableTitle')}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
      >
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-emerald-500" aria-hidden="true" />
          <h3 className="m-0 text-xs font-extrabold uppercase tracking-wider">
            {t('sponsored.seller.campaignsTableTitle')}
          </h3>
        </div>
        <table className="table-fixed w-full text-left text-xs border-collapse">
          <caption className="sr-only">{t('sponsored.seller.campaignsTableTitle')}</caption>
          <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10.5px] uppercase text-slate-500">
            <tr>
              <th className="w-[26%] px-2 py-2 font-bold">{t('sponsored.admin.colCampaign')}</th>
              <th className="w-[18%] px-2 py-2 font-bold">{t('sponsored.admin.colZone')}</th>
              <th className="w-[16%] px-2 py-2 font-bold">{t('sponsored.admin.colStatusAi')}</th>
              <th className="w-[24%] px-2 py-2 font-bold">{t('sponsored.seller.colRoas')}</th>
              <th className="w-[16%] px-2 py-2 font-bold text-right">{t('sponsored.seller.autoRenewShort')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {campaigns.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                  {t('sponsored.seller.emptyCampaigns')}
                </td>
              </tr>
            ) : (
              campaigns.map((c) => {
                const roas =
                  Number(c.total_paid_core || 0) > 0
                    ? (Number(c.attributed_revenue_core || 0) / Number(c.total_paid_core)).toFixed(2)
                    : '∞';
                return (
                  <tr key={c.id}>
                    <td
                      className="px-2 py-2 font-bold truncate"
                      title={c.product_title || pickBilingualRecordField(language, c.ext_title_vi, c.ext_title_en)}
                    >
                      {c.product_title || pickBilingualRecordField(language, c.ext_title_vi, c.ext_title_en) || c.id}
                    </td>
                    <td className="px-2 py-2 font-mono text-[10.5px] truncate">{c.zone_id}</td>
                    <td className="px-2 py-2">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-bold text-[10px]">
                        {c.status}
                      </span>
                    </td>
                    <td className="px-2 py-2 tabular-nums text-[11px]">
                      {c.advertiser_type === 'EXTERNAL_PARTNER' ? (
                        <span>
                          {c.impressions_count} → {c.clicks_count} · {t('sponsored.portal.externalClicksOnly')}
                        </span>
                      ) : Number(c.attributed_orders_count || 0) > 0 ? (
                        <span>
                          {c.impressions_count} → {c.clicks_count} → {c.attributed_orders_count} (ROAS {roas}x)
                        </span>
                      ) : (
                        <span>
                          {c.impressions_count} → {c.clicks_count} · {t('sponsored.seller.noAttributedOrders')}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      {c.purchase_mode === 'FIXED' && (
                        <button
                          type="button"
                          onClick={() => handleToggleRenew(c.id)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                            Number(c.auto_renew) === 1
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <RotateCw className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {Number(c.auto_renew) === 1
                              ? t('sellerPanelsExt.statusOn')
                              : t('sellerPanelsExt.statusOff')}
                          </span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* My Daily Auction Bids */}
      {bids.length > 0 && (
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/50 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="m-0 text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
            <Gavel className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            <span>{t('sponsored.seller.myBidsTitle')}</span>
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {bids.map((b) => (
              <div key={b.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-bold">{b.auction_date}</span> •{' '}
                  <span className="font-mono text-[11px]">{b.zone_id}</span> •{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">
                    {formatNumber(Number(b.bid_amount_core || 0))} {unit}
                  </strong>
                  {b.projected_rank && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold text-[10px]">
                      #{b.projected_rank}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] font-bold">{b.hold_status}</span>
                  {b.hold_status === 'HELD' && (
                    <button
                      type="button"
                      onClick={() => handleRaiseBid(b)}
                      disabled={submitting}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[10.5px] font-bold cursor-pointer"
                    >
                      +{formatNumber(Number(selectedZone?.min_bid_step_core || 5000))} {unit}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerSponsoredManager;
