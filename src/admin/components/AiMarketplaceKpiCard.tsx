import React, { useEffect, useState } from 'react';
import { Activity, ShieldAlert, FileArchive, Cpu } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface AiMarketplaceKpis {
  timezone: string;
  local_date: string;
  orders_today: number;
  gmv_today_vnd: number;
  orders_30d: number;
  gmv_30d_vnd: number;
  active_sellers: number;
  mcp_eligible_sellers: number;
  open_disputes: number;
  sla_breached_disputes: number;
  r2_active_releases: number;
  r2_active_grants: number;
  pending_hitl_approvals: number;
  zero_result_queries: number;
  open_bounties: number;
}

interface AiMarketplaceKpiCardProps {
  getHeaders: () => Record<string, string>;
}

export const AiMarketplaceKpiCard: React.FC<AiMarketplaceKpiCardProps> = ({ getHeaders }) => {
  const { t, formatCurrency, formatNumber } = useLanguage();
  const [kpis, setKpis] = useState<AiMarketplaceKpis | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/analytics/ai-marketplace-kpis', { headers: getHeaders() })
      .then((res) => res.json())
      .then((data: any) => {
        if (!active) return;
        if (data?.success && data.kpis) {
          setKpis(data.kpis);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [getHeaders]);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-slate-900 dark:text-white">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Activity className="w-4 h-4 text-emerald-500 shrink-0" />
          <h3 className="text-sm font-extrabold truncate">{t('aiKpis.title')}</h3>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
          {kpis ? `${kpis.local_date} (${kpis.timezone})` : 'Asia/Ho_Chi_Minh'}
        </span>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('aiKpis.loading')}</p>
      ) : !kpis ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{t('aiKpis.unavailable')}</p>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
              <Cpu className="w-3.5 h-3.5 text-indigo-500" />
              <span className="truncate">{t('aiKpis.mcpSellers')}</span>
            </div>
            <p className="mt-1 text-lg font-black">
              {formatNumber(kpis.mcp_eligible_sellers)} / {formatNumber(kpis.active_sellers)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('aiKpis.pendingHitl')}: {formatNumber(kpis.pending_hitl_approvals)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
              <Activity className="w-3.5 h-3.5 text-emerald-500" />
              <span className="truncate">{t('aiKpis.gmv30d')}</span>
            </div>
            <p className="mt-1 text-lg font-black">{formatCurrency(kpis.gmv_30d_vnd)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('aiKpis.ordersToday')}: {formatNumber(kpis.orders_today)} ({formatNumber(kpis.orders_30d)} / {t('admShellExt.days30Short')})
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
              <FileArchive className="w-3.5 h-3.5 text-sky-500" />
              <span className="truncate">{t('aiKpis.r2Assets')}</span>
            </div>
            <p className="mt-1 text-lg font-black">{formatNumber(kpis.r2_active_releases)}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('aiKpis.activeGrants')}: {formatNumber(kpis.r2_active_grants)}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3">
            <div className="flex items-start gap-1.5 text-slate-500 dark:text-slate-400 font-semibold">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
              <span className="leading-tight">{t('aiKpis.disputeSla')}</span>
            </div>
            <p className="mt-1 text-lg font-black">
              {formatNumber(kpis.open_disputes)} ({formatNumber(kpis.sla_breached_disputes)} SLA)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('aiKpis.openBounties')}: {formatNumber(kpis.open_bounties)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default AiMarketplaceKpiCard;
