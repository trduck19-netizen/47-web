import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Cpu,
  ExternalLink,
  FileText,
  Home,
  KeyRound,
  Landmark,
  LayoutGrid,
  LifeBuoy,
  Lightbulb,
  Menu,
  MessageSquare,
  Moon,
  PackagePlus,
  QrCode,
  ReceiptText,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  Terminal,
  Ticket,
  TrendingUp,
  Truck,
  UserCog,
  Webhook,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  ensureDomainLocalePacks,
  isLocaleChunkLoaded,
  useLanguage,
} from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { LanguageSelector } from '../components/LanguageSelector';
import { AccessibleModalShell } from '../components/ui/AccessibleModalShell';
import {
  applyStorefrontThemeToDocument,
  persistStorefrontTheme,
  readStorefrontThemePreference,
  subscribeStorefrontThemeChanges,
  type StorefrontTheme,
} from '../utils/storefrontTheme';
import {
  GUIDE_ARTICLES,
  GUIDE_TRACKS,
  getGuideArticleBySlug,
  getGuideArticlesByTrack,
  type GuideArticleMeta,
  type GuideAudience,
  type GuideBadgeTone,
  type GuideTrackId,
} from './guideCatalog';
import {
  GUIDE_CANONICAL_ORIGIN,
  STOREFRONT_CANONICAL_ORIGIN,
  buildExternalGuideUrl,
  buildGuidePath,
  buildStorefrontDeepLink,
  getStorefrontBaseUrl,
  isGuideHost,
  isGuidePathname,
  parseGuideRoute,
  type GuideRouteTarget,
  type GuideViewRoute,
} from './guideRouting';
import { AiQuickExecuteHub, copyGuideTextSafe } from './AiQuickExecuteHub';
import { GuideSearchModal } from './GuideSearchModal';

const ICON_MAP: Record<string, LucideIcon> = {
  Compass,
  ShoppingBag,
  Store,
  Bot,
  ShieldCheck,
  LayoutGrid,
  KeyRound,
  UserCog,
  Search,
  PackagePlus,
  Ticket,
  QrCode,
  ReceiptText,
  ShieldAlert,
  MessageSquare,
  Boxes,
  Landmark,
  Truck,
  TrendingUp,
  Send,
  Cpu,
  Sparkles,
  Terminal,
  Webhook,
  Scale,
  LifeBuoy,
  BookOpen,
};

const TRACK_TONE_CLASSES: Record<
  GuideBadgeTone,
  { badge: string; iconBg: string; border: string; activeText: string }
> = {
  sky: {
    badge: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
    iconBg: 'bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
    border: 'hover:border-sky-300 dark:hover:border-sky-500/50',
    activeText: 'text-sky-700 dark:text-sky-300',
  },
  orange: {
    badge: 'bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300',
    iconBg: 'bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
    border: 'hover:border-orange-300 dark:hover:border-orange-500/50',
    activeText: 'text-orange-700 dark:text-orange-300',
  },
  emerald: {
    badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
    iconBg: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    border: 'hover:border-emerald-300 dark:hover:border-emerald-500/50',
    activeText: 'text-emerald-700 dark:text-emerald-300',
  },
  violet: {
    badge: 'bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300',
    iconBg: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
    border: 'hover:border-violet-300 dark:hover:border-violet-500/50',
    activeText: 'text-violet-700 dark:text-violet-300',
  },
  amber: {
    badge: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
    iconBg: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    border: 'hover:border-amber-300 dark:hover:border-amber-500/50',
    activeText: 'text-amber-700 dark:text-amber-300',
  },
};

function renderCatalogIcon(iconName: string, className = 'w-4 h-4'): React.ReactNode {
  const IconComp = ICON_MAP[iconName] || BookOpen;
  return <IconComp className={className} aria-hidden={true} />;
}

export const GuidePortalApp: React.FC = () => {
  const { language, syncLanguageFromUrl, isLocaleReady, isSwitchingLocale, t } = useLanguage();
  const { brand, updateBrandLocal } = useBrand();
  const syncLangRef = useRef(syncLanguageFromUrl);
  syncLangRef.current = syncLanguageFromUrl;

  const [route, setRoute] = useState<GuideViewRoute>(() => {
    if (typeof window === 'undefined') return { kind: 'home' };
    return parseGuideRoute(window.location.pathname, window.location.hostname);
  });
  const [audienceFilter, setAudienceFilter] = useState<GuideAudience>('all');
  const [theme, setTheme] = useState<StorefrontTheme>(() => readStorefrontThemePreference());
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [collapsedTracks, setCollapsedTracks] = useState<Record<string, boolean>>({});
  const [isGuidePackReady, setIsGuidePackReady] = useState<boolean>(() =>
    isLocaleChunkLoaded(language, ['guide'])
  );

  // Accessible copy feedback (non-disabled buttons + outside live region)
  const [copiedSlot, setCopiedSlot] = useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = useState<string>('');
  const [guideProtectionCfg, setGuideProtectionCfg] = useState<{
    protectionWindowEnabled: boolean;
    digitalProtectionHours: number;
    physicalProtectionHours: number;
  }>(() => {
    if (typeof window !== 'undefined') {
      const injected = (window as unknown as {
        __WCG_GUIDE_CONFIG__?: {
          protectionWindowEnabled?: boolean;
          digitalProtectionHours?: number;
          physicalProtectionHours?: number;
        };
      }).__WCG_GUIDE_CONFIG__;
      if (injected && typeof injected === 'object') {
        return {
          protectionWindowEnabled: injected.protectionWindowEnabled === true,
          digitalProtectionHours:
            typeof injected.digitalProtectionHours === 'number' && Number.isFinite(injected.digitalProtectionHours)
              ? Math.max(0, Math.min(720, Math.round(injected.digitalProtectionHours)))
              : 48,
          physicalProtectionHours:
            typeof injected.physicalProtectionHours === 'number' && Number.isFinite(injected.physicalProtectionHours)
              ? Math.max(0, Math.min(720, Math.round(injected.physicalProtectionHours)))
              : 168,
        };
      }
    }
    return { protectionWindowEnabled: false, digitalProtectionHours: 48, physicalProtectionHours: 168 };
  });
  const lastCopyStatusRef = useRef<string>('');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Non-blocking sync of brand identity & Guide protection toggle from `/api/brand` (with Storefront fallback when Guide DB is unbound)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const controller = new AbortController();
    let active = true;
    const applyBrandFeatures = (payload: any) => {
      const f = payload?.features;
      if (!f || typeof f !== 'object') return;
      if (typeof f.guide_protection_window_enabled === 'boolean') {
        setGuideProtectionCfg({
          protectionWindowEnabled: f.guide_protection_window_enabled === true,
          digitalProtectionHours:
            typeof f.guide_digital_protection_hours === 'number' && Number.isFinite(f.guide_digital_protection_hours)
              ? Math.max(0, Math.min(720, Math.round(f.guide_digital_protection_hours)))
              : 48,
          physicalProtectionHours:
            typeof f.guide_physical_protection_hours === 'number' && Number.isFinite(f.guide_physical_protection_hours)
              ? Math.max(0, Math.min(720, Math.round(f.guide_physical_protection_hours)))
              : 168,
        });
      }
    };
    const brandQuery = language === 'vi' ? '?lang=vi' : '';
    const onGuideOrigin = isGuideHost(window.location.hostname);
    void fetch(`/api/brand${brandQuery}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((localData: any) => {
        if (!active || !localData) return;
        applyBrandFeatures(localData);
        if (!onGuideOrigin || String(localData.catalogEpoch ?? '') !== '0') return;
        return fetch(`${STOREFRONT_CANONICAL_ORIGIN}/api/brand${brandQuery}`, { signal: controller.signal })
          .then((r) => (r.ok ? r.json() : null))
          .then((remoteData: any) => {
            if (!active || !remoteData?.success) return;
            if (remoteData.brand) {
              updateBrandLocal(remoteData.brand, false);
            }
            applyBrandFeatures(remoteData);
          });
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [updateBrandLocal, language]);

  // Ensure lazy `guide` & `storefront` domain packs are loaded cleanly without key flicker
  useEffect(() => {
    let cancelled = false;
    if (isLocaleChunkLoaded(language, ['guide', 'storefront'])) {
      setIsGuidePackReady(true);
      return;
    }
    setIsGuidePackReady(false);
    const guardTimer = setTimeout(() => {
      if (!cancelled) setIsGuidePackReady(true);
    }, 3500);
    void ensureDomainLocalePacks(['guide', 'storefront'], language).finally(() => {
      clearTimeout(guardTimer);
      if (!cancelled) setIsGuidePackReady(true);
    });
    return () => {
      cancelled = true;
      clearTimeout(guardTimer);
    };
  }, [language]);

  // Dismiss initial #app-preloader cleanly once both base locale and guide pack are ready
  useEffect(() => {
    if (!isLocaleReady || !isGuidePackReady) return;
    if (typeof window !== 'undefined') {
      (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
    }
    const dismiss = () => {
      const preloader = document.getElementById('app-preloader');
      if (preloader) {
        preloader.style.opacity = '0';
        preloader.style.pointerEvents = 'none';
        setTimeout(() => {
          if (preloader.parentNode) preloader.parentNode.removeChild(preloader);
        }, 320);
      }
    };
    dismiss();
    const raf = requestAnimationFrame(dismiss);
    return () => cancelAnimationFrame(raf);
  }, [isLocaleReady, isGuidePackReady]);

  // Sync Light/Dark theme with shared storefrontTheme SSOT so F5 persists cleanly
  useEffect(() => {
    const initial = readStorefrontThemePreference();
    setTheme(initial);
    applyStorefrontThemeToDocument(initial);
    return subscribeStorefrontThemeChanges((next) => {
      setTheme(next);
      applyStorefrontThemeToDocument(next);
    });
  }, []);

  const handleToggleTheme = useCallback(() => {
    const next: StorefrontTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    persistStorefrontTheme(next);
  }, [theme]);

  // Keep browser URL canonical when language changes while preserving active route
  useEffect(() => {
    if (typeof window === 'undefined' || route.kind === 'not-found' || isSwitchingLocale) return;
    const expectedPath = buildGuidePath(route, language);
    if (window.location.pathname !== expectedPath) {
      window.history.replaceState(null, '', expectedPath + window.location.hash);
    }
  }, [language, route, isSwitchingLocale]);

  // Listen to browser Back / Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      syncLangRef.current();
      const { pathname, hostname } = window.location;
      if (!isGuideHost(hostname) && !isGuidePathname(pathname)) {
        window.location.reload();
        return;
      }
      setRoute(parseGuideRoute(pathname, hostname));
      setIsMobileMenuOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback(
    (target: GuideRouteTarget, options?: { filterAudience?: GuideAudience }) => {
      if (options?.filterAudience) {
        setAudienceFilter(options.filterAudience);
      }
      setRoute(target);
      setIsMobileMenuOpen(false);
      if (typeof window !== 'undefined') {
        const nextPath = buildGuidePath(target, language);
        if (window.location.pathname !== nextPath || window.location.hash) {
          window.history.pushState(null, '', nextPath);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [language]
  );

  const handleCopyText = useCallback(
    async (slot: string, text: string) => {
      const ok = await copyGuideTextSafe(text);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      let msg = ok ? t('guidePortal.ui.copied') : t('guidePortal.ui.copyFailed');
      if (msg === lastCopyStatusRef.current) msg += '\u00A0';
      lastCopyStatusRef.current = msg;
      setCopyStatusText(msg);
      if (ok) setCopiedSlot(slot);
      copyTimerRef.current = setTimeout(() => {
        setCopiedSlot(null);
        setCopyStatusText('');
      }, 2400);
    },
    [t]
  );

  const activeArticle: GuideArticleMeta | undefined = useMemo(() => {
    if (route.kind !== 'article') return undefined;
    return getGuideArticleBySlug(route.slug);
  }, [route]);

  const brandName = String(brand?.brandName || '').trim() || 'Universal Mall';
  const rawBrandLogo = String(brand?.logoUrl || '').trim();
  const safeLogoSrc =
    rawBrandLogo && !/(?:^|\/)logo\.(?:png|webp)$/i.test(rawBrandLogo) ? rawBrandLogo : '/mall-logo.svg';
  const storefrontOrigin = getStorefrontBaseUrl();

  // Dynamic document.title + canonical <link> + <meta name="description">
  useEffect(() => {
    if (typeof document === 'undefined' || !isGuidePackReady) return;
    const portalLabel = t('guidePortal.ui.portalName', { brand: brandName });
    let nextTitle = `${portalLabel} — ${t('guidePortal.ui.portalTagline')}`;
    let nextDesc = t('guidePortal.ui.heroSubtitle');

    if (route.kind === 'ai') {
      nextTitle = `${t('guidePortal.aiHub.title')} — ${portalLabel}`;
      nextDesc = t('guidePortal.aiHub.subtitle');
    } else if (route.kind === 'article' && activeArticle) {
      nextTitle = `${t(`guidePortal.articles.${activeArticle.keyId}.title`)} — ${portalLabel}`;
      nextDesc = t(`guidePortal.articles.${activeArticle.keyId}.summary`);
    } else if (route.kind === 'not-found') {
      nextTitle = `${t('guidePortal.ui.notFoundTitle')} — ${portalLabel}`;
      nextDesc = t('guidePortal.ui.notFoundDesc');
    }

    document.title = nextTitle;

    if (route.kind !== 'not-found') {
      const canonicalHref = buildExternalGuideUrl(route, language);
      let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!link && document.head) {
        link = document.createElement('link');
        link.rel = 'canonical';
        document.head.appendChild(link);
      }
      if (link) link.href = canonicalHref;
    }

    const metaDesc = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (metaDesc && nextDesc) {
      metaDesc.setAttribute('content', nextDesc.slice(0, 160));
    }
  }, [route, activeArticle, brandName, language, isGuidePackReady, t]);

  const prevNextGuides = useMemo(() => {
    if (!activeArticle) return { prev: undefined, next: undefined };
    const idx = GUIDE_ARTICLES.findIndex((item) => item.slug === activeArticle.slug);
    return {
      prev: idx > 0 ? GUIDE_ARTICLES[idx - 1] : undefined,
      next: idx >= 0 && idx < GUIDE_ARTICLES.length - 1 ? GUIDE_ARTICLES[idx + 1] : undefined,
    };
  }, [activeArticle]);

  const relatedArticles = useMemo(() => {
    if (!activeArticle) return [];
    return activeArticle.relatedSlugs
      .map((slug) => getGuideArticleBySlug(slug))
      .filter((item): item is GuideArticleMeta => Boolean(item));
  }, [activeArticle]);

  const filteredTrackGroups = useMemo(() => {
    return GUIDE_TRACKS.map((track) => {
      const allInTrack = getGuideArticlesByTrack(track.id);
      const visible =
        audienceFilter === 'all'
          ? allInTrack
          : allInTrack.filter(
              (a) => a.audience === audienceFilter || (audienceFilter !== 'ai' && a.audience === 'all')
            );
      return { track, articles: visible };
    }).filter((g) => g.articles.length > 0);
  }, [audienceFilter]);

  const tocItems = useMemo(() => {
    if (route.kind === 'article' && activeArticle) {
      const items = [
        { id: 'guide-prereq', label: t('guidePortal.ui.prereqTitle') },
        { id: 'guide-steps', label: t('guidePortal.ui.stepsTitle') },
      ];
      if (activeArticle.codeSnippet) {
        items.push({ id: 'guide-snippet', label: t('guidePortal.ui.codeSnippetTitle') });
      }
      items.push(
        { id: 'guide-tip', label: t('guidePortal.ui.proTipTitle') },
        { id: 'guide-faq', label: t('guidePortal.ui.faqTitle') },
        { id: 'guide-related', label: t('guidePortal.ui.relatedTitle') }
      );
      return items;
    }
    if (route.kind === 'ai') {
      return [
        { id: 'ai-hero', label: t('guidePortal.aiHub.quickStartTitle') },
        { id: 'ai-mcp-gen', label: t('guidePortal.ui.codeSnippetTitle') },
        { id: 'ai-endpoints', label: t('guidePortal.aiHub.endpointsTitle') },
        { id: 'ai-reference', label: t('guidePortal.aiHub.tabBuyerMcp') },
        { id: 'ai-boundaries', label: t('guidePortal.aiHub.tabBoundaries') },
      ];
    }
    return GUIDE_TRACKS.map((tr) => ({
      id: `track-${tr.id}`,
      label: t(`guidePortal.tracks.${tr.id}.title`),
    }));
  }, [route.kind, activeArticle, t]);

  const buildArticleMarkdown = useCallback(
    (article: GuideArticleMeta): string => {
      const keyBase = `guidePortal.articles.${article.keyId}`;
      const canonicalUrl = buildExternalGuideUrl({ kind: 'article', slug: article.slug }, language);
      const deepUrl = buildStorefrontDeepLink(article.deepLinkPath, language);
      const lines: string[] = [
        `# ${t(`${keyBase}.title`)}`,
        '',
        `> ${t(`${keyBase}.summary`)}`,
        '',
        `- Canonical URL: ${canonicalUrl}`,
        `- Deep Link: ${deepUrl}`,
        `- Track: ${t(`guidePortal.tracks.${article.trackId}.title`)}`,
        '',
        `## ${t('guidePortal.ui.prereqTitle')}`,
        t(`${keyBase}.prereq`),
        '',
        `## ${t('guidePortal.ui.stepsTitle')}`,
      ];
      for (let step = 1; step <= article.stepCount; step++) {
        lines.push(`${step}. **${t(`${keyBase}.step${step}Title`)}** — ${t(`${keyBase}.step${step}Desc`)}`);
      }
      if (article.codeSnippet) {
        lines.push(
          '',
          `## ${t(article.codeSnippet.labelKey)}`,
          `\`\`\`${article.codeSnippet.lang}`,
          article.codeSnippet.content,
          '```'
        );
      }
      lines.push(
        '',
        `## ${t('guidePortal.ui.proTipTitle')}`,
        t(`${keyBase}.tip`),
        '',
        `## ${t('guidePortal.ui.faqTitle')}`
      );
      for (let f = 1; f <= article.troubleshootCount; f++) {
        lines.push(`- **Q:** ${t(`${keyBase}.faq${f}Q`)}`, `  **A:** ${t(`${keyBase}.faq${f}A`)}`);
      }
      return lines.join('\n');
    },
    [language, t]
  );

  const getBadgeLabel = (badge?: GuideArticleMeta['badge']): { label: string; cls: string } | null => {
    if (!badge) return null;
    if (badge === 'AI') {
      return {
        label: t('guidePortal.ui.badgeAi'),
        cls: 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30',
      };
    }
    if (badge === 'NEW') {
      return {
        label: t('guidePortal.ui.badgeNew'),
        cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30',
      };
    }
    return {
      label: t('guidePortal.ui.badgePopular'),
      cls: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30',
    };
  };

  const getAudienceLabel = (aud: GuideAudience): string => {
    if (aud === 'buyer') return t('guidePortal.ui.audienceBuyer');
    if (aud === 'seller') return t('guidePortal.ui.audienceSeller');
    if (aud === 'ai') return t('guidePortal.ui.audienceAi');
    return t('guidePortal.ui.audienceAll');
  };

  const toggleTrackCollapse = (trackId: GuideTrackId) => {
    setCollapsedTracks((prev) => ({ ...prev, [trackId]: !prev[trackId] }));
  };

  const renderSidebarNav = (isMobile = false) => (
    <nav aria-label={t('guidePortal.ui.sidebarTitle')} className="space-y-4">
      {/* Highlighted AI Quick-Execute Hub Button */}
      <button
        type="button"
        data-testid={isMobile ? 'guide-mobile-nav-ai-hub' : 'guide-nav-ai-hub'}
        onClick={() => navigateTo({ kind: 'ai' })}
        aria-current={route.kind === 'ai' ? 'page' : undefined}
        className={`w-full text-left rounded-xl p-3 border transition cursor-pointer flex items-center gap-2.5 ${
          route.kind === 'ai'
            ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white border-violet-500 shadow-sm'
            : 'bg-violet-50/90 dark:bg-violet-950/35 text-violet-950 dark:text-violet-100 border-violet-200 dark:border-violet-800/70 hover:border-violet-400'
        }`}
      >
        <div
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            route.kind === 'ai'
              ? 'bg-white/20 text-white'
              : 'bg-violet-600 text-white'
          }`}
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-extrabold truncate">{t('guidePortal.ui.openAiHub')}</div>
          <div
            className={`text-[10.5px] font-mono truncate ${
              route.kind === 'ai' ? 'text-violet-100' : 'text-violet-700 dark:text-violet-300'
            }`}
          >
            /ai · 44 MCP Tools
          </div>
        </div>
      </button>

      {/* Guide Home Button */}
      <button
        type="button"
        onClick={() => navigateTo({ kind: 'home' }, { filterAudience: 'all' })}
        aria-current={route.kind === 'home' ? 'page' : undefined}
        className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
          route.kind === 'home'
            ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
        }`}
      >
        <Home className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{t('guidePortal.ui.backToHome')}</span>
      </button>

      {/* 5 Collapsible Tracks + 22 Numbered Guides */}
      <div className="space-y-3">
        {GUIDE_TRACKS.map((track) => {
          const articles = getGuideArticlesByTrack(track.id);
          const isCollapsed = Boolean(collapsedTracks[track.id]);
          const tone = TRACK_TONE_CLASSES[track.badgeTone];
          return (
            <div key={track.id} className="space-y-1">
              <button
                type="button"
                onClick={() => toggleTrackCollapse(track.id)}
                aria-expanded={!isCollapsed}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${tone.iconBg}`}>
                    {renderCatalogIcon(track.iconName, 'w-3 h-3')}
                  </span>
                  <span className="line-clamp-2 leading-snug text-left">{t(`guidePortal.tracks.${track.id}.title`)}</span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {!isCollapsed && (
                <ul className="m-0 p-0 list-none space-y-0.5 pl-1">
                  {articles.map((art) => {
                    const isActive = route.kind === 'article' && route.slug === art.slug;
                    const artTitle = t(`guidePortal.articles.${art.keyId}.title`);
                    return (
                      <li key={art.slug}>
                        <a
                          href={buildGuidePath({ kind: 'article', slug: art.slug }, language)}
                          onClick={(e) => {
                            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                              e.preventDefault();
                              navigateTo({ kind: 'article', slug: art.slug });
                            }
                          }}
                          aria-current={isActive ? 'page' : undefined}
                          title={artTitle}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition min-w-0 ${
                            isActive
                              ? 'bg-sky-50 dark:bg-sky-500/15 text-sky-800 dark:text-sky-200 font-bold border border-sky-200/80 dark:border-sky-500/30'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white font-medium'
                          }`}
                        >
                          <span className="font-mono text-[10px] font-bold text-slate-400 dark:text-slate-500 shrink-0 w-4">
                            {String(art.order).padStart(2, '0')}
                          </span>
                          <span className="line-clamp-2 leading-snug flex-1 min-w-0 break-words">{artTitle}</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </nav>
  );

  // Skeleton while lazy guide pack is downloading (all hooks declared above!)
  if (!isGuidePackReady) {
    return (
      <div className="min-h-dvh bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        <div className="h-16 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between">
          <div className="h-7 w-40 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="flex items-center gap-2">
            <div className="h-8 w-28 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-8 w-16 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
        </div>
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="hidden lg:block lg:col-span-3 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-10 rounded-xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
            ))}
          </div>
          <div className="lg:col-span-9 space-y-4">
            <div className="h-40 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-28 rounded-2xl bg-slate-100 dark:bg-slate-900 animate-pulse" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="guide-portal-app"
      className="min-h-dvh flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-x-clip w-full max-w-full"
    >
      {/* Shared screen-reader live region outside buttons */}
      <span role="status" aria-live="polite" className="sr-only">
        {copyStatusText}
      </span>

      {/* STICKY TOP HEADER */}
      <header className="sticky top-0 z-40 h-16 min-h-0 p-0 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="w-full max-w-[1440px] mx-auto h-full px-2.5 sm:px-5 flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
          {/* Left: Mobile Drawer Button + Brand Logo + Portal Name */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              aria-expanded={isMobileMenuOpen}
              aria-controls="guide-mobile-sidebar"
              aria-label={
                isMobileMenuOpen
                  ? t('guidePortal.ui.mobileMenuClose')
                  : t('guidePortal.ui.mobileMenuOpen')
              }
              data-testid="guide-mobile-menu-btn"
              className="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>

            <a
              href={buildGuidePath({ kind: 'home' }, language)}
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                  e.preventDefault();
                  navigateTo({ kind: 'home' }, { filterAudience: 'all' });
                }
              }}
              className="inline-flex items-center gap-2 min-w-0 group focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-2 rounded-lg"
            >
              <div className="w-8 h-8 rounded-lg bg-[#ee4d2d] flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                <img
                  src={safeLogoSrc}
                  alt={brandName}
                  width={32}
                  height={32}
                  decoding="async"
                  onError={(e) => {
                    const img = e.currentTarget;
                    img.onerror = null;
                    if (img.dataset.fallbackApplied === '1') return;
                    img.dataset.fallbackApplied = '1';
                    img.src = '/logo.webp';
                  }}
                  className="w-full h-full object-contain bg-white p-0.5"
                />
              </div>
              <span className="font-extrabold text-sm text-slate-900 dark:text-white truncate max-w-[100px] sm:max-w-[140px] xl:max-w-[155px] group-hover:text-[#ee4d2d] transition">
                {brandName}
              </span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-extrabold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shrink-0 max-w-[96px] truncate">
                {t('guidePortal.ui.portalName', { brand: '' }).trim()}
              </span>
            </a>
          </div>

          {/* Center: Role Quick-Tabs (Desktop) */}
          <nav
            aria-label={t('guidePortal.ui.quickActionsTitle')}
            className="hidden lg:flex items-center gap-1 min-w-0 overflow-hidden"
          >
            <button
              type="button"
              onClick={() => navigateTo({ kind: 'home' }, { filterAudience: 'all' })}
              className={`hidden 2xl:inline-flex items-center px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                route.kind === 'home' && audienceFilter === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t('guidePortal.ui.backToHome')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo({ kind: 'home' }, { filterAudience: 'buyer' })}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                route.kind === 'home' && audienceFilter === 'buyer'
                  ? 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-200'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t('guidePortal.tracks.buyer.shortTitle')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo({ kind: 'home' }, { filterAudience: 'seller' })}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                route.kind === 'home' && audienceFilter === 'seller'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t('guidePortal.tracks.seller.shortTitle')}
            </button>
            <button
              type="button"
              data-testid="guide-header-ai-tab"
              onClick={() => navigateTo({ kind: 'ai' })}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer whitespace-nowrap ${
                route.kind === 'ai'
                  ? 'bg-violet-600 text-white shadow-xs'
                  : 'bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 hover:bg-violet-100 dark:hover:bg-violet-500/25'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('guidePortal.tracks.ai-hub.shortTitle')}</span>
            </button>
          </nav>

          {/* Right: Search + 6-Lang Selector + Theme Toggle + Open Storefront */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-testid="guide-open-search-btn"
              onClick={() => setIsSearchOpen(true)}
              aria-label={t('guidePortal.ui.searchPlaceholder')}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0"
            >
              <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
              <span className="hidden 2xl:inline max-w-[130px] truncate">
                {t('guidePortal.ui.searchPlaceholder')}
              </span>
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400">
                Ctrl K
              </kbd>
            </button>

            <LanguageSelector variant="compact" />

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={t('guidePortal.ui.toggleTheme')}
              title={t('guidePortal.ui.toggleTheme')}
              data-testid="guide-theme-toggle-btn"
              className="w-9 h-9 inline-flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 transition cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <a
              href={buildStorefrontDeepLink('/', language)}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold transition shadow-2xs shrink-0 whitespace-nowrap"
            >
              <span>{t('guidePortal.ui.openStorefront')}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>
      </header>

      {/* 3-PANE DOCS LAYOUT */}
      <div className="max-w-[1440px] w-full mx-auto flex-1 flex items-start px-3 sm:px-5">
        {/* LEFT SIDEBAR (Desktop) */}
        <aside className="hidden lg:block w-72 shrink-0 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto py-6 pr-4 border-r border-slate-200 dark:border-slate-800">
          {renderSidebarNav(false)}
        </aside>

        {/* MAIN CONTENT COLUMN */}
        <main className="min-w-0 flex-1 py-6 sm:py-8 lg:px-8 space-y-10">
          {/* VIEW 1: GUIDE HOME */}
          {route.kind === 'home' && (
            <div data-testid="guide-home-view" className="space-y-8 min-w-0">
              {/* Hero Banner */}
              <section className="rounded-2xl bg-gradient-to-br from-slate-50 via-white to-sky-50/70 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 border border-slate-200 dark:border-slate-800 p-5 sm:p-8 space-y-5 shadow-2xs min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/20 text-[11px] font-extrabold">
                    <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('guidePortal.ui.heroEyebrow')}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-words">
                    {t('guidePortal.ui.canonicalBanner', { guideOrigin: GUIDE_CANONICAL_ORIGIN })}
                  </span>
                </div>

                <div className="space-y-2.5 max-w-3xl">
                  <h1 className="m-0 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight break-words">
                    {t('guidePortal.ui.heroTitle', { brand: brandName })}
                  </h1>
                  <p className="m-0 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                    {t('guidePortal.ui.heroSubtitle')}
                  </p>
                </div>

                {/* Embedded Search Trigger Bar */}
                <button
                  type="button"
                  onClick={() => setIsSearchOpen(true)}
                  className="w-full max-w-xl flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500 text-left transition shadow-2xs cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5 min-w-0 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                    <Search className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="truncate">{t('guidePortal.ui.searchPlaceholder')}</span>
                  </span>
                  <kbd className="hidden sm:inline-flex px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                    Ctrl K
                  </kbd>
                </button>
              </section>

              {/* 4 Role Quick-Start Cards */}
              <section className="space-y-3 min-w-0">
                <h2 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  {t('guidePortal.ui.quickActionsTitle')}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <button
                    type="button"
                    onClick={() => navigateTo({ kind: 'article', slug: 'platform-overview' })}
                    className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-sky-400 dark:hover:border-sky-500/60 p-4 sm:p-5 transition shadow-2xs flex items-start gap-3.5 cursor-pointer group min-w-0"
                  >
                    <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                      <Compass className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-sky-600 dark:group-hover:text-sky-400 transition break-words">
                        {t('guidePortal.tracks.getting-started.title')}
                      </div>
                      <p className="m-0 text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                        {t('guidePortal.tracks.getting-started.desc')}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateTo({ kind: 'article', slug: 'search-filter-compare' })}
                    className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-orange-400 dark:hover:border-orange-500/60 p-4 sm:p-5 transition shadow-2xs flex items-start gap-3.5 cursor-pointer group min-w-0"
                  >
                    <div className="w-10 h-10 rounded-xl bg-orange-100 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 flex items-center justify-center shrink-0">
                      <ShoppingBag className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-orange-600 dark:group-hover:text-orange-400 transition break-words">
                        {t('guidePortal.ui.quickBuyerTitle')}
                      </div>
                      <p className="m-0 text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                        {t('guidePortal.ui.quickBuyerDesc')}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateTo({ kind: 'article', slug: 'open-shop-studio-policies' })}
                    className="text-left rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-500/60 p-4 sm:p-5 transition shadow-2xs flex items-start gap-3.5 cursor-pointer group min-w-0"
                  >
                    <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition break-words">
                        {t('guidePortal.ui.quickSellerTitle')}
                      </div>
                      <p className="m-0 text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                        {t('guidePortal.ui.quickSellerDesc')}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid="guide-home-ai-card"
                    onClick={() => navigateTo({ kind: 'ai' })}
                    className="text-left rounded-2xl bg-gradient-to-br from-violet-50 via-white to-indigo-50 dark:from-violet-950/40 dark:via-slate-900 dark:to-indigo-950/40 border border-violet-300 dark:border-violet-700/60 hover:border-violet-500 p-4 sm:p-5 transition shadow-2xs flex items-start gap-3.5 cursor-pointer group min-w-0"
                  >
                    <div className="w-10 h-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-extrabold text-violet-900 dark:text-violet-200 flex items-center gap-1.5 flex-wrap">
                        <span>{t('guidePortal.ui.quickAiTitle')}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-violet-600 text-white">
                          /ai
                        </span>
                      </div>
                      <p className="m-0 text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                        {t('guidePortal.ui.quickAiDesc')}
                      </p>
                    </div>
                  </button>
                </div>
              </section>

              {/* Complete 5-Track / 22-Guide Directory */}
              <section className="space-y-6 min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="space-y-0.5 min-w-0">
                    <h2 className="m-0 text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                      {t('guidePortal.ui.allTracks')}
                    </h2>
                    <p className="m-0 text-xs text-slate-500 dark:text-slate-400">
                      {t('guidePortal.ui.trackCountBadge', { count: GUIDE_ARTICLES.length })}
                    </p>
                  </div>

                  {/* Audience Filter Pills */}
                  <div
                    role="tablist"
                    aria-label={t('guidePortal.ui.allTracks')}
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {(
                      [
                        { id: 'all', label: t('guidePortal.ui.filterAll') },
                        { id: 'buyer', label: t('guidePortal.ui.filterBuyer') },
                        { id: 'seller', label: t('guidePortal.ui.filterSeller') },
                        { id: 'ai', label: t('guidePortal.ui.filterAi') },
                      ] as const
                    ).map((f) => {
                      const active = audienceFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setAudienceFilter(f.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Track Sections */}
                <div className="space-y-8">
                  {filteredTrackGroups.map(({ track, articles }) => {
                    const tone = TRACK_TONE_CLASSES[track.badgeTone];
                    return (
                      <div
                        key={track.id}
                        id={`track-${track.id}`}
                        className="scroll-mt-20 space-y-3.5 min-w-0"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${tone.iconBg}`}
                            >
                              {renderCatalogIcon(track.iconName, 'w-4 h-4')}
                            </div>
                            <div className="min-w-0">
                              <h3 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white break-words">
                                {t(`guidePortal.tracks.${track.id}.title`)}
                              </h3>
                              <p className="m-0 text-xs text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                                {t(`guidePortal.tracks.${track.id}.desc`)}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${tone.badge}`}
                          >
                            {t('guidePortal.ui.trackCountBadge', { count: articles.length })}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {articles.map((art) => {
                            const badgeMeta = getBadgeLabel(art.badge);
                            return (
                              <a
                                key={art.slug}
                                href={buildGuidePath({ kind: 'article', slug: art.slug }, language)}
                                onClick={(e) => {
                                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                                    e.preventDefault();
                                    navigateTo({ kind: 'article', slug: art.slug });
                                  }
                                }}
                                data-testid={`guide-card-${art.slug}`}
                                className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${tone.border} p-4 flex flex-col justify-between gap-3 transition shadow-2xs hover:shadow-sm group min-w-0`}
                              >
                                <div className="space-y-2 min-w-0">
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <div className="inline-flex items-center gap-1.5">
                                      <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-mono text-[10.5px] font-extrabold text-slate-700 dark:text-slate-300">
                                        {String(art.order).padStart(2, '0')}
                                      </span>
                                      <span className={`p-1 rounded-md ${tone.iconBg}`}>
                                        {renderCatalogIcon(art.iconName, 'w-3.5 h-3.5')}
                                      </span>
                                      {badgeMeta && (
                                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeMeta.cls}`}>
                                          {badgeMeta.label}
                                        </span>
                                      )}
                                    </div>
                                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                      <Clock className="w-3 h-3" aria-hidden="true" />
                                      <span>
                                        {t('guidePortal.ui.readTime', { minutes: art.estimatedMinutes })}
                                      </span>
                                    </span>
                                  </div>

                                  <h4 className="m-0 text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-[#ee4d2d] transition leading-snug break-words">
                                    {t(`guidePortal.articles.${art.keyId}.title`)}
                                  </h4>
                                  <p className="m-0 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed break-words">
                                    {t(`guidePortal.articles.${art.keyId}.summary`)}
                                  </p>
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs font-bold text-slate-700 dark:text-slate-300 group-hover:text-[#ee4d2d]">
                                  <span>{t('guidePortal.ui.openGuide')}</span>
                                  <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 shrink-0" aria-hidden="true" />
                                </div>
                              </a>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* VIEW 2: ARTICLE DETAIL */}
          {route.kind === 'article' && activeArticle && (
            <article data-testid="guide-article-view" className="space-y-7 min-w-0">
              {/* Breadcrumb */}
              <nav aria-label={t('guidePortal.ui.sidebarTitle')} className="text-xs text-slate-500 dark:text-slate-400">
                <ol className="flex flex-wrap items-center gap-1.5 list-none p-0 m-0">
                  <li>
                    <a
                      href={buildGuidePath({ kind: 'home' }, language)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                          e.preventDefault();
                          navigateTo({ kind: 'home' });
                        }
                      }}
                      className="hover:text-[#ee4d2d] hover:underline font-medium"
                    >
                      {t('guidePortal.ui.backToHome')}
                    </a>
                  </li>
                  <li className="inline-flex items-center gap-1.5">
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>{t(`guidePortal.tracks.${activeArticle.trackId}.title`)}</span>
                  </li>
                  <li className="inline-flex items-center gap-1.5 min-w-0">
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span className="font-bold text-slate-900 dark:text-white break-words">
                      {t(`guidePortal.articles.${activeArticle.keyId}.title`)}
                    </span>
                  </li>
                </ol>
              </nav>

              {/* Article Header */}
              <div className="space-y-4 pb-5 border-b border-slate-200 dark:border-slate-800 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-mono text-[11px] font-extrabold">
                    #{String(activeArticle.order).padStart(2, '0')}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {t(`guidePortal.tracks.${activeArticle.trackId}.title`)}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300">
                    {getAudienceLabel(activeArticle.audience)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('guidePortal.ui.readTime', { minutes: activeArticle.estimatedMinutes })}</span>
                  </span>
                </div>

                <h1 className="m-0 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight break-words">
                  {t(`guidePortal.articles.${activeArticle.keyId}.title`)}
                </h1>
                <p className="m-0 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                  {t(`guidePortal.articles.${activeArticle.keyId}.summary`)}
                </p>

                {/* Action Strip: Copy as Markdown for AI + Copy Canonical Link */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    data-testid="guide-copy-md-btn"
                    onClick={() => handleCopyText('article-md', buildArticleMarkdown(activeArticle))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold transition cursor-pointer"
                  >
                    {copiedSlot === 'article-md' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {copiedSlot === 'article-md'
                        ? t('guidePortal.ui.copied')
                        : `Markdown · ${t('guidePortal.ui.copyCode')}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        'article-link',
                        buildExternalGuideUrl({ kind: 'article', slug: activeArticle.slug }, language)
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition cursor-pointer"
                  >
                    {copiedSlot === 'article-link' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {copiedSlot === 'article-link'
                        ? t('guidePortal.ui.copied')
                        : t('guidePortal.ui.copyLink')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Optional Admin-Controlled Protection Window Callout (OFF by default — digital-first) */}
              {guideProtectionCfg.protectionWindowEnabled &&
                (activeArticle.slug === 'warranty-disputes-reviews' ||
                  activeArticle.slug === 'trust-safety-legal-overview' ||
                  activeArticle.slug === 'global-checkout-payments' ||
                  activeArticle.slug === 'order-history-instant-delivery') && (
                  <section
                    data-testid="guide-protection-window-callout"
                    className="rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-700/60 p-4 sm:p-5 space-y-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="m-0 text-xs font-extrabold uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                        {t('guidePortal.ui.protectionWindowTitle')}
                      </h2>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white">
                        {t('guidePortal.ui.protectionWindowBadge', {
                          digitalHours: guideProtectionCfg.digitalProtectionHours,
                          physicalHours: guideProtectionCfg.physicalProtectionHours,
                        })}
                      </span>
                    </div>
                    <p className="m-0 text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 leading-relaxed break-words">
                      {t('guidePortal.ui.protectionWindowDesc', {
                        digitalHours: guideProtectionCfg.digitalProtectionHours,
                        physicalHours: guideProtectionCfg.physicalProtectionHours,
                      })}
                    </p>
                  </section>
                )}

              {/* Prerequisites Callout */}
              <section
                id="guide-prereq"
                className="scroll-mt-20 rounded-2xl bg-sky-50/80 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/70 p-4 sm:p-5 space-y-1.5 min-w-0"
              >
                <h2 className="m-0 text-xs font-extrabold uppercase tracking-wider text-sky-900 dark:text-sky-200">
                  {t('guidePortal.ui.prereqTitle')}
                </h2>
                <p className="m-0 text-xs sm:text-sm text-sky-950 dark:text-sky-100 leading-relaxed break-words">
                  {t(`guidePortal.articles.${activeArticle.keyId}.prereq`)}
                </p>
              </section>

              {/* Numbered Step Cards */}
              <section id="guide-steps" className="scroll-mt-20 space-y-4 min-w-0">
                <h2 className="m-0 text-lg font-extrabold text-slate-900 dark:text-white">
                  {t('guidePortal.ui.stepsTitle')}
                </h2>
                <ol className="m-0 p-0 list-none space-y-3">
                  {Array.from({ length: activeArticle.stepCount }, (_, i) => i + 1).map((stepNum) => (
                    <li
                      key={stepNum}
                      className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex items-start gap-3.5 min-w-0"
                    >
                      <span className="w-8 h-8 rounded-xl bg-[#ee4d2d] text-white font-mono text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        {stepNum}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#ee4d2d]">
                          {t('guidePortal.ui.stepLabel', { step: stepNum })}
                        </div>
                        <h3 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                          {t(`guidePortal.articles.${activeArticle.keyId}.step${stepNum}Title`)}
                        </h3>
                        <p className="m-0 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                          {t(`guidePortal.articles.${activeArticle.keyId}.step${stepNum}Desc`)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>

              {/* Optional Copyable Code Snippet */}
              {activeArticle.codeSnippet && (
                <section id="guide-snippet" className="scroll-mt-20 space-y-3 min-w-0">
                  <h2 className="m-0 text-base font-extrabold text-slate-900 dark:text-white">
                    {t('guidePortal.ui.codeSnippetTitle')}
                  </h2>
                  <div className="rounded-2xl bg-slate-950 text-slate-100 border border-slate-800 p-4 space-y-2.5 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-200 break-words">
                        {t(activeArticle.codeSnippet.labelKey)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyText('article-code', activeArticle.codeSnippet!.content)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-bold transition cursor-pointer shrink-0"
                      >
                        {copiedSlot === 'article-code' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {copiedSlot === 'article-code'
                            ? t('guidePortal.ui.copied')
                            : t('guidePortal.ui.copyCode')}
                        </span>
                      </button>
                    </div>
                    <pre
                      style={{ wordBreak: 'normal', overflowWrap: 'anywhere' }}
                      className="m-0 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed"
                    >
                      {activeArticle.codeSnippet.content}
                    </pre>
                  </div>
                </section>
              )}

              {/* Pro Tip / Security Notice Callout */}
              <section
                id="guide-tip"
                className="scroll-mt-20 rounded-2xl bg-amber-50/85 dark:bg-amber-950/25 border border-amber-300/80 dark:border-amber-800/70 p-4 sm:p-5 flex items-start gap-3 min-w-0"
              >
                <Lightbulb className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <h2 className="m-0 text-xs font-extrabold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                    {t('guidePortal.ui.proTipTitle')}
                  </h2>
                  <p className="m-0 text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed break-words">
                    {t(`guidePortal.articles.${activeArticle.keyId}.tip`)}
                  </p>
                </div>
              </section>

              {/* Troubleshooting Accordion (native <details>, NO heading tags inside <summary>) */}
              <section id="guide-faq" className="scroll-mt-20 space-y-3 min-w-0">
                <h2 className="m-0 text-lg font-extrabold text-slate-900 dark:text-white">
                  {t('guidePortal.ui.faqTitle')}
                </h2>
                <div className="space-y-2.5">
                  {Array.from({ length: activeArticle.troubleshootCount }, (_, i) => i + 1).map((fIdx) => (
                    <details
                      key={fIdx}
                      className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
                    >
                      <summary className="px-4 py-3 text-xs sm:text-sm font-bold text-slate-900 dark:text-white cursor-pointer select-none break-words">
                        {t(`guidePortal.articles.${activeArticle.keyId}.faq${fIdx}Q`)}
                      </summary>
                      <div className="px-4 pb-3.5 pt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-200/70 dark:border-slate-800 break-words">
                        {t(`guidePortal.articles.${activeArticle.keyId}.faq${fIdx}A`)}
                      </div>
                    </details>
                  ))}
                </div>
              </section>

              {/* Primary Deep-Link CTA */}
              <section className="rounded-2xl bg-gradient-to-r from-[#ee4d2d]/10 via-orange-50 to-amber-50 dark:from-[#ee4d2d]/20 dark:via-slate-900 dark:to-slate-900 border border-[#ee4d2d]/25 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
                <div className="space-y-1 min-w-0">
                  <h2 className="m-0 text-base font-extrabold text-slate-900 dark:text-white break-words">
                    {t('guidePortal.ui.ctaCardTitle')}
                  </h2>
                  <p className="m-0 text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                    {t('guidePortal.ui.ctaCardDesc', { origin: storefrontOrigin })}
                  </p>
                </div>
                {activeArticle.deepLinkPath === '/ai' ? (
                  <button
                    type="button"
                    onClick={() => navigateTo({ kind: 'ai' })}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold shadow-xs transition cursor-pointer shrink-0"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{t(`guidePortal.articles.${activeArticle.keyId}.ctaLabel`)}</span>
                  </button>
                ) : (
                  <a
                    href={buildStorefrontDeepLink(activeArticle.deepLinkPath, language)}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="guide-article-deep-cta"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold shadow-xs transition shrink-0"
                  >
                    <span>{t(`guidePortal.articles.${activeArticle.keyId}.ctaLabel`)}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </a>
                )}
              </section>

              {/* Related Guides */}
              {relatedArticles.length > 0 && (
                <section id="guide-related" className="scroll-mt-20 space-y-3 min-w-0">
                  <h2 className="m-0 text-base font-extrabold text-slate-900 dark:text-white">
                    {t('guidePortal.ui.relatedTitle')}
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {relatedArticles.map((rel) => (
                      <a
                        key={rel.slug}
                        href={buildGuidePath({ kind: 'article', slug: rel.slug }, language)}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                            e.preventDefault();
                            navigateTo({ kind: 'article', slug: rel.slug });
                          }
                        }}
                        className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#ee4d2d]/50 p-3.5 space-y-1.5 transition group min-w-0"
                      >
                        <div className="text-[10.5px] font-mono font-bold text-slate-400">
                          #{String(rel.order).padStart(2, '0')}
                        </div>
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white group-hover:text-[#ee4d2d] leading-snug break-words">
                          {t(`guidePortal.articles.${rel.keyId}.title`)}
                        </div>
                      </a>
                    ))}
                  </div>
                </section>
              )}

              {/* Previous / Next Navigation Cards */}
              <nav
                aria-label={t('guidePortal.ui.sidebarTitle')}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-slate-200 dark:border-slate-800"
              >
                {prevNextGuides.prev ? (
                  <a
                    href={buildGuidePath({ kind: 'article', slug: prevNextGuides.prev.slug }, language)}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                        e.preventDefault();
                        navigateTo({ kind: 'article', slug: prevNextGuides.prev!.slug });
                      }
                    }}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 p-4 flex items-center gap-3 transition min-w-0"
                  >
                    <ArrowLeft className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {t('guidePortal.ui.prevGuide')}
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {t(`guidePortal.articles.${prevNextGuides.prev.keyId}.title`)}
                      </div>
                    </div>
                  </a>
                ) : (
                  <div />
                )}

                {prevNextGuides.next ? (
                  <a
                    href={buildGuidePath({ kind: 'article', slug: prevNextGuides.next.slug }, language)}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                        e.preventDefault();
                        navigateTo({ kind: 'article', slug: prevNextGuides.next!.slug });
                      }
                    }}
                    className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 p-4 flex items-center justify-end text-right gap-3 transition min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {t('guidePortal.ui.nextGuide')}
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                        {t(`guidePortal.articles.${prevNextGuides.next.keyId}.title`)}
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <div />
                )}
              </nav>
            </article>
          )}

          {/* VIEW 3: FLAGSHIP /ai QUICK-EXECUTE HUB */}
          {route.kind === 'ai' && (
            <AiQuickExecuteHub onNavigateArticle={(slug) => navigateTo({ kind: 'article', slug })} />
          )}

          {/* VIEW 4: NOT FOUND */}
          {(route.kind === 'not-found' || (route.kind === 'article' && !activeArticle)) && (
            <section
              data-testid="guide-not-found-view"
              className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 sm:p-10 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-2xl bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" aria-hidden="true" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h1 className="m-0 text-xl font-extrabold text-slate-900 dark:text-white">
                  {t('guidePortal.ui.notFoundTitle')}
                </h1>
                <p className="m-0 text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed break-words">
                  {t('guidePortal.ui.notFoundDesc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => navigateTo({ kind: 'home' })}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold transition cursor-pointer"
                >
                  <Home className="w-4 h-4" aria-hidden="true" />
                  <span>{t('guidePortal.ui.notFoundBackBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo({ kind: 'ai' })}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold transition cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>{t('guidePortal.ui.openAiHub')}</span>
                </button>
              </div>
            </section>
          )}

          {/* COMPACT PORTAL FOOTER */}
          <footer className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs text-slate-500 dark:text-slate-400">
            <p className="m-0 font-mono text-[11px] break-all">
              {t('guidePortal.ui.footerNote', {
                guideOrigin: GUIDE_CANONICAL_ORIGIN,
                origin: STOREFRONT_CANONICAL_ORIGIN,
              })}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <a
                href={buildStorefrontDeepLink('/terms', language)}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#ee4d2d] transition"
              >
                {t('guidePortal.ui.footerTerms')}
              </a>
              <a
                href={buildStorefrontDeepLink('/privacy', language)}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#ee4d2d] transition"
              >
                {t('guidePortal.ui.footerPrivacy')}
              </a>
              <a
                href={buildStorefrontDeepLink('/support', language)}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#ee4d2d] transition"
              >
                {t('guidePortal.ui.footerSupport')}
              </a>
              <a
                href={`${GUIDE_CANONICAL_ORIGIN}/ai.md`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-violet-600 dark:hover:text-violet-400 font-mono transition"
              >
                {t('guidePortal.ui.footerAiPlaybook')}
              </a>
            </div>
          </footer>
        </main>

        {/* RIGHT STICKY "ON THIS PAGE" TOC (XL Desktop) */}
        <aside className="hidden xl:block w-56 shrink-0 sticky top-16 h-[calc(100vh-4rem)] overflow-y-auto py-8 pl-4 border-l border-slate-200/80 dark:border-slate-800/80">
          <div className="space-y-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('guidePortal.ui.tocTitle')}
            </div>
            <ul className="m-0 p-0 list-none space-y-1.5">
              {tocItems.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="block text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white leading-snug break-words transition"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>

      {/* MOBILE SIDEBAR DRAWER (Native Top Layer via AccessibleModalShell) */}
      <AccessibleModalShell
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        ariaLabel={t('guidePortal.ui.sidebarTitle')}
        containerClassName="items-stretch justify-start p-0"
        panelClassName="w-[86vw] max-w-[320px] h-dvh bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        <div id="guide-mobile-sidebar" className="flex flex-col h-full min-h-0">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white truncate">
              {t('guidePortal.ui.sidebarTitle')}
            </span>
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(false)}
              aria-label={t('guidePortal.ui.mobileMenuClose')}
              className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-4">{renderSidebarNav(true)}</div>

          <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 shrink-0 bg-slate-50 dark:bg-slate-900/60">
            <a
              href={buildStorefrontDeepLink('/', language)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#ee4d2d] text-white text-xs font-extrabold"
            >
              <span>{t('guidePortal.ui.openStorefront')}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            <a
              href={buildStorefrontDeepLink('/seller', language)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold"
            >
              <span>{t('guidePortal.ui.openSellerPortal')}</span>
            </a>
          </div>
        </div>
      </AccessibleModalShell>

      {/* INSTANT SEARCH MODAL (Ctrl+K / '/') */}
      <GuideSearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        onOpenModal={() => setIsSearchOpen(true)}
        onNavigateRoute={(target) => navigateTo(target)}
      />
    </div>
  );
};

export default GuidePortalApp;
