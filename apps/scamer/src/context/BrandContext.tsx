import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiClient';

export interface BrandConfigState {
  siteName: string;
  taglineVi: string;
  taglineEn: string;
  supportEmail: string;
  telegramBotUsername: string;
  pinnedNoticeVi: string;
  pinnedNoticeEn: string;
}

export interface BankOption {
  bin: string;
  code: string;
  shortName: string;
  name: string;
}

export interface BootstrapPayload {
  brand: BrandConfigState;
  pii_mode: 'MASKED_LIST_EXACT_MATCH' | 'FULL_PUBLIC';
  turnstile: { report_enabled: boolean; site_key: string };
  stats: {
    total_identifiers: number;
    total_reports: number;
    total_gdv: number;
    total_lookups: number;
  };
  sources: any[];
  top_scammers: any[];
  recent_identifiers?: any[];
  latest_reports: any[];
  featured_gdv: any[];
  warnings: any[];
  banks: BankOption[];
}

const DEFAULT_BRAND: BrandConfigState = {
  siteName: 'Scamer',
  taglineVi: 'Anti-Scam Hub',
  taglineEn: 'Verify before you transfer — Multi-source anti-scam hub',
  supportEmail: 'contact@scamer.vn',
  telegramBotUsername: 'scamer_check_bot',
  pinnedNoticeVi: '',
  pinnedNoticeEn: '',
};

interface BrandContextValue {
  brand: BrandConfigState;
  bootstrap: BootstrapPayload | null;
  loading: boolean;
  refreshBootstrap: () => Promise<void>;
}

const BrandContext = createContext<BrandContextValue | null>(null);

export const BrandProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshBootstrap = useCallback(async () => {
    try {
      const res = await apiFetch<BootstrapPayload & { ok: boolean }>('/api/bootstrap');
      if (res?.ok && res.brand) {
        setBootstrap(res);
      }
    } catch {
      // keep fallback state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  const brand = bootstrap?.brand || DEFAULT_BRAND;

  useEffect(() => {
    if (typeof document !== 'undefined' && brand.siteName) {
      document.title = `${brand.siteName} — ${brand.taglineVi}`;
    }
  }, [brand.siteName, brand.taglineVi]);

  return (
    <BrandContext.Provider value={{ brand, bootstrap, loading, refreshBootstrap }}>
      {children}
    </BrandContext.Provider>
  );
};

export function useBrand(): BrandContextValue {
  const ctx = useContext(BrandContext);
  if (!ctx) throw new Error('useBrand must be used within BrandProvider');
  return ctx;
}
