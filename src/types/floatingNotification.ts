import { translateForLanguage } from '../context/LanguageContext';
import { normalizeAsciiLower, stripVietnameseDiacritics } from '../utils/asciiNormalize';

export type FloatingNotificationPosition =
  | 'center_modal'
  | 'bottom_right'
  | 'bottom_left'
  | 'top_bar'
  | 'bottom_bar';

export type FloatingNotificationFrequency =
  | 'always'
  | 'once_session'
  | 'once_day';

export type FloatingNotificationTheme =
  | 'cyber'
  | 'gold'
  | 'emerald'
  | 'crimson';

export type FloatingNotificationIconType =
  | 'gift'
  | 'bell'
  | 'flame'
  | 'sparkles'
  | 'star'
  | 'shield'
  | 'custom';

export type EventSpotlightType = 'giveaway' | 'store_discount' | 'utility_hot' | 'news_code' | 'custom';

export interface FloatingEventSpotlight {
  enabled: boolean;
  type: EventSpotlightType;
  targetId?: string;       // Giveaway / Store / Utility ID
  title: string;           // Event title (e.g. "Giveaway 500 VIP Giftcodes")
  title_en?: string;       // English event title
  subtitle?: string;       // Short description or promo highlight
  subtitle_en?: string;    // English subtitle
  badgeText?: string;      // Badge label (e.g. "LIVE NOW", "FLASH SALE", "HOT REWARD")
  badgeText_en?: string;   // English badge text
  imageUrl?: string;       // Product or event icon / cover image
  originalPrice?: number;  // Original price if applicable
  discountPrice?: number;  // Discounted price if applicable
  remainingCodes?: number; // Remaining codes for Giveaway spotlights
  ctaText?: string;        // Button text (e.g. "Explore Now", "Claim Now")
  ctaText_en?: string;     // English spotlight CTA text
  ctaLink?: string;        // Target link (e.g. "#giveaways?gw=gw_123")
}

export interface FloatingNotificationConfig {
  id?: string;
  enabled: boolean;
  title: string;
  title_en?: string;
  message: string;
  message_en?: string;
  iconType: FloatingNotificationIconType;
  customIconUrl?: string;
  position: FloatingNotificationPosition;

  // Active site event spotlight
  eventSpotlight?: FloatingEventSpotlight;

  // Daily display schedule window
  scheduleMode: 'all_day' | 'time_range';
  startTime: string; // e.g. "08:00"
  endTime: string;   // e.g. "23:00"

  // Primary call-to-action button (CTA)
  showCta: boolean;
  ctaText: string;
  ctaText_en?: string;
  ctaLink: string;
  ctaTargetBlank: boolean;

  // Secondary / dismiss button
  showSecondaryButton: boolean;
  secondaryButtonText: string;
  secondaryButtonText_en?: string;

  // Display experience & frequency
  frequency: FloatingNotificationFrequency;
  delaySeconds: number;        // Delay in seconds after page load (0 - 30s)
  autoDismissSeconds: number;  // Auto-dismiss after X seconds (0 = manual close)
  theme: FloatingNotificationTheme;
  targetPages: 'all' | 'home_only';

  // User preference option
  showDoNotShowAgain: boolean;

  updatedAt?: string;
}

export const DEFAULT_FLOATING_NOTIFICATION: FloatingNotificationConfig = {
  enabled: false,
  title: '🛍️ Welcome to Universal Mall',
  title_en: '🛍️ Welcome to Universal Mall',
  message: 'Official multi-industry digital marketplace with instant automated delivery and direct SePay, MoMo, Crypto & Alipay checkout.',
  message_en: 'Official multi-industry digital marketplace with instant automated delivery and direct SePay, MoMo, Crypto & Alipay checkout.',
  iconType: 'gift',
  position: 'center_modal',
  eventSpotlight: {
    enabled: false,
    type: 'giveaway',
    title: '🎁 Live Giveaway Event',
    title_en: '🎁 Live Giveaway Event',
    subtitle: 'Claim limited-edition free giftcodes now',
    subtitle_en: 'Claim limited-edition free giftcodes now',
    badgeText: '🔴 LIVE NOW',
    badgeText_en: '🔴 LIVE NOW',
    ctaText: 'Explore Now ➔',
    ctaText_en: 'Explore Now ➔',
    ctaLink: '#giveaways',
  },
  scheduleMode: 'all_day',
  startTime: '08:00',
  endTime: '23:00',
  showCta: true,
  ctaText: 'Explore Store',
  ctaText_en: 'Explore Store',
  ctaLink: '/store',
  ctaTargetBlank: false,
  showSecondaryButton: true,
  secondaryButtonText: 'Later',
  secondaryButtonText_en: 'Later',
  frequency: 'once_session',
  delaySeconds: 2,
  autoDismissSeconds: 0,
  theme: 'cyber',
  targetPages: 'all',
  showDoNotShowAgain: true,
  updatedAt: new Date().toISOString(),
};

export interface LocalizedFloatingContent {
  title: string;
  message: string;
  ctaText: string;
  secondaryButtonText: string;
  isSourceFallbackVi: boolean;
  spotlight?: {
    title: string;
    subtitle?: string;
    badgeText?: string;
    ctaText?: string;
  };
}

const KNOWN_VI_TO_EN_CTA: Record<string, string> = {
  'kham pha cua hang': 'Explore Store',
  'kham pha giftcode': 'Explore Giftcodes',
  'xem ngay': 'View Now',
  'den ngay \u2794': 'Go Now \u2794',
  'den ngay': 'Go Now',
  'san qua ngay \u2794': 'Claim Now \u2794',
  'da hieu & xem giftcode ngay \u2794': 'Got It & Browse Giftcodes \u2794',
};

const KNOWN_VI_TO_EN_SECONDARY: Record<string, string> = {
  'de sau': 'Later',
  'dong': 'Close',
  'dong thong bao': 'Dismiss',
  'bo qua': 'Skip',
};

const KNOWN_CTA_KEY_MAP: Record<string, string> = {
  'kham pha cua hang': 'floatingAnnouncement.defaultWelcome.ctaExploreStore',
  'explore store': 'floatingAnnouncement.defaultWelcome.ctaExploreStore',
  'kham pha giftcode': 'floatingAnnouncement.defaultWelcome.ctaExploreGiftcodes',
  'explore giftcodes': 'floatingAnnouncement.defaultWelcome.ctaExploreGiftcodes',
  'xem ngay': 'floatingAnnouncement.defaultWelcome.ctaViewNow',
  'view now': 'floatingAnnouncement.defaultWelcome.ctaViewNow',
  'den ngay \u2794': 'floatingAnnouncement.defaultWelcome.ctaGoNowArrow',
  'go now \u2794': 'floatingAnnouncement.defaultWelcome.ctaGoNowArrow',
  'explore now \u2794': 'floatingAnnouncement.defaultWelcome.ctaGoNowArrow',
  'den ngay': 'floatingAnnouncement.defaultWelcome.ctaGoNow',
  'go now': 'floatingAnnouncement.defaultWelcome.ctaGoNow',
  'san qua ngay \u2794': 'floatingAnnouncement.defaultWelcome.ctaClaimNowArrow',
  'claim now \u2794': 'floatingAnnouncement.defaultWelcome.ctaClaimNowArrow',
  'da hieu & xem giftcode ngay \u2794': 'floatingAnnouncement.defaultWelcome.ctaGotItGiftcodes',
  'got it & browse giftcodes \u2794': 'floatingAnnouncement.defaultWelcome.ctaGotItGiftcodes',
};

const KNOWN_SECONDARY_KEY_MAP: Record<string, string> = {
  'de sau': 'floatingAnnouncement.defaultWelcome.secLater',
  'later': 'floatingAnnouncement.defaultWelcome.secLater',
  'dong': 'floatingAnnouncement.defaultWelcome.secClose',
  'close': 'floatingAnnouncement.defaultWelcome.secClose',
  'dong thong bao': 'floatingAnnouncement.defaultWelcome.secDismiss',
  'dismiss': 'floatingAnnouncement.defaultWelcome.secDismiss',
  'bo qua': 'floatingAnnouncement.defaultWelcome.secSkip',
  'skip': 'floatingAnnouncement.defaultWelcome.secSkip',
};

const VIET_DIACRITICS_RE =
  /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/;

/**
 * Resolves localized display strings for FloatingAnnouncement across all 6 Storefront languages (vi, en, zh, lo, th, ru).
 * - Preserves custom VI config for `vi` (while localizing built-in EN defaults into VI via locale packs) and explicit `*_en` overrides for `en`.
 * - Automatically localizes built-in welcome / maintenance / giveaway spotlight templates for `vi`, `en`, `zh`, `lo`, `th`, `ru`.
 * - Flags custom VI-only announcements (`isSourceFallbackVi: true`) so UI sets `lang="vi"` (WCAG 3.1.2).
 */
export function resolveLocalizedFloatingNotification(
  cfg: FloatingNotificationConfig,
  language: string
): LocalizedFloatingContent {
  const normLang = String(language || 'vi').trim().toLowerCase().split(/[-_]/)[0] || 'vi';
  const rawTitle = String(cfg.title || '').trim();
  const rawMessage = String(cfg.message || '').trim();
  const rawCta = String(cfg.ctaText || '').trim();
  const rawSec = String(cfg.secondaryButtonText || '').trim();
  const rawTitleAscii = stripVietnameseDiacritics(rawTitle);
  const rawMessageAscii = stripVietnameseDiacritics(rawMessage);
  const rawCtaAscii = normalizeAsciiLower(rawCta);
  const rawSecAscii = normalizeAsciiLower(rawSec);
  const explicitTitleEn = String(cfg.title_en || '').trim();
  const explicitMessageEn = String(cfg.message_en || '').trim();
  const explicitCtaEn = String(cfg.ctaText_en || '').trim();
  const explicitSecEn = String(cfg.secondaryButtonText_en || '').trim();

  if (normLang === 'vi') {
    const welcomeEnMatch = rawTitle.match(/welcome\s+to\s+(.+)$/i);
    const title = welcomeEnMatch && welcomeEnMatch[1]
      ? `${rawTitle.startsWith('🎁') ? '🎁 ' : rawTitle.startsWith('🛍️') ? '🛍️ ' : ''}${translateForLanguage('vi', 'floatingAnnouncement.defaultWelcome.title', {
          siteName: welcomeEnMatch[1].trim(),
        })}`
      : /scheduled maintenance notice/i.test(rawTitle)
        ? translateForLanguage('vi', 'floatingAnnouncement.defaultWelcome.maintenanceTitle')
        : cfg.title;

    const isDefaultEnMessage =
      /official multi-industry.*marketplace/i.test(rawMessage) ||
      /discover verified digital deals/i.test(rawMessage);
    const message = isDefaultEnMessage
      ? translateForLanguage('vi', 'floatingAnnouncement.defaultWelcome.message')
      : cfg.message;

    const ctaKey = !VIET_DIACRITICS_RE.test(rawCta) ? KNOWN_CTA_KEY_MAP[rawCtaAscii] : undefined;
    const ctaText = ctaKey ? translateForLanguage('vi', ctaKey) : cfg.ctaText;

    const secKey = !VIET_DIACRITICS_RE.test(rawSec) ? KNOWN_SECONDARY_KEY_MAP[rawSecAscii] : undefined;
    const secondaryButtonText = secKey ? translateForLanguage('vi', secKey) : cfg.secondaryButtonText;

    return {
      title,
      message,
      ctaText,
      secondaryButtonText,
      isSourceFallbackVi: false,
      spotlight: cfg.eventSpotlight
        ? (() => {
            const sp = cfg.eventSpotlight;
            const spCtaRaw = String(sp.ctaText || '').trim();
            const spCtaKey = !VIET_DIACRITICS_RE.test(spCtaRaw)
              ? KNOWN_CTA_KEY_MAP[normalizeAsciiLower(spCtaRaw)]
              : undefined;
            return {
              title: /live giveaway event/i.test(sp.title || '')
                ? translateForLanguage('vi', 'floatingAnnouncement.defaultWelcome.spotlightLiveTitle')
                : sp.title,
              subtitle: /claim .*free giftcodes/i.test(sp.subtitle || '')
                ? translateForLanguage('vi', 'floatingAnnouncement.defaultWelcome.spotlightClaimSubtitle')
                : sp.subtitle,
              badgeText: /live now/i.test(sp.badgeText || '')
                ? translateForLanguage('vi', 'floatingAnnouncement.defaultWelcome.spotlightLiveBadge')
                : sp.badgeText,
              ctaText: spCtaKey ? translateForLanguage('vi', spCtaKey) : sp.ctaText,
            };
          })()
        : undefined,
    };
  }

  if (normLang === 'en') {
    let title = explicitTitleEn;
    let message = explicitMessageEn;
    let isSourceFallbackVi = false;

    if (!title) {
      const welcomeMatch = rawTitleAscii.match(/chao\s+mung\s+den\s+voi\s+(.+)$/i);
      if (welcomeMatch && welcomeMatch[1]) {
        const prefix = rawTitle.startsWith('🎁') ? '🎁 ' : rawTitle.startsWith('🛍️') ? '🛍️ ' : '';
        title = `${prefix}Welcome to ${welcomeMatch[1].trim()}`;
      } else if (/web\s*bao\s*tri/i.test(rawTitleAscii)) {
        title = 'Scheduled Maintenance Notice';
      } else {
        title = rawTitle;
        if (VIET_DIACRITICS_RE.test(rawTitle)) {
          isSourceFallbackVi = true;
        }
      }
    }

    if (!message) {
      if (
        /cap nhat hang ngan ma qua tang/i.test(rawMessageAscii) ||
        /san thuong mai dien tu da nganh chinh hang/i.test(rawMessageAscii)
      ) {
        message =
          'Discover verified digital deals, instant automated delivery, and direct SePay, MoMo, Crypto & Alipay checkout every day.';
      } else {
        message = rawMessage;
        if (VIET_DIACRITICS_RE.test(rawMessage)) {
          isSourceFallbackVi = true;
        }
      }
    }

    const ctaText =
      explicitCtaEn ||
      KNOWN_VI_TO_EN_CTA[rawCtaAscii] ||
      (rawCta ? (/^[\x00-\x7F]+$/.test(rawCta) ? rawCta : 'Explore Store') : 'View Now');

    const secondaryButtonText =
      explicitSecEn ||
      KNOWN_VI_TO_EN_SECONDARY[rawSecAscii] ||
      (rawSec ? (/^[\x00-\x7F]+$/.test(rawSec) ? rawSec : 'Later') : 'Close');

    const spotlight = cfg.eventSpotlight
      ? {
          title:
            String(cfg.eventSpotlight.title_en || '').trim() ||
            (/su kien giveaway dang dien ra/i.test(stripVietnameseDiacritics(cfg.eventSpotlight.title || ''))
              ? '🎁 Live Giveaway Event'
              : cfg.eventSpotlight.title),
          subtitle:
            String(cfg.eventSpotlight.subtitle_en || '').trim() ||
            (/nhanh tay nhan ngay ma qua tang/i.test(stripVietnameseDiacritics(cfg.eventSpotlight.subtitle || ''))
              ? 'Claim exclusive free giftcodes while stock lasts'
              : cfg.eventSpotlight.subtitle),
          badgeText:
            String(cfg.eventSpotlight.badgeText_en || '').trim() ||
            (/dang dien ra/i.test(stripVietnameseDiacritics(cfg.eventSpotlight.badgeText || ''))
              ? '🔴 LIVE NOW'
              : cfg.eventSpotlight.badgeText),
          ctaText:
            String(cfg.eventSpotlight.ctaText_en || '').trim() ||
            KNOWN_VI_TO_EN_CTA[normalizeAsciiLower(cfg.eventSpotlight.ctaText || '')] ||
            cfg.eventSpotlight.ctaText,
        }
      : undefined;

    return {
      title,
      message,
      ctaText,
      secondaryButtonText,
      isSourceFallbackVi,
      spotlight,
    };
  }

  // Additional Storefront locales (zh, lo, th, ru): localize built-in templates via locale dictionaries;
  // for custom admin notices, prefer explicit EN copy or mark VI-only fallback with `isSourceFallbackVi: true`.
  let title = '';
  let message = '';
  let isSourceFallbackVi = false;

  const welcomeMatchVi = rawTitleAscii.match(/chao\s+mung\s+den\s+voi\s+(.+)$/i);
  const welcomeMatchEn = (explicitTitleEn || rawTitle).match(/welcome\s+to\s+(.+)$/i);
  if (welcomeMatchVi && welcomeMatchVi[1]) {
    const prefix = rawTitle.startsWith('🎁') ? '🎁 ' : rawTitle.startsWith('🛍️') ? '🛍️ ' : '';
    title = `${prefix}${translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.title', {
      siteName: welcomeMatchVi[1].trim(),
    })}`;
  } else if (welcomeMatchEn && welcomeMatchEn[1]) {
    const sourceWelcome = explicitTitleEn || rawTitle;
    const prefix = sourceWelcome.startsWith('🎁') ? '🎁 ' : sourceWelcome.startsWith('🛍️') ? '🛍️ ' : '';
    title = `${prefix}${translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.title', {
      siteName: welcomeMatchEn[1].trim(),
    })}`;
  } else if (/web\s*bao\s*tri/i.test(rawTitleAscii) || /scheduled maintenance notice/i.test(explicitTitleEn || rawTitle)) {
    title = translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.maintenanceTitle');
  } else if (explicitTitleEn) {
    title = explicitTitleEn;
  } else {
    title = rawTitle;
    if (VIET_DIACRITICS_RE.test(rawTitle)) {
      isSourceFallbackVi = true;
    }
  }

  const isDefaultWelcomeMessage =
    /cap nhat hang ngan ma qua tang/i.test(rawMessageAscii) ||
    /san thuong mai dien tu da nganh chinh hang/i.test(rawMessageAscii) ||
    /official multi-industry.*marketplace/i.test(explicitMessageEn || rawMessage) ||
    /discover verified digital deals/i.test(explicitMessageEn || rawMessage);

  if (isDefaultWelcomeMessage) {
    message = translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.message');
  } else if (explicitMessageEn) {
    message = explicitMessageEn;
  } else {
    message = rawMessage;
    if (VIET_DIACRITICS_RE.test(rawMessage)) {
      isSourceFallbackVi = true;
    }
  }

  const ctaKey = KNOWN_CTA_KEY_MAP[rawCtaAscii] || KNOWN_CTA_KEY_MAP[normalizeAsciiLower(explicitCtaEn)];
  const ctaText = ctaKey
    ? translateForLanguage(normLang, ctaKey)
    : explicitCtaEn ||
      (rawCta
        ? /^[\x00-\x7F]+$/.test(rawCta)
          ? rawCta
          : translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.ctaExploreStore')
        : translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.ctaViewNow'));

  const secKey = KNOWN_SECONDARY_KEY_MAP[rawSecAscii] || KNOWN_SECONDARY_KEY_MAP[normalizeAsciiLower(explicitSecEn)];
  const secondaryButtonText = secKey
    ? translateForLanguage(normLang, secKey)
    : explicitSecEn ||
      (rawSec
        ? /^[\x00-\x7F]+$/.test(rawSec)
          ? rawSec
          : translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.secLater')
        : translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.secClose'));

  const spotlight = cfg.eventSpotlight
    ? (() => {
        const sp = cfg.eventSpotlight;
        const spTitle = String(sp.title || '').trim();
        const spTitleAscii = stripVietnameseDiacritics(spTitle);
        const spTitleEn = String(sp.title_en || '').trim();
        const spSub = String(sp.subtitle || '').trim();
        const spSubAscii = stripVietnameseDiacritics(spSub);
        const spSubEn = String(sp.subtitle_en || '').trim();
        const spBadge = String(sp.badgeText || '').trim();
        const spBadgeAscii = stripVietnameseDiacritics(spBadge);
        const spBadgeEn = String(sp.badgeText_en || '').trim();
        const spCta = String(sp.ctaText || '').trim();
        const spCtaEn = String(sp.ctaText_en || '').trim();
        const spCtaKey = KNOWN_CTA_KEY_MAP[normalizeAsciiLower(spCta)] || KNOWN_CTA_KEY_MAP[normalizeAsciiLower(spCtaEn)];
        return {
          title:
            /su kien giveaway dang dien ra/i.test(spTitleAscii) || /live giveaway event/i.test(spTitleEn || spTitle)
              ? translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.spotlightLiveTitle')
              : spTitleEn || spTitle,
          subtitle:
            /nhanh tay nhan ngay ma qua tang/i.test(spSubAscii) || /claim .*free giftcodes/i.test(spSubEn || spSub)
              ? translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.spotlightClaimSubtitle')
              : spSubEn || sp.subtitle,
          badgeText:
            /dang dien ra/i.test(spBadgeAscii) || /live now/i.test(spBadgeEn || spBadge)
              ? translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.spotlightLiveBadge')
              : spBadgeEn || sp.badgeText,
          ctaText: spCtaKey ? translateForLanguage(normLang, spCtaKey) : spCtaEn || sp.ctaText,
        };
      })()
    : undefined;

  return {
    title,
    message,
    ctaText,
    secondaryButtonText,
    isSourceFallbackVi,
    spotlight,
  };
}

export const MAINTENANCE_FLOATING_NOTIFICATION: FloatingNotificationConfig = {
  enabled: true,
  title: 'Scheduled Maintenance Notice',
  title_en: 'Scheduled Maintenance Notice',
  message: `The server database is currently undergoing scheduled maintenance and upgrades.

❌ **TEMPORARILY UNAVAILABLE:**
• New account registration & member sign-in
• Automated wallet top-ups (SePay QR gateway)
• Store purchases / VS Phone orders using wallet balance
• Free Giveaway code claims

✅ **STILL 100% AVAILABLE:**
• Browse the public product catalog and pricing details
• Fast search and category filtering across the marketplace
• Read public store guides and policy documentation
• Review service specifications and package comparisons

⏰ *All transaction features will automatically resume once maintenance completes. Thank you for your patience!*`,
  iconType: 'shield',
  position: 'center_modal',
  scheduleMode: 'all_day',
  startTime: '00:00',
  endTime: '23:59',
  showCta: true,
  ctaText: 'Got It & Browse Giftcodes ➔',
  ctaText_en: 'Got It & Browse Giftcodes ➔',
  ctaLink: '#game-catalog-section',
  ctaTargetBlank: false,
  showSecondaryButton: true,
  secondaryButtonText: 'Dismiss',
  secondaryButtonText_en: 'Dismiss',
  frequency: 'always',
  delaySeconds: 1,
  autoDismissSeconds: 0,
  theme: 'crimson',
  targetPages: 'all',
  showDoNotShowAgain: true,
  updatedAt: new Date().toISOString(),
};
