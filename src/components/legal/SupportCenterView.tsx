import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Ban,
  BookOpen,
  Bot,
  ChevronRight,
  CreditCard,
  ExternalLink,
  FileText,
  HelpCircle,
  Info,
  KeyRound,
  Lock,
  MessageSquare,
  Package,
  PhoneCall,
  PlayCircle,
  Scale,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import {
  getStorefrontLangPrefix,
  normalizeStorefrontLang,
  pickBilingualRecordField,
} from '../../i18n/storefrontMultilangText';
import { dispatchOpenChatIntent } from '../../hooks/useAdaptiveMessaging';
import type { LegalBrandVars, LegalCmsOverride } from '../../data/legalTypes';
import {
  buildSupportCenterBundle,
  toSafeYoutubeEmbedUrl,
  type SupportCategoryGroup,
} from '../../data/supportCenterData';
import type { CommercePolicyType } from '../../data/commercePoliciesData';
import { LegalEntityIdentityBlock } from './LegalEntityIdentityBlock';
import { buildExternalGuideUrl } from '../../guide/guideRouting';

export interface SupportCenterViewProps {
  onBackHome: () => void;
  onOpenSellerPortal: () => void;
  onOpenReceivedCodes?: () => void;
  onNavigateTerms: () => void;
  onNavigateProhibited: () => void;
  onNavigateSellerRules: () => void;
  onNavigatePrivacy: () => void;
  onNavigatePolicy?: (type: CommercePolicyType) => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function normalizeSearch(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'd')
    .toLowerCase()
    .trim();
}

const CATEGORY_ICON_MAP: Record<SupportCategoryGroup['id'], React.ReactNode> = {
  buyers: <ShoppingBag className="w-4 h-4 text-[#ee4d2d]" aria-hidden="true" />,
  sellers: <Store className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />,
  orders_disputes: <Truck className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />,
  wallet_payments: <CreditCard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />,
  account_security: <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />,
};

const SupportCenterView: React.FC<SupportCenterViewProps> = ({
  onBackHome,
  onOpenSellerPortal,
  onOpenReceivedCodes,
  onNavigateTerms,
  onNavigateProhibited,
  onNavigateSellerRules,
  onNavigatePrivacy,
  onNavigatePolicy,
  onShowToast,
}) => {
  const { t, language, isLocaleReady } = useLanguage();
  const { brand } = useBrand();
  const activeStorefrontLang = normalizeStorefrontLang(language);
  const langPrefix = getStorefrontLangPrefix(language);

  const [searchQuery, setSearchQuery] = useState('');
  const [cmsOverride, setCmsOverride] = useState<LegalCmsOverride | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const langQuery = activeStorefrontLang === 'vi' ? '&lang=vi' : '';
    fetch(`/api/legal/terms-config?doc=support${langQuery}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active || !payload?.success || !payload.data) return;
        setCmsOverride(payload.data as LegalCmsOverride);
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeStorefrontLang]);

  const brandVars = useMemo<LegalBrandVars>(() => {
    const siteUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://universal-mall-shop.pages.dev';
    return {
      brandName: brand.brandName || 'Pine Universal Mall',
      coreUnitName: brand.coreUnitName || 'Core',
      hotline: brand.supportHotline || '0386.767.888',
      supportEmail: brand.supportEmail || '',
      zaloUrl: brand.zaloUrl || '',
      telegramUrl: brand.telegramUrl || '',
      siteUrl,
    };
  }, [brand]);

  const bundle = useMemo(
    () => buildSupportCenterBundle(activeStorefrontLang, brandVars),
    [activeStorefrontLang, brandVars, isLocaleReady]
  );

  const normalizedQuery = useMemo(() => normalizeSearch(searchQuery), [searchQuery]);

  const filteredCategories = useMemo(() => {
    if (!normalizedQuery) return bundle.categories;
    return bundle.categories
      .map((cat) => {
        const catMatches = normalizeSearch(`${cat.title} ${cat.subtitle}`).includes(normalizedQuery);
        const matchedItems = catMatches
          ? cat.items
          : cat.items.filter((item) =>
              normalizeSearch(`${item.question} ${item.answer}`).includes(normalizedQuery)
            );
        return { ...cat, items: matchedItems };
      })
      .filter((cat) => cat.items.length > 0);
  }, [bundle.categories, normalizedQuery]);

  const totalFaqCount = useMemo(
    () => bundle.categories.reduce((acc, c) => acc + c.items.length, 0),
    [bundle.categories]
  );
  const matchedFaqCount = useMemo(
    () => filteredCategories.reduce((acc, c) => acc + c.items.length, 0),
    [filteredCategories]
  );

  const customNotice = pickBilingualRecordField(
    language,
    cmsOverride?.customNoticeVi,
    cmsOverride?.customNoticeEn
  );
  const safeVideoEmbedUrl = useMemo(
    () => toSafeYoutubeEmbedUrl(cmsOverride?.videoGuideUrl),
    [cmsOverride?.videoGuideUrl]
  );

  const handleOpenLiveChat = () => {
    dispatchOpenChatIntent({ supportAdmin: true });
  };

  const handleCopyHotline = () => {
    navigator.clipboard?.writeText(brandVars.hotline).catch(() => {});
    onShowToast?.(t('mall.supportModal.hotlineCopied'), 'success');
  };

  const makeSpaLinkHandler = (cb: () => void) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
      e.preventDefault();
      cb();
    }
  };

  return (
    <div translate="no" className="notranslate w-full max-w-full min-w-0 space-y-6">
      {/* Semantic Breadcrumbs (`breadcrumbs` guide) */}
      <nav
        aria-label={t('termsPage.breadcrumbsAriaLabel')}
        className="text-xs text-slate-500 dark:text-slate-400"
      >
        <ol className="flex flex-wrap items-center gap-1.5 list-none p-0 m-0">
          <li>
            <a
              href={`${langPrefix}/`}
              onClick={makeSpaLinkHandler(onBackHome)}
              className="inline-flex items-center hover:text-[#ee4d2d] hover:underline focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-2 rounded px-0.5 py-0.5 transition"
            >
              {t('termsPage.breadcrumbHome')}
            </a>
          </li>
          <li className="inline-flex items-center gap-1.5">
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <a
              href={`${langPrefix}${language === 'vi' ? '/ho-tro' : '/support'}`}
              aria-current="page"
              onClick={(e) => e.preventDefault()}
              className="font-bold text-slate-900 dark:text-white focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-2 rounded px-0.5 py-0.5"
            >
              {t('supportCenterPage.breadcrumbTitle')}
            </a>
          </li>
        </ol>
      </nav>

      {/* 2-Column Hero */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Hero Column */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/20">
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('supportCenterPage.heroBadge')}</span>
            </span>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words">
                {t('supportCenterPage.heroTitle')}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                {t('supportCenterPage.heroSubtitle', { brand: brandVars.brandName })}
              </p>
            </div>

            {/* Instant Search Bar */}
            <div className="space-y-1.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('supportCenterPage.searchPlaceholder')}
                  aria-label={t('supportCenterPage.searchPlaceholder')}
                  className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t('termsPage.clearSearch')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <div aria-live="polite" className="text-[11px] font-medium text-slate-500 dark:text-slate-400 min-h-[16px]">
                {normalizedQuery
                  ? t('supportCenterPage.searchMatchCount', {
                      matched: matchedFaqCount,
                      total: totalFaqCount,
                    })
                  : t('supportCenterPage.totalFaqsHint', { total: totalFaqCount })}
              </div>
            </div>

            {/* Quick Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleOpenLiveChat}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                <span>{t('supportCenterPage.openLiveChatBtn')}</span>
              </button>

              <a
                href={`${langPrefix}/seller`}
                onClick={makeSpaLinkHandler(onOpenSellerPortal)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold transition"
              >
                <Store className="w-4 h-4 text-[#ee4d2d]" aria-hidden="true" />
                <span>{t('supportCenterPage.openSellerBtn')}</span>
              </a>

              {onOpenReceivedCodes && (
                <button
                  type="button"
                  onClick={onOpenReceivedCodes}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>{t('supportCenterPage.openVaultBtn')}</span>
                </button>
              )}
            </div>
          </div>

          {/* Right Hero Column: Optional CMS Video Guide OR 3-Step Quick Onboarding Card */}
          <div className="lg:col-span-5 min-w-0">
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <PlayCircle className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                <h2 className="m-0 text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                  {safeVideoEmbedUrl
                    ? t('supportCenterPage.videoCardTitle')
                    : t('supportCenterPage.quickGuideTitle')}
                </h2>
              </div>

              {safeVideoEmbedUrl ? (
                <div className="aspect-video w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-700">
                  <iframe
                    src={safeVideoEmbedUrl}
                    title={t('supportCenterPage.videoIframeTitle')}
                    className="w-full h-full border-0"
                    loading="lazy"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <ol className="space-y-2.5 list-none p-0 m-0">
                  {bundle.quickSteps.map((st) => (
                    <li
                      key={st.step}
                      className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 p-3 flex items-start gap-3"
                    >
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#ee4d2d]/10 text-[#ee4d2d] font-mono text-xs font-extrabold shrink-0">
                        {st.step}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                          {st.title}
                        </div>
                        <p className="m-0 text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                          {st.desc}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>

        {customNotice && (
          <div className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-800 p-3.5 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                {t('termsPage.adminNoticeTitle')}
              </div>
              <p className="m-0 text-xs text-amber-900 dark:text-amber-200 leading-relaxed whitespace-pre-line break-words">
                {customNotice}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Complete 6-Language Guide Subdomain & AI Quick-Execute Hub Banner */}
      <section
        data-testid="support-guide-portal-banner"
        className="rounded-2xl bg-gradient-to-r from-sky-50 via-white to-violet-50 dark:from-sky-950/35 dark:via-slate-900 dark:to-violet-950/35 border border-sky-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <h2 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white break-words">
              {t('sfModulesExt.guidePortalLink')}
            </h2>
            <p className="m-0 text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
              {t('sfModulesExt.guidePortalDesc')} {t('sfModulesExt.aiGuideHubDesc')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={buildExternalGuideUrl({ kind: 'home' }, language)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="support-guide-subdomain-link"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-extrabold transition shadow-2xs"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('sfModulesExt.guidePortalLink')}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
          <a
            href={buildExternalGuideUrl({ kind: 'ai' }, language)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="support-ai-hub-link"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold transition shadow-2xs"
          >
            <Bot className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('sfModulesExt.aiGuideHubLink')}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* Categorized FAQ Cards (`accordion` guide: native `<details>`, NO headings inside `<summary>`) */}
      <main className="space-y-4">
        {filteredCategories.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
            <Search className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" aria-hidden="true" />
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              {t('termsPage.noSearchResults', { query: searchQuery })}
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-3 py-1.5 rounded-lg bg-[#ee4d2d]/10 text-[#ee4d2d] text-xs font-bold hover:bg-[#ee4d2d]/20 cursor-pointer"
            >
              {t('termsPage.clearSearch')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCategories.map((cat) => (
              <section
                key={cat.id}
                aria-labelledby={`support-cat-${cat.id}`}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-5 space-y-3.5 min-w-0"
              >
                <div className="flex items-start gap-2.5 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0 mt-0.5">
                    {CATEGORY_ICON_MAP[cat.id]}
                  </div>
                  <div className="min-w-0">
                    <h2
                      id={`support-cat-${cat.id}`}
                      className="m-0 text-sm font-extrabold text-slate-900 dark:text-white leading-snug"
                    >
                      {cat.title}
                    </h2>
                    <p className="m-0 text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {cat.subtitle}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  {cat.items.map((item) => (
                    <details
                      key={item.id}
                      open={Boolean(normalizedQuery)}
                      className="terms-faq-item rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden"
                    >
                      <summary className="px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer flex items-start gap-2 select-none">
                        <span className="flex-1 min-w-0 break-words leading-snug">
                          {item.question}
                        </span>
                      </summary>
                      <div className="px-3.5 pb-3 pt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-200/60 dark:border-slate-700/60 break-words">
                        {item.answer}
                      </div>
                    </details>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Legal Policy Quick Links */}
      <section className="space-y-3">
        <h2 className="m-0 text-sm font-extrabold text-slate-900 dark:text-white">
          {t('supportCenterPage.policyLinksHeading')}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <a
            href={`${langPrefix}${language === 'vi' ? '/dieu-khoan' : '/terms'}`}
            onClick={makeSpaLinkHandler(onNavigateTerms)}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#ee4d2d]/50 p-4 flex items-center justify-between gap-2 transition group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {t('termsPage.termsOfServiceLink')}
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#ee4d2d] shrink-0" aria-hidden="true" />
          </a>

          <a
            href={`${langPrefix}${language === 'vi' ? '/quy-dinh-nguoi-ban' : '/rules'}`}
            onClick={makeSpaLinkHandler(onNavigateSellerRules)}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 p-4 flex items-center justify-between gap-2 transition group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Scale className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {t('termsPage.sellerRulesLink')}
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-500 shrink-0" aria-hidden="true" />
          </a>

          <a
            href={`${langPrefix}${language === 'vi' ? '/dieu-khoan#san-pham-cam-ban' : '/prohibited-items'}`}
            onClick={makeSpaLinkHandler(onNavigateProhibited)}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-rose-400 p-4 flex items-center justify-between gap-2 transition group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Ban className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {t('mall.footer.prohibitedItems')}
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-rose-500 shrink-0" aria-hidden="true" />
          </a>

          <a
            href={`${langPrefix}${language === 'vi' ? '/bao-mat' : '/privacy'}`}
            onClick={makeSpaLinkHandler(onNavigatePrivacy)}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 p-4 flex items-center justify-between gap-2 transition group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {t('termsPage.privacyPolicyLink')}
              </span>
            </div>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-500 shrink-0" aria-hidden="true" />
          </a>
        </div>
        {onNavigatePolicy && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
            {(
              [
                ['pricing', '/chinh-sach-gia', 'commercePolicies.pricingLink'],
                ['payment', '/chinh-sach-thanh-toan', 'commercePolicies.paymentLink'],
                ['delivery_refund', '/chinh-sach-cung-cap-hoan-tien', 'commercePolicies.deliveryRefundLink'],
                ['complaint', '/chinh-sach-khieu-nai', 'commercePolicies.complaintLink'],
                ['service_restrictions', '/dieu-kien-han-che-cung-cap', 'commercePolicies.restrictionsLink'],
              ] as const
            ).map(([pKey, pathVi, labelKey]) => (
              <a
                key={pKey}
                href={`${langPrefix}${pathVi}`}
                onClick={makeSpaLinkHandler(() => onNavigatePolicy(pKey))}
                className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#ee4d2d]/50 px-3.5 py-2.5 flex items-center justify-between gap-2 transition group"
              >
                <span className="text-[11.5px] font-bold text-slate-700 dark:text-slate-200 truncate">
                  {t(labelKey)}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#ee4d2d] shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Bottom Escalation Banner */}
      <section className="rounded-2xl bg-gradient-to-r from-[#ee4d2d]/10 via-white to-orange-50/70 dark:from-[#ee4d2d]/20 dark:via-slate-900 dark:to-slate-900 border border-[#ee4d2d]/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="m-0 text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
            <span>{t('supportCenterPage.stillNeedHelpTitle')}</span>
          </h2>
          <p className="m-0 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {t('supportCenterPage.stillNeedHelpDesc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenLiveChat}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" aria-hidden="true" />
            <span>{t('supportCenterPage.openPrivateSupportBtn')}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyHotline}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold transition cursor-pointer"
          >
            <PhoneCall className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{brandVars.hotline}</span>
          </button>

          {brandVars.telegramUrl && !/webcodegame_vn/i.test(brandVars.telegramUrl) && (
            <a
              href={brandVars.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-blue-500 hover:bg-blue-600 text-white text-xs font-bold transition"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Telegram</span>
            </a>
          )}
        </div>
      </section>

      {/* Unified Business Registration SSOT Block (exact character-for-character match with Footer & Official Filings) */}
      <LegalEntityIdentityBlock variant="policy-page" />
    </div>
  );
};

export default SupportCenterView;
