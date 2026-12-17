import React, { useState, useEffect } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import {
  Sparkles,
  Tag,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  DollarSign,
  Users,
  Search,
  Save,
  RefreshCw,
  Clock,
  Mail,
  Sliders,
  History,
  ShieldAlert,
  X,
} from 'lucide-react';
import { StatCard } from '../components/ui/StatCard';
import { formatFullDateTime } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';

interface FirstPurchaseConfig {
  enabled: boolean;
  offer_price: number;
  max_original_price: number | null;
  excluded_products: string[];
  require_verified_email: boolean;
  updated_at?: string;
}

interface UsedOrderRecord {
  order_id: string;
  member_id: string;
  buyer_email: string;
  product_id: string;
  product_title: string;
  quantity: number;
  unit_price: number;
  original_price: number;
  price_paid: number;
  discount_amount: number;
  created_at: string;
  display_name?: string;
  username?: string;
}

interface ResetLogRecord {
  id: string;
  member_id: string;
  product_id: string;
  admin_id: string;
  admin_username: string;
  reason: string;
  reset_at: string;
  member_email?: string;
  product_title?: string;
}

interface IpAlertRecord {
  ip_address: string;
  account_count: number;
  order_count: number;
  sample_emails?: string;
}

interface FirstPurchaseModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const FirstPurchaseModule: React.FC<FirstPurchaseModuleProps> = ({ onShowToast }) => {
  const { t, language, formatNumber } = useLanguage();
  const [config, setConfig] = useState<FirstPurchaseConfig>({
    enabled: true,
    offer_price: 2000,
    max_original_price: 30000,
    excluded_products: ['sp_1793943215070_fxm', 'BO CODE'],
    require_verified_email: false,
  });

  const [metrics, setMetrics] = useState({
    total_used_count: 0,
    total_discount_core: 0,
    today_used_count: 0,
    new_members_ratio_percent: 0,
  });

  const [usedOrders, setUsedOrders] = useState<UsedOrderRecord[]>([]);
  const [resetLogs, setResetLogs] = useState<ResetLogRecord[]>([]);
  const [ipAlerts, setIpAlerts] = useState<IpAlertRecord[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Form Reset Offer Modal state
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  useModalEscape(isResetModalOpen, () => setIsResetModalOpen(false));
  const [resetTargetEmail, setResetTargetEmail] = useState('');
  const [resetTargetProductId, setResetTargetProductId] = useState('');
  const [resetReason, setResetReason] = useState(() => t('admGrowthExt.fpDefaultResetReason'));
  const [isResetting, setIsResetting] = useState(false);

  // Stringified excluded products for textarea input
  const [excludedText, setExcludedText] = useState('');

  const getAuthHeaders = (): Record<string, string> => {
    const token =
      (typeof localStorage !== 'undefined' && (localStorage.getItem('pine_admin_token') || localStorage.getItem('pine_auth_token'))) ||
      (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('pine_admin_token') || sessionStorage.getItem('pine_auth_token'))) ||
      '';
    const syncKey =
      (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_sync_key'))) ||
      (typeof localStorage !== 'undefined' && (localStorage.getItem('pine_admin_sync_key') || localStorage.getItem('pine_sync_key'))) ||
      '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Sync-Key': syncKey,
      'X-Admin-Key': syncKey,
      'X-Api-Key': syncKey,
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const getAdminEndpoints = () => {
    return ['/api/admin/first-purchase'];
  };

  const loadData = async () => {
    setIsLoading(true);
    let success = false;
    let lastError = '';

    for (const endpoint of getAdminEndpoints()) {
      try {
        const res = await fetch(endpoint, {
          headers: getAuthHeaders(),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.success) {
          if (data.config) {
            setConfig(data.config);
            setExcludedText((data.config.excluded_products || []).join('\n'));
          }
          if (data.metrics) setMetrics(data.metrics);
          if (data.used_orders) setUsedOrders(data.used_orders);
          if (data.reset_logs) setResetLogs(data.reset_logs);
          if (data.ip_alerts) setIpAlerts(data.ip_alerts);
          success = true;
          break;
        } else {
          lastError = data?.message || data?.error || (res.status !== 200 ? t('admGrowthExt.fpHttpErr', { status: res.status }) : '');
        }
      } catch (e: any) {
        lastError = e?.message || t('admGrowthExt.fpConnectErr');
      }
    }

    if (!success && lastError) {
      onShowToast(t('admGrowthExt.fpLoadErrTitle'), lastError || t('admGrowthExt.fpLoadErrFallback'), 'error');
    }
    setIsLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveConfig = async () => {
    setIsSaving(true);
    try {
      const parsedExcluded = excludedText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        action: 'update_config',
        config: {
          ...config,
          excluded_products: parsedExcluded,
          excluded_product_ids: parsedExcluded,
        },
        enabled: config.enabled,
        offer_price: config.offer_price,
        max_original_price: config.max_original_price,
        require_verified_email: config.require_verified_email,
        excluded_products: parsedExcluded,
        excluded_product_ids: parsedExcluded,
      };

      let saved = false;
      let lastErrMsg = '';

      for (const endpoint of getAdminEndpoints()) {
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify(payload),
          });

          const data = await res.json().catch(() => null);
          if (res.ok && data?.success) {
            const savedConfig = data.config || {
              enabled: data.enabled !== undefined ? data.enabled : config.enabled,
              offer_price: data.offer_price !== undefined ? data.offer_price : config.offer_price,
              max_original_price: data.max_original_price !== undefined ? data.max_original_price : config.max_original_price,
              require_verified_email: data.require_verified_email !== undefined ? data.require_verified_email : config.require_verified_email,
              excluded_products: data.excluded_product_ids || parsedExcluded,
            };
            setConfig(savedConfig);
            onShowToast(t('admGrowthExt.fpSaveSuccessTitle'), t('admGrowthExt.fpSaveSuccessDesc'), 'success');
            saved = true;
            break;
          } else {
            lastErrMsg = data?.message || data?.error || (res.status !== 200 ? t('admGrowthExt.fpHttpErr', { status: res.status }) : '');
          }
        } catch (e: any) {
          lastErrMsg = e?.message || t('admGrowthExt.fpSendSaveErr');
        }
      }

      if (!saved) {
        onShowToast(t('admGrowthExt.fpFailTitle'), lastErrMsg || t('admGrowthExt.fpSaveFailDesc'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admGrowthExt.fpErrTitle'), e?.message || t('admGrowthExt.fpSaveErrDesc'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenResetModalForOrder = (order: UsedOrderRecord) => {
    setResetTargetEmail(order.buyer_email || order.member_id);
    setResetTargetProductId(order.product_id);
    setResetReason(t('admGrowthExt.fpOrderSupportReason', { orderId: order.order_id, productTitle: order.product_title }));
    setIsResetModalOpen(true);
  };

  const handleSubmitResetOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetEmail.trim() || !resetTargetProductId.trim()) {
      onShowToast(t('admGrowthExt.fpMissingInfoTitle'), t('admGrowthExt.fpMissingInfoDesc'), 'error');
      return;
    }

    setIsResetting(true);
    try {
      const targetInput = resetTargetEmail.trim();
      const isEmailTarget = targetInput.includes('@');
      const payload = {
        action: 'reset_offer',
        ...(isEmailTarget ? { memberEmail: targetInput } : { memberId: targetInput }),
        productId: resetTargetProductId.trim(),
        reason: resetReason.trim() || t('admGrowthExt.fpAdminResetReason'),
      };

      const res = await fetch('/api/admin/first-purchase', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (data.success) {
        onShowToast(t('admGrowthExt.fpSaveSuccessTitle'), data.message || t('admGrowthExt.fpResetSuccessDesc'), 'success');
        setIsResetModalOpen(false);
        setResetTargetEmail('');
        setResetTargetProductId('');
        loadData();
      } else {
        onShowToast(t('admGrowthExt.fpFailTitle'), data.message || t('admGrowthExt.fpResetFailDesc'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admGrowthExt.fpErrTitle'), e?.message || t('admGrowthExt.fpResetErrDesc'), 'error');
    } finally {
      setIsResetting(false);
    }
  };

  const filteredOrders = usedOrders.filter((ord) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      (ord.order_id || '').toLowerCase().includes(q) ||
      (ord.buyer_email || '').toLowerCase().includes(q) ||
      (ord.product_title || '').toLowerCase().includes(q) ||
      (ord.product_id || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-border">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-gradient-to-br from-rose-500/20 to-orange-500/20 border border-rose-500/30 text-rose-400">
              <Sparkles className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-display font-bold text-foreground">
                {t('admGrowthExt.fpTitle')}
              </h1>
              <p className="text-xs text-muted-foreground">
                {t('admGrowthExt.fpSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={isLoading}
            className="px-3.5 py-2 rounded-xl bg-muted/60 hover:bg-muted border border-border text-xs font-semibold text-foreground flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('admGrowthExt.fpRefreshBtn')}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-orange-500 hover:from-rose-600 hover:to-orange-600 text-white text-xs font-bold shadow-lg shadow-rose-500/20 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <Save className={`w-3.5 h-3.5 ${isSaving ? 'animate-spin' : ''}`} />
            <span>{isSaving ? t('admGrowthExt.fpSavingBtn') : t('admGrowthExt.fpSaveBtn')}</span>
          </button>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          title={t('admGrowthExt.fpKpiUsedTitle')}
          value={formatNumber(metrics.total_used_count)}
          subValue={t('admGrowthExt.fpKpiUsedSub')}
          icon={Tag}
          color="rose"
        />
        <StatCard
          title={t('admGrowthExt.fpKpiDiscountTitle')}
          value={`${formatNumber(metrics.total_discount_core)} Core`}
          subValue={t('admGrowthExt.fpKpiDiscountSub')}
          icon={DollarSign}
          color="emerald"
        />
        <StatCard
          title={t('admGrowthExt.fpKpiTodayTitle')}
          value={formatNumber(metrics.today_used_count)}
          subValue={t('admGrowthExt.fpKpiTodaySub')}
          icon={Clock}
          color="blue"
        />
        <StatCard
          title={t('admGrowthExt.fpKpiNewRatioTitle')}
          value={`${metrics.new_members_ratio_percent}%`}
          subValue={t('admGrowthExt.fpKpiNewRatioSub')}
          icon={Users}
          color="amber"
        />
      </div>

      {/* Grid: Campaign Configuration & IP Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN (8 cols): Campaign Settings Form */}
        <div className="lg:col-span-8 rounded-2xl border border-border bg-card p-5 space-y-5 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-rose-400" />
              <h2 className="text-sm font-bold text-foreground">{t('admGrowthExt.fpSettingsHeading')}</h2>
            </div>
            {config.updated_at && (
              <span className="text-[11px] text-muted-foreground font-mono">
                {t('admGrowthExt.fpUpdatedAt', { time: formatFullDateTime(config.updated_at, language) })}
              </span>
            )}
          </div>

          {/* Enable/Disable Switch */}
          <div className="p-4 rounded-xl bg-muted/40 border border-border/80 flex items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-foreground">{t('admGrowthExt.fpStatusLabel')}</span>
                {config.enabled ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                    <CheckCircle2 className="w-3 h-3" /> {t('admGrowthExt.fpStatusOn')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 border border-rose-500/30 text-rose-400">
                    <XCircle className="w-3 h-3" /> {t('admGrowthExt.fpStatusOff')}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {t('admGrowthExt.fpStatusDesc')}
              </p>
            </div>

            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={config.enabled}
                onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Default Promo Price */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-secondary" />
                <span>{t('admGrowthExt.fpOfferPriceLabel')}</span>
              </label>
              <input
                type="number"
                min={1}
                value={config.offer_price}
                onChange={(e) => setConfig({ ...config, offer_price: Math.max(1, parseInt(e.target.value) || 2000) })}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-foreground text-xs font-mono font-bold focus:outline-none focus:border-rose-500"
                placeholder="2000"
              />
              <p className="text-[10px] text-muted-foreground">
                {t('admGrowthExt.fpOfferPriceHint')}
              </p>
            </div>

            {/* Original Price Cap */}
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-amber-400" />
                <span>{t('admGrowthExt.fpMaxOrigPriceLabel')}</span>
              </label>
              <input
                type="number"
                min={1}
                value={config.max_original_price ?? ''}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  setConfig({ ...config, max_original_price: val ? parseInt(val) || null : null });
                }}
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-foreground text-xs font-mono focus:outline-none focus:border-rose-500"
                placeholder={t('admGrowthExt.fpMaxOrigPricePlaceholder')}
              />
              <p className="text-[10px] text-muted-foreground">
                {t('admGrowthExt.fpMaxOrigPriceHint')}
              </p>
            </div>
          </div>

          {/* Require Verified Email Toggle */}
          <div className="p-3.5 rounded-xl bg-muted/20 border border-border/60 flex items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-blue-400" />
                <span>{t('admGrowthExt.fpRequireEmailLabel')}</span>
              </span>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {t('admGrowthExt.fpRequireEmailDesc')}
              </p>
            </div>

            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={config.require_verified_email}
                onChange={(e) => setConfig({ ...config, require_verified_email: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-500"></div>
            </label>
          </div>

          {/* Excluded Products List */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-rose-400" />
                <span>{t('admGrowthExt.fpExcludedLabel')}</span>
              </label>
              <span className="text-[11px] text-muted-foreground font-mono">
                {t('admGrowthExt.fpExcludedFormatHint')}
              </span>
            </div>
            <textarea
              rows={3}
              value={excludedText}
              onChange={(e) => setExcludedText(e.target.value)}
              className="w-full p-3 rounded-xl bg-background border border-border text-foreground text-xs font-mono leading-relaxed focus:outline-none focus:border-rose-500"
              placeholder={t('admGrowthExt.fpExcludedPlaceholder')}
            />
            <p className="text-[10px] text-muted-foreground">
              {t('admGrowthExt.fpExcludedNotePrefix')} <strong>B&#7896; CODE</strong> {t('admGrowthExt.fpExcludedNoteSuffix')}
            </p>
          </div>
        </div>

        {/* RIGHT COLUMN (4 cols): Manual Reset & IP Alerts */}
        <div className="lg:col-span-4 space-y-4">
          {/* Quick Offer Reset Card */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-border">
              <RotateCcw className="w-4 h-4 text-secondary" />
              <h2 className="text-xs font-bold text-foreground">{t('admGrowthExt.fpResetCardTitle')}</h2>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.fpResetCardDesc')}
            </p>
            <button
              type="button"
              onClick={() => {
                setResetTargetEmail('');
                setResetTargetProductId('');
                setResetReason(t('admGrowthExt.fpQuickResetReason'));
                setIsResetModalOpen(true);
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-muted/60 hover:bg-secondary/20 hover:text-secondary border border-border hover:border-secondary/30 text-xs font-bold text-foreground flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('admGrowthExt.fpOpenResetModalBtn')}</span>
            </button>
          </div>

          {/* IP Alerts Card */}
          <div className="rounded-2xl border border-border bg-card p-4 space-y-3 shadow-sm">
            <div className="flex items-center gap-2 pb-2 border-b border-border">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <h2 className="text-xs font-bold text-foreground">{t('admGrowthExt.fpIpAlertTitle')}</h2>
            </div>
            <p className="text-[10px] text-muted-foreground">
              {t('admGrowthExt.fpIpAlertDesc')}
            </p>

            {ipAlerts.length === 0 ? (
              <div className="p-3 rounded-xl bg-muted/20 text-center text-xs text-muted-foreground">
                {t('admGrowthExt.fpIpAlertEmpty')}
              </div>
            ) : (
              <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                {ipAlerts.map((alert, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold text-amber-300">{alert.ip_address}</span>
                      <span className="text-[10px] text-amber-400 font-bold">
                        {t('admGrowthExt.fpIpAlertMeta', { accounts: alert.account_count, orders: alert.order_count })}
                      </span>
                    </div>
                    {alert.sample_emails && (
                      <p className="text-[10px] text-muted-foreground mt-1 truncate">
                        {alert.sample_emails}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* First Purchase Offer Orders Table */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-foreground">
              {t('admGrowthExt.fpHistoryTitle', { count: filteredOrders.length })}
            </h2>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admGrowthExt.fpSearchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-background border border-border text-foreground text-xs focus:outline-none focus:border-rose-500"
            />
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            {t('admGrowthExt.fpHistoryEmpty')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground font-semibold">
                  <th className="w-[14%] py-2.5 px-3">{t('admGrowthExt.fpColOrderId')}</th>
                  <th className="w-[14%] py-2.5 px-3">{t('admGrowthExt.fpColTime')}</th>
                  <th className="w-[18%] py-2.5 px-3">{t('admGrowthExt.fpColAccount')}</th>
                  <th className="w-[20%] py-2.5 px-3">{t('admGrowthExt.fpColPackage')}</th>
                  <th className="w-[9%] py-2.5 px-3 text-right">{t('admGrowthExt.fpColOrigPrice')}</th>
                  <th className="w-[9%] py-2.5 px-3 text-right">{t('admGrowthExt.fpColDiscount')}</th>
                  <th className="w-[9%] py-2.5 px-3 text-right">{t('admGrowthExt.fpColPaid')}</th>
                  <th className="w-[7%] py-2.5 px-3 text-center">{t('admGrowthExt.fpColActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredOrders.map((ord) => (
                  <tr key={ord.order_id} className="hover:bg-muted/30 transition-colors">
                    <td className="py-2.5 px-3 font-mono font-bold text-foreground truncate" title={ord.order_id}>
                      {ord.order_id}
                    </td>
                    <td className="py-2.5 px-3 text-muted-foreground truncate" title={formatFullDateTime(ord.created_at, language)}>
                      {formatFullDateTime(ord.created_at, language)}
                    </td>
                    <td className="py-2.5 px-3 overflow-hidden">
                      <div className="font-medium text-foreground truncate" title={ord.buyer_email || '—'}>{ord.buyer_email || '—'}</div>
                      <div className="text-[10px] text-muted-foreground font-mono truncate" title={ord.member_id}>{ord.member_id}</div>
                    </td>
                    <td className="py-2.5 px-3 overflow-hidden">
                      <div className="font-bold text-foreground truncate" title={ord.product_title}>{ord.product_title}</div>
                      <div className="text-[10px] text-muted-foreground font-mono truncate" title={ord.product_id}>{ord.product_id}</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-muted-foreground line-through truncate">
                      {formatNumber(ord.original_price || ord.unit_price)} Core
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600 dark:text-rose-400 truncate">
                      -{formatNumber(ord.discount_amount || 0)} Core
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-600 dark:text-emerald-400 truncate">
                      {formatNumber(ord.price_paid || ord.unit_price)} Core
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleOpenResetModalForOrder(ord)}
                        className="p-1.5 rounded-lg bg-muted/60 hover:bg-secondary/20 hover:text-secondary text-muted-foreground border border-border/80 transition-all cursor-pointer active:scale-90"
                        title={t('admGrowthExt.fpResetOrderBtnTitle')}
                        aria-label={t('admGrowthExt.fpResetOrderBtnTitle')}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Offer Reset Audit Logs Table */}
      {resetLogs.length > 0 && (
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4 shadow-sm">
          <div className="flex items-center gap-2 pb-3 border-b border-border">
            <ShieldCheck className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-bold text-foreground">
              {t('admGrowthExt.fpAuditTitle', { count: resetLogs.length })}
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-muted-foreground font-semibold">
                  <th className="w-[18%] py-2 px-3">{t('admGrowthExt.fpColTime')}</th>
                  <th className="w-[14%] py-2 px-3">{t('admGrowthExt.fpAuditColAdmin')}</th>
                  <th className="w-[22%] py-2 px-3">{t('admGrowthExt.fpAuditColMember')}</th>
                  <th className="w-[22%] py-2 px-3">{t('admGrowthExt.fpColPackage')}</th>
                  <th className="w-[24%] py-2 px-3">{t('admGrowthExt.fpAuditColReason')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {resetLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                    <td className="py-2 px-3 text-muted-foreground font-mono truncate" title={formatFullDateTime(log.reset_at, language)}>
                      {formatFullDateTime(log.reset_at, language)}
                    </td>
                    <td className="py-2 px-3 font-semibold text-foreground truncate" title={log.admin_username}>
                      {log.admin_username}
                    </td>
                    <td className="py-2 px-3 font-mono text-secondary truncate" title={log.member_email || log.member_id}>
                      {log.member_email || log.member_id}
                    </td>
                    <td className="py-2 px-3 text-foreground font-medium truncate" title={log.product_title || log.product_id}>
                      {log.product_title || log.product_id}
                    </td>
                    <td className="py-2 px-3 text-muted-foreground truncate" title={log.reason}>
                      {log.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Reset Offer Modal */}
      {isResetModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-bold text-foreground">{t('admGrowthExt.fpModalTitle')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsResetModalOpen(false)}
                className="text-muted-foreground hover:text-foreground text-xs p-1"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitResetOffer} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.fpModalEmailLabel')}</label>
                <input
                  type="text"
                  required
                  value={resetTargetEmail}
                  onChange={(e) => setResetTargetEmail(e.target.value)}
                  placeholder={t('admGrowthExt.fpModalEmailPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border text-foreground text-xs font-mono focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.fpModalProductLabel')}</label>
                <input
                  type="text"
                  required
                  value={resetTargetProductId}
                  onChange={(e) => setResetTargetProductId(e.target.value)}
                  placeholder={t('admGrowthExt.fpModalProductPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border text-foreground text-xs font-mono focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.fpModalReasonLabel')}</label>
                <textarea
                  rows={2}
                  required
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  placeholder={t('admGrowthExt.fpModalReasonPlaceholder')}
                  className="w-full p-2.5 rounded-xl bg-background border border-border text-foreground text-xs focus:outline-none focus:border-rose-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsResetModalOpen(false)}
                  disabled={isResetting}
                  className="px-3.5 py-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground text-xs font-semibold cursor-pointer"
                >
                  {t('admGrowthExt.fpCancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold shadow-lg shadow-rose-500/20 cursor-pointer disabled:opacity-50"
                >
                  {isResetting ? t('admGrowthExt.fpSubmittingBtn') : t('admGrowthExt.fpConfirmResetBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
