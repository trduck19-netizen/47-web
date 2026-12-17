import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  DollarSign,
  Wallet,
  Users,
  Copy,
  Gift,
  Gamepad2,
  CheckCircle2,
  TrendingUp,
  Calendar,
  Eye,
  EyeOff,
  Filter,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { adminDataService } from '../services/adminDataService';
import type { DailyDataPoint } from '../types/adminTypes';
import { useLanguage } from '../../context/LanguageContext';
import { formatCore } from '../../utils/textUtils';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

export type { DailyDataPoint };

export interface MetricConfig {
  key: keyof Omit<DailyDataPoint, 'date' | 'dayLabel' | 'fullDate' | 'dateKey'>;
  label: string;
  enLabel: string;
  color: string;
  gradientId: string;
  icon: React.ElementType;
  unit: string;
  formatter: (val: number) => string;
  defaultVisible: boolean;
}

interface InternalMetricConfig {
  key: MetricConfig['key'];
  labelKey: string;
  color: string;
  gradientId: string;
  icon: React.ElementType;
  defaultVisible: boolean;
}

const METRIC_CONFIGS: InternalMetricConfig[] = [
  {
    key: 'revenue',
    labelKey: 'admShellExt.chartMetricRevenue',
    color: '#10B981', // Emerald
    gradientId: 'grad-revenue',
    icon: DollarSign,
    defaultVisible: true,
  },
  {
    key: 'deposits',
    labelKey: 'admShellExt.chartMetricDeposits',
    color: '#6366F1', // Indigo
    gradientId: 'grad-deposits',
    icon: Wallet,
    defaultVisible: true,
  },
  {
    key: 'codeCopies',
    labelKey: 'admShellExt.chartMetricCopies',
    color: '#F59E0B', // Amber
    gradientId: 'grad-copies',
    icon: Copy,
    defaultVisible: false,
  },
  {
    key: 'newMembers',
    labelKey: 'admShellExt.chartMetricMembers',
    color: '#0EA5E9', // Sky Blue
    gradientId: 'grad-members',
    icon: Users,
    defaultVisible: true,
  },
  {
    key: 'newCodes',
    labelKey: 'admShellExt.chartMetricCodes',
    color: '#8B5CF6', // Violet
    gradientId: 'grad-codes',
    icon: Gift,
    defaultVisible: false,
  },
  {
    key: 'newGames',
    labelKey: 'admShellExt.chartMetricGames',
    color: '#F43F5E', // Rose
    gradientId: 'grad-games',
    icon: Gamepad2,
    defaultVisible: false,
  },
  {
    key: 'orders',
    labelKey: 'admShellExt.chartMetricOrders',
    color: '#06B6D4', // Cyan
    gradientId: 'grad-orders',
    icon: CheckCircle2,
    defaultVisible: true,
  },
];

// Generate smooth cubic bezier SVG path from coordinates (clamping control points inside [minY, maxY] to avoid dipping below 0%)
function buildSvgPath(points: Array<{ x: number; y: number }>, minY?: number, maxY?: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  const clampY = (y: number): number => {
    let out = y;
    if (typeof minY === 'number' && out < minY) out = minY;
    if (typeof maxY === 'number' && out > maxY) out = maxY;
    return out;
  };

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i != points.length - 2 ? points[i + 2] : p2;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = clampY(p1.y + (p2.y - p0.y) / 6);

    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = clampY(p2.y - (p3.y - p1.y) / 6);

    path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return path;
}


function formatMetricValue(
  key: string,
  val: number,
  language: string,
  t: (k: string, params?: Record<string, any>) => string,
  formatCurrency: (n: number | null | undefined) => string,
  formatNumber: (n: number | null | undefined) => string
): string {
  if (key === 'revenue') {
    return formatCurrency(val);
  }
  if (key === 'deposits') {
    return formatCore(Math.round(val), language);
  }
  const formattedNum = formatNumber(val);
  switch (key) {
    case 'codeCopies':
      return t('admShellExt.chartUnitCopies', { value: formattedNum });
    case 'newMembers':
      return t('admShellExt.chartUnitMembers', { value: formattedNum });
    case 'newCodes':
      return t('admShellExt.chartUnitCodes', { value: formattedNum });
    case 'newGames':
      return t('admShellExt.chartUnitGames', { value: formattedNum });
    case 'orders':
      return t('admShellExt.chartUnitOrders', { value: formattedNum });
    default:
      return String(val);
  }
}

function translateDayLabel(
  dayLabel: string,
  t: (k: string, params?: Record<string, any>) => string
): string {
  if (!dayLabel) return dayLabel;
  return dayLabel
    .replace(/\bCN\b/g, t('admShellExt.daySun'))
    .replace(/\bT2\b/g, t('admShellExt.dayMon'))
    .replace(/\bT3\b/g, t('admShellExt.dayTue'))
    .replace(/\bT4\b/g, t('admShellExt.dayWed'))
    .replace(/\bT5\b/g, t('admShellExt.dayThu'))
    .replace(/\bT6\b/g, t('admShellExt.dayFri'))
    .replace(/\bT7\b/g, t('admShellExt.daySat'));
}

interface MultiLineAnalyticsChartProps {
  onExternalRefresh?: () => Promise<void> | void;
}

export const MultiLineAnalyticsChart: React.FC<MultiLineAnalyticsChartProps> = ({ onExternalRefresh }) => {
  const { language, t, formatCurrency, formatNumber } = useLanguage();
  const tRef = useRef(t);
  tRef.current = t;
  const [timeRange, setTimeRange] = useState<7 | 14 | 30>(7);
  const [dataVersion, setDataVersion] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(adminDataService.lastSyncedAt);
  const requestSeqRef = useRef(0);

  const [visibleSeries, setVisibleSeries] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    METRIC_CONFIGS.forEach((c) => {
      initial[c.key] = c.defaultVisible;
    });
    return initial;
  });

  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const mergeServerTimeline = useCallback((base: DailyDataPoint[], serverTimeline?: any[]): DailyDataPoint[] => {
    if (!Array.isArray(serverTimeline) || serverTimeline.length === 0) return base;
    const byKey = new Map<string, any>();
    for (const item of serverTimeline) {
      if (item?.dateKey) byKey.set(String(item.dateKey), item);
    }
    return base.map((pt) => {
      const srv = pt.dateKey ? byKey.get(pt.dateKey) : null;
      if (!srv) return pt;
      return {
        ...pt,
        revenue: Number(srv.revenue ?? pt.revenue),
        deposits: Number(srv.deposits ?? pt.deposits),
        orders: Number(srv.orders ?? pt.orders),
        newMembers: Number(srv.newMembers ?? pt.newMembers),
      };
    });
  }, []);

  const [data, setData] = useState<DailyDataPoint[]>(() =>
    adminDataService.getMultiLineTimelineAnalytics(timeRange)
  );

  // Real async server refresh guarded by requestSeqRef to prevent stale response overwrites
  const fetchChartData = useCallback(
    async (range: 7 | 14 | 30, triggerFullSync: boolean = false) => {
      const seq = ++requestSeqRef.current;
      setIsRefreshing(true);
      setLoadError(null);
      try {
        if (triggerFullSync) {
          await adminDataService.fetchFromCloudflareKV();
          if (onExternalRefresh) {
            await onExternalRefresh();
          }
        }
        const statsRes = await adminDataService.fetchDashboardStatsFromServer(range);
        if (seq !== requestSeqRef.current) return; // Discard stale response from earlier range click

        const localBase = adminDataService.getMultiLineTimelineAnalytics(range);
        if (statsRes.ok) {
          setData(mergeServerTimeline(localBase, statsRes.data?.timeline));
          setLastUpdatedAt(statsRes.data?.timestamp || new Date().toISOString());
          setLoadError(null);
        } else {
          // Do NOT wipe existing chart to fake 0 on load failure; surface error honestly
          setLoadError(statsRes.error);
          if (data.length === 0) {
            setData(localBase);
          }
        }
      } catch (e: any) {
        if (seq !== requestSeqRef.current) return;
        setLoadError(e?.message || tRef.current('admShellExt.chartLoadError'));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsRefreshing(false);
        }
      }
    },
    [data.length, mergeServerTimeline, onExternalRefresh]
  );

  // Reload when timeRange changes (fetches real server timeline with race protection)
  useEffect(() => {
    setData(adminDataService.getMultiLineTimelineAnalytics(timeRange));
    fetchChartData(timeRange, false);
  }, [timeRange, dataVersion]);

  // Subscribe to live client website data events
  useEffect(() => {
    const handleDataUpdate = () => {
      setDataVersion((v) => v + 1);
    };

    window.addEventListener('pine_admin_data_updated', handleDataUpdate);
    window.addEventListener('storage', handleDataUpdate);

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel('pine_data_sync');
        channel.onmessage = () => {
          setDataVersion((v) => v + 1);
        };
      } catch {}
    }

    return () => {
      window.removeEventListener('pine_admin_data_updated', handleDataUpdate);
      window.removeEventListener('storage', handleDataUpdate);
      channel?.close();
    };
  }, []);

  // Chart Dimension constants
  const svgWidth = 840;
  const svgHeight = 310;
  const paddingLeft = 45;
  const paddingRight = 30;
  const paddingTop = 25;
  const paddingBottom = 45;
  const chartWidth = svgWidth - paddingLeft - paddingRight;
  const chartHeight = svgHeight - paddingTop - paddingBottom;

  const hasAnyNonZeroVisible = useMemo(() => {
    return data.some((d) =>
      METRIC_CONFIGS.some((c) => visibleSeries[c.key] && Number(d[c.key] || 0) > 0)
    );
  }, [data, visibleSeries]);

  // Compute normalized scales for each metric so lines fit harmoniously between 0-100% of chart height
  const metricMaxValues = useMemo(() => {
    const maxs: Record<string, number> = {};
    METRIC_CONFIGS.forEach((config) => {
      const values = data.map((d) => Number(d[config.key] || 0));
      const max = Math.max(...values, 1);
      maxs[config.key] = max * 1.15; // 15% headroom
    });
    return maxs;
  }, [data]);

  // Precompute point coordinates for each visible metric (handles single-point safely)
  const metricCoordinates = useMemo(() => {
    const coordsMap: Record<string, Array<{ x: number; y: number; val: number }>> = {};
    const n = data.length;

    METRIC_CONFIGS.forEach((config) => {
      if (!visibleSeries[config.key]) return;
      const max = metricMaxValues[config.key] || 100;
      const points = data.map((item, idx) => {
        const x = n <= 1 ? paddingLeft + chartWidth / 2 : paddingLeft + (idx / (n - 1)) * chartWidth;
        const val = Number(item[config.key] || 0);
        const normalized = Math.min(1, Math.max(0, val / max));
        const y = paddingTop + chartHeight - normalized * chartHeight;
        return { x, y, val };
      });
      coordsMap[config.key] = points;
    });

    return coordsMap;
  }, [data, visibleSeries, metricMaxValues, chartWidth, chartHeight, paddingLeft, paddingTop]);

  const toggleSeries = (key: string) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const anyVisible = Object.values(next).some(Boolean);
      if (!anyVisible) return prev;
      return next;
    });
  };

  const currentHoverItem = hoverIndex !== null && hoverIndex >= 0 && hoverIndex < data.length ? data[hoverIndex] : null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm transition-all flex flex-col justify-between">
      {/* 1. Header Bar: Title, Subtitle, Time Filter Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-500" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight">
              {t('admShellExt.chartTitle')}
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t('admShellExt.chartSubtitle')}
          </p>
        </div>

        {/* Time Selector Tabs & Verified Sync Status */}
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          {loadError ? (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px] font-bold">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span>{t('admShellExt.chartSyncError')}</span>
            </div>
          ) : isRefreshing ? (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold">
              <RefreshCw className="w-3 h-3 animate-spin" />
              <span>{t('admShellExt.chartUpdating')}</span>
            </div>
          ) : lastUpdatedAt ? (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>
                {t('admShellExt.chartSyncedAt', {
                  time: new Date(lastUpdatedAt).toLocaleTimeString(getStorefrontLocaleTag(language)),
                })}
              </span>
            </div>
          ) : null}

          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => fetchChartData(timeRange, true)}
            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-all cursor-pointer active:scale-95 disabled:opacity-50 border border-slate-200/80 dark:border-slate-700/80"
            aria-label={t('admShellExt.chartRefreshAria')}
            title={t('admShellExt.chartRefreshTitle')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>

          <div
            role="group"
            aria-label={t('admShellExt.chartTimeRangeAria')}
            className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80 shrink-0"
          >
            <button
              type="button"
              data-testid="chart-range-7d"
              aria-pressed={timeRange === 7}
              onClick={() => setTimeRange(7)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeRange === 7
                  ? 'bg-white dark:bg-slate-900 text-violet-600 dark:text-violet-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t('admShellExt.chartDaysRange', { days: 7 })}
            </button>
            <button
              type="button"
              data-testid="chart-range-14d"
              aria-pressed={timeRange === 14}
              onClick={() => setTimeRange(14)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeRange === 14
                  ? 'bg-white dark:bg-slate-900 text-violet-600 dark:text-violet-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t('admShellExt.chartDaysRange', { days: 14 })}
            </button>
            <button
              type="button"
              data-testid="chart-range-30d"
              aria-pressed={timeRange === 30}
              onClick={() => setTimeRange(30)}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeRange === 30
                  ? 'bg-white dark:bg-slate-900 text-violet-600 dark:text-violet-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              {t('admShellExt.chartDaysRange', { days: 30 })}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Interactive SVG Multi-Line Chart Canvas */}
      <div className="relative mt-4 w-full select-none">
        {/* Floating Tooltip Display on Hover */}
        {currentHoverItem && hoverIndex !== null && (
          <div
            className="absolute z-20 pointer-events-none transition-all duration-100 ease-out bg-slate-950/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-2xl shadow-2xl p-3 text-xs text-white min-w-[210px]"
            style={{
              left: `${Math.min(
                Math.max(10, ((paddingLeft + (hoverIndex / (data.length - 1)) * chartWidth) / svgWidth) * 100 - 15),
                68
              )}%`,
              top: '12px',
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 mb-2 font-bold text-slate-300">
              <span className="flex items-center gap-1.5 text-indigo-400">
                <Calendar className="w-3.5 h-3.5" />
                {translateDayLabel(currentHoverItem.dayLabel, t)}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">{currentHoverItem.fullDate}</span>
            </div>

            <div className="space-y-1.5">
              {METRIC_CONFIGS.filter((c) => visibleSeries[c.key]).map((config) => {
                const val = Number(currentHoverItem[config.key] || 0);
                return (
                  <div key={config.key} className="flex items-center justify-between gap-3 text-[11px]">
                    <span className="flex items-center gap-1.5 text-slate-300">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: config.color }} />
                      <span>{t(config.labelKey)}:</span>
                    </span>
                    <strong className="font-mono" style={{ color: config.color }}>
                      {formatMetricValue(config.key, val, language, t, formatCurrency, formatNumber)}
                    </strong>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full h-56 sm:h-72 overflow-visible"
          onMouseLeave={() => setHoverIndex(null)}
        >
          <defs>
            {/* Soft background grid pattern */}
            <linearGradient id="chart-grid-fade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.08" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
            </linearGradient>

            {/* Metric Gradients */}
            {METRIC_CONFIGS.map((config) => (
              <linearGradient key={config.gradientId} id={config.gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={config.color} stopOpacity="0.25" />
                <stop offset="100%" stopColor={config.color} stopOpacity="0.0" />
              </linearGradient>
            ))}

            <filter id="glow-line" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="rgba(0,0,0,0.4)" />
            </filter>
          </defs>

          {/* Horizontal Grid lines (5 levels) */}
          {[0, 0.25, 0.5, 0.75, 1].map((ratio, i) => {
            const y = paddingTop + ratio * chartHeight;
            return (
              <g key={i}>
                <line
                  x1={paddingLeft}
                  y1={y}
                  x2={svgWidth - paddingRight}
                  y2={y}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800/90"
                  strokeWidth="1"
                  strokeDasharray={i === 4 ? '' : '4 4'}
                />
                <text
                  x={paddingLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="text-[9px] fill-slate-400 font-mono select-none"
                >
                  {Math.round((1 - ratio) * 100)}%
                </text>
              </g>
            );
          })}

          {/* Vertical Grid Columns & Hover Touch Targets */}
          {data.map((item, idx) => {
            const x = paddingLeft + (idx / (data.length - 1)) * chartWidth;
            const isHovered = hoverIndex === idx;

            return (
              <g key={item.date}>
                {/* Vertical hover guide line */}
                {isHovered && (
                  <line
                    x1={x}
                    y1={paddingTop}
                    x2={x}
                    y2={paddingTop + chartHeight}
                    stroke="#8B5CF6"
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    className="animate-fade-in"
                  />
                )}

                {/* X-Axis Date Labels */}
                <text
                  x={x}
                  y={svgHeight - 12}
                  textAnchor="middle"
                  className={`text-[10px] font-bold select-none transition-colors ${
                    isHovered
                      ? 'fill-indigo-600 dark:fill-indigo-400'
                      : 'fill-slate-400 dark:fill-slate-500'
                  }`}
                >
                  {timeRange <= 7 ? translateDayLabel(item.dayLabel.split(' ')[0], t) : item.date}
                </text>

                {/* Invisible wide touch / mouse hover target */}
                <rect
                  x={x - chartWidth / (data.length * 2)}
                  y={paddingTop}
                  width={chartWidth / data.length}
                  height={chartHeight + paddingBottom}
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoverIndex(idx)}
                  onTouchStart={() => setHoverIndex(idx)}
                />
              </g>
            );
          })}

          {/* Render Area fills under curves */}
          {METRIC_CONFIGS.map((config) => {
            if (!visibleSeries[config.key]) return null;
            const points = metricCoordinates[config.key];
            if (!points || points.length === 0) return null;

            const linePath = buildSvgPath(points, paddingTop, paddingTop + chartHeight);
            const firstPt = points[0];
            const lastPt = points[points.length - 1];
            const areaPath = `${linePath} L ${lastPt.x} ${paddingTop + chartHeight} L ${firstPt.x} ${paddingTop + chartHeight} Z`;

            return (
              <path
                key={`area-${config.key}`}
                d={areaPath}
                fill={`url(#${config.gradientId})`}
                className="transition-opacity duration-300"
              />
            );
          })}

          {/* Render Multi-Line Curves */}
          {METRIC_CONFIGS.map((config) => {
            if (!visibleSeries[config.key]) return null;
            const points = metricCoordinates[config.key];
            if (!points || points.length === 0) return null;

            const linePath = buildSvgPath(points, paddingTop, paddingTop + chartHeight);

            return (
              <g key={`line-${config.key}`}>
                <path
                  d={linePath}
                  fill="none"
                  stroke={config.color}
                  strokeWidth="2.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter="url(#glow-line)"
                  className="transition-all duration-300"
                />

                {/* Data point dots */}
                {points.map((pt, pIdx) => {
                  const isHovered = hoverIndex === pIdx;
                  return (
                    <circle
                      key={pIdx}
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6 : 3.5}
                      fill={config.color}
                      stroke="#0F172A"
                      strokeWidth="2"
                      className="transition-all duration-200 cursor-pointer"
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      {/* 3. Interactive Multi-Metric Legend Bar (Legend for each metric series below) */}
      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-indigo-400" />
            {t('admShellExt.chartLegendLabel')}
          </span>
          <span className="text-[10px] text-slate-400 italic hidden sm:inline">
            {t('admShellExt.chartNormalizedNote')}
          </span>
        </div>

        {/* Empty / Zero-activity contextual note */}
        {!isRefreshing && !loadError && !hasAnyNonZeroVisible && (
          <div className="mb-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {t('admShellExt.chartEmptyRangeNote', { days: timeRange })}
          </div>
        )}

        {/* Legend Pills Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {METRIC_CONFIGS.map((config) => {
            const isVisible = visibleSeries[config.key];
            const totalVal = data.reduce((sum, d) => sum + Number(d[config.key] || 0), 0);
            const localizedLabel = t(config.labelKey);

            return (
              <button
                key={config.key}
                type="button"
                data-testid={`chart-metric-card-${config.key}`}
                onClick={() => toggleSeries(config.key)}
                className={`flex flex-col p-2.5 rounded-xl border text-left transition-all cursor-pointer active:scale-95 ${
                  isVisible
                    ? 'bg-slate-50 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 shadow-sm'
                    : 'bg-transparent border-slate-200/50 dark:border-slate-800/50 opacity-45 hover:opacity-75'
                }`}
                title={t('admShellExt.chartToggleSeriesTitle', { label: localizedLabel })}
              >
                <div className="flex items-start justify-between gap-2 w-full mb-1.5">
                  <div className="flex items-start gap-1.5 flex-1 min-w-0 pr-1">
                    <span
                      className="w-2.5 h-2.5 mt-0.5 rounded-full shrink-0 shadow-sm"
                      style={{ backgroundColor: isVisible ? config.color : '#94A3B8' }}
                    />
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 break-words leading-tight">
                      {localizedLabel}
                    </span>
                  </div>
                  {isVisible ? (
                    <Eye className="w-3.5 h-3.5 mt-0.5 text-slate-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 mt-0.5 text-slate-500 shrink-0" aria-hidden="true" />
                  )}
                </div>

                <div className="flex items-baseline justify-between gap-1 flex-wrap mt-auto">
                  <span
                    data-testid={`chart-metric-value-${config.key}`}
                    className="text-xs font-mono font-extrabold break-words leading-tight"
                    style={{ color: isVisible ? config.color : '#94A3B8' }}
                  >
                    {formatMetricValue(config.key, totalVal, language, t, formatCurrency, formatNumber)}
                  </span>
                  <span
                    data-testid={`chart-metric-period-${config.key}`}
                    className="text-[9px] text-slate-400 uppercase font-sans"
                  >
                    {t('admShellExt.chartPeriodTotal', { days: timeRange })}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
