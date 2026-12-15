import React, { useEffect, useState } from 'react';
import { SearchX, TrendingUp } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface ZeroResultItem {
  query_hash: string;
  query_clean: string;
  category_hint?: string | null;
  hit_count: number;
  last_searched_at: string;
}

interface ZeroResultDemandCardProps {
  audience: 'seller' | 'admin';
  getHeaders: () => Record<string, string>;
}

export const ZeroResultDemandCard: React.FC<ZeroResultDemandCardProps> = ({ audience, getHeaders }) => {
  const { t } = useLanguage();
  const [items, setItems] = useState<ZeroResultItem[]>([]);
  const [searchMode, setSearchMode] = useState<string>('LEXICAL_ONLY');
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    const endpoint = audience === 'admin' ? '/api/admin/search-demand' : '/api/seller/search-demand';
    fetch(endpoint, { headers: getHeaders() })
      .then((res) => res.json())
      .then((data: any) => {
        if (!active) return;
        if (data?.success && Array.isArray(data.items)) {
          setItems(data.items);
          if (typeof data.search_mode === 'string') setSearchMode(data.search_mode);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [audience, getHeaders]);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-slate-900 dark:text-white">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <SearchX className="w-4 h-4 text-amber-500 shrink-0" />
          <h3 className="text-sm font-extrabold truncate">{t('searchDemand.title')}</h3>
        </div>
        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 shrink-0">
          {searchMode === 'HYBRID_RRF' ? t('searchDemand.modeHybrid') : t('searchDemand.modeLexical')}
        </span>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-400">{t('searchDemand.subtitle')}</p>

      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('searchDemand.loading')}</p>
      ) : items.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('searchDemand.empty')}</p>
      ) : (
        <div className="overflow-x-hidden">
          <table className="table-fixed w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="text-left py-1.5 w-[55%]">{t('searchDemand.colQuery')}</th>
                <th className="text-left py-1.5 w-[25%]">{t('searchDemand.colCategory')}</th>
                <th className="text-right py-1.5 w-[20%]">{t('searchDemand.colHits')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.slice(0, 10).map((item) => (
                <tr key={item.query_hash}>
                  <td className="py-1.5 pr-2 truncate font-medium" title={item.query_clean}>
                    {item.query_clean}
                  </td>
                  <td className="py-1.5 pr-2 truncate text-slate-500 dark:text-slate-400" title={item.category_hint || ''}>
                    {item.category_hint || '—'}
                  </td>
                  <td className="py-1.5 text-right font-bold text-amber-600 dark:text-amber-400">
                    <span className="inline-flex items-center gap-1 justify-end">
                      <TrendingUp className="w-3 h-3" />
                      {item.hit_count}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ZeroResultDemandCard;
