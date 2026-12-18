import React, { useState } from 'react';
import {
  Rocket,
  ShieldCheck,
  Zap,
  CreditCard,
  Package,
  Layers,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  MessageCircle,
  HelpCircle,
  ExternalLink,
  ChevronRight,
  Palette,
  Check,
  ArrowLeft,
  ShoppingBag,
  Cpu,
  Heart,
  Gamepad2,
  BookOpen,
} from 'lucide-react';
import { dataService } from '../../services/dataService';
import type { TenantLeadRecord } from '../../types/game';
import { LanguageSelector } from '../LanguageSelector';
import { getActiveBrandIdentity } from '../../utils/brandRuntime';
import { useLanguage } from '../../context/LanguageContext';

interface PlatformSolutionsViewProps {
  onNavigateBack?: () => void;
  onOpenStoreDemo?: (industry?: string) => void;
  embedded?: boolean;
}

export const PlatformSolutionsView: React.FC<PlatformSolutionsViewProps> = ({
  onNavigateBack,
  onOpenStoreDemo,
  embedded = false,
}) => {
  const { t, formatCurrency } = useLanguage();

  // Form State
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [shopName, setShopName] = useState('');
  const [industry, setIndustry] = useState<string>('gaming');
  const [planType, setPlanType] = useState<string>('rental_business');
  const [expectedDomain, setExpectedDomain] = useState('');
  const [budgetRange, setBudgetRange] = useState('5M - 10M VND');
  const [note, setNote] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedLead, setSubmittedLead] = useState<TenantLeadRecord | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Active industry demo tab
  const [activeIndustryDemo, setActiveIndustryDemo] = useState<string>('gaming');

  // Open FAQ Accordion
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim() || !shopName.trim()) {
      setErrorMessage(t('sfModulesExt.sc_errMissingRequired'));
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await dataService.submitTenantLead({
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        shop_name: shopName.trim(),
        industry,
        plan_type: planType,
        expected_domain: expectedDomain.trim() || undefined,
        budget_range: budgetRange,
        note: note.trim() || undefined,
      });

      if (res.success && res.lead) {
        setSubmittedLead(res.lead);
        // Reset form
        setFullName('');
        setPhone('');
        setEmail('');
        setShopName('');
        setExpectedDomain('');
        setNote('');
      } else {
        setErrorMessage(res.message || t('sfModulesExt.sc_errSubmitFailed'));
      }
    } catch (err: any) {
      setErrorMessage(
        t('sfModulesExt.sc_errSubmitPrefix', {
          message: err?.message || t('sfModulesExt.sc_errUnknown'),
        })
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const industriesList = [
    {
      id: 'gaming',
      title: t('sfModulesExt.sc_indGamingTitle'),
      icon: Gamepad2,
      color: 'from-cyan-500 to-blue-600',
      tag: t('sfModulesExt.sc_indGamingTag'),
      desc: t('sfModulesExt.sc_indGamingDesc'),
    },
    {
      id: 'fashion',
      title: t('sfModulesExt.sc_indFashionTitle'),
      icon: ShoppingBag,
      color: 'from-amber-500 to-orange-600',
      tag: t('sfModulesExt.sc_indFashionTag'),
      desc: t('sfModulesExt.sc_indFashionDesc'),
    },
    {
      id: 'beauty',
      title: t('sfModulesExt.sc_indBeautyTitle'),
      icon: Heart,
      color: 'from-rose-500 to-pink-600',
      tag: t('sfModulesExt.sc_indBeautyTag'),
      desc: t('sfModulesExt.sc_indBeautyDesc'),
    },
    {
      id: 'tech',
      title: t('sfModulesExt.sc_indTechTitle'),
      icon: Cpu,
      color: 'from-indigo-500 to-purple-600',
      tag: t('sfModulesExt.sc_indTechTag'),
      desc: t('sfModulesExt.sc_indTechDesc'),
    },
    {
      id: 'services',
      title: t('sfModulesExt.sc_indServicesTitle'),
      icon: BookOpen,
      color: 'from-emerald-500 to-teal-600',
      tag: t('sfModulesExt.sc_indServicesTag'),
      desc: t('sfModulesExt.sc_indServicesDesc'),
    },
  ];

  const pricingPlans = [
    {
      id: 'rental_starter',
      name: t('sfModulesExt.sc_planStarterName'),
      tagline: t('sfModulesExt.sc_planStarterTagline'),
      price: formatCurrency(390000),
      period: t('sfModulesExt.sc_periodPerMonth'),
      badge: t('sfModulesExt.sc_planStarterBadge'),
      badgeColor: 'bg-neutral-800 text-neutral-300 border border-neutral-700',
      features: [
        t('sfModulesExt.sc_planStarterFeat1'),
        t('sfModulesExt.sc_planStarterFeat2', { cost: formatCurrency(0) }),
        t('sfModulesExt.sc_planStarterFeat3'),
        t('sfModulesExt.sc_planStarterFeat4'),
        t('sfModulesExt.sc_planStarterFeat5'),
        t('sfModulesExt.sc_planStarterFeat6'),
        t('sfModulesExt.sc_planStarterFeat7'),
        t('sfModulesExt.sc_planStarterFeat8'),
      ],
      ctaText: t('sfModulesExt.sc_planStarterCta'),
      isPopular: false,
    },
    {
      id: 'rental_business',
      name: t('sfModulesExt.sc_planBusinessName'),
      tagline: t('sfModulesExt.sc_planBusinessTagline'),
      price: formatCurrency(790000),
      period: t('sfModulesExt.sc_periodPerMonth'),
      badge: t('sfModulesExt.sc_planBusinessBadge'),
      badgeColor: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
      features: [
        t('sfModulesExt.sc_planBusinessFeat1'),
        t('sfModulesExt.sc_planBusinessFeat2'),
        t('sfModulesExt.sc_planBusinessFeat3'),
        t('sfModulesExt.sc_planBusinessFeat4'),
        t('sfModulesExt.sc_planBusinessFeat5'),
        t('sfModulesExt.sc_planBusinessFeat6'),
        t('sfModulesExt.sc_planBusinessFeat7'),
        t('sfModulesExt.sc_planBusinessFeat8'),
      ],
      ctaText: t('sfModulesExt.sc_planBusinessCta'),
      isPopular: true,
    },
    {
      id: 'buyout_full',
      name: t('sfModulesExt.sc_planBuyoutName'),
      tagline: t('sfModulesExt.sc_planBuyoutTagline'),
      price: formatCurrency(15000000),
      period: t('sfModulesExt.sc_periodOneTime'),
      badge: t('sfModulesExt.sc_planBuyoutBadge'),
      badgeColor: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40',
      features: [
        t('sfModulesExt.sc_planBuyoutFeat1'),
        t('sfModulesExt.sc_planBuyoutFeat2'),
        t('sfModulesExt.sc_planBuyoutFeat3'),
        t('sfModulesExt.sc_planBuyoutFeat4'),
        t('sfModulesExt.sc_planBuyoutFeat5'),
        t('sfModulesExt.sc_planBuyoutFeat6'),
        t('sfModulesExt.sc_planBuyoutFeat7'),
      ],
      ctaText: t('sfModulesExt.sc_planBuyoutCta'),
      isPopular: false,
    },
  ];

  const faqs = [
    { q: t('sfModulesExt.sc_faq1Q'), a: t('sfModulesExt.sc_faq1A') },
    { q: t('sfModulesExt.sc_faq2Q'), a: t('sfModulesExt.sc_faq2A') },
    { q: t('sfModulesExt.sc_faq3Q'), a: t('sfModulesExt.sc_faq3A', { cost: formatCurrency(0) }) },
    { q: t('sfModulesExt.sc_faq4Q'), a: t('sfModulesExt.sc_faq4A', { price: formatCurrency(15000000) }) },
    { q: t('sfModulesExt.sc_faq5Q'), a: t('sfModulesExt.sc_faq5A') },
    { q: t('sfModulesExt.sc_faq6Q'), a: t('sfModulesExt.sc_faq6A') },
  ];

  return (
    <div className={`${embedded ? '' : 'min-h-screen '}bg-neutral-950 text-neutral-100 selection:bg-amber-500 selection:text-neutral-950`}>
      {/* Top Header Navigation (omitted when embedded inside Storefront shell to prevent double navbar & duplicate LanguageSelector) */}
      {!embedded && (
      <header className="sticky top-0 z-50 border-b !border-neutral-800 !bg-neutral-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            {onNavigateBack && (
              <button
                onClick={onNavigateBack}
                className="p-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-300 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-semibold shrink-0"
                title={t('sfModulesExt.sc_backToShopTitle')}
              >
                <ArrowLeft className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline whitespace-nowrap">{t('sfModulesExt.sc_backToMall')}</span>
              </button>
            )}
            <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
              <div className="hidden sm:flex w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 items-center justify-center text-neutral-950 font-black shadow-lg shadow-amber-500/20 shrink-0">
                <Rocket className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <span className="font-extrabold text-xs sm:text-base tracking-tight text-white flex items-center gap-1 whitespace-nowrap truncate">
                  <span>E-COMMERCE</span>
                  <span className="hidden sm:inline">SaaS</span>
                  <span className="text-amber-400">PRO</span>
                </span>
                <span className="hidden sm:block text-[10px] text-neutral-400 uppercase tracking-wider font-semibold truncate">
                  {t('sfModulesExt.sc_headerSubtitle')}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <LanguageSelector variant="compact" onDarkSurface />
            <a
              href="https://zalo.me/0988123456"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:flex px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-300 hover:text-white text-xs font-semibold items-center gap-1.5 border border-neutral-800 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-4 h-4 text-sky-400 shrink-0" />
              <span>{t('sfModulesExt.sc_chatZalo')}</span>
            </a>
            <a
              href="#pricing-section"
              className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-neutral-950 text-[11px] sm:text-xs font-bold flex items-center gap-1 sm:gap-1.5 shadow-md shadow-amber-500/20 transition-all transform active:scale-95 whitespace-nowrap shrink-0"
            >
              <span>{t('sfModulesExt.sc_viewPricing')}</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        </div>
      </header>
      )}

      {/* Hero Section */}
      <section className="relative overflow-hidden pt-12 pb-20 border-b border-neutral-900">
        {/* Glow ambient background effects */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[350px] bg-gradient-to-tr from-amber-500/10 via-orange-500/10 to-cyan-500/10 blur-[130px] rounded-full pointer-events-none" />

        <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center relative z-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-semibold mb-6 animate-pulse">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('sfModulesExt.sc_heroBadge')}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-white tracking-tight leading-tight sm:leading-tight mb-6">
            {t('sfModulesExt.sc_heroTitle')}
            <br />
            <span className="bg-gradient-to-r from-amber-400 via-orange-400 to-rose-400 bg-clip-text text-transparent">
              {t('sfModulesExt.sc_heroSubtitle', { cost: formatCurrency(0) })}
            </span>
          </h1>

          <p className="text-neutral-300 text-sm sm:text-lg max-w-3xl mx-auto mb-8 font-normal leading-relaxed">
            {t('sfModulesExt.sc_heroDesc')}
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 mb-12">
            <a
              href="#lead-form-section"
              className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-neutral-950 font-black text-sm flex items-center gap-2 shadow-xl shadow-amber-500/25 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
            >
              <Rocket className="w-4 h-4" />
              <span>{t('sfModulesExt.sc_ctaRegister')}</span>
            </a>

            <button
              onClick={() => {
                if (onOpenStoreDemo) {
                  onOpenStoreDemo(activeIndustryDemo);
                } else {
                  window.location.hash = '#shopee-test';
                }
              }}
              className="px-6 py-3.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-neutral-100 font-bold text-sm flex items-center gap-2 border border-neutral-700 transition-colors"
            >
              <ExternalLink className="w-4 h-4 text-cyan-400" />
              <span>{t('sfModulesExt.sc_ctaDemo')}</span>
            </button>
          </div>

          {/* Key Metric Highlights */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 max-w-4xl mx-auto">
            <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/80 backdrop-blur-sm">
              <div className="text-2xl sm:text-3xl font-black text-amber-400 mb-1">
                {t('sfModulesExt.sc_statDeployTime')}
              </div>
              <div className="text-xs text-neutral-400 font-medium">
                {t('sfModulesExt.sc_statDeployDesc')}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/80 backdrop-blur-sm">
              <div className="text-2xl sm:text-3xl font-black text-emerald-400 mb-1">
                {t('sfModulesExt.sc_statHostingCost', { cost: formatCurrency(0) })}
              </div>
              <div className="text-xs text-neutral-400 font-medium">
                {t('sfModulesExt.sc_statHostingDesc')}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/80 backdrop-blur-sm">
              <div className="text-2xl sm:text-3xl font-black text-cyan-400 mb-1">
                {'< 100ms'}
              </div>
              <div className="text-xs text-neutral-400 font-medium">
                {t('sfModulesExt.sc_statSpeedDesc')}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800/80 backdrop-blur-sm">
              <div className="text-2xl sm:text-3xl font-black text-rose-400 mb-1">
                {'VietQR 0s'}
              </div>
              <div className="text-xs text-neutral-400 font-medium">
                {t('sfModulesExt.sc_statPaymentDesc')}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6 Core Pillars Section */}
      <section className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <h2 className="text-2xl sm:text-3xl font-black text-white mb-4">
            {t('sfModulesExt.sc_pillarsTitle')}
          </h2>
          <p className="text-neutral-400 text-sm sm:text-base">
            {t('sfModulesExt.sc_pillarsSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {/* Pillar 1 */}
          <div className="p-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-amber-500/40 transition-all group">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
              <Zap className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_pillar1Title')}</h3>
            <p className="text-neutral-400 text-xs sm:text-sm leading-relaxed">
              {t('sfModulesExt.sc_pillar1Desc')}
            </p>
          </div>

          {/* Pillar 2 */}
          <div className="p-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-emerald-500/40 transition-all group">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
              <CreditCard className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_pillar2Title')}</h3>
            <p className="text-neutral-400 text-xs sm:text-sm leading-relaxed">
              {t('sfModulesExt.sc_pillar2Desc')}
            </p>
          </div>

          {/* Pillar 3 */}
          <div className="p-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-cyan-500/40 transition-all group">
            <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
              <Package className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_pillar3Title')}</h3>
            <p className="text-neutral-400 text-xs sm:text-sm leading-relaxed">
              {t('sfModulesExt.sc_pillar3Desc')}
            </p>
          </div>

          {/* Pillar 4 */}
          <div className="p-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-rose-500/40 transition-all group">
            <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
              <Palette className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_pillar4Title')}</h3>
            <p className="text-neutral-400 text-xs sm:text-sm leading-relaxed">
              {t('sfModulesExt.sc_pillar4Desc')}
            </p>
          </div>

          {/* Pillar 5 */}
          <div className="p-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-indigo-500/40 transition-all group">
            <div className="w-12 h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
              <Layers className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_pillar5Title')}</h3>
            <p className="text-neutral-400 text-xs sm:text-sm leading-relaxed">
              {t('sfModulesExt.sc_pillar5Desc')}
            </p>
          </div>

          {/* Pillar 6 */}
          <div className="p-6 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-purple-500/40 transition-all group">
            <div className="w-12 h-12 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400 flex items-center justify-center mb-5 group-hover:scale-110 transition-transform">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_pillar6Title')}</h3>
            <p className="text-neutral-400 text-xs sm:text-sm leading-relaxed">
              {t('sfModulesExt.sc_pillar6Desc')}
            </p>
          </div>
        </div>
      </section>

      {/* 5 Industry Demos Section */}
      <section className="py-16 bg-neutral-900/30 border-y border-neutral-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-black text-white mb-3">
              {t('sfModulesExt.sc_demosTitle')}
            </h2>
            <p className="text-neutral-400 text-sm">
              {t('sfModulesExt.sc_demosSubtitle')}
            </p>
          </div>

          {/* Tab buttons */}
          <div className="flex items-center justify-center gap-2 overflow-x-auto pb-4 mb-8 no-scrollbar">
            {industriesList.map((ind) => {
              const IconComp = ind.icon;
              const isActive = activeIndustryDemo === ind.id;
              return (
                <button
                  key={ind.id}
                  onClick={() => setActiveIndustryDemo(ind.id)}
                  className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all whitespace-nowrap border ${
                    isActive
                      ? 'bg-amber-500 text-neutral-950 border-amber-400 shadow-lg shadow-amber-500/20 scale-105'
                      : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:border-neutral-700 hover:text-white'
                  }`}
                >
                  <IconComp className="w-4 h-4" />
                  <span>{ind.title}</span>
                </button>
              );
            })}
          </div>

          {/* Active Industry Showcase Card */}
          {(() => {
            const currentInd = industriesList.find((i) => i.id === activeIndustryDemo) || industriesList[0];
            return (
              <div className="max-w-4xl mx-auto p-6 sm:p-8 rounded-3xl bg-neutral-900/80 border border-neutral-800 shadow-2xl relative overflow-hidden">
                <div className={`absolute top-0 right-0 w-80 h-80 bg-gradient-to-bl ${currentInd.color} opacity-10 rounded-full blur-3xl pointer-events-none`} />

                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
                  <div>
                    <span className="text-[11px] font-black uppercase tracking-wider px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20">
                      {currentInd.tag}
                    </span>
                    <h3 className="text-2xl font-black text-white mt-2">{currentInd.title}</h3>
                  </div>

                  <button
                    onClick={() => {
                      if (onOpenStoreDemo) {
                        onOpenStoreDemo(currentInd.id);
                      } else {
                        window.location.hash = '#shopee-test';
                      }
                    }}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-neutral-950 font-bold text-xs flex items-center gap-2 shadow-md shadow-amber-500/20 transition-transform active:scale-95"
                  >
                    <span>{t('sfModulesExt.sc_openDemoCta')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                </div>

                <p className="text-neutral-300 text-sm leading-relaxed mb-6 font-normal">
                  {currentInd.desc}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl bg-neutral-950/60 border border-neutral-800/80 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                    <span className="text-xs text-neutral-200 font-medium">{t('sfModulesExt.sc_demoFeat1')}</span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-neutral-950/60 border border-neutral-800/80 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                    <span className="text-xs text-neutral-200 font-medium">{t('sfModulesExt.sc_demoFeat2')}</span>
                  </div>
                  <div className="p-3.5 rounded-xl bg-neutral-950/60 border border-neutral-800/80 flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 flex-shrink-0" />
                    <span className="text-xs text-neutral-200 font-medium">{t('sfModulesExt.sc_demoFeat3')}</span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      {/* Transparent Pricing Section */}
      <section id="pricing-section" className="py-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-16">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t('sfModulesExt.sc_pricingBadge')}</span>
          </div>
          <h2 className="text-2xl sm:text-4xl font-black text-white mb-4">
            {t('sfModulesExt.sc_pricingTitle')}
          </h2>
          <p className="text-neutral-400 text-sm sm:text-base">
            {t('sfModulesExt.sc_pricingSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {pricingPlans.map((plan) => (
            <div
              key={plan.id}
              className={`rounded-3xl p-8 flex flex-col justify-between transition-all relative ${
                plan.isPopular
                  ? 'bg-neutral-900 border-2 border-amber-500 shadow-2xl shadow-amber-500/10 lg:-translate-y-2'
                  : 'bg-neutral-900/50 border border-neutral-800 hover:border-neutral-700'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span className={`text-[11px] font-black uppercase tracking-wider px-3 py-1 rounded-full ${plan.badgeColor}`}>
                    {plan.badge}
                  </span>
                </div>

                <h3 className="text-2xl font-black text-white mb-1">{plan.name}</h3>
                <p className="text-xs text-neutral-400 mb-6 h-8">{plan.tagline}</p>

                <div className="mb-6 pb-6 border-b border-neutral-800">
                  <div className="flex items-baseline gap-1">
                    <span className="text-3xl sm:text-4xl font-black text-amber-400 tracking-tight">
                      {plan.price}
                    </span>
                    <span className="text-xs text-neutral-400 font-semibold">{plan.period}</span>
                  </div>
                </div>

                <div className="space-y-3.5 mb-8">
                  {plan.features.map((feat, idx) => (
                    <div key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-neutral-300">
                      <Check className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </div>
                  ))}
                </div>
              </div>

              <a
                href="#lead-form-section"
                onClick={() => setPlanType(plan.id)}
                className={`w-full py-3.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                  plan.isPopular
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-neutral-950 shadow-lg shadow-amber-500/20'
                    : 'bg-neutral-800 hover:bg-neutral-700 text-white'
                }`}
              >
                <span>{plan.ctaText}</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Tenant Lead Registration Form */}
      <section id="lead-form-section" className="py-16 bg-neutral-900/40 border-t border-neutral-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="p-8 sm:p-10 rounded-3xl bg-neutral-900 border border-neutral-800 shadow-2xl relative">
            <div className="text-center mb-8">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto mb-3">
                <Rocket className="w-6 h-6" />
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white mb-2">
                {t('sfModulesExt.sc_formTitle')}
              </h2>
              <p className="text-neutral-400 text-xs sm:text-sm">
                {t('sfModulesExt.sc_formSubtitle')}
              </p>
            </div>

            {submittedLead ? (
              <div className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-center">
                <div className="w-14 h-14 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-4">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="text-lg font-bold text-white mb-2">{t('sfModulesExt.sc_leadSuccessTitle')}</h3>
                <p className="text-xs text-neutral-300 mb-3 leading-relaxed">
                  {t('sfModulesExt.sc_leadSuccessThanks', {
                    name: submittedLead.full_name,
                    shop: submittedLead.shop_name,
                  })}
                </p>
                <div className="inline-block px-3 py-1.5 rounded-lg bg-neutral-950 text-emerald-400 font-mono text-xs font-bold mb-4">
                  {t('sfModulesExt.sc_leadCodeLabel', { id: submittedLead.id })}
                </div>
                <p className="text-xs text-neutral-400 mb-6">
                  {t('sfModulesExt.sc_leadContactSoon', { phone: submittedLead.phone })}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    onClick={() => setSubmittedLead(null)}
                    className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-semibold"
                  >
                    {t('sfModulesExt.sc_leadSubmitAnother')}
                  </button>
                  <a
                    href="https://zalo.me/0988123456"
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-bold flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{t('sfModulesExt.sc_leadChatZaloDirect')}</span>
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                {errorMessage && (
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-semibold">
                    {errorMessage}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblFullName')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={t('sfModulesExt.sc_phFullName')}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblPhone')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t('sfModulesExt.sc_phPhone')}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblShopName')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      placeholder={t('sfModulesExt.sc_phShopName')}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblEmail')}
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblIndustry')}
                    </label>
                    <select
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    >
                      <option value="gaming">{t('sfModulesExt.sc_optIndGaming')}</option>
                      <option value="fashion">{t('sfModulesExt.sc_optIndFashion')}</option>
                      <option value="beauty">{t('sfModulesExt.sc_optIndBeauty')}</option>
                      <option value="tech">{t('sfModulesExt.sc_optIndTech')}</option>
                      <option value="services">{t('sfModulesExt.sc_optIndServices')}</option>
                      <option value="other">{t('sfModulesExt.sc_optIndOther')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblPlan')}
                    </label>
                    <select
                      value={planType}
                      onChange={(e) => setPlanType(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    >
                      <option value="rental_starter">{t('sfModulesExt.sc_optPlanStarter', { price: formatCurrency(390000) })}</option>
                      <option value="rental_business">{t('sfModulesExt.sc_optPlanBusiness', { price: formatCurrency(790000) })}</option>
                      <option value="buyout_full">{t('sfModulesExt.sc_optPlanBuyout', { price: formatCurrency(15000000) })}</option>
                      <option value="enterprise_custom">{t('sfModulesExt.sc_optPlanEnterprise')}</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblDomain')}
                    </label>
                    <input
                      type="text"
                      value={expectedDomain}
                      onChange={(e) => setExpectedDomain(e.target.value)}
                      placeholder={t('sfModulesExt.sc_phDomain')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                      {t('sfModulesExt.sc_lblBudget')}
                    </label>
                    <select
                      value={budgetRange}
                      onChange={(e) => setBudgetRange(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none"
                    >
                      <option value="Under 5M VND">{t('sfModulesExt.sc_optBudgetUnder5m')}</option>
                      <option value="5M - 10M VND">{t('sfModulesExt.sc_optBudget5to10m')}</option>
                      <option value="15M - 25M VND">{t('sfModulesExt.sc_optBudget15to25m')}</option>
                      <option value="Over 25M VND">{t('sfModulesExt.sc_optBudgetOver25m')}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-300 mb-1.5">
                    {t('sfModulesExt.sc_lblNote')}
                  </label>
                  <textarea
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t('sfModulesExt.sc_phNote')}
                    className="w-full px-3.5 py-2 rounded-xl bg-neutral-950 border border-neutral-800 focus:border-amber-500 focus:ring-1 focus:ring-amber-500 text-white text-xs outline-none resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 hover:opacity-95 text-neutral-950 font-black text-sm flex items-center justify-center gap-2 shadow-xl shadow-amber-500/25 transition-all disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <span>{t('sfModulesExt.sc_submitting')}</span>
                  ) : (
                    <>
                      <Rocket className="w-4 h-4" />
                      <span>{t('sfModulesExt.sc_submitCta')}</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-20 max-w-4xl mx-auto px-4 sm:px-6">
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-semibold mb-3">
            <HelpCircle className="w-3.5 h-3.5" />
            <span>{t('sfModulesExt.sc_faqBadge')}</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black text-white">
            {t('sfModulesExt.sc_faqTitle')}
          </h2>
        </div>

        <div className="space-y-3">
          {faqs.map((faq, index) => {
            const isOpen = openFaqIndex === index;
            return (
              <div
                key={index}
                className="rounded-2xl bg-neutral-900/60 border border-neutral-800 overflow-hidden transition-colors"
              >
                <button
                  onClick={() => setOpenFaqIndex(isOpen ? null : index)}
                  className="w-full p-5 text-left flex items-center justify-between gap-4 font-bold text-sm text-neutral-100 hover:text-amber-400 transition-colors"
                >
                  <span>{faq.q}</span>
                  <ChevronRight
                    className={`w-4 h-4 text-neutral-400 transition-transform ${
                      isOpen ? 'rotate-90 text-amber-400' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-xs sm:text-sm text-neutral-300 leading-relaxed border-t border-neutral-800/60 pt-4">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-neutral-900 py-10 text-center text-xs text-neutral-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Rocket className="w-4 h-4 text-amber-400" />
            <span className="font-bold text-neutral-200">E-Commerce SaaS Solution Platform</span>
            <span>• Cloudflare Edge Native</span>
          </div>
          <div className="flex items-center gap-4 text-neutral-400">
            <span>{t('sfModulesExt.sc_footerHotline', { phone: getActiveBrandIdentity().supportHotline })}</span>
            <span>•</span>
            <span>{t('sfModulesExt.sc_footerEmail', { email: getActiveBrandIdentity().supportEmail })}</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
