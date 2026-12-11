import React, { useState, useEffect, useMemo } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import { TIER0_RESTRICTED_SCOPES } from '../../shared/tier0Scopes';
import {
  getScopeSecurityTier,
  getHighestScopeTier,
  SCOPE_TIER_LABEL,
  SCOPE_TIER_CHIP_CLASS,
  type ScopeSecurityTier,
} from '../../shared/apiScopeTiers';
import {
  Table,
  LayoutGrid,
  KeyRound,
  Key,
  Shield,
  ShieldCheck,
  Copy,
  Check,
  Plus,
  Trash2,
  Power,
  AlertTriangle,
  Code2,
  BookOpen,
  RefreshCw,
  Terminal,
  CheckCircle2,
  Clock,
  Newspaper,
  Zap,
  Search,
  Layers,
  Sparkles,
  X,
  Hourglass,
  Gamepad2,
  Gift,
  ShoppingBag,
  Users,
  SlidersHorizontal,
  Bot,
  Settings,
  Send,
  Coins,
  CreditCard,
  TrendingUp,
  FileText,
  Tag,
  Wrench,
  Inbox,
  Store,
  BarChart3,
  Boxes,
  Megaphone,
  Globe,
  Mail,
  Star,
  ShieldAlert,
  Truck,
  Ticket,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getActiveBrandIdentity } from '../../utils/brandRuntime';

export type ApiKeyScope =
  | 'TELEGRAM_NOTIFY'
  | 'TELEGRAM_FULL'
  | 'NEWS_FULL'
  | 'EVENTS_FULL'
  | 'GAME_ICONS_FULL'
  | 'MISSIONS_FULL'
  | 'MISSIONS_REVIEW'
  | 'GAMES_FULL'
  | 'GAMES_MANAGE'
  | 'GIVEAWAYS_FULL'
  | 'EVENT_SCHEDULER_FULL'
  | 'STORE_FULL'
  | 'MARKETPLACE_MANAGE'
  | 'MARKETPLACE_FINANCE_MANAGE'
  | 'MARKETPLACE_RATINGS_MANAGE'
  | 'MARKETPLACE_DISPUTES_MANAGE'
  | 'TRUST_MANAGE'
  | 'FIRST_PURCHASE_MANAGE'
  | 'ESCALATING_MANAGE'
  | 'MEMBERS_FULL'
  | 'SHIPPING_MANAGE'
  | 'SHIPPING_FULL'
  | 'CARRIER_API_MANAGE'
  | 'VOUCHERS_MANAGE'
  | 'PRODUCTS_FULL'
  | 'CATEGORIES_FULL'
  | 'PLATFORM_LEADS_FULL'
  | 'UNIVERSAL_MALL_FULL'
  | 'WALLET_MANAGE'
  | 'ORDERS_FULL'
  | 'SEPAY_FULL'
  | 'FREE_CODES_FULL'
  | 'SUBMISSIONS_FULL'
  | 'CONTENT_FULL'
  | 'UTILITIES_FULL'
  | 'GROWTH_FULL'
  | 'DASHBOARD_STATS_FULL'
  | 'INVENTORY_ITEMS_MANAGE'
  | 'MARKETING_FULL'
  | 'CRAWLER_MANAGE'
  | 'NOTIFICATIONS_FULL'
  | 'SECURITY_LOGS_FULL'
  | 'SYSTEM_SETTINGS_FULL'
  | 'HOMEPAGE_SECTIONS_MANAGE'
  | 'BRAND_MANAGE'
  | 'AUTOMATION_CENTER_FULL'
  | 'SUPPLIER_CONNECTORS_FULL'
  | 'SUPPLIER_FULFILLMENT_MANAGE'
  | 'INTERSHOP_AFFILIATE_MANAGE'
  | 'SELLER_SEPAY_MANAGE'
  | 'SELLER_GATEWAYS_MANAGE'
  | 'SELLER_TELEGRAM_BOT_MANAGE'
  | 'SELLER_MEDIA_MANAGE'
  | 'SELLER_VOUCHERS_MANAGE'
  | 'ADMIN_SELLER_VOUCHERS_MANAGE'
  | 'MESSAGES_MANAGE'
  | 'MESSAGES_OVERSIGHT'
  | 'AI_AUTOMATION_MANAGE'
  | 'SCAM_RISK_MANAGE'
  | 'PEER_MARKET_MANAGE'
  | 'PEER_MARKET_DISPUTES_MANAGE'
  | 'SPONSORED_SLOTS_MANAGE'
  | 'DIGITAL_FEATURES_READ'
  | 'DIGITAL_FEATURES_MANAGE'
  | 'DEAL_HUNTER_MANAGE'
  | 'DEAL_HUNTER_SETTLE'
  | 'REVIEWS_MANAGE'
  | 'ORDERS_DISPUTES_MANAGE'
  | 'ESCROW_MANAGE'
  | 'MARKETING_AUDIT_READ'
  | 'TRANSLATIONS_MANAGE'
  | 'FLOATING_NOTIFICATIONS_MANAGE'
  | 'HOMEPAGE_SECTIONS_READ'
  | 'SYSTEM_SETTINGS_READ'
  | 'SYSTEM_DIAGNOSTICS_READ'
  | 'SYSTEM_MAINTENANCE_MANAGE'
  | 'D1_GUARD_MANAGE'
  | 'WALLET_ADJUST_MANAGE'
  | 'UPCOMING_GAMES_FULL'
  | 'BUNDLE_CONTENT_SEO'
  | 'BUNDLE_COMMERCE_OPS'
  | 'BUNDLE_MARKETPLACE_MOD'
  | 'BUNDLE_FINANCE_WALLET'
  | 'BUNDLE_GROWTH_CRM'
  | 'BUNDLE_FULL_OPERATIONS'
  | 'SYNC_FULL' 
  | 'API_KEYS_FULL'
  | 'HISTORY_FULL'
  | 'ADMIN_FULL'
  | string;

export interface RoleBundlePreset {
  id: string;
  labelKey: string;
  isTier0?: boolean;
  scopes: string[];
}

export const ADMIN_ROLE_BUNDLES_UI: RoleBundlePreset[] = [
  {
    id: 'BUNDLE_CONTENT_SEO',
    labelKey: 'apiKeys.bundleContentSeo',
    scopes: [
      'BUNDLE_CONTENT_SEO',
      'GAMES_FULL',
      'GAME_ICONS_FULL',
      'UPCOMING_GAMES_FULL',
      'FREE_CODES_FULL',
      'SUBMISSIONS_FULL',
      'NEWS_FULL',
      'EVENTS_FULL',
      'CONTENT_FULL',
      'TRANSLATIONS_MANAGE',
      'HOMEPAGE_SECTIONS_READ',
      'HOMEPAGE_SECTIONS_MANAGE',
      'FLOATING_NOTIFICATIONS_MANAGE',
      'CRAWLER_MANAGE',
      'EVENT_SCHEDULER_FULL',
      'GIVEAWAYS_FULL',
    ],
  },
  {
    id: 'BUNDLE_COMMERCE_OPS',
    labelKey: 'apiKeys.bundleCommerceOps',
    scopes: [
      'BUNDLE_COMMERCE_OPS',
      'STORE_FULL',
      'PRODUCTS_FULL',
      'CATEGORIES_FULL',
      'INVENTORY_ITEMS_MANAGE',
      'UTILITIES_FULL',
      'ORDERS_FULL',
      'ORDERS_DISPUTES_MANAGE',
      'SHIPPING_FULL',
      'VOUCHERS_MANAGE',
      'ADMIN_SELLER_VOUCHERS_MANAGE',
      'FIRST_PURCHASE_MANAGE',
      'ESCALATING_MANAGE',
      'REVIEWS_MANAGE',
      'DEAL_HUNTER_MANAGE',
    ],
  },
  {
    id: 'BUNDLE_MARKETPLACE_MOD',
    labelKey: 'apiKeys.bundleMarketplaceMod',
    scopes: [
      'BUNDLE_MARKETPLACE_MOD',
      'MARKETPLACE_MANAGE',
      'MARKETPLACE_DISPUTES_MANAGE',
      'MARKETPLACE_RATINGS_MANAGE',
      'SCAM_RISK_MANAGE',
      'INTERSHOP_AFFILIATE_MANAGE',
      'PEER_MARKET_MANAGE',
      'PEER_MARKET_DISPUTES_MANAGE',
      'SPONSORED_SLOTS_MANAGE',
      'DIGITAL_FEATURES_READ',
      'DIGITAL_FEATURES_MANAGE',
      'DEAL_HUNTER_MANAGE',
      'MESSAGES_MANAGE',
    ],
  },
  {
    id: 'BUNDLE_FINANCE_WALLET',
    labelKey: 'apiKeys.bundleFinanceWallet',
    isTier0: true,
    scopes: [
      'BUNDLE_FINANCE_WALLET',
      'WALLET_MANAGE',
      'WALLET_ADJUST_MANAGE',
      'SEPAY_FULL',
      'MARKETPLACE_FINANCE_MANAGE',
      'ESCROW_MANAGE',
      'SELLER_SEPAY_MANAGE',
      'SELLER_GATEWAYS_MANAGE',
      'DASHBOARD_STATS_FULL',
    ],
  },
  {
    id: 'BUNDLE_GROWTH_CRM',
    labelKey: 'apiKeys.bundleGrowthCrm',
    scopes: [
      'BUNDLE_GROWTH_CRM',
      'MEMBERS_FULL',
      'MISSIONS_FULL',
      'MISSIONS_REVIEW',
      'GROWTH_FULL',
      'MARKETING_FULL',
      'MARKETING_AUDIT_READ',
      'NOTIFICATIONS_FULL',
      'TELEGRAM_FULL',
      'TELEGRAM_NOTIFY',
      'PLATFORM_LEADS_FULL',
      'AI_AUTOMATION_MANAGE',
      'SUPPLIER_CONNECTORS_FULL',
      'SUPPLIER_FULFILLMENT_MANAGE',
    ],
  },
  {
    id: 'BUNDLE_FULL_OPERATIONS',
    labelKey: 'apiKeys.bundleFullOps',
    scopes: ['BUNDLE_FULL_OPERATIONS'],
  },
];

export interface ScopeOption {
  id: string;
  name: string;
  category: string;
  description: string;
  color: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  icon: any;
}

export const ALL_API_SCOPES: ScopeOption[] = [
  {
    id: 'DEAL_HUNTER_MANAGE',
    name: 'Săn Giá Shopee/TikTok — Quản Trị Công Tắc & Kho Deal (Deal Hunter Manage)',
    category: 'Sàn TMĐT',
    description: 'Quản trị 5 công tắc cách thức giảm giá, 4 cổng API đối chiếu (/api/admin/deal-hunter/settings), duyệt/khóa nóng/override từng Shop Con (/sellers), kho Deal & Mã giảm giá toàn sàn (/catalog) và xem sổ đối soát click/đơn (/conversions).',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Sparkles,
  },
  {
    id: 'DEAL_HUNTER_SETTLE',
    name: 'Săn Giá Shopee/TikTok — Duyệt Giải Ngân Hoàn Ví Core (Deal Hunter Settle — Tier-0)',
    category: 'Tài Chính',
    description: 'Quyền Tier-0 duyệt giải ngân đối soát 2 bước (POST /api/admin/deal-hunter/conversions action=approve_settle|reject) cộng Core nguyên tử vào Ví Thành Viên & Ví Seller.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Coins,
  },
  {
    id: 'DIGITAL_FEATURES_READ',
    name: 'Tính Năng Hàng Số — Chỉ Đọc (Digital Features Read)',
    category: 'Sàn TMĐT',
    description: 'Đọc trạng thái 7 cờ tính năng hàng số (/api/admin/digital-features), danh mục so sánh chuẩn hóa (/catalog-items), liên kết chào giá (/offer-links) và nhật ký audit cấu hình (/audit).',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: Shield,
  },
  {
    id: 'DIGITAL_FEATURES_MANAGE',
    name: 'Tính Năng Hàng Số — Quản Trị & Công Tắc (Digital Features Manage)',
    category: 'Sàn TMĐT',
    description: 'Bật/tắt 7 công tắc tính năng hàng số có kiểm soát phiên bản (PATCH /api/admin/digital-features/:key), tạo/cập nhật danh mục so sánh chuẩn hóa và duyệt/từ chối liên kết chào giá giữa các shop.',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: Zap,
  },
  {
    id: 'SPONSORED_SLOTS_MANAGE',
    name: 'Slot Tài Trợ & Đấu Giá Vị Trí Nổi Bật (Sponsored Slots & Auctions)',
    category: 'Sàn TMĐT',
    description: 'Quản trị cấu hình 3 khu vực quảng cáo (/api/admin/sponsored/overview, /config, /zones/:id), duyệt/từ chối/AI thẩm định chiến dịch (/campaigns/:id/review, /ai-review), chốt phiên đấu giá (/auctions/settle), tặng Slot 0đ (/grant-free), Allowlist tên miền ngoài & Voucher Quảng Cáo.',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Sparkles,
  },
  {
    id: 'PEER_MARKET_MANAGE',
    name: 'Mua Bán Trực Tiếp 0 ₫ (Cấu Hình Thí Điểm & Theo Dõi Phễu)',
    category: 'Sàn TMĐT',
    description: 'Quản lý cờ thí điểm (/api/admin/peer-market/config), danh sách người bán thí điểm (/pilot-sellers) và số liệu phễu Mua bán trực tiếp 0 ₫ phí sàn (tách biệt hoàn toàn khỏi doanh thu đơn shop/Core).',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'PEER_MARKET_DISPUTES_MANAGE',
    name: 'Xử Lý Sự Cố Mua Bán Trực Tiếp 0 ₫ (Peer Trade Reports)',
    category: 'Sàn TMĐT',
    description: 'Xem danh sách báo cáo sự cố (/api/admin/peer-market/reports) và ghi kết quả xử lý có kiểm toán (/api/admin/peer-market/reports/:id/resolve) kèm giữ/mở lại tin đăng.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SCAM_RISK_MANAGE',
    name: 'Cảnh Báo Lừa Đảo (Chấm Điểm Rủi Ro, Queues & Import CSV)',
    category: 'Sàn TMĐT',
    description: 'Quản lý cấu hình ngưỡng rủi ro lừa đảo (/api/admin/scam-risk/config), import CSV hàng loạt (/import-csv), tra cứu định danh băm (/lookup), duyệt queue (/queue), chạy backfill (/backfill), đồng bộ Cloudflare Queue (/sync-queue), và xem nhật ký (/logs).',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'AI_AUTOMATION_MANAGE',
    name: 'AI Tự Động Hóa (CSKH 24/7 & Tự Duyệt Sản Phẩm Gemini)',
    category: 'Sàn TMĐT',
    description: 'Cấu hình AI CSKH 24/7, gọi AI soạn nháp trả lời (/api/admin/messages/:id/ai-draft), chạy AI tự duyệt sản phẩm (/api/admin/seller-products/:id/ai-review, /ai-scan-pending), và xem nhật ký quyết định (/api/admin/ai/*).',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: Sparkles,
  },
  {
    id: 'MESSAGES_OVERSIGHT',
    name: 'Giám Sát Tin Nhắn Toàn Sàn (Chủ Web Oversight)',
    category: 'Sàn TMĐT',
    description: 'Quyền Chủ Web (Super Admin): Bật/tắt chế độ Giám Sát Toàn Sàn (mặc định tắt), xem mọi hội thoại Khách ↔ Shop, Mở khóa phòng và Ẩn tin vi phạm (/api/admin/messages/oversight-setting).',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'MESSAGES_MANAGE',
    name: 'Trung Tâm Nhắn Tin Sàn (Platform Messaging API)',
    category: 'Sàn TMĐT',
    description: 'Quản lý hộp thư hỗ trợ Khách ↔ Admin, Gian hàng ↔ Admin, đối soát tranh chấp và khóa phòng chat vi phạm (/api/admin/messages/*).',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Send,
  },
  {
    id: 'SELLER_GATEWAYS_MANAGE',
    name: 'Cổng Thanh Toán Gian Hàng (SePay & MoMo Business API)',
    category: 'Sàn TMĐT',
    description: 'Quản trị thống nhất các cổng thanh toán trực tiếp từng Shop (/api/admin/seller-sepay/*, /api/admin/seller-momo/*): bật/tắt toàn sàn, cấu hình % phí MoMo ước tính, khóa/mở khóa cổng shop vi phạm và đối soát IPN.',
    color: 'fuchsia',
    badgeBg: 'bg-fuchsia-500/10',
    badgeText: 'text-fuchsia-500',
    badgeBorder: 'border-fuchsia-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SELLER_SEPAY_MANAGE',
    name: 'Cổng SePay Riêng Gian Hàng (Seller Direct SePay API)',
    category: 'Sàn TMĐT',
    description: 'Quản trị cổng SePay & Thu tiền theo ngày toàn sàn: giám sát đối soát DIRECT_SEPAY, cấu hình % phí/trần công nợ, khóa shop vi phạm, xem thuê bao & nhật ký cảnh báo cắt dịch vụ (/api/admin/seller-sepay/*, /api/admin/seller-sepay/billing*).',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'SELLER_TELEGRAM_BOT_MANAGE',
    name: 'Gian Hàng Bot Telegram Seller (Seller Telegram Bots Governance API)',
    category: 'Sàn TMĐT',
    description: 'Quản trị toàn quyền hệ thống Bot Telegram của các Gian hàng (/api/admin/seller-telegram-bots/*): bật/tắt toàn cục, bật/tắt chế độ duyệt thủ công, phê duyệt/từ chối bot mới, bật/tắt hoặc khóa nóng (admin_locked + deleteWebhook) và kiểm tra getWebhookInfo.',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'AUTOMATION_CENTER_FULL',
    name: 'Trung Tâm Tự Động Hóa (Automation Center API)',
    category: 'Hệ Thống',
    description: 'Toàn quyền kiểm tra trạng thái sức khỏe, test kết nối trực tiếp và cấu hình 6 kênh tích hợp qua /api/admin/automation/*.',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Boxes,
  },
  {
    id: 'SUPPLIER_CONNECTORS_FULL',
    name: 'Nguồn Hàng API Ngoài & Sổ Công Nợ (External Supplier Connector API)',
    category: 'Hệ Thống',
    description: 'Toàn quyền cấu hình nhà cung cấp API ngoài, đồng bộ danh mục chống lỗ, quản lý hạn mức công nợ & quyết toán (/api/admin/suppliers/*).',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Boxes,
  },
  {
    id: 'SUPPLIER_FULFILLMENT_MANAGE',
    name: 'Webhook Thông Báo NCC & Đối Soát (Supplier Fulfillment Webhook API)',
    category: 'Kết Nối',
    description: 'Quản lý webhook ký HMAC-SHA256 thông báo bán hàng, gửi ping test, xem nhật ký và retry gửi lại (/api/admin/suppliers/webhooks/*).',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-500',
    badgeBorder: 'border-teal-500/20',
    icon: Send,
  },
  {
    id: 'INTERSHOP_AFFILIATE_MANAGE',
    name: 'Liên Kết Gian Hàng Nội Bộ (Inter-Shop Affiliate API)',
    category: 'Hệ Thống',
    description: 'Quản lý toàn sàn các cặp liên kết gian hàng (duyệt PENDING_ADMIN, tạo cặp, tạm khóa/thu hồi) và sản phẩm bán lại liên shop (/api/admin/affiliate/*).',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Boxes,
  },
  {
    id: 'TELEGRAM_NOTIFY',
    name: 'Đăng Thông Báo Telegram (Telegram Notify & Followers API)',
    category: 'Kết Nối',
    description: 'Đăng bài viết/giftcode lên Nhóm qua /api/telegram/notify, báo mã mới riêng cho người theo dõi game qua /api/telegram/notify-followers và xả hàng chờ tin tổng hợp qua /api/telegram/send-pending-digest.',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Send,
  },
  {
    id: 'TELEGRAM_FULL',
    name: 'Toàn Quyền Telegram (Telegram Full & Management API)',
    category: 'Kết Nối',
    description: 'Toàn quyền điều hành và quản lý nhóm Telegram qua POST /api/telegram/manage (trạng thái nhóm, admin, tin nhắn webhook, xóa/ghim tin, quản lý thành viên, đổi tên/mô tả, link mời) và đăng bài qua /api/telegram/notify.',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-500',
    badgeBorder: 'border-cyan-500/20',
    icon: Send,
  },
  {
    id: 'NEWS_FULL',
    name: 'Quản Lý Tin Tức & Sự Kiện (News & Events API)',
    category: 'Nội Dung',
    description: 'Thêm mới, chỉnh sửa, xóa bài viết tin tức và toàn quyền đăng, sửa link nguồn, duyệt hàng chờ sự kiện game (/api/events).',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Newspaper,
  },
  {
    id: 'EVENTS_FULL',
    name: 'Quản Lý Sự Kiện Game (Game Events API)',
    category: 'Nội Dung',
    description: 'Toàn quyền đăng, sửa link nguồn, cập nhật cách tham gia, duyệt và xóa sự kiện (/api/events). Dùng chung hoặc kế thừa từ NEWS_FULL.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Zap,
  },
  {
    id: 'GAME_ICONS_FULL',
    name: 'Pipeline Logo & Icon Game (Game Icons API)',
    category: 'Dữ Liệu',
    description: 'Tải file logo thật, tự động đối chiếu Store (CH Play / App Store), xác minh cờ icon_verified và cập nhật bản ghi game (/api/games/upload-icon). Kế thừa từ NEWS_FULL, EVENTS_FULL, GAMES_FULL.',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: Sparkles,
  },
  {
    id: 'MISSIONS_FULL',
    name: 'Quản Lý Nhiệm Vụ (Missions API)',
    category: 'Vận Hành',
    description: 'Tạo chiến dịch, chỉnh sửa, xóa, nạp kho code thưởng, duyệt và từ chối bài nộp của người dùng.',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Layers,
  },
  {
    id: 'MISSIONS_REVIEW',
    name: 'Thẩm Định Nhiệm Vụ AI (Pine AI Reviewer)',
    category: 'Tự Động Hóa AI',
    description: 'Tra cứu danh sách hồ sơ PENDING, gửi kết quả phê duyệt và trả thưởng tự động tức thì.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Bot,
  },
  {
    id: 'GAMES_FULL',
    name: 'Kho Giftcode & Tựa Game (Games & Codes API)',
    category: 'Dữ Liệu',
    description: 'Tra cứu, bổ sung giftcode mới, chỉnh sửa thông tin game live (update_game), xóa lẻ mã (delete_codes), đặt icon live (update_icon_live) và đồng bộ danh mục game toàn sàn.',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-500',
    badgeBorder: 'border-teal-500/20',
    icon: Gamepad2,
  },
  {
    id: 'GAMES_MANAGE',
    name: 'Quản Trị Bản Ghi Game (Games Management API)',
    category: 'Dữ Liệu',
    description: 'Toàn quyền tra cứu chi tiết game (get_game), danh sách quản trị (list_games), cập nhật thông tin game live (update_game), xóa lẻ từng mã (delete_codes), đặt icon live (update_icon_live), ẩn/hiện và quản lý giấy phép.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Gamepad2,
  },
  {
    id: 'GIVEAWAYS_FULL',
    name: 'Sự Kiện Giật Code (Giveaways API)',
    category: 'Vận Hành',
    description: 'Cài đặt chiến dịch giật code, nạp mã kho, điều chỉnh thông số mô phỏng hiển thị.',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Gift,
  },
  {
    id: 'EVENT_SCHEDULER_FULL',
    name: 'Lịch Sự Kiện & Đếm Ngược (Event Scheduler API)',
    category: 'Vận Hành',
    description: 'Toàn quyền tạo lịch đếm ngược tự động, lên lịch phát code/flash sale, bật tắt trạng thái và ghim banner.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Clock,
  },
  {
    id: 'STORE_FULL',
    name: 'Kho Code Bán & Gói Sản Phẩm (Store & Paid Codes API)',
    category: 'Thương Mại & Kho',
    description: 'Toàn quyền quản trị gói sản phẩm bán, kho mã code bán, tiện ích và đơn hàng kho sàn (/api/store/manage, /api/admin/store/*, /api/admin/utilities/*). Tách biệt an toàn khỏi Thành viên và Ví tiền.',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-400',
    badgeBorder: 'border-purple-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'MARKETPLACE_MANAGE',
    name: 'Quản Lý Sàn TMĐT & Gian Hàng (Marketplace & Sellers API)',
    category: 'Thương Mại & Kho',
    description: 'Toàn quyền duyệt hồ sơ mở gian hàng (TRIAL, REJECT, REQUEST_INFO, SUSPEND), duyệt sản phẩm người bán mở bán, cấu hình hạn mức thử việc và giám sát chất lượng kho mã sàn TMĐT.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/20',
    icon: Store,
  },
  {
    id: 'TRUST_MANAGE',
    name: 'Quản Trị Điểm Uy Tín 2 Chiều (Two-Way Trust & Reputation API)',
    category: 'Thương Mại & Kho',
    description: 'Quyền đặc biệt xem nhật ký và điều chỉnh thủ công Điểm Uy Tín Gian Hàng & Người Mua (POST /api/admin/trust/adjust). Mặc định chỉ cấp cho Super Admin hoặc Khóa API được ủy quyền rõ ràng.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'MARKETPLACE_FINANCE_MANAGE',
    name: 'Tài Chính & Đối Soát Sàn TMĐT (Marketplace Finance & Reconciliation API)',
    category: 'Thương Mại & Kho',
    description: 'Toàn quyền quản trị tài chính sàn TMĐT: Giám sát sổ cái 3 ngăn, đối soát 3 nguồn (sổ đơn - SePay - sổ cái), giải ngân đơn hết giữ, duyệt và xác nhận chi trả rút tiền, xử lý ngoại lệ webhook.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: Coins,
  },
  {
    id: 'MARKETPLACE_RATINGS_MANAGE',
    name: 'Kiểm Duyệt Đánh Giá Sàn (Marketplace Ratings Moderation API)',
    category: 'Thương Mại & Kho',
    description: 'Toàn quyền tra cứu danh sách đánh giá gian hàng, phê duyệt (APPROVED) hiển thị công khai hoặc từ chối (REJECTED) kèm lý do qua /api/admin/seller-ratings.',
    color: 'yellow',
    badgeBg: 'bg-yellow-500/10',
    badgeText: 'text-yellow-400',
    badgeBorder: 'border-yellow-500/20',
    icon: Star,
  },
  {
    id: 'MARKETPLACE_DISPUTES_MANAGE',
    name: 'Xử Lý Khiếu Nại Sàn (Marketplace Disputes Resolution API)',
    category: 'Thương Mại & Kho',
    description: 'Toàn quyền điều hành khiếu nại sàn TMĐT: Xem chi tiết tranh chấp, giám sát cờ lạm dụng, và ra quyết định xử lý (Hoàn tiền REFUND, Đổi mã REPLACE, Từ chối REJECT) qua /api/admin/seller-disputes.',
    color: 'red',
    badgeBg: 'bg-red-500/10',
    badgeText: 'text-red-400',
    badgeBorder: 'border-red-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'FIRST_PURCHASE_MANAGE',
    name: 'Ưu Đãi Mua Lần Đầu (First Purchase Offer API)',
    category: 'Thương Mại & Kho',
    description: 'Quản trị chiến dịch ưu đãi mua lần đầu (bật/tắt, giá ưu đãi, trần giá gốc, danh sách gói loại trừ, yêu cầu xác minh email), xem lượt đã dùng và đặt lại quyền ưu đãi cho thành viên qua /api/admin/first-purchase.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-400',
    badgeBorder: 'border-rose-500/20',
    icon: Sparkles,
  },
  {
    id: 'ESCALATING_MANAGE',
    name: 'Quản Lý Nâng Giá (Escalating Price API)',
    category: 'Thương Mại & Kho',
    description: 'Tra cứu danh sách gói đang bật Nâng Giá (/api/admin/escalating/packages), xem lịch sử mua hàng theo thang giá (/api/admin/escalating/history), và đặt lại thang giá về mốc ban đầu (/api/admin/escalating/reset).',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/20',
    icon: SlidersHorizontal,
  },
  {
    id: 'MEMBERS_FULL',
    name: 'Quản Lý Thành Viên (Members API)',
    category: 'Hệ Thống',
    description: 'Tra cứu thông tin tài khoản, xem danh sách thành viên, cập nhật thông tin cơ bản và khóa/mở tài khoản (/api/admin/members/*). Điều chỉnh số dư thủ công tách riêng sang WALLET_ADJUST_MANAGE.',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Users,
  },
  {
    id: 'WALLET_MANAGE',
    name: 'Quản Lý Ví & Giao Dịch (Wallets & Balance API)',
    category: 'Tài Chính & Ví',
    description: 'Toàn quyền tra cứu lịch sử giao dịch ví toàn sàn (/api/admin/wallets/transactions), xem chi tiết số dư thành viên (/api/admin/wallets/:memberId) và duyệt nạp tiền thủ công.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: Coins,
  },
  {
    id: 'ORDERS_FULL',
    name: 'Quản Lý Đơn Hàng Hợp Nhất & Hoàn Tiền (Unified Orders & Refunds API)',
    category: 'Thương Mại & Kho',
    description:
      'Tra cứu phân trang SQL toàn bộ đơn hàng nền tảng & gian hàng (/api/admin/orders?source=ALL|PLATFORM|MARKETPLACE&status=...&paymentMethod=...&paymentGroup=VIETQR|WALLET&orderType=PHYSICAL|DIGITAL&page=1&limit=25), xem chi tiết kèm mã kho (/api/admin/orders/:id) và hoàn tiền (/api/admin/orders/:id/refund).',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-400',
    badgeBorder: 'border-amber-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'SEPAY_FULL',
    name: 'Liên Kết SePay & Đối Soát (SePay Transactions & Config API)',
    category: 'Tài Chính & Ví',
    description: 'Xem lịch sử biến động số dư SePay D1 (/api/admin/sepay/transactions) và đọc/ghi cấu hình kết nối tài khoản ngân hàng SePay (/api/admin/sepay/config).',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-400',
    badgeBorder: 'border-teal-500/20',
    icon: CreditCard,
  },
  {
    id: 'FREE_CODES_FULL',
    name: 'Quản Lý Code Miễn Phí (Free Giftcodes API)',
    category: 'Dữ Liệu',
    description: 'Toàn quyền tra cứu danh sách (/api/admin/free-codes), thêm mới, cập nhật và xóa mã giftcode miễn phí (kèm xóa hàng loạt).',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-400',
    badgeBorder: 'border-indigo-500/20',
    icon: Tag,
  },
  {
    id: 'SUBMISSIONS_FULL',
    name: 'Duyệt Giftcode Khách & Báo Lỗi / Đánh Giá (Submissions & Moderation API)',
    category: 'Vận Hành',
    description: 'Xem và duyệt giftcode khách đóng góp (/api/admin/submissions), quản lý báo mã lỗi một chạm (/api/admin/code-reports) và duyệt/từ chối bình luận, đánh giá game (/api/admin/comments).',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-400',
    badgeBorder: 'border-sky-500/20',
    icon: Inbox,
  },
  {
    id: 'CONTENT_FULL',
    name: 'Quản Lý Nội Dung CMS Web (Web Content CMS API)',
    category: 'Nội Dung',
    description: 'Xem và cập nhật các khối nội dung, banner chiến dịch, thông báo nổi và chân trang website qua /api/admin/content.',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-400',
    badgeBorder: 'border-purple-500/20',
    icon: FileText,
  },
  {
    id: 'UTILITIES_FULL',
    name: 'Quản Lý Gói Tiện Ích & Kho (Utilities Management API)',
    category: 'Thương Mại & Kho',
    description: 'Tạo mới, chỉnh sửa, xóa vĩnh viễn và cập nhật kho hàng gói tiện ích qua /api/admin/utilities (kèm cờ ưu đãi mua lần đầu).',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-400',
    badgeBorder: 'border-cyan-500/20',
    icon: Wrench,
  },
  {
    id: 'GROWTH_FULL',
    name: 'Cấu Hình Tăng Trưởng & Viral (Growth & Gamification API)',
    category: 'Vận Hành',
    description: 'Đọc và cập nhật các thông số tăng trưởng, gamification (vòng quay, điểm danh, nạp đầu, đua top) qua /api/admin/growth.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: TrendingUp,
  },
  {
    id: 'DASHBOARD_STATS_FULL',
    name: 'Báo Cáo & Thống Kê Tổng Quan (Dashboard Stats API)',
    category: 'Báo Cáo & Thống Kê',
    description: 'Truy xuất toàn bộ số liệu thống kê thời gian thực: doanh thu đơn hàng, dòng tiền SePay, số dư ví thành viên, dung lượng kho code bán, tổng thành viên và bài nộp nhiệm vụ qua GET /api/admin/dashboard/stats.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-400',
    badgeBorder: 'border-emerald-500/20',
    icon: BarChart3,
  },
  {
    id: 'INVENTORY_ITEMS_MANAGE',
    name: 'Nạp Kho Mã Bán Theo Lô & Quản Lý Mã Kho Bán (Inventory Codes API)',
    category: 'Thương Mại & Kho',
    description: 'Quản lý mã code thực tế trong từng gói sản phẩm bán: lấy danh sách mã kèm trạng thái AVAILABLE/SOLD (/api/admin/store/products/:id/codes), nạp kho hàng loạt mã chống trùng lặp, và xóa mã chưa bán tự động cập nhật base_stock.',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-400',
    badgeBorder: 'border-purple-500/20',
    icon: Boxes,
  },
  {
    id: 'MARKETING_FULL',
    name: 'Quản Trị Tiếp Thị & Sự Kiện Ảo FOMO (Marketing & FOMO Events API)',
    category: 'Tiếp Thị & FOMO',
    description: 'Đọc/ghi cấu hình pop-up mua hàng ảo (/api/admin/marketing/config) và kích hoạt broadcast sự kiện mua hàng tức thì lên toàn bộ màn hình người dùng qua POST /api/admin/marketing/trigger.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-400',
    badgeBorder: 'border-rose-500/20',
    icon: Megaphone,
  },
  {
    id: 'CRAWLER_MANAGE',
    name: 'Cấu Hình & Vận Hành Crawler Tự Động (Crawler Sources & Trigger API)',
    category: 'Tự Động Hóa AI',
    description: 'Quản lý danh sách nguồn cào giftcode (/api/admin/crawler/sources) và kích hoạt tác vụ cào mã tức thì theo yêu cầu (/api/admin/crawler/trigger).',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-400',
    badgeBorder: 'border-cyan-500/20',
    icon: Globe,
  },
  {
    id: 'NOTIFICATIONS_FULL',
    name: 'Quản Trị Email & Chiến Dịch Thông Báo (Notifications & Broadcast API)',
    category: 'Thông Báo & Email',
    description: 'Quản lý danh sách người dùng đăng ký nhận tin (/api/admin/notifications/subscribers), gửi email thông báo hàng loạt qua Resend/Brevo (/api/admin/notifications/broadcast), và cấu hình nhà cung cấp email (/api/admin/notifications/settings).',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-400',
    badgeBorder: 'border-indigo-500/20',
    icon: Mail,
  },
  {
    id: 'SECURITY_LOGS_FULL',
    name: 'Tra Cứu Nhật Ký Bảo Mật & Audit Logs (Security & Audit Logs API)',
    category: 'Bảo Mật',
    description: 'Tra cứu lịch sử thao tác quản trị, sự kiện bảo mật hệ thống (/api/admin/security-logs) kèm bộ lọc đa năng (action, actor, severity, date) và cho phép remote agent ghi log kiểm toán.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: ShieldCheck,
  },
  {
    id: 'SYSTEM_SETTINGS_FULL',
    name: 'Cấu Hình Hệ Thống & Bảo Trì (System Settings & Maintenance API)',
    category: 'Hệ Thống',
    description: 'Đọc và cập nhật các thông số hệ thống toàn sàn: bật/tắt chế độ bảo trì, khuyến mãi nạp tiền %, thông báo thanh banner, kênh hỗ trợ Telegram/Zalo qua /api/admin/settings.',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Settings,
  },
  {
    id: 'HOMEPAGE_SECTIONS_MANAGE',
    name: 'Cấu Hình Hiển Thị Trang Chủ (Homepage Sections Layout API)',
    category: 'Giao Diện',
    description: 'Bật/tắt và sắp xếp thứ tự các khối/phần trên trang chủ web khách qua /api/admin/homepage-sections.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: SlidersHorizontal,
  },
  {
    id: 'SYNC_FULL',
    name: 'Đồng Bộ & Sao Lưu (Cloudflare KV/D1 Sync)',
    category: 'Hệ Thống',
    description: 'Đồng bộ hai chiều dữ liệu KV/D1, truy cập snapshot hệ thống và phục hồi sao lưu.',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: RefreshCw,
  },
  {
    id: 'HISTORY_FULL',
    name: 'Lịch Sử Xóa & Khôi Phục (History API)',
    category: 'Vận Hành',
    description: 'Tra cứu danh sách bản ghi đã xóa mềm (game, mã, bài viết, giveaway), thực hiện khôi phục tường minh vào hệ thống.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Trash2,
  },
  {
    id: 'API_KEYS_FULL',
    name: 'Quản Lý Khóa API & Phân Quyền (API Keys Set Permissions)',
    category: 'Bảo Mật',
    description: 'Quyền dùng chính mã API này để tạo khóa mới, set quyền linh hoạt cho các mã API khác.',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: KeyRound,
  },
  {
    id: 'SHIPPING_MANAGE',
    name: 'Quản Lý Vận Chuyển & Đấu Nối Hãng Vận Đơn (GHTK / GHN / Viettel Post)',
    category: 'Vận Chuyển',
    description: 'Cấu hình API kết nối 3 hãng vận chuyển lớn nhất Việt Nam, tự động sinh mã vận đơn và tra cứu hành trình kiện hàng thời gian thực.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Truck,
  },
  {
    id: 'SHIPPING_FULL',
    name: 'Toàn Quyền Vận Chuyển & Cập Nhật Vận Đơn (Shipping Full API)',
    category: 'Vận Chuyển',
    description: 'Tra cứu trạng thái cấu hình vận chuyển, tạo/cập nhật và đối soát vận đơn (/api/admin/orders/:id/shipping, /api/shipping/*).',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Truck,
  },
  {
    id: 'CARRIER_API_MANAGE',
    name: 'Cấu Hình Khóa API Hãng Vận Chuyển & Webhook Secret (Carrier API Manage)',
    category: 'Vận Chuyển',
    description: 'Quyền nhạy cảm cấp cao: lưu khóa API GHTK/GHN/Viettel Post, chuyển chế độ sandbox/production và thay đổi SHIPPING_WEBHOOK_SECRET (PUT /api/admin/shipping/config).',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'VOUCHERS_MANAGE',
    name: 'Quản Lý Mã Giảm Giá Đa Tầng (Shopee Vouchers Management)',
    category: 'Khuyến Mãi',
    description: 'Thêm, sửa, xóa và cấu hình hệ thống mã giảm giá 2 tầng chuyên sản phẩm số: Mã Giảm Giá Sàn và Duyệt Mã Gian Hàng (Shop).',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Ticket,
  },
  {
    id: 'PRODUCTS_FULL',
    name: 'Quản Lý Sản Phẩm & Biến Thể Đa Ngành (Products & Variants API)',
    category: 'Sản Phẩm',
    description: 'Thêm, sửa, xóa sản phẩm đa ngành (vật lý & số), quản lý biến thể màu sắc/size/SKU, cập nhật kho hàng và giá bán.',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'CATEGORIES_FULL',
    name: 'Quản Lý Ngành Hàng & Danh Mục (Categories API)',
    category: 'Sản Phẩm',
    description: 'Quản lý cấu trúc ngành hàng (Thời trang, Mỹ phẩm, Công nghệ, Dịch vụ số, Gaming) và danh mục sản phẩm.',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Layers,
  },
  {
    id: 'PLATFORM_LEADS_FULL',
    name: 'Quản Lý Khách Hàng Nền Tảng B2B (Platform Solutions Leads API)',
    category: 'Doanh Nghiệp',
    description: 'Tra cứu, phân loại và cập nhật tiến trình liên hệ khách hàng doanh nghiệp đăng ký thuê sàn / mở nền tảng riêng.',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Globe,
  },
  {
    id: 'BRAND_MANAGE',
    name: 'Quản Lý Đổi Tên Sàn, Nhãn AI & Đơn Vị Ví (Brand Identity API)',
    category: 'Hệ Thống',
    description: 'Đọc và cập nhật tên sàn, tên ngắn, Cổng Người Bán, nhãn AI, tên đơn vị Ví và nhận diện thương hiệu toàn sàn (/api/admin/brand).',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Sparkles,
  },
  {
    id: 'SELLER_MEDIA_MANAGE',
    name: 'Tải Lên & Phục Vụ Tối Đa 10 Ảnh Sản Phẩm Gian Hàng (Seller Media CDN API)',
    category: 'Gian Hàng & Đối Tác',
    description: 'Tải ảnh WebP (<= 350 KB, khử trùng SHA-256) qua POST /api/seller/media/upload và phân phối qua Edge Cache GET /api/product-media/:file.',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'SELLER_VOUCHERS_MANAGE',
    name: 'Quản Lý Mã Giảm Giá Riêng Từng Gian Hàng (Seller Shop Vouchers API)',
    category: 'Khuyến Mãi',
    description: 'Tạo, bật/tắt và xóa mã giảm giá riêng của từng gian hàng đối tác qua GET/POST/PATCH/DELETE /api/seller/vouchers.',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Ticket,
  },
  {
    id: 'ADMIN_SELLER_VOUCHERS_MANAGE',
    name: 'Kiểm Duyệt Mã Giảm Giá Gian Hàng & Chính Sách Sàn (Admin Seller Vouchers API)',
    category: 'Khuyến Mãi',
    description: 'Duyệt, từ chối, tạm ngưng, ghim nổi bật mã gian hàng và cấu hình chính sách giới hạn voucher qua /api/admin/seller-vouchers.',
    color: 'orange',
    badgeBg: 'bg-orange-500/10',
    badgeText: 'text-orange-500',
    badgeBorder: 'border-orange-500/20',
    icon: Ticket,
  },
  {
    id: 'REVIEWS_MANAGE',
    name: 'Kiểm Duyệt Đánh Giá Sản Phẩm (Product Reviews Moderation API)',
    category: 'Thương Mại & Kho',
    description: 'Tra cứu, phê duyệt, từ chối và xóa đánh giá sản phẩm trên sàn qua /api/admin/reviews, /api/admin/reviews/:id/approve, /reject.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Star,
  },
  {
    id: 'ORDERS_DISPUTES_MANAGE',
    name: 'Xử Lý Tranh Chấp Đơn Hàng (Order Disputes Resolution API)',
    category: 'Thương Mại & Kho',
    description: 'Giải quyết khiếu nại đơn hàng sàn, hoàn tiền hoặc giữ kết quả giao dịch qua POST /api/admin/orders/:id/resolve-dispute.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'ESCROW_MANAGE',
    name: 'Giải Ngân Ký Quỹ Tự Động (Escrow Auto-Release API)',
    category: 'Tài Chính & Ví',
    description: 'Kích hoạt quét và tự động giải ngân các đơn hàng hết hạn giữ tiền ký quỹ (Escrow) qua POST /api/orders/auto-release-escrow.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Coins,
  },
  {
    id: 'WALLET_ADJUST_MANAGE',
    name: 'Điều Chỉnh Số Dư Ví Thủ Công (Manual Core Balance Adjust — Tier-0)',
    category: 'Tài Chính & Ví',
    description: 'Quyền Tier-0 đặc biệt: cộng hoặc trừ thủ công số dư Core của thành viên kèm nhật ký kiểm toán qua POST /api/admin/members/adjust-balance.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'MARKETING_AUDIT_READ',
    name: 'Kiểm Toán Marketing & FOMO — Chỉ Đọc (Marketing Audit Read API)',
    category: 'Tiếp Thị & FOMO',
    description: 'Truy vấn chỉ đọc cấu hình FOMO, trọng số thông báo và danh sách sự kiện gần đây qua /api/crawler/marketing.',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-500',
    badgeBorder: 'border-cyan-500/20',
    icon: Megaphone,
  },
  {
    id: 'TRANSLATIONS_MANAGE',
    name: 'Quản Lý Bản Dịch Nội Dung D1 (Translations CRUD API)',
    category: 'Nội Dung',
    description: 'Tạo, cập nhật và xóa bản dịch nội dung đa ngôn ngữ VI/EN lưu trong D1 qua /api/translations và /api/admin/translations.',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: Globe,
  },
  {
    id: 'FLOATING_NOTIFICATIONS_MANAGE',
    name: 'Quản Lý Thông Báo Nổi & Bảo Trì (Floating Notification API)',
    category: 'Giao Diện',
    description: 'Đọc và cập nhật cấu hình hộp thoại thông báo nổi, lịch phát sóng và thông báo bảo trì qua /api/admin/floating-notification.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Megaphone,
  },
  {
    id: 'HOMEPAGE_SECTIONS_READ',
    name: 'Đọc Bố Cục Trang Chủ (Homepage Sections Read API)',
    category: 'Giao Diện',
    description: 'Chỉ đọc cấu hình hiển thị và thứ tự các khối trên trang chủ qua GET /api/admin/homepage-sections.',
    color: 'teal',
    badgeBg: 'bg-teal-500/10',
    badgeText: 'text-teal-500',
    badgeBorder: 'border-teal-500/20',
    icon: SlidersHorizontal,
  },
  {
    id: 'SYSTEM_SETTINGS_READ',
    name: 'Đọc Cấu Hình Hệ Thống (System Settings Read API)',
    category: 'Hệ Thống',
    description: 'Quyền chỉ đọc các tham số cấu hình không nhạy cảm của hệ thống.',
    color: 'blue',
    badgeBg: 'bg-blue-500/10',
    badgeText: 'text-blue-500',
    badgeBorder: 'border-blue-500/20',
    icon: Settings,
  },
  {
    id: 'SYSTEM_DIAGNOSTICS_READ',
    name: 'Chẩn Đoán Hệ Thống & Kiểm Toán Kho (Diagnostics & Audit Counters API)',
    category: 'Bảo Mật',
    description: 'Kiểm tra trạng thái bảng CSDL D1 (/api/db-status) và chạy kiểm toán đối soát bộ đếm kho (/api/admin/audit-counters).',
    color: 'cyan',
    badgeBg: 'bg-cyan-500/10',
    badgeText: 'text-cyan-500',
    badgeBorder: 'border-cyan-500/20',
    icon: Terminal,
  },
  {
    id: 'SYSTEM_MAINTENANCE_MANAGE',
    name: 'Bảo Trì Hệ Thống & Token Kiểm Toán Tạm (Maintenance — Tier-0)',
    category: 'Bảo Mật',
    description: 'Quyền Tier-0: tạo/thu hồi Token kiểm toán tạm thời (/api/admin/temporary-token), chạy init/schema maintenance (/api/init-database) và tự tái cân bằng kho.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'D1_GUARD_MANAGE',
    name: 'Quản Lý Kill Switch D1 & Hạn Mức Rows Read (D1 Guard — Tier-0)',
    category: 'Bảo Mật',
    description: 'Quyền Tier-0: xem/sửa ngưỡng cảnh báo & ngắt D1 Rows Read, chuyển chế độ AUTO/FORCE_ON/FORCE_OFF và kích hoạt kiểm tra ngay (/api/admin/d1-guard).',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: ShieldAlert,
  },
  {
    id: 'UPCOMING_GAMES_FULL',
    name: 'Quản Lý Game Sắp Ra Mắt (Upcoming Games API)',
    category: 'Dữ Liệu',
    description: 'Thêm, sửa, xóa và cập nhật lịch phát hành các tựa game sắp ra mắt trên sàn.',
    color: 'indigo',
    badgeBg: 'bg-indigo-500/10',
    badgeText: 'text-indigo-500',
    badgeBorder: 'border-indigo-500/20',
    icon: Gamepad2,
  },
  {
    id: 'BUNDLE_CONTENT_SEO',
    name: 'Gói Đa Năng: Nội Dung, Tin Tức & SEO (Role Bundle)',
    category: 'Gói Đa Năng',
    description: 'Tổ hợp sẵn cho biên tập & bot nội dung: Game, Icon, Free Codes, Submissions, Tin tức, Sự kiện, CMS, Bản dịch, Trang chủ, Thông báo nổi, Crawler & Giveaway.',
    color: 'emerald',
    badgeBg: 'bg-emerald-500/10',
    badgeText: 'text-emerald-500',
    badgeBorder: 'border-emerald-500/20',
    icon: Layers,
  },
  {
    id: 'BUNDLE_COMMERCE_OPS',
    name: 'Gói Đa Năng: Thương Mại, Đơn Hàng & Kho (Role Bundle)',
    category: 'Gói Đa Năng',
    description: 'Tổ hợp sẵn cho vận hành kho bán: Store, Sản phẩm, Danh mục, Mã kho, Tiện ích, Đơn hàng, Tranh chấp đơn, Vận chuyển, Voucher & Kiểm duyệt đánh giá.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: ShoppingBag,
  },
  {
    id: 'BUNDLE_MARKETPLACE_MOD',
    name: 'Gói Đa Năng: Kiểm Duyệt Sàn TMĐT & Gian Hàng (Role Bundle)',
    category: 'Gói Đa Năng',
    description: 'Tổ hợp sẵn cho kiểm duyệt Marketplace: Gian hàng, Tranh chấp, Đánh giá shop, Cảnh báo lừa đảo, Affiliate, Mua bán 0đ, Slot tài trợ, Hàng số & Tin nhắn.',
    color: 'violet',
    badgeBg: 'bg-violet-500/10',
    badgeText: 'text-violet-500',
    badgeBorder: 'border-violet-500/20',
    icon: Store,
  },
  {
    id: 'BUNDLE_FINANCE_WALLET',
    name: 'Gói Đa Năng: Tài Chính, Ví & Đối Soát (Role Bundle — Tier-0)',
    category: 'Gói Đa Năng',
    description: 'Tổ hợp tài chính cấp cao: Ví tiền, Điều chỉnh số dư, SePay, Tài chính gian hàng, Ký quỹ Escrow, Cổng thanh toán shop & Thống kê doanh thu.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Coins,
  },
  {
    id: 'BUNDLE_GROWTH_CRM',
    name: 'Gói Đa Năng: Tăng Trưởng, CRM & Marketing (Role Bundle)',
    category: 'Gói Đa Năng',
    description: 'Tổ hợp tăng trưởng: Thành viên, Nhiệm vụ, AI Reviewer, Tăng trưởng, Marketing/FOMO, Email Broadcast, Telegram, Leads B2B, AI CSKH & Nhà cung cấp ngoài.',
    color: 'sky',
    badgeBg: 'bg-sky-500/10',
    badgeText: 'text-sky-500',
    badgeBorder: 'border-sky-500/20',
    icon: TrendingUp,
  },
  {
    id: 'BUNDLE_FULL_OPERATIONS',
    name: 'Gói Đa Năng: Toàn Bộ Vận Hành Sàn (Full Operational Bundle)',
    category: 'Gói Đa Năng',
    description: 'Cấp toàn bộ quyền vận hành hằng ngày trên mọi phân hệ (tự động loại trừ nhóm khóa hệ thống tối mật Tier-0 như API_KEYS_FULL, SYSTEM_SETTINGS_FULL, ADMIN_FULL).',
    color: 'purple',
    badgeBg: 'bg-purple-500/10',
    badgeText: 'text-purple-500',
    badgeBorder: 'border-purple-500/20',
    icon: Sparkles,
  },
  {
    id: 'UNIVERSAL_MALL_FULL',
    name: 'Toàn Quyền Nền Tảng Sàn TMĐT Đa Ngành (Universal Mall Platform Full)',
    category: 'Tối Cao',
    description: 'Toàn quyền điều hành toàn bộ Sàn: Sản phẩm, Danh mục, Voucher đa tầng, Vận chuyển bưu chính và Khách hàng B2B.',
    color: 'amber',
    badgeBg: 'bg-amber-500/10',
    badgeText: 'text-amber-500',
    badgeBorder: 'border-amber-500/20',
    icon: Sparkles,
  },
  {
    id: 'ADMIN_FULL',
    name: 'Toàn Quyền Quản Trị Tối Cao (Master Admin Full)',
    category: 'Tối Cao',
    description: 'Sở hữu 100% tất cả các quyền trên website, có thể can thiệp vào mọi module quản trị.',
    color: 'rose',
    badgeBg: 'bg-rose-500/10',
    badgeText: 'text-rose-500',
    badgeBorder: 'border-rose-500/20',
    icon: Shield,
  },
];

export interface ManagedApiKey {
  id: string;
  key_name: string;
  key_prefix: string;
  raw_key?: string;
  scope: ApiKeyScope | string;
  description?: string;
  expires_at?: string;
  is_active: number;
  last_used_at?: string;
  created_at: string;
  is_master?: boolean;
  has_admin_generated_key?: boolean;
  has_cloudflare_env_key?: boolean;
}

interface ApiKeysModuleProps {
  onShowToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export const ApiKeysModule: React.FC<ApiKeysModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const isEn = language === 'en';
  const locale = isEn ? 'en-US' : 'vi-VN';

  const [keys, setKeys] = useState<ManagedApiKey[]>([]);
  const [masterKey, setMasterKey] = useState<ManagedApiKey | null>(null);
  const [capabilities, setCapabilities] = useState<{
    canManageMasterKey: boolean;
    canCreateAdminFull: boolean;
    actorRole: string;
  }>({ canManageMasterKey: false, canCreateAdminFull: false, actorRole: 'ADMIN' });
  const selectableApiScopes = capabilities.canCreateAdminFull
    ? ALL_API_SCOPES
    : ALL_API_SCOPES.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s.id).toUpperCase().trim()));
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Modal Create state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'SINGLE' | 'MULTI'>('MULTI');
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScope, setNewKeyScope] = useState<ApiKeyScope>('NEWS_FULL');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>([
    'NEWS_FULL',
    'MISSIONS_FULL',
    'GAMES_FULL',
    'GIVEAWAYS_FULL',
    'SYNC_FULL',
  ]);
  const [newKeyDescription, setNewKeyDescription] = useState('');
  const [validityType, setValidityType] = useState<'30' | '90' | '365' | 'permanent' | 'custom'>('90');
  const [customExpiresAt, setCustomExpiresAt] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Modal Set Permissions state (Cài Đặt Phân Quyền Đa Năng)
  const [permissionModalKey, setPermissionModalKey] = useState<ManagedApiKey | null>(null);
  const [rotatingKeyId, setRotatingKeyId] = useState<string | null>(null);
  const [recentlyRotatedKeyId, setRecentlyRotatedKeyId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [modalScopeSearch, setModalScopeSearch] = useState<string>('');
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);

  // Modal Extend / Change Expiration
  const [extendingKey, setExtendingKey] = useState<ManagedApiKey | null>(null);
  const [extendDaysOption, setExtendDaysOption] = useState<number>(30);
  const [isExtending, setIsExtending] = useState(false);

  // Modal Newly Generated Key Reveal (Only once)
  const [generatedKeyResult, setGeneratedKeyResult] = useState<{
    key_name: string;
    raw_key: string;
    scope: ApiKeyScope;
    expires_at?: string;
  } | null>(null);

  // In-app Confirmation Modal (avoids window.confirm popup blocker / headless issues)
  const [confirmActionModal, setConfirmActionModal] = useState<{
    type: 'ROTATE_MASTER' | 'REVOKE_MASTER' | 'ROTATE_KEY' | 'DELETE_KEY';
    keyItem: ManagedApiKey;
  } | null>(null);
  const [isCreatingMaster, setIsCreatingMaster] = useState(false);
  const [isProcessingConfirm, setIsProcessingConfirm] = useState(false);

  // Escape-to-close in strict LIFO order across all 5 ApiKeys modals
  useModalEscape(Boolean(permissionModalKey), () => {
    if (!isSavingPermissions) setPermissionModalKey(null);
  });
  useModalEscape(isCreateModalOpen, () => {
    if (!isCreating) setIsCreateModalOpen(false);
  });
  useModalEscape(Boolean(extendingKey), () => {
    if (!isExtending) setExtendingKey(null);
  });
  useModalEscape(Boolean(generatedKeyResult), () => setGeneratedKeyResult(null));
  useModalEscape(Boolean(confirmActionModal), () => {
    if (!isProcessingConfirm) setConfirmActionModal(null);
  });

  // Active sub-tab
  const [activeTab, setActiveTab] = useState<'keys' | 'permissions' | 'docs'>('keys');
  const [scopeCatalogQuery, setScopeCatalogQuery] = useState<string>('');
  const [docCategory, setDocCategory] = useState<'universal' | 'remote' | 'store' | 'telegram' | 'news' | 'icons' | 'missions' | 'giveaways' | 'events' | 'games' | 'sync' | 'history'>('universal');

  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    if (onShowToast) {
      onShowToast(msg, type);
    }
  };

  const getAuthHeaders = (): Record<string, string> => {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      '';
    const syncKey =
      sessionStorage.getItem('pine_admin_sync_key') ||
      localStorage.getItem('pine_admin_sync_key') ||
      '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Sync-Key': syncKey,
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const loadApiKeys = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/api-keys', {
        headers: getAuthHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        setKeys(data.keys || []);
        if (data.master_key) {
          setMasterKey(data.master_key);
        }
        if (data.capabilities) {
          setCapabilities({
            canManageMasterKey: Boolean(data.capabilities.canManageMasterKey),
            canCreateAdminFull: Boolean(data.capabilities.canCreateAdminFull),
            actorRole: String(data.capabilities.actorRole || 'ADMIN'),
          });
        }
      } else {
        showToast(data.message || 'Không thể tải danh sách khóa API', 'error');
      }
    } catch (e: any) {
      showToast('Lỗi kết nối khi tải danh sách khóa API', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadApiKeys();
  }, []);

  const handleCopy = (text: string, id: string) => {
    if (!text) {
      showToast(isEn ? 'No key value available to copy' : 'Khóa không có giá trị để sao chép', 'error');
      return;
    }
    if (text.includes('•')) {
      showToast(t('apiKeys.maskedPrefixCopyHint'), 'info');
      return;
    }
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKeyId(id);
    showToast(isEn ? 'API key copied to clipboard!' : 'Đã sao chép khóa API vào clipboard!', 'success');
    setTimeout(() => {
      setCopiedKeyId(null);
    }, 2000);
  };

  // Helper to parse scopes list from string
  const parseScopesList = (scopeStr?: string): string[] => {
    if (!scopeStr) return [];
    const upper = scopeStr.toUpperCase().trim();
    if (['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(upper)) {
      return ['ADMIN_FULL'];
    }
    return upper
      .split(/[,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  };

  // Helper to compute expiration ISO
  const computeExpirationIso = (): string => {
    if (validityType === 'permanent') return '';
    if (validityType === 'custom') return customExpiresAt;
    const days = parseInt(validityType, 10) || 30;
    return new Date(Date.now() + days * 86400000).toISOString();
  };

  // Handle Create API Key (Supports Single and Multi-Scope)
  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) {
      showToast('Vui lòng nhập tên định danh cho khóa API', 'error');
      return;
    }

    const expiresIso = computeExpirationIso();

    let finalPayload: any = {
      key_name: newKeyName.trim(),
      description: newKeyDescription.trim(),
      expires_at: expiresIso,
    };

    if (createMode === 'MULTI') {
      const effectiveNewScopes = capabilities.canCreateAdminFull
        ? newKeyScopes
        : newKeyScopes.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s).toUpperCase().trim()));
      if (effectiveNewScopes.length === 0) {
        showToast('Vui lòng chọn ít nhất 1 quyền cho khóa API Đa Năng', 'error');
        return;
      }
      finalPayload.scopes = effectiveNewScopes;
    } else {
      // §4(o) post-55979bb: never silently downgrade a Tier-0 pick to NEWS_FULL — refuse explicitly.
      if (!capabilities.canCreateAdminFull && TIER0_RESTRICTED_SCOPES.has(String(newKeyScope).toUpperCase().trim())) {
        showToast(
          isEn
            ? `Scope ${newKeyScope} is Tier-0 (SUPER_ADMIN / ADMIN_FULL only). Pick a Tier-1 or Tier-2 scope.`
            : `Quyền ${newKeyScope} thuộc Tier-0 (chỉ SUPER_ADMIN / ADMIN_FULL được cấp). Vui lòng chọn quyền Tier-1 hoặc Tier-2.`,
          'error'
        );
        return;
      }
      finalPayload.scope = newKeyScope;
    }

    setIsCreating(true);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(finalPayload),
      });

      const data = await res.json();
      if (data.success && data.key) {
        showToast('Khởi tạo khóa API thành công!', 'success');
        setGeneratedKeyResult({
          key_name: data.key.key_name,
          raw_key: data.key.raw_key,
          scope: data.key.scope,
          expires_at: data.key.expires_at,
        });
        setIsCreateModalOpen(false);
        setNewKeyName('');
        setNewKeyDescription('');
        setValidityType('90');
        loadApiKeys();
      } else {
        showToast(data.message || 'Lỗi khi tạo khóa API mới', 'error');
      }
    } catch (e: any) {
      showToast('Lỗi máy chủ khi tạo khóa API', 'error');
    } finally {
      setIsCreating(false);
    }
  };

  // Quick Preset Creators
  const handleQuickCreate = (
    scope: ApiKeyScope,
    defaultName: string,
    defaultValidity: '30' | '90' | '365' | 'permanent' = '90'
  ) => {
    setCreateMode('SINGLE');
    setNewKeyScope(scope);
    setNewKeyName(defaultName);
    setValidityType(defaultValidity);
    setIsCreateModalOpen(true);
  };

  // Generate or Rotate Master ADMIN_API_KEY directly on Spotlight 1 Card
  const executeGenerateMasterKey = async () => {
    setIsCreatingMaster(true);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          is_master: true,
          key_name: 'ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)',
          expires_at: '',
        }),
      });
      const data = await res.json();
      if (data.success && data.key) {
        setGeneratedKeyResult({
          key_name: data.key.key_name,
          raw_key: data.key.raw_key,
          scope: data.key.scope || 'ADMIN_FULL',
          expires_at: data.key.expires_at || '',
        });
        if (data.key.raw_key) {
          navigator.clipboard.writeText(data.key.raw_key).catch(() => {});
          setCopiedKeyId('newly_generated');
          setTimeout(() => setCopiedKeyId(null), 3000);
        }
        showToast(
          isEn
            ? 'New ADMIN_API_KEY generated successfully!'
            : 'Đã khởi tạo khóa ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao) thành công!',
          'success'
        );
        await loadApiKeys();
      } else {
        showToast(
          data.message || (isEn ? 'Failed to generate ADMIN_API_KEY' : 'Lỗi khi khởi tạo khóa ADMIN_API_KEY'),
          'error'
        );
      }
    } catch {
      showToast(isEn ? 'Server error while generating ADMIN_API_KEY' : 'Lỗi máy chủ khi khởi tạo ADMIN_API_KEY', 'error');
    } finally {
      setIsCreatingMaster(false);
    }
  };

  const handleQuickCreateMulti = () => {
    setCreateMode('MULTI');
    setNewKeyName(isEn ? 'Custom Multi-Scope API Key' : 'Khóa API Đa Năng Tùy Chỉnh');
    setNewKeyScopes(['NEWS_FULL', 'MISSIONS_FULL', 'GAMES_FULL', 'GIVEAWAYS_FULL', 'SYNC_FULL']);
    setValidityType('90');
    setIsCreateModalOpen(true);
  };

  // Open Permission Modal for a key
  const handleOpenPermissionModal = (keyItem: ManagedApiKey) => {
    setPermissionModalKey(keyItem);
    const existing = parseScopesList(keyItem.scope);
    if (existing.includes('ADMIN_FULL')) {
      setSelectedScopes(selectableApiScopes.map((s) => s.id));
    } else {
      setSelectedScopes(
        capabilities.canCreateAdminFull
          ? existing
          : existing.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s).toUpperCase().trim()))
      );
    }
  };

  // Save Permissions Modal
  const handleSavePermissions = async () => {
    if (!permissionModalKey) return;

    const effectiveSelected = capabilities.canCreateAdminFull
      ? selectedScopes
      : selectedScopes.filter((s) => !TIER0_RESTRICTED_SCOPES.has(String(s).toUpperCase().trim()));

    if (effectiveSelected.length === 0) {
      showToast(isEn ? 'API key must have at least 1 scope' : 'Khóa API phải có ít nhất 1 quyền', 'error');
      return;
    }

    setIsSavingPermissions(true);
    try {
      const hasAdminFull =
        capabilities.canCreateAdminFull &&
        (effectiveSelected.includes('ADMIN_FULL') || effectiveSelected.length === ALL_API_SCOPES.length);
      const scopesToSend = hasAdminFull ? ['ADMIN_FULL'] : effectiveSelected;

      const res = await fetch('/api/api-keys/set-permissions', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          key_id: permissionModalKey.id,
          scopes: scopesToSend,
        }),
      });

      const data = await res.json();
      if (data.success && data.key) {
        setKeys((prev) =>
          prev.map((k) =>
            k.id === permissionModalKey.id ? { ...k, scope: data.key.scope } : k
          )
        );
        showToast(
          isEn
            ? `Updated scopes for "${permissionModalKey.key_name}"!`
            : `Đã cập nhật phân quyền thành công cho khóa "${permissionModalKey.key_name}"!`,
          'success'
        );
        setPermissionModalKey(null);
      } else {
        showToast(data.message || (isEn ? 'Error saving permissions' : 'Lỗi khi lưu phân quyền'), 'error');
      }
    } catch (e) {
      showToast(isEn ? 'Connection error while saving permissions' : 'Lỗi kết nối khi lưu phân quyền', 'error');
    } finally {
      setIsSavingPermissions(false);
    }
  };

  // Toggle Active / Deactivate
  const handleToggleActive = async (keyItem: ManagedApiKey) => {
    const nextState = keyItem.is_active === 1 ? 0 : 1;
    try {
      const res = await fetch(`/api/api-keys/${keyItem.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ is_active: nextState }),
      });
      const data = await res.json();
      if (data.success) {
        if (keyItem.is_master) {
          setMasterKey((prev) => (prev ? { ...prev, is_active: nextState } : prev));
        } else {
          setKeys((prev) =>
            prev.map((k) => (k.id === keyItem.id ? { ...k, is_active: nextState } : k))
          );
        }
        showToast(
          nextState === 1
            ? isEn
              ? `Enabled key "${keyItem.key_name}"`
              : `Đã kích hoạt khóa "${keyItem.key_name}"`
            : isEn
            ? `Disabled key "${keyItem.key_name}"`
            : `Đã vô hiệu hóa khóa "${keyItem.key_name}"`,
          nextState === 1 ? 'success' : 'info'
        );
      } else {
        showToast(data.message || (isEn ? 'Failed to update key status' : 'Lỗi cập nhật trạng thái khóa API'), 'error');
      }
    } catch (e) {
      showToast(isEn ? 'Cannot connect to server' : 'Không thể kết nối đến máy chủ', 'error');
    }
  };

  // Extend validity (phân quyền theo thời gian)
  const handleExtendKey = async () => {
    if (!extendingKey) return;
    setIsExtending(true);
    try {
      let nextExpiresAt = '';
      if (extendDaysOption > 0) {
        const base = extendingKey.expires_at
          ? Math.max(Date.now(), new Date(extendingKey.expires_at).getTime())
          : Date.now();
        nextExpiresAt = new Date(base + extendDaysOption * 86400000).toISOString();
      } else {
        nextExpiresAt = ''; // Permanent
      }

      const res = await fetch(`/api/api-keys/${extendingKey.id}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          expires_at: nextExpiresAt,
          is_active: 1, // Auto re-activate if extended
        }),
      });

      const data = await res.json();
      if (data.success) {
        setKeys((prev) =>
          prev.map((k) =>
            k.id === extendingKey.id ? { ...k, expires_at: nextExpiresAt, is_active: 1 } : k
          )
        );
        showToast(
          extendDaysOption > 0
            ? `Đã gia hạn thêm ${extendDaysOption} ngày cho khóa "${extendingKey.key_name}"!`
            : `Đã chuyển khóa "${extendingKey.key_name}" sang trạng thái Vĩnh viễn!`,
          'success'
        );
        setExtendingKey(null);
      } else {
        showToast(data.message || 'Lỗi gia hạn khóa', 'error');
      }
    } catch (e) {
      showToast('Lỗi kết nối khi gia hạn khóa', 'error');
    } finally {
      setIsExtending(false);
    }
  };

  const handleDeleteKey = (keyItem: ManagedApiKey) => {
    setConfirmActionModal({
      type: keyItem.is_master ? 'REVOKE_MASTER' : 'DELETE_KEY',
      keyItem,
    });
  };

  // Rotate / Regenerate Key (Đổi Khóa Mới - Khóa cũ lập tức hết hạn)
  const handleRotateKey = (keyItem: ManagedApiKey) => {
    setConfirmActionModal({
      type: keyItem.is_master ? 'ROTATE_MASTER' : 'ROTATE_KEY',
      keyItem,
    });
  };

  const executeConfirmedAction = async () => {
    if (!confirmActionModal) return;
    const { type, keyItem } = confirmActionModal;
    setIsProcessingConfirm(true);

    try {
      if (type === 'ROTATE_MASTER') {
        setConfirmActionModal(null);
        await executeGenerateMasterKey();
        return;
      }

      if (type === 'REVOKE_MASTER' || type === 'DELETE_KEY') {
        const res = await fetch(`/api/api-keys/${keyItem.id}`, {
          method: 'DELETE',
          headers: getAuthHeaders(),
        });
        const data = await res.json();
        if (data.success) {
          if (type === 'REVOKE_MASTER') {
            await loadApiKeys();
            showToast(
              isEn
                ? 'Temporary Admin Portal ADMIN_API_KEY revoked cleanly!'
                : 'Đã thu hồi khóa ADMIN_API_KEY tạm thời trên Web Quản Trị!',
              'success'
            );
          } else {
            setKeys((prev) => prev.filter((k) => k.id !== keyItem.id));
            showToast(
              isEn ? 'API key revoked and deleted!' : 'Đã thu hồi và xóa khóa API thành công!',
              'success'
            );
          }
          setConfirmActionModal(null);
        } else {
          showToast(data.message || (isEn ? 'Error revoking API key' : 'Lỗi khi xóa khóa API'), 'error');
        }
        return;
      }

      if (type === 'ROTATE_KEY') {
        setRotatingKeyId(keyItem.id);
        const res = await fetch(`/api/api-keys/${keyItem.id}`, {
          method: 'PATCH',
          headers: getAuthHeaders(),
          body: JSON.stringify({ action: 'rotate' }),
        });
        const data = await res.json();
        if (data.success && data.key) {
          setKeys((prev) =>
            prev.map((k) =>
              k.id === keyItem.id
                ? {
                    ...k,
                    raw_key: undefined,
                    key_prefix: data.key.key_prefix,
                    is_active: 1,
                    created_at: data.key.created_at || new Date().toISOString(),
                  }
                : k
            )
          );

          if (data.key.raw_key) {
            setGeneratedKeyResult({
              key_name: data.key.key_name || keyItem.key_name,
              raw_key: data.key.raw_key,
              scope: data.key.scope || keyItem.scope,
              expires_at: data.key.expires_at || keyItem.expires_at,
            });
            navigator.clipboard.writeText(data.key.raw_key).catch(() => {});
            setCopiedKeyId('newly_generated');
            setTimeout(() => setCopiedKeyId(null), 3000);
          }

          setRecentlyRotatedKeyId(keyItem.id);
          setTimeout(() => setRecentlyRotatedKeyId(null), 5000);
          setConfirmActionModal(null);

          showToast(
            isEn
              ? `Rotated key for "${keyItem.key_name}"! Previous key invalidated.`
              : `Đã đổi khóa mới cho "${keyItem.key_name}"! Khóa cũ đã hết hạn.`,
            'success'
          );
        } else {
          showToast(data.message || (isEn ? 'Error rotating API key' : 'Lỗi khi đổi khóa API mới'), 'error');
        }
      }
    } catch {
      showToast(isEn ? 'Connection error while processing key action' : 'Lỗi kết nối khi xử lý khóa API', 'error');
    } finally {
      setIsProcessingConfirm(false);
      setRotatingKeyId(null);
    }
  };

  // §4(l) post-55979bb: visible 3-tier security chips (Tier-0 rose / Tier-1 amber / Tier-2 emerald)
  const getTierTitle = (tier: ScopeSecurityTier) => {
    if (tier === 'TIER_0') {
      return isEn
        ? 'Tier-0: super-admin only (SUPER_ADMIN / ADMIN_FULL) — keys, system settings, wallet adjust, gateways, security logs'
        : 'Tier-0: chỉ SUPER_ADMIN / ADMIN_FULL — khóa API, cấu hình hệ thống, điều chỉnh ví, cổng thanh toán, nhật ký bảo mật';
    }
    if (tier === 'TIER_1') {
      return isEn
        ? 'Tier-1: sensitive operations — finance, wallet, escrow/settlement, disputes, member data'
        : 'Tier-1: vận hành nhạy cảm — tài chính, ví, bảo chứng/đối soát, khiếu nại, dữ liệu thành viên';
    }
    return isEn
      ? 'Tier-2: routine — content, catalogue, read-only and day-to-day tasks'
      : 'Tier-2: tác vụ thường — nội dung, danh mục, tra cứu chỉ đọc và vận hành hằng ngày';
  };

  const renderTierChip = (tier: ScopeSecurityTier) => (
    <span
      data-testid={`scope-tier-chip-${tier}`}
      className={`inline-flex items-center shrink-0 px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-none ${SCOPE_TIER_CHIP_CLASS[tier]}`}
      title={getTierTitle(tier)}
    >
      {SCOPE_TIER_LABEL[tier]}
    </span>
  );

  const renderTierLegend = () => (
    <div data-testid="scope-tier-legend" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
      {(['TIER_0', 'TIER_1', 'TIER_2'] as ScopeSecurityTier[]).map((tier) => (
        <span key={tier} className="inline-flex items-center gap-1 min-w-0">
          {renderTierChip(tier)}
          <span className="truncate">
            {tier === 'TIER_0'
              ? isEn ? 'Super-admin only' : 'Chỉ Super Admin'
              : tier === 'TIER_1'
                ? isEn ? 'Finance / sensitive ops' : 'Tài chính / vận hành nhạy cảm'
                : isEn ? 'Content / read / routine' : 'Nội dung / tra cứu / tác vụ thường'}
          </span>
        </span>
      ))}
    </div>
  );

  // Render scope badges for each key (highest tier chip first, then scope badges)
  const renderScopeBadges = (scopeStr?: string) => {
    const scopes = parseScopesList(scopeStr);
    const inner = renderScopeBadgesInner(scopeStr);
    if (scopes.length === 0) return inner;
    return (
      <div className="flex items-center gap-1 flex-wrap min-w-0">
        {renderTierChip(getHighestScopeTier(scopes))}
        {inner}
      </div>
    );
  };

  const renderScopeBadgesInner = (scopeStr?: string) => {
    const scopes = parseScopesList(scopeStr);
    if (scopes.includes('ADMIN_FULL')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-500/10 text-rose-500 border border-rose-500/20 shadow-sm">
          <Shield className="w-3.5 h-3.5" />
          {t('apiKeys.scopeAdminFullBadge')}
        </span>
      );
    }

    if (scopes.length === 0) {
      return (
        <span className="text-xs text-muted-foreground font-mono">{t('apiKeys.scopeUnassigned')}</span>
      );
    }

    if (scopes.length >= 3) {
      const scopeNames = scopes.map((s) => ALL_API_SCOPES.find((item) => item.id === s)?.name || s).join(', ');
      return (
        <div className="flex items-center gap-1 flex-wrap">
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/15 text-purple-400 border border-purple-500/30 shadow-sm cursor-help"
            title={`${isEn ? 'Granted scopes' : 'Các quyền sở hữu'} (${scopes.length}):\n${scopeNames}`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{t('apiKeys.scopeMultiCount', { count: scopes.length })}</span>
          </span>
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1 flex-wrap max-w-sm">
        {scopes.map((s) => {
          const found = ALL_API_SCOPES.find((item) => item.id === s);
          if (!found) {
            return (
              <span
                key={s}
                className="px-2 py-0.5 rounded-full text-[11px] bg-slate-500/10 text-slate-400 font-mono"
              >
                {s}
              </span>
            );
          }
          const Icon = found.icon;
          const shortLabel = isEn
            ? (found.name.match(/\(([^)]+)\)/)?.[1] || found.id)
            : found.name.split(' (')[0];
          return (
            <span
              key={s}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${found.badgeBg} ${found.badgeText} border ${found.badgeBorder}`}
              title={found.description}
            >
              <Icon className="w-3 h-3" />
              {shortLabel}
            </span>
          );
        })}
      </div>
    );
  };

  // Helper to format time-based permission status
  const formatExpirationInfo = (expiresAt?: string) => {
    if (!expiresAt) {
      return {
        badge: (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-400 border border-purple-500/20">
            <Sparkles className="w-3 h-3" />
            {t('apiKeys.expPermanent')}
          </span>
        ),
        text: t('apiKeys.expNoLimit'),
        isExpired: false,
      };
    }

    const expTime = new Date(expiresAt).getTime();
    if (isNaN(expTime)) {
      return {
        badge: <span className="text-muted-foreground text-xs font-mono">{t('apiKeys.expUnknown')}</span>,
        text: '',
        isExpired: false,
      };
    }

    const diffMs = expTime - Date.now();
    const isExpired = diffMs <= 0;
    const formattedDate = new Date(expTime).toLocaleDateString(locale);

    if (isExpired) {
      return {
        badge: (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-500 border border-rose-500/30">
            <AlertTriangle className="w-3 h-3" />
            {t('apiKeys.expExpired')}
          </span>
        ),
        text: `${isEn ? 'Expired:' : 'Hết hạn:'} ${formattedDate}`,
        isExpired: true,
      };
    }

    const daysLeft = Math.ceil(diffMs / 86400000);
    const hoursLeft = Math.ceil(diffMs / 3600000);

    if (daysLeft <= 3) {
      return {
        badge: (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-500 border border-amber-500/30 animate-pulse">
            <Clock className="w-3 h-3" />
            {t('apiKeys.expHoursLeft', { count: hoursLeft })}
          </span>
        ),
        text: `${isEn ? 'Expires:' : 'Hết hạn:'} ${formattedDate}`,
        isExpired: false,
      };
    }

    return {
      badge: (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
          <Clock className="w-3 h-3" />
          {t('apiKeys.expDaysLeft', { count: daysLeft })}
        </span>
      ),
      text: `${isEn ? 'Until:' : 'Hạn:'} ${formattedDate}`,
      isExpired: false,
    };
  };

  // Find versatile key for spotlight card
  const versatileKey = useMemo(() => {
    return (
      keys.find((k) => k.id === 'ak_preset_multi_versatile') ||
      keys.find((k) => k.raw_key?.startsWith('pine_multi_')) ||
      keys.find((k) => String(k.scope).includes(',')) ||
      null
    );
  }, [keys]);

  const filteredKeys = useMemo(() => {
    return keys.filter((k) => {
      const matchSearch =
        k.key_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (k.description && k.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        k.key_prefix.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (k.raw_key && k.raw_key.toLowerCase().includes(searchQuery.toLowerCase()));

      let matchScope = true;
      if (scopeFilter !== 'ALL') {
        const scopes = parseScopesList(k.scope);
        if (scopeFilter === 'MULTI') {
          matchScope = scopes.length > 1;
        } else {
          matchScope = scopes.includes('ADMIN_FULL') || scopes.includes(scopeFilter);
        }
      }

      let matchStatus = true;
      if (statusFilter === 'ACTIVE') matchStatus = k.is_active === 1;
      else if (statusFilter === 'INACTIVE') matchStatus = k.is_active === 0;
      else if (statusFilter === 'EXPIRED') {
        matchStatus = Boolean(k.expires_at && new Date(k.expires_at).getTime() <= Date.now());
      } else if (statusFilter === 'PERMANENT') {
        matchStatus = !k.expires_at;
      }

      return matchSearch && matchScope && matchStatus;
    });
  }, [keys, searchQuery, scopeFilter, statusFilter]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-card to-card/60 p-6 rounded-2xl border border-border shadow-sm">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <KeyRound className="w-5 h-5 text-indigo-500" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-bold font-display text-foreground flex items-center gap-2">
                {t('apiKeys.pageTitle')}
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 font-mono font-medium">
                  v3.0 UNIVERSAL
                </span>
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {t('apiKeys.pageSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={loadApiKeys}
            disabled={isLoading}
            className="p-2.5 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-all duration-200"
            title={t('apiKeys.refreshTooltip')}
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleQuickCreateMulti}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-semibold text-xs sm:text-sm shadow-md hover:shadow-lg transition-all duration-200"
          >
            <Sparkles className="w-4 h-4" />
            {t('apiKeys.createVersatileBtn')}
          </button>

          <button
            onClick={() => {
              setCreateMode('SINGLE');
              setIsCreateModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card border border-border hover:bg-muted text-foreground font-medium text-xs sm:text-sm shadow-sm transition-all duration-200"
          >
            <Plus className="w-4 h-4" />
            {t('apiKeys.createSingleBtn')}
          </button>
        </div>
      </div>

      {/* Quick Action Presets (Tạo Nhanh 1-Click) */}
      <div className="p-4 rounded-2xl border border-border/80 bg-muted/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
          <span>{t('apiKeys.quickPresetsLabel')}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {capabilities.canCreateAdminFull && (
            <button
              onClick={() =>
                handleQuickCreate(
                  'ADMIN_FULL',
                  isEn
                    ? 'ADMIN_FULL API Key (Full API Privileges)'
                    : 'Khóa ADMIN_FULL (Toàn Quyền API)',
                  'permanent'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 border border-rose-500/35 transition-all shadow-sm cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              {t('apiKeys.presetMasterAdmin')}
            </button>
          )}
          <button
            onClick={handleQuickCreateMulti}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-500/15 text-purple-400 hover:bg-purple-500/25 border border-purple-500/30 transition-all shadow-sm"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t('apiKeys.presetVersatile')}
          </button>
          <button
            onClick={() => handleQuickCreate('NEWS_FULL', isEn ? 'News Bot 24/7' : 'Bot Tin Tức 24/7')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 border border-emerald-500/30 transition-all"
          >
            <Plus className="w-3 h-3" />
            {t('apiKeys.presetNews')}
          </button>
          <button
            onClick={() => handleQuickCreate('MISSIONS_FULL', isEn ? 'Missions Admin' : 'Admin Nhiệm Vụ')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 border border-indigo-500/30 transition-all"
          >
            <Plus className="w-3 h-3" />
            {t('apiKeys.presetMissions')}
          </button>
          <button
            onClick={() => {
              const aiLabel = getActiveBrandIdentity().aiBrandName;
              handleQuickCreate('MISSIONS_REVIEW', isEn ? `${aiLabel} Reviewer` : `${aiLabel} Thẩm Định`);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 border border-amber-500/30 transition-all"
          >
            <Plus className="w-3 h-3" />
            {t('apiKeys.presetAi')}
          </button>
        </div>
      </div>

      {/* Nav Sub-tabs */}
      <div className="flex items-center gap-2 border-b border-border pb-2 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveTab('keys')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
            activeTab === 'keys'
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Key className="w-4 h-4" />
          {t('apiKeys.tabKeys', { count: keys.length + (masterKey ? 1 : 0) })}
        </button>
        <button
          onClick={() => setActiveTab('permissions')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
            activeTab === 'permissions'
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          {t('apiKeys.tabPermissions')}
        </button>
        <button
          onClick={() => setActiveTab('docs')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
            activeTab === 'docs'
              ? 'bg-primary/10 text-primary border border-primary/30'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          {t('apiKeys.tabDocs')}
        </button>
      </div>

      {activeTab === 'keys' && (
        <>
          {/* Spotlight VIP Cards: Master Key & Versatile API Key */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Spotlight 1: Master Key Card — Temporarily Unlocked in Admin Portal */}
            {masterKey && (
              <div className="relative overflow-hidden rounded-2xl border-2 border-amber-500/40 bg-gradient-to-br from-amber-500/10 via-card to-card p-5 sm:p-6 shadow-sm flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap justify-between">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-500/20 text-amber-500 border border-amber-500/30">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        {t('apiKeys.masterBadge')}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                        <Sparkles className="w-3 h-3" />
                        {t('apiKeys.masterTempUnlockedBadge')}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {masterKey.has_admin_generated_key && capabilities.canManageMasterKey && (
                        <button
                          type="button"
                          onClick={() => handleToggleActive(masterKey)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                            masterKey.is_active === 1
                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25'
                              : 'bg-rose-500/15 text-rose-400 border-rose-500/30 hover:bg-rose-500/25'
                          }`}
                          title={masterKey.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                        >
                          <Power className="w-3 h-3" />
                          <span>{masterKey.is_active === 1 ? t('apiKeys.stateActive') : t('apiKeys.stateDisabled')}</span>
                        </button>
                      )}
                      {masterKey.has_admin_generated_key && !capabilities.canManageMasterKey && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            masterKey.is_active === 1
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                          }`}
                        >
                          <Power className="w-3 h-3" />
                          <span>{masterKey.is_active === 1 ? t('apiKeys.stateActive') : t('apiKeys.stateDisabled')}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        {t('apiKeys.permanentBadge')}
                      </span>
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-foreground">
                    {t('apiKeys.masterTitle')}
                  </h3>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {t('apiKeys.masterDescUnlocked')}
                  </p>
                  {masterKey.has_cloudflare_env_key && (
                    <div className="text-[11px] text-emerald-400 font-medium flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('apiKeys.masterEnvActiveHint')}</span>
                    </div>
                  )}
                  {!capabilities.canManageMasterKey && (
                    <div className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                      <span>{t('apiKeys.masterSuperAdminOnlyNotice')}</span>
                    </div>
                  )}
                </div>

                <div className="mt-4 pt-4 border-t border-border/60">
                  {masterKey.has_admin_generated_key && masterKey.key_prefix ? (
                    <div className="flex items-center gap-2 bg-background/80 border border-border px-3 py-2 rounded-xl font-mono text-xs max-w-full overflow-hidden shadow-inner">
                      <span className="text-amber-500 select-none shrink-0 font-bold">KEY:</span>
                      <span
                        className="text-foreground select-all font-semibold truncate flex-1"
                        title={masterKey.key_prefix}
                      >
                        {masterKey.key_prefix}
                      </span>
                      {capabilities.canManageMasterKey && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleRotateKey(masterKey)}
                            disabled={isCreatingMaster}
                            className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-sm cursor-pointer"
                            title={t('apiKeys.masterRegenerateBtn')}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isCreatingMaster ? 'animate-spin' : ''}`} />
                            <span>{isCreatingMaster ? t('apiKeys.masterCreatingBtn') : t('apiKeys.masterRegenerateBtn')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteKey(masterKey)}
                            className="p-1.5 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors shrink-0 cursor-pointer"
                            title={t('apiKeys.masterRevokeBtn')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 bg-background/80 border border-border px-3 py-2 rounded-xl text-xs text-muted-foreground shadow-inner">
                      <div className="flex items-center gap-2 min-w-0">
                        <KeyRound className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span className="truncate text-[11px]">
                          {capabilities.canManageMasterKey
                            ? t('apiKeys.masterNotCreatedYet')
                            : t('apiKeys.masterSuperAdminOnlyNotice')}
                        </span>
                      </div>
                      {capabilities.canManageMasterKey && (
                        <button
                          type="button"
                          onClick={executeGenerateMasterKey}
                          disabled={isCreatingMaster}
                          className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-sm cursor-pointer"
                        >
                          {isCreatingMaster ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>{t('apiKeys.masterCreatingBtn')}</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                              <span>{t('apiKeys.masterCreateNewBtn')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Spotlight 2: Khóa API Đa Năng (Versatile Multi-Scope Key) */}
            {versatileKey && (
              <div className="relative overflow-hidden rounded-2xl border-2 border-purple-500/40 bg-gradient-to-br from-purple-500/10 via-indigo-500/5 to-card p-5 sm:p-6 shadow-sm flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 flex-wrap justify-between">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-purple-500/20 text-purple-400 border border-purple-500/30">
                      <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                      {t('apiKeys.versatileBadge')}
                    </span>
                    <button
                      onClick={() => handleOpenPermissionModal(versatileKey)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-sm transition-all"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {t('apiKeys.setPermissionsForKeyBtn')}
                    </button>
                  </div>
                  <h3 className="text-base font-bold text-foreground">
                    {versatileKey.key_name}
                  </h3>
                  <div className="text-xs text-muted-foreground">
                    {renderScopeBadges(versatileKey.scope)}
                  </div>
                </div>

                <div className="mt-4 pt-4 border-t border-border/60">
                  <div className="flex items-center gap-2 bg-background/80 border border-border px-3 py-2 rounded-xl font-mono text-xs max-w-full overflow-hidden shadow-inner">
                    <span className="text-purple-400 select-none shrink-0 font-bold">KEY:</span>
                    <span className="text-foreground select-all font-semibold truncate flex-1">
                      {versatileKey.key_prefix}
                    </span>
                    <button
                      onClick={() => handleRotateKey(versatileKey)}
                      disabled={rotatingKeyId === versatileKey.id}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-400 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 border border-amber-500/30"
                      title={t('apiKeys.rotateBtn')}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${rotatingKeyId === versatileKey.id ? 'animate-spin' : ''}`} />
                      <span>{rotatingKeyId === versatileKey.id ? t('apiKeys.rotatingBtn') : t('apiKeys.rotateBtn')}</span>
                    </button>
                    <button
                      onClick={() => handleCopy(versatileKey.key_prefix, versatileKey.id)}
                      className="px-2.5 py-1 rounded-lg bg-purple-500/20 hover:bg-purple-500/30 text-purple-400 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 border border-purple-500/30"
                      title={t('apiKeys.copyBtn')}
                    >
                      {copiedKeyId === versatileKey.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-500">{t('apiKeys.copiedBtn')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t('apiKeys.copyBtn')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Filters & Search */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={t('apiKeys.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl bg-card border border-border text-xs sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                <span className="text-xs text-muted-foreground whitespace-nowrap">{t('apiKeys.filterScopeLabel')}</span>
                {[
                  { id: 'ALL', label: t('apiKeys.filterAll') },
                  { id: 'MULTI', label: t('apiKeys.filterMulti') },
                  { id: 'NEWS_FULL', label: t('apiKeys.filterNews') },
                  { id: 'MISSIONS_FULL', label: t('apiKeys.filterMissions') },
                  { id: 'MISSIONS_REVIEW', label: t('apiKeys.filterAi') },
                  { id: 'ADMIN_FULL', label: t('apiKeys.filterAdminFull') },
                ].map((filter) => (
                  <button
                    key={filter.id}
                    onClick={() => setScopeFilter(filter.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      scopeFilter === filter.id
                        ? 'bg-foreground text-background font-semibold'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none border-l border-border pl-3">
                <span className="text-xs text-muted-foreground whitespace-nowrap">{t('apiKeys.filterValidityLabel')}</span>
                {[
                  { id: 'ALL', label: t('apiKeys.filterAll') },
                  { id: 'ACTIVE', label: t('apiKeys.filterActive') },
                  { id: 'INACTIVE', label: t('apiKeys.filterInactive') },
                  { id: 'EXPIRED', label: t('apiKeys.filterExpired') },
                ].map((filter) => (
                  <button
                    key={filter.id}
                    onClick={() => setStatusFilter(filter.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      statusFilter === filter.id
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>

              {/* View Mode Switcher: 1 Màn Hình (Table) vs Dạng Thẻ (Cards) */}
              <div className="flex items-center gap-1 border-l border-border pl-3">
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-foreground text-background shadow-sm'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                  title={t('apiKeys.viewTableBtn')}
                >
                  <Table className="w-3.5 h-3.5" />
                  <span>{t('apiKeys.viewTableBtn')}</span>
                </button>
                <button
                  onClick={() => setViewMode('cards')}
                  className={`p-1.5 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    viewMode === 'cards'
                      ? 'bg-foreground text-background shadow-sm'
                      : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                  title={t('apiKeys.viewCardsBtn')}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{t('apiKeys.viewCardsBtn')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Dynamic Keys Display (Table or Cards) */}
          {filteredKeys.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-12 text-center text-muted-foreground shadow-sm">
              <Key className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-medium">{t('apiKeys.emptyFiltered')}</p>
            </div>
          ) : viewMode === 'table' ? (
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <table className="w-full table-fixed text-left text-xs">
                <thead className="bg-muted/40 border-b border-border text-muted-foreground font-semibold">
                  <tr>
                    <th className="py-2.5 px-3 w-[24%]">{t('apiKeys.colNameStatus')}</th>
                    <th className="py-2.5 px-2.5 w-[16%]">{t('apiKeys.colScopes')}</th>
                    <th className="py-2.5 px-2.5 w-[25%]">{t('apiKeys.colKeyCopyRotate')}</th>
                    <th className="py-2.5 px-2.5 w-[12%]">{t('apiKeys.colValidity')}</th>
                    <th className="py-2.5 px-3 w-[23%] text-right">{t('apiKeys.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredKeys.map((item) => {
                    const expInfo = formatExpirationInfo(item.expires_at);

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-muted/20 transition-all ${
                          recentlyRotatedKeyId === item.id
                            ? 'bg-emerald-500/15 ring-2 ring-emerald-500/60 shadow-md'
                            : expInfo.isExpired || item.is_active === 0
                            ? 'opacity-70 bg-muted/5'
                            : ''
                        }`}
                      >
                        {/* Col 1: Name, Status & Last Used */}
                        <td className="py-2.5 px-3 align-middle">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-all shrink-0 cursor-pointer ${
                                item.is_active === 1 && !expInfo.isExpired
                                  ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/30'
                                  : 'bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 border border-rose-500/30'
                              }`}
                              title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${item.is_active === 1 && !expInfo.isExpired ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
                              <span>{item.is_active === 1 && !expInfo.isExpired ? t('apiKeys.stateOn') : t('apiKeys.stateOff')}</span>
                            </button>

                            <span className="font-semibold text-foreground text-xs truncate" title={item.key_name}>
                              {item.key_name}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground min-w-0">
                            {item.description ? (
                              <span className="truncate max-w-[140px]" title={item.description}>{item.description}</span>
                            ) : (
                              <span className="font-mono text-[10px] opacity-60">ID: {item.id}</span>
                            )}
                            <span className="opacity-30">•</span>
                            <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0" title={item.last_used_at ? item.last_used_at : t('apiKeys.neverUsed')}>
                              {item.last_used_at
                                ? t('apiKeys.usedPrefix', { date: new Date(item.last_used_at).toLocaleDateString(locale) })
                                : t('apiKeys.neverUsed')}
                            </span>
                          </div>
                        </td>

                        {/* Col 2: Scope Badges */}
                        <td className="py-2.5 px-2.5 align-middle">
                          {renderScopeBadges(item.scope)}
                        </td>

                        {/* Col 3: Key Display, Quick Copy & Instant Rotate */}
                        <td className="py-2.5 px-2.5 align-middle">
                          <div className="inline-flex items-center gap-1 bg-background/80 border border-border/80 px-2 py-1 rounded-xl font-mono text-xs shadow-inner max-w-full">
                            <span className="text-foreground select-all font-semibold max-w-[120px] truncate text-[11px]" title={item.key_prefix}>
                              {item.key_prefix}
                            </span>

                            <button
                              onClick={() => handleCopy(item.key_prefix, item.id)}
                              className="px-1.5 py-0.5 rounded-md bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[11px] flex items-center gap-1 transition-all shrink-0 border border-primary/20 cursor-pointer"
                              title={t('apiKeys.copyBtn')}
                            >
                              {copiedKeyId === item.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span className="text-emerald-500">{t('apiKeys.copiedBtn')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>{t('apiKeys.copyBtn')}</span>
                                </>
                              )}
                            </button>

                            {!item.is_master && (
                              <button
                                onClick={() => handleRotateKey(item)}
                                disabled={rotatingKeyId === item.id}
                                className="px-1.5 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 font-bold text-[11px] flex items-center gap-1 transition-all shrink-0 border border-amber-500/30 cursor-pointer"
                                title={t('apiKeys.rotateBtn')}
                              >
                                <RefreshCw className={`w-3 h-3 ${rotatingKeyId === item.id ? 'animate-spin' : ''}`} />
                                <span>{rotatingKeyId === item.id ? t('apiKeys.rotatingBtn') : t('apiKeys.rotateBtn')}</span>
                              </button>
                            )}
                          </div>
                        </td>

                        {/* Col 4: Expiration */}
                        <td className="py-2.5 px-2.5 align-middle whitespace-nowrap">
                          <div className="space-y-0.5">
                            <div>{expInfo.badge}</div>
                            {expInfo.text && (
                              <div className="text-[10px] text-muted-foreground/80 font-mono truncate max-w-[120px]">
                                {expInfo.text}
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Col 5: Actions (Set Quyền, Gia Hạn, Vô Hiệu/Kích Hoạt, Xóa) */}
                        <td className="py-2.5 px-3 align-middle text-right">
                          <div className="flex items-center justify-end gap-1 flex-nowrap">
                            <button
                              onClick={() => handleOpenPermissionModal(item)}
                              className="px-2 py-1 rounded-lg border border-purple-500/40 text-purple-400 hover:bg-purple-500/15 text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm cursor-pointer"
                              title={t('apiKeys.setPermissionsForKeyBtn')}
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>{t('apiKeys.setPermissionsShortBtn')}</span>
                            </button>

                            <button
                              onClick={() => setExtendingKey(item)}
                              className="px-2 py-1 rounded-lg border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/15 text-[11px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm cursor-pointer"
                              title={t('apiKeys.extendBtn')}
                            >
                              <Hourglass className="w-3 h-3" />
                              <span>{t('apiKeys.extendBtn')}</span>
                            </button>

                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shadow-sm cursor-pointer ${
                                item.is_active === 1
                                  ? 'border-amber-500/40 text-amber-400 hover:bg-amber-500/15'
                                  : 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/15'
                              }`}
                              title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                            >
                              <Power className="w-3 h-3" />
                              <span>{item.is_active === 1 ? t('apiKeys.disableShortBtn') : t('apiKeys.enableBtn')}</span>
                            </button>

                            {!item.is_master && (
                              <button
                                onClick={() => handleDeleteKey(item)}
                                className="p-1 rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors shrink-0 shadow-sm cursor-pointer"
                                title={isEn ? 'Revoke & Delete Key' : 'Thu hồi & Xóa vĩnh viễn khóa API này'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            /* Card Grid View */
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredKeys.map((item) => {
                const expInfo = formatExpirationInfo(item.expires_at);

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border bg-card p-4 shadow-sm flex flex-col justify-between transition-all hover:border-primary/40 ${
                      recentlyRotatedKeyId === item.id
                        ? 'ring-2 ring-emerald-500/60 bg-emerald-500/10 border-emerald-500/40'
                        : expInfo.isExpired || item.is_active === 0
                        ? 'opacity-75 border-border/60 bg-muted/10'
                        : 'border-border'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-foreground text-sm">{item.key_name}</span>
                            <button
                              onClick={() => handleToggleActive(item)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold cursor-pointer ${
                                item.is_active === 1 && !expInfo.isExpired
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                              }`}
                              title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${item.is_active === 1 && !expInfo.isExpired ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`} />
                              <span>{item.is_active === 1 && !expInfo.isExpired ? t('apiKeys.stateActive') : t('apiKeys.stateDisabled')}</span>
                            </button>
                          </div>
                          {item.description ? (
                            <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{item.description}</p>
                          ) : (
                            <p className="text-[11px] font-mono text-muted-foreground/60 mt-1">ID: {item.id}</p>
                          )}
                        </div>
                        <div className="shrink-0">{expInfo.badge}</div>
                      </div>

                      <div className="my-2.5">
                        {renderScopeBadges(item.scope)}
                      </div>

                      <div className="my-3 flex items-center justify-between gap-2 bg-background border border-border/80 px-2.5 py-1.5 rounded-xl font-mono text-xs shadow-inner">
                        <span className="text-foreground select-all font-semibold truncate text-xs" title={item.key_prefix}>
                          {item.key_prefix}
                        </span>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleCopy(item.key_prefix, item.id)}
                            className="px-2 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-xs flex items-center gap-1 transition-all cursor-pointer border border-primary/20"
                            title={t('apiKeys.copyBtn')}
                          >
                            {copiedKeyId === item.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-500">{t('apiKeys.copiedBtn')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{t('apiKeys.copyBtn')}</span>
                              </>
                            )}
                          </button>

                          {!item.is_master && (
                            <button
                              onClick={() => handleRotateKey(item)}
                              disabled={rotatingKeyId === item.id}
                              className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 font-bold text-xs flex items-center gap-1 transition-all border border-amber-500/30 cursor-pointer"
                              title={t('apiKeys.rotateBtn')}
                            >
                              <RefreshCw className={`w-3 h-3 ${rotatingKeyId === item.id ? 'animate-spin' : ''}`} />
                              <span>{rotatingKeyId === item.id ? t('apiKeys.rotatingBtn') : t('apiKeys.rotateBtn')}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground px-0.5 mb-2 font-mono">
                        <span>{expInfo.text || t('apiKeys.expPermanent')}</span>
                        <span>
                          {item.last_used_at
                            ? t('apiKeys.usedPrefix', { date: new Date(item.last_used_at).toLocaleDateString(locale) })
                            : t('apiKeys.neverUsed')}
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-border flex items-center justify-between gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleOpenPermissionModal(item)}
                          className="px-2.5 py-1.5 rounded-xl border border-purple-500/40 text-purple-400 hover:bg-purple-500/15 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                          title={t('apiKeys.setPermissionsForKeyBtn')}
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>{t('apiKeys.setPermissionsShortBtn')}</span>
                        </button>

                        <button
                          onClick={() => setExtendingKey(item)}
                          className="px-2.5 py-1.5 rounded-xl border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/15 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                          title={t('apiKeys.extendBtn')}
                        >
                          <Hourglass className="w-3.5 h-3.5" />
                          <span>{t('apiKeys.extendBtn')}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleToggleActive(item)}
                          className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                            item.is_active === 1
                              ? 'border-amber-500/40 text-amber-400 hover:bg-amber-500/15'
                              : 'border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/15'
                          }`}
                          title={item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}
                        >
                          <Power className="w-3.5 h-3.5" />
                          <span>{item.is_active === 1 ? t('apiKeys.disableLongBtn') : t('apiKeys.enableBtn')}</span>
                        </button>

                        {!item.is_master && (
                          <button
                            onClick={() => handleDeleteKey(item)}
                            className="p-1.5 rounded-xl border border-rose-500/30 text-rose-400 hover:bg-rose-500/15 hover:text-rose-300 transition-colors cursor-pointer"
                            title={isEn ? 'Revoke & Delete Key' : 'Thu hồi & Xóa vĩnh viễn khóa này'}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Permissions Breakdown Tab */}
      {activeTab === 'permissions' && (
        <div className="space-y-4">
          <div className="p-4 rounded-2xl border border-purple-500/30 bg-purple-500/5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <Sparkles className="w-6 h-6 text-purple-400 shrink-0" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-foreground">{t('apiKeys.permissionsBannerTitle')}</h3>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                    {t('apiKeys.scopeCountBadge', { count: ALL_API_SCOPES.length })}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('apiKeys.permissionsBannerDesc')}
                </p>
                <div className="mt-1.5">{renderTierLegend()}</div>
              </div>
            </div>
            <div className="w-full sm:w-64 shrink-0">
              <input
                type="text"
                value={scopeCatalogQuery}
                onChange={(e) => setScopeCatalogQuery(e.target.value)}
                placeholder={t('apiKeys.scopeSearchPlaceholder')}
                className="w-full px-3 py-1.5 rounded-xl bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-purple-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {ALL_API_SCOPES.filter((scopeItem) => {
              const q = scopeCatalogQuery.trim().toLowerCase();
              if (!q) return true;
              return (
                scopeItem.id.toLowerCase().includes(q) ||
                scopeItem.name.toLowerCase().includes(q) ||
                scopeItem.category.toLowerCase().includes(q) ||
                scopeItem.description.toLowerCase().includes(q)
              );
            }).map((scopeItem) => {
              const Icon = scopeItem.icon;
              return (
                <div
                  key={scopeItem.id}
                  className={`p-4 rounded-2xl border ${scopeItem.badgeBorder} bg-gradient-to-br from-card to-card/60 space-y-2.5 shadow-sm`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${scopeItem.badgeBg} ${scopeItem.badgeText}`}>
                      <Icon className="w-3.5 h-3.5" />
                      {scopeItem.category}
                    </span>
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      {renderTierChip(getScopeSecurityTier(scopeItem.id))}
                      <span className="text-[11px] font-mono text-muted-foreground font-semibold truncate">
                        {scopeItem.id}
                      </span>
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-foreground">{scopeItem.name}</h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">{scopeItem.description}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* API Documentation Tab */}
      {activeTab === 'docs' && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 border-b border-border pb-2 overflow-x-auto scrollbar-none">
            <button
              onClick={() => setDocCategory('remote')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'remote'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              🚀 7 API Điều Khiển Từ Xa (Remote Control)
            </button>
            <button
              onClick={() => setDocCategory('universal')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'universal'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              ⚡ API Đa Năng (Set Quyền Bằng 1 Mã API)
            </button>
            <button
              onClick={() => setDocCategory('store')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'store'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              🛍️ API Code Bán & Gói Bán (Mới)
            </button>
            <button
              onClick={() => setDocCategory('telegram')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'telegram'
                  ? 'bg-cyan-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              🤖 API Quản Lý Telegram (Mới)
            </button>
            <button
              onClick={() => setDocCategory('news')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'news'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Newspaper className="w-3.5 h-3.5" />
              API Tin Tức
            </button>
            <button
              onClick={() => setDocCategory('icons')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'icons'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              API Logo & Icon Game (Mới)
            </button>
            <button
              onClick={() => setDocCategory('missions')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'missions'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              API Nhiệm Vụ & AI Pine
            </button>
            <button
              onClick={() => setDocCategory('giveaways')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'giveaways'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              API Giveaway (Mới)
            </button>
            <button
              onClick={() => setDocCategory('events')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'events'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              API Lịch Đếm Ngược (Mới)
            </button>
            <button
              onClick={() => setDocCategory('games')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'games'
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              API Quản Lý Game & Mã (Mới)
            </button>
            <button
              onClick={() => setDocCategory('sync')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'sync'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              API Đồng Bộ Master
            </button>
            <button
              onClick={() => setDocCategory('history')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                docCategory === 'history'
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'bg-card border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              API Lịch Sử & Xóa Mềm (Mới)
            </button>
          </div>
          
          {docCategory === 'store' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-4 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs leading-relaxed space-y-2">
                <div className="flex items-center gap-2 font-bold text-purple-400 text-sm">
                  <ShoppingBag className="w-4 h-4" />
                  <span>🛍️ Cổng Quản Lý Code Bán & Gói Sản Phẩm (Store & Inventory API)</span>
                </div>
                <p>
                  Endpoint <code>/api/store/manage</code> cung cấp toàn quyền quản trị danh mục gói sản phẩm bán (tạo, cập nhật, xóa gói, điều chỉnh giá bán / giá gốc, cấu hình hiển thị FOMO) và nạp kho mã code bán thực tế cho website. Mọi thay đổi về tồn kho mã code tự động kích hoạt tính toán lại số lượng tồn kho hiển thị (Quy tắc kho hàng thật = 0 thì hiển thị = 0 "HẾT HÀNG") và đồng bộ nguyên tử 1 - 1 lên Cửa Hàng <code>universal-mall-shop.pages.dev/store</code>.
                </p>
                <div className="flex flex-wrap gap-2 pt-1 font-mono text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">Scope yêu cầu: STORE_FULL</span>
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">Method: GET &amp; POST</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">Edge Cache Auto-Purge: Có</span>
                </div>
              </div>

              {/* Mẫu 1 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  Mẫu 1: Liệt kê danh sách gói sản phẩm &amp; số lượng tồn kho thực tế (GET - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Lấy toàn bộ danh sách gói sản phẩm bán trên sàn
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_products" \
  -H "X-API-Key: YOUR_API_KEY_HERE"

# Lọc theo game_slug hoặc danh mục (category: pack, card, item...)
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_products&game_slug=3q-dao-dao-dao&status=ACTIVE" \
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 2 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  Mẫu 2: Tạo mới gói sản phẩm / gói nạp chiết khấu (Action: create_product - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "create_product",
    "title": "Gói Nạp Đầu 200K Kim Cương",
    "game_slug": "sword-x-staff",
    "game_name": "Sword x Staff",
    "category": "pack",
    "category_label": "Gói nạp",
    "original_price": 200000,
    "current_price": 149000,
    "badge": "HOT BÁN CHẠY",
    "description": "Nhận ngay 200.000 Kim Cương và Quà Nạp Đầu Độc Quyền.",
    "cover_image_url": "https://universal-mall-shop.pages.dev/game_icons/sword-x-staff.webp",
    "virtual_sold_count": 86,
    "show_sold_count": true,
    "initial_codes": [
      "SXS200K_A8F1",
      "SXS200K_B9C2",
      "SXS200K_D3E4"
    ]
  }'`}
                </pre>
              </div>

              {/* Mẫu 3 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  Mẫu 3: Nạp kho hàng loạt mã code bán mới (Action: import_codes - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \
  -d '{
    "action": "import_codes",
    "product_id": "sp_sword-x-staff_pack1",
    "codes": [
      "CODE_VIP_001",
      "CODE_VIP_002",
      "CODE_VIP_003",
      "CODE_VIP_004",
      "CODE_VIP_005"
    ]
  }'`}
                </pre>
              </div>

              {/* Mẫu 4 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  Mẫu 4: Tra cứu danh sách mã code trong kho theo gói (GET list_codes - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Xem danh sách mã code chưa bán (AVAILABLE) của gói sản phẩm
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_codes&product_id=sp_sword-x-staff_pack1&status=AVAILABLE&limit=100" \
  -H "X-API-Key: YOUR_API_KEY_HERE"

# Xem toàn bộ mã đã bán kèm ID đơn hàng
curl -X GET "https://universal-mall-shop.pages.dev/api/store/manage?action=list_codes&product_id=sp_sword-x-staff_pack1&status=SOLD" \
  -H "X-API-Key: YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 5 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  Mẫu 5: Cập nhật thông tin gói bán &amp; Điều chỉnh FOMO (Action: update_product / adjust_fomo)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Cập nhật giá bán và huy hiệu khuyến mãi
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "update_product",
    "id": "sp_sword-x-staff_pack1",
    "current_price": 129000,
    "badge": "GIẢM SỐC 35%",
    "is_active": true
  }'

# Điều chỉnh số lượng đã bán ảo và hiển thị FOMO
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "adjust_fomo",
    "id": "sp_sword-x-staff_pack1",
    "virtual_sold_count": 120,
    "show_sold_count": true
  }'`}
                </pre>
              </div>

              {/* Mẫu 6 */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-400" />
                  Mẫu 6: Xóa lẻ mã code hoặc xóa toàn bộ gói bán (Action: delete_codes / delete_product)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Xóa các mã code chưa bán cụ thể khỏi kho
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "delete_codes",
    "product_id": "sp_sword-x-staff_pack1",
    "codes": ["CODE_VIP_001", "CODE_VIP_002"]
  }'

# Xóa vĩnh viễn gói sản phẩm khỏi Cửa Hàng (kèm toàn bộ mã tồn kho chưa bán)
curl -X POST https://universal-mall-shop.pages.dev/api/store/manage \
  -H "Content-Type: application/json" \
  -H "X-API-Key: YOUR_API_KEY_HERE" \
  -d '{
    "action": "delete_product",
    "id": "sp_sword-x-staff_pack1"
  }'`}
                </pre>
              </div>

              {/* Mẫu 7: JavaScript Fetch */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-purple-400" />
                  Mẫu 7: Tích hợp tự động hóa nạp kho (Node.js / JavaScript Fetch)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/store/manage', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_API_KEY_HERE',
  },
  body: JSON.stringify({
    action: 'import_codes',
    product_id: 'sp_sword-x-staff_pack1',
    codes: ['GIFTCODE_AUTO_1', 'GIFTCODE_AUTO_2']
  }),
});

const data = await res.json();
console.log('Kết quả nạp kho:', data.imported_count, 'Tồn kho mới:', data.total_stock_now);`}
                </pre>
              </div>

              {/* Mẫu 8: First Purchase Campaign Management */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-rose-400" />
                  Mẫu 8: Quản lý Chiến Dịch Ưu Đãi Mua Lần Đầu (GET / POST - Scope: FIRST_PURCHASE_MANAGE)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Đọc toàn bộ cấu hình chiến dịch, thống kê và danh sách lượt mua
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/first-purchase" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# 2. Cập nhật cấu hình từng phần (Partial Update)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/first-purchase" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "enabled": true,
    "offer_price": 2000,
    "max_original_price": 30000,
    "require_verified_email": false,
    "excluded_product_ids": ["sp_1793943215070_fxm", "BỘ CODE"]
  }'

# 3. Đặt lại quyền mua ưu đãi (Reset Offer) cho 1 thành viên
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/first-purchase" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "action": "reset_offer",
    "memberEmail": "member@gmail.com",
    "productId": "sp_hiep-khach-hanh_nhu-lai",
    "reason": "Hỗ trợ khách hàng đổi thiết bị"
  }'

# 4. Tra cứu cờ ưu đãi mua lần đầu riêng từng tiện ích (Utilities)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/utilities/first-purchase" \\
  -H "Authorization: Bearer YOUR_API_KEY_OR_SECRET"

# 5. Cập nhật cờ ưu đãi mua lần đầu riêng cho 1 tiện ích (Bật / Giá riêng / Trần riêng)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/utilities/first-purchase/ut_vs_05_vip_7d" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_OR_SECRET" \\
  -d '{
    "first_purchase_enabled": true,
    "first_purchase_price": 5000,
    "first_purchase_max_price": 30000
  }'

# 6. Cập nhật cờ ưu đãi mua lần đầu riêng cho 1 gói cửa hàng (Store Product)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/store/first-purchase/sp_hiep-khach-hanh_nhu-lai" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_OR_SECRET" \\
  -d '{
    "first_purchase_enabled": true,
    "first_purchase_price": 2000
  }'`}
                </pre>
              </div>

              {/* Mẫu 9: Escalating Price Management */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-amber-400" />
                  Mẫu 9: Quản lý Hình Thức Nâng Giá Theo Gói (Scope: ESCALATING_MANAGE)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Liệt kê toàn bộ các gói đang bật hình thức Nâng Giá kèm bậc giá hiện tại & tiếp theo
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/escalating/packages" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# 2. Xem lịch sử đơn hàng đã mua theo thang giá của 1 gói
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/escalating/history?product_id=sp_idle-cat-gunner_mw5yrnka" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# 3. Đặt lại thang giá về mốc ban đầu (Reset Escalating Price)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/escalating/reset" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "productId": "sp_idle-cat-gunner_mw5yrnka",
    "reason": "Khởi động mùa giải mới, đưa giá về mốc ban đầu"
  }'`}
                </pre>
              </div>

              {/* Mẫu 10: Security & Audit Logs */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Mẫu 10: Tra Cứu Nhật Ký Kiểm Toán (Scope: FIRST_PURCHASE_MANAGE / ESCALATING_MANAGE / ADMIN_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Tra cứu nhật ký thay đổi chiến dịch mua lần đầu (phân trang page 1, 20 bản ghi)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/audit-log?scope=first-purchase&page=1&limit=20" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"

# Tra cứu nhật ký thao tác Nâng Giá
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/audit-log?scope=escalating&page=1&limit=20" \\
  -H "X-API-Key: YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 11: Member Wallet Balance Adjustment */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-400" />
                  Mẫu 11: Điều Chỉnh Số Dư Ví Thành Viên — Nạp / Trừ Core (Scope: MEMBERS_FULL / ADMIN_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Cộng Core cho thành viên (type: ADD)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/adjust-balance" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "memberId": "usr_1793366379892_cb88",
    "amount": 100,
    "type": "ADD",
    "reason": "Thưởng sự kiện thành viên tích cực",
    "idempotencyKey": "adj_muse_reward_001"
  }'

# 2. Trừ Core của thành viên (type: SUBTRACT)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/adjust-balance" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "memberId": "muse@synqp.com",
    "amount": 50,
    "type": "SUBTRACT",
    "reason": "Thu hồi Core nạp nhầm"
  }'`}
                </pre>
              </div>

              {/* Mẫu 12: Members API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-400" />
                  Mẫu 12: Quản Lý Danh Sách & Tài Khoản Thành Viên (Scope: MEMBERS_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Danh sách thành viên (lọc theo role, status, tìm kiếm, phân trang)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/members?page=1&limit=20&status=ACTIVE&search=minh" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Xem chi tiết 1 thành viên
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Cập nhật thông tin thành viên (displayName, phone, status, role)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"displayName": "Minh Huỳnh Pro", "phone": "0987654321"}'

# 4. Khóa tài khoản thành viên
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88/ban" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"reason": "Gian lận nhiệm vụ"}'

# 5. Mở khóa tài khoản thành viên
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/members/usr_1793366379892_cb88/unban" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 13: Wallets API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Coins className="w-4 h-4 text-emerald-400" />
                  Mẫu 13: Quản Lý Ví & Biến Động Số Dư (Scope: WALLET_MANAGE / MEMBERS_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Tra cứu biến động số dư ví toàn sàn (lọc theo memberId, loại DEPOSIT/PURCHASE/REFUND, phân trang)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/wallets/transactions?page=1&limit=20&type=DEPOSIT" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Tra cứu số dư và 20 giao dịch gần nhất của 1 thành viên
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/wallets/usr_1793366379892_cb88" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 14: Orders API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-amber-400" />
                  Mẫu 14: Quản Lý Đơn Hàng Code & Hoàn Tiền (Scope: ORDERS_FULL / STORE_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Danh sách đơn hàng hợp nhất nền tảng + gian hàng (lọc trạng thái, phương thức cụ thể hoặc nhóm, phân trang D1 SQL + KPI)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/orders?page=1&limit=25&source=ALL&status=DELIVERED&paymentMethod=momo_direct" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# Hoặc lọc theo nhóm thanh toán (paymentGroup=VIETQR|WALLET) và loại sản phẩm (orderType=PHYSICAL|DIGITAL)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/orders?page=1&limit=25&paymentGroup=VIETQR&orderType=DIGITAL" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Chi tiết 1 đơn hàng (hỗ trợ cả đơn sàn orders và đơn gian hàng seller_orders, kèm mã kho đã phát)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/orders/ORD-1793366379892" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Hoàn tiền đơn hàng (hồi mã kho, hoàn Core về ví thành viên)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/orders/ORD-1793366379892/refund" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"reason": "Khách mua nhầm gói, hoàn tiền theo yêu cầu"}'`}
                </pre>
              </div>

              {/* Mẫu 14b: Mua Bán Trực Tiếp 0 ₫ (Peer Direct Market API) */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-emerald-400" />
                  Mẫu 14b: Quản Trị Mua Bán Trực Tiếp 0 ₫ & Xử Lý Sự Cố (Scope: PEER_MARKET_MANAGE / PEER_MARKET_DISPUTES_MANAGE)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Xem cấu hình cờ thí điểm & số liệu phễu Mua bán trực tiếp (0 ₫ phí sàn)
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/peer-market/config" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Bật/tắt cờ thí điểm & danh sách người bán thí điểm (tạm dừng allow_create không ảnh hưởng giao dịch đang chạy)
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/peer-market/config" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"enabled": true, "allow_create": false, "pilot_seller_ids": ["sel_pilot_01"], "default_hold_hours": 24}'

# 3. Xem danh sách báo cáo sự cố & ghi kết quả xử lý
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/peer-market/reports?status=OPEN" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/peer-market/reports/prep_xxx/resolve" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"status": "RESOLVED_REOPEN_LISTING", "admin_resolution": "Xác nhận hai bên chưa giao hàng, mở lại tin đăng."}'`}
                </pre>
              </div>

              {/* Mẫu 14c: Quản Trị Slot Tài Trợ & Đấu Giá Vị Trí Nổi Bật (Scope: SPONSORED_SLOTS_MANAGE) */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-400" />
                  Mẫu 14c: Quản Trị Slot Tài Trợ &amp; Đấu Giá Vị Trí (Scope: SPONSORED_SLOTS_MANAGE)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Xem tổng quan doanh thu Core, cấu hình 3 khu vực, hàng chờ duyệt & phiên đấu giá
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/sponsored/overview" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Tặng Slot 0đ cho Gian hàng nội bộ hoặc chốt phiên đấu giá hằng ngày
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/sponsored/grant-free" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"advertiser_type": "INTERNAL_SHOP", "seller_id": "sel_xxx", "zone_id": "FEATURED_STORES_STRIP", "duration_days": 3}'
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/sponsored/auctions/settle" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" -d '{}'`}
                </pre>
              </div>

              {/* Mẫu 14d: Trung Tâm Công Tắc Tính Năng Hàng Số (Scope: DIGITAL_FEATURES_READ / DIGITAL_FEATURES_MANAGE) */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Zap className="w-4 h-4 text-violet-400" />
                  Mẫu 14d: Trung Tâm Công Tắc Tính Năng Hàng Số (Scope: DIGITAL_FEATURES_READ / DIGITAL_FEATURES_MANAGE)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Đọc 7 cờ tính năng hàng số & phiên bản hiện hành (Scope: DIGITAL_FEATURES_READ)
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/digital-features" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Bật/tắt công tắc có chống ghi đè đồng thời expectedVersion (Scope: DIGITAL_FEATURES_MANAGE)
curl -X PATCH "https://admin-universal-mall.pages.dev/api/admin/digital-features/offer_compare" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"enabled": true, "expectedVersion": 1}'

# 3. Xem nhật ký audit bật/tắt cờ & duyệt chào giá (Scope: DIGITAL_FEATURES_READ)
curl -X GET "https://admin-universal-mall.pages.dev/api/admin/digital-features/audit?limit=30" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 15: SePay API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-teal-400" />
                  Mẫu 15: Liên Kết SePay & Cấu Hình Ngân Hàng (Scope: SEPAY_FULL / WALLET_MANAGE)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Lịch sử giao dịch SePay D1 (phân trang, tìm kiếm mã GD/nội dung, tính tổng tiền)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/sepay/transactions?page=1&limit=20&search=97104172" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Xem cấu hình tài khoản nhận tiền SePay
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/sepay/config" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Cập nhật cấu hình SePay (hỗ trợ cập nhật từng trường riêng)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/sepay/config" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"accountNumber": "0000000000", "bankName": "MBBank", "accountHolder": "SAMPLE SHOP"}'`}
                </pre>
              </div>

              {/* Mẫu 16: Free Codes API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Tag className="w-4 h-4 text-indigo-400" />
                  Mẫu 16: Quản Lý Giftcode Miễn Phí (Scope: FREE_CODES_FULL / GAMES_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Danh sách giftcode miễn phí (lọc theo game_slug, status, tìm kiếm)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/free-codes?game_slug=genshin-impact&status=ACTIVE&limit=20" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Thêm mới 1 mã giftcode
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/free-codes" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"code": "GENSHIN2026", "game_slug": "genshin-impact", "rewards": "300 Nguyên Thạch", "status": "ACTIVE"}'

# 3. Sửa mã giftcode
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/free-codes/code_12345" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"rewards": "500 Nguyên Thạch + 50k Mora"}'

# 4. Xóa lẻ 1 mã
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/free-codes/code_12345" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 5. Xóa hàng loạt danh sách mã
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/free-codes" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"ids": ["code_1", "code_2", "code_3"]}'`}
                </pre>
              </div>

              {/* Mẫu 17: Submissions API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Inbox className="w-4 h-4 text-sky-400" />
                  Mẫu 17: Duyệt Giftcode Khách Đóng Góp (Scope: SUBMISSIONS_FULL / GAMES_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Danh sách mã khách gửi (lọc status: PENDING / APPROVED / REJECTED)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/submissions?status=PENDING" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Duyệt mã (tự động nạp vào bảng codes)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/submissions/sub_1793366379892/approve" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Từ chối mã kèm lý do
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/submissions/sub_1793366379892/reject" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"reason": "Mã đã hết hạn sử dụng"}'

# 4. Lấy danh sách báo mã lỗi một chạm (PENDING / RESOLVED_CONFIRMED)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/code-reports?status=PENDING" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 5. Xử lý báo cáo mã lỗi (action: confirmed / invalid / dismiss)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/code-reports/rep_1794295831_abc/resolve" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"action": "confirmed", "note": "Xác nhận mã đã hết hạn"}'

# 6. Lấy danh sách bình luận game chờ duyệt
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/comments?status=PENDING" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 7. Duyệt bình luận game công khai
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/comments/cm_1794295832_xyz/approve" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 18: Web Content CMS API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <FileText className="w-4 h-4 text-purple-400" />
                  Mẫu 18: Quản Lý Khối Nội Dung CMS Web (Scope: CONTENT_FULL / NEWS_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Lấy toàn bộ danh sách khối nội dung CMS
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/content" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Xem chi tiết khối nội dung theo key
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/content/hero_banner" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 3. Cập nhật khối nội dung CMS
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/content/hero_banner" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"title": "Cổng Giftcode Game Số 1 Việt Nam 2026", "subtitle": "Cập nhật giftcode 24/7"}'

# 4. Đổi tên sàn, nhãn AI & đơn vị Ví toàn hệ thống (Scope: BRAND_MANAGE)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/brand" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"brandName": "Nova Mega Mall", "shortName": "Nova Mall", "aiBrandName": "Nova AI", "coreUnitName": "Xu"}'`}
                </pre>
              </div>

              {/* Mẫu 19: Utilities API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-cyan-400" />
                  Mẫu 19: Quản Lý Gói Tiện Ích & Kho Hàng (Scope: UTILITIES_FULL / STORE_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Danh sách toàn bộ 18 tiện ích game
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/utilities" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Tạo mới 1 gói tiện ích
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/utilities" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"id": "ut_custom_vpn", "title": "Gói VPN Game VIP 30 Ngày", "price": 45000, "stock": 100}'

# 3. Cập nhật thông tin gói tiện ích
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/utilities/ut_custom_vpn" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"price": 39000, "description": "VPN giảm ping siêu tốc"}'

# 4. Cập nhật kho hàng tiện ích (đặt số tuyệt đối hoặc cộng/trừ delta)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/utilities/ut_custom_vpn/stock" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"stock_quantity": 250}'

# 5. Xóa vĩnh viễn gói tiện ích khỏi CSDL và setting KV
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/utilities/ut_custom_vpn" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"`}
                </pre>
              </div>

              {/* Mẫu 20: Growth & Viral API */}
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  Mẫu 20: Cấu Hình Tăng Trưởng & Viral (Scope: GROWTH_FULL / STORE_FULL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Đọc cấu hình tăng trưởng (vòng quay, điểm danh, nạp đầu, đua top)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/growth" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE"

# 2. Cập nhật cấu hình tăng trưởng (hỗ trợ partial update)
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/growth" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_HERE" \\
  -d '{"lucky_wheel_enabled": true, "checkin_streak_bonus": 500}'`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'telegram' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-xs leading-relaxed">
                <span className="font-bold text-cyan-400">🤖 Cổng Điều Hành Nhóm Telegram Cho AI Agent (Muse) & Quản Trị Viên:</span> Endpoint <code>POST /api/telegram/manage</code> cho phép quản lý toàn bộ nhóm chat Telegram (đọc trạng thái nhóm/admin, phân trang tin nhắn webhook, xóa/ghim tin nhắn, cấm/hạn chế thành viên, sửa tên/mô tả nhóm, tạo/thu hồi link mời) bằng Khóa API mang scope <code>TELEGRAM_FULL</code> mà <b>không cần cầm Bot Token</b>.
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  Mẫu 1: Đọc Thông Tin Nhóm & Danh Sách Admin (Action: get_chat / get_administrators)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Lấy thông tin nhóm (Tên, mô tả, số lượng thành viên, permissions)
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{ "action": "get_chat" }'

# Lấy danh sách quản trị viên của nhóm
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{ "action": "get_administrators" }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  Mẫu 2: Phân Trang Lịch Sử Tin Nhắn Nhận Từ Webhook (Action: get_recent_messages)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "get_recent_messages",
    "limit": 30,
    "offset": 0
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  Mẫu 3: Xóa & Ghim Tin Nhắn Trong Nhóm (Action: delete_message / pin_message / unpin_message)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Ghim tin nhắn thông báo quan trọng
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "pin_message",
    "message_id": 12345,
    "disable_notification": false
  }'

# 2. Xóa tin nhắn rác hoặc vi phạm quy tắc
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "delete_message",
    "message_id": 12345
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  Mẫu 4: Cấm & Hạn Chế Thành Viên (Action: ban_member / restrict_member)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Cấm thành viên vi phạm và thu hồi mọi tin nhắn cũ
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "ban_member",
    "user_id": 987654321,
    "revoke_messages": true
  }'

# Hạn chế quyền gửi tin nhắn trong 24 giờ
curl -X POST https://universal-mall-shop.pages.dev/api/telegram/manage \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_FULL" \
  -d '{
    "action": "restrict_member",
    "user_id": 987654321,
    "duration_hours": 24,
    "permissions": {
      "can_send_messages": false,
      "can_send_media_messages": false
    }
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  Mẫu 5: Đăng Tin Tức / Mã Code / Thông Báo Lên Nhóm (POST /api/telegram/notify)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/notify \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_NOTIFY" \
  -d '{
    "kind": "new_code",
    "game_slug": "genshin-impact",
    "game_name": "Genshin Impact",
    "codes": ["GENSHINGIFT", "NATLAN2026"],
    "title": "Mã mới khám phá Natlan",
    "source_name": "Pine Universal Mall",
    "source_url": "https://universal-mall-shop.pages.dev/code/genshin-impact"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  Mẫu 6: Báo Mã Mới Cho Người Theo Dõi Game Qua Telegram DM (POST /api/telegram/notify-followers)
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  Gửi thông báo mã mới trực tiếp vào tin nhắn riêng Telegram cho những người dùng đã liên kết bot và theo dõi tựa game này (Khung giờ gửi: 09:00 - 22:00 VN, ngoài khung giờ tự lưu hàng chờ).
                </p>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/notify-followers \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_NOTIFY" \\
  -d '{
    "game_slug": "hiep-khach-hanh",
    "game_name": "Hiệp Khách Hành",
    "codes": [
      {
        "code": "HKHVIP888",
        "reward": "100 Kim Cương, 5 Rương Trang Bị Tím",
        "expired_at": "31/12/2026",
        "notes": "Mã mới phát hành từ NPH Joy Game"
      }
    ],
    "source_name": "NPH Joy Game",
    "source_url": "https://universal-mall-shop.pages.dev/game/hiep-khach-hanh"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  Mẫu 7: Xả Hàng Chờ & Gửi Tin Tổng Hợp Ngoài Giờ (POST /api/telegram/send-pending-digest)
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  Gom toàn bộ mã chờ phát sinh ban đêm (ngoài 09:00 - 22:00) thành 1 tin nhắn tổng hợp duy nhất cho từng người theo dõi để không spam thông báo.
                </p>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/telegram/send-pending-digest \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY_WITH_TELEGRAM_NOTIFY"`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Universal Set Permissions API */}
          {docCategory === 'universal' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs leading-relaxed">
                <span className="font-bold text-purple-400">⚡ API Đa Năng:</span> Sử dụng 1 mã API Quản trị (hoặc khóa Đa Năng có quyền <code>API_KEYS_FULL</code> / <code>ADMIN_FULL</code>) để gọi endpoint <code>POST /api/api-keys/set-permissions</code> nhằm cấu hình và set bất kỳ tổ hợp quyền nào cho các mã API trên hệ thống.
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  Mẫu 1: Dùng 1 Mã API Để Set Quyền Cho Mã Khác (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/api-keys/set-permissions \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_ADMIN_OR_VERSATILE_KEY" \\
  -d '{
    "key_id": "ak_preset_multi_versatile",
    "scopes": [
      "NEWS_FULL",
      "MISSIONS_FULL",
      "GAMES_FULL",
      "GIVEAWAYS_FULL",
      "SYNC_FULL"
    ]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-purple-400" />
                  Mẫu 2: Set Quyền Bằng JavaScript (Node.js / Fetch API)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/api-keys/set-permissions', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_ADMIN_OR_VERSATILE_KEY',
  },
  body: JSON.stringify({
    key_id: 'ak_preset_multi_versatile',
    scopes: ['NEWS_FULL', 'MISSIONS_FULL', 'SYNC_FULL'],
    description: 'Khóa đa năng cập nhật qua API tự động'
  })
});
const data = await res.json();
console.log('Kết quả cập nhật:', data);`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'news' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-500" />
                  Mẫu 1: Đăng bài viết mới hoặc Đặt lịch hẹn giờ (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/news \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "title": "Tổng Hợp Giftcode Game Mới Tháng 11/2026",
    "content": "Nội dung bài viết chi tiết ở đây...",
    "tags": ["Tin Mới", "Giftcode"],
    "status": "SCHEDULED",
    "scheduled_publish_at": "2026-11-01T08:00:00.000Z"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-emerald-500" />
                  Mẫu 2: Cập nhật / Sửa nội dung bài viết (JavaScript)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/news/news_123', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_API_KEY_HERE',
  },
  body: JSON.stringify({
    title: 'Tiêu đề bài viết sau khi cập nhật',
    content: 'Nội dung mới...',
    status: 'PUBLISHED'
  })
});
const data = await res.json();
console.log(data);`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'icons' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  Mẫu 1: Tải logo thật và tự động đối chiếu Store (JSON Payload)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/games/upload-icon \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -d '{
    "slug": "kof-legend",
    "image_url": "https://play-lh.googleusercontent.com/F3o9a5E96MFcfrjlp526Goj6EMQtnCsp1t9Bwp_Kzg1kUsIKttc3VRVqxxP-NrbyZwKwx7fv8cE4n-Pk99A86g=s0-br30",
    "store_url": "https://play.google.com/store/apps/details?id=com.huanle.kof.sea",
    "verify": true
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  Mẫu 2: Tải file ảnh trực tiếp từ máy (Multipart Form-Data)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/games/upload-icon \\
  -H "X-API-Key: YOUR_API_KEY_HERE" \\
  -F "slug=kof-legend" \\
  -F "file=@icon_kyo_512.webp;type=image/webp" \\
  -F "store_url=https://play.google.com/store/apps/details?id=com.huanle.kof.sea"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-sky-400" />
                  Mẫu 3: Tải và xác minh logo tự động (JavaScript Fetch)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/games/upload-icon', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_API_KEY_HERE',
  },
  body: JSON.stringify({
    slug: 'kof-legend',
    image_url: 'https://play-lh.googleusercontent.com/...',
    store_url: 'https://play.google.com/store/apps/details?id=com.huanle.kof.sea',
    verify: true,
  }),
});
const data = await res.json();
console.log(data); // { success: true, iconUrl: '/game_icons/kof-legend.webp?v=...', verified: true }`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Games & Codes API (GAMES_MANAGE & GAMES_FULL) */}
          {docCategory === 'games' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-300 text-xs leading-relaxed">
                <span className="font-bold text-teal-400">🎮 Quyền Quản Trị GAMES_MANAGE & GAMES_FULL:</span> Toàn quyền sửa thông tin game live (<code className="bg-black/40 px-1.5 py-0.5 rounded text-teal-200 font-mono">update_game</code>: chỉ đổi trường được gửi, giữ nguyên mã), xóa lẻ từng mã khỏi game live (<code className="bg-black/40 px-1.5 py-0.5 rounded text-teal-200 font-mono">delete_codes</code>: đúng phạm vi slug, phân biệt hoa/thường, không ảnh hưởng game khác), và đặt icon live (<code className="bg-black/40 px-1.5 py-0.5 rounded text-teal-200 font-mono">update_icon_live</code>: xác minh file tồn tại và là ảnh thật). Chấp nhận Header <code className="bg-black/40 px-1.5 py-0.5 rounded text-teal-200 font-mono">Authorization: Bearer &lt;KEY&gt;</code> hoặc <code className="bg-black/40 px-1.5 py-0.5 rounded text-teal-200 font-mono">X-Api-Key: &lt;KEY&gt;</code>.
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-teal-400" />
                  Mẫu 1: Sửa Thông Tin Game Live (Action: update_game - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "update_game",
    "slug": "sword-x-staff",
    "publisher": "Boltray Games"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-400" />
                  Mẫu 2: Xóa Lẻ Từng Mã Khỏi Game Live (Action: delete_codes - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "delete_codes",
    "slug": "sword-x-staff",
    "codes": ["LEVELUPNOW", "SXSWITHYOU", "LUCKYGACHA", "SXSFACEBOOK"]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-sky-400" />
                  Mẫu 3: Đặt Icon Live Về Tập Tin Có Sẵn (Action: update_icon_live - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "update_icon_live",
    "slug": "sword-x-staff-funtap",
    "iconUrl": "/game_icons/sword-x-staff.webp"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  Mẫu 4: Cập Nhật &amp; Tải Icon Game Live Từ URL Ảnh (Action: update_icon_from_url - cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/crawler/ingest-codes \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "action": "update_icon_from_url",
    "slug": "idle-cat-gunner",
    "image_url": "https://play-lh.googleusercontent.com/DP5-B3_N_pnc3SvmC2jXR61qDewhniXTQrIzhLKdVLkmLDcx8FtIi7Eh16KM59HhAHA3bTb0tDk0YP7WMFpUTWc=s0-br30"
  }'`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'missions' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-indigo-400" />
                  Mẫu 1: AI Lấy danh sách bài nộp chờ duyệt (GET /api/missions/ai/pending)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/missions/ai/pending?limit=20" \\
  -H "X-API-Key: YOUR_AI_KEY_HERE"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-indigo-400" />
                  Mẫu 2: AI Gửi kết quả duyệt bài và tự động trả thưởng (POST /api/missions/ai/review)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`const res = await fetch('https://universal-mall-shop.pages.dev/api/missions/ai/review', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-API-Key': 'YOUR_AI_KEY_HERE',
  },
  body: JSON.stringify({
    submission_id: 'sub_123456789',
    decision: 'APPROVED', // hoặc 'REJECTED'
    reason: 'Link bài đăng hợp lệ trên nhóm, đủ hashtag yêu cầu.',
    ai_confidence: 0.98
  })
});
const result = await res.json();
console.log(result);`}
                </pre>
              </div>
            </div>
          )}

          {docCategory === 'sync' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-500" />
                  Mẫu: Đồng bộ toàn bộ dữ liệu qua Master API (POST /api/sync)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/sync \\
  -H "Content-Type: application/json" \\
  -H "X-Sync-Key: YOUR_MASTER_KEY_HERE" \\
  -d '{
    "newsArticles": [...],
    "missions": [...]
  }'`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Soft-Delete History & Recovery API (HISTORY_FULL) */}
          {docCategory === 'history' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
                <span className="font-bold text-amber-400">🗂️ {t('apiKeys.historyDocBannerTitle')}</span>{' '}
                {t('apiKeys.historyDocBannerDesc')}
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  {t('apiKeys.historyDocExample1Title')}
                </h4>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('apiKeys.historyDocExample1Params')}
                </p>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/admin/history?type=ALL&limit=50&offset=0&include_restored=false" \\
  -H "X-Api-Key: YOUR_HISTORY_OR_ADMIN_KEY"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-emerald-400" />
                  {t('apiKeys.historyDocExample2Title')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST "https://universal-mall-shop.pages.dev/api/admin/history" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_HISTORY_OR_ADMIN_KEY" \\
  -d '{
    "action": "restore",
    "id": "del_sample_record_001"
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-rose-400" />
                  {t('apiKeys.historyDocExample3Title')}
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST "https://universal-mall-shop.pages.dev/api/admin/history" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_HISTORY_OR_ADMIN_KEY" \\
  -d '{
    "action": "soft_delete",
    "recordType": "news",
    "recordId": "news_sample_001",
    "recordSlug": "sample-news-slug",
    "title": "Sample News Title",
    "deleteReason": "Archived by maintenance bot"
  }'`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Giveaways API (GIVEAWAYS_FULL) */}
          {docCategory === 'giveaways' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs leading-relaxed">
                <span className="font-bold text-purple-400">🎁 Quyền Quản Trị GIVEAWAYS_FULL:</span> Cho phép bot và hệ thống bên ngoài toàn quyền tra cứu chiến dịch giveaway, lấy danh sách mã kho, nạp hàng loạt giftcode, bật/tắt đợt phát và reset hồi chiêu. Chấp nhận Header <code className="bg-black/40 px-1.5 py-0.5 rounded text-purple-200 font-mono">X-Api-Key: &lt;KEY&gt;</code> hoặc <code className="bg-black/40 px-1.5 py-0.5 rounded text-purple-200 font-mono">Authorization: Bearer &lt;KEY&gt;</code>.
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  Mẫu 1: Tra Cứu Toàn Bộ Đợt Phát & Tồn Kho Chi Tiết (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/giveaways/manage?status=ALL" \\
  -H "X-Api-Key: YOUR_GIVEAWAY_OR_ADMIN_KEY"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  Mẫu 2: Nạp Thêm Hàng Loạt Mã Giftcode Vào Kho Đợt Phát (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X PUT https://universal-mall-shop.pages.dev/api/giveaways/manage \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_GIVEAWAY_OR_ADMIN_KEY" \\
  -d '{
    "action": "ADD_CODES",
    "giveaway_id": "gw_genshin-impact",
    "codes": [
      "GENSHIN_VIP_001",
      "GENSHIN_VIP_002",
      "GENSHIN_VIP_003"
    ]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-purple-400" />
                  Mẫu 3: Tạo Mới Chiến Dịch Giveaway Đầy Đủ Thông Số (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/giveaways/manage \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_GIVEAWAY_OR_ADMIN_KEY" \\
  -d '{
    "title": "Code riêng Honkai Star Rail VIP",
    "game_slug": "honkai-star-rail",
    "game_name": "Honkai: Star Rail",
    "description": "Code VIP độc quyền dành cho thành viên may mắn.",
    "rewards": "300 Ngọc Ánh Sao + 50.000 Điểm Tín Dụng",
    "max_per_user": 1,
    "max_per_ip": 1,
    "cooldown_minutes": 60,
    "virtual_remaining_addition": 25,
    "is_active": true,
    "codes": [
      "HSR_STAR_01",
      "HSR_STAR_02"
    ]
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-purple-400" />
                  Mẫu 4: Bật/Tắt Đợt Phát Hoặc Mở Ngay Lập Tức (JavaScript / Fetch)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`// 1. Reset thời gian chờ toàn sàn (Khách có thể giật code tiếp theo ngay lập tức)
await fetch('https://universal-mall-shop.pages.dev/api/giveaways/manage', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'YOUR_GIVEAWAY_OR_ADMIN_KEY',
  },
  body: JSON.stringify({
    action: 'RESET_COOLDOWN',
    id: 'gw_genshin-impact',
  }),
});

// 2. Tạm dừng / Kích hoạt lại đợt phát
await fetch('https://universal-mall-shop.pages.dev/api/giveaways/manage', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'YOUR_GIVEAWAY_OR_ADMIN_KEY',
  },
  body: JSON.stringify({
    action: 'TOGGLE_ACTIVE',
    id: 'gw_genshin-impact',
    is_active: false, // hoặc true để mở lại
  }),
});`}
                </pre>
              </div>
            </div>
          )}

          {/* Docs: Event Scheduler API (EVENT_SCHEDULER_FULL) */}
          {docCategory === 'events' && (
            <div className="space-y-4 bg-card border border-border p-5 rounded-2xl">
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs leading-relaxed">
                <span className="font-bold text-amber-400">⏰ Quyền Quản Trị EVENT_SCHEDULER_FULL:</span> Toàn quyền quản trị lịch sự kiện, đồng hồ đếm ngược tự động, lên lịch phát code/flash sale sản phẩm, kích hoạt Giờ G ngay lập tức và ghim banner trang chủ. Chấp nhận Header <code className="bg-black/40 px-1.5 py-0.5 rounded text-amber-200 font-mono">X-Api-Key: &lt;KEY&gt;</code> hoặc <code className="bg-black/40 px-1.5 py-0.5 rounded text-amber-200 font-mono">Authorization: Bearer &lt;KEY&gt;</code>.
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  Mẫu 1: Lấy Danh Sách Lịch Sự Kiện Kèm Trạng Thái Đếm Ngược Realtime (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X GET "https://universal-mall-shop.pages.dev/api/event-scheduler?status=ALL" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY"`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  Mẫu 2: Tạo Lịch Sự Kiện Đếm Ngược Mới (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`curl -X POST https://universal-mall-shop.pages.dev/api/event-scheduler \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY" \\
  -d '{
    "title": "Đợt Phát Giftcode VIP Giang Hồ Kỳ Ngộ",
    "subtitle": "Đếm ngược đến giờ mở kho mã đặc biệt dành riêng cho thành viên",
    "type": "GIVEAWAY",
    "target_id": "gw_giang-ho-ky-ngo",
    "game_slug": "giang-ho-ky-ngo",
    "game_name": "Giang Hồ Kỳ Ngộ",
    "start_time": "2026-11-01T12:00:00.000Z",
    "end_time": "2026-11-01T18:00:00.000Z",
    "countdown_lead_hours": 72,
    "show_top_banner": true,
    "show_in_giveaways": true,
    "theme": "fire",
    "badge_label": "SẮP DIỄN RA",
    "cta_text": "Săn Mã Ngay",
    "is_active": true
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-amber-400" />
                  Mẫu 3: Kích Hoạt Giờ G (LIVE Ngay Lập Tức) hoặc Gia Hạn Sự Kiện (cURL)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Kích hoạt LIVE ngay lập tức trong 120 phút
curl -X PUT https://universal-mall-shop.pages.dev/api/event-scheduler \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY" \\
  -d '{
    "action": "TRIGGER_LIVE",
    "id": "ev_1793290359485_abc",
    "duration_minutes": 120
  }'

# 2. Gia hạn thêm 60 phút
curl -X PUT https://universal-mall-shop.pages.dev/api/event-scheduler \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_EVENT_OR_ADMIN_KEY" \\
  -d '{
    "action": "EXTEND_TIME",
    "id": "ev_1793290359485_abc",
    "extend_minutes": 60
  }'`}
                </pre>
              </div>

              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-amber-400" />
                  Mẫu 4: Xóa Sự Kiện Hoặc Bật/Tắt Trạng Thái (JavaScript / Fetch)
                </h4>
                <pre className="mt-2 p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`// Bật/tắt sự kiện
await fetch('https://universal-mall-shop.pages.dev/api/event-scheduler', {
  method: 'PUT',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'YOUR_EVENT_OR_ADMIN_KEY',
  },
  body: JSON.stringify({
    action: 'TOGGLE_ACTIVE',
    id: 'ev_1793290359485_abc',
  }),
});

// Xóa sự kiện
await fetch('https://universal-mall-shop.pages.dev/api/event-scheduler?id=ev_1793290359485_abc', {
  method: 'DELETE',
  headers: {
    'X-Api-Key': 'YOUR_EVENT_OR_ADMIN_KEY',
  },
});`}
                </pre>
              </div>
            </div>
          )}
          {docCategory === 'remote' && (
            <div className="space-y-6 bg-card border border-border p-5 rounded-2xl">
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs leading-relaxed space-y-2">
                <div className="flex items-center gap-2 font-bold text-emerald-400 text-sm">
                  <Terminal className="w-4 h-4" />
                  <span>🚀 Bộ 7 API Điều Khiển Web Từ Xa (Remote Control & Headless APIs)</span>
                </div>
                <p>
                  Toàn bộ 7 module API dưới đây được thiết kế chuẩn RESTful, hỗ trợ xác thực bằng mã API Bearer (Header <code>Authorization: Bearer &lt;KEY&gt;</code>) hoặc Header <code>X-Api-Key: &lt;KEY&gt;</code>, được bảo vệ theo cơ chế phân quyền hạt nhân độc lập và tự động ghi nhận kiểm toán an ninh.
                </p>
              </div>

              {/* Module 1: Dashboard Stats */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" />
                  1. Báo Cáo & Thống Kê Tổng Quan (Scope: DASHBOARD_STATS_FULL)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Truy xuất realtime doanh thu bán code, dòng tiền nạp SePay, số dư ví thành viên, tổng gói/mã tồn kho và bài nộp nhiệm vụ.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# Lấy toàn bộ số liệu thống kê thời gian thực
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/dashboard/stats" \
  -H "Authorization: Bearer YOUR_API_KEY"`}
                </pre>
              </div>

              {/* Module 2: Inventory Items Manage */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Boxes className="w-4 h-4 text-purple-400" />
                  2. Quản Lý Mã Kho Bán & Nạp Mã Theo Lô (Scope: INVENTORY_ITEMS_MANAGE)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Tra cứu danh sách mã, nạp mã hàng loạt chống trùng lặp, xóa mã tồn kho chưa bán (tự động cập nhật base_stock).
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Tra cứu danh sách mã code trong kho theo gói sản phẩm
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/store/products/sp_12345/codes?status=AVAILABLE&page=1&limit=50" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Nạp hàng loạt mã code bán mới vào kho (tự động lọc trùng + cập nhật tồn kho)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/store/products/sp_12345/codes" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "codes": ["CODE_A1_XYZ", "CODE_B2_ABC", "CODE_C3_123"]
  }'

# 3. Xóa danh sách mã tồn kho chưa bán
curl -X DELETE "https://universal-mall-shop.pages.dev/api/admin/store/products/sp_12345/codes" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "code_ids": ["code_id_1", "code_id_2"]
  }'`}
                </pre>
              </div>

              {/* Module 3: Marketing FOMO */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-rose-400" />
                  3. Quản Trị Tiếp Thị & Sự Kiện Ảo FOMO (Scope: MARKETING_FULL)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Đọc/ghi cấu hình thông báo đơn hàng ảo và kích hoạt sự kiện phát thông báo mua hàng tức thì tới người dùng.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Đọc cấu hình tiếp thị FOMO hiện tại
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/marketing/config" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Cập nhật cấu hình thông báo FOMO
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/marketing/config" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "fomo_enabled": true,
    "fomo_interval_min": 10,
    "fomo_interval_max": 30,
    "virtual_buyers_count": 88
  }'

# 3. Kích hoạt phát sự kiện mua hàng ảo tức thì lên toàn website
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/marketing/trigger" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "type": "PURCHASE_POPUP",
    "buyer_name": "Game Thủ VIP ***9",
    "product_name": "Gói 10.000 Kim Cương",
    "game_slug": "3q-dao-dao-dao"
  }'`}
                </pre>
              </div>

              {/* Module 4: Crawler Sources */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Globe className="w-4 h-4 text-cyan-400" />
                  4. Cấu Hình & Vận Hành Crawler Tự Động (Scope: CRAWLER_MANAGE)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Quản lý danh sách URL nguồn thu thập giftcode và kích hoạt cào mã tức thì theo yêu cầu.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Lấy danh sách các nguồn cào giftcode
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/crawler/sources" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Thêm nguồn cào mới
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/crawler/sources" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "name": "Nguồn Giftcode GameK VIP",
    "url": "https://gamek.vn/giftcode",
    "game_slug": "3q-dao-dao-dao",
    "active": true
  }'

# 3. Kích hoạt cào giftcode tức thì
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/crawler/trigger" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "game_slug": "3q-dao-dao-dao",
    "force": true
  }'`}
                </pre>
              </div>

              {/* Module 5: Notifications */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Mail className="w-4 h-4 text-indigo-400" />
                  5. Quản Trị Email & Thông Báo Broadcast (Scope: NOTIFICATIONS_FULL)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Quản lý người đăng ký nhận tin, phát email hàng loạt qua Resend/Brevo và cấu hình email.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Lấy danh sách email đăng ký nhận giftcode
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/notifications/subscribers?page=1&limit=50" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Phát email thông báo hàng loạt (Broadcast)
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/notifications/broadcast" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "subject": "🎁 Siêu Giftcode Mới Đã Cập Bến Pine Universal Mall!",
    "content_html": "<h2>Chào bạn,</h2><p>Bộ giftcode VIP đã có sẵn, vào nhận ngay nhé!</p>",
    "target_game_slug": "3q-dao-dao-dao"
  }'

# 3. Cập nhật cấu hình email provider
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/notifications/settings" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "provider": "resend",
    "sender_name": "Pine Universal Mall",
    "sender_email": "no-reply@codegame.shop"
  }'`}
                </pre>
              </div>

              {/* Module 6: Security Logs */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-500" />
                  6. Tra Cứu Nhật Ký Bảo Mật & Audit Logs (Scope: SECURITY_LOGS_FULL)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Tra cứu lịch sử an ninh, thao tác quản trị viên và ghi nhận log kiểm toán từ xa.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Tra cứu nhật ký bảo mật (kèm lọc action, actor, severity)
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/security-logs?severity=WARNING&limit=30" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Ghi nhận nhật ký kiểm toán mới từ remote agent
curl -X POST "https://universal-mall-shop.pages.dev/api/admin/security-logs" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "action": "REMOTE_MAINTENANCE_TRIGGER",
    "severity": "INFO",
    "details": { "module": "database_vacuum", "status": "COMPLETED" }
  }'`}
                </pre>
              </div>

              {/* Module 7: System Settings */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Settings className="w-4 h-4 text-blue-500" />
                  7. Cấu Hình Hệ Thống & Bảo Trì Toàn Sàn (Scope: SYSTEM_SETTINGS_FULL)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Bật/tắt chế độ bảo trì, khuyến mãi nạp tiền %, thông báo thanh banner và kênh hỗ trợ.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Đọc cấu hình hệ thống hiện tại
curl -X GET "https://universal-mall-shop.pages.dev/api/admin/settings" \
  -H "X-Api-Key: YOUR_API_KEY"

# 2. Bật khuyến mãi nạp tiền hoặc bật chế độ bảo trì
curl -X PUT "https://universal-mall-shop.pages.dev/api/admin/settings" \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: YOUR_API_KEY" \
  -d '{
    "deposit_bonus_percent": 10,
    "site_announcement": "🔥 Khuyến mãi nạp ví tặng 10% giá trị nạp trong tuần này!",
    "site_announcement_enabled": true
  }'`}
                </pre>
              </div>

              {/* Module 8: Seller 10-Image CDN & Shop Vouchers */}
              <div className="space-y-2">
                <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-orange-500" />
                  8. Ảnh Sản Phẩm Đa Ngành (Tối Đa 10 Ảnh) & Mã Giảm Giá Gian Hàng (Scopes: SELLER_MEDIA_MANAGE, SELLER_VOUCHERS_MANAGE)
                </h4>
                <div className="text-xs text-muted-foreground">
                  Tải ảnh WebP khử trùng SHA-256 lên CDN Edge và quản lý mã giảm giá riêng của từng gian hàng đối tác.
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Tải ảnh sản phẩm WebP (<= 350 KB) lên Edge CDN
curl -X POST "https://universal-mall-shop.pages.dev/api/seller/media/upload" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_SELLER_OR_API_TOKEN" \\
  -d '{ "image_url": "https://example.com/product-photo-1.webp" }'

# 2. Tạo mã giảm giá riêng cho Gian hàng
curl -X POST "https://universal-mall-shop.pages.dev/api/seller/vouchers" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_SELLER_OR_API_TOKEN" \\
  -d '{
    "code": "SHOP30K",
    "title": "Ưu đãi khách mới giảm 30K",
    "discount_type": "FIXED",
    "discount_value": 30,
    "min_order_core": 100,
    "usage_limit": 200
  }'`}
                </pre>
              </div>

              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-orange-500" />
                    {isEn
                      ? 'Shopee & TikTok Deal Hunter Governance & Tier-0 Core Settlement (DEAL_HUNTER_MANAGE / DEAL_HUNTER_SETTLE)'
                      : 'Quản Trị Săn Giá Shopee/TikTok & Duyệt Giải Ngân Hoàn Ví Core (DEAL_HUNTER_MANAGE / DEAL_HUNTER_SETTLE)'}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {renderTierChip('TIER_1')}
                    {renderTierChip('TIER_0')}
                  </div>
                </div>
                <pre className="p-4 rounded-xl bg-slate-950 text-slate-100 font-mono text-xs overflow-x-auto">
{`# 1. Cập nhật 5 công tắc cách thức & tỷ lệ chia hoa hồng (Scope: DEAL_HUNTER_MANAGE)
curl -X PUT "https://admin-universal-mall.pages.dev/api/admin/deal-hunter/settings" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_ADMIN_OR_SCOPED_API_KEY" \\
  -d '{
    "master_enabled": true,
    "mech_cross_platform_compare": true,
    "mech_core_cashback": true,
    "split_pct": { "platform": 30, "seller": 20, "buyer_cashback": 50 }
  }'

# 2. Duyệt đối soát 2 bước cộng Hoàn Ví Core nguyên tử (Scope Tier-0: DEAL_HUNTER_SETTLE)
curl -X POST "https://admin-universal-mall.pages.dev/api/admin/deal-hunter/conversions" \\
  -H "Content-Type: application/json" \\
  -H "X-Api-Key: YOUR_TIER0_SETTLE_API_KEY" \\
  -d '{ "action": "approve_settle", "conversion_id": "dhc_sample_001" }'`}
                </pre>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Set Permissions for API Key (Cài Đặt Phân Quyền Đa Năng) */}
      {permissionModalKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-2xl bg-card rounded-2xl border border-border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
                  <SlidersHorizontal className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                    Cài Đặt Phân Quyền Cho Khóa API
                    <span className="text-xs px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-400 border border-purple-500/20 font-mono">
                      {permissionModalKey.id}
                    </span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Chọn các quyền bạn muốn cấp cho khóa "{permissionModalKey.key_name}"
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPermissionModalKey(null)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Key Info Banner */}
              <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Key className="w-4 h-4 text-purple-400 shrink-0" />
                  <span className="text-muted-foreground shrink-0 font-medium">Mã Khóa:</span>
                  <span className="font-mono font-semibold text-foreground truncate">
                    {permissionModalKey.key_prefix}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      permissionModalKey.key_prefix,
                      'modal_perm_copy'
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-xs shrink-0 flex items-center gap-1"
                >
                  {copiedKeyId === 'modal_perm_copy' ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-500" />
                      <span className="text-emerald-500">Đã Copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Fast Role Bundle Presets Toolbar (3-Tier Multi-Purpose Bundles) */}
              <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-500" />
                    {t('apiKeys.roleBundlesTitle')}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedScopes(selectableApiScopes.map((s) => s.id))}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-purple-600/10 text-purple-600 dark:text-purple-300 hover:bg-purple-600/20 border border-purple-500/30 transition-all"
                    >
                      {t('apiKeys.selectAllBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedScopes([])}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-all"
                    >
                      {t('apiKeys.clearAllBtn')}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{t('apiKeys.roleBundlesHint')}</p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {ADMIN_ROLE_BUNDLES_UI.filter((b) => !b.isTier0 || capabilities.canCreateAdminFull).map((bundle) => (
                    <button
                      key={bundle.id}
                      type="button"
                      onClick={() =>
                        setSelectedScopes((prev) =>
                          Array.from(new Set([...prev, ...bundle.scopes.filter((s) => selectableApiScopes.some((opt) => opt.id === s))]))
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                        bundle.isTier0
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-purple-500/50 hover:text-purple-600 dark:hover:text-purple-300'
                      }`}
                    >
                      {t(bundle.labelKey)}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={modalScopeSearch}
                  onChange={(e) => setModalScopeSearch(e.target.value)}
                  placeholder={t('apiKeys.modalScopeSearchPlaceholder')}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-purple-500/40"
                />
              </div>

              {/* Permissions Checkbox Grid */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-foreground">
                  {t('apiKeys.multiScopeLabel', { selected: selectedScopes.length, total: selectableApiScopes.length })}
                </div>
                {renderTierLegend()}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {selectableApiScopes
                    .filter((s) => {
                      const q = modalScopeSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        s.id.toLowerCase().includes(q) ||
                        s.name.toLowerCase().includes(q) ||
                        s.category.toLowerCase().includes(q) ||
                        s.description.toLowerCase().includes(q)
                      );
                    })
                    .map((scopeItem) => {
                    const Icon = scopeItem.icon;
                    const isChecked = selectedScopes.includes(scopeItem.id);

                    const toggleScope = () => {
                      if (isChecked) {
                        setSelectedScopes((prev) => prev.filter((id) => id !== scopeItem.id));
                      } else {
                        setSelectedScopes((prev) => [...prev, scopeItem.id]);
                      }
                    };

                    return (
                      <div
                        key={scopeItem.id}
                        onClick={toggleScope}
                        className={`p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 select-none ${
                          isChecked
                            ? 'bg-purple-500/10 border-purple-500/40 shadow-sm'
                            : 'bg-background/60 border-border hover:bg-muted/30'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-md border mt-0.5 flex items-center justify-center shrink-0 transition-colors ${
                            isChecked
                              ? 'bg-purple-600 border-purple-600 text-white'
                              : 'border-muted-foreground/40 bg-card'
                          }`}
                        >
                          {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-foreground truncate flex items-center gap-1.5">
                              <Icon className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                              {scopeItem.name}
                            </span>
                            {renderTierChip(getScopeSecurityTier(scopeItem.id))}
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed line-clamp-2">
                            {scopeItem.description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-border bg-muted/20 shrink-0 flex items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground">
                Đã chọn <strong className="text-foreground">{selectedScopes.length}</strong> quyền.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPermissionModalKey(null)}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-xs font-medium"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="button"
                  onClick={handleSavePermissions}
                  disabled={isSavingPermissions}
                  className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-xs shadow-md transition-all flex items-center gap-2"
                >
                  {isSavingPermissions ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Đang Lưu...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      Lưu Cấu Hình Phân Quyền
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create API Key (Supports Single and Multi-Scope) */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-card rounded-2xl border border-border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20 shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-purple-500/10 text-purple-400">
                  <KeyRound className="w-5 h-5 text-purple-500" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground">Tạo Khóa API & Phân Quyền</h3>
                  <p className="text-xs text-muted-foreground">Tạo khóa đơn quyền hoặc khóa đa năng tự chọn quyền</p>
                </div>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateKey} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Tên Định Danh Khóa <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ví dụ: Khóa Đa Năng Auto Bot, Pine AI Agent..."
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-xs sm:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  required
                />
              </div>

              {/* Mode Selection */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Loại Khóa API <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateMode('MULTI')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      createMode === 'MULTI'
                        ? 'bg-purple-500/10 border-purple-500/50 shadow-sm'
                        : 'bg-background border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                        Khóa API Đa Năng
                      </span>
                      {createMode === 'MULTI' && <Check className="w-3.5 h-3.5 text-purple-400" />}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Tự chọn tổ hợp nhiều quyền cùng lúc
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCreateMode('SINGLE')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      createMode === 'SINGLE'
                        ? 'bg-primary/10 border-primary shadow-sm'
                        : 'bg-background border-border hover:bg-muted/40'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Key className="w-3.5 h-3.5 text-indigo-400" />
                        Khóa Đơn Quyền
                      </span>
                      {createMode === 'SINGLE' && <Check className="w-3.5 h-3.5 text-primary" />}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Gán 1 quyền cố định duy nhất
                    </div>
                  </button>
                </div>
              </div>

              {/* Multi-Scope Checkboxes */}
              {createMode === 'MULTI' ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      {t('apiKeys.multiScopeLabel', { selected: newKeyScopes.length, total: selectableApiScopes.length })}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setNewKeyScopes(
                          newKeyScopes.length === selectableApiScopes.length
                            ? []
                            : selectableApiScopes.map((s) => s.id)
                        )
                      }
                      className="text-[11px] text-purple-400 hover:underline font-semibold"
                    >
                      {newKeyScopes.length === selectableApiScopes.length
                        ? t('apiKeys.clearAllBtn')
                        : t('apiKeys.selectAllBtn')}
                    </button>
                  </div>

                  {/* 1-Click Role Bundles inside Create Modal */}
                  <div className="flex items-center gap-1.5 flex-wrap p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                    {ADMIN_ROLE_BUNDLES_UI.filter((b) => !b.isTier0 || capabilities.canCreateAdminFull).map((bundle) => (
                      <button
                        key={bundle.id}
                        type="button"
                        onClick={() =>
                          setNewKeyScopes((prev) =>
                            Array.from(new Set([...prev, ...bundle.scopes.filter((s) => selectableApiScopes.some((opt) => opt.id === s))]))
                          )
                        }
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-all ${
                          bundle.isTier0
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-purple-500/50'
                        }`}
                      >
                        {t(bundle.labelKey)}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1 border border-border/60 rounded-xl bg-background/50">
                    {selectableApiScopes.map((s) => {
                      const isChecked = newKeyScopes.includes(s.id);
                      return (
                        <div
                          key={s.id}
                          onClick={() => {
                            if (isChecked) {
                              setNewKeyScopes((prev) => prev.filter((id) => id !== s.id));
                            } else {
                              setNewKeyScopes((prev) => [...prev, s.id]);
                            }
                          }}
                          className={`p-2 rounded-lg border cursor-pointer text-xs flex items-center gap-2 select-none ${
                            isChecked
                              ? 'bg-purple-500/10 border-purple-500/40 text-foreground font-semibold'
                              : 'bg-background border-border/80 text-muted-foreground'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              isChecked
                                ? 'bg-purple-600 border-purple-600 text-white'
                                : 'border-muted-foreground/40'
                            }`}
                          >
                            {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                          </div>
                          <span className="truncate flex-1 min-w-0">{s.name.split(' (')[0]}</span>
                          {renderTierChip(getScopeSecurityTier(s.id))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1.5">
                    Chọn Mục Quyền Áp Dụng <span className="text-rose-500">*</span>
                  </label>
                  <div className="grid grid-cols-1 gap-2 max-h-48 overflow-y-auto">
                    {selectableApiScopes.map((s) => {
                      const Icon = s.icon;
                      const isSelected = newKeyScope === s.id;
                      return (
                        <div
                          key={s.id}
                          onClick={() => setNewKeyScope(s.id as ApiKeyScope)}
                          className={`p-2.5 rounded-xl border cursor-pointer transition-all ${
                            isSelected
                              ? 'bg-primary/5 border-primary shadow-sm text-foreground'
                              : 'bg-background/60 border-border hover:bg-muted/40'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Icon className={`w-4 h-4 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                            <div className="flex-1">
                              <div className="text-xs font-bold flex items-center justify-between gap-1.5">
                                <span className="min-w-0 truncate">{s.name}</span>
                                <span className="inline-flex items-center gap-1 shrink-0">
                                  {renderTierChip(getScopeSecurityTier(s.id))}
                                  {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                                </span>
                              </div>
                              <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">
                                {s.description}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Time-based Permission (Thời Hạn Hiệu Lực) */}
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5 flex items-center gap-1.5">
                  <Hourglass className="w-3.5 h-3.5 text-purple-400" />
                  Thời Hạn Hiệu Lực Của Khóa
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 mb-2">
                  {[
                    { id: '30', label: '30 Ngày' },
                    { id: '90', label: '90 Ngày' },
                    { id: '365', label: '1 Năm' },
                    { id: 'permanent', label: 'Vĩnh Viễn' },
                    { id: 'custom', label: 'Tự Chọn' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setValidityType(opt.id as any)}
                      className={`py-2 px-2 rounded-xl text-xs font-medium border text-center transition-all ${
                        validityType === opt.id
                          ? 'bg-foreground text-background font-bold border-foreground shadow-sm'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {validityType === 'custom' && (
                  <div className="mt-2">
                    <input
                      type="datetime-local"
                      value={customExpiresAt}
                      onChange={(e) => setCustomExpiresAt(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                      required
                    />
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Khóa sẽ tự động ngắt quyền truy cập đúng vào thời điểm trên.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Mô Tả / Ghi Chú Sử Dụng (Không bắt buộc)
                </label>
                <textarea
                  placeholder="Ghi rõ ai đang sử dụng hoặc mục đích tích hợp của khóa này..."
                  value={newKeyDescription}
                  onChange={(e) => setNewKeyDescription(e.target.value)}
                  rows={2}
                  className="w-full px-3.5 py-2 rounded-xl bg-background border border-border text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-border hover:bg-muted text-xs sm:text-sm font-medium transition-colors"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-medium text-xs sm:text-sm shadow-md transition-all flex items-center gap-2"
                >
                  {isCreating ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Đang Khởi Tạo...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Xác Nhận Tạo Khóa
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Extend / Modify Expiration (Gia Hạn Khóa) */}
      {extendingKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-card rounded-2xl border border-border shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
                  <Hourglass className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-foreground">Gia Hạn Hiệu Lực Khóa API</h3>
                  <p className="text-xs text-muted-foreground">Phân quyền theo thời gian cho "{extendingKey.key_name}"</p>
                </div>
              </div>
              <button
                onClick={() => setExtendingKey(null)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3 rounded-xl bg-muted/30 border border-border text-xs space-y-1">
                <div className="text-muted-foreground">Thời hạn hiện tại:</div>
                <div className="font-semibold text-foreground">
                  {extendingKey.expires_at
                    ? new Date(extendingKey.expires_at).toLocaleString('vi-VN')
                    : 'Vĩnh viễn (Không thời hạn)'}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-2">
                  Chọn thời gian gia hạn thêm:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { days: 7, label: '+7 Ngày' },
                    { days: 30, label: '+30 Ngày (Khuyên dùng)' },
                    { days: 90, label: '+90 Ngày' },
                    { days: 0, label: 'Đặt Vĩnh Viễn' },
                  ].map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setExtendDaysOption(opt.days)}
                      className={`p-3 rounded-xl text-xs font-medium border text-center transition-all ${
                        extendDaysOption === opt.days
                          ? 'bg-primary text-primary-foreground font-bold border-primary shadow-sm'
                          : 'bg-background border-border text-foreground hover:bg-muted'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setExtendingKey(null)}
                  className="px-4 py-2.5 rounded-xl border border-border hover:bg-muted text-xs font-medium"
                >
                  Hủy Bỏ
                </button>
                <button
                  type="button"
                  onClick={handleExtendKey}
                  disabled={isExtending}
                  className="px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-medium text-xs shadow-md transition-all flex items-center gap-2"
                >
                  {isExtending ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Đang Xử Lý...
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      Lưu & Gia Hạn Ngay
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Reveal Newly Generated Raw Key */}
      {generatedKeyResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200">
          <div className="w-full max-w-lg bg-card rounded-2xl border-2 border-emerald-500/50 shadow-2xl overflow-hidden">
            <div className="p-6 bg-gradient-to-br from-emerald-500/10 via-card to-card space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-500">
                  <Sparkles className="w-6 h-6 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-foreground">
                    {isEn ? 'API Key Generated Successfully!' : 'Khởi Tạo Khóa API Thành Công!'}
                  </h3>
                  <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                    <span>
                      {isEn ? 'Key:' : 'Khóa:'} <strong>{generatedKeyResult.key_name}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs flex items-start gap-2.5 leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span>{t('apiKeys.revealOneTimeNotice')}</span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  {isEn ? 'Full Raw API Key:' : 'Khóa API Hoàn Chỉnh:'}
                </label>
                <div className="flex items-center gap-2 bg-slate-950 p-3 rounded-xl border border-border">
                  <code className="text-emerald-400 font-mono text-xs sm:text-sm select-all break-all flex-1">
                    {generatedKeyResult.raw_key}
                  </code>
                  <button
                    onClick={() => handleCopy(generatedKeyResult.raw_key, 'newly_generated')}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 transition-all shrink-0 shadow-sm cursor-pointer"
                  >
                    {copiedKeyId === 'newly_generated' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {t('apiKeys.copiedBtn')}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        {t('apiKeys.copyBtn')}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  onClick={() => setGeneratedKeyResult(null)}
                  className="px-5 py-2.5 rounded-xl bg-foreground text-background font-semibold text-xs sm:text-sm hover:opacity-90 transition-opacity cursor-pointer"
                >
                  {isEn ? 'Done & View List' : 'Hoàn Tất & Xem Danh Sách'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal for Key Rotate / Revoke */}
      {confirmActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-card rounded-2xl border border-border shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-border bg-muted/20">
              <div className="flex items-center gap-2.5">
                <div
                  className={`p-2 rounded-xl ${
                    confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                      ? 'bg-rose-500/15 text-rose-400'
                      : 'bg-amber-500/15 text-amber-400'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-foreground text-sm sm:text-base">
                  {confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                    ? t('apiKeys.confirmDeleteTitle')
                    : t('apiKeys.confirmRotateTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmActionModal(null)}
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {confirmActionModal.type === 'ROTATE_MASTER'
                  ? t('apiKeys.confirmRotateMasterDesc')
                  : confirmActionModal.type === 'REVOKE_MASTER'
                  ? t('apiKeys.confirmRevokeMasterDesc')
                  : confirmActionModal.type === 'ROTATE_KEY'
                  ? t('apiKeys.confirmRotateRegularDesc', { name: confirmActionModal.keyItem.key_name })
                  : t('apiKeys.confirmDeleteRegularDesc', { name: confirmActionModal.keyItem.key_name })}
              </p>

              {(confirmActionModal.type === 'ROTATE_MASTER' || confirmActionModal.type === 'REVOKE_MASTER') &&
                masterKey?.has_cloudflare_env_key && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs leading-relaxed flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>{t('apiKeys.confirmMasterEnvStillActiveNotice')}</span>
                  </div>
                )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmActionModal(null)}
                  disabled={isProcessingConfirm}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-xs font-medium cursor-pointer"
                >
                  {t('apiKeys.confirmModalCancel')}
                </button>
                <button
                  type="button"
                  onClick={executeConfirmedAction}
                  disabled={isProcessingConfirm}
                  className={`px-4 py-2 rounded-xl font-semibold text-xs shadow-sm transition-all flex items-center gap-1.5 cursor-pointer ${
                    confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold'
                  }`}
                >
                  {isProcessingConfirm ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY' ? (
                    <Trash2 className="w-3.5 h-3.5" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {confirmActionModal.type === 'REVOKE_MASTER' || confirmActionModal.type === 'DELETE_KEY'
                      ? t('apiKeys.confirmDeleteAction')
                      : t('apiKeys.confirmRotateAction')}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
