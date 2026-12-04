import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { BrandProvider } from './context/BrandContext';
import { PublicLayout, type PublicRoute } from './components/public/PublicLayout';
import { HomePage } from './components/public/HomePage';
import { LookupPage } from './components/public/LookupPage';
import { QrLookupPage } from './components/public/QrLookupPage';
import { ReportsListPage } from './components/public/ReportsListPage';
import { ReportDetailPage } from './components/public/ReportDetailPage';
import { SubmitReportPage } from './components/public/SubmitReportPage';
import { TrackReportPage } from './components/public/TrackReportPage';
import { TrustedAdminsPage } from './components/public/TrustedAdminsPage';
import { BotCheckPage, PolicyDisclaimerPage, WarningsPage } from './components/public/WarningsAndInfoPages';
import { ToastContainer, type ToastItem } from './components/shared/ToastContainer';

// Lazy-load the entire Admin Portal so Public Portal stays ultra-lean!
const ScamerAdminApp = React.lazy(() => import('./admin/ScamerAdminApp'));

function isAdminHostOrPath(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  return (
    host.startsWith('admin-scamer') ||
    host.startsWith('admin.') ||
    path === '/admin' ||
    path.startsWith('/admin/') ||
    path === '/en/admin' ||
    path.startsWith('/en/admin/')
  );
}

interface ParsedRoute {
  route: PublicRoute;
  param?: string;
  query?: string;
  bank?: string;
  code?: string;
}

function parsePublicLocation(cleanPath: string, search: string): ParsedRoute {
  const path = cleanPath.replace(/\/+$/, '') || '/';
  const sp = new URLSearchParams(search);

  if (path === '/tra-cuu/qr' || path === '/qr') return { route: 'qr' };
  if (path === '/tra-cuu' || path === '/lookup') {
    return { route: 'lookup', query: sp.get('q') || '', bank: sp.get('bank') || '' };
  }
  if (path.startsWith('/scam/')) {
    return { route: 'report-detail', param: decodeURIComponent(path.slice('/scam/'.length)) };
  }
  if (path === '/to-cao-lua-dao' || path === '/scams' || path === '/reports') return { route: 'reports' };
  if (path === '/gui-to-cao' || path === '/to-cao' || path === '/submit') return { route: 'submit' };
  if (path === '/theo-doi-don' || path === '/track') {
    return { route: 'track', code: sp.get('code') || '' };
  }
  if (path.startsWith('/gdv/')) {
    return { route: 'gdv-detail', param: decodeURIComponent(path.slice('/gdv/'.length)) };
  }
  if (path === '/quy-bao-hiem' || path === '/gdv' || path === '/trusted') return { route: 'gdv' };
  if (path === '/canh-bao' || path === '/warnings') return { route: 'warnings' };
  if (path === '/bot-check' || path === '/bot') return { route: 'bot' };
  if (path === '/chinh-sach' || path === '/policy') return { route: 'policy' };
  return { route: 'home' };
}

const ScamerAppInner: React.FC = () => {
  const { stripLangPath, withLangPath, t } = useLanguage();
  const [adminMode, setAdminMode] = useState<boolean>(() => isAdminHostOrPath());
  const [locTick, setLocTick] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('scamer_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const html = document.documentElement;
    if (isDark) html.classList.add('dark');
    else html.classList.remove('dark');
    try {
      localStorage.setItem('scamer_theme', isDark ? 'dark' : 'light');
    } catch {}
  }, [isDark]);

  useEffect(() => {
    const onPop = () => {
      setAdminMode(isAdminHostOrPath());
      setLocTick((n) => n + 1);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const pushToast = useCallback((title: string, message?: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message, type }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4500);
  }, []);

  const navigate = useCallback(
    (rawPath: string) => {
      const [pathOnly, queryPart] = rawPath.split('?');
      if (pathOnly === '/admin' || pathOnly.startsWith('/admin/')) {
        window.history.pushState({}, '', '/admin');
        setAdminMode(true);
        window.scrollTo({ top: 0 });
        return;
      }
      const nextUrl = withLangPath(pathOnly) + (queryPart ? `?${queryPart}` : '');
      window.history.pushState({}, '', nextUrl);
      setAdminMode(false);
      setLocTick((n) => n + 1);
      window.scrollTo({ top: 0 });
    },
    [withLangPath]
  );

  const handleSearch = useCallback(
    (query: string, bank?: string) => {
      const qs = new URLSearchParams({ q: query });
      if (bank) qs.set('bank', bank);
      navigate(`/tra-cuu?${qs.toString()}`);
    },
    [navigate]
  );

  if (adminMode) {
    return (
      <Suspense
        fallback={
          <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
            {t('common.loading')}
          </div>
        }
      >
        <ScamerAdminApp
          onBackToPublic={() => {
            window.history.pushState({}, '', withLangPath('/'));
            setAdminMode(false);
            setLocTick((n) => n + 1);
          }}
        />
      </Suspense>
    );
  }

  void locTick;
  const cleanPath = stripLangPath(window.location.pathname);
  const parsed = parsePublicLocation(cleanPath, window.location.search);

  const renderPage = () => {
    switch (parsed.route) {
      case 'lookup':
        return <LookupPage initialQuery={parsed.query} initialBank={parsed.bank} onNavigate={navigate} />;
      case 'qr':
        return <QrLookupPage onLookupDecoded={(acct, bin) => handleSearch(acct, bin)} />;
      case 'reports':
        return <ReportsListPage onNavigate={navigate} />;
      case 'report-detail':
        return <ReportDetailPage slug={parsed.param || ''} onNavigate={navigate} onToast={pushToast} />;
      case 'submit':
        return <SubmitReportPage onNavigate={navigate} onToast={pushToast} />;
      case 'track':
        return <TrackReportPage initialCode={parsed.code} onNavigate={navigate} />;
      case 'gdv':
        return <TrustedAdminsPage onNavigate={navigate} onToast={pushToast} />;
      case 'gdv-detail':
        return <TrustedAdminsPage detailSlug={parsed.param} onNavigate={navigate} onToast={pushToast} />;
      case 'warnings':
        return <WarningsPage />;
      case 'bot':
        return <BotCheckPage />;
      case 'policy':
        return <PolicyDisclaimerPage />;
      default:
        return <HomePage onSearch={handleSearch} onNavigate={navigate} />;
    }
  };

  return (
    <PublicLayout
      activeRoute={parsed.route}
      onNavigate={navigate}
      isDark={isDark}
      onToggleDark={() => setIsDark((v) => !v)}
    >
      {renderPage()}
      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
    </PublicLayout>
  );
};

export const App: React.FC = () => (
  <LanguageProvider>
    <BrandProvider>
      <ScamerAppInner />
    </BrandProvider>
  </LanguageProvider>
);

export default App;
