import React, { useState, useRef, useEffect, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Globe, Check, ChevronDown } from 'lucide-react';
import { useLanguage, preloadLocale, detectExplicitLanguageFromUrl } from '../context/LanguageContext';
import { CountryFlagSvg, LANG_TO_FLAG_CODE } from './common/CountryFlagSvg';

const MULTILINGUAL_FONT_STYLE: React.CSSProperties = {
  fontFamily:
    "'Noto Sans Thai', 'Leelawadee UI', Tahoma, 'Noto Sans Lao', 'Lao UI', 'Phetsarath OT', var(--font-multilingual-stack)",
};

function formatLanguageDisplayLabel(meta: { nativeName: string; name: string }): string {
  if (!meta.name || meta.nativeName.trim().toLowerCase() === meta.name.trim().toLowerCase()) {
    return meta.nativeName;
  }
  return `${meta.nativeName} · ${meta.name}`;
}

interface LanguageSelectorProps {
  variant?: 'header' | 'footer' | 'compact' | 'pill' | 'admin';
  onDarkSurface?: boolean;
  className?: string;
}

const SUPPORTS_POPOVER =
  typeof window !== 'undefined' && typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;
const SUPPORTS_ANCHOR =
  typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area', 'block-end');
const SUPPORTS_FOCUSGROUP =
  typeof window !== 'undefined' && typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  variant = 'header',
  onDarkSurface = false,
  className = '',
}) => {
  const { language, setLanguage, isSwitchingLocale, availableLanguages, activeLanguages, currentLanguageMeta, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [fallbackCoords, setFallbackCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const triggerId = `lang-trigger-${safeId}`;
  const menuId = `lang-menu-${safeId}`;
  const anchorName = `--lang-anchor-${safeId}`;

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const enterOnOpenRef = useRef(false);

  const isAdmin = variant === 'admin';
  const baseLanguages = activeLanguages.length > 0 ? activeLanguages : availableLanguages.slice(0, 2);
  const displayLanguages = baseLanguages;
  const urlExplicitCode =
    typeof window !== 'undefined'
      ? detectExplicitLanguageFromUrl(window.location?.pathname || '/', window.location?.search || '')
      : null;
  const resolvedCurrentMeta =
    (!isSwitchingLocale && urlExplicitCode
      ? availableLanguages.find((l) => l.code === urlExplicitCode)
      : null) || currentLanguageMeta;
  const effectiveLangCode = resolvedCurrentMeta.code || language;

  const computeFixedCoords = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig || typeof window === 'undefined') return { top: 44, left: 8 };
    const rect = trig.getBoundingClientRect();
    const menuW = popoverRef.current?.offsetWidth || 192;
    const estimatedMenuH = Math.min(320, Math.round(window.innerHeight * 0.75), 48 + displayLanguages.length * 46);
    const menuH = popoverRef.current?.offsetHeight || estimatedMenuH;
    const pad = 8;
    let left = rect.right - menuW;
    if (left < pad) left = Math.min(rect.left, window.innerWidth - menuW - pad);
    left = Math.max(pad, Math.min(left, window.innerWidth - menuW - pad));
    let top = rect.bottom + 6;
    if (top + menuH > window.innerHeight - pad && rect.top - menuH - 6 >= pad) {
      top = rect.top - menuH - 6;
    }
    top = Math.max(pad, Math.min(top, window.innerHeight - menuH - pad));
    return { top: Math.round(top), left: Math.round(left) };
  }, [isAdmin, displayLanguages.length]);

  const applyManualPopoverCoords = useCallback(() => {
    const pop = popoverRef.current;
    if (!pop) return;
    const { top, left } = computeFixedCoords();
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
  }, [computeFixedCoords]);

  const closeMenu = useCallback((restoreFocus = false) => {
    if (SUPPORTS_POPOVER && popoverRef.current) {
      try {
        if (popoverRef.current.matches(':popover-open')) {
          (popoverRef.current as any).hidePopover();
        }
      } catch {
        // ignore if already hidden
      }
    }
    setIsOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const openMenu = useCallback(
    (fromKeyboard = false) => {
      enterOnOpenRef.current = fromKeyboard;
      if (SUPPORTS_POPOVER && popoverRef.current) {
        try {
          if (!popoverRef.current.matches(':popover-open')) {
            (popoverRef.current as any).showPopover();
          }
          if (!SUPPORTS_ANCHOR) {
            applyManualPopoverCoords();
          }
          return;
        } catch {
          // fall through to portal state
        }
      }
      setFallbackCoords(computeFixedCoords());
      setIsOpen(true);
    },
    [applyManualPopoverCoords, computeFixedCoords]
  );

  // Sync React state & fallback positioning with native Popover `toggle` events
  useEffect(() => {
    if (!SUPPORTS_POPOVER) return;
    const pop = popoverRef.current;
    if (!pop) return;

    const onToggle = (e: Event) => {
      const nextOpen = (e as any).newState === 'open' || pop.matches(':popover-open');
      setIsOpen(nextOpen);
      if (nextOpen) {
        if (!SUPPORTS_ANCHOR) {
          requestAnimationFrame(() => applyManualPopoverCoords());
        }
        if (enterOnOpenRef.current) {
          enterOnOpenRef.current = false;
          requestAnimationFrame(() => {
            const firstBtn = groupRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
            firstBtn?.focus({ preventScroll: true });
          });
        }
      } else {
        enterOnOpenRef.current = false;
      }
    };

    pop.addEventListener('toggle', onToggle);
    return () => pop.removeEventListener('toggle', onToggle);
  }, [applyManualPopoverCoords]);

  // Keep non-anchor-positioned popovers or portal fallbacks aligned during scroll/resize while open
  useEffect(() => {
    if (!isOpen) return;
    const onReposition = () => {
      if (SUPPORTS_POPOVER && !SUPPORTS_ANCHOR) {
        applyManualPopoverCoords();
      } else if (!SUPPORTS_POPOVER) {
        setFallbackCoords(computeFixedCoords());
      }
    };
    window.addEventListener('resize', onReposition, { passive: true });
    window.addEventListener('scroll', onReposition, { passive: true, capture: true });

    if (!SUPPORTS_POPOVER) {
      const onPointerOutside = (ev: MouseEvent | TouchEvent) => {
        const target = ev.target as Node;
        if (
          triggerRef.current &&
          !triggerRef.current.contains(target) &&
          popoverRef.current &&
          !popoverRef.current.contains(target)
        ) {
          setIsOpen(false);
        }
      };
      const onEsc = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') closeMenu(true);
      };
      document.addEventListener('mousedown', onPointerOutside);
      document.addEventListener('touchstart', onPointerOutside, { passive: true });
      document.addEventListener('keydown', onEsc);
      if (enterOnOpenRef.current) {
        enterOnOpenRef.current = false;
        requestAnimationFrame(() => {
          groupRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
        });
      }
      return () => {
        window.removeEventListener('resize', onReposition);
        window.removeEventListener('scroll', onReposition, true);
        document.removeEventListener('mousedown', onPointerOutside);
        document.removeEventListener('touchstart', onPointerOutside);
        document.removeEventListener('keydown', onEsc);
      };
    }

    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [isOpen, applyManualPopoverCoords, computeFixedCoords, closeMenu]);

  const handleSelect = (code: string) => {
    setLanguage(code);
    closeMenu(false);
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (isOpen) {
        groupRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
      } else {
        openMenu(true);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (!isOpen) {
        enterOnOpenRef.current = true;
      }
    } else if (e.key === 'Escape' && isOpen) {
      e.preventDefault();
      closeMenu(true);
    }
  };

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu(true);
      return;
    }
    if (e.key === 'Tab') {
      closeMenu(false);
      return;
    }
    if (!SUPPORTS_FOCUSGROUP && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      const items = Array.from(groupRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
      if (items.length === 0) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? items.length - 1
            : (Math.max(0, idx) + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      e.preventDefault();
      items[next]?.focus({ preventScroll: true });
    }
  };

  if (variant === 'footer' || variant === 'pill') {
    return (
      <div
        data-testid={`language-selector-${variant}`}
        aria-busy={isSwitchingLocale || undefined}
        className={`relative z-20 inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 max-w-full ${className}`}
      >
        {displayLanguages.map((lang) => {
          const isSelected = effectiveLangCode === lang.code;
          const displayLabel = formatLanguageDisplayLabel(lang);
          return (
            <button
              key={lang.code}
              type="button"
              aria-pressed={isSelected}
              data-lang-option={lang.code}
              data-lang-variant={variant}
              onMouseEnter={() => {
                void preloadLocale(lang.code);
              }}
              onFocus={() => {
                void preloadLocale(lang.code);
              }}
              onClick={() => handleSelect(lang.code)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isSelected
                  ? 'bg-[#ee4d2d] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-[#ee4d2d] hover:bg-white dark:hover:bg-slate-700'
              }`}
              title={displayLabel}
            >
              <CountryFlagSvg
                code={LANG_TO_FLAG_CODE[lang.code] || 'GLOBAL'}
                size="sm"
                decorative
              />
              <span translate="no" lang={lang.code} style={MULTILINGUAL_FONT_STYLE}>
                {displayLabel}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  const isCompactTopbar = variant === 'compact';
  const menuInner = (
    <div
      onKeyDown={handleMenuKeyDown}
      className={
        isAdmin
          ? 'w-52 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1 text-xs space-y-0.5 text-left'
          : 'w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 text-xs space-y-1 focus:outline-none text-left'
      }
    >
      <div
        className={
          isAdmin
            ? 'px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5'
            : 'px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5'
        }
      >
        <Globe className={isAdmin ? 'w-3 h-3 text-indigo-600 dark:text-amber-400' : 'w-3.5 h-3.5 text-[#ee4d2d]'} aria-hidden="true" />
        <span>{t('header.language')}</span>
      </div>

      <div
        ref={groupRef}
        {...({ focusgroup: 'menu nomemory' } as any)}
        role={SUPPORTS_FOCUSGROUP ? undefined : 'menu'}
        aria-labelledby={triggerId}
        aria-orientation="vertical"
        className={isAdmin ? 'space-y-0.5 pt-0.5' : 'py-1 space-y-0.5 max-h-[min(320px,75vh)] overflow-y-auto'}
      >
        {displayLanguages.map((item) => {
          const isSelected = effectiveLangCode === item.code;
          const displayLabel = formatLanguageDisplayLabel(item);
          return (
            <button
              key={item.code}
              type="button"
              role={SUPPORTS_FOCUSGROUP ? undefined : 'menuitem'}
              data-lang-option={item.code}
              data-lang-variant={variant}
              onMouseEnter={() => {
                void preloadLocale(item.code);
              }}
              onFocus={() => {
                void preloadLocale(item.code);
              }}
              onClick={() => handleSelect(item.code)}
              className={
                isAdmin
                  ? `w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-amber-500/15 dark:text-amber-300 font-bold'
                        : 'hover:bg-slate-100 text-slate-700 dark:hover:bg-slate-800 dark:text-slate-300'
                    }`
                  : `w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-orange-50 text-[#ee4d2d] dark:bg-[#ee4d2d]/15 dark:text-orange-300 font-bold border border-[#ee4d2d]/20'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                    }`
              }
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CountryFlagSvg
                  code={LANG_TO_FLAG_CODE[item.code] || 'GLOBAL'}
                  size="sm"
                  decorative
                />
                <span
                  translate="no"
                  lang={item.code}
                  style={MULTILINGUAL_FONT_STYLE}
                  className={isAdmin ? 'text-xs leading-tight truncate' : 'text-xs font-semibold leading-tight truncate'}
                >
                  {displayLabel}
                </span>
              </div>
              {isSelected && <Check className={isAdmin ? 'w-3.5 h-3.5 text-amber-400 shrink-0' : 'w-4 h-4 text-primary shrink-0'} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className={`relative inline-block text-left ${className}`}>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        {...(SUPPORTS_POPOVER ? ({ popovertarget: menuId } as any) : {})}
        style={SUPPORTS_ANCHOR ? ({ anchorName } as React.CSSProperties) : undefined}
        onClick={
          SUPPORTS_POPOVER
            ? undefined
            : () => {
                if (isOpen) closeMenu(false);
                else openMenu(false);
              }
        }
        onKeyDown={handleTriggerKeyDown}
        className={
          isAdmin
            ? onDarkSurface
              ? 'min-h-[38px] px-2.5 py-1.5 rounded-none bg-black/45 hover:bg-white/10 border border-white/25 text-white text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer'
              : 'min-h-[38px] px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800 dark:border-slate-800 dark:text-slate-200 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer'
            : isCompactTopbar
              ? onDarkSurface
                ? 'px-2 py-0.5 flex items-center justify-center gap-1 whitespace-nowrap shrink-0 rounded bg-white/15 hover:bg-white/25 border border-white/25 text-white transition-colors cursor-pointer text-[11px] font-bold'
                : 'px-2 py-1 flex items-center justify-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-100 transition-colors cursor-pointer text-[11px] font-bold'
              : onDarkSurface
                ? 'min-h-[38px] px-2.5 py-1.5 flex items-center justify-center gap-1.5 rounded-none bg-black/45 hover:bg-white/10 border border-white/25 text-white transition-colors cursor-pointer'
                : 'p-1.5 sm:px-2.5 sm:py-1.5 flex items-center justify-center gap-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 transition-all cursor-pointer active:scale-95 shadow-sm'
        }
        title={t('header.language')}
        aria-label={t('header.language')}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-busy={isSwitchingLocale || undefined}
        aria-controls={menuId}
        data-testid={`language-trigger-${variant}`}
        data-active-lang={resolvedCurrentMeta.code}
      >
        <CountryFlagSvg
          code={LANG_TO_FLAG_CODE[resolvedCurrentMeta.code] || 'GLOBAL'}
          size="sm"
          decorative
        />
        <span
          translate="no"
          className={
            isAdmin
              ? onDarkSurface
                ? 'uppercase font-mono text-[11px] text-white'
                : 'uppercase font-mono text-[11px] text-indigo-600 dark:text-amber-400'
              : isCompactTopbar
                ? onDarkSurface
                  ? 'text-[11px] font-bold font-mono uppercase text-white'
                  : 'text-[11px] font-bold font-mono uppercase text-slate-800 dark:text-slate-100'
                : onDarkSurface
                  ? 'text-xs font-bold font-mono uppercase text-white'
                  : 'text-xs font-bold font-mono uppercase hidden sm:inline-block'
          }
        >
          {resolvedCurrentMeta.code}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={
            isAdmin
              ? onDarkSurface
                ? `w-3.5 h-3.5 text-white/75 transition-transform ${isOpen ? 'rotate-180 text-white' : ''}`
                : `w-3.5 h-3.5 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-slate-900 dark:text-white' : ''}`
              : isCompactTopbar
                ? onDarkSurface
                  ? `w-3 h-3 text-white/80 transition-transform duration-200 ${isOpen ? 'rotate-180 text-white' : ''}`
                  : `w-3 h-3 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-slate-900 dark:text-white' : ''}`
                : onDarkSurface
                  ? `w-3.5 h-3.5 text-white/75 transition-transform duration-200 ${isOpen ? 'rotate-180 text-white' : ''}`
                  : `w-3.5 h-3.5 text-muted-foreground transition-transform duration-200 hidden sm:block ${
                      isOpen ? 'rotate-180 text-foreground' : ''
                    }`
          }
        />
      </button>

      {SUPPORTS_POPOVER ? (
        <div
          ref={popoverRef}
          id={menuId}
          {...({ popover: 'auto' } as any)}
          style={SUPPORTS_ANCHOR ? ({ positionAnchor: anchorName } as React.CSSProperties) : undefined}
          className="lang-popover-menu"
        >
          {menuInner}
        </div>
      ) : (
        isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={menuId}
            style={{ position: 'fixed', top: fallbackCoords.top, left: fallbackCoords.left, zIndex: 90 }}
          >
            {menuInner}
          </div>,
          document.body
        )
      )}
    </div>
  );
};
