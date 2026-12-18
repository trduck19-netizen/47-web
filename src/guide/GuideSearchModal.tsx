import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  CornerDownLeft,
  Search,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import { AccessibleModalShell } from '../components/ui/AccessibleModalShell';
import { useLanguage } from '../context/LanguageContext';
import { stripAccents } from '../utils/textUtils';
import {
  AI_BUYER_MCP_TOOLS,
  AI_ERROR_CODES,
  AI_SELLER_MCP_TOOLS,
  GUIDE_ARTICLES,
  type GuideArticleMeta,
} from './guideCatalog';
import type { GuideRouteTarget } from './guideRouting';

export interface GuideSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenModal: () => void;
  onNavigateRoute: (target: GuideRouteTarget) => void;
}

type SearchResultItem =
  | {
      id: string;
      kind: 'ai-hub';
      title: string;
      subtitle: string;
      badge: string;
      target: GuideRouteTarget;
    }
  | {
      id: string;
      kind: 'article';
      article: GuideArticleMeta;
      title: string;
      subtitle: string;
      badge: string;
      target: GuideRouteTarget;
    }
  | {
      id: string;
      kind: 'mcp-tool';
      role: 'buyer' | 'seller';
      toolName: string;
      scope: string;
      hitl?: boolean;
      subtitle: string;
      target: GuideRouteTarget;
    }
  | {
      id: string;
      kind: 'error-code';
      status: number;
      code: string;
      subtitle: string;
      target: GuideRouteTarget;
    };

function normalizeUnicodeQuery(value: string): { lower: string; ascii: string } {
  const lower = String(value || '').trim().toLowerCase();
  return { lower, ascii: stripAccents(lower) };
}

function matchesSearchTokens(haystacks: string[], rawQuery: string): boolean {
  const { lower: qLower } = normalizeUnicodeQuery(rawQuery);
  if (!qLower) return true;

  const tokens = qLower.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const combinedLower = haystacks.join(' ').toLowerCase();
  const combinedAscii = stripAccents(combinedLower);

  return tokens.every((tok) => {
    if (combinedLower.includes(tok)) return true;
    const tokAscii = stripAccents(tok);
    return tokAscii.length > 0 && combinedAscii.includes(tokAscii);
  });
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export const GuideSearchModal: React.FC<GuideSearchModalProps> = ({
  isOpen,
  onClose,
  onOpenModal,
  onNavigateRoute,
}) => {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  // Global Ctrl+K / Cmd+K and '/' quick-open shortcut
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) onClose();
        else onOpenModal();
        return;
      }
      if (
        e.key === '/' &&
        !isOpen &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isEditableElement(e.target)
      ) {
        e.preventDefault();
        onOpenModal();
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [isOpen, onClose, onOpenModal]);

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const results = useMemo<SearchResultItem[]>(() => {
    const trimmed = query.trim();

    if (!trimmed) {
      const quickArticles = GUIDE_ARTICLES.filter(
        (a) => a.badge === 'POPULAR' || a.badge === 'AI'
      ).slice(0, 6);
      const featured: SearchResultItem[] = [
        {
          id: 'quick-ai-hub',
          kind: 'ai-hub',
          title: t('guidePortal.ui.openAiHub'),
          subtitle: t('guidePortal.ui.quickAiDesc'),
          badge: '/ai',
          target: { kind: 'ai' },
        },
        ...quickArticles.map((article) => ({
          id: `article-${article.slug}`,
          kind: 'article' as const,
          article,
          title: t(`guidePortal.articles.${article.keyId}.title`),
          subtitle: t(`guidePortal.articles.${article.keyId}.summary`),
          badge: t(`guidePortal.tracks.${article.trackId}.shortTitle`),
          target: { kind: 'article' as const, slug: article.slug },
        })),
      ];
      return featured;
    }

    const items: SearchResultItem[] = [];

    // 1. Check AI Hub direct match
    const aiHubTitle = t('guidePortal.aiHub.title');
    const aiHubSub = t('guidePortal.aiHub.subtitle');
    if (
      matchesSearchTokens(
        [aiHubTitle, aiHubSub, 'ai', '/ai', 'ai.md', 'playbook', 'mcp', 'llms.txt', 'ucp', 'sandbox', 'openapi'],
        trimmed
      )
    ) {
      items.push({
        id: 'match-ai-hub',
        kind: 'ai-hub',
        title: aiHubTitle,
        subtitle: aiHubSub,
        badge: '/ai',
        target: { kind: 'ai' },
      });
    }

    // 2. Search all 22 localized Guide Articles
    for (const article of GUIDE_ARTICLES) {
      const title = t(`guidePortal.articles.${article.keyId}.title`);
      const summary = t(`guidePortal.articles.${article.keyId}.summary`);
      const keywords = t(`guidePortal.articles.${article.keyId}.keywords`);
      const trackTitle = t(`guidePortal.tracks.${article.trackId}.title`);
      const orderStr = String(article.order).padStart(2, '0');
      if (
        matchesSearchTokens(
          [title, summary, keywords, article.slug, trackTitle, orderStr, article.deepLinkPath],
          trimmed
        )
      ) {
        items.push({
          id: `article-${article.slug}`,
          kind: 'article',
          article,
          title,
          subtitle: summary,
          badge: t(`guidePortal.tracks.${article.trackId}.shortTitle`),
          target: { kind: 'article', slug: article.slug },
        });
      }
    }

    // 3. Search all 16 Buyer MCP Tools
    for (const tool of AI_BUYER_MCP_TOOLS) {
      const desc = t(tool.summaryKey);
      if (
        matchesSearchTokens(
          [tool.name, tool.scope, desc, 'buyer', 'mcp', tool.hitl ? 'hitl' : ''],
          trimmed
        )
      ) {
        items.push({
          id: `buyer-tool-${tool.name}`,
          kind: 'mcp-tool',
          role: 'buyer',
          toolName: tool.name,
          scope: tool.scope,
          hitl: tool.hitl,
          subtitle: desc,
          target: { kind: 'ai' },
        });
      }
    }

    // 4. Search all 18 Seller MCP Tools
    for (const tool of AI_SELLER_MCP_TOOLS) {
      const desc = t(tool.summaryKey);
      if (
        matchesSearchTokens(
          [tool.name, tool.scope, desc, 'seller', 'mcp', tool.hitl ? 'hitl' : ''],
          trimmed
        )
      ) {
        items.push({
          id: `seller-tool-${tool.name}`,
          kind: 'mcp-tool',
          role: 'seller',
          toolName: tool.name,
          scope: tool.scope,
          hitl: tool.hitl,
          subtitle: desc,
          target: { kind: 'ai' },
        });
      }
    }

    // 5. Search all 6 deterministic API/MCP Error Codes
    for (const err of AI_ERROR_CODES) {
      const summary = t(err.summaryKey);
      const action = t(err.actionKey);
      if (
        matchesSearchTokens(
          [String(err.status), err.code, summary, action, 'error', 'http'],
          trimmed
        )
      ) {
        items.push({
          id: `err-${err.status}-${err.code}`,
          kind: 'error-code',
          status: err.status,
          code: err.code,
          subtitle: `${summary} — ${action}`,
          target: { kind: 'ai' },
        });
      }
    }

    return items.slice(0, 24);
  }, [query, t]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-search-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  const handleSelectItem = (item: SearchResultItem) => {
    onNavigateRoute(item.target);
    onClose();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveIndex(results.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = results[activeIndex] || results[0];
      if (picked) handleSelectItem(picked);
    }
  };

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy={titleId}
      initialFocusSelectors={['[data-testid="guide-search-input"]']}
      containerClassName="items-start justify-center p-3 sm:p-6 pt-12 sm:pt-20"
      panelClassName="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[80dvh]"
    >
      <div data-testid="guide-search-modal" className="flex flex-col min-h-0 max-h-[80dvh]">
        <h2 id={titleId} className="sr-only">
          {t('guidePortal.ui.sidebarTitle')}
        </h2>

        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            data-testid="guide-search-input"
            placeholder={t('guidePortal.ui.searchPlaceholder')}
            aria-label={t('guidePortal.ui.searchPlaceholder')}
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label={t('guidePortal.ui.searchClear')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="px-2 py-1 rounded-md text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer shrink-0"
          >
            ESC
          </button>
        </div>

        {/* Results Status Bar */}
        <div
          aria-live="polite"
          className="px-4 py-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="truncate">
            {query.trim()
              ? t('guidePortal.ui.searchResultsCount', { count: results.length })
              : t('guidePortal.ui.quickActionsTitle')}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] text-slate-400 shrink-0">
            <span>↑↓</span>
            <CornerDownLeft className="w-3 h-3" aria-hidden="true" />
          </span>
        </div>

        {/* Scrollable Results List */}
        <div
          ref={listRef}
          role="listbox"
          aria-label={t('guidePortal.ui.sidebarTitle')}
          className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1 bg-white dark:bg-slate-900"
        >
          {results.length === 0 ? (
            <div className="py-10 px-4 text-center space-y-2">
              <Search className="w-7 h-7 text-slate-300 dark:text-slate-700 mx-auto" aria-hidden="true" />
              <p className="m-0 text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-md mx-auto break-words">
                {t('guidePortal.ui.searchNoResults')}
              </p>
            </div>
          ) : (
            results.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-search-idx={idx}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelectItem(item)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition flex items-start gap-3 cursor-pointer ${
                    isSelected
                      ? 'bg-sky-50 dark:bg-sky-500/15 border-sky-200 dark:border-sky-500/40'
                      : 'bg-transparent border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {item.kind === 'ai-hub' ? (
                      <div className="w-8 h-8 rounded-lg bg-violet-100 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 flex items-center justify-center">
                        <Sparkles className="w-4 h-4" aria-hidden="true" />
                      </div>
                    ) : item.kind === 'article' ? (
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center font-mono text-[11px] font-extrabold">
                        {String(item.article.order).padStart(2, '0')}
                      </div>
                    ) : item.kind === 'mcp-tool' ? (
                      <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
                        {item.role === 'buyer' ? (
                          <Bot className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Terminal className="w-4 h-4" aria-hidden="true" />
                        )}
                      </div>
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center">
                        <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {item.kind === 'mcp-tool' ? (
                        <>
                          <code className="text-xs font-mono font-bold text-slate-900 dark:text-white break-all">
                            {item.toolName}
                          </code>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300">
                            {item.role === 'buyer'
                              ? t('guidePortal.aiHub.tabBuyerMcp')
                              : t('guidePortal.aiHub.tabSellerMcp')}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {item.scope}
                          </span>
                          {item.hitl && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                              {t('guidePortal.aiHub.hitlBadge')}
                            </span>
                          )}
                        </>
                      ) : item.kind === 'error-code' ? (
                        <>
                          <code className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
                            HTTP {item.status} · {item.code}
                          </code>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {t('guidePortal.aiHub.tabErrors')}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white break-words">
                            {item.title}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {item.badge}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="m-0 text-[11.5px] text-slate-600 dark:text-slate-400 line-clamp-2 break-words leading-relaxed">
                      {item.subtitle}
                    </p>
                  </div>

                  <ArrowRight
                    className={`w-4 h-4 shrink-0 mt-1 transition ${
                      isSelected ? 'text-sky-600 dark:text-sky-400 translate-x-0.5' : 'text-slate-300 dark:text-slate-600'
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span className="inline-flex items-center gap-1.5 truncate">
            <BookOpen className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />
            <span className="truncate">{t('guidePortal.ui.portalTagline')}</span>
          </span>
          <span className="font-mono text-[10px] shrink-0">Ctrl K</span>
        </div>
      </div>
    </AccessibleModalShell>
  );
};

export default GuideSearchModal;
