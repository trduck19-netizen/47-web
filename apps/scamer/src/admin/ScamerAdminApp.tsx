import React, { Suspense, useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardCheck,
  FileWarning,
  Database,
  ShieldCheck,
  Scale,
  RefreshCw,
  BookOpen,
  Bot,
  Settings,
  LogOut,
  Globe,
  ExternalLink,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { apiFetch, clearStoredAdminToken, getStoredAdminToken } from '../utils/apiClient';
import { AdminLoginGuard } from './AdminLoginGuard';
import { ToastContainer, type ToastItem } from '../components/shared/ToastContainer';

// 100% Lazy-Loaded Admin Modules (Lean Architecture Step 2)
const DashboardModule = React.lazy(() => import('./modules/DashboardModule').then((m) => ({ default: m.DashboardModule })));
const ModerationQueueModule = React.lazy(() => import('./modules/ModerationQueueModule').then((m) => ({ default: m.ModerationQueueModule })));
const ReportsManagerModule = React.lazy(() => import('./modules/ReportsManagerModule').then((m) => ({ default: m.ReportsManagerModule })));
const IdentifiersIndexModule = React.lazy(() => import('./modules/IdentifiersIndexModule').then((m) => ({ default: m.IdentifiersIndexModule })));
const TrustedAdminsModule = React.lazy(() => import('./modules/TrustedAdminsModule').then((m) => ({ default: m.TrustedAdminsModule })));
const DisputesModule = React.lazy(() => import('./modules/DisputesModule').then((m) => ({ default: m.DisputesModule })));
const SourceSyncImportModule = React.lazy(() => import('./modules/SourceSyncImportModule').then((m) => ({ default: m.SourceSyncImportModule })));
const WarningsCmsModule = React.lazy(() => import('./modules/WarningsCmsModule').then((m) => ({ default: m.WarningsCmsModule })));
const TelegramBotApiModule = React.lazy(() => import('./modules/TelegramBotApiModule').then((m) => ({ default: m.TelegramBotApiModule })));
const SettingsSecurityModule = React.lazy(() => import('./modules/SettingsSecurityModule').then((m) => ({ default: m.SettingsSecurityModule })));

export type ScamerAdminTab =
  | 'dashboard'
  | 'moderation'
  | 'reports'
  | 'identifiers'
  | 'gdv'
  | 'disputes'
  | 'sync'
  | 'warnings'
  | 'botApi'
  | 'settings';

const VALID_TABS: readonly ScamerAdminTab[] = [
  'dashboard',
  'moderation',
  'reports',
  'identifiers',
  'gdv',
  'disputes',
  'sync',
  'warnings',
  'botApi',
  'settings',
];

interface ScamerAdminAppProps {
  onBackToPublic?: () => void;
}

export const ScamerAdminApp: React.FC<ScamerAdminAppProps> = ({ onBackToPublic }) => {
  const { t, language, toggleLanguage } = useLanguage();
  const [checkingSession, setCheckingSession] = useState(true);
  const [adminUser, setAdminUser] = useState<any>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeTab, setActiveTab] = useState<ScamerAdminTab>(() => {
    if (typeof window !== 'undefined') {
      const h = window.location.hash.replace(/^#\/?/, '').split('/')[0] as ScamerAdminTab;
      if (VALID_TABS.includes(h)) return h;
    }
    return 'dashboard';
  });

  const pushToast = useCallback((title: string, message?: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4500);
  }, []);

  // Strict Server-Verified Session Check (Rule 10 Principle 2: zero localStorage bypass)
  useEffect(() => {
    const token = getStoredAdminToken();
    if (!token) {
      setCheckingSession(false);
      return;
    }
    apiFetch('/api/admin/auth/me', { adminAuth: true })
      .then((res) => {
        if (res?.ok && res.admin) {
          setAdminUser(res.admin);
        } else {
          clearStoredAdminToken();
          setAdminUser(null);
        }
      })
      .catch(() => {
        clearStoredAdminToken();
        setAdminUser(null);
      })
      .finally(() => setCheckingSession(false));
  }, []);

  const selectTab = (tab: ScamerAdminTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.location.hash = `#/${tab}`;
    }
  };

  const handleLogout = () => {
    clearStoredAdminToken();
    setAdminUser(null);
  };

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
        {t('common.loading')}
      </div>
    );
  }

  if (!adminUser) {
    return <AdminLoginGuard onAuthenticated={(adm) => setAdminUser(adm)} />;
  }

  const navItems: Array<{ tab: ScamerAdminTab; label: string; icon: React.ReactNode }> = [
    { tab: 'dashboard', label: t('admin.tabs.dashboard'), icon: <LayoutDashboard className="h-4 w-4 shrink-0" /> },
    { tab: 'moderation', label: t('admin.tabs.moderation'), icon: <ClipboardCheck className="h-4 w-4 shrink-0" /> },
    { tab: 'reports', label: t('admin.tabs.reports'), icon: <FileWarning className="h-4 w-4 shrink-0" /> },
    { tab: 'identifiers', label: t('admin.tabs.identifiers'), icon: <Database className="h-4 w-4 shrink-0" /> },
    { tab: 'gdv', label: t('admin.tabs.gdv'), icon: <ShieldCheck className="h-4 w-4 shrink-0" /> },
    { tab: 'disputes', label: t('admin.tabs.disputes'), icon: <Scale className="h-4 w-4 shrink-0" /> },
    { tab: 'sync', label: t('admin.tabs.sync'), icon: <RefreshCw className="h-4 w-4 shrink-0" /> },
    { tab: 'warnings', label: t('admin.tabs.warnings'), icon: <BookOpen className="h-4 w-4 shrink-0" /> },
    { tab: 'botApi', label: t('admin.tabs.botApi'), icon: <Bot className="h-4 w-4 shrink-0" /> },
    { tab: 'settings', label: t('admin.tabs.settings'), icon: <Settings className="h-4 w-4 shrink-0" /> },
  ];

  const renderActiveModule = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardModule onSelectTab={selectTab} />;
      case 'moderation':
        return <ModerationQueueModule onToast={pushToast} />;
      case 'reports':
        return <ReportsManagerModule onToast={pushToast} />;
      case 'identifiers':
        return <IdentifiersIndexModule onToast={pushToast} />;
      case 'gdv':
        return <TrustedAdminsModule onToast={pushToast} />;
      case 'disputes':
        return <DisputesModule onToast={pushToast} />;
      case 'sync':
        return <SourceSyncImportModule onToast={pushToast} />;
      case 'warnings':
        return <WarningsCmsModule onToast={pushToast} />;
      case 'botApi':
        return <TelegramBotApiModule onToast={pushToast} />;
      case 'settings':
        return <SettingsSecurityModule onToast={pushToast} onForceLogout={handleLogout} />;
      default:
        return <DashboardModule onSelectTab={selectTab} />;
    }
  };

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Compact Sidebar — engineered for 0px horizontal overflow at 1366x768 & 1280x720 (Rule 9) */}
      <aside
        className={`flex shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-200 transition-all ${
          collapsed ? 'w-16' : 'w-52'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-800 px-3">
          {!collapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-5 w-5 shrink-0 text-blue-400" />
              <span className="truncate text-sm font-extrabold text-white">Scamer Admin</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label="Toggle sidebar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        <nav aria-label="Admin Modules" className="flex-1 space-y-1 p-2">
          {navItems.map((item) => {
            const active = activeTab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                title={item.label}
                onClick={() => selectTab(item.tab)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.icon}
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-2 space-y-1">
          {onBackToPublic && (
            <button
              type="button"
              onClick={onBackToPublic}
              title={t('admin.backToPublic')}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              <ExternalLink className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">{t('admin.backToPublic')}</span>}
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            title={t('admin.logoutBtn')}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-red-300 hover:bg-red-950/60"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="truncate">{t('admin.logoutBtn')}</span>}
          </button>
        </div>
      </aside>

      {/* Main Fluid Content Area (min-w-0 prevents flex overflow!) */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold">{t(`admin.tabs.${activeTab}`)}</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{language.toUpperCase()}</span>
            </button>
            <span className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
              {adminUser.display_name} ({adminUser.role})
            </span>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4">
          <Suspense
            fallback={
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                {t('common.loading')}
              </div>
            }
          >
            {renderActiveModule()}
          </Suspense>
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
    </div>
  );
};
export default ScamerAdminApp;
