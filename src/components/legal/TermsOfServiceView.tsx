import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileText,
  HelpCircle,
  Info,
  Link2,
  ListTree,
  Mail,
  PhoneCall,
  Printer,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import type { UserProfile } from '../../types/game';
import {
  buildTermsDocument,
  buildTermsOfflineHtml,
  type TermsArticle,
  type TermsBrandVars,
  type TermsCmsOverride,
  type TermsLang,
} from '../../data/termsOfServiceData';

const TERMS_ACCEPTANCE_STORAGE_KEY = 'wcg_terms_acceptance_v2';

interface StoredAcceptance {
  version: string;
  acceptedAt: string;
  lang: TermsLang;
  serverRecorded?: boolean;
}

export interface TermsOfServiceViewProps {
  currentUser?: UserProfile | null;
  onBackHome: () => void;
  onNavigatePrivacy: () => void;
  onOpenSupport: () => void;
  onOpenGuarantee?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function normalizeSearch(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

function readStoredAcceptance(): StoredAcceptance | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(TERMS_ACCEPTANCE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.version === 'string' && typeof parsed.acceptedAt === 'string') {
      return parsed as StoredAcceptance;
    }
  } catch {}
  return null;
}

function readAuthToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      localStorage.getItem('wcg_auth_token') ||
      ''
    );
  } catch {
    return '';
  }
}

const TermsOfServiceView: React.FC<TermsOfServiceViewProps> = ({
  currentUser,
  onBackHome,
  onNavigatePrivacy,
  onOpenSupport,
  onOpenGuarantee,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
  const { brand } = useBrand();
  const lang: TermsLang = language === 'en' ? 'en' : 'vi';

  const [cmsOverride, setCmsOverride] = useState<TermsCmsOverride | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedAnchor, setCopiedAnchor] = useState<string | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);

  // Terms acceptance widget state
  const [storedAcceptance, setStoredAcceptance] = useState<StoredAcceptance | null>(() =>
    readStoredAcceptance()
  );
  const [acceptChecked, setAcceptChecked] = useState<boolean>(false);
  const [isSubmittingAcceptance, setIsSubmittingAcceptance] = useState<boolean>(false);

  const brandVars = useMemo<TermsBrandVars>(() => {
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

  const doc = useMemo(
    () => buildTermsDocument(lang, brandVars, cmsOverride),
    [lang, brandVars, cmsOverride]
  );

  // Detect browser support for hidden="until-found" (onbeforematch).
  // Per Modern Web Guidance (`search-hidden-content`): if unsupported (e.g., Safari),
  // default all panels open so native Find-in-Page never misses hidden legal clauses.
  const supportsUntilFound = useMemo(() => {
    if (typeof HTMLElement === 'undefined') return true;
    return 'onbeforematch' in HTMLElement.prototype;
  }, []);

  const [openArticleIds, setOpenArticleIds] = useState<Set<string>>(() => {
    if (!supportsUntilFound) {
      return new Set(doc.articles.map((a) => a.id));
    }
    return new Set([doc.articles[0]?.id || 'legal-section-1', 'san-pham-cam-ban']);
  });

  // Fetch live public CMS legal overrides (cached at Edge, zero auth needed)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch('/api/legal/terms-config', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active || !payload?.success || !payload.data) return;
        setCmsOverride(payload.data as TermsCmsOverride);
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  // Filtered articles for live keyword search
  const normalizedQuery = useMemo(() => normalizeSearch(searchQuery), [searchQuery]);
  const filteredArticles = useMemo<TermsArticle[]>(() => {
    if (!normalizedQuery) return doc.articles;
    return doc.articles.filter((art) => {
      const hay = normalizeSearch(
        `${art.code} ${art.title} ${art.summary} ${art.clauses.map((c) => `${c.number} ${c.text}`).join(' ')}`
      );
      return hay.includes(normalizedQuery);
    });
  }, [doc.articles, normalizedQuery]);

  // Auto-open matching articles when user types a search query
  useEffect(() => {
    if (!normalizedQuery) return;
    setOpenArticleIds((prev) => {
      const next = new Set(prev);
      filteredArticles.forEach((a) => next.add(a.id));
      return next;
    });
  }, [normalizedQuery, filteredArticles]);

  // DOM refs for panels (to set genuine `hidden="until-found"` bypassing React 18 boolean coercion)
  const panelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const accordionContainerRef = useRef<HTMLDivElement | null>(null);
  const tocNavRef = useRef<HTMLElement | null>(null);

  const registerPanelRef = useCallback((id: string, node: HTMLDivElement | null) => {
    if (node) {
      panelRefs.current.set(id, node);
    } else {
      panelRefs.current.delete(id);
    }
  }, []);

  // Keep DOM `hidden="until-found"` in sync with React state
  useLayoutEffect(() => {
    for (const art of filteredArticles) {
      const el = panelRefs.current.get(art.id);
      if (!el) continue;
      const shouldShow = isPrinting || openArticleIds.has(art.id);
      if (shouldShow) {
        el.removeAttribute('hidden');
      } else if (supportsUntilFound) {
        el.setAttribute('hidden', 'until-found');
      } else {
        el.setAttribute('hidden', '');
      }
    }
  }, [filteredArticles, openArticleIds, isPrinting, supportsUntilFound]);

  // MANDATORY (`search-hidden-content`): sync React open state & aria-expanded on native `beforematch` (Ctrl+F)
  useEffect(() => {
    const container = accordionContainerRef.current;
    if (!container) return;
    const handleBeforeMatch = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const panel = target?.closest?.('[data-terms-panel]') as HTMLElement | null;
      const artId = panel?.getAttribute('data-terms-panel');
      if (!artId) return;
      setOpenArticleIds((prev) => {
        if (prev.has(artId)) return prev;
        const next = new Set(prev);
        next.add(artId);
        return next;
      });
    };
    container.addEventListener('beforematch', handleBeforeMatch);
    return () => container.removeEventListener('beforematch', handleBeforeMatch);
  }, []);

  // Deep-link hash auto-open & scroll (supports `#legal-section-N`, `#san-pham-cam-ban`, `#...-clause-M`)
  const openAndScrollToHash = useCallback(
    (rawHash: string) => {
      const cleanId = String(rawHash || '').replace(/^#/, '').trim();
      if (!cleanId) return;
      const owningArticle = doc.articles.find(
        (a) => a.id === cleanId || a.clauses.some((c) => c.id === cleanId)
      );
      if (!owningArticle) return;

      setOpenArticleIds((prev) => {
        if (prev.has(owningArticle.id)) return prev;
        const next = new Set(prev);
        next.add(owningArticle.id);
        return next;
      });

      window.setTimeout(() => {
        const el = document.getElementById(cleanId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          if (el.hasAttribute('tabindex')) {
            el.focus({ preventScroll: true });
          }
        }
      }, 60);
    },
    [doc.articles]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash) {
      openAndScrollToHash(window.location.hash);
    }
    const onHashChange = () => openAndScrollToHash(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [openAndScrollToHash]);

  // Print lifecycle: ensure all 22 articles are expanded in DOM during print
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  // Scrollspy TOC (`scrollspy` guide):
  // - When `scroll-target-group: auto` is supported, mirror `:target-current` to `aria-current="true"` on `scrollend`.
  // - Otherwise fall back to `IntersectionObserver` toggling `.target-current` and `aria-current="true"`.
  useEffect(() => {
    if (typeof window === 'undefined' || !tocNavRef.current) return;
    const nav = tocNavRef.current;
    const supportsScrollTargetGroup =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('scroll-target-group: auto');

    if (supportsScrollTargetGroup) {
      const syncAriaCurrent = () => {
        const currentLink = nav.querySelector('a:target-current');
        nav.querySelectorAll('a').forEach((link) => {
          link.setAttribute('aria-current', link === currentLink ? 'true' : 'false');
        });
      };
      syncAriaCurrent();
      document.addEventListener('scrollend', syncAriaCurrent);
      return () => document.removeEventListener('scrollend', syncAriaCurrent);
    }

    const navLinks = Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'));
    const sections = doc.articles
      .map((a) => document.getElementById(a.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (!visible) return;
        const activeId = visible.target.getAttribute('id');
        if (!activeId) return;
        navLinks.forEach((link) => {
          const isActive = link.getAttribute('href') === `#${activeId}`;
          link.classList.toggle('target-current', isActive);
          link.setAttribute('aria-current', isActive ? 'true' : 'false');
        });
      },
      { rootMargin: '-25% 0px -60% 0px', threshold: 0 }
    );

    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [doc.articles, filteredArticles.length]);

  const toggleArticle = (id: string) => {
    setOpenArticleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const allVisibleExpanded =
    filteredArticles.length > 0 && filteredArticles.every((a) => openArticleIds.has(a.id));

  const handleToggleAll = () => {
    if (allVisibleExpanded) {
      setOpenArticleIds(new Set());
    } else {
      setOpenArticleIds(new Set(filteredArticles.map((a) => a.id)));
    }
  };

  const handleTocClick = (e: React.MouseEvent<HTMLAnchorElement>, articleId: string) => {
    e.preventDefault();
    if (searchQuery) {
      setSearchQuery('');
    }
    setOpenArticleIds((prev) => {
      const next = new Set(prev);
      next.add(articleId);
      return next;
    });
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `${window.location.pathname}#${articleId}`);
      window.setTimeout(() => {
        const el = document.getElementById(articleId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          el.focus({ preventScroll: true });
        }
      }, 40);
    }
  };

  const handleCopyAnchor = async (anchorId: string) => {
    if (typeof window === 'undefined') return;
    const shareUrl = `${window.location.origin}${window.location.pathname}#${anchorId}`;
    try {
      window.history.replaceState(null, '', `${window.location.pathname}#${anchorId}`);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setCopiedAnchor(anchorId);
      onShowToast?.(t('termsPage.copiedLinkToast'), 'success');
      window.setTimeout(() => {
        setCopiedAnchor((curr) => (curr === anchorId ? null : curr));
      }, 1800);
    } catch {
      onShowToast?.(t('termsPage.copyFailedToast'), 'error');
    }
  };

  const handlePrintPdf = () => {
    setIsPrinting(true);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleDownloadOfflineHtml = () => {
    try {
      const htmlStr = buildTermsOfflineHtml(lang, doc, brandVars);
      const blob = new Blob([htmlStr], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `terms-of-service-${doc.version}-${lang}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      onShowToast?.(t('termsPage.downloadedHtmlToast'), 'success');
    } catch {
      onShowToast?.(t('termsPage.downloadFailedToast'), 'error');
    }
  };

  const isCurrentVersionAccepted = Boolean(
    storedAcceptance && storedAcceptance.version === doc.version
  );

  const handleConfirmAcceptance = async () => {
    if (!acceptChecked || isSubmittingAcceptance) return;
    setIsSubmittingAcceptance(true);
    const acceptedAt = new Date().toISOString();
    let serverRecorded = false;

    const token = readAuthToken();
    if (currentUser && token) {
      try {
        const res = await fetch('/api/legal/terms-acceptance', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            version: doc.version,
            effectiveDate: doc.effectiveDate,
            lang,
          }),
        });
        if (res.ok) {
          serverRecorded = true;
        }
      } catch {}
    }

    const record: StoredAcceptance = {
      version: doc.version,
      acceptedAt,
      lang,
      serverRecorded,
    };
    try {
      localStorage.setItem(TERMS_ACCEPTANCE_STORAGE_KEY, JSON.stringify(record));
    } catch {}
    setStoredAcceptance(record);
    setIsSubmittingAcceptance(false);
    onShowToast?.(
      t('termsPage.acceptedSuccessToast', { version: doc.version }),
      'success'
    );
  };

  const formattedAcceptedTime = useMemo(() => {
    if (!storedAcceptance?.acceptedAt) return '';
    try {
      return new Date(storedAcceptance.acceptedAt).toLocaleString(
        lang === 'en' ? 'en-US' : 'vi-VN'
      );
    } catch {
      return storedAcceptance.acceptedAt;
    }
  }, [storedAcceptance, lang]);

  return (
    <div className="terms-page-root w-full max-w-full min-w-0 space-y-5">
      {/* Top Hero Card */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-xl bg-[#ee4d2d]/10 border border-[#ee4d2d]/20 flex items-center justify-center shrink-0 text-[#ee4d2d]">
              <FileText className="w-6 h-6" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words">
                  {doc.pageTitle}
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/20">
                  {doc.version}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                {doc.intro}
              </p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Calendar className="w-3.5 h-3.5 text-[#ee4d2d]" />
                  <span>
                    {t('termsPage.lastUpdatedLabel')}:{' '}
                    <strong className="text-slate-700 dark:text-slate-200">
                      {doc.lastUpdatedLabel}
                    </strong>
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span>{t('termsPage.effectiveDateLabel')}:</span>
                  <strong className="text-slate-700 dark:text-slate-200">
                    {doc.effectiveDate}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1">
                  <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                  <span>{t('termsPage.articlesCountBadge', { count: doc.articles.length })}</span>
                </span>
              </div>
            </div>
          </div>

          {/* Quick Print / Download Actions on Desktop */}
          <div className="terms-no-print flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#ee4d2d] hover:bg-[#d73211] text-white shadow-xs transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('termsPage.printPdfBtn')}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadOfflineHtml}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('termsPage.downloadHtmlBtn')}</span>
            </button>
          </div>
        </div>

        {/* Quick Summary Callout Box */}
        <div className="rounded-xl bg-[#ee4d2d]/[0.05] dark:bg-[#ee4d2d]/10 border border-[#ee4d2d]/25 p-4 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#ee4d2d] shrink-0 mt-0.5" />
          <div className="min-w-0 space-y-1">
            <div className="text-xs font-extrabold uppercase tracking-wider text-[#ee4d2d]">
              {doc.quickSummaryTitle}
            </div>
            <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed break-words">
              {doc.quickSummaryText}
            </p>
          </div>
        </div>

        {/* Optional Admin CMS Update Notice */}
        {doc.customNotice && (
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300/70 dark:border-amber-800 p-3.5 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                {t('termsPage.adminNoticeTitle')}
              </div>
              <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed whitespace-pre-line break-words">
                {doc.customNotice}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Mobile / Below-xl Collapsible Table of Contents */}
      <details className="terms-no-print xl:hidden rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <summary className="px-4 py-3 text-xs font-bold text-slate-900 dark:text-white cursor-pointer flex items-center justify-between gap-2 select-none list-none">
          <span className="inline-flex items-center gap-2">
            <ListTree className="w-4 h-4 text-[#ee4d2d]" />
            <span>
              {t('termsPage.tocTitle')} ({doc.articles.length})
            </span>
          </span>
          <ChevronDown className="w-4 h-4 text-slate-400" />
        </summary>
        <div className="px-4 pb-4 pt-1 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {doc.articles.map((art) => (
            <a
              key={art.id}
              href={`#${art.id}`}
              onClick={(e) => handleTocClick(e, art.id)}
              className="flex items-start gap-2 px-2.5 py-1.5 rounded-lg text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-[#ee4d2d] transition"
            >
              <span className="font-mono font-bold text-[#ee4d2d] shrink-0">{art.code}</span>
              <span className="break-words leading-snug">{art.title}</span>
            </a>
          ))}
        </div>
      </details>

      {/* Main 3-Column Layout (>= 1280px: 260px TOC | 1fr Articles | 300px Notes & FAQ) */}
      <div className="grid grid-cols-1 xl:grid-cols-[260px_minmax(0,1fr)_300px] gap-5 items-start">
        {/* LEFT STICKY SIDEBAR (Desktop >= xl) */}
        <aside className="terms-no-print hidden xl:block sticky top-[185px] space-y-3 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="w-full py-2.5 px-3.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2 shadow-2xs transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#ee4d2d]" />
            <span>{t('termsPage.backHomeBtn')}</span>
          </button>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                <ListTree className="w-3.5 h-3.5 text-[#ee4d2d]" />
                <span>{t('termsPage.tocTitle')}</span>
              </span>
              <span className="text-[10px] font-bold text-slate-400">
                {doc.articles.length}
              </span>
            </div>

            <nav
              ref={tocNavRef}
              aria-label={t('termsPage.tocAriaLabel')}
              className="terms-toc-nav max-h-[calc(100vh-370px)] overflow-y-auto pr-1 space-y-0.5"
            >
              {doc.articles.map((art) => (
                <a
                  key={art.id}
                  href={`#${art.id}`}
                  onClick={(e) => handleTocClick(e, art.id)}
                  className="terms-toc-link flex items-start gap-2 px-2 py-1.5 rounded-lg text-[11px] leading-snug text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-[#ee4d2d] transition border-l-2 border-transparent"
                >
                  <span className="font-mono font-bold text-[#ee4d2d]/90 shrink-0">
                    {art.code}
                  </span>
                  <span className="break-words">{art.title}</span>
                </a>
              ))}
            </nav>
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              {t('termsPage.relatedLegalTitle')}
            </div>
            <button
              type="button"
              onClick={onNavigatePrivacy}
              className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 hover:border-emerald-400 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="truncate">{t('termsPage.privacyPolicyLink')}</span>
              </span>
              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
            </button>
            {onOpenGuarantee && (
              <button
                type="button"
                onClick={onOpenGuarantee}
                className="w-full py-2 px-3 rounded-lg bg-white dark:bg-slate-800 hover:border-[#ee4d2d]/50 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 transition cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" />
                  <span className="truncate">{t('termsPage.escrowGuideLink')}</span>
                </span>
                <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
              </button>
            )}
          </div>
        </aside>

        {/* CENTER MAIN COLUMN: Search/Controls + 22 Articles + Addendum + Acceptance */}
        <main className="min-w-0 space-y-4">
          {/* Toolbar: Instant Filter + Expand/Collapse All */}
          <div className="terms-no-print rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('termsPage.searchPlaceholder')}
                aria-label={t('termsPage.searchPlaceholder')}
                className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('termsPage.clearSearch')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
              {normalizedQuery && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {t('termsPage.searchMatchCount', {
                    matched: filteredArticles.length,
                    total: doc.articles.length,
                  })}
                </span>
              )}
              <button
                type="button"
                aria-expanded={allVisibleExpanded}
                onClick={handleToggleAll}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition cursor-pointer whitespace-nowrap"
              >
                {allVisibleExpanded
                  ? t('termsPage.collapseAllBtn')
                  : t('termsPage.expandAllBtn')}
              </button>
            </div>
          </div>

          {/* 22 Custom Heading Accordion Articles (`hidden="until-found"` + `beforematch`) */}
          <div ref={accordionContainerRef} className="space-y-3">
            {filteredArticles.length === 0 ? (
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-2">
                <Search className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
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
              filteredArticles.map((art) => {
                const isOpen = isPrinting || openArticleIds.has(art.id);
                return (
                  <section
                    key={art.id}
                    id={art.id}
                    tabIndex={-1}
                    className="terms-article-card scroll-mt-[190px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden transition-colors hover:border-slate-300 dark:hover:border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#ee4d2d]/40"
                  >
                    <h2 className="m-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => toggleArticle(art.id)}
                        className="w-full px-4 sm:px-5 py-4 text-left flex items-start gap-3 cursor-pointer hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                      >
                        <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-[#ee4d2d]/10 text-[#ee4d2d] font-mono font-extrabold text-xs shrink-0 mt-0.5 border border-[#ee4d2d]/20">
                          {art.code}
                        </span>
                        <span className="flex-1 min-w-0 space-y-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-sm sm:text-[15px] font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                              {art.title}
                            </span>
                            {art.highlightTag && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                                {art.highlightTag}
                              </span>
                            )}
                          </span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-words">
                            {art.summary}
                          </span>
                        </span>
                        <ChevronDown
                          className={`terms-no-print w-4 h-4 text-slate-400 shrink-0 mt-1.5 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-[#ee4d2d]' : ''
                          }`}
                        />
                      </button>
                    </h2>

                    {/* Panel element holds `hidden="until-found"` with NO direct border/padding/background */}
                    <div
                      ref={(node) => registerPanelRef(art.id, node)}
                      id={`${art.id}-panel`}
                      data-terms-panel={art.id}
                    >
                      <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                            {t('termsPage.detailedClausesHeading')}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyAnchor(art.id)}
                            className="terms-no-print inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#ee4d2d] transition cursor-pointer"
                            title={t('termsPage.copyArticleLinkTooltip')}
                          >
                            {copiedAnchor === art.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {t('termsPage.copiedShort')}
                                </span>
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3 h-3" />
                                <span>{t('termsPage.copyLinkShort')}</span>
                              </>
                            )}
                          </button>
                        </div>

                        <ol className="space-y-2.5 list-none p-0 m-0">
                          {art.clauses.map((clause) => (
                            <li
                              key={clause.id}
                              id={clause.id}
                              className="scroll-mt-[190px] group flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed"
                            >
                              <button
                                type="button"
                                onClick={() => handleCopyAnchor(clause.id)}
                                title={t('termsPage.copyClauseLinkTooltip', {
                                  clause: clause.number,
                                })}
                                className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-md font-mono text-[11px] font-bold bg-white dark:bg-slate-800 text-[#ee4d2d] border border-slate-200 dark:border-slate-700 hover:border-[#ee4d2d] inline-flex items-center gap-1 transition cursor-pointer"
                              >
                                <span>{clause.number}</span>
                                <Copy className="terms-no-print w-2.5 h-2.5 opacity-0 group-hover:opacity-100 transition-opacity" />
                              </button>
                              <p className="m-0 flex-1 min-w-0 break-words">{clause.text}</p>
                            </li>
                          ))}
                        </ol>
                      </div>
                    </div>
                  </section>
                );
              })
            )}
          </div>

          {/* Optional CMS Custom Addendum */}
          {doc.customAddendum && (
            <section className="rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-900 p-5 space-y-2">
              <h2 className="text-sm font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t('termsPage.addendumTitle')}</span>
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line break-words">
                {doc.customAddendum}
              </p>
            </section>
          )}

          {/* Operator / Legal Entity Metadata Footer Strip */}
          <section className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-1.5">
            <div className="font-extrabold text-slate-800 dark:text-slate-100">
              {t('termsPage.operatorSectionTitle')}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] sm:text-xs">
              <span>
                {t('termsPage.operatorNameLabel')}:{' '}
                <strong className="text-slate-900 dark:text-white">{doc.legalEntityName}</strong>
              </span>
              {doc.legalEntityAddress && (
                <span>
                  {t('termsPage.operatorAddressLabel')}:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {doc.legalEntityAddress}
                  </strong>
                </span>
              )}
              <span>
                {t('termsPage.hotlineLabel')}:{' '}
                <strong className="text-slate-900 dark:text-white">{brandVars.hotline}</strong>
              </span>
              {doc.legalEmail && (
                <span>
                  {t('termsPage.emailLabel')}:{' '}
                  <strong className="text-slate-900 dark:text-white">{doc.legalEmail}</strong>
                </span>
              )}
            </div>
          </section>

          {/* Terms Acceptance Box */}
          <section className="terms-no-print rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#ee4d2d]/30 shadow-xs p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#ee4d2d]" />
                <span>{t('termsPage.acceptanceTitle')}</span>
              </h2>
              {isCurrentVersionAccepted && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  <Check className="w-3 h-3" />
                  <span>{t('termsPage.acceptedBadge')}</span>
                </span>
              )}
            </div>

            {isCurrentVersionAccepted && storedAcceptance ? (
              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <p className="m-0 font-semibold">
                  {t('termsPage.acceptedRecordLine', {
                    version: storedAcceptance.version,
                    time: formattedAcceptedTime,
                  })}
                </p>
                {storedAcceptance.serverRecorded && (
                  <p className="m-0 text-[11px] text-emerald-700 dark:text-emerald-300">
                    {t('termsPage.acceptedServerLoggedNote')}
                  </p>
                )}
              </div>
            ) : (
              <>
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={acceptChecked}
                    onChange={(e) => setAcceptChecked(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded border-slate-300 text-[#ee4d2d] focus:ring-[#ee4d2d]"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    {t('termsPage.acceptanceCheckboxLabel', {
                      brand: brandVars.brandName,
                      version: doc.version,
                    })}
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!acceptChecked || isSubmittingAcceptance}
                    onClick={handleConfirmAcceptance}
                    className="px-4 py-2.5 rounded-xl text-xs font-extrabold bg-[#ee4d2d] hover:bg-[#d73211] disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 text-white shadow-xs transition cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isSubmittingAcceptance
                      ? t('termsPage.acceptanceSubmitting')
                      : t('termsPage.acceptanceSubmitBtn')}
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {currentUser
                      ? t('termsPage.acceptanceLoggedInHint')
                      : t('termsPage.acceptanceGuestHint')}
                  </span>
                </div>
              </>
            )}
          </section>
        </main>

        {/* RIGHT COMPLEMENTARY SIDEBAR: Important Notes + Native <details> FAQ + Support Card */}
        <aside className="terms-no-print space-y-4 min-w-0">
          {/* Important Notes */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <ShieldAlert className="w-4 h-4 text-[#ee4d2d] shrink-0" />
              <span className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                {t('termsPage.importantNotesTitle')}
              </span>
            </div>
            <ul className="space-y-2.5 list-none p-0 m-0">
              {doc.importantNotes.map((note, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300 leading-relaxed"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0 mt-0.5" />
                  <span className="break-words">{note}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Sidebar FAQ using native `<details>` (no headings inside `<summary>` per accessibility guide) */}
          <section
            aria-labelledby="terms-faq-heading"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs p-4 space-y-3"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <HelpCircle className="w-4 h-4 text-[#ee4d2d] shrink-0" />
              <h2
                id="terms-faq-heading"
                className="m-0 text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white"
              >
                {t('termsPage.faqTitle')}
              </h2>
            </div>

            <div className="space-y-2">
              {doc.faqs.map((faq) => (
                <details
                  key={faq.id}
                  className="terms-faq-item rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden"
                >
                  <summary className="px-3 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer flex items-start gap-2 select-none">
                    <span className="flex-1 min-w-0 break-words leading-snug">
                      {faq.question}
                    </span>
                  </summary>
                  <div className="px-3 pb-3 pt-1 text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-200/60 dark:border-slate-700/60 break-words">
                    {faq.answer}
                  </div>
                </details>
              ))}
            </div>
          </section>

          {/* Support Contact Card */}
          <div className="rounded-2xl bg-gradient-to-br from-[#ee4d2d]/10 via-white to-orange-50/60 dark:from-[#ee4d2d]/15 dark:via-slate-900 dark:to-slate-900 border border-[#ee4d2d]/25 p-4 space-y-3">
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {t('termsPage.supportCardTitle')}
              </div>
              <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed m-0">
                {t('termsPage.supportCardDesc')}
              </p>
            </div>

            <div className="space-y-1.5 text-[11.5px] text-slate-700 dark:text-slate-200">
              <div className="flex items-center gap-2">
                <PhoneCall className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" />
                <span className="font-semibold">{brandVars.hotline}</span>
              </div>
              {doc.legalEmail && (
                <div className="flex items-center gap-2 min-w-0">
                  <Mail className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" />
                  <span className="truncate">{doc.legalEmail}</span>
                </div>
              )}
              {brandVars.telegramUrl && (
                <a
                  href={brandVars.telegramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-blue-600 dark:text-blue-400 hover:underline truncate"
                >
                  <Send className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Telegram</span>
                </a>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenSupport}
              className="w-full py-2.5 px-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
            >
              {t('termsPage.contactSupportBtn')}
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Bottom Action Stack */}
      <div className="terms-no-print xl:hidden flex flex-col sm:flex-row gap-2 pt-1">
        <button
          type="button"
          onClick={onNavigatePrivacy}
          className="flex-1 py-2.5 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>{t('termsPage.privacyPolicyLink')}</span>
        </button>
        <button
          type="button"
          onClick={onBackHome}
          className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#ee4d2d]" />
          <span>{t('termsPage.backHomeBtn')}</span>
        </button>
      </div>
    </div>
  );
};

export default TermsOfServiceView;
