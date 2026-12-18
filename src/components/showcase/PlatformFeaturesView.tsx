import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Code2,
  Copy,
  Cpu,
  CreditCard,
  ExternalLink,
  Globe,
  KeyRound,
  Layers,
  Lock,
  MessageSquare,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  TicketPercent,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getActiveBrandIdentity } from '../../utils/brandRuntime';
import { getSellerPortalHref, getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { buildExternalGuideUrl } from '../../guide/guideRouting';

interface PlatformFeaturesViewProps {
  onNavigateBack: () => void;
  onOpenStore: () => void;
  onOpenAccount: () => void;
  onShowToast?: (title: string, desc: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

type FeatureFilterTab = 'all' | 'buyer' | 'seller' | 'ai' | 'security';
type AiGuideMode = 'buyer' | 'seller';

function legacyCopyText(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0;pointer-events:none';
  document.body.appendChild(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

export async function copyToClipboardSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to execCommand below for restricted/non-HTTPS contexts
  }
  return legacyCopyText(text);
}

export const PlatformFeaturesView: React.FC<PlatformFeaturesViewProps> = ({
  onNavigateBack,
  onOpenStore,
  onOpenAccount,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
  const brand = getActiveBrandIdentity();
  const brandName = brand?.brandName || 'Pine Universal Mall';

  const [activeFilter, setActiveFilter] = useState<FeatureFilterTab>('all');
  const [aiMode, setAiMode] = useState<AiGuideMode>('buyer');
  const [copiedSlot, setCopiedSlot] = useState<'prompt' | 'llms' | 'mcp' | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const lastStatusRef = useRef<string>('');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://universal-mall-shop.pages.dev';
  const langPrefix = getStorefrontLangPrefix(language);
  const featuresUrl = `${origin}${langPrefix}${language === 'vi' ? '/tinh-nang-san' : '/features'}`;
  const llmsUrl = `${origin}/llms.txt`;
  const ucpUrl = `${origin}/.well-known/ucp`;
  const sellerPortalUrl = getSellerPortalHref(language);

  const aiPromptText = useMemo(
    () =>
      t('sfModulesExt.aiGuideClipboardPrompt', {
        brand: brandName,
        origin,
        llmsUrl,
        featuresUrl,
      }),
    [t, brandName, origin, llmsUrl, featuresUrl]
  );

  const mcpSnippetJson = useMemo(() => {
    if (aiMode === 'seller') {
      return JSON.stringify(
        {
          mcpServers: {
            'universal-mall-seller': {
              url: `${origin}/api/mcp/seller`,
              headers: {
                'X-Store-Key': 'wcg_sk_CHANGE_ME',
                'X-Device-Id': 'my-seller-workstation-01',
              },
            },
          },
        },
        null,
        2
      );
    }
    return JSON.stringify(
      {
        mcpServers: {
          'universal-mall-buyer': {
            url: `${origin}/api/mcp/buyer`,
            headers: {
              'X-User-AI-Key': 'wcg_ai_usr_CHANGE_ME',
              'X-Device-Id': 'my-personal-ai-01',
            },
          },
        },
      },
      null,
      2
    );
  }, [aiMode, origin]);

  const handleCopy = async (slot: 'prompt' | 'llms' | 'mcp', text: string) => {
    const ok = await copyToClipboardSafe(text);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    let msg = ok ? t('sfModulesExt.pfCopiedLabel') : t('sfModulesExt.pfCopyFailedLabel');
    if (msg === lastStatusRef.current) msg += '\u00A0';
    lastStatusRef.current = msg;
    setStatusMessage(msg);
    if (ok) {
      setCopiedSlot(slot);
      onShowToast?.(t('sfModulesExt.pfCopiedToastTitle'), t('sfModulesExt.pfCopiedToastDesc'), 'success');
    } else {
      onShowToast?.(t('sfModulesExt.pfCopyFailedLabel'), llmsUrl, 'warning');
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedSlot(null);
      setStatusMessage('');
    }, 2400);
  };

  const featuresList = useMemo(
    () => [
      { id: 'b1', cat: 'buyer' as const, icon: Layers, accent: 'text-orange-600 dark:text-orange-400 bg-orange-500/10', title: t('sfModulesExt.pfFeatB1Title'), desc: t('sfModulesExt.pfFeatB1Desc') },
      { id: 'b2', cat: 'buyer' as const, icon: Zap, accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10', title: t('sfModulesExt.pfFeatB2Title'), desc: t('sfModulesExt.pfFeatB2Desc') },
      { id: 'b3', cat: 'buyer' as const, icon: QrCode, accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10', title: t('sfModulesExt.pfFeatB3Title'), desc: t('sfModulesExt.pfFeatB3Desc') },
      { id: 'b4', cat: 'buyer' as const, icon: TicketPercent, accent: 'text-rose-600 dark:text-rose-400 bg-rose-500/10', title: t('sfModulesExt.pfFeatB4Title'), desc: t('sfModulesExt.pfFeatB4Desc') },
      { id: 's1', cat: 'seller' as const, icon: Store, accent: 'text-teal-600 dark:text-teal-400 bg-teal-500/10', title: t('sfModulesExt.pfFeatS1Title'), desc: t('sfModulesExt.pfFeatS1Desc') },
      { id: 's2', cat: 'seller' as const, icon: CreditCard, accent: 'text-sky-600 dark:text-sky-400 bg-sky-500/10', title: t('sfModulesExt.pfFeatS2Title'), desc: t('sfModulesExt.pfFeatS2Desc') },
      { id: 's3', cat: 'seller' as const, icon: MessageSquare, accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/10', title: t('sfModulesExt.pfFeatS3Title'), desc: t('sfModulesExt.pfFeatS3Desc') },
      { id: 's4', cat: 'seller' as const, icon: Globe, accent: 'text-violet-600 dark:text-violet-400 bg-violet-500/10', title: t('sfModulesExt.pfFeatS4Title'), desc: t('sfModulesExt.pfFeatS4Desc') },
      { id: 'a1', cat: 'ai' as const, icon: Bot, accent: 'text-blue-600 dark:text-blue-400 bg-blue-500/10', title: t('sfModulesExt.pfFeatA1Title'), desc: t('sfModulesExt.pfFeatA1Desc') },
      { id: 'a2', cat: 'ai' as const, icon: Cpu, accent: 'text-cyan-600 dark:text-cyan-400 bg-cyan-500/10', title: t('sfModulesExt.pfFeatA2Title'), desc: t('sfModulesExt.pfFeatA2Desc') },
      { id: 'a3', cat: 'ai' as const, icon: Code2, accent: 'text-purple-600 dark:text-purple-400 bg-purple-500/10', title: t('sfModulesExt.pfFeatA3Title'), desc: t('sfModulesExt.pfFeatA3Desc') },
      { id: 'a4', cat: 'ai' as const, icon: Sparkles, accent: 'text-fuchsia-600 dark:text-fuchsia-400 bg-fuchsia-500/10', title: t('sfModulesExt.pfFeatA4Title'), desc: t('sfModulesExt.pfFeatA4Desc') },
      { id: 'sec1', cat: 'security' as const, icon: ShieldCheck, accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10', title: t('sfModulesExt.pfFeatSec1Title'), desc: t('sfModulesExt.pfFeatSec1Desc') },
      { id: 'sec2', cat: 'security' as const, icon: KeyRound, accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10', title: t('sfModulesExt.pfFeatSec2Title'), desc: t('sfModulesExt.pfFeatSec2Desc') },
      { id: 'sec3', cat: 'security' as const, icon: Lock, accent: 'text-slate-700 dark:text-slate-300 bg-slate-500/10', title: t('sfModulesExt.pfFeatSec3Title'), desc: t('sfModulesExt.pfFeatSec3Desc') },
    ],
    [t]
  );

  const visibleFeatures =
    activeFilter === 'all' ? featuresList : featuresList.filter((item) => item.cat === activeFilter);

  const filterTabs: Array<{ id: FeatureFilterTab; label: string }> = [
    { id: 'all', label: t('sfModulesExt.pfTabAll') },
    { id: 'buyer', label: t('sfModulesExt.pfTabBuyer') },
    { id: 'seller', label: t('sfModulesExt.pfTabSeller') },
    { id: 'ai', label: t('sfModulesExt.pfTabAi') },
    { id: 'security', label: t('sfModulesExt.pfTabSecurity') },
  ];

  return (
    <div
      data-testid="platform-features-page"
      className="space-y-6 pb-14 text-slate-900 dark:text-white"
    >
      {/* Shared polite live region outside buttons for screen-reader copy confirmation */}
      <span role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </span>

      {/* 1. HERO + AI QUICK-CONNECT COPY BOX */}
      <section className="rounded-2xl bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white border border-blue-500/30 p-5 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onNavigateBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('sfModulesExt.pfBackHomeBtn')}</span>
            </button>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/25 border border-blue-400/40 text-[11px] font-bold uppercase tracking-wider text-blue-100">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
              <span>{t('sfModulesExt.pfHeroBadge')}</span>
            </span>
          </div>

          <div className="max-w-3xl space-y-2.5">
            <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight leading-tight">
              {t('sfModulesExt.pfHeroTitle', { brand: brandName })}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100/90 leading-relaxed">
              {t('sfModulesExt.pfHeroSubtitle', { brand: brandName })}
            </p>
          </div>

          {/* Interactive AI Prompt Copy Box */}
          <div
            data-testid="pf-ai-prompt-box"
            className="rounded-xl bg-black/35 border border-white/15 p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-200">
                <Bot className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('sfModulesExt.pfCopyBoxTitle')}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="pf-copy-prompt-btn"
                  onClick={() => handleCopy('prompt', aiPromptText)}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#ee4d2d] to-amber-500 hover:opacity-95 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
                >
                  {copiedSlot === 'prompt' ? (
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {copiedSlot === 'prompt'
                      ? t('sfModulesExt.pfCopiedLabel')
                      : t('sfModulesExt.pfCopyPromptBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="pf-copy-llms-btn"
                  onClick={() => handleCopy('llms', llmsUrl)}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold border border-white/20 transition cursor-pointer"
                >
                  {copiedSlot === 'llms' ? (
                    <Check className="w-3.5 h-3.5 shrink-0 text-emerald-300" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {copiedSlot === 'llms'
                      ? t('sfModulesExt.pfCopiedLabel')
                      : t('sfModulesExt.pfCopyUrlOnlyBtn')}
                  </span>
                </button>
              </div>
            </div>

            <pre
              style={{ wordBreak: 'normal', overflowWrap: 'anywhere', colorScheme: 'dark' }}
              className="max-h-56 overflow-y-auto text-[11px] sm:text-xs font-mono text-blue-100/95 bg-slate-950/70 border border-white/10 rounded-lg p-3 whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed"
            >
              {aiPromptText}
            </pre>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-blue-200/85">
              <span>{t('sfModulesExt.pfCompatibleAis')}</span>
              <a
                href={llmsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-amber-300 hover:underline font-mono"
              >
                <span>/llms.txt</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={ucpUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-amber-300 hover:underline font-mono"
              >
                <span>/.well-known/ucp</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={buildExternalGuideUrl({ kind: 'ai' }, language)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="pf-ai-hub-link"
                className="inline-flex items-center gap-1 text-emerald-300 hover:underline font-mono font-bold"
              >
                <span>{t('sfModulesExt.aiGuideHubLink')}</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 1.5 COMPLETE 22-GUIDE PORTAL & /ai QUICK-EXECUTE HUB BANNER */}
      <section
        data-testid="pf-guide-portal-banner"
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
            data-testid="pf-guide-subdomain-btn"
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
            data-testid="pf-ai-hub-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold transition shadow-2xs"
          >
            <Bot className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('sfModulesExt.aiGuideHubLink')}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* 2. COMPLETE FEATURE MAP BY ROLE */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {t('sfModulesExt.pfCatalogHeading')}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('sfModulesExt.pfCatalogSubheading')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t('sfModulesExt.pfCatalogHeading')}>
            {filterTabs.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-[#ee4d2d] text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {visibleFeatures.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.id}
                className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-start gap-3"
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${feat.accent}`}>
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                    {feat.title}
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {feat.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. STEP-BY-STEP AI CONNECTION PLAYBOOK (BUYER & SELLER MCP) */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {t('sfModulesExt.pfMcpHeading')}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('sfModulesExt.pfMcpSubheading')}
            </p>
          </div>
          <div className="inline-flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 self-start">
            <button
              type="button"
              onClick={() => setAiMode('buyer')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                aiMode === 'buyer'
                  ? 'bg-white dark:bg-slate-900 text-[#ee4d2d] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('sfModulesExt.pfMcpTabBuyer')}
            </button>
            <button
              type="button"
              onClick={() => setAiMode('seller')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                aiMode === 'seller'
                  ? 'bg-white dark:bg-slate-900 text-[#ee4d2d] shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('sfModulesExt.pfMcpTabSeller')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <ol className="lg:col-span-6 space-y-3">
            {[1, 2, 3].map((stepNum) => (
              <li
                key={stepNum}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex items-start gap-3"
              >
                <span className="w-6 h-6 rounded-full bg-[#ee4d2d] text-white text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                  {stepNum}
                </span>
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {t(
                      aiMode === 'buyer'
                        ? `sfModulesExt.pfBuyerStep${stepNum}Title`
                        : `sfModulesExt.pfSellerStep${stepNum}Title`
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t(
                      aiMode === 'buyer'
                        ? `sfModulesExt.pfBuyerStep${stepNum}Desc`
                        : `sfModulesExt.pfSellerStep${stepNum}Desc`
                    )}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <div className="lg:col-span-6 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-400 font-mono">
                {aiMode === 'buyer' ? 'POST /api/mcp/buyer' : 'POST /api/mcp/seller'}
              </span>
              <button
                type="button"
                data-testid="pf-copy-mcp-btn"
                onClick={() => handleCopy('mcp', mcpSnippetJson)}
                className="min-h-[28px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold transition cursor-pointer"
              >
                {copiedSlot === 'mcp' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {copiedSlot === 'mcp' ? t('sfModulesExt.pfCopiedLabel') : t('sfModulesExt.pfCopyMcpJsonBtn')}
                </span>
              </button>
            </div>
            <pre className="text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
              {mcpSnippetJson}
            </pre>
            <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2 leading-relaxed">
              {t('sfModulesExt.pfSecurityGuardNote')}
            </div>
          </div>
        </div>
      </section>

      {/* 4. QUICK ACTION CTA STRIP */}
      <section className="rounded-2xl bg-gradient-to-r from-[#ee4d2d]/10 via-amber-500/10 to-blue-500/10 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
            {t('sfModulesExt.pfCtaHeading')}
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            {t('sfModulesExt.pfCtaSubheading')}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenStore}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold transition cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('sfModulesExt.pfCtaStoreBtn')}</span>
          </button>
          <a
            href={sellerPortalUrl}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
          >
            <Store className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('sfModulesExt.mobileNavMyStore')}</span>
          </a>
          <button
            type="button"
            onClick={onOpenAccount}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-[#ee4d2d] text-slate-900 dark:text-white text-xs font-bold transition cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('sfModulesExt.pfCtaAiKeyBtn')}</span>
          </button>
        </div>
      </section>
    </div>
  );
};

export default PlatformFeaturesView;
