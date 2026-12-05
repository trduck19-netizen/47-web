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
  message: 'Sàn thương mại điện tử đa ngành chính hãng. Giao mã tự động tức thì và bảo chứng Ví Core minh bạch.',
  message_en: 'Official multi-industry marketplace with instant automated code delivery and transparent Core Wallet escrow.',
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

/**
 * Resolves bilingual display strings for FloatingAnnouncement.
 * - Uses explicit `*_en` fields when configured in Admin.
 * - Automatically localizes legacy built-in Vietnamese welcome templates on `/en/*`.
 * - Flags custom VI-only announcements (`isSourceFallbackVi: true`) so UI sets `lang="vi"` (WCAG 3.1.2).
 */
export function resolveLocalizedFloatingNotification(
  cfg: FloatingNotificationConfig,
  language: string
): LocalizedFloatingContent {
  if (language !== 'en') {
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

  let title = String(cfg.title_en || '').trim();
  let message = String(cfg.message_en || '').trim();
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
      if (/[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(rawTitle)) {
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
        'Discover verified digital deals, instant automated code delivery, and transparent Core Wallet escrow every day.';
    } else {
      message = rawMessage;
      if (/[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(rawMessage)) {
        isSourceFallbackVi = true;
      }
    }
  }

  const ctaText =
    String(cfg.ctaText_en || '').trim() ||
    KNOWN_VI_TO_EN_CTA[rawCta.toLowerCase()] ||
    (rawCta ? (/^[\x00-\x7F]+$/.test(rawCta) ? rawCta : 'Explore Store') : 'View Now');

  const secondaryButtonText =
    String(cfg.secondaryButtonText_en || '').trim() ||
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
