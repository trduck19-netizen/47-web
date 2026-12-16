import React, { useCallback, useEffect, useState } from 'react';
import {
  Sparkles,
  RefreshCw,
  Save,
  CheckCircle2,
  XCircle,
  Bot,
  Gavel,
  Gift,
  Ticket,
  Globe,
  ShieldAlert,
  RotateCcw,
  Coins,
  TrendingUp,
  Trash2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import {
  getAdminSponsoredAuthHeaders,
  type SponsoredModerationMode,
  type SponsoredSaleMode,
  type SponsoredZoneId,
} from '../../services/sponsoredService';

interface SponsoredSlotsModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

type AdminSubTab = 'overview' | 'campaigns' | 'auctions' | 'growth';

export const SponsoredSlotsModule: React.FC<SponsoredSlotsModuleProps> = ({ onShowToast }) => {
  const { t } = useLanguage();
  const { brand, platformWalletEnabled } = useBrand();
  const unit = brand.coreUnitName || 'Core';

  const [subTab, setSubTab] = useState<AdminSubTab>('overview');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string>('');
  const [data, setData] = useState<any>(null);
  const [cfgForm, setCfgForm] = useState<any>(null);
  const [zoneDrafts, setZoneDrafts] = useState<Record<string, any>>({});

  // Allowlist form
  const [newDomain, setNewDomain] = useState('');
  const [newDomainStatus, setNewDomainStatus] = useState<'ALLOWED' | 'BLOCKED'>('ALLOWED');
  const [newDomainNote, setNewDomainNote] = useState('');

  // 2-Click Free Grant form
  const [grantSellerId, setGrantSellerId] = useState('');
  const [grantZoneId, setGrantZoneId] = useState<SponsoredZoneId>('FEATURED_STORES_STRIP');
  const [grantDays, setGrantDays] = useState(3);
  const [grantNote, setGrantNote] = useState('');

  // Ad Voucher form
  const [vCode, setVCode] = useState('');
  const [vPct, setVPct] = useState(20);
  const [vMaxDisc, setVMaxDisc] = useState(100000);
  const [vMaxUses, setVMaxUses] = useState(50);
  const [vGroup, setVGroup] = useState<'ALL' | 'INTERNAL_SHOP' | 'EXTERNAL_PARTNER'>('ALL');

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/sponsored/overview?_t=${Date.now()}`, {
        headers: getAdminSponsoredAuthHeaders(),
        cache: 'no-store',
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.loadError'), json?.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setData(json);
      setCfgForm(json.config);
      const drafts: Record<string, any> = {};
      for (const z of json.zones || []) {
        drafts[z.zone_id] = { ...z };
      }
      setZoneDrafts(drafts);
      if (!grantSellerId && Array.isArray(json.sellers) && json.sellers.length > 0) {
        setGrantSellerId(json.sellers[0].id);
      }
    } catch (err: any) {
      onShowToast(t('sponsored.admin.loadError'), err?.message || 'Network error', 'error');
    } finally {
      setLoading(false);
    }
  }, [onShowToast, t, grantSellerId]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleSaveConfig = async () => {
    if (!cfgForm) return;
    setBusyId('config');
    try {
      const res = await fetch('/api/admin/sponsored/config', {
        method: 'PUT',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify(cfgForm),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        onShowToast(t('sponsored.admin.configSaved'), '', 'success');
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleSaveZone = async (zoneId: string) => {
    const draft = zoneDrafts[zoneId];
    if (!draft) return;
    setBusyId(`zone_${zoneId}`);
    try {
      const res = await fetch(`/api/admin/sponsored/zones/${encodeURIComponent(zoneId)}`, {
        method: 'PUT',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify({
          enabled: Boolean(draft.enabled),
          sale_mode: draft.sale_mode,
          max_slots: Number(draft.max_slots),
          max_slots_per_advertiser: Number(draft.max_slots_per_advertiser),
          base_daily_core: Number(draft.base_daily_core),
          auction_floor_core: Number(draft.auction_floor_core),
          min_bid_step_core: Number(draft.min_bid_step_core),
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        onShowToast(t('sponsored.admin.zoneSaved'), zoneId, 'success');
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleCampaignAction = async (
    campId: string,
    endpoint: 'review' | 'ai-review' | 'cancel-prorata' | 'forfeit',
    payload: Record<string, any> = {}
  ) => {
    setBusyId(`${endpoint}_${campId}`);
    try {
      const res = await fetch(`/api/admin/sponsored/campaigns/${encodeURIComponent(campId)}/${endpoint}`, {
        method: 'POST',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        onShowToast(t('sponsored.admin.actionSuccess'), json?.assessment?.reviewNote || '', 'success');
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleSettleAuctions = async () => {
    setBusyId('settle');
    try {
      const res = await fetch('/api/admin/sponsored/auctions/settle', {
        method: 'POST',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify({}),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        const s = json.settlement || {};
        onShowToast(
          t('sponsored.admin.settleSuccess'),
          `${s.auction_date || ''}: ${s.winners || 0} win / ${s.refunded_outbid || 0} refund`,
          'success'
        );
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleSaveAllowlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDomain.trim()) return;
    setBusyId('allowlist');
    try {
      const res = await fetch('/api/admin/sponsored/allowlist', {
        method: 'POST',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify({
          domain: newDomain.trim(),
          status: newDomainStatus,
          note: newDomainNote.trim(),
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        setNewDomain('');
        setNewDomainNote('');
        onShowToast(t('sponsored.admin.actionSuccess'), json.domain, 'success');
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteAllowlist = async (domain: string) => {
    setBusyId(`del_dom_${domain}`);
    try {
      await fetch(`/api/admin/sponsored/allowlist/${encodeURIComponent(domain)}`, {
        method: 'DELETE',
        headers: getAdminSponsoredAuthHeaders(),
      });
      await fetchOverview();
    } finally {
      setBusyId('');
    }
  };

  const handleGrantFree = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantSellerId) return;
    setBusyId('grant');
    try {
      const res = await fetch('/api/admin/sponsored/grant-free', {
        method: 'POST',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify({
          advertiser_type: 'INTERNAL_SHOP',
          seller_id: grantSellerId,
          zone_id: grantZoneId,
          duration_days: grantDays,
          note: grantNote.trim(),
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        setGrantNote('');
        onShowToast(t('sponsored.admin.grantSuccess'), json.campaign?.id || '', 'success');
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vCode.trim()) return;
    setBusyId('voucher');
    try {
      const res = await fetch('/api/admin/sponsored/vouchers', {
        method: 'POST',
        headers: getAdminSponsoredAuthHeaders(),
        body: JSON.stringify({
          code: vCode.trim(),
          discount_pct: vPct,
          max_discount_core: vMaxDisc,
          max_uses: vMaxUses,
          allowed_advertiser_type: vGroup,
        }),
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        onShowToast(t('sponsored.admin.actionError'), json?.error || `HTTP ${res.status}`, 'error');
      } else {
        setVCode('');
        onShowToast(t('sponsored.admin.voucherSaved'), json.code, 'success');
        await fetchOverview();
      }
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteVoucher = async (code: string) => {
    setBusyId(`del_v_${code}`);
    try {
      await fetch(`/api/admin/sponsored/vouchers/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        headers: getAdminSponsoredAuthHeaders(),
      });
      await fetchOverview();
    } finally {
      setBusyId('');
    }
  };

  const kpi = data?.kpi || {};
  const campaigns: any[] = data?.campaigns || [];
  const bids: any[] = data?.bids || [];
  const allowlist: any[] = data?.allowlist || [];
  const vouchers: any[] = data?.vouchers || [];
  const sellers: any[] = data?.sellers || [];

  return (
    <div className="space-y-4 max-w-full overflow-x-clip">
      {!platformWalletEnabled && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
          <span>{t('pw.adminBannerOff')}</span>
        </div>
      )}
      {/* Header + Sub-Tab Navigation */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#ee4d2d] to-amber-500 text-white flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {t('sponsored.admin.title')}
            </h3>
            <p className="m-0 text-xs text-slate-500 dark:text-slate-400 truncate">
              {t('sponsored.admin.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'overview', label: t('sponsored.admin.tabOverview') },
              {
                id: 'campaigns',
                label: `${t('sponsored.admin.tabCampaigns')} (${kpi.pending_count || 0})`,
              },
              { id: 'auctions', label: t('sponsored.admin.tabAuctions') },
              { id: 'growth', label: t('sponsored.admin.tabGrowth') },
            ] as Array<{ id: AdminSubTab; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                subTab === tab.id
                  ? 'bg-[#ee4d2d] text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
          <button
            type="button"
            onClick={fetchOverview}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('sponsored.admin.refreshBtn')}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
            <Coins className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            <span>{t('sponsored.admin.kpiToday')}</span>
          </div>
          <div className="text-lg font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {Number(kpi.rev_today_core || 0).toLocaleString('vi-VN')} {unit}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            <span>{t('sponsored.admin.kpi7d30d')}</span>
          </div>
          <div className="text-sm font-black text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {Number(kpi.rev_7d_core || 0).toLocaleString('vi-VN')} / {Number(kpi.rev_30d_core || 0).toLocaleString('vi-VN')} {unit}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-bold text-slate-500">{t('sponsored.admin.kpiActivePending')}</div>
          <div className="text-lg font-black text-slate-900 dark:text-white mt-1 tabular-nums">
            {kpi.active_count || 0} <span className="text-xs font-bold text-amber-600">/ {kpi.pending_count || 0}</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
          <div className="text-[11px] font-bold text-slate-500">{t('sponsored.admin.kpiPerf')}</div>
          <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 mt-1.5 tabular-nums">
            {kpi.total_impressions || 0} / {kpi.total_clicks || 0} / {kpi.total_orders || 0}
          </div>
        </div>
      </div>

      {/* TAB 1: OVERVIEW, ZONES PRICING & MASTER SWITCHES */}
      {subTab === 'overview' && cfgForm && (
        <div className="space-y-4">
          {/* Master Controls */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <h4 className="m-0 text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                {t('sponsored.admin.masterSwitchesTitle')}
              </h4>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={busyId === 'config'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sponsored.admin.saveConfigBtn')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfgForm.enabled)}
                  onChange={(e) => setCfgForm((p: any) => ({ ...p, enabled: e.target.checked }))}
                />
                <span className="font-bold text-slate-800 dark:text-slate-100">{t('sponsored.admin.switchSystemEnabled')}</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfgForm.allow_seller_revenue_wallet)}
                  onChange={(e) => setCfgForm((p: any) => ({ ...p, allow_seller_revenue_wallet: e.target.checked }))}
                />
                <span className="font-bold text-slate-800 dark:text-slate-100">{t('sponsored.admin.switchSellerRevenueWallet')}</span>
              </label>

              <label className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(cfgForm.allow_trial_sellers)}
                  onChange={(e) => setCfgForm((p: any) => ({ ...p, allow_trial_sellers: e.target.checked }))}
                />
                <span className="font-bold text-slate-800 dark:text-slate-100">{t('sponsored.admin.switchAllowTrial')}</span>
              </label>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {t('sponsored.admin.internalModModeLabel')}
                </label>
                <select
                  value={cfgForm.internal_moderation_mode}
                  onChange={(e) =>
                    setCfgForm((p: any) => ({ ...p, internal_moderation_mode: e.target.value as SponsoredModerationMode }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="AI_AUTO">{t('sponsored.admin.modAiAuto')}</option>
                  <option value="HYBRID">{t('sponsored.admin.modHybrid')}</option>
                  <option value="MANUAL_ONLY">{t('sponsored.admin.modManual')}</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {t('sponsored.admin.externalModModeLabel')}
                </label>
                <select
                  value={cfgForm.external_moderation_mode}
                  onChange={(e) =>
                    setCfgForm((p: any) => ({ ...p, external_moderation_mode: e.target.value as SponsoredModerationMode }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="HYBRID">{t('sponsored.admin.modHybrid')}</option>
                  <option value="AI_AUTO">{t('sponsored.admin.modAiAuto')}</option>
                  <option value="MANUAL_ONLY">{t('sponsored.admin.modManual')}</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {t('sponsored.admin.minRepScoreLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={cfgForm.min_seller_reputation_score}
                    onChange={(e) =>
                      setCfgForm((p: any) => ({ ...p, min_seller_reputation_score: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {t('sponsored.admin.cutoffLabel')}
                  </label>
                  <input
                    type="text"
                    value={cfgForm.auction_cutoff_hhmm_vn}
                    onChange={(e) => setCfgForm((p: any) => ({ ...p, auction_cutoff_hhmm_vn: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono font-bold"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3-Zone Configuration Table (Rule 9: table-fixed w-full = 100%) */}
          <div
            tabIndex={0}
            role="region"
            aria-label={t('sponsored.admin.zonesTableTitle')}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
          >
            <h4 className="m-0 text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
              {t('sponsored.admin.zonesTableTitle')}
            </h4>
            <table className="table-fixed w-full text-left text-xs border-collapse">
              <caption className="sr-only">{t('sponsored.admin.zonesTableTitle')}</caption>
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10.5px] uppercase text-slate-500">
                <tr>
                  <th className="w-[24%] px-2 py-2 font-bold">{t('sponsored.admin.colZone')}</th>
                  <th className="w-[18%] px-2 py-2 font-bold">{t('sponsored.admin.colSaleMode')}</th>
                  <th className="w-[12%] px-2 py-2 font-bold">{t('sponsored.admin.colSlots')}</th>
                  <th className="w-[16%] px-2 py-2 font-bold">{t('sponsored.admin.colDailyCore')}</th>
                  <th className="w-[16%] px-2 py-2 font-bold">{t('sponsored.admin.colFloorCore')}</th>
                  <th className="w-[14%] px-2 py-2 font-bold text-right">{t('sponsored.admin.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {Object.values(zoneDrafts).map((z: any) => (
                  <tr key={z.zone_id}>
                    <td className="px-2 py-2.5">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(z.enabled)}
                          onChange={(e) =>
                            setZoneDrafts((prev) => ({
                              ...prev,
                              [z.zone_id]: { ...z, enabled: e.target.checked },
                            }))
                          }
                        />
                        <span className="font-bold text-slate-900 dark:text-white truncate" title={z.name_vi}>
                          {z.zone_id}
                        </span>
                      </label>
                    </td>
                    <td className="px-2 py-2.5">
                      <select
                        value={z.sale_mode}
                        onChange={(e) =>
                          setZoneDrafts((prev) => ({
                            ...prev,
                            [z.zone_id]: { ...z, sale_mode: e.target.value as SponsoredSaleMode },
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-1 text-[11px]"
                      >
                        <option value="HYBRID_BOTH">{t('sponsored.admin.saleHybrid')}</option>
                        <option value="FIXED_ONLY">{t('sponsored.admin.saleFixed')}</option>
                        <option value="AUCTION_ONLY">{t('sponsored.admin.saleAuction')}</option>
                      </select>
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={z.max_slots}
                        onChange={(e) =>
                          setZoneDrafts((prev) => ({
                            ...prev,
                            [z.zone_id]: { ...z, max_slots: Number(e.target.value) },
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-mono"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        type="number"
                        step={5000}
                        min={1000}
                        value={z.base_daily_core}
                        onChange={(e) =>
                          setZoneDrafts((prev) => ({
                            ...prev,
                            [z.zone_id]: { ...z, base_daily_core: Number(e.target.value) },
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-mono"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        type="number"
                        step={5000}
                        min={1000}
                        value={z.auction_floor_core}
                        onChange={(e) =>
                          setZoneDrafts((prev) => ({
                            ...prev,
                            [z.zone_id]: { ...z, auction_floor_core: Number(e.target.value) },
                          }))
                        }
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[11px] font-mono"
                      />
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleSaveZone(z.zone_id)}
                        disabled={busyId === `zone_${z.zone_id}`}
                        className="px-2.5 py-1 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-bold cursor-pointer"
                      >
                        {t('sponsored.admin.saveZoneBtn')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CAMPAIGN MODERATION & ACTIVE MANAGEMENT */}
      {subTab === 'campaigns' && (
        <div
          tabIndex={0}
          role="region"
          aria-label={t('sponsored.admin.tabCampaigns')}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <table className="table-fixed w-full text-left text-xs border-collapse">
            <caption className="sr-only">{t('sponsored.admin.tabCampaigns')}</caption>
            <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10.5px] uppercase text-slate-500">
              <tr>
                <th className="w-[26%] px-2 py-2 font-bold">{t('sponsored.admin.colCampaign')}</th>
                <th className="w-[15%] px-2 py-2 font-bold">{t('sponsored.admin.colZone')}</th>
                <th className="w-[15%] px-2 py-2 font-bold">{t('sponsored.admin.colFinance')}</th>
                <th className="w-[16%] px-2 py-2 font-bold">{t('sponsored.admin.colStatusAi')}</th>
                <th className="w-[28%] px-2 py-2 font-bold text-right">{t('sponsored.admin.colAction')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {campaigns.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    {t('sponsored.admin.emptyCampaigns')}
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-2 py-2.5 min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white truncate" title={c.ext_title_vi || c.product_title || c.seller_name}>
                        {c.ext_title_vi || c.product_title || c.seller_name || c.id}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {c.advertiser_type === 'EXTERNAL_PARTNER' ? c.ext_domain : c.seller_name || c.owner_email}
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="font-mono text-[10.5px] font-bold truncate" title={c.zone_id}>
                        {c.zone_id}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">{c.purchase_mode}</div>
                    </td>
                    <td className="px-2 py-2.5 tabular-nums">
                      <div className="font-bold text-slate-800 dark:text-slate-100">
                        {Number(c.total_paid_core || 0).toLocaleString('vi-VN')} {unit}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {c.impressions_count}v / {c.clicks_count}c / {c.attributed_orders_count}o
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          c.status === 'ACTIVE'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : c.status === 'FORFEITED_VIOLATION'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {c.status}
                      </span>
                      <div className="text-[10px] text-slate-500 truncate" title={c.ai_review_note}>
                        {c.moderation_status} ({c.ai_safety_score})
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                        {c.moderation_status === 'PENDING_REVIEW' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCampaignAction(c.id, 'review', { decision: 'APPROVE' })}
                              disabled={Boolean(busyId)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              <span>{t('sponsored.admin.approveBtn')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCampaignAction(c.id, 'review', { decision: 'REJECT' })}
                              disabled={Boolean(busyId)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-slate-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" aria-hidden="true" />
                              <span>{t('sponsored.admin.rejectBtn')}</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCampaignAction(c.id, 'ai-review')}
                          disabled={Boolean(busyId)}
                          className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-violet-600 text-white text-[10px] font-bold cursor-pointer"
                        >
                          <Bot className="w-3 h-3" aria-hidden="true" />
                          <span>{t('sponsored.admin.aiReviewBtn')}</span>
                        </button>
                        {(c.status === 'ACTIVE' || c.status === 'SCHEDULED' || c.status === 'PAUSED_OOS') && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleCampaignAction(c.id, 'cancel-prorata')}
                              disabled={Boolean(busyId)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-amber-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              <span>{t('sponsored.admin.prorataBtn')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleCampaignAction(c.id, 'forfeit', {
                                  block_domain: c.advertiser_type === 'EXTERNAL_PARTNER',
                                })
                              }
                              disabled={Boolean(busyId)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                              <span>{t('sponsored.admin.forfeitBtn')}</span>
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: DAILY AUCTIONS & DOMAIN ALLOWLIST */}
      {subTab === 'auctions' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gavel className="w-4 h-4 text-[#ee4d2d]" aria-hidden="true" />
                <h4 className="m-0 text-xs font-extrabold uppercase tracking-wider">
                  {t('sponsored.admin.auctionsTitle')} ({data?.tomorrow_auction_date})
                </h4>
              </div>
              <button
                type="button"
                onClick={handleSettleAuctions}
                disabled={busyId === 'settle'}
                className="px-3 py-1.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold cursor-pointer"
              >
                {t('sponsored.admin.settleNowBtn')}
              </button>
            </div>
            <table className="table-fixed w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10.5px] uppercase text-slate-500">
                <tr>
                  <th className="w-[18%] px-2 py-2 font-bold">{t('sponsored.admin.colDate')}</th>
                  <th className="w-[24%] px-2 py-2 font-bold">{t('sponsored.admin.colZone')}</th>
                  <th className="w-[24%] px-2 py-2 font-bold">{t('sponsored.admin.colAdvertiser')}</th>
                  <th className="w-[18%] px-2 py-2 font-bold">{t('sponsored.admin.colBid')}</th>
                  <th className="w-[16%] px-2 py-2 font-bold text-right">{t('sponsored.admin.colStatusAi')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bids.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                      {t('sponsored.admin.emptyBids')}
                    </td>
                  </tr>
                ) : (
                  bids.map((b) => (
                    <tr key={b.id}>
                      <td className="px-2 py-2 font-mono text-[11px]">{b.auction_date}</td>
                      <td className="px-2 py-2 font-mono text-[10.5px] truncate">{b.zone_id}</td>
                      <td className="px-2 py-2 truncate">{b.seller_name || b.ext_domain || b.ext_title_vi}</td>
                      <td className="px-2 py-2 font-bold tabular-nums">
                        {Number(b.bid_amount_core || 0).toLocaleString('vi-VN')}
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-[10px]">{b.hold_status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 min-w-0">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-500" aria-hidden="true" />
              <h4 className="m-0 text-xs font-extrabold uppercase tracking-wider">
                {t('sponsored.admin.allowlistTitle')}
              </h4>
            </div>
            <form onSubmit={handleSaveAllowlist} className="grid grid-cols-12 gap-2">
              <input
                type="text"
                required
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                placeholder="partner.example.com"
                className="col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
              />
              <select
                value={newDomainStatus}
                onChange={(e) => setNewDomainStatus(e.target.value as 'ALLOWED' | 'BLOCKED')}
                className="col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-1.5 text-xs"
              >
                <option value="ALLOWED">{t('admGrowthExt.spStatusAllowed')}</option>
                <option value="BLOCKED">{t('admGrowthExt.spStatusBlocked')}</option>
              </select>
              <button
                type="submit"
                disabled={busyId === 'allowlist'}
                className="col-span-3 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
              >
                {t('sponsored.admin.addBtn')}
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-64 overflow-y-auto">
              {allowlist.map((d) => (
                <div key={d.domain} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-bold truncate">{d.domain}</div>
                    <div className="text-[10px] text-slate-500 truncate">{d.note || d.approved_by}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        d.status === 'ALLOWED' ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {d.status === 'ALLOWED' ? t('admGrowthExt.spStatusAllowed') : t('admGrowthExt.spStatusBlocked')}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteAllowlist(d.domain)}
                      aria-label={t('sponsored.admin.deleteBtn')}
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: 0-CORE FREE GRANT & AD VOUCHERS */}
      {subTab === 'growth' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <form
            onSubmit={handleGrantFree}
            className="xl:col-span-5 rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-white dark:bg-slate-900 p-4 space-y-3"
          >
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-emerald-600" aria-hidden="true" />
              <h4 className="m-0 text-xs font-extrabold uppercase tracking-wider">
                {t('sponsored.admin.freeGrantTitle')}
              </h4>
            </div>
            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold mb-1">{t('sponsored.admin.grantSellerLabel')}</label>
                <select
                  value={grantSellerId}
                  onChange={(e) => setGrantSellerId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2"
                >
                  {sellers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status} • {s.reputation_score ?? 75})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold mb-1">{t('sponsored.admin.colZone')}</label>
                  <select
                    value={grantZoneId}
                    onChange={(e) => setGrantZoneId(e.target.value as SponsoredZoneId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-2"
                  >
                    <option value="FEATURED_STORES_STRIP">FEATURED_STORES_STRIP</option>
                    <option value="FLASH_SALE_TOP">FLASH_SALE_TOP</option>
                    <option value="CATEGORY_SEARCH_TOP">CATEGORY_SEARCH_TOP</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">{t('sponsored.admin.grantDaysLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={grantDays}
                    onChange={(e) => setGrantDays(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 font-mono font-bold"
                  />
                </div>
              </div>
              <input
                type="text"
                value={grantNote}
                onChange={(e) => setGrantNote(e.target.value)}
                placeholder={t('sponsored.admin.grantNotePlaceholder')}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2"
              />
              <button
                type="submit"
                disabled={!grantSellerId || busyId === 'grant'}
                className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
              >
                {t('sponsored.admin.grantSubmitBtn')}
              </button>
            </div>
          </form>

          <div className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Ticket className="w-4 h-4 text-amber-500" aria-hidden="true" />
              <h4 className="m-0 text-xs font-extrabold uppercase tracking-wider">
                {t('sponsored.admin.vouchersTitle')}
              </h4>
            </div>
            <form onSubmit={handleCreateVoucher} className="grid grid-cols-12 gap-2 text-xs">
              <input
                type="text"
                required
                value={vCode}
                onChange={(e) => setVCode(e.target.value.toUpperCase())}
                placeholder="ADS20"
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 font-mono font-bold uppercase"
              />
              <input
                type="number"
                min={1}
                max={100}
                value={vPct}
                onChange={(e) => setVPct(Number(e.target.value))}
                placeholder="%"
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 font-mono"
              />
              <input
                type="number"
                step={10000}
                value={vMaxDisc}
                onChange={(e) => setVMaxDisc(Number(e.target.value))}
                placeholder="Max"
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 font-mono"
              />
              <input
                type="number"
                min={1}
                max={100000}
                value={vMaxUses}
                onChange={(e) => setVMaxUses(Number(e.target.value))}
                placeholder="Uses"
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 font-mono"
              />
              <select
                value={vGroup}
                onChange={(e) => setVGroup(e.target.value as any)}
                className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-1.5"
              >
                <option value="ALL">ALL</option>
                <option value="INTERNAL_SHOP">INTERNAL_SHOP</option>
                <option value="EXTERNAL_PARTNER">EXTERNAL_PARTNER</option>
              </select>
              <button
                type="submit"
                disabled={busyId === 'voucher'}
                className="col-span-2 rounded-lg bg-amber-500 text-slate-950 font-extrabold cursor-pointer"
              >
                {t('sponsored.admin.addBtn')}
              </button>
            </form>
            <table className="table-fixed w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10.5px] uppercase text-slate-500">
                <tr>
                  <th className="w-[24%] px-2 py-2 font-bold">{t('admGrowthExt.spColCode')}</th>
                  <th className="w-[18%] px-2 py-2 font-bold">{t('admGrowthExt.spColDiscountMax')}</th>
                  <th className="w-[24%] px-2 py-2 font-bold">{t('sponsored.admin.colAdvertiser')}</th>
                  <th className="w-[20%] px-2 py-2 font-bold">{t('sponsored.admin.colUsage')}</th>
                  <th className="w-[14%] px-2 py-2 font-bold text-right">{t('sponsored.admin.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {vouchers.map((v) => (
                  <tr key={v.code}>
                    <td className="px-2 py-2 font-mono font-bold text-amber-700 dark:text-amber-300">{v.code}</td>
                    <td className="px-2 py-2 tabular-nums">
                      -{v.discount_pct}% ({Number(v.max_discount_core || 0).toLocaleString('vi-VN')})
                    </td>
                    <td className="px-2 py-2 text-[11px] truncate">{v.allowed_advertiser_type}</td>
                    <td className="px-2 py-2 tabular-nums">
                      {v.used_count}/{v.max_uses}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteVoucher(v.code)}
                        aria-label={t('sponsored.admin.deleteBtn')}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
