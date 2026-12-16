import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Sparkles,
  Gavel,
  Zap,
  Wallet,
  Upload,
  ExternalLink,
  ShieldCheck,
  Store,
  Ticket,
  AlertTriangle,
  Eye,
  LogIn,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { getStorefrontLocaleTag, pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { mapPlatformWalletErrorCode } from '../../utils/brandRuntime';
import type { UserProfile } from '../../types/game';
import {
  compressAdImageToWebp,
  getMemberAuthHeaders,
  type SponsoredZoneId,
} from '../../services/sponsoredService';
import {
  ExternalSponsoredLeaveDialog,
  type ExternalSponsoredTarget,
} from './ExternalSponsoredLeaveDialog';

export interface SponsoredAdsPortalViewProps {
  currentUser: UserProfile | null;
  onBackHome: () => void;
  onOpenAuth: () => void;
  onOpenWallet: () => void;
  onOpenSellerSponsored: () => void;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const SponsoredAdsPortalView: React.FC<SponsoredAdsPortalViewProps> = ({
  currentUser,
  onBackHome,
  onOpenAuth,
  onOpenWallet,
  onOpenSellerSponsored,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
  const numLocale = getStorefrontLocaleTag(language);
  const { brand, platformWalletEnabled } = useBrand();
  const unit = brand.coreUnitName || 'Core';

  const [publicZones, setPublicZones] = useState<any[]>([]);
  const [tomorrowDate, setTomorrowDate] = useState('');
  const [mySnapshot, setMySnapshot] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [previewLeaveTarget, setPreviewLeaveTarget] = useState<ExternalSponsoredTarget | null>(null);

  // Form fields
  const [zoneId, setZoneId] = useState<SponsoredZoneId>('FEATURED_STORES_STRIP');
  const [mode, setMode] = useState<'FIXED' | 'AUCTION'>('FIXED');
  const [durationDays, setDurationDays] = useState<number>(3);
  const [bidAmount, setBidAmount] = useState<number>(45000);
  const [extTitleVi, setExtTitleVi] = useState('');
  const [extTitleEn, setExtTitleEn] = useState('');
  const [extDescVi, setExtDescVi] = useState('');
  const [extDescEn, setExtDescEn] = useState('');
  const [extTargetUrl, setExtTargetUrl] = useState('');
  const [extImageUrl, setExtImageUrl] = useState('');
  const [imgMeta, setImgMeta] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherPreview, setVoucherPreview] = useState<{ discountCore: number; finalCore: number } | null>(null);

  const loadData = useCallback(async () => {
    try {
      const zRes = await fetch('/api/sponsored/zones');
      const zJson: any = await zRes.json().catch(() => ({}));
      if (zRes.ok && zJson?.success) {
        setPublicZones(zJson.zones || []);
        setTomorrowDate(zJson.tomorrow_auction_date || '');
      }
      if (currentUser?.id) {
        const mRes = await fetch(`/api/sponsored/my?_t=${Date.now()}`, {
          headers: getMemberAuthHeaders(),
          cache: 'no-store',
        });
        const mJson: any = await mRes.json().catch(() => ({}));
        if (mRes.ok && mJson?.success) setMySnapshot(mJson);
      } else {
        setMySnapshot(null);
      }
    } catch {}
  }, [currentUser?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedZone = useMemo(
    () => publicZones.find((z) => z.zone_id === zoneId) || publicZones[0],
    [publicZones, zoneId]
  );

  useEffect(() => {
    if (selectedZone?.auction_floor_core && bidAmount < selectedZone.auction_floor_core) {
      setBidAmount(Number(selectedZone.auction_floor_core));
    }
  }, [selectedZone, bidAmount]);

  const grossFixedCore = useMemo(() => {
    if (!selectedZone) return 0;
    const disc = Number(selectedZone.package_discounts?.[String(durationDays)] || 0);
    return Math.round(Number(selectedZone.base_daily_core || 50000) * durationDays * (1 - disc / 100));
  }, [selectedZone, durationDays]);

  const previewDomain = useMemo(() => {
    try {
      const u = new URL(extTargetUrl.trim());
      return u.hostname.replace(/^www\./i, '');
    } catch {
      return 'partner.example.com';
    }
  }, [extTargetUrl]);

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    const res = await compressAdImageToWebp(file, 480, 480);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setExtImageUrl(res.dataUrl);
    setImgMeta(`WebP ${res.sizeKb} KB`);
  };

  const handlePreviewVoucher = async () => {
    if (!voucherCode.trim()) return;
    setErrorMsg('');
    const res = await fetch('/api/sponsored/vouchers/preview', {
      method: 'POST',
      headers: getMemberAuthHeaders(),
      body: JSON.stringify({
        code: voucherCode.trim(),
        subtotal_core: grossFixedCore,
        advertiser_type: 'EXTERNAL_PARTNER',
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
    if (!platformWalletEnabled) {
      setErrorMsg(t('pw.errPlatformWalletDisabled'));
      return;
    }
    if (!currentUser?.id) {
      onOpenAuth();
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const endpoint = mode === 'FIXED' ? '/api/sponsored/purchase' : '/api/sponsored/bids';
      const payload =
        mode === 'FIXED'
          ? {
              advertiser_type: 'EXTERNAL_PARTNER',
              zone_id: zoneId,
              duration_days: durationDays,
              wallet_source: 'MEMBER_CORE',
              voucher_code: voucherCode.trim() || undefined,
              ext_title_vi: extTitleVi.trim(),
              ext_title_en: extTitleEn.trim() || extTitleVi.trim(),
              ext_desc_vi: extDescVi.trim(),
              ext_desc_en: extDescEn.trim() || extDescVi.trim(),
              ext_image_url: extImageUrl.trim(),
              ext_target_url: extTargetUrl.trim(),
            }
          : {
              advertiser_type: 'EXTERNAL_PARTNER',
              zone_id: zoneId,
              bid_amount_core: bidAmount,
              wallet_source: 'MEMBER_CORE',
              ext_title_vi: extTitleVi.trim(),
              ext_title_en: extTitleEn.trim() || extTitleVi.trim(),
              ext_desc_vi: extDescVi.trim(),
              ext_desc_en: extDescEn.trim() || extDescVi.trim(),
              ext_image_url: extImageUrl.trim(),
              ext_target_url: extTargetUrl.trim(),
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
      onShowToast(
        mode === 'FIXED'
          ? t('sponsored.portal.submitFixedSuccess')
          : t('sponsored.seller.bidSuccess', { rank: json.projected_rank || 1, max: json.max_slots || 4 }),
        'success'
      );
      setExtTitleVi('');
      setExtTitleEn('');
      setExtDescVi('');
      setExtDescEn('');
      setExtTargetUrl('');
      setVoucherCode('');
      setVoucherPreview(null);
      await loadData();
    } finally {
      setSubmitting(false);
    }
  };

  const myCampaigns: any[] = mySnapshot?.campaigns || [];
  const finalPayable = voucherPreview ? voucherPreview.finalCore : grossFixedCore;

  return (
    <div translate="no" className="notranslate max-w-6xl mx-auto px-3 sm:px-4 py-4 space-y-5">
      {/* Breadcrumb */}
      <nav aria-label={t('termsPage.breadcrumbsAriaLabel')} className="text-xs text-slate-500">
        <ol className="flex items-center gap-1.5 list-none p-0 m-0">
          <li>
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1 text-[#ee4d2d] font-bold hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('termsPage.breadcrumbHome')}</span>
            </button>
          </li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="font-semibold text-slate-800 dark:text-slate-100">
            {t('sponsored.portal.breadcrumbTitle')}
          </li>
        </ol>
      </nav>

      {/* Hero Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#ee4d2d] via-[#f05d40] to-amber-500 p-5 sm:p-6 text-white shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-extrabold">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('sponsored.portal.heroBadge')}</span>
          </span>
          <h1 className="m-0 text-xl sm:text-2xl font-black tracking-tight">
            {t('sponsored.portal.heroTitle')}
          </h1>
          <p className="m-0 text-xs sm:text-sm text-white/90 max-w-2xl leading-relaxed">
            {t('sponsored.portal.heroSubtitle', { brand: brand.brandName, unit })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {platformWalletEnabled ? (
            currentUser ? (
              <button
                type="button"
                onClick={onOpenWallet}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white text-[#ee4d2d] font-extrabold text-xs shadow-sm hover:bg-orange-50 cursor-pointer"
              >
                <Wallet className="w-4 h-4" aria-hidden="true" />
                <span>
                  {t('sponsored.portal.topupCoreBtn', {
                    balance: Number(mySnapshot?.member?.balance_core ?? currentUser.wallet_balance ?? 0).toLocaleString(numLocale),
                    unit,
                  })}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white text-[#ee4d2d] font-extrabold text-xs shadow-sm hover:bg-orange-50 cursor-pointer"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>{t('sponsored.portal.loginToBookBtn')}</span>
              </button>
            )
          ) : null}
          <button
            type="button"
            onClick={onOpenSellerSponsored}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-950/30 hover:bg-slate-950/45 border border-white/30 text-white font-bold text-xs cursor-pointer"
          >
            <Store className="w-4 h-4" aria-hidden="true" />
            <span>{t('sponsored.portal.internalSellerLink')}</span>
          </button>
        </div>
      </div>

      {!platformWalletEnabled && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <div className="font-extrabold">{t('pw.pausedTitle')}</div>
            <p className="m-0 text-[11px] opacity-90">{t('pw.pausedDesc')}</p>
          </div>
        </div>
      )}

      {/* 3 Zones Public Pricing & Availability Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {publicZones.map((z) => (
          <button
            key={z.zone_id}
            type="button"
            onClick={() => setZoneId(z.zone_id)}
            className={`rounded-2xl border p-4 text-left transition cursor-pointer space-y-2 ${
              zoneId === z.zone_id
                ? 'border-[#ee4d2d] bg-orange-50/50 dark:bg-orange-950/20 ring-1 ring-[#ee4d2d]'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-orange-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                {pickBilingualRecordField(language, z.name_vi, z.name_en)}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                {t('sponsored.portal.freeSlotsBadge', {
                  free: z.available_fixed_slots ?? z.max_slots,
                  max: z.max_slots,
                })}
              </span>
            </div>
            <div className="text-sm font-black text-[#ee4d2d] tabular-nums">
              {Number(z.base_daily_core || 0).toLocaleString(numLocale)} {unit}
              <span className="text-[11px] font-medium text-slate-500"> / {t('sponsored.portal.perDay')}</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('sponsored.portal.floorBidHint', {
                floor: Number(z.auction_floor_core || 0).toLocaleString(numLocale),
                unit,
                bids: z.tomorrow_bids_count || 0,
              })}
            </div>
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main 2-Column Creator + Live Card Preview */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <h2 className="m-0 text-sm font-extrabold text-slate-900 dark:text-white">
              {t('sponsored.portal.creatorTitle')}
            </h2>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setMode('FIXED')}
                className={`px-3 py-1 rounded-lg font-bold border inline-flex items-center gap-1 cursor-pointer ${
                  mode === 'FIXED'
                    ? 'bg-[#ee4d2d] text-white border-[#ee4d2d]'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sponsored.seller.modeFixed')}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('AUCTION')}
                className={`px-3 py-1 rounded-lg font-bold border inline-flex items-center gap-1 cursor-pointer ${
                  mode === 'AUCTION'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <Gavel className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sponsored.seller.modeAuction')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold mb-1">{t('sponsored.portal.titleViLabel')} *</label>
              <input
                type="text"
                required
                maxLength={90}
                value={extTitleVi}
                onChange={(e) => setExtTitleVi(e.target.value)}
                placeholder={t('sponsored.portal.titleViPlaceholder')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sponsored.portal.titleEnLabel')}</label>
              <input
                type="text"
                maxLength={90}
                value={extTitleEn}
                onChange={(e) => setExtTitleEn(e.target.value)}
                placeholder={t('sponsored.portal.titleEnPlaceholder')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sponsored.portal.descViLabel')}</label>
              <input
                type="text"
                maxLength={180}
                value={extDescVi}
                onChange={(e) => setExtDescVi(e.target.value)}
                placeholder={t('sponsored.portal.descViPlaceholder')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sponsored.portal.descEnLabel')}</label>
              <input
                type="text"
                maxLength={180}
                value={extDescEn}
                onChange={(e) => setExtDescEn(e.target.value)}
                placeholder={t('sponsored.portal.descEnPlaceholder')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">{t('sponsored.portal.targetUrlLabel')} *</label>
            <input
              type="url"
              required
              value={extTargetUrl}
              onChange={(e) => setExtTargetUrl(e.target.value)}
              placeholder={t('sponsored.portal.urlPlaceholder')}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono"
            />
            <p className="m-0 mt-1 text-[11px] text-slate-500">{t('sponsored.portal.targetUrlHint')}</p>
          </div>

          <div>
            <label className="block font-bold mb-1">{t('sponsored.portal.imageLabel')} *</label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 hover:border-[#ee4d2d] font-bold cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#ee4d2d]" aria-hidden="true" />
                <span>{t('sponsored.portal.uploadWebpBtn')}</span>
                <input
                  type="file"
                  accept="image/webp,image/png,image/jpeg"
                  onChange={handleImageFileChange}
                  className="hidden"
                />
              </label>
              <input
                type="url"
                value={extImageUrl.startsWith('data:') ? '' : extImageUrl}
                onChange={(e) => {
                  setExtImageUrl(e.target.value);
                  setImgMeta('');
                }}
                placeholder="https://.../logo.webp"
                className="flex-1 min-w-[180px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono"
              />
              {imgMeta && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold text-[10.5px]">
                  {imgMeta}
                </span>
              )}
            </div>
          </div>

          {mode === 'FIXED' ? (
            <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="grid grid-cols-4 gap-2">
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
                      className={`p-2 rounded-xl border text-center cursor-pointer ${
                        durationDays === d
                          ? 'border-[#ee4d2d] bg-orange-50 dark:bg-orange-950/30 font-black text-[#ee4d2d]'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div>{d} {t('sponsored.portal.daysUnit')}</div>
                      {disc > 0 && <div className="text-[10px] text-emerald-600">-{disc}%</div>}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                  placeholder={t('sponsored.seller.voucherPlaceholder')}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={handlePreviewVoucher}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('sponsored.seller.applyVoucherBtn')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block font-bold">
                {t('sponsored.seller.bidAmountLabel', { date: tomorrowDate, unit })}
              </label>
              <input
                type="number"
                min={selectedZone?.auction_floor_core || 1000}
                step={selectedZone?.min_bid_step_core || 5000}
                value={bidAmount}
                onChange={(e) => setBidAmount(Number(e.target.value))}
                className="w-full rounded-xl border border-indigo-300 dark:border-indigo-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 font-mono font-bold"
              />
              <p className="m-0 text-[11px] text-slate-500">{t('sponsored.seller.auctionRefundGuarantee')}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <div className="text-[11px] text-slate-500">{t('sponsored.seller.totalLabel')}</div>
              <div className="text-lg font-black text-[#ee4d2d] tabular-nums">
                {(mode === 'FIXED' ? finalPayable : bidAmount).toLocaleString(numLocale)} {unit}
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting || !platformWalletEnabled}
              className="px-5 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-extrabold text-xs shadow-sm cursor-pointer disabled:opacity-50"
            >
              {currentUser
                ? mode === 'FIXED'
                  ? t('sponsored.seller.activateNowBtn')
                  : t('sponsored.seller.placeBidBtn')
                : t('sponsored.portal.loginToBookBtn')}
            </button>
          </div>
        </div>

        {/* Live Card Preview (Right Column) */}
        <div className="lg:col-span-5 rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900 dark:text-white">
              <Eye className="w-4 h-4 text-amber-500" aria-hidden="true" />
              <span>{t('sponsored.portal.livePreviewTitle')}</span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300">
              {zoneId}
            </span>
          </div>

          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/30 dark:bg-slate-800/80 p-3 max-w-[260px] mx-auto space-y-2.5">
            <div className="relative aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
              <img
                src={extImageUrl || '/logo.webp'}
                alt={extTitleVi || 'Preview'}
                className="w-full h-full object-cover"
              />
              <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9.5px] font-extrabold">
                {t('sponsored.badges.externalSite')}
              </span>
            </div>
            <div>
              <div className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-2">
                {pickBilingualRecordField(language, extTitleVi, extTitleEn) ||
                  t('sponsored.portal.previewDefaultTitle')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {previewDomain}
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setPreviewLeaveTarget({
                  campaignId: 'preview',
                  title: extTitleVi || 'Preview',
                  domain: previewDomain,
                  url: /^https:\/\//i.test(extTargetUrl.trim())
                    ? extTargetUrl.trim()
                    : `https://${previewDomain}`,
                })
              }
              className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('sponsored.portal.testLeaveDialogBtn')}</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>

          <p className="m-0 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            {t('sponsored.portal.safetySummaryNote', { brand: brand.brandName })}
          </p>
        </div>
      </form>

      {/* Own External Campaigns Table */}
      {myCampaigns.length > 0 && (
        <div
          tabIndex={0}
          role="region"
          aria-label={t('sponsored.seller.campaignsTableTitle')}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
        >
          <h3 className="m-0 text-xs font-extrabold uppercase tracking-wider">
            {t('sponsored.seller.campaignsTableTitle')}
          </h3>
          <table className="table-fixed w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10.5px] uppercase text-slate-500">
              <tr>
                <th className="w-[30%] px-2 py-2 font-bold">{t('sponsored.admin.colCampaign')}</th>
                <th className="w-[20%] px-2 py-2 font-bold">{t('sponsored.admin.colZone')}</th>
                <th className="w-[18%] px-2 py-2 font-bold">{t('sponsored.admin.colStatusAi')}</th>
                <th className="w-[16%] px-2 py-2 font-bold">{t('sponsored.admin.colFinance')}</th>
                <th className="w-[16%] px-2 py-2 font-bold text-right">{t('sponsored.admin.kpiPerf')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {myCampaigns.map((c) => (
                <tr key={c.id}>
                  <td className="px-2 py-2 font-bold truncate">{c.ext_title_vi || c.product_title || c.id}</td>
                  <td className="px-2 py-2 font-mono text-[10.5px] truncate">{c.zone_id}</td>
                  <td className="px-2 py-2 font-bold text-[10.5px]">{c.status} / {c.moderation_status}</td>
                  <td className="px-2 py-2 tabular-nums">
                    {Number(c.total_paid_core || 0).toLocaleString(numLocale)} {unit}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {c.impressions_count}v / {c.clicks_count}c ({t('sponsored.portal.externalClicksOnly')})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ExternalSponsoredLeaveDialog
        target={previewLeaveTarget}
        onClose={() => setPreviewLeaveTarget(null)}
      />
    </div>
  );
};

export default SponsoredAdsPortalView;
