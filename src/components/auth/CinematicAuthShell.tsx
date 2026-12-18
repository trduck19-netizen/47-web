import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useBrand } from '../../context/BrandContext';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import type { BrandThemeAccent } from '../../utils/brandRuntime';
import { LanguageSelector } from '../LanguageSelector';
import './cinematicAuth.css';

export const CINEMATIC_AUTH_VIDEO_URL =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_133255_956f653f-5d80-4b06-abd5-0f46c98b60fa.mp4';

export const CINEMATIC_AUTH_POSTER_URL =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260806_132328_5f9029c8-218f-4489-82b6-29ff2849920e.png';

export const BRAND_ACCENT_HEX_MAP: Record<BrandThemeAccent, string> = {
  orange: '#F97316',
  blue: '#38BDF8',
  red: '#F43F5E',
  green: '#10B981',
  purple: '#A855F7',
};

export interface CinematicAuthNavLink {
  label: string;
  href?: string;
  onClick?: () => void;
}

export interface CinematicAuthShellProps {
  mode: 'storefront' | 'admin';
  titleId?: string;
  heading?: string;
  subtitle?: string;
  badgeText?: string;
  compact?: boolean;
  panelAccentMode?: 'login' | 'register' | 'forgot' | 'admin';
  onClose?: () => void;
  closeLabel?: string;
  onPrimaryNavAction?: () => void;
  primaryNavActionLabel?: string;
  navLinks?: CinematicAuthNavLink[];
  children: React.ReactNode;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  return reduced;
}

export const CinematicAuthShell: React.FC<CinematicAuthShellProps> = ({
  mode,
  titleId,
  heading,
  subtitle,
  badgeText,
  compact = false,
  panelAccentMode,
  onClose,
  closeLabel,
  onPrimaryNavAction,
  primaryNavActionLabel,
  navLinks,
  children,
}) => {
  const { brand } = useBrand();
  const { t, language } = useLanguage();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const hamburgerBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileDrawerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = mobileDrawerRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el) {
      el.inert = !mobileMenuOpen;
    }
  }, [mobileMenuOpen]);

  const langPrefix = getStorefrontLangPrefix(language);
  const accentHex = BRAND_ACCENT_HEX_MAP[brand.themeAccent] || BRAND_ACCENT_HEX_MAP.orange;

  const brandWordmark =
    mode === 'admin'
      ? brand.adminPortalName || brand.brandName
      : brand.shortName || brand.brandName;

  const defaultHeading =
    heading ||
    (mode === 'admin'
      ? brand.adminPortalName || brand.brandName
      : brand.shortName || brand.brandName);

  const defaultSubtitle =
    subtitle ||
    (language === 'vi'
      ? brand.taglineVi || brand.taglineEn
      : brand.taglineEn || brand.taglineVi);

  const isLongHeading = defaultHeading.length > 10;

  const resolvedNavLinks: CinematicAuthNavLink[] = navLinks || [
    { label: t('cinematicAuth.navStore'), href: `${langPrefix || '/'}` },
    { label: t('cinematicAuth.navSeller'), href: `${langPrefix}/seller` },
    { label: t('cinematicAuth.navTerms'), href: `${langPrefix}${language === 'vi' ? '/dieu-khoan' : '/terms'}` },
  ];

  const suppressEnclosingDialogCancelUntilRef = useRef<number>(0);

  // Close mobile overlay on Escape without dismissing any enclosing <dialog> (e.g. AuthModal's AccessibleModalShell)
  useEffect(() => {
    const enclosingDialog = mobileDrawerRef.current?.closest('dialog') || null;
    if (!mobileMenuOpen && !enclosingDialog) return;

    const dismissDrawer = () => {
      suppressEnclosingDialogCancelUntilRef.current =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 200;
      setMobileMenuOpen(false);
      hamburgerBtnRef.current?.focus();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!mobileMenuOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        dismissDrawer();
      }
    };

    const onDialogCancel = (e: Event) => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (mobileMenuOpen || now <= suppressEnclosingDialogCancelUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        if (mobileMenuOpen) {
          dismissDrawer();
        }
      }
    };

    if (mobileMenuOpen) {
      window.addEventListener('keydown', onKeyDown, true);
    }
    enclosingDialog?.addEventListener('cancel', onDialogCancel, true);
    return () => {
      if (mobileMenuOpen) {
        window.removeEventListener('keydown', onKeyDown, true);
      }
      enclosingDialog?.removeEventListener('cancel', onDialogCancel, true);
    };
  }, [mobileMenuOpen]);

  const closeMobileMenu = () => {
    setMobileMenuOpen(false);
    hamburgerBtnRef.current?.focus();
  };

  return (
    <div
      className="cinematic-auth-shell"
      data-cinematic-auth-mode={mode}
      style={{ '--brand-accent': accentHex } as React.CSSProperties}
    >
      {/* Full-bleed background media */}
      <div className="cinematic-auth-media-layer" aria-hidden="true">
        {prefersReducedMotion ? (
          <img
            src={CINEMATIC_AUTH_POSTER_URL}
            alt=""
            className="cinematic-auth-poster"
            loading="eager"
            decoding="async"
          />
        ) : (
          <video
            className="cinematic-auth-video"
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            poster={CINEMATIC_AUTH_POSTER_URL}
          >
            <source src={CINEMATIC_AUTH_VIDEO_URL} type="video/mp4" />
          </video>
        )}
      </div>

      {/* Dual gradient contrast scrim */}
      <div className="cinematic-auth-scrim" aria-hidden="true" />

      {/* Top Navigation Bar */}
      <header className="cinematic-auth-nav">
        <a
          href={langPrefix || '/'}
          onClick={(e) => {
            if (onPrimaryNavAction && mode === 'admin') {
              e.preventDefault();
              onPrimaryNavAction();
            } else if (onClose && mode === 'storefront') {
              e.preventDefault();
              onClose();
            }
          }}
          className="cinematic-auth-brand"
        >
          {(() => {
            const rawAuthLogo = String(brand.logoUrl || '').trim();
            const resolvedAuthLogo =
              !rawAuthLogo || /(?:^|\/)logo\.(?:png|webp)$/i.test(rawAuthLogo)
                ? '/mall-logo.svg'
                : rawAuthLogo;
            return (
              <img
                src={resolvedAuthLogo}
                alt={brandWordmark}
                className="cinematic-auth-brand-logo"
                loading="eager"
              />
            );
          })()}
          <span className="cinematic-auth-brand-name">{brandWordmark}</span>
        </a>

        <div className="cinematic-auth-nav-right">
          <nav
            aria-label={t('cinematicAuth.navAriaLabel')}
            className="cinematic-auth-desktop-links flex items-center gap-5"
          >
            {resolvedNavLinks.map((item, idx) =>
              item.onClick ? (
                <button
                  key={`${item.label}-${idx}`}
                  type="button"
                  onClick={item.onClick}
                  className="cinematic-auth-nav-link"
                >
                  {item.label}
                </button>
              ) : (
                <a
                  key={`${item.label}-${idx}`}
                  href={item.href || '/'}
                  className="cinematic-auth-nav-link"
                >
                  {item.label}
                </a>
              )
            )}
            <LanguageSelector variant={mode === 'admin' ? 'admin' : 'header'} onDarkSurface />
            {onPrimaryNavAction && primaryNavActionLabel && (
              <button
                type="button"
                onClick={onPrimaryNavAction}
                className="cinematic-auth-nav-cta"
              >
                {primaryNavActionLabel}
              </button>
            )}
          </nav>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel || t('common.close')}
              title={closeLabel || t('common.close')}
              className="cinematic-auth-close-btn"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          <button
            ref={hamburgerBtnRef}
            type="button"
            className="cinematic-auth-hamburger"
            aria-expanded={mobileMenuOpen}
            aria-controls="cinematic-auth-mobile-drawer"
            aria-label={mobileMenuOpen ? t('cinematicAuth.closeMenu') : t('cinematicAuth.openMenu')}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            <span className="cinematic-auth-hamburger-bar" />
            <span className="cinematic-auth-hamburger-bar" />
            <span className="cinematic-auth-hamburger-bar" />
          </button>
        </div>
      </header>

      {/* Fullscreen Mobile Navigation Overlay */}
      <div
        ref={mobileDrawerRef}
        id="cinematic-auth-mobile-drawer"
        role="dialog"
        aria-modal="true"
        aria-hidden={!mobileMenuOpen}
        aria-label={t('cinematicAuth.mobileMenuLabel')}
        data-open={mobileMenuOpen ? 'true' : 'false'}
        {...(!mobileMenuOpen ? ({ inert: '' } as Record<string, unknown>) : {})}
        className="cinematic-auth-mobile-menu"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeMobileMenu();
        }}
      >
        <div className="flex flex-col gap-5 max-w-sm w-full mx-auto">
          {resolvedNavLinks.map((item, idx) =>
            item.onClick ? (
              <button
                key={`mob-${item.label}-${idx}`}
                type="button"
                tabIndex={mobileMenuOpen ? 0 : -1}
                style={{ '--item-idx': idx } as React.CSSProperties}
                onClick={() => {
                  closeMobileMenu();
                  item.onClick?.();
                }}
                className="cinematic-auth-mobile-item text-left text-xl font-light tracking-widest uppercase text-white hover:text-[var(--brand-accent)] py-2 border-b border-white/15 cursor-pointer"
              >
                {item.label}
              </button>
            ) : (
              <a
                key={`mob-${item.label}-${idx}`}
                href={item.href || '/'}
                tabIndex={mobileMenuOpen ? 0 : -1}
                style={{ '--item-idx': idx } as React.CSSProperties}
                onClick={() => setMobileMenuOpen(false)}
                className="cinematic-auth-mobile-item text-xl font-light tracking-widest uppercase text-white hover:text-[var(--brand-accent)] py-2 border-b border-white/15"
              >
                {item.label}
              </a>
            )
          )}

          <div
            style={{ '--item-idx': resolvedNavLinks.length } as React.CSSProperties}
            className="cinematic-auth-mobile-item pt-2"
          >
            <LanguageSelector variant={mode === 'admin' ? 'admin' : 'header'} onDarkSurface />
          </div>

          {onPrimaryNavAction && primaryNavActionLabel && (
            <button
              type="button"
              tabIndex={mobileMenuOpen ? 0 : -1}
              style={{ '--item-idx': resolvedNavLinks.length + 1 } as React.CSSProperties}
              onClick={() => {
                closeMobileMenu();
                onPrimaryNavAction();
              }}
              className="cinematic-auth-mobile-item cinematic-auth-nav-cta w-full text-center mt-2"
            >
              {primaryNavActionLabel}
            </button>
          )}
        </div>
      </div>

      {/* Main Content Stage */}
      <main className="cinematic-auth-main">
        <section
          className="cinematic-auth-panel"
          data-compact={compact ? 'true' : 'false'}
          data-panel-mode={panelAccentMode || mode}
        >
          {badgeText && <div className="cinematic-auth-chip">{badgeText}</div>}
          <h1
            id={titleId}
            data-long={isLongHeading ? 'true' : 'false'}
            className="cinematic-auth-heading"
          >
            {defaultHeading}
          </h1>
          {defaultSubtitle && <p className="cinematic-auth-subtitle">{defaultSubtitle}</p>}

          <div className="cinematic-auth-content">{children}</div>
        </section>
      </main>

      {/* Dynamic Legal Footer */}
      <footer className="cinematic-auth-footer">
        <span>
          © {new Date().getFullYear()} {brand.copyrightHolder || brand.brandName}
        </span>
        <div className="cinematic-auth-footer-links">
          <a
            href={`${langPrefix}${language === 'vi' ? '/bao-mat' : '/privacy'}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('cinematicAuth.footerPrivacy')}
          </a>
          <a
            href={`${langPrefix}${language === 'vi' ? '/dieu-khoan' : '/terms'}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('cinematicAuth.footerTerms')}
          </a>
        </div>
      </footer>
    </div>
  );
};

export default CinematicAuthShell;
