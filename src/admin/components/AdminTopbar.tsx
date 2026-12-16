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
  const { t, isPseudo, setIsPseudo } = useLanguage();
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

  const tabSlug = currentTab ? currentTab.replace(/-/g, '_') : '';
  const meta = {
    title: tabSlug ? t('admShellExt.tab_' + tabSlug) : t('admShellExt.topbarDefaultTitle'),
    subtitle: tabSlug
      ? t('admShellExt.sub_' + tabSlug, { aiBrandName: brand.aiBrandName })
      : t('admShellExt.topbarDefaultSubtitle', { brandName: brand.brandName }),
    shortTitle: tabSlug ? t('admShellExt.short_' + tabSlug) : t('admShellExt.topbarDefaultTitle'),
  };

  return (
    <header className="sticky top-0 z-30 flex min-h-[60px] sm:min-h-[64px] w-full items-center justify-between gap-1.5 sm:gap-3 border-b border-slate-200 bg-white/90 px-2.5 py-2 sm:px-6 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
      {/* Left: Mobile Toggle & Priority Page Title (generous width on 1280x720 and 390px mobile) */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className="min-w-[36px] min-h-[36px] sm:min-w-[40px] sm:min-h-[40px] flex items-center justify-center rounded-xl p-1.5 sm:p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white shrink-0 cursor-pointer"
          title={t('admShellExt.openNavMenu')}
          aria-label={t('admShellExt.openNavMenu')}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex-1 flex items-center gap-2">
          <div className="min-w-0 flex-1" data-testid="admin-topbar-title-region">
            <h1
              className="text-sm sm:text-[19px] font-bold text-slate-900 dark:text-white leading-snug truncate sm:line-clamp-2"
              title={meta.title}
            >
              <span className="sm:hidden">{meta.shortTitle}</span>
              <span className="hidden sm:inline">{meta.title}</span>
            </h1>
            <p className="hidden xl:block text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {meta.subtitle}
            </p>
          </div>
          {typeof window !== 'undefined' && window.location.hostname.includes('test') && (
            <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-extrabold rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 shadow-sm shrink-0">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true"></span>
              {t('admShellExt.testPortalBadge')}
            </span>
          )}
        </div>
      </div>

      {/* Right: Core Utilities (Language, Theme, Bell, Profile) + Compact "More" Overflow Menu */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {/* Language Selector (Admin i18n switcher) */}
        <LanguageSelector variant="admin" />

        {/* Theme Toggle (Desktop / Tablet; also accessible in More menu on Mobile < 640px to keep h1 readable) */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDarkMode ? t('admShellExt.switchToLight') : t('admShellExt.switchToDark')}
          className="hidden sm:flex min-w-[38px] min-h-[38px] items-center justify-center rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 hover:text-violet-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-violet-400 cursor-pointer transition-colors"
          title={isDarkMode ? t('admShellExt.switchToLight') : t('admShellExt.switchToDark')}
        >
          {isDarkMode ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
        </button>

        {/* Notification Bell */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setIsNotificationOpen((prev) => !prev)}
            aria-label={
              pendingCount > 0
                ? t('admShellExt.sysNotifAriaPending', { count: pendingCount })
                : t('admShellExt.sysNotifTitle')
            }
            aria-expanded={isNotificationOpen}
            aria-haspopup="menu"
            className="relative min-w-[34px] min-h-[34px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl border border-slate-200 bg-white p-1.5 sm:p-2 text-slate-600 hover:bg-slate-50 hover:text-violet-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-violet-400 cursor-pointer transition-colors"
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
                  {t('admShellExt.sysNotifTitle')}
                </span>
                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-600 dark:bg-violet-950 dark:text-violet-300">
                  {t('admShellExt.pendingCountBadge', { count: pendingCount })}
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
                        {t('admShellExt.pendingGiftcodesNotice', { count: pendingCount })}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('admShellExt.clickToModerate')}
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
                      {t('admShellExt.systemOperational')}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {t('admShellExt.systemOperationalDesc')}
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
            aria-label={t('admShellExt.moreToolsAria')}
            aria-expanded={isQuickActionOpen}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1.5 min-h-[34px] sm:min-h-[38px] whitespace-nowrap shrink-0 rounded-xl border px-2 sm:px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              isQuickActionOpen || isPseudo || Boolean(syncFeedback)
                ? 'border-violet-500/50 bg-violet-600 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-violet-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-violet-300'
            }`}
          >
            <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{syncFeedback || t('admShellExt.moreToolsBtn')}</span>
          </button>

          {isQuickActionOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white py-2 shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in fade-in duration-100 z-50"
            >
              <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t('admShellExt.quickCreateHeading')}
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
                <span>{t('admShellExt.quickAddGame')}</span>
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
                <span>{t('admShellExt.quickAddFreeCode')}</span>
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
                <span>{t('admShellExt.quickIssueVipCode')}</span>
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
                <span>{t('admShellExt.quickAdjustWallet')}</span>
              </button>

              <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />
              <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {t('admShellExt.systemToolsHeading')}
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
                    setSyncFeedback(t('admShellExt.syncedWithCount', { count }));
                    window.dispatchEvent(new CustomEvent('pine_admin_data_updated', { detail: { type: 'KV_DATA_PULLED' } }));
                  } catch {
                    setSyncFeedback(t('admShellExt.syncedDone'));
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
                    {isSyncing ? t('admShellExt.syncingD1') : t('admShellExt.biDirectionalSyncD1')}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                    {t('admShellExt.biDirectionalSyncD1Desc')}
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
                  <span>{t('admShellExt.openClientStore')}</span>
                  <ExternalLink className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleTheme();
                  setIsQuickActionOpen(false);
                }}
                className="sm:hidden flex w-full items-center justify-between px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span>{isDarkMode ? t('admShellExt.switchToLight') : t('admShellExt.switchToDark')}</span>
                {isDarkMode ? <Sun className="h-3.5 w-3.5 text-amber-500 shrink-0" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5 text-indigo-500 shrink-0" aria-hidden="true" />}
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => setIsPseudo(!isPseudo)}
                className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <span>{t('admShellExt.pseudoI18nQa')}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                    isPseudo
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {isPseudo ? t('admShellExt.toggleOn') : t('admShellExt.toggleOff')}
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
            aria-label={t('admShellExt.adminAccountMenuAria')}
            aria-expanded={isUserMenuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2 min-h-[34px] sm:min-h-[38px] rounded-xl border border-slate-200 bg-white p-1 sm:p-1.5 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <img
              src={currentUser?.avatar || '/og-image.jpg'}
              alt=""
              className="h-6 w-6 sm:h-7 sm:w-7 rounded-lg object-cover shrink-0"
              onError={(e) => {
                const el = e.currentTarget as HTMLImageElement;
                el.onerror = null;
                el.src = '/og-image.jpg';
              }}
            />
            <div className="hidden text-left xl:block pr-1.5">
              <p className="text-xs font-bold leading-none text-slate-800 dark:text-slate-200">
                {currentUser?.displayName || t('admShellExt.status_ADMIN')}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 capitalize">
                {currentUser?.role || t('admShellExt.status_SUPER_ADMIN')}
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
                  <span>{t('admShellExt.adminProfile')}</span>
                </button>
                <button
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onSelectTab('security-logs');
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 text-slate-400" />
                  <span>{t('admShellExt.securityAuditLogs')}</span>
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
                    <span>{t('admShellExt.signOut')}</span>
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
