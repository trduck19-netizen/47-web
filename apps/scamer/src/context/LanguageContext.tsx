import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import viDict from '../locales/vi.json';
import enDict from '../locales/en.json';

export type LangCode = 'vi' | 'en';

interface LanguageContextValue {
  language: LangCode;
  setLanguage: (lang: LangCode) => void;
  toggleLanguage: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  withLangPath: (cleanPath: string) => string;
  stripLangPath: (pathname: string) => string;
}

const DICTS: Record<LangCode, Record<string, any>> = {
  vi: viDict,
  en: enDict,
};

export function stripLangPrefix(pathname: string): string {
  const clean = (pathname || '/').replace(/^\/(en|vi)(?=\/|$)/i, '');
  return clean.startsWith('/') ? clean : `/${clean}`;
}

export function buildLangPath(cleanPath: string, lang: LangCode): string {
  const normalized = stripLangPrefix(cleanPath);
  if (lang === 'en') {
    return normalized === '/' ? '/en/' : `/en${normalized}`;
  }
  return normalized;
}

function lookupKey(dict: Record<string, any>, key: string): string | undefined {
  const parts = key.split('.');
  let cur: any = dict;
  for (const p of parts) {
    if (!cur || typeof cur !== 'object' || !(p in cur)) return undefined;
    cur = cur[p];
  }
  return typeof cur === 'string' ? cur : undefined;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<LangCode>(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (path === '/en' || path.startsWith('/en/')) return 'en';
      if (path === '/vi' || path.startsWith('/vi/')) return 'vi';
      try {
        const saved = localStorage.getItem('scamer_lang');
        if (saved === 'en' || saved === 'vi') return saved;
      } catch {}
    }
    return 'vi';
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
    try {
      localStorage.setItem('scamer_lang', language);
    } catch {}
  }, [language]);

  const setLanguage = useCallback((nextLang: LangCode) => {
    setLanguageState(nextLang);
    if (typeof window !== 'undefined') {
      const clean = stripLangPrefix(window.location.pathname);
      const nextUrl = buildLangPath(clean, nextLang) + window.location.search + window.location.hash;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  const toggleLanguage = useCallback(() => {
    setLanguage(language === 'vi' ? 'en' : 'vi');
  }, [language, setLanguage]);

  const t = useCallback(
    (key: string, params?: Record<string, string | number>): string => {
      let str = lookupKey(DICTS[language], key) ?? lookupKey(DICTS.vi, key) ?? key;
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        }
      }
      return str;
    },
    [language]
  );

  const withLangPath = useCallback((cleanPath: string) => buildLangPath(cleanPath, language), [language]);

  return (
    <LanguageContext.Provider
      value={{
        language,
        setLanguage,
        toggleLanguage,
        t,
        withLangPath,
        stripLangPath: stripLangPrefix,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider');
  return ctx;
}
