import React, { useState, useEffect, useMemo, useCallback } from 'react';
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
} from 'lucide-react';
import {
  voucherService,
  VoucherItem,
  DiscountType,
  VoucherScope,
} from '../../services/voucherService';
import { formatCurrency } from '../../utils/formatUtils';
import { useLanguage } from '../../context/LanguageContext';

interface VouchersModuleProps {
  onShowToast?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

export const VouchersModule: React.FC<VouchersModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const [vouchers, setVouchers] = useState<VoucherItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [editingVoucher, setEditingVoucher] = useState<VoucherItem | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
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

  const loadData = useCallback(async (showNotify = false) => {
    setLoading(true);
    try {
      const list = await voucherService.fetchVouchersFromApi({ activeOnly: false });
      setVouchers(list);
      if (showNotify && onShowToast) {
        onShowToast('info', t('adminVouchers.toastLoaded'));
      }
    } finally {
      setLoading(false);
    }
  }, [onShowToast, t]);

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
      if (onShowToast) onShowToast('warning', t('adminVouchers.toastSaveError'));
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
        if (onShowToast) onShowToast('error', res.message || t('adminVouchers.toastSaveError'));
        return;
      }
      setVouchers(voucherService.getAll());
      setIsModalOpen(false);
      if (onShowToast) {
        onShowToast('success', editingVoucher ? t('adminVouchers.toastUpdated') : t('adminVouchers.toastCreated'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (v: VoucherItem) => {
    const res = await voucherService.togglePlatformVoucherInD1(v.id);
    if (!res.success) {
      if (onShowToast) onShowToast('error', res.message || t('adminVouchers.toastSaveError'));
      return;
    }
    setVouchers(voucherService.getAll());
    if (onShowToast) {
      onShowToast(
        'info',
        res.isActive
          ? t('adminVouchers.toastToggledOn', { code: v.code })
          : t('adminVouchers.toastToggledOff', { code: v.code })
      );
    }
  };

  const handleDelete = async (v: VoucherItem) => {
    if (!window.confirm(t('adminVouchers.confirmDelete', { code: v.code }))) return;
    const res = await voucherService.deletePlatformVoucherInD1(v.id);
    if (!res.success) {
      if (onShowToast) onShowToast('error', res.message || t('adminVouchers.toastSaveError'));
      return;
    }
    setVouchers(voucherService.getAll());
    if (onShowToast) onShowToast('success', res.message || t('adminVouchers.toastUpdated'));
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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-neutral-900 border border-neutral-800">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-orange-500/10 text-[#ee4d2d]">
              <Ticket className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2 flex-wrap">
                <span>{t('adminVouchers.headerTitle')}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  {t('adminVouchers.headerBadge')}
                </span>
              </h2>
              <p className="text-xs text-neutral-400 mt-0.5">{t('adminVouchers.headerSubtitle')}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadData(true)}
            className="px-3 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-semibold text-neutral-200 transition-colors flex items-center gap-1.5 cursor-pointer"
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

      {/* Sub-Tabs Indicator (Phase 1 Platform Active / Phase 2 Shop Moderation Placeholder) */}
      <div className="flex items-center gap-2 border-b border-neutral-800 pb-2">
        <span className="px-3 py-1.5 rounded-lg bg-[#ee4d2d]/15 text-[#ee4d2d] border border-[#ee4d2d]/30 text-xs font-bold inline-flex items-center gap-1.5">
          <Zap className="w-3.5 h-3.5" />
          <span>{t('adminVouchers.subTabPlatform')}</span>
        </span>
        <span className="px-3 py-1.5 rounded-lg bg-neutral-900 text-neutral-500 border border-neutral-800 text-xs font-semibold inline-flex items-center gap-1.5">
          <Store className="w-3.5 h-3.5" />
          <span>{t('adminVouchers.subTabShopNotice')}</span>
        </span>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">{t('adminVouchers.statTotal')}</div>
            <div className="text-xl font-black text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-neutral-800 text-neutral-300 flex items-center justify-center">
            <Ticket className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-violet-400 uppercase tracking-wider">{t('adminVouchers.statDigital')}</div>
            <div className="text-xl font-black text-violet-400 mt-0.5">{stats.digital}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 text-violet-400 flex items-center justify-center">
            <Zap className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-orange-400 uppercase tracking-wider">{t('adminVouchers.statAll')}</div>
            <div className="text-xl font-black text-orange-400 mt-0.5">{stats.allGoods}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-orange-500/10 text-orange-400 flex items-center justify-center">
            <Layers className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">{t('adminVouchers.statActive')}</div>
            <div className="text-xl font-black text-emerald-400 mt-0.5">{stats.active}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('adminVouchers.searchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-white placeholder-neutral-500 outline-none focus:border-[#ee4d2d]"
            />
          </div>

          <select
            value={scopeFilter}
            onChange={(e) => setScopeFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-300 outline-none focus:border-[#ee4d2d]"
          >
            <option value="all">{t('adminVouchers.filterScopeAll')}</option>
            <option value="digital_only">{t('adminVouchers.filterScopeDigital')}</option>
            <option value="all_goods">{t('adminVouchers.filterScopeAllGoods')}</option>
            <option value="physical_only">{t('adminVouchers.filterScopePhysical')}</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-300 outline-none focus:border-[#ee4d2d]"
          >
            <option value="all">{t('adminVouchers.filterStatusAll')}</option>
            <option value="active">{t('adminVouchers.filterStatusActive')}</option>
            <option value="inactive">{t('adminVouchers.filterStatusInactive')}</option>
          </select>
        </div>

        <div className="text-[11px] text-neutral-400 italic">{t('adminVouchers.preDiscountRuleNote')}</div>
      </div>

      {/* Main Table - 100% SINGLE-SCREEN FIRST (Rule 9 Compliant) */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900 overflow-hidden">
        <table className="table-fixed w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-neutral-800 bg-neutral-950/70 text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
              <th className="w-[28%] px-3 py-3">{t('adminVouchers.colVoucher')}</th>
              <th className="w-[20%] px-3 py-3">{t('adminVouchers.colDiscount')}</th>
              <th className="w-[20%] px-3 py-3">{t('adminVouchers.colCondition')}</th>
              <th className="w-[18%] px-3 py-3">{t('adminVouchers.colUsage')}</th>
              <th className="w-[14%] px-3 py-3 text-right">{t('adminVouchers.colActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800/60 text-xs">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-400">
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
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-500/10 text-orange-400 border border-orange-500/20">
                        <Zap className="w-3 h-3" /> {item.badgeText || t('adminVouchers.badgePlatform')}
                      </span>
                    </div>
                    <div className="font-mono font-bold text-white text-xs tracking-wider truncate" title={item.code}>
                      {item.code}
                    </div>
                    <div className="text-neutral-300 font-semibold truncate text-[11px] mt-0.5" title={item.title}>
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
                    <div className="font-bold text-sm text-emerald-400 truncate">
                      {item.discountType === 'fixed'
                        ? formatCurrency(item.discountValue)
                        : t('adminVouchers.discountPercent', { val: item.discountValue })}
                    </div>
                    {item.discountType === 'percent' && item.maxDiscount && (
                      <div className="text-[10px] text-neutral-400 truncate">
                        {t('adminVouchers.maxCap', { amount: formatCurrency(item.maxDiscount) })}
                      </div>
                    )}
                  </td>

                  {/* Column 3: Conditions (20%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="text-neutral-300 text-xs font-medium truncate">
                      {t('adminVouchers.minOrderLine')}{' '}
                      <strong className="text-white">{formatCurrency(item.minOrderValue)}</strong>
                    </div>
                    <div className="text-[10px] text-neutral-400 truncate mt-0.5">
                      {getScopeLabel(item.scopeType)} • {t('adminVouchers.perUserLine', { count: item.perUserLimit || 1 })}
                    </div>
                  </td>

                  {/* Column 4: Usage & Expiry (18%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="text-xs text-neutral-300">
                      {t('adminVouchers.usedLabel')}{' '}
                      <strong className="text-orange-400 font-mono">{item.usedCount}</strong>/{item.totalUsage}
                    </div>
                    <div className="w-full bg-neutral-800 rounded-full h-1.5 mt-1 overflow-hidden">
                      <div
                        className="bg-orange-500 h-full rounded-full transition-all"
                        style={{
                          width: `${item.totalUsage > 0 ? Math.min(100, Math.round((item.usedCount / item.totalUsage) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                    <div className="text-[10px] text-neutral-500 font-mono mt-1 truncate">
                      {item.endDate
                        ? new Date(item.endDate).toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN')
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
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                            : 'bg-neutral-800 text-neutral-500 border-neutral-700 hover:bg-neutral-700'
                        }`}
                        title={item.isActive ? t('adminVouchers.togglePauseTitle') : t('adminVouchers.toggleEnableTitle')}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 border border-neutral-700 transition-colors cursor-pointer"
                        title={t('adminVouchers.editTitle')}
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        className="p-1.5 rounded-lg bg-neutral-800 hover:bg-rose-950 text-neutral-400 hover:text-rose-400 border border-neutral-700 transition-colors cursor-pointer"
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

      {/* Modal Create / Edit Platform Voucher */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-neutral-900 border border-neutral-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between bg-neutral-950/60">
              <div className="flex items-center gap-2">
                <Ticket className="w-5 h-5 text-[#ee4d2d]" />
                <h3 className="text-sm font-bold text-white">
                  {editingVoucher
                    ? t('adminVouchers.modalEditTitle', { code: editingVoucher.code })
                    : t('adminVouchers.modalCreateTitle')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-neutral-400 hover:text-white rounded-lg hover:bg-neutral-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVoucher} className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.codeLabel')}</label>
                  <input
                    type="text"
                    required
                    value={formData.code || ''}
                    onChange={(e) =>
                      setFormData({ ...formData, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })
                    }
                    placeholder={t('adminVouchers.codePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white font-mono uppercase focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.scopeLabel')}</label>
                  <select
                    value={formData.scopeType || 'digital_only'}
                    onChange={(e) => setFormData({ ...formData, scopeType: e.target.value as VoucherScope })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  >
                    <option value="digital_only">{t('adminVouchers.scopeDigital')}</option>
                    <option value="all">{t('adminVouchers.scopeAll')}</option>
                    <option value="physical_only">{t('adminVouchers.scopePhysical')}</option>
                    <option value="category">{t('adminVouchers.scopeCategory')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.titleLabel')}</label>
                <input
                  type="text"
                  required
                  value={formData.title || ''}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  placeholder={t('adminVouchers.titlePlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.descLabel')}</label>
                <input
                  type="text"
                  value={formData.description || ''}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder={t('adminVouchers.descPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.discountTypeLabel')}</label>
                  <select
                    value={formData.discountType || 'fixed'}
                    onChange={(e) => setFormData({ ...formData, discountType: e.target.value as DiscountType })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  >
                    <option value="fixed">{t('adminVouchers.discountTypeFixed')}</option>
                    <option value="percent">{t('adminVouchers.discountTypePercent')}</option>
                  </select>
                </div>

                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.discountValueLabel')}</label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={formData.discountType === 'percent' ? 90 : undefined}
                    value={formData.discountValue ?? 0}
                    onChange={(e) => setFormData({ ...formData, discountValue: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                {formData.discountType === 'percent' && (
                  <div>
                    <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.maxCapLabel')}</label>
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
                      className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.minOrderLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    value={formData.minOrderValue ?? 0}
                    onChange={(e) => setFormData({ ...formData, minOrderValue: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.usageLimitLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    value={formData.totalUsage ?? 500}
                    onChange={(e) => setFormData({ ...formData, totalUsage: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>

                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.perUserLimitLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={formData.perUserLimit ?? 1}
                    onChange={(e) => setFormData({ ...formData, perUserLimit: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.badgeLabel')}</label>
                  <input
                    type="text"
                    value={formData.badgeText || ''}
                    onChange={(e) => setFormData({ ...formData, badgeText: e.target.value })}
                    placeholder={t('adminVouchers.badgePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.startDateLabel')}</label>
                  <input
                    type="date"
                    value={formData.startDate || ''}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-neutral-300 block mb-1">{t('adminVouchers.endDateLabel')}</label>
                  <input
                    type="date"
                    value={formData.endDate || ''}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-neutral-950 border border-neutral-800 text-white focus:border-[#ee4d2d] outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-semibold cursor-pointer"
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
