import fallbackGiveawaysData from '../../src/data/giveaways.json';
import fallbackGamesData from '../data/compact_games_fallback.json';
import type { Env } from './route_types';
import { isLegacyGamePortalEnabled } from '../services/legacy_gate_service';
import { getSellerPortalSsrMeta, getStorefrontSsrMeta } from '../services/ssr_i18n_service';

export interface PinnedLegalSeoTitles {
  termsVi: string;
  termsEn: string;
  sellerRulesVi: string;
  sellerRulesEn: string;
  supportVi: string;
  supportEn: string;
  privacyVi: string;
  privacyEn: string;
}

export interface StorefrontPathOverride {
  canonicalStorePath: string;
  isViStore: boolean;
  rawStoreSlug: string;
}

export interface SeoPageMetaResult {
  title: string;
  description: string;
  canonicalPath: string;
  ogImage: string;
  extraLdJson?: any;
}

export interface SeoResolveParams {
  request: Request;
  env: Env;
  pathname: string;
  origin: string;
  brand: {
    brandName: string;
    shortName: string;
    coreUnitName: string;
    sellerPortalName: string;
    taglineVi: string;
    taglineEn: string;
    logoUrl?: string;
    telegramUrl?: string;
    zaloUrl?: string;
    supportHotline?: string;
  };
  targetHtmlLang: string;
  targetBcp47: string;
  isViPath: boolean;
  isEnglishPath: boolean;
  isNonViPath: boolean;
  pinnedTitles: PinnedLegalSeoTitles;
  storefrontPathOverride?: StorefrontPathOverride;
}

/**
 * Resolves dynamic D1 entity metadata and Schema.org JSON-LD payloads for SSR HTML routes.
 */
export async function resolveSeoEntityMetadata(params: SeoResolveParams): Promise<SeoPageMetaResult | null> {
  const {
    request,
    env,
    pathname,
    origin,
    brand,
    targetHtmlLang,
    targetBcp47,
    isViPath,
    isEnglishPath,
    isNonViPath,
    pinnedTitles,
    storefrontPathOverride,
  } = params;

  const url = new URL(request.url);
  const brandName = brand.brandName;
  const shortName = brand.shortName;
  const coreUnit = brand.coreUnitName;

  const newsRouteMatch = pathname.match(/^(?:\/(vi|en|zh|th|lo|ru))?\/(?:news|tin-tuc)(?:\/(.*))?$/i);
  if (newsRouteMatch) {
    const newsLangPrefix = newsRouteMatch[1] ? `/${newsRouteMatch[1].toLowerCase()}` : '';
    const isTinTucPath = /^\/(?:(?:vi|en|zh|th|lo|ru)\/)?tin-tuc(?:\/|$)/i.test(pathname);
    const newsBaseRoute = `${newsLangPrefix}/${isTinTucPath ? 'tin-tuc' : 'news'}`;
    const newsSlug = String(newsRouteMatch[2] || '').replace(/\/+$/, '').trim().toLowerCase();
    let article: any = null;
    if (newsSlug && env.DB) {
      try {
        const stmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_news_articles_v1' LIMIT 1");
        const row: any = await stmt.first();
        const delStmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_deleted_news_articles_v1' LIMIT 1");
        const delRow: any = await delStmt.first();
        const delSet = new Set(delRow?.value ? JSON.parse(delRow.value) : []);

        if (row?.value) {
          const list = JSON.parse(row.value);
          const found = list.find((a: any) => a.slug?.toLowerCase() === newsSlug || a.id?.toLowerCase() === newsSlug);
          if (found && !delSet.has(found.id) && !delSet.has(found.slug)) {
            article = found;
          }
        }
      } catch {}
    }

    if (article) {
      const slugOrId = article.slug || article.id;
      const canonicalNewsPath = `${newsBaseRoute}/${slugOrId}`;
      const title = `${article.title} | ${brandName}`;
      const description = article.summary || article.content?.slice(0, 160) || 'Tin tức sản phẩm số, công nghệ và sự kiện ưu đãi mới nhất.';
      const thumb = (article.cover_url && article.cover_url.trim()) || article.thumbnail_url || (article.game_slug ? `/game_icons/${article.game_slug}-thumb.webp` : '/og-image-thumb.webp');
      const artCover = thumb.startsWith('http') ? thumb : `${origin}${thumb.startsWith('/') ? thumb : `/${thumb}`}`;

      const newsSchema = [
        {
          "@context": "https://schema.org",
          "@type": "NewsArticle",
          "headline": article.title,
          "description": description,
          "image": [artCover],
          "datePublished": article.published_at || article.created_at || "2026-10-13T00:00:00.000Z",
          "dateModified": article.updated_at || article.published_at || article.created_at || "2026-10-13T00:00:00.000Z",
          "author": {
            "@type": "Person",
            "name": article.author || `Ban Biên Tập ${brandName}`
          },
          "publisher": {
            "@type": "Organization",
            "name": brandName,
            "logo": {
              "@type": "ImageObject",
              "url": `${origin}/logo.webp`
            }
          },
          "mainEntityOfPage": {
            "@type": "WebPage",
            "@id": `${origin}${canonicalNewsPath}`
          }
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": isViPath || isTinTucPath ? "Trang chủ" : "Home", "item": `${origin}${newsLangPrefix || '/'}` },
            { "@type": "ListItem", "position": 2, "name": isViPath || isTinTucPath ? "Tin tức" : "News", "item": `${origin}${newsBaseRoute}` },
            { "@type": "ListItem", "position": 3, "name": article.title, "item": `${origin}${canonicalNewsPath}` }
          ]
        }
      ];

      return { title, description, canonicalPath: canonicalNewsPath, ogImage: thumb, extraLdJson: newsSchema };
    }
    const isViNews = newsLangPrefix === '/vi' || isTinTucPath;
    const title = isViNews
      ? `Tin Tức Sản Phẩm Số & Sự Kiện Ưu Đãi Mới Nhất 2026 | ${brandName}`
      : `Digital Goods News & Giftcode Events 2026 | ${brandName}`;
    const description = isViNews
      ? `Cập nhật tin tức sản phẩm số, phần mềm AI, giftcode và sự kiện ưu đãi mới nhất tại ${brandName}.`
      : `Latest digital marketplace news, software launches, reward events, and verified giftcodes updated daily on ${brandName}.`;
    const newsListSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": isViNews ? "Trang chủ" : "Home", "item": `${origin}${newsLangPrefix || '/'}` },
          { "@type": "ListItem", "position": 2, "name": isViNews ? "Tin tức" : "News", "item": `${origin}${newsBaseRoute}` }
        ]
      }
    ];
    return { title, description, canonicalPath: newsBaseRoute, ogImage: '/og-image.jpg', extraLdJson: newsListSchema };
  }

  if (
    pathname === '/su-kien' ||
    pathname.startsWith('/su-kien/') ||
    pathname === '/events' ||
    pathname.startsWith('/events/')
  ) {
    const title = `Sự Kiện Game & Lịch Khởi Tranh Mới Nhất 2026 | ${brandName}`;
    const description = 'Tổng hợp sự kiện game mobile, giải đấu, lịch khởi tranh và quà tặng chính thức từ Fanpage, Group, Web game 2026.';
    const eventsListSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Sự Kiện Game", "item": `${origin}/su-kien` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/su-kien', ogImage: '/og-image.jpg', extraLdJson: eventsListSchema };
  }

  if (pathname === '/telegram' || pathname.startsWith('/telegram/')) {
    const title = `Cộng Đồng Telegram & Nhận Giftcode Tự Động | ${brandName}`;
    const description = `Tham gia nhóm Telegram ${brandName} để nhận Giftcode mới nhất, sự kiện hot và theo dõi mã quà tặng tự động.`;
    const telegramSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Cộng Đồng Telegram", "item": `${origin}/telegram` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/telegram', ogImage: '/og-image.jpg', extraLdJson: telegramSchema };
  }

  if (pathname === '/ma-hom-nay' || pathname.startsWith('/ma-hom-nay/')) {
    const todayVNFormatted = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());
    const title = `Mã Giftcode Hôm Nay ${todayVNFormatted} — Tổng Hợp Code Ngày Mới Nhất | ${brandName}`;
    const description = `Tổng hợp toàn bộ mã giftcode còn hạn phát hành và có hiệu lực hôm nay ${todayVNFormatted} của các tựa game hot tại Việt Nam. Cập nhật liên tục, kiểm tra thực tế, lấy mã nhanh trong ngày.`;
    const todaySchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Mã Hôm Nay", "item": `${origin}/ma-hom-nay` },
        ],
      },
    ];
    return { title, description, canonicalPath: '/ma-hom-nay', ogImage: '/og-image.jpg', extraLdJson: todaySchema };
  }

  if (
    pathname === '/giveaways' ||
    pathname.startsWith('/giveaways/') ||
    pathname === '/giveaway' ||
    pathname.startsWith('/giveaway/')
  ) {
    const urlObj = new URL(request.url);
    const rawGwId =
      pathname.replace(/^\/(?:giveaways|giveaway)\/?/i, '').split('/')[0].trim() ||
      urlObj.searchParams.get('gw') ||
      urlObj.searchParams.get('giveaway') ||
      urlObj.searchParams.get('event') ||
      urlObj.searchParams.get('id') ||
      urlObj.searchParams.get('game');

    let campaign: any = null;
    if (rawGwId) {
      const cleanGwId = decodeURIComponent(rawGwId).trim().toLowerCase();
      // 1. Thử lấy từ Cloudflare D1
      if (env.DB) {
        try {
          const stmt = env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_giveaways_v4' LIMIT 1");
          const row: any = await stmt.first();
          if (row?.value) {
            const list = JSON.parse(row.value);
            if (Array.isArray(list)) {
              campaign = list.find((g: any) => g && (g.id?.toLowerCase() === cleanGwId || g.game_slug?.toLowerCase() === cleanGwId));
            }
          }
        } catch {}
      }

      // 2. Fallback sang danh sách tĩnh fallbackGiveawaysData
      if (!campaign && Array.isArray(fallbackGiveawaysData)) {
        campaign = (fallbackGiveawaysData as any[]).find(
          (g) => g && (g.id?.toLowerCase() === cleanGwId || g.game_slug?.toLowerCase() === cleanGwId)
        );
      }
    }

    if (campaign) {
      const gameName = campaign.game_name || 'Game Mobile';
      const gameSlug = campaign.game_slug || '';
      const title = `🎁 Nhận Code: ${campaign.title} - ${gameName} | ${brandName}`;
      const description = campaign.description
        ? `${campaign.description} Nhận mã quà tặng độc quyền ${gameName} miễn phí tại ${brandName}.`
        : `Nhận ngay ${campaign.title} cho tựa game ${gameName}. Số lượng có hạn, kiểm tra điều kiện tài khoản và nhận mã tức thì!`;

      let rawImage = campaign.cover_image_url || campaign.game_icon_url || '';
      if (!rawImage && gameSlug) {
        const matchedGame = (fallbackGamesData as any[]).find(
          (g) => g && (g.slug?.toLowerCase() === gameSlug.toLowerCase() || g.id?.toLowerCase() === gameSlug.toLowerCase())
        );
        if (matchedGame?.icon_url) {
          rawImage = matchedGame.icon_url;
        } else {
          rawImage = `/game_icons/${gameSlug}.jpg`;
        }
      }
      if (!rawImage) rawImage = '/og-image.jpg';
      const jpgImage = rawImage.replace(/\.webp$/i, '.jpg');
      const iconUrl = jpgImage.startsWith('http') ? jpgImage : `${origin}${jpgImage.startsWith('/') ? jpgImage : `/${jpgImage}`}`;

      const giveawaySchema = [
        {
          "@context": "https://schema.org",
          "@type": "Event",
          "name": `Săn Mã: ${campaign.title} - ${gameName}`,
          "description": description,
          "image": iconUrl,
          "startDate": campaign.start_time || "2026-01-01",
          "endDate": campaign.end_time || "2026-12-31",
          "eventStatus": "https://schema.org/EventScheduled",
          "eventAttendanceMode": "https://schema.org/OnlineEventAttendanceMode",
          "location": { "@type": "VirtualLocation", "url": `${origin}/giveaways/${campaign.id}` },
          "organizer": { "@type": "Organization", "name": brandName, "url": origin },
          "offers": { "@type": "Offer", "price": "0", "priceCurrency": "VND", "availability": "https://schema.org/InStock" }
        },
        {
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          "itemListElement": [
            { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
            { "@type": "ListItem", "position": 2, "name": "Đợt Phát Code", "item": `${origin}/giveaways` },
            { "@type": "ListItem", "position": 3, "name": gameName, "item": `${origin}/giveaways/${campaign.id}` }
          ]
        }
      ];

      return { title, description, canonicalPath: `/giveaways/${campaign.id}`, ogImage: iconUrl, extraLdJson: giveawaySchema };
    }
    const title = `Sự Kiện Giveaway Nhận Giftcode Game Miễn Phí 2026 | ${brandName}`;
    const description = `Tham gia sự kiện giveaway nhận quà tân thủ, giftcode VIP độc quyền và thẻ game miễn phí mỗi ngày tại ${brandName}.`;
    const giveawayListSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Đợt Phát Code", "item": `${origin}/giveaways` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/giveaways', ogImage: '/og-image.jpg', extraLdJson: giveawayListSchema };
  }

  if (pathname === '/store' || pathname.startsWith('/store/') || pathname === '/vi/store' || pathname.startsWith('/vi/store/')) {
    const isViStoreRoute = pathname === '/vi/store' || pathname.startsWith('/vi/store/');
    const storePrefix = isViStoreRoute ? '/vi' : '';
    const gameSlugParam = (url.searchParams.get('game') || url.searchParams.get('g') || '').trim();
    const pkgIdParam = (url.searchParams.get('pkg') || url.searchParams.get('package') || url.searchParams.get('product') || url.searchParams.get('prod') || '').trim();

    let title = isViStoreRoute
      ? `Cửa Hàng Sản Phẩm Số & Giao Dịch Tự Động 24/7 | ${brandName}`
      : `Digital Marketplace & Instant 0s Delivery 24/7 | ${brandName}`;
    let description = isViStoreRoute
      ? 'Mua bán phần mềm, tài khoản số, giftcode và tiện ích số chính hãng. Giao dịch tự động 24/7 qua VietQR / SePay.'
      : 'Shop verified software, AI tools, license keys, gift cards, and digital services with 0s automated delivery on ' + brandName + '.';
    let canonical = `${storePrefix}/store`;
    let ogImage = '/og-image.jpg';

    if (env.DB && (pkgIdParam || gameSlugParam)) {
      try {
        let matchedPkg: any = null;
        if (pkgIdParam) {
          matchedPkg = await env.DB.prepare(
            'SELECT id, title, game_slug, game_name, current_price, original_price, discount_percent, stock_quantity, cover_image_url, game_icon_url FROM store_products WHERE id = ? LIMIT 1'
          ).bind(pkgIdParam).first<any>().catch(() => null);
        }

        if (matchedPkg) {
          const priceStr = matchedPkg.current_price ? `${Number(matchedPkg.current_price).toLocaleString(isViStoreRoute ? 'vi-VN' : 'en-US')} ${coreUnit}` : (isViStoreRoute ? 'Giá tốt' : 'Best Price');
          const gName = matchedPkg.game_name || '';
          title = `${matchedPkg.title} — ${priceStr} | ${gName} | ${brandName}`;
          description = isViStoreRoute
            ? `Mua ngay gói ${matchedPkg.title} ${gName} giá chỉ ${priceStr}${matchedPkg.discount_percent ? ` (giảm ${matchedPkg.discount_percent}%)` : ''}. Tình trạng: ${matchedPkg.stock_quantity > 0 ? 'Còn hàng' : 'Hết hàng'}. Nhận mã tự động 100% tại ${brandName}.`
            : `Buy ${matchedPkg.title} ${gName} for ${priceStr}${matchedPkg.discount_percent ? ` (${matchedPkg.discount_percent}% off)` : ''}. Status: ${matchedPkg.stock_quantity > 0 ? 'In Stock' : 'Out of Stock'}. Instant 0s delivery on ${brandName}.`;
          canonical = `${storePrefix}/store?game=${encodeURIComponent(gameSlugParam || matchedPkg.game_slug || '')}&pkg=${encodeURIComponent(matchedPkg.id)}`;
          ogImage = matchedPkg.game_icon_url || (matchedPkg.game_slug ? `/game_icons/${matchedPkg.game_slug}.webp` : '') || matchedPkg.cover_image_url || '/og-image.jpg';
        } else if (gameSlugParam && isLegacyGamePortalEnabled(env)) {
          const matchedGame = await env.DB.prepare(
            'SELECT slug, name, icon_url FROM games WHERE slug = ? OR id = ? LIMIT 1'
          ).bind(gameSlugParam, gameSlugParam).first<any>().catch(() => null);

          if (matchedGame) {
            title = isViStoreRoute
              ? `Gói Nạp & Code VIP ${matchedGame.name} | ${brandName}`
              : `Top-Up & VIP Codes ${matchedGame.name} | ${brandName}`;
            description = isViStoreRoute
              ? `Danh sách gói nạp, code VIP và mã quà tặng game ${matchedGame.name} chiết khấu tốt nhất. Nhận mã tự động 100% tại ${brandName}.`
              : `Best deals on top-up packages, VIP codes, and gift cards for ${matchedGame.name} with instant 0s delivery on ${brandName}.`;
            canonical = `${storePrefix}/store?game=${encodeURIComponent(matchedGame.slug)}`;
            ogImage = matchedGame.icon_url || `/game_icons/${matchedGame.slug}.webp` || '/og-image.jpg';
          }
        }
      } catch (e) {
        console.warn('[Edge Worker] Error resolving store package OG meta:', e);
      }
    }

    const storeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "Store",
        "name": isViStoreRoute ? `Cửa Hàng - ${brandName}` : `Store - ${brandName}`,
        "description": isViStoreRoute
          ? "Cửa hàng giao dịch sản phẩm số và tiện ích tự động 24/7 qua SePay."
          : "Automated 24/7 digital goods and services marketplace.",
        "url": `${origin}${storePrefix}/store`,
        "priceRange": "10.000 VND - 500.000 VND",
        "paymentAccepted": isViStoreRoute ? "Chuyển khoản Ngân hàng (SePay), MoMo Direct" : "Bank Transfer (SePay), MoMo Direct",
        "currenciesAccepted": "VND"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": isViStoreRoute ? "Trang chủ" : "Home", "item": `${origin}${storePrefix || ''}/` },
          { "@type": "ListItem", "position": 2, "name": isViStoreRoute ? "Cửa Hàng" : "Store", "item": `${origin}${storePrefix}/store` }
        ]
      }
    ];
    return { title, description, canonicalPath: canonical, ogImage, extraLdJson: storeSchema };
  }

  if (pathname === '/utilities' || pathname.startsWith('/utilities/')) {
    const title = `Digital Utilities & Licensed Services | ${brandName}`;
    const description = `Verified digital utilities, licensed accounts, and 24/7 automated services on ${brandName}.`;
    const utilSchema = [
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": "Utilities", "item": `${origin}/utilities` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/utilities', ogImage: '/og-image.jpg', extraLdJson: utilSchema };
  }

  if (storefrontPathOverride) {
    const { canonicalStorePath, rawStoreSlug } = storefrontPathOverride;
    let storeRow: any = null;
    if (env.DB && rawStoreSlug) {
      try {
        storeRow = await env.DB.prepare(
          "SELECT name, description, avatar_url, cover_url FROM sellers WHERE slug = ? AND status IN ('TRIAL', 'ACTIVE') AND deleted_at IS NULL LIMIT 1"
        )
          .bind(rawStoreSlug)
          .first<any>();
      } catch {}
    }
    const storeMeta = getStorefrontSsrMeta(targetHtmlLang, storeRow?.name || rawStoreSlug, brandName, storeRow?.description);
    const title = storeMeta.title;
    const description = storeMeta.description;
    const ogImg =
      (storeRow?.cover_url && /^https?:\/\/|^\//.test(String(storeRow.cover_url)))
        ? String(storeRow.cover_url)
        : (storeRow?.avatar_url && /^https?:\/\/|^\//.test(String(storeRow.avatar_url)))
        ? String(storeRow.avatar_url)
        : '/og-image.jpg';
    return { title, description, canonicalPath: canonicalStorePath, ogImage: ogImg };
  }

  if (pathname === '/vi/messages' || pathname === '/vi/messages/') {
    return {
      title: `Tin Nhắn & Hỗ Trợ Trực Tiếp | ${brandName}`,
      description: `Nhắn tin trực tiếp với Gian hàng và đội ngũ CSKH ngay trên sàn ${brandName}.`,
      canonicalPath: '/vi/messages',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en/messages' || pathname === '/en/messages/' || pathname === '/messages' || pathname === '/messages/') {
    const canonMsgPath = pathname.startsWith('/en/') ? '/en/messages' : '/messages';
    return {
      title: `Messages & Live Support | ${brandName}`,
      description: `Real-time buyer, store, and customer support messaging directly on ${brandName}.`,
      canonicalPath: canonMsgPath,
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi/dieu-khoan' || pathname === '/vi/dieu-khoan/' || pathname === '/vi/terms' || pathname === '/vi/terms/') {
    const title = `${pinnedTitles.termsVi} | ${brandName}`;
    const description = `Điều Khoản Sử Dụng chính thức của ${brandName}: bảo chứng giữ tiền 48h/168h, Ví ${coreUnit}, Direct SePay/MoMo, Mua bán trực tiếp 0 ₫, Điểm Uy Tín, Cảnh báo Scam Risk, hàng hóa bị cấm và giải quyết tranh chấp.`;
    const termsViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/dieu-khoan`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Điều Khoản Sử Dụng", "item": `${origin}/vi/dieu-khoan` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Cơ chế bảo chứng giữ tiền (48 giờ / 168 giờ) hoạt động như thế nào?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Đơn hàng qua quỹ bảo chứng trên ${brandName} được tạm giữ an toàn 48 giờ mặc định cho hàng số và 168 giờ (7 ngày) cho hàng vật lý cho đến khi người mua xác nhận nhận hàng hoặc hết hạn không phát sinh tranh chấp.`
            }
          },
          {
            "@type": "Question",
            "name": "Khu vực Mua bán trực tiếp 0 ₫ phí sàn có giữ tiền hộ không?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Không. Khu vực Mua bán trực tiếp 0 ₫ thu 0 ₫ phí sàn và không giữ tiền hộ; hai bên tự thanh toán trực tiếp với cơ chế giữ món nguyên tử và xác nhận 2 chiều."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/dieu-khoan', ogImage: '/og-image.jpg', extraLdJson: termsViSchema };
  }

  if (
    pathname === '/en/dieu-khoan' || pathname === '/en/dieu-khoan/' || pathname === '/en/terms' || pathname === '/en/terms/' ||
    pathname === '/dieu-khoan' || pathname === '/dieu-khoan/' || pathname === '/terms' || pathname === '/terms/'
  ) {
    const isEnPrefixedTerms = pathname.startsWith('/en/');
    const canonTermsPath = isEnPrefixedTerms ? '/en/dieu-khoan' : '/dieu-khoan';
    const homeTermsHref = isEnPrefixedTerms ? `${origin}/en/` : `${origin}/`;
    const title = `${pinnedTitles.termsEn} | ${brandName}`;
    const description = `Official Terms of Service of ${brandName}: 48h/168h multi-tier escrow, ${coreUnit} Wallet, Direct SePay/MoMo, Zero-Fee Direct Peer Trading, Trust Score, Scam Risk, prohibited items & dispute resolution.`;
    const termsEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonTermsPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": homeTermsHref },
          { "@type": "ListItem", "position": 2, "name": "Terms of Service", "item": `${origin}${canonTermsPath}` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "How does multi-tier escrow protection (48h / 168h) work?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Standard marketplace orders on ${brandName} hold funds for 48 hours by default for digital products and 168 hours (7 days) for physical goods until buyer confirmation or hold expiry without dispute.`
            }
          },
          {
            "@type": "Question",
            "name": "Does Zero-Fee Direct Peer Trading hold escrow funds?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "No. Zero-Fee Direct Peer Trading charges 0 VND platform fees and is strictly non-custodial; buyers and sellers settle directly off-platform with atomic item hold and two-way confirmation."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: canonTermsPath, ogImage: '/og-image.jpg', extraLdJson: termsEnSchema };
  }

  if (pathname === '/vi/san-pham-cam-ban' || pathname === '/vi/san-pham-cam-ban/' || pathname === '/vi/prohibited-items' || pathname === '/vi/prohibited-items/') {
    return {
      title: `Sản Phẩm Cấm Bán & Hành Vi Nghiêm Cấm (Điều 09) | ${brandName}`,
      description: `Danh mục hàng hóa, tài khoản, dữ liệu cá nhân, tài khoản ngân hàng, phần mềm độc hại, hàng giả và dịch vụ không phép bị cấm giao dịch trên ${brandName}.`,
      canonicalPath: '/vi/dieu-khoan',
      ogImage: '/og-image.jpg',
    };
  }

  if (
    pathname === '/en/san-pham-cam-ban' || pathname === '/en/san-pham-cam-ban/' || pathname === '/en/prohibited-items' || pathname === '/en/prohibited-items/' ||
    pathname === '/san-pham-cam-ban' || pathname === '/san-pham-cam-ban/' || pathname === '/prohibited-items' || pathname === '/prohibited-items/'
  ) {
    const canonProhPath = pathname.startsWith('/en/') ? '/en/dieu-khoan' : '/dieu-khoan';
    return {
      title: `Prohibited Goods & Restricted Items (Article 09) | ${brandName}`,
      description: `List of strictly prohibited goods, third-party accounts, personal data (PII), financial accounts, malware, counterfeits, and unlicensed services on ${brandName}.`,
      canonicalPath: canonProhPath,
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi/quy-dinh-nguoi-ban' || pathname === '/vi/quy-dinh-nguoi-ban/' || pathname === '/vi/rules' || pathname === '/vi/rules/') {
    const title = `${pinnedTitles.sellerRulesVi} | ${brandName}`;
    const description = `Quy định chính thức cho Gian hàng trên ${brandName}: tồn kho thật, kho mã AUTO_VAULT AES-256-GCM, giao vận GHTK/GHN/Viettel Post, bảo chứng 48h/168h, Direct SePay/MoMo 0%, Điểm Uy Tín 75 và chế tài 4 cấp độ.`;
    const rulesViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/quy-dinh-nguoi-ban`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Quy Định Người Bán", "item": `${origin}/vi/quy-dinh-nguoi-ban` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/quy-dinh-nguoi-ban', ogImage: '/og-image.jpg', extraLdJson: rulesViSchema };
  }

  if (
    pathname === '/en/quy-dinh-nguoi-ban' || pathname === '/en/quy-dinh-nguoi-ban/' || pathname === '/en/rules' || pathname === '/en/rules/' ||
    pathname === '/quy-dinh-nguoi-ban' || pathname === '/quy-dinh-nguoi-ban/' || pathname === '/rules' || pathname === '/rules/'
  ) {
    const isEnPrefixedRules = pathname.startsWith('/en/');
    const canonRulesPath = isEnPrefixedRules ? '/en/quy-dinh-nguoi-ban' : '/quy-dinh-nguoi-ban';
    const title = `${pinnedTitles.sellerRulesEn} | ${brandName}`;
    const description = `Official Seller Rules on ${brandName}: real inventory standards, AES-256-GCM AUTO_VAULT, GHTK/GHN/Viettel Post fulfillment, 48h/168h escrow, Direct SePay/MoMo 0%, Trust Score 75 & 4-level sanctions.`;
    const rulesEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonRulesPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedRules ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Seller Rules", "item": `${origin}${canonRulesPath}` }
        ]
      }
    ];
    return { title, description, canonicalPath: canonRulesPath, ogImage: '/og-image.jpg', extraLdJson: rulesEnSchema };
  }

  if (
    pathname === '/vi/ho-tro' || pathname === '/vi/ho-tro/' ||
    pathname === '/vi/ho-tro-truc-tuyen' || pathname === '/vi/ho-tro-truc-tuyen/' ||
    pathname === '/vi/support' || pathname === '/vi/support/' ||
    pathname === '/vi/online-support' || pathname === '/vi/online-support/' ||
    pathname === '/vi/trung-tam-ho-tro' || pathname === '/vi/trung-tam-ho-tro/'
  ) {
    const title = `${pinnedTitles.supportVi} | ${brandName}`;
    const description = `Trung Tâm Hỗ Trợ 24/7 và kho câu hỏi thường gặp của ${brandName}: Tủ Mã 0s, bảo chứng 48h/168h, vận đơn GHTK/GHN/Viettel Post, Ví ${coreUnit}, Direct SePay/MoMo và Chat CSKH trực tiếp.`;
    const supportViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/ho-tro`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Trung Tâm Hỗ Trợ", "item": `${origin}/vi/ho-tro` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Tôi nhận mã thẻ hoặc tài khoản số đã mua ở đâu?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Sản phẩm số giao tự động (AUTO_VAULT) được giải mã và giao tức thì 0 giây vào mục Tủ Mã / Đơn hàng ngay sau khi thanh toán."
            }
          },
          {
            "@type": "Question",
            "name": "Thời hạn bảo chứng 48 giờ và 168 giờ được tính từ lúc nào?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Mốc 48 giờ tính từ lúc giao mã vào Tủ Mã đối với hàng số, và mốc 168 giờ (7 ngày) tính từ khi đơn vị vận chuyển giao thành công đối với hàng vật lý."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/ho-tro', ogImage: '/og-image.jpg', extraLdJson: supportViSchema };
  }

  if (
    pathname === '/en/ho-tro' || pathname === '/en/ho-tro/' ||
    pathname === '/en/ho-tro-truc-tuyen' || pathname === '/en/ho-tro-truc-tuyen/' ||
    pathname === '/en/support' || pathname === '/en/support/' ||
    pathname === '/en/online-support' || pathname === '/en/online-support/' ||
    pathname === '/en/trung-tam-ho-tro' || pathname === '/en/trung-tam-ho-tro/' ||
    pathname === '/ho-tro' || pathname === '/ho-tro/' ||
    pathname === '/ho-tro-truc-tuyen' || pathname === '/ho-tro-truc-tuyen/' ||
    pathname === '/support' || pathname === '/support/' ||
    pathname === '/online-support' || pathname === '/online-support/' ||
    pathname === '/trung-tam-ho-tro' || pathname === '/trung-tam-ho-tro/'
  ) {
    const isEnPrefixedSupport = pathname.startsWith('/en/');
    const canonSupportPath = isEnPrefixedSupport ? '/en/ho-tro' : '/ho-tro';
    const title = `${pinnedTitles.supportEn} | ${brandName}`;
    const description = `24/7 Support Center and searchable FAQ for buyers and sellers on ${brandName}: 0s Code Vault, 48h/168h escrow, GHTK/GHN/Viettel Post shipping, ${coreUnit} Wallet, SePay/MoMo, and live support chat.`;
    const supportEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonSupportPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedSupport ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Support Center", "item": `${origin}${canonSupportPath}` }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Where do I receive purchased digital codes or accounts?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital items (AUTO_VAULT) decrypt and appear instantly inside My Code Vault / Orders right after payment."
            }
          },
          {
            "@type": "Question",
            "name": "When do the 48-hour digital and 168-hour physical escrow holds start?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "The 48-hour hold starts on digital Vault delivery and the 168-hour hold starts once the courier marks the physical parcel delivered."
            }
          }
        ]
      }
    ];
    return { title, description, canonicalPath: canonSupportPath, ogImage: '/og-image.jpg', extraLdJson: supportEnSchema };
  }

  if (pathname === '/vi/bao-mat' || pathname === '/vi/bao-mat/' || pathname === '/vi/privacy' || pathname === '/vi/privacy/') {
    const title = `${pinnedTitles.privacyVi} | ${brandName}`;
    const description = `Chính sách bảo mật dữ liệu cá nhân theo NĐ 13/2023 & Luật BVDLCN 2025 của ${brandName}: băm mật khẩu kèm Pepper máy chủ, kho mã AES-256-GCM, Scam Risk SHA-256 và khóa API chỉ lưu mã băm trên Cloudflare Edge.`;
    const privacyViSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}/vi/bao-mat`,
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": "Chính Sách Bảo Mật", "item": `${origin}/vi/bao-mat` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/bao-mat', ogImage: '/og-image.jpg', extraLdJson: privacyViSchema };
  }

  if (
    pathname === '/en/bao-mat' || pathname === '/en/bao-mat/' || pathname === '/en/privacy' || pathname === '/en/privacy/' ||
    pathname === '/bao-mat' || pathname === '/bao-mat/' || pathname === '/privacy' || pathname === '/privacy/'
  ) {
    const isEnPrefixedPrivacy = pathname.startsWith('/en/');
    const canonPrivacyPath = isEnPrefixedPrivacy ? '/en/bao-mat' : '/bao-mat';
    const title = `${pinnedTitles.privacyEn} | ${brandName}`;
    const description = `Privacy Policy of ${brandName} under Decree 13/2023/ND-CP & PDPL 2025: server-side peppered passwords, AES-256-GCM AUTO_VAULT, SHA-256+Pepper Scam Risk, and hash-only API keys on Cloudflare Edge.`;
    const privacyEnSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebPage",
        "name": title,
        "description": description,
        "url": `${origin}${canonPrivacyPath}`,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPrefixedPrivacy ? '/en/' : '/'}` },
          { "@type": "ListItem", "position": 2, "name": "Privacy Policy", "item": `${origin}${canonPrivacyPath}` }
        ]
      }
    ];
    return { title, description, canonicalPath: canonPrivacyPath, ogImage: '/og-image.jpg', extraLdJson: privacyEnSchema };
  }

  if (
    pathname === '/vi/chinh-sach-gia' || pathname === '/vi/chinh-sach-gia/' ||
    pathname === '/vi/pricing-policy' || pathname === '/vi/pricing-policy/'
  ) {
    const title = `Chính Sách Giá & Biểu Phí Minh Bạch | ${brandName}`;
    const description = `Chính sách niêm yết giá VNĐ và Ví ${coreUnit} (1 ${coreUnit} = 1 VNĐ), voucher 2 tầng, cước vận chuyển GHTK/GHN/Viettel Post và biểu phí người bán tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-gia`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Chính Sách Giá", "item": `${origin}/vi/chinh-sach-gia` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-gia', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-gia' || pathname === '/en/chinh-sach-gia/' ||
    pathname === '/en/pricing-policy' || pathname === '/en/pricing-policy/' ||
    pathname === '/chinh-sach-gia' || pathname === '/chinh-sach-gia/' ||
    pathname === '/pricing-policy' || pathname === '/pricing-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-gia' : '/chinh-sach-gia';
    const title = `Pricing & Fee Schedule Policy | ${brandName}`;
    const description = `Transparent VND & ${coreUnit} Wallet (1 ${coreUnit} = 1 VND) pricing, two-tier Shopee-style vouchers, shipping fees, and seller fee structure on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Pricing Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/chinh-sach-thanh-toan' || pathname === '/vi/chinh-sach-thanh-toan/' ||
    pathname === '/vi/payment-policy' || pathname === '/vi/payment-policy/'
  ) {
    const title = `Chính Sách Thanh Toán & An Toàn Giao Dịch | ${brandName}`;
    const description = `Hướng dẫn các phương thức thanh toán trên ${brandName}: Ví ${coreUnit}, VietQR / SePay đối soát tức thì, MoMo Direct và cơ chế bảo chứng 48h/168h (COD đang mở lộ trình).`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-thanh-toan`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Chính Sách Thanh Toán", "item": `${origin}/vi/chinh-sach-thanh-toan` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-thanh-toan', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-thanh-toan' || pathname === '/en/chinh-sach-thanh-toan/' ||
    pathname === '/en/payment-policy' || pathname === '/en/payment-policy/' ||
    pathname === '/chinh-sach-thanh-toan' || pathname === '/chinh-sach-thanh-toan/' ||
    pathname === '/payment-policy' || pathname === '/payment-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-thanh-toan' : '/chinh-sach-thanh-toan';
    const title = `Payment & Transaction Security Policy | ${brandName}`;
    const description = `Official payment methods on ${brandName}: ${coreUnit} Wallet, VietQR / SePay instant bank transfer, MoMo Direct, and 48h/168h escrow safety (COD coming soon).`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Payment Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/chinh-sach-cung-cap-hoan-tien' || pathname === '/vi/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/vi/delivery-refund-policy' || pathname === '/vi/delivery-refund-policy/'
  ) {
    const title = `Chính Sách Cung Cấp, Giao Nhận & Hoàn Tiền | ${brandName}`;
    const description = `Quy trình giao mã số tự động 0 giây (AUTO_VAULT), vận chuyển hàng vật lý GHTK/GHN/Viettel Post, bảo chứng 48h/168h và điều kiện hoàn tiền tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-cung-cap-hoan-tien`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Cung Cấp & Hoàn Tiền", "item": `${origin}/vi/chinh-sach-cung-cap-hoan-tien` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-cung-cap-hoan-tien', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-cung-cap-hoan-tien' || pathname === '/en/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/en/delivery-refund-policy' || pathname === '/en/delivery-refund-policy/' ||
    pathname === '/chinh-sach-cung-cap-hoan-tien' || pathname === '/chinh-sach-cung-cap-hoan-tien/' ||
    pathname === '/delivery-refund-policy' || pathname === '/delivery-refund-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-cung-cap-hoan-tien' : '/chinh-sach-cung-cap-hoan-tien';
    const title = `Fulfillment, Delivery & Refund Policy | ${brandName}`;
    const description = `Instant 0s AUTO_VAULT digital delivery, GHTK/GHN/Viettel Post physical shipping, 48h/168h escrow windows, and transparent refund conditions on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Delivery & Refund Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/chinh-sach-khieu-nai' || pathname === '/vi/chinh-sach-khieu-nai/' ||
    pathname === '/vi/complaint-policy' || pathname === '/vi/complaint-policy/'
  ) {
    const title = `Chính Sách Giải Quyết Khiếu Nại & Tranh Chấp | ${brandName}`;
    const description = `Quy trình 4 bước tiếp nhận, đóng băng bảo chứng, đối chất bằng chứng và xử lý khiếu nại công bằng giữa người mua và người bán tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/chinh-sach-khieu-nai`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Giải Quyết Khiếu Nại", "item": `${origin}/vi/chinh-sach-khieu-nai` }] }
    ];
    return { title, description, canonicalPath: '/vi/chinh-sach-khieu-nai', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/chinh-sach-khieu-nai' || pathname === '/en/chinh-sach-khieu-nai/' ||
    pathname === '/en/complaint-policy' || pathname === '/en/complaint-policy/' ||
    pathname === '/chinh-sach-khieu-nai' || pathname === '/chinh-sach-khieu-nai/' ||
    pathname === '/complaint-policy' || pathname === '/complaint-policy/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/chinh-sach-khieu-nai' : '/chinh-sach-khieu-nai';
    const title = `Complaint & Dispute Resolution Policy | ${brandName}`;
    const description = `Step-by-step complaint reception, 24h SLA response, evidence review, escrow freeze, and impartial dispute mediation process on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Complaint Policy", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/dieu-kien-han-che-cung-cap' || pathname === '/vi/dieu-kien-han-che-cung-cap/' ||
    pathname === '/vi/service-restrictions' || pathname === '/vi/service-restrictions/'
  ) {
    const title = `Điều Kiện & Hạn Chế Cung Cấp Dịch Vụ, Hàng Hóa | ${brandName}`;
    const description = `Phạm vi địa lý giao nhận, giới hạn định mức, điều kiện độ tuổi, danh mục hàng hóa hạn chế/cấm kinh doanh và bất khả kháng tại ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/dieu-kien-han-che-cung-cap`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Điều Kiện Hạn Chế Cung Cấp", "item": `${origin}/vi/dieu-kien-han-che-cung-cap` }] }
    ];
    return { title, description, canonicalPath: '/vi/dieu-kien-han-che-cung-cap', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/dieu-kien-han-che-cung-cap' || pathname === '/en/dieu-kien-han-che-cung-cap/' ||
    pathname === '/en/service-restrictions' || pathname === '/en/service-restrictions/' ||
    pathname === '/dieu-kien-han-che-cung-cap' || pathname === '/dieu-kien-han-che-cung-cap/' ||
    pathname === '/service-restrictions' || pathname === '/service-restrictions/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/dieu-kien-han-che-cung-cap' : '/dieu-kien-han-che-cung-cap';
    const title = `Conditions & Limitations on Supply of Goods & Services | ${brandName}`;
    const description = `Geographic coverage, service hours, purchase limits, prohibited categories, age requirements, and force majeure conditions on ${brandName}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Supply Conditions & Limitations", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/vi/quang-cao' || pathname === '/vi/quang-cao/' ||
    pathname === '/vi/ads' || pathname === '/vi/ads/'
  ) {
    const title = `Cổng Quảng Cáo Slot Tài Trợ & Đấu Giá Vị Trí Nổi Bật | ${brandName}`;
    const description = `Đặt mua Gói Ngày hoặc Đấu Giá Phiên Ngày lên Top Flash Sale, Kệ Ngành Hàng/Tìm Kiếm và Dải Gian Hàng Nổi Bật trên ${brandName} — tự phục vụ 24/7 bằng Ví ${coreUnit}.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}/vi/quang-cao`, "inLanguage": "vi-VN" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` }, { "@type": "ListItem", "position": 2, "name": "Quảng Cáo Slot Tài Trợ", "item": `${origin}/vi/quang-cao` }] }
    ];
    return { title, description, canonicalPath: '/vi/quang-cao', ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (
    pathname === '/en/ads' || pathname === '/en/ads/' ||
    pathname === '/en/quang-cao' || pathname === '/en/quang-cao/' ||
    pathname === '/quang-cao' || pathname === '/quang-cao/' ||
    pathname === '/ads' || pathname === '/ads/'
  ) {
    const isEnPref = pathname.startsWith('/en/');
    const canonPath = isEnPref ? '/en/ads' : (pathname.startsWith('/quang-cao') ? '/quang-cao' : '/ads');
    const title = `Sponsored Slots & Daily Auction Portal | ${brandName}`;
    const description = `Self-serve Sponsored Slots & Daily Auction for verified external partners and stores on ${brandName}: Flash Sale Top, Category & Search Top, and Featured Stores Strip.`;
    const schema = [
      { "@context": "https://schema.org", "@type": "WebPage", "name": title, "description": description, "url": `${origin}${canonPath}`, "inLanguage": "en-US" },
      { "@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [{ "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}${isEnPref ? '/en/' : '/'}` }, { "@type": "ListItem", "position": 2, "name": "Sponsored Ads Portal", "item": `${origin}${canonPath}` }] }
    ];
    return { title, description, canonicalPath: canonPath, ogImage: '/og-image.jpg', extraLdJson: schema };
  }

  if (/^\/(?:(vi|en|zh|lo|th|ru)\/)?san-gia\/?$/i.test(pathname)) {
    const dhMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?san-gia\/?$/i.exec(pathname);
    const dhLang = (dhMatch?.[1] || 'en').toLowerCase();
    const canonicalDhPath = dhMatch?.[1] ? `/${dhLang}/san-gia` : '/san-gia';
    const homeHref = dhMatch?.[1] ? `${origin}/${dhLang}/` : `${origin}/`;
    const DEAL_HUNTER_SSR_COPY: Record<
      string,
      { title: string; description: string; homeName: string; crumbName: string }
    > = {
      vi: {
        title: `Săn Giá Rẻ Shopee & TikTok Shop — Hoàn ${coreUnit} & So Giá Đa Sàn | ${brandName}`,
        description: `Dán link sản phẩm Shopee hoặc TikTok Shop để so sánh giá thực trả rẻ nhất, tự động khớp mã giảm giá ẩn, link Video/Live và nhận hoàn ${coreUnit} minh bạch trên ${brandName}.`,
        homeName: 'Trang chủ',
        crumbName: 'Săn Giá Shopee & TikTok',
      },
      en: {
        title: `Shopee & TikTok Shop Deal Hunter — ${coreUnit} Cashback & Price Compare | ${brandName}`,
        description: `Paste any Shopee or TikTok Shop product link to find the lowest net effective price, unlock hidden vouchers, Video/Live deals, and earn ${coreUnit} cashback on ${brandName}.`,
        homeName: 'Home',
        crumbName: 'Shopee & TikTok Deal Hunter',
      },
      zh: {
        title: `Shopee 与 TikTok Shop 智能比价猎手 — 返还 ${coreUnit} 与跨平台比价 | ${brandName}`,
        description: `粘贴任意 Shopee 或 TikTok Shop 商品链接，在 ${brandName} 对比最低实付价、自动匹配隐藏优惠券、短视频/直播专享价并获得透明 ${coreUnit} 返利。`,
        homeName: '首页',
        crumbName: 'Shopee 与 TikTok 比价猎手',
      },
      lo: {
        title: `ລ່າລາຄາຖືກ Shopee & TikTok Shop — ຮັບເງິນຄືນ ${coreUnit} ແລະ ທຽບລາຄາ | ${brandName}`,
        description: `ວາງລິ້ງສິນຄ້າ Shopee ຫຼື TikTok Shop ເພື່ອປຽບທຽບລາຄາຈ່າຍຈິງທີ່ຖືກທີ່ສຸດ, ຈັບຄູ່ລະຫັດສ່ວນຫຼຸດລັບ, ລິ້ງວິດີໂອ/ໄລຟ໌ສົດ ແລະ ຮັບເງິນຄືນ ${coreUnit} ເທິງ ${brandName}.`,
        homeName: 'ໜ້າຫຼັກ',
        crumbName: 'ລ່າລາຄາຖືກ Shopee & TikTok',
      },
      th: {
        title: `ล่าดีลราคาถูก Shopee & TikTok Shop — รับเงินคืน ${coreUnit} และเทียบราคา | ${brandName}`,
        description: `วางลิงก์สินค้า Shopee หรือ TikTok Shop เพื่อเปรียบเทียบราคาจ่ายจริงที่ถูกที่สุด จับคู่โค้ดส่วนลดลับ ดีลวิดีโอ/ไลฟ์สด และรับเงินคืน ${coreUnit} บน ${brandName}`,
        homeName: 'หน้าแรก',
        crumbName: 'ล่าดีลราคาถูก Shopee & TikTok',
      },
      ru: {
        title: `Охотник за скидками Shopee и TikTok Shop — кешбэк в ${coreUnit} и сравнение цен | ${brandName}`,
        description: `Вставьте ссылку на товар из Shopee или TikTok Shop на ${brandName}, чтобы найти минимальную итоговую цену, подобрать скрытые промокоды, скидки из видео/эфиров и получить кешбэк в ${coreUnit}.`,
        homeName: 'Главная',
        crumbName: 'Сравнение цен Shopee и TikTok',
      },
    };
    const dhMeta = DEAL_HUNTER_SSR_COPY[dhLang] || DEAL_HUNTER_SSR_COPY.en;
    const dhSchema = [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: dhMeta.title,
        description: dhMeta.description,
        url: `${origin}${canonicalDhPath}`,
        inLanguage: targetBcp47,
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: dhMeta.homeName, item: homeHref },
          { '@type': 'ListItem', position: 2, name: dhMeta.crumbName, item: `${origin}${canonicalDhPath}` },
        ],
      },
    ];
    return { title: dhMeta.title, description: dhMeta.description, canonicalPath: canonicalDhPath, ogImage: '/og-image.jpg', extraLdJson: dhSchema };
  }

  const sellerRouteMatch = /^\/(?:(vi|en|zh|lo|th|ru)\/)?seller(?:\/|$)/i.exec(pathname);
  if (sellerRouteMatch) {
    const sellerPrefix = sellerRouteMatch[1] ? `/${sellerRouteMatch[1].toLowerCase()}` : '';
    const sellerMeta = getSellerPortalSsrMeta(targetHtmlLang, brand.sellerPortalName, brandName);
    return {
      title: sellerMeta.title,
      description: sellerMeta.description,
      canonicalPath: `${sellerPrefix}/seller`,
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi/news' || pathname.startsWith('/vi/news/')) {
    return {
      title: `Tin Tức Sản Phẩm Số & Sự Kiện Ưu Đãi Mới Nhất 2026 | ${brandName}`,
      description: `Cập nhật tin tức sản phẩm số, phần mềm AI, giftcode và sự kiện ưu đãi mới nhất tại ${brandName}.`,
      canonicalPath: pathname.replace(/\/$/, '') || '/vi/news',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en/news' || pathname.startsWith('/en/news/')) {
    return {
      title: `Digital Goods News & Giftcode Events | ${brandName}`,
      description: `Latest digital marketplace news, software launches, reward events, and verified giftcodes updated daily on ${brandName}.`,
      canonicalPath: pathname.replace(/\/$/, '') || '/en/news',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en/store' || pathname.startsWith('/en/store/')) {
    return {
      title: `Digital Marketplace & Instant 0s Delivery | ${brandName}`,
      description: `Shop software, AI tools, license keys, and gift cards with instant 0s automated delivery on ${brandName}.`,
      canonicalPath: '/en/store',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname.startsWith('/en/') && pathname !== '/en/' && pathname !== '/en/seller' && !pathname.startsWith('/en/seller/')) {
    return {
      title: `${brandName} - ${brand.taglineEn}`,
      description: `${brandName} — ${brand.taglineEn}. Official digital goods marketplace, instant 0s delivery & direct SePay/MoMo checkout.`,
      canonicalPath: pathname.replace(/\/$/, '') || '/en/',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/en' || pathname === '/en/') {
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Verified digital marketplace, software, keys, e-vouchers & instant 0s automated delivery.`;
    const enHomeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/en/#website`,
        "url": `${origin}/en/`,
        "name": brandName,
        "description": brand.taglineEn,
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/en/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        }
      }
    ];
    return { title, description, canonicalPath: '/en/', ogImage: '/og-image.jpg', extraLdJson: enHomeSchema };
  }

  if (isViPath && pathname !== '/vi' && pathname !== '/vi/') {
    return {
      title: `${brandName} - ${brand.taglineVi}`,
      description: `${brandName} — ${brand.taglineVi}. Mua sắm sản phẩm số, phần mềm AI, key bản quyền và nhận mã tự động 0 giây.`,
      canonicalPath: pathname.replace(/\/$/, '') || '/vi/',
      ogImage: '/og-image.jpg',
    };
  }

  if (pathname === '/vi' || pathname === '/vi/') {
    const title = `${brandName} - ${brand.taglineVi}`;
    const description = `${brandName} — ${brand.taglineVi}. Sàn sản phẩm số chính hãng, phần mềm AI, tài khoản & key bản quyền, giao mã tự động 0s.`;
    const viHomeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/vi/#website`,
        "url": `${origin}/vi/`,
        "name": brandName,
        "description": brand.taglineVi,
        "potentialAction": {
          "@type": "SearchAction",
          "target": {
            "@type": "EntryPoint",
            "urlTemplate": `${origin}/vi/?search={search_term_string}`
          },
          "query-input": "required name=search_term_string"
        },
        "inLanguage": "vi-VN"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/vi/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        },
        "sameAs": [
          ...(brand.telegramUrl ? [brand.telegramUrl] : []),
          "https://zalo.me/g/qdtlmj2tebfa0baraedg",
          ...(brand.zaloUrl ? [brand.zaloUrl] : [])
        ],
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": brand.supportHotline || "+84-386-767-888",
          "contactType": "customer service",
          "availableLanguage": ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Trang chủ", "item": `${origin}/vi/` },
          { "@type": "ListItem", "position": 2, "name": shortName, "item": `${origin}/vi/` }
        ]
      }
    ];
    return { title, description, canonicalPath: '/vi/', ogImage: '/og-image.jpg', extraLdJson: viHomeSchema };
  }

  if (isNonViPath && !isEnglishPath) {
    const isLangRoot = pathname.toLowerCase() === `/${targetHtmlLang}` || pathname.toLowerCase() === `/${targetHtmlLang}/`;
    const canonicalForLang = isLangRoot
      ? `/${targetHtmlLang}/`
      : (pathname.replace(/\/$/, '') || `/${targetHtmlLang}/`);
    const EXTRA_LANG_SEO_COPY: Record<string, { tagline: string; description: string }> = {
      zh: {
        tagline: '官方多行业电子商务平台',
        description: `${brandName} — 官方多行业电子商务平台。正品多品类购物、数字服务，支持 VietQR 0 秒即时付款及 ${coreUnit} 钱包结算。`,
      },
      lo: {
        tagline: 'ຕະຫຼາດອີຄອມເມີຊຫຼາຍອຸດສາຫະກຳຢ່າງເປັນທາງການ',
        description: `${brandName} — ຕະຫຼາດອີຄອມເມີຊຫຼາຍອຸດສາຫະກຳຢ່າງເປັນທາງການ. ຊື້ສິນຄ້າຫຼາຍໝວດໝູ່, ບໍລິການດິຈິຕອນ, ຊຳລະເງິນທັນທີ 0 ວິນາທີຜ່ານ VietQR ແລະ ກະເປົາເງິນ ${coreUnit}.`,
      },
      th: {
        tagline: 'ตลาดอีคอมเมิร์ซหลากหลายอุตสาหกรรมอย่างเป็นทางการ',
        description: `${brandName} — ตลาดอีคอมเมิร์ซหลากหลายอุตสาหกรรมอย่างเป็นทางการ ช้อปสินค้าหลากหลายหมวดหมู่ บริการดิจิทัล ชำระเงินทันที 0 วินาทีผ่าน VietQR และกระเป๋าเงิน ${coreUnit}`,
      },
      ru: {
        tagline: 'Официальный многоотраслевой маркетплейс',
        description: `${brandName} — официальный многоотраслевой маркетплейс. Покупки в разных категориях, цифровые услуги, мгновенная оплата за 0 с через VietQR и кошелёк ${coreUnit}.`,
      },
    };
    const extraLangSeo = EXTRA_LANG_SEO_COPY[targetHtmlLang] || {
      tagline: brand.taglineEn,
      description: `${brandName} — ${brand.taglineEn}. Official multi-industry shopping, digital services, instant 0s VietQR & ${coreUnit} wallet checkout.`,
    };
    const subSlug = pathname.toLowerCase().replace(new RegExp(`^/${targetHtmlLang}/?`), '').replace(/\/+$/, '');
    const EXTRA_SUBPAGE_LABELS: Record<string, Record<string, string>> = {
      zh: {
        store: '官方数字商城',
        'san-gia': '比价寻宝中心',
        'peer-market': 'C2C 自由交易市场',
        messages: '站内消息中心',
        terms: '服务条款',
        'dieu-khoan': '服务条款',
        privacy: '隐私政策',
        'bao-mat': '隐私政策',
        support: '客户支持中心',
        'ho-tro': '客户支持中心',
        rules: '卖家运营规范',
        'quy-dinh-nguoi-ban': '卖家运营规范',
        features: '平台核心功能',
      },
      th: {
        store: 'ตลาดสินค้าดิจิทัลทางการ',
        'san-gia': 'ศูนย์ล่าดีลและส่วนลด',
        'peer-market': 'ตลาดแลกเปลี่ยน C2C',
        messages: 'ศูนย์ข้อความ',
        terms: 'ข้อกำหนดการใช้งาน',
        'dieu-khoan': 'ข้อกำหนดการใช้งาน',
        privacy: 'นโยบายความเป็นส่วนตัว',
        'bao-mat': 'นโยบายความเป็นส่วนตัว',
        support: 'ศูนย์ช่วยเหลือลูกค้า',
        'ho-tro': 'ศูนย์ช่วยเหลือลูกค้า',
        rules: 'กฎเกณฑ์ผู้ขาย',
        'quy-dinh-nguoi-ban': 'กฎเกณฑ์ผู้ขาย',
        features: 'ฟีเจอร์แพลตฟอร์ม',
      },
      lo: {
        store: 'ຮ້ານຄ້າດິຈິຕອນທາງການ',
        'san-gia': 'ສູນລ່າດີລສ່ວນຫຼຸດ',
        'peer-market': 'ຕະຫຼາດຊື້ຂາຍ C2C',
        messages: 'ສູນຂໍ້ຄວາມ',
        terms: 'ເງື່ອນໄຂການໃຫ້ບໍລິການ',
        'dieu-khoan': 'ເງື່ອນໄຂການໃຫ້ບໍລິການ',
        privacy: 'ນະໂຍບາຍຄວາມເປັນສ່ວນຕົວ',
        'bao-mat': 'ນະໂຍບາຍຄວາມເປັນສ່ວນຕົວ',
        support: 'ສູນຊ່ວຍເຫຼືອລູກຄ້າ',
        'ho-tro': 'ສູນຊ່ວຍເຫຼືອລູກຄ້າ',
        rules: 'ກົດລະບຽບຜູ້ຂາຍ',
        'quy-dinh-nguoi-ban': 'ກົດລະບຽບຜູ້ຂາຍ',
        features: 'ຄຸນສົມບັດແພລດຟອມ',
      },
      ru: {
        store: 'Официальный цифровой маркет',
        'san-gia': 'Поиск скидок и купонов',
        'peer-market': 'P2P-маркетплейс',
        messages: 'Центр сообщений',
        terms: 'Условия использования',
        'dieu-khoan': 'Условия использования',
        privacy: 'Политика конфиденциальности',
        'bao-mat': 'Политика конфиденциальности',
        support: 'Центр поддержки',
        'ho-tro': 'Центр поддержки',
        rules: 'Правила для продавцов',
        'quy-dinh-nguoi-ban': 'Правила для продавцов',
        features: 'Возможности платформы',
      },
    };
    const subKey = subSlug.split('/')[0] || '';
    const subLabel = !isLangRoot ? EXTRA_SUBPAGE_LABELS[targetHtmlLang]?.[subKey] : undefined;
    const title = subLabel ? `${subLabel} | ${brandName}` : `${brandName} - ${extraLangSeo.tagline}`;
    const description = subLabel ? `${subLabel} — ${extraLangSeo.description}` : extraLangSeo.description;
    const extraLangHomeSchema = isLangRoot
      ? [
          {
            "@context": "https://schema.org",
            "@type": "WebSite",
            "@id": `${origin}/${targetHtmlLang}/#website`,
            "url": `${origin}/${targetHtmlLang}/`,
            "name": brandName,
            "description": extraLangSeo.tagline,
            "inLanguage": targetBcp47
          },
          {
            "@context": "https://schema.org",
            "@type": "Organization",
            "@id": `${origin}/#organization`,
            "name": brandName,
            "url": `${origin}/${targetHtmlLang}/`,
            "logo": {
              "@type": "ImageObject",
              "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
              "width": 512,
              "height": 512
            }
          }
        ]
      : undefined;
    return { title, description, canonicalPath: canonicalForLang, ogImage: '/og-image.jpg', extraLdJson: extraLangHomeSchema };
  }

  if (pathname === '/' || pathname === '' || pathname === '/index.html') {
    const pageParam = url.searchParams.get('page');
    const pageNum = pageParam ? parseInt(pageParam, 10) : 1;
    const canonicalPath = pageNum > 1 ? `/?page=${pageNum}` : '/';
    const title = `${brandName} - ${brand.taglineEn}`;
    const description = `${brandName} — ${brand.taglineEn}. Verified digital products marketplace: AI tools, software licenses, accounts, gift cards & instant 0s delivery.`;
    const homeSchema = [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        "url": `${origin}/`,
        "name": brandName,
        "description": brand.taglineEn,
        "potentialAction": {
          "@type": "SearchAction",
          "target": {
            "@type": "EntryPoint",
            "urlTemplate": `${origin}/?search={search_term_string}`
          },
          "query-input": "required name=search_term_string"
        },
        "inLanguage": "en-US"
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": `${origin}/#organization`,
        "name": brandName,
        "url": `${origin}/`,
        "logo": {
          "@type": "ImageObject",
          "url": brand.logoUrl?.startsWith('http') ? brand.logoUrl : `${origin}${brand.logoUrl?.startsWith('/') ? brand.logoUrl : '/logo.webp'}`,
          "width": 512,
          "height": 512
        },
        "sameAs": [
          ...(brand.telegramUrl ? [brand.telegramUrl] : []),
          "https://zalo.me/g/qdtlmj2tebfa0baraedg",
          ...(brand.zaloUrl ? [brand.zaloUrl] : [])
        ],
        "contactPoint": {
          "@type": "ContactPoint",
          "telephone": brand.supportHotline || "+84-386-767-888",
          "contactType": "customer service",
          "availableLanguage": ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": `How does instant 0s delivery work on ${brandName}?`,
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Automated digital products (AUTO_VAULT) decrypt and deliver directly into your Code Vault / Orders immediately after payment."
            }
          },
          {
            "@type": "Question",
            "name": "Are giftcodes and digital deals verified?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `All digital items, software keys, and free giftcodes on ${brandName} are verified for instant redemption and digital code warranty.`
            }
          },
          {
            "@type": "Question",
            "name": `What payment methods does ${brandName} support?`,
            "acceptedAnswer": {
              "@type": "Answer",
              "text": `Orders support direct VietQR / SePay and MoMo checkout with verified store transparency on ${brandName}.`
            }
          }
        ]
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
          { "@type": "ListItem", "position": 1, "name": "Home", "item": `${origin}/` },
          { "@type": "ListItem", "position": 2, "name": shortName, "item": `${origin}/` }
        ]
      }
    ];
    return { title, description, canonicalPath, ogImage: '/og-image.jpg', extraLdJson: homeSchema };
  }

  return null;
}
