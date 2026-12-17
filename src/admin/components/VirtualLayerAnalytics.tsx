import React, { useState, useEffect, useCallback } from 'react';
import {
  Layers,
  Database,
  TrendingUp,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  ArrowRight,
  Package,
  Sparkles,
  ShoppingBag,
  Gift,
  Clock,
  History,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

const getAuthToken = (): string => {
  if (typeof window === 'undefined') return '';
  return (
    localStorage.getItem('pine_auth_token') ||
    sessionStorage.getItem('pine_auth_token') ||
    localStorage.getItem('pine_admin_sync_key') ||
    sessionStorage.getItem('pine_admin_sync_key') ||
    ''
  );
};

interface Product3ColItem {
  id: string;
  title: string;
  item_type?: string;
  real_sold: number;
  real_stock: number;
  virtual_sold: number;
  virtual_buffer: number;
  virtual_restock_count: number;
  display_sold: number;
  display_stock: number;
  last_restock_at?: string;
}

interface Giveaway3ColItem {
  id: string;
  title: string;
  real_claimed: number;
  real_remaining: number;
  virtual_claimed: number;
  virtual_buffer: number;
  virtual_restock_count: number;
  display_claimed: number;
  display_remaining: number;
  last_restock_at?: string;
}

interface D1QuotaInfo {
  date: string;
  estimatedReads: number;
  estimatedWrites: number;
  readLimit: number;
  percentUsed: number;
  alertLevel: 'NORMAL' | 'WARN_70' | 'CRITICAL_90' | 'CIRCUIT_BREAKER';
  circuitBreakerActive: boolean;
  circuitBreakerRemainingSec: number;
  lastError?: string;
}

interface PaginatedEventsData {
  events: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const VirtualLayerAnalytics: React.FC = () => {
  const { t, language, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTypeFilter, setActiveTypeFilter] = useState<'all' | 'store' | 'utility' | 'giveaway'>('all');
  const [eventPage, setEventPage] = useState(1);

  const [products, setProducts] = useState<Product3ColItem[]>([]);
  const [giveaways, setGiveaways] = useState<Giveaway3ColItem[]>([]);
  const [masterCopy, setMasterCopy] = useState({ real_clicks: 0, virtual_copy: 0, total_display: 0 });
  const [d1Quota, setD1Quota] = useState<D1QuotaInfo | null>(null);
  const [paginatedEvents, setPaginatedEvents] = useState<PaginatedEventsData>({
    events: [],
    total: 0,
    page: 1,
    limit: 15,
    totalPages: 1,
  });

  const fetchData = useCallback(async (page: number = 1) => {
    setLoading(true);
    setError(null);
    try {
      const sessionToken = getAuthToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (sessionToken) {
        headers['Authorization'] = `Bearer ${sessionToken}`;
      }

      const res = await fetch(`/api/crawler/marketing?action=get_virtual_analytics&page=${page}&limit=15`, {
        headers,
      });

      if (!res.ok) {
        throw new Error(t('admGrowthExt.vlaServerError', { status: res.status, statusText: res.statusText }));
      }

      const data = await res.json();
      if (data && data.success) {
        setProducts(data.products || []);
        setGiveaways(data.giveaways || []);
        if (data.master_copy) setMasterCopy(data.master_copy);
        if (data.d1_quota) setD1Quota(data.d1_quota);
        if (data.paginated_events) setPaginatedEvents(data.paginated_events);
      } else {
        throw new Error(data.error || t('admGrowthExt.vlaLoadError'));
      }
    } catch (err: any) {
      setError(err?.message || t('admGrowthExt.vlaConnectError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchData(eventPage);
  }, [fetchData, eventPage]);

  // Filter products by search and type
  const filteredProducts = products.filter((p) => {
    const matchesSearch = !searchQuery || p.title.toLowerCase().includes(searchQuery.toLowerCase()) || p.id.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = activeTypeFilter === 'all' || (activeTypeFilter === 'store' && p.item_type === 'store') || (activeTypeFilter === 'utility' && p.item_type === 'utility');
    return matchesSearch && matchesType;
  });

  const filteredGiveaways = activeTypeFilter === 'utility' || activeTypeFilter === 'store' ? [] : giveaways.filter((g) => {
    return !searchQuery || g.title.toLowerCase().includes(searchQuery.toLowerCase()) || g.id.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div className="space-y-6">
      {/* 1. Header Banner */}
      <div className="p-5 rounded-2xl bg-gradient-to-br from-indigo-50 via-white to-slate-50 dark:from-indigo-950/60 dark:via-slate-900 dark:to-slate-950 border border-indigo-200 dark:border-indigo-500/20 shadow-sm dark:shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
          <Layers className="w-48 h-48 text-indigo-500 dark:text-indigo-400" />
        </div>
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
              <Sparkles className="w-3.5 h-3.5" />
              {t('admGrowthExt.vlaBadge')}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              {t('admGrowthExt.vlaTitle')}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              {t('admGrowthExt.vlaSubtitle')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => fetchData(eventPage)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm transition shadow-lg shadow-indigo-600/20 disabled:opacity-50 self-start sm:self-auto cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {t('admGrowthExt.vlaRefreshBtn')}
          </button>
        </div>
      </div>

      {/* 2. D1 Quota & Health Status Card */}
      {d1Quota && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm dark:shadow-md flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3 w-full md:w-auto">
            <div className={`p-2.5 rounded-xl border ${
              d1Quota.circuitBreakerActive
                ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                : d1Quota.alertLevel === 'WARN_70'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
            }`}>
              {d1Quota.circuitBreakerActive ? (
                <ShieldAlert className="w-5 h-5 animate-pulse" />
              ) : d1Quota.alertLevel === 'WARN_70' ? (
                <AlertTriangle className="w-5 h-5" />
              ) : (
                <Database className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">{t('admGrowthExt.vlaD1QuotaTitle')}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                  d1Quota.circuitBreakerActive
                    ? 'bg-red-500/20 text-red-700 dark:text-red-400 border border-red-500/30'
                    : d1Quota.alertLevel === 'WARN_70'
                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                    : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                }`}>
                  {d1Quota.circuitBreakerActive ? t('admGrowthExt.vlaStatusCircuitBreaker') : d1Quota.alertLevel === 'WARN_70' ? t('admGrowthExt.vlaStatusWarn70') : t('admGrowthExt.vlaStatusSafe')}
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                {t('admGrowthExt.vlaEstReadsPrefix')} <span className="text-indigo-600 dark:text-indigo-400">{formatNumber(d1Quota.estimatedReads)}</span> {t('admGrowthExt.vlaEstReadsSuffix', { limit: formatNumber(d1Quota.readLimit), percent: d1Quota.percentUsed })}
              </div>
            </div>
          </div>

          <div className="w-full md:w-64 bg-slate-200 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden border border-slate-300 dark:border-slate-700/50">
            <div
              className={`h-full transition-all duration-500 rounded-full ${
                d1Quota.percentUsed >= 90 ? 'bg-red-500' : d1Quota.percentUsed >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, d1Quota.percentUsed)}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Filter Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder={t('admGrowthExt.vlaSearchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
          />
        </div>

        <div className="flex items-center gap-1.5 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto text-xs">
          <button
            type="button"
            onClick={() => setActiveTypeFilter('all')}
            className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
              activeTypeFilter === 'all' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('admGrowthExt.vlaFilterAll')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTypeFilter('store')}
            className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
              activeTypeFilter === 'store' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('admGrowthExt.vlaFilterStore')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTypeFilter('utility')}
            className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
              activeTypeFilter === 'utility' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('admGrowthExt.vlaFilterUtility')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTypeFilter('giveaway')}
            className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer ${
              activeTypeFilter === 'giveaway' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('admGrowthExt.vlaFilterGiveaway')}
          </button>
        </div>
      </div>

      {/* 4. Three-Column Reconciliation Table */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm dark:shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            {t('admGrowthExt.vlaTableTitle')}
          </h3>
          <span className="text-xs text-slate-600 dark:text-slate-400">
            {t('admGrowthExt.vlaShowingItems', { count: filteredProducts.length + filteredGiveaways.length })}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="bg-slate-100/90 dark:bg-slate-950/80 text-xs font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="w-[30%] px-4 py-3">{t('admGrowthExt.vlaColProduct')}</th>
                <th className="w-[18%] px-4 py-3 bg-blue-50/70 dark:bg-blue-950/20 text-blue-700 dark:text-blue-300 border-l border-blue-200/70 dark:border-blue-900/20">
                  {t('admGrowthExt.vlaColReal')}
                </th>
                <th className="w-[19%] px-4 py-3 bg-purple-50/70 dark:bg-purple-950/20 text-purple-700 dark:text-purple-300 border-l border-purple-200/70 dark:border-purple-900/20">
                  {t('admGrowthExt.vlaColVirtual')}
                </th>
                <th className="w-[19%] px-4 py-3 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 border-l border-emerald-200/70 dark:border-emerald-900/20">
                  {t('admGrowthExt.vlaColDisplay')}
                </th>
                <th className="w-[14%] px-4 py-3 text-right">{t('admGrowthExt.vlaColStockStatus')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono text-xs">
              {filteredProducts.map((p) => {
                const isOutOfStock = p.real_stock <= 0;
                const isAtFloor = p.virtual_buffer <= 0 && p.real_stock > 0;

                return (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                    <td className="px-4 py-3.5 font-sans font-medium text-slate-900 dark:text-white overflow-hidden">
                      <div className="flex items-center gap-2 min-w-0">
                        {p.item_type === 'store' ? (
                          <ShoppingBag className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                        ) : (
                          <Package className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-slate-900 dark:text-white font-semibold text-sm leading-tight truncate" title={p.title}>{p.title}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5 truncate" title={p.id}>{p.id}</div>
                        </div>
                      </div>
                    </td>

                    {/* Column 1: Real */}
                    <td className="px-4 py-3.5 bg-blue-50/40 dark:bg-blue-950/10 border-l border-blue-200/60 dark:border-blue-900/20">
                      <div className="space-y-0.5">
                        <div className="text-slate-700 dark:text-slate-300">
                          {t('admGrowthExt.vlaRealSoldLabel')} <span className="text-blue-700 dark:text-blue-400 font-bold">{formatNumber(p.real_sold)}</span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          {t('admGrowthExt.vlaRealStockLabel')} <span className={`font-bold ${p.real_stock > 0 ? 'text-blue-700 dark:text-blue-300' : 'text-red-600 dark:text-red-400'}`}>{formatNumber(p.real_stock)}</span>
                        </div>
                      </div>
                    </td>

                    {/* Column 2: Virtual */}
                    <td className="px-4 py-3.5 bg-purple-50/40 dark:bg-purple-950/10 border-l border-purple-200/60 dark:border-purple-900/20">
                      <div className="space-y-0.5">
                        <div className="text-slate-700 dark:text-slate-300">
                          {t('admGrowthExt.vlaVirtualSoldLabel')} <span className="text-purple-700 dark:text-purple-400 font-bold">+{formatNumber(p.virtual_sold)}</span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          {t('admGrowthExt.vlaVirtualBufferLabel')} <span className="text-purple-700 dark:text-purple-300 font-bold">+{formatNumber(p.virtual_buffer)}</span>
                          {p.virtual_restock_count > 0 && (
                            <span className="text-[10px] text-purple-600 dark:text-purple-400 ml-1.5 font-sans">
                              {t('admGrowthExt.vlaRestockedTimes', { count: p.virtual_restock_count })}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Column 3: Displayed */}
                    <td className="px-4 py-3.5 bg-emerald-50/40 dark:bg-emerald-950/10 border-l border-emerald-200/60 dark:border-emerald-900/20">
                      <div className="space-y-0.5">
                        <div className="text-slate-700 dark:text-slate-300">
                          {t('admGrowthExt.vlaDisplaySoldLabel')} <span className="text-emerald-700 dark:text-emerald-400 font-bold text-sm">{formatNumber(p.display_sold)}</span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">
                          {t('admGrowthExt.vlaDisplayStockLabel')} <span className={`font-bold text-sm ${p.display_stock > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-400'}`}>
                            {p.display_stock > 0 ? formatNumber(p.display_stock) : t('admGrowthExt.vlaOutOfStock')}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Inventory status */}
                    <td className="px-4 py-3.5 text-right font-sans">
                      {isOutOfStock ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-500/10 text-red-700 dark:text-red-400 border border-red-500/20">
                          {t('admGrowthExt.vlaBadgeRealZero')}
                        </span>
                      ) : isAtFloor ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                          {t('admGrowthExt.vlaBadgeAtFloor')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                          <CheckCircle2 className="w-3 h-3" />
                          {t('admGrowthExt.vlaBadgeSafeBuffer')}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredGiveaways.map((g) => (
                <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                  <td className="px-4 py-3.5 font-sans font-medium text-slate-900 dark:text-white overflow-hidden">
                    <div className="flex items-center gap-2 min-w-0">
                      <Gift className="w-4 h-4 text-pink-600 dark:text-pink-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-slate-900 dark:text-white font-semibold text-sm leading-tight truncate" title={g.title}>{g.title}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5 truncate" title={g.id}>{g.id}</div>
                      </div>
                    </div>
                  </td>

                  {/* Column 1: Real */}
                  <td className="px-4 py-3.5 bg-blue-50/40 dark:bg-blue-950/10 border-l border-blue-200/60 dark:border-blue-900/20">
                    <div className="space-y-0.5">
                      <div className="text-slate-700 dark:text-slate-300">
                        {t('admGrowthExt.vlaRealClaimedLabel')} <span className="text-blue-700 dark:text-blue-400 font-bold">{formatNumber(g.real_claimed)}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {t('admGrowthExt.vlaRealCodesLabel')} <span className={`font-bold ${g.real_remaining > 0 ? 'text-blue-700 dark:text-blue-300' : 'text-red-600 dark:text-red-400'}`}>{formatNumber(g.real_remaining)}</span>
                      </div>
                    </div>
                  </td>

                  {/* Column 2: Virtual */}
                  <td className="px-4 py-3.5 bg-purple-50/40 dark:bg-purple-950/10 border-l border-purple-200/60 dark:border-purple-900/20">
                    <div className="space-y-0.5">
                      <div className="text-slate-700 dark:text-slate-300">
                        {t('admGrowthExt.vlaVirtualClaimedLabel')} <span className="text-purple-700 dark:text-purple-400 font-bold">+{formatNumber(g.virtual_claimed)}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {t('admGrowthExt.vlaVirtualBufferLabel')} <span className="text-purple-700 dark:text-purple-300 font-bold">+{formatNumber(g.virtual_buffer)}</span>
                      </div>
                    </div>
                  </td>

                  {/* Column 3: Displayed */}
                  <td className="px-4 py-3.5 bg-emerald-50/40 dark:bg-emerald-950/10 border-l border-emerald-200/60 dark:border-emerald-900/20">
                    <div className="space-y-0.5">
                      <div className="text-slate-700 dark:text-slate-300">
                        {t('admGrowthExt.vlaDisplayClaimedLabel')} <span className="text-emerald-700 dark:text-emerald-400 font-bold text-sm">{formatNumber(g.display_claimed)}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {t('admGrowthExt.vlaDisplayStockLabel')} <span className={`font-bold text-sm ${g.display_remaining > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-400'}`}>
                          {g.display_remaining > 0 ? formatNumber(g.display_remaining) : t('admGrowthExt.vlaOutOfCodes')}
                        </span>
                      </div>
                    </div>
                  </td>

                  {/* Inventory status */}
                  <td className="px-4 py-3.5 text-right font-sans">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-pink-500/10 text-pink-700 dark:text-pink-400 border border-pink-500/20">
                      {t('admGrowthExt.vlaBadgeGiveawayVip')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Paginated Virtual Events Table */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm dark:shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
              {t('admGrowthExt.vlaEventsTitle')}
            </h3>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-400">
            {t('admGrowthExt.vlaEventsTotalPrefix')} <span className="text-slate-900 dark:text-white font-bold">{formatNumber(paginatedEvents.total)}</span> {t('admGrowthExt.vlaEventsTotalSuffix')}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="bg-slate-100/90 dark:bg-slate-950/80 font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="w-[14%] px-4 py-3">{t('admGrowthExt.vlaEvColTime')}</th>
                <th className="w-[18%] px-4 py-3">{t('admGrowthExt.vlaEvColType')}</th>
                <th className="w-[38%] px-4 py-3">{t('admGrowthExt.vlaEvColItem')}</th>
                <th className="w-[12%] px-4 py-3">{t('admGrowthExt.vlaEvColQty')}</th>
                <th className="w-[18%] px-4 py-3 text-right">{t('admGrowthExt.vlaEvColAudit')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60 font-mono">
              {paginatedEvents.events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500 font-sans">
                    {t('admGrowthExt.vlaEventsEmpty')}
                  </td>
                </tr>
              ) : (
                paginatedEvents.events.map((ev: any) => {
                  let details: any = {};
                  try { details = JSON.parse(ev.details || '{}'); } catch {}

                  return (
                    <tr key={ev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition">
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400 truncate">
                        {ev.created_at ? new Date(ev.created_at).toLocaleTimeString(localeTag) : '—'}
                      </td>
                      <td className="px-4 py-3 font-sans truncate">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ev.type === 'BUY_STORE' || ev.type === 'BUY_UTILITY'
                            ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                            : ev.type === 'RESTOCK_PRODUCT'
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                            : ev.type === 'CLAIM_GIVEAWAY'
                            ? 'bg-pink-500/10 text-pink-700 dark:text-pink-400 border border-pink-500/20'
                            : ev.type === 'COPY_CODE'
                            ? 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20'
                            : 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20'
                        }`}>
                          {ev.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-sans text-slate-900 dark:text-white overflow-hidden">
                        <div className="font-medium truncate" title={ev.item_name || details.productTitle || details.giveawayTitle || t('admGrowthExt.vlaSystemFallback')}>
                          {ev.item_name || details.productTitle || details.giveawayTitle || t('admGrowthExt.vlaSystemFallback')}
                        </div>
                        {details.userName && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">{details.userName}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300 font-bold">
                        {ev.type === 'RESTOCK_PRODUCT' ? `+${ev.amount || 20}` : `-${ev.amount || 1}`}
                      </td>
                      <td className="px-4 py-3 text-right font-sans">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20">
                          {t('admGrowthExt.vlaSimulatedBadge')}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination controls */}
        {paginatedEvents.totalPages > 1 && (
          <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">
              {t('admGrowthExt.vlaPageOf', { page: paginatedEvents.page, totalPages: paginatedEvents.totalPages })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEventPage((p) => Math.max(1, p - 1))}
                disabled={paginatedEvents.page <= 1 || loading}
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-300 dark:hover:bg-slate-700 disabled:opacity-40 transition font-medium cursor-pointer"
              >
                {t('admGrowthExt.vlaPrevPage')}
              </button>
              <button
                type="button"
                onClick={() => setEventPage((p) => Math.min(paginatedEvents.totalPages, p + 1))}
                disabled={paginatedEvents.page >= paginatedEvents.totalPages || loading}
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-300 dark:hover:bg-slate-700 disabled:opacity-40 transition font-medium cursor-pointer"
              >
                {t('admGrowthExt.vlaNextPage')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
