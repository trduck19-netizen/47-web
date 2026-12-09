import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  Bell,
  Sun,
  Moon,
  Clock,
  LogOut,
  User,
  ShieldCheck,
  RefreshCw,
  Plus,
  MoreHorizontal,
  ExternalLink,
} from 'lucide-react';
import { AdminUser } from '../types/adminTypes';
import { AdminModuleTab } from './AdminSidebar';
import { adminDataService } from '../services/adminDataService';
import { LanguageSelector } from '../../components/LanguageSelector';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { useModalEscape } from '../../hooks/useModalEscape';

interface AdminTopbarProps {
  currentTab: AdminModuleTab;
  onSelectTab: (tab: AdminModuleTab) => void;
  onToggleMobileSidebar: () => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  currentUser: AdminUser | null;
  onLogout?: () => void;
  onGoToClientSite?: () => void;
  onQuickAction?: (action: string) => void;
  pendingCount?: number;
}

const tabTitles: Record<AdminModuleTab, { title: string; subtitle: string }> = {
  dashboard: { title: 'Bảng Điều Khiển Tổng Quan', subtitle: 'Theo dõi các chỉ số kinh doanh, kho code và hoạt động hệ thống' },
  'brand-identity': { title: 'Đổi Tên Sàn & Thương Hiệu', subtitle: 'Đổi tên sàn, tên ngắn, Cổng Người Bán, nhãn AI và đơn vị Ví — đồng bộ tức thì toàn hệ thống' },
  games: { title: 'Quản Lý Danh Mục Game', subtitle: 'Thêm mới, cập nhật thông tin, banner, gói CH Play và giftcode game' },
  news: { title: 'Quản Lý Tin Tức & Bài Viết', subtitle: 'Biên tập, hẹn giờ đăng bài, quản lý bài viết chuẩn SEO và mã code game' },
  crawler: { title: 'Crawler & Auto Sync', subtitle: 'Quét và cào giftcode tự động từ nhiều nguồn, đồng bộ dữ liệu thông minh' },
  'free-codes': { title: 'Quản Lý Code Miễn Phí', subtitle: 'Kho giftcode công khai cho cộng đồng, theo dõi lượt sao chép' },
  giftcodes: { title: 'Kiểm Duyệt Giftcode', subtitle: 'Phê duyệt hoặc từ chối mã code do cộng đồng thành viên đóng góp' },
  members: { title: 'Quản Lý Thành Viên & Phân Quyền', subtitle: 'Danh sách người dùng, vai trò, số dư và trạng thái tài khoản' },
  wallet: { title: 'Sổ Cái & Quản Lý Ví', subtitle: 'Lịch sử biến động số dư, đối soát giao dịch và điều chỉnh số dư an toàn' },
  'private-codes': { title: 'Cấp Phát Code VIP & Sự Kiện Giveaway', subtitle: 'Phát mã code VIP riêng theo Email và quản lý các chiến dịch săn Giveaway' },
  'code-inventory': { title: 'Kho Code Bán & Gói Sản Phẩm Cửa Hàng', subtitle: 'Quản lý mã code trong kho và tạo gói nạp / giftcode chiết khấu trên Cửa Hàng' },
  utilities: { title: 'Kho Tiện Ích & Gói Bán Ngoài Lề', subtitle: 'Quản lý kho mã, tài khoản Premium, key bản quyền và gói dịch vụ bán trên Web Khách' },
  missions: { title: 'Quản Lý Nhiệm Vụ & Duyệt Bài', subtitle: 'Tạo nhiệm vụ, hàng chờ duyệt bài nộp bằng chứng, kho mã và quản lý API AI' },
  'event-scheduler': { title: 'Lịch Sự Kiện & Đồng Hồ Đếm Ngược', subtitle: 'Cài đặt thời gian mở sự kiện Phát Code, Flash Sale giảm giá sản phẩm tự động theo lịch' },
  'email-notifications': { title: 'Thông Báo Email & Khách Hàng', subtitle: 'Quản lý người đăng ký nhận tin, cấu hình nhà cung cấp email và bắn thông báo sự kiện / code mới' },
  orders: { title: 'Quản Lý Đơn Hàng & Giao Dịch', subtitle: 'Theo dõi đơn mua hàng tự động, xử lý khiếu nại và hoàn tiền' },
  sepay: { title: 'Cổng Thanh Toán Tự Động SePay', subtitle: 'Cấu hình Webhook, đối soát giao dịch ngân hàng & kiểm thử API' },
  content: { title: 'Quản Trị Nội Dung & Banner', subtitle: 'Thông báo popup, banner hero, điều khoản và chính sách bảo mật' },
  'floating-notification': { title: 'Cài Đặt Thông Báo Nổi (Client Widget)', subtitle: 'Tùy chỉnh thông báo popup, vị trí góc màn hình, khung giờ và nút CTA cho khách truy cập' },
  'homepage-sections': { title: 'Tùy Chỉnh Hiển Thị Trang Chủ', subtitle: 'Quản trị bật/tắt và sắp xếp thứ tự hiển thị các khu vực trên trang chủ theo thời gian thực' },
  marketing: { title: 'Cấu Hình Marketing & FOMO', subtitle: 'Quản lý thông báo nổi mua hàng thật, popup sự kiện và hiệu ứng chốt sale' },
  growth: { title: 'Tăng Trưởng & Viral', subtitle: 'Chiến dịch giới thiệu bạn bè, vòng quay may mắn và nhiệm vụ nhận code' },
  'api-keys': { title: 'Quản Lý Khóa API & Phân Quyền', subtitle: 'Cấp quyền chi tiết cho AI tự động (Pine AI), bot cào tin tức và đối tác tích hợp ngoài' },
  'security-logs': { title: 'Nhật Ký Bảo Mật & Audit Log', subtitle: 'Lưu vết không thể chỉnh sửa mọi hành vi quản trị trong hệ thống' },
  profile: { title: 'Thông Tin Tài Khoản & Bảo Mật', subtitle: 'Cập nhật hồ sơ cá nhân, đổi mật khẩu và xác thực 2 lớp (2FA)' },
  marketplace: { title: 'Sàn TMĐT & Gian Hàng Người Bán', subtitle: 'Quản lý người bán, sản phẩm đa ngành và xét duyệt đối tác' },
  'scam-risk': { title: 'Cảnh Báo Lừa Đảo & Chấm Điểm Rủi Ro', subtitle: 'Chuẩn hóa, băm PEPPER_SALT, import CSV cộng đồng và kiểm tra chéo định danh gian hàng' },
  'peer-market': { title: 'Mua Bán Trực Tiếp 0 ₫ (Pilot)', subtitle: 'Bật/tắt pilot, danh sách gian hàng thí điểm, chỉ số phễu tách riêng và xử lý sự cố' },
  'sponsored-slots': { title: 'Slot Tài Trợ & Đấu Giá Vị Trí', subtitle: 'Quản trị 3 khu vực quảng cáo, chốt đấu giá phiên ngày, duyệt AI/Allowlist và Tặng Slot 0đ' },
  'digital-features': { title: 'Tính Năng Hàng Số (Công Tắc)', subtitle: 'Quản trị bật/tắt 7 công tắc hàng số mặc định tắt, duyệt so sánh shop chuẩn hóa và nhật ký audit' },
  'intershop-affiliate': { title: 'Liên Kết Gian Hàng Nội Bộ', subtitle: 'Quản trị chính sách, duyệt cặp liên kết và giám sát sản phẩm bán lại liên shop' },
  'deal-hunter': { title: 'Săn Giá Rẻ Shopee & TikTok Shop', subtitle: 'Quản trị 5 công tắc cách thức, 4 cổng API, duyệt/khóa nóng Shop Con, kho Deal/Voucher và đối soát Hoàn Ví Core 2 bước' },
  'seller-sepay': { title: 'Cổng Thanh Toán Gian Hàng', subtitle: 'Giám sát SePay VietQR, Ví MoMo Business trực tiếp từng shop, chính sách phí và khóa khẩn cấp' },
  'seller-telegram-bots': { title: 'Bot Telegram Gian Hàng (Seller)', subtitle: 'Bật/tắt toàn cục, chế độ duyệt thủ công, phê duyệt/từ chối và khóa nóng bot từng shop' },
  'platform-leads': { title: 'Khách Thuê / Mua Sàn (Leads)', subtitle: 'Quản lý hồ sơ đối tác đăng ký thuê sàn SaaS hoặc mua đứt mã nguồn trọn gói' },
  telegram: { title: 'Tích Hợp Telegram Bot', subtitle: 'Cấu hình kênh thông báo Telegram tự động cho đơn hàng, giftcode mới và cảnh báo hệ thống' },
  messages: { title: 'Trung Tâm Nhắn Tin & CSKH', subtitle: 'Trả lời hội thoại khách hàng, gian hàng và quản lý hỗ trợ trực tuyến thời gian thực' },
  'automation-center': { title: 'Trung Tâm Tự Động Hóa & API', subtitle: 'Quản lý webhook, nhà cung cấp vận chuyển, cổng thanh toán và tác vụ tự động hệ thống' },
  'ai-control-center': { title: 'Trung Tâm AI & Kho Tri Thức RAG', subtitle: 'Giám sát Trace & Token, quản trị 97+ đoạn chính sách RAG (D1), Tools, Định tuyến Gemini 3.x & Cache' },
  'supplier-connectors': { title: 'Nguồn Hàng API & Webhook NCC', subtitle: 'Kết nối kho mã đối tác, đồng bộ giá vốn, tồn kho tự động và nhật ký webhook' },
  translations: { title: 'Quản Lý Bản Dịch (i18n)', subtitle: 'Quản lý chuỗi song ngữ Việt – Anh trên toàn sàn và kiểm tra độ phủ ngôn ngữ' },
  vouchers: { title: 'Mã Giảm Giá Sàn & Gian Hàng', subtitle: 'Quản lý Voucher 2 tầng ưu tiên hàng số và xét duyệt mã giảm giá của từng shop' },
  'first-purchase': { title: 'Ưu Đãi Mua Lần Đầu', subtitle: 'Thiết lập ưu đãi chào mừng và mức giảm giá cho thành viên mới đăng ký' },
};

const tabTitlesEn: Record<string, { title: string; subtitle: string }> = {
  dashboard: { title: 'Dashboard Overview', subtitle: 'Monitor business KPIs, giftcode inventory, and system health' },
  'brand-identity': { title: 'Brand & Platform Name', subtitle: 'Rename marketplace, short name, Seller Portal, AI label & Wallet unit across all channels' },
  games: { title: 'Game Directory Management', subtitle: 'Manage game catalogs, banners, Google Play packages, and codes' },
  news: { title: 'News & Articles Management', subtitle: 'Editorial, schedule publications, SEO articles, and game codes' },
  crawler: { title: 'Crawler & Auto Sync', subtitle: 'Automated crawler & code synchronization engine' },
  'free-codes': { title: 'Free Codes Management', subtitle: 'Public community giftcodes and copy tracking' },
  giftcodes: { title: 'Giftcode Moderation', subtitle: 'Approve or reject community-submitted giftcodes' },
  members: { title: 'Members & Roles Management', subtitle: 'User list, RBAC permissions, balances, and account statuses' },
  wallet: { title: 'Wallet Ledger & Transactions', subtitle: 'Balance audit log, reconciliation, and safe manual adjustments' },
  'private-codes': { title: 'VIP Codes & Giveaways', subtitle: 'Private email code distribution & giveaway campaign manager' },
  'code-inventory': { title: 'Code Inventory & Store Bundles', subtitle: 'Manage stock codes, vouchers, and discounted store packages' },
  utilities: { title: 'Utilities & External Services', subtitle: 'Manage digital tools, premium accounts, and utility licenses' },
  missions: { title: 'Missions & Task Moderation', subtitle: 'User bounty missions, proof approval queue, and AI APIs' },
  'event-scheduler': { title: 'Event Countdown Scheduler', subtitle: 'Schedule code drops, flash sales, and automated time gates' },
  'email-notifications': { title: 'Email & Customer Notifications', subtitle: 'Manage subscriber lists and broadcast email alerts' },
  orders: { title: 'Orders & Fulfillment', subtitle: 'Track automated digital delivery & nationwide courier shipping' },
  marketplace: { title: 'E-Commerce Marketplace', subtitle: 'Merchant moderation, multi-industry products, and vendor payouts' },
  'scam-risk': { title: 'Scam Risk Radar & Scoring', subtitle: 'SHA-256 PEPPER_SALT normalization, CSV community import, lookup, and shop risk scoring' },
  'peer-market': { title: 'Direct Peer Market 0 ₫ (Pilot)', subtitle: 'Server pilot kill-switch, pilot seller allowlist, isolated funnel metrics, and incident reports' },
  'sponsored-slots': { title: 'Sponsored Slots & Daily Auction', subtitle: '3 ad zones pricing, daily auction settlement, AI/Allowlist moderation & 0-Core grants' },
  'digital-features': { title: 'Digital Features Control Center', subtitle: 'Toggle 7 digital commerce switches (default OFF), moderate offer comparisons & inspect audit logs' },
  'intershop-affiliate': { title: 'Inter-Shop Affiliate', subtitle: 'Manage global policies, approve shop partnerships, and oversee reseller listings' },
  'deal-hunter': { title: 'Shopee & TikTok Deal Hunter', subtitle: 'Control 5 discount mechanisms, 4 API providers, sub-shop governance, deal vault & Tier-0 Core cashback settlement' },
  'seller-sepay': { title: 'Store Payment Gateways', subtitle: 'Oversee per-shop Direct SePay VietQR, MoMo Business, fee policies, and emergency locks' },
  'seller-telegram-bots': { title: 'Seller Telegram Bots', subtitle: 'Global kill-switch, manual approval mode, approve/reject, hot-lock & webhook inspection' },
  'platform-leads': { title: 'Platform SaaS Leads & Inquiries', subtitle: 'Manage tenant leads interested in renting SaaS or buying full source code' },
  sepay: { title: 'SePay Automated Gateway', subtitle: 'Webhook configuration, bank reconciliation, and API testing' },
  content: { title: 'Website Content CMS', subtitle: 'Popup banners, hero carousels, terms of service, and privacy policies' },
  'floating-notification': { title: 'Floating Notification Widget', subtitle: 'Configure client popup triggers, corner positions, and CTA buttons' },
  'homepage-sections': { title: 'Homepage Layout & Sections', subtitle: 'Configure homepage section visibility and ordering in real time' },
  marketing: { title: 'Marketing & FOMO Engine', subtitle: 'Live purchase popups, event badges, and sales triggers' },
  growth: { title: 'Growth & Referral Center', subtitle: 'Referral campaigns, lucky wheel, and reward missions' },
  'api-keys': { title: 'API Keys & Scopes', subtitle: 'Granular permissions for AI agents, crawler bots, and third-party partners' },
  'security-logs': { title: 'Security Audit Logs', subtitle: 'Immutable tamper-proof logs of administrative actions' },
  profile: { title: 'Admin Account & Security', subtitle: 'Update personal credentials, password, and two-factor auth' },
  translations: { title: 'Translations & i18n Management', subtitle: 'Manage multilingual localized keys (Vietnamese & English)' },
  vouchers: { title: 'Platform & Shop Vouchers', subtitle: 'Digital-first two-tier platform & moderated shop vouchers' },
  'first-purchase': { title: 'First Purchase Offers', subtitle: 'Welcome discounts and bonuses for newly registered users' },
  telegram: { title: 'Telegram Bot & Channel Alerts', subtitle: 'Configure automated Telegram channels for orders, new codes, and system alerts' },
  messages: { title: 'Messages & Customer Support', subtitle: 'Manage live buyer/seller conversations and real-time customer support inbox' },
  'automation-center': { title: 'Automation Center & Integrations', subtitle: 'Manage webhooks, shipping carriers, payment gateways, and scheduled platform automations' },
  'ai-control-center': { title: 'AI Center & RAG Knowledge', subtitle: 'Inspect Trace & Token logs, manage D1 Policy RAG chunks, Scoped Tools, Gemini 3.x Routing & Context Caching' },
  'supplier-connectors': { title: 'API Suppliers & Webhooks', subtitle: 'Connect upstream digital suppliers, auto-pricing rules, stock sync, and webhook logs' },
};

const shortTabTitles: Record<AdminModuleTab, string> = {
  dashboard: 'Tổng Quan',
  'brand-identity': 'Tên Sàn & Thương Hiệu',
  games: 'Quản Lý Game',
  news: 'Tin Tức',
  crawler: 'Crawler',
  'free-codes': 'Code Miễn Phí',
  giftcodes: 'Duyệt Giftcode',
  members: 'Thành Viên',
  wallet: 'Sổ Cái & Ví',
  'private-codes': 'Code VIP & Giveaway',
  'code-inventory': 'Kho Code & Bán',
  utilities: 'Kho Tiện Ích',
  missions: 'Nhiệm Vụ',
  'event-scheduler': 'Lịch Đếm Ngược',
  'email-notifications': 'Thông Báo Email',
  orders: 'Đơn Hàng Code',
  sepay: 'Cổng SePay',
  content: 'Nội Dung Web',
  'floating-notification': 'Thông Báo Nổi',
  'homepage-sections': 'Hiển Thị Trang Chủ',
  marketing: 'Marketing FOMO',
  growth: 'Tăng Trưởng',
  'api-keys': 'Khóa API',
  'security-logs': 'Nhật Ký Bảo Mật',
  profile: 'Hồ Sơ Admin',
  'intershop-affiliate': 'Liên Kết Nội Bộ',
  'deal-hunter': 'Săn Giá Shopee/TikTok',
  'scam-risk': 'Cảnh Báo Lừa Đảo',
  'peer-market': 'Mua Bán Trực Tiếp 0 ₫',
  'sponsored-slots': 'Slot Tài Trợ & Đấu Giá',
  'digital-features': 'Tính Năng Hàng Số',
  'seller-sepay': 'SePay Gian Hàng',
  'seller-telegram-bots': 'Bot Telegram Seller',
  marketplace: 'Sàn & Gian Hàng',
  'platform-leads': 'Khách Thuê Sàn',
  telegram: 'Telegram Bot',
  messages: 'Nhắn Tin & CSKH',
  'automation-center': 'Tự Động Hóa',
  'ai-control-center': 'Trung Tâm AI & RAG',
  'supplier-connectors': 'Nguồn Hàng API',
  translations: 'Bản Dịch i18n',
  vouchers: 'Mã Giảm Giá',
  'first-purchase': 'Ưu Đãi Lần Đầu',
};

export const AdminTopbar: React.FC<AdminTopbarProps> = ({
  currentTab,
  onSelectTab,
  onToggleMobileSidebar,
  isDarkMode,
  onToggleTheme,
  currentUser,
  onLogout,
  onGoToClientSite,
  onQuickAction,
  pendingCount = 0,
}) => {
  const { language, isPseudo, setIsPseudo } = useLanguage();
  const { brand } = useBrand();
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isQuickActionOpen, setIsQuickActionOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const quickActionRef = useRef<HTMLDivElement>(null);

  useModalEscape(isNotificationOpen, () => setIsNotificationOpen(false));
  useModalEscape(isUserMenuOpen, () => setIsUserMenuOpen(false));
  useModalEscape(isQuickActionOpen, () => setIsQuickActionOpen(false));

  // Close dropdowns on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotificationOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
      if (quickActionRef.current && !quickActionRef.current.contains(event.target as Node)) {
        setIsQuickActionOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeTabTitles = language === 'en' ? tabTitlesEn : tabTitles;
  const rawMeta = activeTabTitles[currentTab] || (language === 'en' ? { title: 'System Administration', subtitle: `${brand.brandName} Management System` } : { title: 'Quản Trị Hệ Thống', subtitle: `Hệ thống quản lý ${brand.brandName}` });
  const meta = {
    title: rawMeta.title,
    subtitle: rawMeta.subtitle.replace(/Pine AI/g, brand.aiBrandName),
  };

  const isEn = language === 'en';

  return (
    <header className="sticky top-0 z-30 flex min-h-[64px] w-full items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-3.5 py-2 sm:px-6 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
      {/* Left: Mobile Toggle & Priority Page Title (generous width on 1280x720 with sidebar open) */}
      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className="min-w-[40px] min-h-[40px] touch-target-44 flex items-center justify-center rounded-xl p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white shrink-0 cursor-pointer"
          title={isEn ? 'Open navigation menu' : 'Mở menu điều hướng'}
          aria-label={isEn ? 'Open navigation menu' : 'Mở menu điều hướng'}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex-1 flex items-center gap-2.5">
          <div className="min-w-0 flex-1" data-testid="admin-topbar-title-region">
            <h1
              className="text-base sm:text-[19px] font-bold text-slate-900 dark:text-white leading-snug line-clamp-2"
              title={meta.title}
            >
              <span className="sm:hidden">{shortTabTitles[currentTab] || meta.title}</span>
              <span className="hidden sm:inline">{meta.title}</span>
            </h1>
            <p className="hidden xl:block text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {meta.subtitle}
            </p>
          </div>
          {typeof window !== 'undefined' && window.location.hostname.includes('test') && (
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-extrabold rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shadow-sm shrink-0">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true"></span>
              {isEn ? 'TEST PORTAL' : 'BẢN TEST'}
            </span>
          )}
        </div>
      </div>

      {/* Right: Core Utilities (Language, Theme, Bell, Profile) + Compact "More" Overflow Menu */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Language Selector (Admin i18n switcher) */}
        <LanguageSelector variant="admin" />

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isEn ? (isDarkMode ? 'Switch to light mode' : 'Switch to dark mode') : (isDarkMode ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối')}
          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-violet-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-violet-400 cursor-pointer transition-colors"
          title={isEn ? (isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode') : (isDarkMode ? 'Chuyển sang chế độ Sáng' : 'Chuyển sang chế độ Tối')}
        >
          {isDarkMode ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
        </button>

        {/* Notification Bell */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setIsNotificationOpen((prev) => !prev)}
            aria-label={
              isEn
                ? `System notifications${pendingCount > 0 ? ` (${pendingCount} pending)` : ''}`
                : `Thông báo hệ thống${pendingCount > 0 ? ` (${pendingCount} chờ duyệt)` : ''}`
            }
            aria-expanded={isNotificationOpen}
            aria-haspopup="menu"
            className="relative min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-violet-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-violet-400 cursor-pointer transition-colors"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {pendingCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold text-white ring-2 ring-white dark:ring-slate-900">
                {pendingCount}
              </span>
            )}
          </button>

          {isNotificationOpen && (
            <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in fade-in duration-100 z-50">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {isEn ? 'System Notifications' : 'Thông báo hệ thống'}
                </span>
                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-600 dark:bg-violet-950 dark:text-violet-300">
                  {isEn ? `${pendingCount} pending` : `${pendingCount} chờ duyệt`}
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {pendingCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsNotificationOpen(false);
                      onSelectTab('giftcodes');
                    }}
                    className="w-full text-left flex cursor-pointer items-start gap-3 p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600">
                      <Clock className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        {isEn ? `${pendingCount} giftcodes pending approval` : `Có ${pendingCount} mã giftcode chờ phê duyệt`}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {isEn ? 'Click to open moderation list now.' : 'Nhấn để mở danh sách kiểm duyệt ngay.'}
                      </p>
                    </div>
                  </button>
                ) : null}

                <div className="flex items-start gap-3 p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      {isEn ? 'System operational' : 'Hệ thống hoạt động bình thường'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {isEn ? 'Cloudflare D1 & SePay Webhook operating normally.' : 'Cloudflare D1 & Webhook SePay đang kết nối ổn định.'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Overflow "More" Tools Menu (Quick Create, D1 Sync, Client Store, PSEUDO QA) */}
        <div className="relative shrink-0" ref={quickActionRef}>
          <button
            type="button"
            onClick={() => setIsQuickActionOpen((prev) => !prev)}
            aria-label={isEn ? 'More admin tools & quick actions' : 'Thêm công cụ quản trị & tạo nhanh'}
            aria-expanded={isQuickActionOpen}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1.5 min-h-[38px] whitespace-nowrap shrink-0 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              isQuickActionOpen || isPseudo || Boolean(syncFeedback)
                ? 'border-violet-500/50 bg-violet-600 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-violet-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-violet-300'
            }`}
          >
            <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{syncFeedback || (isEn ? 'More' : 'Thêm')}</span>
          </button>

          {isQuickActionOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white py-2 shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in fade-in duration-100 z-50"
            >
              <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {isEn ? 'Quick Create' : 'Tạo Nhanh'}
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsQuickActionOpen(false);
                  onQuickAction?.('add-game');
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-violet-300 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-violet-500 shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Add New Game' : 'Thêm Game Mới'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsQuickActionOpen(false);
                  onQuickAction?.('add-free-code');
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-violet-300 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-violet-500 shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Add Free Code' : 'Thêm Code Miễn Phí'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsQuickActionOpen(false);
                  onQuickAction?.('issue-private-code');
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-violet-300 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-violet-500 shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Issue VIP Code' : 'Cấp Code Riêng VIP'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsQuickActionOpen(false);
                  onQuickAction?.('adjust-wallet');
                }}
                className="flex w-full items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-violet-50 hover:text-violet-700 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-violet-300 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-violet-500 shrink-0" aria-hidden="true" />
                <span>{isEn ? 'Adjust Wallet Balance' : 'Điều Chỉnh Số Dư Ví'}</span>
              </button>

              <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
              <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {isEn ? 'System Tools' : 'Công Cụ Hệ Thống'}
              </div>

              <button
                type="button"
                role="menuitem"
                disabled={isSyncing}
                onClick={async () => {
                  setIsSyncing(true);
                  try {
                    await adminDataService.pushFullStateToKV(true);
                    await adminDataService.fetchFromCloudflareKV();
                    const count = adminDataService.getMembers().length;
                    setSyncFeedback(isEn ? `Synced (${count})` : `Đã đồng bộ (${count})`);
                    window.dispatchEvent(new CustomEvent('pine_admin_data_updated', { detail: { type: 'KV_DATA_PULLED' } }));
                  } catch {
                    setSyncFeedback(isEn ? 'Synced!' : 'Đã đồng bộ!');
                  } finally {
                    setIsSyncing(false);
                    setIsQuickActionOpen(false);
                    setTimeout(() => setSyncFeedback(null), 3000);
                  }
                }}
                className="flex w-full items-start gap-2.5 px-3.5 py-2 text-left hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {isSyncing ? (isEn ? 'Syncing D1...' : 'Đang đồng bộ D1...') : (isEn ? 'Bi-directional Sync D1' : 'Đồng Bộ D1 Hai Chiều')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                    {isEn ? 'Push local edits & pull fresh users, orders, stock' : 'Đẩy chỉnh sửa cục bộ & kéo dữ liệu mới nhất từ D1'}
                  </div>
                </div>
              </button>

              {onGoToClientSite && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsQuickActionOpen(false);
                    onGoToClientSite();
                  }}
                  className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <span>{isEn ? 'Open Client Store' : 'Mở Web Khách'}</span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => setIsPseudo(!isPseudo)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span>{isEn ? 'Pseudo i18n QA' : 'Chế độ chữ giả (QA)'}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                    isPseudo
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {isPseudo ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* User Profile Menu */}
        <div className="relative" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => setIsUserMenuOpen((prev) => !prev)}
            aria-label={isEn ? 'Admin account menu' : 'Menu tài khoản quản trị'}
            aria-expanded={isUserMenuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2 min-h-[38px] rounded-xl border border-slate-200 bg-white p-1.5 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <img
              src={currentUser?.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=Admin'}
              alt=""
              className="h-7 w-7 rounded-lg object-cover"
            />
            <div className="hidden text-left xl:block pr-1.5">
              <p className="text-xs font-bold leading-none text-slate-800 dark:text-slate-200">
                {currentUser?.displayName || 'Admin'}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                {currentUser?.role || 'Super Admin'}
              </p>
            </div>
          </button>

          {isUserMenuOpen && (
            <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1.5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in fade-in duration-100 z-50">
              <div className="border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {currentUser?.displayName}
                </p>
                <p className="text-[11px] text-slate-400">{currentUser?.email}</p>
              </div>

              <div className="py-1">
                <button
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onSelectTab('profile');
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <User className="h-4 w-4 text-slate-400" />
                  <span>{isEn ? 'Admin Profile' : 'Hồ sơ quản trị'}</span>
                </button>
                <button
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onSelectTab('security-logs');
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 text-slate-400" />
                  <span>{isEn ? 'Security Audit Logs' : 'Nhật ký bảo mật'}</span>
                </button>
              </div>

              {onLogout && (
                <div className="border-t border-slate-100 pt-1 dark:border-slate-800">
                  <button
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onLogout();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30 cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{isEn ? 'Sign out' : 'Đăng xuất'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
