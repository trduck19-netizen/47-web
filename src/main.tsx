import { migrateStoragePrefixes } from './utils/storageMigration';
migrateStoragePrefixes();
import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { BrandProvider } from './context/BrandContext';
import { LanguageProvider, ensureInitialLocaleReady } from './context/LanguageContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import './pine-mall-buttons.css';

// Automatically handle stale deployment chunks and reload to get fresh assets
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    console.warn('[vite:preloadError] Stale deployment chunk detected, auto-reloading page...', event);
    const retryKey = 'pine_vite_preload_error_reload';
    const last = sessionStorage.getItem(retryKey);
    const now = Date.now();
    if (!last || now - parseInt(last, 10) > 10000) {
      sessionStorage.setItem(retryKey, String(now));
      window.location.reload();
    }
  });
}

async function bootstrapApp() {
  try {
    await ensureInitialLocaleReady(3500);
  } catch {
    // Fail-safe: never block React mount if locale chunk prefetch fails
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <BrandProvider>
          <LanguageProvider>
            <App />
          </LanguageProvider>
        </BrandProvider>
      </ErrorBoundary>
    </React.StrictMode>
  );
}

void bootstrapApp();

