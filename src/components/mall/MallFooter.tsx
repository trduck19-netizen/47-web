import React from 'react';
import { Send, Smartphone, Store } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { LanguageSelector } from '../LanguageSelector';
import { getSellerPortalHref, getStorefrontLangPrefix, pickCmsLocaleOverride } from '../../i18n/storefrontMultilangText';
import type { CommercePolicyType } from '../../data/commercePoliciesData';
import { LegalEntityIdentityBlock } from '../legal/LegalEntityIdentityBlock';
import { buildExternalGuideUrl } from '../../guide/guideRouting';

export interface MallFooterBrandInfo {
  name: string;
  logoUrl?: string;
  hotline: string;
  coreUnitName: string;
  copyrightHolder?: string;
}

export interface MallFooterBannerInfo {
  imageUrl?: string;
  imageSrcSet?: string;
  imageAlt?: string;
  linkUrl?: string;
  linkTarget?: string;
  linkType?: string;
}

export interface MallFooterProps {
  isDark: boolean;
  shopBrand: MallFooterBrandInfo;
  banner?: MallFooterBannerInfo;
  showPeerMarketNav: boolean;
  showPlatformSolutions?: boolean;
  showDealHunter?: boolean;
  platformWalletEnabled?: boolean;
  onBannerClick?: () => void;
  onNavigateHome: () => void;
  onNavigateStore: () => void;
  onOpenWallet: () => void;
  onNavigateMissions: () => void;
  onNavigateUtilities: () => void;
  onNavigatePeerMarket: () => void;
  onNavigateDealHunter?: () => void;
  onOpenSellerPortal: () => void;
  onNavigateSellerRules: () => void;
  onNavigateProhibited: () => void;
  onNavigatePlatformSolutions: () => void;
  onNavigateSponsoredAds?: () => void;
  onNavigateSupport: () => void;
  onNavigateTerms: () => void;
  onNavigatePrivacy: () => void;
  onNavigatePolicy?: (type: CommercePolicyType) => void;
  onOpenGuarantee: () => void;
  onShowHotline: () => void;
  onNavigateTelegram: () => void;
  onOpenDownloadApp?: () => void;
}

export const MallFooter: React.FC<MallFooterProps> = ({
  isDark,
  shopBrand,
  banner,
  showPeerMarketNav,
  showPlatformSolutions = true,
  showDealHunter = false,
  platformWalletEnabled,
  onBannerClick,
  onNavigateHome,
  onNavigateStore,
  onOpenWallet,
  onNavigateMissions,
  onNavigateUtilities,
  onNavigatePeerMarket,
  onNavigateDealHunter,
  onOpenSellerPortal,
  onNavigateSellerRules,
  onNavigateProhibited,
  onNavigatePlatformSolutions,
  onNavigateSponsoredAds,
  onNavigateSupport,
  onNavigateTerms,
  onNavigatePrivacy,
  onNavigatePolicy,
  onOpenGuarantee,
  onShowHotline,
  onNavigateTelegram,
  onOpenDownloadApp,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled: ctxWalletEnabled } = useBrand();
  const effectiveWalletEnabled = platformWalletEnabled ?? ctxWalletEnabled;
  const langPrefix = getStorefrontLangPrefix(language);

  const handleSpaLink =
    (action: () => void) => (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
        e.preventDefault();
        action();
      }
    };

  const linkClass =
    'inline-flex items-center min-h-[24px] min-w-0 break-words hover:text-[#ee4d2d] focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-2 rounded transition text-left cursor-pointer';

  const paymentBadges = [
    { label: 'VietQR', cls: 'text-blue-700 dark:text-blue-300' },
    { label: 'SePay', cls: 'text-emerald-700 dark:text-emerald-300' },
    { label: 'MoMo', cls: 'text-pink-700 dark:text-pink-300' },
    { label: 'Crypto (USDT)', cls: 'text-amber-600 dark:text-amber-300' },
    { label: 'Alipay', cls: 'text-sky-600 dark:text-sky-300' },
    ...(effectiveWalletEnabled
      ? [
          {
            label: t('mall.footer.walletCore', { coreUnit: shopBrand.coreUnitName || 'Core' }),
            cls: 'text-[#ee4d2d]',
          },
        ]
      : []),
  ];

  const shippingBadges = [
    { label: 'GHTK', cls: 'text-emerald-700 dark:text-emerald-300' },
    { label: 'GHN', cls: 'text-orange-600 dark:text-orange-300' },
    { label: 'Viettel Post', cls: 'text-red-600 dark:text-red-400' },
    { label: t('mall.footer.instantDeliveryBadge'), cls: 'text-indigo-700 dark:text-indigo-300' },
  ];

  return (
    <footer
      className={`w-full border-t-4 border-[#ee4d2d] mt-8 pb-24 sm:pb-10 text-xs ${
        isDark
          ? 'bg-slate-900 border-b border-slate-800 text-slate-300'
          : 'bg-[#fbfbfb] border-b border-slate-200 text-slate-600'
      }`}
    >
      <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10 space-y-6">
        {/* Optional Admin CMS Partner Banner */}
        {banner?.imageUrl && (
          <div
            onClick={() => banner.linkUrl && onBannerClick?.()}
            className={`rounded-xl overflow-hidden shadow-xs mb-2 ${
              banner.linkUrl ? 'cursor-pointer hover:opacity-95' : ''
            }`}
          >
            <img
              src={banner.imageUrl}
              srcSet={banner.imageSrcSet}
              sizes="(max-width: 768px) 100vw, 1200px"
              width={1200}
              height={160}
              loading="lazy"
              decoding="async"
              alt={banner.imageAlt || shopBrand.name}
              onError={(e) => {
                const img = e.currentTarget;
                if (img.dataset.fallbackApplied === '1') return;
                img.dataset.fallbackApplied = '1';
                img.removeAttribute('srcset');
                img.src = '/package-placeholder.svg';
              }}
              className="w-full h-auto max-h-[140px] sm:max-h-[180px] object-cover"
            />
          </div>
        )}

        {/* TIER 1: Clean 4-Column Role-Based Grid (Brand | Shopping | Sellers | Support) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Column 1: Dynamic Brand Identity & Language Switcher */}
          <div className="space-y-3 min-w-0">
            <a
              href={`${langPrefix}/`}
              onClick={handleSpaLink(onNavigateHome)}
              className="inline-flex items-center gap-2.5 group focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-2 rounded-lg"
            >
              <div className="w-8 h-8 rounded-lg bg-[#ee4d2d] flex items-center justify-center text-white font-black text-xs shrink-0 overflow-hidden shadow-2xs">
                {shopBrand.logoUrl && shopBrand.logoUrl !== '/logo.png' ? (
                  <img
                    src={shopBrand.logoUrl}
                    alt={shopBrand.name}
                    width={32}
                    height={32}
                    decoding="async"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (img.dataset.fallbackApplied === '1') return;
                      img.dataset.fallbackApplied = '1';
                      img.src = '/package-placeholder.svg';
                    }}
                    className="w-full h-full object-contain bg-white p-0.5"
                  />
                ) : (
                  <Store className="w-4 h-4 text-white" aria-hidden="true" />
                )}
              </div>
              <span className="font-extrabold text-slate-900 dark:text-white uppercase tracking-wider text-sm group-hover:text-[#ee4d2d] transition">
                {shopBrand.name}
              </span>
            </a>

            <p className="text-slate-600 dark:text-slate-400 text-[12px] leading-relaxed m-0">
              {t('mall.footer.aboutDesc')}
            </p>

            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-semibold flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span>{t('mall.footer.edgeNetwork')}</span>
              <span aria-hidden="true">•</span>
              <span>{t('mall.footer.operating247')}</span>
              <span aria-hidden="true">•</span>
              <span>{t('mall.footer.escrow48h168h')}</span>
            </div>

            <div className="pt-1">
              <span className="text-[11px] text-slate-700 dark:text-slate-300 font-bold block mb-1">
                {t('mall.footer.displayLanguage')}
              </span>
              <LanguageSelector variant="footer" />
            </div>
          </div>

          {/* Column 2: Shopping */}
          <nav
            aria-label={t('mall.footer.shoppingNavAria')}
            className="space-y-3 min-w-0"
          >
            <h3 className="m-0 font-extrabold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
              {t('mall.footer.shoppingHeading')}
            </h3>
            <ul className="space-y-2 text-[12px] font-medium text-slate-600 dark:text-slate-300 list-none p-0 m-0">
              <li>
                <a
                  href={`${langPrefix}/store`}
                  onClick={handleSpaLink(onNavigateStore)}
                  className={linkClass}
                >
                  {t('mall.footer.productsLink')}
                </a>
              </li>
              {effectiveWalletEnabled && (
                <li>
                  <button
                    type="button"
                    onClick={onOpenWallet}
                    className={linkClass}
                  >
                    {t('mall.footer.topupWalletLink', {
                      coreUnit: shopBrand.coreUnitName || 'Core',
                    })}
                  </button>
                </li>
              )}
              <li>
                <a
                  href={`${langPrefix}${language === 'vi' ? '/nhiem-vu' : '/missions'}`}
                  onClick={handleSpaLink(onNavigateMissions)}
                  className={linkClass}
                >
                  {t('mall.footer.missionsLink')}
                </a>
              </li>
              <li>
                <a
                  href={`${langPrefix}/utilities`}
                  onClick={handleSpaLink(onNavigateUtilities)}
                  className={linkClass}
                >
                  {t('mall.footer.utilitiesLink')}
                </a>
              </li>
              {showPeerMarketNav && (
                <li>
                  <a
                    href={`${langPrefix}/peer-market`}
                    onClick={handleSpaLink(onNavigatePeerMarket)}
                    className={linkClass}
                  >
                    {t('mall.footer.peerMarketLink')}
                  </a>
                </li>
              )}
              {showDealHunter && onNavigateDealHunter && (
                <li>
                  <a
                    href={`${langPrefix}${language === 'vi' ? '/san-gia' : '/deals'}`}
                    data-testid="footer-deal-hunter-link"
                    onClick={handleSpaLink(onNavigateDealHunter)}
                    className={linkClass}
                  >
                    {t('dealHunter.footerLink')}
                  </a>
                </li>
              )}
            </ul>
          </nav>

          {/* Column 3: Sellers */}
          <nav
            aria-label={t('mall.footer.sellersNavAria')}
            className="space-y-3 min-w-0"
          >
            <h3 className="m-0 font-extrabold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
              {t('mall.footer.sellersHeading')}
            </h3>
            <ul className="space-y-2 text-[12px] font-medium text-slate-600 dark:text-slate-300 list-none p-0 m-0">
              <li>
                <a
                  href={getSellerPortalHref(language)}
                  onClick={handleSpaLink(onOpenSellerPortal)}
                  className={linkClass}
                >
                  {t('mall.footer.openStoreLink')}
                </a>
              </li>
              <li>
                <a
                  href={`${langPrefix}${language === 'vi' ? '/quy-dinh-nguoi-ban' : '/rules'}`}
                  onClick={handleSpaLink(onNavigateSellerRules)}
                  className={linkClass}
                >
                  {t('mall.footer.sellerRulesLink')}
                </a>
              </li>
              <li>
                <a
                  href={`${langPrefix}${language === 'vi' ? '/dieu-khoan#san-pham-cam-ban' : '/prohibited-items'}`}
                  onClick={handleSpaLink(onNavigateProhibited)}
                  className={linkClass}
                >
                  {t('mall.footer.prohibitedItems')}
                </a>
              </li>
              {showPlatformSolutions && (
                <li>
                  <a
                    href={`${langPrefix}${language === 'vi' ? '/giai-phap-san' : '/platform-solutions'}`}
                    onClick={handleSpaLink(onNavigatePlatformSolutions)}
                    className={linkClass}
                  >
                    {t('mall.footer.platformSolutionsLink')}
                  </a>
                </li>
              )}
              <li>
                <a
                  href={`${langPrefix}${pickCmsLocaleOverride(language, '/quang-cao', '/ads') || '/ads'}`}
                  onClick={handleSpaLink(() => onNavigateSponsoredAds?.())}
                  className={linkClass}
                >
                  {t('sponsored.footer.adsPortalLink')}
                </a>
              </li>
            </ul>
          </nav>

          {/* Column 4: Support & Legal */}
          <nav
            aria-label={t('mall.footer.supportNavAria')}
            className="space-y-3 min-w-0"
          >
            <h3 className="m-0 font-extrabold text-slate-900 dark:text-white text-xs uppercase tracking-wider">
              {t('mall.footer.supportHeading')}
            </h3>
            <ul className="space-y-2 text-[12px] font-medium text-slate-600 dark:text-slate-300 list-none p-0 m-0">
              <li>
                <a
                  href={`${langPrefix}${language === 'vi' ? '/ho-tro' : '/support'}`}
                  onClick={handleSpaLink(onNavigateSupport)}
                  className={linkClass}
                >
                  {t('mall.footer.supportCenterLink')}
                </a>
              </li>
              <li>
                <a
                  href={buildExternalGuideUrl({ kind: 'home' }, language)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="footer-guide-portal-link"
                  className={linkClass}
                >
                  {t('sfModulesExt.guidePortalLink')}
                </a>
              </li>
              <li>
                <a
                  href={buildExternalGuideUrl({ kind: 'ai' }, language)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="footer-ai-guide-hub-link"
                  className={linkClass}
                >
                  {t('sfModulesExt.aiGuideHubLink')}
                </a>
              </li>
              <li>
                <a
                  href={`${langPrefix}${language === 'vi' ? '/dieu-khoan' : '/terms'}`}
                  onClick={handleSpaLink(onNavigateTerms)}
                  className={linkClass}
                >
                  {t('mall.footer.termsLink')}
                </a>
              </li>
              <li>
                <a
                  href={`${langPrefix}${language === 'vi' ? '/bao-mat' : '/privacy'}`}
                  onClick={handleSpaLink(onNavigatePrivacy)}
                  className={linkClass}
                >
                  {t('mall.footer.privacyLink')}
                </a>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onOpenGuarantee}
                  className={linkClass}
                >
                  {t('mall.footer.escrowPolicy')}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={onShowHotline}
                  className={linkClass}
                >
                  {t('mall.footer.hotline', { number: shopBrand.hotline })}
                </button>
              </li>
            </ul>
          </nav>
        </div>

        {/* TIER 1.5: 6 Independent Commerce Policy Pages Strip */}
        <nav
          aria-label={t('mall.footer.commercePoliciesNavAria')}
          className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2"
        >
          <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 shrink-0">
            {t('mall.footer.commercePoliciesHeading')}:
          </span>
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 list-none p-0 m-0 text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
            <li>
              <a
                href={`${langPrefix}${language === 'vi' ? '/chinh-sach-gia' : '/pricing-policy'}`}
                onClick={handleSpaLink(() => onNavigatePolicy?.('pricing'))}
                className={linkClass}
              >
                {t('commercePolicies.pricingNavLabel')}
              </a>
            </li>
            <li>
              <a
                href={`${langPrefix}${language === 'vi' ? '/chinh-sach-thanh-toan' : '/payment-policy'}`}
                onClick={handleSpaLink(() => onNavigatePolicy?.('payment'))}
                className={linkClass}
              >
                {t('commercePolicies.paymentNavLabel')}
              </a>
            </li>
            <li>
              <a
                href={`${langPrefix}${language === 'vi' ? '/chinh-sach-cung-cap-hoan-tien' : '/delivery-refund-policy'}`}
                onClick={handleSpaLink(() => onNavigatePolicy?.('delivery_refund'))}
                className={linkClass}
              >
                {t('commercePolicies.deliveryRefundNavLabel')}
              </a>
            </li>
            <li>
              <a
                href={`${langPrefix}${language === 'vi' ? '/chinh-sach-khieu-nai' : '/complaint-policy'}`}
                onClick={handleSpaLink(() => onNavigatePolicy?.('complaint'))}
                className={linkClass}
              >
                {t('commercePolicies.complaintNavLabel')}
              </a>
            </li>
            <li>
              <a
                href={`${langPrefix}${language === 'vi' ? '/dieu-kien-han-che-cung-cap' : '/service-restrictions'}`}
                onClick={handleSpaLink(() => onNavigatePolicy?.('service_restrictions'))}
                className={linkClass}
              >
                {t('commercePolicies.restrictionsNavLabel')}
              </a>
            </li>
            <li>
              <a
                href={`${langPrefix}${language === 'vi' ? '/ho-tro-truc-tuyen' : '/online-support'}`}
                onClick={handleSpaLink(onNavigateSupport)}
                className={linkClass}
              >
                {t('mall.footer.onlineSupportLink')}
              </a>
            </li>
          </ul>
        </nav>

        {/* TIER 2: Compact Payment, Logistics & Connect Strip */}
        <div className="pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                {t('mall.footer.paymentMethods')}:
              </span>
              {paymentBadges.map((badge) => (
                <span
                  key={badge.label}
                  className={`px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs text-[10px] font-extrabold tracking-tight ${badge.cls}`}
                >
                  {badge.label}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 mr-1">
                {t('mall.footer.shippingPartners')}:
              </span>
              {shippingBadges.map((carrier) => (
                <span
                  key={carrier.label}
                  className={`px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs text-[10px] font-extrabold tracking-tight ${carrier.cls}`}
                >
                  {carrier.label}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`${langPrefix}/telegram`}
              onClick={handleSpaLink(onNavigateTelegram)}
              className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-blue-500 hover:bg-blue-600 text-white font-bold transition shadow-xs text-[11px]"
            >
              <Send className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('mall.footer.telegramChannelShort')}</span>
            </a>
            {onOpenDownloadApp && (
              <button
                type="button"
                onClick={onOpenDownloadApp}
                className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold transition cursor-pointer shadow-xs text-[11px]"
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('mall.footer.downloadApkShort')}</span>
              </button>
            )}
          </div>
        </div>

        {/* TIER 3: Legal Entity SSOT + Responsibility Disclaimer + Copyright & Back-to-Top */}
        <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
          <LegalEntityIdentityBlock variant="footer" />

          <p className="m-0 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 text-center sm:text-left">
            {t('mall.footer.legalResponsibility')}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400 text-center sm:text-left">
              {t('mall.footer.copyright', {
                name: shopBrand.copyrightHolder || shopBrand.name,
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                onNavigateHome();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="inline-flex items-center gap-1.5 bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-[11px] px-4 py-1.5 rounded-full shadow-xs transition cursor-pointer shrink-0"
            >
              <Store className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('mall.footer.backToTop')}</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
};
