import React, { useState } from 'react';
import {
  ShieldCheck,
  Search,
  QrCode,
  AlertTriangle,
  ShieldAlert,
  BookOpen,
  Bot,
  FileSearch,
  Globe,
  Moon,
  Sun,
  Menu,
  X,
  Send,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';

export type PublicRoute =
  | 'home'
  | 'lookup'
  | 'qr'
  | 'reports'
  | 'report-detail'
  | 'submit'
  | 'track'
  | 'gdv'
  | 'gdv-detail'
  | 'warnings'
  | 'bot'
  | 'policy';

interface PublicLayoutProps {
  activeRoute: PublicRoute;
  onNavigate: (path: string) => void;
  isDark: boolean;
  onToggleDark: () => void;
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({
  activeRoute,
  onNavigate,
  isDark,
  onToggleDark,
  children,
}) => {
  const { language, toggleLanguage, t } = useLanguage();
  const { brand, bootstrap } = useBrand();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const pinnedNotice = language === 'en' ? brand.pinnedNoticeEn : brand.pinnedNoticeVi;
  const piiMode = bootstrap?.pii_mode || 'MASKED_LIST_EXACT_MATCH';

  const navItems: Array<{ route: PublicRoute; path: string; label: string; icon: React.ReactNode }> = [
    { route: 'home', path: '/', label: t('nav.home'), icon: <ShieldCheck className="h-4 w-4" /> },
    { route: 'lookup', path: '/tra-cuu', label: t('nav.lookup'), icon: <Search className="h-4 w-4" /> },
    { route: 'qr', path: '/tra-cuu/qr', label: t('nav.qrScan'), icon: <QrCode className="h-4 w-4" /> },
    { route: 'reports', path: '/to-cao-lua-dao', label: t('nav.reports'), icon: <ShieldAlert className="h-4 w-4" /> },
    { route: 'gdv', path: '/quy-bao-hiem', label: t('nav.gdv'), icon: <ShieldCheck className="h-4 w-4" /> },
    { route: 'warnings', path: '/canh-bao', label: t('nav.warnings'), icon: <BookOpen className="h-4 w-4" /> },
    { route: 'bot', path: '/bot-check', label: t('nav.botCheck'), icon: <Bot className="h-4 w-4" /> },
  ];

  const handleLink = (e: React.MouseEvent, path: string) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    onNavigate(path);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Pinned Anti-Scam Emergency Alert Strip (checkscam.vn style) */}
      {pinnedNotice && (
        <div className="bg-red-600 px-4 py-2 text-xs font-medium text-white">
          <div className="mx-auto flex max-w-7xl items-center justify-center gap-2 text-center">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{pinnedNotice}</span>
          </div>
        </div>
      )}

      {/* Main Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4">
          <a
            href="/"
            onClick={(e) => handleLink(e, '/')}
            className="flex items-center gap-2.5 shrink-0"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <div className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                {brand.siteName}
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                Anti-Scam Hub
              </div>
            </div>
          </a>

          {/* Desktop Navigation */}
          <nav aria-label="Main Navigation" className="hidden lg:flex items-center gap-1">
            {navItems.map((item) => {
              const isActive =
                activeRoute === item.route ||
                (item.route === 'reports' && activeRoute === 'report-detail') ||
                (item.route === 'gdv' && activeRoute === 'gdv-detail');
              return (
                <a
                  key={item.route}
                  href={item.path}
                  onClick={(e) => handleLink(e, item.path)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Action Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLanguage}
              className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              title={language === 'vi' ? t('common.switchToEn') : t('common.switchToVi')}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{language.toUpperCase()}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              aria-label={isDark ? t('common.lightMode') : t('common.darkMode')}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <a
              href="/gui-to-cao"
              onClick={(e) => handleLink(e, '/gui-to-cao')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700 transition-colors"
            >
              <Send className="h-4 w-4" />
              <span>{t('nav.submitReport')}</span>
            </a>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label="Menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 lg:hidden dark:border-slate-700 dark:text-slate-200"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 lg:hidden dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-1.5">
              {navItems.map((item) => (
                <a
                  key={item.route}
                  href={item.path}
                  onClick={(e) => handleLink(e, item.path)}
                  className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {item.icon}
                  <span>{item.label}</span>
                </a>
              ))}
              <a
                href="/theo-doi-don"
                onClick={(e) => handleLink(e, '/theo-doi-don')}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <FileSearch className="h-4 w-4" />
                <span>{t('nav.trackReport')}</span>
              </a>
            </div>
            <a
              href="/gui-to-cao"
              onClick={(e) => handleLink(e, '/gui-to-cao')}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white"
            >
              <Send className="h-4 w-4" />
              <span>{t('nav.submitReport')}</span>
            </a>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">{children}</main>

      {/* Footer */}
      <footer className="mt-16 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <span className="text-base font-extrabold">{brand.siteName}</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {piiMode === 'FULL_PUBLIC' ? t('common.fullPiiBadge') : t('common.maskedBadge')}
              </span>
            </div>
            <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              {t('footer.aboutDesc')}
            </p>
            <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
              {t('footer.legalNote')}
            </p>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('footer.quickLinks')}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <li>
                <a href="/tra-cuu" onClick={(e) => handleLink(e, '/tra-cuu')} className="hover:text-blue-600">
                  {t('nav.lookup')}
                </a>
              </li>
              <li>
                <a href="/tra-cuu/qr" onClick={(e) => handleLink(e, '/tra-cuu/qr')} className="hover:text-blue-600">
                  {t('nav.qrScan')}
                </a>
              </li>
              <li>
                <a href="/quy-bao-hiem" onClick={(e) => handleLink(e, '/quy-bao-hiem')} className="hover:text-blue-600">
                  {t('nav.gdv')}
                </a>
              </li>
              <li>
                <a href="/theo-doi-don" onClick={(e) => handleLink(e, '/theo-doi-don')} className="hover:text-blue-600">
                  {t('nav.trackReport')}
                </a>
              </li>
              <li>
                <a href="/chinh-sach" onClick={(e) => handleLink(e, '/chinh-sach')} className="hover:text-blue-600">
                  {t('nav.policy')}
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('footer.sourcesTitle')}
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <li>admin.vn</li>
              <li>adminvietnam.vn</li>
              <li>checkscam.com.vn</li>
              <li>checkscam.vn</li>
              <li className="pt-2">
                <a
                  href="/admin"
                  onClick={(e) => handleLink(e, '/admin')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  {t('common.openAdmin')} →
                </a>
              </li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
};
