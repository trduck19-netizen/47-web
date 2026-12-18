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
import { getStorefrontLangPrefix, getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface PlatformLeadsModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const PlatformLeadsModule: React.FC<PlatformLeadsModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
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
        data.enabled
          ? t('platformSolutionsToggle.toastEnabled')
          : t('platformSolutionsToggle.toastDisabled'),
        '',
        'success'
      );
    } catch (err: any) {
      onShowToast?.(err?.message || t('platformSolutionsToggle.saveError'), '', 'error');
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
    onShowToast?.(t('admGrowthExt.plCopiedPhone', { phone }), '', 'info');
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
      onShowToast?.(t('admGrowthExt.plUpdatedLead', { id: editingLead.id }), '', 'success');
      setEditingLead(null);
      void loadLeads();
    } else {
      onShowToast?.(t('admGrowthExt.plUpdateFailed', { error: res.error || `HTTP ${res.status}` }), '', 'error');
    }
  };

  const handleConfirmDeleteLead = async () => {
    if (!pendingDelete || deletingLead) return;
    setDeletingLead(true);
    const res = await adminDataService.deletePlatformLeadD1(pendingDelete.id);
    setDeletingLead(false);
    if (res.ok) {
      onShowToast?.(t('admGrowthExt.plDeletedLead', { id: pendingDelete.id }), '', 'info');
      setPendingDelete(null);
      void loadLeads();
    } else {
      onShowToast?.(t('admGrowthExt.plDeleteFailed', { error: res.error || `HTTP ${res.status}` }), '', 'error');
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFullName.trim() || !newPhone.trim() || !newShopName.trim()) {
      onShowToast?.(t('admGrowthExt.plRequiredFieldsErr'), '', 'error');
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
      onShowToast?.(t('admGrowthExt.plCreatedLead'), '', 'success');
      setIsAddModalOpen(false);
      setNewFullName('');
      setNewPhone('');
      setNewEmail('');
      setNewShopName('');
      setNewDomain('');
      setNewNote('');
      loadLeads();
    } else {
      onShowToast?.(t('admGrowthExt.plCreateFailed', { error: res.message || '' }), '', 'error');
    }
  };

  const getIndustryBadge = (ind: string) => {
    switch (ind) {
      case 'gaming':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border border-cyan-500/20">{t('admGrowthExt.plIndGaming')}</span>;
      case 'fashion':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">{t('admGrowthExt.plIndFashion')}</span>;
      case 'beauty':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">{t('admGrowthExt.plIndBeauty')}</span>;
      case 'tech':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">{t('admGrowthExt.plIndTech')}</span>;
      case 'services':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">{t('admGrowthExt.plIndServices')}</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">{t('admGrowthExt.plIndOther')}</span>;
    }
  };

  const getPlanBadge = (plan: string) => {
    switch (plan) {
      case 'rental_starter':
        return <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">{t('admGrowthExt.plPlanStarter')}</span>;
      case 'rental_business':
        return <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">{t('admGrowthExt.plPlanBusiness')}</span>;
      case 'buyout_full':
        return <span className="text-[11px] font-black text-cyan-700 dark:text-cyan-400">{t('admGrowthExt.plPlanBuyout')}</span>;
      default:
        return <span className="text-[11px] text-slate-600 dark:text-slate-400">{plan}</span>;
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'NEW':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/30">{t('admGrowthExt.plStNew')}</span>;
      case 'CONTACTED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">{t('admGrowthExt.plStContacted')}</span>;
      case 'QUALIFIED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/30">{t('admGrowthExt.plStQualified')}</span>;
      case 'CLOSED_WON':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">{t('admGrowthExt.plStWon')}</span>;
      case 'CANCELLED':
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30">{t('admGrowthExt.plStCancelled')}</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">{status}</span>;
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
                  time: new Date(visUpdatedAt).toLocaleString(localeTag),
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
                  href={`https://universal-mall-shop.pages.dev${getStorefrontLangPrefix(language)}${language === 'vi' ? '/giai-phap-san' : '/platform-solutions'}`}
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
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 uppercase tracking-wider">{t('admGrowthExt.plKpiTotal')}</div>
            <div className="text-xl font-black text-slate-900 dark:text-white mt-0.5">{stats.total}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
            <Rocket className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 uppercase tracking-wider">{t('admGrowthExt.plKpiNew')}</div>
            <div className="text-xl font-black text-sky-600 dark:text-sky-400 mt-0.5">{stats.newCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center">
            <Clock className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-purple-600 dark:text-purple-400 uppercase tracking-wider">{t('admGrowthExt.plKpiQualified')}</div>
            <div className="text-xl font-black text-purple-600 dark:text-purple-400 mt-0.5">{stats.qualifiedCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center">
            <UserCheck className="w-4 h-4" />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">{t('admGrowthExt.plKpiWon')}</div>
            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.wonCount}</div>
          </div>
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter and Actions Bar */}
      <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admGrowthExt.plSearchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 outline-none focus:border-amber-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500"
          >
            <option value="all">{t('admGrowthExt.plFilterAllStatus')}</option>
            <option value="NEW">{t('admGrowthExt.plStNew')}</option>
            <option value="CONTACTED">{t('admGrowthExt.plStContacted')}</option>
            <option value="QUALIFIED">{t('admGrowthExt.plStQualified')}</option>
            <option value="CLOSED_WON">{t('admGrowthExt.plStWon')}</option>
            <option value="CANCELLED">{t('admGrowthExt.plStCancelled')}</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 outline-none focus:border-amber-500"
          >
            <option value="all">{t('admGrowthExt.plFilterAllPlans')}</option>
            <option value="rental_starter">{t('admGrowthExt.plPlanStarter')}</option>
            <option value="rental_business">{t('admGrowthExt.plPlanBusiness')}</option>
            <option value="buyout_full">{t('admGrowthExt.plPlanBuyout')}</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-neutral-950 font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('admGrowthExt.plAddBtn')}</span>
          </button>
        </div>
      </div>

      {/* Main Table - 100% SINGLE-SCREEN FIRST (Rule 9 Compliant) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <table className="table-fixed w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-neutral-950/70 text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
              <th className="w-[25%] px-3 py-3">{t('admGrowthExt.plColCustomer')}</th>
              <th className="w-[23%] px-3 py-3">{t('admGrowthExt.plColIndustryPlan')}</th>
              <th className="w-[20%] px-3 py-3">{t('admGrowthExt.plColContactDomain')}</th>
              <th className="w-[17%] px-3 py-3">{t('admGrowthExt.plColStatusTime')}</th>
              <th className="w-[15%] px-3 py-3 text-right">{t('admGrowthExt.plColActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-neutral-800/60 text-xs">
            {leadsState === 'loading' && leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500" data-testid="platform-leads-loading">
                  {t('admGrowthExt.plLoadingD1')}
                </td>
              </tr>
            ) : leadsState === 'error' ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-amber-600 dark:text-amber-400" data-testid="platform-leads-error">
                  <div>{t('admGrowthExt.plLoadD1Err', { error: leadsError })}</div>
                  <button
                    type="button"
                    onClick={() => void loadLeads()}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t('admGrowthExt.plRetryBtn')}</span>
                  </button>
                </td>
              </tr>
            ) : leads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500" data-testid="platform-leads-empty">
                  {t('admGrowthExt.plEmptyD1')}
                </td>
              </tr>
            ) : filteredLeads.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-neutral-500">
                  {t('admGrowthExt.plNoFilterMatch')}
                </td>
              </tr>
            ) : (
              filteredLeads.map((item) => (
                <tr key={item.id} className="hover:bg-neutral-800/30 transition-colors">
                  {/* Column 1: Customer & Shop (25%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="font-bold text-slate-900 dark:text-white truncate" title={item.full_name}>
                      {item.full_name}
                    </div>
                    <div className="text-[11px] text-amber-600 dark:text-amber-400 font-medium truncate" title={item.shop_name || ''}>
                      {t('admGrowthExt.plShopPrefix', { name: item.shop_name || '—' })}
                    </div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400 font-mono truncate" title={item.id}>
                      {item.id}
                    </div>
                  </td>

                  {/* Column 2: Industry & Plan (23%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="mb-1">{getIndustryBadge(item.industry)}</div>
                    <div className="truncate" title={item.plan_type}>
                      {getPlanBadge(item.plan_type)}
                    </div>
                    {item.budget_range && (
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate" title={t('admGrowthExt.plBudgetTitle', { range: item.budget_range })}>
                        {t('admGrowthExt.plBudgetShort', { range: item.budget_range })}
                      </div>
                    )}
                  </td>

                  {/* Column 3: Contact & Domain (20%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-slate-900 dark:text-white font-semibold truncate" title={item.phone}>
                        {item.phone}
                      </span>
                      <button
                        onClick={() => handleCopyPhone(item.phone, item.id)}
                        className="p-1 rounded text-slate-600 dark:text-slate-400 hover:text-white hover:bg-neutral-800"
                        title={t('admGrowthExt.plCopyPhoneTitle')}
                      >
                        {copiedId === item.id ? (
                          <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                    {(item.expected_domain || (item as any).expectedDomain) ? (
                      <div className="text-[11px] text-cyan-700 dark:text-cyan-400 font-mono truncate" title={item.expected_domain || (item as any).expectedDomain}>
                        🌐 {item.expected_domain || (item as any).expectedDomain}
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 italic">{t('admGrowthExt.plNoDomain')}</div>
                    )}
                    {item.email && (
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 truncate" title={item.email}>
                        ✉️ {item.email}
                      </div>
                    )}
                  </td>

                  {/* Column 4: Status & Timestamp (17%) */}
                  <td className="px-3 py-2.5 align-middle">
                    <div className="mb-1">{getStatusBadge(item.status)}</div>
                    <div className="text-[10px] text-slate-600 dark:text-slate-400" title={item.created_at}>
                      {new Date(item.created_at).toLocaleDateString(localeTag, {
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

                  {/* Column 5: Actions (15%) */}
                  <td className="px-3 py-2.5 align-middle text-right">
                    <div className="inline-flex items-center gap-1 justify-end">
                      {/* Zalo quick chat button */}
                      <a
                        href={`https://zalo.me/${item.phone.replace(/[^0-9]/g, '')}`}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 transition-colors"
                        title={t('admGrowthExt.plOpenZaloTitle')}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>

                      {/* Edit / Notes button */}
                      <button
                        onClick={() => {
                          setEditingLead(item);
                          setModalStatus(item.status);
                        }}
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 hover:text-white transition-colors"
                        title={t('admGrowthExt.plEditStatusTitle')}
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      {/* Delete button (in-app confirmation dialog) */}
                      <button
                        onClick={() => setPendingDelete(item)}
                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 transition-colors"
                        title={t('admGrowthExt.plDeleteLeadTitle')}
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl relative">
            <button
              onClick={() => setEditingLead(null)}
              className="absolute top-4 right-4 text-slate-600 dark:text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>{t('admGrowthExt.plEditModalTitle')}</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mb-4 font-mono">{editingLead.id}</p>

            <div className="space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block text-[10px]">{t('admGrowthExt.plFieldCustomer')}</span>
                  <span className="font-bold text-slate-900 dark:text-white">{editingLead.full_name}</span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block text-[10px]">{t('admGrowthExt.plFieldPhone')}</span>
                  <a
                    href={`tel:${editingLead.phone}`}
                    className="font-bold text-amber-600 dark:text-amber-400 hover:underline"
                  >
                    {editingLead.phone}
                  </a>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block text-[10px]">{t('admGrowthExt.plFieldShop')}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{editingLead.shop_name}</span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block text-[10px]">{t('admGrowthExt.plFieldPlan')}</span>
                  <span className="font-semibold text-cyan-700 dark:text-cyan-400">{editingLead.plan_type}</span>
                </div>
                {editingLead.note && (
                  <div className="col-span-2 pt-1 border-t border-slate-200 dark:border-neutral-800/80">
                    <span className="text-slate-600 dark:text-slate-400 block text-[10px]">{t('admGrowthExt.plFieldNote')}</span>
                    <span className="text-slate-700 dark:text-slate-300 italic">{editingLead.note}</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('admGrowthExt.plStatusSelectLabel')}
                </label>
                <select
                  value={modalStatus}
                  onChange={(e) => setModalStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="NEW">{t('admGrowthExt.plOptNewDesc')}</option>
                  <option value="CONTACTED">{t('admGrowthExt.plOptContactedDesc')}</option>
                  <option value="QUALIFIED">{t('admGrowthExt.plOptQualifiedDesc')}</option>
                  <option value="CLOSED_WON">{t('admGrowthExt.plOptWonDesc')}</option>
                  <option value="CANCELLED">{t('admGrowthExt.plOptCancelledDesc')}</option>
                </select>
              </div>

              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {t('admGrowthExt.plD1NoteHint')}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingLead(null)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 text-xs font-semibold"
                >
                  {t('admGrowthExt.plCancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveModal()}
                  disabled={savingLead}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold disabled:opacity-50"
                >
                  {savingLead ? t('admGrowthExt.plSavingBtn') : t('admGrowthExt.plSaveUpdateBtn')}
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
              <span>{t('admGrowthExt.plDeleteModalTitle')}</span>
            </h3>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              {t('admGrowthExt.plDeleteModalPrefix')} <strong className="font-mono">{pendingDelete.id}</strong> {t('admGrowthExt.plDeleteModalMid')}{' '}
              <strong>{pendingDelete.full_name}</strong> {t('admGrowthExt.plDeleteModalSuffix')}
            </p>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                autoFocus
                onClick={() => setPendingDelete(null)}
                className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 text-xs font-semibold"
              >
                {t('admGrowthExt.plCancelBtn')}
              </button>
              <button
                type="button"
                disabled={deletingLead}
                onClick={() => void handleConfirmDeleteLead()}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {deletingLead ? t('admGrowthExt.plDeletingBtn') : t('admGrowthExt.plConfirmDeleteBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Add Lead Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-5 shadow-2xl relative">
            <button
              onClick={() => setIsAddModalOpen(false)}
              className="absolute top-4 right-4 text-slate-600 dark:text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
              <Plus className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>{t('admGrowthExt.plAddModalTitle')}</span>
            </h3>

            <form onSubmit={handleCreateLead} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.plAddFullNameLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newFullName}
                    onChange={(e) => setNewFullName(e.target.value)}
                    placeholder={t('admGrowthExt.plAddFullNamePlaceholder')}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.plAddPhoneLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="0988xxxxxx"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.plAddShopLabel')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newShopName}
                    onChange={(e) => setNewShopName(e.target.value)}
                    placeholder={t('admGrowthExt.plAddShopPlaceholder')}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.plAddDomainLabel')}
                  </label>
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value)}
                    placeholder="shopabc.com"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.plAddIndustryLabel')}
                  </label>
                  <select
                    value={newIndustry}
                    onChange={(e) => setNewIndustry(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  >
                    <option value="gaming">{t('admGrowthExt.plAddIndGaming')}</option>
                    <option value="fashion">{t('admGrowthExt.plAddIndFashion')}</option>
                    <option value="beauty">{t('admGrowthExt.plAddIndBeauty')}</option>
                    <option value="tech">{t('admGrowthExt.plAddIndTech')}</option>
                    <option value="services">{t('admGrowthExt.plAddIndServices')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('admGrowthExt.plAddPlanLabel')}
                  </label>
                  <select
                    value={newPlanType}
                    onChange={(e) => setNewPlanType(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
                  >
                    <option value="rental_starter">{t('admGrowthExt.plAddPlanStarter')}</option>
                    <option value="rental_business">{t('admGrowthExt.plAddPlanBusiness')}</option>
                    <option value="buyout_full">{t('admGrowthExt.plAddPlanBuyout')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('admGrowthExt.plAddNoteLabel')}
                </label>
                <textarea
                  rows={2}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={t('admGrowthExt.plAddNotePlaceholder')}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-neutral-700 text-slate-700 dark:text-slate-300 text-xs font-semibold"
                >
                  {t('admGrowthExt.plCloseBtn')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-neutral-950 text-xs font-bold"
                >
                  {t('admGrowthExt.plCreateLeadBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
