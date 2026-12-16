/**
 * Lightweight VI/EN label bundle for `src/config/homepageSections.ts`.
 * Extracted from `src/locales/vi.json` & `src/locales/en.json` (`homepageSectionsModule`)
 * so server bundles (`functions/_worker.ts`, `/api/homepage-sections`) do not pull ~710 KB
 * of full frontend locale JSON into `dist/_worker.js`.
 */

export const HOMEPAGE_SECTIONS_VI_LOCALE = {
  homepageSectionsModule: {
    newSubsection: 'Mục con mới',
    groups: {
      navigation: 'Thanh Điều Hướng',
      shortcuts: 'Hàng Lối Tắt Dịch Vụ',
      shortcutsRegistry: 'Hàng Lối Tắt',
      categories: 'Tab Ngành Hàng Toàn Sàn',
      categoriesRegistry: 'Tab Ngành Hàng',
      sorting: 'Thanh Sắp Xếp Sản Phẩm',
      sortingRegistry: 'Thanh Sắp Xếp',
      custom: 'Mục Tự Thêm',
      customItems: 'Mục Tự Thêm',
      shortcutsShort: 'Hàng Lối Tắt Dịch Vụ',
    },
    sections: {
      top_announcement: {
        name: 'Thanh thông báo trên cùng',
        description: 'Thanh cảnh báo ghim trên đỉnh trang web khách, thông báo các chương trình ưu đãi, hotline CSKH và trạng thái sàn.',
      },
      main_hero_banner: {
        name: 'Banner lớn',
        description: 'Khối banner chuyển động nằm ngay dưới thanh tìm kiếm, quảng bá các chiến dịch mua sắm nổi bật và ưu đãi lớn.',
      },
      categories_grid: {
        name: 'Lưới danh mục',
        description: 'Lưới danh mục nằm ngay sau banner chính, hỗ trợ điều hướng nhanh đến các ngành hàng thời trang, mỹ phẩm và đồ số.',
      },
      flash_sale: {
        name: 'Flash Sale',
        description: 'Khu vực Giờ Vàng nằm giữa trang chủ, đếm ngược thời gian thực và giới thiệu các sản phẩm trợ giá sốc.',
      },
      vouchers_section: {
        name: 'Mã giảm giá',
        description: 'Khối biểu ngữ nằm tiếp sau Flash Sale, tổng hợp kho Mã Giảm Giá Sàn (ưu đãi sản phẩm số) và Mã Gian Hàng trên toàn sàn.',
      },
      games_and_codes: {
        name: 'Khu Vực Game & Code',
        description: 'Kệ hàng đa ngành nằm tại thân trang, phân loại sản phẩm vật lý, tài khoản số và danh mục Game Zone có bản quyền.',
      },
      news_section: {
        name: 'Tin tức',
        description: 'Khối tin tức nằm gần chân trang, cập nhật các bài viết sự kiện, tin tức game và cẩm nang mua sắm mới nhất.',
      },
      floating_notification: {
        name: 'Thông báo nổi sao chép giftcode',
        description: 'Cửa sổ thông báo ghim tại góc dưới màn hình, hiển thị đơn hàng thành công theo thời gian thực và hỗ trợ sao chép mã nhanh.',
      },
      footer: {
        name: 'Chân trang',
        description: 'Khối chân trang ghim ở đáy website, chứa thông tin pháp lý sàn, chính sách bảo chứng giao dịch và liên hệ hỗ trợ.',
      },
    },
    subsections: {
      nav_home: {
        name: 'Trang Chủ Sàn',
        description: 'Nút điều hướng về trang chủ sàn thương mại điện tử {brandName}.',
      },
      nav_store: {
        name: 'Cửa Hàng Đa Ngành',
        description: 'Nút mở danh mục các gian hàng và sản phẩm chính hãng toàn sàn.',
      },
      nav_seller: {
        name: 'Kênh Người Bán',
        description: 'Nút truy cập cổng quản trị gian hàng và mở bán hàng dành cho đối tác.',
      },
      nav_account: {
        name: 'Tài Khoản & Ví',
        description: 'Nút mở hồ sơ cá nhân, số dư ví {coreUnit} và lịch sử giao dịch.',
      },
      nav_game_zone: {
        name: 'Game Zone',
        description: 'Nút chuyển nhanh sang phân khu 593 tựa game có giấy phép ABEI.',
      },
      nav_missions: {
        name: 'Nhiệm Vụ',
        description: 'Nút mở trung tâm nhiệm vụ điểm danh và săn thưởng {coreUnit} hàng ngày.',
      },
      nav_telegram: {
        name: 'Telegram',
        description: 'Nút kết nối cộng đồng game thủ và kênh nhận thông báo bot Telegram.',
      },
      nav_a_z: {
        name: 'Mục Lục A-Z',
        description: 'Nút tra cứu danh bạ toàn bộ tựa game theo bảng chữ cái A-Z.',
      },
      nav_submit_code: {
        name: 'Gửi Mã Mới',
        description: 'Nút mở cửa sổ gửi giftcode cộng đồng đóng góp nhận thưởng.',
      },
      shortcut_instant_delivery: {
        name: 'Giao Mã 0s',
        description: 'Lối tắt mở tủ mã cá nhân và xem các đơn hàng giao mã tự động tức thì.',
      },
      shortcut_courier_shipping: {
        name: 'Giao Bưu Chính',
        description: 'Lối tắt cuộn nhanh xuống danh mục hàng vật lý vận chuyển bưu điện.',
      },
      shortcut_protection_168h: {
        name: 'Bảo hộ 48h / 168h',
        description: 'Lối tắt mở chính sách bảo hộ Ví Core: 48 giờ cho hàng số và 168 giờ cho hàng vật lý.',
      },
      shortcut_digital_deals: {
        name: 'Ưu Đãi Số',
        description: 'Lối tắt lọc nhanh kho ưu đãi sản phẩm số giao mã tự động 0s.',
      },
      shortcut_deal_hunter: {
        name: 'Săn Giá Link',
        description: 'Lối tắt mở công cụ săn giá và so sánh ưu đãi đa nền tảng.',
      },
      shortcut_telegram_bot: {
        name: 'Bot Mua Nhanh',
        description: 'Lối tắt mở hướng dẫn kết nối và mua hàng tự động qua Bot Telegram 24/7.',
      },
      shortcut_open_shop: {
        name: 'Mở Shop 0đ',
        description: 'Lối tắt truy cập Kênh Người Bán để mở gian hàng số miễn phí.',
      },
      shortcut_vietqr_topup: {
        name: 'Nạp VietQR',
        description: 'Lối tắt mở cửa sổ nạp tiền tự động qua mã VietQR chuẩn ngân hàng.',
      },
      shortcut_lucky_wheel: {
        name: 'Vòng Quay Xu',
        description: 'Lối tắt tham gia vòng quay may mắn trúng xu {coreUnit} và quà tặng sàn.',
      },
      shortcut_vouchers: {
        name: 'Mã Giảm Giá',
        description: 'Lối tắt mở kho voucher Shopee đa tầng và mã giảm giá toàn sàn.',
      },
      shortcut_game_zone: {
        name: 'Game Zone',
        description: 'Lối tắt chuyển vào khu vực game bản quyền và săn giftcode miễn phí.',
      },
      shortcut_support_247: {
        name: 'Hỗ Trợ 24/7',
        description: 'Lối tắt mở kênh liên hệ chăm sóc khách hàng và giải quyết khiếu nại.',
      },
      cat_all: {
        name: 'Tất Cả',
        description: 'Tab hiển thị toàn bộ các sản phẩm thuộc mọi ngành hàng trên sàn.',
      },
      cat_software_keys: {
        name: 'Phần Mềm & Key Bản Quyền',
        description: 'Tab lọc phần mềm bản quyền, mã key Windows, Office, VPN và kích hoạt tự động.',
      },
      cat_ai_tools: {
        name: 'Tài Khoản AI & Công Cụ Pro',
        description: 'Tab lọc tài khoản AI (ChatGPT, Claude, Gemini, Cursor) và công cụ SaaS Pro.',
      },
      cat_agent_resources: {
        name: 'API, Proxy & Tài Nguyên Agent',
        description: 'Tab lọc API credits, proxy, token thuê giờ, MCP và tài nguyên cho AI Agent.',
      },
      cat_code_templates: {
        name: 'Mã Nguồn, Bot & Script',
        description: 'Tab lọc source code, bot tự động hóa, script, plugin và theme web.',
      },
      cat_work_templates: {
        name: 'Mẫu Notion, Excel & Công Việc',
        description: 'Tab lọc template Notion, Excel/Sheets, slide thuyết trình và bộ prompt làm việc.',
      },
      cat_design_media: {
        name: 'Thiết Kế, Đồ Họa & Media',
        description: 'Tab lọc bộ UI/Figma, PSD, font chữ, preset màu, âm thanh và tài nguyên video.',
      },
      cat_ebooks_courses: {
        name: 'Khóa Học, Ebook & Tài Liệu',
        description: 'Tab lọc khóa học trực tuyến, ebook PDF, cẩm nang và tài liệu chuyên sâu.',
      },
      cat_vouchers_cards: {
        name: 'Voucher, Thẻ Nạp & Giftcode',
        description: 'Tab lọc e-voucher, thẻ nạp game, Steam/Apple gift card và mã ưu đãi số.',
      },
      cat_tickets_vip: {
        name: 'Vé Sự Kiện, VIP & Giải Trí',
        description: 'Tab lọc vé sự kiện điện tử, gói giải trí streaming VIP, nhạc và phim bản quyền.',
      },
      cat_other_digital: {
        name: 'Sản Phẩm Số Khác',
        description: 'Tab lọc các dịch vụ số, tiện ích trực tuyến và sản phẩm kỹ thuật số khác.',
      },
      cat_software_ai: {
        name: 'Phần Mềm & AI',
        description: 'Tab lọc phần mềm bản quyền, công cụ AI và gói SaaS.',
      },
      cat_accounts_keys: {
        name: 'Tài Khoản & Key',
        description: 'Tab lọc tài khoản nâng cấp và mã key kích hoạt bản quyền.',
      },
      cat_evouchers: {
        name: 'Thẻ Quà & Voucher',
        description: 'Tab lọc e-voucher, thẻ quà tặng và vé dịch vụ điện tử.',
      },
      cat_fashion: {
        name: 'Thời Trang & Phụ Kiện',
        description: 'Tab lọc các sản phẩm áo quần, giày dép, túi xách và phụ kiện nam nữ.',
      },
      cat_beauty: {
        name: 'Mỹ Phẩm & Sắc Đẹp',
        description: 'Tab lọc các sản phẩm chăm sóc da mặt, trang điểm và nước hoa cao cấp.',
      },
      cat_tech: {
        name: 'Thiết Bị Số & Công Nghệ',
        description: 'Tab lọc các thiết bị điện thoại, cáp sạc, tai nghe và phụ kiện máy tính.',
      },
      cat_services: {
        name: 'Khóa Học & Dịch Vụ',
        description: 'Tab lọc các khóa học trực tuyến, tài khoản phần mềm và dịch vụ số.',
      },
      cat_gaming: {
        name: 'Gaming & Thẻ Nạp',
        description: 'Tab lọc các sản phẩm thẻ cào game, tài khoản VIP và vật phẩm game.',
      },
      sort_bar: {
        name: 'Thanh Sắp Xếp (Mới nhất / Bán chạy)',
        description: 'Cụm nút chuyển đổi thứ tự sắp xếp sản phẩm theo Mới nhất hoặc Bán chạy nhất.',
      },
    },
  },
} as const;

export const HOMEPAGE_SECTIONS_EN_LOCALE = {
  homepageSectionsModule: {
    newSubsection: 'New Subsection',
    groups: {
      navigation: 'Navigation Bar',
      shortcuts: 'Quick Service Shortcuts',
      shortcutsRegistry: 'Quick Shortcuts',
      categories: 'Mall Category Tabs',
      categoriesRegistry: 'Category Tabs',
      sorting: 'Product Sorting Controls',
      sortingRegistry: 'Sorting Bar',
      custom: 'Custom Group',
      customItems: 'Custom Items',
      shortcutsShort: 'Quick Shortcuts',
    },
    sections: {
      top_announcement: {
        name: 'Top Announcement Bar',
        description: 'Announcement bar pinned at the very top of the storefront, displaying promotional notices, hotline, and mall status.',
      },
      main_hero_banner: {
        name: 'Hero Banner Carousel',
        description: 'Hero banner carousel located directly below the search bar, highlighting headline shopping campaigns and major deals.',
      },
      categories_grid: {
        name: 'Categories Grid',
        description: 'Category grid situated directly below the hero banner, providing quick navigation to fashion, beauty, and digital goods.',
      },
      flash_sale: {
        name: 'Flash Sale',
        description: 'Flash sale section positioned in the center of the homepage, featuring real-time countdown and heavily discounted products.',
      },
      vouchers_section: {
        name: 'Vouchers & Discounts',
        description: 'Voucher promotional banner located after Flash Sale, featuring Digital Platform Vouchers and Store Vouchers across the marketplace.',
      },
      games_and_codes: {
        name: 'Game Zone & Giftcodes',
        description: 'Multi-industry merchandise showcase in the page body, categorizing physical goods, digital accounts, and licensed games.',
      },
      news_section: {
        name: 'News & Articles',
        description: 'Featured news section positioned near the footer, highlighting event updates, gaming articles, and shopping guides.',
      },
      floating_notification: {
        name: 'Floating Giftcode Notification',
        description: 'Floating popup pinned to the corner of the screen, showcasing real-time order alerts and enabling quick code copying.',
      },
      footer: {
        name: 'Footer',
        description: 'Four-column footer anchored at the bottom of the page, presenting platform credentials, escrow policy, and support links.',
      },
    },
    subsections: {
      nav_home: {
        name: 'Mall Home',
        description: 'Navigation link to {brandName} marketplace homepage.',
      },
      nav_store: {
        name: 'Multi-Industry Store',
        description: 'Navigation link to multi-industry official stores and products.',
      },
      nav_seller: {
        name: 'Seller Center',
        description: 'Portal access for seller management and vendor onboarding.',
      },
      nav_account: {
        name: 'Account & Wallet',
        description: 'Access user profile, {coreUnit} wallet balance, and transaction history.',
      },
      nav_game_zone: {
        name: 'Game Zone',
        description: 'Quick link to the licensed 593-game portal and game catalog.',
      },
      nav_missions: {
        name: 'Missions',
        description: 'Daily check-in quests and {coreUnit} reward center.',
      },
      nav_telegram: {
        name: 'Telegram',
        description: 'Connect to Telegram gaming community and instant notification bot.',
      },
      nav_a_z: {
        name: 'A-Z Index',
        description: 'Comprehensive alphabetical directory of all licensed games.',
      },
      nav_submit_code: {
        name: 'Submit Code',
        description: 'Action button to contribute community giftcodes and earn rewards.',
      },
      shortcut_instant_delivery: {
        name: 'Instant Delivery 0s',
        description: 'Quick shortcut to view auto-delivered digital codes and orders.',
      },
      shortcut_courier_shipping: {
        name: 'Courier Shipping',
        description: 'Quick shortcut scrolling down to physical courier-shipped goods.',
      },
      shortcut_protection_168h: {
        name: '48h / 168h Protection',
        description: 'Shortcut to Core Wallet escrow policy: 48h for digital goods and 168h for physical parcels.',
      },
      shortcut_digital_deals: {
        name: 'Digital Deals',
        description: 'Quick shortcut filtering instant 0s digital product deals.',
      },
      shortcut_deal_hunter: {
        name: 'Price Hunter',
        description: 'Quick shortcut to multi-platform deal and link price hunter.',
      },
      shortcut_telegram_bot: {
        name: 'Telegram Bot',
        description: 'Quick shortcut to 24/7 automated shopping via Telegram Bot.',
      },
      shortcut_open_shop: {
        name: 'Open Free Shop',
        description: 'Quick shortcut to Seller Center to launch a free digital storefront.',
      },
      shortcut_vietqr_topup: {
        name: 'VietQR Topup',
        description: 'Quick shortcut to bank transfer topup via standard VietQR.',
      },
      shortcut_lucky_wheel: {
        name: 'Lucky Wheel',
        description: 'Shortcut to lucky spin wheel for winning {coreUnit} coins and prizes.',
      },
      shortcut_vouchers: {
        name: 'Vouchers & Coupons',
        description: 'Shortcut to platform coupon vault and multi-tier discount vouchers.',
      },
      shortcut_game_zone: {
        name: 'Game Zone',
        description: 'Shortcut to licensed game portal and free giftcode giveaways.',
      },
      shortcut_support_247: {
        name: '24/7 Support',
        description: 'Shortcut to 24/7 customer care and dispute resolution hotline.',
      },
      cat_all: {
        name: 'All Categories',
        description: 'Category tab displaying all products across all mall industries.',
      },
      cat_software_keys: {
        name: 'Software & License Keys',
        description: 'Filter tab for licensed software, Windows/Office/VPN keys, and instant activations.',
      },
      cat_ai_tools: {
        name: 'AI Accounts & Pro Tools',
        description: 'Filter tab for AI accounts (ChatGPT, Claude, Gemini, Cursor) and Pro SaaS tools.',
      },
      cat_agent_resources: {
        name: 'API, Proxy & Agent Resources',
        description: 'Filter tab for API credits, proxies, tokens, MCP, and AI Agent consumables.',
      },
      cat_code_templates: {
        name: 'Source Code, Bots & Scripts',
        description: 'Filter tab for source code, automation bots, scripts, plugins, and web themes.',
      },
      cat_work_templates: {
        name: 'Notion, Excel & Work Templates',
        description: 'Filter tab for Notion, Excel/Sheets templates, decks, resumes, and prompt packs.',
      },
      cat_design_media: {
        name: 'Design, Graphics & Media',
        description: 'Filter tab for UI/Figma kits, PSD assets, fonts, presets, audio, and video media.',
      },
      cat_ebooks_courses: {
        name: 'Courses, Ebooks & Guides',
        description: 'Filter tab for online courses, PDF ebooks, handbooks, and learning guides.',
      },
      cat_vouchers_cards: {
        name: 'Vouchers, Top-Up & Giftcodes',
        description: 'Filter tab for e-vouchers, top-up cards, gift cards, and digital giftcodes.',
      },
      cat_tickets_vip: {
        name: 'Event Tickets, VIP & Entertainment',
        description: 'Filter tab for digital event tickets, VIP streaming subscriptions, and entertainment.',
      },
      cat_other_digital: {
        name: 'Other Digital Goods',
        description: 'Filter tab for online services, digital utilities, and other digital goods.',
      },
      cat_software_ai: {
        name: 'Software & AI',
        description: 'Filter tab for licensed software, AI tools, and SaaS plans.',
      },
      cat_accounts_keys: {
        name: 'Accounts & Keys',
        description: 'Filter tab for premium accounts and official license keys.',
      },
      cat_evouchers: {
        name: 'E-Vouchers & Cards',
        description: 'Filter tab for e-vouchers, gift cards, and digital tickets.',
      },
      cat_fashion: {
        name: 'Fashion & Accessories',
        description: 'Filter tab for apparel, footwear, bags, and fashion accessories.',
      },
      cat_beauty: {
        name: 'Beauty & Cosmetics',
        description: 'Filter tab for skincare, cosmetics, and premium perfumes.',
      },
      cat_tech: {
        name: 'Digital Tech & Gadgets',
        description: 'Filter tab for mobile devices, charging gear, audio, and PC peripherals.',
      },
      cat_services: {
        name: 'Courses & Services',
        description: 'Filter tab for online courses, software licenses, and digital services.',
      },
      cat_gaming: {
        name: 'Gaming & Recharge',
        description: 'Filter tab for gaming recharge cards, VIP accounts, and game items.',
      },
      sort_bar: {
        name: 'Sorting Bar (Newest / Best Selling)',
        description: 'Toggle controls for sorting products by Newest arrival or Best Selling.',
      },
    },
  },
} as const;
