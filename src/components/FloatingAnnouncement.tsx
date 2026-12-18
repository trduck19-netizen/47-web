import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  BellRing,
  Gift,
  Flame,
  Sparkles,
  Star,
  Shield,
  ChevronRight,
  Square,
} from 'lucide-react';
import { dataService } from '../services/dataService';
import {
  FloatingNotificationConfig,
  FloatingNotificationIconType,
  FloatingNotificationTheme,
  resolveLocalizedFloatingNotification,
} from '../types/floatingNotification';
import { RichTextRenderer } from './RichTextRenderer';
import { homepageSectionsService } from '../services/homepageSectionsService';
import { useLanguage } from '../context/LanguageContext';
import { sanitizeSafeNavUrl } from '../utils/safeUrl';
import { useBrand } from '../context/BrandContext';

function sanitizeWalletOffAnnouncement(rawMessage: string, walletEnabled: boolean): string {
  if (!rawMessage || walletEnabled) return rawMessage;
  return rawMessage
    .replace(/(?:and\s+)?transparent\s+Core\s+Wallet\s+escrow/gi, 'and direct SePay, MoMo, Crypto & Alipay checkout')
    .replace(/Core\s+Wallet\s+escrow(?:\s+protection)?/gi, 'direct SePay, MoMo, Crypto & Alipay checkout');
}

interface FloatingAnnouncementProps {
  onNavigateTab?: (tab: string) => void;
}

export const FloatingAnnouncement: React.FC<FloatingAnnouncementProps> = ({ onNavigateTab }) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [config, setConfig] = useState<FloatingNotificationConfig>(() =>
    dataService.getFloatingNotificationConfig()
  );
  const [isVisible, setIsVisible] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const [isDesktopCollapsed, setIsDesktopCollapsed] = useState<boolean>(true);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const syncViewport = () => setIsCompactViewport(mq.matches);
    syncViewport();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', syncViewport);
      return () => mq.removeEventListener('change', syncViewport);
    }
    return undefined;
  }, []);
  const [isTopLayerModalOpen, setIsTopLayerModalOpen] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return Number(document.documentElement.dataset.topLayerModalOpen || '0') > 0;
  });

  useEffect(() => {
    const onModalChange = (e: any) => {
      setIsTopLayerModalOpen(Number(e?.detail?.count || 0) > 0);
    };
    window.addEventListener('pine_top_layer_modal_change', onModalChange);
    return () => window.removeEventListener('pine_top_layer_modal_change', onModalChange);
  }, []);
  const [sectionImageUrl, setSectionImageUrl] = useState<string | undefined>(() => {
    return homepageSectionsService.getSection('floating_notification')?.image_url;
  });

  useEffect(() => {
    const unsub = homepageSectionsService.subscribe(() => {
      setSectionImageUrl(homepageSectionsService.getSection('floating_notification')?.image_url);
    });
    return unsub;
  }, []);

  // Helper: check time-of-day condition
  const checkTimeSchedule = useCallback((cfg: FloatingNotificationConfig): boolean => {
    if (cfg.scheduleMode === 'all_day') return true;
    try {
      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      const [startH, startM] = (cfg.startTime || '00:00').split(':').map(Number);
      const [endH, endM] = (cfg.endTime || '23:59').split(':').map(Number);
      const startMinutes = (startH || 0) * 60 + (startM || 0);
      const endMinutes = (endH || 0) * 60 + (endM || 0);

      if (startMinutes <= endMinutes) {
        return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
      }
      // Overnight (e.g. 22:00 -> 06:00)
      return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
    } catch {
      return true;
    }
  }, []);

  // Helper: check user frequency & suppression
  const checkSuppression = useCallback((cfg: FloatingNotificationConfig): boolean => {
    if (typeof window === 'undefined') return true;

    // Direct session suppression: Once dismissed in this browser session, never show again in this session
    if (sessionStorage.getItem('pine_floating_dismissed_session') === 'true') {
      return true;
    }

    // Unique fingerprint for this specific announcement version
    const announcementFingerprint = `${cfg.updatedAt || ''}_${cfg.title}_${cfg.position}_${(cfg.message || '').slice(0, 30)}`;
    const dismissedFingerprint =
      sessionStorage.getItem('pine_floating_dismissed_version') ||
      localStorage.getItem('pine_floating_dismissed_version');

    // Only apply suppression IF user previously dismissed this exact announcement version
    if (dismissedFingerprint && dismissedFingerprint === announcementFingerprint) {
      // Check "Do not show today"
      const doNotShowToday = localStorage.getItem('pine_floating_do_not_show_today');
      const todayStr = new Date().toDateString();
      if (doNotShowToday === todayStr) {
        return true; // Suppressed
      }

      if (cfg.frequency === 'once_session') {
        const sessionDismissed = sessionStorage.getItem('pine_floating_dismissed_session');
        if (sessionDismissed === 'true') return true;
      } else if (cfg.frequency === 'once_day') {
        const dayDismissed = localStorage.getItem('pine_floating_dismissed_date');
        if (dayDismissed === todayStr) return true;
      }
    }

    // Target pages check (supports /, /vi/, /en/, /zh/, /lo/, /th/, /ru/ home routes)
    if (cfg.targetPages === 'home_only') {
      const hash = window.location.hash.toLowerCase();
      const rawPath = window.location.pathname.toLowerCase();
      const normalizedPath = rawPath.replace(/^\/(en|vi|zh|lo|th|ru)(?=\/|$)/i, '') || '/';
      const isHome =
        (normalizedPath === '/' || normalizedPath === '') &&
        (!hash || hash === '#' || hash === '#/' || hash.startsWith('#game-catalog') || hash.startsWith('#g/'));
      if (!isHome) return true;
    }

    return false;
  }, []);

  // Listen to remote changes or admin saves
  useEffect(() => {
    const handleUpdate = (e?: any) => {
      const detailCfg = e?.detail;
      let fresh: FloatingNotificationConfig;
      if (detailCfg && typeof detailCfg === 'object' && detailCfg.title) {
        fresh = detailCfg;
      } else {
        fresh = dataService.getFloatingNotificationConfig();
      }
      setConfig(fresh);
      setIsDismissed(false);
      setUserInteracted(false);
    };

    window.addEventListener('pine_admin_content_updated', handleUpdate);
    window.addEventListener('pine_floating_notification_updated', handleUpdate);
    return () => {
      window.removeEventListener('pine_admin_content_updated', handleUpdate);
      window.removeEventListener('pine_floating_notification_updated', handleUpdate);
    };
  }, []);

  // Refresh config on mount in case dataService or localStorage has freshly loaded state
  useEffect(() => {
    const fresh = dataService.getFloatingNotificationConfig();
    setConfig(fresh);
  }, []);

  // Evaluation & Display Timer Effect
  useEffect(() => {
    if (!config.enabled) {
      setIsVisible(false);
      return;
    }

    if (isDismissed) return;

    const suppressed = checkSuppression(config);
    if (suppressed) {
      setIsVisible(false);
      return;
    }

    const inSchedule = checkTimeSchedule(config);
    if (!inSchedule) {
      setIsVisible(false);
      return;
    }

    // Start delay timer
    const delayMs = Math.max(0, (config.delaySeconds || 0) * 1000);
    const showTimer = setTimeout(() => {
      setIsVisible(true);
    }, delayMs);

    return () => clearTimeout(showTimer);
  }, [config, isDismissed, checkSuppression, checkTimeSchedule]);

  const handleDismiss = useCallback(
    (forceDoNotShowToday: boolean = false) => {
      setIsVisible(false);
      setIsDismissed(true);

      if (typeof window !== 'undefined') {
        const todayStr = new Date().toDateString();
        const announcementFingerprint = `${config.updatedAt || ''}_${config.title}_${config.position}_${(config.message || '').slice(0, 30)}`;

        sessionStorage.setItem('pine_floating_dismissed_session', 'true');
        sessionStorage.setItem('pine_floating_dismissed_version', announcementFingerprint);
        localStorage.setItem('pine_floating_dismissed_version', announcementFingerprint);

        if (forceDoNotShowToday) {
          localStorage.setItem('pine_floating_do_not_show_today', todayStr);
        }

        if (config.frequency === 'once_session') {
          sessionStorage.setItem('pine_floating_dismissed_session', 'true');
        } else if (config.frequency === 'once_day') {
          localStorage.setItem('pine_floating_dismissed_date', todayStr);
        }
      }
    },
    [config]
  );

  // Auto-dismiss timer: honor admin autoDismissSeconds; on mobile (< 640px) default to 8s if user hasn't interacted; paused while hidden behind Top-Layer modals
  useEffect(() => {
    if (!isVisible || !config.enabled || isTopLayerModalOpen || userInteracted) return;
    const configuredSec = Number(config.autoDismissSeconds || 0);
    const effectiveMs =
      configuredSec > 0 ? configuredSec * 1000 : isCompactViewport ? 8000 : 0;
    if (effectiveMs <= 0) return;

    const dismissTimer = setTimeout(() => {
      handleDismiss(false);
    }, effectiveMs);

    return () => clearTimeout(dismissTimer);
  }, [isVisible, config.enabled, isTopLayerModalOpen, userInteracted, isCompactViewport, config.autoDismissSeconds, handleDismiss]);

  // Allow Escape key to dismiss non-blocking announcement card cleanly ONLY when visible & no Top-Layer modal is open
  useEffect(() => {
    if (!isVisible || !config.enabled || isTopLayerModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isVisible, config.enabled, isTopLayerModalOpen, handleDismiss]);

  const handleCtaClick = (e: React.MouseEvent, overrideLink?: string) => {
    const link = overrideLink || config.ctaLink;
    if (!link) return;

    // Handle internal navigation if needed
    if (link.startsWith('#')) {
      e.preventDefault();
      const hashPart = link.replace('#', '');
      const [baseSection, queryStr] = hashPart.split('?');
      const params = new URLSearchParams(queryStr || '');

      // Check tab target
      if (baseSection === 'giveaways' || link.includes('giveaway')) {
        onNavigateTab?.('giveaways');
        const gwId = params.get('gw') || params.get('id');
        if (gwId) {
          window.location.hash = link;
          window.dispatchEvent(new CustomEvent('pine_open_giveaway_detail', { detail: { id: gwId } }));
        } else {
          window.location.hash = '#giveaways';
        }
      } else if (baseSection === 'utilities' || link.includes('utility')) {
        onNavigateTab?.('utilities');
        const utId = params.get('utility') || params.get('ut') || params.get('id');
        if (utId) {
          window.location.hash = link;
          window.dispatchEvent(new CustomEvent('pine_open_utility_detail', { detail: { id: utId } }));
        } else {
          window.location.hash = '#utilities';
        }
      } else if (baseSection === 'store' || link.includes('store') || link.includes('product')) {
        onNavigateTab?.('store');
        const prodId = params.get('product') || params.get('prod') || params.get('id');
        if (prodId) {
          window.location.hash = link;
          window.dispatchEvent(new CustomEvent('pine_open_store_detail', { detail: { id: prodId } }));
        } else {
          window.location.hash = '#store';
        }
      } else if (baseSection === 'news' || link.includes('news')) {
        onNavigateTab?.('news');
        window.location.hash = link;
      } else {
        const element = document.getElementById(baseSection);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth' });
        } else {
          window.location.hash = link;
        }
      }
      handleDismiss();
      return;
    }

    if (config.ctaTargetBlank) {
      // Default browser behavior for target="_blank"
    } else {
      const safeLink = sanitizeSafeNavUrl(link);
      if (safeLink) {
        window.location.href = safeLink;
      }
      handleDismiss();
    }
  };

  if (!isVisible || !config.enabled || isTopLayerModalOpen) return null;

  const rawLocalized = resolveLocalizedFloatingNotification(config, language);
  const localized = {
    ...rawLocalized,
    message: sanitizeWalletOffAnnouncement(rawLocalized.message, platformWalletEnabled),
  };
  const localizedSpotlight = config.eventSpotlight
    ? {
        ...config.eventSpotlight,
        title: localized.spotlight?.title || config.eventSpotlight.title,
        subtitle: localized.spotlight?.subtitle ?? config.eventSpotlight.subtitle,
        badgeText: localized.spotlight?.badgeText ?? config.eventSpotlight.badgeText,
        ctaText: localized.spotlight?.ctaText ?? config.eventSpotlight.ctaText,
      }
    : undefined;

  // Icon renderer
  const renderIcon = (type: FloatingNotificationIconType, customUrl?: string, className = 'w-6 h-6') => {
    if (type === 'custom' && customUrl) {
      return <img src={customUrl} alt="icon" className={`${className} object-cover rounded-full`} />;
    }
    switch (type) {
      case 'bell':
        return <BellRing className={`${className} text-amber-400`} />;
      case 'flame':
        return <Flame className={`${className} text-rose-500`} />;
      case 'sparkles':
        return <Sparkles className={`${className} text-cyan-400`} />;
      case 'star':
        return <Star className={`${className} text-yellow-400`} />;
      case 'shield':
        return <Shield className={`${className} text-emerald-400`} />;
      case 'gift':
      default:
        return (
          <Gift
            className={`${className} ${
              config.theme === 'cyber' || !config.theme
                ? 'text-[#ee4d2d] dark:text-purple-400'
                : 'text-purple-400'
            }`}
          />
        );
    }
  };

  // Theme styling (default 'cyber' adapts cleanly to Storefront Light Mode with #ee4d2d coral accents)
  const getThemeClasses = (theme: FloatingNotificationTheme) => {
    switch (theme) {
      case 'gold':
        return {
          card: 'bg-gradient-to-br from-amber-950/95 via-zinc-950/95 to-yellow-950/90 border-amber-500/50 shadow-2xl shadow-amber-500/20 text-white',
          title: 'text-amber-300',
          cta: 'bg-gradient-to-r from-amber-400 to-yellow-500 text-black font-bold hover:brightness-110 shadow-lg shadow-amber-500/30',
          badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
          bar: 'bg-gradient-to-r from-amber-950 via-zinc-950 to-yellow-950 border-amber-500/40 text-amber-100',
          iconBox: 'bg-black/40 border-white/10',
          bodyText: 'text-zinc-300',
          closeBtn: 'text-zinc-300 hover:text-white bg-white/5 hover:bg-white/15',
          secondaryBtn: 'text-zinc-300 hover:text-white bg-zinc-900 border-zinc-800',
          divider: 'border-white/10',
          dismissText: 'text-zinc-400 hover:text-zinc-200',
        };
      case 'emerald':
        return {
          card: 'bg-gradient-to-br from-emerald-950/95 via-zinc-950/95 to-teal-950/90 border-emerald-500/50 shadow-2xl shadow-emerald-500/20 text-white',
          title: 'text-emerald-300',
          cta: 'bg-gradient-to-r from-emerald-400 to-teal-500 text-black font-bold hover:brightness-110 shadow-lg shadow-emerald-500/30',
          badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
          bar: 'bg-gradient-to-r from-emerald-950 via-zinc-950 to-teal-950 border-emerald-500/40 text-emerald-100',
          iconBox: 'bg-black/40 border-white/10',
          bodyText: 'text-zinc-300',
          closeBtn: 'text-zinc-300 hover:text-white bg-white/5 hover:bg-white/15',
          secondaryBtn: 'text-zinc-300 hover:text-white bg-zinc-900 border-zinc-800',
          divider: 'border-white/10',
          dismissText: 'text-zinc-400 hover:text-zinc-200',
        };
      case 'crimson':
        return {
          card: 'bg-gradient-to-br from-rose-950/95 via-zinc-950/95 to-red-950/90 border-rose-500/50 shadow-2xl shadow-rose-500/20 text-white',
          title: 'text-rose-300',
          cta: 'bg-gradient-to-r from-rose-600 to-red-500 text-white font-bold hover:brightness-110 shadow-lg shadow-rose-500/30',
          badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
          bar: 'bg-gradient-to-r from-rose-950 via-zinc-950 to-red-950 border-rose-500/40 text-rose-100',
          iconBox: 'bg-black/40 border-white/10',
          bodyText: 'text-zinc-300',
          closeBtn: 'text-zinc-300 hover:text-white bg-white/5 hover:bg-white/15',
          secondaryBtn: 'text-zinc-300 hover:text-white bg-zinc-900 border-zinc-800',
          divider: 'border-white/10',
          dismissText: 'text-zinc-400 hover:text-zinc-200',
        };
      case 'cyber':
      default:
        return {
          card: 'bg-white/95 dark:bg-gradient-to-br dark:from-purple-950/95 dark:via-zinc-950/95 dark:to-cyan-950/90 text-slate-900 dark:text-white border-orange-200 dark:border-purple-500/50 shadow-xl dark:shadow-2xl dark:shadow-purple-500/25',
          title: 'text-slate-900 dark:text-cyan-300',
          cta: 'bg-[#ee4d2d] hover:bg-[#d73211] dark:bg-gradient-to-r dark:from-cyan-500 dark:to-purple-600 text-white font-bold dark:hover:brightness-110 shadow-md shadow-[#ee4d2d]/20 dark:shadow-lg dark:shadow-cyan-500/30',
          badge: 'bg-[#ee4d2d]/10 text-[#ee4d2d] border-[#ee4d2d]/25 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/30',
          bar: 'bg-white/95 dark:bg-gradient-to-r dark:from-purple-950 dark:via-zinc-950 dark:to-cyan-950 border-orange-200 dark:border-purple-500/40 text-slate-900 dark:text-cyan-100',
          iconBox: 'bg-orange-50 border-orange-200/80 dark:bg-black/40 dark:border-white/10',
          bodyText: 'text-slate-600 dark:text-zinc-300',
          closeBtn: 'text-slate-500 hover:text-slate-900 bg-slate-100/90 hover:bg-slate-200/90 dark:text-zinc-300 dark:hover:text-white dark:bg-white/5 dark:hover:bg-white/15',
          secondaryBtn: 'text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border-slate-200 dark:text-zinc-300 dark:hover:text-white dark:bg-zinc-900 dark:border-zinc-800',
          divider: 'border-slate-200/80 dark:border-white/10',
          dismissText: 'text-slate-500 hover:text-[#ee4d2d] dark:text-zinc-400 dark:hover:text-zinc-200',
        };
    }
  };

  const themeStyles = getThemeClasses(config.theme);

  // Render Mini Event Spotlight Card
  const renderEventSpotlightCard = (spotlight?: typeof config.eventSpotlight, isCompact = false) => {
    if (!spotlight || !spotlight.enabled || !spotlight.title) return null;

    const eventBadge =
      spotlight.badgeText ||
      (spotlight.type === 'giveaway'
        ? t('floatingAnnouncement.liveBadge')
        : t('floatingAnnouncement.flashSaleBadge'));
    const eventCtaText = spotlight.ctaText || t('floatingAnnouncement.eventCtaDefault');
    const targetLink = spotlight.ctaLink || (spotlight.type === 'giveaway' ? '#giveaways' : '#utilities');

    return (
      <div
        onClick={(e) => handleCtaClick(e, targetLink)}
        className={`group relative overflow-hidden rounded-xl border border-amber-500/35 bg-gradient-to-r from-amber-500/15 via-rose-500/10 to-purple-500/15 transition-all hover:border-amber-400/70 hover:from-amber-500/25 hover:to-purple-500/25 cursor-pointer shadow-lg my-3 select-none ${
          isCompact ? 'p-2.5' : 'p-3 sm:p-3.5'
        }`}
      >
        {/* Glow ambient effect */}
        <div className="absolute -right-6 -top-6 w-24 h-24 bg-amber-500/20 rounded-full blur-2xl group-hover:bg-amber-400/30 transition-all pointer-events-none" />

        <div className="relative flex items-center gap-3">
          {/* Thumbnail / Icon */}
          <div className="relative shrink-0 w-11 h-11 sm:w-12 sm:h-12 rounded-xl overflow-hidden border border-amber-500/40 bg-black/60 shadow-inner flex items-center justify-center">
            {spotlight.imageUrl ? (
              <img
                src={spotlight.imageUrl}
                alt={spotlight.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : spotlight.type === 'giveaway' ? (
              <Gift className="w-6 h-6 text-amber-400 animate-bounce" />
            ) : (
              <Flame className="w-6 h-6 text-rose-400 animate-pulse" />
            )}
            <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
            </span>
          </div>

          {/* Content */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                {eventBadge}
              </span>
              {typeof spotlight.remainingCodes === 'number' && spotlight.remainingCodes > 0 && (
                <span className="text-[10px] text-amber-300 font-mono font-bold">
                  {t('floatingAnnouncement.remainingSlots', { count: spotlight.remainingCodes })}
                </span>
              )}
            </div>

            <h5
              className={`text-xs sm:text-sm font-bold group-hover:text-[#ee4d2d] dark:group-hover:text-amber-300 transition-colors truncate leading-snug ${
                config.theme === 'cyber' || !config.theme ? 'text-slate-900 dark:text-white' : 'text-white'
              }`}
            >
              {spotlight.title}
            </h5>

            {spotlight.subtitle && (
              <p
                className={`text-[11px] line-clamp-1 mt-0.5 font-medium ${
                  config.theme === 'cyber' || !config.theme ? 'text-slate-600 dark:text-zinc-300' : 'text-zinc-300'
                }`}
              >
                {spotlight.subtitle}
              </p>
            )}
          </div>

          {/* Action button */}
          <div className="shrink-0">
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-zinc-950 font-black text-[11px] shadow-md group-hover:scale-105 active:scale-95 transition-all">
              <span>{eventCtaText}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>
    );
  };

  // Content-first noise reduction (B1): never render a blocking full-screen modal overlay on page load
  // that covers the header Search bar or catalog. Even when admin selects 'center_modal', render as a
  // non-blocking bottom-right floating announcement card so primary storefront actions remain clickable.
  const effectivePosition = config.position === 'center_modal' ? 'bottom_right' : config.position;

  // Position 2 & 3: TOP BAR or BOTTOM BAR
  if (effectivePosition === 'top_bar' || effectivePosition === 'bottom_bar') {
    const isTop = config.position === 'top_bar';
    return (
      <div
        className={`fixed left-0 right-0 z-[90] p-2.5 sm:p-3 border-y backdrop-blur-md shadow-2xl transition-all duration-300 ${
          isTop ? 'top-0 animate-in slide-in-from-top' : 'bottom-[calc(64px+env(safe-area-inset-bottom,0px))] sm:bottom-0 animate-in slide-in-from-bottom'
        } ${themeStyles.bar}`}
      >
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
            <div className={`shrink-0 p-1.5 rounded-lg border ${themeStyles.iconBox}`}>
              {renderIcon(config.iconType, config.customIconUrl, 'w-4 h-4 sm:w-5 sm:h-5')}
            </div>
            <div className="truncate text-left" lang={localized.isSourceFallbackVi ? 'vi' : undefined}>
              <span className={`text-xs sm:text-sm font-bold mr-2 ${themeStyles.title}`}>
                {localized.title}
              </span>
              <span className={`text-xs truncate hidden md:inline ${themeStyles.bodyText}`}>
                <RichTextRenderer content={localized.message} />
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
            {config.showCta && (
              <a
                href={config.ctaLink}
                target={config.ctaTargetBlank ? '_blank' : '_self'}
                rel="noreferrer"
                onClick={handleCtaClick}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shadow transition-transform active:scale-95 ${themeStyles.cta}`}
              >
                {localized.ctaText || t('floatingAnnouncement.viewNow')}
              </a>
            )}

            {config.showSecondaryButton && (
              <button
                type="button"
                onClick={() => handleDismiss()}
                className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white bg-black/30 border border-white/10"
              >
                {localized.secondaryButtonText || t('floatingAnnouncement.closeBtn')}
              </button>
            )}

            <button
              type="button"
              onClick={() => handleDismiss()}
              className={`min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center p-1.5 rounded-md cursor-pointer ${themeStyles.closeBtn}`}
              title={t('floatingAnnouncement.closeBtn')}
              aria-label={t('floatingAnnouncement.closeBtn')}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Position 4 & 5: BOTTOM RIGHT or BOTTOM LEFT FLOATING CARDS (non-blocking)
  const isLeft = effectivePosition === 'bottom_left';
  const showDesktopPill = !isCompactViewport && isDesktopCollapsed;

  if (showDesktopPill) {
    return (
      <div
        data-testid="floating-announcement-card"
        data-collapsed-pill="true"
        onPointerEnter={() => setUserInteracted(true)}
        onFocusCapture={() => setUserInteracted(true)}
        className={`fixed z-[90] transition-all duration-300 sm:w-auto ${
          isLeft ? 'sm:left-4 sm:right-auto' : 'sm:left-auto sm:right-4'
        } sm:bottom-[72px] sm:mb-1.5 animate-in fade-in duration-300`}
      >
        <div
          className={`inline-flex items-center gap-1.5 rounded-full pl-2.5 pr-1.5 py-1.5 border backdrop-blur-xl shadow-lg ${themeStyles.card}`}
        >
          <button
            type="button"
            data-testid="floating-announcement-expand-pill"
            onClick={() => {
              setUserInteracted(true);
              setIsDesktopCollapsed(false);
            }}
            className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer pr-1 focus:outline-none"
            title={localized.title || t('floatingAnnouncement.newNoticeBadge')}
            aria-label={localized.title || t('floatingAnnouncement.newNoticeBadge')}
          >
            <span className={`p-1 rounded-full border shrink-0 ${themeStyles.iconBox}`}>
              {renderIcon(config.iconType, config.customIconUrl, 'w-3.5 h-3.5')}
            </span>
            <span className={`whitespace-nowrap ${themeStyles.title}`}>
              {t('floatingAnnouncement.newNoticeBadge')}
            </span>
            <ChevronRight className="w-3.5 h-3.5 opacity-75 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleDismiss()}
            className={`min-w-[28px] min-h-[28px] flex items-center justify-center rounded-full transition-colors cursor-pointer ${themeStyles.closeBtn}`}
            title={t('floatingAnnouncement.closeTitle')}
            aria-label={t('floatingAnnouncement.closeTitle')}
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="floating-announcement-card"
      onPointerEnter={() => setUserInteracted(true)}
      onTouchStart={() => setUserInteracted(true)}
      onFocusCapture={() => setUserInteracted(true)}
      className={`fixed z-[90] transition-all duration-300 left-2.5 right-16 max-w-[292px] sm:max-w-xs sm:w-[calc(100vw-2rem)] ${
        isLeft ? 'sm:left-4 sm:right-auto' : 'sm:left-auto sm:right-4'
      } bottom-[calc(66px+env(safe-area-inset-bottom,0px))] sm:bottom-[72px] sm:mb-1.5 animate-in slide-in-from-bottom-5 fade-in duration-300`}
    >
      <div className={`relative rounded-2xl p-3 sm:p-4 border backdrop-blur-xl ${themeStyles.card}`}>
        {/* Close button (>= 44x44px hit area on mobile & touch devices; absolute anchors after:absolute) */}
        <button
          type="button"
          onClick={() => handleDismiss()}
          className={`absolute top-1.5 right-1.5 sm:top-2 sm:right-2 min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] after:content-[''] after:absolute after:-inset-1 flex items-center justify-center p-1.5 rounded-lg transition-colors z-10 cursor-pointer ${themeStyles.closeBtn}`}
          title={t('floatingAnnouncement.closeTitle')}
          aria-label={t('floatingAnnouncement.closeTitle')}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Custom banner from floating_notification homepage section config */}
        {sectionImageUrl && (
          <div className={`hidden sm:block w-full h-24 rounded-xl overflow-hidden mb-3 border shadow-inner ${themeStyles.divider}`}>
            <img
              src={sectionImageUrl}
              alt={localized.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="flex items-start gap-2.5 sm:gap-3 mb-2 sm:mb-2.5">
          <div className={`p-2 sm:p-2.5 rounded-xl border shrink-0 ${themeStyles.iconBox}`}>
            {renderIcon(config.iconType, config.customIconUrl, 'w-5 h-5 sm:w-6 sm:h-6')}
          </div>
          <div className="pr-9" lang={localized.isSourceFallbackVi ? 'vi' : undefined}>
            <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border mb-0.5 sm:mb-1 ${themeStyles.badge}`}>
              {t('floatingAnnouncement.newNoticeBadge')}
            </span>
            <h4 className={`text-xs sm:text-sm font-bold leading-tight ${themeStyles.title}`}>
              {localized.title}
            </h4>
          </div>
        </div>

        <div
          className={`text-[11px] sm:text-xs leading-snug sm:leading-relaxed mb-2 sm:mb-3 line-clamp-2 sm:line-clamp-3 ${themeStyles.bodyText}`}
          lang={localized.isSourceFallbackVi ? 'vi' : undefined}
        >
          <RichTextRenderer content={localized.message} />
        </div>

        {/* Live Event Spotlight Card */}
        <div className="hidden sm:block">{renderEventSpotlightCard(localizedSpotlight, true)}</div>

        {/* CTA & Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {config.showCta && (
            <a
              href={config.ctaLink}
              target={config.ctaTargetBlank ? '_blank' : '_self'}
              rel="noreferrer"
              onClick={handleCtaClick}
              className={`flex-1 min-h-[44px] sm:min-h-[38px] flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-2.5 sm:px-3 rounded-xl text-xs text-center transition-transform active:scale-95 ${themeStyles.cta}`}
            >
              <span>{localized.ctaText || t('floatingAnnouncement.viewNow')}</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
          {config.showSecondaryButton && (
            <button
              type="button"
              onClick={() => handleDismiss()}
              className={`min-h-[44px] sm:min-h-[38px] py-1.5 sm:py-2 px-2.5 sm:px-3 rounded-xl text-xs border transition-colors cursor-pointer ${themeStyles.secondaryBtn}`}
            >
              {localized.secondaryButtonText || t('floatingAnnouncement.closeBtn')}
            </button>
          )}
        </div>

        {config.showDoNotShowAgain && (
          <div className={`mt-2 pt-2 sm:mt-3 sm:pt-2.5 border-t flex items-center justify-center gap-1.5 ${themeStyles.divider}`}>
            <button
              type="button"
              data-testid="floating-dismiss-today-btn"
              onClick={() => handleDismiss(true)}
              className={`inline-flex items-center justify-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer ${themeStyles.dismissText}`}
            >
              <Square className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('floatingAnnouncement.dismissTodayLabel')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default FloatingAnnouncement;
