import React, { useState, useEffect, useMemo } from 'react';
import {
  Rocket,
  Search,
  Plus,
  Edit,
  Trash2,
  ExternalLink,
  Phone,
  MessageCircle,
  CheckCircle2,
  Clock,
  Filter,
  UserCheck,
  Building2,
  DollarSign,
  AlertCircle,
  X,
  FileText,
  Copy,
  Check,
  Eye,
  EyeOff,
  RefreshCw,
} from 'lucide-react';
import { adminDataService } from '../services/adminDataService';
import type { TenantLeadRecord } from '../types/adminTypes';
import { useModalEscape } from '../../hooks/useModalEscape';
import { useLanguage } from '../../context/LanguageContext';

interface PlatformLeadsModuleProps {
  onShowToast?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

export const PlatformLeadsModule: React.FC<PlatformLeadsModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const [leads, setLeads] = useState<TenantLeadRecord[]>([]);
  const [visStatus, setVisStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [publicEnabled, setPublicEnabled] = useState<boolean>(true);
  const [visUpdatedAt, setVisUpdatedAt] = useState<string | null>(null);
  const [visError, setVisError] = useState<string>('');
  const [savingVis, setSavingVis] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');

  // Selected lead for detail/edit modal
  const [editingLead, setEditingLead] = useState<TenantLeadRecord | null>(null);
  const [modalStatus, setModalStatus] = useState<string>('NEW');
  const [savingLead, setSavingLead] = useState(false);

  // §4(g) post-55979bb: D1 is the single source of truth (no synthetic demo leads)
  const [leadsState, setLeadsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [leadsError, setLeadsError] = useState('');
  const [leadsTotal, setLeadsTotal] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<TenantLeadRecord | null>(null);
  const [deletingLead, setDeletingLead] = useState(false);

  // Add new lead modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newFullName, setNewFullName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newShopName, setNewShopName] = useState('');
  const [newIndustry, setNewIndustry] = useState('gaming');
  const [newPlanType, setNewPlanType] = useState('rental_business');
  const [newDomain, setNewDomain] = useState('');
  const [newNote, setNewNote] = useState('');

  const [copiedId, setCopiedId] = useState<string | null>(null);

  useModalEscape(Boolean(editingLead), () => setEditingLead(null));
  useModalEscape(isAddModalOpen, () => setIsAddModalOpen(false));
  useModalEscape(Boolean(pendingDelete), () => setPendingDelete(null));

  const loadLeads = async () => {
    setLeadsState((prev) => (prev === 'ready' ? prev : 'loading'));
    const res = await adminDataService.fetchPlatformLeadsD1({ page: 1, limit: 100 });
    if (res.ok) {
      setLeads(res.leads);
      setLeadsTotal(res.total);
      setLeadsError('');
      setLeadsState('ready');
    } else if (!res.aborted) {
      setLeadsError(`${res.error} (HTTP ${res.status})`);
      setLeadsState('error');
    }
  };

  const getAdminHeaders = () => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) h['Authorization'] = `Bearer ${token}`;
    if (syncKey) h['X-Admin-Key'] = syncKey;
    return h;
  };

  const loadVisibility = async () => {
    setVisStatus('loading');
    setVisError('');
    try {
      const res = await fetch('/api/platform-leads/visibility', {
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success || typeof data.enabled !== 'boolean') {
        throw new Error(data?.message || `HTTP ${res.status}`);
      }
      setPublicEnabled(Boolean(data.enabled));
      setVisUpdatedAt(data.updated_at ? String(data.updated_at) : null);
      setVisStatus('ready');
    } catch (err: any) {
      setVisError(err?.message || t('platformSolutionsToggle.loadError'));
      setVisStatus('error');
    }
  };

  const handleToggleVisibility = async () => {
    if (visStatus !== 'ready' || savingVis) return;
    const nextEnabled = !publicEnabled;
    setSavingVis(true);
    try {
      const res = await fetch('/api/platform-leads/visibility', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({ enabled: nextEnabled }),
        signal: AbortSignal.timeout(12000),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success || typeof data.enabled !== 'boolean') {
        throw new Error(data?.message || `HTTP ${res.status}`);
      }
      setPublicEnabled(Boolean(data.enabled));
      setVisUpdatedAt(data.updated_at ? String(data.updated_at) : null);
      onShowToast?.(
        'success',
        data.enabled
          ? t('platformSolutionsToggle.toastEnabled')
          : t('platformSolutionsToggle.toastDisabled')
      );
    } catch (err: any) {
      onShowToast?.('error', err?.message || t('platformSolutionsToggle.saveError'));
    } finally {
      setSavingVis(false);
    }
  };

  useEffect(() => {
    void loadLeads();
    void loadVisibility();
    const handleUpdate = () => void loadLeads();
    window.addEventListener('tenant_leads_updated', handleUpdate);
    return () => window.removeEventListener('tenant_leads_updated', handleUpdate);
  }, []);

  const handleCopyPhone = (phone: string, id: string) => {
    navigator.clipboard?.writeText(phone);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
    onShowToast?.('info', `Đã sao chép SĐT: ${phone}`);
  };

  // Filtered Leads
  const filteredLeads = useMemo(() => {
    return leads.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (planFilter !== 'all' && item.plan_type !== planFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = item.full_name?.toLowerCase().includes(q);
        const matchPhone = item.phone?.toLowerCase().includes(q);
        const matchShop = item.shop_name?.toLowerCase().includes(q);
        const matchId = item.id?.toLowerCase().includes(q);
        return matchName || matchPhone || matchShop || matchId;
      }
      return true;
    });
  }, [leads, searchQuery, statusFilter, planFilter]);

  // KPIs
  const stats = useMemo(() => {
    const total = Math.max(leadsTotal, leads.length);
    const newCount = leads.filter((l) => l.status === 'NEW').length;
    const qualifiedCount = leads.filter((l) => l.status === 'QUALIFIED').length;
    const wonCount = leads.filter((l) => l.status === 'CLOSED_WON').length;
    return { total, newCount, qualifiedCount, wonCount };
  }, [leads, leadsTotal]);

  const handleSaveModal = async () => {
    if (!editingLead || savingLead) return;
    setSavingLead(true);
    const res = await adminDataService.updatePlatformLeadStatusD1(editingLead.id, modalStatus);
    setSavingLead(false);
    if (res.ok) {
      onShowToast?.('success', `Đã cập nhật hồ sơ ${editingLead.id} trên D1`);
      setEditingLead(null);
      void loadLeads();
    } else {
      onShowToast?.('error', `Cập nhật thất bại: ${res.error || 'HTTP ' + res.status}`);
    }
  };

  const handleConfirmDeleteLead = async () => {
    if (!pendingDelete || deletingLead) return;
    setDeletingLead(true);
    const res = await adminDataService.deletePlatformLeadD1(pendingDelete.id);
    setDeletingLead(false);
    if (res.ok) {
      onShowToast?.('info', `Đã xóa hồ sơ ${pendingDelete.id} khỏi D1`);
      setPendingDelete(null);
      void loadLeads();
    } else {
      onShowToast?.('error', `Xóa thất bại: ${res.error || 'HTTP ' + res.status}`);
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFullName.trim() || !newPhone.trim() || !newShopName.trim()) {
      onShowToast?.('error', 'Vui lòng điền đủ Họ tên, Số điện thoại và Tên shop.');
      return;
    }

    const res = await adminDataService.createTenantLead({
      full_name: newFullName.trim(),
      phone: newPhone.trim(),
      email: newEmail.trim() || undefined,
      shop_name: newShopName.trim(),
      industry: newIndustry,
      plan_type: newPlanType,
      expected_domain: newDomain.trim() || undefined,
      // D1 platform_leads has no shop_name column → keep it inside the note so it is not lost.
      note: [`Shop: ${newShopName.trim()}`, newNote.trim()].filter(Boolean).join(' — '),
    });

    if (res.success) {
      onShowToast?.('success', 'Đã thêm hồ sơ khách hàng mới!');
      setIsAddModalOpen(false);
      setNewFullName('');
      setNewPhone('');
      setNewEmail('');
      setNewShopName('');
      setNewDomain('');
      setNewNote('');
      loadLeads();
    } else {
      onShowToast?.('error', 'Lỗi thêm khách hàng: ' + res.message);
    }
  };

  const getIndustryBadge = (ind: string) => {
    switch (ind) {
      case 'gaming':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">Gaming (0s)</span>;
      case 'fashion':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">Thời Trang</span>;
      case 'beauty':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20">Mỹ Phẩm</span>;
      case 'tech':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">Công Nghệ</span>;
      case 'services':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Dịch Vụ Số</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-neutral-800 text-neutral-300">Khác</span>;
    }
  };

  const getPlanBadge = (plan: string) => {
    switch (plan) {
      case 'rental_starter':
        return <span className="text-[11px] font-semibold text-neutral-300">Khởi Nghiệp (390k)</span>;
      case 'rental_business':
        return <span className="text-[11px] font-bold text-amber-400">Chuyên Nghiệp (790k)</span>;
      case 'buyout_full':
        return <span className="text-[11px] font-black text-cyan-400">Mua Đứt (15tr)</span>;
      default:
        return <span className="text-[11px] text-neutral-400">{plan}</span>;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'NEW':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/10 text-sky-400 border border-sky-500/30">Mới Đăng Ký</span>;
      case 'CONTACTED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">Đã Liên Hệ</span>;
      case 'QUALIFIED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/30">Tiềm Năng</span>;
      case 'CLOSED_WON':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">Đã Chốt / Bàn Giao</span>;
      case 'CANCELLED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-400 border border-rose-500/30">Đã Hủy</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-neutral-800 text-neutral-400">{status}</span>;
    }
  };

  return (
    <div className="space-y-4">
      {/* Storefront Visibility Control Card (Rule 9 Explicit Light/Dark + Accessible role="switch") */}
      <div
        data-testid="platform-solutions-visibility-card"
        className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              visStatus === 'error'
                ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-600 dark:text-amber-400'
                : publicEnabled
                  ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            {publicEnabled ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {t('platformSolutionsToggle.adminTitle')}
              </h3>
              {visStatus === 'ready' && (
                <span
                  data-testid="platform-solutions-visibility-badge"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                    publicEnabled
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {publicEnabled
                    ? t('platformSolutionsToggle.statusOn')
                    : t('platformSolutionsToggle.statusOff')}
                </span>
              )}
              {visStatus === 'loading' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  {t('platformSolutionsToggle.statusLoading')}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {visStatus === 'error'
                ? `${t('platformSolutionsToggle.loadError')} (${visError})`
                : publicEnabled
                  ? t('platformSolutionsToggle.descOn')
                  : t('platformSolutionsToggle.descOff')}
            </p>
            {visUpdatedAt && visStatus === 'ready' && (
              <p className="text-[10px] text-slate-500 dark:text-slate-500 mt-1 font-mono">
                {t('platformSolutionsToggle.lastUpdated', {
                  time: new Date(visUpdatedAt).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN'),
                })}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
          {visStatus === 'error' ? (
            <button
              type="button"
              onClick={() => void loadVisibility()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('platformSolutionsToggle.retryBtn')}</span>
            </button>
          ) : (
            <>
              {publicEnabled && visStatus === 'ready' && (
                <a
                  href={
                    language === 'en'
                      ? 'https://universal-mall-shop.pages.dev/en/giai-phap-san'
                      : 'https://universal-mall-shop.pages.dev/giai-phap-san'
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t('platformSolutionsToggle.previewLink')}</span>
                </a>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={publicEnabled}
                aria-label={t('platformSolutionsToggle.adminTitle')}
                data-testid="platform-solutions-visibility-toggle"
                disabled={visStatus !== 'ready' || savingVis}
                onClick={() => void handleToggleVisibility()}
                className={`inline-flex items-center gap-2.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 ${
                  publicEnabled
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:border-emerald-500/40 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
                    : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    publicEnabled ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      publicEnabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </span>
                <span>
                  {savingVis
                    ? t('platformSolutionsToggle.savingLabel')
                    : publicEnabled
                      ? t('platformSolutionsToggle.toggleOnLabel')
                      : t('platformSolutionsToggle.toggleOffLabel')}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards Header */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">Tổng Hồ Sơ</div>
            <div className="text-xl font-black text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-neutral-800 text-neutral-300 flex items-center justify-center">
            <Rocket className="w-4 h-4 text-amber-400" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-sky-400 uppercase tracking-wider">Chờ Tư Vấn</div>
            <div className="text-xl font-black text-sky-400 mt-0.5">{stats.newCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-400 flex items-center justify-center">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-purple-400 uppercase tracking-wider">Khách Tiềm Năng</div>
            <div className="text-xl font-black text-purple-400 mt-0.5">{stats.qualifiedCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center">
            <UserCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-emerald-400 uppercase tracking-wider">Đã Chốt Hợp Đồng</div>
            <div className="text-xl font-black text-emerald-400 mt-0.5">{stats.wonCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter and Actions Bar */}
      <div className="p-3.5 rounded-xl bg-neutral-900 border border-neutral-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên khách, SĐT, shop..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-white placeholder-neutral-500 outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-300 outline-none focus:border-amber-500"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="NEW">Mới đăng ký</option>
            <option value="CONTACTED">Đã liên hệ</option>
            <option value="QUALIFIED">Tiềm năng</option>
            <option value="CLOSED_WON">Đã chốt / Bàn giao</option>
            <option value="CANCELLED">Đã hủy</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-300 outline-none focus:border-amber-500"
          >
            <option value="all">Tất cả gói</option>
            <option value="rental_starter">Khởi Nghiệp (390k)</option>
            <option value="rental_business">Chuyên Nghiệp (790k)</option>
            <option value="buyout_full">Mua Đứt (15tr)</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-neutral-950 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm Khách Hàng</span>
          </button>
        </div>
      </div>

      {/* Main Table - 100% SINGLE-SCREEN FIRST (Rule 9 Compliant) */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900 overflow-hidden">
        <table className="table-fixed w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-neutral-800 bg-neutral-950/70 text-[11px] font-bold text-neutral-400 uppercase tracking-wider">
              <th className="w-[25%] px-3 py-3">Khách Hàng & Shop</th>
              <th className="w-[23%] px-3 py-3">Ngành Hàng & Gói</th>
              <th className="w-[20%] px-3 py-3">Liên Hệ & Tên Miền</th>
              <th className="w-[17%] px-3 py-3">Trạng Thái & Thời Gian</th>
              <th className="w-[15%] px-3 py-3 text-right">Thao Tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-800/60 text-xs">
            {leadsState === 'loading' && leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500" data-testid="platform-leads-loading">
                  Đang tải hồ sơ từ D1 platform_leads...
                </td>
              </tr>
            ) : leadsState === 'error' ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-amber-400" data-testid="platform-leads-error">
                  <div>Không tải được hồ sơ từ D1: {leadsError}</div>
                  <button
                    type="button"
                    onClick={() => void loadLeads()}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Thử lại</span>
                  </button>
                </td>
              </tr>
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500" data-testid="platform-leads-empty">
                  Chưa có khách đăng ký thật nào trong D1 (platform_leads = 0). Hồ sơ mẫu demo đã được gỡ bỏ.
                </td>
              </tr>
            ) : filteredLeads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500">
                  Không tìm thấy hồ sơ đăng ký thuê/mua web nào phù hợp.
                </td>
              </tr>
            ) : (
              filteredLeads.map((item) => (
                <tr key={item.id} className="hover:bg-neutral-800/30 transition-colors">
                  {/* Column 1: Khách & Shop (25%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="font-bold text-white truncate" title={item.full_name}>
                      {item.full_name}
                    </div>
                    <div className="text-[11px] text-amber-400 font-medium truncate" title={item.shop_name || ''}>
                      Shop: {item.shop_name || '—'}
                    </div>
                    <div className="text-[10px] text-neutral-400 font-mono truncate" title={item.id}>
                      {item.id}
                    </div>
                  </td>

                  {/* Column 2: Ngành & Gói (23%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="mb-1">{getIndustryBadge(item.industry)}</div>
                    <div className="truncate" title={item.plan_type}>
                      {getPlanBadge(item.plan_type)}
                    </div>
                    {item.budget_range && (
                      <div className="text-[10px] text-neutral-400 truncate" title={`Ngân sách: ${item.budget_range}`}>
                        NS: {item.budget_range}
                      </div>
                    )}
                  </td>

                  {/* Column 3: Liên Hệ & Miền (20%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-white font-semibold truncate" title={item.phone}>
                        {item.phone}
                      </span>
                      <button
                        onClick={() => handleCopyPhone(item.phone, item.id)}
                        className="p-1 rounded text-neutral-400 hover:text-white hover:bg-neutral-800"
                        title="Sao chép SĐT"
                      >
                        {copiedId === item.id ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    {item.expectedDomain || item.expected_domain ? (
                      <div className="text-[11px] text-cyan-400 font-mono truncate" title={item.expectedDomain || item.expected_domain}>
                        🌐 {item.expectedDomain || item.expected_domain}
                      </div>
                    ) : (
                      <div className="text-[10px] text-neutral-400 italic">Chưa có tên miền</div>
                    )}
                    {item.email && (
                      <div className="text-[10px] text-neutral-400 truncate" title={item.email}>
                        ✉️ {item.email}
                      </div>
                    )}
                  </td>

                  {/* Column 4: Trạng Thái & Thời Gian (17%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="mb-1">{getStatusBadge(item.status)}</div>
                    <div className="text-[10px] text-neutral-400" title={item.created_at}>
                      {new Date(item.created_at).toLocaleDateString('vi-VN', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                    {item.admin_notes && (
                      <div className="text-[10px] text-amber-400/80 italic truncate max-w-[150px]" title={item.admin_notes}>
                        📝 {item.admin_notes}
                      </div>
                    )}
                  </td>

                  {/* Column 5: Thao Tác (15%) */}
                  <td className="px-3 py-2.5 align-middle text-right">
                    <div className="inline-flex items-center gap-1 justify-end">
                      {/* Zalo quick chat button */}
                      <a
                        href={`https://zalo.me/${item.phone.replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 transition-colors"
                        title="Mở Zalo nhắn tin ngay"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>

                      {/* Edit / Notes button */}
                      <button
                        onClick={() => {
                          setEditingLead(item);
                          setModalStatus(item.status);
                        }}
                        className="p-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white transition-colors"
                        title="Cập nhật trạng thái (D1)"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      {/* Delete button (in-app confirmation dialog) */}
                      <button
                        onClick={() => setPendingDelete(item)}
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 transition-colors"
                        title="Xóa hồ sơ"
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

      {/* Edit / Status Update Modal */}
      {editingLead && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl relative">
            <button
              onClick={() => setEditingLead(null)}
              className="absolute top-4 right-4 text-neutral-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-white mb-1 flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-400" />
              <span>Chi Tiết Hồ Sơ & Xử Lý Lead</span>
            </h3>
            <p className="text-xs text-neutral-400 mb-4 font-mono">{editingLead.id}</p>

            <div className="space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 grid grid-cols-2 gap-2">
                <div>
                  <span className="text-neutral-400 block text-[10px]">Khách hàng:</span>
                  <span className="font-bold text-white">{editingLead.full_name}</span>
                </div>
                <div>
                  <span className="text-neutral-400 block text-[10px]">Số điện thoại:</span>
                  <a
                    href={`tel:${editingLead.phone}`}
                    className="font-bold text-amber-400 hover:underline"
                  >
                    {editingLead.phone}
                  </a>
                </div>
                <div>
                  <span className="text-neutral-400 block text-[10px]">Tên shop:</span>
                  <span className="font-semibold text-neutral-200">{editingLead.shop_name}</span>
                </div>
                <div>
                  <span className="text-neutral-400 block text-[10px]">Gói quan tâm:</span>
                  <span className="font-semibold text-cyan-400">{editingLead.plan_type}</span>
                </div>
                {editingLead.note && (
                  <div className="col-span-2 pt-1 border-t border-neutral-800/80">
                    <span className="text-neutral-400 block text-[10px]">Yêu cầu của khách:</span>
                    <span className="text-neutral-300 italic">{editingLead.note}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-neutral-300 mb-1">
                  Trạng Thái Xử Lý
                </label>
                <select
                  value={modalStatus}
                  onChange={(e) => setModalStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                >
                  <option value="NEW">Mới Đăng Ký (Chưa gọi)</option>
                  <option value="CONTACTED">Đã Liên Hệ (Đang trao đổi qua Zalo)</option>
                  <option value="QUALIFIED">Tiềm Năng (Khách rất quan tâm, chờ chốt)</option>
                  <option value="CLOSED_WON">Đã Chốt / Bàn Giao Web Thành Công</option>
                  <option value="CANCELLED">Hủy (Khách không có nhu cầu nữa)</option>
                </select>
              </div>

              <p className="text-[11px] text-neutral-400">
                Trạng thái được lưu trực tiếp vào D1 (PATCH /api/platform-leads/:id). Cột ghi chú D1 là yêu cầu gốc của khách nên không bị ghi đè.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLead(null)}
                  className="px-3.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveModal()}
                  disabled={savingLead}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold disabled:opacity-50"
                >
                  {savingLead ? 'Đang lưu...' : 'Lưu Cập Nhật'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation (in-app dialog, no native browser confirm) */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          data-testid="platform-leads-delete-confirm"
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-sm p-5 shadow-2xl"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-500" />
              <span>Xóa hồ sơ khỏi D1?</span>
            </h3>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              Hồ sơ <strong className="font-mono">{pendingDelete.id}</strong> của khách{' '}
              <strong>{pendingDelete.full_name}</strong> sẽ bị xóa vĩnh viễn khỏi bảng platform_leads.
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setPendingDelete(null)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={deletingLead}
                onClick={() => void handleConfirmDeleteLead()}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {deletingLead ? 'Đang xóa...' : 'Xóa vĩnh viễn'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Add Lead Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-neutral-900 border border-neutral-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl relative">
            <button
              onClick={() => setIsAddModalOpen(false)}
              className="absolute top-4 right-4 text-neutral-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-white mb-3 flex items-center gap-2">
              <Plus className="w-4 h-4 text-amber-400" />
              <span>Thêm Hồ Sơ Khách Hàng Thuê / Mua Sàn</span>
            </h3>

            <form onSubmit={handleCreateLead} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                    Họ Tên <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                    SĐT / Zalo <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="0988xxxxxx"
                    className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                    Tên Shop Dự Kiến <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newShopName}
                    onChange={(e) => setNewShopName(e.target.value)}
                    placeholder="Ví dụ: GenZ Store"
                    className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                    Tên Miền (Nếu có)
                  </label>
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="shopabc.com"
                    className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                    Ngành Hàng
                  </label>
                  <select
                    value={newIndustry}
                    onChange={(e) => setNewIndustry(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                  >
                    <option value="gaming">Gaming & Thẻ Code (0s)</option>
                    <option value="fashion">Thời Trang & Streetwear</option>
                    <option value="beauty">Mỹ Phẩm & Skincare</option>
                    <option value="tech">Công Nghệ & Phụ Kiện</option>
                    <option value="services">Dịch Vụ Số & Khóa Học</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                    Gói Quan Tâm
                  </label>
                  <select
                    value={newPlanType}
                    onChange={(e) => setNewPlanType(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500"
                  >
                    <option value="rental_starter">Thuê Khởi Nghiệp (390k)</option>
                    <option value="rental_business">Thuê Chuyên Nghiệp (790k)</option>
                    <option value="buyout_full">Mua Đứt Mã Nguồn (15tr)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-neutral-300 mb-1">
                  Ghi Chú Nhu Cầu
                </label>
                <textarea
                  rows={2}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Yêu cầu cụ thể của khách..."
                  className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-white outline-none focus:border-amber-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 text-xs font-semibold"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold"
                >
                  Tạo Hồ Sơ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
