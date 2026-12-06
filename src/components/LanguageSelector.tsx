import React, { useState, useRef, useEffect, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Globe, Check, ChevronDown } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface LanguageSelectorProps {
  variant?: 'header' | 'footer' | 'compact' | 'pill' | 'admin';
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
  className = '',
}) => {
  const { language, setLanguage, availableLanguages, activeLanguages, currentLanguageMeta, t } = useLanguage();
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

  const displayLanguages = activeLanguages.length > 0 ? activeLanguages : availableLanguages.slice(0, 2);

  const computeFixedCoords = useCallback(() => {
    const trig = triggerRef.current;
    if (!trig || typeof window === 'undefined') return { top: 44, left: 8 };
    const rect = trig.getBoundingClientRect();
    const menuW = popoverRef.current?.offsetWidth || 176;
    const menuH = popoverRef.current?.offsetHeight || 148;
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
  }, []);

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
        className={`relative z-20 inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 max-w-full ${className}`}
      >
        {displayLanguages.map((lang) => {
          const isSelected = language === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              aria-pressed={isSelected}
              data-lang-option={lang.code}
              data-lang-variant={variant}
              onClick={() => handleSelect(lang.code)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isSelected
                  ? 'bg-[#ee4d2d] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-[#ee4d2d] hover:bg-white dark:hover:bg-slate-700'
              }`}
              title={lang.nativeName}
            >
              <span className="text-sm leading-none" aria-hidden="true">{lang.flag}</span>
              <span translate="no">{lang.nativeName}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const isAdmin = variant === 'admin';
  const menuInner = (
    <div
      onKeyDown={handleMenuKeyDown}
      className={
        isAdmin
          ? 'w-44 rounded-xl bg-neutral-900 border border-neutral-800 shadow-2xl p-1 text-xs space-y-0.5 text-left'
          : 'w-44 rounded-2xl bg-card border border-border shadow-2xl p-1.5 text-xs space-y-1 focus:outline-none backdrop-blur-xl text-left'
      }
    >
      <div
        className={
          isAdmin
            ? 'px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 flex items-center gap-1.5'
            : 'px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border/60 flex items-center gap-1.5'
        }
      >
        <Globe className={isAdmin ? 'w-3 h-3 text-amber-400' : 'w-3.5 h-3.5 text-primary'} aria-hidden="true" />
        <span>{t?.header?.language || 'Ngôn ngữ'}</span>
      </div>

      <div
        ref={groupRef}
        {...({ focusgroup: 'menu nomemory' } as any)}
        role={SUPPORTS_FOCUSGROUP ? undefined : 'menu'}
        aria-labelledby={triggerId}
        aria-orientation="vertical"
        className={isAdmin ? 'space-y-0.5 pt-0.5' : 'py-1 space-y-0.5'}
      >
        {displayLanguages.map((item) => {
          const isSelected = language === item.code;
          return (
            <button
              key={item.code}
              type="button"
              role={SUPPORTS_FOCUSGROUP ? undefined : 'menuitem'}
              data-lang-option={item.code}
              data-lang-variant={variant}
              onClick={() => handleSelect(item.code)}
              className={
                isAdmin
                  ? `w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 text-amber-300 font-bold'
                        : 'hover:bg-neutral-800 text-neutral-300'
                    }`
                  : `w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary/15 text-primary-light font-bold border border-primary/20'
                        : 'hover:bg-muted/80 text-foreground'
                    }`
              }
            >
              <div className="flex items-center gap-2.5">
                <span className={isAdmin ? 'text-sm leading-none' : 'text-lg leading-none'} aria-hidden="true">
                  {item.flag}
                </span>
                {isAdmin ? (
                  <span translate="no">{item.nativeName}</span>
                ) : (
                  <div className="flex flex-col">
                    <span translate="no" className="text-xs font-semibold leading-tight">{item.nativeName}</span>
                    <span className="text-[10px] text-muted-foreground leading-tight">{item.name}</span>
                  </div>
                )}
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
            ? 'px-2.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 hover:border-neutral-700 text-neutral-200 text-xs font-bold flex items-center gap-2 transition-all cursor-pointer'
            : 'p-1.5 sm:px-2.5 sm:py-1.5 flex items-center justify-center gap-1.5 rounded-xl bg-card hover:bg-card-hover border border-border text-slate-300 hover:text-foreground transition-all cursor-pointer active:scale-95 shadow-sm'
        }
        title={t?.header?.language || 'Ngôn ngữ'}
        aria-label={t?.header?.language || 'Ngôn ngữ'}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={menuId}
        data-testid={`language-trigger-${variant}`}
      >
        <span className={isAdmin ? 'text-sm leading-none' : 'text-base leading-none sm:text-sm'} aria-hidden="true">
          {currentLanguageMeta.flag}
        </span>
        <span
          translate="no"
          className={
            isAdmin
              ? 'uppercase font-mono text-[11px] text-amber-400'
              : 'text-xs font-bold font-mono uppercase hidden sm:inline-block'
          }
        >
          {currentLanguageMeta.code}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={
            isAdmin
              ? `w-3.5 h-3.5 text-neutral-400 transition-transform ${isOpen ? 'rotate-180 text-white' : ''}`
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
