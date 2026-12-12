import { translateForLanguage } from '../context/LanguageContext';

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
  targetId?: string;       // ID của Giveaway / Store / Utility
  title: string;           // Tên sự kiện (VD: "Giveaway 500 Giftcode VIP Black Myth: Wukong")
  title_en?: string;       // English event title
  subtitle?: string;        // Mô tả ngắn hoặc ưu đãi (VD: "Còn 15 suất quà miễn phí • Hạn chót hôm nay")
  subtitle_en?: string;     // English subtitle
  badgeText?: string;       // Nhãn huy hiệu (VD: "🔴 ĐANG DIỄN RA", "⚡ FLASH SALE", "🎁 QUÀ TẶNG HOT")
  badgeText_en?: string;    // English badge text
  imageUrl?: string;        // Icon / Bìa của tựa game hoặc sản phẩm
  originalPrice?: number;   // Giá gốc nếu có
  discountPrice?: number;   // Giá giảm nếu có
  remainingCodes?: number;  // Số mã còn lại nếu là Giveaway
  ctaText?: string;         // Text nút (VD: "Đến Ngay ➔", "Săn Quà Ngay ➔")
  ctaText_en?: string;      // English spotlight CTA text
  ctaLink?: string;         // Link dẫn tới sự kiện (VD: "#giveaways?gw=gw_123")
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

  // Sự kiện đang diễn ra trên web (Event Spotlight)
  eventSpotlight?: FloatingEventSpotlight;

  // Khung giờ hiển thị trong ngày
  scheduleMode: 'all_day' | 'time_range';
  startTime: string; // VD: "08:00"
  endTime: string;   // VD: "23:00"

  // Nút hành động chính (CTA)
  showCta: boolean;
  ctaText: string;
  ctaText_en?: string;
  ctaLink: string;
  ctaTargetBlank: boolean;

  // Nút phụ / Đóng
  showSecondaryButton: boolean;
  secondaryButtonText: string;
  secondaryButtonText_en?: string;

  // Trải nghiệm & Tần suất
  frequency: FloatingNotificationFrequency;
  delaySeconds: number;        // Số giây trễ sau khi vào trang (0 - 30s)
  autoDismissSeconds: number;  // Tự động đóng sau X giây (0 = không tự đóng)
  theme: FloatingNotificationTheme;
  targetPages: 'all' | 'home_only';

  // Tùy chọn người dùng
  showDoNotShowAgain: boolean;

  updatedAt?: string;
}

export const DEFAULT_FLOATING_NOTIFICATION: FloatingNotificationConfig = {
  enabled: false,
  title: '🛍️ Chào Mừng Đến Với Universal Mall',
  title_en: '🛍️ Welcome to Universal Mall',
  message: 'Sàn thương mại điện tử đa ngành chính hãng. Giao mã tự động tức thì qua SePay, MoMo, Crypto & Alipay.',
  message_en: 'Official multi-industry digital marketplace with instant automated delivery and direct SePay, MoMo, Crypto & Alipay checkout.',
  iconType: 'gift',
  position: 'center_modal',
  eventSpotlight: {
    enabled: false,
    type: 'giveaway',
    title: '🎁 Sự Kiện Giveaway Đang Diễn Ra',
    title_en: '🎁 Live Giveaway Event',
    subtitle: 'Nhanh tay nhận ngay mã quà tặng độc quyền miễn phí',
    subtitle_en: 'Claim limited-edition free giftcodes now',
    badgeText: '🔴 ĐANG DIỄN RA',
    badgeText_en: '🔴 LIVE NOW',
    ctaText: 'Đến Ngay ➔',
    ctaText_en: 'Explore Now ➔',
    ctaLink: '#giveaways',
  },
  scheduleMode: 'all_day',
  startTime: '08:00',
  endTime: '23:00',
  showCta: true,
  ctaText: 'Khám Phá Cửa Hàng',
  ctaText_en: 'Explore Store',
  ctaLink: '/store',
  ctaTargetBlank: false,
  showSecondaryButton: true,
  secondaryButtonText: 'Để sau',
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
  'khám phá cửa hàng': 'Explore Store',
  'khám phá giftcode': 'Explore Giftcodes',
  'xem ngay': 'View Now',
  'đến ngay ➔': 'Go Now ➔',
  'đến ngay': 'Go Now',
  'săn quà ngay ➔': 'Claim Now ➔',
  'đã hiểu & xem giftcode ngay ➔': 'Got It & Browse Giftcodes ➔',
};

const KNOWN_VI_TO_EN_SECONDARY: Record<string, string> = {
  'để sau': 'Later',
  'đóng': 'Close',
  'đóng thông báo': 'Dismiss',
  'bỏ qua': 'Skip',
};

const KNOWN_CTA_KEY_MAP: Record<string, string> = {
  'khám phá cửa hàng': 'floatingAnnouncement.defaultWelcome.ctaExploreStore',
  'explore store': 'floatingAnnouncement.defaultWelcome.ctaExploreStore',
  'khám phá giftcode': 'floatingAnnouncement.defaultWelcome.ctaExploreGiftcodes',
  'explore giftcodes': 'floatingAnnouncement.defaultWelcome.ctaExploreGiftcodes',
  'xem ngay': 'floatingAnnouncement.defaultWelcome.ctaViewNow',
  'view now': 'floatingAnnouncement.defaultWelcome.ctaViewNow',
  'đến ngay ➔': 'floatingAnnouncement.defaultWelcome.ctaGoNowArrow',
  'go now ➔': 'floatingAnnouncement.defaultWelcome.ctaGoNowArrow',
  'explore now ➔': 'floatingAnnouncement.defaultWelcome.ctaGoNowArrow',
  'đến ngay': 'floatingAnnouncement.defaultWelcome.ctaGoNow',
  'go now': 'floatingAnnouncement.defaultWelcome.ctaGoNow',
  'săn quà ngay ➔': 'floatingAnnouncement.defaultWelcome.ctaClaimNowArrow',
  'claim now ➔': 'floatingAnnouncement.defaultWelcome.ctaClaimNowArrow',
  'đã hiểu & xem giftcode ngay ➔': 'floatingAnnouncement.defaultWelcome.ctaGotItGiftcodes',
  'got it & browse giftcodes ➔': 'floatingAnnouncement.defaultWelcome.ctaGotItGiftcodes',
};

const KNOWN_SECONDARY_KEY_MAP: Record<string, string> = {
  'để sau': 'floatingAnnouncement.defaultWelcome.secLater',
  'later': 'floatingAnnouncement.defaultWelcome.secLater',
  'đóng': 'floatingAnnouncement.defaultWelcome.secClose',
  'close': 'floatingAnnouncement.defaultWelcome.secClose',
  'đóng thông báo': 'floatingAnnouncement.defaultWelcome.secDismiss',
  'dismiss': 'floatingAnnouncement.defaultWelcome.secDismiss',
  'bỏ qua': 'floatingAnnouncement.defaultWelcome.secSkip',
  'skip': 'floatingAnnouncement.defaultWelcome.secSkip',
};

const VIET_DIACRITICS_RE = /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

/**
 * Resolves localized display strings for FloatingAnnouncement across all 6 Storefront languages (vi, en, zh, lo, th, ru).
 * - Preserves exact VI config for `vi` and explicit `*_en` overrides for `en`.
 * - Automatically localizes built-in welcome / maintenance / giveaway spotlight templates for `en`, `zh`, `lo`, `th`, `ru`.
 * - Flags custom VI-only announcements (`isSourceFallbackVi: true`) so UI sets `lang="vi"` (WCAG 3.1.2).
 */
export function resolveLocalizedFloatingNotification(
  cfg: FloatingNotificationConfig,
  language: string
): LocalizedFloatingContent {
  const normLang = String(language || 'vi').trim().toLowerCase().split(/[-_]/)[0] || 'vi';

  if (normLang === 'vi') {
    return {
      title: cfg.title,
      message: cfg.message,
      ctaText: cfg.ctaText,
      secondaryButtonText: cfg.secondaryButtonText,
      isSourceFallbackVi: false,
      spotlight: cfg.eventSpotlight
        ? {
            title: cfg.eventSpotlight.title,
            subtitle: cfg.eventSpotlight.subtitle,
            badgeText: cfg.eventSpotlight.badgeText,
            ctaText: cfg.eventSpotlight.ctaText,
          }
        : undefined,
    };
  }

  const rawTitle = String(cfg.title || '').trim();
  const rawMessage = String(cfg.message || '').trim();
  const rawCta = String(cfg.ctaText || '').trim();
  const rawSec = String(cfg.secondaryButtonText || '').trim();
  const explicitTitleEn = String(cfg.title_en || '').trim();
  const explicitMessageEn = String(cfg.message_en || '').trim();
  const explicitCtaEn = String(cfg.ctaText_en || '').trim();
  const explicitSecEn = String(cfg.secondaryButtonText_en || '').trim();

  if (normLang === 'en') {
    let title = explicitTitleEn;
    let message = explicitMessageEn;
    let isSourceFallbackVi = false;

    if (!title) {
      const welcomeMatch = rawTitle.match(/chào\s+mừng\s+đến\s+với\s+(.+)$/i);
      if (welcomeMatch && welcomeMatch[1]) {
        const prefix = rawTitle.startsWith('🎁') ? '🎁 ' : rawTitle.startsWith('🛍️') ? '🛍️ ' : '';
        title = `${prefix}Welcome to ${welcomeMatch[1].trim()}`;
      } else if (/web\s*bảo\s*trì/i.test(rawTitle)) {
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
        /cập nhật hàng ngàn mã quà tặng/i.test(rawMessage) ||
        /sàn thương mại điện tử đa ngành chính hãng/i.test(rawMessage)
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
      KNOWN_VI_TO_EN_CTA[rawCta.toLowerCase()] ||
      (rawCta ? (/^[\x00-\x7F]+$/.test(rawCta) ? rawCta : 'Explore Store') : 'View Now');

    const secondaryButtonText =
      explicitSecEn ||
      KNOWN_VI_TO_EN_SECONDARY[rawSec.toLowerCase()] ||
      (rawSec ? (/^[\x00-\x7F]+$/.test(rawSec) ? rawSec : 'Later') : 'Close');

    const spotlight = cfg.eventSpotlight
      ? {
          title:
            String(cfg.eventSpotlight.title_en || '').trim() ||
            (/sự kiện giveaway đang diễn ra/i.test(cfg.eventSpotlight.title || '')
              ? '🎁 Live Giveaway Event'
              : cfg.eventSpotlight.title),
          subtitle:
            String(cfg.eventSpotlight.subtitle_en || '').trim() ||
            (/nhanh tay nhận ngay mã quà tặng/i.test(cfg.eventSpotlight.subtitle || '')
              ? 'Claim exclusive free giftcodes while stock lasts'
              : cfg.eventSpotlight.subtitle),
          badgeText:
            String(cfg.eventSpotlight.badgeText_en || '').trim() ||
            (/đang diễn ra/i.test(cfg.eventSpotlight.badgeText || '') ? '🔴 LIVE NOW' : cfg.eventSpotlight.badgeText),
          ctaText:
            String(cfg.eventSpotlight.ctaText_en || '').trim() ||
            KNOWN_VI_TO_EN_CTA[String(cfg.eventSpotlight.ctaText || '').trim().toLowerCase()] ||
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

  const welcomeMatchVi = rawTitle.match(/chào\s+mừng\s+đến\s+với\s+(.+)$/i);
  const welcomeMatchEn = explicitTitleEn.match(/welcome\s+to\s+(.+)$/i);
  if (welcomeMatchVi && welcomeMatchVi[1]) {
    const prefix = rawTitle.startsWith('🎁') ? '🎁 ' : rawTitle.startsWith('🛍️') ? '🛍️ ' : '';
    title = `${prefix}${translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.title', {
      siteName: welcomeMatchVi[1].trim(),
    })}`;
  } else if (welcomeMatchEn && welcomeMatchEn[1]) {
    const prefix = explicitTitleEn.startsWith('🎁') ? '🎁 ' : explicitTitleEn.startsWith('🛍️') ? '🛍️ ' : '';
    title = `${prefix}${translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.title', {
      siteName: welcomeMatchEn[1].trim(),
    })}`;
  } else if (/web\s*bảo\s*trì/i.test(rawTitle) || /scheduled maintenance notice/i.test(explicitTitleEn)) {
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
    /cập nhật hàng ngàn mã quà tặng/i.test(rawMessage) ||
    /sàn thương mại điện tử đa ngành chính hãng/i.test(rawMessage) ||
    /official multi-industry marketplace/i.test(explicitMessageEn) ||
    /discover verified digital deals/i.test(explicitMessageEn);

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

  const ctaKey = KNOWN_CTA_KEY_MAP[rawCta.toLowerCase()] || KNOWN_CTA_KEY_MAP[explicitCtaEn.toLowerCase()];
  const ctaText = ctaKey
    ? translateForLanguage(normLang, ctaKey)
    : explicitCtaEn ||
      (rawCta
        ? /^[\x00-\x7F]+$/.test(rawCta)
          ? rawCta
          : translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.ctaExploreStore')
        : translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.ctaViewNow'));

  const secKey = KNOWN_SECONDARY_KEY_MAP[rawSec.toLowerCase()] || KNOWN_SECONDARY_KEY_MAP[explicitSecEn.toLowerCase()];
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
        const spTitleEn = String(sp.title_en || '').trim();
        const spSub = String(sp.subtitle || '').trim();
        const spSubEn = String(sp.subtitle_en || '').trim();
        const spBadge = String(sp.badgeText || '').trim();
        const spBadgeEn = String(sp.badgeText_en || '').trim();
        const spCta = String(sp.ctaText || '').trim();
        const spCtaEn = String(sp.ctaText_en || '').trim();
        const spCtaKey = KNOWN_CTA_KEY_MAP[spCta.toLowerCase()] || KNOWN_CTA_KEY_MAP[spCtaEn.toLowerCase()];
        return {
          title:
            /sự kiện giveaway đang diễn ra/i.test(spTitle) || /live giveaway event/i.test(spTitleEn)
              ? translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.spotlightLiveTitle')
              : spTitleEn || spTitle,
          subtitle:
            /nhanh tay nhận ngay mã quà tặng/i.test(spSub) || /claim .*free giftcodes/i.test(spSubEn)
              ? translateForLanguage(normLang, 'floatingAnnouncement.defaultWelcome.spotlightClaimSubtitle')
              : spSubEn || sp.subtitle,
          badgeText:
            /đang diễn ra/i.test(spBadge) || /live now/i.test(spBadgeEn)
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
  title: 'Web bảo trì',
  message: `Hệ thống cơ sở dữ liệu máy chủ đang trong quá trình bảo trì và nâng cấp định kỳ.

❌ **NHỮNG VIỆC TẠM THỜI CHƯA THỂ LÀM:**
• Đăng ký tài khoản mới & Đăng nhập thành viên
• Nạp tiền tự động vào ví (cổng SePay QR)
• Mua hàng / Mua máy ảo VS Phone trừ tiền ví
• Giật mã Giveaway miễn phí

✅ **NHỮNG VIỆC VẪN LÀM ĐƯỢC 100% BÌNH THƯỜNG:**
• Tra cứu & Sao chép hơn 10.700+ mã Giftcode của 627 tựa game (miễn phí 100%)
• Tìm kiếm, lọc thể loại game không dấu / có dấu siêu tốc
• Đọc toàn bộ 94 bài viết tin tức & cẩm nang tân thủ chuẩn SEO
• Xem bảng giá & chi tiết cấu hình dịch vụ máy ảo

⏰ *Toàn bộ tính năng giao dịch sẽ tự động mở lại ngay sau khi hoàn tất bảo trì. Cảm ơn sự đồng hành của quý khách!*`,
  iconType: 'shield',
  position: 'center_modal',
  scheduleMode: 'all_day',
  startTime: '00:00',
  endTime: '23:59',
  showCta: true,
  ctaText: 'Đã Hiểu & Xem Giftcode Ngay ➔',
  ctaLink: '#game-catalog-section',
  ctaTargetBlank: false,
  showSecondaryButton: true,
  secondaryButtonText: 'Đóng thông báo',
  frequency: 'always',
  delaySeconds: 1,
  autoDismissSeconds: 0,
  theme: 'crimson',
  targetPages: 'all',
  showDoNotShowAgain: true,
  updatedAt: new Date().toISOString(),
};
