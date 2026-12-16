import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { AdminLayout } from './components/AdminLayout';
import { AdminModuleTab } from './components/AdminSidebar';
import { AdminLoginGuard } from './components/AdminLoginGuard';
import { ToastContainer, type ToastMessage } from '../components/Toast';
import { adminDataService } from './services/adminDataService';
import { AdminUser } from './types/adminTypes';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminModuleSkeleton } from './components/AdminModuleSkeleton';

// Lazy load all 30 admin modules for optimal performance & code-splitting
const DashboardModule = React.lazy(() => import('./modules/DashboardModule').then((m) => ({ default: m.DashboardModule })));
const BrandIdentityModule = React.lazy(() => import('./modules/BrandIdentityModule').then((m) => ({ default: m.BrandIdentityModule })));
const GamesModule = React.lazy(() => import('./modules/GamesModule').then((m) => ({ default: m.GamesModule })));
const NewsModule = React.lazy(() => import('./modules/NewsModule').then((m) => ({ default: m.NewsModule })));
const FreeCodesModule = React.lazy(() => import('./modules/FreeCodesModule').then((m) => ({ default: m.FreeCodesModule })));
const GiftcodesModerationModule = React.lazy(() => import('./modules/GiftcodesModerationModule').then((m) => ({ default: m.GiftcodesModerationModule })));
const MembersModule = React.lazy(() => import('./modules/MembersModule').then((m) => ({ default: m.MembersModule })));
const WalletModule = React.lazy(() => import('./modules/WalletModule').then((m) => ({ default: m.WalletModule })));
const PrivateCodesModule = React.lazy(() => import('./modules/PrivateCodesModule').then((m) => ({ default: m.PrivateCodesModule })));
const CodeInventoryModule = React.lazy(() => import('./modules/CodeInventoryModule').then((m) => ({ default: m.CodeInventoryModule })));
const UtilitiesModule = React.lazy(() => import('./modules/UtilitiesModule').then((m) => ({ default: m.UtilitiesModule })));
const OrdersModule = React.lazy(() => import('./modules/OrdersModule').then((m) => ({ default: m.OrdersModule })));
const FirstPurchaseModule = React.lazy(() => import('./modules/FirstPurchaseModule').then((m) => ({ default: m.FirstPurchaseModule })));
const SePayModule = React.lazy(() => import('./modules/SePayModule').then((m) => ({ default: m.SePayModule })));
const ContentCMSModule = React.lazy(() => import('./modules/ContentCMSModule').then((m) => ({ default: m.ContentCMSModule })));
const SecurityLogsModule = React.lazy(() => import('./modules/SecurityLogsModule').then((m) => ({ default: m.SecurityLogsModule })));
const ProfileModule = React.lazy(() => import('./modules/ProfileModule').then((m) => ({ default: m.ProfileModule })));
const MarketingModule = React.lazy(() => import('./modules/MarketingModule').then((m) => ({ default: m.MarketingModule })));
const FloatingNotificationModule = React.lazy(() => import('./modules/FloatingNotificationModule').then((m) => ({ default: m.FloatingNotificationModule })));
const GrowthModule = React.lazy(() => import('./modules/GrowthModule').then((m) => ({ default: m.GrowthModule })));
const MissionsModule = React.lazy(() => import('./modules/MissionsModule').then((m) => ({ default: m.MissionsModule })));
const CrawlerModule = React.lazy(() => import('./modules/CrawlerModule').then((m) => ({ default: m.CrawlerModule })));
const EventSchedulerModule = React.lazy(() => import('./modules/EventSchedulerModule').then((m) => ({ default: m.EventSchedulerModule })));
const EmailNotificationModule = React.lazy(() => import('./modules/EmailNotificationModule').then((m) => ({ default: m.EmailNotificationModule })));
const ApiKeysModule = React.lazy(() => import('./modules/ApiKeysModule').then((m) => ({ default: m.ApiKeysModule })));
const TelegramModule = React.lazy(() => import('./modules/TelegramModule').then((m) => ({ default: m.TelegramModule })));
const SellerModerationModule = React.lazy(() => import('./modules/SellerModerationModule').then((m) => ({ default: m.SellerModerationModule })));
const InterShopAffiliateModule = React.lazy(() => import('./modules/InterShopAffiliateModule').then((m) => ({ default: m.InterShopAffiliateModule })));
const SellerSepayGatewayModule = React.lazy(() => import('./modules/SellerSepayGatewayModule').then((m) => ({ default: m.SellerSepayGatewayModule })));
const AdminSellerTelegramBotsModule = React.lazy(() => import('./modules/AdminSellerTelegramBotsModule').then((m) => ({ default: m.AdminSellerTelegramBotsModule })));
const AdminDealHunterModule = React.lazy(() => import('./modules/AdminDealHunterModule').then((m) => ({ default: m.AdminDealHunterModule })));
const PlatformLeadsModule = React.lazy(() => import('./modules/PlatformLeadsModule').then((m) => ({ default: m.PlatformLeadsModule })));
const MessagesModule = React.lazy(() => import('./modules/MessagesModule').then((m) => ({ default: m.MessagesModule })));
const TranslationsModule = React.lazy(() => import('./modules/TranslationsModule').then((m) => ({ default: m.TranslationsModule })));
const VouchersModule = React.lazy(() => import('./modules/VouchersModule').then((m) => ({ default: m.VouchersModule })));
const HomepageSectionsModule = React.lazy(() => import('./modules/HomepageSectionsModule').then((m) => ({ default: m.HomepageSectionsModule })));
const AutomationCenterModule = React.lazy(() => import('./modules/AutomationCenterModule').then((m) => ({ default: m.AutomationCenterModule })));
const AiControlCenterModule = React.lazy(() => import('./modules/AiControlCenterModule').then((m) => ({ default: m.AiControlCenterModule })));
const SupplierConnectorsModule = React.lazy(() => import('./modules/SupplierConnectorsModule').then((m) => ({ default: m.SupplierConnectorsModule })));
const ScamRiskModule = React.lazy(() => import('./modules/ScamRiskModule').then((m) => ({ default: m.ScamRiskModule })));
const PeerMarketModule = React.lazy(() => import('./modules/PeerMarketModule').then((m) => ({ default: m.PeerMarketModule })));
const SponsoredSlotsModule = React.lazy(() => import('./modules/SponsoredSlotsModule').then((m) => ({ default: m.SponsoredSlotsModule })));
const DigitalFeaturesModule = React.lazy(() => import('./modules/DigitalFeaturesModule').then((m) => ({ default: m.DigitalFeaturesModule })));
import { LanguageProvider, useLanguage, ensureDomainLocalePacks } from '../context/LanguageContext';
import { BrandProvider, useBrand } from '../context/BrandContext';
import { getStorefrontLangPrefix } from '../i18n/storefrontMultilangText';
import { useChatNotificationSettings, useUnreadSummaryPolling } from '../hooks/useAdaptiveMessaging';

function getAdminPollingHeaders(): Record<string, string> {
  let token = '';
  let syncKey = '';
  try {
    token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
  } catch {}
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  if (syncKey) h['X-Admin-Key'] = syncKey;
  return h;
}

interface AdminAppProps {
  onBackToClient?: () => void;
}

const tabTitlesVi: Record<AdminModuleTab, string> = {
  dashboard: 'Bảng Điều Khiển Tổng Quan',
  'brand-identity': 'Đổi Tên Sàn & Thương Hiệu',
  games: 'Quản Lý Danh Mục Game',
  news: 'Quản Lý Tin Tức & Bài Viết',
  'free-codes': 'Quản Lý Code Miễn Phí',
  giftcodes: 'Kiểm Duyệt Giftcode',
  crawler: 'Crawler & Auto Sync',
  marketing: 'Cấu Hình Marketing & FOMO',
  'floating-notification': 'Cài Đặt Thông Báo Nổi',
  'homepage-sections': 'Tùy Chỉnh Hiển Thị Trang Chủ',
  growth: 'Tăng Trưởng & Viral',
  'email-notifications': 'Thông Báo Email & Khách',
  telegram: 'Tích Hợp Telegram',
  members: 'Quản Lý Thành Viên & Phân Quyền',
  wallet: 'Sổ Cái & Quản Lý Ví',
  'private-codes': 'Cấp Phát Code VIP & Giveaway',
  'code-inventory': 'Kho Code Bán & Gói Cửa Hàng',
  utilities: 'Kho Tiện Ích & Gói Dịch Vụ',
  missions: 'Quản Lý Nhiệm Vụ & Duyệt Bài',
  'event-scheduler': 'Lịch Sự Kiện Đếm Ngược',
  orders: 'Quản Lý Đơn Hàng & Vận Chuyển',
  marketplace: 'Sàn TMĐT & Gian Hàng Người Bán',
  'scam-risk': 'Cảnh Báo Lừa Đảo & Chấm Điểm Rủi Ro',
  'peer-market': 'Mua Bán Trực Tiếp 0 ₫ (Pilot)',
  'sponsored-slots': 'Slot Tài Trợ & Đấu Giá Vị Trí',
  'digital-features': 'Tính Năng Hàng Số (Công Tắc)',
  'intershop-affiliate': 'Liên Kết Gian Hàng Nội Bộ',
  'deal-hunter': 'Săn Giá Rẻ Shopee & TikTok Shop',
  'seller-sepay': 'Cổng Thanh Toán Gian Hàng',
  'seller-telegram-bots': 'Quản Trị Bot Telegram Gian Hàng',
  messages: 'Trung Tâm Nhắn Tin & CSKH',
  'platform-leads': 'Khách Thuê / Mua Sàn',
  translations: 'Quản Lý Bản Dịch (i18n)',
  vouchers: 'Quản Lý Mã Giảm Giá (Sàn & Shop)',
  'first-purchase': 'Ưu Đãi Mua Lần Đầu',
  sepay: 'Cổng Thanh Toán Tự Động SePay',
  content: 'Quản Trị Nội Dung & CMS',
  'api-keys': 'Quản Lý Khóa API & Phân Quyền',
  'automation-center': 'Trung Tâm Tự Động Hóa & Tích Hợp API',
  'ai-control-center': 'Trung Tâm AI & Kho Tri Thức RAG',
  'supplier-connectors': 'Nguồn Hàng API Ngoài & Webhook NCC',
  'security-logs': 'Nhật Ký Bảo Mật & Audit Log',
  profile: 'Tài Khoản & Bảo Mật Admin',
};

const tabTitlesEn: Record<AdminModuleTab, string> = {
  dashboard: 'Dashboard Overview',
  'brand-identity': 'Brand & Platform Name',
  games: 'Game Directory Management',
  news: 'News & Articles Management',
  'free-codes': 'Free Codes Management',
  giftcodes: 'Giftcode Moderation',
  crawler: 'Crawler & Auto Sync',
  marketing: 'Marketing & FOMO Engine',
  'floating-notification': 'Floating Notification Widget',
  'homepage-sections': 'Homepage Layout & Sections',
  growth: 'Growth & Referral Center',
  'email-notifications': 'Email & Customer Notifications',
  telegram: 'Telegram Bot Integration',
  members: 'Members & Roles Management',
  wallet: 'Wallet Ledger & Transactions',
  'private-codes': 'VIP Codes & Giveaways',
  'code-inventory': 'Code Inventory & Store Bundles',
  utilities: 'Utilities & External Services',
  missions: 'Missions & Task Moderation',
  'event-scheduler': 'Event Countdown Scheduler',
  orders: 'Orders & Fulfillment',
  marketplace: 'E-Commerce Marketplace',
  'scam-risk': 'Scam Risk Radar & Scoring',
  'peer-market': 'Direct Peer Market 0 ₫ (Pilot)',
  'sponsored-slots': 'Sponsored Slots & Daily Auction',
  'digital-features': 'Digital Features Control Center',
  'intershop-affiliate': 'Inter-Shop Affiliate',
  'deal-hunter': 'Shopee & TikTok Deal Hunter',
  'seller-sepay': 'Store Payment Gateways',
  'seller-telegram-bots': 'Seller Telegram Bots Governance',
  messages: 'Live Messaging & Customer Support',
  'platform-leads': 'Platform SaaS Leads',
  translations: 'Translations & i18n Management',
  vouchers: 'Platform & Shop Vouchers',
  'first-purchase': 'First Purchase Offers',
  sepay: 'SePay Automated Gateway',
  content: 'Website Content CMS',
  'api-keys': 'API Keys & Scopes',
  'automation-center': 'Automation Center & Integrations',
  'ai-control-center': 'AI Center & RAG Knowledge',
  'supplier-connectors': 'External API Suppliers & Webhooks',
  'security-logs': 'Security Audit Logs',
  profile: 'Admin Account & Security',
};

const AdminAppInner: React.FC<AdminAppProps> = ({ onBackToClient }) => {
  const { language, t } = useLanguage();
  const { brand } = useBrand();
  useEffect(() => {
    void ensureDomainLocalePacks(['admin-core', 'admin-ops'], language);
  }, [language]);
  const isEn = language === 'en';
  const tRef = useRef(t);
  tRef.current = t;
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;

  // Navigation State
  const [currentTab, setCurrentTab] = useState<AdminModuleTab>(() => {
    const raw = window.location.hash.replace(/^#\/?/, '');
    const hash = raw.split('?')[0].split('/')[0].toLowerCase();
      if (hash === 'events' || hash === 'su-kien') return 'news';
      if (hash === 'ai-center' || hash === 'ai-rag' || hash === 'ai') return 'ai-control-center';
    const validTabs: AdminModuleTab[] = [
      'dashboard',
      'brand-identity',
      'games',
      'news',
      'free-codes',
      'giftcodes',
      'crawler',
      'marketing',
      'floating-notification',
      'homepage-sections',
      'growth',
      'email-notifications',
      'telegram',
      'members',
      'wallet',
      'private-codes',
      'code-inventory',
      'utilities',
      'missions',
      'event-scheduler',
      'orders',
      'marketplace',
      'scam-risk',
      'peer-market',
      'sponsored-slots',
      'digital-features',
      'intershop-affiliate',
      'deal-hunter',
      'seller-sepay',
      'seller-telegram-bots',
      'messages',
      'platform-leads',
      'translations',
      'vouchers',
      'first-purchase',
      'sepay',
      'content',
      'api-keys',
      'automation-center',
      'ai-control-center',
      'supplier-connectors',
      'security-logs',
      'profile',
    ];
    return validTabs.includes(hash as AdminModuleTab) ? (hash as AdminModuleTab) : 'dashboard';
  });

  // Selected game for code deep-linking
  const [filteredGameSlug, setFilteredGameSlug] = useState<string | undefined>(undefined);

  // Authentication Guard State
  // SECURITY: never trust the client-side 'pine_admin_authenticated' flag.
  // isAuthenticated only becomes true after /api/auth/me confirms role === 'admin'.
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [chatSettings] = useChatNotificationSettings();
  const {
    unreadCount: adminUnreadMessages,
    setUnreadCount: setAdminUnreadMessages,
  } = useUnreadSummaryPolling({
    enabled: isAuthenticated,
    apiPrefix: '/api/admin/messages',
    intervalMs: 12000,
    pausePolling: currentTab === 'messages',
    getHeaders: getAdminPollingHeaders,
  });

  // Dynamic Browser Tab Title based on active language, current tab, Brand SSOT & unread chat badge
  useEffect(() => {
    const isEn = language === 'en';
    const tabName = isEn ? (tabTitlesEn[currentTab] || 'Dashboard') : (tabTitlesVi[currentTab] || 'Bảng Điều Khiển');
    const baseTitle = isEn
      ? `${tabName} - Admin Console | ${brand.adminPortalName}`
      : `${tabName} - Trang Quản Trị Admin | ${brand.adminPortalName}`;
    document.title =
      adminUnreadMessages > 0 && chatSettings.tabBadgeEnabled
        ? `(${adminUnreadMessages}) ${baseTitle}`
        : baseTitle;
  }, [language, currentTab, brand.adminPortalName, adminUnreadMessages, chatSettings.tabBadgeEnabled]);
  const [isVerifying, setIsVerifying] = useState<boolean>(() => {
    const hasToken = Boolean(localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token'));
    // Flag only narrows (respects logout); it never grants access without server verification.
    const hasAdminFlag =
      localStorage.getItem('pine_admin_authenticated') === 'true' ||
      sessionStorage.getItem('pine_admin_authenticated') === 'true';
    return hasToken && hasAdminFlag;
  });

  // Admin User & Theme State
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(() =>
    adminDataService.getCurrentAdminUser()
  );
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem('pine_theme') !== 'light';
    } catch {
      return true;
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Pending counts
  const [pendingGiftcodesCount, setPendingGiftcodesCount] = useState(0);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string>('');

  const clearAdminFlags = () => {
    localStorage.removeItem('pine_admin_authenticated');
    sessionStorage.removeItem('pine_admin_authenticated');
    localStorage.removeItem('pine_auth_token');
    sessionStorage.removeItem('pine_auth_token');
    localStorage.removeItem('pine_auth_user');
    sessionStorage.removeItem('pine_auth_user');
  };

  /**
   * Safe fetch with timeout to prevent hung requests
   */
  const fetchWithTimeout = async (url: string, options: RequestInit, timeoutMs = 3500): Promise<Response> => {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(id);
      return response;
    } catch (err) {
      clearTimeout(id);
      throw err;
    }
  };

  /**
   * Server-side admin verification. This is the ONLY place that may set isAuthenticated = true.
   * Fail-closed: any error (no token, 401/403/5xx, non-admin role, network failure) => not authenticated.
   */
  const verifyAdminSession = async (): Promise<boolean> => {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      '';

    if (!token) {
      clearAdminFlags();
      setIsAuthenticated(false);
      return false;
    }

    try {
      const res = await fetchWithTimeout('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      }, 3500);

      if (res.status === 401 || res.status === 403) {
        // Token is rejected or session expired on server - fail fast
        clearAdminFlags();
        setIsAuthenticated(false);
        setSessionExpiredNotice(
          isEn
            ? 'Session has expired, please log in again.'
            : 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.'
        );
        return false;
      }

      if (res.ok) {
        const data: any = await res.json();
        const roleUpper = String(data?.user?.role || '').toUpperCase();
        if (data?.success && data?.user && (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN')) {
          if (data?.syncKey) {
            localStorage.setItem('pine_admin_sync_key', data.syncKey);
            sessionStorage.setItem('pine_admin_sync_key', data.syncKey);
          }
          if (data.user) {
            const adminUser: AdminUser = {
              id: data.user.id || 'usr_admin',
              displayName: data.user.displayName || data.user.username || 'Admin',
              email: data.user.email || '',
              role: 'SUPER_ADMIN',
              avatar: data.user.avatar_url || '/logo.png',
              permissions: [
                'ALL_PERMISSIONS',
                'GAMES_MANAGE',
                'FINANCE_LEDGER',
                'SEPAY_WEBHOOK',
                'SECURITY_AUDIT',
              ],
              createdAt: data.user.created_at || '2026-08-01T00:00:00Z',
            };
            setCurrentUser(adminUser);
            adminDataService.updateCurrentAdminUser(adminUser);
          }
          setIsAuthenticated(true);
          return true;
        }
      }
    } catch (netErr) {
      console.warn('[Admin Verification Network Error]', netErr);
    }

    // Fail-closed: Never allow admin session without verified server response
    clearAdminFlags();
    setIsAuthenticated(false);
    setSessionExpiredNotice(
      isEn
        ? 'Session has expired or server connection failed, please log in again.'
        : 'Phiên đăng nhập đã hết hạn hoặc không kết nối được máy chủ, vui lòng đăng nhập lại.'
    );
    return false;
  };

  // Verify any existing session with the server on mount with guaranteed safety timeout
  useEffect(() => {
    let isMounted = true;

    // Safety watchdog: under NO circumstance should isVerifying stay true for > 3.5s
    const watchdogTimer = setTimeout(() => {
      if (isMounted) {
        setIsVerifying(false);
      }
    }, 3500);

    if (isVerifying) {
      verifyAdminSession().finally(() => {
        if (isMounted) {
          setIsVerifying(false);
        }
        clearTimeout(watchdogTimer);
      });
    }

    return () => {
      isMounted = false;
      clearTimeout(watchdogTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Single source of truth for Admin Dark/Light theme (persists across /admin <-> /en/admin and cross-tab storage events)
  useEffect(() => {
    const metaCs = document.querySelector('meta[name="color-scheme"]');
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.style.colorScheme = 'dark';
      if (metaCs) metaCs.setAttribute('content', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.classList.add('light');
      document.documentElement.style.colorScheme = 'light';
      if (metaCs) metaCs.setAttribute('content', 'light');
    }
  }, [isDarkMode]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pine_theme') {
        setIsDarkMode(e.newValue !== 'light');
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;

    // 1. Initial fetch from Cloudflare KV
    adminDataService.fetchFromCloudflareKV().then(() => {
      refreshPendingCounts();
    });

    // 2. BroadcastChannel for instant cross-tab sync
    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      channel = new BroadcastChannel('pine_data_sync');
      channel.onmessage = (e) => {
        if (e.data?.type === 'MEMBER_REGISTERED') {
          const m = e.data.payload || e.data.user;
          showToast(
            tRef.current('toast.adminNewMemberTitle'),
            tRef.current('toast.adminNewMemberDesc', {
              name: m?.displayName || m?.username || (isEnRef.current ? 'Customer' : 'Khách hàng'),
              email: m?.email || (isEnRef.current ? 'New' : 'Mới'),
            }),
            'success'
          );
          adminDataService.fetchFromCloudflareKV().then(() => {
            refreshPendingCounts();
          });
        }
      };
    }

    // 3. Same-window custom event
    const handleUserRegistered = (e: any) => {
      const m = e?.detail?.member || e?.detail?.user;
      showToast(
        tRef.current('toast.adminNewMemberTitle'),
        tRef.current('toast.adminNewMemberDesc', {
          name: m?.displayName || m?.username || (isEnRef.current ? 'Customer' : 'Khách hàng'),
          email: m?.email || (isEnRef.current ? 'New' : 'Mới'),
        }),
        'success'
      );
      refreshPendingCounts();
    };
    window.addEventListener('pine_user_registered', handleUserRegistered);

    return () => {
      if (channel) channel.close();
      window.removeEventListener('pine_user_registered', handleUserRegistered);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    // Sync URL hash while preserving deep-link query params & alias sub-tabs (e.g. #/ai-rag -> #/ai-control-center?tab=knowledge)
    const rawHash = window.location.hash.replace(/^#\/?/, '');
    const qIdx = rawHash.indexOf('?');
    const queryPart = qIdx >= 0 ? rawHash.slice(qIdx) : '';
    const currentBase = (qIdx >= 0 ? rawHash.slice(0, qIdx) : rawHash).split('/')[0].toLowerCase();
    if (currentBase !== currentTab) {
      if (currentTab === 'ai-control-center' && (currentBase === 'ai-rag' || currentBase === 'ai-center' || currentBase === 'ai')) {
        const nextQuery = queryPart || (currentBase === 'ai-rag' ? '?tab=knowledge' : '');
        window.location.hash = `#/ai-control-center${nextQuery}`;
      } else {
        window.location.hash = `#/${currentTab}`;
      }
    }
    refreshPendingCounts();
  }, [currentTab]);

  useEffect(() => {
    const handleHashChange = () => {
      const raw = window.location.hash.replace(/^#\/?/, '');
    const hash = raw.split('?')[0].split('/')[0].toLowerCase();
    if (hash === 'events' || hash === 'su-kien') { setCurrentTab('news'); return; }
      const validTabs: AdminModuleTab[] = [
        'dashboard',
        'brand-identity',
        'games',
        'news',
        'free-codes',
        'giftcodes',
        'crawler',
        'marketing',
        'floating-notification',
        'homepage-sections',
        'growth',
        'email-notifications',
      'telegram',
        'members',
        'wallet',
        'private-codes',
        'code-inventory',
        'utilities',
      'missions',
        'event-scheduler',
        'orders',
      'marketplace',
      'scam-risk',
      'peer-market',
      'sponsored-slots',
      'digital-features',
      'intershop-affiliate',
      'deal-hunter',
      'seller-sepay',
      'seller-telegram-bots',
      'messages',
      'platform-leads',
      'translations',
      'vouchers',
      'first-purchase',
        'sepay',
        'content',
        'api-keys',
      'automation-center',
      'ai-control-center',
      'supplier-connectors',
      'security-logs',
        'profile',
      ];
      if (hash === 'ai-center' || hash === 'ai-rag' || hash === 'ai') {
        setCurrentTab('ai-control-center');
      } else if (validTabs.includes(hash as AdminModuleTab)) {
        setCurrentTab(hash as AdminModuleTab);
      } else if (hash === 'login' && isAuthenticated) {
        setCurrentTab('dashboard');
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/dashboard`);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[0].toLowerCase();
    if (hash === 'login') {
      setCurrentTab('dashboard');
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/dashboard`);
    }
  }, [isAuthenticated]);

  const refreshPendingCounts = () => {
    const subs = adminDataService.getSubmissions({ status: 'PENDING' });
    setPendingGiftcodesCount(subs.length);

    const orders = adminDataService.getOrders({ status: 'PROCESSING' });
    setPendingOrdersCount(orders.length);
  };

  const handleToggleTheme = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      const metaCs = document.querySelector('meta[name="color-scheme"]');
      if (next) {
        document.documentElement.classList.add('dark');
        document.documentElement.classList.remove('light');
        document.documentElement.style.colorScheme = 'dark';
        if (metaCs) metaCs.setAttribute('content', 'dark');
        localStorage.setItem('pine_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.classList.add('light');
        document.documentElement.style.colorScheme = 'light';
        if (metaCs) metaCs.setAttribute('content', 'light');
        localStorage.setItem('pine_theme', 'light');
      }
      return next;
    });
  };

  const showToast = useCallback((
    title: string,
    message?: string,
    type: 'success' | 'error' | 'info' = 'success',
    duration?: number
  ) => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 5);
    const toastDuration = duration ?? (type === 'error' ? 3500 : 2500);

    // Limit active toasts to at most 2 previous (total max 3 visible) to prevent screen clutter
    setToasts((prev) => [...prev.slice(-2), { id, title, message: message || '', type, duration: toastDuration }]);

    // Auto-dismiss safety timer
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, toastDuration + 100);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleQuickAction = (action: string) => {
    switch (action) {
      case 'add-game':
        setCurrentTab('games');
        break;
      case 'add-free-code':
        setCurrentTab('free-codes');
        break;
      case 'issue-private-code':
        setCurrentTab('private-codes');
        break;
      case 'adjust-wallet':
        setCurrentTab('wallet');
        break;
      default:
        break;
    }
  };

  const handleGoToClientSite = () => {
    const langPrefix = getStorefrontLangPrefix(language);
    const localizedRoot = langPrefix ? `${langPrefix}/` : '/';
    if (onBackToClient) {
      onBackToClient();
    } else {
      const isDedicatedAdmin =
        typeof window !== 'undefined' &&
        (window.location.hostname.includes('admin-universal-mall') ||
          window.location.hostname.includes('universal-mall') ||
          window.location.hostname.startsWith('admin.'));
      if (isDedicatedAdmin) {
        const clientOrigin = (import.meta.env.VITE_SITE_URL || 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');
        const target = `${clientOrigin}${localizedRoot}`;
        const newWin = window.open(target, '_blank');
        if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
          window.location.href = target;
        }
      } else {
        window.location.href = localizedRoot;
      }
    }
  };

  const handleLogout = () => {
    clearAdminFlags();
    setIsAuthenticated(false);
    showToast(
      t?.common?.logoutSuccessTitle || 'Signed Out',
      t?.common?.logoutSuccessMsg || 'Admin session has ended.',
      'info'
    );
  };

  const handleLoginSuccess = async (user: AdminUser) => {
    setCurrentUser(user);
    setIsAuthenticated(true);
    localStorage.setItem('pine_admin_authenticated', 'true');
    const welcomeTemplate = t?.common?.authSuccessMsg || 'Welcome {name} to Admin Console.';
    showToast(
      t?.common?.authSuccessTitle || 'Authentication Successful',
      welcomeTemplate.replace('{name}', user.displayName),
      'success'
    );

    // Asynchronously refresh session in background without blocking console access
    verifyAdminSession().catch(() => {});
  };

  // While the server is verifying the session, render loading state with immediate escape hatch
  if (isVerifying) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-300 px-4">
        <div className="flex flex-col items-center gap-3 text-center max-w-sm">
          <div className="h-8 w-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
          <p className="text-sm font-medium">{isEn ? (t?.common?.verifyingAdmin || 'Verifying admin session…') : (t?.common?.verifyingAdmin || 'Đang xác thực phiên quản trị…')}</p>
          <button
            type="button"
            onClick={() => {
              clearAdminFlags();
              setIsVerifying(false);
              setIsAuthenticated(false);
            }}
            className="mt-3 px-3.5 py-1.5 text-xs text-slate-400 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            {isEn ? (t?.common?.reloginAdmin || 'Relogin with Admin Account') : (t?.common?.reloginAdmin || 'Đăng nhập lại bằng tài khoản quản trị')}
          </button>
        </div>
      </div>
    );
  }

  // If not authenticated, show secure Admin Login Guard
  if (!isAuthenticated) {
    return (
      <>
        <AdminLoginGuard
          onLoginSuccess={handleLoginSuccess}
          onGoToClientSite={handleGoToClientSite}
          initialErrorMessage={sessionExpiredNotice}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} position="top-center" maxVisible={3} />
      </>
    );
  }

  return (
    <AdminLayout
      currentTab={currentTab}
      onSelectTab={(tab) => {
        setFilteredGameSlug(undefined);
        setCurrentTab(tab);
      }}
      currentUser={currentUser}
      isDarkMode={isDarkMode}
      onToggleTheme={handleToggleTheme}
      onLogout={handleLogout}
      onGoToClientSite={handleGoToClientSite}
      pendingGiftcodesCount={pendingGiftcodesCount}
      pendingOrdersCount={pendingOrdersCount}
      onQuickAction={handleQuickAction}
    >
      {/* Module View Switcher with ErrorBoundary & Lazy Suspense */}
      <ErrorBoundary key={currentTab}>
        <Suspense fallback={<AdminModuleSkeleton />}>
          {currentTab === 'dashboard' && (
          <DashboardModule onNavigate={(tab) => setCurrentTab(tab)} onShowToast={showToast} />
        )}

        {currentTab === 'games' && (
          <GamesModule
            onShowToast={showToast}
            onOpenGameCodes={(slug) => {
              setFilteredGameSlug(slug);
              setCurrentTab('free-codes');
            }}
          />
        )}

        {currentTab === 'news' && (
          <NewsModule onShowToast={showToast} />
        )}

        {currentTab === 'free-codes' && (
          <FreeCodesModule initialGameSlug={filteredGameSlug} onShowToast={showToast} />
        )}

        {currentTab === 'giftcodes' && (
          <GiftcodesModerationModule onShowToast={showToast} />
        )}

        {currentTab === 'crawler' && (
          <CrawlerModule onShowToast={showToast} />
        )}

        {currentTab === 'members' && (
          <MembersModule onShowToast={showToast} />
        )}

        {currentTab === 'wallet' && (
          <WalletModule onShowToast={showToast} />
        )}

        {currentTab === 'private-codes' && (
          <PrivateCodesModule onShowToast={showToast} />
        )}

        {currentTab === 'code-inventory' && (
          <CodeInventoryModule onShowToast={showToast} />
        )}

        {currentTab === 'utilities' && (
          <UtilitiesModule onShowToast={showToast} />
        )}

        {currentTab === 'event-scheduler' && (
          <EventSchedulerModule onShowToast={showToast} />
        )}

        {currentTab === 'email-notifications' && (
          <EmailNotificationModule onShowToast={showToast} />
        )}

        {currentTab === 'telegram' && (
          <TelegramModule />
        )}

        {currentTab === 'orders' && (
          <OrdersModule onShowToast={showToast} />
        )}

        {currentTab === 'first-purchase' && (
          <FirstPurchaseModule onShowToast={showToast} />
        )}

        {currentTab === 'marketplace' && (
          <SellerModerationModule onShowToast={showToast} />
        )}

        {currentTab === 'scam-risk' && (
          <ScamRiskModule onShowToast={showToast} />
        )}

        {currentTab === 'peer-market' && (
          <PeerMarketModule onShowToast={showToast} />
        )}

        {currentTab === 'sponsored-slots' && (
          <SponsoredSlotsModule onShowToast={showToast} />
        )}

        {currentTab === 'digital-features' && (
          <DigitalFeaturesModule onShowToast={showToast} />
        )}

        {currentTab === 'platform-leads' && (
          <PlatformLeadsModule onShowToast={showToast} />
        )}

        {currentTab === 'messages' && (
          <MessagesModule onShowToast={showToast} onUnreadChanged={setAdminUnreadMessages} />
        )}

        {currentTab === 'translations' && (
          <TranslationsModule onShowToast={showToast} />
        )}

        {currentTab === 'vouchers' && (
          <VouchersModule onShowToast={showToast} />
        )}

        {currentTab === 'sepay' && (
          <SePayModule onShowToast={showToast} />
        )}

        {currentTab === 'content' && (
          <ContentCMSModule onShowToast={showToast} onNavigate={(tab) => setCurrentTab(tab as any)} />
        )}

        {currentTab === 'brand-identity' && (
          <BrandIdentityModule onShowToast={showToast} />
        )}

        {currentTab === 'floating-notification' && (
          <FloatingNotificationModule onShowToast={showToast} />
        )}

        {currentTab === 'homepage-sections' && (
          <HomepageSectionsModule onShowToast={showToast} />
        )}

        {currentTab === 'marketing' && (
          <MarketingModule onShowToast={showToast} />
        )}

        {currentTab === 'growth' && (
          <GrowthModule onShowToast={showToast} />
        )}

        {currentTab === 'missions' && (
          <MissionsModule />
        )}

        {currentTab === 'api-keys' && (
          <ApiKeysModule onShowToast={showToast} />
        )}

        {currentTab === 'automation-center' && (
          <AutomationCenterModule
            onShowToast={showToast}
            onOpenAiCenter={() => setCurrentTab('ai-control-center')}
          />
        )}

        {currentTab === 'ai-control-center' && (
          <AiControlCenterModule />
        )}

        {currentTab === 'supplier-connectors' && (
          <SupplierConnectorsModule onShowToast={showToast} />
        )}

        {currentTab === 'intershop-affiliate' && (
          <InterShopAffiliateModule onShowToast={showToast} />
        )}

        {currentTab === 'deal-hunter' && (
          <AdminDealHunterModule onShowToast={showToast} />
        )}

        {currentTab === 'seller-sepay' && (
          <SellerSepayGatewayModule onShowToast={showToast} />
        )}

        {currentTab === 'seller-telegram-bots' && (
          <AdminSellerTelegramBotsModule onShowToast={showToast} />
        )}

        {currentTab === 'security-logs' && (
          <SecurityLogsModule onShowToast={showToast} />
        )}

        {currentTab === 'profile' && (
          <ProfileModule
            onShowToast={showToast}
            onUpdateCurrentUser={(updated) => setCurrentUser(updated)}
          />
        )}
        </Suspense>
      </ErrorBoundary>

      {/* Global Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} position="top-center" maxVisible={3} />
    </AdminLayout>
  );
};

export const AdminApp: React.FC<AdminAppProps> = (props) => {
  return (
    <BrandProvider>
      <LanguageProvider>
        <AdminAppInner {...props} />
      </LanguageProvider>
    </BrandProvider>
  );
};

export default AdminApp;
