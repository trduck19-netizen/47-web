import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { appConfirm, appPrompt } from '../../utils/appDialog';
import {
  Ticket,
  Search,
  Plus,
  Edit,
  Trash2,
  CheckCircle2,
  X,
  Zap,
  RefreshCw,
  Power,
  Layers,
  Store,
  ShieldCheck,
  Clock,
  Star,
  XCircle,
  Ban,
  Sliders,
} from 'lucide-react';
import {
  voucherService,
  VoucherItem,
  DiscountType,
  VoucherScope,
  VoucherPolicySettings,
  getVoucherAuthHeaders,
} from '../../services/voucherService';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { useModalEscape } from '../../hooks/useModalEscape';

interface VouchersModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const VouchersModule: React.FC<VouchersModuleProps> = ({ onShowToast }) => {
  const { t, language, formatCurrency } = useLanguage();
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Phase 2 Sub-tabs + Shop Vouchers Moderation & Policy State
  const [activeSubTab, setActiveSubTab] = useState<'platform' | 'shop' | 'policy'>('platform');
  const [shopVouchers, setShopVouchers] = useState<any[]>([]);
  const [loadingShop, setLoadingShop] = useState(false);
  const [shopModFilter, setShopModFilter] = useState<string>('ALL');
  const [shopSearchQuery, setShopSearchQuery] = useState('');
  const [policyForm, setPolicyForm] = useState<VoucherPolicySettings>({
    max_active_per_shop: 10,
    max_percent_discount: 80,
    allow_platform_shop_stacking: true,
  });
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [editingVoucher, setEditingVoucher] = useState<VoucherItem | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useModalEscape(isModalOpen, () => {
    if (!saving) setIsModalOpen(false);
  });
  const [formData, setFormData] = useState<Partial<VoucherItem>>({
    code: '',
    title: '',
    description: '',
    voucherType: 'platform',
    discountType: 'fixed',
    discountValue: 20000,
    maxDiscount: undefined,
    minOrderValue: 0,
    scopeType: 'digital_only',
    totalUsage: 500,
    perUserLimit: 1,
    isActive: true,
    badgeText: '',
    startDate: '',
    endDate: '',
  });

  const loadShopModeration = useCallback(async () => {
    setLoadingShop(true);
    try {
      const res = await fetch('/api/admin/seller-vouchers', {
        headers: getVoucherAuthHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setShopVouchers(Array.isArray(data.vouchers) ? data.vouchers : []);
        if (data.policy) {
          setPolicyForm({
            max_active_per_shop: Number(data.policy.max_active_per_shop) || 10,
            max_percent_discount: Number(data.policy.max_percent_discount) || 80,
            allow_platform_shop_stacking: Boolean(data.policy.allow_platform_shop_stacking ?? true),
          });
        }
      }
    } catch {}
    setLoadingShop(false);
  }, []);

  const loadData = useCallback(async (showNotify = false) => {
    setLoading(true);
    try {
      const [list] = await Promise.all([
        voucherService.fetchVouchersFromApi({ activeOnly: false }),
        loadShopModeration(),
      ]);
      setVouchers(list);
      if (showNotify && onShowToast) {
        onShowToast(t('adminVouchers.toastLoaded'), '', 'info');
      }
    } finally {
      setLoading(false);
    }
  }, [onShowToast, t, loadShopModeration]);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const stats = useMemo(() => {
    return {
      total: vouchers.length,
      digital: vouchers.filter((v) => v.scopeType === 'digital_only').length,
      allGoods: vouchers.filter((v) => v.scopeType === 'all').length,
      active: vouchers.filter((v) => v.isActive).length,
    };
  }, [vouchers]);

  const filteredList = useMemo(() => {
    return vouchers.filter((item) => {
      if (scopeFilter !== 'all' && item.scopeType !== scopeFilter) return false;
      if (statusFilter === 'active' && !item.isActive) return false;
      if (statusFilter === 'inactive' && item.isActive) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.code.toLowerCase().includes(q) ||
          item.title.toLowerCase().includes(q) ||
          (item.description || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [vouchers, scopeFilter, statusFilter, searchQuery]);

  const shopStats = useMemo(() => {
    return {
      pending: shopVouchers.filter((v) => String(v.admin_status || 'PENDING').toUpperCase() === 'PENDING').length,
      approved: shopVouchers.filter((v) => String(v.admin_status || '').toUpperCase() === 'APPROVED').length,
      featured: shopVouchers.filter((v) => Number(v.is_featured_on_mall || 0) === 1).length,
    };
  }, [shopVouchers]);

  const filteredShopVouchers = useMemo(() => {
    return shopVouchers.filter((sv) => {
      const mod = String(sv.admin_status || 'PENDING').toUpperCase();
      if (shopModFilter !== 'ALL' && mod !== shopModFilter) return false;
      if (shopSearchQuery.trim()) {
        const q = shopSearchQuery.toLowerCase();
        return (
          String(sv.code || '').toLowerCase().includes(q) ||
          String(sv.title || '').toLowerCase().includes(q) ||
          String(sv.seller_name || '').toLowerCase().includes(q) ||
          String(sv.seller_slug || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [shopVouchers, shopModFilter, shopSearchQuery]);

  const handleModerateShopVoucher = async (
    sv: any,
    action: 'APPROVE' | 'APPROVE_AND_FEATURE' | 'TOGGLE_FEATURE' | 'REJECT' | 'SUSPEND'
  ) => {
    let adminNote = '';
    if (action === 'REJECT') {
      const entered = await appPrompt(t('adminVouchers.notePromptReject', { code: sv.code }), sv.admin_note || '');
      if (entered === null) return;
      adminNote = entered.trim();
      if (adminNote.length < 4) {
        if (onShowToast) onShowToast(t('adminVouchers.notePromptReject', { code: sv.code }), '', 'warning');
        return;
      }
    } else if (action === 'SUSPEND') {
      const entered = await appPrompt(t('adminVouchers.notePromptSuspend', { code: sv.code }), sv.admin_note || '');
      if (entered === null) return;
      adminNote = entered.trim();
      if (adminNote.length < 4) {
        if (onShowToast) onShowToast(t('adminVouchers.notePromptSuspend', { code: sv.code }), '', 'warning');
        return;
      }
    }

    const res = await fetch(`/api/admin/seller-vouchers/${encodeURIComponent(sv.id)}`, {
      method: 'PATCH',
      headers: getVoucherAuthHeaders(),
      body: JSON.stringify({
        action,
        admin_note: adminNote || undefined,
        is_featured_on_mall: action === 'TOGGLE_FEATURE' ? !sv.is_featured_on_mall : undefined,
      }),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      if (onShowToast) onShowToast(data?.error || t('adminVouchers.toastSaveError'), '', 'error');
      return;
    }
    await loadShopModeration();
    if (onShowToast) {
      if (action === 'APPROVE' || action === 'APPROVE_AND_FEATURE') {
        onShowToast(t('adminVouchers.toastModApproved', { code: sv.code }), '', 'success');
      } else if (action === 'REJECT') {
        onShowToast(t('adminVouchers.toastModRejected', { code: sv.code }), '', 'info');
      } else if (action === 'SUSPEND') {
        onShowToast(t('adminVouchers.toastModSuspended', { code: sv.code }), '', 'warning');
      } else {
        onShowToast(t('adminVouchers.toastFeatureToggled', { code: sv.code }), '', 'info');
      }
    }
  };

  const handleDeleteShopVoucher = async (sv: any) => {
    if (!(await appConfirm(t('adminVouchers.confirmDeleteShop', { code: sv.code }), { tone: 'danger' }))) return;
    const res = await fetch(`/api/admin/seller-vouchers/${encodeURIComponent(sv.id)}`, {
      method: 'DELETE',
      headers: getVoucherAuthHeaders(),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      if (onShowToast) onShowToast(data?.error || t('adminVouchers.toastSaveError'), '', 'error');
      return;
    }
    await loadShopModeration();
    if (onShowToast) onShowToast(t('adminVouchers.toastShopDeleted', { code: sv.code }), '', 'success');
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const res = await fetch('/api/admin/seller-vouchers', {
        method: 'PUT',
        headers: getVoucherAuthHeaders(),
        body: JSON.stringify(policyForm),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        if (onShowToast) onShowToast(data?.error || t('adminVouchers.toastSaveError'), '', 'error');
        return;
      }
      if (data.policy) setPolicyForm(data.policy);
      if (onShowToast) onShowToast(t('adminVouchers.policySavedToast'), '', 'success');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleOpenCreate = () => {
    let codeSuffix = 'DIGI01';
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const randBytes = new Uint8Array(3);
      crypto.getRandomValues(randBytes);
      codeSuffix = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    }

    setEditingVoucher(null);
    setFormData({
      code: `SAN${codeSuffix}`,
      title: '',
      description: '',
      voucherType: 'platform',
      discountType: 'fixed',
      discountValue: 10000,
      maxDiscount: undefined,
      minOrderValue: 50000,
      scopeType: 'digital_only',
      totalUsage: 500,
      perUserLimit: 1,
      isActive: true,
      badgeText: t('adminVouchers.badgePlatform'),
      startDate: '',
      endDate: '',
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (v: VoucherItem) => {
    setEditingVoucher(v);
    setFormData({
      ...v,
      startDate: v.startDate ? v.startDate.slice(0, 10) : '',
      endDate: v.endDate ? v.endDate.slice(0, 10) : '',
    });
    setIsModalOpen(true);
  };

  const handleSaveVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.code?.trim() || !formData.title?.trim()) {
      if (onShowToast) onShowToast(t('adminVouchers.toastSaveError'), '', 'warning');
      return;
    }

    setSaving(true);
    try {
      const res = await voucherService.savePlatformVoucherToD1({
        ...formData,
        id: editingVoucher?.id,
        code: formData.code.trim().toUpperCase(),
        title: formData.title.trim(),
      });
      if (!res.success) {
        if (onShowToast) onShowToast(res.message || t('adminVouchers.toastSaveError'), '', 'error');
        return;
      }
      setVouchers(voucherService.getAll());
      setIsModalOpen(false);
      if (onShowToast) {
        onShowToast(editingVoucher ? t('adminVouchers.toastUpdated') : t('adminVouchers.toastCreated'), '', 'success');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (v: VoucherItem) => {
    const res = await voucherService.togglePlatformVoucherInD1(v.id);
    if (!res.success) {
      if (onShowToast) onShowToast(res.message || t('adminVouchers.toastSaveError'), '', 'error');
      return;
    }
    setVouchers(voucherService.getAll());
    if (onShowToast) {
      onShowToast(
        res.isActive
          ? t('adminVouchers.toastToggledOn', { code: v.code })
          : t('adminVouchers.toastToggledOff', { code: v.code }),
        '',
        'info'
      );
    }
  };

  const handleDelete = async (v: VoucherItem) => {
    if (!(await appConfirm(t('adminVouchers.confirmDelete', { code: v.code }), { tone: 'danger' }))) return;
    const res = await voucherService.deletePlatformVoucherInD1(v.id);
    if (!res.success) {
      if (onShowToast) onShowToast(res.message || t('adminVouchers.toastSaveError'), '', 'error');
      return;
    }
    setVouchers(voucherService.getAll());
    if (onShowToast) onShowToast(res.message || t('adminVouchers.toastUpdated'), '', 'success');
  };

  const getScopeLabel = (scope: VoucherScope) => {
    switch (scope) {
      case 'digital_only':
        return t('adminVouchers.scopeDigital');
      case 'all':
        return t('adminVouchers.scopeAll');
      case 'physical_only':
        return t('adminVouchers.scopePhysical');
      case 'category':
        return t('adminVouchers.scopeCategory');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-orange-500/10 text-[#ee4d2d]">
              <Ticket className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                <span>{t('adminVouchers.headerTitle')}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {t('adminVouchers.headerBadge')}
                </span>
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t('adminVouchers.headerSubtitle')}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadData(true)}
            className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('adminVouchers.refreshBtn')}</span>
          </button>
          <button
            type="button"
            onClick={handleOpenCreate}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-[#ee4d2d] hover:opacity-95 text-white text-xs font-bold transition-all shadow-md shadow-orange-500/20 flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('adminVouchers.createBtn')}</span>
          </button>
        </div>
      </div>

      {/* Interactive 3-Tab Switcher (Platform / Shop Moderation / Policy) */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 flex-wrap">
        <button
          type="button"
          onClick={() => setActiveSubTab('platform')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
            activeSubTab === 'platform'
              ? 'bg-[#ee4d2d]/15 text-[#ee4d2d] border-[#ee4d2d]/30'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-neutral-200'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          <span>{t('adminVouchers.subTabPlatform')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('shop')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
            activeSubTab === 'shop'
              ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-neutral-200'
          }`}
        >
          <Store className="w-3.5 h-3.5" />
          <span>{t('adminVouchers.subTabShopModeration')}</span>
          {shopStats.pending > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-neutral-950 text-[10px] font-black leading-none">
              {shopStats.pending}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('policy')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
            activeSubTab === 'policy'
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800 hover:text-neutral-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>{t('adminVouchers.subTabPolicySettings')}</span>
        </button>
      </div>

      {activeSubTab === 'platform' && (
        <>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">{t('adminVouchers.statTotal')}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
            <Ticket className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-violet-600 dark:text-violet-400 uppercase tracking-wider">{t('adminVouchers.statDigital')}</div>
            <div className="text-xl font-black text-violet-600 dark:text-violet-400 mt-0.5">{stats.digital}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 uppercase tracking-wider">{t('adminVouchers.statAll')}</div>
            <div className="text-xl font-black text-orange-600 dark:text-orange-400 mt-0.5">{stats.allGoods}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center">
            <Layers className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{t('adminVouchers.statActive')}</div>
            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.active}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('adminVouchers.searchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 outline-none focus:border-[#ee4d2d]"
            />
          </div>

          <select
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-[#ee4d2d]"
          >
            <option value="all">{t('adminVouchers.filterScopeAll')}</option>
            <option value="digital_only">{t('adminVouchers.filterScopeDigital')}</option>
            <option value="all_goods">{t('adminVouchers.filterScopeAllGoods')}</option>
            <option value="physical_only">{t('adminVouchers.filterScopePhysical')}</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-[#ee4d2d]"
          >
            <option value="all">{t('adminVouchers.filterStatusAll')}</option>
            <option value="active">{t('adminVouchers.filterStatusActive')}</option>
            <option value="inactive">{t('adminVouchers.filterStatusInactive')}</option>
          </select>
        </div>

        <div className="text-[11px] text-slate-600 dark:text-slate-400 italic">{t('adminVouchers.preDiscountRuleNote')}</div>
      </div>

      {/* Main Table - 100% SINGLE-SCREEN FIRST (Rule 9 Compliant) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <table className="table-fixed w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-neutral-950/70 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              <th className="w-[28%] px-3 py-3">{t('adminVouchers.colVoucher')}</th>
              <th className="w-[20%] px-3 py-3">{t('adminVouchers.colDiscount')}</th>
              <th className="w-[20%] px-3 py-3">{t('adminVouchers.colCondition')}</th>
              <th className="w-[18%] px-3 py-3">{t('adminVouchers.colUsage')}</th>
              <th className="w-[14%] px-3 py-3 text-right">{t('adminVouchers.colActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800/60 text-xs">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-slate-600 dark:text-slate-400">
                  {t('adminVouchers.loadingText')}
                </td>
              </tr>
            ) : filteredList.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500">
                  {t('adminVouchers.emptyList')}
                </td>
              </tr>
            ) : (
              filteredList.map((item) => (
                <tr key={item.id} className="hover:bg-neutral-800/30 transition-colors">
                  {/* Column 1: Code & Title (28%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-500/10 text-orange-600 dark:text-orange-400 border border-orange-500/20">
                        <Zap className="w-3 h-3" /> {item.badgeText || t('adminVouchers.badgePlatform')}
                      </span>
                    </div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white text-xs tracking-wider truncate" title={item.code}>
                      {item.code}
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 font-semibold truncate text-[11px] mt-0.5" title={item.title}>
                      {item.title}
                    </div>
                    {item.description && (
                      <div className="text-[10px] text-neutral-500 truncate" title={item.description}>
                        {item.description}
                      </div>
                    )}
                  </td>

                  {/* Column 2: Discount (20%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400 truncate">
                      {item.discountType === 'fixed'
                        ? formatCurrency(item.discountValue)
                        : t('adminVouchers.discountPercent', { val: item.discountValue })}
                    </div>
                    {item.discountType === 'percent' && item.maxDiscount && (
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                        {t('adminVouchers.maxCap', { amount: formatCurrency(item.maxDiscount) })}
                      </div>
                    )}
                  </td>

                  {/* Column 3: Conditions (20%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="text-slate-700 dark:text-slate-300 text-xs font-medium truncate">
                      {t('adminVouchers.minOrderLine')}{' '}
                      <strong className="text-slate-900 dark:text-white">{formatCurrency(item.minOrderValue)}</strong>
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                      {getScopeLabel(item.scopeType)} • {t('adminVouchers.perUserLine', { count: item.perUserLimit || 1 })}
                    </div>
                  </td>

                  {/* Column 4: Usage & Expiry (18%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="text-xs text-slate-700 dark:text-slate-300">
                      {t('adminVouchers.usedLabel')}{' '}
                      <strong className="text-orange-600 dark:text-orange-400 font-mono">{item.usedCount}</strong>/{item.totalUsage}
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 mt-1 overflow-hidden">
                      <div
                        className="bg-orange-500 h-full rounded-full transition-all"
                        style={{
                          width: `${item.totalUsage > 0 ? Math.min(100, Math.round((item.usedCount / item.totalUsage) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                    <div className="text-[10px] text-neutral-500 font-mono mt-1 truncate">
                      {item.endDate
                        ? new Date(item.endDate).toLocaleDateString(getStorefrontLocaleTag(language))
                        : t('adminVouchers.noExpiry')}
                    </div>
                  </td>

                  {/* Column 5: Actions (14%) */}
                  <td className="px-3 py-2.5 align-middle text-right">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(item)}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                          item.isActive
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                            : 'bg-slate-100 dark:bg-slate-800 text-neutral-500 border-slate-300 dark:border-slate-700 hover:bg-neutral-700'
                        }`}
                        title={item.isActive ? t('adminVouchers.togglePauseTitle') : t('adminVouchers.toggleEnableTitle')}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 transition-colors cursor-pointer"
                        title={t('adminVouchers.editTitle')}
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-950 text-slate-600 dark:text-slate-400 hover:text-rose-400 border border-slate-300 dark:border-slate-700 transition-colors cursor-pointer"
                        title={t('adminVouchers.deleteTitle')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
        </>
      )}

      {activeSubTab === 'shop' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider">{t('adminVouchers.statPendingMod')}</div>
                <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-0.5">{shopStats.pending}</div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Clock className="w-4 h-4" />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{t('adminVouchers.statApprovedShop')}</div>
                <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{shopStats.approved}</div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <ShieldCheck className="w-4 h-4" />
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 uppercase tracking-wider">{t('adminVouchers.statFeaturedShop')}</div>
                <div className="text-xl font-black text-orange-600 dark:text-orange-400 mt-0.5">{shopStats.featured}</div>
              </div>
              <div className="w-8 h-8 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center">
                <Star className="w-4 h-4" />
              </div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={shopSearchQuery}
                  onChange={(e) => setShopSearchQuery(e.target.value)}
                  placeholder={t('adminVouchers.searchShopPlaceholder')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 outline-none focus:border-indigo-500"
                />
              </div>

              <select
                value={shopModFilter}
                onChange={(e) => setShopModFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-indigo-500"
              >
                <option value="ALL">{t('adminVouchers.filterModAll')}</option>
                <option value="PENDING">{t('adminVouchers.filterModPending')}</option>
                <option value="APPROVED">{t('adminVouchers.filterModApproved')}</option>
                <option value="REJECTED">{t('adminVouchers.filterModRejected')}</option>
                <option value="SUSPENDED">{t('adminVouchers.filterModSuspended')}</option>
              </select>
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 italic">{t('adminVouchers.preDiscountRuleNote')}</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <table className="table-fixed w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-neutral-950/70 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                  <th className="w-[26%] px-3 py-3">{t('adminVouchers.colVoucher')}</th>
                  <th className="w-[18%] px-3 py-3">{t('adminVouchers.colDiscount')}</th>
                  <th className="w-[18%] px-3 py-3">{t('adminVouchers.colUsage')}</th>
                  <th className="w-[16%] px-3 py-3">{t('adminVouchers.colModStatus')}</th>
                  <th className="w-[22%] px-3 py-3 text-right">{t('adminVouchers.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-neutral-800/60 text-xs">
                {loadingShop ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-slate-600 dark:text-slate-400">
                      {t('adminVouchers.loadingText')}
                    </td>
                  </tr>
                ) : filteredShopVouchers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-8 text-center text-neutral-500">
                      {t('adminVouchers.emptyShopList')}
                    </td>
                  </tr>
                ) : (
                  filteredShopVouchers.map((sv) => {
                    const modStatus = String(sv.admin_status || 'PENDING').toUpperCase();
                    const isApproved = modStatus === 'APPROVED';
                    const isFeatured = Number(sv.is_featured_on_mall || 0) === 1;
                    return (
                      <tr key={sv.id} className="hover:bg-neutral-800/30 transition-colors">
                        <td className="px-3 py-2.5 align-middle">
                          <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                              <Store className="w-3 h-3" /> {sv.seller_name || sv.seller_slug}
                            </span>
                            {Number(sv.is_public ?? 1) === 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-600 dark:text-violet-400 text-[10px] font-bold">
                                {t('adminVouchers.isHiddenTag')}
                              </span>
                            )}
                          </div>
                          <div className="font-mono font-bold text-slate-900 dark:text-white text-xs tracking-wider truncate" title={sv.code}>
                            {sv.code}
                          </div>
                          <div className="text-slate-700 dark:text-slate-300 font-semibold truncate text-[11px] mt-0.5" title={sv.title}>
                            {sv.title}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-middle">
                          <div className="font-bold text-sm text-emerald-600 dark:text-emerald-400 truncate">
                            {String(sv.discount_type || '').toUpperCase() === 'PERCENT'
                              ? t('adminVouchers.discountPercent', { val: sv.discount_value })
                              : formatCurrency(sv.discount_value)}
                          </div>
                          {sv.max_discount_core ? (
                            <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                              {t('adminVouchers.maxCap', { amount: formatCurrency(sv.max_discount_core) })}
                            </div>
                          ) : null}
                          <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate">
                            {t('adminVouchers.minOrderLine')} {formatCurrency(sv.min_order_core || 0)}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-middle">
                          <div className="text-xs text-slate-700 dark:text-slate-300">
                            {t('adminVouchers.usedLabel')} <strong className="text-orange-600 dark:text-orange-400 font-mono">{sv.used_count}</strong>/{sv.usage_limit}
                          </div>
                          <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                            {t('adminVouchers.perUserLine', { count: sv.per_user_limit || 1 })}
                            {Number(sv.min_qty || 1) >= 2 ? ` • >=${sv.min_qty}` : ''}
                            {Number(sv.first_shop_order_only || 0) === 1 ? ' • 1st' : ''}
                          </div>
                          <div className="text-[10px] text-neutral-500 font-mono truncate">
                            {sv.expires_at
                              ? new Date(sv.expires_at).toLocaleDateString(getStorefrontLocaleTag(language))
                              : t('adminVouchers.noExpiry')}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-middle">
                          <div className="flex flex-col gap-1 items-start">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                modStatus === 'APPROVED'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : modStatus === 'PENDING'
                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                    : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {modStatus === 'APPROVED'
                                ? t('adminVouchers.modApproved')
                                : modStatus === 'PENDING'
                                  ? t('adminVouchers.modPending')
                                  : modStatus === 'REJECTED'
                                    ? t('adminVouchers.modRejected')
                                    : t('adminVouchers.modSuspended')}
                            </span>
                            {isFeatured && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-500/15 text-orange-600 dark:text-orange-400">
                                <Star className="w-2.5 h-2.5 fill-current" />
                                <span>{t('adminVouchers.featuredPin')}</span>
                              </span>
                            )}
                            {sv.admin_note && (
                              <span className="text-[10px] text-rose-600 dark:text-rose-400 truncate max-w-[140px]" title={sv.admin_note}>
                                {sv.admin_note}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-middle text-right">
                          <div className="flex items-center justify-end gap-1 flex-wrap">
                            {!isApproved && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleModerateShopVoucher(sv, 'APPROVE')}
                                  title={t('adminVouchers.approveBtn')}
                                  className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/25 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>{t('adminVouchers.approveBtn')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleModerateShopVoucher(sv, 'APPROVE_AND_FEATURE')}
                                  title={t('adminVouchers.approveFeatureBtn')}
                                  className="p-1.5 rounded-lg bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/30 hover:bg-orange-500/25 cursor-pointer"
                                >
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {isApproved && (
                              <button
                                type="button"
                                onClick={() => handleModerateShopVoucher(sv, 'TOGGLE_FEATURE')}
                                title={isFeatured ? t('adminVouchers.unfeatureBtn') : t('adminVouchers.featureBtn')}
                                className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                  isFeatured
                                    ? 'bg-orange-500/20 text-orange-600 dark:text-orange-400 border-orange-500/40'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 hover:text-orange-400'
                                }`}
                              >
                                <Star className={`w-3.5 h-3.5 ${isFeatured ? 'fill-current' : ''}`} />
                              </button>
                            )}
                            {modStatus !== 'REJECTED' && (
                              <button
                                type="button"
                                onClick={() => handleModerateShopVoucher(sv, 'REJECT')}
                                title={t('adminVouchers.rejectBtn')}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-950 text-slate-600 dark:text-slate-400 hover:text-rose-400 border border-slate-300 dark:border-slate-700 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {modStatus !== 'SUSPENDED' && (
                              <button
                                type="button"
                                onClick={() => handleModerateShopVoucher(sv, 'SUSPEND')}
                                title={t('adminVouchers.suspendBtn')}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-950 text-slate-600 dark:text-slate-400 hover:text-amber-400 border border-slate-300 dark:border-slate-700 cursor-pointer"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteShopVoucher(sv)}
                              title={t('adminVouchers.deleteTitle')}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-950 text-slate-600 dark:text-slate-400 hover:text-rose-400 border border-slate-300 dark:border-slate-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === 'policy' && (
        <form onSubmit={handleSavePolicy} className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5 max-w-2xl text-xs">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('adminVouchers.policyTitle')}</h3>
            <p className="text-slate-600 dark:text-slate-400 mt-0.5">{t('adminVouchers.policySubtitle')}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                {t('adminVouchers.policyMaxActiveLabel')}
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={policyForm.max_active_per_shop}
                onChange={(e) =>
                  setPolicyForm((prev) => ({ ...prev, max_active_per_shop: Math.max(1, Number(e.target.value) || 1) }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-bold"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
                {t('adminVouchers.policyMaxPercentLabel')}
              </label>
              <input
                type="number"
                min={5}
                max={90}
                value={policyForm.max_percent_discount}
                onChange={(e) =>
                  setPolicyForm((prev) => ({ ...prev, max_percent_discount: Math.max(5, Number(e.target.value) || 5) }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-bold"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={policyForm.allow_platform_shop_stacking}
              onChange={(e) =>
                setPolicyForm((prev) => ({ ...prev, allow_platform_shop_stacking: e.target.checked }))
              }
              className="mt-0.5 accent-[#ee4d2d] w-4 h-4"
            />
            <div>
              <div className="font-bold text-slate-900 dark:text-white">{t('adminVouchers.policyAllowStackLabel')}</div>
              <div className="text-slate-600 dark:text-slate-400 mt-1">{t('adminVouchers.policyAllowStackHint')}</div>
            </div>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingPolicy}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold shadow-md disabled:opacity-50 cursor-pointer"
            >
              {savingPolicy ? t('adminVouchers.savingBtn') : t('adminVouchers.policySaveBtn')}
            </button>
          </div>
        </form>
      )}

      {/* Modal Create / Edit Platform Voucher */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-neutral-950/60">
              <div className="flex items-center gap-2">
                <Ticket className="w-5 h-5 text-[#ee4d2d]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {editingVoucher
                    ? t('adminVouchers.modalEditTitle', { code: editingVoucher.code })
                    : t('adminVouchers.modalCreateTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-white rounded-lg hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVoucher} className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.codeLabel')}</label>
                  <input
                    type="text"
                    required
                    value={formData.code || ''}
                    onChange={(e) =>
                      setFormData({ ...formData, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })
                    }
                    placeholder={t('adminVouchers.codePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white font-mono uppercase focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.scopeLabel')}</label>
                  <select
                    value={formData.scopeType || 'digital_only'}
                    onChange={(e) => setFormData({ ...formData, scopeType: e.target.value as VoucherScope })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  >
                    <option value="digital_only">{t('adminVouchers.scopeDigital')}</option>
                    <option value="all">{t('adminVouchers.scopeAll')}</option>
                    <option value="physical_only">{t('adminVouchers.scopePhysical')}</option>
                    <option value="category">{t('adminVouchers.scopeCategory')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.titleLabel')}</label>
                <input
                  type="text"
                  required
                  value={formData.title || ''}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder={t('adminVouchers.titlePlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.descLabel')}</label>
                <input
                  type="text"
                  value={formData.description || ''}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={t('adminVouchers.descPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.discountTypeLabel')}</label>
                  <select
                    value={formData.discountType || 'fixed'}
                    onChange={(e) => setFormData({ ...formData, discountType: e.target.value as DiscountType })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  >
                    <option value="fixed">{t('adminVouchers.discountTypeFixed')}</option>
                    <option value="percent">{t('adminVouchers.discountTypePercent')}</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.discountValueLabel')}</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={formData.discountType === 'percent' ? 90 : undefined}
                    value={formData.discountValue ?? 0}
                    onChange={(e) => setFormData({ ...formData, discountValue: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                {formData.discountType === 'percent' && (
                  <div>
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.maxCapLabel')}</label>
                    <input
                      type="number"
                      min={1}
                      value={formData.maxDiscount ?? ''}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          maxDiscount: e.target.value ? Number(e.target.value) : undefined,
                        })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.minOrderLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    value={formData.minOrderValue ?? 0}
                    onChange={(e) => setFormData({ ...formData, minOrderValue: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.usageLimitLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    value={formData.totalUsage ?? 500}
                    onChange={(e) => setFormData({ ...formData, totalUsage: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.perUserLimitLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={formData.perUserLimit ?? 1}
                    onChange={(e) => setFormData({ ...formData, perUserLimit: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.badgeLabel')}</label>
                  <input
                    type="text"
                    value={formData.badgeText || ''}
                    onChange={(e) => setFormData({ ...formData, badgeText: e.target.value })}
                    placeholder={t('adminVouchers.badgePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.startDateLabel')}</label>
                  <input
                    type="date"
                    value={formData.startDate || ''}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block mb-1">{t('adminVouchers.endDateLabel')}</label>
                  <input
                    type="date"
                    value={formData.endDate || ''}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  {t('adminVouchers.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-[#ee4d2d] text-white font-bold shadow-md shadow-orange-500/20 disabled:opacity-50 cursor-pointer"
                >
                  {saving
                    ? t('adminVouchers.savingBtn')
                    : editingVoucher
                      ? t('adminVouchers.saveEditBtn')
                      : t('adminVouchers.saveCreateBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
