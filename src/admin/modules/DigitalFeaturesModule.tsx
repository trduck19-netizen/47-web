import React, { useCallback, useEffect, useState } from 'react';
import {
  Sliders,
  RefreshCw,
  Lock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Plus,
  Link2,
  History,
  Settings2,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag, pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { FormModal } from '../components/ui/FormModal';
import {
  fetchAdminDigitalAuditLogs,
  fetchAdminDigitalCatalogItems,
  fetchAdminDigitalFeatures,
  fetchAdminDigitalOfferLinks,
  moderateAdminDigitalOfferLink,
  patchAdminDigitalFeature,
  saveAdminDigitalCatalogItem,
  saveAdminDigitalOfferLink,
  type AdminDigitalFeatureItem,
} from '../../services/digitalFeaturesService';

interface DigitalFeaturesModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

type AdminSubTab = 'flags' | 'catalog' | 'audit';

export const DigitalFeaturesModule: React.FC<DigitalFeaturesModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();

  const [subTab, setSubTab] = useState<AdminSubTab>('flags');
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string>('');
  const [features, setFeatures] = useState<AdminDigitalFeatureItem[]>([]);
  const [loadError, setLoadError] = useState<string>('');
  const [conflictNotice, setConflictNotice] = useState<string>('');
  const [catalogItems, setCatalogItems] = useState<any[]>([]);
  const [offerLinks, setOfferLinks] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Detail Config Modal
  const [detailTarget, setDetailTarget] = useState<AdminDigitalFeatureItem | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, any>>({});
  const [savingDetail, setSavingDetail] = useState(false);

  // Catalog Item Modal
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [catalogForm, setCatalogForm] = useState({
    title_vi: '',
    title_en: '',
    edition: 'STANDARD',
    region: 'VN',
    platform: 'ALL',
    duration_days: '',
    publisher: '',
  });

  // Offer Link Modal
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkForm, setLinkForm] = useState({
    catalog_item_id: '',
    seller_id: '',
    product_id: '',
    variant_key: 'default',
    source_inventory_key: '',
    is_reseller_mirror: false,
  });

  const loadFlags = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const res = await fetchAdminDigitalFeatures();
    if (res.ok) {
      setFeatures(res.features);
    } else {
      const errMsg = res.error || t('digitalFeatures.admin.toggleErrorFallback');
      setLoadError(errMsg);
      if (res.error) {
        onShowToast(t('digitalFeatures.admin.pageTitle'), res.error, 'error');
      }
    }
    setLoading(false);
  }, [onShowToast, t]);

  const loadCatalogData = useCallback(async () => {
    const [catRes, linkRes] = await Promise.all([
      fetchAdminDigitalCatalogItems(),
      fetchAdminDigitalOfferLinks(),
    ]);
    if (catRes.ok) setCatalogItems(catRes.items);
    if (linkRes.ok) setOfferLinks(linkRes.links);
  }, []);

  const loadAuditData = useCallback(async () => {
    const res = await fetchAdminDigitalAuditLogs();
    if (res.ok) setAuditLogs(res.logs);
  }, []);

  useEffect(() => {
    loadFlags();
  }, [loadFlags]);

  useEffect(() => {
    if (subTab === 'catalog') loadCatalogData();
    if (subTab === 'audit') loadAuditData();
  }, [subTab, loadCatalogData, loadAuditData]);

  // Refresh flags when returning to tab so concurrent admin edits stay fresh
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        loadFlags();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loadFlags]);

  const formatTime = (iso: string | null) => {
    if (!iso) return t('digitalFeatures.admin.neverUpdated');
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(getStorefrontLocaleTag(language), {
      hour12: false,
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleToggle = async (item: AdminDigitalFeatureItem) => {
    if (!item.supported || busyKey) return;
    const nextEnabled = !item.enabled;
    setBusyKey(item.key);
    setConflictNotice('');

    // Optimistic preview
    setFeatures((prev) =>
      prev.map((f) => (f.key === item.key ? { ...f, enabled: nextEnabled, effective_enabled: nextEnabled } : f))
    );

    const res = await patchAdminDigitalFeature(item.key, {
      enabled: nextEnabled,
      expectedVersion: item.version,
    });

    if (res.ok && res.feature) {
      setFeatures((prev) => prev.map((f) => (f.key === item.key ? res.feature! : f)));
      const label = pickBilingualRecordField(language, res.feature.name_vi, res.feature.name_en);
      onShowToast(
        t('digitalFeatures.admin.pageTitle'),
        t(nextEnabled ? 'digitalFeatures.admin.toggleSuccessOn' : 'digitalFeatures.admin.toggleSuccessOff', {
          name: label,
          version: String(res.feature.version),
        }),
        'success'
      );
    } else if (res.status === 409 && res.latest) {
      // Version conflict: restore latest server state and notify admin
      setFeatures((prev) => prev.map((f) => (f.key === item.key ? res.latest! : f)));
      setConflictNotice(res.error || t('digitalFeatures.admin.conflictBannerDesc'));
      onShowToast(t('digitalFeatures.admin.conflictBannerTitle'), res.error || '', 'error');
    } else {
      // Revert to server state on any network/auth failure
      setFeatures((prev) => prev.map((f) => (f.key === item.key ? item : f)));
      onShowToast(
        t('digitalFeatures.admin.pageTitle'),
        res.error || t('digitalFeatures.admin.toggleErrorFallback'),
        'error'
      );
      await loadFlags();
    }
    setBusyKey('');
  };

  const openDetailModal = (item: AdminDigitalFeatureItem) => {
    setDetailTarget(item);
    setConfigDraft({ ...(item.config || {}) });
  };

  const handleSaveDetailConfig = async () => {
    if (!detailTarget) return;
    setSavingDetail(true);
    const res = await patchAdminDigitalFeature(detailTarget.key, {
      enabled: detailTarget.enabled,
      expectedVersion: detailTarget.version,
      config: configDraft,
    });
    if (res.ok && res.feature) {
      setFeatures((prev) => prev.map((f) => (f.key === detailTarget.key ? res.feature! : f)));
      setDetailTarget(null);
      onShowToast(t('digitalFeatures.admin.pageTitle'), t('digitalFeatures.admin.createSuccess'), 'success');
    } else if (res.status === 409 && res.latest) {
      setFeatures((prev) => prev.map((f) => (f.key === detailTarget.key ? res.latest! : f)));
      setDetailTarget(res.latest);
      setConfigDraft({ ...(res.latest.config || {}) });
      setConflictNotice(res.error || t('digitalFeatures.admin.conflictBannerDesc'));
      onShowToast(t('digitalFeatures.admin.conflictBannerTitle'), res.error || '', 'error');
    } else {
      onShowToast(
        t('digitalFeatures.admin.pageTitle'),
        res.error || t('digitalFeatures.admin.toggleErrorFallback'),
        'error'
      );
    }
    setSavingDetail(false);
  };

  const handleSaveCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveAdminDigitalCatalogItem({
      ...catalogForm,
      duration_days: catalogForm.duration_days ? Number(catalogForm.duration_days) : null,
    });
    if (res.ok) {
      setShowCatalogModal(false);
      setCatalogForm({
        title_vi: '',
        title_en: '',
        edition: 'STANDARD',
        region: 'VN',
        platform: 'ALL',
        duration_days: '',
        publisher: '',
      });
      onShowToast(t('digitalFeatures.admin.pageTitle'), t('digitalFeatures.admin.createSuccess'), 'success');
      loadCatalogData();
    } else {
      onShowToast(t('digitalFeatures.admin.pageTitle'), res.error || t('digitalFeatures.admin.toggleErrorFallback'), 'error');
    }
  };

  const handleSaveOfferLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await saveAdminDigitalOfferLink({
      ...linkForm,
      approval_status: 'APPROVED',
    });
    if (res.ok) {
      setShowLinkModal(false);
      setLinkForm({
        catalog_item_id: '',
        seller_id: '',
        product_id: '',
        variant_key: 'default',
        source_inventory_key: '',
        is_reseller_mirror: false,
      });
      onShowToast(t('digitalFeatures.admin.pageTitle'), t('digitalFeatures.admin.createSuccess'), 'success');
      loadCatalogData();
    } else {
      onShowToast(t('digitalFeatures.admin.pageTitle'), res.error || t('digitalFeatures.admin.toggleErrorFallback'), 'error');
    }
  };

  const handleModerateLink = async (linkId: string, nextStatus: 'APPROVED' | 'REJECTED') => {
    const res = await moderateAdminDigitalOfferLink(linkId, nextStatus);
    if (res.ok) {
      onShowToast(t('digitalFeatures.admin.pageTitle'), t('digitalFeatures.admin.moderateSuccess'), 'success');
      loadCatalogData();
    } else {
      onShowToast(t('digitalFeatures.admin.pageTitle'), res.error || t('digitalFeatures.admin.toggleErrorFallback'), 'error');
    }
  };

  const readyCount = features.filter((f) => f.supported).length;
  const enabledCount = features.filter((f) => f.effective_enabled).length;
  const roadmapCount = features.filter((f) => !f.supported).length;

  return (
    <div className="space-y-4 max-w-full overflow-x-hidden">
      {/* Header + Sub-tabs */}
      <div className="bg-card border border-border rounded-2xl p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-foreground flex items-center gap-2 truncate">
              <Sliders className="w-4 h-4 text-violet-500 shrink-0" />
              <span className="truncate">{t('digitalFeatures.admin.pageTitle')}</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
              {t('digitalFeatures.admin.pageSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                loadFlags();
                if (subTab === 'catalog') loadCatalogData();
                if (subTab === 'audit') loadAuditData();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-medium text-foreground transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('digitalFeatures.admin.refreshBtn')}</span>
            </button>
          </div>
        </div>

        {/* 4 compact KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mt-3">
          <div className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2">
            <div className="text-[11px] text-muted-foreground truncate">{t('digitalFeatures.admin.kpiTotal')}</div>
            <div className="text-lg font-bold text-foreground">{features.length}</div>
          </div>
          <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2">
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 truncate">{t('digitalFeatures.admin.kpiReady')}</div>
            <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{readyCount}</div>
          </div>
          <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 px-3 py-2">
            <div className="text-[11px] text-violet-600 dark:text-violet-400 truncate">{t('digitalFeatures.admin.kpiActive')}</div>
            <div className="text-lg font-bold text-violet-600 dark:text-violet-400">{enabledCount}</div>
          </div>
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2">
            <div className="text-[11px] text-amber-600 dark:text-amber-400 truncate">{t('digitalFeatures.admin.kpiRoadmap')}</div>
            <div className="text-lg font-bold text-amber-600 dark:text-amber-400">{roadmapCount}</div>
          </div>
        </div>

        {/* Navigation tabs */}
        <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-3 border-t border-border/60">
          <button
            type="button"
            onClick={() => setSubTab('flags')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'flags' ? 'bg-violet-600 text-white' : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{t('digitalFeatures.admin.tabFlags')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('catalog')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'catalog' ? 'bg-violet-600 text-white' : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{t('digitalFeatures.admin.tabCatalog')}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              subTab === 'audit' ? 'bg-violet-600 text-white' : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{t('digitalFeatures.admin.tabAudit')}</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-rose-700 dark:text-rose-300 font-medium break-words">{loadError}</div>
          </div>
          <button
            type="button"
            onClick={() => void loadFlags()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('digitalFeatures.admin.refreshBtn')}</span>
          </button>
        </div>
      )}

      {conflictNotice && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-700 dark:text-amber-300">
                {t('digitalFeatures.admin.conflictBannerTitle')}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">{conflictNotice}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConflictNotice('')}
            className="p-1 text-muted-foreground hover:text-foreground shrink-0"
            aria-label={t('digitalFeatures.admin.closeBtn')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: 7 Feature Switches — Rule 9 table-fixed w-full (42% + 14% + 12% + 16% + 16% = 100%) */}
      {subTab === 'flags' && (
        <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          <table className="table-fixed w-full border-collapse text-left">
            <thead className="bg-muted/50 border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-[42%] px-3 py-2.5 font-semibold">{t('digitalFeatures.admin.colFeature')}</th>
                <th className="w-[14%] px-2 py-2.5 font-semibold">{t('digitalFeatures.admin.colPhase')}</th>
                <th className="w-[12%] px-2 py-2.5 font-semibold">{t('digitalFeatures.admin.colStatus')}</th>
                <th className="w-[16%] px-2 py-2.5 font-semibold">{t('digitalFeatures.admin.colUpdated')}</th>
                <th className="w-[16%] px-3 py-2.5 font-semibold text-right">{t('digitalFeatures.admin.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 text-xs">
              {features.map((item) => {
                const displayName = pickBilingualRecordField(language, item.name_vi, item.name_en);
                const displayDesc = pickBilingualRecordField(language, item.desc_vi, item.desc_en);
                const isBusy = busyKey === item.key;
                return (
                  <tr key={item.key} className="hover:bg-muted/30 transition-colors">
                    <td className="px-3 py-2.5 align-top">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-foreground truncate" title={displayName}>
                          {displayName}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 truncate" title={displayDesc}>
                        {displayDesc}
                      </p>
                    </td>
                    <td className="px-2 py-2.5 align-middle">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold truncate max-w-full ${
                          item.supported
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                            : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20'
                        }`}
                      >
                        {!item.supported && <Lock className="w-2.5 h-2.5 shrink-0" />}
                        <span className="truncate">
                          {item.supported
                            ? t('digitalFeatures.admin.phase1Badge')
                            : t('digitalFeatures.admin.phase2Badge')}
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-2.5 align-middle">
                      {!item.supported ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          <Lock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t('digitalFeatures.admin.statusLocked')}</span>
                          <span id={`df-lock-${item.key}`} className="sr-only">
                            {t('digitalFeatures.admin.roadmapLockedHint')}
                          </span>
                        </span>
                      ) : item.effective_enabled ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t('digitalFeatures.admin.statusOn')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-muted-foreground">
                          <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{t('digitalFeatures.admin.statusOff')}</span>
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 align-middle">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-[11px] font-medium text-foreground" title={item.updated_by || ''}>
                          {item.updated_by || '—'}
                        </span>
                        <span
                          className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono text-muted-foreground shrink-0 tabular-nums"
                          title={t('digitalFeatures.admin.versionTooltip', { version: String(item.version) })}
                        >
                          {t('digitalFeatures.admin.versionBadge', { version: String(item.version) })}
                        </span>
                      </div>
                      <div className="truncate text-[10px] text-muted-foreground tabular-nums">{formatTime(item.updated_at)}</div>
                    </td>
                    <td className="px-3 py-2.5 align-middle">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={item.effective_enabled}
                          aria-label={
                            item.effective_enabled
                              ? `${t('digitalFeatures.admin.toggleOffAria')}: ${displayName}`
                              : `${t('digitalFeatures.admin.toggleOnAria')}: ${displayName}`
                          }
                          aria-describedby={!item.supported ? `df-lock-${item.key}` : undefined}
                          disabled={!item.supported || isBusy}
                          title={!item.supported ? t('digitalFeatures.admin.roadmapLockedHint') : displayName}
                          onClick={() => handleToggle(item)}
                          className={`inline-flex min-h-[36px] min-w-[44px] items-center justify-center rounded-lg px-1.5 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                            !item.supported ? 'cursor-not-allowed opacity-55' : 'cursor-pointer hover:bg-muted/60'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                              !item.supported
                                ? 'bg-muted'
                                : item.effective_enabled
                                  ? 'bg-emerald-500'
                                  : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                                item.effective_enabled ? 'translate-x-4' : 'translate-x-1'
                              }`}
                            />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openDetailModal(item)}
                          aria-label={`${t('digitalFeatures.admin.detailBtn')}: ${displayName}`}
                          className="inline-flex min-h-[32px] items-center gap-1 px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-medium text-foreground shrink-0 cursor-pointer"
                        >
                          <Settings2 className="w-3 h-3" aria-hidden="true" />
                          <span>{t('digitalFeatures.admin.detailBtn')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: Catalog & Offer Link Moderation — Rule 9 table-fixed w-full */}
      {subTab === 'catalog' && (
        <div className="space-y-4">
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
                {t('digitalFeatures.admin.catalogSectionTitle')} ({catalogItems.length})
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCatalogModal(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('digitalFeatures.admin.addCatalogBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowLinkModal(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{t('digitalFeatures.admin.addLinkBtn')}</span>
                </button>
              </div>
            </div>
            {catalogItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {t('digitalFeatures.admin.emptyCatalog')}
              </div>
            ) : (
              <table className="table-fixed w-full border-collapse text-left">
                <thead className="bg-muted/50 border-b border-border text-[11px] text-muted-foreground">
                  <tr>
                    <th className="w-[44%] px-3 py-2 font-semibold">{t('digitalFeatures.admin.colCatalogItem')}</th>
                    <th className="w-[26%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colCatalogSpec')}</th>
                    <th className="w-[15%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colCatalogDuration')}</th>
                    <th className="w-[15%] px-3 py-2 font-semibold text-right">{t('digitalFeatures.admin.colCatalogOffers')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-xs">
                  {catalogItems.map((c) => (
                    <tr key={c.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-foreground truncate" title={pickBilingualRecordField(language, c.title_vi, c.title_en)}>
                          {pickBilingualRecordField(language, c.title_vi, c.title_en)}
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground truncate">{c.id}</div>
                      </td>
                      <td className="px-2 py-2 truncate text-[11px] text-muted-foreground">
                        {c.region} • {c.platform} • {c.edition}
                      </td>
                      <td className="px-2 py-2 truncate text-[11px] text-foreground">
                        {c.duration_days
                          ? t('digitalFeatures.admin.durationDays', { days: String(c.duration_days) })
                          : t('digitalFeatures.admin.noDuration')}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                        {c.approved_offer_count || 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
            {offerLinks.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {t('digitalFeatures.admin.emptyLinks')}
              </div>
            ) : (
              <table className="table-fixed w-full border-collapse text-left">
                <thead className="bg-muted/50 border-b border-border text-[11px] text-muted-foreground">
                  <tr>
                    <th className="w-[28%] px-3 py-2 font-semibold">{t('digitalFeatures.admin.colLinkProduct')}</th>
                    <th className="w-[24%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colLinkTarget')}</th>
                    <th className="w-[16%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colLinkMirror')}</th>
                    <th className="w-[14%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colLinkStatus')}</th>
                    <th className="w-[18%] px-3 py-2 font-semibold text-right">{t('digitalFeatures.admin.colLinkActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-xs">
                  {offerLinks.map((lnk) => (
                    <tr key={lnk.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-foreground truncate" title={lnk.product_title || lnk.product_id}>
                          {lnk.product_title || lnk.product_id}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {lnk.seller_name || lnk.seller_id} ({lnk.variant_key})
                        </div>
                      </td>
                      <td className="px-2 py-2 truncate text-[11px] text-foreground" title={pickBilingualRecordField(language, lnk.catalog_title_vi, lnk.catalog_title_en)}>
                        {pickBilingualRecordField(language, lnk.catalog_title_vi, lnk.catalog_title_en)}
                      </td>
                      <td className="px-2 py-2 truncate text-[10px]">
                        {Number(lnk.is_reseller_mirror) === 1
                          ? t('digitalFeatures.admin.mirrorBadge')
                          : t('digitalFeatures.admin.directStockBadge')}
                      </td>
                      <td className="px-2 py-2">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-foreground">
                          {lnk.approval_status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleModerateLink(lnk.id, 'APPROVED')}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold"
                          >
                            {t('digitalFeatures.admin.approveBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleModerateLink(lnk.id, 'REJECTED')}
                            className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold"
                          >
                            {t('digitalFeatures.admin.rejectBtn')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Audit Logs — Rule 9 table-fixed w-full (18% + 18% + 22% + 42% = 100%) */}
      {subTab === 'audit' && (
        <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
          {auditLogs.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">{t('digitalFeatures.admin.emptyAudit')}</div>
          ) : (
            <table className="table-fixed w-full border-collapse text-left">
              <thead className="bg-muted/50 border-b border-border text-[11px] text-muted-foreground">
                <tr>
                  <th className="w-[18%] px-3 py-2 font-semibold">{t('digitalFeatures.admin.colAuditTime')}</th>
                  <th className="w-[18%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colAuditActor')}</th>
                  <th className="w-[22%] px-2 py-2 font-semibold">{t('digitalFeatures.admin.colAuditAction')}</th>
                  <th className="w-[42%] px-3 py-2 font-semibold">{t('digitalFeatures.admin.colAuditDetail')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60 text-xs">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 text-[11px] text-muted-foreground truncate">{formatTime(log.created_at)}</td>
                    <td className="px-2 py-2 font-medium text-foreground truncate" title={log.actor_email || log.actor_name}>
                      {log.actor_name || log.actor_email || 'Admin'}
                    </td>
                    <td className="px-2 py-2 font-mono text-[10px] text-violet-600 dark:text-violet-400 truncate" title={log.action}>
                      {log.action}
                    </td>
                    <td className="px-3 py-2 font-mono text-[10px] text-muted-foreground truncate" title={String(log.details || '')}>
                      {String(log.details || '')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Detail Config Modal — Native <dialog> Top Layer via FormModal */}
      <FormModal
        isOpen={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title={
          detailTarget
            ? t('digitalFeatures.admin.detailModalTitle', {
                name: pickBilingualRecordField(language, detailTarget.name_vi, detailTarget.name_en),
              })
            : ''
        }
        subtitle={detailTarget ? pickBilingualRecordField(language, detailTarget.desc_vi, detailTarget.desc_en) : undefined}
        maxWidth="md"
        footer={
          detailTarget && (
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="px-3.5 py-2 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                {t('digitalFeatures.admin.closeBtn')}
              </button>
              {detailTarget.supported && (
                <button
                  type="button"
                  disabled={savingDetail}
                  onClick={handleSaveDetailConfig}
                  className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingDetail ? t('digitalFeatures.admin.savingBtn') : t('digitalFeatures.admin.saveConfigBtn')}
                </button>
              )}
            </div>
          )
        }
      >
        {detailTarget && (
          <div className="space-y-4">
            <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{t('digitalFeatures.admin.whenOffLabel')}</span>
                <span
                  className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-mono text-muted-foreground shrink-0 tabular-nums"
                  title={t('digitalFeatures.admin.versionTooltip', { version: String(detailTarget.version) })}
                >
                  {t('digitalFeatures.admin.versionBadge', { version: String(detailTarget.version) })}
                </span>
              </div>
              <div className="text-muted-foreground leading-relaxed">{pickBilingualRecordField(language, detailTarget.when_off_vi, detailTarget.when_off_en)}</div>
            </div>

            {detailTarget.key === 'offer_compare' && (
              <div className="space-y-3 text-xs">
                <label className="block">
                  <span className="text-muted-foreground">{t('digitalFeatures.admin.configMinOffers')}</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={Number(configDraft.min_offers_to_display ?? 2)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, min_offers_to_display: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(configDraft.require_admin_approval ?? true)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, require_admin_approval: e.target.checked }))}
                  />
                  <span>{t('digitalFeatures.admin.configRequireApproval')}</span>
                </label>
              </div>
            )}

            {detailTarget.key === 'digital_watch' && (
              <div className="space-y-3 text-xs">
                <label className="block">
                  <span className="text-muted-foreground">{t('digitalFeatures.admin.configMaxRules')}</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={Number(configDraft.max_rules_per_user ?? 30)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, max_rules_per_user: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-muted-foreground">{t('digitalFeatures.admin.configBatchLimit')}</span>
                  <input
                    type="number"
                    min={5}
                    max={200}
                    value={Number(configDraft.batch_limit ?? 50)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, batch_limit: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(configDraft.email_enabled ?? false)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, email_enabled: e.target.checked }))}
                  />
                  <span>{t('digitalFeatures.admin.configEmailEnabled')}</span>
                </label>
              </div>
            )}

            {detailTarget.key === 'pick_bundle' && (
              <div className="space-y-3 text-xs">
                <label className="block">
                  <span className="text-muted-foreground">{t('digitalFeatures.admin.configQuoteTtl')}</span>
                  <input
                    type="number"
                    min={5}
                    max={60}
                    value={Number(configDraft.quote_ttl_minutes ?? 15)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, quote_ttl_minutes: Number(e.target.value) }))}
                    className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-foreground tabular-nums"
                  />
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(configDraft.allow_voucher_stacking ?? false)}
                    onChange={(e) => setConfigDraft((p) => ({ ...p, allow_voucher_stacking: e.target.checked }))}
                  />
                  <span>{t('digitalFeatures.admin.configAllowStacking')}</span>
                </label>
              </div>
            )}

            {!detailTarget.supported && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('digitalFeatures.admin.roadmapLockedHint')}</span>
              </div>
            )}
          </div>
        )}
      </FormModal>

      {/* Catalog Item Modal — Native <dialog> Top Layer via FormModal */}
      <FormModal
        isOpen={showCatalogModal}
        onClose={() => setShowCatalogModal(false)}
        title={t('digitalFeatures.admin.catalogModalTitle')}
        maxWidth="md"
      >
        <form onSubmit={handleSaveCatalogItem} className="space-y-3 text-xs">
          <label className="block">
            <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldTitleVi')}</span>
            <input
              required
              value={catalogForm.title_vi}
              onChange={(e) => setCatalogForm((p) => ({ ...p, title_vi: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-foreground"
            />
          </label>
          <label className="block">
            <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldTitleEn')}</span>
            <input
              value={catalogForm.title_en}
              onChange={(e) => setCatalogForm((p) => ({ ...p, title_en: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-foreground"
            />
          </label>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldEdition')}</span>
              <input
                value={catalogForm.edition}
                onChange={(e) => setCatalogForm((p) => ({ ...p, edition: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldRegion')}</span>
              <input
                value={catalogForm.region}
                onChange={(e) => setCatalogForm((p) => ({ ...p, region: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldPlatform')}</span>
              <input
                value={catalogForm.platform}
                onChange={(e) => setCatalogForm((p) => ({ ...p, platform: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldDuration')}</span>
              <input
                type="number"
                min={1}
                value={catalogForm.duration_days}
                onChange={(e) => setCatalogForm((p) => ({ ...p, duration_days: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldPublisher')}</span>
              <input
                value={catalogForm.publisher}
                onChange={(e) => setCatalogForm((p) => ({ ...p, publisher: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setShowCatalogModal(false)}
              className="px-3.5 py-2 rounded-lg border border-border text-foreground hover:bg-muted cursor-pointer"
            >
              {t('digitalFeatures.admin.closeBtn')}
            </button>
            <button type="submit" className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold cursor-pointer">
              {t('digitalFeatures.admin.saveConfigBtn')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Offer Link Modal — Native <dialog> Top Layer via FormModal */}
      <FormModal
        isOpen={showLinkModal}
        onClose={() => setShowLinkModal(false)}
        title={t('digitalFeatures.admin.linkModalTitle')}
        maxWidth="md"
      >
        <form onSubmit={handleSaveOfferLink} className="space-y-3 text-xs">
          <label className="block">
            <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldCatalogSelect')}</span>
            <select
              required
              value={linkForm.catalog_item_id}
              onChange={(e) => setLinkForm((p) => ({ ...p, catalog_item_id: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-foreground"
            >
              <option value="">--</option>
              {catalogItems.map((c) => (
                <option key={c.id} value={c.id}>
                  {pickBilingualRecordField(language, c.title_vi, c.title_en)} ({c.edition}/{c.region})
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldSellerId')}</span>
              <input
                required
                value={linkForm.seller_id}
                onChange={(e) => setLinkForm((p) => ({ ...p, seller_id: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldProductId')}</span>
              <input
                required
                value={linkForm.product_id}
                onChange={(e) => setLinkForm((p) => ({ ...p, product_id: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldVariantKey')}</span>
              <input
                value={linkForm.variant_key}
                onChange={(e) => setLinkForm((p) => ({ ...p, variant_key: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
            <label className="block">
              <span className="text-muted-foreground">{t('digitalFeatures.admin.fieldSourceKey')}</span>
              <input
                value={linkForm.source_inventory_key}
                onChange={(e) => setLinkForm((p) => ({ ...p, source_inventory_key: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-foreground"
              />
            </label>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={linkForm.is_reseller_mirror}
              onChange={(e) => setLinkForm((p) => ({ ...p, is_reseller_mirror: e.target.checked }))}
            />
            <span>{t('digitalFeatures.admin.fieldIsMirror')}</span>
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setShowLinkModal(false)}
              className="px-3.5 py-2 rounded-lg border border-border text-foreground hover:bg-muted cursor-pointer"
            >
              {t('digitalFeatures.admin.closeBtn')}
            </button>
            <button type="submit" className="px-3.5 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold cursor-pointer">
              {t('digitalFeatures.admin.saveConfigBtn')}
            </button>
          </div>
        </form>
      </FormModal>
    </div>
  );
};
